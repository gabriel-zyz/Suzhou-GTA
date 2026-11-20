// 单行名单 (新口径 11-16, ISSUES T57; 口径改法 方案 B): the one-way stretches as the panoramas show them, by 路面表 row,
// and the check of the compact map's ways against them. A road fact: checked hard on every street, landmark or not.
// First drawn 11-16 from the 路面表 notes (车道数 0 rows; 「单行…往X」 as build-mini.mjs reads them, and the notes put
// otherwise read by hand, marked). A street found one-way later goes in here with its row, whatever the table says.
// Check-only (buildStamp.mjs CHECK_ONLY): build-mini sets the ways' `o` from the tables, not from this list.

import { arcAt, roadAt, roadTableParts } from './roadCheck.mjs';
import { LAYERS, roadTableFile } from './roadTable.mjs';

/**
 * { cell, road, from, to (the row's x从 x到), dir: the way cars go, 层?, carFree? }. carFree (why, e.g. 「限时禁行，按步行街做」):
 * one-way in the panorama but closed to cars by a timed sign, made a pedestrian street in the game — checked the other way
 * round: the game's way there must carry no cars (k ≥ 3), else wrong (r7 批三).
 */
export const ONE_WAYS = [
  { cell: 'C6', road: '花街巷', from: -560, to: -590, dir: '东' }, // 表头：车只能由西往东开
  { cell: 'C6', road: '花街巷', from: -590, to: -648, dir: '东' }, // 表头：车只能由西往东开
  { cell: 'C6', road: '花街巷', from: -648, to: -690, dir: '东' }, // 表头：车只能由西往东开
  { cell: 'C6', road: '花街巷', from: -690, to: -752, dir: '东' }, // 表头：车只能由西往东开
  { cell: 'C6', road: '花街巷', from: -752, to: -766, dir: '东' }, // 表头：车只能由西往东开
  { cell: 'C6', road: '西美巷', from: -410, to: -453, dir: '南' }, // 表头：只许从干将西路往南开
  { cell: 'C6', road: '西美巷', from: -453, to: -508, dir: '南' }, // 表头：只许从干将西路往南开
  { cell: 'C6', road: '西美巷', from: -508, to: -521, dir: '南' }, // 表头：只许从干将西路往南开
  { cell: 'C6', road: '西美巷', from: -521, to: -550, dir: '南' }, // 表头：只许从干将西路往南开
  { cell: 'D3', road: '皮市街', from: 950, to: 1347, dir: '南' }, // 行（单行…往X）
  { cell: 'D3', road: '皮市街', from: 1347, to: 1362, dir: '南' }, // 行（单行…往X）
  { cell: 'D3', road: '皮市街', from: 1362, to: 1371, dir: '南' }, // 行（单行…往X）
  { cell: 'D4', road: '皮市街', from: 636, to: 918, dir: '南' }, // 行（单行…往X）
  { cell: 'D4', road: '皮市街', from: 918, to: 950, dir: '南' }, // 表头（单行…往X）
  { cell: 'D5', road: '九胜巷', from: -290, to: -270, dir: '西' }, // 表头：箭头都朝西
  { cell: 'D5', road: '九胜巷', from: -270, to: -214, dir: '西' }, // 表头：箭头都朝西
  { cell: 'D5', road: '九胜巷', from: -214, to: -204, dir: '西' }, // 表头：箭头都朝西
  { cell: 'D5', road: '九胜巷', from: -204, to: -142, dir: '西' }, // 表头：箭头都朝西
  { cell: 'D5', road: '九胜巷', from: -142, to: -94, dir: '西' }, // 表头：箭头都朝西
  { cell: 'D5', road: '塔倪巷', from: -94, to: -125, dir: '西' }, // 表头（单行…往X）
  { cell: 'D5', road: '塔倪巷', from: -125, to: -175, dir: '西' }, // 表头（单行…往X）
  { cell: 'D5', road: '塔倪巷', from: -175, to: -208, dir: '西' }, // 表头（单行…往X）
  { cell: 'D5', road: '塔倪巷', from: -208, to: -250, dir: '西' }, // 表头（单行…往X）
  { cell: 'D5', road: '塔倪巷', from: -250, to: -266, dir: '西' }, // 表头（单行…往X）
  { cell: 'D5', road: '塔倪巷', from: -266, to: -279, dir: '西' }, // 表头（单行…往X）
  { cell: 'D5', road: '平安坊', from: 169, to: 178, dir: '南' }, // 表头：由北往南的单行道
  { cell: 'D5', road: '平安坊', from: 178, to: 216, dir: '南' }, // 表头：由北往南的单行道
  { cell: 'D5', road: '平安坊', from: 216, to: 229, dir: '南' }, // 表头：由北往南的单行道
  { cell: 'D5', road: '平安坊', from: 229, to: 340, dir: '南' }, // 表头：由北往南的单行道
  { cell: 'D5', road: '平安坊', from: 340, to: 351, dir: '南' }, // 表头：由北往南的单行道
  { cell: 'D5', road: '施相公弄', from: 186, to: 200, dir: '北' }, // 表头：单行向北
  { cell: 'D5', road: '施相公弄', from: 200, to: 216, dir: '北' }, // 表头：单行向北
  { cell: 'D5', road: '施相公弄', from: 216, to: 262, dir: '北' }, // 表头：单行向北
  { cell: 'D5', road: '施相公弄', from: 262, to: 352, dir: '北' }, // 表头：单行向北
  { cell: 'D5', road: '施相公弄', from: 352, to: 367, dir: '北' }, // 表头：单行向北
  { cell: 'D6', road: '三山街', from: -462, to: -386, dir: '北' }, // 行（单行…往X）
  { cell: 'E4', road: '皮市街', from: 478, to: 492, dir: '南' }, // 行（单行…往X）
  { cell: 'E4', road: '皮市街', from: 492, to: 636, dir: '南' }, // 行（单行…往X）
  { cell: 'E5', road: '乔司空巷', from: 0, to: 37, dir: '西' }, // 行：往西单行
  { cell: 'E5', road: '大儒巷', from: 477, to: 500, dir: '西' }, // 表头：往西出口单行
  // (限时禁行，按步行街做: the panorama's one-way south with a 「禁止机动车通行 8:00–23:00」 sign at 富仁坊巷 (R37); the game
  // keeps it car-free as the sign says (用户 11-20), and the check asks for that instead: no car way there.)
  { cell: 'E5', road: '宫巷', from: -10, to: 76, dir: '南', carFree: '限时禁行，按步行街做' }, // 行（只准往南），限时禁行
  { cell: 'E5', road: '蔡汇河头', from: 306, to: 345, dir: '西' }, // 行：单行朝西
  { cell: 'E5', road: '蔡汇河头', from: 345, to: 415, dir: '西' }, // 行：单行朝西
  { cell: 'E6', road: '公园路', from: -210, to: -192, dir: '北' }, // 行（单行…往X）
  { cell: 'E6', road: '公园路', from: -192, to: -181, dir: '北' }, // 行（单行…往X）
  { cell: 'E6', road: '阔巷', from: -125, to: -95, dir: '南' }, // 行（单行…往X）
  { cell: 'F5', road: '丁家巷', from: -50, to: -10, dir: '北' }, // 行（单行…往X）
  { cell: 'F5', road: '丁家巷', from: -10, to: 6, dir: '北' }, // 表头（单行…往X）
  { cell: 'F5', road: '临顿路', from: -50, to: -28, dir: '南' }, // 行（单行…往X）
  { cell: 'F5', road: '建新巷', from: 541, to: 600, dir: '西' }, // 行（单行…往X）
  { cell: 'F5', road: '建新巷', from: 600, to: 669, dir: '西' }, // 行（单行…往X）
  { cell: 'F6', road: '丁家巷', from: -107, to: -98, dir: '北' }, // 表头（单行…往X）
  { cell: 'F6', road: '丁家巷', from: -98, to: -50, dir: '北' }, // 行（单行…往X）
  { cell: 'F6', road: '临顿路', from: -50, to: -90, dir: '南' }, // 行（单行…往X）
  { cell: 'F6', road: '临顿路', from: -90, to: -115, dir: '南' }, // 行（单行…往X）
  { cell: 'F6', road: '临顿路', from: -115, to: -164, dir: '南' }, // 行（单行…往X）
  { cell: 'F6', road: '凤凰街', from: -268, to: -165, dir: '北' }, // 行（单行…往X）
  { cell: 'F6', road: '凤凰街', from: -165, to: -140, dir: '北' }, // 行（单行…往X）
  { cell: 'F6', road: '官太尉桥', from: -296, to: -104, dir: '北' }, // 表头（单行…往X）
  { cell: 'F6', road: '官太尉桥', from: -104, to: -91, dir: '北' }, // 表头（单行…往X）
  { cell: 'F6', road: '鹅颈湾', from: 588, to: 605, dir: '东' }, // 表头（单行…往X）
  { cell: 'F6', road: '鹅颈湾', from: 605, to: 686, dir: '东' }, // 行（单行…往X）
  { cell: 'F6', road: '鹅颈湾', from: 686, to: 705, dir: '东' }, // 表头（单行…往X）
  { cell: 'F6', road: '鹅颈湾', from: -164, to: -283, dir: '南' }, // 行（单行…往X）
];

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
      const ok = e.carFree ? r.k >= 3 : !!r.o && (dx * cx + dy * cy) * r.o > Math.cos((70 * Math.PI) / 180);
      if (!ok) wrong++;
      const what = e.carFree ? (r.k >= 3 ? '不走车' : `走车（k${r.k}，应${e.carFree}）`) : !r.o ? '双行' : ok ? `单行往${e.dir}` : `单行往${Object.entries(COMPASS).reduce((p, [k, [ux, uy]]) => ((dx * ux + dy * uy) * r.o > p[1] ? [k, (dx * ux + dy * uy) * r.o] : p), ['?', -2])[0]}`;
      const k = `#${m.roads.indexOf(r)} ${what}`;
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    if (!looks || wrong / looks > SLACK) out.push({ ...e, game: looks ? [...seen].map(([k, n]) => `${k} ${n}/${looks}`).join('、') : '这段游戏里找不到这条路', looks, wrong, key });
  }
  return out;
}
