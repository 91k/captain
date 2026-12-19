// The reCAPTCHA service: one captcha, one folder, one contract.
//
// The service owns the whole solve: it starts the local widget proxy, opens
// the widget page through the proxy, runs the solve loop, and optionally
// replays the token into the target's own check. It writes no record and
// prints nothing: the CLI and the API own those.
//
// Limits:
//   - the token is returned in the outcome and nowhere else; the detail
//     carries only the token's length and hash prefix
//   - the widget page is served under the target hostname over https, because
//     the anchor URL carries a base64 "co" origin the widget compares against
//     the page origin
//   - the browser session and the proxy are torn down in a finally block, so
//     a failed run leaves nothing behind
//   - "the challenge was attempted and not solved" is a fail with a reason;
//     infrastructure faults are thrown AppErrors

import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type {
  Service,
  ServiceEnv,
  ServiceOutcome,
  OutcomeStatus,
  Reason,
  VerifyInput,
  VerifyOutcome
} from '../../../core/contract.js';
import { AppError } from '../../../core/errors.js';
import { isHostname, proxyAttempts, startWidgetProxy, type WidgetProxy } from '../../../core/proxy.js';
import { tokenMeta } from '../../../core/records.js';
import { openWidgetPage, widgetPageHtml, type WidgetPage } from './page.js';
import { solveChallenge, type SolveResult } from './solve.js';
import { replayToken } from './verify.js';

function hostOf(url: string): string {
  return new URL(url).hostname.toLowerCase();
}

const recaptchaInputBase = z
  .object({
    siteKey: z.string().regex(/^[A-Za-z0-9_-]{20,64}$/, 'siteKey is not a valid site key'),
    domain: z.string().trim().toLowerCase().optional(),
    // An alias for domain: the hostname of the url becomes the domain.
    url: z.url({ protocol: /^https?$/ }).optional(),
    method: z.enum(['positional', 'perTile', 'ensemble', 'boxes']).optional(),
    maxRounds: z.number().int().min(1).optional(),
    verifyUrl: z.url().optional(),
    verifyEndpoint: z.url().optional(),
    proxy: z.url().optional(),
    userAgent: z.string().optional(),
    // Scales the humanisation and wait delays: 1 is the measured default, 0.5
    // roughly halves them. The model calls and the frame reads are not scaled.
    pace: z.number().positive().max(4).optional()
  })
  .strict();

// The messages name the field and never echo the value.
const recaptchaInputSchema = recaptchaInputBase
  .superRefine((value, ctx) => {
    const bad = (path: string, message: string): void => {
      ctx.addIssue({ code: 'custom', path: [path], message });
    };
    const fromUrl = value.url ? hostOf(value.url) : undefined;
    if (value.domain === undefined && fromUrl === undefined) bad('domain', 'domain or url is required');
    else if (value.domain !== undefined && fromUrl !== undefined && value.domain !== fromUrl) {
      bad('url', 'url does not match domain');
    }
    const domain = value.domain ?? fromUrl;
    if (domain !== undefined && !isHostname(domain)) bad('domain', 'domain is not a valid hostname');
  })
  .transform(({ url, domain, ...rest }) => ({ ...rest, domain: (domain ?? hostOf(url as string)) as string }));

export type RecaptchaInput = z.infer<typeof recaptchaInputSchema>;

// What the teardown left behind. openHandles lists the resources that are
// new since before the proxy and browser started, never a token or a url.
interface Teardown {
  browserClosed: boolean;
  contextClosed: boolean;
  error: string | null;
  openHandles: string[];
}

// The target cannot verify at all, which is not a rejection. verify.ts
// decides that; this module only reads the verdict.

// The handles in after that are not in before, by type name: the count per
// type after minus before, each positive count listed that many times.
export function newHandles(before: readonly string[], after: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const name of before) counts.set(name, (counts.get(name) ?? 0) - 1);
  for (const name of after) counts.set(name, (counts.get(name) ?? 0) + 1);
  const out: string[] = [];
  for (const [name, count] of counts) for (let i = 0; i < count; i++) out.push(name);
  return out;
}

// A short, bare error message. Never a token, a key or a query string.
function shortMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.length > 200 ? message.slice(0, 200) + '...' : message;
}

// Replays a token into the target's own check.
//
// available is false when the target never verified at all: that is not a
// rejection, so the caller keeps its own status.
async function verifyRecaptcha(input: VerifyInput, env: ServiceEnv): Promise<VerifyOutcome> {
  const result = await replayToken({
    token: input.token,
    pageUrl: input.url,
    endpoint: input.endpoint,
    headless: env.config.headless,
    timeoutMs: env.config.replayTimeoutMs,
    corrupt: input.corrupt
  });
  return {
    ok: result.ok,
    available: result.available,
    // The replay result plus the token's meta. Never the token itself.
    detail: { ...result, ...tokenMeta(input.token) }
  };
}

export const recaptchaService: Service<RecaptchaInput> & {
  verify(input: VerifyInput, env: ServiceEnv): Promise<VerifyOutcome>;
} = {
  id: 'recaptcha-v2',
  kind: 'solve',
  requires: { browser: true, model: true },
  input: recaptchaInputSchema,
  async run(input: RecaptchaInput, env: ServiceEnv): Promise<ServiceOutcome> {
    if (env.signal.aborted) throw new AppError('cancelled', 'the recaptcha run was cancelled');
    const solveUrl = env.config.solveUrl;
    env.progress.phase('solving');
    const handlesBefore = process.getActiveResourcesInfo();

    const method = input.method ?? env.config.modelMethod;
    const detail: Record<string, unknown> = {
      domain: input.domain,
      siteKey: input.siteKey,
      method,
      coDecoded: null,
      rounds: [],
      teardown: null,
      verification: null
    };

    let proxy: WidgetProxy | null = null;
    let widget: WidgetPage | null = null;
    const teardown: Teardown = {
      browserClosed: false,
      contextClosed: false,
      error: null,
      openHandles: []
    };
    let solved: SolveResult;

    // A real page can be solved on directly (solveUrl): the
    // widget then runs in its own origin and delivers the token to it, which
    // the captain widget page does not do. Empty keeps the widget page under the
    // target host.
    const screenshotsDir = env.config.solveScreenshotsDir
      ? path.join(
          env.config.solveScreenshotsDir,
          new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomBytes(4).toString('hex')
        )
      : undefined;
    if (screenshotsDir) mkdirSync(screenshotsDir, { recursive: true });

    try {
      // A widget that never loads is almost always a dead exit IP: retry on
      // the next proxy port with a short budget instead of waiting it out.
      const attempts = proxyAttempts(input.proxy, env.config.widgetRetries);
      let lastError: unknown;
      let used = 0;
      for (const upstream of attempts) {
        if (env.signal.aborted) throw new AppError('cancelled', 'the recaptcha run was cancelled');
        used += 1;
        if (!solveUrl) {
          try {
            proxy = await startWidgetProxy({
              targetHost: input.domain,
              page: widgetPageHtml(input.siteKey),
              port: 0,
              certDir: env.config.widgetCertDir,
              upstreamProxy: upstream
            });
          } catch (err) {
            throw new AppError('proxy_unreachable', 'widget proxy did not start: ' + shortMessage(err));
          }
        }
        try {
          widget = await openWidgetPage({
            targetHost: input.domain,
            proxyPort: proxy?.port ?? 0,
            url: solveUrl || undefined,
            proxyServer: solveUrl ? upstream : undefined,
            headless: env.config.headless,
            viewport: env.config.viewport,
            userAgent: input.userAgent,
            timeoutMs: env.config.widgetTimeoutMs
          });
          break;
        } catch (err) {
          // openWidgetPage already closed its browser; this attempt's proxy goes too.
          lastError = err;
          if (proxy) {
            await proxy.close();
            proxy = null;
          }
        }
      }
      detail.widgetAttempts = used;
      if (!widget) {
        throw new AppError(
          'widget_unavailable',
          'widget page did not load after ' + used + ' attempt(s): ' + shortMessage(lastError)
        );
      }

      detail.coDecoded = widget.coDecoded;
      solved = await solveChallenge({
        page: widget.page,
        method: input.method,
        maxRounds: input.maxRounds,
        screenshotsDir,
        signal: env.signal,
        progress: env.progress,
        pace: input.pace
      });
    } finally {
      if (widget) {
        const closed = await widget.close();
        teardown.browserClosed = closed.browserClosed;
        teardown.contextClosed = closed.contextClosed;
        teardown.error = closed.error;
      }
      if (proxy) await proxy.close();
      // Sampled after the teardown, so a handle that was still open shows up.
      // Only the new ones count: the host process's own sockets are not a leak.
      // A closed listener's handle is released a loop turn after close()
      // resolves, so sample after a short settle. Pooled keep-alive sockets
      // to the model API may still show here; they close on their own.
      await new Promise((resolve) => setTimeout(resolve, 100));
      teardown.openHandles = newHandles(handlesBefore, process.getActiveResourcesInfo());
      detail.teardown = teardown;
    }

    detail.rounds = solved.rounds;
    if (solved.error) detail.error = solved.error;

    let token: string | null = solved.token ?? null;
    let status: OutcomeStatus;
    let reason: Reason | undefined;
    if (solved.outcome === 'token' || solved.outcome === 'pass_no_challenge') {
      if (token) {
        status = 'success';
      } else {
        status = 'error';
        reason = 'widget_unavailable';
      }
    } else if (solved.outcome === 'blocked') {
      status = 'fail';
      reason = 'blocked';
    } else if (solved.outcome === 'no_grid') {
      status = 'fail';
      reason = 'no_grid';
    } else if (solved.outcome === 'rounds_exhausted') {
      status = 'fail';
      // The widget never finished drawing the grid: not a wrong answer.
      reason = solved.stalled ? 'grid_stalled' : 'rounds_exhausted';
    } else if (solved.outcome === 'cancelled') {
      status = 'error';
      reason = 'cancelled';
    } else if (solved.tokenLost) {
      // The challenge ended and the widget said it had issued a token, but
      // none reached us: the widget, not the answers.
      status = 'error';
      reason = 'widget_unavailable';
    } else {
      status = 'error';
      reason = 'internal';
    }

    // The token's meta is taken before the token can be dropped, so a rejected
    // token still leaves its length and hash prefix in the record.
    detail.tokenMeta = tokenMeta(token);

    if (token && (input.verifyUrl || input.verifyEndpoint)) {
      env.progress.phase('verifying');
      const verified = await verifyRecaptcha(
        { token, url: input.verifyUrl, endpoint: input.verifyEndpoint },
        env
      );
      if (!verified.available) {
        // The target cannot verify: that is not a rejection, so the status
        // stays as it is.
        detail.verification = { available: false, ...verified.detail };
      } else if (!verified.ok) {
        status = 'fail';
        reason = 'verify_rejected';
        token = null;
        detail.verification = { available: true, ok: false, ...verified.detail };
      } else {
        detail.verification = { available: true, ok: true, ...verified.detail };
      }
    }

    return {
      status,
      token,
      reason,
      usage: solved.usage,
      detail
    };
  },
  verify: verifyRecaptcha
};
