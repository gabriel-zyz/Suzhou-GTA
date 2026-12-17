// 网格扫街的两道关（docs/sweep.md、ISSUES T31）：
//
// 1. 逐点结论表 docs/sweep/<格>.tsv：每个全景点每个方向一行，`grid-sweep.mjs <格> game|both` 拍完游戏那一排时
//    生成或补行（已填的保留）。「初看」改之前填；抽查的判决按楼、路、设施三类分开记（CLASSES），各带各的数据哈希。
//    过关（gateCell）只看脚本核得出来的；两人盲判的抽查是圈末的事（finalCell、ringsDue），sweep-plan 四、「验收规矩」。
// 2. 待办留项：扫街条目（sweep.md 进度表里 ✓ 格的条目）不许写「没做」，进待办的每条要标 ①–④ 类（CLAUDE.md）。
//
// `node scripts/grid-sweep.mjs <格> gate` 和 `npm run check`（sweep-gate）都用这里。

import { cellSurface } from './surfaceDiff.mjs';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { codeMismatch, dataMismatch, mini, warp } from './miniWarp.mjs';
import { core as PANO_CORE } from './baiduPano.mjs';
import { checkTable, tableFile } from './frontageCheck.mjs';
import { lintTable } from './frontageLint.mjs';
import { checkRoadTable } from './roadCheck.mjs';
import { lintRoadTable } from './roadLint.mjs';
import { closestOnSegment } from './geometry.mjs';
import { FRONTAGE_TABLE_RE, ROAD_TABLE_RE, streetKey } from './frontageTable.mjs';
import { cellLandmarks, gradeReport } from './rowGrade.mjs';

/**
 * The three classes a spot check's verdict comes in, each with its own data hash: a road's new centre line voids the
 * 路 verdicts near it and leaves the houses' standing (sweep-plan 四、「验收规矩」, 11-11: one field added to the roads
 * had voided 32 views' verdicts on houses). A judge's note names the items it found wrong, and those say which class.
 */
export const CLASSES = ['楼', '路', '设施'];
export const ITEM_RE = { '楼': /楼[1-5]/, '路': /路[12]/, '设施': /设施/ };
/**
 * The columns: 表行 the 现实表 rows each view sees near by (grid-sweep.mjs <格> rows); 楼, 路, 设施 the spot check's
 * verdict on each class; 判于 the data each of the three was judged on and 数据 the data of the game picture the row has
 * now (three hashes, 楼/路/设施, viewHashes), 拍于 when it was shot. A class's verdict is current while its part of 判于
 * is this point's hash today. Older tables (one 验收 column, one hash) are split when read (splitLegacy).
 */
export const HEAD = ['点', '方向', '对照图', '表行', '初看', ...CLASSES, '判于', '数据', '拍于', '说明'];
/** One class's part of a 判于 or 数据 cell ('a/b/c'). */
export const hashPart = (cell, c) => (cell ?? '').split('/')[CLASSES.indexOf(c)] ?? '';
export const setHashPart = (cell, c, v) => { const p = CLASSES.map((k) => hashPart(cell, k) || '-'); p[CLASSES.indexOf(c)] = v || '-'; return p.join('/'); };
/** The classes of a row whose verdict was given on other data than `now` (this point's 'a/b/c' today). */
export const staleClasses = (r, now) => CLASSES.filter((c) => r[c] && hashPart(r['判于'], c) !== hashPart(now, c));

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
 * What of suzhou-mini.json each class's verdict looks at. Flat layers: [key, numbers each, where x is].
 * 楼: the houses and what stands in their row (courts, green, water, walls, sites). 路: the roads with all they carry
 * (lanes, lines, stretches) and the paint. 设施: trees, lamps, poles, shelters and what the sweep found on the streets.
 */
const POLYS = { '楼': ['buildings', 'plazas', 'green'], '路': [], '设施': [] };
const FLAT = {
  '楼': [['infill', 7, 0], ['yardWalls', 4, 0], ['streetWalls', 5, 0], ['sites', 7, 0]],
  '路': [['paintMarks', 6, 1], ['yellowBoxes', 5, 0]],
  '设施': [['trees', 4, 0], ['lamps', 3, 0], ['lanterns', 3, 0], ['poles', 4, 0], ['finds', 7, 0], ['busStops', 6, 0], ['amenities', 5, 0]],
};
/**
 * Each view's data, three hashes 'a/b/c' (CLASSES; the first 8 of a sha1 each): what of suzhou-mini.json lies within
 * VIEW_R m of the point on the compact map, keyed by the point's name as the 结论表 has it. A verdict stands while its
 * class's surroundings do: a fix at one junction doesn't void the whole cell's (sweep-plan 第 8 步, 11-10: an 11 m road
 * end at 廖家巷 had), nor a road's paint the houses' (11-11). `file`: another suzhou-mini.json to read.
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
    const hs = Object.fromEntries(CLASSES.map((c) => [c, createHash('sha1')]));
    for (const c of CLASSES) {
      for (const k of POLYS[c]) for (const o of m[k] ?? []) if (touches(o.p)) hs[c].update(JSON.stringify(o));
      for (const [k, n, at] of FLAT[c]) { const a = m[k] ?? []; for (let i = 0; i + n <= a.length; i += n) if (near(a[i + at], a[i + at + 1])) hs[c].update(k + a.slice(i, i + n).join(',')); }
    }
    for (const o of m.water?.polys ?? []) if (touches(o.p)) hs['楼'].update(JSON.stringify(o));
    for (const o of m.pois ?? []) if (near(o.x, o.y)) hs['楼'].update(JSON.stringify(o));
    // (A road or a river by the segments that come near: a long street trimmed at its far end isn't news here.)
    for (const o of [...(m.roads ?? []), ...(m.water?.lines ?? [])]) {
      const segs = [];
      for (let i = 0; i + 3 < o.p.length; i += 2) if (closestOnSegment(cx, cy, o.p[i], o.p[i + 1], o.p[i + 2], o.p[i + 3])[2] <= R) segs.push(o.p.slice(i, i + 4).join(','));
      if (segs.length) hs['路'].update(JSON.stringify({ ...o, p: segs }));
    }
    out.set(`${p.road}-${p.k}${p.lane ? '巷' : ''}`, CLASSES.map((c) => hs[c].digest('hex').slice(0, 8)).join('/'));
  }
  return out;
}
/** 改之前看一遍的结论。 */
export const FIRST = ['对', '不对', '政府'];
/** 改完的结论：只有这几种能收尾；「不对」就得接着改。 */
export const FINAL = ['对', '不对', '政府', '待办①', '待办②', '待办③', '待办④'];
/** 这一天起扫完的格必须有完整的结论表（之前的格没有表，不追）。 */
export const TABLE_SINCE = '11-07';
/** How many of a cell's views two spot-checkers judge at a ring's end, at least, in each class (sweep-plan 第 5 步). */
export const SAMPLE = 1 / 3;
/** How many views of a cell are looked at once it is built, to find what the game draws wrong everywhere (抽样、打分). */
export const LOOK = 20;
/** 处理 recorded as 游戏改了 from this time on names the check that would catch it again (「核对：」, sweep-verdicts.mjs). */
export const RULE_SINCE = '2026-11-11 08:45';

// (The grid and the ✓ cells live in sweepCells.mjs, which the generator imports instead of this file, T54.)
import { cellBox, COLS, ROWS, sweptCells } from './sweepCells.mjs';
export { cellBox, COLS, ROWS, sweptCells };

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
    if (cols.includes('验收')) splitLegacy(r);
    rows.push(r);
  }
  return { meta, rows };
}

/**
 * A row of an older table: one 验收 for all eight items, one hash. 对 stands for the three classes; 不对 or 待办 goes
 * to the classes both judges named an item of (either's, or all three, when the note doesn't say) and the rest are 对.
 */
function splitLegacy(r) {
  const v = r['验收'], old = r['数据'];
  delete r['验收'];
  if (old && !old.includes('/')) r['数据'] = CLASSES.map(() => old).join('/');
  if (!v) return;
  let named = CLASSES;
  if (v !== '对' && v !== '政府') {
    const note = (r['说明'].split('｜验收：')[1] ?? r['说明']).split('｜处理')[0];
    const two = note.match(/^甲：(.*?)；乙：(.*)$/);
    const both = two ? CLASSES.filter((c) => ITEM_RE[c].test(two[1]) && ITEM_RE[c].test(two[2])) : [];
    const either = CLASSES.filter((c) => ITEM_RE[c].test(note));
    named = both.length ? both : either.length ? either : CLASSES;
  }
  for (const c of CLASSES) r[c] = named.includes(c) ? v : '对';
  r['判于'] = r['数据'];
}

export function writeTable(file, meta, rows) {
  mkdirSync(join(file, '..'), { recursive: true });
  const lines = [
    '# 网格扫街逐点结论（docs/sweep.md 第 3、7 步）。初看：对 / 不对 / 政府；楼、路、设施：抽查按类的判决，对 / 不对 / 政府 / 待办①–④（说明里写理由和条目号）。表行：这个方向近处的现实表行；判于：三类各自判的那份数据；数据、拍于：现在这张游戏图的数据哈希（楼/路/设施）和拍摄时间。',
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
  const now = new Date().toISOString(), cell = dataHash(root, id), cellHash = CLASSES.map(() => cell).join('/'), views = viewHashes(root, id);
  // (A new picture leaves the verdicts be: each keeps the data it was given on in 判于, and which of them are stale is
  // read from that, class by class.)
  const next = entries.map((e) => {
    const r = old.get(key(e)), hash = views.get(e['点']) ?? cellHash;
    if (!r) return { ...Object.fromEntries(HEAD.map((h) => [h, ''])), ...e, '数据': hash, '拍于': now };
    return { ...r, '对照图': e['对照图'], '数据': hash, '拍于': now };
  });
  // Rows for points no longer shot (ONLY= runs keep the rest) stay as they were.
  for (const r of rows) if (!next.some((n) => key(n) === key(r))) next.push(r);
  meta['游戏拍于'] = now;
  writeTable(file, meta, next);
  return { file, rows: next.length, fresh: next.filter((r) => !r['初看']).length, stale: next.filter((r) => staleClasses(r, r['数据']).length).length };
}

/** How far from a panorama point a road of the real map may be and still be the one it stands on (Baidu's points lie
 * 0–5 m off OSM's lines; 诗巷's next street is 15 m off). */
export const NEAR = 10;
/** The kinds of street a cell needs tables for (T44): 有名 the named streets with two road points or more (the rule
 * before 11-12), ② named lanes with one point or only 巷 points, ① lanes OSM has without a name, ③ lanes OSM hasn't got. */
export const NEED_KINDS = ['有名', '①', '②', '③'];
let coreCache = null;
const coreOf = (root) => coreCache ??= JSON.parse(readFileSync(join(root, 'data/suzhou-core.json'), 'utf8'));
/** The real map's road nearest (x, y) within NEAR m: { r, d } or null; `only` filters. */
function nearestRoad(core, x, y, only = () => true) {
  let best = null;
  for (const r of core.roads) {
    if (!only(r)) continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const d = closestOnSegment(x, y, ...r.p.slice(i, i + 4))[2];
      if (d <= NEAR && (!best || d < best.d)) best = { r, d };
    }
  }
  return best;
}

/**
 * Every street and lane of the cell with a panorama point (data/cache/sweep/<格>/points.json, else the 结论表's 点 names)
 * and the tables it needs (用户 11-12, T44): [{ table, kind (NEED_KINDS), points: ['碧凤坊-2', ...], ways, problem }].
 * `table` is the name its two tables go by, <格>-<table>.tsv and -路面.tsv: the street's name, or 无名3 for a lane
 * registered in docs/sweep/无名路.tsv. Where none can be named yet, `problem` says what to do first (register the way,
 * put Baidu's name in OSM_NAMES, draw the lane into data/extra-ways.json) and `table` is null.
 */
export function cellNeeds(root, id, rows = []) {
  const pf = join(root, 'data/cache/sweep', id, 'points.json');
  const pts = existsSync(pf) ? JSON.parse(readFileSync(pf, 'utf8')).map((p) => ({ tile: `${p.road}-${p.k}${p.lane ? '巷' : ''}`, road: p.road, lane: !!p.lane, x: p.x, y: p.y })) : [];
  for (const r of rows) {
    const m = r['点'].match(/^(.+)-(\d+)(巷)?$/);
    if (m && !pts.some((p) => p.tile === r['点'])) pts.push({ tile: r['点'], road: m[1], lane: !!m[3] });
  }
  // (Points data/extra-ways.json's notLanes says stand in no lane — a car park, a yard — need none.)
  const ef = join(root, 'data/extra-ways.json');
  const notLanes = new Set((existsSync(ef) ? JSON.parse(readFileSync(ef, 'utf8')).notLanes ?? [] : []).filter((n) => n['格'] === id).map((n) => n['点']));
  for (let i = pts.length - 1; i >= 0; i--) if (notLanes.has(pts[i].tile)) pts.splice(i, 1);
  const core = coreOf(root), keys = new Set(core.roads.map((r) => streetKey(r, core.names)).filter(Boolean));
  const out = new Map();
  const need = (key, o) => {
    let n = out.get(key);
    if (!n) out.set(key, (n = { table: o.table ?? null, kind: o.kind, points: [], ways: new Set(), problem: o.problem ?? '' }));
    else if (NEED_KINDS.indexOf(o.kind) < NEED_KINDS.indexOf(n.kind)) n.kind = o.kind;
    return n;
  };
  const byRoad = new Map();
  for (const p of pts) byRoad.set(p.road, [...(byRoad.get(p.road) ?? []), p]);
  for (const [road, list] of byRoad) {
    if (road !== '无名巷' && keys.has(road)) {
      const kind = new Set(list.filter((p) => !p.lane).map((p) => p.tile)).size >= 2 ? '有名' : '②';
      need(road, { table: road, kind }).points.push(...list.map((p) => p.tile));
      continue;
    }
    for (const p of list) {
      const q = p.x == null ? null : nearestRoad(core, p.x, p.y);
      const at = p.x == null ? '' : `（${p.x.toFixed(0)},${p.y.toFixed(0)}）`;
      let n;
      if (q?.r.sk) n = need(q.r.sk, { table: q.r.sk, kind: '①' });
      else if (q && q.r.n >= 0) n = need(core.names[q.r.n], { table: core.names[q.r.n], kind: '②' });
      else if (q && road !== '无名巷') {
        n = need(`way ${q.r.i}`, { kind: '①', problem: `OSM 有路没名字，百度叫「${road}」：way ${q.r.i} 写进 build-world.mjs 的 OSM_NAMES，跑 build-world（T44）` });
        n.ways.add(q.r.i);
      } else if (q) {
        n = need(`way ${q.r.i}`, { kind: '①', problem: `OSM 有路没名字、百度也没有：way ${q.r.i} 登记进 docs/sweep/无名路.tsv（无名<序号>），跑 build-world（T44）` });
        n.ways.add(q.r.i);
      } else if (p.x == null) n = need(road, { kind: road === '无名巷' ? '①' : '③', problem: `点没有坐标（没有 data/cache/sweep/${id}/points.json）：先跑 grid-sweep.mjs ${id} both` });
      else n = need(`${road}@${Math.round(p.x / 30)},${Math.round(p.y / 30)}`, { kind: '③', problem: `现实地图 ${NEAR} m 内没有路${at}：照卫星图（sat-view.mjs）看：是巷就量折线补进 data/extra-ways.json${road === '无名巷' ? '（无名的再登记进 docs/sweep/无名路.tsv）' : `，名字「${road}」`}，跑 build-world；不是巷（停车场、院子）记进它的 notLanes（T44）` });
      n.points.push(p.tile + at);
    }
  }
  return [...out.values()].map((n) => ({ ...n, ways: [...n.ways] }));
}
/** 作废的判决挪到 data/cache/sweep/<格>/verdicts-old.tsv（只追加）：点、方向、初看、验收、数据、拍于、说明、归档于、原因。 */
export function archiveVerdicts(root, id, rows, why) {
  if (!rows.length) return 0;
  const f = join(root, 'data/cache/sweep', id, 'verdicts-old.tsv');
  mkdirSync(join(f, '..'), { recursive: true });
  const cols = ['点', '方向', '初看', '验收', '数据', '拍于', '说明'];
  const now = new Date().toISOString();
  // (The file's columns are the older table's: 验收 holds the three classes' verdicts, 数据 what they were judged on.)
  const flat = (r) => ({ ...r, '验收': r['验收'] ?? CLASSES.filter((c) => r[c]).map((c) => `${c}:${r[c]}`).join(' '), '数据': r['判于'] || r['数据'] });
  const lines = rows.map(flat).map((r) => [...cols.map((c) => (r[c] ?? '').replace(/[\t\n]/g, ' ')), now, why].join('\t'));
  const head = existsSync(f) ? '' : [...cols, '归档于', '原因'].join('\t') + '\n';
  writeFileSync(f, head + lines.join('\n') + '\n', { flag: 'a' });
  return rows.length;
}

/** 这一格的现实表（docs/sweep/<格>-<路>.tsv）的路名。 */
export const cellTables = (root, id) => readdirSync(join(root, 'docs/sweep')).map((f) => f.match(FRONTAGE_TABLE_RE)).filter((m) => m && m[1] === id).map((m) => m[2]);

/** 这一格的路面表（docs/sweep/<格>-<路>-路面.tsv）的路名。 */
export const cellRoadTables = (root, id) => readdirSync(join(root, 'docs/sweep')).map((f) => f.match(ROAD_TABLE_RE)).filter((m) => m && m[1] === id).map((m) => m[2]);

/** A row's 处理 note covers class c: 「处理：」 for the whole row (older rows) or 「处理（楼、路）：」 by class. */
export const handled = (note, c) => note.split('｜').some((p) => /^处理[:：]/.test(p) || (/^处理（[^）]*）[:：]/.test(p) && p.slice(0, p.indexOf('）')).includes(c)));

/**
 * 一格能不能标 ✓：只看脚本核得出来的（用户 11-11 定，sweep-plan 四、「验收规矩」。原来抽查判决过期也拦，生成器全城共用，
 * 改一格前面的格就得重拍重判：B3 判了六轮）：
 * 1. 这一格每条有全景点的街和巷（cellNeeds：有名的、无名的 无名<序号>、OSM 没有补进来的，T44）都有现实表
 *    docs/sweep/<格>-<路>.tsv 和路面表（只有一行「无资料」的也算有表），过表检
 *    （`frontage-lint.mjs` 零错），`frontage-check.mjs` 逐行核对全过；有路面表的街，路面表也表检零错、核对全过；
 * 2. 结论表近处没有现实表行的镜头初看填了（有表行的由表的核对代替）；盖完抽样看过图（LOOK 个镜头，两人盲判，
 *    sweep-verdicts.mjs 抽样、打分），为的是找全城性的画法毛病；
 * 3. 已有的判决合规矩：判「不对」的那一类在说明里写了怎么处理的（表改了 / 游戏改了 / 现实表核过、游戏照表），
 *    RULE_SINCE 之后记「游戏改了」的写了「核对：」哪条规则管它；进待办的有理由和条目号；
 * 4. 俯视像素核对白名单外 0 片。
 * 判决是不是对着现在的数据（过期）不在这里拦，是圈末抽查的事（finalCell）。
 * 顺带写 data/cache/sweep/<格>/state.md：哪条街有表、表检几错、核对对几行、拍于何时、三类各判了多少、过期多少。
 */
export function gateCell(root, id, { check = true, state: keepState = true } = {}) {
  const problems = [];
  // (Rows are not judged on a map, warp and core of different runs: one line says so instead of a pile of 不对, T45.)
  const m = mini(), reps = new Map();
  // (Nor on a map the generator's code as it is now did not make: R9, T52.)
  const mixed = check ? dataMismatch(m) ?? codeMismatch(m) : null;
  if (mixed) { problems.push(`${id}：${mixed}`); check = false; }
  const file = tablePath(root, id);
  const { meta, rows } = readTable(file);
  const state = [`# ${id} 扫街状态（grid-sweep.mjs ${id} gate 生成，${new Date().toISOString()}）`, ''];
  if (!keepState) state.skip = true;
  const cell = dataHash(root, id), hash = CLASSES.map(() => cell).join('/'), views = viewHashes(root, id);
  // (Every street and lane with a panorama point, named or not, in OSM or not: 用户 11-12, T44. Before, only the named
  // streets with two road points: E5's spot check found the lanes without tables all wrong.)
  const needs = cellNeeds(root, id, rows);
  for (const n of needs) if (n.problem) problems.push(`${id} ${n.points.slice(0, 3).join('、')}${n.points.length > 3 ? '……' : ''}（${n.kind}）：${n.problem}`);
  const tables = new Set([...cellTables(root, id), ...needs.filter((n) => n.table).map((n) => n.table)]);
  state.push('## 现实表', '', '| 街 | 表 | 表检 | 核对 |', '|---|---|---|---|');
  for (const road of tables) {
    const t = join(root, 'docs/sweep', `${id}-${road}.tsv`);
    if (!existsSync(t)) {
      problems.push(`${id} ${road}：没有现实表 ${t}（docs/sweep.md 第 3 步）`);
      state.push(`| ${road} | **没有** | | |`);
      continue;
    }
    if (!check) { state.push(`| ${road} | 有 | | |`); continue; }
    // (In this process, one check per table, the lint's handed on and kept for the baseline below: two node processes
    // per table each reading the map again and checking it twice took minutes a cell, T50. Same lines as the CLIs.)
    const { lintLine, lintOk, sum, ok } = inProcess(m, id, road, false, reps);
    if (!lintOk) problems.push(`${id} ${road}：表检没过（${lintLine}）`);
    if (!ok) problems.push(`${id} ${road}：frontage-check 没过（${sum}）`);
    state.push(`| ${road} | 有 | ${lintLine} | ${sum} |`);
  }
  // (Every named street also has a 路面表, sweep-plan 第 9 步: the lanes, lines and kerbs are judged from the table, not
  // from pictures, T43.)
  for (const road of new Set([...tables, ...cellRoadTables(root, id)])) {
    const t = join(root, 'docs/sweep', `${id}-${road}-路面.tsv`);
    if (!existsSync(t)) {
      problems.push(`${id} ${road}：没有路面表 ${t}（docs/sweep/roles/记路面表.md）`);
      state.push(`| ${road}（路面） | **没有** | | |`);
      continue;
    }
    if (!check) { state.push(`| ${road}（路面） | 有 | | |`); continue; }
    const { lintLine, lintOk, sum, ok } = inProcess(m, id, road, true, reps);
    if (!lintOk) problems.push(`${id} ${road} 路面表：表检没过（${lintLine}）`);
    if (!ok) problems.push(`${id} ${road} 路面表：核对没过（${sum}）`);
    state.push(`| ${road}（路面） | 有 | ${lintLine} | ${sum} |`);
  }
  if (!rows.length) {
    problems.unshift(`${id}：没有结论表 ${file}（先跑 grid-sweep.mjs ${id} both）`);
    state.push('', '## 结论表', '', `没有（先跑 grid-sweep.mjs ${id} both）`);
    writeState(root, id, state);
    return problems;
  }
  // (Looked at once built, LOOK views of them: what the game draws wrong everywhere shows in a few. Stale ones count:
  // it is a look, not a regression check. 新口径 T57: only a cell with a landmark of tiers 1–3 in it, rowGrade.mjs.)
  const looked = rows.filter((r) => CLASSES.some((c) => r[c])).length;
  const marks = cellLandmarks(m, id);
  state.push('', `## 地标（一至三级）：${marks.length ? marks.map((l) => `${l.name}（${l.tier}级）`).join('、') : '没有：盲判和圈末抽查不用做（T57）'}`);
  if (marks.length && looked < Math.min(LOOK, rows.length)) problems.push(`${id}：盖完抽样看过图的镜头 ${looked} 个，不到 ${Math.min(LOOK, rows.length)}（sweep-verdicts.mjs ${id} 抽样 ${LOOK}、打分）`);
  for (const r of rows) {
    const where = `${id} ${r['点']} ${r['方向']}`;
    // (A view with 现实表 rows near by has had its first look in the table's check (sweep-plan 第 5、8 步); only the
    // ones with none need a person's 初看.)
    if (!r['表行'] && !FIRST.includes(r['初看'])) problems.push(`${where}：初看没填或不是 ${FIRST.join('/')}（「${r['初看']}」）`);
    for (const c of CLASSES) {
      const v = r[c];
      if (!v) continue;
      if (!FINAL.includes(v)) problems.push(`${where}：${c} 的抽查不是 ${FINAL.join('/')}（「${v}」）`);
      else if (v === '不对' && !handled(r['说明'], c)) problems.push(`${where}：${c} 抽查判「不对」，用 sweep-verdicts.mjs ${id} 处理 记：表改了 / 游戏改了 / 核过无误 / 待办`);
      else if (v.startsWith('待办') && !/[BRGPVFTX]\d+/.test(r['说明'])) problems.push(`${where}：${c} ${v} 要在说明里写理由和 ISSUES 条目号`);
    }
    // (A fix to the game names the check that catches the fault next time, or says why none can: judging pictures
    // again is no way to find a regression, sweep-plan 四.)
    for (const p of r['说明'].split('｜')) {
      const at = p.match(/^处理.*游戏改了.*（decisions (\d{4}-\d\d-\d\d \d\d:\d\d)）/);
      if (at && at[1] >= RULE_SINCE && !/核对[:：]/.test(p)) problems.push(`${where}：处理记了「游戏改了」，没写「核对：」哪条规则管它复发`);
    }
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
  const n = (f) => rows.filter(f).length, now = (r) => views.get(r['点']) ?? hash;
  const final = marks.length ? finalProblems(id, rows, views, hash) : [];
  state.push('', '## 结论表', '',
    `- 游戏拍于 ${meta['游戏拍于'] ?? '（没拍）'}；图对着现在数据的 ${n((r) => r['数据'] === now(r))}/${rows.length} 行`,
    `- 带表行的镜头 ${n((r) => r['表行'])}/${rows.length}；空白镜头（近处没有表行）${n((r) => !r['表行'])}`,
    `- 初看填了 ${n((r) => r['初看'])}/${rows.length}；抽样看过图的镜头 ${looked}`,
    '', '| 类 | 判了 | 对 | 不对 | 待办 | 过期（数据变了） |', '|---|---|---|---|---|---|',
    ...CLASSES.map((c) => `| ${c} | ${n((r) => r[c])} | ${n((r) => r[c] === '对')} | ${n((r) => r[c] === '不对')} | ${n((r) => r[c].startsWith('待办'))} | ${n((r) => staleClasses(r, now(r)).includes(c))} |`),
    '', `## 能不能标 ✓：${problems.length ? `不能，${problems.length} 条` : '能'}`, '', ...problems.slice(0, 30).map((p) => `- ${p}`), problems.length > 30 ? `- ……共 ${problems.length} 条` : '',
    '', `## 圈末抽查（grid-sweep.mjs ${id} final）：${final.length ? `还差 ${final.length} 条` : '够了'}`, '', ...final.slice(0, 12).map((p) => `- ${p}`));
  if (!rows.some((r) => r['表行'])) state.push('', `空白镜头列表：先跑 grid-sweep.mjs ${id} rows`);
  else state.push('', '空白镜头：' + rows.filter((r) => !r['表行']).map((r) => `${r['点']}${r['方向']}`).join('、'));
  writeState(root, id, state);
  // (Through the gate on today's data: what each table checks to now is what later runs are held to, T45. The checks
  // just made are the baseline's, not made a third time.)
  if (check && !problems.length) writeBaseline(root, id, { m, reps });
  return problems;
}

/**
 * One table's lint and check in this process, as frontage-lint.mjs and frontage-check.mjs print them for gateCell
 * (the text after 「表检 …：」 and after 「汇总：」, or the error's last line): { lintLine, lintOk, sum, ok }. The check
 * goes into `reps` under tableNow's key.
 */
function inProcess(m, id, road, roadTable, reps) {
  const last = (e) => String(e?.message ?? e).trim().split('\n').pop();
  let lintLine, lintOk, sum, ok;
  try {
    const l = roadTable ? lintRoadTable(PANO_CORE, id, road) : lintTable(m, PANO_CORE, id, road, { table: tableFile(id, road) });
    lintLine = `${l.errors.length} 错，${l.hints.length} 条提示${l.skipped ? `（${l.skipped.why}，跳过 ${l.skipped.n} 行要读缩小版的提示：压路、开不了店、撞地标）` : ''}`;
    lintOk = !l.errors.length;
    if (l.rep) reps.set(`${id}-${road}`, l.rep);
  } catch (e) { lintLine = last(e.stack ?? e); lintOk = false; }
  try {
    const key = `${id}-${road}${roadTable ? '-路面' : ''}`;
    const rep = reps.get(key) ?? (roadTable ? checkRoadTable(m, PANO_CORE, id, road) : checkTable(m, PANO_CORE, id, road, { table: tableFile(id, road) }));
    if (rep.error) { sum = last(rep.error); ok = false; }
    else {
      // (新口径 T57: only the hard problems hold the gate; the old count is printed beside, rowGrade.mjs.)
      gradeReport(rep, roadTable, m, PANO_CORE);
      reps.set(key, rep);
      const ways = rep.oneWays?.length ?? 0;
      ok = !rep.bad && !ways;
      const kinds = new Map();
      for (const x of rep.results) for (const p of x.problems) if (p.硬) kinds.set(p.项, (kinds.get(p.项) ?? 0) + 1);
      sum = `对 ${rep.ok} 行，不对 ${rep.bad} 行（硬）${ways ? `，单行不对 ${ways} 行` : ''}。${kinds.size ? `不对的项：${[...kinds].map(([k, n]) => `${k} ${n}`).join('、')}。` : ''}旧口径不对 ${rep.badAll} 行。`;
    }
  } catch (e) { sum = last(e.stack ?? e); ok = false; }
  return { lintLine, lintOk, sum, ok };
}

// ---------- 已过关格不许回退 (T45) ----------
// When a cell goes through the gate, each of its tables' 不对 rows (none, then) and the table's sha1 are kept in
// data/cache/sweep/<格>/gate-baseline.json. Later, on data of one run (dataMismatch), a table of a ✓ cell whose sha1 is
// the same and a row that was right is wrong now is a 回退: something since (a generator change, a neighbour's table, a
// lane added to the core) broke it. A table edited since gets its baseline again (the row may be the table's own doing);
// tables a stricter rule asks for (T44) are told apart, not as 回退. sweep-gate fails on a 回退; build-mini prints them.

export const baselineFile = (root, id) => join(root, 'data/cache/sweep', id, 'gate-baseline.json');
const tableKinds = (root, id) => [...cellTables(root, id).map((road) => ({ key: road, road, kind: '现实', file: join(root, 'docs/sweep', `${id}-${road}.tsv`) })),
  ...cellRoadTables(root, id).map((road) => ({ key: `${road}-路面`, road, kind: '路面', file: join(root, 'docs/sweep', `${id}-${road}-路面.tsv`) }))];
const fileHash = (f) => createHash('sha1').update(readFileSync(f)).digest('hex');

/** One table checked on `m`: { hash, bad: [line...], what: { line: '侧 x从..x到 类' }, error }. `reps` reuses a run's results. */
function tableNow(root, id, t, m, reps, landmarks) {
  const rep = reps?.get(`${id}-${t.key}`) ?? (t.kind === '现实' ? checkTable(m, PANO_CORE, id, t.road, { table: t.file }) : checkRoadTable(m, PANO_CORE, id, t.road, { table: t.file }));
  // (Kept for whoever checks the same table on the same map next: check.mjs's frontage-tables and road-tables, T50.)
  if (reps && !rep.error) reps.set(`${id}-${t.key}`, rep);
  if (rep.error) return { hash: fileHash(t.file), error: rep.error.split('\n')[0] };
  // (新口径 T57: `bad` the rows with a hard problem and the one-way rows the map has wrong (单行|从|到); `badAll` every row
  // with any problem, the old count, printed beside.)
  gradeReport(rep, t.kind === '路面', m, PANO_CORE, landmarks ? { landmarks } : {});
  const bad = rep.results.filter((x) => !x.ok), badAll = rep.results.filter((x) => !x.okAll), ways = (rep.oneWays ?? []).map((w) => [`单行|${w.from}|${w.to}`, `单行往${w.dir}：游戏${w.game}`]);
  const what = (x) => [x.line, `${x.侧 ? x.侧 + ' ' : ''}${x.x从}..${x.x到} ${x.类}：${x.problems.map((p) => p.项).join('、')}`];
  return { hash: fileHash(t.file), bad: [...bad.map((x) => x.line), ...ways.map(([k]) => k)], badAll: badAll.map((x) => x.line), what: Object.fromEntries([...badAll.map(what), ...ways]) };
}

/**
 * Writes the cell's gate baseline from the map now (`m`, default public/data/suzhou-mini.json): every table's sha1 and
 * its 不对 rows. Refuses (returns the reason) on mixed data or a table that can't be read.
 */
export function writeBaseline(root, id, { m = mini(), reps } = {}) {
  const mixed = dataMismatch(m) ?? codeMismatch(m);
  if (mixed) return mixed;
  const tables = {};
  for (const t of tableKinds(root, id)) {
    const now = tableNow(root, id, t, m, reps);
    if (now.error) return `${id}-${t.key}：${now.error}`;
    tables[t.key] = { hash: now.hash, bad: now.bad, badAll: now.badAll };
  }
  mkdirSync(join(root, 'data/cache/sweep', id), { recursive: true });
  writeFileSync(baselineFile(root, id), JSON.stringify({ at: new Date().toISOString(), build: m.meta?.build ?? null, tables }, null, 1) + '\n');
  return null;
}

/**
 * The ✓ cells (docs/sweep.md) with a gate baseline, checked on `m`: { regress: [...] (回退: a table unchanged, a row
 * right then and wrong now; or a baselined table gone), rebased: [...] (tables edited or new since, baseline taken
 * again when `write`), missing: [...] (tables a stricter rule asks for, T44: not 回退), mixed (data of different runs:
 * nothing judged), cells }.
 */
export function gateRegressions(root, { m = mini(), reps, write = true, cells, needs = true, landmarks } = {}) {
  const out = { regress: [], regressAll: [], rebased: [], missing: [], mixed: null, cells: [] };
  const ids = cells ?? sweptCells(root).map((c) => c.id).filter((id) => existsSync(baselineFile(root, id)));
  if (!ids.length) return out;
  out.mixed = dataMismatch(m) ?? codeMismatch(m);
  if (out.mixed) return out;
  for (const id of ids) {
    const base = JSON.parse(readFileSync(baselineFile(root, id), 'utf8'));
    out.cells.push(id);
    let changed = false;
    const present = tableKinds(root, id);
    for (const t of present) {
      const was = base.tables[t.key], now = tableNow(root, id, t, m, reps, landmarks);
      if (now.error) { out.regress.push(`${id}-${t.key}：读不了（${now.error}）`); continue; }
      if (!was || was.hash !== now.hash) {
        out.rebased.push(`${id}-${t.key}：${was ? '表改了' : '新表'}，重定基线（不对 ${now.bad.length} 行）`);
        base.tables[t.key] = { hash: now.hash, bad: now.bad, badAll: now.badAll };
        changed = true;
        continue;
      }
      // (A baseline from before T57 holds the old count's rows: the hard rows are among them, so it holds both counts.)
      const before = new Set(was.bad), beforeAll = new Set(was.badAll ?? was.bad);
      const at = (line) => (String(line).startsWith('单行') ? line : `第 ${line} 行`);
      for (const line of now.bad) if (!before.has(line)) out.regress.push(`${id}-${t.key} ${at(line)} ${now.what[line]}（表没改，过关时对）`);
      for (const line of now.badAll) if (!beforeAll.has(line)) out.regressAll.push(`${id}-${t.key} 第 ${line} 行 ${now.what[line]}（旧口径）`);
    }
    for (const key of Object.keys(base.tables)) if (!present.some((t) => t.key === key)) out.regress.push(`${id}-${key}：过关时有这张表，现在没了`);
    // (What T44's rule asks for and the cell hasn't: its own section, not 回退.)
    for (const n of needs ? cellNeeds(root, id, readTable(tablePath(root, id)).rows) : []) {
      if (n.problem) out.missing.push(`${id} ${n.points.slice(0, 2).join('、')}（${n.kind}）：${n.problem.slice(0, 40)}`);
      else if (!existsSync(join(root, 'docs/sweep', `${id}-${n.table}.tsv`))) out.missing.push(`${id}-${n.table}（${n.kind}）：没有现实表`);
      else if (!existsSync(join(root, 'docs/sweep', `${id}-${n.table}-路面.tsv`))) out.missing.push(`${id}-${n.table}（${n.kind}）：没有路面表`);
    }
    if (changed && write) writeFileSync(baselineFile(root, id), JSON.stringify(base, null, 1) + '\n');
  }
  return out;
}

/** Whether a gate problem is a table a stricter rule asks for (T44's lanes) rather than something the cell broke. */
export const isMissingTable = (p) => /没有现实表|没有路面表|（(有名|①|②|③)）：/.test(p);

/** What a cell still lacks for its ring's spot check: in each class a third of the views judged on today's data. */
function finalProblems(id, rows, views, hash) {
  const out = [], need = Math.ceil(rows.length * SAMPLE);
  for (const c of CLASSES) {
    const cur = rows.filter((r) => r[c] && !staleClasses(r, views.get(r['点']) ?? hash).includes(c)).length;
    const stale = rows.filter((r) => staleClasses(r, views.get(r['点']) ?? hash).includes(c));
    if (cur < need) out.push(`${id} ${c}：对着现在数据的判决 ${cur} 个镜头，不到三分之一（${need}）；过期 ${stale.length} 个${stale.length ? `（${stale.slice(0, 6).map((r) => r['点'] + r['方向']).join('、')}${stale.length > 6 ? '……' : ''}）` : ''}：重拍，sweep-verdicts.mjs ${id} 待判`);
  }
  return out;
}
/**
 * 圈末抽查（sweep-plan 四、「验收规矩」）：一圈的格都过关、生成器不再为这一圈改了，两人盲判一次。这一格每一类都有
 * 三分之一的镜头是对着现在的数据判的才算数；过关该有的（gateCell）也都得在。
 */
export function finalCell(root, id) {
  const problems = gateCell(root, id);
  // (新口径 T57: the ring's blind look is for cells with a landmark of tiers 1–3 only; the rest pass on the gate.)
  if (!cellLandmarks(mini(), id).length) return problems;
  const { rows } = readTable(tablePath(root, id));
  const cell = dataHash(root, id), hash = CLASSES.map(() => cell).join('/');
  return [...problems, ...finalProblems(id, rows, viewHashes(root, id), hash)];
}

function writeState(root, id, lines) {
  if (lines.skip) return;
  const dir = join(root, 'data/cache/sweep', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'state.md'), lines.join('\n') + '\n');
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

/**
 * 扫街条目里不合规矩的留项：写成「没做」的，和进待办没标 ①–④ 类的。只算照新流程（TABLE_SINCE 起）过关的格；更早过关的格
 * 放进 `old` 只列不计（T51 审关：41 条全在 11-07 以前过关的旧格，那时还没有这条规矩，算进来这道关只是常年红着）。格重新
 * 过关、日期改到 TABLE_SINCE 以后，就重新计数（T54）。
 */
export function leftovers(root, { old = [] } = {}) {
  // (The older entries are in the archive since 12-17, T48: both read.)
  const issues = ['docs/ISSUES.md', 'docs/ISSUES-archive.md'].map((f) => { try { return readFileSync(join(root, f), 'utf8'); } catch { return ''; } }).join('\n');
  const bad = [];
  for (const cell of sweptCells(root)) for (const ref of cell.refs) {
    const body = entryBody(issues, ref);
    if (!body) continue;
    const into = cell.date >= TABLE_SINCE ? bad : old;
    for (const item of itemsUnder(body, '没做')) into.push(`${cell.id} ${ref} 写成「没做」：${item.slice(0, 60)}`);
    for (const item of itemsUnder(body, '进待办')) if (!/^[①②③④]/.test(item)) into.push(`${cell.id} ${ref} 进待办没标 ①–④：${item.slice(0, 60)}`);
  }
  return bad;
}

// ---------- 现实表、路面表的不对行清单 (frontage-tables, road-tables; T54) ----------
// Each table's 不对 rows by what the row says, not its line number (a row inserted above doesn't shift the rest):
// 现实表 侧|x从|x到|类, 路面表 类|x从|x到|侧|层, '#2' on a second row the same. npm run check counts the rows wrong now
// that scripts/check-tables-baseline.json (in git) doesn't have for that table, lint errors and tables it can't read;
// --update writes the list as it is now.
export const TABLES_BASELINE = 'scripts/check-tables-baseline.json';
/** Content keys of a check report's 不对 rows, in table order (graded, T57: the hard rows; `all`: the old count's). */
export function badRowKeys(rep, roadTable, { all = false } = {}) {
  const seen = new Map(), out = [];
  for (const x of rep.results ?? []) {
    const k0 = roadTable ? `${x.类}|${x.x从}|${x.x到}|${x.侧 ?? ''}|${x.层 ?? ''}` : `${x.侧 ?? ''}|${x.x从}|${x.x到}|${x.类}`;
    const n = (seen.get(k0) ?? 0) + 1;
    seen.set(k0, n);
    if (!(all ? x.okAll ?? x.ok : x.ok)) out.push(n > 1 ? `${k0}#${n}` : k0);
  }
  return out;
}
/** The rows in `now` (content keys) not in `was` (a baseline's list, or null: none kept, all count). */
export const diffBad = (was, now) => { const b = new Set(was ?? []); return now.filter((k) => !b.has(k)); };

/**
 * docs/sweep.md「圈末抽查」表（| 圈 | 格 | 抽查 | 日期 | 备注 |）：一圈的格都照新流程过关了（进度表 ✓、日期不早于
 * TABLE_SINCE，「—」的不算），这一圈就得有圈末抽查的 ✓。圈末那次是 `grid-sweep.mjs <格> final` 每格都过之后标的；以后
 * 别的圈再改通用逻辑让它过期，不在这里拦（全城扫完、阶段验收前再整个过一遍）。
 */
export function ringsDue(root) {
  const md = readFileSync(join(root, 'docs/sweep.md'), 'utf8');
  const status = new Map();
  for (const line of md.split('\n')) { const c = line.split('|').map((x) => x.trim()); if (/^[A-H]\d+$/.test(c[1] ?? '') && c.length > 9) status.set(c[1], [c[8], c[9]]); }
  const sec = md.split(/^## 圈末抽查.*$/m)[1]?.split(/^## /m)[0] ?? '';
  const bad = [];
  for (const line of sec.split('\n')) {
    const c = line.split('|').map((x) => x.trim());
    const cells = (c[2] ?? '').match(/[A-H]\d+/g);
    if (!cells || c[1] === '圈') continue;
    const done = cells.every((id) => { const [st, date] = status.get(id) ?? []; return st === '—' || (st === '✓' && date >= TABLE_SINCE); });
    // (新口径 T57: a ring none of whose cells has a landmark of tiers 1–3 owes no blind look.)
    if (done && c[3] !== '✓' && cells.some((id) => cellLandmarks(mini(), id).length)) bad.push(`${c[1]}的格都过关了，圈末抽查还没做（每格 grid-sweep.mjs <格> final 过了，在 docs/sweep.md「圈末抽查」表标 ✓）`);
  }
  return bad;
}

/**
 * 这一天起扫完的格缺结论表或没过关。A cell with a gate baseline (T45) isn't held to every row being right — its tables
 * are held to the baseline by gateRegressions — nor to tables a later, stricter rule asks for (`missing`, told apart);
 * the rest of its gate (verdicts handled, surface-diff) still counts.
 */
export function ungated(root, { missing = [] } = {}) {
  const bad = [];
  for (const cell of sweptCells(root)) {
    if (cell.date < TABLE_SINCE) continue;
    if (!existsSync(baselineFile(root, cell.id))) { for (const p of gateCell(root, cell.id)) bad.push(p); continue; }
    for (const p of gateCell(root, cell.id, { check: false, state: false })) (isMissingTable(p) ? missing : bad).push(p);
  }
  return bad;
}
