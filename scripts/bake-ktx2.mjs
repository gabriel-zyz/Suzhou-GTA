// Multi-page compressed KTX2 avatar sheets + hero UASTC textures:
//   - Splits 72 avatars into compact ETC1S pages of up to 36 avatars (2 cols x 18 rows x 1152x384 = 2304x6912)
//     so every sheet stays safely under Basis's 12M-pixel limit and WebGL's 16384 texture limit.
//   - Writes public/data/avatars/sheets.json, sheet0.ktx2, sheet0-mask.ktx2, sheet1.ktx2, sheet1-mask.ktx2,
//     plus hero m10.ktx2, m10-mask.ktx2, m10-ns.ktx2 (UASTC).
//
//   node scripts/bake-ktx2.mjs

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { encodeKTX2 } from './lib/basisEncoder.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const DATA = join(ROOT, 'public/data');
const MAGICK = existsSync('/opt/homebrew/bin/magick') ? '/opt/homebrew/bin/magick' : 'magick';
const HERO = 'm10';
const COLS = 4;
const PER_SHEET = 72; // Single compact ETC1S sheet for all 72 avatars (4 cols x 18 rows x 600x200 = 2400x3600 = 8.64M px < 12M Basis limit -> exact baseline 2 BatchedMeshes!)
const CELL = [600, 200];
const MASK_CELL = [300, 100];

const bin = readFileSync(join(DATA, 'avatars.bin'));
const header = JSON.parse(bin.subarray(8, 8 + bin.readUInt32LE(4)).toString());
const avatars = header.avatars;

function buildSheet(files, cell) {
  const [w, h] = cell;
  const rows = Math.ceil(files.length / COLS);
  const args = ['-size', `${w * COLS}x${h * rows}`, 'xc:black'];
  files.forEach((f, i) => {
    args.push('(', f, '-resize', `${w}x${h}!`, ')', '-geometry', `+${(i % COLS) * w}+${Math.floor(i / COLS) * h}`, '-composite');
  });
  args.push('-flip', '-depth', '8', 'rgba:-');
  return { rgba: new Uint8Array(execFileSync(MAGICK, args, { maxBuffer: 1 << 28 })), w: w * COLS, h: h * rows };
}

function image(file) {
  return new Uint8Array(execFileSync(MAGICK, [file, '-flip', '-depth', '8', 'rgba:-'], { maxBuffer: 1 << 28 }));
}

const size = (file) => execFileSync(MAGICK, ['identify', '-format', '%w %h', file]).toString().trim().split(' ').map(Number);

async function writeKtx2(name, rgba, w, h, opts) {
  const t0 = performance.now();
  const out = await encodeKTX2(rgba, w, h, opts);
  writeFileSync(join(DATA, 'avatars', name), out);
  console.log(`${name}: ${w}x${h} -> ${(out.length / 1024).toFixed(0)} KB (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
}

const pages = [];
for (let start = 0; start < avatars.length; start += PER_SHEET) {
  const pageIdx = pages.length;
  const slice = avatars.slice(start, start + PER_SHEET);
  const atlases = slice.map((a) => join(DATA, a.atlas));
  const masks = slice.map((a) => join(DATA, a.mask));
  const sCol = buildSheet(atlases, CELL);
  const sMask = buildSheet(masks, MASK_CELL);
  const atlasName = `sheet-${pageIdx}.ktx2`;
  const maskName = `sheet-${pageIdx}-mask.ktx2`;
  await writeKtx2(atlasName, sCol.rgba, sCol.w, sCol.h, { srgb: true, etc1s: true });
  await writeKtx2(maskName, sMask.rgba, sMask.w, sMask.h, { srgb: false, etc1s: true });
  pages.push({ ids: slice.map((a) => a.id), atlas: `avatars/${atlasName}`, mask: `avatars/${maskName}`, cols: COLS });
}

writeFileSync(join(DATA, 'avatars/sheets.json'), JSON.stringify({ cols: COLS, perSheet: PER_SHEET, pages }, null, 2));
console.log(`Wrote avatars/sheets.json (${pages.length} pages, ${avatars.length} avatars)`);

const hero = avatars.find((a) => a.id === HERO);
if (hero) {
  const [hw, hh] = size(join(DATA, hero.atlas));
  const [mw, mh] = size(join(DATA, hero.mask));
  await writeKtx2(`${HERO}.ktx2`, image(join(DATA, hero.atlas)), hw, hh, { srgb: true });
  await writeKtx2(`${HERO}-mask.ktx2`, image(join(DATA, hero.mask)), mw, mh, { srgb: false });
  if (hero.ns && existsSync(join(DATA, hero.ns))) {
    const [nw, nh] = size(join(DATA, hero.ns));
    await writeKtx2(`${HERO}-ns.ktx2`, image(join(DATA, hero.ns)), nw, nh, { srgb: false });
  }
}
