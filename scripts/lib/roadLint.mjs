// 路面表的表检 (sweep-plan 第 9 步): what can be told wrong in a 路面表 (roadTable.mjs) before it is checked or built
// from. Whoever writes the table runs it to zero errors before handing it in (docs/sweep/roles/记路面表.md).
//
//   lintRoadTable(core, cell, road, { table })  -> { table, axis, errors: [..], hints: [..] }
//
// Errors: the table doesn't read (header, 类, numbers); the 段 rows not end to end (a gap or an overlap over 0.5 m, a
// row of length 0); a 段 row's column empty or not one of its values (车道数 0–6; 行道树 one kind or '北法桐南无'); 铺法
// with a 路面 that isn't 砖; a side (停车格, 行道树, a point row's 侧) not across the street (北/南 on an east–west one,
// 东/西 on a north–south one); a point row with x从 ≠ x到 (电线杆 may run); 依据 empty or without a year and month
// (2022-09); a row over 100 m past the cell; the street running across the row's axis at a row (over 50° off); a row's
// 走向 not 东西/南北. Each axis's rows (an L-shaped street's legs, a 走向 column, T46) run end to end on their own.
// 见邻格 rows (R69): 依据 the next cell (F6) whose table of the street has 段/无资料 rows over the whole stretch. 层 (R69):
// 地面/下穿 or empty; rows may lie over each other only where both say a 层 and they differ (the ground's service roads
// over the cutting), and all the rows together still run end to end.
// Hints: no '# 走向' (taken from the real map); no '# 年份'; a point row's 段 columns filled in; rows past the cell.

import { cellBox } from './sweepCells.mjs';
import { realStreet, UNNAMED_FILE, UNNAMED_RE } from './frontageTable.mjs';
import { streetAxis } from './roadCheck.mjs';
import { AXIS_SIDES, CELL_RE, parseTrees, POINT_RUNS, readRoadTable, roadTableFile, ROW_AXIS, splitByAxis, VALUES } from './roadTable.mjs';
import { existsSync, readFileSync } from 'node:fs';

const SLACK = 0.5, OUT_OK = 100;
const YM = /(19|20)\d\d-(0[1-9]|1[0-2])/;

export function lintRoadTable(core, cell, road, { table = roadTableFile(cell, road) } = {}) {
  const errors = [], hints = [];
  let read;
  try { read = readRoadTable(table); } catch (e) { return { table, errors: [`读不了 ${table}：${e.message}`], hints }; }
  const { rows, nodata, elsewhere, points, axis: written, errors: readErrors } = read;
  if (readErrors.length) return { table, errors: readErrors, hints };
  const axis = written ?? streetAxis(core, road);
  if (!axis) return { table, errors: [`现实地图里没有 ${road}`], hints };
  if (!written) hints.push(`表头没写「# 走向: 东西/南北」，按现实地图取了${axis === 'x' ? '东西' : '南北'}`);
  if (!/^#.*年份[:：]\s*(19|20)\d\d/m.test(readFileSync(table, 'utf8'))) hints.push('表头没写「# 年份: 2022」');
  const parts = splitByAxis(read, axis);
  /** A row's own axis (its 走向, else the table's) and the sides across it. */
  const axisOf = (r) => ROW_AXIS[r.走向] ?? axis;
  const sidesOf = (r) => AXIS_SIDES[axisOf(r)], wrongOf = (r) => AXIS_SIDES[axisOf(r) === 'x' ? 'y' : 'x'];
  const at = (r) => `第 ${r.line} 行`;
  const lo = (r) => Math.min(+r.x从, +r.x到), hi = (r) => Math.max(+r.x从, +r.x到);
  const sideErr = (r, col, v) => { if (wrongOf(r).includes(v)) errors.push(`${at(r)}：${col}「${r[col]}」写的是${v}，这行是${axisOf(r) === 'x' ? '东西' : '南北'}走向，用${sidesOf(r).join('/')}`); };

  // ----- 段 rows end to end (each axis's on their own: an L-shaped street's legs, T46) -----
  if (!rows.length && !nodata.length && !elsewhere.length) errors.push('没有「段」行（没有全景的写一行「无资料」，记在邻格的写一行「见邻格」）');
  for (const part of parts) {
    const sorted = [...part.rows, ...part.nodata, ...part.elsewhere].sort((a, b) => lo(a) - lo(b) || hi(a) - hi(b));
    // (Gaps over all the rows together; an overlap only between two rows of different 层 that both say one, R69.)
    let reach = null;
    sorted.forEach((r, i) => {
      if (hi(r) - lo(r) < 0.1) errors.push(`${at(r)}：x从 = x到，长度为 0（点状的类写斑马线等）`);
      if (i) {
        const d = lo(r) - hi(reach);
        if (d > SLACK) errors.push(`${at(reach)} 和${at(r)}：${hi(reach)}..${lo(r)} 空了 ${d.toFixed(1)} m（从头到尾连续，空的地方也写一行）`);
        for (const p of sorted.slice(0, i)) {
          const o = Math.min(hi(p), hi(r)) - lo(r);
          if (o > SLACK && !(p.层 && r.层 && p.层 !== r.层)) errors.push(`${at(p)} 和${at(r)}：重叠 ${o.toFixed(1)} m${p.层 || r.层 ? '（地面和下穿分开记的两行才能重叠，两行都要写层）' : ''}`);
        }
      }
      if (!reach || hi(r) > hi(reach)) reach = r;
    });
  }
  // ----- 见邻格: the next cell's table of the street has the stretch (R69) -----
  for (const r of elsewhere) {
    const other = r.依据.trim();
    if (!CELL_RE.test(other)) { errors.push(`${at(r)}：见邻格的依据写记这段的格（如 F6），不是「${r.依据.slice(0, 20)}」`); continue; }
    if (other === cell) { errors.push(`${at(r)}：见邻格写的是本格 ${other}`); continue; }
    const f = roadTableFile(other, road);
    if (!existsSync(f)) { errors.push(`${at(r)}：见邻格 ${other}，可是没有 ${f}`); continue; }
    let o;
    try { o = readRoadTable(f); } catch (e) { errors.push(`${at(r)}：读不了 ${f}：${e.message}`); continue; }
    // (Covered by the other table's own 段/无资料 rows on the same axis: not by its 见邻格 rows back here.)
    const ax = axisOf(r), cover = [...o.rows, ...o.nodata].filter((q) => (ROW_AXIS[q.走向] ?? (o.axis ?? axis)) === ax).map((q) => [lo(q), hi(q)]).sort((p, q) => p[0] - q[0]);
    let upTo = lo(r);
    for (const [a, b] of cover) if (a <= upTo + SLACK && b > upTo) upTo = b;
    if (upTo < hi(r) - SLACK) errors.push(`${at(r)}：见邻格 ${other}，可是 ${other}-${road}-路面 的段行只记到 ${upTo}，${upTo}..${hi(r)} 没人记`);
    const filled = ['车道数', '中线', '边线', '机非分隔', '停车格', '路面', '铺法', '行道树', '路灯', '侧'].filter((k) => r[k]);
    if (filled.length) hints.push(`${at(r)}：见邻格的行${filled.join('、')}不看（在 ${other} 记）`);
  }

  // ----- values -----
  for (const r of rows) {
    if (r.车道数 === '' || !(Number.isInteger(+r.车道数) && +r.车道数 >= 0 && +r.车道数 <= 6)) errors.push(`${at(r)}：车道数「${r.车道数}」不是 0–6 的整数（每向几条机动车道，0 是单行或不分向的巷）`);
    for (const [k, vals] of Object.entries(VALUES)) {
      if (r[k] === '' && k !== '铺法') errors.push(`${at(r)}：${k}是空的`);
      else if (!vals.includes(r[k])) errors.push(`${at(r)}：${k}「${r[k]}」不是 ${vals.filter(Boolean).join('/')}`);
    }
    if (r.铺法 && r.路面 !== '砖') errors.push(`${at(r)}：铺法「${r.铺法}」只跟路面「砖」（路面是「${r.路面}」）`);
    sideErr(r, '停车格', r.停车格);
    const t = parseTrees(r.行道树);
    if (!r.行道树) errors.push(`${at(r)}：行道树是空的`);
    else if (!t) errors.push(`${at(r)}：行道树「${r.行道树}」不是 无/法桐/香樟/银杏/杂树，或两侧不同的「${sidesOf(r)[0]}法桐${sidesOf(r)[1]}无」`);
    else for (const s of Object.keys(t)) if (s !== 'both') sideErr(r, '行道树', s);
  }
  for (const r of points) {
    if (!POINT_RUNS.includes(r.类) && Math.abs(+r.x从 - +r.x到) > 0.5) errors.push(`${at(r)}：${r.类}是一处，x从 = x到`);
    if (r.侧 && ![...sidesOf(r), ...wrongOf(r)].includes(r.侧)) errors.push(`${at(r)}：侧「${r.侧}」不是 ${sidesOf(r).join('/')}`);
    else if (r.侧) sideErr(r, '侧', r.侧);
    const filled = ['车道数', '中线', '边线', '机非分隔', '停车格', '路面', '铺法', '行道树', '路灯'].filter((k) => r[k]);
    if (filled.length) hints.push(`${at(r)}：${r.类}是点状的行，${filled.join('、')}不看`);
  }
  for (const r of rows) if (r.侧) hints.push(`${at(r)}：段行的侧不看`);
  for (const r of [...rows, ...nodata, ...points]) {
    if (!r.依据) errors.push(`${at(r)}：依据是空的`);
    else if (!YM.test(r.依据)) errors.push(`${at(r)}：依据「${r.依据.slice(0, 30)}」没有年月（写成 2022-09）`);
  }

  // ----- in the cell, along the street -----
  let box = null;
  try { box = cellBox(cell); } catch (e) { errors.push(e.message); }
  const outside = [];
  const real = realStreet(core, road, box ? { box } : {});
  if (!real) errors.push(`现实地图里没有 ${road}${UNNAMED_RE.test(road) ? `（无名路先登记在 ${UNNAMED_FILE}，再跑 build-world，T44）` : '（OSM 没有的巷补进 data/extra-ways.json，T44）'}`);
  for (const r of [...rows, ...nodata, ...elsewhere, ...points]) {
    const ax = axisOf(r), A = ax === 'x' ? 0 : 1, B = 1 - A;
    const out = box ? Math.max(box[A] - lo(r), hi(r) - box[2 + A], 0) : 0;
    if (out > OUT_OK) errors.push(`${at(r)}：${ax} ${lo(r)}..${hi(r)} 出了 ${cell} 格（${box[A]}..${box[2 + A]}）${out.toFixed(0)} m`);
    else if (out > 1) outside.push(out);
    if (!real || r.类 !== '段') continue;
    const t = (lo(r) + hi(r)) / 2, offs = [];
    for (const s of real.segs) {
      const a = s[A], b = s[2 + A];
      if ((t - a) * (t - b) > 0 || a === b) continue;
      const L = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1;
      offs.push(Math.asin(Math.min(1, Math.abs(s[2 + B] - s[B]) / L)));
    }
    // (On an L-shaped street the leg the row is on is enough: the other leg crosses t at the corner only.)
    if (offs.length && offs.every((o) => o > (50 * Math.PI) / 180)) errors.push(`${at(r)}：${road}在 ${ax} ${t.toFixed(0)} 是${ax === 'x' ? '南北' : '东西'}走向，和这行的走向对不上（L 形的街拐过去那段在「走向」列写${ax === 'x' ? '南北' : '东西'}，T46）`);
    if (!offs.length) {
      const ends = real.segs.flatMap((s) => [s[A], s[2 + A]]), d = Math.min(...ends.map((e) => Math.abs(e - t)));
      if (d > 15) hints.push(`${at(r)}：${ax} ${t.toFixed(0)} 离${road}在现实地图里的头 ${d.toFixed(0)} m`);
    }
  }
  if (outside.length) hints.push(`${outside.length} 行伸出 ${cell} 格，最远 ${Math.max(...outside).toFixed(0)} m（记到格外的下一个路口可以）`);
  return { table, axis, errors, hints };
}
