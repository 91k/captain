import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gridIsReady, resolveTileUrl, type GridReadiness } from './dom.js';

const base: GridReadiness = {
  tileCount: 9,
  loadedTiles: 9,
  opaqueTiles: 9,
  emptyTiles: 0,
  animating: 0
};

test('a fully drawn grid is ready', () => {
  assert.equal(gridIsReady(base), true);
});

test('an empty grid is never ready', () => {
  assert.equal(gridIsReady({ ...base, tileCount: 0, loadedTiles: 0, opaqueTiles: 0 }), false);
});

test('a tile with no image yet is not ready', () => {
  assert.equal(gridIsReady({ ...base, loadedTiles: 8, emptyTiles: 1 }), false);
});

test('a tile still fading is not ready', () => {
  assert.equal(gridIsReady({ ...base, opaqueTiles: 8 }), false);
});

test('a running animation no longer blocks: the dynamic tiles animate for as long as they are on screen', () => {
  assert.equal(gridIsReady({ ...base, animating: 3 }), true);
});

test('every tile has to be loaded and opaque', () => {
  assert.equal(gridIsReady({ ...base, loadedTiles: 8, opaqueTiles: 9 }), false);
  assert.equal(gridIsReady({ ...base, loadedTiles: 9, opaqueTiles: 8 }), false);
});

test('a relative tile url resolves against the frame url', () => {
  assert.equal(
    resolveTileUrl('/recaptcha/api2/payload?c=1', 'https://www.google.com/recaptcha/api2/bframe?hl=en'),
    'https://www.google.com/recaptcha/api2/payload?c=1'
  );
  assert.equal(resolveTileUrl('https://x.test/a.jpg', 'https://www.google.com/f'), 'https://x.test/a.jpg');
});
