// 表检 (sweep-plan 第 4 步): what can be told wrong in a 现实表 before anything is built from it. The one who writes the
// table runs it to zero errors before handing it in (docs/sweep/roles/记现实表.md); build-mini and the gate don't build
// or pass a table with errors.
//
//   lintTable(mini, core, cell, road, { table })  -> { table, errors: [..], hints: [..] } (each '第 n 行：…' or about the table)
//
// Errors: the table doesn't read (header, 侧, 类, numbers); a side not continuous (a gap or an overlap over 0.5 m); a
// row's side not across the street there (北/南 where the street runs east–west, 东/西 where it runs north–south,
// row by row, so an L-shaped street like 前新街 can use both); a row over 100 m past the cell; 层数/屋顶/朝向/沿街/墙/退后m not one
// of their values, a 楼 row without 层数 or 屋顶; 依据 empty or without a year and month (2022-09).
// Hints: a row the compact map squeezes under 2.5 m with 沿街=店开 (no shop opens in it) or under 0.5 m; a 楼 row whose
// house, laid out as build-mini lays it, would stand on another road's carriageway or on a landmark or named building;
// the real map's lines of the street spread over 25 m at a row (its middle line taken between them); a row past the
// ends of the street. While a build runs (or the data are from different builds, T45) the hints read off the compact
// map (squeezed rows, houses on a road or a landmark) are skipped, { skipped: { n, why } }, not an error.

import { closestOnSegment, pointInRing, unflat } from './geometry.mjs';
import { checkTable, tableFile } from './frontageCheck.mjs';
import { eaveBits, NO_DATA, readFrontageTable, SIDES, streetKey, UNNAMED_FILE, UNNAMED_RE } from './frontageTable.mjs';
import { cellBox } from './sweepCells.mjs';
import { dataMismatch } from './miniWarp.mjs';

export const VALUES = {
  屋顶: ['坡', '平'],
  朝向: ['檐口顺街', '山墙朝街'],
  沿街: ['店开', '卷帘关', '车库卷帘', '住家', '围墙', '空关'],
  墙: ['白新', '白一般', '白旧', '清水砖', '瓷砖', '玻璃', '水泥', '石材米', '石材灰', '石材红', '金属板', '黄', '粉', '木'],
};
/** Gaps and overlaps along a side up to this are the reading of a satellite image, not a hole. */
const SLACK = 0.5;
/** How far past the cell's edge a row may run. */
const OUT_OK = 100;

/** The check made, on the result but not in its JSON (frontage-lint --json prints the rest). */
const withRep = (out, rep) => Object.defineProperty(out, 'rep', { value: rep });

export function lintTable(m, core, cell, road, { table = tableFile(cell, road), rep: given } = {}) {
  const errors = [], hints = [];
  const { rows, fixtures, errors: readErrors } = readFrontageTable(table);
  const at = (r) => `第 ${r.line} 行`;
  if (readErrors.length) return { table, errors: readErrors, hints };
  // (Fixture rows, sweep-plan 第 7 步: a point each, with its 依据; not in the side's run.)
  for (const r of fixtures) {
    if (Math.abs(+r.x从 - +r.x到) > 0.5) errors.push(`第 ${r.line} 行：${r.类}是一处，x从 = x到`);
    if (!r.依据) errors.push(`第 ${r.line} 行：依据是空的`);
    else if (!/(19|20)\d\d-(0[1-9]|1[0-2])/.test(r.依据)) errors.push(`第 ${r.line} 行：依据「${r.依据.slice(0, 30)}」没有年月（写成 2022-09）`);
  }
  const lo = (r) => Math.min(+r.x从, +r.x到), hi = (r) => Math.max(+r.x从, +r.x到);

  // ----- each side continuous -----
  const bySide = new Map();
  for (const r of rows) { if (!bySide.has(r.侧)) bySide.set(r.侧, []); bySide.get(r.侧).push(r); }
  for (const [side, list] of bySide) {
    list.sort((a, b) => lo(a) - lo(b) || hi(a) - hi(b));
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (hi(r) - lo(r) < 0.1) errors.push(`${at(r)}：x从 = x到，长度为 0`);
      if (i === 0) continue;
      const p = list[i - 1], d = lo(r) - hi(p);
      if (d > SLACK) errors.push(`${at(p)} 和${at(r)}：${side}侧 ${hi(p)}..${lo(r)} 空了 ${d.toFixed(1)} m（每侧连续，空的地方也写一行）`);
      else if (d < -SLACK) errors.push(`${at(p)} 和${at(r)}：${side}侧重叠 ${(-d).toFixed(1)} m`);
    }
  }

  // ----- values -----
  for (const r of rows) {
    if (r.类 === NO_DATA) continue;
    for (const k of Object.keys(VALUES)) if (r[k] && !VALUES[k].includes(r[k])) errors.push(`${at(r)}：${k}「${r[k]}」不是 ${VALUES[k].join('/')}`);
    if (r.檐 && eaveBits(r.檐) == null) errors.push(`${at(r)}：檐「${r.檐}」不是 无，或 底层/每层/顶 用「、」连起来`);
    if (r.层数 && !(Number.isInteger(+r.层数) && +r.层数 >= 1 && +r.层数 <= 40)) errors.push(`${at(r)}：层数「${r.层数}」不是 1–40 的整数`);
    if (r.退后m && !(+r.退后m >= 0 && +r.退后m <= 60)) errors.push(`${at(r)}：退后m「${r.退后m}」不是 0–60 的数`);
    if (r.类 === '楼') for (const k of ['层数', '屋顶']) if (!r[k]) errors.push(`${at(r)}：楼要写${k}`);
  }
  for (const r of rows) {
    if (!r.依据) errors.push(`${at(r)}：依据是空的`);
    else if (!/(19|20)\d\d-(0[1-9]|1[0-2])/.test(r.依据)) errors.push(`${at(r)}：依据「${r.依据.slice(0, 30)}」没有年月（写成 2022-09）`);
  }

  // ----- in the cell, across the street -----
  let box = null;
  try { box = cellBox(cell); } catch (e) { errors.push(e.message); }
  const outside = [];
  const segs = [];
  for (const q of core.roads) if (streetKey(q, core.names) === road) for (let i = 0; i + 3 < q.p.length; i += 2) segs.push({ s: q.p.slice(i, i + 4), k: q.k });
  if (!segs.length) errors.push(`现实地图里没有 ${road}${UNNAMED_RE.test(road) ? `（无名路先登记在 ${UNNAMED_FILE}，再跑 build-world，T44）` : '（OSM 没有的巷补进 data/extra-ways.json，OSM 没名字、百度有路名的写进 build-world 的 OSM_NAMES，T44）'}`);
  for (const r of rows) {
    const [axis] = SIDES[r.侧], A = axis === 'x' ? 0 : 1, B = 1 - A;
    // (A street is written to its next corner past the cell's edge, 桃花坞大街 to x −940: only far out is a mistake.)
    const out = box ? Math.max(box[A] - lo(r), hi(r) - box[2 + A], 0) : 0;
    if (out > OUT_OK) errors.push(`${at(r)}：${axis} ${lo(r)}..${hi(r)} 出了 ${cell} 格（${box[A]}..${box[2 + A]}）${out.toFixed(0)} m`);
    else if (out > 1) outside.push(out);
    if (!segs.length) continue;
    const t = (lo(r) + hi(r)) / 2, hits = [];
    for (const { s, k } of segs) {
      const a = s[A], b = s[2 + A];
      if ((t - a) * (t - b) > 0 || a === b) continue;
      const L = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1;
      // How far off the row's axis the street runs there (0: along it).
      hits.push({ k, v: s[B] + ((s[2 + B] - s[B]) * (t - a)) / (b - a), off: Math.asin(Math.min(1, Math.abs(s[2 + B] - s[B]) / L)) });
    }
    if (!hits.length) {
      const ends = segs.flatMap(({ s }) => [s[A], s[2 + A]]), d = Math.min(...ends.map((e) => Math.abs(e - t)));
      if (d > 15) hints.push(`${at(r)}：${axis} ${t.toFixed(0)} 离${road}在现实地图里的头 ${d.toFixed(0)} m，中线取那头的`);
      continue;
    }
    const k = Math.min(...hits.map((h) => h.k)), main = hits.filter((h) => h.k === k);
    const vs = main.map((h) => h.v);
    if (Math.max(...vs) - Math.min(...vs) > 25) hints.push(`${at(r)}：${axis} ${t.toFixed(0)} 处现实地图有 ${main.length} 段${road}相距 ${(Math.max(...vs) - Math.min(...vs)).toFixed(0)} m，中线取了平均`);
    // The side must be across the street: 北/南 rows where it runs within 50° of east–west, 东/西 within 50° of north–south.
    if (main.every((h) => h.off > (50 * Math.PI) / 180)) errors.push(`${at(r)}：侧「${r.侧}」，但${road}在这里是${axis === 'x' ? '南北' : '东西'}走向（该用${axis === 'x' ? '东/西' : '北/南'}，x从/x到 换成 ${axis === 'x' ? 'y' : 'x'}）`);
  }
  if (outside.length) hints.push(`${outside.length} 行伸出 ${cell} 格，最远 ${Math.max(...outside).toFixed(0)} m（记到格外的下一个路口可以，和邻格的表接上）`);
  if (errors.length) return { table, errors, hints };

  // ----- on the compact map: lengths, and where a 楼 row's house would go -----
  // (While a build runs, or the three files are from different builds (T45), the compact map can't be read against
  // this table: only these hints are left out, the table's own checks above stand, and no error; the one writing the
  // table needn't wait for the build.)
  const mismatch = dataMismatch(m);
  if (mismatch) {
    return { table, errors, hints, skipped: { n: rows.length, why: /生成在跑/.test(mismatch) ? '缩小版在生成' : '缩小版和变形、core 不是同一次生成的' } };
  }
  // (A check already made on this map, `rep`, is used and handed back, so check.mjs doesn't check each table twice, T49.)
  const rep = given ?? checkTable(m, core, cell, road, { table });
  if (rep.error) { errors.push(rep.error); return withRep({ table, errors, hints }, rep); }
  const byLine = new Map(rows.map((r) => [r.line, r]));
  const others = m.roads.filter((q) => !q.u).map((q) => {
    const xs = q.p.filter((_, i) => i % 2 === 0), ys = q.p.filter((_, i) => i % 2 === 1);
    return { q, box: [Math.min(...xs) - q.w, Math.min(...ys) - q.w, Math.max(...xs) + q.w, Math.max(...ys) + q.w] };
  });
  const marks = m.buildings.filter((b) => b.lm || b.n != null).map((b) => ({ b, P: unflat(b.p) }));
  for (const res of rep.results) {
    const r = byLine.get(res.line);
    if (!r) continue; // (a fixture row)
    if (res.miniLen < 0.5) hints.push(`${at(r)}：缩小版里只有 ${res.miniLen} m，几乎挤没了`);
    else if (r.沿街 === '店开' && res.miniLen < 2.5) hints.push(`${at(r)}：缩小版里只有 ${res.miniLen} m，不到店面最短的 2.5 m，开不了店`);
    if (r.类 !== '楼' || !res.geo) continue;
    const { F, u0, u1, back } = res.geo;
    const storeys = Math.max(1, +r.层数 || 1), depth = [5.5, 5.5, 7, 8.5, 10][Math.min(storeys, 4)] + (r.朝向 === '山墙朝街' ? 1.5 : 0);
    const w0 = F.w0 + Math.max(back ?? 0, 0.2);
    let onRoad = null, onMark = null;
    for (let u = u0 + 0.3; u <= u1 - 0.3; u += 1) for (let w = w0 + 0.3; w <= w0 + depth; w += 1) {
      const [x, y] = F.at(u, w);
      if (!onRoad) for (const { q, box: bb } of others) {
        if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) continue;
        let hit = false;
        for (let i = 0; i + 3 < q.p.length && !hit; i += 2) hit = closestOnSegment(x, y, ...q.p.slice(i, i + 4))[2] < q.w / 2 - 0.3;
        if (hit) { onRoad = m.names[q.n] || `无名路（${q.w} m）`; break; }
      }
      if (!onMark) for (const { b, P } of marks) if (pointInRing([x, y], P)) { onMark = b.n != null ? m.names[b.n] : '地标楼'; break; }
    }
    if (onRoad) hints.push(`${at(r)}：照表盖的楼（退后 ${back ?? 0} m、进深约 ${depth} m）会压到${onRoad}的车行道`);
    if (onMark) hints.push(`${at(r)}：照表盖的楼会撞到${onMark}`);
  }
  return withRep({ table, errors, hints }, rep);
}
