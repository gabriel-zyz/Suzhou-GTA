import * as THREE from 'three';
import { Facade } from './facadeAtlas';
import type { Surface } from './meshBuilder';

// 拙政园 and 狮子林's Blender roofs (zhuozheng_garden.py, shizilin_garden.py) in the town's 小青瓦 picture (ISSUES B220):
// before, each slope carried raised strips for its tile rows, and they read as corrugated sheet, fanned out from the
// corners like a folding fan's ribs and stood up as saw teeth along the ridges (both judges, 第四轮). Here each roof
// triangle gets the picture laid square to its own slope: u along the eave (m), v up the slope (plan distance), so the
// rows run straight down every slope and stop at the hips, as tiles do. The ridges, hips and eave boards stay the model's.

const ab = new THREE.Vector3(), ac = new THREE.Vector3(), n = new THREE.Vector3();
/** Plan metres of slope a tile row's picture repeats over in v (the atlas's courses, the town's roofs' scale). */
const SLOPE = 1.25;

/** The roof picture's surface for one roof triangle (three's axes, y up); undefined for a face too steep or too flat. */
export function roofSurface(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, seed: number): Surface | undefined {
  ab.subVectors(b, a);
  ac.subVectors(c, a);
  n.crossVectors(ab, ac);
  if (n.lengthSq() < 1e-12) return undefined;
  n.normalize();
  if (n.y < 0) n.negate();
  const h = Math.hypot(n.x, n.z);
  if (n.y < 0.12 || h < 0.04) return undefined;
  // Down the slope in plan (dx, dz), and along the eave (ex, ez).
  const dx = n.x / h, dz = n.z / h, ex = -dz, ez = dx;
  const uv = (p: THREE.Vector3): [number, number] => [(p.x * ex + p.z * ez) / 2, -(p.x * dx + p.z * dz) * SLOPE];
  return { kind: Facade.Roof, seed, uv: [uv(a), uv(b), uv(c)] };
}

/** The garden halls' lattice picture (长窗) on a model face that carries its own uvs (u in tiles, v in m). */
export function latticeSurface(uv: Float32Array, t: number, seed: number): Surface {
  return { kind: Facade.GardenFront, seed, uv: [[uv[t], uv[t + 1]], [uv[t + 2], uv[t + 3]], [uv[t + 4], uv[t + 5]]] };
}

/** White under the roof picture (the town's roofs' tint, buildings.ts TINT.roof[0]). */
export const ROOF_TINT = new THREE.Color('#ffffff');
