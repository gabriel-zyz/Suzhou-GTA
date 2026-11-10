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
//           bays: one); 0 a one-way street not split from another, a lane, a paved street.
//   中线:   markings.ts: a two-way street 6 m or wider: 单黄实, 双黄实 from 12 m; a dual carriageway: m 1 护栏, 3 花箱护栏,
//           2 双黄实 (单黄虚 where its halves are under 6 m), none and apart: 绿化带; lanes (s 小巷 and the paved): 无, or
//           单黄虚 where a paintMarks dashed centre line (kind 3) runs; nt (behind a gate): 无.
//   边线:   ye 黄实; a street 6 m or wider 白实; lanes 无.
//   机非分隔: f with v 绿化带, with fp 划线, else 护栏; a 小马路 10.5 m or wider painting its non-motor lanes: 划线.
//   停车格: pk (a two-way street: 两侧; a dual carriageway's half drawn across a yellow line, m 2: its side).
//   路面, 铺法: s 大马路/小马路/小巷 沥青, or 砖 with hb (铺法 hb 1–4 人字纹/横排错缝/顺排/老砖); 步行街, 石板路 石板; 老巷 弹石.
//   行道树: the trees (WorldData.trees) on each side, out to just behind the pavement: a kind in the table wants one of
//           it within the row or 6 m past its ends; 无 none within it (shrubs, pots and planters aren't street trees).
//   路灯:   lamps (普通: lamps, tall and slim lamps), lanterns (宫灯), hanging lamps (灯笼), as 行道树 but 15 m past.
// A way with stretches from a 路面表 (RoadData.sg, built by tableStretches below): 中线, 边线, 机非分隔 (划线 or 无) and
// 停车格 read off the stretch at the look, not the way's own rule (a code -1 there: the way's own).
// Point rows: 斑马线 a zebra painted by itself (paintMarks 0) within 15 m, or a signalled junction there (two roads of
// class 1 or above crossing, not in signals.ts UNLIT); 导向箭头 an approach to one within 60 m, painted (markings.ts);
// 黄网格 a yellow box within 15 m; 公交港湾线 the yellow zigzag before a bus stop (paintMarks 2) within 20 m; 减速带 a
// speed bump (paintMarks 8) within 6 m; 电线杆 poles along it (one per 50 m), on its side if 侧 is given.
// A hole in the run of 段 rows makes the row after it 不对 (a deleted row can't pass).

import { existsSync, readFileSync } from 'node:fs';
import { ROOT } from './baiduPano.mjs';
import { closestOnSegment } from './geometry.mjs';
import { warp } from './miniWarp.mjs';
import { frontOf } from './roadStandard.mjs';
import { realStreet } from './frontageTable.mjs';
import { AXIS_SIDES, CENTRE_NAME, EDGE_NAME, KERB, parseTrees, POINT_RUNS, readRoadTable, roadTableFile, SEGMENT, SG_STRIDE, stretchCodes } from './roadTable.mjs';

const STD = { MAIN: 0, STREET: 1, LANE: 2, PEDESTRIAN: 3, STONE: 4, OLD_LANE: 5 };
/** turnLanes.ts. */
const PARKING_BAY = 2.2, BIKE_LANES_FROM = 10.5;
const PAVING = ['人字纹', '横排错缝', '顺排', '老砖'];
const TREE_NAMES = { 1: '法桐', 10: '法桐', 0: '香樟', 11: '香樟', 7: '银杏', 13: '银杏', 14: '银杏' };
/** Not street trees: shrubs, pots, planters (TreeKind 8, 9, 12). */
const NOT_TREES = new Set([8, 9, 12]);
/** A 段 row is looked at this often, starting this far in from its ends. */
const STEP = 3, INSET = 2;
/** Over this share of a row's looks differing from the table: 不对. */
const SLACK = 0.25;
const stride = (a, n) => { const out = []; for (let k = 0; k + n - 1 < (a ?? []).length; k += n) out.push(a.slice(k, k + n)); return out; };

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
export function roadAt(m, core, road, axis) {
  const real = realStreet(core, road);
  if (!real) return { error: `现实地图里没有 ${road}` };
  const ways = m.roads.filter((r) => m.names[r.n] === road && !r.u);
  if (!ways.length) return { error: `游戏地图里没有 ${road}` };
  const segs = [];
  for (const r of ways) for (let i = 0; i + 3 < r.p.length; i += 2) segs.push({ s: r.p.slice(i, i + 4), r });
  const realMid = (t) => (axis === 'x' ? [t, real.realMid('x', t)] : [real.realMid('y', t), t]);
  const others = m.roads.filter((r) => m.names[r.n] && m.names[r.n] !== road && !r.u && r.k <= 1);
  // (Only what is near the street at all.)
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (const { s } of segs) { bx0 = Math.min(bx0, s[0], s[2]); bx1 = Math.max(bx1, s[0], s[2]); by0 = Math.min(by0, s[1], s[3]); by1 = Math.max(by1, s[1], s[3]); }
  const nearby = (a, n, x = 0) => stride(a, n).filter((q) => q[x] > bx0 - 60 && q[x] < bx1 + 60 && q[x + 1] > by0 - 60 && q[x + 1] < by1 + 60);
  const marks = nearby(m.paintMarks, 6, 1), boxes = nearby(m.yellowBoxes, 5), poles = nearby(m.poles, 4);
  const trees = nearby(m.trees, 4).filter((t) => !NOT_TREES.has(t[3]));
  const amen = nearby(m.amenities, 5);
  const lamps = [
    ...nearby(m.lamps, 3).map((l) => [l[0], l[1], '普通']), ...amen.filter((a) => a[3] === 14 || a[3] === 27).map((a) => [a[0], a[1], '普通']),
    ...nearby(m.lanterns, 3).map((l) => [l[0], l[1], '宫灯']), ...amen.filter((a) => a[3] === 26).map((a) => [a[0], a[1], '灯笼']),
  ];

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
    for (const g of segs) {
      const [px, py, d] = closestOnSegment(P[0], P[1], ...g.s);
      if (!best || d < best.d) best = { d, g, px, py };
    }
    if (!best || best.d > 20) return null;
    const dir = (s) => { const L = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1; return [(s[2] - s[0]) / L, (s[3] - s[1]) / L]; };
    const d0 = dir(best.g.s), k = best.g.r.k, found = new Map();
    for (const g of segs) {
      if (g.r.k !== k) continue;
      const [px, py, d] = closestOnSegment(P[0], P[1], ...g.s);
      if (d > best.d + 14) continue;
      const d1 = dir(g.s);
      if (Math.abs(d0[0] * d1[0] + d0[1] * d1[1]) < 0.85) continue;
      const prev = found.get(g.r);
      if (!prev || d < prev.d) found.set(g.r, { r: g.r, d, px, py });
    }
    return [...found.values()];
  }

  function look(t) {
    const { P, N, T } = frame(t);
    const W = waysAt(P);
    if (!W) return null;
    const lat = (x, y) => (x - P[0]) * N[0] + (y - P[1]) * N[1];
    for (const w of W) w.off = lat(w.px, w.py);
    W.sort((a, b) => a.d - b.d);
    const r = W[0].r;
    const divided = W.length >= 2 && W.every((w) => w.r.o);
    const two = !r.o && !divided;
    // (A stretch from a 路面表, RoadData.sg: its codes in place of the way's own rule.)
    const S = stretchOf(r, W[0].px, W[0].py);
    const kerb = S && S[4] >= 0 ? S[4] : null;
    const bays = (q) => (q === r && kerb != null ? (kerb & (KERB.BAYS_RIGHT | KERB.BAYS_LEFT)) !== 0 : !!q.pk && (!q.o || q.m === 2));
    const lane = r.s >= STD.LANE;
    const bike = kerb != null ? (kerb & KERB.BIKE) !== 0 : two && !bays(r) && r.s === STD.STREET && r.w >= BIKE_LANES_FROM && (r.ln ?? 0) <= 1;
    // 车道数
    let lanes;
    if (lane || (r.o && !divided)) lanes = 0;
    else if (divided) lanes = r.ln || Math.max(1, Math.floor((r.w - (r.f ?? 0) - (r.v ?? 0) - (bays(r) ? PARKING_BAY : 0)) / 3.2));
    else lanes = bike || bays(r) ? 1 : r.ln || Math.max(1, Math.floor(r.w / 2 / 3.2));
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
        const [a, b] = W, gap = Math.abs(a.off - b.off) - (a.r.w + b.r.w) / 2;
        centre = gap > 0.5 ? '绿化带' : '无';
      }
    } else if (two) centre = r.w < 6 ? '无' : r.w >= 12 ? '双黄实' : '单黄实';
    else centre = '无';
    if (S && S[2] >= 0) centre = CENTRE_NAME[S[2]];
    // 边线
    const ye = W.some((w) => w.r.ye);
    let edge = ye ? '黄实' : lane || r.nt || r.w < 6 ? '无' : '白实';
    if (S) edge = EDGE_NAME[S[3]];
    // 机非分隔
    let split = '无';
    const fw = W.find((w) => w.r.f);
    if (fw) split = fw.r.v ? '绿化带' : fw.r.fp ? '划线' : '护栏';
    else if (bike) split = '划线';
    // 停车格
    const [plus, minus] = AXIS_SIDES[axis];
    let parking = '无';
    if (kerb != null && (kerb & (KERB.BAYS_RIGHT | KERB.BAYS_LEFT))) {
      const both = (kerb & KERB.BAYS_RIGHT) && (kerb & KERB.BAYS_LEFT), right = (kerb & KERB.BAYS_RIGHT) !== 0;
      parking = both ? '两侧' : right === plusRight(r, W[0].px, W[0].py, N) ? plus : minus;
    } else if (two && bays(r)) parking = '两侧';
    else if (divided) {
      const sides = new Set(W.filter((w) => bays(w.r)).map((w) => (w.off >= 0 ? plus : minus)));
      parking = sides.size === 2 ? '两侧' : sides.size ? [...sides][0] : '无';
    }
    // 路面, 铺法
    const surface = r.s <= STD.LANE ? (r.hb ? '砖' : '沥青') : r.s === STD.OLD_LANE ? '弹石' : '石板';
    const paving = r.s <= STD.LANE && r.hb ? PAVING[r.hb - 1] : '';
    // How far out each side the pavement's back is (trees and lamps are looked for out to just past it).
    const reach = { [plus]: 0, [minus]: 0 };
    for (const w of W) for (const sg of [1, -1]) {
      const side = sg > 0 ? plus : minus, edgeAt = sg * w.off + w.r.w / 2;
      reach[side] = Math.max(reach[side], edgeAt + frontOf(w.r) + 1.5);
    }
    return { t, P, N, T, W, r, lanes, centre, edge, split, parking, surface, paving, reach, lat };
  }

  /** Things (x, y, …) within the stretch lo..hi (real t) on each side, within reach of the pavement's back: { side: [things] }. */
  function sideThings(list, lo, hi) {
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
      const L = best.L, along = (q[0] - L.P[0]) * L.T[0] + (q[1] - L.P[1]) * L.T[1], w = L.lat(q[0], q[1]);
      if (Math.abs(along) > 1.2 && (L === looks[0] || L === looks[looks.length - 1])) continue;
      const side = w >= 0 ? plus : minus;
      if (Math.abs(w) < 1 || Math.abs(w) > L.reach[side]) continue;
      out[side].push(q);
    }
    return out;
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

  return { look, sideThings, signalNear, trees, lamps, marks, boxes, poles, axis };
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
export function checkRoadTable(m, core, cell, road, { table = roadTableFile(cell, road) } = {}) {
  if (!existsSync(table)) return { error: `没有路面表 ${table}` };
  const { rows, points, axis: written, errors } = readRoadTable(table);
  if (errors.length) return { error: errors.join('\n') };
  const axis = written ?? streetAxis(core, road);
  if (!axis) return { error: `现实地图里没有 ${road}` };
  const G = roadAt(m, core, road, axis);
  if (G.error) return { error: G.error };
  const [plus, minus] = AXIS_SIDES[axis];
  const lo = (r) => Math.min(+r.x从, +r.x到), hi = (r) => Math.max(+r.x从, +r.x到);
  const results = [];

  for (const r of rows) {
    const res = { line: r.line, 类: r.类, x从: +r.x从, x到: +r.x到, ok: true, problems: [], notes: [], unchecked: [], game: {} };
    const a = lo(r), b = hi(r), looks = [];
    const from = b - a > 2 * INSET ? a + INSET : (a + b) / 2, to = b - a > 2 * INSET ? b - INSET : (a + b) / 2;
    const n = Math.max(1, Math.round((to - from) / STEP));
    for (let i = 0; i <= n; i++) { const L = G.look(n ? from + ((to - from) * i) / n : from); if (L) looks.push(L); }
    if (!looks.length) { res.problems.push({ 项: '有无', 表: `${a}..${b}`, 游戏: '这段游戏里找不到这条路' }); res.ok = false; results.push(res); continue; }
    const samples = looks.map(sampleOf);
    for (const k of SAMPLED) {
      const want = r[k];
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
      const inside = G.sideThings(G.trees, a, b), near = G.sideThings(G.trees, a - 6, b + 6), game = [];
      for (const side of [plus, minus]) {
        const want = tv.both ?? tv[side];
        if (want == null) { res.notes.push(`行道树没写${side}侧`); continue; }
        const g = commonest(inside[side].map((q) => treeName(q[3])));
        game.push(`${side}${g}`);
        const ok = want === '无' ? !inside[side].length : near[side].some((q) => treeName(q[3]) === want);
        if (!ok) res.problems.push({ 项: '行道树', 表: `${side}侧${want}`, 游戏: `${side}侧${want === '无' ? `有 ${inside[side].length} 棵（${g}）` : near[side].length ? `是${commonest(near[side].map((q) => treeName(q[3])))}` : '没有'}` });
      }
      res.game.行道树 = game.join('');
    }
    // 路灯
    {
      const inside = G.sideThings(G.lamps, a, b), near = G.sideThings(G.lamps, a - 15, b + 15);
      const all = [...inside[plus], ...inside[minus]], allNear = [...near[plus], ...near[minus]];
      res.game.路灯 = commonest(all.map((q) => q[2]));
      const want = r.路灯;
      const ok = want === '无' ? !all.length : allNear.some((q) => q[2] === want);
      if (!ok) res.problems.push({ 项: '路灯', 表: want, 游戏: want === '无' ? `有 ${all.length} 盏（${res.game.路灯}）` : allNear.length ? `是${commonest(allNear.map((q) => q[2]))}` : '前后 15 m 没有路灯' });
    }
    res.ok = !res.problems.length;
    results.push(res);
  }

  for (const r of points) {
    const res = { line: r.line, 类: r.类, x从: +r.x从, x到: +r.x到, ok: true, problems: [], notes: [], unchecked: [], game: {} };
    const t = (lo(r) + hi(r)) / 2, L = G.look(t);
    if (!L) { res.problems.push({ 项: '有无', 表: r.类, 游戏: '这里游戏里找不到这条路' }); res.ok = false; results.push(res); continue; }
    const near = (list, R) => list.find((q) => Math.hypot(q[1] - L.P[0], q[2] - L.P[1]) <= R);
    const sideOk = (x, y) => !r.侧 || (L.lat(x, y) >= 0 ? plus : minus) === r.侧;
    let found = null;
    if (r.类 === '斑马线') {
      const z = near(G.marks.filter((k) => k[0] === 0), 15);
      const sig = !z && L.r.s <= STD.STREET && G.signalNear(L, 20);
      found = z ? `斑马线在 (${z[1]},${z[2]})` : sig ? `和${sig}的信号灯路口` : null;
    } else if (r.类 === '导向箭头') {
      const painted = L.r.s <= STD.STREET && L.r.k <= 2 && L.r.w >= 6, sig = painted && G.signalNear(L, 60);
      found = sig ? `进${sig}信号灯路口的车道` : null;
      if (!painted) res.notes.push('这段路游戏里不画车道线（小巷、铺装街或不到 6 m）');
    } else if (r.类 === '黄网格') {
      const k = G.boxes.find((q) => Math.hypot(q[0] - L.P[0], q[1] - L.P[1]) <= 15 + q[3] / 2);
      found = k ? `黄网格在 (${k[0]},${k[1]})` : null;
    } else if (r.类 === '公交港湾线') {
      const z = G.marks.find((k) => k[0] === 2 && Math.hypot(k[1] - L.P[0], k[2] - L.P[1]) <= 20 && sideOk(k[1], k[2]));
      found = z ? `公交站前黄折线在 (${z[1]},${z[2]})` : null;
    } else if (r.类 === '减速带') {
      const z = G.marks.find((k) => k[0] === 8 && Math.hypot(k[1] - L.P[0], k[2] - L.P[1]) <= 6);
      found = z ? `减速带在 (${z[1]},${z[2]})` : null;
    } else if (r.类 === '电线杆') {
      const a = lo(r), b = hi(r), side = G.sideThings(G.poles, a - 6, b + 6);
      const got = [...side[plus], ...side[minus]].filter((q) => sideOk(q[0], q[1]));
      // (Poles stand out over the pavement's back too: the lanes' poles are at the walls.)
      const want = POINT_RUNS.includes(r.类) && b - a > 0.5 ? Math.max(1, Math.round((b - a) / 50)) : 1;
      if (got.length >= want) found = `${got.length} 根`;
      else res.game.电线杆 = `${got.length} 根，要 ${want} 根`;
    }
    if (found) res.lookup = found;
    else { res.problems.push({ 项: '有无', 表: `${r.类}${r.侧 ? `（${r.侧}侧）` : ''}`, 游戏: res.game.电线杆 ?? '这里没有' }); res.ok = false; }
    results.push(res);
  }

  // A hole in the run of 段 rows: the row after it is 不对.
  const sorted = [...rows].sort((p, q) => lo(p) - lo(q));
  for (let i = 1; i < sorted.length; i++) {
    const gap = lo(sorted[i]) - hi(sorted[i - 1]);
    if (gap <= 0.5) continue;
    const res = results.find((x) => x.line === sorted[i].line);
    res.problems.push({ 项: '空档', 表: `${hi(sorted[i - 1])}..${lo(sorted[i])} 没有行`, 游戏: `${gap.toFixed(1)} m 没核` });
    res.ok = false;
  }
  results.sort((p, q) => p.line - q.line);
  const bad = results.filter((x) => !x.ok).length;
  return { table, cell, road, axis, rows: results.length, ok: results.length - bad, bad, results };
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
  for (let t = lo; t < hi; t += 1) {
    const L = G.look(t + 0.5);
    const key = L ? JSON.stringify(sampleOf(L)) : null;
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
 * Only two-way ways and lanes take stretches (a one-way carriageway of a dual one keeps its own rule).
 *   -> { stretches: Map(way → [{ from, to, codes: [中线, 边线, 路缘], lamp, row }]) } or { error }
 */
export function tableStretches(m, core, cell, road, { table = roadTableFile(cell, road) } = {}) {
  if (!existsSync(table)) return { error: `没有路面表 ${table}` };
  const { rows, axis: written, errors } = readRoadTable(table);
  if (errors.length) return { error: errors.join('\n') };
  const axis = written ?? streetAxis(core, road);
  if (!axis) return { error: `现实地图里没有 ${road}` };
  const G = roadAt(m, core, road, axis);
  if (G.error) return { error: G.error };
  const looks = new Map();
  for (const r of rows) {
    const a = Math.min(+r.x从, +r.x到), b = Math.max(+r.x从, +r.x到);
    for (let t = a + 0.5; t < b; t += 1) {
      const L = G.look(t);
      if (!L) continue;
      for (const w of L.W) {
        if (w.r.o && w.r.s < STD.LANE) continue;
        const at = arcAt(w.r.p, w.px, w.py);
        const plus = at.dy * L.N[0] - at.dx * L.N[1] > 0;
        if (!looks.has(w.r)) looks.set(w.r, []);
        looks.get(w.r).push({ s: at.s, r, codes: stretchCodes(r, axis, plus) });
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
      const key = JSON.stringify([q.codes, q.r.路灯]);
      const last = out[out.length - 1];
      // (A look past the way's ends, its foot at an end, adds nothing.)
      if ((q.s <= 1e-6 && next && next.s - q.s > 2) || (q.s >= total - 1e-6 && prev && q.s - prev.s > 2)) continue;
      const close = last && q.s - last.lastS < 3;
      if (close && last.key === key) { last.lastS = q.s; continue; }
      if (last) last.to = close ? (last.lastS + q.s) / 2 : last.lastS + 0.5;
      out.push({ key, from: close ? (last.lastS + q.s) / 2 : Math.max(0, q.s - 0.5), lastS: q.s, codes: q.codes, lamp: q.r.路灯, row: q.r.line });
    }
    if (out.length) out[out.length - 1].to = Math.min(total, out[out.length - 1].lastS + 0.5);
    // (Under a metre: a look's foot at the way's end, the street going on in the next way.)
    const kept = out.filter((x) => x.to - x.from >= 1).map(({ from, to, codes, lamp, row }) => ({ from, to, codes, lamp, row }));
    if (kept.length) stretches.set(way, kept);
  }
  return { stretches, axis };
}
