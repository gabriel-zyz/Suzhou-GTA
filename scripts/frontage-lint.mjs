// 表检 (sweep-plan 第 4 步): a 现实表 checked on its own, before anything is built from it (lib/frontageLint.mjs says what);
// and a 路面表 (sweep-plan 第 9 步, lib/roadLint.mjs).
//
//   node scripts/frontage-lint.mjs B3 前新街          errors and hints for docs/sweep/B3-前新街.tsv
//   node scripts/frontage-lint.mjs B3 桃花桥路 路面    the same for the 路面表 docs/sweep/B3-桃花桥路-路面.tsv
//   node scripts/frontage-lint.mjs B3                  every table of the cell, 现实表 and 路面表
//   (env FRONTAGE_TABLE: read that table instead; --json.) Exit 1 when a table has errors; hints don't fail.

import { readdirSync } from 'node:fs';
import { ROOT, core } from './lib/baiduPano.mjs';
import { codeMismatch, mini } from './lib/miniWarp.mjs';
import { lintTable } from './lib/frontageLint.mjs';
import { lintRoadTable } from './lib/roadLint.mjs';
import { tableFile } from './lib/frontageCheck.mjs';
import { FRONTAGE_TABLE_RE, ROAD_TABLE_RE } from './lib/frontageTable.mjs';
// (Only printed here, to stderr: a check run while the generator's code is being changed still runs, R9 T52.)
{ const why = codeMismatch(mini()); if (why) console.error(`[注意] ${why}`); }

const args = process.argv.slice(2), JSON_OUT = args.includes('--json');
const [cellArg, road, kind] = args.filter((a) => !a.startsWith('--'));
if (!cellArg || (kind && kind !== '路面')) { console.error('用法：node scripts/frontage-lint.mjs <格> [路名 [路面]] [--json]（环境变量 FRONTAGE_TABLE 换一张表）'); process.exit(1); }
const cell = cellArg.toUpperCase();
const files = readdirSync(`${ROOT}/docs/sweep`);
const of = (re) => files.map((f) => f.match(re)).filter((x) => x && x[1] === cell).map((x) => x[2]);
const jobs = road ? [{ road, road表: kind === '路面' }] : [...of(FRONTAGE_TABLE_RE).map((r) => ({ road: r })), ...of(ROAD_TABLE_RE).map((r) => ({ road: r, road表: true }))];
if (!jobs.length) { console.error(`docs/sweep 里没有 ${cell} 的表`); process.exit(1); }
const own = road && process.env.FRONTAGE_TABLE;
const reps = jobs.map(({ road: r, road表 }) => ({
  road: r, kind: road表 ? '路面表' : '现实表',
  ...(road表 ? lintRoadTable(core, cell, r, own ? { table: own } : {}) : lintTable(mini(), core, cell, r, { table: own || tableFile(cell, r) })),
}));
if (JSON_OUT) console.log(JSON.stringify(reps, null, 1));
else for (const rep of reps) {
  console.log(`表检 ${rep.table}：${rep.errors.length} 错，${rep.hints.length} 条提示${rep.skipped ? `（${rep.skipped.why}，跳过 ${rep.skipped.n} 行要读缩小版的提示：压路、开不了店、撞地标）` : ''}`);
  for (const e of rep.errors) console.log(`  错   ${e}`);
  for (const h of rep.hints) console.log(`  提示 ${h}`);
}
process.exit(reps.some((r) => r.errors.length) ? 1 : 0);
