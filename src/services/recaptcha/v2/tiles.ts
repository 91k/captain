// Solver core: turn one challenge grid image into per-tile click decisions.
//
// Part of the recaptcha service. Methods (selectable at call time):
//   positional - one request, the whole grid as a single image, N questions
//                keyed tile_R_C with row/column phrasing.
//   perTile    - N crops, one 1-image request per crop.
//   ensemble   - one request with two opposite framings per tile, averaged.
//   boxes      - one request for the object regions; a tile is clicked when a
//                region covers at least minOverlap of it.
//
// On top of a probability method a band rule applies: p < low skips, p > high
// clicks, a tile inside the band is re-asked on its own as a single-tile
// request and that result decides. The band rule does not apply to boxes: an
// overlap is not a probability, and the single-tile re-ask is the fragment
// question that boxes exist to avoid.

import sharp from 'sharp';
import { config, type GridSize, type SolverMethod } from '../../../core/config.js';
import {
  boxes as boxesQuestion,
  liquidCall,
  noul,
  noulOf,
  toDataUrl,
  type Box,
  type Criteria,
  type Question
} from '../../../core/model/liquid.js';
import { addUsage, emptyUsage, type Usage } from '../../../core/usage.js';

export type { GridSize, SolverMethod };

export type DecisionSource = 'positional' | 'perTile' | 'ensemble' | 'boxes' | 'fallback';

export interface TileDecision {
  tile: number; // 0-based row-major index
  row: number; // 0-based
  col: number; // 0-based
  p: number; // deciding probability (the band re-ask result when source is fallback)
  pMethod: number; // method-phase probability, always the method's own value
  click: boolean;
  source: DecisionSource;
}

export interface BandInfo {
  low: number;
  high: number;
  inBand: number[]; // tiles whose method probability landed inside the band
  reasked: number[]; // tiles actually re-asked as a single-tile request
}

export interface TileSolveResult {
  grid: GridSize;
  method: SolverMethod;
  target: string;
  decisions: TileDecision[];
  // The regions the model returned, when the method is boxes.
  boxes?: Box[];
  usage: Usage;
  latencyMs: number;
  band: BandInfo;
  requests: number; // API requests, method phase + fallback re-asks
  chunks: number; // request chunks in the method phase (ensemble splits when 2N > 128)
}

export interface SolveOptions {
  image: Buffer;
  grid: GridSize;
  target: string;
  method: SolverMethod;
  criteria?: Criteria;
  fallback?: boolean; // default true
  concurrency?: number; // default config.liquidPerTileConcurrency
  // boxes only: the share of a tile a region must cover, and how far a region
  // is grown first as a share of a tile. Defaults config.minOverlap and
  // config.boxPad.
  minOverlap?: number;
  boxPad?: number;
  attempts?: number;
  timeoutMs?: number;
}

// The API accepts at most 128 named questions per request.
const MAX_QUESTIONS = 128;

export function gridDim(grid: GridSize): number {
  return grid === '4x4' ? 4 : 3;
}

export function tileCount(grid: GridSize): number {
  const n = gridDim(grid);
  return n * n;
}

// Known reCAPTCHA v2 categories, mapped to the noun phrase used in the
// question. A suffix heuristic is not used: it would mangle 'buses' -> 'buse'
// and 'stairs' -> 'stair'. Anything not listed keeps its cleaned phrase.
const CATEGORY_SINGULARS: Record<string, string> = {
  'traffic lights': 'traffic light',
  buses: 'bus',
  bicycles: 'bicycle',
  motorcycles: 'motorcycle',
  taxis: 'taxi',
  cars: 'car',
  bridges: 'bridge',
  boats: 'boat',
  mountains: 'mountain',
  'palm trees': 'palm tree',
  stairs: 'stairs',
  chimneys: 'chimney',
  'fire hydrants': 'fire hydrant',
  'parking meters': 'parking meter',
  tractors: 'tractor',
  trucks: 'truck',
  trains: 'train',
  'stop signs': 'stop sign',
  'fire trucks': 'fire truck',
  ambulances: 'ambulance',
  'school buses': 'school bus',
  crosswalks: 'crosswalk'
};

// Strips the prompt boilerplate, trailing punctuation and a leading article.
function cleanTarget(target: string): string {
  let text = (target ?? '').trim();
  text = text.replace(
    /^select\s+all\s+(?:images|squares|images\s+or\s+squares|squares\s+or\s+images)\s+(?:that\s+)?(?:with|containing|contain|have|having|showing|show|of)\s+/i,
    ''
  );
  // The instruction tail the widget appends to the category. It belongs to the
  // sentence on screen, not to the object the model is asked about: without
  // this the question reads "does this tile contain a motorcycles If there are
  // none, click skip?", and the answers collapse towards "no".
  text = text.replace(/\s*[-–—]?\s*if\s+there\s+are\s+none,?\s*click\s+skip\.?$/i, '');
  text = text.replace(/\s*[-–—]?\s*click\s+verify\s+once\s+there\s+are\s+none\s+left\.?$/i, '');
  text = text.replace(/^click\s+verify\s+once\s+there\s+are\s+none\s+left\.?$/i, '');
  text = text.replace(/^select\s+all\s+(?:images|squares)\s*\.?$/i, '');
  text = text.replace(/^click\s+verify\.?$/i, '');
  text = text.replace(/[.!?,;:]+\s*$/, '').trim();
  text = text.replace(/^(?:the|a|an)\s+/i, '').trim();
  return text;
}

// Turns a reCAPTCHA prompt into a clean category noun phrase.
//   'Select all images with traffic lights' -> 'traffic light'
//   'Select all squares containing crosswalks' -> 'crosswalk'
//   'Select all images with buses' -> 'bus'
//   'Select all images with stairs' -> 'stairs'
//   'Click verify once there are none left' -> 'the requested object'
export function categoryFromTarget(target: string): string {
  const cleaned = cleanTarget(target);
  if (cleaned === '') return 'the requested object';
  const mapped = CATEGORY_SINGULARS[cleaned.toLowerCase()];
  return mapped ?? cleaned;
}

// The default per-tile criteria pair. Matches the smoke test wording.
export function defaultCriteria(category: string): Criteria {
  return {
    true: 'A ' + category + ' is visible, even if only part of it',
    false: 'No ' + category + ' is visible'
  };
}

export function positionalInstructions(row: number, col: number, grid: GridSize, category: string): string {
  return (
    'Does the tile in row ' + (row + 1) + ', column ' + (col + 1) + ' of this ' + grid + ' grid contain a ' + category + '?'
  );
}

export function perTileInstructions(category: string): string {
  return 'Does this image contain a ' + category + '?';
}

export function negativeInstructions(row: number, col: number, grid: GridSize, category: string): string {
  return 'Is there no ' + category + ' in row ' + (row + 1) + ', column ' + (col + 1) + ' of this ' + grid + ' grid?';
}

// Splits the grid image into n*n square-ish crops.
export async function cropTiles(image: Buffer, grid: GridSize): Promise<Buffer[]> {
  const n = gridDim(grid);
  const meta = await sharp(image).metadata();
  const width = meta.width;
  const height = meta.height;
  if (!width || !height) throw new Error('could not read image dimensions');
  const out: Buffer[] = [];
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const left = Math.round((col * width) / n);
      const top = Math.round((row * height) / n);
      const right = Math.round(((col + 1) * width) / n);
      const bottom = Math.round(((row + 1) * height) / n);
      const tile = await sharp(image)
        .extract({ left, top, width: right - left, height: bottom - top })
        .png()
        .toBuffer();
      out.push(tile);
    }
  }
  return out;
}

// Runs tasks with a bounded number in flight.
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const width = Math.max(1, Math.min(limit, items.length));
  const workers = Array.from({ length: width }, async () => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

export interface MethodOutcome {
  probabilities: number[]; // one per tile, row-major; an overlap share for boxes
  // The regions the model returned, when the method is boxes. Kept so the
  // answer can be drawn on the image it was asked about.
  boxes?: Box[];
  usage: Usage;
  requests: number;
  chunks: number;
  // 'overlap' means the values are region coverage, not probabilities, so the
  // band rule and its single-tile re-ask do not apply.
  kind: 'probability' | 'overlap';
}

interface CallContext {
  criteria?: Criteria;
  attempts?: number;
  timeoutMs?: number;
  boxPad?: number;
}

// positional: one request, the whole grid as the single image.
async function runPositional(
  image: Buffer,
  grid: GridSize,
  category: string,
  ctx: CallContext
): Promise<MethodOutcome> {
  const n = gridDim(grid);
  const count = n * n;
  const questions: Record<string, Question> = {};
  const keys: string[] = [];
  for (let tile = 0; tile < count; tile++) {
    const row = Math.floor(tile / n);
    const col = tile % n;
    const key = 'tile_' + (row + 1) + '_' + (col + 1);
    keys.push(key);
    questions[key] = noul(positionalInstructions(row, col, grid, category), ctx.criteria);
  }
  const result = await liquidCall({
    images: [toDataUrl(image)],
    questions,
    attempts: ctx.attempts,
    timeoutMs: ctx.timeoutMs
  });
  const probabilities: number[] = [];
  for (const key of keys) {
    const value = noulOf(result.answers, key);
    if (value === undefined) throw new Error('missing answer for question ' + key);
    probabilities.push(value);
  }
  return { probabilities, usage: result.usage, requests: 1, chunks: 1, kind: 'probability' };
}

// perTile: one 1-image request per crop.
async function runPerTile(
  tiles: Buffer[],
  category: string,
  ctx: CallContext,
  concurrency: number
): Promise<MethodOutcome> {
  const criteria = ctx.criteria ?? defaultCriteria(category);
  let usage: Usage = emptyUsage();
  let requests = 0;
  const probabilities = await mapLimit(tiles, concurrency, async (tile) => {
    const result = await liquidCall({
      images: [toDataUrl(tile)],
      questions: { hit: noul(perTileInstructions(category), criteria) },
      attempts: ctx.attempts,
      timeoutMs: ctx.timeoutMs
    });
    requests += 1;
    usage = addUsage(usage, result.usage);
    const value = noulOf(result.answers, 'hit');
    if (value === undefined) throw new Error('missing answer for per-tile question');
    return value;
  });
  return { probabilities, usage, requests, chunks: 1, kind: 'probability' };
}

// ensemble: two opposite framings per tile in one request, averaged.
async function runEnsemble(
  image: Buffer,
  grid: GridSize,
  category: string,
  ctx: CallContext
): Promise<MethodOutcome> {
  const n = gridDim(grid);
  const count = n * n;
  const questions: Record<string, Question> = {};
  const order: { tile: number; pos: string; neg: string }[] = [];
  for (let tile = 0; tile < count; tile++) {
    const row = Math.floor(tile / n);
    const col = tile % n;
    const pos = 'tile_' + (row + 1) + '_' + (col + 1) + '_pos';
    const neg = 'tile_' + (row + 1) + '_' + (col + 1) + '_neg';
    questions[pos] = noul(positionalInstructions(row, col, grid, category), ctx.criteria);
    questions[neg] = noul(negativeInstructions(row, col, grid, category), ctx.criteria);
    order.push({ tile, pos, neg });
  }

  const entries = Object.entries(questions);
  const chunkSize = MAX_QUESTIONS;
  const chunks = Math.max(1, Math.ceil(entries.length / chunkSize));
  let usage: Usage = emptyUsage();
  const answers: Record<string, { noul?: number }> = {};
  let requests = 0;

  for (let start = 0; start < entries.length; start += chunkSize) {
    const slice = entries.slice(start, start + chunkSize);
    const result = await liquidCall({
      images: [toDataUrl(image)],
      questions: Object.fromEntries(slice),
      attempts: ctx.attempts,
      timeoutMs: ctx.timeoutMs
    });
    requests += 1;
    usage = addUsage(usage, result.usage);
    for (const [key, answer] of Object.entries(result.answers)) {
      answers[key] = 'noul' in answer ? { noul: answer.noul } : {};
    }
  }

  const probabilities: number[] = [];
  for (const entry of order) {
    const positive = answers[entry.pos]?.noul;
    const negativeRaw = answers[entry.neg]?.noul;
    if (positive === undefined || negativeRaw === undefined) {
      throw new Error('missing ensemble answer for tile ' + entry.tile);
    }
    // The second framing asks the opposite question, so its probability is
    // inverted before averaging.
    probabilities.push((positive + (1 - negativeRaw)) / 2);
  }
  return { probabilities, usage, requests, chunks, kind: 'probability' };
}

// The share of every tile covered by a box, as a fraction of the tile's own
// area. Boxes are fractions of the image; a box that is malformed or outside
// the image contributes nothing.
//
// padTiles grows every box by that share of a tile on each side, clamped to the
// image. The model draws a region around the core of an object, so without a
// pad the tiles holding its edges are missed.
export function tileOverlaps(boxes: Box[], grid: GridSize, padTiles = 0): number[] {
  const n = gridDim(grid);
  const size = 1 / n;
  const amount = Math.max(0, padTiles) * size;
  const out = new Array<number>(n * n).fill(0);
  for (const box of boxes) {
    const values = [box.top, box.bottom, box.left, box.right];
    if (!values.every((value) => typeof value === 'number' && Number.isFinite(value))) continue;
    const top = Math.max(0, Math.min(box.top, box.bottom) - amount);
    const bottom = Math.min(1, Math.max(box.top, box.bottom) + amount);
    const left = Math.max(0, Math.min(box.left, box.right) - amount);
    const right = Math.min(1, Math.max(box.left, box.right) + amount);
    for (let tile = 0; tile < n * n; tile++) {
      const row = Math.floor(tile / n);
      const col = tile % n;
      const tileLeft = col * size;
      const tileTop = row * size;
      const ix = Math.max(0, Math.min(right, tileLeft + size) - Math.max(left, tileLeft));
      const iy = Math.max(0, Math.min(bottom, tileTop + size) - Math.max(top, tileTop));
      const overlap = (ix * iy) / (size * size);
      if (overlap > out[tile]) out[tile] = overlap;
    }
  }
  return out;
}

// Boxes decisions: a tile is clicked when a region covers at least minOverlap
// of it. p and pMethod are both the overlap, so a record can be re-analysed at
// another threshold.
export function boxesDecisions(overlaps: number[], grid: GridSize, minOverlap: number): TileDecision[] {
  const n = gridDim(grid);
  return overlaps.map((overlap, tile) => ({
    tile,
    row: Math.floor(tile / n),
    col: tile % n,
    p: overlap,
    pMethod: overlap,
    click: overlap >= minOverlap,
    source: 'boxes' as const
  }));
}

// boxes: one request for the object regions over the whole grid. The wording
// asks for the full extent, because a region drawn around the core of an
// object is what costs the edge tiles.
async function runBoxes(image: Buffer, grid: GridSize, category: string, ctx: CallContext): Promise<MethodOutcome> {
  const result = await liquidCall({
    images: [toDataUrl(image)],
    questions: {
      boxes: boxesQuestion('The full extent of every ' + category + ' in this image, from edge to edge.', 8)
    },
    attempts: ctx.attempts,
    timeoutMs: ctx.timeoutMs
  });
  const answer = result.answers.boxes;
  const list = answer && 'boxes' in answer && Array.isArray(answer.boxes) ? answer.boxes : [];
  return {
    probabilities: tileOverlaps(list, grid, ctx.boxPad ?? config.boxPad),
    boxes: list,
    usage: result.usage,
    requests: 1,
    chunks: 1,
    kind: 'overlap'
  };
}

// Solves one grid image into per-tile decisions.
export async function solveTiles(options: SolveOptions): Promise<TileSolveResult> {
  const started = Date.now();
  const grid = options.grid;
  const n = gridDim(grid);
  const count = n * n;
  const category = categoryFromTarget(options.target);
  const fallbackEnabled = options.fallback !== false;
  const concurrency = options.concurrency ?? config.liquidPerTileConcurrency;
  const ctx: CallContext = {
    criteria: options.criteria,
    attempts: options.attempts,
    timeoutMs: options.timeoutMs,
    boxPad: options.boxPad
  };

  // One crop of the grid, shared by the perTile method and by any fallback
  // re-ask.
  let cropped: Buffer[] | null = null;
  const tiles = async (): Promise<Buffer[]> => {
    if (!cropped) cropped = await cropTiles(options.image, grid);
    return cropped;
  };

  let outcome: MethodOutcome;
  if (options.method === 'positional') {
    outcome = await runPositional(options.image, grid, category, ctx);
  } else if (options.method === 'perTile') {
    outcome = await runPerTile(await tiles(), category, ctx, concurrency);
  } else if (options.method === 'boxes') {
    outcome = await runBoxes(options.image, grid, category, ctx);
  } else if (options.method === 'ensemble') {
    outcome = await runEnsemble(options.image, grid, category, ctx);
  } else {
    throw new Error('unknown solver method: ' + String(options.method));
  }

  if (outcome.kind === 'overlap') {
    // No band rule and no single-tile re-ask: an overlap is a coverage share.
    return {
      grid,
      method: options.method,
      target: options.target,
      decisions: boxesDecisions(outcome.probabilities, grid, options.minOverlap ?? config.minOverlap),
      boxes: outcome.boxes,
      usage: outcome.usage,
      latencyMs: Date.now() - started,
      band: { low: config.liquidBandLow, high: config.liquidBandHigh, inBand: [], reasked: [] },
      requests: outcome.requests,
      chunks: outcome.chunks
    };
  }

  const low = config.liquidBandLow;
  const high = config.liquidBandHigh;
  const inBand: number[] = [];
  const reasked: number[] = [];
  const decisionsByTile = new Map<number, TileDecision>();
  let usage = outcome.usage;
  let requests = outcome.requests;

  for (let tile = 0; tile < count; tile++) {
    const row = Math.floor(tile / n);
    const col = tile % n;
    const base = outcome.probabilities[tile];
    if (base < low || base > high) {
      decisionsByTile.set(tile, { tile, row, col, p: base, pMethod: base, click: base > high, source: options.method });
      continue;
    }
    inBand.push(tile);
    if (!fallbackEnabled) {
      // No re-ask: the band decision falls back to the method probability.
      decisionsByTile.set(tile, { tile, row, col, p: base, pMethod: base, click: base >= config.threshold, source: options.method });
    }
  }

  // The band tiles are re-asked on their own, concurrently: each is an
  // independent single-tile request, and serialising them only adds latency.
  const toReask = fallbackEnabled ? inBand : [];
  if (toReask.length > 0) {
    const crops = await tiles();
    const criteria = options.criteria ?? defaultCriteria(category);
    const results = await mapLimit(toReask, concurrency, async (tile) => {
      const result = await liquidCall({
        images: [toDataUrl(crops[tile])],
        questions: { hit: noul(perTileInstructions(category), criteria) },
        attempts: options.attempts,
        timeoutMs: options.timeoutMs
      });
      const value = noulOf(result.answers, 'hit');
      if (value === undefined) throw new Error('missing answer for fallback question on tile ' + tile);
      return { tile, value, usage: result.usage };
    });
    for (const entry of results) {
      requests += 1;
      usage = addUsage(usage, entry.usage);
      reasked.push(entry.tile);
      decisionsByTile.set(entry.tile, {
        tile: entry.tile,
        row: Math.floor(entry.tile / n),
        col: entry.tile % n,
        p: entry.value,
        pMethod: outcome.probabilities[entry.tile],
        click: entry.value >= config.threshold,
        source: 'fallback'
      });
    }
    reasked.sort((a, b) => a - b);
  }

  const decisions: TileDecision[] = [];
  for (let tile = 0; tile < count; tile++) {
    const decision = decisionsByTile.get(tile);
    if (decision) decisions.push(decision);
  }

  return {
    grid,
    method: options.method,
    target: options.target,
    decisions,
    boxes: outcome.boxes,
    usage,
    latencyMs: Date.now() - started,
    band: { low, high, inBand, reasked },
    requests,
    chunks: outcome.chunks
  };
}

// --- one tile, one question --------------------------------------------------

export interface TileImageOptions {
  image: Buffer;
  target: string;
  criteria?: Criteria;
  attempts?: number;
  timeoutMs?: number;
}

export interface TileImageResult {
  /** Probability that the tile image contains the target. */
  p: number;
  usage: Usage;
  requests: number;
  latencyMs: number;
}

/**
 * Asks the model about a single tile image, the way the dynamic variant needs:
 * the widget replaces a clicked tile with a new image, and that new image is
 * cropped from the tile rather than fetched by url.
 */
export async function solveTileImage(options: TileImageOptions): Promise<TileImageResult> {
  const category = categoryFromTarget(options.target);
  const criteria = options.criteria ?? defaultCriteria(category);
  const result = await liquidCall({
    images: [toDataUrl(options.image)],
    questions: { hit: noul(perTileInstructions(category), criteria) },
    attempts: options.attempts,
    timeoutMs: options.timeoutMs
  });
  const value = noulOf(result.answers, 'hit');
  if (value === undefined) throw new Error('missing answer for the tile question');
  return { p: value, usage: result.usage, requests: 1, latencyMs: result.latencyMs };
}
