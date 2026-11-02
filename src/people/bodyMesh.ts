import * as THREE from 'three';
import { BODY, SHIN, THIGH } from './body';

// The people's bodies as one continuous, skinned mesh each (ISSUES P15): the shape of a man and a
// woman from the Rocketbox avatars, baked small by scripts/bake-body.mjs into public/data/body.bin.
// Here each is fitted to the figures (their legs, as long as the figures' so they ride, sit and
// walk as before; the rest at 0.96 of the avatar's size), split into the regions the figures'
// painted textures cover (torso, upper arm, forearm, hand, thigh, shin, foot, neck, head), each
// with texture coordinates laid out as the old parts had them, so the clothes and faces painted
// for those parts go on the body as they are. figures.ts draws them, skinned to the 15 joints.

/** The regions of a body, each painted from its own tile (figures.ts writes a figure's paint per region). */
export const REGION = { torso: 0, upper: 1, fore: 2, hand: 3, thigh: 4, shin: 5, foot: 6, neck: 7, head: 8 } as const;
export const REGIONS = 9;

/** The figures' joints (mocap.ts order). */
const JOINTS = ['hips', 'chest', 'head', 'upperL', 'foreL', 'handL', 'upperR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
const J = Object.fromEntries(JOINTS.map((j, i) => [j, i])) as Record<string, number>;

/** The avatars' size in the game. */
const FIT = 0.96;

type V = [number, number, number];

/** Where a body's joints are once fitted, about the feet (m), as the figures' rig needs them. */
export interface BodyDims {
  /** The left shoulder joint relative to the hip joint (x out, y up, z forward). */
  shoulder: THREE.Vector3;
  upLen: number;
  foLen: number;
  hipX: number;
  /** The middle of the skull relative to the hip joint, and its half size (x across, y up, z front to back). */
  head: THREE.Vector3;
  skull: THREE.Vector3;
  /** Top of the torso's texture (the base of the neck), above the hip joint. */
  neckTop: number;
}

export interface BodyShape {
  dims: BodyDims;
  /** Near and far. */
  lods: THREE.BufferGeometry[];
  /** Each joint's bind frame, inverted: a figure's joint frame times this moves the body's vertices. */
  bindInverse: THREE.Matrix4[];
  /** Which way each palm faces in its hand joint's own frame (left, right; an avatar's, ISSUES P44). */
  palm?: [THREE.Vector3, THREE.Vector3];
}

/** A baked level of detail; `uv`, an avatar's own texture coordinates (bake-avatars.mjs). */
interface Lod { verts: number; tris: number; pos: number; nor: number; bones: number; weights: number; index: number; uv?: number; flex?: number }
interface Raw { name: string; joints: Record<string, V>; lods: Lod[] }

let bodies: Record<string, BodyShape> | null = null;

/** The bodies, once loaded (null before, or if the file is missing). */
export const bodyShapes = (): Record<string, BodyShape> | null => bodies;

/** A Rocketbox avatar in its own clothes, face and hair (bake-avatars.mjs), fitted as the bodies are. */
export interface AvatarShape extends BodyShape {
  id: string;
  /** The Rocketbox avatar whose head (face and hair) it has. */
  head: string;
  /** Its texture (body, head and hair side by side), and the mask of what's worn where (bake-avatars.mjs). */
  atlas: THREE.Texture;
  mask: THREE.Texture;
  /** The average colour (linear) of the top, the bottom, the shoes and the hair, which they're recoloured about. */
  average: Record<'top' | 'bottom' | 'shoes' | 'hair', [number, number, number]>;
}

let avatars: Record<string, AvatarShape> | null = null;

/** The avatars, once loaded (null before, or if they're missing). */
export const avatarShapes = (): Record<string, AvatarShape> | null => avatars;

/**
 * Every avatar's texture and mask on one sheet (COLS across), and each avatar's levels of detail
 * with their texture coordinates moved onto it and the avatar's place (`aAvatar`), so a crowd of
 * all kinds is one draw call (figures.ts AvatarBatch, ISSUES F9).
 */
export interface AvatarSheet {
  atlas: THREE.Texture;
  mask: THREE.Texture;
  cols: number;
  /** Each avatar's place on the sheet, and its levels of detail moved onto it. */
  order: string[];
  lods: Record<string, THREE.BufferGeometry[]>;
  /** Each avatar's average colours (avatarMaterial's uAvg), four per avatar in sheet order. */
  average: THREE.Vector4[];
}

let sheet: AvatarSheet | null = null;

/** The avatars' sheet, once loaded. */
export const avatarSheet = (): AvatarSheet | null => sheet;

const SHEET_COLS = 2;

/** Lays the avatars' textures and masks out on a sheet, `cell` px a texture (three across), by drawing them. */
async function makeSheet(shapes: AvatarShape[]): Promise<AvatarSheet> {
  const cols = SHEET_COLS, rows = Math.ceil(shapes.length / cols);
  const draw = async (pick: (s: AvatarShape) => THREE.Texture, w: number, h: number, colour: boolean) => {
    const canvas = document.createElement('canvas');
    canvas.width = w * cols;
    canvas.height = h * rows;
    const g = canvas.getContext('2d')!;
    shapes.forEach((s, i) => g.drawImage(pick(s).image as CanvasImageSource, (i % cols) * w, Math.floor(i / cols) * h, w, h));
    // Kept as a bitmap (not the canvas, which would hold another copy in memory), upside down as WebGL wants it.
    const bitmap = await createImageBitmap(canvas, { imageOrientation: 'flipY' });
    canvas.width = canvas.height = 1;
    const t = new THREE.Texture(bitmap);
    t.flipY = false;
    // Once on the graphics card the pixels aren't needed here (some 75 MB for the two, ISSUES F10).
    t.onUpdate = () => {
      (t as { image: unknown }).image = { width: 1, height: 1, data: new Uint8Array(4) };
      bitmap.close();
      t.onUpdate = null;
    };
    if (colour) {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
    }
    t.needsUpdate = true;
    return t;
  };
  const [atlas, mask] = await Promise.all([draw((s) => s.atlas, 1536, 512, true), draw((s) => s.mask, 768, 256, false)]);
  return layoutSheet(shapes, atlas, mask);
}

/** The sheet's bookkeeping over its textures (drawn here, or baked as KTX2 by scripts/bake-ktx2.mjs in the same layout). */
function layoutSheet(shapes: AvatarShape[], atlas: THREE.Texture, mask: THREE.Texture): AvatarSheet {
  const cols = SHEET_COLS, rows = Math.ceil(shapes.length / cols);
  const lods: Record<string, THREE.BufferGeometry[]> = {};
  const average: THREE.Vector4[] = [];
  shapes.forEach((s, i) => {
    const col = i % cols, row = Math.floor(i / cols);
    lods[s.id] = s.lods.map((g0) => {
      const g = g0.clone();
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (col + uv.getX(k)) / cols, 1 - (row + 1 - uv.getY(k)) / rows);
      g.setAttribute('aAvatar', new THREE.Float32BufferAttribute(new Float32Array(uv.count).fill(i), 1));
      return g;
    });
    for (const k of ['top', 'bottom', 'shoes', 'hair'] as const) {
      const [r, gg, b] = s.average[k];
      average.push(new THREE.Vector4(r, gg, b, 0.2126 * r + 0.7152 * gg + 0.0722 * b));
    }
  });
  return { atlas, mask, cols, order: shapes.map((s) => s.id), lods, average };
}

/** The player's avatar (avatars.ts `hero`): the one drawn up close at a sharper texture of its own, so the one baked on its own (bake-ktx2.mjs). */
const HERO_AVATAR = 'm10';

/** Compressed textures (KTX2, ISSUES F20): a loader ready to transcode for this card, or null to load the WebP/PNG files. */
export type TextureSource = Promise<{ loadAsync(url: string): Promise<THREE.Texture> } | null>;

/** A 1×1 stand-in for the textures an avatar needs only on the sheet (its own are not loaded with the KTX2 sheet). */
function blank(): THREE.Texture {
  const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

/** Loads public/data/avatars.bin and the avatars' textures, and fits them to the figures as the bodies are. */
export async function loadAvatars(base = `${import.meta.env.BASE_URL}data/`, ktx2: TextureSource = Promise.resolve(null)): Promise<void> {
  const buf = await (await fetch(`${base}avatars.bin`)).arrayBuffer();
  // The compressed sheet and the hero's own texture, when the loader is there and the files load (ISSUES F20):
  // a quarter of the card memory and no decoding of twenty pictures here; otherwise the WebP/PNG files, as before.
  let compressed: { atlas: THREE.Texture; mask: THREE.Texture; heroAtlas: THREE.Texture; heroMask: THREE.Texture } | null = null;
  const k = await ktx2.catch(() => null);
  if (k) {
    try {
      const [atlas, mask, heroAtlas, heroMask] = await Promise.all(['sheet', 'sheet-mask', HERO_AVATAR, `${HERO_AVATAR}-mask`].map((n) => k.loadAsync(`${base}avatars/${n}.ktx2`)));
      for (const t of [atlas, heroAtlas]) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; }
      for (const t of [mask, heroMask]) t.colorSpace = THREE.NoColorSpace;
      compressed = { atlas, mask, heroAtlas, heroMask };
    } catch (e) {
      console.warn('avatars: KTX2 textures not loaded, using the WebP ones', e);
    }
  }
  const view = new DataView(buf);
  if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'AVTR') throw new Error('avatars: not an avatar file');
  const len = view.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len))) as { avatars: (Raw & { id: string; head: string; atlas: string; mask: string; average: AvatarShape['average'] })[] };
  const start = 8 + len + ((4 - ((8 + len) % 4)) % 4);
  const loader = new THREE.TextureLoader();
  const out: Record<string, AvatarShape> = {};
  await Promise.all(header.avatars.map(async (raw) => {
    let atlas: THREE.Texture, mask: THREE.Texture;
    if (compressed && raw.id === HERO_AVATAR) ({ heroAtlas: atlas, heroMask: mask } = compressed);
    else if (compressed) [atlas, mask] = [blank(), blank()];
    else {
      [atlas, mask] = await Promise.all([loader.loadAsync(`${base}${raw.atlas}`), loader.loadAsync(`${base}${raw.mask}`)]);
      atlas.colorSpace = THREE.SRGBColorSpace;
      atlas.anisotropy = 4;
    }
    out[raw.id] = { ...fit({ ...raw, name: raw.id }, buf, start, false, true), id: raw.id, head: raw.head, atlas, mask, average: raw.average };
  }));
  avatars = out;
  const shapes = header.avatars.map((a) => out[a.id]);
  sheet = compressed ? layoutSheet(shapes, compressed.atlas, compressed.mask) : await makeSheet(shapes);
  console.info(`[avatars] ${compressed ? 'KTX2' : 'WebP'} textures`);
}

/** Loads public/data/body.bin and fits the bodies (man 'm', woman 'f', man with a belly 'b'). */
export async function loadBodies(url = `${import.meta.env.BASE_URL}data/body.bin`): Promise<void> {
  const buf = await (await fetch(url)).arrayBuffer();
  const view = new DataView(buf);
  if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'BODY') throw new Error('body: not a body file');
  const len = view.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len))) as { bodies: Raw[] };
  const base = 8 + len + ((4 - ((8 + len) % 4)) % 4);
  const out: Record<string, BodyShape> = {};
  for (const raw of header.bodies) {
    out[raw.name] = fit(raw, buf, base, false);
    if (raw.name === 'm') out.b = fit(raw, buf, base, true);
  }
  bodies = out;
}

const v3 = (a: V) => new THREE.Vector3(a[0], a[1], a[2]);

function fit(raw: Raw, buf: ArrayBuffer, base: number, belly: boolean, textured = false): BodyShape {
  const j = raw.joints;
  // The upper body scaled and lifted so its hips are at the figures' hip height.
  const lift = BODY.hipY - j.hips[1] * FIT;
  const up = (a: V) => v3(a).multiplyScalar(FIT).add(new THREE.Vector3(0, lift, 0));
  const hips = up(j.hips);
  // Legs: the avatar's hip joints, the thigh and shin as long as the figures', in the avatar's directions.
  const legs = (['L', 'R'] as const).map((s) => {
    const hip = up(j['thigh' + s]);
    hip.y = BODY.hipY;
    const k0 = v3(j['thigh' + s]).multiplyScalar(FIT), k1 = v3(j['shin' + s]).multiplyScalar(FIT), k2 = v3(j['foot' + s]).multiplyScalar(FIT);
    const dThigh = k1.clone().sub(k0), lThigh = dThigh.length();
    const dShin = k2.clone().sub(k1), lShin = dShin.length();
    dThigh.divideScalar(lThigh);
    dShin.divideScalar(lShin);
    const knee = hip.clone().addScaledVector(dThigh, THIGH);
    const ankle = knee.clone().addScaledVector(dShin, SHIN);
    return { hip, knee, ankle, k0, k1, k2, dThigh, dShin, lThigh, lShin };
  });
  // Where each joint is in the bind pose, and which way its bone points (down its -y).
  const at: THREE.Vector3[] = [];
  const dir: (THREE.Vector3 | null)[] = [];
  at[J.hips] = hips.clone(); at[J.chest] = hips.clone(); dir[J.hips] = dir[J.chest] = null;
  // The head joint at the middle of the skull.
  const crown = up(j.crown), chin = up(j.chin), back = up(j.back), front = up(j.front), side = up(j.side);
  const head = new THREE.Vector3(0, (crown.y + chin.y) / 2, (back.z + front.z) / 2);
  at[J.head] = head; dir[J.head] = null;
  for (const s of ['L', 'R']) {
    const sh = up(j['upper' + s]), el = up(j['fore' + s]), wr = up(j['hand' + s]), fi = up(j['fingers' + s]);
    at[J['upper' + s]] = sh; dir[J['upper' + s]] = el.clone().sub(sh).normalize();
    at[J['fore' + s]] = el; dir[J['fore' + s]] = wr.clone().sub(el).normalize();
    at[J['hand' + s]] = wr; dir[J['hand' + s]] = fi.clone().sub(wr).normalize();
  }
  legs.forEach((l, i) => {
    const s = i ? 'R' : 'L';
    at[J['thigh' + s]] = l.hip; dir[J['thigh' + s]] = l.dThigh;
    at[J['shin' + s]] = l.knee; dir[J['shin' + s]] = l.dShin;
    at[J['foot' + s]] = l.ankle; dir[J['foot' + s]] = null;
  });
  const down = new THREE.Vector3(0, -1, 0);
  const bind = at.map((p, b) => {
    const q = dir[b] ? new THREE.Quaternion().setFromUnitVectors(down, dir[b]!) : new THREE.Quaternion();
    return new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1));
  });
  const bindInverse = bind.map((m) => m.clone().invert());

  const shL = at[J.upperL].clone().sub(hips);
  const skull = new THREE.Vector3(side.x, (crown.y - chin.y) / 2, (front.z - back.z) / 2);
  const dims: BodyDims = {
    shoulder: shL,
    upLen: at[J.foreL].distanceTo(at[J.upperL]),
    foLen: at[J.handL].distanceTo(at[J.foreL]),
    hipX: Math.abs(legs[0].hip.x),
    head: head.clone().sub(hips),
    skull,
    neckTop: up(j.neck).y - hips.y + 0.02,
  };

  /** A vertex of the avatar moved to the fitted body, by its weight on each joint. */
  const move = (p: THREE.Vector3, b: number, out: THREE.Vector3) => {
    const name = JOINTS[b];
    const leg = legs[name.endsWith('R') ? 1 : 0];
    const s = p.clone().multiplyScalar(FIT);
    if (name.startsWith('thigh')) {
      const local = s.sub(leg.k0), a = local.dot(leg.dThigh);
      return out.copy(leg.hip).add(local).addScaledVector(leg.dThigh, a * (THIGH / leg.lThigh - 1));
    }
    if (name.startsWith('shin')) {
      const local = s.sub(leg.k1), a = local.dot(leg.dShin);
      return out.copy(leg.knee).add(local).addScaledVector(leg.dShin, a * (SHIN / leg.lShin - 1));
    }
    if (name.startsWith('foot')) {
      // Squashed to the figures' ankle height, the sole kept on the ground.
      const k = leg.ankle.y / leg.k2.y;
      return out.set(s.x - leg.k2.x + leg.ankle.x, s.y * k, s.z - leg.k2.z + leg.ankle.z);
    }
    return out.copy(s).add(new THREE.Vector3(0, lift, 0));
  };

  // The knuckles (the middle finger's base) of each hand, for curling the fingers into a fist.
  const hands: Hand[] = (['L', 'R'] as const).map((s) => ({ bone: J['hand' + s], wrist: at[J['hand' + s]], dir: dir[J['hand' + s]]!, knuckle: up(j['fingers' + s]), side: s === 'L' ? 1 : -1, body: hips.x }));
  const palm: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  const lods = raw.lods.map((l) => (textured ? buildTextured(l, buf, base, move, hands, palm) : build(l, buf, base, move, bindInverse, at, dir, dims, legs, belly)));
  // Into the hand joints' frames.
  palm.forEach((n, i) => n.transformDirection(bindInverse[hands[i].bone]));
  return { dims, lods, bindInverse, palm };
}

type Mover = (p: THREE.Vector3, b: number, out: THREE.Vector3) => THREE.Vector3;

/** A hand as fitted: its joint, the wrist and the way the hand points, the knuckles, which side (1 left), the body's middle (x). */
interface Hand { bone: number; wrist: THREE.Vector3; dir: THREE.Vector3; knuckle: THREE.Vector3; side: number; body: number }

/** How tight the fingers curl into a fist (m): they roll round a circle this wide past the knuckles. */
const FIST_R = 0.015;

/**
 * Each vertex's move into a fist (ISSUES P44): where the fingers past the knuckles go rolled up
 * towards the palm round a circle of FIST_R, as an offset (xyz, w the hand: 1 left, -1 right, 0
 * none), and its normal's turn (an offset too). The palm's side is the one the hand's thinnest
 * across faces nearer the body or down (the bind pose's palms face in or down). `palm` gets which
 * way each palm faces (the bind pose's frame).
 */
function fistOffsets(pos: Float32Array, nor: Float32Array, bones: Float32Array, weights: Float32Array, hands: Hand[], palm: THREE.Vector3[]): { fist: Float32Array; fistN: Float32Array } {
  const n = pos.length / 3, fist = new Float32Array(n * 4), fistN = new Float32Array(n * 3);
  const P = new THREE.Vector3(), N = new THREE.Vector3(), rel = new THREE.Vector3();
  hands.forEach((h, hi) => {
    const d = h.dir, k = h.knuckle.clone().sub(h.wrist).dot(d), K = h.wrist.clone().addScaledVector(d, k);
    const handW = (i: number) => {
      let w = 0;
      for (let c = 0; c < 4; c++) if (Math.round(bones[i * 4 + c]) === h.bone) w += weights[i * 4 + c];
      return w;
    };
    // The fingers: across the hand they spread widest, through it they're thinnest.
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    e1.set(d.y, -d.x, 0);
    if (e1.lengthSq() < 1e-4) e1.set(0, d.z, -d.y);
    e1.normalize();
    e2.crossVectors(d, e1).normalize();
    let sxx = 0, sxy = 0, syy = 0, cnt = 0;
    const fingers: number[] = [];
    for (let i = 0; i < n; i++) {
      if (handW(i) < 0.5) continue;
      rel.fromArray(pos, i * 3).sub(K);
      if (rel.dot(d) <= 0) continue;
      fingers.push(i);
      const x = rel.dot(e1), y = rel.dot(e2);
      sxx += x * x; sxy += x * y; syy += y * y; cnt++;
    }
    if (cnt < 4) return;
    // The thinnest way through: the smaller eigenvector of the spread.
    const tr = sxx + syy, det = sxx * syy - sxy * sxy, small = tr / 2 - Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
    const nv = Math.abs(sxy) > 1e-9 ? new THREE.Vector3().addScaledVector(e1, sxy).addScaledVector(e2, small - sxx) : sxx < syy ? e1.clone() : e2.clone();
    nv.normalize();
    // Towards the palm: in towards the body, or down. (The relaxed fingers of every avatar curl a
    // little that way: checked over all 80 hands.)
    if (nv.dot(new THREE.Vector3(-Math.sign(h.wrist.x - h.body) || -h.side, -1, 0)) < 0) nv.negate();
    const a = new THREE.Vector3().crossVectors(nv, d).normalize();
    palm[hi].copy(nv);
    let mid = 0;
    for (const i of fingers) mid += rel.fromArray(pos, i * 3).sub(K).dot(nv);
    mid /= fingers.length;
    for (const i of fingers) {
      P.fromArray(pos, i * 3);
      rel.copy(P).sub(K);
      const s = rel.dot(d), t = rel.dot(nv) - mid, w = rel.dot(a), th = s / FIST_R, c = Math.cos(th), sn = Math.sin(th);
      // Rolled onto the circle: centred FIST_R on the palm's side of the fingers' middle.
      const q = K.clone().addScaledVector(nv, mid + FIST_R).addScaledVector(nv, -(FIST_R - t) * c).addScaledVector(d, (FIST_R - t) * sn).addScaledVector(a, w);
      const hw = Math.min(1, handW(i));
      fist[i * 4] = (q.x - P.x) * hw;
      fist[i * 4 + 1] = (q.y - P.y) * hw;
      fist[i * 4 + 2] = (q.z - P.z) * hw;
      fist[i * 4 + 3] = h.side;
      // The normal turned as the finger is: along it towards the palm.
      N.fromArray(nor, i * 3);
      const nd = N.dot(d), nn = N.dot(nv), na = N.dot(a);
      const turned = new THREE.Vector3().addScaledVector(a, na).addScaledVector(d, nd * c - nn * sn).addScaledVector(nv, nd * sn + nn * c);
      fistN[i * 3] = (turned.x - N.x) * hw;
      fistN[i * 3 + 1] = (turned.y - N.y) * hw;
      fistN[i * 3 + 2] = (turned.z - N.z) * hw;
    }
  });
  return { fist, fistN };
}

/** Fitted vertices of a baked level of detail. */
function fittedPositions(l: Lod, buf: ArrayBuffer, base: number, move: Mover): Float32Array {
  const pos = new Float32Array(buf, base + l.pos, l.verts * 3);
  const bi = new Uint8Array(buf, base + l.bones, l.verts * 4);
  const bw = new Uint8Array(buf, base + l.weights, l.verts * 4);
  const out = new Float32Array(l.verts * 3);
  const p = new THREE.Vector3(), o = new THREE.Vector3(), sum = new THREE.Vector3();
  for (let i = 0; i < l.verts; i++) {
    p.fromArray(pos, i * 3);
    sum.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = bw[i * 4 + k] / 255;
      if (w > 0) sum.addScaledVector(move(p, bi[i * 4 + k], o), w);
    }
    out.set([sum.x, sum.y, sum.z], i * 3);
  }
  return out;
}

/** An avatar's level of detail as it is: fitted, with its own texture coordinates. */
function buildTextured(l: Lod, buf: ArrayBuffer, base: number, move: Mover, hands: Hand[], palm: THREE.Vector3[]): THREE.BufferGeometry {
  const nor = new Int8Array(buf, base + l.nor, l.verts * 4);
  const uv = new Uint16Array(buf, base + l.uv!, l.verts * 2);
  const bi = new Uint8Array(buf, base + l.bones, l.verts * 4);
  const bw = new Uint8Array(buf, base + l.weights, l.verts * 4);
  const normals = new Float32Array(l.verts * 3), uvs = new Float32Array(l.verts * 2), bones = new Float32Array(l.verts * 4), weights = new Float32Array(l.verts * 4);
  for (let i = 0; i < l.verts; i++) {
    for (let k = 0; k < 3; k++) normals[i * 3 + k] = nor[i * 4 + k] / 127;
    uvs[i * 2] = uv[i * 2] / 65535;
    uvs[i * 2 + 1] = uv[i * 2 + 1] / 65535;
    for (let k = 0; k < 4; k++) { bones[i * 4 + k] = bi[i * 4 + k]; weights[i * 4 + k] = bw[i * 4 + k] / 255; }
  }
  const g = new THREE.BufferGeometry();
  const pos = fittedPositions(l, buf, base, move);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // The fingers curled into a fist, as far as figures.ts says (ISSUES P44).
  const { fist, fistN } = fistOffsets(pos, normals, bones, weights, hands, palm);
  g.setAttribute('aFist', new THREE.Float32BufferAttribute(fist, 4));
  g.setAttribute('aFistN', new THREE.Float32BufferAttribute(fistN, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aBones', new THREE.Float32BufferAttribute(bones, 4));
  g.setAttribute('aWeights', new THREE.Float32BufferAttribute(weights, 4));
  // How freely the hair swings (figures.ts sways it).
  const flex = new Float32Array(l.verts);
  if (l.flex !== undefined) new Uint8Array(buf, base + l.flex, l.verts).forEach((f, i) => (flex[i] = f / 255));
  g.setAttribute('aFlex', new THREE.Float32BufferAttribute(flex, 1));
  g.setIndex(new THREE.Uint16BufferAttribute(new Uint16Array(buf, base + l.index, l.tris * 3), 1));
  return g;
}

function build(l: Lod, buf: ArrayBuffer, base: number, move: Mover, bindInverse: THREE.Matrix4[], at: THREE.Vector3[], dir: (THREE.Vector3 | null)[], dims: BodyDims, legs: { hip: THREE.Vector3 }[], belly: boolean): THREE.BufferGeometry {
  const nor = new Int8Array(buf, base + l.nor, l.verts * 4);
  const bi = new Uint8Array(buf, base + l.bones, l.verts * 4);
  const bw = new Uint8Array(buf, base + l.weights, l.verts * 4);
  const idx = new Uint16Array(buf, base + l.index, l.tris * 3);
  const p = new THREE.Vector3();
  const fitted = fittedPositions(l, buf, base, move);
  const hips = at[J.hips];
  if (belly) {
    // A beer belly (as the old torso_b): the front of the belly pushed out.
    for (let i = 0; i < l.verts; i++) {
      const y = fitted[i * 3 + 1] - hips.y, z = fitted[i * 3 + 2] - hips.z;
      const onTrunk = bw[i * 4] > 0 && (bi[i * 4] === J.hips || bi[i * 4] === J.chest);
      if (onTrunk && z > 0) fitted[i * 3 + 2] += 0.045 * Math.exp(-(((y - 0.2) / 0.13) ** 2)) * Math.min(1, z / 0.1);
    }
  }
  // Each triangle's region: the joint most of its weight is on.
  const regionOf = (b: number): number => {
    const name = JOINTS[b];
    // The neck too: above the torso's texture the shader paints skin (a clean line at the collar).
    if (name === 'hips' || name === 'chest') return REGION.torso;
    if (name === 'head') return REGION.head;
    return REGION[name.slice(0, -1) as keyof typeof REGION];
  };
  const tri = new Float32Array(JOINTS.length);
  // Texture coordinates for a vertex in a region (u round, v along, as the old parts had them).
  const local = new THREE.Vector3(), q = new THREE.Quaternion(), down = new THREE.Vector3(0, -1, 0);
  const uvOf = (i: number, region: number, b: number): [number, number] => {
    p.fromArray(fitted, i * 3);
    switch (region) {
      case REGION.torso: {
        // As torsoGeometry: u 0.5 at the chest, round from the back; v from 0.1 m below the hip joint to the base of the neck.
        local.copy(p).sub(hips);
        return [(Math.atan2(local.x, local.z) + Math.PI) / (Math.PI * 2), (local.y + 0.1) / (dims.neckTop + 0.1)];
      }
      case REGION.head: {
        // As headGeometry's sphere: the face at u 0.25, v down from the crown; stretched across so the
        // painted features (laid out for the old, wider head) land on the eyes, nose and mouth.
        local.copy(p).sub(at[J.head]);
        const X = local.x / (dims.skull.x * HEAD_U), Y = local.y / dims.skull.y, Z = local.z / dims.skull.z;
        const r = Math.hypot(X, Y, Z) || 1;
        let u = Math.atan2(Z, -X) / (Math.PI * 2);
        if (u < 0) u += 1;
        return [u, 1 - Math.acos(THREE.MathUtils.clamp(Y / r, -1, 1)) / Math.PI];
      }
      case REGION.upper: case REGION.fore: case REGION.thigh: case REGION.shin: {
        // As a limb hanging from its joint: u round from the front, v 1 at the joint to 0 at the next.
        const d = dir[b]!;
        q.setFromUnitVectors(d, down);
        local.copy(p).sub(at[b]).applyQuaternion(q);
        const len = region === REGION.upper ? dims.upLen : region === REGION.fore ? dims.foLen : region === REGION.thigh ? THIGH : SHIN;
        let u = Math.atan2(local.x, local.z) / (Math.PI * 2);
        if (u < 0) u += 1;
        return [u, 1 + local.y / len];
      }
      default: return [0.5, 0.5];
    }
  };
  // Split vertices where regions meet and where the texture wraps round.
  const keys = new Map<string, number>();
  const oPos: number[] = [], oNor: number[] = [], oUv: number[] = [], oReg: number[] = [], oBi: number[] = [], oBw: number[] = [], oIdx: number[] = [];
  for (let t = 0; t < l.tris; t++) {
    tri.fill(0);
    for (let k = 0; k < 3; k++) {
      const i = idx[t * 3 + k];
      for (let m = 0; m < 4; m++) tri[bi[i * 4 + m]] += bw[i * 4 + m];
    }
    let b = 0;
    for (let m = 1; m < JOINTS.length; m++) if (tri[m] > tri[b]) b = m;
    // Round the hips the torso's texture goes on down to the tops of the thighs, so the waistband
    // and the shirt's hem are its straight lines rather than the triangles' edges.
    const total = tri.reduce((a, x) => a + x, 0);
    if ((b === J.thighL || b === J.thighR) && (tri[J.hips] + tri[J.chest]) / total >= 0.15) b = J.hips;
    const region = regionOf(b);
    const uvs = [0, 1, 2].map((k) => uvOf(idx[t * 3 + k], region, b));
    const us = uvs.map((uv) => uv[0]);
    const wrap = Math.max(...us) - Math.min(...us) > 0.5;
    for (let k = 0; k < 3; k++) {
      const i = idx[t * 3 + k];
      const lift = wrap && uvs[k][0] < 0.5 ? 1 : 0;
      const key = `${i}:${region}:${b}:${lift}`;
      let n = keys.get(key);
      if (n === undefined) {
        n = oPos.length / 3;
        keys.set(key, n);
        oPos.push(fitted[i * 3], fitted[i * 3 + 1], fitted[i * 3 + 2]);
        oNor.push(nor[i * 4] / 127, nor[i * 4 + 1] / 127, nor[i * 4 + 2] / 127);
        oUv.push(uvs[k][0] + lift, uvs[k][1]);
        oReg.push(region);
        for (let m = 0; m < 4; m++) { oBi.push(bi[i * 4 + m]); oBw.push(bw[i * 4 + m] / 255); }
      }
      oIdx.push(n);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(oPos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(oNor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(oUv, 2));
  g.setAttribute('aRegion', new THREE.Float32BufferAttribute(oReg, 1));
  g.setAttribute('aBones', new THREE.Float32BufferAttribute(oBi, 4));
  g.setAttribute('aWeights', new THREE.Float32BufferAttribute(oBw, 4));
  g.setIndex(oIdx);
  // The belly moved the vertices: their normals again (smoothly, over the split seams).
  if (belly) recomputeNormals(g);
  void bindInverse; void legs;
  return g;
}

/** How much wider than the skull the face texture is spread, so features painted for the old head fit. */
const HEAD_U = 1.35;

/** Smooth normals, averaged over vertices at the same place. */
function recomputeNormals(g: THREE.BufferGeometry): void {
  g.computeVertexNormals();
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
  const sum = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    const v = sum.get(k) ?? sum.set(k, new THREE.Vector3()).get(k)!;
    v.x += nor.getX(i); v.y += nor.getY(i); v.z += nor.getZ(i);
  }
  for (let i = 0; i < pos.count; i++) {
    const v = sum.get(key(i))!.clone().normalize();
    nor.setXYZ(i, v.x, v.y, v.z);
  }
}
