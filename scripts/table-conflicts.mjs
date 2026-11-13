// 转角冲突 (T47): houses on the compact map two 现实表s' 楼 rows both stand over, the two rows saying different things
// about them (层数, 屋顶, 墙, 檐, 沿街) — lib/tableConflicts.mjs. A corner house written down by both its streets, or a
// house at a cell's edge in both cells' tables of one street: the game can build it only one way, so a person looking at
// the panorama settles which row is right before the tables are built from.
//
//   node scripts/table-conflicts.mjs            every cell
//   node scripts/table-conflicts.mjs E5 E4      the conflicts with a row in these cells (their neighbours' tables read too)
//   node scripts/table-conflicts.mjs E5 --json
// Exits 0 whatever it finds (build-mini prints the count and the first 10 at its end).

import { readdirSync } from 'node:fs';
import { core } from './lib/baiduPano.mjs';
import { dataMismatch, mini } from './lib/miniWarp.mjs';
import { checkTable } from './lib/frontageCheck.mjs';
import { FRONTAGE_TABLE_RE } from './lib/frontageTable.mjs';
import { conflictLine, tableConflicts } from './lib/tableConflicts.mjs';

const args = process.argv.slice(2), JSON_OUT = args.includes('--json');
const cells = args.filter((a) => !a.startsWith('--'));
if (cells.some((c) => !/^[A-H]\d+$/.test(c))) { console.error('用法：node scripts/table-conflicts.mjs [格...] [--json]'); process.exit(1); }
/** A cell and the eight round it (a house at the edge is in the next cell's table). */
const near = (c) => { const col = c.charCodeAt(0), row = +c.slice(1), out = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(`${String.fromCharCode(col + i)}${row + j}`); return out; };
const read = new Set(cells.flatMap(near));
const m = mini();
const mixed = dataMismatch(m);
if (mixed) { console.error(mixed); process.exit(1); }
const reps = new Map();
for (const f of readdirSync('docs/sweep')) {
  const t = f.match(FRONTAGE_TABLE_RE);
  if (!t || (cells.length && !read.has(t[1]))) continue;
  const rep = checkTable(m, core, t[1], t[2]);
  if (!rep.error) reps.set(`${t[1]}-${t[2]}`, rep);
}
const all = tableConflicts(m, reps).filter((c) => !cells.length || cells.includes(c.a.cell) || cells.includes(c.b.cell));
if (JSON_OUT) console.log(JSON.stringify(all, null, 1));
else {
  console.log(`转角冲突（同一栋楼两张现实表的楼行记得不一样）：${all.length} 处${cells.length ? `（${cells.join('、')}）` : '（全城）'}，读了 ${reps.size} 张表`);
  for (const c of all) console.log(`  ${conflictLine(c)}`);
}
