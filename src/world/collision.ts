import { RoadClass, type WorldData } from './types';
import { SegmentGrid } from './segmentGrid';
import { sampleAt, type Terrain } from './terrain';

function closestOnSegment(px: number, py: number, s: number[], i: number): [number, number, number] {
  const ax = s[i], ay = s[i + 1], bx = s[i + 2], by = s[i + 3];
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / len2, 0), 1) : 0;
  const cx = ax + dx * t, cy = ay + dy * t;
  return [cx, cy, Math.hypot(px - cx, py - cy)];
}

/** Height given to canal banks: solid for walking and driving, low enough for the camera to see over. */
const BANK_HEIGHT = 0.8;
/** Height given to bridge parapets, for the camera ray only. */
const PARAPET_HEIGHT = 1;

/** Building walls, canal banks and bridge parapets as solid segments. */
export class WallCollider {
  private readonly grid = new SegmentGrid(16);

  constructor(world: WorldData, terrain: Terrain) {
    for (const b of world.buildings) {
      for (const ring of [b.p, ...(b.hl ?? [])]) {
        const n = ring.length / 2;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          this.grid.add(ring[i * 2], ring[i * 2 + 1], ring[j * 2], ring[j * 2 + 1], b.h);
        }
      }
    }
    this.addCanalBanks(terrain);
  }

  /**
   * Water edges become low walls, open only where a bridge (or culvert) deck
   * crosses them, so the only way over a canal is a bridge. The decks'
   * parapets close off their sides over the water.
   */
  private addCanalBanks(terrain: Terrain): void {
    for (const r of terrain.banks) if (!r.passable) this.grid.add(r.ax, r.ay, r.bx, r.by, BANK_HEIGHT);
    const p = [0, 0, 0, 0];
    for (const d of terrain.decks) {
      d.rails.forEach((spans, side) => {
        const lat = side === 0 ? d.hw : -d.hw;
        for (let i = 0; i < spans.length; i += 2) {
          const from = spans[i], to = spans[i + 1];
          const pieces = Math.max(1, Math.ceil((to - from) / 1.5));
          let lx = 0, ly = 0;
          for (let k = 0; k <= pieces; k++) {
            sampleAt(d.line, from + ((to - from) * k) / pieces, p);
            const x = p[0] - p[3] * lat, y = p[1] + p[2] * lat;
            if (k > 0) this.grid.add(lx, ly, x, y, PARAPET_HEIGHT);
            lx = x;
            ly = y;
          }
        }
      });
    }
  }

  /** Pushes a circle (map space) out of any wall it overlaps. Mutates pos. */
  resolveCircle(pos: { x: number; y: number }, radius: number): void {
    for (let pass = 0; pass < 2; pass++) {
      this.grid.forEachNear(pos.x - radius, pos.y - radius, pos.x + radius, pos.y + radius, (i, s) => {
        const [cx, cy, d] = closestOnSegment(pos.x, pos.y, s, i);
        if (d >= radius || d < 1e-6) return;
        const push = (radius - d) / d;
        pos.x += (pos.x - cx) * push;
        pos.y += (pos.y - cy) * push;
      });
    }
  }

  /**
   * Fraction (0..1) along the ray from (ax, ay, ah) to (bx, by, bh) at which
   * it first passes through a wall taller than the ray. Returns 1 if clear.
   */
  raycast(ax: number, ay: number, ah: number, bx: number, by: number, bh: number): number {
    let best = 1;
    const rx = bx - ax, ry = by - ay;
    this.grid.forEachNear(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), (i, s) => {
      const sx = s[i + 2] - s[i], sy = s[i + 3] - s[i + 1];
      const denom = rx * sy - ry * sx;
      if (Math.abs(denom) < 1e-9) return;
      const qx = s[i] - ax, qy = s[i + 1] - ay;
      const t = (qx * sy - qy * sx) / denom;
      const u = (qx * ry - qy * rx) / denom;
      if (t < 0 || t >= best || u < 0 || u > 1) return;
      if (ah + (bh - ah) * t < s[i + 4]) best = t;
    });
    return best;
  }
}

/** Nearest-road lookups for the street-name HUD and teleport snapping. */
export class RoadIndex {
  private readonly named = new SegmentGrid(40);
  private readonly walkable = new SegmentGrid(40);

  constructor(world: WorldData) {
    for (const r of world.roads) {
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const [ax, ay, bx, by] = [r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]];
        if (r.n >= 0) this.named.add(ax, ay, bx, by, r.n);
        if (r.k <= RoadClass.Pedestrian) this.walkable.add(ax, ay, bx, by, r.n);
      }
    }
  }

  /** Name index of the closest named road within maxDist, or -1. */
  nameAt(x: number, y: number, maxDist = 30): number {
    let best = maxDist, name = -1;
    this.named.forEachNear(x - maxDist, y - maxDist, x + maxDist, y + maxDist, (i, s) => {
      const [, , d] = closestOnSegment(x, y, s, i);
      if (d < best) { best = d; name = s[i + 4]; }
    });
    return name;
  }

  /** Closest point on a street (not a footpath) within maxDist, or null. */
  snap(x: number, y: number, maxDist = 250): { x: number; y: number } | null {
    let best = maxDist, point: { x: number; y: number } | null = null;
    this.walkable.forEachNear(x - maxDist, y - maxDist, x + maxDist, y + maxDist, (i, s) => {
      const [cx, cy, d] = closestOnSegment(x, y, s, i);
      if (d < best) { best = d; point = { x: cx, y: cy }; }
    });
    return point;
  }
}
