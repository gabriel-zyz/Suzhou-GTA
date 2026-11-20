// 单行名单 (新口径 11-16, ISSUES T57; 口径改法 方案 B): the one-way stretches as the panoramas show them, by 路面表 row,
// and the check of the compact map's ways against them. A road fact: checked hard on every street, landmark or not.
// First drawn 11-16 from the 路面表 notes (车道数 0 rows; 「单行…往X」 as build-mini.mjs reads them, and the notes put
// otherwise read by hand, marked). A street found one-way later goes in here with its row, whatever the table says.
// Check-only (buildStamp.mjs CHECK_ONLY): build-mini sets the ways' `o` from the tables, not from this list — but for a
// `twoWay` row, which it reads from the list's own file, oneWayList.mjs (red7 批四).

import { ONE_WAYS } from './oneWayList.mjs';
import { arcAt, roadAt, roadTableParts } from './roadCheck.mjs';
import { LAYERS, roadTableFile } from './roadTable.mjs';

export { ONE_WAYS };

/** Compass unit vectors (the compact map: +x east, +y north). */
const COMPASS = { 东: [1, 0], 西: [-1, 0], 北: [0, 1], 南: [0, -1] };
/** Of a row's looks, more than this share wrong is 不对 (roadCheck.mjs SLACK). */
const SLACK = 0.25;

/**
 * The list's rows (of `cell` and `road` when given; `list` for the selftests) checked on map `m`: each look along the
 * row (every 2 m, 2 m in from its ends) takes the street's way nearest abeam (roadCheck.mjs roadAt) and asks it to run
 * the row's way: one-way (`o`), and its direction × o within 70° of `dir`. [{ cell, road, from, to, dir, 层, game,
 * looks, wrong, key }] for the rows more than SLACK wrong; rows the map has no look for are wrong too.
 */
export function checkOneWays(m, core, { cell = null, road = null, list = ONE_WAYS } = {}) {
  const out = [], parts = new Map(), G = new Map();
  for (const e of list) {
    if ((cell && e.cell !== cell) || (road && e.road !== road)) continue;
    const tk = `${e.cell}-${e.road}`;
    if (!parts.has(tk)) parts.set(tk, roadTableParts(core, e.road, roadTableFile(e.cell, e.road)));
    const T = parts.get(tk);
    const lo = Math.min(e.from, e.to), hi = Math.max(e.from, e.to);
    const part = T.error ? null : T.parts.find((p) => p.rows.some((r) => +r.x从 === e.from && +r.x到 === e.to)) ?? T.parts[0];
    const key = `单行|${e.from}|${e.to}|${e.层 ?? ''}`;
    if (!part) { out.push({ ...e, game: T.error ?? '读不了路面表', looks: 0, wrong: 0, key }); continue; }
    const lv = LAYERS[e.层] ?? null, gk = `${tk}|${part.axis}|${part.mixed}|${lv}`;
    if (!G.has(gk)) G.set(gk, roadAt(m, core, e.road, part.axis, { along: part.mixed, cell: e.cell, ...(lv ? { level: lv } : { sunk: true }) }));
    const g = G.get(gk);
    if (g.error) { out.push({ ...e, game: g.error, looks: 0, wrong: 0, key }); continue; }
    const ts = [];
    if (hi - lo <= 4) ts.push((lo + hi) / 2);
    else for (let t = lo + 2; t <= hi - 2 + 1e-6; t += 2) ts.push(t);
    const [cx, cy] = COMPASS[e.dir], seen = new Map();
    let looks = 0, wrong = 0;
    for (const t of ts) {
      const L = g.look(t);
      if (!L) continue;
      looks++;
      const w = L.W[0], r = w.r, { dx, dy } = arcAt(r.p, w.px, w.py);
      const ok = e.carFree ? r.k >= 3 : e.twoWay ? r.k <= 2 && !r.o : !!r.o && (dx * cx + dy * cy) * r.o > Math.cos((70 * Math.PI) / 180);
      if (!ok) wrong++;
      const what = e.carFree ? (r.k >= 3 ? '不走车' : `走车（k${r.k}，应${e.carFree}）`) : e.twoWay && (r.k > 2 || r.o) ? (r.k > 2 ? `不走车（k${r.k}，应${e.twoWay}）` : `单行（应${e.twoWay}）`) : !r.o ? '双行' : ok ? `单行往${e.dir}` : `单行往${Object.entries(COMPASS).reduce((p, [k, [ux, uy]]) => ((dx * ux + dy * uy) * r.o > p[1] ? [k, (dx * ux + dy * uy) * r.o] : p), ['?', -2])[0]}`;
      const k = `#${m.roads.indexOf(r)} ${what}`;
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    if (!looks || wrong / looks > SLACK) out.push({ ...e, game: looks ? [...seen].map(([k, n]) => `${k} ${n}/${looks}`).join('、') : '这段游戏里找不到这条路', looks, wrong, key });
  }
  return out;
}
