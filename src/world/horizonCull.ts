import * as THREE from 'three';
import type { BuildingData } from './types';

/**
 * What the houses near the camera hide (ISSUES F24). From a street the town beyond the houses on either side is out of
 * sight, yet every chunk of it inside the view's cone was drawn: at the spawn 890,000 of the 1,070,000 building
 * triangles in a frame stood more than 400 m off behind the shopfronts, and the skyline behind those.
 *
 * Round the eye a "horizon" is kept: for each of BINS directions, how high (as a slope up from the eye) the plain
 * houses within REACH metres stand, whole walls only. A house blocks every direction between the two edges of its
 * outline up to its wall top's slope at its farthest corner (its walls stand on the ground all the way round; the
 * eye is outside it). A far thing (a chunk of houses, a wedge of the skyline) whose box, seen from the eye, lies
 * wholly beyond REACH and under the horizon in every direction it spans is not drawn in the main view. Nothing is
 * guessed: where a street, a gap between two houses or a low wall lets the eye through, the horizon is low there and
 * whatever spans that direction is drawn. The sun's shadow pass, the canals' mirror image and the street cube draw
 * everything as before (they look from elsewhere, or need what the eye doesn't see).
 */

const BINS = 4096;
/** Houses this near the eye make the horizon (m); things must lie wholly beyond it to be hidden. */
const REACH = 100;
/** Two outlines whose edges meet within this (rad, a fortieth of a pixel) are joined: houses sharing a corner in the map, to rounding. */
const JOIN = 2e-5;
const TWO_PI = Math.PI * 2;

interface Occluder { /** Its place in the map's buildings. */ index: number; start: number; count: number; top: number; minX: number; maxX: number; minZ: number; maxZ: number }
interface Item {
  mesh: THREE.Mesh;
  /** A BatchedMesh's instance, or -1 for a mesh of its own. */
  instance: number;
  minX: number; maxX: number; minZ: number; maxZ: number; top: number;
  hidden: boolean;
}

export class HorizonCull {
  /** Off: everything is drawn (?nohorizon, and for before-and-after pictures). */
  enabled = true;
  private readonly xz: Float32Array;
  private readonly occluders: Occluder[] = [];
  private readonly grid = new Map<number, number[]>();
  private readonly CELL = 50;
  private readonly horizon = new Float32Array(BINS);
  // A bin only partly covered: how far in from its left edge an outline reaches (and how high), and from where on
  // another covers it to its right edge; the two together cover it when they meet.
  private readonly leftTo = new Float32Array(BINS);
  private readonly leftH = new Float32Array(BINS);
  private readonly rightFrom = new Float32Array(BINS);
  private readonly rightH = new Float32Array(BINS);
  private highest = 0;
  /** For looking into a wrong answer (set to an Int32Array(4096) from the console): which building (its place in the map's list) made each direction's horizon. */
  owner: Int32Array | null = null;
  private readonly eye = new THREE.Vector3(Infinity, 0, 0);
  private readonly items: Item[] = [];
  private readonly plain: Item[] = [];
  private readonly batched = new Map<THREE.BatchedMesh, Item[]>();
  private readonly concealed: Item[] = [];
  private camera: THREE.Camera | null = null;
  /** How many things were hidden in the last main view (for the profile and the checks). */
  hiddenCount = 0;

  /**
   * `buildings`: the map's, `solid(b, i)` whether one is a plain house or block drawn with walls from the ground to
   * its height all round (not a pagoda, a pavilion, a block over a lane, a hall replaced by a model).
   */
  constructor(buildings: BuildingData[], solid: (b: BuildingData, i: number) => boolean) {
    const xz: number[] = [];
    buildings.forEach((b, i) => {
      if (b.h < 3.5 || b.p.length < 6 || !solid(b, i)) return;
      const o: Occluder = { index: i, start: xz.length / 2, count: b.p.length / 2, top: b.h - 0.5, minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
      for (let k = 0; k < b.p.length; k += 2) {
        const x = b.p[k], z = -b.p[k + 1];
        xz.push(x, z);
        o.minX = Math.min(o.minX, x); o.maxX = Math.max(o.maxX, x); o.minZ = Math.min(o.minZ, z); o.maxZ = Math.max(o.maxZ, z);
      }
      const key = this.key((o.minX + o.maxX) / 2, (o.minZ + o.maxZ) / 2);
      let list = this.grid.get(key);
      if (!list) this.grid.set(key, (list = []));
      list.push(this.occluders.length);
      this.occluders.push(o);
    });
    this.xz = new Float32Array(xz);
  }

  private key(x: number, z: number): number {
    return Math.floor(x / this.CELL) * 65536 + Math.floor(z / this.CELL);
  }

  /**
   * Things under `root` that may be hidden: its BatchedMeshes chunk by chunk and, with `plain`, each mesh of its own
   * by its box. Static things only. Meshes of their own that cast shadows are left alone (the sun's pass needs them
   * wherever the eye looks; a BatchedMesh is hidden for the main view alone, at its own draw).
   */
  add(root: THREE.Object3D, plain = false): void {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3(), m = new THREE.Matrix4();
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const batched = mesh as unknown as THREE.BatchedMesh;
      if (batched.isBatchedMesh) {
        if (this.batched.has(batched)) return;
        const list: Item[] = [];
        for (let i = 0; i < batched.instanceCount; i++) {
          if (!batched.getBoundingBoxAt(batched.getGeometryIdAt(i), box)) continue;
          box.applyMatrix4(batched.getMatrixAt(i, m)).applyMatrix4(mesh.matrixWorld);
          list.push({ mesh, instance: i, minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z, top: box.max.y, hidden: false });
        }
        this.batched.set(batched, list);
        this.items.push(...list);
        // Hidden for the main view's draw alone, and shown again at once: the other views find it as it was.
        const draw = batched.onBeforeRender;
        batched.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
          const on = this.enabled && camera === this.camera;
          const off: number[] = [];
          if (on) for (const it of list) if (it.hidden && batched.getVisibleAt(it.instance)) { batched.setVisibleAt(it.instance, false); off.push(it.instance); }
          draw.call(batched, renderer, scene, camera, geometry, material, group);
          for (const i of off) batched.setVisibleAt(i, true);
        };
        return;
      }
      // (Nor one drawn whatever its box, frustumCulled off: its shader puts it elsewhere than its vertices lie. The
      // searchlights' vertices all sit at the lamps on the towers' tops and the beams reach 1400 m up from them:
      // with the tops under the horizon the beams went from the night sky over the roofs.)
      if (!plain || (mesh as THREE.InstancedMesh).isInstancedMesh || mesh.castShadow || !mesh.frustumCulled || !mesh.geometry.getAttribute('position')) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      box.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld);
      const it: Item = { mesh, instance: -1, minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z, top: box.max.y, hidden: false };
      this.plain.push(it);
      this.items.push(it);
    });
  }

  /** The horizon round (ex, ey, ez), afresh. */
  private build(ex: number, ey: number, ez: number): void {
    const { horizon, leftTo, leftH, rightFrom, rightH, xz } = this;
    horizon.fill(0); leftTo.fill(-1); rightFrom.fill(2); leftH.fill(0); rightH.fill(0);
    this.owner?.fill(-1);
    const C = this.CELL, w = TWO_PI / BINS;
    const span = Math.ceil((REACH + 60) / C);
    const cx = Math.floor(ex / C), cz = Math.floor(ez / C);
    for (let gx = cx - span; gx <= cx + span; gx++) {
      for (let gz = cz - span; gz <= cz + span; gz++) {
        const list = this.grid.get(gx * 65536 + gz);
        if (!list) continue;
        for (const id of list) {
          const o = this.occluders[id];
          const top = o.top - ey;
          if (top <= 0.2) continue;
          // Too far, at its nearest, to matter; or the eye is by, on or in it.
          const nx = Math.max(o.minX - ex, 0, ex - o.maxX), nz = Math.max(o.minZ - ez, 0, ez - o.maxZ);
          if (nx * nx + nz * nz > REACH * REACH) continue;
          const n = o.count, s = o.start * 2;
          let far2 = 0, near2 = Infinity, inside = false;
          for (let i = 0, j = n - 1; i < n; j = i++) {
            const xi = xz[s + i * 2] - ex, zi = xz[s + i * 2 + 1] - ez, xj = xz[s + j * 2] - ex, zj = xz[s + j * 2 + 1] - ez;
            const d2 = xi * xi + zi * zi;
            if (d2 > far2) far2 = d2;
            // (The nearest point of each wall, not only its corners: a long wall a hand away has far corners.)
            const dx = xj - xi, dz = zj - zi, l2 = dx * dx + dz * dz;
            const t = l2 > 0 ? Math.max(0, Math.min(1, -(xi * dx + zi * dz) / l2)) : 0;
            const px = xi + dx * t, pz = zi + dz * t, e2 = px * px + pz * pz;
            if (e2 < near2) near2 = e2;
            if (zi > 0 !== zj > 0 && 0 < ((xj - xi) * (0 - zi)) / (zj - zi) + xi) inside = !inside;
          }
          if (inside || near2 < 0.6 * 0.6 || far2 > REACH * REACH) continue;
          // The outline's two edges: the angle followed round the ring from corner to corner (no wall passes through
          // the eye, so each step is under half a turn), which holds for an L or a U about the eye as well.
          let a = Math.atan2(xz[s + 1] - ez, xz[s] - ex), lo = a, hi = a;
          for (let i = 0; i < n; i++) {
            const j = (i + 1) % n;
            const xi = xz[s + i * 2] - ex, zi = xz[s + i * 2 + 1] - ez, xj = xz[s + j * 2] - ex, zj = xz[s + j * 2 + 1] - ez;
            a += Math.atan2(xi * zj - zi * xj, xi * xj + zi * zj);
            if (a < lo) lo = a;
            if (a > hi) hi = a;
          }
          if (hi - lo >= TWO_PI) continue;
          const h = top / Math.sqrt(far2);
          // Whole bins inside [lo, hi]; the part bins at its two ends noted for joining with a neighbour's.
          const b0 = Math.ceil(lo / w), b1 = Math.floor(hi / w);
          for (let b = b0; b < b1; b++) {
            const k = ((b % BINS) + BINS) % BINS;
            if (h > horizon[k]) { horizon[k] = h; if (this.owner) this.owner[k] = o.index; }
          }
          if (b1 >= b0) {
            const kl = (((b0 - 1) % BINS) + BINS) % BINS, fl = lo / w - (b0 - 1);
            if (fl < rightFrom[kl] || (fl === rightFrom[kl] && h > rightH[kl])) { rightFrom[kl] = fl; rightH[kl] = h; }
            const kr = ((b1 % BINS) + BINS) % BINS, fr = hi / w - b1;
            if (fr > leftTo[kr] || (fr === leftTo[kr] && h > leftH[kr])) { leftTo[kr] = fr; leftH[kr] = h; }
          }
        }
      }
    }
    let highest = 0;
    const join = JOIN / w;
    for (let k = 0; k < BINS; k++) {
      if (leftTo[k] >= rightFrom[k] - join) {
        const h = Math.min(leftH[k], rightH[k]);
        if (h > horizon[k]) horizon[k] = h;
      }
      if (horizon[k] > highest) highest = horizon[k];
    }
    this.highest = highest;
  }

  /** Whether a box on the ground (its top at `top`) is out of sight from the eye the horizon was built for. */
  private hides(it: Item): boolean {
    const ex = this.eye.x, ez = this.eye.z;
    const nx = Math.max(it.minX - ex, 0, ex - it.maxX), nz = Math.max(it.minZ - ez, 0, ez - it.maxZ);
    const near2 = nx * nx + nz * nz;
    if (near2 < (REACH + 10) * (REACH + 10)) return false;
    // (A hair above its top, and under the horizon by a hair: the two margins of the test.)
    const slope = (it.top + 0.5 - this.eye.y) / Math.sqrt(near2);
    if (slope >= this.highest) return false;
    // The directions it spans: its four corners about the way to its middle (it is convex and the eye outside it).
    const mx = (it.minX + it.maxX) / 2 - ex, mz = (it.minZ + it.maxZ) / 2 - ez;
    let lo = 0, hi = 0;
    for (let c = 0; c < 4; c++) {
      const x = (c & 1 ? it.maxX : it.minX) - ex, z = (c & 2 ? it.maxZ : it.minZ) - ez;
      const a = Math.atan2(mx * z - mz * x, mx * x + mz * z);
      if (a < lo) lo = a;
      if (a > hi) hi = a;
    }
    const mid = Math.atan2(mz, mx), w = TWO_PI / BINS;
    const b0 = Math.floor((mid + lo) / w) - 1, b1 = Math.floor((mid + hi) / w) + 1;
    // (Something lower than the eye, the plain beyond the town, has a slope under zero: an open direction, where
    // the horizon is zero, must still show it.)
    const { horizon } = this, need = Math.max(0, slope) * 1.02 + 0.002;
    for (let b = b0; b <= b1; b++) if (horizon[((b % BINS) + BINS) % BINS] <= need) return false;
    return true;
  }

  /**
   * Before the main view is drawn from `camera`: works out what is hidden from it (again only when the eye has
   * moved) and hides the meshes of their own; `occluders` false (the houses aren't being drawn: underground) hides nothing.
   */
  begin(camera: THREE.Camera, occluders = true): void {
    this.camera = camera;
    const on = this.enabled && occluders;
    const e = camera.matrixWorld.elements;
    if (!on) {
      if (this.hiddenCount) for (const it of this.items) it.hidden = false;
      this.hiddenCount = 0;
      this.eye.x = Infinity;
      return;
    }
    if (Math.abs(e[12] - this.eye.x) + Math.abs(e[13] - this.eye.y) + Math.abs(e[14] - this.eye.z) > 1e-4) {
      this.eye.set(e[12], e[13], e[14]);
      this.build(e[12], e[13], e[14]);
      let n = 0;
      for (const it of this.items) if ((it.hidden = this.highest > 0 && this.hides(it))) n++;
      this.hiddenCount = n;
    }
    for (const it of this.plain) if (it.hidden && it.mesh.visible) { it.mesh.visible = false; this.concealed.push(it); }
  }

  /** After the main view: the hidden meshes shown again, for the other views and whoever else reads them. */
  end(): void {
    for (const it of this.concealed) it.mesh.visible = true;
    this.concealed.length = 0;
    this.camera = null;
  }
}
