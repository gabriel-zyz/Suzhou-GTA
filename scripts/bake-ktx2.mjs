// The avatars' textures as compressed KTX2 (ISSUES F20, after Taipei Rush): the whole crowd's sheet
// (bodyMesh.ts makeSheet laid out here instead: two across, 1152×384 a cell, bottom row first as WebGL
// has it) and its mask as ETC1S (half a byte a pixel on the card, small files), and the player's own
// sharper texture as UASTC (a byte a pixel). The game loads these when it can (KTX2Loader) and falls
// back to the WebP/PNG files otherwise.
//
//   node scripts/bake-ktx2.mjs
//     reads public/data/avatars.bin (the order of the avatars) and public/data/avatars/*.webp|png
//     -> public/data/avatars/sheet.ktx2, sheet-mask.ktx2, <hero>.ktx2, <hero>-mask.ktx2
//   Needs ImageMagick (magick) and the Basis encoder in data/cache/basis (scripts/lib/basisEncoder.mjs).

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { encodeKTX2 } from './lib/basisEncoder.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const DATA = join(ROOT, 'public/data');
const HERO = 'm10';
// A cell three squares of 384 (the atlases are 512: the encoder fails past about 12 million pixels, and the
// crowd is never close enough to tell); the hero keeps its own 1024 texture.
const COLS = 2, CELL = [1152, 384], MASK_CELL = [576, 192];

const bin = readFileSync(join(DATA, 'avatars.bin'));
const header = JSON.parse(bin.subarray(8, 8 + bin.readUInt32LE(4)).toString());
const avatars = header.avatars;
const rows = Math.ceil(avatars.length / COLS);

/** Raw RGBA (bottom row first) of the images laid out on a black sheet, each scaled to `cell`. */
function sheet(files, cell) {
  const [w, h] = cell;
  const args = ['-size', `${w * COLS}x${h * rows}`, 'xc:black'];
  files.forEach((f, i) => {
    args.push('(', f, '-resize', `${w}x${h}!`, ')', '-geometry', `+${(i % COLS) * w}+${Math.floor(i / COLS) * h}`, '-composite');
  });
  args.push('-flip', '-depth', '8', 'rgba:-');
  return new Uint8Array(execFileSync('magick', args, { maxBuffer: 1 << 28 }));
}

/** Raw RGBA (bottom row first) of one image. */
function image(file) {
  return new Uint8Array(execFileSync('magick', [file, '-flip', '-depth', '8', 'rgba:-'], { maxBuffer: 1 << 28 }));
}

const size = (file) => execFileSync('magick', ['identify', '-format', '%w %h', file]).toString().split(' ').map(Number);

async function write(name, rgba, w, h, opts) {
  const t0 = performance.now();
  const out = await encodeKTX2(rgba, w, h, opts);
  writeFileSync(join(DATA, 'avatars', name), out);
  console.log(`${name}：${w}×${h} → ${(out.length / 1024).toFixed(0)} KB，${((performance.now() - t0) / 1000).toFixed(1)} s`);
}

const atlases = avatars.map((a) => join(DATA, a.atlas)), masks = avatars.map((a) => join(DATA, a.mask));
await write('sheet.ktx2', sheet(atlases, CELL), CELL[0] * COLS, CELL[1] * rows, { srgb: true, etc1s: true });
await write('sheet-mask.ktx2', sheet(masks, MASK_CELL), MASK_CELL[0] * COLS, MASK_CELL[1] * rows, { srgb: false, etc1s: true });
const hero = avatars.find((a) => a.id === HERO);
const [hw, hh] = size(join(DATA, hero.atlas)), [mw, mh] = size(join(DATA, hero.mask));
await write(`${HERO}.ktx2`, image(join(DATA, hero.atlas)), hw, hh, { srgb: true });
await write(`${HERO}-mask.ktx2`, image(join(DATA, hero.mask)), mw, mh, { srgb: false });
