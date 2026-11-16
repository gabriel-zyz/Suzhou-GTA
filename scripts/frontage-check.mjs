// 现实表核对 (docs/sweep.md): a street's first row both sides as the panorama has it, written down row by row in
// docs/sweep/<cell>-<road>.tsv by someone looking only at the panoramas, checked against the compact map's data, so
// a sweep can't call a frontage done that the game doesn't have.
//
//   node scripts/frontage-check.mjs B3 桃花坞大街          every row: 对, or 不对 and which item, the table's value, the game's
//   node scripts/frontage-check.mjs B3 桃花坞大街 --json   the same as JSON
//   node scripts/frontage-check.mjs B3 桃花桥路 路面        the 路面表 docs/sweep/B3-桃花桥路-路面.tsv (lib/roadCheck.mjs)
//   (env FRONTAGE_TABLE: read that table instead.) Exit 1 when a row is wrong (hard, 新口径 T57: lib/rowGrade.mjs) or
//   the table can't be read. Soft problems are printed with 「（软）」 and don't make the row 不对; the old count (every
//   row with any problem) is printed too, and in the JSON as okAll / badAll.
//
// The judging itself is lib/frontageCheck.mjs (the table's format and how a row is found in the game are written there);
// build-mini.mjs runs it on every table right after writing the map.

import { core } from './lib/baiduPano.mjs';
import { codeMismatch, mini } from './lib/miniWarp.mjs';
import { tableFile } from './lib/frontageCheck.mjs';
import { checkRoadTableGraded, checkTableGraded, tierMark } from './lib/rowGrade.mjs';

const args = process.argv.slice(2), JSON_OUT = args.includes('--json');
const [CELL, ROAD, KIND] = args.filter((a) => !a.startsWith('--'));
if (!CELL || !ROAD || (KIND && KIND !== '路面')) {
  console.error('用法：node scripts/frontage-check.mjs <格> <路名> [路面] [--json]（环境变量 FRONTAGE_TABLE 换一张表）');
  process.exit(1);
}
// (Only printed here, to stderr: a check run while the generator's code is being changed still runs, R9 T52.)
{ const why = codeMismatch(mini()); if (why) console.error(`[注意] ${why}`); }
if (KIND === '路面') {
  const rep = checkRoadTableGraded(mini(), core, CELL, ROAD, process.env.FRONTAGE_TABLE ? { table: process.env.FRONTAGE_TABLE } : {});
  if (rep.error) { console.error(rep.error); process.exit(1); }
  if (JSON_OUT) console.log(JSON.stringify(rep, null, 1));
  else {
    console.log(`路面表 ${rep.table}：${rep.rows} 行${rep.nodata ? `（另有无资料 ${rep.nodata} 行，不查）` : ''}${rep.elsewhere ? `（另有见邻格 ${rep.elsewhere} 行，在邻格的表里查）` : ''}（走向 ${rep.axis === 'x' ? '东西' : '南北'}）`);
    for (const x of rep.results) {
      const head = `第 ${x.line} 行 ${x.类} ${x.x从}${x.x到 !== x.x从 ? `..${x.x到}` : ''}`;
      if (x.okAll) console.log(`  对   ${head}${x.lookup ? `：${x.lookup}` : ''}`);
      else console.log(`  ${x.ok ? '软   ' : '不对 '}${head}${x.landmark ? `（${x.landmark.name}）` : ''}`);
      for (const p of x.problems) console.log(`         ${p.项}：表里「${p.表}」，游戏「${p.游戏}」${tierMark(p)}`);
      for (const n of x.notes) console.log(`         注：${n}`);
    }
    for (const w of rep.oneWays ?? []) console.log(`  不对 单行 ${w.from}..${w.to}：表里「单行往${w.dir}」，游戏「${w.game}」（硬：路的事实，单行名单 oneWays.mjs）`);
    const kinds = new Map();
    for (const x of rep.results) for (const p of x.problems) if (p.硬) kinds.set(p.项, (kinds.get(p.项) ?? 0) + 1);
    console.log(`\n汇总：对 ${rep.ok} 行，不对 ${rep.bad} 行（硬）${rep.oneWays?.length ? `，单行不对 ${rep.oneWays.length} 行` : ''}；只有软项的 ${rep.soft} 行。${kinds.size ? `不对的项：${[...kinds].map(([k, n]) => `${k} ${n}`).join('、')}。` : ''}旧口径（有一项不对就算）不对 ${rep.badAll} 行。`);
    console.log('路面表的列是怎么从游戏数据读的，见 scripts/lib/roadCheck.mjs 文件头；整条路只有一个值的数据（ln、m、pk、hb 等）照整条路比。');
  }
  process.exit(rep.bad || rep.oneWays?.length ? 1 : 0);
}
const TABLE = process.env.FRONTAGE_TABLE || tableFile(CELL, ROAD);
const rep = checkTableGraded(mini(), core, CELL, ROAD, { table: TABLE });
if (rep.error) { console.error(rep.error); process.exit(1); }
const { results } = rep;

// ----- output -----
if (JSON_OUT) {
  console.log(JSON.stringify(rep, null, 1));
} else {
  console.log(`现实表 ${TABLE}：${results.length} 行${rep.nodata ? `（另有无资料 ${rep.nodata} 行，不查）` : ''}`);
  for (const x of results) {
    const head = `第 ${x.line} 行 ${x.侧} ${x.x从}..${x.x到} ${x.类}（游戏里 ${x.miniLen} m）`;
    if (x.okAll) console.log(`  对   ${head}${x.buildings.length ? `：${x.buildings.map((d) => `#${d.i} ${d.层数}层${d.屋顶}${d.墙}${d.店 ? '店' : ''}`).join('，')}` : x.lookup ? `：${x.lookup.what} ${x.lookup.n}` : ''}`);
    else console.log(`  ${x.ok ? '软   ' : '不对 '}${head}${x.landmark ? `（${x.landmark.name}）` : ''}`);
    for (const p of x.problems) console.log(`         ${p.项}：表里「${p.表}」，游戏「${p.游戏}」${tierMark(p)}`);
    for (const n of x.notes) console.log(`         注：${n}`);
    for (const n of x.unchecked) console.log(`         脚本不查，要人看：${n}`);
  }
  console.log(`\n汇总：对 ${rep.ok} 行，不对 ${rep.bad} 行（硬）；只有软项的 ${rep.soft} 行。旧口径（有一项不对就算）不对 ${rep.badAll} 行。`);
  console.log('脚本不查的：停车场、空地、桥、河岸本身（只查不能有楼），墙是水泥的，店名和招牌的样子，卷帘门是否画出（cl 之外），楼的细部（门罩、雨篷、阳台、空调）。');
}
process.exit(rep.bad ? 1 : 0);
