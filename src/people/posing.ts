import * as THREE from 'three';

// Poses made by hand rather than from a clip (swimming, a ladder, a vault, a roll): each bone's turn
// in the figure's frame (y up, facing +z, its left +x), as mocap.ts has them.

const bx = new THREE.Vector3(), by = new THREE.Vector3(), bz = new THREE.Vector3(), basis = new THREE.Matrix4();
const d3 = new THREE.Vector3(), f3 = new THREE.Vector3();

/** A bone's turn: `up` along it towards its parent (the spine up, a limb back to its joint), its front as near `front` as it goes. */
export function frameTo(q: THREE.Quaternion, up: THREE.Vector3, front: THREE.Vector3): void {
  by.copy(up).normalize();
  bz.copy(front).addScaledVector(by, -front.dot(by));
  if (bz.lengthSq() < 1e-4) bz.set(0, 0, 1).addScaledVector(by, -by.z);
  if (bz.lengthSq() < 1e-4) bz.set(0, 1, 0).addScaledVector(by, -by.y);
  bz.normalize();
  bx.crossVectors(by, bz);
  basis.makeBasis(bx, by, bz);
  q.setFromRotationMatrix(basis);
}

/** Into the trunk's frame leant forward by `a` (x left, y up the spine, z out of the chest): a direction in the figure's. */
export function lean(v: [number, number, number], a: number, out: THREE.Vector3): THREE.Vector3 {
  const c = Math.cos(a), s = Math.sin(a);
  // y up the spine: (0, c, s); z the chest's front: (0, -s, c).
  return out.set(v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c).normalize();
}

/** A limb pointing along `dir` (from its joint out to its end, the trunk's frame leant by `a`), its front `front`. */
export function limb(q: THREE.Quaternion, dir: [number, number, number], a: number, front: [number, number, number]): void {
  lean(dir, a, d3).negate();
  lean(front, a, f3);
  frameTo(q, d3, f3);
}

export type Dir = [number, number, number];
export const mix = (a: Dir, b: Dir, t: number): Dir => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const ease = (t: number) => t * t * (3 - 2 * t);

/** Keyframed directions through a stroke (u 0..1): [time, upper/thigh, fore/shin] for the left side (x flips for the right). */
export type Keys = [number, Dir, Dir][];
export function along(keys: Keys, u: number, s: number): [Dir, Dir] {
  let i = 0;
  while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
  const [t0, a0, b0] = keys[i], [t1, a1, b1] = keys[i + 1];
  const t = ease(Math.min(1, Math.max(0, (u - t0) / (t1 - t0 || 1))));
  const side = (v: Dir): Dir => [v[0] * s, v[1], v[2]];
  return [side(mix(a0, a1, t)), side(mix(b0, b1, t))];
}

