import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Cookie } from 'patchright';
import { cookieMeta, findClearance } from './clearance.js';
import { detectFromHtml, isTurnstile } from './detect.js';
import { decodeEncPageHtml, extractRayIdFromHtml } from './ray.js';
import { cloudflareClearanceService } from './service.js';
import { sleep } from './timing.js';

const parse = (over: Record<string, unknown>) =>
  cloudflareClearanceService.input.safeParse({ url: 'https://example.com/challenge', ...over });

test('the service registry metadata says browser, no model', () => {
  assert.equal(cloudflareClearanceService.id, 'cloudflare');
  assert.equal(cloudflareClearanceService.kind, 'solve');
  assert.deepEqual(cloudflareClearanceService.requires, { browser: true, model: false });
});

test('a valid input parses, and unknown fields are rejected', () => {
  assert.equal(parse({}).success, true);
  assert.equal(parse({ proxy: 'http://user:pass@proxy.example:10001' }).success, true);
  assert.equal(parse({ proxy: 'http://proxy.example:10001', useProxy: false }).success, true);
  assert.equal(parse({ useProxy: 'yes' }).success, false);
  assert.equal(parse({ url: 'ftp://example.com/file' }).success, false);
  assert.equal(parse({ url: 'not a url' }).success, false);
  assert.equal(
    cloudflareClearanceService.input.safeParse({ proxy: 'http://proxy.example:8080' }).success,
    false
  );
});

test('userAgent must be a non-empty string and is trimmed', () => {
  const r = parse({ userAgent: '  CaptainTest/1.0  ' });
  assert.ok(r.success);
  assert.equal(r.data.userAgent, 'CaptainTest/1.0');
  assert.equal(parse({ userAgent: '   ' }).success, false);
});

test('encPage accepts base64 HTML and rejects garbage', () => {
  const html = '<html><div data-ray="abc123"></div></html>';
  const encoded = Buffer.from(html, 'utf8').toString('base64');
  const r = parse({ encPage: encoded });
  assert.ok(r.success);
  assert.equal(decodeEncPageHtml(encoded), html);
  assert.equal(parse({ encPage: '!!!not-base64!!!' }).success, false);
  assert.equal(parse({ encPage: '   ' }).success, true);
});

test('Ray IDs are read from the encPage markup patterns', () => {
  assert.equal(extractRayIdFromHtml('<div data-ray="86a1b2c3d4e5"></div>'), '86a1b2c3d4e5');
  assert.equal(extractRayIdFromHtml('<input name="cf-ray" value="deadbeef1234">'), 'deadbeef1234');
  assert.equal(extractRayIdFromHtml('Ray ID: 0123456789ab'), '0123456789ab');
  assert.equal(extractRayIdFromHtml('<p>no ray here</p>'), null);
});

test('the challenge detector classifies the HTML variants', () => {
  assert.equal(detectFromHtml("ctype: 'non-interactive'"), 'classic-javascript');
  assert.equal(detectFromHtml("ctype: 'managed'"), 'classic-managed');
  assert.equal(
    detectFromHtml("ctype: 'interactive' _cf_chl_opt"),
    'turnstile-non-managed'
  );
  assert.equal(detectFromHtml('<div class="cf-turnstile"></div>'), 'turnstile-non-managed');
  assert.equal(detectFromHtml('data-sitekey="x" managed'), 'turnstile-managed');
  assert.equal(detectFromHtml('<html><body>plain page</body></html>'), null);
  assert.equal(isTurnstile('turnstile-managed'), true);
  assert.equal(isTurnstile('classic-interactive'), false);
});

test('clearance lookup picks cf_clearance and cookieMeta drops the value', () => {
  const cookie: Cookie = {
    name: 'cf_clearance',
    value: 'secret-clearance-value',
    domain: '.example.com',
    path: '/',
    expires: 1_900_000_000,
    httpOnly: true,
    secure: true,
    sameSite: 'None'
  };
  assert.equal(findClearance([cookie])?.value, cookie.value);
  assert.equal(findClearance([{ ...cookie, name: 'session' }]), undefined);
  const meta = cookieMeta(cookie);
  assert.equal('value' in meta, false);
  assert.equal(meta.domain, '.example.com');
  assert.equal(meta.httpOnly, true);
});

test('an aborted sleep ends early and a pre-aborted one resolves at once', async () => {
  const already = new AbortController();
  already.abort();
  await sleep(10_000, already.signal);

  const controller = new AbortController();
  const started = Date.now();
  const paused = sleep(10_000, controller.signal);
  setTimeout(() => controller.abort(), 10);
  await paused;
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 500, 'aborted sleep took ' + elapsed + 'ms');
});
