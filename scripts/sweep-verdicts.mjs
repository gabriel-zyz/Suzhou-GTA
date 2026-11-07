// 把子代理填的结论片段合进一格的结论表（docs/sweep.md 第 3、7 步，ISSUES T31）。
//
//   node scripts/sweep-verdicts.mjs <格> split <n>            把对照图分成 n 份，打印每份的图名（给子代理分活）
//   node scripts/sweep-verdicts.mjs <格> 初看|验收 <片段.tsv>...  片段每行：点<TAB>方向<TAB>结论<TAB>说明，填进那一列
//   node scripts/sweep-verdicts.mjs <格> show [不对|待办|空]    列出表里某种结论的行（默认不对）

import { readFileSync, writeFileSync } from 'node:fs';
import { FINAL, FIRST, readTable, tablePath } from './lib/sweepGate.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const [cellArg, what, ...rest] = process.argv.slice(2);
if (!cellArg || !what) { console.log('用法见文件头'); process.exit(2); }
const id = cellArg.toUpperCase();
const file = tablePath(ROOT, id);
const { rows } = readTable(file);
if (!rows.length) throw new Error(`没有结论表 ${file}`);

if (what === 'split') {
  const n = +(rest[0] ?? 6);
  const sheets = [...new Set(rows.map((r) => r['对照图']).filter(Boolean))].sort();
  const per = Math.ceil(sheets.length / n);
  for (let i = 0; i < n && i * per < sheets.length; i++) console.log(`${i + 1}\t${sheets.slice(i * per, (i + 1) * per).join(' ')}`);
} else if (what === '初看' || what === '验收') {
  const allowed = what === '初看' ? FIRST : FINAL;
  const byKey = new Map(rows.map((r) => [`${r['点']}|${r['方向']}`, r]));
  let filled = 0;
  const bad = [];
  for (const f of rest) for (const line of readFileSync(f, 'utf8').split('\n')) {
    const [pt, dir, verdict, note = ''] = line.split('\t').map((s) => s.trim());
    if (!pt || pt === '点' || line.startsWith('#')) continue;
    const r = byKey.get(`${pt}|${dir}`);
    if (!r) { bad.push(`表里没有 ${pt} ${dir}`); continue; }
    if (!allowed.includes(verdict)) { bad.push(`${pt} ${dir}：「${verdict}」不是 ${allowed.join('/')}`); continue; }
    r[what] = verdict;
    if (note) r['说明'] = what === '验收' && r['说明'] && r['说明'] !== note ? `${r['说明']}｜验收：${note}` : note;
    filled++;
  }
  // Rewrite through the same writer the table came from: keep the header lines as they are.
  const text = readFileSync(file, 'utf8').split('\n');
  const head = text.filter((l) => l.startsWith('#') || l.startsWith('点\t'));
  const cols = ['点', '方向', '对照图', '初看', '验收', '说明'];
  writeFileSync(file, [...head, ...rows.map((r) => cols.map((c) => (r[c] ?? '').replace(/[\t\n]/g, ' ')).join('\t'))].join('\n') + '\n');
  console.log(`${what} 填了 ${filled} 行，表里还空 ${rows.filter((r) => !r[what]).length} 行`);
  for (const b of bad) console.log(b);
  if (bad.length) process.exit(1);
} else if (what === 'show') {
  const kind = rest[0] ?? '不对';
  const pick = (r) => kind === '空' ? !r['初看'] || !r['验收'] : kind === '待办' ? r['验收'].startsWith('待办') : r['验收'] === kind || (!r['验收'] && r['初看'] === kind);
  for (const r of rows.filter(pick)) console.log(`${r['点']}\t${r['方向']}\t${r['初看']}\t${r['验收']}\t${r['说明']}`);
}
