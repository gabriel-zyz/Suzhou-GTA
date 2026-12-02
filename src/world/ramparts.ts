import type { WorldData } from './types';
import { polyline, sampleAt, type Polyline } from './terrain';

// The city walls as places to walk (ISSUES B75): the walkway along each wall's top, the tops of the gates' bases
// round their towers, and the stairs (马道) up from the town side. Their shapes and sizes are shared here by the
// drawing (landmarkGates.ts), the ground people stand on (Terrain.setRamparts) and the colliders (WallCollider).

/** A local frame on the map: origin, unit vector along (u), and its left normal (w). */
export interface Frame { ox: number; oy: number; ux: number; uy: number }
export const at = (f: Frame, u: number, w: number): [number, number] => [f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w];

/** The city wall: walkway height, half thickness at the foot and at the top (it is battered), the parapets. */
export const CITY_WALL = { height: 8.2, foot: 5.4, top: 4.6, merlon: 1.0, parapet: 1.0, inner: 0.9 };
/** The crenellated parapet's thickness (outside, the water side) and the low one's (inside). */
export const PARAPET_T = { outer: 0.6, inner: 0.45 };
/**
 * The stairs up a wall: a landing level with the walkway, then a flight down along the wall's foot, `width` out
 * from it with a parapet on its outer side; `rise` per step (as WALL_STAIR in scripts/build-mini.mjs).
 */
export const STAIR = { landing: 2.4, run: 15, width: 2.6, rise: 0.3, rail: 0.35, railHeight: 0.9 };
/** The steps up onto a gate's base where it stands higher than the wall's walkway. */
export const STEP_UP = 4;

/**
 * A gate's base (墩台): half length along the wall, half depth across it, height; its gateways, each
 * [u along the base, half width, springing height]; how high the granite courses at its foot go (0: none).
 */
export interface GateBase {
  half: number; W: number; H: number; doors: [number, number, number][]; plinth: number; tower?: false;
  /** Where the faces start (default just under the ground): below the water for a wall standing in a canal (盘门). */
  bottom?: number;
  /** No name plaque (the pieces of 盘门's barbican and water gates other than the gate itself). */
  plaque?: false;
  /** The tower's size when not TOWER's (盘门's, at 0.7 of the real one, B204). */
  towerSize?: TowerSize;
}
/** 相门: on the wall, standing out 3 m from it each side, one gateway for people (娄门 the same). */
const XIANG_BASE: GateBase = { half: 15, W: CITY_WALL.foot + 3, H: CITY_WALL.height, doors: [[0, 2.6, 4.4]], plinth: 0 };
/**
 * 阊门 (rebuilt 2006, 百度全景 2022): across 西中市, three gateways, the middle one about 6.5 m wide and
 * 7 m to the crown for the street's traffic, the side ones 4.4 m for people and bikes; granite courses to
 * 2.6 m and grey brick above, about 9 m high.
 */
const CHANG_BASE: GateBase = { half: 17, W: 7, H: 9, doors: [[-8.8, 2.2, 3.0], [0, 3.3, 3.9], [8.8, 2.2, 3.0]], plinth: 2.6 };
/** 金门 (1931, 百度全景 2022-09): across 金门路, a big arch for the street and a small one either side, grey stone, no tower (ISSUES B39). */
const JIN_BASE: GateBase = { half: 13, W: 5, H: 9.5, doors: [[-7.6, 1.5, 2.6], [0, 4.3, 3.6], [7.6, 1.5, 2.6]], plinth: 0, tower: false };
/** 平门 (rebuilt 2012, 百度全景 2020-03): three arches, the middle one higher, under a tower like 相门's. */
const PING_BASE: GateBase = { half: 15, W: CITY_WALL.foot + 1.5, H: CITY_WALL.height + 0.8, doors: [[-6.8, 1.9, 2.6], [0, 2.6, 3.4], [6.8, 1.9, 2.6]], plinth: 0 };
/** 胥门 (Ming, 百度全景 2017-05): one arch through the old wall, no tower. */
const XU_BASE: GateBase = { half: 7, W: CITY_WALL.foot + 0.6, H: CITY_WALL.height, doors: [[0, 2.2, 3.2]], plinth: 0, tower: false };
/**
 * 盘门 (ISSUES B56, layout B204 甲; satellite, OSM, zh.wikipedia, landmarks.md「盘门景区」): a square barbican, the tower's
 * base on its west wall over the inner land gate (the big brick arch, 4.2 m wide and 5.3 m to the crown), the small
 * outer land gate in its east wall towards the north end (2.6 × 2.7 m, granite); two water gates across the canal
 * south of it 5 m apart, all granite, the outer one thin and high (6 m to the crown), the inner one deep and low (4 m),
 * the walls down into the water. The tower at 0.7 of the real one (15.5 × 8.7 m, 11.3 m high).
 */
const PAN_PIECE = { half: 9, W: 2.5, H: CITY_WALL.height, plinth: 0, bottom: -1.6, tower: false, plaque: false } as const;
/** 盘门's tower, 0.7 of the real one: about 11 × 6 m and 8 m to the ridge (the model, scripts/blender/panmen.py, to the same). */
export const PAN_TOWER: TowerSize = { hl: 5.4, hw: 3.0, low: 3.2, upHl: 4.4, upHw: 2.2, up: 2.4, plinth: 0.3 };
const PAN_BASES: Record<string, GateBase> = {
  盘门: { half: 14, W: 6.5, H: CITY_WALL.height, doors: [[2.6, 2.1, 3.2]], plinth: 0, bottom: -1.6, towerSize: PAN_TOWER },
  盘门瓮城北: { ...PAN_PIECE, doors: [] },
  盘门瓮城东: { ...PAN_PIECE, half: 14, doors: [[1.4, 1.3, 1.4]], plinth: 1.2 },
  盘门瓮城南: { ...PAN_PIECE, doors: [] },
  盘门水门外: { ...PAN_PIECE, half: 8, W: 1.5, doors: [[0, 3.0, 3.0]], plinth: CITY_WALL.height },
  盘门水门内: { ...PAN_PIECE, half: 8, W: 4, doors: [[0, 3.0, 1.0]], plinth: CITY_WALL.height },
};
const BASES: Record<string, GateBase> = { 阊门: CHANG_BASE, 金门: JIN_BASE, 平门: PING_BASE, 胥门: XU_BASE, ...PAN_BASES };
export const baseOf = (name: string): GateBase => BASES[name] ?? XIANG_BASE;
/** The tower: half length and depth of the lower storey, its height; the upper storey's; its granite plinth's height. */
export const TOWER = { hl: 9, hw: 5.3, low: 4.3, upHl: 7.4, upHw: 3.9, up: 3.3, plinth: 0.45 };
export type TowerSize = typeof TOWER;
/** A base's tower size. */
export const towerOf = (base: GateBase): TowerSize => base.towerSize ?? TOWER;
/** How far the tower's granite plinth reaches past its lower storey. */
export const TOWER_PLINTH_PAD = 1.2;

export interface Tower { f: Frame; name: string; base: GateBase }

export function towersOf(world: WorldData): Tower[] {
  const g = world.cityGates ?? [];
  const out: Tower[] = [];
  for (let i = 0; i + 3 < g.length; i += 4) {
    const name = world.names[g[i + 3]] ?? '';
    out.push({ f: { ox: g[i], oy: g[i + 1], ux: Math.cos(g[i + 2]), uy: Math.sin(g[i + 2]) }, name, base: baseOf(name) });
  }
  return out;
}

/** True where the point lies on a gate's base (padded by `pad`). */
function onBase(towers: Tower[], x: number, y: number, pad = 0): Tower | null {
  for (const t of towers) {
    const dx = x - t.f.ox, dy = y - t.f.oy;
    if (Math.abs(dx * t.f.ux + dy * t.f.uy) <= t.base.half + pad && Math.abs(-dx * t.f.uy + dy * t.f.ux) <= t.base.W + pad) return t;
  }
  return null;
}

/**
 * Where another base as high as this one abuts its face on side `sg` (+1: +w), the stretches along u (B204: 盘门's
 * barbican, its pieces meeting at the corners and the water gates on the south piece): there the face's parapet stays
 * open and the walkway carries on into the other base's (the drawing and the pads both go by this).
 */
export function baseJoins(t: Tower, towers: Tower[], sg: number, walls: readonly WallRun[] = []): [number, number][] {
  const { half, W, H } = t.base, out: [number, number][] = [];
  let run: number | null = null;
  const STEP = 0.1;
  // (盲判第二轮后: a wall's walkway ending against this face joins it too, as 城墙 7 does 盘门瓮城东: wallRuns.)
  const ends: { p: number[]; out: number }[] = [];
  if (Math.abs(H - CITY_WALL.height) <= 0.3) for (const { line, runs, free } of walls) runs.forEach(([r0, r1], ri) => {
    for (const [s, out, k] of [[r0, -1, 0], [r1, 1, 1]] as const) {
      if (free[ri][k]) continue;
      const p = [0, 0, 0, 0];
      sampleAt(line, s, p);
      ends.push({ p, out });
    }
  });
  const onWallEnd = (x: number, y: number) => ends.some(({ p, out }) => {
    const dx = x - p[0], dy = y - p[1], du = (dx * p[2] + dy * p[3]) * out, dw = -dx * p[3] + dy * p[2];
    return du >= -1 && du <= 0.5 && dw >= -CITY_WALL.top + PARAPET_T.outer && dw <= CITY_WALL.top - PARAPET_T.inner;
  });
  for (let k = 0; k <= Math.round((2 * half) / STEP); k++) {
    const u = -half + k * STEP;
    const [x, y] = at(t.f, u, sg * (W + 0.3));
    const on = k < Math.round((2 * half) / STEP) && (onWallEnd(x, y) || towers.some((o) => {
      if (o === t || Math.abs(o.base.H - H) > 0.3) return false;
      const dx = x - o.f.ox, dy = y - o.f.oy, ou = dx * o.f.ux + dy * o.f.uy, ow = -dx * o.f.uy + dy * o.f.ux;
      return Math.abs(ou) <= o.base.half && ow >= -o.base.W + PARAPET_T.outer && ow <= o.base.W - PARAPET_T.inner;
    }));
    if (on && run === null) run = u;
    // (A sliver narrower than a person, where a base only touches another's corner, keeps its parapet.)
    if (!on && run !== null) { if (u - run >= 1.2) out.push([run, u]); run = null; }
  }
  return out;
}

/** The stairs up one wall: at sTop along it the landing's end, the flight going on down in `dir` along the wall, on `side` of it (+1 left). */
export interface Flight {
  wall: number;
  /** Origin on the wall's line at the top of the flight, u down the flight, w its left normal. */
  f: Frame;
  /** Which way across (+1: +w) the stairs stand from the wall. */
  ws: number;
  /** The gap in the wall's parapet on that side: distances along the wall, and which side of the wall (+1 left). */
  s0: number; s1: number; side: number;
}

export interface WallRun {
  line: Polyline;
  /** The stretches drawn as wall, between the gates' bases. */
  runs: [number, number][];
  /** Where each run's ends stop at nothing (a free end, closed by a parapet) rather than at a gate's base. */
  free: [boolean, boolean][];
}

/** Where each wall runs (and where the towers' bases take over), for drawing and for the colliders. */
export function wallRuns(world: WorldData): WallRun[] {
  const towers = towersOf(world);
  const p = [0, 0, 0, 0];
  return (world.cityWalls ?? []).map((pts) => {
    const line = polyline(pts);
    const cuts: [number, number][] = [];
    for (const t of towers) {
      // The tower's distance along this wall, if it stands on it.
      let best = Infinity, sAt = 0;
      for (let s = 0; s <= line.length; s += 0.5) {
        sampleAt(line, s, p);
        const d = Math.hypot(p[0] - t.f.ox, p[1] - t.f.oy);
        if (d < best) { best = d; sAt = s; }
      }
      if (best < 2) cuts.push([sAt - t.base.half, sAt + t.base.half]);
    }
    cuts.sort((a, b) => a[0] - b[0]);
    const runs: [number, number][] = [];
    let from = 0;
    for (const [a, b] of cuts) {
      if (a > from) runs.push([from, a]);
      from = Math.max(from, b);
    }
    if (from < line.length) runs.push([from, line.length]);
    // 盘门 (B204 盲判第二轮后): 城墙 7 ends inside the barbican's east wall (盘门瓮城东), narrower than it: its walkway and
    // parapets stop at that wall's outer face, not 2 m on through its crenels; the two walkways meet there (baseJoins).
    const pan = towers.filter((t) => t.name in PAN_BASES);
    const inPan = (s: number) => { sampleAt(line, s, p); return !!onBase(pan, p[0], p[1], -0.05); };
    for (const r of runs) {
      while (r[1] - r[0] > 1 && inPan(r[1])) r[1] -= 0.05;
      while (r[1] - r[0] > 1 && inPan(r[0])) r[0] += 0.05;
    }
    // An end is free unless a gate's base is right there (a cut, or a wall starting just inside one).
    const free = runs.map(([r0, r1]) => [r0, r1].map((s, k) => {
      sampleAt(line, s, p);
      const out = k ? 1 : -1;
      return !onBase(towers, p[0] + p[2] * out * 1.0, p[1] + p[3] * out * 1.0, 0.3);
    }) as [boolean, boolean]);
    return { line, runs, free };
  });
}

/** The stairs, from WorldData.cityWallStairs: [wall, sTop, dir, side] each. */
export function flightsOf(world: WorldData): Flight[] {
  const st = world.cityWallStairs ?? [], walls = world.cityWalls ?? [];
  const out: Flight[] = [];
  const p = [0, 0, 0, 0];
  for (let i = 0; i + 3 < st.length; i += 4) {
    const [wi, sTop, dir, side] = st.slice(i, i + 4);
    if (!walls[wi]) continue;
    sampleAt(polyline(walls[wi]), sTop, p);
    // u down the flight: along the wall in `dir`; the stairs on the wall's `side`, which is (side·dir) of u.
    const f: Frame = { ox: p[0], oy: p[1], ux: p[2] * dir, uy: p[3] * dir };
    const a = sTop - dir * STAIR.landing;
    out.push({ wall: wi, f, ws: side * dir, s0: Math.min(a, sTop), s1: Math.max(a, sTop), side });
  }
  return out;
}

/**
 * Something one walks on up there: a box in frame f, u0..u1 along by w0..w1 across, its walking height going
 * from h0 at u0 to h1 at u1. `solid`: masonry from the ground up (the stairs), whose sides stop people below too.
 */
export interface Pad { f: Frame; u0: number; u1: number; w0: number; w1: number; h0: number; h1: number; solid?: boolean }

/** Walking height on a pad at a point, or null off it (`pad` widens it). */
export function padHeight(p: Pad, x: number, y: number, pad = 0): number | null {
  const dx = x - p.f.ox, dy = y - p.f.oy;
  const u = dx * p.f.ux + dy * p.f.uy, w = -dx * p.f.uy + dy * p.f.ux;
  if (u < p.u0 - pad || u > p.u1 + pad || w < p.w0 - pad || w > p.w1 + pad) return null;
  const t = p.u1 > p.u0 ? Math.min(Math.max((u - p.u0) / (p.u1 - p.u0), 0), 1) : 0;
  return p.h0 + (p.h1 - p.h0) * t;
}

/** Stations along a polyline: every few metres, and at the given distances. */
export function stations(L: number, extra: number[]): number[] {
  const st = [0, L, ...extra];
  for (let s = 3; s < L; s += 3) st.push(s);
  st.sort((a, b) => a - b);
  return st.filter((s, i) => s >= 0 && s <= L && (i === 0 || s - st[i - 1] > 0.05));
}

/** Every walkable surface of the walls, their gates and stairs. */
export function rampartPads(world: WorldData): Pad[] {
  const { height: H, top } = CITY_WALL;
  const pads: Pad[] = [];
  const t0 = [0, 0, 0, 0], t1 = [0, 0, 0, 0];
  const towers = towersOf(world), walls = wallRuns(world);
  for (const { line, runs, free } of walls) {
    runs.forEach(([r0, r1], ri) => {
      const st = stations(line.length, [r0, r1]).filter((s) => s >= r0 - 0.01 && s <= r1 + 0.01);
      for (let i = 0; i + 1 < st.length; i++) {
        sampleAt(line, st[i], t0);
        sampleAt(line, st[i + 1], t1);
        const len = Math.hypot(t1[0] - t0[0], t1[1] - t0[1]);
        if (len < 0.05) continue;
        const f: Frame = { ox: t0[0], oy: t0[1], ux: (t1[0] - t0[0]) / len, uy: (t1[1] - t0[1]) / len };
        // Between the parapets; short of a free end's parapet; a little over the joins.
        // (Into a gate's base a little where it meets one, so no crack opens between them where the wall comes in askew.)
        const u0 = i === 0 ? (free[ri][0] ? PARAPET_T.outer : -1.5) : -0.05, u1 = i === st.length - 2 ? (free[ri][1] ? len - PARAPET_T.outer : len + 1.5) : len + 0.05;
        pads.push({ f, u0, u1, w0: -top + PARAPET_T.outer, w1: top - PARAPET_T.inner, h0: H, h1: H });
      }
      // Steps up onto a gate's base that stands higher than the walkway.
      for (const [k, s] of [[0, r0], [1, r1]] as const) {
        if (free[ri][k]) continue;
        sampleAt(line, s, t0);
        const out = k ? 1 : -1, tw = onBase(towers, t0[0] + t0[2] * out, t0[1] + t0[3] * out, 0.3);
        if (!tw || tw.base.H - H < 0.25) continue;
        // u from the base back along the wall.
        const f: Frame = { ox: t0[0], oy: t0[1], ux: -t0[2] * out, uy: -t0[3] * out };
        pads.push({ f, u0: -1.5, u1: STEP_UP, w0: -top + PARAPET_T.outer, w1: top - PARAPET_T.inner, h0: tw.base.H, h1: H });
      }
    });
  }
  for (const t of towers) {
    const { half, W, H: bh } = t.base;
    pads.push({ f: t.f, u0: -half, u1: half, w0: -W + PARAPET_T.outer, w1: W - PARAPET_T.inner, h0: bh, h1: bh });
    // Through the parapet where another base joins on (B204), a little into it.
    for (const sg of [-1, 1]) for (const [a, b] of baseJoins(t, towers, sg, walls)) {
      const [w0, w1] = sg > 0 ? [W - PARAPET_T.inner - 0.05, W + 0.05] : [-W - 0.05, -W + PARAPET_T.outer + 0.05];
      pads.push({ f: t.f, u0: a, u1: b, w0, w1, h0: bh, h1: bh });
    }
    if (t.base.tower !== false) {
      const T = towerOf(t.base), pu = T.hl + TOWER_PLINTH_PAD, pw = T.hw + TOWER_PLINTH_PAD, ph = bh + T.plinth;
      pads.push({ f: t.f, u0: -pu, u1: pu, w0: -pw, w1: pw, h0: ph, h1: ph });
    }
  }
  const { landing, run, width, rail } = STAIR;
  for (const fl of flightsOf(world)) {
    // The landing reaches in over the walkway through the gap in the parapet; the flight runs down beside the wall's foot.
    const out = CITY_WALL.foot + width - rail, inL = top - (fl.side > 0 ? PARAPET_T.inner : PARAPET_T.outer) - 0.3, inF = CITY_WALL.foot - 0.1;
    const span = (a: number, b: number): [number, number] => (fl.ws > 0 ? [a, b] : [-b, -a]);
    const [lw0, lw1] = span(inL, out), [fw0, fw1] = span(inF, out);
    pads.push({ f: fl.f, u0: -landing, u1: 0.05, w0: lw0, w1: lw1, h0: H, h1: H, solid: true });
    pads.push({ f: fl.f, u0: 0, u1: run, w0: fw0, w1: fw1, h0: H, h1: 0, solid: true });
  }
  return pads;
}

/** Looks pads up by place: the highest one at a point that someone at height `ref` would stand on. */
export class RampartIndex {
  private readonly cells = new Map<number, number[]>();
  constructor(readonly pads: Pad[], private readonly cell = 16) {
    pads.forEach((p, i) => {
      const cs = [at(p.f, p.u0, p.w0), at(p.f, p.u1, p.w0), at(p.f, p.u1, p.w1), at(p.f, p.u0, p.w1)];
      const xs = cs.map((c) => c[0]), ys = cs.map((c) => c[1]);
      for (let cx = Math.floor(Math.min(...xs) / cell); cx <= Math.floor(Math.max(...xs) / cell); cx++)
        for (let cy = Math.floor(Math.min(...ys) / cell); cy <= Math.floor(Math.max(...ys) / cell); cy++) {
          const k = cx * 100003 + cy;
          let c = this.cells.get(k);
          if (!c) this.cells.set(k, (c = []));
          c.push(i);
        }
    });
  }

  /** Every pad covering the point, with its height there. */
  forEachAt(x: number, y: number, fn: (h: number, p: Pad) => void, pad = 0): void {
    const c = this.cells.get(Math.floor(x / this.cell) * 100003 + Math.floor(y / this.cell));
    if (!c) return;
    for (const i of c) {
      const h = padHeight(this.pads[i], x, y, pad);
      if (h !== null) fn(h, this.pads[i]);
    }
  }

  /** The highest surface at a point no more than `step` above `ref`, or -Infinity. */
  heightAt(x: number, y: number, ref: number, step: number): number {
    let best = -Infinity;
    this.forEachAt(x, y, (h) => { if (h <= ref + step && h > best) best = h; });
    return best;
  }

  /** True if some pad no more than `tol` below h covers the point (a step down, level, or up onto something higher). */
  coversNear(x: number, y: number, h: number, tol: number): boolean {
    let hit = false;
    this.forEachAt(x, y, (ph) => { if (ph > h - tol) hit = true; });
    return hit;
  }
}

/**
 * The edges of the walkable surfaces where there is a drop (no other surface about as high, or higher, just past them):
 * `raised` walls there for someone up on them, [x0, y0, x1, y1, bottom, top] each; and for the stairs, which are
 * solid from the ground, their sides as `ground` walls, [x0, y0, x1, y1, top].
 */
export function rampartEdges(index: RampartIndex): { raised: number[][]; ground: number[][] } {
  const raised: number[][] = [], ground: number[][] = [];
  const STEPLEN = 0.5, OUT = 0.3, TOL = 0.7;
  for (const p of index.pads) {
    const edges: [number, number, number, number][] = [[p.u0, p.w0, p.u1, p.w0], [p.u1, p.w0, p.u1, p.w1], [p.u1, p.w1, p.u0, p.w1], [p.u0, p.w1, p.u0, p.w0]];
    for (const [ua, wa, ub, wb] of edges) {
      const L = Math.hypot(ub - ua, wb - wa), n = Math.max(1, Math.round(L / STEPLEN));
      // Outward normal of this edge in (u, w).
      const nu = (wb - wa) / L, nw = -(ub - ua) / L;
      let runStart = -1;
      const flush = (k: number) => {
        if (runStart < 0) return;
        const a = runStart / n, b = k / n;
        const [xa, ya] = at(p.f, ua + (ub - ua) * a, wa + (wb - wa) * a), [xb, yb] = at(p.f, ua + (ub - ua) * b, wa + (wb - wa) * b);
        const ha = p.h0 + (p.h1 - p.h0) * ((ua + (ub - ua) * a - p.u0) / (p.u1 - p.u0 || 1));
        const hb = p.h0 + (p.h1 - p.h0) * ((ua + (ub - ua) * b - p.u0) / (p.u1 - p.u0 || 1));
        const lo = Math.min(ha, hb), hi = Math.max(ha, hb);
        raised.push([xa, ya, xb, yb, lo - 0.6, hi + 1.1]);
        if (p.solid) ground.push([xa, ya, xb, yb, hi - 0.45]);
        runStart = -1;
      };
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, u = ua + (ub - ua) * t, w = wa + (wb - wa) * t;
        const h = p.h0 + (p.h1 - p.h0) * ((u - p.u0) / (p.u1 - p.u0 || 1));
        const [x, y] = at(p.f, u + nu * OUT, w + nw * OUT);
        // (At the foot of the stairs the ground carries on: no drop there.)
        const drop = h > 0.5 && !index.coversNear(x, y, h, TOL);
        if (drop && runStart < 0) runStart = k;
        if (!drop) flush(k);
      }
      flush(n);
    }
  }
  return { raised, ground };
}
