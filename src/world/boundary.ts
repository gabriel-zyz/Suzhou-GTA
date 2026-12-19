import * as THREE from 'three';
import type { WorldData } from './types';
import type { Terrain } from './terrain';
import { SegmentGrid } from './segmentGrid';
import { RoadClass } from './types';
import { greenHoarding } from './sites';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * The edge of the playable town: the moat's centre line. The canal banks
 * already keep people out of the water, so the only ways across are the
 * bridges: their pavements and footways are shut with hoardings at the line (the traffic drives on over them).
 */
export class Boundary {
  private readonly grid = new SegmentGrid(32);

  constructor(readonly ring: number[]) {
    const n = ring.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.grid.add(ring[i * 2], ring[i * 2 + 1], ring[j * 2], ring[j * 2 + 1], 0);
    }
  }

  /** The ring's edges (the index i of each) by the 25 m band of y they pass through, for `contains`; made on first use. */
  private bands: Map<number, number[]> | null = null;

  contains(x: number, y: number): boolean {
    const r = this.ring;
    // (Only the edges that pass this height, from bands of y, ISSUES F25: the others cannot cross the line east of the
    // point. Each edge's own test and sum as they were; asked a few hundred thousand times while loading and by
    // everything that spawns in play.)
    if (!this.bands) {
      this.bands = new Map();
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        const b0 = Math.floor(Math.min(r[i + 1], r[j + 1]) / 25), b1 = Math.floor(Math.max(r[i + 1], r[j + 1]) / 25);
        for (let b = b0; b <= b1; b++) {
          const list = this.bands.get(b);
          if (list) list.push(i);
          else this.bands.set(b, [i]);
        }
      }
    }
    const band = this.bands.get(Math.floor(y / 25));
    if (!band) return false;
    let inside = false;
    for (let k = 0; k < band.length; k++) {
      const i = band[k], j = i === 0 ? r.length - 2 : i - 2;
      const yi = r[i + 1], yj = r[j + 1];
      if (yi > y !== yj > y && x < ((r[j] - r[i]) * (y - yi)) / (yj - yi) + r[i]) inside = !inside;
    }
    return inside;
  }

  /** Where the segment crosses the ring (fraction along it), or -1; `n`, if given, gets the crossed stretch's unit normal. */
  crossing(ax: number, ay: number, bx: number, by: number, n?: number[]): number {
    let best = -1;
    const rx = bx - ax, ry = by - ay;
    this.grid.forEachNear(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), (i, s) => {
      const sx = s[i + 2] - s[i], sy = s[i + 3] - s[i + 1];
      const denom = rx * sy - ry * sx;
      if (Math.abs(denom) < 1e-9) return;
      const qx = s[i] - ax, qy = s[i + 1] - ay;
      const t = (qx * sy - qy * sx) / denom, u = (qx * ry - qy * rx) / denom;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1 && (best < 0 || t < best)) {
        best = t;
        if (n) {
          const l = Math.hypot(sx, sy) || 1;
          n[0] = sy / l;
          n[1] = -sx / l;
        }
      }
    });
    return best;
  }

  /** True if the polyline crosses the ring anywhere. */
  crossesLine(pts: number[]): boolean {
    for (let i = 0; i + 3 < pts.length; i += 2) if (this.crossing(pts[i], pts[i + 1], pts[i + 2], pts[i + 3]) >= 0) return true;
    return false;
  }

  /** Every place a street (not a viaduct) crosses the ring: point, road direction and width. */
  roadCrossings(world: WorldData, elevated: ReadonlySet<number>): { x: number; y: number; dx: number; dy: number; w: number }[] {
    const out: { x: number; y: number; dx: number; dy: number; w: number }[] = [];
    world.roads.forEach((r, ri) => {
      if (elevated.has(ri)) return;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const ax = r.p[i], ay = r.p[i + 1], bx = r.p[i + 2], by = r.p[i + 3];
        const t = this.crossing(ax, ay, bx, by);
        if (t < 0) continue;
        const len = Math.hypot(bx - ax, by - ay) || 1;
        out.push({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t, dx: (bx - ax) / len, dy: (by - ay) / len, w: r.w });
      }
    });
    return out;
  }
}

/** The hoarding's look, the building sites' plain green panel (sites.ts greenHoarding), repeating along it every 2 m. */
function hoardingTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  let s = 4177;
  greenHoarding(c.getContext('2d')!, 0, 0, () => ((s = (s * 16807) % 2147483647) / 2147483647));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** A length of hoarding on the ground, from (ax, ay) to (bx, by) on the map, at height z. */
export interface Hoarding { ax: number; ay: number; bx: number; by: number; z: number }

/** How tall the hoarding stands (m), as round the building sites (sites.ts). */
const HOARD_H = 2.2;
/** Out from the town's edge (m): the player is stopped at the line itself (main.ts), just short of the panels. */
const HOARD_OUT = 0.45;

/**
 * Where the town's edge is shut to people (ISSUES V45 甲批, user 11-17): across the pavements of the moat bridges
 * (WorldData.moatBridges: within its parapets, `walk` wide each side) and right across the footways and footbridges
 * (RoadClass Pedestrian, Footway, or a footbridge on arches `ar`: 万年桥), a little out past the line. Not over a
 * carriageway: the traffic drives on over the bridges (traffic.ts overBridge) and is gone out of sight beyond them.
 */
export function hoardings(boundary: Boundary, world: WorldData, terrain: Terrain): Hoarding[] {
  const out: Hoarding[] = [];
  // Where traffic drives, kept clear by CLEAR m: every carriageway (the streets', the moat bridges' own, `cw`). On
  // 景德路's and 齐门路's moat bridges these run over what the deck has as pavement (ISSUES V45 甲批): none there.
  const CLEAR = 0.2;
  const roads = world.roads.filter((r, ri) => r.k <= RoadClass.Minor && !r.ar && !terrain.elevated.has(ri));
  const onCarriageway = (x: number, y: number): boolean => {
    for (const r of roads) {
      const p = r.p;
      for (let i = 0; i + 3 < p.length; i += 2) if (segDist(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) < r.w / 2 + CLEAR) return true;
    }
    for (const m of world.moatBridges ?? []) {
      const p = m.p;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]) || 1, tx = (p[i + 2] - p[i]) / l, ty = (p[i + 3] - p[i + 1]) / l;
        const u = (x - p[i]) * tx + (y - p[i + 1]) * ty;
        if (u < 0 || u > l) continue;
        const off = (x - p[i]) * ty - (y - p[i + 1]) * tx;
        for (let k = 0; k + 4 < m.cw.length; k += 5) if (Math.abs(off - m.cw[k]) < m.cw[k + 1] / 2 + CLEAR) return true;
      }
    }
    return false;
  };
  const across = (x: number, y: number, dx: number, dy: number, o0: number, o1: number) => {
    // Out of town along the way: the side of the line the town isn't on.
    const k = boundary.contains(x + dx * 2, y + dy * 2) ? -1 : 1, cx = x + dx * k * HOARD_OUT, cy = y + dy * k * HOARD_OUT;
    const nx = dy, ny = -dx;
    // The longest stretch of it off every carriageway, sampled every 10 cm.
    let best: [number, number] | null = null, run: number | null = null;
    const n = Math.max(1, Math.ceil(Math.abs(o1 - o0) / 0.1));
    for (let i = 0; i <= n; i++) {
      const o = o0 + ((o1 - o0) * i) / n;
      const free = !onCarriageway(cx + nx * o, cy + ny * o);
      if (free && run === null) run = o;
      if (run !== null && (!free || i === n)) {
        const end = free ? o : o0 + ((o1 - o0) * (i - 1)) / n;
        if (!best || Math.abs(end - run) > Math.abs(best[1] - best[0])) best = [run, end];
        run = null;
      }
    }
    if (!best || Math.abs(best[1] - best[0]) < 0.8) return;
    const [b0, b1] = best;
    out.push({ ax: cx + nx * b0, ay: cy + ny * b0, bx: cx + nx * b1, by: cy + ny * b1, z: terrain.heightAt(cx + nx * (b0 + b1) / 2, cy + ny * (b0 + b1) / 2, 2) });
  };
  const crossing = (p: number[], each: (x: number, y: number, dx: number, dy: number) => void) => {
    let lx = Infinity, ly = Infinity;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const t = boundary.crossing(p[i], p[i + 1], p[i + 2], p[i + 3]);
      if (t < 0) continue;
      const len = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]) || 1;
      const x = p[i] + (p[i + 2] - p[i]) * t, y = p[i + 1] + (p[i + 3] - p[i + 1]) * t;
      // (A path wavering over the line in a couple of metres, 990,-454: once.)
      if (Math.hypot(x - lx, y - ly) < 4) continue;
      lx = x; ly = y;
      each(x, y, (p[i + 2] - p[i]) / len, (p[i + 3] - p[i + 1]) / len);
    }
  };
  for (const m of world.moatBridges ?? []) {
    if (!(m.walk > 0)) continue;
    crossing(m.p, (x, y, dx, dy) => {
      for (const side of [1, -1]) across(x, y, dx, dy, side * (m.w / 2 - 0.15), side * (m.w / 2 - m.walk + 0.05));
    });
  }
  world.roads.forEach((r, ri) => {
    if (r.bx || terrain.elevated.has(ri) || (r.k < RoadClass.Pedestrian && !r.ar)) return;
    let points = r.p;
    if (r.b && world.names[r.n ?? -1] === '吴门桥') {
      // The boundary extends past the last stair. Carry the bridge's direction onto the south landing
      // when placing the panels, without extending the deck or the walking route.
      const [x, y, nx, ny] = r.p;
      const scale = 4 / Math.hypot(x - nx, y - ny);
      if (Number.isFinite(scale)) points = [x + (x - nx) * scale, y + (y - ny) * scale, ...points];
    }
    crossing(points, (x, y, dx, dy) => across(x, y, dx, dy, -(r.w / 2 - 0.05), r.w / 2 - 0.05));
  });
  return out;
}

function segDist(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, u = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
  return Math.hypot(x - ax - u * dx, y - ay - u * dy);
}

/**
 * Hoardings across the pavements and footways at the town's edge (hoardings), 2.2 m tall, both faces, a post every
 * 2 m: what stops a walker on the bridges. Only drawn: the line itself stops the player (main.ts), as the barriers
 * across the carriageways that stood here before did (ISSUES V45 甲批).
 */
export function buildBarricades(boundary: Boundary, world: WorldData, terrain: Terrain): THREE.Group {
  const group = new THREE.Group();
  group.name = 'barricades';
  const runs = hoardings(boundary, world, terrain);
  const panels: THREE.BufferGeometry[] = [], posts: THREE.BufferGeometry[] = [];
  const post = new THREE.BoxGeometry(0.06, HOARD_H + 0.1, 0.06).translate(0, (HOARD_H + 0.1) / 2, 0);
  for (const h of runs) {
    const len = Math.hypot(h.bx - h.ax, h.by - h.ay);
    if (len < 0.3) continue;
    const ang = Math.atan2(h.by - h.ay, h.bx - h.ax);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(h.ax, h.z, -h.ay), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang), new THREE.Vector3(1, 1, 1));
    for (const sd of [1, -1]) {
      const g = new THREE.PlaneGeometry(len, HOARD_H);
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (len / 2));
      g.rotateY(sd > 0 ? 0 : Math.PI).translate(len / 2, HOARD_H / 2, sd * 0.01);
      panels.push(g.applyMatrix4(m));
    }
    for (let s = 0; s <= len + 0.01; s += Math.max(0.5, len / Math.max(1, Math.round(len / 2)))) posts.push(post.clone().translate(s, 0, 0).applyMatrix4(m));
  }
  if (panels.length) {
    const mesh = new THREE.Mesh(mergeGeometries(panels), new THREE.MeshLambertMaterial({ map: hoardingTexture() }));
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  if (posts.length) {
    const mesh = new THREE.Mesh(mergeGeometries(posts), new THREE.MeshLambertMaterial({ color: '#8a8c8e' }));
    mesh.castShadow = true;
    group.add(mesh);
  }
  console.info(`[boundary] ${runs.length} hoardings across the pavements and footways at the town's edge`);
  return group;
}
