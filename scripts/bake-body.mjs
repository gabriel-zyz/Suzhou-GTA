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

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const OUT = resolve(ROOT, 'public/data/body.bin');
const [maleFile, femaleFile] = process.argv.slice(2);
if (!maleFile || !femaleFile) throw new Error('用法：node scripts/bake-body.mjs <Sports_Male_01.fbx> <Sports_Female_01.fbx>');

/** The figures' joints, in mocap.ts order. */
const JOINTS = ['hips', 'chest', 'head', 'upperL', 'foreL', 'handL', 'upperR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
const J = Object.fromEntries(JOINTS.map((j, i) => [j, i]));

/** Which of the figures' joints each Rocketbox bone's weight goes to (shared out where a bone sits between two). */
function fold(bone) {
  const n = bone.replace('Bip01_', '');
  const side = n.startsWith('L_') ? 'L' : n.startsWith('R_') ? 'R' : '';
  const part = side ? n.slice(2) : n;
  if (n === 'Pelvis' || bone === 'Bip01') return [[J.hips, 1]];
  // The small of the back bends with both.
  if (n === 'Spine') return [[J.hips, 0.5], [J.chest, 0.5]];
  if (n === 'Spine1' || n === 'Spine2') return [[J.chest, 1]];
  if (n === 'Neck') return [[J.chest, 0.5], [J.head, 0.5]];
  if (side) {
    if (part === 'Clavicle') return [[J.chest, 1]];
    if (part === 'UpperArm') return [[J['upper' + side], 1]];
    if (part === 'Forearm') return [[J['fore' + side], 1]];
    if (part === 'Hand' || part.startsWith('Finger')) return [[J['hand' + side], 1]];
    if (part === 'Thigh') return [[J['thigh' + side], 1]];
    if (part === 'Calf') return [[J['shin' + side], 1]];
    if (part === 'Foot' || part === 'Toe0') return [[J['foot' + side], 1]];
  }
  // The head and the face's own bones (jaw, lips, brows, eyes).
  return [[J.head, 1]];
}

/** Where the avatar has each of the figures' joints (m), and a few landmarks of the head. */
function joints(body) {
  const at = (n) => body.bones.find((b) => b.name === 'Bip01_' + n).at;
  const mid = (a, b) => a.map((v, i) => (v + b[i]) / 2);
  const out = {
    hips: at('Pelvis'), chest: at('Pelvis'), head: at('Head'),
    upperL: at('L_UpperArm'), foreL: at('L_Forearm'), handL: at('L_Hand'), fingersL: at('L_Finger2'),
    upperR: at('R_UpperArm'), foreR: at('R_Forearm'), handR: at('R_Hand'), fingersR: at('R_Finger2'),
    thighL: at('L_Thigh'), shinL: at('L_Calf'), footL: at('L_Foot'), toeL: at('L_Toe0'),
    thighR: at('R_Thigh'), shinR: at('R_Calf'), footR: at('R_Foot'), toeR: at('R_Toe0'),
    neck: at('Neck'), eyes: mid(at('LEye'), at('REye')), eyeL: at('LEye'), nose: at('MNose'), lip: at('MUpperLip'),
  };
  // The skull: its crown, the chin below the lips, the back of the head, the front of the forehead,
  // and its sides above the ears.
  let crown = 0, back = 9, chin = 9, front = -9, side = 0;
  const ey = out.eyes[1];
  for (let i = 0; i < body.pos.length / 3; i++) {
    const x = body.pos[i * 3], y = body.pos[i * 3 + 1], z = body.pos[i * 3 + 2];
    crown = Math.max(crown, y);
    if (Math.abs(x) < 0.015 && z > out.lip[2] - 0.03 && y < out.lip[1] && y > out.lip[1] - 0.09) chin = Math.min(chin, y);
    if (Math.abs(x) < 0.03 && Math.abs(y - ey) < 0.02) back = Math.min(back, z);
    if (Math.abs(x) < 0.03 && y > ey + 0.03 && y < ey + 0.06) front = Math.max(front, z);
    if (y > ey + 0.04 && y < ey + 0.07) side = Math.max(side, Math.abs(x));
  }
  out.crown = [0, crown, 0];
  out.chin = [0, chin, 0];
  out.back = [0, ey, back];
  out.front = [0, ey + 0.045, front];
  out.side = [side, ey + 0.055, 0];
  return out;
}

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

/** Each vertex's four heaviest of the figures' joints (indices, weights summing to 1). */
function weights(body) {
  const n = body.pos.length / 3;
  const idx = new Uint8Array(n * 4), wt = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const acc = new Float32Array(JOINTS.length);
    const s = body.skin[i];
    s.b.forEach((name, k) => { if (s.w[k] > 0) for (const [j, f] of fold(name)) acc[j] += s.w[k] * f; });
    const top = [...acc.keys()].sort((a, b) => acc[b] - acc[a]).slice(0, 4);
    const sum = top.reduce((t, j) => t + acc[j], 0) || 1;
    // Rounded to bytes, the rounding put on the heaviest.
    const q = top.map((j) => Math.round((acc[j] / sum) * 255));
    q[0] += 255 - q.reduce((a, b) => a + b, 0);
    top.forEach((j, k) => { idx[i * 4 + k] = j; wt[i * 4 + k] = q[k]; });
  }
  return { idx, wt };
}

/** The mesh cut down to about `tris` triangles, its vertices compacted. */
function simplify(body, w, tris) {
  const n = body.pos.length / 3;
  // Keep the shape and the normals, and keep vertices with their joints (a seam between two joints moves together).
  const attr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) attr[i * 3 + k] = body.nor[i * 3 + k];
  const [index] = MeshoptSimplifier.simplifyWithAttributes(body.index, body.pos, 3, attr, 3, [0.25, 0.25, 0.25], null, tris * 3, 0.05, []);
  const remap = new Int32Array(n).fill(-1);
  const order = [];
  for (const v of index) if (remap[v] < 0) { remap[v] = order.length; order.push(v); }
  const m = order.length;
  const pos = new Float32Array(m * 3), nor = new Int8Array(m * 4), bi = new Uint8Array(m * 4), bw = new Uint8Array(m * 4);
  order.forEach((v, i) => {
    pos.set(body.pos.subarray(v * 3, v * 3 + 3), i * 3);
    for (let k = 0; k < 3; k++) nor[i * 4 + k] = Math.round(body.nor[v * 3 + k] * 127);
    bi.set(w.idx.subarray(v * 4, v * 4 + 4), i * 4);
    bw.set(w.wt.subarray(v * 4, v * 4 + 4), i * 4);
  });
  const idx = new Uint16Array(index.length);
  index.forEach((v, i) => (idx[i] = remap[v]));
  return { verts: m, tris: index.length / 3, pos, nor, bi, bw, idx };
}

await MeshoptSimplifier.ready;
const header = { joints: JOINTS, source: 'Microsoft Rocketbox Avatar Library, MIT License, Copyright (c) 2020 Microsoft', bodies: [] };
const chunks = [];
let offset = 0;
const put = (arr) => {
  // Each array starts on a 4-byte boundary.
  const pad = (4 - (offset % 4)) % 4;
  if (pad) { chunks.push(new Uint8Array(pad)); offset += pad; }
  const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  chunks.push(bytes);
  const at = offset;
  offset += bytes.byteLength;
  return at;
};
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
const json = new TextEncoder().encode(JSON.stringify(header));
const head = new Uint8Array(8);
head.set([66, 79, 68, 89]);
new DataView(head.buffer).setUint32(4, json.length, true);
// The arrays' offsets count from the end of the header, padded to 4 bytes.
const pad = (4 - ((8 + json.length) % 4)) % 4;
const out = Buffer.concat([head, json, new Uint8Array(pad), ...chunks]);
writeFileSync(OUT, out);
console.log(`${OUT}：${(out.length / 1024).toFixed(0)} KB`);
