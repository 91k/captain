// Debug aid: draw the slide analysis onto a copy of the puzzle image so a
// run can be checked by eye. Not product code.
//
//   cyan box      the draggable piece
//   orange box    a hole (dashed when the height filter rejected it)
//   green box     the chosen target
//   green arrow   piece centre to target centre
//   magenta box   the texture peak, where the verification says the piece goes
//   distance      image pixels and CSS pixels, next to the arrow
//   corner tag    box index, matching the JSON and the JSONL record
//
// A legend strip with the image size, dpr, tolerance, usage and latency is
// appended below the image, so an annotated file is self-explanatory on its own.

import sharp from 'sharp';
import type { SlideAnalysis, SlideShape } from './analyze.js';

const LEGEND_HEIGHT = 74;
const PIECE = '#00e5ff';
const HOLE = '#ff9800';
const TARGET = '#00e676';
const PEAK = '#ff00ff';

export interface SlideAnnotateOptions {
  image: Buffer;
  result: SlideAnalysis;
  outPath: string;
}

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function label(shape: SlideShape, isTarget: boolean): string {
  if (shape.kind === 'piece') return '#' + shape.index + ' piece';
  if (isTarget) return '#' + shape.index + ' hole target';
  if (shape.rejected === 'height') return '#' + shape.index + ' hole x height';
  return '#' + shape.index + ' hole';
}

function strokeFor(shape: SlideShape, isTarget: boolean): string {
  if (shape.kind === 'piece') return PIECE;
  if (isTarget) return TARGET;
  return HOLE;
}

export async function annotateSlide(options: SlideAnnotateOptions): Promise<string> {
  const { image, result, outPath } = options;
  const meta = await sharp(image).metadata();
  const width = meta.width;
  const height = meta.height;
  if (!width || !height) throw new Error('could not read image dimensions');

  const shapes: string[] = [];
  const piece = result.piece;
  const target = result.target;

  for (const shape of result.shapes) {
    const isTarget = target !== null && shape.index === target.index;
    const colour = strokeFor(shape, isTarget);
    const inset = 2;
    const rx = shape.rect.x + inset;
    const ry = shape.rect.y + inset;
    const rw = shape.rect.w - inset * 2;
    const rh = shape.rect.h - inset * 2;
    const dashed = shape.rejected === 'height';

    shapes.push(
      '<rect x="' + rx + '" y="' + ry + '" width="' + rw + '" height="' + rh +
        '" fill="' + colour + '" fill-opacity="0.14" stroke="' + colour + '" stroke-width="' +
        (isTarget ? 4 : 3) + '"' + (dashed ? ' stroke-dasharray="7 5"' : '') + '/>'
    );

    const text = label(shape, isTarget);
    const labelWidth = Math.min(rw - 6, 10 + text.length * 7.4);
    shapes.push(
      '<rect x="' + (rx + 3) + '" y="' + (ry + 3) + '" width="' + labelWidth +
        '" height="19" rx="3" fill="#000" fill-opacity="0.66"/>'
    );
    shapes.push(
      '<text x="' + (rx + 8) + '" y="' + (ry + 17) +
        '" font-family="monospace" font-size="13" fill="#ffffff">' + esc(text) + '</text>'
    );

    if (shape.score) {
      const score = 'iou ' + shape.score.alignedIou.toFixed(3) + ' / ' + shape.score.bboxIou.toFixed(3);
      const scoreWidth = 10 + score.length * 6.8;
      shapes.push(
        '<rect x="' + (rx + 3) + '" y="' + (ry + 24) + '" width="' + scoreWidth +
          '" height="17" rx="3" fill="#000" fill-opacity="0.55"/>'
      );
      shapes.push(
        '<text x="' + (rx + 8) + '" y="' + (ry + 36) +
          '" font-family="monospace" font-size="11" fill="#dddddd">' + esc(score) + '</text>'
      );
    }
  }

  // Arrow from the piece centre to the target centre, with the distance.
  if (piece && target && result.slide) {
    const x1 = piece.centre.x;
    const y1 = piece.centre.y;
    const x2 = target.centre.x;
    const y2 = target.centre.y;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const head = 15;
    const half = 5;
    const bx = x2 - ux * head;
    const by = y2 - uy * head;
    const nx = -uy;
    const ny = ux;

    shapes.push(
      '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + bx + '" y2="' + by +
        '" stroke="' + TARGET + '" stroke-width="3" stroke-opacity="0.95"/>'
    );
    shapes.push(
      '<polygon points="' + x2 + ',' + y2 + ' ' + (bx + nx * half) + ',' + (by + ny * half) + ' ' +
        (bx - nx * half) + ',' + (by - ny * half) + '" fill="' + TARGET + '"/>'
    );
    shapes.push(
      '<circle cx="' + x1 + '" cy="' + y1 + '" r="5" fill="none" stroke="' + PIECE + '" stroke-width="3"/>'
    );

    const distance =
      result.slide.dxImagePx.toFixed(1) + ' px  /  ' + result.slide.dxCssPx.toFixed(1) + ' CSS px';
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2 - 10;
    const widthText = 10 + distance.length * 7.2;
    shapes.push(
      '<rect x="' + (mx - widthText / 2) + '" y="' + (my - 14) + '" width="' + widthText +
        '" height="19" rx="3" fill="#000" fill-opacity="0.66"/>'
    );
    shapes.push(
      '<text x="' + (mx - widthText / 2 + 5) + '" y="' + (my - 1) +
        '" font-family="monospace" font-size="13" fill="#ffffff">' + esc(distance) + '</text>'
    );
  }

  // The texture peak: where the piece's own texture best matches the image,
  // drawn as the piece's rectangle translated by the peak offset. It is a
  // second opinion, so it is dashed and a different colour from the boxes.
  const verification = result.verification;
  const peak = verification ? verification.peak : null;
  if (piece && peak) {
    const px = piece.rect.x + peak.dx;
    const py = piece.rect.y + peak.dy;
    const pw = piece.rect.w;
    const ph = piece.rect.h;
    shapes.push(
      '<rect x="' + px + '" y="' + py + '" width="' + pw + '" height="' + ph +
        '" fill="' + PEAK + '" fill-opacity="0.10" stroke="' + PEAK + '" stroke-width="3"' +
        ' stroke-dasharray="10 6"/>'
    );
    const cx = piece.centre.x + peak.dx;
    const cy = piece.centre.y + peak.dy;
    shapes.push(
      '<circle cx="' + cx + '" cy="' + cy + '" r="6" fill="none" stroke="' + PEAK + '" stroke-width="3"/>'
    );
    const tag = 'ncc ' + peak.ncc.toFixed(3);
    const tagWidth = 10 + tag.length * 7.4;
    shapes.push(
      '<rect x="' + (px + 3) + '" y="' + (py + 3) + '" width="' + tagWidth +
        '" height="19" rx="3" fill="#000" fill-opacity="0.66"/>'
    );
    shapes.push(
      '<text x="' + (px + 8) + '" y="' + (py + 17) +
        '" font-family="monospace" font-size="13" fill="' + PEAK + '">' + esc(tag) + '</text>'
    );
  }

  const top = height;
  const usage = result.usage;
  const legend: string[] = [
    '<rect x="0" y="' + top + '" width="' + width + '" height="' + LEGEND_HEIGHT + '" fill="#111111"/>',
    '<text x="10" y="' + (top + 22) + '" font-family="monospace" font-size="15" fill="#ffffff">' +
      esc(
        'slide  ' + result.image.width + 'x' + result.image.height + '  dpr ' + result.dpr +
          '  tolerance ' + result.tolerance +
          (target ? '  target #' + target.index : '  target none')
      ) +
      '</text>',
    '<text x="10" y="' + (top + 43) + '" font-family="monospace" font-size="12" fill="#cccccc">' +
      esc(
        (usage ? usage.inputTokens + ' tok   $' + usage.cost.toExponential(3) : 'no call') +
          '   ' + (result.latencyMs === null ? 'n/a' : result.latencyMs + ' ms') +
          '   source ' + (result.source ?? 'n/a') +
          '   margin ' + (result.margin === null ? 'n/a' : result.margin.toFixed(3)) +
          ' (' + result.decidingMetric + ')' +
          '   aligned margin ' + (result.alignedMargin === null ? 'n/a' : result.alignedMargin.toFixed(3)) +
          '   verify ' + (result.verification ? result.verification.verdict : 'off')
      ) +
      '</text>',
    '<rect x="10" y="' + (top + 53) + '" width="12" height="12" fill="none" stroke="' + PIECE + '" stroke-width="3"/>',
    '<text x="28" y="' + (top + 63) + '" font-family="monospace" font-size="11" fill="#bbbbbb">piece</text>',
    '<rect x="74" y="' + (top + 53) + '" width="12" height="12" fill="none" stroke="' + HOLE + '" stroke-width="3"/>',
    '<text x="92" y="' + (top + 63) + '" font-family="monospace" font-size="11" fill="#bbbbbb">hole</text>',
    '<rect x="138" y="' + (top + 53) + '" width="12" height="12" fill="none" stroke="' + TARGET + '" stroke-width="3"/>',
    '<text x="156" y="' + (top + 63) + '" font-family="monospace" font-size="11" fill="#bbbbbb">target</text>',
    '<line x1="222" y1="' + (top + 59) + '" x2="248" y2="' + (top + 59) + '" stroke="' + TARGET + '" stroke-width="3"/>',
    '<text x="256" y="' + (top + 63) + '" font-family="monospace" font-size="11" fill="#bbbbbb">slide distance</text>',
    '<rect x="366" y="' + (top + 53) + '" width="12" height="12" fill="none" stroke="' + PEAK + '" stroke-width="3" stroke-dasharray="4 3"/>',
    '<text x="384" y="' + (top + 63) + '" font-family="monospace" font-size="11" fill="#bbbbbb">ncc peak</text>'
  ];

  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + (height + LEGEND_HEIGHT) + '">' +
    shapes.join('') + legend.join('') + '</svg>';

  await sharp({
    create: { width, height: height + LEGEND_HEIGHT, channels: 3, background: '#111111' }
  })
    .composite([
      { input: image, top: 0, left: 0 },
      { input: Buffer.from(svg), top: 0, left: 0 }
    ])
    .png()
    .toFile(outPath);

  return outPath;
}
