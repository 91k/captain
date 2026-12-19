import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import type { Box } from '../../../../core/model/decisions.js';
import { analyseShapes } from './analyze.js';
import { parseLoad, parseVerify } from './page.js';

// A GeeTest-like puzzle: a textured background, the piece cut from it at the
// real hole, the real hole darkened, and a decoy on the same row with the
// piece's shape turned 90 degrees, as GeeTest draws its decoys.
async function puzzle(holeX: number, decoyX: number, top: number) {
  const W = 300, H = 200, S = 80;
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const base = new Uint8Array(W * H * 3);
  // Blobs of colour, so the texture has edges the matcher can lock on.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = 128 + 60 * Math.sin(x / 7 + Math.sin(y / 11) * 3) * Math.cos(y / 9 + x / 23);
    for (let c = 0; c < 3; c++) base[(y * W + x) * 3 + c] = Math.max(0, Math.min(255, v + (rnd() - 0.5) * 20));
  }
  const inPiece = (x: number, y: number) => Math.abs(x - 40) <= 30 && Math.abs(y - 40) <= 18;
  const inDecoy = (x: number, y: number) => inPiece(y, x);
  const rgba = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4, j = ((top + y) * W + holeX + x) * 3;
    rgba[i] = base[j]; rgba[i + 1] = base[j + 1]; rgba[i + 2] = base[j + 2];
    rgba[i + 3] = inPiece(x, y) ? 255 : 0;
  }
  const bg = Uint8Array.from(base);
  for (const [ox, inside] of [[holeX, inPiece], [decoyX, inDecoy]] as const) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    if (!inside(x, y)) continue;
    const j = ((top + y) * W + ox + x) * 3;
    for (let c = 0; c < 3; c++) bg[j + c] = Math.round(bg[j + c] * 0.4);
  }
  const png = await sharp(Buffer.from(bg), { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
  const box = (x: number): Box => ({ left: (x + 12) / W, right: (x + 68) / W, top: (top + 12) / H, bottom: (top + 68) / H, found: 1, confidence: 1 });
  return { png, rgba, boxes: [box(decoyX), box(holeX)], W, S };
}

test('a known piece finds its hole by its outline, past a turned decoy on the same row', async () => {
  const { png, rgba, boxes, S } = await puzzle(170, 90, 60);
  const a = await analyseShapes(png, boxes, { dpr: 1, verify: false, piece: { x: 0, y: 60, width: S, height: S, rgba } });
  assert.ok(a.slide, a.reason ?? 'no slide');
  assert.ok(Math.abs(a.slide.dxCssPx - 170) <= 1, 'dx ' + a.slide.dxCssPx);
  assert.equal(a.decidedBy, 'agreement');
});

test('the outline scan decides alone when the model missed the hole', async () => {
  const { png, rgba, boxes, S } = await puzzle(170, 90, 60);
  const a = await analyseShapes(png, [boxes[0]], { dpr: 1, verify: false, piece: { x: 0, y: 60, width: S, height: S, rgba } });
  assert.ok(a.slide && Math.abs(a.slide.dxCssPx - 170) <= 1, 'dx ' + a.slide?.dxCssPx);
  assert.equal(a.decidedBy, 'contour');
});

test('parseLoad reads a JSONP /load body and rejects garbage', () => {
  const body = 'geetest_1({"status":"success","data":{"lot_number":"ab","captcha_type":"slide","slice":"s.png","bg":"b.png","ypos":105}})';
  assert.deepEqual(parseLoad(body), { captchaType: 'slide', bg: 'b.png', slice: 's.png', ypos: 105, lotNumber: 'ab' });
  assert.equal(parseLoad('nope'), null);
  assert.equal(parseLoad('cb({"data":{}})'), null);
});

test('parseVerify reads the verdict and the seccode', () => {
  const ok = 'cb({"status":"success","data":{"result":"success","seccode":{"lot_number":"a","pass_token":"p"}}})';
  assert.deepEqual(parseVerify(ok), { result: 'success', seccode: { lot_number: 'a', pass_token: 'p' } });
  assert.deepEqual(parseVerify('cb({"data":{"result":"fail"}})'), { result: 'fail', seccode: null });
  assert.equal(parseVerify('cb({"data":{}})'), null);
});
