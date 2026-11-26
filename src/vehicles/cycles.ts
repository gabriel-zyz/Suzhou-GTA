import * as THREE from 'three';
import {
  BIKE, CENTRE_TOP, VehicleType, WHEELS, bikeCranksGeometry, centreStandPart, ebikeGeometry, ownBikeGeometry, riddenBikeGeometry, vehicleGeometry, vehicleGeometryFar, wheelGeometry,
  type WheelSpot,
} from './models';
import { AMBER, BODY, CHROME, DARK, DRL, GLASS, KIND, LIGHT, RIM, RUBBER, TAIL, TRIM, VFINE, beam, box, merge, mirrored, part, profile, tyre } from './parts';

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
  /**
   * A load can go on its back (the e-bikes with a seat; loads.ts): where its foot stands, the rack's top (y) and the
   * middle of the load (z). And the share of them with a top case (尾箱) on (ISSUES V42).
   */
  rack?: readonly [number, number];
  cases?: number;
}

const spot = (x: number, y: number, z: number, steer: boolean): WheelSpot => ({ x, y, z, r: y, steer });

/** Each two-wheeled type's kinds, in the order of their variant number. */
export const CYCLES: Record<number, CycleKind[]> = {
  [VehicleType.Ebike]: [
    { id: 'scooter', name: '踏板电动车', ride: 'sit', colors: ['#f0f0ee', '#1e1f22', '#b3232a', '#2d5aa0', '#e7d9b8', '#8fbf9f', '#f2b8c6', '#9aa0a6'], wheels: WHEELS[VehicleType.Ebike], top: 12.5, accel: 6, mass: 0.15, hw: 0.25, hl: 0.85, weight: 0.2, pace: 1, rack: [0.92, -0.8], cases: 0.3 },
    { id: 'gb', name: '新国标小电驴', ride: 'sit', colors: ['#f2f2ef', '#2b2d31', '#c23a35', '#3a6fb2', '#9ab8a2', '#e8c9a0'], wheels: WHEELS[VehicleType.Ebike], top: 7, accel: 4.5, mass: 0.12, hw: 0.24, hl: 0.82, weight: 0.18, pace: 0.9, rack: [0.83, -0.76], cases: 0.12 },
    { id: 'round', name: '圆润踏板车', ride: 'sit', colors: ['#8d9399', '#b0453c', '#e9e7e2', '#3c3f44', '#c9b79a'], wheels: WHEELS[VehicleType.Ebike], top: 12, accel: 6, mass: 0.15, hw: 0.26, hl: 0.85, weight: 0.1, pace: 1, rack: [0.9, -0.8], cases: 0.25 },
    {
      id: 'kick', name: '电动滑板车', ride: 'kick', colors: ['#2a2c30', '#e9e9e6', '#4d5560', '#2a2c30'], wheels: [spot(0, 0.11, 0.44, true), spot(0, 0.11, -0.44, false)],
      top: 6.5, accel: 2.6, mass: 0.1, hw: 0.2, hl: 0.58, weight: 0, pace: 0.85, deck: 0.13, grips: [0.24, 1.0, 0.34], feet: [[0.04, 0.08], [-0.05, -0.2]],
    },
    {
      id: 'board', name: '平衡车', ride: 'board', colors: ['#2a2c30', '#f2f2ef', '#3d434a'], wheels: [spot(0.27, 0.2, 0, false), spot(-0.27, 0.2, 0, false)],
      top: 4.6, accel: 2.2, mass: 0.09, hw: 0.36, hl: 0.3, weight: 0, pace: 0.65, deck: 0.18, grips: null, feet: [[0.12, 0.0], [-0.12, 0.0]],
    },
    // From the panoramas (ISSUES V42: 乔司空巷 2019, 十全街 and 养育巷 2022), after the five above so their numbers stay.
    // The sporty ones, sharp fairings in two tones, a long stepped seat, the tail swept up, coloured rims, most with a top case.
    { id: 'sport', name: '运动踏板电摩', ride: 'sit', colors: ['#1f2d66', '#1b1c1f', '#b0242a', '#5ea6d4', '#d3d5cf', '#463a78', '#eeeeea'], wheels: [spot(0, 0.24, 0.62, true), spot(0, 0.24, -0.6, false)], top: 12.5, accel: 6.5, mass: 0.16, hw: 0.25, hl: 0.85, weight: 0.22, pace: 1.05, rack: [0.9, -0.82], cases: 0.45 },
    // The retro ones (复古踏板): a curved apron with the lamp up on the bars' cowl, round flanks, a brown seat, a little chrome rack.
    { id: 'retro', name: '复古踏板车', ride: 'sit', colors: ['#efb5c3', '#a9d6c4', '#ece3cc', '#2a3a63', '#b8332f', '#f2f1ec'], wheels: WHEELS[VehicleType.Ebike], top: 10, accel: 5, mass: 0.14, hw: 0.25, hl: 0.84, weight: 0.1, pace: 0.95, rack: [0.88, -0.8], cases: 0.2 },
    // The plain modern ones (the 九号 sort): flat panels, a light bar across the front, a round dash, a black rack plate.
    { id: 'smart', name: '简约电动车', ride: 'sit', colors: ['#f2f2f0', '#202124', '#c0302c', '#9ea3a8', '#9cc8e4'], wheels: WHEELS[VehicleType.Ebike], top: 9, accel: 5.5, mass: 0.13, hw: 0.24, hl: 0.83, weight: 0.12, pace: 0.95, rack: [0.86, -0.78], cases: 0.25 },
    // Small 新国标 e-bikes in plastic covers, pedals, a wire basket, a long pillion cushion behind.
    { id: 'mini', name: '带后座小电驴', ride: 'sit', colors: ['#eef0ef', '#a8d0e2', '#f0bdcb', '#26282c', '#c03a36'], wheels: WHEELS[VehicleType.Ebike], top: 7, accel: 4.5, mass: 0.11, hw: 0.23, hl: 0.8, weight: 0.08, pace: 0.9, rack: [0.9, -0.66], cases: 0.05 },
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
    if (id === 'sport' || id === 'retro' || id === 'smart') return scooterWheel(id);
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
    const parts = id === 'gb' ? gbEbike() : id === 'round' ? roundEbike() : id === 'kick' ? kickScooter() : id === 'board' ? balanceScooter()
      : id === 'sport' ? sportEbike() : id === 'retro' ? retroEbike() : id === 'smart' ? smartEbike() : id === 'mini' ? miniEbike() : cityBike(!own && wheels);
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
  return id === 'gb' ? CENTRE_TOP.gb : id === 'scooter' || id === 'round' || id === 'sport' || id === 'retro' || id === 'smart' || id === 'mini' ? CENTRE_TOP.low : null;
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
    // A black grab rail behind the saddle with a plate on it for a top case (ISSUES V42).
    ...mirrored((s) => beam([s * 0.12, 0.8, -0.64], [s * 0.12, 0.885, -0.92], 0.024, 0.024, DARK)),
    box(0.22, 0.016, 0.26, DARK, 0, 0.892, -0.8),
  ];
}

/** A two-wheeler's cast wheel for the newer kinds (ISSUES V42): the tyre, the rim's face in `rim`, five spokes or a cap. */
function scooterWheel(id: string): THREE.BufferGeometry {
  return cached(`w-${id}`, () => {
    const R = id === 'sport' ? 0.24 : 0.23, W = id === 'sport' ? 0.11 : 0.095;
    const disc = (r: number, t: number, color: string, kind?: number) => part(new THREE.CylinderGeometry(r, r, t, 12).rotateZ(Math.PI / 2), color, 0, 0, 0, kind);
    const rim = id === 'sport' ? '#b48a3c' : id === 'retro' ? '#c9ccd0' : '#2a2c30';
    // (A round tyre with shoulders on the finer ones, ISSUES V48.)
    const parts = VFINE ? [tyre(R, W, R * 0.7, 20), disc(R * 0.72, W * 0.84, '#1a1b1d')] : [disc(R, W, RUBBER), disc(R * 0.7, W + 0.006, '#1a1b1d')];
    if (id === 'retro') parts.push(disc(R * 0.62, W + 0.012, rim, KIND.rim), part(new THREE.SphereGeometry(0.05, 8, 4).scale(0.6, 1, 1), CHROME, 0, 0, 0, KIND.chrome));
    else {
      // Five spokes (the sporty ones' gold, the plain ones' black), a ring at the rim, the hub.
      for (const f of [1, -1]) parts.push(part(new THREE.RingGeometry(R * 0.6, R * 0.7, 14).rotateY((f * Math.PI) / 2), rim, f * (W / 2 + 0.005), 0, 0, KIND.rim));
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        parts.push(beam([0, 0, 0], [0, Math.sin(a) * R * 0.66, Math.cos(a) * R * 0.66], W + 0.012, 0.03, rim, KIND.rim));
      }
      parts.push(disc(0.04, W + 0.026, TRIM));
      if (id === 'sport') parts.push(part(new THREE.CylinderGeometry(0.1, 0.1, 0.008, 12).rotateZ(Math.PI / 2), '#8d9196', 0.06, 0, 0));
    }
    const g = merge(parts);
    (g.getAttribute('aHy').array as Float32Array).fill(0.12);
    return g;
  });
}

/**
 * The sporty e-bike (运动踏板电摩, 乔司空巷 2019, 十全街 and 养育巷 2022, ISSUES V42): sharp fairings in the paint with
 * black panels low on the flanks and round the nose, two slanted lamps with a running-light strip under them, the bars
 * under a cowl with a little smoked screen, a long stepped seat, the tail swept up to a sharp lamp, a grab rail and a
 * plate for a top case, a red rear shock, gold rims. The saddle, bars and footboard where the step-through's are.
 */
function sportEbike(): THREE.BufferGeometry[] {
  const steel = '#7c8288';
  return [
    part(new THREE.CylinderGeometry(0.11, 0.11, 0.14, 12).rotateZ(Math.PI / 2), steel, 0, 0.24, -0.6),
    ...mirrored((s) => beam([s * 0.07, 0.25, 0.62], [s * 0.05, 0.78, 0.47], 0.04, 0.04, DARK)),
    profile([[0.42, 0.47], [0.62, 0.53], [0.84, 0.48], [0.9, 0.4], [0.84, 0.38], [0.62, 0.48], [0.44, 0.44]], 0.12, BODY, 0, 0.01),
    // The front: the shield up from the board to the nose, black across the nose, the lamps and the running lights.
    profile([[0.2, 0.3], [0.38, 0.33], [0.56, 0.62], [0.64, 0.94], [0.6, 1.04], [0.46, 1.1], [0.36, 0.84], [0.24, 0.46]], 0.46, BODY, 0, 0.015),
    profile([[0.49, 0.5], [0.58, 0.66], [0.645, 0.9], [0.615, 0.92], [0.55, 0.7], [0.46, 0.52]], 0.48, DARK, 0, 0.004),
    ...mirrored((s) => [
      beam([s * 0.03, 0.955, 0.632], [s * 0.17, 1.0, 0.6], 0.025, 0.04, LIGHT, KIND.lamp),
      beam([s * 0.04, 0.925, 0.636], [s * 0.2, 0.965, 0.605], 0.012, 0.014, DRL, KIND.drl),
      box(0.04, 0.025, 0.03, AMBER, s * 0.21, 1.03, 0.58),
    ]),
    // The cowl over the bars, the smoked screen on it, the dash; the bars, grips, levers and mirrors.
    profile([[0.3, 1.08], [0.56, 1.06], [0.6, 1.12], [0.5, 1.2], [0.3, 1.2]], 0.42, BODY, 0, 0.02),
    beam([0, 1.2, 0.53], [0, 1.31, 0.47], 0.22, 0.012, GLASS),
    box(0.16, 0.03, 0.1, '#0f1418', 0, 1.215, 0.4, KIND.screen),
    beam([-0.32, 1.17, 0.38], [0.32, 1.17, 0.38], 0.03, 0.03, DARK),
    ...mirrored((s) => [box(0.1, 0.04, 0.04, RUBBER, s * 0.31, 1.17, 0.38), beam([s * 0.22, 1.18, 0.4], [s * 0.3, 1.18, 0.47], 0.015, 0.012, TRIM), beam([s * 0.24, 1.18, 0.38], [s * 0.3, 1.4, 0.35], 0.015, 0.015, TRIM), box(0.12, 0.07, 0.02, DARK, s * 0.31, 1.43, 0.35)]),
    // The board, black along its skirt.
    box(0.38, 0.1, 0.56, BODY, 0, 0.27, 0.0),
    box(0.385, 0.04, 0.5, DARK, 0, 0.235, 0.0),
    box(0.32, 0.02, 0.48, RUBBER, 0, 0.33, 0.02),
    // The flanks swept up to the tail, black low down; the stepped seat; the sharp tail lamp; the shock.
    profile([[-0.06, 0.3], [-0.04, 0.44], [-0.12, 0.78], [-0.62, 0.8], [-0.92, 0.86], [-1.0, 0.83], [-0.94, 0.74], [-0.78, 0.56], [-0.56, 0.38], [-0.24, 0.31]], 0.34, BODY, 0, 0.015),
    profile([[-0.08, 0.31], [-0.06, 0.44], [-0.5, 0.56], [-0.8, 0.66], [-0.86, 0.62], [-0.74, 0.5], [-0.54, 0.37], [-0.24, 0.32]], 0.352, DARK, 0, 0.004),
    profile([[-0.1, 0.79], [-0.5, 0.79], [-0.82, 0.83], [-0.86, 0.87], [-0.8, 0.9], [-0.56, 0.9], [-0.5, 0.875], [-0.16, 0.875], [-0.08, 0.84]], 0.3, DARK, 0, 0.022),
    ...mirrored((s) => beam([s * 0.015, 0.83, -1.0], [s * 0.16, 0.79, -0.93], 0.03, 0.045, TAIL)),
    beam([0.13, 0.26, -0.66], [0.13, 0.6, -0.5], 0.035, 0.035, '#c23b2a'),
    // The grab rail and the plate for a top case; the hugger over the wheel, the plate on its bracket.
    ...mirrored((s) => beam([s * 0.15, 0.84, -0.6], [s * 0.15, 0.875, -0.95], 0.025, 0.025, DARK)),
    box(0.24, 0.018, 0.3, DARK, 0, 0.885, -0.82),
    profile([[-0.5, 0.44], [-0.7, 0.49], [-0.88, 0.43], [-0.88, 0.38], [-0.7, 0.44], [-0.52, 0.41]], 0.14, DARK, 0, 0.01),
    beam([0, 0.72, -0.9], [0, 0.5, -0.99], 0.12, 0.02, DARK),
    box(0.15, 0.1, 0.012, '#e9efe7', 0, 0.52, -1.0),
  ];
}

/**
 * The retro scooter (复古踏板, the pink and the navy ones on 十全街 and 养育巷 2022, ISSUES V42): a curved apron, cream
 * on its inside and the floor, the round lamp up on a cowl over the bars, chrome bars and round mirrors, round flanks,
 * a brown seat, a little chrome rack behind it, a round tail lamp. The saddle, bars and footboard where the
 * step-through's are.
 */
function retroEbike(): THREE.BufferGeometry[] {
  const cream = '#efe9dc', steel = '#6d7378', seat = '#5a3b2a';
  return [
    part(new THREE.CylinderGeometry(0.11, 0.11, 0.14, 12).rotateZ(Math.PI / 2), steel, 0, 0.23, -0.6),
    ...mirrored((s) => beam([s * 0.065, 0.24, 0.6], [s * 0.05, 0.74, 0.48], 0.035, 0.035, CHROME, KIND.chrome)),
    profile([[0.4, 0.45], [0.56, 0.53], [0.76, 0.52], [0.86, 0.44], [0.86, 0.38], [0.78, 0.44], [0.58, 0.47], [0.42, 0.42]], 0.14, BODY, 0, 0.03),
    // The apron, painted outside and cream in; a chrome badge on its front; the floor.
    profile([[0.22, 0.3], [0.42, 0.33], [0.54, 0.5], [0.58, 0.75], [0.55, 0.98], [0.46, 1.06], [0.38, 1.0], [0.4, 0.72], [0.32, 0.44]], 0.44, BODY, 0, 0.04),
    profile([[0.21, 0.35], [0.28, 0.47], [0.34, 0.72], [0.33, 0.97], [0.36, 0.98], [0.38, 0.72], [0.32, 0.46], [0.24, 0.34]], 0.4, cream, 0, 0.004),
    box(0.08, 0.05, 0.01, CHROME, 0, 0.8, 0.6, KIND.chrome),
    box(0.36, 0.1, 0.56, cream, 0, 0.27, 0.0),
    box(0.3, 0.02, 0.48, '#3a3a3a', 0, 0.33, 0.02),
    // The round flanks, the seat, the round lamp on its cowl, the bars, grips and mirrors.
    profile([[-0.06, 0.3], [-0.04, 0.42], [-0.1, 0.6], [-0.16, 0.78], [-0.7, 0.8], [-0.84, 0.72], [-0.86, 0.56], [-0.78, 0.42], [-0.56, 0.34], [-0.26, 0.31]], 0.4, BODY, 0, 0.06),
    profile([[-0.1, 0.79], [-0.74, 0.79], [-0.79, 0.83], [-0.72, 0.87], [-0.16, 0.87], [-0.08, 0.84]], 0.3, seat, 0, 0.035),
    profile([[0.32, 1.08], [0.5, 1.06], [0.54, 1.13], [0.48, 1.22], [0.34, 1.22], [0.28, 1.14]], 0.34, BODY, 0, 0.03),
    part(new THREE.CylinderGeometry(0.068, 0.068, 0.03, 16).rotateX(Math.PI / 2), LIGHT, 0, 1.14, 0.57, KIND.lamp),
    part(new THREE.TorusGeometry(0.072, 0.012, 4, 16), CHROME, 0, 1.14, 0.585, KIND.chrome),
    beam([-0.33, 1.17, 0.38], [0.33, 1.17, 0.38], 0.028, 0.028, CHROME, KIND.chrome),
    ...mirrored((s) => [
      box(0.1, 0.04, 0.04, '#4a3426', s * 0.31, 1.17, 0.38),
      beam([s * 0.24, 1.18, 0.38], [s * 0.28, 1.4, 0.36], 0.014, 0.014, CHROME, KIND.chrome),
      part(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 12).rotateX(Math.PI / 2), CHROME, s * 0.28, 1.43, 0.36, KIND.chrome),
      box(0.05, 0.03, 0.03, AMBER, s * 0.17, 1.12, 0.5),
    ]),
    // The chrome rack behind the seat, the round tail lamp, the plate, the mudguard.
    ...mirrored((s) => beam([s * 0.12, 0.84, -0.62], [s * 0.12, 0.865, -0.94], 0.016, 0.016, CHROME, KIND.chrome)),
    beam([-0.12, 0.866, -0.94], [0.12, 0.866, -0.94], 0.016, 0.016, CHROME, KIND.chrome),
    beam([-0.12, 0.862, -0.78], [0.12, 0.862, -0.78], 0.016, 0.016, CHROME, KIND.chrome),
    part(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 12).rotateX(Math.PI / 2), TAIL, 0, 0.7, -0.865),
    box(0.15, 0.1, 0.012, '#e9efe7', 0, 0.53, -0.86),
    profile([[-0.5, 0.44], [-0.68, 0.48], [-0.86, 0.42], [-0.86, 0.36], [-0.68, 0.43], [-0.52, 0.4]], 0.14, BODY, 0, 0.02),
  ];
}

/**
 * The plain modern e-bike (the 九号 sort, white and red on 养育巷 2022, ISSUES V42): flat panels with crisp edges, a
 * light bar across the front under a round projector lamp, bare black bars with a round dash, a flat black seat, a
 * thin LED tail strip, a black rack plate. The saddle, bars and footboard where the step-through's are.
 */
function smartEbike(): THREE.BufferGeometry[] {
  const steel = '#6d7378';
  return [
    part(new THREE.CylinderGeometry(0.11, 0.11, 0.14, 12).rotateZ(Math.PI / 2), steel, 0, 0.23, -0.6),
    ...mirrored((s) => beam([s * 0.065, 0.24, 0.6], [s * 0.05, 0.74, 0.47], 0.035, 0.035, DARK)),
    profile([[0.42, 0.46], [0.62, 0.5], [0.82, 0.47], [0.86, 0.42], [0.62, 0.47], [0.44, 0.43]], 0.12, BODY, 0, 0.006),
    profile([[0.22, 0.3], [0.4, 0.32], [0.52, 0.6], [0.58, 1.0], [0.5, 1.04], [0.38, 0.8], [0.26, 0.46]], 0.42, BODY, 0, 0.008),
    box(0.3, 0.02, 0.02, DRL, 0, 0.9, 0.57, KIND.drl),
    part(new THREE.CylinderGeometry(0.056, 0.056, 0.02, 14).rotateX(Math.PI / 2), DARK, 0, 1.0, 0.583),
    part(new THREE.CylinderGeometry(0.044, 0.044, 0.02, 14).rotateX(Math.PI / 2), LIGHT, 0, 1.0, 0.59, KIND.lamp),
    box(0.3, 0.04, 0.12, DARK, 0, 1.05, 0.5),
    beam([0, 1.02, 0.45], [0, 1.17, 0.39], 0.04, 0.04, DARK),
    beam([-0.31, 1.17, 0.38], [0.31, 1.17, 0.38], 0.03, 0.03, DARK),
    part(new THREE.CylinderGeometry(0.06, 0.06, 0.025, 16).rotateX(Math.PI / 2 - 0.5), '#0f1418', 0, 1.22, 0.4, KIND.screen),
    ...mirrored((s) => [box(0.1, 0.04, 0.04, RUBBER, s * 0.31, 1.17, 0.38), beam([s * 0.24, 1.18, 0.38], [s * 0.3, 1.42, 0.35], 0.015, 0.015, DARK), box(0.11, 0.07, 0.02, DARK, s * 0.31, 1.44, 0.35), box(0.06, 0.02, 0.03, AMBER, s * 0.18, 1.06, 0.53)]),
    box(0.36, 0.08, 0.56, BODY, 0, 0.28, 0.0),
    box(0.3, 0.02, 0.48, RUBBER, 0, 0.33, 0.02),
    profile([[-0.06, 0.3], [-0.04, 0.46], [-0.1, 0.8], [-0.8, 0.81], [-0.86, 0.72], [-0.82, 0.5], [-0.6, 0.36], [-0.26, 0.31]], 0.36, BODY, 0, 0.008),
    box(0.364, 0.05, 0.62, DARK, 0, 0.36, -0.42),
    profile([[-0.1, 0.8], [-0.78, 0.8], [-0.8, 0.84], [-0.76, 0.865], [-0.14, 0.865], [-0.08, 0.84]], 0.3, DARK, 0, 0.012),
    box(0.26, 0.02, 0.02, TAIL, 0, 0.74, -0.865),
    ...mirrored((s) => beam([s * 0.1, 0.8, -0.62], [s * 0.1, 0.846, -0.9], 0.022, 0.022, DARK)),
    box(0.22, 0.015, 0.26, DARK, 0, 0.852, -0.78),
    box(0.15, 0.1, 0.012, '#e9efe7', 0, 0.55, -0.87),
    profile([[-0.5, 0.44], [-0.68, 0.47], [-0.86, 0.42], [-0.86, 0.37], [-0.68, 0.43], [-0.52, 0.4]], 0.13, DARK, 0, 0.008),
  ];
}

/**
 * The small 新国标 e-bike in plastic covers (the white and pale blue ones on 十全街 2022, ISSUES V42): a narrow front
 * panel with the lamp, a low step, pedals on short cranks, a wire basket, the saddle and a long pillion cushion behind
 * it, thin mudguards. The saddle, bars and footboard where the step-through's are.
 */
function miniEbike(): THREE.BufferGeometry[] {
  const steel = '#80868c';
  return [
    ...mirrored((s) => beam([s * 0.06, 0.24, 0.6], [s * 0.045, 0.78, 0.46], 0.03, 0.03, steel)),
    ...mirrored((s) => beam([s * 0.07, 0.3, -0.24], [s * 0.07, 0.23, -0.6], 0.03, 0.03, steel)),
    part(new THREE.CylinderGeometry(0.1, 0.1, 0.12, 12).rotateZ(Math.PI / 2), steel, 0, 0.23, -0.6),
    profile([[0.24, 0.36], [0.38, 0.4], [0.5, 0.66], [0.54, 0.98], [0.46, 1.02], [0.36, 0.8], [0.28, 0.5]], 0.3, BODY, 0, 0.01),
    box(0.12, 0.07, 0.02, LIGHT, 0, 0.94, 0.535, KIND.lamp),
    box(0.3, 0.06, 0.42, BODY, 0, 0.3, 0.02),
    box(0.26, 0.02, 0.36, RUBBER, 0, 0.335, 0.02),
    ...mirrored((s) => [beam([s * 0.07, 0.3, -0.05], [s * 0.1, 0.18, 0.02], 0.02, 0.012, DARK), box(0.09, 0.02, 0.06, DARK, s * 0.14, 0.18, 0.02)]),
    profile([[-0.08, 0.3], [-0.06, 0.42], [-0.12, 0.76], [-0.84, 0.78], [-0.88, 0.7], [-0.76, 0.56], [-0.5, 0.42], [-0.26, 0.33]], 0.26, BODY, 0, 0.01),
    profile([[-0.12, 0.79], [-0.46, 0.79], [-0.48, 0.83], [-0.44, 0.88], [-0.16, 0.88], [-0.1, 0.84]], 0.28, DARK, 0, 0.025),
    profile([[-0.5, 0.8], [-0.84, 0.8], [-0.86, 0.83], [-0.82, 0.875], [-0.52, 0.875], [-0.48, 0.84]], 0.24, '#2e3034', 0, 0.02),
    profile([[0.42, 0.44], [0.6, 0.48], [0.78, 0.44], [0.8, 0.4], [0.6, 0.45], [0.44, 0.41]], 0.1, BODY, 0, 0.01),
    profile([[-0.48, 0.44], [-0.66, 0.48], [-0.84, 0.42], [-0.84, 0.38], [-0.66, 0.44], [-0.5, 0.41]], 0.1, BODY, 0, 0.01),
    beam([-0.31, 1.17, 0.38], [0.31, 1.17, 0.38], 0.028, 0.028, steel),
    beam([0, 0.98, 0.43], [0, 1.17, 0.38], 0.035, 0.035, steel),
    ...mirrored((s) => [box(0.1, 0.04, 0.04, RUBBER, s * 0.3, 1.17, 0.38), beam([s * 0.24, 1.18, 0.38], [s * 0.29, 1.4, 0.35], 0.012, 0.012, TRIM), box(0.09, 0.07, 0.02, DARK, s * 0.29, 1.42, 0.35), box(0.04, 0.03, 0.03, AMBER, s * 0.1, 0.99, 0.54)]),
    box(0.34, 0.2, 0.26, DARK, 0, 0.98, 0.72),
    box(0.3, 0.16, 0.22, '#3a3c40', 0, 0.98, 0.72),
    box(0.16, 0.05, 0.03, TAIL, 0, 0.7, -0.9),
    box(0.15, 0.1, 0.012, '#e9efe7', 0, 0.55, -0.9),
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
