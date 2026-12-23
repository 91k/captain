// Watch the browser context for the cf_clearance cookie.
//
// The cookie is the solution: as soon as it lands in the context's cookie jar
// the solve is over, even if the challenge page is still busy. A response
// header check and a short poll catch it whether it was set by HTTP or by JS.
//
// Limits:
//   - the poll sees a cookie written by page JS at the next tick (150 ms);
//     HttpOnly cookies could never be seen by a document.cookie hook anyway
//   - stop() only stops the watcher; the pending promise stays pending, which
//     is what the caller wants when another branch of the race already won

import type { BrowserContext, Cookie, Response } from 'patchright';

export interface ClearanceWatch {
  promise: Promise<Cookie>;
  stop(): void;
}

const POLL_INTERVAL_MS = 150;
const CLEARANCE_HEADER = /cf_clearance=/i;

export function findClearance(cookies: readonly Cookie[]): Cookie | undefined {
  return cookies.find((cookie) => cookie.name === 'cf_clearance');
}

/** The cookie without its value, safe for the run record. */
export function cookieMeta(cookie: Cookie): Record<string, unknown> {
  return {
    name: cookie.name,
    domain: cookie.domain,
    path: cookie.path,
    expires: cookie.expires,
    httpOnly: cookie.httpOnly,
    secure: cookie.secure,
    sameSite: cookie.sameSite
  };
}

export function watchClearance(context: BrowserContext): ClearanceWatch {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let checking = false;
  let settle!: (cookie: Cookie) => void;
  const promise = new Promise<Cookie>((resolve) => {
    settle = resolve;
  });

  function stop(): void {
    if (stopped) return;
    stopped = true;
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    context.off('response', onResponse);
  }

  async function check(): Promise<void> {
    if (stopped || checking) return;
    checking = true;
    try {
      const cookies = await context.cookies();
      if (stopped) return;
      const cookie = findClearance(cookies);
      if (cookie) {
        stop();
        settle(cookie);
      }
    } catch {
      // The context is closing during teardown; the run is already over.
    } finally {
      checking = false;
    }
  }

  function schedule(): void {
    if (stopped) return;
    timer = setTimeout(() => {
      void check().then(() => {
        if (!stopped) schedule();
      });
    }, POLL_INTERVAL_MS);
  }

  function onResponse(response: Response): void {
    if (stopped) return;
    const header = response.headers()['set-cookie'];
    if (header && CLEARANCE_HEADER.test(header)) void check();
  }

  context.on('response', onResponse);
  schedule();
  void check();

  return { promise, stop };
}
