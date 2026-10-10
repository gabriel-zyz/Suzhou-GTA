// Bakes the people's bodies (ISSUES P15): one continuous body for men and one for women, their
// shape taken from Microsoft's Rocketbox avatar library (MIT licence; the swimmer Sports_Male_01 and
// Sports_Female_01, all but bare), into public/data/body.bin. Only the shape is kept: the
// figures' own painted clothes, faces and hair go on it in the game (src/people/bodyMesh.ts).
//
//   node scripts/bake-body.mjs <Sports_Male_01.fbx> <Sports_Female_01.fbx>
//
// The FBX files are on GitHub (github.com/microsoft/Microsoft-Rocketbox, Assets/Avatars/
// Professions/<name>/Export/<name>.fbx, about 0.5 MB each); they aren't kept in the repo.
//
// For each body: welded by position, the woman's bun of hair pressed into the back of her skull
// (the figures wear their own hair), the 80 bones' weights folded into the figures' 15 joints
// (mocap.ts MOCAP_BONES), and cut down to two levels of detail with meshoptimizer. Stored as they
// are in the avatar (metres, standing in an A pose) with the joints where the avatar has them;
// bodyMesh.ts fits them to the figures' proportions when the game starts.
//
// File: "BODY", uint32 header length, JSON header, then the arrays the header points to.

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';
import { readBody } from './lib/fbxBody.mjs';
import { JOINTS, Packer, joints, simplify, weights } from './lib/rocketbox.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const OUT = resolve(ROOT, 'public/data/body.bin');
const [maleFile, femaleFile] = process.argv.slice(2);
if (!maleFile || !femaleFile) throw new Error('用法：node scripts/bake-body.mjs <Sports_Male_01.fbx> <Sports_Female_01.fbx>');

/** Presses the woman's bun of hair into the back of her skull. */
function pressBun(body, j) {
  const cy = (j.crown[1] + j.chin[1]) / 2, ry = (j.crown[1] - j.chin[1]) / 2;
  // The back of the skull: half an ellipse round its middle, 7.5 cm behind the eyes and 8.8 cm deep.
  const zc = j.eyes[2] - 0.075, rz = 0.088;
  let n = 0;
  for (let i = 0; i < body.pos.length / 3; i++) {
    const y = body.pos[i * 3 + 1], z = body.pos[i * 3 + 2];
    const t = (y - cy) / ry;
    if (Math.abs(t) >= 1 || y < j.lip[1]) continue;
    const back = zc - rz * Math.sqrt(1 - t * t);
    if (z < back) { body.pos[i * 3 + 2] = back; n++; }
  }
  return n;
}

await MeshoptSimplifier.ready;
const header = { joints: JOINTS, source: 'Microsoft Rocketbox Avatar Library, MIT License, Copyright (c) 2020 Microsoft', bodies: [] };
const packer = new Packer();
const put = (arr) => packer.put(arr);
/** Near the camera, and far. */
const LODS = { m: [3200, 900], f: [3400, 950] };
for (const [name, file] of [['m', maleFile], ['f', femaleFile]]) {
  const body = readBody(file);
  const j = joints(body);
  const pressed = name === 'f' ? pressBun(body, j) : 0;
  // The back of the head again, the bun pressed in.
  if (pressed) Object.assign(j, { back: joints(body).back });
  const w = weights(body);
  const lods = LODS[name].map((tris) => {
    const s = simplify(body, w, tris);
    return { verts: s.verts, tris: s.tris, pos: put(s.pos), nor: put(s.nor), bones: put(s.bi), weights: put(s.bw), index: put(s.idx) };
  });
  header.bodies.push({ name, joints: j, lods });
  console.log(`${name}: ${body.pos.length / 3} 个顶点、${body.index.length / 3} 个三角形${pressed ? `，压平发髻 ${pressed} 个顶点` : ''}；` + lods.map((l) => `${l.tris} 个三角形 / ${l.verts} 个顶点`).join('，'));
  console.log(`  胯 ${j.hips[1].toFixed(3)}、肩 ${j.upperL.map((v) => v.toFixed(3))}、头顶 ${j.crown[1].toFixed(3)}、下巴 ${j.chin[1].toFixed(3)}、后脑 ${j.back[2].toFixed(3)}`);
}
const out = packer.file('BODY', header);
writeFileSync(OUT, out);
console.log(`${OUT}：${(out.length / 1024).toFixed(0)} KB`);
