// 全城表普查：docs/sweep/ 里所有现实表、路面表在当前的缩小版（public/data/suzhou-mini.json）上核对一遍，按新旧两种口径
// （ISSUES T57，lib/rowGrade.mjs）列出不对行，好让每批修改前后逐行比（T58：这份脚本以前放在会话临时目录里，被清掉过）。
//
//   node scripts/census.mjs <输出目录>                 跑全城，写下面五个文件，终端打印合计和按格、按项的数
//   node scripts/census.mjs --diff <旧目录> <新目录>    两次普查按键比：每种口径的「变好」「新坏」「行号变了」
//
// 输出目录里：
//   bad-old.txt    旧口径（有一项不对就算）的不对行：`格-街|侧起..止<TAB>行号<TAB>问题`，一行一条表行，多个问题用「；」接。
//                  路面表的「格-街」带「-路面」，没有侧的行侧空着（`C3-人民路-路面|1380..1450`）。
//   hard.txt       新口径的硬行，同样格式；问题只列硬的，后面带（硬：理由）。单行名单（lib/oneWays.mjs）的错行也在这里，
//                  行号一栏写「单行」（单行不进各行的旧口径，所以不在 bad-old.txt 里）。
//   keys-old.txt   bad-old.txt 的键 `格-街|侧起..止|行号`，排序去重。
//   keys-hard.txt  hard.txt 的键，同上。
//   census.json    合计：表数、行数、旧口径行数、硬行数、只有软项的行数、读不了的表（含「数据不是同一次生成的」）、按格、按项。
// 读不了的表不悄悄漏掉：终端和 census.json 的 errors 都列出来，有就 exit 2。
//
// --diff：键里带行号，表里插一行后面的行号整体挪。同一个 `格-街|侧起..止` 在「变好」和「新坏」两边都有的，算「行号变了」，
// 不算新坏也不算变好。exit 1 当任一口径有新坏。
//
// 核对本身就是 frontage-check.mjs 用的那一套（checkTableGraded / checkRoadTableGraded），只是在一个进程里跑完全部表
// （约 1.5 分钟；逐表起 node 约 3.5 分钟，两条路结果逐字一样，11-16 在 8cf9eef 上比过）。

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);

if (args[0] === '--diff') {
  const [, A, B] = args;
  if (!A || !B) { console.error('用法：node scripts/census.mjs --diff <旧目录> <新目录>'); process.exit(1); }
  let worse = 0;
  for (const [label, keys, bad] of [['旧口径', 'keys-old.txt', 'bad-old.txt'], ['硬行', 'keys-hard.txt', 'hard.txt']]) {
    const read = (d, f) => (existsSync(join(d, f)) ? readFileSync(join(d, f), 'utf8').split('\n').filter(Boolean) : null);
    const ka = read(A, keys), kb = read(B, keys);
    if (!ka || !kb) { console.log(`${label}：${!ka ? A : B} 里没有 ${keys}`); continue; }
    const text = new Map();
    for (const d of [A, B]) for (const l of read(d, bad) ?? []) { const [k, line, what] = l.split('\t'); text.set(`${d}|${k}|${line}`, what); }
    const sa = new Set(ka), sb = new Set(kb);
    const gone = ka.filter((k) => !sb.has(k)), came = kb.filter((k) => !sa.has(k));
    const base = (k) => k.slice(0, k.lastIndexOf('|'));
    const goneBase = new Set(gone.map(base)), cameBase = new Set(came.map(base));
    const moved = came.filter((k) => goneBase.has(base(k)));
    const better = gone.filter((k) => !cameBase.has(base(k))), fresh = came.filter((k) => !goneBase.has(base(k)));
    const show = (d, k) => { const i = k.lastIndexOf('|'); return `  ${k}\t${text.get(`${d}|${k.slice(0, i)}|${k.slice(i + 1)}`) ?? ''}`; };
    console.log(`\n== ${label}：旧 ${ka.length} 行 → 新 ${kb.length} 行；变好 ${better.length}，新坏 ${fresh.length}，行号变了 ${moved.length}`);
    if (better.length) console.log('变好：\n' + better.map((k) => show(A, k)).join('\n'));
    if (fresh.length) console.log('新坏：\n' + fresh.map((k) => show(B, k)).join('\n'));
    if (moved.length) console.log('行号变了（同一段两边都不对，只是行号挪了）：\n' + moved.map((k) => `${show(B, k)}  （旧：${gone.filter((g) => base(g) === base(k)).map((g) => g.slice(g.lastIndexOf('|') + 1)).join('、')}）`).join('\n'));
    worse += fresh.length;
  }
  process.exit(worse ? 1 : 0);
}

const OUT = args.find((a) => !a.startsWith('--'));
if (!OUT) { console.error('用法：node scripts/census.mjs <输出目录>，或 --diff <旧目录> <新目录>'); process.exit(1); }

const { core } = await import('./lib/baiduPano.mjs');
const { mini, dataMismatch } = await import('./lib/miniWarp.mjs');
const { FRONTAGE_TABLE_RE, ROAD_TABLE_RE } = await import('./lib/frontageTable.mjs');
const { checkTableGraded, checkRoadTableGraded } = await import('./lib/rowGrade.mjs');
const { checkOneWays } = await import('./lib/oneWays.mjs');

const m = mini();
const t0 = Date.now();
{ const why = dataMismatch(m); if (why) console.error(`[注意] ${why}`); }

/** One row's 「侧起..止」, as the key and lines carry it. */
const span = (x) => `${x.侧 ?? ''}${x.x从}..${x.x到}`;
const say = (p) => `${p.项} 表${p.表} 游${p.游戏}`;

const old = [], hard = [], errors = [], cells = {}, items = {};
let tables = 0, rows = 0, soft = 0;
const files = readdirSync('docs/sweep').filter((f) => f.endsWith('.tsv')).sort();
for (const f of files) {
  const road = f.match(ROAD_TABLE_RE), front = road ? null : f.match(FRONTAGE_TABLE_RE);
  const mm = road ?? front;
  if (!mm) continue;
  const [, cell, street] = mm, name = road ? `${cell}-${street}-路面` : `${cell}-${street}`;
  const rep = road ? checkRoadTableGraded(m, core, cell, street, {}, { oneWays: false }) : checkTableGraded(m, core, cell, street);
  if (rep.error) { errors.push(`${name}：${rep.error}`); continue; }
  tables++; rows += rep.results.length; soft += rep.soft;
  const c = (cells[cell] ??= { 楼: 0, 路: 0, 硬: 0 });
  for (const x of rep.results) {
    if (!x.okAll) {
      old.push(`${name}|${span(x)}\t${x.line}\t${x.problems.map(say).join('；')}`);
      c[road ? '路' : '楼']++;
      for (const p of x.problems) { const k = `${road ? '路' : '楼'} ${x.类 ?? ''} ${p.项}`; items[k] = (items[k] ?? 0) + 1; }
    }
    if (!x.ok) { hard.push(`${name}|${span(x)}\t${x.line}\t${x.problems.filter((p) => p.硬).map((p) => `${say(p)}（硬：${p.硬}）`).join('；')}`); c.硬++; }
  }
}
// The one-way list as a whole (not table by table: a list row whose 路面表 is missing still counts).
const ways = checkOneWays(m, core);
for (const w of ways) {
  hard.push(`${w.cell}-${w.road}-路面|${w.from}..${w.to}${w.层 ? `|${w.层}` : ''}\t单行\t单行 表单行往${w.dir} 游${w.game}（硬：路的事实，单行名单）`);
  (cells[w.cell] ??= { 楼: 0, 路: 0, 硬: 0 }).硬++;
}

const keyOf = (l) => { const [k, line] = l.split('\t'); return `${k}|${line}`; };
const uniq = (a) => [...new Set(a)].sort();
mkdirSync(OUT, { recursive: true });
old.sort(); hard.sort();
writeFileSync(join(OUT, 'bad-old.txt'), old.map((l) => l + '\n').join(''));
writeFileSync(join(OUT, 'hard.txt'), hard.map((l) => l + '\n').join(''));
writeFileSync(join(OUT, 'keys-old.txt'), uniq(old.map(keyOf)).map((l) => l + '\n').join(''));
writeFileSync(join(OUT, 'keys-hard.txt'), uniq(hard.map(keyOf)).map((l) => l + '\n').join(''));
const summary = { at: new Date().toISOString(), build: m.meta?.build ?? null, tables, rows, old: old.length, hard: hard.length, oneWays: ways.length, soft, errors, cells, items: Object.fromEntries(Object.entries(items).sort((a, b) => b[1] - a[1])) };
writeFileSync(join(OUT, 'census.json'), JSON.stringify(summary, null, 1) + '\n');

console.log(`普查 ${tables} 张表 ${rows} 行（${((Date.now() - t0) / 1000).toFixed(0)} 秒）：旧口径不对 ${old.length} 行；硬 ${hard.length} 行（其中单行 ${ways.length}）；只有软项 ${soft} 行；读不了 ${errors.length} 张`);
for (const e of errors) console.log(`  读不了 ${e}`);
console.log(Object.entries(cells).filter(([, v]) => v.楼 + v.路 + v.硬).sort().map(([k, v]) => `  ${k} 楼${v.楼} 路${v.路} 硬${v.硬}`).join('\n'));
console.log(Object.entries(summary.items).slice(0, 20).map(([k, v]) => `  ${v}\t${k}`).join('\n'));
console.log(`写在 ${OUT}`);
process.exit(errors.length ? 2 : 0);
