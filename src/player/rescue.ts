// Getting the player out of where they shouldn't be (ISSUES P45): fallen through the ground, inside
// a house (not a shop room), or boxed in where no step gets them anywhere. They are put back on the
// nearest pavement (a lane with no pavement: its paving), standing clear, in the town.

import type { WorldData } from '../world/types';
import type { Terrain } from '../world/terrain';
import type { RoadIndex, WallCollider } from '../world/collision';

/** Feet this far under what they should stand on, for LOST_TIME s: fallen out of the world. */
const SUNK = 1.5, LOST_TIME = 0.4;
/** Below this, wherever it is, they have fallen out of the world. */
const FLOOR = -30;
/** Pressing to move this long and getting no further than TRAP_MOVE m, with no step clear any way: boxed in. */
const TRAP_TIME = 2, TRAP_MOVE = 0.3;
/** How far round to look for a pavement (m), from them and then from the nearest street. */
const LOOK = 40, LOOK_STREET = 15;
const RADIUS = 0.4;
const CELL = 32;

type Solid = (pos: { x: number; y: number }, radius: number, z: number) => void;

export type Trouble = 'lost' | 'housed' | 'trapped';

export class Rescue {
  /** Buildings by grid cell (index into world.buildings), for whether a point is inside one. */
  private readonly cells = new Map<number, number[]>();
  private sunk = 0;
  private housed = 0;
  private pushing = 0;
  private readonly anchor = { x: NaN, y: NaN };
  private readonly p = { x: 0, y: 0 };

  constructor(
    private readonly world: WorldData,
    private readonly terrain: Terrain,
    private readonly walls: WallCollider,
    private readonly roads: RoadIndex,
    /** Parked vehicles, railings, posts, fittings: what else a person can't stand in. */
    private readonly solid: Solid,
    private readonly pavements: { contains(x: number, y: number): boolean; onMedian?(x: number, y: number): boolean },
    /** In a shop's room (its floor inside the building is walked on). */
    private readonly indoors: (x: number, y: number) => boolean,
    /** Where the player may be at all (the town, the station square). */
    private readonly allowed: (x: number, y: number) => boolean,
    /** Building footprints whose solid walls are replaced by custom collision with walkable openings. */
    openBuildings?: ReadonlySet<number>,
  ) {
    world.buildings.forEach((b, i) => {
      if (openBuildings?.has(i)) return;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < b.p.length; k += 2) {
        x0 = Math.min(x0, b.p[k]); x1 = Math.max(x1, b.p[k]);
        y0 = Math.min(y0, b.p[k + 1]); y1 = Math.max(y1, b.p[k + 1]);
      }
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
        for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
          const key = cx * 65536 + cy;
          let list = this.cells.get(key);
          if (!list) this.cells.set(key, (list = []));
          list.push(i);
        }
      }
    });
  }

  /** Inside a building's walls below its roof (`z`: the feet), not in a courtyard, not in a shop's room. */
  inBuilding(x: number, y: number, z: number): boolean {
    const list = this.cells.get(Math.floor(x / CELL) * 65536 + Math.floor(y / CELL));
    if (!list) return false;
    for (const i of list) {
      const b = this.world.buildings[i];
      // (Under a block bridging a lane, b.lf, is the open lane: ISSUES B103, B107.)
      if (z > b.h - 0.5 || (b.lf != null && z < b.lf - 0.5) || !inRing(b.p, x, y)) continue;
      if (b.hl?.some((h) => inRing(h, x, y))) continue;
      return !this.indoors(x, y);
    }
    return false;
  }

  /**
   * Watching the player on foot each frame: map point (x, y), feet at z, pressing to move or not.
   * Says what is wrong once they need getting out; null meanwhile.
   */
  watch(dt: number, x: number, y: number, z: number, pressing: boolean): Trouble | null {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || z < FLOOR) return 'lost';
    const ground = this.terrain.heightAt(x, y, z);
    this.sunk = z < ground - SUNK ? this.sunk + dt : 0;
    if (this.sunk > LOST_TIME) return 'lost';
    this.housed = this.inBuilding(x, y, z) ? this.housed + dt : 0;
    if (this.housed > LOST_TIME) return 'housed';
    // Boxed in: trying to go somewhere, getting nowhere, and no step any way is clear.
    if (!pressing || Math.hypot(x - this.anchor.x, y - this.anchor.y) > TRAP_MOVE) {
      this.anchor.x = x;
      this.anchor.y = y;
      this.pushing = 0;
      return null;
    }
    this.pushing += dt;
    if (this.pushing < TRAP_TIME) return null;
    this.pushing = 0;
    return this.boxedIn(x, y, z) ? 'trapped' : null;
  }

  /** Forget what was being watched (after a teleport, getting in or out of something). */
  reset(): void {
    this.sunk = this.housed = this.pushing = 0;
    this.anchor.x = this.anchor.y = NaN;
  }

  /** No half-metre step any of eight ways ends up anywhere but back where they are. */
  boxedIn(x: number, y: number, z: number): boolean {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, p = this.p;
      p.x = x + Math.cos(a) * 0.5;
      p.y = y + Math.sin(a) * 0.5;
      this.walls.resolveCircle(p, 0.35, z);
      this.solid(p, 0.35, z);
      if (Math.hypot(p.x - x, p.y - y) > 0.25) return false;
    }
    return true;
  }

  verge(x: number, y: number): number { return this.roads.verge(x,y); }

  /** Metres from (ax, ay) towards (bx, by) at chest height `h` before a wall or a house front. */
  sight(ax: number, ay: number, bx: number, by: number, h: number): number { return this.walls.raycast(ax, ay, h, bx, by, h) * Math.hypot(bx - ax, by - ay); }

  onMedian(x: number, y: number): boolean { return this.pavements.onMedian?.(x, y) ?? false; }

  onPavement(x: number, y: number): boolean { return this.pavements.contains(x, y); }

  /** Whether someone could stand at (x, y): clear of everything, not in the water or a house, in the town. */
  clear(x: number, y: number): number | null {
    if (!this.allowed(x, y)) return null;
    const z = this.terrain.heightAt(x, y, 0);
    if (this.terrain.isOpenWater(x, y, z) || this.inBuilding(x, y, z) || this.indoors(x, y)) return null;
    const p = this.p;
    p.x = x; p.y = y;
    this.walls.resolveCircle(p, RADIUS, z);
    this.solid(p, RADIUS, z);
    return Math.hypot(p.x - x, p.y - y) > 0.02 ? null : z;
  }

  /** The nearest clear spot round (cx, cy) within `reach` m that `ok` accepts, nearest first. */
  private around(cx: number, cy: number, reach: number, ok: (x: number, y: number) => boolean): { x: number; y: number; z: number } | null {
    for (let r = 0; r <= reach; r += 1) {
      const n = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / 1);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        if (!ok(x, y)) continue;
        const z = this.clear(x, y);
        if (z !== null) return { x, y, z };
      }
    }
    return null;
  }

  /**
   * Where to put someone back near (x, y): the nearest pavement, else the paving of the nearest
   * street (a lane paved to the walls has no pavement), else `fallback`.
   */
  placeNear(x: number, y: number, fallback: { x: number; y: number }): { x: number; y: number; z: number } {
    const onPavement = (px: number, py: number) => this.pavements.contains(px, py);
    const found = this.around(x, y, LOOK, onPavement);
    if (found) return found;
    const street = this.roads.snap(x, y, 400);
    if (street) {
      const near = this.around(street.x, street.y, LOOK_STREET, onPavement) ?? this.around(street.x, street.y, 4, () => true);
      if (near) return near;
    }
    return { x: fallback.x, y: fallback.y, z: this.terrain.heightAt(fallback.x, fallback.y, 0) };
  }
}

/** Point in a ring (flat x, y list). */
function inRing(ring: number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
