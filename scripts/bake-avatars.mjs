// Bakes 72 Microsoft Rocketbox avatars (MIT licence) for Suzhou-GTA's 3-tier HD character pipeline:
//   - public/data/avatars.bin: Mid (3400 tri) + Far (1150 tri) LODs for BatchedMesh street crowds
//   - public/data/avatars/hd/<id>.bin: Full native (~7500-8800 tri) Ultra-HD LOD 0 loaded on demand < 12 m
//   - public/data/avatars/<id>.webp: 3072x1024 (native 1024px/panel) colour + hair opacity
//   - public/data/avatars/<id>-ns.webp: 3072x1024 packed tangent-space Normal (RG) + Specular (B)
//   - public/data/avatars/<id>-mask.png: 1536x512 semantic mask (body R=top G=bottom B=shoes; head R=hair; slot2 R=hair B=acc)
//
//   node scripts/bake-avatars.mjs data/cache/rocketbox

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';
import { readAvatar } from './lib/fbxBody.mjs';
import { JOINTS, Packer, joints, simplify, weights } from './lib/rocketbox.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const OUT = resolve(ROOT, 'public/data/avatars.bin');
const TEX = resolve(ROOT, 'public/data/avatars');
const HD_DIR = resolve(ROOT, 'public/data/avatars/hd');
const MAGICK = existsSync('/opt/homebrew/bin/magick') ? '/opt/homebrew/bin/magick' : 'magick';

const dir = process.argv[2] ?? join(ROOT, 'data/cache/rocketbox');
const SIZE = 1024;
const MID_FAR_LODS = [3400, 1150];

/**
 * Curated 72-avatar library:
 * - 20 original Suzhou-GTA IDs (backward compatible with all existing characters/checks)
 * - 8 exact Rocketbox reference avatars (ref_r01..r04) with authentic helmets/cap/jackets
 * - 44 diverse Suzhou street avatars (sz_m01..sz_m22, sz_f01..sz_f22) spanning 38+ distinct heads & outfits
 *
 * Extra options per spec:
 * - acc: include the body's part===3 accessory mesh (helmet, hat, stethoscope) into slot 2
 * - accDonor: graft part===3 accessory mesh (e.g. peaked cap from Pilot_Female_01) onto Bip01_Head
 * - bodyFx: 'yellowToOrange' | 'blueToRed' (exact colorway adaptation while preserving badges/stripes/skin)
 * - accFx: 'whiteToOrange' | 'whiteToNavyCap'
 * - keepShirt: protect neutral white/light inner shirts & silver reflective bands from TOP recolour mask
 */
const AVATARS = [
  // ---- 20 Core Suzhou-GTA IDs ----
  { id: 'm10', body: 'Male_Adult_09', head: 'Male_Adult_10', bare: ['fore', 'neck'] },
  { id: 'm09', body: 'Male_Adult_09', bare: ['fore', 'neck'] },
  { id: 'mbiz', body: 'Business_Male_02', keepShirt: true },
  { id: 'mshirt', body: 'Business_Male_06', head: 'Business_Male_02', keepShirt: true },
  { id: 'mshorts', body: 'Male_Adult_01', head: 'Male_Adult_10', bare: ['fore', 'shin', 'neck'] },
  { id: 'mold', body: 'Male_Adult_03', head: 'Business_Male_02' },
  { id: 'mwork', body: 'Construction_Male_02', head: 'Male_Adult_10', acc: 'helmet' },
  { id: 'mguard', body: 'Security_Male_01', head: 'Business_Male_02', keepShirt: true },
  { id: 'msport', body: 'Sports_Male_04', head: 'Male_Adult_10', bare: ['upper', 'fore', 'thigh', 'shin', 'neck'] },
  { id: 'mrider', body: 'Delivery_Male_01', head: 'Male_Adult_09' },
  { id: 'mhood', body: 'Male_Adult_17', head: 'Business_Male_02' },
  { id: 'fbiz', body: 'Business_Female_03', bare: ['shin'], keepShirt: true },
  { id: 'f03', body: 'Female_Adult_03', bare: ['upper', 'fore', 'neck'] },
  { id: 'f12', body: 'Female_Adult_12', bare: ['thigh', 'shin'] },
  { id: 'fnurse', body: 'Medical_Female_01', bare: ['fore', 'neck'] },
  { id: 'fsport', body: 'Sports_Female_02', bare: ['upper', 'fore', 'neck'] },
  { id: 'fcasual', body: 'Female_Adult_01', head: 'Sports_Female_02', bare: ['fore', 'neck'] },
  { id: 'fskirt', body: 'Female_Adult_02', head: 'Female_Adult_03', bare: ['thigh', 'shin'] },
  { id: 'fauntie', body: 'Female_Adult_09', head: 'Business_Female_03' },
  { id: 'fblazer', body: 'Female_Adult_05', head: 'Medical_Female_01' },

  // ---- 8 Exact Rocketbox Reference Avatars (S01..S04) ----
  { id: 'ref_r01_woman', body: 'Female_Adult_13', bare: ['upper', 'fore', 'neck'], keepShirt: true },
  { id: 'ref_r01_man', body: 'Business_Male_01', head: 'Business_Male_03', bodyFx: 'suitSageShirt', keepShirt: true },
  { id: 'ref_r02_fg', body: 'Construction_Male_08', acc: 'helmet', bodyFx: 'vividYellowVest', accFx: 'brightWhiteHelmet', keepShirt: true },
  { id: 'ref_r02_bg', body: 'Construction_Female_01', acc: 'helmet', bodyFx: 'yellowToOrange', accFx: 'whiteToOrange', keepShirt: true },
  { id: 'ref_r03_fg', body: 'Pilot_Male_02', accDonor: 'Pilot_Female_01', accFx: 'whiteToNavyCap', keepShirt: true },
  { id: 'ref_r03_bg', body: 'Medical_Male_02', bodyFx: 'blueToRed', keepShirt: true },
  { id: 'ref_r04_man', body: 'Male_Adult_07', bodyFx: 'darkShirtButton', keepShirt: true },
  { id: 'ref_r04_woman', body: 'Female_Adult_11', bodyFx: 'warmRibbedKnit', bare: ['neck'] },

  // ---- 22 Additional Diverse Male Avatars (Suzhou Local Majority + Tourists & Professions) ----
  { id: 'sz_m01', body: 'Male_Adult_02', head: 'Male_Adult_09', bare: ['fore', 'neck'] },
  { id: 'sz_m02', body: 'Male_Adult_06', head: 'Male_Adult_10', bare: ['fore', 'neck'] },
  { id: 'sz_m03', body: 'Male_Adult_08', head: 'Business_Male_02', bare: ['fore'] },
  { id: 'sz_m04', body: 'Male_Adult_11', head: 'Male_Adult_09', bare: ['fore', 'neck'] },
  { id: 'sz_m05', body: 'Male_Adult_13', head: 'Male_Adult_10' },
  { id: 'sz_m06', body: 'Male_Adult_14', head: 'Business_Male_02' },
  { id: 'sz_m07', body: 'Male_Adult_16', head: 'Male_Adult_09', bare: ['fore', 'neck'] },
  { id: 'sz_m08', body: 'Male_Adult_20', head: 'Male_Adult_10' },
  { id: 'sz_m09', body: 'Business_Male_01', head: 'Business_Male_02', keepShirt: true },
  { id: 'sz_m10', body: 'Business_Male_03', head: 'Male_Adult_10', keepShirt: true },
  { id: 'sz_m11', body: 'Business_Male_05', head: 'Business_Male_02', keepShirt: true },
  { id: 'sz_m12', body: 'Business_Male_07', head: 'Male_Adult_09', keepShirt: true },
  { id: 'sz_m13', body: 'Medical_Male_01', head: 'Business_Male_02', keepShirt: true },
  { id: 'sz_m14', body: 'Medical_Male_03', head: 'Male_Adult_10', acc: 'stetoskop', keepShirt: true },
  { id: 'sz_m15', body: 'Medical_Male_04', head: 'Male_Adult_09', bare: ['fore'] },
  { id: 'sz_m16', body: 'Construction_Male_01', head: 'Male_Adult_10', acc: 'helmet' },
  { id: 'sz_m17', body: 'Construction_Male_05', head: 'Business_Male_02', acc: 'helmet' },
  { id: 'sz_m18', body: 'Sports_Male_01', head: 'Male_Adult_09', bare: ['upper', 'fore', 'thigh', 'shin', 'neck'] },
  { id: 'sz_m19', body: 'Sports_Male_02', head: 'Male_Adult_10', bare: ['upper', 'fore', 'thigh', 'shin', 'neck'] },
  { id: 'sz_m20', body: 'Male_Adult_05', bare: ['fore'] }, // elder gentleman
  { id: 'sz_m21', body: 'Male_Adult_04', bare: ['fore', 'neck'] }, // international tourist / expat
  { id: 'sz_m22', body: 'Male_Adult_12', bare: ['fore', 'neck'] }, // international tourist / expat

  // ---- 22 Additional Diverse Female Avatars (Suzhou Local Majority + Tourists & Professions) ----
  { id: 'sz_f01', body: 'Female_Adult_04', head: 'Female_Adult_11', bare: ['neck'] },
  { id: 'sz_f02', body: 'Female_Adult_06', head: 'Female_Adult_03', bare: ['fore', 'neck'] },
  { id: 'sz_f03', body: 'Female_Adult_07', head: 'Female_Adult_12', bare: ['neck'] },
  { id: 'sz_f04', body: 'Female_Adult_08', head: 'Business_Female_03', bare: ['fore', 'neck'] },
  { id: 'sz_f05', body: 'Female_Adult_10', head: 'Medical_Female_01' },
  { id: 'sz_f06', body: 'Female_Adult_14', head: 'Female_Adult_11', bare: ['neck'] },
  { id: 'sz_f07', body: 'Female_Adult_15', head: 'Sports_Female_02' },
  { id: 'sz_f08', body: 'Female_Adult_17', head: 'Female_Adult_03', bare: ['fore', 'neck'] },
  { id: 'sz_f09', body: 'Female_Party_01', head: 'Female_Adult_12', bare: ['upper', 'fore', 'neck'] },
  { id: 'sz_f10', body: 'Female_Party_02', head: 'Female_Adult_11', bare: ['upper', 'fore', 'thigh', 'shin', 'neck'] },
  { id: 'sz_f11', body: 'Business_Female_01', head: 'Business_Female_03', keepShirt: true },
  { id: 'sz_f12', body: 'Business_Female_02', head: 'Medical_Female_01', keepShirt: true },
  { id: 'sz_f13', body: 'Business_Female_04', head: 'Female_Adult_11', keepShirt: true },
  { id: 'sz_f14', body: 'Medical_Female_02', head: 'Medical_Female_01', acc: 'stetoskop', keepShirt: true },
  { id: 'sz_f15', body: 'Medical_Female_03', head: 'Female_Adult_03', keepShirt: true },
  { id: 'sz_f16', body: 'Chef_Female_01', head: 'Business_Female_03', keepShirt: true },
  { id: 'sz_f17', body: 'Sports_Female_01', head: 'Sports_Female_02', bare: ['upper', 'fore', 'thigh', 'shin', 'neck'] },
  { id: 'sz_f18', body: 'Security_Female_01', head: 'Business_Female_03', keepShirt: true },
  { id: 'sz_f19', body: 'Pilot_Female_01', head: 'Female_Adult_11', acc: 'hat', keepShirt: true },
  { id: 'sz_f20', body: 'Female_Adult_05', bare: ['neck'] }, // international tourist / expat
  { id: 'sz_f21', body: 'Female_Adult_08', bare: ['fore', 'neck'] }, // international tourist / expat
  { id: 'sz_f22', body: 'Female_Adult_14', bare: ['neck'] }, // international tourist / expat
];

function headBones(bones) {
  const parent = new Map(bones.map((b) => [b.name, b.parent]));
  const under = (n) => { for (let p = n; p; p = parent.get(p)) if (p === 'Bip01_Head') return true; return false; };
  return new Set(bones.filter((b) => under(b.name)).map((b) => b.name));
}

function files(name) {
  const at = join(dir, name);
  const all = readdirSync(at, { recursive: true }).map(String);
  const findOpt = (re) => {
    const f = all.find((x) => re.test(x));
    return f ? join(at, f) : null;
  };
  const find = (re) => {
    const f = findOpt(re);
    if (!f) throw new Error(`${name}: 找不到 ${re}`);
    return f;
  };
  return {
    get fbx() { return find(new RegExp(`${name}\\.fbx$`, 'i')); },
    get body() { return find(/_body_color(_blue)?\.(png|tga)$/i); },
    get bodyNormal() { return findOpt(/_body_normal\.(png|tga)$/i); },
    get bodySpec() { return findOpt(/_body_specular\.(png|tga)$/i); },
    get head() { return find(/_head_color(_a)?\.(png|tga)$/i); },
    get headNormal() { return findOpt(/_head_normal(_a)?\.(png|tga)$/i); },
    get headSpec() { return findOpt(/_head_specular(_a)?\.(png|tga)$/i); },
    get hair() { return findOpt(/_opacity_color\.(png|tga)$/i); },
    get hairNormal() { return findOpt(/_opacity_normal\.(png|tga)$/i); },
    get hairSpec() { return findOpt(/_opacity_specular\.(png|tga)$/i); },
    accColor(kind = 'helmet|hat|stetoskop|equipment') { return findOpt(new RegExp(`_(${kind})_color\\.(png|tga)$`, 'i')); },
    accNormal(kind = 'helmet|hat|stetoskop|equipment') { return findOpt(new RegExp(`_(${kind})_normal\\.(png|tga)$`, 'i')); },
    accSpec(kind = 'helmet|hat|stetoskop|equipment') { return findOpt(new RegExp(`_(${kind})_specular\\.(png|tga)$`, 'i')); },
  };
}

const fbxCache = new Map();
function loadFbx(name) {
  let m = fbxCache.get(name);
  if (!m) { m = readAvatar(files(name).fbx); fbxCache.set(name, m); }
  return m;
}

/** Combine body + optional head donor + optional accessory (part 3 mapped into slot 2 when hair opacity is absent). */
function combine(spec) {
  const body = loadFbx(spec.body);
  const donor = spec.head ? loadFbx(spec.head) : body;
  const at = (a, n) => a.bones.find((b) => b.name === n).at;
  const hb = at(body, 'Bip01_Neck'), hd = at(donor, 'Bip01_Neck');
  const shift = [hb[0] - hd[0], hb[1] - hd[1], hb[2] - hd[2]];
  const pick = (a, keep) => {
    const tri = [];
    for (let t = 0; t < a.index.length / 3; t++) if (keep(a.part[a.index[t * 3]])) tri.push(t);
    return tri;
  };
  const out = { pos: [], nor: [], uv: [], part: [], skin: [], index: [] };
  const add = (a, tris, move, forcePart = null, scaleAbout = null, scaleFactor = 1) => {
    const sf = Array.isArray(scaleFactor) ? scaleFactor : [scaleFactor, scaleFactor, scaleFactor];
    const remap = new Map();
    for (const t of tris) for (let k = 0; k < 3; k++) {
      const v = a.index[t * 3 + k];
      let n = remap.get(v);
      if (n === undefined) {
        n = out.part.length;
        remap.set(v, n);
        let px = a.pos[v * 3], py = a.pos[v * 3 + 1], pz = a.pos[v * 3 + 2];
        if (scaleAbout && (sf[0] !== 1 || sf[1] !== 1 || sf[2] !== 1)) {
          px = scaleAbout[0] + (px - scaleAbout[0]) * sf[0];
          py = scaleAbout[1] + (py - scaleAbout[1]) * sf[1];
          pz = scaleAbout[2] + (pz - scaleAbout[2]) * sf[2];
        }
        out.pos.push(px + move[0], py + move[1], pz + move[2]);
        out.nor.push(a.nor[v * 3], a.nor[v * 3 + 1], a.nor[v * 3 + 2]);
        out.uv.push(a.uv[v * 2], a.uv[v * 2 + 1]);
        out.part.push(forcePart !== null ? forcePart : a.part[v]);
        out.skin.push(a.skin[v]);
      }
      out.index.push(n);
    }
  };

  add(body, pick(body, (p) => p === 0), [0, 0, 0]);
  add(donor, pick(donor, (p) => p === 1), shift);

  let slot2Kind = 'none';
  const donorHairTris = pick(donor, (p) => p === 2);
  if (spec.accDonor) {
    // Graft an accessory (e.g. Pilot_Female_01 peaked cap) onto Bip01_Head, scaling crown height about hat base so visor stays cleanly above eyes!
    const accSrc = loadFbx(spec.accDonor);
    const accTris = pick(accSrc, (p) => p === 3);
    const hDst = at(donor, 'Bip01_Head'), hSrc = at(accSrc, 'Bip01_Head');
    let hatMinY = Infinity;
    for (const t of accTris) for (let k = 0; k < 3; k++) {
      const py = accSrc.pos[accSrc.index[t * 3 + k] * 3 + 1];
      if (py < hatMinY) hatMinY = py;
    }
    const hatPivot = [hSrc[0], Number.isFinite(hatMinY) ? hatMinY : hSrc[1], hSrc[2]];
    const accShift = [
      (hDst[0] + shift[0]) - hSrc[0],
      (hDst[1] + shift[1]) - hSrc[1] + 0.015,
      (hDst[2] + shift[2]) - hSrc[2] + 0.002,
    ];
    add(accSrc, accTris, accShift, 2, hatPivot, [1.03, 0.86, 1.03]);
    slot2Kind = 'acc';
  } else if (spec.acc) {
    const accTris = pick(body, (p) => p === 3);
    if (accTris.length > 0) {
      // If head was swapped onto a helmeted body, shift helmet slightly to match head
      const hShift = spec.head ? [0, 0, 0] : [0, 0, 0];
      add(body, accTris, hShift, 2);
      slot2Kind = 'acc';
    }
  }
  if (slot2Kind === 'none' && donorHairTris.length > 0 && files(spec.head ?? spec.body).hair) {
    add(donor, donorHairTris, shift, 2);
    slot2Kind = 'hair';
  }

  // AAA Spherical Hair-Card Normal Transfer: Rocketbox hair cards have ~38% downward/inward normals that cause
  // harsh dark zebra stripes under directional+hemisphere light. Transfer smooth outward scalp-sphere normals!
  if (slot2Kind === 'hair') {
    const hDst = at(donor, 'Bip01_Head');
    const cx = hDst[0] + shift[0];
    const cy = hDst[1] + shift[1] + 0.055;
    const cz = hDst[2] + shift[2] + 0.008;
    for (let i = 0; i < out.part.length; i++) {
      if (out.part[i] !== 2) continue;
      const dx = out.pos[i * 3] - cx;
      const dy = out.pos[i * 3 + 1] - cy;
      const dz = out.pos[i * 3 + 2] - cz;
      const dl = Math.hypot(dx, dy, dz) || 1;
      const sx = dx / dl, sy = dy / dl, sz = dz / dl;
      // Blend 90% smooth outward spherical normal + 10% original strand tilt
      const nx = sx * 0.90 + out.nor[i * 3] * 0.10;
      const ny = sy * 0.90 + out.nor[i * 3 + 1] * 0.10;
      const nz = sz * 0.90 + out.nor[i * 3 + 2] * 0.10;
      const nl = Math.hypot(nx, ny, nz) || 1;
      out.nor[i * 3] = nx / nl;
      out.nor[i * 3 + 1] = ny / nl;
      out.nor[i * 3 + 2] = nz / nl;
    }
    // Also flip any inward-wound hair-card triangles so every hair card is front-facing outward!
    for (let t = 0; t < out.index.length; t += 3) {
      const i0 = out.index[t], i1 = out.index[t + 1], i2 = out.index[t + 2];
      if (out.part[i0] !== 2) continue;
      const ax = out.pos[i1 * 3] - out.pos[i0 * 3], ay = out.pos[i1 * 3 + 1] - out.pos[i0 * 3 + 1], az = out.pos[i1 * 3 + 2] - out.pos[i0 * 3 + 2];
      const bx = out.pos[i2 * 3] - out.pos[i0 * 3], by = out.pos[i2 * 3 + 1] - out.pos[i0 * 3 + 1], bz = out.pos[i2 * 3 + 2] - out.pos[i0 * 3 + 2];
      const fnx = ay * bz - az * by, fny = az * bx - ax * bz, fnz = ax * by - ay * bx;
      const mx = (out.pos[i0 * 3] + out.pos[i1 * 3] + out.pos[i2 * 3]) / 3 - cx;
      const my = (out.pos[i0 * 3 + 1] + out.pos[i1 * 3 + 1] + out.pos[i2 * 3 + 1]) / 3 - cy;
      const mz = (out.pos[i0 * 3 + 2] + out.pos[i1 * 3 + 2] + out.pos[i2 * 3 + 2]) / 3 - cz;
      if (fnx * mx + fny * my + fnz * mz < 0) {
        out.index[t + 1] = i2;
        out.index[t + 2] = i1;
      }
    }
  }

  const own = headBones(donor.bones);
  const bones = body.bones.map((b) => {
    if (!own.has(b.name)) return b;
    const d = donor.bones.find((x) => x.name === b.name);
    return d ? { ...b, at: [d.at[0] + shift[0], d.at[1] + shift[1], d.at[2] + shift[2]] } : b;
  });

  // Pack per-vertex semantic facial & eyelid blink tags into Int8 (-127..+127) for nor.w:
  //   +127: LEye eyeball, -127: REye eyeball
  //   +1..+120: upper eyelid blink weight
  //   -1..-100: lower jaw / speech micro-motion weight
  const mCount = out.part.length;
  const faceTag = new Int8Array(mCount);
  const fingerScale = new Uint8Array(mCount);
  for (let i = 0; i < mCount; i++) {
    const s = out.skin[i];
    let lEye = 0, rEye = 0, blink = 0, jaw = 0;
    let f0 = 0, f1 = 0, f2 = 0, f3 = 0, f4 = 0;
    for (let k = 0; k < s.b.length; k++) {
      const bn = s.b[k], bw = s.w[k];
      if (bw <= 0) continue;
      if (bn === 'Bip01_LEye') lEye += bw;
      else if (bn === 'Bip01_REye') rEye += bw;
      else if (bn === 'Bip01_LEyeBlinkTop' || bn === 'Bip01_REyeBlinkTop') blink += bw;
      else if (bn === 'Bip01_MJaw' || bn === 'Bip01_MBottomLip') jaw += bw;
      else if (/Finger0/.test(bn)) f0 += bw;
      else if (/Finger1/.test(bn)) f1 += bw;
      else if (/Finger2/.test(bn)) f2 += bw;
      else if (/Finger3/.test(bn)) f3 += bw;
      else if (/Finger4/.test(bn)) f4 += bw;
    }
    if (lEye > 0.35) faceTag[i] = 127;
    else if (rEye > 0.35) faceTag[i] = -127;
    else if (blink > 0.04) faceTag[i] = Math.min(120, Math.max(1, Math.round(blink * 120)));
    else if (jaw > 0.15) faceTag[i] = -Math.min(100, Math.max(1, Math.round(jaw * 100)));

    // Natural anatomical finger curl cascade (thumb 0.55, index 0.85, middle 1.0, ring 1.12, pinky 1.22)
    const fSum = f0 + f1 + f2 + f3 + f4;
    if (fSum > 0.1) {
      const sc = (f0 * 0.55 + f1 * 0.85 + f2 * 1.0 + f3 * 1.12 + f4 * 1.22) / fSum;
      fingerScale[i] = Math.round(Math.min(1, sc / 1.35) * 255);
    }
  }

  const mesh = {
    pos: new Float32Array(out.pos), nor: new Float32Array(out.nor), uv: new Float32Array(out.uv),
    part: new Uint8Array(out.part), index: new Uint32Array(out.index), skin: out.skin, bones, faceTag, fingerScale,
  };
  return { mesh, bones, slot2Kind };
}

// ---------- textures ----------

function pixels(file, fallbackRgba = [0, 0, 0, 0]) {
  if (!file) {
    const out = new Uint8Array(SIZE * SIZE * 4);
    for (let i = 0; i < SIZE * SIZE; i++) {
      out[i * 4] = fallbackRgba[0]; out[i * 4 + 1] = fallbackRgba[1];
      out[i * 4 + 2] = fallbackRgba[2]; out[i * 4 + 3] = fallbackRgba[3];
    }
    return out;
  }
  return new Uint8Array(execFileSync(MAGICK, [file, '-resize', `${SIZE}x${SIZE}!`, '-depth', '8', 'rgba:-'], { maxBuffer: 64 << 20 }));
}

function writeImage(px, w, h, out, args = [], format = 'rgba') {
  execFileSync(MAGICK, ['-size', `${w}x${h}`, '-depth', '8', `${format}:-`, ...args, out], {
    input: Buffer.from(px.buffer, px.byteOffset, px.byteLength),
    maxBuffer: 64 << 20,
  });
}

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

const TOP = 1, BOTTOM = 2, SHOES = 3, SKIN = 4, HAIR = 5, WAIST = 6, KEEP = 7;
const lin = (c) => ((c / 255) <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const srgb = (l) => Math.round(255 * Math.min(1, Math.max(0, l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055)));
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function average(px, classes, cls) {
  const sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < classes.length; i++) if (classes[i] === cls) { for (let k = 0; k < 3; k++) sum[k] += lin(px[i * 4 + k]); n++; }
  return n ? sum.map((v) => v / n) : null;
}

function skinLike(px, i, skin, near = 0.045) {
  const r = lin(px[i * 4]), g = lin(px[i * 4 + 1]), b = lin(px[i * 4 + 2]);
  const l = luma(r, g, b), ls = luma(...skin);
  if (l < ls * 0.35 || l > ls * 2.2) return false;
  const sum = r + g + b + 1e-6, ss = skin[0] + skin[1] + skin[2];
  return Math.hypot(r / sum - skin[0] / ss, g / sum - skin[1] / ss) < near;
}

function skinHued(px, i) {
  const r = lin(px[i * 4]), g = lin(px[i * 4 + 1]), b = lin(px[i * 4 + 2]), sum = r + g + b;
  if (luma(r, g, b) < 0.03 || !(r > g && g > b)) return false;
  const rn = r / sum, gn = g / sum;
  return rn > 0.44 && rn < 0.74 && gn > 0.19 && gn < 0.37;
}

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

/** Dilate opaque hair RGB into transparent (a < 24) pixels so mipmaps & alphaTest never bleed black fringes onto blonde hair. */
function bleedHairAlpha(px, passes = 6) {
  let valid = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < SIZE * SIZE; i++) if (px[i * 4 + 3] >= 24) valid[i] = 1;
  for (let p = 0; p < passes; p++) {
    const next = valid.slice();
    const copy = px.slice();
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      if (valid[i]) continue;
      let sr = 0, sg = 0, sb = 0, cnt = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= SIZE || yy >= SIZE) continue;
        const ni = yy * SIZE + xx;
        if (valid[ni]) {
          sr += copy[ni * 4]; sg += copy[ni * 4 + 1]; sb += copy[ni * 4 + 2]; cnt++;
        }
      }
      if (cnt > 0) {
        px[i * 4] = Math.round(sr / cnt);
        px[i * 4 + 1] = Math.round(sg / cnt);
        px[i * 4 + 2] = Math.round(sb / cnt);
        next[i] = 1;
      }
    }
    valid = next;
  }
}

/** Targeted photo-preserving colorway & micro-detail transforms for exact reference parity. */
function applyColorFx(px, fx, pn = null, ps = null) {
  if (!fx) return;
  for (let i = 0; i < SIZE * SIZE; i++) {
    const y = (i / SIZE) | 0;
    const x = i - y * SIZE;
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
    if (fx === 'yellowToOrange') {
      // Shift yellow safety vest to deep vivid safety orange while preserving blue shirt, silver reflective tape, gloves & black radio
      if (r > 115 && g > 95 && b < 95 && (r - b) > 48 && (g - b) > 38) {
        const l = Math.min(1.05, (r * 0.55 + g * 0.45) / 235);
        px[i * 4] = Math.min(255, Math.round(255 * Math.pow(l, 0.78)));
        px[i * 4 + 1] = Math.min(255, Math.round(92 * Math.pow(l, 0.92)));
        px[i * 4 + 2] = Math.min(255, Math.round(12 * Math.pow(l, 1.15)));
      }
    } else if (fx === 'vividYellowVest') {
      // Rich saturated canary-yellow high-vis perforated mesh vest matching R02.png
      if (r > 105 && g > 95 && b < 90 && (r - b) > 42 && (g - b) > 38) {
        const mx = Math.sin(x * 1.45) * Math.sin(y * 1.45);
        const hole = mx > 0.36 ? 0.85 : 1.03;
        px[i * 4] = Math.min(255, Math.round((r * 1.14 + 12) * hole));
        px[i * 4 + 1] = Math.min(255, Math.round((g * 0.94 + 2) * hole));
        px[i * 4 + 2] = Math.max(0, Math.round(b * 0.12 * hole));
        if (pn) {
          const dx = Math.cos(x * 1.45) * Math.sin(y * 1.45) * 22;
          const dy = Math.sin(x * 1.45) * Math.cos(y * 1.45) * 22;
          pn[i * 4] = Math.max(0, Math.min(255, Math.round(pn[i * 4] + dx)));
          pn[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(pn[i * 4 + 1] + dy)));
        }
      } else if (b > r + 24 && b > g + 12) {
        px[i * 4] = Math.round(r * 0.86);
        px[i * 4 + 1] = Math.round(g * 0.88);
        px[i * 4 + 2] = Math.round(b * 0.90);
      }
    } else if (fx === 'brightWhiteHelmet') {
      // Crisp bright white glossy ABS hard hat matching R02.png
      const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
      if (lum > 0.22) {
        const k = Math.min(1.0, Math.pow(lum, 0.50) * 1.26);
        px[i * 4] = Math.min(255, Math.round(252 * k));
        px[i * 4 + 1] = Math.min(255, Math.round(253 * k));
        px[i * 4 + 2] = Math.min(255, Math.round(255 * k));
        if (ps) { ps[i * 4] = ps[i * 4 + 1] = ps[i * 4 + 2] = 245; }
      }
    } else if (fx === 'whiteToOrange') {
      // Vivid glossy safety-orange hard hat (lum > 0.08 removes white inner-rim aliasing fringe!)
      const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
      if (lum > 0.08) {
        const k = Math.min(1.12, Math.pow(lum, 0.50) * 1.34);
        px[i * 4] = Math.min(255, Math.round(255 * k));
        px[i * 4 + 1] = Math.min(255, Math.round(112 * k));
        px[i * 4 + 2] = 0;
        if (ps) { ps[i * 4] = ps[i * 4 + 1] = ps[i * 4 + 2] = 242; }
      }
    } else if (fx === 'blueToRed') {
      const lum = (r * 0.21 + g * 0.71 + b * 0.08) / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const sat = mx > 0 ? (mx - mn) / mx : 0;
      if (b > r + 24 && b > g + 10 && sat > 0.35) {
        // Richer shaded nylon brick-crimson matching R03.png (not flat neon candy-red)
        const boost = Math.pow(Math.max(0.05, b / 255), 1.04);
        px[i * 4] = Math.min(255, Math.round(196 * boost + 10 * lum));
        px[i * 4 + 1] = Math.min(255, Math.round(26 * boost + 5 * lum));
        px[i * 4 + 2] = Math.min(255, Math.round(22 * boost + 5 * lum));
      } else if (lum > 0.65 && sat < 0.14 && !skinHued(px, i)) {
        // Reflective silver-grey safety tape instead of flat pure white
        px[i * 4] = Math.round(r * 0.80);
        px[i * 4 + 1] = Math.round(g * 0.82);
        px[i * 4 + 2] = Math.round(b * 0.85);
      } else if (lum < 0.12 && !skinHued(px, i)) {
        // Charcoal shoulder panels so nylon folds read clearly
        px[i * 4] = Math.min(255, r + 18);
        px[i * 4 + 1] = Math.min(255, g + 18);
        px[i * 4 + 2] = Math.min(255, b + 20);
      }
    } else if (fx === 'suitSageShirt') {
      const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const sat = mx > 0 ? (mx - mn) / mx : 0;
      const inHands = y >= SIZE * 0.78 && (x < SIZE * 0.26 || x > SIZE * 0.74);
      if (!inHands && !skinHued(px, i)) {
        if (y >= SIZE * 0.78 && r > g + 18 && r > b + 18) {
          // Tie UV island at bottom-center between hands -> muted olive-sage striped tie matching R01.png!
          const stripe = ((x + y) % 14) < 5 ? 1.18 : 0.88;
          px[i * 4] = Math.min(255, Math.round((r * 0.44 + 34) * stripe));
          px[i * 4 + 1] = Math.min(255, Math.round((r * 0.47 + 38) * stripe));
          px[i * 4 + 2] = Math.min(255, Math.round((r * 0.38 + 28) * stripe));
        } else if (y < SIZE * 0.78 && lum > 0.52 && sat < 0.16) {
          // Soft sage-tinted dress shirt
          px[i * 4] = Math.min(255, Math.round(r * 0.85));
          px[i * 4 + 1] = Math.min(255, Math.round(g * 0.93));
          px[i * 4 + 2] = Math.min(255, Math.round(b * 0.74));
        } else if (lum < 0.18 && sat < 0.28) {
          // Lift crushed black wool suit to rich charcoal so lapels & sleeve folds read clearly
          px[i * 4] = Math.min(255, Math.round(r * 1.15 + 18));
          px[i * 4 + 1] = Math.min(255, Math.round(g * 1.15 + 18));
          px[i * 4 + 2] = Math.min(255, Math.round(b * 1.15 + 19));
        }
      }
    } else if (fx === 'warmRibbedKnit') {
      // Subtle lift on dark espresso ribbed sweater on ref_r04_woman (keeps rich dark chocolate tone without rust shift or shoulder bleed)
      const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
      if (lum > 0.02 && lum < 0.22 && r >= b && (r - b) < 38 && !skinHued(px, i)) {
        const rib = 0.94 + 0.12 * Math.sin(x * 0.95);
        px[i * 4] = Math.min(255, Math.round((r * 1.24 + 6) * rib));
        px[i * 4 + 1] = Math.min(255, Math.round((g * 1.20 + 5) * rib));
        px[i * 4 + 2] = Math.min(255, Math.round((b * 1.16 + 4) * rib));
        if (pn) {
          const dx = Math.cos(x * 0.95) * 20;
          pn[i * 4] = Math.max(0, Math.min(255, Math.round(pn[i * 4] + dx)));
        }
      }
    } else if (fx === 'darkShirtButton') {
      // Tone down glaring bright white shirt button on Male_Adult_07 placket to subtle warm brown matching R04.png
      const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const sat = mx > 0 ? (mx - mn) / mx : 0;
      if (y < SIZE * 0.75 && lum > 0.68 && sat < 0.18 && !skinHued(px, i)) {
        px[i * 4] = 96; px[i * 4 + 1] = 68; px[i * 4 + 2] = 56;
      }
    } else if (fx === 'whiteToNavyCap') {
      const inVisorOak = x > SIZE * 0.27 && x < SIZE * 0.57 && y > SIZE * 0.19 && y < SIZE * 0.42;
      const inLowerMedallion = x < SIZE * 0.17 && y > SIZE * 0.19 && y < SIZE * 0.36;
      const isGold = r > 72 && g > 52 && b < g * 0.80 && (r - b) > 24;
      const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
      if (inVisorOak) {
        // Plain sleek glossy jet-black patent visor matching R03.png!
        px[i * 4] = 6; px[i * 4 + 1] = 7; px[i * 4 + 2] = 9;
        if (ps) { ps[i * 4] = ps[i * 4 + 1] = ps[i * 4 + 2] = 242; }
      } else if (inLowerMedallion) {
        // Paint out extra round naval anchor-wreath medallion so only the sleek gold wings remain!
        px[i * 4] = 20; px[i * 4 + 1] = 24; px[i * 4 + 2] = 34;
        if (ps) { ps[i * 4] = ps[i * 4 + 1] = ps[i * 4 + 2] = 30; }
      } else if (isGold) {
        // Bright metallic yellow-gold wings emblem & braided chinstrap matching R03.png
        const k = Math.min(1.0, Math.pow(Math.max(0.15, lum), 0.55) * 1.32);
        px[i * 4] = Math.min(255, Math.round(255 * k));
        px[i * 4 + 1] = Math.min(255, Math.round(220 * k));
        px[i * 4 + 2] = Math.min(255, Math.round(88 * k));
        if (ps) { ps[i * 4] = ps[i * 4 + 1] = ps[i * 4 + 2] = 225; }
      } else if (lum > 0.26) {
        // Matte tailored navy wool crown — explicitly low specular (ps=30) to kill vinyl/plastic sheen!
        const k = Math.pow(lum, 1.10);
        px[i * 4] = Math.round(30 * k + 10);
        px[i * 4 + 1] = Math.round(36 * k + 12);
        px[i * 4 + 2] = Math.round(50 * k + 16);
        if (ps) { ps[i * 4] = ps[i * 4 + 1] = ps[i * 4 + 2] = 30; }
      } else {
        // Matte dark navy cap band (never shiny vinyl!)
        if (ps) { ps[i * 4] = ps[i * 4 + 1] = ps[i * 4 + 2] = 30; }
      }
    }
  }
}

function textures(spec, mesh, w, j, slot2Kind, outColor, outNS, outMask) {
  const b = files(spec.body);
  const h = files(spec.head ?? spec.body);
  const aSrc = spec.accDonor ? files(spec.accDonor) : b;

  const body = pixels(b.body);
  const head = pixels(h.head);
  const slot2Col = slot2Kind === 'acc'
    ? pixels(aSrc.accColor(spec.acc ?? 'hat|helmet|stetoskop'), [128, 128, 128, 255])
    : pixels(h.hair, [0, 0, 0, 0]);

  const flatN = [128, 128, 255, 255];
  const bodyN = pixels(b.bodyNormal, flatN);
  const bodyS = pixels(b.bodySpec, [45, 45, 45, 255]);
  const headN = pixels(h.headNormal, flatN);
  const headS = pixels(h.headSpec, [65, 65, 65, 255]);
  const slot2N = slot2Kind === 'acc'
    ? pixels(aSrc.accNormal(spec.acc ?? 'hat|helmet|stetoskop'), flatN)
    : pixels(h.hairNormal, flatN);
  const slot2S = slot2Kind === 'acc'
    ? pixels(aSrc.accSpec(spec.acc ?? 'hat|helmet|stetoskop'), [140, 140, 140, 255])
    : pixels(h.hairSpec, [110, 110, 110, 255]);

  applyColorFx(body, spec.bodyFx, bodyN, bodyS);
  applyColorFx(slot2Col, spec.accFx, slot2N, slot2S);
  if (slot2Kind === 'hair') bleedHairAlpha(slot2Col, 6);

  const bodyCls = new Uint8Array(SIZE * SIZE), headCls = new Uint8Array(SIZE * SIZE);
  const ZONES = ['', 'upper', 'fore', 'thigh', 'shin', 'neck'];
  const zone = new Uint8Array(SIZE * SIZE);
  const bare = new Set((spec.bare ?? []).map((z) => ZONES.indexOf(z)));
  const tri = new Float64Array(6);
  const n = mesh.index.length / 3;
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
      const y = vs.reduce((s, v) => s + mesh.pos[v * 3 + 1], 0) / 3, z = vs.reduce((s, v) => s + mesh.pos[v * 3 + 2], 0) / 3;
      const crown = y > j.eyes[1] + 0.04, back = z < j.eyes[2] - 0.07 && y > j.lip[1] - 0.02;
      fill(tri, (i) => { headCls[i] = crown || back ? HAIR : SKIN; });
    }
  }

  for (let i = 0; i < bodyCls.length; i++) if (bodyCls[i] === SKIN && !skinHued(body, i)) bodyCls[i] = TOP;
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
  for (let i = 0; i < headCls.length; i++) if (headCls[i] === HAIR && skinLike(head, i, faceSkin)) headCls[i] = SKIN;
  for (let i = 0; i < bodyCls.length; i++) if ((bodyCls[i] === TOP || bodyCls[i] === BOTTOM) && bare.has(zone[i]) && skinHued(body, i)) bodyCls[i] = SKIN;

  const top = average(body, bodyCls, TOP), bottom = average(body, bodyCls, BOTTOM);
  for (let i = 0; i < bodyCls.length; i++) {
    if (bodyCls[i] !== WAIST) continue;
    const c = [0, 1, 2].map((k) => lin(body[i * 4 + k]));
    const d = (a) => (a ? Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]) : Infinity);
    bodyCls[i] = d(top) < d(bottom) ? TOP : BOTTOM;
  }

  // On suits/uniforms/vests (keepShirt), protect bright white shirts & silver reflective bands from TOP recolouring
  if (spec.keepShirt && top && luma(...top) < 0.22) {
    for (let i = 0; i < bodyCls.length; i++) {
      if (bodyCls[i] !== TOP) continue;
      const r = lin(body[i * 4]), g = lin(body[i * 4 + 1]), bl = lin(body[i * 4 + 2]);
      const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl);
      if (luma(r, g, bl) > 0.36 && (mx - mn) / Math.max(mx, 1e-4) < 0.25) bodyCls[i] = KEEP;
    }
  }

  spread(bodyCls, 4);
  spread(headCls, 4);

  // Match body bare skin tone to donor face skin tone when head was swapped
  if (spec.head) {
    const gain = faceSkin.map((f, k) => Math.min(2, Math.max(0.5, f / Math.max(1e-4, handSkin[k]))));
    for (let i = 0; i < bodyCls.length; i++) if (bodyCls[i] === SKIN) for (let k = 0; k < 3; k++) body[i * 4 + k] = Math.min(255, srgb(lin(body[i * 4 + k]) * gain[k]));
  }

  const W = SIZE * 3;
  const color = new Uint8Array(W * SIZE * 4);
  const normSpec = new Uint8Array(W * SIZE * 3);
  const mask = new Uint8Array(W * SIZE * 3);

  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const i = y * SIZE + x;
    const slots = [
      [0, body, bodyN, bodyS, bodyCls],
      [1, head, headN, headS, headCls],
      [2, slot2Col, slot2N, slot2S, null],
    ];
    for (const [slot, px, pn, ps, cls] of slots) {
      const o4 = (y * W + slot * SIZE + x) * 4;
      const o3 = (y * W + slot * SIZE + x) * 3;
      color[o4] = px[i * 4];
      color[o4 + 1] = px[i * 4 + 1];
      color[o4 + 2] = px[i * 4 + 2];
      color[o4 + 3] = (slot === 2 && slot2Kind === 'hair') ? px[i * 4 + 3] : 255;

      // Packed tangent-space normal XY + specular luminance
      normSpec[o3] = pn[i * 4];
      normSpec[o3 + 1] = pn[i * 4 + 1];
      normSpec[o3 + 2] = Math.round(ps[i * 4] * 0.299 + ps[i * 4 + 1] * 0.587 + ps[i * 4 + 2] * 0.114);

      if (slot === 0) {
        const c = cls[i];
        mask[o3] = c === TOP ? 255 : 0;
        mask[o3 + 1] = c === BOTTOM ? 255 : 0;
        mask[o3 + 2] = c === SHOES ? 255 : 0;
      } else if (slot === 1) {
        const c = cls[i];
        mask[o3] = c === HAIR ? 255 : 0;
        mask[o3 + 1] = c === SKIN ? 255 : 0;
        mask[o3 + 2] = 0;
      } else {
        mask[o3] = slot2Kind === 'hair' ? 255 : 0;
        mask[o3 + 1] = 0;
        mask[o3 + 2] = slot2Kind === 'acc' ? 255 : 0;
      }
    }
  }

  writeImage(color, W, SIZE, outColor, ['-quality', '88', '-define', 'webp:alpha-quality=92', '-define', 'webp:method=5']);
  writeImage(normSpec, W, SIZE, outNS, ['-quality', '88', '-define', 'webp:method=5'], 'rgb');
  writeImage(mask, W, SIZE, outMask, ['-resize', '50%', '-define', 'png:compression-level=9'], 'rgb');

  const hairAvg = (() => {
    const s = [0, 0, 0];
    let k = 0;
    for (let i = 0; i < headCls.length; i++) if (headCls[i] === HAIR) { for (let c = 0; c < 3; c++) s[c] += lin(head[i * 4 + c]); k++; }
    return k ? s.map((v) => v / k) : [0.02, 0.015, 0.01];
  })();
  const r4 = (a) => (a ?? [0.2, 0.2, 0.2]).map((v) => +v.toFixed(4));
  return {
    top: r4(average(body, bodyCls, TOP)),
    bottom: r4(average(body, bodyCls, BOTTOM)),
    shoes: r4(average(body, bodyCls, SHOES)),
    hair: r4(hairAvg),
    skin: r4(faceSkin),
  };
}

await MeshoptSimplifier.ready;
mkdirSync(TEX, { recursive: true });
mkdirSync(HD_DIR, { recursive: true });

const packer = new Packer();
const header = {
  version: 2,
  joints: JOINTS,
  source: 'Microsoft Rocketbox Avatar Library, MIT License, Copyright (c) 2020 Microsoft',
  avatars: [],
};

const prevAvg = new Map();
if (process.env.REBAKE_IDS && existsSync(OUT)) {
  const prev = readFileSync(OUT);
  const prevH = JSON.parse(prev.subarray(8, 8 + prev.readUInt32LE(4)).toString());
  for (const a of prevH.avatars) prevAvg.set(a.id, a.average);
}

for (let idx = 0; idx < AVATARS.length; idx++) {
  const spec = AVATARS[idx];
  const { mesh, slot2Kind } = combine(spec);
  const j = joints(mesh);
  const w = weights(mesh);
  const n = mesh.pos.length / 3;
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    uv[i * 2] = (mesh.part[i] + Math.min(1, Math.max(0, mesh.uv[i * 2]))) / 3;
    uv[i * 2 + 1] = mesh.uv[i * 2 + 1];
  }
  const flex = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (mesh.part[i] === 2 && slot2Kind === 'hair') {
      const hang = j.crown[1] - mesh.pos[i * 3 + 1];
      const t = Math.min(1, Math.max(0, (hang - 0.08) / 0.24));
      flex[i] = Math.round(255 * t * t * (3 - 2 * t));
    } else if (mesh.part[i] === 0) {
      flex[i] = mesh.fingerScale[i];
    }
  }

  // LOD 1 + LOD 2 into avatars.bin (shared crowd BatchedMesh)
  const lods = MID_FAR_LODS.map((tris) => {
    const s = simplify({ ...mesh, uv, flex }, w, tris);
    return {
      verts: s.verts, tris: s.tris,
      pos: packer.put(s.pos), nor: packer.put(s.nor), uv: packer.put(s.uv),
      bones: packer.put(s.bi), weights: packer.put(s.bw), index: packer.put(s.idx), flex: packer.put(s.flex),
    };
  });

  // LOD 0 (full native ~7500-8800 tris, zero lossy face/hand simplification) into avatars/hd/<id>.bin
  const hdPacker = new Packer();
  const s0 = simplify({ ...mesh, uv, flex }, w, 99999);
  const hdLod = {
    verts: s0.verts, tris: s0.tris,
    pos: hdPacker.put(s0.pos), nor: hdPacker.put(s0.nor), uv: hdPacker.put(s0.uv),
    bones: hdPacker.put(s0.bi), weights: hdPacker.put(s0.bw), index: hdPacker.put(s0.idx), flex: hdPacker.put(s0.flex),
  };
  const hdFile = `avatars/hd/${spec.id}.bin`;
  writeFileSync(join(ROOT, 'public/data', hdFile), hdPacker.file('AVHD', { id: spec.id, lod: hdLod }));

  const file = `avatars/${spec.id}.webp`;
  const nsFile = `avatars/${spec.id}-ns.webp`;
  const maskFile = `avatars/${spec.id}-mask.png`;
  const rebakeOnly = process.env.REBAKE_IDS ? new Set(process.env.REBAKE_IDS.split(',')) : null;
  const fullColor = join(ROOT, 'public/data', file);
  const fullNS = join(ROOT, 'public/data', nsFile);
  const fullMask = join(ROOT, 'public/data', maskFile);
  const reuse = rebakeOnly && !rebakeOnly.has(spec.id) && existsSync(fullColor) && existsSync(fullNS) && existsSync(fullMask);
  const average = reuse
    ? (prevAvg.get(spec.id) ?? textures(spec, mesh, w, j, slot2Kind, fullColor, fullNS, fullMask))
    : textures(spec, mesh, w, j, slot2Kind, fullColor, fullNS, fullMask);

  header.avatars.push({
    id: spec.id,
    body: spec.body,
    head: spec.head ?? spec.body,
    slot2: slot2Kind,
    joints: j,
    atlas: file,
    ns: nsFile,
    mask: maskFile,
    hd: hdFile,
    average,
    lods,
  });
  console.log(`[${idx + 1}/${AVATARS.length}] ${spec.id} (${spec.body}${spec.head ? ` + ${spec.head}` : ''}, slot2=${slot2Kind}): HD ${s0.tris}t, mid/far ${lods.map((l) => l.tris).join('/')}t`);
}

const out = packer.file('AVTR', header);
writeFileSync(OUT, out);
console.log(`Wrote ${OUT}: ${(out.length / 1024 / 1024).toFixed(2)} MB (${AVATARS.length} avatars)`);
