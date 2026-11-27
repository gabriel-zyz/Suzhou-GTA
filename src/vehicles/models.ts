import * as THREE from 'three';
import { PANEL_GLSL } from './panels';
import { NIGHT } from '../world/night';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PBR, STREET } from '../world/shading';
import { RAIN, WET } from '../world/weather';
import { carGeometry, carLayout, rimOf, withPlates } from './cars';
import type { Rim } from './shell';
import { AMBER, BIKE, BODY, CHROME, DARK, DRL, GLASS, KIND, LIGHT, RIM, RUBBER, TAIL, TRIM, VFINE, beam, box, indexed, merge, mirrored, part, profile, roundedBox, tyre } from './parts';
import { GLOW_SIGNS, PLATE_GLSL, plateAtlas, signNumber } from './plates';
import { TRAIT_GLSL } from './traits';
import { BUS, BUS_CODE_NUMBER, BUS_GLSL, BUS_PANE_GLSL, busAtlas, busGeometry, busWheel } from './bus';

/** Vehicle types, mirrored in scripts/lib/streetscape.mjs (buses only run in traffic, never parked). */
export const VehicleType = { Car: 0, Ebike: 1, Bus: 2, Bike: 3 } as const;
export type VehicleType = (typeof VehicleType)[keyof typeof VehicleType];
export const VEHICLE_TYPES: VehicleType[] = [VehicleType.Car, VehicleType.Ebike, VehicleType.Bus, VehicleType.Bike];

/** Two-wheelers (an e-bike, a shared bicycle): light, ridden astride, knocked over rather than shoved. */
export const isCycle = (type: VehicleType): boolean => type === VehicleType.Ebike || type === VehicleType.Bike;

/** Paint colours; they tint only the painted panels (see vehicleMaterial). */
export const BODY_COLORS: Record<VehicleType, THREE.Color[]> = {
  // Mostly white, silver and black, as on Chinese streets.
  [VehicleType.Car]: ['#f2f2f0', '#f2f2f0', '#d6d8db', '#1d1f22', '#8d9196', '#a11f24', '#2c4f8f', '#f4f3ef'].map((c) => new THREE.Color(c)),
  [VehicleType.Ebike]: ['#f0f0ee', '#1e1f22', '#b3232a', '#2d5aa0', '#e7d9b8', '#8fbf9f', '#f2b8c6', '#9aa0a6'].map((c) => new THREE.Color(c)),
  // The buses' silver (bus.ts: the black band, teal lines and adverts are in the model).
  [VehicleType.Bus]: ['#c9cdd1', '#d1d4d7', '#c3c7cb'].map((c) => new THREE.Color(c)),
  // Shared bikes (共享单车) in the three colours on Suzhou's pavements: yellow, blue, green; no names on them.
  [VehicleType.Bike]: ['#f2c21b', '#f2c21b', '#2d7fd2', '#36b37e'].map((c) => new THREE.Color(c)),
};

// ---------- car ----------

// The cars are built by cars.ts, a model at a time (Vehicle.model); VehicleType.Car alone means the saloon.

// ---------- e-bike ----------

/**
 * Step-through electric scooter (电动车), nose along +z, 1.7 m long: painted
 * leg shield, front fender and rear body, a headlamp fairing with indicators,
 * handlebar with grips and two round mirrors on stalks, a rubber-matted
 * footboard, long saddle, chrome rear rack with a backrest pad, tail lamp and
 * plate, telescopic fork, and a hub motor in the back wheel.
 */
export function ebikeGeometry(wheels: boolean, stand: 'down' | 'up' | 'none' = wheels ? 'down' : 'up'): THREE.BufferGeometry {
  const steel = '#80868c';
  const parts: THREE.BufferGeometry[] = [
    ...(wheels ? placedWheels(VehicleType.Ebike) : []),
    ...(stand !== 'none' ? [centreStandPart(CENTRE_TOP.low, stand)] : []),
    // Hub motor.
    part(new THREE.CylinderGeometry(0.11, 0.11, 0.14, VFINE ? 18 : 12).rotateZ(Math.PI / 2), steel, 0, 0.23, -0.6),
    // Fork legs and the steering head.
    ...mirrored((s) => beam([s * 0.065, 0.24, 0.6], [s * 0.05, 0.74, 0.46], 0.035, 0.035, steel)),
    // Front fender over the wheel.
    profile([[0.4, 0.44], [0.58, 0.49], [0.8, 0.45], [0.86, 0.38], [0.82, 0.36], [0.76, 0.42], [0.58, 0.45], [0.42, 0.41]], 0.13, BODY, 0, 0.015),
    // Leg shield, from the footboard up to the fairing.
    profile([[0.22, 0.3], [0.38, 0.32], [0.5, 0.62], [0.54, 0.96], [0.44, 1.0], [0.36, 0.78], [0.24, 0.42]], 0.42, BODY, 0, 0.02),
    // Headlamp fairing, its lamp, indicators and the dashboard.
    profile([[0.36, 0.98], [0.58, 1.0], [0.6, 1.1], [0.5, 1.17], [0.34, 1.15]], 0.46, BODY, 0, 0.02),
    box(0.24, 0.08, 0.03, LIGHT, 0, 1.06, 0.6),
    box(0.16, 0.025, 0.02, DRL, 0, 1.115, 0.585),
    box(0.16, 0.03, 0.12, GLASS, 0, 1.18, 0.42),
    // Handlebar, grips, brake levers, mirrors.
    beam([-0.32, 1.17, 0.38], [0.32, 1.17, 0.38], 0.03, 0.03, steel),
    ...mirrored((s) => [
      box(0.05, 0.035, 0.035, AMBER, s * 0.2, 1.08, 0.57),
      // (Round grips and round mirrors in their housings on the finer ones, ISSUES V48.)
      VFINE ? part(new THREE.CylinderGeometry(0.021, 0.021, 0.11, 10).rotateZ(Math.PI / 2), RUBBER, s * 0.31, 1.17, 0.38) : box(0.1, 0.04, 0.04, RUBBER, s * 0.31, 1.17, 0.38),
      beam([s * 0.22, 1.18, 0.4], [s * 0.3, 1.18, 0.47], 0.015, 0.012, TRIM),
      // (The mirrors' stalks 10 cm shorter since ISSUES V49: "镜杆像天线一样长"; the fine scooter's are as short.)
      beam([s * 0.24, 1.18, 0.38], [s * 0.3, VFINE ? 1.31 : 1.42, 0.35], 0.015, 0.015, TRIM),
      ...(VFINE ? [
        part(new THREE.CylinderGeometry(0.055, 0.05, 0.024, 14).rotateX(Math.PI / 2), DARK, s * 0.31, 1.345, 0.355),
        part(new THREE.CylinderGeometry(0.047, 0.047, 0.004, 14).rotateX(Math.PI / 2), '#aeb6bd', s * 0.31, 1.345, 0.341, KIND.chrome),
      ] : [box(0.11, 0.08, 0.02, DARK, s * 0.31, 1.45, 0.35)]),
    ]),
    // Footboard: painted skirt, black rubber mat.
    box(0.36, 0.1, 0.56, BODY, 0, 0.27, 0.0),
    box(0.3, 0.02, 0.48, RUBBER, 0, 0.33, 0.02),
    // Rear body under the saddle, and the saddle.
    // (The finer ones' flanks and saddle rounded over, ISSUES V48: the outline drawn in by the bevel it gets back.)
    ...(VFINE ? [
      profile([[-0.13, 0.35], [-0.11, 0.44], [-0.17, 0.74], [-0.69, 0.75], [-0.75, 0.65], [-0.63, 0.46], [-0.3, 0.39]], 0.36, BODY, 0, 0.05),
      profile([[-0.13, 0.81], [-0.72, 0.81], [-0.74, 0.83], [-0.69, 0.85], [-0.18, 0.85], [-0.11, 0.83]], 0.3, DARK, 0, 0.035),
    ] : [
      profile([[-0.08, 0.3], [-0.06, 0.42], [-0.12, 0.79], [-0.72, 0.8], [-0.8, 0.66], [-0.66, 0.42], [-0.3, 0.34]], 0.36, BODY, 0, 0.025),
      profile([[-0.1, 0.79], [-0.74, 0.79], [-0.77, 0.83], [-0.7, 0.87], [-0.16, 0.87], [-0.08, 0.83]], 0.3, DARK, 0, 0.03),
    ]),
    // Rear fender over the back wheel.
    profile([[-0.5, 0.44], [-0.68, 0.48], [-0.86, 0.42], [-0.86, 0.36], [-0.8, 0.38], [-0.66, 0.43], [-0.52, 0.4]], 0.14, BODY, 0, 0.015),
    // Rear rack and backrest.
    ...mirrored((s) => beam([s * 0.13, 0.86, -0.6], [s * 0.13, 0.9, -0.86], 0.02, 0.02, CHROME)),
    beam([-0.13, 0.9, -0.86], [0.13, 0.9, -0.86], 0.02, 0.02, CHROME),
    ...mirrored((s) => beam([s * 0.1, 0.9, -0.84], [s * 0.1, 1.06, -0.88], 0.02, 0.02, CHROME)),
    box(0.26, 0.13, 0.05, DARK, 0, 1.06, -0.88),
    // Tail lamp, plate.
    ...(VFINE ? [
      // (A rounded lamp cluster with its amber corners, a reflector under the plate, a mud flap, ISSUES V48.)
      roundedBox(0.24, 0.07, 0.04, 0.014, TAIL, 0, 0.73, -0.8),
      ...mirrored((s) => roundedBox(0.045, 0.05, 0.035, 0.012, AMBER, s * 0.145, 0.73, -0.795)),
      box(0.07, 0.022, 0.01, '#a3161c', 0, 0.475, -0.825),
      box(0.13, 0.12, 0.008, RUBBER, 0, 0.3, -0.875),
    ] : [box(0.2, 0.06, 0.03, TAIL, 0, 0.73, -0.8)]),
    box(0.15, 0.1, 0.012, '#e9efe7', 0, 0.55, -0.82),
  ];
  return merge(parts);
}

/**
 * An e-bike's centre stand (中撑, ISSUES V33): a steel U hinged under the back of the footboard
 * (`top`: the pivot's height), its two legs down to the road a little ahead of the pivot with a bar
 * across their feet and a tab on the left to tread it down by; swung back and up under the body as
 * it's ridden. Parked, an e-bike stands upright on it. `swing` turns down into up; a Vehicle's
 * `stand`: 0 down .. 1 up.
 */
export function centreStand(top: number): { pivot: THREE.Vector3; down: THREE.Vector3; up: THREE.Vector3; swing: THREE.Quaternion } {
  const pivot = new THREE.Vector3(0, top, -0.2);
  const down = new THREE.Vector3(0, 0.012 - top, 0.09);
  const up = new THREE.Vector3(0, -0.035, -1).normalize().multiplyScalar(down.length());
  return { pivot, down, up, swing: new THREE.Quaternion().setFromUnitVectors(down.clone().normalize(), up.clone().normalize()) };
}
/** Where the e-bikes' centre stands hang: under the step-through's and the rounded one's footboard, the 新国标 one's frame. */
export const CENTRE_TOP = { low: 0.22, gb: 0.28 };

const centreGeometries = new Map<number, THREE.BufferGeometry>();
/** The centre stand on its own, down, about its pivot (turned up about it by its swing). */
export function centreStandGeometry(top: number): THREE.BufferGeometry {
  let g = centreGeometries.get(top);
  if (!g) {
    const c = centreStand(top), steel = '#5f6469', d = c.down;
    g = merge([
      ...mirrored((s) => beam([s * 0.1, 0, 0], [s * 0.12, d.y, d.z], 0.022, 0.022, steel)),
      beam([-0.13, d.y + 0.01, d.z], [0.13, d.y + 0.01, d.z], 0.02, 0.02, steel),
      // The tab trodden on, out on the left.
      beam([0.12, d.y * 0.75, d.z * 0.75], [0.21, d.y * 0.72, d.z * 0.72], 0.018, 0.012, steel),
      box(0.06, 0.012, 0.04, RUBBER, 0.22, d.y * 0.72, d.z * 0.72),
    ]);
    centreGeometries.set(top, g);
  }
  return g;
}

/** The centre stand where `stand` puts it (0 down .. 1 up), into `out` (an object about the e-bike's own origin). */
export function placeCentreStand(out: THREE.Object3D, top: number, stand: number): void {
  const c = centreStand(top);
  out.position.copy(c.pivot);
  out.quaternion.identity().slerp(c.swing, THREE.MathUtils.clamp(stand, 0, 1));
}

/** The centre stand as part of a body's geometry: down (parked) or up (ridden). */
export function centreStandPart(top: number, way: 'down' | 'up'): THREE.BufferGeometry {
  const c = centreStand(top), g = centreStandGeometry(top).clone();
  if (way === 'up') g.applyQuaternion(c.swing);
  return g.translate(c.pivot.x, c.pivot.y, c.pivot.z);
}

/** Far stand-in for the scooter. */
function ebikeCoarse(): THREE.BufferGeometry {
  return merge([
    part(new THREE.CylinderGeometry(0.24, 0.24, 0.09, 8).rotateZ(Math.PI / 2), RUBBER, 0, 0.24, 0.58),
    part(new THREE.CylinderGeometry(0.24, 0.24, 0.09, 8).rotateZ(Math.PI / 2), RUBBER, 0, 0.24, -0.58),
    box(0.34, 0.1, 0.62, BODY, 0, 0.32, 0.05),
    box(0.36, 0.4, 0.62, BODY, 0, 0.58, -0.4),
    box(0.3, 0.08, 0.62, DARK, 0, 0.83, -0.42),
    box(0.4, 0.74, 0.14, BODY, 0, 0.72, 0.42),
    box(0.62, 0.05, 0.05, TRIM, 0, 1.16, 0.4),
    box(0.16, 0.1, 0.05, LIGHT, 0, 1.06, 0.5),
  ]);
}

// ---------- bus ----------

// The bus is built in bus.ts (ISSUES V27).

// ---------- shared bike ----------

export { BIKE };

let cranksGeometry: THREE.BufferGeometry | null = null;

/**
 * A bike or scooter knocked over lies on its side, rolled this far (rad) and held up this far off
 * the ground (m) on its bars and pedal. `lieLift`: how far up it is at a roll on the way (being
 * lifted, ISSUES P32): standing, none; most of the way over, all of it.
 */
export const LIE_ROLL = 1.38, LIE_LIFT = 0.26;
export const lieLift = (roll: number): number => LIE_LIFT * THREE.MathUtils.smoothstep(Math.abs(roll), 0.7, LIE_ROLL);

/** Cranks and pedals, turning about the bottom bracket (x axis through it); built once, every bike shares them. */
export function bikeCranksGeometry(): THREE.BufferGeometry {
  if (cranksGeometry) return cranksGeometry;
  const [by, bz] = BIKE.bb, c = BIKE.crank;
  return cranksGeometry = merge([
    ...[1, -1].flatMap((s) => {
      const a = s > 0 ? 0 : Math.PI, py = by + Math.sin(a) * c, pz = bz + Math.cos(a) * c;
      return [beam([s * 0.1, by, bz], [s * 0.11, py, pz], 0.02, 0.012, DARK), box(0.09, 0.022, 0.06, DARK, s * BIKE.pedalX, py, pz)];
    }),
  ]).translate(0, -by, -bz);
}

/**
 * The shared bike's kickstand, on its left behind the bottom bracket (ISSUES V20): its pivot, and
 * from there to its foot standing on the road (`down`) or swung back and up along the chain stay
 * as it's ridden (`up`); `swing` turns the one into the other. A Vehicle's `stand`: 0 down .. 1 up.
 */
export const STAND = (() => {
  const pivot = new THREE.Vector3(0.06, BIKE.bb[0], -0.16);
  const down = new THREE.Vector3(0.14, 0.02, -0.3).sub(pivot);
  const up = new THREE.Vector3(0.03, 0.05, -1).normalize().multiplyScalar(down.length());
  return { pivot, down, up, swing: new THREE.Quaternion().setFromUnitVectors(down.clone().normalize(), up.clone().normalize()) };
})();

/**
 * How far a shared bike leans over onto its kickstand standing on it (rad, about where the tyres
 * meet the road; negative: over to its left, where the stand is): the stand's foot just on the road.
 */
export const STAND_LEAN = -0.1;

let standGeometry: THREE.BufferGeometry | null = null;

/** The kickstand on its own, down, from its pivot (turned up about it by STAND.swing). */
export function bikeStandGeometry(): THREE.BufferGeometry {
  return standGeometry ??= beam([0, 0, 0], STAND.down.toArray(), 0.02, 0.02, '#9b9ea2');
}

/** The kickstand where `stand` puts it (0 down .. 1 up), into `out` (an object about the bike's own origin). */
export function placeStand(out: THREE.Object3D, stand: number): void {
  out.position.copy(STAND.pivot);
  out.quaternion.identity().slerp(STAND.swing, THREE.MathUtils.clamp(stand, 0, 1));
}

/**
 * 共享单车 (docs/art-style.html): 24-inch solid tyres on painted three-spoke rims, a low
 * step-through frame, an enclosed chain case, a black wire basket, a lock box on the rear
 * mudguard with a code plate, no brand anywhere. `cranks`: include the cranks (parked and AI
 * bikes); the player's own bike turns them as a separate part.
 */
function bikeGeometry(cranks: boolean, wheels: boolean, stand: 'down' | 'up' | 'none' = cranks ? 'down' : 'up'): THREE.BufferGeometry {
  const steel = '#9b9ea2', R = BIKE.wheel;
  const [by, bz] = BIKE.bb;
  const parts: THREE.BufferGeometry[] = [];
  if (wheels) parts.push(...placedWheels(VehicleType.Bike));
  // Frame: the low curved down tube, seat tube, stays, head tube and fork.
  const tube = (pts: number[][], w = 0.045) => { for (let i = 0; i + 1 < pts.length; i++) parts.push(beam(pts[i], pts[i + 1], w, w, BODY)); };
  tube([[0, 0.81, 0.38], [0, 0.71, 0.4], [0, 0.5, 0.27], [0, 0.34, 0.1], [0, by, bz]], 0.05);
  tube([[0, by, bz], [0, 0.76, -0.22]]);
  for (const s of [-1, 1]) {
    parts.push(beam([s * 0.035, by, bz], [s * 0.05, R, BIKE.rear], 0.026, 0.026, BODY));
    parts.push(beam([s * 0.025, 0.71, -0.2], [s * 0.05, R + 0.01, BIKE.rear + 0.02], 0.024, 0.024, BODY));
    parts.push(beam([s * 0.03, 0.66, 0.44], [s * 0.05, R, BIKE.front], 0.028, 0.028, BODY));
  }
  // Stem, handlebar sweeping back to the grips, the code plate on the bar.
  parts.push(beam([0, 0.8, 0.38], [0, 0.98, 0.34], 0.03, 0.03, DARK));
  const [gy, gz] = BIKE.grip;
  parts.push(beam([-BIKE.gripX - 0.03, gy, gz], [-0.12, gy, 0.32], 0.024, 0.024, DARK), beam([-0.12, gy, 0.32], [0.12, gy, 0.32], 0.024, 0.024, DARK), beam([0.12, gy, 0.32], [BIKE.gripX + 0.03, gy, gz], 0.024, 0.024, DARK));
  for (const s of [-1, 1]) parts.push(box(0.11, 0.036, 0.036, RUBBER, s * (BIKE.gripX - 0.01), gy, gz));
  parts.push(box(0.085, 0.085, 0.012, DARK, 0, 1.05, 0.33), box(0.06, 0.06, 0.004, '#efeee8', 0, 1.05, 0.338));
  // Seat post and saddle.
  const [sy, sz] = BIKE.saddle;
  parts.push(beam([0, 0.74, -0.215], [0, sy - 0.02, sz + 0.01], 0.028, 0.028, steel));
  parts.push(profile([[sz - 0.13, sy - 0.03], [sz + 0.12, sy - 0.02], [sz + 0.15, sy + 0.01], [sz + 0.08, sy + 0.035], [sz - 0.12, sy + 0.035], [sz - 0.15, sy]], 0.15, DARK, 0, 0.02));
  // Chain case and chainring cover on the right (its -x), the kickstand on the left: down parked,
  // swung up ridden, or a part of its own that swings (STAND).
  parts.push(box(0.025, 0.1, 0.48, BODY, -0.075, 0.285, -0.285));
  parts.push(part(new THREE.CylinderGeometry(0.105, 0.105, 0.035, 14).rotateZ(Math.PI / 2), BODY, -0.078, by, bz));
  if (stand !== 'none') parts.push(beam(STAND.pivot.toArray(), STAND.pivot.clone().add(stand === 'down' ? STAND.down : STAND.up).toArray(), 0.02, 0.02, steel));
  // Mudguards over both wheels, the lock box on the rear one with its code plate.
  const guard = (z: number, a0: number, len: number) => part(new THREE.TorusGeometry(R + 0.025, 0.03, 3, 10, len).rotateY(Math.PI / 2).rotateX(-a0).scale(1.6, 1, 1), BODY, 0, R, z);
  parts.push(guard(BIKE.rear, 0.35, 2.3), guard(BIKE.front, -1.2, 1.5));
  parts.push(box(0.11, 0.09, 0.16, BODY, 0, 0.66, -0.56), box(0.075, 0.075, 0.004, '#efeee8', 0, 0.665, -0.642));
  parts.push(box(0.1, 0.02, 0.01, TAIL, 0, 0.61, -0.64));
  // The wire basket on the front.
  const bw = 0.38, bh = 0.23, bd = 0.28, bx = 0, byc = 0.92, bzc = 0.6;
  for (const y of [byc - bh / 2, byc + bh / 2]) {
    parts.push(beam([-bw / 2, y, bzc - bd / 2], [bw / 2, y, bzc - bd / 2], 0.01, 0.01, DARK), beam([-bw / 2, y, bzc + bd / 2], [bw / 2, y, bzc + bd / 2], 0.01, 0.01, DARK));
    parts.push(beam([-bw / 2, y, bzc - bd / 2], [-bw / 2, y, bzc + bd / 2], 0.01, 0.01, DARK), beam([bw / 2, y, bzc - bd / 2], [bw / 2, y, bzc + bd / 2], 0.01, 0.01, DARK));
  }
  for (let k = 0; k <= 6; k++) {
    const x = -bw / 2 + (bw * k) / 6;
    parts.push(beam([x, byc - bh / 2, bzc + bd / 2], [x, byc + bh / 2, bzc + bd / 2], 0.008, 0.008, DARK), beam([x, byc - bh / 2, bzc - bd / 2], [x, byc + bh / 2, bzc - bd / 2], 0.008, 0.008, DARK));
  }
  for (let k = 1; k < 4; k++) {
    const z = bzc - bd / 2 + (bd * k) / 4;
    for (const s of [-1, 1]) parts.push(beam([s * bw / 2, byc - bh / 2, z], [s * bw / 2, byc + bh / 2, z], 0.008, 0.008, DARK));
  }
  parts.push(box(bw, 0.01, bd, DARK, bx, byc - bh / 2, bzc));
  parts.push(beam([0, byc - bh / 2, bzc], [0, 0.55, 0.52], 0.012, 0.012, DARK));
  // (A copy: translating the shared one would move the cranks that turn about the bottom bracket, ISSUES V8.)
  if (cranks) parts.push(bikeCranksGeometry().clone().translate(0, by, bz));
  return merge(parts);
}

function bikeCoarse(): THREE.BufferGeometry {
  return merge([
    part(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 8).rotateZ(Math.PI / 2), RUBBER, 0, 0.3, BIKE.front),
    part(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 8).rotateZ(Math.PI / 2), RUBBER, 0, 0.3, BIKE.rear),
    beam([0, 0.75, 0.4], [0, 0.3, -0.05], 0.06, 0.06, BODY),
    beam([0, 0.3, -0.05], [0, 0.9, -0.25], 0.05, 0.05, BODY),
    box(0.3, 0.2, 0.26, DARK, 0, 0.92, 0.6),
    box(0.56, 0.04, 0.04, DARK, 0, 1.0, 0.3),
  ]);
}

let boxGeometry: THREE.BufferGeometry | null = null;

/**
 * The insulated delivery box (外卖箱) strapped to a rider's rear rack, in the
 * scooter's own frame (see ebikeGeometry): the painted shell takes the
 * platform's colour; dark lid seam, reflective strips and the bungee cords.
 */
export function deliveryBoxGeometry(): THREE.BufferGeometry {
  // (The finer one, ISSUES V48: a soft insulated bag as the riders carry, its edges rounded and piped in black, the
  // lid a flap over the top with its zip, reflective strips, a webbing handle, the straps down to the rack.)
  if (VFINE) boxGeometry ??= merge([
    roundedBox(0.46, 0.34, 0.44, 0.03, BODY, 0, 1.09, -0.8),
    roundedBox(0.475, 0.085, 0.455, 0.028, BODY, 0, 1.283, -0.8),
    box(0.452, 0.012, 0.432, '#1c1d20', 0, 1.243, -0.8),
    box(0.44, 0.02, 0.42, '#232427', 0, 0.922, -0.8),
    // The piping down the four corners and the lid's flap hanging over the back.
    ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([sx, sz]) => part(new THREE.CylinderGeometry(0.009, 0.009, 0.3, 6), '#1c1d20', sx * 0.218, 1.09, -0.8 + sz * 0.208)),
    roundedBox(0.3, 0.1, 0.012, 0.005, BODY, 0, 1.21, -1.026),
    box(0.06, 0.03, 0.008, '#1c1d20', 0, 1.165, -1.031),
    // Reflective strips round the foot, a paler panel on the back.
    box(0.36, 0.045, 0.006, '#e6e8e3', 0, 0.99, -1.022),
    roundedBox(0.26, 0.11, 0.006, 0.002, '#f1f2ee', 0, 1.085, -1.022),
    ...mirrored((s) => [
      box(0.006, 0.045, 0.32, '#e6e8e3', s * 0.232, 0.99, -0.8),
      // A side pocket, the straps down to the rack.
      roundedBox(0.012, 0.16, 0.24, 0.005, BODY, s * 0.236, 1.11, -0.8),
      beam([s * 0.12, 0.9, -0.59], [s * 0.12, 1.3, -0.575], 0.022, 0.006, DARK),
      beam([s * 0.12, 0.9, -1.012], [s * 0.12, 1.3, -1.027], 0.022, 0.006, DARK),
    ]),
    // The handle on the lid.
    beam([-0.07, 1.328, -0.8], [0.07, 1.328, -0.8], 0.022, 0.008, DARK),
    ...mirrored((s) => beam([s * 0.07, 1.322, -0.8], [s * 0.085, 1.326, -0.8], 0.022, 0.014, DARK)),
  ]);
  boxGeometry ??= merge([
    box(0.46, 0.4, 0.44, BODY, 0, 1.12, -0.8),
    box(0.47, 0.03, 0.45, '#2b2d30', 0, 1.27, -0.8),
    box(0.32, 0.05, 0.006, '#f1f2ee', 0, 1.02, -1.024),
    ...mirrored((s) => [
      box(0.006, 0.05, 0.3, '#f1f2ee', s * 0.233, 1.02, -0.8),
      beam([s * 0.12, 0.9, -0.6], [s * 0.12, 1.33, -0.62], 0.012, 0.012, DARK),
    ]),
  ]);
  return boxGeometry;
}

const cache: (Record<VehicleType, THREE.BufferGeometry> | undefined)[] = [];
let coarse: Record<VehicleType, THREE.BufferGeometry> | null = null;
const parkedCars = new Map<number, THREE.BufferGeometry>();

/** A parked car of `model` (blue or `green` plates) up close: the windows open onto the cabin (Fleet puts the glass in), the wheels on. */
export function parkedCarGeometry(model: number, green: boolean): THREE.BufferGeometry {
  const key = model * 2 + (green ? 1 : 0);
  let g = parkedCars.get(key);
  if (!g) {
    const car = carGeometry(model);
    const wheels = wheelSpots(VehicleType.Car, model).map((w) => rimGeometry(rimOf(model)).clone().scale(w.k ?? 1, w.k ?? 1, w.k ?? 1).translate(w.x, w.y, w.z));
    g = indexed(merge([withPlates(car.body, green), ...wheels]));
    parkedCars.set(key, g);
  }
  return g;
}
/** Lets go of the parked cars' geometries once the parked batch has its own copies (they're built again if asked for). */
export function releaseParkedGeometry(): void {
  parkedCars.clear();
}

/**
 * Another geometry over the same attributes (no copy, here or on the GPU), for a mesh that adds
 * its own per-instance attributes to it (traffic's, the parked windows).
 */
export function shareGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) out.setAttribute(name, a);
  if (g.index) out.setIndex(g.index);
  out.boundingBox = g.boundingBox;
  out.boundingSphere = g.boundingSphere;
  return out;
}

const riddenBike: (THREE.BufferGeometry | undefined)[] = [];

// ---------- wheels ----------

/** Where a wheel's axle is on a vehicle (nose along +z, m), its radius, and whether it steers. */
export interface WheelSpot {
  x: number;
  y: number;
  z: number;
  r: number;
  steer: boolean;
  /** How much bigger than wheelGeometry's this wheel is (the cars' wheels differ by model). */
  k?: number;
}

const spot = (x: number, y: number, z: number, steer: boolean): WheelSpot => ({ x, y, z, r: y, steer });

/** The radius of wheelGeometry(Car); each model's wheels are this scaled. */
const CAR_WHEEL = 0.33;

/** A car model's wheels, front ones first (a three-wheeler's one in front). */
function carSpots(model: number): WheelSpot[] {
  const l = carLayout(model);
  return l.spots.map(([x, z]) => ({ x, y: l.wr, z, r: l.wr, steer: z === l.axles[0], k: l.wr / CAR_WHEEL }));
}

const spotCache: WheelSpot[][] = [];

/** The wheels of a vehicle of `type` (and, for a car, `model`). */
export function wheelSpots(type: VehicleType, model = 0): WheelSpot[] {
  return type === VehicleType.Car ? (spotCache[model] ??= carSpots(model)) : WHEELS[type];
}

/** Each kind of vehicle's wheels, front ones first. */
export const WHEELS: Record<VehicleType, WheelSpot[]> = {
  [VehicleType.Car]: carSpots(0),
  [VehicleType.Ebike]: [spot(0, 0.23, 0.6, true), spot(0, 0.23, -0.6, false)],
  [VehicleType.Bus]: BUS.axles.flatMap((z, i) => [spot(BUS.track, BUS.wheel, z, i === 0), spot(-BUS.track, BUS.wheel, z, i === 0)]),
  [VehicleType.Bike]: [spot(0, BIKE.wheel, BIKE.front, true), spot(0, BIKE.wheel, BIKE.rear, false)],
};

/**
 * Spokes from the hub out to radius `out`, each one block through the wheel (the axle along x) so it
 * shows on both faces, `t` across the wheel and `w` wide. Spokes or holes on every wheel, so it can
 * be seen turning; kept to a couple of hundred triangles a wheel, as every parked car has four.
 */
function spokes(n: number, out: number, t: number, w: number, color: string, from = 0, turn = 0): THREE.BufferGeometry[] {
  return Array.from({ length: n }, (_, k) => {
    const a = (k / n) * Math.PI * 2 + turn;
    return beam([0, Math.sin(a) * from, Math.cos(a) * from], [0, Math.sin(a) * out, Math.cos(a) * out], t, w, color);
  });
}

function buildWheel(type: VehicleType): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // A disc through the wheel, `t` across: its two ends are the faces on either side.
  const disc = (r: number, t: number, color: string, segments: number) =>
    part(new THREE.CylinderGeometry(r, r, t, segments).rotateZ(Math.PI / 2), color);
  switch (type) {
    case VehicleType.Ebike: {
      // Cast alloy rims with five spokes.
      const R = 0.23, W = 0.095;
      if (VFINE) {
        // (ISSUES V48: a round tyre with shoulders, the rim's lip, a dark well behind the spokes.)
        parts.push(tyre(R, W, R * 0.7, 20), disc(R * 0.72, W * 0.82, RIM, 16), disc(R * 0.62, W * 0.86, DARK, 14));
        parts.push(...spokes(5, R * 0.66, W * 0.9, 0.03, RIM, 0));
        parts.push(disc(0.045, W + 0.02, TRIM, 10));
        break;
      }
      parts.push(disc(R, W, RUBBER, 12), disc(R * 0.7, W + 0.008, DARK, 10));
      parts.push(...spokes(5, R * 0.68, W + 0.02, 0.03, RIM, 0));
      parts.push(disc(0.04, W + 0.03, TRIM, 8));
      break;
    }
    case VehicleType.Bike: {
      // Solid tyres on painted three-spoke rims.
      const R = BIKE.wheel;
      parts.push(part(new THREE.TorusGeometry(R - 0.03, 0.032, 6, 18).rotateY(Math.PI / 2), RUBBER));
      parts.push(part(new THREE.TorusGeometry(R - 0.06, 0.013, 4, 18).rotateY(Math.PI / 2), BODY));
      parts.push(...spokes(3, R - 0.06, 0.012, 0.035, BODY, 0, 0.4));
      parts.push(disc(0.035, 0.11, '#9b9ea2', 8));
      break;
    }
  }
  const g = merge(parts);
  // Low on the vehicle, for the road dirt (vehicleMaterial): not the wheel's own height.
  (g.getAttribute('aHy').array as Float32Array).fill(0.12);
  return g;
}

const wheelCache = new Map<VehicleType, THREE.BufferGeometry>();

/** One of a vehicle's wheels, the axle along x through the origin (placed and turned at WHEELS); a car's in its default rim. */
export function wheelGeometry(type: VehicleType): THREE.BufferGeometry {
  if (type === VehicleType.Car) return rimGeometry('five');
  if (type === VehicleType.Bus) return busWheel();
  let g = wheelCache.get(type);
  if (!g) wheelCache.set(type, (g = buildWheel(type)));
  return g;
}

/** How much of a car wheel's radius each rim takes (the rest is tyre): the old steel ones small, the big modern ones most. */
const RIM_SIZE: Record<Rim, number> = { five: 0.68, twin: 0.7, multi: 0.72, aero: 0.74, steel: 0.6, lux: 0.78, sport: 0.8, spoke: 0.86 };

const rimCache = new Map<Rim, THREE.BufferGeometry>();

/**
 * A car's wheel (ISSUES V21), CAR_WHEEL in radius (each model's scaled to its own), the axle along x:
 * a tyre with rounded shoulders and bulging sidewalls round a rim of the given style, the same on
 * both faces: five spokes, five pairs, ten thin ones, a flat aero disc with slots (the electric
 * cars), a steel wheel under a plastic cap (the plain and old ones), a grand car's many chrome spokes,
 * a sports car's dark Y spokes. Behind the spokes the brake disc. Some 350–500 triangles.
 */
export function rimGeometry(style: Rim): THREE.BufferGeometry {
  let g = rimCache.get(style);
  if (g) return g;
  const R = CAR_WHEEL, W = style === 'spoke' ? 0.07 : 0.22, Rr = R * RIM_SIZE[style], parts: THREE.BufferGeometry[] = [];
  // The tyre: a profile turned round the axle (LatheGeometry turns about y; then y → x).
  const half = W / 2;
  const prof = [[Rr * 0.98, -half * 0.86], [Rr + (R - Rr) * 0.5, -half * 1.0], [R, -half * 0.7], [R, half * 0.7], [Rr + (R - Rr) * 0.5, half * 1.0], [Rr * 0.98, half * 0.86]].map(([r, y]) => new THREE.Vector2(r, y));
  // (The finer wheels, ISSUES V48: round to the eye up close, 24 steps round the tyre and the rim's lip where there were
  // 16, the tyre's shoulders rounded; fewer on the rims with the most spokes, to stay inside a wheel's budget, car-budget.)
  const round = !VFINE || style === 'sport' ? 16 : style === 'lux' || style === 'spoke' || style === 'steel' ? 20 : 24, inner = VFINE ? 16 : 12;
  parts.push(VFINE ? tyre(R, W, Rr * 0.98, round) : part(new THREE.LatheGeometry(prof, 16).rotateZ(-Math.PI / 2), RUBBER));
  const rimColor = style === 'sport' ? '#3a3d42' : style === 'steel' ? '#b9bdc2' : RIM;
  const rimKind = style === 'lux' ? KIND.chrome : style === 'steel' ? KIND.trim : KIND.rim;
  // The rim's lip at each face, the dark barrel and the brake disc inside.
  for (const s of [-1, 1]) {
    const lip = new THREE.LatheGeometry([new THREE.Vector2(Rr * 1.0, s * half * 0.84), new THREE.Vector2(Rr * 0.9, s * half * 0.78)], round).rotateZ(-Math.PI / 2);
    parts.push(part(lip, style === 'lux' ? CHROME : rimColor, 0, 0, 0, rimKind));
  }
  if (style !== 'spoke') {
    parts.push(part(new THREE.CylinderGeometry(Rr * 0.92, Rr * 0.92, W * 0.6, inner, 1, true).rotateZ(Math.PI / 2), VFINE ? '#0d0e0f' : '#1a1b1d'));
    // (The brake disc behind the spokes: smaller and darker on the finer wheels, where it read as a big grey drum.)
    parts.push(part(new THREE.CylinderGeometry(Rr * (VFINE ? 0.58 : 0.8), Rr * (VFINE ? 0.58 : 0.8), 0.03, inner).rotateZ(Math.PI / 2), VFINE ? '#1f2124' : '#55585c', 0, 0, 0, KIND.trim));
  }
  /** A spoke: a tapered blade from the hub (r0, w0 wide) to the rim (r1, w1), `t` thick, at angle a, on both faces. */
  const spoke = (r0: number, r1: number, w0: number, w1: number, a: number, t = 0.03, color = rimColor, kind = rimKind) => {
    const shape = new THREE.Shape([new THREE.Vector2(r0, -w0 / 2), new THREE.Vector2(r1, -w1 / 2), new THREE.Vector2(r1, w1 / 2), new THREE.Vector2(r0, w0 / 2)]);
    for (const s of [-1, 1]) {
      const b = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false }).rotateY(Math.PI / 2).translate(s > 0 ? half * 0.72 - t : -half * 0.72, 0, 0);
      // Shape x (radial) went to -z: turn it round to angle a about the axle.
      b.rotateX(a);
      parts.push(part(b, color, 0, 0, 0, kind));
    }
  };
  const hub = (r: number, color = rimColor, kind = rimKind) => parts.push(part(new THREE.CylinderGeometry(r, r, half * 1.5, 8).rotateZ(Math.PI / 2), color, 0, 0, 0, kind), part(new THREE.CylinderGeometry(r * 0.45, r * 0.45, half * 1.56, 6).rotateZ(Math.PI / 2), '#2a2c30', 0, 0, 0, KIND.trim));
  const ring = (n: number) => Array.from({ length: n }, (_, k) => (k / n) * Math.PI * 2);
  switch (style) {
    case 'five': ring(5).forEach((a) => spoke(Rr * 0.18, Rr * 0.94, 0.07, 0.045, a)); hub(Rr * 0.22); break;
    case 'twin': ring(5).forEach((a) => { spoke(Rr * 0.2, Rr * 0.94, 0.04, 0.022, a - 0.09); spoke(Rr * 0.2, Rr * 0.94, 0.04, 0.022, a + 0.09); }); hub(Rr * 0.22); break;
    case 'multi': ring(10).forEach((a) => spoke(Rr * 0.2, Rr * 0.94, 0.035, 0.022, a)); hub(Rr * 0.22); break;
    case 'lux': ring(12).forEach((a) => spoke(Rr * 0.2, Rr * 0.95, 0.03, 0.016, a, 0.025)); hub(Rr * 0.2, CHROME, KIND.chrome); break;
    case 'sport': ring(6).forEach((a) => { spoke(Rr * 0.2, Rr * 0.62, 0.05, 0.04, a); spoke(Rr * 0.6, Rr * 0.95, 0.03, 0.022, a - 0.12); spoke(Rr * 0.6, Rr * 0.95, 0.03, 0.022, a + 0.12); }); hub(Rr * 0.2); break;
    case 'aero': {
      // A flat disc over the face, slots round it, a dark centre.
      for (const s of [-1, 1]) {
        parts.push(part(new THREE.CylinderGeometry(Rr * 0.9, Rr * 0.9, 0.012, VFINE ? 20 : 14).rotateZ(Math.PI / 2), '#9aa0a6', s * half * 0.7, 0, 0, KIND.rim));
        for (const a of ring(5)) parts.push(part(new THREE.BoxGeometry(0.016, 0.03, Rr * 0.32).rotateX(a).translate(0, Math.sin(a + Math.PI / 2) * Rr * 0.62, Math.cos(a + Math.PI / 2) * Rr * 0.62), '#1d1f22', s * half * 0.71, 0, 0, KIND.trim));
      }
      hub(Rr * 0.2, '#2e3134', KIND.trim);
      break;
    }
    case 'spoke': {
      // A bicycle's: thin wire spokes from the hub to the rim (a pedicab's).
      for (let k = 0; k < 18; k++) {
        const a = (k / 18) * Math.PI * 2, x = (k % 2 ? 1 : -1) * 0.04;
        parts.push(beam([x, 0, 0], [0, Math.sin(a) * Rr * 0.92, Math.cos(a) * Rr * 0.92], 0.006, 0.006, '#b9bdc2', KIND.rim));
      }
      parts.push(part(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 8).rotateZ(Math.PI / 2), '#9b9ea2'));
      break;
    }
    case 'steel': {
      // A steel wheel under a silver plastic cap with ridges and vents.
      for (const s of [-1, 1]) {
        parts.push(part(new THREE.CylinderGeometry(Rr * 0.88, Rr * 0.88, 0.014, VFINE ? 16 : 14).rotateZ(Math.PI / 2), '#c3c7cb', s * half * 0.72, 0, 0, KIND.trim));
        for (const a of ring(8)) parts.push(part(new THREE.BoxGeometry(0.02, 0.022, Rr * 0.5).rotateX(a).translate(0, Math.sin(a + Math.PI / 2) * Rr * 0.5, Math.cos(a + Math.PI / 2) * Rr * 0.5), '#8f9499', s * half * 0.74, 0, 0, KIND.trim));
      }
      hub(Rr * 0.18, '#d0d3d6', KIND.trim);
      break;
    }
  }
  g = merge(parts);
  // Low on the vehicle, for the road dirt (vehicleMaterial): not the wheel's own height.
  (g.getAttribute('aHy').array as Float32Array).fill(0.12);
  g = indexed(g);
  rimCache.set(style, g);
  return g;
}

const fineRims = new Map<Rim, THREE.BufferGeometry>();

/**
 * The fine tier's wheel (ISSUES V49: the one or two cars nearest the player), the same size and rim as rimGeometry's:
 * a tyre with its bead, a bulging sidewall with a raised band, round shoulders and four grooves round the tread; the
 * rim's lip and barrel turned from a section; spokes with thickness, narrower on their faces, dished in to the hub; a
 * centre cap and wheel nuts. The same on both faces. The brake behind it is a part of its own that doesn't turn
 * (brakeGeometry). Up to 4000 triangles (car-budget-fine).
 */
export function rimGeometryFine(style: Rim): THREE.BufferGeometry {
  let g = fineRims.get(style);
  if (g) return g;
  const R = CAR_WHEEL, W = style === 'spoke' ? 0.07 : 0.22, Rr = R * RIM_SIZE[style], h = W / 2, wall = R - Rr, parts: THREE.BufferGeometry[] = [];
  const busy = style === 'sport' || style === 'lux' || style === 'multi' || style === 'twin';
  const round = style === 'sport' ? 26 : busy ? 28 : 32;
  {
    // The tyre's section, from one bead over the tread to the other (r, x).
    const side: [number, number][] = [[Rr * 0.985, 0.8], [Rr + wall * 0.1, 0.94], [Rr + wall * 0.3, 1.0], [Rr + wall * 0.42, 1.0], [Rr + wall * 0.45, 1.02], [Rr + wall * 0.56, 1.02], [Rr + wall * 0.59, 1.0], [R - wall * 0.24, 0.95], [R - wall * 0.08, 0.84], [R - 0.003, 0.72]];
    const tread: [number, number][] = [];
    const gw = 0.0065, gd = 0.007;
    for (const x of [-0.42 * h, -0.14 * h, 0.14 * h, 0.42 * h]) tread.push([R, x - gw], [R - gd, x - gw * 0.55], [R - gd, x + gw * 0.55], [R, x + gw]);
    const section = [...side.map(([r, k]) => [r, -k * h] as [number, number]), [R, -0.62 * h] as [number, number], ...tread, [R, 0.62 * h] as [number, number], ...side.map(([r, k]) => [r, k * h] as [number, number]).reverse()];
    parts.push(part(toCreasedNormals(new THREE.LatheGeometry(section.map(([r, x]) => new THREE.Vector2(r, x)), round).rotateZ(-Math.PI / 2), 0.7), RUBBER));
  }
  const rimColor = style === 'sport' ? '#3a3d42' : style === 'steel' ? '#b9bdc2' : RIM;
  const rimKind = style === 'lux' ? KIND.chrome : style === 'steel' ? KIND.trim : KIND.rim;
  {
    // The rim: its lip at each face, the bevel inside it, the barrel between (seen from outside, through the spokes).
    const sec: [number, number][] = [[0.995, 0.9], [0.955, 0.9], [0.93, 0.84], [0.915, 0.6], [0.905, 0], [0.915, -0.6], [0.93, -0.84], [0.955, -0.9], [0.995, -0.9]];
    const lathe = new THREE.LatheGeometry(sec.map(([r, x]) => new THREE.Vector2(Rr * r, h * x)), round).rotateZ(-Math.PI / 2);
    parts.push(part(toCreasedNormals(lathe, 0.6), style === 'lux' ? CHROME : rimColor, 0, 0, 0, rimKind));
    // A dark web across the middle: nothing shows through from the far face.
    for (const s of [-1, 1]) parts.push(part(new THREE.CircleGeometry(Rr * 0.91, 20).rotateY((s * Math.PI) / 2), '#0a0a0b', s * 0.002, 0, 0));
  }
  /**
   * A spoke on both faces at angle a: from the hub (r0, w0 wide) out to the rim (r1, w1), `t` thick, its face narrower
   * than its back, dished: `dish` further in at the hub than at the rim.
   */
  const spoke = (r0: number, r1: number, w0: number, w1: number, a: number, t = 0.03, dish = 0.03, color = rimColor, kind = rimKind) => {
    let b: THREE.BufferGeometry = new THREE.BoxGeometry(1, 1, 1, 1, busy ? 3 : 5, 1).toNonIndexed();
    const p = b.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const f = p.getY(i) + 0.5, face = p.getX(i) > 0, w = (w0 + (w1 - w0) * f) * (face ? 0.62 : 1);
      const xf = h * 0.86 - dish * (1 - THREE.MathUtils.smoothstep(f, 0, 0.85));
      p.setXYZ(i, face ? xf : xf - t, r0 + (r1 - r0) * f, p.getZ(i) * w);
    }
    b.deleteAttribute('normal');
    b.deleteAttribute('uv');
    b = toCreasedNormals(b, 0.6);
    for (const s of [1, -1]) parts.push(part((s > 0 ? b.clone() : b.clone().rotateY(Math.PI)).rotateX(a), color, 0, 0, 0, kind));
  };
  /** The hub on both faces: a flange with five nuts, a domed cap. */
  const hub = (r: number, x: number, color = rimColor, kind = rimKind) => {
    for (const s of [1, -1]) {
      parts.push(part(new THREE.CylinderGeometry(r, r * 1.15, 0.02, 14).rotateZ((-s * Math.PI) / 2), color, s * (x - 0.01), 0, 0, kind));
      parts.push(part(new THREE.SphereGeometry(r * 0.5, 10, 3, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.45, 1).rotateZ((-s * Math.PI) / 2), '#2a2c30', s * x, 0, 0, KIND.chrome));
      for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2 + 0.31; parts.push(part(new THREE.CylinderGeometry(0.011, 0.011, 0.014, 6).rotateZ(Math.PI / 2), '#8f9499', s * (x + 0.004), Math.sin(a) * r * 0.76, Math.cos(a) * r * 0.76, KIND.chrome)); }
    }
  };
  const ring = (n: number) => Array.from({ length: n }, (_, k) => (k / n) * Math.PI * 2);
  switch (style) {
    case 'five': ring(5).forEach((a) => spoke(Rr * 0.16, Rr * 0.93, 0.085, 0.05, a, 0.034, 0.032)); hub(Rr * 0.25, h * 0.86 - 0.03); break;
    case 'twin': ring(5).forEach((a) => { spoke(Rr * 0.18, Rr * 0.93, 0.04, 0.024, a - 0.1, 0.03, 0.03); spoke(Rr * 0.18, Rr * 0.93, 0.04, 0.024, a + 0.1, 0.03, 0.03); }); hub(Rr * 0.24, h * 0.86 - 0.028); break;
    case 'multi': ring(10).forEach((a) => spoke(Rr * 0.18, Rr * 0.93, 0.038, 0.024, a, 0.028, 0.026)); hub(Rr * 0.24, h * 0.86 - 0.024); break;
    case 'lux': ring(12).forEach((a) => spoke(Rr * 0.18, Rr * 0.94, 0.032, 0.018, a, 0.024, 0.02, RIM, KIND.chrome)); hub(Rr * 0.22, h * 0.86 - 0.018, CHROME, KIND.chrome); break;
    case 'sport': ring(6).forEach((a) => { spoke(Rr * 0.18, Rr * 0.62, 0.055, 0.045, a, 0.03, 0.04); spoke(Rr * 0.58, Rr * 0.94, 0.032, 0.024, a - 0.12, 0.028, 0.006); spoke(Rr * 0.58, Rr * 0.94, 0.032, 0.024, a + 0.12, 0.028, 0.006); }); hub(Rr * 0.22, h * 0.86 - 0.038); break;
    case 'aero': {
      // A dished disc over the face, slots round it, a dark centre.
      for (const s of [-1, 1]) {
        const disc = new THREE.LatheGeometry([[0.05, 0.64], [0.5, 0.7], [0.82, 0.8], [0.93, 0.84]].map(([r, x]) => new THREE.Vector2(Rr * r, h * x)).reverse(), 30).rotateZ(-Math.PI / 2);
        parts.push(part(s > 0 ? disc : disc.rotateY(Math.PI), '#9aa0a6', 0, 0, 0, KIND.rim));
        for (const a of ring(5)) parts.push(part(new THREE.BoxGeometry(0.014, 0.034, Rr * 0.3).rotateX(a).translate(0, Math.sin(a + Math.PI / 2) * Rr * 0.64, Math.cos(a + Math.PI / 2) * Rr * 0.64), '#101113', s * h * 0.76, 0, 0, KIND.trim));
      }
      hub(Rr * 0.2, h * 0.66, '#2e3134', KIND.trim);
      break;
    }
    case 'spoke': {
      for (let k = 0; k < 18; k++) {
        const a = (k / 18) * Math.PI * 2, x = (k % 2 ? 1 : -1) * 0.04;
        parts.push(beam([x, 0, 0], [0, Math.sin(a) * Rr * 0.92, Math.cos(a) * Rr * 0.92], 0.006, 0.006, '#b9bdc2', KIND.rim));
      }
      parts.push(part(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 8).rotateZ(Math.PI / 2), '#9b9ea2'));
      break;
    }
    case 'steel': {
      // A steel wheel under a silver plastic cap, dished, with ridges and vents.
      for (const s of [-1, 1]) {
        const cap = new THREE.LatheGeometry([[0.05, 0.7], [0.4, 0.74], [0.8, 0.82], [0.93, 0.8]].map(([r, x]) => new THREE.Vector2(Rr * r, h * x)).reverse(), 30).rotateZ(-Math.PI / 2);
        parts.push(part(s > 0 ? cap : cap.rotateY(Math.PI), '#c3c7cb', 0, 0, 0, KIND.trim));
        for (const a of ring(8)) parts.push(part(new THREE.BoxGeometry(0.014, 0.024, Rr * 0.34).rotateX(a).translate(0, Math.sin(a + Math.PI / 2) * Rr * 0.6, Math.cos(a + Math.PI / 2) * Rr * 0.6), '#1b1c1f', s * h * 0.795, 0, 0, KIND.trim));
      }
      hub(Rr * 0.18, h * 0.72, '#d0d3d6', KIND.trim);
      break;
    }
  }
  g = merge(parts);
  (g.getAttribute('aHy').array as Float32Array).fill(0.12);
  g = indexed(g);
  fineRims.set(style, g);
  return g;
}

const brakes = new Map<Rim, THREE.BufferGeometry>();

/**
 * The brake behind a fine wheel (ISSUES V49): the disc on its hat and the caliper over it, the axle along x, made for
 * a wheel of CAR_WHEEL with this rim (scaled with it). It steers with the wheel but doesn't turn with it; the same
 * from both sides. None behind a pedicab's wire wheel.
 */
export function brakeGeometry(style: Rim): THREE.BufferGeometry | null {
  if (style === 'spoke') return null;
  let g = brakes.get(style);
  if (g) return g;
  const rd = CAR_WHEEL * RIM_SIZE[style] * 0.74;
  const disc = (r: number, t: number, n: number, color: string, kind?: number) => part(new THREE.CylinderGeometry(r, r, t, n).rotateZ(Math.PI / 2), color, 0, 0, 0, kind);
  // The caliper: a piece of a ring over the disc's upper rear, wider than the disc.
  const shape = new THREE.Shape();
  const a0 = 0.35, a1 = 1.25, r0 = rd * 0.62, r1 = rd * 1.06;
  shape.absarc(0, 0, r1, a0, a1, false);
  shape.absarc(0, 0, r0, a1, a0, true);
  const cal = new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1, curveSegments: 6 }).translate(0, 0, -0.035);
  // Shape x -> -z (towards the tail), shape y -> y, the extrusion along x.
  cal.rotateY(Math.PI / 2);
  const hot = style === 'sport' || style === 'lux';
  g = merge([
    disc(rd, 0.024, 28, '#a9acb0', KIND.rim), disc(rd * 0.5, 0.06, 16, '#3c3e42'), disc(rd * 0.985, 0.026, 28, '#7d8084'),
    part(cal, hot ? '#b3231d' : '#55585c', 0, 0, 0, hot ? KIND.chrome : KIND.trim),
  ]);
  (g.getAttribute('aHy').array as Float32Array).fill(0.12);
  g = indexed(g);
  brakes.set(style, g);
  return g;
}

/** A vehicle's wheels in place, for the parts of the whole vehicle in one geometry. */
function placedWheels(type: VehicleType): THREE.BufferGeometry[] {
  return WHEELS[type].map((w) => wheelGeometry(type).clone().translate(w.x, w.y, w.z));
}

/**
 * A vehicle as one geometry. `wheels` false leaves the wheels off, for vehicles that move: their
 * wheels turn and steer as parts of their own (wheelGeometry at WHEELS).
 */
export function vehicleGeometry(type: VehicleType, wheels = true): THREE.BufferGeometry {
  const k = wheels ? 1 : 0;
  const c = (cache[k] ??= { [VehicleType.Car]: wheels ? parkedCarGeometry(0, false) : carGeometry(0).body, [VehicleType.Ebike]: ebikeGeometry(wheels), [VehicleType.Bus]: wheels ? merge([busGeometry().body, ...placedWheels(VehicleType.Bus)]) : busGeometry().body, [VehicleType.Bike]: bikeGeometry(true, wheels) });
  return c[type];
}

/** A shared bike being ridden (traffic's): without the cranks, which turn as a part of their own (bikeCranksGeometry), the kickstand up. */
export function riddenBikeGeometry(wheels = true): THREE.BufferGeometry {
  return (riddenBike[wheels ? 1 : 0] ??= bikeGeometry(false, wheels));
}

let ownBike: THREE.BufferGeometry | null = null;

/** The player's own shared bike, without its wheels: the cranks and the kickstand are parts of their own (bikeStandGeometry). */
export function ownBikeGeometry(): THREE.BufferGeometry {
  return ownBike ??= bikeGeometry(false, false, 'none');
}

/** Low-detail stand-ins, for vehicles seen from afar. */
export function vehicleGeometryFar(type: VehicleType): THREE.BufferGeometry {
  coarse ??= { [VehicleType.Car]: carGeometry(0).far, [VehicleType.Ebike]: ebikeCoarse(), [VehicleType.Bus]: busGeometry().far, [VehicleType.Bike]: bikeCoarse() };
  return coarse[type];
}

/** Tileable value noise on a period-p lattice (for the grime texture). */
function tileNoise(x: number, y: number, p: number, seed: number): number {
  const h = (i: number, j: number) => {
    const n = Math.imul(((i % p) + p) % p, 374761393) + Math.imul(((j % p) + p) % p, 668265263) + seed * 1442695;
    const m = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((m ^ (m >>> 16)) >>> 0) / 4294967296;
  };
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = h(xi, yi) + (h(xi + 1, yi) - h(xi, yi)) * sx, b = h(xi, yi + 1) + (h(xi + 1, yi + 1) - h(xi, yi + 1)) * sx;
  return a + (b - a) * sy;
}

let grime: THREE.DataTexture | null = null;

/**
 * The wear painted over every vehicle (docs/art-style.html, step 6), 256 px to 2.2 m, tiling:
 * red is grime about a mean of 0.5 (blotches, rain streaks down the panels, grain), green the
 * splashes of road dirt thrown up from the wheels, blue the chips and scratches in the paint
 * (ISSUES V21: stone chips, a few long key scratches, mostly along the car; the shader shows more of
 * them the older the car).
 */
function grimeTexture(): THREE.DataTexture {
  if (grime) return grime;
  const S = 256, data = new Uint8Array(S * S * 4);
  const fbm = (x: number, y: number, p: number, seed: number) => {
    let v = 0, a = 0.5, f = 1;
    for (let o = 0; o < 4; o++) { v += a * tileNoise(x * f, y * f, p * f, seed + o); a *= 0.5; f *= 2; }
    return v / 0.9375;
  };
  let r = 7;
  const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      const blotch = fbm(u * 6, v * 6, 6, 3) - 0.5;
      // Rain streaks: thin vertical runs of darker grime, broken up along their length.
      const streak = Math.max(0, tileNoise(u * 48, 0.5, 48, 11) - 0.62) * 2.2 * fbm(u * 8, v * 3, 8, 17);
      const grain = (rnd() - 0.5) * 0.08;
      const g = 0.5 + blotch * 0.32 - streak * 0.3 + grain;
      const mud = Math.min(1, Math.max(0, (fbm(u * 10, v * 10, 10, 23) - 0.5) * 3.2 + 0.25)) * (0.6 + 0.4 * fbm(u * 24, v * 24, 24, 29));
      const i = (y * S + x) * 4;
      data[i] = Math.round(Math.min(1, Math.max(0, g)) * 255);
      data[i + 1] = Math.round(mud * 255);
      data[i + 3] = 255;
    }
  }
  // Chips: little spots, a value each (the shader shows those over a threshold that falls with age).
  const put = (x: number, y: number, v: number) => {
    const i = ((((y % S) + S) % S) * S + (((x % S) + S) % S)) * 4 + 2;
    data[i] = Math.max(data[i], Math.round(v * 255));
  };
  for (let k = 0; k < 700; k++) {
    const cx = rnd() * S, cy = rnd() * S, rad = 0.5 + rnd() * 1.0, v = 0.86 + rnd() * 0.14;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (dx * dx + dy * dy <= rad * rad) put(Math.round(cx + dx), Math.round(cy + dy), v);
  }
  // Scratches: thin wandering lines, mostly along the length of a panel.
  for (let k = 0; k < 46; k++) {
    let x = rnd() * S, y = rnd() * S;
    const a = (rnd() - 0.5) * 0.5 + (rnd() < 0.2 ? Math.PI / 2 : 0), len = 14 + rnd() * 70, v = 0.88 + rnd() * 0.1;
    for (let t = 0; t < len; t++) {
      put(Math.round(x), Math.round(y), v);
      x += Math.cos(a) + (rnd() - 0.5) * 0.3;
      y += Math.sin(a) + (rnd() - 0.5) * 0.3;
    }
  }
  grime = new THREE.DataTexture(data, S, S);
  grime.wrapS = grime.wrapT = THREE.RepeatWrapping;
  grime.magFilter = THREE.LinearFilter;
  grime.minFilter = THREE.LinearMipmapLinearFilter;
  grime.generateMipmaps = true;
  grime.needsUpdate = true;
  return grime;
}

/** The clock the indicators blink by (s); traffic moves it on every frame. */
export const VEHICLE_TIME = { value: 0 };

/**
 * A vehicle's lamps (vehicleMaterial): x the lights (0 off, 0.5 running: the daytime running lamps,
 * 1 headlamps and tail lamps on), y the brakes (0..1), z the indicators (0 none, 1 left, 2 right, 3
 * hazards; + 4 reversing, + 8 the sirens and beacons on), w the plates: -1 as the geometry has them (the number from a parked
 * car's place in its batch, plates.ts batchPlate), else number × 4 + 0 blue, 1 green, 2 as built.
 */
export type Lamps = THREE.Vector4;

/** How many dents a single vehicle keeps (vehicleMaterial `dents`: 4 numbers each). */
export const MAX_DENTS = 4;

/**
 * Crash damage pushed into the body (ISSUES V13): each dent is a point on the body in the vehicle's
 * frame (x across, y up, z forward) and a depth (m). The panels within reach of it are pushed in
 * towards the middle of the car, the most at the point and none from about half a metre plus three
 * times the depth away, and the bonnet or roof above it sags a little. Done in the vertex shader:
 * nothing more is kept per car but the numbers.
 */
const DENT_GLSL = `
vec3 dentOf(vec3 p, vec4 k) {
  if (k.w <= 0.0) return vec3(0.0);
  float r = 0.45 + k.w * 3.0;
  float f = 1.0 - clamp(length((p - k.xyz) * vec3(1.0, 1.4, 1.0)) / r, 0.0, 1.0);
  f *= f;
  vec2 inward = -normalize(vec2(k.x, k.z * 0.42) + vec2(1e-4));
  return vec3(inward.x, -0.35 * step(0.55, p.y), inward.y) * k.w * f;
}`;

/**
 * What a crash has done to a single vehicle besides its dents (ISSUES V16), as its shaders read it.
 * `look`: x the panels gone (bits: 1 the bonnet, 2 the left front door, 4 the left rear one, 8 and
 * 16 the right's), y how burnt (0..1). `shape`: its half width, sill, window line and the top of
 * the side windows; `doors`: the doors' shut lines (the back of the rear door, the middle, the front
 * of the front door) and the foot of the windscreen, where the bonnet starts (cars.ts carShape).
 * `panes`, `panesB`: the windows: windscreen, rear window, left front, left rear | right front,
 * right rear; 0 whole, 1 cracked, 2 gone.
 */
export interface WreckLook {
  look: THREE.Vector4;
  shape: THREE.Vector4;
  doors: THREE.Vector4;
  panes: THREE.Vector4;
  panesB: THREE.Vector4;
  /** A saloon's boot lid: x its shut line's z across the deck (look x bit 32: it's open or gone; ISSUES V21); then the glasshouse's lean, the profile's top and the roof's crown (panels.ts PANEL_GLSL). */
  boot: THREE.Vector4;
  /** The lids' other shut lines: the bonnet's z across the nose and its half width, the boot lid's z across the tail and its half width. */
  lid: THREE.Vector4;
  /** The glasshouse's outline, three lines (cars.ts CarShape.frame): a door's window frame keeps inside them; and in a fourth's x how far back a rear door's frame reaches (rearFrame). */
  frame: THREE.Vector3[];
  /** For a panel drawn on its own (wreck.ts): where its hinge is on the body, so the shader reads it as the piece of the body it is (its dirt, its light). */
  origin: THREE.Vector3;
}

export const newWreckLook = (): WreckLook => ({
  look: new THREE.Vector4(0, 0, 0, 0),
  // No panels to lose: nothing is ever inside these.
  shape: new THREE.Vector4(0, 0, 100, 0),
  doors: new THREE.Vector4(0, 0, 0, 100),
  panes: new THREE.Vector4(0, 0, 0, 0),
  panesB: new THREE.Vector4(0, 0, 0, 0),
  boot: new THREE.Vector4(-100, 0, 100, 0),
  lid: new THREE.Vector4(100, 0, -100, 0),
  frame: [new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, -1), new THREE.Vector3(-100, 0, 0)],
  origin: new THREE.Vector3(0, 0, 0),
});

/**
 * The street as the paint, the chrome and the glass mirror it (ISSUES V21): no real reflections,
 * but a picture of one worked out from the direction (world space): the sky bright at the horizon
 * and blue overhead (dark at night), the buildings along the street as a band of uneven blocks with
 * their windows lit after dark, the road below. Reflected off a car's curves it shows as the moving
 * band of light and dark a modern game's cars have.
 */
const ENV_GLSL = `
vec3 streetEnv(vec3 r) {
  float h = r.y;
  float az = atan(r.z, r.x);
  vec3 zen = mix(vec3(0.34, 0.5, 0.68), vec3(0.012, 0.018, 0.035), uNight);
  vec3 hor = mix(vec3(0.86, 0.88, 0.89), vec3(0.15, 0.115, 0.1), uNight);
  vec3 c = mix(hor, zen, smoothstep(0.0, 0.75, h));
  float cell = floor(az * 7.0);
  float bh = 0.05 + 0.24 * fract(sin(cell * 12.989 + 3.1) * 43758.55);
  float bld = (1.0 - smoothstep(bh - 0.012, bh + 0.012, h)) * step(-0.02, h);
  vec3 wall = mix(vec3(0.46, 0.45, 0.43) * (0.75 + 0.5 * fract(sin(cell * 7.7) * 913.1)), vec3(0.03, 0.03, 0.035), uNight);
  float lit = step(0.72, fract(sin(floor(az * 28.0) * 7.13 + floor(h * 14.0) * 3.7) * 9123.1));
  wall += vec3(0.95, 0.72, 0.42) * lit * uNight * 0.22;
  c = mix(c, wall, bld);
  vec3 road = mix(vec3(0.21, 0.2, 0.19), vec3(0.02, 0.02, 0.025), uNight);
  return mix(c, mix(hor * 0.5, road, smoothstep(0.0, 0.2, -h)), step(h, 0.0));
}
// What a vehicle mirrors (ISSUES V48): the street itself as the street cube has it (shading.ts StreetCube: the sky, the
// walls and roofs, the sunlit ground, as they are lit now), blurred by \`lod\`; the picture above where there is no cube
// (the low tier, the first frames).
uniform samplerCube uStreet;
uniform float uStreetK;
vec3 mirrorOf(vec3 r, float lod) {
  if (uStreetK > 0.0) return textureLod(uStreet, r, lod).rgb;
  return streetEnv(r);
}`;

/**
 * Material for vehicle geometry: the paint (the instance colour, or `paint`
 * for a single vehicle) tints only the painted panels, so lamps, glass,
 * chrome and plates keep their own colours on a black or red car.
 *
 * Over that, painted wear (docs/art-style.html): bodies a shade lighter up top and darker at the
 * sills, grime and rain streaks, road dirt splashed up the lower body, dusty tyres. Each car its own
 * (ISSUES V21, by its traits and plate number, traits.ts): the wear and dirt shifted and stronger or
 * weaker, and the older ones faded on top, chipped down to the primer, scratched, rusting low down,
 * their gloss gone. The paint, chrome, gloss black and glass mirror the street (ENV_GLSL), the paint
 * as a clear coat (a little head-on, a lot at a glancing angle).
 *
 * The lamps (parts.ts KIND) light up as the vehicle's Lamps say: `lamps` for a single vehicle, or
 * per instance from the attribute aLamp with `instanced` (traffic, which also gives aTrait). They
 * are brighter at night; beacons flash while the sirens are on, the dashboard's screens are lit with
 * the car. What a car may carry (prop slots, shell.ts) shows only if its traits say so. A parked
 * car's traits come in its batch colour's alpha, a single vehicle's in `traits`.
 *
 * `wreck` (a single vehicle): its panels gone and its burns (WreckLook). It is drawn two-sided, so
 * where a door or the bonnet has come off the inside of the body shows, dark.
 */
export function vehicleMaterial(paint?: THREE.Color, { lamps, instanced = false, dents, wreck, traits, bus = false }: { lamps?: Lamps; instanced?: boolean; dents?: THREE.Vector4[]; wreck?: WreckLook; traits?: { value: number }; bus?: boolean } = {}): THREE.MeshStandardMaterial {
  // Physical for its clear coat (ISSUES B97): on the PBR tiers the paint's hard sun highlight comes from the coat, over a
  // softer colour layer, so a black car's roof shows a white edge of sky too; the low tier (no environment map) has no coat.
  const material = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.12, side: wreck ? THREE.DoubleSide : THREE.FrontSide, clearcoat: PBR ? 1 : 0, clearcoatRoughness: 0.12 });
  // (A bus's doors knocked off, ISSUES V35.)
  if (wreck) material.defines = bus ? { WRECK: '', BUSWRECK: '' } : { WRECK: '' };
  // Crash dents: a single vehicle's own (up to MAX_DENTS), or traffic's one per car from aDent.
  const uDent = { value: dents ?? Array.from({ length: MAX_DENTS }, () => new THREE.Vector4(0, 0, 0, 0)) };
  const uPaint = { value: paint ? paint.clone() : new THREE.Color(1, 1, 1) };
  const uGrime = { value: grimeTexture() };
  const uLamp = { value: lamps ?? new THREE.Vector4(0, 0, 0, -1) };
  const uPlates = { value: plateAtlas() };
  const uBus = { value: busAtlas() };
  const uTrait = traits ?? { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPlates = uPlates;
    shader.uniforms.uBus = uBus;
    shader.uniforms.uPaint = uPaint;
    shader.uniforms.uGrime = uGrime;
    shader.uniforms.uLamp = uLamp;
    shader.uniforms.uNight = NIGHT;
    shader.uniforms.uWet = WET;
    shader.uniforms.uTime = VEHICLE_TIME;
    shader.uniforms.uDent = uDent;
    shader.uniforms.uTrait = uTrait;
    shader.uniforms.uStreet = STREET.map;
    shader.uniforms.uStreetK = STREET.k;
    if (wreck) {
      shader.uniforms.uLook = { value: wreck.look };
      shader.uniforms.uShape = { value: wreck.shape };
      shader.uniforms.uDoorZ = { value: wreck.doors };
      shader.uniforms.uBoot = { value: wreck.boot };
      shader.uniforms.uLid = { value: wreck.lid };
      shader.uniforms.uFrame = { value: wreck.frame };
      shader.uniforms.uOrigin = { value: wreck.origin };
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        ${instanced ? 'attribute vec4 aDent;' : `uniform vec4 uDent[${MAX_DENTS}];`}
        ${DENT_GLSL}
        ${TRAIT_GLSL}
        ${BUS_GLSL}
        attribute float aPaint;
        attribute float aKind;
        attribute float aHy;
        ${instanced ? 'attribute vec4 aLamp;\nattribute float aTrait;' : 'uniform vec4 uLamp;\nuniform float uTrait;'}
        uniform vec3 uPaint;
        varying vec3 vObj;
        varying vec3 vObjN;
        varying float vKind;
        varying float vHy;
        varying vec4 vLamp;
        varying float vPlate;
        varying float vTrait;
        varying float vChoose;
        #ifdef WRECK
        uniform vec3 uOrigin;
        #endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${instanced ? 'transformed += dentOf(position, aDent);' : `for (int i = 0; i < ${MAX_DENTS}; i++) transformed += dentOf(position, uDent[i]);`}
        vObj = position; vObjN = normal; vKind = aKind; vHy = aHy; vLamp = ${instanced ? 'aLamp' : 'uLamp'};
        #ifdef WRECK
        vObj += uOrigin;
        #endif
        vTrait = ${instanced ? 'aTrait' : 'uTrait'};
        // The plate's number: the vehicle's own, or a parked car's from its place in the batch (and its traits from the batch colour's alpha).
        vPlate = 0.0;
        vChoose = 2.0;
        #ifdef USE_BATCHING
          vPlate = mod(getIndirectIndex(gl_DrawID) * 37.0 + 11.0, 251.0);
          vTrait = getBatchingColor(getIndirectIndex(gl_DrawID)).a;
          vChoose = traitGreen(vTrait);
        #endif
        if (vLamp.w > -0.5) { vPlate = floor(vLamp.w / 4.0 + 0.01); vChoose = mod(floor(vLamp.w + 0.01), 4.0); }
        // A tailpipe on a car with green plates (new energy, ISSUES V19): none, its triangles shrunk to nothing.
        if (aKind > 11.5 && aKind < 12.5 && abs(vChoose - 1.0) < 0.5) transformed = vec3(0.0);
        // What a car may carry: only what its traits say it has.
        if (aKind > 17.5 && aKind < 25.5 && traitProp(vTrait, floor(aKind - 18.0 + 0.5)) < 0.5) transformed = vec3(0.0);
        // A bus: its doors open at a stop; its adverts only on a bus that has one (bus.ts).
        transformed += busDoor(position, traitDoor(vTrait));
        if (aKind > 10.5 && aKind < 11.5 && color.b > 1.74 && color.b < 1.77 && traitBusAd(vTrait) < 0.5) transformed = vec3(0.0);`)
      .replace(
        '#include <color_vertex>',
        `vColor = vColor * 0.0 + 1.0;
        #ifdef USE_COLOR
          vColor.rgb *= color.rgb;
        #endif
        vec3 paint = uPaint;
        #ifdef USE_INSTANCING_COLOR
          paint *= instanceColor.xyz;
        #endif
        #ifdef USE_BATCHING_COLOR
          paint *= getBatchingColor( getIndirectIndex( gl_DrawID ) ).rgb;
        #endif
        vColor.rgb *= mix(vec3(1.0), paint, aPaint);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uGrime;\nuniform sampler2D uPlates;\nuniform sampler2D uBus;\nuniform float uNight;\nuniform float uWet;\nuniform float uTime;\nvarying vec3 vObj;\nvarying vec3 vObjN;\nvarying float vKind;\nvarying float vHy;\nvarying vec4 vLamp;\nvarying float vPlate;\nvarying float vTrait;\nvarying float vChoose;\n#ifdef WRECK\nuniform vec4 uLook;\nuniform vec4 uShape;\nuniform vec4 uDoorZ;\nuniform vec4 uBoot;\nuniform vec4 uLid;\nuniform vec3 uFrame[4];\n' + PANEL_GLSL + '#endif\n#ifdef BUSWRECK\n' + BUS_PANE_GLSL + '\n#endif\n' + PLATE_GLSL + TRAIT_GLSL + BUS_GLSL + ENV_GLSL)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        #ifdef WRECK
        {
          // Panels knocked off (ISSUES V16) or a door opened (P29): the bonnet's top from the
          // windscreen's foot forward, a door from its sill to the top of its window (and the mirror
          // on the front one). The roof's edge over the door stays: cut up to the window's very top,
          // its rounded rim went too and left a hole in the roof.
          float lost = uLook.x;
          #ifdef BUSWRECK
          if (busDoorGone(vObj, lost)) discard;
          #endif
          if (panelGone(vObj, vObjN.y, vKind, lost)) discard;
          // Drawn both sides for the hollow left behind; the glasshouse has its own lining.
          if (!gl_FrontFacing && vObj.y > uShape.z + 0.03) discard;
        }
        #endif
        // This car's own wear: its patterns shifted by its number, its age from its traits.
        float age = traitAge(vTrait);
        vec2 off = vec2(fract(vPlate * 0.6180339), fract(vPlate * 0.3710157)) * 7.0;
        float dirty = 0.3 + 0.7 * fract(vPlate * 0.1373 + 0.29);
        // Project the grime onto the body from the side, the front or above, whichever it faces.
        vec3 an = abs(vObjN);
        vec2 puv = an.x > max(an.y, an.z) ? vObj.zy : (an.z > an.y ? vObj.xy : vObj.xz);
        vec4 wear = texture2D(uGrime, puv * 0.45 + off);
        float low = 1.0 - smoothstep(0.06, 0.5, vHy);
        float kind = floor(vKind + 0.5);
        // How much clear coat it has left (the reflections, ENV_GLSL).
        float gloss = 1.0 - age * 0.55;
        if (kind < 1.5 || (kind > 11.5 && kind < 12.5) || kind > 17.5 && kind < 25.5) {
          // Paint and trim (the tailpipe and what a car carries too): the light painted on (lighter up top, darker at the sills), grime, road dirt.
          bool painted = kind > 0.5 && kind < 1.5;
          diffuseColor.rgb *= mix(0.8, 1.05, smoothstep(0.08, 0.8, vHy));
          if (painted) {
            // Old paint fades on what faces the sky, chalky and paler.
            float up = smoothstep(0.3, 0.9, vObjN.y);
            float lumP = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lumP) * 0.82 + 0.13, age * age * 0.5 * (0.35 + 0.65 * up));
          }
          diffuseColor.rgb *= mix(1.0, wear.r * 2.0, painted ? mix(${VFINE ? '0.1' : '0.3'}, 0.6, age) : 0.3);
          ${VFINE ? `// (White paint a little under white: at full white it was burnt out in the sun, with no room left over it for
          // the sun's highlight or the sky in its clear coat to show.)
          if (painted) diffuseColor.rgb *= 1.0 - 0.13 * smoothstep(0.55, 0.85, dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)));` : ''}
          // Road dirt: a dusty film, which shows far less on dark paint than the full brown it was
          // (ISSUES V11): thinner, and greyer, the darker the paint; more on some cars than others.
          float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          float dark = 1.0 - smoothstep(0.02, 0.35, lum);
          vec3 dirt = mix(vec3(0.26, 0.23, 0.2), vec3(0.11, 0.105, 0.1), dark);
          float muddy = low * wear.g * mix(0.75, 0.4, dark) * mix(dirty, 1.0, age);
          diffuseColor.rgb = mix(diffuseColor.rgb, dirt, muddy);
          // Wet from the rain (world/weather.ts WET, ISSUES B124): the paint and the dust on it darker, as wet things are.
          diffuseColor.rgb *= 1.0 - (painted ? 0.2 : 0.12) * uWet;
          if (painted) {
            // Chips down to the primer and scratches (more of them the older), rust low down on the old ones.
            float th = 1.01 - age * 0.11;
            float chip = smoothstep(th, th + 0.012, wear.b) * smoothstep(0.25, 0.5, age);
            float rustZone = (1.0 - smoothstep(0.12, 0.42, vHy)) * smoothstep(0.55, 0.9, age);
            float rust = clamp(smoothstep(0.6, 0.76, wear.r + wear.g * 0.25) * 1.3 + chip, 0.0, 1.0) * rustZone;
            // A chip shows the paler primer under the paint (on dark paint, grey; on light, darker).
            vec3 primer = mix(vec3(0.42, 0.42, 0.4), diffuseColor.rgb * 0.7, step(0.45, lum));
            diffuseColor.rgb = mix(diffuseColor.rgb, primer, chip * (1.0 - rustZone) * 0.85);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.31, 0.16, 0.075) * (0.65 + 0.7 * wear.r), rust);
            gloss *= (1.0 - chip) * (1.0 - rust) * (1.0 - muddy * 0.8);
          } else gloss = 0.0;
        } else if (kind < 2.5) {
          // Glass: the sky reflected, light at the top fading to dark, a diagonal glint.
          float up = clamp(vObjN.y * 0.7 + 0.3, 0.0, 1.0);
          float t = clamp(smoothstep(0.45, 1.0, vHy) * 0.75 + up * 0.5, 0.0, 1.0);
          vec3 sky = mix(vec3(0.05, 0.065, 0.08), vec3(0.42, 0.5, 0.57), t * t);
          float band = abs(fract((vObj.x + vObj.z) * 0.55 + vObj.y * 0.9) - 0.5);
          sky += vec3(0.16) * (1.0 - smoothstep(0.04, 0.09, band)) * t;
          diffuseColor.rgb = sky * mix(0.9, 1.1, wear.r) * 0.6;
        } else if (kind < 3.5) {
          // Tyres: grey road dust, more towards the tread.
          ${VFINE
            // (Black rubber with a little dust in the tread's hollows: at 0.35 the whole tyre read as brown cardboard.)
            ? 'diffuseColor.rgb = mix(diffuseColor.rgb * 0.75, vec3(0.06, 0.06, 0.06), 0.06 * wear.g);'
            : 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.19, 0.18), 0.35 * wear.g + 0.1);'}
          gloss = 0.0;
        } else if (kind > 10.5 && kind < 11.5) {
          // Number plates, lettered (blue, or green on a new-energy car), and words painted on: the
          // vertex colour says where on the plate (r, g) and which kind (b).
          float code = floor(vColor.b * 64.0 + 0.5);
          // A taxi with a fare: its roof sign's LED shows an advert rather than 空车.
          if (abs(code - ${signNumber('taxiLed')}.0) < 0.5 && traitHired(vTrait) > 0.5) code = ${signNumber('taxiAd')}.0;
          // A bus's advert or route LED (bus.ts), from its own atlas by its traits.
          if (code > ${BUS_CODE_NUMBER.ad - 0.5}) diffuseColor.rgb = texture2D(uBus, busUv(vColor.rg, code - ${BUS_CODE_NUMBER.ad}.0, traitBusAd(vTrait), traitRoute(vTrait))).rgb;
          else diffuseColor.rgb = texture2D(uPlates, plateUv(vColor.rg, code, vPlate, vChoose)).rgb;
          // A painted word (or an advert) wears with the panel it's on.
          if (code > 47.5 && code < 63.5 || code > 95.5 && code < ${BUS_CODE_NUMBER.route - 0.5}) diffuseColor.rgb *= mix(0.8, 1.05, smoothstep(0.08, 0.8, vHy)) * mix(1.0, wear.r * 2.0, 0.3);
          gloss = 0.0;
        } else if (kind > 13.5 && kind < 14.5) {
          // A screen in the dashboard: dark glass, lit while the car is.
          diffuseColor.rgb = mix(vec3(0.02, 0.025, 0.03), vec3(0.1, 0.14, 0.19), step(0.25, vLamp.x));
        } else if (kind > 12.5 && kind < 13.5 || kind > 16.5 && kind < 17.5) {
          // Chrome, gloss black, a polished rim: road dust low down.
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.28, 0.26), low * wear.g * 0.4 * dirty);
        } else gloss = 0.0;
        #ifdef WRECK
        // The inside of the body, where a panel has gone: bare dark metal.
        if (!gl_FrontFacing) { diffuseColor.rgb = vec3(0.075, 0.072, 0.068) * mix(1.0, wear.r * 2.0, 0.4); gloss = 0.0; }
        // Burnt out: the paint, trim and tyres gone to black, with rust-brown ash in the blotches.
        if (uLook.y > 0.0) {
          float ash = smoothstep(0.45, 0.8, wear.r);
          vec3 charred = mix(vec3(0.035, 0.033, 0.03), vec3(0.19, 0.11, 0.06), ash * 0.7) * mix(0.75, 1.25, wear.g);
          diffuseColor.rgb = mix(diffuseColor.rgb, charred, uLook.y);
          gloss *= 1.0 - uLook.y;
        }
        #endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          // The lamps, lit as the vehicle's state says.
          float k = floor(vKind + 0.5), glow = 0.0;
          float lights = vLamp.x, code = mod(vLamp.z, 4.0);
          float sirens = step(7.5, vLamp.z);
          if (k > 3.5 && k < 4.5) glow = step(0.75, lights) * mix(0.7, 1.8, uNight);
          else if (k > 7.5 && k < 8.5) glow = step(0.25, lights) * mix(0.8, 1.4, uNight);
          else if (k > 4.5 && k < 5.5) glow = max(step(0.75, lights) * mix(0.25, 0.6, uNight), vLamp.y * 1.4);
          else if (k > 5.5 && k < 6.5) {
            float side = vObj.x > 0.0 ? 1.0 : 2.0;
            glow = (code > 2.5 || abs(code - side) < 0.5) ? step(0.5, fract(uTime * 1.5)) * 1.6 : 0.0;
          }
          else if (k > 6.5 && k < 7.5) glow = mod(floor(vLamp.z / 4.0 + 0.01), 2.0) * 1.4;
          else if (k > 9.5 && k < 10.5) glow = mix(0.25, 1.0, uNight);
          // The rear plate's little lamp, with the lights on after dark; a taxi's advert, always lit.
          else if (k > 10.5 && k < 11.5) {
            float c = floor(vColor.b * 64.0 + 0.5);
            ${GLOW_SIGNS.length ? `if (${GLOW_SIGNS.map((c) => `abs(c - ${c}.0) < 0.5`).join(' || ')}) glow = mix(0.8, 1.6, uNight); else` : ''}
            if (abs(c - ${BUS_CODE_NUMBER.route}.0) < 0.5) glow = mix(0.9, 1.8, uNight); else
            if (vObj.z < 0.0 && vColor.b < 0.74) glow = step(0.75, lights) * 0.45 * uNight;
          }
          else if (k > 13.5 && k < 14.5) glow = step(0.25, lights) * mix(0.25, 1.0, uNight);
          // A bus's inside, its lights on after dark.
          else if (k > 25.5) glow = step(0.25, lights) * uNight * 0.42;
          // Beacons: red and blue in turn, a double flash each, while the sirens are on; dull otherwise.
          else if (k > 14.5 && k < 16.5) {
            float ph = fract(uTime * 1.4 + (k > 15.5 ? 0.5 : 0.0));
            float on = step(ph, 0.1) + step(0.18, ph) * step(ph, 0.28);
            glow = sirens * on * mix(2.2, 3.5, uNight);
          }
          #ifdef WRECK
          glow *= 1.0 - uLook.y;
          #endif
          totalEmissiveRadiance += diffuseColor.rgb * glow;
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float rk = floor(vKind + 0.5);
        // (The paint's colour layer soft, its shine the clear coat's: ISSUES B97; was mix(0.22, 0.6, age).)
        roughnessFactor = rk > 1.5 && rk < 2.5 ? 0.12 : rk > 2.5 && rk < 3.5 ? 0.9 : rk > 0.5 && rk < 1.5 ? mix(0.45, 0.72, age) + 0.25 * low * wear.g : rk > 8.5 && rk < 9.5 || rk > 25.5 ? 0.9 : (rk > 12.5 && rk < 13.5) || (rk > 16.5 && rk < 17.5) ? 0.25 : 0.6;
        // (Wet, B124: a film of water over the paint and the tyres, glossier.)
        if (rk > 0.5 && rk < 1.5 || rk > 2.5 && rk < 3.5) roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.5, uWet);
        #ifdef WRECK
        roughnessFactor = mix(roughnessFactor, 0.95, uLook.y);
        if (!gl_FrontFacing) roughnessFactor = 0.9;
        #endif`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
        // The coat only where the paint still has it (worn, chipped, muddy: none), none on glass, chrome, tyres.
        material.clearcoat *= gloss * (rk > 0.5 && rk < 1.5 ? 1.0 : 0.0);
        // (A wider lobe on the finer vehicles, ISSUES V48: at 0.08 the sun's highlight was a pinpoint that no camera angle but
        // the exact mirror one ever caught; at 0.24 it is a soft streak along the roof, the bonnet and the shoulder.)
        material.clearcoatRoughness = ${VFINE ? 'mix(0.24, 0.42, age)' : 'mix(0.08, 0.2, age)'};
        #endif`,
      )
      .replace(
        '#include <opaque_fragment>',
        VFINE ? `{
          // The street mirrored in the paint's clear coat, the chrome, gloss black, the rims, the lamps' lenses, solid
          // glass (ISSUES V48): the street cube's own picture, as much as a clear coat mirrors (a twentieth head-on,
          // nearly all of it at a glancing angle), sharper on new paint, more of it wet.
          vec3 N = normalize(normal), Vw = normalize(vViewPosition);
          vec3 R = inverseTransformDirection(reflect(-Vw, N), viewMatrix);
          float F = pow(1.0 - clamp(dot(N, Vw), 0.0, 1.0), 5.0);
          float ek = floor(vKind + 0.5);
          float ageM = traitAge(vTrait);
          // (Low on the body what is mirrored from below is the car's own shade on the road, not the sunlit street.)
          float under = mix(mix(0.35, 1.0, smoothstep(0.03, 0.3, vHy)), 1.0, smoothstep(-0.35, 0.05, R.y));
          if (ek > 0.5 && ek < 1.5) {
            // (Pale paint, the user 11-27 by the blind review: on white the blurred street added to the paint could not
            // be told from the paint, "matt plaster". What one sees of a clear coat on a white car is the horizon: the
            // flank below it mirrors the ground and the car's own shade and is a shade darker, above it the sky, with
            // the bright band of sky just over the horizon between. Drawn from the mirrored direction's height, so it is
            // one soft line along the body's curves and not patches; nothing on dark paint, which shows the street as it is.)
            float pale = smoothstep(0.2, 0.7, dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))) * gloss;
            float hz = smoothstep(-0.12, 0.05, R.y);
            vec3 envP = mirrorOf(R, mix(3.4, 5.0, ageM));
            // (What is darker than the street round it, a tree, a roof, a doorway, shows in white paint as a soft
            // grey shape: the less blurred street against the blurred one, its darker side only and by a quarter at most.)
            float shade = clamp(dot(mirrorOf(R, 2.5), vec3(0.33)) / max(dot(envP, vec3(0.33)), 0.02), 0.74, 1.0);
            outgoingLight *= 1.0 - pale * (0.17 * (1.0 - hz) + 0.07 * smoothstep(0.0, -0.6, R.y) + 0.5 * (1.0 - shade));
            outgoingLight += envP * 0.08 * pale * hz * (1.0 - smoothstep(0.05, 0.32, R.y));
            float k = min(1.0, (0.07 + 0.07 * pale + 0.93 * F) * gloss * (1.0 + 0.5 * uWet));
            // (Sharper the more glancing the look, the user 11-27: along a bonnet or a roof seen from standing height the
            // coat is nearly a mirror, and the trees and eaves show in it as on a real car; square on it stays blurred.)
            // (Blurred: the cube's low mips, 16 px a face and under. Straight from the 128 px cube the paint showed patches
            // of colour, the stand-in trees and walls as blotches that read as dirt; blurred, what faces up mirrors the sky,
            // the flanks the street, what faces down the ground, with no blocks.)
            outgoingLight = outgoingLight * (1.0 - min(k, 1.0) * 0.7) + mirrorOf(R, mix(mix(3.4, 5.0, ageM), 2.2, smoothstep(0.1, 0.55, F) * gloss)) * k * under;
            // The sun itself in the clear coat (ISSUES V48): a hot core and a soft streak round it where the paint mirrors
            // the sun, on the roof, the bonnet and along the shoulder; three's own clear-coat highlight at this roughness
            // never showed from the street. Not in shade (the sun's far shadow map, looked up once more).
            #if NUM_DIR_LIGHTS > 0
            {
              float sd = max(dot(reflect(-Vw, N), directionalLights[0].direction), 0.0);
              float sunlit = 1.0;
              #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
              sunlit = receiveShadow ? getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, directionalLightShadows[0].shadowIntensity, directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]) : 1.0;
              #endif
              outgoingLight += directionalLights[0].color * (0.55 * pow(sd, 500.0) + 0.07 * pow(sd, 48.0)) * gloss * sunlit * mix(1.0, 0.35, ageM);
            }
            #endif
          } else if ((ek > 12.5 && ek < 13.5) || (ek > 16.5 && ek < 17.5)) {
            float bright = dot(diffuseColor.rgb, vec3(0.33));
            vec3 env = mirrorOf(R, ek > 16.5 ? 1.0 : 1.6) * under;
            // Chrome mirrors the street in its own tint; gloss black only at an angle.
            outgoingLight = bright > 0.35 ? mix(outgoingLight, env * diffuseColor.rgb * 1.2, ek > 16.5 ? 0.72 : 0.85) : outgoingLight + env * (0.05 + 0.9 * F) * gloss;
          }
          else if (ek > 1.5 && ek < 2.5) outgoingLight = mix(outgoingLight, mirrorOf(R, 1.0), 0.1 + 0.85 * F);
          else if ((ek > 3.5 && ek < 8.5) || (ek > 13.5 && ek < 14.5)) outgoingLight += mirrorOf(R, 1.5) * (0.05 + 0.6 * F) * under;
        }
        #include <opaque_fragment>` : `{
          // The street mirrored in the paint's clear coat, the chrome, gloss black, the rims, solid glass.
          vec3 N = normalize(normal), Vw = normalize(vViewPosition);
          vec3 R = inverseTransformDirection(reflect(-Vw, N), viewMatrix);
          float F = pow(1.0 - clamp(dot(N, Vw), 0.0, 1.0), 5.0);
          vec3 env = streetEnv(R);
          float ek = floor(vKind + 0.5);
          if (ek > 0.5 && ek < 1.5) outgoingLight += env * (0.07 + 0.8 * F) * gloss;
          else if ((ek > 12.5 && ek < 13.5) || (ek > 16.5 && ek < 17.5)) {
            float bright = dot(diffuseColor.rgb, vec3(0.33));
            // Chrome mirrors the street in its own tint; gloss black only at an angle.
            outgoingLight = bright > 0.35 ? mix(outgoingLight, env * diffuseColor.rgb * 1.1, ek > 16.5 ? 0.55 : 0.8) : outgoingLight + env * (0.06 + 0.8 * F) * gloss;
          }
          else if (ek > 1.5 && ek < 2.5) outgoingLight = mix(outgoingLight, env * 0.85, 0.25 + 0.6 * F);
          else if (ek > 13.5 && ek < 14.5) outgoingLight += env * (0.04 + 0.5 * F);
        }
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => (instanced ? 'vehicle-paint-worn-lamps-plates-v27' : wreck ? (bus ? 'vehicle-paint-worn-plates-wreck-bus-v35' : 'vehicle-paint-worn-plates-wreck-v27') : 'vehicle-paint-worn-plates-v27') + (VFINE ? '-fine7' : '');
  material.userData.paint = uPaint;
  material.userData.lamps = uLamp;
  material.userData.dents = uDent;
  material.userData.traits = uTrait;
  return material;
}

/**
 * A windscreen's cracks (ISSUES V16): a star from where it was struck (`c`, in the pane's own
 * plane, m): spokes out to half a metre or so, broken rings round the middle, a crazed white spot
 * at it. 0..1, how much of a crack is at q.
 */
const CRACK_GLSL = `
float crackAt(vec2 q, vec2 c) {
  vec2 d = q - c;
  float r = length(d);
  float sector = atan(d.y, d.x) / 6.2832 * 11.0;
  float jitter = fract(sin(floor(sector) * 12.9898) * 43758.5453);
  float spoke = r * abs(fract(sector + (jitter - 0.5) * 0.4 + 0.05 * sin(r * 23.0)) - 0.5) * 0.571;
  float w = 0.0025 + r * 0.004;
  float line = (1.0 - smoothstep(w * 0.5, w, spoke)) * (1.0 - smoothstep(0.3 + jitter * 0.3, 0.75, r));
  float ring = abs(fract(r * 7.0 + jitter * 0.6) - 0.5) / 7.0;
  line = max(line, (1.0 - smoothstep(0.0015, 0.0035, ring)) * step(0.5, fract(sector * 0.5 + jitter)) * (1.0 - smoothstep(0.1, 0.4, r)));
  return max(line, 1.0 - smoothstep(0.02, 0.07, r));
}`;

/**
 * Car windows to see through: the sky and the street reflected (more at a glancing angle, where
 * glass mirrors most), and the cabin and the driver behind it. Each car's film by its traits
 * (ISSUES V21): the windscreen always clear; the rest clear, lightly tinted, or the back windows (or
 * all of them) dark, as so many cars here have. `wreck` (a single car): its windows cracked (a star
 * in the windscreen, whiter and harder to see through) or gone (WreckLook panes).
 */
/** Raindrops on a pane (its own plane's coordinates, m): round drops, and on a side window the runs below some. */
const RAIN_GLASS_GLSL = `
float rainOnGlass(vec2 q, bool side) {
  vec2 g = q * 24.0, id = floor(g), f = fract(g) - 0.5;
  float h = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
  vec2 o = (vec2(fract(h * 7.1), fract(h * 3.3)) - 0.5) * 0.5;
  float r = 0.14 + 0.2 * fract(h * 13.7);
  float drop = step(0.5, h) * (1.0 - smoothstep(r * 0.55, r, length((f - o) * vec2(1.0, 0.85))));
  float run = 0.0;
  if (side) {
    // A run: a thin line down a column of the 6 cm grid, from a drop toward the sill.
    vec2 c = vec2(q.x * 16.0, q.y * 2.5);
    float hc = fract(sin(floor(c.x) * 91.7) * 43758.5453);
    run = step(0.75, hc) * (1.0 - smoothstep(0.03, 0.09, abs(fract(c.x) - 0.5 - (hc - 0.85) * 0.6))) * step(0.3, fract(c.y + hc));
  }
  return max(drop, run * 0.6);
}`;

export function vehicleGlassMaterial({ instanced = false, dents, wreck, traits, bus = false }: { instanced?: boolean; dents?: THREE.Vector4[]; wreck?: WreckLook; traits?: { value: number }; bus?: boolean } = {}): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, roughness: 0.2, metalness: 0.0, depthWrite: false });
  // A bus's windows each their own (ISSUES V35): panes x, y the windscreen and the rear window, z the side panes gone (bits, bus.ts BUS_PANES).
  if (wreck) material.defines = bus ? { WRECK: '', BUSWRECK: '' } : { WRECK: '' };
  // The windows go in with the dents round them (vehicleMaterial).
  const uDent = { value: dents ?? Array.from({ length: MAX_DENTS }, () => new THREE.Vector4(0, 0, 0, 0)) };
  const uTrait = traits ?? { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDent = uDent;
    shader.uniforms.uNight = NIGHT;
    shader.uniforms.uRain = RAIN;
    shader.uniforms.uTrait = uTrait;
    shader.uniforms.uStreet = STREET.map;
    shader.uniforms.uStreetK = STREET.k;
    if (wreck) {
      shader.uniforms.uPanes = { value: wreck.panes };
      shader.uniforms.uFrame = { value: wreck.frame };
      shader.uniforms.uPanesB = { value: wreck.panesB };
      shader.uniforms.uShape = { value: wreck.shape };
      shader.uniforms.uDoorZ = { value: wreck.doors };
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float aHy;\nattribute float aKind;\nvarying float vLens;\nvarying float vHy;\nvarying vec3 vGlassObj;\nvarying vec3 vGlassN;\nvarying float vTrait;\n${instanced ? 'attribute vec4 aDent;\nattribute float aTrait;' : `uniform vec4 uDent[${MAX_DENTS}];\nuniform float uTrait;`}\n${DENT_GLSL}\n${TRAIT_GLSL}\n${BUS_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvHy = aHy;\nvLens = step(26.5, aKind);\nvGlassObj = position;\nvGlassN = normal;\nvTrait = ${instanced ? 'aTrait' : 'uTrait'};\n${instanced ? 'transformed += dentOf(position, aDent);' : `for (int i = 0; i < ${MAX_DENTS}; i++) transformed += dentOf(position, uDent[i]);`}\ntransformed += busDoor(position, traitDoor(vTrait));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uNight;\nuniform float uRain;\nvarying float vLens;\nvarying float vHy;\nvarying vec3 vGlassObj;\nvarying vec3 vGlassN;\nvarying float vTrait;\n${TRAIT_GLSL}\n${ENV_GLSL}\n${RAIN_GLASS_GLSL}\n#ifdef WRECK\nuniform vec4 uPanes;\nuniform vec4 uPanesB;\nuniform vec4 uShape;\nuniform vec4 uDoorZ;\nuniform vec3 uFrame[4];\n${CRACK_GLSL}\n#endif\n#ifdef BUSWRECK\n${BUS_PANE_GLSL}\n#endif`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        #ifdef WRECK
        // Which window this is: the sides by the door they're in, else the windscreen or the rear window.
        vec3 go = vGlassObj;
        bool sideways = abs(vGlassN.x) > 0.5;
        bool frontPane = go.z > uDoorZ.y;
        #ifdef BUSWRECK
        float pane = sideways ? 2.0 * mod(floor(uPanes.z / exp2(busPaneOf(go)) + 0.001), 2.0) : (go.z > 0.0 ? uPanes.x : uPanes.y);
        #else
        float pane = sideways ? (go.x > 0.0 ? (frontPane ? uPanes.z : uPanes.w) : (frontPane ? uPanesB.x : uPanesB.y)) : (go.z > 0.0 ? uPanes.x : uPanes.y);
        // (Behind the rear door's window, past its divider or the pillar, the quarter light is the body's: it stays when the door's pane goes.)
        if (sideways && !frontPane && go.z < uFrame[3].x) pane = 0.0;
        #endif
        if (pane > 1.5 && vLens < 0.5) discard;
        #endif
        vec3 nn = normalize(vNormal), vv = normalize(vViewPosition);
        float facing = abs(dot(nn, vv));
        float fres = pow(1.0 - facing, 2.0);
        vec3 env = streetEnv(inverseTransformDirection(reflect(-vv, nn), viewMatrix));
        // Its film: the windscreen (facing forward, the front half) never; the side windows in front lightly at most.
        bool screenGlass = abs(vGlassN.x) < 0.5 && vGlassObj.z > 0.0;
        bool frontSide = abs(vGlassN.x) >= 0.5 && vGlassObj.z > 0.1;
        float tint = traitTint(vTrait);
        float film = screenGlass ? 0.0 : frontSide ? (tint > 2.5 ? 0.7 : tint > 0.5 ? 0.35 : 0.0) : (tint > 1.5 ? 0.92 : tint > 0.5 ? 0.45 : 0.0);
        ${VFINE ? `// (Dark glass, ISSUES V48: from outside by day a car's windows are dark, the street mirrored in them; the
        // mirroring itself is added after the lighting, below.)
        diffuseColor.rgb = mix(vec3(0.03, 0.042, 0.048), vec3(0.014, 0.017, 0.02), film);
        // (Clearer looked at straight on than at a slant; a dark film still lets the seats show faintly.)
        // (The side windows a little less clear than the screens: at 0.42 one looked straight into the car as through a hole.)
        diffuseColor.a = mix(mix(abs(vGlassN.x) >= 0.5 ? 0.54 : 0.42, 0.93, fres), mix(0.74, 0.95, fres), film);` : `diffuseColor.rgb = mix(env * 0.55, vec3(0.025, 0.03, 0.035), film * 0.6);
        diffuseColor.a = mix(mix(0.3, 0.88, fres), mix(0.86, 0.97, fres), film);`}
        // From 10 m out to 35 m the pane turns into glass seen from the street (ISSUES B97): a dark pane with the sky
        // lighter on its upper half, nearly opaque; up close one still sees in.
        {
          float farK = smoothstep(10.0, 35.0, length(vViewPosition));
          float upness = clamp(dot(nn, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)), -1.0, 1.0);
          vec3 farGlass = ${VFINE ? 'vec3(0.02, 0.024, 0.028)' : 'mix(vec3(0.03, 0.035, 0.04), env * 0.95, 0.35 + 0.45 * clamp(upness * 2.0 + 0.5, 0.0, 1.0))'};
          diffuseColor.rgb = mix(diffuseColor.rgb, farGlass, farK * (1.0 - film * 0.5));
          diffuseColor.a = mix(diffuseColor.a, ${VFINE ? 'max(diffuseColor.a, 0.9)' : '0.82'}, farK);
        }
        // Rain on the glass (ISSUES B82): drops, and on the side windows the runs down from them.
        if (uRain > 0.01) {
          bool side = abs(vGlassN.x) > 0.5;
          float wetGlass = uRain * rainOnGlass(side ? vGlassObj.zy : vGlassObj.xy, side);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.7 + env * 0.35 + 0.07, wetGlass);
          diffuseColor.a = mix(diffuseColor.a, max(diffuseColor.a, 0.8), wetGlass);
        }
        #ifdef WRECK
        if (pane > 0.5 && vLens < 0.5) {
          // Cracked: the star where it was struck, the rest of the pane gone milky.
          float mid = mix(uShape.z, uShape.w, 0.45);
          vec2 q = sideways ? go.zy : go.xy;
          vec2 c = sideways ? vec2(frontPane ? (uDoorZ.y + uDoorZ.z) * 0.5 : uDoorZ.y - 0.4, mid) : vec2(go.z > 0.0 ? 0.3 : -0.2, mid);
          #ifdef BUSWRECK
          c = vec2(go.z > 0.0 ? 0.35 : -0.25, 1.55);
          #endif
          float k = crackAt(q, c);
          diffuseColor.rgb = mix(diffuseColor.rgb + 0.06, vec3(0.86, 0.88, 0.9), k);
          diffuseColor.a = max(diffuseColor.a, mix(0.5, 0.95, k));
        }
        #endif
        // A lamp's clear lens (the fine cars', ISSUES V49; kind 27): nearly nothing looked at straight, the street
        // mirrored in it at a slant (below); no film, no cracks, never the far-off dark pane.
        if (vLens > 0.5) { diffuseColor.rgb = vec3(0.05, 0.055, 0.06); diffuseColor.a = mix(0.06, 0.45, fres); }`,
      );
    // The street in the glass (ISSUES V48): what a pane mirrors over what shows through it, a little head-on and
    // nearly all at a glancing angle; the pane the more opaque the more it mirrors.
    if (VFINE) shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `{
        vec3 gN = normalize(normal), gV = normalize(vViewPosition);
        if (dot(gN, gV) < 0.0) gN = -gN;
        // (More of the street in a side window and a lamp's lens, looked at straight on, than plain glass mirrors: a side
        // window is seen square on from the pavement and must still read as a pane with the street in it.)
        float gF0 = vLens > 0.5 ? 0.1 : abs(vGlassN.x) >= 0.5 ? 0.14 : 0.06;
        float gF = gF0 + (1.0 - gF0) * pow(1.0 - clamp(dot(gN, gV), 0.0, 1.0), 5.0);
        vec3 gR = inverseTransformDirection(reflect(-gV, gN), viewMatrix);
        vec3 gEnv = mirrorOf(gR, 1.5);
        // The sky in the top of a pane, fading down it; what is mirrored from below the horizon (the pale ground, the
        // foot of a white wall) held back, or the pane goes milky.
        gEnv *= mix(0.3, 1.0, smoothstep(-0.15, 0.25, gR.y)) * mix(0.6, 1.15, smoothstep(0.2, 0.9, vHy));
        diffuseColor.a = max(diffuseColor.a, min(1.0, gF * 2.5));
        outgoingLight = outgoingLight * (1.0 - gF) + gEnv * gF / max(diffuseColor.a, 0.3);
      }
      #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => (VFINE ? 'fine4-' : '') + (instanced ? 'vehicle-glass-dent1-v27' : wreck ? (bus ? 'vehicle-glass-wreck-bus-v35' : 'vehicle-glass-wreck-v27') : 'vehicle-glass-v27');
  material.userData.traits = uTrait;
  return material;
}
