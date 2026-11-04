// Bakes the people as Microsoft Rocketbox avatars with their own textures (MIT licence; ISSUES P19),
// as Taipei Rush draws its crowds: public/data/avatars.bin and a texture for each in
// public/data/avatars/. src/people/avatars.ts fits them to the figures and figures.ts draws them,
// skinned to the 15 joints the clips move.
//
//   node scripts/bake-avatars.mjs <folder>
//
// <folder> has a folder per avatar named as in the library (Male_Adult_10, Business_Female_03…),
// each with the avatar's FBX (Export/<name>.fbx in the library) and its three colour textures
// (Textures/*_body_color.tga, *_head_color.tga, *_opacity_color.tga). They're on GitHub
// (github.com/microsoft/Microsoft-Rocketbox, Assets/Avatars/Adults|Professions/<name>/), quicker
// through cdn.jsdelivr.net/gh/microsoft/Microsoft-Rocketbox@master/…; some 29 MB each, not kept.
//
// For each avatar: the body (clothes, hands, shoes) from one avatar and, if given, the head (face,
// neck, hair) from another, set on its neck (the library has few East Asian faces, so those go on
// other bodies); the 80 bones' weights folded into the figures' 15 joints; cut down to two levels
// of detail; the three textures shrunk to 512 px and laid side by side (body, head, hair) in one
// WebP, the texture coordinates moved to match. A mask the same shape says which parts are the top,
// the bottom, the shoes, the hair and bare skin, so each kind of person can be dressed in their own
// colours over the photographed folds (avatars.ts).
//
// File: "AVTR", uint32 header length, JSON header, then the arrays the header points to.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';
import { readAvatar } from './lib/fbxBody.mjs';
import { JOINTS, Packer, joints, simplify, weights } from './lib/rocketbox.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const OUT = resolve(ROOT, 'public/data/avatars.bin');
const TEX = resolve(ROOT, 'public/data/avatars');
const dir = process.argv[2];
if (!dir) throw new Error('用法：node scripts/bake-avatars.mjs <放头像的文件夹>');

/** Each texture's size in the baked one (px; the three go side by side): 512, or the avatar's own `size` (the hero's, seen close all game). */
let SIZE = 512;
/** Triangles near the camera and far. */
const LODS = [4800, 1400];

/**
 * The avatars: an id for the game, the body's avatar, and the head's if it's another's. Chosen for
 * clothes that dress the town's kinds of people (characters.ts) and East Asian faces. `bare`: where
 * the clothes leave skin showing (short sleeves, shorts, a skirt, an open neck); only there is
 * skin-coloured texture taken for skin, so a pink jacket isn't.
 */
const AVATARS = [
  // Men: three East Asian heads (the hero's own, a young man's, an office worker's) on eleven sets of clothes.
  // The hero's head on the short-sleeved body (a black tee, the print drawn over it in the game) and
  // trousers, as in the user's photo (ISSUES P56).
  { id: 'm10', body: 'Male_Adult_09', head: 'Male_Adult_10', size: 1024, bare: ['fore', 'neck'] },
  { id: 'm09', body: 'Male_Adult_09', bare: ['fore', 'neck'] },
  { id: 'mbiz', body: 'Business_Male_02' },
  { id: 'mshirt', body: 'Business_Male_06', head: 'Business_Male_02' },
  { id: 'mshorts', body: 'Male_Adult_01', head: 'Male_Adult_10', bare: ['fore', 'shin', 'neck'] },
  { id: 'mold', body: 'Male_Adult_03', head: 'Business_Male_02' },
  { id: 'mwork', body: 'Construction_Male_02', head: 'Male_Adult_10' },
  { id: 'mguard', body: 'Security_Male_01', head: 'Business_Male_02' },
  { id: 'msport', body: 'Sports_Male_04', head: 'Male_Adult_10', bare: ['upper', 'fore', 'thigh', 'shin', 'neck'] },
  { id: 'mrider', body: 'Delivery_Male_01', head: 'Male_Adult_09' },
  { id: 'mhood', body: 'Male_Adult_17', head: 'Business_Male_02' },
  // Women: five East Asian heads on nine.
  { id: 'fbiz', body: 'Business_Female_03', bare: ['shin'] },
  { id: 'f03', body: 'Female_Adult_03', bare: ['upper', 'fore', 'neck'] },
  { id: 'f12', body: 'Female_Adult_12', bare: ['thigh', 'shin'] },
  { id: 'fnurse', body: 'Medical_Female_01', bare: ['fore', 'neck'] },
  { id: 'fsport', body: 'Sports_Female_02', bare: ['upper', 'fore', 'neck'] },
  { id: 'fcasual', body: 'Female_Adult_01', head: 'Sports_Female_02', bare: ['fore', 'neck'] },
  { id: 'fskirt', body: 'Female_Adult_02', head: 'Female_Adult_03', bare: ['thigh', 'shin'] },
  { id: 'fauntie', body: 'Female_Adult_09', head: 'Business_Female_03' },
  { id: 'fblazer', body: 'Female_Adult_05', head: 'Medical_Female_01' },
];

/** Which of an avatar's bones are its head's own (the face's bones hang off the head). */
function headBones(bones) {
  const parent = new Map(bones.map((b) => [b.name, b.parent]));
  const under = (n) => { for (let p = n; p; p = parent.get(p)) if (p === 'Bip01_Head') return true; return false; };
  return new Set(bones.filter((b) => under(b.name)).map((b) => b.name));
}

/** Folder of an avatar's files. */
function files(name) {
  const at = join(dir, name);
  const all = readdirSync(at, { recursive: true }).map(String);
  const find = (re) => {
    const f = all.find((x) => re.test(x));
    if (!f) throw new Error(`${name}: 找不到 ${re}`);
    return join(at, f);
  };
  return {
    get fbx() { return find(new RegExp(`${name}\\.fbx$`, 'i')); },
    get body() { return find(/_body_color\.tga$/i); },
    get head() { return find(/_head_color\.tga$/i); },
    get hair() { return find(/_opacity_color\.tga$/i); },
  };
}

/** One avatar: the body's triangles, and the head and hair from the head's avatar (set on the body's neck if it's another's). */
function combine(spec) {
  const body = readAvatar(files(spec.body).fbx);
  const donor = spec.head ? readAvatar(files(spec.head).fbx) : body;
  const at = (a, n) => a.bones.find((b) => b.name === n).at;
  // The donor's head goes where the body's was: its neck joint on the body's.
  const hb = at(body, 'Bip01_Neck'), hd = at(donor, 'Bip01_Neck');
  const shift = [hb[0] - hd[0], hb[1] - hd[1], hb[2] - hd[2]];
  const pick = (a, keep) => {
    const tri = [];
    for (let t = 0; t < a.index.length / 3; t++) if (keep(a.part[a.index[t * 3]])) tri.push(t);
    return tri;
  };
  const out = { pos: [], nor: [], uv: [], part: [], skin: [], index: [] };
  const add = (a, tris, move) => {
    const remap = new Map();
    for (const t of tris) for (let k = 0; k < 3; k++) {
      const v = a.index[t * 3 + k];
      let n = remap.get(v);
      if (n === undefined) {
        n = out.part.length;
        remap.set(v, n);
        out.pos.push(a.pos[v * 3] + move[0], a.pos[v * 3 + 1] + move[1], a.pos[v * 3 + 2] + move[2]);
        out.nor.push(a.nor[v * 3], a.nor[v * 3 + 1], a.nor[v * 3 + 2]);
        out.uv.push(a.uv[v * 2], a.uv[v * 2 + 1]);
        out.part.push(a.part[v]);
        out.skin.push(a.skin[v]);
      }
      out.index.push(n);
    }
  };
  add(body, pick(body, (p) => p === 0), [0, 0, 0]);
  add(donor, pick(donor, (p) => p === 1 || p === 2), shift);
  // The head's bones (eyes, lips, the crown) where the donor's head now is.
  const own = headBones(donor.bones);
  const bones = body.bones.map((b) => {
    if (!own.has(b.name)) return b;
    const d = donor.bones.find((x) => x.name === b.name);
    return d ? { ...b, at: [d.at[0] + shift[0], d.at[1] + shift[1], d.at[2] + shift[2]] } : b;
  });
  const mesh = {
    pos: new Float32Array(out.pos), nor: new Float32Array(out.nor), uv: new Float32Array(out.uv),
    part: new Uint8Array(out.part), index: new Uint32Array(out.index), skin: out.skin, bones,
  };
  return { mesh, bones };
}

// ---------- textures ----------

/** A texture's pixels, shrunk to SIZE (RGBA, 8 bits). */
function pixels(file) {
  return new Uint8Array(execFileSync('magick', [file, '-resize', `${SIZE}x${SIZE}!`, '-depth', '8', 'rgba:-'], { maxBuffer: 64 << 20 }));
}

/** Writes pixels (w × h, RGBA or RGB) as an image file (by its extension). */
function writeImage(px, w, h, out, args = [], format = 'rgba') {
  execFileSync('magick', ['-size', `${w}x${h}`, '-depth', '8', `${format}:-`, ...args, out], { input: Buffer.from(px.buffer, px.byteOffset, px.byteLength) });
}

/** Calls `fn(pixel index)` for each pixel of a SIZE texture inside the triangle with texture coordinates `t` (six numbers). */
function fill(t, fn) {
  const xs = [t[0], t[2], t[4]].map((u) => u * SIZE - 0.5), ys = [t[1], t[3], t[5]].map((v) => (1 - v) * SIZE - 0.5);
  const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(SIZE - 1, Math.ceil(Math.max(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(SIZE - 1, Math.ceil(Math.max(...ys)));
  const d = (xs[1] - xs[0]) * (ys[2] - ys[0]) - (xs[2] - xs[0]) * (ys[1] - ys[0]);
  if (Math.abs(d) < 1e-9) return;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const a = ((xs[1] - x) * (ys[2] - y) - (xs[2] - x) * (ys[1] - y)) / d;
    const b = ((xs[2] - x) * (ys[0] - y) - (xs[0] - x) * (ys[2] - y)) / d;
    if (a >= -0.02 && b >= -0.02 && 1 - a - b >= -0.02) fn(y * SIZE + x);
  }
}

/** What each texel of the body and head textures is: what's worn where and what's bare. */
const TOP = 1, BOTTOM = 2, SHOES = 3, SKIN = 4, HAIR = 5, WAIST = 6;

const lin = (c) => ((c / 255) <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const srgb = (l) => Math.round(255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055));
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** The average colour (linear) of the texels of `cls` in `classes` over `px`. */
function average(px, classes, cls) {
  const sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < classes.length; i++) if (classes[i] === cls) { for (let k = 0; k < 3; k++) sum[k] += lin(px[i * 4 + k]); n++; }
  return n ? sum.map((v) => v / n) : null;
}

/** Whether a texel is like skin of colour `skin` (linear): near it in hue (within `near`), not much darker or lighter. */
function skinLike(px, i, skin, near = 0.045) {
  const r = lin(px[i * 4]), g = lin(px[i * 4 + 1]), b = lin(px[i * 4 + 2]);
  const l = luma(r, g, b), ls = luma(...skin);
  if (l < ls * 0.35 || l > ls * 2.2) return false;
  const sum = r + g + b + 1e-6, ss = skin[0] + skin[1] + skin[2];
  return Math.hypot(r / sum - skin[0] / ss, g / sum - skin[1] / ss) < near;
}

/**
 * Whether a texel has the hue of skin, any skin (warmer red than green than blue, not grey, not
 * dark): where the clothes leave skin bare, that's what it is. (The hands can be lit differently.)
 */
function skinHued(px, i) {
  const r = lin(px[i * 4]), g = lin(px[i * 4 + 1]), b = lin(px[i * 4 + 2]), sum = r + g + b;
  if (luma(r, g, b) < 0.03 || !(r > g && g > b)) return false;
  const rn = r / sum, gn = g / sum;
  return rn > 0.44 && rn < 0.74 && gn > 0.19 && gn < 0.37;
}

/** Grows the classes into the texels between them, so filtered lookups at their edges find one. */
function spread(classes, times) {
  for (let t = 0; t < times; t++) {
    const prev = classes.slice();
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      if (prev[i]) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < SIZE && yy < SIZE && prev[yy * SIZE + xx]) { classes[i] = prev[yy * SIZE + xx]; break; }
      }
    }
  }
}

/**
 * The avatar's texture and mask: body, head and hair side by side. On the body the mask's red is
 * the top, green the bottom and blue the shoes; on the head and the hair, red is hair (no alpha: a
 * browser may drop the colour of see-through texels). The body's bare
 * skin is brought to the face's colour (a head from another avatar keeps its own). Returns the
 * average colour (linear) of each of what's worn, which the game recolours about.
 */
function textures(spec, mesh, w, j, outColor, outMask) {
  const b = files(spec.body), h = files(spec.head ?? spec.body);
  const body = pixels(b.body), head = pixels(h.head), hair = pixels(h.hair);
  const bodyCls = new Uint8Array(SIZE * SIZE), headCls = new Uint8Array(SIZE * SIZE);
  // Where on the body each texel is, for whether it may be bare (spec.bare).
  const ZONES = ['', 'upper', 'fore', 'thigh', 'shin', 'neck'];
  const zone = new Uint8Array(SIZE * SIZE);
  const bare = new Set((spec.bare ?? []).map((z) => ZONES.indexOf(z)));
  const tri = new Float64Array(6);
  const n = mesh.index.length / 3;
  // Each of the body's triangles by the joint it mostly moves with; round the waist, by the piece of
  // cloth it's cut from (a jacket's hem goes with the jacket, a waistband with the trousers): the
  // texture's islands, joined where triangles share a corner.
  const triCls = new Uint8Array(n), triZone = new Uint8Array(n);
  const root = new Int32Array(mesh.part.length).map((_, i) => i);
  const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  for (let t = 0; t < n; t++) {
    const vs = [0, 1, 2].map((k) => mesh.index[t * 3 + k]);
    if (mesh.part[vs[0]] !== 0) continue;
    root[find(vs[1])] = find(vs[0]);
    root[find(vs[2])] = find(vs[0]);
    const acc = new Float32Array(JOINTS.length);
    for (const v of vs) for (let k = 0; k < 4; k++) acc[w.idx[v * 4 + k]] += w.wt[v * 4 + k];
    let best = 0;
    for (let k = 1; k < acc.length; k++) if (acc[k] > acc[best]) best = k;
    const name = JOINTS[best];
    triCls[t] = name === 'hips' ? WAIST : name === 'chest' || /^(upper|fore)/.test(name) ? TOP : /^(thigh|shin)/.test(name) ? BOTTOM : /^foot/.test(name) ? SHOES : /^hand/.test(name) ? SKIN : TOP;
    const y = vs.reduce((s, v) => s + mesh.pos[v * 3 + 1], 0) / 3;
    triZone[t] = name === 'chest' ? (y > j.upperL[1] - 0.06 ? 5 : 0) : Math.max(0, ZONES.indexOf(name.slice(0, -1)));
  }
  const votes = new Map();
  for (let t = 0; t < n; t++) {
    if (triCls[t] !== TOP && triCls[t] !== BOTTOM) continue;
    const r = find(mesh.index[t * 3]);
    const v = votes.get(r) ?? [0, 0];
    v[triCls[t] === TOP ? 0 : 1]++;
    votes.set(r, v);
  }
  for (let t = 0; t < n; t++) {
    if (triCls[t] !== WAIST) continue;
    const v = votes.get(find(mesh.index[t * 3]));
    if (v && v[0] !== v[1]) triCls[t] = v[0] > v[1] ? TOP : BOTTOM;
  }
  for (let t = 0; t < n; t++) {
    const vs = [0, 1, 2].map((k) => mesh.index[t * 3 + k]);
    const part = mesh.part[vs[0]];
    if (part === 2) continue;
    vs.forEach((v, k) => { tri[k * 2] = mesh.uv[v * 2]; tri[k * 2 + 1] = mesh.uv[v * 2 + 1]; });
    if (part === 0) {
      const cls = triCls[t], z = triZone[t];
      fill(tri, (i) => { bodyCls[i] = cls; zone[i] = z; });
    } else {
      // The head: hair over the crown, round the back and down the sides; the face, ears and neck below.
      const y = vs.reduce((s, v) => s + mesh.pos[v * 3 + 1], 0) / 3, z = vs.reduce((s, v) => s + mesh.pos[v * 3 + 2], 0) / 3;
      const crown = y > j.eyes[1] + 0.04, back = z < j.eyes[2] - 0.07 && y > j.lip[1] - 0.02;
      fill(tri, (i) => { headCls[i] = crown || back ? HAIR : SKIN; });
    }
  }
  // On the hands, what isn't skin is a cuff, a glove or a watch: the top's.
  for (let i = 0; i < bodyCls.length; i++) if (bodyCls[i] === SKIN && !skinHued(body, i)) bodyCls[i] = TOP;
  // The skin's colour on the body (the hands) and on the face (the cheeks below the eyes).
  const handSkin = average(body, bodyCls, SKIN) ?? [0.4, 0.25, 0.18];
  const face = new Uint8Array(SIZE * SIZE);
  for (let t = 0; t < n; t++) {
    const vs = [0, 1, 2].map((k) => mesh.index[t * 3 + k]);
    if (mesh.part[vs[0]] !== 1) continue;
    const cheek = vs.every((v) => mesh.pos[v * 3 + 1] < j.eyes[1] - 0.015 && mesh.pos[v * 3 + 1] > j.lip[1] && mesh.pos[v * 3 + 2] > j.eyes[2] - 0.03 && Math.abs(mesh.pos[v * 3]) > 0.015);
    if (!cheek) continue;
    vs.forEach((v, k) => { tri[k * 2] = mesh.uv[v * 2]; tri[k * 2 + 1] = mesh.uv[v * 2 + 1]; });
    fill(tri, (i) => { face[i] = 1; });
  }
  const faceSkin = average(head, face, 1) ?? handSkin;
  // The hair over the crown and round the back only where it isn't skin; on the face nothing is hair.
  for (let i = 0; i < headCls.length; i++) if (headCls[i] === HAIR && skinLike(head, i, faceSkin)) headCls[i] = SKIN;
  // Bare arms and legs, and the neck of an open collar, where the clothes leave them: what looks like the hands there.
  for (let i = 0; i < bodyCls.length; i++) if ((bodyCls[i] === TOP || bodyCls[i] === BOTTOM) && bare.has(zone[i]) && skinHued(body, i)) bodyCls[i] = SKIN;
  // Round the waist, the top or the bottom by which it's nearer in colour.
  const top = average(body, bodyCls, TOP), bottom = average(body, bodyCls, BOTTOM);
  for (let i = 0; i < bodyCls.length; i++) {
    if (bodyCls[i] !== WAIST) continue;
    const c = [0, 1, 2].map((k) => lin(body[i * 4 + k]));
    const d = (a) => (a ? Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]) : Infinity);
    bodyCls[i] = d(top) < d(bottom) ? TOP : BOTTOM;
  }
  spread(bodyCls, 4);
  spread(headCls, 4);
  // The body's skin to the face's colour.
  const gain = faceSkin.map((f, k) => Math.min(2, Math.max(0.5, f / Math.max(1e-4, handSkin[k]))));
  for (let i = 0; i < bodyCls.length; i++) if (bodyCls[i] === SKIN) for (let k = 0; k < 3; k++) body[i * 4 + k] = Math.min(255, srgb(lin(body[i * 4 + k]) * gain[k]));

  const W = SIZE * 3;
  const color = new Uint8Array(W * SIZE * 4), mask = new Uint8Array(W * SIZE * 3);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const i = y * SIZE + x;
    for (const [slot, px, cls] of [[0, body, bodyCls], [1, head, headCls], [2, hair, null]]) {
      const o = (y * W + slot * SIZE + x) * 4;
      color[o] = px[i * 4]; color[o + 1] = px[i * 4 + 1]; color[o + 2] = px[i * 4 + 2];
      color[o + 3] = slot === 2 ? px[i * 4 + 3] : 255;
      const c = cls ? cls[i] : HAIR, m = (y * W + slot * SIZE + x) * 3;
      mask[m] = (slot === 0 ? c === TOP : c === HAIR) ? 255 : 0;
      mask[m + 1] = slot === 0 && c === BOTTOM ? 255 : 0;
      mask[m + 2] = slot === 0 && c === SHOES ? 255 : 0;
    }
  }
  writeImage(color, W, SIZE, outColor, ['-quality', '86', '-define', 'webp:alpha-quality=90', '-define', 'webp:method=6']);
  // The mask at half the size: soft at its edges, and small.
  writeImage(mask, W, SIZE, outMask, ['-resize', '50%', '-define', 'png:compression-level=9'], 'rgb');
  const hairAvg = (() => {
    const s = [0, 0, 0];
    let k = 0;
    for (let i = 0; i < headCls.length; i++) if (headCls[i] === HAIR) { for (let c = 0; c < 3; c++) s[c] += lin(head[i * 4 + c]); k++; }
    return k ? s.map((v) => v / k) : [0.02, 0.015, 0.01];
  })();
  const r4 = (a) => (a ?? [0.2, 0.2, 0.2]).map((v) => +v.toFixed(4));
  return { top: r4(average(body, bodyCls, TOP)), bottom: r4(average(body, bodyCls, BOTTOM)), shoes: r4(average(body, bodyCls, SHOES)), hair: r4(hairAvg), skin: r4(faceSkin) };
}

await MeshoptSimplifier.ready;
mkdirSync(TEX, { recursive: true });
const packer = new Packer();
const header = { joints: JOINTS, source: 'Microsoft Rocketbox Avatar Library, MIT License, Copyright (c) 2020 Microsoft', avatars: [] };
for (const spec of AVATARS) {
  SIZE = spec.size ?? 512;
  const { mesh } = combine(spec);
  const j = joints(mesh);
  const w = weights(mesh);
  // Texture coordinates into the avatar's third of the baked texture.
  const n = mesh.pos.length / 3;
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    uv[i * 2] = (mesh.part[i] + Math.min(1, Math.max(0, mesh.uv[i * 2]))) / 3;
    uv[i * 2 + 1] = mesh.uv[i * 2 + 1];
  }
  // How free each vertex of the hair is to swing (0..1): the cut-out locks, the further they hang
  // below the crown the freer (a ponytail's end most); the scalp not at all.
  const flex = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (mesh.part[i] !== 2) continue;
    const hang = j.crown[1] - mesh.pos[i * 3 + 1];
    const t = Math.min(1, Math.max(0, (hang - 0.08) / 0.24));
    flex[i] = Math.round(255 * t * t * (3 - 2 * t));
  }
  const lods = LODS.map((tris) => {
    const s = simplify({ ...mesh, uv, flex }, w, tris);
    return { verts: s.verts, tris: s.tris, pos: packer.put(s.pos), nor: packer.put(s.nor), uv: packer.put(s.uv), bones: packer.put(s.bi), weights: packer.put(s.bw), index: packer.put(s.idx), flex: packer.put(s.flex) };
  });
  const file = `avatars/${spec.id}.webp`, maskFile = `avatars/${spec.id}-mask.png`;
  const average = textures(spec, mesh, w, j, join(ROOT, 'public/data', file), join(ROOT, 'public/data', maskFile));
  header.avatars.push({ id: spec.id, body: spec.body, head: spec.head ?? spec.body, joints: j, atlas: file, mask: maskFile, average, lods });
  console.log(`${spec.id}（${spec.body}${spec.head ? ` + ${spec.head} 的头` : ''}）：${mesh.index.length / 3} 个三角形 → ` + lods.map((l) => `${l.tris} / ${l.verts} 个顶点`).join('，'));
}
const out = packer.file('AVTR', header);
writeFileSync(OUT, out);
console.log(`${OUT}：${(out.length / 1024).toFixed(0)} KB`);
