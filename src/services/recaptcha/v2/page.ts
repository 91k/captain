// The widget page and the browser session that drives it.
//
// Part of the recaptcha service. The page is a minimal captain-owned page that
// hosts the reCAPTCHA widget. It must be served under the target hostname over
// https, because the anchor URL carries a base64 "co" origin that the widget
// compares against the page origin; see core/proxy.ts.
//
// Limits:
//   - the browser is launched with certificate errors ignored, because the
//     proxy terminates TLS with a self-signed certificate
//   - the widget is the real one, so this module can drive it but cannot
//     predict what it will ask
//   - the browser lifecycle lives here, so the service that owns the page
//     also owns its teardown

import type { Page } from 'patchright';
import { launchSession, type SessionCloseResult } from '../../../core/browser.js';
import { humanClickBox } from '../../../core/humanize.js';
import { ANCHOR_IFRAME } from './dom.js';

export interface OpenWidgetPageOptions {
  targetHost: string;
  proxyPort: number;
  // A real page to solve on, instead of the captain widget page served under the
  // target host. When set, the browser goes straight to it.
  url?: string;
  // The proxy for a real page; the widget page always uses the local one.
  proxyServer?: string;
  headless?: boolean;
  viewport?: { width: number; height: number };
  userAgent?: string;
  timeoutMs?: number;
}

export interface WidgetPage {
  page: Page;
  anchorSrc: string | null;
  coDecoded: string | null;
  close(): Promise<SessionCloseResult>;
}

// The widget page. The site key is the only thing that varies.
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function widgetPageHtml(siteKey: string): string {
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<title>captain widget page</title>',
    '<style>body{font-family:system-ui,sans-serif;margin:48px;color:#222}.g-recaptcha{margin-top:24px}</style>',
    '</head>',
    '<body>',
    '<h1>captain local widget page</h1>',
    '<p>Served by the captain proxy under the target hostname.</p>',
    '<div class="g-recaptcha" data-sitekey="' + escapeHtml(siteKey) + '"></div>',
    '<script src="https://www.google.com/recaptcha/api.js" async defer></script>',
    '</body>',
    '</html>'
  ].join('\n');
}

// Decodes the base64 "co" parameter of the anchor URL, which holds the origin
// the widget believes it is running on.
export function decodeCo(anchorSrc: string | null): string | null {
  if (!anchorSrc) return null;
  const match = /[?&]co=([^&]+)/.exec(anchorSrc);
  if (!match) return null;
  try {
    return Buffer.from(match[1].replace(/\.+$/, ''), 'base64').toString('utf8');
  } catch {
    return null;
  }
}

// Launches the browser through the proxy and opens the widget page.
//
// The session is closed before the error is rethrown, so a failed navigation
// never leaves a browser behind.
export async function openWidgetPage(options: OpenWidgetPageOptions): Promise<WidgetPage> {
  const timeout = options.timeoutMs ?? 45_000;

  const session = await launchSession({
    headless: options.headless ?? false,
    proxyServer: options.url ? options.proxyServer : 'http://127.0.0.1:' + options.proxyPort,
    viewport: options.viewport ?? { width: 1280, height: 800 },
    userAgent: options.userAgent
  });

  try {
    await session.page.goto(options.url ?? 'https://' + options.targetHost + '/', {
      waitUntil: 'domcontentloaded',
      timeout
    });
    await session.page.waitForSelector(ANCHOR_IFRAME, { timeout });

    const anchorSrc = await session.page.locator(ANCHOR_IFRAME).first().getAttribute('src');

    return {
      page: session.page,
      anchorSrc,
      coDecoded: decodeCo(anchorSrc),
      close: session.close
    };
  } catch (err) {
    await session.close();
    throw err;
  }
}

// Clicks the anchor checkbox with a humanised mouse move.
export async function clickCheckbox(page: Page): Promise<{ x: number; y: number }> {
  const anchor = page.frameLocator(ANCHOR_IFRAME).first().locator('#recaptcha-anchor');
  const box = await anchor.boundingBox();
  if (!box) throw new Error('anchor checkbox has no box');
  return humanClickBox(page, box);
}
