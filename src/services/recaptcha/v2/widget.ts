// What the widget's own XHR responses say, read instead of inferred from text.
//
// Bodies are an XSSI prefix `)]}'`, a newline, then a JSON array:
//   reload        ["rresp", blob, null, 120, ["pmeta", [id, null, n, rows, cols, null, label], null, extra], type, ...]
//   userverify    ["uvresp", token-or-blob, 0|1, ..., [7] = the next rresp on rejection]
//   replaceimage  ["dresp", blob, [newTileId], ...]
// A multicaptcha pmeta holds a list of steps at [5]: [[[id, null, n, rows, cols], ...]].
//
// Limits:
//   - the positions are what one recorded run showed; anything else yields nulls
//   - the token/blob strings are never returned, stored or logged

import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import type { Page, Response } from 'patchright';

export type WidgetKind = 'reload' | 'userverify' | 'replaceimage';

export interface WidgetMeta {
  challengeType: string | null;
  objectIds: string[];
  rows: number | null;
  cols: number | null;
  label: string | null;
  /** The unknown trailing array of pmeta, as received. */
  extra: unknown;
}

export interface WidgetParse extends WidgetMeta {
  /** The server's verdict on a userverify: 1 accepted, 0 rejected. */
  verdict: 0 | 1 | null;
}

const EMPTY: WidgetParse = { challengeType: null, objectIds: [], rows: null, cols: null, label: null, extra: null, verdict: null };

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function json(body: string): unknown {
  try {
    return JSON.parse(body.replace(/^\)\]\}'\s*/, ''));
  } catch {
    return null;
  }
}

// An rresp array to its metadata; null when it is not one.
function fromRresp(r: unknown): WidgetMeta | null {
  if (!Array.isArray(r) || r[0] !== 'rresp') return null;
  const pmeta = Array.isArray(r[4]) && r[4][0] === 'pmeta' ? (r[4] as unknown[]) : null;
  const out: WidgetMeta = { challengeType: str(r[5]), objectIds: [], rows: null, cols: null, label: null, extra: null };
  if (!pmeta) return out;
  out.extra = pmeta[3] ?? null;
  const steps = Array.isArray(pmeta[5]) && Array.isArray(pmeta[5][0]) ? (pmeta[5][0] as unknown[]) : null;
  const first = Array.isArray(pmeta[1]) ? pmeta[1] : steps && Array.isArray(steps[0]) ? steps[0] : null;
  const entries = Array.isArray(pmeta[1]) ? [pmeta[1]] : (steps ?? []);
  out.objectIds = entries.flatMap((e) => (Array.isArray(e) && typeof e[0] === 'string' ? [e[0]] : []));
  if (first) {
    out.rows = num(first[3]);
    out.cols = num(first[4]);
    out.label = str(first[6]);
  }
  return out;
}

export function parseWidgetResponse(kind: WidgetKind, body: string): WidgetParse {
  try {
    const r = json(body);
    if (!Array.isArray(r)) return { ...EMPTY };
    if (kind === 'reload') return { ...EMPTY, ...fromRresp(r) };
    if (kind === 'userverify' && r[0] === 'uvresp') {
      const embedded = typeof r[7] === 'string' ? json(r[7]) : r[7];
      return { ...EMPTY, ...fromRresp(embedded), verdict: r[2] === 0 || r[2] === 1 ? r[2] : null };
    }
    return { ...EMPTY };
  } catch {
    return { ...EMPTY };
  }
}

const ENDPOINT = /\/recaptcha\/(?:api2|enterprise)\/(reload|userverify|replaceimage|payload)(?:\?|$)/;
// A replacement tile is 100x100; the challenge image is larger.
const GRID_MIN_WIDTH = 150;

export interface WidgetWatch {
  /** Latest metadata seen (reload, or the rresp embedded in a rejection). */
  meta: WidgetMeta | null;
  /** Latest userverify verdict; reset it before a press. */
  verdict: 0 | 1 | null;
  /** Latest full-grid payload image. */
  grid: Buffer | null;
  /** Every payload image body by its url, so a replaced tile is never downloaded twice. */
  images: Map<string, Buffer>;
  /** Resolves when every response seen so far has been read. */
  idle(): Promise<void>;
  dispose(): void;
}

/** One page response listener; only the latest values are kept. Call dispose() on teardown. */
export function watchWidget(page: Page): WidgetWatch {
  let queue: Promise<void> = Promise.resolve();
  const watch: WidgetWatch = {
    meta: null,
    verdict: null,
    grid: null,
    images: new Map(),
    idle: () => queue,
    dispose: () => page.off('response', onResponse)
  };
  async function handle(res: Response): Promise<void> {
    const kind = ENDPOINT.exec(res.url())?.[1];
    if (!kind) return;
    const body = await res.body();
    if (kind === 'payload') {
      // shortcut: kept for the whole session (tiles are ~10 KB, a solve sees a few dozen); cap it if sessions get long.
      watch.images.set(res.url(), body);
      const meta = await sharp(body).metadata().catch(() => null);
      if (meta?.width && meta.width >= GRID_MIN_WIDTH) watch.grid = body;
      return;
    }
    if (kind === 'replaceimage') return;
    const parsed = parseWidgetResponse(kind as WidgetKind, body.toString('utf8'));
    if (kind === 'userverify') watch.verdict = parsed.verdict;
    if (parsed.challengeType !== null || parsed.objectIds.length > 0) {
      const { verdict: _verdict, ...meta } = parsed;
      watch.meta = meta;
    }
  }
  function onResponse(res: Response): void {
    queue = queue.then(() => handle(res)).catch(() => {});
  }
  page.on('response', onResponse);
  return watch;
}

export interface RawEntry {
  round: number;
  kind: 'grid' | 'tile';
  tile: number | null;
  pass: number;
  objectIds: string[];
  challengeType: string | null;
  target: string;
  decisions: unknown;
  p: number | null;
  clicked: unknown;
}

/** Saves one raw widget image and its manifest line. Best effort; never writes urls or tokens. */
export async function saveRaw(dir: string, name: string, bytes: Buffer, entry: RawEntry): Promise<void> {
  try {
    const raw = dir + '/raw';
    await mkdir(raw, { recursive: true });
    const file = bytes[0] === 0xff && bytes[1] === 0xd8 ? name + '.jpg' : name + '.png';
    await writeFile(raw + '/' + file, bytes);
    await appendFile(raw + '/manifest.jsonl', JSON.stringify({ file, ...entry, label: null }) + '\n');
  } catch {
    // The corpus is a side product; a full disk must not end a solve.
  }
}
