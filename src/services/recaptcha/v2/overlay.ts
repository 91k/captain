// The model's answer drawn on the image it was shown.
//
// Part of the recaptcha service. It renders nothing on its own: the caller
// decides where the buffer goes. It is a debugging aid, so a failure to render
// must never break a solve.
//
// Limits:
//   - the overlay is drawn in image pixels, so it assumes the image is the grid
//     itself, with no border around it
//   - the caption is clipped, not wrapped

import sharp from 'sharp';
import type { Box } from '../../../core/model/decisions.js';
import type { TileDecision } from './tiles.js';

export interface OverlayOptions {
  /** The image the model was shown. */
  image: Buffer;
  /** Cells per side: 3 or 4 for a grid, 1 for a single tile. */
  cells: number;
  decisions: TileDecision[];
  /** The regions the model returned, when the method is boxes. */
  boxes?: Box[];
  /** Drawn in a strip above the image. */
  caption?: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const HEADER = 26;

/**
 * Renders the image with every tile outlined by what the model decided, the
 * probability it gave, and the regions it returned when it answered with boxes.
 */
export async function renderDecisionOverlay(options: OverlayOptions): Promise<Buffer> {
  const { image, cells, decisions, boxes, caption } = options;
  const meta = await sharp(image).metadata();
  const width = meta.width ?? 300;
  const height = meta.height ?? 300;
  const cellW = width / cells;
  const cellH = height / cells;

  const parts: string[] = [];
  for (const decision of decisions) {
    const x = decision.col * cellW;
    const y = decision.row * cellH;
    const stroke = decision.click ? '#00e676' : '#ff5252';
    const fill = decision.click ? 'rgba(0,230,118,0.25)' : 'rgba(255,82,82,0.12)';
    parts.push(
      '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + cellW.toFixed(1) +
        '" height="' + cellH.toFixed(1) + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="2"/>'
    );
    parts.push(
      '<text x="' + (x + 6).toFixed(1) + '" y="' + (y + 18).toFixed(1) +
        '" font-family="monospace" font-size="13" fill="#ffffff" stroke="#000000" stroke-width="0.6">' +
        decision.p.toFixed(2) + '</text>'
    );
    parts.push(
      '<text x="' + (x + 6).toFixed(1) + '" y="' + (y + 34).toFixed(1) +
        '" font-family="monospace" font-size="11" fill="#ffffff" stroke="#000000" stroke-width="0.6">' +
        escapeXml(decision.source) + (decision.click ? ' CLICK' : '') + '</text>'
    );
  }
  for (const box of boxes ?? []) {
    const left = Math.min(box.left, box.right) * width;
    const right = Math.max(box.left, box.right) * width;
    const top = Math.min(box.top, box.bottom) * height;
    const bottom = Math.max(box.top, box.bottom) * height;
    parts.push(
      '<rect x="' + left.toFixed(1) + '" y="' + top.toFixed(1) + '" width="' +
        Math.max(0, right - left).toFixed(1) + '" height="' + Math.max(0, bottom - top).toFixed(1) +
        '" fill="none" stroke="#40c4ff" stroke-width="3"/>'
    );
  }

  const header = caption ? HEADER : 0;
  const layers = [
    {
      input: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">' +
          parts.join('') + '</svg>'
      ),
      top: header,
      left: 0
    }
  ];
  if (caption) {
    layers.unshift({
      input: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + header + '">' +
          '<rect width="100%" height="100%" fill="#111111"/>' +
          '<text x="6" y="17" font-family="monospace" font-size="12" fill="#ffffff">' +
          escapeXml(caption.slice(0, 70)) + '</text></svg>'
      ),
      top: 0,
      left: 0
    });
  }

  const base = header > 0 ? sharp(image).extend({ top: header, background: '#111111' }) : sharp(image);
  return base.composite(layers).png().toBuffer();
}
