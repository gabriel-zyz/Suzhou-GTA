// 一格要记哪些表（ISSUES T44，用户 11-12）：每条有全景点的街和巷，有名的、无名的、OSM 没有的，各要现实表和路面表。
// 和 grid-sweep.mjs <格> gate 用的是同一个 cellNeeds（lib/sweepGate.mjs）。
//
//   node scripts/sweep-needs.mjs E5            每条街巷：类别、点、表在不在，先要做的事
//   node scripts/sweep-needs.mjs E5 D4 --md    几格一起，Markdown 表
//   node scripts/sweep-needs.mjs E5 --missing  只列还缺表的
// 类别：有名 = 有两个以上沿路点的有名街（11-12 以前就要表）；② 有名的短巷（格里一个点，或只有「-巷」点）；
// ① OSM 有路没名字（无名<序号>，登记在 docs/sweep/无名路.tsv；百度有路名的写进 build-world 的 OSM_NAMES）；
// ③ OSM 没有的巷（补进 data/extra-ways.json，不是巷的记进它的 notLanes）。

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib/baiduPano.mjs';
import { cellNeeds, readTable, tablePath } from './lib/sweepGate.mjs';

const args = process.argv.slice(2), MD = args.includes('--md'), MISSING = args.includes('--missing');
const cells = args.filter((a) => !a.startsWith('--')).map((a) => a.toUpperCase());
if (!cells.length) { console.error('用法：node scripts/sweep-needs.mjs <格> [<格> ...] [--md] [--missing]'); process.exit(1); }
const has = (id, t, kind = '') => existsSync(join(ROOT, 'docs/sweep', `${id}-${t}${kind}.tsv`));
if (MD) console.log('| 格 | 街巷 | 类别 | 点 | 现实表 | 路面表 | way / 坐标 | 先要做 |\n|---|---|---|---|---|---|---|---|');
for (const id of cells) {
  const { rows } = readTable(tablePath(ROOT, id));
  const list = cellNeeds(ROOT, id, rows).map((n) => ({ ...n, f: n.table && has(id, n.table), r: n.table && has(id, n.table, '-路面') }))
    .filter((n) => !MISSING || !n.f || !n.r);
  if (!MD) console.log(`${id}：${list.length} 条${MISSING ? '缺表' : ''}`);
  for (const n of list) {
    const name = n.table ?? (n.ways.length ? `无名（way ${n.ways.join(',')}）` : `无名（${n.points[0]}）`);
    if (MD) console.log(`| ${id} | ${name} | ${n.kind} | ${n.points.length}：${n.points.join('、')} | ${n.f ? '有' : '缺'} | ${n.r ? '有' : '缺'} | ${n.ways.join(',')} | ${n.problem} |`);
    else console.log(`  ${n.kind}\t${name}\t点 ${n.points.length}\t现实表${n.f ? '有' : '缺'} 路面表${n.r ? '有' : '缺'}${n.problem ? `\t${n.problem}` : ''}`);
  }
}
