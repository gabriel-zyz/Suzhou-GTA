import { BuildingStyle, Front, type SignLook, type WorldData } from './types';
import { SURFACE_Y } from './surfaceLevels';
import { CLOSED_NAMES, SHOP_KINDS, classify, maxDepth, type ShopKind } from './shopKinds';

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
/** A unit stops this far (m) short of a gap in the shopfronts (world.shopGaps): its awning reaches 0.2 m past it, and the glass 0.4 m on. */
const GAP_AWNING = 0.35;
/** Party wall between neighbouring rooms is twice this. */
const ROOM_INSET = 0.1;
const MIN_DEPTH = 2.2;
/** A stair door (a dance hall upstairs) needs only the foot of its stairs. */
const MIN_STAIR_DEPTH = 1.2;

/** A stair door's doorway and the passage behind it (local x), in the middle of the opening (shopfronts.ts draws it); `hall`: 精气旺座舞厅's double doors (danceHall.ts). */
export function stairPassage(open0: number, open1: number, hall = false): [number, number] {
  const c = (open0 + open1) / 2, dw = hall ? Math.min(HALL_DOOR, open1 - open0 - 1.2) : Math.min(1.3, Math.max(0.9, (open1 - open0) * 0.24));
  return [c - dw / 2, c + dw / 2];
}
/** 精气旺座舞厅's doorway: its width, and its head over the floor outside (m; ISSUES B121). */
export const HALL_DOOR = 1.9;
const HALL_TOP = 2.8;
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
  /**
   * The signboard's look (店面规范, scripts/lib/shopfronts.mjs): the trade, its room (kind), the
   * colour of the front round the opening, the door, the awning, what stands outside. Null for
   * data built before signLooks.
   */
  look: SignLook | null;
  kind: ShopKind;
  /** Shutter down: no opening, no room. */
  closed: boolean;
  /** Shut only for want of depth behind the front (a shallow house, or the rooms either side take the room): shown as a lit display window, not a shutter (ISSUES B96). */
  shallow?: boolean;
  /** In 仁恒仓街's glass-fronted blocks (b.rh): an empty unit there stands bare behind its glass, no shutter (ISSUES B52). */
  mall?: boolean;
  /** The signboard over the opening: its bottom and top, and half its width (m). */
  board?: { bottom: number; top: number; half: number };
  /**
   * How far above the floor the room's floor is drawn: over a park or a plaza that runs under the house
   * (双塔's green under the row on 定慧寺巷), clear of that surface; 0 elsewhere (ISSUES B54).
   */
  lift?: number;
  seed: number;
  /** Floor height: level with the pavement outside the door (set once pavements exist). */
  floor: number;
}

const CELL = 24;
/** A fixed-seed draw in [0, 1) (the same as scripts/lib/geometry.mjs hash01). */
const hash01 = (n: number): number => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };

export class Shops {
  readonly list: Shop[] = [];
  /** Shops by building, then by edge. */
  private readonly byWall = new Map<number, Map<number, Shop[]>>();
  private readonly cells = new Map<number, Shop[]>();

  constructor(world: WorldData) {
    const signs = signIndex(world);
    world.buildings.forEach((b, bi) => {
      if (b.s !== BuildingStyle.Traditional && b.s !== BuildingStyle.Modern && b.s !== BuildingStyle.Commercial) return;
      // (Shops long shut behind their roller shutters, b.cl: no shop opens in them, B3 fifth re-sweep.)
      if (b.cl) return;
      const fr = b.fr ?? [];
      const n = b.p.length / 2;
      const rooms: number[][] = [];
      const wallTop = b.s === BuildingStyle.Traditional && !b.g ? b.h - COPING : b.h;
      const band = Math.min(b.s === BuildingStyle.Traditional ? 3.4 : b.s === BuildingStyle.Commercial ? 4.5 : 3.6, wallTop);
      const openTop = Math.min(b.s === BuildingStyle.Traditional ? (b.h >= 5.5 ? 2.75 : 2.6) : b.s === BuildingStyle.Commercial ? 3.3 : 2.25, band - 0.3);
      const ceiling = Math.min(openTop + 0.4, band - 0.08);
      // Rooms are sized once every shopfront of the house is known: stair doors' passages first (they
      // are narrow), then the rest, none into another (round a corner).
      const pending: { shop: Shop; room: number }[] = [];
      for (let k = 0; k + 1 < fr.length; k += 2) {
        if (fr[k + 1] !== Front.Shop) continue;
        const edge = fr[k], j = (edge + 1) % n;
        const ax = b.p[edge * 2], ay = b.p[edge * 2 + 1], bx = b.p[j * 2], by = b.p[j * 2 + 1];
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 2.5) continue;
        const ux = (bx - ax) / len, uy = (by - ay) / len, nx = uy, ny = -ux;
        const slots: Shop[] = [];
        // (Before a lift tower no unit opens, world.shopGaps: 人民商场 on 北局, beiju.ts makeRoomForTowers, B244 第三批.)
        const gapsHere: [number, number][] = [];
        const G = world.shopGaps ?? [];
        for (let k2 = 0; k2 + 3 < G.length; k2 += 4) {
          const t0 = (G[k2] - ax) * ux + (G[k2 + 1] - ay) * uy, t1 = (G[k2 + 2] - ax) * ux + (G[k2 + 3] - ay) * uy;
          const w0 = (G[k2] - ax) * nx + (G[k2 + 1] - ay) * ny, w1 = (G[k2 + 2] - ax) * nx + (G[k2 + 3] - ay) * ny;
          if (Math.abs(w0) < 0.6 && Math.abs(w1) < 0.6) gapsHere.push([Math.min(t0, t1), Math.max(t0, t1)]);
        }
        // The units along the wall: evenly, SLOT_LENGTH or so each; with a gap, laid along each stretch either side of it,
        // kept GAP_AWNING clear of it, as an awning reaches past its unit's opening (buildings.ts). (Whole units dropped
        // where they met a gap at first: 北局's front was left with none, its wall a painted shop front, B244 第四批.)
        const units: { t: number; half: number; end0: boolean; end1: boolean }[] = [];
        const stretches: [number, number][] = [];
        {
          let s0 = 0;
          for (const [g0, g1] of gapsHere.sort((p, q2) => p[0] - q2[0])) {
            if (g0 - GAP_AWNING > s0) stretches.push([s0, Math.min(len, g0 - GAP_AWNING)]);
            s0 = Math.max(s0, g1 + GAP_AWNING);
          }
          if (s0 < len) stretches.push([s0, len]);
        }
        for (const [s0, s1] of stretches) {
          const L = s1 - s0;
          if (gapsHere.length && L < 2.5) continue;
          const count = Math.max(1, Math.round(L / SLOT_LENGTH)), sl = L / count;
          for (let q = 0; q < count; q++) units.push({ t: s0 + sl * (q + 0.5), half: sl / 2, end0: q === 0 && s0 <= 0, end1: q === count - 1 && s1 >= len });
        }
        for (let q = 0; q < units.length; q++) {
          const { t: tu, half, end0, end1 } = units[q];
          const cx = ax + ux * tu, cy = ay + uy * tu;
          const seed = bi * 101 + edge * 7 + q;
          const sign = signs(cx + nx * 0.12, cy + ny * 0.12);
          const name = sign?.text ?? null;
          const look = sign?.look?.trade ? sign.look : null;
          // The room the 店面规范 gives the shop's trade; older data without looks goes by the name.
          const kind = look?.kind && SHOP_KINDS.has(look.kind as ShopKind) ? (look.kind as ShopKind) : classify(name ?? '', seed);
          const open0 = -half + (end0 ? CORNER_PIER : PIER), open1 = half - (end1 ? CORNER_PIER : PIER);
          const room0 = -half + ROOM_INSET, room1 = half - ROOM_INSET;
          // By day nearly every shop on the street is open (百度全景 观前街 2016, ISSUES B96): a slot with no sign
          // trades without one, but for one shut unit in about three along a wall; the odd shut shop, the narrow
          // and the low openings keep their shutters.
          // (A 现实表 店开 house, b.so, has every unit open as the panorama has them: 九胜巷's 美罗 block, D5 11-10.)
          const closed = (!name && b.so !== 1 && hash01(seed * 7 + 2) < 0.35) || (!!name && CLOSED_NAMES.test(name)) || open1 - open0 < 1.6 || openTop < 1.9;
          // (精气旺座舞厅's doorway is taller than a walk-up's, its board over it, ISSUES B121.)
          const hall = !!look?.hall && !closed, top = hall ? Math.min(HALL_TOP, band - 0.5) : openTop;
          const shop: Shop = {
            id: this.list.length, building: bi, edge, cx, cy, ux, uy, nx, ny, half, open0, open1, room0, room1,
            depth: 0, openTop: top, ceiling: hall ? Math.min(top + 0.4, band - 0.08) : ceiling, band, style: b.s, name, look, kind, closed, seed, floor: 0,
          };
          if (b.rh === 1) shop.mall = true;
          if (sign) shop.board = sign.board;
          if (!closed) {
            // As deep as the footprint allows (sampled across the room), less a back wall.
            let room = Infinity;
            for (const x of [room0 + 0.05, 0, room1 - 0.05]) room = Math.min(room, inward(b.p, b.hl, cx + ux * x, cy + uy * x, nx, ny));
            pending.push({ shop, room });
          }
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
      for (const stairs of [true, false]) {
        for (const { shop: s, room } of pending) {
          if ((s.look?.door === 'stairs') !== stairs) continue;
          // A stair door's room is only its passage.
          const [x0, x1] = stairs ? stairPassage(s.open0, s.open1, !!s.look?.hall) : [s.room0, s.room1];
          const corners = (d: number) => [
            s.cx + s.ux * x0, s.cy + s.uy * x0, s.cx + s.ux * x1, s.cy + s.uy * x1,
            s.cx + s.ux * x1 - s.nx * d, s.cy + s.uy * x1 - s.ny * d, s.cx + s.ux * x0 - s.nx * d, s.cy + s.uy * x0 - s.ny * d,
          ];
          const least = stairs ? MIN_STAIR_DEPTH : MIN_DEPTH;
          let depth = Math.min(room - 0.4, maxDepth(s.kind));
          while (depth >= least && rooms.some((r) => overlaps(r, corners(depth)))) depth -= 0.4;
          if (depth < least) { s.closed = true; s.shallow = room >= 1.0; } else {
            s.depth = depth;
            rooms.push(corners(depth));
          }
        }
      }
    });
    this.liftOverSurfaces(world);
    const open = this.list.filter((s) => !s.closed).length;
    console.info(`[shops] ${this.list.length} shopfronts, ${open} open with a room`);
  }

  /** Rooms standing on a park's or a plaza's surface get their floor drawn just over it. */
  private liftOverSurfaces(world: WorldData): void {
    const layers: [number[], number[][] | undefined, number][] = [
      ...world.green.map((g): [number[], number[][] | undefined, number] => [g.p, g.hl, SURFACE_Y.green]),
      ...world.plazas.map((g): [number[], number[][] | undefined, number] => [g.p, g.hl, SURFACE_Y.plaza]),
    ];
    for (const [ring, holes, y] of layers) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i + 1 < ring.length; i += 2) {
        x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]);
        y0 = Math.min(y0, ring[i + 1]); y1 = Math.max(y1, ring[i + 1]);
      }
      this.near((x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0) / 2 + 12, (s) => {
        if (s.closed || (s.lift ?? 0) >= y + 0.03) return;
        for (const t of [0.15, 0.5, 0.9]) {
          const px = s.cx - s.nx * s.depth * t, py = s.cy - s.ny * s.depth * t;
          if (inRing(ring, px, py) && !holes?.some((h) => inRing(h, px, py))) {
            // (A hair over it is not enough: the ground's layers are drawn pulled toward the camera.)
            s.lift = y + 0.03;
            return;
          }
        }
      });
    }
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
    // Asked for everyone walking about, every frame (people/crowd.ts): nothing made while looking.
    const r = 12;
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
      for (let cy = Math.floor((y - r) / CELL); cy <= Math.floor((y + r) / CELL); cy++) {
        const list = this.cells.get(cellKey(cx, cy));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          if (s.closed) continue;
          const dx = x - s.cx, dy = y - s.cy;
          if (dx * dx + dy * dy > r * r) continue;
          // (toLocal, unrolled.)
          const lx = dx * s.ux + dy * s.uy, lz = -(dx * s.nx + dy * s.ny);
          if (lz < -0.05 || lz > s.depth) continue;
          if (lz < WALL_T ? lx >= s.open0 && lx <= s.open1 : lx >= s.room0 && lx <= s.room1) return s;
        }
      }
    }
    return null;
  }
}

function inRing(p: number[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = p.length / 2 - 1; i < p.length / 2; j = i++) {
    const xi = p[i * 2], yi = p[i * 2 + 1], xj = p[j * 2], yj = p[j * 2 + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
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

/** Looks up the signboard hanging on the wall at a point (its text and look), within 0.6 m. */
function signIndex(world: WorldData): (x: number, y: number) => { text: string; look?: SignLook; board: { bottom: number; top: number; half: number } } | null {
  const s = world.signs ?? [];
  const grid = new Map<number, number[]>();
  const G = 8;
  for (let i = 0; i + 7 < s.length; i += 8) {
    const look = world.signLooks?.[s[i + 6]];
    if (look?.blade || look?.up || look?.roof) continue;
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
    if (best < 0) return null;
    const half = Math.hypot(s[best + 2] - s[best], s[best + 3] - s[best + 1]) / 2;
    return { text: world.signTexts[s[best + 7]] ?? '', look: world.signLooks?.[s[best + 6]], board: { bottom: s[best + 4], top: s[best + 4] + s[best + 5], half } };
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
