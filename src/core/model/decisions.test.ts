import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import sharp from 'sharp';
import { config } from '../config.js';
import { decide, endpoint, keyName, requestBody } from './decisions.js';

// Any host but Liquid's speaks OpenRouter's Decisions API v1. A local server
// (model/server.py) needs no key; images travel as image_url parts in state,
// a boxes question becomes a v1 box, and the single box comes back as boxes.
test('Decisions v1: a local server is called without a key, in the v1 format', async () => {
  let seen: { url?: string; auth?: string; body?: Record<string, unknown> } = {};
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      seen = { url: req.url, auth: req.headers.authorization, body: JSON.parse(raw) };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({
        answers: {
          s: { type: 'box', box: { top: 0.1, bottom: 0.3, left: 0.4, right: 0.6 }, confidence: 0.95 },
          r: { type: 'refusal' }
        },
        usage: { input_tokens: 100, output_tokens: 0 }
      }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const saved = { url: config.modelUrl, model: config.modelId, key: process.env.LIQUID_API_KEY, orKey: process.env.OPENROUTER_API_KEY };
  try {
    config.modelUrl = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    config.modelId = 'd1-2B';
    delete process.env.LIQUID_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    assert.equal(keyName(), undefined);
    const tiny = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#888' } }).png().toBuffer();
    const out = await decide({
      images: ['data:image/png;base64,' + tiny.toString('base64')],
      questions: { s: { type: 'boxes', instructions: 'x', max: 4 }, r: { type: 'noul', instructions: 'y' } },
      attempts: 1
    });
    assert.equal(seen.url, '/api/v1/decisions');
    assert.equal(seen.auth, undefined);
    assert.equal(seen.body?.model, 'd1-2B');
    const part = (seen.body?.state as { type: string; image_url: { url: string } }[])[0];
    assert.equal(part.type, 'image_url');
    const sent = await sharp(Buffer.from(part.image_url.url.split(',')[1], 'base64')).metadata();
    assert.deepEqual([sent.width, sent.height], [300, 300], 'a small image is scaled up for v1');
    assert.deepEqual((seen.body?.questions as Record<string, unknown>)['s'], { type: 'box', instructions: 'x' });
    const a = out.answers['s'];
    assert.ok(a && a.type === 'boxes');
    assert.deepEqual([a.boxes[0].top, a.boxes[0].right], [0.1, 0.6]);
    assert.equal(out.answers['r'], undefined, 'a refusal is unanswered');
    assert.equal(out.usage.cost, 0);

    // Hosted APIs demand their own key, and the pinned-id rule holds.
    config.modelUrl = 'https://openrouter.ai';
    config.modelId = 'liquid/d1.2';
    await assert.rejects(decide({ images: [], questions: {}, attempts: 1 }), /OPENROUTER_API_KEY/);
    config.modelUrl = 'https://api.liquid.ai';
    config.modelId = 'd1.3-ultra';
    await assert.rejects(decide({ images: [], questions: {}, attempts: 1 }), /LIQUID_API_KEY/);
    config.modelId = '~typesafe/jev-latest';
    await assert.rejects(decide({ images: [], questions: {}, attempts: 1 }), /pinned id/);
  } finally {
    config.modelUrl = saved.url;
    config.modelId = saved.model;
    if (saved.key !== undefined) process.env.LIQUID_API_KEY = saved.key;
    if (saved.orKey !== undefined) process.env.OPENROUTER_API_KEY = saved.orKey;
    server.close();
  }
});

test("Liquid's own API keeps its native body", () => {
  const saved = config.modelUrl;
  try {
    config.modelUrl = 'https://api.liquid.ai';
    assert.equal(endpoint(), 'https://api.liquid.ai/decisions/v1/systemone');
    const body = requestBody({ images: ['data:image/png;base64,AAAA'], questions: { s: { type: 'boxes', instructions: 'x' } } });
    assert.deepEqual(body.images, ['data:image/png;base64,AAAA']);
    assert.equal((body.questions as Record<string, { type: string }>)['s'].type, 'boxes');
  } finally {
    config.modelUrl = saved;
  }
});
