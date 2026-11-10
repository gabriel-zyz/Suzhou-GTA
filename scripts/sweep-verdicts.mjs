// 把子代理填的结论片段合进一格的结论表（docs/sweep.md 第 3、7 步，ISSUES T31）。
//
//   node scripts/sweep-verdicts.mjs <格> split <n>            把对照图分成 n 份，打印每份的图名（给子代理分活）
//   node scripts/sweep-verdicts.mjs <格> 初看|验收 <片段.tsv>...  片段每行：点<TAB>方向<TAB>结论<TAB>说明[<TAB>数据<TAB>拍于]，填进那一列；
//                                                             带了数据哈希而和表里这行的图（「数据」列）不一样的，判的是旧图，不收
//                                                             （sweep-plan 第 4 步）。验收的说明只留这一次的（旧的在 verdicts-old.tsv）
//   node scripts/sweep-verdicts.mjs <格> 合判 <甲.tsv> <乙.tsv>   两个抽查员盲判同一批镜头：两人都判「不对」记不对，否则记对，两人的
//                                                             说明都留；数据哈希和表里这行的图不一样的不收（sweep-plan 第 5 步）
//   node scripts/sweep-verdicts.mjs <格> show [不对|待办|空]    列出表里某种结论的行（默认不对）
//   node scripts/sweep-verdicts.mjs <格> 处理 <点> <方向> <表改了|游戏改了|核过无误|待办①–④> <理由> [证据] [结果]
//                                                             一个判「不对」的镜头怎么处理：追加进 data/cache/sweep/<格>/decisions.tsv
//                                                             （只追加），结论表说明只留这一次的「处理：」（sweep-plan 第 7 步）
//   node scripts/sweep-verdicts.mjs <格> 汇总                  不对的按项号数；某项占抽查镜头 40% 以上报「疑是全城画法」
//   node scripts/sweep-verdicts.mjs <格> 抽样 <n>               旧格补课（sweep-plan 第 8 步）：按格名定的种子随机抽 n 个镜头（点、方向；近处没有表行的先进），
//                                                             写 data/cache/sweep/<格>/抽样-镜头.tsv，打印要看的对照图
//   node scripts/sweep-verdicts.mjs <格> 打分 <甲.tsv> <乙.tsv>   照合判记进结论表，再打分：两人都没判楼1–楼5 不对的镜头数 / 抽的数（路、设施等第 9 步）；不到 60% 报分低
//                                                             （按新流程记表、照表盖）
//   node scripts/sweep-verdicts.mjs <格> archive [原因]         旧抽查作废：验收列和说明里「验收：」及之后的段落挪到
//                                                             data/cache/sweep/<格>/verdicts-old.tsv，只留初看（sweep-plan 三、1）

import { readFileSync, writeFileSync } from 'node:fs';
import { appendDecision, archiveVerdicts, FINAL, FIRST, readTable, tablePath, writeTable } from './lib/sweepGate.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const [cellArg, what, ...rest] = process.argv.slice(2);
if (!cellArg || !what) { console.log('用法见文件头'); process.exit(2); }
const id = cellArg.toUpperCase();
const file = tablePath(ROOT, id);
const { meta, rows } = readTable(file);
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
    const [pt, dir, verdict, note = '', hash = '', shot = ''] = line.split('\t').map((s) => s.trim());
    if (!pt || pt === '点' || line.startsWith('#')) continue;
    const r = byKey.get(`${pt}|${dir}`);
    if (!r) { bad.push(`表里没有 ${pt} ${dir}`); continue; }
    if (!allowed.includes(verdict)) { bad.push(`${pt} ${dir}：「${verdict}」不是 ${allowed.join('/')}`); continue; }
    if (hash && r['数据'] && hash !== r['数据']) { bad.push(`${pt} ${dir}：判的是数据 ${hash} 的图（${shot || '时间没写'}），表里这行的图是 ${r['数据']}（${r['拍于']}），不收`); continue; }
    r[what] = verdict;
    // (初看's note goes in front, the 验收 and 处理 parts after it stay: D5 11-10 lost its 处理 to a late 初看.)
    if (what === '初看') { if (note) r['说明'] = [note, ...r['说明'].split('｜').slice(1)].join('｜'); }
    else { const first = r['说明'].split('｜验收：')[0]; r['说明'] = note ? (first ? `${first}｜验收：${note}` : `验收：${note}`) : first; }
    filled++;
  }
  writeTable(file, meta, rows);
  console.log(`${what} 填了 ${filled} 行，表里还空 ${rows.filter((r) => !r[what]).length} 行`);
  for (const b of bad) console.log(b);
  if (bad.length) process.exit(1);
} else if (what === '抽样') {
  // A seeded shuffle (mulberry32 on the cell's name), so the same cell draws the same views again.
  const n = +(rest[0] ?? 20);
  let seed = [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pool = rows.filter((r) => r['对照图'] && r['数据']);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  // (Views with no 现实表 row near by first: they need a person's 初看 too, which the gate asks for.)
  pool.sort((a, b) => !!a['表行'] - !!b['表行']);
  const pick = pool.slice(0, n).sort((a, b) => a['对照图'].localeCompare(b['对照图']) || a['点'].localeCompare(b['点']));
  const COLS_OUT = ['点', '方向', '对照图', '表行', '数据', '拍于'];
  const out = `${ROOT}data/cache/sweep/${id}/抽样-镜头.tsv`;
  writeFileSync(out, [COLS_OUT.join('\t'), ...pick.map((r) => COLS_OUT.map((k) => r[k] ?? '').join('\t'))].join('\n') + '\n');
  console.log(`${id}：从 ${pool.length} 个镜头抽了 ${pick.length} 个 -> ${out}`);
  console.log(`对照图 ${new Set(pick.map((r) => r['对照图'])).size} 张：${[...new Set(pick.map((r) => r['对照图']))].join(' ')}`);
} else if (what === '合判' || what === '打分') {
  const [fa, fb] = rest;
  const read = (f) => new Map(readFileSync(f, 'utf8').split('\n').map((l) => l.split('\t').map((c) => c.trim())).filter((c) => c[0] && c[0] !== '点' && !c[0].startsWith('#')).map((c) => [`${c[0]}|${c[1]}`, c]));
  const A = read(fa), B = read(fb), byKey = new Map(rows.map((r) => [`${r['点']}|${r['方向']}`, r]));
  let n = 0, wrong = 0;
  const bad = [];
  for (const [k, a] of A) {
    const b = B.get(k), r = byKey.get(k);
    if (!b) { bad.push(`${k} 只有甲判了`); continue; }
    if (!r) { bad.push(`表里没有 ${k}`); continue; }
    if ([a, b].some((c) => !['对', '不对'].includes(c[2]))) { bad.push(`${k}：结论不是 对/不对`); continue; }
    if ([a, b].some((c) => c[4] && r['数据'] && c[4] !== r['数据'])) { bad.push(`${k}：判的是另一份数据的图（${a[4]}/${b[4]}），表里这行是 ${r['数据']}，不收`); continue; }
    const both = a[2] === '不对' && b[2] === '不对';
    r['验收'] = both ? '不对' : '对';
    const notes = [a[3] && `甲：${a[3]}`, b[3] && `乙：${b[3]}`].filter(Boolean).join('；');
    const first = r['说明'].split('｜验收：')[0];
    r['说明'] = notes ? (first ? `${first}｜验收：${notes}` : `验收：${notes}`) : first;
    n++; if (both) wrong++;
  }
  writeTable(file, meta, rows);
  console.log(`合判 ${n} 个镜头：两人都判不对 ${wrong}，其余记对`);
  if (what === '打分') {
    // Score (sweep-plan 第 8 步): views both judged 对; under 60% (12/20) the cell is redone with tables.
    // The score that decides counts 楼1–楼5 only (sweep-plan 三、5: 路 and 设施 wait for the road tables, 第 9 步); a
    // view is right for it when neither judge names a 楼 item. The strict count (both said 对) is printed too.
    const ITEMS = ['楼1', '楼2', '楼3', '楼4', '楼5', '路1', '路2', '设施'];
    const okHouses = (c) => c?.[2] === '对' || !/楼[1-5]/.test(c?.[3] ?? '');
    const right = [...A].filter(([k, a]) => okHouses(a) && okHouses(B.get(k))).length;
    const strict = [...A].filter(([k, a]) => a[2] === '对' && B.get(k)?.[2] === '对').length;
    console.log(`得分（楼1–楼5）${right}/${A.size}${right < 0.6 * A.size ? '，分低：按新流程记表、照表盖' : ''}；八项全对 ${strict}/${A.size}`);
    const items = Object.fromEntries(ITEMS.map((k) => [k, 0]));
    for (const c of [...A.values(), ...B.values()]) if (c[2] === '不对') for (const k of ITEMS) if ((c[3] ?? '').includes(k)) items[k]++;
    console.log(`判不对的项（两人合计）：${ITEMS.filter((k) => items[k]).map((k) => `${k} ${items[k]}`).join('，') || '无'}`);
  }
  for (const b of bad) console.log(b);
  if (bad.length) process.exit(1);
} else if (what === 'archive') {
  const old = rows.filter((r) => r['验收'] || /验收[:：]/.test(r['说明']));
  const n = archiveVerdicts(ROOT, id, old.map((r) => ({ ...r })), rest.join(' ') || '旧抽查作废，按新规则重抽');
  for (const r of old) { r['验收'] = ''; r['说明'] = r['说明'].split(/｜?验收[:：]/)[0].trim(); }
  writeTable(file, meta, rows);
  console.log(`${id}：${n} 行的验收挪到 data/cache/sweep/${id}/verdicts-old.tsv，初看留着；表里验收全空`);
} else if (what === '处理') {
  // 处理 <点> <方向> <决定> <理由> [证据] [结果]: one decision on a view judged 不对 (sweep-plan 第 7 步). Appended to
  // data/cache/sweep/<格>/decisions.tsv (never rewritten); the table's 说明 keeps only the current one.
  const [pt, dir, decision, reason, evidence = '', result = ''] = rest;
  const DECISIONS = ['表改了', '游戏改了', '核过无误', '待办①', '待办②', '待办③', '待办④'];
  if (!pt || !dir || !DECISIONS.includes(decision) || !reason) { console.log(`用法：sweep-verdicts.mjs ${id} 处理 <点> <方向> <${DECISIONS.join('|')}> <理由> [证据] [结果]`); process.exit(2); }
  const r = rows.find((x) => x['点'] === pt && x['方向'] === dir);
  if (!r) { console.log(`表里没有 ${pt} ${dir}`); process.exit(1); }
  const at = appendDecision(ROOT, id, { 阶段: `抽查 ${pt} ${dir}`, 决定: decision, 理由: reason, 证据: evidence, 结果: result });
  if (decision.startsWith('待办')) {
    if (!/[BRGPVFTX]\d+/.test(reason)) { console.log('待办要在理由里写 ISSUES 条目号'); process.exit(1); }
    r['验收'] = decision;
  }
  r['说明'] = `${r['说明'].split('｜处理：')[0]}｜处理：${decision === '核过无误' ? '现实表核过、游戏照表' : decision}，${reason}（decisions ${at}）`;
  writeTable(file, meta, rows);
  console.log(`${pt} ${dir}：${decision}，记进 decisions.tsv（${at}）`);
} else if (what === '汇总') {
  // 汇总: the views judged 不对, by checklist item (楼1–楼5, 路1, 路2, 设施): an item in 40% or more of the judged views is
  // likely the game's way of drawing something everywhere, not one street's (sweep-plan 第 7 步): reproduce it on two
  // streets, fix it once, shoot both again.
  const judged = rows.filter((r) => r['验收']), ITEMS = ['楼1', '楼2', '楼3', '楼4', '楼5', '路1', '路2', '设施'];
  const count = Object.fromEntries(ITEMS.map((k) => [k, 0]));
  for (const r of judged.filter((x) => x['验收'] !== '对')) {
    const note = r['说明'].split('｜验收：')[1] ?? r['说明'];
    for (const k of ITEMS) if (note.includes(k)) count[k]++;
  }
  console.log(`${id}：抽查了 ${judged.length} 个镜头，不对（含待办）${judged.filter((x) => x['验收'] !== '对').length}`);
  for (const k of ITEMS) {
    const share = judged.length ? count[k] / judged.length : 0;
    console.log(`  ${k}\t${count[k]}\t${(share * 100).toFixed(0)}%${share >= 0.4 ? '\t疑是全城画法：先在两条街复现，改一次，两条街都重拍验收' : ''}`);
  }
} else if (what === 'show') {
  const kind = rest[0] ?? '不对';
  const pick = (r) => kind === '空' ? !r['初看'] || !r['验收'] : kind === '待办' ? r['验收'].startsWith('待办') : r['验收'] === kind || (!r['验收'] && r['初看'] === kind);
  for (const r of rows.filter(pick)) console.log(`${r['点']}\t${r['方向']}\t${r['初看']}\t${r['验收']}\t${r['说明']}`);
}
