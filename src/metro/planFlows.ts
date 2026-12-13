// Passenger routes through a planned station (ISSUES B255), one way, from a
// train door up the occupied platform's escalator, through a gate line and
// along a bent corridor to the street, or the reverse. The hall part is found
// on a grid in S (breadth-first from each gate, then pulled straight), so it
// goes round the stair openings and railings of every platform. Points are in
// face A of the occupied deck, with their floor height.
import { HEAD_OUT, ISLAND, MID, RAMP, TWIN_X, acrossTracks } from './island';
import { beltSpeed } from './path';
import {
  CORE_TOP,
  HALL_Y,
  STREET_Y,
  arrival,
  blockedAt,
  deep,
  faceB,
  floorAt,
  fromS,
  project,
  toS,
  type Deck,
  type Door,
  type Fence,
  type Plan,
} from './stationPlan';

export interface Point {
  x: number;
  z: number;
  /** Floor height, occupied face frame. */
  y: number;
  /** Above the island: drawn with the hall. */
  hall: boolean;
  /** Speed on the segment that ends at this point. */
  speed: number;
}
export type Face = 0 | 1;
export const AISLE = [2.7, ISLAND - 2.7] as const;
export const SPOT = [2.95, ISLAND - 2.95] as const;
const RIDE = RAMP + 12.17;
const CELL = 0.5;

type Q = { x: number; z: number };
/** Breadth-first distances over the hall floor of one plan, from a seed. */
class Field {
  dist: Int32Array;
  private grid: Grid;
  private open: Uint8Array;
  constructor(grid: Grid, seed: Q, open: Uint8Array) {
    this.grid = grid;
    this.open = open;
    this.dist = new Int32Array(grid.w * grid.h).fill(-1);
    const s = grid.cell(seed.x, seed.z);
    if (s < 0) return;
    const queue = [s];
    this.dist[s] = 0;
    for (let i = 0; i < queue.length; i++) {
      const c = queue[i],
        cx = c % grid.w,
        cz = (c - cx) / grid.w;
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = cx + dx,
          nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= grid.w || nz >= grid.h) continue;
        const n = nz * grid.w + nx;
        if (!this.open[n] || this.dist[n] >= 0) continue;
        this.dist[n] = this.dist[c] + 1;
        queue.push(n);
      }
    }
  }
  /** Path from `from` down to the seed, as grid centres. */
  descend(from: Q): Q[] | undefined {
    const g = this.grid;
    let c = g.cell(from.x, from.z);
    if (c < 0 || this.dist[c] < 0) {
      // Start beside a railing: take the nearest reached cell.
      let best = -1,
        gap = Infinity;
      for (let i = 0; i < this.dist.length; i++) {
        if (this.dist[i] < 0) continue;
        const p = g.centre(i),
          d = Math.hypot(p.x - from.x, p.z - from.z);
        if (d < gap) [best, gap] = [i, d];
      }
      if (gap > 3) return;
      c = best;
    }
    const out: Q[] = [g.centre(c)];
    while (this.dist[c] > 0) {
      const cx = c % g.w,
        cz = (c - cx) / g.w;
      let next = c;
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = cx + dx,
          nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= g.w || nz >= g.h) continue;
        const n = nz * g.w + nx;
        if (this.dist[n] >= 0 && this.dist[n] < this.dist[next]) next = n;
      }
      if (next === c) break;
      c = next;
      out.push(g.centre(c));
    }
    return out;
  }
}
class Grid {
  x0: number;
  z0: number;
  w: number;
  h: number;
  constructor(plan: Plan) {
    const xs = plan.strips.flatMap((s) => [s.ax, s.bx]),
      zs = plan.strips.flatMap((s) => [s.az, s.bz]);
    this.x0 = Math.min(...xs) - 20;
    this.z0 = Math.min(...zs) - 20;
    this.w = Math.ceil((Math.max(...xs) + 20 - this.x0) / CELL);
    this.h = Math.ceil((Math.max(...zs) + 20 - this.z0) / CELL);
  }
  cell(x: number, z: number) {
    const i = Math.floor((x - this.x0) / CELL),
      j = Math.floor((z - this.z0) / CELL);
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : j * this.w + i;
  }
  centre(c: number) {
    const i = c % this.w;
    return { x: this.x0 + (i + 0.5) * CELL, z: this.z0 + ((c - i) / this.w + 0.5) * CELL };
  }
}
const nearFence = (f: Fence, x: number, z: number) => {
  const { t, q, L } = project(f, x, z);
  return t > -0.4 && t < L + 0.4 && Math.abs(q) < 0.6;
};

export interface PreparedRoutes {
  open: Uint8Array<ArrayBuffer>;
  walks: Map<string, Q[] | undefined>;
}

/** Routes of one station, cached per gate line and street door. */
export class PlanRoutes {
  private grid: Grid;
  private open: Uint8Array<ArrayBuffer>;
  private walks = new Map<string, Q[] | undefined>();
  private fields = new Map<string, Field>();
  readonly plan: Plan;
  constructor(plan: Plan, prepared?: PreparedRoutes) {
    this.plan = plan;
    const g = (this.grid = new Grid(plan));
    if (prepared) {
      this.open = prepared.open;
      this.walks = prepared.walks;
      return;
    }
    this.open = new Uint8Array(g.w * g.h);
    // A 16×16 tile fits inside this circle, including the quarter-metre
    // probes at the cell edges. Reject distant strips once per tile rather
    // than projecting every cell on every corridor of a long gallery.
    const size = 16,
      radius = (Math.SQRT2 * size * CELL) / 2 + 1e-5;
    const tile = { ...plan };
    const clear = (x: number, z: number) => {
      const f = floorAt(tile, x, z, HALL_Y, 0.25);
      return f && Math.abs(f.y - HALL_Y) < 0.05 && !blockedAt(tile, x, z, HALL_Y);
    };
    for (let j = 0; j < g.h; j += size)
      for (let i = 0; i < g.w; i += size) {
        const cx = g.x0 + (i + size / 2) * CELL,
          cz = g.z0 + (j + size / 2) * CELL;
        tile.strips = plan.strips.filter((s) => {
          const { t, q, L } = project(s, cx, cz);
          return t >= -radius && t <= L + radius && Math.abs(q) <= s.w / 2 + radius;
        });
        tile.discs = plan.discs.filter((d) => Math.hypot(cx - d.x, cz - d.z) <= d.r + radius);
        if (!tile.strips.length && !tile.discs.length) continue;
        tile.columns = plan.columns.filter((c) => Math.hypot(cx - c.x, cz - c.z) <= 1.5 + radius);
        tile.fences = plan.fences.filter((f) => {
          const { t, q, L } = project(f, cx, cz);
          return t >= -radius - 1 && t <= L + radius + 1 && Math.abs(q) <= radius + 1;
        });
        for (let row = j; row < Math.min(j + size, g.h); row++)
          for (let col = i; col < Math.min(i + size, g.w); col++) {
            const c = row * g.w + col,
              { x, z } = g.centre(c);
            if (
              clear(x, z) &&
              clear(x + 0.25, z) &&
              clear(x - 0.25, z) &&
              clear(x, z + 0.25) &&
              clear(x, z - 0.25) &&
              !tile.fences.some((f) => nearFence(f, x, z))
            )
              this.open[c] = 1;
          }
      }
  }
  /** Both faces may start from different stairs, even on the same line. */
  prepare(): PreparedRoutes {
    for (const deck of this.plan.decks) {
      if (deck.twin) continue;
      for (const face of (deck.side ? [0, 1] : [0]) as Face[]) {
        const start = onFace(deck, face).deck;
        for (const door of this.plan.doors) for (let lane = 0; lane < 3; lane++) this.exitWalk(start, door, lane);
      }
    }
    return { open: this.open, walks: this.walks };
  }
  private field(key: string, seed: Q) {
    let f = this.fields.get(key);
    if (!f) this.fields.set(key, (f = new Field(this.grid, seed, this.open)));
    return f;
  }
  /** Lane `j` of gate line `i`: a point 1.6 m into the paid side and one
   * 1.6 m out on the unpaid side. */
  lane(i: number, j: number) {
    const f = this.plan.fences[i],
      gate = this.plan.gates[i];
    const L = Math.hypot(f.bx - f.ax, f.bz - f.az);
    const k = Math.min(j, f.posts.length - 2);
    const t = (f.posts[k] + f.posts[k + 1]) / 2;
    const x = f.ax + ((f.bx - f.ax) * t) / L,
      z = f.az + ((f.bz - f.az) * t) / L;
    return {
      paid: { x: x - gate.nx * 1.6, z: z - gate.nz * 1.6 },
      free: { x: x + gate.nx * 1.6, z: z + gate.nz * 1.6 },
    };
  }
  gateLines() {
    return this.plan.fences.map((_, i) => i).filter((i) => this.plan.fences[i].posts.length >= 2);
  }
  /** Straightened hall walk from `a` to the seed `key`. */
  private walk(key: string, seed: Q, from: Q) {
    const cells = this.field(key, seed).descend(from);
    if (!cells) return;
    const pts = [from, ...cells, seed];
    const out = [pts[0]];
    let i = 0;
    while (i < pts.length - 1) {
      let j = pts.length - 1;
      while (j > i + 1 && !this.clear(pts[i], pts[j])) j--;
      out.push(pts[j]);
      i = j;
    }
    return out;
  }
  private clear(a: Q, b: Q) {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25);
    for (let k = 1; k < n; k++) {
      const c = this.grid.cell(a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n);
      if (c < 0 || !this.open[c]) return false;
    }
    return true;
  }
  /** Hall walk in S from `from` to `to`, round openings and railings. */
  hallWalk(from: Q, to: Q) {
    return this.walk(`t${to.x.toFixed(1)},${to.z.toFixed(1)}`, to, from);
  }
  /** From a deck's arrival in the hall to a street door through lane `j` of
   * the first gate line that leads there: hall points in S, or nothing. */
  exitWalk(deck: Deck, door: Door, j: number) {
    const key = [deck.line, deck.pose.x, deck.pose.z, deck.pose.a, door.owner, door.number, j].join('/');
    if (this.walks.has(key)) return this.walks.get(key);
    const lines = this.gateLines();
    for (let k = 0; k < lines.length; k++) {
      const route = this.hallOut(deck, lines[(k + j) % lines.length], j, door);
      if (route) {
        this.walks.set(key, route);
        return route;
      }
    }
    this.walks.set(key, undefined);
  }
  /** Through gate line `g` lane `j` only. */
  hallOut(deck: Deck, g: number, j: number, door: Door) {
    const { paid, free } = this.lane(g, j);
    const head = toS(deck.pose, arrival(deck) + 1.2, MID - 0.8);
    const a = this.walk(`p${g}.${j}`, paid, head);
    const [mouth] = door.path;
    const b = this.walk(`f${g}.${j}`, free, mouth);
    if (!a || !b) return;
    return [...a, ...b.reverse()];
  }
}

/** Face A of `deck` from S, with height. */
const inDeck = (deck: Deck, p: Q, y: number, hall = true, speed = 1): Point => ({
  ...fromS(deck.pose, p.x, p.z),
  y: y - deck.pose.y,
  hall,
  speed,
});

/** 乐桥 line 1 (B256): its escalators rise to line 4's side platforms, so
 * its passengers come and go through one of the two transfer doors, 2.5 m
 * past which they leave or appear. `core` 1 is the island's second core,
 * the first turned about TWIN_X / 2: its route is the first's, turned. */
function transfer(face: Face, door: number, core: number, v: number, out: boolean, spot = door) {
  const turn = (x: number, z: number) => (core ? { x: TWIN_X - x, z: ISLAND - z } : { x, z });
  // The face's aisle as seen from the chosen core.
  const f = (core ? 1 - face : face) as Face;
  const p: Point[] = [];
  const add = (x: number, z: number, y: number, hall: boolean, speed = v) => p.push({ ...turn(x, z), y, hall, speed });
  const beyond = CORE_TOP + HEAD_OUT + 2.5;
  if (out) {
    p.push({ x: door, z: face ? ISLAND - 0.6 : 0.6, y: 0, hall: false, speed: 0 });
    p.push({ x: door, z: AISLE[face], y: 0, hall: false, speed: v });
    add(RAMP - 2.2, AISLE[f], 0, false);
    add(RAMP - 1.5, MID - 0.8, 0, false);
    add(RAMP - 0.09, MID - 0.8, 0, false, v * 0.7);
    add(RIDE, MID - 0.8, 6, true, beltSpeed);
    add(CORE_TOP + 0.3, MID - 0.8, 6, true);
    add(beyond, MID - 0.8, 6, true);
    return p;
  }
  add(beyond, MID + 0.6, 6, true, 0);
  add(0.9, MID + 0.6, 6, true);
  add(RAMP, MID + 0.6, 0, true, v * 0.75);
  add(RAMP - 1.5, MID + 0.6, 0, false);
  add(RAMP - 2.4, SPOT[f], 0, false);
  p.push({ x: spot, z: SPOT[face], y: 0, hall: false, speed: v });
  return p;
}

/** Off a train at `door` on `face`, up the escalator, out through a gate. */
export function outbound(r: PlanRoutes, deck: Deck, face: Face, door: number, exit: Door, j: number, v: number) {
  if (deck.twin) return transfer(face, door, j % 2, v, true);
  const hall = r.exitWalk(deck, exit, j);
  if (!hall) return;
  const p: Point[] = [];
  const add = (x: number, z: number, y: number, inHall: boolean, speed = v) => p.push({ x, z, y, hall: inHall, speed });
  const edge = face ? ISLAND - 0.6 : 0.6;
  add(door, edge, 0, false, 0);
  add(door, AISLE[face], 0, false);
  add(RAMP - 2.2, AISLE[face], 0, false);
  add(RAMP - 1.5, MID - 0.8, 0, false);
  add(RAMP - 0.09, MID - 0.8, 0, false, v * 0.7);
  add(RIDE, MID - 0.8, 6, true, beltSpeed);
  if (deep(deck)) {
    add(CORE_TOP + 0.3, MID - 0.8, 6, true);
    add(CORE_TOP + 12.2, MID - 0.8, 12, true, v * 0.55);
  }
  for (const q of hall) p.push(inDeck(deck, q, HALL_Y, true, v));
  street(p, deck, exit, v, true);
  return p;
}
/** In from a street door, through a gate, down the fixed stair to a spot beside a train door. */
export function inbound(r: PlanRoutes, deck: Deck, exit: Door, j: number, face: Face, spot: number, v: number) {
  if (deck.twin) return transfer(face, spot, j % 2, v, false, spot);
  const hall = r.exitWalk(deck, exit, j);
  if (!hall) return;
  const p: Point[] = [];
  street(p, deck, exit, v, false);
  for (const q of [...hall].reverse()) p.push(inDeck(deck, q, HALL_Y, true, v));
  const add = (x: number, z: number, y: number, inHall: boolean, speed = v) => p.push({ x, z, y, hall: inHall, speed });
  if (deep(deck)) {
    add(CORE_TOP + 12.6, MID + 0.6, 12, true);
    add(CORE_TOP + 0.2, MID + 0.6, 6, true, v * 0.6);
  } else add(1.3, MID + 0.6, 6, true);
  add(0.9, MID + 0.6, 6, true);
  add(RAMP, MID + 0.6, 0, true, v * 0.75);
  add(RAMP - 1.5, MID + 0.6, 0, false);
  add(RAMP - 2.4, SPOT[face], 0, false);
  add(spot, SPOT[face], 0, false);
  return p;
}
/** The corridor beyond the hall: mouth, bend, flight, landing, threshold. */
function street(p: Point[], deck: Deck, exit: Door, v: number, out: boolean) {
  const [, bend, foot, top, threshold] = exit.path;
  // Keep to the side of the flight the passers-by use, clear of belts.
  const u = exit.belts === 2 ? -0.268 : exit.belts === 1 ? -0.6 - 0.362 * (out ? 1 : -1) : -0.52 * (out ? 1 : -1);
  // The stair model's local +x is (dz, -dx) of the flight.
  const side = (q: Q) => ({ x: q.x + exit.dz * u * exit.scale, z: q.z - exit.dx * u * exit.scale });
  const climb = v * 0.6;
  const legs: [Q, number, number][] = exit.lift
    ? [
        [bend, HALL_Y, v],
        [foot, HALL_Y, v],
        [{ x: threshold.x - exit.dx * 2, z: threshold.z - exit.dz * 2 }, HALL_Y, v],
      ]
    : [
        [bend, HALL_Y, v],
        [side(foot), HALL_Y, v],
        [side(top), STREET_Y, climb],
        [side(threshold), STREET_Y, v],
      ];
  const pts = out ? legs : [...legs].reverse();
  pts.forEach(([q, y, speed], i) => {
    // Inbound, the climb speed belongs to the segment that goes down it.
    const s = out ? speed : i === 2 ? climb : v;
    p.push(inDeck(deck, q, y, true, i === 0 && !out ? 0 : s));
  });
}

/** Walks between two street doors of a gallery, in S. */
export function galleryLoop(plan: Plan, j: number, v: number, t: number) {
  const doors = plan.doors.filter((d) => d.owner === plan.gallery?.name);
  if (doors.length < 2 || !plan.gallery) return;
  const g = plan.gallery;
  const axis = (q: Q) => fromS(g.pose, q.x, q.z);
  const pairs = doors.flatMap((a, i) => doors.filter((_, k) => k !== i).map((b) => [a, b] as const));
  const [a, b] = pairs[(j * 7 + Math.floor(j * 2.3)) % pairs.length];
  const lane = (q: Q, k: number) => toS(g.pose, axis(q).x, k);
  const ahead = axis(b.path[0]).x > axis(a.path[0]).x ? -0.75 : 0.75;
  const pts: [Q, number][] = [
    [a.path[4], STREET_Y],
    [a.path[3], STREET_Y],
    [a.path[2], HALL_Y],
    [a.path[1], HALL_Y],
    [a.path[0], HALL_Y],
    [lane(a.path[0], ahead), HALL_Y],
    [lane(b.path[0], ahead), HALL_Y],
    [b.path[0], HALL_Y],
    [b.path[1], HALL_Y],
    [b.path[2], HALL_Y],
    [b.path[3], STREET_Y],
    [b.path[4], STREET_Y],
  ];
  const lengths = pts.slice(1).map(([q], i) => Math.hypot(q.x - pts[i][0].x, q.z - pts[i][0].z));
  const total = lengths.reduce((n, l) => n + l, 0);
  let d = (t * v + j * 41.7) % (total + 9);
  for (let i = 0; i < lengths.length; i++) {
    if (d <= lengths[i]) {
      const u = d / lengths[i],
        [p0, y0] = pts[i],
        [p1, y1] = pts[i + 1];
      return {
        x: p0.x + (p1.x - p0.x) * u,
        z: p0.z + (p1.z - p0.z) * u,
        y: y0 + (y1 - y0) * u,
        heading: Math.atan2(p1.x - p0.x, p1.z - p0.z),
        pace: v,
      };
    }
    d -= lengths[i];
  }
}

/** A face of `deck` as the routes above see it. Face B of side platforms
 * is a face A of its own across the tracks (B255): its trips are built there
 * and mapped back into the deck's face A frame, door and spot mirrored so
 * that they land where the caller asked. */
function onFace(deck: Deck, face: Face) {
  if (!deck.side || !face) return { deck, face, back: (p: Point) => p, flip: 1 };
  return {
    deck: { ...deck, pose: faceB(deck.pose, true), side: false },
    face: 0 as Face,
    back: (p: Point) => ({ ...p, ...acrossTracks(p.x, p.z) }),
    flip: -1,
  };
}
/** outbound and inbound for any deck, side platforms included. */
export function outboundOn(r: PlanRoutes, deck: Deck, face: Face, door: number, exit: Door, j: number, v: number) {
  const f = onFace(deck, face);
  return outbound(r, f.deck, f.face, door * f.flip, exit, j, v)?.map(f.back);
}
export function inboundOn(r: PlanRoutes, deck: Deck, exit: Door, j: number, face: Face, spot: number, v: number) {
  const f = onFace(deck, face);
  return inbound(r, f.deck, exit, j, f.face, spot * f.flip, v)?.map(f.back);
}
