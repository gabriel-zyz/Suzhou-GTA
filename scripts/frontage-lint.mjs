// 表检 (sweep-plan 第 4 步): a 现实表 checked on its own, before anything is built from it (lib/frontageLint.mjs says what).
//
//   node scripts/frontage-lint.mjs B3 前新街          errors and hints for docs/sweep/B3-前新街.tsv
//   node scripts/frontage-lint.mjs B3                  every table of the cell
//   (env FRONTAGE_TABLE: read that table instead; --json.) Exit 1 when a table has errors; hints don't fail.

import { readdirSync } from 'node:fs';
import { ROOT, core } from './lib/baiduPano.mjs';
import { mini } from './lib/miniWarp.mjs';
import { lintTable } from './lib/frontageLint.mjs';
import { tableFile } from './lib/frontageCheck.mjs';

const args = process.argv.slice(2), JSON_OUT = args.includes('--json');
const [cellArg, road] = args.filter((a) => !a.startsWith('--'));
if (!cellArg) { console.error('用法：node scripts/frontage-lint.mjs <格> [路名] [--json]（环境变量 FRONTAGE_TABLE 换一张表）'); process.exit(1); }
const cell = cellArg.toUpperCase();
const roads = road ? [road] : readdirSync(`${ROOT}/docs/sweep`).map((f) => f.match(/^([A-H]\d+)-(.+)\.tsv$/)).filter((x) => x && x[1] === cell).map((x) => x[2]);
if (!roads.length) { console.error(`docs/sweep 里没有 ${cell} 的现实表`); process.exit(1); }
const reps = roads.map((r) => ({ road: r, ...lintTable(mini(), core, cell, r, { table: (road && process.env.FRONTAGE_TABLE) || tableFile(cell, r) }) }));
if (JSON_OUT) console.log(JSON.stringify(reps, null, 1));
else for (const rep of reps) {
  console.log(`表检 ${rep.table}：${rep.errors.length} 错，${rep.hints.length} 条提示`);
  for (const e of rep.errors) console.log(`  错   ${e}`);
  for (const h of rep.hints) console.log(`  提示 ${h}`);
}
process.exit(reps.some((r) => r.errors.length) ? 1 : 0);
