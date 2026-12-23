// Solve a Cloudflare challenge on a target page: navigate, watch for the
// cf_clearance cookie, click a Turnstile checkbox when one is shown, and return
// the cookie the moment it appears.
//
// Limits:
//   - the browser navigates to the target itself; encPage is only decoded for
//     the Ray ID check in service.ts
//   - a page with no recognisable Cloudflare challenge is an error, not a
//     fail: there was nothing to attempt
//   - a challenge that is shown but never grants clearance is a failed solve
//     and the service reports reason 'blocked'

import type { Cookie, Page } from 'patchright';
import { AppError } from '../../../core/errors.js';
import { findClearance, watchClearance } from './clearance.js';
import { detectChallenge, isTurnstile, type ChallengeType } from './detect.js';
import { sleep } from './timing.js';
import { solveTurnstile, type TurnstileAttempt } from './turnstile.js';

const SOLVE_TIMEOUT_MS = 120_000;
const NAVIGATION_TIMEOUT_MS = 15_000;
const CHALLENGE_WAIT_MS = 20_000;
const CHALLENGE_RECHECK_MS = 10_000;
const CLASSIC_CLEARANCE_WAIT_MS = 60_000;
const TURNSTILE_CLEARANCE_WAIT_MS = 15_000;
const VERIFICATION_TIMEOUT_MS = 10_000;
const BLANK_PAGE_TIMEOUT_MS = 10_000;
const HANG_POLL_MS = 500;

const TURNSTILE_SELECTORS = [
  '.cf-turnstile',
  "iframe[src*='challenges.cloudflare.com']",
  "[name='cf-turnstile-response']",
  "form[action*='turnstile']",
  'div[data-sitekey]'
];

const CLASSIC_SELECTORS = [
  '.challenge-stage',
  '#challenge-stage',
  'form#challenge-form',
  "form[action*='challenge']",
  "form[id*='challenge-form']",
  '.cf-browser-verification',
  '#cf-content',
  '.cf-spinner',
  "[name='cf-chl-js']",
  '#cf-challenge-hcaptcha-wrapper',
  '#challenge-error-text',
  '.cf-challenge',
  '.cf-challenge-form'
];

export interface SolveClearanceOptions {
  url: string;
  signal: AbortSignal;
  proxyEnabled: boolean;
}

export interface SolveClearanceResult {
  cookie: Cookie | null;
  challengeType: ChallengeType | null;
  attempts: TurnstileAttempt[];
  error: string | null;
  solveMs: number;
}

interface WatchHandle {
  promise: Promise<never>;
  stop(): void;
}

type ClearanceRace<T> = { clearance: Cookie } | { value: T };

/** A short, single-line error message with URLs masked. */
export function shortMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const line = raw.split('\n')[0] ?? '';
  const clean = line.replace(/[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi, '[url]');
  return clean.length > 160 ? clean.slice(0, 160) + '...' : clean;
}

export async function solveClearance(
  page: Page,
  options: SolveClearanceOptions
): Promise<SolveClearanceResult> {
  const started = Date.now();
  const deadline = started + SOLVE_TIMEOUT_MS;
  const context = page.context();

  const cancel = new AbortController();
  const onAbort = (): void => cancel.abort();
  if (options.signal.aborted) cancel.abort();
  else options.signal.addEventListener('abort', onAbort, { once: true });
  const signal = cancel.signal;

  const clearance = watchClearance(context);
  const hangs = watchPageHangs(page, options.proxyEnabled);
  const abort = abortGuard(signal);
  const guards: Promise<never>[] = [abort.promise, hangs.promise];
  const attempts: TurnstileAttempt[] = [];
  let challengeType: ChallengeType | null = null;

  const finish = (cookie: Cookie | null, error: string | null = null): SolveClearanceResult => ({
    cookie,
    challengeType,
    attempts,
    error,
    solveMs: Date.now() - started
  });

  const remaining = (): number => Math.max(0, deadline - Date.now());

  try {
    // 1. Navigate fresh. Cloudflare's own JS bootstraps the challenge; an
    // encPage injected here would poison it with tokens from another session.
    let navigation: ClearanceRace<null>;
    try {
      navigation = await raceClearance(
        clearance.promise,
        page
          .goto(options.url, {
            waitUntil: 'domcontentloaded',
            timeout: Math.min(NAVIGATION_TIMEOUT_MS, remaining())
          })
          .then(() => null),
        guards,
        signal
      );
    } catch (error) {
      if (error instanceof AppError) throw error;
      const cookie = findClearance(await context.cookies().catch(() => []));
      if (cookie) return finish(cookie);
      throw navigationError(error, options.proxyEnabled);
    }
    if ('clearance' in navigation) return finish(navigation.clearance);

    // 2. Wait until something that looks like a Cloudflare challenge exists.
    const ready = await raceClearance(
      clearance.promise,
      waitForChallengeElements(page, Math.min(CHALLENGE_WAIT_MS, remaining()), signal),
      guards,
      signal
    );
    if ('clearance' in ready) return finish(ready.clearance);
    const readyHint = ready.value;
    if (!readyHint) {
      throw new AppError('widget_unavailable', 'Cloudflare challenge not detected');
    }

    // 3. Classify it, with the DOM hint overriding a missing classification.
    const detected = await raceClearance(clearance.promise, detectChallenge(page), guards, signal);
    if ('clearance' in detected) return finish(detected.clearance);
    challengeType = detected.value;

    if (readyHint === 'turnstile' && !isTurnstile(challengeType)) {
      challengeType = 'turnstile-non-managed';
    } else if (readyHint === 'classic' && challengeType === 'none') {
      challengeType = 'classic-interactive';
    }

    if (challengeType === 'none') {
      const again = await raceClearance(
        clearance.promise,
        waitForChallengeElements(page, Math.min(CHALLENGE_RECHECK_MS, remaining()), signal),
        guards,
        signal
      );
      if ('clearance' in again) return finish(again.clearance);
      const redetected = await raceClearance(clearance.promise, detectChallenge(page), guards, signal);
      if ('clearance' in redetected) return finish(redetected.clearance);
      challengeType = redetected.value;
    }
    if (challengeType === 'none') {
      throw new AppError('widget_unavailable', 'Cloudflare challenge not detected');
    }

    // 4a. Turnstile: drive the checkbox while the clearance watcher runs.
    if (isTurnstile(challengeType)) {
      const solver = solveTurnstile(page, {
        proxyEnabled: options.proxyEnabled,
        signal,
        deadline,
        onAttempt: (attempt) => attempts.push(attempt)
      });
      const raced = await raceClearance(clearance.promise, solver, guards, signal);
      if ('clearance' in raced) return finish(raced.clearance);

      if (raced.value.success) {
        const after = await raceClearance(
          clearance.promise,
          sleep(Math.min(TURNSTILE_CLEARANCE_WAIT_MS, remaining()), signal),
          guards,
          signal
        );
        if ('clearance' in after) return finish(after.clearance);
        return finish(null, 'turnstile_clearance_missing');
      }
      if (raced.value.error === 'turnstile_widget_timeout') {
        throw new AppError('widget_unavailable', 'Turnstile widget did not become ready');
      }
      return finish(null, raced.value.error ?? 'turnstile_token_missing');
    }

    // 4b. Classic JS/managed challenge: Cloudflare resolves it itself; wait
    // for the cookie while the hang watcher catches a stuck verification.
    const classic = await raceClearance(
      clearance.promise,
      sleep(Math.min(CLASSIC_CLEARANCE_WAIT_MS, remaining()), signal),
      guards,
      signal
    );
    if ('clearance' in classic) return finish(classic.clearance);
    return finish(null, 'clearance_not_found');
  } finally {
    clearance.stop();
    hangs.stop();
    abort.stop();
    options.signal.removeEventListener('abort', onAbort);
    cancel.abort();
  }
}

async function raceClearance<T>(
  clearance: Promise<Cookie>,
  work: Promise<T>,
  guards: Promise<never>[],
  signal: AbortSignal
): Promise<ClearanceRace<T>> {
  const racers: Array<Promise<ClearanceRace<T>>> = [
    clearance.then((cookie) => ({ clearance: cookie })),
    work.then((value) => ({ value }))
  ];
  for (const guard of guards) racers.push(guard as unknown as Promise<ClearanceRace<T>>);
  try {
    const winner = await Promise.race(racers);
    if (!('clearance' in winner) && signal.aborted) {
      throw new AppError('cancelled', 'the clearance run was cancelled');
    }
    return winner;
  } finally {
    work.catch(() => {});
  }
}

function abortGuard(signal: AbortSignal): WatchHandle {
  let onAbort: (() => void) | undefined;
  const promise = new Promise<never>((_, reject) => {
    const cancel = (): void => reject(new AppError('cancelled', 'the clearance run was cancelled'));
    if (signal.aborted) {
      cancel();
      return;
    }
    onAbort = cancel;
    signal.addEventListener('abort', onAbort, { once: true });
  });
  promise.catch(() => {});
  return {
    promise,
    stop(): void {
      if (onAbort) {
        signal.removeEventListener('abort', onAbort);
        onAbort = undefined;
      }
    }
  };
}

function watchPageHangs(page: Page, proxyEnabled: boolean): WatchHandle {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let firstVerificationAt: number | null = null;
  let firstBlankAt: number | null = null;
  let rejectPromise!: (error: AppError) => void;

  function stop(): void {
    stopped = true;
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  function fail(error: AppError): void {
    if (stopped) return;
    stop();
    rejectPromise(error);
  }

  const promise = new Promise<never>((_, reject) => {
    rejectPromise = reject;
  });
  promise.catch(() => {});

  const tick = async (): Promise<void> => {
    if (stopped) return;
    const now = Date.now();

    const browser = page.context().browser();
    if (!browser || !browser.isConnected()) {
      fail(new AppError('widget_unavailable', 'browser disconnected during challenge'));
      return;
    }

    let currentUrl = '';
    try {
      currentUrl = page.url();
    } catch {
      currentUrl = '';
    }
    const normalized = currentUrl.trim().toLowerCase();
    if (!normalized || normalized === 'about:blank') {
      if (firstBlankAt === null) firstBlankAt = now;
      else if (now - firstBlankAt >= BLANK_PAGE_TIMEOUT_MS) {
        fail(new AppError('widget_unavailable', 'browser stuck on blank page before challenge'));
        return;
      }
    } else {
      firstBlankAt = null;
    }

    let html = '';
    try {
      html = await page.content();
    } catch {
      html = '';
    }
    if (stopped) return;
    const text = html.replace(/\s+/g, ' ').toLowerCase();
    if (text.includes('verification is taking longer than expected')) {
      if (firstVerificationAt === null) firstVerificationAt = now;
      if (proxyEnabled || now - firstVerificationAt >= VERIFICATION_TIMEOUT_MS) {
        fail(
          proxyEnabled
            ? new AppError('proxy_unreachable', 'proxy connection unstable: Cloudflare verification is failing')
            : new AppError('widget_unavailable', 'Cloudflare verification is taking longer than expected')
        );
        return;
      }
    } else {
      firstVerificationAt = null;
    }

    if (!stopped) {
      timer = setTimeout(() => {
        void tick();
      }, HANG_POLL_MS);
    }
  };

  void tick();
  return { promise, stop };
}

async function waitForChallengeElements(
  page: Page,
  timeoutMs: number,
  signal: AbortSignal
): Promise<'classic' | 'turnstile' | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (signal.aborted) return null;
    for (const selector of TURNSTILE_SELECTORS) {
      if ((await page.locator(selector).count().catch(() => 0)) > 0) return 'turnstile';
    }
    for (const selector of CLASSIC_SELECTORS) {
      if ((await page.locator(selector).count().catch(() => 0)) > 0) return 'classic';
    }
    await sleep(250, signal);
  }
  return null;
}

function isProxyTimeoutError(message: string): boolean {
  const normalized = message.toLowerCase();
  const indicators = [
    'timeout',
    'timed out',
    'etimedout',
    'err_proxy_connection_failed',
    'err_tunnel_connection_failed',
    'proxy connection failed',
    'err_connection_timed_out',
    'net::err'
  ];
  return indicators.some((indicator) => normalized.includes(indicator));
}

function navigationError(error: unknown, proxyEnabled: boolean): AppError {
  const message = error instanceof Error ? error.message : String(error);
  if (proxyEnabled && isProxyTimeoutError(message)) {
    return new AppError('proxy_unreachable', 'browser timed out while connecting to proxy');
  }
  return new AppError('widget_unavailable', 'failed to load target page: ' + shortMessage(error));
}
