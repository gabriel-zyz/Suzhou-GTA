// 路面表核对 (sweep-plan 第 9 步): a 路面表 (roadTable.mjs) row by row against the compact map's data, so a sweep can't
// call a carriageway done that the game doesn't draw. Shared by frontage-check.mjs (… 路面), build-mini.mjs (every table
// after writing the map) and check.mjs (the tables pass; the check can fail).
//
//   checkRoadTable(mini, core, cell, road, { table })  -> { table, rows, ok, bad, results } or { error }
//   roadAt(mini, core, road, axis)                     -> what the game has along the street (for gameTable and the check)
//   gameTable(mini, core, road, axis, lo, hi)          -> a table written from the game itself (the self-test's)
//   tableStretches(mini, core, cell, road)             -> the table's 段 rows on the ways, for build-mini's RoadData.sg
//
// How a row is found in the game: the real street's middle line (frontageTable.mjs realStreet) at t, warped to the
// compact map (miniWarp.mjs), the compact map's ways of that name there (the nearest, and a dual carriageway's other
// half within 14 m of it, parallel). A 段 row is looked at every 3 m inside it (2 m in from its ends), and each column
// read off the ways as the game draws them; a column is 不对 when over a quarter of the looks differ from the table.
//   车道数: RoadData.ln, else by width as turnLanes.ts laneCount (a 小马路 with its non-motor lanes painted off or parking
//           bays: one); 0 a one-way street not split from another, a lane, a paved street; a two-way lane: its ln
//           (build-mini sets it from a 路面表), else one with a centre line painted (its stretch's), else 0.
//   中线:   markings.ts: a two-way street 6 m or wider: 单黄实, 双黄实 from 12 m; a dual carriageway: m 1 护栏, 3 花箱护栏,
//           2 双黄实 (单黄虚 where its halves are under 6 m), none and apart: 绿化带; lanes (s 小巷 and the paved): 无, or
//           单黄虚 where a paintMarks dashed centre line (kind 3) runs; nt (behind a gate): 无. 白虚 (a white dashed line
//           down the middle, R66) only from a stretch.
//   边线:   ye 黄实; a street 6 m or wider 白实; lanes 无.
//   机非分隔: f with v 绿化带, with fp 划线, else 护栏; a 小马路 10.5 m or wider painting its non-motor lanes: 划线; a dual
//           carriageway's half with a kerb railing (kp, 干将路): 护栏.
//   停车格: pk (a two-way street: 两侧; a dual carriageway's half drawn across a yellow line, m 2: its side).
//   路面, 铺法: s 大马路/小马路/小巷 沥青, or 砖 with hb (铺法 hb 1–4 人字纹/横排错缝/顺排/老砖), 水泥 hb 5; 步行街, 石板路
//           石板; 老巷 弹石.
//   行道树: the trees (WorldData.trees) on each side, out to just behind the pavement (0.2 m), not a cross street's: a kind
//           in the table wants one of it within the row or 6 m past its ends; 无 at most one within it, a row being two or
//           more (shrubs, pots and planters aren't street trees).
//   路灯:   lamps (普通: lamps, tall and slim lamps), lanterns (宫灯), hanging lamps (灯笼), as 行道树 but 15 m past.
// A way with stretches from a 路面表 (RoadData.sg, built by tableStretches below): 中线, 边线, 机非分隔 (划线 or 无) and
// 停车格 read off the stretch at the look, not the way's own rule (a code -1 there: the way's own).
// Point rows: 斑马线 a zebra painted by itself (paintMarks 0) within 15 m, or a signalled junction there (two roads of
// class 1 or above crossing, not in signals.ts UNLIT); 导向箭头 an approach to one within 60 m, painted (markings.ts), or
// an arrow painted by itself (paintMarks 7) within 15 m;
// 黄网格 a yellow box within 15 m; 公交港湾线 the yellow zigzag before a bus stop (paintMarks 2) within 20 m; 减速带 a
// speed bump (paintMarks 8) within 6 m; 电线杆 poles along it (one per 50 m), on its side if 侧 is given.
// In a junction's box (a look on a crossing street's carriageway) markings.ts paints no lines (a street painted from its
// 路面表 keeps its middle line across a lane's mouth): those columns read 无 there (车道数 goes on, the approach's), and the box's looks are left out of
// them unless the whole row is in junctions.
// A hole in the run of 段 rows makes the row after it 不对 (a deleted row can't pass).
// An L-shaped street or a lane with a branch (T46): rows with a 走向 of their own are looked at along that leg (roadAt's
// `along`: the real street's lines that way only), each axis's run of 段 rows on its own (roadTableParts).
// A row with a 层 (R69) is looked at on the game's ways of that level only: 下穿 the cutting's (RoadData u), 地面 the
// others; a row without, on both (the nearest), as before. 见邻格 rows (the stretch is in the next cell's table) count in
// the run of 段 rows and aren't checked here, apart from 无资料.

import { existsSync, readFileSync } from 'node:fs';
import { ROOT } from './baiduPano.mjs';
import { closestOnSegment, farFromSeg, SKIP_PAD } from './geometry.mjs';
import { junctionFillRings } from './junctionFillRings.mjs';
import { dataMismatch, warp } from './miniWarp.mjs';
import { frontOf } from './roadStandard.mjs';
import { realStreet, streetKey } from './frontageTable.mjs';
import { cellBox } from './sweepCells.mjs';
import { AXIS_SIDES, CENTRE_NAME, EDGE_NAME, KERB, LAYERS, parseTrees, POINT_RUNS, readRoadTable, roadTableFile, SEGMENT, SG_STRIDE, splitByAxis, stretchCodes } from './roadTable.mjs';

const STD = { MAIN: 0, STREET: 1, LANE: 2, PEDESTRIAN: 3, STONE: 4, OLD_LANE: 5 };
/** turnLanes.ts. */
const PARKING_BAY = 2.2, BIKE_LANES_FROM = 10.5;
const PAVING = ['人字纹', '横排错缝', '顺排', '老砖'];
const TREE_NAMES = { 1: '法桐', 10: '法桐', 0: '香樟', 11: '香樟', 7: '银杏', 13: '银杏', 14: '银杏' };
/** Not street trees: shrubs, pots, planters (TreeKind 8, 9, 12). */
const NOT_TREES = new Set([8, 9, 12]);
/** TreeKind Plane and PlaneStreet (src/world/types.ts): a belt's plane trees are planted as street ones (greenBelts.ts). */
const TREE_PLANE = 1, TREE_PLANE_STREET = 10;
/** surfaceLevels.ts SURFACE_Y.road (by road kind) and APRON. */
const RIBBON_Y = [0.13, 0.11, 0.09, 0.08, 0.07], APRON = 1.1;
/** A 段 row is looked at this often, starting this far in from its ends. */
const STEP = 3, INSET = 2;
/** Trees are looked for out to the pavement's back plus 0.2 m (reach is plus 1.5). */
export const TREE_SLACK = -1.3;
/** Over this share of a row's looks differing from the table: 不对. */
const SLACK = 0.25;
const ROW_COLUMNS = ['车道数', '中线', '边线', '机非分隔', '停车格', '路面', '铺法', '行道树', '路灯'];
let KNOWN_ROWS = null;
/** scripts/known-spots.json's cat road-row entries: a 路面表 row's columns the compact map can't draw. */
const knownRows = () => (KNOWN_ROWS ??= JSON.parse(readFileSync(`${ROOT}/scripts/known-spots.json`, 'utf8')).spots.filter((q) => q.cat === 'road-row'));

/** The junctions signals.ts leaves without lights: 'a|b' both ways. */
let unlit = null;
function unlitPairs() {
  if (unlit) return unlit;
  const src = readFileSync(`${ROOT}/src/vehicles/signals.ts`, 'utf8');
  const block = src.slice(src.indexOf('const UNLIT'), src.indexOf('];', src.indexOf('const UNLIT')));
  unlit = new Set();
  for (const [, a, b] of block.matchAll(/\['([^']+)', '([^']+)'\]/g)) { unlit.add(`${a}|${b}`); unlit.add(`${b}|${a}`); }
  return unlit;
}

/** The street's axis: the table's '# 走向', else the real map's lines of it, wider east–west (x) or north–south (y). */
export function streetAxis(core, road) {
  const real = realStreet(core, road);
  if (!real) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of real.segs) { minX = Math.min(minX, s[0], s[2]); maxX = Math.max(maxX, s[0], s[2]); minY = Math.min(minY, s[1], s[3]); maxY = Math.max(maxY, s[1], s[3]); }
  return maxX - minX >= maxY - minY ? 'x' : 'y';
}

/**
 * A 路面表 read and split by axis (roadTable.mjs splitByAxis): { rows, nodata, points, axis (the table's), parts:
 * [{ axis, rows, nodata, points, mixed }] } or { error }. Every reader of the table that walks the street goes part by
 * part, roadAt(…, part.axis, { along: part.mixed }).
 */
export function roadTableParts(core, road, table) {
  if (!existsSync(table)) return { error: `没有路面表 ${table}` };
  const read = readRoadTable(table);
  if (read.errors.length) return { error: read.errors.join('\n') };
  const axis = read.axis ?? streetAxis(core, road);
  if (!axis) return { error: `现实地图里没有 ${road}` };
  return { ...read, axis, parts: splitByAxis(read, axis) };
}

/** Metres along the points p (flat) to the point on them nearest (x, y), and the direction there. */
export function arcAt(p, x, y) {
  let best = null, acc = 0;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const [ax, ay, bx, by] = p.slice(i, i + 4), L = Math.hypot(bx - ax, by - ay), [px, py, d] = closestOnSegment(x, y, ax, ay, bx, by);
    if (!best || d < best.d - 1e-9) best = { d, s: acc + Math.hypot(px - ax, py - ay), dx: (bx - ax) / (L || 1), dy: (by - ay) / (L || 1) };
    acc += L;
  }
  return best ?? { d: Infinity, s: 0, dx: 1, dy: 0 };
}
/** The stretch of way r's sg (a 路面表's, SG_STRIDE) at (x, y) on it: [from, to, 中线, 边线, 路缘], or null. */
export function stretchOf(r, x, y) {
  if (!r.sg) return null;
  const { s } = arcAt(r.p, x, y);
  for (let i = 0; i + SG_STRIDE - 1 < r.sg.length; i += SG_STRIDE) if (s >= r.sg[i] - 1e-6 && s <= r.sg[i + 1] + 1e-6) return r.sg.slice(i, i + SG_STRIDE);
  return null;
}
/** Whether right of way r's a→b at (x, y) is toward N (the street's +1 side). Right of (dx, dy) is (dy, −dx), as roadGraph.ts. */
function plusRight(r, x, y, N) {
  const { dx, dy } = arcAt(r.p, x, y);
  return dy * N[0] - dx * N[1] > 0;
}

/**
 * What the game has along the street `road` (axis 'x' or 'y'): look(t) at real t along the axis → { P, T, N, ways, ... }
 * with the columns' game values, or null where the compact map has no way of that name near.
 */
export function roadAt(m, core, road, axis, { along = false, sunk = false, cell = null, level = null } = {}) {
  const real = realStreet(core, road, { ...(along ? { along: axis } : {}), ...(cell ? { box: cellBox(cell) } : {}) });
  if (!real) return { error: `现实地图里没有 ${road}` };
  // (sunk: the check takes a street's own carriageways down a cutting too, u: 干将路 under 乐桥, which a 路面表 writes as
  // the street (D6-干将西路 -345..-228's two lanes each way between the walls) and the check had not found at all, T47.
  // tableStretches puts only a 下穿 row's on the cutting, by level, R70.)
  // (level, a 路面表 row's 层, R69: 'sunk' the cutting's ways only, 'ground' the others only.)
  // (At 'ground', the cutting's service roads beside it too, unnamed ways that carry its name in gn, R70.)
  const ways = m.roads.filter((r) => (streetKey(r, m.names) === road && (level === 'sunk' ? !!r.u : level === 'ground' ? !r.u : sunk || !r.u)) || (level === 'ground' && r.gn != null && m.names[r.gn] === road));
  if (!ways.length) return { error: `游戏地图里没有 ${road}${level === 'sunk' ? '的下穿' : level === 'ground' ? '的地面路' : ''}` };
  // (A cutting's ground service roads, gn: where they turn into the crossing street their pieces lie on its junction fill,
  // which the game draws as junction — the 人民路 slips at 乐桥 reach to t -175. Read for 中线 only where a look's gn way
  // is on that fill, as markings stop at it, D6-干将东路-路面 11, B156 r8.)
  const gnRings = level === 'ground' && ways.some((r) => r.gn != null) ? junctionFillRings(m.roads, (r) => !!r.u) : null;
  const inRing = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
  const onGnFill = (w) => !!gnRings && w.r.gn != null && gnRings.some((p) => inRing(w.px, w.py, p));
  const segs = [];
  for (const r of ways) for (let i = 0; i + 3 < r.p.length; i += 2) segs.push({ s: r.p.slice(i, i + 4), r, first: i === 0, last: i + 4 >= r.p.length });
  const realMid = (t) => (axis === 'x' ? [t, real.realMid('x', t)] : [real.realMid('y', t), t]);
  // (By streetKey, not by name: a lane named only by its key, 无名20, 无名41, is a street crossing too; by name its lamps and
  // trees counted as this street's, D3-人民路-路面 12, F1-北园路-路面 12, r10 diag C 1a.)
  const keyNot = (r) => { const sk = streetKey(r, m.names); return !!sk && sk !== road; };
  const others = m.roads.filter((r) => keyNot(r) && !r.u && r.k <= 1);
  // (The streets that cross it, for a look in a junction's box, and to tell a lamp of theirs.)
  let cx0 = Infinity, cy0 = Infinity, cx1 = -Infinity, cy1 = -Infinity;
  for (const r of ways) for (let i = 0; i + 1 < r.p.length; i += 2) { cx0 = Math.min(cx0, r.p[i]); cx1 = Math.max(cx1, r.p[i]); cy0 = Math.min(cy0, r.p[i + 1]); cy1 = Math.max(cy1, r.p[i + 1]); }
  const crossing = m.roads.filter((r) => keyNot(r) && !r.u && r.k <= 3 && r.p.some((v, i) => (i % 2 ? v > cy0 - 40 && v < cy1 + 40 : v > cx0 - 40 && v < cx1 + 40)));
  // (Only what is near the street at all.)
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (const { s } of segs) { bx0 = Math.min(bx0, s[0], s[2]); bx1 = Math.max(bx1, s[0], s[2]); by0 = Math.min(by0, s[1], s[3]); by1 = Math.max(by1, s[1], s[3]); }
  // (The flat list cut into tuples of n, only those near kept, T69: before, every tuple was cut out and then filtered.)
  const nearby = (a, n, x = 0) => {
    const out = [];
    for (let k = 0; k + n - 1 < (a ?? []).length; k += n) { const qx = a[k + x], qy = a[k + x + 1]; if (qx > bx0 - 60 && qx < bx1 + 60 && qy > by0 - 60 && qy < by1 + 60) out.push(a.slice(k, k + n)); }
    return out;
  };
  const marks = nearby(m.paintMarks, 6, 1), boxes = nearby(m.yellowBoxes, 5), poles = nearby(m.poles, 4);
  const trees0 = nearby(m.trees, 4).filter((t) => !NOT_TREES.has(t[3]));
  const amen = nearby(m.amenities, 5);
  /** Not a cross street's: a lamp or tree nearer another named street's kerb than this one's is that street's. */
  // (A cross street's piece further off than the test reaches is skipped by its box, farFromSeg, T69.)
  const ownThing = (l) => {
    const own = Math.min(...segs.map((g) => closestOnSegment(l[0], l[1], ...g.s)[2] - g.r.w / 2));
    const x = l[0], y = l[1];
    const res = !crossing.some((q) => { const p = q.p, R = own + 0.5 + q.w / 2 + SKIP_PAD; for (let i = 0; i + 3 < p.length; i += 2) { if (farFromSeg(x, y, p[i], p[i + 1], p[i + 2], p[i + 3], R)) continue; if (closestOnSegment(x, y, p[i], p[i + 1], p[i + 2], p[i + 3])[2] - q.w / 2 < own + 0.5) return true; } return false; });
    return res;
  };
  const lamps = [
    ...nearby(m.lamps, 3).map((l) => [l[0], l[1], '普通']), ...amen.filter((a) => a[3] === 14 || a[3] === 27).map((a) => [a[0], a[1], '普通']),
    ...nearby(m.lanterns, 3).map((l) => [l[0], l[1], '宫灯']), ...amen.filter((a) => a[3] === 26).map((a) => [a[0], a[1], '灯笼']),
  ].filter((l) => ownThing(l));
  // (A carriageway's belt trees, vt, which the game plants along its belt (greenBelts.ts planting, every 6.5 m in the
  // belt's middle) and the data hasn't: a service road's on its left (vl, 西北街, r3); a half's before its non-motor lane,
  // on its right (greenBelts.ts beltMid) — counted only the left ones, 临顿路's and 人民路's 杂树 rows never read their belt
  // trees and build-mini planted a second row on the pavement, r11 diag A, ISSUES R77.)
  for (const r of ways) {
    if (!r.o || !r.v || r.vt == null || r.fo) continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const [ax, ay, bx, by] = r.p.slice(i, i + 4), L = Math.hypot(bx - ax, by - ay);
      if (L < 1) continue;
      // (Left of travel: travel along the points when o is 1; the right's offset negative.)
      const nx = (-(by - ay) / L) * r.o, ny = ((bx - ax) / L) * r.o, off = r.vl ? r.w / 2 - r.v / 2 : -(r.w / 2 - (r.f ?? 0) - r.v / 2);
      for (let s = 3; s < L - 3; s += 6.5) trees0.push([ax + ((bx - ax) * s) / L + nx * off, ay + ((by - ay) * s) / L + ny * off, 1, r.vt === TREE_PLANE ? TREE_PLANE_STREET : r.vt]);
    }
  }
  const trees = trees0.filter((t) => ownThing(t));
  /** At a corner the street shares: within CORNER m of a cross street's kerb. A lamp there may be the cross street's own
   * (宫巷's 现实表 lamp on its corner with 调丰巷, nearer 调丰巷's kerb): it doesn't make this street's 无 wrong, R68. */
  const CORNER = 3;
  const atCorner = (l) => {
    const x = l[0], y = l[1];
    const res = crossing.some((q) => { const p = q.p, R = CORNER + q.w / 2 + SKIP_PAD; for (let i = 0; i + 3 < p.length; i += 2) { if (farFromSeg(x, y, p[i], p[i + 1], p[i + 2], p[i + 3], R)) continue; if (closestOnSegment(x, y, p[i], p[i + 1], p[i + 2], p[i + 3])[2] - q.w / 2 < CORNER) return true; } return false; });
    return res;
  };

  /**
   * Of the street's own ways, the one whose surface is drawn on top at (x, y) on way r, as terrain.ts
   * buildRoadSurfaces and pavingAt: the ribbon (half width, and the apron of a paved street or a narrow lane) highest
   * by its kind (surfaceLevels.ts roadLevel), of two at one level the asphalt one, else r.
   */
  function topRibbon(r, x, y) {
    let top = null, topY = -1, topAsphalt = false;
    for (const q of [r, ...ways.filter((w) => w !== r)]) {
      const paved = q.s === STD.PEDESTRIAN || q.s === STD.STONE || q.s === STD.OLD_LANE;
      const hw = q.w / 2 + (paved || (q.s === STD.LANE && (q.w < 5.5 || q.nw)) ? APRON : q.m ? (q.m === 3 ? 0.55 : 0.2) : 0);
      let d = Infinity;
      for (let i = 0; i + 3 < q.p.length; i += 2) d = Math.min(d, closestOnSegment(x, y, ...q.p.slice(i, i + 4))[2]);
      if (d > hw) continue;
      const level = paved ? RIBBON_Y[3] : q.s == null ? RIBBON_Y[Math.min(q.k, 4)] : RIBBON_Y[Math.min(q.s, 3)];
      const asphalt = !paved && (!q.hb || (!!q.hs && d < q.w / 2 - 0.8));
      if (level > topY + 1e-9 || (Math.abs(level - topY) < 1e-9 && asphalt && !topAsphalt)) { top = asphalt && q.hb ? { ...q, hb: 0 } : q; topY = level; topAsphalt = asphalt; }
    }
    return top;
  }

  /** Where the street is at real t: the compact-map point P, along T, N toward the +1 side (north, east). */
  function frame(t) {
    const P = warp(...realMid(t));
    const off = axis === 'x' ? [0, 10] : [10, 0], [mx, my] = realMid(t);
    const Q = warp(mx + off[0], my + off[1]);
    let nx = Q[0] - P[0], ny = Q[1] - P[1];
    const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
    // T: the street's way there, turned to run with t (N's left... kept so that N is +1's side).
    return { P, N: [nx, ny], T: [ny, -nx] };
  }
  /** The ways at P: the nearest, and the other half of a dual carriageway (within 14 m more, parallel). */
  function waysAt(P) {
    let best = null;
    // (At 'ground', not a way P lies more than 2 m beyond the end of: 乐桥's ground rows by the cutting had found a slip
    // road's end metres off along the street, not the street's own way abeam, and read its lanes, D6 R70.)
    const beyond = (g) => {
      if (level !== 'ground' || !(g.first || g.last)) return false;
      const [ax, ay, bx, by] = g.s, L = Math.hypot(bx - ax, by - ay) || 1, t = ((P[0] - ax) * (bx - ax) + (P[1] - ay) * (by - ay)) / L;
      return (g.first && t < -2) || (g.last && t > L + 2);
    };
    for (const g of segs) {
      if (beyond(g)) continue;
      const [px, py, d] = closestOnSegment(P[0], P[1], ...g.s);
      if (!best || d < best.d) best = { d, g, px, py };
    }
    // (Up to 30 m where P lies between two halves, one either side: 干将东路's are 39 m apart round 五卅路, and the looks
    // on 干将河's middle line found neither, T47.)
    if (!best || best.d > 30) return null;
    const dir = (s) => { const L = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1; return [(s[2] - s[0]) / L, (s[3] - s[1]) / L]; };
    const d0 = dir(best.g.s), k = best.g.r.k, found = new Map();
    for (const g of segs) {
      if (g.r.k !== k || beyond(g)) continue;
      const [px, py, d] = closestOnSegment(P[0], P[1], ...g.s);
      if (d > best.d + 14) continue;
      const d1 = dir(g.s);
      if (Math.abs(d0[0] * d1[0] + d0[1] * d1[1]) < 0.85) continue;
      const prev = found.get(g.r);
      if (!prev || d < prev.d) found.set(g.r, { r: g.r, d, px, py });
    }
    // (Its direction too: "abeam" is square to the nearest way, not to the warp's north–south, which the 乐桥 patch
    // shears 50° by 锦帆路: the other half of 干将东路, 10 m along by the warp's square, was dropped and the look read a
    // one-way street, 车道数 0, D6.)
    const out = [...found.values()];
    if (best.d > 20 && !out.some((w) => (w.px - P[0]) * (best.px - P[0]) + (w.py - P[1]) * (best.py - P[1]) < 0)) return null;
    return Object.assign(out, { dir: d0 });
  }

  // (look(t) depends on t alone while this roadAt lasts: kept by t, T69. sideThings looks again over the same stretch for
  // every candidate a pass tries. The 11-24 run that looked afresh at every hit and compared found them all the same.)
  const lookMemo = new Map();
  function look(t) {
    const k = Object.is(t, -0) ? '-0' : t;
    let L = lookMemo.get(k);
    if (L === undefined) { L = lookAt(t); lookMemo.set(k, L); }
    return L;
  }
  function lookAt(t) {
    const f = frame(t), { P } = f;
    const W = waysAt(P);
    if (!W) return null;
    // (N, T square to the nearest way there, not the warp's square of real north or east: where the compact map shears,
    // that ran 50–76° off the street, and the lamps and poles put out along N went down the street into its own
    // carriageway — 社坛巷 6, 苏公弄 9, 永定寺弄 14, R65 复发. N's sign by the table's sides, AXIS_SIDES: +1 is north
    // (y > 0) on an x table, east (x > 0) on a y one; a way running near square to that, the side the warp's square is on.)
    let N = f.N;
    {
      const [dx, dy] = W.dir, n = [-dy, dx], c = axis === 'x' ? n[1] : n[0];
      if (Math.abs(c) >= 0.25) N = c > 0 ? n : [-n[0], -n[1]];
      else N = n[0] * f.N[0] + n[1] * f.N[1] > 0 || (n[0] * f.N[0] + n[1] * f.N[1] === 0 && c > 0) ? n : [-n[0], -n[1]];
    }
    const T = [N[1], -N[0]];
    const lat = (x, y) => (x - P[0]) * N[0] + (y - P[1]) * N[1];
    for (const w of W) w.off = lat(w.px, w.py);
    W.sort((a, b) => a.d - b.d);
    // (One way each side: the nearest, abeam. A way's next piece along, ahead within 14 m, is another row's.)
    const D = W.dir ?? T;
    // (Abeam within 4 m, at 'ground' a fifth of the way off more: D is the nearest way's own heading, and a way 25 m across that
    // runs 10° from it has its abeam foot 4.2 m along — 乐桥's north ground service road was dropped where the south one
    // bent, and its ground rows read 中线 无, D6-干将东路-路面 13/15, B156 r8.)
    for (let i = W.length - 1; i > 0; i--) {
      const along = Math.abs((W[i].px - P[0]) * D[0] + (W[i].py - P[1]) * D[1]);
      if (along > 4 + (level === 'ground' ? 0.2 * Math.abs(W[i].off) : 0) || Math.abs(W[i].off - W[0].off) < 1.5 || W.slice(0, i).some((v) => Math.sign(v.off) === Math.sign(W[i].off))) W.splice(i, 1);
    }
    // (Of a two-way main road and its one-way service road beyond a belt, vl, the main road is the street's: 西北街, r3.)
    if (W[0].r.vl && W.length >= 2 && !W[1].r.vl) W.unshift(W.splice(1, 1)[0]);
    const r = W[0].r;
    // (A dual carriageway's half, m set, even where its other half isn't abeam: a junction's mouth.)
    // (Or a cutting's service road beside it, gn, one way along it: 乐桥's ground rows, D6 R70.)
    const divided = W.every((w) => w.r.o) && (W.length >= 2 || !!r.m || r.gn != null);
    const two = !r.o && !divided;
    // (A stretch from a 路面表, RoadData.sg: its codes in place of the way's own rule.)
    const S = stretchOf(r, W[0].px, W[0].py);
    const kerb = S && S[4] >= 0 ? S[4] : null;
    const bays = (q) => (q === r && kerb != null ? (kerb & (KERB.BAYS_RIGHT | KERB.BAYS_LEFT)) !== 0 : !!q.pk && (!q.o || q.m === 2));
    const lane = r.s >= STD.LANE;
    const bike = kerb != null && !(kerb & KERB.OWN_SPLIT) ? (kerb & KERB.BIKE) !== 0 : two && !bays(r) && r.s === STD.STREET && r.w >= BIKE_LANES_FROM && (r.ln ?? 0) <= 1;
    // 车道数
    let lanes;
    if (lane || (r.o && !divided)) lanes = 0;
    else if (divided) lanes = r.ln || Math.max(1, Math.floor((r.w - (r.f ?? 0) - (r.v ?? 0) - (bays(r) ? PARKING_BAY : 0)) / 3.2));
    // (A painted non-motor lane: its ln where set, 五卅路 14's two each way, r9; else one.)
    else lanes = bike ? r.ln || 1 : bays(r) ? 1 : r.ln || Math.max(1, Math.floor(r.w / 2 / 3.2));
    // 中线
    let centre;
    if (r.nt) centre = '无';
    else if (lane) centre = marks.some((k) => k[0] === 3 && Math.hypot(k[1] - P[0], k[2] - P[1]) < k[4] / 2 + 1 && Math.abs(lat(k[1], k[2])) < 3) ? '单黄虚' : '无';
    else if (divided) {
      const ms = W.map((w) => w.r.m).filter(Boolean);
      if (ms.includes(1)) centre = '护栏';
      else if (ms.includes(3)) centre = '花箱护栏';
      else if (ms.includes(2)) centre = r.w < 6 ? '单黄虚' : '双黄实';
      else {
        const [a, b] = W, gap = b ? Math.abs(a.off - b.off) - (a.r.w + b.r.w) / 2 : 0;
        centre = gap > 0.5 ? '绿化带' : '无';
      }
    } else if (two) centre = r.w < 6 ? '无' : r.w >= 12 ? '双黄实' : '单黄实';
    else centre = '无';
    // (A dual carriageway's halves take a stretch's middle line only where they are drawn together across one, m 2:
    // a railing, flower boxes or a belt stay, markings.ts.)
    if (S && S[2] >= 0 && (!divided || W.every((w) => w.r.m === 2))) centre = CENTRE_NAME[S[2]];
    // (A two-way lane with a centre line painted down it: the cars keep right of it, one lane each way, as
    // turnLanes.ts carLanes drives a two-way edge.)
    // (A white dashed line, 白虚, splits nothing by direction by itself: its stretch says, KERB.WHITE_SPLIT, R66.)
    if (lane && !r.o) lanes = r.ln ?? (centre === '白虚' ? (kerb != null && kerb & KERB.WHITE_SPLIT ? 1 : 0) : centre !== '无' ? 1 : 0);
    // (A lane drawn as two one-way halves, m set: one each way, or its ln.)
    else if (lane && r.m) lanes = r.ln || 1;
    // 边线
    const ye = W.some((w) => w.r.ye);
    let edge = ye ? '黄实' : lane || r.nt || r.w < 6 ? '无' : '白实';
    if (S) edge = EDGE_NAME[S[3]];
    // 机非分隔
    let split = '无';
    // (Only a one-way way draws its non-motor lane's belt, fence or paint (roadGraph.addEdge zeroes them on a two-way
    // edge): a two-way way's f is not read, R68.)
    // (Nor one whose belt and lane are open, only as drawn: fo, R70.)
    const fw = W.find((w) => w.r.f && w.r.o && !w.r.fo);
    if (fw) split = fw.r.v ? '绿化带' : fw.r.fp ? '划线' : '护栏';
    else if (bike) split = '划线';
    // (A dual carriageway's railing along its kerb, kp, in place of a non-motor lane: 干将路's flower-box and grey steel
    // railings, which the 路面表 writes 护栏, its bike lane outside it on the pavement's level, T47. A one-way street's
    // too, not a half: 三山街's grey railings both sides, kp 2, laneFences.ts, R70.)
    else if ((divided || W.every((w) => w.r.o)) && W.some((w) => w.r.kp)) split = '护栏';
    // 停车格
    const [plus, minus] = AXIS_SIDES[axis];
    let parking = '无';
    if (kerb != null && (kerb & (KERB.BAYS_RIGHT | KERB.BAYS_LEFT))) {
      const both = (kerb & KERB.BAYS_RIGHT) && (kerb & KERB.BAYS_LEFT), right = (kerb & KERB.BAYS_RIGHT) !== 0;
      parking = both ? '两侧' : right === plusRight(r, W[0].px, W[0].py, N) ? plus : minus;
    } else if (two && bays(r)) parking = '两侧';
    // (A two-way main road with a one-way service road beside it, the belt along the service road's left (vl): 机非分隔
    // 绿化带 where the belt is drawn (not fo), 停车格 the service road's bays, right of its travel; 西北街, r3.)
    const sv = !r.o ? W.find((w) => w.r.vl && w.r.o && w.r.v) : null;
    if (sv) {
      if (!sv.r.fo) split = '绿化带';
      const Sv = stretchOf(sv.r, sv.px, sv.py);
      const bays = Sv && Sv[4] >= 0 ? (Sv[4] & (sv.r.o > 0 ? KERB.BAYS_RIGHT : KERB.BAYS_LEFT)) !== 0 : sv.r.pk === 2;
      if (bays) parking = sv.off >= W[0].off ? plus : minus;
    }
    if (divided) {
      // (Each half by its own stretch, its bays along its kerb, right of travel: e.oneway's side, markings.ts.)
      const halfBays = (w) => { const Sw = stretchOf(w.r, w.px, w.py); return Sw && Sw[4] >= 0 ? (Sw[4] & (w.r.o > 0 ? KERB.BAYS_RIGHT : KERB.BAYS_LEFT)) !== 0 : bays(w.r) && w.r !== r ? true : !!w.r.pk; };
      const sides = new Set(W.filter(halfBays).map((w) => (w.off >= 0 ? plus : minus)));
      parking = sides.size === 2 ? '两侧' : sides.size ? [...sides][0] : '无';
    }
    // In a junction's box (the look on a crossing street's carriageway): no lanes, lines or bays are painted there
    // (markings.ts stops them at the junction's turning curves), whatever the way's own.
    // (A street painted from its 路面表 keeps its middle line across the mouth of a lane or a paved street, markings.ts
    // through(): there only the edge lines, bays and non-motor lanes stop.)
    // (A piece further off than its half width is skipped by its box, farFromSeg, T69.)
    const box = crossing.filter((q) => { const p = q.p, R = q.w / 2 + SKIP_PAD; for (let i = 0; i + 3 < p.length; i += 2) { const ax = p[i], ay = p[i + 1], bx = p[i + 2], by = p[i + 3]; if (farFromSeg(P[0], P[1], ax, ay, bx, by, R)) continue; const d = closestOnSegment(P[0], P[1], ax, ay, bx, by)[2]; if (d > q.w / 2) continue; const Ls = Math.hypot(bx - ax, by - ay) || 1; if (Math.abs(((bx - ax) * T[0] + (by - ay) * T[1]) / Ls) < 0.8) return true; } return false; });
    let boxed = null, boxSurface = null;
    if (box.length) {
      // (What is drawn on top there: a lane's mouth on a paved street that goes on across, the paving (road-standard.md
      // 相接); else the street's own other piece where it reaches over this one's end — of two at one level the asphalt,
      // terrain.ts pavingAt. 大王家巷's 十字口 at 敬文里 and 殿基巷, 补过的沥青 in the table: the cut from brick to asphalt
      // can only fall on the junction's vertex, and the asphalt piece's end covers the brick one's last metres, D3.)
      const paved = box.find((q) => (q.s === STD.PEDESTRIAN || q.s === STD.STONE) && r.s === STD.LANE);
      if (paved) boxSurface = paved;
      else { const own = topRibbon(r, W[0].px, W[0].py); if (own !== r) boxSurface = own; }
      const through = !!S && box.every((q) => (q.s ?? STD.LANE) >= STD.LANE);
      // (Its lanes go on through: a row in a junction gives the lanes of the approach, 记路面表.md.)
      if (!through) centre = '无';
      edge = '无'; split = '无'; parking = '无';
      boxed = through ? ['边线', '机非分隔', '停车格'] : ['中线', '边线', '机非分隔', '停车格'];
      // (The junction's surface is the streets' there, not this row's: like the lines, left out unless the whole row is
      // in the box. 观成巷's last 11 m at 宫巷, a third of it under 宫巷's slabs on the compact map, E5.)
      if (boxSurface) boxed.push('路面', '铺法');
    }
    if (W.some(onGnFill) && !boxed?.includes('中线')) (boxed ??= []).push('中线');
    // 路面, 铺法
    const sr = boxSurface ?? r;
    const surface = sr.s <= STD.LANE ? (sr.hb === 5 ? '水泥' : sr.hb ? '砖' : '沥青') : sr.s === STD.OLD_LANE ? '弹石' : '石板';
    const paving = sr.s <= STD.LANE && sr.hb && sr.hb !== 5 ? PAVING[sr.hb - 1] : '';
    // How far out each side the pavement's back is (trees and lamps are looked for out to just past it).
    // (Measured from the street's middle in the game — the way's centre, between a dual carriageway's halves — not P,
    // which the warp can put metres off it: a pole at a lane's east kerb read as west, 前新街 R65.)
    const mid = W.length >= 2 ? (W[0].off + W[1].off) / 2 : W[0].off;
    const reach = { [plus]: 0, [minus]: 0 };
    for (const w of W) for (const sg of [1, -1]) {
      const side = sg > 0 ? plus : minus, edgeAt = sg * (w.off - mid) + w.r.w / 2;
      reach[side] = Math.max(reach[side], edgeAt + frontOf(w.r) + 1.5);
    }
    // (Between a dual carriageway's halves, kerb to kerb: its middle, 干将河 and its banks, which a 路面表's 行道树 leaves
    // out (记现实表.md: 分幅路 南/北 the outer sides): the banks' camphors and willows had read as a 无 row's street
    // trees once both halves were found, T47.)
    let median = null;
    if (W.length >= 2) {
      const [a, b] = [W[0], W[1]].sort((p, q) => p.off - q.off), g0 = a.off + a.r.w / 2, g1 = b.off - b.r.w / 2;
      if (g1 - g0 > 0.5) median = [g0, g1];
    }
    return { t, P, N, T, W, r, lanes, centre, edge, split, parking, surface, paving, reach, lat, boxed, mid, median };
  }

  /** Things (x, y, …) within the stretch lo..hi (real t) on each side, within reach of the pavement's back: { side: [things] }. */
  function sideThings(list, lo, hi, slack = 0, past = 1.2) {
    const [plus, minus] = AXIS_SIDES[axis], out = { [plus]: [], [minus]: [] };
    const looks = [];
    for (let t = lo; t <= hi + 1e-6; t += 1.5) { const L = look(t); if (L) looks.push(L); }
    if (!looks.length) return out;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const L of looks) { minX = Math.min(minX, L.P[0]); maxX = Math.max(maxX, L.P[0]); minY = Math.min(minY, L.P[1]); maxY = Math.max(maxY, L.P[1]); }
    for (const q of list) {
      if (q[0] < minX - 25 || q[0] > maxX + 25 || q[1] < minY - 25 || q[1] > maxY + 25) continue;
      let best = null;
      for (const L of looks) { const d = Math.hypot(q[0] - L.P[0], q[1] - L.P[1]); if (!best || d < best.d) best = { d, L }; }
      const L = best.L, along = (q[0] - L.P[0]) * L.T[0] + (q[1] - L.P[1]) * L.T[1], w = L.lat(q[0], q[1]) - L.mid;
      if (Math.abs(along) > past && (L === looks[0] || L === looks[looks.length - 1])) continue;
      const side = w >= 0 ? plus : minus;
      if (Math.abs(w) < 1 || Math.abs(w) > L.reach[side] + slack) continue;
      // (Street trees: not in a dual carriageway's middle.)
      if (list === trees && L.median && w + L.mid > L.median[0] && w + L.mid < L.median[1]) continue;
      out[side].push(q);
    }
    return out;
  }

  /** The real stretch a 电线杆 row's poles are counted in: 6 m past its ends; a row at one point (x从 = x到) where the
   * compact map squeezes those 6 m under 3 m either side (its end looks, plus sideThings' 1.2 m past), out until it
   * has 3 m — 12 real metres pressed into 2–3.5 m had left a window of 1–2 m on a lane's mouth, 马医科 14, 永定寺弄 14,
   * R65 复发. build-mini puts the missing poles in the same window. */
  function poleWindow(a, b) {
    if (b - a > 0.5) return [a - 6, b + 6];
    const L0 = look(a);
    if (!L0) return [a - 6, b + 6];
    const out = (sg) => {
      for (let d = 6; d <= 30 + 1e-6; d += 1.5) { const L = look(a + sg * d); if (L && Math.hypot(L.P[0] - L0.P[0], L.P[1] - L0.P[1]) >= 3 - 1.2) return a + sg * d; }
      return a + sg * 30;
    };
    return [out(-1), out(1)];
  }

  /** A signalled junction (signals.ts: two roads of class 1 or above crossing, not UNLIT) within `reach` m of P. */
  function signalNear(L, reach) {
    if (L.r.k > 1) return null;
    const pairs = unlitPairs();
    for (const q of others) {
      if (pairs.has(`${road}|${m.names[q.n]}`)) continue;
      for (let i = 0; i + 3 < q.p.length; i += 2) {
        const s = q.p.slice(i, i + 4), [, , d] = closestOnSegment(L.P[0], L.P[1], ...s);
        if (d > reach) continue;
        const Ls = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1, cos = Math.abs(((s[2] - s[0]) * L.T[0] + (s[3] - s[1]) * L.T[1]) / Ls);
        if (cos < 0.8) return m.names[q.n];
      }
    }
    return null;
  }

  return { look, sideThings, poleWindow, signalNear, trees, lamps, marks, boxes, poles, axis, atCorner, ownThing };
}

const treeName = (k) => TREE_NAMES[k] ?? '杂树';
/** The commonest of a list of names, or '无'. */
const commonest = (names) => {
  const n = new Map();
  for (const x of names) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '无';
};
const SAMPLED = ['车道数', '中线', '边线', '机非分隔', '停车格', '路面', '铺法'];
const sampleOf = (L) => ({ 车道数: String(L.lanes), 中线: L.centre, 边线: L.edge, 机非分隔: L.split, 停车格: L.parking, 路面: L.surface, 铺法: L.paving });

/** Every row of the 路面表 (default docs/sweep/<cell>-<road>-路面.tsv) against the compact map `m`. */
/** What the check reads a 路面表 row against: (row) -> roadAt for its 层 (R69), an unlayered row's all the street's ways,
 *  a cutting's too. build-mini's passes that put things by row (行道树, 路灯, 电线杆) take theirs from here, so they look
 *  where the check looks (干将东路 -46～-30, r3). */
export function rowRoadAt(m, core, road, part, cell) {
  const byLevel = new Map();
  return (r) => {
    const lv = LAYERS[r.层] ?? 'all';
    if (!byLevel.has(lv)) byLevel.set(lv, lv === 'all' ? roadAt(m, core, road, part.axis, { along: part.mixed, sunk: true, cell }) : roadAt(m, core, road, part.axis, { along: part.mixed, cell, level: lv }));
    return byLevel.get(lv);
  };
}

export function checkRoadTable(m, core, cell, road, { table = roadTableFile(cell, road) } = {}) {
  // (Not on mixed data, T45: frontageCheck.mjs checkTable the same.)
  const mixed = dataMismatch(m);
  if (mixed) return { error: mixed, mixed: true };
  const T = roadTableParts(core, road, table);
  if (T.error) return { error: T.error };
  const { axis } = T;
  if (!T.rows.length && !T.points.length) return { table, cell, road, axis, rows: 0, ok: 0, bad: 0, nodata: T.nodata.length, elsewhere: T.elsewhere.length, results: [] };
  const lo = (r) => Math.min(+r.x从, +r.x到), hi = (r) => Math.max(+r.x从, +r.x到);
  const results = [];
  // (Each axis's rows along their own leg, T46.)
  for (const part of T.parts) {
  const { rows, nodata, elsewhere, points } = part;
  if (!rows.length && !points.length) continue;
  const levelOf = rowRoadAt(m, core, road, part, cell), G0 = levelOf({});
  if (G0.error) return { error: G0.error };
  const [plus, minus] = AXIS_SIDES[part.axis];

  for (const r of rows) {
    const res = { line: r.line, 类: r.类, x从: +r.x从, x到: +r.x到, ...(r.层 ? { 层: r.层 } : {}), ok: true, problems: [], notes: [], unchecked: [], game: {} };
    const G = levelOf(r);
    if (G.error) { res.problems.push({ 项: '有无', 表: `${r.层} ${lo(r)}..${hi(r)}`, 游戏: G.error }); res.ok = false; results.push(res); continue; }
    const a = lo(r), b = hi(r), looks = [];
    const from = b - a > 2 * INSET ? a + INSET : (a + b) / 2, to = b - a > 2 * INSET ? b - INSET : (a + b) / 2;
    const n = Math.max(1, Math.round((to - from) / STEP));
    for (let i = 0; i <= n; i++) { const L = G.look(n ? from + ((to - from) * i) / n : from); if (L) looks.push(L); }
    if (!looks.length) { res.problems.push({ 项: '有无', 表: `${a}..${b}`, 游戏: '这段游戏里找不到这条路' }); res.ok = false; results.push(res); continue; }
    const all = looks.map(sampleOf);
    for (const k of SAMPLED) {
      const want = r[k];
      // (A look in a junction's box doesn't count for what stops there, unless the whole row is in one.)
      const open = all.filter((_, i) => !looks[i].boxed?.includes(k)), samples = open.length ? open : all;
      // (Edge lines are painted up to the junction's fill and stop there (markings.ts): a row the compact map has put
      // wholly inside a junction has nothing of them to show, so its 边线 is not judged — a short row at a lane's mouth,
      // 中街路 C4 16, 宜多宾巷 D5 7, R68.)
      if (!open.length && k === '边线' && looks.every((L) => L.boxed?.includes(k))) { res.unchecked.push(`${k}（整行在路口里，线画到路口为止）`); res.game[k] = '路口里'; continue; }
      const tally = new Map();
      for (const s of samples) tally.set(s[k], (tally.get(s[k]) ?? 0) + 1);
      const game = [...tally].sort((p, q) => q[1] - p[1]).map(([v, c]) => (tally.size > 1 ? `${v || '空'} ${c}/${samples.length}` : v || '空')).join('、');
      res.game[k] = game;
      if ((samples.length - (tally.get(want) ?? 0)) / samples.length > SLACK) res.problems.push({ 项: k, 表: want || '空', 游戏: game });
    }
    // 行道树, by side
    const tv = parseTrees(r.行道树);
    if (!tv) res.notes.push(`行道树「${r.行道树}」读不懂，没查`);
    else {
      // (Street trees stand on the pavement or at its back: one further in is a yard's or a green's, 记路面表.md.)
      const inside = G.sideThings(G.trees, Math.min(a + INSET, (a + b) / 2), Math.max(b - INSET, (a + b) / 2), TREE_SLACK, 0.3), near = G.sideThings(G.trees, a - 6, b + 6, TREE_SLACK), game = [];
      // (The trees within the row are near it too: each side's things go by the look nearest them, and the two samplings'
      // looks fall a metre apart, which where the street's ways change across (干将东路 -46～-30 by the 乐桥 cutting's
      // mouth) can put a tree the row's own sampling has on the north side out of the wider one's: the game column said
      // 北杂树 and the verdict 北侧是香樟, B151.)
      for (const side of [plus, minus]) for (const q of inside[side]) if (!near[side].includes(q)) near[side].push(q);
      for (const side of [plus, minus]) {
        const want = tv.both ?? tv[side];
        if (want == null) { res.notes.push(`行道树没写${side}侧`); continue; }
        const g = commonest(inside[side].map((q) => treeName(q[3])));
        game.push(`${side}${g}`);
        // (行道树 are a row: one tree by itself — a bank's camphor by a bridge — isn't one, 记路面表.md.)
        const ok = want === '无' ? inside[side].length < 2 : near[side].some((q) => treeName(q[3]) === want);
        if (!ok) res.problems.push({ 项: '行道树', 表: `${side}侧${want}`, 游戏: `${side}侧${want === '无' ? `有 ${inside[side].length} 棵（${g}）` : near[side].length ? `是${commonest(near[side].map((q) => treeName(q[3])))}` : '没有'}` });
      }
      res.game.行道树 = game.join('');
    }
    // 路灯
    {
      // (无: from 2 m in at each end, as the sampled columns: a row's ends are good to a few metres.)
      const inside = G.sideThings(G.lamps, Math.min(a + INSET, (a + b) / 2), Math.max(b - INSET, (a + b) / 2), 0, 0.3), near = G.sideThings(G.lamps, a - 15, b + 15);
      const all = [...inside[plus], ...inside[minus]], allNear = [...near[plus], ...near[minus]];
      res.game.路灯 = commonest(all.map((q) => q[2]));
      const want = r.路灯;
      const ok = want === '无' ? !all.some((q) => !G.atCorner(q)) : allNear.some((q) => q[2] === want);
      if (!ok) res.problems.push({ 项: '路灯', 表: want, 游戏: want === '无' ? `有 ${all.length} 盏（${res.game.路灯}）` : allNear.length ? `是${commonest(allNear.map((q) => q[2]))}` : '前后 15 m 没有路灯' });
    }
    // (A column the compact map can't draw at this row — the stretch squeezed into a junction — is listed by row in
    // scripts/known-spots.json, cat road-row, with the row's values as written: the row changed, it no longer holds;
    // the game drawing it right, it says the entry can go. R65)
    exempt(r, res);
    res.ok = !res.problems.length;
    results.push(res);
  }

  /** scripts/known-spots.json's road-row entries for this row (from, to and the row's values as written): the listed
   * items' problems become notes; a changed row or an item the game now draws right is noted, not exempted. R65, T54 */
  function exempt(r, res, point = false) {
    const sig = ROW_COLUMNS.map((k) => r[k] ?? '').join('|');
    for (const k of knownRows().filter((q) => q.cell === cell && q.road === road && q.from === +r.x从 && q.to === +r.x到 && (point ? q.类 === r.类 : q.类 == null))) {
      if (k.row !== sig) { res.notes.push(`known-spots 里这行的豁免（${k.issue}）写的是「${k.row}」，表现在是「${sig}」，不算了`); continue; }
      const kept = res.problems.filter((q) => !k.items.includes(q.项));
      for (const item of k.items) if (!res.problems.some((q) => q.项 === item)) res.notes.push(`known-spots 豁免的${item}游戏里已经对了，删掉那条（${k.issue}）`);
      if (kept.length < res.problems.length) res.notes.push(`${k.items.join('、')}画不下，按 known-spots 豁免（${k.issue}：${k.why}）`);
      res.problems = kept;
    }
  }
  for (const r of points) {
    const res = { line: r.line, 类: r.类, x从: +r.x从, x到: +r.x到, ...(r.层 ? { 层: r.层 } : {}), ok: true, problems: [], notes: [], unchecked: [], game: {} };
    const G = levelOf(r);
    if (G.error) { res.problems.push({ 项: '有无', 表: `${r.层}${r.类}`, 游戏: G.error }); res.ok = false; results.push(res); continue; }
    const t = (lo(r) + hi(r)) / 2, L = G.look(t);
    if (!L) { res.problems.push({ 项: '有无', 表: r.类, 游戏: '这里游戏里找不到这条路' }); res.ok = false; results.push(res); continue; }
    // (Or within R along the street of the row's place and out to its side's pavement: on a dual carriageway the
    // halves are half the median off the middle line, 干将路's zebras, arrows and zigzags 16–23 m from 干将河's middle, T47.)
    const D = L.W.dir ?? L.T, sideAt = (x, y) => (L.lat(x, y) - L.mid >= 0 ? plus : minus);
    const abreast = (x, y, R) => L.W.length >= 2 && Math.abs((x - L.P[0]) * D[0] + (y - L.P[1]) * D[1]) <= R && Math.abs(L.lat(x, y) - L.mid) <= L.reach[sideAt(x, y)];
    const near = (list, R) => list.find((q) => Math.hypot(q[1] - L.P[0], q[2] - L.P[1]) <= R || abreast(q[1], q[2], R));
    const sideOk = (x, y) => !r.侧 || (L.lat(x, y) - L.mid >= 0 ? plus : minus) === r.侧;
    let found = null;
    if (r.类 === '斑马线') {
      const z = near(G.marks.filter((k) => k[0] === 0), 15);
      const sig = !z && L.r.s <= STD.STREET && G.signalNear(L, 20);
      found = z ? `斑马线在 (${z[1]},${z[2]})` : sig ? `和${sig}的信号灯路口` : null;
    } else if (r.类 === '导向箭头') {
      const painted = L.r.s <= STD.STREET && L.r.k <= 2 && L.r.w >= 6, sig = painted && G.signalNear(L, 60);
      // (Or an arrow painted by itself, paintMarks 7: a lane's or an unsignalled junction's, from the table.)
      const z = !sig && near(G.marks.filter((k) => k[0] === 7), 15);
      found = sig ? `进${sig}信号灯路口的车道` : z ? `导向箭头在 (${z[1]},${z[2]})` : null;
    } else if (r.类 === '黄网格') {
      const k = G.boxes.find((q) => Math.hypot(q[0] - L.P[0], q[1] - L.P[1]) <= 15 + q[3] / 2);
      found = k ? `黄网格在 (${k[0]},${k[1]})` : null;
    } else if (r.类 === '公交港湾线') {
      const z = near(G.marks.filter((k) => k[0] === 2 && sideOk(k[1], k[2])), 20);
      found = z ? `公交站前黄折线在 (${z[1]},${z[2]})` : null;
    } else if (r.类 === '减速带') {
      const z = G.marks.find((k) => k[0] === 8 && Math.hypot(k[1] - L.P[0], k[2] - L.P[1]) <= 6);
      found = z ? `减速带在 (${z[1]},${z[2]})` : null;
    } else if (r.类 === '电线杆') {
      const a = lo(r), b = hi(r), side = G.sideThings(G.poles, ...G.poleWindow(a, b));
      // (Each pole's side by the look nearest it, as sideThings sorts them, not by the row's middle look: along a bending
      // lane 240 m long the middle's square put the east bank's poles at either end on the west, 落瓜桥下塘 550..790, E4.)
      const got = r.侧 ? side[r.侧] ?? [] : [...side[plus], ...side[minus]];
      // (Poles stand out over the pavement's back too: the lanes' poles are at the walls.)
      const want = POINT_RUNS.includes(r.类) && b - a > 0.5 ? Math.max(1, Math.round((b - a) / 50)) : 1;
      if (got.length >= want) found = `${got.length} 根`;
      else res.game.电线杆 = `${got.length} 根，要 ${want} 根`;
    }
    if (found) res.lookup = found;
    else res.problems.push({ 项: '有无', 表: `${r.类}${r.侧 ? `（${r.侧}侧）` : ''}`, 游戏: res.game.电线杆 ?? '这里没有' });
    // (A point row too: 新春巷 -71's pole, no legal spot in its window, stands at the nearest one outside it, T54.)
    exempt(r, res, true);
    res.ok = !res.problems.length;
    results.push(res);
  }

  // A hole in the run of 段 rows: the row after it is 不对.
  // (Over the rows of both 层 together, R69: the furthest any row before has reached.)
  const sorted = [...rows, ...nodata, ...elsewhere].sort((p, q) => lo(p) - lo(q));
  let reach = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    const gap = lo(sorted[i]) - hi(reach);
    if (gap > 0.5) {
      const res = results.find((x) => x.line === sorted[i].line) ?? results.find((x) => x.line === reach.line);
      if (res) {
        res.problems.push({ 项: '空档', 表: `${hi(reach)}..${lo(sorted[i])} 没有行`, 游戏: `${gap.toFixed(1)} m 没核` });
        res.ok = false;
      }
    }
    if (hi(sorted[i]) > hi(reach)) reach = sorted[i];
  }
  if (part.mixed) for (const x of results) if (x.axis == null) x.axis = part.axis;
  }
  results.sort((p, q) => p.line - q.line);
  const bad = results.filter((x) => !x.ok).length;
  return { table, cell, road, axis, rows: results.length, ok: results.length - bad, bad, nodata: T.nodata.length, elsewhere: T.elsewhere.length, results };
}

/**
 * A 路面表 written from the game (lo..hi along the street's axis): 段 rows where the sampled columns stay the same, their
 * trees and lamps as the game has them. The self-test checks it passes, then that one wrong cell in a copy fails.
 */
export function gameTable(m, core, road, axis, lo, hi) {
  const G = roadAt(m, core, road, axis);
  if (G.error) return { error: G.error };
  const [plus, minus] = AXIS_SIDES[axis];
  const runs = [];
  // (A look in a junction's box takes the columns the check leaves out there from the look before: a junction doesn't
  // start a row of its own, as a 路面表 doesn't, R65.)
  let prev = null;
  for (let t = lo; t < hi; t += 1) {
    const L = G.look(t + 0.5);
    const sample = L ? sampleOf(L) : null;
    if (sample && L.boxed && prev) for (const k of L.boxed) if (k in sample) sample[k] = prev[k];
    if (sample) prev = sample;
    const key = sample ? JSON.stringify(sample) : null;
    const last = runs[runs.length - 1];
    if (last && last.key === key) last.b = t + 1;
    else runs.push({ key, a: t, b: t + 1 });
  }
  const lines = [`# 走向: ${axis === 'x' ? '东西' : '南北'}`, ['类', 'x从', 'x到', '侧', '车道数', '中线', '边线', '机非分隔', '停车格', '路面', '铺法', '行道树', '路灯', '依据', '说明'].join('\t')];
  for (const run of runs) {
    if (!run.key) continue;
    const s = JSON.parse(run.key);
    const trees = G.sideThings(G.trees, run.a, run.b), lamps = G.sideThings(G.lamps, run.a, run.b);
    const tp = commonest(trees[plus].map((q) => treeName(q[3]))), tm = commonest(trees[minus].map((q) => treeName(q[3])));
    const lamp = commonest([...lamps[plus], ...lamps[minus]].map((q) => q[2]));
    lines.push([SEGMENT, run.a, run.b, '', s.车道数, s.中线, s.边线, s.机非分隔, s.停车格, s.路面, s.铺法, tp === tm ? tp : `${plus}${tp}${minus}${tm}`, lamp, '游戏 2026-11', ''].join('\t'));
  }
  return { text: lines.join('\n') + '\n' };
}

/**
 * 能盖 (第 9 步第三项): the 路面表's 段 rows laid on the compact map's ways of the street, for build-mini to put in the
 * road data (RoadData.sg) and to place the lamps by. The real street is walked every metre of each row, warped, and the
 * ways there (look: the nearest, and a dual carriageway's other half) each take the row at the point on them; a way's
 * runs of one row become its stretches, cut halfway between the last look of one row and the first of the next.
 * Every way of the street takes them, a one-way half of a dual carriageway too (markings.ts paints a half's share).
 * yieldAt(t, axis, row): true where this table's row gives way to another cell's table (roadTableStretches).
 *   -> { stretches: Map(way → [{ from, to, codes: [中线, 边线, 路缘], lamp, row, r (the row) }]) } or { error }
 */
export function tableStretches(m, core, cell, road, { table = roadTableFile(cell, road), yieldAt = null } = {}) {
  const T = roadTableParts(core, road, table);
  if (T.error) return { error: T.error };
  const { axis } = T;
  const looks = new Map();
  // (Each axis's rows along their own leg, T46: the looks of both legs go on the ways alike.)
  for (const part of T.parts) {
  // (By 层, R69/R70: a 下穿 row's on the cutting's ways, a 地面 row's on the ground's, the cutting's service roads too
  // (RoadData.gn), an unlayered row's on the ground's as before.)
  const atLevel = new Map();
  const Gof = (r) => {
    const lv = LAYERS[r.层] ?? null;
    if (!atLevel.has(lv)) atLevel.set(lv, roadAt(m, core, road, part.axis, { along: part.mixed, cell, level: lv }));
    return atLevel.get(lv);
  };
  const G0 = Gof({});
  if (G0.error) { if (part.axis === axis) return { error: G0.error }; continue; }
  for (const r of part.rows) {
    const G = Gof(r);
    if (G.error) continue;
    const a = Math.min(+r.x从, +r.x到), b = Math.max(+r.x从, +r.x到);
    for (let t = a + 0.5; t < b; t += 1) {
      // (Where the next cell's table of the street has it too, the cell the point is in has the say: 邵磨针巷 D5 13
      // ran into D6 and covered D6 8, r3.)
      if (yieldAt?.(t, part.axis, r)) continue;
      const L = G.look(t);
      if (!L) continue;
      for (const w of L.W) {
        const at = arcAt(w.r.p, w.px, w.py);
        const plus = at.dy * L.N[0] - at.dx * L.N[1] > 0;
        if (!looks.has(w.r)) looks.set(w.r, []);
        looks.get(w.r).push({ s: at.s, r, codes: stretchCodes(r, part.axis, plus) });
      }
    }
  }
  }
  const stretches = new Map();
  for (const [way, list] of looks) {
    list.sort((p, q) => p.s - q.s);
    let total = 0;
    for (let i = 0; i + 3 < way.p.length; i += 2) total += Math.hypot(way.p[i + 2] - way.p[i], way.p[i + 3] - way.p[i + 1]);
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const q = list[i], prev = list[i - 1], next = list[i + 1];
      // (By row: rows painted alike may still differ in what build-mini cuts the way for, R65.)
      const key = JSON.stringify([q.codes, q.r.路灯, q.r.line]);
      const last = out[out.length - 1];
      // (A look past the way's ends, its foot at an end, adds nothing.)
      if ((q.s <= 1e-6 && next && next.s - q.s > 2) || (q.s >= total - 1e-6 && prev && q.s - prev.s > 2)) continue;
      const close = last && q.s - last.lastS < 3;
      if (close && last.key === key) { last.lastS = q.s; continue; }
      if (last) last.to = close ? (last.lastS + q.s) / 2 : last.lastS + 0.5;
      out.push({ key, from: close ? (last.lastS + q.s) / 2 : Math.max(0, q.s - 0.5), lastS: q.s, codes: q.codes, lamp: q.r.路灯, row: q.r.line, r: q.r });
    }
    if (out.length) out[out.length - 1].to = Math.min(total, out[out.length - 1].lastS + 0.5);
    // (Under a metre: a look's foot at the way's end, the street going on in the next way.)
    const kept = out.filter((x) => x.to - x.from >= 1).map(({ from, to, codes, lamp, row, r }) => ({ from, to, codes, lamp, row, r }));
    if (kept.length) stretches.set(way, kept);
  }
  return { stretches, axis };
}
