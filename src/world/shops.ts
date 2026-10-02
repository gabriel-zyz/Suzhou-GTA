import { BuildingStyle, Front, type WorldData } from './types';
import { CLOSED_NAMES, classify, maxDepth, type ShopKind } from './shopKinds';

// Every shopfront in the town as a shop with a room behind it. The world
// data marks shopfront walls and hangs a signboard per 6.5 m of them
// (scripts/lib/streetscape.mjs); here those walls are cut back into the same
// slots, each slot finds its signboard, and gets an opening in the wall and
// a room as deep as the building allows. The walls (buildings.ts), the
// collision walls (collision.ts) and the interiors (interiors.ts) all build
// from this one list.

/** Mirrors SLOT_LENGTH in scripts/lib/streetscape.mjs: one shop (and signboard) per this much shopfront. */
const SLOT_LENGTH = 6.5;
/** Wall thickness at a shopfront (m): the depth of the opening's reveals. */
export const WALL_T = 0.2;
/** Wall left standing either side of an opening, and at a building's corner. */
const PIER = 0.25;
const CORNER_PIER = 0.4;
/** Party wall between neighbouring rooms is twice this. */
const ROOM_INSET = 0.1;
const MIN_DEPTH = 2.2;
/** Flat-topped old houses carry a tiled coping this tall on top of the walls (buildings.ts). */
const COPING = 0.45;

export interface Shop {
  id: number;
  building: number;
  edge: number;
  /** Centre of the slot on the facade line; along-wall unit vector (left to right seen from the street); outward normal. */
  cx: number;
  cy: number;
  ux: number;
  uy: number;
  nx: number;
  ny: number;
  /** Half the slot's length along the wall. Local x runs -half..half, local z inward from the facade line. */
  half: number;
  /** The opening and the room behind it, in local x. */
  open0: number;
  open1: number;
  room0: number;
  room1: number;
  /** Back wall of the room (local z); 0 when the shop is shut. */
  depth: number;
  openTop: number;
  ceiling: number;
  /** Height of the shopfront band (piers and lintel); the facade above it keeps its texture. */
  band: number;
  style: BuildingStyle;
  name: string | null;
  kind: ShopKind;
  /** Shutter down: no opening, no room. */
  closed: boolean;
  seed: number;
  /** Floor height: level with the pavement outside the door (set once pavements exist). */
  floor: number;
}

const CELL = 24;

export class Shops {
  readonly list: Shop[] = [];
  /** Shops by building, then by edge. */
  private readonly byWall = new Map<number, Map<number, Shop[]>>();
  private readonly cells = new Map<number, Shop[]>();

  constructor(world: WorldData) {
    const signs = signIndex(world);
    world.buildings.forEach((b, bi) => {
      if (b.s !== BuildingStyle.Traditional && b.s !== BuildingStyle.Modern && b.s !== BuildingStyle.Commercial) return;
      const fr = b.fr ?? [];
      const n = b.p.length / 2;
      const rooms: number[][] = [];
      const wallTop = b.s === BuildingStyle.Traditional && !b.g ? b.h - COPING : b.h;
      const band = Math.min(b.s === BuildingStyle.Traditional ? 3.4 : b.s === BuildingStyle.Commercial ? 4.5 : 3.6, wallTop);
      const openTop = Math.min(b.s === BuildingStyle.Traditional ? (b.h >= 5.5 ? 2.75 : 2.6) : b.s === BuildingStyle.Commercial ? 3.3 : 2.25, band - 0.3);
      const ceiling = Math.min(openTop + 0.4, band - 0.08);
      for (let k = 0; k + 1 < fr.length; k += 2) {
        if (fr[k + 1] !== Front.Shop) continue;
        const edge = fr[k], j = (edge + 1) % n;
        const ax = b.p[edge * 2], ay = b.p[edge * 2 + 1], bx = b.p[j * 2], by = b.p[j * 2 + 1];
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 2.5) continue;
        const ux = (bx - ax) / len, uy = (by - ay) / len, nx = uy, ny = -ux;
        const count = Math.max(1, Math.round(len / SLOT_LENGTH));
        const sl = len / count, half = sl / 2;
        const slots: Shop[] = [];
        for (let q = 0; q < count; q++) {
          const cx = ax + ux * sl * (q + 0.5), cy = ay + uy * sl * (q + 0.5);
          const seed = bi * 101 + edge * 7 + q;
          const name = signs(cx + nx * 0.12, cy + ny * 0.12);
          const kind = classify(name ?? '', seed);
          const open0 = -half + (q === 0 ? CORNER_PIER : PIER), open1 = half - (q === count - 1 ? CORNER_PIER : PIER);
          const room0 = -half + ROOM_INSET, room1 = half - ROOM_INSET;
          let closed = !name || CLOSED_NAMES.test(name) || open1 - open0 < 1.6 || openTop < 1.9;
          let depth = 0;
          if (!closed) {
            // As deep as the footprint allows (sampled across the room), less a back wall.
            let room = Infinity;
            for (const x of [room0 + 0.05, 0, room1 - 0.05]) room = Math.min(room, inward(b.p, b.hl, cx + ux * x, cy + uy * x, nx, ny));
            depth = Math.min(room - 0.4, maxDepth(kind));
            // Not into a room behind another shopfront of the same house (round a corner).
            const corners = (d: number) => [
              cx + ux * room0, cy + uy * room0, cx + ux * room1, cy + uy * room1,
              cx + ux * room1 - nx * d, cy + uy * room1 - ny * d, cx + ux * room0 - nx * d, cy + uy * room0 - ny * d,
            ];
            while (depth >= MIN_DEPTH && rooms.some((r) => overlaps(r, corners(depth)))) depth -= 0.4;
            if (depth < MIN_DEPTH) closed = true;
            else rooms.push(corners(depth));
          }
          const shop: Shop = {
            id: this.list.length, building: bi, edge, cx, cy, ux, uy, nx, ny, half, open0, open1, room0, room1,
            depth: closed ? 0 : depth, openTop, ceiling, band, style: b.s, name, kind, closed, seed, floor: 0,
          };
          this.list.push(shop);
          slots.push(shop);
          const key = cellKey(Math.floor(cx / CELL), Math.floor(cy / CELL));
          let cell = this.cells.get(key);
          if (!cell) this.cells.set(key, (cell = []));
          cell.push(shop);
        }
        let walls = this.byWall.get(bi);
        if (!walls) this.byWall.set(bi, (walls = new Map()));
        walls.set(edge, slots);
      }
    });
    const open = this.list.filter((s) => !s.closed).length;
    console.info(`[shops] ${this.list.length} shopfronts, ${open} open with a room`);
  }

  /** The shops along one wall of a building (in order along it), or undefined. */
  onWall(building: number, edge: number): Shop[] | undefined {
    return this.byWall.get(building)?.get(edge);
  }

  /** Calls fn for every shop whose slot centre lies within r of (x, y). */
  near(x: number, y: number, r: number, fn: (s: Shop, d: number) => void): void {
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
      for (let cy = Math.floor((y - r) / CELL); cy <= Math.floor((y + r) / CELL); cy++) {
        for (const s of this.cells.get(cellKey(cx, cy)) ?? []) {
          const d = Math.hypot(s.cx - x, s.cy - y);
          if (d <= r) fn(s, d);
        }
      }
    }
  }

  /** The open shop whose room (or doorway) contains the map point, if any. */
  roomAt(x: number, y: number): Shop | null {
    let found: Shop | null = null;
    this.near(x, y, 12, (s) => {
      if (found || s.closed) return;
      const [lx, lz] = toLocal(s, x, y);
      if (lz < -0.05 || lz > s.depth) return;
      if (lz < WALL_T ? lx >= s.open0 && lx <= s.open1 : lx >= s.room0 && lx <= s.room1) found = s;
    });
    return found;
  }
}

function cellKey(cx: number, cy: number): number {
  return (cx + 32768) * 65536 + (cy + 32768);
}

/** Map point to a shop's local (x along the wall, z inward from the facade line). */
export function toLocal(s: Shop, x: number, y: number): [number, number] {
  const dx = x - s.cx, dy = y - s.cy;
  return [dx * s.ux + dy * s.uy, -(dx * s.nx + dy * s.ny)];
}

/** A shop's local (x, z) to a map point. */
export function toMap(s: Shop, lx: number, lz: number): [number, number] {
  return [s.cx + s.ux * lx - s.nx * lz, s.cy + s.uy * lx - s.ny * lz];
}

/** Looks up the signboard hanging on the wall at a point (its text), within 0.6 m. */
function signIndex(world: WorldData): (x: number, y: number) => string | null {
  const s = world.signs ?? [];
  const grid = new Map<number, number[]>();
  const G = 8;
  for (let i = 0; i + 7 < s.length; i += 8) {
    const x = (s[i] + s[i + 2]) / 2, y = (s[i + 1] + s[i + 3]) / 2;
    const key = cellKey(Math.floor(x / G), Math.floor(y / G));
    let cell = grid.get(key);
    if (!cell) grid.set(key, (cell = []));
    cell.push(i);
  }
  return (x, y) => {
    let best = -1, bestD = 0.6;
    for (let gx = Math.floor(x / G) - 1; gx <= Math.floor(x / G) + 1; gx++) {
      for (let gy = Math.floor(y / G) - 1; gy <= Math.floor(y / G) + 1; gy++) {
        for (const i of grid.get(cellKey(gx, gy)) ?? []) {
          const d = Math.hypot((s[i] + s[i + 2]) / 2 - x, (s[i + 1] + s[i + 3]) / 2 - y);
          if (d < bestD) { bestD = d; best = i; }
        }
      }
    }
    return best < 0 ? null : world.signTexts[s[best + 7]] ?? null;
  };
}

/** Distance from a point on a wall, straight in (against the outward normal), to the far side of the footprint. */
function inward(ring: number[], holes: number[][] | undefined, x: number, y: number, nx: number, ny: number): number {
  const rx = -nx, ry = -ny;
  let best = Infinity;
  for (const r of [ring, ...(holes ?? [])]) {
    const n = r.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = r[i * 2], ay = r[i * 2 + 1], sx = r[j * 2] - ax, sy = r[j * 2 + 1] - ay;
      const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-9) continue;
      const qx = ax - x, qy = ay - y;
      const t = (qx * sy - qy * sx) / den, u = (qx * ry - qy * rx) / den;
      if (t > 0.05 && u >= 0 && u <= 1 && t < best) best = t;
    }
  }
  return best;
}

/** Whether two convex quads ([x, y] x 4, flat) overlap by more than a sliver (separating axes). */
function overlaps(a: number[], b: number[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const ex = poly[j * 2] - poly[i * 2], ey = poly[j * 2 + 1] - poly[i * 2 + 1];
      const ax = -ey, ay = ex;
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
      for (let k = 0; k < 4; k++) {
        const pa = a[k * 2] * ax + a[k * 2 + 1] * ay, pb = b[k * 2] * ax + b[k * 2 + 1] * ay;
        minA = Math.min(minA, pa); maxA = Math.max(maxA, pa);
        minB = Math.min(minB, pb); maxB = Math.max(maxB, pb);
      }
      const len = Math.hypot(ax, ay) || 1;
      if (maxA <= minB + 0.05 * len || maxB <= minA + 0.05 * len) return false;
    }
  }
  return true;
}
