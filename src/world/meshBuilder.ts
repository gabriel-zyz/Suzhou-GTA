import * as THREE from 'three';

/**
 * Texture mapping for one face: which facade kind to draw (0 = untextured),
 * a per-building seed for variant picks, and per-vertex facade coordinates
 * (x in bays along the wall, y in meters above ground).
 */
export interface Surface {
  kind: number;
  seed: number;
  uv: [number, number][];
}

/**
 * Accumulates flat-shaded, vertex-coloured triangles into one BufferGeometry,
 * so each world layer (buildings, roads, water...) is a single draw call.
 */
/** A growable Float32Array: millions of vertices without the memory of plain number arrays. */
class Floats {
  a = new Float32Array(1024);
  n = 0;
  push(x: number, y: number, z?: number): void {
    const need = this.n + (z === undefined ? 2 : 3);
    if (need > this.a.length) {
      const b = new Float32Array(Math.max(need, this.a.length * 2));
      b.set(this.a.subarray(0, this.n));
      this.a = b;
    }
    this.a[this.n++] = x;
    this.a[this.n++] = y;
    if (z !== undefined) this.a[this.n++] = z;
  }
  get array(): Float32Array {
    return this.a.slice(0, this.n);
  }
}

export class MeshBuilder {
  private readonly pos = new Floats();
  private readonly nor = new Floats();
  private readonly col = new Floats();
  private readonly fac = new Floats();
  private readonly fuv = new Floats();
  private readonly ab = new THREE.Vector3();
  private readonly ac = new THREE.Vector3();
  private readonly n = new THREE.Vector3();

  get triangleCount(): number {
    return this.pos.n / 9;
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
      this.nor.push(this.n.x, this.n.y, this.n.z);
      this.col.push(color.r, color.g, color.b);
      this.fac.push(surface?.kind ?? 0, surface?.seed ?? 0);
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

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.array, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.array, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.array, 3));
    g.setAttribute('aFacade', new THREE.BufferAttribute(this.fac.array, 2));
    g.setAttribute('aFUV', new THREE.BufferAttribute(this.fuv.array, 2));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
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
export function addRibbon(builder: MeshBuilder, flat: number[], width: number, y: number, color: THREE.Color): void {
  const n = flat.length / 2;
  if (n < 2) return;
  const { left, right } = ribbonEdges(flat, width);
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2, b = a + 2;
    builder.quad(v3(left[a], left[a + 1], y), v3(right[a], right[a + 1], y), v3(right[b], right[b + 1], y), v3(left[b], left[b + 1], y), color, UP);
  }
}
