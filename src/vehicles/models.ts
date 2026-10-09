import * as THREE from 'three';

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

/** Painted panels: the only colour the paint multiplies. */
const BODY = '#ffffff';
const GLASS = '#1b2126';
const DARK = '#191919';
const RUBBER = '#141414';
const TRIM = '#3a3c40';
const CHROME = '#c4c8cc';
const RIM = '#aeb3b9';
const LIGHT = '#f2eedd';
const DRL = '#fbfaf2';
const TAIL = '#b3141b';
const AMBER = '#e8902a';
/** Blue number plates (蓝牌), white lettering suggested by a lighter border. */
const PLATE = '#1f4ea3';
const PLATE_EDGE = '#e9edf2';

/** What a part is made of, for the painted wear in vehicleMaterial: 0 trim, 1 paint, 2 glass, 3 rubber, 4 lamp. */
function kindOf(color: string): number {
  if (color === BODY) return 1;
  if (color === GLASS) return 2;
  if (color === RUBBER) return 3;
  return [LIGHT, DRL, TAIL, AMBER, LED].includes(color) ? 4 : 0;
}

function part(geometry: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.translate(x, y, z);
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const c = new THREE.Color(color);
  const n = g.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('aPaint', new THREE.BufferAttribute(new Float32Array(n).fill(color === BODY ? 1 : 0), 1));
  g.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(n).fill(kindOf(color)), 1));
  return g;
}

const box = (w: number, h: number, d: number, color: string, x: number, y: number, z: number) => part(new THREE.BoxGeometry(w, h, d), color, x, y, z);

/** A bar of section w × h from a to b ([x, y, z]); its h side stays as upright as the direction allows. */
function beam(a: number[], b: number[], w: number, h: number, color: string): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = A.distanceTo(B);
  const g = new THREE.BoxGeometry(w, h, len);
  const m = new THREE.Matrix4().lookAt(A, B, Math.abs(B.y - A.y) > 0.98 * len ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0));
  // lookAt points -z at the target; the box spans z, so either way round is fine.
  g.applyMatrix4(m);
  const mid = A.add(B).multiplyScalar(0.5);
  return part(g, color, mid.x, mid.y, mid.z);
}

/** A side profile ([z, y] points, counter-clockwise) extruded across the width, centred on x. */
function profile(points: [number, number][], width: number, color: string, x = 0, bevel = 0): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, width - 2 * bevel),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 4,
  });
  // Shape x -> z, shape y -> y, extrusion -> x.
  g.rotateY(-Math.PI / 2);
  return part(g, color, x + width / 2 - bevel, 0, 0);
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['aPaint', 1], ['aKind', 1]] as const) {
    const arrays = parts.map((p) => p.getAttribute(name).array as Float32Array);
    const out = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
    let offset = 0;
    for (const a of arrays) {
      out.set(a, offset);
      offset += a.length;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(out, size));
  }
  // Height up the body (0 at the bottom, 1 at the top), for the painted light and road dirt.
  merged.computeBoundingBox();
  const { min, max } = merged.boundingBox!, pos = merged.getAttribute('position');
  const hy = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) hy[i] = (pos.getY(i) - min.y) / Math.max(0.01, max.y - min.y);
  merged.setAttribute('aHy', new THREE.BufferAttribute(hy, 1));
  merged.computeBoundingSphere();
  return merged;
}

const mirrored = (fn: (s: number) => THREE.BufferGeometry | THREE.BufferGeometry[]) => [1, -1].flatMap((s) => fn(s));

// ---------- car ----------

const CAR_WHEELBASE = 1.38;

/**
 * Four-door saloon, nose along +z, 4.5 m long: a shaped body with cut-out
 * wheel arches, a glasshouse with painted A and C pillars and a black B
 * pillar, chrome window line and handles, door shut lines, mirrors, wipers,
 * a grille between swept headlamps, wide tail lamps, blue plates front and
 * back, and wheels with alloy rims.
 */
function carGeometry(wheels: boolean): THREE.BufferGeometry {
  const W = 1.8, R = 0.33, arch = 0.4;
  const archPts = (zc: number): [number, number][] => {
    const pts: [number, number][] = [];
    for (let k = 0; k <= 8; k++) {
      const a = Math.PI - (Math.PI * k) / 8;
      pts.push([zc + Math.cos(a) * arch, R + Math.sin(a) * arch]);
    }
    return pts;
  };
  const body: [number, number][] = [
    [-2.18, 0.3], [-CAR_WHEELBASE - arch, 0.3], ...archPts(-CAR_WHEELBASE), [CAR_WHEELBASE - arch, 0.3], ...archPts(CAR_WHEELBASE), [2.12, 0.3],
    [2.24, 0.4], [2.26, 0.62], [2.18, 0.76], [1.9, 0.85], [1.12, 0.94], [-1.55, 0.98], [-2.04, 0.98], [-2.2, 0.9], [-2.26, 0.62], [-2.24, 0.4],
  ];
  const parts: THREE.BufferGeometry[] = [
    profile(body, W, BODY, 0, 0.05),
    // Glasshouse, a little narrower (tumblehome), and the roof skin over it.
    profile([[-1.56, 0.96], [1.1, 0.93], [0.32, 1.37], [-0.76, 1.41], [-1.6, 1.01]], 1.58, GLASS),
    profile([[0.4, 1.355], [-0.82, 1.39], [-0.8, 1.45], [0.32, 1.425]], 1.5, BODY, 0, 0.03),
    // Underside, so nothing shows through between the wheels.
    box(1.6, 0.12, 3.9, DARK, 0, 0.3, 0),
    // Grille, lower intake, bumper lips, plates.
    box(0.96, 0.17, 0.05, DARK, 0, 0.58, 2.295),
    box(0.9, 0.025, 0.05, CHROME, 0, 0.675, 2.29),
    box(1.2, 0.09, 0.06, DARK, 0, 0.38, 2.27),
    box(0.46, 0.15, 0.02, PLATE_EDGE, 0, 0.47, 2.3),
    box(0.42, 0.12, 0.02, PLATE, 0, 0.47, 2.315),
    box(1.5, 0.09, 0.07, DARK, 0, 0.37, -2.27),
    box(0.46, 0.15, 0.02, PLATE_EDGE, 0, 0.6, -2.305),
    box(0.42, 0.12, 0.02, PLATE, 0, 0.6, -2.32),
    box(0.3, 0.04, 0.03, TAIL, 0, 1.0, -1.58),
    // Wipers on the scuttle, a shark-fin aerial on the roof.
    beam([-0.6, 0.955, 1.06], [0.02, 0.97, 1.0], 0.025, 0.02, DARK),
    beam([0.06, 0.955, 1.06], [0.62, 0.97, 1.0], 0.025, 0.02, DARK),
    beam([0, 1.45, -0.62], [0, 1.5, -0.72], 0.05, 0.06, DARK),
  ];
  parts.push(...mirrored((s) => [
    // Headlamps with a daytime-running strip, fog lamps, tail lamps and their inner halves on the boot lid.
    box(0.44, 0.13, 0.1, LIGHT, s * 0.58, 0.735, 2.215),
    box(0.42, 0.03, 0.03, DRL, s * 0.58, 0.655, 2.29),
    box(0.12, 0.06, 0.03, LIGHT, s * 0.66, 0.41, 2.285),
    box(0.42, 0.14, 0.06, TAIL, s * 0.6, 0.84, -2.245),
    box(0.22, 0.08, 0.04, TAIL, s * 0.28, 0.87, -2.255),
    box(0.1, 0.04, 0.03, AMBER, s * 0.78, 0.76, -2.275),
    box(0.04, 0.05, 0.12, AMBER, s * 0.9, 0.7, 1.95),
    // Pillars: A and C painted, B black.
    beam([s * 0.78, 0.94, 1.1], [s * 0.72, 1.37, 0.33], 0.06, 0.09, BODY),
    beam([s * 0.79, 0.96, -0.3], [s * 0.745, 1.4, -0.3], 0.05, 0.12, DARK),
    beam([s * 0.785, 0.98, -1.5], [s * 0.735, 1.4, -0.8], 0.06, 0.26, BODY),
    // Chrome along the window sills, door handles, shut lines and the sill below the doors.
    beam([s * 0.885, 0.955, 1.05], [s * 0.885, 0.975, -1.52], 0.02, 0.025, CHROME),
    box(0.03, 0.03, 0.14, CHROME, s * 0.905, 0.82, 0.2),
    box(0.03, 0.03, 0.14, CHROME, s * 0.905, 0.84, -0.92),
    ...[0.98, -0.3, -1.3].map((z) => beam([s * 0.902, 0.36, z], [s * 0.902, 0.93, z + (z > 0 ? -0.06 : 0.02)], 0.012, 0.015, DARK)),
    box(0.04, 0.07, 1.9, DARK, s * 0.89, 0.33, -0.18),
    // Door mirrors on short black arms.
    box(0.08, 0.05, 0.08, DARK, s * 0.9, 0.98, 0.9),
    box(0.2, 0.12, 0.1, BODY, s * 1.0, 1.01, 0.88),
    box(0.16, 0.08, 0.01, GLASS, s * 1.01, 1.01, 0.825),
  ]));
  if (wheels) parts.push(...placedWheels(VehicleType.Car));
  return merge(parts);
}

/** Far stand-in for the saloon. */
function carCoarse(): THREE.BufferGeometry {
  const parts = [
    box(1.78, 0.62, 4.4, BODY, 0, 0.6, 0),
    box(1.58, 0.46, 2.1, GLASS, 0, 1.13, -0.25),
    box(1.5, 0.07, 1.4, BODY, 0, 1.39, -0.2),
    box(0.4, 0.12, 0.05, LIGHT, 0.6, 0.74, 2.21),
    box(0.4, 0.12, 0.05, LIGHT, -0.6, 0.74, 2.21),
    box(0.4, 0.12, 0.05, TAIL, 0.62, 0.84, -2.21),
    box(0.4, 0.12, 0.05, TAIL, -0.62, 0.84, -2.21),
  ];
  for (const x of [0.8, -0.8]) for (const z of [1.38, -1.38]) parts.push(part(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 8).rotateZ(Math.PI / 2), RUBBER, x, 0.33, z));
  return merge(parts);
}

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
const LED = '#ff9a1f';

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
    box(0.5, 0.16, 0.03, PLATE, 0, 0.5, 6.09),
    box(0.5, 0.16, 0.03, PLATE, 0, 0.5, -6.09),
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
 * Shared bike dimensions: wheel centres, the bottom bracket, crank length, saddle (its middle, and
 * how far its top is above that) and grips (nose along +z). The saddle is set for a rider of
 * average height (figures.ts pedalPose): the leg not quite straight at the bottom of the stroke.
 */
export const BIKE = {
  wheel: 0.3, front: 0.55, rear: -0.52, bb: [0.27, -0.05] as const, crank: 0.16,
  saddle: [0.83, -0.27] as const, saddleTop: 0.035, grip: [1.0, 0.26] as const, gripX: 0.27,
};

/** Cranks and pedals, turning about the bottom bracket (x axis through it). */
export function bikeCranksGeometry(): THREE.BufferGeometry {
  const [by, bz] = BIKE.bb, c = BIKE.crank;
  return merge([
    ...[1, -1].flatMap((s) => {
      const a = s > 0 ? 0 : Math.PI, py = by + Math.sin(a) * c, pz = bz + Math.cos(a) * c;
      return [beam([s * 0.1, by, bz], [s * 0.12, py, pz], 0.02, 0.012, DARK), box(0.1, 0.022, 0.055, DARK, s * 0.17, py, pz)];
    }),
  ]).translate(0, -by, -bz);
}

/**
 * 共享单车 (docs/art-style.html): 24-inch solid tyres on painted three-spoke rims, a low
 * step-through frame, an enclosed chain case, a black wire basket, a lock box on the rear
 * mudguard with a code plate, no brand anywhere. `cranks`: include the cranks (parked and AI
 * bikes); the player's own bike turns them as a separate part.
 */
function bikeGeometry(cranks: boolean, wheels: boolean): THREE.BufferGeometry {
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
  // Chain case, chainring cover, kickstand.
  parts.push(box(0.025, 0.1, 0.48, BODY, 0.075, 0.285, -0.285));
  parts.push(part(new THREE.CylinderGeometry(0.105, 0.105, 0.035, 14).rotateZ(Math.PI / 2), BODY, 0.078, by, bz));
  parts.push(beam([0.06, by, -0.16], [0.14, 0.02, -0.3], 0.02, 0.02, steel));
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
  if (cranks) parts.push(bikeCranksGeometry().translate(0, by, bz));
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
const riddenBike: (THREE.BufferGeometry | undefined)[] = [];

// ---------- wheels ----------

/** Where a wheel's axle is on a vehicle (nose along +z, m), its radius, and whether it steers. */
export interface WheelSpot {
  x: number;
  y: number;
  z: number;
  r: number;
  steer: boolean;
}

const spot = (x: number, y: number, z: number, steer: boolean): WheelSpot => ({ x, y, z, r: y, steer });

/** Each kind of vehicle's wheels, front ones first. */
export const WHEELS: Record<VehicleType, WheelSpot[]> = {
  [VehicleType.Car]: [spot(0.79, 0.33, CAR_WHEELBASE, true), spot(-0.79, 0.33, CAR_WHEELBASE, true), spot(0.79, 0.33, -CAR_WHEELBASE, false), spot(-0.79, 0.33, -CAR_WHEELBASE, false)],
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
      const R = 0.33, W = 0.22;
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
  const c = (cache[k] ??= { [VehicleType.Car]: carGeometry(wheels), [VehicleType.Ebike]: ebikeGeometry(wheels), [VehicleType.Bus]: busGeometry(wheels), [VehicleType.Bike]: bikeGeometry(true, wheels) });
  return c[type];
}

/** The player's own shared bike: without the cranks, which turn as a part of their own (bikeCranksGeometry). */
export function riddenBikeGeometry(wheels = true): THREE.BufferGeometry {
  return (riddenBike[wheels ? 1 : 0] ??= bikeGeometry(false, wheels));
}

/** Low-detail stand-ins, for vehicles seen from afar. */
export function vehicleGeometryFar(type: VehicleType): THREE.BufferGeometry {
  coarse ??= { [VehicleType.Car]: carCoarse(), [VehicleType.Ebike]: ebikeCoarse(), [VehicleType.Bus]: busCoarse(), [VehicleType.Bike]: bikeCoarse() };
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

/**
 * Material for vehicle geometry: the paint (the instance colour, or `paint`
 * for a single vehicle) tints only the painted panels, so lamps, glass,
 * chrome and plates keep their own colours on a black or red car.
 *
 * Over that, painted wear in the San Andreas manner (docs/art-style.html): bodies a shade lighter
 * up top and darker at the sills, grime and rain streaks, road dirt splashed up the lower body,
 * glass that shows a sky reflection with a diagonal glint instead of flat black, dusty tyres.
 * The vehicles' paint keeps a little gloss: the only shiny material in the game.
 */
export function vehicleMaterial(paint?: THREE.Color): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.12 });
  const uPaint = { value: paint ? paint.clone() : new THREE.Color(1, 1, 1) };
  const uGrime = { value: grimeTexture() };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPaint = uPaint;
    shader.uniforms.uGrime = uGrime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPaint;\nattribute float aKind;\nattribute float aHy;\nuniform vec3 uPaint;\nvarying vec3 vObj;\nvarying vec3 vObjN;\nvarying float vKind;\nvarying float vHy;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position; vObjN = normal; vKind = aKind; vHy = aHy;')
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
        vColor.rgb *= mix(vec3(1.0), paint, aPaint);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uGrime;\nvarying vec3 vObj;\nvarying vec3 vObjN;\nvarying float vKind;\nvarying float vHy;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Project the grime onto the body from the side, the front or above, whichever it faces.
        vec3 an = abs(vObjN);
        vec2 puv = an.x > max(an.y, an.z) ? vObj.zy : (an.z > an.y ? vObj.xy : vObj.xz);
        vec4 wear = texture2D(uGrime, puv * 0.45);
        float low = 1.0 - smoothstep(0.06, 0.5, vHy);
        float kind = floor(vKind + 0.5);
        if (kind < 1.5) {
          // Paint and trim: the light painted on (lighter up top, darker at the sills), grime, road dirt.
          diffuseColor.rgb *= mix(0.8, 1.05, smoothstep(0.08, 0.8, vHy));
          diffuseColor.rgb *= mix(1.0, wear.r * 2.0, kind > 0.5 ? 0.5 : 0.3);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.26, 0.23, 0.2), low * wear.g * 0.75);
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
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float rk = floor(vKind + 0.5);
        roughnessFactor = rk > 1.5 && rk < 2.5 ? 0.12 : rk > 2.5 && rk < 3.5 ? 0.9 : rk > 0.5 && rk < 1.5 ? 0.34 + 0.4 * low * wear.g : 0.6;`,
      );
  };
  material.customProgramCacheKey = () => 'vehicle-paint-worn';
  material.userData.paint = uPaint;
  return material;
}
