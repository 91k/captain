// Experiment tooling: locate the puzzle image and the slider inside a screenshot
// of a GeeTest v4 slide challenge. Not product code.
//
//   node scripts/slide_probe.cjs <image> [--save <prefix>]
//
// The widget UI is near-black; the puzzle image is the one large bright block.
// The slider button is the only saturated blue blob. Writes <prefix>-crop.png
// and <prefix>.json with the geometry in screenshot pixels.
const sharp = require('sharp');
const fs = require('fs');

const file = process.argv[2];
const saveAt = process.argv.indexOf('--save');
const prefix = saveAt > -1 ? process.argv[saveAt + 1] : null;
if (!file) {
  console.error('usage: node scripts/slide_probe.cjs <image> [--save <prefix>]');
  process.exit(1);
}

const BRIGHT = 110;

(async () => {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;
  const C = info.channels;
  const px = (x, y) => {
    const i = (y * W + x) * C;
    return [data[i], data[i + 1], data[i + 2]];
  };
  const bright = ([r, g, b]) => Math.max(r, g, b) > BRIGHT;
  const blue = ([r, g, b]) => b > 180 && r < 150 && g < 200 && b - r > 50;

  const rowFrac = new Array(H).fill(0);
  for (let y = 0; y < H; y++) {
    let n = 0;
    for (let x = 0; x < W; x++) if (bright(px(x, y))) n++;
    rowFrac[y] = n / W;
  }

  const longest = (flags) => {
    let best = [0, -1];
    let start = -1;
    for (let i = 0; i <= flags.length; i++) {
      const on = i < flags.length && flags[i];
      if (on && start === -1) start = i;
      if (!on && start !== -1) {
        if (i - 1 - start > best[1] - best[0]) best = [start, i - 1];
        start = -1;
      }
    }
    return best;
  };

  const rowRun = longest(rowFrac.map((f) => f > 0.6));
  if (rowRun[1] < 0) {
    console.error('no bright block found');
    process.exit(2);
  }

  const colFrac = new Array(W).fill(0);
  for (let x = 0; x < W; x++) {
    let n = 0;
    for (let y = rowRun[0]; y <= rowRun[1]; y++) if (bright(px(x, y))) n++;
    colFrac[x] = n / (rowRun[1] - rowRun[0] + 1);
  }
  const colRun = longest(colFrac.map((f) => f > 0.6));

  const box = { left: colRun[0], top: rowRun[0], right: colRun[1], bottom: rowRun[1] };
  box.width = box.right - box.left + 1;
  box.height = box.bottom - box.top + 1;

  // Slider button: saturated blue blob below the image.
  let bx0 = W, by0 = H, bx1 = -1, by1 = -1;
  for (let y = box.bottom + 1; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (blue(px(x, y))) {
        if (x < bx0) bx0 = x;
        if (x > bx1) bx1 = x;
        if (y < by0) by0 = y;
        if (y > by1) by1 = y;
      }
    }
  }
  const button = bx1 >= 0 ? { left: bx0, top: by0, right: bx1, bottom: by1 } : null;

  console.log('screenshot', W + 'x' + H);
  console.log('puzzle image box', JSON.stringify(box));
  console.log('slider button box', JSON.stringify(button));
  if (button) {
    console.log('button centre', Math.round((button.left + button.right) / 2), Math.round((button.top + button.bottom) / 2));
  }

  if (prefix) {
    await sharp(file)
      .extract({ left: box.left, top: box.top, width: box.width, height: box.height })
      .png()
      .toFile(prefix + '-crop.png');
    fs.writeFileSync(
      prefix + '.json',
      JSON.stringify(
        {
          source: file,
          capturedAt: new Date().toISOString(),
          screenshot: { width: W, height: H },
          imageBox: box,
          sliderButton: button,
          note: 'geometry in screenshot pixels; no labels'
        },
        null,
        2
      ) + '\n'
    );
    console.log('saved', prefix + '-crop.png', prefix + '.json');
  }
})();
