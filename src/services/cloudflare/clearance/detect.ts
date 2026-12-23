// Classify the Cloudflare challenge shown on the page.
//
// Limits:
//   - this reads HTML and DOM only; the PoC's network listener returned before
//     any response arrived, so it never detected anything
//   - a page with no recognisable challenge is 'none', not a guess

import type { Page } from 'patchright';

export type ChallengeType =
  | 'none'
  | 'classic-javascript'
  | 'classic-interactive'
  | 'classic-managed'
  | 'turnstile-non-managed'
  | 'turnstile-managed'
  | 'turnstile-invisible';

export function detectFromHtml(html: string): ChallengeType | null {
  const lower = html.toLowerCase();

  if (lower.includes("ctype: 'non-interactive'")) return 'classic-javascript';
  if (lower.includes("ctype: 'managed'")) return 'classic-managed';

  const interactive = ['ctype: "interactive"', 'ctype:"interactive"', "ctype: 'interactive'"];
  if (interactive.some((pattern) => lower.includes(pattern)) && lower.includes('_cf_chl_opt')) {
    return 'turnstile-non-managed';
  }

  if (
    lower.includes('cf-turnstile') ||
    lower.includes('data-sitekey') ||
    lower.includes('challenges.cloudflare.com')
  ) {
    return lower.includes('managed') ? 'turnstile-managed' : 'turnstile-non-managed';
  }

  return null;
}

export function isTurnstile(type: ChallengeType): boolean {
  return type === 'turnstile-non-managed' || type === 'turnstile-managed' || type === 'turnstile-invisible';
}

export async function detectChallenge(page: Page): Promise<ChallengeType> {
  const html = await page.content().catch(() => '');
  const fromHtml = detectFromHtml(html);
  if (fromHtml) return fromHtml;

  const count = (selector: string): Promise<number> =>
    page.locator(selector).count().catch(() => 0);

  const [turnstile, siteKey, stage, response, iframe] = await Promise.all([
    count('.cf-turnstile'),
    count('[data-sitekey]'),
    count('#challenge-stage, .challenge-stage'),
    count('[name="cf-turnstile-response"]'),
    count('iframe[src*="challenges.cloudflare.com"]')
  ]);

  if (turnstile > 0 || siteKey > 0 || iframe > 0) return 'turnstile-non-managed';
  if (stage > 0 || response > 0) return 'classic-interactive';

  const cookies = await page.context().cookies().catch(() => []);
  if (cookies.some((cookie) => cookie.name === 'cf_clearance')) return 'classic-javascript';
  return 'none';
}
