// The player's hair (ISSUES P17): grown from the real skull of the men's body (bodyMesh.ts) rather
// than an ellipsoid shell, so it sits on the head instead of on top of it like a brick. Clipped short
// at the sides and the back, longer textured locks on top swept forward, the fringe lifting off the
// forehead. Every vertex carries how freely it moves (aFlex: 0 at the scalp, 1 at a long lock's
// tip), which the hair material multiplies by the figure's sway (figures.ts HairSway) so the locks
// lag a little behind the head as the player walks, turns and stops.
//
// Built in the head joint's frame of the body's bind pose (the joint at the middle of the skull,
// not rotated): figures.ts puts it with the head's frame before it's scaled for the old hair.

import * as THREE from 'three';
import { REGION, type BodyShape } from './bodyMesh';
import { BONE } from './mocap';

const TAU = Math.PI * 2;

/** Distance from the head joint to the skin along a direction (head space, unit vector). */
type Scalp = (dir: THREE.Vector3) => number;

/** The scalp of the body's head, sampled on a grid of directions from the head joint. */
function scalpOf(shape: BodyShape): Scalp {
  const g = shape.lods[0];
  const pos = g.getAttribute('position'), reg = g.getAttribute('aRegion'), index = g.getIndex()!;
  const joint = new THREE.Vector3().setFromMatrixPosition(shape.bindInverse[BONE.head].clone().invert());
  const tris: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    if (reg.getX(a) !== REGION.head && reg.getX(b) !== REGION.head && reg.getX(c) !== REGION.head) continue;
    for (const v of [a, b, c]) tris.push(pos.getX(v) - joint.x, pos.getY(v) - joint.y, pos.getZ(v) - joint.z);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  const origin = new THREE.Vector3();
  // Rows down from the crown to below the ears, columns round from the face.
  const ROWS = 36, COLS = 64, TOP = 0.8 * Math.PI;
  const table = new Float32Array((ROWS + 1) * COLS);
  const d = new THREE.Vector3();
  let fallback = 0.1;
  for (let r = 0; r <= ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      dirOf((r / ROWS) * TOP, (c / COLS) * TAU, d);
      ray.set(origin, d);
      const hits = ray.intersectObject(mesh, false);
      // The outermost skin that way (the ear, rather than the head behind it, is ignored by the hair anyway).
      const dist = hits.length ? hits[hits.length - 1].distance : fallback;
      table[r * COLS + c] = dist;
      fallback = dist;
    }
  }
  geo.dispose();
  return (dir) => {
    const theta = Math.acos(THREE.MathUtils.clamp(dir.y, -1, 1));
    let phi = Math.atan2(dir.x, dir.z);
    if (phi < 0) phi += TAU;
    const fr = Math.min(ROWS - 1e-4, (theta / TOP) * ROWS), fc = (phi / TAU) * COLS;
    const r0 = Math.floor(fr), c0 = Math.floor(fc) % COLS, c1 = (c0 + 1) % COLS;
    const tr = fr - r0, tc = fc - Math.floor(fc);
    const at = (r: number, c: number) => table[r * COLS + c];
    return THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(at(r0, c0), at(r0, c1), tc),
      THREE.MathUtils.lerp(at(r0 + 1, c0), at(r0 + 1, c1), tc), tr);
  };
}

/** The unit direction `theta` down from the crown and `phi` round from the face (toward +x, the figure's left). */
function dirOf(theta: number, phi: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(Math.sin(theta) * Math.sin(phi), Math.cos(theta), Math.sin(theta) * Math.cos(phi));
}

/**
 * Where the hair stops, down from the crown (rad), round the head (phi from the face): high on the
 * forehead, receding a little at the temples, a short sideburn in front of the ear, above the ear,
 * and down to the nape.
 */
function hairline(phi: number): number {
  const a = Math.abs(Math.atan2(Math.sin(phi), Math.cos(phi)));
  let i = 1;
  while (i < HAIRLINE.length - 1 && HAIRLINE[i][0] < a) i++;
  const [a0, t0] = HAIRLINE[i - 1], [a1, t1] = HAIRLINE[i];
  return Math.PI * THREE.MathUtils.lerp(t0, t1, THREE.MathUtils.smoothstep(a, a0, a1));
}
/** The hairline round the head: [rad from the face, how far down from the crown (×π)]. */
const HAIRLINE = [
  [0, 0.3], [0.62, 0.28], [1.0, 0.36], [1.2, 0.55], [1.32, 0.47], [1.75, 0.46], [2.0, 0.56], [2.5, 0.63], [Math.PI, 0.64],
] as const;

/** How thick the hair is above the skin (m): a little on top under the locks, faded close at the sides and nape. */
function thickness(theta: number, phi: number): number {
  const a = Math.abs(Math.atan2(Math.sin(phi), Math.cos(phi)));
  const top = 1 - THREE.MathUtils.smoothstep(theta, 0.22 * Math.PI, 0.42 * Math.PI);
  const nape = THREE.MathUtils.smoothstep(theta, 0.5 * Math.PI, hairline(phi));
  return 0.0035 + 0.007 * top - 0.002 * nape * THREE.MathUtils.smoothstep(a, 1.5, 2.5);
}

interface Out { pos: number[]; nor: number[]; uv: number[]; col: number[]; flex: number[] }

/** The cap: a grid of rows from the crown down to the hairline, laid on the skin. */
function cap(scalp: Scalp, out: Out, cols: number, rows: number): void {
  const d = new THREE.Vector3(), p = new THREE.Vector3();
  const grid: THREE.Vector3[][] = [];
  for (let r = 0; r <= rows; r++) {
    const row: THREE.Vector3[] = [];
    for (let c = 0; c <= cols; c++) {
      const phi = (c / cols) * TAU, t = r / rows;
      const theta = t * hairline(phi);
      dirOf(Math.max(theta, 1e-3), phi, d);
      p.copy(d).multiplyScalar(scalp(d) + thickness(theta, phi));
      row.push(p.clone());
    }
    grid.push(row);
  }
  const n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const put = (r: number, c: number) => {
    const v = grid[r][c];
    // Normal from the neighbouring points (round and down the head).
    e1.subVectors(grid[r][(c + 1) % (cols + 1)], grid[r][(c + cols - 1) % (cols + 1)]);
    e2.subVectors(grid[Math.min(rows, r + 1)][c], grid[Math.max(0, r - 1)][c]);
    n.crossVectors(e2, e1).normalize();
    if (n.dot(v) < 0) n.negate();
    if (r === 0) n.set(0, 1, 0);
    out.pos.push(v.x, v.y, v.z);
    out.nor.push(n.x, n.y, n.z);
    // Strands run down the head; the ragged tips of the texture (v near 0) along the hairline.
    out.uv.push((c / cols) * 4, 1 - r / rows);
    const k = 0.55 + 0.45 * THREE.MathUtils.smoothstep(n.y, -0.3, 0.9);
    out.col.push(k, k, k);
    out.flex.push(0);
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      put(r, c); put(r + 1, c); put(r + 1, c + 1);
      put(r, c); put(r + 1, c + 1); put(r, c + 1);
    }
  }
}

/**
 * One lock: from a root on the top of the head, along the skin toward `heading` (phi to aim for at
 * the hairline), lifting off it, and past the hairline straight on, drooping a little: a flat
 * tapering tube, diamond in section, its tip pointed by the texture's ragged end.
 */
function lock(scalp: Scalp, out: Out, theta0: number, phi0: number, heading: number, length: number, width: number, lift: number, segs: number, rnd: () => number): void {
  const d = new THREE.Vector3();
  const path: THREE.Vector3[] = [];
  const end = hairline(heading);
  // Step down the head in angle, so the lock lies along the skin; its length sets how far it goes.
  let theta = theta0, phi = phi0, last: THREE.Vector3;
  const step = length / segs;
  const surf = (th: number, ph: number, s: number) => {
    dirOf(Math.max(th, 1e-3), ph, d);
    return d.clone().multiplyScalar(scalp(d) + thickness(th, ph) + lift * (0.3 + 0.7 * Math.sin(Math.min(1, s / length) * Math.PI * 0.6)));
  };
  last = surf(theta, phi, 0);
  path.push(last);
  // Setting off down the head toward the hairline.
  const dir = surf(theta + 0.03, phi + (heading - phi) * 0.1, 0).sub(last).normalize();
  // Past the hairline only so far: a fringe lifting off the forehead, not over the eyes.
  let over = 0;
  for (let i = 1; i <= segs; i++) {
    const s = i * step;
    if (theta < end - 0.04) {
      // Toward the hairline at `heading`, a little at a time, so locks fan out from the crown.
      let target = theta;
      let p = last;
      while (p.distanceTo(last) < step && target < end) {
        target += 0.01;
        phi += (heading - phi) * 0.06;
        p = surf(target, phi, s);
      }
      theta = target;
      dir.subVectors(p, last).normalize();
      last = p;
      path.push(p);
    } else {
      if (++over > 2) break;
      // Straight on, lifting off the skin, then falling a little.
      dir.addScaledVector(last.clone().normalize(), over === 1 ? 0.25 : -0.1);
      dir.y -= over === 1 ? 0 : 0.15;
      dir.normalize();
      last = last.clone().addScaledVector(dir, step * 0.8);
      path.push(last);
    }
  }
  const n = new THREE.Vector3(), side = new THREE.Vector3(), t = new THREE.Vector3(), up = new THREE.Vector3();
  const ring: THREE.Vector3[][] = [];
  const normals: THREE.Vector3[][] = [];
  const twist = (rnd() - 0.5) * 0.6;
  for (let i = 0; i < path.length; i++) {
    const p = path[i];
    t.subVectors(path[Math.min(path.length - 1, i + 1)], path[Math.max(0, i - 1)]).normalize();
    up.copy(p).normalize();
    side.crossVectors(t, up).normalize();
    n.crossVectors(side, t).normalize();
    side.applyAxisAngle(t, twist);
    n.applyAxisAngle(t, twist);
    const f = i / (path.length - 1);
    // Full at the root, tapering to a point.
    const w = width * (1 - 0.75 * f ** 1.4) * 0.5, h = width * 0.16 * (1 - 0.6 * f);
    const pts = [p.clone().addScaledVector(n, h), p.clone().addScaledVector(side, w), p.clone().addScaledVector(n, -h * 0.4), p.clone().addScaledVector(side, -w)];
    ring.push(pts);
    normals.push([n.clone(), side.clone(), n.clone().negate(), side.clone().negate()]);
  }
  const u0 = rnd();
  for (let i = 0; i < path.length - 1; i++) {
    for (let k = 0; k < 4; k++) {
      const k1 = (k + 1) % 4;
      const corner = (j: number, kk: number) => {
        const v = ring[j][kk], nn = normals[j][kk].clone().add(normals[j][(kk + 1) % 4]).normalize();
        // The top of the lock catches the light; its underside is in its own shade.
        const f = j / (path.length - 1);
        out.pos.push(v.x, v.y, v.z);
        out.nor.push(nn.x, nn.y, nn.z);
        out.uv.push(u0 + kk * 0.08, 1 - f * 0.97);
        const k2 = (kk === 2 ? 0.55 : 0.8) + 0.25 * THREE.MathUtils.smoothstep(nn.y, -0.2, 0.9);
        out.col.push(k2, k2, k2);
        // Stiff at the root, free at the tip; the longer the lock the freer.
        out.flex.push(f ** 1.6 * (length / 0.07));
      };
      corner(i, k); corner(i + 1, k); corner(i + 1, k1);
      corner(i, k); corner(i + 1, k1); corner(i, k1);
    }
  }
}

const made = new WeakMap<BodyShape, THREE.BufferGeometry>();

/** The player's hair on the body `shape` (a copy for each set of parts), or null if it isn't loaded. */
export function heroHairGeometry(shape: BodyShape | undefined): THREE.BufferGeometry | null {
  if (!shape) return null;
  let g = made.get(shape);
  if (!g) made.set(shape, (g = build(shape)));
  return g.clone();
}

function build(shape: BodyShape): THREE.BufferGeometry {
  const scalp = scalpOf(shape);
  const out: Out = { pos: [], nor: [], uv: [], col: [], flex: [] };
  cap(scalp, out, 40, 12);
  let seed = 7;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  // Locks rooted in rings round the crown, longer toward the front, combed forward and a little to
  // the figure's right (a loose side sweep); the back of the top combed down short.
  const RINGS = [[0.03, 6], [0.09, 12], [0.15, 16], [0.21, 20], [0.26, 24]] as const;
  for (const [ring, count] of RINGS) {
    for (let i = 0; i < count; i++) {
      const around = ((i + rnd() * 0.6) / count) * TAU + ring * 3;
      // Round from the face, -π to π.
      const a = Math.atan2(Math.sin(around), Math.cos(around)), phi = a;
      const front = Math.cos(a);
      const theta = ring * Math.PI + (rnd() - 0.5) * 0.04;
      if (front < -0.35) {
        // The back of the top: short, down toward the crown's whorl and the nape.
        lock(scalp, out, theta, phi, phi + (rnd() - 0.5) * 0.3, 0.035 + rnd() * 0.01, 0.03, 0.003, 3, rnd);
        continue;
      }
      // Forward, the sides swept forward and down, all leaning a little to the right (-x).
      const heading = a * 0.35 - 0.18 + (rnd() - 0.5) * 0.25;
      const length = 0.05 + 0.025 * Math.max(0, front) + rnd() * 0.012;
      lock(scalp, out, theta, phi, heading, length, 0.032 + rnd() * 0.01, 0.004 + 0.005 * Math.max(0, front), 6, rnd);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(out.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(out.col, 3));
  g.setAttribute('aFlex', new THREE.Float32BufferAttribute(out.flex, 1));
  return g;
}
