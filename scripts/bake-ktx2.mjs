// The avatars' compressed textures (KTX2, ISSUES F20, F23):
//   - the crowd's sheets, ETC1S: 72 avatars on two pages of 36 (4 across x 9 down, 864x288 an avatar = 3456x2592,
//     under Basis's 12M-pixel limit), public/data/avatars/sheet-<n>.ktx2 and sheet-<n>-mask.ktx2, listed in sheets.json
//     (bodyMesh.ts loadAvatars draws a BatchedMesh a page). One page of 600x200 cells was a quarter of the old
//     sheet's detail on everyone from 6 to 38 m (F23);
//   - the player's own m10.ktx2, m10-mask.ktx2, m10-ns.ktx2 (UASTC);
//   - every other avatar's HD textures, streamed in when someone is within a few metres (bodyMesh.ts requestAvatarHd):
//     avatars/hd/<id>.ktx2 (colour, ETC1S 3072x1024), <id>-ns.ktx2 (normal and specular, UASTC at half size: ETC1S
//     left 4-px blocks in the smooth skin normals) and <id>-mask.ktx2 (ETC1S). Transcoded in a worker and sent to the
//     card compressed, where the WebP ones were 12 MB each to decode and upload (a frame of 70-200 ms, ISSUES F23).
//     Some 1 MB an avatar, a quarter of an hour to encode.
//
//   node scripts/bake-ktx2.mjs [sheets|hd]     (both without an argument)

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { encodeKTX2 } from './lib/basisEncoder.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const DATA = join(ROOT, 'public/data');
const MAGICK = existsSync('/opt/homebrew/bin/magick') ? '/opt/homebrew/bin/magick' : 'magick';
const HERO = 'm10';
const COLS = 4;
const PER_SHEET = 36;
const CELL = [864, 288];
const MASK_CELL = [432, 144];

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

const only = process.argv[2] ?? 'all';
const jsonFile = join(DATA, 'avatars/sheets.json');
const pages = only === 'hd' ? JSON.parse(readFileSync(jsonFile, 'utf8')).pages : [];
for (let start = 0; only !== 'hd' && start < avatars.length; start += PER_SHEET) {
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

const hero = avatars.find((a) => a.id === HERO);
if (hero && only !== 'hd') {
  const [hw, hh] = size(join(DATA, hero.atlas));
  const [mw, mh] = size(join(DATA, hero.mask));
  await writeKtx2(`${HERO}.ktx2`, image(join(DATA, hero.atlas)), hw, hh, { srgb: true });
  await writeKtx2(`${HERO}-mask.ktx2`, image(join(DATA, hero.mask)), mw, mh, { srgb: false });
  if (hero.ns && existsSync(join(DATA, hero.ns))) {
    const [nw, nh] = size(join(DATA, hero.ns));
    await writeKtx2(`${HERO}-ns.ktx2`, image(join(DATA, hero.ns)), nw, nh, { srgb: false });
  }
}

const hdFile = (id, suffix) => join(DATA, 'avatars/hd', `${id}${suffix}.ktx2`);
if (only !== 'sheets') {
  for (const a of avatars) {
    if (a.id === HERO || !a.ns) continue;
    const [w, h] = size(join(DATA, a.atlas));
    const [mw, mh] = size(join(DATA, a.mask));
    await writeKtx2(`hd/${a.id}.ktx2`, image(join(DATA, a.atlas)), w, h, { srgb: true, etc1s: true });
    const half = new Uint8Array(execFileSync(MAGICK, [join(DATA, a.ns), '-resize', `${w / 2}x${h / 2}!`, '-flip', '-depth', '8', 'rgba:-'], { maxBuffer: 1 << 28 }));
    await writeKtx2(`hd/${a.id}-ns.ktx2`, half, w / 2, h / 2, { srgb: false });
    await writeKtx2(`hd/${a.id}-mask.ktx2`, image(join(DATA, a.mask)), mw, mh, { srgb: false, etc1s: true });
  }
}
// (hdKtx2: every avatar but the player's has its HD textures as KTX2, so the game streams those.)
const hdKtx2 = avatars.every((a) => a.id === HERO || ['', '-ns', '-mask'].every((sfx) => existsSync(hdFile(a.id, sfx))));
writeFileSync(jsonFile, JSON.stringify({ cols: COLS, perSheet: PER_SHEET, hdKtx2, pages }, null, 2));
console.log(`Wrote avatars/sheets.json (${pages.length} pages, ${avatars.length} avatars, HD KTX2 ${hdKtx2 ? 'yes' : 'no'})`);
