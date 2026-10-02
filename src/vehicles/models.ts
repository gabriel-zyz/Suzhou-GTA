import * as THREE from 'three';

/** Vehicle types, mirrored in scripts/lib/streetscape.mjs (buses only run in traffic, never parked). */
export const VehicleType = { Car: 0, Ebike: 1, Bus: 2 } as const;
export type VehicleType = (typeof VehicleType)[keyof typeof VehicleType];

/** Paint colours; they tint only the painted panels (see vehicleMaterial). */
export const BODY_COLORS: Record<VehicleType, THREE.Color[]> = {
  // Mostly white, silver and black, as on Chinese streets.
  [VehicleType.Car]: ['#f2f2f0', '#f2f2f0', '#d6d8db', '#1d1f22', '#8d9196', '#a11f24', '#2c4f8f', '#f4f3ef'].map((c) => new THREE.Color(c)),
  [VehicleType.Ebike]: ['#f0f0ee', '#1e1f22', '#b3232a', '#2d5aa0', '#e7d9b8', '#8fbf9f', '#f2b8c6', '#9aa0a6'].map((c) => new THREE.Color(c)),
  // White buses; the livery band is in the model.
  [VehicleType.Bus]: ['#ffffff', '#f6f7f3', '#eef2f4'].map((c) => new THREE.Color(c)),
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

/** Tyre with its axle along x, a rim set into it and a hub cap. */
function wheel(r: number, width: number, x: number, y: number, z: number, rim = RIM, segments = 16): THREE.BufferGeometry[] {
  const out = Math.sign(x) || 1;
  return [
    part(new THREE.CylinderGeometry(r, r, width, segments).rotateZ(Math.PI / 2), RUBBER, x, y, z),
    part(new THREE.CylinderGeometry(r * 0.66, r * 0.66, 0.02, segments).rotateZ(Math.PI / 2), rim, x + out * (width / 2), y, z),
    part(new THREE.CylinderGeometry(r * 0.22, r * 0.22, 0.03, 8).rotateZ(Math.PI / 2), TRIM, x + out * (width / 2 + 0.01), y, z),
  ];
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['aPaint', 1]] as const) {
    const arrays = parts.map((p) => p.getAttribute(name).array as Float32Array);
    const out = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
    let offset = 0;
    for (const a of arrays) {
      out.set(a, offset);
      offset += a.length;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(out, size));
  }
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
function carGeometry(): THREE.BufferGeometry {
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
  for (const x of [0.79, -0.79]) for (const z of [CAR_WHEELBASE, -CAR_WHEELBASE]) parts.push(...wheel(R, 0.22, x, R, z));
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
function ebikeGeometry(): THREE.BufferGeometry {
  const steel = '#80868c';
  const parts: THREE.BufferGeometry[] = [
    ...wheel(0.23, 0.09, 0, 0.23, 0.6, RIM, 14),
    ...wheel(0.23, 0.1, 0, 0.23, -0.6, RIM, 14),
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
function busGeometry(): THREE.BufferGeometry {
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
  for (const x of [1.05, -1.05]) {
    for (const z of [3.9, -3.4]) {
      parts.push(...wheel(0.5, 0.32, x, 0.5, z, RIM, 16));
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

let cache: Record<VehicleType, THREE.BufferGeometry> | null = null;
let coarse: Record<VehicleType, THREE.BufferGeometry> | null = null;

export function vehicleGeometry(type: VehicleType): THREE.BufferGeometry {
  cache ??= { [VehicleType.Car]: carGeometry(), [VehicleType.Ebike]: ebikeGeometry(), [VehicleType.Bus]: busGeometry() };
  return cache[type];
}

/** Low-detail stand-ins, for vehicles seen from afar. */
export function vehicleGeometryFar(type: VehicleType): THREE.BufferGeometry {
  coarse ??= { [VehicleType.Car]: carCoarse(), [VehicleType.Ebike]: ebikeCoarse(), [VehicleType.Bus]: busCoarse() };
  return coarse[type];
}

/**
 * Material for vehicle geometry: the paint (the instance colour, or `paint`
 * for a single vehicle) tints only the painted panels, so lamps, glass,
 * chrome and plates keep their own colours on a black or red car.
 */
export function vehicleMaterial(paint?: THREE.Color): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.18 });
  const uPaint = { value: paint ? paint.clone() : new THREE.Color(1, 1, 1) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPaint = uPaint;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPaint;\nuniform vec3 uPaint;')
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
  };
  material.customProgramCacheKey = () => 'vehicle-paint';
  material.userData.paint = uPaint;
  return material;
}
