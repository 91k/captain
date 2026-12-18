// Liquid decision-model client: the hosted API, or an open-weights d1 served
// with the same protocol by model/server.py (set MORIOH_LIQUID_BASE_URL).
//
// One HTTP call = one POST to /decisions/v1/systemone carrying the images and a
// map of named questions. A `noul` question answers with a probability of yes;
// no tokens are generated, so there are no output tokens to count.
//
// The API key is read from the environment at call time only. It is never
// written to a file, a log line, a JSONL record or an error message.
//
// Limits:
//   - every failure is an AppError (see core/errors.ts); the retryable flag
//     is the whole retry policy, so a deterministic fault fails on the first
//     attempt
//   - the model id is a literal, never an alias such as d1:latest

import { config } from '../config.js';
import { AppError } from '../errors.js';
import { usageFrom, type Usage } from '../usage.js';

export interface Criteria {
  true: string;
  false: string;
}

export interface NoulQuestion {
  type: 'noul';
  instructions: string;
  criteria?: Criteria;
}

export interface BoxesQuestion {
  type: 'boxes';
  instructions: string;
  max?: number;
}

export type Question = NoulQuestion | BoxesQuestion;

export interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
  found: number;
  confidence: number;
}

export interface NoulAnswer {
  type?: 'noul';
  noul: number;
}

export interface BoxesAnswer {
  type: 'boxes';
  boxes: Box[];
  count: number;
  at_least: boolean;
  presence: number[];
}

export type Answer = NoulAnswer | BoxesAnswer;

export interface LiquidCallResult {
  answers: Record<string, Answer>;
  usage: Usage;
  latencyMs: number;
  attempts: number;
}

export interface LiquidCallOptions {
  images: string[]; // data URLs
  questions: Record<string, Question>;
  state?: unknown; // defaults to null, as in the smoke test
  timeoutMs?: number;
  attempts?: number;
}

const BODY_LIMIT = 600;
const USER_AGENT = 'morioh/0.1 (research)';

// True when the base URL is Liquid's own API, which needs a key; a local
// server does not.
export function isHosted(): boolean {
  return /(^|\.)liquid\.ai$/.test(new URL(config.liquidBaseUrl).hostname);
}

// Reads the key at call time; a missing key is a call-time error, never an
// import-time one. Empty for a local server.
export function apiKey(): string {
  const key = process.env.LIQUID_API_KEY;
  if (!key || key.trim() === '') {
    if (!isHosted()) return '';
    throw new AppError('internal', 'LIQUID_API_KEY is not set; export it before calling the Liquid API');
  }
  return key.trim();
}

// Removes the key from anything that could reach a log or an error message.
// The env value is one shape of the secret; the pattern rules catch a key that
// reached us by another route (a stub echoing the header, a pasted log line).
function redact(text: string): string {
  let out = text;
  const key = process.env.LIQUID_API_KEY;
  if (key && key.length >= 8) out = out.split(key).join('[redacted]');
  out = out.replace(/liquid_[A-Za-z0-9_-]{8,}/g, '[redacted]');
  out = out.replace(/Bearer\s+[A-Za-z0-9._~+/=-]{4,}/gi, 'Bearer [redacted]');
  return out;
}

function truncate(text: string, limit: number): string {
  const clean = redact(text).replace(/\s+/g, ' ').trim();
  return clean.length > limit ? clean.slice(0, limit) + '…' : clean;
}

function mimeOf(buffer: Buffer): string {
  if (buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'image/png';
  }
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  throw new AppError('invalid_request', 'unsupported image buffer: expected PNG or JPEG');
}

// Builds the data URL the API expects. The prefix is ours, not the caller's.
export function toDataUrl(buffer: Buffer, mime?: string): string {
  const type = mime ?? mimeOf(buffer);
  return 'data:' + type + ';base64,' + buffer.toString('base64');
}

// Typed question builders.
export function noul(instructions: string, criteria?: Criteria): NoulQuestion {
  return criteria ? { type: 'noul', instructions, criteria } : { type: 'noul', instructions };
}

// Diagnostic only: reCAPTCHA selects tiles, so boxes add a box->tile mapping
// stage that can only add error. Kept for the Phase 2 comparison.
export function boxes(instructions: string, max?: number): BoxesQuestion {
  return max === undefined ? { type: 'boxes', instructions } : { type: 'boxes', instructions, max };
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function parseAnswer(raw: unknown): Answer {
  if (raw === null || typeof raw !== 'object') {
    throw new AppError('model_unavailable', 'malformed answer payload', { retryable: false });
  }
  const obj = raw as Record<string, unknown>;
  const noul = num(obj.noul);
  if (noul !== undefined) return { type: 'noul', noul };
  if (Array.isArray(obj.boxes)) {
    const boxesOut: Box[] = obj.boxes.map((entry) => {
      const b = (entry ?? {}) as Record<string, unknown>;
      const rect = (b.box ?? {}) as Record<string, unknown>;
      return {
        top: num(rect.top) ?? 0,
        bottom: num(rect.bottom) ?? 0,
        left: num(rect.left) ?? 0,
        right: num(rect.right) ?? 0,
        found: num(b.found) ?? 0,
        confidence: num(b.confidence) ?? 0
      };
    });
    const presence = Array.isArray(obj.presence)
      ? obj.presence.map((p) => num(p) ?? 0)
      : [];
    return {
      type: 'boxes',
      boxes: boxesOut,
      count: num(obj.count) ?? boxesOut.length,
      at_least: obj.at_least === true,
      presence
    };
  }
  throw new AppError('model_unavailable', 'unrecognised answer payload', { retryable: false });
}

export function parseUsage(raw: unknown): Usage {
  const obj = (raw ?? {}) as Record<string, unknown>;
  // One request reached the API; a decision model generates no output tokens.
  // A local server bills nothing; the d1.2 price estimate is for the API only.
  return usageFrom(1, num(obj.input_tokens) ?? 0, num(obj.cost) ?? (isHosted() ? undefined : 0));
}

// Probability of yes for a noul answer; undefined when the key is absent.
export function noulOf(answers: Record<string, Answer>, key: string): number | undefined {
  const answer = answers[key];
  if (!answer) return undefined;
  return 'noul' in answer ? answer.noul : undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

// Jittered exponential backoff: base * 2^(attempt-1) plus a random slice.
async function backoff(attempt: number): Promise<void> {
  const base = 500 * Math.pow(2, attempt - 1);
  const jitter = Math.floor(Math.random() * 250);
  await sleep(base + jitter);
}

export function endpoint(): string {
  return config.liquidBaseUrl.replace(/\/+$/, '') + '/decisions/v1/systemone';
}

// One request/response round against the API, with the abort timeout applied.
async function once(options: LiquidCallOptions, key: string): Promise<LiquidCallResult> {
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? config.liquidTimeoutMs;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const response = await fetch(endpoint(), {
      method: 'POST',
      headers: {
        ...(key ? { authorization: 'Bearer ' + key } : {}),
        'content-type': 'application/json',
        'user-agent': USER_AGENT
      },
      body: JSON.stringify({
        model: config.liquidModel,
        state: options.state ?? null,
        images: options.images,
        questions: options.questions
      }),
      signal: controller.signal
    });
    if (!response.ok) {
      const body = truncate(await response.text().catch(() => ''), BODY_LIMIT);
      const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
      throw new AppError(
        'model_unavailable',
        'liquid api ' + response.status + (body ? ': ' + body : ''),
        { retryable }
      );
    }
    const payload = (await response.json()) as Record<string, unknown>;
    const rawAnswers = (payload.answers ?? {}) as Record<string, unknown>;
    const answers: Record<string, Answer> = {};
    for (const [name, raw] of Object.entries(rawAnswers)) answers[name] = parseAnswer(raw);
    return {
      answers,
      usage: parseUsage(payload.usage),
      latencyMs: Date.now() - started,
      attempts: 1
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    const aborted = controller.signal.aborted;
    const message = aborted
      ? 'liquid api request timed out after ' + timeoutMs + ' ms'
      : 'liquid api request failed: ' + redact(err instanceof Error ? err.message : String(err));
    throw new AppError('model_unavailable', message, { retryable: true, cause: err });
  } finally {
    clearTimeout(timer);
  }
}

// The model's id is a literal, never an alias such as d1:latest.
function assertModel(): void {
  // d1.2, d1.3-ultra (hosted); d1-2B, d1-Omni-2B (open weights)
  if (!/^d1(\.\d+(-[a-z]+)?|-[A-Za-z0-9-]+)$/.test(config.liquidModel)) {
    throw new AppError('internal', 'liquid model must be a pinned id like d1.2 or d1-2B, got ' + config.liquidModel);
  }
}

// POST one request, retrying 408 / 429 / 5xx and network failures.
export async function liquidCall(options: LiquidCallOptions): Promise<LiquidCallResult> {
  assertModel();
  const key = apiKey();
  const maxAttempts = Math.max(1, options.attempts ?? config.liquidRetryAttempts);
  const started = Date.now();
  let lastError: AppError | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result = await once(options, key);
      result.attempts = attempt;
      result.latencyMs = Date.now() - started;
      return result;
    } catch (err) {
      const error = err instanceof AppError ? err : new AppError('internal', 'liquid api call failed', { cause: err });
      lastError = error;
      // Only transient transport faults and retryable HTTP statuses are
      // retried; the AppError carries that decision in its retryable flag.
      if (attempt < maxAttempts && error.retryable) {
        await backoff(attempt);
        continue;
      }
      throw error;
    }
  }
  throw lastError ?? new AppError('internal', 'liquid api call failed');
}
