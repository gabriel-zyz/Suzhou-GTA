// 现实表核对 (docs/sweep.md, sweep-plan 第 4 步): the judging of scripts/frontage-check.mjs, so build-mini.mjs can check
// every table right after writing the map and check.mjs can test that the check fails when it should.
//
//   checkTable(mini, core, cell, road, { table })  -> { table, rows, ok, bad, nodata, results } or { error }
//
// The table: UTF-8, tab-separated, '#' lines comments, the first other line the header
//   侧 x从 x到 类 层数 屋顶 朝向 沿街 墙 退后m 依据 说明
// 侧 北/南 (a north–south street: 东/西, and x从/x到 are then y); x从/x到 real-map metres (data/suzhou-core.json).
//
// How a row is found in the game, as build-mini's SWEEP_BLOCKS lay a house out (TW): the real points at both ends,
// 14 m off the street's real middle line on that side, warped to the compact map (lib/miniWarp.mjs) and measured
// along the compact map's line of that street nearest the row's middle (u along it, w out to that side from the back
// of its pavement). Each building and infill house on that side within reach of the pavement goes to the row it
// overlaps most; a row's ends give TOL m either way.
//   楼: a building there (its front within 退后m - 3 .. 退后m + 4 of the pavement's back; without 退后m, 0 .. 6), and
//       for each of its buildings: 层数 (ground storey and the ones above as the facade draws them, buildings.ts and
//       facadeAtlas.ts FACADE_LAYOUT), 屋顶 坡/平 (b.g, or the walk-ups' dice in buildings.ts), 朝向 (the ridge along the
//       street or across it), 沿街 (店开: a shop front on the street and not b.cl; the others: none open; 车库卷帘 b.sh
//       too), 墙 (清水砖 b.bk; white: b.wt/b.ww, a traditional house not timber, a whitewashed walk-up; 新 b.nw, 旧 b.od).
//       墙 玻璃: a glass curtain wall all round (b.gw). 沿街 围墙 with 退后m 2 or more: a wall (a LowWall find) along the
//       pavement's back over half the row at least and the house behind it (its walls 墙, no shop); under 2 m, the house's
//       own street wall blank (b.bw).
//       A corner house another street's table built (b.tr): this row judges only its wall toward this street, the edge
//       facing the street most squarely (faceEdges): 墙 and 檐 there are this row's (b.fw, giveFaces / settleFaces, B151);
//       its storeys and roof are the other row's. Two faces of one house may differ: not a conflict (tableConflicts.mjs).
//   Not 楼: no building with its front nearer the pavement than 退后m - 1, at least 3 m (without 退后m, 6 m). And what can be looked
//       up: 树 trees, 绿篱 clipped shrubs, 矮墙 low walls (finds), 漏窗墙 garden walls, 月洞门墙 a moon gate, 围挡 hoardings
//       or a building site, 路口/巷口 another road or a yard where the map has none (plazas). The rest (停车场, 空地, 桥, 河岸; 水泥 walls) are for a person to look at.

import { existsSync, readFileSync } from 'node:fs';
import { ROOT } from './baiduPano.mjs';
import { awayFromOtherHalf, closestOnSegment, pointInRing, positionSeed, unflat, wayDirAt } from './geometry.mjs';
import { dataMismatch, warp } from './miniWarp.mjs';
import { cellBox } from './sweepCells.mjs';
import { frontOf } from './roadStandard.mjs';
import { rowAlong, backByWater, cornerHousesOn, eaveBits, edgeFacing, FACE_WALLS, faceEdges, NO_DATA, readFrontageTable, realStreet, rowCover, rowDepth, SIDES, streetKey, waterProfile, waterRoom, WATER_MIN_HOUSE, wetLength } from './frontageTable.mjs';

/** Compact-map metres a row's ends give either way. */
const TOL = 1.5;
/** Without 退后m: how far back from the pavement a building still stands in the first row. */
const FIRST_ROW = 6;

const STYLE = { TRADITIONAL: 0, MODERN: 1, TEMPLE: 2, PAGODA: 3, COMMERCIAL: 4, MUSEUM: 5, GARDEN: 7, PAVILION: 8, CIVIC: 9 };
/** CivicLook (types.ts): the churches' and the red-brick halls' walls. */
const LOOK = { CHURCH_GREY: 10, CHURCH_PINK: 11, CHURCH_RED: 12, TOWER: 13, RED_BRICK: 15 };
const ROOF_GABLE = 0;
const FRONT_SHOP = 2;
const REACH = 30;
/** How much further either way a 路口 row looks for its road. */
const JUNCTION_SLACK = 3;
/** How far apart two houses the table has wall to wall may stand, m on the compact map. */
const MEET = 1.5;
const TREE = { SHRUB: 8, POT: 9, PLANTER: 12 };
const FIND = { HoardArt: 0, Hoard: 1, LowWall: 14, Mesh: 17 };
const ROOF_RULES = JSON.parse(readFileSync(`${ROOT}/src/world/roofRules.json`, 'utf8'));
/** The least a house's pitched roof rises over its eaves as buildings.ts addPitchedRoof draws it (its lowest pitch). */
export function roofRise(b) {
  const g = b.g ?? [];
  const hw = g[4] ?? 0, hip = g[5] != null && g[5] !== ROOF_GABLE, traditional = b.s === STYLE.TRADITIONAL;
  const rise = hip ? Math.min(hw * 0.62, 7) : traditional ? Math.min((hw + 0.55) * 0.52, 4.4) : Math.min(hw * 0.4, 3.8);
  return b.h >= ROOF_RULES.tallFrom ? Math.max(rise, ROOF_RULES.minRise) : rise;
}
// (The landmarks' own walls, B152: a temple's yellow, a church's pink render, a garden hall's timber front. Only the
// check's words: a house's own wall code, b.fw, is FACE_WALLS's.)
const WALLS = [...FACE_WALLS, '黄', '粉', '木'];
/** A house's ev bits as the 檐 column writes them. */
const eaveNames = (bits) => Object.entries({ 底层: 1, 每层: 2, 顶: 4 }).filter(([, k]) => bits & k).map(([n]) => n).join('、') || '无';
const angDiff = (a, b) => { let d = Math.abs(a - b) % Math.PI; return Math.min(d, Math.PI - d); };
/** buildings.ts rand(), seeded by where the building stands (positionSeed, B134). */
const roll = (index, k) => ((Math.imul(index + 1, 2654435761) ^ Math.imul(k + 7, 40503)) >>> 0) / 4294967296;
const rand = (b, k) => roll(b.seed ??= positionSeed(b.p), k);
/** buildings.ts orientedBox(). */
function orientedBox(ring) {
  const n = ring.length / 2;
  let best = { area: Infinity };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ang = Math.atan2(ring[j * 2 + 1] - ring[i * 2 + 1], ring[j * 2] - ring[i * 2]);
    const c = Math.cos(ang), s = Math.sin(ang);
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (let k = 0; k < n; k++) {
      const u = ring[k * 2] * c + ring[k * 2 + 1] * s, v = -ring[k * 2] * s + ring[k * 2 + 1] * c;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area < best.area) best = { area, ang, minU, maxU, minV, maxV };
  }
  let { ang } = best, hl = (best.maxU - best.minU) / 2, hw = (best.maxV - best.minV) / 2;
  if (hw > hl) { [hl, hw] = [hw, hl]; ang += Math.PI / 2; }
  return { ang, hl, hw };
}
const ringArea = (p) => { let a = 0; for (let i = 0, j = p.length / 2 - 1; i < p.length / 2; j = i++) a += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1]; return a / 2; };

/** The game's buildings as src/world/load.ts expands them: the listed ones, then the infill houses (gabled, traditional). */
function expand(m) {
  const buildings = m.buildings.map((b, i) => ({ ...b, i }));
  for (let k = 0; k + 6 < m.infill.length; k += 7) {
    const [cx, cy, ang, hl, hw, h, fronts] = m.infill.slice(k, k + 7);
    const c = Math.cos(ang), s = Math.sin(ang), p = [];
    for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) p.push(cx + u * c - v * s, cy + u * s + v * c);
    const b = { p, h, s: STYLE.TRADITIONAL, g: [cx, cy, ang, hl, hw, ROOF_GABLE], infill: true, i: buildings.length };
    if (fronts & 256) b.wt = 1;
    if (fronts & 512) b.od = 1;
    if (fronts & 1024) b.vc = 1;
    const fr = [];
    for (let e = 0; e < 4; e++) { const code = (fronts >> (e * 2)) & 3; if (code) fr.push(e, code); }
    if (fr.length) b.fr = fr;
    buildings.push(b);
  }
  return { buildings, boundary: unflat(m.boundary), finds: (() => { const out = []; for (let k = 0; k + 6 < (m.finds ?? []).length; k += 7) out.push(m.finds.slice(k, k + 7)); return out; })() };
}
const expanded = new WeakMap();

export const tableFile = (cell, road) => `${ROOT}/docs/sweep/${cell}-${road}.tsv`;

/**
 * Every row of the table (default docs/sweep/<cell>-<road>.tsv) against the compact map `m`: 对, or 不对 and which item,
 * the table's value, the game's. 无资料 rows (no panorama of today, sweep-plan 第 3 步) are skipped and counted apart.
 */
/** The compact map's buildings and infill houses as checkTable numbers them (b.i), for table-conflicts.mjs. */
export function checkedBuildings(m) {
  if (!expanded.has(m)) expanded.set(m, expand(m));
  return expanded.get(m).buildings;
}

/**
 * The frames a table's rows are found by on the compact map `m` (frameAt below) and each row's frame, u0..u1 and 退后m,
 * without judging anything: build-mini gives another street's corner house the walls of the rows it stands in (b.fw,
 * B151) on the same frames the check then reads them on.
 *   tableRowFrames(m, core, cell, road) -> { rows: [{ line, row, F, u0, u1, back }] } or { error }
 */
export function tableRowFrames(m, core, CELL, ROAD, { table = tableFile(CELL, ROAD) } = {}) {
  if (!existsSync(table)) return { error: `没有现实表 ${table}` };
  const { rows: all, errors } = readFrontageTable(table);
  if (errors.length) return { error: errors.join('\n') };
  // (The cell's own stretch of a street of two far apart: 环体路's north and south legs had been averaged into the
  // stadium, B152; roadCheck's the same way.)
  const real = realStreet(core, ROAD, { box: cellBox(CELL) });
  if (!real) return { error: `现实地图里没有 ${ROAD}` };
  const fr = streetFrames(m, ROAD);
  if (fr.error) return fr;
  const out = [];
  for (const r of all) {
    if (r.类 === NO_DATA) continue;
    const [axis, side] = SIDES[r.侧];
    const t0 = +r.x从, t1 = +r.x到;
    const F = fr.frameAt(...warp(...real.realPoint(axis, side, (t0 + t1) / 2)), rowAlong(warp, real.realPoint, axis, side, t0, t1));
    const [u0, u1] = [t0, t1].map((t) => F.uw(...warp(...real.realPoint(axis, side, t)))[0]).sort((p, q) => p - q);
    out.push({ line: r.line, row: r, F, u0, u1, back: r.退后m === '' ? null : +r.退后m });
  }
  return { rows: out };
}

/**
 * 按面分墙和檐 (B151): a house another street's 现实表 row built (b.tr) stands in this street's rows too — a corner house,
 * a house through the block — and each of its walls is as the table of the street it faces has it. The walls facing a 楼
 * row of another street's table get that row's 墙 and 檐: b.fw, [edge, wall code (FACE_WALLS, 0 its own), eave bits (-1
 * its own)] each, on the frames checkTable finds the rows by, which then judges the row's 墙 and 檐 on the main wall
 * facing it (faceCheck). Not the walls facing the row that built it more squarely, nor any for a row of the same
 * street's table of the next cell (one wall: the conflict list's). Every row whose band the house stands in, first row
 * or not: more than the check reads, never less. Sets b.fw on m.buildings (build-mini, before it writes the map).
 *   giveFaces(m, core, [[cell, road], …]) -> { houses, walls, clash, lostMain }
 */
export function giveFaces(m, core, tables) {
  /** '<cell>-<road>' → line → { row, F, u0, u1, back }. */
  const frames = new Map();
  for (const [cell, road] of tables) {
    const t = tableRowFrames(m, core, cell, road);
    if (!t.error) frames.set(`${cell}-${road}`, new Map(t.rows.map((x) => [x.line, x])));
  }
  const tabled = m.buildings.map((b, i) => ({ b, i })).filter(({ b }) => b.tr).map((x) => {
    const P = unflat(x.b.p), xs = P.map((q) => q[0]), ys = P.map((q) => q[1]);
    return { ...x, P, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
  /** House → edge → [wall code, eave bits]. */
  const faces = new Map();
  let clash = 0;
  const lostMain = [];
  for (const [key, rows] of frames) {
    const road = key.slice(key.indexOf('-') + 1);
    for (const x of rows.values()) {
      const r = x.row;
      if (r.类 !== '楼') continue;
      const code = FACE_WALLS.indexOf(r.墙) + 1, ev = r.檐 ? eaveBits(r.檐) ?? -1 : -1;
      if (!code && ev < 0) continue;
      const { F, u0, u1 } = x, reach = (x.back ?? 0) + FIRST_ROW;
      const band = [F.at(u0 - 1, F.w0 - 2), F.at(u1 + 1, F.w0 - 2), F.at(u0 - 1, F.w0 + reach + 25), F.at(u1 + 1, F.w0 + reach + 25)];
      const bb = [Math.min(...band.map((q) => q[0])), Math.min(...band.map((q) => q[1])), Math.max(...band.map((q) => q[0])), Math.max(...band.map((q) => q[1]))];
      for (const h of tabled) {
        if (h.box[0] > bb[2] || h.box[2] < bb[0] || h.box[1] > bb[3] || h.box[3] < bb[1]) continue;
        const k = h.b.tr.lastIndexOf(':'), byRoad = h.b.tr.slice(0, k), byLine = +h.b.tr.slice(k + 1);
        if (byRoad === road) continue;
        const UW = h.P.map(([px, py]) => F.uw(px, py)), us = UW.map((q) => q[0]), ws = UW.map((q) => q[1]);
        const front = Math.min(...ws) - F.w0, far = Math.max(...ws) - F.w0;
        if (far <= 0.3 || front > reach || front < -F.w0 - 0.5 || Math.min(Math.max(...us), u1) - Math.max(Math.min(...us), u0) <= 0) continue;
        const A = frames.get(`${h.b.tc}-${byRoad}`)?.get(byLine)?.F;
        const all = faceEdges(F, h.b.p), edges = all.filter((e) => !A || edgeFacing(A, h.b.p, e.e).facing < e.facing);
        if (all.length && !edges.some((e) => e.e === all[0].e)) lostMain.push(`${key}:${r.line} #${h.i}`);
        if (!edges.length) continue;
        if (!faces.has(h.i)) faces.set(h.i, new Map());
        const M = faces.get(h.i), n = h.P.length;
        // (A face along two rows takes the row it runs along furthest: 乔司空巷's 0.2 m of the next row's ends gives way.)
        for (const { e } of edges) {
          const ua = UW[e][0], ub = UW[(e + 1) % n][0];
          const ov = Math.min(Math.max(ua, ub), u1) - Math.max(Math.min(ua, ub), u0);
          const was = M.get(e);
          if (was && (was[0] !== code || was[1] !== ev) && Math.min(was[2], ov) > 1) clash++;
          if (!was || ov > was[2]) M.set(e, [code, ev, ov]);
        }
      }
    }
  }
  let walls = 0;
  for (const [i, M] of faces) {
    const fw = [];
    for (const e of [...M.keys()].sort((p, q) => p - q)) { fw.push(e, M.get(e)[0], M.get(e)[1]); walls++; }
    m.buildings[i].fw = fw;
  }
  // (The checks' copies of the houses, expand, are kept per map: let the next check copy the faces too.)
  expanded.delete(m);
  return { houses: faces.size, walls, clash, lostMain };
}

/**
 * After giveFaces: the faces the check itself judges, set to the row that judges them (B151). giveFaces goes by the
 * rows' geometry and, where a wall runs along two rows, by the longer stretch; the check takes a corner house into a
 * row by its own first-row and middle-band rules, which a 1.5 m stretch either way can tip (人民路 西44/45, D6). Each
 * judged wall takes its judging row's 墙 and 檐; two rows judging one wall differently are kept as giveFaces had them
 * and handed back (a real clash, the conflict list's). One check of every table, ~30 s since T49.
 */
export function settleFaces(m, core, tables) {
  const judged = new Map();
  for (const [cell, road] of tables) {
    const rep = checkTable(m, core, cell, road);
    if (rep.error) continue;
    for (const res of rep.results) for (const [i, e, code, ev] of res.faces ?? []) {
      const k = `${i}:${e}`, was = judged.get(k);
      if (!was) judged.set(k, { i, e, code, ev, rows: [`${cell}-${road}:${res.line}`] });
      else { was.rows.push(`${cell}-${road}:${res.line}`); if (was.code !== code || was.ev !== ev) was.clash = true; }
    }
  }
  let set = 0;
  const clashes = [], clashKeys = [];
  for (const x of judged.values()) {
    if (x.clash) { clashes.push(`#${x.i} 面${x.e} ${x.rows.join('/')}`); clashKeys.push(`${x.i}:${x.e}`); continue; }
    const b = m.buildings[x.i], M = new Map();
    for (let q = 0; q + 2 < (b.fw?.length ?? 0); q += 3) M.set(b.fw[q], [b.fw[q + 1], b.fw[q + 2]]);
    const was = M.get(x.e);
    if (was && was[0] === x.code && was[1] === x.ev) continue;
    M.set(x.e, [x.code, x.ev]);
    b.fw = [...M.keys()].sort((p, q) => p - q).flatMap((e) => [e, ...M.get(e)]);
    set++;
  }
  // (On the map, as cornerTaken: the check takes a wall two rows judge differently as theirs to settle, the conflict
  // list's, not one row's fault; '<house>:<edge>'.)
  m.faceClash = clashKeys;
  expanded.delete(m);
  return { judged: judged.size, set, clashes };
}

/**
 * The water's rings with their edges filed by 2 m bands of y, once per map (ISSUES T49). The 楼 rows' water profile
 * (B147) asks a point every 0.5 m along and 0.25 m back, up to 120 deep, against moat and canal rings of up to 5480
 * corners: with every edge tried that was nine tenths of a table's check, 26 minutes for the town. Only an edge whose
 * y range holds y can flip the ray, and every such edge is in y's band: the same edges, the same sum, the same answer
 * as geometry.mjs pointInRing to the bit (136620 points tried, gate-slow/fuzz.mjs). Not build-mini's 1 m grid, which
 * answers differently.
 */
const WET = new WeakMap();
const BAND = 2;
function banded(P) {
  let y0 = Infinity;
  for (const q of P) if (q[1] < y0) y0 = q[1];
  const bands = [];
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const a = P[i][1], b = P[j][1];
    const lo = Math.floor((Math.min(a, b) - y0) / BAND), hi = Math.floor((Math.max(a, b) - y0) / BAND);
    for (let k = lo; k <= hi; k++) (bands[k] ??= []).push(i, j);
  }
  P.y0 = y0; P.bands = bands;
  return P;
}
function inBanded(x, y, P) {
  const band = P.bands[Math.floor((y - P.y0) / BAND)];
  if (!band) return false;
  let inside = false;
  for (let k = 0; k < band.length; k += 2) {
    const [xi, yi] = P[band[k]], [xj, yj] = P[band[k + 1]];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function wetPolysOf(m) {
  let w = WET.get(m);
  if (w) return w;
  w = (m.water?.polys ?? []).map((poly) => {
    const P = banded(unflat(poly.p)), xs = P.map((q) => q[0]), ys = P.map((q) => q[1]);
    return { P, H: (poly.hl ?? []).map((h) => banded(unflat(h))), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
  WET.set(m, w);
  return w;
}

/** frameAt (and frameOf) on the compact map's lines of street ROAD, as checkTable finds its rows. */
function streetFrames(m, ROAD) {
  const miniSegs = [];
  for (const r of m.roads) {
    if (streetKey(r, m.names) !== ROAD) continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) miniSegs.push({ s: r.p.slice(i, i + 4), r, j: i });
  }
  if (!miniSegs.length) return { error: `游戏地图里没有 ${ROAD}` };
  const ways = [...new Set(miniSegs.map(({ r }) => r))];
  /**
   * A frame on the compact map's street nearest (x, y), +w toward it (away from the street's other half, where it has
   * two); w0 the back of its pavement there (as build-mini's streetFrameAt).
   */
  function frameAt(x, y, along = null) {
    let best = null;
    // (On the street's main line, its lowest class k among the lines of its name within 25 m of the nearest: 廖家巷's old
    // lane beside the new road, sweep-plan 第 5 步; realStreet takes the real one the same way.)
    let near0 = Infinity;
    for (const { s } of miniSegs) near0 = Math.min(near0, closestOnSegment(x, y, ...s)[2]);
    // (Not a way the point is only off the end of: 观巷's lane round the car park, 25 m north of the footway its rows
    // stand on, E5; build-mini's tableFrameAt the same.)
    const alongside = (p) => {
      let b = null;
      for (let j = 0; j + 3 < p.length; j += 2) { const q = closestOnSegment(x, y, ...p.slice(j, j + 4)); if (!b || q[2] < b[2]) b = q; }
      const n = p.length;
      return !(Math.hypot(b[0] - p[0], b[1] - p[1]) < 0.01 || Math.hypot(b[0] - p[n - 2], b[1] - p[n - 1]) < 0.01);
    };
    // (`along`, the row's own direction: only the pieces running its way, within 50°, choose the class where any does,
    // as build-mini's tableFrameAt: 太监弄's 支弄 took the main stretch's north row, B244 第二批.)
    const runs = (s) => !along || Math.abs((s[2] - s[0]) * along[0] + (s[3] - s[1]) * along[1]) >= 0.64 * Math.hypot(s[2] - s[0], s[3] - s[1]);
    const near = miniSegs.filter(({ s, r }) => !r.u && closestOnSegment(x, y, ...s)[2] < near0 + 25 && alongside(r.p));
    const k = Math.min(...(near.some(({ s }) => runs(s)) ? near.filter(({ s }) => runs(s)) : near).map(({ r }) => r.k));
    for (const { s, r, j } of miniSegs) {
      if (r.k !== k && Number.isFinite(k)) continue;
      const [px, py, d] = closestOnSegment(x, y, ...s);
      if (!best || d < best.d) best = { px, py, d, s, r, j };
    }
    // (Square to the way over 3 m either side where the nearest piece is a short jog, as build-mini's tableFrameAt.)
    let [ux, uy] = wayDirAt(best.r.p, best.j, best.px, best.py);
    if ((x - best.px) * -uy + (y - best.py) * ux < 0) { ux = -ux; uy = -uy; }
    // (Away from the street's other half, as build-mini's tableFrameAt: geometry.mjs awayFromOtherHalf, T47.)
    [ux, uy] = awayFromOtherHalf(ways, best.r, best.px, best.py, ux, uy);
    const ox = best.px, oy = best.py, n = best.r.p.length;
    // (end: the point is off the way's end, the frame's direction only the end piece's; r: the way.)
    const end = Math.hypot(ox - best.r.p[0], oy - best.r.p[1]) < 0.01 || Math.hypot(ox - best.r.p[n - 2], oy - best.r.p[n - 1]) < 0.01;
    return { ...frameOf(ox, oy, ux, uy, best.r.w / 2 + frontOf(best.r) + 0.4), end, r: best.r };
  }
  function frameOf(ox, oy, ux, uy, w0) {
    return { ox, oy, ux, uy, ang: Math.atan2(uy, ux), at: (u, w) => [ox + ux * u - uy * w, oy + uy * u + ux * w], w0, uw: (px, py) => [(px - ox) * ux + (py - oy) * uy, -(px - ox) * uy + (py - oy) * ux] };
  }
  return { miniSegs, frameAt, frameOf };
}

export function checkTable(m, core, CELL, ROAD, { table = tableFile(CELL, ROAD) } = {}) {
  // (Not on mixed data: the map, the warp and the core of different runs move every row a few metres, T45.)
  const mixed = dataMismatch(m);
  if (mixed) return { error: mixed, mixed: true };
  if (!existsSync(table)) return { error: `没有现实表 ${table}` };
  const { rows: all, fixtures, errors: tableErrors } = readFrontageTable(table);
  if (tableErrors.length) return { error: tableErrors.join('\n') };
  const rows = all.filter((r) => r.类 !== NO_DATA), nodata = all.length - rows.length;
  if (!expanded.has(m)) expanded.set(m, expand(m));
  const { buildings, boundary, finds } = expanded.get(m);
  if (!rows.length && !fixtures.length) return { table, cell: CELL, road: ROAD, rows: 0, ok: 0, bad: 0, nodata, results: [] };
  // (The cell's own stretch of a street of two far apart: 环体路's north and south legs had been averaged into the
  // stadium, B152; roadCheck's the same way.)
  const real = realStreet(core, ROAD, { box: cellBox(CELL) });
  if (!real) return { error: `现实地图里没有 ${ROAD}` };
  const { realPoint } = real;
  /** How the game draws a building, as buildings.ts addBuilding decides: storeys, roof, ridge angle, walls. */
  function looks(b) {
    const traditional = b.s === STYLE.TRADITIONAL, modern = b.s === STYLE.MODERN;
    // (b.ti: a white-tiled block, not one of the estates' walk-ups, buildings.ts.)
    const xincun = modern && !b.ti && b.h <= 21 && pointInRing([b.p[0], b.p[1]], boundary);
    let g = b.g, whiteFlats = false;
    if (!g && modern && !b.fl && b.h <= 24 && !b.hl?.length && rand(b, 5) < (xincun ? 0.85 : 0.6)) {
      const o = orientedBox(b.p);
      if (Math.abs(ringArea(b.p)) > 0.82 * 4 * o.hl * o.hw && o.hw > 3 && o.hw < 14) {
        g = [0, 0, o.ang, o.hl, o.hw, rand(b, 6) < (xincun ? 0.25 : 0.5) ? 1 : 0];
        whiteFlats = xincun || rand(b, 7) < 0.7;
      }
    }
    if (xincun || b.wt) whiteFlats = true;
    const timber = traditional && (b.tm === 1 || (!b.wt && rand(b, 1) < 0.4));
    const shutters = modern && !b.op && (b.sh === 1 || rand(b, 4) < 0.5);
    // The facade's storeys (facadeAtlas.ts FACADE_LAYOUT): the ground one, then the upper ones; a part storey over half counts.
    // (A clad block's storeys are a mall's, as its facade's: FACADE_LAYOUT StoneClad, B143.)
    const [ground, upper] = b.sc || b.mp ? [4.5, 4.0] : traditional ? [3.4, 3.0] : modern ? (xincun ? [2.6, 2.9] : [shutters ? 3.6 : 3.2, 3.0]) : b.s === STYLE.COMMERCIAL ? [4.5, 4.0] : [3.4, 3.0];
    const storeys = Math.max(1, 1 + Math.round((b.h - ground) / upper));
    let wall;
    // (A glass curtain wall all round, b.gw: 美罗商城 B105, a 现实表 row's 墙 玻璃.)
    if (b.gw) wall = '玻璃';
    else if (b.sc) wall = ['石材米', '石材灰', '石材红'][b.sc - 1];
    else if (b.mp) wall = '金属板';
    else if (b.cm) wall = '水泥';
    else if (b.bk) wall = '清水砖';
    else if (b.wt || b.ww || (traditional && !timber) || (modern && whiteFlats)) wall = '白' + (b.nw ? '新' : b.od ? '旧' : '一般');
    else if (traditional) wall = '木';
    else if (modern) wall = '瓷砖';
    // (The landmarks as buildings.ts draws them, B152: a temple hall's yellow walls, a church's pink render or bare brick,
    // a garden hall's or a pavilion's timber lattice; they had all read 其他, whatever the table had.)
    else if (b.s === STYLE.TEMPLE) wall = '黄';
    else if (b.s === STYLE.GARDEN || b.s === STYLE.PAVILION) wall = '木';
    else if (b.s === STYLE.CIVIC && b.lm === LOOK.CHURCH_PINK) wall = '粉';
    else if (b.s === STYLE.CIVIC && [LOOK.CHURCH_RED, LOOK.CHURCH_GREY, LOOK.RED_BRICK].includes(b.lm)) wall = '清水砖';
    // (A church tower takes its church's look by lmf: 宫巷's pink, the others' brick.)
    else if (b.s === STYLE.CIVIC && b.lm === LOOK.TOWER) wall = ['清水砖', '粉', '清水砖'][b.lmf ?? 0] ?? '清水砖';
    else wall = '其他';
    return { storeys, roof: g ? '坡' : '平', ridge: g ? g[2] : null, hip: g ? g[5] !== ROOF_GABLE : false, wall, timber, shutters, randomRoof: g && !b.g };
  }

  // ----- per row: a frame on the compact map's street -----
  const frames = streetFrames(m, ROAD);
  if (frames.error) return frames;
  const { miniSegs, frameAt, frameOf } = frames;
  /** Whether the street's nearest way at (x, y) is a sunken one (u: 乐桥's cutting). */
  const sunkenAt = (x, y) => { let b = null; for (const { s, r } of miniSegs) { const d = closestOnSegment(x, y, ...s)[2]; if (!b || d < b.d) b = { d, r }; } return !!b?.r.u; };

  for (const r of rows) {
    const [axis, side] = SIDES[r.侧];
    const t0 = +r.x从, t1 = +r.x到, tm = (t0 + t1) / 2;
    const F = frameAt(...warp(...realPoint(axis, side, tm)), rowAlong(warp, realPoint, axis, side, t0, t1));
    const [u0, u1] = [t0, t1].map((t) => F.uw(...warp(...realPoint(axis, side, t)))[0]).sort((p, q) => p - q);
    r.F = F; r.u0 = u0; r.u1 = u1; r.axis = axis; r.side = side;
    r.back = r.退后m === '' ? null : +r.退后m;
  }

  // ----- buildings to rows: each on a side goes to the row it overlaps most -----
  /** A building in row r's frame: its u extent, its front's w from the pavement's back, its footprint's area on the street side. */
  function inFrame(b, r) {
    const P = unflat(b.p).map(([x, y]) => r.F.uw(x, y));
    const us = P.map((p) => p[0]), ws = P.map((p) => p[1]);
    return { bu0: Math.min(...us), bu1: Math.max(...us), front: Math.min(...ws) - r.F.w0, far: Math.max(...ws) - r.F.w0 };
  }
  /** A building's front (least w from the pavement's back) over the part of it between u lo and hi in frame F: the
   * footprint clipped to that strip; Infinity where none of it is. */
  function frontIn(b, F, lo, hi) {
    let P = unflat(b.p).map(([x, y]) => F.uw(x, y));
    for (const [k, sg] of [[lo, 1], [hi, -1]]) {
      const out = [];
      for (let i = 0; i < P.length; i++) {
        const A = P[i], B = P[(i + 1) % P.length], ia = sg * (A[0] - k) >= 0, ib = sg * (B[0] - k) >= 0;
        if (ia) out.push(A);
        if (ia !== ib) { const t = (k - A[0]) / (B[0] - A[0]); out.push([k, A[1] + (B[1] - A[1]) * t]); }
      }
      P = out;
      if (!P.length) return Infinity;
    }
    return Math.min(...P.map((q) => q[1])) - F.w0;
  }
  /** Whether a building's middle stands on another road's carriageway. */
  const overOther = (b) => {
    let cx = 0, cy = 0;
    for (let k = 0; k < b.p.length; k += 2) { cx += b.p[k]; cy += b.p[k + 1]; }
    cx /= b.p.length / 2; cy /= b.p.length / 2;
    return m.roads.some((q) => { if (streetKey(q, m.names) === ROAD) return false; for (let i = 0; i + 3 < q.p.length; i += 2) if (closestOnSegment(cx, cy, ...q.p.slice(i, i + 4))[2] < q.w / 2) return true; return false; });
  };
  // (The water behind each 楼 row: where the compact map leaves less room than its 退后m and depth, build-mini shrinks
  // both by one ratio, lib/frontageTable.mjs backByWater, B147.)
  const wetPolys = wetPolysOf(m);
  for (const r of rows) {
    if (r.类 !== '楼') continue;
    // (Only the water near the row, 31 m round its ends.)
    const ends = [r.F.at(r.u0, r.F.w0), r.F.at(r.u1, r.F.w0)], R = 31;
    const bx = [Math.min(ends[0][0], ends[1][0]) - R, Math.min(ends[0][1], ends[1][1]) - R, Math.max(ends[0][0], ends[1][0]) + R, Math.max(ends[0][1], ends[1][1]) + R];
    const near = wetPolys.filter(({ box }) => box[0] <= bx[2] && box[2] >= bx[0] && box[1] <= bx[3] && box[3] >= bx[1]);
    const wetAt = (x, y) => near.some(({ P, H, box }) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3] && inBanded(x, y, P) && !H.some((h) => inBanded(x, y, h)));
    r.wetProf = near.length ? waterProfile(r.F, r.u0, r.u1, wetAt) : [];
    r.wetRoom = waterRoom(r.wetProf);
    r.wetBest = r.wetProf.length ? Math.max(...r.wetProf.map((q) => q[1])) : Infinity;
    r.backW = backByWater(r.back, rowDepth(+r.层数 || 1, r.朝向 === '山墙朝街'), r.wetRoom);
  }
  // (Whether a house a row of this street built, b.tr '<road>:<line>', is this table's: b.tc its cell, or on a map
  // without it, a 楼 row of that line here the house stands along. Two cells' tables of one street can both have a
  // stretch at the cell edge (C3 and B3 桃花坞大街 -940..-1000): the other cell's house was taken for another row of
  // this table, never this row's, and the row found no house, 有楼, B147.)
  const byLine = new Map(rows.map((r) => [r.line, r]));
  const ownTable = (b) => {
    if (!b.tr?.startsWith(`${ROAD}:`)) return false;
    if (b.tc) return b.tc === CELL;
    const r = byLine.get(+b.tr.slice(ROAD.length + 1));
    if (!r || r.类 !== '楼') return false;
    const f = inFrame(b, r);
    return f.far > 0.3 && f.front < REACH && Math.min(f.bu1, r.u1) - Math.max(f.bu0, r.u0) > -TOL;
  };
  const bySide = new Map();
  for (const r of rows) { if (!bySide.has(r.侧)) bySide.set(r.侧, []); bySide.get(r.侧).push(r); r.found = []; }
  // Only buildings near the street at all.
  const near = [], nearBox = [];
  {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const { s } of miniSegs) { minX = Math.min(minX, s[0], s[2]); maxX = Math.max(maxX, s[0], s[2]); minY = Math.min(minY, s[1], s[3]); maxY = Math.max(maxY, s[1], s[3]); }
    nearBox.push(minX - REACH - 20, minY - REACH - 20, maxX + REACH + 20, maxY + REACH + 20);
    for (const b of buildings) {
      const xs = b.p.filter((_, k) => k % 2 === 0), ys = b.p.filter((_, k) => k % 2 === 1);
      if (Math.max(...xs) < minX - REACH - 20 || Math.min(...xs) > maxX + REACH + 20 || Math.max(...ys) < minY - REACH - 20 || Math.min(...ys) > maxY + REACH + 20) continue;
      near.push(b);
    }
  }
  for (const [, list] of bySide) {
    for (const b of near) {
      let best = null;
      for (const r of list) {
        const f = inFrame(b, r);
        // On this side, its front within reach of the pavement, not across the street.
        if (f.far <= 0.3 || f.front > REACH || f.front < -r.F.w0 - 0.5) continue;
      // (A garden's pavilion is no house of the frontage.)
      if (b.s === STYLE.PAVILION) continue;
      // (Nor a block on columns over another road, b.lf: that road's 过街楼, 九胜巷's at 人民路.)
      if (b.lf && overOther(b)) continue;
      // (A house this table's row built, b.tr '<road>:<line>', is that row's: on 前新街's bend the west side's last house
      // stood in the north side's first rows too, sweep-plan 第 5 步.)
        const ov = Math.min(f.bu1, r.u1) - Math.max(f.bu0, r.u0);
      // (Still written down as standing in this row too, r.skipped: two tables at a cell's edge both covering one house,
      // table-conflicts.mjs, T47.)
      if (ownTable(b) && +b.tr.slice(ROAD.length + 1) !== r.line) { if (ov > 1 && f.front < FIRST_ROW) (r.skipped ??= []).push(b); continue; }
        if (ov <= 0) continue;
        if (!best || ov > best.ov) best = { r, ov, f };
      }
      if (best) best.r.found.push({ b, ...best.f, ov: best.ov });
    }
  }

  // ----- what else is on the map near a row -----
  function pointsIn(r, list, stride, w1) {
    const out = [];
    for (let k = 0; k + stride - 1 < list.length; k += stride) {
      const [u, w] = r.F.uw(list[k], list[k + 1]);
      if (u >= r.u0 - TOL && u <= r.u1 + TOL && w - r.F.w0 >= -3 && w - r.F.w0 <= w1) out.push(k);
    }
    return out;
  }
  /** How many of the segments reach row r's band; `half`: a road's half width, its surface reaching on that far along the street. */
  function segsIn(r, segs, w1, half = 0, slack = 0) {
    let n = 0;
    for (const [ax, ay, bx, by] of segs) {
      // (Every half metre: a long road's five points could all fall outside the row's band, 桃花桥路 at the west end.)
      const steps = Math.max(4, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const [u, w] = r.F.uw(ax + (bx - ax) * t, ay + (by - ay) * t);
        if (u >= r.u0 - TOL - half - slack && u <= r.u1 + TOL + half + slack && w - r.F.w0 >= -3 && w - r.F.w0 <= w1) { n++; break; }
      }
    }
    return n;
  }

  /** The walls that could close a mouth, by kind: gardens', yards', temples' and the low walls the sweep put up. */
  let walls = null;
  const mouthWalls = () => walls ??= {
    '园墙': (m.gardenWalls ?? []).flatMap((p) => { const out = []; for (let i = 0; i + 3 < p.length; i += 2) out.push(p.slice(i, i + 4)); return out; }),
    '院墙': (() => { const out = []; for (let i = 0; i + 4 <= (m.yardWalls ?? []).length; i += 4) out.push(m.yardWalls.slice(i, i + 4)); return out; })(),
    '庙墙': (() => { const out = []; for (let i = 0; i + 5 <= (m.streetWalls ?? []).length; i += 5) out.push(m.streetWalls.slice(i, i + 4)); return out; })(),
    '矮墙': finds.filter((f) => f[4] === FIND.LowWall).map((f) => f.slice(0, 4)),
  };
  /** Which kinds of wall run along more than half of a mouth's middle (its ends left out, where the neighbours' walls stop), within 6 m of the kerb line. */
  const mouthClosed = (r) => { const len = r.u1 - r.u0, e = Math.min(0.75, len / 4); return Object.entries(mouthWalls()).filter(([, segs]) => rowCover(r.F, r.u0 + e, r.u1 - e, segs, 6) > 0.5).map(([k]) => k); };
  /** A wall, hedge or hoarding along half the row at least (a row the compact map squeezes under 2 m: any of it). */
  // (Half of what another street's carriageway and pavement leave of it, as 楼's 占满: no wall stands on those, and the
  // compact map's cross streets keep their widths where the rows shrink; 颜家巷 北19's 3.2 m garden wall, 2.4 m of it
  // under 碧凤坊一弄's mouth, E5.)
  const longEnough = (r, segs, w1) => {
    const free = r.u1 - r.u0 - onRoad(r);
    return free < 2 || rowCover(r.F, r.u0 - TOL, r.u1 + TOL, segs, w1) * (r.u1 - r.u0 + 2 * TOL) >= 0.5 * free;
  };
  function lookUp(r) {
    const w1 = (r.back ?? FIRST_ROW) + 6;
    switch (r.类) {
      case '树': {
        const n = pointsIn(r, m.trees, 4, w1).filter((k) => ![TREE.SHRUB, TREE.POT, TREE.PLANTER].includes(m.trees[k + 3])).length;
        return { what: '树', n, ok: n > 0 };
      }
      case '绿篱': {
        const n = pointsIn(r, m.trees, 4, w1).filter((k) => m.trees[k + 3] === TREE.SHRUB).length;
        return { what: '绿篱灌木', n, ok: n >= 3 };
      }
      case '矮墙': {
        const segs = finds.filter((f) => f[4] === FIND.LowWall).map((f) => f.slice(0, 4)), n = segsIn(r, segs, w1);
        return { what: '矮墙', n, ok: n > 0 && longEnough(r, segs, w1), segs };
      }
      case '漏窗墙': {
        const segs = (m.gardenWalls ?? []).flatMap((p) => { const out = []; for (let i = 0; i + 3 < p.length; i += 2) out.push(p.slice(i, i + 4)); return out; }), n = segsIn(r, segs, w1);
        return { what: '园墙', n, ok: n > 0 && longEnough(r, segs, w1), segs };
      }
      case '月洞门墙': {
        const g = m.gardenGates ?? [];
        const n = pointsIn(r, g, 6, w1).filter((k) => g[k + 3] < 3.2).length;
        return { what: '月洞门', n, ok: n > 0 };
      }
      case '围挡': {
        const segs = [...finds.filter((f) => [FIND.HoardArt, FIND.Hoard, FIND.Mesh].includes(f[4])).map((f) => f.slice(0, 4)), ...(() => { const s = m.sites ?? [], out = []; for (let k = 0; k + 6 < s.length; k += 7) out.push(s.slice(k, k + 4)); return out; })()];
        const n = segsIn(r, segs, w1);
        return { what: '围挡/工地', n, ok: n > 0 && longEnough(r, segs, w1) };
      }
      case '路口':
      case '巷口': {
        let n = 0;
        for (const q of m.roads) {
          if (streetKey(q, m.names) === ROAD) continue;
          const segs = [];
          for (let i = 0; i + 3 < q.p.length; i += 2) segs.push(q.p.slice(i, i + 4));
          // (Its carriageway reaching the row, not only its middle line: 桃花桥路, 11 m wide, at the west end.)
          // (3 m more either way: a junction's mouth moves a few metres on the compact map, 桃花桥路 at 宝城桥街, sweep-plan 第 5 步.)
        if (segsIn(r, segs, w1, q.w / 2, JUNCTION_SLACK)) n++;
        }
        // (Or a yard where the compact map has no road for a lane's mouth: build-mini's plazas, asphalt, stone or concrete
        // as the panorama has it; a 路口 too, 马医科's brick lane south, D5.)
        for (const q of m.plazas ?? []) {
          const Q = unflat(q.p);
          let hit = false;
          for (let u = r.u0; u <= r.u1 && !hit; u += 0.5) for (const w of [0.5, 2, 4]) if (pointInRing(r.F.at(u, r.F.w0 + w), Q)) { hit = true; break; }
          if (hit) n++;
        }
        return { what: '别的路或沥青口子', n, ok: n > 0 };
      }
      default:
        return null;
    }
  }

  // ----- judging -----
  /** Whether a building has an open shop on the street side (shops.ts: not b.cl, a Shop front 2.5 m or more facing the street). */
  function shopOnStreet(b, F) {
    if (b.cl || ![STYLE.TRADITIONAL, STYLE.MODERN, STYLE.COMMERCIAL].includes(b.s)) return false;
    return frontOnStreet(b, F, FRONT_SHOP);
  }
  /**
   * Whether a building has a front (b.fr: doors and windows; `code`: of that kind only) on an edge facing the street:
   * from 2 m, as streetscape.mjs gives a 现实表 house's wall on its own street one (a door house 2.43 m wide, set askew
   * where the compact map turns, 悬桥巷 北12, E4); other walls get theirs from 2.5 m there.
   */
  function frontOnStreet(b, F, code = 0) {
    const fr = b.fr ?? [], n = b.p.length / 2, ccw = ringArea(b.p) > 0;
    for (let k = 0; k + 1 < fr.length; k += 2) {
      if (code && fr[k + 1] !== code) continue;
      const e = fr[k], j = (e + 1) % n, ax = b.p[e * 2], ay = b.p[e * 2 + 1], bx = b.p[j * 2], by = b.p[j * 2 + 1], L = Math.hypot(bx - ax, by - ay);
      if (L < 2) continue;
      // Outward normal: right of the edge for a counter-clockwise ring; the street is toward -w.
      const nx = ccw ? (by - ay) / L : -(by - ay) / L, ny = ccw ? -(bx - ax) / L : (bx - ax) / L;
      if (-(nx * -F.uy + ny * F.ux) > 0.5) return true;
    }
    return false;
  }
  /**
   * The buildings of a row in its first row, between lo and hi along the street: not standing more than 2 m behind
   * others over most (70%) of their length there.
   */
  function firstRow(list, lo, hi) {
    // (A row the compact map squeezes under 0.6 m: half of what is left of it.)
    const inRow = list.filter((x) => Math.min(x.bu1, hi) - Math.max(x.bu0, lo) > Math.min(0.3, (hi - lo) / 2));
    return inRow.filter((x) => {
      const a = Math.max(x.bu0, lo), b = Math.min(x.bu1, hi);
      const iv = inRow.filter((y) => y !== x && y.front < x.front - 2).map((y) => [Math.max(y.bu0, a), Math.min(y.bu1, b)]).filter(([p, q]) => q > p).sort((p, q) => p[0] - q[0]);
      let hid = 0, end = a;
      for (const [p, q] of iv) { if (q <= end) continue; hid += q - Math.max(p, end); end = q; }
      return hid < 0.7 * (b - a);
    });
  }
  const results = [];
  // Other roads near the street, for how much of a row's front is road (a lane's mouth, a corner): sweep-plan 第 5 步.
  const crossSegs = [];
  for (const q of m.roads) {
    if (streetKey(q, m.names) === ROAD || q.u) continue;
    for (let i = 0; i + 3 < q.p.length; i += 2) {
      const sg = q.p.slice(i, i + 4);
      if (Math.min(sg[0], sg[2]) > nearBox[2] || Math.max(sg[0], sg[2]) < nearBox[0] || Math.min(sg[1], sg[3]) > nearBox[3] || Math.max(sg[1], sg[3]) < nearBox[1]) continue;
      crossSegs.push({ sg, reach: q.w / 2 + frontOf(q) - 0.2, half: q.w / 2 });
    }
  }
  /** Metres of row r's front (u0..u1, 0.5–2.5 m behind the row's front line) on another road's carriageway or pavement. */
  const onRoad = (r) => {
    let n = 0;
    const f = r.F.w0 + Math.max(r.back ?? 0, 0.2);
    for (let u = r.u0 + 0.125; u < r.u1; u += 0.25) if ([0.5, 1.5, 2.5].some((w) => { const [x, y] = r.F.at(u, f + w); return crossSegs.some(({ sg, reach }) => closestOnSegment(x, y, ...sg)[2] < reach); })) n += 0.25;
    return n;
  };
  for (const r of rows) {
    const res = { line: r.line, 侧: r.侧, x从: +r.x从, x到: +r.x到, 类: r.类, 沿街: r.沿街 ?? '', 屋顶: r.屋顶 ?? '', 层数: r.层数 ?? '', ok: true, problems: [], notes: [], buildings: [], unchecked: [] };
    // (The houses this row stands over that another row built — another street's corner house, or this street's in the
    // next cell's table — by index: table-conflicts.mjs compares the two rows, T47. Not in the JSON.)
    Object.defineProperty(res, 'shares', { value: new Set((r.skipped ?? []).map((b) => b.i)) });
    // (The other tables' houses whose wall toward this street the row judges: [house, edge, wall code, eave bits], for
    // settleFaces; not in the JSON.)
    Object.defineProperty(res, 'faces', { value: [] });
    const len = r.u1 - r.u0;
    res.miniLen = +len.toFixed(1);
    // (The row laid out on the compact map, for frontage-lint; not in the JSON.)
    Object.defineProperty(res, 'geo', { value: { F: r.F, u0: r.u0, u1: r.u1, back: r.back } });
    const lo = r.u0 + Math.min(TOL, len / 4), hi = r.u1 - Math.min(TOL, len / 4);
    // (隔着河: a building with water between the pavement's back and its front along most of its stretch stands on the far
    // bank — the compact map squeezes a canal to ~5 m, the far bank's houses at its edge (G11). Neither in this row's way
    // (悬桥巷 南58's #2503 and #27443, 中张家巷 南13's #20365, a river bank 不能有楼) nor this row's house (a 楼 row can't
    // rest on a house across the water); r11, ISSUES T55.)
    const RW = 31, rEnds = [r.F.at(r.u0, r.F.w0), r.F.at(r.u1, r.F.w0)];
    const rBox = [Math.min(rEnds[0][0], rEnds[1][0]) - RW, Math.min(rEnds[0][1], rEnds[1][1]) - RW, Math.max(rEnds[0][0], rEnds[1][0]) + RW, Math.max(rEnds[0][1], rEnds[1][1]) + RW];
    const rWet = wetPolys.filter(({ box }) => box[0] <= rBox[2] && box[2] >= rBox[0] && box[1] <= rBox[3] && box[3] >= rBox[1]);
    const wetAtR = (x, y) => rWet.some(({ P, H, box }) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3] && inBanded(x, y, P) && !H.some((h) => inBanded(x, y, h)));
    const acrossWater = (x, fr) => {
      if (!rWet.length || !(fr >= 1)) return false;
      const a = Math.max(x.bu0, lo), z = Math.min(x.bu1, hi);
      let n = 0, k = 0;
      for (let u = a; u <= z + 1e-6; u += 0.5) { n++; let wet = 0; for (let w = 0; w < fr; w += 0.25) if (wetAtR(...r.F.at(u, r.F.w0 + w))) wet += 0.25; if (wet >= 1) k++; }
      return n > 0 && k >= 0.6 * n;
    };
    // (隔着路: another road's carriageway between the pavement's back and the house's front along most of its stretch, the
    // carriageway only (half), not its pavement (reach). Used only on a row a road takes all but a sliver of (free < 2.5
    // below): E3-临顿路:18's two houses past 巷 324 made a 0.4 m row pass. Not as a filter of every row: that turned 7
    // rows' verdicts over, F6-无名15:18 to a hard 占满, houses 2–14 m back behind a lane running along the row; 审关 11-19.)
    const acrossRoad = (x, fr) => {
      if (!crossSegs.length || !(fr >= 1)) return false;
      const a = Math.max(x.bu0, lo), z = Math.min(x.bu1, hi);
      let n = 0, k = 0;
      for (let u = a; u <= z + 1e-6; u += 0.5) {
        n++;
        for (let w = 0; w < fr; w += 0.25) { const [px, py] = r.F.at(u, r.F.w0 + w); if (crossSegs.some(({ sg, half }) => closestOnSegment(px, py, ...sg)[2] < half)) { k++; break; } }
      }
      return n > 0 && k >= 0.6 * n;
    };
    const across = new Set(r.found.filter((x) => acrossWater(x, x.front)));
    for (const x of across) res.notes.push(`第 ${x.b.i} 号隔着河，是对岸的（前脸离人行道后沿 ${x.front.toFixed(1)} m），不算这行的`);
    const found = r.found.filter((x) => !across.has(x));
    const describe = (x) => {
      const L = looks(x.b);
      return { i: x.b.i, infill: !!x.b.infill, h: x.b.h, 层数: L.storeys, 屋顶: L.roof + (L.randomRoof ? '(随机)' : ''), 墙: L.wall, 店: shopOnStreet(x.b, r.F), 退后: +x.front.toFixed(1), 占: +x.ov.toFixed(1), L, x };
    };
    // (A row the compact map squeezes under 1 m, a corner's sliver: nothing in the game to tell it by, sweep-plan 第 5 步.)
    if (len < 1) { res.unchecked.push(`缩小版里只有 ${len.toFixed(1)} m，挤没了（要人看）`); results.push(res); continue; }
    // (Under 1.5 m and left unbuilt by build-mini, its house standing in another table's shop doorway: m.squeezedOut, r9.)
    if (len < 1.5 && (m.squeezedOut ?? []).includes(`${CELL}-${ROAD}:${r.line}`)) { res.unchecked.push(`缩小版里只有 ${len.toFixed(1)} m，盖了会挡别的表的门，build-mini 没盖（挤没了不盖，要人看）`); results.push(res); continue; }
    /** A corner house another street's table built (b.tr): that row's, neither this row's house nor in its way. */
    const foreign = (x) => x.b.tr && !ownTable(x.b);
    const corner = (x) => { res.shares.add(x.b.i); res.notes.push(`第 ${x.b.i} 号楼是${x.b.tr.replace(':', '现实表第 ')} 行盖的转角楼，不按这行查`); };
    // (Its wall toward this street is this row's all the same: build-mini gives it this row's 墙 and 檐, b.fw, B151; its
    // storeys and roof are the other row's. Not a house this street's table of the next cell built, whose wall is the
    // same one: two rows on one wall are the conflict list's, T47.)
    const faceCheck = (b) => {
      const k = b.tr.lastIndexOf(':');
      if (b.tr.slice(0, k) === ROAD || !(r.墙 || r.檐)) return;
      const main = faceEdges(r.F, b.p)[0];
      if (!main) { res.notes.push(`第 ${b.i} 号转角楼没有朝这条街的墙，墙和檐不查`); return; }
      const fw = b.fw ?? [];
      let wall = looks(b).wall, ev = b.ev ?? 0, own = false;
      for (let q = 0; q + 2 < fw.length; q += 3) if (fw[q] === main.e) { if (fw[q + 1]) wall = FACE_WALLS[fw[q + 1] - 1]; if (fw[q + 2] >= 0) ev = fw[q + 2]; own = true; }
      res.faces.push([b.i, main.e, FACE_WALLS.indexOf(r.墙) + 1, r.檐 ? eaveBits(r.檐) ?? -1 : -1]);
      const tag = `第 ${b.i} 号转角楼朝这条街的面${own ? '' : '（没有按面记，照整栋）'}`;
      // (A wall two rows judge and write down differently, settleFaces's m.faceClash: one wall, one look, the other
      // row's; a conflict for the list, table-conflicts, B151.)
      const clash = own && (m.faceClash ?? []).includes(`${b.i}:${main.e}`);
      const bad = (k, want, got) => clash ? res.notes.push(`${tag}${k}照另一行（${got}），这面两行记得不一样，见转角冲突`) : res.problems.push({ 项: k, 表: want, 游戏: `${tag} ${got}` });
      if (r.墙 && WALLS.includes(r.墙) && r.墙 !== wall) bad('墙', r.墙, wall);
      if (r.檐 && eaveBits(r.檐) != null && eaveBits(r.檐) !== ev) bad('檐', r.檐, eaveNames(ev));
    };
    // Government offices are left as they are (sweep.md): neither built to the panorama nor checked.
    if (r.类 === '政府') { res.unchecked.push('政府机关（照规矩不做、不查）'); results.push(res); continue; }
    if (r.类 === '楼') {
      const [b0, b1] = r.backW == null ? [-2, FIRST_ROW] : [r.backW - 3, r.backW + 4];
      if (r.backW !== r.back) res.notes.push(`缩小版里人行道后沿离水只有 ${r.wetRoom.toFixed(1)} m，退后按比例收成 ${r.backW.toFixed(1)} m`);
      const mine = firstRow(found.filter((x) => x.front <= b1), lo, hi).filter((x) => x.front >= b0).map(describe);
      // The ones standing further forward than the table has the frontage: in the way.
      const ahead = found.filter((x) => x.front < b0 && Math.min(x.bu1, hi) - Math.max(x.bu0, lo) > Math.min(0.3, (hi - lo) / 2) && (!foreign(x) || (corner(x), false))).map(describe);
      res.buildings = mine.map(({ L, x, ...d }) => d);
      // (No room for a house before the water, build-mini puts none: B147.)
      if (!mine.length && r.wetBest - Math.max(r.backW ?? 0, 0.2) < WATER_MIN_HOUSE) { res.unchecked.push(`缩小版里人行道后沿离水最多只有 ${Math.max(0, r.wetBest).toFixed(1)} m，盖不下楼（要人看）`); results.push(res); continue; }
      for (const d of ahead) res.problems.push({ 项: '退后', 表: `${r.back} m`, 游戏: `第 ${d.i} 号楼前脸离人行道后沿 ${d.退后} m，挡在前面` });
      const roadLen = onRoad(r), wetLen = r.wetProf.length ? wetLength(r.wetProf, Math.max(r.backW ?? 0, 0.2) + 2) : 0, free = len - roadLen - wetLen;
      if (roadLen > 0.5) res.notes.push(`这段有 ${roadLen.toFixed(1)} m 在别的路上（路口、巷口），不算行长`);
      // (Where the water slants in so near behind the pavement that no house fits, build-mini keeps the house off: B147.)
      if (wetLen > 0.5) res.notes.push(`这段有 ${wetLen.toFixed(1)} m 离水太近盖不下楼，不算行长`);
      // (A row a road takes all but a sliver of: nothing to put there.)
      // (For a snapshot of the rows judged on a sliver, 审关 11-19; not in the JSON.)
      Object.defineProperty(res, 'free', { value: free });
      Object.defineProperty(res, 'mineN', { value: mine.length });
      const sliver = free < 2.5 && mine.length && mine.every((d) => acrossRoad(d.x, d.x.front));
      if (sliver) res.notes.push(`${mine.map((d) => `第 ${d.i} 号`).join('、')}隔着别的路，是路那边的，不算这行的`);
      if (free < 2.5 && (!mine.length || sliver)) { res.unchecked.push(`缩小版里这段除去别的路只剩 ${free.toFixed(1)} m（要人看）`); results.push(res); continue; }
      // (No house of its own, but another street's table's corner house stands on it: that is the house, judged there.)
      const cornerHere = !mine.length && found.filter((x) => foreign(x) && x.front < b1 && Math.min(x.bu1, hi) - Math.max(x.bu0, lo) > Math.min(0.3, (hi - lo) / 2));
      // (build-mini's own verdict, B150: whether it left the row to a corner house it cannot tell from the map, which
      // shows the house but not that the row had nothing free; a row passing on the map alone is marked for the scan.)
      const taken = (m.cornerTaken ?? []).includes(`${CELL}-${ROAD}:${r.line}`);
      // (Only build-mini's record says the row was left to the corner house: one the map alone shows standing there, where
      // build-mini built the row's own house or nothing, is a row without its house, B151 tightening B150.)
      const leftTo = (list) => {
        for (const x of list) { corner(x); if (taken) faceCheck(x.b); }
        if (!taken) res.problems.push({ 项: '有楼', 表: `楼${r.back != null ? `（退后 ${r.back} m）` : ''}`, 游戏: `这段第一排只有别的表的转角楼 ${list.map((x) => `第 ${x.b.i} 号（${x.b.tr}）`).join('、')}，build-mini 没记「转角楼占了」` });
        res.ok = !res.problems.length;
        results.push(res);
      };
      if (cornerHere && cornerHere.length) { leftTo(cornerHere); continue; }
      // (Or one counted to a neighbouring row but standing over this row's middle where build-mini looks before it builds
      // («转角楼占了»): 菉葭巷 南24, its setback shrunk by the water onto 临顿路 东15/16's corner houses, E4; B147. The same
      // band as build-mini's, lib/frontageTable.mjs cornerHousesOn, B150.)
      if (!mine.length) {
        const bk = Math.max(r.backW ?? 0, 0.2), theirs = near.filter((b) => b.tr && !ownTable(b));
        const on = new Set(cornerHousesOn(r.F, r.u0, r.u1, r.F.w0 + bk, theirs.map((b) => b.p)));
        const band = theirs.filter((b) => on.has(b.p)).map((b) => ({ b, ...inFrame(b, r) }));
        if (band.length) { leftTo(band); continue; }
      }
      // (Only other tables' corner houses in its first row, and build-mini left the row to them: no 占满 to ask of it, the
      // meeting with its neighbours still is; F6-无名17 北7 was judged for 占满, B150.)
      const leftToCorner = taken && mine.length && mine.every((d) => foreign(d.x));
      if (!mine.length) res.problems.push({ 项: '有楼', 表: `楼${r.back != null ? `（退后 ${r.back} m）` : ''}`, 游戏: found.length ? `这段第一排没有楼（附近的楼退后 ${found.map((x) => x.front.toFixed(1)).join('、')} m）` : '这段没有楼' });
      else {
        const cover = (() => {
          const iv = mine.map((d) => [Math.max(d.x.bu0, r.u0), Math.min(d.x.bu1, r.u1)]).sort((p, q) => p[0] - q[0]);
          let sum = 0, end = -Infinity;
          for (const [a, b] of iv) { if (b <= end) continue; sum += b - Math.max(a, end); end = b; }
          return sum / Math.max(len, 0.1);
        })();
        res.cover = +cover.toFixed(2);
        // (For the meeting check below. Each row has its own frame: the ends as points on the map too, for the next row's.)
        const ea = Math.min(...mine.map((d) => d.x.bu0)), eb = Math.max(...mine.map((d) => d.x.bu1));
        Object.defineProperty(res, 'ext', { value: { a: ea, b: eb, pa: r.F.at(ea, r.F.w0), pb: r.F.at(eb, r.F.w0), back: Math.min(...mine.map((d) => d.x.front)), tback: r.back ?? 0, road: roadLen } });
        // (薄片楼, B156: the deepest of the row's own houses under min(4 m, the depth build-mini allowed it, m.tableDepth —
        // not set for a house in a wall, one the water holds back, a gatehouse, lean-to, walk, pavilion or house over the
        // lane). Printed only, not 不对, until it has caught something, T48.)
        const dq = m.tableDepth?.[`${CELL}-${ROAD}:${r.line}`];
        const ownHouses = mine.filter((d) => d.x.b.tr === `${ROAD}:${r.line}` && d.x.b.p?.length === 8);
        if (dq != null && ownHouses.length) {
          // (Depth across the street, square to the frame there, not the house's shorter side: a narrow deep house's is its
          // frontage.)
          const across = (d) => {
            const u = (d.x.bu0 + d.x.bu1) / 2, [ax, ay] = r.F.at(u, r.F.w0), [bx, by] = r.F.at(u, r.F.w0 + 1), L = Math.hypot(bx - ax, by - ay) || 1;
            const p = d.x.b.p, w = [0, 2, 4, 6].map((k) => ((p[k] - ax) * (bx - ax) + (p[k + 1] - ay) * (by - ay)) / L);
            return Math.max(...w) - Math.min(...w);
          };
          const built = Math.max(...ownHouses.map(across));
          if (built < Math.min(4, dq) - 0.25) { res.notes.push(`薄片楼：进深 ${built.toFixed(1)} m，build-mini 允许 ${dq} m（只打印不拦，B156）`); res.thin = +built.toFixed(1); }
        }
        if (leftToCorner) res.notes.push('build-mini 记了「转角楼占了」，不查占满');
        else if (cover * len / Math.max(free, 0.1) < 0.5 && free > 2 * TOL) res.problems.push({ 项: '占满', 表: `楼占这段 ${len.toFixed(1)} m${roadLen > 0.5 ? `（除去别的路 ${free.toFixed(1)} m）` : ''}`, 游戏: `楼只占 ${(cover * len / Math.max(free, 0.1) * 100).toFixed(0)}%` });
        const tower = (b) => b.s === STYLE.CIVIC && b.lm === LOOK.TOWER;
        const towerStoreys = r.朝向 === '山墙朝街' ? Math.max(0, ...mine.filter((d) => tower(d.x.b)).map((d) => d.层数)) : 0;
        for (const d of mine) {
          const tag = `第 ${d.i} 号${d.infill ? '小屋' : '楼'}`;
          // (A corner house another street's table built, b.tr '<road>:<line>': that row's to judge, sweep-plan 第 5 步.)
          if (foreign(d.x)) { res.shares.add(d.i); res.notes.push(`${tag}是${d.x.b.tr.replace(':', '现实表第 ')} 行盖的转角楼，不按这行查`); faceCheck(d.x.b); continue; }
          // (A church's tower with its church on the row too: the church is the row's house, the tower part of it — 宫巷's
          // two flat-topped towers either side of 乐群社会堂's gable, B152. On the gable's street, 山墙朝街, the storeys are
          // the towers' as the table counts them there; on its side, 檐口顺街, the church's own.)
          if (tower(d.x.b) && mine.some((e) => !tower(e.x.b) && e.x.b.s === STYLE.CIVIC)) { res.notes.push(`${tag}是教堂的塔，按教堂查`); continue; }
          const storeysHere = d.x.b.s === STYLE.CIVIC && !tower(d.x.b) && towerStoreys ? Math.max(d.层数, towerStoreys) : d.层数;
          if (r.层数 !== '' && +r.层数 !== storeysHere) res.problems.push({ 项: '层数', 表: r.层数, 游戏: `${tag} ${storeysHere} 层（高 ${d.h} m${storeysHere !== d.层数 ? '，算两边的塔' : ''}）` });
          if (r.屋顶 && r.屋顶 !== d.L.roof) res.problems.push({ 项: '屋顶', 表: r.屋顶, 游戏: `${tag} ${d.屋顶}` });
          // (A pitched roof on two storeys or more has to show from across the street: its rise over the eaves, as
          // buildings.ts addPitchedRoof draws it at the least, with roofRules.json's floor; B141 → B145.)
          else if (r.屋顶 === '坡' && +r.层数 >= 2 && d.L.roof === '坡') {
            const rise = roofRise(d.x.b);
            if (rise < 1.5) res.problems.push({ 项: '屋顶', 表: '坡（从街上看得出）', 游戏: `${tag} 坡顶只起 ${rise.toFixed(1)} m，从街上看成平顶` });
          }
          if (r.朝向 && d.L.ridge != null && r.屋顶 !== '平') {
            const along = angDiff(d.L.ridge, r.F.ang) < Math.PI / 6, across = angDiff(d.L.ridge, r.F.ang) > Math.PI / 3;
            const game = along ? '檐口顺街' : across ? '山墙朝街' : '斜的';
            if (d.L.hip && r.朝向 === '山墙朝街') res.problems.push({ 项: '朝向', 表: r.朝向, 游戏: `${tag} 四坡顶，没有山墙` });
            else if (game !== r.朝向) res.problems.push({ 项: '朝向', 表: r.朝向, 游戏: `${tag} ${game}` });
          }
          if (r.沿街) {
            // (A shop front wants a wall of 2.5 m at least, streetscape.mjs; where the compact map squeezes the row shorter
            // than that no shop can open in it: for a person to look at.)
            // (Or what another road leaves of it: 步行街's last row by 兰花街's mouth, D5.)
            if (r.沿街 === '店开' && !d.店 && free < 2.5) res.unchecked.push(`沿街=店开（游戏里这段${roadLen > 0.5 ? '除去别的路' : ''}只有 ${free.toFixed(1)} m，不到店面最短的 2.5 m）`);
            else if (r.沿街 === '店开' && !d.店) res.problems.push({ 项: '沿街', 表: '店开', 游戏: `${tag} 没有开着的店${d.x.b.cl ? '（cl 关门）' : ''}` });
            if (['卷帘关', '车库卷帘', '住家', '围墙', '空关'].includes(r.沿街) && d.店) res.problems.push({ 项: '沿街', 表: r.沿街, 游戏: `${tag} 开着店` });
            if (r.沿街 === '车库卷帘' && !(d.x.b.sh || (d.L.shutters && d.x.b.s === STYLE.MODERN))) res.problems.push({ 项: '沿街', 表: '车库卷帘', 游戏: `${tag} 底层没有卷帘门（没有 sh）` });
            // (退后m 2 or more: the wall stands at the pavement and the house behind it shows its windows over it, the
            // wall looked for below; 乔司空巷's walk-up behind a block wall, D5 spot-check 11-10.)
            if (r.沿街 === '围墙' && !(r.back >= 2) && !d.x.b.bw) res.problems.push({ 项: '沿街', 表: '围墙', 游戏: `${tag} 临街面开着门窗（没有 bw）` });
            // (Boarded up as a derelict, vc, only with old walls, build-mini; a new row nobody has moved into keeps windows.)
            if (r.沿街 === '空关' && r.墙 === '白旧' && !d.x.b.vc && !d.x.b.cl) res.notes.push(`${tag} 不是空关老宅（vc）也不是关门（cl），要人看`);
            if (r.沿街 === '空关' && r.墙 !== '白旧' && d.x.b.vc) res.problems.push({ 项: '沿街', 表: `空关（墙${r.墙}）`, 游戏: `${tag} 封成破老宅（vc）` });
            // (Doors and windows in the table, a front on the street in the game: a house set back past streetscape's
            // reach got none and stood as a blank box, 桃花桥路 西49, B141. A house's own, where fronts are dealt out.)
            if (['店开', '卷帘关', '车库卷帘', '住家'].includes(r.沿街) && [STYLE.TRADITIONAL, STYLE.MODERN, STYLE.COMMERCIAL].includes(d.x.b.s) && !d.x.b.vc && !d.x.b.bw && free >= 2.5 && d.x.ov >= 2.5 && !frontOnStreet(d.x.b, r.F)) res.problems.push({ 项: '沿街', 表: r.沿街, 游戏: `${tag} 朝这条街的墙上没有门窗（没有 fr）` });
          }
          if (r.墙) {
            if (!WALLS.includes(r.墙)) res.notes.push(`墙「${r.墙}」不认识`);
            else if (r.墙 !== d.L.wall) res.problems.push({ 项: '墙', 表: r.墙, 游戏: `${tag} ${d.L.wall}` });
          }
          // (The tiled pent eaves, B144: the house's ev against the 檐 cell's bits.)
          if (r.檐 && eaveBits(r.檐) != null && eaveBits(r.檐) !== (d.x.b.ev ?? 0)) res.problems.push({ 项: '檐', 表: r.檐, 游戏: `${tag} ${eaveNames(d.x.b.ev ?? 0)}` });
        }
        if (r.沿街 === '围墙' && r.back >= 2) {
          const segs = finds.filter((f) => f[4] === FIND.LowWall).map((f) => f.slice(0, 4)), w1 = r.back - 0.5;
          if (!(segsIn(r, segs, w1) && longEnough(r, segs, w1))) res.problems.push({ 项: '沿街', 表: `围墙（退后 ${r.back} m：墙在人行道边）`, 游戏: '楼前人行道边没有墙' });
        }
      }
    } else {
      // (A 退后m under 4 m on a row with no house is taken as the first row's 3 m: nothing stands right on the pavement.)
      const limit = r.back == null ? FIRST_ROW : Math.max(r.back - 1, 3);
      const look = lookUp(r);
      // (墙后楼免检, B152: a temple's, a garden's, a pagoda's or a landmark's hall right behind the row's wall — 狮子林's
      // halls behind its 5 m white wall on 园林路, 城隍庙's behind its yellow wall on 无名5, 北寺塔 behind 报恩寺's — is the
      // panorama's, the wall's tiles under its eaves. Only where the row's wall is found, runs in front of most of
      // the building's stretch, and the building stands wholly behind it; anything else in the first 6 m is still in the way.)
      const LANDMARK = [STYLE.TEMPLE, STYLE.PAGODA, STYLE.MUSEUM, STYLE.GARDEN, STYLE.PAVILION, STYLE.CIVIC];
      const behindWall = (x) => {
        if (!look?.ok || !look.segs || !LANDMARK.includes(x.b.s) || x.b.tr) return false;
        const a = Math.max(x.bu0, r.u0 - TOL), z = Math.min(x.bu1, r.u1 + TOL);
        // (Along 0.6 of its stretch at least: at a corner the junction's kerb keeps the wall off its first metres, the
        // building's end there facing the other street — 城隍庙's 头门 on 景德路, its side on 无名5.)
        if (z - a < 0.3 || rowCover(r.F, a, z, look.segs, x.front) < 0.6) return false;
        // The wall's line along the building: its back face within the front by 0.1 m at least.
        let wallW = -Infinity;
        // (Along each piece every half metre: a 28 m piece's ends and middle all fell outside 云林逸韵's stretch on 园林路 12.)
        for (const [ax, ay, bx, by] of look.segs) for (let k = 0, n = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5)); k <= n; k++) {
          const [u, w] = r.F.uw(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n);
          if (u >= a - 1 && u <= z + 1 && w - r.F.w0 < x.front) wallW = Math.max(wallW, w - r.F.w0);
        }
        return wallW > -3 && x.front >= wallW + 0.2;
      };
      for (const x of firstRow(found, lo, hi)) {
        // (Its front within the row's stretch, lo..hi: a building standing slant across the row's end has its nearest
        // corner outside it — 包衙前 北8's OSM block, 3.4 m off at u −2.4, 12 m back over the row itself, r9.)
        const fr = frontIn(x.b, r.F, lo, hi);
        if (fr >= limit) continue;
        if (foreign(x)) { corner(x); continue; }
        if (behindWall(x)) { res.notes.push(`第 ${x.b.i} 号楼是墙后的地标（前脸离人行道后沿 ${x.front.toFixed(1)} m），墙在它前面，不按「不能有楼」查`); continue; }
        // (A building that is mostly another row's, past this one's ends, is that row's.)
        const d = describe(x);
        res.problems.push({ 项: '不能有楼', 表: `${r.类}${r.back != null ? `（楼退后 ${r.back} m）` : ''}`, 游戏: `第 ${d.i} 号${d.infill ? '小屋' : '楼'} ${d.层数} 层，前脸离人行道后沿 ${+fr.toFixed(1)} m，占这段 ${d.占} m` });
      }
      if (look) {
        res.lookup = { what: look.what, n: look.n };
        // (Not found where the compact map has the row mostly on another road, inside a junction: for a person to look at.)
        if (!look.ok && !['路口', '巷口'].includes(r.类) && onRoad(r) > 0.7 * len) res.unchecked.push(`${r.类}这段缩小版里大半在别的路上（路口里），查不到，要人看`);
        else if (!look.ok) res.problems.push({ 项: r.类, 表: r.类, 游戏: `这段查不到${look.what}` });
        // (A mouth is open: no wall along half of it, its ends left out, where the neighbours' walls stop. A garden's wall
        // closed 韩衙庄 北14's drive from both sides, B141.)
        const shut = ['路口', '巷口'].includes(r.类) && len >= 2 ? mouthClosed(r) : [];
        if (shut.length) res.problems.push({ 项: r.类, 表: `${r.类}（开着）`, 游戏: `口子中间被${shut.join('、')}封住一半以上` });
      } else res.unchecked.push(`${r.类}本身（只查了不能有楼）`);
      for (const k of ['层数', '屋顶', '朝向', '沿街', '墙', '檐']) if (r[k]) res.unchecked.push(`${k}=${r[k]}（不是楼）`);
    }
    if (r.依据 === '') res.notes.push('依据是空的');
    res.ok = !res.problems.length;
    results.push(res);
  }

  // The fixture rows (sweep-plan 第 7 步): the thing there, near its place along the street on its side, from the middle
  // line to just past the pavement's back.
  const FIX_REACH = { 电线杆: 6, 路灯: 8, 指路牌: 8, 信号灯: 15, 公交站: 15, 自行车桩: 8, 岗亭: 6, 消防栓: 6, 桩: 5, 配电箱: 6 };
  const stride = (a, n) => { const out = []; for (let k = 0; k + n - 1 < (a ?? []).length; k += n) out.push(a.slice(k, k + n)); return out; };
  const amen = stride(m.amenities, 5), findsK = (k, n) => finds.filter((f) => f[4] === k && (n == null || f[5] === n));
  const THINGS = {
    电线杆: () => stride(m.poles, 4), 路灯: () => [...stride(m.lamps, 3), ...amen.filter((x) => [15, 26, 27].includes(x[3]))],
    指路牌: () => [...amen.filter((x) => x[3] === 21), ...findsK(13)], 信号灯: () => findsK(13, 1), 公交站: () => stride(m.busStops, 6),
    自行车桩: () => amen.filter((x) => x[3] === 25), 岗亭: () => findsK(15), 消防栓: () => amen.filter((x) => x[3] === 18),
    桩: () => amen.filter((x) => [36, 37, 38].includes(x[3])), 配电箱: () => amen.filter((x) => x[3] === 19),
  };
  for (const f of fixtures) {
    const [axis, side] = SIDES[f.侧], t = (+f.x从 + +f.x到) / 2, at = warp(...realPoint(axis, side, t));
    const res = { line: f.line, 侧: f.侧, x从: +f.x从, x到: +f.x到, 类: f.类, ok: true, problems: [], notes: [], buildings: [], unchecked: [], miniLen: 0 };
    let F = frameAt(...at);
    if (!F) { res.unchecked.push('游戏里找不到这条街在这里（要人看）'); results.push(res); continue; }
    // (Where the street's nearest way at the point is a sunken one (乐桥's cutting, u), on the nearest way on the ground of
    // any street, as build-mini puts a fixture row's thing (lineOn, ground): 干将东路 28's booth by 人民路, r9.)
    if (sunkenAt(...at)) {
      let b = null;
      for (const r of m.roads) {
        if (r.u || r.k > 3 || r.b || r.mp) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) { const [px, py, d] = closestOnSegment(...at, ...r.p.slice(j, j + 4)); if (!b || d < b.d) b = { px, py, d, r, j }; }
      }
      if (b) {
        let [ux, uy] = wayDirAt(b.r.p, b.j, b.px, b.py);
        if ((at[0] - b.px) * -uy + (at[1] - b.py) * ux < 0) { ux = -ux; uy = -uy; }
        F = { ...frameOf(b.px, b.py, ux, uy, b.r.w / 2 + frontOf(b.r) + 0.4), end: false, r: b.r };
        res.notes.push('本街这里是下沉段，按最近的地面路量');
      }
    }
    // (Off the end of the street's way in the game — the rest of the lane not on the compact map — along the real
    // street there, not the end piece's bearing: 无名3 西150's lamp 15 m past a 5 m stub whose end had turned, r3.)
    if (F.end) {
      const a = warp(...realPoint(axis, side, t - 2)), b = warp(...realPoint(axis, side, t + 2));
      let ux = b[0] - a[0], uy = b[1] - a[1];
      const L = Math.hypot(ux, uy);
      if (L > 0.1) {
        ux /= L; uy /= L;
        if ((at[0] - F.ox) * -uy + (at[1] - F.oy) * ux < 0) { ux = -ux; uy = -uy; }
        F = { ...frameOf(F.ox, F.oy, ux, uy, F.w0), end: true, r: F.r };
      }
    }
    const uf0 = F.uw(...at)[0], R = FIX_REACH[f.类];
    let uf = uf0;
    // (Its place squeezed onto a crossing street's carriageway, which the compact map keeps at full width while it
    // shrinks the block: measured from the nearest point along this street's kerb clear of it, where the thing can
    // stand at all. 东花桥巷 南365's cabinet by 老鸿兴 and 菉葭巷 南416's booth, a few metres from 临顿路, came out on
    // 临顿路's lanes, E4.)
    const inCross = (u) => { const [x, y] = F.at(u, F.w0 - 0.5); return crossSegs.some(({ sg, half }) => closestOnSegment(x, y, ...sg)[2] < half + 0.6); };
    if (crossSegs.some(({ sg, half }) => closestOnSegment(...at, ...sg)[2] < half) && inCross(uf)) {
      for (let d = 0.5; d <= 20; d += 0.5) {
        const c = [uf - d, uf + d].find((u) => !inCross(u));
        if (c != null) { res.notes.push(`表的位置在缩小版里落在横街车行道上，也从 ${d} m 外路边量`); uf = c; break; }
      }
    }
    // (From the middle line: a service road's belt on its left, vl, is the street's middle, the bus stop's island on it
    // — 西北街 南-118, r3.)
    const wMin = F.r?.vl ? -F.r.w / 2 - 1 : -1;
    const hit = THINGS[f.类]().find(([x, y]) => { const [u, w] = F.uw(x, y); return (Math.abs(u - uf) <= R || Math.abs(u - uf0) <= R) && w >= wMin && w <= F.w0 + 4; });
    if (hit) res.lookup = { what: f.类, n: `在 (${hit[0]},${hit[1]})` };
    else { res.problems.push({ 项: '有无', 表: f.类, 游戏: `这一侧前后 ${R} m 里没有` }); res.ok = false; }
    results.push(res);
  }

  // A hole in a side is a stretch nobody checked: the row after it is 不对 (a row deleted from the table can't pass).
  // (Over all rows, 无资料 ones too: they fill their stretch.)
  const sides = new Map();
  for (const r of all) { if (!sides.has(r.侧)) sides.set(r.侧, []); sides.get(r.侧).push(r); }
  for (const [, list] of sides) {
    const lo = (r) => Math.min(+r.x从, +r.x到), hi = (r) => Math.max(+r.x从, +r.x到);
    const sorted = [...list].sort((a, b) => lo(a) - lo(b));
    for (let i = 1; i < sorted.length; i++) {
      const gap = lo(sorted[i]) - hi(sorted[i - 1]);
      if (gap <= 0.5) {
        // Two houses the table has wall to wall, at one building line, stand so: both trimmed alike for a corner house
        // at one end left a 3 m slit at the other (观前街 南35、36, B141). MEET m, what a house's ends are trimmed by.
        const A = results.find((x) => x.line === sorted[i - 1].line), B = results.find((x) => x.line === sorted[i].line);
        if (A?.ext && B?.ext && A.ext.road < 0.5 && B.ext.road < 0.5 && Math.abs(A.ext.back - B.ext.back) < 2 && Math.abs(A.ext.tback - B.ext.tback) < 2) {
          const ub = [A.geo.F.uw(...B.ext.pa)[0], A.geo.F.uw(...B.ext.pb)[0]];
          const slit = Math.max(Math.min(...ub) - A.ext.b, A.ext.a - Math.max(...ub));
          B.slit = +slit.toFixed(1);
          if (slit > MEET) { B.problems.push({ 项: '相接', 表: '和上一行的楼挨着', 游戏: `两栋之间空了 ${slit.toFixed(1)} m` }); B.ok = false; }
        }
        continue;
      }
      const res = results.find((x) => x.line === sorted[i].line) ?? results.find((x) => x.line === sorted[i - 1].line);
      if (!res) continue;
      res.problems.push({ 项: '空档', 表: `${hi(sorted[i - 1])}..${lo(sorted[i])} 没有行`, 游戏: `${gap.toFixed(1)} m 没核` });
      res.ok = false;
    }
  }
  const bad = results.filter((x) => !x.ok).length;
  return { table, cell: CELL, road: ROAD, rows: results.length, ok: results.length - bad, bad, nodata, results };
}
