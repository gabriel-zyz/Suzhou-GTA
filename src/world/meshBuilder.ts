import * as THREE from 'three';
import { noteTexture } from './textureSize';

/**
 * Texture mapping for one face: which facade kind to draw (0 = untextured),
 * a per-building seed for variant picks, and per-vertex facade coordinates
 * (x in bays along the wall, y in meters above ground).
 */
export interface Surface {
  kind: number;
  seed: number;
  uv: [number, number][];
  /** ?real=1 only (world/realWalls.ts wallTopCode): the wall top's height for the shade under the eaves; 0 or absent, none. */
  top?: number;
}

/**
 * ?real=1: a third facade component per vertex, the wall top's code (world/realWalls.ts WALL_TOP, the same test);
 * without it the two as ever. (Read here, not from realLook.ts: scripts/lib/waterOffStreets.mjs loads this module in
 * Node, where there is no `location` for realLook to read.)
 */
const QUERY = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const FACADE_SIZE = QUERY?.get('real') === '1' && Number(QUERY.get('reallayers') ?? 3) >= 2 ? 3 : 2;

type Typed = Float32Array | Int8Array | Uint16Array;

/**
 * A growable typed array: millions of vertices without the memory of plain
 * number arrays. Normals, colours and facade codes go in small integer types.
 */
class Grow<T extends Typed> {
  a: T;
  n = 0;
  constructor(private readonly make: (n: number) => T) {
    this.a = make(1024);
  }
  push(x: number, y: number, z?: number): void {
    const need = this.n + (z === undefined ? 2 : 3);
    if (need > this.a.length) {
      const b = this.make(Math.max(need, this.a.length * 2));
      b.set(this.a.subarray(0, this.n));
      this.a = b;
    }
    this.a[this.n++] = x;
    this.a[this.n++] = y;
    if (z !== undefined) this.a[this.n++] = z;
  }
  /** An exact-size copy; the growing buffer is let go. */
  take(): T {
    const out = this.a.slice(0, this.n) as T;
    this.a = this.make(0);
    this.n = 0;
    return out;
  }
}

const unit = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 127);
const shade = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 65535);

/** Static geometry never reads its arrays again once they are on the GPU: let them go then. */
function dropArray(this: THREE.BufferAttribute): void {
  (this as unknown as { array: null }).array = null;
}

/** Whether this geometry's arrays are let go once uploaded (releaseAfterUpload was called on it). */
export const releasesAfterUpload = (g: THREE.BufferGeometry): boolean => (g.getAttribute('position') as unknown as { onUploadCallback?: unknown })?.onUploadCallback === dropArray;

/**
 * Lets a geometry's vertex arrays go once uploaded, for meshes that never
 * change; their bounding volumes must be computed first.
 */
export function releaseAfterUpload(g: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const a of Object.values(g.attributes)) if (a instanceof THREE.BufferAttribute) a.onUpload(dropArray);
  g.index?.onUpload(dropArray);
  return g;
}

/**
 * Folds a group's plain meshes into one BatchedMesh a material (ISSUES F21): one multi-draw call for the
 * lot instead of one a tile, each still frustum-culled (and distance-culled, distanceCull.ts) on its own.
 * For static groups built once whose meshes nothing else reaches into (the poles, the wires, the shop
 * plugs; the buildings do it themselves). Instanced meshes and groups inside are left as they are.
 */
export function batchStatic(group: THREE.Object3D): void {
  // (Not fat lines: LineSegments2 is a Mesh of instanced segments, and batched it drew nothing, so the poles' lines and
  // the lanes' wires were never seen anywhere; B3 桃花坞大街 road re-sweep.)
  const meshes = group.children.filter((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh && !(o as unknown as THREE.BatchedMesh).isBatchedMesh && !(o as unknown as { isLineSegments2?: boolean }).isLineSegments2);
  const byLook = new Map<string, THREE.Mesh[]>();
  const materials = new Map<string, THREE.Material>();
  for (const m of meshes) {
    const mat = m.material as THREE.Material;
    const key = `${mat.uuid}|${m.castShadow ? 1 : 0}|${m.receiveShadow ? 1 : 0}|${m.renderOrder}`;
    if (!byLook.has(key)) { byLook.set(key, []); materials.set(key, mat); }
    byLook.get(key)!.push(m);
  }
  for (const [key, list] of byLook) {
    if (list.length < 2) continue;
    // All unindexed: an indexed BatchedMesh reads its index array every frame (the multi-draw offsets),
    // which releaseAfterUpload lets go of; these groups are small enough not to mind the extra vertices.
    const geometries = list.map((m) => (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry));
    const verts = geometries.reduce((n, g) => n + g.getAttribute('position').count, 0);
    const mesh = new THREE.BatchedMesh(list.length, verts, 0, materials.get(key)!);
    list.forEach((m, i) => {
      m.updateMatrix();
      mesh.setMatrixAt(mesh.addInstance(mesh.addGeometry(geometries[i])), m.matrix);
      group.remove(m);
      m.geometry.dispose();
    });
    mesh.castShadow = list[0].castShadow;
    mesh.receiveShadow = list[0].receiveShadow;
    mesh.renderOrder = list[0].renderOrder;
    mesh.sortObjects = false;
    mesh.matrixAutoUpdate = false;
    mesh.computeBoundingSphere();
    mesh.name = `${group.name}-batch`;
    releaseAfterUpload(mesh.geometry);
    group.add(mesh);
  }
}

/**
 * Lets a canvas texture's canvas shrink to nothing once it is on the GPU, for
 * atlases painted once that no other texture uses: browsers count canvas
 * memory against the page (Safari on phones especially).
 */
export function releaseCanvasAfterUpload<T extends THREE.Texture>(t: T): T {
  // (At half size on the low picture tier, before it goes: textureSize.ts.)
  noteTexture(t);
  t.onUpdate = () => {
    const c = t.image as HTMLCanvasElement | undefined;
    if (c && 'getContext' in c) c.width = c.height = 1;
    t.onUpdate = null;
  };
  return t;
}

/**
 * Accumulates flat-shaded, vertex-coloured triangles into one BufferGeometry,
 * so each world layer (buildings, roads, water...) is a single draw call.
 * Per vertex: position (3 floats), normal (3 bytes), colour (3 shorts),
 * facade kind and seed (2 shorts) and facade coordinates (2 floats), 30
 * bytes rather than 48 as floats.
 */
export class MeshBuilder {
  private readonly pos = new Grow((n) => new Float32Array(n));
  private readonly nor = new Grow((n) => new Int8Array(n));
  private readonly col = new Grow((n) => new Uint16Array(n));
  private readonly fac = new Grow((n) => new Uint16Array(n));
  private readonly fuv = new Grow((n) => new Float32Array(n));
  private readonly ab = new THREE.Vector3();
  private readonly ac = new THREE.Vector3();
  private readonly n = new THREE.Vector3();

  get triangleCount(): number {
    return this.pos.n / 9;
  }

  /** Number of position floats so far: a mark for `lift`. */
  get mark(): number {
    return this.pos.n;
  }

  /** Raises everything added since `mark` by `dy` (a building standing on a garden hill, ISSUES G13). */
  lift(mark: number, dy: number): void {
    for (let i = mark + 1; i < this.pos.n; i += 3) this.pos.a[i] += dy;
  }

  /** Turns the normals of everything added since `mark` out from a centre: a round thing smooth-shaded (the stone balls, B238). */
  roundFrom(mark: number, c: THREE.Vector3): void {
    for (let i = mark; i + 2 < this.pos.n; i += 3) {
      const x = this.pos.a[i] - c.x, y = this.pos.a[i + 1] - c.y, z = this.pos.a[i + 2] - c.z, l = Math.hypot(x, y, z) || 1;
      this.nor.a[i] = unit(x / l); this.nor.a[i + 1] = unit(y / l); this.nor.a[i + 2] = unit(z / l);
    }
  }

  /**
   * Adds a triangle. When `facing` is given the winding is flipped if needed
   * so the face normal points along it. `surface.uv` holds the 3 vertices' uvs.
   */
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: THREE.Color, facing?: THREE.Vector3, surface?: Surface): void {
    this.ab.subVectors(b, a);
    this.ac.subVectors(c, a);
    this.n.crossVectors(this.ab, this.ac);
    if (this.n.lengthSq() < 1e-10) return;
    this.n.normalize();
    let order = [0, 1, 2];
    if (facing && this.n.dot(facing) < 0) {
      this.n.negate();
      [b, c] = [c, b];
      order = [0, 2, 1];
    }
    const verts = [a, b, c];
    for (let i = 0; i < 3; i++) {
      const v = verts[i];
      this.pos.push(v.x, v.y, v.z);
      this.nor.push(unit(this.n.x), unit(this.n.y), unit(this.n.z));
      this.col.push(shade(color.r), shade(color.g), shade(color.b));
      this.fac.push(surface?.kind ?? 0, Math.round(surface?.seed ?? 0) & 0xffff, FACADE_SIZE === 3 ? surface?.top ?? 0 : undefined);
      const uv = surface?.uv[order[i]];
      this.fuv.push(uv?.[0] ?? 0, uv?.[1] ?? 0);
    }
  }

  /** Quad a-b-c-d (in order around the edge); `surface.uv` holds the 4 corners' uvs. */
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: THREE.Color, facing?: THREE.Vector3, surface?: Surface): void {
    const s1 = surface && { ...surface, uv: [surface.uv[0], surface.uv[1], surface.uv[2]] };
    const s2 = surface && { ...surface, uv: [surface.uv[0], surface.uv[2], surface.uv[3]] };
    this.tri(a, b, c, color, facing, s1);
    this.tri(a, c, d, color, facing, s2);
  }

  /**
   * The geometry, which lets its arrays go once uploaded (see
   * releaseAfterUpload). The builder is emptied, so build each only once.
   */
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.take(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.take(), 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.take(), 3, true));
    g.setAttribute('aFacade', new THREE.BufferAttribute(this.fac.take(), FACADE_SIZE));
    g.setAttribute('aFUV', new THREE.BufferAttribute(this.fuv.take(), 2));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return releaseAfterUpload(g);
  }
}

/** Map-space (x = east, y = north) to scene-space vector. */
export function v3(x: number, north: number, y = 0): THREE.Vector3 {
  return new THREE.Vector3(x, y, -north);
}

/** Splits a flat [x, y, ...] list into Vector2s in map space. */
export function toVec2(flat: number[]): THREE.Vector2[] {
  const out: THREE.Vector2[] = [];
  for (let i = 0; i < flat.length; i += 2) out.push(new THREE.Vector2(flat[i], flat[i + 1]));
  return out;
}

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Triangulates a map-space polygon (with holes) as a horizontal face at height y.
 * With `texture`, the face samples that facade kind using map meters / scale as uv.
 */
export function addFlatPolygon(
  builder: MeshBuilder, outer: number[], holes: number[][] | undefined, y: number, color: THREE.Color,
  texture?: { kind: number; seed: number; scale: number },
): void {
  const contour = toVec2(outer);
  const holeRings = (holes ?? []).map(toVec2);
  const faces = THREE.ShapeUtils.triangulateShape(contour, holeRings);
  const all = contour.concat(...holeRings);
  for (const [i, j, k] of faces) {
    const [a, b, c] = [all[i], all[j], all[k]];
    const surface = texture && {
      kind: texture.kind,
      seed: texture.seed,
      uv: [a, b, c].map((p) => [p.x / texture.scale, p.y] as [number, number]),
    };
    builder.tri(v3(a.x, a.y, y), v3(b.x, b.y, y), v3(c.x, c.y, y), color, UP, surface);
  }
}

/** Flower colours of the city's planting (the planter railings, the 乐桥 flower boxes): magenta, purple, pink. */
export const BLOOMS = [new THREE.Color('#c8327a'), new THREE.Color('#8a4fb8'), new THREE.Color('#e07aa8')];

/**
 * A clump of flowers: a low four-sided pyramid of radius r at (a, l) in a local frame `at`
 * (along, across, height to a scene point), its base at height y.
 */
export function addBloom(builder: MeshBuilder, at: (a: number, l: number, y: number) => THREE.Vector3, a: number, l: number, y: number, r: number, color: THREE.Color): void {
  // A low tuft of leaves, and small flat flower heads sitting in its top (ISSUES B167: one big pyramid of flower
  // colour read as a gem).
  const pyramid = (pa: number, pl: number, py: number, pr: number, ph: number, c: THREE.Color) => {
    const apex = at(pa, pl, py + ph);
    const base = [at(pa - pr, pl, py), at(pa, pl - pr, py), at(pa + pr, pl, py), at(pa, pl + pr, py)];
    const centre = at(pa, pl, py);
    for (let k = 0; k < 4; k++) {
      const p = base[k], q = base[(k + 1) % 4];
      builder.tri(p, q, apex, c, new THREE.Vector3().addVectors(p, q).multiplyScalar(0.5).sub(centre).setY(pr * 0.8));
    }
  };
  pyramid(a, l, y, r, r * 0.7, BLOOM_LEAF);
  // (Round the tuft's shoulders, where its slope is under the heads: at the middle they would be buried.)
  const h = r * 0.3, f = r * 0.28;
  for (const [da, dl] of [[0.45, 0.2], [-0.4, 0.3], [0.15, -0.45], [-0.3, -0.3]]) pyramid(a + da * r, l + dl * r, y + h, f, f * 0.6, color);
}
const BLOOM_LEAF = new THREE.Color('#46702c');

/**
 * Left and right edges (map space, flat [x, y, ...]) of a mitered ribbon along
 * a polyline. Shared by the ribbon meshes and the water mask, so the canal
 * hole in the ground, its walls and its physics all have the same shape.
 */
export function ribbonEdges(flat: number[], width: number): { left: number[]; right: number[] } {
  const n = flat.length / 2;
  const half = width / 2;
  const left: number[] = [];
  const right: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = flat[i * 2], z = flat[i * 2 + 1];
    const pi = Math.max(i - 1, 0), ni = Math.min(i + 1, n - 1);
    // Tangents of the incoming and outgoing segments.
    let tx0 = x - flat[pi * 2], tz0 = z - flat[pi * 2 + 1];
    let tx1 = flat[ni * 2] - x, tz1 = flat[ni * 2 + 1] - z;
    const l0 = Math.hypot(tx0, tz0) || 1, l1 = Math.hypot(tx1, tz1) || 1;
    tx0 /= l0; tz0 /= l0; tx1 /= l1; tz1 /= l1;
    if (i === 0) { tx0 = tx1; tz0 = tz1; }
    if (i === n - 1) { tx1 = tx0; tz1 = tz0; }
    let mx = tx0 + tx1, mz = tz0 + tz1;
    const ml = Math.hypot(mx, mz) || 1;
    mx /= ml; mz /= ml;
    // Miter: perpendicular of the averaged tangent, stretched to keep width.
    const px = -mz, pz = mx;
    const scale = half / Math.max(px * -tz1 + pz * tx1, 0.35);
    left.push(x + px * scale, z + pz * scale);
    right.push(x - px * scale, z - pz * scale);
  }
  return { left, right };
}

/** Adds a flat ribbon along a map-space polyline (roads, canals). */
export function addRibbon(builder: MeshBuilder, flat: number[], width: number, y: number, color: THREE.Color, lanes?: [number, number]): void {
  const n = flat.length / 2;
  if (n < 2) return;
  const { left, right } = ribbonEdges(flat, width);
  // `lanes` [lane width, origin]: each vertex carries (how far across from the origin, the lane width) in aFUV, for
  // the wheel tracks on the asphalt (surfaceDetail.ts, ISSUES B101).
  const surface: Surface | undefined = lanes && { kind: 0, seed: 0, uv: [[lanes[1] - width / 2, lanes[0]], [lanes[1] + width / 2, lanes[0]], [lanes[1] + width / 2, lanes[0]], [lanes[1] - width / 2, lanes[0]]] };
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2, b = a + 2;
    builder.quad(v3(left[a], left[a + 1], y), v3(right[a], right[a + 1], y), v3(right[b], right[b + 1], y), v3(left[b], left[b + 1], y), color, UP, surface);
  }
}
