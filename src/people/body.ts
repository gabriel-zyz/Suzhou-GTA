import * as THREE from 'three';

// Geometry for the people in src/people/figures.ts: one standard adult body,
// cut into parts that hang from their joints, plus hair, hats and things
// people carry. Everyone is drawn from these same parts, scaled a little.

/** The standard adult (m). Figures scale this uniformly for height and sideways for build. */
export const BODY = {
  hipY: 0.9,
  torso: 0.52,
  neck: 0.065,
  head: 0.114,
  headScale: [0.94, 1.1, 1.0] as const,
  shoulder: 0.205,
  hip: 0.148,
  legR: 0.074,
  armR: 0.044,
  upLen: 0.32,
  foLen: 0.272,
  footH: 0.07,
};
export const THIGH = (BODY.hipY - BODY.footH) / 2;
export const SHIN = THIGH;
export const SHOULDER_Y = BODY.torso * 0.9 - BODY.armR * 0.2;
export const HEAD_Y = BODY.torso + BODY.neck + BODY.head * BODY.headScale[1];

/** Segment counts for one level of detail. */
export interface Detail {
  torso: number;
  head: [number, number];
  limb: number;
  /** Elbow and knee balls, ears, separate soles: only up close. */
  fine: boolean;
}
// Low-poly on purpose (docs/art-style.html): a ten-sided body and a twelve-sided head, the
// folds, muscles and faces painted on. Far away even fewer.
export const NEAR: Detail = { torso: 10, head: [12, 8], limb: 8, fine: true };
export const FAR: Detail = { torso: 7, head: [8, 5], limb: 5, fine: false };

const TAU = Math.PI * 2;
const R = BODY.head;
const HS = BODY.headScale;

// ---------- helpers ----------

/** Merges parts into one non-indexed geometry (positions, normals, uvs and, if any part has them, colours). */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const list = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const withColor = list.some((g) => g.getAttribute('color'));
  let n = 0;
  for (const g of list) n += g.getAttribute('position').count;
  const out = new THREE.BufferGeometry();
  const names: [string, number][] = [['position', 3], ['normal', 3], ['uv', 2]];
  if (withColor) names.push(['color', 3]);
  for (const [name, size] of names) {
    const array = new Float32Array(n * size);
    let o = 0;
    for (const g of list) {
      const count = g.getAttribute('position').count;
      const a = g.getAttribute(name);
      if (a) array.set(a.array as Float32Array, o);
      else if (name === 'color') array.fill(1, o, o + count * size);
      o += count * size;
    }
    out.setAttribute(name, new THREE.BufferAttribute(array, size));
  }
  return out;
}

/** Bakes one colour into a part (multiplied by the instance colour when drawn). */
export function paint(g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** A tapered tube hanging from its top (the joint) down to -len, in `rows` rings (more to bend it). */
function limb(len: number, r0: number, r1: number, seg: number, open = false, rows = 1): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(r0, r1, len, seg, rows, open).translate(0, -len / 2, 0);
}
/** Rings down a wide sleeve, trouser leg or skirt, for it to bend with the joints (figures.ts skins them). */
const bendRows = (d: Detail) => (d.fine ? 4 : 2);

/** A ring of a shaped limb: where it is (0 the joint at the top .. 1 the far joint), and its girth across, at the front and at the back (times the limb's radius). */
type Ring = [t: number, across: number, front: number, back: number];

/**
 * A tube hanging from its top (the joint) whose girth changes down its length (muscles, a cuff, a
 * trouser leg over the shoe): one ring of vertices per entry of `rings`; far away only the first,
 * middle and last. Texture v runs 1 at the top to 0 at t = 1, as on a cylinder; the front (+z) is
 * u = 0.
 */
function shapedLimb(len: number, r: number, rings: Ring[], d: Detail): THREE.BufferGeometry {
  const list = d.fine ? rings : [rings[0], rings[rings.length >> 1], rings[rings.length - 1]];
  const n = list.length;
  const g = new THREE.CylinderGeometry(1, 1, 1, d.limb, n - 1);
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), uv = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const ring = list[Math.round((0.5 - pos.getY(i)) * (n - 1))];
    const z = pos.getZ(i);
    pos.setXYZ(i, pos.getX(i) * r * ring[1], -ring[0] * len, z * r * (z > 0 ? ring[2] : ring[3]));
    // The sides (the caps' normals point along the tube).
    if (Math.abs(nor.getY(i)) < 0.5) uv.setY(i, 1 - ring[0]);
  }
  return smoothNormals(g);
}

/** Vertex normals with the seams of a closed tube smoothed over (the caps left flat). */
function smoothNormals(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const cap = Array.from({ length: g.getAttribute('normal').count }, (_, i) => Math.abs(g.getAttribute('normal').getY(i)) > 0.9);
  g.computeVertexNormals();
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
  const sum = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  for (let i = 0; i < pos.count; i++) {
    if (cap[i]) continue;
    const k = key(i);
    const v = sum.get(k) ?? sum.set(k, new THREE.Vector3()).get(k)!;
    v.x += nor.getX(i); v.y += nor.getY(i); v.z += nor.getZ(i);
  }
  for (let i = 0; i < pos.count; i++) {
    if (cap[i]) continue;
    const v = sum.get(key(i))!.clone().normalize();
    nor.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

const sphere = (r: number, a: number, b: number) => new THREE.SphereGeometry(r, a, b);
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** A tube from point a to point b. */
function rod(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1 = r0, seg = 6): THREE.BufferGeometry {
  const d = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(r1, r0, d.length(), seg).translate(0, d.length() / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return g.translate(a.x, a.y, a.z);
}

// ---------- body ----------

export type TorsoKind = 'm' | 'f' | 'b';

/** Torso from the crotch to the neckline; texture u = 0.5 is the chest, v runs bottom to top by height. */
export function torsoGeometry(kind: TorsoKind, d: Detail): THREE.BufferGeometry {
  const T = BODY.torso;
  const [sh, hip, waistK, chestK, depth] = { m: [0.205, 0.148, 0.92, 0.86, 0.58], f: [0.182, 0.156, 0.8, 0.85, 0.6], b: [0.212, 0.162, 1.16, 0.94, 0.68] }[kind];
  const waist = hip * waistK, chest = sh * chestK;
  const top = T + 0.035, bottom = -0.1;
  const profile = [
    // A ring between the hips and the waist, where the body bends.
    [hip * 0.5, bottom], [hip * 0.92, bottom + 0.035], [hip, 0], [(hip + waist) / 2, T * 0.21], [waist, T * 0.42], [chest, T * 0.7],
    [sh * 0.97, T * 0.88], [sh * 0.74, T * 0.975], [R * 0.7, top - 0.008], [R * 0.45, top],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(profile, d.torso, Math.PI, TAU);
  g.scale(1, 1, depth);
  const pos = g.getAttribute('position'), uv = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    // A rounded box rather than an ellipse in cross-section: fuller at the four corners, as a
    // chest and back are.
    const a = Math.atan2(pos.getZ(i) / depth, pos.getX(i)), n = 2.6;
    const box = (Math.abs(Math.cos(a)) ** n + Math.abs(Math.sin(a)) ** n) ** (-1 / n);
    pos.setX(i, pos.getX(i) * box);
    pos.setZ(i, pos.getZ(i) * box);
    const y = pos.getY(i), z = pos.getZ(i);
    // A beer belly, or a bust, pushed out at the front only.
    if (kind === 'b' && z > 0) pos.setZ(i, z + 0.04 * Math.exp(-(((y - T * 0.33) / 0.13) ** 2)) * (z / (waist * depth)));
    if (kind === 'f' && z > 0) pos.setZ(i, z + 0.024 * Math.exp(-(((y - T * 0.68) / 0.07) ** 2)) * Math.max(0, z / (chest * depth)) ** 1.5);
    uv.setY(i, (y - bottom) / (top - bottom));
  }
  g.computeVertexNormals();
  return g;
}

/** Where a point on the head falls on the face texture (the head sphere's own mapping). */
function headUv(x: number, y: number, z: number): [number, number] {
  const X = x / HS[0], Y = y / HS[1], Z = z / HS[2];
  const len = Math.hypot(X, Y, Z) || 1;
  let u = Math.atan2(Z, -X) / TAU;
  if (u < 0) u += 1;
  return [u, 1 - Math.acos(THREE.MathUtils.clamp(Y / len, -1, 1)) / Math.PI];
}

/** The front of the head surface at height y (on the centre line). */
const faceZ = (y: number) => R * HS[2] * Math.sqrt(Math.max(0, 1 - (y / (R * HS[1])) ** 2));

/** A wedge of a nose, its sides showing the nose painted on the face. */
function noseGeometry(): THREE.BufferGeometry {
  const top = [0, R * 0.16, faceZ(R * 0.16) - 0.002];
  const tip = [0, -R * 0.2, faceZ(-R * 0.2) + R * 0.19];
  const yb = -R * 0.3, zb = faceZ(yb) - 0.002;
  const left = [R * 0.15, yb, zb], right = [-R * 0.15, yb, zb];
  const tris = [top, left, tip, top, tip, right, left, right, tip];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(tris.flatMap(([x, y, z]) => headUv(x, y, z)), 2));
  g.computeVertexNormals();
  return g;
}

/**
 * The head: a twelve-sided ellipsoid (face at texture u = 0.25), the jaw narrowed and the chin
 * brought forward; up close a nose and flat ears.
 */
export function headGeometry(d: Detail): THREE.BufferGeometry {
  const head = sphere(R, d.head[0], d.head[1]).scale(HS[0], HS[1], HS[2]);
  const p = head.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ny = y / (R * HS[1]);
    if (ny < -0.1) {
      const k = Math.min(1, (-0.1 - ny) / 0.8);
      p.setX(i, x * (1 - 0.2 * k));
      p.setZ(i, z * (z > 0 ? 1 - 0.04 * k : 1 - 0.18 * k));
    }
    // The face a little flatter than the back of the head, the cheekbones a little out.
    if (z > 0) p.setZ(i, p.getZ(i) * 0.95);
    if (z > 0 && Math.abs(ny + 0.1) < 0.3) p.setX(i, p.getX(i) * 1.03);
  }
  head.computeVertexNormals();
  if (!d.fine) return head;
  const ear = (s: number) => {
    const g = box(R * 0.1, R * 0.42, R * 0.26).rotateY(s * 0.25).translate(s * R * HS[0] * 0.93, -R * 0.06, -R * 0.06);
    // Skin from the side of the head at ear height.
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.49, 0.41);
    return g;
  };
  return merge([head, noseGeometry(), ear(-1), ear(1)]);
}

export const neckGeometry = (d: Detail) => {
  const r = R * 0.42;
  return new THREE.CylinderGeometry(r, r * 1.08, BODY.neck + 0.07, d.limb).translate(0, BODY.torso + BODY.neck / 2 + 0.005, 0);
};

const A = BODY.armR, L = BODY.legR;
// The limbs' girth down their length (docs/art-style.html: the shape in a few rings, the rest painted):
// bare arms and legs have a shoulder, biceps, the forearm's muscle, a slim wrist, a calf behind the
// shin and a slim ankle; sleeves and trouser legs hang straighter and a little fuller, the cuff over
// the wrist and the hem over the top of the shoe.
const UPPER: Ring[] = [[0, 1.12, 1.1, 1.1], [0.14, 1.22, 1.1, 1.1], [0.42, 1.04, 1.16, 1.08], [0.75, 0.95, 1.02, 0.98], [1, 0.88, 0.94, 0.92]];
const UPPER_SLEEVE: Ring[] = [[0, 1.26, 1.24, 1.24], [0.2, 1.3, 1.26, 1.26], [0.6, 1.2, 1.22, 1.2], [1, 1.1, 1.14, 1.14]];
const FORE: Ring[] = [[0, 0.94, 0.96, 0.96], [0.22, 1.0, 1.02, 1.04], [0.6, 0.8, 0.88, 0.86], [1, 0.6, 0.78, 0.78]];
const FORE_SLEEVE: Ring[] = [[0, 1.1, 1.12, 1.12], [0.35, 1.08, 1.1, 1.1], [0.85, 0.94, 1.0, 1.0], [0.97, 0.98, 1.06, 1.06], [1.05, 0.98, 1.06, 1.06]];
const SHORT_SLEEVE: Ring[] = [[0, 1.42, 1.42, 1.42], [0.5, 1.42, 1.44, 1.42], [1, 1.46, 1.5, 1.48]];
const THIGH_BARE: Ring[] = [[0, 1, 1, 1], [0.25, 0.98, 1.04, 1.0], [0.65, 0.84, 0.9, 0.82], [1, 0.72, 0.76, 0.74]];
const THIGH_TROUSERS: Ring[] = [[0, 1.04, 1.04, 1.04], [0.3, 1.0, 1.02, 1.0], [0.7, 0.86, 0.88, 0.86], [1, 0.78, 0.8, 0.8]];
const SHIN_BARE: Ring[] = [[0, 0.74, 0.78, 0.78], [0.22, 0.78, 0.76, 1.08], [0.5, 0.64, 0.66, 0.8], [0.85, 0.46, 0.5, 0.5], [1, 0.48, 0.56, 0.52]];
const SHIN_TROUSERS: Ring[] = [[0, 0.78, 0.8, 0.8], [0.5, 0.72, 0.72, 0.74], [0.97, 0.66, 0.7, 0.7], [1.06, 0.7, 0.76, 0.74]];

export const upperArmGeometry = (d: Detail, sleeve = false) => shapedLimb(BODY.upLen, A, sleeve ? UPPER_SLEEVE : UPPER, d);
export const forearmGeometry = (d: Detail, sleeve = false) => shapedLimb(BODY.foLen, A, sleeve ? FORE_SLEEVE : FORE, d);
export const shortSleeveGeometry = (d: Detail) => shapedLimb(BODY.upLen * 0.6, A, SHORT_SLEEVE, d);
export const wideSleeveGeometry = (d: Detail) => limb(BODY.foLen * 1.05, A * 1.3, A * 2.3, d.limb, true, bendRows(d));
export const elbowGeometry = (d: Detail) => sphere(A * 0.94, d.limb, Math.max(4, d.limb >> 1));
export const shoulderGeometry = (d: Detail) => sphere(A * 1.14, d.limb, Math.max(4, d.limb >> 1));
/**
 * A hand, a little big (the San Andreas look): palm towards the thigh, the thumb in front, the
 * fingers in two blocks curled a little towards the palm. `side` 1 is the left hand (on +x, so the
 * palm faces -x), -1 the right.
 */
export function handGeometry(d: Detail, side = 1): THREE.BufferGeometry {
  const L = 0.15;
  if (!d.fine) return box(0.034, L, 0.068).translate(0, -L / 2, 0);
  const P = 0.078;
  const palm = new THREE.BoxGeometry(0.036, P, 0.07, 1, 1, 1).translate(0, -P / 2, 0);
  // The palm a little narrower at the wrist.
  const p = palm.getAttribute('position');
  for (let i = 0; i < p.count; i++) if (p.getY(i) > -0.01) p.setZ(i, p.getZ(i) * 0.86);
  const finger = (z: number, len: number, w: number) => {
    const g = new THREE.BoxGeometry(0.026, len, w, 1, 2, 1).translate(0, -len / 2, 0);
    const q = g.getAttribute('position');
    // Tapered to the tips, the end joint bent further.
    for (let i = 0; i < q.count; i++) {
      const y = q.getY(i);
      if (y < -len * 0.45) { q.setX(i, q.getX(i) * 0.82 - side * 0.007 * ((-y - len * 0.45) / (len * 0.55))); q.setZ(i, q.getZ(i) * 0.88); }
    }
    return g.rotateZ(-side * 0.32).translate(-side * 0.002, -P + 0.004, z);
  };
  const thumb = box(0.022, 0.062, 0.024).rotateX(-0.45).translate(-side * 0.004, -0.045, 0.036);
  const g = merge([palm, finger(0.018, 0.07, 0.033), finger(-0.017, 0.062, 0.031), thumb]);
  g.computeVertexNormals();
  return g;
}
export const thighGeometry = (d: Detail, wide: boolean, bare = false) =>
  wide ? limb(THIGH, L * 1.28, L * 0.74 * 1.36, d.limb, false, bendRows(d)) : shapedLimb(THIGH, L, bare ? THIGH_BARE : THIGH_TROUSERS, d);
export const shinGeometry = (d: Detail, wide: boolean, bare = false) =>
  wide ? limb(SHIN, L * 0.72 * 1.4, L * 0.5 * 1.7, d.limb, false, bendRows(d)) : shapedLimb(SHIN, L, bare ? SHIN_BARE : SHIN_TROUSERS, d);
export const kneeGeometry = (d: Detail, wide: boolean) => sphere(L * 0.74 * (wide ? 1.38 : 1), d.limb, Math.max(4, d.limb >> 1));

export type SkirtKind = 'short' | 'long' | 'pencil';
/** Skirts hang from the hips; open, so drawn double-sided. In rings, to swing with the legs. */
export function skirtGeometry(kind: SkirtKind, d: Detail): THREE.BufferGeometry {
  const hip = BODY.hip;
  const [r1, bottom] = { short: [hip * 1.62, -0.44], long: [hip * 2.0, -(BODY.hipY - 0.04)], pencil: [hip * 1.18, -0.66] }[kind];
  const h = 0.06 - bottom;
  return new THREE.CylinderGeometry(hip * 1.02, r1, h, d.torso, bendRows(d) + 1, true).scale(1, 1, 0.82).translate(0, 0.06 - h / 2, 0);
}

export type ShoeKind = 'sneaker' | 'leather' | 'cloth' | 'heel' | 'sandal' | 'boot';
/** A low-poly shoe: a box, the toe narrowed and brought down. */
function shoeBox(w: number, h: number, l: number, y: number, z: number, toe = 0.022): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, l, 1, 1, 2);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const vz = p.getZ(i), vy = p.getY(i);
    if (vz > l * 0.4) { p.setX(i, p.getX(i) * 0.8); if (vy > 0) p.setY(i, vy - toe); }
    if (vz < -l * 0.4) p.setX(i, p.getX(i) * 0.9);
  }
  g.computeVertexNormals();
  return g.translate(0, y, z);
}

export function shoeGeometry(kind: ShoeKind, d: Detail): THREE.BufferGeometry {
  if (!d.fine) return box(0.09, 0.07, 0.23).translate(0, -0.035, 0.04);
  switch (kind) {
    case 'sneaker': return shoeBox(0.094, 0.07, 0.245, -0.03, 0.042, 0.026);
    case 'leather': return merge([shoeBox(0.088, 0.058, 0.25, -0.034, 0.045, 0.024), box(0.088, 0.012, 0.255).translate(0, -0.066, 0.045)]);
    case 'cloth': return shoeBox(0.084, 0.052, 0.23, -0.036, 0.04, 0.02);
    case 'heel': return merge([sphere(1, 12, 8).scale(0.04, 0.03, 0.11).translate(0, -0.03, 0.05), new THREE.CylinderGeometry(0.012, 0.007, 0.055, 6).translate(0, -0.045, -0.035)]);
    case 'sandal': return merge([box(0.085, 0.016, 0.235).translate(0, -0.062, 0.04), box(0.082, 0.02, 0.035).translate(0, -0.048, 0.085), box(0.082, 0.02, 0.03).translate(0, -0.048, -0.02)]);
    case 'boot': return merge([new THREE.CylinderGeometry(0.048, 0.05, 0.13, 10).translate(0, 0.0, 0), sphere(1, 12, 8).scale(0.05, 0.042, 0.125).translate(0, -0.03, 0.04)]);
  }
}
/** White rubber soles of trainers and cloth shoes (布鞋). */
export function soleGeometry(kind: ShoeKind): THREE.BufferGeometry | null {
  if (kind === 'sneaker') return box(0.1, 0.022, 0.245).translate(0, -0.06, 0.04);
  if (kind === 'cloth') return box(0.08, 0.014, 0.22).translate(0, -0.066, 0.04);
  return null;
}

// ---------- hair ----------

export type HairKind = 'crew' | 'short' | 'sidepart' | 'undercut' | 'buzz' | 'slick' | 'perm' | 'bun' | 'ponytail' | 'pigtails' | 'long' | 'bob' | 'loose' | 'bald' | 'none';
export const HAIR_KINDS: HairKind[] = ['crew', 'short', 'sidepart', 'undercut', 'buzz', 'slick', 'perm', 'bun', 'ponytail', 'pigtails', 'long', 'bob', 'loose', 'bald'];

/**
 * The texture on every head of hair (docs/art-style.html paintHairTex, B24), as data rather than
 * colour: red is how light each strand is (the hair's own colour times this), green a band of
 * sheen across the crown, alpha cut into pointed clumps along the bottom edge (v near 0), so a
 * cap of hair ends in ragged tips rather than a hard line. Strands run down the texture (along v);
 * it repeats round the head.
 */
export function hairTexture(): THREE.DataTexture {
  const W = 256, H = 256;
  const data = new Uint8Array(W * H * 4);
  let seed = 12345;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  // Each column a strand of its own lightness, smoothed a little so they read as locks.
  const col = Array.from({ length: W }, () => 0.62 + rnd() * 0.38);
  const lock = col.map((_, x) => (col[(x + W - 1) % W] + 2 * col[x] + col[(x + 1) % W]) / 4);
  // Clumps along the bottom: where each pointed tip ends (rows from the bottom edge, 0 = the edge).
  const cut = new Float32Array(W);
  for (let x = 0; x < W; ) {
    const w = 4 + Math.floor(rnd() * 6), deep = 0.025 + rnd() * 0.06, base = 0.07 + rnd() * 0.03;
    for (let i = 0; i < w && x + i < W; i++) {
      const t = Math.abs(i - (w - 1) / 2) / (w / 2);
      // Above `base` all hair; the tip comes to a point `deep` below it.
      cut[x + i] = (base - deep * (1 - t * t)) * H;
    }
    x += w;
  }
  for (let y = 0; y < H; y++) {
    // Data rows go up the texture: row 0 is v = 0, the bottom edge.
    const v = y / (H - 1);
    const sheen = Math.exp(-(((v - 0.72) / 0.09) ** 2));
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      const n = lock[x] * (0.92 + rnd() * 0.08);
      data[o] = Math.round(255 * n);
      data[o + 1] = Math.round(255 * sheen * (0.35 + 0.65 * (lock[x] - 0.62) / 0.38));
      data[o + 2] = 0;
      data[o + 3] = y < cut[x] ? 0 : 255;
    }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(3, 1);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Hair a shade lighter on top and darker underneath and at the nape (baked into vertex colours). */
export function hairGeometry(kind: HairKind, d: Detail): THREE.BufferGeometry | null {
  const g = hairShape(kind, d);
  if (!g) return null;
  const n = g.getAttribute('normal'), pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const up = THREE.MathUtils.smoothstep(n.getY(i), -0.4, 0.9), front = Math.max(0, n.getZ(i)) * 0.08;
    const k = 0.62 + 0.5 * up + front - (pos.getY(i) < -R * 0.2 ? 0.1 : 0);
    col.set([k, k, k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aFlex', new THREE.BufferAttribute(hairFlex(kind, pos), 1));
  return g;
}

/**
 * How freely each vertex of a head of hair moves (figures.ts swings the hair by this times the
 * figure's sway): nothing where it lies on the scalp; a ponytail, pigtails, long hair down the back
 * and a bob below the ears more the further they hang; a bun, curls and a fringe a little.
 */
function hairFlex(kind: HairKind, pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Float32Array {
  const out = new Float32Array(pos.count);
  const clamp01 = (v: number) => THREE.MathUtils.clamp(v, 0, 1);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    let f = 0;
    switch (kind) {
      // The tail from the tie down (hairShape: tied at y 0.15R, z -1.02R, 2.3R long).
      case 'ponytail': if (z < -R * 0.98 && y < R * 0.25) f = 2.2 * clamp01((R * 0.2 - y) / (R * 2.3)) ** 1.2; break;
      case 'pigtails': if (Math.abs(x) > R * 0.8 && y < R * 0.35) f = 2 * clamp01((R * 0.3 - y) / (R * 1.6)) ** 1.2; break;
      // Down the back from about the ears.
      case 'long': f = 1.6 * clamp01((R * 0.1 - y) / (R * 1.6)) ** 1.3; break;
      case 'bob': f = 0.9 * clamp01((-y - R * 0.05) / (R * 0.8)); break;
      // Loose to the waist (披发, ISSUES B197): the whole curtain below the ears.
      case 'loose': f = 2.4 * clamp01((R * 0.2 - y) / (R * 5.6)) ** 1.1; break;
      case 'bun': if (Math.hypot(x, y - R * 0.78, z + R * 0.62) < R * 0.46) f = 0.35; break;
      // The curls standing off the cap.
      case 'perm': f = 0.3 * clamp01((Math.hypot(x / HS[0], y / HS[1], z / HS[2]) - R * 1.08) / (R * 0.25)); break;
      // A fringe or quiff off the front of the cap.
      case 'sidepart': case 'undercut': case 'slick': if (z > R * 0.3 && y > R * 0.55) f = 0.3 * clamp01((z - R * 0.3) / (R * 0.4)); break;
      default: break;
    }
    out[i] = f;
  }
  return out;
}

/** How far a cap of hair's lower edge comes down (rad of the head's sphere) at the sides, the back and the front. */
interface Hairline { sides: number; back: number; front: number }
/** Short men's hair: down to the sideburns in front of the ears, tapering to the nape. */
const SHORT_LINE: Hairline = { sides: 0.32, back: 0.12, front: 0 };

/** Moves the lower rows of a sphere cap (made down to polar angle `len`) down or up round the head. */
function hairline(g: THREE.SphereGeometry, len: number, edge?: Hairline): THREE.SphereGeometry {
  if (!edge) return g;
  const p = g.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const r = v.length(), theta = Math.acos(THREE.MathUtils.clamp(v.y / r, -1, 1));
    // Round from the front (+z): 0 at the forehead, ±π/2 over the ears, π at the back.
    const a = Math.abs(Math.atan2(v.x, v.z));
    const by = edge.front * Math.exp(-((a / 0.6) ** 2)) + edge.sides * Math.exp(-(((a - 1.45) / 0.35) ** 2)) + edge.back * THREE.MathUtils.smoothstep(a, 1.8, 2.8);
    const t = theta + by * (theta / len) ** 3;
    const sr = Math.sin(t) / (Math.sin(theta) || 1);
    p.setXYZ(i, v.x * sr, r * Math.cos(t), v.z * sr);
  }
  g.computeVertexNormals();
  return g;
}

function hairShape(kind: HairKind, d: Detail): THREE.BufferGeometry | null {
  const seg = d.head[0], rows = (len: number) => Math.max(3, Math.round((d.head[1] * len) / Math.PI) + 1);
  // A cap of hair down to `len` from the crown, tilted back; `edge` brings its lower edge down at
  // the sideburns and the nape and up at the forehead (rad), so it isn't cut straight round like a bowl.
  const cap = (len: number, tilt: number, k: number, y = 0, edge?: Hairline) =>
    hairline(new THREE.SphereGeometry(R * k, seg, rows(len), 0, TAU, 0, len), len, edge).scale(HS[0], HS[1], HS[2]).rotateX(tilt).translate(0, y, 0);
  const blob = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) =>
    new THREE.SphereGeometry(r, Math.max(6, seg >> 1), Math.max(4, d.head[1] >> 1)).scale(sx, sy, sz).translate(x, y, z);
  const P = Math.PI;
  switch (kind) {
    // 板寸: short at the back and sides, a little standing up on top and at the front.
    // The cap stops at the painted hairline; the clipped sides are painted on the scalp.
    case 'crew': return merge([cap(0.4 * P, -0.5, 1.03), blob(R * 0.62, 0, R * 0.92, R * 0.05, 1.4, 0.5, 1.0)]);
    case 'short': return cap(0.56 * P, -0.42, 1.07, 0, SHORT_LINE);
    case 'sidepart': return merge([cap(0.56 * P, -0.45, 1.07, 0, { ...SHORT_LINE, front: -0.14 }), blob(R * 0.45, R * 0.3, R * 0.8, R * 0.48, 1.4, 0.45, 0.9)]);
    case 'undercut': return merge([cap(0.36 * P, -0.32, 1.1, R * 0.05), blob(R * 0.42, 0, R * 0.95, R * 0.42, 1.35, 0.5, 1)]);
    // Clear of the low-poly head's corners, which would show through as bare patches.
    case 'buzz': return cap(0.5 * P, -0.42, 1.045, 0, SHORT_LINE);
    case 'slick': return merge([cap(0.55 * P, -0.5, 1.07, 0, { ...SHORT_LINE, front: -0.3 }), blob(R * 0.5, -R * 0.12, R * 0.8, R * 0.38, 1.3, 0.55, 1)]);
    case 'perm': {
      const parts = [cap(0.5 * P, -0.3, 1.06)];
      const n = d.fine ? 20 : 8;
      for (let i = 0; i < n; i++) {
        const a = i * 2.39996, th = (0.1 + (0.52 * (i + 0.5)) / n) * P;
        const x = Math.sin(th) * Math.cos(a), y = Math.cos(th), z = Math.sin(th) * Math.sin(a);
        if (z > 0.4 && y < 0.6) continue;
        parts.push(blob(R * 0.3, x * R * 1.05 * HS[0], y * R * 1.05 * HS[1], z * R * 1.05 * HS[2] - R * 0.04));
      }
      return merge(parts);
    }
    case 'bun': return merge([cap(0.53 * P, -0.42, 1.05), blob(R * 0.4, 0, R * 0.78, -R * 0.62)]);
    case 'ponytail': return merge([cap(0.55 * P, -0.42, 1.06), blob(R * 0.17, 0, R * 0.15, -R * 1.02), limb(R * 2.3, R * 0.26, R * 0.1, Math.max(5, seg >> 2)).rotateX(0.25).translate(0, R * 0.15, -R * 1.06)]);
    case 'pigtails': {
      const tail = (s: number) => limb(R * 1.6, R * 0.22, R * 0.09, Math.max(5, seg >> 2)).rotateZ(-s * 0.35).translate(s * R * 0.9, R * 0.3, -R * 0.35);
      return merge([cap(0.56 * P, -0.4, 1.06), blob(R * 0.16, R * 0.88, R * 0.3, -R * 0.35), blob(R * 0.16, -R * 0.88, R * 0.3, -R * 0.35), tail(1), tail(-1)]);
    }
    case 'long': {
      // A cap, and a fall of hair down the back to the shoulder blades.
      const back = new THREE.SphereGeometry(R * 1.09, seg, rows(0.6 * P), P / 2 + 1.1, TAU - 2.2, 0.42 * P, 0.55 * P).scale(HS[0], HS[1] * 1.7, HS[2]).translate(0, R * 0.3, -R * 0.06);
      return merge([cap(0.57 * P, -0.4, 1.07), back]);
    }
    case 'loose': {
      // 披发 (ISSUES B197, 瑞光塔's woman): a cap, and the hair let down all round the back and over the shoulders to the
      // waist, a curtain a little wider at the bottom than at the ears, open over the face.
      const len = R * 5.8, top = R * 0.35;
      const fall = new THREE.CylinderGeometry(R * 1.1, R * 1.75, len, seg, 6, true, P - 0.62 * P, 1.24 * P)
        .scale(HS[0], 1, HS[2] * 0.78).translate(0, top - len / 2, -R * 0.22);
      return merge([cap(0.6 * P, -0.35, 1.08), fall]);
    }
    case 'bob': {
      const sides = new THREE.SphereGeometry(R * 1.12, seg, rows(0.72 * P), P / 2 + 0.95, TAU - 1.9, 0, 0.72 * P).scale(HS[0], HS[1], HS[2]);
      return merge([cap(0.6 * P, -0.25, 1.1), sides]);
    }
    case 'bald': return new THREE.SphereGeometry(R * 1.035, seg, 3, P / 2 + 1.0, TAU - 2.0, 0.36 * P, 0.2 * P).scale(HS[0], HS[1], HS[2]).rotateX(-0.2);
    case 'none': return null;
  }
}

// ---------- hats (white where the instance colour shows, other colours baked in) ----------

export type HatKind = 'cap' | 'helmet' | 'hardhat' | 'sunhat' | 'bucket' | 'chef' | 'guard' | 'flatcap' | 'visor' | 'headscarf' | 'headband' | 'douli';
export const HAT_KINDS: HatKind[] = ['cap', 'helmet', 'hardhat', 'sunhat', 'bucket', 'chef', 'guard', 'flatcap', 'visor', 'headscarf', 'headband', 'douli'];

const halfDisc = (r: number, seg: number) => new THREE.CylinderGeometry(r, r, 0.012, seg, 1, false, -Math.PI / 2, Math.PI);

export function hatGeometry(kind: HatKind, d: Detail): THREE.BufferGeometry {
  const seg = d.fine ? 16 : 9;
  const W = '#ffffff';
  const P = Math.PI;
  switch (kind) {
    case 'cap': return paint(merge([
      new THREE.SphereGeometry(R * 1.1, seg, 6, 0, TAU, 0, 0.5 * P).scale(HS[0], HS[1], HS[2]).rotateX(-0.12).translate(0, R * 0.08, 0),
      halfDisc(R * 0.95, seg).scale(1, 1, 0.8).rotateX(0.12).translate(0, R * 0.36, R * 0.82),
    ]), W);
    case 'helmet': return merge([
      paint(new THREE.SphereGeometry(R * 1.24, seg, 7, 0, TAU, 0, 0.56 * P).scale(HS[0], HS[1], HS[2]).rotateX(-0.22).translate(0, R * 0.1, 0), W),
      paint(new THREE.SphereGeometry(R * 1.27, seg, 2, P / 2 - 1.05, 2.1, 0.46 * P, 0.07 * P).scale(HS[0], HS[1], HS[2]), '#16181b'),
    ]);
    case 'hardhat': return paint(merge([
      new THREE.SphereGeometry(R * 1.16, seg, 6, 0, TAU, 0, 0.5 * P).scale(HS[0], HS[1] * 0.9, HS[2]).translate(0, R * 0.22, 0),
      new THREE.CylinderGeometry(R * 1.32, R * 1.32, 0.012, seg).scale(1, 1, 1.12).translate(0, R * 0.24, R * 0.06),
    ]), W);
    case 'sunhat': return paint(merge([
      new THREE.CylinderGeometry(R * 0.82, R * 0.98, R * 0.6, seg).translate(0, R * 0.88, 0),
      new THREE.CylinderGeometry(R * 2.4, R * 2.4, 0.01, seg + 4).translate(0, R * 0.6, 0),
    ]), W);
    case 'bucket': return paint(merge([
      new THREE.CylinderGeometry(R * 0.86, R * 1.0, R * 0.55, seg).translate(0, R * 0.86, 0),
      new THREE.CylinderGeometry(R * 1.05, R * 1.55, R * 0.32, seg, 1, true).translate(0, R * 0.46, 0),
    ]), W);
    case 'chef': return paint(merge([
      new THREE.CylinderGeometry(R * 0.98, R * 0.92, R * 1.5, seg).translate(0, R * 1.25, 0),
      sphere(R * 1.08, seg, 6).scale(1, 0.5, 1).translate(0, R * 2.05, 0),
    ]), W);
    case 'guard': return merge([
      paint(new THREE.CylinderGeometry(R * 1.02, R * 1.06, R * 0.45, seg).translate(0, R * 0.78, 0), W),
      paint(new THREE.CylinderGeometry(R * 1.2, R * 1.02, R * 0.14, seg).scale(1, 1, 1.05).translate(0, R * 1.06, 0.01), W),
      paint(halfDisc(R * 0.95, seg).scale(1, 1, 0.75).rotateX(0.35).translate(0, R * 0.58, R * 0.85), '#15171a'),
      paint(box(R * 0.32, R * 0.26, 0.01).translate(0, R * 0.86, R * 1.07), '#d8b24a'),
    ]);
    case 'flatcap': return paint(merge([
      new THREE.SphereGeometry(R * 1.13, seg, 5, 0, TAU, 0, 0.45 * P).scale(HS[0], HS[1] * 0.62, HS[2] * 1.08).translate(0, R * 0.42, 0.005),
      halfDisc(R * 0.8, seg).scale(1, 1, 0.55).rotateX(0.2).translate(0, R * 0.5, R * 0.95),
    ]), W);
    case 'visor': return paint(merge([
      new THREE.CylinderGeometry(R * 1.0, R * 1.0, R * 0.26, seg, 1, true).scale(HS[0], 1, HS[2]).translate(0, R * 0.48, 0),
      halfDisc(R * 1.5, seg).scale(1, 1, 0.9).rotateX(0.32).translate(0, R * 0.5, R * 0.9),
    ]), W);
    // A necktie knotted round the head, ends hanging down the back.
    case 'headband': return paint(merge([
      new THREE.TorusGeometry(R * 1.02, R * 0.07, 4, seg + 4).rotateX(Math.PI / 2).scale(HS[0], 1, HS[2]).rotateX(-0.25).translate(0, R * 0.45, 0),
      box(R * 0.32, R * 1.3, R * 0.04).rotateX(0.25).rotateZ(0.2).translate(R * 0.12, -R * 0.1, -R * 1.1),
      box(R * 0.28, R * 1.0, R * 0.04).rotateX(0.25).rotateZ(-0.25).translate(-R * 0.14, -R * 0.0, -R * 1.08),
    ]), W);
    // 斗笠: a broad shallow cone of plaited straw, a binding round its rim and a tip (平江河's boatwomen, pj_commons_13 _37; B238).
    case 'douli': return merge([
      paint(new THREE.ConeGeometry(R * 3.0, R * 1.35, seg + 6, 1, true).translate(0, R * 1.2, 0), W),
      paint(new THREE.ConeGeometry(R * 3.0, R * 1.35, seg + 6, 1, true).rotateX(Math.PI).scale(1, -1, 1).translate(0, R * 1.2 - 0.004, 0), W),
      paint(new THREE.TorusGeometry(R * 3.0, 0.012, 4, seg + 6).rotateX(Math.PI / 2).translate(0, R * 0.53, 0), '#8c7348'),
      paint(new THREE.CylinderGeometry(R * 0.5, R * 0.95, R * 0.55, seg).translate(0, R * 0.62, 0), W),
    ]);
    case 'headscarf': return paint(merge([
      new THREE.SphereGeometry(R * 1.12, seg, 7, 0, TAU, 0, 0.62 * P).scale(HS[0], HS[1], HS[2]).rotateX(-0.3),
      sphere(R * 0.22, 8, 6).translate(0, -R * 0.35, -R * 1.05),
    ]), W);
  }
}

// ---------- things people carry ----------

/** Where a carried thing is fixed. */
export type Frame = 'rHand' | 'lHand' | 'spine' | 'hips' | 'head';

export type PropKind =
  | 'phone' | 'fan' | 'umbrella' | 'basket' | 'briefcase' | 'handbag' | 'shopping' | 'cane' | 'coffee' | 'tea' | 'tanghulu'
  | 'flowers' | 'broom' | 'parcel' | 'rod' | 'foldfan' | 'flag' | 'birdcage' | 'clutch' | 'ball' | 'beer' | 'melon'
  | 'glasses' | 'sunglasses' | 'aviators' | 'backpack' | 'tote' | 'satchel' | 'chain' | 'camera' | 'guitar' | 'takeout';

/**
 * Things carried in both arms in front (on the spine frame, propGeometry): their centre and half
 * their height, so a clip's hands can hold them from underneath (figures.ts).
 */
export const CARRIED: Partial<Record<PropKind, [x: number, y: number, z: number, half: number]>> = {
  parcel: [0, BODY.torso * 0.46, 0.205 * 0.86 * 0.58 + 0.16, 0.12],
  melon: [0, BODY.torso * 0.28, 0.205 * 0.86 * 0.58 + 0.18, 0.138],
};

/** The umbrella (propGeometry): the canopy's middle this far up the shaft from the grip, the shaft leaning by this. */
export const UMBRELLA_CANOPY = 0.82;
export const UMBRELLA_TILT = new THREE.Euler(-0.28, 0, -0.1);

export const PROP_FRAME: Record<PropKind, Frame> = {
  phone: 'rHand', fan: 'rHand', umbrella: 'rHand', basket: 'lHand', briefcase: 'rHand', handbag: 'rHand', shopping: 'rHand',
  cane: 'rHand', coffee: 'rHand', tea: 'rHand', tanghulu: 'rHand', flowers: 'lHand', broom: 'hips', parcel: 'spine', rod: 'spine',
  foldfan: 'rHand', flag: 'rHand', birdcage: 'rHand', clutch: 'rHand', ball: 'lHand', beer: 'rHand', melon: 'spine',
  glasses: 'head', sunglasses: 'head', aviators: 'head', backpack: 'spine', tote: 'spine', satchel: 'spine', chain: 'spine', camera: 'spine', guitar: 'spine',
  takeout: 'rHand',
};
/** Small things left out of the distant figures. */
export const NEAR_ONLY: PropKind[] = ['phone', 'coffee', 'tea', 'tanghulu', 'foldfan', 'glasses', 'chain', 'camera', 'clutch', 'flag', 'fan', 'birdcage'];

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function propGeometry(kind: PropKind, d: Detail): THREE.BufferGeometry {
  const seg = d.fine ? 12 : 6;
  const T = BODY.torso, chestZ = 0.205 * 0.86 * 0.58;
  const W = '#ffffff', BROWN = '#5b4231', DARK = '#16181b';
  switch (kind) {
    case 'phone': return paint(box(0.07, 0.14, 0.012).translate(0, -0.07, 0.03), DARK);
    case 'fan': return merge([
      paint(new THREE.CylinderGeometry(0.008, 0.008, 0.11, 6).translate(0, -0.07, 0), BROWN),
      paint(new THREE.CylinderGeometry(0.12, 0.12, 0.008, seg + 6).rotateX(Math.PI / 2).translate(0, -0.21, 0), W),
      paint(new THREE.TorusGeometry(0.12, 0.007, 4, seg + 6).translate(0, -0.21, 0), BROWN),
    ]);
    case 'umbrella': {
      // Held in the hand at the grip (y=0): J-hook handle below grip, slim shaft, curved canopy dome, and short 6 cm ferrule tip.
      const tilt = new THREE.Matrix4().makeRotationFromEuler(UMBRELLA_TILT);
      return merge([
        paint(new THREE.CylinderGeometry(0.008, 0.008, 0.92, 6).translate(0, 0.44, 0), DARK),
        paint(new THREE.CylinderGeometry(0.014, 0.014, 0.10, 6).translate(0, -0.01, 0), BROWN),
        paint(new THREE.TorusGeometry(0.026, 0.010, 5, 10, Math.PI).rotateY(Math.PI / 2).rotateZ(Math.PI).translate(0, -0.06, -0.026), BROWN),
        paint(new THREE.ConeGeometry(0.56, 0.20, d.fine ? 20 : 10, 1, true).translate(0, UMBRELLA_CANOPY, 0), W),
        paint(new THREE.CylinderGeometry(0.003, 0.005, 0.08, 5).translate(0, UMBRELLA_CANOPY + 0.12, 0), DARK),
      ]).applyMatrix4(tilt);
    }
    case 'basket': return merge([
      paint(new THREE.TorusGeometry(0.075, 0.008, 4, 14, Math.PI).rotateY(Math.PI / 2).translate(0, -0.125, 0), BROWN),
      paint(new THREE.CylinderGeometry(0.11, 0.085, 0.12, seg, 1, true).translate(0, -0.19, 0), '#c9ae74'),
      paint(new THREE.CylinderGeometry(0.085, 0.085, 0.01, seg).translate(0, -0.25, 0), '#c9ae74'),
      paint(sphere(0.05, 8, 6).translate(0.03, -0.14, 0.03), '#5d8b3c'),
      paint(sphere(0.045, 8, 6).translate(-0.04, -0.14, -0.02), '#b83a2e'),
      paint(new THREE.CylinderGeometry(0.008, 0.01, 0.34, 5).rotateX(0.35).rotateZ(-0.2).translate(0.02, -0.06, -0.04), '#6f9b45'),
    ]);
    case 'flowers': return merge([
      paint(new THREE.TorusGeometry(0.06, 0.006, 4, 12, Math.PI).rotateY(Math.PI / 2).translate(0, -0.1, 0), BROWN),
      paint(new THREE.CylinderGeometry(0.1, 0.09, 0.07, seg, 1, true).translate(0, -0.15, 0), '#b89a62'),
      paint(new THREE.CylinderGeometry(0.09, 0.09, 0.01, seg).translate(0, -0.185, 0), '#b89a62'),
      ...[[0.03, 0.02], [-0.03, 0.03], [0.0, -0.04], [0.05, -0.03], [-0.05, -0.02]].map(([x, z]) => paint(sphere(0.022, 6, 4).scale(1, 0.6, 1.6).translate(x, -0.12, z), '#f4f1e6')),
    ]);
    case 'briefcase': return merge([
      paint(box(0.075, 0.27, 0.36).translate(0, -0.2, 0), '#1e1f22'),
      paint(new THREE.TorusGeometry(0.035, 0.007, 4, 10, Math.PI).rotateY(Math.PI / 2).translate(0, -0.065, 0), '#1e1f22'),
    ]);
    case 'handbag': return merge([
      paint(box(0.08, 0.17, 0.24).translate(0, -0.18, 0), W),
      paint(new THREE.TorusGeometry(0.06, 0.007, 4, 12, Math.PI).rotateY(Math.PI / 2).translate(0, -0.095, 0), W),
    ]);
    case 'shopping': return merge([
      paint(box(0.1, 0.28, 0.22).translate(0, -0.21, 0), W),
      paint(new THREE.TorusGeometry(0.05, 0.005, 4, 10, Math.PI).rotateY(Math.PI / 2).translate(0, -0.07, 0), W),
    ]);
    // A takeaway order: a plastic carrier bag (the white parts take the platform's colour) with
    // stacked lunch boxes showing through, its handles knotted over the top.
    case 'takeout': return merge([
      paint(box(0.13, 0.2, 0.25).translate(0, -0.22, 0), W),
      paint(box(0.135, 0.035, 0.255).translate(0, -0.27, 0), '#c9c4b8'),
      paint(box(0.11, 0.05, 0.2).translate(0, -0.1, 0), '#ece8de'),
      paint(new THREE.TorusGeometry(0.035, 0.009, 4, 10, Math.PI).rotateY(Math.PI / 2).translate(0, -0.06, 0), W),
      paint(sphere(0.022, 6, 4).translate(0, -0.035, 0), W),
    ]);
    case 'clutch': return paint(box(0.05, 0.16, 0.22).translate(0, -0.06, 0.02), W);
    case 'cane': return merge([
      paint(new THREE.CylinderGeometry(0.01, 0.01, 0.82, 6).translate(0, -0.45, 0.02), BROWN),
      paint(new THREE.TorusGeometry(0.035, 0.01, 4, 8, Math.PI).translate(0, -0.04, 0.0), BROWN),
    ]);
    // Held up in front: with the elbow bent the hand's +z is up.
    case 'coffee': return merge([
      paint(new THREE.CylinderGeometry(0.036, 0.03, 0.12, 10).rotateX(Math.PI / 2).translate(0, -0.06, 0.05), '#efe9df'),
      paint(new THREE.CylinderGeometry(0.038, 0.038, 0.012, 10).rotateX(Math.PI / 2).translate(0, -0.06, 0.112), '#3a2d25'),
    ]);
    case 'tea': return merge([
      paint(new THREE.CylinderGeometry(0.035, 0.035, 0.15, 10).rotateX(Math.PI / 2).translate(0, -0.06, 0.06), '#a9b98a'),
      paint(new THREE.CylinderGeometry(0.037, 0.037, 0.02, 10).rotateX(Math.PI / 2).translate(0, -0.06, 0.14), '#d7d2c4'),
    ]);
    case 'tanghulu': return merge([
      paint(new THREE.CylinderGeometry(0.004, 0.004, 0.32, 4).rotateX(Math.PI / 2).translate(0, -0.05, 0.12), '#c9b07c'),
      ...[0.12, 0.16, 0.2, 0.24].map((z) => paint(sphere(0.024, 8, 6).translate(0, -0.05, z), '#c0262c')),
    ]);
    case 'foldfan': return merge([
      paint(box(0.022, 0.26, 0.014).rotateX(0.45).translate(0, -0.1, 0.03), '#c9b07c'),
      paint(sphere(0.014, 6, 4).translate(0, 0.01, -0.03), '#b23b2f'),
    ]);
    // Held high (the arm up): the hand's -y points up.
    case 'flag': return merge([
      paint(new THREE.CylinderGeometry(0.006, 0.006, 0.7, 5).translate(0, -0.4, 0), '#d9d9d9'),
      paint(box(0.005, 0.16, 0.26).translate(0, -0.66, 0.13), W),
    ]);
    case 'birdcage': {
      const bars: THREE.BufferGeometry[] = [];
      for (let i = 0; i < (d.fine ? 10 : 6); i++) {
        const a = (i / (d.fine ? 10 : 6)) * TAU;
        bars.push(rod(v(Math.cos(a) * 0.11, -0.42, Math.sin(a) * 0.11), v(Math.cos(a) * 0.11, -0.16, Math.sin(a) * 0.11), 0.003, 0.003, 3));
      }
      return merge([
        ...bars.map((b) => paint(b, '#b89a62')),
        paint(new THREE.SphereGeometry(0.112, seg, 4, 0, TAU, 0, Math.PI / 2).scale(1, 0.6, 1).translate(0, -0.16, 0), '#b89a62'),
        paint(new THREE.CylinderGeometry(0.115, 0.115, 0.02, seg).translate(0, -0.42, 0), '#5b4231'),
        paint(new THREE.TorusGeometry(0.03, 0.004, 4, 8).translate(0, -0.08, 0), '#5b4231'),
        paint(sphere(0.03, 6, 4).scale(1, 0.8, 1.4).translate(0, -0.33, 0), '#e8c33a'),
      ]);
    }
    // Dangling from the hand by its neck.
    case 'beer': return merge([
      paint(new THREE.CylinderGeometry(0.033, 0.033, 0.16, 8).translate(0, -0.17, 0.02), '#2f6b3a'),
      paint(new THREE.CylinderGeometry(0.012, 0.03, 0.08, 8).translate(0, -0.05, 0.02), '#2f6b3a'),
      paint(new THREE.CylinderGeometry(0.034, 0.034, 0.05, 8).translate(0, -0.17, 0.02), '#e8d9a8'),
    ]);
    // A watermelon hugged to the belly, its stripes in the vertex colours.
    case 'melon': {
      const g = sphere(0.15, seg + 4, Math.max(6, seg >> 1)).scale(1, 0.92, 1);
      const pos = g.getAttribute('position'), col = new Float32Array(pos.count * 3);
      const dark = new THREE.Color('#1f4a24'), light = new THREE.Color('#5e9a46');
      for (let i = 0; i < pos.count; i++) {
        const lon = Math.atan2(pos.getZ(i), pos.getX(i));
        col.set((Math.sin(lon * 9 + Math.sin(pos.getY(i) * 40) * 0.6) > 0.2 ? dark : light).toArray(), i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return g.translate(0, T * 0.28, chestZ + 0.18);
    }
    case 'ball': return paint(sphere(0.12, seg, Math.max(4, seg >> 1)).translate(0.02, -0.1, 0.06), '#d4682b');
    case 'broom': {
      // Out in front, swept from side to side (see figures.ts).
      const top = v(-0.12, 0.25, 0.3), end = v(-0.12, -0.84, 0.95);
      const dir = end.clone().sub(top).normalize();
      const head = new THREE.ConeGeometry(0.11, 0.3, 8, 1, false).rotateX(Math.PI);
      head.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir));
      head.translate(end.x, end.y + 0.06, end.z);
      return merge([paint(rod(top, end, 0.012), '#c9b07c'), paint(head, '#8a6d3b')]);
    }
    case 'parcel': return merge([
      paint(box(0.34, 0.24, 0.26).translate(0, T * 0.46, chestZ + 0.16), '#b88a56'),
      paint(box(0.345, 0.04, 0.265).translate(0, T * 0.46, chestZ + 0.16), '#8a6a42'),
    ]);
    case 'rod': return merge([
      paint(rod(v(-0.16, T * 0.55, 0.22), v(-0.5, T + 1.6, -1.5), 0.012, 0.004), '#2b2b2b'),
      paint(new THREE.CylinderGeometry(0.02, 0.02, 0.04, 8).rotateZ(Math.PI / 2).translate(-0.16, T * 0.5, 0.2), '#a0a0a0'),
    ]);
    case 'glasses': {
      const hz = R * HS[2], hx = R * HS[0];
      const parts: THREE.BufferGeometry[] = [];
      for (const s of [-1, 1]) {
        parts.push(new THREE.TorusGeometry(R * 0.19, R * 0.022, 4, 14).rotateY(s * 0.25).translate(s * R * 0.32, R * 0.04, hz * 0.97));
        parts.push(box(R * 0.03, R * 0.03, hz * 0.9).translate(s * hx * 0.98, R * 0.07, hz * 0.45));
      }
      parts.push(box(R * 0.22, R * 0.035, R * 0.03).translate(0, R * 0.08, hz));
      return paint(merge(parts), '#2a2a2a');
    }
    case 'sunglasses': {
      const hz = R * HS[2], hx = R * HS[0];
      const parts: THREE.BufferGeometry[] = [];
      for (const s of [-1, 1]) {
        parts.push(box(R * 0.44, R * 0.24, R * 0.06).rotateY(s * 0.28).translate(s * R * 0.32, R * 0.05, hz * 0.95));
        parts.push(box(R * 0.03, R * 0.03, hz * 0.9).translate(s * hx * 0.98, R * 0.07, hz * 0.45));
      }
      parts.push(box(R * 0.22, R * 0.035, R * 0.03).translate(0, R * 0.08, hz));
      return paint(merge(parts), '#141518');
    }
    // 飞行员墨镜: thin gold frame with a brow bar, orange-red mirrored teardrop lenses.
    case 'aviators': {
      const hz = R * HS[2] * 0.95 + 0.013, hx = R * HS[0];
      const shape = new THREE.Shape();
      for (let i = 0; i <= 24; i++) {
        const a = (i / 24) * TAU, sy = Math.sin(a);
        // Flat along the top, deep and round at the bottom, the outer lower corner fuller.
        const x = Math.cos(a) * (1 + (sy < 0 ? 0.08 * Math.cos(a) : 0)), y = sy > 0 ? sy * 0.62 : sy * 1.02;
        if (i) shape.lineTo(x, y); else shape.moveTo(x, y);
      }
      const lens = (s: number, k: number) => new THREE.ShapeGeometry(shape, 1).scale(s * R * 0.27 * k, R * 0.23 * k, 1);
      const parts: THREE.BufferGeometry[] = [];
      const top = new THREE.Color('#b8321f'), bottom = new THREE.Color('#f39a35');
      for (const s of [-1, 1]) {
        const place = (g: THREE.BufferGeometry, dz: number) => g.rotateY(s * 0.2).translate(s * R * 0.31, R * 0.03, hz + dz);
        // The mirror: red at the top fading to orange, a pale glint across the upper half.
        const glass = lens(s, 1);
        const pos = glass.getAttribute('position'), col = new Float32Array(pos.count * 3), c = new THREE.Color();
        for (let i = 0; i < pos.count; i++) {
          const t = THREE.MathUtils.clamp(0.5 - pos.getY(i) / (R * 0.46), 0, 1);
          c.copy(top).lerp(bottom, t);
          if (Math.abs(pos.getY(i) - R * 0.06 + pos.getX(i) * s * 0.3) < R * 0.03) c.lerp(new THREE.Color('#ffe2c0'), 0.45);
          col.set([c.r, c.g, c.b], i * 3);
        }
        glass.setAttribute('color', new THREE.BufferAttribute(col, 3));
        parts.push(place(glass, 0.0015));
        parts.push(paint(place(lens(s, 1.1), 0), '#c9a24f'));
        // The arms run from the outer edge of each lens back over the ear.
        parts.push(paint(rod(v(s * R * 0.6, R * 0.1, hz - 0.006), v(s * hx * 0.98, R * 0.06, -R * 0.1), 0.0016, 0.0016, 4), '#b8913f'));
      }
      parts.push(paint(box(R * 0.42, R * 0.022, R * 0.02).translate(0, R * 0.155, hz + 0.004), '#c9a24f'));
      parts.push(paint(box(R * 0.14, R * 0.022, R * 0.02).translate(0, R * 0.06, hz + 0.004), '#c9a24f'));
      return merge(parts);
    }
    case 'backpack': return merge([
      // Flush contoured pack against upper-mid back with rounded top dome, front pocket, and snug shoulder straps
      paint(box(0.25, 0.33, 0.12).translate(0, T * 0.56, -(chestZ * 0.80 + 0.062)), W),
      paint(new THREE.CylinderGeometry(0.058, 0.058, 0.24, 8).rotateZ(Math.PI / 2).translate(0, T * 0.56 + 0.165, -(chestZ * 0.80 + 0.062)), W),
      paint(box(0.19, 0.13, 0.032).translate(0, T * 0.44, -(chestZ * 0.80 + 0.132)), '#cfcfcf'),
      ...[-1, 1].flatMap((s) => [
        paint(box(0.032, 0.30, 0.010).rotateX(-0.08).translate(s * 0.088, T * 0.65, chestZ * 0.84), W),
        paint(box(0.032, 0.012, chestZ * 1.66).translate(s * 0.088, T * 0.955, 0.0), W),
        paint(box(0.024, 0.012, chestZ * 1.56).translate(s * 0.112, T * 0.38, -0.01), W),
      ]),
    ]);
    case 'tote': return merge([
      // Snug shoulder tote resting against the hip with closed front + back + top shoulder-arch straps (zero floating!)
      paint(box(0.058, 0.28, 0.28).translate(0.168, T * 0.25, 0.0), W),
      paint(box(0.022, 0.38, 0.010).rotateZ(0.06).translate(0.148, T * 0.62, chestZ * 0.78), W),
      paint(box(0.022, 0.38, 0.010).rotateZ(0.06).translate(0.148, T * 0.62, -chestZ * 0.78), W),
      paint(box(0.024, 0.012, chestZ * 1.60).translate(0.138, T * 0.955, 0.0), W),
    ]);
    case 'satchel': return merge([
      // Crossbody satchel hugging hip with continuous front + back diagonal straps and opposite-shoulder top bridge
      paint(box(0.060, 0.17, 0.21).translate(0.168, T * 0.12, 0.01), W),
      paint(box(0.064, 0.07, 0.214).translate(0.168, T * 0.17, 0.01), '#d6d2c8'),
      paint(box(0.026, 0.56, 0.010).rotateZ(-0.54).translate(0.025, T * 0.56, chestZ * 0.86), W),
      paint(box(0.026, 0.56, 0.010).rotateZ(-0.54).translate(0.025, T * 0.56, -chestZ * 0.86), W),
      paint(box(0.028, 0.012, chestZ * 1.76).translate(-0.112, T * 0.955, 0.0), W),
    ]);
    case 'chain': return paint(new THREE.TorusGeometry(R * 0.42 * 1.65, 0.0055, 4, 20).rotateX(Math.PI / 2 + 0.35).translate(0, T + 0.015, 0.02), '#d4ad45');
    case 'camera': return merge([
      paint(box(0.12, 0.075, 0.055).translate(0, T * 0.62, chestZ * 0.84 + 0.032), '#1b1c1f'),
      paint(new THREE.CylinderGeometry(0.028, 0.031, 0.06, 10).rotateX(Math.PI / 2).translate(0.014, T * 0.62, chestZ * 0.84 + 0.082), '#2c2d31'),
      paint(box(0.014, 0.24, 0.006).rotateZ(-0.18).translate(0.055, T * 0.80, chestZ * 0.86), '#1b1c1f'),
      paint(box(0.014, 0.24, 0.006).rotateZ(0.18).translate(-0.055, T * 0.80, chestZ * 0.86), '#1b1c1f'),
    ]);
    case 'guitar': {
      const tilt = new THREE.Matrix4().makeRotationZ(0.5).setPosition(0, T * 0.4, -(chestZ + 0.08));
      return merge([
        paint(sphere(0.17, seg, 6).scale(1, 1.15, 0.28).translate(0, -0.1, 0), '#6b3f24'),
        paint(sphere(0.13, seg, 6).scale(1, 1.0, 0.28).translate(0, 0.14, 0), '#6b3f24'),
        paint(box(0.05, 0.5, 0.025).translate(0, 0.46, 0), '#2a1d14'),
      ]).applyMatrix4(tilt);
    }
  }
}
