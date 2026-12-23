// The Cloudflare clearance service: navigate to a protected page in a real
// browser and return its cf_clearance cookie value as the token.
//
// Limits:
//   - no model is involved; the service clicks a Turnstile checkbox when one
//     is shown and otherwise waits for Cloudflare's own JS challenge
//   - the cookie value is the token and appears only in the outcome; the
//     detail keeps its metadata (domain, path, expiry) without the value
//   - an optional encPage (base64 HTML) is used only to compare Ray IDs; it is
//     never injected into the browser

import { z } from 'zod';
import { launchSession, type BrowserSession } from '../../../core/browser.js';
import type { Service, ServiceEnv, ServiceOutcome } from '../../../core/contract.js';
import { AppError } from '../../../core/errors.js';
import { pageLabel, tokenMeta } from '../../../core/records.js';
import { emptyUsage } from '../../../core/usage.js';
import { cookieMeta } from './clearance.js';
import { decodeEncPageHtml, extractRayIdFromHtml, extractRayIdFromPage } from './ray.js';
import { shortMessage, solveClearance } from './solve.js';

const cloudflareInputBase = z
  .object({
    url: z.url({ protocol: /^https?$/ }),
    proxy: z.url().optional(),
    useProxy: z.boolean().optional(),
    userAgent: z.string().trim().min(1).optional(),
    encPage: z.string().optional()
  })
  .strict();

const cloudflareInputSchema = cloudflareInputBase.superRefine((value, ctx) => {
  if (value.encPage === undefined || !value.encPage.trim()) return;
  try {
    decodeEncPageHtml(value.encPage);
  } catch {
    ctx.addIssue({ code: 'custom', path: ['encPage'], message: 'encPage must be valid base64 HTML' });
  }
});

export type CloudflareInput = z.infer<typeof cloudflareInputSchema>;

export const cloudflareClearanceService: Service<CloudflareInput> = {
  id: 'cloudflare',
  kind: 'solve',
  requires: { browser: true, model: false },
  input: cloudflareInputSchema,
  async run(input: CloudflareInput, env: ServiceEnv): Promise<ServiceOutcome> {
    if (env.signal.aborted) throw new AppError('cancelled', 'the clearance run was cancelled');
    env.progress.phase('solving');

    const encHtml = input.encPage?.trim() ? decodeEncPageHtml(input.encPage) : null;
    const expectedRayId = encHtml ? extractRayIdFromHtml(encHtml) : null;
    const proxyServer = input.useProxy === false ? undefined : input.proxy;
    const detail: Record<string, unknown> = {
      page: pageLabel(input.url),
      domain: new URL(input.url).hostname.toLowerCase(),
      challengeType: null,
      attempts: [],
      cookie: null,
      tokenMeta: tokenMeta(null),
      rayId: null,
      teardown: null
    };

    let session: BrowserSession;
    try {
      session = await launchSession({
        headless: env.config.headless,
        proxyServer,
        viewport: env.config.viewport,
        userAgent: input.userAgent
      });
    } catch (error) {
      throw new AppError('widget_unavailable', 'browser did not start: ' + shortMessage(error));
    }

    try {
      const result = await solveClearance(session.page, {
        url: input.url,
        signal: env.signal,
        proxyEnabled: Boolean(proxyServer)
      });
      detail.challengeType = result.challengeType;
      detail.attempts = result.attempts;
      detail.solveMs = result.solveMs;
      if (result.error) detail.error = result.error;

      if (!result.cookie) {
        detail.tokenMeta = tokenMeta(null);
        return {
          status: 'fail',
          token: null,
          reason: 'blocked',
          usage: emptyUsage(),
          detail
        };
      }

      const solvedRayId = await extractRayIdFromPage(session.page);
      const matched = expectedRayId && solvedRayId ? expectedRayId === solvedRayId : null;
      detail.rayId = { expected: expectedRayId, solved: solvedRayId, matched };
      detail.cookie = cookieMeta(result.cookie);
      detail.tokenMeta = tokenMeta(result.cookie.value);
      if (matched === false) {
        throw new AppError('internal', 'Ray ID mismatch: solved a different challenge than encPage');
      }

      return {
        status: 'success',
        token: result.cookie.value,
        usage: emptyUsage(),
        detail
      };
    } finally {
      detail.teardown = await session.close();
    }
  }
};
