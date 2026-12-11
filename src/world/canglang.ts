import * as THREE from 'three';
import { AMENITY_STRIDE, Front, POLE_STRIDE, TREE_STRIDE, type WorldData } from './types';
import { MeshBuilder, v3 } from './meshBuilder';
import { Facade } from './facadeAtlas';
import { CL_GATE, Kit, clGateParts } from './scenicGates';
import { P, dir } from './landmarkGates';
import { CANGLANG_BRIDGE, DECK_BASE, DECK_SKIN, PJ_RISERS, PJ_TREAD, WATER_LEVEL, moundHeight, sampleAt, type Deck } from './terrain';

// 沧浪亭 (二级地标, landmarks.md「二级清单：沧浪亭」12-10, ISSUES B247): its one street front, the pond's south bank seen
// from 沧浪亭街 across the water, as 百度全景 shows it (2022-01, 2022-09; east of the gate 2019-04; data/cache/landmarks/cl/pano/):
//
// - the gate wall (scenicGates.ts canglang(), its raised landing before it, the trees and box balls here);
// - west of the gate (west_2022-09_h200, _z50, west_2019_h185_z60): a row of one-storey halls on the water, plain two-slope
//   roofs, a row of dark lattice windows over a white dado (the halls: gardenLandmarks.mjs 沧浪亭 段; the dado here), and
//   by the gate's pier a white wall with a big round lattice window (gate_2022-09_h128_z45_W);
// - east of the gate (overview_2022-01_h191, fulang_2019_h200_x76, _x105, _h215_z45, guanyu_2019_h163_z40): a gallery along
//   the water (复廊): white wall panels each with a square lattice window, no two alike, between dark red posts, under a
//   flat roof of small grey tiles with a straight ridge; 面水轩 standing over it (its own hall, one storey, hip-and-gable);
//   at the east end the pavilion 观鱼处 out over the water on a stone platform, a rail before it, dark red posts, its four
//   corners swept high (the generator's 观鱼处 is not drawn: this one stands in its place);
// - the bank (overview_2022-01_h191, west_2022-09_h200): rubble piled up from the water, grass in its joints, not a dressed
//   wall (canals.ts draws the low backing where canglangBankAt says; the stones here, landmarks.ts leaves its own out).
//
// The compact map's pond and garden are as they were (advisor 12-10): the gallery follows the game's south bank, east of
// 面水轩 first south along the inlet there, then east along the bank, set back past the bank's southmost point and up on a
// stone base over the foot of the earth hill behind (its top the hill's highest point under it and a hand: CL.clear).

const CANGLANG_KIND = 6; // SCENIC.CANGLANG (scenicGates.ts)

export interface Frame { ox: number; oy: number; ux: number; uy: number }
const at = (f: Frame, u: number, w: number): [number, number] => [f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w];

/** How far off 沧浪亭街's line its bank (and so its rail) lies at most (m). */
export const CL_RAIL_REACH = 9;

/** Sizes (m). */
export const CL = {
  /** The gallery: depth (front posts to back posts), bay, post, the wall's window (side, sill over the floor), heights. */
  gallery: { depth: 1.8, bay: 2.4, post: 0.2, win: 0.72, sill: 0.95, wall: 2.35, eave: 2.55, rise: 0.5, out: 0.45 },
  /** Over the hill's highest point under a piece, its floor stands at least this much (and never under `low`). */
  clear: 0.1, low: 0.45,
  /**
   * The pavilion: half its side, its posts' height, the platform's reach out over the water and its rail; its roof
   * (guanyu_2019_h163_z40, fulang_2019_h200_x105: high and steep, the slopes hollow, taller than the posts show, the eaves
   * curving up all the way to corners swept far over the gallery's roof): the eaves' reach past the posts, the rise to
   * the finial, how far the corners sweep up and out (judges b1 第 4 项: b1's 1.15 m rise and straight eaves).
   */
  pavilion: { half: 1.35, posts: 2.45, out: 1.35, rail: 0.55, eaves: 0.7, rise: 2.85, sweep: 1.2, flare: 0.6 },
  /** The round lattice window by the gate's pier: the wall's width, the window's radius and its middle's height. */
  round: { width: 2.7, r: 0.72, v: 1.75 },
  /** The halls' white dado under their lattice windows. */
  dado: 0.92,
  /**
   * 沧浪亭街's lamps along the water (west_2022-09_h200, fulang_2019_h200_x105, street_2019_h100: black posts with one
   * head, at the water's edge): the town's one-headed street lamp (world.lamps), every `step` metres along the street
   * (the real street's about 30 m on the compact map's halved length), its foot `inset` in from the bank's edge (inside
   * the rail), never on the carriageway, the bridge's foot or by a tree.
   */
  lamps: { step: 16, inset: 0.5, bridge: 3, tree: 1.2 },
  /**
   * Their look (street_2019_h100, west_2022-09_h200, fulang_2019_h200_x105: a garden lamp, not a street lamp with a long
   * arm; judges b2 北岸·构件): a black post a little over the single-storey eaves across the water, a short swan-neck hook
   * at its top, a bell shade hung from it; the hook's reach about an eighth of the post. Its light's pool smaller than a
   * street lamp's (it stands lower): the pool also sets how far its light reaches on walls and ground (lampLight.ts,
   * 1.7 and 2.9 pools, at least 7 and 14 m). At 11 (the street lamp's) and even 8, nine of them 16 m apart washed the
   * street, the bank and the walls across the water in one even warm light (judges b2 夜景); at 5 the walls across take
   * it only near each lamp. B247 第三批.
   */
  lamp: { post: 4.3, reach: 0.52, bell: 0.36, pool: 5 },
  /** The bank's rubble (overview_2022-01_h191, west_2022-09_h200, gate_2022-01_h193_z40): its foot under the water, its top over the ground. */
  rubble: { foot: WATER_LEVEL - 0.35, top: 0.07 },
  /** 沧浪亭街's paving at the bridge's foot over the datum (terrain.ts: the herringbone strip's level there). */
  street: 0.09,
} as const;

export interface Piece {
  name: string;
  /** u along the piece, w from its front (the water's side, -w) to its back; the front's line at w 0. */
  f: Frame;
  len: number;
  depth: number;
  floor: number;
  /** Square lattice windows' middles (u) in its middle wall. */
  wins: number[];
  /** The bays' posts (u). */
  posts: number[];
}

export interface CanglangPlan {
  gate: Frame;
  pieces: Piece[];
  /** The pavilion: its frame at its middle (u west, w south), its floor, the platform [u0, u1, w0, w1]. */
  pavilion: { f: Frame; floor: number; platform: [number, number, number, number] } | null;
  /** Not drawn, not solid: the generator's 观鱼处 (the pavilion here stands in its place), the house across from the bridge. */
  replaced: number[];
  /** Where that house stood: 可园's white wall along its street face, west of 可园's gate (frame u along it, length). */
  keyuanWall: { f: Frame; len: number } | null;
  /** The halls west of the gate whose north faces get the white dado: [building, edge]. */
  dados: [number, number][];
  /**
   * The white wall with the round window over the east end of the hall by the pier: frame (u along its face, westward),
   * length; `ext` its run on east of the hall's end (−u) to the pier's low wall, closing the gap there (judges b1 第 5 项:
   * gate_2022-09_h128_z45_W, west_2019_h185_z60, the pier straight on to the round window's wall).
   */
  round: { f: Frame; len: number; ext: number } | null;
  /**
   * West of the garden to the pond's west end (westend_2019_h170, street_2019_h100: a row of one-storey houses, dark red
   * lattice windows, creepers all over, windows on the water and no doors): the town's houses there whose faces on the
   * water (edges, outward north) lose their doors here and take the windows and creepers (canglangWestEnd, drawWestEnd).
   */
  westEnd: [number, number][];
  /** The halls on the bank dark by night (the garden shut, B247 第二批 第 10 项): the halls west of the gate and 面水轩. */
  closed: number[];
  /** The garden's ring and the pond's rings, for the bank. */
  garden: number[];
  /** Where the gallery could not go (the hill or the water in the way), for the report and the check. */
  skipped: string[];
}

const plans = new WeakMap<WorldData, CanglangPlan | null>();

function inRing(p: ArrayLike<number>, x: number, y: number): boolean {
  let ins = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}
function nearRing(p: ArrayLike<number>, x: number, y: number, pad: number): boolean {
  if (inRing(p, x, y)) return true;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const dx = p[i] - p[j], dy = p[i + 1] - p[j + 1], L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - p[j]) * dx + (y - p[j + 1]) * dy) / L));
    if (Math.hypot(p[j] + dx * t - x, p[j + 1] + dy * t - y) < pad) return true;
  }
  return false;
}
const centre = (p: ArrayLike<number>): [number, number] => {
  let x = 0, y = 0;
  for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; }
  return [(x * 2) / p.length, (y * 2) / p.length];
};
const box = (p: ArrayLike<number>) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
  return { x0, y0, x1, y1 };
};

/** Whether a map point is in the pond (any water polygon). */
export function wetAt(world: WorldData): (x: number, y: number) => boolean {
  const polys = world.water.polys.map((w) => ({ p: w.p, ...box(w.p) }));
  return (x, y) => polys.some((q) => x >= q.x0 && x <= q.x1 && y >= q.y0 && y <= q.y1 && inRing(q.p, x, y));
}

/** A piece's footprint corners (map), its roof's reach `pad` round it. */
export function pieceRing(q: { f: Frame; len: number; depth: number }, pad = 0): number[] {
  return [...at(q.f, -pad, -pad), ...at(q.f, q.len + pad, -pad), ...at(q.f, q.len + pad, q.depth + pad), ...at(q.f, -pad, q.depth + pad)];
}

/** The highest point of the earth hill under a ring (sampled every quarter metre). */
export function hillUnder(world: WorldData, ring: number[]): number {
  const b = box(ring);
  let h = 0;
  for (let x = b.x0; x <= b.x1 + 1e-6; x += 0.25) for (let y = b.y0; y <= b.y1 + 1e-6; y += 0.25) if (inRing(ring, x, y)) h = Math.max(h, moundHeight(world.mounds ?? [], x, y));
  return h;
}

/** Whether any of a ring's points (every quarter metre inside it) is over the water. */
export function ringWet(world: WorldData, ring: number[]): boolean {
  const b = box(ring), wet = wetAt(world);
  for (let x = b.x0; x <= b.x1 + 1e-6; x += 0.25) for (let y = b.y0; y <= b.y1 + 1e-6; y += 0.25) if (inRing(ring, x, y) && wet(x, y)) return true;
  return false;
}

/** The gallery's floor over a ring: the hill's top under it and a hand, never under CL.low (to a 5 cm step). */
export const floorOver = (hill: number): number => Math.max(CL.low, Math.ceil((hill + CL.clear) / 0.05) * 0.05);

/** Where 沧浪亭's pieces go, from the gate's record, the halls on the bank and the pond's south bank; null with no gate. */
export function canglangPlan(world: WorldData): CanglangPlan | null {
  if (plans.has(world)) return plans.get(world)!;
  let plan: CanglangPlan | null = null;
  const g = world.scenicGates ?? [];
  const n = world.names.indexOf('沧浪亭');
  const garden = world.green.find((q) => q.k === 1 && q.n === n);
  for (let i = 0; i + 6 < g.length && garden; i += 7) {
    if (g[i + 3] !== CANGLANG_KIND) continue;
    const gate: Frame = { ox: g[i], oy: g[i + 1], ux: Math.cos(g[i + 2]), uy: Math.sin(g[i + 2]) };
    const wet = wetAt(world);
    const named = (name: string) => world.buildings.findIndex((b) => b.n != null && world.names[b.n] === name && nearRing(garden.p, ...centre(b.p), 2));
    const hall = named('面水轩'), guanyu = named('观鱼处');
    const D = CL.gallery.depth, skipped: string[] = [];
    // The bank's southmost point between two x (the pond's south edge, map y), sampled every 0.25 m along x.
    const southmost = (x0: number, x1: number, yTop: number, yBottom: number) => {
      let y = yTop;
      for (let x = x0; x <= x1 + 1e-6; x += 0.25) for (let yy = yTop; yy >= yBottom; yy -= 0.1) if (wet(x, yy)) y = Math.min(y, yy);
      return y;
    };
    const pieces: Piece[] = [];
    const lay = (name: string, f: Frame, len: number) => {
      if (len < 2) { skipped.push(`${name}：不到 2 m`); return; }
      const ring = pieceRing({ f, len, depth: D });
      if (ringWet(world, ring)) { skipped.push(`${name}：压水`); return; }
      const floor = floorOver(hillUnder(world, ring));
      // (East of the gate, three square windows: fulang_2019_h200_x76, overview_2022-01_h191.)
      const nb = Math.max(name === '门东廊' ? 3 : 1, Math.round(len / CL.gallery.bay)), step = len / nb;
      pieces.push({ name, f, len, depth: D, floor, wins: Array.from({ length: nb }, (_, k) => (k + 0.5) * step), posts: Array.from({ length: nb + 1 }, (_, k) => k * step) });
    };
    const gateEast = at(gate, CL_GATE.east, 0)[0];
    const pav = guanyu >= 0 ? box(world.buildings[guanyu].p) : null;
    if (hall >= 0) {
      const h = box(world.buildings[hall].p);
      // East of the gate to 面水轩: along the bank, its front at the bank's southmost point.
      {
        const x0 = gateEast + 0.3, x1 = h.x0 - 0.1, front = southmost(x0, x1, h.y1 + 3, h.y1 - 3) - 0.15;
        lay('门东廊', { ox: x1, oy: front, ux: -1, uy: 0 }, x1 - x0);
      }
      // From 面水轩's south side down the inlet's west bank (its front on the water east of it), then east along the bank.
      if (pav) {
        const ex = pav.x0 + 0.05 + 0.0, bx0 = h.x1 - D;
        // The straight run: its front at the bank's southmost point from the inlet to the pavilion.
        const front = southmost(bx0, ex, h.y0, h.y0 - 14) - 0.15;
        const inletFront = h.x1;
        // (Up to 面水轩's south wall, which slants: where it is furthest south across the gallery's depth.)
        const hp = world.buildings[hall].p;
        let wallY = Infinity;
        for (let x = inletFront - D + 0.1; x <= inletFront - 0.1 + 1e-6; x += 0.1) for (let y = front - D; y < h.y1; y += 0.05) if (inRing(hp, x, y)) { wallY = Math.min(wallY, y); break; }
        if (!Number.isFinite(wallY)) wallY = h.y0;
        lay('面水轩南廊', { ox: inletFront, oy: front - D, ux: 0, uy: 1 }, Math.max(0, wallY - 0.05 - (front - D)));
        lay('东廊', { ox: ex, oy: front, ux: -1, uy: 0 }, ex - inletFront);
      }
    }
    // The pavilion: its north side on the bank's line before it, the platform out over the water, west against the gallery.
    let pavilion: CanglangPlan['pavilion'] = null;
    if (pav) {
      const P0 = CL.pavilion, cx = (pav.x0 + pav.x1) / 2 + 0.05;
      const east = pieces.find((q) => q.name === '东廊');
      const front = east ? east.f.oy : pav.y1 - 2;
      // Its middle about on the bank's line (the generator's 观鱼处 straddles it too), its posts half out over the water on
      // the platform, the platform on south to the gallery's front.
      const bank = southmost(pav.x0, pav.x1, pav.y1 + 2, pav.y0 - 2);
      const cy = Math.min(bank - 0.2, front + 2.6);
      const f: Frame = { ox: cx, oy: cy, ux: -1, uy: 0 };
      const ring = pieceRing({ f: { ox: cx + P0.half, oy: cy + P0.half, ux: -1, uy: 0 }, len: 2 * P0.half, depth: 2 * P0.half });
      // (Its own floor over the hill under it, low over the water as guanyu_2019_h163_z40: a step down from the gallery.)
      pavilion = { f, floor: floorOver(hillUnder(world, ring)), platform: [-P0.half - 0.25, P0.half + 0.35, -P0.half - P0.out, Math.max(P0.half + 0.1, cy - front)] };
    }
    // West of the gate: the halls on the bank, their north faces (the edge facing most nearly north, a metre or more).
    const dados: [number, number][] = [];
    let round: CanglangPlan['round'] = null;
    let nearest = Infinity;
    world.buildings.forEach((b, bi) => {
      const [cx, cy] = centre(b.p);
      if (b.s !== 7 || cx > gate.ox - 3 || cy < -872 || !inRing(garden.p, cx, cy)) return;
      let area = 0;
      for (let k = 0; k < b.p.length; k += 2) { const j = (k + 2) % b.p.length; area += b.p[k] * b.p[j + 1] - b.p[j] * b.p[k + 1]; }
      for (let k = 0; k < b.p.length; k += 2) {
        const j = (k + 2) % b.p.length, ax = b.p[k], ay = b.p[k + 1], bx = b.p[j], by = b.p[j + 1], L = Math.hypot(bx - ax, by - ay);
        if (L < 1) continue;
        // Outward: right of each edge on a counter-clockwise ring, left on a clockwise one.
        const ny = (area > 0 ? -(bx - ax) : bx - ax) / L;
        if (ny < 0.8) continue;
        dados.push([bi, k / 2]);
        // The hall nearest the gate: the round window's wall over its face's east end, u along the face westward.
        const ex = Math.max(ax, bx);
        if (ex < gate.ox && gate.ox - ex < nearest) {
          nearest = gate.ox - ex;
          const [sx, sy, tx, ty] = ax > bx ? [ax, ay, bx, by] : [bx, by, ax, ay];
          const f = { ox: sx, oy: sy, ux: (tx - sx) / L, uy: (ty - sy) / L };
          // (East along the face's line to the middle of the pier's low wall at the gate's west end: gate u = west − 0.15.)
          const gu = (x: number, y: number) => (x - gate.ox) * gate.ux + (y - gate.oy) * gate.uy, want = CL_GATE.west - 0.15;
          const du = -(f.ux * gate.ux + f.uy * gate.uy), ext = Math.abs(du) > 0.3 ? Math.max(0, (want - gu(sx, sy)) / du) : 0;
          round = { f, len: Math.min(CL.round.width, L), ext: Math.min(ext, 3) };
        }
      }
    });
    // Across the street from the bridge (keyuan_2022-01_h20): 可园's white wall, no house. The generator stood a two-storey
    // garden house there once 沧浪亭街 lost its pavement (B247; the pavement had kept it out): not drawn, not solid.
    const across = world.buildings.findIndex((b) => {
      const [cx, cy] = centre(b.p);
      return b.s === 7 && Math.abs(cx - gate.ox) < 6 && cy > gate.oy + 12 && cy < gate.oy + 22 && !inRing(garden.p, cx, cy);
    });
    let keyuanWall: CanglangPlan['keyuanWall'] = null;
    if (across >= 0) {
      // Its street face (the edge nearest the gate), from its west end to 可园's gate's west post.
      const q = world.buildings[across].p, n = q.length / 2;
      let best = -1, bd = Infinity;
      for (let k = 0; k < n; k++) { const j = (k + 1) % n, d = Math.hypot((q[k * 2] + q[j * 2]) / 2 - gate.ox, (q[k * 2 + 1] + q[j * 2 + 1]) / 2 - gate.oy); if (d < bd) { bd = d; best = k; } }
      const j = (best + 1) % n;
      let [ax, ay, bx, by] = [q[best * 2], q[best * 2 + 1], q[j * 2], q[j * 2 + 1]];
      if (ax > bx) [ax, ay, bx, by] = [bx, by, ax, ay];
      const L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
      const gg = world.gardenGates ?? [];
      let end = L;
      for (let i = 0; i + 5 < gg.length; i += 6) {
        const t = (gg[i] - ax) * ux + (gg[i + 1] - ay) * uy, off = Math.abs(-(gg[i] - ax) * uy + (gg[i + 1] - ay) * ux);
        if (t > 0 && t < L + 2 && off < 1.5) end = Math.min(end, t - gg[i + 3] / 2 - 0.35);
      }
      if (end > 1) keyuanWall = { f: { ox: ax, oy: ay, ux, uy }, len: end };
    }
    // West of the garden along the pond's south bank: the town's houses (not the garden's halls) between the pond's west end
    // and the garden, each edge facing north (outward) with the water a metre or two before it.
    const gb = box(garden.p), westEnd: [number, number][] = [];
    world.buildings.forEach((b, bi) => {
      const [cx, cy] = centre(b.p);
      if (b.s !== 0 || cx < gb.x0 - 26 || cx > gb.x0 + 0.5 || cy > gate.oy - 1 || cy < gate.oy - 18 || inRing(garden.p, cx, cy)) return;
      let area = 0;
      for (let k = 0; k < b.p.length; k += 2) { const j = (k + 2) % b.p.length; area += b.p[k] * b.p[j + 1] - b.p[j] * b.p[k + 1]; }
      for (let k = 0; k < b.p.length; k += 2) {
        const j = (k + 2) % b.p.length, ax = b.p[k], ay = b.p[k + 1], bx = b.p[j], by = b.p[j + 1], L = Math.hypot(bx - ax, by - ay);
        if (L < 1.5) continue;
        const nx = (area > 0 ? by - ay : -(by - ay)) / L, ny = (area > 0 ? -(bx - ax) : bx - ax) / L;
        if (ny < 0.8) continue;
        const mx = (ax + bx) / 2, my = (ay + by) / 2;
        if ([0.6, 1.2, 2].some((d) => wet(mx + nx * d, my + ny * d))) westEnd.push([bi, k / 2]);
      }
    });
    const closed = [...new Set([...dados.map(([bi]) => bi), ...(hall >= 0 ? [hall] : [])])];
    plan = { gate, pieces, pavilion, replaced: [...(guanyu >= 0 ? [guanyu] : []), ...(across >= 0 ? [across] : [])], keyuanWall, dados, round, westEnd, closed, garden: garden.p, skipped };
    break;
  }
  plans.set(world, plan);
  return plan;
}

/** The buildings not drawn and not solid here (the generator's 观鱼处). */
export function canglangReplaced(world: WorldData): number[] {
  return canglangPlan(world)?.replaced ?? [];
}

/** The pavilion's platform and roof as a map ring (for the checks and the clearing). */
export function pavilionRing(p: NonNullable<CanglangPlan['pavilion']>, pad = 0): number[] {
  const [u0, u1, w0, w1] = p.platform, f = p.f;
  return [...at(f, u0 - pad, w0 - pad), ...at(f, u1 + pad, w0 - pad), ...at(f, u1 + pad, w1 + pad), ...at(f, u0 - pad, w1 + pad)];
}
/** The pavilion's own square (its posts and roof's reach), as a map ring. */
export function pavilionRoofRing(p: NonNullable<CanglangPlan['pavilion']>): number[] {
  const h = CL.pavilion.half + 0.75, f = p.f;
  return [...at(f, -h, -h), ...at(f, h, -h), ...at(f, h, h), ...at(f, -h, h)];
}

/** What stands here, by name and map ring (for the checks): the gallery's pieces with their roofs, the pavilion. */
export function canglangRings(world: WorldData): { name: string; ring: number[]; roof: number[]; wetOk?: boolean }[] {
  const p = canglangPlan(world);
  if (!p) return [];
  const out: { name: string; ring: number[]; roof: number[]; wetOk?: boolean }[] = p.pieces.map((q) => ({ name: q.name, ring: pieceRing(q), roof: pieceRing(q, CL.gallery.out) }));
  if (p.pavilion) out.push({ name: '观鱼处', ring: pavilionRoofRing(p.pavilion), roof: pavilionRoofRing(p.pavilion), wetOk: true });
  if (p.pavilion) out.push({ name: '观鱼处石台', ring: pavilionRing(p.pavilion), roof: pavilionRing(p.pavilion), wetOk: true });
  return out;
}

/** The gate's trees and box balls: map x, y, radius, kind (gate frame u, w from scenicGates' CL_GATE). */
export function gateGreens(world: WorldData): { x: number; y: number; r: number; tree: boolean }[] {
  const p = canglangPlan(world);
  if (!p) return [];
  const w = CL_GATE.face * 0.5;
  return [-1, 1].flatMap((s) => [
    { ...xy(at(p.gate, s * 1.85, w)), r: 0.42, tree: false },
    { ...xy(at(p.gate, s * 2.75, w - 0.05)), r: 0.12, tree: true },
  ]);
}
const xy = ([x, y]: [number, number]) => ({ x, y });

/** Whether a bank run's middle is on 沧浪亭's own bank (the pond's south bank inside the garden): rubble, not a wall. */
export function canglangBankAt(world: WorldData): (x: number, y: number) => boolean {
  const p = canglangPlan(world);
  if (!p) return () => false;
  const b = box(p.garden);
  return (x, y) => x > b.x0 - 1 && x < b.x1 + 1 && y > b.y0 - 1 && y < b.y1 + 1 && nearRing(p.garden, x, y, 1.2);
}

/**
 * Where the bank is 沧浪亭's rubble (drawRubbleRun; canals.ts draws it in place of its wall, under the bridge's end too):
 * the pond's south bank in the garden, and west of it along the row of houses to the pond's west end (westend_2019_h170:
 * the same rubble on to the end; judges b1 表外 1: a dressed wall there).
 */
export function canglangRubbleAt(world: WorldData): (x: number, y: number, ny?: number) => boolean {
  const p = canglangPlan(world);
  if (!p) return () => false;
  // (Not before the gate's landing: its own rubble face runs from the water to its top there, addCanglang; the bank's
  // under it, its top a ledge a hand out in front, read as a pale line along the landing in the sun, B247 第二批.)
  const pad = canglangPads(world)[0]?.ring, inPad = (x: number, y: number) => !!pad && inRing(pad, x, y);
  const inGarden0 = canglangBankAt(world), inGarden = (x: number, y: number) => inGarden0(x, y) && !inPad(x, y);
  const houses = p.westEnd.map(([bi]) => box(world.buildings[bi].p));
  if (!houses.length) return inGarden;
  const x0 = Math.min(...houses.map((h) => h.x0)) - 3, x1 = box(p.garden).x0 + 1, y1 = Math.max(...houses.map((h) => h.y1)) + 3, y0 = Math.min(...houses.map((h) => h.y1)) - 2;
  // (West of the garden only the south bank, facing north (`ny`, the bank's normal into the water, when known): the pond's
  // west end at 人民路 stays the town's.)
  return (x, y, ny = 1) => inGarden(x, y) || (ny > 0.5 && x > x0 && x < x1 && y > y0 && y < y1);
}

/** Bank under the gate's landing: drawn by the landing (its rubble face), nothing of the bank's there (canals.ts). */
export function canglangUnderLanding(world: WorldData): (x: number, y: number, nx: number, ny: number) => boolean {
  const pad = canglangPads(world)[0]?.ring;
  return (x, y, nx, ny) => !!pad && [0.15, 0.35].some((d) => inRing(pad, x - nx * d, y - ny * d));
}

/**
 * What 沧浪亭's bank is at a run (canals.ts addCanalStone): 'landing' under the gate's landing (nothing of the bank's: the
 * landing's own rubble face runs from the water to its top there, under the bridge's end too), 'rubble' along the garden
 * and the row of houses west of it, null elsewhere (the town's). B247 第三批: a run under the landing that was not rubble
 * got the town's dressed wall, a few cm proud of the landing's face (judges b2 驳岸·墙面).
 */
export function canglangBankKind(world: WorldData): (x: number, y: number, nx: number, ny: number) => 'landing' | 'rubble' | null {
  const rubble = canglangRubbleAt(world), landing = canglangUnderLanding(world);
  return (x, y, nx, ny) => (landing(x, y, nx, ny) ? 'landing' : rubble(x, y, ny) ? 'rubble' : null);
}

/**
 * The houses west of the garden (plan.westEnd): their faces on the water lose their doors (Front.Street) — windows only,
 * drawn here (drawWestEnd). Before the buildings and the shops read `fr` (main.ts, nodeWorld.ts, after canglangAprons).
 * Returns how many faces it changed.
 */
/** How far the west-end houses' water faces stand back from the water (m), clear of the rubble bank's face. */
export const WEST_BACK = 0.35;
export function canglangWestEnd(world: WorldData): number {
  const p = canglangPlan(world), wet = wetAt(world);
  let n = 0;
  for (const [bi, e] of p?.westEnd ?? []) {
    const b = world.buildings[bi], fr = b.fr ?? [];
    // (White all round, the creepers over it: no bare grey brick wall by chance, no timber front, no peeling to the brick;
    // westend_2019_h170, street_2019_h100, judges b2 门西·墙面: one of them came out bare 清水青砖. B247 第三批.)
    b.ww = 1;
    b.wt = 1;
    delete b.od;
    // (Its water face back off the bank: the generator's boxes stand 9° to the bank, a corner up to 0.3 m out over it, and
    // the wall under that corner went down to the water, a flat grey block in the rubble (judges b2 驳岸·西头). Each end of
    // that face drawn in along the house until WEST_BACK out from it is dry; B247 第三批.)
    const nv = b.p.length / 2, j = (e + 1) % nv, ex = b.p[j * 2] - b.p[e * 2], ey = b.p[j * 2 + 1] - b.p[e * 2 + 1], L = Math.hypot(ex, ey);
    let nx = ey / L, ny = -ex / L;
    { let cx = 0, cy = 0; for (let k = 0; k < nv; k++) { cx += b.p[k * 2]; cy += b.p[k * 2 + 1]; } if ((b.p[e * 2] - cx / nv) * nx + (b.p[e * 2 + 1] - cy / nv) * ny < 0) { nx = -nx; ny = -ny; } }
    for (const k of [e, j]) for (let s = 0; s < 40 && wet(b.p[k * 2] + nx * WEST_BACK, b.p[k * 2 + 1] + ny * WEST_BACK); s++) { b.p[k * 2] -= nx * 0.05; b.p[k * 2 + 1] -= ny * 0.05; }
    for (let i = fr.length - 2; i >= 0; i -= 2) if (fr[i] === e && fr[i + 1] === Front.Street) { fr.splice(i, 2); n++; }
    if (b.fr && !b.fr.length) delete b.fr;
  }
  return n;
}

/** The halls dark by night (plan.closed): each its box [x, y, angle, half length, half width] from its roof box, a little over. */
export function canglangClosedBoxes(world: WorldData): [number, number, number, number, number][] {
  const p = canglangPlan(world);
  return (p?.closed ?? []).flatMap((bi) => {
    const g = world.buildings[bi].g;
    return g ? [[g[0], g[1], g[2], g[3] + 0.3, g[4] + 0.3] as [number, number, number, number, number]] : [];
  });
}

/**
 * 沧浪亭街's lamps along the water (CL.lamps): map x, y and the arm's angle (toward the street) of each, from the west end
 * of the street on: along its line every `step` m, the foot `inset` in from the water's edge on the water side, not where
 * that is on the carriageway (half the street's width from its line), at the bridge's foot or by a tree (slid along up
 * to 3 m, else none there).
 */
export function canglangLamps(world: WorldData): [number, number, number][] {
  const p = canglangPlan(world);
  if (!p) return [];
  const wet = wetAt(world), C = CL.lamps, out: [number, number, number][] = [];
  const trees: [number, number][] = [];
  for (let i = 0; i + 1 < world.trees.length; i += TREE_STRIDE) trees.push([world.trees[i], world.trees[i + 1]]);
  for (const r of world.roads) {
    if (r.hb !== 1 || r.nw !== 1) continue;
    const segs: number[][] = [];
    for (let i = 0; i + 3 < r.p.length; i += 2) segs.push(r.p.slice(i, i + 4));
    if (!segs.some((q) => Math.min(Math.hypot(q[0] - p.gate.ox, q[1] - p.gate.oy), Math.hypot(q[2] - p.gate.ox, q[3] - p.gate.oy)) < 120)) continue;
    const lineD = (x: number, y: number) => Math.min(...segs.map(([ax, ay, bx, by]) => { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)); return Math.hypot(ax + dx * t - x, ay + dy * t - y); }));
    const lens = segs.map(([ax, ay, bx, by]) => Math.hypot(bx - ax, by - ay)), total = lens.reduce((a, b) => a + b, 0);
    // A lamp at distance s along the street, or null.
    const at = (s: number): [number, number, number] | null => {
      let k = 0, acc = 0;
      while (k < segs.length - 1 && acc + lens[k] < s) acc += lens[k++];
      const [ax, ay, bx, by] = segs[k], L = lens[k], t = Math.min(1, Math.max(0, (s - acc) / L));
      const x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
      // The water's side of the line, whichever it is.
      for (const sg of [1, -1]) {
        const nx = (sg * (by - ay)) / L, ny = (-sg * (bx - ax)) / L;
        for (let d = r.w / 2; d < CL_RAIL_REACH + 1; d += 0.05) {
          if (!wet(x + nx * d, y + ny * d)) continue;
          const dd = d - C.inset, lx = x + nx * dd, ly = y + ny * dd;
          if (dd < r.w / 2 || lineD(lx, ly) < r.w / 2 - 0.001 || nearRing(p.garden, lx, ly, 1.5)) return null;
          // (Clear of the water all round, not only straight out: at a corner of the bank.)
          if ([0, 1, 2, 3, 4, 5, 6, 7].some((k) => wet(lx + Math.cos(k * Math.PI / 4) * 0.42, ly + Math.sin(k * Math.PI / 4) * 0.42))) return null;
          if (Math.abs((lx - p.gate.ox) * p.gate.ux + (ly - p.gate.oy) * p.gate.uy) < C.bridge) return null;
          if (trees.some(([tx, ty]) => Math.hypot(tx - lx, ty - ly) < C.tree)) return null;
          return [lx, ly, Math.atan2(-ny, -nx)];
        }
      }
      return null;
    };
    for (let s = C.step / 2; s < total - 4; s += C.step) {
      let got: [number, number, number] | null = null;
      for (const ds of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2, 2.5, -2.5, 3, -3]) if ((got = at(s + ds))) break;
      if (got) out.push(got);
    }
  }
  return out;
}

/**
 * 沧浪亭街's rail along the water (沿水栏): from the street's west end to across from the gallery's east half a low rail of
 * thick granite slabs on short piers (fulang_2019_h200_x105, west_2022-09_h200, about half a metre); east of that square
 * stone posts with two rails between them, open (rail_2019_h160_p-10). 'low', 'posts', or null off the street's bank.
 * (The real change near x 105, real metres; the gallery's east half, about 79 here by the gate and 观鱼处's places.)
 */
export function canglangRail(world: WorldData): (x: number, y: number, ny: number) => 'low' | 'posts' | null {
  const p = canglangPlan(world);
  if (!p) return () => null;
  const east = p.pieces.find((q) => q.name === '东廊');
  const change = east ? east.f.ox - east.len * 0.42 : p.gate.ox + 30;
  // The street's bank: north of the garden, the water to its south, along 沧浪亭街 (the herringbone lane without a
  // pavement near the gate, roadStandard.mjs PLACED_LANES) and no further than its ends.
  const segs: number[][] = [];
  for (const r of world.roads) if (r.hb === 1 && r.nw === 1) for (let i = 0; i + 3 < r.p.length; i += 2) {
    const s = r.p.slice(i, i + 4);
    if (Math.min(Math.hypot(s[0] - p.gate.ox, s[1] - p.gate.oy), Math.hypot(s[2] - p.gate.ox, s[3] - p.gate.oy)) < 120) segs.push(s);
  }
  const along = (x: number, y: number) => segs.some(([ax, ay, bx, by]) => {
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, t = ((x - ax) * dx + (y - ay) * dy) / L;
    // (Up to 9 m off its line: east of the bridge the bank swings 4–7 m out past the lane's edge.)
    return t >= 0 && t <= 1 && Math.hypot(ax + dx * t - x, ay + dy * t - y) < CL_RAIL_REACH;
  });
  return (x, y, ny) => (ny < -0.6 && !nearRing(p.garden, x, y, 1.5) && along(x, y) ? (x < change ? 'low' : 'posts') : null);
}

/**
 * Takes out what the generator put where the gallery and the pavilion now stand: trees, lamps, poles, amenities inside
 * their footprints and roofs' reach (they are in the garden: its planting, nothing of the street's).
 */
export function canglangClear(world: WorldData): void {
  const rings = canglangRings(world).map((r) => r.roof);
  if (!rings.length) return;
  const inside = (x: number, y: number, pad: number) => rings.some((r) => nearRing(r, x, y, pad));
  const T = world.trees;
  for (let i = T.length - TREE_STRIDE; i >= 0; i -= TREE_STRIDE) if (inside(T[i], T[i + 1], 0.6)) T.splice(i, TREE_STRIDE);
  const L = world.lamps;
  for (let i = L.length - 3; i >= 0; i -= 3) if (inside(L[i], L[i + 1], 0.3)) L.splice(i, 3);
  const Pl = world.poles ?? [];
  for (let i = Pl.length - POLE_STRIDE; i >= 0; i -= POLE_STRIDE) if (inside(Pl[i], Pl[i + 1], 0.3)) Pl.splice(i, POLE_STRIDE);
  const A = world.amenities ?? [];
  for (let i = A.length - AMENITY_STRIDE; i >= 0; i -= AMENITY_STRIDE) if (inside(A[i], A[i + 1], 0.3)) A.splice(i, AMENITY_STRIDE);
  // And by the gate: nothing of the generator's on the landing where the trees and box balls stand.
  const gr = gateGreens(world);
  for (let i = T.length - TREE_STRIDE; i >= 0; i -= TREE_STRIDE) if (gr.some((q) => Math.hypot(T[i] - q.x, T[i + 1] - q.y) < 1.2)) T.splice(i, TREE_STRIDE);
  // And the street's lamps along the water (CL.lamps), the town's one-headed street lamp: drawn, lit by night and solid
  // as the others (props.ts, lampLight.ts, posts.ts read world.lamps after this).
  addGardenLamps(world, canglangLamps(world), lampKeys);
}

/**
 * Puts lamps of 沧浪亭街's garden-lamp shape (a black post, a curved arm, a hanging shade: props.ts
 * canglangLampGeometry) into world.lamps, drawn, lit by night and solid as the others; also 网师园's on 阔家头巷
 * (wangshi.ts wangshiClear, B249).
 */
export function addGardenLamps(world: WorldData, lamps: [number, number, number][], own = otherKeys): void {
  const keys = own.get(world) ?? new Set<string>();
  for (const l of lamps) { world.lamps.push(...l); keys.add(lampKey(l[0], l[1])); }
  own.set(world, keys);
}
/** Lamps of the garden-lamp shape put in by other landmarks than 沧浪亭 (cl-clear counts only its own). */
const otherKeys = new WeakMap<WorldData, Set<string>>();
/** Whether a lamp of world.lamps is drawn in the garden-lamp shape (沧浪亭街's, 网师园's: props.ts, posts.ts). */
export function isGardenLamp(world: WorldData, x: number, y: number): boolean {
  return isCanglangLamp(world, x, y) || (otherKeys.get(world)?.has(lampKey(x, y)) ?? false);
}

/** 沧浪亭街's own lamps among world.lamps (put there by canglangClear): drawn in their garden-lamp shape (props.ts). */
const lampKeys = new WeakMap<WorldData, Set<string>>();
const lampKey = (x: number, y: number) => `${x.toFixed(3)},${y.toFixed(3)}`;
export function isCanglangLamp(world: WorldData, x: number, y: number): boolean {
  return lampKeys.get(world)?.has(lampKey(x, y)) ?? false;
}

/**
 * 沧浪亭街's herringbone on to the water (二级清单「沧浪亭」第 6 项, ISSUES B247; ground_2019_h120_p-35, street_2019_h100,
 * streetE_2019_h240: grey brick wall to water, no kerb): the generator's strips run a lane's paving out to the walls only
 * (scripts/lib/laneWalls.mjs laneAprons), so on the water side, east of the bridge where the bank swings out past the
 * lane, bare ground showed. Strips on that side out to a hand short of the bank's edge, added to world.laneAprons in its
 * own format before anything reads them (terrain.ts, ground.ts, pavedStreets.ts: laneAprons.ts caches on first use).
 * Not on the bridge's foot (its steps stand there). Returns how many strips it added.
 */
export function canglangAprons(world: WorldData): number {
  const p = canglangPlan(world);
  if (!p) return 0;
  const wet = wetAt(world);
  let added = 0;
  world.roads.forEach((r, ri) => {
    if (r.hb !== 1 || r.nw !== 1) return;
    let cum = 0;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const ax = r.p[i], ay = r.p[i + 1], bx = r.p[i + 2], by = r.p[i + 3], L = Math.hypot(bx - ax, by - ay);
      if (L < 1 || Math.min(Math.hypot(ax - p.gate.ox, ay - p.gate.oy), Math.hypot(bx - p.gate.ox, by - p.gate.oy)) > 120) { cum += L; continue; }
      const tx = (bx - ax) / L, ty = (by - ay) / L;
      // Right of the line (side −1): toward the water if the water is that way.
      const nx = ty, ny = -tx, inner = r.w / 2 + 0.35;
      // (To the water a hand short, never across a house; the edge runs straight between samples, so a margin for the
      // bank's bends: invariants.mjs 巷边铺面压别的面.)
      const near = world.buildings.filter((b) => b.p.some((v, k) => k % 2 === 0 && Math.abs(v - (ax + bx) / 2) < L / 2 + 12 && Math.abs(b.p[k + 1] - (ay + by) / 2) < L / 2 + 12));
      const reach = (x: number, y: number) => {
        for (let d = inner; d < CL_RAIL_REACH + 1; d += 0.1) {
          const qx = x + nx * d, qy = y + ny * d;
          if (near.some((b) => inRing(b.p, qx, qy))) return null;
          if (wet(qx, qy)) return d - 0.4;
        }
        return null;
      };
      let run: number[] = [];
      const flush = () => {
        if (run.length >= 4) { world.laneAprons = [...(world.laneAprons ?? []), ri, -1, run.length / 2, ...run]; added++; }
        run = [];
      };
      for (let t = 0; t <= L + 1e-6; t += 0.25) {
        const tt = Math.min(t, L), x = ax + tx * tt, y = ay + ty * tt, d = reach(x, y);
        const bridge = Math.abs((x - p.gate.ox) * p.gate.ux + (y - p.gate.oy) * p.gate.uy) < 1.9;
        if (d === null || d < inner + 0.2 || bridge) { flush(); continue; }
        run.push(cum + tt, d);
      }
      flush();
      cum += L;
    }
  });
  return added;
}

/** Solid lines [x0, y0, x1, y1, top] for the gallery, the pavilion and its platform, the gate's trees and box balls. */
export function canglangColliders(world: WorldData): number[] {
  const p = canglangPlan(world);
  if (!p) return [];
  const out: number[] = [];
  const ringLines = (r: number[], top: number) => { for (let k = 0; k < r.length; k += 2) { const j = (k + 2) % r.length; out.push(r[k], r[k + 1], r[j], r[j + 1], top); } };
  for (const q of p.pieces) ringLines(pieceRing(q), q.floor + CL.gallery.eave + CL.gallery.rise);
  if (p.pavilion) ringLines(pavilionRing(p.pavilion), p.pavilion.floor + CL.pavilion.posts + 1);
  if (p.keyuanWall) { const f = p.keyuanWall.f; out.push(...at(f, 0, 0.15), ...at(f, p.keyuanWall.len, 0.15), KEYUAN_WALL + 0.3); }
  for (const g of gateGreens(world)) {
    const r = g.r, z = CL_GATE.landing + (g.tree ? 3 : 0.9);
    ringLines([g.x - r, g.y - r, g.x + r, g.y - r, g.x + r, g.y + r, g.x - r, g.y + r], z);
  }
  return out;
}

/** The raised landing before the gate, as a pad people stand on (Terrain.setPads; the bridge's deck is over it too). */
export function canglangPads(world: WorldData): { ring: number[]; y: number }[] {
  const p = canglangPlan(world);
  if (!p) return [];
  const f = p.gate, C = CL_GATE;
  return [{ ring: [...at(f, C.east, -0.35), ...at(f, C.west, -0.35), ...at(f, C.west, C.face), ...at(f, C.east, C.face)], y: C.landing + 0.01 }];
}

// ---------- drawing ----------

const WHITE = new THREE.Color('#efede7');
/** 可园's wall west of its gate (m). */
const KEYUAN_WALL = 2.7;
const PLINTH = new THREE.Color('#8b8a85');
const LACQUER = new THREE.Color('#6e2a1f');
const LACQUER_DARK = new THREE.Color('#4f1f17');
const STONE = new THREE.Color('#a3a097');
const STONE_DARK = new THREE.Color('#7f7c74');
const FRAME = new THREE.Color('#b9b6ae');
const TRUNK = new THREE.Color('#4a3f33');
const LEAF = new THREE.Color('#3f5a2c');
const LEAF_DARK = new THREE.Color('#2f4622');
const BOX = new THREE.Color('#2f4a24');
const UP = new THREE.Vector3(0, 1, 0);

/** A low-poly ball (an octahedron split once) at (x, y, z), radius r, squashed by `sq` upright. */
function ball(b: MeshBuilder, x: number, y: number, z: number, r: number, sq: number, c: THREE.Color, seed: number): void {
  const V = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const F = [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]];
  const jit = (v: number[], k: number) => { const s = 1 + 0.12 * Math.sin(seed * 7.1 + k * 3.3); return v.map((q) => q * s); };
  const mid = (a: number[], c2: number[]) => { const m = [(a[0] + c2[0]) / 2, (a[1] + c2[1]) / 2, (a[2] + c2[2]) / 2], l = Math.hypot(...m); return m.map((q) => q / l); };
  let k = 0;
  for (const [i, j, l] of F) {
    const a = V[i], c2 = V[j], d = V[l], ab = mid(a, c2), bc = mid(c2, d), ca = mid(d, a);
    for (const t of [[a, ab, ca], [ab, c2, bc], [ca, bc, d], [ab, bc, ca]]) {
      const q = t.map((v) => jit(v, k++)).map((v) => v3(x + v[0] * r, y + v[1] * r, z + v[2] * r * sq));
      const n = new THREE.Vector3().subVectors(q[1], q[0]).cross(new THREE.Vector3().subVectors(q[2], q[0])).normalize();
      b.tri(q[0], q[1], q[2], c, n);
    }
  }
}

/** One gallery piece: its stone base, the posts front and back, the middle wall round its windows, the roof. */
function drawPiece(b: MeshBuilder, q: Piece, seed: number): void {
  const k = new Kit(b, q.f, seed), G = CL.gallery, D = q.depth, F = q.floor, L = q.len;
  // The stone base (its face to the water hidden in part by the rubble piled before it), the floor's paving on top.
  k.box(0, L, -0.02, D, -0.4, F, STONE, Facade.Granite, false);
  k.box(-0.03, L + 0.03, -0.06, D + 0.04, F - 0.1, F, STONE_DARK);
  // Posts, front and back; a beam along each row under the eave, a low rail between the front posts.
  const hp = G.post / 2;
  for (const u of q.posts) for (const w of [0.16, D - 0.16]) k.box(u - hp, u + hp, w - hp, w + hp, F, F + G.eave, LACQUER);
  for (const w of [0.16, D - 0.16]) k.box(0, L, w - 0.08, w + 0.08, F + G.eave - 0.3, F + G.eave, LACQUER_DARK);
  for (let i = 0; i + 1 < q.posts.length; i++) {
    const a = q.posts[i] + hp, c = q.posts[i + 1] - hp;
    k.box(a, c, 0.1, 0.22, F + 0.42, F + 0.5, LACQUER);
    k.box(a, c, 0.12, 0.2, F, F + 0.08, LACQUER);
  }
  // The middle wall: white, a grey plinth, round each square window a light grey frame.
  const wm = D / 2, t = 0.1, h = G.win / 2, v0 = F + G.sill, v1 = v0 + G.win, top = F + G.wall;
  k.box(0, L, wm - t - 0.02, wm + t + 0.02, F, F + 0.22, PLINTH);
  let u = 0;
  for (const c of q.wins) {
    k.box(u, c - h, wm - t, wm + t, F + 0.22, top, WHITE);
    k.box(c - h, c + h, wm - t, wm + t, F + 0.22, v0, WHITE);
    k.box(c - h, c + h, wm - t, wm + t, v1, top, WHITE);
    for (const s of [-1, 1]) {
      const w0 = wm + s * t, w1 = wm + s * (t + 0.03), lo = Math.min(w0, w1), hi = Math.max(w0, w1);
      k.box(c - h - 0.08, c + h + 0.08, lo, hi, v0 - 0.08, v0, FRAME);
      k.box(c - h - 0.08, c + h + 0.08, lo, hi, v1, v1 + 0.08, FRAME);
      k.box(c - h - 0.08, c - h, lo, hi, v0, v1, FRAME);
      k.box(c + h, c + h + 0.08, lo, hi, v0, v1, FRAME);
    }
    u = c + h;
  }
  k.box(u, L, wm - t, wm + t, F + 0.22, top, WHITE);
  // Up to the roof between the beams: white.
  k.box(0, L, wm - t, wm + t, top, F + G.eave + 0.25, WHITE);
  // The roof: small grey tiles, a straight ridge, gable ends (the posts' rows carry on at a corner).
  k.roof(-0.3, L + 0.3, -G.out, D + G.out, F + G.eave, G.rise, 0, false, 0);
}

/** The pavilion out over the water: platform, rail, posts, a seat rail between them, its roof with the corners swept high. */
function drawPavilion(b: MeshBuilder, p: NonNullable<CanglangPlan['pavilion']>, seed: number): void {
  const k = new Kit(b, p.f, seed), P0 = CL.pavilion, F = p.floor, h = P0.half, [u0, u1, w0, w1] = p.platform;
  // The stone platform: a slab of dressed stone on square stone legs standing in the water (guanyu_2019_h163_z40), solid
  // down to the water only where it is over the land.
  k.box(u0, u1, w0, w1, F - 0.3, F, STONE, Facade.Granite, false);
  k.box(u0 - 0.04, u1 + 0.04, w0 - 0.06, w1 + 0.04, F - 0.12, F, STONE_DARK);
  for (const uu of [u0 + 0.2, (u0 + u1) / 2, u1 - 0.2]) for (const ww of [w0 + 0.2, (w0 + h) / 2, -h + 0.3]) k.box(uu - 0.14, uu + 0.14, ww - 0.14, ww + 0.14, WATER_LEVEL - 0.3, F - 0.3, STONE_DARK);
  k.box(u0, u1, -h + 0.15, w1, WATER_LEVEL - 0.3, F - 0.3, STONE, Facade.Granite, false);
  // The rail along the platform's front and sides out over the water: square stone posts, one thick rail.
  const rv = F + P0.rail;
  const rails: [number, number, number, number][] = [[u0 + 0.1, u1 - 0.1, w0 + 0.1, w0 + 0.1], [u0 + 0.1, u0 + 0.1, w0 + 0.1, -h], [u1 - 0.1, u1 - 0.1, w0 + 0.1, -h]];
  for (const [a, c, d, e] of rails) {
    const len = Math.hypot(c - a, e - d), n = Math.max(1, Math.round(len / 1.1));
    for (let i = 0; i <= n; i++) { const uu = a + ((c - a) * i) / n, ww = d + ((e - d) * i) / n; k.box(uu - 0.08, uu + 0.08, ww - 0.08, ww + 0.08, F, rv + 0.06, STONE); }
    k.box(Math.min(a, c) - 0.07, Math.max(a, c) + 0.07, Math.min(d, e) - 0.07, Math.max(d, e) + 0.07, rv - 0.12, rv, STONE);
  }
  // Four dark red posts, a beam round their tops, a seat rail (美人靠) on three sides, open toward the gallery (south).
  for (const su of [-1, 1]) for (const sw of [-1, 1]) k.box(su * h - 0.11, su * h + 0.11, sw * h - 0.11, sw * h + 0.11, F, F + P0.posts, LACQUER);
  for (const sw of [-1, 1]) k.box(-h, h, sw * h - 0.08, sw * h + 0.08, F + P0.posts - 0.28, F + P0.posts, LACQUER_DARK);
  for (const su of [-1, 1]) k.box(su * h - 0.08, su * h + 0.08, -h, h, F + P0.posts - 0.28, F + P0.posts, LACQUER_DARK);
  k.box(-h + 0.11, h - 0.11, -h - 0.06, -h + 0.1, F + 0.4, F + 0.48, LACQUER);
  for (const su of [-1, 1]) k.box(su * h - 0.08, su * h + 0.08, -h + 0.11, h - 0.11, F + 0.4, F + 0.48, LACQUER);
  for (let uu = -h + 0.3; uu < h - 0.2; uu += 0.28) k.box(uu - 0.025, uu + 0.025, -h - 0.02, -h + 0.06, F, F + 0.4, LACQUER_DARK);
  // The roof (guanyu_2019_h163_z40): high and steep, hollow slopes to a finial, the eaves curving up all the way to the
  // corners (pavilionRoof).
  pavilionRoof(k, F + P0.posts);
}

/** Where the pavilion's roof is over its floor: the eaves' middle, a corner's tip, the finial (CL.pavilion; for the checks). */
export function pavilionRoofHeights(P0: { posts: number; rise: number; sweep: number } = CL.pavilion): { eave: number; tip: number; top: number } {
  return { eave: P0.posts, tip: P0.posts + P0.sweep, top: P0.posts + P0.rise };
}

/**
 * A square pavilion's roof (攒尖) from its eaves at `eave`: four hollow faces rising to a finial, steep at the top and
 * flatter at the eaves; along each eave the line curves up and out to the corner (翘角), the hips following the corners
 * up, a dark ridge along each hip, the eaves' underside in shade.
 */
function pavilionRoof(k: Kit, eave: number): void {
  const P0 = CL.pavilion, E = P0.half + P0.eaves, N = 10, M = 8;
  // The four faces: outward (du, dw) and along (tu, tw) with the next face's corner at t = 1.
  const faces: [number, number, number, number][] = [[0, -1, 1, 0], [1, 0, 0, 1], [0, 1, -1, 0], [-1, 0, 0, -1]];
  const pt = (f: [number, number, number, number], t: number, r: number, drop = 0): number[] => {
    const q = Math.pow(Math.abs(t), 1.7), reach = E + P0.flare * q, ev = eave + P0.sweep * q;
    const eu = f[0] * reach + f[2] * t * reach, ew = f[1] * reach + f[3] * t * reach;
    // (Hollow: the height climbs slowly near the eaves and steeply near the top.)
    const top = eave + P0.rise, hgt = ev + (top - ev) * (0.25 * r + 0.75 * Math.pow(r, 2.1));
    return [eu * (1 - r), ew * (1 - r), hgt - drop];
  };
  const slant = Math.hypot(E, P0.rise);
  for (const f of faces) {
    const out = dir(k.f, f[0], f[1]).add(UP);
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
      const t0 = -1 + (2 * i) / N, t1 = -1 + (2 * (i + 1)) / N, r0 = j / M, r1 = (j + 1) / M;
      const uv = (t: number, r: number): [number, number] => [(t * E) / 2, r * slant];
      k.quad(pt(f, t0, r0), pt(f, t1, r0), pt(f, t1, r1), pt(f, t0, r1), PAV_TILE, out, { kind: Facade.Roof, seed: 7, uv: [uv(t0, r0), uv(t1, r0), uv(t1, r1), uv(t0, r1)] });
      // The eaves' underside, a little under the tiles, out to the wall line.
      if (j < 3) k.quad(pt(f, t0, r0, 0.07), pt(f, t1, r0, 0.07), pt(f, t1, r1, 0.07), pt(f, t0, r1, 0.07), EAVE_SHADE, DOWN_V);
    }
    // The eaves' edge: a dark strip along it.
    for (let i = 0; i < N; i++) {
      const t0 = -1 + (2 * i) / N, t1 = -1 + (2 * (i + 1)) / N, a = pt(f, t0, 0), c = pt(f, t1, 0);
      k.quad([a[0], a[1], a[2] - 0.12], [c[0], c[1], c[2] - 0.12], c, a, RIDGE_DARK, dir(k.f, f[0], f[1]));
    }
    // The hip from this face's corner at t = 1 up to the finial, a ridge of dark tiles; its tip turned up past the eaves.
    for (let j = 0; j < M; j++) k.beam(pt(f, 1, j / M, -0.06), pt(f, 1, (j + 1) / M, -0.06), 0.13, RIDGE_DARK);
    const c0 = pt(f, 1, 0), up = [c0[0] * 1.1, c0[1] * 1.1, c0[2] + 0.5];
    k.beam([c0[0], c0[1], c0[2] + 0.02], up, 0.1, RIDGE_DARK);
  }
  // The finial (宝顶): a short stack of rounder pieces.
  const top = eave + P0.rise;
  k.box(-0.16, 0.16, -0.16, 0.16, top - 0.05, top + 0.18, RIDGE_DARK);
  k.box(-0.11, 0.11, -0.11, 0.11, top + 0.18, top + 0.42, RIDGE_DARK);
  k.box(-0.05, 0.05, -0.05, 0.05, top + 0.42, top + 0.62, RIDGE_DARK);
}
const PAV_TILE = new THREE.Color('#ffffff');
const RIDGE_DARK = new THREE.Color('#2e3135');
const EAVE_SHADE = new THREE.Color('#5a524a');
const DOWN_V = new THREE.Vector3(0, -1, 0);

/** The white dado under a hall's lattice windows on its north face, a hand proud of it. */
function drawDado(b: MeshBuilder, world: WorldData, bi: number, e: number): void {
  const p = world.buildings[bi].p, n = p.length / 2, j = (e + 1) % n;
  const ax = p[e * 2], ay = p[e * 2 + 1], bx = p[j * 2], by = p[j * 2 + 1], L = Math.hypot(bx - ax, by - ay);
  const f: Frame = { ox: ax, oy: ay, ux: (bx - ax) / L, uy: (by - ay) / L };
  // (The face looks north: -w if the edge runs west, +w if east.)
  const k = new Kit(b, f, 3), o = bx < ax ? -1 : 1, W = (a: number) => [Math.min(0, o * a), Math.max(0, o * a)] as const;
  k.box(0.05, L - 0.05, ...W(0.07), -0.05, CL.dado, WHITE);
  k.box(0.05, L - 0.05, ...W(0.1), CL.dado - 0.05, CL.dado + 0.02, FRAME);
  k.box(0.05, L - 0.05, ...W(0.09), -0.05, 0.3, PLINTH);
}

/**
 * The ramp plank up the bridge's north steps (overview_2022-01_h191, bridge_2022-01_h200_p-20): a light grey stone slab
 * laid on the steps' nosings along the flight, at its west side, from the street to the slab's level, both ends on the
 * ground, not past the steps' side (judges b1 第 9 项: b1's dark board laid along the gate's line, not the flight's, its
 * foot out past the steps' side in the air). The flight (terrain.ts CANGLANG_BRIDGE, canals.ts drawnHeight): risers at
 * PJ_TREAD steps from s 0, the treads DECK_SKIN over the walking height; the slab level from s = s0 (Deck.level[0] 0).
 * Corners [x, y, z] of its top face (foot west, foot east, head east, head west) and its deck, or null.
 */
export function canglangPlank(world: WorldData, decks: readonly Deck[], street = CL.street): { top: number[][]; deck: Deck; lat: [number, number]; s: [number, number] } | null {
  const p = canglangPlan(world);
  if (!p) return null;
  const deck = decks.find((d) => d.level && d.plateau && Math.hypot(d.line.pts[d.line.pts.length - 2] - p.gate.ox, d.line.pts[d.line.pts.length - 1] - p.gate.oy) < 6);
  if (!deck) return null;
  const a = sampleAt(deck.line, 0, [0, 0, 0, 0]), c = sampleAt(deck.line, deck.s0, [0, 0, 0, 0]);
  const run = Math.hypot(c[0] - a[0], c[1] - a[1]), tx = (c[0] - a[0]) / run, ty = (c[1] - a[1]) / run;
  // (Across the flight: the side whose x is less, the west.)
  let nx = -ty, ny = tx;
  if (nx > 0) { nx = -nx; ny = -ny; }
  // (The nosings: the flight's foot at s 0 DECK_SKIN over DECK_BASE, then one riser up every PJ_TREAD to the slab.)
  const riser = CANGLANG_BRIDGE.rise / PJ_RISERS, nose0 = DECK_BASE + DECK_SKIN, slope = riser / PJ_TREAD;
  // (Its foot where the line on the nosings meets the street, its head on the slab's edge.)
  // (Its head where its top comes level with the slab's: flush with the bridge's deck, B247 第三批.)
  const s0 = -(nose0 - street) / slope, s1 = deck.s0 - PLANK_T / slope;
  const lat: [number, number] = [deck.hw - PLANK_SIDE - PLANK_WIDTH, deck.hw - PLANK_SIDE];
  const P3 = (sv: number, l: number) => [a[0] + tx * sv + nx * l, a[1] + ty * sv + ny * l, nose0 + slope * sv + PLANK_T];
  return { top: [P3(s0, lat[1]), P3(s0, lat[0]), P3(s1, lat[0]), P3(s1, lat[1])], deck, lat, s: [s0, s1] };
}
/** The plank: its width, how far in from the flight's side, its thickness (m). */
const PLANK_WIDTH = 0.55, PLANK_SIDE = 0.12;
export const PLANK_T = 0.08;

/**
 * The fill under the plank on both its sides: triangles [x, y, z] map corners each, between its underside (the line on
 * the steps' nosings) and the tread or street under it — one at the foot (street to the bottom step's nosing), one over
 * each tread (its nosing, the next riser's foot, the next nosing).
 */
export function canglangPlankFill(world: WorldData, decks: readonly Deck[]): [number[], number[], number[]][] {
  const pk = canglangPlank(world, decks);
  if (!pk) return [];
  const [F0, F1, H1] = pk.top, out: [number[], number[], number[]][] = [];
  const riser = CANGLANG_BRIDGE.rise / PJ_RISERS, nose0 = DECK_BASE + DECK_SKIN;
  // (Points on the plank's side at lat side 0 or 1, s along the flight: corners' lerp.)
  const at2 = (side: 0 | 1, s: number, z: number) => {
    const a = side ? F1 : F0, h = side ? H1 : pk.top[3], t = (s - pk.s[0]) / (pk.s[1] - pk.s[0]);
    return [a[0] + (h[0] - a[0]) * t, a[1] + (h[1] - a[1]) * t, z];
  };
  const slope = riser / PJ_TREAD, end = pk.s[1];
  for (const side of [0, 1] as const) {
    out.push([at2(side, pk.s[0], CL.street), at2(side, 0, CL.street), at2(side, 0, nose0)]);
    for (let k = 0; k < PJ_RISERS && k * PJ_TREAD < end; k++) {
      const s0 = k * PJ_TREAD, s1 = Math.min(end, (k + 1) * PJ_TREAD), h = nose0 + riser * k;
      out.push([at2(side, s0, h), at2(side, s1, h), at2(side, s1, nose0 + slope * s1)]);
    }
  }
  return out;
}

function drawPlank(b: MeshBuilder, world: WorldData, decks: readonly Deck[], gate: Frame): void {
  const pk = canglangPlank(world, decks);
  if (pk) {
    const [A, B2, C2, D] = pk.top.map(([x, y, z]) => v3(x, y, z));
    const n = new THREE.Vector3().subVectors(D, A).cross(new THREE.Vector3().subVectors(B2, A)).normalize();
    if (n.y < 0) n.negate();
    b.quad(A, B2, C2, D, PLANK, n);
    const low = (q: THREE.Vector3) => new THREE.Vector3(q.x, q.y - PLANK_T, q.z);
    const side = new THREE.Vector3().subVectors(A, B2).normalize();
    b.quad(low(A), A, D, low(D), PLANK_EDGE, side);
    b.quad(low(B2), B2, C2, low(C2), PLANK_EDGE, side.clone().negate());
    b.quad(low(A), low(B2), B2, A, PLANK_EDGE, new THREE.Vector3().subVectors(A, D).normalize());
    // Under it, solid down to each step and the street (bridge_2022-01_h200_p-20: one stone slab laid on the steps, no
    // daylight under it; a thin board over the open treads read as one fallen on them, blind looks b2 第 1 条): on each side
    // the triangle between its underside and the tread below, from the foot on the street to the top step. B247 第三批.
    // (And its head's end, from the top tread up to its top, level with the slab.)
    const tread = DECK_BASE + DECK_SKIN + (CANGLANG_BRIDGE.rise / PJ_RISERS) * Math.min(PJ_RISERS - 1, Math.floor(pk.s[1] / PJ_TREAD));
    const at0 = (q: THREE.Vector3) => new THREE.Vector3(q.x, tread, q.z);
    b.quad(at0(D), at0(C2), C2, D, PLANK_EDGE, new THREE.Vector3().subVectors(D, A).setY(0).normalize());
    for (const [x, y, z] of canglangPlankFill(world, decks)) for (const sg of [1, -1]) b.tri(v3(x[0], x[1], x[2]), v3(y[0], y[1], y[2]), v3(z[0], z[1], z[2]), PLANK_EDGE, side.clone().multiplyScalar(sg));
  }
  // Square granite slabs at the bridge's foot on the street (bridge_2022-01_h200_p-20, ground_2019_h120_p-35), in rows a
  // little wider than the steps, a hand proud of the herringbone.
  const wet = wetAt(world);
  let w = -0.5;
  while (w > -20 && !wet(...at(gate, 0, w))) w -= 0.1;
  while (w > -20 && wet(...at(gate, 0, w))) w -= 0.1;
  const S = 0.6, z = 0.115, w1 = w - 3 * PJ_TREAD, rows = 3, cols = 5;
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const u0 = (j - cols / 2) * S + 0.015, u1 = u0 + S - 0.03, a0 = w1 - (i + 1) * S + 0.015, a1 = a0 + S - 0.03;
    const c = SLAB[(i * 3 + j * 7) % SLAB.length];
    b.quad(v3(...at(gate, u0, a1), z), v3(...at(gate, u1, a1), z), v3(...at(gate, u1, a0), z), v3(...at(gate, u0, a0), z), c, UP);
  }
}
const SLAB = [new THREE.Color('#8e8b83'), new THREE.Color('#85827a'), new THREE.Color('#96938b')];
const PLANK = new THREE.Color('#aaa79f');
const PLANK_EDGE = new THREE.Color('#85827a');

/** The gate's two slim trees and two clipped box balls on the landing. */
function drawGreens(b: MeshBuilder, world: WorldData): void {
  const L = CL_GATE.landing;
  gateGreens(world).forEach((g, i) => {
    if (!g.tree) { ball(b, g.x, g.y, L + 0.42, g.r, 0.95, BOX, i); return; }
    // A slim trunk leaning a little, two branches up and out, a light crown of a few clumps.
    const lean = i % 2 ? 0.12 : -0.1;
    const top = v3(g.x + lean, g.y, L + 2.6);
    const trunk = (a: THREE.Vector3, c: THREE.Vector3, t: number) => {
      const d = c.clone().sub(a).normalize(), s1 = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize(), s2 = new THREE.Vector3().crossVectors(d, s1).normalize();
      const C = (p: THREE.Vector3, i2: number, j2: number) => p.clone().addScaledVector(s1, i2 * t).addScaledVector(s2, j2 * t);
      for (const [i0, j0, i1, j1, nn] of [[1, 1, 1, -1, s1], [-1, -1, -1, 1, s1.clone().negate()], [1, 1, -1, 1, s2], [1, -1, -1, -1, s2.clone().negate()]] as [number, number, number, number, THREE.Vector3][]) b.quad(C(a, i0, j0), C(a, i1, j1), C(c, i1, j1), C(c, i0, j0), TRUNK, nn);
    };
    trunk(v3(g.x, g.y, L), top, 0.07);
    // (Map x, north, height: v3 turns them into three's axes.)
    const tips: [number, number, number][] = [[g.x + lean + 0.7, g.y + 0.2, L + 3.5], [g.x + lean - 0.6, g.y - 0.15, L + 3.7], [g.x + lean * 2, g.y + 0.1, L + 4.0]];
    for (const t2 of tips) trunk(top, v3(...t2), 0.04);
    tips.forEach((t2, k2) => ball(b, t2[0], t2[1], t2[2] + 0.1, 0.55 - k2 * 0.06, 0.65, k2 % 2 ? LEAF_DARK : LEAF, i * 5 + k2));
  });
}

/** A number in [0, 1) by place (centimetres) and a key: an integer hash (the sine one ran in streaks along a bank). */
const hash3 = (x: number, y: number, k: number) => {
  let h = Math.imul(Math.round(x * 100) | 0, 0x27d4eb2d) ^ Math.imul(Math.round(y * 100) | 0, 0x165667b1) ^ Math.imul(k | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** One stone of a rubble face: its box along the run (u) and up (v), how far its middle stands out, its shade (0–1). */
export interface RubbleStone { u0: number; u1: number; v0: number; v1: number; out: number; shade: number }

/**
 * A rubble face's stones (乱石驳岸, overview_2022-01_h191, west_2022-09_h200, gate_2022-01_h193_z40: from the water to the
 * top the bank is stones of every size laid against each other, not a wall with stones before it; judges b1 第 2 项, and
 * the blind looks: stones hung half way up a flat wall, thin ones stacked into towers, a row of teeth evenly spaced). Rows
 * of uneven height from `foot` to `top`, each filled along the run with stones of uneven length, every one resting on the
 * row under it (the row's foot, give or take a joint), by place (x0, y0: the run's start), so nothing else's moves.
 */
export function rubbleStones(L: number, foot: number, top: number, x0: number, y0: number): RubbleStone[] {
  const out: RubbleStone[] = [];
  let v = foot, row = 0;
  while (v < top - 1e-6 && row < 40) {
    let h = 0.19 + hash3(x0, y0, 100 + row) * 0.2;
    if (top - (v + h) < 0.13) h = top - v;
    let u = 0, k = 0;
    while (u < L - 1e-6 && k < 400) {
      const r = hash3(x0 + u * 1.7, y0 + row * 0.9, 300 + k);
      // (Most small to middling, now and then a long one: a fat tail, not an even spread.)
      let w = 0.2 + r * r * 0.75 + (r > 0.85 ? 0.25 : 0);
      if (L - (u + w) < 0.14) w = L - u;
      out.push({ u0: u, u1: u + w, v0: v, v1: v + h, out: 0.035 + hash3(x0 + u, y0 - v, 7) * 0.075, shade: hash3(x0 - u, y0 + v, 11) });
      u += w;
      k++;
    }
    v += h;
    row++;
  }
  return out;
}

/** Rubble greys and browns (dry), and the damp ones near the water. */
const RUBBLE = ['#7b7568', '#6b665b', '#868070', '#5f5b51', '#8f8877', '#716a5c', '#7f7a6e'].map((c) => new THREE.Color(c));
const RUBBLE_DAMP = new THREE.Color('#47493f');
/** How far a rubble face's back stands in from its line: its stones' boss at most (RubbleStone.out ≤ 0.11) and a hand. */
/** 面水轩 (buildings.ts addBuilding) and its corners' size (RoofStyle.flick: the horn's tip 0.75 of it up, under half a metre; B247 第三批). */
export const CANGLANG_HALL = '面水轩', CANGLANG_HALL_FLICK = 0.6;
export const RUBBLE_BACK = 0.13;
const MORTAR = new THREE.Color('#2e2d29');
/** How far a rubble face's backing runs on past each end of its run (closing the corners between runs). */
export const RUBBLE_LAP = 0.15;
const LEAVES = ['#3d5a2a', '#4a6a30', '#33502a', '#56723a'].map((c) => new THREE.Color(c));

/**
 * A rubble face from (ax, ay) along (ux, uy) for L, looking out along (nx, ny) (toward the water), from `foot` to `top`:
 * the joints dark behind, each stone a low rounded boss (eight points round its edge, its middle standing out), the top
 * row's stones lying back a hand into the ground at the top, grass in some joints and creepers hanging down here and there.
 */
export function drawRubble(b: MeshBuilder, ax: number, ay: number, ux: number, uy: number, nx: number, ny: number, L: number, foot: number, top: number): void {
  if (L < 0.05) return;
  // (Set back so that its stones stand out no further than the bank's line, the water's edge: the ground's sheet at y 0
  // runs on to that edge, hidden over the water by its stencil (ground.ts cutByWater); stones out over the water left a
  // strip of it showing in front of them, seen as a thin cyan line along the bank and the landing, B247 第二批.)
  const Q = (u: number, v: number, o: number) => v3(ax + ux * u + nx * (o - RUBBLE_BACK), ay + uy * u + ny * (o - RUBBLE_BACK), v);
  const face = v3(nx, ny, 0);
  // (The dark backing runs on a little past both ends: where the bank turns, two runs' backs, each set back along its own
  // normal, left a slit between them at the corner, the ground's sheet showing through it as a pale green line from the
  // top to the water, blind looks b2 第 12 条; B247 第三批.)
  b.quad(Q(-RUBBLE_LAP, foot, 0), Q(L + RUBBLE_LAP, foot, 0), Q(L + RUBBLE_LAP, top, 0), Q(-RUBBLE_LAP, top, 0), MORTAR, face);
  const stones = rubbleStones(L, foot, top, ax, ay);
  const damp = WATER_LEVEL + 0.4;
  const col = new THREE.Color();
  for (const st of stones) {
    const j = 0.022, w = st.u1 - st.u0, h = st.v1 - st.v0, r = Math.min(w, h) * (0.18 + st.shade * 0.2);
    const u0 = st.u0 + j, u1 = st.u1 - j, v0 = st.v0 + j, v1 = st.v1 - j;
    const jit = (k: number) => (hash3(ax + st.u0 * 3.1, ay + st.v0 * 2.3, 40 + k) - 0.5) * 0.05;
    const ring: [number, number][] = [[u0 + r, v0], [u1 - r, v0], [u1, v0 + r], [u1, v1 - r], [u1 - r, v1], [u0 + r, v1], [u0, v1 - r], [u0, v0 + r]];
    const pts = ring.map(([u, v], k) => Q(Math.min(L, Math.max(0, u + jit(k))), Math.max(foot, v + jit(k + 8) * 0.6), 0.012));
    const mid = Q((u0 + u1) / 2, (v0 + v1) / 2, st.out);
    col.copy(RUBBLE[Math.floor(st.shade * RUBBLE.length) % RUBBLE.length]);
    if (st.v1 < damp) col.lerp(RUBBLE_DAMP, 0.6);
    for (let k = 0; k < 8; k++) b.tri(mid, pts[k], pts[(k + 1) % 8], col, face);
    // The top row: the stone lies back into the ground, its top a hand over the paving or the grass.
    if (st.v1 >= top - 1e-6) {
      const tz = top + 0.015 + st.shade * 0.02;
      // (Its top falls a little toward the water and is no paler than its face: a flat pale top read from low down as a
      // cyan line along the bank, the sky in it, B247 第二批.)
      b.quad(Q(u0 + r * 0.5, tz - 0.03, st.out * 0.6), Q(u1 - r * 0.5, tz - 0.03, st.out * 0.6), Q(u1 - r * 0.5, tz, -0.3), Q(u0 + r * 0.5, tz, -0.3), col.clone().multiplyScalar(0.9), UP);
      b.quad(pts[4], pts[5], Q(u0 + r * 0.5, tz, st.out * 0.6), Q(u1 - r * 0.5, tz, st.out * 0.6), col, face.clone().add(UP));
    }
    // Grass in a joint now and then (the higher, drier rows).
    const g = hash3(ax + st.u1 * 2.9, ay + st.v1 * 1.3, 60);
    if (g < 0.16 && st.v1 > damp) {
      const c = LEAVES[Math.floor(g * 25) % LEAVES.length];
      for (let k = 0; k < 5; k++) {
        const a = (hash3(ax + st.u1, ay + k, 61) - 0.5) * 1.6, len = 0.22 + hash3(ax + k, ay + st.v1, 62) * 0.25;
        const base = Q(st.u1 + (k - 2) * 0.025, st.v1, 0.03), tip = Q(st.u1 + Math.sin(a) * len * 0.6, st.v1 + Math.cos(a) * len * 0.5 + 0.05, 0.08 + len * 0.5);
        const side = Q(st.u1 + (k - 2) * 0.025 + 0.03, st.v1, 0.03);
        b.tri(base, side, tip, c, face);
      }
    }
  }
  // Creepers hanging from the top here and there (west_2022-09_h200, westend_2019_h170).
  for (let u = 0.4; u < L - 0.2; u += 0.7) {
    const hv = hash3(ax + u * 1.3, ay - u, 80);
    if (hv > 0.3) continue;
    const len = 0.4 + hash3(ax + u, ay + u, 81) * 0.8, uu = u + (hash3(ax, ay + u, 82) - 0.5) * 0.4;
    for (let d = 0; d < len; d += 0.09) {
      const c = LEAVES[Math.floor(hash3(ax + uu + d, ay, 83) * LEAVES.length)];
      const cu = uu + Math.sin(d * 5 + u) * 0.05, cv = top - d, s2 = 0.07 + hash3(ax + d, ay + uu, 84) * 0.04;
      b.quad(Q(cu - s2, cv - s2, 0.09), Q(cu + s2, cv - s2 * 0.6, 0.09), Q(cu + s2 * 0.8, cv + s2, 0.1), Q(cu - s2 * 0.7, cv + s2 * 0.8, 0.1), c, face);
    }
  }
}

/** A bank run of 沧浪亭's (canglangRubbleAt; canals.ts addCanalStone draws it so): rubble from under the water to the ground's top beside it. */
export function drawRubbleRun(b: MeshBuilder, r: { ax: number; ay: number; bx: number; by: number; nx: number; ny: number }, top: number = CL.rubble.top): void {
  const L = Math.hypot(r.bx - r.ax, r.by - r.ay);
  drawRubble(b, r.ax, r.ay, (r.bx - r.ax) / L, (r.by - r.ay) / L, r.nx, r.ny, L, CL.rubble.foot, top);
}

/**
 * The houses west of the garden (plan.westEnd): on each face on the water, a row of dark red lattice windows over a white
 * sill and creepers up the wall (westend_2019_h170, street_2019_h100), no door.
 */
function drawWestEnd(b: MeshBuilder, world: WorldData, bi: number, e: number): void {
  const p = world.buildings[bi].p, n = p.length / 2, j = (e + 1) % n;
  const ax = p[e * 2], ay = p[e * 2 + 1], bx = p[j * 2], by = p[j * 2 + 1], L = Math.hypot(bx - ax, by - ay);
  const f: Frame = { ox: ax, oy: ay, ux: (bx - ax) / L, uy: (by - ay) / L };
  const k = new Kit(b, f, 4), o = bx < ax ? -1 : 1, W = (a: number) => [Math.min(0, o * a), Math.max(0, o * a)] as const;
  for (const [u0, u1] of westWindows(L)) {
    k.box(u0 - 0.07, u1 + 0.07, ...W(0.07), WEST_WIN.sill - 0.08, WEST_WIN.sill, FRAME);
    k.box(u0 - 0.06, u1 + 0.06, ...W(0.06), WEST_WIN.sill + WEST_WIN.h, WEST_WIN.sill + WEST_WIN.h + 0.08, RED_FRAME);
    for (const uu of [u0 - 0.06, u1]) k.box(uu, uu + 0.06, ...W(0.06), WEST_WIN.sill, WEST_WIN.sill + WEST_WIN.h, RED_FRAME);
    // The leaves: dark behind, a lattice of thin red-brown bars, a middle stile.
    const s0 = WEST_WIN.sill, s1 = s0 + WEST_WIN.h;
    k.box(u0, u1, ...W(0.025), s0, s1, WIN_DARK);
    for (let uu = u0 + 0.11; uu < u1 - 0.05; uu += 0.11) k.box(uu - 0.012, uu + 0.012, ...W(0.045), s0, s1, LATTICE);
    for (let vv = s0 + 0.14; vv < s1 - 0.05; vv += 0.14) k.box(u0, u1, ...W(0.045), vv - 0.012, vv + 0.012, LATTICE);
    k.box((u0 + u1) / 2 - 0.03, (u0 + u1) / 2 + 0.03, ...W(0.055), s0, s1, RED_FRAME);
  }
  // Creepers: leaves in clumps from the foot up, thicker low down, by place.
  for (let u = 0.2; u < L - 0.2; u += 0.32) {
    const hv = hash3(ax + u * 2.1, ay + u, 90);
    if (hv > 0.55) continue;
    const reach = 0.6 + hash3(ax - u, ay, 91) * 2.2;
    for (let v = 0.1; v < reach; v += 0.16) {
      const c = LEAVES[Math.floor(hash3(ax + u, ay + v, 92) * LEAVES.length)];
      const cu = u + (hash3(ax + v, ay - u, 93) - 0.5) * 0.3, s2 = 0.09 + hash3(ax + v, ay + u, 94) * 0.05, d = o * (0.03 + hash3(ax, ay + v + u, 95) * 0.04);
      // (Clear of the windows: a creeper runs up the wall between them and over the sill's line only beside them.)
      if (westWindows(L).some(([a, c]) => cu > a - 0.12 && cu < c + 0.12 && v > WEST_WIN.sill - 0.1)) continue;
      k.quad([cu - s2, d, v - s2], [cu + s2, d, v - s2 * 0.5], [cu + s2 * 0.7, d, v + s2], [cu - s2 * 0.8, d, v + s2 * 0.7], c, dir(f, 0, o));
    }
  }
}
/** The west houses' windows: sill and height over the ground, width and the gap between them (westend_2019_h170). */
const WEST_WIN = { sill: 0.85, h: 1.35, w: 1.0, gap: 0.35 };
const RED_FRAME = new THREE.Color('#5b2a1f');
const LATTICE = new THREE.Color('#6a3527');
const WIN_DARK = new THREE.Color('#1f1a17');
/** The windows' [u0, u1] along a face L long: as many as fit, centred, a margin at each end. */
function westWindows(L: number): [number, number][] {
  const n = Math.floor((L - 0.8 + WEST_WIN.gap) / (WEST_WIN.w + WEST_WIN.gap));
  if (n < 1) return [];
  const span = n * WEST_WIN.w + (n - 1) * WEST_WIN.gap, a = (L - span) / 2;
  return Array.from({ length: n }, (_, i) => [a + i * (WEST_WIN.w + WEST_WIN.gap), a + i * (WEST_WIN.w + WEST_WIN.gap) + WEST_WIN.w]);
}

/**
 * 面水轩's long windows (fulang_2019_h215_z45: a ring of narrow dark lattice leaves from the floor to the eaves; judges b1
 * 第 3 项: b1's four big pale squares over black boards, brighter by night): the faces' rectangles [frame, length, low,
 * high] a hand in front of each wall (the texture's leaves on them, buildCanglang), and its two gables (山花) white with a
 * round ornament: [frame (u across the gable), half its foot, its foot's and top's heights].
 */
export function hallWindows(world: WorldData): { faces: { f: Frame; len: number; v0: number; v1: number }[]; gables: { f: Frame; half: number; v0: number; v1: number }[] } {
  const p = canglangPlan(world), hall = p ? world.buildings.findIndex((b) => b.n != null && world.names[b.n] === '面水轩' && nearRing(p.garden, ...centre(b.p), 2)) : -1;
  if (hall < 0) return { faces: [], gables: [] };
  const b = world.buildings[hall], q = b.p, n = q.length / 2;
  let area = 0;
  for (let k = 0; k < q.length; k += 2) { const j = (k + 2) % q.length; area += q[k] * q[j + 1] - q[j] * q[k + 1]; }
  const faces: { f: Frame; len: number; v0: number; v1: number }[] = [];
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n, ax = q[k * 2], ay = q[k * 2 + 1], bx = q[j * 2], by = q[j * 2 + 1], L = Math.hypot(bx - ax, by - ay);
    if (L < 0.8) continue;
    const ux = (bx - ax) / L, uy = (by - ay) / L, ox = area > 0 ? uy : -uy, oy = area > 0 ? -ux : ux;
    // (A hand out from the wall: w here is outward.)
    faces.push({ f: { ox: ax + ox * 0.04, oy: ay + oy * 0.04, ux, uy }, len: L, v0: 0.06, v1: b.h - 0.12 });
  }
  const gables: { f: Frame; half: number; v0: number; v1: number }[] = [];
  const g = b.g;
  if (g && g[5] === 3) {
    // (As buildings.ts addPitchedRoof draws a garden hall's 歇山 (style { pitch: 0.58 }, its eaves 0.9 out): the gable at
    // u = ±gx stands from midY to the ridge, half as wide as W − half.)
    const [cx, cy, ang, hl, hw] = g, over = 0.9, L = hl + over, W = hw + over, rise = Math.max(Math.min(hw * 0.62, 7), 0), eaveY = b.h - (rise / W) * over;
    const gx = Math.max(L - W * 0.5, L * 0.35), half = L - gx, midY = eaveY + (rise * half) / W;
    const c = Math.cos(ang), s2 = Math.sin(ang);
    for (const su of [1, -1]) {
      // (Its frame: u across the gable, w outward along the roof's axis.)
      const ox = cx + c * su * (gx + 0.03), oy = cy + s2 * su * (gx + 0.03);
      gables.push({ f: { ox, oy, ux: -s2 * su, uy: c * su }, half: W - half - 0.05, v0: midY + 0.02, v1: eaveY + rise - 0.06 });
    }
  }
  return { faces, gables };
}

/** The gallery, the pavilion, the halls' dado, the round window's wall, the gate's trees and box balls, the bank's grass. */
export function addCanglang(world: WorldData, chunkAt: (x: number, y: number) => MeshBuilder, decks: readonly Deck[] = []): void {
  const p = canglangPlan(world);
  if (!p) return;
  p.pieces.forEach((q, i) => drawPiece(chunkAt(...at(q.f, q.len / 2, q.depth / 2)), q, 71 + i));
  if (p.pavilion) drawPavilion(chunkAt(p.pavilion.f.ox, p.pavilion.f.oy), p.pavilion, 77);
  for (const [bi, e] of p.dados) drawDado(chunkAt(...centre(world.buildings[bi].p)), world, bi, e);
  if (p.round) {
    const k = new Kit(chunkAt(p.round.f.ox, p.round.f.oy), p.round.f, 5), L = p.round.len, hh = 3.3;
    // The white wall over the hall's east end, a hand proud of its face (outward: -w), up under its eave.
    k.box(-p.round.ext, L, -0.12, -0.01, -0.05, hh, WHITE);
    k.box(-p.round.ext - 0.02, L, -0.15, -0.01, -0.05, 0.38, PLINTH);
    // East of the hall's end on to the pier's low wall (ext): the wall full thick, its own small tiled top.
    if (p.round.ext > 0.05) {
      k.box(-p.round.ext, 0, -0.12, 0.3, -0.05, hh, WHITE);
      k.box(-p.round.ext - 0.06, 0.04, -0.2, 0.38, hh, hh + 0.1, STONE_DARK);
      k.roof(-p.round.ext - 0.06, 0.04, -0.26, 0.44, hh + 0.1, 0.2, 0, false, 0);
    }
  }
  for (const [bi, e] of p.westEnd) drawWestEnd(chunkAt(...centre(world.buildings[bi].p)), world, bi, e);
  // The gate's landing: its face to the water rubble as the bank's (gate_2022-01_h193_z40), not a dressed edge.
  {
    const g = p.gate, C = CL_GATE, [ax, ay] = at(g, C.east, -0.35);
    drawRubble(chunkAt(g.ox, g.oy), ax, ay, g.ux, g.uy, g.uy, -g.ux, C.west - C.east, CL.rubble.foot, C.landing);
    // Its two ends likewise, from the front back to the wall's face (scenicGates.ts clGateParts.sides): b3's flat grey ends
    // hung down past the rubble beside the end walls (cl-gate-W x 820–850; B247 收尾).
    for (const sd of clGateParts(C).sides) {
      const [sx, sy] = at(g, sd.u, sd.w0);
      drawRubble(chunkAt(g.ox, g.oy), sx, sy, -g.uy, g.ux, sd.s * g.ux, sd.s * g.uy, sd.w1 - sd.w0, CL.rubble.foot, C.landing);
    }
    // And under the bridge's south end, in front of the deck's own dressed end wall there (judges b1 第 2 项: square
    // blocks under the bridge's end; gate_2022-01_h193_z40: rubble under it as along the bank), up under its slab's edge.
    const hw = (canglangPlank(world, decks)?.deck.hw ?? 1.25) + 0.08, [bx, by] = at(g, -hw, -0.35 - 0.16);
    drawRubble(chunkAt(g.ox, g.oy), bx, by, g.ux, g.uy, g.uy, -g.ux, 2 * hw, CL.rubble.foot, 0.4);
  }
  if (p.keyuanWall) {
    // 可园's white wall where the generator's house stood (keyuan_2022-01_h20): white, a grey plinth, small grey tiles on top.
    const f = p.keyuanWall.f, L = p.keyuanWall.len, k = new Kit(chunkAt(f.ox, f.oy), f, 6), H = KEYUAN_WALL;
    k.box(0, L, 0, 0.3, -0.05, H, WHITE);
    k.box(-0.01, L + 0.01, -0.02, 0.32, -0.05, 0.45, PLINTH);
    k.box(-0.05, L + 0.05, -0.12, 0.42, H, H + 0.1, STONE_DARK);
    k.roof(-0.05, L + 0.05, -0.18, 0.48, H + 0.1, 0.22, 0, false, 0);
  }
  drawGreens(chunkAt(p.gate.ox, p.gate.oy), world);
  drawPlank(chunkAt(p.gate.ox, p.gate.oy), world, decks, p.gate);
}

// ---------- lattices ----------

/** How many lattices latticeCanvas draws. */
export const LATTICES = 16;

/** Sixteen square lattices, each a cell of a 4 × 4 canvas, light grey on transparent (the gallery's windows, each its own). */
function latticeCanvas(): HTMLCanvasElement {
  const C = 256, c = document.createElement('canvas');
  c.width = C * 4;
  c.height = C * 4;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#d9d6ce';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const line = (x0: number, y0: number, x1: number, y1: number) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  const draws: ((g: CanvasRenderingContext2D) => void)[] = [
    // 冰裂纹
    (g) => { g.lineWidth = 9; const pts: [number, number][] = []; for (let k = 0; k < 14; k++) pts.push([20 + ((k * 97) % 216), 20 + ((k * 53) % 216)]); for (let k = 0; k < pts.length; k++) { const a = pts[k], b2 = pts[(k * 5 + 3) % pts.length]; line(a[0], a[1], b2[0], b2[1]); } },
    // 万字
    (g) => { g.lineWidth = 10; const s = 64; for (let y = 0; y < C; y += s) for (let x = 0; x < C; x += s) { g.beginPath(); g.moveTo(x + 8, y + 8); g.lineTo(x + s - 8, y + 8); g.lineTo(x + s - 8, y + s / 2); g.lineTo(x + s / 2, y + s / 2); g.lineTo(x + s / 2, y + s - 8); g.lineTo(x + 8, y + s - 8); g.stroke(); } },
    // 菱花
    (g) => { g.lineWidth = 9; for (let k = -C; k <= 2 * C; k += 46) { line(k, 0, k + C, C); line(k + C, 0, k, C); } },
    // 海棠
    (g) => { g.lineWidth = 8; for (let y = 0; y <= C; y += 64) for (let x = 0; x <= C; x += 64) { g.beginPath(); g.arc(x, y, 44, 0, Math.PI * 2); g.stroke(); } },
    // 套方
    (g) => { g.lineWidth = 9; for (let r = 28; r < 190; r += 36) { g.beginPath(); g.moveTo(128, 128 - r); g.lineTo(128 + r, 128); g.lineTo(128, 128 + r); g.lineTo(128 - r, 128); g.closePath(); g.stroke(); } },
    // 六角
    (g) => { g.lineWidth = 8; const r = 34, hh = r * Math.sqrt(3); for (let row = -1; row < 6; row++) for (let col = -1; col < 6; col++) { const cx = col * r * 1.5, cy = row * hh + (col % 2 ? hh / 2 : 0); g.beginPath(); for (let k = 0; k <= 6; k++) { const a = (k / 6) * Math.PI * 2; const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a); if (k) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); } },
    // 圆中套方
    (g) => { g.lineWidth = 9; g.beginPath(); g.arc(128, 128, 78, 0, Math.PI * 2); g.stroke(); g.strokeRect(92, 92, 72, 72); for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + Math.PI / 4; line(128 + Math.cos(a) * 52, 128 + Math.sin(a) * 52, 128 + Math.cos(a) * 180, 128 + Math.sin(a) * 180); } },
    // 步步锦
    (g) => { g.lineWidth = 10; for (let k = 0; k < 4; k++) { const o = 22 + k * 28; g.strokeRect(o, o, C - 2 * o, C - 2 * o); } },
    // 四瓣花
    (g) => { g.lineWidth = 9; for (const [x, y] of [[0, 0], [C, 0], [0, C], [C, C], [128, 128]]) { g.beginPath(); g.arc(x, y, 92, 0, Math.PI * 2); g.stroke(); } },
    // 方格嵌小方
    (g) => { g.lineWidth = 8; for (const x of [64, 128, 192]) { line(x, 0, x, C); line(0, x, C, x); } g.lineWidth = 7; for (const x of [64, 128, 192]) for (const y of [64, 128, 192]) g.strokeRect(x - 16, y - 16, 32, 32); },
    // 直棂
    (g) => { g.lineWidth = 9; for (let x = 32; x < C; x += 32) line(x, 0, x, C); for (const y of [80, 176]) line(0, y, C, y); },
    // 波纹 (waves)
    (g) => { g.lineWidth = 9; for (let y = 24; y < C; y += 42) { g.beginPath(); for (let x = 0; x <= C; x += 8) { const yy = y + Math.sin((x / C) * Math.PI * 4) * 14; if (x) g.lineTo(x, yy); else g.moveTo(x, yy); } g.stroke(); } },
    // 回纹
    (g) => { g.lineWidth = 9; for (const [x, y] of [[0, 0], [128, 0], [0, 128], [128, 128]]) { g.beginPath(); g.moveTo(x + 16, y + 112); g.lineTo(x + 16, y + 16); g.lineTo(x + 112, y + 16); g.lineTo(x + 112, y + 112); g.lineTo(x + 44, y + 112); g.lineTo(x + 44, y + 44); g.lineTo(x + 84, y + 44); g.lineTo(x + 84, y + 84); g.stroke(); } },
    // 套环 (interlocking rings)
    (g) => { g.lineWidth = 8; for (let y = 0; y <= C; y += 64) for (let x = 0; x <= C; x += 64) { g.beginPath(); g.arc(x + 32, y, 32, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(x, y + 32, 32, 0, Math.PI * 2); g.stroke(); } },
    // 梅花
    (g) => { g.lineWidth = 9; for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2 - Math.PI / 2; g.beginPath(); g.arc(128 + Math.cos(a) * 52, 128 + Math.sin(a) * 52, 40, 0, Math.PI * 2); g.stroke(); } g.beginPath(); g.arc(128, 128, 22, 0, Math.PI * 2); g.stroke(); for (const x of [0, C]) line(x, 0, x, C); },
    // 十字
    (g) => { g.lineWidth = 10; for (let y = 32; y < C; y += 64) for (let x = 32; x < C; x += 64) { line(x - 22, y, x + 22, y); line(x, y - 22, x, y + 22); } for (let k = 0; k <= C; k += 64) { line(k, 0, k, C); line(0, k, C, k); } },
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

/** The round window by the gate's pier: a grey ring round a lattice of rings and diamonds, dark behind, on the white wall. */
function roundCanvas(): HTMLCanvasElement {
  const S = 512, c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  // (Nothing outside the ring: the wall's own whitewash shows round it, lit by the lamps at night as the rest of the wall.
  // A white square here stayed unlit by night, a grey square round the window, blind looks b2 第 4 条; B247 第三批.)
  g.clearRect(0, 0, S, S);
  g.save();
  g.beginPath();
  g.arc(S / 2, S / 2, S * 0.44, 0, Math.PI * 2);
  g.clip();
  g.fillStyle = '#26282a';
  g.fillRect(0, 0, S, S);
  g.strokeStyle = '#dcd9d0';
  g.lineWidth = 12;
  for (let r = 40; r < S * 0.45; r += 58) { g.beginPath(); g.arc(S / 2, S / 2, r, 0, Math.PI * 2); g.stroke(); }
  for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; g.beginPath(); g.moveTo(S / 2 + Math.cos(a) * 40, S / 2 + Math.sin(a) * 40); g.lineTo(S / 2 + Math.cos(a) * S * 0.44, S / 2 + Math.sin(a) * S * 0.44); g.stroke(); }
  g.restore();
  g.strokeStyle = '#a9a59c';
  g.lineWidth = 22;
  g.beginPath();
  g.arc(S / 2, S / 2, S * 0.44, 0, Math.PI * 2);
  g.stroke();
  return c;
}

/** 面水轩's tall leaf (one, repeated round the hall): a dark brown frame, fine dark lattice over the dark inside, a low board panel. */
function leafCanvas(): HTMLCanvasElement {
  const W = 128, H = 512, c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#4a3326';
  g.fillRect(0, 0, W, H);
  const lo = H * 0.78;
  g.fillStyle = '#1d1a17';
  g.fillRect(12, 14, W - 24, lo - 22);
  g.strokeStyle = '#5a4030';
  g.lineWidth = 4;
  for (let x = 12 + 15; x < W - 12; x += 15) { g.beginPath(); g.moveTo(x, 14); g.lineTo(x, lo - 8); g.stroke(); }
  for (let y = 14 + 18; y < lo - 8; y += 18) { g.beginPath(); g.moveTo(12, y); g.lineTo(W - 12, y); g.stroke(); }
  g.fillStyle = '#3e2b20';
  g.fillRect(16, lo + 8, W - 32, H - lo - 22);
  g.strokeStyle = '#2b1e16';
  g.lineWidth = 3;
  g.strokeRect(16, lo + 8, W - 32, H - lo - 22);
  g.strokeStyle = '#2a1d15';
  g.lineWidth = 6;
  g.strokeRect(3, 3, W - 6, H - 6);
  return c;
}

/** 面水轩's gable: white, a grey round ornament in its middle, a dark line along its foot (alpha: only the triangle is drawn by the mesh). */
function gableCanvas(): HTMLCanvasElement {
  const S = 256, c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ebe8e1';
  g.fillRect(0, 0, S, S);
  g.strokeStyle = '#7a776f';
  g.lineWidth = 7;
  g.beginPath();
  g.arc(S / 2, S * 0.62, S * 0.15, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 4;
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; g.beginPath(); g.moveTo(S / 2, S * 0.62); g.lineTo(S / 2 + Math.cos(a) * S * 0.15, S * 0.62 + Math.sin(a) * S * 0.15); g.stroke(); }
  g.beginPath();
  g.arc(S / 2, S * 0.62, S * 0.05, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#5c5952';
  g.fillRect(0, S - 10, S, 10);
  return c;
}

/** Where the gallery's lattices are: map x, y, which of the twelve (for the checks: no two alike). */
export function canglangWindows(world: WorldData): { x: number; y: number; cell: number }[] {
  const p = canglangPlan(world);
  if (!p) return [];
  const out: { x: number; y: number; cell: number }[] = [];
  let k = 0;
  for (const q of p.pieces) for (const c of q.wins) { const [x, y] = at(q.f, c, q.depth / 2); out.push({ x, y, cell: k++ % LATTICES }); }
  return out;
}

/** The gallery's lattices (one of twelve each, in turn) and the round window. */
export function buildCanglang(world: WorldData, anisotropy: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'canglang';
  const p = canglangPlan(world);
  if (!p) return group;
  const tex = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = anisotropy;
    return t;
  };
  const mesh = (quads: { pts: THREE.Vector3[]; uv: number[][] }[], map: THREE.Texture, name: string, alpha: boolean) => {
    const pos: number[] = [], uv: number[] = [];
    for (const q of quads) for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(q.pts[k].x, q.pts[k].y, q.pts[k].z); uv.push(...q.uv[k]); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map, ...(alpha ? { alphaTest: 0.5 } : {}), side: THREE.DoubleSide }));
    m.name = name;
    m.castShadow = alpha;
    return m;
  };
  const quads: { pts: THREE.Vector3[]; uv: number[][] }[] = [];
  let k = 0;
  for (const q of p.pieces) for (const c of q.wins) {
    const cell = k++ % LATTICES, u0 = (cell % 4) / 4, v1 = 1 - Math.floor(cell / 4) / 4, v0 = v1 - 0.25, h = CL.gallery.win / 2, s = q.floor + CL.gallery.sill, w = q.depth / 2;
    quads.push({ pts: [P(q.f, c - h, w, s), P(q.f, c + h, w, s), P(q.f, c + h, w, s + CL.gallery.win), P(q.f, c - h, w, s + CL.gallery.win)], uv: [[u0, v0], [u0 + 0.25, v0], [u0 + 0.25, v1], [u0, v1]] });
  }
  if (quads.length) group.add(mesh(quads, tex(latticeCanvas()), 'canglang-lattices', true));
  if (p.round) {
    const R = CL.round, f = p.round.f, um = Math.min(p.round.len - R.r - 0.25, 1.2), w = -0.125;
    group.add(mesh([{ pts: [P(f, um - R.r, w, R.v - R.r), P(f, um + R.r, w, R.v - R.r), P(f, um + R.r, w, R.v + R.r), P(f, um - R.r, w, R.v + R.r)], uv: [[1, 0], [0, 0], [0, 1], [1, 1]] }], tex(roundCanvas()), 'canglang-round', true));
  }
  // 面水轩: its ring of tall leaves (one every half metre or so) and its white gables (hallWindows).
  const hw = hallWindows(world);
  if (hw.faces.length) {
    const t = tex(leafCanvas());
    t.wrapS = THREE.RepeatWrapping;
    group.add(mesh(hw.faces.map((q) => { const n = Math.max(1, Math.round(q.len / 0.5)); return { pts: [P(q.f, 0, 0, q.v0), P(q.f, q.len, 0, q.v0), P(q.f, q.len, 0, q.v1), P(q.f, 0, 0, q.v1)], uv: [[0, 0], [n, 0], [n, 1], [0, 1]] }; }), t, 'canglang-hall-leaves', false));
  }
  if (hw.gables.length) group.add(mesh(hw.gables.map((q) => ({ pts: [P(q.f, -q.half, 0, q.v0), P(q.f, q.half, 0, q.v0), P(q.f, 0, 0, q.v1), P(q.f, 0, 0, q.v1)], uv: [[0, 0], [1, 0], [0.5, 1], [0.5, 1]] })), tex(gableCanvas()), 'canglang-hall-gables', false));
  return group;
}

export { dir };
