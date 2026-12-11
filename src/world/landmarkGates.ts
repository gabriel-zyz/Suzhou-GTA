import * as THREE from 'three';
import { RoofKind, TREE_STRIDE, type WorldData } from './types';
import { BLOOMS, MeshBuilder, addBloom, v3, type Surface } from './meshBuilder';
import { FACADE_LAYOUT, Facade, HEDGE_GAIN } from './facadeAtlas';
import { REAL_GREENS, REAL_HEDGE, hedgeRun } from './realGreens';
import { LANTERN_GLOW, PANMEN_UNDER, addPitchedRoof, addSkirt, layPanmen } from './buildings';
import { SURFACE_Y } from './surfaceLevels';
import { panmenModel } from './beisiModel';
import { deckHeight, sampleAt, type Deck } from './terrain';
import { CITY_WALL, PARAPET_T, RampartIndex, STAIR, STEP_UP, TOWER_PLINTH_PAD, at, baseJoins, flightsOf, towerOf, rampartEdges, rampartPads, stations, towersOf, wallRuns, type Flight, type Frame, type GateBase } from './ramparts';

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
/** The water gates' arch rings (盘门, pm_commons_11): the same pale granite as their faces, a shade warmer. */
const ARCH_RING = new THREE.Color('#ddd6c6');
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
  const runsAll = wallRuns(world);
  towers.forEach((t, ti) => {
    const closed = [-1, 1].map((sg) => {
      const [x, y] = at(t.f, sg * (t.base.half + 0.5), 0);
      return !index.coversNear(x, y, t.base.H, 0.9);
    }) as [boolean, boolean];
    // 盘门 (B204): the base drawn here under its own seed (lit by night only inside the gateway and by the two uplights),
    // the Blender tower and the base's dressing on it (buildings.ts layPanmen); ?panmen=old: the old generated tower.
    const pm = t.name === PANMEN_NAME ? panmenModel() : null;
    const joins = [baseJoins(t, towers, -1, runsAll), baseJoins(t, towers, 1, runsAll)] as const;
    if (pm) {
      addTower(chunkAt(t.f.ox, t.f.oy), t.f, { ...t.base, tower: false }, PANMEN_UNDER + 4, closed, joins, true);
      layPanmen(chunkAt(t.f.ox, t.f.oy), t.f.ox, t.f.oy, t.f.ux, t.f.uy, pm);
    } else addTower(chunkAt(t.f.ox, t.f.oy), t.f, t.base, 61 + ti, closed, joins, !!panmenModel() && t.name.startsWith(PANMEN_NAME));
  });
  if (panmenModel()) addPanmenDressing(world, chunkAt);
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
function archOf([u, half, spring]: [number, number, number], n = 10): [number, number][] {
  const arc: [number, number][] = [];
  for (let k = 0; k <= n; k++) {
    const a = Math.PI - (k / n) * Math.PI;
    arc.push([u + half * Math.cos(a), spring + half * Math.sin(a)]);
  }
  return arc;
}

/**
 * The base with its gateways, the parapets on it, and the two-storey tower on top. `pm`: a piece of 盘门 (B204 盲判第一轮后):
 * its arches round (a segment every 12 cm or so), the brick over each arch laid level (each corner its own v: one v
 * for the whole strip bent the courses into a V by the 「盤門」 stone), and a gate all of granite (the water gates) in
 * granite over its arches and in its vault too.
 */
function addTower(b: MeshBuilder, f: Frame, base: GateBase, seed: number, closed: [boolean, boolean] = [false, false], joins: readonly (readonly [number, number][])[] = [[], []], pm = false): void {
  const { foot, inner } = CITY_WALL;
  const { half, W, H, doors, plinth: courses } = base;
  const bot = base.bottom ?? -0.1;
  const arcs = doors.map((d) => archOf(d, pm ? Math.max(10, Math.round(d[1] * 8)) : 10));
  const allStone = pm && courses >= H;
  const overArch = allStone ? ASHLAR : BRICK, archSeed = allStone ? seed + 9 : seed;
  const bayS = bayOf(Facade.Stone);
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
        if (pm) b.quad(P(f, ua, w, va), P(f, ub, w, vb), P(f, ub, w, H), P(f, ua, w, H), overArch, n, { kind: Facade.Stone, seed: archSeed, uv: [[(sg * ua) / bayS, va + 1], [(sg * ub) / bayS, vb + 1], [(sg * ub) / bayS, H + 1], [(sg * ua) / bayS, H + 1]] });
        else b.quad(P(f, ua, w, va), P(f, ub, w, vb), P(f, ub, w, H), P(f, ua, w, H), BRICK, n, s(ua, ub, Math.min(va, vb), H));
      }
      // A band of stone round the arch.
      const [cu, r, spring] = doors[i], ra = 1 + 0.35 / r;
      for (let k = 0; k + 1 < arc.length; k++) {
        const [ua, va] = arc[k], [ub, vb] = arc[k + 1];
        b.quad(P(f, ua, w + sg * 0.03, va), P(f, ub, w + sg * 0.03, vb), P(f, cu + (ub - cu) * ra, w + sg * 0.03, spring + (vb - spring) * ra), P(f, cu + (ua - cu) * ra, w + sg * 0.03, spring + (va - spring) * ra), allStone ? ARCH_RING : GREY_GRANITE, n);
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
    // (盘门, 盲判第二轮后: the vault's courses by the length round the arch, not by its height: a strip a few cm high
    // stretched each course into a long dark streak, timber boards to the eye.)
    let along = 0;
    for (let k = 0; k + 1 < arc.length; k++) {
      const [ua, va] = arc[k], [ub, vb] = arc[k + 1];
      const seg = Math.hypot(ub - ua, vb - va);
      const vs = pm ? { kind: Facade.Stone, seed: archSeed, uv: [[-W / bayS, along], [-W / bayS, along + seg], [W / bayS, along + seg], [W / bayS, along]] as [number, number][] } : surf(Facade.Stone, -W, W, va, vb, archSeed);
      b.quad(P(f, ua, -W, va), P(f, ub, -W, vb), P(f, ub, W, vb), P(f, ua, W, va), overArch, v3(0, 0, -1).add(DOWN), vs);
      along += seg;
    }
  }
  // The paving on top, the parapets round it (crenellated outside), and the stone plinth of the tower.
  b.quad(P(f, -half, -W, H), P(f, half, -W, H), P(f, half, W, H), P(f, -half, W, H), PAVING, UP, surf(Facade.Paving, -half, half, 0, 2 * W, seed + 1));
  // (Each face's parapet open where another base joins on, B204 盘门's barbican: ramparts.ts baseJoins.)
  const open = (side: number): [number, number][] => {
    const out: [number, number][] = [];
    let from = -half;
    for (const [a, c] of joins[side]) { if (a - from > 0.05) out.push([from, a]); from = c; }
    if (half - from > 0.05) out.push([from, half]);
    return out;
  };
  for (const [a, c] of open(0)) crenels(b, f, a, c, -W, -W + 0.6, H, seed + 2);
  for (const [a, c] of open(1)) box(b, f, a, c, W - 0.45, W, H, H + inner, BRICK, Facade.Stone, seed + 3);
  for (const sg of [-1, 1]) {
    const [u0, u1] = sg < 0 ? [-half, -half + 0.6] : [half - 0.6, half];
    // Outside the wall's width the base's own parapet; across it too where no wall carries on. (A base narrower than
    // the wall has nothing outside it: the pieces of 盘门's barbican, B204.)
    if (closed[sg < 0 ? 0 : 1]) box(b, f, u0, u1, -W + 0.6, W - 0.45, H, H + CITY_WALL.parapet, BRICK, Facade.Stone, seed + 3);
    else if (W > foot) {
      box(b, f, u0, u1, -W + 0.6, -foot + 0.6, H, H + CITY_WALL.parapet, BRICK, Facade.Stone, seed + 3);
      box(b, f, u0, u1, foot - 0.45, W - 0.45, H, H + inner, BRICK, Facade.Stone, seed + 3);
    }
  }
  if (base.tower === false) return;
  const { hl, hw, low, upHl, upHw, up, plinth } = towerOf(base);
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
export function boxHedge(b: MeshBuilder, f: Frame, u0: number, u1: number, w0: number, w1: number, v0: number, v1: number): void {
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
  for (const { f, base } of towersOf(world)) {
    const { plinth, low, up } = towerOf(base);
    out.push({ f, half: base.half, W: base.W, bottom: base.bottom ?? -0.1, top: base.H + (base.tower === false ? 1 : plinth + low + up + 2), doors: base.doors });
  }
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
    const T = towerOf(t.base);
    const c = [at(t.f, -T.hl, -T.hw), at(t.f, T.hl, -T.hw), at(t.f, T.hl, T.hw), at(t.f, -T.hl, T.hw)];
    const v = t.base.H + T.plinth;
    for (let k = 0; k < 4; k++) raised.push([...c[k], ...c[(k + 1) % 4], v - 0.6, v + T.low + T.up]);
  }
  // 盘门's model (B204, panmen.py): the two raking buttresses on the courtyard face and the flagpole on the base.
  const pm = panmenModel() && towersOf(world).find((t) => t.name === PANMEN_NAME);
  if (pm) {
    const box4 = (u0: number, u1: number, w0: number, w1: number) => [at(pm.f, u0, w0), at(pm.f, u1, w0), at(pm.f, u1, w1), at(pm.f, u0, w1)];
    for (const u of PANMEN_BUTTRESSES) {
      const c = box4(u - 0.6, u + 0.6, pm.base.W, pm.base.W + 1.6);
      for (let k = 0; k < 4; k++) walls.push([...c[k], ...c[(k + 1) % 4], 4.5]);
    }
    const c = box4(PANMEN_FLAGPOLE[0] - 0.15, PANMEN_FLAGPOLE[0] + 0.15, PANMEN_FLAGPOLE[1] - 0.15, PANMEN_FLAGPOLE[1] + 0.15);
    for (let k = 0; k < 4; k++) raised.push([...c[k], ...c[(k + 1) % 4], pm.base.H - 0.6, pm.base.H + 10]);
    // The barbican's dressing (addPanmenDressing): lamp posts, cannons and winch stones up top, the water gate's columns.
    const pcs = panmenPieces(world);
    const up = (t: { f: Frame; base: GateBase }, u0: number, u1: number, w0: number, w1: number, h: number) => {
      const q = [at(t.f, u0, w0), at(t.f, u1, w0), at(t.f, u1, w1), at(t.f, u0, w1)];
      for (let k = 0; k < 4; k++) raised.push([...q[k], ...q[(k + 1) % 4], t.base.H - 0.6, t.base.H + h]);
    };
    for (const [name, u] of PM_LAMPS) {
      const pc = pcs.get(name), w = pc ? -(pc.t.base.W - PARAPET_T.outer - 0.25) : 0;
      if (pc) up(pc.t, u - 0.15, u + 0.15, w - 0.15, w + 0.15, 3.3);
    }
    for (const [name, u] of PM_CANNONS) {
      const pc = pcs.get(name), w = pc ? -(pc.t.base.W - PARAPET_T.outer - 0.3) : 0;
      if (pc) up(pc.t, u - 0.45, u + 0.45, w, w + 1.9, 1.2);
    }
    const wi = pcs.get('盘门水门内');
    if (wi) {
      for (const u of PM_WINCHES) up(wi.t, u - 0.35, u + 0.35, -0.8, 0.8, 1.1);
      const [du, dh] = wi.t.base.doors[0], W = wi.t.base.W;
      for (const sw of [-1, 1]) for (const su of [-1, 1]) {
        const u = du + su * (dh + 0.42), [w0, w1] = sw > 0 ? [W, W + 0.75] : [-W - 0.75, -W];
        const q = [at(wi.t.f, u - 0.38, w0), at(wi.t.f, u + 0.38, w0), at(wi.t.f, u + 0.38, w1), at(wi.t.f, u - 0.38, w1)];
        for (let k = 0; k < 4; k++) walls.push([...q[k], ...q[(k + 1) % 4], 4.2]);
      }
    }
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

/** 盘门 (B204): its name in ramparts.ts PAN_BASES; the model's buttresses (u of each) and flagpole (u, w), panmen.py's x negated. */
const PANMEN_NAME = '盘门';
const PANMEN_BUTTRESSES = [-1.5, 6.7];
const PANMEN_FLAGPOLE = [-10, 5];
const KAI = '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", "Songti SC", "SimSun", serif';
/** The names as the gates carry them: the university's in its traditional characters. */
const CARVED: Record<string, string> = { 苏州大学: '蘇州大學', 相门: '相門', 阊门: '閶門', 玄妙观: '玄妙觀', 金门: '金門', 平门: '平門', 胥门: '胥門', 盘门: '盤門' };

// ---------- 盘门: the barbican's dressing (B204 盲判第一轮后, landmarks.md 一级清单：盘门景区 第 9、11–14 项) ----------
// Paving over the courtyard and the walled strip between the water gates; the inner water gate's four stone columns,
// its gate slot and two winch stones (绞关石) over it; lamp posts with red lanterns and two old cannons on the wall tops;
// weathering on the faces (streaks of damp, darker blotches, patches of yellow-brown rubble repair) and ivy hanging in
// ragged curtains from the tops of the outside walls. Only with the Blender tower (?panmen=old: none of it).

const PM_PAVING = new THREE.Color('#c9c6be');
const PM_IVY = ['#3b5628', '#486530', '#2e4722', '#587639', '#66823f', '#41602b'].map((c) => new THREE.Color(c));
const PM_LANTERN = new THREE.Color('#d2382a');
const PM_STAND = new THREE.Color('#a9a59b');
/** The lamp posts (u, piece) on the barbican's tops, at their outer edge; and the cannons (u, piece), pointing out. */
const PM_LAMPS: [string, number][] = [['盘门瓮城北', -5], ['盘门瓮城北', 5], ['盘门瓮城东', -7.5], ['盘门瓮城东', 7.5], ['盘门瓮城南', -5.8], ['盘门瓮城南', 6.5]];
const PM_CANNONS: [string, number][] = [['盘门瓮城南', 3.6], ['盘门瓮城东', -3.4]];
/** The inner water gate's winch stones over its slot (u of each). */
const PM_WINCHES = [-3.75, 3.75];
const PM_SLOT = 0.16;

/** A small deterministic random sequence. */
function pmRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The pieces of 盘门 by name, with their seeds as addCityWalls draws them. */
function panmenPieces(world: WorldData): Map<string, { t: ReturnType<typeof towersOf>[number]; seed: number }> {
  const out = new Map<string, { t: ReturnType<typeof towersOf>[number]; seed: number }>();
  towersOf(world).forEach((t, ti) => {
    if (t.name.startsWith(PANMEN_NAME)) out.set(t.name, { t, seed: t.name === PANMEN_NAME ? PANMEN_UNDER + 4 : 61 + ti });
  });
  return out;
}

/** The paved courtyard, the strip between the water gates and the floors of the two land gates: [x0, x1, y0, y1], from the pieces' faces. */
function panmenCourts(world: WorldData): [number, number, number, number][] {
  const pcs = panmenPieces(world);
  const pm = pcs.get(PANMEN_NAME), n = pcs.get('盘门瓮城北'), e = pcs.get('盘门瓮城东'), s = pcs.get('盘门瓮城南'), wi = pcs.get('盘门水门内'), wo = pcs.get('盘门水门外');
  if (!pm || !n || !e || !s || !wi || !wo) return [];
  const xs = (t: typeof pm.t, w: number) => at(t.f, 0, w);
  // (Inset off the faces' feet: the courtyard's edges are the faces of the base and the barbican's three walls.)
  const x0 = xs(pm.t, pm.t.base.W)[0] + 0.45, x1 = xs(e.t, e.t.base.W)[0] - 0.45;
  const y1 = xs(n.t, n.t.base.W)[1] - 0.45, y0 = xs(s.t, s.t.base.W)[1] + 0.45;
  // North of the river between the water gates, south of the barbican's south wall.
  const gx0 = xs(wi.t, -wi.t.base.W)[0], gx1 = xs(wo.t, wo.t.base.W)[0];
  const gy1 = xs(s.t, -s.t.base.W)[1], gy0 = at(wi.t.f, wi.t.base.doors[0][0] + wi.t.base.doors[0][1], 0)[1] + 0.5;
  // (盲判第二轮后) And through the two land gates, wall to wall, on to the courtyard's edge (0.45 m off the faces) and as far out the other side: no grass under the vaults.
  const gates = [pm, e].flatMap(({ t }) => t.base.doors.map(([u, dh]) => {
    const c = [at(t.f, u - dh, -t.base.W - 0.45), at(t.f, u + dh, t.base.W + 0.45)];
    return [Math.min(c[0][0], c[1][0]), Math.max(c[0][0], c[1][0]), Math.min(c[0][1], c[1][1]), Math.max(c[0][1], c[1][1])] as [number, number, number, number];
  }));
  return [[x0, x1, y0, y1], [Math.min(gx0, gx1), Math.max(gx0, gx1), gy0, gy1], ...gates];
}

/** Where people stand on that paving (Terrain.setPads). */
export function panmenPads(world: WorldData): { ring: number[]; y: number }[] {
  if (!panmenModel()) return [];
  return panmenCourts(world).map(([x0, x1, y0, y1]) => ({ ring: [x0, y0, x1, y0, x1, y1, x0, y1], y: SURFACE_Y.panmenCourt }));
}

/** No trees on the water gates' piers and in the paved strip between them (the one pressed against the inner gate's pier). */
export function clearPanmenTrees(world: WorldData): void {
  const pcs = panmenPieces(world);
  const wi = pcs.get('盘门水门内'), wo = pcs.get('盘门水门外');
  if (!panmenModel() || !wi || !wo || !world.trees) return;
  const x0 = at(wi.t.f, 0, wi.t.base.W)[0] - 4, x1 = at(wo.t.f, 0, -wo.t.base.W)[0] + 1;
  const y0 = wi.t.f.oy - wi.t.base.half, y1 = wi.t.f.oy + wi.t.base.half;
  const t = world.trees, out: number[] = [];
  for (let i = 0; i + TREE_STRIDE - 1 < t.length; i += TREE_STRIDE) {
    if (t[i] > x0 && t[i] < x1 && t[i + 1] > y0 && t[i + 1] < y1) continue;
    out.push(...t.slice(i, i + TREE_STRIDE));
  }
  world.trees = out;
}

/** A face for ivy: frame, the w it stands at (as a function of height for a battered wall), outward sign, extent. */
interface PmFace {
  f: Frame;
  w: (v: number) => number;
  out: number;
  u0: number;
  u1: number;
  top: number;
  bottom: number;
  /** Doors cut through it: [u, half, spring]. */
  doors: readonly (readonly [number, number, number])[];
  /** Off the face (past the granite courses, on the water gates). */
  lift: number;
  ivy: number;
}

/** Height free of the doors at u: how far down from the top things may hang. */
function pmFree(face: PmFace, u: number, pad = 0.4): number {
  let low = face.bottom;
  for (const [du, dh, sp] of face.doors) if (Math.abs(u - du) < dh + pad) low = Math.max(low, sp + dh + pad);
  return low;
}

/** Ivy hanging from the top of a face in ragged curtains: leaves as small irregular triangles in several greens, tilted. */
function pmIvy(b: MeshBuilder, face: PmFace, seed: number): void {
  if (face.ivy <= 0) return;
  const r = pmRandom(seed), ph = [r() * 6.28, r() * 6.28, r() * 6.28];
  const n = dir(face.f, 0, face.out);
  for (let u = face.u0 + 0.3; u < face.u1 - 0.3; u += 0.17) {
    // (Where the noise is over the line `ivy` sets, a curtain; its length by how far over: ragged sheets with gaps.)
    const noise = (0.5 * Math.sin(u * 0.83 + ph[0]) + 0.32 * Math.sin(u * 2.1 + ph[1]) + 0.3 * Math.sin(u * 0.31 + ph[2]) + (r() - 0.5) * 0.25) / 1.25;
    const over = ((noise + 1) / 2 - (1 - face.ivy)) / face.ivy;
    if (over < 0.04) continue;
    const low = pmFree(face, u);
    const drop = Math.min(face.top - low - 0.2, (0.8 + 5.2 * Math.min(over, 1)) * (0.75 + 0.5 * r()));
    if (drop < 0.35) continue;
    for (let v = face.top - 0.04; v > face.top - drop; v -= 0.11) {
      const edge = (face.top - v) / drop;
      if ((edge > 0.7 && r() < (edge - 0.7) * 2.6) || r() < 0.12) continue;
      const cu = u + (r() - 0.5) * 0.3, cv = v + (r() - 0.5) * 0.14, size = 0.11 + 0.17 * r(), a = r() * 6.28;
      const pts = [0, 1, 2].map((k) => {
        const ang = a + k * 2.09 + (r() - 0.5) * 0.7, rad = size * (0.6 + 0.7 * r());
        const pu = cu + rad * Math.cos(ang), pv = cv + rad * Math.sin(ang);
        return P(face.f, pu, face.w(pv) + face.out * (face.lift + 0.03 + 0.13 * r()), pv);
      });
      const c = PM_IVY[Math.floor(r() * PM_IVY.length)].clone().multiplyScalar(0.85 + 0.3 * r());
      b.tri(pts[0], pts[1], pts[2], c, n);
    }
  }
}

/** A box turned to the frame and lit as a lamp's lantern after dark (buildings.ts LANTERN_GLOW). */
function pmLanternBox(b: MeshBuilder, f: Frame, u: number, w: number, v0: number, v1: number, r: number): void {
  const glow = (a: number, c: number): Surface => ({ kind: 0, seed: LANTERN_GLOW, uv: [[a, 0], [c, 0], [c, 1], [a, 1]] });
  // An octagon, a little bellied: three rings.
  const rings = [[v0, r * 0.75], [(v0 + v1) / 2, r], [v1, r * 0.75]];
  for (let k = 0; k < 8; k++) {
    const a0 = (k / 8) * 6.283, a1 = ((k + 1) / 8) * 6.283;
    for (let j = 0; j + 1 < rings.length; j++) {
      const [va, ra] = rings[j], [vb, rb] = rings[j + 1];
      b.quad(P(f, u + ra * Math.cos(a0), w + ra * Math.sin(a0), va), P(f, u + ra * Math.cos(a1), w + ra * Math.sin(a1), va),
        P(f, u + rb * Math.cos(a1), w + rb * Math.sin(a1), vb), P(f, u + rb * Math.cos(a0), w + rb * Math.sin(a0), vb), PM_LANTERN, dir(f, Math.cos((a0 + a1) / 2), Math.sin((a0 + a1) / 2)), glow(0, 1));
    }
  }
  box(b, f, u - r * 0.55, u + r * 0.55, w - r * 0.55, w + r * 0.55, v1, v1 + 0.06, IRON);
  box(b, f, u - r * 0.55, u + r * 0.55, w - r * 0.55, w + r * 0.55, v0 - 0.06, v0, IRON);
  box(b, f, u - 0.03, u + 0.03, w - 0.03, w + 0.03, v0 - 0.22, v0 - 0.06, PM_LANTERN);
}

/** The lamp post of pm_commons_63: a black pole, a T arm on top along the wall, a red lantern hanging from each end. */
function pmLamp(b: MeshBuilder, f: Frame, u: number, w: number, v: number): void {
  const top = v + 3.3;
  box(b, f, u - 0.11, u + 0.11, w - 0.11, w + 0.11, v, v + 0.25, IRON);
  box(b, f, u - 0.055, u + 0.055, w - 0.055, w + 0.055, v + 0.25, top, IRON);
  box(b, f, u - 0.62, u + 0.62, w - 0.04, w + 0.04, top - 0.08, top, IRON);
  for (const s of [-1, 1]) {
    box(b, f, u + s * 0.55 - 0.01, u + s * 0.55 + 0.01, w - 0.01, w + 0.01, top - 0.25, top - 0.08, IRON);
    pmLanternBox(b, f, u + s * 0.55, w, top - 0.82, top - 0.31, 0.2);
  }
}

/** An old iron cannon on two granite stands, pointing out over the parapet (pm_commons_59). */
function pmCannon(b: MeshBuilder, f: Frame, u: number, wMuzzle: number, out: number, v: number): void {
  const L = 1.75, axis = v + 0.82;
  for (const s of [-1, 1]) box(b, f, u + s * 0.32 - 0.12, u + s * 0.32 + 0.12, Math.min(wMuzzle - out * 0.25, wMuzzle - out * 1.45), Math.max(wMuzzle - out * 0.25, wMuzzle - out * 1.45), v, v + 0.62, PM_STAND, Facade.Stone, 829);
  // The barrel: an octagon tapering to the muzzle, a ring at the muzzle, the knob (cascabel) at the breech.
  const at_ = (t: number) => wMuzzle - out * t * L;
  for (let k = 0; k < 8; k++) {
    const a0 = (k / 8) * 6.283, a1 = ((k + 1) / 8) * 6.283;
    for (const [t0, t1, r0, r1] of [[0, 0.08, 0.17, 0.17], [0.08, 0.92, 0.14, 0.2], [0.92, 1, 0.2, 0.16]]) {
      const p = (t: number, r: number, a: number) => P(f, u + r * Math.cos(a), at_(t), axis + 0.1 * (1 - t) + r * Math.sin(a));
      b.quad(p(t0, r0, a0), p(t0, r0, a1), p(t1, r1, a1), p(t1, r1, a0), IRON, dir(f, Math.cos((a0 + a1) / 2), 0, Math.sin((a0 + a1) / 2)));
    }
  }
  box(b, f, u - 0.07, u + 0.07, Math.min(at_(1), at_(1.08)), Math.max(at_(1), at_(1.08)), axis + 0.05, axis + 0.19, IRON);
}

/** The faces of 盘门's pieces for ivy, the battered stretch of wall 7 along the moat east of the barbican too. */
function panmenFaces(world: WorldData): { face: PmFace; seed: number }[] {
  const P_ = panmenPieces(world), out: { face: PmFace; seed: number }[] = [];
  // Outside faces: ivy (more where the photographs show sheets of it); inside the courtyard a little.
  // (瓮城北's −w face looks into the town, the line of wall 7 carried on: hardly any.)
  const ivyOf: Record<string, [number, number]> = { 盘门: [0.4, 0.14], 盘门瓮城北: [0.08, 0.14], 盘门瓮城东: [0.42, 0.12], 盘门瓮城南: [0.46, 0.14], 盘门水门外: [0.4, -1], 盘门水门内: [-1, 0.18] };
  for (const [name, { t, seed }] of P_) {
    const { half, W, H, plinth } = t.base, bottom = t.base.bottom ?? -0.1, stone = plinth >= H;
    for (const sg of [-1, 1]) {
      // (The 「盤門」 stone over the inner land gate on the courtyard face: nothing over it.)
      const doors = name === PANMEN_NAME && sg > 0 ? [...t.base.doors, [t.base.doors[0][0], 1.0, H] as const] : t.base.doors;
      // (The base's ends inside the barbican are covered by the next piece: only its faces.)
      out.push({
        seed: seed * 3 + (sg > 0 ? 1 : 0),
        face: {
          f: t.f, w: () => sg * W, out: sg, u0: -half, u1: half, top: H, bottom: Math.max(bottom, plinth > 0 && !stone ? plinth : bottom),
          doors, lift: stone || plinth > 0 ? 0.045 : 0, ivy: ivyOf[name]?.[sg < 0 ? 0 : 1] ?? -1,
        },
      });
    }
  }
  // Wall 7, from where it meets the barbican's east wall: its outside face to the south, over the moat.
  const e = P_.get('盘门瓮城东');
  if (e) {
    const p = [0, 0, 0, 0];
    let best: { line: ReturnType<typeof wallRuns>[number]['line']; s: number; dir: number } | null = null, bd = 12;
    for (const { line, runs } of wallRuns(world)) for (const [r0, r1] of runs) for (const [s, d] of [[r0, 1], [r1, -1]] as const) {
      sampleAt(line, s, p);
      const dist = Math.hypot(p[0] - e.t.f.ox, p[1] - e.t.f.oy);
      if (dist < bd) { bd = dist; best = { line, s, dir: d }; }
    }
    if (best) {
      sampleAt(best.line, best.s, p);
      const f: Frame = { ox: p[0], oy: p[1], ux: p[2] * best.dir, uy: p[3] * best.dir };
      // Which side is the moat: the courtyard's (the wall meets the barbican's east wall at its north end; the courtyard
      // and the moat beyond it lie to the south).
      const mid = at(e.t.f, 0, e.t.base.W + 9);
      const side = Math.sign(-(mid[0] - f.ox) * f.uy + (mid[1] - f.oy) * f.ux) || -1;
      const { height: H, foot, top } = CITY_WALL, BOT = -1.7;
      out.push({
        seed: 977,
        face: {
          f, w: (v) => side * (foot + ((top - foot) * (v - BOT)) / (H - BOT)), out: side, u0: 0.6, u1: 40, top: H, bottom: 0,
          doors: [], lift: 0, ivy: 0.5,
        },
      });
    }
  }
  return out;
}

function addPanmenDressing(world: WorldData, chunkAt: (x: number, y: number) => MeshBuilder): void {
  const P_ = panmenPieces(world);
  // The paving.
  for (const [x0, x1, y0, y1] of panmenCourts(world)) {
    const b = chunkAt((x0 + x1) / 2, (y0 + y1) / 2), v = SURFACE_Y.panmenCourt;
    b.quad(v3(x0, y0, v), v3(x1, y0, v), v3(x1, y1, v), v3(x0, y1, v), PM_PAVING, UP,
      { kind: Facade.Paving, seed: 826, uv: [[0, 0], [(x1 - x0) / 1.2, 0], [(x1 - x0) / 1.2, y1 - y0], [0, y1 - y0]] });
  }
  // Ivy. (The faces' weathering, streaks, blotches and rubble patches, is the facade shader's: buildings.ts 盘门.)
  for (const { face, seed } of panmenFaces(world)) {
    const [cx, cy] = at(face.f, (face.u0 + face.u1) / 2, 0);
    pmIvy(chunkAt(cx, cy), face, seed + 1);
  }
  // The inner water gate: four great granite columns either side of the opening on both faces, the slot down the
  // jambs and across the top, the winch stones over it (pm_commons_63).
  const wi = P_.get('盘门水门内');
  if (wi) {
    const { f, base } = wi.t, b = chunkAt(f.ox, f.oy), [du, dh, sp] = base.doors[0], H = base.H, bot = base.bottom ?? -0.1;
    for (const sw of [-1, 1]) for (const su of [-1, 1]) {
      const u = du + su * (dh + 0.42);
      box(b, f, u - 0.38, u + 0.38, sw > 0 ? base.W : -base.W - 0.75, sw > 0 ? base.W + 0.75 : -base.W, bot, sp + dh + 0.7, ASHLAR, Facade.Stone, wi.seed + 11);
    }
    const SLOT = new THREE.Color('#3a3934');
    for (const su of [-1, 1]) {
      const u = du + su * (dh - 0.012);
      b.quad(P(f, u, -PM_SLOT, bot), P(f, u, PM_SLOT, bot), P(f, u, PM_SLOT, sp), P(f, u, -PM_SLOT, sp), SLOT, dir(f, -su, 0));
    }
    b.quad(P(f, du - dh, -PM_SLOT, H + 0.012), P(f, du + dh, -PM_SLOT, H + 0.012), P(f, du + dh, PM_SLOT, H + 0.012), P(f, du - dh, PM_SLOT, H + 0.012), SLOT, UP);
    for (const u of PM_WINCHES) {
      for (const sw of [-1, 1]) box(b, f, u - 0.32, u + 0.32, sw > 0 ? 0.5 : -0.75, sw > 0 ? 0.75 : -0.5, H, H + 1.05, PM_STAND, Facade.Stone, 829);
      // The drum between them, an octagon along w.
      for (let k = 0; k < 8; k++) {
        const a0 = (k / 8) * 6.283, a1 = ((k + 1) / 8) * 6.283, r = 0.2, c = H + 0.72;
        b.quad(P(f, u + r * Math.cos(a0), -0.5, c + r * Math.sin(a0)), P(f, u + r * Math.cos(a1), -0.5, c + r * Math.sin(a1)), P(f, u + r * Math.cos(a1), 0.5, c + r * Math.sin(a1)), P(f, u + r * Math.cos(a0), 0.5, c + r * Math.sin(a0)), PM_STAND, dir(f, Math.cos((a0 + a1) / 2), 0, Math.sin((a0 + a1) / 2)));
      }
    }
  }
  // Lamp posts and cannons on the barbican's tops.
  for (const [name, u] of PM_LAMPS) {
    const pc = P_.get(name);
    if (pc) pmLamp(chunkAt(...at(pc.t.f, u, 0)), pc.t.f, u, -(pc.t.base.W - PARAPET_T.outer - 0.25), pc.t.base.H);
  }
  for (const [name, u] of PM_CANNONS) {
    const pc = P_.get(name);
    if (pc) pmCannon(chunkAt(...at(pc.t.f, u, 0)), pc.t.f, u, -(pc.t.base.W - PARAPET_T.outer - 0.3), -1, pc.t.base.H);
  }
}

/** The gold name on 苏州大学's granite wall and the plaque under 相门's eaves. */
export function buildGateSigns(world: WorldData, anisotropy: number, decks: readonly Deck[] = []): THREE.Group {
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
    // (盘门's model carries its own plaques, B204.)
    if (t.base.tower === false || t.base.plaque === false || (t.name === PANMEN_NAME && panmenModel())) continue;
    const name = CARVED[t.name] ?? t.name;
    const T = towerOf(t.base), v = t.base.H + T.plinth + T.low + 0.75;
    // Outside, facing the moat, and inside, facing the town.
    for (const sg of [-1, 1]) {
      boards.push({
        f: t.f, u: 0, w: sg * (T.upHw + 0.03), v, width: 2.2, height: 1.0, facing: sg,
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
  // 盘门 with its model (B204): 「水陆萦迴」 on the upper storey facing the courtyard, 「吴中锁钥」 facing west, white
  // boards with black characters read right to left; and the vertical stone 「盤門」 over the inner land gate on the
  // courtyard face, in the brick frame the model carries (panmen.py stone_plaque).
  const pmt = panmenModel() && towersOf(world).find((t) => t.name === PANMEN_NAME);
  if (pmt) {
    const T = towerOf(pmt.base);
    for (const [sg, text] of [[1, '迴縈陸水'], [-1, '鑰鎖中吳']] as const) {
      boards.push({
        f: pmt.f, u: 0, w: sg * (T.upHw + 0.32), v: pmt.base.H + 5.05, width: 2.4, height: 0.78, facing: sg,
        draw: (c, W, Hh) => {
          c.fillStyle = '#ece8de';
          c.fillRect(0, 0, W, Hh);
          c.strokeStyle = '#3a2a22';
          c.lineWidth = Hh * 0.07;
          c.strokeRect(Hh * 0.04, Hh * 0.04, W - Hh * 0.08, Hh * 0.92);
          c.fillStyle = '#1e1c1a';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.font = `700 ${Hh * 0.6}px ${KAI}`;
          c.fillText([...text].join(' '), W / 2, Hh / 2);
        },
      });
    }
    // The apricot flag on the pole by the tower (pm_commons_05) with 「吴」 on it, both sides (the pole's in panmen.py).
    for (const sg of [-1, 1]) {
      boards.push({
        f: pmt.f, u: PANMEN_FLAGPOLE[0] + 1.02, w: PANMEN_FLAGPOLE[1] + sg * 0.035, v: pmt.base.H + 8.5, width: 1.95, height: 1.25, facing: sg,
        draw: (c, W0, Hh) => {
          const sx = W0 / Hh / (1.95 / 1.25), W = W0 / sx;
          c.save();
          c.scale(sx, 1);
          c.fillStyle = '#c8281e';
          c.fillRect(0, 0, W, Hh);
          c.fillStyle = '#e3a536';
          c.fillRect(Hh * 0.09, Hh * 0.09, W - Hh * 0.18, Hh * 0.82);
          c.fillStyle = '#1a1714';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.font = `700 ${Hh * 0.62}px ${KAI}`;
          c.fillText('吴', W / 2, Hh * 0.52);
          c.restore();
        },
      });
    }
    const [du, dh, spring] = pmt.base.doors[0];
    boards.push({
      f: pmt.f, u: du, w: pmt.base.W + 0.17, v: spring + dh + 1.05, width: 1.0, height: 1.2, facing: 1,
      draw: (c, W, Hh) => {
        c.fillStyle = '#b4b0a6';
        c.fillRect(0, 0, W, Hh);
        c.fillStyle = '#2e2b27';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = `700 ${Hh * 0.4}px ${KAI}`;
        c.fillText('盤', W / 2, Hh * 0.28);
        c.fillText('門', W / 2, Hh * 0.72);
      },
    });
  }
  // 吴门桥's name cut in a granite slab let into the side wall of its north flight, both sides (pm_commons_55; B204 盲判第一轮后),
  // 9 m past the arch's foot (further north the willows on the east bank hide it).
  const wumen = pmt ? decks.find((d) => d.flights !== undefined && Math.hypot(d.line.pts[0] - pmt.f.ox, d.line.pts[1] - pmt.f.oy) < 200) : undefined;
  if (wumen && wumen.flights !== undefined) {
    const L = wumen.line.length, s = Math.min(wumen.crest + wumen.flights + 9, (wumen.crest + wumen.flights + L) / 2), p = [0, 0, 0, 0];
    sampleAt(wumen.line, s, p);
    const f: Frame = { ox: p[0], oy: p[1], ux: p[2], uy: p[3] };
    const v = Math.max(0.4, deckHeight(wumen, s) - 1.25);
    for (const sg of [-1, 1]) {
      boards.push({
        f, u: 0, w: sg * (wumen.hw + 0.26 + 0.02), v, width: 2.3, height: 0.78, facing: sg,
        draw: (c, W0, Hh) => {
          const sx = W0 / Hh / (2.3 / 0.78), W = W0 / sx;
          c.save();
          c.scale(sx, 1);
          c.fillStyle = '#b9b4a8';
          c.fillRect(0, 0, W, Hh);
          c.strokeStyle = '#857f73';
          c.lineWidth = Hh * 0.05;
          c.strokeRect(Hh * 0.07, Hh * 0.07, W - Hh * 0.14, Hh * 0.86);
          c.fillStyle = '#2b2925';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.font = `700 ${Hh * 0.6}px ${KAI}`;
          c.fillText('吴 门 桥', W / 2, Hh * 0.53);
          c.restore();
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
