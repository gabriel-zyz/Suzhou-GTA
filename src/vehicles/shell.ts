import * as THREE from 'three';
import {
  AMBER, BODY, CABIN, CHROME, DARK, DRL, GLASS, KIND, LIGHT, PLATE_EDGE, TAIL, TRIM,
  beam, box, merge, part, plateFace, roundedBox,
} from './parts';
import { PLATE_STYLE, plateCode, signCode, type Sign } from './plates';
import type { CarDef } from './cars';

// A car's body, built from its numbers (ISSUES V10, and V21 for the finer one): a side profile with
// the wheel arches cut out of it, made solid across the width by a rule that rounds it off (`form`).
//
// V21 brings it closer to a modern game's car: the profile's corners are rounded off (each cut back
// twice), the edges between the sides and the top roll over in a fillet instead of a chamfer, the
// lower sides are a fine grid that bulges out below the shoulder and in at the sills and flares over
// the wheels, with a crease along the shoulder; the windows sit in a black (or chrome) surround with
// black pillars, the windscreen has its black frit round the edge, and a panoramic roof is glass.
// The lamps, grilles, light bars, shut lines and trims are laid onto the curved body as decals that
// follow it, a few millimetres proud, so a lamp wraps round the corner of the nose as a real one does.
// Inside: shaped seats, a dashboard with its screens, the mirror and what hangs from it, and a few
// things on the back seat that a car may or may not have (the shader shows them by the car's traits:
// models.ts, cars.ts carTraits).

type V3 = THREE.Vector3;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export interface Pt { z: number; y: number; arch?: boolean }

export const area = (poly: Pt[]) => poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p.z * q.y - q.z * p.y; }, 0) / 2;

/** The part of a polygon on one side of a line: y ≥ c (`above`), y ≤ c, z ≥ c (`front`) or z ≤ c. */
export function clip(poly: Pt[], axis: 'y' | 'z', c: number, keepGreater: boolean): Pt[] {
  const inside = (p: Pt) => (keepGreater ? p[axis] >= c - 1e-9 : p[axis] <= c + 1e-9);
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if (inside(a)) out.push(a);
    if (inside(a) !== inside(b)) {
      const t = (c - a[axis]) / (b[axis] - a[axis]);
      out.push({ z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t, arch: a.arch && b.arch });
    }
  }
  return out.filter((p, i) => { const q = out[(i + 1) % out.length]; return Math.hypot(p.z - q.z, p.y - q.y) > 1e-6; });
}

/**
 * The polygon (counter-clockwise) moved in by `d(edge)` along each edge (0: that edge stays), its
 * corners where the moved edges meet.
 */
export function inset(poly: Pt[], d: (a: Pt, b: Pt) => number): Pt[] {
  const n = poly.length;
  const normals: [number, number][] = [], dists: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const dz = b.z - a.z, dy = b.y - a.y, l = Math.hypot(dz, dy) || 1;
    normals.push([-dy / l, dz / l]);
    dists.push(d(a, b));
  }
  return poly.map((p, i) => {
    const j = (i + n - 1) % n;
    const [az, ay] = normals[j], [bz, by] = normals[i], da = dists[j], db = dists[i];
    const det = az * by - ay * bz;
    let vz: number, vy: number;
    if (Math.abs(det) < 1e-4) { vz = bz * db; vy = by * db; }
    else { vz = (da * by - ay * db) / det; vy = (az * db - da * bz) / det; }
    const l = Math.hypot(vz, vy), max = 3 * Math.max(da, db);
    if (l > max && l > 0) { vz *= max / l; vy *= max / l; }
    return { z: p.z + vz, y: p.y + vy, arch: p.arch };
  });
}

/** Extra points along the run [from, to] of the polygon, at each of `marks` metres from where it starts (+) or ends (−). */
function splitAt(poly: Pt[], from: number, to: number, marks: number[]): Pt[] {
  const idx: number[] = [];
  for (let i = from; ; i = (i + 1) % poly.length) { idx.push(i); if (i === to) break; }
  const len: number[] = [0];
  for (let k = 1; k < idx.length; k++) len.push(len[k - 1] + Math.hypot(poly[idx[k]].z - poly[idx[k - 1]].z, poly[idx[k]].y - poly[idx[k - 1]].y));
  const total = len[len.length - 1];
  const cuts = marks.map((m) => (m >= 0 ? m : total + m)).filter((c) => c > 0.01 && c < total - 0.01).sort((a, b) => a - b);
  const inserts = new Map<number, Pt[]>();
  for (const c of cuts) {
    const k = len.findIndex((l) => l > c);
    if (k <= 0 || Math.abs(len[k] - c) < 0.004 || Math.abs(len[k - 1] - c) < 0.004) continue;
    const a = poly[idx[k - 1]], b = poly[idx[k]], t = (c - len[k - 1]) / (len[k] - len[k - 1]);
    if (!inserts.has(idx[k - 1])) inserts.set(idx[k - 1], []);
    inserts.get(idx[k - 1])!.push({ z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t });
  }
  const out: Pt[] = [];
  poly.forEach((p, i) => { out.push(p); for (const q of inserts.get(i) ?? []) out.push(q); });
  return out;
}

/** How far each edge of the run [from, to] is from its start and its end (by its middle), keyed by the index it starts at. */
function runEdges(poly: Pt[], from: number, to: number): Map<number, [number, number]> {
  const idx: number[] = [];
  for (let i = from; i !== to; i = (i + 1) % poly.length) idx.push(i);
  const lens = idx.map((i) => { const a = poly[i], b = poly[(i + 1) % poly.length]; return Math.hypot(b.z - a.z, b.y - a.y); });
  const total = lens.reduce((s, l) => s + l, 0);
  const out = new Map<number, [number, number]>();
  let d = 0;
  idx.forEach((i, k) => { const mid = d + lens[k] / 2; out.set(i, [mid, total - mid]); d += lens[k]; });
  return out;
}

/**
 * A side profile ([z, y] points, a third number the most a corner is rounded by, m: 0 keeps it
 * sharp) with its corners cut back `passes` times, the two ends kept.
 */
export function smoothProfile(p: ([number, number] | [number, number, number])[], passes: number, round = 0.12): Pt[] {
  let pts = p.map(([z, y, r], i) => ({ z, y, r: i === 0 || i === p.length - 1 ? 0 : r ?? round }));
  for (let pass = 0; pass < passes; pass++) {
    const out: typeof pts = [];
    pts.forEach((q, i) => {
      if (!q.r || i === 0 || i === pts.length - 1) { out.push(q); return; }
      const a = pts[i - 1], b = pts[i + 1];
      const la = Math.hypot(a.z - q.z, a.y - q.y) || 1, lb = Math.hypot(b.z - q.z, b.y - q.y) || 1;
      const ca = Math.min(la * 0.3, q.r), cb = Math.min(lb * 0.3, q.r);
      out.push({ z: q.z + ((a.z - q.z) * ca) / la, y: q.y + ((a.y - q.y) * ca) / la, r: q.r * 0.5 });
      out.push({ z: q.z + ((b.z - q.z) * cb) / lb, y: q.y + ((b.y - q.y) * cb) / lb, r: q.r * 0.5 });
    });
    pts = out;
  }
  return pts.map(({ z, y }) => ({ z, y }));
}

const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);

/** The nose (sg 1) or tail (-1) of a rounded profile at height y. */
function endZOf(prof: Pt[], y: number, sg: number): number | null {
  let best: number | null = null;
  for (let i = 0; i + 1 < prof.length; i++) {
    const { z: z1, y: y1 } = prof[i], { z: z2, y: y2 } = prof[i + 1];
    if ((y - y1) * (y - y2) > 0 || y1 === y2) continue;
    const z = z1 + ((z2 - z1) * (y - y1)) / (y2 - y1);
    if (Math.sign(z) === sg && (best === null || z * sg > best * sg)) best = z;
  }
  return best;
}

/** The top of a rounded profile over z (the bonnet, roof, boot), no lower than `bottom`. */
function topYOf(prof: Pt[], z: number, bottom: number): number {
  let y = bottom;
  for (let i = 0; i + 1 < prof.length; i++) {
    const { z: z1, y: y1 } = prof[i], { z: z2, y: y2 } = prof[i + 1];
    if ((z - z1) * (z - z2) <= 0 && z1 !== z2) y = Math.max(y, y1 + ((y2 - y1) * (z - z1)) / (z2 - z1));
  }
  return y;
}

/** Half the gap between the two panes either side of a rear door's window divider (m; the black round each pane's edge makes it some 3.6 cm across). */
const DIVIDER = 0.006;

/**
 * Where a rear door's window has its upright divider (z, unscaled), or null. A side window that runs on past the rear
 * door's shut line (a saloon's and a fastback's into the rear pillar, a hatchback's and an MPV's to the next pillar far
 * behind) is two panes on a real car: the door's own, which ends in an upright bar at the shut line, and a fixed
 * quarter light behind it on the body. Without the bar the door's window frame had nowhere to end when the door was
 * cut out of the body (panels.ts). None where a pillar stands at the shut line or within 20 cm behind it (the SUVs),
 * nor on a car with no rear doors.
 */
export function rearDivider(S: CarDef): number | null {
  if (S.doors.length < 3) return null;
  const z0 = S.doors[S.doors.length - 3];
  if (S.pillars.some((q) => z0 - q > -0.1 && z0 - q < 0.2) || z0 < Math.min(S.glass[0][0], S.glass[1][0]) + 0.15) return null;
  return z0;
}

/**
 * Where a car's lids are cut (unscaled, before the cab's shift): the bonnet's shut lines across at the foot of the
 * windscreen (`cowl`) and across the nose (`nose`), `x` out either side; the boot lid's across the deck, across the
 * tail, and either side. Straight lines on the finished body (not curving in with it towards the ends), so that the
 * shader which takes a lid out of the body and the cutter which makes the lid of it (panels.ts) can say the same
 * with planes. `top`: the top of the rounded profile; `crown`: how far the roof's edge sits under its middle.
 * Null: the car has no such lid (the nose too short, a hatch's tail). Worked out here from the car's numbers alone,
 * so cars.ts carShape has them without building anything.
 */
export function lidLines(S: CarDef): { top: number; crown: number; bonnet: { cowl: number; nose: number; x: number } | null; boot: { deck: number; tail: number; x: number } | null } {
  const prof = smoothProfile(S.profile, 2, S.round ?? 0.12);
  const half = S.wid / 2, L = S.len / 2, truck = S.extra === 'truck';
  const top = Math.max(...prof.map((p) => p.y)), bottom = Math.min(...prof.map((p) => p.y));
  const ly = S.lampY ?? 0.73, ty = (S.tailY ?? 0.9) - 0.07;
  const cowl = S.glass[3][0] + 0.04, nose = (endZOf(prof, ly + 0.1, 1) ?? L - 0.2) - 0.03;
  const tailTop = topYOf(prof, -L + 0.02, bottom), deck = S.glass[0][0] - 0.03, endTop = endZOf(prof, Math.max(ty + 0.1, tailTop - 0.04), -1);
  return {
    top, crown: S.crown ?? 0.035,
    bonnet: !truck && nose - cowl > 0.4 ? { cowl, nose, x: half - 0.13 } : null,
    boot: S.rearGlass !== false && !truck && endTop !== null && deck - endTop > 0.18 ? { deck, tail: endTop + 0.03, x: half - 0.12 } : null,
  };
}

/** Triangles of one colour and kind, with their own normals. */
export class Mesh {
  pos: number[] = [];
  nor: number[] = [];
  constructor(readonly color: string, readonly kind: number) {}
  /** A triangle; its winding is set to face its normals. */
  tri(a: V3, b: V3, c: V3, na: V3, nb = na, nc = na): void {
    const e = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    const flip = e.dot(new THREE.Vector3().add(na).add(nb).add(nc)) < 0;
    for (const [p, n] of flip ? [[a, na], [c, nc], [b, nb]] : [[a, na], [b, nb], [c, nc]]) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
    }
  }
  geometry(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    return part(g, this.color, 0, 0, 0, this.kind);
  }
}

/** What a car's shell comes as: the body and what's stuck on it, the plates, its glass (solid, and to see through), the cabin. */
export interface Shell {
  parts: THREE.BufferGeometry[];
  plates: THREE.BufferGeometry[];
  glassSolid: THREE.BufferGeometry[];
  glass: THREE.BufferGeometry[];
  cabin: THREE.BufferGeometry[];
}

type UV = [number, number];
const rect = (u0: number, v0: number, u1: number, v1: number): UV[] => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
const circle = (cu: number, cv: number, r: number, n = 12, rv = r): UV[] => Array.from({ length: n }, (_, k) => [cu + Math.cos((k / n) * Math.PI * 2) * r, cv + Math.sin((k / n) * Math.PI * 2) * rv] as UV);
const roundRect = (u0: number, v0: number, u1: number, v1: number, r: number, n = 3): UV[] => {
  const out: UV[] = [];
  const corners: [number, number, number][] = [[u1 - r, v0 + r, -Math.PI / 2], [u1 - r, v1 - r, 0], [u0 + r, v1 - r, Math.PI / 2], [u0 + r, v0 + r, Math.PI]];
  for (const [cu, cv, a0] of corners) for (let k = 0; k <= n; k++) { const a = a0 + (k / n) * (Math.PI / 2); out.push([cu + Math.cos(a) * r, cv + Math.sin(a) * r]); }
  return out;
};
const mirrorU = (shape: UV[], s: number): UV[] => shape.map(([u, v]) => [u * s, v] as UV);
/** `g` (built facing +z, +y up) turned to face `n` with its top towards `up`, and moved to `at`. */
function orient(g: THREE.BufferGeometry, n: V3, up: V3, at: V3): THREE.BufferGeometry {
  const z = n.clone().normalize(), x = new THREE.Vector3().crossVectors(up, z).normalize(), y = new THREE.Vector3().crossVectors(z, x);
  return g.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z).setPosition(at));
}

/** The gap between a tyre and its arch (m; 7 cm until ISSUES V49: the wheels sat in holes too big for them). */
const ARCH_GAP = 0.05;
/** How far in from each end the nose and the tail reach (m): the fine body cuts these finer and lets its lamps into them. */
const END_REACH = 0.55;
/** The modern slit headlamp's size against how it was first drawn (across, up). */
const SLIT: [number, number] = [1.2, 1.18];
/** The most a number plate leans back with the body it is on (rad). */
const PLATE_LEAN = 0.3;
/** How far the fine body's skin round a pocket stands off the body under it (m). */
const SKIN = 0.003;

/** Rim styles a car can come with (models.ts rimGeometry). */
export type Rim = 'five' | 'multi' | 'aero' | 'steel' | 'lux' | 'sport' | 'twin' | 'spoke';

/**
 * A car's body: the shell with its windows, the parts stuck on it, the glass (as solid panes and as
 * glass to see through), the cabin. `dz` moves it all along z (the truck's cab). `simple`: the
 * stand-in for afar, the same outline without the fillets and the small parts, and nothing inside.
 * `seat`: the driver's hip (unscaled, cars.ts seatOf).
 */
export function carShell(S: CarDef, dz: number, simple: boolean, seat: V3, fine = false): Shell {
  // (`fine`, ISSUES V49: the car nearest the player. The same outline and form as the ordinary body, cut finer; the
  // lamps and grilles are pockets let into the nose and tail with their works inside and a clear lens over them, the
  // doors' shut lines are grooves, the mirrors, handles and wipers are shaped. Everything stays where the ordinary
  // body has it, so one car's two bodies change places without a jump.)
  const half = S.wid / 2, L = S.len / 2, wr = S.wr, ar = wr + ARCH_GAP;
  const truck = S.extra === 'truck';
  const tum = S.tumble, tap = S.taper, crown = S.crown ?? 0.035, corner = S.corner ?? Math.min(0.14, S.wid * 0.075);
  const belt = S.belt;
  const prof = smoothProfile(S.profile, simple ? 1 : 2, S.round ?? 0.12);
  const top = Math.max(...prof.map((p) => p.y));
  const bottom = Math.min(...prof.map((p) => p.y));
  const APILLAR = 0.11, FRIT = 0.045;
  /** Fillets: where the sides roll over into the top, below the belt and round the glasshouse. */
  const RL = simple ? 0 : Math.min(S.fillet ?? 0.085, APILLAR - 0.01), RU = simple ? 0 : 0.05;
  const flare = simple ? 0 : S.flare ?? 0.012;
  const creaseY = simple || S.crease === 0 ? null : belt - (S.crease ?? 0.15);
  const modern = !!(S.bar || S.front === 'closed' || S.handles === 'flush');

  // The silhouette: the rounded profile and the arches over the wheels, counter-clockwise.
  let outline: Pt[] = prof.map((p) => ({ ...p }));
  if (fine) {
    // The nose and the tail in short steps (the lamps' pockets are cut out of them).
    const out: Pt[] = [];
    outline.forEach((p, i) => {
      out.push(p);
      const q = outline[i + 1];
      if (!q || Math.min(Math.abs(p.z), Math.abs(q.z)) < L - END_REACH) return;
      const n = Math.ceil(Math.hypot(q.z - p.z, q.y - p.y) / 0.06);
      for (let k = 1; k < n; k++) out.push({ z: p.z + ((q.z - p.z) * k) / n, y: p.y + ((q.y - p.y) * k) / n });
    });
    outline = out;
  }
  // (The arches come down past the axles to the sill, ISSUES V49: the sill is the profile's bottom, not the axle's height.)
  const archFrom = -Math.asin(THREE.MathUtils.clamp((wr - prof[0].y) / ar, 0, 0.9));
  for (const cz of [...S.wheels].sort((a, b) => b - a)) {
    const segs = simple ? 5 : fine ? 22 : 10;
    for (let k = 0; k <= segs; k++) {
      const a = archFrom + ((Math.PI - 2 * archFrom) * k) / segs;
      outline.push({ z: cz + Math.cos(a) * ar, y: Math.max(prof[0].y, wr + Math.sin(a) * ar), arch: true });
    }
  }
  if (area(outline) < 0) outline.reverse();

  /** Across the lower side: in at the sills, out at the shoulder, rolled in at the belt; a step out along the crease. */
  const section = (y: number): number => {
    const t = THREE.MathUtils.clamp((y - bottom) / Math.max(0.1, belt - bottom), 0, 1);
    let k = 1 - 0.028 * (1 - smooth(0, 0.6, t)) ** 2 - 0.016 * smooth(0.8, 1, t);
    // The shoulder's crease: a step out along it, and under it the side drawn in a little, easing back out a hand's
    // breadth lower (ISSUES V49: at 4 mm the line hardly showed and the sides read as blown up; the car is no wider).
    if (creaseY !== null) {
      const over = smooth(creaseY - 0.004, creaseY + 0.004, y);
      k += 0.004 * over - 0.007 * (1 - over) * smooth(creaseY - 0.2, creaseY, y);
    }
    return k;
  };
  /** Out over the wheels (the wings flared round the arches). */
  const flareAt = (y: number, z: number): number => {
    if (!flare) return 0;
    let f = 0;
    for (const cz of S.wheels) f = Math.max(f, 1 - smooth(ar - 0.02, ar + 0.22, Math.hypot(z - cz, y - wr)));
    return f * flare;
  };
  /** The body's form: in at the top, in at the ends, crowned across, corners rounded in plan, tucked in underneath. */
  const form = (x: number, y: number, z: number): V3 => {
    const ax = Math.min(1, Math.abs(x) / half), az = Math.min(1, Math.abs(z) / L);
    let kx = (1 - tum * smooth(belt, top, y)) * (1 - tap * az ** 5) * section(y);
    if (y < wr + 0.12) kx *= 1 - 0.06 * (1 - smooth(0.2, wr + 0.12, y));
    return V(
      x * kx + Math.sign(x) * flareAt(y, z) * ax ** 6,
      y - crown * ax * ax * smooth(belt - 0.22, belt + 0.04, y),
      z - Math.sign(z) * corner * ax ** 2.2 * smooth(L - 0.75, L, Math.abs(z)) + dz,
    );
  };

  // Split at the belt: the lower body, and the glasshouse above it (counter-clockwise: over the
  // roof from the nose back, down the rear window, along the belt, up the windscreen).
  const lower = clip(outline, 'y', belt, false);
  let upper = clip(outline, 'y', belt, true);
  if (area(upper) < 0) upper.reverse();
  const onBelt = (a: Pt, b: Pt) => Math.abs(a.y - belt) < 1e-6 && Math.abs(b.y - belt) < 1e-6;
  const nearest = (q: [number, number]) => upper.reduce((bi, p, i) => (Math.hypot(p.z - q[0], p.y - q[1]) < Math.hypot(upper[bi].z - q[0], upper[bi].y - q[1]) ? i : bi), 0);
  const beltEnd = (front: boolean) => {
    let best = -1;
    upper.forEach((p, i) => { if (Math.abs(p.y - belt) < 1e-6 && (best < 0 || (front ? p.z > upper[best].z : p.z < upper[best].z))) best = i; });
    return best;
  };
  const rearGlass = S.rearGlass !== false;
  // Bands round the screens (paint, then the black frit) and round the roof's glass, as points of their own.
  upper = splitAt(upper, beltEnd(true), nearest(S.glass[2]), [0.05, 0.095, -0.1, -0.06]);
  if (rearGlass) upper = splitAt(upper, nearest(S.glass[1]), beltEnd(false), [0.06, 0.1, -0.095, -0.05]);
  if (S.roof === 'black') upper = splitAt(upper, nearest(S.glass[2]), nearest(S.glass[1]), [0.12, -0.12]);
  // A glass roof (the user 11-27: a roof all of glass looked odd): one panel in the middle of the roof as real ones
  // are, not the whole roof. It starts behind the header over the windscreen and is PANO.len long at most, stopping
  // short of the rear window's header; the
  // roof's rails stay either side of it and a black frit runs round its edge (across the car on the screens' own
  // columns, APILLAR and FRIT in from the sides: no more triangles, car-budget). The rest of the roof is paint.
  // [from, to] along the roof from the windscreen's top, or null: no room for one.
  const PANO = { head: 0.2, tail: 0.24, len: 1.1, rail: APILLAR, frit: FRIT };
  let panoRun: [number, number] | null = null;
  if (S.roof === 'pano' && !simple) {
    const first = runEdges(upper, nearest(S.glass[2]), nearest(S.glass[1])).values().next().value;
    const total = first ? first[0] + first[1] : 0, to = Math.min(PANO.head + PANO.len, total - PANO.tail);
    if (to - PANO.head > 0.45) {
      panoRun = [PANO.head, to];
      upper = splitAt(upper, nearest(S.glass[2]), nearest(S.glass[1]), [PANO.head, PANO.head + PANO.frit, to - PANO.frit, to]);
    }
  }
  /** What each edge of the glasshouse's top is: a screen's glass or frit, the roof's glass or the frit round it, or the roof (none: paint). */
  const tags = new Map<number, 'glass' | 'frit' | 'pano' | 'panoFrit' | 'roof'>();
  /** A screen's run: paint for its first `p0` m (last `p1`), then black frit up to `f0` (`f1`), glass between. */
  const screen = (from: number, to: number, p0: number, f0: number, f1: number, p1: number) => {
    for (const [i, [ds, de]] of runEdges(upper, from, to)) {
      if (ds < p0 || de < p1) continue;
      tags.set(i, ds < f0 || de < f1 ? 'frit' : 'glass');
    }
  };
  for (const [i, [ds]] of runEdges(upper, nearest(S.glass[2]), nearest(S.glass[1]))) {
    const inPano = panoRun && ds > panoRun[0] && ds < panoRun[1];
    tags.set(i, inPano ? (ds > panoRun![0] + PANO.frit && ds < panoRun![1] - PANO.frit ? 'pano' : 'panoFrit') : 'roof');
  }
  screen(beltEnd(true), nearest(S.glass[2]), 0.05, 0.095, 0.1, 0.06);
  if (rearGlass) screen(nearest(S.glass[1]), beltEnd(false), 0.06, 0.1, 0.095, 0.05);
  const rearTopZ = upper[nearest(S.glass[1])].z;

  const meshes = new Map<string, Mesh>();
  const mesh = (color: string, kind: number) => {
    const k = `${color}|${kind}`;
    let m = meshes.get(k);
    if (!m) meshes.set(k, (m = new Mesh(color, kind)));
    return m;
  };
  const paint = mesh(BODY, KIND.paint);
  const paintIn = (y: number) => (S.lower && y < (S.lowerY ?? 0) ? mesh(S.lower, KIND.trim) : paint);
  const black = mesh(DARK, KIND.trim);
  const chrome = mesh(CHROME, KIND.chrome);
  const glassSolid = new Mesh(GLASS, KIND.glass), glassClear = new Mesh(GLASS, KIND.glass);
  /** The cabin's inside of the glasshouse's panels, for looking in through the windows. */
  const lining = new Mesh(CABIN, KIND.cabin);

  // ---------- the strips over the top and round the ends ----------

  interface Col { x: number; inset: number }
  const columns = (R: number, interior: number[]): Col[] => {
    const F = fine ? 4 : 2, cols: Col[] = [];
    if (R > 0) {
      for (let j = 0; j <= F; j++) { const t = (Math.PI / 2) * (j / F); cols.push({ x: -half + R * (1 - Math.sin(t)), inset: R * (1 - Math.cos(t)) }); }
      for (let j = F; j >= 0; j--) { const t = (Math.PI / 2) * (j / F); cols.push({ x: half - R * (1 - Math.sin(t)), inset: R * (1 - Math.cos(t)) }); }
    } else cols.push({ x: -half, inset: 0 }, { x: half, inset: 0 });
    for (const x of interior) if (Math.abs(x) < half - R - 0.005) cols.push({ x, inset: 0 });
    return cols.sort((a, b) => a.x - b.x).filter((c, i, all) => i === 0 || c.x - all[i - 1].x > 1e-4);
  };
  const across = (step: number) => { const w = half - RL, n = Math.ceil((2 * w) / step); return Array.from({ length: n - 1 }, (_, i) => -w + ((2 * w) * (i + 1)) / n); };
  const lowerCols = columns(RL, simple ? [] : fine ? across(0.085) : [-half * 0.55, 0, half * 0.55]);
  const pillarXs = [half - APILLAR, half - APILLAR - FRIT];
  const upperCols = columns(RU, simple ? [-half + APILLAR, half - APILLAR] : [...pillarXs, ...pillarXs.map((x) => -x), 0, ...(fine ? [-0.5, -0.25, 0.25, 0.5].map((k) => k * half) : [])]);

  /**
   * A band of the body across the width along each edge of `poly` (but those `skip` says), in
   * `cols` columns: the outer ones roll down into the sides (the polygon moved in by their inset,
   * times `factor` of the edge). Normals smooth across the columns and along the outline but at
   * sharp corners. `pick` the mesh for each quad (null: none); `line`: a lining inside too.
   */
  /** The fine body's quads on the nose and the tail, kept back until the pockets cut into them are known (flushEnds). */
  const deferred: { sg: number; x0: number; x1: number; y0: number; y1: number; emit: () => void }[] = [];
  const strip = (poly: Pt[], cols: Col[], factor: (a: Pt, b: Pt) => number, skip: (a: Pt, b: Pt) => boolean, pick: (a: Pt, b: Pt, k: number, i: number) => Mesh | null, line: boolean, ends = false) => {
    const n = poly.length, K = cols.length;
    const cache = new Map<number, Pt[]>();
    const P = cols.map((c) => {
      if (c.inset <= 0) return poly;
      let q = cache.get(c.inset);
      if (!q) cache.set(c.inset, (q = inset(poly, (a, b) => factor(a, b) * c.inset)));
      return q;
    });
    const Vg = Array.from({ length: n }, (_, i) => cols.map((c, k) => form(c.x, P[k][i].y, P[k][i].z)));
    const skipped = Array.from({ length: n }, (_, i) => skip(poly[i], poly[(i + 1) % n]));
    const dirs = Array.from({ length: n }, (_, i) => { const a = poly[i], b = poly[(i + 1) % n], l = Math.hypot(b.z - a.z, b.y - a.y) || 1; return [(b.z - a.z) / l, (b.y - a.y) / l]; });
    const isArch = (i: number) => !!(poly[i].arch && poly[(i + 1) % n].arch);
    const along = (i: number, j: number) => !skipped[i] && !skipped[j] && isArch(i) === isArch(j) && dirs[i][0] * dirs[j][0] + dirs[i][1] * dirs[j][1] > 0.8;
    const QN: (V3 | null)[][] = Array.from({ length: n }, (_, i) => cols.slice(0, K - 1).map((_, k) => {
      if (skipped[i]) return null;
      const a = Vg[i][k], b = Vg[i][k + 1], c = Vg[(i + 1) % n][k];
      const nn = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
      if (nn.lengthSq() < 1e-14) { const d = Vg[(i + 1) % n][k + 1]; nn.subVectors(d, c).cross(new THREE.Vector3().subVectors(a, c)); }
      return nn.normalize();
    }));
    const nAt = (i: number, ii: number, kk: number) => {
      const edges = [i], other = ii === i ? (i - 1 + n) % n : (i + 1) % n;
      if (!simple && along(i, other)) edges.push(other);
      const sum = new THREE.Vector3();
      for (const e of edges) for (const c of [kk - 1, kk]) if (c >= 0 && c < K - 1 && QN[e][c]) sum.add(QN[e][c]!);
      return sum.lengthSq() > 0 ? sum.normalize() : QN[i][Math.min(kk, K - 2)]!.clone();
    };
    for (let i = 0; i < n; i++) {
      if (skipped[i]) continue;
      const a = poly[i], b = poly[(i + 1) % n], i1 = (i + 1) % n;
      for (let k = 0; k < K - 1; k++) {
        const m = pick(a, b, k, i);
        if (!m) continue;
        const p0 = Vg[i][k], q0 = Vg[i][k + 1], p1 = Vg[i1][k], q1 = Vg[i1][k + 1];
        const np0 = nAt(i, i, k), nq0 = nAt(i, i, k + 1), np1 = nAt(i, i1, k), nq1 = nAt(i, i1, k + 1);
        const sg = ends && fine && !isArch(i) && a.z * b.z > 0 && Math.min(Math.abs(a.z), Math.abs(b.z)) > L - END_REACH ? Math.sign(a.z) : 0;
        if (sg) {
          const ys = [P[k][i].y, P[k][i1].y, P[k + 1][i].y, P[k + 1][i1].y];
          deferred.push({ sg, x0: cols[k].x, x1: cols[k + 1].x, y0: Math.min(...ys), y1: Math.max(...ys), emit: () => { m.tri(p0, q0, q1, np0, nq0, nq1); m.tri(p0, q1, p1, np0, nq1, np1); } });
          continue;
        }
        m.tri(p0, q0, q1, np0, nq0, nq1);
        m.tri(p0, q1, p1, np0, nq1, np1);
        // The lining inside (not under the fillets, too small to see from in there).
        if (line && !simple && m !== glassClear && m !== glassSolid && cols[k].inset === 0 && cols[k + 1].inset === 0) {
          const inn = (p: V3, nn: V3) => p.clone().addScaledVector(nn, -0.012);
          lining.tri(inn(p0, np0), inn(q1, nq1), inn(q0, nq0), np0.clone().negate(), nq1.clone().negate(), nq0.clone().negate());
          lining.tri(inn(p0, np0), inn(p1, np1), inn(q1, nq1), np0.clone().negate(), np1.clone().negate(), nq1.clone().negate());
        }
      }
    }
  };

  // ---------- the sides ----------

  /** Where the doors' shut lines start from (the sill). */
  const doorSill = Math.max(wr + 0.05, prof[0].y + 0.08);
  /** The fine body's shut lines down the sides: grooves, GROOVE[0] half across their floor, GROOVE[1] at their lips, GROOVE[2] deep. */
  const GROOVE = [0.002, 0.0045, 0.007];
  const grooveLines = (at: number) => [at - GROOVE[1], at - GROOVE[0], at + GROOVE[0], at + GROOVE[1]];
  const grooveAt = (z: number, y: number): number => {
    if (!fine || !S.doors.length) return 0;
    const dip = (d: number) => 1 - THREE.MathUtils.clamp((Math.abs(d) - GROOVE[0]) / (GROOVE[1] - GROOVE[0]), 0, 1);
    let g = 0;
    if (y > doorSill - GROOVE[1] - 1e-6 && y < belt - 1e-4) for (const d of S.doors) g = Math.max(g, dip(z - d));
    if (S.doors.length >= 2 && z > S.doors[0] - GROOVE[1] - 1e-6 && z < S.doors[S.doors.length - 1] + GROOVE[1] + 1e-6) g = Math.max(g, dip(y - doorSill));
    return g;
  };
  /** The side's skin at (z, y), its shut lines sunk into it on the fine body. */
  const sidePoint = (s: number, z: number, y: number): V3 => {
    const p = form(s * half, y, z), g = grooveAt(z, y);
    if (g > 0) p.x -= s * g * GROOVE[2];
    return p;
  };
  /** The side's surface at (z, y) on side s, and its normal (outward). */
  const sideNormal = (s: number, z: number, y: number, hint = 0): V3 => {
    const e = 0.004;
    const y0 = hint > 0 ? y : y - e, y1 = hint < 0 ? y : y + e;
    const dy = form(s * half, y1, z).sub(form(s * half, y0, z));
    const dzv = form(s * half, y, z + e).sub(form(s * half, y, z - e));
    const nn = new THREE.Vector3().crossVectors(dzv, dy).normalize();
    if (nn.x * s < 0) nn.negate();
    return nn;
  };

  /**
   * A flat side of a polygon (in z, y) at x = ±half, as a grid fine enough to take the side's curve:
   * each cell of it cut to the polygon (`rows` its heights). Both sides.
   */
  const gridSide = (poly: Pt[], rows: number[], pick: (y: number) => Mesh) => {
    const zs0 = poly.map((p) => p.z), z0 = Math.min(...zs0), z1 = Math.max(...zs0);
    const nz = Math.max(2, Math.ceil((z1 - z0) / (fine ? 0.12 : 0.24)));
    let zs: number[] = Array.from({ length: nz + 1 }, (_, i) => z0 + ((z1 - z0) * i) / nz);
    if (fine) {
      // Lines either side of each shut line, for its groove; the grid's own lines too near them go.
      const extra = S.doors.flatMap(grooveLines).filter((z) => z > z0 + 1e-4 && z < z1 - 1e-4);
      zs = [...zs.filter((z) => !extra.some((e) => Math.abs(e - z) < 0.02)), ...extra].sort((a, b) => a - b);
    }
    const nzs = zs.length - 1;
    const tris: [number, number][][] = [];
    for (let r = 0; r + 1 < rows.length; r++) {
      for (let c = 0; c < nzs; c++) {
        const piece = clip(clip(clip(clip(poly, 'z', zs[c], true), 'z', zs[c + 1], false), 'y', rows[r], true), 'y', rows[r + 1], false);
        if (piece.length < 3 || Math.abs(area(piece)) < 1e-6) continue;
        const contour = piece.map((p) => new THREE.Vector2(p.z, p.y));
        for (const f of THREE.ShapeUtils.triangulateShape(contour, [])) tris.push(f.map((i) => [contour[i].x, contour[i].y] as [number, number]));
      }
    }
    for (const s of [1, -1]) {
      for (const t of tris) {
        const cy = (t[0][1] + t[1][1] + t[2][1]) / 3;
        const hint = creaseY === null ? 0 : cy > creaseY ? 1 : -1;
        const v = t.map(([z, y]) => sidePoint(s, z, y));
        const nn = t.map(([z, y]) => sideNormal(s, z, y, creaseY !== null && Math.abs(y - creaseY) < 1e-4 ? hint : 0));
        // (Black down in a shut line's groove.)
        (fine && grooveAt((t[0][0] + t[1][0] + t[2][0]) / 3, cy) > 0.95 ? black : pick(cy)).tri(v[0], v[1], v[2], nn[0], nn[1], nn[2]);
      }
    }
  };

  /** A flat side with holes (the glasshouse's, round the windows): its triangles, both sides, `line` a lining inside. */
  const holeySide = (poly: Pt[], holes: Pt[][], m: Mesh, line: boolean) => {
    const contour = poly.map((p) => new THREE.Vector2(p.z, p.y));
    const hs = holes.map((h) => h.map((p) => new THREE.Vector2(p.z, p.y)));
    const all = [...contour, ...hs.flat()];
    const faces = THREE.ShapeUtils.triangulateShape(contour, hs);
    for (const s of [1, -1]) {
      for (const f of faces) {
        const v = f.map((i) => form(s * half, all[i].y, all[i].x));
        const nn = f.map((i) => sideNormal(s, all[i].x, all[i].y));
        m.tri(v[0], v[1], v[2], nn[0], nn[1], nn[2]);
        if (line && !simple) {
          const inn = v.map((p, j) => p.clone().addScaledVector(nn[j], -0.012));
          lining.tri(inn[0], inn[2], inn[1], nn[0].clone().negate(), nn[2].clone().negate(), nn[1].clone().negate());
        }
      }
    }
  };

  // The lower body, split at the two-tone line if it has one.
  const cutY = S.lower ? S.lowerY! : null;
  const onCut = (a: Pt, b: Pt) => cutY !== null && Math.abs(a.y - cutY) < 1e-6 && Math.abs(b.y - cutY) < 1e-6;
  const bands = cutY !== null ? [clip(lower, 'y', cutY, false), clip(lower, 'y', cutY, true)] : [lower];
  /** How much an edge rolls over into the side: the arches and the underside a little. */
  const lowFactor = (a: Pt, b: Pt) => (onBelt(a, b) || onCut(a, b) ? 0 : a.arch && b.arch ? 0.3 : Math.max(a.y, b.y) < bottom + 0.05 && Math.abs(a.y - b.y) < 0.05 ? 0.5 : 1);
  const rows: number[] = [];
  {
    const step = (y: number) => (y > belt - 0.3 ? 0.085 : 0.15) * (fine ? 0.5 : 1);
    for (let y = bottom; y < belt - 1e-3; y += step(y)) rows.push(y);
    rows.push(belt);
    if (fine && S.doors.length >= 2) { const extra = grooveLines(doorSill); rows.splice(0, rows.length, ...rows.filter((r) => !extra.some((e) => Math.abs(e - r) < 0.015)), ...extra); }
    if (creaseY !== null && !rows.some((r) => Math.abs(r - creaseY) < 0.01)) rows.push(creaseY);
    if (cutY !== null) rows.push(cutY);
    rows.sort((a, b) => a - b);
  }
  for (const band of bands) {
    if (band.length < 3) continue;
    if (area(band) < 0) band.reverse();
    const ch = RL > 0 ? inset(band, (a, b) => lowFactor(a, b) * RL) : band;
    if (simple) holeySide(ch, [], paintIn((Math.min(...ch.map((p) => p.y)) + Math.max(...ch.map((p) => p.y))) / 2), false);
    else gridSide(ch, rows.filter((r) => r >= Math.min(...ch.map((p) => p.y)) - 1e-6 && r <= Math.max(...ch.map((p) => p.y)) + 1e-6), (y) => paintIn(y));
    strip(band, lowerCols, lowFactor, onCut, (a, b) => {
      if (onBelt(a, b)) return mesh(CABIN, KIND.cabin);
      // Under the car and inside the wheel arches.
      if ((a.arch && b.arch) || (Math.max(a.y, b.y) < bottom + 0.05 && Math.abs(a.y - b.y) < 0.05)) return black;
      return paintIn((a.y + b.y) / 2);
    }, false, true);
  }

  // The glasshouse: sides with the windows in their surround, and the band over the top with the screens in it.
  const upperC = RU > 0 ? inset(upper, (a, b) => (onBelt(a, b) ? 0 : RU)) : upper;
  const frame = inset(upper, (a, b) => (onBelt(a, b) ? 0.03 : 0.06));
  const gz0 = Math.min(S.glass[0][0], S.glass[1][0]), gz1 = Math.max(S.glass[2][0], S.glass[3][0]);
  const opening = clip(clip(clip(frame, 'z', gz0, true), 'z', gz1, false), 'y', belt + 0.03, true);
  const cuts = [gz0, ...S.pillars.flatMap((z) => [z - 0.05, z + 0.05]), gz1];
  // The side windows: between the pillars, or only over the stretches given (an ambulance's), no higher than winTop.
  const spans: [number, number][] = (S.windows ?? Array.from({ length: cuts.length / 2 }, (_, i) => [cuts[2 * i], cuts[2 * i + 1]] as [number, number])).map((q) => [q[0], q[1]] as [number, number]);
  // The rear door's window divider (rearDivider): the pane it stands in becomes two (not on the stand-in for afar).
  const div = simple ? null : rearDivider(S);
  if (div !== null) {
    const i = spans.findIndex(([za, zb]) => div - DIVIDER > za + 0.08 && div + DIVIDER < zb - 0.08);
    if (i >= 0) spans.splice(i, 1, [spans[i][0], div - DIVIDER], [div + DIVIDER, spans[i][1]]);
  }
  /** How far a pane's edge is drawn in: less along the divider, which is a narrow bar, than round the rest. */
  const edgeIn = (d: number) => (a: Pt, b: Pt) => (div !== null && Math.abs(a.z - b.z) < 1e-6 && Math.abs(Math.abs(a.z - div) - DIVIDER) < 1e-6 ? d * 0.35 : d);
  const panes: Pt[][] = [];
  for (const [za, zb] of spans) {
    let pane = clip(clip(frame, 'z', za, true), 'z', zb, false);
    pane = clip(pane, 'y', belt + 0.03, true);
    if (S.winTop !== undefined) pane = clip(pane, 'y', S.winTop, false);
    if (pane.length >= 3 && Math.abs(area(pane)) > 0.01) panes.push(area(pane) < 0 ? pane.reverse() : pane);
  }
  const shrink = (p: Pt[], d: number) => inset(area(p) < 0 ? [...p].reverse() : p, () => d);
  const shrinkPane = (p: Pt[], d: number) => inset(area(p) < 0 ? [...p].reverse() : p, edgeIn(d));
  if (simple || opening.length < 3 || S.windows) {
    // Windows cut straight into the panels (a van's), each in a black rubber surround.
    if (simple || !S.windows) holeySide(upperC, panes, paint, true);
    else {
      const inner = panes.map((p) => shrinkPane(p, 0.025)).filter((p) => p.length >= 3 && area(p) > 0.004);
      holeySide(upperC, panes, paint, true);
      panes.forEach((p, i) => { if (inner[i]) holeySide(p, [inner[i]], black, false); });
      panes.splice(0, panes.length, ...inner);
    }
  }
  else {
    // The paint round the opening, a surround line (black, or chrome on the grand cars), the pillars black (or paint on the old ones).
    const op = area(opening) < 0 ? [...opening].reverse() : opening;
    const inner = shrink(op, 0.018);
    holeySide(upperC, [op], paint, true);
    // (The seal round the opening matt black rubber, the pillars and the windows' edges gloss black, as on a real car:
    // in the trim's own dull black the whole surround lit up a flat brown in the sun.)
    const seal = mesh('#050506', KIND.trim), pillar = mesh('#0a0b0c', KIND.chrome);
    holeySide(op, [inner], S.trim === 'chrome' ? chrome : seal, false);
    const ok = (p: Pt[]) => p.length >= 3 && area(p) > 0.004;
    const mid = panes.map((p) => shrinkPane(p, 0.018)), glassIn = panes.map((p) => shrinkPane(p, 0.034));
    const keep = panes.map((_, i) => ok(mid[i]) && ok(glassIn[i]));
    if (S.pillarsPaint) {
      // The pillars in the paint, a black line round each window.
      holeySide(inner, mid.filter((_, i) => keep[i]), paint, false);
      mid.forEach((p, i) => { if (keep[i]) holeySide(p, [glassIn[i]], seal, false); });
    } else holeySide(inner, glassIn.filter((_, i) => keep[i]), pillar, false);
    const kept = glassIn.filter((_, i) => keep[i]);
    panes.splice(0, panes.length, ...kept);
  }
  for (const pane of panes) {
    const contour = pane.map((p) => new THREE.Vector2(p.z, p.y));
    for (const f of THREE.ShapeUtils.triangulateShape(contour, [])) {
      for (const s of [1, -1]) {
        const v = f.map((i) => form(s * half, contour[i].y, contour[i].x).add(V(-s * 0.004)));
        const nn = f.map((i) => sideNormal(s, contour[i].x, contour[i].y));
        glassSolid.tri(v[0], v[1], v[2], nn[0], nn[1], nn[2]);
        glassClear.tri(v[0], v[1], v[2], nn[0], nn[1], nn[2]);
      }
    }
  }
  const frit = black, roofBlack = mesh('#141518', KIND.chrome);
  // (A glass roof's panel: dark privacy glass one can't see in through, mirroring the sky at a slant; a matt black frit round it.)
  const roofGlass = mesh('#07090b', KIND.chrome), roofFrit = mesh('#050506', KIND.trim);
  const between = (k: number, lim: number) => upperCols[k].x >= -lim - 1e-6 && upperCols[k + 1].x <= lim + 1e-6;
  strip(upper, upperCols, (a, b) => (onBelt(a, b) ? 0 : 1), onBelt, (_a, _b, k, i) => {
    const t = tags.get(i);
    if ((t === 'glass' || t === 'frit') && between(k, half - APILLAR)) return t === 'glass' && between(k, half - APILLAR - FRIT) ? glassClear : frit;
    if ((t === 'pano' || t === 'panoFrit') && between(k, half - PANO.rail)) return t === 'pano' && between(k, half - PANO.rail - PANO.frit) ? roofGlass : roofFrit;
    if (t === 'roof' && S.roof === 'black' && between(k, half - RU - 0.01)) return roofBlack;
    return paint;
  }, true);
  // The same screens, solid, for the parked cars (and the roof's glass in both).
  strip(upper, upperCols, (a, b) => (onBelt(a, b) ? 0 : 1), onBelt, (_a, _b, k, i) => (tags.get(i) === 'glass' && between(k, half - APILLAR - FRIT) ? glassSolid : null), false);

  // ---------- parts stuck on ----------
  const parts: THREE.BufferGeometry[] = [];
  const plates: THREE.BufferGeometry[] = [];
  /** The nose (sg 1) or tail (-1) of the profile at height y. */
  const endZ = (y: number, sg: number): number | null => endZOf(prof, y, sg);
  /** The top of the profile over z (the bonnet, roof, boot). */
  const topY = (z: number): number => topYOf(prof, z, bottom);
  /** The nose (sg 1) or tail at (x, y), rolled back round the fillet at the sides. */
  const endAt = (x: number, y: number, sg: number): V3 | null => {
    let z = endZ(y, sg);
    if (z === null) return null;
    const out = Math.abs(x) - (half - RL);
    if (RL > 0 && out > 0) {
      const t = Math.asin(THREE.MathUtils.clamp(1 - (half - Math.min(Math.abs(x), half)) / RL, 0, 1));
      z -= sg * RL * (1 - Math.cos(t));
    }
    return form(Math.min(Math.abs(x), half) * Math.sign(x), y, z);
  };
  type Surface = (u: number, v: number) => V3 | null;
  /** Where (u, v) is on a surface and its normal there (towards `ref`'s side). */
  const frameOf = (f: Surface, u: number, v: number, ref: V3): [V3, V3] | null => {
    const p = f(u, v);
    if (!p) return null;
    const e = 0.004;
    const a = f(u + e, v), b = f(u - e, v), c = f(u, v + e), d = f(u, v - e);
    if (!a || !b || !c || !d) return [p, ref.clone().normalize()];
    const nn = new THREE.Vector3().subVectors(a, b).cross(new THREE.Vector3().subVectors(c, d)).normalize();
    if (nn.dot(ref) < 0) nn.negate();
    return [p, nn];
  };
  const endSurfs: Record<number, Surface> = { 1: (x, y) => endAt(x, y, 1), [-1]: (x, y) => endAt(x, y, -1) };
  const noseSurf = (sg: number): Surface => endSurfs[sg];
  /** What is laid on the fine body's nose and tail goes over the skin round its pockets. */
  const lifted = (surf: Surface, out: number) => (fine && (surf === endSurfs[1] || surf === endSurfs[-1]) ? out + SKIN : out);
  const sideSurf = (s: number): Surface => (z, y) => form(s * half, y, z);
  const topSurf: Surface = (x, z) => form(x, topY(z), z);
  const noseRef = (sg: number, x: number) => V(x / half * 0.9, 0.15, sg);
  /**
   * A flat shape (u, v) laid onto a surface (u, v → a point) and lifted `out` off it; cut finer so it
   * follows the curve. `ref` says which way is out at (u, v).
   */
  const decal = (m: Mesh, shape: UV[], surf: Surface, ref: (u: number, v: number) => V3, out: number, cell = 0.14) => {
    if (shape.length < 3) return;
    out = lifted(surf, out);
    const contour = shape.map(([u, v]) => new THREE.Vector2(u, v));
    const faces = THREE.ShapeUtils.triangulateShape(contour, []);
    const put = (u: number, v: number): [V3, V3] | null => {
      const f = frameOf(surf, u, v, ref(u, v));
      return f ? [f[0].addScaledVector(f[1], out), f[1]] : null;
    };
    const emit = (a: UV, b: UV, c: UV, depth: number) => {
      const l = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(c[0] - a[0], c[1] - a[1]));
      if (l > cell && depth < 2) {
        const ab: UV = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], bc: UV = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2], ca: UV = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2];
        emit(a, ab, ca, depth + 1); emit(ab, b, bc, depth + 1); emit(ca, bc, c, depth + 1); emit(ab, bc, ca, depth + 1);
        return;
      }
      const pa = put(...a), pb = put(...b), pc = put(...c);
      if (pa && pb && pc) m.tri(pa[0], pb[0], pc[0], pa[1], pb[1], pc[1]);
    };
    for (const f of faces) emit(shape[f[0]], shape[f[1]], shape[f[2]], 0);
  };
  /** A line `w` wide along a path on a surface (u, v at t: 0..1), `out` proud of it. */
  const ribbon = (m: Mesh, path: (t: number) => UV, surf: Surface, ref: (u: number, v: number) => V3, w: number, out: number, n = 8) => {
    out = lifted(surf, out);
    const pts: [V3, V3][] = [];
    for (let j = 0; j <= n; j++) {
      const [u, v] = path(j / n);
      const f = frameOf(surf, u, v, ref(u, v));
      if (!f) return;
      pts.push([f[0].addScaledVector(f[1], out), f[1]]);
    }
    for (let j = 0; j < n; j++) {
      const [a, na] = pts[j], [b, nb] = pts[j + 1];
      const t = new THREE.Vector3().subVectors(b, a);
      const sa = new THREE.Vector3().crossVectors(t, na).normalize().multiplyScalar(w / 2), sb = new THREE.Vector3().crossVectors(t, nb).normalize().multiplyScalar(w / 2);
      m.tri(a.clone().sub(sa), b.clone().sub(sb), b.clone().add(sb), na, nb, nb);
      m.tri(a.clone().sub(sa), b.clone().add(sb), a.clone().add(sa), na, nb, na);
    }
  };
  /** Puts `g` (built facing +z) on the nose or tail at (x, y), `out` proud of it; `upright` (half its height, m): a plate, kept near upright. */
  const stick = (g: THREE.BufferGeometry, x: number, y: number, sg: number, out = 0.01, upright: number | false = false): boolean => {
    const P0 = endAt(x, y, sg);
    if (!P0) return false;
    const at = (dx: number, dy: number) => endAt(x + dx, y + dy, sg) ?? P0;
    const tx = at(0.03, 0).sub(at(-0.03, 0)), ty = at(0, 0.03).sub(at(0, -0.03));
    if (upright) {
      // Leaning back with the body it is on, as a plate screwed to a bumper does, but no further than PLATE_LEAN: stood
      // straight up on a nose that leans, it hung in the air a few centimetres off it ("车牌像浮在车外", ISSUES V49).
      ty.normalize();
      const lean = Math.acos(THREE.MathUtils.clamp(ty.y, -1, 1));
      if (lean > PLATE_LEAN) {
        ty.lerp(V(0, 1, 0), 1 - PLATE_LEAN / lean).normalize();
        // (Its lower or upper edge would be in the body by this much: out it comes.)
        out += (upright as number) * Math.tan(lean - PLATE_LEAN);
      }
    }
    const nz = new THREE.Vector3().crossVectors(tx, ty).normalize().multiplyScalar(sg);
    if (nz.z * sg < 0) nz.negate();
    const ny = ty.normalize(), nx = new THREE.Vector3().crossVectors(ny, nz).normalize();
    ny.crossVectors(nz, nx);
    g.applyMatrix4(new THREE.Matrix4().makeBasis(nx, ny, nz).setPosition(P0.addScaledVector(nz, out + (fine ? SKIN : 0))));
    (g.userData.plate ? plates : parts).push(g);
    return true;
  };
  // ---------- pockets in the nose and the tail (the fine body, ISSUES V49) ----------
  interface Hole { sg: number; shape: UV[]; box: [number, number, number, number] }
  const holes: Hole[] = [];
  const turnOf = (shape: UV[]) => shape.reduce((s, p, i) => { const q = shape[(i + 1) % shape.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
  const ccw = (shape: UV[]) => (turnOf(shape) < 0 ? [...shape].reverse() : shape);
  const dense = (shape: UV[], step: number): UV[] => shape.flatMap((p, i) => { const q = shape[(i + 1) % shape.length], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step)); return Array.from({ length: n }, (_, k) => [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n] as UV); });
  /** Inside a convex shape (counter-clockwise), `by` further in than its edges. */
  const inShape = (shape: UV[], u: number, v: number, by = 0) => shape.every((p, i) => { const q = shape[(i + 1) % shape.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return ((q[0] - p[0]) * (v - p[1]) - (q[1] - p[1]) * (u - p[0])) / l >= by - 1e-9; });
  /** The nose's or the tail's surface `d` further back along the car: a pocket's floor, and the things stood in it. */
  const behindSurfs = new Map<string, Surface>();
  const behind = (sg: number, d: number): Surface => {
    const k = `${sg}|${d.toFixed(4)}`;
    let f = behindSurfs.get(k);
    if (!f) behindSurfs.set(k, (f = (u, v) => { const p = endAt(u, v, sg); return p ? p.add(V(0, 0, -sg * d)) : null; }));
    return f;
  };
  /** Walls between a shape's outline at two depths behind the nose or tail (d0 the nearer; a negative depth is out in front), facing into the shape (`inward`) or out of it. */
  const wallsOf = (m: Mesh, sg: number, shape: UV[], d0: number, d1: number, inward: boolean) => {
    const ring = dense(ccw(shape), 0.025);
    const P0 = ring.map(([u, v]) => behind(sg, d0)(u, v)), P1 = ring.map(([u, v]) => behind(sg, d1)(u, v));
    ring.forEach(([u, v], i) => {
      const j = (i + 1) % ring.length, [u1, v1] = ring[j], l = Math.hypot(u1 - u, v1 - v) || 1;
      if (!P0[i] || !P0[j] || !P1[i] || !P1[j]) return;
      // (Counter-clockwise: in is to the left of the way round.)
      const n = V((-(v1 - v) / l) * (inward ? 1 : -1), ((u1 - u) / l) * (inward ? 1 : -1), sg * 0.12).normalize();
      m.tri(P0[i]!, P0[j]!, P1[j]!, n, n, n);
      m.tri(P0[i]!, P1[j]!, P1[i]!, n, n, n);
    });
  };
  /** A flat piece `d` behind the nose or tail. */
  const faceAt = (m: Mesh, sg: number, shape: UV[], d: number) => decal(m, shape, behind(sg, d), (u) => noseRef(sg, u), 0, 0.09);
  /** A block standing in a pocket: its face at depth d0, its sides back to d1. */
  const prism = (m: Mesh, sg: number, shape: UV[], d0: number, d1: number, sides: Mesh = m) => { faceAt(m, sg, shape, d0); wallsOf(sides, sg, shape, d0, d1, false); };
  /**
   * A pocket let into the nose (sg 1) or the tail: `shape` (convex, in x and y) cut out of the body there, walls of
   * `wall` going `depth` straight back, a floor of `floor`. False where it can't be cut (not the fine body, off the
   * end, or into another pocket): the caller lays the flat part there instead.
   */
  const pocket = (sg: number, shape0: UV[], depth: number, wall: Mesh, floor: Mesh): boolean => {
    if (!fine) return false;
    const shape = ccw(shape0);
    if (dense(shape, 0.025).some(([u, v]) => Math.abs(u) > half - 0.004 || !endAt(u, v, sg))) return false;
    const us = shape.map((p) => p[0]), vs = shape.map((p) => p[1]);
    const box: [number, number, number, number] = [Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)];
    const gap = 0.012;
    if (holes.some((h) => h.sg === sg && h.box[0] < box[2] + gap && h.box[2] > box[0] - gap && h.box[1] < box[3] + gap && h.box[3] > box[1] - gap)) return false;
    holes.push({ sg, shape, box });
    wallsOf(wall, sg, shape, -SKIN, depth, true);
    faceAt(floor, sg, shape, depth);
    return true;
  };
  /** A clear lens over a pocket (the glass's own mesh, kind lens: models.ts vehicleGlassMaterial). */
  const lensGlass = new Mesh(GLASS, KIND.lens);
  const coverOf = (sg: number, shape: UV[]) => decal(lensGlass, ccw(shape), behind(sg, -SKIN - 0.0006), (u) => noseRef(sg, u), 0, 0.06);
  /** A lamp's reflector `r` across, its rim `d` behind the nose or tail at (u, v), dished back; a lens ball at its middle. */
  const bowl = (sg: number, u: number, v: number, r: number, d: number, dish: Mesh, ball: Mesh | null, deep = 0.7) => {
    const c = behind(sg, d)(u, v);
    if (!c) return;
    const N = 14, M = 4;
    const at = (j: number, k: number): [V3, V3] => {
      const th = (Math.PI / 2) * (j / M), ph = (k / N) * Math.PI * 2, st = Math.sin(th), ct = Math.cos(th);
      return [V(c.x + r * st * Math.cos(ph), c.y + r * st * Math.sin(ph), c.z - sg * r * deep * ct), V(-st * Math.cos(ph), -st * Math.sin(ph), (sg * ct) / deep).normalize()];
    };
    for (let j = 0; j < M; j++) for (let k = 0; k < N; k++) {
      const [a, na] = at(j, k), [b, nb] = at(j + 1, k), [cc, nc] = at(j + 1, k + 1), [dd, nd] = at(j, k + 1);
      if (j > 0) dish.tri(a, b, dd, na, nb, nd);
      dish.tri(b, cc, dd, nb, nc, nd);
    }
    if (!ball) return;
    const rb = r * 0.46, cb = V(c.x, c.y, c.z - sg * r * deep * 0.72);
    const on = (j: number, k: number): [V3, V3] => {
      const th = (Math.PI / 2) * (j / 3), ph = (k / 10) * Math.PI * 2, n = V(Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), sg * Math.cos(th));
      return [cb.clone().addScaledVector(n, rb), n];
    };
    for (let j = 0; j < 3; j++) for (let k = 0; k < 10; k++) {
      const [a, na] = on(j, k), [b, nb] = on(j + 1, k), [cc, nc] = on(j + 1, k + 1), [dd, nd] = on(j, k + 1);
      if (j > 0) ball.tri(a, b, dd, na, nb, nd);
      ball.tri(b, cc, dd, nb, nc, nd);
    }
  };
  /** A slat across a pocket from u0 to u1 at height v, `h` tall: its face at depth d0, its top and underside back to d1. */
  const slat = (m: Mesh, sg: number, u0: number, u1: number, v: number, h: number, d0: number, d1: number) => {
    const n = Math.max(2, Math.ceil(Math.abs(u1 - u0) / 0.08));
    for (let k = 0; k < n; k++) {
      const ua = u0 + ((u1 - u0) * k) / n, ub = u0 + ((u1 - u0) * (k + 1)) / n;
      const p = (u: number, dv: number, d: number) => behind(sg, d)(u, v + dv);
      const q = [p(ua, -h / 2, d0), p(ub, -h / 2, d0), p(ub, h / 2, d0), p(ua, h / 2, d0), p(ua, -h / 2, d1), p(ub, -h / 2, d1), p(ub, h / 2, d1), p(ua, h / 2, d1)];
      if (q.some((x) => !x)) continue;
      const [a, b, c, d, e, f, g, hh] = q as V3[];
      const nf = V(0, 0.12, sg).normalize(), up = V(0, 1, 0), dn = V(0, -1, 0);
      m.tri(a, b, c, nf); m.tri(a, c, d, nf);
      m.tri(d, c, g, up); m.tri(d, g, hh, up);
      m.tri(a, f, b, dn); m.tri(a, e, f, dn);
    }
  };
  /** An upright bar in a pocket at u, from v0 up to v1, `w` wide. */
  const upright = (m: Mesh, sg: number, u: number, v0: number, v1: number, w: number, d0: number, d1: number) => {
    const p = (du: number, v: number, d: number) => behind(sg, d)(u + du, v);
    const q = [p(-w / 2, v0, d0), p(w / 2, v0, d0), p(w / 2, v1, d0), p(-w / 2, v1, d0), p(-w / 2, v0, d1), p(w / 2, v0, d1), p(w / 2, v1, d1), p(-w / 2, v1, d1)];
    if (q.some((x) => !x)) return;
    const [a, b, c, d, e, f, g, hh] = q as V3[];
    m.tri(a, b, c, V(0, 0, sg)); m.tri(a, c, d, V(0, 0, sg));
    m.tri(b, f, g, V(1, 0, 0)); m.tri(b, g, c, V(1, 0, 0));
    m.tri(a, d, hh, V(-1, 0, 0)); m.tri(a, hh, e, V(-1, 0, 0));
  };
  /** A raised lip round a shape on the nose or tail, `w` wide, `out` proud. */
  const lipOf = (m: Mesh, sg: number, shape: UV[], w: number, out: number) => {
    const ring = dense(ccw(shape), 0.03);
    ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]; ribbon(m, (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], noseSurf(sg), (u) => noseRef(sg, u), w, out, 1); });
  };
  /** One half-plane's worth of a polygon: what is left of the line a → b (`keep` 1) or right of it (-1). */
  const cutBy = (poly: UV[], a: UV, b: UV, keep: number): UV[] => {
    const side = (p: UV) => ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) * keep;
    const out: UV[] = [];
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length], sp = side(p), sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    });
    return out;
  };
  /**
   * The fine body's ends, once its pockets are known: the body's own quads there but those a pocket cuts into, and a
   * skin over the pockets' surroundings with the pockets' exact shapes cut out of it (a grid, each cell less the holes).
   */
  const flushEnds = () => {
    for (const q of deferred) {
      const hit = holes.some((h) => {
        if (h.sg !== q.sg || h.box[0] > q.x1 || h.box[2] < q.x0 || h.box[1] > q.y1 || h.box[3] < q.y0) return false;
        const inQuad = (u: number, v: number) => u >= q.x0 && u <= q.x1 && v >= q.y0 && v <= q.y1;
        return dense(h.shape, 0.008).some(([u, v]) => inQuad(u, v)) || [[q.x0, q.y0], [q.x1, q.y0], [q.x1, q.y1], [q.x0, q.y1], [(q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2]].some(([u, v]) => inShape(h.shape, u, v));
      });
      if (!hit) q.emit();
    }
    for (const sg of [1, -1]) {
      const hs = holes.filter((h) => h.sg === sg);
      if (!hs.length) continue;
      const M = 0.1, lim = half - 0.004;
      const u0 = Math.max(-lim, Math.min(...hs.map((h) => h.box[0])) - M), u1 = Math.min(lim, Math.max(...hs.map((h) => h.box[2])) + M);
      const v0 = Math.min(...hs.map((h) => h.box[1])) - M, v1 = Math.max(...hs.map((h) => h.box[3])) + M;
      const nu = Math.ceil((u1 - u0) / 0.045), nv = Math.ceil((v1 - v0) / 0.045);
      const surf = noseSurf(sg);
      const put = (u: number, v: number): [V3, V3] | null => { const f = frameOf(surf, u, v, noseRef(sg, u)); return f ? [f[0].addScaledVector(f[1], SKIN), f[1]] : null; };
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const a0 = u0 + ((u1 - u0) * i) / nu, a1 = u0 + ((u1 - u0) * (i + 1)) / nu, b0 = v0 + ((v1 - v0) * j) / nv, b1 = v0 + ((v1 - v0) * (j + 1)) / nv;
        // Only where a pocket is near: within the margin of one.
        if (!hs.some((h) => h.box[0] - M < a1 && h.box[2] + M > a0 && h.box[1] - M < b1 && h.box[3] + M > b0)) continue;
        let pieces: UV[][] = [[[a0, b0], [a1, b0], [a1, b1], [a0, b1]]];
        for (const h of hs) {
          if (h.box[0] > a1 || h.box[2] < a0 || h.box[1] > b1 || h.box[3] < b0) continue;
          const next: UV[][] = [];
          for (let rest of pieces) {
            for (let e = 0; e < h.shape.length && rest.length >= 3; e++) {
              const a = h.shape[e], b = h.shape[(e + 1) % h.shape.length];
              const outside = cutBy(rest, a, b, -1);
              if (outside.length >= 3 && Math.abs(turnOf(outside)) > 2e-7) next.push(outside);
              rest = cutBy(rest, a, b, 1);
            }
          }
          pieces = next;
        }
        for (const piece of pieces) {
          const pts = piece.map(([u, v]) => put(u, v));
          if (pts.some((p) => !p)) continue;
          const m = paintIn((b0 + b1) / 2);
          for (let k = 1; k + 1 < pts.length; k++) m.tri(pts[0]![0], pts[k]![0], pts[k + 1]![0], pts[0]![1], pts[k]![1], pts[k + 1]![1]);
        }
      }
    }
  };

  const sideX = (y: number, z: number) => form(half, y, z).x;
  const ly = S.lampY ?? 0.73, ty = (S.tailY ?? 0.9) - 0.07, lampKind = S.lamps ?? 'slit';
  /** A shape on the nose (sg 1) or tail, centred at (cx, cy), mirrored for side s. */
  const onEnd = (m: Mesh, shape: UV[], sg: number, s: number, cx: number, cy: number, out: number) =>
    decal(m, mirrorU(shape, s).map(([u, v]) => [cx + u, cy + v] as UV), noseSurf(sg), (u) => noseRef(sg, u), out);
  const lamp = mesh(LIGHT, KIND.lamp), drl = mesh(DRL, KIND.drl), amber = mesh(AMBER, KIND.indicator), tail = mesh(TAIL, KIND.tail);
  const tailBright = mesh('#e0262c', KIND.tail), reverse = mesh(LIGHT, KIND.reverse), housing = mesh('#0d0e10', KIND.chrome);
  const lens = mesh('#c9ced4', KIND.chrome);

  if (simple) {
    // Afar: the lamps as plain shapes on the ends.
    for (const s of [-1, 1]) {
      const hx = s * half * 0.66;
      if (lampKind === 'round') stick(part(new THREE.CylinderGeometry(0.085, 0.085, 0.04, 8).rotateX(Math.PI / 2), LIGHT, 0, 0, 0, KIND.lamp), hx, ly, 1, 0.005);
      else stick(box(lampKind === 'square' ? 0.28 : 0.36, lampKind === 'square' ? 0.16 : 0.1, 0.04, LIGHT, 0, 0, 0, KIND.lamp), hx, ly, 1, 0.005);
      if (rearGlass && !truck) stick(box(Math.min(0.36, half * 0.42), 0.12, 0.03, TAIL, 0, 0, 0, KIND.tail), s * half * 0.72, ty, -1, 0.003);
    }
    if (S.bar === 'front' || S.bar === 'both') stick(box(half * 1.2, 0.025, 0.02, DRL, 0, 0, 0, KIND.drl), 0, ly + 0.06, 1, 0.006);
    if ((S.bar === 'rear' || S.bar === 'both') && rearGlass && !truck) stick(box(half * 1.2, 0.03, 0.02, TAIL, 0, 0, 0, KIND.tail), 0, ty + 0.02, -1, 0.006);
  } else {
    // ---------- headlamps ----------
    const gloss = mesh('#0a0b0c', KIND.chrome), pit = mesh('#040405', KIND.trim);
    /**
     * The fine body's headlamp on side s (ISSUES V49): a pocket in the nose, its works stood in it (a dished reflector
     * with a lens ball, the running light's guide, the indicator), a clear lens over it. False: not cut, lay the flat one.
     */
    const fineHead = (s: number, cx: number): boolean => {
      if (!fine) return false;
      const A = (shape: UV[], dx = 0, dy = 0): UV[] => mirrorU(shape, s).map(([u, v]) => [cx + s * dx + u, ly + dy + v] as UV);
      const U = (u: number) => cx + s * u;
      switch (lampKind) {
        case 'round': {
          const shape = A(circle(0, 0, 0.095, 20));
          if (!pocket(1, shape, 0.055, chrome, gloss)) return false;
          bowl(1, U(0), ly, 0.08, 0.012, lamp, lens);
          lipOf(chrome, 1, shape, 0.012, 0.004);
          coverOf(1, shape);
          const side = A(roundRect(0.112, -0.03, 0.155, 0.02, 0.01, 2));
          if (pocket(1, side, 0.018, gloss, amber)) coverOf(1, side);
          else onEnd(amber, roundRect(0.1, -0.03, 0.15, 0.02, 0.01, 1), 1, s, cx, ly, 0.004);
          return true;
        }
        case 'square': {
          const shape = A(roundRect(-0.15, -0.085, 0.15, 0.085, 0.014, 2));
          if (!pocket(1, shape, 0.05, gloss, gloss)) return false;
          bowl(1, U(-0.07), ly, 0.054, 0.012, lamp, lens);
          bowl(1, U(0.045), ly, 0.054, 0.012, lamp, lens);
          prism(amber, 1, A(rect(0.112, -0.07, 0.14, 0.07)), 0.012, 0.05);
          coverOf(1, shape);
          return true;
        }
        case 'old': {
          const shape = A(rect(-0.17, -0.075, 0.17, 0.075));
          if (!pocket(1, shape, 0.045, chrome, gloss)) return false;
          faceAt(lamp, 1, A(rect(-0.158, -0.063, 0.1, 0.063)), 0.036);
          bowl(1, U(-0.03), ly, 0.056, 0.01, lamp, lens, 0.45);
          prism(amber, 1, A(rect(0.108, -0.063, 0.16, 0.063)), 0.008, 0.045);
          lipOf(chrome, 1, shape, 0.012, 0.004);
          coverOf(1, shape);
          return true;
        }
        case 'split': {
          // The slim running light up at the bonnet's edge, the lamps down in the bumper.
          const up = A([[-0.21, -0.012], [0.2, -0.02], [0.23, 0.0], [0.2, 0.014], [-0.2, 0.012]], 0, 0.07);
          const low = A(roundRect(-0.13, -0.05, 0.13, 0.05, 0.02), 0.02, -0.12);
          const a = pocket(1, up, 0.022, gloss, gloss), b = pocket(1, low, 0.05, gloss, gloss);
          if (a) {
            prism(drl, 1, A([[-0.195, -0.007], [0.13, -0.012], [0.13, 0.008], [-0.19, 0.007]], 0, 0.07), 0.006, 0.022, gloss);
            prism(amber, 1, A([[0.14, -0.012], [0.2, -0.014], [0.215, 0.0], [0.2, 0.008], [0.14, 0.006]], 0, 0.07), 0.006, 0.022, gloss);
            coverOf(1, up);
          } else {
            onEnd(housing, [[-0.21, -0.012], [0.2, -0.02], [0.23, 0.0], [0.2, 0.014], [-0.2, 0.012]], 1, s, cx, ly + 0.07, 0.003);
            onEnd(drl, [[-0.2, -0.007], [0.19, -0.013], [0.21, 0.0], [0.19, 0.008], [-0.19, 0.007]], 1, s, cx, ly + 0.07, 0.006);
            onEnd(amber, roundRect(0.14, -0.012, 0.2, 0.004, 0.004, 1), 1, s, cx, ly + 0.07, 0.006);
          }
          if (b) {
            for (const du of [-0.078, 0, 0.078]) bowl(1, U(0.02 + du), ly - 0.12, 0.033, 0.01, lamp, lens);
            coverOf(1, low);
          } else {
            onEnd(housing, roundRect(-0.13, -0.05, 0.13, 0.05, 0.02), 1, s, cx + s * 0.02, ly - 0.12, 0.003);
            for (const du of [-0.08, 0, 0.08]) onEnd(lens, roundRect(du - 0.03, -0.025, du + 0.03, 0.025, 0.008, 1), 1, s, cx + s * 0.02, ly - 0.12, 0.007);
          }
          return true;
        }
        case 'lux': {
          const shape = A([[-0.22, -0.04], [0.17, -0.055], [0.235, -0.01], [0.2, 0.045], [-0.2, 0.05]]);
          if (!pocket(1, shape, 0.05, gloss, gloss)) return false;
          for (const du of [-0.135, -0.063, 0.009, 0.081]) bowl(1, U(du), ly - 0.026, 0.027, 0.012, lamp, lens);
          prism(chrome, 1, A(rect(-0.19, 0.0, 0.18, 0.008)), 0.014, 0.05);
          prism(drl, 1, A([[-0.19, 0.02], [0.19, 0.012], [0.196, 0.026], [-0.19, 0.036]]), 0.006, 0.05, gloss);
          prism(amber, 1, A([[0.172, -0.03], [0.2, -0.026], [0.212, -0.012], [0.172, -0.004]]), 0.01, 0.05);
          coverOf(1, shape);
          return true;
        }
        default: {
          // The slit of most modern cars: the projector in its dish at the outer end, an LED block of two lenses beside
          // it, the running light's guide along the top, the indicator at the outer corner.
          const B = (shape: UV[]) => A(shape.map(([u, v]) => [u * SLIT[0], v * SLIT[1]] as UV));
          const shape = B([[-0.2, -0.045], [0.16, -0.065], [0.21, -0.01], [0.19, 0.05], [-0.18, 0.06]]);
          if (!pocket(1, shape, 0.055, gloss, gloss)) return false;
          bowl(1, U(0.07 * SLIT[0]), ly - 0.012 * SLIT[1], 0.04, 0.014, lamp, lens);
          prism(gloss, 1, B(roundRect(-0.15, -0.036, 0.015, 0.014, 0.006, 1)), 0.022, 0.055);
          for (const du of [-0.105, -0.03]) { bowl(1, U(du * SLIT[0]), ly - 0.011 * SLIT[1], 0.024, 0.022, lamp, null, 0.5); faceAt(lens, 1, A(circle(du * SLIT[0], -0.011 * SLIT[1], 0.01, 8)), 0.031); }
          prism(drl, 1, B([[-0.17, 0.03], [0.165, 0.022], [0.178, 0.036], [-0.162, 0.048]]), 0.006, 0.055, gloss);
          prism(amber, 1, B([[0.152, -0.05], [0.19, -0.04], [0.196, -0.012], [0.152, -0.02]]), 0.012, 0.055);
          coverOf(1, shape);
          return true;
        }
      }
    };
    for (const s of [-1, 1]) {
      const cx = s * half * (lampKind === 'round' ? 0.66 : 0.64);
      const H = (m: Mesh, shape: UV[], out: number, dx = 0, dy = 0) => onEnd(m, shape, 1, s, cx + s * dx, ly + dy, out);
      if (!fineHead(s, cx)) switch (lampKind) {
        case 'round':
          H(housing, circle(0, 0, 0.095, 16), 0.003);
          H(lamp, circle(0, 0, 0.062, 14), 0.007);
          H(lens, circle(0, 0, 0.026, 10), 0.009);
          H(drl, circle(0, -0.075, 0.012, 6, 0.006).map(([u, v]) => [u * 5, v] as UV), 0.006);
          H(amber, roundRect(0.1, -0.03, 0.15, 0.02, 0.01, 1), 0.004);
          break;
        case 'square':
          H(housing, rect(-0.15, -0.085, 0.15, 0.085), 0.003);
          H(lamp, rect(-0.12, -0.06, -0.01, 0.06), 0.007);
          H(lamp, rect(0.01, -0.06, 0.12, 0.06), 0.007);
          H(amber, rect(0.13, -0.08, 0.17, 0.08), 0.004);
          break;
        case 'old':
          // A plain rectangle in a chrome rim, the indicator wrapping round the corner.
          H(chrome, rect(-0.17, -0.075, 0.17, 0.075), 0.003);
          H(lamp, rect(-0.155, -0.06, 0.1, 0.06), 0.007);
          H(lens, circle(-0.03, 0, 0.035, 10), 0.009);
          H(amber, rect(0.11, -0.06, 0.2, 0.06), 0.006);
          break;
        case 'split': {
          // A slim running light up at the bonnet's edge, the lamps themselves down in the bumper.
          H(housing, [[-0.21, -0.012], [0.2, -0.02], [0.23, 0.0], [0.2, 0.014], [-0.2, 0.012]], 0.003, 0, 0.07);
          H(drl, [[-0.2, -0.007], [0.19, -0.013], [0.21, 0.0], [0.19, 0.008], [-0.19, 0.007]], 0.006, 0, 0.07);
          H(housing, roundRect(-0.13, -0.05, 0.13, 0.05, 0.02), 0.003, 0.02, -0.12);
          for (const du of [-0.08, 0, 0.08]) H(lens, roundRect(du - 0.03, -0.025, du + 0.03, 0.025, 0.008, 1), 0.007, 0.02, -0.12);
          H(amber, roundRect(0.14, -0.012, 0.2, 0.004, 0.004, 1), 0.006, 0, 0.07);
          break;
        }
        case 'lux': {
          // Long and slim, a chrome bar inside, four little lenses, a running light along the top.
          const shape: UV[] = [[-0.22, -0.04], [0.17, -0.055], [0.235, -0.01], [0.2, 0.045], [-0.2, 0.05]];
          H(housing, shape, 0.003);
          H(chrome, rect(-0.19, -0.015, 0.18, 0.0), 0.006);
          for (const du of [-0.13, -0.06, 0.01, 0.08]) H(lens, roundRect(du - 0.028, -0.04, du + 0.028, -0.018, 0.006, 1), 0.007);
          H(drl, [[-0.19, 0.022], [0.19, 0.012], [0.2, 0.026], [-0.19, 0.038]], 0.007);
          H(amber, rect(0.17, -0.035, 0.21, 0.0), 0.006);
          break;
        }
        default: {
          // The slit of most modern cars: a dark housing, two lenses, the running light along the top, the indicator at the outer end.
          // (A fifth wider and taller since ISSUES V49: small and set in, they were a toy's eyes.)
          const B = (pts: UV[]) => pts.map(([u, v]) => [u * SLIT[0], v * SLIT[1]] as UV);
          H(housing, B([[-0.2, -0.045], [0.16, -0.065], [0.21, -0.01], [0.19, 0.05], [-0.18, 0.06]]), 0.003);
          H(lamp, circle(0.06 * SLIT[0], -0.008, 0.038, 12), 0.007);
          H(lens, circle(-0.04 * SLIT[0], -0.004, 0.033, 12), 0.007);
          H(drl, B([[-0.17, 0.034], [0.17, 0.024], [0.18, 0.036], [-0.16, 0.048]]), 0.007);
          H(amber, B([[0.15, -0.05], [0.195, -0.04], [0.2, -0.005], [0.155, -0.015]]), 0.006);
        }
      }
      // A repeater on the front wing (the modern ones have theirs on the mirrors).
      // (No further forward than the wing goes: on the shortest cars it hung in the air ahead of the nose, ISSUES V49.)
      const wz = Math.min(S.wheels[0] + 0.55, L - 0.3);
      if (!truck && !modern && fine) decal(amber, roundRect(wz - 0.05, ly - 0.064, wz + 0.05, ly - 0.036, 0.012, 2), sideSurf(s), () => V(s, 0, 0), 0.0025);
      else if (!truck && !modern) parts.push(box(0.03, 0.04, 0.1, AMBER, s * (sideX(ly - 0.05, wz) + 0.01), ly - 0.05, wz + dz, KIND.indicator));
    }
    // The light bar across the nose, joining the lamps (a part any car can wear: CarDef.bar).
    if (S.bar === 'front' || S.bar === 'both') {
      const y = ly + (lampKind === 'split' ? 0.07 : 0.055);
      ribbon(drl, (t) => [(-0.62 + 1.24 * t) * half, y + Math.sin(t * Math.PI) * 0.006], noseSurf(1), (u) => noseRef(1, u), 0.014, 0.006, 16);
    }

    // ---------- the front: grille, intakes ----------
    const fr = S.front ?? (S.grille === false ? 'none' : 'grille');
    const gy = ly - 0.14, by = S.bumperY ?? wr + 0.02;
    const nose = (m: Mesh, shape: UV[], out: number) => decal(m, shape, noseSurf(1), (u) => noseRef(1, u), out);
    /** The fine body's grille (ISSUES V49): a pocket with its bars stood in it. False: not cut, lay the flat one. */
    const fineGrille = (): boolean => {
      if (!fine || truck) return false;
      const lampLow = ly - (lampKind === 'round' ? 0.095 : lampKind === 'square' ? 0.085 : lampKind === 'old' ? 0.075 : lampKind === 'split' ? 0.17 : 0.065 * SLIT[1]);
      const bar = mesh(TRIM, KIND.chrome);
      if (fr === 'grille') {
        const w = half * 0.5, g0 = gy - 0.085, g1 = Math.min(gy + 0.08, lampLow - 0.022);
        const shape: UV[] = [[-w, g0], [w, g0], [w * 1.08, g1], [-w * 1.08, g1]];
        if (g1 - g0 < 0.07 || !pocket(1, shape, 0.065, black, pit)) return false;
        for (let k = 0; k < 4; k++) { const v = g0 + ((g1 - g0) * (k + 0.5)) / 4; slat(bar, 1, -w * 0.99, w * 0.99, v, 0.013, 0.014 + 0.004 * k, 0.05); }
        for (const u of [-w * 0.5, 0, w * 0.5]) upright(black, 1, u, g0, g1, 0.012, 0.03, 0.06);
        lipOf(bar, 1, shape, 0.012, 0.004);
        return true;
      }
      if (fr === 'chrome') {
        const w = half * (S.bigGrille ? 0.58 : 0.36), h0 = S.bigGrille ? (S.bumperY ?? wr) + 0.04 : gy - 0.12, h1 = ly + (S.bigGrille ? 0.12 : 0.06);
        const shape = rect(-w, h0, w, h1 - 0.01);
        if (!pocket(1, shape, 0.06, chrome, pit)) return false;
        for (let k = 0, n = S.bigGrille ? 12 : 8; k <= n; k++) upright(chrome, 1, -w + 0.02 + ((2 * w - 0.04) * k) / n, h0 + 0.004, h1 - 0.014, 0.012, 0.012, 0.045);
        lipOf(chrome, 1, shape, 0.03, 0.005);
        return true;
      }
      if (fr === 'old') {
        const w = half * 0.42, shape = rect(-w, ly - 0.06, w, ly + 0.05);
        if (!pocket(1, shape, 0.05, black, pit)) return false;
        for (let k = 0; k < 3; k++) slat(chrome, 1, -w, w, ly - 0.035 + k * 0.035, 0.011, 0.012, 0.04);
        lipOf(chrome, 1, shape, 0.016, 0.005);
        return true;
      }
      if (fr === 'closed') return pocket(1, roundRect(-0.07, gy - 0.02, 0.07, gy + 0.03, 0.015, 2), 0.025, black, pit);
      return false;
    };
    /** The fine body's lower intake and what is at the bumper's corners, cut in. False: lay the flat ones. */
    const fineIntake = (): boolean => {
      if (!fine || truck || fr === 'none') return false;
      const w = half * (fr === 'closed' ? 0.62 : 0.55);
      const shape: UV[] = [[-w, by - 0.03], [w, by - 0.03], [w * 0.92, by + 0.07], [-w * 0.92, by + 0.07]];
      if (!pocket(1, shape, 0.055, black, pit)) return false;
      for (const dv of [-0.005, 0.03]) slat(black, 1, -w * 0.93, w * 0.93, by + dv, 0.012, 0.016, 0.05);
      for (let k = -3; k <= 3; k++) upright(black, 1, (k * w) / 4, by - 0.03, by + 0.07, 0.01, 0.028, 0.055);
      for (const s of [-1, 1]) {
        if (fr === 'closed') {
          const vent = mirrorU([[0.74 * half, by + 0.0], [0.86 * half, by + 0.02], [0.86 * half, by + 0.15], [0.8 * half, by + 0.15]], s);
          if (!pocket(1, vent, 0.04, black, pit)) nose(black, vent, 0.004);
        } else if (fr !== 'old') {
          const fog = circle(s * half * 0.72, by + 0.04, 0.045, 16);
          if (pocket(1, fog, 0.04, black, gloss)) { bowl(1, s * half * 0.72, by + 0.04, 0.036, 0.008, lamp, lens); coverOf(1, fog); }
          else { nose(black, fog, 0.004); nose(lamp, circle(s * half * 0.72, by + 0.04, 0.028, 8), 0.007); }
        }
      }
      return true;
    };
    if (fineGrille()) {
      // (Cut in above.)
    } else if (fr === 'grille') {
      const w = half * 0.5;
      nose(black, [[-w, gy - 0.085], [w, gy - 0.085], [w * 1.08, gy + 0.08], [-w * 1.08, gy + 0.08]], 0.004);
      for (let k = 0; k < 4; k++) { const v = gy - 0.06 + k * 0.04; nose(mesh(TRIM, KIND.chrome), rect(-w * 1.02, v - 0.006, w * 1.02, v + 0.006), 0.007); }
    } else if (fr === 'chrome') {
      // The grand cars: a tall chrome-framed grille, vertical chrome bars over black (the grand MPVs' right up the nose).
      const w = half * (S.bigGrille ? 0.58 : 0.36), h0 = S.bigGrille ? (S.bumperY ?? wr) + 0.04 : gy - 0.12, h1 = ly + (S.bigGrille ? 0.12 : 0.06);
      nose(chrome, rect(-w - 0.03, h0 - 0.03, w + 0.03, h1 + 0.02), 0.004);
      nose(black, rect(-w, h0, w, h1 - 0.01), 0.007);
      for (let k = 0, n = S.bigGrille ? 12 : 8; k <= n; k++) { const u = -w + 0.02 + ((2 * w - 0.04) * k) / n; nose(chrome, rect(u - 0.006, h0 + 0.01, u + 0.006, h1 - 0.02), 0.009); }
    } else if (fr === 'old') {
      const w = half * 0.42;
      nose(chrome, rect(-w - 0.015, ly - 0.075, w + 0.015, ly + 0.065), 0.004);
      nose(black, rect(-w, ly - 0.06, w, ly + 0.05), 0.007);
      for (let k = 0; k < 3; k++) { const v = ly - 0.035 + k * 0.035; nose(chrome, rect(-w, v - 0.005, w, v + 0.005), 0.009); }
    } else if (fr === 'closed') {
      // No grille: the nose in the paint, a slim black intake low down, the air curtains at the corners, a sensor.
      nose(black, roundRect(-0.07, gy - 0.02, 0.07, gy + 0.03, 0.015, 2), 0.003);
    }
    if (fr !== 'none' && !truck && !fineIntake()) {
      // The lower intake across the bumper, and (but on the plainest) the corner vents or fog lamps.
      const w = half * (fr === 'closed' ? 0.62 : 0.55);
      nose(black, [[-w, by - 0.03], [w, by - 0.03], [w * 0.92, by + 0.07], [-w * 0.92, by + 0.07]], 0.004);
      for (const s of [-1, 1]) {
        if (fr === 'closed') nose(black, mirrorU([[0.74 * half, by + 0.0], [0.86 * half, by + 0.02], [0.86 * half, by + 0.15], [0.8 * half, by + 0.15]], s), 0.004);
        else if (fr !== 'old') { nose(black, circle(s * half * 0.72, by + 0.04, 0.045, 10), 0.004); nose(lamp, circle(s * half * 0.72, by + 0.04, 0.028, 8), 0.007); }
      }
    }
    // The bumper's black lip under the nose and the tail.
    for (const sg of rearGlass && !truck ? [1, -1] : [1]) {
      const yb = by - 0.05;
      ribbon(black, (t) => [(-0.93 + 1.86 * t) * half, yb], noseSurf(sg), (u) => noseRef(sg, u), 0.05, 0.003, 14);
    }

    // ---------- tail lamps ----------
    if (rearGlass && !truck) {
      const tk = S.tails ?? (S.bar === 'rear' || S.bar === 'both' ? 'slim' : 'block');
      /**
       * The fine body's tail lamp on side s (ISSUES V49): a pocket some 4 cm deep with its works stood well down in it,
       * dark between them, so it reads as a lamp one looks into through its clear lens and not as flat blocks of colour:
       * a light blade for the tail light, reflector dishes with their bulbs or a row of LED blocks under it.
       */
      const fineTail = (s: number, cx: number): boolean => {
        if (!fine) return false;
        const A = (shape: UV[]): UV[] => mirrorU(shape, s).map(([u, v]) => [cx + u, ty + v] as UV);
        const U = (du: number) => cx + s * du;
        const dim = mesh('#5a0e12', KIND.tail);
        if (tk === 'old') {
          // A chrome-framed box of three fluted lenses, the chrome showing between them.
          const shape = A(rect(-0.15, -0.07, 0.15, 0.07));
          if (!pocket(-1, shape, 0.034, chrome, chrome)) return false;
          const fluted = (m: Mesh, u0: number, u1: number, v0: number, v1: number) => {
            prism(m, -1, A(rect(u0, v0, u1, v1)), 0.012, 0.034, gloss);
            const a = Math.min(U(u0), U(u1)) + 0.004, b = Math.max(U(u0), U(u1)) - 0.004;
            for (let v = v0 + 0.009; v < v1 - 0.005; v += 0.012) slat(m, -1, a, b, ty + v, 0.005, 0.007, 0.012);
          };
          fluted(amber, -0.138, 0.138, -0.06, -0.02);
          fluted(reverse, -0.138, -0.036, -0.01, 0.058);
          fluted(tailBright, -0.024, 0.138, -0.01, 0.058);
          lipOf(chrome, -1, shape, 0.01, 0.004);
          coverOf(-1, shape);
        } else if (tk === 'slim') {
          // A gloss black housing: the tail light's blade along the top, a row of LED blocks under it (white for
          // reversing inboard, red, amber outboard), dark between them.
          const shape = A([[-0.22, -0.035], [0.19, -0.04], [0.235, 0.0], [0.2, 0.035], [-0.22, 0.03]]);
          if (!pocket(-1, shape, 0.04, gloss, gloss)) return false;
          prism(tailBright, -1, A([[-0.208, 0.004], [0.195, -0.002], [0.215, 0.006], [0.195, 0.019], [-0.208, 0.018]]), 0.007, 0.04, dim);
          faceAt(dim, -1, A(rect(-0.2, -0.031, 0.18, -0.008)), 0.036);
          for (const [du, m] of [[-0.17, reverse], [-0.125, reverse], [-0.065, tailBright], [-0.02, tailBright], [0.045, amber], [0.09, amber], [0.135, amber]] as [number, Mesh][])
            prism(m, -1, A(rect(du - 0.016, -0.028, du + 0.016, -0.012)), 0.017, 0.036, gloss);
          coverOf(-1, shape);
        } else {
          // A chrome-walled box: the tail light's blade across the top, three reflector dishes under it with their
          // bulbs (red for the brakes outboard, amber, white for reversing inboard), dark red behind.
          const shape = A([[-0.17, -0.06], [0.15, -0.065], [0.195, 0.0], [0.17, 0.065], [-0.15, 0.06]]);
          if (!pocket(-1, shape, 0.048, chrome, dim)) return false;
          prism(tailBright, -1, A([[-0.148, 0.022], [0.16, 0.02], [0.17, 0.044], [-0.14, 0.048]]), 0.009, 0.048, dim);
          for (const [du, m] of [[-0.098, reverse], [-0.012, amber], [0.086, tailBright]] as [number, Mesh][]) bowl(-1, U(du), ty - 0.022, 0.034, 0.012, chrome, m, 0.75);
          for (const du of [-0.055, 0.037]) upright(gloss, -1, U(du), ty - 0.056, ty + 0.012, 0.006, 0.01, 0.048);
          coverOf(-1, shape);
        }
        return true;
      };
      for (const s of [-1, 1]) {
        const cx = s * half * 0.72;
        const T = (m: Mesh, shape: UV[], out: number, dx = 0, dy = 0) => onEnd(m, shape, -1, s, cx + s * dx, ty + dy, out);
        if (fineTail(s, cx)) {
          // (Cut in above.)
        } else if (tk === 'old') {
          T(tail, rect(-0.15, -0.07, 0.15, 0.07), 0.003);
          T(amber, rect(-0.14, -0.06, 0.14, -0.015), 0.006);
          T(reverse, rect(-0.14, -0.012, -0.03, 0.025), 0.006);
          T(tailBright, rect(-0.02, -0.012, 0.14, 0.06), 0.006);
        } else if (tk === 'slim') {
          T(housing, [[-0.22, -0.035], [0.19, -0.04], [0.235, 0.0], [0.2, 0.035], [-0.22, 0.03]], 0.003);
          T(tail, [[-0.21, -0.02], [0.19, -0.025], [0.22, 0.0], [0.19, 0.02], [-0.21, 0.018]], 0.006);
          T(tailBright, [[-0.2, 0.005], [0.2, 0.0], [0.205, 0.01], [-0.2, 0.014]], 0.008);
          T(amber, rect(0.05, -0.034, 0.17, -0.024), 0.008);
          T(reverse, rect(-0.12, -0.034, 0.0, -0.024), 0.008);
        } else {
          T(tail, [[-0.17, -0.06], [0.15, -0.065], [0.195, 0.0], [0.17, 0.065], [-0.15, 0.06]], 0.003);
          T(tailBright, [[-0.15, 0.02], [0.16, 0.018], [0.17, 0.04], [-0.14, 0.042]], 0.006);
          T(housing, rect(-0.15, -0.055, 0.15, -0.005), 0.005);
          T(amber, rect(0.04, -0.045, 0.14, -0.015), 0.007);
          T(reverse, rect(-0.13, -0.045, 0.02, -0.015), 0.007);
        }
      }
      if (S.bar === 'rear' || S.bar === 'both') {
        ribbon(tail, (t) => [(-0.55 + 1.1 * t) * half, ty + 0.0], noseSurf(-1), (u) => noseRef(-1, u), 0.024, 0.006, 14);
        ribbon(tailBright, (t) => [(-0.54 + 1.08 * t) * half, ty + 0.0], noseSurf(-1), (u) => noseRef(-1, u), 0.008, 0.008, 14);
      }
      // The third brake lamp at the top of the rear window, and reflectors low on the bumper.
      const yb = Math.max(belt + 0.05, top - 0.08);
      stick(box(0.28, 0.03, 0.03, TAIL, 0, 0, 0, KIND.tail), 0, yb, -1, 0.012);
      const by = S.bumperY ?? wr + 0.02;
      for (const s of [-1, 1]) decal(mesh('#7a1414', KIND.trim), rect(s * half * 0.84 - 0.06, by + 0.02, s * half * 0.84 + 0.06, by + 0.045), noseSurf(-1), (u) => noseRef(-1, u), 0.004);
      // A diffuser under the tail.
      decal(black, [[-half * 0.5, by - 0.045], [half * 0.5, by - 0.045], [half * 0.45, by + 0.03], [-half * 0.45, by + 0.03]], noseSurf(-1), (u) => noseRef(-1, u), 0.005);
    }
  }

  // Number plates (blue or green: the shader's, by kind 11).
  const plate = (sg: number, y: number) => {
    if (S.plate === false) return;
    const code = S.plateStyle !== undefined ? plateCode(S.plateStyle) : plateCode(PLATE_STYLE.blue);
    const p = simple ? plateFace(0.44, 0.14, 0.02, code) : merge([box(0.46, 0.15, 0.02, PLATE_EDGE, 0, 0, 0), plateFace(0.42, 0.12, 0.02, code, 0, 0, 0.004)]);
    p.userData.plate = true;
    stick(p, 0, y, sg, 0.013, 0.075);
  };
  plate(1, (S.plateY ?? 0.5) - 0.055);
  if (rearGlass && !truck) plate(-1, (S.rearPlateY ?? 0.66) - 0.055);

  if (!simple) {
    const ref = (s: number) => () => V(s, 0, 0);
    const sill = Math.max(wr + 0.05, prof[0].y + 0.08);
    for (const s of [-1, 1]) {
      const side = sideSurf(s);
      // Door shut lines from the sill to the belt, and along the bottom of the doors.
      if (!fine) for (const z of S.doors) ribbon(black, (t) => [z + 0.012 * t, sill + (belt - 0.02 - sill) * t], side, ref(s), 0.006, 0.0015, 6);
      if (!fine && S.doors.length >= 2) ribbon(black, (t) => [S.doors[0] + (S.doors[S.doors.length - 1] - S.doors[0]) * t, sill], side, ref(s), 0.006, 0.0015, 8);
      // Handles: a grip proud of the door, flush with it, or chrome.
      for (let i = 0; i + 1 < S.doors.length; i++) {
        const hz = S.doors[i + 1] - 0.17, hy = belt - 0.1;
        const lowerPaint = S.lower && (S.lowerY ?? 0) > hy;
        if (S.handles === 'flush') {
          decal(black, roundRect(hz - 0.085, hy - 0.014, hz + 0.085, hy + 0.014, 0.01, 2), side, ref(s), 0.0015);
          decal(lowerPaint ? mesh(S.lower!, KIND.trim) : paint, roundRect(hz - 0.078, hy - 0.008, hz + 0.078, hy + 0.008, 0.006, 2), side, ref(s), 0.0035);
        } else if (fine) {
          // A dark cup let into the door, the grip across it.
          const c = S.handles === 'chrome' ? CHROME : lowerPaint ? S.lower! : BODY;
          decal(black, roundRect(hz - 0.1, hy - 0.032, hz + 0.1, hy + 0.026, 0.024, 3), side, ref(s), 0.0012);
          parts.push(roundedBox(0.02, 0.026, 0.19, 0.008, c, s * (sideX(hy, hz) + 0.014), hy + 0.004, hz + dz, S.handles === 'chrome' ? KIND.chrome : c === BODY ? KIND.paint : KIND.trim));
        } else {
          const c = S.handles === 'chrome' ? CHROME : lowerPaint ? S.lower! : BODY;
          parts.push(box(0.03, 0.035, 0.15, c, s * (sideX(hy, hz) + 0.012), hy, hz + dz, S.handles === 'chrome' ? KIND.chrome : c === BODY ? KIND.paint : KIND.trim));
        }
      }
      // The black sill (or, on the SUVs, black cladding round the arches and along the bottom).
      if (S.doors.length >= 2) {
        const z0 = S.wheels[S.wheels.length - 1] + ar + 0.02, z1 = S.wheels[0] - ar - 0.02;
        if (z1 > z0) decal(black, rect(z0, bottom + 0.02, z1, bottom + (S.cladding ? 0.13 : 0.06)), side, ref(s), 0.002, 0.4);
      }
      if (S.cladding) for (const cz of S.wheels) {
        const ring: UV[] = [];
        for (let k = 0; k <= 8; k++) { const a = (Math.PI * k) / 8; ring.push([cz + Math.cos(a) * (ar + 0.075), Math.max(bottom, wr + Math.sin(a) * (ar + 0.075))]); }
        for (let k = 8; k >= 0; k--) { const a = (Math.PI * k) / 8; ring.push([cz + Math.cos(a) * (ar - 0.005), Math.max(bottom, wr + Math.sin(a) * (ar - 0.005))]); }
        decal(black, ring, side, ref(s), 0.003, 0.35);
      }
      // The fuel filler or charging flap on the right rear wing.
      if (s < 0 && S.doors.length >= 2 && !truck) {
        const fz = (S.wheels[S.wheels.length - 1] + Math.min(...S.doors)) / 2, fy = belt - 0.13;
        const sq = roundRect(fz - 0.075, fy - 0.06, fz + 0.075, fy + 0.06, 0.02, 2);
        for (let k = 0; k < sq.length; k++) { const a = sq[k], b = sq[(k + 1) % sq.length]; ribbon(black, (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], side, ref(s), 0.005, 0.0015, 1); }
      }
      // A stripe painted down the side (the test cars, the sightseeing cart, the duty vehicles).
      for (const st of S.stripes ?? (S.stripe ? [S.stripe] : [])) {
        const band = mesh(st.color, KIND.trim), N = 24;
        const path = st.path ?? [[st.z![0], st.tail![0], st.tail![1]], [st.z![1], st.nose![0], st.nose![1]]];
        const za = path[0][0], zb = path[path.length - 1][0];
        /** The band's top and bottom at z, along its path. */
        const at = (z: number): [number, number] => {
          for (let i = 0; i + 1 < path.length; i++) {
            const [z0, t0, b0] = path[i], [z1, t1, b1] = path[i + 1];
            if (z >= z0 - 1e-6 && z <= z1 + 1e-6) { const t = (z - z0) / Math.max(1e-6, z1 - z0); return [t0 + (t1 - t0) * t, b0 + (b1 - b0) * t]; }
          }
          return z < za ? [path[0][1], path[0][2]] : [path[path.length - 1][1], path[path.length - 1][2]];
        };
        const archTop = (z: number) => Math.max(0, ...S.wheels.map((cz) => (Math.abs(z - cz) < ar ? wr + Math.sqrt(ar * ar - (z - cz) ** 2) + 0.012 : 0)));
        for (let k = 0; k < N; k++) {
          const zs = [k, k + 1].map((j) => za + ((zb - za) * j) / N);
          const ys = zs.map((z) => { const [t, b] = at(z); return [t, Math.max(archTop(z), b)]; });
          if (ys[0][1] >= ys[0][0] - 0.01 || ys[1][1] >= ys[1][0] - 0.01) continue;
          decal(band, [[zs[0], ys[0][1]], [zs[1], ys[1][1]], [zs[1], ys[1][0]], [zs[0], ys[0][0]]], side, ref(s), 0.002, 0.5);
        }
      }
    }
    // The bonnet's shut lines (across at the foot of the windscreen, back along both wings) and the boot's or tailgate's.
    // Straight on the finished body (lidLines): where the lid is cut out of it when it opens (panels.ts). The fine
    // body has none drawn: its lids' lines are grooves cut into it afterwards (cars.ts, panels.ts carveLids).
    const lids = lidLines(S);
    /** The point of the top that the body's form puts at (X, Z). */
    const onTop = (X: number, Z: number): UV => {
      let x = X, z = Z;
      for (let i = 0; i < 6; i++) { const p = form(x, topY(z), z); x += X - p.x; z += Z - (p.z - dz); }
      return [x, z];
    };
    if (lids.bonnet && !fine) {
      const { cowl, nose, x: bx } = lids.bonnet;
      ribbon(black, (t) => onTop(-bx + 2 * bx * t, cowl), topSurf, () => V(0, 1, 0), 0.005, 0.0015, 12);
      for (const s of [-1, 1]) ribbon(black, (t) => onTop(s * bx, cowl + (nose - cowl) * t), topSurf, () => V(0, 1, 0), 0.005, 0.0015, 10);
    }
    if (rearGlass && !truck) {
      const tailTop = topY(-L + 0.02), deck = S.glass[0][0] - 0.03, endTop = endZ(Math.max(ty + 0.1, tailTop - 0.04), -1);
      const boot = endTop !== null && deck - endTop > 0.18;
      const ly0 = (S.rearPlateY ?? 0.66) + 0.11, bw = half * 0.5;
      // Down the tail inside the lamps, and across above the bumper.
      for (const s of [-1, 1]) ribbon(black, (t) => [s * bw, ly0 + (Math.min(boot ? tailTop - 0.03 : belt, ty + 0.12) - ly0) * t], noseSurf(-1), (u) => noseRef(-1, u), 0.005, 0.004, 6);
      ribbon(black, (t) => [-bw + 2 * bw * t, ly0], noseSurf(-1), (u) => noseRef(-1, u), 0.005, 0.004, 8);
      if (lids.boot && !fine) {
        const { deck: dk, tail, x: bx } = lids.boot;
        ribbon(black, (t) => onTop(-bx + 2 * bx * t, dk), topSurf, () => V(0, 1, 0), 0.005, 0.0015, 12);
        for (const s of [-1, 1]) ribbon(black, (t) => onTop(s * bx, dk + (tail - dk) * t), topSurf, () => V(0, 1, 0), 0.005, 0.0015, 6);
      }
      // The boot's handle bar with the reversing camera, over the plate.
      decal(S.trim === 'chrome' ? chrome : black, roundRect(-0.2, ly0 - 0.035, 0.2, ly0 - 0.005, 0.01, 2), noseSurf(-1), (u) => noseRef(-1, u), 0.005);
      // A wiper on a hatch's or an SUV's rear window.
      if (!boot && S.glass[0][1] > belt - 0.01) {
        const [rz, ry] = S.glass[0];
        const a = form(0, ry + 0.04, rz - 0.02), b = form(half * 0.45, ry + 0.2, rz + 0.06);
        parts.push(beam(a.toArray(), b.toArray(), 0.014, 0.012, DARK));
      }
    }
    // Door mirrors: a short arm, a rounded housing in the paint (black on the grand ones), the glass, and (modern ones) an indicator along it.
    for (const s of [-1, 1]) {
      // (On the door, behind its front shut line: one that reached forward of the line the door hinges on swung in
      // through the windscreen's pillar as the door opened. One well ahead of the door stays where it is, on the body.)
      const mz0 = S.mirrorZ ?? Math.max(...S.glass.map((q) => q[0])) - 0.1, doorFront = S.doors.length >= 2 ? Math.max(...S.doors) : null;
      const mz = doorFront !== null && mz0 < doorFront + 0.12 ? Math.min(mz0, doorFront - 0.09) : mz0, my = belt + 0.07, mx = sideX(belt, mz);
      const k = THREE.MathUtils.clamp(S.wid / 1.78, 0.7, 1.1);
      if (fine) {
        // A shaped shell, round in front and flat behind where its glass is set in a black rim, on a short foot.
        const cxm = s * (mx + 0.165 * k), cym = my + 0.022, czm = mz + dz;
        // (Swept back towards its outer end: a shear along the car by how far out.)
        const sweep = new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, 0, 0, -s * 0.16, 0, 1, 0, 0, 0, 0, 1);
        const put = (g: THREE.BufferGeometry) => g.applyMatrix4(sweep).translate(cxm, cym, czm);
        // (Flatter and squarer at the corners than it was, its underside a black cap: round all over and all in the paint
        // it read as a white egg on a stalk, ISSUES V49.)
        parts.push(put(roundedBox(0.2 * k, 0.104 * k, 0.07 * k, 0.02 * k, S.mirrors === 'black' ? DARK : BODY, 0, 0.006 * k, 0.004 * k)));
        parts.push(put(roundedBox(0.192 * k, 0.034 * k, 0.074 * k, 0.012 * k, DARK, 0, -0.04 * k, 0.003 * k)));
        const pane = (w: number, hh: number, c: string, z: number, kind?: number) => put(part(new THREE.ShapeGeometry(new THREE.Shape(roundRect(-w * k, -hh * k, w * k, hh * k, 0.016 * k, 3).map(([u, v]) => new THREE.Vector2(u, v)))).rotateY(Math.PI), c, 0, 0.006 * k, z * k, kind));
        parts.push(pane(0.09, 0.044, '#0c0c0d', -0.0318), pane(0.082, 0.037, '#5b666e', -0.0328, KIND.chrome));
        parts.push(roundedBox(0.1 * k, 0.03 * k, 0.06 * k, 0.011 * k, DARK, s * (mx + 0.04 * k), my - 0.032, czm + 0.002));
        if (modern) parts.push(put(box(0.1 * k, 0.008, 0.01, AMBER, s * 0.02 * k, -0.012 * k, 0.04 * k, KIND.indicator)));
        continue;
      }
      parts.push(box(0.1 * k, 0.03 * k, 0.06 * k, DARK, s * (mx + 0.05 * k), my - 0.025, mz + dz));
      const shell = new THREE.ExtrudeGeometry(new THREE.Shape(roundRect(-0.1, -0.06, 0.1, 0.06, 0.035, 2).map(([u, v]) => new THREE.Vector2(u, v))), { depth: 0.1, bevelEnabled: false, curveSegments: 1 });
      shell.translate(0, 0, -0.08).scale(k, k, k);
      parts.push(part(shell, S.mirrors === 'black' ? DARK : BODY, s * (mx + 0.17 * k), my + 0.02, mz + dz));
      parts.push(box(0.17 * k, 0.1 * k, 0.01, "#4a5258", s * (mx + 0.17 * k), my + 0.02, mz - 0.086 * k + dz, KIND.chrome));
      if (modern) parts.push(box(0.12 * k, 0.012, 0.03, AMBER, s * (mx + 0.19 * k), my - 0.025, mz + 0.0 + dz, KIND.indicator));
    }
    // Wipers parked at the foot of the windscreen.
    const [wz, wy] = S.glass[3];
    for (const x0 of [-half * 0.45, half * 0.12]) {
      const a = form(x0, wy + 0.03, wz - 0.03), b = form(x0 + half * 0.6, wy + 0.06, wz - 0.06);
      if (fine) {
        // The blade lying along the foot of the screen, its arm from the spindle to the blade's middle.
        const up = V(0, 0.9, -0.44).normalize(), mid = a.clone().lerp(b, 0.5).addScaledVector(up, 0.012), piv = a.clone().add(V(-half * 0.08, -0.012, 0.03));
        parts.push(beam(a.toArray(), b.toArray(), 0.012, 0.018, '#0c0c0d'));
        parts.push(beam(a.clone().addScaledVector(up, 0.01).toArray(), b.clone().addScaledVector(up, 0.01).toArray(), 0.007, 0.006, '#17181a', KIND.chrome));
        parts.push(beam(piv.toArray(), mid.toArray(), 0.014, 0.008, '#17181a', KIND.chrome));
        parts.push(part(new THREE.CylinderGeometry(0.014, 0.016, 0.02, 10), '#17181a', piv.x, piv.y, piv.z, KIND.chrome));
        continue;
      }
      parts.push(beam(a.toArray(), b.toArray(), 0.015, 0.012, DARK));
    }
    if (fine && !truck) {
      // A badge on the nose and one on the tail: a chrome oval, no maker's mark.
      const badge = () => part(new THREE.CylinderGeometry(0.036, 0.036, 0.006, 18).rotateX(Math.PI / 2).scale(1, 0.7, 1), CHROME, 0, 0, 0, KIND.chrome);
      if (!(S.bar === 'front' || S.bar === 'both')) stick(badge(), 0, ly + 0.085, 1, 0.003);
      if (rearGlass && !(S.bar === 'rear' || S.bar === 'both')) stick(badge(), 0, ty + 0.01, -1, 0.003);
    }
    // An aerial: a shark's fin at the back of the roof, a whip on the old ones.
    if (S.aerial === 'whip') parts.push(beam(form(-half * 0.85, belt - 0.02, -L + 0.5).toArray(), form(-half * 0.85, belt + 0.62, -L + 0.4).toArray(), 0.008, 0.008, DARK));
    else if (S.aerial !== 'none' && !truck && rearGlass) {
      const fz = rearTopZ + 0.12, fy = topY(fz);
      const fin = new THREE.Shape([new THREE.Vector2(-0.09, 0), new THREE.Vector2(0.09, 0), new THREE.Vector2(0.05, 0.035), new THREE.Vector2(-0.07, 0.065)]);
      parts.push(part(new THREE.ExtrudeGeometry(fin, { depth: 0.05, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(0.025, 0, 0), DARK, 0, fy - 0.005, fz + dz));
    }
    // Exhaust tips (the petrol cars; gone on one with green plates: dropPipe, and the shader by the plates, vehicleMaterial).
    if (!truck && S.green < 1) {
      const tips = S.exhaust === 'quad' ? [-0.62, -0.5, 0.5, 0.62] : S.exhaust === 'dual' ? [-0.62, 0.62] : [-0.55];
      const r = S.exhaust ? 0.04 : 0.032;
      for (const t of tips) {
        // Just showing under the bumper (in its own cut-out on the grand ones), dark inside.
        const zt = -L + (S.exhaust ? 0.16 : 0.12) + dz, yt = bottom - (S.exhaust ? 0.02 : 0.005) + (S.exhaust ? 0.05 : 0);
        parts.push(part(new THREE.CylinderGeometry(r, r, 0.12, 10, 1, true).rotateX(Math.PI / 2), S.exhaust ? CHROME : TRIM, t * half, yt, zt, KIND.pipe));
        parts.push(part(new THREE.CircleGeometry(r * 0.85, 8).rotateY(Math.PI), '#0d0d0e', t * half, yt, zt - 0.045, KIND.pipe));
      }
    }
  }
  if (S.extra === 'rails') for (const s of [-1, 1]) {
    // Roof rails following the roof, on short feet.
    const z0 = upper[nearest(S.glass[2])].z - 0.15, z1 = rearTopZ + 0.08, N = simple ? 1 : 6;
    for (let k = 0; k < N; k++) {
      const za = z0 + ((z1 - z0) * k) / N, zb = z0 + ((z1 - z0) * (k + 1)) / N;
      parts.push(beam([s * half * 0.72, topY(za) + 0.045, za + dz], [s * half * 0.72, topY(zb) + 0.045, zb + dz], 0.035, 0.03, '#2a2b2e'));
    }
    for (const z of simple ? [] : [z0 + 0.05, z1 - 0.05]) parts.push(box(0.04, 0.05, 0.08, '#2a2b2e', s * half * 0.72, topY(z) + 0.02, z + dz));
  }
  if (S.extra === 'taxi') {
    // Suzhou's roof sign (Commons, 苏州 2025): a white box across the roof, its front and back half an
    // LED screen (green 空车 while it's free, an advert while hired: the shader, by the traits) and
    // half a blue panel (出租), both lit.
    parts.push(box(0.66, 0.21, 0.17, '#ecebe6', 0, top + 0.115, -0.25 + dz));
    parts.push(box(0.5, 0.03, 0.12, '#2a2b2e', 0, top + 0.012, -0.25 + dz));
    for (const sg of [1, -1]) {
      const zf = -0.25 + dz + sg * 0.087;
      // Seen from in front or behind, the screen on the left.
      parts.push(plateFace(0.3, 0.16, 0.004, signCode('taxiLed')).rotateY(sg > 0 ? 0 : Math.PI).translate(-sg * 0.16, top + 0.115, zf));
      parts.push(plateFace(0.3, 0.16, 0.004, signCode('taxiBox')).rotateY(sg > 0 ? 0 : Math.PI).translate(sg * 0.16, top + 0.115, zf));
    }
  }
  if (S.extra === 'robo') {
    parts.push(box(1.25, 0.05, 1.0, '#2a2b2e', 0, top + 0.03, -0.6 + dz));
    parts.push(part(new THREE.CylinderGeometry(0.15, 0.15, 0.18, simple ? 6 : 14), '#1c1d20', 0, top + 0.145, -0.55 + dz));
    parts.push(part(new THREE.CylinderGeometry(0.12, 0.15, 0.07, simple ? 6 : 14), '#c9ccd0', 0, top + 0.27, -0.55 + dz));
    for (const s of simple ? [] : [-1, 1]) {
      parts.push(box(0.14, 0.11, 0.16, '#202124', s * 0.55, top + 0.11, -0.2 + dz));
      parts.push(box(0.07, 0.07, 0.01, GLASS, s * 0.55, top + 0.11, -0.115 + dz, KIND.trim));
    }
  }
  if (S.lidar && !simple) {
    // A lidar in a hump at the top of the windscreen (the big new electric SUVs).
    const [gz, gyy] = S.glass[2];
    parts.push(part(new THREE.SphereGeometry(0.11, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.3, 0.55, 1), '#16171a', 0, gyy + 0.005, gz - 0.06 + dz, KIND.chrome));
  }
  if (S.beacons) {
    // A light bar across the roof: red one end, blue the other (all blue on an ambulance); the two ends flash in turn when the vehicle's sirens are on (models.ts).
    const [bz, bw] = S.beacons;
    parts.push(box(bw + 0.04, 0.05, 0.24, '#2a2b2e', 0, top + 0.025, bz + dz));
    parts.push(box(bw / 2, 0.09, 0.2, S.beaconLeft ?? '#c0161c', bw / 4, top + 0.095, bz + dz, KIND.beaconRed));
    parts.push(box(bw / 2, 0.09, 0.2, '#1f4fd0', -bw / 4, top + 0.095, bz + dz, KIND.beaconBlue));
  }
  if (!simple) for (const sg of S.signs ?? []) for (const s of [-1, 1]) parts.push(sideSign(sg.sign, s, sideX(sg.y, sg.z), sg.y, sg.z + dz, sg.w, sg.h));
  if (!simple && S.capSign) {
    // A word over the windscreen, on the face of the roof's front, read from in front.
    const c = S.capSign, n = new THREE.Vector3(0, Math.sin(c.tilt), Math.cos(c.tilt)), up = new THREE.Vector3(0, Math.cos(c.tilt), -Math.sin(c.tilt));
    parts.push(orient(plateFace(c.w, c.h, 0.004, signCode(c.sign)), n, up, form(0, c.y, c.z).addScaledVector(n, 0.004).setZ(form(0, c.y, c.z).z + n.z * 0.004 + dz)));
  }
  if (!simple && S.bonnetSign) {
    // A word on the bonnet, read from in front: laid on the bonnet's slope a third of the way back from the nose.
    const z0 = S.glass[3][0], z1 = L - 0.25, zc = z1 - (z1 - z0) * 0.3;
    const p = form(0, topY(zc), zc), q = form(0, topY(zc + 0.1), zc + 0.1);
    const fwd = q.clone().sub(p).normalize(), n = new THREE.Vector3(0, fwd.z, -fwd.y);
    if (n.y < 0) n.negate();
    parts.push(orient(plateFace(0.62, 0.14, 0.004, signCode(S.bonnetSign)), n, fwd.clone().negate(), p.addScaledVector(n, 0.003)));
  }

  if (fine) flushEnds();

  // ---------- the cabin ----------
  const cabin: THREE.BufferGeometry[] = [];
  const outMeshes = () => [...meshes.values()].map((m) => m.geometry()).filter((g): g is THREE.BufferGeometry => !!g);
  if (simple) return { parts: [...outMeshes(), ...parts], plates, glassSolid: [glassSolid.geometry()!].filter(Boolean), glass: [], cabin: [] };
  const hipZ = seat.z - dz, hipY = seat.y, seatX = seat.x;
  const rake = S.cab ? -0.12 : -0.38;
  /** A seat: the cushion, the back with its bolsters (raked), a headrest; at x, its hip at (y, z). */
  const chair = (x: number, y: number, z: number, w = 0.5) => {
    const back = new THREE.Shape([[-w / 2, 0], [w / 2, 0], [w / 2, 0.58], [w * 0.36, 0.64], [-w * 0.36, 0.64], [-w / 2, 0.58]].map(([u, v]) => new THREE.Vector2(u, v)));
    const g = new THREE.ExtrudeGeometry(back, { depth: 0.12, bevelEnabled: false });
    g.translate(0, 0, -0.18).rotateX(rake);
    cabin.push(part(g, CABIN, x, y - 0.02, z, KIND.cabin));
    // Bolsters either side of the back.
    for (const sb of [-1, 1]) cabin.push(part(new THREE.BoxGeometry(0.07, 0.42, 0.12).translate(0, 0.25, -0.12).rotateX(rake), CABIN, x + sb * (w / 2 - 0.02), y - 0.02, z, KIND.cabin));
    cabin.push(part(new THREE.BoxGeometry(w * 0.95, 0.12, 0.48).translate(0, -0.04, 0.12), CABIN, x, y - 0.02, z, KIND.cabin));
    const rest = new THREE.ExtrudeGeometry(new THREE.Shape(roundRect(-0.12, 0, 0.12, 0.17, 0.05, 1).map(([u, v]) => new THREE.Vector2(u, v))), { depth: 0.09, bevelEnabled: false });
    rest.translate(0, 0.66, -0.18).rotateX(rake);
    cabin.push(part(rest, CABIN, x, y - 0.02, z, KIND.cabin));
  };
  for (const s of [-1, 1]) chair(s * seatX, hipY, hipZ + dz);
  // Benches behind (a row of them down a sightseeing cart).
  let rearRow: number | null = null;
  for (let z = hipZ - 0.95, n = 0; z > rearTopZ + 0.05 && n < (S.lane === 'walk' ? 6 : 1) && !truck; z -= 0.95, n++) {
    rearRow ??= z;
    cabin.push(box(1.25 * (S.wid / 1.78), 0.55, 0.12, CABIN, 0, hipY + 0.3, z - 0.14 + dz, KIND.cabin));
    cabin.push(box(1.25 * (S.wid / 1.78), 0.12, 0.46, CABIN, 0, hipY - 0.04, z + 0.1 + dz, KIND.cabin));
    for (const s of [-1, 1]) cabin.push(box(0.22, 0.15, 0.09, CABIN, s * seatX, hipY + 0.66, z - 0.2 + dz, KIND.cabin));
  }
  // The dashboard under the windscreen: its top, the instruments behind the wheel, the screen in the middle (lit with the car), the console between the seats.
  const fbZ = S.glass[3][0];
  cabin.push(box(S.wid * 0.86, 0.16, 0.42, CABIN, 0, belt - 0.02, fbZ - 0.28 + dz, KIND.cabin));
  cabin.push(box(S.wid * 0.84, 0.02, 0.4, '#1d1e21', 0, belt + 0.065, fbZ - 0.27 + dz, KIND.cabin));
  // The middle screen (a big tablet standing on the dash in the newer cars, set into it in the older), the instruments behind the wheel.
  if (modern) cabin.push(box(0.3, 0.17, 0.015, "#0f1418", 0, belt + 0.1, fbZ - 0.52 + dz, KIND.screen));
  else cabin.push(box(0.2, 0.1, 0.015, '#0f1418', 0, belt - 0.02, fbZ - 0.5 + dz, KIND.screen));
  cabin.push(box(0.24, 0.08, 0.015, '#0f1418', seatX, belt + 0.03, fbZ - 0.5 + dz, KIND.screen));
  if (!S.cab) cabin.push(box(0.2, 0.22, 0.62, CABIN, 0, hipY + 0.02, hipZ + 0.1 + dz, KIND.cabin));
  {
    const wheel = part(new THREE.TorusGeometry(0.17, 0.022, 4, 12), '#151617', 0, 0, 0, KIND.cabin);
    const hub = part(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 10).rotateX(Math.PI / 2), '#1a1b1d', 0, 0, 0, KIND.cabin);
    const spokes = [0, Math.PI / 2 + 0.3, Math.PI / 2 - 0.3 + Math.PI].map((a) => part(new THREE.BoxGeometry(0.15, 0.025, 0.02).translate(0.075, 0, 0).rotateZ(a + Math.PI), '#1a1b1d', 0, 0, 0, KIND.cabin));
    const g = merge([wheel, hub, ...spokes]);
    g.rotateX(S.cab ? -0.3 : -0.55);
    g.translate(seatX, hipY + (S.cab ? 0.36 : 0.42), hipZ + (S.cab ? 0.4 : 0.42) + dz);
    cabin.push(g);
  }
  // The rear-view mirror at the top of the windscreen, the toll tag behind it.
  const [tz, tyy] = S.glass[2];
  const mirrorAt = V(0, tyy - 0.1, tz - 0.12 + dz);
  cabin.push(box(0.025, 0.06, 0.02, '#1a1b1d', 0, tyy - 0.04, tz - 0.08 + dz, KIND.cabin));
  cabin.push(box(0.24, 0.065, 0.03, '#1a1b1d', mirrorAt.x, mirrorAt.y, mirrorAt.z, KIND.cabin));
  cabin.push(box(0.09, 0.05, 0.02, '#202226', 0.08, tyy - 0.04, tz - 0.06 + dz, KIND.cabin));
  // What a car may carry (shown or not by its traits, models.ts): the stickers inside the windscreen,
  // a learner's sign in the back window, a charm hanging from the mirror, bags on the back seat, a box
  // of tissues on the shelf, a phone on the dash.
  const prop = (slot: number, g: THREE.BufferGeometry) => { const k = KIND.prop0 + slot, a = g.getAttribute('aKind'); for (let i = 0; i < a.count; i++) a.setX(i, k); cabin.push(g); };
  {
    // Inspection and insurance stickers in the windscreen's top right (the passenger's side, −x), on the inside.
    const [sz, sy] = [S.glass[2][0] * 0.82 + S.glass[3][0] * 0.18, S.glass[2][1] * 0.82 + S.glass[3][1] * 0.18];
    const at = form(-half * 0.42, sy - 0.03, sz), up = V(0, S.glass[2][1] - S.glass[3][1], S.glass[2][0] - S.glass[3][0]).normalize();
    const n = new THREE.Vector3(0, -up.z, up.y).normalize();
    // Just inside the glass, facing out through it.
    const inside = at.clone().addScaledVector(n, -0.012).add(V(0, 0, dz));
    const sticker = (c: string, dx: number) => orient(part(new THREE.PlaneGeometry(0.07, 0.07), c), n, up, inside.clone().add(V(dx, 0, 0)));
    prop(0, merge([sticker('#2a6fb8', 0), sticker('#3f9a5c', 0.085), sticker('#e8e4d6', 0.17)]));
  }
  if (rearGlass && !truck) {
    // 实习: a yellow learner's sign in the corner of the back window.
    const [bz0, by0] = S.glass[0], [bz1, by1] = S.glass[1];
    const t = 0.3, sz = bz0 + (bz1 - bz0) * t, sy = by0 + (by1 - by0) * t;
    const p = form(-half * 0.35, sy, sz), up = new THREE.Vector3(0, by1 - by0, bz1 - bz0).normalize();
    const n = new THREE.Vector3(0, up.z, -up.y).normalize();
    prop(1, orient(plateFace(0.2, 0.09, 0.004, signCode('learner')), n, up, p.addScaledVector(n, -0.01).add(V(0, 0, dz))));
  }
  {
    // A red knot with tassels hanging from the mirror.
    const o = mirrorAt;
    prop(2, merge([box(0.006, 0.09, 0.006, '#c41e24', o.x, o.y - 0.075, o.z), box(0.045, 0.045, 0.012, '#c41e24', o.x, o.y - 0.14, o.z), box(0.02, 0.06, 0.008, '#d4a72c', o.x, o.y - 0.19, o.z)]));
  }
  if (rearRow !== null) {
    const ry = hipY + 0.04, rz = rearRow + 0.12 + dz;
    // A handbag on the back seat; a paper shopping bag; a backpack; a box of tissues and an umbrella on the shelf.
    prop(3, merge([box(0.3, 0.2, 0.12, '#5a3a2a', -seatX * 0.9, ry + 0.1, rz), beam([-seatX * 0.9 - 0.1, ry + 0.2, rz], [-seatX * 0.9, ry + 0.3, rz], 0.015, 0.015, '#4a2e22'), beam([-seatX * 0.9, ry + 0.3, rz], [-seatX * 0.9 + 0.1, ry + 0.2, rz], 0.015, 0.015, '#4a2e22')]));
    prop(4, merge([box(0.26, 0.32, 0.13, '#d8c9a8', seatX * 0.85, ry + 0.16, rz - 0.04), box(0.2, 0.012, 0.012, '#7a5a3a', seatX * 0.85, ry + 0.33, rz - 0.04)]));
    prop(6, merge([box(0.3, 0.38, 0.2, '#2b3442', 0.0, ry + 0.2, rz - 0.02), box(0.24, 0.16, 0.06, '#232a35', 0, ry + 0.14, rz + 0.1)]));
    const shelfZ = rearRow - 0.42 + dz, shelfY = Math.min(belt + 0.02, topY(rearRow - 0.42) - 0.3);
    prop(5, merge([box(0.24, 0.09, 0.12, '#e9e3d4', -0.3, shelfY + 0.05, shelfZ), part(new THREE.CylinderGeometry(0.025, 0.025, 0.6, 6).rotateZ(Math.PI / 2), '#2a3550', 0.25, shelfY + 0.03, shelfZ)]));
  }
  // A phone in its holder on the dash, by the screen.
  prop(7, merge([box(0.08, 0.15, 0.012, '#121315', -0.24, belt + 0.12, fbZ - 0.47 + dz), box(0.04, 0.05, 0.03, '#2a2b2e', -0.24, belt + 0.05, fbZ - 0.46 + dz)]));

  return {
    parts: [...outMeshes(), ...parts],
    plates,
    glassSolid: [glassSolid.geometry()!].filter(Boolean),
    glass: [glassClear.geometry()!, lensGlass.geometry()!].filter(Boolean),
    cabin: [...cabin, lining.geometry()!].filter(Boolean),
  };
}

/** A word painted on a flat side at x = ±x (s the side), centred at (y, z), w × h, reading the right way from outside. */
export function sideSign(sign: Sign, s: number, x: number, y: number, z: number, w: number, h: number): THREE.BufferGeometry {
  const g = plateFace(w, h, 0.004, signCode(sign));
  return g.rotateY((s * Math.PI) / 2).translate(s * (x + 0.003), y, z);
}

