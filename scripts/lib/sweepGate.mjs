// 网格扫街的两道关（docs/sweep.md、ISSUES T31）：
//
// 1. 逐点结论表 docs/sweep/<格>.tsv：每个全景点每个方向一行，`grid-sweep.mjs <格> game|both` 拍完游戏那一排时
//    生成或补行（已填的保留）。「初看」改之前填，「验收」改完重拍后由没参与改的子代理填。
// 2. 待办留项：扫街条目（sweep.md 进度表里 ✓ 格的条目）不许写「没做」，进待办的每条要标 ①–④ 类（CLAUDE.md）。
//
// `node scripts/grid-sweep.mjs <格> gate` 和 `npm run check`（sweep-gate）都用这里。

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const HEAD = ['点', '方向', '对照图', '初看', '验收', '说明'];
/** 改之前看一遍的结论。 */
export const FIRST = ['对', '不对', '政府'];
/** 改完的结论：只有这几种能收尾；「不对」就得接着改。 */
export const FINAL = ['对', '不对', '政府', '待办①', '待办②', '待办③', '待办④'];
/** 这一天起扫完的格必须有完整的结论表（之前的格没有表，不追）。 */
export const TABLE_SINCE = '11-07';

export const tablePath = (root, id) => join(root, 'docs/sweep', `${id}.tsv`);

export function readTable(file) {
  if (!existsSync(file)) return { meta: {}, rows: [] };
  const meta = {}, rows = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    if (line.startsWith('#')) { const m = line.match(/^#\s*([^:：\s（(]+)[:：]\s*(.*)$/); if (m) meta[m[1].trim()] = m[2].trim(); continue; }
    const cells = line.split('\t');
    if (cells[0] === HEAD[0]) continue;
    rows.push(Object.fromEntries(HEAD.map((h, i) => [h, (cells[i] ?? '').trim()])));
  }
  return { meta, rows };
}

function writeTable(file, meta, rows) {
  mkdirSync(join(file, '..'), { recursive: true });
  const lines = [
    '# 网格扫街逐点结论（docs/sweep.md 第 3、5 步）。初看：对 / 不对 / 政府；验收：对 / 不对 / 政府 / 待办①–④（说明里写理由和条目号）。',
    ...Object.entries(meta).map(([k, v]) => `# ${k}: ${v}`),
    HEAD.join('\t'),
    ...rows.map((r) => HEAD.map((h) => (r[h] ?? '').replace(/[\t\n]/g, ' ')).join('\t')),
  ];
  writeFileSync(file, lines.join('\n') + '\n');
}

/** 拍完游戏一排后：每点每方向一行，已有的结论原样留着；记下这次拍游戏的时间。 */
export function mergeTable(root, id, entries) {
  const file = tablePath(root, id);
  const { meta, rows } = readTable(file);
  const key = (r) => `${r['点']}|${r['方向']}`;
  const old = new Map(rows.map((r) => [key(r), r]));
  const seen = new Set();
  for (const e of entries) { if (seen.has(key(e))) throw new Error(`结论表里点名重复：${e['点']} ${e['方向']}（grid-sweep.mjs 的 tileOf）`); seen.add(key(e)); }
  const next = entries.map((e) => {
    const r = old.get(key(e));
    return r ? { ...r, '对照图': e['对照图'] } : { ...e, '初看': '', '验收': '', '说明': '' };
  });
  // Rows for points no longer shot (ONLY= runs keep the rest) stay as they were.
  for (const r of rows) if (!next.some((n) => key(n) === key(r))) next.push(r);
  meta['游戏拍于'] = new Date().toISOString();
  writeTable(file, meta, next);
  return { file, rows: next.length, fresh: next.filter((r) => !r['初看']).length };
}

/** 这一格有名的街（结论表里不带「巷」、有两个点以上的路名），每条都要有现实表。 */
export function cellStreets(rows) {
  const n = new Map();
  for (const r of rows) {
    const m = r['点'].match(/^(.+)-(\d+)$/);
    if (m) n.set(m[1], (n.get(m[1]) ?? new Set()).add(m[2]));
  }
  return [...n].filter(([, ks]) => ks.size >= 2).map(([road]) => road);
}

/**
 * 一格能不能标 ✓（用户 11-07 定：数据关为准，看图抽查）：
 * 1. 这一格每条有名的街都有现实表 docs/sweep/<格>-<路>.tsv，`frontage-check.mjs` 逐行核对全过；
 * 2. 结论表每行初看、抽查（验收列）都填了，进待办的有理由和条目号；抽查判「不对」的不拦，但要在说明里写怎么处理的
 *    （表改了 / 游戏改了 / 现实表核过、游戏照表）；
 * 3. 游戏那一排是在最后一次生成数据之后拍的。
 */
export function gateCell(root, id, { check = true } = {}) {
  const problems = [];
  const file = tablePath(root, id);
  const { meta, rows } = readTable(file);
  if (!rows.length) return [`${id}：没有结论表 ${file}（先跑 grid-sweep.mjs ${id} both）`];
  for (const road of cellStreets(rows)) {
    const t = join(root, 'docs/sweep', `${id}-${road}.tsv`);
    if (!existsSync(t)) { problems.push(`${id} ${road}：没有现实表 ${t}（docs/sweep.md 第 3 步）`); continue; }
    if (!check) continue;
    const r = spawnSync(process.execPath, [join(root, 'scripts/frontage-check.mjs'), id, road], { cwd: root, encoding: 'utf8' });
    if (r.status !== 0) problems.push(`${id} ${road}：frontage-check 没过（${(r.stdout.match(/汇总[^\n]*/) ?? [r.stderr.trim().split('\n').pop()])[0]}）`);
  }
  for (const r of rows) {
    const where = `${id} ${r['点']} ${r['方向']}`;
    if (!FIRST.includes(r['初看'])) problems.push(`${where}：初看没填或不是 ${FIRST.join('/')}（「${r['初看']}」）`);
    if (!FINAL.includes(r['验收'])) problems.push(`${where}：抽查没填或不是 ${FINAL.join('/')}（「${r['验收']}」）`);
    else if (r['验收'] === '不对' && !/处理[:：]/.test(r['说明'])) problems.push(`${where}：抽查判「不对」，说明里写「处理：」表改了 / 游戏改了 / 现实表核过、游戏照表`);
    else if (r['验收'].startsWith('待办') && !/[BRGPVFTX]\d+/.test(r['说明'])) problems.push(`${where}：${r['验收']} 要在说明里写理由和 ISSUES 条目号`);
  }
  const data = join(root, 'public/data/suzhou-mini.json');
  const shot = Date.parse(meta['游戏拍于'] ?? '');
  if (!shot) problems.push(`${id}：表里没有「游戏拍于」，重拍游戏一排（grid-sweep.mjs ${id} game）`);
  else if (existsSync(data) && statSync(data).mtimeMs > shot) problems.push(`${id}：游戏一排拍于 ${meta['游戏拍于']}，之后又生成过数据（suzhou-mini.json），验收看的不是最后的样子；重拍再验收`);
  return problems;
}

/** sweep.md 进度表里扫完（✓）的格：格号、日期、条目号。 */
export function sweptCells(root) {
  const md = readFileSync(join(root, 'docs/sweep.md'), 'utf8');
  const out = [];
  for (const line of md.split('\n')) {
    const c = line.split('|').map((s) => s.trim());
    if (!/^[A-H]\d+$/.test(c[1] ?? '') || c[8] !== '✓') continue;
    out.push({ id: c[1], date: c[9], refs: [...new Set((c[10].split(/[：:]/)[0].match(/[BR]\d+/g) ?? []))] });
  }
  return out;
}

/** ISSUES 里某条（### B132 …）到下一条之前的正文。 */
function entryBody(issues, ref) {
  const m = issues.match(new RegExp(`^### ${ref}[ ：:（(].*$`, 'm'));
  if (!m) return null;
  const start = m.index + m[0].length;
  const next = issues.indexOf('\n### ', start), sec = issues.indexOf('\n## ', start);
  const end = Math.min(...[next, sec].filter((i) => i >= 0), issues.length);
  return issues.slice(start, end);
}

/** 一个加粗小节（- **没做**：…）下面的条数：有子弹的数子弹，没有就算 1。 */
function itemsUnder(body, label) {
  const out = [];
  const re = new RegExp(`^- \\*\\*${label}[^*]*\\*\\*[：:]?(.*)$`, 'gm');
  let m;
  while ((m = re.exec(body))) {
    const rest = body.slice(m.index + m[0].length);
    const subs = [];
    for (const line of rest.split('\n').slice(1)) { if (/^\s{2,}- /.test(line)) subs.push(line.trim().slice(2)); else if (line.trim()) break; }
    if (m[1].trim()) out.push(m[1].trim());
    out.push(...subs);
  }
  return out;
}

/** 扫街条目里不合规矩的留项：写成「没做」的，和进待办没标 ①–④ 类的。 */
export function leftovers(root) {
  const issues = readFileSync(join(root, 'docs/ISSUES.md'), 'utf8');
  const bad = [];
  for (const cell of sweptCells(root)) for (const ref of cell.refs) {
    const body = entryBody(issues, ref);
    if (!body) continue;
    for (const item of itemsUnder(body, '没做')) bad.push(`${cell.id} ${ref} 写成「没做」：${item.slice(0, 60)}`);
    for (const item of itemsUnder(body, '进待办')) if (!/^[①②③④]/.test(item)) bad.push(`${cell.id} ${ref} 进待办没标 ①–④：${item.slice(0, 60)}`);
  }
  return bad;
}

/** 这一天起扫完的格缺结论表或没过关。 */
export function ungated(root) {
  const bad = [];
  for (const cell of sweptCells(root)) if (cell.date >= TABLE_SINCE) for (const p of gateCell(root, cell.id)) bad.push(p);
  return bad;
}
