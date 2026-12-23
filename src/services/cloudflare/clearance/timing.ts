// Abortable pauses for the Cloudflare clearance solver.
//
// Limits:
//   - an aborted signal ends a pause early; callers check signal.aborted and bail
//   - a pause never keeps the process alive after the run it belongs to is gone

export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted || ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setTimeout>;
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

export function randomPause(minMs: number, maxMs: number, signal: AbortSignal): Promise<void> {
  return sleep(minMs + Math.random() * (maxMs - minMs), signal);
}
