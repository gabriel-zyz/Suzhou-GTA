// 网师园 (二级清单「网师园」, ISSUES B248; data/cache/landmarks/ws/pano/): the sizes and places of its gate row on 阔家头巷
// and its north door at the south end of 网师巷, as plain numbers in the gates' own frames. scenicGates.ts wangshi() and
// wangshiNorth() draw from these, collision takes their solids from that drawing, and geoChecks.ts ws-clear measures the
// same parts (no second copy of a size anywhere).
//
// South (gate_2014_h0_x930, gate_2014_h340_x936, hall_2014_h45_x923, west_2014_h0_x918, teahouse_2014_h0_x923): one long
// row of one-storey white halls along the lane's north side under one eave, from the west: a higher white wall across
// the way west with a square opening and the stone tablet 網師園 (arch_2014_h250_x918), a lower small house, a shop with
// a glass door between two dark lattice windows, a window and the grey metal plates, the recessed door (门斗) between two
// dark grey stone piers, a length of wall with a lattice window, and at the east end a white wall a metre over the eave
// with a square lotus carving (eastend_2014_h15_z45), meeting the garden's east wall: no gap at the corner. Behind the
// door a higher hall's roof (轿厅, gate_2014_h330_z40_fromE). The door stays on the 轿厅's axis (advisor 12-11): the row
// is squeezed to fit between the gap in the old south wall and the garden's south-east corner.
//
// North (north_2014_h180_z30, north_2014_h182_z12_plaque): at the south end of 网师巷 a white wall across the way, a
// narrow door in a light brown stone frame under a short tiled eave on a brick 枋子, the brick board 網師園 between, a
// black 出口 sign beside it; the office (#105, two storeys, whitewashed: scripts/gen/gardenLandmarks.mjs) to its west.
//
// Frames: the south gate's own (u east along the lane as seen from it, w north into the garden); the north door's (u
// west, w south into the garden), its origin the middle of the door on the wall's street face.
import { AMENITY_STRIDE, POLE_STRIDE, TREE_STRIDE, type WorldData } from './types';
import type { Frame } from './landmarkGates';

/** Sizes (m) of the south row, in the gate's frame. v over the gate's ground. */
export const WS = {
  /** The row's front face (w), its back, the wall's thickness. Set back off the lane (the lane's edge is w −0.75…+0.4 along it). */
  /** Where the lane's north edge comes at the door (w), the row's sizes are set from it. */
  laneAt: -0.51,
  front: 2.0, back: 5.5, thick: 0.36,
  /** Its eave (the top of the dark 枋子 under it), the 枋子's depth, the grey plinth's height. */
  eave: 3.3, fang: 0.4, plinth: 0.42,
  /** The roof: how far its eaves stand out, its rise to the ridge; the pierced ridge's height, its curled ends' rise. */
  roof: { over: 0.55, rise: 1.45, crest: 0.42, curl: 0.42 },
  /**
   * The hall's pierced ridge in pieces (gate_2014_h0_x930, gate_2014_h330_z40_fromE, gate_2014_h10_z25_roof): [u0, u1,
   * height over the crest's]: a little post between, each piece's two ends curled up like a cock's head (哺鸡), the one
   * over the door the highest, those east of it each a step lower.
   */
  crests: [[-13.35, -4.75, -0.04], [-4.55, 4.45, 0.04], [4.65, 6.45, -0.1], [6.65, 8.2, -0.17]] as [number, number, number][],
  /** From the west: the small house, the shop, the plates' wall, the door, the wall east of it, the high east wall. */
  low: { u0: -18.0, u1: -13.6, eave: 2.85, rise: 1.1 },
  shop: { u0: -13.6, u1: -6.6, door: -10.1, doorHalf: 0.62, doorH: 2.35, wins: [-12.15, -8.05] },
  plates: { win: -5.15, cols: [-3.55, -2.8, -2.05], rows: [1.42, 1.92] },
  door: { recess: 1.0, open: 1.1, half: 0.76, h: 2.6, col: 0.36 },
  east: { u1: 8.4, win: 4.9 },
  gable: { u0: 8.4, u1: 13.76, top: 4.3, carving: 11.2 },
  /** Where the hall's roof ends (u): into the high east wall's west face (eastend_2014_h15_z45), not out past it. */
  roofEnd: 8.4,
  /** The return north from the east wall to the garden's east wall (its start, gw13, near u 13.66 w 5.7). */
  eastReturn: { u0: 13.4, u1: 13.76, w1: 5.75, top: 3.0 },
  /** Behind the row's west end, up to the 小山丛桂轩 pavilion's south face (#123, w ≥ 6.28). */
  westReturn: { u0: -18.0, u1: -17.7, w1: 6.18, top: 3.0 },
  /**
   * The stone-tablet wall across the lane west (arch_2014_h250_x918, arch_2014_h215_x918): its middle u (where the plan
   * finds no walk: wangshiPlan puts it `lead` west of the joint between the lane with cars and the walk), thickness, the
   * opening (centred on the lane), its height and the wall's top, its north end (w); two low square stone posts `postOut`
   * before the opening on the gate's side, `posts` either side of its middle.
   */
  arch: { u: -21.2, lead: 3.0, thick: 0.4, half: 1.5, h: 3.0, top: 4.5, w1: 6.4, posts: [-0.8, 0.8], postOut: 0.5 },
  /** The higher hall behind the door (轿厅): its box, eave and rise; its ridge seen over the gate's from the lane (ws-clear). */
  rear: { u0: -4.6, u1: 8.0, w0: 5.9, w1: 10.9, eave: 5.0, rise: 2.4 },
  /** Where the sightline over the gate's ridge is taken from (w, out in the lane) at a walker's and a tall view's eye. */
  sight: { w: -4.5, eyes: [1.7, 2.5], clear: 0.25 },
  /** The squared stone paving before the door (ground_2014_h0_p-35): u ends; its south edge a hand in from the lane's. */
  plaza: { u0: -5.6, u1: 6.6, y: 0.1 },
  /** The stone platform before the recess. */
  step: { u0: -1.55, u1: 1.55, w0: 1.15, y: 0.16 },
  /** Sago palms before the door (苏铁: u, w, frond length, potted), a clipped hedge before the shop. */
  cycads: [[-2.75, 0.85, 0.95, 0], [2.95, 1.0, 1.05, 0], [-6.3, 1.4, 0.8, 1]] as [number, number, number, number][],
  /** How far a palm's fronds reach, as a share of its `len` (wsCycad draws to it; ws-clear keeps it off the drum stones). */
  frondReach: 1.12,
  /** The drum stones either side of the door: u, the stone's radius and thickness (w: a little in from the door). */
  drum: { u: 0.93, back: 0.38, r: 0.34, t: 0.28 },
  /**
   * The couplets on the door's leaves (gate_2014_h330_z40_fromE, gate_2014_h22_z18_door): middles ±u, foot, height,
   * width. The lanterns hang before the door, out toward the piers, clear of them: ±u, w from the front, middle v, r.
   */
  couplets: { u: 0.3, v: 0.62, h: 1.3, width: 0.2 },
  lanterns: { u: 0.74, w: 0.45, v: 2.4, r: 0.2 },
  /** The small house's narrow timber door: its u span, height; its frame's width, the threshold stone's height. */
  lowDoor: { u0: -14.95, u1: -14.25, h: 2.05, frame: 0.09, sill: 0.12 },
  hedge: { u0: -13.2, u1: -6.9, w0: 1.3, w1: 1.88, h: 0.78 },
};
export type WsSizes = typeof WS;

/** The north door's sizes, in its own frame. */
export const WS_NORTH = {
  thick: 0.4, top: 3.6,
  door: { half: 0.58, h: 2.2, frame: 0.12 },
  /** The short tiled eave over the door, the brick 枋子 under it, the brick board between it and the door. */
  eave: { half: 1.15, v: 2.95, out: 0.45, fang: 0.22 },
  board: { half: 0.5, v0: 2.38, v1: 2.68 },
  sign: { u: -1.3, v: 1.15, width: 0.42, height: 0.62 },
};

/**
 * The office west of the north door (#105, north_2014_h270_x915, north_2014_h262_z25_office, north_2014_h240_x916), drawn
 * here in the building's own place (wangshiReplaced: the town's drawing of it left out): two storeys of clean whitewash
 * under a two-slope tiled roof, ridge east–west, the gables' tiled verges turned up at the eaves; on the east gable, north
 * of the north door's wall, a red steel door and the wooden board 网师园管理处 to its left; on the north side a pent eave
 * over two roller shutters at the east end; iron-barred windows upstairs. Sizes in its frame (u along the ridge, w north).
 */
export const WS_OFFICE = {
  rise: 2.2, over: 0.35, plinth: 0.4,
  door: { half: 0.45, h: 2.1, fromNorth: 0.7 },
  board: { width: 0.6, height: 0.4, v: 1.35 },
  /** Roller shutters on the north face (u from its east end), the pent eave over them. */
  shutters: [[0.5, 2.9], [3.2, 5.6]] as [number, number][],
  pent: { v: 3.05, out: 0.65, from: 0.3, to: 6.0 },
  /** Upstairs windows: on the north face (u from its east end), on the east gable (w from its north end); sill, head. */
  winsN: [1.7, 4.4, 7.6, 11.0, 14.2], winsE: [1.4], win: { half: 0.6, v0: 4.35, v1: 5.6 },
};
/**
 * The garden lamps on the lane's south side, at the foot of the wall there (hall_2014_h45_x923, lane_2014_h90_x918,
 * opposite_2014_h180_x936): a black post, a curved arm, a hanging shade, as 沧浪亭街's (props.ts canglangLampGeometry).
 * u in the gate's frame (both along the yard wall south of the lane, x 491–509: east of it the south side is open yard); how far off the wall.
 */
export const WS_LAMPS = { us: [-5.6, -13.5], offWall: 0.35 };

/** An upright box in a frame (u0..u1 × w0..w1 × v0..v1); `solid`: people and vehicles stop at it. */
export interface WsBox { what: string; u0: number; u1: number; w0: number; w1: number; v0: number; v1: number; solid: boolean }
/** A two-slope roof over u0..u1 between its eaves wf (front) and wb (back), from `eave` rising `rise`; `crest`: a pierced ridge. */
export interface WsRoof { what: string; u0: number; u1: number; wf: number; wb: number; eave: number; rise: number; crest: number; curl: number; /** The crest in pieces ([u0, u1, height over `crest`]; WS.crests). */ pieces?: [number, number, number][] }

export interface WsPlan {
  /** The south gate's frame. */
  f: Frame;
  /** The lane's north edge (w) at u, in the gate's frame (NaN off the lane). */
  laneEdge: (u: number) => number;
  /**
   * The tablet wall across the lane: its middle u, the opening's middle (w, on the lane's line), its south end (w: the
   * wall across the lane's south side, or a little past the lane's edge), the joint (u) between the lane with cars and
   * the walk (NaN where the map has no walk: the wall then stands at WS.arch.u).
   */
  arch: { u: number; mid: number; w0: number; joint: number; south: 'wall' | 'edge' };
  /** The north door: its frame, the wall's ends (u, its west end against the office, its east end), the return's end (w). */
  north: { f: Frame; west: number; east: number; back: number } | null;
  /** The office: its building's index, its frame (u east along the ridge, w north), its box, the north door's wall line (w). */
  office: { i: number; f: Frame; u0: number; u1: number; w0: number; w1: number; h: number; wallW: number } | null;
  /** The lamps on the lane's south side: map x, y, the arm's map angle (toward the lane). */
  lamps: [number, number, number][];
}

const at = (f: Frame, u: number, w: number): [number, number] => [f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w];
const uwOf = (f: Frame, x: number, y: number): [number, number] => { const dx = x - f.ox, dy = y - f.oy; return [dx * f.ux + dy * f.uy, -dx * f.uy + dy * f.ux]; };
export { at as wsAt, uwOf as wsUw };

const planCache = new WeakMap<WorldData, WsPlan | null>();
/** 网师园's plan from the map: its gate record (scenicGates kind 7), 阔家头巷, the north door's place. Null without the gate. */
export function wangshiPlan(world: WorldData): WsPlan | null {
  if (planCache.has(world)) return planCache.get(world)!;
  let plan: WsPlan | null = null;
  const g = world.scenicGates ?? [];
  for (let i = 0; i + 6 < g.length; i += 7) {
    if (g[i + 3] !== 7) continue;
    const lane = world.roads.filter((r) => world.names[r.n] === '阔家头巷');
    let f: Frame = { ox: g[i], oy: g[i + 1], ux: Math.cos(g[i + 2]), uy: Math.sin(g[i + 2]) };
    const laneEdge = (u: number) => {
      let best = NaN;
      for (const r of lane) for (let k = 0; k + 3 < r.p.length; k += 2) {
        const [ua, wa] = uwOf(f, r.p[k], r.p[k + 1]), [ub, wb] = uwOf(f, r.p[k + 2], r.p[k + 3]);
        if ((ua - u) * (ub - u) > 0 || ua === ub) continue;
        const w = wa + ((u - ua) / (ub - ua)) * (wb - wa) + r.w / 2;
        if (Math.abs(w) < 6 && !(w <= best)) best = w;
      }
      return best;
    };
    // The row is set off the lane, not off the gate's record: the record's place moves with how the lane's frontage is
    // reckoned (it went 0.7 m north when the lane lost its pavements, B248), the lane and the garden walls do not.
    const e = laneEdge(0);
    if (Number.isFinite(e)) { const d = e - WS.laneAt; f = { ...f, ox: f.ox - f.uy * d, oy: f.oy + f.ux * d }; }
    const north = northDoor(world, f);
    plan = { f, laneEdge, arch: archAt(world, f, lane, laneEdge), north, office: office(world, north), lamps: [] };
    plan.lamps = laneLamps(world, plan);
    break;
  }
  planCache.set(world, plan);
  return plan;
}

/**
 * The tablet wall across 阔家头巷 (arch_2014_h250_x918): `lead` west of where the lane with cars ends and the walk begins
 * (scripts/lib/roadStandard.mjs WALK_STRETCHES: the generator cuts the lane there, this finds the cut, so the wall and the
 * joint never drift apart); the opening on the lane's middle line; its south end on the wall along the lane's south side
 * (a yard wall, arch_2014_h215_x918: the wall across reaches it), else a quarter metre past the lane's edge.
 */
function archAt(world: WorldData, f: Frame, lane: WorldData['roads'], laneEdge: (u: number) => number): WsPlan['arch'] {
  const A = WS.arch;
  let joint = NaN;
  for (const r of lane) {
    if (r.k !== 3) continue;
    for (const k of [0, r.p.length - 2]) {
      const [u, w] = uwOf(f, r.p[k], r.p[k + 1]);
      if (Math.abs(w) < 6 && u > -35 && u < -8 && !(u <= joint)) joint = u;
    }
  }
  const u = Number.isFinite(joint) ? joint - A.lead - A.thick / 2 : A.u;
  // The lane's middle and width at the wall (its walk or its car piece there).
  let mid = NaN, half = 2.25;
  for (const r of lane) for (let k = 0; k + 3 < r.p.length; k += 2) {
    const [ua, wa] = uwOf(f, r.p[k], r.p[k + 1]), [ub, wb] = uwOf(f, r.p[k + 2], r.p[k + 3]);
    if ((ua - u) * (ub - u) > 0 || ua === ub) continue;
    const w = wa + ((u - ua) / (ub - ua)) * (wb - wa);
    if (Math.abs(w) < 8) { mid = w; half = r.w / 2; }
  }
  if (!Number.isFinite(mid)) { const e = laneEdge(u); mid = (Number.isFinite(e) ? e : 0.4) - half; }
  // The wall along the lane's south side, across the line u (a yard wall: [x0, y0, x1, y1] each).
  let w0 = mid - half - 0.25, south: 'wall' | 'edge' = 'edge';
  const Y = world.yardWalls ?? [];
  for (let i = 0; i + 3 < Y.length; i += 4) {
    const [ua, wa] = uwOf(f, Y[i], Y[i + 1]), [ub, wb] = uwOf(f, Y[i + 2], Y[i + 3]);
    if ((ua - u) * (ub - u) > 0 || ua === ub) continue;
    const w = wa + ((u - ua) / (ub - ua)) * (wb - wa);
    if (w < mid - half && w > mid - half - 2.5) { w0 = w; south = 'wall'; }
  }
  return { u, mid, w0, joint, south };
}

/** The office's building (the 办公楼 against the north door wall's west end) and its box in its roof's frame. */
function office(world: WorldData, n: WsPlan['north']): WsPlan['office'] {
  if (!n) return null;
  const [nx, ny] = at(n.f, n.west, WS_NORTH.thick / 2);
  let best = -1, bd = 0.6;
  world.buildings.forEach((b, i) => { if (world.names[b.n ?? -1] !== '办公楼') return; const d = wsRingD(b.p, nx, ny); if (d < bd) { bd = d; best = i; } });
  if (best < 0) return null;
  const b = world.buildings[best], g = b.g;
  const ang = g ? g[2] : 0, f: Frame = { ox: g ? g[0] : nx, oy: g ? g[1] : ny, ux: Math.cos(ang), uy: Math.sin(ang) };
  let u0 = Infinity, u1 = -Infinity, w0 = Infinity, w1 = -Infinity;
  for (let k = 0; k < b.p.length; k += 2) { const [u, w] = uwOf(f, b.p[k], b.p[k + 1]); u0 = Math.min(u0, u); u1 = Math.max(u1, u); w0 = Math.min(w0, w); w1 = Math.max(w1, w); }
  // The north door's wall line where it meets the east gable (w in this frame).
  const [, wallW] = uwOf(f, nx, n.f.oy);
  return { i: best, f, u0, u1, w0, w1, h: b.h, wallW };
}

/** The lamps on the lane's south side, at the foot of the wall or house there (else 0.6 m past the lane's edge). */
function laneLamps(world: WorldData, p: WsPlan): [number, number, number][] {
  const out: [number, number, number][] = [];
  const Y = world.yardWalls ?? [];
  for (const u of WS_LAMPS.us) {
    const e = p.laneEdge(u);
    if (!Number.isFinite(e)) continue;
    const south = e - 4.5;
    let wall = -Infinity;
    for (let i = 0; i + 3 < Y.length; i += 4) {
      const [ua, wa] = uwOf(p.f, Y[i], Y[i + 1]), [ub, wb] = uwOf(p.f, Y[i + 2], Y[i + 3]);
      if ((ua - u) * (ub - u) > 0 || ua === ub) continue;
      const w = wa + ((u - ua) / (ub - ua)) * (wb - wa);
      if (w < south && w > south - 2.5 && w > wall) wall = w;
    }
    for (const b of world.buildings) for (let k = 0; k < b.p.length; k += 2) {
      const [ua, wa] = uwOf(p.f, b.p[k], b.p[k + 1]), [ub, wb] = uwOf(p.f, b.p[(k + 2) % b.p.length], b.p[(k + 3) % b.p.length]);
      if ((ua - u) * (ub - u) > 0 || ua === ub) continue;
      const w = wa + ((u - ua) / (ub - ua)) * (wb - wa);
      if (w < south && w > south - 2.5 && w > wall) wall = w;
    }
    const w = Number.isFinite(wall) ? wall + WS_LAMPS.offWall : south - 0.6;
    const [x, y] = at(p.f, u, w);
    out.push([x, y, Math.atan2(p.f.ux, -p.f.uy)]);
  }
  return out;
}

/**
 * The north door: across the way into the garden at the south end of 网师巷 (the footpath from the lane's corner to the
 * garden's north opening, gardenGates 网师园), on the line of the north end of the garden wall beside the office (gw15's
 * end, (526.4, −647.7) on the map of 12-11), from the office's east face to the garden wall on the passage's east side.
 */
function northDoor(world: WorldData, south: Frame): WsPlan['north'] {
  const n = world.names.indexOf('网师园'), G = world.gardenGates ?? [];
  let gx = NaN, gy = NaN;
  for (let i = 0; i + 5 < G.length; i += 6) if (G[i + 5] === n && Math.hypot(G[i] - south.ox, G[i + 1] - south.oy) > 40) { gx = G[i]; gy = G[i + 1]; }
  if (!Number.isFinite(gx)) return null;
  // The path through the opening up to the lane.
  let path: number[] | null = null;
  for (const r of world.roads) if (r.k === 4 && Math.hypot(r.p[0] - gx, r.p[1] - gy) < 0.6 && r.p.length === 4) path = r.p;
  if (!path) return null;
  // The garden walls either side of the passage: the west one's north end, the east one's north end.
  let west: [number, number] | null = null, east: [number, number] | null = null;
  for (const w of world.gardenWalls ?? []) for (const k of [0, w.length - 2]) {
    const x = w[k], y = w[k + 1];
    if (y < gy || y > gy + 8) continue;
    if (x < gx - 0.5 && x > gx - 3.5 && (!west || y > west[1])) west = [x, y];
    if (x > gx + 0.5 && x < gx + 3.5 && (!east || y > east[1])) east = [x, y];
  }
  if (!west || !east) return null;
  // Along the line a wall's thickness north of west's end, u to the west, w south (into the garden): the garden walls end
  // behind it, their coping's end caps hidden (at west's end itself gw15's cap stood out of the wall's face, B248).
  const yLine = west[1] + WS_NORTH.thick + 0.05, t = (yLine - path[1]) / (path[3] - path[1]), dx = path[0] + (path[2] - path[0]) * t;
  const f: Frame = { ox: dx, oy: yLine, ux: -1, uy: 0 };
  // The office's east face along the line (its ring's crossing with y = yLine nearest the path, west of it).
  let office = west[0] - 0.45;
  for (const b of world.buildings) {
    const p = b.p;
    for (let k = 0; k < p.length; k += 2) {
      const ax = p[k], ay = p[k + 1], bx = p[(k + 2) % p.length], by = p[(k + 3) % p.length];
      if ((ay - yLine) * (by - yLine) > 0 || ay === by) continue;
      const x = ax + ((yLine - ay) / (by - ay)) * (bx - ax);
      if (x < dx && x > dx - 4 && x > office - 0.6 && x < west[0]) office = Math.max(office, x);
    }
  }
  return { f, west: dx - office - 0.05, east: -(east[0] - dx) - 0.2, back: yLine - east[1] };
}

/** The south row's boxes, the roofs, in the gate's frame, from the sizes `C` and the lane `p` (the arch wall to the lane). */
export function wsParts(p: WsPlan, C: WsSizes = WS): { boxes: WsBox[]; roofs: WsRoof[]; plaza: [number, number][]; archW0: number } {
  const F = C.front, B = C.back, T = C.thick, E = C.eave, D = C.door, boxes: WsBox[] = [];
  const box = (what: string, u0: number, u1: number, w0: number, w1: number, v0: number, v1: number, solid = true) => boxes.push({ what, u0, u1, w0, w1, v0, v1, solid });
  // The small house.
  box('小屋前墙', C.low.u0, C.low.u1, F, F + T, -0.05, C.low.eave);
  box('小屋后墙', C.low.u0, C.low.u1, B - T, B, -0.05, C.low.eave);
  box('小屋西墙', C.low.u0, C.low.u0 + T, F, B, -0.05, C.low.eave);
  // The main row: front walls either side of the recess, back wall, its east end.
  const pierOut = D.open + D.col;
  box('门厅前墙西', C.low.u1, -pierOut, F, F + T, -0.05, E);
  box('门厅前墙东', pierOut, C.east.u1, F, F + T, -0.05, E);
  box('门厅后墙', C.low.u1, C.east.u1, B - T, B, -0.05, E);
  box('门厅东墙', C.east.u1 - T, C.east.u1, F, B, -0.05, E);
  // The recess: its back wall (the door's), its sides, the stone piers at its mouth.
  box('门斗后墙', -D.open, D.open, F + D.recess, F + D.recess + T, -0.05, E);
  for (const s of [-1, 1]) {
    box(s < 0 ? '门斗西侧墙' : '门斗东侧墙', s < 0 ? -pierOut : D.open, s < 0 ? -D.open : pierOut, F + 0.31, F + D.recess, -0.05, E);
    box(s < 0 ? '西石柱' : '东石柱', s < 0 ? -pierOut : D.open, s < 0 ? -D.open : pierOut, F - 0.05, F + 0.31, -0.05, E);
  }
  // The whole row solid, bar the recess (the door shut).
  box('门厅占地西', C.low.u0, -D.open, F, B, -0.05, E);
  box('门厅占地东', D.open, C.east.u1, F, B, -0.05, E);
  box('门厅占地门后', -D.open, D.open, F + D.recess, B, -0.05, E);
  // East: the high wall, its return to the garden's east wall; west: the return to the pavilion.
  box('东山墙', C.gable.u0, C.gable.u1, F, F + 0.42, -0.05, C.gable.top);
  box('东头接墙', C.eastReturn.u0, C.eastReturn.u1, F + 0.42, C.eastReturn.w1, -0.05, C.eastReturn.top);
  box('西头接墙', C.westReturn.u0, C.westReturn.u1, B, C.westReturn.w1, -0.05, C.westReturn.top);
  // The tablet wall across the lane west: from the wall along the lane's south side to the garden wall's end, the
  // opening on the lane's middle line; the two stone posts before it on the gate's side.
  const A = C.arch, au = p.arch.u, w0 = p.arch.w0, mid = p.arch.mid;
  box('石额门洞墙南段', au - A.thick / 2, au + A.thick / 2, w0, mid - A.half, -0.05, A.top);
  box('石额门洞墙北段', au - A.thick / 2, au + A.thick / 2, mid + A.half, A.w1, -0.05, A.top);
  box('石额门洞过梁', au - A.thick / 2, au + A.thick / 2, mid - A.half, mid + A.half, A.h, A.top, false);
  const pu = au + A.thick / 2 + A.postOut;
  for (const d of A.posts) box('门洞石桩', pu - 0.11, pu + 0.11, mid + d - 0.11, mid + d + 0.11, 0, 0.62);
  // The hall behind.
  const R = C.rear;
  box('轿厅', R.u0, R.u1, R.w0, R.w1, -0.05, R.eave);
  const roofs: WsRoof[] = [
    { what: '小屋屋面', u0: C.low.u0 - 0.25, u1: C.low.u1, wf: F - C.roof.over * 0.8, wb: B + C.roof.over * 0.8, eave: C.low.eave, rise: C.low.rise, crest: 0, curl: 0.18 },
    // (Its east end into the high east wall, eave and drips dying into it, eastend_2014_h15_z45: no end hanging out.)
    { what: '门厅屋面', u0: C.low.u1, u1: C.roofEnd, wf: F - C.roof.over, wb: B + C.roof.over, eave: E, rise: C.roof.rise, crest: C.roof.crest, curl: C.roof.curl, pieces: C.crests },
    { what: '轿厅屋面', u0: R.u0 - 0.35, u1: R.u1 + 0.35, wf: R.w0 - 0.5, wb: R.w1 + 0.5, eave: R.eave, rise: R.rise, crest: C.roof.crest + 0.06, curl: C.roof.curl },
  ];
  // The paving before the door: its south edge a hand in from the lane's, to the row's front.
  const e0 = p.laneEdge(C.plaza.u0), e1 = p.laneEdge(C.plaza.u1);
  const plaza: [number, number][] = [[C.plaza.u0, (Number.isFinite(e0) ? e0 : 0) + 0.05], [C.plaza.u1, (Number.isFinite(e1) ? e1 : 0) + 0.05], [C.plaza.u1, F], [C.plaza.u0, F]];
  return { boxes, roofs, plaza, archW0: w0 };
}

/** The top of a roof's ridge crest over w = its ridge (eave + rise + crest), and where its ridge is (w). */
export function wsCrestTop(r: WsRoof): { w: number; v: number } {
  return { w: (r.wf + r.wb) / 2, v: r.eave + r.rise + r.crest };
}

/**
 * How far the rear hall's crest stands over the line from an eye in the lane (WS.sight) across the gate hall's crest,
 * for each eye height (m; less than WS.sight.clear: hidden behind the gate's ridge from the lane, ws-clear).
 */
export function wsRearShows(C: WsSizes = WS): number[] {
  const front = { w: (C.front - C.roof.over + C.back + C.roof.over) / 2, v: C.eave + C.roof.rise + C.roof.crest + Math.max(...C.crests.map((c) => c[2])) + C.roof.curl * 0.5 };
  const R = C.rear, rear = { w: (R.w0 + R.w1) / 2, v: R.eave + R.rise + C.roof.crest + 0.06 };
  return C.sight.eyes.map((eye) => rear.v - (eye + ((front.v - eye) * (rear.w - C.sight.w)) / (front.w - C.sight.w)));
}

/** The north door's boxes in its frame (u west, w south): the wall either side of the door, the return south. */
export function wsNorthParts(n: NonNullable<WsPlan['north']>, C = WS_NORTH): WsBox[] {
  const d = C.door, out: WsBox[] = [];
  out.push({ what: '北门墙西', u0: d.half + d.frame, u1: n.west, w0: 0, w1: C.thick, v0: -0.05, v1: C.top, solid: true });
  out.push({ what: '北门墙东', u0: n.east, u1: -d.half - d.frame, w0: 0, w1: C.thick, v0: -0.05, v1: C.top, solid: true });
  out.push({ what: '北门门头', u0: -d.half - d.frame, u1: d.half + d.frame, w0: 0, w1: C.thick, v0: d.h + d.frame, v1: C.top, solid: false });
  out.push({ what: '北门东接墙', u0: n.east, u1: n.east + C.thick, w0: C.thick, w1: n.back, v0: -0.05, v1: 3.0, solid: true });
  return out;
}

/** Map ring of a box's footprint (u0..u1 × w0..w1) in frame f. */
export function wsRing(f: Frame, b: { u0: number; u1: number; w0: number; w1: number }): number[] {
  return [...at(f, b.u0, b.w0), ...at(f, b.u1, b.w0), ...at(f, b.u1, b.w1), ...at(f, b.u0, b.w1)];
}

/** Every footprint of the row, the north door, the greens and the paving as map rings (ws-clear, wangshiClear). */
export function wangshiRings(world: WorldData): { what: string; ring: number[]; solid: boolean }[] {
  const p = wangshiPlan(world);
  if (!p) return [];
  const { boxes, plaza } = wsParts(p);
  const out = boxes.map((b) => ({ what: b.what, ring: wsRing(p.f, b), solid: b.solid }));
  out.push({ what: '门前地坪', ring: plaza.flatMap(([u, w]) => at(p.f, u, w)), solid: false });
  const S = WS.step;
  out.push({ what: '门前石台', ring: wsRing(p.f, { u0: S.u0, u1: S.u1, w0: S.w0, w1: WS.front + WS.door.recess }), solid: false });
  out.push({ what: '绿篱', ring: wsRing(p.f, WS.hedge), solid: true });
  for (const [u, w, r] of WS.cycads) out.push({ what: '苏铁', ring: wsRing(p.f, { u0: u - r * 0.5, u1: u + r * 0.5, w0: w - r * 0.5, w1: w + r * 0.5 }), solid: false });
  if (p.north) for (const b of wsNorthParts(p.north)) out.push({ what: b.what, ring: wsRing(p.north.f, b), solid: b.solid });
  return out;
}

/**
 * What the new parts reach out over, as map rings (ws-clear: none on another house): the roofs' and copings' reach,
 * the upturned coping ends, the lamps, the office's walls and roof (B249).
 */
export function wangshiReach(world: WorldData, C: WsSizes = WS): { what: string; ring: number[] }[] {
  const p = wangshiPlan(world);
  if (!p) return [];
  const { roofs } = wsParts(p, C), out: { what: string; ring: number[] }[] = [];
  for (const r of roofs) out.push({ what: r.what, ring: wsRing(p.f, { u0: r.u0, u1: r.u1, w0: r.wf, w1: r.wb }) });
  const g = wsArchGrass(p, C);
  out.push({ what: '门洞西草地', ring: wsRing(p.f, g) });
  // The high wall's coping ends turned up and out (wangshi's coping tips: GABLE_TIP past either end).
  const G = C.gable;
  out.push({ what: '东山墙压顶翘头', ring: wsRing(p.f, { u0: G.u1, u1: G.u1 + GABLE_TIP, w0: C.front - 0.1, w1: C.front + 0.52 }) });
  for (const [x, y, a] of p.lamps) { const ex = x + Math.cos(a) * 0.6, ey = y + Math.sin(a) * 0.6; out.push({ what: '巷边路灯', ring: [x - 0.12, y - 0.12, x + 0.12, y - 0.12, x + 0.12, y + 0.12, x - 0.12, y + 0.12, ex, ey] }); }
  if (p.office) { const o = p.office, O = WS_OFFICE; out.push({ what: '管理处北檐', ring: wsRing(o.f, { u0: o.u0 - 0.2, u1: o.u1 + 0.2, w0: o.w1, w1: o.w1 + O.over + 0.3 }) }); out.push({ what: '管理处披檐', ring: wsRing(o.f, { u0: o.u1 - O.pent.to, u1: o.u1 - O.pent.from, w0: o.w1, w1: o.w1 + O.pent.out }) }); }
  return out;
}
/**
 * The grass seen through the tablet wall's opening, south of the walk west of it (arch_2014_h215_x918): the open ground
 * there from the walk's edge 4 m south, from the tablet wall as far west as one sees through it (ws-clear: on no house).
 */
export function wsArchGrass(p: WsPlan, C: WsSizes = WS): { u0: number; u1: number; w0: number; w1: number } {
  const A = C.arch, am = p.arch.mid;
  return { u0: p.arch.u - 11, u1: p.arch.u - A.thick / 2 - 0.05, w0: am - 2.3 - 4, w1: am - 2.3 };
}
/** The grass west of the tablet wall as a map ring, for the town's standing grass (greenBelts fringes, lawnTufts; B250). */
export function wangshiLawns(world: WorldData): { p: number[] }[] {
  const p = wangshiPlan(world);
  return p ? [{ p: wsRing(p.f, wsArchGrass(p)) }] : [];
}

/**
 * 阔家头巷's walk west of the tablet wall (k 3 pieces whose middle lies between the wall and 45 m west of it): a quiet
 * square-slab path between a lawn and a wall (arch_2014_h215_x918), so drawn without the pedestrian streets' dark
 * edge courses and cross bands (pavedStreets) and given a fraction of a pedestrian street's people (crowd busy.road;
 * B250). Road indices.
 */
export function wangshiWalkRoads(world: WorldData): Set<number> {
  const out = new Set<number>(), p = wangshiPlan(world);
  if (!p) return out;
  world.roads.forEach((r, i) => {
    if (r.k !== 3 || world.names[r.n] !== '阔家头巷') return;
    const L = r.p.length;
    const [u] = uwOf(p.f, (r.p[0] + r.p[L - 2]) / 2, (r.p[1] + r.p[L - 1]) / 2);
    if (u < p.arch.u && u > p.arch.u - 45) out.add(i);
  });
  return out;
}
/** A walk piece's share of people against an ordinary pedestrian street's (crowd.ts takes k 3 at 7 a metre, a lane at 1). */
export const WS_WALK_QUIET = 0.1;

/**
 * The faint grey-black water stains on the tablet wall (arch_2014_h250_x918, arch_2014_h285_z45): on both faces, either
 * side of the opening and along the foot, over the plinth up to under the 枋子. One rect per face per side of the
 * opening, in the gate's frame: u the face (its plane), w0–w1 along it, v0–v1, `facing` the face's way along u. The
 * gate hall's walls keep clean (ws-clear: every stain on a tablet-wall face).
 */
export function wsStains(p: WsPlan, C: WsSizes = WS): { u: number; w0: number; w1: number; v0: number; v1: number; facing: 1 | -1; near: 0 | 1 }[] {
  const A = C.arch, au = p.arch.u, mid = p.arch.mid, out: ReturnType<typeof wsStains> = [];
  for (const facing of [1, -1] as const) {
    const u = au + facing * (A.thick / 2 + 0.006);
    // (`near`: which end of the rect the opening is at, 0 its w0 end, 1 its w1 end: the stains run thickest there.)
    out.push({ u, w0: p.arch.w0 + 0.02, w1: mid - A.half - 0.01, v0: 0.4, v1: A.top - 0.32, facing, near: 1 });
    out.push({ u, w0: mid + A.half + 0.01, w1: A.w1 - 0.02, v0: 0.4, v1: A.top - 0.32, facing, near: 0 });
  }
  return out;
}

/** How far the high east wall's coping ends sweep out past the wall (m). */
export const GABLE_TIP = 0.32;

/** The buildings drawn here instead of by the town (the office). */
export function wangshiReplaced(world: WorldData): number[] {
  const o = wangshiPlan(world)?.office;
  return o ? [o.i] : [];
}

/** The lamps on 阔家头巷's south side (main.ts and nodeWorld.ts put them in world.lamps: canglang.ts addGardenLamps). */
export function wangshiLamps(world: WorldData): [number, number, number][] {
  return wangshiPlan(world)?.lamps ?? [];
}

/** The paving's and the platform's heights for Terrain.setPads (people stand on them, not in them). */
export function wangshiPads(world: WorldData): { ring: number[]; y: number }[] {
  const p = wangshiPlan(world);
  if (!p) return [];
  const { plaza } = wsParts(p), S = WS.step;
  return [
    { ring: plaza.flatMap(([u, w]) => at(p.f, u, w)), y: WS.plaza.y },
    { ring: wsRing(p.f, { u0: S.u0, u1: S.u1, w0: S.w0, w1: WS.front + WS.door.recess }), y: S.y },
  ];
}

const inRing = (r: number[], x: number, y: number) => {
  let ins = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
};
const segD = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
};
/** Distance from (x, y) to a ring (0 inside). */
export function wsRingD(r: number[], x: number, y: number): number {
  if (inRing(r, x, y)) return 0;
  let d = Infinity;
  for (let k = 0; k < r.length; k += 2) d = Math.min(d, segD(x, y, r[k], r[k + 1], r[(k + 2) % r.length], r[(k + 3) % r.length]));
  return d;
}

/**
 * Takes out of the map what stands where the row, its paving, its greens and the north door now are: trees, lamps,
 * poles, the estates' fittings, parked vehicles (the town's trees left a hand off a wall, people and cars round them).
 * Before anything draws them or makes them solid (main.ts, nodeWorld.ts). Returns how many of each it took (ws-clear
 * checks that nothing it took stood outside those footprints).
 */
export function wangshiClear(world: WorldData): Record<string, [number, number][]> {
  const rings = wangshiRings(world).map((r) => r.ring);
  const taken: Record<string, [number, number][]> = { trees: [], lamps: [], poles: [], amenities: [], vehicles: [] };
  if (!rings.length) return taken;
  const inside = (x: number, y: number, pad: number) => rings.some((r) => wsRingD(r, x, y) < pad);
  const cut = (list: number[] | undefined, stride: number, pad: number, key: string) => {
    if (!list) return;
    for (let i = list.length - stride; i >= 0; i -= stride) if (inside(list[i], list[i + 1], pad)) { taken[key].push([list[i], list[i + 1]]); list.splice(i, stride); }
  };
  cut(world.trees, TREE_STRIDE, 0.6, 'trees');
  cut(world.lamps, 3, 0.3, 'lamps');
  cut(world.poles, POLE_STRIDE, 0.3, 'poles');
  cut(world.amenities, AMENITY_STRIDE, 0.3, 'amenities');
  cut(world.vehicles, 5, 1.2, 'vehicles');
  const fresh = wangshiFreshHouse(world);
  if (fresh >= 0) { const h = world.buildings[fresh]; h.nw = 1; h.ww = 1; h.bw = 1; delete h.od; delete h.vc; delete h.cm; }
  clearedCache.set(world, taken);
  return taken;
}
const clearedCache = new WeakMap<WorldData, Record<string, [number, number][]>>();
/**
 * The house east of the north door along 网师巷 (an infill house, drawn as an empty old house in old wear): in reality the
 * garden's wall there, clean whitewash, blank (north_2014_h180_x915, B249). wangshiClear gives it a fresh coat (nw, ww), no
 * windows or doors on the lane (bw), no wear, not empty. Its index, or −1.
 */
export function wangshiFreshHouse(world: WorldData): number {
  const p = wangshiPlan(world), n = p?.north;
  if (!n) return -1;
  // (Its north face along 网师巷 about where the north door's return meets the garden wall, east of it: w ≈ n.back.)
  const [x, y] = at(n.f, n.east - 5, n.back);
  let best = -1, bd = 2.5;
  world.buildings.forEach((b, i) => { if (i === p.office?.i) return; const d = wsRingD(b.p, x, y); if (d < bd) { bd = d; best = i; } });
  return best;
}

/** What wangshiClear took from this world (empty if it hasn't run). */
export function wangshiCleared(world: WorldData): Record<string, [number, number][]> {
  return clearedCache.get(world) ?? {};
}

/**
 * What is wrong with the sizes themselves (ws-clear; its self-test hands it a bad copy): the ridge's curled ends long
 * spikes (more than 0.45 m over the ridge, the old gate's 0.75 m horns), the high east wall not a metre over the eave,
 * the recess not about a metre deep, the plaza not reaching in before the door, the row's front on the lane.
 */
export function wsSizeFaults(C: WsSizes = WS): string[] {
  const out: string[] = [];
  if (C.roof.curl > 0.45) out.push(`屋脊两头翘起 ${C.roof.curl.toFixed(2)} m（要不过 0.45 m，不是细长尖角）`);
  const over = C.gable.top - C.eave;
  if (over < 0.7 || over > 1.4) out.push(`东山墙高出檐口 ${over.toFixed(2)} m（要约 1 m）`);
  if (C.door.recess < 0.7 || C.door.recess > 1.3) out.push(`门斗凹进 ${C.door.recess.toFixed(2)} m（要约 1 m）`);
  if (C.front < 1.2) out.push(`门厅前沿只让进 ${C.front.toFixed(2)} m，门前没有地坪`);
  if (C.back - C.front < 2.5) out.push(`门厅进深只有 ${(C.back - C.front).toFixed(2)} m`);
  // (B249) The ridge in stepped pieces with cock's heads; the rear hall's ridge over it from the lane; the palms off the
  // drum stones; the lanterns clear of the couplets; the hall roof into the high wall.
  if (C.crests.length < 3) out.push(`门厅屋脊只有 ${C.crests.length} 段（要分段）`);
  else if (new Set(C.crests.map((c) => c[2])).size < 3) out.push('门厅屋脊各段一样高（要一段段跌落）');
  for (let i = 0; i + 1 < C.crests.length; i++) if (C.crests[i + 1][0] - C.crests[i][1] < 0.1) out.push(`屋脊第 ${i + 1}、${i + 2} 段之间没有小柱的位置`);
  if (C.roof.curl < 0.3) out.push(`屋脊哺鸡头只翘 ${C.roof.curl.toFixed(2)} m（要像鸡头翘起）`);
  wsRearShows(C).forEach((d, i) => { if (d < C.sight.clear) out.push(`从巷里 ${C.sight.eyes[i]} m 眼高看不见后进屋脊（高出视线 ${d.toFixed(2)} m，要 ${C.sight.clear} m）`); });
  const wd = C.front + C.door.recess - C.drum.back;
  for (const [u, w, len] of C.cycads) for (const sg of [-1, 1]) {
    const gap = Math.hypot(u - sg * C.drum.u, w - wd) - C.drum.r;
    if (gap < len * C.frondReach + 0.05) out.push(`苏铁 (${u},${w}) 的叶伸到抱鼓石（离 ${gap.toFixed(2)} m，叶长 ${(len * C.frondReach).toFixed(2)} m）`);
  }
  if (Math.abs(C.lanterns.u - C.couplets.u) < C.couplets.width / 2 + C.lanterns.r + 0.05) out.push('灯笼挂在对联正前面');
  if (C.couplets.u + C.couplets.width / 2 > C.door.half) out.push('对联不在门扇上');
  if (C.roofEnd - C.gable.u0 > 0.05) out.push(`门厅屋面伸过东高墙 ${(C.roofEnd - C.gable.u0).toFixed(2)} m（要收进墙里）`);
  return out;
}
