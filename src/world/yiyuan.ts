import * as THREE from 'three';
import type { WorldData } from './types';
import { MeshBuilder, v3, type Surface } from './meshBuilder';
import { FACADE_LAYOUT, Facade } from './facadeAtlas';
import { PAVEMENT_TOP } from './surfaceLevels';

// 怡园 (二级地标, landmarks.md「二级清单：怡园」12-10, ISSUES B246): its one street front, on 人民路's west side, as 百度全景
// shows it (2022-09, 2022-11; the board, the stele and the number plate 2016-03; data/cache/landmarks/yy/pano/):
//
// - the long wall (D6 人民路 39, a 现实表 漏窗墙 row; gardenWalls): clean whitewash over a grey plinth, a light grey brick
//   beam (枋子) under a coping of small grey tiles with a row of drip tiles, square lattice windows in light grey stone
//   frames, each lattice its own, as far apart as the real seven (wall_2022-09_h247_z50, _h255_z25_coping); round its
//   south end the coping turns the corner west (south_2016_h300).
// - the gate house (scenicGates.ts yiyuan(), its sizes here): a white block a metre over the wall, only a tiled eave seen
//   from the street with curled ridge ends, the 枋子 under it, an open door in a stone frame, the board 怡園 over it, the
//   black stele 怡園 to its left, the blue-framed garden picture to its right (gate_2022-11_h270_z35, gate_2016_h283_z30).
//   The generator's house for the row (D6 人民路 40, a one-storey pitched house: the row is the gate house) is not drawn
//   and not solid: the gate house stands in its place.
// - north of the gate house (north_2022-09_h222_z22, _h232_z45): it steps back to a wall as high as the long one with two
//   lattice windows, its coping turning west at the far end; before it a little yard behind a black iron fence.
// - before the gate house's north half, along the kerb, a hedge with a green iron rail (gate_2022-11_h270_z35, the belt
//   between the slip road and the main road there; the compact map's pavement meets the carriageway).
//
// In the gate's frame (scenicGates.ts): u along 人民路 to the north (right as seen from the street), w into the garden.

const YIYUAN_KIND = 8; // SCENIC.YIYUAN (scenicGates.ts; not imported: that file draws the gate house from here)
const G = PAVEMENT_TOP;

/** Sizes (m), heights over the ground (the pavement stands G over it). */
export const YY = {
  /** The gate house: its north end (its south end is where the long wall stops), depth, body, 枋子, eave's reach and rise. */
  house: { north: 4.5, depth: 4.0, body: G + 3.4, fang: 0.45, out: 0.62, rise: 0.42 },
  /** The long wall and the north wall: body, 枋子, coping's rise, plinth; thickness. */
  wall: { body: G + 2.62, fang: 0.3, rise: 0.36, plinth: G + 0.38, thick: 0.32 },
  /**
   * Lattice windows: side, sill, stone frame, spacing. As the real ones (wall_2016_h270_z60, wall_2022-09_h247_z50): one
   * middle to the next 0.94 of the white between the plinth and the 枋子 (2.24 m here), each window with its frame about
   * half that, so a window's width of white between two; their tops a little under the 枋子 (B246 第二批: the first
   * batch's 3.86 m and 0.95 m came out half again too sparse and too big). The last metre by the gate house left plain
   * for the number plate (gate_2016_h270).
   */
  win: { size: 0.85, sill: G + 1.45, frame: 0.1, pitch: 2.1, northClear: 1.0 },
  /** The door (u, half the opening, height), its stone frame. */
  door: { u: 0, half: 0.75, h: G + 2.33, frame: 0.15 },
  plaque: { v: G + 2.63, width: 1.25, height: 0.58 },
  tablet: { u: -2.0, v: G + 1.38, width: 1.0, height: 0.8 },
  picture: { u0: 1.45, u1: 4.2, v0: G + 1.2, v1: G + 3.25 },
  /** North of the gate house: the wall stepped back to w, its windows. */
  yard: { back: 2.0, wins: 2 },
  /** The black iron fence before the yard. */
  fence: { w: 0.1, h: G + 1.1, post: 1.8 },
  /** Along the kerb: the hedge (its width, height), the green rail behind it (gap, height), from u0 to u1. */
  kerb: { u0: 1.0, u1: 8.0, hedge: 0.55, hedgeH: G + 0.7, gap: 0.12, railH: G + 0.95 },
  /** The south end's corner: how far the coping turns west. */
  turn: 1.5,
} as const;

const CLEAN = new THREE.Color('#efede7');
const PLINTH = new THREE.Color('#8f8e89');
const FANG = new THREE.Color('#b9b6ae');
const FRAME = new THREE.Color('#c6c2b8');
const REVEAL = new THREE.Color('#d6d3ca');
const TILE = new THREE.Color('#ffffff');
const RIDGE = new THREE.Color('#2e3135');
const UNDER = new THREE.Color('#5a524a');
const HEDGE = new THREE.Color('#355423');
const HEDGE_TOP = new THREE.Color('#47702c');
const RAIL = new THREE.Color('#2f5a3e');
const IRON = new THREE.Color('#1e1f21');
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const ROOF_BAY = FACADE_LAYOUT[Facade.Roof].bay;

export interface Frame { ox: number; oy: number; ux: number; uy: number }
export const P = (f: Frame, u: number, w: number, v: number) => v3(f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w, v);
const at = (f: Frame, u: number, w: number): [number, number] => [f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w];
const uwOf = (f: Frame, x: number, y: number): [number, number] => { const dx = x - f.ox, dy = y - f.oy; return [dx * f.ux + dy * f.uy, -dx * f.uy + dy * f.ux]; };
const dirOf = (f: Frame, du: number, dw: number, dv = 0) => v3(f.ux * du - f.uy * dw, f.uy * du + f.ux * dw, dv).normalize();

export interface YiyuanPlan {
  /** The gate's frame. */
  f: Frame;
  /** u of the gate house's south end (where the long wall stops) and north end. */
  south: number; north: number;
  /** u of the north yard's far end, w its wall turns back to. */
  yardEnd: number; yardBack: number;
  /** w of the kerb before the gate house (the carriageway's edge). */
  kerb: number;
  /** The gardenWalls runs drawn here (the long wall), and the long wall's street face's w by the gate. */
  wallRuns: Set<number>; face: number;
  /** D6 人民路 40's house: the gate house stands in its place (not drawn, not solid). */
  house: number;
}

const plans = new WeakMap<WorldData, YiyuanPlan | null>();

/** Where 怡园's pieces go, from the gate's record, the long wall's run and the 现实表 house; null with no gate. */
export function yiyuanPlan(world: WorldData): YiyuanPlan | null {
  if (plans.has(world)) return plans.get(world)!;
  let plan: YiyuanPlan | null = null;
  const g = world.scenicGates ?? [];
  for (let i = 0; i + 6 < g.length; i += 7) {
    if (g[i + 3] !== YIYUAN_KIND) continue;
    const f: Frame = { ox: g[i], oy: g[i + 1], ux: Math.cos(g[i + 2]), uy: Math.sin(g[i + 2]) };
    // The long wall: the runs along the gate's front line south of it.
    const wallRuns = new Set<number>();
    let south = -Infinity, face = -YY.wall.thick / 2;
    (world.gardenWalls ?? []).forEach((w, wi) => {
      if (w.length < 4) return;
      const pts: [number, number][] = [];
      for (let k = 0; k + 1 < w.length; k += 2) pts.push(uwOf(f, w[k], w[k + 1]));
      if (!pts.every(([u, ww]) => u < 0.5 && u > -45 && Math.abs(ww) < 1.2)) return;
      wallRuns.add(wi);
      for (const [u, ww] of pts) if (u > south) { south = u; face = ww - YY.wall.thick / 2; }
    });
    south = Number.isFinite(south) ? Math.min(-YY.house.north, Math.max(-6.5, south)) : -YY.house.north;
    // The 现实表 house of the gate's row.
    const house = world.buildings.findIndex((b) => b.tc === 'D6' && b.tr === '人民路:40');
    let yardEnd = 11, yardBack = 5.5;
    if (house >= 0) {
      const ring = world.buildings[house].p, us: number[] = [], ws: number[] = [];
      for (let k = 0; k + 1 < ring.length; k += 2) { const [u, w] = uwOf(f, ring[k], ring[k + 1]); us.push(u); ws.push(w); }
      yardEnd = Math.max(...us);
      yardBack = Math.max(...ws);
    }
    // (Short of the next house north, 卡萨帝: the walls' copings clear of it.)
    const houseEnd = yardEnd;
    world.buildings.forEach((b, bi) => {
      if (bi === house) return;
      for (let k = 0; k + 1 < b.p.length; k += 2) { const [u, w] = uwOf(f, b.p[k], b.p[k + 1]); if (w > -0.5 && w < yardBack && u > houseEnd - 1 && u < yardEnd + 0.5) yardEnd = Math.min(yardEnd, u - 0.5); }
    });
    // The kerb: 人民路's carriageway edge on the gate's side, nearest the gate.
    let kerb = -3.9, best = Infinity;
    const rm = world.names.indexOf('人民路');
    for (const r of world.roads) {
      if (r.n !== rm) continue;
      for (let k = 0; k + 3 < r.p.length; k += 2) {
        const [ax, ay, bx, by] = r.p.slice(k, k + 4), dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((f.ox - ax) * dx + (f.oy - ay) * dy) / L)), cx = ax + dx * t, cy = ay + dy * t, d = Math.hypot(cx - f.ox, cy - f.oy);
        if (d < best) { best = d; kerb = uwOf(f, cx, cy)[1] + r.w / 2; }
      }
    }
    plan = { f, south, north: YY.house.north, yardEnd, yardBack: Math.min(yardBack, 6), kerb, wallRuns, face, house };
    break;
  }
  plans.set(world, plan);
  return plan;
}

/** The gardenWalls runs drawn here instead of by gardenWalls.ts (the long wall). */
export function yiyuanWallRuns(world: WorldData): Set<number> {
  return yiyuanPlan(world)?.wallRuns ?? new Set();
}

/**
 * Another garden wall's run with an end butting on the long wall from the garden side (the inner wall gw88 at y −106):
 * that end pulled back to the long wall's garden face, so its body, its coping and the coping's end cap stay behind the
 * long wall and never poke through to the street, where they cut the long wall's coping with a black wedge
 * (b1-proof/yy-pf-windows; the real coping runs unbroken, wall_2022-09_h255_z25_coping, B246 第二批). The run itself if
 * nothing is trimmed.
 */
export function yiyuanTrim(world: WorldData, w: number[]): number[] {
  const p = yiyuanPlan(world);
  if (!p || w.length < 4) return w;
  const segs = longSegments(world, p);
  let out = w;
  for (const end of [0, w.length - 2]) {
    const nb = end === 0 ? 2 : w.length - 4;
    for (const g of segs) {
      const s = (x: number, y: number) => (x - g.ax) * g.nx + (y - g.ay) * g.ny, a = (x: number, y: number) => (x - g.ax) * g.dx + (y - g.ay) * g.dy;
      const sp = s(w[end], w[end + 1]), sq = s(w[nb], w[nb + 1]), ap = a(w[end], w[end + 1]);
      if (Math.abs(sp) > TRIM_REACH || sq <= sp + 0.3 || ap < -0.3 || ap > g.len + 0.3) continue;
      // Along the run's last piece to where it meets the garden face.
      const want = YY.wall.thick / 2 + 0.01, t = (want - sq) / (sp - sq);
      if (t >= 1) continue;
      if (out === w) out = [...w];
      out[end] = w[nb] + (w[end] - w[nb]) * t;
      out[end + 1] = w[nb + 1] + (w[end + 1] - w[nb + 1]) * t;
      break;
    }
  }
  return out;
}
/** How near the long wall's middle line an end must be to count as butting on it. */
const TRIM_REACH = 0.6;

/** The long wall's straight pieces: start, direction, length, the normal towards the garden. */
export function longSegments(world: WorldData, p: YiyuanPlan): { ax: number; ay: number; dx: number; dy: number; len: number; nx: number; ny: number }[] {
  const out: { ax: number; ay: number; dx: number; dy: number; len: number; nx: number; ny: number }[] = [];
  for (const wi of p.wallRuns) {
    const w = world.gardenWalls![wi];
    for (let k = 0; k + 3 < w.length; k += 2) {
      const ax = w[k], ay = w[k + 1], len = Math.hypot(w[k + 2] - ax, w[k + 3] - ay);
      if (len < 0.05) continue;
      const dx = (w[k + 2] - ax) / len, dy = (w[k + 3] - ay) / len, sg = Math.sign(-dy * -p.f.uy + dx * p.f.ux) || 1;
      out.push({ ax, ay, dx, dy, len, nx: -dy * sg, ny: dx * sg });
    }
  }
  return out;
}

/** The building not drawn and not solid: the gate house stands in its place. -1: none. */
export function yiyuanHouse(world: WorldData): number {
  return yiyuanPlan(world)?.house ?? -1;
}

/** One straight piece of wall: its frame (u along it), length, which side is the street (−1: −w), its windows (middles). */
export interface WallPiece {
  /** long: the 现实表 row's wall (solid already, a garden wall); corner: its south end turning west; yard, yardTurn: north of the gate house. */
  kind: 'long' | 'corner' | 'yard' | 'yardTurn';
  f: Frame; len: number; street: number; wins: number[]; capStart: boolean; capEnd: boolean; pattern: number;
  /** A square post at its start (the outside of a corner). */
  post?: boolean;
}

/** The long wall's pieces, its corner's, and the north yard's walls, as drawn. */
export function yiyuanWalls(world: WorldData): WallPiece[] {
  const p = yiyuanPlan(world);
  if (!p) return [];
  const out: WallPiece[] = [];
  let pattern = 0;
  // The long wall, south to north: windows over its whole length, the real spacing.
  for (const wi of [...p.wallRuns].sort((a, b) => a - b)) {
    const w = world.gardenWalls![wi];
    let pts: [number, number][] = [];
    for (let k = 0; k + 1 < w.length; k += 2) pts.push([w[k], w[k + 1]]);
    if (uwOf(p.f, ...pts[0])[0] > uwOf(p.f, ...pts.at(-1)!)[0]) pts = pts.reverse();
    let total = 0;
    for (let k = 1; k < pts.length; k++) total += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    const usable = total - YY.win.northClear, n = Math.max(1, Math.round(usable / YY.win.pitch)), step = usable / n;
    let s0 = 0;
    for (let k = 1; k < pts.length; k++) {
      const [ax, ay] = pts[k - 1], [bx, by] = pts[k], len = Math.hypot(bx - ax, by - ay);
      if (len < 0.05) continue;
      const f: Frame = { ox: ax, oy: ay, ux: (bx - ax) / len, uy: (by - ay) / len };
      // The street on the side the gate's frame calls −w.
      const street = Math.sign(dirOf(f, 0, 1).x * dirOf(p.f, 0, 1).x + dirOf(f, 0, 1).z * dirOf(p.f, 0, 1).z) || 1;
      const wins: number[] = [];
      for (let i = 0; i < n; i++) { const c = (i + 0.5) * step - s0; if (c - YY.win.size / 2 - YY.win.frame > 0.1 && c + YY.win.size / 2 + YY.win.frame < len - 0.1) wins.push(c); }
      out.push({ kind: 'long', f, len, street: -street, wins, capStart: false, capEnd: false, pattern });
      pattern += wins.length;
      s0 += len;
      // Round the south end, the coping turns west: a short return (short of 联通楼).
      if (k === 1) {
        const back: Frame = { ox: ax, oy: ay, ux: dirOf(p.f, 0, 1).x, uy: -dirOf(p.f, 0, 1).z };
        let reach = YY.turn;
        for (let t = 0.3; t <= YY.turn; t += 0.1) {
          const q = at(back, t, 0);
          if (world.buildings.some((b, bi) => bi !== p.house && pointInRing(b.p, q[0], q[1], 0.25))) { reach = t - 0.3; break; }
        }
        if (reach > 0.4) out.push({ kind: 'corner', f: back, len: reach, street: 1, wins: [], capStart: false, capEnd: true, pattern: 0, post: true });
      }
    }
  }
  // North of the gate house: the stepped-back wall with two windows, its coping turning west at the yard's end.
  const f = p.f, N = p.north, E = p.yardEnd, B = YY.yard.back;
  if (E - N > 2) {
    const along: Frame = { ox: at(f, N, B)[0], oy: at(f, N, B)[1], ux: f.ux, uy: f.uy };
    const L = E - N;
    out.push({ kind: 'yard', f: along, len: L, street: -1, wins: Array.from({ length: YY.yard.wins }, (_, i) => (L * (i + 1)) / (YY.yard.wins + 1)), capStart: false, capEnd: false, pattern });
    pattern += YY.yard.wins;
    const west: Frame = { ox: at(f, E, B)[0], oy: at(f, E, B)[1], ux: dirOf(f, 0, 1).x, uy: -dirOf(f, 0, 1).z };
    if (p.yardBack - B > 0.6) out.push({ kind: 'yardTurn', f: west, len: p.yardBack - B, street: -1, wins: [], capStart: false, capEnd: true, pattern: 0, post: true });
    // (No low wall across the yard's north end: the yard ends at 卡萨帝's side, north_2022-09_h232_z45. Its coping had stood
    // over the fence's end like a little black board in the air, b1-after/yy-north, B246 第二批.)
  }
  return out;
}

/** Whether (x, y) is inside a map ring or within `pad` of it. */
function pointInRing(p: number[], x: number, y: number, pad = 0): boolean {
  let ins = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  if (ins || pad <= 0) return ins;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const dx = p[i] - p[j], dy = p[i + 1] - p[j + 1], L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - p[j]) * dx + (y - p[j + 1]) * dy) / L));
    if (Math.hypot(p[j] + dx * t - x, p[j + 1] + dy * t - y) < pad) return true;
  }
  return false;
}

/** A piece's footprint (map ring), its coping's reach included. */
export function pieceRing(q: WallPiece): number[] {
  const o = YY.wall.thick / 2 + 0.2;
  return [...at(q.f, 0, -o), ...at(q.f, q.len, -o), ...at(q.f, q.len, o), ...at(q.f, 0, o)];
}

/** The rings of what stands on the ground here (for the checks): name, map ring. */
export function yiyuanRings(world: WorldData): { name: string; ring: number[]; own?: number }[] {
  const p = yiyuanPlan(world);
  if (!p) return [];
  const f = p.f, R = (u0: number, u1: number, w0: number, w1: number) => [...at(f, u0, w0), ...at(f, u1, w0), ...at(f, u1, w1), ...at(f, u0, w1)];
  const out: { name: string; ring: number[]; own?: number }[] = yiyuanWalls(world).map((q, i) => ({ name: i === 0 ? '长墙' : `墙${i}`, ring: pieceRing(q) }));
  out.push({ name: '门屋', ring: R(p.south, p.north, -YY.house.out + 0.225, YY.house.depth) });
  const k = kerbStrip(p);
  if (k) {
    out.push({ name: '绿篱', ring: R(k.u0, k.u1, k.hedge0, k.hedge1) });
    out.push({ name: '绿铁栏', ring: R(k.u0, k.u1, k.rail - 0.04, k.rail + 0.04) });
  }
  if (p.yardEnd - p.north > 2) out.push({ name: '黑铁花栏', ring: R(p.north + 0.05, p.yardEnd - 0.05, YY.fence.w - 0.04, YY.fence.w + 0.04) });
  const c = casarte(world);
  if (c) {
    const Rc = (u0: number, u1: number, w0: number, w1: number) => [...at(c.f, u0, w0), ...at(c.f, u1, w0), ...at(c.f, u1, w1), ...at(c.f, u0, w1)];
    out.push({ name: '卡萨帝招牌带', ring: Rc(0, c.len, -CASARTE.band.out, 0), own: c.house });
    out.push({ name: '卡萨帝招牌带北面', ring: Rc(c.len, c.len + CASARTE.band.out, -CASARTE.band.out, c.depth), own: c.house });
    out.push({ name: '卡萨帝三楼', ring: Rc(c.top.u0 - c.top.eave, c.top.u1 + c.top.eave, c.top.w0 - c.top.eave, c.top.w1 + c.top.eave), own: c.house });
  }
  return out;
}

// ---------- 卡萨帝 (the next house north, D6 人民路 41) ----------
//
// A modern block (oblique_N_2022-11_h220 right, north_2022-09_h232_z45 right half, across_2022-09_h260 right; B246 第二批):
// two storeys clad in pale stone slabs under a big-eaved pitched roof (the 现实表 row: 2 层 坡 石材米), a third storey set
// back on top with its own pitched roof, and between the ground floor's big glass and the first floor a deep grey sign
// band the length of its front, round the corner onto 嘉馀坊, its name in white (a pun, never the real one, B226). The
// table can't say the set-back storey or the band: they are drawn here, and the shop boards the generator hung on the
// house (where the band is) are taken down (yiyuanClearNeighbour).

export const CASARTE = {
  /** The sign band: how far out, from and to (m over the ground), its name. */
  band: { out: 0.14, v0: 3.35, v1: 4.3, name: 'KASADI 卡飒迪' },
  /** The set-back third storey: in from the ends and from the front, its height, the roof's eave reach and rise. */
  top: { end: 0.9, back: 1.25, rear: 0.2, base: -0.3, height: 2.9, eave: 0.45, rise: 0.75 },
} as const;

export interface Casarte {
  house: number;
  /** Along its street face, south to north; w into the house. */
  f: Frame; len: number; depth: number; h: number;
  top: { u0: number; u1: number; w0: number; w1: number; v0: number; v1: number; eave: number };
}

/** 卡萨帝's house and where its band and its set-back storey go; null if it isn't there. */
export function casarte(world: WorldData): Casarte | null {
  const p = yiyuanPlan(world);
  if (!p) return null;
  const house = world.buildings.findIndex((b) => b.tc === 'D6' && b.tr === '人民路:41');
  if (house < 0) return null;
  const b = world.buildings[house], r = b.p, n = r.length / 2;
  if (n !== 4) return null;
  // The street face: the edge nearest the street (least w in the gate's frame).
  let best = -1, bw = Infinity;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, w = (uwOf(p.f, r[i * 2], r[i * 2 + 1])[1] + uwOf(p.f, r[j * 2], r[j * 2 + 1])[1]) / 2;
    if (w < bw) { bw = w; best = i; }
  }
  let a = best, c = (best + 1) % n;
  if (uwOf(p.f, r[a * 2], r[a * 2 + 1])[0] > uwOf(p.f, r[c * 2], r[c * 2 + 1])[0]) [a, c] = [c, a];
  const ax = r[a * 2], ay = r[a * 2 + 1], len = Math.hypot(r[c * 2] - ax, r[c * 2 + 1] - ay);
  const f: Frame = { ox: ax, oy: ay, ux: (r[c * 2] - ax) / len, uy: (r[c * 2 + 1] - ay) / len };
  // (Its depth: the far corners' w in its own frame; w into the house.)
  let depth = 0;
  for (let i = 0; i < n; i++) depth = Math.max(depth, uwOf(f, r[i * 2], r[i * 2 + 1])[1]);
  const T = CASARTE.top;
  return { house, f, len, depth, h: b.h, top: { u0: T.end, u1: len - T.end, w0: T.back, w1: depth - T.rear, v0: b.h + T.base, v1: b.h + T.base + T.height, eave: T.eave } };
}

/** The shop boards and lightboxes the generator hung on 卡萨帝's house: taken down, the sign band carries its name. Called
 *  before the shops are laid out (main.ts, nodeWorld.ts). */
export function yiyuanClearNeighbour(world: WorldData): void {
  const c = casarte(world);
  if (!c) return;
  const ring = world.buildings[c.house].p, S = world.signs;
  for (let i = S.length - 8; i >= 0; i -= 8) if (pointInRing(ring, S[i], S[i + 1], 0.7) || pointInRing(ring, S[i + 2], S[i + 3], 0.7)) S.splice(i, 8);
}

const CAS_BAND = new THREE.Color('#3b3d40');
const CAS_WALL = new THREE.Color('#e4ded2');
const CAS_GLASS = new THREE.Color('#2e3a44');
const CAS_ROOF = new THREE.Color('#9aa0a6');

function addCasarte(world: WorldData, chunkAt: (x: number, y: number) => MeshBuilder): void {
  const c = casarte(world);
  if (!c) return;
  const { f, len, depth } = c, B = CASARTE.band, b = chunkAt(f.ox, f.oy);
  // The band along the front and round the north corner.
  box(b, f, -B.out, len + B.out, -B.out, 0, B.v0, B.v1, CAS_BAND);
  box(b, f, len, len + B.out, 0, depth, B.v0, B.v1, CAS_BAND);
  // The set-back storey: pale walls, a strip of dark glass along its front, a pitched roof with deep eaves.
  const t = c.top;
  if (t.u1 - t.u0 > 2 && t.w1 - t.w0 > 1) {
    box(b, f, t.u0, t.u1, t.w0, t.w1, t.v0, t.v1, CAS_WALL, false);
    box(b, f, t.u0 + 0.4, t.u1 - 0.4, t.w0 - 0.03, t.w0, t.v0 + 1.1, t.v1 - 0.45, CAS_GLASS, false);
    for (let u = t.u0 + 0.4 + 1.2; u < t.u1 - 0.8; u += 1.2) box(b, f, u - 0.04, u + 0.04, t.w0 - 0.05, t.w0, t.v0 + 1.1, t.v1 - 0.45, CAS_WALL, false);
    const R = CASARTE.top, wm = (t.w0 + t.w1) / 2, u0 = t.u0 - R.eave, u1 = t.u1 + R.eave, ridge = t.v1 + R.rise;
    const slant = Math.hypot(wm - t.w0 + R.eave, R.rise);
    const roof = (): Surface => ({ kind: Facade.Roof, seed: 11, uv: [[u0 / ROOF_BAY, 0], [u1 / ROOF_BAY, 0], [u1 / ROOF_BAY, slant], [u0 / ROOF_BAY, slant]] });
    for (const [we, s] of [[t.w0 - R.eave, -1], [t.w1 + R.eave, 1]] as const) {
      const ve = t.v1 - (R.rise * R.eave) / (wm - t.w0);
      b.quad(P(f, u0, we, ve), P(f, u1, we, ve), P(f, u1, wm, ridge), P(f, u0, wm, ridge), CAS_ROOF, dirOf(f, 0, s).add(UP), roof());
      b.quad(P(f, u1, we, ve), P(f, u0, we, ve), P(f, u0, wm, ve), P(f, u1, wm, ve), UNDER, DOWN);
    }
    for (const [u, s] of [[t.u0, -1], [t.u1, 1]] as const) b.tri(P(f, u, t.w0, t.v1), P(f, u, t.w1, t.v1), P(f, u, wm, ridge - 0.02), CAS_WALL, dirOf(f, s, 0));
    box(b, f, u0, u1, wm - 0.07, wm + 0.07, ridge - 0.03, ridge + 0.09, RIDGE);
  }
}

/** The kerb's hedge and rail across the gate frame's w (the hedge from the kerb in, the rail behind it). */
export function kerbStrip(p: YiyuanPlan): { u0: number; u1: number; hedge0: number; hedge1: number; rail: number } | null {
  if (!(p.kerb < -2.5 && p.kerb > -8)) return null;
  const hedge0 = p.kerb + 0.05, hedge1 = hedge0 + YY.kerb.hedge;
  // (It stops at the gate house's north end, where the yard's black iron fence takes over: end to end, as in
  // oblique_N_2022-11_h220, not two rails side by side on one pavement, B246 第二轮盲看 08/25.)
  return { u0: YY.kerb.u0, u1: Math.min(YY.kerb.u1, p.north), hedge0, hedge1, rail: hedge1 + YY.kerb.gap };
}

/** Solid lines [x0, y0, x1, y1, top] for the walls, the fences and the kerb's rail (people and vehicles stop). */
export function yiyuanColliders(world: WorldData): number[] {
  const p = yiyuanPlan(world);
  if (!p) return [];
  const out: number[] = [];
  for (const q of yiyuanWalls(world)) {
    // (The long wall is a garden wall already: collision.ts.)
    if (q.kind === 'long') continue;
    out.push(...at(q.f, 0, 0), ...at(q.f, q.len, 0), YY.wall.body + YY.wall.fang);
  }
  const f = p.f;
  if (p.yardEnd - p.north > 2) out.push(...at(f, p.north, YY.fence.w), ...at(f, p.yardEnd, YY.fence.w), YY.fence.h);
  const k = kerbStrip(p);
  if (k) out.push(...at(f, k.u0, k.rail), ...at(f, k.u1, k.rail), YY.kerb.railH);
  return out;
}

/** The kerb's hedge, as hedge sides (people stop, vehicles plough through). */
export function yiyuanHedges(world: WorldData): number[] {
  const p = yiyuanPlan(world), k = p && kerbStrip(p);
  if (!p || !k) return [];
  const f = p.f, c = [at(f, k.u0, k.hedge0), at(f, k.u1, k.hedge0), at(f, k.u1, k.hedge1), at(f, k.u0, k.hedge1)], out: number[] = [];
  for (let i = 0; i < 4; i++) out.push(...c[i], ...c[(i + 1) % 4], YY.kerb.hedgeH);
  return out;
}

// ---------- drawing ----------

function box(b: MeshBuilder, f: Frame, u0: number, u1: number, w0: number, w1: number, v0: number, v1: number, c: THREE.Color, top = true): void {
  b.quad(P(f, u0, w0, v0), P(f, u1, w0, v0), P(f, u1, w0, v1), P(f, u0, w0, v1), c, dirOf(f, 0, -1));
  b.quad(P(f, u1, w1, v0), P(f, u0, w1, v0), P(f, u0, w1, v1), P(f, u1, w1, v1), c, dirOf(f, 0, 1));
  b.quad(P(f, u1, w0, v0), P(f, u1, w1, v0), P(f, u1, w1, v1), P(f, u1, w0, v1), c, dirOf(f, 1, 0));
  b.quad(P(f, u0, w1, v0), P(f, u0, w0, v0), P(f, u0, w0, v1), P(f, u0, w1, v1), c, dirOf(f, -1, 0));
  if (top) b.quad(P(f, u0, w0, v1), P(f, u1, w0, v1), P(f, u1, w1, v1), P(f, u0, w1, v1), c, UP);
}

/** A wall's tiled coping over u0..u1 from `eave`, `half` the wall's half thickness: two slopes, the ridge, drip tiles
 *  along the street side's edge, closed ends where `caps`. Exported for the gate house's eave (scenicGates.ts). */
export function tiledCoping(b: MeshBuilder, f: Frame, u0: number, u1: number, half: number, out: number, eave: number, rise: number, street: number, caps: [boolean, boolean]): void {
  const ridge = eave + rise, slant = Math.hypot(out, rise);
  const roof = (s: number): Surface => ({ kind: Facade.Roof, seed: 3, uv: [[(s * u0) / ROOF_BAY, 0], [(s * u1) / ROOF_BAY, 0], [(s * u1) / ROOF_BAY, slant], [(s * u0) / ROOF_BAY, slant]] });
  for (const s of [1, -1]) {
    b.quad(P(f, u0, s * out, eave), P(f, u1, s * out, eave), P(f, u1, 0, ridge), P(f, u0, 0, ridge), TILE, dirOf(f, 0, s).add(UP), roof(s));
    b.quad(P(f, u0, s * out, eave), P(f, u1, s * out, eave), P(f, u1, s * half, eave), P(f, u0, s * half, eave), UNDER, DOWN);
  }
  box(b, f, u0 - 0.02, u1 + 0.02, -0.08, 0.08, ridge - 0.04, ridge + 0.11, RIDGE);
  // Drip tiles (瓦当) along the street side's edge.
  const n = Math.max(1, Math.round((u1 - u0) / 0.2));
  for (let i = 0; i < n; i++) {
    const u = u0 + ((i + 0.5) * (u1 - u0)) / n, w = street * (out + 0.015);
    box(b, f, u - 0.06, u + 0.06, Math.min(w, w - street * 0.05), Math.max(w, w - street * 0.05), eave - 0.11, eave + 0.02, RIDGE);
  }
  if (caps[0]) b.tri(P(f, u0, out, eave), P(f, u0, -out, eave), P(f, u0, 0, ridge + 0.11), RIDGE, dirOf(f, -1, 0));
  if (caps[1]) b.tri(P(f, u1, out, eave), P(f, u1, -out, eave), P(f, u1, 0, ridge + 0.11), RIDGE, dirOf(f, 1, 0));
}

/** One wall piece: plinth, whitewash round the window openings, stone frames, the 枋子 and the tiled coping. */
function drawPiece(b: MeshBuilder, q: WallPiece): void {
  const { f, len } = q, t = YY.wall.thick / 2;
  const body = YY.wall.body, fang = YY.wall.fang, plinth = YY.wall.plinth;
  const wv0 = YY.win.sill, wv1 = YY.win.sill + YY.win.size, half = YY.win.size / 2, fr = YY.win.frame;
  // Whitewash (clean: no stains, B246), split round the windows.
  const faces = (u0: number, u1: number, v0: number, v1: number) => {
    if (u1 - u0 < 1e-3 || v1 - v0 < 1e-3) return;
    for (const s of [1, -1]) b.quad(P(f, u0, s * t, v0), P(f, u1, s * t, v0), P(f, u1, s * t, v1), P(f, u0, s * t, v1), CLEAN, dirOf(f, 0, s));
  };
  let u = 0;
  for (const c of q.wins) {
    faces(u, c - half, plinth, body);
    faces(c - half, c + half, plinth, wv0);
    faces(c - half, c + half, wv1, body);
    // Reveals.
    b.quad(P(f, c - half, t, wv0), P(f, c + half, t, wv0), P(f, c + half, -t, wv0), P(f, c - half, -t, wv0), REVEAL, UP);
    b.quad(P(f, c - half, t, wv1), P(f, c + half, t, wv1), P(f, c + half, -t, wv1), P(f, c - half, -t, wv1), REVEAL, DOWN);
    b.quad(P(f, c - half, t, wv0), P(f, c - half, -t, wv0), P(f, c - half, -t, wv1), P(f, c - half, t, wv1), REVEAL, dirOf(f, 1, 0));
    b.quad(P(f, c + half, t, wv0), P(f, c + half, -t, wv0), P(f, c + half, -t, wv1), P(f, c + half, t, wv1), REVEAL, dirOf(f, -1, 0));
    // The light grey stone frame, on both faces.
    for (const s of [1, -1]) {
      const w0 = s * t, w1 = s * (t + 0.035), lo = Math.min(w0, w1), hi = Math.max(w0, w1);
      box(b, f, c - half - fr, c + half + fr, lo, hi, wv0 - fr, wv0, FRAME);
      box(b, f, c - half - fr, c + half + fr, lo, hi, wv1, wv1 + fr, FRAME);
      box(b, f, c - half - fr, c - half, lo, hi, wv0, wv1, FRAME);
      box(b, f, c + half, c + half + fr, lo, hi, wv0, wv1, FRAME);
    }
    u = c + half;
  }
  faces(u, len, plinth, body);
  // Ends.
  for (const [uu, s, cap] of [[0, -1, q.capStart], [len, 1, q.capEnd]] as const) if (cap) b.quad(P(f, uu, -t, -0.05), P(f, uu, t, -0.05), P(f, uu, t, body), P(f, uu, -t, body), CLEAN, dirOf(f, s, 0));
  if (q.post) {
    box(b, f, -t, t, -t, t, -0.05, body, CLEAN);
    box(b, f, -t - 0.03, t + 0.03, -t - 0.03, t + 0.03, -0.05, plinth, PLINTH);
    if (fang) box(b, f, -t - 0.03, t + 0.03, -t - 0.03, t + 0.03, body, body + fang, FANG);
  }
  // Plinth and 枋子, a little proud.
  const e0 = q.capStart ? -0.03 : 0, e1 = q.capEnd ? len + 0.03 : len;
  box(b, f, e0, e1, -t - 0.03, t + 0.03, -0.05, plinth, PLINTH);
  if (fang) box(b, f, e0, e1, -t - 0.03, t + 0.03, body, body + fang, FANG);
  tiledCoping(b, f, q.capStart ? -0.12 : q.post ? -(t + 0.2) : 0, q.capEnd ? len + 0.12 : len, t + 0.03, t + 0.2, body + fang - 0.02, YY.wall.rise, q.street, [q.capStart, q.capEnd]);
}

/** The long wall, its corner, the north yard's walls, the fences and the kerb's hedge and rail. */
export function addYiyuan(world: WorldData, chunkAt: (x: number, y: number) => MeshBuilder): void {
  const p = yiyuanPlan(world);
  if (!p) return;
  addCasarte(world, chunkAt);
  for (const q of yiyuanWalls(world)) drawPiece(chunkAt(q.f.ox, q.f.oy), q);
  const f = p.f, b = chunkAt(f.ox, f.oy);
  // The black iron fence before the yard: posts, a rail along the top and the foot (its scrollwork: buildYiyuan).
  if (p.yardEnd - p.north > 2) {
    const u0 = p.north + 0.05, u1 = p.yardEnd - 0.05, n = Math.max(1, Math.round((u1 - u0) / YY.fence.post)), w = YY.fence.w;
    for (let i = 0; i <= n; i++) { const u = u0 + ((u1 - u0) * i) / n; box(b, f, u - 0.04, u + 0.04, w - 0.04, w + 0.04, 0, YY.fence.h + 0.08, IRON); }
    box(b, f, u0, u1, w - 0.025, w + 0.025, YY.fence.h - 0.05, YY.fence.h, IRON);
    box(b, f, u0, u1, w - 0.025, w + 0.025, G + 0.08, G + 0.13, IRON);
  }
  // Along the kerb before the gate house's north half: the hedge, the green rail behind it.
  const k = kerbStrip(p);
  if (k) {
    box(b, f, k.u0, k.u1, k.hedge0, k.hedge1, 0, YY.kerb.hedgeH - 0.06, HEDGE, false);
    box(b, f, k.u0 + 0.03, k.u1 - 0.03, k.hedge0 + 0.03, k.hedge1 - 0.03, YY.kerb.hedgeH - 0.06, YY.kerb.hedgeH, HEDGE_TOP);
    const n = Math.max(1, Math.round((k.u1 - k.u0) / 2));
    for (let i = 0; i <= n; i++) { const u = k.u0 + ((k.u1 - k.u0) * i) / n; box(b, f, u - 0.035, u + 0.035, k.rail - 0.035, k.rail + 0.035, 0, YY.kerb.railH, RAIL); }
    box(b, f, k.u0, k.u1, k.rail - 0.02, k.rail + 0.02, YY.kerb.railH - 0.05, YY.kerb.railH, RAIL);
    box(b, f, k.u0, k.u1, k.rail - 0.02, k.rail + 0.02, G + 0.1, G + 0.14, RAIL);
    for (let u = k.u0 + 0.13; u < k.u1 - 0.06; u += 0.13) box(b, f, u - 0.01, u + 0.01, k.rail - 0.01, k.rail + 0.01, G + 0.14, YY.kerb.railH - 0.05, RAIL, false);
  }
}

// ---------- lattices and the fence's scrollwork ----------

/** Twelve lattices, each a cell of a 4 × 4 canvas (the last row empty), light grey on transparent (wall_2022-09_h247_z50:
 *  no two the same; the long wall's eight and the yard's two each their own, B246 第二批). */
function latticeCanvas(): HTMLCanvasElement {
  const C = 256, c = document.createElement('canvas');
  c.width = C * 4;
  c.height = C * 4;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#dcdad3';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const draws: ((g: CanvasRenderingContext2D) => void)[] = [
    // 菱花
    (g) => { g.lineWidth = 9; for (let k = -C; k <= 2 * C; k += 42) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + C, C); g.stroke(); g.beginPath(); g.moveTo(k + C, 0); g.lineTo(k, C); g.stroke(); } },
    // 海棠 (interlocking rings)
    (g) => { g.lineWidth = 8; for (let y = 0; y <= C; y += 64) for (let x = 0; x <= C; x += 64) { g.beginPath(); g.arc(x, y, 44, 0, Math.PI * 2); g.stroke(); } },
    // 套方
    (g) => { g.lineWidth = 9; for (let r = 28; r < 190; r += 36) { g.beginPath(); g.moveTo(128, 128 - r); g.lineTo(128 + r, 128); g.lineTo(128, 128 + r); g.lineTo(128 - r, 128); g.closePath(); g.stroke(); } g.beginPath(); g.moveTo(0, 128); g.lineTo(C, 128); g.moveTo(128, 0); g.lineTo(128, C); g.stroke(); },
    // 万字 (key fret)
    (g) => { g.lineWidth = 10; const s = 64; for (let y = 0; y < C; y += s) for (let x = 0; x < C; x += s) { g.beginPath(); g.moveTo(x + 8, y + 8); g.lineTo(x + s - 8, y + 8); g.lineTo(x + s - 8, y + s / 2); g.lineTo(x + s / 2, y + s / 2); g.lineTo(x + s / 2, y + s - 8); g.lineTo(x + 8, y + s - 8); g.stroke(); } },
    // 冰裂纹: a jittered 5 × 5 grid, each point joined right, down and on one diagonal
    (g) => {
      g.lineWidth = 8;
      const q: [number, number][][] = [];
      for (let r = 0; r <= 4; r++) { q.push([]); for (let c = 0; c <= 4; c++) { const j = (k: number) => (r === 0 || r === 4 || c === 0 || c === 4 ? 0 : Math.sin(r * 12.9 + c * 78.2 + k) * 18); q[r].push([c * 64 + j(1), r * 64 + j(2)]); } }
      const line = (a: [number, number], b: [number, number]) => { g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); };
      for (let r = 0; r <= 4; r++) for (let c = 0; c <= 4; c++) {
        if (c < 4 && r > 0 && r < 4) line(q[r][c], q[r][c + 1]);
        if (r < 4 && c > 0 && c < 4) line(q[r][c], q[r + 1][c]);
        if (r < 4 && c < 4 && (r + c) % 2 === 0) line(q[r][c], q[r + 1][c + 1]);
      }
    },
    // 六角 (hexagons)
    (g) => { g.lineWidth = 8; const r = 34, h = r * Math.sqrt(3); for (let row = -1; row < 6; row++) for (let col = -1; col < 6; col++) { const cx = col * r * 1.5, cy = row * h + (col % 2 ? h / 2 : 0); g.beginPath(); for (let k = 0; k <= 6; k++) { const a = (k / 6) * Math.PI * 2; const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a); if (k) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); } },
    // 圆中套方 (a round flower in a square grid)
    (g) => { g.lineWidth = 9; g.beginPath(); g.arc(128, 128, 78, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(128, 128, 36, 0, Math.PI * 2); g.stroke(); for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; g.beginPath(); g.moveTo(128 + Math.cos(a) * 36, 128 + Math.sin(a) * 36); g.lineTo(128 + Math.cos(a) * 180, 128 + Math.sin(a) * 180); g.stroke(); } },
    // 步步锦 (stepped bars)
    (g) => { g.lineWidth = 10; for (let k = 0; k < 4; k++) { const o = 22 + k * 28; g.strokeRect(o, o, C - 2 * o, C - 2 * o); } g.beginPath(); for (const x of [64, 192]) { g.moveTo(x, 0); g.lineTo(x, 22); g.moveTo(x, C); g.lineTo(x, C - 22); g.moveTo(0, x); g.lineTo(22, x); g.moveTo(C, x); g.lineTo(C - 22, x); } g.stroke(); },
    // 四瓣花 (quatrefoils: big rings on the corners and the middle)
    (g) => { g.lineWidth = 9; for (const [x, y] of [[0, 0], [C, 0], [0, C], [C, C], [128, 128]]) { g.beginPath(); g.arc(x, y, 92, 0, Math.PI * 2); g.stroke(); } g.beginPath(); g.arc(128, 128, 22, 0, Math.PI * 2); g.stroke(); },
    // 方格嵌小方 (a square grid, a small square at each crossing)
    (g) => { g.lineWidth = 8; g.beginPath(); for (const x of [64, 128, 192]) { g.moveTo(x, 0); g.lineTo(x, C); g.moveTo(0, x); g.lineTo(C, x); } g.stroke(); g.lineWidth = 7; for (const x of [64, 128, 192]) for (const y of [64, 128, 192]) g.strokeRect(x - 16, y - 16, 32, 32); },
    // 八角套方 (octagons with small squares between)
    (g) => { g.lineWidth = 8; const s = 85, r = s / 2 / Math.cos(Math.PI / 8); for (let y = 0; y <= C; y += s) for (let x = 0; x <= C; x += s) { g.beginPath(); for (let k = 0; k <= 8; k++) { const a = Math.PI / 8 + (k / 8) * Math.PI * 2; const px = x + r * Math.cos(a), py = y + r * Math.sin(a); if (k) g.lineTo(px, py); else g.moveTo(px, py); } g.stroke(); } },
    // 直棂 (upright bars, three cross rails)
    (g) => { g.lineWidth = 9; g.beginPath(); for (let x = 32; x < C; x += 32) { g.moveTo(x, 0); g.lineTo(x, C); } for (const y of [64, 128, 192]) { g.moveTo(0, y); g.lineTo(C, y); } g.stroke(); },
  ];
  draws.forEach((draw, i) => {
    const x = (i % 4) * C, y = Math.floor(i / 4) * C;
    g.save();
    g.beginPath();
    g.rect(x, y, C, C);
    g.clip();
    g.translate(x, y);
    draw(g);
    g.restore();
    g.lineWidth = 12;
    g.strokeRect(x + 6, y + 6, C - 12, C - 12);
  });
  return c;
}

/** The fence's scrollwork: black rings and S-scrolls between bars, on transparent; one panel a texture repeat. */
function scrollCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#1e1f21';
  g.lineWidth = 7;
  for (const x of [0, 128, 256]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 128); g.stroke(); }
  for (const cx of [64, 192]) {
    g.beginPath(); g.arc(cx, 64, 34, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(cx, 64, 12, 0, Math.PI * 2); g.stroke();
    for (const s of [-1, 1]) { g.beginPath(); g.arc(cx + s * 46, 22, 18, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(cx + s * 46, 106, 18, 0, Math.PI * 2); g.stroke(); }
  }
  return c;
}

/** The windows' lattices (one of twelve each, in turn) and the fence's scrollwork. */
export function buildYiyuan(world: WorldData, anisotropy: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'yiyuan';
  const p = yiyuanPlan(world);
  if (!p) return group;
  const tex = (c: HTMLCanvasElement, repeat = false) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = anisotropy;
    if (repeat) t.wrapS = THREE.RepeatWrapping;
    return t;
  };
  const mesh = (quads: { pts: THREE.Vector3[]; uv: number[][] }[], map: THREE.Texture, name: string) => {
    const pos: number[] = [], uv: number[] = [];
    for (const q of quads) for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(q.pts[k].x, q.pts[k].y, q.pts[k].z); uv.push(...q.uv[k]); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide }));
    m.name = name;
    m.castShadow = true;
    return m;
  };
  const lattices: { pts: THREE.Vector3[]; uv: number[][] }[] = [];
  for (const q of yiyuanWalls(world)) q.wins.forEach((c, i) => {
    const cell = (q.pattern + i) % LATTICES, u0 = (cell % 4) / 4, v1 = 1 - Math.floor(cell / 4) / 4, v0 = v1 - 0.25, h = YY.win.size / 2;
    lattices.push({ pts: [P(q.f, c - h, 0, YY.win.sill), P(q.f, c + h, 0, YY.win.sill), P(q.f, c + h, 0, YY.win.sill + YY.win.size), P(q.f, c - h, 0, YY.win.sill + YY.win.size)], uv: [[u0, v0], [u0 + 0.25, v0], [u0 + 0.25, v1], [u0, v1]] });
  });
  group.add(mesh(lattices, tex(latticeCanvas()), 'yiyuan-lattices'));
  // 卡萨帝's name in white on its band (a pun, B226).
  const c = casarte(world);
  if (c) {
    const B = CASARTE.band, wd = Math.min(4.2, c.len - 1), um = c.len / 2, hgt = (B.v1 - B.v0) * 0.62, vm = (B.v0 + B.v1) / 2, w = -B.out - 0.012;
    const cv = document.createElement('canvas');
    cv.width = 1024;
    cv.height = 128;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#f2f2ee';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `600 84px "PingFang SC", "Helvetica Neue", Arial, sans-serif`;
    g.fillText(B.name, 512, 68, 1000);
    group.add(mesh([{ pts: [P(c.f, um - wd / 2, w, vm - hgt / 2), P(c.f, um + wd / 2, w, vm - hgt / 2), P(c.f, um + wd / 2, w, vm + hgt / 2), P(c.f, um - wd / 2, w, vm + hgt / 2)], uv: [[0, 0], [1, 0], [1, 1], [0, 1]] }], tex(cv), 'yiyuan-casarte-name'));
  }
  if (p.yardEnd - p.north > 2) {
    const f = p.f, u0 = p.north + 0.05, u1 = p.yardEnd - 0.05, w = YY.fence.w, rep = (u1 - u0) / 1.0;
    group.add(mesh([{ pts: [P(f, u0, w, G + 0.13), P(f, u1, w, G + 0.13), P(f, u1, w, YY.fence.h - 0.05), P(f, u0, w, YY.fence.h - 0.05)], uv: [[0, 0], [rep, 0], [rep, 1], [0, 1]] }], tex(scrollCanvas(), true), 'yiyuan-fence'));
  }
  return group;
}

/** How many lattices latticeCanvas draws. */
export const LATTICES = 12;

/** Where the lattice windows are (map x, y, which of the twelve, on the long wall or not), for the checks. */
export function yiyuanWindows(world: WorldData): { x: number; y: number; cell: number; long: boolean }[] {
  const out: { x: number; y: number; cell: number; long: boolean }[] = [];
  for (const q of yiyuanWalls(world)) q.wins.forEach((c, i) => { const [x, y] = at(q.f, c, 0); out.push({ x, y, cell: (q.pattern + i) % LATTICES, long: q.kind === 'long' }); });
  return out;
}
