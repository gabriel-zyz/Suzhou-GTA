import * as THREE from 'three';
import { RoofKind, type WorldData } from './types';
import { BLOOMS, MeshBuilder, addBloom, v3, type Surface } from './meshBuilder';
import { FACADE_LAYOUT, Facade, HEDGE_GAIN } from './facadeAtlas';
import { REAL_GREENS, REAL_HEDGE, hedgeRun } from './realGreens';
import { addPitchedRoof, addSkirt } from './buildings';
import { sampleAt } from './terrain';
import { CITY_WALL, PARAPET_T, RampartIndex, STAIR, STEP_UP, TOWER, TOWER_PLINTH_PAD, at, flightsOf, rampartEdges, rampartPads, stations, towersOf, wallRuns, type Flight, type Frame, type GateBase } from './ramparts';

// The two gates at the east end of 干将路, as street view shows them.
//
// 相门: north of the road the city wall stands again along the moat, grey
// brick and crenellated, and on it the gate tower (城楼), two storeys of dark
// timber lattice under double eaves of grey tiles, over an arched gateway
// through the wall's broad base (墩台).
//
// 苏州大学's north gate, across 干将河 from the road: a long low wall of black
// granite with the university's name in gold, the drive with its retractable
// gate and barrier, a white gatehouse under a grey hipped roof, and beyond the
// forecourt the white main building, two towers with double-eaved roofs either
// side of a two-storey gateway passage through it, its wings under grey hips.

/** A local frame on the map (ramparts.ts): origin, unit vector along (u), and its left normal (w); heights are v. */
export type { Frame };
export const P = (f: Frame, u: number, w: number, v: number) => v3(f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w, v);
export const dir = (f: Frame, du: number, dw: number, dv = 0) => v3(f.ux * du - f.uy * dw, f.uy * du + f.ux * dw, dv).normalize();
export { at };
const UP = new THREE.Vector3(0, 1, 0);
/** How far under its walkway a wall's or a base's solid body stops for the colliders. */
const BODY_DROP = 0.45;
const DOWN = new THREE.Vector3(0, -1, 0);

/** The wall's big grey bricks (城砖): the canals' ashlar courses, tinted grey. */
const BRICK = new THREE.Color('#c2c2bd');
/** 阊门's granite courses: the canal embankments' ashlar (canals.ts). */
const ASHLAR = new THREE.Color('#ece8df');
const PAVING = new THREE.Color('#d8d6d0');
const TIMBER = new THREE.Color('#4a2a22');
const PLASTER = new THREE.Color('#ffffff');
const ROOF = new THREE.Color('#f0f0f0');
const BLACK_GRANITE = new THREE.Color('#1c1c1f');
const GREY_GRANITE = new THREE.Color('#9a978f');
const IRON = new THREE.Color('#25272a');
/** The city's planting colours: the parks' grass (ground.ts), the belts' clipped hedges (greenBelts.ts). */
const LAWN = new THREE.Color('#7c9763');
const HEDGE = new THREE.Color('#47702c');
/** The flowerbed under the name wall: marigolds among the city's BLOOMS. */
const FLOWERS = [new THREE.Color('#d9b23a'), ...BLOOMS];

const bayOf = (kind: number) => FACADE_LAYOUT[kind]?.bay ?? 3.6;
export const surf = (kind: number, u0: number, u1: number, v0: number, v1: number, seed: number): Surface => {
  const bay = bayOf(kind);
  // (Stone courses are laid from below the ground, so their v starts a metre down.)
  const lift = kind === Facade.Stone ? 1 : 0;
  return { kind, seed, uv: [[u0 / bay, v0 + lift], [u1 / bay, v0 + lift], [u1 / bay, v1 + lift], [u0 / bay, v1 + lift]] };
};

/** An upright box in frame f: u0..u1 along, w0..w1 across, v0..v1 high; sides with facade `kind` (or plain), a top. */
export function box(b: MeshBuilder, f: Frame, u0: number, u1: number, w0: number, w1: number, v0: number, v1: number, color: THREE.Color, kind = 0, seed = 0, top = true): void {
  const s = (a0: number, a1: number) => (kind ? surf(kind, a0, a1, v0, v1, seed) : undefined);
  b.quad(P(f, u0, w0, v0), P(f, u1, w0, v0), P(f, u1, w0, v1), P(f, u0, w0, v1), color, dir(f, 0, -1), s(u0, u1));
  b.quad(P(f, u1, w1, v0), P(f, u0, w1, v0), P(f, u0, w1, v1), P(f, u1, w1, v1), color, dir(f, 0, 1), s(-u1, -u0));
  b.quad(P(f, u1, w0, v0), P(f, u1, w1, v0), P(f, u1, w1, v1), P(f, u1, w0, v1), color, dir(f, 1, 0), s(w0, w1));
  b.quad(P(f, u0, w1, v0), P(f, u0, w0, v0), P(f, u0, w0, v1), P(f, u0, w1, v1), color, dir(f, -1, 0), s(-w1, -w0));
  if (top) b.quad(P(f, u0, w0, v1), P(f, u1, w0, v1), P(f, u1, w1, v1), P(f, u0, w1, v1), color, UP);
}

/** Crenellated parapet (垛墙) along u0..u1 at w0..w1 (the outer edge of the wall top): a solid lower course and merlons. */
function crenels(b: MeshBuilder, f: Frame, u0: number, u1: number, w0: number, w1: number, v: number, seed: number): void {
  const { merlon, parapet } = CITY_WALL;
  box(b, f, u0, u1, w0, w1, v, v + parapet, BRICK, Facade.Stone, seed);
  const step = 2.1, wide = 1.35;
  const n = Math.max(1, Math.floor((u1 - u0) / step));
  const pad = (u1 - u0 - n * step) / 2;
  for (let k = 0; k < n; k++) {
    const a = u0 + pad + k * step + (step - wide) / 2;
    box(b, f, a, a + wide, w0, w1, v + parapet, v + parapet + merlon, BRICK, Facade.Stone, seed);
  }
}

/** The city walls and the gate towers on them, written into the building chunks. */
export function addCityWalls(world: WorldData, chunkAt: (x: number, y: number) => MeshBuilder): void {
  const { height: H, foot, top, inner, parapet } = CITY_WALL;
  const t0 = [0, 0, 0, 0], t1 = [0, 0, 0, 0];
  const flights = flightsOf(world), towers = towersOf(world);
  const index = new RampartIndex(rampartPads(world));
  // (Down below the water, where a wall crosses a canal.)
  const BOT = -1.7;
  wallRuns(world).forEach(({ line, runs, free }, wi) => {
    const seed = 31 + wi;
    const gaps = flights.filter((fl) => fl.wall === wi);
    runs.forEach(([r0, r1], ri) => {
      const st = stations(line.length, [r0, r1, ...gaps.flatMap((g) => [g.s0, g.s1])]).filter((s) => s >= r0 - 0.01 && s <= r1 + 0.01);
      for (let i = 0; i + 1 < st.length; i++) {
        const sa = st[i], sb = st[i + 1];
        sampleAt(line, sa, t0);
        sampleAt(line, sb, t1);
        // A frame per piece: u along it from its start; the moat lies to the right (-w).
        const len = Math.hypot(t1[0] - t0[0], t1[1] - t0[1]);
        if (len < 0.05) continue;
        const f: Frame = { ox: t0[0], oy: t0[1], ux: (t1[0] - t0[0]) / len, uy: (t1[1] - t0[1]) / len };
        const b = chunkAt((t0[0] + t1[0]) / 2, (t0[1] + t1[1]) / 2);
        const u0 = 0, u1 = len + 0.02;
        // The battered faces, outside and in, and the walkway on top.
        for (const sg of [-1, 1]) {
          const [a0, a1] = sg < 0 ? [sa, sb] : [-sb, -sa];
          b.quad(P(f, u0, sg * foot, BOT), P(f, u1, sg * foot, BOT), P(f, u1, sg * top, H), P(f, u0, sg * top, H), BRICK, dir(f, 0, sg, 0.1), surf(Facade.Stone, a0, a1, BOT, H, seed));
        }
        b.quad(P(f, u0, -top, H), P(f, u1, -top, H), P(f, u1, top, H), P(f, u0, top, H), PAVING, UP, surf(Facade.Paving, sa, sb, 0, 2 * top, seed + 1));
        // The crenellated parapet outside, a low one inside; open where stairs come up.
        const mid = (sa + sb) / 2, gap = (side: number) => gaps.some((g) => g.side === side && mid > g.s0 && mid < g.s1);
        if (!gap(-1)) crenels(b, f, u0, u1, -top, -top + PARAPET_T.outer, H, seed + 2);
        if (!gap(1)) box(b, f, u0, u1, top - PARAPET_T.inner, top, H, H + inner, BRICK, Facade.Stone, seed + 3);
        for (const [s, k, du] of [[sa, 0, -1], [sb, u1, 1]] as const) {
          // Closed ends where the line stops; a parapet across where nothing carries on from it.
          if (Math.abs(s - line.length) < 0.01 || Math.abs(s) < 0.01) b.quad(P(f, k, -foot, BOT), P(f, k, foot, BOT), P(f, k, top, H), P(f, k, -top, H), BRICK, dir(f, du, 0), surf(Facade.Stone, -foot, foot, BOT, H, seed));
          if ((Math.abs(s - r0) < 0.01 && free[ri][0]) || (Math.abs(s - r1) < 0.01 && free[ri][1])) {
            const [a, c] = du < 0 ? [k, k + PARAPET_T.outer] : [k - PARAPET_T.outer, k];
            box(b, f, a, c, -top + PARAPET_T.outer, top - PARAPET_T.inner, H, H + parapet, BRICK, Facade.Stone, seed + 3);
          }
        }
      }
      // Steps up onto a gate's base standing higher than the walkway.
      for (const [k, s] of [[0, r0], [1, r1]] as const) {
        if (free[ri][k]) continue;
        sampleAt(line, s, t0);
        const out = k ? 1 : -1;
        const tw = towers.find((t) => {
          const dx = t0[0] + t0[2] * out - t.f.ox, dy = t0[1] + t0[3] * out - t.f.oy;
          return Math.abs(dx * t.f.ux + dy * t.f.uy) <= t.base.half + 0.3 && Math.abs(-dx * t.f.uy + dy * t.f.ux) <= t.base.W + 0.3;
        });
        if (!tw || tw.base.H - H < 0.25) continue;
        const f: Frame = { ox: t0[0], oy: t0[1], ux: -t0[2] * out, uy: -t0[3] * out };
        const n = Math.max(2, Math.round((tw.base.H - H) / 0.2)), b = chunkAt(t0[0], t0[1]);
        for (let j = 1; j <= n; j++) {
          const v = H + ((tw.base.H - H) * j) / n, u = (STEP_UP * (n - j + 1)) / n;
          box(b, f, -0.3, u, -top + PARAPET_T.outer, top - PARAPET_T.inner, H, v, PAVING, 0, seed + 5);
        }
      }
    });
  });
  // The towers' bases: closed off at an end where no wall or other base carries on from it.
  towers.forEach((t, ti) => {
    const closed = [-1, 1].map((sg) => {
      const [x, y] = at(t.f, sg * (t.base.half + 0.5), 0);
      return !index.coversNear(x, y, t.base.H, 0.9);
    }) as [boolean, boolean];
    addTower(chunkAt(t.f.ox, t.f.oy), t.f, t.base, 61 + ti, closed);
  });
  flights.forEach((fl, i) => addFlight(chunkAt(fl.f.ox, fl.f.oy), fl, 81 + i));
}

/** Stairs up a wall (马道): a landing, the flight down along the wall's foot in steps of grey stone, a stepped parapet outside. */
function addFlight(b: MeshBuilder, fl: Flight, seed: number): void {
  const { landing, run, width, rail, railHeight } = STAIR;
  const { height: H, foot, top } = CITY_WALL;
  const f = fl.f;
  const span = (a: number, c: number): [number, number] => (fl.ws > 0 ? [a, c] : [-c, -a]);
  const [w0, w1] = span(top, foot + width), [r0, r1] = span(foot + width - rail, foot + width);
  const n = Math.max(2, Math.round(H / STAIR.rise)), d = run / n;
  const step = (ua: number, ub: number, v: number) => {
    box(b, f, ua, ub, w0, w1, -0.1, v, BRICK, Facade.Stone, seed, false);
    b.quad(P(f, ua, w0, v), P(f, ub, w0, v), P(f, ub, w1, v), P(f, ua, w1, v), PAVING, UP, surf(Facade.Paving, ua, ub, 0, w1 - w0, seed + 1));
    box(b, f, ua, ub, r0, r1, v, v + railHeight, BRICK, Facade.Stone, seed + 2);
  };
  step(-landing, 0, H);
  for (let k = 0; k < n; k++) step(k * d, (k + 1) * d, (H * (n - k)) / n);
}

/** The arch over a gateway: points along the semicircle from one jamb to the other, [u, v]. */
function archOf([u, half, spring]: [number, number, number]): [number, number][] {
  const arc: [number, number][] = [];
  for (let k = 0; k <= 10; k++) {
    const a = Math.PI - (k / 10) * Math.PI;
    arc.push([u + half * Math.cos(a), spring + half * Math.sin(a)]);
  }
  return arc;
}

/** The base with its gateways, the parapets on it, and the two-storey tower on top. */
function addTower(b: MeshBuilder, f: Frame, base: GateBase, seed: number, closed: [boolean, boolean] = [false, false]): void {
  const { foot, inner } = CITY_WALL;
  const { half, W, H, doors, plinth: courses } = base;
  const bot = base.bottom ?? -0.1;
  const arcs = doors.map(archOf);
  // The solid stretches of each face between the gateways.
  const solid: [number, number][] = [];
  let from = -half;
  for (const [u, dh] of doors) { solid.push([from, u - dh]); from = u + dh; }
  solid.push([from, half]);
  for (const sg of [-1, 1]) {
    const w = sg * W, n = dir(f, 0, sg);
    const s = (a0: number, a1: number, v0: number, v1: number) => surf(Facade.Stone, sg * a0, sg * a1, v0, v1, seed);
    // The face either side of the gateways, and over each round its arch.
    for (const [u0, u1] of solid) b.quad(P(f, u0, w, bot), P(f, u1, w, bot), P(f, u1, w, H), P(f, u0, w, H), BRICK, n, s(u0, u1, bot, H));
    for (const [i, arc] of arcs.entries()) {
      for (let k = 0; k + 1 < arc.length; k++) {
        const [ua, va] = arc[k], [ub, vb] = arc[k + 1];
        b.quad(P(f, ua, w, va), P(f, ub, w, vb), P(f, ub, w, H), P(f, ua, w, H), BRICK, n, s(ua, ub, Math.min(va, vb), H));
      }
      // A band of stone round the arch.
      const [cu, r, spring] = doors[i], ra = 1 + 0.35 / r;
      for (let k = 0; k + 1 < arc.length; k++) {
        const [ua, va] = arc[k], [ub, vb] = arc[k + 1];
        b.quad(P(f, ua, w + sg * 0.03, va), P(f, ub, w + sg * 0.03, vb), P(f, cu + (ub - cu) * ra, w + sg * 0.03, spring + (vb - spring) * ra), P(f, cu + (ua - cu) * ra, w + sg * 0.03, spring + (va - spring) * ra), GREY_GRANITE, n);
      }
    }
    // The granite courses at the foot, a little proud of the brick.
    if (courses > 0) {
      const wc = w + sg * 0.04;
      for (const [u0, u1] of solid) b.quad(P(f, u0, wc, bot), P(f, u1, wc, bot), P(f, u1, wc, courses), P(f, u0, wc, courses), ASHLAR, n, surf(Facade.Stone, sg * u0, sg * u1, bot, courses, seed + 9));
      b.quad(P(f, sg * half, -W, bot), P(f, sg * half, W, bot), P(f, sg * half, W, courses), P(f, sg * half, -W, courses), ASHLAR, dir(f, sg, 0), surf(Facade.Stone, -W, W, bot, courses, seed + 9));
    }
    // Ends of the base, past the wall's own faces.
    b.quad(P(f, sg * half, -W, bot), P(f, sg * half, W, bot), P(f, sg * half, W, H), P(f, sg * half, -W, H), BRICK, dir(f, sg, 0), surf(Facade.Stone, -W, W, bot, H, seed));
  }
  // Each gateway's jambs and its vault.
  for (const [i, [u, dh, spring]] of doors.entries()) {
    for (const sg of [-1, 1]) b.quad(P(f, u + sg * dh, -W, bot), P(f, u + sg * dh, W, bot), P(f, u + sg * dh, W, spring), P(f, u + sg * dh, -W, spring), courses > 0 ? ASHLAR : BRICK, dir(f, -sg, 0), surf(Facade.Stone, -W, W, bot, spring, seed));
    const arc = arcs[i];
    for (let k = 0; k + 1 < arc.length; k++) {
      const [ua, va] = arc[k], [ub, vb] = arc[k + 1];
      b.quad(P(f, ua, -W, va), P(f, ub, -W, vb), P(f, ub, W, vb), P(f, ua, W, va), BRICK, v3(0, 0, -1).add(DOWN), surf(Facade.Stone, -W, W, va, vb, seed));
    }
  }
  // The paving on top, the parapets round it (crenellated outside), and the stone plinth of the tower.
  b.quad(P(f, -half, -W, H), P(f, half, -W, H), P(f, half, W, H), P(f, -half, W, H), PAVING, UP, surf(Facade.Paving, -half, half, 0, 2 * W, seed + 1));
  crenels(b, f, -half, half, -W, -W + 0.6, H, seed + 2);
  box(b, f, -half, half, W - 0.45, W, H, H + inner, BRICK, Facade.Stone, seed + 3);
  for (const sg of [-1, 1]) {
    const [u0, u1] = sg < 0 ? [-half, -half + 0.6] : [half - 0.6, half];
    // Outside the wall's width the base's own parapet; across it too where no wall carries on.
    if (closed[sg < 0 ? 0 : 1]) box(b, f, u0, u1, -W + 0.6, W - 0.45, H, H + CITY_WALL.parapet, BRICK, Facade.Stone, seed + 3);
    else {
      box(b, f, u0, u1, -W + 0.6, -foot + 0.6, H, H + CITY_WALL.parapet, BRICK, Facade.Stone, seed + 3);
      box(b, f, u0, u1, foot - 0.45, W - 0.45, H, H + inner, BRICK, Facade.Stone, seed + 3);
    }
  }
  if (base.tower === false) return;
  const { hl, hw, low, upHl, upHw, up, plinth } = TOWER;
  const v0 = H, v1 = H + plinth, v2 = v1 + low, v3_ = v2 + up;
  box(b, f, -hl - TOWER_PLINTH_PAD, hl + TOWER_PLINTH_PAD, -hw - TOWER_PLINTH_PAD, hw + TOWER_PLINTH_PAD, v0, v1, GREY_GRANITE);
  // Lower storey: lattice walls behind a colonnade.
  box(b, f, -hl + 0.6, hl - 0.6, -hw + 0.6, hw - 0.6, v1, v2, PLASTER, Facade.GardenFront, seed + 4, false);
  for (let u = -hl; u <= hl + 0.01; u += (2 * hl) / 5) for (const w of [-hw, hw]) box(b, f, u - 0.18, u + 0.18, w - 0.18, w + 0.18, v1, v2, TIMBER);
  for (let w = -hw + (2 * hw) / 3; w < hw - 0.1; w += (2 * hw) / 3) for (const u of [-hl, hl]) box(b, f, u - 0.18, u + 0.18, w - 0.18, w + 0.18, v1, v2, TIMBER);
  // Its eaves: a skirt of tiles out past the columns, a beam under them.
  const eo = 1.9, drop = 1.0, ys = v2 + 0.15;
  box(b, f, -hl - 0.25, hl + 0.25, -hw - 0.25, hw + 0.25, v2 - 0.45, v2 + 0.1, TIMBER);
  const roofSurf = (a: number, l: number): Surface => ({ kind: Facade.Roof, seed: seed + 5, uv: [[0, 0], [a / bayOf(Facade.Roof), 0], [a / bayOf(Facade.Roof), l], [0, l]] });
  const slant = Math.hypot(eo, drop);
  for (const sg of [-1, 1]) {
    b.quad(P(f, -hl - eo, sg * (hw + eo), ys - drop), P(f, hl + eo, sg * (hw + eo), ys - drop), P(f, upHl, sg * upHw, ys + 0.8), P(f, -upHl, sg * upHw, ys + 0.8), ROOF, dir(f, 0, sg, 1.2), roofSurf(2 * (hl + eo), slant));
    b.quad(P(f, sg * (hl + eo), -hw - eo, ys - drop), P(f, sg * (hl + eo), hw + eo, ys - drop), P(f, sg * upHl, upHw, ys + 0.8), P(f, sg * upHl, -upHw, ys + 0.8), ROOF, dir(f, sg, 0, 1.2), roofSurf(2 * (hw + eo), slant));
    // The eaves' corners turned up.
    for (const sv of [-1, 1]) {
      const cu = sg * (hl + eo), cw = sv * (hw + eo);
      b.tri(P(f, cu, cw, ys - drop), P(f, cu + sg * 0.6, cw + sv * 0.6, ys - drop + 0.75), P(f, cu - sg * 0.9, cw, ys - drop + 0.05), TIMBER, UP);
    }
  }
  // Upper storey, and its hip-and-gable roof.
  box(b, f, -upHl, upHl, -upHw, upHw, ys + 0.6, v3_ + 0.6, PLASTER, Facade.GardenFront, seed + 6, false);
  for (let u = -upHl; u <= upHl + 0.01; u += (2 * upHl) / 4) for (const w of [-upHw, upHw]) box(b, f, u - 0.16, u + 0.16, w - 0.16, w + 0.16, ys + 0.6, v3_ + 0.6, TIMBER);
  const [cx, cy] = at(f, 0, 0);
  addPitchedRoof(b, [cx, cy, Math.atan2(f.uy, f.ux), upHl, upHw, RoofKind.HipGable], v3_ + 0.6, PLASTER, Facade.TradSide, ROOF, seed + 7);
}

interface CampusGate { f: Frame; drive: number; court: number; hl: number; hw: number; name: string }

/** Campus gates, 8 numbers each (see WorldData.campusGates). */
function campusGatesOf(world: WorldData): CampusGate[] {
  const g = world.campusGates ?? [];
  const out: CampusGate[] = [];
  for (let i = 0; i + 7 < g.length; i += 8) {
    out.push({ f: { ox: g[i], oy: g[i + 1], ux: Math.cos(g[i + 2]), uy: Math.sin(g[i + 2]) }, drive: g[i + 3], court: g[i + 4], hl: g[i + 5], hw: g[i + 6], name: world.names[g[i + 7]] ?? '' });
  }
  return out;
}

/** The main building's parts: [u0, u1, w0, w1, height] (the passage is under the middle one, up to PASSAGE). */
function mainBuilding(g: CampusGate): { wings: number[][]; towers: number[][]; middle: number[] } {
  const back = -g.court - 2 * g.hw, front = -g.court;
  return {
    wings: [[12, g.hl, back, front, 17.5], [-g.hl, -12, back, front, 17.5]],
    towers: [[5, 12, back - 1, front + 2, 21.5], [-12, -5, back - 1, front + 2, 21.5]],
    middle: [-5, 5, back + 1, front - 1, 17.5],
  };
}
const PASSAGE = 7.6;
/** The name wall, gatehouse and fences along the gate line: [u0, u1, w0, w1, height]. */
function gateParts(g: CampusGate): { nameWall: number[]; house: number[]; fences: number[][] } {
  const d = g.drive / 2;
  return {
    nameWall: [d + 1.2, d + 15, -0.7, 0, 2.3],
    house: [-(d + 7.5), -(d + 1), -5, -0.8, 3.3],
    fences: [[-(d + 15), -(d + 7.5), -0.15, 0.15, 1.6], [d + 15, d + 21, -0.15, 0.15, 1.6]],
  };
}

/** Campus gates and their main buildings, written into the building chunks. */
/** A box hedge on a rectangle of a gate's frame: a plain green box; under ?real=1 round-shouldered and in leaves, as the town's hedges (world/realGreens.ts). */
function boxHedge(b: MeshBuilder, f: Frame, u0: number, u1: number, w0: number, w1: number, v0: number, v1: number): void {
  if (!REAL_GREENS) { box(b, f, u0, u1, w0, w1, v0, v1, HEDGE); return; }
  const M = (u: number, w: number) => [f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w];
  const long = Math.abs(u1 - u0) >= Math.abs(w1 - w0);
  const [a0, a1, c0, c1] = long ? [M(u0, w0), M(u1, w0), M(u0, w1), M(u1, w1)] : [M(u0, w0), M(u0, w1), M(u1, w0), M(u1, w1)];
  const tone = new THREE.Color();
  hedgeRun(a0, a1, c0, c1, v0, v1, {}, (pts, facing, top, foot, uv) => b.quad(v3(pts[0][0], pts[0][1], pts[0][2]), v3(pts[1][0], pts[1][1], pts[1][2]), v3(pts[2][0], pts[2][1], pts[2][2]), v3(pts[3][0], pts[3][1], pts[3][2]),
    tone.copy(REAL_HEDGE.hedge).lerp(REAL_HEDGE.hedgeTop, top).multiplyScalar(HEDGE_GAIN * (foot ? 0.5 : 1)), v3(facing[0], facing[1], facing[2]).normalize(), { kind: Facade.Hedge, seed: 5, uv }));
}

export function addCampusGates(world: WorldData, chunkAt: (x: number, y: number) => MeshBuilder): void {
  campusGatesOf(world).forEach((g, gi) => {
    const f = g.f, b = chunkAt(f.ox, f.oy), seed = 91 + gi, d = g.drive / 2;
    const { nameWall: nw, house, fences } = gateParts(g);
    // Forecourt paving, and lawns edged with box hedges either side of the drive.
    b.quad(P(f, -g.hl, 0, 0.03), P(f, g.hl, 0, 0.03), P(f, g.hl, -g.court, 0.03), P(f, -g.hl, -g.court, 0.03), PAVING, UP, surf(Facade.Sidewalk, -g.hl, g.hl, 0, g.court, seed));
    for (const sg of [-1, 1]) {
      const [u0, u1] = sg < 0 ? [-g.hl + 2, -8] : [8, g.hl - 2];
      box(b, f, u0, u1, -g.court + 5, -7, 0, 0.12, LAWN);
      for (const [a0, a1, c0, c1] of [[u0, u1, -7.6, -7], [u0, u1, -g.court + 5, -g.court + 5.6], [sg < 0 ? u1 - 0.6 : u0, sg < 0 ? u1 : u0 + 0.6, -g.court + 5, -7]]) boxHedge(b, f, a0, a1, c0, c1, 0, 0.55);
    }
    // The name wall: black granite on a grey plinth, a flowerbed along its foot.
    const [a0, a1, w0, w1, wh] = nw;
    box(b, f, a0 - 0.1, a1 + 0.1, w0 - 0.1, w1 + 0.1, 0, 0.3, GREY_GRANITE);
    box(b, f, a0, a1, w0, w1, 0.3, wh, BLACK_GRANITE);
    box(b, f, a0 - 0.05, a1 + 0.05, w0 - 0.05, w1 + 0.05, wh, wh + 0.1, new THREE.Color('#2a2a2d'));
    box(b, f, a0, a1, w1 + 0.1, w1 + 1.4, 0, 0.3, GREY_GRANITE);
    boxHedge(b, f, a0 + 0.1, a1 - 0.1, w1 + 0.2, w1 + 1.3, 0.3, 0.55);
    for (let u = a0 + 0.4, k = 0; u < a1 - 0.3; u += 0.45, k++) addBloom(b, (a, l, y) => P(f, a, l, y), u, w1 + 0.5 + (k % 2) * 0.4, 0.5, 0.15, FLOWERS[k % FLOWERS.length]);
    // The gatehouse: white, big windows, a grey hipped roof.
    const [h0, h1, hw0, hw1, hh] = house;
    box(b, f, h0, h1, hw0, hw1, 0, hh, PLASTER, Facade.ResidentialNew, seed + 1, false);
    const [hx, hy] = at(f, (h0 + h1) / 2, (hw0 + hw1) / 2);
    addPitchedRoof(b, [hx, hy, Math.atan2(f.uy, f.ux), (h1 - h0) / 2, (hw1 - hw0) / 2, RoofKind.Hip], hh, PLASTER, Facade.TradSide, ROOF, seed + 2);
    // The retractable gate drawn half across the drive from the name wall, a barrier arm over the other half.
    const g0 = -0.4, g1 = d;
    for (const v of [0.15, 1.55]) box(b, f, g0, g1, -0.06, 0.06, v, v + 0.06, new THREE.Color('#b8bcc0'));
    for (let u = g0; u < g1; u += 0.32) {
      box(b, f, u - 0.02, u + 0.02, -0.05, 0.05, 0.15, 1.6, new THREE.Color('#9ea3a8'));
      b.quad(P(f, u, 0, 0.18), P(f, u + 0.32, 0, 1.55), P(f, u + 0.32, 0.02, 1.55), P(f, u, 0.02, 0.18), new THREE.Color('#9ea3a8'), dir(f, 0, 1));
      b.quad(P(f, u, 0, 1.55), P(f, u + 0.32, 0, 0.18), P(f, u + 0.32, -0.02, 0.18), P(f, u, -0.02, 1.55), new THREE.Color('#9ea3a8'), dir(f, 0, -1));
    }
    box(b, f, g1 - 0.6, g1 + 0.6, -0.4, 0.4, 0, 1.75, new THREE.Color('#5d6166'));
    box(b, f, -d, -d + 0.4, -0.3, 0.3, 0, 1.1, new THREE.Color('#d8a72a'));
    for (let u = -d + 0.4, k = 0; u < g0; u += 0.5, k++) box(b, f, u, Math.min(u + 0.5, g0), -0.05, 0.05, 0.95, 1.05, k % 2 ? new THREE.Color('#c23b30') : new THREE.Color('#f2f2ee'));
    // Black iron fences out from the gatehouse and the name wall.
    for (const [u0, u1] of fences) {
      for (const v of [0.2, 1.5]) box(b, f, u0, u1, -0.04, 0.04, v, v + 0.05, IRON);
      for (let u = u0; u <= u1; u += 0.18) box(b, f, u - 0.015, u + 0.015, -0.015, 0.015, 0, 1.6, IRON, 0, 0, false);
    }
    // The main building: white towers and wings under grey roofs, the passage through the middle.
    const { wings, towers, middle } = mainBuilding(g);
    const ang = Math.atan2(f.uy, f.ux);
    const roofOver = (p: number[], kind: RoofKind, top: number) => {
      const [cx, cy] = at(f, (p[0] + p[1]) / 2, (p[2] + p[3]) / 2);
      addPitchedRoof(b, [cx, cy, ang, (p[1] - p[0]) / 2, (p[3] - p[2]) / 2, kind], top, PLASTER, Facade.ResidentialNew, ROOF, seed + 3);
    };
    for (const p of wings) { box(b, f, p[0], p[1], p[2], p[3], 0, p[4], PLASTER, Facade.ResidentialNew, seed + 4, false); roofOver(p, RoofKind.Hip, p[4]); }
    // The towers' tops: a hipped roof over a band of eaves a storey below, like a pavilion's double roof.
    for (const p of towers) {
      box(b, f, p[0], p[1], p[2], p[3], 0, p[4], PLASTER, Facade.ResidentialNew, seed + 5, false);
      roofOver(p, RoofKind.Hip, p[4]);
      box(b, f, p[0] - 0.9, p[1] + 0.9, p[2] - 0.9, p[3] + 0.9, p[4] - 3.4, p[4] - 3.1, new THREE.Color('#8d9196'));
    }
    const [m0, m1, mw0, mw1, mh] = middle;
    box(b, f, m0, m1, mw0, mw1, PASSAGE, mh, PLASTER, Facade.ResidentialNew, seed + 6, false);
    b.quad(P(f, m0, mw0, PASSAGE), P(f, m1, mw0, PASSAGE), P(f, m1, mw1, PASSAGE), P(f, m0, mw1, PASSAGE), new THREE.Color('#d9d6cf'), DOWN);
    roofOver(middle, RoofKind.Hip, mh);
    // The passage's floor, paved on through.
    b.quad(P(f, m0, mw1, 0.03), P(f, m1, mw1, 0.03), P(f, m1, mw0, 0.03), P(f, m0, mw0, 0.03), PAVING, UP, surf(Facade.Sidewalk, m0, m1, 0, mw1 - mw0, seed));
  });
}

/**
 * Solid walls for the colliders: [x0, y0, x1, y1, height] each; and the gates' drives,
 * which stop vehicles but let people through ([x0, y0, x1, y1] each).
 */
// 玄妙观's gate hall (山门) on 观前街 (百度全景 2016): yellow walls on a stone base round a passage
// through the middle, two lattice windows either side of it and the plaque over it; a skirt of
// eaves hung with red lanterns; above it a storey of dark timber lattice set in from the walls,
// and the hip-and-gable roof, its corners swept up high.

/** Base, wall top (the lower eaves), the passage's width and height, the upper storey's height and inset. */
const HALL = { plinth: 0.45, low: 5.4, door: 3.4, doorH: 3.8, up: 2.3, inset: 1.0 };
const YELLOW = new THREE.Color('#e3b54e');
const LACQUER = new THREE.Color('#7a2b1e');
const LANTERN = new THREE.Color('#d0302a');
const GOLD = new THREE.Color('#c9a24a');

/** Temple gate halls: frame at the centre (u along the front, w into the temple), half length and depth, name. */
function templeHallsOf(world: WorldData): { f: Frame; hl: number; hw: number; name: string }[] {
  const g = world.templeHalls ?? [];
  const out: { f: Frame; hl: number; hw: number; name: string }[] = [];
  for (let i = 0; i + 5 < g.length; i += 6) out.push({ f: { ox: g[i], oy: g[i + 1], ux: Math.cos(g[i + 2]), uy: Math.sin(g[i + 2]) }, hl: g[i + 3], hw: g[i + 4], name: world.names[g[i + 5]] ?? '' });
  return out;
}

export function addTempleHalls(world: WorldData, chunkAt: (x: number, y: number) => MeshBuilder): void {
  for (const { f, hl, hw } of templeHallsOf(world)) {
    const b = chunkAt(f.ox, f.oy), seed = 7;
    const { plinth, low, door, doorH, up, inset } = HALL, d = door / 2;
    box(b, f, -hl - 0.4, hl + 0.4, -hw - 0.5, hw + 0.5, -0.05, plinth, GREY_GRANITE, Facade.Stone, seed);
    for (const sg of [-1, 1]) box(b, f, -d - 0.9, d + 0.9, sg > 0 ? hw + 0.5 : -hw - 1.6, sg > 0 ? hw + 1.6 : -hw - 0.5, -0.05, plinth / 2, GREY_GRANITE);
    // Yellow walls either side of the passage and over it; the passage lacquered red inside, with a ceiling.
    box(b, f, -hl, -d, -hw, hw, plinth, low, YELLOW, Facade.TradSide, seed);
    box(b, f, d, hl, -hw, hw, plinth, low, YELLOW, Facade.TradSide, seed);
    box(b, f, -d, d, -hw, hw, plinth + doorH, low, YELLOW, Facade.TradSide, seed);
    for (const su of [-1, 1]) b.quad(P(f, su * (d - 0.02), -hw, plinth), P(f, su * (d - 0.02), hw, plinth), P(f, su * (d - 0.02), hw, plinth + doorH), P(f, su * (d - 0.02), -hw, plinth + doorH), LACQUER, dir(f, -su, 0));
    b.quad(P(f, -d, -hw, plinth + doorH - 0.01), P(f, d, -hw, plinth + doorH - 0.01), P(f, d, hw, plinth + doorH - 0.01), P(f, -d, hw, plinth + doorH - 0.01), TIMBER, DOWN);
    // The doors, swung open against the passage walls, and their frame at the front.
    for (const su of [-1, 1]) box(b, f, su * (d - 0.14), su * (d - 0.04), -hw + 0.2, -hw + 0.2 + d, plinth, plinth + doorH - 0.1, LACQUER);
    for (const sg of [-1, 1]) {
      const w = sg * (hw + 0.03);
      b.quad(P(f, -d - 0.25, w, plinth), P(f, -d, w, plinth), P(f, -d, w, plinth + doorH + 0.2), P(f, -d - 0.25, w, plinth + doorH + 0.2), LACQUER, dir(f, 0, sg));
      b.quad(P(f, d, w, plinth), P(f, d + 0.25, w, plinth), P(f, d + 0.25, w, plinth + doorH + 0.2), P(f, d, w, plinth + doorH + 0.2), LACQUER, dir(f, 0, sg));
      b.quad(P(f, -d - 0.25, w, plinth + doorH), P(f, d + 0.25, w, plinth + doorH), P(f, d + 0.25, w, plinth + doorH + 0.2), P(f, -d - 0.25, w, plinth + doorH + 0.2), LACQUER, dir(f, 0, sg));
      // A square lattice window either side, in a dark frame.
      for (const su of [-1, 1]) {
        const u0 = su * hl * 0.55 - 0.8, u1 = u0 + 1.6, w2 = sg * (hw + 0.04);
        b.quad(P(f, u0, w2, plinth + 1.5), P(f, u1, w2, plinth + 1.5), P(f, u1, w2, plinth + 3.1), P(f, u0, w2, plinth + 3.1), TIMBER, dir(f, 0, sg));
        const w3 = sg * (hw + 0.06);
        b.quad(P(f, u0 + 0.15, w3, plinth + 1.65), P(f, u1 - 0.15, w3, plinth + 1.65), P(f, u1 - 0.15, w3, plinth + 2.95), P(f, u0 + 0.15, w3, plinth + 2.95), PLASTER, dir(f, 0, sg),
          { kind: Facade.GardenFront, seed, uv: [[0.12, 0.6], [0.42, 0.6], [0.42, 1.9], [0.12, 1.9]] });
      }
    }
    // The lower eaves.
    const roofP = (u: number, w: number, v: number) => P(f, u, w, v);
    const roofBay = FACADE_LAYOUT[Facade.Roof].bay;
    addSkirt(b, roofP, hl, hw, low, 0.95, ROOF, dir(f, 1, 0), dir(f, 0, 1).add(UP), dir(f, 0, -1).add(UP), roofBay, 1.3, true);
    // Red lanterns under them along the front and back.
    for (const sg of [-1, 1]) for (let k = 0; k < 6; k++) {
      const u = -hl + 1.2 + (k * (2 * hl - 2.4)) / 5, w = sg * (hw + 0.9);
      box(b, f, u - 0.03, u + 0.03, w - 0.03, w + 0.03, low - 1.2, low - 0.75, IRON);
      box(b, f, u - 0.28, u + 0.28, w - 0.28, w + 0.28, low - 1.75, low - 1.2, LANTERN);
      box(b, f, u - 0.2, u + 0.2, w - 0.2, w + 0.2, low - 1.82, low - 1.75, GOLD);
    }
    // The upper storey of dark timber lattice, and the roof.
    const uh = hl - inset, uw = hw - inset, bay = FACADE_LAYOUT[Facade.GardenFront].bay;
    const lattice = (a: number, c: number): Surface => ({ kind: Facade.GardenFront, seed, uv: [[a / bay, 0.2], [c / bay, 0.2], [c / bay, up + 0.2], [a / bay, up + 0.2]] });
    for (const [u0, w0, u1, w1, n] of [[-uh, -uw, uh, -uw, dir(f, 0, -1)], [uh, uw, -uh, uw, dir(f, 0, 1)], [uh, -uw, uh, uw, dir(f, 1, 0)], [-uh, uw, -uh, -uw, dir(f, -1, 0)]] as const) {
      const len = Math.hypot(u1 - u0, w1 - w0);
      b.quad(P(f, u0, w0, low - 0.6), P(f, u1, w1, low - 0.6), P(f, u1, w1, low + up), P(f, u0, w0, low + up), PLASTER, n, lattice(-len / 2, len / 2));
    }
    addPitchedRoof(b, [f.ox, f.oy, Math.atan2(f.uy, f.ux), uh, uw, RoofKind.HipGable], low + up, LACQUER, Facade.TradSide, ROOF, seed, { temple: true });
  }
}

/**
 * A block people pass through under a roof: a city gate's base with its gateways (and its tower on top), a
 * temple's gate hall with its passage. Solid from `bottom` to `top` over the frame's rectangle (|u| <= half,
 * |w| <= W), but for the passages: [u, half width, springing height] each, under a round arch or a flat
 * ceiling. The camera keeps out of them (camera.ts `overhead`).
 */
export interface Vault { f: Frame; half: number; W: number; bottom: number; top: number; doors: [number, number, number][]; flat?: true }

export function passageVaults(world: WorldData): Vault[] {
  const out: Vault[] = [];
  const { plinth, low, up } = TOWER;
  for (const { f, base } of towersOf(world))
    out.push({ f, half: base.half, W: base.W, bottom: base.bottom ?? -0.1, top: base.H + (base.tower === false ? 1 : plinth + low + up + 2), doors: base.doors });
  for (const { f, hl, hw } of templeHallsOf(world)) out.push({ f, half: hl, W: hw, bottom: -0.05, top: HALL.low + HALL.up, doors: [[0, HALL.door / 2, HALL.plinth + HALL.doorH]], flat: true });
  return out;
}

/** Height of a vault's ceiling over a point inside its rectangle (its bottom where solid), or null outside it. */
export function vaultUnder(v: Vault, x: number, y: number): number | null {
  const dx = x - v.f.ox, dy = y - v.f.oy;
  const u = dx * v.f.ux + dy * v.f.uy, w = -dx * v.f.uy + dy * v.f.ux;
  if (Math.abs(u) > v.half || Math.abs(w) > v.W) return null;
  for (const [cu, r, spring] of v.doors) {
    const du = u - cu;
    if (Math.abs(du) < r) return v.flat ? spring : spring + Math.sqrt(r * r - du * du);
  }
  return v.bottom;
}

export function landmarkGateColliders(world: WorldData): { walls: number[][]; drives: number[][]; raised: number[][] } {
  const walls: number[][] = [], drives: number[][] = [];
  // (The masonry's tops a little under the walkways, so that people up there are clear of them: ISSUES B75.)
  const { foot } = CITY_WALL, H = CITY_WALL.height - BODY_DROP;
  const p = [0, 0, 0, 0];
  for (const { line, runs } of wallRuns(world)) {
    for (const [r0, r1] of runs) {
      let prev: number[] | null = null;
      for (let s = r0; s <= r1 + 0.01; s += Math.min(4, Math.max(0.5, r1 - r0))) {
        sampleAt(line, Math.min(s, r1), p);
        const cur = [p[0] - p[3] * foot, p[1] + p[2] * foot, p[0] + p[3] * foot, p[1] - p[2] * foot];
        if (prev) for (const k of [0, 2]) walls.push([prev[k], prev[k + 1], cur[k], cur[k + 1], H]);
        else walls.push([cur[0], cur[1], cur[2], cur[3], H]);
        prev = cur;
      }
      if (prev) walls.push([prev[0], prev[1], prev[2], prev[3], H]);
    }
  }
  for (const t of towersOf(world)) {
    const f = t.f, { half, W, doors } = t.base, top = Math.min(t.base.H, CITY_WALL.height) - BODY_DROP;
    // The base's faces either side of the gateways, its ends, and the gateways' sides: people (and
    // through 阊门's middle one, traffic) pass.
    let from = -half;
    for (const [u, dh] of [...doors, [half, 0] as const]) {
      for (const sg of [-1, 1]) walls.push([...at(f, from, sg * W), ...at(f, u - dh, sg * W), top]);
      from = u + dh;
    }
    for (const sg of [-1, 1]) walls.push([...at(f, sg * half, -W), ...at(f, sg * half, W), top]);
    for (const [u, dh] of doors) for (const sg of [-1, 1]) walls.push([...at(f, u + sg * dh, -W), ...at(f, u + sg * dh, W), top]);
  }
  // Temple gate halls: solid either side of the passage through the middle.
  for (const { f, hl, hw } of templeHallsOf(world)) {
    const d = HALL.door / 2;
    for (const [u0, u1] of [[-hl, -d], [d, hl]]) {
      const c = [at(f, u0, -hw), at(f, u1, -hw), at(f, u1, hw), at(f, u0, hw)];
      for (let k = 0; k < 4; k++) walls.push([...c[k], ...c[(k + 1) % 4], HALL.low]);
    }
  }
  // Up on the walls: their parapets and the drops at the ends and round the stairs, the towers on the bases;
  // the stairs' sides, solid from the ground (ramparts.ts).
  const edges = rampartEdges(new RampartIndex(rampartPads(world)));
  const raised = edges.raised;
  walls.push(...edges.ground);
  for (const t of towersOf(world)) {
    if (t.base.tower === false) continue;
    const c = [at(t.f, -TOWER.hl, -TOWER.hw), at(t.f, TOWER.hl, -TOWER.hw), at(t.f, TOWER.hl, TOWER.hw), at(t.f, -TOWER.hl, TOWER.hw)];
    const v = t.base.H + TOWER.plinth;
    for (let k = 0; k < 4; k++) raised.push([...c[k], ...c[(k + 1) % 4], v - 0.6, v + TOWER.low + TOWER.up]);
  }
  for (const g of campusGatesOf(world)) {
    const f = g.f, d = g.drive / 2;
    const rect = (u0: number, u1: number, w0: number, w1: number, h: number) => {
      const c = [at(f, u0, w0), at(f, u1, w0), at(f, u1, w1), at(f, u0, w1)];
      for (let k = 0; k < 4; k++) walls.push([...c[k], ...c[(k + 1) % 4], h]);
    };
    const { nameWall, house, fences } = gateParts(g);
    for (const q of [nameWall, house, ...fences]) rect(q[0], q[1], q[2], q[3], q[4]);
    const { wings, towers } = mainBuilding(g);
    for (const q of [...wings, ...towers]) rect(q[0], q[1], q[2], q[3], q[4]);
    drives.push([...at(f, -d, 0), ...at(f, d, 0)]);
  }
  return { walls, drives, raised };
}

const KAI = '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", "Songti SC", "SimSun", serif';
/** The names as the gates carry them: the university's in its traditional characters. */
const CARVED: Record<string, string> = { 苏州大学: '蘇州大學', 相门: '相門', 阊门: '閶門', 玄妙观: '玄妙觀', 金门: '金門', 平门: '平門', 胥门: '胥門', 盘门: '盤門' };

/** The gold name on 苏州大学's granite wall and the plaque under 相门's eaves. */
export function buildGateSigns(world: WorldData, anisotropy: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'landmarkGateSigns';
  const boards: { f: Frame; u: number; w: number; v: number; width: number; height: number; draw: (g: CanvasRenderingContext2D, W: number, H: number) => void; facing: number }[] = [];
  for (const g of campusGatesOf(world)) {
    const [a0, a1, , w1, wh] = gateParts(g).nameWall;
    const name = CARVED[g.name] ?? g.name;
    boards.push({
      f: g.f, u: (a0 + a1) / 2, w: w1 + 0.012, v: 0.45, width: a1 - a0 - 1.2, height: wh - 0.65, facing: 1,
      draw: (c, W, H) => {
        c.fillStyle = '#1c1c1f';
        c.fillRect(0, 0, W, H);
        c.fillStyle = '#d6b25a';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = `700 ${H * 0.62}px ${KAI}`;
        c.fillText([...name].join(' '), W / 2, H * 0.42);
        c.font = `600 ${H * 0.13}px "Times New Roman", serif`;
        c.fillText('SOOCHOW  UNIVERSITY', W / 2, H * 0.86);
      },
    });
  }
  for (const t of towersOf(world)) {
    if (t.base.tower === false || t.base.plaque === false) continue;
    const name = CARVED[t.name] ?? t.name;
    const v = t.base.H + TOWER.plinth + TOWER.low + 0.75;
    // Outside, facing the moat, and inside, facing the town.
    for (const sg of [-1, 1]) {
      boards.push({
        f: t.f, u: 0, w: sg * (TOWER.upHw + 0.03), v, width: 2.2, height: 1.0, facing: sg,
        draw: (c, W, Hh) => {
          c.fillStyle = '#2a2420';
          c.fillRect(0, 0, W, Hh);
          c.strokeStyle = '#b08a3e';
          c.lineWidth = Hh * 0.06;
          c.strokeRect(Hh * 0.05, Hh * 0.05, W - Hh * 0.1, Hh * 0.9);
          c.fillStyle = '#d6b25a';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.font = `700 ${Hh * 0.6}px ${KAI}`;
          c.fillText(name, W / 2, Hh / 2);
        },
      });
    }
  }
  // 阊门's stone plaque over the middle gateway, both faces: dark characters cut in grey stone.
  // (金门 and 胥门, with no tower, carry theirs the same way.)
  for (const t of towersOf(world)) {
    if ((t.base.plinth === 0 && t.base.tower !== false) || t.base.plaque === false) continue;
    const name = CARVED[t.name] ?? t.name;
    const mid = t.base.doors.reduce((a, d) => (d[1] > a[1] ? d : a));
    for (const sg of [-1, 1]) {
      boards.push({
        f: t.f, u: mid[0], w: sg * (t.base.W + 0.05), v: mid[2] + mid[1] + 0.6, width: 1.9, height: 0.8, facing: sg,
        draw: (c, W, Hh) => {
          c.fillStyle = '#a8a59d';
          c.fillRect(0, 0, W, Hh);
          c.strokeStyle = '#6d6a63';
          c.lineWidth = Hh * 0.05;
          c.strokeRect(Hh * 0.06, Hh * 0.06, W - Hh * 0.12, Hh * 0.88);
          c.fillStyle = '#2e2b27';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.font = `700 ${Hh * 0.6}px ${KAI}`;
          c.fillText(name, W / 2, Hh / 2);
        },
      });
    }
  }
  // 玄妙观's plaque over the passage, on the front facing 观前街.
  for (const t of templeHallsOf(world)) {
    const name = CARVED[t.name] ?? t.name;
    boards.push({
      f: t.f, u: 0, w: -(t.hw + 0.05), v: HALL.plinth + HALL.doorH + 0.25, width: 2.6, height: 0.85, facing: -1,
      draw: (c, W, Hh) => {
        c.fillStyle = '#2a2420';
        c.fillRect(0, 0, W, Hh);
        c.strokeStyle = '#b08a3e';
        c.lineWidth = Hh * 0.06;
        c.strokeRect(Hh * 0.05, Hh * 0.05, W - Hh * 0.1, Hh * 0.9);
        c.fillStyle = '#d6b25a';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = `700 ${Hh * 0.6}px ${KAI}`;
        c.fillText(name, W / 2, Hh / 2);
      },
    });
  }
  if (!boards.length) return group;
  for (const bd of boards) {
    const c = document.createElement('canvas');
    c.width = THREE.MathUtils.ceilPowerOfTwo(Math.round(256 * (bd.width / bd.height)));
    c.height = 256;
    bd.draw(c.getContext('2d')!, c.width, c.height);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = anisotropy;
    const geo = new THREE.PlaneGeometry(bd.width, bd.height);
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex }));
    const [x, y] = at(bd.f, bd.u, bd.w);
    mesh.position.set(x, bd.v + bd.height / 2, -y);
    // The plane faces +z; turn it to face along the frame's w (times `facing`).
    const nx = -bd.f.uy * bd.facing, ny = bd.f.ux * bd.facing;
    mesh.rotation.y = Math.atan2(nx, -ny);
    group.add(mesh);
  }
  return group;
}
