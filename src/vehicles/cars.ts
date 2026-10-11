import * as THREE from 'three';
import {
  AMBER, BODY, CABIN, DARK, DRL, GLASS, KIND, LIGHT, PLATE_EDGE, RUBBER, TAIL, TRIM,
  beam, box, merge, part, plateFace,
} from './parts';
import { PLATE_STYLE, plateCode, signCode, type Sign } from './plates';

// The cars (ISSUES V10): saloons, hatchbacks, SUVs, MPVs, the round little two-door electric cars,
// taxis, vans and the small city delivery trucks, after the models in docs/art-style.html (B23,
// B24), all at 95% of their real size (the old town's streets are narrow).
//
// Every body comes out of one generator, the way taipei-rush.app builds its cars: a side profile
// with the wheel arches cut out of it, made solid across the width by a rule that rounds it off
// (`form`): the glasshouse leans in, the ends close in and their corners round off in plan, the roof
// and bonnet crown, and every edge along the profile is chamfered. The windows are real openings with
// glass in them, and the cabin behind them has seats, a dashboard and a steering wheel, so the driver
// can be seen through the windscreen and the side windows.

/** Every car is this much of its real size. */
export const CAR_SCALE = 0.95;

type P = [z: number, y: number];

/** A kind of car, in metres at its real size, the nose along +z. */
export interface CarDef {
  id: string;
  name: string;
  len: number;
  wid: number;
  h: number;
  /** Wheel radius, and the axles' z (front first). */
  wr: number;
  wheels: number[];
  /** Height of the window line. */
  belt: number;
  /** The side silhouette, from the bottom of the tail up and over to the bottom of the nose. */
  profile: P[];
  /** The glasshouse: tail at the belt, top of the rear window, top of the windscreen, nose at the belt. */
  glass: [P, P, P, P];
  /** B (and C) pillars between the side windows. */
  pillars: number[];
  /** Door shut lines down the sides. */
  doors: number[];
  tumble: number;
  taper: number;
  crown?: number;
  corner?: number;
  lamps?: 'slit' | 'round' | 'square';
  lampY?: number;
  tailY?: number;
  plateY?: number;
  rearPlateY?: number;
  bumperY?: number;
  grille?: boolean;
  /** A rear window (a truck's cab has none). */
  rearGlass?: boolean;
  /** Below this height the body is `lower` rather than the paint (a taxi's silver skirt). */
  lower?: string;
  lowerY?: number;
  mirrorZ?: number;
  /** Paint colours this kind comes in, and the share of new-energy cars (green plates, no exhaust). */
  colors: string[];
  green: number;
  /** Sat up in a cab (figures.ts DRIVING_CAB) rather than down in a car. */
  cab?: boolean;
  /** How often it turns up in traffic and parked at the kerb (relative). */
  traffic: number;
  parked: number;
  extra?: 'taxi' | 'rails' | 'truck' | 'robo';
  /**
   * Where it goes in traffic: with the cars (the default), in the non-motor lane with the e-bikes
   * (`cycle`: the three-wheelers, the old folks' runabouts), or only down the pedestrian streets
   * (`walk`: the sightseeing carts).
   */
  lane?: 'cycle' | 'walk';
  /** Flat out (m/s) when the player drives it, and how hard it pulls away (m/s²). */
  top?: number;
  accel?: number;
  /** No number plate (the old folks' runabouts have none). */
  plate?: false;
  /** The driver's hip this high (m), where the profile would put it wrong (the sightseeing cart's low seat in a tall body). */
  hipY?: number;
  /** A band of colour down each side, from the tail (its top and bottom) to the nose. */
  stripe?: { color: string; tail: [number, number]; nose: [number, number]; z: [number, number] };
  /** Words painted on each side (plates.ts SIGNS): centred at (z, y), w × h. */
  signs?: { sign: Sign; z: number; y: number; w: number; h: number }[];
  /**
   * Built by hand rather than by the generator: the three-wheelers, ridden astride (figures.ts
   * RIDING) with a single wheel in front: `express` a closed box behind, `cargo` an open bed.
   */
  trike?: 'express' | 'cargo';
}

const SUV_PROFILE: P[] = [[-2.27, 0.42], [-2.3, 0.75], [-2.28, 1.08], [-2.18, 1.56], [-1.98, 1.69], [0.55, 1.7], [1.25, 1.2], [2.02, 1.06], [2.28, 0.86], [2.3, 0.56], [2.22, 0.42]];
const SUV_GLASS: [P, P, P, P] = [[-2.05, 1.16], [-1.93, 1.6], [0.5, 1.62], [1.15, 1.16]];
/** A three-wheeler's numbers (it is built by trikeParts, not from a profile). */
const TRIKE = { len: 3.0, wid: 1.2, h: 1.65, wr: 0.27, wheels: [1.2, -0.85], belt: 1.0, profile: [] as P[], glass: [[0, 0], [0, 0], [0, 0], [0, 0]] as [P, P, P, P], pillars: [], doors: [], tumble: 0, taper: 0 };
const SEDAN_PROFILE: P[] = [[-2.3, 0.3], [-2.33, 0.62], [-2.28, 0.86], [-2.1, 0.97], [-1.62, 1.0], [-0.95, 1.38], [0.38, 1.4], [1.15, 1.02], [1.95, 0.92], [2.3, 0.76], [2.33, 0.5], [2.27, 0.3]];
const SEDAN_GLASS: [P, P, P, P] = [[-1.6, 1.0], [-0.95, 1.37], [0.36, 1.39], [1.12, 1.02]];

/** The kinds of car, in the order of their index (Vehicle.model). */
export const CARS: CarDef[] = [
  {
    id: 'sedan', name: '轿车', len: 4.64, wid: 1.78, h: 1.45, wr: 0.33, wheels: [1.35, -1.35], belt: 0.98,
    profile: SEDAN_PROFILE, glass: SEDAN_GLASS, pillars: [-0.26], doors: [-1.2, -0.26, 0.95], tumble: 0.09, taper: 0.07,
    colors: ['#f2f2f0', '#f2f2f0', '#d6d8db', '#1d1f22', '#8d9196', '#a11f24', '#2c4f8f', '#f4f3ef'], green: 0.3, traffic: 30, parked: 34,
  },
  {
    id: 'hatch', name: '两厢车', len: 4.05, wid: 1.74, h: 1.48, wr: 0.31, wheels: [1.26, -1.3], belt: 0.98,
    profile: [[-2.0, 0.3], [-2.03, 0.58], [-2.0, 0.92], [-1.9, 1.12], [-1.74, 1.42], [-1.5, 1.48], [0.22, 1.47], [0.95, 1.04], [1.7, 0.9], [1.98, 0.72], [2.02, 0.48], [1.97, 0.3]],
    glass: [[-1.82, 1.06], [-1.66, 1.4], [0.2, 1.42], [0.86, 1.05]], pillars: [-0.42], doors: [-1.0, -0.42, 0.82], tumble: 0.1, taper: 0.1,
    colors: ['#b8322c', '#f2f2f0', '#2c4f8f', '#d6d8db', '#1d1f22', '#e8e2d0'], green: 0.25, traffic: 10, parked: 12,
  },
  {
    id: 'suv', name: 'SUV', len: 4.6, wid: 1.86, h: 1.7, wr: 0.37, wheels: [1.36, -1.4], belt: 1.12,
    profile: SUV_PROFILE,
    glass: SUV_GLASS, pillars: [-1.0, -0.12], doors: [-1.05, -0.12, 1.02], tumble: 0.1, taper: 0.07,
    lampY: 0.88, tailY: 1.1, rearPlateY: 0.78, plateY: 0.56, bumperY: 0.4,
    colors: ['#2c2f33', '#f2f2f0', '#8d9196', '#d6d8db', '#3b4a3c', '#7a1f24'], green: 0.3, traffic: 22, parked: 22, extra: 'rails',
  },
  {
    id: 'mpv', name: 'MPV', len: 5.1, wid: 1.88, h: 1.8, wr: 0.35, wheels: [1.56, -1.6], belt: 1.13,
    profile: [[-2.52, 0.36], [-2.55, 0.72], [-2.53, 1.12], [-2.46, 1.7], [-2.26, 1.8], [0.88, 1.8], [1.55, 1.2], [2.3, 1.0], [2.54, 0.8], [2.55, 0.52], [2.48, 0.36]],
    glass: [[-2.36, 1.16], [-2.3, 1.68], [0.84, 1.7], [1.45, 1.17]], pillars: [-1.45, -0.25, 0.55], doors: [-0.95, 0.55, 1.42], tumble: 0.09, taper: 0.07,
    lampY: 0.84, tailY: 1.18, rearPlateY: 0.72,
    colors: ['#1d1f23', '#f2f2f0', '#8d9196', '#2a3a55'], green: 0.15, traffic: 8, parked: 8,
  },
  {
    id: 'micro', name: '小电动车', len: 2.95, wid: 1.5, h: 1.62, wr: 0.27, wheels: [0.98, -0.98], belt: 1.0,
    profile: [[-1.44, 0.28], [-1.47, 0.6], [-1.46, 1.24], [-1.38, 1.55], [-1.2, 1.62], [0.42, 1.62], [0.86, 1.36], [1.12, 1.04], [1.32, 0.95], [1.44, 0.82], [1.48, 0.6], [1.42, 0.28]],
    glass: [[-1.3, 1.04], [-1.25, 1.5], [0.4, 1.52], [0.82, 1.06]], pillars: [], doors: [-0.12, 0.92], tumble: 0.13, taper: 0.22,
    lamps: 'round', lampY: 0.84, tailY: 1.0, rearPlateY: 0.7, grille: false, lower: '#f4f2ec', lowerY: 0.42,
    colors: ['#a8d5c2', '#f3c7cf', '#f5e3a1', '#bcd4ee', '#f4f2ec'], green: 1, traffic: 9, parked: 12,
  },
  {
    // Suzhou's taxis (the user's photo): white over silver, split below the door handles; a white
    // roof light with a blue 出租 sign on its sides; green plates.
    id: 'taxi', name: '出租车', len: 4.64, wid: 1.78, h: 1.45, wr: 0.33, wheels: [1.35, -1.35], belt: 0.98,
    profile: SEDAN_PROFILE, glass: SEDAN_GLASS, pillars: [-0.26], doors: [-1.2, -0.26, 0.95], tumble: 0.09, taper: 0.07,
    lower: '#6a6f74', lowerY: 0.7,
    colors: ['#f2f2ef'], green: 1, traffic: 10, parked: 2, extra: 'taxi',
  },
  {
    // A van (五菱、金杯): a short nose, a tall box, sliding doors.
    id: 'van', name: '面包车', len: 4.0, wid: 1.62, h: 1.9, wr: 0.3, wheels: [1.22, -1.25], belt: 1.12,
    profile: [[-1.98, 0.32], [-2.0, 1.72], [-1.92, 1.9], [1.5, 1.9], [1.78, 1.28], [1.96, 1.04], [2.0, 0.55], [1.95, 0.32]],
    glass: [[-1.86, 1.16], [-1.86, 1.76], [1.48, 1.78], [1.7, 1.2]], pillars: [-0.95, 0.15, 0.9], doors: [0.15, 0.9, 1.68], tumble: 0.04, taper: 0.05,
    lamps: 'square', lampY: 0.88, tailY: 1.05, rearPlateY: 0.62, mirrorZ: 1.45, corner: 0.06, crown: 0.02,
    colors: ['#d5d7d8', '#f2f2f0', '#8d9196'], green: 0, traffic: 5, parked: 6,
  },
  {
    // A city delivery truck: a flat-fronted cab and a 4.2 m box (人民路察院场, 2021). Only these small
    // ones in the old town; no big lorries.
    id: 'truck', name: '城市配送小货车', len: 1.75, wid: 1.96, h: 2.42, wr: 0.38, wheels: [0.35], belt: 1.5,
    profile: [[-0.87, 0.62], [-0.87, 2.36], [-0.78, 2.42], [0.68, 2.42], [0.8, 2.2], [0.86, 1.52], [0.88, 0.92], [0.85, 0.5]],
    glass: [[-0.35, 1.54], [-0.35, 2.2], [0.62, 2.24], [0.78, 1.54]], pillars: [], doors: [-0.42, 0.8], tumble: 0.03, taper: 0.04,
    lamps: 'square', lampY: 0.95, plateY: 0.62, mirrorZ: 0.75, corner: 0.05, crown: 0.015, rearGlass: false, bumperY: 0.45,
    colors: ['#f2f2ef'], green: 1, traffic: 4, parked: 0, extra: 'truck', cab: true,
  },
  {
    // A self-driving test car: a white SUV, a blue slash down each side, a lidar and cameras on a
    // frame on the roof; 自动驾驶测试 on the doors and no maker's name.
    id: 'robo', name: '无人驾驶测试车', len: 4.6, wid: 1.86, h: 1.7, wr: 0.37, wheels: [1.36, -1.4], belt: 1.12,
    profile: SUV_PROFILE, glass: SUV_GLASS, pillars: [-1.0, -0.12], doors: [-1.05, -0.12, 1.02], tumble: 0.1, taper: 0.07,
    lampY: 0.88, tailY: 1.1, rearPlateY: 0.78, plateY: 0.56, bumperY: 0.4,
    stripe: { color: '#4a8fd6', tail: [0.76, 0.6], nose: [0.5, 0.42], z: [-2.05, 1.85] },
    signs: [{ sign: 'robo', z: 0.42, y: 0.9, w: 0.95, h: 0.15 }],
    colors: ['#f4f4f2'], green: 1, traffic: 2, parked: 0, extra: 'robo',
  },
  {
    // The sightseeing carts down 观前街 (2016): minibus-sized, windows all round, wrapped in purple
    // and yellow; at a walk, only on the pedestrian streets.
    id: 'tour', name: '观光电瓶车', len: 5.4, wid: 1.9, h: 2.45, wr: 0.3, wheels: [1.85, -1.85], belt: 1.1,
    profile: [[-2.68, 0.32], [-2.7, 2.2], [-2.6, 2.42], [2.5, 2.42], [2.66, 2.2], [2.7, 1.1], [2.7, 0.32]],
    glass: [[-2.5, 1.18], [-2.5, 2.05], [2.45, 2.05], [2.6, 1.18]], pillars: [-1.7, -0.85, 0, 0.85, 1.7], doors: [], tumble: 0.05, taper: 0.06,
    lamps: 'round', lampY: 0.8, tailY: 1.0, rearPlateY: 0.62, mirrorZ: 2.5, grille: false, corner: 0.08, crown: 0.02,
    lower: '#f2c230', lowerY: 1.04, hipY: 0.95, cab: true,
    stripe: { color: '#d64a7a', tail: [0.86, 0.56], nose: [0.66, 0.4], z: [-2.62, 2.62] },
    signs: [{ sign: 'tour', z: -0.35, y: 0.86, w: 1.1, h: 0.34 }],
    colors: ['#6a3c8c'], green: 1, traffic: 2, parked: 0, lane: 'walk', top: 6, accel: 1.6,
  },
  {
    // The old folks' runabout (老年代步车, 临顿路 2019): 2.4 m, four little wheels, two seats, round
    // at both ends, white, no plate. In the non-motor lane.
    id: 'mobility', name: '老年代步车', len: 2.4, wid: 1.22, h: 1.56, wr: 0.22, wheels: [0.8, -0.78], belt: 0.92,
    profile: [[-1.16, 0.24], [-1.2, 0.55], [-1.18, 1.2], [-1.08, 1.5], [-0.9, 1.56], [0.25, 1.56], [0.72, 1.2], [1.05, 0.92], [1.18, 0.75], [1.2, 0.5], [1.14, 0.24]],
    glass: [[-1.05, 0.96], [-1.0, 1.44], [0.22, 1.47], [0.66, 0.98]], pillars: [], doors: [-0.35, 0.68], tumble: 0.12, taper: 0.25,
    lamps: 'round', lampY: 0.78, tailY: 0.95, rearPlateY: 0.62, grille: false, plate: false, corner: 0.1,
    colors: ['#ecebe6', '#ecebe6', '#e1e4e8', '#d9cfc0'], green: 1, traffic: 3, parked: 4, lane: 'cycle', top: 10, accel: 3,
  },
  {
    // The parcel three-wheelers (东北街, 临顿路): an e-bike's front half, a closed box behind with
    // 快递 on it and no company's name.
    id: 'express', name: '快递三轮', ...TRIKE, colors: ['#e9e9e6', '#dfe2e4'], green: 1, traffic: 4, parked: 3, lane: 'cycle', top: 9, accel: 3, trike: 'express', plate: false,
  },
  {
    // A goods three-wheeler (东北街 2019): an open red bed with low sides, a few cartons in it.
    id: 'cargo', name: '拉货三轮', ...TRIKE, colors: ['#b8322c', '#b8322c', '#2d5aa0'], green: 1, traffic: 3, parked: 3, lane: 'cycle', top: 9, accel: 3, trike: 'cargo', plate: false,
  },
];

/** The truck's cab sits this far forward of the middle; its box behind. */
const TRUCK_CAB_Z = 2.1;
const TRUCK_REAR_AXLE = -1.7;

// ---------- polygons in the side view (z across, y up) ----------

interface Pt { z: number; y: number; arch?: boolean }

const area = (poly: Pt[]) => poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p.z * q.y - q.z * p.y; }, 0) / 2;

/** The part of a polygon on one side of a line: y ≥ c (`above`), y ≤ c, z ≥ c (`front`) or z ≤ c. */
function clip(poly: Pt[], axis: 'y' | 'z', c: number, keepGreater: boolean): Pt[] {
  const inside = (p: Pt) => (keepGreater ? p[axis] >= c - 1e-9 : p[axis] <= c + 1e-9);
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if (inside(a)) out.push(a);
    if (inside(a) !== inside(b)) {
      const t = (c - a[axis]) / (b[axis] - a[axis]);
      out.push({ z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  // Drop repeats.
  return out.filter((p, i) => { const q = out[(i + 1) % out.length]; return Math.hypot(p.z - q.z, p.y - q.y) > 1e-6; });
}

/**
 * The polygon (counter-clockwise) moved in by `d(edge)` along each edge (0: that edge stays), its
 * corners where the moved edges meet.
 */
function inset(poly: Pt[], d: (a: Pt, b: Pt) => number): Pt[] {
  const n = poly.length;
  const normals: [number, number][] = [], dists: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const dz = b.z - a.z, dy = b.y - a.y, l = Math.hypot(dz, dy) || 1;
    // Inward (left of the direction of travel, counter-clockwise).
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

/** Extra points along a polyline section of the polygon, `at` metres from where the run [from, to] starts and ends. */
function splitRun(poly: Pt[], from: number, to: number, ends: [number, number]): Pt[] {
  // Indices from..to (wrapping), the run along the outline.
  const idx: number[] = [];
  for (let i = from; ; i = (i + 1) % poly.length) { idx.push(i); if (i === to) break; }
  const len: number[] = [0];
  for (let k = 1; k < idx.length; k++) len.push(len[k - 1] + Math.hypot(poly[idx[k]].z - poly[idx[k - 1]].z, poly[idx[k]].y - poly[idx[k - 1]].y));
  const total = len[len.length - 1];
  const cuts = [ends[0], total - ends[1]].filter((c) => c > 0.01 && c < total - 0.01);
  const inserts = new Map<number, Pt[]>();
  for (const c of cuts) {
    const k = len.findIndex((l) => l > c);
    if (k <= 0) continue;
    const a = poly[idx[k - 1]], b = poly[idx[k]], t = (c - len[k - 1]) / (len[k] - len[k - 1]);
    if (!inserts.has(idx[k - 1])) inserts.set(idx[k - 1], []);
    inserts.get(idx[k - 1])!.push({ z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t });
  }
  const out: Pt[] = [];
  poly.forEach((p, i) => { out.push(p); for (const q of inserts.get(i) ?? []) out.push(q); });
  return out;
}

const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);

// ---------- building one body ----------

/** Triangles of one colour and kind, with their own normals. */
class Mesh {
  pos: number[] = [];
  nor: number[] = [];
  constructor(readonly color: string, readonly kind: number) {}
  /** A triangle; its winding is set to face `n`. */
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, na: THREE.Vector3, nb = na, nc = na): void {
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
    const out = part(g, this.color, 0, 0, 0, this.kind);
    // part() keeps the normals it is given.
    return out;
  }
}

/** The three ways a car comes: parked (glass you can't see through), driven (glass apart, a cabin inside), and far off. */
export interface CarGeometry {
  solid: THREE.BufferGeometry;
  solidGreen: THREE.BufferGeometry;
  body: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
  /** A box or two, for a long way off. */
  distant: THREE.BufferGeometry;
}

/** Where things are on a car (scaled): the driver's hip point, the exhaust, the wheels. */
export interface CarLayout {
  /** The driver's hip point; on a three-wheeler (`ride`) where the rider's feet origin goes, as on an e-bike. */
  seat: THREE.Vector3;
  ride: boolean;
  /** Every wheel's x and z, front first. */
  spots: [number, number][];
  exhaust: THREE.Vector3;
  /** Half width and half length of its footprint. */
  hw: number;
  hl: number;
  /** Wheels: x either side, radius, and axle z, front first. */
  track: number;
  wr: number;
  axles: number[];
}

/** What every model of car is made of, built once. */
const built: CarGeometry[] = [];

export function carGeometry(model: number): CarGeometry {
  return (built[model] ??= buildCar(CARS[model] ?? CARS[0]));
}

const layouts: CarLayout[] = [];

/** Where things are on a car of `model` (worked out from its numbers; nothing is built). */
export function carLayout(model: number): CarLayout {
  return (layouts[model] ??= layoutOf(CARS[model] ?? CARS[0]));
}

const tops: Float32Array[] = [];
/** Samples along a car in carTops. */
export const TOP_SAMPLES = 12;

/**
 * The top of a car's body along its length, for what lands on it (people/ragdoll.ts): TOP_SAMPLES
 * heights (m, as built) from the tail to the nose: the boot, the roof, the bonnet. A truck's box
 * stands as tall as it is behind the cab.
 */
export function carTops(model: number): Float32Array {
  return (tops[model] ??= (() => {
    const S = CARS[model] ?? CARS[0], k = scaleOf(S), out = new Float32Array(TOP_SAMPLES);
    for (let i = 0; i < TOP_SAMPLES; i++) {
      const z = -S.len / 2 + (S.len * (i + 0.5)) / TOP_SAMPLES;
      out[i] = (S.extra === 'truck' && i < TOP_SAMPLES * 0.7 ? S.h : roofAt(S, z)) * k;
    }
    return out;
  })());
}

/**
 * Where a car's panels are, for crash damage (ISSUES V16), scaled as built (x across, y up, z
 * forward): its half width, the sill and window line, the top of the side windows; the doors' shut
 * lines from the back of the rear door to the front of the front one (one door a side: the first
 * two the same); the bonnet from the foot of the windscreen (z, y) to the nose (z, y). No doors or
 * bonnet: null (a three-wheeler, the sightseeing cart's open sides, a cab-over's flat front).
 */
export interface CarShape {
  half: number;
  sill: number;
  belt: number;
  top: number;
  doors: [number, number, number] | null;
  bonnet: [number, number, number, number] | null;
  /** The middle of the windscreen and of the rear window (z, y; none: null). */
  screen: [number, number];
  back: [number, number] | null;
}

const shapes: (CarShape | null)[] = [];

export function carShape(model: number): CarShape | null {
  if (shapes[model] !== undefined) return shapes[model];
  const S = CARS[model] ?? CARS[0];
  if (S.trike) return (shapes[model] = null);
  const k = scaleOf(S), dz = S.extra === 'truck' ? TRUCK_CAB_Z : 0;
  const d = S.doors;
  const doors: [number, number, number] | null = d.length >= 3 ? [d[d.length - 3], d[d.length - 2], d[d.length - 1]] : d.length === 2 ? [d[0], d[0], d[1]] : null;
  const z0 = S.glass[3][0], z1 = S.len / 2 - 0.12;
  const bonnet: [number, number, number, number] | null = z1 - z0 > 0.5 && S.extra !== 'truck' ? [(z0 + dz) * k, S.glass[3][1] * k, (z1 + dz) * k, roofAt(S, z1) * k] : null;
  return (shapes[model] = {
    half: (S.wid / 2) * k,
    sill: Math.max(S.wr + 0.05, S.profile[0][1] + 0.08) * k,
    belt: S.belt * k,
    top: (Math.min(S.glass[1][1], S.glass[2][1]) - 0.02) * k,
    doors: doors ? (doors.map((z) => (z + dz) * k) as [number, number, number]) : null,
    bonnet,
    screen: [((S.glass[2][0] + S.glass[3][0]) / 2 + dz) * k, ((S.glass[2][1] + S.glass[3][1]) / 2) * k],
    back: S.rearGlass === false ? null : [((S.glass[0][0] + S.glass[1][0]) / 2 + dz) * k, ((S.glass[0][1] + S.glass[1][1]) / 2) * k],
  });
}

/** The roof's height over z (the profile's top there). */
function roofAt(S: CarDef, z: number): number {
  let y = S.belt;
  for (let i = 0; i + 1 < S.profile.length; i++) {
    const [z1, y1] = S.profile[i], [z2, y2] = S.profile[i + 1];
    if ((z - z1) * (z - z2) <= 0 && z1 !== z2) y = Math.max(y, y1 + ((y2 - y1) * (z - z1)) / (z2 - z1));
  }
  return y;
}

/** The driver's hip point, unscaled (on the left: China drives on the right). */
function seatOf(S: CarDef): THREE.Vector3 {
  // Astride a three-wheeler: the rider placed as on an e-bike (traffic's riderOffset), the saddle
  // and the bars set to match.
  if (S.trike) return new THREE.Vector3(0, -0.08, TRIKE_SADDLE + 0.1);
  const truck = S.extra === 'truck';
  const top = S.profile.reduce((b, p) => (Math.hypot(p[0] - S.glass[2][0], p[1] - S.glass[2][1]) < Math.hypot(b[0] - S.glass[2][0], b[1] - S.glass[2][1]) ? p : b));
  const hipZ = top[0] - (S.cab ? 0.66 : 0.6);
  const hipY = S.hipY ?? Math.max(S.wr + 0.13, roofAt(S, hipZ) - 1.03);
  return new THREE.Vector3(0.37 * (S.wid / 1.78), hipY, hipZ + (truck ? TRUCK_CAB_Z : 0));
}

/** The three-wheelers' saddle (its middle, z) and the scale they're built at (their real size). */
const TRIKE_SADDLE = 0.13;
const scaleOf = (S: CarDef) => (S.trike ? 1 : CAR_SCALE);

/** Every wheel's x and z (unscaled), front first. */
function wheelsOf(S: CarDef): [number, number][] {
  const track = S.wid / 2 - 0.12;
  if (S.trike) return [[0, S.wheels[0]], [0.55, S.wheels[1]], [-0.55, S.wheels[1]]];
  const axles = S.extra === 'truck' ? [S.wheels[0] + TRUCK_CAB_Z, TRUCK_REAR_AXLE] : S.wheels;
  return axles.flatMap((z) => [[track, z], [-track, z]] as [number, number][]);
}

function layoutOf(S: CarDef): CarLayout {
  const half = S.wid / 2, L = S.len / 2, truck = S.extra === 'truck', k = scaleOf(S);
  const spots = wheelsOf(S);
  return {
    seat: seatOf(S).multiplyScalar(k),
    ride: !!S.trike,
    spots: spots.map(([x, z]) => [x * k, z * k]),
    exhaust: new THREE.Vector3(-half * 0.55, truck ? 0.5 : (S.profile[0]?.[1] ?? 0.3) - 0.03, truck ? -1.2 : -L + 0.04).multiplyScalar(k),
    hw: (truck ? 1.06 : half + 0.03) * k,
    hl: (truck ? 3.15 : L + 0.03) * k,
    track: Math.abs(spots[spots.length - 1][0]) * k,
    wr: S.wr * k,
    axles: [...new Set(spots.map((p) => p[1]))].map((z) => z * k),
  };
}

/** A geometry with nothing in it (a three-wheeler's glass). */
function empty(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['aPaint', 1], ['aKind', 1], ['aHy', 1]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(0), size));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.01);
  g.boundingBox = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3());
  return g;
}

/** A word painted on a flat side at x = ±x (s the side), centred at (y, z), w × h, reading the right way from outside. */
function sideSign(sign: Sign, s: number, x: number, y: number, z: number, w: number, h: number): THREE.BufferGeometry {
  return plateFace(w, h, 0.004, signCode(sign)).rotateY((s * Math.PI) / 2).translate(s * (x + 0.003), y, z);
}

function buildCar(S: CarDef): CarGeometry {
  if (S.trike) {
    const body = merge(trikeParts(S, false));
    const far = merge([...trikeParts(S, true), ...wheelsOf(S).map(([x, z]) => part(new THREE.CylinderGeometry(S.wr, S.wr, 0.14, 6, 1, true).rotateZ(Math.PI / 2), RUBBER, x, S.wr, z))]);
    const distant = merge(trikeParts(S, true, true));
    for (const g of [body, far, distant]) { g.computeBoundingBox(); g.computeBoundingSphere(); }
    return { solid: body, solidGreen: body, body, glass: empty(), far, distant };
  }
  const shell = carShell(S, S.extra === 'truck' ? TRUCK_CAB_Z : 0);
  const parts = shell.parts;
  if (S.extra === 'truck') {
    // Chassis rails and the box behind the cab; the rear axle under the box.
    parts.push(box(1.2, 0.3, 5.2, DARK, 0, 0.72, -0.3));
    parts.push(box(2.1, 2.15, 4.2, '#f6c62e', 0, 1.95, -1.0, KIND.trim));
    parts.push(box(2.12, 0.08, 4.22, '#d9a51c', 0, 0.92, -1.0, KIND.trim));
    parts.push(box(0.04, 2.0, 0.02, '#9a9ea3', 0, 1.95, -3.11));
    parts.push(...[-1, 1].map((s) => box(0.25, 0.12, 0.05, TAIL, s * 0.8, 1.0, -3.12, KIND.tail)));
    parts.push(...[-1, 1].map((s) => box(0.1, 0.1, 0.05, AMBER, s * 0.95, 1.0, -3.12, KIND.indicator)));
    parts.push(box(0.46, 0.15, 0.02, PLATE_EDGE, 0, 0.75, -3.115));
    parts.push(plateFace(0.42, 0.12, 0.02, plateCode(PLATE_STYLE.green)).rotateY(Math.PI).translate(0, 0.75, -3.12));
    // 城市配送 down each side of the box, and 新能源 · 古城通行 under it.
    for (const s of [-1, 1]) parts.push(sideSign('delivery', s, 1.05, 2.2, -1.0, 2.6, 0.72), sideSign('green', s, 1.05, 1.5, -1.0, 2.4, 0.28));
  }
  const scale = (g: THREE.BufferGeometry) => { g.scale(CAR_SCALE, CAR_SCALE, CAR_SCALE); g.computeBoundingBox(); g.computeBoundingSphere(); return g; };
  const plates = (green: boolean) => shell.plates.map((p) => recolor(p.clone(), green));
  const greenDefault = S.green >= 0.5;
  const solid = scale(merge([...parts, ...shell.glassSolid, ...plates(false)]));
  const solidGreen = dropPipe(scale(merge([...parts, ...shell.glassSolid, ...plates(true)])));
  const body = scale(merge([...parts, ...shell.cabin, ...plates(greenDefault)]));
  if (greenDefault) dropPipe(body);
  const glass = scale(merge(shell.glass));
  // Afar: the simple shell, plain wheels.
  const thin = carShell(S, S.extra === 'truck' ? TRUCK_CAB_Z : 0, true);
  const farParts = [...thin.parts, ...thin.glassSolid, ...thin.plates.map((p) => recolor(p.clone(), greenDefault))];
  if (S.extra === 'truck') farParts.push(box(1.2, 0.3, 5.2, DARK, 0, 0.72, -0.3), box(2.1, 2.15, 4.2, '#f6c62e', 0, 1.95, -1.0, KIND.trim));
  for (const [x, z] of wheelsOf(S)) farParts.push(part(new THREE.CylinderGeometry(S.wr, S.wr, 0.22, 6, 1, true).rotateZ(Math.PI / 2), RUBBER, x, S.wr, z));
  const far = scale(merge(farParts));
  return { solid, solidGreen, body, glass, far, distant: coarse(S) };
}

/** A copy of a car's geometry with its plates blue or green (for the parked cars, all in one batch); green, no tailpipe. */
export const withPlates = (g: THREE.BufferGeometry, green: boolean): THREE.BufferGeometry => {
  const out = recolor(g.clone(), green);
  return green ? dropPipe(out) : out;
};

/** A car's tailpipe taken off (a new-energy car: green plates): its triangles shrunk to nothing, in place. */
function dropPipe(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.getAttribute('position'), kind = g.getAttribute('aKind');
  for (let i = 0; i < pos.count; i++) if (kind.getX(i) === KIND.pipe) pos.setXYZ(i, 0, 0, 0);
  pos.needsUpdate = true;
  return g;
}

/** Plates (KIND.plate): blue or green as built; the shader can switch them per car (vehicleMaterial). */
function recolor(g: THREE.BufferGeometry, green: boolean): THREE.BufferGeometry {
  const col = g.getAttribute('color'), kind = g.getAttribute('aKind');
  for (let i = 0; i < col.count; i++) if (kind.getX(i) === KIND.plate && col.getZ(i) < plateCode(PLATE_STYLE.big) - 1e-4) col.setZ(i, plateCode(green ? PLATE_STYLE.green : PLATE_STYLE.blue));
  return g;
}

/**
 * A car's body: the shell with its windows, the parts stuck on it, the glass (as solid panes and
 * as glass to see through), the cabin, and where the driver sits. `dz` moves it all along z (the
 * truck's cab). `simple`: the stand-in for afar, the same outline without the chamfers and the small
 * parts, and nothing inside.
 */
function carShell(S: CarDef, dz: number, simple = false) {
  const half = S.wid / 2, L = S.len / 2, wr = S.wr, ar = wr + 0.07;
  const truck = S.extra === 'truck';
  const tum = S.tumble, tap = S.taper, crown = S.crown ?? 0.035, corner = S.corner ?? Math.min(0.14, S.wid * 0.075);
  const belt = S.belt;
  /** Chamfer along the profile's edges, and the A pillars' width. */
  const C = simple ? 0 : 0.035, APILLAR = 0.11;
  const top = Math.max(...S.profile.map((p) => p[1]));

  // The silhouette: the profile and the arches over the wheels, counter-clockwise.
  let outline: Pt[] = S.profile.map(([z, y]) => ({ z, y }));
  for (const cz of [...S.wheels].sort((a, b) => b - a)) {
    const segs = simple ? 4 : 8;
    for (let k = 0; k <= segs; k++) {
      const a = (Math.PI * k) / segs;
      outline.push({ z: cz + Math.cos(a) * ar, y: Math.max(S.profile[0][1], wr + Math.sin(a) * ar), arch: true });
    }
  }
  if (area(outline) < 0) outline.reverse();

  /** The body's form: in at the top, in at the ends, crowned across, corners rounded in plan, tucked in underneath. */
  const form = (x: number, y: number, z: number): THREE.Vector3 => {
    const ax = Math.min(1, Math.abs(x) / half), az = Math.min(1, Math.abs(z) / L);
    let kx = (1 - tum * smooth(belt, top, y)) * (1 - tap * az ** 5);
    if (y < wr + 0.12) kx *= 1 - 0.06 * (1 - smooth(0.2, wr + 0.12, y));
    return new THREE.Vector3(
      x * kx,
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
  const nearest = (q: P) => upper.reduce((bi, p, i) => (Math.hypot(p.z - q[0], p.y - q[1]) < Math.hypot(upper[bi].z - q[0], upper[bi].y - q[1]) ? i : bi), 0);
  const beltEnd = (front: boolean) => {
    let best = -1;
    upper.forEach((p, i) => { if (Math.abs(p.y - belt) < 1e-6 && (best < 0 || (front ? p.z > upper[best].z : p.z < upper[best].z))) best = i; });
    return best;
  };
  // Margins of paint round the screens: the scuttle below, the roof's edge above.
  upper = splitRun(upper, beltEnd(true), nearest(S.glass[2]), [0.05, 0.06]);
  if (S.rearGlass !== false) upper = splitRun(upper, nearest(S.glass[1]), beltEnd(false), [0.06, 0.05]);
  /** Edges (by the index they start at) that are glass: the screens without their first and last edges. */
  const screenEdges = new Set<number>();
  const run = (from: number, to: number) => {
    const idx: number[] = [];
    for (let i = from; i !== to; i = (i + 1) % upper.length) idx.push(i);
    for (let k = 1; k < idx.length - 1; k++) screenEdges.add(idx[k]);
  };
  run(beltEnd(true), nearest(S.glass[2]));
  if (S.rearGlass !== false) run(nearest(S.glass[1]), beltEnd(false));
  const rearTopZ = upper[nearest(S.glass[1])].z;

  const meshes = new Map<string, Mesh>();
  const mesh = (color: string, kind: number) => {
    const k = `${color}|${kind}`;
    let m = meshes.get(k);
    if (!m) meshes.set(k, (m = new Mesh(color, kind)));
    return m;
  };
  const paintIn = (y: number) => (S.lower && y < (S.lowerY ?? 0) ? mesh(S.lower, KIND.trim) : mesh(BODY, KIND.paint));
  const glassSolid = new Mesh(GLASS, KIND.glass), glassClear = new Mesh(GLASS, KIND.glass);
  /** The cabin's inside of the glasshouse's panels, for looking in through the windows. */
  const lining = new Mesh(CABIN, KIND.cabin);

  // Across the width: the chamfers at the very sides, the A pillars, then the panel.
  const XS = simple ? [-half, -half + APILLAR, half - APILLAR, half] : [-half, -half + C, -half + APILLAR, -half * 0.5, 0, half * 0.5, half - APILLAR, half - C, half];

  /** A band of the body across the width along each edge of `poly` (except those `skip` says). */
  const strip = (poly: Pt[], chamfered: Pt[], skip: (a: Pt, b: Pt) => boolean, pick: (a: Pt, b: Pt, k: number, i: number) => Mesh | null, line: boolean, xs = XS) => {
    const n = poly.length, K = xs.length - 1;
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      if (skip(a, b)) continue;
      const ca = chamfered[i], cb = chamfered[(i + 1) % n];
      // Each column's two ends, formed.
      const cols = xs.map((x, k) => {
        const edge = k === 0 || k === K;
        const pa = edge ? ca : a, pb = edge ? cb : b;
        return [form(x, pa.y, pa.z), form(x, pb.y, pb.z)];
      });
      // Outward, roughly: right of the direction of travel.
      const out = new THREE.Vector3(0, -(b.z - a.z), b.y - a.y).normalize();
      const qn = cols.slice(0, K).map((c, k) => {
        const n0 = new THREE.Vector3().subVectors(cols[k + 1][0], c[0]).cross(new THREE.Vector3().subVectors(c[1], c[0])).normalize();
        return n0.dot(out) < 0 ? n0.negate() : n0;
      });
      for (let k = 0; k < K; k++) {
        const m = pick(a, b, k, i);
        if (!m) continue;
        // Smooth across the panel, sharp at the chamfers.
        const nAt = (kk: number) => (simple || kk <= 1 || kk >= K - 1 ? qn[k] : new THREE.Vector3().addVectors(qn[kk - 1], qn[kk]).normalize());
        const [p0, p1] = cols[k], [q0, q1] = cols[k + 1];
        const n0 = nAt(k), n1 = nAt(k + 1);
        m.tri(p0, q0, q1, n0, n1, n1);
        m.tri(p0, q1, p1, n0, n1, n0);
        if (line && !simple && m !== glassClear && m !== glassSolid) {
          // The same panel from inside, a little in.
          const inn = (p: THREE.Vector3, nn: THREE.Vector3) => p.clone().addScaledVector(nn, -0.012);
          const m0 = n0.clone().negate(), m1 = n1.clone().negate();
          lining.tri(inn(p0, n0), inn(q1, n1), inn(q0, n1), m0, m1, m1);
          lining.tri(inn(p0, n0), inn(p1, n0), inn(q1, n1), m0, m0, m1);
        }
      }
    }
  };

  /** A flat side of a polygon at x = ±half, with holes; `pick` its colour by height. */
  const side = (poly: Pt[], holes: Pt[][], pick: (y: number) => Mesh, line: boolean) => {
    const contour = poly.map((p) => new THREE.Vector2(p.z, p.y));
    const hs = holes.map((h) => h.map((p) => new THREE.Vector2(p.z, p.y)));
    const all = [...contour, ...hs.flat()];
    const faces = THREE.ShapeUtils.triangulateShape(contour, hs);
    for (const s of [1, -1]) {
      for (const f of faces) {
        const v = f.map((i) => form(s * half, all[i].y, all[i].x));
        const cy = (all[f[0]].y + all[f[1]].y + all[f[2]].y) / 3;
        // Out, and a little up where the glasshouse leans in.
        const n = new THREE.Vector3(s, cy > belt ? tum * 1.6 : 0, 0).normalize();
        pick(cy).tri(v[0], v[1], v[2], n);
        if (line && !simple) {
          const inn = v.map((p) => p.clone().addScaledVector(n, -0.012));
          lining.tri(inn[0], inn[2], inn[1], n.clone().negate());
        }
      }
    }
  };

  // The lower body, split at the two-tone line if it has one.
  const cutY = S.lower ? S.lowerY! : null;
  const bands = cutY !== null ? [clip(lower, 'y', cutY, false), clip(lower, 'y', cutY, true)] : [lower];
  const onCut = (a: Pt, b: Pt) => cutY !== null && Math.abs(a.y - cutY) < 1e-6 && Math.abs(b.y - cutY) < 1e-6;
  for (const band of bands) {
    if (band.length < 3) continue;
    if (area(band) < 0) band.reverse();
    const ch = inset(band, (a, b) => (onBelt(a, b) || onCut(a, b) ? 0 : C));
    side(ch, [], (y) => paintIn(y), false);
    strip(band, ch, onCut, (a, b) => {
      if (onBelt(a, b)) return mesh(CABIN, KIND.cabin);
      // Under the car and inside the wheel arches.
      if ((a.arch && b.arch) || (Math.max(a.y, b.y) < Math.min(...S.profile.map((p) => p[1])) + 0.05 && Math.abs(a.y - b.y) < 0.05)) return mesh(DARK, KIND.trim);
      return paintIn((a.y + b.y) / 2);
    }, false, simple ? [-half, half] : XS);
  }

  // The glasshouse: sides with the windows cut out, and the band over the top with the screens in it.
  const upperC = inset(upper, (a, b) => (onBelt(a, b) ? 0 : C));
  const frame = inset(upper, (a, b) => (onBelt(a, b) ? 0.03 : 0.06));
  const gz0 = Math.min(S.glass[0][0], S.glass[1][0]), gz1 = Math.max(S.glass[2][0], S.glass[3][0]);
  const cuts = [gz0, ...S.pillars.flatMap((z) => [z - 0.05, z + 0.05]), gz1];
  const panes: Pt[][] = [];
  for (let i = 0; i + 1 < cuts.length; i += 2) {
    let pane = clip(clip(frame, 'z', cuts[i], true), 'z', cuts[i + 1], false);
    pane = clip(pane, 'y', belt + 0.03, true);
    if (pane.length >= 3 && Math.abs(area(pane)) > 0.01) panes.push(pane);
  }
  side(upperC, panes, () => mesh(BODY, KIND.paint), true);
  for (const pane of panes) {
    const contour = pane.map((p) => new THREE.Vector2(p.z, p.y));
    for (const f of THREE.ShapeUtils.triangulateShape(contour, [])) {
      for (const s of [1, -1]) {
        const v = f.map((i) => form(s * half, contour[i].y, contour[i].x));
        const n = new THREE.Vector3(s, tum * 1.6, 0).normalize();
        glassSolid.tri(v[0], v[1], v[2], n);
        glassClear.tri(v[0], v[1], v[2], n);
      }
    }
  }
  // The screens span the columns between the A pillars.
  const isScreen = (k: number, i: number) => screenEdges.has(i) && XS[k] >= -half + APILLAR - 1e-6 && XS[k + 1] <= half - APILLAR + 1e-6;
  strip(upper, upperC, onBelt, (_a, _b, k, i) => (isScreen(k, i) ? glassClear : mesh(BODY, KIND.paint)), true);
  // The same screens, solid, for the parked cars.
  strip(upper, upperC, onBelt, (_a, _b, k, i) => (isScreen(k, i) ? glassSolid : null), false);

  // ---------- parts stuck on ----------
  const parts: THREE.BufferGeometry[] = [];
  const plates: THREE.BufferGeometry[] = [];
  /** The nose (sg 1) or tail (-1) of the profile at height y. */
  const endZ = (y: number, sg: number): number | null => {
    let best: number | null = null;
    for (let i = 0; i + 1 < S.profile.length; i++) {
      const [z1, y1] = S.profile[i], [z2, y2] = S.profile[i + 1];
      if ((y - y1) * (y - y2) > 0 || y1 === y2) continue;
      const z = z1 + ((z2 - z1) * (y - y1)) / (y2 - y1);
      if (Math.sign(z) === sg && (best === null || z * sg > best * sg)) best = z;
    }
    return best;
  };
  /** Puts `g` (built facing +z) on the nose or tail at (x, y), `out` proud of it. */
  const stick = (g: THREE.BufferGeometry, x: number, y: number, sg: number, out = 0.01, upright = false): boolean => {
    const z0 = endZ(y, sg);
    if (z0 === null) return false;
    const at = (dx: number, dy: number) => form(x + dx, y + dy, endZ(y + dy, sg) ?? z0);
    const P0 = at(0, 0);
    // Upright (a number plate stands straight up even where the nose slopes under).
    const tx = at(0.03, 0).sub(at(-0.03, 0)), ty = upright ? new THREE.Vector3(0, 0.06, 0) : at(0, 0.03).sub(at(0, -0.03));
    const nz = new THREE.Vector3().crossVectors(tx, ty).normalize().multiplyScalar(sg);
    if (nz.z * sg < 0) nz.negate();
    const ny = ty.normalize(), nx = new THREE.Vector3().crossVectors(ny, nz).normalize();
    ny.crossVectors(nz, nx);
    const m = new THREE.Matrix4().makeBasis(nx, ny, nz).setPosition(P0.addScaledVector(nz, out));
    g.applyMatrix4(m);
    (g.userData.plate ? plates : parts).push(g);
    return true;
  };
  const sideX = (y: number, z: number) => form(half, y, z).x;
  const ly = S.lampY ?? 0.73, ty = (S.tailY ?? 0.9) - 0.07, lampKind = S.lamps ?? 'slit';
  for (const s of [-1, 1]) {
    // Headlamps, a running-light strip along them, an indicator at the outer end.
    const hx = s * half * (lampKind === 'round' ? 0.68 : 0.66);
    if (lampKind === 'round') stick(part(new THREE.CylinderGeometry(0.085, 0.085, 0.04, 12).rotateX(Math.PI / 2), LIGHT, 0, 0, 0, KIND.lamp), hx, ly, 1, 0.005);
    else if (lampKind === 'square') stick(box(0.28, 0.16, 0.04, LIGHT, 0, 0, 0, KIND.lamp), hx, ly, 1, 0.005);
    else {
      const slit = new THREE.Shape([[-0.2, -0.045], [0.16, -0.065], [0.21, -0.01], [0.19, 0.05], [-0.18, 0.06]].map(([x, y]) => new THREE.Vector2(x * s, y)));
      stick(part(new THREE.ExtrudeGeometry(slit, { depth: 0.03, bevelEnabled: false }).translate(0, 0, -0.02), LIGHT, 0, 0, 0, KIND.lamp), hx, ly, 1, 0.005);
    }
    if (!simple) {
      stick(box(0.3, 0.025, 0.02, DRL, 0, 0, 0, KIND.drl), s * half * 0.6, ly - 0.075, 1, 0.012);
      stick(box(0.08, 0.06, 0.03, AMBER, 0, 0, 0, KIND.indicator), s * half * 0.9, ly, 1, 0.004);
      // A repeater on the front wing.
      const wz = (S.wheels[0] + 0.55) + 0;
      if (!truck) parts.push(box(0.03, 0.04, 0.1, AMBER, s * (sideX(ly - 0.05, wz) + 0.01), ly - 0.05, wz + dz, KIND.indicator));
    }
    if (S.rearGlass !== false && !truck) {
      // Tail lamps, an indicator and a reversing lamp in each cluster.
      const tw = Math.min(0.36, half * 0.42);
      stick(box(tw, 0.12, 0.03, TAIL, 0, 0, 0, KIND.tail), s * half * 0.72, ty, -1, 0.003);
      if (!simple) {
        stick(box(0.09, 0.05, 0.02, AMBER, 0, 0, 0, KIND.indicator), s * half * 0.84, ty - 0.085, -1, 0.004);
        stick(box(0.09, 0.05, 0.02, LIGHT, 0, 0, 0, KIND.reverse), s * half * 0.62, ty - 0.085, -1, 0.004);
      }
    }
  }
  if (S.rearGlass !== false && !truck && !simple) {
    // The third brake lamp at the top of the rear window.
    const yb = Math.max(belt + 0.05, top - 0.08);
    stick(box(0.28, 0.035, 0.03, TAIL, 0, 0, 0, KIND.tail), 0, yb, -1, 0.01);
  }
  if (S.grille !== false) stick(box(half * 0.95, 0.17, 0.03, DARK, 0, 0, 0), 0, ly - 0.14, 1, 0.008);
  // Number plates (blue or green: the shader's, by kind 11).
  const plate = (sg: number, y: number) => {
    if (S.plate === false) return;
    const code = plateCode(PLATE_STYLE.blue);
    const p = simple ? plateFace(0.44, 0.14, 0.02, code) : merge([box(0.46, 0.15, 0.02, PLATE_EDGE, 0, 0, 0), plateFace(0.42, 0.12, 0.02, code, 0, 0, 0.004)]);
    p.userData.plate = true;
    stick(p, 0, y, sg, 0.045, true);
  };
  plate(1, (S.plateY ?? 0.5) - 0.055);
  if (S.rearGlass !== false && !truck) plate(-1, (S.rearPlateY ?? 0.66) - 0.055);
  // Bumpers round the nose and tail: a band proud of the body, a black lip under it.
  for (const sg of simple ? [] : S.rearGlass === false ? [1] : [1, -1]) {
    const yb = S.bumperY ?? wr + 0.02, hb = 0.16;
    const z0 = endZ(yb + hb / 2, sg);
    if (z0 === null) continue;
    const band = new Mesh(S.lower ? S.lower : BODY, S.lower ? KIND.trim : KIND.paint), lip = new Mesh(DARK, KIND.trim);
    const N = 10;
    for (let k = 0; k < N; k++) {
      const x0 = -half * 0.99 + (k / N) * half * 1.98, x1 = -half * 0.99 + ((k + 1) / N) * half * 1.98;
      const P = (x: number, y: number, o: number) => { const q = form(x, y, (endZ(y, sg) ?? z0)); q.z += sg * o; return q; };
      const nn = new THREE.Vector3(0, 0, sg);
      band.tri(P(x0, yb, 0.03), P(x1, yb, 0.03), P(x1, yb + hb, 0.03), nn);
      band.tri(P(x0, yb, 0.03), P(x1, yb + hb, 0.03), P(x0, yb + hb, 0.03), nn);
      const up = new THREE.Vector3(0, 1, 0);
      band.tri(P(x0, yb + hb, 0.03), P(x1, yb + hb, 0.03), P(x1, yb + hb, -0.02), up);
      band.tri(P(x0, yb + hb, 0.03), P(x1, yb + hb, -0.02), P(x0, yb + hb, -0.02), up);
      lip.tri(P(x0, yb - 0.05, 0.02), P(x1, yb - 0.05, 0.02), P(x1, yb, 0.03), nn);
      lip.tri(P(x0, yb - 0.05, 0.02), P(x1, yb, 0.03), P(x0, yb, 0.03), nn);
    }
    for (const m of [band, lip]) { const g = m.geometry(); if (g) parts.push(g); }
  }
  // Door shut lines down the sides, handles, the sill.
  for (const s of simple ? [] : [-1, 1]) {
    for (const z of S.doors) {
      const sill = Math.max(wr + 0.05, S.profile[0][1] + 0.08);
      const a = form(s * half, sill, z), b = form(s * half, belt - 0.02, z);
      a.x += s * 0.004; b.x += s * 0.004;
      parts.push(beam(a.toArray(), b.toArray(), 0.008, 0.012, DARK));
    }
    for (let i = 0; i + 1 < S.doors.length; i++) {
      const hz = S.doors[i + 1] - 0.17, hy = belt - 0.1;
      const c = S.lower && (S.lowerY ?? 0) > hy ? S.lower : BODY;
      parts.push(box(0.03, 0.035, 0.15, c === BODY ? BODY : c, s * (sideX(hy, hz) + 0.012), hy, hz + dz, c === BODY ? KIND.paint : KIND.trim));
    }
    // Door mirrors: a short arm out, a housing in the paint, glass behind.
    const mz = S.mirrorZ ?? Math.max(...S.glass.map((q) => q[0])) - 0.1, my = belt + 0.06, mx = sideX(belt, mz);
    const k = THREE.MathUtils.clamp(S.wid / 1.78, 0.7, 1.1);
    parts.push(box(0.1 * k, 0.03 * k, 0.06 * k, DARK, s * (mx + 0.05 * k), my - 0.02, mz + dz));
    parts.push(box(0.19 * k, 0.12 * k, 0.09 * k, BODY, s * (mx + 0.17 * k), my + 0.02, mz + dz));
    parts.push(box(0.16 * k, 0.09 * k, 0.01, GLASS, s * (mx + 0.17 * k), my + 0.02, mz - 0.047 * k + dz, KIND.trim));
  }
  // Wipers parked at the foot of the windscreen.
  if (!simple) {
    const [wz, wy] = S.glass[3];
    for (const x0 of [-half * 0.45, half * 0.12]) {
      const a = form(x0, wy + 0.03, wz - 0.03), b = form(x0 + half * 0.6, wy + 0.06, wz - 0.06);
      parts.push(beam(a.toArray(), b.toArray(), 0.015, 0.012, DARK));
    }
  }
  if (S.extra === 'rails') for (const s of [-1, 1]) parts.push(box(0.05, 0.05, 2.3, '#2a2b2e', s * 0.7, top + 0.03, -0.75 + dz));
  if (S.extra === 'taxi') {
    // The roof light: white, a blue 出租 panel down each side that glows.
    parts.push(box(0.66, 0.2, 0.26, '#ecebe6', 0, top + 0.1, -0.25 + dz));
    for (const s of [-1, 1]) parts.push(box(0.01, 0.12, 0.2, '#2a6fc9', s * 0.335, top + 0.11, -0.25 + dz, KIND.sign));
    parts.push(box(0.5, 0.08, 0.01, '#f2b62a', 0, top + 0.12, -0.11 + dz, KIND.sign));
  }
  if (S.extra === 'robo') {
    // The test kit on the roof: a frame, the lidar drum with its cap, a camera either side.
    parts.push(box(1.25, 0.05, 1.0, '#2a2b2e', 0, top + 0.03, -0.6 + dz));
    parts.push(part(new THREE.CylinderGeometry(0.15, 0.15, 0.18, simple ? 6 : 14), '#1c1d20', 0, top + 0.145, -0.55 + dz));
    parts.push(part(new THREE.CylinderGeometry(0.12, 0.15, 0.07, simple ? 6 : 14), '#c9ccd0', 0, top + 0.27, -0.55 + dz));
    for (const s of simple ? [] : [-1, 1]) {
      parts.push(box(0.14, 0.11, 0.16, '#202124', s * 0.55, top + 0.11, -0.2 + dz));
      parts.push(box(0.07, 0.07, 0.01, GLASS, s * 0.55, top + 0.11, -0.115 + dz, KIND.trim));
    }
  }
  if (S.stripe && !simple) {
    // A band down each side, stepping over the wheel arches.
    const st = S.stripe, band = new Mesh(st.color, KIND.trim), N = 36;
    const archTop = (z: number) => Math.max(0, ...S.wheels.map((cz) => (Math.abs(z - cz) < ar ? wr + Math.sqrt(ar * ar - (z - cz) ** 2) + 0.012 : 0)));
    for (const s of [-1, 1]) {
      for (let k = 0; k < N; k++) {
        const zs = [k, k + 1].map((j) => st.z[0] + ((st.z[1] - st.z[0]) * j) / N);
        const ys = zs.map((z) => {
          const t = (z - st.z[0]) / (st.z[1] - st.z[0]);
          return [st.tail[0] + (st.nose[0] - st.tail[0]) * t, Math.max(archTop(z), st.tail[1] + (st.nose[1] - st.tail[1]) * t)];
        });
        if (ys[0][1] >= ys[0][0] - 0.01 || ys[1][1] >= ys[1][0] - 0.01) continue;
        const P = (z: number, y: number) => { const q = form(s * half, y, z); q.x += s * 0.003; return q; };
        const n = new THREE.Vector3(s, 0, 0);
        band.tri(P(zs[0], ys[0][1]), P(zs[1], ys[1][1]), P(zs[1], ys[1][0]), n);
        band.tri(P(zs[0], ys[0][1]), P(zs[1], ys[1][0]), P(zs[0], ys[0][0]), n);
      }
    }
    const g = band.geometry();
    if (g) parts.push(g);
  }
  for (const sg of simple ? [] : S.signs ?? []) for (const s of [-1, 1]) parts.push(sideSign(sg.sign, s, sideX(sg.y, sg.z), sg.y, sg.z + dz, sg.w, sg.h));
  if (!truck && S.green < 1 && !simple) {
    // The tailpipe, for the cars that burn petrol (the electric ones have none, nor does one of
    // these with green plates: dropPipe, and the shader by the plates, vehicleMaterial).
    parts.push(part(new THREE.CylinderGeometry(0.035, 0.035, 0.16, 8).rotateX(Math.PI / 2), TRIM, -half * 0.55, S.profile[0][1] - 0.03, -L + 0.12 + dz, KIND.pipe));
  }

  // ---------- the cabin ----------
  const cabin: THREE.BufferGeometry[] = [];
  if (simple) {
    const outMeshes = [...meshes.values()].map((m) => m.geometry()).filter((g): g is THREE.BufferGeometry => !!g);
    return { parts: [...outMeshes, ...parts], plates, glassSolid: [glassSolid.geometry()!].filter(Boolean), glass: [], cabin: [] };
  }
  const seat = seatOf(S);
  const hipZ = seat.z - dz, hipY = seat.y, seatX = seat.x;
  for (const s of [-1, 1]) {
    // Front seats: the backs and headrests show above the doors.
    // Raked back as far as the driver leans (figures.ts DRIVING), just behind them.
    const rake = S.cab ? -0.12 : -0.38;
    const back = box(0.48, 0.62, 0.1, CABIN, 0, 0.31, -0.13).rotateX(rake);
    back.translate(s * seatX, hipY - 0.02, hipZ + dz);
    const rest = box(0.24, 0.17, 0.1, CABIN, 0, 0.7, -0.15).rotateX(rake);
    rest.translate(s * seatX, hipY - 0.02, hipZ + dz);
    cabin.push(back, rest);
  }
  // A bench behind (a row of them down a sightseeing cart).
  for (let z = hipZ - 0.95, n = 0; z > rearTopZ + 0.05 && n < (S.lane === 'walk' ? 6 : 1) && !truck; z -= 0.95, n++) {
    cabin.push(box(1.25 * (S.wid / 1.78), 0.55, 0.1, CABIN, 0, hipY + 0.3, z - 0.12 + dz));
    for (const s of [-1, 1]) cabin.push(box(0.22, 0.15, 0.09, CABIN, s * seatX, hipY + 0.66, z - 0.2 + dz));
  }
  // The dashboard under the windscreen, the steering wheel in front of the driver (on the left).
  const fbZ = S.glass[3][0];
  cabin.push(box(S.wid * 0.86, 0.16, 0.42, CABIN, 0, belt - 0.02, fbZ - 0.28 + dz));
  {
    const wheel = part(new THREE.TorusGeometry(0.17, 0.022, 4, 14), '#151617', 0, 0, 0, KIND.cabin);
    // A truck's stands more upright, nearer the driver sat up straight.
    wheel.rotateX(S.cab ? -0.3 : -0.55);
    wheel.translate(seatX, hipY + (S.cab ? 0.36 : 0.42), hipZ + (S.cab ? 0.4 : 0.42) + dz);
    cabin.push(wheel);
  }

  const outMeshes = [...meshes.values()].map((m) => m.geometry()).filter((g): g is THREE.BufferGeometry => !!g);
  return {
    parts: [...outMeshes, ...parts],
    plates,
    glassSolid: [glassSolid.geometry()!].filter(Boolean),
    glass: [glassClear.geometry()!].filter(Boolean),
    cabin: [...cabin, lining.geometry()!].filter(Boolean),
  };
}

/**
 * A three-wheeler (docs/art-style.html 三轮车), nose along +z, its wheels apart (wheelsOf): the front
 * half an e-bike's (a leg shield and fairing in the paint, the headlamp, bars, a footboard, the
 * saddle), a frame back to the rear axle, and behind the rider a closed parcel box (`express`) or an
 * open bed with cartons in it (`cargo`). The saddle and bars stand to the rider as on an e-bike, so
 * the rider sits it in the same pose. `simple`: the big shapes only, for afar; `distant` fewer still.
 */
function trikeParts(S: CarDef, simple: boolean, distant = false): THREE.BufferGeometry[] {
  const zs = TRIKE_SADDLE, fz = S.wheels[0], rz = S.wheels[1], wr = S.wr;
  const parts: THREE.BufferGeometry[] = [];
  const prof = (pts: P[], w: number, color: string) => {
    const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false, curveSegments: 2 }).rotateY(-Math.PI / 2).translate(w / 2, 0, 0);
    return part(g, color);
  };
  // Leg shield up from the footboard to the fairing round the head of the bars.
  parts.push(prof([[zs + 0.48, 0.3], [zs + 0.66, 0.32], [zs + 0.82, 0.62], [zs + 0.88, 0.98], [zs + 0.78, 1.03], [zs + 0.68, 0.8], [zs + 0.52, 0.42]], 0.46, BODY));
  // The saddle on the body under it; the footboard between.
  parts.push(prof([[zs + 0.3, 0.3], [zs + 0.32, 0.42], [zs + 0.26, 0.8], [zs - 0.26, 0.81], [zs - 0.3, 0.6], [zs - 0.26, 0.3]], 0.42, BODY));
  parts.push(prof([[zs + 0.28, 0.8], [zs - 0.26, 0.8], [zs - 0.28, 0.84], [zs - 0.22, 0.88], [zs + 0.22, 0.88], [zs + 0.3, 0.84]], 0.34, DARK));
  if (!distant) parts.push(box(0.44, 0.08, 0.5, BODY, 0, 0.29, zs + 0.42));
  // The frame back to the rear axle, the axle.
  parts.push(box(0.16, 0.08, zs - rz + 0.5, DARK, 0, 0.3, (zs + rz - 0.5) / 2));
  if (!distant) parts.push(box(1.1, 0.07, 0.07, DARK, 0, wr, rz));
  const lamp = box(0.2, 0.08, 0.03, LIGHT, 0, 1.06, zs + 0.92, KIND.lamp);
  if (!simple) {
    // Fairing over the bars, its lamp, running light and indicators.
    parts.push(prof([[zs + 0.66, 0.98], [zs + 0.88, 1.0], [zs + 0.9, 1.1], [zs + 0.8, 1.16], [zs + 0.64, 1.14]], 0.42, BODY));
    parts.push(lamp, box(0.14, 0.02, 0.02, DRL, 0, 1.115, zs + 0.9, KIND.drl));
    for (const s of [-1, 1]) parts.push(box(0.05, 0.035, 0.035, AMBER, s * 0.18, 1.06, zs + 0.9, KIND.indicator));
    // Fork, front mudguard, bars with grips and mirrors, the rubber mat.
    for (const s of [-1, 1]) parts.push(beam([s * 0.07, wr, fz], [s * 0.05, 0.84, fz - 0.16], 0.035, 0.035, TRIM));
    parts.push(beam([0, 0.84, fz - 0.16], [0, 1.15, zs + 0.8], 0.04, 0.04, TRIM));
    parts.push(prof([[fz - 0.24, 0.46], [fz, 0.56], [fz + 0.22, 0.5], [fz + 0.24, 0.45], [fz, 0.51], [fz - 0.22, 0.43]], 0.15, BODY));
    parts.push(beam([-0.32, 1.17, zs + 0.8], [0.32, 1.17, zs + 0.8], 0.03, 0.03, TRIM));
    for (const s of [-1, 1]) {
      parts.push(box(0.1, 0.04, 0.04, RUBBER, s * 0.31, 1.17, zs + 0.8));
      parts.push(beam([s * 0.24, 1.18, zs + 0.8], [s * 0.3, 1.42, zs + 0.77], 0.015, 0.015, TRIM));
      parts.push(box(0.11, 0.08, 0.02, DARK, s * 0.31, 1.45, zs + 0.77));
    }
    parts.push(box(0.36, 0.02, 0.44, RUBBER, 0, 0.34, zs + 0.42));
  } else if (!distant) parts.push(lamp);
  const back = S.trike === 'express' ? -1.5 : -1.53;
  const tail = (y: number) => {
    if (simple) return;
    for (const s of [-1, 1]) {
      parts.push(box(0.12, 0.08, 0.02, TAIL, s * 0.45, y, back - 0.01, KIND.tail));
      parts.push(box(0.07, 0.06, 0.02, AMBER, s * 0.32, y, back - 0.01, KIND.indicator));
    }
  };
  if (S.trike === 'express') {
    // The parcel box, a green band round it, 快递 on the sides and the back, the doors' seam.
    const bz = (zs - 0.28 + back) / 2, bd = zs - 0.28 - back;
    parts.push(box(1.12, 1.05, bd, BODY, 0, 1.125, bz));
    if (distant) return parts;
    parts.push(box(1.16, 0.06, bd + 0.04, DARK, 0, 0.58, bz));
    parts.push(box(1.124, 0.12, bd + 0.004, '#2f6d4f', 0, 0.86, bz, KIND.trim));
    if (!simple) {
      for (const s of [-1, 1]) parts.push(sideSign('express', s, 0.56, 1.28, bz, 0.62, 0.31));
      parts.push(plateFace(0.5, 0.25, 0.004, signCode('express')).rotateY(Math.PI).translate(0, 1.3, back - 0.003));
      parts.push(box(0.012, 0.9, 0.01, '#5a5c60', 0, 1.13, back - 0.004));
    }
    tail(0.72);
  } else {
    // The open bed: a floor and four low sides in the paint, the cartons in it.
    const bz = (zs - 0.26 + back) / 2, bd = zs - 0.26 - back;
    parts.push(box(1.2, 0.05, bd, BODY, 0, 0.62, bz));
    if (!distant) parts.push(box(1.0, 0.08, bd - 0.05, DARK, 0, 0.56, bz));
    for (const [w, d, x, z] of [[1.2, 0.04, 0, back + 0.02], [1.2, 0.04, 0, zs - 0.28], [0.04, bd, 0.58, bz], [0.04, bd, -0.58, bz]]) parts.push(box(w, 0.3, d, BODY, x, 0.79, z));
    if (!distant) {
      for (const [x, z, c, r] of [[-0.25, -0.3, 0.42, 0.3], [0.22, -0.25, 0.4, -0.2], [0, 0.25, 0.38, 0.1], [-0.05, -0.27, 0.36, 0.5]] as const) {
        const y = 0.645 + (x === -0.05 ? 0.42 : 0) + c / 2;
        parts.push(part(new THREE.BoxGeometry(c, c, c * 1.2).rotateY(r), '#b48a5a', x, y, bz + z, KIND.trim));
        if (!simple) parts.push(part(new THREE.BoxGeometry(c + 0.004, 0.05, c * 1.2 + 0.004).rotateY(r), '#c9a06c', x, y + c / 2 - 0.02, bz + z, KIND.trim));
      }
    }
    tail(0.78);
  }
  return parts;
}

/** A car a long way off (beyond the parked cars' detail distance): a box for the body, one for the glasshouse, lamps, wheels. */
function coarse(S: CarDef): THREE.BufferGeometry {
  const truck = S.extra === 'truck';
  const L = S.len, W = S.wid, top = Math.max(...S.profile.map((p) => p[1]));
  const parts: THREE.BufferGeometry[] = [];
  const dz = truck ? TRUCK_CAB_Z : 0;
  const gz0 = Math.min(S.glass[0][0], S.glass[1][0]), gz1 = Math.max(S.glass[2][0], S.glass[3][0]);
  const low = S.profile[0][1];
  parts.push(box(W * 0.98, S.belt - low, (truck ? 1.75 : L) * 0.96, BODY, 0, (S.belt + low) / 2, dz));
  parts.push(box(W * 0.88, top - S.belt, gz1 - gz0, GLASS, 0, (top + S.belt) / 2, (gz0 + gz1) / 2 + dz));
  for (const s of [-1, 1]) parts.push(box(0.36, 0.12, 0.05, LIGHT, s * W * 0.33, S.lampY ?? 0.73, (truck ? 0.88 : L / 2) + dz, KIND.lamp));
  if (truck) parts.push(box(2.1, 2.15, 4.2, '#f6c62e', 0, 1.95, -1.0, KIND.trim));
  const axles = truck ? [S.wheels[0] + TRUCK_CAB_Z, TRUCK_REAR_AXLE] : S.wheels;
  for (const x of [W / 2 - 0.12, -(W / 2 - 0.12)]) for (const z of axles) parts.push(part(new THREE.CylinderGeometry(S.wr, S.wr, 0.22, 6, 1, true).rotateZ(Math.PI / 2), RUBBER, x, S.wr, z));
  const g = merge(parts);
  g.scale(CAR_SCALE, CAR_SCALE, CAR_SCALE);
  return g;
}

/** Which model a parked car at a map point is (the same every time the town is built). */
export function parkedModel(x: number, y: number): number {
  let h = Math.imul(Math.round(x * 10) | 0, 73856093) ^ Math.imul(Math.round(y * 10) | 0, 19349663);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  const r = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  return pick(r, (c) => c.parked);
}

/** A model for a car joining the traffic. */
export function trafficModel(r = Math.random()): number {
  return pick(r, (c) => c.traffic);
}

function pick(r: number, weight: (c: CarDef) => number): number {
  const total = CARS.reduce((s, c) => s + weight(c), 0);
  let t = r * total;
  for (let i = 0; i < CARS.length; i++) {
    t -= weight(CARS[i]);
    if (t < 0) return i;
  }
  return 0;
}

/** Whether a car of `model` with this random draw has green plates (and so no exhaust). */
export const isGreen = (model: number, r: number): boolean => r < (CARS[model] ?? CARS[0]).green;
