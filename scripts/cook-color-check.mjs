// Cook color check (Node + ImageMagick): compares reference image vs rendered still
// on a 4x4 HSV grid (saturation & brightness deltas) plus full-image mean RGB,
// matching references/target-and-bar.md without requiring Python/Pillow.
//
// Usage: node scripts/cook-color-check.mjs cook/refs/R01.png cook/stills/r01/S01.png ...

import { execFileSync } from 'node:child_process';

const MAGICK = '/opt/homebrew/bin/magick';

function rgbToSV(r, g, b) {
  const rf = r / 255, gf = g / 255, bf = b / 255;
  const mx = Math.max(rf, gf, bf), mn = Math.min(rf, gf, bf);
  const s = mx <= 1e-6 ? 0 : (mx - mn) / mx;
  return [s, mx];
}

function cells(path, gw, gh, grid = 4) {
  const px = new Uint8Array(
    execFileSync(MAGICK, [path, '-resize', `${gw}x${gh}!`, '-depth', '8', 'rgb:-'], { maxBuffer: 16 << 20 }),
  );
  const out = [];
  for (let gy = 0; gy < grid; gy++) {
    const y0 = Math.floor((gy * gh) / grid), y1 = Math.floor(((gy + 1) * gh) / grid);
    for (let gx = 0; gx < grid; gx++) {
      const x0 = Math.floor((gx * gw) / grid), x1 = Math.floor(((gx + 1) * gw) / grid);
      let sSum = 0, vSum = 0, n = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * gw + x) * 3;
          const [s, v] = rgbToSV(px[i], px[i + 1], px[i + 2]);
          sSum += s; vSum += v; n++;
        }
      }
      out.push([sSum / n, vSum / n]);
    }
  }
  return out;
}

const args = process.argv.slice(2);
if (args.length < 2 || args.length % 2 !== 0) {
  console.error('Usage: node scripts/cook-color-check.mjs <ref1> <ren1> [<ref2> <ren2> ...]');
  process.exit(1);
}

for (let k = 0; k < args.length; k += 2) {
  const ref = args[k], ren = args[k + 1];
  const [w0, h0] = execFileSync(MAGICK, ['identify', '-format', '%w %h', ref]).toString().trim().split(' ').map(Number);
  const gw = 256, gh = Math.max(32, Math.round((gw * h0) / w0));
  const cRef = cells(ref, gw, gh), cRen = cells(ren, gw, gh);
  const ds = cRen.map((c, i) => c[0] - cRef[i][0]);
  const dv = cRen.map((c, i) => c[1] - cRef[i][1]);
  const stat = (arr) => {
    const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
    let wi = 0;
    for (let i = 1; i < arr.length; i++) if (Math.abs(arr[i]) > Math.abs(arr[wi])) wi = i;
    return { mean, worst: arr[wi], gx: wi % 4, gy: Math.floor(wi / 4) };
  };
  const ss = stat(ds), sv = stat(dv);
  const fmt = (x) => (x >= 0 ? `+${x.toFixed(3)}` : x.toFixed(3));
  console.log(`${ref.split('/').pop()} vs ${ren.split('/').pop()}:`);
  console.log(`  saturation: mean delta ${fmt(ss.mean)}, worst cell (${ss.gx},${ss.gy}) ${fmt(ss.worst)}`);
  console.log(`  brightness: mean delta ${fmt(sv.mean)}, worst cell (${sv.gx},${sv.gy}) ${fmt(sv.worst)}`);
}
