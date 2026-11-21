// The build's settings, the real map read in, the 现实表 and 路面表 lists, and the helpers every part uses (log, lap).
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: —
// Changes (what it changes itself; not what it hands to a function, nor a list's members): —
// Gives: R9, RAW, OPEN_ONLY_DRAWN, CUT_SNAP, OUT, SCALE, FABRIC, LEVEL_HEIGHT, LEQIAO_DEPTH, PATCHES, KEY_STREETS,
//   STATION, core, coreHash, names, cornerTaken, squeezedOut, tableDepth, nameOf, nameIndex, keyOf, log, rowT,
//   lapHook, lap, TRIM_ROWS, TRIM_OPEN, TRIM_KEEP, TRIM_ACROSS, TRIM_ACROSS_HOUSE, TRIM_HOUSE_M2, D2_CLEAR,
//   trimStats, D2_CANDS, TRIM_FULL, TRIM_WALL, hullShare, trimRing, trimBox, FRONTAGE_TABLES, ROAD_TABLE_LIST,
//   roadTableStretches, PASSED_CELLS, frontageRows, frontageFixtures,
//   hedgeBack (kept on soFar: the parts after assign it)
import { readdirSync, readFileSync } from 'node:fs';
import { orientedBox, signedArea } from '../lib/geometry.mjs';
import { FRONTAGE_TABLE_RE, ROAD_TABLE_RE } from '../lib/frontageTable.mjs';
import { roadTableParts, tableStretches } from '../lib/roadCheck.mjs';
import { core as PANO_CORE, coreHash as PANO_CORE_HASH } from '../lib/baiduPano.mjs';
import { sha1 } from '../lib/buildStamp.mjs';
import { cellBox, sweptCells } from '../lib/sweepCells.mjs';
// (The one-way list's rows, data only: a twoWay row stays two-way though its table says one-way, red7 批四, R86.)
import { ONE_WAYS } from '../lib/oneWayList.mjs';

export function setUp() {
  /** Counts of this round's passes for the log (r9): row ends given way to a same-table house, … */
  const R9 = { edgeYields: 0, squeezedSkip: 0, thinUnbuilt: 0, routeDupes: 0, routeShort: 0, routeSpikes: 0, stubs: 0, ballsDropped: 0, runsLoose: 0, polesOff: 0, docksMerged: 0, shedsCleared: 0, dutyYield: 0 };
  const SRC = 'data/suzhou-core.json';
  /** The OpenStreetMap download the full-size map was built from (scripts/fetch-osm.mjs), for its real shops. */
  const RAW = 'data/raw/suzhou-core.osm.json';
  /** A 无 stretch of a half's 机非分隔 this short (m) opens its belt and non-motor lane only as drawn (fo, R70): 0 turns it off. */
  const OPEN_ONLY_DRAWN = 30;
  /** How far (m) a 路面表 cut moves onto a vertex of the way (lanePaving cutAt), R70. */
  const CUT_SNAP = 1.0;
  // (MINI_OUT=<file>: written there instead, for offline tries; the checks at the end read the map in memory.)
  const OUT = process.env.MINI_OUT || 'public/data/suzhou-mini.json';
  /** Scale outside the town, and of the plain shrink everything starts from. */
  const SCALE = 0.5;
  /** What ordinary blocks inside the town shrink toward. */
  const FABRIC = 0.38;
  const LEVEL_HEIGHT = 3.2;
  /** How deep 干将路 dips under 人民路 at 乐桥. */
  const LEQIAO_DEPTH = 5.4;

  // Landmark patches, shrunk less than ordinary blocks (see patchScale). Rects are in full-size map metres.
  const PATCHES = [
    { id: 'zzy', name: '拙政园·苏州博物馆·狮子林', members: ['拙政园', '太平天国忠王府', '苏州博物馆', '苏州园林博物馆', '狮子林', '苏州民俗博物馆'], pad: 20 },
    { id: 'oy', name: '耦园', members: ['耦园'], pad: 35 },
    { id: 'gq', name: '玄妙观', rect: [30, 230, 240, 470] },
    { id: 'bst', name: '北寺塔', members: ['北寺塔', '苏州丝绸博物馆', '张士诚纪功碑'], pad: 45 },
    { id: 'cm', name: '阊门', members: ['阊门'], pad: 60 },
    { id: 'yp', name: '艺圃', members: ['艺圃'], pad: 30 },
    { id: 'wfy', name: '五峰园', members: ['五峰园'], pad: 25 },
    { id: 'hx', name: '环秀山庄', members: ['环秀山庄'], pad: 30 },
    { id: 'yy', name: '怡园·过云楼', members: ['怡园', '过云楼陈列馆'], pad: 30 },
    { id: 'st', name: '双塔', members: ['双塔'], pad: 25 },
    { id: 'ws', name: '网师园', members: ['网师园'], pad: 30 },
    { id: 'cl', name: '沧浪亭·可园·文庙', members: ['沧浪亭', '可园', '苏州文庙', '府学碑', '泮池'], pad: 40 },
    { id: 'wl', name: '开元寺无梁殿', members: ['开元寺无梁殿'], pad: 40 },
    { id: 'pm', name: '盘门·瑞光塔·吴门桥', members: ['盘门', '瑞光塔'], pad: 50 },
    { id: 'xm', name: '胥门·万年桥', members: ['胥门', '万年桥'], pad: 60 },
    { id: 'xc', name: '相门·城墙博物馆', rect: [1430, 140, 1600, 340] },
  ];
  // Historic streets kept whatever the spacing filter says.
  const KEY_STREETS = new Set([
    '平江路', '观前街', '十全街', '桃花坞大街', '山塘街', '临顿路', '仓街', '大儒巷', '钮家巷', '悬桥巷', '中张家巷', '醋库巷',
    '东北街', '西北街', '学士街', '景德路', '东中市', '西中市', '道前街', '十梓街', '凤凰街', '养育巷', '公园路', '五卅路',
    '东大街', '西大街', '白塔东路', '白塔西路', '干将东路', '干将西路', '人民路', '齐门路', '北园路', '南门路', '宫巷', '皮市街',
    // 人民商场's street on its west side, from 观前街 down past 北局 (百度全景 2016, 2019).
    '邵磨针巷',
  ]);
  const STATION = '苏州站';

  const coreBytes = readFileSync(SRC);
  const core = JSON.parse(coreBytes.toString('utf8'));
  /** The core this run is built from (meta.build, T45): the checks at the end read the core through baiduPano.mjs, the same file. */
  const coreHash = sha1(coreBytes);
  if (coreHash !== PANO_CORE_HASH) { console.error('[mini] data/suzhou-core.json 在启动时被改写了（两次读到的不一样），重跑'); process.exit(1); }
  const { names } = core;
  /** Rows build-mini left to another table's corner house ("<cell>-<road>:<line>"): frontage-check reads the verdict, it cannot
   * tell from the map whether the row had nothing free, B150. */
  const cornerTaken = [];
  /** 楼 rows the compact map squeezes under 1.5 m whose house would shut another table's door, left unbuilt (r9). */
  const squeezedOut = [];
  /** The depth each 现实表 楼 row may build to (B156), by `<cell>-<road>:<line>`, for frontage-check's 薄片楼 print. */
  const tableDepth = {};
  const nameOf = (n) => (n != null && n >= 0 ? names[n] : '');
  /** A name's number in `names`, added at the end when it is new: the one place names are added. */
  const nameIndex = (str) => {
    let i = names.indexOf(str);
    if (i < 0) { i = names.length; names.push(str); }
    return i;
  };
  // (The unnamed ways' OSM ids are the sweep's, to tell which lane a panorama point is on: not the game's, T44. A lane
  // with tables of its own, 无名3, keeps `sk`, the key they find it by: keyOf.)
  for (const r of core.roads) delete r.i;
  const keyOf = (r) => r.sk ?? nameOf(r.n);
  const log = (m) => console.log(m);
  // (丁2b, ISSUES B170: how long each part of the build takes, printed only; the full build had gone from about 20 to 40–50
  // minutes. lap(name) closes the part before and opens `name`.)
  const BUILD_T0 = performance.now();
  /** Inside the 现实表 rows' clearing (s summed): the live lists, clearSite, the 丁2 cut, putUp's take-down; printed at the end. */
  const rowT = { live: 0, clear: 0, trim: 0, putUp: 0, rows: 0 };
  let lapT = BUILD_T0, lapName = '读入到 moat ring';
  /** What lap() runs as a part closes, with the part's name: the roads' foldStep, from where the roads are there (null before). */
  const lapHook = { fold: null };
  const lap = (next) => { const t = performance.now(); log(`[mini] 耗时 ${lapName}：${((t - lapT) / 1000).toFixed(1)} s（累计 ${((t - BUILD_T0) / 1000).toFixed(0)} s）`); lapHook.fold?.(lapName); lapT = t; lapName = next; };
  // 丁2 ① (ISSUES B170): a building or house only reaching into a 楼 row's or a wall row's cleared ground is cut back off it.
  // TRIM_ROWS=0 clears them whole, as before; D2_DUMP=<file> writes every building and house a row's clearing took, with
  // what was kept (the offline plans).
  const TRIM_ROWS = process.env.TRIM_ROWS !== '0';
  // (TRIM_OPEN=1: the open rows too, 巷口 路口 空地 停车场 围挡 绿篱 树 河岸 桥 — their ground stays open, only what stands
  // beyond it is kept: D5 景德路:14's lane mouth took a 1508 m² block whole, 59 m² of it in the mouth, t7. On since 丁2's
  // second part; TRIM_OPEN=0 clears them whole as before.)
  const TRIM_OPEN = process.env.TRIM_OPEN !== '0';
  /** A cut keeps this share of the building at least, and this much across (m; an infill house less): else it goes whole. */
  // (A house 3 m across and 12 m² at least too, 丁2c: 2b's 2.5 m left 41 kept houses 2.5–3 m wide, the town has 11.)
  const TRIM_KEEP = 0.5, TRIM_ACROSS = 3, TRIM_ACROSS_HOUSE = 3, TRIM_HOUSE_M2 = 12;
  const D2_CLEAR = process.env.D2_DUMP ? [] : null;
  const trimStats = { b: 0, bGone: 0, h: 0, hGone: 0, again: 0, hollow: 0, byWall: 0 };
  /** 丁2c: the parts kept, down until every table's house is up (buildings, 填空屋). */
  const D2_CANDS = { b: new Set(), h: new Set() };
  /** A kept part of a building as full as this of its convex hull at least (丁2b ①): B#240's hollow block (0.60) had shut a
   * yard behind blank backs at (135,196), eye5 2号. And no old yard wall piece within this of it (m): 2 m pieces of an
   * estate's wall stood 1.5 m before B#2982's windows at (505,-327), eye5 5号. */
  const TRIM_FULL = 0.85, TRIM_WALL = 2;
  /** |area| of ring P over that of its convex hull. */
  function hullShare(P) {
    const q = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const v of q) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], v) <= 0) lo.pop(); lo.push(v); }
    for (const v of q.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], v) <= 0) up.pop(); up.push(v); }
    const H = lo.slice(0, -1).concat(up.slice(0, -1)), a = Math.abs(signedArea(H));
    return a > 0 ? Math.abs(signedArea(P)) / a : 1;
  }
  /**
   * Ring P ([[x, y]…]) cut off a row's ground in its frame F (u lo..hi, w up to `back`): the largest of the part behind
   * w = back, the part before u = lo and the part past u = hi. { ring, area, across (its oriented box's short side), side }, or
   * null when nothing is left.
   */
  function trimRing(F, P, lo, hi, back) {
    const UW = P.map((pt) => F.uw(...pt));
    let best = null;
    for (const [side, f] of [['后', ([, w]) => w - back], ['前端', ([u]) => lo - u], ['后端', ([u]) => u - hi]]) {
      const out = [];
      for (let i = 0; i < UW.length; i++) {
        const a = UW[i], b = UW[(i + 1) % UW.length], fa = f(a), fb = f(b);
        if (fa >= 0) out.push(a);
        if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
      }
      if (out.length < 3) continue;
      const ring = out.map(([u, w]) => F.at(u, w)), area = Math.abs(signedArea(ring));
      if (!best || area > best.area) best = { ring, area, side };
    }
    if (!best || best.area < 1) return null;
    const o = orientedBox(best.ring);
    return { ...best, across: 2 * Math.min(o.hl, o.hw) };
  }
  /**
   * An infill house h ([cx, cy, ang, hl, hw, …]) shortened along its own axes off a row's ground (as trimRing), where an
   * axis lies within 15° of the way out: { cx, cy, hl, hw, keep (share of its length kept), across (its new short side), side }.
   */
  function trimBox(F, h, lo, hi, back) {
    const [cx, cy, a, hl, hw] = h, [ox, oy] = F.at(0, 0), [ux, uy] = F.at(1, 0), [wx, wy] = F.at(0, 1);
    const U = [ux - ox, uy - oy], Wd = [wx - ox, wy - oy];
    const axes = [[Math.cos(a), Math.sin(a), hl, 3], [-Math.sin(a), Math.cos(a), hw, 4]];
    let best = null;
    for (const [side, n, thr] of [['后', Wd, back], ['前端', [-U[0], -U[1]], -lo], ['后端', U, hi]]) {
      // (The frame's origin: F.uw is u and w measured from F.at(0, 0) along U and Wd.)
      const c = (cx - ox) * n[0] + (cy - oy) * n[1];
      const min = c - axes.reduce((s, [ex, ey, half]) => s + Math.abs(ex * n[0] + ey * n[1]) * half, 0);
      if (min >= thr) continue;
      for (const [ex0, ey0, half, k] of axes) {
        const d = ex0 * n[0] + ey0 * n[1];
        if (Math.abs(d) < Math.cos((15 * Math.PI) / 180)) continue;
        const s = Math.sign(d), ex = ex0 * s, ey = ey0 * s, del = (thr - min) / Math.abs(d), nh = half - del / 2;
        if (nh <= 0) continue;
        const o = { cx: cx + (ex * del) / 2, cy: cy + (ey * del) / 2, hl: k === 3 ? nh : hl, hw: k === 4 ? nh : hw, keep: nh / half, side };
        o.across = 2 * Math.min(o.hl, o.hw);
        if (!best || o.keep > best.keep) best = o;
      }
    }
    return best;
  }
  // Streets whose first row both sides is built from their 现实表 (docs/sweep.md, B3 11-07): [cell, road]; and its rows
  // once laid out on the compact map, for the street's finds (SWEEP_FINDS).
  const FRONTAGE_TABLES = readdirSync('docs/sweep').map((f) => f.match(FRONTAGE_TABLE_RE)).filter(Boolean).map((m) => [m[1], m[2]]);
  // The 路面表s (sweep-plan 第 9 步): built from at the end (roadTableStretches, RoadData.sg) and checked after writing.
  const ROAD_TABLE_LIST = readdirSync('docs/sweep').map((f) => f.match(ROAD_TABLE_RE)).filter(Boolean).map((m) => [m[1], m[2]]);
  /**
   * Every 路面表's stretches on the compact map's ways as they are now (lib/roadCheck.mjs tableStretches; the real map as
   * the check reads it): Map(way → [{ from, to, codes, lamp, row }]).
   */
  function roadTableStretches(ways) {
    const m = { roads: ways, names }, out = new Map();
    // (Two cells' tables of one street that both have a stretch: the cell whose box the point is in has it, the other
    // gives way there; 邵磨针巷 D5 13 had run on into D6 over D6 8, r3.)
    const spans = new Map();
    for (const [cell, road] of ROAD_TABLE_LIST) {
      const T = roadTableParts(PANO_CORE, road, `docs/sweep/${cell}-${road}-路面.tsv`);
      if (T.error) continue;
      for (const part of T.parts) for (const q of part.rows) {
        const k = `${road}|${part.axis}|${q.层 ?? ''}`;
        spans.set(k, [...(spans.get(k) ?? []), { cell, a: Math.min(+q.x从, +q.x到), b: Math.max(+q.x从, +q.x到) }]);
      }
    }
    const inBox = (cell, t, axis) => { const [x0, y0, x1, y1] = cellBox(cell); return axis === 'x' ? t >= x0 && t < x1 : t >= y0 && t < y1; };
    for (const [cell, road] of ROAD_TABLE_LIST) {
      const yieldAt = (t, axis, row) => !inBox(cell, t, axis) &&
        (spans.get(`${road}|${axis}|${row.层 ?? ''}`) ?? []).some((o) => o.cell !== cell && t >= o.a && t <= o.b && inBox(o.cell, t, axis));
      const r = tableStretches(m, PANO_CORE, cell, road, { yieldAt });
      if (r.error) { log(`[mini] 路面表 ${cell}-${road}：盖不了：${r.error}`); continue; }
      // (A one-way street: a 车道数 0 row on a street, its direction from the row's 说明 or else the table's head
      // comments 「单行…往南」; 皮市街, E4/D4.)
      const head = readFileSync(`docs/sweep/${cell}-${road}-路面.tsv`, 'utf8').split(/\r?\n/).filter((l) => l.startsWith('#')).join('\n');
      // (「单向往南」 too: 临顿路 F5/F6's 「整幅单向往南四条车道」, B146.)
      // (「车只能由西往东开」 and 「往西出口单行」 too: 花街巷 C6, 大儒巷 E5, one-ways r7 批三. Not 「往西的单行」: 狮林寺巷 E3's
      // 「像是白天往西的单行」 is a timed sign the list leaves two-way.)
      const oneway = (t) => /单[行向]/.test(t) && (t.match(/单[行向][^。\n]{0,16}?往([东南西北])/) ?? t.match(/只准往([东南西北])/) ?? t.match(/由[东南西北]往([东南西北])开/) ?? t.match(/往([东南西北])[^。，、的\n]{0,4}单行/))?.[1];
      // (Not a row the one-way list keeps two-way (twoWay): 大儒巷's west mouth, 「往西出口单行」, is the only way cars get into
      // it on the compact map — one-way, none could, car-network (489,228), R85; 用户 11-20: two-way, red7 批四 R86.)
      const keepTwo = (q) => ONE_WAYS.some((e) => e.twoWay && e.cell === cell && e.road === road && e.from === +q.r.x从 && e.to === +q.r.x到);
      for (const [, list] of r.stretches) for (const q of list) if (q.r.车道数 === '0') {
        const d = oneway(q.r.说明 ?? '') || oneway(head);
        if (d && keepTwo(q)) { R9.twoWayKept = (R9.twoWayKept ?? 0) + 1; log(`[mini] 单行名单留双行：${cell}-${road} ${q.r.x从}..${q.r.x到}（表里往${d}）`); continue; }
        if (d) q.oneway = d;
      }
      // (Each stretch knows its cell: a passed cell's cut stays put against a neighbour's new table, cutByRoadTables.)
      for (const [way, list] of r.stretches) out.set(way, [...(out.get(way) ?? []), ...list.map((q) => ({ ...q, cell }))]);
    }
    // (Along the way, whichever table they came from: two cells' tables of one street had been run end to end, so on a way
    // running from D4 into D5 D4's stretches came after D5's and were cut wrong, D5 人民路 398..450, T45.)
    for (const list of out.values()) list.sort((p, q) => p.from - q.from);
    return out;
  }
  /** The cells marked ✓ in docs/sweep.md (sweepGate.mjs sweptCells): their tables' cuts are pinned (cutByRoadTables, T45). */
  const PASSED_CELLS = new Set(sweptCells(process.cwd()).map((c) => c.id));
  const frontageRows = [];
  // (Hedge shrubs moved back off a carriageway along their row's frame, R6.)
  let hedgeBack = 0;
  /** The tables' fixture rows (sweep-plan 第 7 步): { r, road, axis, side, realPoint }. */
  const frontageFixtures = [];

  return { R9, RAW, OPEN_ONLY_DRAWN, CUT_SNAP, OUT, SCALE, FABRIC, LEVEL_HEIGHT, LEQIAO_DEPTH, PATCHES, KEY_STREETS,
    STATION, core, coreHash, names, cornerTaken, squeezedOut, tableDepth, nameOf, nameIndex, keyOf, log, rowT,
    lapHook, lap, TRIM_ROWS, TRIM_OPEN, TRIM_KEEP, TRIM_ACROSS, TRIM_ACROSS_HOUSE, TRIM_HOUSE_M2, D2_CLEAR, trimStats,
    D2_CANDS, TRIM_FULL, TRIM_WALL, hullShare, trimRing, trimBox, FRONTAGE_TABLES, ROAD_TABLE_LIST,
    roadTableStretches, PASSED_CELLS, frontageRows, frontageFixtures,
    get hedgeBack() { return hedgeBack; }, set hedgeBack(v) { hedgeBack = v; } };
}
