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
//   Not 楼: no building with its front nearer the pavement than 退后m - 1, at least 3 m (without 退后m, 6 m). And what can be looked
//       up: 树 trees, 绿篱 clipped shrubs, 矮墙 low walls (finds), 漏窗墙 garden walls, 月洞门墙 a moon gate, 围挡 hoardings
//       or a building site, 路口/巷口 another road or a yard where the map has none (plazas). The rest (停车场, 空地, 桥, 河岸; 水泥 walls) are for a person to look at.

import { existsSync, readFileSync } from 'node:fs';
import { ROOT } from './baiduPano.mjs';
import { awayFromOtherHalf, closestOnSegment, pointInRing, positionSeed, unflat, wayDirAt } from './geometry.mjs';
import { dataMismatch, warp } from './miniWarp.mjs';
import { frontOf } from './roadStandard.mjs';
import { backByWater, eaveBits, NO_DATA, readFrontageTable, realStreet, rowCover, rowDepth, SIDES, streetKey, waterProfile, waterRoom, WATER_MIN_HOUSE, wetLength } from './frontageTable.mjs';

/** Compact-map metres a row's ends give either way. */
const TOL = 1.5;
/** Without 退后m: how far back from the pavement a building still stands in the first row. */
const FIRST_ROW = 6;

const STYLE = { TRADITIONAL: 0, MODERN: 1, COMMERCIAL: 4, PAVILION: 8 };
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
const WALLS = ['白新', '白一般', '白旧', '清水砖', '瓷砖', '玻璃', '水泥', '石材米', '石材灰', '石材红', '金属板'];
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
  const real = realStreet(core, ROAD);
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
    else wall = '其他';
    return { storeys, roof: g ? '坡' : '平', ridge: g ? g[2] : null, hip: g ? g[5] !== ROOF_GABLE : false, wall, timber, shutters, randomRoof: g && !b.g };
  }

  // ----- per row: a frame on the compact map's street -----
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
  function frameAt(x, y) {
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
    const k = Math.min(...miniSegs.filter(({ s, r }) => !r.u && closestOnSegment(x, y, ...s)[2] < near0 + 25 && alongside(r.p)).map(({ r }) => r.k));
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
    const ox = best.px, oy = best.py;
    return { ox, oy, ux, uy, ang: Math.atan2(uy, ux), at: (u, w) => [ox + ux * u - uy * w, oy + uy * u + ux * w], w0: best.r.w / 2 + frontOf(best.r) + 0.4, uw: (px, py) => [(px - ox) * ux + (py - oy) * uy, -(px - ox) * uy + (py - oy) * ux] };
  }

  for (const r of rows) {
    const [axis, side] = SIDES[r.侧];
    const t0 = +r.x从, t1 = +r.x到, tm = (t0 + t1) / 2;
    const F = frameAt(...warp(...realPoint(axis, side, tm)));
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
  /** Whether a building's middle stands on another road's carriageway. */
  const overOther = (b) => {
    let cx = 0, cy = 0;
    for (let k = 0; k < b.p.length; k += 2) { cx += b.p[k]; cy += b.p[k + 1]; }
    cx /= b.p.length / 2; cy /= b.p.length / 2;
    return m.roads.some((q) => { if (streetKey(q, m.names) === ROAD) return false; for (let i = 0; i + 3 < q.p.length; i += 2) if (closestOnSegment(cx, cy, ...q.p.slice(i, i + 4))[2] < q.w / 2) return true; return false; });
  };
  // (The water behind each 楼 row: where the compact map leaves less room than its 退后m and depth, build-mini shrinks
  // both by one ratio, lib/frontageTable.mjs backByWater, B147.)
  const wetPolys = (m.water?.polys ?? []).map((w) => {
    const P = unflat(w.p), xs = P.map((q) => q[0]), ys = P.map((q) => q[1]);
    return { P, H: (w.hl ?? []).map(unflat), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
  for (const r of rows) {
    if (r.类 !== '楼') continue;
    // (Only the water near the row, 31 m round its ends.)
    const ends = [r.F.at(r.u0, r.F.w0), r.F.at(r.u1, r.F.w0)], R = 31;
    const bx = [Math.min(ends[0][0], ends[1][0]) - R, Math.min(ends[0][1], ends[1][1]) - R, Math.max(ends[0][0], ends[1][0]) + R, Math.max(ends[0][1], ends[1][1]) + R];
    const near = wetPolys.filter(({ box }) => box[0] <= bx[2] && box[2] >= bx[0] && box[1] <= bx[3] && box[3] >= bx[1]);
    const wetAt = (x, y) => near.some(({ P, H, box }) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3] && pointInRing([x, y], P) && !H.some((h) => pointInRing([x, y], h)));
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
        return { what: '矮墙', n, ok: n > 0 && longEnough(r, segs, w1) };
      }
      case '漏窗墙': {
        const segs = (m.gardenWalls ?? []).flatMap((p) => { const out = []; for (let i = 0; i + 3 < p.length; i += 2) out.push(p.slice(i, i + 4)); return out; }), n = segsIn(r, segs, w1);
        return { what: '园墙', n, ok: n > 0 && longEnough(r, segs, w1) };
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
    const len = r.u1 - r.u0;
    res.miniLen = +len.toFixed(1);
    // (The row laid out on the compact map, for frontage-lint; not in the JSON.)
    Object.defineProperty(res, 'geo', { value: { F: r.F, u0: r.u0, u1: r.u1, back: r.back } });
    const lo = r.u0 + Math.min(TOL, len / 4), hi = r.u1 - Math.min(TOL, len / 4);
    const describe = (x) => {
      const L = looks(x.b);
      return { i: x.b.i, infill: !!x.b.infill, h: x.b.h, 层数: L.storeys, 屋顶: L.roof + (L.randomRoof ? '(随机)' : ''), 墙: L.wall, 店: shopOnStreet(x.b, r.F), 退后: +x.front.toFixed(1), 占: +x.ov.toFixed(1), L, x };
    };
    // (A row the compact map squeezes under 1 m, a corner's sliver: nothing in the game to tell it by, sweep-plan 第 5 步.)
    if (len < 1) { res.unchecked.push(`缩小版里只有 ${len.toFixed(1)} m，挤没了（要人看）`); results.push(res); continue; }
    /** A corner house another street's table built (b.tr): that row's, neither this row's house nor in its way. */
    const foreign = (x) => x.b.tr && !ownTable(x.b);
    const corner = (x) => { res.shares.add(x.b.i); res.notes.push(`第 ${x.b.i} 号楼是${x.b.tr.replace(':', '现实表第 ')} 行盖的转角楼，不按这行查`); };
    // Government offices are left as they are (sweep.md): neither built to the panorama nor checked.
    if (r.类 === '政府') { res.unchecked.push('政府机关（照规矩不做、不查）'); results.push(res); continue; }
    if (r.类 === '楼') {
      const [b0, b1] = r.backW == null ? [-2, FIRST_ROW] : [r.backW - 3, r.backW + 4];
      if (r.backW !== r.back) res.notes.push(`缩小版里人行道后沿离水只有 ${r.wetRoom.toFixed(1)} m，退后按比例收成 ${r.backW.toFixed(1)} m`);
      const mine = firstRow(r.found.filter((x) => x.front <= b1), lo, hi).filter((x) => x.front >= b0).map(describe);
      // The ones standing further forward than the table has the frontage: in the way.
      const ahead = r.found.filter((x) => x.front < b0 && Math.min(x.bu1, hi) - Math.max(x.bu0, lo) > Math.min(0.3, (hi - lo) / 2) && (!foreign(x) || (corner(x), false))).map(describe);
      res.buildings = mine.map(({ L, x, ...d }) => d);
      // (No room for a house before the water, build-mini puts none: B147.)
      if (!mine.length && r.wetBest - Math.max(r.backW ?? 0, 0.2) < WATER_MIN_HOUSE) { res.unchecked.push(`缩小版里人行道后沿离水最多只有 ${Math.max(0, r.wetBest).toFixed(1)} m，盖不下楼（要人看）`); results.push(res); continue; }
      for (const d of ahead) res.problems.push({ 项: '退后', 表: `${r.back} m`, 游戏: `第 ${d.i} 号楼前脸离人行道后沿 ${d.退后} m，挡在前面` });
      const roadLen = onRoad(r), wetLen = r.wetProf.length ? wetLength(r.wetProf, Math.max(r.backW ?? 0, 0.2) + 2) : 0, free = len - roadLen - wetLen;
      if (roadLen > 0.5) res.notes.push(`这段有 ${roadLen.toFixed(1)} m 在别的路上（路口、巷口），不算行长`);
      // (Where the water slants in so near behind the pavement that no house fits, build-mini keeps the house off: B147.)
      if (wetLen > 0.5) res.notes.push(`这段有 ${wetLen.toFixed(1)} m 离水太近盖不下楼，不算行长`);
      // (A row a road takes all but a sliver of: nothing to put there.)
      if (free < 2.5 && !mine.length) { res.unchecked.push(`缩小版里这段除去别的路只剩 ${free.toFixed(1)} m（要人看）`); results.push(res); continue; }
      // (No house of its own, but another street's table's corner house stands on it: that is the house, judged there.)
      const cornerHere = !mine.length && r.found.filter((x) => foreign(x) && x.front < b1 && Math.min(x.bu1, hi) - Math.max(x.bu0, lo) > Math.min(0.3, (hi - lo) / 2));
      if (cornerHere && cornerHere.length) { for (const x of cornerHere) corner(x); results.push(res); continue; }
      // (Or one counted to a neighbouring row but standing over this row's middle where build-mini looks before it builds
      // («转角楼占了»): 菉葭巷 南24, its setback shrunk by the water onto 临顿路 东15/16's corner houses, E4; B147.)
      if (!mine.length) {
        const q4 = Math.min(1.5, (r.u1 - r.u0) / 4), bk = Math.max(r.backW ?? 0, 0.2);
        const band = near.filter((b) => b.tr && !ownTable(b)).map((b) => ({ b, ...inFrame(b, r) })).filter((x) => Math.min(x.bu1, r.u1 - q4) - Math.max(x.bu0, r.u0 + q4) > 0 && x.front < bk + 1.5 && x.far > bk);
        if (band.length) { for (const x of band) corner(x); results.push(res); continue; }
      }
      if (!mine.length) res.problems.push({ 项: '有楼', 表: `楼${r.back != null ? `（退后 ${r.back} m）` : ''}`, 游戏: r.found.length ? `这段第一排没有楼（附近的楼退后 ${r.found.map((x) => x.front.toFixed(1)).join('、')} m）` : '这段没有楼' });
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
        if (cover * len / Math.max(free, 0.1) < 0.5 && free > 2 * TOL) res.problems.push({ 项: '占满', 表: `楼占这段 ${len.toFixed(1)} m${roadLen > 0.5 ? `（除去别的路 ${free.toFixed(1)} m）` : ''}`, 游戏: `楼只占 ${(cover * len / Math.max(free, 0.1) * 100).toFixed(0)}%` });
        for (const d of mine) {
          const tag = `第 ${d.i} 号${d.infill ? '小屋' : '楼'}`;
          // (A corner house another street's table built, b.tr '<road>:<line>': that row's to judge, sweep-plan 第 5 步.)
          if (foreign(d.x)) { res.shares.add(d.i); res.notes.push(`${tag}是${d.x.b.tr.replace(':', '现实表第 ')} 行盖的转角楼，不按这行查`); continue; }
          if (r.层数 !== '' && +r.层数 !== d.层数) res.problems.push({ 项: '层数', 表: r.层数, 游戏: `${tag} ${d.层数} 层（高 ${d.h} m）` });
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
          if (r.檐 && eaveBits(r.檐) != null && eaveBits(r.檐) !== (d.x.b.ev ?? 0)) {
            const names = (bits) => Object.entries({ 底层: 1, 每层: 2, 顶: 4 }).filter(([, k]) => bits & k).map(([n]) => n).join('、') || '无';
            res.problems.push({ 项: '檐', 表: r.檐, 游戏: `${tag} ${names(d.x.b.ev ?? 0)}` });
          }
        }
        if (r.沿街 === '围墙' && r.back >= 2) {
          const segs = finds.filter((f) => f[4] === FIND.LowWall).map((f) => f.slice(0, 4)), w1 = r.back - 0.5;
          if (!(segsIn(r, segs, w1) && longEnough(r, segs, w1))) res.problems.push({ 项: '沿街', 表: `围墙（退后 ${r.back} m：墙在人行道边）`, 游戏: '楼前人行道边没有墙' });
        }
      }
    } else {
      // (A 退后m under 4 m on a row with no house is taken as the first row's 3 m: nothing stands right on the pavement.)
      const limit = r.back == null ? FIRST_ROW : Math.max(r.back - 1, 3);
      for (const x of firstRow(r.found, lo, hi)) {
        if (x.front >= limit) continue;
        if (foreign(x)) { corner(x); continue; }
        // (A building that is mostly another row's, past this one's ends, is that row's.)
        const d = describe(x);
        res.problems.push({ 项: '不能有楼', 表: `${r.类}${r.back != null ? `（楼退后 ${r.back} m）` : ''}`, 游戏: `第 ${d.i} 号${d.infill ? '小屋' : '楼'} ${d.层数} 层，前脸离人行道后沿 ${d.退后} m，占这段 ${d.占} m` });
      }
      const look = lookUp(r);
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
    const F = frameAt(...at);
    if (!F) { res.unchecked.push('游戏里找不到这条街在这里（要人看）'); results.push(res); continue; }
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
    const hit = THINGS[f.类]().find(([x, y]) => { const [u, w] = F.uw(x, y); return (Math.abs(u - uf) <= R || Math.abs(u - uf0) <= R) && w >= -1 && w <= F.w0 + 4; });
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
