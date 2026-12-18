import assert from 'node:assert/strict';
import { test } from 'node:test';
import { upstreamAuthHeader } from './proxy.js';

test('a proxy url without credentials needs no header', () => {
  assert.equal(upstreamAuthHeader('http://dc.example.com:10001'), null);
});

test('credentials become a basic Proxy-Authorization value', () => {
  const header = upstreamAuthHeader('http://user:pass@dc.example.com:10001');
  assert.ok(header);
  assert.equal(header, 'Basic ' + Buffer.from('user:pass', 'utf8').toString('base64'));
});

test('a plus in the password stays a plus', () => {
  const header = upstreamAuthHeader('http://exampleuser:s3cret+pa55@dc.example.com:10001');
  assert.ok(header);
  const decoded = Buffer.from(header.slice('Basic '.length), 'base64').toString('utf8');
  assert.equal(decoded, 'exampleuser:s3cret+pa55');
});

test('a percent-encoded password is decoded', () => {
  const header = upstreamAuthHeader('http://user:a%2Fb@dc.example.com:10001');
  assert.ok(header);
  const decoded = Buffer.from(header.slice('Basic '.length), 'base64').toString('utf8');
  assert.equal(decoded, 'user:a/b');
});

test('a user without a password still authenticates', () => {
  const header = upstreamAuthHeader('http://user@dc.example.com:10001');
  assert.ok(header);
  const decoded = Buffer.from(header.slice('Basic '.length), 'base64').toString('utf8');
  assert.equal(decoded, 'user:');
});

test('an unparseable url needs no header', () => {
  assert.equal(upstreamAuthHeader('not a url'), null);
});

test('isHostname accepts dns names and rejects injection', async () => {
  const { isHostname } = await import('./proxy.js');
  assert.equal(isHostname('demo.capmonster.cloud'), true);
  assert.equal(isHostname('localhost'), false);
  assert.equal(isHostname('Upper.com'), false);
  assert.equal(isHostname('-a.com'), false);
  assert.equal(isHostname('a-.com'), false);
  assert.equal(isHostname('a.com\nCN = x'), false);
  assert.equal(isHostname('a..com'), false);
  assert.equal(isHostname('a'.repeat(64) + '.com'), false);
  assert.equal(isHostname(('a'.repeat(60) + '.').repeat(5) + 'com'), false);
});
