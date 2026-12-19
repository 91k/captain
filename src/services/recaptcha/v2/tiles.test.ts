import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boxesDecisions, categoryFromTarget, tileOverlaps } from './tiles.js';
import type { Box } from '../../../core/model/decisions.js';

const box = (top: number, bottom: number, left: number, right: number): Box => ({
  top,
  bottom,
  left,
  right,
  found: 1,
  confidence: 1
});

// Every target string this project has actually seen, taken from the run
// records. The instruction tail must never reach the model.
const SEEN: [string, string][] = [
  ['Select all squares with motorcycles If there are none, click skip', 'motorcycle'],
  ['Select all squares with traffic lights If there are none, click skip', 'traffic light'],
  ['Select all squares with bicycles If there are none, click skip', 'bicycle'],
  ['Select all squares with buses If there are none, click skip', 'bus'],
  ['Select all squares with stairs If there are none, click skip', 'stairs'],
  ['Select all squares with fire hydrants If there are none, click skip', 'fire hydrant'],
  ['Select all squares with crosswalks If there are none, click skip', 'crosswalk'],
  ['Select all images with a fire hydrant Click verify once there are none left.', 'fire hydrant'],
  ['Select all images with bicycles Click verify once there are none left', 'bicycle'],
  ['Select all images with cars Click verify once there are none left', 'car'],
  ['Select all images with crosswalks Click verify once there are none left.', 'crosswalk'],
  ['Select all images with a bus Click verify once there are none left.', 'bus'],
  ['Select all images with cars', 'car'],
  ['Select all squares with traffic lights', 'traffic light'],
  ['Select all images with bicycles', 'bicycle'],
  ['Select all images with stairs', 'stairs'],
  ['Select all images with a fire hydrant', 'fire hydrant'],
  ['Select all squares with motorcycles', 'motorcycle'],
  ['Select all squares with buses', 'bus'],
  ['Select all images with motorcycles', 'motorcycle'],
  ['Select all images with a bus', 'bus'],
  ['Select all images with mountains or hills', 'mountains or hills']
];

for (const [target, expected] of SEEN) {
  test('category of ' + JSON.stringify(target), () => {
    assert.equal(categoryFromTarget(target), expected);
  });
}

test('a dashed instruction tail is stripped too', () => {
  assert.equal(
    categoryFromTarget('Select all squares with buses - If there are none, click skip'),
    'bus'
  );
});

test('a category that is already clean passes through', () => {
  assert.equal(categoryFromTarget('traffic light'), 'traffic light');
});

test('an unknown category is returned as it was written', () => {
  assert.equal(categoryFromTarget('Select all images with a shopping cart'), 'shopping cart');
});

test('an instruction with no category falls back to a neutral phrase', () => {
  assert.equal(categoryFromTarget('Click verify once there are none left.'), 'the requested object');
  assert.equal(categoryFromTarget(''), 'the requested object');
});

test('the instruction tail never survives in any form', () => {
  for (const [target] of SEEN) {
    const category = categoryFromTarget(target);
    assert.ok(!/click|verify|skip|none/i.test(category), 'tail leaked into ' + JSON.stringify(category));
  }
});

// --- boxes: region to tiles -------------------------------------------------

test('a box covering one tile overlaps only that tile', () => {
  const overlaps = tileOverlaps([box(0.25, 0.5, 0.25, 0.5)], '4x4');
  assert.equal(overlaps.length, 16);
  assert.equal(overlaps[5], 1);
  assert.equal(overlaps.filter((value) => value > 0).length, 1);
});

test('a box spanning two columns overlaps both tiles partially', () => {
  const overlaps = tileOverlaps([box(0.25, 0.5, 0.2, 0.4)], '4x4');
  // Row 1, columns 0 and 1: 0.05 of column 0 and 0.15 of column 1.
  assert.ok(Math.abs(overlaps[4] - 0.2) < 1e-9);
  assert.ok(Math.abs(overlaps[5] - 0.6) < 1e-9);
  assert.equal(overlaps[6], 0);
});

test('overlapping boxes take the maximum per tile', () => {
  // Both boxes sit inside tile 0 of a 4x4 grid; the taller one covers half of it.
  const overlaps = tileOverlaps([box(0, 0.125, 0, 0.25), box(0, 0.0625, 0, 0.25)], '4x4');
  assert.equal(overlaps[0], 0.5);
  assert.equal(overlaps[1], 0);
});

test('a box outside the image overlaps nothing', () => {
  assert.deepEqual(tileOverlaps([box(1.2, 1.4, 1.2, 1.4)], '4x4'), new Array(16).fill(0));
});

test('an inverted or malformed box contributes nothing', () => {
  const inverted = box(0.5, 0.25, 0.5, 0.25);
  // Inverted coordinates are normalised, so this one is a real region.
  assert.equal(tileOverlaps([inverted], '4x4')[5], 1);
  const broken = { top: Number.NaN, bottom: 0.5, left: 0, right: 0.25 } as Box;
  assert.deepEqual(tileOverlaps([broken], '4x4'), new Array(16).fill(0));
});

test('no boxes means no overlap anywhere', () => {
  assert.deepEqual(tileOverlaps([], '3x3'), new Array(9).fill(0));
});

test('a 3x3 grid uses ninths', () => {
  const overlaps = tileOverlaps([box(0, 1 / 3, 0, 1 / 3)], '3x3');
  assert.equal(overlaps[0], 1);
  assert.equal(overlaps.filter((value) => value > 0).length, 1);
});

test('decisions click at the overlap threshold and keep both values', () => {
  const decisions = boxesDecisions([0.5, 0.1, 0.09, 1, 0, 0, 0, 0, 0], '3x3', 0.1);
  assert.deepEqual(decisions.map((d) => d.click), [true, true, false, true, false, false, false, false, false]);
  assert.equal(decisions[0].source, 'boxes');
  assert.equal(decisions[0].p, 0.5);
  assert.equal(decisions[0].pMethod, 0.5);
  assert.equal(decisions[1].row, 0);
  assert.equal(decisions[1].col, 1);
  assert.equal(decisions[3].row, 1);
  assert.equal(decisions[3].col, 0);
});

test('a threshold of zero clicks every tile with any overlap', () => {
  const decisions = boxesDecisions([0.01, 0, 0, 0, 0, 0, 0, 0, 0], '3x3', 0);
  assert.deepEqual(decisions.map((d) => d.click), [true, true, true, true, true, true, true, true, true]);
});

// --- boxes: padding ---------------------------------------------------------

test('padding grows a region by that share of a tile on each side', () => {
  // A box exactly on tile 5 of a 4x4 grid, padded by 0.1 of a tile.
  const overlaps = tileOverlaps([box(0.25, 0.5, 0.25, 0.5)], '4x4', 0.1);
  assert.equal(overlaps[5], 1);
  // The four edge neighbours each gain a tenth of the tile.
  assert.ok(Math.abs(overlaps[4] - 0.1) < 1e-9);
  assert.ok(Math.abs(overlaps[6] - 0.1) < 1e-9);
  assert.ok(Math.abs(overlaps[1] - 0.1) < 1e-9);
  assert.ok(Math.abs(overlaps[9] - 0.1) < 1e-9);
  // A corner neighbour gains a hundredth.
  assert.ok(Math.abs(overlaps[0] - 0.01) < 1e-9);
});

test('padding is clamped to the image', () => {
  const overlaps = tileOverlaps([box(0, 0.25, 0, 0.25)], '4x4', 0.5);
  assert.equal(overlaps[0], 1);
  // Nothing leaks past the left or top edge.
  assert.equal(overlaps.filter((value) => value > 1).length, 0);
  assert.equal(overlaps[12], 0);
});

test('a negative pad is treated as no pad', () => {
  const plain = tileOverlaps([box(0.25, 0.5, 0.25, 0.5)], '4x4');
  const negative = tileOverlaps([box(0.25, 0.5, 0.25, 0.5)], '4x4', -0.3);
  assert.deepEqual(negative, plain);
});

test('padding plus a threshold selects the edge tiles', () => {
  const overlaps = tileOverlaps([box(0.25, 0.5, 0.25, 0.5)], '4x4', 0.1);
  const decisions = boxesDecisions(overlaps, '4x4', 0.05);
  assert.deepEqual(
    decisions.filter((d) => d.click).map((d) => d.tile).sort((a, b) => a - b),
    [1, 4, 5, 6, 9]
  );
});
