// 新口径 (用户 11-16, ISSUES T57): which of a 现实表 / 路面表 row's problems are hard (make the row 不对, hold the gate,
// count in npm run check) and which are soft (still computed and printed, marked 「软」, held to nothing).
//
//   非地标：只硬查「有房子不能是空地」和路的事实。
//     现实表  有楼、占满、相接   硬，只要这行里有一段沿街空地（emptyFrontage.mjs，empty-frontage.mjs 的量法：人行道后
//                                12 m 内没有楼或小屋、连着 15 m 以上，不算水面和别的路口）；没有就软（楼在、只是退得深、
//                                缺个小口、转角楼记账）
//             空档               硬（表没管到这一段，没法判空不空）
//             路口、巷口（开着） 硬（路的事实：巷子通着）；类是路口、巷口、桥、河岸的「不能有楼」也硬（楼不压巷口、不落水）
//             其余：退后、层数、屋顶、朝向、沿街、墙、檐、树绿篱矮墙等的有无、设施有无     软
//     路面表  车道数             硬
//             路面               硬，只看类别：车路（沥青、水泥）还是铺装（砖、石板、弹石），差的样本过四分之一才算
//             有无（找不到这条路）、空档   硬
//             中线、边线、机非分隔、停车格、铺法、行道树、路灯、点行（斑马线、箭头、黄网格、港湾线、减速带、电线杆）  软
//     单行方向  单行名单（oneWays.mjs），每条街都硬查，不进各行的旧口径
//   一至三级地标的范围里（landmarks.mjs），全部项都硬。四级同非地标。
//
// The grading only takes a row's problems back to soft, never adds one: the hard rows are a subset of the rows 不对
// before (`okAll`), so a cell's gate baseline taken on the old count still holds (T57). Check-only (buildStamp.mjs
// CHECK_ONLY): the generator doesn't read it; build-mini prints with it after writing the map.

import { emptyRuns } from './emptyFrontage.mjs';
import { checkTable } from './frontageCheck.mjs';
import { realStreet, SIDES, streetKey } from './frontageTable.mjs';
import { landmarkAt } from './landmarks.mjs';
import { warp } from './miniWarp.mjs';
import { checkOneWays } from './oneWays.mjs';
import { checkRoadTable, roadTableParts } from './roadCheck.mjs';
import { roadTableFile } from './roadTable.mjs';
import { cellBox } from './sweepCells.mjs';

/** Of a 路面表 row's samples, more than this share in the other class is 不对 (roadCheck.mjs SLACK). */
const SLACK = 0.25;
export const SURFACE_CLASS = { 沥青: '车路', 水泥: '车路', 砖: '铺装', 石板: '铺装', 弹石: '铺装' };
/** Where a run of empty frontage counts for a row: its way within this of the row's frame line (m, compact map). */
const RUN_OFF = 8;

const runCache = new WeakMap();
/** The empty-frontage runs along street `road`'s ways on map `m`, once per map and street. */
function runsOf(m, road) {
  if (!runCache.has(m)) runCache.set(m, new Map());
  const c = runCache.get(m);
  if (!c.has(road)) c.set(road, emptyRuns(m, m.roads.filter((r) => streetKey(r, m.names) === road)));
  return c.get(road);
}

/** Points along a 现实表 row on the compact map, every 2 m of its front line. */
function frontagePoints(x, core, rep) {
  if (x.geo) {
    const { F, u0, u1 } = x.geo, out = [];
    for (let u = u0; u <= u1 + 1e-6; u += 2) out.push(F.at(u, F.w0));
    out.push(F.at(u1, F.w0));
    return out;
  }
  const [axis, side] = SIDES[x.侧] ?? [];
  if (!axis) return [];
  const real = realStreet(core, rep.road, { box: cellBox(rep.cell) });
  if (!real) return [];
  const lo = Math.min(x.x从, x.x到), hi = Math.max(x.x从, x.x到), out = [];
  for (let t = lo; t <= hi + 1e-6; t += 2) out.push(warp(...real.realPoint(axis, side, t)));
  return out;
}

/** The longest empty-frontage run lying in a 现实表 row (its way abreast of the row's frame line, on the row's side), m. */
function emptyIn(x, m, rep) {
  if (!x.geo) return 0;
  const { F, u0, u1 } = x.geo;
  let best = 0;
  for (const run of runsOf(m, rep.road)) {
    let n = 0;
    for (const [sx, sy, nx, ny] of run.samples) {
      const [u, w] = F.uw(sx, sy), [, w2] = F.uw(sx + nx, sy + ny);
      if (u >= u0 && u <= u1 && Math.abs(w) <= RUN_OFF && w2 > w) n++;
    }
    if (n) best = Math.max(best, run.len);
  }
  return best;
}

/**
 * Grades a frontage check report (checkTable's) in place: each problem gets 硬 (why) or 软 = true, each row okAll (as
 * checked) and ok (no hard problem), the report okAll / badAll (as checked) and ok / bad (hard). `landmarks`: the
 * selftests' own list. Returns the report.
 */
export function gradeFrontage(rep, m, core, { landmarks } = {}) {
  if (!rep || rep.error || rep.graded) return rep;
  const lmAt = landmarkAt(m, landmarks);
  for (const x of rep.results) {
    x.okAll = x.ok;
    if (x.ok) continue;
    const lm = frontagePoints(x, core, rep).map((p) => lmAt(...p)).find(Boolean) ?? null;
    if (lm) x.landmark = lm;
    let run = null;
    for (const p of x.problems) {
      if (lm) { p.硬 = `${['', '一', '二', '三'][lm.tier]}级地标「${lm.name}」范围`; continue; }
      if (['有楼', '占满', '相接'].includes(p.项)) {
        run ??= emptyIn(x, m, rep);
        if (run) p.硬 = `空地：这里沿街空 ${run} m`;
      } else if (p.项 === '空档') p.硬 = '表没管到';
      else if (['路口', '巷口'].includes(p.项)) p.硬 = '路的事实：口子通着';
      else if (p.项 === '不能有楼' && ['路口', '巷口', '桥', '河岸'].includes(x.类)) p.硬 = `楼压${x.类}`;
      if (!p.硬) p.软 = true;
    }
    if (run != null) x.emptyRun = run;
    x.ok = !x.problems.some((p) => p.硬);
  }
  return finish(rep);
}

/** The row's part of the table (axis, along) by its line. */
function partOf(T, line) { return T.parts?.find((p) => p.rows.some((r) => r.line === line) || p.points?.some((r) => r.line === line)) ?? T.parts?.[0]; }

/** Grades a 路面表 check report (checkRoadTable's) in place, as gradeFrontage; also `oneWays`: the single list's rows of this table the map has wrong. */
export function gradeRoad(rep, m, core, { landmarks, oneWays = true } = {}) {
  if (!rep || rep.error || rep.graded) return rep;
  const lmAt = landmarkAt(m, landmarks);
  let T = null;
  const reals = new Map();
  const pointsOf = (x) => {
    T ??= roadTableParts(core, rep.road, rep.table ?? roadTableFile(rep.cell, rep.road));
    if (T.error) return [];
    const part = partOf(T, x.line);
    if (!part) return [];
    const k = `${part.axis}|${part.mixed}`;
    if (!reals.has(k)) reals.set(k, realStreet(core, rep.road, { ...(part.mixed ? { along: part.axis } : {}), box: cellBox(rep.cell) }));
    const real = reals.get(k);
    if (!real) return [];
    const lo = Math.min(x.x从, x.x到), hi = Math.max(x.x从, x.x到), out = [];
    for (let t = lo; t <= hi + 1e-6; t += 2) out.push(warp(...(part.axis === 'x' ? [t, real.realMid('x', t)] : [real.realMid('y', t), t])));
    return out;
  };
  for (const x of rep.results) {
    x.okAll = x.ok;
    if (x.ok) continue;
    const lm = pointsOf(x).map((p) => lmAt(...p)).find(Boolean) ?? null;
    if (lm) x.landmark = lm;
    for (const p of x.problems) {
      if (lm) { p.硬 = `${['', '一', '二', '三'][lm.tier]}级地标「${lm.name}」范围`; continue; }
      if (p.项 === '车道数') p.硬 = '路的事实：车道数';
      else if (p.项 === '路面') { const share = otherClass(p.表, p.游戏); if (share > SLACK) p.硬 = `路的事实：路面类别（${SURFACE_CLASS[p.表] ?? p.表}，游戏 ${(share * 100).toFixed(0)}% 不是）`; }
      else if (p.项 === '空档') p.硬 = '表没管到';
      else if (p.项 === '有无' && (x.类 === '段' || /找不到这条路|地图里没有/.test(p.游戏))) p.硬 = '路的事实：这里有路';
      if (!p.硬) p.软 = true;
    }
    x.ok = !x.problems.some((p) => p.硬);
  }
  if (oneWays) rep.oneWays = checkOneWays(m, core, { cell: rep.cell, road: rep.road });
  return finish(rep);
}

/** Of a 路面 problem's game samples (「沥青 8/12、水泥 4/12」 or one value), the share whose class isn't the table's. */
export function otherClass(want, game) {
  const cls = SURFACE_CLASS[want];
  const parts = String(game).split('、').map((s) => s.trim().match(/^(\S+?)(?:\s+(\d+)\/(\d+))?$/)).filter(Boolean);
  if (!parts.length) return 1;
  if (parts.length === 1 && !parts[0][2]) return SURFACE_CLASS[parts[0][1]] === cls ? 0 : 1;
  let other = 0, all = 0;
  for (const [, v, n, N] of parts) { all = +N; if (SURFACE_CLASS[v] !== cls) other += +n; }
  return all ? other / all : 1;
}

function finish(rep) {
  rep.okAll = rep.ok; rep.badAll = rep.bad;
  rep.bad = rep.results.filter((x) => !x.ok).length;
  rep.ok = rep.results.length - rep.bad;
  rep.soft = rep.results.filter((x) => x.ok && !x.okAll).length;
  rep.graded = true;
  return rep;
}

/** Either kind, by `roadTable`. */
export const gradeReport = (rep, roadTable, m, core, opts) => (roadTable ? gradeRoad(rep, m, core, opts) : gradeFrontage(rep, m, core, opts));
/** checkTable, graded. */
export const checkTableGraded = (m, core, cell, road, opts = {}, gopts) => gradeFrontage(checkTable(m, core, cell, road, opts), m, core, gopts);
/** checkRoadTable, graded. */
export const checkRoadTableGraded = (m, core, cell, road, opts = {}, gopts) => gradeRoad(checkRoadTable(m, core, cell, road, opts), m, core, gopts);

/** A problem's line, as the CLIs print it: 「（硬：why）」 or 「（软）」. */
export const tierMark = (p) => (p.硬 ? `（硬：${p.硬}）` : p.软 ? '（软）' : '');

/**
 * The landmarks (tiers 1–3) whose ranges reach into real cell `id`: on its 10 m grid warped to the compact map. A cell
 * with one is a landmark cell: blind spot checks and the ring's final are for these only (T57).
 */
export function cellLandmarks(m, id, { landmarks } = {}) {
  const [x0, y0, x1, y1] = cellBox(id), at = landmarkAt(m, landmarks), found = new Map();
  for (let x = x0 + 5; x < x1; x += 10) for (let y = y0 + 5; y < y1; y += 10) { const l = at(...warp(x, y)); if (l) found.set(l.name, l.tier); }
  return [...found].map(([name, tier]) => ({ name, tier })).sort((a, b) => a.tier - b.tier);
}
