// Offline analyzer for GeeTest v4 slide captchas.
//
// Input : the puzzle image of a slide challenge (PNG or JPEG).
// Output: the shapes the model boxed, a geometric match between the draggable
//         piece and the candidate holes, the slide vector, and (through
//         annotate.ts) an annotated copy of the image.
//
// Three decisions shape the code:
//
//   * The slider moves in x only, so a hole that does not sit at the piece's
//     height cannot be the target. That filter runs before any scoring, and a
//     rejected hole stays in the output with its scores and a reason.
//   * The piece is found by luminance, then by position: the piece is lighter
//     than the background it sits on, the holes are darker, and among the
//     shapes that pass the luminance test the leftmost one is the piece,
//     because a GeeTest widget always shows the draggable piece at the left.
//   * Selection uses the bounding-box IoU by default. On the one labelled
//     sample, principal-axis alignment ranked a rejected hole above the correct
//     one, because normalising rotation removes the cue that separates
//     same-shape distractors. `metric` switches it; both separations are
//     always reported, and `margin` is the one that actually decided.
//
// The only network call is the single optional boxes request in locateShapes.
// locateShapesFromSaved plus analyseShapes runs the same pipeline offline.
//
// Limits:
//   - the geometry decides the answer; the texture check (texture.ts) is a
//     second opinion and never changes target, runnerUp, margin or slide
//   - a saved boxes payload carries no usage of its own: it made no call

import sharp from 'sharp';
import {
  boxes as boxesQuestion,
  decide,
  toDataUrl,
  type Box
} from '../../../../core/model/decisions.js';
import { AppError } from '../../../../core/errors.js';
import { emptyUsage, usageFrom, type Usage } from '../../../../core/usage.js';
import { verifySlide, type SlideVerification } from './texture.js';

export const DEFAULT_INSTRUCTIONS = 'Every distinct shape in this image.';
export const DEFAULT_MAX_BOXES = 8;
export const DEFAULT_TOLERANCE = 0.15;

/** Luma gap between background and shape used to cut the mask. */
const MASK_DELTA = 22;
/** Width of the background ring sampled around a box, as a fraction of it. */
const RING_FRACTION = 0.06;
/** Raster size for both IoU variants. */
const GRID = 64;

export type ShapeKind = 'piece' | 'hole';
export type RejectReason = 'height';

export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ShapeGeometry {
  /** Index in the boxes array, as returned by the model. */
  index: number;
  kind: ShapeKind;
  /** The box as returned: fractions of the image. */
  box: Box;
  found: number;
  confidence: number;
  /** The box as pixels. */
  rect: PixelRect;
  /** Box centre in image pixels, from the fractional box. */
  centre: { x: number; y: number };
  /** Tight bounding box of the mask, in image pixels. */
  tight: PixelRect;
  /** Mask pixel count. */
  area: number;
  /** Mask area over tight box area. */
  fill: number;
  /** Tight box width over height. */
  aspect: number;
  bgLuma: number;
  coreLuma: number;
}

export interface ShapeScore {
  /** IoU after centroid, principal-axis and area alignment. */
  alignedIou: number;
  /** IoU after bounding-box normalisation only. */
  bboxIou: number;
  /** Hole area over piece area. */
  areaRatio: number;
  /** Absolute aspect difference against the piece. */
  aspectDiff: number;
  /**
   * Known piece only: masked normalised cross-correlation of the piece's
   * texture against the image around this hole, best offset. The piece is cut
   * from the background at the real hole, so the real hole matches.
   */
  texture?: number;
  /** Known piece only: the offset of that best match, in image pixels. */
  textureDx?: number;
}

export interface SlideShape extends ShapeGeometry {
  /** Null for the piece itself. */
  score: ShapeScore | null;
  /** Centre offset against the piece, in image pixels. */
  dx: number | null;
  dy: number | null;
  /** True when the shape is a hole that survived the height filter. */
  candidate: boolean;
  rejected: RejectReason | null;
}

export interface SlideVector {
  dxImagePx: number;
  dyImagePx: number;
  dxCssPx: number;
  dyCssPx: number;
}

export interface SlideAnalysis {
  image: { width: number; height: number };
  dpr: number;
  tolerance: number;
  /** The boxes the analysis ran on. */
  boxes: Box[];
  shapes: SlideShape[];
  piece: SlideShape | null;
  target: SlideShape | null;
  runnerUp: SlideShape | null;
  /** The metric that selected the target. */
  decidingMetric: 'bboxIou' | 'alignedIou';
  /** Target minus runner-up on the deciding metric; null when there is no runner-up. */
  margin: number | null;
  /** Target minus runner-up on the aligned IoU, for comparison. */
  alignedMargin: number | null;
  /** Target minus runner-up on the bounding-box IoU, for comparison. */
  bboxMargin: number | null;
  slide: SlideVector | null;
  /**
   * Second opinion on the target, from the texture correlation. It never
   * changes target, runnerUp, margin or slide; it only says whether the
   * box-derived answer holds up. Null when the check was turned off.
   */
  verification: SlideVerification | null;
  /** Why there is no target, when there is none. */
  reason: string | null;
  /**
   * Known piece only: the piece's outline scanned along its whole row (the
   * fraction of its edge where the inside is darker than the outside), and
   * the texture peak beside it. 'agreement': the outline peak is on a model
   * hole. 'contour': a clear peak with no model hole on it (the model missed
   * the hole). 'model': the scan is ambiguous, so the best model hole decides.
   */
  scan?: {
    peak: { dx: number; score: number };
    second: { dx: number; score: number } | null;
    gap: number | null;
    texture: { dx: number; ncc: number };
  };
  decidedBy?: 'agreement' | 'contour' | 'model';
  usage: Usage | null;
  latencyMs: number | null;
  source: 'model' | 'saved' | null;
}

export interface LocateOptions {
  instructions?: string;
  max?: number;
  timeoutMs?: number;
  attempts?: number;
}

export interface LocateResult {
  boxes: Box[];
  usage: Usage | null;
  latencyMs: number | null;
  instructions: string;
  max: number;
  source: 'model' | 'saved';
}

export interface AnalyseOptions {
  dpr?: number;
  tolerance?: number;
  /** Which IoU selects the target. Defaults to 'bboxIou'. */
  metric?: 'bboxIou' | 'alignedIou';
  /** Run the local texture verification. Defaults to true. */
  verify?: boolean;
  /** Carried through when the boxes came from a call, model or saved. */
  usage?: Usage | null;
  latencyMs?: number | null;
  source?: 'model' | 'saved';
  /**
   * The piece, when the caller knows it exactly (a live widget serves it as
   * its own transparent image). Every box is then a hole, and centres come
   * from the masks rather than the model's looser boxes.
   */
  piece?: KnownPiece;
}

export interface KnownPiece {
  /** Where the piece image sits in the analysed image, in image pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Four bytes per pixel, row-major RGBA, as the widget serves the piece. */
  rgba: Uint8Array;
}

/** A known piece as a shape, its mask cut from the alpha channel. */
function knownPieceShape(piece: KnownPiece): ShapeGeometry & { mask: Mask } {
  const { width: w, height: h, rgba } = piece;
  const data = new Uint8Array(w * h);
  let minX = w, minY = h, maxX = -1, maxY = -1, area = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3] < 128) continue;
      data[y * w + x] = 1;
      area++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (area === 0) throw new Error('the known piece has no opaque pixel');
  const tight = { x: piece.x + minX, y: piece.y + minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  return {
    index: -1,
    kind: 'piece',
    box: { left: 0, top: 0, right: 0, bottom: 0, found: 1, confidence: 1 } as Box,
    found: 1,
    confidence: 1,
    rect: { x: piece.x, y: piece.y, w, h },
    centre: { x: tight.x + tight.w / 2, y: tight.y + tight.h / 2 },
    tight,
    area,
    fill: area / (tight.w * tight.h),
    aspect: tight.w / tight.h,
    bgLuma: 0,
    coreLuma: 0,
    mask: { width: w, height: h, data, originX: piece.x, originY: piece.y }
  };
}

// The piece's interior as a correlation template: the gradient magnitude of
// fully opaque pixels at least EDGE px from any transparent one, which drops
// the outline the widget draws around the piece. Gradients, not brightness:
// the hole is the same patch darkened, which flattens its brightness but
// keeps its edges. On 10 live challenges gradients put the real hole at
// least 0.26 above any other peak; brightness separated some by 0.04.
const EDGE = 4;

/** Gradient magnitude by central differences; the border stays 0. */
function gradient(width: number, height: number, luma: Float32Array): Float32Array {
  const out = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      out[i] = Math.hypot(luma[i + 1] - luma[i - 1], luma[i + width] - luma[i - width]);
    }
  }
  return out;
}

interface Template {
  xs: Int32Array;
  ys: Int32Array;
  values: Float32Array;
}

function pieceTemplate(piece: KnownPiece): Template {
  const { width: w, height: h, rgba } = piece;
  const opaque = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < w && y < h && rgba[(y * w + x) * 4 + 3] >= 250;
  const luma = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    luma[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  }
  const grad = gradient(w, h, luma);
  const xs: number[] = [];
  const ys: number[] = [];
  const values: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let inside = true;
      for (let dy = -EDGE; dy <= EDGE && inside; dy++) {
        for (let dx = -EDGE; dx <= EDGE && inside; dx++) inside = opaque(x + dx, y + dy);
      }
      if (!inside) continue;
      xs.push(x);
      ys.push(y);
      values.push(grad[y * w + x]);
    }
  }
  return { xs: Int32Array.from(xs), ys: Int32Array.from(ys), values: Float32Array.from(values) };
}

/** Masked NCC of the template with the piece image placed at (px, py), on gradients. */
function ncc(raster: Raster, template: Template, px: number, py: number): number {
  const { width: W, height: H, luma } = raster;
  const n = template.values.length;
  let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, count = 0;
  for (let i = 0; i < n; i++) {
    const x = px + template.xs[i];
    const y = py + template.ys[i];
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const a = template.values[i];
    const b = luma[y * W + x];
    sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b; count++;
  }
  if (count < n * 0.9) return -1;
  const cov = sab - (sa * sb) / count;
  const va = saa - (sa * sa) / count;
  const vb = sbb - (sb * sb) / count;
  return va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : -1;
}

/**
 * The best texture match for one hole: the piece slid so its tight box lines
 * up with the hole's, then searched RADIUS px either way, and DY_RADIUS px
 * vertically since the widget places the piece at the hole's height.
 */
const RADIUS = 12;
const DY_RADIUS = 2;
/** An outline peak this far above the next one, 25+ px away, decides alone. */
const CLEAR_GAP = 0.1;
/** A model hole whose texture match is this close to the outline peak agrees with it. */
const AGREE_PX = 8;
/** How far either side of the outline the inside and outside are sampled. */
const CONTOUR_OFFSET = 3;
/** The inside counts as darker below this fraction of the outside. */
const DARKER = 0.85;

/**
 * The piece's outline as sample pairs: a point CONTOUR_OFFSET px inside its
 * edge and one the same distance outside, along the alpha gradient.
 */
function contourPairs(piece: KnownPiece): Int32Array {
  const { width: w, height: h, rgba } = piece;
  const a = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= h ? 0 : rgba[(y * w + x) * 4 + 3]);
  const out: number[] = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      if (a(x, y) < 128) continue;
      if (a(x + 1, y) >= 128 && a(x - 1, y) >= 128 && a(x, y + 1) >= 128 && a(x, y - 1) >= 128) continue;
      const gx = a(x + 1, y) - a(x - 1, y);
      const gy = a(x, y + 1) - a(x, y - 1);
      const n = Math.hypot(gx, gy);
      if (n === 0) continue;
      // Alpha falls outward, so the outward normal is minus the gradient.
      const nx = -gx / n;
      const ny = -gy / n;
      out.push(
        Math.round(x - CONTOUR_OFFSET * nx),
        Math.round(y - CONTOUR_OFFSET * ny),
        Math.round(x + CONTOUR_OFFSET * nx),
        Math.round(y + CONTOUR_OFFSET * ny)
      );
    }
  }
  return Int32Array.from(out);
}

/** Fraction of the outline where the image is darker inside than outside, piece at (px, py). */
function contourFit(raster: Raster, pairs: Int32Array, px: number, py: number): number {
  const { width: W, height: H, luma } = raster;
  let darker = 0;
  let count = 0;
  for (let i = 0; i < pairs.length; i += 4) {
    const ix = px + pairs[i], iy = py + pairs[i + 1], ex = px + pairs[i + 2], ey = py + pairs[i + 3];
    if (ix < 0 || iy < 0 || ex < 0 || ey < 0 || ix >= W || ex >= W || iy >= H || ey >= H) continue;
    count++;
    if (luma[iy * W + ix] < luma[ey * W + ex] * DARKER) darker++;
  }
  return count > 0 ? darker / count : 0;
}

/**
 * The piece's outline along its whole row: the hole is where the piece's
 * exact shape traces a dark inside against a lighter outside. The shape
 * decides, so a hole rotated against the piece scores low even when its
 * texture looks alike. The fit is flat for a few px at the true position, so
 * the position is the middle of that plateau. The texture peak is kept as a
 * second opinion: on smooth backgrounds it is weak and lands 3-6 px short.
 */
function rowScan(
  raster: Raster,
  edges: Raster,
  template: Template,
  pairs: Int32Array,
  piece: KnownPiece
): NonNullable<SlideAnalysis['scan']> {
  const fits: Array<{ dx: number; score: number }> = [];
  let texture = { dx: 0, ncc: -1 };
  for (let dx = 1; dx + piece.x + piece.width <= raster.width; dx++) {
    let fit = 0;
    for (let dy = -DY_RADIUS; dy <= DY_RADIUS; dy++) {
      fit = Math.max(fit, contourFit(raster, pairs, piece.x + dx, piece.y + dy));
      const t = ncc(edges, template, piece.x + dx, piece.y + dy);
      if (t > texture.ncc) texture = { dx, ncc: t };
    }
    fits.push({ dx, score: round3(fit) });
  }
  const best = fits.reduce((m, f) => (f.score > m.score ? f : m), fits[0] ?? { dx: 0, score: 0 });
  const plateau = fits.filter((f) => f.score === best.score && Math.abs(f.dx - best.dx) <= 12).map((f) => f.dx);
  const peak = { dx: Math.round((Math.min(...plateau) + Math.max(...plateau)) / 2), score: best.score };
  const second =
    [...fits].sort((a, b) => b.score - a.score).find((f) => Math.abs(f.dx - peak.dx) > 25) ?? null;
  return {
    peak,
    second,
    gap: second ? round3(peak.score - second.score) : null,
    texture: { dx: texture.dx, ncc: round3(texture.ncc) }
  };
}

function textureMatch(
  raster: Raster,
  template: Template,
  piece: KnownPiece,
  pieceTight: PixelRect,
  hole: PixelRect
): { ncc: number; dx: number } {
  const centre = Math.round(hole.x + hole.w / 2 - (pieceTight.x + pieceTight.w / 2));
  let best = { ncc: -1, dx: centre };
  for (let dx = centre - RADIUS; dx <= centre + RADIUS; dx++) {
    for (let dy = -DY_RADIUS; dy <= DY_RADIUS; dy++) {
      const v = ncc(raster, template, piece.x + dx, piece.y + dy);
      if (v > best.ncc) best = { ncc: v, dx };
    }
  }
  return { ncc: round3(best.ncc), dx: best.dx };
}

// --- image helpers ---------------------------------------------------------

interface Raster {
  width: number;
  height: number;
  luma: Float32Array;
}

async function decode(image: Buffer): Promise<Raster> {
  const { data, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const luma = new Float32Array(info.width * info.height);
  const step = info.channels;
  for (let i = 0, p = 0; i < luma.length; i++, p += step) {
    luma[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }
  return { width: info.width, height: info.height, luma };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// --- mask extraction -------------------------------------------------------

interface Mask {
  width: number;
  height: number;
  data: Uint8Array;
  /** Mask grid origin in image pixels. */
  originX: number;
  originY: number;
}

function extractShape(raster: Raster, box: Box, index: number): ShapeGeometry & { mask: Mask } {
  const { width: W, height: H, luma } = raster;
  const x0 = Math.max(0, Math.min(W - 1, Math.round(box.left * W)));
  const x1 = Math.max(x0, Math.min(W - 1, Math.round(box.right * W)));
  const y0 = Math.max(0, Math.min(H - 1, Math.round(box.top * H)));
  const y1 = Math.max(y0, Math.min(H - 1, Math.round(box.bottom * H)));
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;

  const ring: number[] = [];
  const rx = Math.max(2, Math.round(w * RING_FRACTION));
  const ry = Math.max(2, Math.round(h * RING_FRACTION));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const edge = x - x0 < rx || x1 - x < rx || y - y0 < ry || y1 - y < ry;
      if (edge) ring.push(luma[y * W + x]);
    }
  }

  const inner: number[] = [];
  const ix = Math.round(w * 0.25);
  const iy = Math.round(h * 0.25);
  for (let y = y0 + iy; y <= y1 - iy; y++) {
    for (let x = x0 + ix; x <= x1 - ix; x++) inner.push(luma[y * W + x]);
  }

  const bg = median(ring);
  const core = median(inner);
  const kind: ShapeKind = core > bg ? 'piece' : 'hole';

  const data = new Uint8Array(w * h);
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  let area = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l = luma[(y0 + y) * W + (x0 + x)];
      const on = kind === 'piece' ? l > bg + MASK_DELTA : l < bg - MASK_DELTA;
      if (on) {
        data[y * w + x] = 1;
        area++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (area === 0) {
    minX = 0;
    minY = 0;
    maxX = w - 1;
    maxY = h - 1;
  }
  const tw = maxX - minX + 1;
  const th = maxY - minY + 1;

  return {
    index,
    kind,
    box,
    found: box.found,
    confidence: box.confidence,
    rect: { x: x0, y: y0, w, h },
    centre: {
      x: ((box.left + box.right) / 2) * W,
      y: ((box.top + box.bottom) / 2) * H
    },
    tight: { x: x0 + minX, y: y0 + minY, w: tw, h: th },
    area,
    fill: area > 0 ? area / (tw * th) : 0,
    aspect: tw / th,
    bgLuma: Math.round(bg),
    coreLuma: Math.round(core),
    mask: { width: w, height: h, data, originX: x0, originY: y0 }
  };
}

// --- rasterisation ---------------------------------------------------------

/** Stretches the mask's tight box into a square grid, the plain baseline. */
function bboxRaster(mask: Mask, tight: PixelRect): Uint8Array {
  const out = new Uint8Array(GRID * GRID);
  for (let y = 0; y < GRID; y++) {
    const sy = tight.y - mask.originY + Math.min(tight.h - 1, Math.floor((y / GRID) * tight.h));
    for (let x = 0; x < GRID; x++) {
      const sx = tight.x - mask.originX + Math.min(tight.w - 1, Math.floor((x / GRID) * tight.w));
      out[y * GRID + x] = mask.data[sy * mask.width + sx];
    }
  }
  return out;
}

/**
 * Rasterises the mask in a shape-normalised frame: the centroid sits at the
 * grid centre, the principal axis is vertical, and the scale is
 * 1/sqrt(area), so one shape unit is sqrt(area) image pixels. The window
 * spans two shape units each way, which contains any shape of this area
 * without clipping.
 */
function alignedRaster(mask: Mask, tight: PixelRect): Uint8Array {
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) {
      if (mask.data[y * mask.width + x]) {
        sumX += x;
        sumY += y;
        count++;
      }
    }
  }
  if (count === 0) return new Uint8Array(GRID * GRID);

  const cx = mask.originX + sumX / count;
  const cy = mask.originY + sumY / count;

  let cxx = 0;
  let cyy = 0;
  let cxy = 0;
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) {
      if (!mask.data[y * mask.width + x]) continue;
      const dx = mask.originX + x - cx;
      const dy = mask.originY + y - cy;
      cxx += dx * dx;
      cyy += dy * dy;
      cxy += dx * dy;
    }
  }
  cxx /= count;
  cyy /= count;
  cxy /= count;

  // Principal axis angle, then a canonical sign so two shapes that are
  // flipped copies of each other land in the same orientation.
  let alpha = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  const ex = Math.cos(alpha);
  const ey = Math.sin(alpha);
  if ((Math.abs(ey) >= Math.abs(ex) && ey > 0) || (Math.abs(ex) > Math.abs(ey) && ex < 0)) {
    alpha += Math.PI;
  }

  // Rotate the shape so its principal axis points down the grid.
  const delta = Math.PI / 2 - alpha;
  const cos = Math.cos(delta);
  const sin = Math.sin(delta);
  const scale = Math.sqrt(count);

  const out = new Uint8Array(GRID * GRID);
  for (let j = 0; j < GRID; j++) {
    const qy = ((j + 0.5) / GRID) * 2 - 1;
    for (let i = 0; i < GRID; i++) {
      const qx = ((i + 0.5) / GRID) * 2 - 1;
      const px = cx + scale * (cos * qx - sin * qy);
      const py = cy + scale * (sin * qx + cos * qy);
      const mx = Math.round(px) - mask.originX;
      const my = Math.round(py) - mask.originY;
      if (mx >= 0 && mx < mask.width && my >= 0 && my < mask.height) {
        out[j * GRID + i] = mask.data[my * mask.width + mx];
      }
    }
  }
  return out;
}

function iou(a: Uint8Array, b: Uint8Array): number {
  let inter = 0;
  let uni = 0;
  for (let i = 0; i < GRID * GRID; i++) {
    const p = a[i];
    const q = b[i];
    if (p && q) inter++;
    if (p || q) uni++;
  }
  return uni > 0 ? inter / uni : 0;
}

// --- locating --------------------------------------------------------------

/**
 * One boxes question, one call. The key is read by decide at call time
 * and never appears in the returned value.
 */
export async function locateShapes(image: Buffer, options: LocateOptions = {}): Promise<LocateResult> {
  const instructions = options.instructions ?? DEFAULT_INSTRUCTIONS;
  const max = options.max ?? DEFAULT_MAX_BOXES;
  let result;
  try {
    result = await decide({
      images: [toDataUrl(image)],
      questions: { shapes: boxesQuestion(instructions, max) },
      timeoutMs: options.timeoutMs,
      attempts: options.attempts
    });
  } catch (err) {
    // Most Decisions v1 providers reject box questions with a 400. The
    // outline scan then decides alone (40/40 offline without a model).
    if (err instanceof AppError && /^model api 400\b/.test(err.message)) {
      return { boxes: [], usage: null, latencyMs: null, instructions, max, source: 'model' };
    }
    throw err;
  }
  // A refusal (nothing found) leaves the key out: no boxes, the scan decides.
  const answer = result.answers['shapes'];
  if (answer && answer.type !== 'boxes') {
    throw new Error('the model did not answer the boxes question');
  }
  return {
    boxes: answer?.boxes ?? [],
    usage: result.usage,
    latencyMs: result.latencyMs,
    instructions,
    max,
    source: 'model'
  };
}

/**
 * The offline twin of locateShapes: takes a saved boxes payload and makes no
 * network call. Accepts the spike's own shape ({ shapes: { boxes } }) or a
 * bare { boxes }.
 */
export function locateShapesFromSaved(saved: unknown): LocateResult {
  const obj = (saved ?? {}) as Record<string, unknown>;
  const shapes = obj['shapes'] as Record<string, unknown> | undefined;
  const raw = (shapes && Array.isArray(shapes['boxes']) ? shapes['boxes'] : obj['boxes']) as
    | unknown[]
    | undefined;
  if (!Array.isArray(raw)) {
    throw new Error('saved payload has no boxes array');
  }
  const boxes: Box[] = raw.map((entry, index) => {
    const b = (entry ?? {}) as Record<string, unknown>;
    const num = (key: string): number => {
      const v = b[key];
      return typeof v === 'number' && Number.isFinite(v) ? v : 0;
    };
    return {
      top: num('top'),
      bottom: num('bottom'),
      left: num('left'),
      right: num('right'),
      found: num('found'),
      confidence: num('confidence')
    };
  });
  if (boxes.length === 0) throw new Error('saved payload has an empty boxes array');

  const usageRaw = obj['usage'] as Record<string, unknown> | undefined;
  const inputTokens = typeof usageRaw?.['inputTokens'] === 'number' ? usageRaw['inputTokens'] : 0;
  const cost = typeof usageRaw?.['cost'] === 'number' ? usageRaw['cost'] : undefined;
  // A saved payload made no call: zero requests, whatever tokens it carries.
  const usage: Usage = usageRaw ? usageFrom(0, inputTokens, cost) : emptyUsage();
  const latencyMs = typeof obj['latencyMs'] === 'number' ? obj['latencyMs'] : null;

  return {
    boxes,
    usage,
    latencyMs,
    instructions: DEFAULT_INSTRUCTIONS,
    max: DEFAULT_MAX_BOXES,
    source: 'saved'
  };
}

// --- analysis --------------------------------------------------------------

/**
 * Local geometry only: no network, no model. Classifies each box as piece or
 * hole by luminance, scores every hole against the piece, applies the height
 * filter and returns the target plus the slide vector.
 */
export async function analyseShapes(
  image: Buffer,
  boxes: Box[],
  options: AnalyseOptions = {}
): Promise<SlideAnalysis> {
  const dpr = options.dpr ?? 1;
  const tolerance = options.tolerance ?? DEFAULT_TOLERANCE;
  const metric = options.metric ?? 'bboxIou';
  const raster = await decode(image);

  const known = options.piece ? knownPieceShape(options.piece) : null;
  const extracted = boxes.map((box, index) => {
    const shape = extractShape(raster, box, index);
    if (!known) return shape;
    // Every box is a hole; its centre is its mask's, as the piece's is.
    const { tight } = shape;
    return { ...shape, kind: 'hole' as const, centre: { x: tight.x + tight.w / 2, y: tight.y + tight.h / 2 } };
  });

  // The piece is the leftmost of the shapes that are lighter than their
  // own background. A wide bright highlight can beat the real piece on
  // luminance, so the position decides and the luminance gap only breaks a
  // tie between two candidates that start at the same x.
  let pieceRef: (typeof extracted)[number] | null = known;
  for (const shape of known ? [] : extracted) {
    if (shape.kind !== 'piece') continue;
    if (!pieceRef) {
      pieceRef = shape;
      continue;
    }
    if (shape.rect.x < pieceRef.rect.x) {
      pieceRef = shape;
    } else if (
      shape.rect.x === pieceRef.rect.x &&
      shape.coreLuma - shape.bgLuma > pieceRef.coreLuma - pieceRef.bgLuma
    ) {
      pieceRef = shape;
    }
  }

  // The verification runs on the finished analysis and never writes back
  // into it: target, runnerUp, margin and slide are decided by the geometry
  // above and stay exactly as the boxes made them.
  const withVerification = async (result: SlideAnalysis): Promise<SlideAnalysis> => {
    if (options.verify === false) {
      result.verification = null;
      return result;
    }
    result.verification = await verifySlide({
      image,
      pieceRect: result.piece ? result.piece.rect : null,
      targetRect: result.target ? result.target.rect : null,
      boxSlideDx: result.slide ? result.slide.dxImagePx : null
    });
    return result;
  };

  const base: SlideAnalysis = {
    image: { width: raster.width, height: raster.height },
    dpr,
    tolerance,
    boxes,
    shapes: [],
    piece: null,
    target: null,
    runnerUp: null,
    decidingMetric: metric,
    margin: null,
    alignedMargin: null,
    bboxMargin: null,
    slide: null,
    verification: null,
    reason: null,
    usage: options.usage ?? null,
    latencyMs: options.latencyMs ?? null,
    source: options.source ?? null
  };

  if (!pieceRef) {
    base.reason = 'no piece found: no box is lighter than its background';
    for (const shape of extracted) {
      base.shapes.push({ ...stripMask(shape), score: null, dx: null, dy: null, candidate: false, rejected: null });
    }
    return withVerification(base);
  }


  const pieceBbox = bboxRaster(pieceRef.mask, pieceRef.tight);
  const pieceAligned = alignedRaster(pieceRef.mask, pieceRef.tight);
  const heightLimit = tolerance * (known ? known.tight.h : pieceRef.rect.h);
  const template = known ? pieceTemplate(options.piece!) : null;
  const edges: Raster | null = known
    ? { width: raster.width, height: raster.height, luma: gradient(raster.width, raster.height, raster.luma) }
    : null;
  if (known) {
    base.shapes.push({ ...stripMask(known), score: null, dx: 0, dy: 0, candidate: false, rejected: null });
  }

  for (const shape of extracted) {
    if (shape === pieceRef) {
      base.shapes.push({
        ...stripMask(shape),
        score: null,
        dx: 0,
        dy: 0,
        candidate: false,
        rejected: null
      });
      continue;
    }
    const dx = shape.centre.x - pieceRef.centre.x;
    const dy = shape.centre.y - pieceRef.centre.y;
    const score: ShapeScore = {
      alignedIou: round3(iou(pieceAligned, alignedRaster(shape.mask, shape.tight))),
      bboxIou: round3(iou(pieceBbox, bboxRaster(shape.mask, shape.tight))),
      areaRatio: round3(pieceRef.area > 0 ? shape.area / pieceRef.area : 0),
      aspectDiff: round3(Math.abs(shape.aspect - pieceRef.aspect))
    };
    if (known && template) {
      const match = textureMatch(edges!, template, options.piece!, known.tight, shape.tight);
      score.texture = match.ncc;
      score.textureDx = match.dx;
    }
    // A known piece sits at its hole's height and the texture search already
    // runs there, so a noisy hole outline must not filter it out.
    const rejected: RejectReason | null = known || Math.abs(dy) <= heightLimit ? null : 'height';
    base.shapes.push({
      ...stripMask(shape),
      score,
      dx: round3(dx),
      dy: round3(dy),
      candidate: rejected === null,
      rejected
    });
  }

  const pieceShape = base.shapes.find((s) => s.index === pieceRef!.index) ?? null;
  base.piece = pieceShape;

  if (known) {
    const scan = rowScan(raster, edges!, template!, contourPairs(options.piece!), options.piece!);
    base.scan = scan;
    const onPeak = base.shapes.find(
      (s) => s.candidate && s.score?.textureDx !== undefined && Math.abs(s.score.textureDx - scan.peak.dx) <= AGREE_PX
    );
    const clear = scan.gap === null || scan.gap >= CLEAR_GAP;
    if (onPeak || clear) {
      const dx = scan.peak.dx;
      base.target = onPeak ?? null;
      base.decidedBy = onPeak ? 'agreement' : 'contour';
      base.margin = scan.gap;
      base.slide = { dxImagePx: dx, dyImagePx: 0, dxCssPx: round3(dx / dpr), dyCssPx: 0 };
      if (dx <= 0) {
        base.slide = null;
        base.reason = 'the outline peaks left of the piece; a slide cannot go backwards';
      } else if (!onPeak) {
        base.reason = 'decided by the outline scan; no model hole sits on its peak';
      }
      return withVerification(base);
    }
  }

  const candidates = base.shapes
    .filter((s) => s.candidate && s.score !== null)
    .sort((a, b) =>
      known
        ? (b.score!.texture ?? -1) - (a.score!.texture ?? -1) || a.index - b.index
        : (b.score![metric] - a.score![metric]) || (a.index - b.index)
    );

  if (candidates.length === 0) {
    base.reason =
      'no candidate survived the height filter: every hole sits more than ' +
      heightLimit.toFixed(1) +
      ' px from the piece centre';
    return withVerification(base);
  }

  const target = candidates[0];
  const runnerUp = candidates[1] ?? null;

  // Fail closed on a backwards slide. A GeeTest widget shows the piece at
  // the left and the hole to its right, so a target at or left of the piece
  // means the geometry is wrong, not that the slide goes left. No target and
  // no slide vector are emitted; the shapes and the piece stay as they are.
  const slideDx = target.centre.x - pieceShape!.centre.x;
  if (slideDx <= 0) {
    base.reason =
      'the best candidate sits left of the piece; a slide cannot go backwards';
    return withVerification(base);
  }

  base.target = target;
  base.runnerUp = runnerUp;
  base.margin = !runnerUp
    ? null
    : known
      ? round3((target.score!.texture ?? 0) - (runnerUp.score!.texture ?? 0))
      : round3(target.score![metric] - runnerUp.score![metric]);
  base.alignedMargin = runnerUp ? round3(target.score!.alignedIou - runnerUp.score!.alignedIou) : null;
  base.bboxMargin = runnerUp ? round3(target.score!.bboxIou - runnerUp.score!.bboxIou) : null;
  // With a known piece the texture match is the distance: it is where the
  // piece's own pixels line up, finer than either mask centre.
  if (known && target.score?.textureDx !== undefined) {
    const dx = target.score.textureDx;
    base.decidedBy = 'model';
    base.slide = { dxImagePx: dx, dyImagePx: 0, dxCssPx: round3(dx / dpr), dyCssPx: 0 };
    return withVerification(base);
  }
  base.slide = {
    dxImagePx: round3(target.centre.x - pieceShape!.centre.x),
    dyImagePx: round3(target.centre.y - pieceShape!.centre.y),
    dxCssPx: round3((target.centre.x - pieceShape!.centre.x) / dpr),
    dyCssPx: round3((target.centre.y - pieceShape!.centre.y) / dpr)
  };
  return withVerification(base);
}

function stripMask(shape: {
  mask: Mask;
} & ShapeGeometry): ShapeGeometry {
  const { mask, ...rest } = shape;
  void mask;
  return rest;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
