// 网格扫街的两道关（docs/sweep.md、ISSUES T31）：
//
// 1. 逐点结论表 docs/sweep/<格>.tsv：每个全景点每个方向一行，`grid-sweep.mjs <格> game|both` 拍完游戏那一排时
//    生成或补行（已填的保留）。「初看」改之前填，「验收」改完重拍后由没参与改的子代理填。
// 2. 待办留项：扫街条目（sweep.md 进度表里 ✓ 格的条目）不许写「没做」，进待办的每条要标 ①–④ 类（CLAUDE.md）。
//
// `node scripts/grid-sweep.mjs <格> gate` 和 `npm run check`（sweep-gate）都用这里。

import { cellSurface } from './surfaceDiff.mjs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { warp } from './miniWarp.mjs';
import { closestOnSegment } from './geometry.mjs';

/**
 * The columns (sweep-plan 第 4 步): 表行 the 现实表 rows each view sees near by (grid-sweep.mjs <格> rows); 数据 and 拍于
 * the map (suzhou-mini.json's sha1, first 8) and the time of the game picture the row was judged on, set when the game
 * row is shot. A verdict on another map's picture is void. Older tables without these read as empty.
 */
export const HEAD = ['点', '方向', '对照图', '表行', '初看', '验收', '数据', '拍于', '说明'];

/**
 * Which map a picture shows, the first 8 of a sha1. With a cell: only what of suzhou-mini.json lies in the cell's
 * box on the compact map and 60 m round it (buildings, infill houses, roads, plazas, green, water, places), so that
 * building another cell leaves this one's verdicts standing (sweep-plan 第 8 步: redoing D5 had voided all of B3's).
 * Trees, signs and markings aren't in it: the 路 and 设施 items wait for the road tables (第 9 步).
 */
export function dataHash(root, id) {
  const f = join(root, 'public/data/suzhou-mini.json');
  if (!existsSync(f)) return '';
  const raw = readFileSync(f);
  if (!id) return createHash('sha1').update(raw).digest('hex').slice(0, 8);
  const m = JSON.parse(raw), [x0, y0, x1, y1] = cellBox(id), M = 60;
  const corners = [];
  for (let i = 0; i <= 4; i++) for (const [x, y] of [[x0 + (x1 - x0) * i / 4, y0], [x0 + (x1 - x0) * i / 4, y1], [x0, y0 + (y1 - y0) * i / 4], [x1, y0 + (y1 - y0) * i / 4]]) corners.push(warp(x, y));
  const bx0 = Math.min(...corners.map((c) => c[0])) - M, bx1 = Math.max(...corners.map((c) => c[0])) + M;
  const by0 = Math.min(...corners.map((c) => c[1])) - M, by1 = Math.max(...corners.map((c) => c[1])) + M;
  const inBox = (x, y) => x >= bx0 && x <= bx1 && y >= by0 && y <= by1;
  const anyIn = (p) => { for (let i = 0; i + 1 < p.length; i += 2) if (inBox(p[i], p[i + 1])) return true; return false; };
  const h = createHash('sha1');
  for (const k of ['buildings', 'roads', 'plazas', 'green']) for (const o of m[k] ?? []) if (anyIn(o.p)) h.update(JSON.stringify(o));
  for (const o of [...(m.water?.polys ?? []), ...(m.water?.lines ?? [])]) if (anyIn(o.p)) h.update(JSON.stringify(o));
  for (const o of m.pois ?? []) if (inBox(o.x, o.y)) h.update(JSON.stringify(o));
  const inf = m.infill ?? [];
  for (let i = 0; i + 6 < inf.length; i += 7) if (inBox(inf[i], inf[i + 1])) h.update(inf.slice(i, i + 7).join(','));
  return h.digest('hex').slice(0, 8);
}
/** How far round a view's point on the compact map what is there counts for its verdict (the checklist looks ~30 m out). */
const VIEW_R = 50;
/**
 * Each view's map, the first 8 of a sha1 (the 数据 column): what of suzhou-mini.json lies within VIEW_R m of the point
 * on the compact map (buildings, infill houses, roads, plazas, green, water, places), keyed by the point's name as the
 * 结论表 has it. A verdict stands while its point's surroundings do: a fix at one junction no longer voids the whole
 * cell's (sweep-plan 第 8 步, 11-10: an 11 m road end at 廖家巷 had). `file`: another suzhou-mini.json to read.
 */
export function viewHashes(root, id, { file = join(root, 'public/data/suzhou-mini.json') } = {}) {
  const pf = join(root, 'data/cache/sweep', id, 'points.json');
  const out = new Map();
  if (!existsSync(file) || !existsSync(pf)) return out;
  const m = JSON.parse(readFileSync(file, 'utf8')), R = VIEW_R;
  for (const p of JSON.parse(readFileSync(pf, 'utf8'))) {
    if (!p.mini) continue;
    const [cx, cy] = p.mini;
    const near = (x, y) => Math.abs(x - cx) <= R && Math.abs(y - cy) <= R;
    const touches = (q) => { for (let i = 0; i + 1 < q.length; i += 2) { if (near(q[i], q[i + 1])) return true; if (i + 3 < q.length && closestOnSegment(cx, cy, q[i], q[i + 1], q[i + 2], q[i + 3])[2] <= R) return true; } return false; };
    const h = createHash('sha1');
    for (const k of ['buildings', 'plazas', 'green']) for (const o of m[k] ?? []) if (touches(o.p)) h.update(JSON.stringify(o));
    for (const o of m.water?.polys ?? []) if (touches(o.p)) h.update(JSON.stringify(o));
    // (A road or a river by the segments that come near: a long street trimmed at its far end isn't news here.)
    for (const o of [...(m.roads ?? []), ...(m.water?.lines ?? [])]) {
      const segs = [];
      for (let i = 0; i + 3 < o.p.length; i += 2) if (closestOnSegment(cx, cy, o.p[i], o.p[i + 1], o.p[i + 2], o.p[i + 3])[2] <= R) segs.push(o.p.slice(i, i + 4).join(','));
      if (segs.length) h.update(JSON.stringify({ ...o, p: segs }));
    }
    for (const o of m.pois ?? []) if (near(o.x, o.y)) h.update(JSON.stringify(o));
    const inf = m.infill ?? [];
    for (let i = 0; i + 6 < inf.length; i += 7) if (near(inf[i], inf[i + 1])) h.update(inf.slice(i, i + 7).join(','));
    out.set(`${p.road}-${p.k}${p.lane ? '巷' : ''}`, h.digest('hex').slice(0, 8));
  }
  return out;
}
/** 改之前看一遍的结论。 */
export const FIRST = ['对', '不对', '政府'];
/** 改完的结论：只有这几种能收尾；「不对」就得接着改。 */
export const FINAL = ['对', '不对', '政府', '待办①', '待办②', '待办③', '待办④'];
/** 这一天起扫完的格必须有完整的结论表（之前的格没有表，不追）。 */
export const TABLE_SINCE = '11-07';
/** How many of a cell's views two spot-checkers judge, at least (sweep-plan 第 5 步). */
export const SAMPLE = 1 / 3;

/** The grid (grid-sweep.mjs): 500 m cells of the real map, columns A–H west to east, rows 1–10 north to south. */
const CELL = 500, X0 = -2000, Y0 = -2550;
export const COLS = 'ABCDEFGH', ROWS = 10;
/** The cell's box in core metres: [x0, y0, x1, y1]. */
export function cellBox(id) {
  const col = COLS.indexOf(id[0].toUpperCase()), row = +id.slice(1);
  if (col < 0 || !(row >= 1 && row <= ROWS)) throw new Error(`没有 ${id} 这一格（A–H 列，1–10 行）`);
  const x0 = X0 + col * CELL, y1 = Y0 + (ROWS - row + 1) * CELL;
  return [x0, y1 - CELL, x0 + CELL, y1];
}

export const tablePath = (root, id) => join(root, 'docs/sweep', `${id}.tsv`);

/** data/cache/sweep/<格>/decisions.tsv: every decision on the cell, appended, never rewritten (sweep-plan 第 7 步). */
export const DECISION_COLS = ['时间', '阶段', '决定', '理由', '证据', '结果'];
export function appendDecision(root, id, d) {
  const dir = join(root, 'data/cache/sweep', id), f = join(dir, 'decisions.tsv');
  mkdirSync(dir, { recursive: true });
  const t = new Date(), at = new Date(t.getTime() - t.getTimezoneOffset() * 60e3).toISOString().slice(0, 16).replace('T', ' ');
  const clean = (v) => String(v ?? '').replace(/[\t\n]+/g, ' ').trim();
  const line = [at, ...DECISION_COLS.slice(1).map((c) => clean(d[c]))].join('\t') + '\n';
  if (!existsSync(f)) writeFileSync(f, DECISION_COLS.join('\t') + '\n');
  appendFileSync(f, line);
  return at;
}

export function readTable(file) {
  if (!existsSync(file)) return { meta: {}, rows: [] };
  const meta = {}, rows = [];
  // (Columns by the header line: older tables had 点 方向 对照图 初看 验收 说明 only.)
  let cols = ['点', '方向', '对照图', '初看', '验收', '说明'];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    if (line.startsWith('#')) { const m = line.match(/^#\s*([^:：\s（(]+)[:：]\s*(.*)$/); if (m) meta[m[1].trim()] = m[2].trim(); continue; }
    const cells = line.split('\t');
    if (cells[0] === HEAD[0]) { cols = cells.map((c) => c.trim()); continue; }
    const r = Object.fromEntries(HEAD.map((h) => [h, '']));
    cols.forEach((c, i) => { r[c] = (cells[i] ?? '').trim(); });
    rows.push(r);
  }
  return { meta, rows };
}

export function writeTable(file, meta, rows) {
  mkdirSync(join(file, '..'), { recursive: true });
  const lines = [
    '# 网格扫街逐点结论（docs/sweep.md 第 3、5 步）。初看：对 / 不对 / 政府；验收：对 / 不对 / 政府 / 待办①–④（说明里写理由和条目号）。表行：这个方向近处的现实表行；数据、拍于：判的那张游戏图的数据哈希和拍摄时间。',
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
  const now = new Date().toISOString(), cellHash = dataHash(root, id), views = viewHashes(root, id), voided = [];
  const next = entries.map((e) => {
    const r = old.get(key(e)), hash = views.get(e['点']) ?? cellHash;
    if (!r) return { ...Object.fromEntries(HEAD.map((h) => [h, ''])), ...e, '数据': hash, '拍于': now };
    // A new picture of another map: the old 验收 was about the old picture, void (to verdicts-old.tsv).
    if (r['验收'] && r['数据'] !== hash) { voided.push({ ...r }); return { ...r, '对照图': e['对照图'], '数据': hash, '拍于': now, '验收': '' }; }
    return { ...r, '对照图': e['对照图'], '数据': hash, '拍于': now };
  });
  // Rows for points no longer shot (ONLY= runs keep the rest) stay as they were.
  for (const r of rows) if (!next.some((n) => key(n) === key(r))) next.push(r);
  meta['游戏拍于'] = now;
  writeTable(file, meta, next);
  archiveVerdicts(root, id, voided, `重拍，这一格数据 ${cellHash}`);
  return { file, rows: next.length, fresh: next.filter((r) => !r['初看']).length, voided: voided.length };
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

/** 作废的判决挪到 data/cache/sweep/<格>/verdicts-old.tsv（只追加）：点、方向、初看、验收、数据、拍于、说明、归档于、原因。 */
export function archiveVerdicts(root, id, rows, why) {
  if (!rows.length) return 0;
  const f = join(root, 'data/cache/sweep', id, 'verdicts-old.tsv');
  mkdirSync(join(f, '..'), { recursive: true });
  const cols = ['点', '方向', '初看', '验收', '数据', '拍于', '说明'];
  const now = new Date().toISOString();
  const lines = rows.map((r) => [...cols.map((c) => (r[c] ?? '').replace(/[\t\n]/g, ' ')), now, why].join('\t'));
  const head = existsSync(f) ? '' : [...cols, '归档于', '原因'].join('\t') + '\n';
  writeFileSync(f, head + lines.join('\n') + '\n', { flag: 'a' });
  return rows.length;
}

/** 这一格的现实表（docs/sweep/<格>-<路>.tsv）的路名。 */
export const cellTables = (root, id) => readdirSync(join(root, 'docs/sweep')).map((f) => f.match(/^([A-H]\d+)-(.+)\.tsv$/)).filter((m) => m && m[1] === id).map((m) => m[2]);

/**
 * 一格能不能标 ✓（用户 11-07 定：数据关为准，看图抽查；sweep-plan 第 4 步加了表检和判决哈希）：
 * 1. 这一格每条有名的街都有现实表 docs/sweep/<格>-<路>.tsv（只有一行「无资料」的也算有表），过表检
 *    （`frontage-lint.mjs` 零错），`frontage-check.mjs` 逐行核对全过；
 * 2. 结论表近处没有现实表行的镜头初看填了（有表行的由表的核对代替），抽查（验收列）至少填了三分之一的镜头（两人盲判同一批，两人都判不对才记不对，sweep-verdicts.mjs 合判），进待办的有理由和条目号；抽查判「不对」的不拦，但要在说明里写怎么处理的
 *    （表改了 / 游戏改了 / 现实表核过、游戏照表）；
 * 3. 游戏那一排是在最后一次生成数据之后拍的；每行的判决是对着现在这份数据拍的图下的（「数据」列等于
 *    suzhou-mini.json 的哈希），不然判决失效。
 * 顺带写 data/cache/sweep/<格>/state.md：哪条街有表、表检几错、核对对几行、拍于何时、抽查进度、空白镜头。
 */
export function gateCell(root, id, { check = true } = {}) {
  const problems = [];
  const file = tablePath(root, id);
  const { meta, rows } = readTable(file);
  const state = [`# ${id} 扫街状态（grid-sweep.mjs ${id} gate 生成，${new Date().toISOString()}）`, ''];
  const hash = dataHash(root, id), views = viewHashes(root, id);
  const streets = rows.length ? cellStreets(rows) : [];
  const tables = new Set([...cellTables(root, id), ...streets]);
  state.push('## 现实表', '', '| 街 | 表 | 表检 | 核对 |', '|---|---|---|---|');
  for (const road of tables) {
    const t = join(root, 'docs/sweep', `${id}-${road}.tsv`);
    if (!existsSync(t)) {
      problems.push(`${id} ${road}：没有现实表 ${t}（docs/sweep.md 第 3 步）`);
      state.push(`| ${road} | **没有** | | |`);
      continue;
    }
    if (!check) { state.push(`| ${road} | 有 | | |`); continue; }
    const lint = spawnSync(process.execPath, [join(root, 'scripts/frontage-lint.mjs'), id, road], { cwd: root, encoding: 'utf8' });
    const lintLine = (lint.stdout.match(/表检[^\n]*：([^\n]*)/) ?? [, lint.stderr.trim().split('\n').pop()])[1];
    if (lint.status !== 0) problems.push(`${id} ${road}：表检没过（${lintLine}）`);
    const r = spawnSync(process.execPath, [join(root, 'scripts/frontage-check.mjs'), id, road], { cwd: root, encoding: 'utf8' });
    const sum = (r.stdout.match(/汇总：([^\n]*)/) ?? [, r.stderr.trim().split('\n').pop()])[1];
    if (r.status !== 0) problems.push(`${id} ${road}：frontage-check 没过（${sum}）`);
    state.push(`| ${road} | 有 | ${lintLine} | ${sum} |`);
  }
  if (!rows.length) {
    problems.unshift(`${id}：没有结论表 ${file}（先跑 grid-sweep.mjs ${id} both）`);
    state.push('', '## 结论表', '', `没有（先跑 grid-sweep.mjs ${id} both）`);
    writeState(root, id, state);
    return problems;
  }
  let stale = 0;
  // (Spot-checked, not every view: a third of them at least, sweep-plan 第 5 步; the rest may stay empty.)
  const judged = rows.filter((r) => r['验收']).length;
  if (judged < Math.ceil(rows.length * SAMPLE)) problems.push(`${id}：抽查了 ${judged}/${rows.length} 个镜头，不到三分之一（${Math.ceil(rows.length * SAMPLE)}）`);
  for (const r of rows) {
    const where = `${id} ${r['点']} ${r['方向']}`;
    // (A view with 现实表 rows near by has had its first look in the table's check (sweep-plan 第 5、8 步); only the
    // ones with none need a person's 初看.)
    if (!r['表行'] && !FIRST.includes(r['初看'])) problems.push(`${where}：初看没填或不是 ${FIRST.join('/')}（「${r['初看']}」）`);
    if (!r['验收']) continue;
    if (!FINAL.includes(r['验收'])) problems.push(`${where}：抽查不是 ${FINAL.join('/')}（「${r['验收']}」）`);
    else if (r['数据'] !== (views.get(r['点']) ?? hash)) { stale++; problems.push(`${where}：抽查判决失效，判的是数据 ${r['数据'] || '（没记）'} 的图，这个点附近现在是 ${views.get(r['点']) ?? hash}；重拍重判`); }
    else if (r['验收'] === '不对' && !/处理[:：]/.test(r['说明'])) problems.push(`${where}：抽查判「不对」，说明里写「处理：」表改了 / 游戏改了 / 现实表核过、游戏照表`);
    else if (r['验收'].startsWith('待办') && !/[BRGPVFTX]\d+/.test(r['说明'])) problems.push(`${where}：${r['验收']} 要在说明里写理由和 ISSUES 条目号`);
  }
  const data = join(root, 'public/data/suzhou-mini.json');
  const shot = Date.parse(meta['游戏拍于'] ?? '');
  if (!shot) problems.push(`${id}：表里没有「游戏拍于」，重拍游戏一排（grid-sweep.mjs ${id} game）`);
  // (Built again since then is told by the 数据 column, each view's own hash (viewHashes): the file's time said so for
  // every cell at once, sweep-plan 第 8 步.)
  // (Sweep-plan 第 6 步: the cell's tiles drawn from above agree with the data, as the last surface-diff run found, T38.)
  const surface = cellSurface(root, id);
  problems.push(...surface);
  state.push('', '## 俯视像素核对', '', surface.length ? surface.slice(0, 10).map((p) => `- ${p}`).join('\n') : '- 这格的块都对着现在的数据跑过，白名单外 0 片');
  const n = (f) => rows.filter(f).length;
  state.push('', '## 结论表', '',
    `- 游戏拍于 ${meta['游戏拍于'] ?? '（没拍）'}；这一格的数据 ${hash}，图附近的数据没变过的 ${n((r) => r['数据'] === (views.get(r['点']) ?? hash))}/${rows.length} 行`,
    `- 带表行的镜头 ${n((r) => r['表行'])}/${rows.length}；空白镜头（近处没有表行）${n((r) => !r['表行'])}`,
    `- 初看填了 ${n((r) => r['初看'])}/${rows.length}；抽查填了 ${n((r) => r['验收'])}（对 ${n((r) => r['验收'] === '对')}、不对 ${n((r) => r['验收'] === '不对')}、待办 ${n((r) => r['验收'].startsWith('待办'))}），失效 ${stale}`,
    '', `## 能不能标 ✓：${problems.length ? `不能，${problems.length} 条` : '能'}`, '', ...problems.slice(0, 30).map((p) => `- ${p}`), problems.length > 30 ? `- ……共 ${problems.length} 条` : '');
  if (!rows.some((r) => r['表行'])) state.push('', `空白镜头列表：先跑 grid-sweep.mjs ${id} rows`);
  else state.push('', '空白镜头：' + rows.filter((r) => !r['表行']).map((r) => `${r['点']}${r['方向']}`).join('、'));
  writeState(root, id, state);
  return problems;
}

function writeState(root, id, lines) {
  const dir = join(root, 'data/cache/sweep', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'state.md'), lines.join('\n') + '\n');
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
