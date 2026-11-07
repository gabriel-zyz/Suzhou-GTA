// 现实表 (docs/sweep.md): a street's first row both sides as the panorama has it, docs/sweep/<cell>-<road>.tsv, read
// for frontage-check.mjs (which checks the compact map against it) and build-mini.mjs (which builds the frontage from
// it). UTF-8, tab-separated, '#' lines comments, the first other line the header
//   侧 x从 x到 类 层数 屋顶 朝向 沿街 墙 退后m 依据 说明
// 侧 北/南 (a north–south street: 东/西, and x从/x到 are then y); x从/x到 real-map metres (data/suzhou-core.json).

import { readFileSync } from 'node:fs';

export const KINDS = ['政府', '楼', '路口', '巷口', '树', '绿篱', '矮墙', '漏窗墙', '月洞门墙', '围挡', '停车场', '空地', '桥', '河岸'];
export const COLS = ['侧', 'x从', 'x到', '类', '层数', '屋顶', '朝向', '沿街', '墙', '退后m', '依据', '说明'];
/** Side → [the axis x从/x到 run along, which way off the street's middle line]. */
export const SIDES = { 北: ['x', 1], 南: ['x', -1], 东: ['y', 1], 西: ['y', -1] };
/** How far off its street's real middle line a row's real points are taken. */
export const OFF = 14;

/** The table's rows ({ line, 侧, x从, ... } as strings) and what is wrong with it (an empty list when it reads). */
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
  return { rows, errors };
}

/**
 * The real street's middle line (the mean of its carriageways) from the real map's roads of that name:
 * { segs, realMid(axis, t), realPoint(axis, side, t) } — a row's real point is OFF metres off it on its side.
 * null when the real map has no such road.
 */
export function realStreet(core, road) {
  const segs = [];
  for (const r of core.roads) {
    if (core.names[r.n] !== road) continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) segs.push(r.p.slice(i, i + 4));
  }
  if (!segs.length) return null;
  /** The middle line's other coordinate at t along the axis ('x': y at x). */
  const realMid = (axis, t) => {
    const A = axis === 'x' ? 0 : 1, B = 1 - A, hits = [];
    for (const s of segs) {
      const a = s[A], b = s[2 + A];
      if ((t - a) * (t - b) > 0 || a === b) continue;
      hits.push(s[B] + ((s[2 + B] - s[B]) * (t - a)) / (b - a));
    }
    if (hits.length) return hits.reduce((p, q) => p + q, 0) / hits.length;
    // Past an end: the nearest end's.
    let best = null;
    for (const s of segs) for (const k of [0, 2]) if (!best || Math.abs(s[k + A] - t) < best.d) best = { d: Math.abs(s[k + A] - t), v: s[k + B] };
    return best.v;
  };
  const realPoint = (axis, side, t) => (axis === 'x' ? [t, realMid('x', t) + side * OFF] : [realMid('y', t) + side * OFF, t]);
  return { segs, realMid, realPoint };
}
