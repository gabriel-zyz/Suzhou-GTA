import * as THREE from 'three';

/** Vehicle types, mirrored in scripts/lib/streetscape.mjs (buses only run in traffic, never parked). */
export const VehicleType = { Car: 0, Ebike: 1, Bus: 2 } as const;
export type VehicleType = (typeof VehicleType)[keyof typeof VehicleType];

/** Body colours; instance/material colour multiplies the white body parts. */
export const BODY_COLORS: Record<VehicleType, THREE.Color[]> = {
  // Mostly white, silver and black, as on Chinese streets.
  [VehicleType.Car]: ['#f2f2f0', '#f2f2f0', '#d6d8db', '#1d1f22', '#8d9196', '#a11f24', '#2c4f8f', '#f4f3ef'].map((c) => new THREE.Color(c)),
  [VehicleType.Ebike]: ['#f0f0ee', '#1e1f22', '#b3232a', '#2d5aa0', '#e7d9b8', '#8fbf9f', '#f2b8c6', '#9aa0a6'].map((c) => new THREE.Color(c)),
  // White buses; the livery band is in the model.
  [VehicleType.Bus]: ['#ffffff', '#f6f7f3', '#eef2f4'].map((c) => new THREE.Color(c)),
};

const BODY = '#ffffff';
const GLASS = '#1b2126';
const DARK = '#191919';
const TRIM = '#3a3c40';
const LIGHT = '#f2eedd';
const TAIL = '#b3141b';

function part(geometry: THREE.BufferGeometry, color: string, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = geometry.toNonIndexed();
  g.translate(x, y, z);
  g.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const colors = new Float32Array(g.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

const box = (w: number, h: number, d: number, color: string, x: number, y: number, z: number) => part(new THREE.BoxGeometry(w, h, d), color, x, y, z);

/** Wheel with its axle along x. */
const wheel = (r: number, width: number, x: number, y: number, z: number) =>
  part(new THREE.CylinderGeometry(r, r, width, 10).rotateZ(Math.PI / 2), DARK, x, y, z);

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const arrays = parts.map((p) => p.getAttribute(name).array as Float32Array);
    const out = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
    let offset = 0;
    for (const a of arrays) {
      out.set(a, offset);
      offset += a.length;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  merged.computeBoundingSphere();
  return merged;
}

/** Compact hatchback/sedan, nose along +z, 4.4 m long. */
function carGeometry(): THREE.BufferGeometry {
  const parts = [
    box(1.78, 0.62, 4.4, BODY, 0, 0.58, 0),
    box(1.62, 0.5, 2.1, GLASS, 0, 1.13, -0.25),
    box(1.52, 0.08, 1.85, BODY, 0, 1.42, -0.3),
    box(1.82, 0.22, 0.14, TRIM, 0, 0.42, 2.2),
    box(1.82, 0.22, 0.14, TRIM, 0, 0.42, -2.2),
    box(0.38, 0.13, 0.05, LIGHT, 0.56, 0.74, 2.21),
    box(0.38, 0.13, 0.05, LIGHT, -0.56, 0.74, 2.21),
    box(0.34, 0.12, 0.05, TAIL, 0.6, 0.78, -2.21),
    box(0.34, 0.12, 0.05, TAIL, -0.6, 0.78, -2.21),
  ];
  for (const x of [0.8, -0.8]) for (const z of [1.38, -1.38]) parts.push(wheel(0.33, 0.24, x, 0.33, z));
  return merge(parts);
}

/** Step-through electric scooter (电动车), nose along +z, 1.7 m long. */
function ebikeGeometry(): THREE.BufferGeometry {
  return merge([
    wheel(0.24, 0.09, 0, 0.24, 0.58),
    wheel(0.24, 0.09, 0, 0.24, -0.58),
    box(0.34, 0.1, 0.62, BODY, 0, 0.36, 0.05),
    box(0.36, 0.34, 0.6, BODY, 0, 0.58, -0.36),
    box(0.3, 0.09, 0.56, DARK, 0, 0.8, -0.36),
    box(0.36, 0.72, 0.14, BODY, 0, 0.72, 0.42),
    box(0.06, 0.42, 0.06, TRIM, 0, 0.42, 0.56),
    box(0.62, 0.05, 0.05, TRIM, 0, 1.12, 0.46),
    box(0.16, 0.1, 0.05, LIGHT, 0, 1.0, 0.5),
    box(0.12, 0.06, 0.04, TAIL, 0, 0.74, -0.67),
  ]);
}

const LIVERY = '#14866d';
const LED = '#ff9a1f';

/**
 * 12 m city bus, nose along +z: white body over a green skirt, a dark band of
 * windows, doors on the right (kerb) side, the battery and air-con pods on
 * the roof, and the orange LED route sign over the windscreen.
 */
function busGeometry(): THREE.BufferGeometry {
  const parts = [
    box(2.5, 2.45, 12, BODY, 0, 1.68, 0),
    box(2.53, 0.55, 12.02, LIVERY, 0, 0.73, 0),
    // Side windows, the windscreen and the rear window.
    box(2.54, 1.05, 9.6, GLASS, 0, 1.92, -0.7),
    box(2.3, 1.6, 0.06, GLASS, 0, 1.78, 6.0),
    box(2.1, 0.8, 0.06, GLASS, 0, 2.15, -6.0),
    // Doors on the right: front and middle.
    box(0.05, 2.2, 1.1, GLASS, 1.26, 1.5, 4.9),
    box(0.05, 2.2, 1.3, GLASS, 1.26, 1.5, -0.4),
    // Roof pods, the route sign, lamps and bumpers.
    box(1.7, 0.32, 3.4, BODY, 0, 3.06, 0.6),
    box(1.5, 0.28, 2.2, TRIM, 0, 3.04, -3.6),
    box(1.9, 0.26, 0.06, LED, 0, 2.72, 6.02),
    box(0.4, 0.16, 0.06, LIGHT, 0.85, 0.82, 6.02),
    box(0.4, 0.16, 0.06, LIGHT, -0.85, 0.82, 6.02),
    box(0.3, 0.3, 0.06, TAIL, 0.95, 1.0, -6.02),
    box(0.3, 0.3, 0.06, TAIL, -0.95, 1.0, -6.02),
    box(2.52, 0.28, 0.16, TRIM, 0, 0.5, 6.0),
    box(2.52, 0.28, 0.16, TRIM, 0, 0.5, -6.0),
  ];
  for (const x of [1.05, -1.05]) for (const z of [3.9, -3.4]) parts.push(wheel(0.5, 0.32, x, 0.5, z));
  return merge(parts);
}

let cache: Record<VehicleType, THREE.BufferGeometry> | null = null;

export function vehicleGeometry(type: VehicleType): THREE.BufferGeometry {
  cache ??= { [VehicleType.Car]: carGeometry(), [VehicleType.Ebike]: ebikeGeometry(), [VehicleType.Bus]: busGeometry() };
  return cache[type];
}
