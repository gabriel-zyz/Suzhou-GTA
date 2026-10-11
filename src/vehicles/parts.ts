import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// The pieces every vehicle model is put together from (models.ts, cars.ts): parts of one colour, each
// tagged with what it's made of for the shader (vehicleMaterial), merged into one geometry.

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

/** Painted panels: the only colour the paint multiplies. */
export const BODY = '#ffffff';
export const GLASS = '#1b2126';
export const DARK = '#191919';
export const RUBBER = '#141414';
export const TRIM = '#3a3c40';
export const CHROME = '#c4c8cc';
export const RIM = '#aeb3b9';
export const LIGHT = '#f2eedd';
export const DRL = '#fbfaf2';
export const TAIL = '#b3141b';
export const AMBER = '#e8902a';
export const LED = '#ff9a1f';
/** Blue number plates (蓝牌), white lettering suggested by a lighter border; green ones for new-energy cars (绿牌). */
export const PLATE = '#1f4ea3';
export const PLATE_GREEN = '#3f9b5a';
export const PLATE_EDGE = '#e9edf2';
/** The inside of a car: seats, dashboard, headlining. */
export const CABIN = '#2b2c2f';

/**
 * What a part is made of (vertex attribute aKind), for the painted wear and the lamps in
 * vehicleMaterial: 0 trim, 1 paint, 2 glass, 3 rubber, 4 a lamp lit with the lights (the e-bikes'
 * and the buses'), 5 a tail lamp (dim with the lights, bright braking), 6 an indicator (left or
 * right by which side of the car it's on), 7 a reversing lamp, 8 a daytime running lamp, 9 the
 * inside of a car, 10 a sign that glows (a taxi's roof light), 11 a number plate (lettered from
 * plates.ts's atlas, see plateFace) or a word painted on, 12 the tailpipe (trim, gone on a car with
 * green plates: a new-energy car has none), 13 chrome or gloss black (it mirrors the street: V21),
 * 14 a screen in the dashboard (lit while the car is), 15 and 16 the red and blue of a beacon (they
 * flash while the sirens are on), 17 a wheel's rim (polished metal), from 18 the eight things a car may or
 * may not carry (prop slots: shown by the car's traits, cars.ts carTraits), and 26 the inside of a
 * bus, lit after dark while it runs (bus.ts).
 */
export const KIND = { trim: 0, paint: 1, glass: 2, rubber: 3, lamp: 4, tail: 5, indicator: 6, reverse: 7, drl: 8, cabin: 9, sign: 10, plate: 11, pipe: 12, chrome: 13, screen: 14, beaconRed: 15, beaconBlue: 16, rim: 17, prop0: 18, litCabin: 26 } as const;

export function kindOf(color: string): number {
  if (color === BODY) return KIND.paint;
  if (color === GLASS) return KIND.glass;
  if (color === RUBBER) return KIND.rubber;
  if (color === CABIN) return KIND.cabin;
  return [LIGHT, DRL, TAIL, AMBER, LED].includes(color) ? KIND.lamp : KIND.trim;
}

/** A part of one colour, moved to (x, y, z); `kind` overrides what kindOf makes of the colour. */
export function part(geometry: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0, kind?: number): THREE.BufferGeometry {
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
  g.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(n).fill(kind ?? kindOf(color)), 1));
  return g;
}

export const box = (w: number, h: number, d: number, color: string, x: number, y: number, z: number, kind?: number) => part(new THREE.BoxGeometry(w, h, d), color, x, y, z, kind);

/**
 * A number plate (or a painted word) w × h facing +z, `d` thick, at (x, y, z): kind plate, its
 * colour holding where each vertex is on it (r across, g up) and which kind of plate it is (b, a
 * plates.ts plateCode), for the shader to letter it from the atlas.
 */
export function plateFace(w: number, h: number, d: number, code: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  const g = part(new THREE.BoxGeometry(w, h, d), PLATE, 0, 0, 0, KIND.plate);
  const pos = g.getAttribute('position'), col = g.getAttribute('color');
  for (let i = 0; i < pos.count; i++) col.setXYZ(i, pos.getX(i) / w + 0.5, pos.getY(i) / h + 0.5, code);
  return g.translate(x, y, z);
}

/** A bar of section w × h from a to b ([x, y, z]); its h side stays as upright as the direction allows. */
export function beam(a: number[], b: number[], w: number, h: number, color: string, kind?: number): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = A.distanceTo(B);
  const g = new THREE.BoxGeometry(w, h, len);
  const m = new THREE.Matrix4().lookAt(A, B, Math.abs(B.y - A.y) > 0.98 * len ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0));
  // lookAt points -z at the target; the box spans z, so either way round is fine.
  g.applyMatrix4(m);
  const mid = A.add(B).multiplyScalar(0.5);
  return part(g, color, mid.x, mid.y, mid.z, kind);
}

/** A side profile ([z, y] points, counter-clockwise) extruded across the width, centred on x. */
export function profile(points: [number, number][], width: number, color: string, x = 0, bevel = 0): THREE.BufferGeometry {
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

/** The attributes every vehicle geometry has, and their sizes. */
const ATTRIBUTES = [['position', 3], ['normal', 3], ['color', 3], ['aPaint', 1], ['aKind', 1]] as const;

/** Parts into one geometry, with the height up the body (aHy) for the painted light and road dirt. */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  parts = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  const merged = new THREE.BufferGeometry();
  for (const [name, size] of ATTRIBUTES) {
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

/**
 * The same geometry with its corners that are alike stored once (ISSUES V21): a car's smooth panels
 * share most of theirs, so it takes about a third of the memory, here and on the GPU.
 */
export function indexed(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = mergeVertices(g, 1e-5);
  out.boundingBox = g.boundingBox;
  out.boundingSphere = g.boundingSphere;
  if (!out.boundingSphere) out.computeBoundingSphere();
  return out;
}

export const mirrored = (fn: (s: number) => THREE.BufferGeometry | THREE.BufferGeometry[]) => [1, -1].flatMap((s) => fn(s));
