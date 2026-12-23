// Cloudflare Ray ID helpers: decode the optional encPage HTML and read the Ray
// ID from HTML or from the solved page.
//
// Limits:
//   - the Ray ID is only a sanity check; a page can omit it, and then the
//     comparison is skipped rather than guessed
//   - encPage is decoded but never navigated to or injected: its challenge
//     tokens belong to whoever fetched it

import type { Page } from 'patchright';

export function decodeEncPageHtml(raw: string): string {
  const compact = raw.replace(/\s+/g, '');
  if (!compact || compact.length % 4 === 1 || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) {
    throw new Error('encPage must be valid base64 HTML');
  }
  const buffer = Buffer.from(compact, 'base64');
  if (buffer.byteLength === 0) throw new Error('encPage must be valid base64 HTML');
  return buffer.toString('utf8');
}

export function extractRayIdFromHtml(html: string): string | null {
  const patterns = [
    /data-ray[=\s]["']([a-f0-9]+)["']/i,
    /ray[_-]?id[=\s:]["']?([a-f0-9]+)["']?/i,
    /<input[^>]*name=["']?cf-ray["']?[^>]*value=["']([a-f0-9]+)["']/i,
    /cf-ray[=\s:]["']?([a-f0-9]+)["']?/i,
    /data-ray-id=["']([a-f0-9]+)["']/i,
    /Ray ID:\s*([a-f0-9]+)/i
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) return match[1];
  }
  return null;
}

export async function extractRayIdFromPage(page: Page): Promise<string | null> {
  try {
    return await page.evaluate(() => {
      const elements = document.querySelectorAll('[data-ray], [data-ray-id]');
      if (elements.length > 0) {
        const dataRay =
          elements[0].getAttribute('data-ray') || elements[0].getAttribute('data-ray-id');
        if (dataRay) return dataRay;
      }

      const inputs = document.querySelectorAll('input[name="cf-ray"]');
      if (inputs.length > 0) return (inputs[0] as HTMLInputElement).value;

      const bodyText = document.body?.innerText || '';
      const textMatch = bodyText.match(/ray[_\s-]?id[:\s]+([a-f0-9]+)/i);
      if (textMatch?.[1]) return textMatch[1];

      const footer = document.querySelector('footer, .footer, .ray-id');
      if (footer) {
        const footerMatch = footer.textContent?.match(/([a-f0-9]{16,})/i);
        if (footerMatch?.[1]) return footerMatch[1];
      }

      return null;
    });
  } catch {
    return null;
  }
}
