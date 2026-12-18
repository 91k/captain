import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { config } from '../config.js';
import { isHosted, liquidCall } from './liquid.js';

// A local open-weights server (model/server.py) speaks the hosted protocol and
// needs no key: the same client reaches it by base URL and model id alone.
test('a local server is called without a key, with an open-weights model id', async () => {
  let seen: { auth?: string; body?: Record<string, unknown> } = {};
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      seen = { auth: req.headers.authorization, body: JSON.parse(raw) };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({
        answers: { s: { boxes: [{ box: { top: 0.1, bottom: 0.3, left: 0.4, right: 0.6 }, found: 0.9, confidence: 0.95 }], count: 1 } },
        usage: { input_tokens: 100, output_tokens: 0 }
      }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const saved = { url: config.liquidBaseUrl, model: config.liquidModel, key: process.env.LIQUID_API_KEY };
  try {
    config.liquidBaseUrl = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    config.liquidModel = 'd1-2B';
    delete process.env.LIQUID_API_KEY;
    assert.equal(isHosted(), false);
    const out = await liquidCall({ images: [], questions: { s: { type: 'boxes', instructions: 'x' } }, attempts: 1 });
    assert.equal(seen.auth, undefined);
    assert.equal(seen.body?.model, 'd1-2B');
    const a = out.answers['s'];
    assert.ok(a && a.type === 'boxes');
    assert.deepEqual([a.boxes[0].top, a.boxes[0].right], [0.1, 0.6]);
    assert.equal(out.usage.cost, 0);

    // Liquid's own host still demands the key.
    config.liquidBaseUrl = 'https://api.liquid.ai';
    await assert.rejects(liquidCall({ images: [], questions: {}, attempts: 1 }), /LIQUID_API_KEY/);
  } finally {
    config.liquidBaseUrl = saved.url;
    config.liquidModel = saved.model;
    if (saved.key !== undefined) process.env.LIQUID_API_KEY = saved.key;
    server.close();
  }
});
