// 路面表 (sweep-plan 第 9 步, 11-11): a street's carriageway as the panorama has it, docs/sweep/<cell>-<road>-路面.tsv,
// written by someone looking only at the panoramas (docs/sweep/roles/记路面表.md), read for the lint (roadLint.mjs) and
// the check against the compact map (roadCheck.mjs). The same axis as the street's 现实表: an east–west street's x从/x到
// are x, a north–south one's y (real-map metres, data/suzhou-core.json). UTF-8, tab-separated, '#' lines comments, the
// first other line the header
//   类 x从 x到 侧 车道数 中线 边线 机非分隔 停车格 路面 铺法 行道树 路灯 依据 说明
// Comments: '# 年份: 2022' the panoramas' year (as a 现实表's); '# 走向: 东西' or '南北' (else taken from the real map).
// An L-shaped street, or a lane with a branch (T46): a column 走向 (东西/南北, may be left out of the header) gives a row
// its own axis, empty the table's; the rows of each axis run end to end on their own, as a 现实表's 侧 北/南 and 东/西
// rows do (splitByAxis).
//
// 类 段: a stretch of the street, the rows end to end along it from one end of the table to the other (no gaps, no
// overlaps), each with all of 车道数..路灯 (铺法 may be empty). The point rows (类 斑马线 黄网格 导向箭头 公交港湾线 减速带
// 电线杆) are one place each, x从 = x到, apart from the run of 段 rows like a 现实表's fixture rows; 电线杆 may be a run,
// x从..x到. 侧 only for the point rows, where it matters (a bus bay's lines, poles down one side), else empty.
// 类 无资料: a stretch with no panorama to go by (as a 现实表's), x从..x到 with 依据 and 说明 only; it counts in the run
// of 段 rows and isn't checked.
// 类 见邻格 (用户 11-15): a stretch written down in the next cell's table of the same street (a dual carriageway's two
// halves in one table there, F5-干将东路 926..1000 in F6's), x从..x到 with 依据 the cell (F6) and 说明; it counts in the
// run of 段 rows, isn't checked here and isn't 无资料 either. The lint (roadLint.mjs) has the cell's table cover it with
// 段/无资料 rows of its own.
// 层 (乐桥, 用户 11-15): where a street runs at two levels — 干将路 down its cutting under 人民路 and the service roads up
// on the ground beside it — a column 层 (地面/下穿, after 走向; may be left out of the header) says which a row is of. Each
// 层's rows run end to end on their own; rows of different 层 may lie over each other, rows of one may not. The check
// looks at the game's ways of that level only (下穿: the cutting's, RoadData u; 地面: the others); empty, at both, the
// nearest (as before).

import { readFileSync } from 'node:fs';
import { ROOT } from './baiduPano.mjs';

export const SEGMENT = '段';
export const NO_DATA = '无资料';
export const ELSEWHERE = '见邻格';
/** A row's 层 → which of the game's ways it is checked on ('' both). */
export const LAYERS = { 地面: 'ground', 下穿: 'sunk' };
/** A cell's name, as in 依据 of a 见邻格 row. */
export const CELL_RE = /^[A-H][1-9]$/;
export const POINTS = ['斑马线', '黄网格', '导向箭头', '公交港湾线', '减速带', '电线杆'];
/** Point rows that may run x从..x到 (a row of poles). */
export const POINT_RUNS = ['电线杆'];
export const COLS = ['类', 'x从', 'x到', '侧', '车道数', '中线', '边线', '机非分隔', '停车格', '路面', '铺法', '行道树', '路灯', '依据', '说明', '走向', '层'];
/** The columns a table must have in its header (走向, 层 may be left out). */
export const REQUIRED = COLS.slice(0, 13);
/** A row's 走向 → its axis. */
export const ROW_AXIS = { 东西: 'x', 南北: 'y' };
/** A 段 row's columns, each with its values (车道数: an integer 0–6, motor lanes each way; 0 one-way or a lane not split by direction). */
export const VALUES = {
  // (白虚: a white dashed line down the middle, lanes the same way or a lane not split by direction, R66.)
  中线: ['无', '单黄虚', '单黄实', '双黄实', '黄虚实', '白虚', '护栏', '花箱护栏', '绿化带'],
  边线: ['无', '白实', '黄实'],
  机非分隔: ['无', '划线', '护栏', '绿化带'],
  停车格: ['无', '北', '南', '东', '西', '两侧'],
  路面: ['沥青', '砖', '石板', '弹石', '水泥'],
  铺法: ['', '人字纹', '横排错缝', '顺排', '老砖'],
  路灯: ['普通', '宫灯', '灯笼', '无'],
};
export const TREES = ['无', '法桐', '香樟', '银杏', '杂树'];
/** 行道树: one kind for both sides, or '北法桐南无' (东/西 on a north–south street). */
export function parseTrees(v) {
  if (TREES.includes(v)) return { both: v };
  const m = v.match(new RegExp(`^([北南东西])(${TREES.join('|')})([北南东西])(${TREES.join('|')})$`));
  if (!m || m[1] === m[3]) return null;
  return { [m[1]]: m[2], [m[3]]: m[4] };
}
/** The sides on each axis: [the side +1 off the middle line (north, east), the side −1]. */
export const AXIS_SIDES = { x: ['北', '南'], y: ['东', '西'] };

export const roadTableFile = (cell, road) => `${ROOT}/docs/sweep/${cell}-${road}-路面.tsv`;

/** '# 走向: 东西' → 'x', '南北' → 'y', or null. */
export function tableAxis(text) {
  const m = text.match(/^#.*走向[:：]\s*(东西|南北)/m);
  return m ? (m[1] === '东西' ? 'x' : 'y') : null;
}

/** { rows (段), nodata (无资料), elsewhere (见邻格), points, axis (from the comment, or null), errors } — the rows { line, 类, x从, ... } as strings. */
export function readRoadTable(file) {
  const text = readFileSync(file, 'utf8');
  let header = null;
  const rows = [], errors = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim() || line.startsWith('#')) return;
    const cells = line.split('\t').map((c) => c.trim());
    if (!header) { header = cells; return; }
    const r = { line: i + 1 };
    COLS.forEach((c) => { const k = header.indexOf(c); r[c] = k >= 0 ? cells[k] ?? '' : ''; });
    rows.push(r);
  });
  if (!header) errors.push('表是空的');
  else for (const c of REQUIRED) if (!header.includes(c)) errors.push(`表头缺「${c}」`);
  for (const r of rows) {
    if (r.走向 && !ROW_AXIS[r.走向]) errors.push(`第 ${r.line} 行：走向「${r.走向}」不是 东西/南北（空着照表头）`);
    if (r.层 && !LAYERS[r.层]) errors.push(`第 ${r.line} 行：层「${r.层}」不是 地面/下穿（空着是不分层）`);
    if (r.类 !== SEGMENT && r.类 !== NO_DATA && r.类 !== ELSEWHERE && !POINTS.includes(r.类)) errors.push(`第 ${r.line} 行：类「${r.类}」不是 ${SEGMENT}/${NO_DATA}/${ELSEWHERE}/${POINTS.join('/')}`);
    if (!Number.isFinite(+r.x从) || !Number.isFinite(+r.x到) || r.x从 === '' || r.x到 === '') errors.push(`第 ${r.line} 行：x从/x到 不是数`);
  }
  const other = new Set([SEGMENT, NO_DATA, ELSEWHERE]);
  return { rows: rows.filter((r) => r.类 === SEGMENT), nodata: rows.filter((r) => r.类 === NO_DATA), elsewhere: rows.filter((r) => r.类 === ELSEWHERE), points: rows.filter((r) => !other.has(r.类)), axis: tableAxis(text), errors };
}

/**
 * A read table's rows by axis (T46): [{ axis, rows, nodata, points }], the table's own axis first; a row's 走向 puts it
 * on that axis. `mixed` on each part when the table has more than one: the street is then looked along each leg only
 * (roadCheck.mjs roadAt's `along`).
 */
export function splitByAxis(read, axis) {
  const empty = (a) => ({ axis: a, rows: [], nodata: [], elsewhere: [], points: [] });
  const parts = new Map([[axis, empty(axis)]]);
  for (const k of ['rows', 'nodata', 'elsewhere', 'points']) for (const r of read[k] ?? []) {
    const a = ROW_AXIS[r.走向] ?? axis;
    if (!parts.has(a)) parts.set(a, empty(a));
    parts.get(a)[k].push(r);
  }
  const out = [...parts.values()].filter((p, i) => !i || p.rows.length || p.nodata.length || p.elsewhere.length || p.points.length);
  for (const p of out) p.mixed = out.length > 1;
  return out;
}

// 能盖 (第 9 步第三项, ISSUES R64): the 段 rows go into the road data as stretches along each way, RoadData.sg, flat
// [from, to, 中线, 边线, 路缘] each (SG_STRIDE), from/to metres along the way's points from its first; markings.ts paints
// a stretch by its codes in place of the street's whole-way rule (roadGraph.ts gives each edge its share).
export const SG_STRIDE = 5;
/** 中线 → code (-1: what the table has can't be painted per stretch, 护栏/花箱护栏/绿化带: the way's own). */
export const CENTRE_CODE = { 无: 0, 单黄虚: 1, 单黄实: 2, 双黄实: 3, 黄虚实: 4, 白虚: 5 };
export const CENTRE_NAME = ['无', '单黄虚', '单黄实', '双黄实', '黄虚实', '白虚'];
export const EDGE_CODE = { 无: 0, 白实: 1, 黄实: 2 };
export const EDGE_NAME = ['无', '白实', '黄实'];
/**
 * 路缘 (what is along the kerbs), bits: 1 a non-motor lane painted off along each kerb (机非分隔 划线), 2 parking bays
 * along the kerb right of the way's a→b, 4 along its left (a side with bays has no non-motor lane), 8 the table's 机非分隔
 * is a railing or a belt: the way's own non-motor lane (a stretch can't draw one), the bays still the row's; 16 a 白虚
 * middle line splitting the way one lane each way (车道数 1 or more: a white dashed line says nothing of it by itself,
 * R66; markings.ts paints nothing more for it).
 */
export const KERB = { BIKE: 1, BAYS_RIGHT: 2, BAYS_LEFT: 4, OWN_SPLIT: 8, WHITE_SPLIT: 16 };
/** A 段 row's codes on a way whose right of a→b is the street's +1 side (北/东) when `plusRight`. */
export function stretchCodes(r, axis, plusRight) {
  const c = CENTRE_CODE[r.中线] ?? -1, e = EDGE_CODE[r.边线] ?? 1;
  const [plus] = AXIS_SIDES[axis];
  // (Behind a railing or a belt, OWN_SPLIT: the way's own non-motor lane, its bays still the row's — 景德路's along the
  // service lane beyond the belt, R65.)
  let k = r.机非分隔 === '划线' ? KERB.BIKE : r.机非分隔 === '护栏' || r.机非分隔 === '绿化带' ? KERB.OWN_SPLIT : 0;
  const right = plusRight ? KERB.BAYS_RIGHT : KERB.BAYS_LEFT, left = plusRight ? KERB.BAYS_LEFT : KERB.BAYS_RIGHT;
  if (r.中线 === '白虚' && +r.车道数 >= 1) k |= KERB.WHITE_SPLIT;
  if (r.停车格 === '两侧') k |= KERB.BAYS_RIGHT | KERB.BAYS_LEFT;
  else if (r.停车格 !== '无') k |= r.停车格 === plus ? right : left;
  return [c, e, k];
}
