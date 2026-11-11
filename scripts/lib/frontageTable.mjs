// 现实表 (docs/sweep.md): a street's first row both sides as the panorama has it, docs/sweep/<cell>-<road>.tsv, read
// for frontage-check.mjs (which checks the compact map against it) and build-mini.mjs (which builds the frontage from
// it). UTF-8, tab-separated, '#' lines comments, the first other line the header
//   侧 x从 x到 类 层数 屋顶 朝向 沿街 墙 檐 退后m 依据 说明
// 檐 (B144, may be left out of an older table): a block's grey tiled pent eaves on its street fronts, any of 底层 (one over
// the ground floor) / 每层 (one at every floor line) / 顶 (one round the roof's edge) joined by 、, or 无; empty: not written.
// 侧 北/南 (a north–south street: 东/西, and x从/x到 are then y); x从/x到 real-map metres (data/suzhou-core.json).
// A comment '# 年份: 2022' says which year's panoramas it was written from; a row's 说明 '年 2020' its own year.

import { readFileSync } from 'node:fs';

/**
 * A 现实表's file name in docs/sweep/, <cell>-<road>.tsv: m[1] the cell, m[2] the road. A 路面表 (<cell>-<road>-路面.tsv,
 * roadTable.mjs, sweep-plan 第 9 步) doesn't match: it is no street called 「<road>-路面」 to build a frontage from.
 */
export const FRONTAGE_TABLE_RE = /^([A-H]\d+)-(.+)(?<!-路面)\.tsv$/;
/** A 路面表's file name: m[1] the cell, m[2] the road. */
export const ROAD_TABLE_RE = /^([A-H]\d+)-(.+)-路面\.tsv$/;

/** A stretch with no panorama of today (阊门西街's latest are 2014–15): one row, nothing checked or built (sweep-plan 第 3 步). */
export const NO_DATA = '无资料';
/**
 * The street's things written into the table too (sweep-plan 第 7 步), one row each, x从 = x到 its place: not part of the
 * side's run of rows (no gaps or overlaps with them), built at the kerb on that side as SWEEP_FINDS (FIXTURE_FINDS), and
 * checked to be there. Only the newly swept streets have them.
 */
export const FIXTURES = ['电线杆', '路灯', '指路牌', '信号灯', '公交站', '自行车桩', '岗亭', '消防栓', '桩', '配电箱'];
export const KINDS = ['政府', '楼', '路口', '巷口', '树', '绿篱', '矮墙', '漏窗墙', '月洞门墙', '围挡', '停车场', '空地', '桥', '河岸', NO_DATA, ...FIXTURES];
/** What build-mini puts down for a fixture row: [SWEEP_FINDS kind, options]; null: the game lays it out itself (bus stops). */
export const FIXTURE_FINDS = {
  电线杆: ['pole', {}], 路灯: ['tallLamp', {}], 指路牌: ['guide', {}], 信号灯: ['signArm', { n: 1, reach: 4 }], 公交站: null,
  自行车桩: ['dock', {}], 岗亭: ['booth', { len: 1.8 }], 消防栓: ['hydrant', {}], 桩: ['bollards', {}], 配电箱: ['cabinet', {}],
};
export const COLS = ['侧', 'x从', 'x到', '类', '层数', '屋顶', '朝向', '沿街', '墙', '檐', '退后m', '依据', '说明'];
/** The 檐 column's parts (B144) and their bits in a house's ev. */
export const EAVES = { 底层: 1, 每层: 2, 顶: 4 };
/** A 檐 cell's bits: 0 for 无, null for something it can't read. */
export function eaveBits(v) {
  if (v === '无') return 0;
  let bits = 0;
  for (const p of v.split('、')) { if (!(p in EAVES)) return null; bits |= EAVES[p]; }
  return bits;
}
/** Side → [the axis x从/x到 run along, which way off the street's middle line]. */
export const SIDES = { 北: ['x', 1], 南: ['x', -1], 东: ['y', 1], 西: ['y', -1] };
/** How far off its street's real middle line a row's real points are taken. */
export const OFF = 14;

/**
 * Which year's panoramas a table was written from: a comment line '# 年份: 2022' in it (grid-sweep.mjs both takes the
 * capture nearest it, sweep-plan 第 7 步), or null.
 */
export function tableYear(file) {
  const m = readFileSync(file, 'utf8').match(/^#.*年份[:：]\s*((?:19|20)\d\d)/m);
  return m ? +m[1] : null;
}
/** A row's own year, written in its 说明 as '年 2020' (that stretch looked at in another year's panoramas), or null. */
export const rowYear = (r) => { const m = (r.说明 ?? '').match(/(?:^|[\s；;，,（(])年\s?((?:19|20)\d\d)(?!\d|-)/); return m ? +m[1] : null; };

/** The table's rows ({ line, 侧, x从, ... } as strings), its fixture rows apart, and what is wrong with it (an empty list when it reads). */
export function readFrontageTable(file) {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  let header = null;
  const rows = [], errors = [];
  lines.forEach((line, i) => {
    if (!line.trim() || line.startsWith('#')) return;
    const cells = line.split('\t').map((c) => c.trim());
    if (!header) { header = cells; return; }
    const r = { line: i + 1 };
    COLS.forEach((c) => { const k = header.indexOf(c); r[c] = k >= 0 ? cells[k] ?? '' : ''; });
    rows.push(r);
  });
  if (!header) errors.push('表是空的');
  else for (const c of COLS.slice(0, 4)) if (!header.includes(c)) errors.push(`表头缺「${c}」`);
  for (const r of rows) {
    if (!SIDES[r.侧]) errors.push(`第 ${r.line} 行：侧「${r.侧}」不是 北/南/东/西`);
    if (!KINDS.includes(r.类)) errors.push(`第 ${r.line} 行：类「${r.类}」不认识`);
    if (!Number.isFinite(+r.x从) || !Number.isFinite(+r.x到) || r.x从 === '' || r.x到 === '') errors.push(`第 ${r.line} 行：x从/x到 不是数`);
  }
  return { rows: rows.filter((r) => !FIXTURES.includes(r.类)), fixtures: rows.filter((r) => FIXTURES.includes(r.类)), errors };
}

/**
 * The real street's middle line (the mean of its carriageways) from the real map's roads of that name; where lines of
 * different classes run side by side, only the main one's (lowest k): 廖家巷's old lane 10–20 m west of the new road
 * had pulled the middle line 10 m west (sweep-plan 第 3 步). A dual carriageway's two lines share their class.
 * { segs, realMid(axis, t), realPoint(axis, side, t) } — a row's real point is OFF metres off it on its side.
 * null when the real map has no such road.
 */
export function realStreet(core, road) {
  const segs = [];
  for (const r of core.roads) {
    if (core.names[r.n] !== road) continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) segs.push(Object.assign(r.p.slice(i, i + 4), { k: r.k }));
  }
  if (!segs.length) return null;
  /** The middle line's other coordinate at t along the axis ('x': y at x). */
  const realMid = (axis, t) => {
    const A = axis === 'x' ? 0 : 1, B = 1 - A, hits = [];
    for (const s of segs) {
      const a = s[A], b = s[2 + A];
      if ((t - a) * (t - b) > 0 || a === b) continue;
      hits.push({ v: s[B] + ((s[2 + B] - s[B]) * (t - a)) / (b - a), k: s.k });
    }
    if (hits.length) {
      const k = Math.min(...hits.map((h) => h.k)), main = hits.filter((h) => h.k === k);
      return main.reduce((p, q) => p + q.v, 0) / main.length;
    }
    // Past an end: the nearest end's.
    let best = null;
    for (const s of segs) for (const k of [0, 2]) if (!best || Math.abs(s[k + A] - t) < best.d) best = { d: Math.abs(s[k + A] - t), v: s[k + B] };
    return best.v;
  };
  const realPoint = (axis, side, t) => (axis === 'x' ? [t, realMid('x', t) + side * OFF] : [realMid('y', t) + side * OFF, t]);
  return { segs, realMid, realPoint };
}

/**
 * How much of a row's length (u0..u1 on its frame F, F.uw and F.w0 as frontage-check's) the segments [x0, y0, x1, y1]
 * cover, 0..1: the stretches of them within the row's band (w from 3 m in front of the pavement's back to w1 behind it).
 * A wall, a hedge or a hoarding row wants half of it at least (B3 spot-check 11-10: two short bits of hoarding had
 * passed for a 34 m row of it). Shared by frontage-check and build-mini.
 */
export function rowCover(F, u0, u1, segs, w1) {
  const iv = [];
  for (const [ax, ay, bx, by] of segs) {
    // (Only along the row, within 30°: short pieces set across a junction had passed for 桃花坞大街's hoarding row.)
    const [ua, wa] = F.uw(ax, ay), [ub, wb] = F.uw(bx, by);
    if (Math.abs(wb - wa) > Math.tan(Math.PI / 6) * Math.abs(ub - ua)) continue;
    const steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k <= steps; k++) {
      const [u, w] = F.uw(ax + ((bx - ax) * k) / steps, ay + ((by - ay) * k) / steps);
      if (w - F.w0 < -3 || w - F.w0 > w1) continue;
      lo = Math.min(lo, u); hi = Math.max(hi, u);
    }
    if (hi > lo) iv.push([Math.max(lo, u0), Math.min(hi, u1)]);
  }
  iv.sort((p, q) => p[0] - q[0]);
  let sum = 0, end = -Infinity;
  for (const [a, b] of iv) { if (b <= end || b <= a) continue; sum += b - Math.max(a, end); end = b; }
  return u1 > u0 ? sum / (u1 - u0) : 0;
}
