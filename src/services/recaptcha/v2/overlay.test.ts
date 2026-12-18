import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { renderDecisionOverlay } from './overlay.js';
import type { TileDecision } from './tiles.js';

const decision = (over: Partial<TileDecision> = {}): TileDecision => ({
  tile: 0,
  row: 0,
  col: 0,
  p: 0.5,
  pMethod: 0.5,
  click: true,
  source: 'positional',
  ...over
});

const blank = (width: number, height: number): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 3, background: '#ffffff' } }).png().toBuffer();

test('the overlay keeps the image size and adds the caption strip', async () => {
  const image = await blank(60, 60);
  const out = await renderDecisionOverlay({
    image,
    cells: 2,
    decisions: [decision()],
    caption: 'positional · buses'
  });
  const meta = await sharp(out).metadata();
  assert.equal(meta.format, 'png');
  assert.equal(meta.width, 60);
  assert.equal(meta.height, 60 + 26);
});

test('without a caption the overlay is the image size', async () => {
  const image = await blank(40, 40);
  const out = await renderDecisionOverlay({ image, cells: 1, decisions: [decision()] });
  const meta = await sharp(out).metadata();
  assert.equal(meta.width, 40);
  assert.equal(meta.height, 40);
});

test('a caption with markup characters does not break the render', async () => {
  const image = await blank(30, 30);
  const out = await renderDecisionOverlay({
    image,
    cells: 1,
    decisions: [decision({ click: false, source: 'boxes' })],
    boxes: [{ top: 0.1, bottom: 0.9, left: 0.1, right: 0.9, found: 1, confidence: 0.8 }],
    caption: 'a <b> & "c"'
  });
  const meta = await sharp(out).metadata();
  assert.equal(meta.format, 'png');
});
