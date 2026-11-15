// 转角冲突 (T47): one house on the compact map that two 现实表s' 楼 rows both stand over — a corner house written down
// by both streets' tables in one cell, or a house at a cell's edge in both cells' tables of one street — with the two
// rows saying different things about it (层数, 屋顶; 墙, 檐 and 沿街 only between rows facing one wall of it, sameFace: each
// wall has its own row's, B151). The build can only build it one way (the row that
// built it, b.tr), so the other table's row can never be right; a person looking at the panorama settles which.
//
//   tableConflicts(m, reps)  -> [{ i, at: [x, y], cell, a: { cell, road, line, vals }, b: { … }, diffs: ['层数', …] }]
//
// reps: Map('<cell>-<road>' → frontageCheck.mjs checkTable's report on m). A row's houses are its own (res.buildings)
// and the ones it stands over that another row built (res.shares: another street's corner house, or this street's built
// by the next cell's table). Rows of one table aren't compared (a bend's two sides). Printed by build-mini's end and
// scripts/table-conflicts.mjs; nothing fails on it.

import { checkedBuildings } from './frontageCheck.mjs';
import { eaveBits, FACE_WALLS, readFrontageTable } from './frontageTable.mjs';

export const CONFLICT_FIELDS = ['层数', '屋顶', '墙', '檐', '沿街'];
/** The fields a house has wall by wall (沿街 by its fronts, 墙 and 檐 by b.fw, B151): two rows on two walls can differ. */
const FACE_FIELDS = ['墙', '檐', '沿街'];

/** A church's body or tower (STYLE.CIVIC with a church look, frontageCheck's LOOK 10–13). */
const isChurch = (b) => b?.s === 9 && b.lm >= 10 && b.lm <= 13;

/** Whether two rows' values of a field differ (both written). */
function differs(k, p, q) {
  if (!p || !q) return false;
  if (k === '层数') return +p !== +q;
  if (k === '檐') { const a = eaveBits(p), b = eaveBits(q); return a == null || b == null ? p !== q : a !== b; }
  return p !== q;
}

/**
 * Whether two rows look at one wall of a house: their frames' +w (out from the street to the houses) within 45°.
 * (The normals, not u, whose sign is either way.) Without a frame either way, taken as one wall.
 */
export function sameFace(F, G) {
  if (!F || !G) return true;
  return -F.uy * -G.uy + F.ux * G.ux > Math.SQRT1_2;
}

export function tableConflicts(m, reps) {
  const B = checkedBuildings(m);
  /** House index → the 楼 rows over it: { key, cell, road, line, row, own }. */
  const over = new Map();
  for (const [key, rep] of reps) {
    if (key.endsWith('-路面') || !rep?.results || !rep.table) continue;
    let rows;
    try { rows = readFrontageTable(rep.table).rows; } catch { continue; }
    const byLine = new Map(rows.map((r) => [r.line, r]));
    for (const x of rep.results) {
      const row = byLine.get(x.line);
      if (!row || row.类 !== '楼') continue;
      const shares = x.shares ?? new Set();
      for (const i of new Set([...x.buildings.map((d) => d.i), ...shares])) {
        if (!over.has(i)) over.set(i, []);
        over.get(i).push({ key, cell: rep.cell, road: rep.road, line: x.line, row, own: !shares.has(i), F: x.geo?.F });
      }
    }
  }
  const out = [];
  // (One wall of a corner house two rows judge — its face toward their street, res.faces, settleFaces — written down
  // differently: rows of one table too, the wall drawn one way; 人民路 D6 西44/45 on 宜多宾巷's corner house, B151.)
  {
    const walls = new Map();
    for (const [key, rep] of reps) {
      if (key.endsWith('-路面') || !rep?.results) continue;
      for (const x of rep.results) for (const [i, e, code, ev] of x.faces ?? []) {
        const k = `${i}:${e}`;
        if (!walls.has(k)) walls.set(k, []);
        walls.get(k).push({ cell: rep.cell, road: rep.road, line: x.line, 侧: x.侧, code, ev });
      }
    }
    const B0 = checkedBuildings(m);
    for (const [k, list] of walls) for (let p = 0; p < list.length; p++) for (let q = p + 1; q < list.length; q++) {
      const A = list[p], C = list[q], diffs = [...(A.code !== C.code ? ['墙'] : []), ...(A.ev !== C.ev ? ['檐'] : [])];
      if (!diffs.length) continue;
      const i = +k.split(':')[0], b = B0[i];
      let cx = 0, cy = 0;
      if (b) { for (let t = 0; t < b.p.length; t += 2) { cx += b.p[t]; cy += b.p[t + 1]; } cx /= b.p.length / 2; cy /= b.p.length / 2; }
      const vals = (e) => ({ 墙: FACE_WALLS[e.code - 1] ?? '', 檐: e.ev < 0 ? '' : e.ev ? ['底层', '每层', '顶'].filter((_, t) => e.ev & (1 << t)).join('、') : '无' });
      out.push({ i, at: [Math.round(cx * 10) / 10, Math.round(cy * 10) / 10], cell: A.cell, built: b?.tr ?? null, face: +k.split(':')[1], a: { cell: A.cell, road: A.road, line: A.line, 侧: A.侧, vals: vals(A) }, b: { cell: C.cell, road: C.road, line: C.line, 侧: C.侧, vals: vals(C) }, diffs });
    }
  }
  for (const [i, list] of over) {
    if (new Set(list.map((e) => e.key)).size < 2) continue;
    const b = B[i];
    // (The row that built it first, b.tr '<road>:<line>'; then the ones that judge it as theirs.)
    const rank = (e) => (b?.tr === `${e.road}:${e.line}` ? 0 : e.own ? 1 : 2);
    list.sort((p, q) => rank(p) - rank(q));
    let cx = 0, cy = 0;
    if (b) { for (let k = 0; k < b.p.length; k += 2) { cx += b.p[k]; cy += b.p[k + 1]; } cx /= b.p.length / 2; cy /= b.p.length / 2; }
    const seen = new Set();
    for (let p = 0; p < list.length; p++) for (let q = p + 1; q < list.length; q++) {
      const A = list[p], C = list[q];
      if (A.key === C.key) continue;
      const pair = `${A.key}:${A.line}|${C.key}:${C.line}`;
      if (seen.has(pair)) continue;
      seen.add(pair);
      // (沿街 only between rows facing one wall: a corner house shops on one street and shows a gable or a yard wall to
      // the other, D6 9 places, F1 8, T47. 墙 and 檐 the same: each wall of it has its own row's, b.fw, B151.)
      // (层数 not between a church's gable row and its side row: the gable row counts its tower, the side row the nave,
      // as checkTable does, towerStoreys; 宫巷 东17's four with the tower, 莲目巷 北8's two, B152.)
      const churchSides = isChurch(b) && (A.row.朝向 === '山墙朝街') !== (C.row.朝向 === '山墙朝街');
      const diffs = CONFLICT_FIELDS.filter((k) => (!FACE_FIELDS.includes(k) || sameFace(A.F, C.F)) && !(k === '层数' && churchSides) && differs(k, A.row[k], C.row[k]));
      if (!diffs.length) continue;
      const vals = (e) => Object.fromEntries(CONFLICT_FIELDS.map((k) => [k, e.row[k] ?? '']));
      out.push({ i, at: [Math.round(cx * 10) / 10, Math.round(cy * 10) / 10], cell: A.cell, built: b?.tr ?? null, a: { cell: A.cell, road: A.road, line: A.line, 侧: A.row.侧, vals: vals(A) }, b: { cell: C.cell, road: C.road, line: C.line, 侧: C.row.侧, vals: vals(C) }, diffs });
    }
  }
  out.sort((p, q) => p.cell.localeCompare(q.cell) || p.a.road.localeCompare(q.a.road) || p.a.line - q.a.line);
  return out;
}

/** One line for a conflict. */
export function conflictLine(c) {
  const side = (e) => `${e.cell}-${e.road} 第 ${e.line} 行（${e.侧}）`;
  return `${c.cell} 楼 #${c.i} (${c.at.join(',')})：${side(c.a)} 和 ${side(c.b)} 不一样：${c.diffs.map((k) => `${k}「${c.a.vals[k]}」/「${c.b.vals[k]}」`).join('、')}${c.built ? `（游戏照 ${c.built.replace(':', ' 第 ')} 行盖）` : ''}`;
}
