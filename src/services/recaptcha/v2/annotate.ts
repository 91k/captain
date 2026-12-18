// Debug aid: draw one method's tile decisions onto a copy of the challenge
// image so a run can be inspected by eye. Not product code.
//
// Part of the recaptcha service.
//
//   green fill    tile clicked
//   red outline   tile skipped
//   dashed edge   decided by the single-tile fallback re-ask
//   label         deciding probability, with the method probability in
//                 brackets when the fallback replaced it
//   corner tag    tile_R_C, matching the question keys and the JSONL record
//
// A legend strip with method, category, usage and latency is appended below the
// image, so an annotated file is self-explanatory on its own.

import sharp from 'sharp';
import { gridDim, type TileSolveResult } from './tiles.js';

const LEGEND_HEIGHT = 74;
const CLICK = '#00e676';
const SKIP = '#ff5252';
const FALLBACK = '#ffd740';

export interface AnnotateOptions {
  image: Buffer;
  result: TileSolveResult;
  outPath: string;
  category: string;
  fallbackEnabled: boolean;
}

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function labelFor(p: number, pMethod: number, source: string): string {
  const base = p.toFixed(2);
  return source === 'fallback' && Math.abs(p - pMethod) > 0.005
    ? base + ' [' + pMethod.toFixed(2) + ']'
    : base;
}

export async function annotateResult(options: AnnotateOptions): Promise<string> {
  const { image, result, outPath, category, fallbackEnabled } = options;
  const meta = await sharp(image).metadata();
  const width = meta.width;
  const height = meta.height;
  if (!width || !height) throw new Error('could not read image dimensions');

  const n = gridDim(result.grid);
  const shapes: string[] = [];

  for (const d of result.decisions) {
    const x = Math.round((d.col * width) / n);
    const y = Math.round((d.row * height) / n);
    const w = Math.round(((d.col + 1) * width) / n) - x;
    const h = Math.round(((d.row + 1) * height) / n) - y;
    const inset = 2;
    const rx = x + inset;
    const ry = y + inset;
    const rw = w - inset * 2;
    const rh = h - inset * 2;

    if (d.click) {
      shapes.push(
        '<rect x="' + rx + '" y="' + ry + '" width="' + rw + '" height="' + rh +
          '" fill="' + CLICK + '" fill-opacity="0.30" stroke="' + CLICK + '" stroke-width="3"/>'
      );
    } else {
      shapes.push(
        '<rect x="' + rx + '" y="' + ry + '" width="' + rw + '" height="' + rh +
          '" fill="none" stroke="' + SKIP + '" stroke-opacity="0.8" stroke-width="2"/>'
      );
    }
    if (d.source === 'fallback') {
      shapes.push(
        '<rect x="' + (rx + 5) + '" y="' + (ry + 5) + '" width="' + (rw - 10) + '" height="' + (rh - 10) +
          '" fill="none" stroke="' + FALLBACK + '" stroke-width="2" stroke-dasharray="6 5"/>'
      );
    }

    const label = labelFor(d.p, d.pMethod, d.source);
    const labelWidth = Math.min(rw - 6, 10 + label.length * 7.9);
    shapes.push(
      '<rect x="' + (rx + 3) + '" y="' + (ry + 3) + '" width="' + labelWidth +
        '" height="19" rx="3" fill="#000" fill-opacity="0.66"/>'
    );
    shapes.push(
      '<text x="' + (rx + 8) + '" y="' + (ry + 17) +
        '" font-family="monospace" font-size="13" fill="#ffffff">' + esc(label) + '</text>'
    );

    const tag = (d.row + 1) + '_' + (d.col + 1);
    shapes.push(
      '<rect x="' + (rx + 3) + '" y="' + (ry + rh - 20) + '" width="' + (8 + tag.length * 6.6) +
        '" height="16" rx="3" fill="#000" fill-opacity="0.55"/>'
    );
    shapes.push(
      '<text x="' + (rx + 7) + '" y="' + (ry + rh - 8) +
        '" font-family="monospace" font-size="11" fill="#e0e0e0">' + tag + '</text>'
    );
  }

  const clicks = result.decisions.filter((d) => d.click).length;
  const top = height;
  const legend: string[] = [
    '<rect x="0" y="' + top + '" width="' + width + '" height="' + LEGEND_HEIGHT + '" fill="#111111"/>',
    '<text x="10" y="' + (top + 22) + '" font-family="monospace" font-size="15" fill="#ffffff">' +
      esc(result.method + '  ' + result.grid + '  "' + category + '"  fallback ' + (fallbackEnabled ? 'on' : 'off')) +
      '</text>',
    '<text x="10" y="' + (top + 43) + '" font-family="monospace" font-size="12" fill="#cccccc">' +
      esc(
        result.usage.inputTokens + ' tok   $' + result.usage.cost.toExponential(3) + '   ' +
          result.latencyMs + ' ms   ' + result.requests + ' req   ' + clicks + ' clicks   band ' +
          result.band.inBand.length + '   reasked ' + result.band.reasked.length
      ) +
      '</text>',
    '<rect x="10" y="' + (top + 53) + '" width="12" height="12" fill="' + CLICK + '" fill-opacity="0.45" stroke="' + CLICK + '"/>',
    '<text x="28" y="' + (top + 63) + '" font-family="monospace" font-size="11" fill="#bbbbbb">click</text>',
    '<rect x="74" y="' + (top + 53) + '" width="12" height="12" fill="none" stroke="' + SKIP + '"/>',
    '<text x="92" y="' + (top + 63) + '" font-family="monospace" font-size="11" fill="#bbbbbb">skip</text>',
    '<rect x="132" y="' + (top + 53) + '" width="12" height="12" fill="none" stroke="' + FALLBACK + '" stroke-dasharray="3 2"/>',
    '<text x="150" y="' + (top + 63) + '" font-family="monospace" font-size="11" fill="#bbbbbb">fallback re-ask  [method p]</text>'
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
