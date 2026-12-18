// Browser session: one isolated context (its own cookies, storage and proxy)
// with one page, opened in a Patchright Chromium shared by every live session,
// and torn down again within a bound.
//
// Shared by every layer. The module knows nothing about any particular
// captcha: it opens a context, it hands out a page, it closes.
//
// Limits:
//   - certificate errors are ignored by default, because the local proxy
//     terminates TLS with a self-signed certificate
//   - teardown is bounded, so a browser transport that refuses to close is
//     reported instead of waited on forever
//   - the browser is launched by the first session and closed by the last
//     one, so a CLI still exits; the launch options (headless, args) are the
//     first session's, and every session shares the browser fingerprint. A
//     crash of the browser fails every live session
//   - Chromium dispatches input per tab, so concurrent sessions do not queue
//     behind one cursor (Firefox/Camoufox did: measured 2026-12-10)
//   - the proxy is per context, so each session keeps its own exit
//   - the session never navigates; that is the caller's job

import { chromium } from 'patchright';
import type { Browser, BrowserContext, Page } from 'patchright';
import { config } from './config.js';

export interface SessionOptions {
  /** Default false. */
  headless?: boolean;
  /** Proxy server url, for example 'http://127.0.0.1:41234'. */
  proxyServer?: string;
  /** Default config.viewport. */
  viewport?: { width: number; height: number };
  userAgent?: string;
  /** Default true. */
  ignoreHTTPSErrors?: boolean;
  /** Appended after config.browserArgs. */
  extraArgs?: string[];
}

// The outcome of the teardown. error holds a bare message, never a key, a
// token, a header or a url query string.
export interface SessionCloseResult {
  browserClosed: boolean;
  contextClosed: boolean;
  error: string | null;
}

export interface BrowserSession {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  close(): Promise<SessionCloseResult>;
}

// Teardown must not hang a run: a browser transport that refuses to close is
// reported instead of waited on forever.
const CLOSE_TIMEOUT_MS = 5000;

// A close error goes into the run record, so it is a bare, short message.
function shortMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.length > 200 ? message.slice(0, 200) + '...' : message;
}

async function closeBounded(
  work: () => Promise<unknown>
): Promise<{ ok: boolean; error: string | null }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), CLOSE_TIMEOUT_MS);
  });
  const settled = work().then(
    () => ({ ok: true, error: null }) as { ok: boolean; error: string | null },
    (err: unknown) => ({ ok: false, error: shortMessage(err) })
  );
  try {
    const outcome = await Promise.race([settled, timeout]);
    if (outcome === 'timeout') {
      return { ok: false, error: 'close timed out after ' + CLOSE_TIMEOUT_MS + 'ms' };
    }
    return outcome;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// A proxy URL split into the shape Playwright wants: credentials go in
// their own fields, never inline in server, or the browser answers a 407 with
// ERR_INVALID_AUTH_CREDENTIALS and never authenticates.
function parseProxy(raw: string): { server: string; username?: string; password?: string } {
  try {
    const u = new URL(raw);
    const username = u.username ? decodeURIComponent(u.username) : undefined;
    const password = u.password ? decodeURIComponent(u.password) : undefined;
    u.username = '';
    u.password = '';
    return {
      server: u.toString(),
      ...(username ? { username } : {}),
      ...(password ? { password } : {})
    };
  } catch {
    return { server: raw };
  }
}

// The browser every live session shares, and how many sessions hold it.
interface Shared {
  browser: Promise<Browser>;
  users: number;
}
let shared: Shared | null = null;

// The shared browser, launched when there is none. release() closes it once
// the last holder lets go; until then it reports success without closing.
async function acquireBrowser(
  options: SessionOptions
): Promise<{ browser: Browser; release: () => Promise<{ ok: boolean; error: string | null }> }> {
  if (!shared) {
    const win = options.viewport ?? config.viewport;
    const entry: Shared = {
      browser: chromium.launch({
        headless: options.headless ?? false,
        // config.browserArgs carries the container's rendering flags; empty on the host.
        args: [
          '--window-size=' + win.width + ',' + win.height,
          ...config.browserArgs,
          ...(options.extraArgs ?? [])
        ]
      }),
      users: 0
    };
    shared = entry;
    // A failed launch or a crashed browser is never handed out again.
    entry.browser.then(
      (browser) => browser.on('disconnected', () => shared === entry && (shared = null)),
      () => shared === entry && (shared = null)
    );
  }
  const entry = shared;
  entry.users += 1;
  let browser: Browser;
  try {
    browser = await entry.browser;
  } catch (err) {
    entry.users -= 1;
    throw err;
  }
  let released = false;
  return {
    browser,
    release: async () => {
      if (released) return { ok: true, error: null };
      released = true;
      entry.users -= 1;
      if (entry.users > 0) return { ok: true, error: null };
      if (shared === entry) shared = null;
      return closeBounded(() => browser.close());
    }
  };
}

// Opens one isolated context with one page in the shared browser.
export async function launchSession(options: SessionOptions = {}): Promise<BrowserSession> {
  const { browser, release } = await acquireBrowser(options);
  let context: BrowserContext;
  let page: Page;
  try {
    context = await browser.newContext({
      ignoreHTTPSErrors: options.ignoreHTTPSErrors !== false,
      // No viewport emulation: the window size is the viewport. An emulated
      // viewport is not applied to the cross-origin reCAPTCHA iframe on a 2x
      // display, so its boxes came out at twice their size and clicks landed
      // outside the challenge, which then closed itself (measured 2026-12-10).
      viewport: null,
      ...(options.proxyServer ? { proxy: parseProxy(options.proxyServer) } : {}),
      ...(options.userAgent ? { userAgent: options.userAgent } : {}),
      ...(config.recordDir ? { recordVideo: { dir: config.recordDir } } : {})
    });
  } catch (err) {
    // The caller never gets a session to close, so the hold is dropped here.
    await release();
    throw err;
  }
  try {
    // ponytail: the trace holds every response, the token included; local debugging only.
    if (config.recordDir) await context.tracing.start({ screenshots: true, snapshots: true, sources: false });
    page = await context.newPage();
  } catch (err) {
    await closeBounded(() => context.close());
    await release();
    throw err;
  }

  return {
    browser,
    context,
    page,
    close: async (): Promise<SessionCloseResult> => {
      const result: SessionCloseResult = {
        browserClosed: false,
        contextClosed: false,
        error: null
      };
      if (config.recordDir) {
        const tracePath = config.recordDir + '/trace-' + Date.now() + '.zip';
        await closeBounded(() => context.tracing.stop({ path: tracePath }));
      }
      const contextClosed = await closeBounded(() => context.close());
      result.contextClosed = contextClosed.ok;
      if (!contextClosed.ok && contextClosed.error) result.error = contextClosed.error;
      // True also when other sessions still hold the browser: this session's part is done.
      const browserClosed = await release();
      result.browserClosed = browserClosed.ok;
      if (!browserClosed.ok && browserClosed.error && !result.error) {
        result.error = browserClosed.error;
      }
      return result;
    }
  };
}
