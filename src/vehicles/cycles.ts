import * as THREE from 'three';
import {
  BIKE, CENTRE_TOP, VehicleType, WHEELS, bikeCranksGeometry, centreStandPart, ebikeGeometry, ownBikeGeometry, riddenBikeGeometry, vehicleGeometry, vehicleGeometryFar, wheelGeometry,
  type WheelSpot,
} from './models';
import { AMBER, BODY, CHROME, DARK, DRL, GLASS, KIND, LIGHT, RIM, RUBBER, TAIL, TRIM, beam, box, merge, mirrored, part, profile } from './parts';

// The kinds of two-wheeler beyond the first of each (ISSUES V21): besides the step-through e-bike,
// the 新国标 e-bikes (a thin frame, pedals, a basket, a rack) and the rounded scooters with an LED
// ring for a lamp (docs/art-style.html 新国标小电驴、圆润踏板车), the electric kick scooters and the
// self-balancing scooters young people ride in the evenings (B27); besides the shared bike, an
// ordinary town bicycle, seen about the sights. A Vehicle's `variant` (0 the first) says which.
//
// The e-bikes are built round the same saddle, bars and footboard as the first (so a rider sits
// any of them as ridePose has it), the bicycle on the shared bike's numbers (BIKE: wheels, bottom
// bracket, saddle, grips: pedalPose and the turning cranks fit it as they are). The kick scooter
// and the balance scooter are stood on (figures.ts standPose).

/** How a rider is on it. */
export type Ride = 'sit' | 'pedal' | 'kick' | 'board';

export interface CycleKind {
  id: string;
  name: string;
  ride: Ride;
  /** Paints it comes in. */
  colors: string[];
  /** Its wheels (the first kind's: the type's WHEELS). */
  wheels: WheelSpot[];
  /** The player riding it: flat out (m/s), pull (m/s²), mass (a car 1), half width and length. */
  top: number;
  accel: number;
  mass: number;
  hw: number;
  hl: number;
  /** In traffic: its share of its type, and how fast it goes against the first kind. */
  weight: number;
  pace: number;
  /** Only about the sights (TOUR). */
  scenic?: boolean;
  /** Stood on: the deck's height, the grips (x either side, y, z; none on a balance scooter), the feet (x, z each). */
  deck?: number;
  grips?: [number, number, number] | null;
  feet?: [[number, number], [number, number]];
  /** Its delivery box can go on the rack (the e-bikes with a seat). */
  rack?: boolean;
}

const spot = (x: number, y: number, z: number, steer: boolean): WheelSpot => ({ x, y, z, r: y, steer });

/** Each two-wheeled type's kinds, in the order of their variant number. */
export const CYCLES: Record<number, CycleKind[]> = {
  [VehicleType.Ebike]: [
    { id: 'scooter', name: '踏板电动车', ride: 'sit', colors: ['#f0f0ee', '#1e1f22', '#b3232a', '#2d5aa0', '#e7d9b8', '#8fbf9f', '#f2b8c6', '#9aa0a6'], wheels: WHEELS[VehicleType.Ebike], top: 12.5, accel: 6, mass: 0.15, hw: 0.25, hl: 0.85, weight: 0.45, pace: 1, rack: true },
    { id: 'gb', name: '新国标小电驴', ride: 'sit', colors: ['#f2f2ef', '#2b2d31', '#c23a35', '#3a6fb2', '#9ab8a2', '#e8c9a0'], wheels: WHEELS[VehicleType.Ebike], top: 7, accel: 4.5, mass: 0.12, hw: 0.24, hl: 0.82, weight: 0.33, pace: 0.9, rack: true },
    { id: 'round', name: '圆润踏板车', ride: 'sit', colors: ['#8d9399', '#b0453c', '#e9e7e2', '#3c3f44', '#c9b79a'], wheels: WHEELS[VehicleType.Ebike], top: 12, accel: 6, mass: 0.15, hw: 0.26, hl: 0.85, weight: 0.22, pace: 1, rack: true },
    {
      id: 'kick', name: '电动滑板车', ride: 'kick', colors: ['#2a2c30', '#e9e9e6', '#4d5560', '#2a2c30'], wheels: [spot(0, 0.11, 0.44, true), spot(0, 0.11, -0.44, false)],
      top: 6.5, accel: 2.6, mass: 0.1, hw: 0.2, hl: 0.58, weight: 0, pace: 0.85, deck: 0.13, grips: [0.24, 1.0, 0.34], feet: [[0.04, 0.08], [-0.05, -0.2]],
    },
    {
      id: 'board', name: '平衡车', ride: 'board', colors: ['#2a2c30', '#f2f2ef', '#3d434a'], wheels: [spot(0.27, 0.2, 0, false), spot(-0.27, 0.2, 0, false)],
      top: 4.6, accel: 2.2, mass: 0.09, hw: 0.36, hl: 0.3, weight: 0, pace: 0.65, deck: 0.18, grips: null, feet: [[0.12, 0.0], [-0.12, 0.0]],
    },
  ],
  [VehicleType.Bike]: [
    { id: 'shared', name: '共享单车', ride: 'pedal', colors: ['#f2c21b', '#f2c21b', '#2d7fd2', '#36b37e'], wheels: WHEELS[VehicleType.Bike], top: 6.5, accel: 1.7, mass: 0.1, hw: 0.3, hl: 0.9, weight: 1, pace: 1 },
    { id: 'city', name: '自行车', ride: 'pedal', colors: ['#1d1e20', '#2c4a3b', '#6b1f24', '#3a4f6e', '#d9d4c7'], wheels: WHEELS[VehicleType.Bike], top: 7, accel: 1.9, mass: 0.1, hw: 0.3, hl: 0.9, weight: 0, pace: 1.05, scenic: true },
  ],
};

/** A two-wheeler's kind (its type's first for any other). */
export const cycleKind = (type: VehicleType, variant = 0): CycleKind => {
  const list = CYCLES[type] ?? CYCLES[VehicleType.Ebike];
  return list[variant] ?? list[0];
};

const cache = new Map<string, THREE.BufferGeometry>();
const cached = (key: string, make: () => THREE.BufferGeometry) => {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = make()));
  return g;
};

/** A wheel of variant v of type t, axle along x through the origin. */
export function cycleWheel(type: VehicleType, variant = 0): THREE.BufferGeometry {
  if (!variant) return wheelGeometry(type);
  return cached(`w${type}:${variant}`, () => {
    const id = cycleKind(type, variant).id;
    if (id === 'kick') {
      // A small solid wheel, a dark hub.
      return merge([part(new THREE.TorusGeometry(0.085, 0.026, 6, 14).rotateY(Math.PI / 2), RUBBER), part(new THREE.CylinderGeometry(0.065, 0.065, 0.04, 10).rotateZ(Math.PI / 2), '#3a3c40')]);
    }
    if (id === 'board') {
      // A fat tyre round a painted hub.
      return merge([part(new THREE.TorusGeometry(0.15, 0.05, 6, 16).rotateY(Math.PI / 2), RUBBER), part(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 12).rotateZ(Math.PI / 2), '#7d838a', 0, 0, 0, KIND.rim)]);
    }
    if (id === 'city') {
      // A spoked wheel: tyre, polished rim, twenty spokes, the hub.
      const R = BIKE.wheel, parts = [part(new THREE.TorusGeometry(R - 0.022, 0.022, 5, 20).rotateY(Math.PI / 2), RUBBER), part(new THREE.TorusGeometry(R - 0.048, 0.008, 3, 20).rotateY(Math.PI / 2), RIM, 0, 0, 0, KIND.rim)];
      for (let k = 0; k < 20; k++) {
        const a = (k / 20) * Math.PI * 2, x = (k % 2 ? 1 : -1) * 0.025;
        parts.push(beam([x, 0, 0], [0, Math.sin(a) * (R - 0.05), Math.cos(a) * (R - 0.05)], 0.003, 0.003, '#b9bdc2', KIND.rim));
      }
      parts.push(part(new THREE.CylinderGeometry(0.025, 0.025, 0.1, 8).rotateZ(Math.PI / 2), '#9b9ea2'));
      const g = merge(parts);
      (g.getAttribute('aHy').array as Float32Array).fill(0.12);
      return g;
    }
    return wheelGeometry(type);
  });
}

/** Variant v's wheels in place. */
const placed = (type: VehicleType, variant: number) => cycleKind(type, variant).wheels.map((w) => cycleWheel(type, variant).clone().translate(w.x, w.y, w.z));

/**
 * A two-wheeler of type t, variant v: `ridden` without its wheels (they turn on their own) or
 * standing with them, and (a bicycle) without its cranks (`own`: the player's, whose cranks and
 * kickstand turn on their own).
 */
export function cycleGeometry(type: VehicleType, variant = 0, wheels = true, own = false): THREE.BufferGeometry {
  if (!variant) {
    if (type === VehicleType.Bike) return own ? ownBikeGeometry() : wheels ? vehicleGeometry(type, true) : riddenBikeGeometry(false);
    return own ? cached('g-own-scooter', () => ebikeGeometry(false, 'none')) : vehicleGeometry(type, wheels);
  }
  return cached(`g${type}:${variant}:${wheels ? 1 : 0}:${own ? 1 : 0}`, () => {
    const id = cycleKind(type, variant).id;
    const parts = id === 'gb' ? gbEbike() : id === 'round' ? roundEbike() : id === 'kick' ? kickScooter() : id === 'board' ? balanceScooter() : cityBike(!own && wheels);
    // An e-bike's centre stand: down standing, up ridden; the player's turns as a part of its own (ISSUES V33).
    const top = centreTopOf(type, variant);
    if (top !== null && !own) parts.push(centreStandPart(top, wheels ? 'down' : 'up'));
    if (wheels) parts.push(...placed(type, variant));
    return merge(parts);
  });
}

/** The pivot height of the centre stand an e-bike of variant v stands on (models.ts centreStand), or null: none (a kick scooter, a balance board, a bicycle). */
export function centreTopOf(type: VehicleType, variant = 0): number | null {
  if (type !== VehicleType.Ebike) return null;
  const id = cycleKind(type, variant).id;
  return id === 'gb' ? CENTRE_TOP.gb : id === 'scooter' || id === 'round' ? CENTRE_TOP.low : null;
}

/** Variant v afar: a few boxes. */
export function cycleFar(type: VehicleType, variant = 0): THREE.BufferGeometry {
  if (!variant) return vehicleGeometryFar(type);
  return cached(`f${type}:${variant}`, () => {
    const id = cycleKind(type, variant).id;
    const k = cycleKind(type, variant);
    const parts = k.wheels.map((w) => part(new THREE.CylinderGeometry(w.r, w.r, 0.06, 8).rotateZ(Math.PI / 2), RUBBER, w.x, w.y, w.z));
    if (id === 'kick') parts.push(box(0.16, 0.05, 0.62, BODY, 0, 0.12, -0.05), beam([0, 0.12, 0.38], [0, 1.0, 0.33], 0.05, 0.05, DARK));
    else if (id === 'board') parts.push(box(0.5, 0.12, 0.24, BODY, 0, 0.22, 0), beam([0, 0.25, 0], [0, 0.62, 0.02], 0.06, 0.06, DARK));
    else if (id === 'city') parts.push(beam([0, 0.86, 0.38], [0, 0.82, -0.2], 0.04, 0.04, BODY), beam([0, 0.86, 0.38], [0, 0.27, -0.05], 0.04, 0.04, BODY), beam([0, 0.3, BIKE.rear], [0, 0.82, -0.2], 0.04, 0.04, BODY), box(0.56, 0.04, 0.04, DARK, 0, 1.0, 0.3));
    else parts.push(box(0.34, 0.1, 0.6, BODY, 0, 0.32, 0.05), box(0.36, 0.38, 0.6, BODY, 0, 0.58, -0.4), box(0.3, 0.08, 0.6, DARK, 0, 0.83, -0.42), box(0.36, 0.7, 0.14, BODY, 0, 0.72, 0.42), box(0.62, 0.05, 0.05, TRIM, 0, 1.16, 0.4));
    return merge(parts);
  });
}

/** The cranks on the town bicycle (as the shared bike's: they turn about the bottom bracket). */
export const cityCranks = bikeCranksGeometry;

/**
 * 新国标 e-bike: a thin painted frame from the head down under the footboard and back up under the
 * saddle, a battery box under it, pedals on a short crank, a wire basket on the front, a rack and a
 * short pillion seat behind; the saddle, bars and footboard where the step-through's are.
 */
function gbEbike(): THREE.BufferGeometry[] {
  const steel = '#80868c';
  return [
    ...mirrored((s) => beam([s * 0.06, 0.24, 0.6], [s * 0.045, 0.78, 0.45], 0.03, 0.03, steel)),
    beam([0, 0.98, 0.42], [0, 0.82, 0.46], 0.05, 0.05, BODY),
    beam([0, 0.82, 0.46], [0, 0.32, 0.18], 0.06, 0.06, BODY),
    beam([0, 0.32, 0.18], [0, 0.3, -0.2], 0.06, 0.06, BODY),
    beam([0, 0.3, -0.2], [0, 0.72, -0.42], 0.06, 0.06, BODY),
    ...mirrored((s) => beam([s * 0.07, 0.3, -0.2], [s * 0.07, 0.23, -0.6], 0.03, 0.03, BODY)),
    // The battery under the saddle, the saddle, a short pillion pad and the rack.
    box(0.2, 0.26, 0.42, '#2b2d31', 0, 0.55, -0.4),
    profile([[-0.15, 0.79], [-0.62, 0.79], [-0.66, 0.84], [-0.6, 0.88], [-0.2, 0.88], [-0.12, 0.84]], 0.26, DARK, 0, 0.03),
    ...mirrored((s) => beam([s * 0.12, 0.8, -0.62], [s * 0.12, 0.82, -0.88], 0.018, 0.018, CHROME)),
    beam([-0.12, 0.82, -0.88], [0.12, 0.82, -0.88], 0.018, 0.018, CHROME),
    // A low step for the feet (where the step-through's board is), pedals on short cranks either side.
    box(0.3, 0.03, 0.34, RUBBER, 0, 0.33, 0.02),
    ...mirrored((s) => [beam([s * 0.07, 0.3, -0.05], [s * 0.1, 0.18, 0.02], 0.02, 0.012, DARK), box(0.09, 0.02, 0.06, DARK, s * 0.14, 0.18, 0.02)]),
    // Mudguards, the lamp in a small painted cowl, bars, grips, mirrors, the basket.
    profile([[0.42, 0.44], [0.6, 0.48], [0.78, 0.44], [0.8, 0.4], [0.6, 0.45], [0.44, 0.41]], 0.1, BODY, 0, 0.01),
    profile([[-0.48, 0.44], [-0.66, 0.48], [-0.84, 0.42], [-0.84, 0.38], [-0.66, 0.44], [-0.5, 0.41]], 0.1, BODY, 0, 0.01),
    box(0.16, 0.12, 0.1, BODY, 0, 1.02, 0.52),
    box(0.12, 0.07, 0.02, LIGHT, 0, 1.03, 0.575),
    beam([-0.32, 1.17, 0.38], [0.32, 1.17, 0.38], 0.028, 0.028, steel),
    beam([0, 0.98, 0.42], [0, 1.17, 0.38], 0.035, 0.035, steel),
    ...mirrored((s) => [box(0.1, 0.04, 0.04, RUBBER, s * 0.31, 1.17, 0.38), beam([s * 0.24, 1.18, 0.38], [s * 0.29, 1.4, 0.35], 0.012, 0.012, TRIM), box(0.09, 0.07, 0.02, DARK, s * 0.29, 1.42, 0.35), box(0.04, 0.03, 0.03, AMBER, s * 0.12, 1.02, 0.56)]),
    box(0.34, 0.2, 0.26, DARK, 0, 0.98, 0.72),
    box(0.3, 0.16, 0.22, '#3a3c40', 0, 0.98, 0.72),
    box(0.16, 0.05, 0.03, TAIL, 0, 0.72, -0.84),
    box(0.15, 0.1, 0.012, '#e9efe7', 0, 0.55, -0.86),
  ];
}

/**
 * The rounded scooter: a smooth one-piece shell, deep bevels everywhere, a ring of LED round its
 * lamp, a matt paint; the saddle, bars and footboard where the step-through's are.
 */
function roundEbike(): THREE.BufferGeometry[] {
  const steel = '#6d7378';
  return [
    part(new THREE.CylinderGeometry(0.11, 0.11, 0.14, 12).rotateZ(Math.PI / 2), steel, 0, 0.23, -0.6),
    ...mirrored((s) => beam([s * 0.065, 0.24, 0.6], [s * 0.05, 0.74, 0.46], 0.035, 0.035, '#3a3c40')),
    profile([[0.4, 0.44], [0.58, 0.5], [0.8, 0.46], [0.84, 0.4], [0.58, 0.46], [0.42, 0.41]], 0.13, BODY, 0, 0.03),
    // One smooth shell: the apron and the head round the lamp, the floor, the body under the saddle.
    profile([[0.2, 0.3], [0.4, 0.32], [0.53, 0.62], [0.58, 0.98], [0.54, 1.14], [0.38, 1.18], [0.34, 0.9], [0.24, 0.5]], 0.46, BODY, 0, 0.06),
    box(0.38, 0.1, 0.56, BODY, 0, 0.27, 0.0),
    box(0.32, 0.02, 0.48, RUBBER, 0, 0.33, 0.02),
    profile([[-0.06, 0.3], [-0.04, 0.46], [-0.12, 0.8], [-0.74, 0.81], [-0.84, 0.6], [-0.74, 0.4], [-0.3, 0.32]], 0.38, BODY, 0, 0.07),
    profile([[-0.1, 0.8], [-0.76, 0.8], [-0.79, 0.84], [-0.72, 0.89], [-0.16, 0.89], [-0.08, 0.84]], 0.3, DARK, 0, 0.035),
    // The LED ring and the lamp inside it, the running light under it, the dash.
    part(new THREE.TorusGeometry(0.075, 0.012, 4, 18), DRL, 0, 1.0, 0.6, KIND.drl),
    part(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 14).rotateX(Math.PI / 2), LIGHT, 0, 1.0, 0.598, KIND.lamp),
    box(0.18, 0.03, 0.12, GLASS, 0, 1.19, 0.42),
    beam([-0.31, 1.17, 0.38], [0.31, 1.17, 0.38], 0.03, 0.03, '#3a3c40'),
    ...mirrored((s) => [box(0.1, 0.04, 0.04, RUBBER, s * 0.31, 1.17, 0.38), beam([s * 0.24, 1.18, 0.38], [s * 0.3, 1.42, 0.35], 0.015, 0.015, TRIM), box(0.11, 0.08, 0.02, DARK, s * 0.31, 1.45, 0.35), box(0.06, 0.025, 0.03, AMBER, s * 0.17, 1.08, 0.57)]),
    profile([[-0.5, 0.44], [-0.68, 0.48], [-0.86, 0.42], [-0.86, 0.36], [-0.68, 0.43], [-0.52, 0.4]], 0.14, BODY, 0, 0.02),
    box(0.22, 0.04, 0.03, TAIL, 0, 0.72, -0.85),
    box(0.15, 0.1, 0.012, '#e9efe7', 0, 0.55, -0.86),
  ];
}

/**
 * An electric kick scooter: a low deck, the stem up to the bars, a lamp and a little screen at the
 * top, a rear mudguard (the brake), the kickstand on the left.
 */
function kickScooter(): THREE.BufferGeometry[] {
  return [
    box(0.15, 0.045, 0.6, BODY, 0, 0.11, -0.04),
    box(0.13, 0.008, 0.5, RUBBER, 0, 0.136, -0.04),
    beam([0, 0.12, 0.3], [0, 0.11, 0.44], 0.05, 0.03, DARK),
    ...mirrored((s) => beam([s * 0.03, 0.11, 0.44], [s * 0.025, 0.4, 0.4], 0.02, 0.02, DARK)),
    beam([0, 0.38, 0.4], [0, 1.0, 0.34], 0.045, 0.045, BODY),
    beam([-0.25, 1.0, 0.34], [0.25, 1.0, 0.34], 0.025, 0.025, DARK),
    ...mirrored((s) => box(0.1, 0.035, 0.035, RUBBER, s * 0.24, 1.0, 0.34)),
    box(0.08, 0.05, 0.03, '#0f1418', 0, 1.02, 0.36, KIND.screen),
    box(0.06, 0.04, 0.03, LIGHT, 0, 0.92, 0.37, KIND.lamp),
    part(new THREE.TorusGeometry(0.11, 0.015, 3, 8, Math.PI * 0.8).rotateY(Math.PI / 2).rotateX(0.2), DARK, 0, 0.12, -0.44),
    box(0.04, 0.02, 0.02, TAIL, 0, 0.17, -0.5),
    beam([0.07, 0.1, -0.12], [0.12, 0.01, -0.22], 0.012, 0.012, '#9b9ea2'),
  ];
}

/**
 * A self-balancing scooter with a knee bar (the 九号 sort): two fat wheels either side under painted
 * covers, the footboard between them, a column up to a pad at the knees, lights in the covers.
 */
function balanceScooter(): THREE.BufferGeometry[] {
  return [
    box(0.42, 0.06, 0.26, '#2a2c30', 0, 0.18, 0),
    box(0.36, 0.01, 0.2, RUBBER, 0, 0.215, 0),
    ...mirrored((s) => [
      profile([[-0.24, 0.22], [-0.22, 0.34], [-0.12, 0.43], [0.12, 0.43], [0.22, 0.34], [0.24, 0.22]], 0.09, BODY, s * 0.27, 0.02),
      box(0.012, 0.03, 0.12, DRL, s * 0.32, 0.3, 0.12, KIND.drl),
    ]),
    beam([0, 0.21, 0.02], [0, 0.6, 0.06], 0.07, 0.05, DARK),
    box(0.26, 0.1, 0.07, '#3a3c40', 0, 0.62, 0.07),
    box(0.04, 0.03, 0.02, TAIL, 0, 0.19, -0.135),
  ];
}

/**
 * An ordinary town bicycle: a diamond frame in the paint, chrome mudguards, a carrier at the back,
 * a bell, a chain guard; on the shared bike's numbers (BIKE). `cranks`: its cranks on (the parked
 * one's; a ridden one's turn as a part of their own).
 */
function cityBike(cranks: boolean): THREE.BufferGeometry[] {
  const [by, bz] = BIKE.bb, [sy, sz] = BIKE.saddle, R = BIKE.wheel;
  const head: [number, number] = [0.86, 0.4], seatTop: [number, number] = [0.8, -0.2];
  const parts: THREE.BufferGeometry[] = [
    beam([0, head[0], head[1]], [0, seatTop[0], seatTop[1]], 0.032, 0.032, BODY),
    beam([0, head[0] - 0.06, head[1] - 0.01], [0, by, bz], 0.038, 0.038, BODY),
    beam([0, by, bz], [0, seatTop[0], seatTop[1]], 0.034, 0.034, BODY),
    ...mirrored((s) => [beam([s * 0.035, by, bz], [s * 0.05, R, BIKE.rear], 0.02, 0.02, BODY), beam([s * 0.025, seatTop[0], seatTop[1]], [s * 0.05, R, BIKE.rear], 0.018, 0.018, BODY), beam([s * 0.03, head[0] - 0.08, head[1] + 0.02], [s * 0.05, R, BIKE.front], 0.022, 0.022, '#9b9ea2')]),
    beam([0, head[0], head[1]], [0, BIKE.grip[0] - 0.05, 0.36], 0.026, 0.026, '#9b9ea2'),
    beam([-BIKE.gripX - 0.03, BIKE.grip[0], BIKE.grip[1]], [0, BIKE.grip[0] - 0.04, 0.36], 0.022, 0.022, CHROME, KIND.chrome),
    beam([BIKE.gripX + 0.03, BIKE.grip[0], BIKE.grip[1]], [0, BIKE.grip[0] - 0.04, 0.36], 0.022, 0.022, CHROME, KIND.chrome),
    ...mirrored((s) => box(0.1, 0.034, 0.034, '#4a3a2c', s * (BIKE.gripX - 0.01), BIKE.grip[0], BIKE.grip[1])),
    part(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 8), CHROME, 0.18, BIKE.grip[0] + 0.03, BIKE.grip[1] + 0.04, KIND.chrome),
    beam([0, seatTop[0], seatTop[1]], [0, sy - 0.02, sz + 0.01], 0.024, 0.024, '#9b9ea2'),
    profile([[sz - 0.13, sy - 0.03], [sz + 0.12, sy - 0.02], [sz + 0.15, sy + 0.01], [sz + 0.08, sy + 0.035], [sz - 0.12, sy + 0.035], [sz - 0.15, sy]], 0.16, '#3a2a20', 0, 0.02),
    // Chrome mudguards, the carrier over the back wheel, the chain guard on the right, a lamp and a reflector.
    part(new THREE.TorusGeometry(R + 0.03, 0.022, 3, 12, 2.2).rotateY(Math.PI / 2).rotateX(-0.35).scale(1.6, 1, 1), CHROME, 0, R, BIKE.rear, KIND.chrome),
    part(new THREE.TorusGeometry(R + 0.03, 0.022, 3, 10, 1.5).rotateY(Math.PI / 2).rotateX(1.2).scale(1.6, 1, 1), CHROME, 0, R, BIKE.front, KIND.chrome),
    box(0.16, 0.015, 0.36, '#2a2b2e', 0, 0.68, -0.48),
    ...mirrored((s) => beam([s * 0.07, 0.68, -0.32], [s * 0.05, R, BIKE.rear], 0.012, 0.012, '#2a2b2e')),
    box(0.02, 0.09, 0.42, '#2a2b2e', -0.075, 0.29, -0.28),
    box(0.06, 0.05, 0.05, LIGHT, 0, 0.82, 0.46, KIND.lamp),
    box(0.06, 0.03, 0.01, TAIL, 0, 0.66, -0.67),
  ];
  if (cranks) parts.push(bikeCranksGeometry().clone().translate(0, by, bz));
  return parts;
}
