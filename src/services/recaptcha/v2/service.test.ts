import assert from 'node:assert/strict';
import { test } from 'node:test';
import { proxyAttempts } from '../../../core/proxy.js';
import { newHandles, recaptchaService } from './service.js';
import { escapeHtml, widgetPageHtml } from './page.js';

const KEY = '6Le-wvkSAAAAAPBMRTvw0Q4Muexq9bi0DJwx_mJ-';
const parse = (over: Record<string, unknown>) =>
  recaptchaService.input.safeParse({ siteKey: KEY, domain: 'demo.capmonster.cloud', ...over });

test('a valid input parses and keeps the domain', () => {
  const r = parse({});
  assert.ok(r.success);
  assert.equal(r.data.domain, 'demo.capmonster.cloud');
});

test('a bad siteKey is rejected without echoing it', () => {
  const r = parse({ siteKey: 'a"><script>alert(1)</script>' });
  assert.equal(r.success, false);
  assert.ok(!JSON.stringify(r.error?.issues).includes('script'));
});

test('an injected domain is rejected', () => {
  assert.equal(parse({ domain: 'capmonster.cloud\nCN = evil' }).success, false);
  assert.equal(parse({ domain: 'a.capmonster.cloud\nx' }).success, false);
});

test('the url alias derives the domain', () => {
  const r = recaptchaService.input.safeParse({ siteKey: KEY, url: 'https://Demo.capmonster.cloud/page?x=1' });
  assert.ok(r.success);
  assert.equal(r.data.domain, 'demo.capmonster.cloud');
  assert.equal('url' in r.data, false);
});

test('url and domain must agree, and one is required', () => {
  assert.equal(parse({ url: 'https://other.capmonster.cloud/' }).success, false);
  assert.equal(parse({ url: 'https://demo.capmonster.cloud/' }).success, true);
  assert.equal(recaptchaService.input.safeParse({ siteKey: KEY }).success, false);
});

test('any valid hostname is a target', () => {
  assert.equal(parse({ domain: 'example.com' }).success, true);
  assert.equal(parse({ verifyUrl: 'https://example.com/v', verifyEndpoint: 'https://example.org/v' }).success, true);
});

test('widgetPageHtml escapes the site key', () => {
  assert.equal(escapeHtml(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
  assert.ok(!widgetPageHtml('"><b>').includes('"><b>'));
});

test('newHandles lists only what is new, by type', () => {
  assert.deepEqual(newHandles(['TCPServerWrap', 'Timeout'], ['TCPServerWrap', 'Timeout', 'Timeout', 'TCPSocketWrap']), [
    'Timeout',
    'TCPSocketWrap'
  ]);
  assert.deepEqual(newHandles(['Timeout'], []), []);
});

test('a widget retry steps to the next proxy port and keeps the credentials', () => {
  const tries = proxyAttempts('http://u-1:p+w@gw.example.com:10001', 2);
  assert.equal(tries.length, 3);
  assert.equal(tries[0], 'http://u-1:p+w@gw.example.com:10001');
  const second = new URL(tries[1]!);
  assert.equal(second.port, '10002');
  assert.equal(second.username, 'u-1');
  assert.equal(decodeURIComponent(second.password), 'p+w');
  assert.equal(new URL(tries[2]!).port, '10003');
});

test('no proxy, no port or no retries means a single attempt', () => {
  assert.deepEqual(proxyAttempts(undefined, 2), [undefined]);
  assert.deepEqual(proxyAttempts('http://gw.example.com', 2), ['http://gw.example.com']);
  assert.deepEqual(proxyAttempts('http://gw.example.com:10001', 0), ['http://gw.example.com:10001']);
  assert.equal(proxyAttempts('http://gw.example.com:65535', 2).length, 1);
});
