// What the Rocketbox bakes share (scripts/bake-body.mjs, scripts/bake-avatars.mjs): the figures'
// 15 joints and which of an avatar's 80 bones each takes the weight of, where the avatar has those
// joints, each vertex's weights on them, cutting a mesh down with meshoptimizer, and packing the
// arrays of a baked file.

import { MeshoptSimplifier } from 'meshoptimizer';

/** The figures' joints, in mocap.ts order. */
export const JOINTS = ['hips', 'chest', 'head', 'upperL', 'foreL', 'handL', 'upperR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
export const J = Object.fromEntries(JOINTS.map((j, i) => [j, i]));

/** Which of the figures' joints each Rocketbox bone's weight goes to (shared out where a bone sits between two). */
export function fold(bone) {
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
export function joints(body) {
  const at = (n) => body.bones.find((b) => b.name === 'Bip01_' + n).at;
  const mid = (a, b) => a.map((v, i) => (v + b[i]) / 2);
  const out = {
    hips: at('Pelvis'), chest: at('Pelvis'), head: at('Head'),
    upperL: at('L_UpperArm'), foreL: at('L_Forearm'), handL: at('L_Hand'), fingersL: at('L_Finger2'),
    upperR: at('R_UpperArm'), foreR: at('R_Forearm'), handR: at('R_Hand'), fingersR: at('R_Finger2'),
    thighL: at('L_Thigh'), shinL: at('L_Calf'), footL: at('L_Foot'), toeL: at('L_Toe0'),
    thighR: at('R_Thigh'), shinR: at('R_Calf'), footR: at('R_Foot'), toeR: at('R_Toe0'),
    neck: at('Neck'), eyes: mid(at('LEye'), at('REye')), eyeL: at('LEye'), eyeR: at('REye'), nose: at('MNose'), lip: at('MUpperLip'),
    spine: at('Spine1'),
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

/** Each vertex's four heaviest of the figures' joints (indices, weights summing to 1). */
export function weights(body) {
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
export function simplify(body, w, tris) {
  const n = body.pos.length / 3;
  // Keep the shape and the normals, and keep vertices with their joints (a seam between two joints moves together).
  // With texture coordinates (an avatar's own textures), those too: the picture mustn't slide over the surface.
  const uv = body.uv ?? null, stride = uv ? 5 : 3;
  const attr = new Float32Array(n * stride);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) attr[i * stride + k] = body.nor[i * 3 + k];
    if (uv) { attr[i * stride + 3] = uv[i * 2]; attr[i * stride + 4] = uv[i * 2 + 1]; }
  }
  const [index] = tris >= body.index.length / 3
    ? [body.index]
    : MeshoptSimplifier.simplifyWithAttributes(body.index, body.pos, 3, attr, stride, uv ? [0.25, 0.25, 0.25, 1, 1] : [0.25, 0.25, 0.25], null, tris * 3, 0.05, []);
  const remap = new Int32Array(n).fill(-1);
  const order = [];
  for (const v of index) if (remap[v] < 0) { remap[v] = order.length; order.push(v); }
  const m = order.length;
  const pos = new Float32Array(m * 3), nor = new Int8Array(m * 4), bi = new Uint8Array(m * 4), bw = new Uint8Array(m * 4);
  const tex = uv ? new Uint16Array(m * 2) : null;
  const flex = body.flex ? new Uint8Array(m) : null;
  order.forEach((v, i) => {
    pos.set(body.pos.subarray(v * 3, v * 3 + 3), i * 3);
    if (flex) flex[i] = body.flex[v];
    if (tex) for (let k = 0; k < 2; k++) tex[i * 2 + k] = Math.round(Math.min(1, Math.max(0, uv[v * 2 + k])) * 65535);
    for (let k = 0; k < 3; k++) nor[i * 4 + k] = Math.round(body.nor[v * 3 + k] * 127);
    nor[i * 4 + 3] = body.faceTag ? body.faceTag[v] : 0;
    bi.set(w.idx.subarray(v * 4, v * 4 + 4), i * 4);
    bw.set(w.wt.subarray(v * 4, v * 4 + 4), i * 4);
  });
  const idx = new Uint16Array(index.length);
  index.forEach((v, i) => (idx[i] = remap[v]));
  return { verts: m, tris: index.length / 3, pos, nor, bi, bw, idx, uv: tex, flex };
}

/** Packs typed arrays one after another, each on a 4-byte boundary, and writes the file: a 4-letter tag, the header's length, the header (JSON), then the arrays. */
export class Packer {
  chunks = [];
  offset = 0;
  /** Adds an array; returns where it starts, counted from the end of the header. */
  put(arr) {
    const pad = (4 - (this.offset % 4)) % 4;
    if (pad) { this.chunks.push(new Uint8Array(pad)); this.offset += pad; }
    const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    this.chunks.push(bytes);
    const at = this.offset;
    this.offset += bytes.byteLength;
    return at;
  }
  /** The whole file, with `tag` and `header`. */
  file(tag, header) {
    const json = new TextEncoder().encode(JSON.stringify(header));
    const head = new Uint8Array(8);
    head.set([...tag].map((c) => c.charCodeAt(0)));
    new DataView(head.buffer).setUint32(4, json.length, true);
    // The arrays' offsets count from the end of the header, padded to 4 bytes.
    const pad = (4 - ((8 + json.length) % 4)) % 4;
    return Buffer.concat([head, json, new Uint8Array(pad), ...this.chunks]);
  }
}
