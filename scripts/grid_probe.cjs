// Experiment tooling: locate the challenge photo and tile grid inside a
// screenshot of a reCAPTCHA v2 image challenge, and optionally save a cropped
// and normalised copy for the method harness. Not product code.
//
//   node scripts/grid_probe.cjs <image> [--save <prefix>]
//
// --save writes <prefix>-crop.png (photo box, separators kept),
// <prefix>-<N>.png (normalised to 300 for 3x3, 450 for 4x4) and
// <prefix>.json (geometry and tile boxes).
//
// Detection: page chrome is a saturated blue band; the widget draws white
// borders around the photo and 4 px white separators between tiles. Borders are
// the first and last white runs on each axis; everything between them is a
// separator. Runs separated by a few pixels are merged, because a border can be
// split by a stray light row.
const sharp = require('sharp');
const fs = require('fs');

const file = process.argv[2];
const saveAt = process.argv.indexOf('--save');
const prefix = saveAt > -1 ? process.argv[saveAt + 1] : null;
if (!file) {
  console.error('usage: node scripts/grid_probe.cjs <image> [--save <prefix>]');
  process.exit(1);
}

const WHITE_MIN = 232;
const MERGE_GAP = 8;

(async () => {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;
  const C = info.channels;
  const px = (x, y) => {
    const i = (y * W + x) * C;
    return [data[i], data[i + 1], data[i + 2]];
  };
  const isWhite = ([r, g, b]) => Math.min(r, g, b) > WHITE_MIN;
  const isBlue = ([r, g, b]) => b > 170 && r < 130 && g < 180 && b - r > 60;

  const rowWhite = new Array(H).fill(0);
  const rowBlue = new Array(H).fill(0);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = px(x, y);
      if (isWhite(p)) rowWhite[y]++;
      if (isBlue(p)) rowBlue[y]++;
    }
  }
  const colWhite = new Array(W).fill(0);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) if (isWhite(px(x, y))) colWhite[x]++;
  }

  const runs = (arr, threshold) => {
    const out = [];
    let start = -1;
    for (let i = 0; i < arr.length; i++) {
      const hit = arr[i] >= threshold;
      if (hit && start === -1) start = i;
      if (!hit && start !== -1) {
        out.push([start, i - 1]);
        start = -1;
      }
    }
    if (start !== -1) out.push([start, arr.length - 1]);
    return out;
  };
  const merge = (list) => {
    const out = [];
    for (const run of list) {
      const last = out[out.length - 1];
      if (last && run[0] - last[1] <= MERGE_GAP) last[1] = run[1];
      else out.push([run[0], run[1]]);
    }
    return out;
  };

  const blueRows = runs(rowBlue, W * 0.5);
  const rows = merge(runs(rowWhite, W * 0.6));
  const cols = merge(runs(colWhite, H * 0.6));
  const chromeBottom = blueRows.length ? blueRows[0][1] : -1;
  const rowsIn = rows.filter(([a]) => a > chromeBottom);

  if (rowsIn.length < 2 || cols.length < 2) {
    console.error('could not find widget borders; rows', JSON.stringify(rowsIn), 'cols', JSON.stringify(cols));
    process.exit(2);
  }

  const topBorder = rowsIn[0];
  const bottomBorder = rowsIn[rowsIn.length - 1];
  const leftBorder = cols[0];
  const rightBorder = cols[cols.length - 1];
  const sepRows = rowsIn.slice(1, -1);
  const sepCols = cols.slice(1, -1);

  const box = {
    left: leftBorder[1] + 1,
    top: topBorder[1] + 1,
    right: rightBorder[0] - 1,
    bottom: bottomBorder[0] - 1
  };
  box.width = box.right - box.left + 1;
  box.height = box.bottom - box.top + 1;

  const nCols = sepCols.length + 1;
  const nRows = sepRows.length + 1;
  const xs = [box.left, ...sepCols.map(([a]) => a), box.right + 1];
  const ys = [box.top, ...sepRows.map(([a]) => a), box.bottom + 1];
  const tiles = [];
  for (let r = 0; r < nRows; r++) {
    for (let c = 0; c < nCols; c++) {
      tiles.push({
        row: r + 1,
        col: c + 1,
        x: xs[c],
        y: ys[r],
        w: xs[c + 1] - xs[c],
        h: ys[r + 1] - ys[r]
      });
    }
  }

  console.log('image', W + 'x' + H);
  console.log('chrome rows', JSON.stringify(blueRows));
  console.log('row borders/separators', JSON.stringify(rowsIn));
  console.log('col borders/separators', JSON.stringify(cols));
  console.log('photo box', JSON.stringify(box));
  console.log('grid', nCols + 'x' + nRows, nCols === nRows ? 'ok' : 'MISMATCH');
  console.log('tile pitch', tiles[0].w + 'x' + tiles[0].h, 'count', tiles.length);

  if (prefix) {
    const normal = nCols === 4 ? 450 : 300;
    await sharp(file)
      .extract({ left: box.left, top: box.top, width: box.width, height: box.height })
      .png()
      .toFile(prefix + '-crop.png');
    await sharp(file)
      .extract({ left: box.left, top: box.top, width: box.width, height: box.height })
      .resize(normal, normal, { fit: 'fill', kernel: 'lanczos3' })
      .png()
      .toFile(prefix + '-' + normal + '.png');
    const meta = {
      source: file,
      capturedAt: new Date().toISOString(),
      screenshot: { width: W, height: H },
      chromeRows: blueRows,
      photoBox: box,
      grid: nCols + 'x' + nRows,
      separators: { rows: sepRows, cols: sepCols },
      tiles,
      normalisedTo: normal,
      target: null,
      labels: null,
      note: 'target text and labels unknown; separators kept in the crop'
    };
    fs.writeFileSync(prefix + '.json', JSON.stringify(meta, null, 2) + '\n');
    console.log('saved', prefix + '-crop.png', prefix + '-' + normal + '.png', prefix + '.json');
  }
})();
