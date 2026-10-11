import * as THREE from 'three';
import { NIGHT } from '../world/night';
import { carGeometry, carLayout, withPlates } from './cars';
import { AMBER, BODY, CHROME, DARK, DRL, GLASS, LED, LIGHT, PLATE_EDGE, RIM, RUBBER, TAIL, TRIM, beam, box, merge, mirrored, part, plateFace, profile } from './parts';
import { PLATE_GLSL, PLATE_STYLE, plateAtlas, plateCode } from './plates';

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
  // White buses; the livery band is in the model.
  [VehicleType.Bus]: ['#ffffff', '#f6f7f3', '#eef2f4'].map((c) => new THREE.Color(c)),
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
function ebikeGeometry(wheels: boolean): THREE.BufferGeometry {
  const steel = '#80868c';
  const parts: THREE.BufferGeometry[] = [
    ...(wheels ? placedWheels(VehicleType.Ebike) : []),
    // Hub motor.
    part(new THREE.CylinderGeometry(0.11, 0.11, 0.14, 12).rotateZ(Math.PI / 2), steel, 0, 0.23, -0.6),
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
      box(0.1, 0.04, 0.04, RUBBER, s * 0.31, 1.17, 0.38),
      beam([s * 0.22, 1.18, 0.4], [s * 0.3, 1.18, 0.47], 0.015, 0.012, TRIM),
      beam([s * 0.24, 1.18, 0.38], [s * 0.3, 1.42, 0.35], 0.015, 0.015, TRIM),
      box(0.11, 0.08, 0.02, DARK, s * 0.31, 1.45, 0.35),
    ]),
    // Footboard: painted skirt, black rubber mat.
    box(0.36, 0.1, 0.56, BODY, 0, 0.27, 0.0),
    box(0.3, 0.02, 0.48, RUBBER, 0, 0.33, 0.02),
    // Rear body under the saddle, and the saddle.
    profile([[-0.08, 0.3], [-0.06, 0.42], [-0.12, 0.79], [-0.72, 0.8], [-0.8, 0.66], [-0.66, 0.42], [-0.3, 0.34]], 0.36, BODY, 0, 0.025),
    profile([[-0.1, 0.79], [-0.74, 0.79], [-0.77, 0.83], [-0.7, 0.87], [-0.16, 0.87], [-0.08, 0.83]], 0.3, DARK, 0, 0.03),
    // Rear fender over the back wheel.
    profile([[-0.5, 0.44], [-0.68, 0.48], [-0.86, 0.42], [-0.86, 0.36], [-0.8, 0.38], [-0.66, 0.43], [-0.52, 0.4]], 0.14, BODY, 0, 0.015),
    // Rear rack and backrest.
    ...mirrored((s) => beam([s * 0.13, 0.86, -0.6], [s * 0.13, 0.9, -0.86], 0.02, 0.02, CHROME)),
    beam([-0.13, 0.9, -0.86], [0.13, 0.9, -0.86], 0.02, 0.02, CHROME),
    ...mirrored((s) => beam([s * 0.1, 0.9, -0.84], [s * 0.1, 1.06, -0.88], 0.02, 0.02, CHROME)),
    box(0.26, 0.13, 0.05, DARK, 0, 1.06, -0.88),
    // Tail lamp, plate.
    box(0.2, 0.06, 0.03, TAIL, 0, 0.73, -0.8),
    box(0.15, 0.1, 0.012, '#e9efe7', 0, 0.55, -0.82),
  ];
  return merge(parts);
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

const LIVERY = '#14866d';

/**
 * 12 m city bus, nose along +z: a white body with rounded roof edges over a
 * green skirt, side windows divided by white pillars, a deep windscreen
 * under the orange LED route sign, doors on the right (kerb) side with dark
 * frames, a destination sign by the front door, rabbit-ear mirrors, wheel
 * arches, battery and air-con pods on the roof, lamps and bumpers.
 */
function busGeometry(wheels: boolean): THREE.BufferGeometry {
  const L = 12, H = 3.0, Wd = 2.5, r = 0.3, floor = 0.42;
  const shape = new THREE.Shape();
  shape.moveTo(-Wd / 2, floor);
  shape.lineTo(Wd / 2, floor);
  shape.lineTo(Wd / 2, H - r);
  shape.quadraticCurveTo(Wd / 2, H, Wd / 2 - r, H);
  shape.lineTo(-Wd / 2 + r, H);
  shape.quadraticCurveTo(-Wd / 2, H, -Wd / 2, H - r);
  shape.closePath();
  const shell = new THREE.ExtrudeGeometry(shape, { depth: L, bevelEnabled: false, curveSegments: 4 });
  const parts: THREE.BufferGeometry[] = [
    part(shell, BODY, 0, 0, -L / 2),
    box(2.53, 0.55, 12.02, LIVERY, 0, 0.73, 0),
    box(2.54, 0.06, 12.02, '#0f5f4e', 0, 1.03, 0),
    // Window band, windscreen and rear window.
    box(2.54, 1.05, 9.6, GLASS, 0, 1.95, -0.7),
    box(2.32, 1.75, 0.06, GLASS, 0, 1.75, 6.0),
    box(2.1, 0.8, 0.06, GLASS, 0, 2.15, -6.0),
    box(2.0, 0.5, 0.05, TRIM, 0, 1.05, -6.01),
    // Route sign over the windscreen, a destination sign by the front door.
    box(1.9, 0.26, 0.06, LED, 0, 2.76, 6.02),
    box(0.04, 0.22, 1.2, LED, -1.275, 2.6, 3.9),
    // Roof pods.
    box(1.7, 0.32, 3.4, BODY, 0, 3.14, 0.6),
    box(1.5, 0.04, 3.0, TRIM, 0, 3.31, 0.6),
    box(1.5, 0.28, 2.2, TRIM, 0, 3.12, -3.6),
    // Lamps and bumpers.
    box(0.42, 0.16, 0.06, LIGHT, 0.85, 0.78, 6.02),
    box(0.42, 0.16, 0.06, LIGHT, -0.85, 0.78, 6.02),
    box(0.3, 0.06, 0.04, DRL, 0.85, 0.9, 6.02),
    box(0.3, 0.06, 0.04, DRL, -0.85, 0.9, 6.02),
    box(0.3, 0.3, 0.06, TAIL, 0.95, 1.0, -6.02),
    box(0.3, 0.3, 0.06, TAIL, -0.95, 1.0, -6.02),
    box(2.52, 0.28, 0.16, TRIM, 0, 0.5, 6.0),
    box(2.52, 0.28, 0.16, TRIM, 0, 0.5, -6.0),
    // The big new-energy vehicles' yellow-and-green plates, lettered.
    box(0.5, 0.16, 0.03, PLATE_EDGE, 0, 0.5, 6.09),
    plateFace(0.46, 0.13, 0.02, plateCode(PLATE_STYLE.big), 0, 0.5, 6.1),
    box(0.5, 0.16, 0.03, PLATE_EDGE, 0, 0.5, -6.09),
    plateFace(0.46, 0.13, 0.02, plateCode(PLATE_STYLE.big)).rotateY(Math.PI).translate(0, 0.5, -6.1),
    // Wipers.
    beam([-0.9, 0.98, 6.04], [0.05, 1.5, 6.04], 0.03, 0.03, DARK),
    beam([0.15, 0.98, 6.04], [1.0, 1.5, 6.04], 0.03, 0.03, DARK),
  ];
  // Pillars between the side windows.
  for (let z = -5.3; z <= 3.9; z += 1.15) {
    for (const s of [1, -1]) {
      if (s < 0 && ((z > -1.2 && z < 0.4) || z > 3.4)) continue;
      parts.push(box(0.03, 1.05, 0.1, BODY, s * 1.273, 1.95, z));
    }
  }
  // Doors on the right (-x, with the nose along +z) in their dark frames.
  for (const [z, w] of [[4.9, 1.1], [-0.4, 1.3]] as const) {
    parts.push(box(0.04, 2.25, w + 0.12, DARK, -1.262, 1.55, z));
    parts.push(box(0.05, 2.15, w, GLASS, -1.27, 1.55, z));
    parts.push(box(0.055, 2.15, 0.04, DARK, -1.275, 1.55, z));
  }
  // Rabbit-ear mirrors reaching forward from the front corners.
  parts.push(...mirrored((s) => [
    beam([s * 1.2, 2.7, 5.9], [s * 1.45, 2.65, 6.35], 0.05, 0.05, DARK),
    box(0.1, 0.42, 0.22, DARK, s * 1.47, 2.38, 6.38),
  ]));
  if (wheels) parts.push(...placedWheels(VehicleType.Bus));
  for (const x of [1.05, -1.05]) {
    for (const z of [3.9, -3.4]) {
      parts.push(box(0.06, 0.12, 1.3, DARK, Math.sign(x) * 1.265, 1.05, z));
    }
  }
  return merge(parts);
}

function busCoarse(): THREE.BufferGeometry {
  const parts = [
    box(2.5, 2.6, 12, BODY, 0, 1.72, 0),
    box(2.53, 0.55, 12.02, LIVERY, 0, 0.73, 0),
    box(2.54, 1.05, 9.6, GLASS, 0, 1.95, -0.7),
    box(2.3, 1.6, 0.06, GLASS, 0, 1.78, 6.0),
    box(1.9, 0.26, 0.06, LED, 0, 2.76, 6.02),
  ];
  for (const x of [1.05, -1.05]) for (const z of [3.9, -3.4]) parts.push(part(new THREE.CylinderGeometry(0.5, 0.5, 0.32, 8).rotateZ(Math.PI / 2), RUBBER, x, 0.5, z));
  return merge(parts);
}


// ---------- shared bike ----------

/**
 * Shared bike dimensions: wheel centres, the bottom bracket, crank length, how far out the pedals
 * are (their middles), saddle (its middle, and how far its top is above that) and grips (nose
 * along +z). The saddle is set for a rider of average height (figures.ts pedalPose): the leg not
 * quite straight at the bottom of the stroke. `gear`: turns of the cranks for one of the back wheel
 * (a single low gear: about 3.8 m a turn of the pedals, some 70 a minute at 16 km/h). `ready`: the
 * crank angle a rider stops with (the right pedal up and forward, to push off on; figures.ts pedalPose).
 */
export const BIKE = {
  wheel: 0.3, front: 0.55, rear: -0.52, bb: [0.27, -0.05] as const, crank: 0.16, pedalX: 0.14,
  saddle: [0.83, -0.27] as const, saddleTop: 0.035, grip: [1.0, 0.26] as const, gripX: 0.27, gear: 0.5, ready: Math.PI - 0.6,
};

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
    const wheels = wheelSpots(VehicleType.Car, model).map((w) => wheelGeometry(VehicleType.Car).clone().scale(w.k ?? 1, w.k ?? 1, w.k ?? 1).translate(w.x, w.y, w.z));
    g = merge([withPlates(car.body, green), ...wheels]);
    parkedCars.set(key, g);
  }
  return g;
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
  [VehicleType.Bus]: [spot(1.05, 0.5, 3.9, true), spot(-1.05, 0.5, 3.9, true), spot(1.05, 0.5, -3.4, false), spot(-1.05, 0.5, -3.4, false)],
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
    case VehicleType.Car: {
      // Five-spoke alloys, as on most saloons in town: bright spokes against the dark behind them, a hub cap.
      const R = CAR_WHEEL, W = 0.22;
      parts.push(disc(R, W, RUBBER, 14), disc(R * 0.66, W + 0.01, DARK, 12));
      parts.push(...spokes(5, R * 0.64, W + 0.03, 0.05, RIM, 0));
      parts.push(disc(R * 0.17, W + 0.04, TRIM, 8));
      break;
    }
    case VehicleType.Bus: {
      // Steel wheels: a painted disc with a ring of holes, a dark hub.
      const R = 0.5, W = 0.32;
      parts.push(disc(R, W, RUBBER, 14), disc(R * 0.64, W + 0.01, RIM, 12));
      parts.push(...Array.from({ length: 6 }, (_, k) => {
        const a = (k / 6) * Math.PI * 2;
        return box(W + 0.03, 0.08, 0.08, DARK, 0, Math.sin(a) * R * 0.46, Math.cos(a) * R * 0.46);
      }));
      parts.push(disc(R * 0.26, W + 0.04, DARK, 8));
      break;
    }
    case VehicleType.Ebike: {
      // Cast alloy rims with five spokes.
      const R = 0.23, W = 0.095;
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

/** One of a vehicle's wheels, the axle along x through the origin (placed and turned at WHEELS). */
export function wheelGeometry(type: VehicleType): THREE.BufferGeometry {
  let g = wheelCache.get(type);
  if (!g) wheelCache.set(type, (g = buildWheel(type)));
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
  const c = (cache[k] ??= { [VehicleType.Car]: wheels ? parkedCarGeometry(0, false) : carGeometry(0).body, [VehicleType.Ebike]: ebikeGeometry(wheels), [VehicleType.Bus]: busGeometry(wheels), [VehicleType.Bike]: bikeGeometry(true, wheels) });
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
  coarse ??= { [VehicleType.Car]: carGeometry(0).far, [VehicleType.Ebike]: ebikeCoarse(), [VehicleType.Bus]: busCoarse(), [VehicleType.Bike]: bikeCoarse() };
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
 * splashes of road dirt thrown up from the wheels.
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
 * hazards; + 4 reversing), w the plates: -1 as the geometry has them (the number from a parked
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
}

export const newWreckLook = (): WreckLook => ({
  look: new THREE.Vector4(0, 0, 0, 0),
  // No panels to lose: nothing is ever inside these.
  shape: new THREE.Vector4(0, 0, 100, 0),
  doors: new THREE.Vector4(0, 0, 0, 100),
  panes: new THREE.Vector4(0, 0, 0, 0),
  panesB: new THREE.Vector4(0, 0, 0, 0),
});

/**
 * Material for vehicle geometry: the paint (the instance colour, or `paint`
 * for a single vehicle) tints only the painted panels, so lamps, glass,
 * chrome and plates keep their own colours on a black or red car.
 *
 * Over that, painted wear in the San Andreas manner (docs/art-style.html): bodies a shade lighter
 * up top and darker at the sills, grime and rain streaks, road dirt splashed up the lower body,
 * glass that shows a sky reflection with a diagonal glint instead of flat black, dusty tyres.
 * The vehicles' paint keeps a little gloss: the only shiny material in the game.
 *
 * The lamps (parts.ts KIND) light up as the vehicle's Lamps say: `lamps` for a single vehicle, or
 * per instance from the attribute aLamp with `instanced` (traffic). They are brighter at night.
 *
 * `wreck` (a single vehicle): its panels gone and its burns (WreckLook). It is drawn two-sided, so
 * where a door or the bonnet has come off the inside of the body shows, dark.
 */
export function vehicleMaterial(paint?: THREE.Color, { lamps, instanced = false, dents, wreck }: { lamps?: Lamps; instanced?: boolean; dents?: THREE.Vector4[]; wreck?: WreckLook } = {}): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.12, side: wreck ? THREE.DoubleSide : THREE.FrontSide });
  if (wreck) material.defines = { WRECK: '' };
  // Crash dents: a single vehicle's own (up to MAX_DENTS), or traffic's one per car from aDent.
  const uDent = { value: dents ?? Array.from({ length: MAX_DENTS }, () => new THREE.Vector4(0, 0, 0, 0)) };
  const uPaint = { value: paint ? paint.clone() : new THREE.Color(1, 1, 1) };
  const uGrime = { value: grimeTexture() };
  const uLamp = { value: lamps ?? new THREE.Vector4(0, 0, 0, -1) };
  const uPlates = { value: plateAtlas() };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPlates = uPlates;
    shader.uniforms.uPaint = uPaint;
    shader.uniforms.uGrime = uGrime;
    shader.uniforms.uLamp = uLamp;
    shader.uniforms.uNight = NIGHT;
    shader.uniforms.uTime = VEHICLE_TIME;
    shader.uniforms.uDent = uDent;
    if (wreck) {
      shader.uniforms.uLook = { value: wreck.look };
      shader.uniforms.uShape = { value: wreck.shape };
      shader.uniforms.uDoorZ = { value: wreck.doors };
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        ${instanced ? 'attribute vec4 aDent;' : `uniform vec4 uDent[${MAX_DENTS}];`}
        ${DENT_GLSL}
        attribute float aPaint;
        attribute float aKind;
        attribute float aHy;
        ${instanced ? 'attribute vec4 aLamp;' : 'uniform vec4 uLamp;'}
        uniform vec3 uPaint;
        varying vec3 vObj;
        varying vec3 vObjN;
        varying float vKind;
        varying float vHy;
        varying vec4 vLamp;
        varying float vPlate;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${instanced ? 'transformed += dentOf(position, aDent);' : `for (int i = 0; i < ${MAX_DENTS}; i++) transformed += dentOf(position, uDent[i]);`}
        vObj = position; vObjN = normal; vKind = aKind; vHy = aHy; vLamp = ${instanced ? 'aLamp' : 'uLamp'};
        // The plate's number: the vehicle's own, or a parked car's from its place in the batch.
        vPlate = 0.0;
        #ifdef USE_BATCHING
          vPlate = mod(getIndirectIndex(gl_DrawID) * 37.0 + 11.0, 251.0);
        #endif
        if (vLamp.w > -0.5) vPlate = floor(vLamp.w / 4.0 + 0.01);
        // A tailpipe on a car with green plates (new energy, ISSUES V19): none, its triangles shrunk to nothing.
        if (aKind > 11.5 && aKind < 12.5 && vLamp.w > -0.5 && abs(mod(floor(vLamp.w + 0.01), 4.0) - 1.0) < 0.5) transformed = vec3(0.0);`)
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
      .replace('#include <common>', '#include <common>\nuniform sampler2D uGrime;\nuniform sampler2D uPlates;\nuniform float uNight;\nuniform float uTime;\nvarying vec3 vObj;\nvarying vec3 vObjN;\nvarying float vKind;\nvarying float vHy;\nvarying vec4 vLamp;\nvarying float vPlate;\n#ifdef WRECK\nuniform vec4 uLook;\nuniform vec4 uShape;\nuniform vec4 uDoorZ;\n#endif\n' + PLATE_GLSL)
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
          if (lost > 0.5) {
            vec3 o = vObj;
            if (mod(lost, 2.0) > 0.5 && o.z > uDoorZ.w + 0.02 && o.y > uShape.z - 0.3 && abs(o.x) < uShape.x - 0.06 && vObjN.y > 0.3) discard;
            if (abs(o.x) > uShape.x - 0.13 && o.y > uShape.y - 0.02 && o.y < uShape.w - 0.04) {
              float fb = o.x > 0.0 ? 2.0 : 8.0;
              float fz = o.y > uShape.z ? uDoorZ.z + 0.14 : uDoorZ.z;
              bool fd = o.z > uDoorZ.y && o.z < fz && mod(floor(lost / fb), 2.0) > 0.5;
              bool rd = o.z > uDoorZ.x && o.z < uDoorZ.y && mod(floor(lost / (fb * 2.0)), 2.0) > 0.5;
              if (fd || rd) discard;
            }
          }
          // Drawn both sides for the hollow left behind; the glasshouse has its own lining.
          if (!gl_FrontFacing && vObj.y > uShape.z + 0.03) discard;
        }
        #endif
        // Project the grime onto the body from the side, the front or above, whichever it faces.
        vec3 an = abs(vObjN);
        vec2 puv = an.x > max(an.y, an.z) ? vObj.zy : (an.z > an.y ? vObj.xy : vObj.xz);
        vec4 wear = texture2D(uGrime, puv * 0.45);
        float low = 1.0 - smoothstep(0.06, 0.5, vHy);
        float kind = floor(vKind + 0.5);
        if (kind < 1.5 || kind > 11.5) {
          // Paint and trim (the tailpipe too): the light painted on (lighter up top, darker at the sills), grime, road dirt.
          diffuseColor.rgb *= mix(0.8, 1.05, smoothstep(0.08, 0.8, vHy));
          diffuseColor.rgb *= mix(1.0, wear.r * 2.0, kind > 0.5 && kind < 1.5 ? 0.5 : 0.3);
          // Road dirt: a dusty film, which shows far less on dark paint than the full brown it was
          // (ISSUES V11): thinner, and greyer, the darker the paint.
          float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          float dark = 1.0 - smoothstep(0.02, 0.35, lum);
          vec3 dirt = mix(vec3(0.26, 0.23, 0.2), vec3(0.11, 0.105, 0.1), dark);
          diffuseColor.rgb = mix(diffuseColor.rgb, dirt, low * wear.g * mix(0.75, 0.4, dark));
        } else if (kind < 2.5) {
          // Glass: the sky reflected, light at the top fading to dark, a diagonal glint.
          float up = clamp(vObjN.y * 0.7 + 0.3, 0.0, 1.0);
          float t = clamp(smoothstep(0.45, 1.0, vHy) * 0.75 + up * 0.5, 0.0, 1.0);
          vec3 sky = mix(vec3(0.05, 0.065, 0.08), vec3(0.42, 0.5, 0.57), t * t);
          float band = abs(fract((vObj.x + vObj.z) * 0.55 + vObj.y * 0.9) - 0.5);
          sky += vec3(0.16) * (1.0 - smoothstep(0.04, 0.09, band)) * t;
          diffuseColor.rgb = sky * mix(0.9, 1.1, wear.r);
        } else if (kind < 3.5) {
          // Tyres: grey road dust, more towards the tread.
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.19, 0.18), 0.35 * wear.g + 0.1);
        } else if (kind > 10.5 && kind < 11.5) {
          // Number plates, lettered (blue, or green on a new-energy car), and words painted on: the
          // vertex colour says where on the plate (r, g) and which kind (b).
          float code = floor(vColor.b * 64.0 + 0.5);
          float choose = vLamp.w > -0.5 ? mod(floor(vLamp.w + 0.01), 4.0) : 2.0;
          diffuseColor.rgb = texture2D(uPlates, plateUv(vColor.rg, code, vPlate, choose)).rgb;
          // A painted word wears with the panel it's on.
          if (code > 47.5) diffuseColor.rgb *= mix(0.8, 1.05, smoothstep(0.08, 0.8, vHy)) * mix(1.0, wear.r * 2.0, 0.3);
        }
        #ifdef WRECK
        // The inside of the body, where a panel has gone: bare dark metal.
        if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.075, 0.072, 0.068) * mix(1.0, wear.r * 2.0, 0.4);
        // Burnt out: the paint, trim and tyres gone to black, with rust-brown ash in the blotches.
        if (uLook.y > 0.0) {
          float ash = smoothstep(0.45, 0.8, wear.r);
          vec3 charred = mix(vec3(0.035, 0.033, 0.03), vec3(0.19, 0.11, 0.06), ash * 0.7) * mix(0.75, 1.25, wear.g);
          diffuseColor.rgb = mix(diffuseColor.rgb, charred, uLook.y);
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
          if (k > 3.5 && k < 4.5) glow = step(0.75, lights) * mix(0.7, 1.8, uNight);
          else if (k > 7.5 && k < 8.5) glow = step(0.25, lights) * mix(0.8, 1.4, uNight);
          else if (k > 4.5 && k < 5.5) glow = max(step(0.75, lights) * mix(0.25, 0.6, uNight), vLamp.y * 1.4);
          else if (k > 5.5 && k < 6.5) {
            float side = vObj.x > 0.0 ? 1.0 : 2.0;
            glow = (code > 2.5 || abs(code - side) < 0.5) ? step(0.5, fract(uTime * 1.5)) * 1.6 : 0.0;
          }
          else if (k > 6.5 && k < 7.5) glow = step(3.5, vLamp.z) * 1.4;
          else if (k > 9.5 && k < 10.5) glow = mix(0.25, 1.0, uNight);
          // The rear plate's little lamp, with the lights on after dark.
          else if (k > 10.5 && k < 11.5 && vObj.z < 0.0 && vColor.b < 0.74) glow = step(0.75, lights) * 0.45 * uNight;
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
        roughnessFactor = rk > 1.5 && rk < 2.5 ? 0.12 : rk > 2.5 && rk < 3.5 ? 0.9 : rk > 0.5 && rk < 1.5 ? 0.34 + 0.4 * low * wear.g : rk > 8.5 && rk < 9.5 ? 0.9 : 0.6;
        #ifdef WRECK
        roughnessFactor = mix(roughnessFactor, 0.95, uLook.y);
        if (!gl_FrontFacing) roughnessFactor = 0.9;
        #endif`,
      );
  };
  material.customProgramCacheKey = () => (instanced ? 'vehicle-paint-worn-lamps-plates' : wreck ? 'vehicle-paint-worn-plates-wreck' : 'vehicle-paint-worn-plates');
  material.userData.paint = uPaint;
  material.userData.lamps = uLamp;
  material.userData.dents = uDent;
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
 * Car windows to see through: the sky reflected (lighter at the top and at a glancing angle, where
 * glass mirrors most), and the cabin and the driver behind it; a little glint from the sun.
 * `wreck` (a single car): its windows cracked (a star in the windscreen, whiter and harder to see
 * through) or gone (WreckLook panes).
 */
export function vehicleGlassMaterial({ instanced = false, dents, wreck }: { instanced?: boolean; dents?: THREE.Vector4[]; wreck?: WreckLook } = {}): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, roughness: 0.08, metalness: 0.0, depthWrite: false });
  if (wreck) material.defines = { WRECK: '' };
  // The windows go in with the dents round them (vehicleMaterial).
  const uDent = { value: dents ?? Array.from({ length: MAX_DENTS }, () => new THREE.Vector4(0, 0, 0, 0)) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDent = uDent;
    if (wreck) {
      shader.uniforms.uPanes = { value: wreck.panes };
      shader.uniforms.uPanesB = { value: wreck.panesB };
      shader.uniforms.uShape = { value: wreck.shape };
      shader.uniforms.uDoorZ = { value: wreck.doors };
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float aHy;\nvarying float vHy;\nvarying vec3 vGlassObj;\nvarying vec3 vGlassN;\n${instanced ? 'attribute vec4 aDent;' : `uniform vec4 uDent[${MAX_DENTS}];`}\n${DENT_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvHy = aHy;\nvGlassObj = position;\nvGlassN = normal;\n${instanced ? 'transformed += dentOf(position, aDent);' : `for (int i = 0; i < ${MAX_DENTS}; i++) transformed += dentOf(position, uDent[i]);`}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vHy;\nvarying vec3 vGlassObj;\nvarying vec3 vGlassN;\n#ifdef WRECK\nuniform vec4 uPanes;\nuniform vec4 uPanesB;\nuniform vec4 uShape;\nuniform vec4 uDoorZ;\n${CRACK_GLSL}\n#endif`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        #ifdef WRECK
        // Which window this is: the sides by the door they're in, else the windscreen or the rear window.
        vec3 go = vGlassObj;
        bool sideways = abs(vGlassN.x) > 0.5;
        bool frontPane = go.z > uDoorZ.y;
        float pane = sideways ? (go.x > 0.0 ? (frontPane ? uPanes.z : uPanes.w) : (frontPane ? uPanesB.x : uPanesB.y)) : (go.z > 0.0 ? uPanes.x : uPanes.y);
        if (pane > 1.5) discard;
        #endif
        float facing = abs(dot(normalize(vNormal), normalize(vViewPosition)));
        float fres = pow(1.0 - facing, 2.0);
        float up = clamp(normalize(vNormal).y * 0.5 + 0.5, 0.0, 1.0);
        diffuseColor.rgb = mix(vec3(0.07, 0.09, 0.11), vec3(0.45, 0.53, 0.6), clamp(vHy * 0.6 + up * 0.3 + fres * 0.5, 0.0, 1.0));
        diffuseColor.a = mix(0.32, 0.9, fres);
        #ifdef WRECK
        if (pane > 0.5) {
          // Cracked: the star where it was struck, the rest of the pane gone milky.
          float mid = mix(uShape.z, uShape.w, 0.45);
          vec2 q = sideways ? go.zy : go.xy;
          vec2 c = sideways ? vec2(frontPane ? (uDoorZ.y + uDoorZ.z) * 0.5 : uDoorZ.y - 0.4, mid) : vec2(go.z > 0.0 ? 0.3 : -0.2, mid);
          float k = crackAt(q, c);
          diffuseColor.rgb = mix(diffuseColor.rgb + 0.06, vec3(0.86, 0.88, 0.9), k);
          diffuseColor.a = max(diffuseColor.a, mix(0.5, 0.95, k));
        }
        #endif`,
      );
  };
  material.customProgramCacheKey = () => (instanced ? 'vehicle-glass-dent1' : wreck ? 'vehicle-glass-wreck' : 'vehicle-glass');
  return material;
}
