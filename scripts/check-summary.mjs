// 几份 `npm run check` 的完整输出（同一份代码换种子组跑的，T20）并成一张逐项对照表，存成基线以后逐项比（ISSUES T58）。
//
//   node scripts/check-summary.mjs <out.tsv> <check-s1.log> <check-s5.log> <check-s9.log>
//
// 表头：阶段 | 检查项 | 三组结果（「a / b / c」，照日志顺序）| 基线 | 状态 | 位置摘要。
// 状态：任一组「变差」算「红」；三组都不比基线差算「绿」；只记录不比的「记录」。三组里最大最小差得多（差 ≥ 3 且超过
// 最小值的一半）另加「噪声」。位置摘要：红项第一个变差的那组日志里这项下面缩进的前四行（车流人流那句「观前街、乐桥…各 600 步」不算）。
// 检查项按日志打印的名字认（check.mjs CHECKS 的中文名），哪组日志缺这一项写「—」。

import { readFileSync, writeFileSync } from 'node:fs';

const [OUT, ...LOGS] = process.argv.slice(2);
if (!OUT || !LOGS.length) { console.error('用法：node scripts/check-summary.mjs <out.tsv> <日志> [<日志> ...]'); process.exit(1); }

const ROW = /^(\d)\s+(.+?)\s*(-?[\d.]+|—)\s+(-?[\d.]+|—)\s+(通过|变差|变好|记录)\s*$/;
const runs = LOGS.map((f) => {
  const rows = new Map();
  let cur = null;
  for (const line of readFileSync(f, 'utf8').split('\n')) {
    const m = line.match(ROW);
    if (m) { cur = { phase: m[1], name: m[2], got: m[3], base: m[4], status: m[5], detail: [] }; rows.set(m[2], cur); continue; }
    if (cur && /^\s{4,}\S/.test(line)) cur.detail.push(line.trim());
    else cur = null;
  }
  return rows;
});
const names = [...new Set(runs.flatMap((r) => [...r.keys()]))];
const out = [['阶段', '检查项', '三组结果', '基线', '状态', '位置摘要'].join('\t')];
let red = 0, noise = 0;
for (const n of names) {
  const rs = runs.map((r) => r.get(n));
  const first = rs.find(Boolean);
  const nums = rs.map((r) => (r ? +r.got : NaN)).filter((x) => !Number.isNaN(x));
  let status = rs.some((r) => r?.status === '变差') ? '红' : first.status === '记录' ? '记录' : '绿';
  const lo = Math.min(...nums), hi = Math.max(...nums);
  if (status !== '记录' && nums.length > 1 && hi - lo >= 3 && hi - lo > lo / 2) { status += ' 噪声'; noise++; }
  if (status.startsWith('红')) red++;
  const bad = rs.find((r) => r?.status === '变差');
  const where = status.startsWith('红') ? bad.detail.filter((l) => !l.startsWith('观前街、乐桥')).slice(0, 4).join(' ／ ') : '';
  out.push([first.phase, n, rs.map((r) => r?.got ?? '—').join(' / '), first.base, status, where].join('\t'));
}
writeFileSync(OUT, out.join('\n') + '\n');
console.log(`${names.length} 项：红 ${red}，噪声 ${noise}；写在 ${OUT}`);
