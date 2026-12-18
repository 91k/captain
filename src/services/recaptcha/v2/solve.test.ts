import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Page } from 'patchright';
import { frameAnswered, pacedDelay, readTokenBounded, replacedTiles, tilesReplaced, uncertainTiles } from './solve.js';
import type { RoundState } from './dom.js';

const state = (over: Partial<RoundState> = {}): RoundState => ({
  tileCount: 9,
  selected: [false, false, false, false, false, false, false, false, false],
  verifyLabel: 'VERIFY',
  verifyDisabled: false,
  tableClass: 'rc-imageselect-table-33',
  imageSrc: 'https://example.invalid/payload-a',
  imageSource: 'payload',
  tileSrcs: ['a', 'b', 'c'],
  errors: [],
  target: 'Select all images with buses',
  bodyText: '',
  ...over
});

test('an unchanged frame is not an answer', () => {
  assert.equal(frameAnswered(state(), state()), false);
});

test('no previous read counts as an answer', () => {
  assert.equal(frameAnswered(null, state()), true);
});

test('a new error is an answer', () => {
  assert.equal(frameAnswered(state(), state({ errors: ['Please try again.'] })), true);
});

test('a replaced payload image is an answer', () => {
  assert.equal(frameAnswered(state(), state({ imageSrc: 'https://example.invalid/payload-b' })), true);
});

test('a new target is an answer', () => {
  assert.equal(frameAnswered(state(), state({ target: 'Select all images with cars' })), true);
});

test('a changed selection alone is not an answer', () => {
  const after = state({ selected: [true, false, false, false, false, false, false, false, false] });
  assert.equal(frameAnswered(state(), after), false);
});

test('a changed button label alone is not an answer', () => {
  assert.equal(frameAnswered(state(), state({ verifyLabel: 'NEXT' })), false);
});

test('replaced tiles are an answer even when the payload image is the same', () => {
  assert.equal(frameAnswered(state(), state({ tileSrcs: ['a', 'b', 'z'] })), true);
});

test('a different tile count is an answer', () => {
  assert.equal(frameAnswered(state(), state({ tileCount: 16 })), true);
});

test('a pace of one keeps the measured window', async () => {
  const started = Date.now();
  await pacedDelay(40, 60, 1);
  const elapsed = Date.now() - started;
  assert.ok(elapsed >= 35, 'waited ' + elapsed + 'ms');
});

test('a pace of 0.5 halves the window', async () => {
  const started = Date.now();
  await pacedDelay(100, 120, 0.5);
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 100, 'waited ' + elapsed + 'ms');
});

test('a pace that is not a positive number falls back to one', async () => {
  for (const pace of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const started = Date.now();
    await pacedDelay(30, 40, pace);
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= 25, 'pace ' + String(pace) + ' waited ' + elapsed + 'ms');
  }
});

// --- replacement of the clicked tiles ---------------------------------------

test('nothing clicked counts as replaced', () => {
  assert.equal(tilesReplaced(['a', 'b'], ['a', 'b'], []), true);
});

test('a clicked tile with a new image is replaced', () => {
  assert.equal(tilesReplaced(['a', 'b', 'c'], ['a', 'z', 'c'], [1]), true);
});

test('a clicked tile still showing the old image is not replaced', () => {
  assert.equal(tilesReplaced(['a', 'b', 'c'], ['a', 'b', 'c'], [1]), false);
});

test('a clicked tile with no image yet is not replaced', () => {
  assert.equal(tilesReplaced(['a', 'b', 'c'], ['a', '', 'c'], [1]), false);
});

test('every clicked tile has to come back new', () => {
  // Tile 2 still shows its old image, so the pass is not replaced yet.
  assert.equal(tilesReplaced(['a', 'b', 'c'], ['z', 'b', 'c'], [0, 2]), false);
  assert.equal(tilesReplaced(['a', 'b', 'c'], ['z', 'b', 'y'], [0]), true);
});

test('a shorter src list is treated as no image', () => {
  assert.equal(tilesReplaced(['a', 'b'], ['a'], [1]), false);
});

test('a tracked tile is replaced only when its image changed', () => {
  const pending = new Map([[1, 'b']]);
  const tile = (index: number, src: string) => ({ index, src, dynamicSelected: true });
  assert.deepEqual(replacedTiles(pending, [tile(0, 'a'), tile(1, 'b')]), []);
  assert.deepEqual(replacedTiles(pending, [tile(1, 'z')]), [tile(1, 'z')]);
  // Mid-fade the tile has no image yet, so it is not a replacement.
  assert.deepEqual(replacedTiles(pending, [tile(1, '')]), []);
  // A tile nobody tracks is never replaced.
  assert.deepEqual(replacedTiles(pending, [tile(2, 'z')]), []);
});

test('the token is polled until the widget writes it', async () => {
  let reads = 0;
  const page = {
    evaluate: async () => (++reads < 3 ? '' : 'token'),
    frames: () => []
  } as unknown as Page;
  assert.equal(await readTokenBounded(page, 2000), 'token');
  assert.equal(reads, 3);
});

test('a token that never arrives reads as no token', async () => {
  const page = { evaluate: async () => '', frames: () => [] } as unknown as Page;
  assert.equal(await readTokenBounded(page, 100), '');
});


test('uncertainTiles lists tiles whose p is inside the band, edges included', () => {
  const decisions = [
    { tile: 0, p: 0.1 },
    { tile: 1, p: 0.35 },
    { tile: 2, p: 0.5 },
    { tile: 3, p: 0.65 },
    { tile: 4, p: 0.9 }
  ];
  assert.deepEqual(uncertainTiles(decisions, 0.35, 0.65), [1, 2, 3]);
  assert.deepEqual(uncertainTiles([decisions[0]!, decisions[4]!], 0.35, 0.65), []);
});
