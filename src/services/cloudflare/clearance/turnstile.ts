// Click the Turnstile checkbox on a Cloudflare challenge page, with retries.
//
// The solver clicks like a person and retries when the widget goes idle
// without issuing a token. The clearance cookie itself is watched by
// clearance.ts; this module only drives the widget until a token appears.
//
// Limits:
//   - it finds the checkbox by the selectors the PoC used; a new widget layout
//     fails as turnstile_token_missing rather than guessing coordinates
//   - the wait budget is the PoC's forced re-click interval (7 s, or 15 s with
//     a proxy); token waits longer than that never happened in the PoC

import type { Frame, Locator, Page } from 'patchright';
import { moveMouseHuman, randomPointInBox } from '../../../core/humanize.js';
import { randomPause } from './timing.js';

export type TurnstileOutcome =
  | 'token'
  | 'idle'
  | 'timeout'
  | 'click_failed'
  | 'loading_timeout'
  | 'widget_missing';

export interface TurnstileAttempt {
  attempt: number;
  clicked: boolean;
  loading: boolean;
  outcome: TurnstileOutcome;
}

export interface TurnstileOptions {
  proxyEnabled: boolean;
  signal: AbortSignal;
  deadline: number;
  onAttempt?: (attempt: TurnstileAttempt) => void;
}

export interface TurnstileResult {
  success: boolean;
  error: string | null;
}

interface TimingProfile {
  maxClickAttempts: number;
  loadingDetectTimeoutMs: number;
  idleGraceMs: number;
  reclickIntervalMs: number;
  widgetReadyTimeoutMs: number;
}

function timingFor(proxyEnabled: boolean): TimingProfile {
  if (proxyEnabled) {
    return {
      maxClickAttempts: 9,
      loadingDetectTimeoutMs: 18_000,
      idleGraceMs: 3_500,
      reclickIntervalMs: 15_000,
      widgetReadyTimeoutMs: 45_000
    };
  }
  return {
    maxClickAttempts: 4,
    loadingDetectTimeoutMs: 10_000,
    idleGraceMs: 2_000,
    reclickIntervalMs: 7_000,
    widgetReadyTimeoutMs: 45_000
  };
}

export async function solveTurnstile(page: Page, options: TurnstileOptions): Promise<TurnstileResult> {
  const timing = timingFor(options.proxyEnabled);

  try {
    const ready = await waitForWidgetReady(page, timing.widgetReadyTimeoutMs, options);
    if (!ready) {
      if (options.signal.aborted) return { success: false, error: 'cancelled' };
      if (Date.now() >= options.deadline) return { success: false, error: 'deadline' };
      return { success: false, error: 'turnstile_widget_timeout' };
    }

    for (let attempt = 1; attempt <= timing.maxClickAttempts; attempt++) {
      if (options.signal.aborted) return { success: false, error: 'cancelled' };
      if (Date.now() >= options.deadline) return { success: false, error: 'deadline' };

      if (attempt > 1) {
        const quick = await waitForWidgetReady(page, options.proxyEnabled ? 12_000 : 5_000, options);
        if (!quick) {
          const recovered = await waitForWidgetReady(page, timing.widgetReadyTimeoutMs, options);
          if (!recovered) {
            options.onAttempt?.({ attempt, clicked: false, loading: false, outcome: 'widget_missing' });
            break;
          }
        }
      }

      const checkbox = await findCheckboxLocator(page);
      if (!checkbox) {
        options.onAttempt?.({ attempt, clicked: false, loading: false, outcome: 'click_failed' });
        await randomPause(800, 1500, options.signal);
        continue;
      }

      const clicked = await performHumanClick(page, checkbox, options.signal);
      if (!clicked) {
        options.onAttempt?.({ attempt, clicked: false, loading: false, outcome: 'click_failed' });
        await randomPause(800, 1500, options.signal);
        continue;
      }

      const loading = await waitForLoadingState(page, timing.loadingDetectTimeoutMs, options);
      if (!loading) {
        options.onAttempt?.({ attempt, clicked: true, loading: false, outcome: 'loading_timeout' });
        await randomPause(600, 1200, options.signal);
        continue;
      }

      const result = await waitForTokenOrReclick(page, timing.reclickIntervalMs, timing, options);
      if (result.token) {
        options.onAttempt?.({ attempt, clicked: true, loading: true, outcome: 'token' });
        return { success: true, error: null };
      }
      if (result.reason === 'aborted') return { success: false, error: 'cancelled' };

      options.onAttempt?.({
        attempt,
        clicked: true,
        loading: true,
        outcome: result.reason === 'idle' ? 'idle' : 'timeout'
      });
      await randomPause(1800, 3200, options.signal);
    }

    return {
      success: false,
      error: options.signal.aborted ? 'cancelled' : 'turnstile_token_missing'
    };
  } catch {
    return { success: false, error: 'turnstile_error' };
  }
}

async function findCheckboxLocator(page: Page): Promise<Locator | null> {
  const inlineSelectors = [
    ".cf-turnstile [role='checkbox']",
    ".cf-turnstile input[type='checkbox']",
    '.cf-turnstile .cb-i',
    "[data-sitekey] [role='checkbox']",
    "[data-sitekey] input[type='checkbox']"
  ];
  for (const selector of inlineSelectors) {
    const locator = page.locator(selector).first();
    if ((await locator.count().catch(() => 0)) > 0) return locator;
  }

  for (const frame of await collectTurnstileFrames(page)) {
    for (const selector of ['label[for]', "input[type='checkbox']", "[role='checkbox']", '.cb-i']) {
      const locator = frame.locator(selector).first();
      if ((await locator.count().catch(() => 0)) > 0) return locator;
    }
  }
  return null;
}

async function collectTurnstileFrames(page: Page): Promise<Frame[]> {
  const frames = page.frames();
  const found: Frame[] = [];

  for (const frame of frames) {
    if (isTurnstileFrameUrl(frame.url())) {
      found.push(frame);
      continue;
    }
    const hasWidget = await frame
      .evaluate(() =>
        Boolean(
          document.querySelector(".cf-turnstile, [data-sitekey], [name='cf-turnstile-response']")
        )
      )
      .catch(() => false);
    if (hasWidget) found.push(frame);
  }

  if (found.length === 0) {
    const handle = await page
      .waitForSelector('iframe[src*="challenges.cloudflare.com"]', { timeout: 3000 })
      .catch(() => null);
    if (handle) {
      const frame = await handle.contentFrame();
      if (frame) found.push(frame);
    }
  }
  return found;
}

function isTurnstileFrameUrl(url: string): boolean {
  return url.includes('challenges.cloudflare.com') || url.includes('turnstile') || url.includes('cf-chl');
}

async function performHumanClick(page: Page, locator: Locator, signal: AbortSignal): Promise<boolean> {
  try {
    await locator.waitFor({ state: 'visible', timeout: 10_000 });
  } catch {
    return false;
  }
  if (signal.aborted) return false;

  const box = await locator.boundingBox().catch(() => null);
  if (!box) {
    await locator.click();
    return true;
  }

  const point = randomPointInBox(box);
  await moveMouseHuman(page, point.x, point.y);
  await randomPause(140, 320, signal);
  if (signal.aborted) return false;
  await page.mouse.down();
  await randomPause(80, 160, signal);
  if (signal.aborted) return false;
  await page.mouse.up();
  return true;
}

async function waitForWidgetReady(
  page: Page,
  timeoutMs: number,
  options: TurnstileOptions
): Promise<boolean> {
  const selectors = [
    '.cf-turnstile',
    "iframe[src*='challenges.cloudflare.com']",
    "[name='cf-turnstile-response']",
    "form[action*='turnstile']",
    'div[data-sitekey]',
    '.cf-challenge'
  ];
  const deadline = Math.min(Date.now() + timeoutMs, options.deadline);
  while (Date.now() < deadline) {
    if (options.signal.aborted) return false;
    for (const selector of selectors) {
      if ((await page.locator(selector).count().catch(() => 0)) > 0) return true;
    }
    await randomPause(200, 400, options.signal);
  }
  return false;
}

async function waitForLoadingState(
  page: Page,
  timeoutMs: number,
  options: TurnstileOptions
): Promise<boolean> {
  const deadline = Math.min(Date.now() + timeoutMs, options.deadline);
  while (Date.now() < deadline) {
    if (options.signal.aborted) return false;
    if (await isWidgetLoading(page)) return true;
    await randomPause(120, 260, options.signal);
  }
  return false;
}

export async function isWidgetLoading(page: Page): Promise<boolean> {
  try {
    return await page.evaluate(() => {
      const roots = Array.from(
        document.querySelectorAll(
          ".cf-turnstile, [data-sitekey], [data-callback], form[action*='turnstile']"
        )
      );
      const inspect = roots.length ? roots : [document.body ?? document.documentElement];
      return inspect.some((root) => {
        if (!root) return false;
        const spinner = root.querySelector(
          ".cb-l, .cf-spinner, .cf-turnstile .loading, .cf-turnstile .icon-animation, [data-state='loading']"
        );
        const ariaBusy =
          root.getAttribute('aria-busy') === 'true' || root.querySelector("[aria-busy='true']") !== null;
        const status = root.textContent?.toLowerCase() ?? '';
        const textHint =
          status.includes('verifying') ||
          status.includes('checking') ||
          status.includes('browser') ||
          status.includes('confirm');
        return Boolean(spinner || ariaBusy || textHint);
      });
    });
  } catch {
    return false;
  }
}

async function waitForTokenOrReclick(
  page: Page,
  maxWaitMs: number,
  timing: TimingProfile,
  options: TurnstileOptions
): Promise<{ token: string | null; reason: 'idle' | 'timeout' | 'aborted' | null }> {
  const deadline = Math.min(Date.now() + maxWaitMs, options.deadline);
  let lastLoadingSeen = Date.now();

  while (Date.now() < deadline) {
    if (options.signal.aborted) return { token: null, reason: 'aborted' };
    const token = await page
      .locator('input[name="cf-turnstile-response"]')
      .first()
      .inputValue()
      .catch(() => '');
    if (token && token.length > 10) return { token, reason: null };

    if (await isWidgetLoading(page)) {
      lastLoadingSeen = Date.now();
    } else if (Date.now() - lastLoadingSeen > timing.idleGraceMs) {
      return { token: null, reason: 'idle' };
    }

    await randomPause(400, 800, options.signal);
  }
  return { token: null, reason: options.signal.aborted ? 'aborted' : 'timeout' };
}
