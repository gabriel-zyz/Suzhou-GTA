// Builds the compact old town (public/data/suzhou-mini.json) from the
// full-size world file. The moat shrinks to a bit over half its side length.
// Every street keeps its real compass bearing and stays straight, only
// shorter; main roads, pedestrian streets and canals keep their width (see
// lib/warp.mjs). Landmark patches are shrunk less than ordinary blocks: the
// smaller ones keep their real size, the big clusters about two thirds.
// Real buildings are kept wherever they still fit and the gaps are filled with
// small traditional houses; shopfronts (nearly every street-facing one),
// signs, bus stops, trees, lamps and parked vehicles are laid out again along
// the new streets. At 乐桥, 干将路 dives under 人民路 as it does in reality.
import { cleanRoutes } from './lib/routeClean.mjs';
import { readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildWarp } from './lib/warp.mjs';
import { SIGN, STYLE, TREE, TREE_STRIDE, VEHICLE, buildStreetscape } from './lib/streetscape.mjs';
import { placeBusStops } from './lib/busstops.mjs';
import { divideStreet, separateCarriageways } from './lib/carriageways.mjs';
import { applyRoadProfiles, carriagewayWidth, FRONTAGE, layFrontages, locateProfiles, PROFILES, sectionEnd, streetAxis, WALL_COLOR, wayOf } from './lib/streetProfiles.mjs';
import { APRON, STD, classifyRoads, driveThroughPaved, fixMappedLanes, frontOf, laneCounts, walkOf, walkedLanes } from './lib/roadStandard.mjs';
import { cutAt as cutWayAt, paveLanes } from './lib/lanePaving.mjs';
import { awayFromOtherHalf, BoxGrid, closestOnSegment, hash01, orientedBox, pointInRing, r1, ringsOverlap, signedArea, unflat, wayDirAt } from './lib/geometry.mjs';
import { buildStationSquare } from './lib/stationSquare.mjs';
import { junctionFillRings } from './lib/junctionFillRings.mjs';
import { joinedCentre } from './lib/cityWalls.mjs';
import { backByWater, cornerHousesOn, rowDepth, roomOver, waterProfile, waterRoom, WATER_MIN_HOUSE, eaveBits, FIXTURE_FINDS as FRONTAGE_FIXTURE_FINDS, FRONTAGE_TABLE_RE, ROAD_TABLE_RE, NO_DATA as FRONTAGE_NO_DATA, readFrontageTable, realStreet, rowCover, SIDES as FRONTAGE_SIDES } from './lib/frontageTable.mjs';
import { pinyin } from 'pinyin-pro';
import { arcAt as roadArcAt, checkRoadTable as checkRoadTableNow, roadAt as roadTableAt, roadTableParts, rowRoadAt as rowRoadAtNow, tableStretches, TREE_SLACK } from './lib/roadCheck.mjs';
import { parseTrees as parseRowTrees, readRoadTable, SG_STRIDE } from './lib/roadTable.mjs';
import { core as PANO_CORE, coreHash as PANO_CORE_HASH } from './lib/baiduPano.mjs';
import { buildLock, generatorCode, sha1, tableHashes, writeAtomic } from './lib/buildStamp.mjs';
import { laneWalls, openGroundRings, writeLaneWalls } from './lib/laneWalls.mjs';
import { landmarkAt } from './lib/landmarks.mjs';
// (Not sweepGate.mjs, nor invariantDiff: the checks are imported after the map is written, so their code is not the
// generator's, buildStamp.mjs CHECK_ONLY, T54.)
import { cellBox, sweptCells } from './lib/sweepCells.mjs';
// (The one-way list's rows, data only: a twoWay row stays two-way though its table says one-way, red7 批四, R86.)
import { ONE_WAYS } from './lib/oneWayList.mjs';

// One generation at a time (data/cache/build.lock, build-world takes it too), T45.
// The real map must be newer than what build-world makes it from (R68: an edit to build-world.mjs not regenerated went
// unnoticed until another rename regenerated it, bringing others' changes along): refused, unless STALE_CORE=1.
{
  const { statSync } = await import('node:fs');
  const coreAt = statSync('data/suzhou-core.json').mtimeMs;
  const stale = ['scripts/build-world.mjs', 'data/extra-ways.json', 'docs/sweep/无名路.tsv'].filter((f) => { try { return statSync(f).mtimeMs > coreAt; } catch { return false; } });
  if (stale.length) {
    console.error(`[mini] ${stale.join('、')} 比 data/suzhou-core.json 新：先跑 node scripts/build-world.mjs 再生成缩小版（STALE_CORE=1 照旧生成）`);
    if (!process.env.STALE_CORE) process.exit(1);
  }
}
buildLock(process.cwd(), 'build-mini');
/** The generator's code as this run starts (meta.build.code): an edit made while it runs shows as a mismatch after. */
const BUILD_CODE = generatorCode(process.cwd());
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
const lap = (next) => { const t = performance.now(); log(`[mini] 耗时 ${lapName}：${((t - lapT) / 1000).toFixed(1)} s（累计 ${((t - BUILD_T0) / 1000).toFixed(0)} s）`); foldStep(lapName); lapT = t; lapName = next; };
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

lap('moat ring');
// ---------- moat ring: the edge of the playable town ----------

function joinLines(lines) {
  const left = lines.map((l) => unflat(l.p));
  let ring = left.shift();
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  for (let guard = 0; left.length && guard < 100; guard++) {
    const end = ring[ring.length - 1];
    const i = left.findIndex((l) => same(l[0], end) || same(l[l.length - 1], end));
    if (i < 0) break;
    let l = left.splice(i, 1)[0];
    if (!same(l[0], end)) l = l.slice().reverse();
    ring = ring.concat(l.slice(1));
  }
  if (same(ring[0], ring[ring.length - 1])) ring.pop();
  return ring;
}
const moatRing = joinLines(core.water.lines.filter((l) => nameOf(l.n) === '外城河'));
const ringSegs = new BoxGrid(80);
moatRing.forEach((a, i) => {
  const b = moatRing[(i + 1) % moatRing.length];
  ringSegs.add(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), [a[0], a[1], b[0], b[1]]);
});
const nearTown = (x, y, reach) => {
  if (pointInRing([x, y], moatRing)) return true;
  for (const s of ringSegs.near(x, y, reach)) if (closestOnSegment(x, y, s[0], s[1], s[2], s[3])[2] < reach) return true;
  return false;
};

lap('warp');
// ---------- warp ----------

const distOutside = (x, y) => {
  if (pointInRing([x, y], moatRing)) return 0;
  let d = Infinity;
  for (const s of ringSegs.near(x, y, 600)) d = Math.min(d, closestOnSegment(x, y, s[0], s[1], s[2], s[3])[2]);
  return d;
};
const LEVELS = [60, 30, 20];
// The lanes data/extra-ways.json adds (ex) and the vertices they put into other roads to meet them (exv) stay out of
// the warp: the solve is town-wide, every road's bearing in it, and one lane put in by 观前街 had moved B3's rows (T44).
const warpWorld = { ...core, roads: core.roads.filter((r) => !r.ex).map((r) => {
  if (!r.exv) return r;
  const drop = new Set(); for (let i = 0; i + 1 < r.exv.length; i += 2) drop.add(`${r.exv[i]},${r.exv[i + 1]}`);
  const p = []; for (let i = 0; i + 1 < r.p.length; i += 2) if (!drop.has(`${r.p[i]},${r.p[i + 1]}`)) p.push(r.p[i], r.p[i + 1]);
  return { ...r, p };
}) };
// The solve takes a few minutes; it is cached under a key of everything it depends on.
const warpKey = createHash('sha1')
  .update(readFileSync(new URL('./lib/warp.mjs', import.meta.url)))
  .update(JSON.stringify({ PATCHES, SCALE, FABRIC, LEVELS, data: core.meta.retrievedAt, roads: warpWorld.roads.length }))
  .digest('hex');
const W = buildWarp(warpWorld, {
  scale: SCALE,
  patches: PATCHES,
  levels: LEVELS,
  cache: { file: 'data/cache/warp-mini.json', key: warpKey },
  // Small landmarks keep their real size; the big clusters shrink to about two thirds.
  patchScale: (P) => Math.min(1, Math.max(0.65, Math.sqrt(170 / (2 * Math.max(P.half[0], P.half[1]))))),
  // Ordinary blocks shrink most inside the town; outside it everything is just scenery at SCALE.
  fabricAt: (x, y) => {
    const t = Math.min(1, Math.max(0, (distOutside(x, y) - 100) / 400));
    return FABRIC + (SCALE - FABRIC) * t;
  },
  // Main roads and pedestrian streets keep their width in and around the town.
  corridorRoad: (r) => {
    if (r.k > 1 && r.k !== 3) return false;
    for (let i = 0; i < r.p.length; i += 2) if (nearTown(r.p[i], r.p[i + 1], 150)) return true;
    return false;
  },
  // Every street keeps its bearing; footpaths don't matter.
  directionRoad: (r) => r.k <= 3,
  log,
});
log(`[mini] warp ${JSON.stringify(W.stats)}`);
for (const r of core.roads) { delete r.ex; delete r.exv; }
const { warp, rotation, patchAt } = W;
// Places given by longitude and latitude go through the full-size map's projection (build-world.mjs), then the warp.
const raw = JSON.parse(readFileSync(RAW, 'utf8'));
const { lat: lat0, lon: lon0 } = core.meta.origin;
const phi0 = (lat0 * Math.PI) / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * phi0) + 1.175 * Math.cos(4 * phi0);
const M_LON = 111412.84 * Math.cos(phi0) - 93.5 * Math.cos(3 * phi0);
const fromLonLat = (lon, lat) => warp((lon - lon0) * M_LON, (lat - lat0) * M_LAT);

/**
 * Warps a polyline or ring: points every `step` metres are mapped, then the
 * added points are thinned again, always keeping the original vertices (roads
 * meet at shared vertices, which must land on the same spot).
 */
function warpFlat(p, closed, step, tol = 0.3, map = warp) {
  const n = p.length / 2;
  const pts = [], orig = [];
  const m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % n;
    const ax = p[2 * i], ay = p[2 * i + 1], bx = p[2 * j], by = p[2 * j + 1];
    const seg = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let s = 0; s < seg; s++) { pts.push(map(ax + ((bx - ax) * s) / seg, ay + ((by - ay) * s) / seg)); orig.push(s === 0); }
  }
  if (!closed) { pts.push(map(p[p.length - 2], p[p.length - 1])); orig.push(true); }
  const keep = orig.slice();
  let a = 0;
  for (let b = 1; b < pts.length; b++) {
    if (!orig[b] && b !== pts.length - 1) continue;
    thin(pts, keep, a, b, tol);
    a = b;
  }
  if (closed && a < pts.length - 1) thin(pts, keep, a, pts.length - 1, tol);
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    if (!keep[i]) continue;
    const x = r1(pts[i][0]), y = r1(pts[i][1]);
    if (out.length && out[out.length - 2] === x && out[out.length - 1] === y) continue;
    out.push(x, y);
  }
  if (closed && out.length >= 4 && out[0] === out[out.length - 2] && out[1] === out[out.length - 1]) out.length -= 2;
  return out;
}
function thin(pts, keep, a, b, tol) {
  if (b - a < 2) return;
  const [ax, ay] = pts[a], [bx, by] = pts[b];
  const L = Math.hypot(bx - ax, by - ay) || 1e-9;
  let md = -1, mi = -1;
  for (let i = a + 1; i < b; i++) {
    const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L;
    if (d > md) { md = d; mi = i; }
  }
  if (md > tol) { keep[mi] = true; thin(pts, keep, a, mi, tol); thin(pts, keep, mi, b, tol); }
}
const allInPatch = (p) => { for (let i = 0; i < p.length; i += 2) if (!patchAt(p[i], p[i + 1])) return false; return true; };
const ringCentre = (p) => {
  let x = 0, y = 0;
  for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; }
  return [(x * 2) / p.length, (y * 2) / p.length];
};

lap('new bounds and a 1 m occupancy raster');
// ---------- new bounds and a 1 m occupancy raster ----------

const bounds = { minX: SCALE * core.bounds.minX, minY: SCALE * core.bounds.minY, maxX: SCALE * core.bounds.maxX, maxY: SCALE * core.bounds.maxY };
for (const P of W.patches) {
  const hx = P.half[0] * P.k, hy = P.half[1] * P.k;
  bounds.minX = Math.min(bounds.minX, P.nc[0] - hx - 40); bounds.maxX = Math.max(bounds.maxX, P.nc[0] + hx + 40);
  bounds.minY = Math.min(bounds.minY, P.nc[1] - hy - 40); bounds.maxY = Math.max(bounds.maxY, P.nc[1] + hy + 40);
}
// A patch shrinks uniformly about its centre: positions and footprints alike.
const inPatchMap = (P, x, y) => [P.nc[0] + P.k * (x - P.c[0]), P.nc[1] + P.k * (y - P.c[1])];
for (const k of Object.keys(bounds)) bounds[k] = r1(bounds[k]);
// The rasters cover everything the warp puts down, not just `bounds` (where the player may go): the
// warp carries the outer roads well past it (y to 1770 m), and a raster reads empty outside itself,
// so houses there were put down on the roads and in the water (ISSUES B28).
const gridBounds = { ...bounds };
for (const r of core.roads)
  for (let i = 0; i < r.p.length; i += 2) {
    const [x, y] = warp(r.p[i], r.p[i + 1]);
    gridBounds.minX = Math.min(gridBounds.minX, x - 60); gridBounds.maxX = Math.max(gridBounds.maxX, x + 60);
    gridBounds.minY = Math.min(gridBounds.minY, y - 60); gridBounds.maxY = Math.max(gridBounds.maxY, y + 60);
  }
// Grown by whole metres, so the cells line up with what they were over `bounds` and nothing inside moves.
gridBounds.minX = bounds.minX - Math.ceil(bounds.minX - gridBounds.minX);
gridBounds.minY = bounds.minY - Math.ceil(bounds.minY - gridBounds.minY);

class Raster {
  constructor(b, res) {
    this.x0 = b.minX; this.y0 = b.minY; this.res = res;
    this.nx = Math.ceil((b.maxX - b.minX) / res); this.ny = Math.ceil((b.maxY - b.minY) / res);
    this.a = new Uint8Array(this.nx * this.ny);
  }
  get(x, y) {
    const i = Math.floor((x - this.x0) / this.res), j = Math.floor((y - this.y0) / this.res);
    return i >= 0 && j >= 0 && i < this.nx && j < this.ny ? this.a[j * this.nx + i] : 0;
  }
  /** Visits the cells whose centres lie inside the rings (even-odd). Stops when fn returns true. */
  scanRings(rings, fn) {
    let minY = Infinity, maxY = -Infinity;
    for (const r of rings) for (let i = 1; i < r.length; i += 2) { minY = Math.min(minY, r[i]); maxY = Math.max(maxY, r[i]); }
    const j0 = Math.max(0, Math.floor((minY - this.y0) / this.res)), j1 = Math.min(this.ny - 1, Math.floor((maxY - this.y0) / this.res));
    const xs = [];
    for (let j = j0; j <= j1; j++) {
      const y = this.y0 + (j + 0.5) * this.res;
      xs.length = 0;
      for (const r of rings) {
        const n = r.length / 2;
        for (let i = 0, k = n - 1; i < n; k = i++) {
          const yi = r[2 * i + 1], yk = r[2 * k + 1];
          if (yi > y !== yk > y) xs.push(r[2 * i] + ((y - yi) * (r[2 * k] - r[2 * i])) / (yk - yi));
        }
      }
      xs.sort((a, b) => a - b);
      for (let q = 0; q + 1 < xs.length; q += 2) {
        const i0 = Math.max(0, Math.ceil((xs[q] - this.x0) / this.res - 0.5)), i1 = Math.min(this.nx - 1, Math.floor((xs[q + 1] - this.x0) / this.res - 0.5));
        for (let i = i0; i <= i1; i++) if (fn(j * this.nx + i)) return true;
      }
    }
    return false;
  }
  /** Visits the cells within `rad` of a segment. */
  scanSeg(ax, ay, bx, by, rad, fn) {
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - rad - this.x0) / this.res)), i1 = Math.min(this.nx - 1, Math.floor((Math.max(ax, bx) + rad - this.x0) / this.res));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - rad - this.y0) / this.res)), j1 = Math.min(this.ny - 1, Math.floor((Math.max(ay, by) + rad - this.y0) / this.res));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const x = this.x0 + (i + 0.5) * this.res, y = this.y0 + (j + 0.5) * this.res;
        if (closestOnSegment(x, y, ax, ay, bx, by)[2] <= rad && fn(j * this.nx + i)) return true;
      }
    return false;
  }
  fill(rings, v = 1, pad = 0) {
    this.scanRings(rings, (k) => { this.a[k] = v; });
    if (pad > 0) this.strokeRings(rings, pad, v);
  }
  strokeRings(rings, rad, v = 1) {
    for (const r of rings) {
      const n = r.length / 2;
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.scanSeg(r[2 * i], r[2 * i + 1], r[2 * j], r[2 * j + 1], rad, (k) => { this.a[k] = v; }); }
    }
  }
  strokeLine(p, rad, v = 1) {
    for (let i = 0; i + 3 < p.length; i += 2) this.scanSeg(p[i], p[i + 1], p[i + 2], p[i + 3], rad, (k) => { this.a[k] = v; });
  }
  /** True if any cell inside the rings, or within `pad` of their edges, is set. */
  hits(rings, pad = 0) {
    if (this.scanRings(rings, (k) => this.a[k] !== 0)) return true;
    if (pad <= 0) return false;
    for (const r of rings) {
      const n = r.length / 2;
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; if (this.scanSeg(r[2 * i], r[2 * i + 1], r[2 * j], r[2 * j + 1], pad, (k) => this.a[k] !== 0)) return true; }
    }
    return false;
  }
}

lap('干将路');
// ---------- 干将路: two carriageways with the river between ----------
// 干将路 is a divided road with 干将河 down its middle (两路夹一河); the
// banks between the river and the carriageways are lawns and trees, and
// houses line only the outer sides. River banks don't keep their bearing in
// the warp, so in places the river drifts out from between the carriageways.
// Water and green near the road are placed again relative to the median
// line of the warped carriageways, at their real distance from the full-size
// median; the land between the carriageways is kept free of buildings.

const GANJIANG = new Set(['干将东路', '干将西路']);
/** Median of a divided road running roughly east-west: samples {x, y, nx, ny, sep} sorted by x. */
function medianOf(lines) {
  const segs = [];
  for (const { p, o } of lines) {
    for (let j = 0; j + 3 < p.length; j += 2) {
      const [ax, ay, bx, by] = p.slice(j, j + 4);
      const L = Math.hypot(bx - ax, by - ay);
      if (L > 0.5) segs.push({ ax, ay, bx, by, L, east: (bx - ax) * o > 0 });
    }
  }
  const out = [];
  for (const a of segs) {
    for (let t = 2; t < a.L; t += 4) {
      const x = a.ax + ((a.bx - a.ax) * t) / a.L, y = a.ay + ((a.by - a.ay) * t) / a.L;
      let best = null, bd = 70;
      for (const b of segs) {
        if (b.east === a.east) continue;
        const [qx, qy, d] = closestOnSegment(x, y, b.ax, b.ay, b.bx, b.by);
        if (d < bd) { bd = d; best = [qx, qy]; }
      }
      if (best) out.push({ x: (x + best[0]) / 2, y: (y + best[1]) / 2, sep: bd });
    }
  }
  out.sort((p, q) => p.x - q.x);
  // Thin to one sample per 3 m of x, averaging, then derive normals (left of eastward).
  const thinned = [];
  for (const q of out) {
    const last = thinned[thinned.length - 1];
    if (last && q.x - last.x0 < 3) { last.n++; last.x += (q.x - last.x) / last.n; last.y += (q.y - last.y) / last.n; last.sep += (q.sep - last.sep) / last.n; }
    else thinned.push({ x0: q.x, x: q.x, y: q.y, sep: q.sep, n: 1 });
  }
  for (let i = 0; i < thinned.length; i++) {
    const a = thinned[Math.max(0, i - 2)], b = thinned[Math.min(thinned.length - 1, i + 2)];
    const tx = b.x - a.x || 1, ty = b.y - a.y, L = Math.hypot(tx, ty);
    thinned[i].nx = -ty / L;
    thinned[i].ny = tx / L;
  }
  return thinned;
}
/** Median sample interpolated at x, or null outside the samples or across a gap. */
function medianAt(M, x) {
  if (!M.length || x < M[0].x || x > M[M.length - 1].x) return null;
  let lo = 0, hi = M.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (M[mid].x <= x) lo = mid; else hi = mid; }
  const a = M[lo], b = M[hi];
  if (b.x - a.x > 30) return null;
  const f = b.x > a.x ? (x - a.x) / (b.x - a.x) : 0;
  const lerp = (k) => a[k] + (b[k] - a[k]) * f;
  return { x, y: lerp('y'), nx: lerp('nx'), ny: lerp('ny'), sep: lerp('sep') };
}
const gjCore = core.roads.filter((r) => GANJIANG.has(nameOf(r.n)) && r.o && r.k === 0);
const fullMedian = medianOf(gjCore);
const miniMedian = medianOf(gjCore.map((r) => ({ p: warpFlat(r.p, false, 8), o: r.o })));
// Where the full-size river runs between the carriageways.
const coreWater = core.water.polys.map((w) => {
  const ring = unflat(w.p);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of ring) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  return { ring, minX, minY, maxX, maxY };
});
const coreWet = (x, y) => coreWater.some((w) => x >= w.minX && x <= w.maxX && y >= w.minY && y <= w.maxY && pointInRing([x, y], w.ring));
const riverRuns = [];
for (const m of fullMedian) {
  const between = [-3, 0, 3].some((o) => coreWet(m.x + m.nx * o, m.y + m.ny * o));
  const last = riverRuns[riverRuns.length - 1];
  if (between && last && m.x - last[1] < 25) last[1] = m.x;
  else if (between) riverRuns.push([m.x, m.x]);
}
const runEdge = (x) => {
  for (const [a, b] of riverRuns) if (x >= a && x <= b) return Math.min(x - a, b - x);
  return -1;
};
/** Lateral reach (full-size metres) of the realigned band on either side of the median. */
const GJ_BAND = 30;
const smooth01 = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const gjStats = { moved: 0, maxShift: 0 };
/** warp(), except near 干将路, where water and green keep their place across the road. */
const corridorWarp = (x, y) => {
  const w0 = warp(x, y);
  const mf = medianAt(fullMedian, x);
  if (!mf) return w0;
  const lat = (x - mf.x) * mf.nx + (y - mf.y) * mf.ny;
  if (Math.abs(lat) > GJ_BAND) return w0;
  const foot = medianAt(fullMedian, x - lat * mf.nx) ?? mf;
  const edge = runEdge(foot.x);
  if (edge < 0) return w0;
  const [wx] = warp(foot.x, foot.y);
  const mm = medianAt(miniMedian, wx);
  if (!mm) return w0;
  const k = smooth01((GJ_BAND - Math.abs(lat)) / 8) * smooth01(edge / 40);
  const tx = mm.x + mm.nx * lat, ty = mm.y + mm.ny * lat;
  const out = [w0[0] + (tx - w0[0]) * k, w0[1] + (ty - w0[1]) * k];
  const shift = Math.hypot(out[0] - w0[0], out[1] - w0[1]);
  if (shift > 0.5) { gjStats.moved++; gjStats.maxShift = Math.max(gjStats.maxShift, shift); }
  return out;
};

lap('water, green, plazas');
// ---------- water, green, plazas ----------

const warpPoly = (poly, step) => {
  const o = { p: warpFlat(poly.p, true, step, 0.3, corridorWarp) };
  const hl = (poly.hl ?? []).map((h) => warpFlat(h, true, step, 0.3, corridorWarp)).filter((h) => h.length >= 6);
  if (hl.length) o.hl = hl;
  return o;
};
const waterPolys = core.water.polys.map((w) => warpPoly(w, 4)).filter((w) => w.p.length >= 6);
const waterLines = core.water.lines.map((l) => ({ ...l, p: warpFlat(l.p, false, 6) })).filter((l) => l.p.length >= 4);
/**
 * Green the map draws over a block of houses (ISSUES B119): an unnamed lawn with a third of its area under the full
 * map's buildings (因果巷's north side between 人民路 and the car park, 全景 2019-04: an office block, walk-ups and a
 * courtyard; the lane lining refuses a lawn, so the block stood empty), and gardens that are really houses: 詹氏花园 on
 * 祥符寺巷 (卫星图: a block of old houses round small yards to the street, 全景 2017-05: old two-storey shops).
 */
const NOT_GREEN = new Set(['詹氏花园']);
const builtOver = (g) => {
  if (g.k !== 0 || g.n != null) return false;
  const R = unflat(g.p), A = Math.abs(signedArea(R));
  if (A < 300) return false;
  const [x0, y0, x1, y1] = [Math.min(...g.p.filter((_, i) => i % 2 === 0)), Math.min(...g.p.filter((_, i) => i % 2)), Math.max(...g.p.filter((_, i) => i % 2 === 0)), Math.max(...g.p.filter((_, i) => i % 2))];
  let under = 0;
  for (const b of core.buildings) { const [cx, cy] = ringCentre(b.p); if (cx > x0 && cx < x1 && cy > y0 && cy < y1 && pointInRing([cx, cy], R)) under += Math.abs(signedArea(unflat(b.p))); }
  for (let i = 0; i + 6 < core.infill.length; i += 7) { const [cx, cy, , hl, hw] = core.infill.slice(i, i + 5); if (cx > x0 && cx < x1 && cy > y0 && cy < y1 && pointInRing([cx, cy], R)) under += 4 * hl * hw; }
  return under / A > 0.3;
};
const notGreen = core.green.filter((g) => NOT_GREEN.has(core.names[g.n]) || builtOver(g));
log(`[mini] green left out (built over, B119): ${notGreen.map((g) => core.names[g.n] ?? `(${ringCentre(g.p).map(Math.round)})`).join(' ')}`);
const green = core.green.filter((g) => !notGreen.includes(g)).map((g) => ({ ...warpPoly(g, 6), k: g.k, ...(g.n !== undefined ? { n: g.n } : {}) })).filter((g) => g.p.length >= 6);
const plazas = core.plazas.map((p) => warpPoly(p, 6)).filter((p) => p.p.length >= 6);
// The green belt along both banks of the moat (环古城风貌带, ISSUES B61), as scripts/moat-band.mjs measured it on
// the satellite: every 10 m round the moat, from the water's edge out to where the trees and lawns stop at a
// street, a building or other water. Runs of 3 m and more become lawns (trees planted like any park's), so no
// house is put down on them; stretches an OSM park already covers are left to it.
const moatBelts = [];
{
  const MB = JSON.parse(readFileSync('data/moat-band.json', 'utf8'));
  const parks = core.green.filter((g) => g.k === 0).map((g) => unflat(g.p));
  const inPark = (x, y) => parks.some((r) => pointInRing([x, y], r));
  const n = MB.stations.length;
  for (const bank of ['inner', 'outer']) {
    const at = (i, f) => {
      const [x, y, tx, ty, inSide] = MB.stations[i], side = bank === 'inner' ? inSide : -inSide;
      const [d, w] = MB[bank][i], o = d + w * f;
      return [x - ty * side * o, y + tx * side * o];
    };
    const open = (i) => MB[bank][i][1] >= 3 && !inPark(...at(i, 0.5));
    // Start the walk round where a run ends, so no run is cut in two at the ring's seam.
    let start = 0;
    while (start < n && open(start)) start++;
    let run = [];
    const flush = () => {
      if (run.length >= 3) {
        const ring = [...run.map((i) => at(i, 0)), ...run.slice().reverse().map((i) => at(i, 1))];
        moatBelts.push({ p: warpFlat(ring.flat(), true, 6, 0.3, corridorWarp), bank });
      }
      run = [];
    };
    for (let k = 1; k <= n; k++) {
      const i = (start + k) % n;
      if (open(i)) run.push(i);
      else flush();
    }
    flush();
  }
  for (const b of moatBelts) if (b.p.length >= 6) green.push({ p: signedArea(unflat(b.p)) > 0 ? b.p : unflat(b.p).reverse().flat(), k: 0 });
  log(`[mini] moat belts: ${moatBelts.filter((b) => b.bank === 'inner').length} inner, ${moatBelts.filter((b) => b.bank === 'outer').length} outer`);
}
const wet = new Raster(bounds, 1);
for (const w of waterPolys) wet.fill([w.p, ...(w.hl ?? [])]);
/** The water as it stands here, under a name no block below shadows (halfBlock: a 现实表 house stops at the water). */
const wetGround = wet;
log(`[mini] water ${waterPolys.length} polys, ${waterLines.length} lines; green ${green.length}; plazas ${plazas.length}`);
log(`[mini] 干将河 realigned between the carriageways: runs ${JSON.stringify(riverRuns.map((r) => r.map(Math.round)))}, ${gjStats.moved} points moved (max ${gjStats.maxShift.toFixed(1)} m)`);

lap('roads');
// ---------- roads ----------
// Main roads, pedestrian streets, the named historic streets and everything
// inside a patch stay. Minor lanes would crowd together in the squeezed
// blocks, so they are thinned: a lane is dropped where it runs alongside a
// road already kept, or where it would end up in a canal.

const kept = [];
// 去折返尖角 (red7 批三, ISSUES R84): the eight turn-backs over 135° on 无名30 #3083, 无名39 #3093, 无名34 #2925 and 无名44
// #2164 that the first 清路线 (cleanRoutes, below) never took — on the compact map's points (folds.mjs's reading, the
// 11-20 census; the other twelve the census found are left, 待办 ⑤). At the end of every lap (foldStep, from lap) a
// point within 0.15 m of one of these, inside a way, shared by no other way, turning back by more than 135°, goes: so
// each goes right after the step that leaves it, before anything is put down along the way it bends. Each once; its
// 路面表 stretches (sg) moved along with the line. FOLD_DEBUG=1 logs, at every lap, the ways' points within 1 m of
// each spot. (Not the whole clean late: R73 r10's late 清路线 moved a way out from under a low wall at (472,-141).)
// (The fourth of them, 无名34's (127,585.1), is the middle of three: gone, the point before it, (127.4,583.4), still turned
// 113° and the pavement on that hook ran onto the lane's bricks at (132,583), pavements-on-paving, red7 批三 gen 1; it
// goes once that one has, at its own 100°.)
// (Points that go whatever they turn (0°), red7 批四 R86 — 前根子巷, OSM's own shape squeezed: its L's bend, 9 m in town,
// came down to 4.3 m, shorter than the lane is wide, and its east arm (#2061) left the bend's foot at 133° to it, a Y two
// wheels turned 169° in 3.8 m at (62,-254); (60.7,-252.9) goes and the north arm runs straight to the foot, a T at 99°. And
// the arm's jog north round a yard, 17 × 13 m in town, came down to 8 × 6 m with nothing in it: cars went north and
// straight back south, 174° in 8 m at (71,-246); its four points go and the arm runs straight.)
const FOLD_SPOTS = [[471, -150.1], [504.3, 627.5], [499.6, 627.7], [127, 585.1], [127.4, 583.4, 100, 3], [-67.8, 116.1], [-69.3, 115.9], [-54.2, 131.4], [-55.7, 131.2],
  [60.7, -252.9, 0], [70.8, -250.3, 0], [72.8, -249.8, 0], [72.3, -246.5, 0], [79.3, -244.9, 0]];
const foldGone = new Set();
function foldStep(stage) {
  let roads;
  try { roads = kept; } catch { return; }
  if (!roads.length) return;
  const uses = new Map();
  for (const r of roads) for (let j = 0; j < r.p.length; j += 2) { const k = `${r.p[j]},${r.p[j + 1]}`; uses.set(k, (uses.get(k) ?? 0) + 1); }
  const turn = (p, j) => {
    const ax = p[j] - p[j - 2], ay = p[j + 1] - p[j - 1], bx = p[j + 2] - p[j], by = p[j + 3] - p[j + 1], la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    return la && lb ? (Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / la / lb))) * 180) / Math.PI : 180;
  };
  FOLD_SPOTS.forEach(([fx, fy, over = 135, after = -1], si) => {
    const near = [];
    for (const r of roads) {
      for (let j = 0; j < r.p.length; j += 2) {
        const d = Math.hypot(r.p[j] - fx, r.p[j + 1] - fy);
        if (d > 1) continue;
        const inside = j > 0 && j + 3 < r.p.length, t = inside ? turn(r.p, j) : 0, shared = uses.get(`${r.p[j]},${r.p[j + 1]}`) > 1;
        near.push(`#${roads.indexOf(r)} 点${j / 2}/${r.p.length / 2} (${r.p[j]},${r.p[j + 1]}) ${inside ? `转${t.toFixed(0)}°` : '端点'}${shared ? ' 共点' : ''}`);
        if (foldGone.has(si) || (after >= 0 && !foldGone.has(after)) || d > 0.15 || !inside || shared || t <= over) continue;
        const P = []; for (let k = 0; k < r.p.length; k += 2) P.push([r.p[k], r.p[k + 1]]);
        const i = j / 2, Lo = [0]; for (let k = 1; k < P.length; k++) Lo.push(Lo[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]));
        const chord = Math.hypot(P[i + 1][0] - P[i - 1][0], P[i + 1][1] - P[i - 1][1]), cut = Lo[i + 1] - Lo[i - 1] - chord;
        const map = (s) => (s <= Lo[i - 1] ? s : s >= Lo[i + 1] ? s - cut : Lo[i - 1] + ((s - Lo[i - 1]) * chord) / (Lo[i + 1] - Lo[i - 1] || 1));
        if (r.sg) r.sg = r.sg.map((v, k) => (k % 5 < 2 ? Math.round(map(v) * 10) / 10 : v));
        r.p.splice(j, 2);
        foldGone.add(si);
        R9.foldsDropped = (R9.foldsDropped ?? 0) + 1;
        log(`[mini] 去折返尖角：${stage} 之后，${r.sk ?? nameOf?.(r.n) ?? ''} #${roads.indexOf(r)} 点 (${P[i]}) 转 ${t.toFixed(0)}° 去掉`);
        return;
      }
    }
    if (process.env.FOLD_DEBUG && near.length) log(`[mini] 折返尖角盯点 ${si} (${fx},${fy}) ${stage} 之后：${near.join('；')}`);
  });
}
const candidates = [];
// The footbridges over the moat with no name in OSM, named where they are (ISSUES B61): 吴门桥 from 盘门 to the
// south bank, a single stone arch; 蟠龙桥 between it and 人民桥, three arches (枣市桥's stones moved here in 2003).
// Each footbridge's stone arches and real width (ar, w): 万年桥 three arches (rebuilt 2004), 吴门桥 one high arch
// about 5 m wide, 蟠龙桥 three, about 4 m (枣市桥 was).
// 吴门桥 really stands about 10 m over the water, 66 m long with flights of steps either side (盘门景区, ISSUES R43): its
// deck's crown height over the street, `bh`.
const FOOT_BRIDGES = new Map([['万年桥', { ar: 3 }], ['吴门桥', { ar: 1, w: 5, bh: 8 }], ['蟠龙桥', { ar: 3, w: 4 }]]);
// The footbridge over the moat north of 阊门 (北码头) has no name anywhere we could find; it is level across the water on
// stone piers, a straight granite flight with granite balustrades up to it at either end, some 4.5 m (全景 2017-05 from
// the east bank, 卫星图: a narrow straight deck; ISSUES R43).
const UNNAMED_FOOT_BRIDGES = [[-1891, 785, { bh: 4.5, bf: 1, w: 3 }]];
{
  const NAMED = [['吴门桥', -764, -2515], ['蟠龙桥', -468, -2462]];
  for (const r of core.roads) {
    if (!r.b) continue;
    if (r.k === 4 && r.p.length === 4) {
      const mx = (r.p[0] + r.p[2]) / 2, my = (r.p[1] + r.p[3]) / 2;
      const hit = NAMED.find(([, x, y]) => Math.hypot(mx - x, my - y) < 30);
      if (hit) {
        r.n = names.indexOf(hit[0]);
        if (r.n < 0) { r.n = names.length; names.push(hit[0]); }
      }
      const plain = UNNAMED_FOOT_BRIDGES.find(([x, y]) => Math.hypot(mx - x, my - y) < 20);
      if (plain) Object.assign(r, plain[2]);
    }
    const F = FOOT_BRIDGES.get(nameOf(r.n));
    if (F) Object.assign(r, F);
  }
}
log(`[mini] footpaths that are really lanes: ${fixMappedLanes(core.roads, nameOf)}`);
const midInTown = (r) => { const m = Math.floor(r.p.length / 4) * 2; return pointInRing([r.p[m], r.p[m + 1]], moatRing); };
log(`[mini] named footpaths in the town walked and ridden as lanes: ${walkedLanes(core.roads, nameOf, midInTown).join(' ')}`);
log(`[mini] pedestrian stretches of paved car streets driven through: ${driveThroughPaved(core.roads, nameOf)}`);
// The footpaths of the moat belt (ISSUES B61): most of their length within 90 m of the moat's centre line,
// either bank, and the footbridges over it. Kept whole, not thinned.
const ringDist = (x, y) => {
  let d = Infinity;
  for (const s of ringSegs.near(x, y, 120)) d = Math.min(d, closestOnSegment(x, y, s[0], s[1], s[2], s[3])[2]);
  return d;
};
const moatPath = (r) => {
  if (r.k !== 4) return false;
  let near = 0;
  for (let i = 0; i < r.p.length; i += 2) if (ringDist(r.p[i], r.p[i + 1]) < 90) near++;
  return near / (r.p.length / 2) >= 0.7;
};
// (Added after the other roads are settled, so the streets keep their numbers and what is seeded by them.)
const moatPaths = [];
// 东吴桥: a concrete bridge on columns from 苏州大学 over the moat and on east past the old blocks, about 6 m up, a 7 m
// deck with a dashed yellow line between pale green balustrades with ball-topped posts and black lamps; at the campus
// end it comes down round a spiral (全景 2017-05 on the deck; ISSUES R43). Cars from the campus use it, the town's
// traffic doesn't (`nt`, roadStandard.mjs BARRIER_BRIDGES). Kept whole, with the moat paths; Terrain lays it out as a
// town viaduct (`vd`).
const DONGWU = { w: 7, vd: 6 };
const dongwu = [];
core.roads.forEach((r, i) => {
  if (nameOf(r.n) === '东吴桥') {
    const p = warpFlat(r.p, false, 8);
    if (p.length >= 4) dongwu.push({ ...r, ...DONGWU, p });
    return;
  }
  const inside = allInPatch(r.p);
  if (r.k === 4 && !inside && !moatPath(r)) return;
  if (r.k === 4 && !inside) {
    const p = warpFlat(r.p, false, 8);
    if (p.length >= 4) moatPaths.push({ ...r, p, mp: 1 });
    return;
  }
  const p = warpFlat(r.p, false, 8);
  if (p.length < 4) return;
  const road = { ...r, p };
  if (inside || r.k <= 1 || r.k === 3 || KEY_STREETS.has(nameOf(r.n))) kept.push(road);
  else {
    let len = 0;
    for (let j = 0; j + 3 < p.length; j += 2) len += Math.hypot(p[j + 2] - p[j], p[j + 3] - p[j + 1]);
    candidates.push({ road, len, prio: (r.n >= 0 ? 1000 : 0) + len + hash01(i), town: midInTown(r) });
  }
});
const segGrid = new BoxGrid(30);
const addSegs = (r) => {
  for (let j = 0; j + 3 < r.p.length; j += 2) {
    const [ax, ay, bx, by] = r.p.slice(j, j + 4);
    segGrid.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), { ax, ay, bx, by, half: r.w / 2 });
  }
};
kept.forEach(addSegs);
candidates.sort((a, b) => b.prio - a.prio);
let droppedCrowded = 0, droppedWet = 0;
for (const c of candidates) {
  const { road, len } = c;
  const p = road.p;
  let samples = 0, crowded = 0, inWater = 0;
  let along = 0;
  for (let j = 0; j + 3 < p.length; j += 2) {
    const ax = p[j], ay = p[j + 1], bx = p[j + 2], by = p[j + 3];
    const L = Math.hypot(bx - ax, by - ay);
    for (let t = 0; t < L; t += 3) {
      const s = along + t;
      if (s < 10 || s > len - 10) continue;
      const x = ax + ((bx - ax) * t) / L, y = ay + ((by - ay) * t) / L;
      samples++;
      if (!road.b && wet.get(x, y)) inWater++;
      for (const g of segGrid.near(x, y, 30)) {
        if (closestOnSegment(x, y, g.ax, g.ay, g.bx, g.by)[2] < g.half + road.w / 2 + 12) { crowded++; break; }
      }
    }
    along += L;
  }
  // (A lane registered in 无名路.tsv or added from extra-ways (sk, T44) stays whatever the squeeze says: the sweep's
  // tables are kept on it; F3 无名37 and F1 无名43 had gone, frontage-lint 「游戏地图里没有」.)
  if (samples && inWater / samples > 0.1 && !road.sk) { droppedWet++; continue; }
  if (samples && crowded / samples > 0.35) { droppedCrowded++; c.crowded = true; continue; }
  kept.push(road);
  addSegs(road);
}
const vkey = (x, y) => `${x},${y}`;
// A crowded piece that joins the rest of its lane to a street (main or medium class, or a
// pedestrian or stone street) comes back: without it the lane stops short of the street it really
// opens onto (官库巷 at 人民路, 瓣莲巷 at 养育巷, 西支家巷 at 道前街, 第一天门 at 宫巷). So does a
// piece between two kept stretches of the same lane. Lanes meeting other lanes stay thinned.
/** Mapped as lanes, really part of a pedestrian street: 太监弄's arm up to 观前街 (B12). */
const WALKED_PIECES = new Set(['太监弄']);
let rejoined = 0;
/** Every crowded piece brought back, for the one-way pass below. */
const restored = [];
const rejoinedNames = [];
for (let grew = true; grew; ) {
  grew = false;
  const at = new Map();
  for (const r of kept) for (let j = 0; j < r.p.length; j += 2) {
    const k = vkey(r.p[j], r.p[j + 1]);
    if (!at.has(k)) at.set(k, { names: new Set(), street: false });
    at.get(k).names.add(r.n ?? -1);
    if (r.k <= 1 || r.k === 3) at.get(k).street = true;
  }
  for (const c of candidates) {
    const r = c.road, n = r.p.length;
    if (!c.crowded || r.n == null || r.n < 0 || r.k !== 2) continue;
    const ends = [at.get(vkey(r.p[0], r.p[1])), at.get(vkey(r.p[n - 2], r.p[n - 1]))];
    const own = (s) => s?.names.has(r.n), other = (s) => s?.street && [...s.names].some((m) => m !== r.n);
    // Joins its lane to a street, or fills a gap between two kept stretches of it (碧凤坊).
    if (!((own(ends[0]) && (other(ends[1]) || own(ends[1]))) || (own(ends[1]) && other(ends[0])))) continue;
    c.crowded = false;
    if (WALKED_PIECES.has(nameOf(r.n))) r.k = 3;
    kept.push(r);
    restored.push(r);
    addSegs(r);
    droppedCrowded--;
    rejoined++;
    rejoinedNames.push(nameOf(r.n));
    grew = true;
  }
}
// Every named lane inside the moat comes back, crowded or not (用户 10-06: as close to the real
// network as the squeeze allows, R25). Those narrower than a car (4.5 m) are walked and ridden only.
let named = 0;
for (const c of candidates) {
  // (And a lane with tables of its own though no name, 无名3, T44.)
  if (!c.crowded || !c.town || ((c.road.n == null || c.road.n < 0) && !c.road.sk) || c.road.k !== 2) continue;
  c.crowded = false;
  kept.push(c.road);
  restored.push(c.road);
  addSegs(c.road);
  droppedCrowded--;
  named++;
}
// Lanes left cut off from the rest of the network (坝上巷 once 园林路 went, 西墙角, 钟楼东路, R25) get back
// the shortest run of crowded pieces, of any lane, that joins them up again.
const MAX_REJOIN = 250;
let reconnected = 0;
// Cars first (a car road joined up only by a lane too narrow for them is still cut off for them), then everyone.
const carRoad = (r) => r.k <= 1 || (r.k === 2 && r.w >= 4.5);
for (const carsOnly of [true, false]) for (let pass = 0; pass < 100; pass++) {
  const par = new Map();
  const find = (a) => { while (par.get(a) !== a) { par.set(a, par.get(par.get(a))); a = par.get(a); } return a; };
  const join = (a, b) => { if (!par.has(a)) par.set(a, a); if (!par.has(b)) par.set(b, b); par.set(find(a), find(b)); };
  for (const r of kept) if (!carsOnly || carRoad(r)) for (let j = 0; j + 3 < r.p.length; j += 2) join(vkey(r.p[j], r.p[j + 1]), vkey(r.p[j + 2], r.p[j + 3]));
  const size = new Map();
  for (const k of par.keys()) size.set(find(k), (size.get(find(k)) ?? 0) + 1);
  let main = null;
  for (const [k, n] of size) if (!main || n > size.get(main)) main = k;
  // The dropped pieces as a graph, vertex to vertex (a lane may meet one partway along: 坝上巷 and 园林路).
  const edges = new Map();
  for (const c of candidates) {
    if (!c.crowded || c.road.k !== 2 || (carsOnly && !carRoad(c.road))) continue;
    const p = c.road.p;
    for (let j = 0; j + 3 < p.length; j += 2) {
      const a = vkey(p[j], p[j + 1]), b = vkey(p[j + 2], p[j + 3]), L = Math.hypot(p[j + 2] - p[j], p[j + 3] - p[j + 1]);
      for (const [u, v] of [[a, b], [b, a]]) { if (!edges.has(u)) edges.set(u, []); edges.get(u).push({ to: v, c, L }); }
    }
  }
  // Shortest run from any island vertex to the main network (Dijkstra over the dropped pieces).
  let best = null;
  const dist = new Map(), via = new Map(), queue = [];
  for (const k of par.keys()) if (find(k) !== main && edges.has(k)) { dist.set(k, 0); queue.push(k); }
  while (queue.length) {
    queue.sort((a, b) => dist.get(a) - dist.get(b));
    const u = queue.shift();
    if (par.has(u) && find(u) === main) { best = u; break; }
    for (const e of edges.get(u) ?? []) {
      const d = dist.get(u) + e.L;
      if (d > MAX_REJOIN || d >= (dist.get(e.to) ?? Infinity)) continue;
      dist.set(e.to, d); via.set(e.to, { from: u, c: e.c });
      if (!queue.includes(e.to)) queue.push(e.to);
    }
  }
  if (!best) break;
  const before = reconnected;
  for (let k = best; via.has(k); k = via.get(k).from) {
    const { c } = via.get(k);
    if (!c.crowded) continue;
    c.crowded = false;
    kept.push(c.road);
    restored.push(c.road);
    addSegs(c.road);
    droppedCrowded--;
    reconnected++;
    rejoinedNames.push(nameOf(c.road.n) || '无名');
  }
  if (reconnected === before) break;
}
// A piece brought back between stretches of a one-way lane, mapped two-way, takes the lane's one-way:
// 碧凤坊's middle is one-way west like the rest (百度全景 2019, R24), and two-way it was a way in that
// no car could reach (R27). Only where the same lane runs one-way into or out of the piece's end.
/** Lanes one-way their whole length though the data has a stretch two-way: 碧凤坊 west from 临顿路 to 宫巷 (全景 2019). */
/** Streets two-way though the data has them one-way: 白塔西路, a yellow line down the middle and traffic both
 * ways at every point from 温家岸 to 长康里 (百度全景 2019, ISSUES R31); 东中市 west of 中街路, a steel railing
 * down the middle and traffic either side of it (全景 2022-01, ISSUES R48; divided below). */
const TWO_WAY_STREETS = new Set(['白塔西路', '东中市']);
let twoWay = 0;
for (const r of kept) if (r.o && TWO_WAY_STREETS.has(nameOf(r.n))) { delete r.o; twoWay++; }
log(`[mini] made two-way: ${twoWay} ways`);
const ONE_WAY_LANES = new Set(['碧凤坊']);
let inherited = 0;
for (const r of [...restored, ...kept.filter((k) => ONE_WAY_LANES.has(nameOf(k.n)))]) {
  if (r.o || r.k !== 2 || r.n == null || r.n < 0) continue;
  const n = r.p.length, dirs = new Set();
  for (const [x, y, atStart] of [[r.p[0], r.p[1], true], [r.p[n - 2], r.p[n - 1], false]]) {
    for (const o of kept) {
      if (o === r || o.n !== r.n || !o.o) continue;
      const m = o.p.length;
      const oStart = o.p[0] === x && o.p[1] === y, oEnd = o.p[m - 2] === x && o.p[m - 1] === y;
      if (!oStart && !oEnd) continue;
      // Does the neighbour's traffic arrive at the shared point? Then ours leaves it, and the other way round.
      const arrives = (oEnd && o.o > 0) || (oStart && o.o < 0);
      dirs.add(arrives === atStart ? 1 : -1);
    }
  }
  if (dirs.size !== 1) continue;
  r.o = [...dirs][0];
  inherited++;
}
log(`[mini] restored lane pieces made one-way like the rest of their lane: ${inherited}`);
// Bridges and stubs whose connections were dropped would float on their own.
for (let pass = 0; pass < 4; pass++) {
  const uses = new Map();
  for (const r of kept) for (let j = 0; j < r.p.length; j += 2) { const k = vkey(r.p[j], r.p[j + 1]); uses.set(k, (uses.get(k) ?? 0) + 1); }
  const before = kept.length;
  for (let i = kept.length - 1; i >= 0; i--) {
    const r = kept[i];
    // (The moat belt's footpaths and footbridges stay: they join paths across the open ground.)
    if (r.k <= 1 || r.k === 3 || r.mp || r.sk || allInPatch(r.p)) continue;
    const n = r.p.length;
    const a = uses.get(vkey(r.p[0], r.p[1])) > 1, b = uses.get(vkey(r.p[n - 2], r.p[n - 1])) > 1;
    let len = 0;
    for (let j = 0; j + 3 < n; j += 2) len += Math.hypot(r.p[j + 2] - r.p[j], r.p[j + 3] - r.p[j + 1]);
    if ((r.b && !(a && b)) || (!a && !b && len < 40)) kept.splice(i, 1);
  }
  if (kept.length === before) break;
}
kept.push(...moatPaths);
log(`[mini] moat belt footpaths kept: ${moatPaths.length}`);
kept.push(...dongwu);
log(`[mini] 东吴桥 kept: ${dongwu.length} ways, ${dongwu.reduce((n, r) => n + r.p.length / 2, 0)} points`);
// 扫街补回的无名巷 (D5 spot-check 11-10): lanes without a name the squeeze left out as crowded, which the panoramas walk
// down and the sweep's points stand in (the game's camera had stood on the next street over): [real point on the lane].
// The crowded way through each point comes back whole, last, so the other roads keep their numbers.
// 庆元坊's arm north to 马医科 past the 老年大学 gate (全景 2014-05 庆元坊 #1); the back lane behind 平安坊's east side
// (全景 2019-04 无名巷 #1).
/** The 现实表's lane-mouth and junction yards (plazas): not courts the streets stop at. */
const MOUTH_YARDS = new Set();
/** Each MOUTH_YARDS yard's row frame (the way its street runs there), B148. */
const MOUTH_YARD_FRAME = new Map();
const SWEEP_LANES = [[-451, -49], [-87, 242]];
{
  const back = [];
  for (const [x, y] of SWEEP_LANES) {
    const [mx, my] = warp(x, y);
    let best = null;
    for (const c of candidates) {
      if (!c.crowded || c.road.k !== 2) continue;
      for (let j = 0; j + 3 < c.road.p.length; j += 2) { const d = closestOnSegment(mx, my, ...c.road.p.slice(j, j + 4))[2]; if (!best || d < best.d) best = { c, d }; }
    }
    if (!best || best.d > 4) { back.push(`(${x},${y}) 没找到`); continue; }
    best.c.crowded = false;
    kept.push(best.c.road);
    addSegs(best.c.road);
    droppedCrowded--;
    back.push(`(${x},${y})`);
  }
  log(`[mini] 扫街补回的无名巷: ${back.join(' ')}`);
}
log(`[mini] roads kept ${kept.length} of ${core.roads.length} (lanes dropped: ${droppedCrowded} crowded, ${droppedWet} in water; ${rejoined} crowded pieces kept to join their lanes up, ${named} named lanes in the town, ${reconnected} to join cut-off lanes to the network: ${rejoinedNames.join(' ')})`);
// 临顿路 is a boulevard of two carriageways with planted belts (百度全景, 2019), mapped as one
// two-way line: it is divided here, so its profile can lay it out as 人民路's is. 临顿河 runs
// just behind its west pavement, closer in the squeezed map than the street is wide, so the
// carriageways move east where the canal comes near (the southbound one keeps its pavement
// and a bank's width clear of the water).
// North of the 西北街/东北街 crossing the same boulevard carries straight on as 齐门路 (全景 2019-04, ISSUES
// R42): the two streets' carriageways meet end to end there, an open crossroads, rather than each closing
// up to the one point the map has (which left a knot of tapers and pavement in the middle).
const plainWay = (r) => r.k <= 1 && !r.o && !r.u && r.p.length >= 4;
const endKeys = (name) => new Set(kept.filter((r) => names[r.n] === name && plainWay(r)).flatMap((r) => [vkey(r.p[0], r.p[1]), vkey(r.p.at(-2), r.p.at(-1))]));
const qmStart = [...endKeys('临顿路')].find((k) => endKeys('齐门路').has(k));
const ldSplit = {};
/** 齐门路 south of this (北园路 and the way back to its line): laid out here, past 苏州博物馆, and left so. */
let qmLaidBelow = -Infinity;
{
  const width = carriagewayWidth('临顿路'), apart = width + 0.3, walk = 3.4, bank = 1.2;
  // (Not by its own bridges: the canal crossing under it there isn't one along its bank. The one by 西北街
  // pushed the street's north end 6 m east, off 齐门路's line, R42.)
  const bridges = kept.filter((r) => names[r.n] === '临顿路' && r.b).flatMap((r) => r.p.slice(0, -2).flatMap((_v, i) => (i % 2 ? [] : [r.p.slice(i, i + 4)])));
  const byBridge = (x, y) => bridges.some((q) => closestOnSegment(x, y, q[0], q[1], q[2], q[3])[2] < 12);
  const room = (x, y, nx, ny) => {
    if (byBridge(x, y)) return Infinity;
    for (let d = 1; d < 30; d += 0.5) if (wet.get(x - nx * d, y - ny * d)) return d;
    return Infinity;
  };
  const stats = divideStreet(kept, names, '临顿路', [0, 1], (x, y, nx, ny) => {
    // The least room nearby, so the offset doesn't swing from vertex to vertex.
    let least = Infinity;
    for (const t of [-24, -12, 0, 12, 24]) least = Math.min(least, room(x - ny * t, y + nx * t, nx, ny));
    const left = Math.min(apart / 2, Math.max(0.5, least - width / 2 - walk - bank));
    return [apart - left, left];
  }, {
    through: qmStart ? [qmStart] : [], out: ldSplit, leave: kept.filter((r) => names[r.n] === '齐门路'),
    // Toward 齐门路 the shift for the canal is evened out over no more than the way left, so the street
    // comes back toward its line as the canal turns away, not carrying the canal's shift on into the crossing.
    reach: qmStart ? (x, y) => Math.min(60, Math.max(12, Math.hypot(x - +qmStart.split(',')[0], y - +qmStart.split(',')[1]))) : undefined,
  });
  log(`[mini] 临顿路 divided: ${JSON.stringify(stats)}${qmStart ? `, carries on into 齐门路 at ${qmStart}` : ''}`);
}
// 齐门路 from there to 北园路 (全景 2019-04): two lanes each way, a hedge belt with trees either side; outside
// the west belt a side lane where cars park, outside the east one only the pavement and 苏州博物馆's wall.
// The squeezed map has the museum's west range 8.5 m from the street's line (13 m really), so the street
// moves west past it, as far as 平家巷; at the crossing it starts where 临顿路's carriageways end.
{
  const sec = PROFILES.齐门路.sections[0], wide = (side) => { const s = wayOf(sec, side); return s.motor + s.belt + s.lane; };
  // (A little more than the painted median's 0.3 m between them: the bend past the museum brings them closer.)
  // North of 北园路 one carriageway each way either side of the double yellow line, nothing between them (全景 2019-04;
  // carriagewayWidth is the widest section's, the belted one south of 北园路, which left a 5 m strip down the middle).
  const sec1 = PROFILES.齐门路.sections[1];
  const east = wide('right') / 2 + 0.25, west = wide('left') / 2 + 0.25, north = wayOf(sec1, 'right').motor / 2 + 0.15;
  const crossAt = (cross) => {
    const mine = new Set(kept.filter((r) => names[r.n] === '齐门路').flatMap((r) => r.p.flatMap((v, i) => (i % 2 ? [] : [vkey(v, r.p[i + 1])]))));
    for (const r of kept) if (names[r.n] === cross) for (let i = 0; i < r.p.length; i += 2) if (mine.has(vkey(r.p[i], r.p[i + 1]))) return r.p[i + 1];
    return null;
  };
  const ease = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
  const q = qmStart && ldSplit.split?.get(qmStart);
  const [jx, jy] = qmStart ? qmStart.split(',').map(Number) : [0, -Infinity];
  const r0 = q ? (q.right[0] - jx) * q.nx + (q.right[1] - jy) * q.ny : east, l0 = q ? -((q.left[0] - jx) * q.nx + (q.left[1] - jy) * q.ny) : west;
  const pj = crossAt('平家巷'), by = crossAt('北园路');
  qmLaidBelow = by + 25;
  /** How far west the street moves past the museum, easing back to its line north of 平家巷. */
  const MUSEUM_SHIFT = 4.5;
  const stats = divideStreet(kept, names, '齐门路', [0, 1], (x, y) => {
    // North of 北园路: no belts, the carriageways as far apart as before (R30).
    const s = MUSEUM_SHIFT * (1 - ease((y - pj + 23) / 48));
    // (Closing up over the first few metres past the crossing: a longer taper left a planted nose in the road.)
    const toNorth = ease((y - by) / 8);
    let right = east - s + (north - east + s) * toNorth, left = west + s + (north - west - s) * toNorth;
    // Out of the crossing the median eases over from where 临顿路's ends; the carriageways close up to each
    // other at once (临顿路's are wider), so no strip of ground opens between them.
    const t = ease((y - jy) / 15), mid = (r0 - l0) / 2 + ((right - left) / 2 - (r0 - l0) / 2) * t, half = (right + left) / 2;
    return [half + mid, half - mid];
  }, { fixed: q ? new Map([[qmStart, q]]) : undefined, smooth: false });
  log(`[mini] 齐门路 divided: ${JSON.stringify(stats)}, from 临顿路 [${r0.toFixed(1)}, ${l0.toFixed(1)}]`);
}
// Other streets with belts of hedge and trees each side and side lanes outside them (三块板: 养育巷,
// 中街路, 司前街, 东大街, 景德路; 百度全景 2019-2022, ISSUES R29; 白塔东路 from 临顿路 to 平江路, R43), mapped as
// one two-way line. No canal close by: the carriageways sit evenly either side of it.
// (白塔东路 only as far as its bridge over 平江河: east of it a plain two-way road.)
const btWest = new Set();
{
  const own = kept.filter((r) => names[r.n] === '白塔东路' && !r.o && !r.u && r.p.length >= 4);
  const ends = (r) => [vkey(r.p[0], r.p[1]), vkey(r.p.at(-2), r.p.at(-1))];
  const reached = new Set(kept.filter((r) => names[r.n] === '临顿路').flatMap((r) => r.p.flatMap((v, i) => (i % 2 ? [] : [vkey(v, r.p[i + 1])]))));
  for (let grew = true; grew; ) {
    grew = false;
    for (const r of own) if (!r.b && !btWest.has(r) && ends(r).some((k) => reached.has(k))) { btWest.add(r); ends(r).forEach((k) => reached.add(k)); grew = true; }
  }
}
// Each section sets its carriageways off the line by its own width, so they meet at the yellow line all the way:
// spaced by the widest section's (the belted one), the narrower sections left a 2-4.5 m strip down the middle that
// was paved and planted with street trees (景德路 west of 学士街, 中街路 north of 西墙角, 东大街 south of 新市路,
// 养育巷 by 干将路: ISSUES R48, as 齐门路 in R47). At a section's end, where the ways change width, they are spaced
// for the narrower section and ease out to the wider one's spacing over SECTION_EASE into it: the wider pair overlaps
// a little at the yellow line there, rather than the narrower pair leaving a wedge of kerbed ground between them.
const SECTION_EASE = 5;
/** Joins a two-way street's ways end to end where they meet at a vertex no other road uses (R48). */
function joinBreaks(name) {
  const plain = (r) => names[r.n] === name && r.k <= 1 && !r.o && !r.u && !r.b && r.p.length >= 4;
  for (let joined = true; joined; ) {
    joined = false;
    const uses = new Map();
    for (const r of kept) for (let i = 0; i < r.p.length; i += 2) { const k = vkey(r.p[i], r.p[i + 1]); uses.set(k, (uses.get(k) ?? 0) + 1); }
    const own = kept.filter(plain);
    for (const a of own) {
      const ka = vkey(a.p.at(-2), a.p.at(-1));
      if (uses.get(ka) !== 2) continue;
      const b = own.find((o) => o !== a && o.k === a.k && o.w === a.w && (vkey(o.p[0], o.p[1]) === ka || vkey(o.p.at(-2), o.p.at(-1)) === ka));
      if (!b) continue;
      const bp = vkey(b.p[0], b.p[1]) === ka ? b.p : reversed(b.p);
      a.p = a.p.concat(bp.slice(2));
      kept.splice(kept.indexOf(b), 1);
      joined = true;
      break;
    }
  }
}
function reversed(p) { const q = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); return q; }
// (白塔西路: a belt on its north side only, R57.)
for (const name of ['养育巷', '中街路', '司前街', '东大街', '景德路', '白塔东路', '白塔西路']) {
  if (name !== '白塔东路') joinBreaks(name); // (白塔东路's ways are picked out by object: btWest.)
  const prof = PROFILES[name], axis = streetAxis(kept, names, name, prof.from);
  // (Where the ways' width will step: applyRoadProfiles keeps a way's end at a junction within 25 m of the section's
  // end for the cut (中街路's ways end 6 m short of oblique 西墙角, where a path comes in), else cuts at the junction with
  // the cross street. The cross street's middle near the street, sectionEnd, can be metres off either. Plain breaks in
  // the street, a vertex only its two ways share, are joined up first: joinBreaks.)
  const uses = new Map();
  for (const r of kept) for (let i = 0; i < r.p.length; i += 2) { const k = vkey(r.p[i], r.p[i + 1]); uses.set(k, (uses.get(k) ?? 0) + 1); }
  const wayEnds = axis.own.flatMap((r) => [[r.p[0], r.p[1]], [r.p.at(-2), r.p.at(-1)]]).filter(([x, y]) => uses.get(vkey(x, y)) > 1);
  const ownKeys = new Set(axis.own.flatMap((r) => r.p.flatMap((v, i) => (i % 2 ? [] : [vkey(v, r.p[i + 1])]))));
  const nearest = (e, pts) => { let best = null, d = 25; for (const [x, y] of pts) { const a = axis.along(x, y); if (Math.abs(a - e) < d) { d = Math.abs(a - e); best = a; } } return best; };
  const ends = prof.sections.map((sec) => {
    const e = sectionEnd(axis, sec.until);
    if (!Number.isFinite(e)) return e;
    const cross = typeof sec.until === 'string' ? kept.filter((r) => names[r.n] === sec.until).flatMap((r) => r.p.flatMap((v, i) => (i % 2 === 0 && ownKeys.has(vkey(v, r.p[i + 1])) ? [[v, r.p[i + 1]]] : []))) : [];
    return nearest(e, wayEnds) ?? nearest(e, cross) ?? e;
  });
  const half = (sec, side) => { const w = wayOf(sec, side); return (w.motor + (w.split === 'belt' ? w.belt : 0) + w.lane) / 2 + 0.15; };
  const halves = prof.sections.map((sec) => [half(sec, 'right'), half(sec, 'left')]);
  const ease = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
  const offsets = (x, y) => {
    const at = axis.along(x, y);
    let [r, l] = halves[0];
    for (let i = 0; i + 1 < halves.length; i++) {
      if (!Number.isFinite(ends[i])) continue;
      const narrower = halves[i + 1][0] + halves[i + 1][1] < halves[i][0] + halves[i][1];
      const t = ease((at - ends[i]) / SECTION_EASE + (narrower ? 0 : 1));
      r += (halves[i + 1][0] - r) * t; l += (halves[i + 1][1] - l) * t;
    }
    return [r, l];
  };
  const stats = divideStreet(kept, names, name, [0, 1], offsets, { smooth: false, ...(name === '白塔东路' ? { only: (r) => btWest.has(r) } : {}) });
  log(`[mini] ${name} divided by section: ${JSON.stringify(stats)}`);
}
// 东中市 west of 中街路 (全景 2022-01, ISSUES R48): some 13 m, a steel railing down the middle, one lane each way and
// a non-motor lane by the kerb where cars park; no street trees. The map has a 6.6 m one-way lane there.
{
  const at = new Set(kept.filter((r) => names[r.n] === '中街路').flatMap((r) => r.p.flatMap((v, i) => (i % 2 ? [] : [vkey(v, r.p[i + 1])]))));
  const xs = kept.filter((r) => names[r.n] === '东中市').flatMap((r) => r.p.flatMap((v, i) => (i % 2 === 0 && at.has(vkey(v, r.p[i + 1])) ? [v] : [])));
  const x0 = xs.length ? Math.min(...xs) : -Infinity;
  const west = (r) => (r.p[0] + r.p.at(-2)) / 2 < x0 - 1;
  const half = 6.5 / 2 + 0.15;
  const stats = divideStreet(kept, names, '东中市', [1, 0], () => [half, half], { only: west });
  let n = 0;
  for (const r of kept) if (names[r.n] === '东中市' && r.o && west(r)) { r.m = 1; r.pt = -1; n++; }
  log(`[mini] 东中市 west of 中街路 divided: ${JSON.stringify(stats)}, ${n} carriageways railed`);
}
// Streets laid out section by section as they really are (人民路: lib/streetProfiles.mjs), before
// the carriageways are pushed apart, since what divides them decides how close they come.
const profiled = locateProfiles(kept, names, log);
const roadProfiles = applyRoadProfiles(kept, profiled);
log(`[mini] street profiles: ${JSON.stringify(roadProfiles.stats)} carriageway ways laid out`);
// 十梓街 east of 凤凰街 (全景 2022-09; the 2020-21 ones are of the metro works, hoardings down half the road): some
// 14 m, a green steel railing down the middle, one lane each way and a painted non-motor lane by the kerb where cars
// park. The map has two 4.8 m one-way ways some 6-8 m apart; left so, a strip of grass with plane trees ran between
// them (ISSUES R48).
{
  const fh = kept.filter((r) => names[r.n] === '凤凰街').flatMap((r) => r.p.filter((_v, i) => i % 2 === 0));
  const east = fh.length ? Math.max(...fh) : Infinity;
  let n = 0;
  for (const r of kept) {
    if (names[r.n] !== '十梓街' || !r.o || r.k > 1 || r.b) continue;
    if ((r.p[0] + r.p.at(-2)) / 2 < east - 10) continue;
    r.w = 7; r.f = 3; r.fp = 1; r.m = 1; r.jn = 1;
    n++;
  }
  log(`[mini] 十梓街 east of 凤凰街: ${n} one-way ways railed and drawn together`);
}
// 桃花坞大街 west of 中街路 (B3, ISSUES B132, 全景 2020-03, 2022-09 #5–17): one road of some 10 m, a yellow line, a lane
// each way to the kerb where cars park, no trees and no belt. The map has two 6.6 m one-way ways; left so, a hedge
// belt ran between them. (Its paved part east of 中街路 is a pedestrian street, `s` 3.)
{
  let n = 0;
  for (const r of kept) {
    if (names[r.n] !== '桃花坞大街' || !r.o || r.s === 3 || r.b) continue;
    for (const k of ['f', 'fp', 'v', 'vt', 'vs', 'vh']) delete r[k];
    // (B3 re-sweep: white parking bays along each kerb, cars parked in them, 全景 2022-09 #8, #9, #13; markings.ts.)
    // (Second road re-sweep 11-07: 5.9 m each (under 6, so markings.ts paints it as a carriageway drawn together), a lane and the parking strip, so the far kerb's white bays stand where the
    // panorama has them, some eight metres off: at 5 they were under the view's foot, 2022-09 #13 looking 164°, #14 165°.)
    r.w = 5.9; r.m = 2; r.jn = 1; r.pt = -1; r.pk = 1;
    n++;
  }
  log(`[mini] 桃花坞大街 west of 中街路: ${n} one-way ways drawn together, a yellow line between, parking bays at the kerbs`);
}
// 桃花桥路 (B3, B132): its trees by section, no street trees north of 韩衙庄 and camphors south of it (全景 2022-09). The
// profile's `road` has cut its two-way way at the sections; applyRoadProfiles lays out only one-way carriageways.
{
  const L = profiled.find((l) => l.name === '桃花桥路');
  let n = 0;
  for (const r of L?.axis.own ?? []) {
    if (!kept.includes(r) || r.o || r.p.length < 4) continue;
    // (The middle of its middle segment: a piece of two points is judged by its middle, not an end at the section's end.)
    const i = Math.floor((r.p.length / 2 - 1) / 2) * 2;
    const s = L.sectionAt((r.p[i] + r.p[i + 2]) / 2, (r.p[i + 1] + r.p[i + 3]) / 2);
    if (s.walkTree != null) { r.pt = s.walkTree; n++; }
    // (B3 second re-sweep: white parking bays along the kerbs north of 韩衙庄, 全景 2022-09 #1, #3–6.)
    if (s.pk) r.pk = 1;
  }
  log(`[mini] 桃花桥路 trees by section: ${n} pieces`);
}
// 中街路 from 西墙角 to 桃花坞大街 (B3 second re-sweep, 全景 2022-09 #1, #4, 中街路-1巷): one yellow line down the middle,
// not the profile's double one, and cars parked in white bays along both kerbs before the hoardings; over 桃坞桥 the
// line only. The profile has laid it out as two one-way carriageways: drawn together as 桃花坞大街's west part is.
{
  const L = profiled.find((l) => l.name === '中街路');
  let n = 0;
  for (const r of kept) {
    // (Its belted part south of 西墙角 is 9 m a carriageway: not these.)
    if (names[r.n] !== '中街路' || !r.o || r.u || r.p.length < 4 || r.w >= 6) continue;
    const i = Math.floor((r.p.length / 2 - 1) / 2) * 2;
    if (L?.sectionAt((r.p[i] + r.p[i + 2]) / 2, (r.p[i + 1] + r.p[i + 3]) / 2)?.name !== '西墙角—桃花坞大街') continue;
    r.m = 2; r.jn = 1;
    if (!r.b) r.pk = 1;
    n++;
  }
  log(`[mini] 中街路 north of 西墙角: ${n} carriageways drawn together, one yellow line, parking bays`);
}
// Junctions the warp squeezes up against a panorama's point, so that the lane opens straight ahead where the panorama has
// it off to one side (B3 fifth re-sweep): [the street the junction is on, a real point beside the junction (the
// vertex there of that street nearest its warp is the junction), a real point the way to slide it, metres along the
// street]. Every road's vertex at the junction goes with it.
// - 大营弄 at 前新街 (全景 2022-09 大营弄 #3 looking 171°): the mouth is some 12 m west, at the right edge; the warp put it
//   2.6 m from the point, the lane ahead. 4.5 m west along 大营弄.
// - 廖家巷 where the lane west (无名巷's way through) leaves it (2017-05 廖家巷 #1 looking 251°): the two-storey white
//   house at the corner fills the view, the lane opening only at its left edge; the warp put the lane's mouth 7 m from
//   the point, looking down it. 3.5 m down 廖家巷 to its bend.
// - 廖家巷 at 桃花坞大街 (B3 现实表 11-07): the table has its mouth at -1159..-1163 and a two-storey row from -1163 to
//   -1180 west of it; the warp put the lane across that row's east half. 1.5 m east along 桃花坞大街.
{
  const JUNCTION_MOVES = [
    ['大营弄', [-1088, 1345], [-1120, 1338], 4.5],
    ['廖家巷', [-1155, 1245], [-1160, 1240], 3.5],
    ['桃花坞大街', [-1164, 1126], [-1130, 1131], 1.5],
  ];
  for (const [street, at, toward, dist] of JUNCTION_MOVES) {
    const [ax, ay] = warp(...at), [tx, ty] = warp(...toward);
    // The junction: the vertex of the street shared with another road, nearest the point.
    let best = null;
    for (const r of kept) {
      if (names[r.n] !== street) continue;
      for (let i = 0; i < r.p.length; i += 2) {
        const x = r.p[i], y = r.p[i + 1], d = Math.hypot(x - ax, y - ay);
        if (d > 12 || (best && d >= best.d)) continue;
        const shared = kept.some((q) => q !== r && q.p.some((_, j) => j % 2 === 0 && Math.hypot(q.p[j] - x, q.p[j + 1] - y) < 0.05));
        if (shared) best = { x, y, d, r, i };
      }
    }
    if (!best) { log(`[mini] junction move: none on ${street}`); continue; }
    // Slide along the street's segment from the junction toward `toward`.
    const { r, i } = best, cand = [];
    if (i >= 2) cand.push([r.p[i - 2], r.p[i - 1]]);
    if (i + 3 < r.p.length) cand.push([r.p[i + 2], r.p[i + 3]]);
    // (The neighbour the way of `toward`, by direction: the nearer one can lie the other way.)
    const along = ([qx, qy]) => ((qx - best.x) * (tx - best.x) + (qy - best.y) * (ty - best.y)) / (Math.hypot(qx - best.x, qy - best.y) || 1);
    const [nx, ny] = cand.reduce((a, b) => (along(b) > along(a) ? b : a));
    const L = Math.hypot(nx - best.x, ny - best.y), k = Math.min(dist, L - 0.6) / L;
    const to = [Math.round((best.x + (nx - best.x) * k) * 10) / 10, Math.round((best.y + (ny - best.y) * k) * 10) / 10];
    let moved = 0;
    for (const q of kept) for (let j = 0; j < q.p.length; j += 2) if (Math.hypot(q.p[j] - best.x, q.p[j + 1] - best.y) < 0.05) { q.p[j] = to[0]; q.p[j + 1] = to[1]; moved++; }
    log(`[mini] junction move: ${street} (${best.x.toFixed(1)},${best.y.toFixed(1)}) -> (${to.join(',')}), ${moved} vertices`);
  }
}
// Divided roads whose two carriageways overlap (人民路 by 北寺塔, 竹辉路, 新市路...) are pushed apart.
// (齐门路 up to 北园路 is laid out as it should be already, its bend past 苏州博物馆 and all: R42.)
const qmLaid = (r) => (names[r.n] === '齐门路' && r.p.every((v, i) => i % 2 === 0 || v <= qmLaidBelow));
log(`[mini] carriageways separated ${JSON.stringify(separateCarriageways(kept, { keep: qmLaid }))}`);
// (The profiles' marker for pairs drawn together has done its work.)
for (const r of kept) delete r.jn;

lap('乐桥');
// ---------- 乐桥: 干将路's carriageways dive under 人民路 ----------
// In the data 人民路 crosses 干将路 and its canal on bridge ways, with slip
// roads at the corners for turning traffic; the through carriageways pass
// underneath in a cutting (see Terrain.buildCuts).
const segsCross = (p, q) => {
  for (let i = 0; i + 3 < p.length; i += 2)
    for (let j = 0; j + 3 < q.length; j += 2) {
      const [ax, ay, bx, by] = p.slice(i, i + 4), [cx, cy, dx, dy] = q.slice(j, j + 4);
      const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
      if (Math.abs(d) < 1e-9) continue;
      const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
      if (t > 0 && t < 1 && u > 0 && u < 1) return true;
    }
  return false;
};
const renminBridges = kept.filter((r) => r.b && nameOf(r.n) === '人民路');
let sunk = 0;
for (const r of kept) {
  if (r.k > 1 || r.b || !nameOf(r.n).startsWith('干将')) continue;
  if (renminBridges.some((b) => segsCross(r.p, b.p))) { r.u = LEQIAO_DEPTH; sunk++; }
}
log(`[mini] 乐桥: ${sunk} 干将路 carriageway ways sunk under 人民路`);

lap('人民桥');
// ---------- 人民桥: a slab bridge with covered walkways (廊桥) ----------
// Where 人民路 crosses the moat at 南门 it is a modern flat bridge, not a stone
// hump, and along each side, past the non-motor lane, runs a covered walkway:
// red pillars under a grey-tiled roof, with pavilions along it (see
// src/world/corridors.ts). Each walkway is a footway on its own slab beside
// the carriageway's (fb: flat bridge, cv: covered). 平门桥 and 阊门's bridge
// have them too (see the moat bridges below).
const CORRIDOR = 4.2, CORRIDOR_GAP = 0.45, CORRIDOR_EXTEND = 7;
/**
 * Walkways along carriageway r over the water (`wetAt`), to the right of travel, and to the left
 * as well when `both` (a lone carriageway). Named n; returns how many were added.
 */
function addWalkways(r, n, wetAt, both = false) {
  const pts = unflat(r.p);
  if (r.o < 0) pts.reverse();
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = cum[cum.length - 1];
  const at = (t) => {
    let i = 0;
    while (i < pts.length - 2 && cum[i + 1] < t) i++;
    const f = Math.min(1, Math.max(0, (t - cum[i]) / (cum[i + 1] - cum[i] || 1)));
    return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
  };
  let s0 = Infinity, s1 = -Infinity;
  for (let t = 0; t <= total; t += 1) if (wetAt(...at(t))) { s0 = Math.min(s0, t); s1 = Math.max(s1, t); }
  if (s1 - s0 < 10) return 0;
  const from = Math.max(0, s0 - CORRIDOR_EXTEND), to = Math.min(total, s1 + CORRIDOR_EXTEND);
  let added = 0;
  for (const side of both ? [1, -1] : [1]) {
    // The walkway's line: the crossing and a little more, off to the side (the outside).
    const off = (r.w / 2 + CORRIDOR_GAP + CORRIDOR / 2) * side;
    const line = [];
    for (let t = from; t <= to + 0.01; t += Math.min(6, to - from)) {
      const [x0, y0] = at(t - 0.5), [x1, y1] = at(t + 0.5), [x, y] = at(t);
      const l = Math.hypot(x1 - x0, y1 - y0) || 1;
      line.push(r1(x + ((y1 - y0) / l) * off), r1(y - ((x1 - x0) / l) * off));
    }
    kept.push({ k: 4, w: CORRIDOR, p: line, n, b: 1, cv: 1 });
    added++;
  }
  return added;
}
{
  const near = waterPolys.filter((w) => w.p.some((v, i) => i % 2 === 1 && v < -1100)).map((w) => ({ p: unflat(w.p), hl: (w.hl ?? []).map(unflat) }));
  const southWet = (x, y) => near.some((w) => pointInRing([x, y], w.p) && !w.hl.some((h) => pointInRing([x, y], h)));
  // Each carriageway's crossing of the moat, and where along it the water is.
  const crossings = [];
  for (const r of kept) {
    if (!r.b || !r.o || nameOf(r.n) !== '人民路') continue;
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 1; i < r.p.length; i += 2) if (southWet(r.p[i - 1], r.p[i])) { y0 = Math.min(y0, r.p[i]); y1 = Math.max(y1, r.p[i]); }
    let wetLen = 0;
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
      for (let t = 0.5; t < L; t += 1) if (southWet(ax + ((bx - ax) * t) / L, ay + ((by - ay) * t) / L)) wetLen++;
    }
    if (wetLen >= 30) crossings.push({ r, y: r.p.filter((_, i) => i % 2 === 1).reduce((a, b) => a + b, 0) / (r.p.length / 2) });
  }
  // The southern moat: the crossing furthest south, both carriageways.
  const south = Math.min(...crossings.map((c) => c.y));
  let n = names.indexOf('人民桥');
  if (n < 0) { n = names.length; names.push('人民桥'); }
  let walkways = 0;
  for (const c of crossings) {
    if (c.y > south + 30) continue;
    c.r.fb = 1;
    walkways += addWalkways(c.r, n, southWet);
  }
  log(`[mini] 人民桥: ${walkways} covered walkways beside ${crossings.filter((c) => c.r.fb).length} carriageway slabs`);
}
// 干将路 has no pavement on the river side, only the green belt down to the
// water; that width goes to one more motor lane each way. The river's
// position is real and close by, so the carriageways widen outward, toward
// the houses (g: no pavement left of travel). Junction vertices other roads
// share move with them; where the two carriageways meet, their pushes cancel.
// Down in the 乐桥 cutting there are only two lanes (the third stays up as the
// slip road beside it), so the sunk ways keep their width; their inner edge
// lines up with the widened ways' either way.
const EXTRA_LANE = 3.3;
{
  const pushes = new Map();
  let widened = 0, verges = 0;
  for (const r of kept) {
    if (!GANJIANG.has(nameOf(r.n)) || r.k !== 0 || !r.o || r.w >= 12) continue;
    const n = r.p.length / 2;
    for (let i = 0; i < n && !r.u; i++) {
      // Right of travel at the vertex: the average of its segments' right normals.
      let rx = 0, ry = 0;
      for (const [a, b] of [[i - 1, i], [i, i + 1]]) {
        if (a < 0 || b >= n) continue;
        const dx = r.p[b * 2] - r.p[a * 2], dy = r.p[b * 2 + 1] - r.p[a * 2 + 1], L = Math.hypot(dx, dy) || 1;
        rx += (dy / L) * r.o;
        ry += (-dx / L) * r.o;
      }
      const rl = Math.hypot(rx, ry) || 1;
      const k = `${r.p[i * 2]},${r.p[i * 2 + 1]}`;
      const q = pushes.get(k) ?? { x: 0, y: 0, n: 0 };
      q.x += (rx / rl) * EXTRA_LANE / 2;
      q.y += (ry / rl) * EXTRA_LANE / 2;
      q.n++;
      pushes.set(k, q);
    }
    // Only where the river runs along the left (the median side) does the pavement give way to lawn.
    let samples = 0, river = 0;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const [ax, ay, bx, by] = r.p.slice(i, i + 4);
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 1) continue;
      const lx = (-(by - ay) / L) * r.o, ly = ((bx - ax) / L) * r.o;
      for (let t = 2; t < L; t += 6) {
        samples++;
        for (let d = r.w / 2 + 0.5; d < r.w / 2 + 25; d += 1) {
          if (wet.get(ax + ((bx - ax) * t) / L + lx * d, ay + ((by - ay) * t) / L + ly * d)) { river++; break; }
        }
      }
    }
    if (samples && river >= samples * 0.5) { r.g = 1; verges++; }
    if (r.u) continue;
    r.w = r1(r.w + EXTRA_LANE);
    widened++;
  }
  for (const r of kept) {
    for (let i = 0; i < r.p.length; i += 2) {
      const q = pushes.get(`${r.p[i]},${r.p[i + 1]}`);
      if (!q) continue;
      r.p[i] = r1(r.p[i] + q.x / q.n);
      r.p[i + 1] = r1(r.p[i + 1] + q.y / q.n);
    }
  }
  log(`[mini] 干将路: ${widened} carriageway ways widened by a lane, ${verges} with lawn instead of pavement on the river side`);
}

// 乐桥: where a slip road forks off a sunk carriageway's end (or joins it), the two leave one point
// at a narrow angle, and a cutting that dropped from that point would stand its wall and flower
// boxes across the slip road's first twenty metres. On the street the carriageway stays up beside
// the slip road until they are far enough apart, as 干将东路 does at the south-east corner, where
// the cutting comes up short of 锦帆路 and the slip road runs on beside it (ISSUES R45). Its first
// stretch becomes an ordinary carriageway; the cutting begins where the slip road clears the
// cutting's wall at once and, a few metres on where it is deep enough for them, the flower boxes.
/**
 * Those first stretches (`lu`, dropped before the data is written), still the cutting's as far as the
 * slip roads beside it go; the slip roads lay the frontage there (streetProfiles.mjs).
 */
const liftedWays = [];
{
  /** CUT_WALL (terrain.ts), the flower boxes along the top (PLANTER.to in viaducts.ts) and a kerb's room. */
  const WALL = 0.35, BOXES = 2.1, ROOM = 0.3;
  /** How far down the ramp the balustrade and boxes start (where it is 0.35 m deep, viaducts.ts `railed`). */
  const RAILED = 3.5;
  /** A junction vertex this little further on takes the cutting's start instead: no stub of a ramp between. */
  const SNAP = 15;
  const uses = new Map();
  for (const r of kept) for (let i = 0; i < r.p.length; i += 2) {
    const k = `${r.p[i]},${r.p[i + 1]}`;
    if (!uses.has(k)) uses.set(k, new Set());
    uses.get(k).add(r);
  }
  let lifted = 0;
  for (const r of [...kept]) {
    if (!r.u) continue;
    for (const atStart of [true, false]) {
      const pts = unflat(r.p);
      if (!atStart) pts.reverse();
      const [nx, ny] = pts[0];
      const slip = [...uses.get(`${nx},${ny}`)].find((o) => o !== r && !o.u && !o.b && o.o && !nameOf(o.n) && o.k <= 1 && o.p.length >= 4
        && ((o.p[0] === nx && o.p[1] === ny) || (o.p[o.p.length - 2] === nx && o.p[o.p.length - 1] === ny)));
      if (!slip) continue;
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const L = cum[cum.length - 1];
      const at = (s) => {
        let i = 0;
        while (i + 2 < pts.length && cum[i + 1] < s) i++;
        const f = Math.min(1, Math.max(0, (s - cum[i]) / (cum[i + 1] - cum[i] || 1)));
        return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
      };
      const apart = (s) => {
        const [x, y] = at(s);
        let d = Infinity;
        for (let j = 0; j + 3 < slip.p.length; j += 2) d = Math.min(d, closestOnSegment(x, y, slip.p[j], slip.p[j + 1], slip.p[j + 2], slip.p[j + 3])[2]);
        return d;
      };
      const wall = r.w / 2 + WALL + slip.w / 2 + ROOM, boxes = wall + BOXES;
      let s = 0;
      while (s < Math.min(L - 20, 60) && !(apart(s) >= wall && apart(s + RAILED) >= boxes)) s += 0.5;
      if (s < 1 || s >= Math.min(L - 20, 60)) continue;
      // The cutting starts at the vertex there, or at a junction a little further on.
      let cut = pts.findIndex((_, i) => cum[i] >= s && cum[i] <= s + SNAP && i > 0 && i < pts.length - 1
        && [...(uses.get(`${pts[i][0]},${pts[i][1]}`) ?? [])].some((o) => o !== r && !o.u));
      const up0 = cut < 0 ? s : cum[cut];
      if (cut < 0) {
        const i = cum.findIndex((c) => c > s);
        pts.splice(i, 0, at(s).map(r1));
        cut = i;
      }
      // Up on the street a kink of the cutting's line would be an S in the lanes: the stretch runs straight
      // from junction to junction.
      const up = pts.slice(0, cut + 1).filter((q, i) => i === 0 || i === cut || [...(uses.get(`${q[0]},${q[1]}`) ?? [])].some((o) => o !== r));
      const down = pts.slice(cut);
      const street = { ...r, p: (atStart ? up : up.reverse()).flat(), lu: 1 };
      delete street.u;
      kept.push(street);
      liftedWays.push(street);
      r.p = (atStart ? down : down.reverse()).flat();
      lifted++;
      log(`[mini] 乐桥: ${nameOf(r.n)} at (${Math.round(nx)},${Math.round(ny)}) stays up for ${Math.round(up0)} m beside its slip road`);
    }
  }
  log(`[mini] 乐桥: ${lifted} cutting ends moved clear of the slip roads forking off them`);
}

// 乐桥: the cutting runs only as far as the 路面表s' 下穿 rows say (R69/R70): 干将西路 -345..-228 and 干将东路 -220..-88
// (全景 2022-09: down from 三山街's mouth, up again short of 锦帆路's). The OSM ways sunk whole had run on under both
// mouths. A sunk way keeps u between the warped ends of those rows (their spans along the street, joined across a gap
// under 15 m: under 人民路 where one table ends and the next begins); beyond, it is an ordinary carriageway on the
// ground, and the cutting ramps up from the cut (Terrain.buildCuts). The ground stretches count as the cutting's where
// the slip roads lay their frontage (lu, liftedWays), as the stretches lifted above.
{
  const ends = [];
  for (const [cell, road] of ROAD_TABLE_LIST) {
    const t = readRoadTable(`docs/sweep/${cell}-${road}-路面.tsv`), real = realStreet(core, road, { box: cellBox(cell) });
    if (t.errors.length || !real) continue;
    for (const r of t.rows) if (r.层 === '下穿') {
      const at = (x) => warp(...(t.axis === 'y' ? [real.realMid('y', x), x] : [x, real.realMid('x', x)]));
      ends.push({ road, a: at(+r.x从), b: at(+r.x到) });
    }
  }
  let trimmed = 0;
  for (const r of [...kept]) {
    if (!r.u || !ends.length) continue;
    const name = nameOf(r.n);
    const cum = [0];
    for (let i = 2; i < r.p.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(r.p[i] - r.p[i - 2], r.p[i + 1] - r.p[i - 1]));
    const L = cum[cum.length - 1];
    const sAt = ([x, y]) => {
      let best = null;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const [px, py, d] = closestOnSegment(x, y, ...r.p.slice(i, i + 4));
        if (!best || d < best.d) best = { d, s: cum[i / 2] + Math.hypot(px - r.p[i], py - r.p[i + 1]) };
      }
      return best;
    };
    // (Spans of the 下穿 rows of any table that lie alongside this way: a way of 干将西路 runs on under 人民路 into
    // 干将东路's table.)
    const spans = ends.map((e) => [sAt(e.a), sAt(e.b)]).filter(([p, q]) => p.d < 40 || q.d < 40).map(([p, q]) => [Math.min(p.s, q.s), Math.max(p.s, q.s)]).sort((p, q) => p[0] - q[0]);
    if (!spans.length) continue;
    const joined = [spans[0].slice()];
    for (const sp of spans.slice(1)) { const last = joined[joined.length - 1]; if (sp[0] - last[1] < 15) last[1] = Math.max(last[1], sp[1]); else joined.push(sp.slice()); }
    const lo = Math.min(...joined.map((j) => j[0])), hi = Math.max(...joined.map((j) => j[1]));
    const cuts = [lo >= 3 ? lo : null, L - hi >= 3 ? hi : null].filter((c) => c != null);
    if (!cuts.length) continue;
    const parts = cutWayAt(r.p, cuts, 0.5);
    let at = 0;
    const made = parts.map((p) => { const a = at; for (let j = 2; j < p.length; j += 2) at += Math.hypot(p[j] - p[j - 2], p[j + 1] - p[j - 1]); return { p, a, b: at }; });
    const inside = made.find((q) => q.a >= lo - 1 && q.b <= hi + 1);
    if (!inside) continue;
    for (const q of made) {
      if (q === inside) continue;
      const street = { ...r, p: q.p, lu: 1 };
      delete street.u;
      kept.push(street);
      liftedWays.push(street);
      trimmed++;
    }
    r.p = inside.p;
    log(`[mini] 乐桥: ${name} sunk only ${Math.round(inside.b - inside.a)} m of ${Math.round(L)} m, as the 路面表's 下穿 rows`);
  }
  log(`[mini] 乐桥: ${trimmed} stretches of the cutting's ways back up on the ground past the 下穿 rows`);
}

lap('乐桥');
// ---------- 乐桥: along the cutting ----------
// The length of the cutting is all stone: granite walls under balustrades
// lined with flower boxes, the narrow river between the two cuttings, the
// slip roads outside them. No lawns and no trees, only the lantern lamps
// (百度全景, 2022). `inLeqiao`: within reach of a sunk carriageway's edge,
// which takes in its walls, the river beside it and the slip road and
// pavement beyond.
const LEQIAO_REACH = 14;
const leqiaoSegs = new BoxGrid(30);
for (const r of kept) {
  if (!r.u) continue;
  for (let j = 0; j + 3 < r.p.length; j += 2) {
    const [ax, ay, bx, by] = r.p.slice(j, j + 4);
    leqiaoSegs.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), [ax, ay, bx, by, r.w / 2 + LEQIAO_REACH]);
  }
}
const inLeqiao = (x, y) => {
  for (const s of leqiaoSegs.near(x, y, 25)) if (closestOnSegment(x, y, s[0], s[1], s[2], s[3])[2] < s[4]) return true;
  return false;
};
// The slip roads beside the cutting have no pavement on the cutting side (the balustrade's flower
// boxes come down to their kerb) and a planter railing along the other kerb, as 干将路 has.
const leqiaoSlips = [];
{
  let slips = 0;
  for (const r of kept) {
    if (nameOf(r.n) || !r.o || r.k > 1 || r.b || r.u || r.p.length < 4) continue;
    let total = 0, hit = 0;
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
      for (let t = 0.5; t < L; t += 1) {
        total++;
        const x = ax + ((bx - ax) * t) / L, y = ay + ((by - ay) * t) / L;
        const near = (q) => closestOnSegment(x, y, q[0], q[1], q[2], q[3])[2] < 16;
        // Beside the cutting, or beside the stretch of it that stays up where they fork (liftedWays).
        if ([...leqiaoSegs.near(x, y, 20)].some(near) || liftedWays.some((o) => o.p.some((_, k) => k % 2 === 0 && k + 3 < o.p.length && near(o.p.slice(k, k + 4))))) hit++;
      }
    }
    if (total < 20 || hit < total * 0.55) continue;
    r.g = 1;
    r.kp = 1;
    // (The street it serves, gn: the nearest of the cutting's ways at its middle. The 路面表 writes its 地面 rows of these
    // service roads, which roadCheck finds by it; the way keeps no name of its own, for the shops and signs, R70.)
    {
      const mid = Math.floor(r.p.length / 4) * 2, mx = r.p[mid], my = r.p[mid + 1];
      let best = null;
      for (const o of [...kept.filter((q) => q.u), ...liftedWays]) for (let j = 0; j + 3 < o.p.length; j += 2) { const d = closestOnSegment(mx, my, ...o.p.slice(j, j + 4))[2]; if (!best || d < best.d) best = { d, n: o.n }; }
      if (best && best.n >= 0) r.gn = best.n;
    }
    leqiaoSlips.push(r);
    slips++;
  }
  log(`[mini] 乐桥: ${slips} slip roads beside the cutting`);
}

const boundary = warpFlat(moatRing.flat(), true, 5, 0.5);
const boundaryRing = unflat(boundary);
const inTownNew = (x, y) => pointInRing([x, y], boundaryRing);

/** Whether a compact-map x on 干将路 lies within grid cell E6 (real x 0..500), the stretch swept on 11-04 (B115). */
// (B116: from 乐桥 east too, D6 全景 2022-09 #5 shows the crape myrtles in flower there.)
const inE6Ganjiang = (x) => x > warp(-70, -270)[0] && x < warp(500, -175)[0];
/** Grid cell F6 on 干将东路 (real x 500..1000), swept on 11-04 (B120): whitewashed camphors, poster light boxes. */
const inF6Ganjiang = (x) => x >= warp(500, -175)[0] && x < warp(1000, -50)[0];
/** Where F6's river belt still has its weeping willows (real x 690..860, 全景 2022-09/11 #11–13, #19–21); either side of
 * it crape myrtles, cloud-pruned pines and young trees on stakes, as in E6 (#1, #4, #8, #22). */
const willowsF6 = (x) => x > warp(690, -135)[0] && x < warp(860, -105)[0];
/** Whether a compact-map x on 干将西路 lies in grid cell C6 (real x -1000..-400), swept on 11-04 (B117): no willows by the
 * water (全景 2022-09: camphors, cherries, a cloud-pruned pine over a red-flowering hedge west of 养育巷; 2021-04 east of
 * it the belt dug over and replanted with young trees on stakes). */
const inC6Ganjiang = (x) => x > warp(-1000, -470)[0] && x < warp(-400, -370)[0];
/** East of 养育巷 to just short of 乐桥 (real x -770..-400) 干将西路's kerbs had plain grey railings (全景 2021-04, the
 * newest there), not the flower-box ones of 2022 either side (B117). */
const greyRailGanjiangW = (x) => x > warp(-770, -440)[0] && x < warp(-400, -370)[0];
// 干将路 has no railed-off non-motor lane: its three lanes run to the kerb, and along the kerb
// stands a railing: west of 乐桥 a black steel one with flower boxes (花箱护栏) between its panels,
// east of it a plain grey steel one (百度全景 2019-22, ISSUES B58). Big camphors in the pavements.
// (Inside the moat: beyond it the road is another.)
{
  let planterRails = 0;
  for (const r of kept) {
    if (!GANJIANG.has(nameOf(r.n)) || !r.o || r.b || r.u || r.k > 0) continue;
    const mid = Math.floor(r.p.length / 4) * 2;
    if (!inTownNew(r.p[mid], r.p[mid + 1])) continue;
    r.kp = nameOf(r.n) === '干将东路' || greyRailGanjiangW(r.p[mid]) ? 2 : 1;
    // (Whitewashed in E6, 宫巷口 to 公园路, 全景 2021-22; the grid sweep, B115. And in F6 to 官太尉桥, 2021-22, B120.)
    r.pt = inE6Ganjiang(r.p[mid]) || inF6Ganjiang(r.p[mid]) ? TREE.CAMPHOR_STREET : TREE.CAMPHOR;
    planterRails++;
  }
  log(`[mini] 干将路: railings along the kerb of ${planterRails} carriageway ways`);
}

/** The lane cars drive down a paved street that takes them one way (宫巷 south of 碧凤坊; m, R43). */
const PAVED_CAR_LANE = 6;

// The trees in the pavements of the streets (小马路) inside the moat, as the 百度全景 shows them (2019-22, ISSUES G8),
// where the kind the streetscape picks from the name is wrong; NO_TREES where the pavements have none (compound walls,
// shops to the kerb, poles and stone balls). Streets laid out in streetProfiles.mjs keep their `walkTree`.
{
  const NO_TREES = -1;
  const STREET_TREES = {
    十梓街: TREE.PLANE, 平齐路: TREE.PLANE, 白塔东路: TREE.PLANE, 西北街: TREE.PLANE, 北仓街: TREE.PLANE, 民治路: TREE.PLANE,
    // (B116, the first ten cells again: whitewashed planes, 全景 2019-04.)
    皮市街: TREE.PLANE_STREET, 旧学前: TREE.PLANE_STREET, 因果巷: TREE.PLANE_STREET, 大新巷: TREE.PLANE_STREET,
    // (E6 sweep, B115: their planes whitewashed round the foot, 全景 2019-04, 2022-11.)
    公园路: TREE.PLANE_STREET, 五卅路: TREE.PLANE_STREET, 环体路: TREE.PLANE_STREET,
    学士街: TREE.CAMPHOR, 吉庆街: TREE.CAMPHOR, 平桥直街: TREE.CAMPHOR,
    东中市: TREE.GINKGO,
    北园路: NO_TREES, 西中市: NO_TREES, 廖家巷: NO_TREES, 南新路: NO_TREES, 星桥巷: NO_TREES, 东二路: NO_TREES, 东一路: NO_TREES,
    庭园路: NO_TREES, 校场桥路: NO_TREES, 庆元坊: NO_TREES, 丁家巷: NO_TREES, 三山街: NO_TREES,
    // (D6 sweep, B113: 锦帆路, 富仁坊巷 and 嘉馀坊 have poles and parked cars and motorbikes along their kerbs, no trees,
    // 全景 2019-04, 2020-03; made 小马路 they would take the street trees.)
    锦帆路: NO_TREES, 富仁坊巷: NO_TREES, 嘉馀坊: NO_TREES, 普福寺路: NO_TREES,
    // (ISSUES G10) 宫巷 a pedestrian street under big whitewashed camphors; 桃花坞大街's and 建新巷's street stretches have none.
    宫巷: TREE.CAMPHOR_STREET, 桃花坞大街: NO_TREES, 建新巷: NO_TREES,
  };
  let set = 0;
  for (const r of kept) {
    const kind = STREET_TREES[nameOf(r.n)];
    if (kind === undefined || r.pt != null || r.b || r.u) continue;
    const mid = Math.floor(r.p.length / 4) * 2;
    if (!inTownNew(r.p[mid], r.p[mid + 1])) continue;
    r.pt = kind;
    set++;
  }
  log(`[mini] street trees as in the panoramas: ${set} ways`);
}
// Plain grey steel railings along both kerbs (ISSUES B77, G8): 东中市 (全景 2022-01) and 三山街 (2020-03).
{
  let n = 0;
  for (const r of kept) {
    if (!['东中市', '三山街'].includes(nameOf(r.n)) || r.b || r.u || r.k > 1) continue;
    const mid = Math.floor(r.p.length / 4) * 2;
    if (!inTownNew(r.p[mid], r.p[mid + 1])) continue;
    r.kp = 2;
    n++;
  }
  log(`[mini] kerb railings on 东中市, 三山街: ${n} ways`);
}


// Streets that really end at another but run on across it in OSM (ISSUES R40): 南新路 comes down the moat's
// east bank to 景德路 by 景德桥 and stops (百度全景 景德桥 2022, 卫星图: the moat belt south of it); OSM carries
// it on across both carriageways into the bank. Cut where it first meets the street (a point they share, or
// else where it crosses, which goes into the street too), keeping the longer side: a T junction, which the
// next step links across the median.
{
  const ENDS = [['南新路', '景德路']];
  const lengthOf = (p) => { let s = 0; for (let k = 0; k + 3 < p.length; k += 2) s += Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]); return s; };
  for (const [aName, bName] of ENDS) {
    const bs = kept.filter((r) => nameOf(r.n) === bName);
    const shared = new Set(bs.flatMap((b) => b.p.flatMap((v, k) => (k % 2 ? [] : [vkey(v, b.p[k + 1])]))));
    for (const a of kept.filter((r) => nameOf(r.n) === aName)) {
      let at = -1;
      for (let i = 2; i + 2 < a.p.length && at < 0; i += 2) if (shared.has(vkey(a.p[i], a.p[i + 1]))) at = i;
      if (at < 0) {
        for (let i = 0; i + 3 < a.p.length && at < 0; i += 2) {
          let best = null;
          for (const b of bs) for (let j = 0; j + 3 < b.p.length; j += 2) {
            const [ax, ay, bx, by] = a.p.slice(i, i + 4), [cx, cy, dx, dy] = b.p.slice(j, j + 4);
            const den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
            if (!den) continue;
            const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den;
            if (t <= 0 || t >= 1 || u <= 0 || u >= 1) continue;
            if (!best || t < best.t) best = { t, b, j, x: r1(ax + (bx - ax) * t), y: r1(ay + (by - ay) * t) };
          }
          if (!best) continue;
          a.p.splice(i + 2, 0, best.x, best.y);
          best.b.p.splice(best.j + 2, 0, best.x, best.y);
          at = i + 2;
        }
      }
      if (at < 0) continue;
      const before = a.p.slice(0, at + 2), after = a.p.slice(at);
      a.p = lengthOf(before) >= lengthOf(after) ? before : after;
      log(`[mini] ${aName} ends at ${bName} (${a.p[at] ?? a.p[0]}, ${a.p[at + 1] ?? a.p[1]})`);
    }
  }
}
lap('junctions');
// ---------- junctions: every turn possible ----------
// Divided roads in the data often lack the short links across the median: a
// side street meets only the near carriageway, or the link across is one-way,
// so traffic on the far carriageway can't turn into it (人民路 at 景德路,
// 凤凰街 between 滚绣坊 and 带城桥下塘). Such links are opened both ways, or
// added. At 乐桥 this joins the slip roads to both carriageways of 人民路,
// giving the left turns the real at-grade auxiliary roads (辅道) have.
// Car-road stubs reached only by footpaths are dropped.
{
  const drivable = (r) => r.k <= 2 && r.w >= 4.5 && !r.u;
  const lengthOf = (p) => { let s = 0; for (let j = 0; j + 3 < p.length; j += 2) s += Math.hypot(p[j + 2] - p[j], p[j + 3] - p[j + 1]); return s; };
  // Slip roads mapped narrower than a car lane (乐桥's are 4.2 m) get one full lane; so do one-way
  // lanes, which are one-way for the cars that use them (石匠弄, 大石头巷, 望星桥北堍: R27).
  let slips = 0;
  for (const r of kept) if (r.o && r.k <= 2 && r.w < 4.5) { r.w = 4.5; slips++; }
  // A short narrow stretch between two car-wide stretches of the same lane is a little bridge or a
  // pinch the cars squeeze through (百步街's bridge by 十全街: 3.3 m, the 2019 survey car drove over it): one lane.
  let pinches = 0;
  {
    const ends = new Map();
    for (const r of kept) for (const j of [0, r.p.length - 2]) { const k = vkey(r.p[j], r.p[j + 1]); if (!ends.has(k)) ends.set(k, []); ends.get(k).push(r); }
    for (const r of kept) {
      if (r.k !== 2 || r.w >= 4.5 || r.n == null || r.n < 0 || lengthOf(r.p) > 20) continue;
      const n = r.p.length;
      const wide = (k) => (ends.get(k) ?? []).some((o) => o !== r && o.n === r.n && o.k <= 2 && o.w >= 4.5);
      if (wide(vkey(r.p[0], r.p[1])) && wide(vkey(r.p[n - 2], r.p[n - 1]))) { r.w = 4.5; pinches++; }
    }
  }
  // Stubs: car roads whose ends meet nothing but footpaths, and short dead ends going nowhere
  // (a patch of asphalt off 东北街 by 忠王府, left over from a bridge the squeeze dropped).
  const carUses = new Map(), allUses = new Map();
  for (const r of kept) for (let j = 0; j < r.p.length; j += 2) {
    const k = vkey(r.p[j], r.p[j + 1]);
    allUses.set(k, (allUses.get(k) ?? 0) + 1);
    if (r.k <= 3) carUses.set(k, (carUses.get(k) ?? 0) + 1);
  }
  let stubs = 0;
  for (let i = kept.length - 1; i >= 0; i--) {
    const r = kept[i], n = r.p.length, len = lengthOf(r.p);
    if (r.k !== 2 || len >= 40 || r.sk) continue;
    const a = vkey(r.p[0], r.p[1]), b = vkey(r.p[n - 2], r.p[n - 1]);
    const isolated = !(carUses.get(a) > 1) && !(carUses.get(b) > 1);
    const deadEnd = len < 15 && (allUses.get(a) === 1 || allUses.get(b) === 1);
    if (!isolated && !deadEnd) continue;
    kept.splice(i, 1);
    stubs++;
  }

  // Carriageways of divided roads: one-way main roads with a same-named way running the other way alongside.
  const oneways = kept.filter((r) => r.o && r.k <= 1 && r.n != null && r.n >= 0 && r.p.length >= 4);
  // Segments by index into their way: indexed again whenever a link adds a vertex to a carriageway.
  let segs;
  const indexSegs = () => {
    segs = new BoxGrid(30);
    for (const r of oneways) for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4);
      segs.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), { r, j });
    }
  };
  indexSegs();
  const travel = (r, j) => { const dx = r.p[j + 2] - r.p[j], dy = r.p[j + 3] - r.p[j + 1], L = Math.hypot(dx, dy) || 1; return [(dx / L) * r.o, (dy / L) * r.o]; };
  /** Closest point on a carriageway running against `r` (same name) within `reach` of (x, y): {r, j, x, y, d}. */
  const across = (r, x, y, reach) => {
    let best = null;
    for (const { r: o, j } of segs.near(x, y, reach)) {
      if (o === r || o.n !== r.n) continue;
      const [cx, cy, d] = closestOnSegment(x, y, o.p[j], o.p[j + 1], o.p[j + 2], o.p[j + 3]);
      if (d >= reach || (best && d >= best.d)) continue;
      // Against r's travel near (x, y).
      let jr = 0, bd = Infinity;
      for (let k = 0; k + 3 < r.p.length; k += 2) { const dd = closestOnSegment(x, y, r.p[k], r.p[k + 1], r.p[k + 2], r.p[k + 3])[2]; if (dd < bd) { bd = dd; jr = k; } }
      const [tx, ty] = travel(r, jr), [ox, oy] = travel(o, j);
      if (tx * ox + ty * oy > -0.7) continue;
      best = { r: o, j, x: cx, y: cy, d };
    }
    return best;
  };
  const counterparts = new Set();
  for (const r of oneways) {
    for (let j = 0; j < r.p.length; j += 2) if (across(r, r.p[j], r.p[j + 1], 60)) { counterparts.add(r); break; }
  }
  const owner = () => {
    const m = new Map();
    for (const r of kept) for (let j = 0; j < r.p.length; j += 2) { const k = vkey(r.p[j], r.p[j + 1]); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
    return m;
  };
  // Shortest drivable distance from one vertex to any of `targets` (keys), following one-way rules, up to `max` m.
  const reaches = (from, targets, max, skip = null) => {
    const adj = new Map();
    const link = (a, b, L) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push([b, L]); };
    for (const r of kept) {
      if (!drivable(r) || r === skip) continue;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const a = vkey(r.p[j], r.p[j + 1]), b = vkey(r.p[j + 2], r.p[j + 3]), L = Math.hypot(r.p[j + 2] - r.p[j], r.p[j + 3] - r.p[j + 1]);
        if (r.o !== -1) link(a, b, L);
        if (r.o !== 1) link(b, a, L);
      }
    }
    const dist = new Map([[from, 0]]), queue = [from];
    while (queue.length) {
      queue.sort((a, b) => dist.get(a) - dist.get(b));
      const k = queue.shift();
      if (targets.has(k)) return true;
      for (const [m, L] of adj.get(k) ?? []) {
        const d = dist.get(k) + L;
        if (d <= max && d < (dist.get(m) ?? Infinity)) { dist.set(m, d); queue.push(m); }
      }
    }
    return false;
  };
  const keysOf = (r) => { const s = new Set(); for (let j = 0; j < r.p.length; j += 2) s.add(vkey(r.p[j], r.p[j + 1])); return s; };

  // 1. One-way links between the two carriageways with nothing coming back the other way: open them both ways.
  let opened = 0;
  {
    const own = owner();
    const isLink = (r) => r.o && r.k <= 2 && !counterparts.has(r) && !r.u;
    const done = new Set();
    for (const r of kept) {
      if (!isLink(r) || done.has(r)) continue;
      // Grow a chain of same-named one-way links through vertices nothing else uses.
      const chain = [r];
      const ends = () => {
        const first = chain[0], last = chain[chain.length - 1];
        const s = first.o > 0 ? [first.p[0], first.p[1]] : first.p.slice(-2);
        const e = last.o > 0 ? last.p.slice(-2) : [last.p[0], last.p[1]];
        return [s, e];
      };
      for (let grow = true; grow && chain.length < 6;) {
        grow = false;
        const [s, e] = ends();
        for (const [pt, atEnd] of [[e, true], [s, false]]) {
          const users = own.get(vkey(pt[0], pt[1])) ?? [];
          if (users.length !== 2) continue;
          const next = users.find((u) => !chain.includes(u));
          if (!next || !isLink(next) || next.n !== r.n) continue;
          // It must continue the chain in the same direction of travel.
          const ns = next.o > 0 ? [next.p[0], next.p[1]] : next.p.slice(-2);
          const ne = next.o > 0 ? next.p.slice(-2) : [next.p[0], next.p[1]];
          if (atEnd && ns[0] === pt[0] && ns[1] === pt[1]) { chain.push(next); grow = true; break; }
          if (!atEnd && ne[0] === pt[0] && ne[1] === pt[1]) { chain.unshift(next); grow = true; break; }
        }
      }
      chain.forEach((c) => done.add(c));
      if (chain.reduce((s, c) => s + lengthOf(c.p), 0) > 50) continue;
      const [s, e] = ends();
      const sOn = (own.get(vkey(s[0], s[1])) ?? []).filter((u) => counterparts.has(u));
      const eOn = (own.get(vkey(e[0], e[1])) ?? []).filter((u) => counterparts.has(u));
      const pair = sOn.find((a) => eOn.some((b) => b.n === a.n && b !== a));
      if (!pair) continue;
      const far = eOn.find((b) => b.n === pair.n && b !== pair);
      // A way back from the far carriageway to the near one, close by?
      const back = new Set([vkey(s[0], s[1])]);
      for (let j = 0; j < pair.p.length; j += 2) if (Math.hypot(pair.p[j] - s[0], pair.p[j + 1] - s[1]) < 30) back.add(vkey(pair.p[j], pair.p[j + 1]));
      let found = false;
      for (let j = 0; j < far.p.length && !found; j += 2) {
        if (Math.hypot(far.p[j] - e[0], far.p[j + 1] - e[1]) > 30) continue;
        found = reaches(vkey(far.p[j], far.p[j + 1]), back, 90);
      }
      if (found) continue;
      for (const c of chain) { delete c.o; c.w = Math.max(c.w, 6); }
      opened++;
    }
  }

  // 2. Streets meeting one carriageway only: a link straight across to the other one.
  let added = 0;
  const additions = [];
  {
    const own = owner();
    const candidates = kept.filter((r) => drivable(r) && !counterparts.has(r) && lengthOf(r.p) >= 15);
    for (const x of candidates) {
      const n = x.p.length;
      if (!inTownNew(x.p[0], x.p[1]) && !inTownNew(x.p[n - 2], x.p[n - 1])) continue;
      for (const atStart of [true, false]) {
        const P = atStart ? [x.p[0], x.p[1]] : [x.p[n - 2], x.p[n - 1]];
        const pk = vkey(P[0], P[1]);
        const on = (own.get(pk) ?? []).filter((u) => counterparts.has(u) && u !== x);
        if (!on.length) continue;
        const A = on[0];
        const q = across(A, P[0], P[1], 16);
        if (!q || q.d < 3) continue;
        // Arriving direction, from about 15 m back along the street.
        let bx = P[0], by = P[1];
        { let s = 0; const idx = atStart ? [...Array(n / 2).keys()] : [...Array(n / 2).keys()].reverse();
          for (let t = 1; t < idx.length && s < 15; t++) { const i0 = idx[t - 1], i1 = idx[t]; s += Math.hypot(x.p[i1 * 2] - x.p[i0 * 2], x.p[i1 * 2 + 1] - x.p[i0 * 2 + 1]); bx = x.p[i1 * 2]; by = x.p[i1 * 2 + 1]; } }
        const dx = P[0] - bx, dy = P[1] - by, dl = Math.hypot(dx, dy) || 1;
        const ux = (q.x - P[0]) / q.d, uy = (q.y - P[1]) / q.d;
        if ((dx / dl) * ux + (dy / dl) * uy < -0.2) continue;
        let wetHit = false;
        for (let t = 0.1; t < 1; t += 0.1) if (wet.get(P[0] + (q.x - P[0]) * t, P[1] + (q.y - P[1]) * t)) wetHit = true;
        if (wetHit) continue;
        // Already linked both ways near here?
        const B = q.r;
        const near = new Set();
        for (let j = 0; j < B.p.length; j += 2) if (Math.hypot(B.p[j] - q.x, B.p[j + 1] - q.y) < 25) near.add(vkey(B.p[j], B.p[j + 1]));
        const there = reaches(pk, near, 40);
        let backHome = false;
        for (const k of near) if (!backHome) backHome = reaches(k, new Set([pk]), 40);
        if (there && backHome) continue;
        // Meet the far carriageway at a vertex: an existing one close by, or a new one.
        // (preferably a junction vertex within a few metres, else a new one).
        let Q = null, qd = Infinity;
        for (let j = 0; j < B.p.length; j += 2) {
          const d = Math.hypot(B.p[j] - q.x, B.p[j + 1] - q.y), junction = (own.get(vkey(B.p[j], B.p[j + 1])) ?? []).length > 1;
          if ((d < 1.5 || (junction && d < 4.5)) && d - (junction ? 3 : 0) < qd) { qd = d - (junction ? 3 : 0); Q = [B.p[j], B.p[j + 1]]; }
        }
        if (!Q) {
          Q = [r1(q.x), r1(q.y)];
          B.p.splice(q.j + 2, 0, Q[0], Q[1]);
          indexSegs();
        }
        const linkRoad = { n: x.n, k: x.k, w: Math.max(6, Math.min(x.w, 8)), p: [P[0], P[1], Q[0], Q[1]] };
        kept.push(linkRoad);
        own.set(pk, [...(own.get(pk) ?? []), linkRoad]);
        own.set(vkey(Q[0], Q[1]), [...(own.get(vkey(Q[0], Q[1])) ?? []), linkRoad]);
        additions.push(`${nameOf(x.n) || '(无名)'}×${nameOf(A.n)}@${Math.round(P[0])},${Math.round(P[1])}`);
        added++;
      }
    }
  }
  // Short bits of car lane in the town with no car road to reach them, only footpaths, walked lanes and
  // pedestrian streets (建新巷 at 平江路, 新马路 between its stone stretches): walked lanes like their
  // neighbours, at 4 m, so no car is made there with no way out (R27).
  const narrowed = [];
  {
    const par = new Map();
    const find = (a) => { while (par.get(a) !== a) { par.set(a, par.get(par.get(a))); a = par.get(a); } return a; };
    const join = (a, b) => { if (!par.has(a)) par.set(a, a); if (!par.has(b)) par.set(b, b); par.set(find(a), find(b)); };
    for (const r of kept) if (drivable(r)) for (let j = 0; j + 3 < r.p.length; j += 2) join(vkey(r.p[j], r.p[j + 1]), vkey(r.p[j + 2], r.p[j + 3]));
    const size = new Map();
    for (const k of par.keys()) size.set(find(k), (size.get(find(k)) ?? 0) + 1);
    let main = null;
    for (const [k, n] of size) if (!main || n > size.get(main)) main = k;
    const islands = new Map();
    for (const r of kept) {
      if (!drivable(r)) continue;
      const c = find(vkey(r.p[0], r.p[1]));
      if (c === main) continue;
      if (!islands.has(c)) islands.set(c, []);
      islands.get(c).push(r);
    }
    for (const list of islands.values()) {
      if (list.some((r) => r.k !== 2 || !inTownNew(r.p[0], r.p[1])) || list.reduce((s, r) => s + lengthOf(r.p), 0) >= 60) continue;
      for (const r of list) { r.w = 4; narrowed.push(nameOf(r.n) || '无名'); }
    }
  }
  log(`[mini] car-lane islands in the town narrowed to walked lanes: ${narrowed.join(' ')}`);
  log(`[mini] junctions: ${slips} slip roads widened to a lane, ${pinches} narrow stretches between car stretches widened, ${stubs} stubs dropped, ${opened} one-way median links opened both ways, ${added} links added across the median: ${additions.join(' ')}`);
}

lap('苏州大学');
// ---------- 苏州大学: the north gate on 干将东路 ----------
// The main campus (天赐庄) opens onto 干将东路 at no. 333, across 干将河, which
// east of 仓街 runs along the south kerb: a broad bridge (开泰桥) leads from the
// carriageway to the gate on the far bank. There a long low wall of black
// granite carries the university's name, the drive has its retractable gate
// and barrier, a gatehouse stands beside it, and beyond a forecourt rises the
// white main building with two towers either side of a gateway passage
// (百度全景, 2017-2022). In the real city the gate's two service roads leave
// the carriageway at about (1408, 54).
const SUDA = { name: '苏州大学', bridge: '开泰桥', at: [1408, 54], width: 16, drive: 9, court: 30, building: { hl: 32, hw: 8 } };
let sudaGate = null;
{
  const [gx, gy] = warp(...SUDA.at);
  // The carriageway nearby with the river along its kerb side.
  let best = null;
  for (const r of kept) {
    if (nameOf(r.n) !== '干将东路' || !r.o || r.b || r.u || r.k !== 0) continue;
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4);
      const q = closestOnSegment(gx, gy, ax, ay, bx, by);
      const L = Math.hypot(bx - ax, by - ay);
      if (q[2] > 25 || L < 1) continue;
      const tx = ((bx - ax) / L) * r.o, ty = ((by - ay) / L) * r.o, nx = ty, ny = -tx;
      // Water within a few metres of the kerb, then the far bank.
      let d0 = -1, d1 = -1;
      for (let d = r.w / 2; d < r.w / 2 + 24; d += 0.25) {
        const w = wet.get(q[0] + nx * d, q[1] + ny * d);
        if (w && d0 < 0) d0 = d;
        if (!w && d0 >= 0) { d1 = d; break; }
      }
      if (d0 < 0 || d1 < 0 || d0 > r.w / 2 + 5) continue;
      if (!best || q[2] < best.d) best = { r, j, x: q[0], y: q[1], d: q[2], tx, ty, nx, ny, bank: d1 };
    }
  }
  if (best) {
    const { r, j, x, y, tx, ty, nx, ny, bank } = best;
    const F = [r1(x), r1(y)];
    r.p.splice(j + 2, 0, ...F);
    const G = [r1(x + nx * (bank + 1.5)), r1(y + ny * (bank + 1.5))];
    // The gate's two one-way service roads, their little bridges and their stretches into the
    // campus, give way to the bridge and the forecourt.
    const reach = SUDA.court + 2 * SUDA.building.hw + bank;
    let dropped = 0;
    for (let i = kept.length - 1; i >= 0; i--) {
      const o = kept[i];
      if (o.k !== 2 || nameOf(o.n)) continue;
      let inside = false;
      for (let k = 0; k < o.p.length && !inside; k += 2) {
        const du = (o.p[k] - x) * tx + (o.p[k + 1] - y) * ty, dw = (o.p[k] - x) * nx + (o.p[k + 1] - y) * ny;
        inside = Math.abs(du) < SUDA.width / 2 + 4 && dw > r.w / 2 - 1 && dw < reach;
      }
      if (inside) { kept.splice(i, 1); dropped++; }
    }
    let bn = names.indexOf(SUDA.bridge);
    if (bn < 0) { bn = names.length; names.push(SUDA.bridge); }
    kept.push({ k: 2, w: SUDA.width, n: bn, b: 1, p: [...F, ...G] });
    // The gate's frame: along the street (eastward), the street to its left, the campus to its right.
    sudaGate = { x: G[0], y: G[1], ang: Math.round(Math.atan2(ty, tx) * 1000) / 1000 };
    log(`[mini] 苏州大学 north gate at ${G.join(',')}, ${SUDA.bridge} ${(bank + 1.5).toFixed(1)} m from the carriageway's centre, ${dropped} service roads dropped`);
  } else log('[mini] 苏州大学 north gate: no carriageway with the river beside it found');
}


const pois = core.pois
  .map((p) => { const [x, y] = warp(p.x, p.y); return { ...p, x: r1(x), y: r1(y) }; })
  .filter((p) => inTownNew(p.x, p.y));

lap('road standards');
// ---------- road standards ----------
// Every street is one of five kinds, each with one look (lib/roadStandard.mjs, docs/road-standard.md).
// The kind decides how far back the buildings stand: behind the pavement, or right at the edge of a
// lane, pedestrian or stone street, whose paving runs on to the walls.
log(`[mini] road standards: ${JSON.stringify(classifyRoads(kept, nameOf))}`);
// Lanes paved in brick, as the panoramas show (lib/lanePaving.mjs, ISSUES R61): cut where the paving changes.
log(`[mini] lane paving: ${JSON.stringify(paveLanes(kept, nameOf, warp))}`);
// 路面表 by stretch (sweep-plan 第 9 步, ISSUES R65): what a way holds whole — its motor lanes each way (ln) and its surface
// (s, hb) — set from the table's rows, the way cut where they change (as the lane paving cuts; the first piece keeps the
// way's place in the list, the rest go on the end). 路面: 沥青 or 砖 on a paved street makes it a lane shut to the town's
// traffic (nt) without pavements (nw; 太监弄, 北局), 石板 a paved street, 弹石 an old lane's setts, 水泥 poured concrete
// (hb 5). A dual carriageway's half also takes its middle (m) and a railing for its non-motor lane's belt. 车道数: ln on a street, a dual carriageway's half, or a lane with a centre line (0 leaves the way's own).
log(`[mini] 路面表切路: ${JSON.stringify(cutByRoadTables(kept))}`);
lap('service roads');
// ---------- service roads (辅路) beside a two-way main road, behind a planted belt ----------
// 西北街 (全景 2019-04, two runs: one down the main road, one down the service road; S r3 西北街断面): from 人民路 east the
// street is a two-way main road some 7 m wide, one lane each way and a yellow dashed centre line, no edge lines; along its
// south kerb a belt of clipped red-leaved shrubs (红叶石楠) with whitewashed plane trees and lamps, no railing; beyond it a
// one-way service road east, 5.5–6 m, a lane and white parking bays along its south kerb; then the pavement and the shops.
// The belt runs from about x -424 to 186, open at -232..-222 (a lane's mouth) and 138..147 (a works' gate, where the
// service road's traffic rejoins the main road), the service road running into the 皮市街 / 庭园路 crossing (-150..-125)
// and on east of it; at 186 the belt ends and the service road joins the main road before 跨塘桥. The map has the street
// as one way: here it is divided (lib/carriageways.mjs divideStreet), the left of the two copies the main road, the right
// the service road with the belt along its left (RoadData.vl, greenBelts.ts), centred on the map's line. The lanes that
// ended on the street keep to their own side of the belt but at the openings and the crossing; the map's own unnamed
// service way alongside (OSM's, 6–14 m off) goes, the lanes that met it joined to the service road instead.
// [street, side ('right' of its eastward/northward run), real from, real to, main road width, belt, service road width,
//  openings (real from..to: the belt open, links across kept), crossings run through (the same), 汀步 (real t: a row of
//  stepping slabs across the hedge, RoadData.vw; 西北街 -61 just east of a pole, 09002900121904111448549515R h180 2019-04)]
const SERVICE_ROADS = [['西北街', 'right', -428, 186, 7.0, 1.5, 5.5, [[-232, -222], [138, 147]], [[-150, -125]], [-61]]];
const SERVICE_TAPER = 15;
for (const [street, , from, to, mainW, beltW, serviceW, openings, through, stones = []] of SERVICE_ROADS) {
  const real = realStreet(core, street);
  if (!real) { log(`[mini] 辅路 ${street}：现实图里没有这条路`); continue; }
  const at = (t) => warp(t, real.realMid('x', t));
  const [gx0] = at(from), [gx1] = at(to);
  const inRange = (r) => { const mx = (r.p[0] + r.p[r.p.length - 2]) / 2; return mx > Math.min(gx0, gx1) - 0.5 && mx < Math.max(gx0, gx1) + 0.5; };
  const own = kept.filter((r) => nameOf(r.n) === street && r.k <= 1 && !r.o && !r.u && !r.b && r.p.length >= 4 && inRange(r));
  if (!own.length) { log(`[mini] 辅路 ${street}：x ${from}..${to} 没有双向的路段`); continue; }
  const windows = [...openings, ...through].map(([a, b]) => [at(a)[0], at(b)[0]].sort((p, q) => p - q));
  const inWindow = (x) => windows.some(([a, b]) => x >= a - 1 && x <= b + 1);
  // The map's own service way alongside: an unnamed lane (no 无名 key) running parallel within 12 m on the service side.
  const segs = own.flatMap((r) => { const o = []; for (let j = 0; j + 3 < r.p.length; j += 2) o.push(r.p.slice(j, j + 4)); return o; });
  const sideOf = (x, y) => {
    let best = null;
    for (const s of segs) { const c = closestOnSegment(x, y, ...s); if (!best || c[2] < best.d) best = { d: c[2], s, c }; }
    const [ax, ay, bx, by] = best.s, dirX = bx - ax >= 0 ? 1 : -1;
    // (Right of the street's eastward run: south.)
    const cross = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) * dirX;
    return { d: best.d, right: cross < 0, par: Math.abs((bx - ax) / (Math.hypot(bx - ax, by - ay) || 1)) };
  };
  const oldV = new Set();
  let dropped = 0;
  for (let i = kept.length - 1; i >= 0; i--) {
    const q = kept[i];
    if (nameOf(q.n) || q.sk || q.k !== 2 || q.u || q.b || q.p.length < 4) continue;
    let on = 0, all = 0;
    for (let j = 0; j + 3 < q.p.length; j += 2) {
      const [ax, ay, bx, by] = q.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
      for (let s = 0; s < L; s += 2) {
        const x = ax + ((bx - ax) * s) / L, y = ay + ((by - ay) * s) / L, w = sideOf(x, y);
        all++;
        if (w.right && w.d > 2 && w.d < 12 && x > Math.min(gx0, gx1) && x < Math.max(gx0, gx1) && Math.abs((bx - ax) / L) > 0.8) on++;
      }
    }
    if (all < 10 || on < all * 0.5) continue;
    for (let j = 0; j < q.p.length; j += 2) oldV.add(vkey(q.p[j], q.p[j + 1]));
    kept.splice(i, 1);
    dropped++;
  }
  // Divided: the copies at [right, left] of the line; right the service road, left the main road, the cross section
  // centred on the map's line.
  const total = mainW + beltW + serviceW, dl = total / 2 - mainW / 2, dr = total / 2 - (beltW + serviceW) / 2;
  const before = new Set(kept);
  const s0 = new Map(own.map((r) => [r, r.s]));
  const stats = divideStreet(kept, names, street, [1, 0], () => [dr, dl], { only: (r) => own.includes(r), smooth: false, taper: SERVICE_TAPER });
  const pairs = kept.filter((r) => !before.has(r));
  // (divideStreet puts each way's copies [right, left] on the end, in the order of its ways.)
  const ownOrder = own.filter((r) => !kept.includes(r));
  const mainV = new Set(), serviceV = new Set(), services = [], mains = [];
  pairs.forEach((r, i) => {
    const orig = ownOrder[Math.floor(i / 2)];
    if (orig && s0.get(orig) != null) r.s = s0.get(orig);
    const service = i % 2 === 0;
    for (const k of ['f', 'v', 'vt', 'vs', 'vh', 'vb', 'fo', 'fp', 'pk', 'm', 'kp', 'g']) delete r[k];
    r.ln = 1; r.lt = 1;
    if (service) {
      r.w = r1(beltW + serviceW); r.v = beltW; r.vl = 1; r.vh = 1; r.vt = TREE.PLANE; r.vs = 0.9; r.pk = 2;
      // (Open only over the openings and crossings, cut below.)
      services.push(r);
      for (let j = 0; j < r.p.length; j += 2) serviceV.add(vkey(r.p[j], r.p[j + 1]));
    } else {
      delete r.o;
      r.w = mainW;
      // (The main road's stretches: its centre line and edges as the rows have them; nothing along its south kerb, the
      // belt's and the bays' the service road's.)
      if (r.sg) r.sg = r.sg.map((v, k) => (k % 5 === 4 && v >= 0 ? v & 16 : v));
      mains.push(r);
      for (let j = 0; j < r.p.length; j += 2) mainV.add(vkey(r.p[j], r.p[j + 1]));
    }
  });
  // The lanes that ended on the street reach across the belt only at the openings and the crossings: else each keeps to
  // the carriageway on its own side.
  let unlinked = 0;
  for (const x of kept) {
    if (pairs.includes(x) || x.p.length < 6) continue;
    for (const end of [0, x.p.length - 2]) {
      const nb = end === 0 ? 2 : end - 2, a = vkey(x.p[end], x.p[end + 1]), b = vkey(x.p[nb], x.p[nb + 1]);
      if (!((mainV.has(a) && serviceV.has(b)) || (serviceV.has(a) && mainV.has(b)))) continue;
      if (inWindow((x.p[end] + x.p[nb]) / 2)) continue;
      x.p.splice(end, 2);
      unlinked++;
      break;
    }
  }
  // The lanes that met the map's old service way: on to the service road.
  const nearestService = (x, y) => {
    let best = null;
    for (const r of services) for (let j = 0; j + 3 < r.p.length; j += 2) { const c = closestOnSegment(x, y, ...r.p.slice(j, j + 4)); if (!best || c[2] < best.d) best = { d: c[2], r, j, x: r1(c[0]), y: r1(c[1]) }; }
    return best;
  };
  let rejoined = 0;
  for (const x of kept) {
    if (pairs.includes(x)) continue;
    for (const end of [0, x.p.length - 2]) {
      if (!oldV.has(vkey(x.p[end], x.p[end + 1])) || x.p.length < 4) continue;
      const nb = end === 0 ? 2 : end - 2;
      // (Its next point already on the service road or the main road: the old end was a stub beyond it.)
      if (x.p.length >= 6 && (serviceV.has(vkey(x.p[nb], x.p[nb + 1])) || mainV.has(vkey(x.p[nb], x.p[nb + 1])))) { x.p.splice(end, 2); rejoined++; continue; }
      const best = nearestService(x.p[end], x.p[end + 1]);
      if (!best || best.d > 15) continue;
      const { r, j } = best;
      let v = [[r.p[j], r.p[j + 1]], [r.p[j + 2], r.p[j + 3]]].find(([vx, vy]) => Math.hypot(vx - best.x, vy - best.y) < 1);
      if (!v) { r.p.splice(j + 2, 0, best.x, best.y); v = [best.x, best.y]; serviceV.add(vkey(...v)); }
      if (end === 0) x.p.unshift(...v); else x.p.push(...v);
      rejoined++;
    }
  }
  // The belt open (fo) exactly over the openings and the crossings run through, and nowhere else: each window's ends cut
  // into whichever service pieces they fall in, a window spanning two pieces cutting both — not where the map's own
  // pieces happened to part (E3 138～147 drawn at 143～151, r3).
  // (Each window's ends where the street's line at them falls square onto the service road, not at the line's own x: the
  // service road runs 3.4 m off a slanting street, and the line's x put the opening's east end 0.8 m short of where the
  // road table looks, D3-西北街-路面 12, B156 r8. An opening — the lane across the belt — at least 6 m of game road: the
  // map squeezes 西北街's 10 m there into 2.8 m, too narrow to turn through.)
  const OPENING_MIN = 6;
  const cutWindows = [...openings.map((w) => [w, true]), ...through.map((w) => [w, false])].map(([[ta, tb], isOpening]) => {
    const feet = [ta, tb].map((t) => { const [x, y] = at(t), f = nearestService(x, y); return f ? f.x : x; }).sort((p, q) => p - q);
    if (isOpening && feet[1] - feet[0] < OPENING_MIN) { const c = (feet[0] + feet[1]) / 2; return [c - OPENING_MIN / 2, c + OPENING_MIN / 2]; }
    return feet;
  });
  let opened = 0;
  for (const [a, b] of cutWindows) {
    for (const r of [...services]) {
      const cum = [0];
      for (let j = 2; j < r.p.length; j += 2) cum.push(cum[cum.length - 1] + Math.hypot(r.p[j] - r.p[j - 2], r.p[j + 1] - r.p[j - 1]));
      const L = cum[cum.length - 1];
      const cutAtX = (gx) => { for (let j = 0; j + 3 < r.p.length; j += 2) { const xa = r.p[j], xb = r.p[j + 2]; if ((xa - gx) * (xb - gx) <= 0 && xa !== xb) return cum[j / 2] + ((gx - xa) / (xb - xa)) * (cum[j / 2 + 1] - cum[j / 2]); } return null; };
      const cuts = [cutAtX(a), cutAtX(b)].filter((c) => c != null && c > 0.5 && c < L - 0.5).sort((u, v) => u - v);
      const parts = cuts.length ? cutWayAt(r.p, cuts) : [r.p];
      const midX = (p) => (p[0] + p[p.length - 2]) / 2;
      if (!parts.some((p) => midX(p) > a && midX(p) < b)) continue;
      const made = parts.map((p) => ({ ...r, p, ...(midX(p) > a && midX(p) < b ? { fo: 1 } : {}) }));
      kept.splice(kept.indexOf(r), 1, ...made);
      services.splice(services.indexOf(r), 1, ...made);
      opened++;
    }
  }
  // (汀步: on the service piece the point falls square onto, for greenBelts.ts to open the hedge there.)
  for (const t of stones) { const f = nearestService(...at(t)); if (f) f.r.vw = [...(f.r.vw ?? []), f.x, f.y]; }
  // The service road's stretches: no centre line nor edge lines, bays along its kerb (right of travel).
  for (const r of services) {
    let L = 0;
    for (let j = 2; j < r.p.length; j += 2) L += Math.hypot(r.p[j] - r.p[j - 2], r.p[j + 1] - r.p[j - 1]);
    r.sg = [0, r1(L + 1), 0, 0, r.fo ? 0 : r.o > 0 ? 2 : 4];
    // (No bays in an opening, past the stretches too: the table's stretches cut later cover only part of a short piece
    // and leave the rest to the way's own pk, E3 138～147, r3.)
    if (r.fo) delete r.pk;
  }
  log(`[mini] 辅路 ${street}: ${JSON.stringify(stats)}, 主路 ${mains.length} 段, 辅路 ${services.length} 段, 隔开绿化带外的路口 ${unlinked}, 原有的辅路 ${dropped} 条去掉、接过去的巷 ${rejoined}, 开口 ${opened}`);
}
// Stubs past a 路面表's end that run on into the cross street's carriageway at the way's end, by name and where the stub
// begins (the table's end): they go with the table's last piece (cutByRoadTables). Only these: 113 such short pieces are
// in town, 4 of them a table's tail (河沿下塘, 三茅观巷, 无名31 left, 待办 ⑤), red7 批四 R86.
function cutByRoadTables(roads) {
  const STUB_JOINS = [['官太尉桥', 511.8, -108.7]];
  const stats = { ways: 0, cut: 0, ln: 0, surface: 0, cement: 0 };
  const BOND = { 人字纹: 1, 横排错缝: 2, 顺排: 3, 老砖: 4 };
  // (two: a row of one lane or more each way on a way the map has one-way, o without m, and no other way of the street
  // alongside it running the other way (a pair of one-way ways, 王天井巷's, is the street's two halves): the table says
  // the street runs both ways, as 车道数 0 is a one-way street's, B146. Only a row with a line or nothing down its middle:
  // a 绿化带 or 护栏 there is a dual carriageway's half, 干将路's, its other half across the river up to 40 m off.)
  // (lone: a one-way row on a dual carriageway's half (o and m) with no other half of its street alongside — the map
  // has the street as one way there, drawn as a half against a yellow line: 临顿路 south of 建新巷 and 凤凰街 north of
  // 鹅颈湾, one road one way all across, F5/F6. The row makes it the whole road: m goes, o by the row's direction.)
  // (bt: a 绿化带 row's 行道树 on the side a half's belt is (its right, vl its left) is the belt's trees, vt: 无 takes them
  // out and keeps the hedge, a kind of another name plants that kind — 临顿路 E5 200..410, whose east belt is 红叶石楠 only
  // and the game planted camphors in it; its 杂树 rows, and 人民路's, read camphors and planes. Read by roadCheck since
  // r11; before, the belt's right-side trees went uncounted and build-mini's 行道树 pass planted the row's kind on the
  // pavement beside them, a second row in the walkers' way, r11 diag A, ISSUES R77.)
  const BELT_KIND = { 法桐: TREE.PLANE, 香樟: TREE.CAMPHOR, 银杏: TREE.GINKGO_GOLD_STREET, 杂树: TREE.MAPLE };
  const beltName = (vt) => (vt == null ? '无' : vt === TREE.PLANE || vt === TREE.PLANE_STREET ? '法桐' : vt === TREE.CAMPHOR || vt === TREE.CAMPHOR_STREET ? '香樟' : vt === TREE.GINKGO || vt === TREE.GINKGO_GOLD || vt === TREE.GINKGO_GOLD_STREET ? '银杏' : '杂树');
  const beltTree = (way, r) => {
    if (!way.o || !way.v || r.机非分隔 !== '绿化带') return null;
    const tv = parseRowTrees(r.行道树);
    if (!tv) return null;
    if (tv.both) return tv.both;
    const n = way.p.length, j = Math.min((n >> 2) << 1, n - 4);
    const dx = (way.p[j + 2] - way.p[j]) * way.o, dy = (way.p[j + 3] - way.p[j + 1]) * way.o;
    // (The belt's side: right of travel, (dy, -dx); a service road's on its left.)
    const [bx, by] = way.vl ? [-dy, dx] : [dy, -dx];
    let side = null, best = -Infinity;
    for (const k of Object.keys(tv)) { const [cx, cy] = COMPASS[k]; if (cx * bx + cy * by > best) { best = cx * bx + cy * by; side = k; } }
    return tv[side];
  };
  const want = (r, codes, oneway, two = false, lone = false, way = null) => ({ kerb: codes?.[2] ?? -1, ln: +r.车道数 || 0, surface: r.路面, hb: r.路面 === '砖' ? BOND[r.铺法] ?? 2 : r.路面 === '水泥' ? 5 : 0, centre: r.中线, split: r.机非分隔, ...(oneway ? { oneway } : {}), ...(oneway && lone ? { lone: 1 } : {}), ...(two && +r.车道数 >= 1 && !oneway && PAINTED.has(r.中线) ? { two: 1 } : {}), ...(way && beltTree(way, r) ? { bt: beltTree(way, r) } : {}) });
  // (单行: the way's direction of travel, o 1 along its points or -1 against, by its ends against the compass; +y north.)
  const COMPASS = { 东: [1, 0], 西: [-1, 0], 南: [0, -1], 北: [0, 1] };
  const PAINTED = new Set(['单黄虚', '单黄实', '双黄实', '黄虚实', '白虚', '无']);
  /** What a row makes of a way (in place); 'cement' when it can't be drawn. */
  const apply = (r, w) => {
    if (w.surface === '沥青' || w.surface === '砖' || w.surface === '水泥') {
      if (r.s === STD.PEDESTRIAN || r.s === STD.STONE || r.s === STD.OLD_LANE) { if (r.s === STD.PEDESTRIAN) { r.nt = 1; r.nw = 1; if (r.k > 2) r.k = 2; } r.s = STD.LANE; }
      if (w.hb !== (r.hb ?? 0)) { if (w.hb) r.hb = w.hb; else delete r.hb; delete r.hs; }
    } else if (w.surface === '石板' && r.s !== STD.PEDESTRIAN && r.s !== STD.STONE) { r.s = STD.PEDESTRIAN; delete r.hb; delete r.hs; }
    else if (w.surface === '弹石' && r.s !== STD.OLD_LANE) { r.s = STD.OLD_LANE; delete r.hb; delete r.hs; }
    // (Made two-way, its non-motor lane and belt still read by the row as the one-way way had them: 西北街's 无 at
    // its junctions, D3 E3.)
    const wasOneWay = !!r.o;
    if (w.two && r.o && !r.m) delete r.o;
    const lane = r.s >= STD.LANE;
    if (w.lone && !lane && r.o && r.m) {
      const [dx, dy] = COMPASS[w.oneway], n = r.p.length;
      delete r.m;
      r.o = (r.p[n - 2] - r.p[0]) * dx + (r.p[n - 1] - r.p[1]) * dy >= 0 ? 1 : -1;
    }
    // (A lane's one-way row too, where cars drive (k ≤ 2): 花街巷 C6, 大儒巷's west mouth E5; not a street closed to
    // them, 宫巷 north of 富仁坊巷 (k 3, R37: its 8:00–23:00 no-motor sign, the one-way list marks it), one-ways r7 批三.)
    if (w.oneway && r.k <= 2 && !r.o && !r.m) {
      const [dx, dy] = COMPASS[w.oneway], n = r.p.length;
      r.o = (r.p[n - 2] - r.p[0]) * dx + (r.p[n - 1] - r.p[1]) * dy >= 0 ? 1 : -1;
      delete r.ln;
    }
    if (w.ln && !lane) { r.ln = w.ln; r.lt = 1; }
    // (A two-way lane: the table's count, 0 a lane not split by direction, 1 one each way — its centre line painted or,
    // at a junction's mouth, the approach's.)
    if (lane && (!r.o || r.m)) { if (w.ln) r.ln = w.ln; else delete r.ln; }
    // A dual carriageway's half: what is down the middle (m: 1 a railing, 2 drawn together across a painted line, 3
    // flower boxes; a belt is its own geometry and stays), and a railing in place of its non-motor lane's belt.
    if (r.o && r.m) {
      if (PAINTED.has(w.centre)) r.m = 2;
      else if (w.centre === '护栏') r.m = 1;
      else if (w.centre === '花箱护栏') r.m = 3;
    }
    if (wasOneWay && r.f && w.split === '护栏') { delete r.v; delete r.fp; }
    // (绿化带 on a bridge whose profile folded its belt into a painted non-motor lane (vb): the belt planted again out of
    // that lane, the motor lanes where they were — 乐桥's pink flower bed and 临顿路's belt over its culvert by 西北街,
    // 全景 908124704864AP, 4080928570035R; R70.)
    if (wasOneWay && r.f && w.split === '绿化带' && r.vb && !r.v && r.f - r.vb >= 1.5) { r.v = r.vb; r.f = r1(r.f - r.vb); delete r.fp; }
    // (划线: only painted off, no belt nor railing: 人民路 758..846 north of 沙皮巷, D4.)
    if (wasOneWay && r.f && w.split === '划线') { delete r.v; r.fp = 1; }
    // (无: the belt and the non-motor lane open, as at a junction or a crossing through the belt, 人民路 2022. Over a short
    // stretch (open, ≤ 30 m) they open only as drawn, fo: the lanes keep their place, as through a junction — with f and
    // v gone the motor lanes had stepped out by the belt's and the lane's width and back, an S in 人民路 at (-142,-56) and
    // bus shelter 843 left on the carriageway, R70.)
    if (wasOneWay && r.f && w.split === '无') { if (w.open) r.fo = 1; else { delete r.f; delete r.v; delete r.fp; delete r.fo; } }
    else if (w.split && w.split !== '无') delete r.fo;
    if (w.bt && r.v && w.bt !== beltName(r.vt)) {
      if (w.bt === '无') { delete r.vt; delete r.vs; } else { r.vt = BELT_KIND[w.bt]; delete r.vs; }
    }
    // (A dual carriageway's half railed along its kerb, kp, where the table has no railing: 干将路 at its junctions and
    // crossings, where the panorama's railing stops, T47; roadCheck reads kp 护栏.)
    if (r.o && r.kp && (!r.f || r.fo) && w.split === '无') delete r.kp;
    // Bays along the kerb (pk), which traffic keeps clear of (turnLanes.ts carLanes): a half's on its kerb (right of
    // travel), a two-way street's both sides or none (one side only can't be said: its own). lt holds it through laneCounts.
    if (w.kerb >= 0 && r.s <= STD.STREET) {
      const bits = w.kerb & 6;
      if (r.o) { if (bits & (r.o > 0 ? 2 : 4)) r.pk = 1; else delete r.pk; }
      else if (bits === 6) r.pk = 1;
      else if (!bits) delete r.pk;
      r.lt = 1;
    }
    return null;
  };
  // (A street's count is held through laneCounts by lt, so a row setting it on a street always counts as a change.)
  const changes = (way, w) => { const c = { ...way }; delete c.lt; apply(c, w); const held = c.lt === 1; delete c.lt; const o = { ...way }; delete o.lt; return JSON.stringify(c) !== JSON.stringify(o) || (held && way.s <= STD.STREET); };
  // Vertices ways of two streets use (or an unnamed way and another): the junctions; a street's own pieces meeting end
  // to end aren't one.
  const users = new Map();
  roads.forEach((r, i) => {
    for (let j = 0; j + 1 < r.p.length; j += 2) {
      const k = `${r.p[j]},${r.p[j + 1]}`;
      if (!users.has(k)) users.set(k, new Set());
      users.get(k).add(nameOf(r.n) || `#${i}`);
    }
  });
  const junctions = [...users].filter(([, n]) => n.size >= 2).map(([k]) => k.split(',').map(Number));
  const junctionAt = (x, y, R) => junctions.some(([jx, jy]) => Math.abs(jx - x) < R && Math.abs(jy - y) < R && Math.hypot(jx - x, jy - y) < R);
  const pointAlongWay = (p, s) => {
    let t = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const L = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
      if (t + L >= s) { const f = L ? (s - t) / L : 0; return [p[i] + (p[i + 2] - p[i]) * f, p[i + 1] + (p[i + 3] - p[i + 1]) * f]; }
      t += L;
    }
    return [p[p.length - 2], p[p.length - 1]];
  };
  // (A one-way way's other half: another way of its street within 60 m alongside it, one-way the other way — 干将路's
  // halves are up to 40 m apart either side of 干将河.)
  // (any: a half of a dual carriageway too, m set: whether its other half is there at all.)
  const pairedOneWay = (way, any = false) => {
    if (!way.o || (way.m && !any)) return false;
    const n = way.p.length, mid = (n >> 2) << 1, j = Math.min(mid, n - 4);
    const [ax, ay, bx, by] = way.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay) || 1, ux = ((bx - ax) / L) * way.o, uy = ((by - ay) / L) * way.o;
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    return roads.some((q) => {
      if (q === way || !q.o || keyOf(q) !== keyOf(way) || Math.abs(q.p[0] - mx) > 2000) return false;
      for (let i = 0; i + 3 < q.p.length; i += 2) {
        const [px, py, d] = closestOnSegment(mx, my, ...q.p.slice(i, i + 4));
        if (d > 60 || d < 0.5) continue;
        // (Abeam, for a half: not a piece of the other half ending 30 m on, past the junction where the street goes one
        // way only — 临顿路's northbound half stops at 建新巷.)
        if (any && Math.abs((px - mx) * ux + (py - my) * uy) > d * 0.5) continue;
        const ql = Math.hypot(q.p[i + 2] - q.p[i], q.p[i + 3] - q.p[i + 1]) || 1;
        if ((((q.p[i + 2] - q.p[i]) * ux + (q.p[i + 3] - q.p[i + 1]) * uy) / ql) * q.o < -0.8) return true;
      }
      return false;
    });
  };
  for (const [way, list] of roadTableStretches(roads)) {
    stats.ways++;
    // (Not a cutting's service road, gn: it runs one way beside its half, 乐桥, R70.)
    const two = !!way.o && !way.m && way.gn == null && !pairedOneWay(way), lone = !!way.o && !!way.m && !pairedOneWay(way, true);
    // Runs of rows that make the same of the way; a run that changes nothing is the way's own (null).
    const runs = [];
    for (const q of list) {
      const w = want(q.r, q.codes, q.oneway, two, lone, way), eff = changes(way, w) ? w : null, key = JSON.stringify(eff && [eff.ln, eff.surface, eff.hb, eff.centre, eff.split, eff.kerb, eff.oneway, eff.two, eff.bt]), last = runs[runs.length - 1];
      if (last && last.key === key && q.from - last.to < 3) { last.to = q.to; last.cells.add(q.cell); }
      else runs.push({ key, w: eff, from: q.from, to: q.to, cells: new Set([q.cell]) });
    }
    if (runs.every((x) => !x.w)) continue;
    let L = 0;
    for (let i = 2; i < way.p.length; i += 2) L += Math.hypot(way.p[i] - way.p[i - 2], way.p[i + 1] - way.p[i - 1]);
    // Pieces along the way: [from, what]; before the first run, between runs and after the last the way's own.
    const pieces = [];
    // (rows: a piece the table has rows for; a null piece without is beyond the table's ends or in a 无资料 stretch.)
    // (gap: where a row-less stretch at the end of a piece begins.)
    const add = (from, w, rows = false, cells = []) => {
      const last = pieces[pieces.length - 1];
      if (last && last.key === JSON.stringify(w)) { last.rows ||= rows; for (const c of cells) last.cells.add(c); if (rows) delete last.gap; else last.gap ??= from; return; }
      pieces.push({ from, w, key: JSON.stringify(w), rows, cells: new Set(cells), ...(rows ? {} : { gap: from }) });
    };
    add(0, null);
    let at = 0;
    for (const run of runs) {
      const a = Math.max(0, run.from), b = Math.min(L, run.to);
      if (a - at > 2) add(at, null);
      add(pieces.length === 1 && !pieces[0].w && a <= 2 ? 0 : a, run.w, true, run.cells);
      at = b;
    }
    if (L - at > 2) add(at, null);
    if (pieces[1] && pieces[1].from === 0) pieces.shift();
    // (No piece under 3 m: it goes with the piece before it.)
    const kept = [];
    for (const p of pieces) {
      // (A row's last metres at the way's end, after a stretch the tables leave as the way's own: 3 m of it all the
      // same, taken from that stretch, so the row reads what it says there: 颜家巷 420..437's asphalt on the last 2.4 m of
      // the brick way at 碧凤坊一弄, after 无资料 300..420, E5.)
      if (kept.length && L - p.from < 3 && p.w && !kept[kept.length - 1].w && kept[kept.length - 1].gap != null && L - kept[kept.length - 1].gap >= 6) { kept.push({ ...p, from: L - 3, gap: undefined }); continue; }
      // (The stub past a table's end to the junction at the way's end, all of it inside the cross street's carriageway, goes
      // with the table's last piece — only where listed, STUB_JOINS: 官太尉桥's -91 「到干将东路口」 fell 3.7 m short of
      // 干将东路's centre line (half 5.85 m), past the 3 m that moves a cut; the junction's cut capped at 0.45 of 3.7 m began
      // the bikes' right turn inside the carriageway, beyond their lane, and they turned back 161° (513,-106), red7 批四 R86.)
      if (kept.length && !p.w && !p.rows && kept[kept.length - 1].rows && L - p.from <= 6 && STUB_JOINS.some(([n, x, y]) => nameOf(way.n) === n && Math.hypot(pointAlongWay(way.p, p.from)[0] - x, pointAlongWay(way.p, p.from)[1] - y) < 1.5)) {
        R9.stubJoins = (R9.stubJoins ?? 0) + 1;
        log(`[mini] 路口短头并进表尾：${nameOf(way.n)} (${pointAlongWay(way.p, p.from).map(r1)}) 到路口 ${(L - p.from).toFixed(1)} m`);
        continue;
      }
      // (A piece under 3 m before this one takes this one's when this one has the table's rows: 大王家巷's first 2.8 m of
      // asphalt at a lane's mouth had swallowed the 82 m of brick after it, D3, B146. Past the table's end or in a 无资料
      // stretch the short row keeps its own: 前同仁街 -742..-734's brick.)
      if (kept.length && (p.from - kept[kept.length - 1].from < 3 || L - p.from < 3)) { if (L - p.from < 3) continue; const q = kept[kept.length - 1]; if (p.rows) q.w = p.w; else q.w = q.w ?? p.w; q.rows ||= p.rows; q.cells = new Set([...q.cells, ...p.cells]); continue; }
      kept.push({ ...p, cells: new Set(p.cells) });
    }
    kept[0].from = 0;
    // (No cut within 8 m of a junction on a street with pavements — a short piece by a junction trims its pavement's
    // corner — nor 3 m on one without: a way ending at a junction's vertex makes the junction's fill under it,
    // junctionFills.ts, reach out over what stands at the corner. Such a cut moves along to the nearest place clear of
    // it, between its neighbours and 3 m from each; with no room, it goes and the two pieces run on as the longer.)
    // (A 大马路's half of a dual carriageway changing only what is down its middle (a railing, a painted line) keeps its kerb and
    // pavement either side of the cut: 3 m, as a street without pavements. 人民路's railing by 马大篡巷 began 4 m into
    // the painted stretch south of it, and ran 14 m on past an unnamed lane's mouth north of it, D4.)
    const sameButMiddle = (a, b) => a && b && a.ln === b.ln && a.surface === b.surface && a.hb === b.hb && a.split === b.split && a.kerb === b.kerb;
    // (Nor a one-way half with a non-motor lane changing only what parts the bikes off — a belt, a painted line, none —
    // the kerb and the bays the same: 3 m. 景德路's south belt and 白塔西路's by a hospital's gate had run on as no split,
    // 8 m of an unnamed lane's mouth leaving no room, C5 19, E3 11.)
    const onlySplit = (a, b) => a && b && a.ln === b.ln && a.surface === b.surface && a.hb === b.hb && a.centre === b.centre && ((a.kerb ?? 0) & 6) === ((b.kerb ?? 0) & 6);
    for (let i = kept.length - 1; i > 0; i--) {
      const at = kept[i].from, lo = kept[i - 1].from + 3, hi = (kept[i + 1]?.from ?? L) - 3;
      const clear = walkOf(way) && !(way.o && way.m && way.s === STD.MAIN && sameButMiddle(kept[i - 1].w, kept[i].w)) && !(way.o && way.f && onlySplit(kept[i - 1].w, kept[i].w)) ? 8 : 3;
      if (!junctionAt(...pointAlongWay(way.p, at), clear)) continue;
      let moved = null;
      // (Into a stretch the tables have no rows for first — 无资料, or past the table's end — so the table's
      // row next to it keeps what it says: 颜家巷 420..437's asphalt by 碧凤坊一弄's mouth after its 无资料 stretch, E5.)
      let order = !kept[i - 1].w && !kept[i - 1].rows && kept[i].w ? [-1, 1] : [1, -1];
      // (A passed cell's piece against another cell's table: the cut moves into the other's only, and with no room
      // the two run on as the passed one. D4's new 人民路 table had moved D5's cut by 马大篡巷 into D5's last rows, T45.)
      const passed = (q) => [...q.cells].some((c) => PASSED_CELLS.has(c));
      const pinPrev = passed(kept[i - 1]) && kept[i].rows && !passed(kept[i]), pinNext = passed(kept[i]) && kept[i - 1].rows && !passed(kept[i - 1]);
      if (pinPrev) order = [1];
      else if (pinNext) order = [-1];
      for (let d = 1; d <= 15 && moved == null; d++) for (const c of order.map((sg) => at + sg * d)) if (c > lo && c < hi && !junctionAt(...pointAlongWay(way.p, c), clear)) { moved = c; break; }
      // (Else at the junction's own vertex, where the way already meets the cross street: the change of stretch at a
      // lane's mouth, 人民路 at 九胜巷 R65.)
      if (moved == null) {
        let t = 0, best = null;
        for (let j = 2; j < way.p.length - 2; j += 2) {
          t += Math.hypot(way.p[j] - way.p[j - 2], way.p[j + 1] - way.p[j - 1]);
          if (t > lo && t < hi && Math.abs(t - at) <= 15 && !(pinPrev && t < at) && !(pinNext && t > at) && junctionAt(way.p[j], way.p[j + 1], 0.01) && (best == null || Math.abs(t - at) < Math.abs(best - at))) best = t;
        }
        moved = best;
        if (best != null) stats.atJunction = (stats.atJunction ?? 0) + 1;
      }
      // (Moved into a row of the table's while the stretch on the other side is the way's own and short — the stub
      // between the table's end and the junction — the row's piece takes the stub instead: 邵磨针巷 166..141's slabs up to
      // 观前街, D5.)
      const nullBefore = !kept[i - 1].w && !kept[i - 1].rows && kept[i].w, nullAfter = kept[i - 1].w && !kept[i].w && !kept[i].rows;
      const stub = nullBefore ? at - kept[i - 1].from : nullAfter ? (kept[i + 1]?.from ?? L) - at : Infinity;
      const mergeCells = () => { for (const c of kept[i].cells) kept[i - 1].cells.add(c); };
      if (moved != null && stub <= 15 && ((nullBefore && moved > at) || (nullAfter && moved < at))) {
        if (nullBefore) kept[i - 1].w = kept[i].w;
        mergeCells();
        kept.splice(i, 1);
        stats.stubs = (stats.stubs ?? 0) + 1;
      } else if (moved != null) kept[i].from = moved;
      else {
        // (The two pieces run together as the longer of them; a passed cell's against a neighbour's, as the passed one.)
        if (pinNext || (!pinPrev && (kept[i + 1]?.from ?? L) - at > at - kept[i - 1].from)) kept[i - 1].w = kept[i].w;
        if (pinPrev || pinNext) stats.pinned = (stats.pinned ?? 0) + 1;
        mergeCells();
        kept.splice(i, 1);
      }
    }
    // (A short stretch (≤ 30 m) the tables have no rows for — a junction's mouth, the stub to the way's end — beside a
    // piece of rows runs on with that piece's lane count, and two-way if it is made two-way: else the lanes jumped at the
    // cut, cars cut across the belt (养育巷 at 干将西路), and 王天井巷's two-way stretch ran into 5 m of one-way between
    // 景德路's halves, its northbound lane cut off (R70).)
    for (let i = 0; i < kept.length; i++) {
      const p = kept[i];
      if (p.w || p.rows || (kept[i + 1]?.from ?? L) - p.from > 30) continue;
      const n = [kept[i - 1], kept[i + 1]].find((q) => q?.w && q.rows && (q.w.ln || q.w.two));
      if (!n) continue;
      const w = { kerb: -1, ln: n.w.ln, ...(n.w.two ? { two: 1 } : {}) };
      if (changes(way, w)) { p.w = w; stats.inherited = (stats.inherited ?? 0) + 1; }
    }
    if (process.env.CUT_DEBUG && process.env.CUT_DEBUG.split(',').includes(nameOf(way.n))) log(`[mini] 切路 ${nameOf(way.n)} ${JSON.stringify(way.p.slice(0, 4))} L ${L.toFixed(1)} runs ${JSON.stringify(runs.map((x) => [+x.from.toFixed(1), +x.to.toFixed(1), x.w?.ln, x.w?.centre, x.w?.split, x.w?.kerb]))} pieces ${JSON.stringify(pieces.map((x) => [x.from, x.w?.surface]))} kept ${JSON.stringify(kept.map((x) => [+x.from.toFixed(1), x.w?.surface, x.w?.ln, x.w?.centre, x.w?.split, x.w?.kerb]))} o ${way.o} m ${way.m}`);
    // (Snapped to a vertex within CUT_SNAP: no stub of a few centimetres at a cut, whose rounded end turns the lane
    // a few degrees and back, an S-bend: 0.5 m left 乐桥's slip road a 0.54 m stub at (-116,-258), R70.)
    const parts = kept.length > 1 ? cutWayAt(way.p, kept.slice(1).map((p) => p.from), CUT_SNAP) : [way.p];
    const k = roads.indexOf(way);
    const made = parts.map((p) => ({ ...way, p }));
    roads[k] = made[0];
    roads.push(...made.slice(1));
    stats.cut += made.length - 1;
    // (Each part takes the piece it starts in, not the piece of its index: cutWayAt drops a cut that falls on a vertex
    // of the way (a cut moved onto a junction's vertex), and every piece after it had gone one part along: 人民路's
    // southbound half by 马大篡巷 drew the railing of 512..548 over 450..512 and a single yellow line in its place, D4.)
    let startAt = 0;
    const starts = parts.map((q) => { const a = startAt; for (let j = 2; j < q.length; j += 2) startAt += Math.hypot(q[j] - q[j - 2], q[j + 1] - q[j - 1]); return a; });
    made.forEach((r, i) => {
      let piece = kept[0], pi = 0;
      kept.forEach((q, j) => { if (q.from <= starts[i] + CUT_SNAP + 0.1) { piece = q; pi = j; } });
      const w = piece?.w;
      if (!w) return;
      const before = JSON.stringify([r.s, r.hb, r.ln, r.m, r.v, r.pk, r.o]);
      // (A short piece's 无 opens the belt only as drawn, R70.)
      const short = (kept[pi + 1]?.from ?? L) - piece.from <= OPEN_ONLY_DRAWN;
      apply(r, short && w.split === '无' ? { ...w, open: 1 } : w);
      if (r.fo) stats.openDrawn = (stats.openDrawn ?? 0) + 1;
      if (w.hb === 5) stats.cement++;
      if (r.o && !way.o) stats.oneway = (stats.oneway ?? 0) + 1;
      if (way.m && !r.m && w.lone) { stats.wholeOneWay = (stats.wholeOneWay ?? 0) + 1; (stats.wholeOneWayOn ??= new Set()).add(keyOf(way)); }
      if (!r.o && way.o) { stats.twoWay = (stats.twoWay ?? 0) + 1; (stats.twoWayOn ??= new Set()).add(keyOf(way)); }
      if (JSON.stringify([r.s, r.hb, r.ln, r.m, r.v, r.pk, r.o]) !== before) stats.surface++;
    });
  }
  if (stats.twoWayOn) stats.twoWayOn = [...stats.twoWayOn].join('、');
  if (stats.wholeOneWayOn) stats.wholeOneWayOn = [...stats.wholeOneWayOn].join('、');
  return stats;
}

lap('平江路中段');
// ---------- 平江路中段: no cars on it, few in its lanes; bridges boats pass under (用户 11-06, ISSUES B129) ----------
// The town's cars came down the lanes to 平江路, found it closed to them and turned round on its slabs. The lanes
// that meet it from 干将路 to 白塔东路 now stop the town's traffic short of it: the last stretch of each and the bridges
// over 平江河 are behind a "gate" (nt, as 苏州大学's roads; the player may still drive in), and cars come down the
// quarter's lanes only now and then (fc). Its rowed tourist boats pass under the lanes' bridges, so those stand a
// flight of steps up on stone piers, level across the water (bf, as 阊门's north footbridge; 全景 2014-08 东潘儒巷 #4:
// granite steps up to a slab bridge), not flat at the street.
const pingjiang = (() => {
  const own = kept.filter((r) => nameOf(r.n) === '平江路');
  const [, yMin] = warp(960, -45), [, yMax] = warp(760, 1070);
  const mid = own.filter((r) => unflat(r.p).some(([, y]) => y > yMin - 5 && y < yMax + 5));
  const segs = mid.flatMap((r) => { const s = []; for (let i = 0; i + 3 < r.p.length; i += 2) s.push(r.p.slice(i, i + 4)); return s; });
  const dist = (x, y) => Math.min(...segs.map(([ax, ay, bx, by]) => closestOnSegment(x, y, ax, ay, bx, by)[2]));
  const verts = new Set(mid.flatMap((r) => unflat(r.p).map(([x, y]) => `${x},${y}`)));
  return { own, mid, segs, dist, verts, yMin, yMax };
})();
{
  const stats = { gated: 0, cut: 0, bridges: 0, quiet: 0, split: 0 };
  const LAST = 10;
  // A lane that crosses 平江路 (shares a vertex with it partway along: 胡厢使巷 by its canal) is cut in two there first,
  // so each half ends on it.
  for (let i = 0; i < kept.length; i++) {
    const r = kept[i];
    if (r.k > 2 || r.u || nameOf(r.n) === '平江路') continue;
    const pts = unflat(r.p);
    const at = pts.findIndex(([x, y], j) => j > 0 && j < pts.length - 1 && pingjiang.verts.has(`${x},${y}`));
    if (at < 0) continue;
    kept[i] = { ...r, p: pts.slice(0, at + 1).flat() };
    kept.push({ ...r, p: pts.slice(at).flat() });
    stats.split++;
    i--;
  }
  for (let i = 0; i < kept.length; i++) {
    const r = kept[i];
    if (r.k > 2 || r.u || nameOf(r.n) === '平江路' || nameOf(r.n) === '干将东路' || nameOf(r.n) === '白塔东路') continue;
    const pts = unflat(r.p), first = pingjiang.verts.has(`${pts[0][0]},${pts[0][1]}`), last = pingjiang.verts.has(`${pts[pts.length - 1][0]},${pts[pts.length - 1][1]}`);
    // A bridge over 平江河 into 平江路 (its piece ends within a few metres of it).
    const near = Math.min(pingjiang.dist(...pts[0]), pingjiang.dist(...pts[pts.length - 1]));
    if (r.b && near < 12) {
      r.nt = 1; r.bf = 1; r.bh = 0.8;
      stats.bridges++;
      continue;
    }
    if (!first && !last) continue;
    // The stretch next to 平江路, LAST metres or the whole piece if it's short, behind the "gate".
    let L = 0;
    for (let j = 1; j < pts.length; j++) L += Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]);
    if (L <= LAST + 4) { r.nt = 1; stats.gated++; continue; }
    const seq = first ? pts.slice().reverse() : pts;
    // Cut LAST metres back from 平江路's end.
    let acc = 0, k = seq.length - 1;
    while (k > 0 && acc + Math.hypot(seq[k][0] - seq[k - 1][0], seq[k][1] - seq[k - 1][1]) < LAST) { acc += Math.hypot(seq[k][0] - seq[k - 1][0], seq[k][1] - seq[k - 1][1]); k--; }
    const [ax, ay] = seq[k - 1], [bx, by] = seq[k], seg = Math.hypot(bx - ax, by - ay) || 1, f = (LAST - acc) / seg;
    const cx = r1(bx + (ax - bx) * f), cy = r1(by + (ay - by) * f);
    const head = [...seq.slice(0, k), [cx, cy]], tail = [[cx, cy], ...seq.slice(k)];
    const keepDir = (q) => (first ? q.slice().reverse() : q);
    kept[i] = { ...r, p: keepDir(head).flat() };
    kept.push({ ...r, p: keepDir(tail).flat(), nt: 1 });
    stats.cut++;
  }
  // 平江路's own crossings of the side canals' mouths: low slab bridges level with the street (新桥, 全景 2015-07: the
  // street runs on over it with a low parapet), not stone humps; no boat goes up the side canals.
  for (const r of pingjiang.mid) if (r.b) { r.fb = 1; stats.flat = (stats.flat ?? 0) + 1; }
  // The quarter's lanes: within 120 m of 平江路's middle stretch, the lanes and minor streets.
  for (const r of kept) {
    if (r.k < 1 || r.k > 2 || r.u || nameOf(r.n) === '平江路') continue;
    if (unflat(r.p).some(([x, y]) => pingjiang.dist(x, y) < 120)) { r.fc = 1; stats.quiet++; }
  }
  log(`[mini] 平江路中段 (B129): ${JSON.stringify(stats)}`);
}

// Lanes (小巷) inside the moat: most have no trees of their own, houses and compound walls to the road edge, poles,
// shops (百度全景 2014-22, ISSUES G9); the streetscape put a camphor or an osmanthus at the kerb of every wide one.
// None, but in the lanes below: a row of one kind, or MIXED, the old odd tree (a strip of shrubs and young trees
// along one side).
{
  const MIXED = null;
  const LANE_TREES = {
    菉葭巷: TREE.PLANE, 普福寺路: TREE.PLANE, 大儒巷: TREE.PLANE, 旧学前: TREE.PLANE, 百家巷: TREE.PLANE, 因果巷: TREE.PLANE, 东小桥弄: TREE.PLANE,
    邵磨针巷: TREE.CAMPHOR, 定慧寺巷: TREE.CAMPHOR, 胥门路: TREE.CAMPHOR, 甫桥下塘: TREE.CAMPHOR, 平家巷: TREE.CAMPHOR,
    乔司空巷: TREE.GINKGO,
    晴岚路: MIXED, 曹家巷: MIXED, 金狮河沿: MIXED, 温家岸: MIXED,
  };
  let none = 0, row = 0;
  for (const r of kept) {
    if (r.s !== STD.LANE || r.pt != null || r.b || r.u) continue;
    const mid = Math.floor(r.p.length / 4) * 2;
    if (!inTownNew(r.p[mid], r.p[mid + 1])) continue;
    const kind = LANE_TREES[nameOf(r.n)];
    if (kind === MIXED) continue;
    if (kind === undefined) { r.pt = -1; none++; } else { r.pt = kind; row++; }
  }
  log(`[mini] lane trees: ${row} ways with a row, ${none} with none`);
}

lap('the moat bridges');
// ---------- the moat bridges ----------
// The streets leave the town over the moat (外城河) on modern bridges, not stone humps: a flat
// concrete deck on a few piers carrying the street's lanes and lines, a raised pavement along
// each side, a parapet of granite posts with carved panels between (栏板望柱) or with black iron
// lattice, and lamps (百度全景, 2019-22). A divided road crosses on one deck, its carriageways
// side by side with a railing, flower boxes or only the double yellow line between them, and the
// non-motor lanes often railed off. 平门桥 and 阊门's bridge have covered walkways (廊) along both
// sides, as 人民桥 has; 齐门大桥 is a steel tied arch. 万年桥 at 胥门, for people only, really is a
// stone bridge of three arches (卫星图) and stays one; 人民桥 is laid out above.
// parapet: 'stone' or 'lattice'; median: what divides a divided road's carriageways ('rail', 'planters',
// or the double yellow line); fence: the non-motor lanes railed off; lamps: 'arm' (single-arm street
// lamps) or 'lantern' (宫灯); corridor: covered walkways in place of the pavements; arch: tied arches.
const MOAT_BRIDGES = [
  { road: '景德路', bridge: '景德桥', parapet: 'stone', lamps: 'arm' },
  // (金门路's bridge is 南新桥: OSM, 全景 2022-09; ISSUES R40. Its name goes on the map: `poi`.)
  { road: '金门路', bridge: '南新桥', parapet: 'stone', lamps: 'lantern', poi: true },
  { road: '西中市', bridge: '阊门吊桥', corridor: true },
  { road: '清塘路', bridge: '惠济桥', parapet: 'stone', median: 'rail', lamps: 'arm' },
  { road: '人民路', north: true, bridge: '平门桥', corridor: true, median: 'rail' },
  { road: '齐门路', bridge: '齐门大桥', parapet: 'lattice', arch: true, lamps: 'arm' },
  { road: '东北街', bridge: '娄门桥', parapet: 'stone', fence: true, lamps: 'arm' },
  { road: '干将东路', bridge: '相门桥', parapet: 'lattice', median: 'planters', fence: true, lamps: 'arm' },
  { road: '十全街', parapet: 'lattice', lamps: 'lantern' },
  { road: '竹辉路', bridge: '竹辉桥', parapet: 'lattice', lamps: 'arm' },
  { road: '南园北路', bridge: '南园桥', parapet: 'lattice', median: 'rail', fence: true, lamps: 'arm' },
  { road: '新市路', bridge: '新市桥', parapet: 'stone', lamps: 'arm' },
  { road: '道前街', bridge: '姑胥桥', parapet: 'stone', median: 'planters', fence: true, lamps: 'lantern' },
  { road: '干将西路', bridge: '干将桥', parapet: 'lattice', median: 'planters', fence: true, lamps: 'arm' },
];
/** Width of a moat bridge's railed-off non-motor lane; lamps along its parapets, about this far apart. */
const MOAT_FENCE = 2.5, MOAT_LAMP_SPACING = 24;
const moatBridges = [], moatLamps = [], moatLanterns = [];
{
  const ring = [...boundary, boundary[0], boundary[1]];
  const meanY = (r) => r.p.filter((_, i) => i % 2 === 1).reduce((a, b) => a + b, 0) / (r.p.length / 2);
  const wetAt = (x, y) => wet.get(x, y);
  const done = [], missing = [];
  for (const B of MOAT_BRIDGES) {
    const ways = kept.filter((r) => r.b && !r.cv && nameOf(r.n) === B.road && segsCross(r.p, ring) && (B.north === undefined || meanY(r) > 0 === B.north));
    if (!ways.length) { missing.push(B.road); continue; }
    const pair = ways.length === 2 && ways.every((r) => r.o);
    for (const r of ways) {
      r.bx = 1;
      if (pair && B.median) r.m = B.median === 'rail' ? 1 : 3;
      if (B.fence && r.o) { r.f = MOAT_FENCE; delete r.fp; delete r.v; }
    }
    // The deck's centre line: down the middle of the carriageways, a little past the bridge ways at either end.
    const A = ways[0];
    let c = unflat(A.p), half = A.w / 2;
    if (pair) {
      // (How far apart the carriageways run over the water: their ends may splay apart on land.)
      const other = ways[1], apart = [], wetApart = [];
      c = c.map(([x, y]) => {
        let best = null;
        for (let j = 0; j + 3 < other.p.length; j += 2) {
          const q = closestOnSegment(x, y, other.p[j], other.p[j + 1], other.p[j + 2], other.p[j + 3]);
          if (!best || q[2] < best[2]) best = q;
        }
        apart.push(best[2]);
        if (wetAt((x + best[0]) / 2, (y + best[1]) / 2)) wetApart.push(best[2]);
        return [(x + best[0]) / 2, (y + best[1]) / 2];
      });
      half = Math.max(...(wetApart.length ? wetApart : [Math.min(...apart)])) / 2 + Math.max(A.w, other.w) / 2;
    }
    const stretch = (p, q) => { const L = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; return [p[0] + ((p[0] - q[0]) / L) * 10, p[1] + ((p[1] - q[1]) / L) * 10]; };
    c = [stretch(c[0], c[1]), ...c, stretch(c[c.length - 1], c[c.length - 2])];
    // Only over the moat: where the carriageways themselves are over water, around where they cross the
    // town's edge (between 干将路's carriageways the line runs down 干将河 into the town).
    {
      const cum = [0];
      for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]));
      const total = cum[cum.length - 1];
      const at = (t) => {
        let i = 0;
        while (i < c.length - 2 && cum[i + 1] < t) i++;
        const L = cum[i + 1] - cum[i] || 1, f = Math.min(1, Math.max(0, (t - cum[i]) / L));
        return [c[i][0] + (c[i + 1][0] - c[i][0]) * f, c[i][1] + (c[i + 1][1] - c[i][1]) * f, (c[i + 1][0] - c[i][0]) / L, (c[i + 1][1] - c[i][1]) / L];
      };
      const side = pair ? half - Math.max(A.w, ways[1].w) / 2 : 0;
      const wetHere = (t) => { const [x, y, tx, ty] = at(t); return side ? wetAt(x + ty * side, y - tx * side) || wetAt(x - ty * side, y + tx * side) : wetAt(x, y); };
      let edge = -1;
      for (let i = 0; i + 1 < c.length && edge < 0; i++) if (segsCross([...c[i], ...c[i + 1]], ring)) edge = (cum[i] + cum[i + 1]) / 2;
      if (edge >= 0) {
        // Out from the edge to the last water under the bridge ways themselves (not the 10 m run on past their ends),
        // dry stretches and all: 新市桥 crosses the moat and, past 45 m of bank, the 9 m stream on its east, OSM's one
        // bridge way (全景 2016-02 and 2022-09: the white balustrades run on over it to the junction). The deck stopped
        // on the bank and left the stream across the road (ISSUES R44).
        const lastWet = (dir) => {
          let last = edge;
          for (let t = edge; t >= 10 && t <= total - 10; t += dir) if (wetHere(t)) last = t;
          return last;
        };
        // On land, only as far as the carriageways stay within the deck (齐门大桥's part on the bank: R46).
        const fits = (t) => {
          const [x, y] = at(t);
          return ways.every((r) => {
            let d = Infinity;
            for (let j = 0; j + 3 < r.p.length; j += 2) d = Math.min(d, closestOnSegment(x, y, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3])[2]);
            return d + r.w / 2 <= half + 0.6;
          });
        };
        const past = (t0, dir) => {
          let t = t0;
          while (Math.abs(t - t0) < 11 && t + dir >= 0 && t + dir <= total && fits(t + dir)) t += dir;
          return t;
        };
        const from = Math.max(0, past(lastWet(-1), -1)), to = Math.min(total, past(lastWet(1), 1));
        // Where the deck comes down on the town's side: the bridge ways are cut there below, and on from it they are
        // the street, with its pavements and lines (ISSUES R46).
        const townEnd = [at(from), at(to)].find(([x, y]) => pointInRing([x, y], unflat(boundary)));
        if (townEnd) for (const r of ways) r.deckEnd = townEnd.slice(0, 2);
        const clipped = [at(from).slice(0, 2)];
        for (let i = 1; i < c.length - 1; i++) if (cum[i] > from && cum[i] < to) clipped.push(c[i]);
        clipped.push(at(to).slice(0, 2));
        c = clipped;
      }
    }
    const walk = B.corridor ? 0 : walkOf(A);
    const w = 2 * (half + walk);
    // The carriageways across it, right of its line positive: offset, width, direction along the line
    // (0 both ways), and the non-motor lane railed off or painted off.
    const cw = [];
    for (const r of ways) {
      const mid = Math.floor((r.p.length - 2) / 4) * 2;
      const x = (r.p[mid] + r.p[mid + 2]) / 2, y = (r.p[mid + 1] + r.p[mid + 3]) / 2;
      let best = null;
      for (let i = 0; i + 1 < c.length; i++) {
        const q = closestOnSegment(x, y, c[i][0], c[i][1], c[i + 1][0], c[i + 1][1]);
        if (!best || q[2] < best.q[2]) best = { q, i };
      }
      const [ax, ay] = c[best.i], [bx, by] = c[best.i + 1], L = Math.hypot(bx - ax, by - ay) || 1, tx = (bx - ax) / L, ty = (by - ay) / L;
      const dir = r.o ? Math.sign(((r.p[mid + 2] - r.p[mid]) * tx + (r.p[mid + 3] - r.p[mid + 1]) * ty) * r.o) : 0;
      cw.push(r1((x - best.q[0]) * ty - (y - best.q[1]) * tx), r.w, dir, r.f && !r.fp && !r.v ? r.f : 0, r.f && r.fp ? r.f : 0);
    }
    const deck = { p: c.flat().map(r1), w: r1(w), walk, k: A.k, s: A.s, pa: B.parapet === 'lattice' ? 1 : 0, cw };
    if (pair) deck.m = B.median === 'rail' ? 1 : B.median === 'planters' ? 3 : 2;
    if (B.arch) deck.ta = r1(half + 0.3);
    moatBridges.push(deck);
    // Lamps along both parapets over the water, their arms out over the road.
    if (B.lamps) {
      const cum = [0];
      for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]));
      const total = cum[cum.length - 1];
      const at = (t) => {
        let i = 0;
        while (i < c.length - 2 && cum[i + 1] < t) i++;
        const L = cum[i + 1] - cum[i] || 1, f = Math.min(1, Math.max(0, (t - cum[i]) / L));
        return [c[i][0] + (c[i + 1][0] - c[i][0]) * f, c[i][1] + (c[i + 1][1] - c[i][1]) * f, (c[i + 1][0] - c[i][0]) / L, (c[i + 1][1] - c[i][1]) / L];
      };
      let s0 = Infinity, s1 = -Infinity;
      for (let t = 0; t <= total; t += 1) if (wetAt(at(t)[0], at(t)[1])) { s0 = Math.min(s0, t); s1 = Math.max(s1, t); }
      if (s1 > s0) {
        const n = Math.max(1, Math.round((s1 - s0) / MOAT_LAMP_SPACING));
        const out = B.lamps === 'lantern' ? moatLanterns : moatLamps;
        for (let k = 0; k < n; k++) {
          const [x, y, tx, ty] = at(s0 + ((s1 - s0) * (k + 0.5)) / n), off = w / 2 - 0.45;
          // Right of the line, then left; each arm points back toward the road (as the streetscape's do).
          out.push(r1(x + ty * off), r1(y - tx * off), Math.round(Math.atan2(-tx, ty) * 1000) / 1000);
          out.push(r1(x - ty * off), r1(y + tx * off), Math.round(Math.atan2(tx, -ty) * 1000) / 1000);
        }
      }
    }
    // Covered walkways beside the carriageways.
    if (B.corridor) {
      let n = names.indexOf(B.bridge);
      if (n < 0) { n = names.length; names.push(B.bridge); }
      for (const r of ways) addWalkways(r, n, wetAt, !pair);
    }
    if (B.poi) {
      const d = moatBridges.at(-1).p, mid = Math.floor(d.length / 4) * 2;
      let n = names.indexOf(B.bridge);
      if (n < 0) { n = names.length; names.push(B.bridge); }
      pois.push({ n, x: r1((d[mid - 2 >= 0 ? mid - 2 : 0] + d[mid]) / 2), y: r1((d[mid - 1 >= 0 ? mid - 1 : 1] + d[mid + 1]) / 2), k: 'attraction' });
    }
    done.push(`${B.bridge ?? B.road} ${ways.length}×${B.road} ${r1(w)} m`);
  }
  log(`[mini] moat bridges: ${done.join(', ')}; ${moatLamps.length / 3} lamps, ${moatLanterns.length / 3} lanterns${missing.length ? `; not found: ${missing.join(' ')}` : ''}`);
{
  // A footpath of the belt mapped as a bridge alongside a street bridge (the pavement over 阊门's 吊桥) would be a
  // second deck beside it: the street bridge's own walkway is the one.
  const alongside = (r) => {
    const m = Math.floor(r.p.length / 4) * 2, mx = r.p[m], my = r.p[m + 1];
    return kept.some((q) => q.bx && unflat(q.p).some((a, j, qs) => j + 1 < qs.length && closestOnSegment(mx, my, ...a, ...qs[j + 1])[2] < q.w / 2 + 6));
  };
  for (let i = kept.length - 1; i >= 0; i--) if (kept[i].mp && kept[i].b && alongside(kept[i])) { log(`[mini] belt footbridge beside a street bridge dropped at ${kept[i].p.slice(0, 2)}`); kept.splice(i, 1); }
}
// A moat bridge's way runs on past the water in OSM, and the game's road network leaves bridge ways out (their
// deck carries them): a street meeting one on land met nothing, and its pavements ran on into the bridge
// street (南新路 at 景德路, ISSUES R40). Such ways are cut at every point another road ends on; the pieces
// that don't cross the town's edge are ordinary street again. (New pieces go last: the others keep their numbers.)
{
  const ring = [...boundary, boundary[0], boundary[1]];
  const endsAt = new Set();
  for (const r of kept) if (!r.bx) for (const j of [0, r.p.length - 2]) endsAt.add(vkey(r.p[j], r.p[j + 1]));
  let cut = 0;
  const pieces = [], where = [];
  let decked = 0;
  for (const r of kept) {
    if (!r.bx) continue;
    // Also where its deck comes down on the town's side, more than 3 m short of its end (R46): a point put in there.
    if (r.deckEnd) {
      const [ex, ey] = r.deckEnd;
      let best = null;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const q = closestOnSegment(ex, ey, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3]);
        if (!best || q[2] < best.q[2]) best = { q, j };
      }
      const [qx, qy] = best.q.map(r1);
      const ends = [[r.p[0], r.p[1]], [r.p[r.p.length - 2], r.p[r.p.length - 1]]];
      const inner = pointInRing([r.p[0], r.p[1]], unflat(boundary)) ? 0 : 1;
      if (best.q[2] < 8 && Math.hypot(qx - ends[inner][0], qy - ends[inner][1]) > 3 && !(qx === r.p[best.j] && qy === r.p[best.j + 1]) && !(qx === r.p[best.j + 2] && qy === r.p[best.j + 3])) {
        r.p.splice(best.j + 2, 0, qx, qy);
        endsAt.add(vkey(qx, qy));
        decked++;
      }
      delete r.deckEnd;
    }
    const at = [];
    for (let j = 2; j + 2 < r.p.length; j += 2) if (endsAt.has(vkey(r.p[j], r.p[j + 1]))) at.push(j);
    if (!at.length) continue;
    const parts = [];
    let s = 0;
    for (const j of at) { parts.push(r.p.slice(s, j + 2)); s = j; }
    parts.push(r.p.slice(s));
    const own = parts.findIndex((p) => segsCross(p, ring));
    if (own < 0) continue;
    r.p = parts[own];
    parts.forEach((p, k) => {
      if (k === own) return;
      const q = { ...r, p };
      delete q.bx;
      delete q.b;
      pieces.push(q);
    });
    cut += at.length;
    where.push(...at.map(() => nameOf(r.n)));
  }
  kept.push(...pieces);
  log(`[mini] moat bridge ways cut where streets meet them on land: ${cut} (${where.join(' ')}); ${decked} where their decks come down in town`);
}
}
/** On a moat bridge's deck (for the street lamps the streetscape put there). */
const onMoatDeck = (x, y) => moatBridges.some((m) => {
  for (let j = 0; j + 3 < m.p.length; j += 2) if (closestOnSegment(x, y, m.p[j], m.p[j + 1], m.p[j + 2], m.p[j + 3])[2] < m.w / 2 + 0.6) return true;
  return false;
});

// Streets running along a canal keep their carriageway dry: where the shrink brings the bank into a
// car street's width (河西巷, 4.5 m along the river, had the water 0.8 m from its centre line, and the
// bank's railing standing in its lane), the bank is pushed back to the carriageway's edge and half a
// metre more. The bank is cut into 2 m pieces first, so it bends round the street; by a bridge it is
// left as it is (the street crosses there). ISSUES R39.
{
  const NEED = 0.5;
  const streets = new BoxGrid(30), decks = new BoxGrid(30);
  for (const r of kept) {
    // (Paved streets too: 平江路 runs along its river with the water at the edge of the paving, not in it; R43.)
    if (r.u || r.k > 3) continue;
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4);
      (r.b ? decks : streets).add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), [ax, ay, bx, by, r]);
    }
  }
  const moved = new Map();
  for (const w of waterPolys) {
    const ring = unflat(w.p);
    // Pieces of 2 m or less.
    const dense = [];
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
      for (let k = 0; k < n; k++) dense.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    });
    let changed = false;
    for (const v of dense) {
      if ([...decks.near(v[0], v[1], 10)].some((s) => closestOnSegment(v[0], v[1], s[0], s[1], s[2], s[3])[2] < 10)) continue;
      for (const s of streets.near(v[0], v[1], 8)) {
        const r = s[4], [qx, qy, d] = closestOnSegment(v[0], v[1], s[0], s[1], s[2], s[3]), need = r.w / 2 + NEED;
        // (The street's centre in the water: it crosses here, not along.)
        if (d >= need || d < 0.05 || pointInRing([qx, qy], ring)) continue;
        v[0] = qx + ((v[0] - qx) / d) * need;
        v[1] = qy + ((v[1] - qy) / d) * need;
        changed = true;
        const name = nameOf(r.n) || '无名';
        if (need - d > (moved.get(name)?.[0] ?? 0)) moved.set(name, [need - d, Math.round(qx), Math.round(qy)]);
      }
    }
    if (changed) w.p = dense.flat().map(r1);
  }
  log(`[mini] banks pushed off streets: ${[...moved].map(([n, [m, x, y]]) => `${n} ${m.toFixed(1)} m (${x},${y})`).join(', ') || 'none'}`);
}

// A car street doesn't run through a garden: where the data's outline reaches over one (朴园's east
// edge over 河西巷, a few metres in the real map and more once shrunk), the garden is cut along the
// street and keeps its bigger side. Otherwise the street ran between two garden gates, which cars
// can't pass, with the garden wall on the river side (ISSUES R39). Lanes and paths through a garden
// stay its paths.
{
  const split = [];
  for (const g of green) {
    if (g.k !== 1 || g.n == null) continue;
    for (const r of kept) {
      if (r.u || r.b || r.k > 2) continue;
      const ring = unflat(g.p), n = ring.length, P = unflat(r.p);
      // Where the street's line crosses the outline: [position along the street, ring edge, t, x, y].
      const hits = [];
      for (let j = 0; j + 1 < P.length; j++) for (let i = 0; i < n; i++) {
        const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % n], [cx, cy] = P[j], [dx, dy] = P[j + 1];
        const den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
        if (Math.abs(den) < 1e-9) continue;
        const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den;
        if (t < 0 || t >= 1 || u < 0 || u > 1) continue;
        hits.push([j + u, i, t, ax + (bx - ax) * t, ay + (by - ay) * t]);
      }
      if (hits.length !== 2) continue;
      hits.sort((a, b) => a[0] - b[0]);
      const [h1, h2] = hits;
      const inner = P.slice(Math.floor(h1[0]) + 1, Math.floor(h2[0]) + 1);
      // The outline from one crossing on to the other.
      const arc = (from, to) => {
        const out = [[from[3], from[4]]];
        if (!(from[1] === to[1] && from[2] < to[2])) for (let i = (from[1] + 1) % n; ; i = (i + 1) % n) { out.push(ring[i]); if (i === to[1]) break; }
        out.push([to[3], to[4]]);
        return out;
      };
      const A = [...arc(h1, h2), ...inner.slice().reverse()], B = [...arc(h2, h1), ...inner];
      const a = Math.abs(signedArea(A)), b = Math.abs(signedArea(B));
      const keepA = a >= b;
      // The cut runs along the street's line; the garden's edge goes back behind its pavement, so the
      // wall and gates stand off the street (offStreets below).
      const back = r.w / 2 + frontOf(r) + 0.3;
      const path = [[h1[3], h1[4]], ...inner, [h2[3], h2[4]]];
      const seg = (k) => P[Math.min(Math.max(k, 0), P.length - 2)];
      const shifted = path.map((q, k) => {
        const j = k === 0 ? Math.floor(h1[0]) : k === path.length - 1 ? Math.floor(h2[0]) : Math.floor(h1[0]) + k;
        const [ax, ay] = seg(j), [bx, by] = P[Math.min(j + 1, P.length - 1)];
        const L = Math.hypot(bx - ax, by - ay) || 1;
        return [q[0], q[1], -(by - ay) / L, (bx - ax) / L];
      });
      // Which way is the kept side: half a metre off the middle of the cut's first piece (not off a
      // vertex, which lies on both pieces' outlines).
      const [p0, p1] = path, L0 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
      const test = [(p0[0] + p1[0]) / 2 - ((p1[1] - p0[1]) / L0) * 0.5, (p0[1] + p1[1]) / 2 + ((p1[0] - p0[0]) / L0) * 0.5];
      const left = pointInRing(test, keepA ? A : B);
      // (Each point's normal has the same sense as the first piece's: the street's left.)
      const sgn = left ? 1 : -1;
      const off = shifted.map(([x, y, nx, ny]) => [x + nx * sgn * back, y + ny * sgn * back]);
      const keep = keepA ? [...arc(h1, h2).slice(1, -1), ...off.slice().reverse()] : [...arc(h2, h1).slice(1, -1), ...off];
      split.push(`${nameOf(g.n)}/${nameOf(r.n) || '无名'} −${Math.round(Math.min(a, b))} m²`);
      g.p = keep.flat().map(r1);
    }
  }
  log(`[mini] gardens cut along car streets: ${split.join(', ') || 'none'}`);
}

// 东吴桥 comes down at 苏州大学 round a spiral with a lawn, shrubs and pines in its middle (全景 2017-05, ISSUES R43):
// the ground inside the turn is green, so no house is put down there. (The turn: its first points, a few metres apart,
// up to where the way runs on straight in long steps.)
{
  const r = kept.find((q) => q.vd);
  if (r) {
    const P = unflat(r.p), loop = [P[0]];
    for (let i = 1; i < P.length && Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]) < 9; i++) loop.push(P[i]);
    const cx = loop.reduce((t, q) => t + q[0], 0) / loop.length, cy = loop.reduce((t, q) => t + q[1], 0) / loop.length;
    const rad = loop.reduce((t, q) => t + Math.hypot(q[0] - cx, q[1] - cy), 0) / loop.length - r.w / 2 - 1;
    if (rad > 3) {
      const ring = [];
      for (let k = 0; k < 20; k++) ring.push(r1(cx + Math.cos((k / 20) * 2 * Math.PI) * rad), r1(cy + Math.sin((k / 20) * 2 * Math.PI) * rad));
      green.push({ p: ring, k: 0 });
      log(`[mini] 东吴桥's spiral: a lawn of radius ${rad.toFixed(1)} m in the middle at (${cx.toFixed(0)},${cy.toFixed(0)})`);
    }
  }
}

// 清路线 (R9, ISSUES R73): repeated points, pieces under 0.5 m, turn-backs over 135° and short car stubs in paving, out of
// every way before anything is put down along it (lib/routeClean.mjs).
{
  const st = cleanRoutes(kept, { log });
  Object.assign(R9, { routeDupes: st.dupes, routeSpikes: st.spikes, routeJoins: st.joins, stubs: st.stubs });
  log(`[mini] 清路线: ${JSON.stringify(st)}`);
}

lap('buildings');
// ---------- buildings ----------

const occ = new Raster(gridBounds, 1);
// (A little short of the front, so the shophouse rows below still fit right at it.)
for (const r of kept) occ.strokeLine(r.p, r.w / 2 + (r.k === 4 ? 0.3 : frontOf(r) - 0.2));
for (const w of waterPolys) occ.fill([w.p, ...(w.hl ?? [])], 1, 1.2);
for (const g of green) occ.fill([g.p, ...(g.hl ?? [])], 1, 0.8);
for (const p of plazas) occ.fill([p.p, ...(p.hl ?? [])], 1, 0.8);
// 干将河's banks: the land between each carriageway and the river, and a strip
// along the river's far bank, is lawn and trees, never houses.
const bankStrips = [];
const bankTrees = [];
/** Shrubs and young trees on the banks, and lantern lamps ([x, y, angle] each) at their kerbs. */
const bankPlants = [];
const bankLanterns = [];
{
  const strips = [];
  for (const r of kept) {
    if (!GANJIANG.has(nameOf(r.n)) || r.k !== 0 || r.u) continue;
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4);
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 1) continue;
      const ux = (bx - ax) / L, uy = (by - ay) / L;
      for (const side of [1, -1]) {
        const nx = -uy * side, ny = ux * side;
        let run = [];
        const flush = () => {
          if (run.length >= 2) strips.push(run);
          run = [];
        };
        for (let t = 0; t <= L; t += Math.min(3, L)) {
          const cx = ax + ux * t, cy = ay + uy * t;
          if (inLeqiao(cx, cy)) { flush(); continue; }
          let d0 = -1, d1 = -1;
          for (let d = r.w / 2 + 0.5; d < 45; d += 0.5) {
            const w = wet.get(cx + nx * d, cy + ny * d);
            if (w && d0 < 0) d0 = d;
            if (!w && d0 >= 0) { d1 = d; break; }
          }
          if (d0 < 0 || d1 < 0) { flush(); continue; }
          run.push({ cx, cy, nx, ny, near: r.w / 2 + 0.3, water: d0, far: d1, end: Math.min(d1 + 8, 45) });
        }
        flush();
      }
    }
  }
  for (const run of strips) {
    // Near bank: kerb to the water's edge; far bank: the water's far edge plus 8 m.
    for (const [a, b] of [['near', 'water'], ['far', 'end']]) {
      const ring = [];
      for (const q of run) ring.push(r1(q.cx + q.nx * q[a]), r1(q.cy + q.ny * q[a]));
      for (let i = run.length - 1; i >= 0; i--) { const q = run[i]; ring.push(r1(q.cx + q.nx * q[b]), r1(q.cy + q.ny * q[b])); }
      occ.fill([ring], 1, 0.5);
      bankStrips.push(ring);
      green.push({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat(), k: 0 });
    }
    // Weeping willows, one every 9 m or so along the water's edge, staggered from bank to bank, and
    // between them and the kerb the replanting of 2021-22: low shrubs, and young ginkgos and osmanthus
    // on stakes, small enough that the lawns still read as open (百度全景). Lantern lamps stand at the
    // kerb every 33 m.
    for (let i = 0; i < run.length; i++) {
      const q = run[i];
      const seed = Math.round(q.cx * 7 + q.cy * 13);
      const scale = () => Math.round((0.8 + hash01(seed + i) * 0.22) * 100) / 100;
      const at = (o) => [r1(q.cx + q.nx * o), r1(q.cy + q.ny * o)];
      // (In E6 no willows: crape myrtles in flower, cloud-pruned pines and camphors, 全景 2021-22, the grid sweep, B115.)
      // (Nor in C6, 干将西路 west of 乐桥: camphors, osmanthus, a pine now and then, B117.)
      // (F6 likewise, but for 凤凰街 to 濂溪坊 where the willows still stand, B120.)
      const bankTree = () => inC6Ganjiang(q.cx) ? [TREE.CAMPHOR, TREE.OSMANTHUS, TREE.CAMPHOR, TREE.PINE, TREE.OSMANTHUS][Math.floor(hash01(seed + i * 3) * 5)]
        : !inE6Ganjiang(q.cx) && !(inF6Ganjiang(q.cx) && !willowsF6(q.cx)) ? TREE.WILLOW : [TREE.CRAPE_MYRTLE, TREE.CRAPE_MYRTLE, TREE.PINE, TREE.CRAPE_MYRTLE, TREE.CAMPHOR][Math.floor(hash01(seed + i * 3) * 5)];
      if (q.water - q.near > 2.4 && i % 3 === 0) bankTrees.push(...at(q.water - 1.2), scale(), bankTree());
      if (q.end - q.far > 2.4 && i % 3 === 1) bankTrees.push(...at(q.far + 1.2), scale(), bankTree());
      const bank = q.water - q.near;
      if (bank > 3 && i % 2 === 0) bankPlants.push(...at(q.near + 1.1 + hash01(seed + 3) * 0.8), Math.round((0.75 + hash01(seed + 4) * 0.4) * 100) / 100, TREE.SHRUB);
      if (bank > 4.6 && i % 4 === 2) bankPlants.push(...at(q.near + bank * 0.5), Math.round((0.5 + hash01(seed + 5) * 0.16) * 100) / 100, hash01(seed + 6) < 0.6 ? TREE.GINKGO : TREE.OSMANTHUS);
      if (bank > 2 && i % 11 === 5) {
        const [x, y] = at(q.near + 0.8);
        bankLanterns.push(x, y, Math.round(Math.atan2(q.ny, q.nx) * 1000) / 1000);
      }
    }
  }
  // The strips scanned from the two carriageways overlap over the river: one willow per spot.
  const spaced = [];
  for (let i = 0; i + 3 < bankTrees.length; i += 4) {
    let close = false;
    for (let j = 0; j + 3 < spaced.length && !close; j += 4) close = Math.abs(spaced[j] - bankTrees[i]) < 5 && Math.hypot(spaced[j] - bankTrees[i], spaced[j + 1] - bankTrees[i + 1]) < 5;
    if (!close) spaced.push(...bankTrees.slice(i, i + 4));
  }
  bankTrees.length = 0;
  bankTrees.push(...spaced);
  log(`[mini] 干将河 banks: ${bankStrips.length} lawn strips, ${bankTrees.length / 4} willows, ${bankPlants.length / 4} shrubs and young trees, ${bankLanterns.length / 3} lamps`);
}
lap('道前街');
// ---------- 道前街: the riverside strip ----------
// A river runs along the south side of 道前街, 15-20 m off the road. Between the back of the south
// pavement and the water nothing is built: a strip of lawn with shrubs, the old ginkgos standing in
// a row along the back of the pavement, whitewashed, a few more out on the lawn, and where no belt
// carries the lamps (饮马桥) lantern lamps on the pavement (百度全景 2022-09). Carriageways flagged rv
// (lib/streetProfiles.mjs) get it on their kerb side; it stops short of the lanes crossing to the
// river's bridges. The strips join bankStrips, so the streetscape's trees and lamps give way.
/** Ginkgos and lanterns along the strips; they go in after the pavement trees are cleared (they'd go with them). */
const riverTrees = [], riverLanterns = [];
{
  const streets = new BoxGrid(30);
  for (const o of kept) {
    if (o.u || o.k > 2 || o.rv) continue;
    const reach = o.w / 2 + walkOf(o) + 0.3;
    for (let j = 0; j + 3 < o.p.length; j += 2) {
      const [ax, ay, bx, by] = o.p.slice(j, j + 4);
      streets.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), [ax, ay, bx, by, reach, o]);
    }
  }
  const onStreet = (x, y, own) => {
    for (const q of streets.near(x, y, 16)) if (q[5] !== own && nameOf(q[5].n) !== nameOf(own.n) && closestOnSegment(x, y, q[0], q[1], q[2], q[3])[2] < q[4]) return true;
    return false;
  };
  const STEP = 2;
  let strips = 0, area = 0;
  for (const r of kept) {
    if (!r.rv || r.b || r.u || !r.o) continue;
    const pts = unflat(r.p);
    if (r.o < 0) pts.reverse();
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const L = cum[cum.length - 1];
    const at = (s) => {
      s = Math.min(Math.max(s, 0), L);
      let i = 0;
      while (i + 2 < pts.length && cum[i + 1] < s) i++;
      const f = (s - cum[i]) / (cum[i + 1] - cum[i] || 1);
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
    };
    const near = r.w / 2 + walkOf(r);
    let run = [];
    const flush = () => {
      if (run.length >= 4) {
        const ring = [];
        for (const q of run) ring.push(r1(q.x + q.nx * near), r1(q.y + q.ny * near));
        for (let i = run.length - 1; i >= 0; i--) { const q = run[i]; ring.push(r1(q.x + q.nx * q.far), r1(q.y + q.ny * q.far)); }
        occ.fill([ring], 1, 0.5);
        bankStrips.push(ring);
        green.push({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat(), k: 0 });
        strips++;
        for (let i = 0; i < run.length; i++) {
          const q = run[i], seed = Math.round(q.x * 7 + q.y * 13);
          const P = (o) => [r1(q.x + q.nx * o), r1(q.y + q.ny * o)];
          const width = q.far - near;
          area += width * STEP;
          // The old ginkgos, 7 m apart in pits along the back of the pavement.
          if (i % 4 === 1) riverTrees.push(...P(near - 0.8), Math.round((1.0 + hash01(seed + 1) * 0.3) * 100) / 100, TREE.GINKGO_GOLD_STREET);
          // Clipped shrubs and the odd osmanthus on the lawn; where it is wide, a younger ginkgo out on it.
          if (width > 2.2 && i % 3 === 0) riverTrees.push(...P(near + 0.9 + hash01(seed + 2) * Math.min(1.5, width - 2)), Math.round((0.7 + hash01(seed + 3) * 0.4) * 100) / 100, hash01(seed + 4) < 0.85 ? TREE.SHRUB : TREE.OSMANTHUS);
          if (width > 5 && i % 6 === 4) riverTrees.push(...P(near + width * (0.45 + hash01(seed + 5) * 0.2)), Math.round((0.75 + hash01(seed + 6) * 0.2) * 100) / 100, TREE.GINKGO_GOLD);
          // No belt to carry the lamps: lantern lamps on the pavement, between the ginkgos.
          if (!r.v && i % 15 === 7) riverLanterns.push(...P(near - 0.5), Math.round(Math.atan2(q.ny, q.nx) * 1000) / 1000);
        }
      }
      run = [];
    };
    for (let s = 1; s <= L - 1; s += STEP) {
      const [x, y] = at(s), [xa, ya] = at(s - 1), [xb, yb] = at(s + 1);
      const tl = Math.hypot(xb - xa, yb - ya) || 1, nx = (yb - ya) / tl, ny = -(xb - xa) / tl;
      // Out to the water's edge (within 25 m), short of any street crossing on the way.
      let far = -1;
      for (let d = near; d < near + 25; d += 0.5) {
        const px = x + nx * d, py = y + ny * d;
        if (wet.get(px, py)) { far = d - 0.3; break; }
        if (onStreet(px, py, r)) break;
      }
      if (far - near < 1) { flush(); continue; }
      run.push({ x, y, nx, ny, far });
    }
    flush();
  }
  log(`[mini] 道前街 riverside: ${strips} strips, ${Math.round(area)} m² of lawn, ${riverTrees.length / 4} trees and shrubs, ${riverLanterns.length / 3} lanterns`);
}
// 乐桥: between each slip road and the cutting beside it lie planted beds, never houses (the
// cutting's own flower boxes take the first 2.1 m beyond its wall). They are kerbed and planted
// like the belts along 人民路, a clipped hedge along the slip road with lawn behind it (GreenBelts
// draws them). Each bed is a strip of stations from end to end, [kerbX, kerbY, farX, farY] at
// each: the kerb side just behind the slip road's own kerbstones (the verge's, 0.26 m), the far
// side against the flower boxes.
const plantedBeds = [];
{
  const STEP = 1.5, VERGE_KERB = 0.26;
  const r2 = (v) => Math.round(v * 100) / 100;
  // Other streets and their pavements (as wide as pavements.ts lays them), which no bed reaches into:
  // where a slip road leaves 人民路 its bed would otherwise run on across 人民路 and its bridge.
  const streets = new BoxGrid(30);
  for (const o of kept) {
    if (o.u || o.k > 2) continue;
    const reach = o.w / 2 + (o.k === 0 ? 3.4 : o.k === 1 ? 2.6 : o.w >= 5.5 ? 1.6 : 0) + 0.3;
    for (let j = 0; j + 3 < o.p.length; j += 2) {
      const [ax, ay, bx, by] = o.p.slice(j, j + 4);
      streets.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), [ax, ay, bx, by, reach, o]);
    }
  }
  const onStreet = (x, y, own) => {
    for (const q of streets.near(x, y, 16)) if (q[5] !== own && closestOnSegment(x, y, q[0], q[1], q[2], q[3])[2] < q[4]) return true;
    return false;
  };
  let width = 0, stations = 0;
  for (const r of leqiaoSlips) {
    const pts = unflat(r.p);
    if (r.o < 0) pts.reverse();
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const L = cum[cum.length - 1];
    const at = (s) => {
      s = Math.min(Math.max(s, 0), L);
      let i = 0;
      while (i + 2 < pts.length && cum[i + 1] < s) i++;
      const f = (s - cum[i]) / (cum[i + 1] - cum[i] || 1);
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
    };
    let strip = [];
    const flush = () => {
      if (strip.length >= 8) {
        plantedBeds.push(strip);
        const near = [], far = [];
        for (let k = 0; k < strip.length; k += 4) { near.push([strip[k], strip[k + 1]]); far.push([strip[k + 2], strip[k + 3]]); }
        occ.fill([[...near, ...far.reverse()].flat()], 1, 0.3);
      }
      strip = [];
    };
    for (let s = 0; s <= L + 0.01; s += STEP) {
      // Tangent from a metre either side, so the kerb runs on smoothly round the bends.
      const [x, y] = at(s), [xa, ya] = at(s - 1), [xb, yb] = at(s + 1);
      const tl = Math.hypot(xb - xa, yb - ya) || 1, lx = -(yb - ya) / tl, ly = (xb - xa) / tl;
      const kx = x + lx * (r.w / 2 + VERGE_KERB), ky = y + ly * (r.w / 2 + VERGE_KERB);
      // The nearest sunk carriageway on this side, and its flower boxes' outer edge.
      let best = null;
      for (const q of leqiaoSegs.near(kx, ky, 25)) {
        const c = closestOnSegment(kx, ky, q[0], q[1], q[2], q[3]);
        if ((c[0] - kx) * lx + (c[1] - ky) * ly <= 0) continue;
        if (!best || c[2] < best.d) best = { x: c[0], y: c[1], d: c[2], half: q[4] - LEQIAO_REACH };
      }
      let edge = best ? best.d - (best.half + 0.35 + 2.1) : -1;
      if (!best || edge < 0.5 || best.d > 24) { flush(); continue; }
      const ux = (best.x - kx) / best.d, uy = (best.y - ky) / best.d;
      for (let t = 0; t <= edge; t += 0.25) if (onStreet(kx + ux * t, ky + uy * t, r)) { edge = t - 0.25; break; }
      if (edge < 0.5) { flush(); continue; }
      strip.push(r2(kx), r2(ky), r2(kx + ux * edge), r2(ky + uy * edge));
      width += edge;
      stations++;
    }
    flush();
  }
  log(`[mini] 乐桥: ${plantedBeds.length} planted beds between the slip roads and the cutting, ${(width / Math.max(1, stations)).toFixed(1)} m wide on average`);
}
// Patch areas belong to the patch's own buildings.
for (const P of W.patches) {
  const ring = [];
  const hx = (P.half[0] - P.round) * P.k, hy = (P.half[1] - P.round) * P.k, rd = P.round * P.k;
  for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]])
    for (let a = a0; a <= a0 + 90; a += 15) {
      const t = (a * Math.PI) / 180;
      ring.push(P.nc[0] + sx * hx + Math.cos(t) * rd, P.nc[1] + sy * hy + Math.sin(t) * rd);
    }
  occ.fill([ring]);
}

// Bus stops go in before the buildings, so the pavement is kept clear for them.
// A shelter stands on the pavement right by the kerb: it may not touch any
// carriageway, canal, garden or landmark building, but it may stand closer to the road than a house.
const hard = new Raster(bounds, 1);
for (const r of kept) hard.strokeLine(r.p, r.w / 2 + 0.25);
for (const w of waterPolys) hard.fill([w.p, ...(w.hl ?? [])], 1, 0.8);
for (const g of green) if (g.k === 1) hard.fill([g.p, ...(g.hl ?? [])], 1, 0.5);
// (The same without the real map's houses: a 现实表 stop's last resort, busstops.mjs.)
const streetsOnly = new Raster(bounds, 1);
for (const r of kept) streetsOnly.strokeLine(r.p, r.w / 2 + 0.25);
for (const w of waterPolys) streetsOnly.fill([w.p, ...(w.hl ?? [])], 1, 0.8);
for (const g of green) if (g.k === 1) streetsOnly.fill([g.p, ...(g.hl ?? [])], 1, 0.5);
for (const b of core.buildings) {
  const c = ringCentre(b.p), P = patchAt(c[0], c[1]);
  if (!P) continue;
  const ring = [];
  for (let k = 0; k < b.p.length; k += 2) ring.push(...inPatchMap(P, b.p[k], b.p[k + 1]));
  hard.fill([ring], 1, 0.5);
}
for (let i = 0; i + 6 < core.infill.length; i += 7) {
  const [cx, cy, ang, hl, hw] = core.infill.slice(i, i + 5), P = patchAt(cx, cy);
  if (!P) continue;
  const [x, y] = inPatchMap(P, cx, cy), c = Math.cos(ang), s = Math.sin(ang);
  hard.fill([[[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].flatMap(([u, v]) => [x + (u * c - v * s) * P.k, y + (u * s + v * c) * P.k])], 1, 0.5);
}
// The 现实表's bus stops (sweep-plan 第 7 步): each on its row's side, where the panorama has it.
const tableStops = [];
for (const [cell, road] of FRONTAGE_TABLES) {
  const { fixtures, errors } = readFrontageTable(`docs/sweep/${cell}-${road}.tsv`);
  const real = realStreet(core, road, { box: cellBox(cell) });
  if (errors.length || !real) continue;
  for (const f of fixtures) {
    if (f.类 !== '公交站') continue;
    const [axis, side] = FRONTAGE_SIDES[f.侧], [x, y] = warp(...real.realPoint(axis, side, (+f.x从 + +f.x到) / 2));
    // (Which side: out from the street's nearest way toward the point, and on a street with two halves away from the
    // other (geometry.mjs awayFromOtherHalf, as frontage-check looks): the point, 14 m off the real middle line in
    // 干将河, lands on its own half's centre line, and 干将西路 北-695 and 南-652 had found no shelter on the side it
    // fell on, T47.)
    const own = kept.filter((q) => keyOf(q) === road);
    let near = null;
    for (const q of own) for (let j = 0; j + 3 < q.p.length; j += 2) { const c = closestOnSegment(x, y, ...q.p.slice(j, j + 4)); if (!near || c[2] < near.d) near = { d: c[2], px: c[0], py: c[1], q, j }; }
    let out = null;
    if (near) {
      let [ux, uy] = wayDirAt(near.q.p, near.j, near.px, near.py);
      if ((x - near.px) * -uy + (y - near.py) * ux < 0) { ux = -ux; uy = -uy; }
      [ux, uy] = awayFromOtherHalf(own, near.q, near.px, near.py, ux, uy);
      out = [-uy, ux];
    }
    tableStops.push({ street: road, x, y, ...(out ? { nx: out[0], ny: out[1] } : {}) });
  }
}
const stopList = placeBusStops(kept.filter((r) => !r.u), {
  names, pois, spacing: 260, inTown: inTownNew, allRoads: kept, tableStops,
  isClear: (ring) => !hard.hits([ring]),
  isClearOfStreets: (ring) => !streetsOnly.hits([ring]),

});
if (stopList.missing.length) log(`[mini] real bus stops not placed: ${stopList.missing.join(' ')}`);
// Stops the panoramas show elsewhere than the rule put them (B3 fifth re-sweep): [name, street, real point of the
// shelter]. The shelter on that side of the street goes there, facing the street; the other direction's, which the
// panoramas don't show, goes. (桃花桥路韩衙庄: one shelter on the east side just north of 韩衙庄, the yellow zigzag before
// it, 全景 2022-09 #7 looking 81° and 351°; none on the west side from #6 to #10, the rule had both by 桃花坞大街.)
{
  const STOP_FIXES = [['桃花桥路韩衙庄', '桃花桥路', [-1425, 1232]]];
  for (const [name, street, real] of STOP_FIXES) {
    const list = stopList.filter((st) => st.name === name);
    if (!list.length) { log(`[mini] stop fix: no ${name}`); continue; }
    const [mx, my] = warp(...real);
    let R = null;
    for (const r of kept) {
      if (names[r.n] !== street || r.u || r.b) continue;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), [px, py, d] = closestOnSegment(mx, my, ax, ay, bx, by);
        if (!R || d < R.d) { const L = Math.hypot(bx - ax, by - ay) || 1; R = { x: px, y: py, d, ux: (bx - ax) / L, uy: (by - ay) / L, w: r.w }; }
      }
    }
    if (!R) continue;
    // The side the real point is on: travel there keeps the shelter on its right.
    const side = Math.sign((mx - R.x) * -R.uy + (my - R.y) * R.ux) || 1, nx = -R.uy * side, ny = R.ux * side;
    const st = list[0], off = Math.hypot(st.x - st.cx, st.y - st.cy) || R.w / 2 + 1.2;
    const dx = -ny, dy = nx, rx = dy, ry = -dx;
    // (The old ring in its own frame, u along travel, v out from the road, set down again in the new one.)
    const ring = [];
    for (let k = 0; k < st.ring.length; k += 2) {
      const ox = st.ring[k] - st.x, oy = st.ring[k + 1] - st.y, u = ox * st.dx + oy * st.dy, v = ox * st.dy - oy * st.dx;
      ring.push(R.x + nx * off + dx * u + rx * v, R.y + ny * off + dy * u + ry * v);
    }
    Object.assign(st, { x: R.x + nx * off, y: R.y + ny * off, cx: R.x, cy: R.y, dx, dy, face: Math.atan2(-ry, -rx), ring });
    for (const other of list.slice(1)) stopList.splice(stopList.indexOf(other), 1);
    log(`[mini] stop fix: ${name} to (${st.x.toFixed(1)},${st.y.toFixed(1)}), ${list.length - 1} taken out`);
  }
}
// (And a way along the pavement behind each shelter, so no house is built against its back wall and the shop doors
// behind it stay open: 公交候车亭 stand at the kerb with the pavement going on behind, R43.)
for (const st of stopList) {
  occ.fill([st.ring], 1, 0.5);
  if (st.island) continue;
  const rx = st.dy, ry = -st.dx, L = 7.2 / 2 + 0.6, D = 1.7 / 2;
  const back = [[-L, D], [L, D], [L, D + 1.6], [-L, D + 1.6]].flatMap(([u, v]) => [st.x + st.dx * u + rx * v, st.y + st.dy * u + ry * v]);
  occ.fill([back], 1, 0.3);
}
const nameIndex = (str) => {
  let i = names.indexOf(str);
  if (i < 0) { i = names.length; names.push(str); }
  return i;
};
const busStops = stopList.flatMap((st) => [
  r1(st.x), r1(st.y), Math.round(st.face * 1000) / 1000, nameIndex(st.name), st.sub ? nameIndex(st.sub) : -1, st.routes.length ? nameIndex(st.routes.join(' ')) : -1,
]);
log(`[mini] bus stops ${stopList.length} (${stopList.filter((st) => st.real).length} real): ${stopList.map((st) => st.name + (st.real ? '*' : '')).join(' ')}`);

const rigid = (x, y, c, cn, th) => {
  const co = Math.cos(th), si = Math.sin(th), dx = x - c[0], dy = y - c[1];
  return [cn[0] + dx * co - dy * si, cn[1] + dx * si + dy * co];
};
const moveFlat = (p, c, cn, th) => {
  const out = [];
  for (let i = 0; i < p.length; i += 2) { const [x, y] = rigid(p[i], p[i + 1], c, cn, th); out.push(r1(x), r1(y)); }
  return out;
};

/** Kept OSM buildings as output records, plus rings for the streetscape. */
const outBuildings = [];
/** Houses as oriented boxes: [cx, cy, ang, hl, hw, h]. */
const outHouses = [];
const place = (b, p, hl, extra) => outBuildings.push({ ...b, p, ...(hl ? { hl } : {}), ...extra });

// Patch buildings shrink with their patch, the station follows the warp, the rest wait their turn.
const fabric = [];
let station = null;
const r2 = (v) => Math.round(v * 100) / 100;
core.buildings.forEach((b, i) => {
  const c = ringCentre(b.p);
  const P = patchAt(c[0], c[1]);
  if (P) {
    const mv = (p) => {
      const out = [];
      for (let k = 0; k < p.length; k += 2) { const [x, y] = inPatchMap(P, p[k], p[k + 1]); out.push(r1(x), r1(y)); }
      return out;
    };
    const o = {};
    if (b.g) { const [gx, gy] = inPatchMap(P, b.g[0], b.g[1]); o.g = [r1(gx), r1(gy), b.g[2], r2(b.g[3] * P.k), r2(b.g[4] * P.k), b.g[5]]; }
    if (b.pg) { const [gx, gy] = inPatchMap(P, b.pg[0], b.pg[1]); o.pg = [r1(gx), r1(gy), r2(b.pg[2] * P.k), b.pg[3]]; }
    place(b, mv(b.p), b.hl?.map(mv), o);
    return;
  }
  if (nameOf(b.n) === STATION) {
    const p = warpFlat(b.p, true, 10, 0.5);
    station = { ...b, p };
    delete station.hl;
    outBuildings.push(station);
    occ.fill([p], 1, 3);
    return;
  }
  fabric.push({ kind: 'osm', b, c, prio: (b.n != null ? 2 : 0) + (b.s === STYLE.TEMPLE || b.s === STYLE.PAGODA ? 1 : 0) + hash01(i) });
});
for (let i = 0; i + 6 < core.infill.length; i += 7) {
  const [cx, cy, ang, hl, hw, h] = core.infill.slice(i, i + 6);
  const P = patchAt(cx, cy);
  if (P) { const [x, y] = inPatchMap(P, cx, cy); outHouses.push([r1(x), r1(y), ang, r2(hl * P.k), r2(hw * P.k), h]); continue; }
  fabric.push({ kind: 'house', box: [cx, cy, ang, hl, hw, h], prio: hash01(i + 7777777) });
}
const boxRing = (cx, cy, ang, hl, hw) => {
  const c = Math.cos(ang), s = Math.sin(ang), out = [];
  for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) out.push(cx + u * c - v * s, cy + u * s + v * c);
  return out;
};
// The ground of the streets (carriageway, pavement) where no building may stand, as segments with how far
// they reach from the centre line (ISSUES B28).
const fronts = new BoxGrid(20);
/** (Again after a lane is moved: the 现实表's first rows, sweep-plan 第 5 步.) */
const fillFronts = () => {
  fronts.cells.clear();
  for (const r of kept) {
    if (r.k > 3 || r.b || r.u) continue;
    const reach = r.w / 2 + frontOf(r) - 0.2;
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4);
      fronts.add(Math.min(ax, bx) - reach, Math.min(ay, by) - reach, Math.max(ax, bx) + reach, Math.max(ay, by) + reach, { ax, ay, bx, by, reach, r });
    }
  }
};
fillFronts();
/** How far the ring reaches into a street's ground at most, and the way out of it there (a unit vector). */
const intrusion = (p) => {
  let worst = { d: 0, ux: 0, uy: 0 };
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, L = Math.hypot(p[2 * j] - p[2 * i], p[2 * j + 1] - p[2 * i + 1]), steps = Math.max(1, Math.ceil(L / 0.5));
    for (let k = 0; k < steps; k++) {
      const x = p[2 * i] + ((p[2 * j] - p[2 * i]) * k) / steps, y = p[2 * i + 1] + ((p[2 * j + 1] - p[2 * i + 1]) * k) / steps;
      for (const sg of fronts.near(x, y, 0)) {
        const [cx, cy, d] = closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by);
        if (sg.reach - d > worst.d) worst = { d: sg.reach - d, ux: (x - cx) / (d || 1), uy: (y - cy) / (d || 1), r: sg.r };
      }
    }
  }
  return worst;
};
const STREET_TOL = 0.3;
// Patch buildings were placed without checks, and the patch shrinks while the streets through it don't:
// the unnamed ones standing on a street or its pavement are dropped; the named halls and gates are
// moved straight back off it, to the back of the pavement (B28: 狮子林 on 潘儒巷, 文庙 on 人民路).
{
  const TOL = STREET_TOL, MAX_MOVE = 4.5;
  let dropped = 0, moved = 0;
  const stuck = [];
  for (let i = outBuildings.length - 1; i >= 0; i--) {
    const b = outBuildings[i];
    if (b === station) continue;
    let hit = intrusion(b.p);
    if (hit.d <= TOL) continue;
    // (A museum's wings step back too, as one with its named halls: 苏州博物馆's corner on 齐门路, ISSUES R42.)
    const wing = b.s === STYLE.MUSEUM;
    if (b.n == null && !wing && b.s !== STYLE.PAGODA && b.s !== STYLE.TEMPLE) { outBuildings.splice(i, 1); dropped++; continue; }
    // A named one steps back, a few times over (a corner can stand on two streets).
    let tx = 0, ty = 0;
    for (let round = 0; round < 4 && hit.d > 0.05; round++) {
      tx += hit.ux * (hit.d + 0.05); ty += hit.uy * (hit.d + 0.05);
      hit = intrusion(b.p.map((v, k) => v + (k % 2 ? ty : tx)));
    }
    if ((Math.hypot(tx, ty) > MAX_MOVE || hit.d > TOL) && b.n == null && wing) { outBuildings.splice(i, 1); dropped++; continue; }
    if (Math.hypot(tx, ty) > MAX_MOVE || hit.d > TOL) { stuck.push(`${nameOf(b.n) || '塔寺'} ${hit.d.toFixed(1)} m`); continue; }
    b.p = b.p.map((v, k) => r1(v + (k % 2 ? ty : tx)));
    if (b.hl) b.hl = b.hl.map((h) => h.map((v, k) => r1(v + (k % 2 ? ty : tx))));
    if (b.g) b.g = [r1(b.g[0] + tx), r1(b.g[1] + ty), ...b.g.slice(2)];
    if (b.pg) b.pg = [r1(b.pg[0] + tx), r1(b.pg[1] + ty), ...b.pg.slice(2)];
    moved++;
  }
  for (let i = outHouses.length - 1; i >= 0; i--) {
    const [cx, cy, ang, hl, hw] = outHouses[i];
    if (intrusion(boxRing(cx, cy, ang, hl, hw)).d > TOL) { outHouses.splice(i, 1); dropped++; }
  }
  log(`[mini] patch buildings on a street or its pavement: ${dropped} dropped, ${moved} named ones moved back${stuck.length ? `, left where they were: ${stuck.join('、')}` : ''}`);
}
// 北寺塔 (B152): the patch shrinks the temple about 0.67 while 人民路 keeps its width, and the pagoda had come within
// 3.7 m of the pavement's back (real 12 m, 百度全景 2022-09: the yellow wall on the pavement, the pagoda far behind it
// among the trees). It moves on its own straight away from 人民路 until 6.6 m clear, by 4 m at most, nothing else in its way.
{
  const pb = outBuildings.find((b) => b.s === STYLE.PAGODA && nameOf(b.n) === '北寺塔');
  const segs = kept.filter((r) => nameOf(r.n) === '人民路' && !r.b && !r.u && r.k <= 3).flatMap((r) => {
    const out = [], reach = r.w / 2 + frontOf(r);
    for (let j = 0; j + 3 < r.p.length; j += 2) out.push([...r.p.slice(j, j + 4), reach]);
    return out;
  });
  const gap = (p) => {
    let best = { g: Infinity, ux: 0, uy: 0 };
    for (let i = 0; i + 1 < p.length; i += 2) for (const [ax, ay, bx, by, reach] of segs) {
      const [cx, cy, d] = closestOnSegment(p[i], p[i + 1], ax, ay, bx, by);
      if (d - reach < best.g) best = { g: d - reach, ux: (p[i] - cx) / (d || 1), uy: (p[i + 1] - cy) / (d || 1) };
    }
    return best;
  };
  if (pb && segs.length) {
    const g0 = gap(pb.p), want = 6.6;
    let moved = 0;
    if (g0.g < want) for (let d = Math.min(4, want - g0.g + 0.05); d >= 2; d -= 0.5) {
      const tx = g0.ux * d, ty = g0.uy * d, ring = pb.p.map((v, k) => r1(v + (k % 2 ? ty : tx))), R = unflat(ring);
      if (intrusion(ring).d > STREET_TOL || outBuildings.some((o) => o !== pb && ringsOverlap(R, unflat(o.p)))) continue;
      pb.p = ring;
      if (pb.hl) pb.hl = pb.hl.map((h) => h.map((v, k) => r1(v + (k % 2 ? ty : tx))));
      if (pb.g) pb.g = [r1(pb.g[0] + tx), r1(pb.g[1] + ty), ...pb.g.slice(2)];
      if (pb.pg) pb.pg = [r1(pb.pg[0] + tx), r1(pb.pg[1] + ty), ...pb.pg.slice(2)];
      for (let i = outHouses.length - 1; i >= 0; i--) if (ringsOverlap(R, unflat(boxRing(...outHouses[i].slice(0, 5))))) outHouses.splice(i, 1);
      moved = d;
      break;
    }
    log(`[mini] 北寺塔离人民路人行道后沿 ${g0.g.toFixed(1)} m${moved ? `，往后挪 ${moved.toFixed(1)} m 到 ${gap(pb.p).g.toFixed(1)} m` : g0.g < want ? '，挪不动' : ''}`);
  }
}
// Mark the rest so nothing overlaps them.
for (const b of outBuildings) occ.fill([b.p], 1, 0.8);
for (const [cx, cy, ang, hl, hw] of outHouses) occ.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.8);

lap('相门');
// ---------- 相门: the city wall and its gate tower ----------
// North of 干将东路 the city wall stands again along the moat (rebuilt in
// 2012): grey brick, crenellated, about 8 m high, and near its south end
// the gate tower of 相门, two storeys under double eaves, over an arched
// gateway through the wall. Its centre line in the real city runs from the
// wall museum by 干将东路 past the tower to where OSM's wall ends; the moat
// lies to the right of it (east).
const XIANGMEN = { name: '相门', line: [[1529, 192], [1520, 234], [1466, 486]], tower: [1520, 234], half: 5.5, base: [15, 8] };
const cityWalls = [], cityGates = [];
/** How far a city wall's foot reaches from its line (as CITY_WALL.foot in src/world/landmarkGates.ts). */
const CITY_WALL_FOOT = 5.4;
/** Ground kept clear for 相门's wall and tower and for 苏州大学's gate and forecourt. */
const gateGround = new Raster(gridBounds, 0.5);
/** (The same, by a name the blocks that keep their own gateGround list can reach: the scenic gates', B126.) */
const gateRaster = gateGround;
/** The scenic gates' own ground (SCENIC_GATES), where a 现实表 row's low wall stops (B152). */
const scenicGround = new Raster(gridBounds, 0.5);
// 观前公园 south of 开明大戏院 (B152): set by the 北局 block, planted with the landmarks, kept clear of the quarters.
const kaimingPark = [], kaimingQuad = [], kaimingFix = [];
// 园林路 / 白塔东路 corner (B152): where the roof pavilion goes, set by the 狮林 block.
const cornerPavilion = [];
/** Garden halls whose back wall is a 现实表 楼 row's street front (B152), for the log. */
const gardenFronts = [];
{
  const pts = [];
  const L0 = XIANGMEN.line;
  for (let i = 0; i + 1 < L0.length; i++) {
    const [ax, ay] = L0[i], [bx, by] = L0[i + 1], L = Math.hypot(bx - ax, by - ay), n = Math.ceil(L / 6);
    for (let k = 0; k < n; k++) pts.push(warp(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n));
  }
  pts.push(warp(...L0[L0.length - 1]));
  const keep = pts.map((_, i) => i === 0 || i === pts.length - 1);
  thin(pts, keep, 0, pts.length - 1, 0.3);
  const line = [];
  pts.forEach((q, i) => { if (keep[i]) line.push(r1(q[0]), r1(q[1])); });
  // The tower: where the line passes the real tower, turned along the wall.
  const [tx0, ty0] = warp(...XIANGMEN.tower);
  let bt = null;
  for (let j = 0; j + 3 < line.length; j += 2) {
    const q = closestOnSegment(tx0, ty0, line[j], line[j + 1], line[j + 2], line[j + 3]);
    if (!bt || q[2] < bt.d) bt = { x: q[0], y: q[1], d: q[2], ang: Math.atan2(line[j + 3] - line[j + 1], line[j + 2] - line[j]) };
  }
  cityWalls.push(line);
  gateGround.strokeLine(line, XIANGMEN.half + 0.5);
  const [bl, bw] = XIANGMEN.base;
  const towerRing = boxRing(bt.x, bt.y, bt.ang, bl, bw);
  gateGround.fill([towerRing], 1, 0.5);
  occ.strokeLine(line, XIANGMEN.half + 0.5);
  occ.fill([towerRing], 1, 0.5);
  let n = names.indexOf(XIANGMEN.name);
  if (n < 0) { n = names.length; names.push(XIANGMEN.name); }
  cityGates.push(r1(bt.x), r1(bt.y), Math.round(bt.ang * 1000) / 1000, n);
  // Whatever the patch put where the wall stands (the gate's old footprint among them) gives way.
  let cleared = 0;
  for (let i = outBuildings.length - 1; i >= 0; i--) {
    const b = outBuildings[i];
    if (b.n != null || !gateGround.hits([b.p])) continue;
    outBuildings.splice(i, 1);
    cleared++;
  }
  for (let i = outHouses.length - 1; i >= 0; i--) {
    const [cx, cy, ang, hl, hw] = outHouses[i];
    if (gateGround.hits([boxRing(cx, cy, ang, hl, hw)])) { outHouses.splice(i, 1); cleared++; }
  }
  log(`[mini] 相门: ${Math.round(line.reduce((s, _, i) => (i % 2 === 0 && i + 3 < line.length ? s + Math.hypot(line[i + 2] - line[i], line[i + 3] - line[i + 1]) : s), 0))} m of wall, gate tower at ${r1(bt.x)},${r1(bt.y)} (${bt.d.toFixed(1)} m off the line), ${cleared} buildings cleared`);
}

lap('阊门');
// ---------- 阊门: the gate across 西中市 ----------
// Rebuilt in 2006 (百度全景 2022, ISSUES B28): a base of grey brick on granite courses with three arched
// gateways, the middle one for 西中市's traffic, the side ones for people and bikes, and on it a gate tower
// like 相门's. North of it the wall runs on a little way along the moat, under ivy. OSM has the tower's
// footprint as a building standing across the street; the gate takes its place, its middle gateway on
// the street's centre line and its outer face (the frame's -w) to the moat.
// 金门 (1931, 百度全景 2022-09, ISSUES B39) the same way across 金门路: a big arch for the street, a small one either
// side for people, grey stone under ivy, no tower; the wall runs on a little way beside it.
const STREET_GATES = [
  // (阊门's wall north along the moat comes from OSM with the others, below.)
  { name: '阊门', street: '西中市', half: 17, depth: 7, wall: 0 },
  { name: '金门', street: '金门路', half: 13, depth: 5, wall: 15 },
];
for (const CHANGMEN of STREET_GATES) {
  const bi = outBuildings.findIndex((b) => nameOf(b.n) === CHANGMEN.name);
  // (金门's footprint stood across the street and was dropped with the other buildings on streets: the real one, carried over.)
  const real = bi < 0 && core.buildings.find((b) => core.names[b.n] === CHANGMEN.name);
  if (bi >= 0 || real) {
    const [cx, cy] = bi >= 0 ? ringCentre(outBuildings[bi].p) : warp(...ringCentre(real.p));
    // The street's nearest point and its heading there, into the town (away from the moat, east).
    let best = null;
    for (const r of kept) {
      if (nameOf(r.n) !== CHANGMEN.street) continue;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const q = closestOnSegment(cx, cy, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3]);
        if (!best || q[2] < best.d) best = { x: q[0], y: q[1], d: q[2], tx: r.p[j + 2] - r.p[j], ty: r.p[j + 3] - r.p[j + 1] };
      }
    }
    const tl = Math.hypot(best.tx, best.ty), sgn = best.tx >= 0 ? 1 : -1;
    let wx = (sgn * best.tx) / tl, wy = (sgn * best.ty) / tl;
    // A side street meeting 西中市 just inside the gate (阊门横街, a few metres in from the base in reality):
    // the gate steps out along the street until its inner face clears it by a metre.
    for (const r of kept) {
      if (nameOf(r.n) === CHANGMEN.street || r.k > 3) continue;
      for (const j of [0, r.p.length - 2]) {
        const along = (r.p[j] - best.x) * wx + (r.p[j + 1] - best.y) * wy;
        if (Math.hypot(r.p[j] - best.x, r.p[j + 1] - best.y) > 15 || along < 0) continue;
        const step = Math.min(0, along - r.w / 2 - 1 - CHANGMEN.depth);
        best.x += wx * step; best.y += wy * step;
      }
    }
    // Square to the street as it runs through the base (it bends a little there): w from where the street
    // is at the outer face to where it is at the inner one, the gate centred between them.
    const onStreet = (x, y) => {
      let q = null;
      for (const r of kept) {
        if (nameOf(r.n) !== CHANGMEN.street) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const c = closestOnSegment(x, y, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3]);
          if (!q || c[2] < q[2]) q = c;
        }
      }
      return q;
    };
    const pa = onStreet(best.x - wx * CHANGMEN.depth, best.y - wy * CHANGMEN.depth);
    const pb = onStreet(best.x + wx * CHANGMEN.depth, best.y + wy * CHANGMEN.depth);
    const dl = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
    wx = (pb[0] - pa[0]) / dl; wy = (pb[1] - pa[1]) / dl;
    best.x = (pa[0] + pb[0]) / 2; best.y = (pa[1] + pb[1]) / 2;
    // Along the gate (u) is w turned clockwise, so w, its left, points into the town.
    const ux = wy, uy = -wx, ang = Math.atan2(uy, ux);
    if (bi >= 0) outBuildings.splice(bi, 1);
    const base = boxRing(best.x, best.y, ang, CHANGMEN.half, CHANGMEN.depth);
    gateGround.fill([base], 1, 0.5);
    occ.fill([base], 1, 0.5);
    let n = names.indexOf(CHANGMEN.name);
    if (n < 0) { n = names.length; names.push(CHANGMEN.name); }
    cityGates.push(r1(best.x), r1(best.y), Math.round(ang * 1000) / 1000, n);
    // The wall north of the gate, drawn along +u (the walls keep the moat on their right, -w).
    const nu = uy >= 0 ? 1 : -1;
    // (Starting a little inside the base, so the wall's end face hides in it.)
    const end = [best.x + ux * nu * (CHANGMEN.half - 0.3), best.y + uy * nu * (CHANGMEN.half - 0.3)];
    const far = [end[0] + ux * nu * CHANGMEN.wall, end[1] + uy * nu * CHANGMEN.wall];
    const line = nu > 0 ? [...end, ...far] : [...far, ...end];
    if (CHANGMEN.wall) {
      cityWalls.push(line.map(r1));
      gateGround.strokeLine(line, XIANGMEN.half + 0.5);
      occ.strokeLine(line, XIANGMEN.half + 0.5);
    }
    let cleared = 0;
    for (let i = outBuildings.length - 1; i >= 0; i--) {
      if (outBuildings[i].n != null || !gateGround.hits([outBuildings[i].p])) continue;
      outBuildings.splice(i, 1);
      cleared++;
    }
    for (let i = outHouses.length - 1; i >= 0; i--) {
      const [hx, hy, ha, hl, hw] = outHouses[i];
      if (gateGround.hits([boxRing(hx, hy, ha, hl, hw)])) { outHouses.splice(i, 1); cleared++; }
    }
    log(`[mini] ${CHANGMEN.name}: gate across ${CHANGMEN.street} at ${r1(best.x)},${r1(best.y)} (${best.d.toFixed(1)} m from the old footprint's centre), ${CHANGMEN.wall} m of wall north (from OSM if 0), ${cleared} buildings cleared`);
  } else log(`[mini] ${CHANGMEN.name}: no building of that name`);
}

// 平门 (rebuilt 2012) and 胥门 (Ming, the old wall either side) stand on the wall's line beside the streets, not
// across them (百度全景 2017-2020, ISSUES B39): 平门 three arches under a two-storey tower like 相门's, a long stretch
// of wall along 平四路; 胥门 one arch through a stretch of old wall, no tower. Each from OSM's footprint in the
// real town, turned along its long side; whatever the patch or the infill put there gives way.
// Their walls either side come from OSM with the others (below); `wall` here is just the base's ground.
const WALL_GATES = [
  { name: '平门', wall: [15, 15] },
  { name: '胥门', wall: [7, 7] },
];
for (const G of WALL_GATES) {
  const real = core.buildings.find((b) => core.names[b.n] === G.name);
  if (!real) { log(`[mini] ${G.name}: no building of that name`); continue; }
  // The footprint's long axis, through the warp.
  let la = 0, ll = 0;
  for (let k = 0; k + 3 < real.p.length; k += 2) {
    const l = Math.hypot(real.p[k + 2] - real.p[k], real.p[k + 3] - real.p[k + 1]);
    if (l > ll) { ll = l; la = Math.atan2(real.p[k + 3] - real.p[k + 1], real.p[k + 2] - real.p[k]); }
  }
  const [rx, ry] = ringCentre(real.p);
  const [cx, cy] = warp(rx, ry), [ex, ey] = warp(rx + Math.cos(la) * 20, ry + Math.sin(la) * 20);
  const ang = Math.atan2(ey - cy, ex - cx), ux = Math.cos(ang), uy = Math.sin(ang);
  const line = [cx - ux * G.wall[0], cy - uy * G.wall[0], cx + ux * G.wall[1], cy + uy * G.wall[1]].map(r1);
  gateGround.strokeLine(line, XIANGMEN.half + 0.5);
  occ.strokeLine(line, XIANGMEN.half + 0.5);
  let n = names.indexOf(G.name);
  if (n < 0) { n = names.length; names.push(G.name); }
  cityGates.push(r1(cx), r1(cy), Math.round(ang * 1000) / 1000, n);
  let cleared = 0;
  for (let i = outBuildings.length - 1; i >= 0; i--) {
    const b = outBuildings[i];
    if (!(nameOf(b.n) === G.name || (b.n == null && gateGround.hits([b.p])))) continue;
    outBuildings.splice(i, 1);
    cleared++;
  }
  for (let i = outHouses.length - 1; i >= 0; i--) {
    const [hx, hy, ha, hl, hw] = outHouses[i];
    if (gateGround.hits([boxRing(hx, hy, ha, hl, hw)])) { outHouses.splice(i, 1); cleared++; }
  }
  log(`[mini] ${G.name}: gate on the wall at ${r1(cx)},${r1(cy)}, ${cleared} buildings cleared`);
}

// 盘门 (ISSUES B56): no panorama inside the scenic area; the satellite and OSM's wall outlines, and zh.wikipedia: the
// land gate faces east 10° south, two gates, inner and outer, with a square barbican (瓮城, 180 m round) between
// them; the water gate south of it, two gates 24 m apart, the two in an L. In the compact map the paths through
// the scenic area set where the walls open: the outer land gate (with the tower) on the barbican's east side where
// the path from the square comes in, the inner one on its north side, the water gates across the canal west and
// south of it. Pieces placed from the real gate building's spot through the warp; each a wall base (landmarkGates.ts
// BASES) [name, dx, dy, angle] from it. The long wall east along the inner canal is left out: OSM's footpaths run
// on its top, which the game can't walk.
const PANMEN = [
  ['盘门', 2.3, 3.6, Math.PI / 2],
  ['盘门瓮城北', -11.7, 11.6, Math.PI],
  ['盘门瓮城西', -19.7, 3.6, -Math.PI / 2],
  ['盘门瓮城南', -11.7, -4.4, 0],
  ['盘门水门外', -27.7, -12.4, -Math.PI / 2],
  ['盘门水门内', -11.7, -15.4, -Math.PI / 2],
];
/** Each piece's half length and half depth (landmarkGates.ts BASES), for clearing the ground. */
const PANMEN_SIZE = { 盘门: [11, 3], 盘门瓮城北: [11, 3], 盘门瓮城西: [11, 3], 盘门瓮城南: [11, 3], 盘门水门外: [8, 3], 盘门水门内: [8, 3] };
{
  const real = core.buildings.find((b) => core.names[b.n] === '盘门');
  if (!real) log('[mini] 盘门: no building of that name');
  else {
    const [ax, ay] = warp(...ringCentre(real.p));
    const ground = new Raster(gridBounds, 0.5);
    for (const [name, dx, dy, ang] of PANMEN) {
      const [hl, hw] = PANMEN_SIZE[name], x = ax + dx, y = ay + dy;
      ground.fill([boxRing(x, y, ang, hl + 0.5, hw + 0.5)], 1, 0.5);
      // (The street trees and lamps keep off it, as off the other gates.)
      gateGround.fill([boxRing(x, y, ang, hl + 0.5, hw + 0.5)], 1, 0.5);
      occ.fill([boxRing(x, y, ang, hl, hw)], 1, 0.5);
      let n = names.indexOf(name);
      if (n < 0) { n = names.length; names.push(name); }
      cityGates.push(r1(x), r1(y), Math.round(ang * 1000) / 1000, n);
    }
    // The barbican's courtyard is bare sand in the satellite: no trees in it either.
    gateGround.fill([boxRing(ax - 8.7, ay + 3.6, 0, 9, 7)], 1, 0.5);
    // Nor in front of the outer gate, where the way comes in from the square.
    gateGround.fill([boxRing(ax + 13, ay - 0.9, 0, 5, 3.5)], 1, 0.5);
    ground.fill([boxRing(ax - 8.7, ay + 3.6, 0, 9, 7)], 1, 0.5);
    // (Marked, and taken out once everything is numbered, as 仁恒仓街's: taking them out of the middle of the
    // lists now would renumber the town after them and move every parked car, B52.)
    let cleared = 0;
    for (const b of outBuildings) if (nameOf(b.n) === '盘门' || (b.n == null && ground.hits([b.p]))) { b.gone = true; cleared++; }
    for (const h of outHouses) if (ground.hits([boxRing(h[0], h[1], h[2], h[3], h[4])])) { h.gone = true; cleared++; }
    log(`[mini] 盘门: barbican and water gates round ${r1(ax)},${r1(ay)}, ${cleared} buildings cleared`);
  }
}

lap('the rest of the city walls, from OSM');
// ---------- the rest of the city walls, from OSM (ISSUES B75) ----------
// What still stands of the walls, as OSM draws it (barrier=city_wall, each checked on the satellite): north of 阊门
// along the moat; 胥门 either side of the gate; 平门 west and round the corner, and a little way east; north of 娄门,
// whose gate tower stands at its south end (百度全景 2019-04 from 娄门桥); the long stretch west of 齐门 with its
// bastions (马面); east from 盘门's barbican along the inner canal; the south-east corner. Each is its outline's centre
// line through the warp, carried through its gate's base, and cut where it would stand on a street. People climb
// them by stairs (马道) against the town side (WALL_STAIR, as STAIR in src/world/ramparts.ts).
const OSM_WALLS = [
  { name: '阊门', ways: [783426392], gate: '阊门' },
  { name: '胥门', ways: [802089957, 802089956], gate: '胥门' },
  { name: '平门', ways: [1145006308], gate: '平门' },
  { name: '娄门', ways: [1145006306], gate: '娄门', newGate: 15 },
  { name: '齐门西', ways: [1145006307] },
  { name: '盘门', ways: [454323098], barbican: true },
  { name: '东南城角', ways: [1145006305] },
];
/** Half lengths of the gate bases the walls run through (as in src/world/ramparts.ts BASES; 娄门 like 相门). */
const GATE_HALF = { 阊门: 17, 金门: 13, 平门: 15, 胥门: 7, 娄门: 15, 相门: 15 };
/** The stairs up: a landing level with the walkway, a flight down along the wall, its width out from the wall's foot. */
const WALL_STAIR = { landing: 2.4, run: 15, width: 2.6 };
/** All the city walls' feet, the gates' bases and the stairs: no building stands on them (checked again at the end). */
const wallGround = new Raster(gridBounds, 0.5);
const cityWallStairs = [];
/** The stairs' centre lines, which shop doors keep clear of as of the walls. */
const wallStairLines = [];
{
  const projectLonLat = ({ lat, lon }) => [(lon - lon0) * M_LON, (lat - lat0) * M_LAT];
  const gateOf = (name) => {
    for (let i = 0; i + 3 < cityGates.length; i += 4) if (names[cityGates[i + 3]] === name) return { x: cityGates[i], y: cityGates[i + 1], ang: cityGates[i + 2] };
    return null;
  };
  const lineLength = (pts) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
  // Where the wall must not stand: a street's ground (carriageway and pavement), as the houses keep off it.
  const onStreet = (x, y, pad) => {
    for (const sg of fronts.near(x, y, pad)) if (closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.reach + pad) return sg.r;
    return null;
  };
  const wet = new Raster(gridBounds, 1);
  for (const w of waterPolys) wet.fill([w.p, ...(w.hl ?? [])], 1, 0);
  for (const l of waterLines) wet.strokeLine(l.p, l.w / 2);
  /** The line carried through a gate's base: the points inside it dropped, the base's ends put in instead. */
  const throughGate = (pts, g, half) => {
    const ux = Math.cos(g.ang), uy = Math.sin(g.ang);
    const u = (p) => (p[0] - g.x) * ux + (p[1] - g.y) * uy, w = (p) => -(p[0] - g.x) * uy + (p[1] - g.y) * ux;
    let k = 0;
    pts.forEach((p, i) => { if (Math.hypot(p[0] - g.x, p[1] - g.y) < Math.hypot(pts[k][0] - g.x, pts[k][1] - g.y)) k = i; });
    const off = (p) => Math.abs(u(p)) > half + 3 || Math.abs(w(p)) > 18;
    const pre = pts.slice(0, k + 1).filter(off), post = pts.slice(k).filter(off);
    const end = (p, inset = 0) => { const sg = Math.sign(u(p)) || 1; return [g.x + ux * sg * (half - inset), g.y + uy * sg * (half - inset)]; };
    if (pre.length && post.length) return [...pre, end(pre.at(-1)), end(post[0]), ...post];
    // At one end of the wall: it starts just inside the base, its end face hidden in it.
    if (post.length) return [end(post[0], 0.3), ...post];
    if (pre.length) return [...pre, end(pre.at(-1), 0.3)];
    return [];
  };
  // Where streets end: a lane whose end is near the wall gets shortened rather than the wall cut.
  const degree = new Map();
  for (const r of kept) for (const j of [0, r.p.length - 2]) { const key = vkey(r.p[j], r.p[j + 1]); degree.set(key, (degree.get(key) ?? 0) + 1); }
  const deadEnds = (r) => [0, r.p.length - 2].filter((j) => degree.get(vkey(r.p[j], r.p[j + 1])) === 1);
  const deadEndNear = (r, x, y) => r.k >= 2 && deadEnds(r).some((j) => Math.hypot(r.p[j] - x, r.p[j + 1] - y) < r.w / 2 + CITY_WALL_FOOT + 25);
  const trims = new Set();
  const trimToWall = (r, line, name) => {
    const clear = (x, y) => {
      let d = Infinity;
      for (let i = 0; i + 1 < line.length; i++) d = Math.min(d, closestOnSegment(x, y, line[i][0], line[i][1], line[i + 1][0], line[i + 1][1])[2]);
      return d >= r.w / 2 + CITY_WALL_FOOT + 2;
    };
    const before = lineLength(unflat(r.p));
    for (const j of deadEnds(r)) {
      // Walk in from that end to the first point clear of the wall, and end the lane there.
      let pts = unflat(r.p);
      if (j) pts.reverse();
      let cutAt = null;
      for (let i = 0; i + 1 < pts.length && !cutAt; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
        for (let k = 0; k <= n; k++) {
          const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n;
          if (clear(x, y)) { cutAt = { i, x: r1(x), y: r1(y) }; break; }
        }
      }
      if (!cutAt) continue;
      pts = [[cutAt.x, cutAt.y], ...pts.slice(cutAt.i + 1)];
      if (j) pts.reverse();
      r.p = pts.flat();
    }
    log(`[mini] city wall ${name}: ${nameOf(r.n) || '无名'} stops short of it, ${(before - lineLength(unflat(r.p))).toFixed(1)} m off its end`);
  };
  /** No points closer than 2 m (the easing off streets leaves some), and no short hook at either end. */
  const tidyWall = (run) => {
    const out = [];
    run.forEach((p, i) => {
      if (out.length && i < run.length - 1 && Math.hypot(p[0] - out.at(-1)[0], p[1] - out.at(-1)[1]) < 2) return;
      if (out.length > 1 && i === run.length - 1 && Math.hypot(p[0] - out.at(-1)[0], p[1] - out.at(-1)[1]) < 2) out.pop();
      out.push(p);
    });
    const turn = (a, b, c) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
      return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1))));
    };
    const hook = (a, b, c) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), k = turn(a, b, c); return (l < 3 && k > 0.15) || (l < 8 && k > 0.35); };
    while (out.length > 2 && hook(out[0], out[1], out[2])) out.shift();
    while (out.length > 2 && hook(out.at(-1), out.at(-2), out.at(-3))) out.pop();
    return out;
  };
  const pieces = [];
  for (const Wl of OSM_WALLS) {
    const full = joinedCentre(raw, Wl.ways, projectLonLat);
    if (!full) { log(`[mini] city wall ${Wl.name}: not in the OSM data`); continue; }
    let pts = full.map(([x, y]) => warp(x, y));
    {
      // Straightened: the outline's bastions and the warp's ripples would set the centre line wobbling.
      const keep = pts.map((_, i) => i === 0 || i === pts.length - 1);
      thin(pts, keep, 0, pts.length - 1, 1.2);
      pts = pts.filter((_, i) => keep[i]);
      // A short hook at an end, where the outline's tip pulled the line off sideways, goes.
      const turn = (a, b, c) => {
        const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
        return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1))));
      };
      while (pts.length > 2 && Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) < 8 && turn(pts[0], pts[1], pts[2]) > 0.6) pts.shift();
      while (pts.length > 2 && Math.hypot(pts.at(-1)[0] - pts.at(-2)[0], pts.at(-1)[1] - pts.at(-2)[1]) < 8 && turn(pts.at(-3), pts.at(-2), pts.at(-1)) > 0.6) pts.pop();
    }
    let g = Wl.gate ? gateOf(Wl.gate) : null;
    if (Wl.newGate) {
      // A gate tower over the wall's end (娄门): its base along the line, from the end.
      if (pts[0][1] > pts.at(-1)[1]) pts.reverse();
      let s = 0, i = 1;
      while (i < pts.length - 1 && s + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) < Wl.newGate) { s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); i++; }
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i], t = (Wl.newGate - s) / (Math.hypot(bx - ax, by - ay) || 1);
      const ang = Math.atan2(by - ay, bx - ax);
      g = { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, ang };
      cityGates.push(r1(g.x), r1(g.y), Math.round(ang * 1000) / 1000, nameIndex(Wl.gate));
      const base = boxRing(g.x, g.y, ang, GATE_HALF[Wl.gate], CITY_WALL_FOOT + 3);
      gateGround.fill([base], 1, 0.5);
      occ.fill([base], 1, 0.5);
    }
    if (g) pts = throughGate(pts, g, GATE_HALF[Wl.gate]);
    if (Wl.barbican) {
      // 盘门: the wall leaves the barbican's north-east corner (the outer gate's base, 盘门 in PANMEN) going east;
      // the outline's own corner pieces round the barbican are left to PANMEN's.
      const pg = gateOf('盘门');
      if (pg) {
        if (pts[0][0] < pts.at(-1)[0]) pts.reverse();
        pts = pts.filter((p) => p[0] > pg.x + 20);
        // (In the strip of the outer gate's base north of its tower, where the barbican's north wall meets it.)
        pts.push([pg.x + 6.2, pg.y + 10]);
      }
    }
    // Cut where it would stand on a street (not inside a gate's base, which the street goes through).
    const inBase = (x, y) => {
      for (let i = 0; i + 3 < cityGates.length; i += 4) {
        const h = GATE_HALF[names[cityGates[i + 3]]];
        if (!h) continue;
        const a = cityGates[i + 2], dx = x - cityGates[i], dy = y - cityGates[i + 1];
        if (Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) < h && Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) < 12) return true;
      }
      return false;
    };
    const runs = [];
    let cur = [];
    const cuts = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1], L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L));
      for (let k = i ? 1 : 0; k <= n; k++) {
        let x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n;
        if (!inBase(x, y)) {
          // Squeezed by the warp against a street running alongside (齐门西): eased off it, a few metres at most.
          for (let it = 0; it < 3; it++) {
            let worst = null;
            for (const sg of fronts.near(x, y, CITY_WALL_FOOT + 0.3)) {
              const [cx, cy, d] = closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by), over = sg.reach + CITY_WALL_FOOT + 0.3 - d;
              if (over > 0 && (!worst || over > worst.over)) worst = { over, ux: (x - cx) / (d || 1), uy: (y - cy) / (d || 1) };
            }
            if (!worst || worst.over > 3.5) break;
            x += worst.ux * (worst.over + 0.1); y += worst.uy * (worst.over + 0.1);
          }
        }
        const st = !inBase(x, y) && onStreet(x, y, CITY_WALL_FOOT + 0.3);
        // A lane that just runs up to the wall stops short of it instead (the wall goes on, as it does).
        if (st && deadEndNear(st, x, y)) { trims.add(st); if (k === 0 || k === n || k % 4 === 0) cur.push([x, y]); continue; }
        if (st) { if (cur.length) { runs.push(cur); cuts.push(`${nameOf(st.n) || '无名'} k${st.k} (${r1(x)},${r1(y)})`); } cur = []; continue; }
        // (Keeping the line's own corners, and a point every few metres between them.)
        if (k === 0 || k === n || k % 4 === 0) cur.push([x, y]);
      }
    }
    if (cur.length) runs.push(cur);
    for (const r of trims) trimToWall(r, pts, Wl.name);
    trims.clear();
    for (let run of runs) {
      run = tidyWall(run);
      const L = lineLength(run);
      if (L < 12) { if (L > 0) log(`[mini] city wall ${Wl.name}: ${L.toFixed(0)} m left between streets, dropped`); continue; }
      const flat = [];
      run.forEach(([x, y], i) => {
        if (i && i < run.length - 1) {
          // Thin out points in a straight line.
          const [px, py] = run[i - 1], [nx, ny] = run[i + 1];
          if (Math.abs((nx - px) * (py - y) - (px - x) * (ny - py)) / (Math.hypot(nx - px, ny - py) || 1) < 0.15 && Math.hypot(x - px, y - py) < 8) return;
        }
        flat.push(r1(x), r1(y));
      });
      pieces.push({ name: Wl.name, line: flat, length: L });
    }
    log(`[mini] city wall ${Wl.name}: ${lineLength(pts).toFixed(0)} m from OSM, ${runs.length} piece(s)${cuts.length ? `, cut at ${cuts.join(', ')}` : ''}`);
  }

  // Clear their ground: the buildings and houses on it go (named ones are reported), the footpaths on it end at it.
  const ground = new Raster(gridBounds, 0.5);
  for (const pc of pieces) {
    ground.strokeLine(pc.line, CITY_WALL_FOOT + 0.3);
    gateGround.strokeLine(pc.line, XIANGMEN.half + 0.5);
    occ.strokeLine(pc.line, XIANGMEN.half + 0.5);
  }
  let cleared = 0;
  const named = [];
  for (const b of outBuildings) if (!b.gone && ground.hits([b.p])) { b.gone = true; cleared++; if (b.n != null) named.push(nameOf(b.n)); }
  for (const h of outHouses) if (!h.gone && ground.hits([boxRing(h[0], h[1], h[2], h[3], h[4])])) { h.gone = true; cleared++; }
  let paths = 0;
  for (let ri = kept.length - 1; ri >= 0; ri--) {
    const r = kept[ri];
    if (r.k < 4 || r.b) continue;
    const parts = [];
    let cur = [], last = null, cut = false;
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4), n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
      for (let k = j ? 1 : 0; k <= n; k++) {
        const x = r1(ax + ((bx - ax) * k) / n), y = r1(ay + ((by - ay) * k) / n);
        if (ground.get(x, y)) {
          // The path stops at the wall's foot.
          cut = true;
          if (last && cur.length && (cur.at(-2) !== last[0] || cur.at(-1) !== last[1])) cur.push(...last);
          if (cur.length >= 4) parts.push(cur);
          cur = [];
          last = null;
          continue;
        }
        if (!cur.length || k === n) cur.push(x, y);
        last = [x, y];
      }
    }
    if (cur.length >= 4) parts.push(cur);
    if (!cut) continue;
    paths++;
    const keepParts = parts.filter((p) => lineLength(unflat(p)) >= 3);
    kept.splice(ri, 1, ...keepParts.map((p) => ({ ...r, p })));
  }
  log(`[mini] city walls from OSM: ${pieces.length} pieces, ${pieces.reduce((s, p) => s + p.length, 0).toFixed(0)} m; ${cleared} buildings and houses cleared${named.length ? ` (named: ${named.join(' ')})` : ''}, ${paths} footpaths cut`);

  // The stairs: against the town side (away from the water) where the ground is free, near each end of a piece
  // (one on a short piece), the flight going down towards the middle.
  const all = [...cityWalls, ...pieces.map((p) => p.line)];
  const others = new Raster(gridBounds, 0.5);
  for (const l of all) others.strokeLine(l, CITY_WALL_FOOT);
  for (let i = 0; i + 3 < cityGates.length; i += 4) {
    const h = GATE_HALF[names[cityGates[i + 3]]] ?? 11;
    others.fill([boxRing(cityGates[i], cityGates[i + 1], cityGates[i + 2], h + 0.5, 9)], 1, 0);
  }
  const roadNear = (x, y, pad) => kept.some((r) => {
    for (let j = 0; j + 3 < r.p.length; j += 2) if (closestOnSegment(x, y, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3])[2] < r.w / 2 + pad) return true;
    return false;
  });
  const { landing, run, width } = WALL_STAIR;
  let placed = 0;
  // (相门's wall, made above, gets its stairs here too.)
  [{ name: '相门', line: cityWalls[0], length: lineLength(unflat(cityWalls[0])), index: 0 }, ...pieces].forEach((pc) => {
    const wi = pc.index ?? cityWalls.length;
    let pts = unflat(pc.line), cum;
    const measure = () => {
      cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    };
    measure();
    let L = cum.at(-1);
    const sample = (s) => {
      let i = 1;
      while (i < pts.length - 1 && cum[i] < s) i++;
      const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1), [ax, ay] = pts[i - 1], [bx, by] = pts[i], l = cum[i] - cum[i - 1] || 1;
      return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, tx: (bx - ax) / l, ty: (by - ay) / l };
    };
    // The water side: whichever side has water nearer.
    const waterSide = (() => {
      let left = 0, right = 0;
      for (let s = 0; s <= L; s += 5) {
        const p = sample(s);
        for (let d = CITY_WALL_FOOT; d < 40; d += 1) { if (wet.get(p.x - p.ty * d, p.y + p.tx * d)) { left += 40 - d; break; } }
        for (let d = CITY_WALL_FOOT; d < 40; d += 1) { if (wet.get(p.x + p.ty * d, p.y - p.tx * d)) { right += 40 - d; break; } }
      }
      return left > right ? 1 : -1;
    })();
    // Drawn with the water on the right, as the others (the crenellated parapet faces it).
    if (pc.index == null) {
      if (waterSide > 0) { pts.reverse(); measure(); L = cum.at(-1); pc.line = pts.flat(); }
      cityWalls.push(pc.line);
    }
    const fits = (sTop, dir, side) => {
      const s0 = sTop - dir * landing, s1 = sTop + dir * run;
      if (Math.min(s0, s1) < 0.5 || Math.max(s0, s1) > L - 0.5) return null;
      const o = sample(sTop), ux = o.tx * dir, uy = o.ty * dir, nx = -o.ty * side, ny = o.tx * side;
      // Straight enough here for a straight flight.
      for (let s = Math.min(s0, s1); s <= Math.max(s0, s1); s += 1) {
        const p = sample(s);
        if (Math.abs((p.x - o.x) * nx + (p.y - o.y) * ny) > 0.6) return null;
      }
      const at = (u, w) => [o.x + ux * u + nx * w, o.y + uy * u + ny * w];
      for (let u = -landing; u <= run + 3; u += 1) for (let w = CITY_WALL_FOOT + 0.6; w <= CITY_WALL_FOOT + width + 0.6; w += 0.6) {
        const [x, y] = at(u, w);
        const why = wet.get(x, y) ? 'water' : others.get(x, y) ? 'wall' : !inTownNew(x, y) ? 'out' : onStreet(x, y, 0.3) ? 'street' : roadNear(x, y, 0.4) ? 'path' : null;
        if (why) { fails[why] = (fails[why] ?? 0) + 1; return null; }
      }
      // How far from the stairs' foot to a way people walk.
      const [fx, fy] = at(run + 2, CITY_WALL_FOOT + width / 2);
      let reach = 40;
      for (const r of kept) for (let j = 0; j + 3 < r.p.length; j += 2) reach = Math.min(reach, closestOnSegment(fx, fy, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3])[2] - r.w / 2);
      return { sTop, dir, side, reach, at };
    };
    const found = [], fails = {};
    for (const dir of [1, -1]) {
      let best = null;
      for (let k = 0; k * 2 < L / 2 && !best; k++) {
        const sTop = dir > 0 ? 1 + landing + k * 2 : L - 1 - landing - k * 2;
        for (const side of [1, -1]) {
          const f = fits(sTop, dir, side);
          if (f && f.reach < 35) { best = f; break; }
        }
      }
      if (best) found.push(best);
    }
    // A short piece gets one flight, the one nearer a path; long ones one at each end.
    if (found.length === 2 && (L < 90 || Math.abs(found[0].sTop - found[1].sTop) < Math.max(run * 2, L / 2))) found.splice(found[0].reach <= found[1].reach ? 1 : 0, 1);
    for (const f of found) {
      cityWallStairs.push(wi, r1(f.sTop), f.dir, f.side);
      const ring = [f.at(-landing, CITY_WALL_FOOT - 0.5), f.at(run + 1, CITY_WALL_FOOT - 0.5), f.at(run + 1, CITY_WALL_FOOT + width + 0.3), f.at(-landing, CITY_WALL_FOOT + width + 0.3)].flat();
      gateGround.fill([ring], 1, 0.5);
      occ.fill([ring], 1, 0.5);
      const st = new Raster(gridBounds, 0.5);
      st.fill([ring], 1, 0.3);
      wallGround.fill([ring], 1, 0.3);
      for (const b of outBuildings) if (!b.gone && st.hits([b.p])) b.gone = true;
      for (const h of outHouses) if (!h.gone && st.hits([boxRing(h[0], h[1], h[2], h[3], h[4])])) h.gone = true;
      wallStairLines.push([...f.at(0, CITY_WALL_FOOT + width / 2), ...f.at(run, CITY_WALL_FOOT + width / 2)].map(r1));
      placed++;
    }
    log(`[mini] city wall ${pc.name} (${pc.length.toFixed(0)} m): ${found.length ? found.map((f) => `stairs at ${f.sTop.toFixed(0)} m going ${f.dir > 0 ? 'on' : 'back'}, ${f.reach.toFixed(0)} m from a path`).join('; ') : `no room for stairs ${JSON.stringify(fails)}`}`);
  });
  log(`[mini] city wall stairs: ${placed}`);
  for (const l of cityWalls) wallGround.strokeLine(l, CITY_WALL_FOOT + 0.3);
  for (let i = 0; i + 3 < cityGates.length; i += 4) {
    const h = GATE_HALF[names[cityGates[i + 3]]];
    if (h) wallGround.fill([boxRing(cityGates[i], cityGates[i + 1], cityGates[i + 2], h, CITY_WALL_FOOT + 1.5)], 1, 0.3);
  }
}

// 相门广场 (仁恒仓街, opened 2023-09; aerial photos at the opening, ISSUES R36): between 干将东路 and the
// south end of 相门's wall, from 仁恒仓街's lanes to the moat, the riverside lawn is a square of light granite
// with young trees in planters in rows. The lawn's south end, cut square to the wall where it starts, is paved.
const XIANGMEN_SQUARE = { gap: 8, inset: 3 };
let xiangmenSquare = null;
{
  // The part of a ring on one side of the line through (px, py) along (dx, dy): right of it, or left.
  const clip = (ring, px, py, dx, dy, keepLeft) => {
    const side = (x, y) => ((x - px) * dy - (y - py) * dx) * (keepLeft ? -1 : 1);
    const out = [];
    for (let i = 0; i < ring.length; i++) {
      const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length], sa = side(ax, ay), sb = side(bx, by);
      if (sa >= 0) out.push([ax, ay]);
      if ((sa >= 0) !== (sb >= 0)) { const t = sa / (sa - sb); out.push([ax + (bx - ax) * t, ay + (by - ay) * t]); }
    }
    return out;
  };
  const wall = cityWalls[0], [wx, wy] = [wall[0], wall[1]], wl = Math.hypot(wall[2] - wx, wall[3] - wy);
  // The cut runs across the wall's line at its south end.
  const [dx, dy] = [-(wall[3] - wy) / wl, (wall[2] - wx) / wl];
  const i = green.findIndex((g) => !g.hl && pointInRing([wx, wy - 20], unflat(g.p)));
  if (i >= 0) {
    const ring = unflat(green[i].p);
    const south = clip(ring, wx, wy, dx, dy, true), north = clip(ring, wx, wy, dx, dy, false);
    if (south.length >= 3 && north.length >= 3) {
      green[i] = { ...green[i], p: north.flat().map(r1) };
      xiangmenSquare = south.flat().map(r1);
      plazas.push({ p: xiangmenSquare, pv: 1, tp: 1 });
      log(`[mini] 相门广场: ${Math.round(Math.abs(signedArea(south)))} m² paved off the riverside lawn`);
    }
  }
  if (!xiangmenSquare) log('[mini] 相门广场: no lawn found at the wall\'s south end');
}

// The walk along the moat below 相门's wall (aerial photos 2023): from the square north, a few metres in from
// the water's edge, as far as the lawn goes. A footway, for people and bikes.
{
  const wet = new Raster(bounds, 1);
  for (const w of waterPolys) wet.fill([w.p, ...(w.hl ?? [])], 1, 0);
  const wall = cityWalls[0], walk = [];
  for (let j = 0; j + 3 < wall.length; j += 2) {
    const [ax, ay, bx, by] = wall.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
    // Right of the wall's line (it runs north from 干将东路) is the moat.
    const nx = (by - ay) / L, ny = -(bx - ax) / L;
    for (let t = j ? 6 : 0; t <= L; t += 6) {
      const x = ax + ((bx - ax) * t) / L, y = ay + ((by - ay) * t) / L;
      let d = XIANGMEN.half + 3;
      while (d < 60 && !wet.get(x + nx * d, y + ny * d)) d += 0.5;
      if (d >= 60 || d - 2.5 < XIANGMEN.half + 2.5) { if (walk.length) break; continue; }
      walk.push(r1(x + nx * (d - 2.5)), r1(y + ny * (d - 2.5)));
    }
  }
  if (walk.length >= 4) {
    kept.push({ k: 4, w: 3, p: walk });
    log(`[mini] 相门 moat walk: ${walk.length / 2} points`);
  }
}

// Room for 苏州大学's gate, its forecourt and the main building behind it; real buildings and houses fill in round.
if (sudaGate) {
  const { x, y, ang } = sudaGate;
  const c = Math.cos(ang), sn = Math.sin(ang);
  const depth = SUDA.court + 2 * SUDA.building.hw;
  // Into the campus: right of the street's direction.
  const ring = boxRing(x + (sn * depth) / 2, y - (c * depth) / 2, ang, SUDA.building.hl + 3, depth / 2 + 1);
  occ.fill([ring], 1, 0.5);
  gateGround.fill([ring]);
  for (let i = outHouses.length - 1; i >= 0; i--) {
    const [cx, cy, a, hl, hw] = outHouses[i];
    if (occ.hits([boxRing(cx, cy, a, hl, hw)]) && gateGround.hits([boxRing(cx, cy, a, hl, hw)])) outHouses.splice(i, 1);
  }
}

lap('观前街');
// ---------- 观前街: 玄妙观's forecourt, 人民商场, 开明大戏院, the archways ----------
// As street view shows them (百度全景 2016-2019). 玄妙观's gate hall (山门), yellow walls under
// double eaves swept up at the corners, stands back from 观前街 behind a paved forecourt reaching
// from 西脚门 to the Samsung shop's glass box; yellow walls carry on either side of it, and 西脚门 and
// 东脚门 go in through yellow gates in line with them. 三清殿 is the great hall at the head of the
// court behind (the map's name sits on the building north of it, a white two-storey block on
// 观成巷). The lanes either side of the court are lined with old halls, not glass blocks. South of
// 观前街, 人民商场 fills the block between 邵磨针巷, 太监弄 and 北局, facing 北局's little square;
// 开明大戏院's entrance hall faces north onto 第一天门 (its original foyer, 现代快报 2025-01-08).
// Stone archways (牌坊) stand in the mouths of 宫巷 and 大成坊, and across 观前街 by 醋坊桥.
/** Archways: [x, y, angle of the span, span, kind] each; kind 0 a stone 牌坊, 1 a yellow temple gate, 2 a stone one of two posts (B120). */
const archways = [];
/** 玄妙观's yellow walls, as frontage walls: [x0, y0, x1, y1, colour] each. */
const gqWalls = [];
/** Names in big letters on the landmarks here: { a, b, n, name, style, bottom } (a, b the face's ends, left to right seen from outside, n its outward normal). */
const gqNames = [];
/** 玄妙观's gate hall, drawn by landmarkGates.ts: [x, y, angle along the front, hl, hw, name] (the street on the right). */
const templeHalls = [];
/** The forecourt, kept clear of street trees; trees planted in the court behind ([x, y, scale, kind] each). */
const gqCourt = [];
const gqTrees = [];
{
  const GATE = { hl: 10.5, hw: 5.0, front: 15 };
  const segsOf = (name, keep = () => true) => {
    const out = [];
    for (const r of kept) if (nameOf(r.n) === name && keep(r)) for (let j = 0; j + 3 < r.p.length; j += 2) out.push([...r.p.slice(j, j + 4), r.w, r]);
    return out;
  };
  const nearest = (segs, x, y) => {
    let best = null;
    for (const s of segs) {
      const q = closestOnSegment(x, y, s[0], s[1], s[2], s[3]);
      if (best && q[2] >= best.d) continue;
      const L = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1;
      best = { x: q[0], y: q[1], d: q[2], tx: (s[2] - s[0]) / L, ty: (s[3] - s[1]) / L, w: s[4], r: s[5] };
    }
    return best;
  };
  // The lines either side of a road at `off` from its centre, as [x, y, ux, uy] near a point, and where two meet.
  const edgeLine = (segs, x, y, off) => {
    const q = nearest(segs, x, y);
    const nx = -q.ty, ny = q.tx, side = Math.sign((x - q.x) * nx + (y - q.y) * ny) || 1;
    return [q.x + nx * side * off, q.y + ny * side * off, q.tx, q.ty];
  };
  const meet = (A, B) => {
    const d = A[2] * B[3] - A[3] * B[2];
    const t = ((B[0] - A[0]) * B[3] - (B[1] - A[1]) * B[2]) / d;
    return [r1(A[0] + A[2] * t), r1(A[1] + A[3] * t)];
  };
  const refill = (x, y, reach) => {
    for (const b of outBuildings) { const c = ringCentre(b.p); if (Math.hypot(c[0] - x, c[1] - y) < reach) occ.fill([b.p], 1, 0.8); }
    for (const [cx, cy, ang, hl, hw] of outHouses) if (Math.hypot(cx - x, cy - y) < reach) occ.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.8);
  };
  const quad = (pts) => pts.flat();
  const gq = segsOf('观前街', (r) => r.k === 3);
  const GQ = W.patches.find((P) => P.id === 'gq');
  const stats = [];
  if (gq.length && GQ) {
    // The patch keeps its ground for its own buildings, but along 观前街 the shops stand right at the
    // street, as everywhere on it: a strip 10 m deep is opened for the street's frontage (roads, and
    // the buildings already there, stay taken).
    {
      const inGQ = (x, y) => Math.abs(x - GQ.nc[0]) < GQ.half[0] * GQ.k && Math.abs(y - GQ.nc[1]) < GQ.half[1] * GQ.k;
      let opened = 0;
      for (const s of gq) {
        const mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2;
        const L = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1, nx = -(s[3] - s[1]) / L, ny = (s[2] - s[0]) / L;
        const side = (GQ.nc[0] - mx) * nx + (GQ.nc[1] - my) * ny > 0 ? 1 : -1, h = s[4] / 2;
        const P = (t, o) => [s[0] + (s[2] - s[0]) * t + nx * side * o, s[1] + (s[3] - s[1]) * t + ny * side * o];
        // (The patch begins just past the street's edge.)
        if (!inGQ(...P(0.5, h + 6))) continue;
        occ.fill([[...P(0, h + 0.3), ...P(1, h + 0.3), ...P(1, h + 10), ...P(0, h + 10)]], 0);
        opened += L;
      }
      for (const r of kept) {
        let near = false;
        for (let j = 0; j < r.p.length && !near; j += 2) near = Math.abs(r.p[j] - GQ.nc[0]) < GQ.half[0] * GQ.k + 30 && Math.abs(r.p[j + 1] - GQ.nc[1]) < GQ.half[1] * GQ.k + 30;
        if (near) occ.strokeLine(r.p, r.w / 2 + (r.k === 4 ? 0.3 : frontOf(r) - 0.2));
      }
      refill(GQ.nc[0], GQ.nc[1], Math.max(GQ.half[0], GQ.half[1]) * GQ.k + 20);
      stats.push(`${Math.round(opened)} m of frontage opened`);
    }
    // A frame at the gate hall: u along 观前街 eastward, v from its centre line into 玄妙观.
    const target = inPatchMap(GQ, 157, 241);
    let gate = null, gd = 8;
    for (const b of outBuildings) { const c = ringCentre(b.p), d = Math.hypot(c[0] - target[0], c[1] - target[1]); if (d < gd) { gd = d; gate = b; } }
    const q = nearest(gq, target[0], target[1]);
    let ux = q.tx, uy = q.ty;
    if (ux < 0) { ux = -ux; uy = -uy; }
    const vx = -uy, vy = ux;
    const F = (u, v) => [q.x + ux * u + vx * v, q.y + uy * u + vy * v];
    const toUV = (x, y) => [(x - q.x) * ux + (y - q.y) * uy, (x - q.x) * vx + (y - q.y) * vy];
    // Where a lane is at depth v, and its paving's edge on the court's side.
    const laneU = (name, v) => {
      for (const s of segsOf(name)) {
        const [ua, va] = toUV(s[0], s[1]), [ub, vb] = toUV(s[2], s[3]);
        if ((va - v) * (vb - v) <= 0 && va !== vb) return { u: ua + ((ub - ua) * (v - va)) / (vb - va), w: s[4] };
      }
      return null;
    };
    const half = q.w / 2;
    if (gate) {
      const [uc] = toUV(...ringCentre(gate.p));
      const { hl, hw, front } = GATE;
      // The map's footprint gives way to the hall drawn as it is (a passage through it, two storeys, 重檐).
      occ.fill([gate.p], 0, 0.8);
      outBuildings.splice(outBuildings.indexOf(gate), 1);
      const [cx, cy] = F(uc, front + hw), ang = Math.atan2(uy, ux);
      templeHalls.push(r1(cx), r1(cy), Math.round(ang * 1000) / 1000, hl, hw, nameIndex('玄妙观'));
      refill(cx, cy, 40);
      occ.fill([boxRing(cx, cy, ang, hl + 0.5, hw + 0.6)], 1, 0.8);
      // The forecourt: from 西脚门's paving to the Samsung shop, from 观前街's paving to the gate hall.
      const west = laneU('西脚门', front), east = laneU('东脚门', half + 4);
      if (west && east) {
        const u0 = west.u + west.w / 2 + APRON, shop0 = uc + hl + 4, shop1 = east.u - east.w / 2 - 0.3;
        const court = quad([F(u0, half + APRON), F(shop0, half + APRON), F(shop0, front + 0.3), F(u0, front + 0.3)]);
        plazas.push({ p: court.map(r1), pv: 1 });
        occ.fill([court], 1, 0.3);
        gqCourt.push(court);
        // The Samsung shop: one storey of glass at the corner of 东脚门.
        if (shop1 - shop0 > 6) {
          const sv0 = half + 0.3, sv1 = half + 0.3 + 8;
          const ring = quad([F(shop0, sv0), F(shop1, sv0), F(shop1, sv1), F(shop0, sv1)]).map(r1);
          outBuildings.push({ p: ring, h: 4.6, s: STYLE.COMMERCIAL });
          occ.fill([ring], 1, 0.3);
        }
        // Yellow walls in line with the hall's front, and the gates through them into the lanes.
        gqWalls.push(...F(u0 - APRON + 0.3, front + 0.3), ...F(uc - hl, front + 0.3), 1);
        gqWalls.push(...F(uc + hl, front + 0.3), ...F(shop0, front + 0.3), 1);
        for (const [name, lane] of [['西脚门', west], ['东脚门', laneU('东脚门', front + 0.3)]]) {
          if (!lane) continue;
          const [x, y] = F(lane.u, front + 0.3);
          archways.push(r1(x), r1(y), Math.round(ang * 1000) / 1000, r1(lane.w + 1.4), 1);
          stats.push(name);
        }
      }
    }
    // 三清殿 by its real place; the building that carries its name in the map is the white block behind.
    const hallAt = inPatchMap(GQ, 143, 334);
    let hall = null, hd = 12;
    for (const b of outBuildings) {
      const c = ringCentre(b.p), d = Math.hypot(c[0] - hallAt[0], c[1] - hallAt[1]);
      if (d < hd && Math.abs(signedArea(unflat(b.p))) > 300) { hd = d; hall = b; }
    }
    if (hall) {
      const n = nameIndex('三清殿');
      for (const b of outBuildings) {
        if (b === hall || b.n !== n) continue;
        delete b.n;
        delete b.g;
        b.s = STYLE.TRADITIONAL;
        b.h = 7.0;
        b.ns = 1;
      }
      hall.n = n;
      // The court between the gate hall and 三清殿, paved, its trees standing in it.
      if (gate) {
        let v1 = Infinity;
        for (let i = 0; i < hall.p.length; i += 2) v1 = Math.min(v1, toUV(hall.p[i], hall.p[i + 1])[1]);
        const v0 = GATE.front + 2 * GATE.hw + 0.3;
        const lane = (name, v, s) => { const l = laneU(name, v); return l ? l.u + s * (l.w / 2 + APRON) : null; };
        const corners = [lane('西脚门', v0, 1), lane('东脚门', v0, -1), lane('东脚门', v1, -1), lane('西脚门', v1, 1)];
        if (corners.every((c) => c != null)) {
          const court = quad([F(corners[0], v0), F(corners[1], v0), F(corners[2], v1), F(corners[3], v1)]);
          plazas.push({ p: court.map(r1), pv: 1 });
          // Its trees (卫星图: ginkgos yellow in autumn among camphors and osmanthus) in rows either side
          // of the way up the middle from the gate hall to 三清殿.
          const axis = templeHalls.length ? (toUV(...ringCentre(hall.p))[0] + toUV(templeHalls[0], templeHalls[1])[0]) / 2 : toUV(...ringCentre(hall.p))[0];
          let k = 0;
          for (let v = v0 + 4; v < v1 - 3.5; v += 7) {
            const uw = lane('西脚门', v, 1), ue = lane('东脚门', v, -1);
            if (uw == null || ue == null) continue;
            for (let u = uw + 3; u < ue - 2.5; u += 7) {
              if (Math.abs(u - axis) < 5) continue;
              const r = hash01(++k * 17 + 3), [x, y] = F(u, v);
              const kind = r < 0.45 ? TREE.GINKGO : r < 0.8 ? TREE.CAMPHOR : TREE.OSMANTHUS;
              gqTrees.push(r1(x), r1(y), Math.round((0.95 + hash01(k * 17 + 4) * 0.25) * 100) / 100, kind);
            }
          }
        }
      }
    }
    // The old halls along the lanes beside the court: the map's height data has some of them as glass blocks.
    let halls = 0;
    for (const b of outBuildings) {
      if (b.s !== STYLE.MODERN && b.s !== STYLE.COMMERCIAL) continue;
      const [x, y] = ringCentre(b.p);
      if (Math.abs(x - GQ.nc[0]) > GQ.half[0] * GQ.k || Math.abs(y - GQ.nc[1]) > GQ.half[1] * GQ.k || toUV(x, y)[1] < half + 9) continue;
      b.s = STYLE.TRADITIONAL;
      b.h = Math.min(b.h, 7.2);
      delete b.g;
      halls++;
    }
    stats.push(`${halls} halls`);
  }

  // 北局: 人民商场 between its four streets, 开明大戏院 south of 第一天门.
  const tj = segsOf('太监弄'), bj = segsOf('北局'), smz = segsOf('邵磨针巷'), bj1 = segsOf('北局一弄'), dy = segsOf('第一天门'), frf = segsOf('富仁坊巷');
  // The passage from 太监弄 down to 北局 along 人民商场's east side: an unnamed pedestrian way between the two.
  const pass = kept.filter((r) => r.k === 3 && !nameOf(r.n) && nearest(tj, r.p[0], r.p[1])?.d < 2 && nearest(bj, r.p[r.p.length - 2], r.p[r.p.length - 1])?.d < 2)
    .flatMap((r) => { const out = []; for (let j = 0; j + 3 < r.p.length; j += 2) out.push([...r.p.slice(j, j + 4), r.w, r]); return out; });
  // A street's building line on the side of (x, y): the back of its pavement, or just off its paving.
  const lineOff = (segs, x, y) => { const q = nearest(segs, x, y); return edgeLine(segs, x, y, q.w / 2 + frontOf(q.r)); };
  if (tj.length && bj.length && smz.length && pass.length) {
    const mid = (s) => [(s[0][0] + s[0][2]) / 2, (s[0][1] + s[0][3]) / 2];
    const [px, py] = mid(pass), [sx, sy] = nearest(smz, px, py) ? [nearest(smz, px, py).x, nearest(smz, px, py).y] : [px - 30, py];
    const cx = (px + sx) / 2, cy = (py + sy) / 2;
    const N = lineOff(tj, cx, cy), S = lineOff(bj, cx, cy), Wl = lineOff(smz, cx, cy), E = lineOff(pass, cx, cy);
    const ring = [meet(S, Wl), meet(S, E), meet(N, E), meet(N, Wl)];
    const area = Math.abs(signedArea(ring));
    if (area > 300 && area < 3000) {
      const p = ring.flat();
      outBuildings.push({ p, h: 21.6, s: STYLE.COMMERCIAL });
      occ.fill([p], 1, 0.3);
      // No name on it: the user had the department stores' names taken out (B72).
      stats.push(`人民商场 ${Math.round(area)} m²`);
    }
  }
  // 第一天门's end on 北局一弄, and its way east.
  const dyStart = dy.length && bj1.length ? dy.flatMap((s) => [[s[0], s[1], s[2], s[3]], [s[2], s[3], s[0], s[1]]]).find((e) => nearest(bj1, e[0], e[1]).d < 1.5) : null;
  if (dyStart && frf.length) {
    const [x0, y0] = dyStart;
    let ex = dyStart[2] - x0, ey = dyStart[3] - y0;
    const el = Math.hypot(ex, ey); ex /= el; ey /= el;
    // A point inside the block: halfway from 第一天门 to 富仁坊巷, 15 m along.
    const probe = [x0 + ex * 15, y0 + ey * 15], back = nearest(frf, ...probe);
    const inside = [(probe[0] + back.x) / 2, (probe[1] + back.y) / 2];
    const N = lineOff(dy, ...inside), Sf = lineOff(frf, ...inside), Wl = lineOff(bj1, ...inside);
    // About half its real 76 m along 第一天门.
    const Ewall = [x0 + ex * 38, y0 + ey * 38, -ey, ex];
    // The theatre covers only the north half of the block (全景 2019-04, B152): its south wall is the core's south edge
    // (real y ≈ -28, warped), parallel to 第一天门; 观前公园 fills the rest down to 富仁坊巷's building line.
    const [sa, sb] = [warp(33.6, -28.1), warp(68.4, -28.4)];
    const Sm = [(sa[0] + sb[0]) / 2, (sa[1] + sb[1]) / 2];
    const dN = (pt) => (pt[0] - N[0]) * -N[3] + (pt[1] - N[1]) * N[2];
    const between = Math.sign(dN(Sm)) === Math.sign(dN(inside)) && Math.abs(dN(Sm)) > 12 && Math.abs(dN(Sm)) < Math.abs(dN([Sf[0], Sf[1]])) - 8;
    const S = between ? [Sm[0], Sm[1], N[2], N[3]] : Sf;
    if (between) {
      const park = [meet(S, Wl), meet(Sf, Wl), meet(Sf, Ewall), meet(S, Ewall)];
      kaimingPark.push((signedArea(park) > 0 ? park : park.slice().reverse()).flat());
      kaimingQuad.push(...park);
      occ.fill([kaimingPark[0]], 1, 0.3);
    } else stats.push('开明大戏院：核心南沿没落在两条街之间，照旧到富仁坊巷');
    const ring = [meet(N, Wl), meet(S, Wl), meet(S, Ewall), meet(N, Ewall)];
    const area = Math.abs(signedArea(ring));
    if (area > 300 && area < 2500) {
      const p = ring.flat();
      outBuildings.push({ p, h: 16.6, s: STYLE.COMMERCIAL, n: nameIndex('开明大戏院') });
      occ.fill([p], 1, 0.3);
      const ccwRing = signedArea(ring) > 0 ? ring : ring.slice().reverse();
      for (let i = 0; i < 4; i++) {
        const a = ccwRing[i], b = ccwRing[(i + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const n = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
        if (nearest(dy, (a[0] + b[0]) / 2 + n[0] * 4, (a[1] + b[1]) / 2 + n[1] * 4).d < 4) gqNames.push({ a, b, n, name: '开明大戏院', style: SIGN.RED_LETTERS, bottom: 16.6 - 3.6 });
      }
      stats.push(`开明大戏院 ${Math.round(area)} m²`);
    }
  }
  // 北局's square: paved like the streets round it.
  if (pass.length && bj1.length) for (const pl of plazas) {
    const [x, y] = ringCentre(pl.p);
    if (nearest(pass, x, y).d < 25 && nearest(bj1, x, y).d < 25 && nearest(tj, x, y).d < 30) { pl.pv = 1; stats.push('北局 square'); }
  }

  // Stone archways: in the mouths of 宫巷 and 大成坊, a little way in from 观前街, and across 观前街 west of 醋坊桥.
  const into = (name, d) => {
    const segs = segsOf(name);
    if (!segs.length || !gq.length) return null;
    // The lane's end on 观前街, and the way into it.
    let best = null;
    for (const s of segs) for (const [i, j] of [[0, 2], [2, 0]]) {
      const q = nearest(gq, s[i], s[i + 1]);
      if (!best || q.d < best.d) best = { d: q.d, x: s[i], y: s[i + 1], tx: s[j] - s[i], ty: s[j + 1] - s[i + 1], w: s[4], r: s[5] };
    }
    if (best.d > 2) return null;
    // The road table may have cut the lane where its paving stops and cars begin (大成坊 R65): the archway
    // stands on the paved end, its middle posts 3.5 m short of the carriageway beyond.
    if (best.r.k >= 3 || (best.r.s ?? 0) >= 3) {
      let len = 0;
      for (let j = 0; j + 3 < best.r.p.length; j += 2) len += Math.hypot(best.r.p[j + 2] - best.r.p[j], best.r.p[j + 3] - best.r.p[j + 1]);
      const onward = kept.some((o) => o !== best.r && nameOf(o.n) === name && !(o.k >= 3 || (o.s ?? 0) >= 3));
      if (onward && len < d + 3.5) d = Math.max(len - 3.5, 2);
    }
    const l = Math.hypot(best.tx, best.ty);
    return { x: best.x + (best.tx / l) * d, y: best.y + (best.ty / l) * d, ang: Math.atan2(best.tx, -best.ty), w: best.w };
  };
  for (const [name, d] of [['宫巷', 9], ['大成坊', 13]]) {
    const a = into(name, d);
    if (!a) continue;
    archways.push(r1(a.x), r1(a.y), Math.round(a.ang * 1000) / 1000, r1(a.w + 1.6), 0);
    stats.push(`牌坊 ${name}`);
  }
  const bridge = kept.find((r) => nameOf(r.n) === '观前街' && r.b);
  if (bridge) {
    // The bridge's west end, and 12 m on along 观前街 away from it.
    const ends = [[bridge.p[0], bridge.p[1]], [bridge.p[bridge.p.length - 2], bridge.p[bridge.p.length - 1]]].sort((a, b) => a[0] - b[0]);
    const q = nearest(gq.filter((s) => !(Math.min(s[0], s[2]) >= ends[0][0] - 0.1 && Math.max(s[0], s[2]) <= ends[1][0] + 0.1)), ends[0][0] - 12, ends[0][1]);
    if (q) {
      archways.push(r1(q.x), r1(q.y), Math.round(Math.atan2(q.tx, -q.ty) * 1000) / 1000, r1(q.w + 0.4), 0);
      stats.push('牌坊 醋坊桥');
    }
  }
  log(`[mini] 观前街: ${templeHalls.length ? '玄妙观 gate hall set back, ' : ''}${stats.join(', ')}; ${archways.length / 5} archways, ${gqTrees.length / 4} trees in the court`);
}

// A landmark patch keeps its ground for its own buildings, but where a profiled street runs through
// one, the strip beside the street is opened for the street's frontage, as along 观前街 above:
// 北寺塔's patch reaches over 人民路 to the silk museum, and the 仿古 rows opposite the temple
// (百度全景 2022), which the data doesn't have, were left a bare 60 m (ISSUES B29). What the patch
// has there (its buildings, gardens, water, roads) stays taken.
// The pedestrian streets are found again now the roads have their standards (`s`): 桃花坞大街 is a
// street in the data, a pedestrian street by the standard (ISSUES B33).
{
  const again = new Map(locateProfiles(kept, names).filter((L) => L.prof.walk).map((L) => [L.name, L]));
  for (let i = 0; i < profiled.length; i++) if (again.has(profiled[i].name)) profiled[i] = again.get(profiled[i].name);
  for (const [name, L] of again) if (!profiled.some((P) => P.name === name)) profiled.push(L);
}
const patchStrips = [];
{
  const inside = (P, x, y) => Math.abs(x - P.nc[0]) < P.half[0] * P.k && Math.abs(y - P.nc[1]) < P.half[1] * P.k;
  const opened = new Map();
  for (const L of profiled) {
    if (L.prof.frontage === false || L.prof.walk) continue;
    for (const r of L.axis.own) {
      if (r.b || r.u) continue;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4);
        const len = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / len, ny = (bx - ax) / len, h = r.w / 2;
        for (const side of [1, -1]) {
          const P = W.patches.find((Q) => inside(Q, (ax + bx) / 2 + nx * side * (h + 8), (ay + by) / 2 + ny * side * (h + 8)));
          if (!P) continue;
          const at = (t, o) => [ax + (bx - ax) * t + nx * side * o, ay + (by - ay) * t + ny * side * o];
          const strip = [...at(0, h + 0.3), ...at(1, h + 0.3), ...at(1, h + 20), ...at(0, h + 20)];
          occ.fill([strip], 0);
          patchStrips.push(strip);
          opened.set(P, (opened.get(P) ?? 0) + len);
        }
      }
    }
  }
  for (const P of opened.keys()) {
    const reach = Math.max(P.half[0], P.half[1]) * P.k + 30;
    const near = (p) => { for (let j = 0; j < p.length; j += 2) if (Math.hypot(p[j] - P.nc[0], p[j + 1] - P.nc[1]) < reach) return true; return false; };
    for (const r of kept) if (near(r.p)) occ.strokeLine(r.p, r.w / 2 + (r.k === 4 ? 0.3 : frontOf(r) - 0.2));
    for (const w of waterPolys) if (near(w.p)) occ.fill([w.p, ...(w.hl ?? [])], 1, 1.2);
    for (const g of green) if (near(g.p)) occ.fill([g.p, ...(g.hl ?? [])], 1, 0.8);
    for (const p of plazas) if (near(p.p)) occ.fill([p.p, ...(p.hl ?? [])], 1, 0.8);
    for (const b of outBuildings) if (near(b.p)) occ.fill([b.p], 1, 0.8);
    for (const [cx, cy, ang, hl, hw] of outHouses) if (Math.hypot(cx - P.nc[0], cy - P.nc[1]) < reach) occ.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.8);
  }
  log(`[mini] patches opened for profiled frontages: ${[...opened].map(([P, m]) => `${P.name} ${Math.round(m)} m`).join(', ') || 'none'}`);
}

// The profiled streets (人民路) get the frontages they really have, section by
// section: malls, office blocks, white walk-ups, 仿古 rows, temple walls. They go
// in before the real buildings and houses, which fill in round them.
let frontage;
/** The old estates' gates (B114), WorldData.estateGates. */
const estateGates = [];
/** Yellow box markings (R62), WorldData.yellowBoxes: x, y, angle, length, width each. */
const yellowBoxes = [];
/** A bridge's paved terraces beside its pavements (B3 fifth re-sweep), WorldData.bridgeWalks: x0, y0, x1, y1, half width each. */
const bridgeWalks = [];
/** Other road paint the panoramas show (B3 second re-sweep), WorldData.paintMarks: kind, x, y, angle, length, width each. */
const paintMarks = [];
/** Street finds laid down with the buildings (B3 fifth re-sweep: a block's lattice panels, a timber window, a stair), before `finds` exists. */
const earlyFinds = [];
/** 平江河's rowed tourist boats (B129), WorldData.rowBoats: { p: their way, pier: the landing }. */
const rowBoats = [];
/** The trees along 平江路's river side (B129), in its paving: added to the street trees as they are. */
const pingjiangTrees = [];
/** The scenic spots' main gates and the tour's landing spots (B126), WorldData.scenicGates. */
const scenicGates = [];
/** Yard walls laid before the courtyard walls are (the estates' walls along their lanes, B109). */
const lateYardWalls = [];
{
  const bodies = new Raster(gridBounds, 0.5);
  for (const b of outBuildings) bodies.fill([b.p], 1, 0.2);
  for (const [cx, cy, ang, hl, hw] of outHouses) bodies.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.2);
  for (const r of kept) bodies.strokeLine(r.p, r.w / 2 + 0.5);
  frontage = layFrontages(profiled, kept, names, {
    occ, boxRing, hash01, inTown: inTownNew, STYLE,
    poi: (name) => pois.find((p) => nameOf(p.n) === name) ?? null,
    wallClear: (ring) => !bodies.hits([ring]),
  });
  for (const b of frontage.buildings) outBuildings.push(b);
  frontage.walls.push(...gqWalls);
  // The strips go back to their patches: the shophouse rows and the houses that fill in later stay out
  // (behind 北寺塔's and 文庙's walls).
  for (const strip of patchStrips) occ.fill([strip]);
  log(`[mini] profiled frontages: ${frontage.buildings.length} buildings, ${frontage.walls.length / 5} wall pieces (m: ${JSON.stringify(frontage.stats)}), malls ${frontage.malls.map((m) => m.name).join(' ')}`);
}


fabric.sort((a, b) => b.prio - a.prio);
const GAP = 0.8;
let keptOsm = 0, keptHouses = 0;
for (const f of fabric) {
  if (f.kind === 'osm') {
    const { b, c } = f;
    const cn = warp(c[0], c[1]);
    const th = rotation(c[0], c[1]);
    const p = moveFlat(b.p, c, cn, th);
    const hl = b.hl?.map((h) => moveFlat(h, c, cn, th));
    if (occ.hits([p], GAP)) continue;
    const o = {};
    if (b.g) { const [gx, gy] = rigid(b.g[0], b.g[1], c, cn, th); o.g = [r1(gx), r1(gy), Math.round((b.g[2] + th) * 1000) / 1000, ...b.g.slice(3)]; }
    if (b.pg) { const [gx, gy] = rigid(b.pg[0], b.pg[1], c, cn, th); o.pg = [r1(gx), r1(gy), ...b.pg.slice(2)]; }
    place(b, p, hl, o);
    occ.fill([p], 1, GAP);
    keptOsm++;
  } else {
    const [cx, cy, ang, hl, hw, h] = f.box;
    const [nx, ny] = warp(cx, cy);
    const na = Math.round((ang + rotation(cx, cy)) * 1000) / 1000;
    const ring = boxRing(nx, ny, na, hl, hw);
    if (occ.hits([ring], GAP)) continue;
    // (Measured on the streets too: the 1 m raster lets a corner onto a pavement, ISSUES R41.)
    if (intrusion(ring).d > STREET_TOL) continue;
    outHouses.push([r1(nx), r1(ny), na, hl, hw, h]);
    occ.fill([ring], 1, GAP);
    keptHouses++;
  }
}
log(`[mini] fabric buildings kept: ${keptOsm} OSM, ${keptHouses} houses (of ${fabric.length} candidates)`);

// Shophouse rows: along the main roads, pedestrian streets and the named old
// streets, the gaps between the real buildings that survived are filled with
// houses standing right at the back of the pavement, side by side, so the
// shopping streets read as continuous rows of shopfronts.
// (Old lanes that are homes, not shops, in the panoramas (2015-2019, ISSUES B36): no rows along them.)
const QUIET_LANES = new Set(['悬桥巷', '中张家巷', '醋库巷']);
const vertexUse = new Map();
for (const r of kept) for (let j = 0; j < r.p.length; j += 2) { const k = vkey(r.p[j], r.p[j + 1]); vertexUse.set(k, (vertexUse.get(k) ?? 0) + 1); }
let rowHouses = 0;
for (const r of kept) {
  if (r.u || r.b || r.m || !(r.k <= 1 || r.k === 3 || KEY_STREETS.has(nameOf(r.n))) || QUIET_LANES.has(nameOf(r.n))) continue;
  // The shopfronts stand at the back of the pavement (or at the edge of a street paved to the walls).
  const setback = frontOf(r);
  for (const side of [1, -1]) {
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4);
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 8) continue;
      const dx = (bx - ax) / L, dy = (by - ay) / L;
      const nx = -dy * side, ny = dx * side;
      const ang = Math.round(Math.atan2(dy, dx) * 1000) / 1000;
      const t1 = L - ((vertexUse.get(vkey(bx, by)) ?? 0) > 1 ? 5 : 0.5);
      let t = (vertexUse.get(vkey(ax, ay)) ?? 0) > 1 ? 5 : 0.5;
      while (t < t1 - 3.5) {
        // Seeded by where the try stands (to the metre), not by a running count, so a change on one
        // street doesn't reshuffle the rows on every street after it (ISSUES B28).
        const rowSeed = (Math.imul(Math.round(ax + dx * t), 73856093) ^ Math.imul(Math.round(ay + dy * t), 19349663) ^ side) >>> 12;
        const w = Math.min(5 + hash01(rowSeed * 5 + 1) * 3.5, t1 - t);
        let placed = false;
        for (const depth of [9 + hash01(rowSeed * 5 + 2) * 4, 7, 5]) {
          const off = r.w / 2 + setback + depth / 2;
          const cx = ax + dx * (t + w / 2) + nx * off, cy = ay + dy * (t + w / 2) + ny * off;
          const ring = boxRing(cx, cy, ang, w / 2 - 0.1, depth / 2);
          if (occ.hits([ring], 0.1)) continue;
          // (Nor onto another street's pavement at a bend or a corner: the raster misses half a metre, ISSUES R41.)
          if (intrusion(ring).d > STREET_TOL) continue;
          const levels = hash01(rowSeed * 5 + 3) < 0.55 ? 2 : 3;
          outHouses.push([r1(cx), r1(cy), ang, r1(w / 2 - 0.1), r1(depth / 2), r1(levels * LEVEL_HEIGHT + 0.4)]);
          occ.fill([ring], 1, 0.25);
          rowHouses++;
          placed = true;
          break;
        }
        t += placed ? w : 1.5;
      }
    }
  }
}
log(`[mini] shophouse rows: ${rowHouses} houses along the shopping streets`);

// Fill what is still open land near a street with small traditional houses:
// first a lattice of full-size houses a little apart, then a finer one of
// smaller houses and annexes packed closer, as the old town's houses stand
// nearly wall to wall. Lanes (footways) count as streets to face.
const streetSegs = new BoxGrid(40);
for (const r of kept) {
  for (let j = 0; j + 3 < r.p.length; j += 2) {
    const [ax, ay, bx, by] = r.p.slice(j, j + 4);
    streetSegs.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), { ax, ay, bx, by, lane: r.k === 4 });
  }
}
// A lattice of tries; each house faces its nearest street and shrinks
// a little if the full size doesn't fit.
let infilled = 0, seed = 0;
const infillPass = ({ spacing, gap, reach, sizes, length, width, onlyInTown }) => {
  for (let gx = bounds.minX + spacing / 2; gx < bounds.maxX; gx += spacing)
    for (let gy = bounds.minY + spacing / 2; gy < bounds.maxY; gy += spacing) {
      seed++;
      const rA = hash01(seed * 3 + 11), rB = hash01(seed * 3 + 12), rC = hash01(seed * 3 + 13);
      const cx = gx + (rA - 0.5) * spacing * 0.4, cy = gy + (rB - 0.5) * spacing * 0.4;
      if (occ.get(cx, cy)) continue;
      if (onlyInTown && !inTownNew(cx, cy)) continue;
      let best = null, bd = reach;
      for (const sg of streetSegs.near(cx, cy, reach)) {
        const d = closestOnSegment(cx, cy, sg.ax, sg.ay, sg.bx, sg.by)[2] + (sg.lane ? 4 : 0);
        if (d < bd) { bd = d; best = sg; }
      }
      if (!best) continue;
      const ang = Math.round(Math.atan2(best.by - best.ay, best.bx - best.ax) * 1000) / 1000;
      for (const k of sizes) {
        const hl = r1(((length[0] + rC * length[1]) / 2) * k), hw = r1(((width[0] + rA * width[1]) / 2) * k);
        if (hw < 1.6) break;
        const ring = boxRing(cx, cy, ang, hl, hw);
        if (occ.hits([ring], gap)) continue;
        // (The 1 m raster lets a corner slip half a metre onto a pavement: measured on the streets themselves, ISSUES R41.)
        if (intrusion(ring).d > STREET_TOL) continue;
        const levels = rB < 0.25 || k < 0.7 ? 1 : rB < 0.85 ? 2 : 3;
        outHouses.push([r1(cx), r1(cy), ang, hl, hw, r1(levels * LEVEL_HEIGHT + 0.4)]);
        occ.fill([ring], 1, gap);
        infilled++;
        break;
      }
    }
};
infillPass({ spacing: 7.5, gap: GAP, reach: 40, sizes: [1, 0.78, 0.6], length: [7, 4], width: [5.5, 2.5] });
const firstPass = infilled;
infillPass({ spacing: 4.5, gap: 0.4, reach: 60, sizes: [0.85, 0.66, 0.52], length: [6, 4], width: [5, 2.5], onlyInTown: true });
log(`[mini] infill houses ${infilled} (${firstPass} in the first pass, ${infilled - firstPass} packed in closer)`);

lap('landmarks');
// ---------- landmarks: the museum, the station, garden halls, temple halls ----------

const polyArea = (p) => Math.abs(signedArea(unflat(p)));
// The walled gardens: the named classical gardens (OSM leisure=garden) inside the town.
const gardens = green
  .filter((g) => g.k === 1 && g.n != null && polyArea(g.p) >= 700 && inTownNew(...ringCentre(g.p)))
  .map((g) => ({ name: nameOf(g.n), n: g.n, ring: signedArea(unflat(g.p)) > 0 ? unflat(g.p) : unflat(g.p).reverse() }));
const gardenAt = (x, y) => gardens.find((G) => pointInRing([x, y], G.ring)) ?? null;
// Garden grounds are open and green: no generated houses in them, and no paved areas over them.
for (let i = outHouses.length - 1; i >= 0; i--) if (gardenAt(outHouses[i][0], outHouses[i][1])) outHouses.splice(i, 1);
for (let i = plazas.length - 1; i >= 0; i--) if (gardenAt(...ringCentre(plazas[i].p))) plazas.splice(i, 1);

// Suzhou Museum (I. M. Pei, 2006): its named parts mark out the compound, and
// everything in it except the neighbouring gardens' halls gets the museum's
// white walls and grey geometric roofs.
const MUSEUM_PARTS = new Set(['宋画斋', '中央大厅', '主入口', '西廊', '东廊', '莲花池', '贵宾厅', '西门', '东门']);
const museumPoi = pois.find((p) => nameOf(p.n) === '苏州博物馆');
let museumBox = null;
for (const b of outBuildings) {
  if (!museumPoi || !MUSEUM_PARTS.has(nameOf(b.n))) continue;
  const [cx, cy] = ringCentre(b.p);
  if (Math.hypot(cx - museumPoi.x, cy - museumPoi.y) > 90) continue;
  museumBox ??= [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < b.p.length; i += 2) {
    museumBox[0] = Math.min(museumBox[0], b.p[i] - 6); museumBox[1] = Math.min(museumBox[1], b.p[i + 1] - 6);
    museumBox[2] = Math.max(museumBox[2], b.p[i] + 6); museumBox[3] = Math.max(museumBox[3], b.p[i + 1] + 6);
  }
}
const roofBox = (b, kind) => {
  // A pitched roof over the oriented box, if the footprint fills most of it.
  const o = orientedBox(unflat(b.p));
  if (polyArea(b.p) / (4 * o.hl * o.hw) < 0.75) return undefined;
  return [r1(o.cx), r1(o.cy), Math.round(o.ang * 1000) / 1000, r2(o.hl), r2(o.hw), kind];
};
const landmarkCounts = { museum: 0, station: 0, hall: 0, pavilion: 0, temple: 0 };
for (const b of outBuildings) {
  const name = nameOf(b.n);
  const [cx, cy] = ringCentre(b.p);
  const G = gardenAt(cx, cy);
  if (museumBox && !G && cx > museumBox[0] && cx < museumBox[2] && cy > museumBox[1] && cy < museumBox[3]) {
    b.s = STYLE.MUSEUM;
    // Low white galleries round the courtyards; the entrance hall rises above them.
    b.h = name === '中央大厅' ? 9 : Math.min(Math.max(b.h, 4.5), 7.5);
    b.g ??= roofBox(b, 1);
    if (b.g) b.g[5] = 1;
    landmarkCounts.museum++;
  } else if (name === STATION) {
    b.s = STYLE.STATION;
    landmarkCounts.station++;
  } else if ((name === '大成殿' && Math.hypot(cx - (pois.find((p) => nameOf(p.n) === '苏州文庙')?.x ?? 1e9), cy - (pois.find((p) => nameOf(p.n) === '苏州文庙')?.y ?? 1e9)) < 90) || name === '三清殿') {
    // The great halls of 文庙 and 玄妙观: double eaves (重檐), hipped on 大成殿, hip-and-gable on 三清殿 (5).
    b.s = STYLE.TEMPLE;
    b.h = Math.max(b.h, 7.5);
    b.g ??= roofBox(b, 2);
    if (b.g) b.g[5] = name === '三清殿' ? 5 : 2;
    landmarkCounts.temple++;
  } else if (G && (b.s === STYLE.MODERN || b.s === STYLE.COMMERCIAL)) {
    // Height data puts a few tall blocks inside the gardens; they are garden halls, two storeys at most.
    b.s = STYLE.GARDEN;
    b.h = Math.min(b.h, 6.8);
    b.g = roofBox(b, 3) ?? b.g;
    if (b.g) b.g[5] = 3;
    landmarkCounts.hall++;
  } else if (G && b.s === STYLE.TRADITIONAL) {
    if (name.endsWith('亭') || (!name && polyArea(b.p) < 20)) {
      b.s = STYLE.PAVILION;
      landmarkCounts.pavilion++;
    } else {
      // Garden halls: lattice doors and hip-and-gable roofs with upswept corners (歇山, 飞檐).
      b.s = STYLE.GARDEN;
      b.g ??= roofBox(b, 3);
      if (b.g) b.g[5] = 3;
      landmarkCounts.hall++;
    }
  } else if (name === '尊经阁') {
    b.s = STYLE.TEMPLE;
    if (b.g) b.g[5] = 3;
  }
}
// Churches keep their walls plain: no shopfronts on 圣约翰堂 or 救世堂 (玄妙观's gate hall had them too: ISSUES B12's scan).
for (const b of outBuildings) if (/教堂|礼拜堂|救世堂|圣.+堂/.test(nameOf(b.n))) b.ns = 1;
// The museum's main gate (主入口) faces 东北街: its box turned square to the street, the street on its -v side.
let museumGate = null;
{
  const b = outBuildings.find((q) => q.s === STYLE.MUSEUM && nameOf(q.n) === '主入口');
  const streetSegs = [];
  for (const r of kept) if (nameOf(r.n) === '东北街') for (let j = 0; j + 3 < r.p.length; j += 2) streetSegs.push([...r.p.slice(j, j + 4), r.w]);
  if (b && streetSegs.length) {
    const [cx, cy] = ringCentre(b.p);
    let best = null;
    for (const sg of streetSegs) { const q = closestOnSegment(cx, cy, sg[0], sg[1], sg[2], sg[3]); if (!best || q[2] < best.q[2]) best = { q, sg }; }
    const [ax, ay, bx, by, w] = best.sg;
    let ang = Math.atan2(by - ay, bx - ax);
    // -v must point at the street.
    const vx = -Math.sin(ang), vy = Math.cos(ang);
    if ((best.q[0] - cx) * vx + (best.q[1] - cy) * vy > 0) ang += Math.PI;
    const o = orientedBox(unflat(b.p));
    const hl = Math.max(5.5, Math.min(7, o.hl > o.hw ? o.hl : o.hw)), hw = 4.5;
    // Front 2.5 m back from the kerb, leaving a strip of paving before the doors.
    const off = w / 2 + 2.5 + hw;
    const gx = r1(best.q[0] - Math.sin(ang) * off), gy = r1(best.q[1] + Math.cos(ang) * off);
    const c = Math.cos(ang), sn = Math.sin(ang);
    const ring = [];
    for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) ring.push(r1(gx + u * c - v * sn), r1(gy + u * sn + v * c));
    b.p = ring;
    delete b.hl;
    b.h = 7.2;
    b.g = [gx, gy, Math.round(ang * 1000) / 1000, hl, hw, 4];
    museumGate = { x: gx, y: gy, ang, hl, hw };
  }
}
log(`[mini] landmarks ${JSON.stringify(landmarkCounts)}${museumBox ? `, museum ${museumBox.map(Math.round).join(',')}` : ''}${museumGate ? `, museum gate at ${museumGate.x},${museumGate.y}` : ''}`);

lap('garden walls');
// ---------- garden walls ----------
// Each walled garden gets whitewashed walls along its outline wherever no
// building stands on it (the halls make up the rest of the enclosure), open
// only where a street or path crosses the outline. Those openings are gates:
// people walk through, vehicles can't. The one nearest a street is the main
// gate, with a gatehouse and the garden's name.
const bld = new Raster(gridBounds, 0.5);
for (const b of outBuildings) bld.fill([b.p], 1, 0.3);
for (const [cx, cy, ang, hl, hw] of outHouses) bld.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.3);
const segHit = (ax, ay, bx, by, cx, cy, dx, dy) => {
  const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (Math.abs(d) < 1e-9) return -1;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1;
};
const drivable = kept.filter((r) => r.k <= 3);
// Streets with their pavements (not the gardens' own drives): where a garden's outline runs over one, the
// wall stands back at the back of the pavement, inside the garden (B28: 拙政园 on 平家巷, 耦园 on 小新桥巷).
const streetSegs2 = new BoxGrid(20);
for (const r of drivable) {
  let outside = false;
  for (let j = 0; j < r.p.length && !outside; j += 2) if (!gardenAt(r.p[j], r.p[j + 1])) outside = true;
  if (!outside) continue;
  const reach = r.w / 2 + frontOf(r) + 0.2;
  for (let j = 0; j + 3 < r.p.length; j += 2) {
    const [ax, ay, bx, by] = r.p.slice(j, j + 4);
    streetSegs2.add(Math.min(ax, bx) - reach, Math.min(ay, by) - reach, Math.max(ax, bx) + reach, Math.max(ay, by) + reach, { ax, ay, bx, by, reach });
  }
}
/** (x, y) pushed straight out of every street it stands on, to the back of the pavement; null if that takes it more than 12 m. */
const offStreets = (x, y) => {
  const x0 = x, y0 = y;
  for (let round = 0; round < 4; round++) {
    let moved = false;
    for (const sg of streetSegs2.near(x, y, 0)) {
      const [cx, cy, d] = closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by);
      if (d >= sg.reach) continue;
      // Straight out from the centre line (across it, for a point right on it: off to the garden's side is decided by the caller).
      const L = Math.hypot(sg.bx - sg.ax, sg.by - sg.ay) || 1;
      let ux = (x - cx) / (d || 1), uy = (y - cy) / (d || 1);
      if (d < 1e-6) { ux = -(sg.by - sg.ay) / L; uy = (sg.bx - sg.ax) / L; }
      x = cx + ux * sg.reach; y = cy + uy * sg.reach;
      moved = true;
    }
    if (!moved) break;
  }
  return Math.hypot(x - x0, y - y0) > 12 ? null : [x, y];
};
const wallPts = new BoxGrid(10);
// The profiled streets' walled compounds (苏州中学) come first.
const gardenWalls = [...frontage.gateWalls];
const gardenGates = [];
const WALL_STEP = 0.5;
for (const G of gardens) {
  const ring = G.ring, n = ring.length;
  const cum = [0];
  for (let i = 0; i < n; i++) cum.push(cum[i] + Math.hypot(ring[(i + 1) % n][0] - ring[i][0], ring[(i + 1) % n][1] - ring[i][1]));
  const perimeter = cum[n];
  const at = (s) => {
    s = ((s % perimeter) + perimeter) % perimeter;
    let i = 0;
    while (i < n - 1 && cum[i + 1] < s) i++;
    const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % n];
    const L = cum[i + 1] - cum[i] || 1, t = (s - cum[i]) / L;
    return [ax + (bx - ax) * t, ay + (by - ay) * t, Math.atan2(by - ay, bx - ax)];
  };
  // Openings where streets and paths cross the outline.
  const gaps = [];
  for (const r of kept) {
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      for (let i = 0; i < n; i++) {
        const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % n];
        const t = segHit(ax, ay, bx, by, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3]);
        if (t < 0) continue;
        const s = cum[i] + t * (cum[i + 1] - cum[i]);
        gaps.push([s - r.w / 2 - 0.5, s + r.w / 2 + 0.5]);
      }
    }
  }
  // Score each opening by how near a street it opens onto; with none, open the outline where it comes nearest a street.
  const streetDist = (x, y) => {
    let d = Infinity;
    for (const r of drivable) for (let j = 0; j + 3 < r.p.length; j += 2) {
      if (Math.abs(r.p[j] - x) > 80 && Math.abs(r.p[j + 2] - x) > 80) continue;
      if (gardenAt((r.p[j] + r.p[j + 2]) / 2, (r.p[j + 1] + r.p[j + 3]) / 2) === G) continue;
      d = Math.min(d, closestOnSegment(x, y, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3])[2]);
    }
    return d;
  };
  if (!gaps.length) {
    let best = 0, bd = Infinity;
    for (let s = 0; s < perimeter; s += 2) {
      const [x, y] = at(s);
      if (bld.get(x, y)) continue;
      const d = streetDist(x, y);
      if (d < bd) { bd = d; best = s; }
    }
    gaps.push([best - 1.3, best + 1.3]);
  }
  gaps.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const g of gaps) {
    const last = merged[merged.length - 1];
    if (last && g[0] <= last[1] + 3) last[1] = Math.max(last[1], g[1]);
    else merged.push(g.slice());
  }
  let main = null, md = Infinity;
  for (const g of merged) {
    const [x, y] = at((g[0] + g[1]) / 2);
    const d = streetDist(x, y);
    if (d < md) { md = d; main = g; }
  }
  if (main && main[1] - main[0] < 2.6) { const m = (main[0] + main[1]) / 2; main[0] = m - 1.3; main[1] = m + 1.3; }
  const inGap = (s) => merged.some((g) => s >= g[0] && s <= g[1]) || merged.some((g) => s + perimeter >= g[0] && s + perimeter <= g[1]) || merged.some((g) => s - perimeter >= g[0] && s - perimeter <= g[1]);
  for (const g of merged) {
    let [x, y, ang] = at((g[0] + g[1]) / 2);
    // Off the street like the wall; a street running on through the garden gets no gate.
    const off = offStreets(x, y);
    if (!off || ((off[0] !== x || off[1] !== y) && !gardenAt(...off))) continue;
    [x, y] = off;
    gardenGates.push(r1(x), r1(y), Math.round(ang * 1000) / 1000, r1(g[1] - g[0]), g === main ? 1 : 0, G.n);
  }
  // The wall itself: runs of samples clear of buildings, water, gates and walls already built.
  let run = [];
  const flush = () => {
    if (run.length >= 4) {
      const pts = run.map((p) => [p[0], p[1]]);
      const keep = pts.map((_, i) => i === 0 || i === pts.length - 1);
      thin(pts, keep, 0, pts.length - 1, 0.05);
      const out = [];
      pts.forEach((p, i) => { if (keep[i]) out.push(r1(p[0]), r1(p[1])); });
      if (out.length >= 4) gardenWalls.push(out);
    }
    run = [];
  };
  // Start at an opening (or anywhere), so a run never wraps past the start.
  const s0 = merged.length ? merged[0][1] : 0;
  for (let k = 0; k <= Math.ceil(perimeter / WALL_STEP); k++) {
    const s = s0 + Math.min(k * WALL_STEP, perimeter);
    let [x, y] = at(s);
    const off = offStreets(x, y);
    // (Moved, it must have moved into the garden, not out across the street.)
    if (!off || ((off[0] !== x || off[1] !== y) && !gardenAt(...off))) { flush(); continue; }
    [x, y] = off;
    let dup = false;
    for (const q of wallPts.near(x, y, 0.8)) if (Math.hypot(q[0] - x, q[1] - y) < 0.8 && q[2] !== G) { dup = true; break; }
    if (inGap(s % perimeter) || bld.get(x, y) || wet.get(x, y) || dup) { flush(); continue; }
    run.push([x, y]);
    wallPts.add(x, y, x, y, [x, y, G]);
  }
  flush();
}
log(`[mini] garden walls: ${gardens.length} gardens, ${gardenWalls.length} runs (${Math.round(gardenWalls.reduce((s, p) => { for (let i = 0; i + 3 < p.length; i += 2) s += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); return s; }, 0))} m), ${gardenGates.length / 6} gates`);

lap('garden paths and hills');
// ---------- garden paths and hills ----------
// The paths in the gardens are narrow stone ways (花街小径) under the trees, not lanes: 1.4 m, their bridges as they
// were (ISSUES G13). And 沧浪亭's earth hill (土山, its pavilion on top, old trees all over it; the satellite, the
// garden's own plan): a smooth mound inside the ring of paths round the pavilion, clear of the pond to the west and
// the halls (面水轩 north, 清香馆 and 明道堂 south). [cx, cy, rx, ry, angle, height] each (Terrain.setMounds).
const GARDEN_PATH = 1.4;
const mounds = [];
{
  let narrowed = 0;
  for (const r of kept) {
    if (r.k !== 4 || r.b || r.w <= GARDEN_PATH) continue;
    const mid = Math.floor(r.p.length / 4) * 2;
    if (!gardenAt(r.p[mid], r.p[mid + 1])) continue;
    r.w = GARDEN_PATH;
    narrowed++;
  }
  log(`[mini] garden paths narrowed to ${GARDEN_PATH} m: ${narrowed}`);
  const pavilion = outBuildings.find((b) => b.n != null && nameOf(b.n) === '沧浪亭');
  const G = gardens.find((g) => g.name === '沧浪亭');
  if (pavilion && G) {
    const [px, py] = ringCentre(pavilion.p);
    // Its long axis east-west like the garden's middle; the pavilion on its east shoulder, as it stands.
    mounds.push(r1(px - 4), r1(py + 0.5), 17, 10, 0.12, 4.5);
    log(`[mini] 沧浪亭 hill at ${r1(px - 4)},${r1(py + 0.5)}`);
  } else log('[mini] 沧浪亭 hill: pavilion or garden not found');
}

lap('garden planting and rockeries');
// ---------- garden planting and rockeries ----------
// The classical gardens are densely planted: bamboo along the white walls,
// pines, maples and osmanthus between the halls, willows and maples by the
// ponds, shrubs everywhere under them; and each has rockeries (假山), hills
// of piled Taihu stone, most of all 狮子林.
const gardenTrees = [];
const rockeries = [];
{
  const taken = new Raster(gridBounds, 0.5);
  for (const b of outBuildings) taken.fill([b.p], 1, 0.6);
  for (const w of waterPolys) taken.fill([w.p, ...(w.hl ?? [])], 1, 0.6);
  for (const w of gardenWalls) taken.strokeLine(w, 1.2);
  for (const r of kept) taken.strokeLine(r.p, r.w / 2 + (r.k === 4 ? 0.4 : 1));
  const nearWet = (x, y, d) => { for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d], [d * 0.7, d * 0.7], [-d * 0.7, d * 0.7], [d * 0.7, -d * 0.7], [-d * 0.7, -d * 0.7]]) if (wet.get(x + dx, y + dy)) return true; return false; };
  const distToRing = (x, y, ring) => {
    let d = Infinity;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) d = Math.min(d, closestOnSegment(x, y, ring[j][0], ring[j][1], ring[i][0], ring[i][1])[2]);
    return d;
  };
  const clearDisc = (x, y, r) => {
    const ring = [];
    for (let k = 0; k < 10; k++) ring.push(x + Math.cos((k / 10) * Math.PI * 2) * r, y + Math.sin((k / 10) * Math.PI * 2) * r);
    return !taken.hits([ring]);
  };
  const pickFrom = (list, u) => list[Math.min(list.length - 1, Math.floor(u * list.length))];
  const WALLSIDE = [TREE.BAMBOO, TREE.BAMBOO, TREE.BAMBOO, TREE.SHRUB, TREE.SHRUB, TREE.OSMANTHUS];
  // (Maples a few only: from above the real gardens are green all over in summer, ISSUES G12.)
  const POND = [TREE.WILLOW, TREE.WILLOW, TREE.MAPLE, TREE.PINE, TREE.OSMANTHUS, TREE.SHRUB, TREE.SHRUB];
  const OPEN = [TREE.PINE, TREE.MAPLE, TREE.OSMANTHUS, TREE.OSMANTHUS, TREE.OSMANTHUS, TREE.SHRUB, TREE.SHRUB, TREE.SHRUB, TREE.SHRUB, TREE.BAMBOO, TREE.BAMBOO];
  // Over them the old trees whose crowns close over the gardens (the satellite: one canopy from wall to wall but for
  // the ponds and the halls' roofs; 香樟, 白皮松, 银杏, 榉树 and 朴树 in the gardens' own lists, ISSUES G12).
  const CANOPY = [TREE.CAMPHOR, TREE.CAMPHOR, TREE.CAMPHOR, TREE.CAMPHOR, TREE.PINE, TREE.PINE, TREE.GINKGO];
  let gi = 0;
  for (const G of gardens) {
    gi++;
    const ring = G.ring;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of ring) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
    const area = polyArea(ring.flat());
    // Rockeries first: open ground near the water, the bigger the garden the more of them.
    const lion = G.name === '狮子林';
    const want = Math.min(lion ? 12 : 7, Math.max(lion ? 6 : 1, Math.round(area / (lion ? 600 : 2200))));
    const cands = [];
    for (let k = 0; k < 1500; k++) {
      const x = minX + hash01(gi * 7919 + k * 3) * (maxX - minX), y = minY + hash01(gi * 7919 + k * 3 + 1) * (maxY - minY);
      if (!pointInRing([x, y], ring)) continue;
      // The compact map's gardens are tight: smaller hills fit between the halls and the ponds.
      const r = (lion ? 1.7 : 2.2) + hash01(gi * 7919 + k * 3 + 2) * (lion ? 3 : 2.6);
      if (distToRing(x, y, ring) < r + 1 || !clearDisc(x, y, r + (lion ? 0.4 : 0.8))) continue;
      const wetBy = nearWet(x, y, r + 3) ? 2 : nearWet(x, y, r + 8) ? 1 : 0;
      cands.push({ x, y, r, score: wetBy + hash01(k + gi) * 0.8 });
    }
    cands.sort((a, b) => b.score - a.score);
    const chosen = [];
    for (const c of cands) {
      if (chosen.length >= want) break;
      // 狮子林's hills crowd together into one maze of stone.
      if (chosen.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < (o.r + c.r) * (lion ? 1.05 : 1.3) + (lion ? 1.2 : 3))) continue;
      chosen.push(c);
    }
    for (const c of chosen) {
      const h = c.r * (0.65 + hash01(c.x * 3 + c.y) * 0.35) + (lion ? 1 : 0);
      rockeries.push(r1(c.x), r1(c.y), r1(c.r), r1(h), Math.floor(hash01(c.x + c.y * 7) * 1000));
      const disc = [];
      for (let k = 0; k < 12; k++) disc.push(c.x + Math.cos((k / 12) * Math.PI * 2) * (c.r + 0.6), c.y + Math.sin((k / 12) * Math.PI * 2) * (c.r + 0.6));
      taken.fill([disc]);
    }
    // The big trees first, on a coarse jittered lattice, clear of the halls, water, walls and paths (their crowns
    // reach over them); the smaller planting keeps off their trunks.
    const STEP_C = 5.5;
    let seed = gi * 100003;
    for (let x = minX + STEP_C / 2; x < maxX; x += STEP_C) {
      for (let y = minY + STEP_C / 2; y < maxY; y += STEP_C) {
        seed++;
        if (hash01(seed) > 0.9) continue;
        const px = x + (hash01(seed + 0.1) - 0.5) * 3.5, py = y + (hash01(seed + 0.2) - 0.5) * 3.5;
        if (!pointInRing([px, py], ring) || distToRing(px, py, ring) < 2.0 || !clearDisc(px, py, 0.5)) continue;
        gardenTrees.push(r1(px), r1(py), Math.round((1.4 + hash01(seed + 0.4) * 0.6) * 100) / 100, pickFrom(CANOPY, hash01(seed + 0.3)));
        const disc = [];
        for (let k = 0; k < 8; k++) disc.push(px + Math.cos((k / 8) * Math.PI * 2) * 1.6, py + Math.sin((k / 8) * Math.PI * 2) * 1.6);
        taken.fill([disc]);
      }
    }
    // Then the planting under them, on a finer jittered lattice.
    const STEP_G = 3.1;
    for (let x = minX + STEP_G / 2; x < maxX; x += STEP_G) {
      for (let y = minY + STEP_G / 2; y < maxY; y += STEP_G) {
        seed++;
        if (hash01(seed) > 0.62) continue;
        const px = x + (hash01(seed + 0.1) - 0.5) * 2.2, py = y + (hash01(seed + 0.2) - 0.5) * 2.2;
        if (!pointInRing([px, py], ring) || taken.get(px, py)) continue;
        const kind = distToRing(px, py, ring) < 2.8 ? pickFrom(WALLSIDE, hash01(seed + 0.3))
          : nearWet(px, py, 3.5) ? pickFrom(POND, hash01(seed + 0.3))
          : pickFrom(OPEN, hash01(seed + 0.3));
        gardenTrees.push(r1(px), r1(py), Math.round((0.75 + hash01(seed + 0.4) * 0.5) * 100) / 100, kind);
      }
    }
  }
  log(`[mini] garden planting: ${gardenTrees.length / TREE_STRIDE} plants, ${rockeries.length / 5} rockeries`);
}

lap('streetscape');
// ---------- streetscape ----------

const ccw = (p) => {
  let s = 0;
  const n = p.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) s += (p[2 * j] - p[2 * i]) * (p[2 * j + 1] + p[2 * i + 1]);
  return s > 0 ? p : unflat(p).reverse().flat();
};
lap('仁恒仓街');
// ---------- 仁恒仓街 ----------
// The shopping quarter built 2019-23 on the 狮子口 prison site between 仓街, 干将东路 and the moat (ISSUES B52). OSM
// still has the prison-era blocks in its south half and only some of the new ones; the infill filled the rest with
// small houses. As the satellite (Esri, traced on a 10 m grid) and the opening photos have it: two-storey blocks laid
// square to its lanes (狮子口, 戴家弄, 三官弄, 塔巷, turned some 11° from east), 30-60 m long, a 6 m passage between
// two rows; a courtyard ringed by four wings between 戴家弄 and 三官弄 (叠翠庭院); in the south-west corner on 仓街
// a square with a grove and 狮子口遗址馆's curving glass-brick pavilion. The houses along 仓街 itself stay.
// Blocks in a local frame of real metres: u along the lanes from (1300, 75), v across; each band's v limits follow
// its lanes where the block stands.
let renhengSquare = null, renhengGrove = null;
/** 仁恒仓街's site (compact map), and its local frame (real metres along and across its lanes) to the compact map, for its fixtures (B70). */
let renhengSite = null, renhengAt = null;
const RENHENG = {
  origin: [1300, 75], ang: (11 * Math.PI) / 180, h: 10, margin: 6, passage: 6,
  // [south lane, north lane, rows: [[u0, u1], ...] for one row, or { south: [...], north: [...] } for two]
  bands: [
    ['狮子口', '戴家弄', { south: [[74, 104], [108, 166], [170, 196]], north: [[74, 104], [132, 160], [164, 196]] }],
    ['戴家弄', '三官弄', { whole: [[40, 66]], south: [[70, 116]], north: [[70, 116]], court: [121, 196] }],
    ['三官弄', '塔巷', { south: [[40, 66], [70, 100], [104, 140], [144, 192]], north: [[40, 66], [70, 100], [104, 140], [144, 192]] }],
    ['塔巷', null, { whole: [[40, 70], [74, 110], [114, 150], [154, 185]] }],
  ],
  // The footway along the north side (unnamed in OSM); 狮子口遗址馆 (u, v, radii); the square. West of u 34 the
  // houses along 仓街 and the lane behind them stay (the satellite: a row of old roofs, then a passage).
  northRoad: [[1275, 395], [1423, 427]], museum: [57, 21, 12, 11], square: [18, 72, -12, 62], clear: { u0: 34, u1: 200, v0: -15 },
};
{
  const R = RENHENG, c = Math.cos(R.ang), sn = Math.sin(R.ang), [ox, oy] = R.origin;
  const toWorld = (u, v) => [ox + u * c - v * sn, oy + u * sn + v * c];
  const toLocal = (x, y) => [(x - ox) * c + (y - oy) * sn, -(x - ox) * sn + (y - oy) * c];
  // A lane's v where it passes u (its real polyline, in the local frame).
  const laneV = (name, u) => {
    const pts = (name ? core.roads.filter((r) => core.names[r.n] === name).flatMap((r) => unflat(r.p)) : R.northRoad).map(([x, y]) => toLocal(x, y)).sort((a, b) => a[0] - b[0]);
    if (u <= pts[0][0]) return pts[0][1];
    for (let i = 0; i + 1 < pts.length; i++) if (u <= pts[i + 1][0]) return pts[i][1] + ((pts[i + 1][1] - pts[i][1]) * (u - pts[i][0])) / (pts[i + 1][0] - pts[i][0] || 1);
    return pts[pts.length - 1][1];
  };
  const quad = (u0, u1, v0s, v0e, v1s, v1e) => [toWorld(u0, v0s), toWorld(u1, v0e), toWorld(u1, v1e), toWorld(u0, v1s)];
  const blocks = [];
  for (const [south, north, rows] of R.bands) {
    // v limits of the band at u: inside the lanes by the margin; the two rows split by the passage.
    const lo = (u) => laneV(south, u) + R.margin, hi = (u) => laneV(north, u) - R.margin;
    const mid = (u) => (lo(u) + hi(u)) / 2;
    for (const [u0, u1] of rows.whole ?? []) blocks.push(quad(u0, u1, lo(u0), lo(u1), hi(u0), hi(u1)));
    for (const [u0, u1] of rows.south ?? []) blocks.push(quad(u0, u1, lo(u0), lo(u1), mid(u0) - R.passage / 2, mid(u1) - R.passage / 2));
    for (const [u0, u1] of rows.north ?? []) blocks.push(quad(u0, u1, mid(u0) + R.passage / 2, mid(u1) + R.passage / 2, hi(u0), hi(u1)));
    if (rows.court) {
      // Four wings 12 m deep round an open court.
      const [u0, u1] = rows.court, d = 12;
      blocks.push(quad(u0, u1, lo(u0), lo(u1), lo(u0) + d, lo(u1) + d));
      blocks.push(quad(u0, u1, hi(u0) - d, hi(u1) - d, hi(u0), hi(u1)));
      blocks.push(quad(u0, u0 + d, lo(u0) + d + 0.5, lo(u0 + d) + d + 0.5, hi(u0) - d - 0.5, hi(u0 + d) - d - 0.5));
      blocks.push(quad(u1 - d, u1, lo(u1 - d) + d + 0.5, lo(u1) + d + 0.5, hi(u1 - d) - d - 0.5, hi(u1) - d - 0.5));
    }
  }
  // Clear the site: everything whose centre is inside it (from 26 m east of 仓街's line, the square's corner from 18 m),
  // the site drawn round in real metres and warped.
  const { u0: cu0, u1: cu1, v0: cv0 } = R.clear, [sq0, , , sq3] = R.square;
  const outline = [[sq0, cv0], [cu1, cv0], [cu1, laneV(null, cu1)], [cu0, laneV(null, cu0)], [cu0, sq3], [sq0, sq3]].map(([u, v]) => toWorld(u, v));
  const site = unflat(warpFlat(outline.flat(), true, 3));
  const inSite = ([x, y]) => pointInRing([x, y], site);
  // (Its fixtures' reach: to the lane along the inner canal, past the cleared site.)
  renhengSite = unflat(warpFlat([[sq0, cv0 - 4], [cu1 + 18, cv0 - 4], [cu1 + 18, laneV(null, cu1) + 4], [cu0, laneV(null, cu0) + 4], [cu0, sq3], [sq0, sq3]].map(([u, v]) => toWorld(u, v)).flat(), true, 3));
  renhengAt = (u, v) => warp(...toWorld(u, v));
  renhengAt.laneV = laneV;
  // (Marked, not taken out yet: the streetscape seeds each building's shops by its place in the list, so the rest of
  // the town keeps its shops and parked cars only if every other building keeps its place. Taken out once numbered.)
  let cleared = 0;
  for (const b of outBuildings) {
    if (b.n != null || b === station) continue;
    if (inSite(ringCentre(b.p))) { b.gone = true; cleared++; }
  }
  for (const h of outHouses) if (inSite([h[0], h[1]])) { h.gone = true; cleared++; }
  // The new blocks, warped; a block reaching onto a lane after the warp is trimmed back a metre at a time.
  let placed = 0, trimmed = 0, dropped = 0;
  for (const q of blocks) {
    let ring = q, ok = false;
    for (let k = 0; k < 6 && !ok; k++) {
      const p = warpFlat(ring.flat(), true, 4);
      if (intrusion(p).d <= STREET_TOL) { outBuildings.push({ p, h: R.h, s: STYLE.COMMERCIAL, rh: 1 }); ok = true; if (k) trimmed++; break; }
      // Shrink 1 m towards the centre all round.
      const cx = ring.reduce((a, p2) => a + p2[0], 0) / 4, cy = ring.reduce((a, p2) => a + p2[1], 0) / 4;
      ring = ring.map(([x, y]) => { const L = Math.hypot(x - cx, y - cy); return [x - ((x - cx) / L) * 1.4, y - ((y - cy) / L) * 1.4]; });
    }
    if (ok) placed++; else dropped++;
  }
  // 狮子口遗址馆: an oval pavilion of glass brick, 8 m.
  const [mu, mv, ra, rb] = R.museum, oval = [];
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; oval.push(toWorld(mu + Math.cos(a) * ra, mv + Math.sin(a) * rb)); }
  outBuildings.push({ p: warpFlat(oval.flat(), true, 4), h: 8, s: STYLE.COMMERCIAL, rh: 2, ns: 1 });
  // The square on 仓街: paved, a grove in it (planted after the streetscape).
  const [su0, su1, sv0, sv1] = R.square;
  renhengSquare = warpFlat([toWorld(su0, sv0), toWorld(su1, sv0), toWorld(su1, sv1), toWorld(su0, sv1)].flat(), true, 4);
  plazas.push({ p: renhengSquare, pv: 1 });
  renhengGrove = { at: warp(...toWorld(42, 32)), r: 13 };
  log(`[mini] 仁恒仓街: ${cleared} old buildings and houses cleared, ${placed} blocks (${trimmed} trimmed off the lanes, ${dropped} dropped), 狮子口遗址馆, a square`);
}
lap('补做的地标');
// ---------- 补做的地标 (ISSUES B60) ----------
// The landmarks the compact map had left as generic houses (ISSUES B59; the user, 10-08: 苏州图书馆, 苏州市体育场,
// 甲辰巷砖塔, 苏州大学's old campus (东吴大学旧址), 织造署旧址 (十中), 苏州公园, 定慧寺, 吴宫泛太平洋), made as
// 仁恒仓街 was: each site cleared where it stands (marked, taken out once numbered, so the rest of the town keeps its
// shops and parked cars), the landmark laid out in a frame set on the streets round it. The compact map's blocks are
// about half size, and so are these, but for their heights, steps and doors.
const CIVIC_LOOK = { STONE: 1, WHITE: 2, COLONIAL: 3, CLOCK: 4, STAND: 5, ASHLAR: 6, TOILET: 7, TOILET_OLD: 8, SUBSTATION: 9 };
/** Roof kinds (src/world/types.ts RoofKind). */
const ROOF = { GABLE: 0, HIP: 1, HIP_GABLE: 3, DOUBLE_HIP_GABLE: 5 };
const civic = { stadium: [], courts: [], fences: [], gates: [], peaks: [], steps: [] };
/** Trees the landmarks bring ([x, y, scale, kind] each, planted after the streetscape), and the rings the streetscape's trees, lamps and parked cars keep out of. */
const civicTrees = [];
const civicKeepOut = [];
/** Walls laid once the 现实表 rows stand (城隍庙's west wall, B152): functions, run after the quarters' lateWalls. */
const templeLateWalls = [];
/** The cleared sites themselves: no courtyard walls or yard trees go up in them afterwards. */
const civicSites = [];
{
  const r3 = (v) => Math.round(v * 1000) / 1000;
  /** The point on a named road (any carriageway) nearest (x, y): where, its direction, and its reach (half width and pavement). */
  const nearestOn = (name, x, y, filter = () => true) => {
    let best = null;
    for (const r of kept) {
      if (keyOf(r) !== name || !filter(r)) continue;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4);
        const [px, py, d] = closestOnSegment(x, y, ax, ay, bx, by);
        if (best && d >= best.d) continue;
        const L = Math.hypot(bx - ax, by - ay) || 1;
        best = { x: px, y: py, d, ux: (bx - ax) / L, uy: (by - ay) / L, reach: r.w / 2 + frontOf(r), p: r.p, j, r };
      }
    }
    return best;
  };
  /** A frame: origin, unit u, and w to its left; `at` gives map points. Turned so +w points at (tx, ty). */
  const frame = (ox, oy, ux, uy, tx, ty) => {
    if (tx !== undefined && (tx - ox) * -uy + (ty - oy) * ux < 0) { ux = -ux; uy = -uy; }
    return { ox, oy, ux, uy, ang: Math.atan2(uy, ux), at: (u, w) => [ox + ux * u - uy * w, oy + uy * u + ux * w], uw: (x, y) => [(x - ox) * ux + (y - oy) * uy, -(x - ox) * uy + (y - oy) * ux] };
  };
  const rectRing = (F, u0, u1, w0, w1) => [F.at(u0, w0), F.at(u1, w0), F.at(u1, w1), F.at(u0, w1)].flat().map(r1);
  const roofOf = (F, u0, u1, w0, w1, kind) => {
    const [cx, cy] = F.at((u0 + u1) / 2, (w0 + w1) / 2), hl = (u1 - u0) / 2, hw = (w1 - w0) / 2;
    return hl >= hw ? [r1(cx), r1(cy), r3(F.ang), r2(hl), r2(hw), kind] : [r1(cx), r1(cy), r3(F.ang + Math.PI / 2), r2(hw), r2(hl), kind];
  };
  /** A road's near edge (its reach in) across frame F at u: the w of its polyline there, toward the frame's origin side. */
  const edgeW = (F, name, u, side = -1) => {
    const pts = kept.filter((r) => keyOf(r) === name).flatMap((r) => unflat(r.p).map(([x, y]) => [...F.uw(x, y), r.w / 2 + frontOf(r)]));
    let best = null;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ua, wa, ra] = pts[i], [ub, wb] = pts[i + 1];
      if ((ua - u) * (ub - u) > 0 || ua === ub) continue;
      const w = wa + ((wb - wa) * (u - ua)) / (ub - ua) + side * ra;
      if (!best || Math.abs(w) < Math.abs(best)) best = w;
    }
    return best;
  };
  const KEEP = new Set([STYLE.PAGODA, STYLE.MUSEUM, STYLE.GARDEN, STYLE.PAVILION, STYLE.STATION]);
  /** Clears a site (a compact-map ring): the buildings and houses whose centres are in it, the street walls along it. */
  const clearSite = (ring, keep = () => false) => {
    civicSites.push(ring);
    const R = unflat(ring);
    let n = 0;
    for (const b of outBuildings) {
      if (b === station || b.gone || b.civic || KEEP.has(b.s) || keep(b)) continue;
      if (pointInRing(ringCentre(b.p), R)) { b.gone = true; n++; }
    }
    for (const h of outHouses) if (!h.gone && !keep(h) && pointInRing([h[0], h[1]], R)) { h.gone = true; n++; }
    const w = frontage.walls;
    for (let i = w.length - 5; i >= 0; i -= 5) if (pointInRing([(w[i] + w[i + 2]) / 2, (w[i + 1] + w[i + 3]) / 2], R)) { w.splice(i, 5); n++; }
    return n;
  };
  /**
   * Puts down a building in frame F (u0..u1 × w0..w1), shrinking it a metre all round at a time while it reaches onto
   * a street; `roof`: a pitched roof of that kind over it. Returns the record (null if it never fitted).
   */
  const placeBox = (F, [u0, u1, w0, w1], h, extra, roof, quiet = false, slide = 0) => {
    let why = '';
    // Where the real place is taken by a street: slid up to `slide` metres, nearest first; then shrunk.
    const shifts = [[0, 0]];
    for (let r = 1.5; r <= slide; r += 1.5) for (let k = 0; k < 8; k++) shifts.push([Math.round(Math.cos((k * Math.PI) / 4) * r * 10) / 10, Math.round(Math.sin((k * Math.PI) / 4) * r * 10) / 10]);
    for (let k = 0; k < 6; k++) {
      for (const [su, sw] of k ? [[0, 0]] : shifts) {
        const a = u0 + k + su, b = u1 - k + su, c = w0 + k + sw, d = w1 - k + sw;
        if (b - a < 2 || d - c < 2) break;
        const p = rectRing(F, a, b, c, d);
        const hit = intrusion(p);
        if (hit.d > STREET_TOL) { why = `压路 ${hit.d.toFixed(1)} m`; continue; }
        const R = unflat(p);
        // (A clock tower stands in its hall.)
        // (A 现实表 row's house crossed like a plus, no corner of either inside the other, too: a hand-placed block laid
        // after the tables had stood across 牛角浜 西7's 3 m deep house and the check took it for the row's, E4.)
        if (extra.lm !== CIVIC_LOOK.CLOCK && outBuildings.some((q) => q.civic && !q.gone && (unflat(q.p).some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, unflat(q.p))) || (q.tr && ringsOverlap(unflat(q.p), R))))) { why = '和别的楼重叠'; continue; }
        const o = { p, h, ns: 1, civic: true, ...extra };
        if (roof !== undefined) o.g = roofOf(F, a, b, c, d, roof);
        outBuildings.push(o);
        return o;
      }
    }
    if (!quiet) log(`[mini] 补做的地标: ${extra.n != null ? nameOf(extra.n) : '一栋'} 放不下（${why || '太小'}，${u0.toFixed(1)}..${u1.toFixed(1)} × ${w0.toFixed(1)}..${w1.toFixed(1)}）`);
    return null;
  };
  const civicBox = (F, box, h, lm, name, roof, extra = {}, quiet = false, slide = 0) => placeBox(F, box, h, { s: STYLE.CIVIC, lm, ...(name ? { n: nameIndex(name) } : {}), ...extra }, roof, quiet, slide);
  /** Street wall pieces (2 m, as along 竹辉路, B37) from (u0, w) to (u1, w) in F, colour as WALL_COLOR (1 yellow, 2 white). */
  const wallAlong = (F, u0, u1, w, color, gaps = []) => {
    for (let u = u0; u < u1 - 0.3; u += 2) {
      const e = Math.min(u + 2, u1);
      if (gaps.some(([g0, g1]) => e > g0 && u < g1)) continue;
      const [ax, ay] = F.at(u, w), [bx, by] = F.at(e, w);
      frontage.walls.push(r1(ax), r1(ay), r1(bx), r1(by), color);
    }
  };
  const tree = (F, u, w, scale, kind) => { const [x, y] = F.at(u, w); civicTrees.push(r1(x), r1(y), r2(scale), kind); };
  const pond = (F, u0, u1, w0, w1, n = 12) => {
    // An irregular oval pond.
    const p = [], cu = (u0 + u1) / 2, cw = (w0 + w1) / 2, ru = (u1 - u0) / 2, rw = (w1 - w0) / 2;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2, j = 0.85 + hash01(k * 7 + u0 * 3 + w0) * 0.25;
      p.push(...F.at(cu + Math.cos(a) * ru * j, cw + Math.sin(a) * rw * j));
    }
    const ring = p.map(r1);
    waterPolys.push({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat() });
    return ring;
  };
  const lawn = (ring, k = 0, name) => green.push({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat(), k, ...(name ? { n: nameIndex(name) } : {}) });
  const fromReal = (x, y) => warp(x, y);
  /** A frame on the named street nearest the real point, +w toward it; F.w0 is the pavement's back there (as B78's streetFrame). */
  /** streetFrameAt on the street's main line (its lowest class k) where lines of different classes share its name, as
   * frontage-check frames a 现实表 row: 廖家巷's old lane 10 m from the new road (sweep-plan 第 5 步). */
  /** Whether the point is beside the way (its nearest point on it not one of the way's two ends). */
  const alongside = (p, x, y) => {
    let best = null;
    for (let j = 0; j + 3 < p.length; j += 2) { const q = closestOnSegment(x, y, ...p.slice(j, j + 4)); if (!best || q[2] < best[2]) best = q; }
    const n = p.length;
    return !(Math.hypot(best[0] - p[0], best[1] - p[1]) < 0.01 || Math.hypot(best[0] - p[n - 2], best[1] - p[n - 1]) < 0.01);
  };
  const tableFrameAt = (street, realX, realY) => {
    const [mx, my] = warp(realX, realY);
    const any = nearestOn(street, mx, my);
    if (!any) return null;
    let k = Infinity;
    // (Not a way of the name the point is only off the end of — 观巷's lane round the car park, which ends 25 m north
    // of the footway the rows stand on, E5: frontage-check's frameAt the same.)
    for (const r of kept) if (keyOf(r) === street && !r.u && r.k < k && alongside(r.p, mx, my)) for (let j = 0; j + 3 < r.p.length; j += 2) if (closestOnSegment(mx, my, ...r.p.slice(j, j + 4))[2] < any.d + 25) { k = r.k; break; }
    const R = nearestOn(street, mx, my, (r) => r.k === k && !r.u) ?? any;
    // (Square to the way over 3 m either side where the nearest piece is a short jog: wayDirAt; frontage-check the same.)
    const [dux, duy] = wayDirAt(R.p, R.j, R.x, R.y);
    const F0 = frame(R.x, R.y, dux, duy, mx, my);
    // (Away from the street's other half where it has two: the river between 干将路's halves got the houses, T47;
    // frontage-check's frameAt the same.)
    const F = frame(R.x, R.y, ...awayFromOtherHalf(kept.filter((q) => keyOf(q) === street), R.r, R.x, R.y, F0.ux, F0.uy));
    F.w0 = R.reach + 0.4;
    return F;
  };
  const streetFrameAt = (street, realX, realY) => {
    const [mx, my] = warp(realX, realY);
    const R = nearestOn(street, mx, my);
    if (!R) return null;
    const F = frame(R.x, R.y, R.ux, R.uy, mx, my);
    F.w0 = R.reach + 0.4;
    return F;
  };
  const stats = [];

  // ----- 苏州图书馆 (人民路 858 号, 2001): Commons 2015, 百度全景 人民路 2022-09, satellite. -----
  // North: the main building, light stone, four storeys and a set-back top under thin grey slabs, its glass entrance
  // up wide granite steps from a forecourt on 人民路. In the middle 天香小筑, a garden of halls and a pond. Along
  // 人民路 there, a white wall with grey coping. South: the paved 知识广场, a white wing on its east side (lecture
  // hall, children's library) and one along its south edge. Trees round the square.
  {
    const SITE = [[-129, -934], [-103, -1128], [-19, -1124], [-27, -933]];
    const site = warpFlat(SITE.flat(), true, 3);
    const [cx, cy] = ringCentre(site);
    const R = nearestOn('人民路', cx, cy);
    const F = frame(R.x, R.y, R.ux, R.uy, cx, cy);
    let uMin = Infinity, uMax = -Infinity;
    for (let i = 0; i < site.length; i += 2) { const [u] = F.uw(site[i], site[i + 1]); uMin = Math.min(uMin, u); uMax = Math.max(uMax, u); }
    // u runs along 人民路; which end is north?
    const northSign = F.at(1, 0)[1] > F.oy ? 1 : -1;
    const uN = northSign > 0 ? uMax - 1 : uMin + 1, uS = northSign > 0 ? uMin + 1 : uMax - 1, du = -northSign;
    const along = (a, b) => [uN + du * a, uN + du * b].sort((p, q) => p - q);
    const w0 = R.reach + 0.4;
    const far = (a, b) => Math.min(...[a, (a + b) / 2, b].map((t) => (edgeW(F, '张思良巷', uN + du * t, -1) ?? w0 + 44) - 0.8));
    const len = Math.abs(uS - uN);
    const cleared = clearSite(rectRing(F, Math.min(uN, uS) - 1, Math.max(uN, uS) + 1, w0 - 1, far(0, len) + 1));
    // The main building and its steps.
    const mainB = [0, Math.min(30, len * 0.32)], wm0 = w0 + 8, wm1 = Math.min(far(...mainB) - 1, wm0 + 34);
    const main = civicBox(F, [...along(...mainB), wm0, wm1], 16, CIVIC_LOOK.STONE, '苏州图书馆');
    if (main) {
      const [sx, sy] = F.at(uN + du * (mainB[0] + mainB[1]) / 2, wm0 - 0.05);
      civic.steps.push(r1(sx), r1(sy), r3(F.ang - Math.PI / 2), 6.5, 4.5, 1.35);
      plazas.push({ p: rectRing(F, ...along(...mainB), w0, wm0), pv: 1 });
      civicKeepOut.push(rectRing(F, ...along(...mainB), w0 - 0.2, wm0));
    }
    // 天香小筑.
    const g0 = mainB[1] + 3, g1 = Math.min(g0 + 18, len * 0.55);
    const gw0 = w0 + 9, gw1 = far(g0, g1) - 1;
    lawn(rectRing(F, ...along(g0, g1), w0 + 2, gw1), 1, '天香小筑');
    pond(F, ...along(g0 + 6, g1 - 3), gw0 + 4, gw0 + 14);
    placeBox(F, [...along(g0 + 1, g0 + 6.5), gw1 - 13, gw1 - 2], 4.6, { s: STYLE.GARDEN, n: nameIndex('天香小筑') }, 3);
    placeBox(F, [...along(g1 - 4.5, g1 - 1.5), gw1 - 6, gw1 - 3], 3.6, { s: STYLE.PAVILION });
    { const [rx, ry] = F.at(uN + du * (g0 + 4), gw0 + 1); rockeries.push(r1(rx), r1(ry), 2, 2.4, 511); }
    for (const [t, w, k] of [[g0 + 2, gw0 - 4, TREE.OSMANTHUS], [g1 - 2, gw0 - 4, TREE.CAMPHOR], [g0 + 9, gw1 - 3, TREE.MAPLE], [g1 - 1, gw0 + 18, TREE.OSMANTHUS], [g0 + 1, gw1 - 16, TREE.PINE]]) tree(F, uN + du * t, w, 0.75, k);
    wallAlong(F, ...along(g0 - 1, g1 + 1), w0 + 0.8, 2);
    // The square, its wings, its trees.
    const s0 = g1 + 2, s1 = len;
    const eastW = Math.max(w0 + 26, far(s0, s1) - 16);
    plazas.push({ p: rectRing(F, ...along(s0, s1 - 9), w0, eastW - 2), pv: 1 });
    civicKeepOut.push(rectRing(F, ...along(s0, s1 - 9), w0 - 0.2, eastW - 2));
    civicBox(F, [...along(s0, s1 - 1), eastW, far(s0, s1) - 0.5], 10, CIVIC_LOOK.WHITE, null, ROOF.HIP);
    civicBox(F, [...along(s1 - 8.5, s1 - 0.5), w0 + 3, eastW - 3], 8, CIVIC_LOOK.WHITE, null, ROOF.GABLE);
    for (let t = s0 + 3; t < s1 - 11; t += 7) tree(F, uN + du * t, eastW - 4, 0.8, TREE.CAMPHOR);
    for (let w = w0 + 4; w < eastW - 6; w += 7) tree(F, uN + du * (s1 - 11), w, 0.8, TREE.CAMPHOR);
    stats.push(`图书馆 ${cleared} 栋清掉`);
  }

  // ----- 苏州市体育场 (五卅路, inside 环体路): satellite, 百度全景 环体路 2019-04, 五卅路 2022-11. -----
  // The ring road's inside, less the shops along 五卅路 (the east stand's back): the main stand on the west, its
  // offices and shops to the street, blue seats under a steel roof to the field; a red track round the pitch.
  {
    const ring = kept.filter((r) => nameOf(r.n) === '环体路').flatMap((r) => unflat(r.p));
    if (ring.length) {
      const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
      const yN = Math.max(...ys), yS = Math.min(...ys), xW = Math.min(...xs);
      const ym = (yN + yS) / 2;
      const W5 = nearestOn('五卅路', xW + 60, ym);
      // North along 五卅路, +w west.
      const F = frame(W5.x, W5.y, W5.uy > 0 ? W5.ux : -W5.ux, W5.uy > 0 ? W5.uy : -W5.uy, xW, ym);
      const reach = 3 + 1.2;
      const [, wWest] = F.uw(xW + reach, ym), [uNorth] = F.uw(W5.x, yN - reach), [uSouth] = F.uw(W5.x, yS + reach);
      const wEast = W5.reach + 13;
      const cleared = clearSite(rectRing(F, uSouth, uNorth, wEast, wWest), (b) => !Array.isArray(b) && (b.n != null));
      const standD = 8.5, gap = 1.2, hw = Math.min(19, (wWest - wEast - standD - gap) / 2), hl = (uNorth - uSouth) / 2 - 0.8;
      const cu = (uNorth + uSouth) / 2, cw = wEast + hw;
      const [scx, scy] = F.at(cu, cw);
      civic.stadium.push(r1(scx), r1(scy), r3(F.ang), r2(hl), r2(hw), 4.9, 0);
      civicKeepOut.push(rectRing(F, cu - hl - 1, cu + hl + 1, cw - hw - 1, cw + hw + 1));
      // The main stand on the west, along the straight, as long as the ring road's corners let it be; its field
      // edge is the first (east) side.
      let st = null;
      for (let sl = Math.min(hl - hw + 6, hl - 3); sl >= 14 && !st; sl -= 2) st = civicBox(F, [cu - sl, cu + sl, cw + hw + gap, cw + hw + gap + standD], 9, CIVIC_LOOK.STAND, '苏州市体育场', undefined, {}, sl > 15);
      if (st) st.lmf = 0;
      stats.push(`体育场 ${cleared} 栋清掉，跑道 ${Math.round(2 * hl)}×${Math.round(2 * hw)} m`);
    }
  }

  // ----- 甲辰巷砖塔 (国保, Commons 2012 and 2023): a little octagonal brick pagoda, five storeys, 6.8 m, 1.2 m across, in
  // its own paved yard behind an iron railing among the houses off 甲辰巷. -----
  {
    let [x, y] = fromReal(1344, -117);
    const L = nearestOn('甲辰巷', x, y);
    // (Its yard, 4.5 m either way, clear of the lane and its pavement: 8 m off the middle had the railing's corner in
    // the lane, invariants.mjs T34.)
    const off = L ? Math.max(8, L.reach + 5) : 8;
    if (L && L.d < off) {
      const nx = L.d > 0.5 ? (x - L.x) / L.d : -L.uy, ny = L.d > 0.5 ? (y - L.y) / L.d : L.ux;
      x = L.x + nx * off; y = L.y + ny * off;
    }
    let F = frame(x, y, L ? L.ux : 1, L ? L.uy : 0);
    // (Where the lane bends a corner of the yard still reached it: push the yard off each corner too near, T34.)
    for (let k = 0; k < 6 && L; k++) {
      let worst = null;
      for (const [u, w] of [[-4.5, -4.5], [4.5, -4.5], [4.5, 4.5], [-4.5, 4.5]]) {
        const [cx, cy] = F.at(u, w), C = nearestOn('甲辰巷', cx, cy);
        if (C && C.d < C.reach + 0.5 && (!worst || C.d - C.reach < worst.gap)) worst = { gap: C.d - C.reach, C, cx, cy };
      }
      if (!worst) break;
      const { C, cx, cy } = worst, need = C.reach + 0.6 - C.d, d = Math.max(C.d, 0.01);
      x += ((cx - C.x) / d) * need; y += ((cy - C.y) / d) * need;
      F = frame(x, y, L.ux, L.uy);
    }
    const yard = rectRing(F, -4.5, 4.5, -4.5, 4.5);
    const cleared = clearSite(rectRing(F, -5.5, 5.5, -5.5, 5.5));
    plazas.push({ p: yard, pv: 1 });
    civicKeepOut.push(yard);
    const oct = [];
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + Math.PI / 8; oct.push(r1(x + Math.cos(a) * 0.85), r1(y + Math.sin(a) * 0.85)); }
    outBuildings.push({ p: oct, h: 6.8, s: STYLE.PAGODA, pg: [r1(x), r1(y), 0.6, 5, 4], n: nameIndex('甲辰巷砖塔'), civic: true });
    // The railing round the yard, the gate on the lane's side left open.
    const side = L ? F.uw(L.x, L.y)[1] : -10;
    for (const [a, b] of [[[-4.5, -4.5], [4.5, -4.5]], [[4.5, -4.5], [4.5, 4.5]], [[4.5, 4.5], [-4.5, 4.5]], [[-4.5, 4.5], [-4.5, -4.5]]]) {
      const mid = (a[1] + b[1]) / 2;
      if ((side < 0 && mid < -4) || (side > 0 && mid > 4)) {
        // Two short runs either side of a 2 m gate.
        for (const [p, q] of [[a, [(a[0] + b[0]) / 2 - 1, (a[1] + b[1]) / 2]], [[(a[0] + b[0]) / 2 + 1, (a[1] + b[1]) / 2], b]]) civic.fences.push(...F.at(...p).map(r1), ...F.at(...q).map(r1));
      } else civic.fences.push(...F.at(...a).map(r1), ...F.at(...b).map(r1));
    }
    for (const [u, w] of [[-3.2, 3.2], [3.2, 3.2]]) tree(F, u, w, 0.45, TREE.OSMANTHUS);
    stats.push(`甲辰巷砖塔 ${cleared} 栋清掉`);
  }

  // ----- 东吴大学旧址 (苏州大学天赐庄校区): Commons (林堂), 百度全景 十梓街 2016, satellite. -----
  // 林堂 (1903, the clock tower) on the north side of the big lawn, between 钟楼西路 and 钟楼东路: three storeys of
  // grey brick with red-brick arcades, the square tower in the middle of the lawn front; tall conifers either side.
  // The old halls round the lawn as the satellite has them: 精蕴楼 and 维格堂 on the west, 维正楼, 子实堂 and 精正楼 on the east.
  {
    const [tx, ty] = fromReal(1575, -790);
    const Wr = nearestOn('钟楼西路', tx, ty), Er = nearestOn('钟楼东路', tx, ty);
    if (Wr && Er) {
      // u east along the line between the two lanes, w north.
      const ex = Er.x - Wr.x, ey = Er.y - Wr.y, L = Math.hypot(ex, ey);
      const F = frame(Wr.x, Wr.y, ex / L, ey / L, Wr.x, Wr.y + 10);
      const [, wT] = F.uw(tx, ty);
      const u0 = Wr.reach + 0.6, u1 = L - Er.reach - 0.6;
      const lawnGreen = green.find((g) => g.k === 0 && pointInRing(F.at((u0 + u1) / 2, wT - 25), unflat(g.p)));
      let lawnTop = wT - 14;
      if (lawnGreen) for (let i = 0; i < lawnGreen.p.length; i += 2) lawnTop = Math.max(lawnTop, Math.min(wT - 6, F.uw(lawnGreen.p[i], lawnGreen.p[i + 1])[1]));
      const front = lawnTop + 4, depth = 12;
      const cleared = clearSite(rectRing(F, u0 - 0.5, u1 + 0.5, lawnTop + 0.5, (edgeW(F, '东吴路', (u0 + u1) / 2, -1) ?? front + 34) - 0.5));
      const mid = (u0 + u1) / 2, half = Math.min(15, (u1 - u0) / 2 - 0.5);
      civicBox(F, [mid - half, mid + half, front, front + depth], 13, CIVIC_LOOK.COLONIAL, '林堂', ROOF.HIP);
      civicBox(F, [mid - 2.6, mid + 2.6, front - 1.2, front + 4], 23, CIVIC_LOOK.CLOCK, '钟楼');
      lawn(rectRing(F, u0, u1, lawnTop - 1, front - 0.5), 0);
      // The lawn stays open (Commons: 大草坪), but for the conifers before 林堂.
      civicKeepOut.push(rectRing(F, u0, u1, lawnTop - 1, front - 0.5));
      if (lawnGreen) civicKeepOut.push(lawnGreen.p);
      plazas.push({ p: rectRing(F, mid - 4, mid + 4, lawnTop - 0.6, front - 1.2) });
      for (const s of [-1, 1]) {
        tree(F, mid + s * 6.5, front - 2.5, 1.25, TREE.PINE);
        tree(F, mid + s * (half - 1.5), front - 2.5, 1.1, TREE.PINE);
      }
      for (let w = front + depth + 4; w < front + depth + 20; w += 7) for (const u of [u0 + 3, mid - 6, mid + 6, u1 - 3]) tree(F, u, w, 0.95, TREE.CAMPHOR);
      // The halls round the lawn, each at its own place in the real town, turned square with 林堂.
      const halls = [['精蕴楼', 1494, -790, 16, 13, 12], ['维格堂', 1530, -881, 14, 10, 10], ['维正楼', 1638, -820, 17, 11, 13], ['子实堂', 1640, -858, 15, 10, 10], ['精正楼', 1675, -846, 10, 10, 10]];
      let n = 0;
      for (const [name, rx, ry, a, b, h] of halls) {
        const [hx, hy] = fromReal(rx, ry), [hu, hw] = F.uw(hx, hy);
        const box = [hu - a / 2, hu + a / 2, hw - b / 2, hw + b / 2];
        n += clearSite(rectRing(F, box[0] - 2, box[1] + 2, box[2] - 2, box[3] + 2), (q) => !Array.isArray(q) && q.civic);
        if (civicBox(F, box, h, CIVIC_LOOK.COLONIAL, name, ROOF.HIP, {}, false, 6)) {
          for (const s of [-1, 1]) tree(F, hu + s * (a / 2 + 2.5), hw - b / 2 - 2, 0.9, TREE.CAMPHOR);
          lawn(rectRing(F, box[0] - 2, box[1] + 2, box[2] - 2, box[3] + 2), 0);
        }
      }
      // 东吴大学's old gate (老校门, Commons): a granite gateway of three openings on the axis at the lawn's south end,
      // where the old drive came in from 十梓街 (ISSUES B78).
      { const [gx, gy] = F.at(mid, lawnTop - 2.5); archways.push(r1(gx), r1(gy), Math.round(F.ang * 1000) / 1000, 9, 0); }
      stats.push(`东吴大学 ${cleared + n} 栋清掉`);
    }
  }

  // ----- 织造署旧址 (苏州十中, 带城桥下塘 18 号): OSM's outline of the school, satellite; 瑞云峰 from Commons. -----
  // In the west, the old palace garden (西花园): trees close round a pond with 瑞云峰, 5 m of Taihu stone, on its
  // bank, a rockery, a pavilion. 振华堂 of the 振华 girls' school, a long dark-roofed hall east of the garden, and a
  // red-roofed one beyond; a white teaching block on 孔付司巷; in the east part the sports ground, a blue track round
  // the pitch, a blue court south of it.
  {
    const CAMPUS = [[809, -1019], [821, -1123], [956, -1118], [948, -1064], [1003, -1053], [1009, -1046], [1006, -1027], [1051, -1018], [1056, -1057], [1099, -1052], [1103, -1093], [1142, -1089], [1136, -1023], [1196, -1018], [1191, -931], [1073, -941], [986, -967], [928, -962], [817, -984]];
    const site = warpFlat(CAMPUS.flat(), true, 3);
    // A frame square with 孔付司巷 (u east, w north), set at the warped corner of the garden.
    const [ax, ay] = fromReal(830, -1000), [bx, by] = fromReal(900, -1000);
    const L = Math.hypot(bx - ax, by - ay);
    const F = frame(ax, ay, (bx - ax) / L, (by - ay) / L, ax, ay + 10);
    const cleared = clearSite(site);
    const at = (x, y) => F.uw(...fromReal(x, y));
    // The garden: real 822-900 × -985..-1062.
    const [gu0, gw1] = at(822, -985), [gu1, gw0] = at(900, -1062);
    lawn(rectRing(F, gu0, gu1, gw0, gw1), 1, '织造署旧址');
    // The rest of the campus grassed between its buildings and courts (the garden's ground cut out of it).
    green.push({ p: signedArea(unflat(site)) > 0 ? site : unflat(site).reverse().flat(), k: 0, hl: [(() => { const h = rectRing(F, gu0, gu1, gw0, gw1); return signedArea(unflat(h)) > 0 ? unflat(h).reverse().flat() : h; })()] });
    const pu0 = gu0 + (gu1 - gu0) * 0.18, pu1 = gu0 + (gu1 - gu0) * 0.7, pw0 = gw0 + (gw1 - gw0) * 0.3, pw1 = gw0 + (gw1 - gw0) * 0.62;
    pond(F, pu0, pu1, pw0, pw1, 14);
    const [px, py] = F.at(pu0 + (pu1 - pu0) * 0.35, pw1 + 1.6);
    civic.peaks.push(r1(px), r1(py), 5.1, r3(F.ang + 0.3));
    // (Nothing planted right round the stone: it is seen across the pond.)
    { const ring = []; for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; ring.push(r1(px + Math.cos(a) * 4.5), r1(py + Math.sin(a) * 4.5)); } civicKeepOut.push(ring); }
    { const [rx, ry] = F.at(gu1 - 5, gw1 - 6); rockeries.push(r1(rx), r1(ry), 2.6, 2.8, 733); }
    placeBox(F, [pu1 + 1, pu1 + 4.5, pw0 - 1, pw0 + 2.5], 3.6, { s: STYLE.PAVILION });
    for (let u = gu0 + 2; u < gu1 - 1; u += 5.5) for (let w = gw0 + 2; w < gw1 - 1; w += 5.5) {
      const j = hash01(Math.round(u * 31 + w * 17));
      if (u > pu0 - 2.5 && u < pu1 + 5 && w > pw0 - 2.5 && w < pw1 + 3.5) continue;
      tree(F, u + (j - 0.5) * 2, w + (hash01(j * 1e4) - 0.5) * 2, 0.8 + j * 0.3, j < 0.4 ? TREE.CAMPHOR : j < 0.6 ? TREE.PINE : j < 0.8 ? TREE.OSMANTHUS : TREE.MAPLE);
    }
    // 振华堂 and the red-roofed hall (real 900-920 × -1030..-1055, 965-1020 × -1000..-1015), the teaching block on 孔付司巷.
    const hall = (x0, y0, x1, y1, h, look, name, roof) => { const [a0, c0] = at(x0, y1), [a1, c1] = at(x1, y0); return civicBox(F, [Math.min(a0, a1), Math.max(a0, a1), Math.min(c0, c1), Math.max(c0, c1)], h, look, name, roof, {}, false, 9); };
    const zhen = hall(900, -1056, 921, -1028, 9, CIVIC_LOOK.COLONIAL, '振华堂', ROOF.HIP);
    // The lane through the school (a service road in the data, a street in the compact map): from 孔付司巷 south,
    // west, then south again to 带城桥下塘. The other buildings go where it leaves room, as near their real places as that.
    const laneR = kept.find((r) => nameOf(r.n) === '' && r.k === 2 && unflat(r.p).some(([x, y]) => Math.hypot(...[x - fromReal(1004, -1040)[0], y - fromReal(1004, -1040)[1]]) < 12));
    if (laneR) {
      const lp = unflat(laneR.p).map(([x, y]) => F.uw(x, y)), lr = laneR.w / 2 + frontOf(laneR) + 0.6;
      // The north-south run's u (its first two points), the bend's w, the south stub's u.
      const uLaneN = Math.min(lp[0][0], lp[1][0]) - lr, wBend = Math.max(lp[1][1], lp[2][1]) + lr, uStub = Math.min(lp[2][0], lp[3]?.[0] ?? lp[2][0]) - lr;
      const [, wKong] = F.uw(...fromReal(950, -968));
      const zu1 = zhen ? Math.max(...unflat(zhen.p).map(([x, y]) => F.uw(x, y)[0])) + 3 : gu1 + 14;
      civicBox(F, [zu1, uLaneN, wKong - 13, wKong - 3], 14, CIVIC_LOOK.WHITE, '苏州市第十中学', ROOF.HIP, {}, false, 4);
      civicBox(F, [uLaneN + 2 * lr + 1.5, uLaneN + 2 * lr + 24, wKong - 22, wKong - 6], 9, CIVIC_LOOK.COLONIAL, null, ROOF.HIP, {}, false, 4);
      const [, wDai] = F.uw(...fromReal(900, -1112));
      civicBox(F, [gu0 + 2, uStub, wDai + 1, Math.min(wDai + 10, wBend - 2 * lr - 6)], 11, CIVIC_LOOK.WHITE, null, ROOF.GABLE, {}, false, 4);
    }
    // The sports ground (real: the pitch 1085-1192 × -952..-1004, a blue court 1100-1135 × -1030..-1070).
    {
      const [cx, cy] = fromReal(1138, -978), [ex] = F.uw(...fromReal(1192, -978)), [wx] = F.uw(...fromReal(1085, -978));
      const [, nw] = F.uw(...fromReal(1138, -951)), [, sw] = F.uw(...fromReal(1138, -1005));
      const hl = Math.abs(ex - wx) / 2, hw = Math.min(Math.abs(nw - sw) / 2, hl - 2);
      civic.stadium.push(r1(cx), r1(cy), r3(F.ang), r2(hl), r2(hw), 3.6, 1);
      const [cu, cw] = F.uw(cx, cy);
      civicKeepOut.push(rectRing(F, cu - hl - 1, cu + hl + 1, cw - hw - 1, cw + hw + 1));
      const [kx, ky] = fromReal(1117, -1050), [k0] = F.uw(...fromReal(1100, -1050)), [k1] = F.uw(...fromReal(1135, -1050)), [, kn] = F.uw(...fromReal(1117, -1030)), [, ks] = F.uw(...fromReal(1117, -1070));
      civic.courts.push(r1(kx), r1(ky), r3(F.ang), r2(Math.abs(k1 - k0) / 2), r2(Math.abs(kn - ks) / 2), 0);
    }
    stats.push(`十中 ${cleared} 栋清掉`);
  }

  // ----- 苏州公园 (大公园, 1927): satellite, 百度全景 公园路 2019-22. -----
  // Big plane trees and camphors close together over the whole park, a pond in its south half, a round flowerbed
  // in a paved circle south of it; the gate on 公园路 between granite piers with a long granite name wall, black iron
  // railings on a granite plinth along the rest of 公园路; a tea house by the pond, a pavilion.
  {
    const parkG = green.find((g) => nameOf(g.n) === '苏州公园');
    if (parkG) {
      const PR = unflat(parkG.p), inPark = (x, y) => pointInRing([x, y], PR);
      // The gate, on 公园路 where the real one is.
      const [gx, gy] = fromReal(391, -450);
      const G = nearestOn('公园路', gx, gy);
      const [pcx, pcy] = ringCentre(parkG.p);
      const F = frame(G.x, G.y, G.ux, G.uy, pcx, pcy);
      const wG = G.reach + 0.6;
      const [gax, gay] = F.at(0, wG);
      civic.gates.push(r1(gax), r1(gay), r3(F.ang), 3.2, nameIndex('苏州公园'));
      // Railings along 公园路 where it runs past the park, clear of the gate and its wall.
      let uA = Infinity, uB = -Infinity;
      for (const [x, y] of PR) { const [u, w] = F.uw(x, y); if (w < wG + 25) { uA = Math.min(uA, u); uB = Math.max(uB, u); } }
      for (const [a, b] of [[uA + 2, -4.8], [3.2 + 10.2, uB - 2]]) {
        for (let u = a; u < b - 0.5; u += 6) {
          const e = Math.min(u + 6, b);
          const p = F.at(u, wG), q = F.at(e, wG);
          if (inPark(...F.at((u + e) / 2, wG + 6))) civic.fences.push(r1(p[0]), r1(p[1]), r1(q[0]), r1(q[1]));
        }
      }
      // The pond and the circle, where the real ones are.
      const [qx, qy] = fromReal(320, -505), [cx2, cy2] = fromReal(293, -538);
      const Q = frame(qx, qy, F.ux, F.uy);
      pond(Q, -11, 11, -6, 6, 16);
      const circle = [];
      for (let k = 0; k < 20; k++) { const a = (k / 20) * Math.PI * 2; circle.push(r1(cx2 + Math.cos(a) * 9), r1(cy2 + Math.sin(a) * 9)); }
      plazas.push({ p: circle, pv: 1 });
      const bed = [];
      for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; bed.push(r1(cx2 + Math.cos(a) * 3.5), r1(cy2 + Math.sin(a) * 3.5)); }
      lawn(bed, 1, '苏州公园');
      civicKeepOut.push(circle);
      // A path from the gate to the circle.
      {
        const [ex, ey] = [cx2, cy2], [sx, sy] = F.at(0, wG + 1);
        const L = Math.hypot(ex - sx, ey - sy), nx = -(ey - sy) / L * 1.6, ny = (ex - sx) / L * 1.6;
        plazas.push({ p: [sx + nx, sy + ny, sx - nx, sy - ny, ex - nx, ey - ny, ex + nx, ey + ny].map(r1) });
      }
      // The tea house by the pond and a pavilion.
      placeBox(Q, [-6, 4, 8, 15], 4.6, { s: STYLE.GARDEN, n: nameIndex('苏州公园') }, 3);
      placeBox(Q, [12.5, 15.5, -1.5, 1.5], 3.6, { s: STYLE.PAVILION });
      // Trees over the whole park, close set: planes and camphors, off the pond, the circle, the paths and the buildings.
      const wet = (x, y) => waterPolys.slice(-6).some((w) => pointInRing([x, y], unflat(w.p)));
      const onPaving = (x, y) => plazas.slice(-4).some((p) => pointInRing([x, y], unflat(p.p)));
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of PR) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      let n = 0;
      for (let x = x0 + 3; x < x1; x += 6.5) for (let y = y0 + 3; y < y1; y += 6.5) {
        const j = hash01(Math.round(x * 13 + y * 7)), px = x + (j - 0.5) * 3, py = y + (hash01(j * 1e5) - 0.5) * 3;
        if (!inPark(px, py) || wet(px, py) || onPaving(px, py)) continue;
        if (outBuildings.some((b) => !b.gone && Math.abs(b.p[0] - px) < 30 && pointInRing([px, py], unflat(b.p)))) continue;
        civicTrees.push(r1(px), r1(py), r2(0.85 + j * 0.35), j < 0.55 ? TREE.PLANE : TREE.CAMPHOR);
        n++;
      }
      stats.push(`苏州公园 ${n} 棵树`);
    }
  }

  // ----- 定慧寺 (定慧寺巷, 百度全景 苏公弄 2019-04, Commons 2024): yellow walls under grey tile copings, the gate
  // hall 不二法门 on 定慧寺巷, 天王殿 and the great hall behind it, ginkgos in the courtyards. In the real town it
  // stands west of 苏公弄; in the compact map 凤凰街 leaves only 10 m there, so it stands on the lane's east side,
  // on the open ground of 双塔's patch short of the towers' lawn (ISSUES B60). -----
  {
    const [rx, ry] = fromReal(778, -290);
    const Sg = nearestOn('苏公弄', rx + 15, ry + 20);
    if (!Sg) log('[mini] 定慧寺: 没找到苏公弄');
    if (Sg) {
      // u south along 苏公弄, w east of it (to the left of south).
      const ux = Sg.uy < 0 ? Sg.ux : -Sg.ux, uy = Sg.uy < 0 ? Sg.uy : -Sg.uy;
      const F0 = frame(Sg.x, Sg.y, ux, uy);
      const wW = Sg.reach + 0.4;
      // 定慧寺巷's north edge: going south, the first place the lane's ground starts a little east of 苏公弄.
      let uLane = null;
      for (let t = -30; t < 160 && uLane === null; t += 0.5) { const [x, y] = F0.at(t, wW + 8); const q = nearestOn('定慧寺巷', x, y); if (q && q.d < q.reach + 0.6) uLane = t; }
      if (uLane === null) log(`[mini] 定慧寺: 没找到定慧寺巷 (苏公弄 ${Sg.x.toFixed(1)},${Sg.y.toFixed(1)})`);
      if (uLane !== null) {
        // From the lane's edge the temple runs north (negative u), clear of 双塔's towers to the east.
        const F = frame(...F0.at(uLane - 0.6, 0), ux, uy);
        let wE = wW + 40;
        for (const b of outBuildings) if (b.s === STYLE.PAGODA && /双塔/.test(nameOf(b.n))) wE = Math.min(wE, F.uw(...ringCentre(b.p))[1] - 9);
        const L = 78, midW = (wW + wE) / 2, hw = (wE - wW) / 2;
        const cleared = clearSite(rectRing(F, -L, 0, wW, wE));
        for (const [name, a, b, h, kind, half] of [['不二法门', -10, -3, 6.5, 3, 7], ['天王殿', -34, -25, 7.5, 3, Math.min(10, hw - 3)], ['大雄宝殿', -66, -51, 10, 5, Math.min(12, hw - 2)]]) {
          placeBox(F, [a, b, midW - half, midW + half], h, { s: STYLE.TEMPLE, n: nameIndex(name) }, kind);
        }
        // Its yellow walls, the gate's opening left in the south one; the courtyards paved; ginkgos.
        wallAlong(F, -L, 0, wW + 0.3, 1);
        wallAlong(F, -L, 0, wE - 0.3, 1);
        const crossWall = (u, gap) => {
          for (let w = wW + 0.3; w < wE - 0.3; w += 2) {
            const e = Math.min(w + 2, wE - 0.3);
            if (gap && e > midW - 2.5 && w < midW + 2.5) continue;
            const [ax2, ay2] = F.at(u, w), [bx2, by2] = F.at(u, e);
            frontage.walls.push(r1(ax2), r1(ay2), r1(bx2), r1(by2), 1);
          }
        };
        crossWall(-0.3, true);
        crossWall(-L + 0.3, false);
        plazas.push({ p: rectRing(F, -50.5, -10.5, wW + 1.5, wE - 1.5), pv: 1 });
        civicKeepOut.push(rectRing(F, -L, 0, wW, wE));
        for (const [u, w] of [[-18, midW - hw + 4], [-18, midW + hw - 4], [-44, midW - hw + 4], [-44, midW + hw - 4]]) tree(F, u, w, 0.9, TREE.GINKGO);
        stats.push(`定慧寺 ${cleared} 栋清掉`);
      }
    }
  }

  // ----- 苏州吴宫泛太平洋酒店 (新市路, 百度全景 2017-05): along 新市路 a long podium of rough granite blocks with deep
  // barred windows, a gate tower with double eaves at its west end; over it the hotel's white blocks under grey
  // tiled roofs. -----
  {
    const [ax, ay] = fromReal(-850, -2063), [bx, by] = fromReal(-645, -2045);
    const N = nearestOn('新市路', (ax + bx) / 2, (ay + by) / 2 - 20);
    if (N) {
      const F = frame(N.x, N.y, N.ux, N.uy, N.x, N.y - 10);
      const [ua] = F.uw(ax, ay), [ub] = F.uw(bx, by);
      const u0 = Math.min(ua, ub), u1 = Math.max(ua, ub), w0 = N.reach + 0.5;
      const cleared = clearSite(rectRing(F, u0, u1, w0, w0 + 40));
      civicBox(F, [u0 + 1, u1 - 1, w0, w0 + 4], 6.5, CIVIC_LOOK.ASHLAR, '苏州吴宫泛太平洋酒店');
      // The gate tower at the west end, its roof over the podium.
      const west = F.at(u0, 0)[0] < F.at(u1, 0)[0] ? u0 : u1, sgn = west === u0 ? 1 : -1;
      placeBox(F, [...[west + sgn * 4, west + sgn * 12].sort((p, q) => p - q), w0 + 4.5, w0 + 11], 12.5, { s: STYLE.GARDEN, n: nameIndex('吴宫') }, 5);
      // The hotel's blocks, a row behind the podium, a second row behind that.
      const span = u1 - u0;
      for (const [a, b, c, d, h] of [[0.12, 0.4, 12.5, 24, 14], [0.44, 0.7, 12.5, 24, 17], [0.74, 0.97, 12.5, 24, 14], [0.2, 0.5, 27, 38, 11], [0.56, 0.88, 27, 38, 11]]) {
        civicBox(F, [u0 + span * a, u0 + span * b, w0 + c, w0 + d], h, CIVIC_LOOK.WHITE, null, d - c > (b - a) * span ? ROOF.GABLE : ROOF.HIP);
      }
      for (let u = u0 + 6; u < u1 - 4; u += 9) tree(F, u, w0 + 5.2, 0.6, TREE.OSMANTHUS);
      stats.push(`吴宫 ${cleared} 栋清掉`);
    }
  }
  // ----- 公厕 (ISSUES B64): the public toilets OSM has in the old town (data/amenities.json), each looked at on 百度全景. -----
  // Two looks: the new 苏式 ones (2017-20; 学士街, 百步街, 十全街: white walls, grey plinth, small tiled hoods over the
  // door and windows, a brown plaque, a tiled gable roof, art-style.html publicToilet) and the older whitewashed huts
  // on the lanes (曹胡徐巷, 悬桥巷, 大新巷, 东北街: peeling whitewash, a cement plinth, two doorways, a low tiled roof).
  // Each stands at the nearest street to where it really is, its door to it; slid along up to 18 m to where it
  // clears the fewest houses (never a named one, a temple, a garden). Not in the gardens or the parks (they're
  // inside), nor more than 20 m off a street in reality (in a courtyard).
  {
    const OLD = new Set(['n6417883351', 'n6419194162', 'n11736761301', 'n4655276789', 'n13721155274', 'n6419193607', 'n9107464708', 'n9107484025']);
    // 观前街's is the ground floor of a two-storey house with a moon gate, 钮家巷's a block in a grey brick screen,
    // 洙泗巷's in a row of houses: not these two looks (B64).
    const SKIP = new Set(['n6780271314', 'n6419194366', 'n11736761302']);
    const SIZE = { new: { hl: 3.2, hw: 1.9, h: 3.2, lm: CIVIC_LOOK.TOILET }, old: { hl: 2.5, hw: 1.7, h: 2.9, lm: CIVIC_LOOK.TOILET_OLD } };
    const phi = (core.meta.origin.lat * Math.PI) / 180;
    const mLat = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi), mLon = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
    const gardens = core.green.filter((g) => g.n != null).map((g) => unflat(g.p));
    const realStreets = core.roads.filter((r) => r.k <= 3);
    const offStreet = (x, y) => {
      let d = Infinity;
      for (const r of realStreets) for (let j = 0; j + 3 < r.p.length; j += 2) d = Math.min(d, closestOnSegment(x, y, ...r.p.slice(j, j + 4))[2] - r.w / 2);
      return d;
    };
    const segsCross = (a, b, c, d) => {
      const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
      return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
    };
    const touch = (A, B) => A.some((p) => pointInRing(p, B)) || B.some((p) => pointInRing(p, A)) || A.some((p, i) => B.some((q, j) => segsCross(p, A[(i + 1) % A.length], q, B[(j + 1) % B.length])));
    const placed = [];
    let skipped = 0;
    const amenities = JSON.parse(readFileSync('data/amenities.json', 'utf8')).items.filter((e) => e.kind === 'toilets');
    // The ones the grid sweep found that OSM hasn't, by real point (B120): 石匠弄's by the 官太尉桥 bridge, white under a
    // tiled gable with a hood over the door (全景 2019-04 石匠弄 #3).
    const SWEEP_TOILETS = [{ id: 'sweep-石匠弄', rx: 975, ry: -186 }];
    for (const e of [...amenities, ...SWEEP_TOILETS]) {
      const rx = e.rx ?? (e.lon - core.meta.origin.lon) * mLon, ry = e.ry ?? (e.lat - core.meta.origin.lat) * mLat;
      if (SKIP.has(e.id) || gardens.some((R) => pointInRing([rx, ry], R)) || offStreet(rx, ry) > 20) { skipped++; continue; }
      const [x, y] = fromReal(rx, ry);
      if (!pointInRing([rx, ry], moatRing) || placed.some((q) => Math.hypot(q.rx - rx, q.ry - ry) < 30)) { skipped++; continue; }
      // The nearest street's edge (any carriageway, not a bridge or the cutting under 人民路).
      let N = null;
      for (const r of kept) {
        if (r.k > 3 || r.b || r.u) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4);
          const [px, py, d] = closestOnSegment(x, y, ax, ay, bx, by);
          const reach = r.w / 2 + frontOf(r);
          if (N && d - reach >= N.gap) continue;
          const L = Math.hypot(bx - ax, by - ay) || 1;
          N = { x: px, y: py, gap: d - reach, ux: (bx - ax) / L, uy: (by - ay) / L, reach, name: nameOf(r.n) };
        }
      }
      if (!N) { skipped++; continue; }
      const S = OLD.has(e.id) ? SIZE.old : SIZE.new;
      // +w from the street toward where the toilet really is; where that side is all water or garden, across the street.
      const toward = frame(N.x, N.y, N.ux, N.uy, x + (x === N.x && y === N.y ? -N.uy : 0), y + (x === N.x && y === N.y ? N.ux : 0));
      const w0 = N.reach + 0.4;
      let best = null;
      for (let k = 0; k <= 49; k++) {
        if (k === 25 && best) break;
        const F = k < 25 ? toward : frame(N.x, N.y, -toward.ux, -toward.uy);
        const su = (k % 2 ? 1 : -1) * Math.ceil((k % 25) / 2) * 1.5;
        const p = rectRing(F, su - S.hl, su + S.hl, w0, w0 + 2 * S.hw);
        const R = unflat(p);
        const why = (t) => { if (process.env.WC_DEBUG === e.id) log(`  ${e.id} su ${su}: ${t}`); };
        if (intrusion(p).d > STREET_TOL) { why('street'); continue; }
        if (waterPolys.some((wp) => touch(R, unflat(wp.p)))) { why('water'); continue; }
        if (civicSites.some((c) => touch(R, unflat(c)))) { why('site'); continue; }
        const w = frontage.walls;
        let wall = false;
        for (let i = 0; i + 4 < w.length && !wall; i += 5) wall = R.some((q, j) => segsCross([w[i], w[i + 1]], [w[i + 2], w[i + 3]], q, R[(j + 1) % 4]));
        if (wall) { why('wall'); continue; }
        let cost = Math.abs(su) * 2, ok = true;
        const hits = [];
        for (const b of outBuildings) {
          if (b.gone || !touch(R, unflat(b.p))) continue;
          if (b === station || b.civic || b.n != null || KEEP.has(b.s) || b.s === STYLE.TEMPLE) { why(`building ${nameOf(b.n)} ${b.s}`); ok = false; break; }
          cost += Math.abs(signedArea(unflat(b.p)));
          hits.push(b);
        }
        if (!ok) continue;
        for (const hs of outHouses) {
          if (hs.gone || !touch(R, unflat(boxRing(hs[0], hs[1], hs[2], hs[3], hs[4])))) continue;
          cost += 4 * hs[3] * hs[4];
          hits.push(hs);
        }
        if (!best || cost < best.cost) best = { cost, p, su, hits, F };
      }
      if (!best) { log(`[mini] 公厕 ${e.id} 在 ${N.name || '无名路'} 边放不下`); skipped++; continue; }
      for (const b of best.hits) b.gone = true;
      const F = best.F;
      outBuildings.push({ p: best.p, h: S.h, ns: 1, civic: true, s: STYLE.CIVIC, lm: S.lm, lmf: 0, g: roofOf(F, best.su - S.hl, best.su + S.hl, w0, w0 + 2 * S.hw, ROOF.GABLE) });
      civicSites.push(best.p);
      // A metre clear in front of the door, and round it.
      civicKeepOut.push(rectRing(F, best.su - S.hl - 0.8, best.su + S.hl + 0.8, w0 - 1.2, w0 + 2 * S.hw + 0.8));
      placed.push({ rx, ry, id: e.id, street: N.name, cleared: best.hits.length, old: S === SIZE.old });
    }
    stats.push(`公厕 ${placed.length} 座（老式 ${placed.filter((q) => q.old).length}，清掉 ${placed.reduce((n, q) => n + q.cleared, 0)} 栋；${skipped} 处不放）`);
  }
  // 仁恒仓街's two old buildings, kept through the rebuilding (ISSUES R43; 网易 2023-10: 民国时期的故居花园和晚清的凤凰厅):
  // 故居花园, the 民国 house at 仓街 1号 by 干将路, a gallery now, two storeys of grey brick with red-brick arches under
  // a hipped roof among a few trees, in the square's corner on 仓街; 凤凰厅, the late-Qing carved hall, on the north side
  // past 码头广场 where the walk goes on toward 耦园 (效果图解读, 知乎): whitewashed under a 歇山 roof. Their real places
  // weren't found on the satellite; the frame is the quarter's own (renhengAt), shrunk as the map is.
  if (renhengAt) {
    const o = renhengAt(0, 0), e = renhengAt(10, 0), k = Math.hypot(e[0] - o[0], e[1] - o[1]) / 10;
    const F = frame(o[0], o[1], (e[0] - o[0]) / (10 * k), (e[1] - o[1]) / (10 * k));
    const box = (u0, u1, v0, v1) => [u0 * k, u1 * k, v0 * k, v1 * k];
    const villa = civicBox(F, box(21, 37, -1, 13), 9, CIVIC_LOOK.COLONIAL, '故居花园', ROOF.HIP, {}, false, 3);
    if (villa) {
      civicKeepOut.push(rectRing(F, ...box(19, 39, -3, 15)));
      for (const [u, v] of [[19, 16], [39, 15], [40, -2]]) tree(F, u * k, v * k, 0.8, TREE.OSMANTHUS);
    }
    const v0 = renhengAt.laneV('塔巷', 193) + 6, v1 = renhengAt.laneV(null, 193) - 6;
    const hall = civicBox(F, box(187, 199, v0, Math.min(v1, v0 + 12)), 8, CIVIC_LOOK.WHITE, '凤凰厅', ROOF.HIP_GABLE, {}, false, 3);
    if (hall) civicKeepOut.push(rectRing(F, ...box(186, 200, v0 - 1, Math.min(v1, v0 + 12) + 1)));
    stats.push(`仁恒仓街老房子: 故居花园${villa ? '' : '放不下'}、凤凰厅${hall ? '' : '放不下'}`);
  }
  // ----- 补做的地标（二）(ISSUES B78; the user, 10-18: all the rest of B59's list) -----
  // Churches, 城隍庙, 全晋会馆 and 评弹博物馆, 巡抚衙门, 苏州中学, the museums on 人民路 and 西北街. Where OSM has the real
  // buildings' outlines (the churches, 全晋会馆's halls, 苏州中学) they are carried over through the warp, each cleared
  // round, shrunk about its middle while it reaches onto a street; where it has only a point or a site, the place is
  // laid out from the street it fronts, as 百度全景 shows it (2014-22).
  {
    /** wallAlong, without the pieces that would stand on a street or its pavement (a site's edge can run across one). */
    const wallSafe = (...args) => {
      const before = frontage.walls.length;
      wallAlong(...args);
      const w = frontage.walls;
      for (let i = w.length - 5; i >= before; i -= 5) if (intrusion([w[i], w[i + 1], w[i + 2], w[i + 3]]).d > STREET_TOL) w.splice(i, 5);
    };
    const L2 = { CHURCH_GREY: 10, CHURCH_PINK: 11, CHURCH_RED: 12, TOWER: 13, SILK: 14, RED_BRICK: 15 };
    const coreB = (name) => core.buildings.find((b) => core.names[b.n] === name);
    const scaleRing = (ring, k) => { const [cx, cy] = ringCentre(ring); return ring.map((v, i) => r1(i % 2 ? cy + (v - cy) * k : cx + (v - cx) * k)); };
    const rectOfBox = (o, grow = 0) => { const c = Math.cos(o.ang), s = Math.sin(o.ang), hl = o.hl + grow, hw = o.hw + grow; return [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].flatMap(([u, v]) => [o.cx + u * c - v * s, o.cy + u * s + v * c]).map(r1); };
    const touchesCivic = (ring, group) => { const R = unflat(ring); return outBuildings.some((q) => q.civic && !q.gone && (!group || q.grp !== group) && (unflat(q.p).some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, unflat(q.p))))); };
    /**
     * A compound's real buildings ([name, extra, roof, h] each) carried over together at one scale about their middle,
     * keeping their real layout (the warp crushes small ones unevenly): moved off the streets as a whole as little as
     * will do — within 3 m, else 6, else 12 — and within that the largest of SCALES at which none reaches onto a street
     * or another landmark. Cleared round. (B152: the scale had been tried first and the offset after, so a group went
     * 12 m off its place sooner than a size smaller: 全晋会馆 stood 10 m west, on 中张家巷's houses.)
     * `anchor`: the member the group is laid about (its gate on the street) in place of the middle, so it keeps its place
     * best; `optional`: members dropped where they alone keep the group from fitting (a back office on a cross lane).
     */
    const SCALES = [0.62, 0.56, 0.5, 0.45, 0.4, 0.35];
    const OFFSET_TIERS = [3, 6, 12];
    const fromCoreGroup = (list, grp, { anchor = null, optional = [] } = {}) => {
      const items = list.map(([name, extra, roof, h]) => ({ name, extra, roof, h, b: coreB(name), opt: optional.includes(name) })).filter((it) => it.b);
      if (!items.length) return 0;
      const cs = items.map((it) => ringCentre(it.b.p));
      const ai = anchor ? items.findIndex((it) => it.name === anchor) : -1;
      const cx = ai >= 0 ? cs[ai][0] : cs.reduce((a, c) => a + c[0], 0) / cs.length, cy = ai >= 0 ? cs[ai][1] : cs.reduce((a, c) => a + c[1], 0) / cs.length;
      const [mx, my] = warp(cx, cy);
      const boxes0 = items.map((it) => orientedBox(unflat(it.b.p)));
      // Offsets tried nearest first: a grid out to 12 m.
      const offsets = [];
      for (let ix = -8; ix <= 8; ix++) for (let iy = -8; iy <= 8; iy++) offsets.push([ix * 1.5, iy * 1.5]);
      offsets.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
      const bad = ({ ring }) => intrusion(ring).d > STREET_TOL || touchesCivic(ring, grp);
      let lo = -1;
      for (const tier of OFFSET_TIERS) {
        const mine = offsets.filter((o) => Math.hypot(...o) > lo + 1e-6 && Math.hypot(...o) <= tier + 1e-6);
        lo = tier;
        for (const k of SCALES) for (const [dx, dy] of mine) {
          const os = boxes0.map((o) => ({ ...o, cx: mx + dx + (o.cx - cx) * k, cy: my + dy + (o.cy - cy) * k, hl: o.hl * k, hw: o.hw * k }));
          const rings = os.map((o, i) => ({ o, ring: rectOfBox(o), it: items[i] }));
          if (rings.some((r) => !r.it.opt && bad(r))) continue;
          const placed = rings.filter((r) => !r.it.opt || !bad(r));
          placed.forEach(({ o, ring, it }) => {
            clearSite(rectOfBox(o, 0.8));
            const rec = { p: ring, h: it.h ?? it.b.h, ns: 1, civic: true, n: nameIndex(it.name), grp, ...it.extra };
            if (it.roof !== undefined) rec.g = [r1(o.cx), r1(o.cy), Math.round(o.ang * 1000) / 1000, r2(o.hl), r2(o.hw), it.roof];
            outBuildings.push(rec);
          });
          const dropped = rings.filter((r) => !placed.includes(r)).map((r) => r.it.name);
          if (dropped.length) stats.push(`${grp} 放下时去掉 ${dropped.join('、')}`);
          stats.push(`${grp}：缩到 ${k}，挪 ${Math.hypot(dx, dy).toFixed(1)} m`);
          return { n: placed.length, k, recs: outBuildings.slice(-placed.length), boxes: placed.map((r) => r.o) };
        }
      }
      stats.push(`${grp} 放不下`);
      return 0;
    };
    const NEAR_OFFSETS = [];
    for (let ix = -6; ix <= 6; ix++) for (let iy = -6; iy <= 6; iy++) NEAR_OFFSETS.push([ix * 1.5, iy * 1.5]);
    NEAR_OFFSETS.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
    /** A box (u0..u1 × w0..w1 in F) put down at the nearest offset, then smaller, where it keeps off streets and landmarks. */
    const fitBlock = (F, [u0, u1, w0, w1], h, extra, roof) => {
      const [bcx, bcy] = F.at((u0 + u1) / 2, (w0 + w1) / 2);
      for (const k of [1, 0.85, 0.7, 0.55]) {
        for (const [dx, dy] of NEAR_OFFSETS) {
          const o = { cx: bcx + dx, cy: bcy + dy, ang: F.ang, hl: ((u1 - u0) / 2) * k, hw: ((w1 - w0) / 2) * k };
          const ring = rectOfBox(o);
          if (intrusion(ring).d > STREET_TOL || touchesCivic(ring)) continue;
          const rec = { p: ring, h, ns: 1, civic: true, ...extra };
          if (roof !== undefined) rec.g = o.hl >= o.hw ? [r1(o.cx), r1(o.cy), Math.round(o.ang * 1000) / 1000, r2(o.hl), r2(o.hw), roof] : [r1(o.cx), r1(o.cy), Math.round((o.ang + Math.PI / 2) * 1000) / 1000, r2(o.hw), r2(o.hl), roof];
          outBuildings.push(rec);
          return rec;
        }
      }
      return null;
    };
    /** A frame on the street nearest a real point: u along the street, w away from it toward the place; w0 its reach. */
    const streetFrame = (street, realX, realY) => {
      const [mx, my] = warp(realX, realY);
      const R = nearestOn(street, mx, my);
      if (!R) return null;
      const F = frame(R.x, R.y, R.ux, R.uy, mx, my);
      F.w0 = R.reach + 0.4;
      return F;
    };
    /** The edge of a ring nearest a point (index), for a church's front. */
    const edgeNear = (ring, x, y) => { let best = 0, bd = Infinity; const n = ring.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n, d = Math.hypot((ring[2 * i] + ring[2 * j]) / 2 - x, (ring[2 * i + 1] + ring[2 * j + 1]) / 2 - y); if (d < bd) { bd = d; best = i; } } return best; };
    const lookToward = (street, b) => { const [cx, cy] = ringCentre(b.p); const R = nearestOn(street, cx, cy); return R ? edgeNear(b.p, R.x, R.y) : 0; };
    /** A bell tower at the corner of a church nearest its street: `side` m square, `h` high, walls `wall` (0 grey, 1 pink, 2 red). */
    const towerAt = (church, street, side, h, wall) => {
      const { o } = church, c = Math.cos(o.ang), s = Math.sin(o.ang);
      const R = nearestOn(street, o.cx, o.cy);
      let best = null;
      for (const [su, sv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const u = su * (o.hl - side / 2), v = sv * (o.hw - side / 2), x = o.cx + u * c - v * s, y = o.cy + u * s + v * c;
        const d = R ? Math.hypot(x - R.x, y - R.y) : 0;
        if (!best || d < best.d) best = { x, y, d };
      }
      const t = { cx: best.x, cy: best.y, ang: o.ang, hl: side / 2, hw: side / 2 };
      outBuildings.push({ p: rectOfBox(t), h, ns: 1, civic: true, s: STYLE.CIVIC, lm: L2.TOWER, lmf: wall });
    };
    const done = [];

    // Churches (OSM outlines; 百度全景): 乐群社会堂 on 宫巷 (2019-04) pink-buff render, pointed windows, a square bell
    // tower on the corner with a red cross; 圣约翰堂 on 十梓街 (2019-04) grey brick with red-brick trim, a corner tower;
    // 使徒堂 on 养育巷 (2022-09) grey brick behind the camphors; 救世堂 off 养育巷 (2017-05) red brick, a gabled front;
    // 天主堂 off 大新巷 (2014-05) behind its iron gate, grey brick, a front tower.
    // (Each its own wall height, B152: 救世堂's eaves some 7 m up, two storeys of red brick, 百度全景 2020-03.)
    for (const [name, look, street, tower, h] of [
      ['苏州圣约翰堂', L2.CHURCH_GREY, '十梓街', [4.6, 18, 0], 9],
      ['使徒堂', L2.CHURCH_GREY, '养育巷', null, 9], ['救世堂', L2.CHURCH_RED, '养育巷', null, 7], ['天主堂', L2.CHURCH_GREY, '大新巷', [4.2, 16, 0], 9],
    ]) {
      const g = fromCoreGroup([[name, { s: STYLE.CIVIC, lm: look }, ROOF.GABLE, h]], name);
      if (!g) continue;
      const ch = { rec: g.recs[0], o: g.boxes[0] };
      ch.rec.lmf = lookToward(street, ch.rec);
      if (tower && Math.min(ch.o.hl, ch.o.hw) > tower[0]) towerAt(ch, street, ...tower);
      done.push(name);
    }
    // 乐群社会堂 (宫巷基督教堂, 宫巷 × 莲目巷; 百度全景 2019-04, E6 宫巷 17, 莲目巷 8; B152): set back some 5 m behind a fence
    // of pink brick piers and iron railings with shrubs; pink render, two tall storeys, its gable to 宫巷 with a big arched
    // window and a red cross, its eaves along 莲目巷; a square tower of four levels either side of the front, flat-topped,
    // no spire. North of it a two-storey pink shop (宫巷 18), which the table builds: OSM's outline reached over it, and the
    // spired tower the map put on its corner stood there.
    {
      const [gx, gy] = warp(225, -95), R = nearestOn('宫巷', gx, gy);
      if (R) {
        const G = frame(R.x, R.y, R.ux, R.uy, R.x + 30, R.y), W0 = R.reach;
        // 莲目巷's pavement back, along 宫巷 (u runs south): the church's south side.
        let uS = null;
        for (let u = -20; u < 25 && uS == null; u += 0.25) { const [x, y] = G.at(u, W0 + 7), J = nearestOn('莲目巷', x, y); if (J && J.d < J.reach + 0.3) uS = u - 0.3; }
        if (uS != null) {
          clearSite(rectRing(G, uS - 9, uS, W0 + 0.2, W0 + 14));
          const body = placeBox(G, [uS - 8.4, uS, W0 + 4.6, W0 + 14], 7.5, { s: STYLE.CIVIC, lm: L2.CHURCH_PINK, n: nameIndex('宫巷基督教堂') }, ROOF.GABLE, false);
          if (body) {
            body.lmf = lookToward('宫巷', body);
            for (const [u0, u1] of [[uS - 8.4, uS - 5.4], [uS - 3, uS]]) {
              const t = { cx: 0, cy: 0, ang: G.ang, hl: (u1 - u0) / 2, hw: 1.5 };
              [t.cx, t.cy] = G.at((u0 + u1) / 2, W0 + 4.6 + 1.5);
              outBuildings.push({ p: rectOfBox(t), h: 12.5, ns: 1, civic: true, s: STYLE.CIVIC, lm: L2.TOWER, lmf: 1, tf: 1 });
            }
            civicKeepOut.push(rectRing(G, uS - 8.4, uS, W0 + 0.2, W0 + 4.4));
            done.push('宫巷基督教堂');
          }
        }
      }
    }

    // 全晋会馆 (中国昆曲博物馆, 中张家巷 14 号; OSM halls, Commons): the gate (头门) on the lane with its two drum towers, the
    // inner gate (仪门), the stage (戏台) facing the great hall (灵鹫寺大殿) across the court, galleries down both sides,
    // 楠木厅 and 桂花厅 to the west, the museum's office behind.
    {
      const g = fromCoreGroup([
        ['头门', { s: STYLE.GARDEN }, ROOF.HIP_GABLE, 7], ['西鼓吹楼', { s: STYLE.GARDEN }, ROOF.HIP_GABLE, 6.5], ['东鼓吹楼', { s: STYLE.GARDEN }, ROOF.HIP_GABLE, 6.5],
        ['仪门', { s: STYLE.GARDEN }, ROOF.HIP_GABLE, 6.5], ['全晋会馆戏台', { s: STYLE.PAVILION }, ROOF.DOUBLE_HIP_GABLE, 7.5], ['原灵鹫寺大殿', { s: STYLE.TEMPLE }, ROOF.DOUBLE_HIP_GABLE, 10],
        ['西庑廊', { s: STYLE.GARDEN }, ROOF.GABLE, 4], ['东庑廊', { s: STYLE.GARDEN }, ROOF.GABLE, 4], ['楠木厅', { s: STYLE.GARDEN }, ROOF.HIP_GABLE, 7],
        ['桂花厅', { s: STYLE.GARDEN }, ROOF.HIP_GABLE, 6.5], ['苏州戏曲博物馆办公楼', { s: STYLE.GARDEN }, ROOF.GABLE, 7],
      ], 'qj', { anchor: '头门', optional: ['苏州戏曲博物馆办公楼'] });
      if (g) done.push(`全晋会馆 ${g.n} 座（缩到 ${g.k}）`);
    }

    // 苏州中学 (人民路 699 号, 书院巷 2016-02; OSM): the two 红楼 (1930s, red brick under hipped roofs), the two white
    // 紫阳楼 behind them, the gate 智德之门.
    {
      const g = fromCoreGroup([['西红楼', { s: STYLE.CIVIC, lm: L2.RED_BRICK }, ROOF.HIP, 8], ['东红楼', { s: STYLE.CIVIC, lm: L2.RED_BRICK }, ROOF.HIP, 8], ['西紫阳楼', { s: STYLE.CIVIC, lm: CIVIC_LOOK.WHITE }, ROOF.HIP, 14], ['东紫阳楼', { s: STYLE.CIVIC, lm: CIVIC_LOOK.WHITE }, ROOF.HIP, 14], ['智德之门', { s: STYLE.CIVIC, lm: CIVIC_LOOK.WHITE }, ROOF.HIP_GABLE, 6]], 'szzx');
      if (g) done.push(`苏州中学 ${g.n} 座（缩到 ${g.k}）`);
    }

    // Laid out from the street. `bx(F, u0, u1, d0, d1)`: a box u0..u1 along the street, d0..d1 back from its reach.
    const bx = (F, u0, u1, d0, d1) => [u0, u1, F.w0 + d0, F.w0 + d1];
    const site = (F, u0, u1, d0, d1) => clearSite(rectRing(F, u0, u1, F.w0 - 0.2, F.w0 + d1));

    // 城隍庙 (景德路 94 号; 百度全景 2022-01 at the gate, 2017-05 on 无名5, Commons; B152). The compact map squeezes the
    // block 43 m wide into 11 and stretches it north, and the temple goes with it: narrow and deep, its east side along
    // 无名5 behind the lane's yellow wall (the 现实表's 矮墙 rows, SWEEP_FINDS' lowwall in temple yellow), the halls'
    // eaves at the wall's tiles but none on the lane. The gate (头门) on 景德路: two storeys under double eaves, its yellow
    // front a dark doorway between two lattice windows (C5 景德路 27, 9 m); a court with two ginkgos; the 工字殿; a
    // narrower court; the rear hall (寝宫); a yellow wall down the west side, laid once 河沿下塘's houses are up. The old
    // frame on 景德路 is still cleared as it was (its ground is the temple's and 河沿下塘's back yards).
    {
      const F = streetFrame('景德路', -537, 200);
      if (F) site(F, -15, 15, 0, 58);
      const [lx, ly] = warp(-524, 200), R = nearestOn('无名5', lx, ly);
      if (R) {
        // u north along the lane, w west away from it; W0 the lane's pavement back.
        const north = R.uy >= 0 ? 1 : -1, G = frame(R.x, R.y, R.ux * north, R.uy * north, R.x - 20, R.y), W0 = R.reach;
        // 景德路's pavement back, along the lane: the gate's front.
        let uF = null;
        // (From the lane's middle south till 景德路's pavement: from the far end it found the street's other side, gen 1.)
        for (let u = 0; u > -60 && uF == null; u -= 0.25) { const [x, y] = G.at(u, W0 + 6), J = nearestOn('景德路', x, y); if (J && J.d <= J.reach + 0.2) uF = u + 0.25 + 0.3; }
        if (uF != null) {
          clearSite(rectRing(G, uF - 0.5, uF + 92, W0 + 1, W0 + 13.5));
          const T = (u0, u1, w0, w1) => [uF + u0, uF + u1, W0 + w0, W0 + w1];
          // (Each 1.7 m or more behind the lane's pavement: the wall row's ground keeps a landmark only that far back.)
          const gate = placeBox(G, T(0, 6, 1.9, 10.9), 7.5, { s: STYLE.TEMPLE, n: nameIndex('城隍庙') }, ROOF.DOUBLE_HIP_GABLE);
          // (Its front: the edge facing 景德路, buildings.ts addTempleGateFront.)
          if (gate) gate.tg = 1 + edgeNear(gate.p, ...G.at(uF - 3, W0 + 6.4));
          const hall = placeBox(G, T(19, 33, 1.8, 12.4), 10.5, { s: STYLE.TEMPLE, n: nameIndex('工字殿') }, ROOF.DOUBLE_HIP_GABLE, false, 1.5);
          placeBox(G, T(7.5, 17.5, 9.8, 12.3), 4.8, { s: STYLE.TEMPLE }, ROOF.GABLE, true);
          placeBox(G, T(7.5, 17.5, 1.8, 3.9), 4.8, { s: STYLE.TEMPLE, n: nameIndex('东庑') }, ROOF.GABLE, true);
          const rear = placeBox(G, T(39, 49, 1.8, 11), 8.5, { s: STYLE.TEMPLE, n: nameIndex('寝宫') }, ROOF.HIP_GABLE, true, 1.5);
          for (const w of [4.6, 8.4]) tree(G, uF + 12.5, W0 + w, 1.2, TREE.GINKGO);
          tree(G, uF + 60, W0 + 5, 1.1, TREE.GINKGO);
          civicKeepOut.push(rectRing(G, uF + 6, uF + 19, W0 + 1, W0 + 12.5), rectRing(G, uF + 33, uF + 39, W0 + 1, W0 + 11.5), rectRing(G, uF + 49, uF + 92, W0 + 1, W0 + 9));
          // The west wall, once the lane-side houses of 河沿下塘 stand: each 2 m piece where no house is.
          templeLateWalls.push(() => {
            for (let u = uF + 6; u < uF + 90; u += 2) {
              for (const w of [W0 + 13, W0 + 11.5, W0 + 10, W0 + 9.4]) {
                const a = G.at(u, w), b = G.at(u + 2, w), m = G.at(u + 1, w);
                if ([a, b, m].some((pt) => outBuildings.some((q) => !q.gone && pointInRing(pt, unflat(q.p)))) || intrusion([...a, ...b, ...b, ...a]).d > STREET_TOL) continue;
                frontage.walls.push(...a.map(r1), ...b.map(r1), WALL_COLOR.yellow);
                break;
              }
            }
          });
          done.push(`城隍庙${gate && hall && rear ? '' : '（部分）'}`);
        } else done.push('城隍庙：找不到景德路的人行道');
      } else done.push('城隍庙：没有无名5');
    }

    // 江苏巡抚衙门旧址 (书院巷 north side; 百度全景 2022-09): a dark timber gate hall under a grey roof on the lane, its
    // lattice front behind columns, white walls either side; the great hall (大堂) behind a court.
    {
      const F = streetFrame('书院巷', -263, -1290);
      if (F) {
        site(F, -12, 12, 0, 30);
        wallSafe(F, -12, 12, F.w0 + 0.2, WALL_COLOR.white, [[-7.5, 7.5]]);
        const gate = placeBox(F, bx(F, -7, 7, 0.3, 7), 6.5, { s: STYLE.GARDEN, n: nameIndex('江苏巡抚衙门旧址') }, ROOF.HIP_GABLE, false, 3);
        placeBox(F, bx(F, -10, 10, 15, 26), 8, { s: STYLE.GARDEN, n: nameIndex('大堂') }, ROOF.HIP_GABLE, true, 3);
        civicKeepOut.push(rectRing(F, -8, 8, F.w0 + 7.5, F.w0 + 14.5));
        done.push(`巡抚衙门${gate ? '' : '（门放不下）'}`);
      }
    }

    // 评弹博物馆 (中张家巷, next door to 全晋会馆): a small 苏式 house, a gate on the lane, a hall behind. (One storey under
    // its tiles, red lattice doors behind columns, 百度全景 2016-03, F5 中张家巷 10: 4.4 m, B152.)
    {
      const F = streetFrame('中张家巷', 960, 372);
      if (F) {
        site(F, -8, 8, 0, 20);
        wallSafe(F, -8, 8, F.w0 + 0.2, WALL_COLOR.white, [[-3, 3]]);
        placeBox(F, bx(F, -3.5, 3.5, 0.3, 5), 4.4, { s: STYLE.GARDEN, n: nameIndex('评弹博物馆') }, ROOF.HIP_GABLE, true, 2);
        placeBox(F, bx(F, -7, 7, 9, 18), 7, { s: STYLE.GARDEN }, ROOF.HIP_GABLE, true, 2);
        done.push('评弹博物馆');
      }
    }

    // 苏州市工人文化宫 (人民路 east side north of 南门, reopened 2025; 百度全景 2022-09): white 苏式 blocks of two and three
    // storeys under grey hipped roofs, glass entrances, set back behind a paved forecourt.
    {
      const F = streetFrame('人民路', 25, -1815);
      if (F) {
        site(F, -22, 22, 0, 30);
        const main = fitBlock(F, bx(F, -12, 10, 9, 23), 13, { s: STYLE.CIVIC, lm: CIVIC_LOOK.WHITE, n: nameIndex('苏州市工人文化宫') }, ROOF.HIP_GABLE);
        fitBlock(F, bx(F, 12, 21, 5, 19), 9, { s: STYLE.CIVIC, lm: CIVIC_LOOK.WHITE }, ROOF.HIP);
        const court = rectRing(F, -12, 10, F.w0 + 0.2, F.w0 + 8.5);
        plazas.push({ p: court, pv: 1 });
        civicKeepOut.push(court);
        if (main && !pois.some((q) => nameOf(q.n) === '苏州市工人文化宫')) { const [px, py] = ringCentre(main.p); pois.push({ n: nameIndex('苏州市工人文化宫'), x: r1(px), y: r1(py), k: 'attraction' }); }
        done.push(`工人文化宫${main ? '' : '（放不下）'}`);
      }
    }

    // The museums from their OSM sites. 苏州公共文化中心 (美术馆, 校场桥路 2019-04): long white walls and white blocks of
    // two and three storeys under dark grey roofs, narrow dark window bands. 苏州丝绸博物馆 (人民路 2022-09): pale banded
    // stone, angular, two storeys and three. 苏州工艺美术博物馆 (西北街): an old house of white walls and grey roofs.
    const osmSite = (name) => {
      const e = raw.elements.find((q) => q.type === 'way' && q.tags?.name === name && q.geometry);
      return e ? warpFlat(e.geometry.flatMap((q) => [(q.lon - lon0) * M_LON, (q.lat - lat0) * M_LAT]), true, 3) : null;
    };
    for (const [name, street, blocks] of [
      ['苏州公共文化中心', '校场桥路', [[0.08, 0.92, 0.08, 0.3, 11, CIVIC_LOOK.WHITE, ROOF.GABLE], [0.08, 0.45, 0.42, 0.9, 14, CIVIC_LOOK.WHITE, ROOF.GABLE], [0.55, 0.92, 0.42, 0.9, 9, CIVIC_LOOK.WHITE, ROOF.HIP_GABLE]]],
      ['苏州丝绸博物馆', '人民路', [[0.1, 0.55, 0.12, 0.85, 12, L2.SILK], [0.6, 0.9, 0.2, 0.75, 8, L2.SILK]]],
      ['苏州工艺美术博物馆', '西北街', [[0.15, 0.85, 0.1, 0.3, 6, CIVIC_LOOK.WHITE, ROOF.HIP_GABLE], [0.1, 0.9, 0.45, 0.68, 7.5, CIVIC_LOOK.WHITE, ROOF.HIP_GABLE], [0.15, 0.85, 0.78, 0.95, 7, CIVIC_LOOK.WHITE, ROOF.HIP_GABLE]]],
    ]) {
      const ring = osmSite(name);
      if (!ring) { stats.push(`${name} 没有地块`); continue; }
      const [cx, cy] = ringCentre(ring);
      const R = nearestOn(street, cx, cy);
      if (!R) continue;
      const F = frame(R.x, R.y, R.ux, R.uy, cx, cy);
      let u0 = Infinity, u1 = -Infinity, w0 = Infinity, w1 = -Infinity;
      for (let i = 0; i < ring.length; i += 2) { const [u, w] = F.uw(ring[i], ring[i + 1]); u0 = Math.min(u0, u); u1 = Math.max(u1, u); w0 = Math.min(w0, w); w1 = Math.max(w1, w); }
      w0 = Math.max(w0, R.reach + 0.4);
      // (An end of the site along a cross street with a 现实表 is that table's first row, as the panorama has it: the site
      // steps back 12 m from it, the row's house and its depth — 苏州工艺美术博物馆's first block stood 0.8 m off 公管弄 on
      // 东 1426–1450's ground and the row's one-storey house could not go down, D3-公管弄 13, r9.)
      const cuts = [];
      for (const end of [0, 1]) {
        const ue = end ? u1 : u0, mids = [0.25, 0.5, 0.75].map((f) => F.at(ue, w0 + (w1 - w0) * f));
        const q = kept.find((q) => q.k <= 3 && !q.u && nameOf(q.n) && nameOf(q.n) !== street && FRONTAGE_TABLES.some(([, rd]) => rd === nameOf(q.n)) && mids.every(([x, y]) => roadArcAt(q.p, x, y).d < q.w / 2 + frontOf(q) + 4));
        if (q) { if (end) u1 -= 12; else u0 += 12; cuts.push(nameOf(q.n)); }
      }
      if (cuts.length) stats.push(`${name} 让出 ${cuts.join('、')} 的第一排 12 m`);
      if (w1 - w0 < 8 || u1 - u0 < 10) { stats.push(`${name} 地块太小`); continue; }
      clearSite(rectRing(F, u0, u1, w0 - 0.2, w1));
      let n = 0;
      blocks.forEach(([a, b, c, d, h, look, roof], i) => {
        // Each block as an oriented box, moved off and shrunk away from the lanes through the site.
        const pu0 = u0 + (u1 - u0) * a, pu1 = u0 + (u1 - u0) * b, pw0 = w0 + (w1 - w0) * c, pw1 = w0 + (w1 - w0) * d;
        const [bcx, bcy] = F.at((pu0 + pu1) / 2, (pw0 + pw1) / 2);
        const o0 = { cx: bcx, cy: bcy, ang: F.ang, hl: (pu1 - pu0) / 2, hw: (pw1 - pw0) / 2 };
        for (const k of [1, 0.85, 0.7, 0.55, 0.45]) {
          const o = { ...o0, hl: o0.hl * k, hw: o0.hw * k };
          let ring = rectOfBox(o);
          // Nearest offset (out to 9 m) where it keeps off the lanes through the site and the other blocks.
          for (const [dx, dy] of NEAR_OFFSETS) {
            const q = { ...o, cx: o0.cx + dx, cy: o0.cy + dy }, rq = rectOfBox(q);
            if (intrusion(rq).d <= STREET_TOL && !touchesCivic(rq)) { o.cx = q.cx; o.cy = q.cy; ring = rq; break; }
          }
          if (intrusion(ring).d > STREET_TOL || touchesCivic(ring)) { if (process.env.DBG === name) log(`[dbg] ${name} ${i} k${k} 压路 ${intrusion(ring).d.toFixed(1)} 碰 ${touchesCivic(ring)} at ${o.cx.toFixed(0)},${o.cy.toFixed(0)} ${o.hl.toFixed(0)}x${o.hw.toFixed(0)}`); continue; }
          const rec = { p: ring, h, ns: 1, civic: true, s: STYLE.CIVIC, lm: look, ...(i === 0 ? { n: nameIndex(name) } : {}) };
          if (roof !== undefined) rec.g = [r1(o.cx), r1(o.cy), Math.round(o.ang * 1000) / 1000, r2(Math.max(o.hl, o.hw)), r2(Math.min(o.hl, o.hw)), roof];
          if (o.hw > o.hl && rec.g) rec.g[2] = Math.round((o.ang + Math.PI / 2) * 1000) / 1000;
          outBuildings.push(rec);
          n++;
          break;
        }
      });
      wallSafe(F, u0 + 1, u1 - 1, w0 + 0.2, WALL_COLOR.white, [[(u0 + u1) / 2 - 4, (u0 + u1) / 2 + 4]]);
      done.push(`${name} ${n}/${blocks.length}`);
    }
    stats.push(`B78：${done.join('、')}`);
  }
  // ----- 商业背街 (ISSUES B103; the grid sweep's D5 cell, 2026-11-03) -----
  // The lanes of the 观前 shopping quarter west of 北局 are not old lanes but the malls' back streets (百度全景 2016-19):
  // four- to seven-storey blocks in stone and tile cladding and glass, roller-shuttered shops and parking entrances
  // below, big posters above; 第一百货's annex is carried over 九胜巷 on columns, a two-storey arch spans 泗通桥弄, and
  // a railed pocket park of camphors faces 平安坊. 乔司空巷 is lined with six-storey flats and older walk-ups; 马医科
  // west of 人民路 with grey walk-ups. Each quarter is cleared of its small houses (the real commercial blocks stay),
  // then its lanes are lined both sides with blocks of the frontage kinds (streetProfiles.mjs FRONTAGE), as 人民路's
  // and the 小马路's frontages are, kept off the streets, the junctions and one another.
  {
    const STYLE_OF = { commercial: STYLE.COMMERCIAL, modern: STYLE.MODERN, traditional: STYLE.TRADITIONAL };
    /** [quarter name, clearing ring (real metres; null: a strip along each lane), { lane: kinds }] */
    /** A lane's kinds given by side ({ north, south, east, west }), or null when they go both sides. */
    const sidesOf = (kinds) => (!Array.isArray(kinds) && kinds && typeof kinds === 'object' ? kinds : null);
    /** Whether a lane's kinds go by zone ([[real anchor, kinds], ...]), on either side. */
    const zoned = (kinds) => (sidesOf(kinds) ? Object.values(kinds) : [kinds]).some((k) => Array.isArray(k) && Array.isArray(k[0]));
    /** The kinds of the zone nearest (x, y): [] a zone cleared and left empty, null one left as it is (B117). */
    const zoneAt = (theKinds, x, y) => (Array.isArray(theKinds[0]) ? theKinds.map(([a, k]) => [Math.hypot(...warp(...a).map((v, i) => v - [x, y][i])), k]).sort((a, b) => a[0] - b[0])[0][1] : theKinds);
    /** The side a normal (nx, ny) faces: north or south where it is more north–south, else east or west. */
    const sideName = (nx, ny) => (Math.abs(ny) >= Math.abs(nx) ? (ny > 0 ? 'north' : 'south') : nx > 0 ? 'east' : 'west');
    /**
     * The side of `own` a normal faces: its sideName, or where the lane gives no kinds for that (it names the sides on the
     * other axis), the named side the normal is nearest, within 60°. (B132: 韩衙庄 runs north-east, given north and south;
     * where a piece of it ran steeper than 45° its sides counted as east and west and it was neither cleared nor lined,
     * its old shops left standing; so on bends of 官库巷, 河沿街 and 元和路.)
     */
    const DIRS = { north: [0, 1], south: [0, -1], east: [1, 0], west: [-1, 0] };
    const sideKey = (own, nx, ny) => {
      const k = sideName(nx, ny);
      if (k in own) return k;
      let best = null, dot = 0.5;
      for (const key of Object.keys(own)) { const d = DIRS[key]; if (d && d[0] * nx + d[1] * ny > dot) { dot = d[0] * nx + d[1] * ny; best = key; } }
      return best;
    };
    /** Ground the lane-lining blocks keep off (城隍庙's wall, B109). */
    const quarterKeepOut = [];
    /** The estate gates' ground (B114): no block, and no yard wall across it. */
    const gateGround = [];
    /** Street walls laid after the quarters (城隍庙's, B109). */
    const lateWalls = [];
    /** Estate yard walls (B109), handed to the yard walls (2.5 m) once they are laid out. */
    const estateWalls = [];
    const QUARTERS = [
      ['观前西南', [[-292, -48], [-62, -48], [-62, 126], [-292, 126]], { 邵磨针巷: ['store', 'office', 'store'], 塔倪巷: ['store', 'office'], 九胜巷: ['store', 'shop', 'office'], 大井巷: ['shop', 'store'] }],
      ['观前西北', [[-170, 178], [8, 178], [8, 345], [-170, 345]], { 施相公弄: ['store', 'shop', 'walkup'], 平安坊: ['store', 'walkup', 'office'] }],
      ['乔司空巷', null, { 乔司空巷: ['midrise', 'walkup', 'midrise'] }],
      ['马医科西', [[-392, 12], [-300, 12], [-300, 62], [-392, 62]], { 马医科: ['walkup'] }],
      // E5 (ISSUES B104): 碧凤坊 is the 仿古 food street of 2015 (全景 2019-04: two and three storeys, white walls, dark timber
      // shopfronts under big red and black boards, tile roofs); 大成坊's north half has white walk-ups with shops on the west
      // and 玄妙观's timber-galleried 仿古 wing on the east; 观成巷 is lined both sides with two-storey white 仿古 shops.
      ['碧凤坊', null, { 碧凤坊: ['fanggu', 'arcade', 'fanggu'] }],
      ['大成坊', null, { 大成坊: ['walkup', 'fanggu'] }],
      ['观成巷', null, { 观成巷: ['arcade'] }],
      // D4 (ISSUES B106): 因果巷 is lined with four- and five-storey white-tiled walk-ups over kitchenware and hotel-supply
      // shops (全景 2019-04); 闾邱坊巷 with five-storey white flats of the 1980s estates and old whitewashed houses with
      // shuttered shops (2017-05); 沙皮巷 with low old houses and white walk-ups (2022-01); 财神里弄 runs between a blank
      // white wall and a six-storey walk-up (2017-05).
      // (B119: the north side by 全景 2019-04 #5–6, west to east: at 人民路's corner the five-storey 百顺温泉会所, black
      // granite steps under blue glass; a three-storey white walk-up; a four-storey office with a blue-glass stair tower
      // and a gated car-park yard east of it; then walk-ups again. It stood empty under a lawn till B119.)
      ['因果巷', null, { 因果巷: { north: [[[-336, 432], ['office']], [[-302, 430], ['walkup']], [[-279, 430], ['store']], [[-258, 433], []], [[-236, 436], ['walkup']], [[-120, 460], ['walkup', 'store', 'walkup']]], south: ['walkup', 'store', 'walkup'] } }],
      // (B107: 闾邱坊巷's west half is one-storey old houses under dark tiles, ivy over the walls, 全景 2017-05 #4–5; its
      // east half the walk-ups and the grey-brick three-storey 经纬宾馆 of the 1930s, #8–10. Kinds by the nearer anchor.)
      ['闾邱坊巷', null, { 闾邱坊巷: [[[-270, 662], ['oldrow', 'oldrow', 'suzhou']], [[-80, 696], ['walkup', 'minguo', 'walkup', 'oldrow']]] }],
      ['沙皮巷', null, { 沙皮巷: ['suzhou', 'walkup'] }],
      ['财神里弄', null, { 财神里弄: ['walkup'] }],
      // E4 (ISSUES B108): 旧学前 is lined both sides with four- and five-storey white-tiled walk-ups over shops and banks
      // (全景 2019-04, #1–10); 曹胡徐巷's west end with walk-ups over shuttered shops and hotels, its east end old
      // houses behind peeling walls (2019-04); 东花桥巷 walk-ups with small shops, then old walls (2017-05, 2014-05);
      // 史家巷 walk-ups, white walls and shabby two-storey shops (2017-05); 菉葭巷 walk-ups west, old low houses east (2019-04).
      // C5 (ISSUES B109): 东百花巷, 花驳巷 and 王天井巷's north end run through 1980s estates, four- and five-storey walk-ups
      // set back behind low whitewashed walls under grey tiles, hedges and shrubs between, no shops (全景 2019-04, 2022-09).
      ['东百花巷', null, { 东百花巷: ['estate'] }],
      ['花驳巷', null, { 花驳巷: ['estate', 'estate', 'oldrow'] }],
      // 范庄前 and 新春巷: shabby two-storey shophouses and old houses, a street market of stalls in 新春巷 (2016-03, 2019-04).
      ['范庄前', null, { 范庄前: ['oldrow', 'oldrow', 'walkup'] }],
      // (C6, B117: between 西麒麟巷 and 吴直殿巷 its west side is a 3.8 m white wall round a cleared lot gone to grass,
      // 全景 2016-03 #2–5, satellite; the wall is laid with the sweep's finds.)
      // (South of 西麒麟巷 the old houses the map fills in stand as they are: a strip cleared for a row of 老房子 a few
      // metres deep left the lanes off it, 长春巷, 金太史巷, 永定寺弄, a bare yard, B117.)
      ['新春巷', null, { 新春巷: { east: [[[-645, 30], ['oldrow']], [[-600, -160], null]], west: [[[-645, 30], ['oldrow']], [[-612, -170], []], [[-592, -310], null]] } }],
      // C6 (ISSUES B117): 西美巷 and 花街巷 run through 1980s estates, five-storey walk-ups behind whitewashed walls with
      // lattice windows under dark tiles (laid with the sweep's finds), hedges, no shops (全景 2019-04, 2022-09).
      ['西美巷', null, { 西美巷: ['estate'] }],
      ['花街巷', null, { 花街巷: ['estate'] }],
      // F5 (ISSUES B110): 钮家巷 is a lane people live on, one-storey old houses under dark tiles between four-storey
      // walk-ups, a corner shop or two (全景 2019-04 #4–11); not the 仿古 shop street it was.
      // C4 (ISSUES B111): 曹家巷 is old whitewashed walls and roller-shuttered sheds, one- and two-storey houses with tiled
      // door hoods, and the walk-ups of an estate behind low walls (全景 2019-04 #3–4); not 仿古 timber shops.
      // (B115: its first stretch the long row of shuttered sheds, B111's leftovers.)
      ['曹家巷', null, { 曹家巷: ['shed', 'oldrow', 'estate'] }],
      // D6 (ISSUES B113): 富仁坊巷 is a restaurant street of five- to seven-storey walk-ups and hotels, signs over every
      // shopfront, motorbikes parked along both kerbs (全景 2019-04 #3–4); not two-storey 仿古 shops.
      // F1 (ISSUES B114): 北园路's north side from 百家巷 east: 政园小区's five-storey walk-ups behind railings, its gate at
      // 59号, then a row of two-storey shuttered workshops and stores (津津食品 at 75号; 全景 2019-04 #6–10). Its south
      // side is walls and hoardings, laid by streetProfiles.mjs.
      // (East of about 880 the north side is lorries parked on open ground behind low walls, #11–12: a zone of no kinds.)
      ['北园路北', null, { 北园路: { north: [[[740, 1990], ['estate']], [[855, 1975], ['shed', 'shed', 'oldrow']], [[950, 1962], []]] } }],
      ['富仁坊巷', null, { 富仁坊巷: ['walkup', 'midrise', 'store'] }],
      // 吉由巷: five- and six-storey hotels and walk-ups, a convenience store and a café on the ground floor (全景 2019-04).
      ['吉由巷', null, { 吉由巷: ['walkup', 'midrise'] }],
      ['钮家巷', null, { 钮家巷: ['oldrow', 'oldrow', 'walkup'] }],
      ['旧学前', null, { 旧学前: ['walkup', 'walkup', 'store', 'walkup'] }],
      // (F4, B112: past 佛兰弄 its south side is an estate's long wall, walk-ups behind; old houses opposite, 全景 #3–4.)
      ['曹胡徐巷', null, { 曹胡徐巷: [[[416, 792], ['walkup', 'walkup', 'oldrow']], [[489, 807], ['oldrow', 'walkup', 'oldrow']], [[605, 830], ['estate', 'oldrow']]] }],
      ['东花桥巷', null, { 东花桥巷: [[[383, 874], ['walkup', 'walkup', 'oldrow']], [[491, 901], ['oldrow', 'oldrow', 'walkup']]] }],
      ['史家巷', null, { 史家巷: [[[161, 745], ['walkup', 'walkup', 'oldrow']], [[310, 775], ['oldrow', 'walkup', 'oldrow']]] }],
      // (F4, B112: its east end, new three-storey 苏式 houses behind white walls and a grey-brick four-storey hotel, 全景 #5–6.)
      // E6 (ISSUES B115, 全景 2019-04): 调丰巷 and 阔巷 between five- and six-storey walk-ups, roller-shuttered shops and
      // a car park's ramp under them; 莲目巷's west half walk-ups and a bank's tax office, its east half old houses;
      // 草桥弄 old white walls and small houses, walk-ups behind fences, a school's gate; 元和路's south side white
      // three- and four-storey blocks (its north side 市一中's railed wall, laid with the sweep's finds).
      ['调丰巷', null, { 调丰巷: ['walkup', 'midrise'] }],
      ['阔巷', null, { 阔巷: ['walkup', 'store', 'walkup'] }],
      ['莲目巷', null, { 莲目巷: [[[230, -112], ['walkup', 'office', 'walkup']], [[330, -92], ['oldrow']]] }],
      ['草桥弄', null, { 草桥弄: ['oldrow', 'walkup', 'estate'] }],
      // (F6, B120: east of 草桥弄's school gate the south side is the school playground's railed wall, nothing built along it.)
      ['元和路', null, { 元和路: { south: [[[430, -358], ['walkup']], [[530, -343], []]], north: [] } }],
      ['菉葭巷', null, { 菉葭巷: [[[429, 654], ['walkup', 'walkup', 'oldrow']], [[468, 663], ['oldrow', 'oldrow', 'walkup']], [[680, 702], ['suzhou', 'suzhou', 'walkup']]] }],
      // F6 (ISSUES B120). 附一院's campus south of 定慧寺巷 (全景 2017-05 无名巷 #1–13, satellite): rows of five-storey
      // walk-ups of the 1980s behind whitewashed walls under grey tiles in its north half, then the hospital's ward blocks,
      // five and six storeys of white under grey eaves, glass porches, car parks between; the map had filled it with
      // one-storey old houses. '*': the unnamed lanes inside the ring. (South of 550 it goes on into F7, to 十梓街.)
      ['附一院', [[785, -372], [995, -372], [995, -552], [785, -552]], { '*': [[[880, -405], ['estate']], [[860, -500], ['ward', 'ward', 'estate']]], 八宝街: [[[898, -405], ['estate']], [[898, -500], ['ward']]] }],
      // 官太尉桥's west side, along the canal (全景 2019-04 #2–5): an estate's whitewashed wall with lattice windows under
      // grey tiles (laid with the sweep's finds), five-storey walk-ups behind, bamboo; no shops. By 干将路 a car park.
      ['官太尉桥', null, { 官太尉桥: { west: [[[925, -105], []], [[960, -200], ['estate']]] } }],
      // 石匠弄 (2019-04 #1–4): two-storey white houses with shops on the east side, a three-storey hotel by 干将路; on the
      // west a car park under the trees between it and the canal, a public toilet by the bridge (laid with the toilets).
      ['石匠弄', null, { 石匠弄: { east: [[[952, -100], ['walkup']], [[980, -190], ['oldrow', 'suzhou']]], west: [] } }],
      // 甫桥下塘 (2017-05 #1–8): five-storey walk-ups of the 1980s behind whitewashed walls and iron gates, small gardens;
      // a four-storey hotel with shops at 鹅颈湾's corner.
      ['甫桥下塘', null, { 甫桥下塘: [[[630, -313], ['walkup', 'store']], [[658, -420], ['estate', 'estate', 'walkup']]] }],
      // 皇宫后 (2016-03, 2019-04 #1–6): on the west a school's playground behind a wave-topped wall with railings, then a
      // long whitewashed wall (both laid with the sweep's finds); on the east walk-ups behind hedges, then two-storey old
      // houses with garage doors.
      ['皇宫后', null, { 皇宫后: { east: [[[547, -371], ['estate']], [[564, -505], ['oldrow']]], west: [] } }],
      // D3 (ISSUES B122). 装驾桥巷 (全景 2014-05, 2017-05 #1–9): at the 皮市街 end four-storey walk-ups over a fruit market
      // and a corner shop; then the 1980s estates, four- and five-storey walk-ups (some painted dark red) behind
      // whitewashed walls with lattice windows; west of 殿基巷 one- and two-storey old houses behind peeling walls under
      // dark tiles, front doors and vegetable plots on the lane. Not the dark timber 仿古 shops it had.
      ['装驾桥巷', null, { 装驾桥巷: [[[-90, 1076], ['walkup', 'store', 'walkup']], [[-165, 1060], ['estate']], [[-215, 1045], ['estate', 'oldhouse']], [[-320, 1020], ['oldhouse']]] }],
      // 谢衙前 (2014-05 #1–2): on the north a courtyard house's tall white wall with a stone door frame, a one-storey
      // shuttered shop under tiles, walk-ups behind; on the south an estate behind a lattice-windowed wall.
      // (E3, B123: east of 谢衙前 #4 its north side is 苏州市第三中学, a modern block behind white railings on grey piers
      // and the school's gate; its south side 苏州市立医院东区's wards behind the same railings, car parks between; at
      // #4–5 an old two-storey community office and shabby shops, 全景 2014-05, 2017-05 #2–5.)
      ['谢衙前', null, { 谢衙前: { north: [[[-40, 1092], ['oldhouse', 'walkup']], [[60, 1110], ['oldhouse']], [[210, 1146], ['ward']]], south: [[[-40, 1088], ['estate']], [[40, 1100], ['oldrow']], [[90, 1112], ['estate']], [[210, 1138], ['ward']]] } }],
      // 大王家巷 (2014-05, 2017-05 #1–10): the estates' grey-streaked four-storey walk-ups with iron window grilles, behind
      // low walls under tiles; at its west end a long white wall with a stone doorway and two-storey shops (棋牌室).
      ['大王家巷', null, { 大王家巷: [[[-160, 1190], ['estate']], [[-280, 1156], ['estate', 'oldrow']], [[-380, 1135], ['oldrow', 'walkup']]] }],
      // 敬文里 (2017-05 #1–7): tall old whitewashed walls at its west end, then walk-ups of the estates both sides.
      ['敬文里', null, { 敬文里: [[[-420, 1197], ['oldhouse', 'suzhou']], [[-320, 1218], ['estate']]] }],
      // 前庙巷 (2014-05, 2017-05 #1–2): four-storey walk-ups, one-storey shuttered shops under tiles between them.
      // (E3, B123: east of 前庙巷 #3 a three-metre lane of one-storey old houses, peeling whitewash, dark tiles, front
      // doors and drying washing, 全景 2014-05, 2017-05 #4–10.)
      ['前庙巷', null, { 前庙巷: [[[-60, 1214], ['estate', 'oldrow', 'walkup']], [[100, 1290], ['oldhouse']]] }],
      // 殿基巷 (2014-05, 2017-05 #1–4): one-storey white houses on the lane, walk-ups behind low walls.
      ['殿基巷', null, { 殿基巷: ['oldhouse', 'estate'] }],
      // E3 (ISSUES B123). 狮林寺巷 (全景 2019-04 #1–5): on the south three- and four-storey shabby walk-ups over silk and
      // clothes shops for the garden's visitors, wires everywhere; on the north one-storey shops under tiles, and toward
      // 园林路 old whitewashed walls and gables with a gate. Not the dark timber 仿古 teahouses it had.
      ['狮林寺巷', null, { 狮林寺巷: { north: [[[340, 1182], ['oldrow']], [[470, 1209], ['oldhouse', 'oldrow']]], south: ['walkup'] } }],
      // 潘儒巷 (2017-05 #2–6): 狮子林's tall white wall all along the south (left as it is); on the north one-storey old
      // houses with dark timber doors, two- and three-storey white houses at the 临顿路 end.
      // (F3, B128: east of 园林路, 2017-05 #1–3: on the north old houses behind whitewashed walls with lattice windows and
      // an old gatehouse, the lane brick-paved; on the south two-storey shabby shops under fret-patterned fascias.)
      ['潘儒巷', null, { 潘儒巷: { north: [[[300, 1340], ['walkup', 'oldhouse']], [[400, 1362], ['oldhouse']], [[545, 1400], ['oldhouse']], [[640, 1425], null]], south: [[[470, 1378], null], [[545, 1392], ['oldrow']], [[700, 1430], null]] } }],
      // 园林路 (2017-05, 2019-04 #1–5): south of 潘儒巷 狮子林's wall on the west, two-storey shabby shops for the visitors on
      // the east; north of it the shops on the west and a long white wall with fan-shaped pictures on the east (not laid: an
      // unnamed lane runs right behind the compact map's pavement there). (South of
      // 狮林寺巷 and on into E2 left as they are.)
      // (F3, B128: from 白塔东路 to 狮子林巷, 2019-04 #2–5, three- and four-storey white walk-ups under grey pent eaves both
      // sides, shops under them: hotels, jade and tea, a dark-clad tea house; low black rails along the kerbs.)
      ['园林路', null, { 园林路: { east: [[[546, 1050], ['walkup', 'fanggu']], [[524, 1125], ['walkup', 'fanggu']], [[508, 1190], ['walkup', 'fanggu']], [[490, 1280], ['oldrow']], [[455, 1420], null], [[430, 1520], null]], west: [[[546, 1050], ['walkup', 'fanggu']], [[524, 1125], ['walkup', 'fanggu']], [[508, 1190], ['walkup', 'fanggu']], [[490, 1280], null], [[452, 1415], ['oldrow']], [[430, 1520], null]] } }],
      // F3 (B128). 狮子林巷 (2019-04 #1–4): on the north three- and four-storey shabby walk-ups over rolling shutters, then
      // a little garden (laid with the cell's sites); on the south 狮林苑's walk-ups, the first over shops, then the
      // estate's white wall with a double door, a 配电所 and the arch gate. Not the bare paving and 仿古 shops it had.
      ['狮子林巷', null, { 狮子林巷: { north: [[[515, 1220], ['walkup']], [[590, 1230], ['walkup']], [[614, 1240], []]], south: [[[515, 1215], ['walkup']], [[575, 1222], ['estate']]] } }],
      // 传芳巷 west of 平江路 (2019-04 #1, 2017-05 #2): on the north one-storey old houses, peeling plaster, a little gate
      // porch and an octagonal window; on the south 狮林苑 behind its wall. East of it (#3) a car park on the north, the
      // hotel on the south (the cell's sites); then old houses (satellite). Not the timber 仿古 shops it had both sides.
      ['传芳巷', null, { 传芳巷: { north: [[[650, 1240], ['oldhouse', 'oldrow']], [[745, 1250], ['oldrow', 'oldhouse']], [[830, 1258], []], [[880, 1262], ['oldhouse']]], south: [[[650, 1236], ['estate']], [[750, 1246], ['oldrow']], [[820, 1250], null]] } }],
      // 坝上巷 (2019-04 #1–4): on the north a three-storey 苏式 hotel with a red timber porch, then the walk-ups of the
      // estate between 坝上巷 and 潘儒巷 behind white walls and red-framed gates; on the south five-storey walk-ups, a
      // little car park under big trees with a pavilion (the cell's sites), then a walk-up on a grey stone base.
      ['坝上巷', null, { 坝上巷: { north: [[[508, 1303], ['suzhou']], [[570, 1320], ['estate']]], south: [[[525, 1300], ['estate']], [[583, 1316], []], [[616, 1330], ['walkup']]] } }],
      // 后芳弄 (2017-05 #1–2): on the south a five-storey walk-up on a stone base and a car park; on the north the estate's
      // white wall under tiles, walk-ups behind.
      ['后芳弄', null, { 后芳弄: { south: ['walkup', 'oldrow'], north: ['estate'] } }],
      // G3 (ISSUES B131). 仓街 from 张家巷's latitude to the cell's south edge (全景 2014-05 #6, 2019-04 #1–5): north of
      // 白塔东路 old whitewashed house walls on the west, a car park and walk-ups on the east; at 白塔东路 shabby two-storey
      // shops both sides; south of it on the west long whitewashed walls and gables of one-storey old houses, a courtyard
      // gate, on the east two-storey shabby houses with a striped awning, then blue corrugated hoardings round cleared
      // ground (the cell's finds). Not the timber 仿古 shops both sides it had. (South of the cell as it was.)
      ['仓街', null, { 仓街: { west: [[[1100, 1190], ['oldhouse']], [[1102, 1142], ['oldrow', 'oldhouse']], [[1122, 1085], ['oldhouse']], [[1150, 955], null]], east: [[[1100, 1190], ['estate']], [[1104, 1142], ['oldrow', 'oldhouse']], [[1130, 1066], []], [[1150, 955], null]] } }],
      // 张家巷 (2014-05 #1–4): a lane of one-storey whitewashed old houses under dark tiles, peeling, washing under little
      // tin awnings, front doors and barred windows, no shops; east of 1140 five-storey walk-ups behind a white wall
      // on the south and on the north behind the houses.
      ['张家巷', null, { 张家巷: { north: [[[1055, 1298], ['oldhouse']], [[1140, 1320], ['oldhouse', 'estate']]], south: [[[1055, 1294], ['oldhouse']], [[1140, 1316], ['estate']]] } }],
      // C3 (ISSUES B127). 西大营门 (全景 2019-04, 2022-09 #1–3; satellite where there is no panorama): from 桃花坞大街 to
      // 大营弄 one- and two-storey old houses both sides; north of 大营弄 the west side is the 桃花坞 quarter being rebuilt,
      // new 仿古 houses with white gables standing back behind a green printed hoarding (SWEEP_FINDS), the east side old
      // houses and five-storey walk-ups of the 1980s behind old walls. Not the timber 仿古 shops both sides it had.
      // (The hoarding runs on some 60 m into C2, #2 looking north; beyond that left as it is.)
      ['西大营门', null, { 西大营门: { west: [[[-870, 1300], ['oldhouse', 'oldrow']], [[-900, 1440], ['rebuilt']], [[-940, 1620], null]], east: [[[-870, 1300], ['oldhouse', 'oldrow']], [[-900, 1440], ['oldhouse', 'estate']], [[-940, 1620], null]] } }],
      // 大营弄 (2019-04 #1–2, satellite): the north side's new dark timber 仿古 houses left as they are; on the south
      // three-storey walk-ups of the 1980s behind an old whitewashed wall. (West of 1040, in B3, left as it is.)
      // (B3, B132, 2022-09 #1–5: west of about -1000 the south side is one long whitewashed wall under tiles, fan-shaped
      // paintings on it, a white railing along the kerb (SWEEP_FINDS); on the north the new houses end at about -1040,
      // then the rebuilt quarter's green hoarding, big trees behind a hedge and a tiled grey wall, and a guard booth by
      // 廖家巷. Cleared and left empty.)
      // (B3 third re-sweep, 2022-09 #1–5, every way looked at again. North side: from about -985 to -1045 a new
      // three-storey 苏式 block of white walls and deep red timber galleries standing back behind a paved forecourt,
      // hedges, ginkgos and stone blocks (#1, #2), not the timber shopfronts on the lane; then the rebuilt quarter's
      // hoarding with new 苏式 houses and big trees behind it (#3); then to 廖家巷 a row of big trees over a hedge before
      // a high grey wall (#4), the five-storey blue glass block that stood there cleared. South side: the fan-painted wall
      // (SWEEP_FINDS); at 廖家巷's corner a one- and two-storey white house with lattice windows and a timber door (#5).)
      ['大营弄', null, { 大营弄: { south: [[[-950, 1380], ['estate']], [[-1060, 1352], []], [[-1120, 1338], []], [[-1156, 1327], ['!', 'oldwhite']]],
        north: [[[-960, 1378], null], [[-1012, 1365], ['!', 'redloft']], [[-1078, 1353], ['!', 'rebuilt']], [[-1125, 1343], ['!']], [[-1152, 1338], ['!']]] } }],
      // 官库巷 (2017-05 #1–3): at 桃花坞大街 four- and five-storey walk-ups both sides over phone shops and a cheap hotel;
      // then walk-ups on the east with a row of stalls under striped awnings before them, old houses on the west; north of
      // there a four-metre lane between one-storey old houses, peeling whitewash, timber doors, washing, a bath house's
      // sign. (On into C2 left as it is.)
      ['官库巷', null, { 官库巷: { east: [[[-652, 1265], ['walkup']], [[-662, 1300], ['walkup']], [[-677, 1370], ['oldhouse']], [[-700, 1480], null]], west: [[[-652, 1265], ['walkup']], [[-662, 1300], ['oldhouse']], [[-677, 1370], ['oldhouse']], [[-700, 1480], null]] } }],
      // 骆驼桥浜 (2017-05 #1–5): four-storey walk-ups both sides at 桃花坞大街, a guest house and shops over the corner's
      // food cart and vegetable stall; north of them one- and two-storey old houses, a yard wall with a hexagonal lattice
      // window, then an alley between high whitewashed walls.
      ['骆驼桥浜', null, { 骆驼桥浜: [[[-598, 1285], ['walkup']], [[-618, 1390], ['oldhouse']]] }],
      // 河沿街 (2015-07 #1–6, satellite): a three-metre alley between two-storey old houses, shops under awnings, washing
      // and wires overhead. The river runs behind the east row, the houses' backs on the water; it only comes out beside
      // the lane for the last stretch to 单家桥 (left open). (Its south end, in C4, the same: 2015-07 #1 looking south,
      // the satellite's close roofs.)
      ['河沿街', null, { 河沿街: { west: [[[-740, 1060], ['oldrow', 'oldhouse']], [[-765, 1195], ['oldrow']]], east: [[[-740, 1060], ['oldrow', 'oldhouse']], [[-756, 1150], ['oldrow', 'oldhouse']], [[-767, 1200], null]] } }],
      // 前同仁街 (2015-07 #1): two-storey old houses, a tailor's, shutters, washing on poles.
      ['前同仁街', null, { 前同仁街: ['oldrow', 'oldhouse'] }],
      // 西墙角's east end at 河沿街 (2015-07 #1): a crowded lane of one-storey shops under blue awnings, a wine shop's
      // banner, two-storey old houses behind. (The rest has no panorama: left as it is.)
      ['西墙角', null, { 西墙角: [[[-790, 1156], ['oldrow']], [[-880, 1125], null], [[-885, 1000], null], [[-1300, 700], null]] }],
      // B3 (ISSUES B132). 桃花坞大街 west of 中街路 (全景 2020-03, 2022-09 #5–17), a car road now (its paved part east of
      // 中街路 the street profile's): on the north shabby three-storey walk-ups over a supermarket and fruit shops and old
      // two-storey shops to about -1260; a white garden wall with a moon gate under big trees (SWEEP_FINDS); then estate
      // walk-ups behind low white walls and railings to 桃花桥路. On the south two-storey old white shophouses, shutters,
      // a three-storey garage block, a few houses. Not the white 苏式 shop rows both sides it had.
      // (B3 second re-sweep: the corner by 桃坞桥 open as far as about -1100, granite, stone balls and trees by the bridge's
      // balustrade, 中街路 #1; the old houses begin east of there.)
      // (B3 re-sweep, every point and way looked at again, 2020-03 and 2022-09 #1–18. West of 中街路, north side, east to
      // west: the corner a green hoarding over a low wall (#11), two-storey old houses (#10), a shabby three-storey block
      // over shops (#12), a white wall with lattice windows (SWEEP_FINDS), a house, three-storey gable-roofed blocks over a
      // row of shops under one long blue board, air-conditioners (#8, #13), a two-storey fruit shop and a one-storey house
      // (#14); then from about -1290 to 桃花桥路 no house on the street: a low white wall under tiles, a hedge, big trees,
      // e-bikes and bollards (SWEEP_FINDS), the estates' walk-ups far behind (#5–7, #15–17). South side: the corner a
      // two-storey white house (#10), two-storey old houses with shutters all along (#9, #12, #13, #16), the moon gate's
      // garden wall under a big camphor (#14, SWEEP_FINDS), a three-storey white garage block (#7, #15). East of 中街路
      // (the street profile's 小巷 to 单家桥): one- and two-storey old houses both sides (#1, #2); on the north the corner
      // a car park (#4) and back behind a hedged car park a three-storey block of restaurants (#3).)
      // (B3 road re-sweep 11-07, every row of 桃花坞大街 again after an independent check: the quarter's rows, whose blocks
      // run 8–14 compact-map metres from wherever a zone begins, came out a storey or a block off where the warp squeezes
      // the street to a third (a two-storey shop where the panorama has a low wall, a block across the lane's mouth). The
      // quarter now only clears, the real blocks as well, east of about -965 to 桃花桥路; every house is laid out by
      // itself from the panoramas below (SWEEP_BLOCKS, 桃花坞大街).)
      ['桃花坞大街西段', null, { 桃花坞大街: {
        north: [[[-950, 1166], null], [[-1010, 1150], ['!']], [[-1090, 1135], ['!']], [[-1122, 1131], ['!']], [[-1150, 1128], ['!']],
          [[-1172, 1122], ['!']], [[-1192, 1116], ['!']], [[-1207, 1112], ['!']], [[-1218, 1109], ['!']], [[-1230, 1106], ['!']], [[-1248, 1101], ['!']],
          [[-1272, 1095], ['!']], [[-1292, 1090], ['!']], [[-1310, 1085], ['!']], [[-1393, 1065], ['!']], [[-1360, 1073], ['!']], [[-1375, 1069], ['!']]],
        south: [[[-950, 1160], null], [[-1010, 1145], ['!']], [[-1080, 1131], ['!']], [[-1124, 1125], ['!']], [[-1160, 1115], ['!']],
          [[-1200, 1103], ['!']], [[-1250, 1090], ['!']], [[-1279, 1083], ['!']], [[-1296, 1078], ['!']], [[-1313, 1073], ['!']],
          [[-1350, 1064], ['!']], [[-1385, 1056], ['!']]],
      } }],
      // 韩衙庄 (2014-05 #2–7, 无名巷 #1; 2022-09 #1 at 桃花桥路): a lane of one- and two-storey old houses, whitewash peeling
      // off grey render and tiled fronts, barred windows, washing on poles, tin shacks, no shops; on the north from 桃花桥路
      // a grass plot, then a long high whitewashed wall with lattice windows (SWEEP_FINDS). Not the timber shops it had.
      // (B3 third re-sweep, 2014-05 #2–7 and 2022-09 #1, every point and way again. North side: from 桃花桥路 a grass strip
      // before the high white wall (#2), the wall on with grey brick lattice windows (#3, #4); then one-storey old houses
      // under dark tiles, grey and dirty, timber doors, washing on bamboo (#5–#7), five-storey estate blocks left standing
      // behind them (#7); tall dawn redwoods and parked e-bikes by 廖家巷 (大营弄 #5). South side: two-storey shabby white
      // houses at 桃花桥路 (#1, #2), one- and two-storey homes (#3), a brick shack under corrugated sheet among rubble (#4),
      // two-storey tiled and rendered houses with AC units and barred windows (#5, #7), one-storey ones with awnings (#6).
      // No shops, no roller shutters.)
      // (B3 fourth re-sweep, 无名巷 #1, 2014-05, which the compact map has as 韩衙庄 by -1230: one-storey old houses on the
      // north, a two-storey one with a door hood on the south, one-storey ones west of it both sides (#1 front), all of
      // them with the foot of the wall tarred black a metre up: oldhome1d, oldhome2d.)
      ['韩衙庄', null, { 韩衙庄: {
        north: [[[-1410, 1206], []], [[-1380, 1228], []], [[-1345, 1255], []], [[-1318, 1280], []], [[-1299, 1295], ['!', 'oldhome1']], [[-1265, 1308], ['!', 'oldhome1d']],
          [[-1230, 1322], ['!', 'oldhome1d']], [[-1193, 1328], ['oldhome1']], [[-1172, 1334], ['!']]],
        south: [[[-1405, 1201], ['!', 'oldhome2']], [[-1385, 1212], ['!', 'oldhome2']], [[-1358, 1232], ['!', 'oldhome1', 'oldhome2']], [[-1336, 1255], ['!', 'shack']],
          [[-1318, 1272], ['!', 'oldhome2']], [[-1299, 1281], ['!', 'oldhome2']], [[-1265, 1294], ['!', 'oldhome1d']], [[-1230, 1309], ['!', 'oldhome2d']], [[-1193, 1315], ['!', 'oldhome1']]],
      } }],
      // 宝城桥街 (2017-05 #2–3, 2019-04 #1): one- and two-storey old houses, peeling whitewash, shutters and a shop or two,
      // wires and washing; a white wall with a lattice window at 桃花桥路.
      // (B3 fourth re-sweep, 2019-04 #1, 2017-05 #2–3, 2022-09 from 桃花桥路 and 桃花坞大街; real anchors, '!' clearing the
      // real blocks too. North side from 桃花桥路: a white wall with lattice windows behind a hedge, a two-storey white
      // house back behind it (#1); one-storey old houses under tiled eaves, grey peeling walls and timber doors (#2); two-
      // storey white houses (#3 back); a yard open to the lane with cars, washing, bins and a big tree, one-storey houses
      // across it (#3). South side: the corner a low tiled white wall, trees and a newer two-storey white house back
      // behind it (#1, 2022-09); two-storey old houses, barred windows, timber doors, AC units, no shops (#2); two- and
      // three-storey shabby blocks over shuttered little shops (#3). West of the cell (A3) as it was.)
      ['宝城桥街', null, { 宝城桥街: {
        north: [[[-1412, 1062], ['!', 'white2Back']], [[-1438, 1055], ['!', 'oldhome1']], [[-1458, 1051], ['!', 'oldhome2']], [[-1474, 1050], ['!', 'oldhome1Yard']],
          [[-1492, 1047], ['!', 'oldhome1Yard', 'oldhome2']], [[-1520, 1044], ['oldhouse', 'oldrow', 'oldhouse']]],
        south: [[[-1412, 1054], ['!', 'suzhou2Back']], [[-1440, 1047], ['!', 'oldhome2']], [[-1460, 1044], ['!', 'oldhome2']], [[-1474, 1042], ['!', 'shutter23']],
          [[-1492, 1040], ['!', 'shutter23']], [[-1520, 1038], ['oldhouse', 'oldrow', 'oldhouse']]],
      } }],
      // 前新街 (2017-05 #1–3): old white houses and walls, a red-brick works wall, a small new garden with a pavilion, a
      // three-storey walk-up at 韩衙庄.
      // (B3 fourth re-sweep, 2017-05 #1–3, every way again; real anchors. East side from 大营弄: a red-brick works under a
      // grey gable (#1 left and back), a high wall smothered in ivy over a red brick foot (#1 front, SWEEP_FINDS), then a
      // long peeling white yard wall with little tiled door hoods and one-storey old houses behind it to the bend (#2 left
      // and back). West side: a new 苏式 compound of white halls under tile-capped gables behind hedges and a paved
      // forecourt (#1 right and back); at the bend a small garden, a pavilion, a lake rock, a big tree and a one-storey
      // white house (#2 right; placed after the quarters). Along the west-running end, north: one-storey old white houses
      // behind a yard with a tree, bins and a van (#3 right), one-storey ones on (#3 front); south: one-storey old houses
      // at the bend (#2 front), a three-storey white block with balconies behind a hedge (#3 left and back), one-storey
      // houses on (#3 front). Not the two-storey timber houses and roller-shuttered garages it had.)
      ['前新街', null, { 前新街: {
        // (B3 fifth re-sweep: behind the yard wall by the bend two- and three-storey white houses, ivy up one, 2017-05 #2
        // looking 42°: they hide the works and the five-storey block from there. The hall opposite the works, its gables
        // and timber window, is laid out by itself below, SWEEP_BLOCKS.)
        east: [[[-1082, 1316], ['brick2']], [[-1084, 1292], ['!', 'oldhome23Back']], [[-1087, 1275], ['!', 'oldhome23Back']]],
        west: [[[-1090, 1328], ['!', 'hall1Back']], [[-1093, 1300], ['!']], [[-1096, 1278], ['!']]],
        north: [[[-1104, 1262], ['!']], [[-1118, 1259], ['!', 'oldlowBack']], [[-1138, 1257], ['!', 'oldhome1']]],
        // (Anchors on the lane's own line: the warp folds points a few metres south of it far off along it.)
        south: [[[-1104, 1254], ['!', 'walkup3n']], [[-1128, 1251], ['!', 'oldhome1']]],
      } }],
      // 桃花桥路 (B3 second re-sweep, 全景 2022-09 #1–10; zones by the real point nearest, '!' clearing the real blocks
      // too). East side from 平四路: the long hoarding of the rebuilt quarter, trees behind it (#1, SWEEP_FINDS); a shabby
      // three-storey block with an outside gallery by the lane's mouth (#2); trees behind a low white wall (#3); a row of
      // three-storey new 苏式 blocks, white under grey eaves and balconies, shops below and parking bays before them, to
      // 韩衙庄 (#4–#7); one-storey old houses under the camphors, a non-motor parking strip before them (#8, #9); a car
      // park (#10) and two-storey white shops at 桃花坞大街's corner (#10). West side: three-storey white 公房 behind a low
      // wavy-topped wall and a big tree (#1, #2); a row of new one-storey halls under big gables (#3); one-storey old
      // houses (#4); then to 桃花坞大街 big trees, low white walls and old one-storey houses well back behind them, a green
      // railing along the kerb (#5–#9, SWEEP_FINDS); two-storey shops behind parked cars at the corner (#10). Not the
      // 苏式 gateways, timber restaurants and four-storey flat-roofed blocks it had.
      // (B3 third re-sweep, 韩衙庄 #1 at the lane's mouth, 2022-09: on the east its south corner two- and three-storey
      // shabby houses over little shops; on the west across from it a long two-storey white block, flat-roofed with a
      // railing round the roof, a little back behind the green railing.)
      ['桃花桥路', null, { 桃花桥路: {
        // (B3 fifth re-sweep: south of the lane at about 1320 the long new 苏式 block is laid out by itself below, SWEEP_BLOCKS;
        // the quarter only clears its ground, and builds on from about 1252.)
        east: [[[-1458, 1440], ['!']], [[-1452, 1393], ['!', 'oldblock']], [[-1449, 1373], ['!']], [[-1446, 1320], ['!']], [[-1438, 1252], ['!', 'fanggu']], [[-1434, 1230], ['!', 'fanggu']],
          [[-1427, 1189], ['!', 'oldrow23']], [[-1422, 1160], ['!', 'oldlow']], [[-1408, 1100], ['!']], [[-1403, 1074], ['!', 'suzhou2']]],
        west: [[[-1458, 1428], ['!', 'walkup3']], [[-1451, 1380], ['!', 'hall1']], [[-1447, 1322], ['!', 'oldlow']], [[-1440, 1250], ['!', 'oldlowBack', 'oldwhiteBack']],
          // (B3 fifth re-sweep: opposite 韩衙庄 the one-storey house and the railed two-storey block behind it, SWEEP_BLOCKS.)
          // (桃花坞大街 second road re-sweep 11-07: the two-storey shops stand north of about 1090, 桃花桥路 2022-09 #10
          // looking 257°; the compact map had put them on the corner itself, where 桃花坞大街 #5 looking 257° and #17
          // looking 257° have a big tree and the low white wall.)
          [[-1433, 1202], ['!']], [[-1422, 1150], ['!', 'oldlowBack']], [[-1413, 1104], ['!', 'oldrow2']], [[-1410, 1088], ['!']],
          // (B3 fourth re-sweep, 2022-09 at (-1410,1080) looking 220–250°, 宝城桥街 2019-04 #1 right: the last stretch to
          // 宝城桥街 is the corner's lattice-windowed wall behind a hedge and the green railing, no house on the street.)
          [[-1414, 1066], ['!']]],
      } }],
      // 中街路 from 西墙角 to 桃花坞大街 (B3 second re-sweep, 全景 2022-09 #1–5, 中街路-1巷): the 桃花坞 quarter being rebuilt,
      // a dark green hoarding along both sides under the camphors with nothing to be seen behind but trees (SWEEP_FINDS);
      // on the east the public bike dock and a hedge by the bridge, granite paving, stone balls and trees at 桃坞桥, no
      // kiosk shops; at 西墙角 on the east an open lot with stone balls and a P sign, old white houses well back behind
      // it, a three-storey old block among trees on the west (#5). The corner of 廖家巷 north of 桃花坞大街 on the east, the
      // quarter's hoarding (中街路 #2).
      ['中街路', null, {
        中街路: {
          east: [[[-1088, 945], null], [[-1097, 977], ['!', 'oldwhiteBack']], [[-1105, 1012], ['!']], [[-1118, 1060], ['!']], [[-1129, 1100], ['!']], [[-1134, 1120], ['!']]],
          west: [[[-1094, 945], null], [[-1103, 972], ['!', 'oldblock']], [[-1113, 1010], ['!']], [[-1124, 1060], ['!']], [[-1132, 1100], ['!']], [[-1137, 1120], ['!']]],
        },
        廖家巷: { east: [[[-1139, 1150], ['!']], [[-1144, 1215], null]] },
      }],
      // 廖家巷 in the cell (B3 third re-sweep, 全景 2017-05 #1, #3, 2019-04 #4, 2022-01 #2, #5; from north, real points):
      // east side by 平四路 a lawn behind a green mesh fence, a modern three-storey office of white and grey glass far back
      // (#2); a grey stone-faced wall under trees, a strip of grass (#3, SWEEP_FINDS); a modern white block, glass up a few
      // steps, e-bikes before it (#4); at 大营弄 the corner's forecourt, a guard booth, stone balls and dawn redwoods
      // (大营弄 #5). South of 大营弄 a high whitewashed two-storey old house, one end in scaffolding (#5); at 前新街 a
      // two-storey white gable, an open lot of parked cars (#1). West side by 平四路 white houses with little shops under
      // awnings (#2); estate blocks of five and six storeys behind thick trees (#3); the nursing home's four-storey white
      // block behind its folding gate (ESTATE_GATES), a two-storey tiled house, a row of dawn redwoods (#4); at 韩衙庄 an
      // old two-storey white gable, barred windows, a green cabinet (#5); south of it shabby one-storey houses; at 前新街 a
      // two-storey white house (#1). No shops but by 平四路. Not the timber shopfronts, the 生煎 shop and the six-storey
      // block it had.
      ['廖家巷', null, { 廖家巷: {
        east: [[[-1144, 1172], null], [[-1148, 1222], ['!']], [[-1151, 1262], ['!', 'oldhome2']], [[-1153, 1300], ['!', 'oldhome2b']], [[-1158, 1322], ['!']],
          [[-1162, 1346], ['!']], [[-1167, 1372], ['!', 'modern3']], [[-1173, 1405], ['!']], [[-1181, 1445], ['!', 'modern3Back']]],
        west: [[[-1150, 1172], null], [[-1156, 1225], ['!', 'oldlow']], [[-1159, 1258], ['!', 'oldhome2']], [[-1163, 1295], ['!', 'oldhome2', 'oldlow']], [[-1167, 1322], ['!', 'oldhome2']],
          [[-1170, 1345], ['!', 'flat4']], [[-1177, 1372], ['!', 'flat4', 'oldhome2']], [[-1183, 1425], ['!', 'estateFar']], [[-1192, 1475], ['!', 'oldshop12']]],
      } }],
    ];
    const keepReal = (b) => Array.isArray(b) ? false : b.n != null || b.civic || ((b.s === STYLE.COMMERCIAL || b.s === STYLE.MODERN) && b.h >= 11);
    const bboxOf = (p) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); } return [x0, y0, x1, y1]; };
    const overlaps = (ring) => {
      const [x0, y0, x1, y1] = bboxOf(ring), R = unflat(ring);
      for (const k of [...quarterKeepOut, ...gateGround, ...kaimingPark]) { const K = unflat(k); if (R.some((pt) => pointInRing(pt, K)) || K.some((pt) => pointInRing(pt, R))) return true; }
      for (const q of outBuildings) {
        if (q.gone) continue;
        const [qx0, qy0, qx1, qy1] = bboxOf(q.p);
        if (qx1 < x0 || qx0 > x1 || qy1 < y0 || qy0 > y1) continue;
        const Q = unflat(q.p);
        if (Q.some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, Q))) return true;
      }
      // Nor on water, a lawn or a square.
      for (const list of [waterPolys, green, plazas]) for (const g of list) { const [gx0, gy0, gx1, gy1] = bboxOf(g.p); if (gx1 < x0 || gx0 > x1 || gy1 < y0 || gy0 > y1) continue; const G = unflat(g.p); if (R.some((pt) => pointInRing(pt, G))) return true; }
      return false;
    };
    const lanesOf = (names) => kept.filter((r) => names.has(nameOf(r.n)) && !r.u && !r.b);
    const done = [];
    // (The white-stone ONLY mall seen from 碧凤坊's east end stands across 临顿路, in cell F5: that sweep places it.)
    // The old estates' gates on the streets (ISSUES B114, src/world/estateGates.ts): piers, a canopied side door, a
    // folding gate, a guard booth. Placed before the lanes are lined, so the blocks and yard walls keep off them.
    // Every estate gate the grid sweep finds goes in this list, from the panorama.
    // [name, street, real point of the drive's middle, drive width (m), how far the folding gate is drawn (0..1)]
    const ESTATE_GATES = [
      // 政园小区, 北园路 59号 (全景 2019-04 from (770,1980) looking 300-315°: square grey piers, a curved canopy over the
      // side door on the west, a folding gate half across, a blue booth and notice board; five-storey walk-ups behind).
      ['政园小区', '北园路', [752, 1990], 6, 0.45],
      // 草桥实验小学 on 草桥弄 (E6, 全景 2022-11 #2: a folding gate between stone piers, the guard's room, the name on a
      // granite tablet; B115). A school, not an estate, but the gate is the same kind of thing.
      ['草桥实验小学', '草桥弄', [283, -310], 5, 0.6],
      // The school gates on 元和路 (E6, the user 11-04: school gates too; B119), facing each other: 江苏省苏州第一中学's
      // on the north side between tall grey stone piers with ball lamps, iron gates behind (全景 2019-04 from (466,-340)
      // looking 358°); 苏州国际预科学校's on the south side, a folding gate between brick piers (looking 176°).
      ['苏州第一中学', '元和路', [466, -326], 7, 0.3],
      ['苏州国际预科学校', '元和路', [466, -355], 6, 0.6],
      // D3 (B122): on 大王家巷's north side, green iron gates through a three-storey white block, the playground behind
      // (全景 2017-05 大王家巷 #2 looking 339°). OSM puts 苏州敬文实验小学 just north of it; the name is ours, not read.
      ['苏州敬文实验小学', '大王家巷', [-192, 1189], 5, 0.85],
      // E3 (B123): 苏州市第三中学 on 谢衙前's north side, a folding gate between grey stone piers, the name on a tablet
      // (全景 2017-05 谢衙前 #3 looking 349°).
      ['苏州市第三中学', '谢衙前', [194, 1146], 6, 0.75],
      // B3 third re-sweep: a nursing home's gate on 廖家巷's west side, a folding gate drawn most of the way across between
      // piers, its four-storey white block behind with 护理院 along the top (全景 2019-04 廖家巷 #4 looking 257°; the
      // name only as far as it can be read).
      ['护理院', '廖家巷', [-1177, 1367], 6, 0.8],
      // D5 spot-check 11-10: the 老年大学 gate on the west of 庆元坊's arm north to 马医科 (brought back to the map), a folding
      // gate by a granite name wall over a hedge, the white-tiled guard's room north of it (全景 2014-05 庆元坊 #1 looking
      // 259°, 169°; the name only as far as it can be read).
      ['老年大学', '', [-459, -47], 6, 0.6],
    ];
    for (const [name, street, [rx, ry], width, drawn] of ESTATE_GATES) {
      const F = streetFrameAt(street, rx, ry);
      if (!F) { done.push(`${name}大门：没有${street}`); continue; }
      const half = width / 2, w0 = F.w0;
      // The gate and its booth's ground, and a drive in: cleared, paved, kept clear of trees and parked cars.
      const cleared = clearSite(rectRing(F, -half - 2.6, half + 2.8, w0 - 0.2, w0 + 4), keepReal) + clearSite(rectRing(F, -half, half, w0, w0 + 14), keepReal);
      const drive = rectRing(F, -half, half, w0, w0 + 14);
      plazas.push({ p: signedArea(unflat(drive)) > 0 ? drive : unflat(drive).reverse().flat() });
      civicKeepOut.push(rectRing(F, -half - 2.6, half + 2.8, w0 - 0.5, w0 + 14));
      gateGround.push(rectRing(F, -half - 2.8, half + 3.0, w0 - 0.5, w0 + 14));
      // (Blocks reaching onto it go too, whatever their middle: the shops' rows stood against the piers.)
      const G = unflat(rectRing(F, -half - 2.6, half + 2.8, w0, w0 + 6));
      for (const b of outBuildings) if (!b.gone && !b.civic && b.n == null && (unflat(b.p).some((pt) => pointInRing(pt, G)) || G.some((pt) => pointInRing(pt, unflat(b.p))))) b.gone = true;
      const [gx, gy] = F.at(0, w0);
      estateGates.push(r1(gx), r1(gy), r3(F.ang), width, nameIndex(name), drawn);
      // (The drive through the gate and the lanes behind it are the estate's: gated, no town traffic, as the panorama's
      // 禁止驶入 board has it. 无名41 ran through 政园小区's gate: the cars stuck at the folding gate, 汽车不连通, and the
      // gate stood on its carriageway. Flooded over the car lanes sharing points behind it, not past a street of a
      // higher class nor beyond 600 m: then only the drive itself.)
      const line = [...F.at(-half, w0 + 0.5), ...F.at(half, w0 + 0.5)];
      const isLane = (r) => !r.u && !r.b && r.k === 2 && !r.nt;
      const through = kept.filter((r) => isLane(r) && r.w >= 3 && segsCross(r.p, line));
      if (through.length) {
        // (Points behind the gate line only: lanes meeting the drive out on the street stay open.)
        const vk = (r) => { const s = new Set(); for (let i = 0; i < r.p.length; i += 2) if (F.uw(r.p[i], r.p[i + 1])[1] > w0 + 0.5) s.add(`${r.p[i]},${r.p[i + 1]}`); return s; };
        const inside = new Set(through), todo = [...through];
        let len = 0;
        while (todo.length && len <= 600) {
          const r = todo.pop(), V = vk(r);
          for (let i = 0; i + 3 < r.p.length; i += 2) len += Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
          for (const o of kept) if (!inside.has(o) && isLane(o) && !nameOf(o.n) && [...vk(o)].some((k) => V.has(k))) { inside.add(o); todo.push(o); }
        }
        const gated = len <= 600 ? [...inside] : through;
        for (const r of gated) r.nt = 1;
        done.push(`${name}大门 门里 ${gated.length} 段${len > 600 ? '（超 600 m，只封门口那段）' : ''}`);
      }
      done.push(`${name}大门 清 ${cleared}`);
    }
    // Yellow box markings (黄色网状线, no stopping; ISSUES R62) where the panoramas show them, painted by markings.ts:
    // [where, street, real middle, length along the street (m), width across (null: the carriageway's, kerb to kerb
    // less 0.3 m each side)]. On a street of two carriageways each gets one.
    const YELLOW_BOXES = [
      // C6: 养育巷 across 花街巷 and 富郎中巷, the whole crossing (全景 2019-04 花街巷 #6).
      ['养育巷花街巷口', '养育巷', [-766, -537], 11, null],
      // F3: 白塔东路 across 园林路's mouth (全景 2019-04 园林路 #1, 白塔东路 #13); before the hotel's drive (#5–6).
      ['白塔东路园林路口', '白塔东路', [549, 1024], 9, null],
      ['书香府邸门口', '白塔东路', [826, 1079], 9, null],
      // B3 re-sweep: 桃花坞大街 at the mouth of the lane north into the estates (全景 2022-09 #7, #15, #16).
      // (Second road re-sweep 11-07: along the kerb only, not across the carriageways: on the north at the lane's mouth
      // (#7 looking 76°, 346°, #15 looking 256°, 346°), two little ones in the parking strip on the south before the two-
      // storey houses (#16 looking 166°, 256°, #6 looking 77°); none before the garage (#15 looking 166°). [.., true: against
      // the kerb on the real point's side, the nearest carriageway only.])
      ['桃花坞大街侧巷口', '桃花坞大街', [-1318, 1086], 9, 2.4, true],
      // (And on into the lane's mouth past the kerb, where #7 looking 346° and #15 looking 346° have it at their feet: a
      // number for `kerb`, metres on out past it.)
      ['桃花坞大街侧巷口里', '桃花坞大街', [-1318, 1088], 5, 4, 5.3],
      ['桃花坞大街南停车带东', '桃花坞大街', [-1338, 1072.5], 4, 2.2, true],
      ['桃花坞大街南停车带西', '桃花坞大街', [-1349, 1070.5], 4, 2.2, true],
      ['桃花坞大街南停车带西头', '桃花坞大街', [-1362, 1068], 4, 2.2, true],
      // B3 second re-sweep: 桃花桥路 across 韩衙庄's mouth (全景 2022-09 #7).
      ['桃花桥路韩衙庄口', '桃花桥路', [-1430, 1201], 10, null],
    ];
    for (const [where, street, [rx, ry], len, wid, kerb] of YELLOW_BOXES) {
      const [mx, my] = warp(rx, ry);
      const near = [];
      for (const r of kept) {
        if (nameOf(r.n) !== street || r.u || r.b) continue;
        let best = null;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4), [px, py, d] = closestOnSegment(mx, my, ax, ay, bx, by);
          if (!best || d < best.d) best = { d, x: px, y: py, ang: Math.atan2(by - ay, bx - ax), w: r.w };
        }
        if (best && best.d < 14) near.push(best);
      }
      near.sort((a, b) => a.d - b.d);
      const boxes = kerb ? near.slice(0, 1) : near.filter((q, i) => i === 0 || (Math.abs(Math.cos(q.ang - near[0].ang)) > 0.9 && Math.hypot(q.x - near[0].x, q.y - near[0].y) > 3)).slice(0, 2);
      for (const q of boxes) {
        // (Against the kerb: moved out from the carriageway's line to the side the real point is on.)
        const ux = Math.cos(q.ang), uy = Math.sin(q.ang), side = Math.sign((mx - q.x) * -uy + (my - q.y) * ux) || 1, o = kerb ? side * (q.w / 2 - 0.3 - wid / 2 + (typeof kerb === 'number' ? kerb : 0)) : 0;
        yellowBoxes.push(r1(q.x - uy * o), r1(q.y + ux * o), r3(q.ang), len, r1(wid ?? q.w - 0.6));
      }
      done.push(boxes.length ? `${where}网状线${boxes.length > 1 ? ' ×2' : ''}` : `${where}网状线：没有${street}`);
    }
    // Other road paint (B3 second re-sweep; markings.ts paintMarks): a zebra crossing away from any signal, straight
    // across the street (kind 0: [kind, street, real middle, its depth along the street]); a yellow box along a kerb, a
    // non-motor parking strip (1), or the yellow zigzag before a bus stop (2) ([kind, street, real from, real to, width
    // across]; the side the real points are on).
    const PAINT_MARKS = [
      // 桃花桥路: a zebra by the lane's mouth south of the hoarding (#2); the zigzag before the bus stop on the east by
      // 韩衙庄 (#7); yellow non-motor parking strips under the camphors, the east side south of 韩衙庄 (#8) and the west
      // side either side of it (#7, #8).
      [0, '桃花桥路', [-1452, 1404], 4],
      [2, '桃花桥路', [-1432, 1244], [-1429, 1226], 2.2],
      [1, '桃花桥路', [-1418, 1186], [-1413, 1160], 1.6],
      [1, '桃花桥路', [-1440, 1218], [-1435, 1176], 1.6],
      // (B3 third re-sweep) 大营弄 west of the new houses (全景 2022-09 #1–5): a dashed yellow centre line, a white diamond
      // ahead of the zebra at 廖家巷 on the side leaving it (#5 looking east), the zebra across the junction's mouth (#5).
      [3, '大营弄', [-990, 1368], [-1150, 1332]],
      [4, '大营弄', [-1112, 1340], 1.4, 1.4],
      [0, '大营弄', [-1153, 1332], 4],
      // (B3 fifth re-sweep) 桃花桥路 coming south to 桃花坞大街 (2022-09 #10 looking 167°): a white straight-on arrow in
      // its one lane before the stop line ([7, street, real point, real point the way of travel, arrow mask (2 straight)]).
      // (Painted here, not by the junction's lane rule, which paints none in a lane going every way: turnLanes.ts.)
      // (Just ahead of the panorama's point: the compact map has the stop line five metres on.)
      [7, '桃花桥路', [-1402, 1082], [-1400, 1070], 2],
      // (B3 桃花坞大街 road re-sweep 11-07) A zebra across both carriageways some thirty metres east of 桃花桥路 (2022-09
      // #17 looking 77°, right ahead), and one across 廖家巷's mouth (#11 looking 350°).
      [0, '桃花坞大街', [-1378, 1075], 4],
      [0, '桃花坞大街', [-1378, 1064], 4],
      [0, '廖家巷', [-1163, 1137], 4],
      // (#11 stands on the junction's west crossing, 2022-09 #11 looking 80° and 350°: the zebra runs on west under it.)
      [0, '桃花坞大街', [-1149, 1129], 4],
      [0, '桃花坞大街', [-1151, 1121], 4],
      // (Second road re-sweep 11-07) Straight-on arrows in the westbound lane west of 中街路 (2022-09 #11 looking 260°) and
      // east of the side lane (#16 looking 76°).
      [7, '桃花坞大街', [-1165, 1127.3], [-1178, 1124], 2],
      [7, '桃花坞大街', [-1327, 1082], [-1339, 1079.6], 2],
    ];
    for (const [kind, street, p0, p1, wid] of PAINT_MARKS) {
      const near = (mx, my) => {
        let best = null;
        for (const r of kept) {
          if (nameOf(r.n) !== street || r.u || r.b) continue;
          for (let j = 0; j + 3 < r.p.length; j += 2) {
            const [ax, ay, bx, by] = r.p.slice(j, j + 4), [px, py, d] = closestOnSegment(mx, my, ax, ay, bx, by);
            if (!best || d < best.d) best = { d, x: px, y: py, ang: Math.atan2(by - ay, bx - ax), w: r.w };
          }
        }
        return best && best.d < 14 ? best : null;
      };
      if (kind === 3) {
        // Along every piece of the street between the two points' feet.
        const a = warp(...p0), b = warp(...p1), D = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / D, dy = (b[1] - a[1]) / D;
        let n = 0;
        for (const r of kept) {
          if (nameOf(r.n) !== street || r.u || r.b) continue;
          for (let j = 0; j + 3 < r.p.length; j += 2) {
            const [ax, ay, bx, by] = r.p.slice(j, j + 4), ta = (ax - a[0]) * dx + (ay - a[1]) * dy, tb = (bx - a[0]) * dx + (by - a[1]) * dy;
            const lo = Math.max(0, Math.min(ta, tb)), hi = Math.min(D, Math.max(ta, tb));
            if (hi - lo < 1 || closestOnSegment((ax + bx) / 2, (ay + by) / 2, a[0], a[1], b[0], b[1])[2] > 14) continue;
            const f0 = (lo - ta) / (tb - ta), f1 = (hi - ta) / (tb - ta), mx = ax + (bx - ax) * (f0 + f1) / 2, my = ay + (by - ay) * (f0 + f1) / 2;
            paintMarks.push(3, r1(mx), r1(my), r3(Math.atan2(by - ay, bx - ax)), r1(Math.abs(f1 - f0) * Math.hypot(bx - ax, by - ay)), 0);
            n++;
          }
        }
        done.push(`${street}中心虚线 ${n} 段`);
        continue;
      }
      if (kind === 7) {
        // In the lane of travel from p0 toward p1: the middle of the motor lane right of the centre line (the parking
        // strip, where there is one, left out).
        const a = warp(...p0), b = warp(...p1), q = near(...a);
        if (!q) { done.push(`${street}导向箭头：没有路`); continue; }
        let tx = Math.cos(q.ang), ty = Math.sin(q.ang);
        if (tx * (b[0] - a[0]) + ty * (b[1] - a[1]) < 0) { tx = -tx; ty = -ty; }
        const pkRoad = kept.find((r) => nameOf(r.n) === street && r.pk), lane = (q.w / 2 - (pkRoad ? 2.2 : 0)) / 2;
        paintMarks.push(7, r1(q.x + ty * lane), r1(q.y - tx * lane), r3(Math.atan2(ty, tx)), 4.5, wid);
        done.push(`${street}导向箭头`);
        continue;
      }
      if (kind === 4) {
        const q = near(...warp(...p0));
        if (q) paintMarks.push(4, r1(q.x - Math.sin(q.ang) * p1), r1(q.y + Math.cos(q.ang) * p1), r3(q.ang), 3, wid);
        done.push(q ? `${street}菱形预告` : `${street}菱形预告：没有路`);
        continue;
      }
      if (kind === 0) {
        const q = near(...warp(...p0));
        if (q) paintMarks.push(0, r1(q.x), r1(q.y), r3(q.ang), p1, r1(q.w - 0.6));
        done.push(q ? `${street}斑马线` : `${street}斑马线：没有路`);
        continue;
      }
      const a = warp(...p0), b = warp(...p1), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], q = near(...m);
      if (!q) { done.push(`${street}路面黄线：没有路`); continue; }
      const ux = Math.cos(q.ang), uy = Math.sin(q.ang), side = Math.sign((m[0] - q.x) * -uy + (m[1] - q.y) * ux) || 1;
      const len = Math.abs((b[0] - a[0]) * ux + (b[1] - a[1]) * uy), o = side * (q.w / 2 - 0.3 - wid / 2);
      // (Turned so the kerb is on its left, +w in markings.ts.)
      paintMarks.push(kind, r1(q.x - uy * o), r1(q.y + ux * o), r3(side > 0 ? q.ang : q.ang + Math.PI), r1(len), wid);
      done.push(`${street}${kind === 1 ? '非机动车停车框' : '公交站折线'}`);
    }
    // A bridge's wide paved terraces either side beyond its pavements, a granite balustrade along their outer edge, the
    // water out of sight behind it (B3 fifth re-sweep; terrain.ts makes them decks level with the pavements): [street,
    // terrace width (m)]. 中街路's 桃坞桥 (全景 2022-09 中街路 #3 looking 76° and 256°, 桃花坞大街 #18 looking 160°): brick
    // paving some 7 m out on either side, bins, e-bikes and a lamp on it, the balustrade at its edge.
    for (const [street, real, width] of [['中街路', [-1128, 1104], 6]]) {
      const [qx, qy] = warp(...real);
      const decks = kept.filter((r) => nameOf(r.n) === street && r.b && !r.u && r.p.length >= 4 && unflat(r.p).some(([x, y]) => Math.hypot(x - qx, y - qy) < 25));
      let n = 0;
      for (const r of decks) {
        const [ax, ay] = r.p.slice(0, 2), [bx, by] = r.p.slice(-2), L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
        const reach = r.w / 2 + frontOf(r), hw = width / 2;
        for (const side of [1, -1]) {
          // (Left of a→b is side 1.) Not toward the street's other carriageway beside it.
          const nx = -uy * side, ny = ux * side;
          if (decks.some((q) => q !== r && closestOnSegment((ax + bx) / 2 + nx * 4, (ay + by) / 2 + ny * 4, ...q.p.slice(0, 2), ...q.p.slice(-2))[2] < 4)) continue;
          const o = reach + hw, ext = 3;
          const p0 = [ax - ux * ext + nx * o, ay - uy * ext + ny * o], p1 = [bx + ux * ext + nx * o, by + uy * ext + ny * o];
          // (Its outer edge on the left: the balustrade side.)
          const [s0, s1] = side > 0 ? [p0, p1] : [p1, p0];
          bridgeWalks.push(...[...s0, ...s1].map(r1), hw);
          n++;
        }
      }
      done.push(`${street}桥两侧砖铺平台 ${n}`);
    }
    // Parking bays painted on a lot off the street (B3 fifth re-sweep; markings.ts paintMarks kind 5): any lot, given as
    // a ring of real points; the bays stand in rows along its first edge (a→b), the first row against it, then a 6 m
    // aisle and two rows back to back, and so on while they fit inside the ring. Each bay at its real size, [where, real
    // ring, { w across, d deep, look 0 yellow-filled with white lines between, 1 white outline only }].
    const LOT_BAYS = [
      // 桃花坞大街's north-east corner at 中街路 (全景 2020-03 #4 looking 353°): a little lot between the corner and the old
      // white block, four or five bays painted yellow with white lines between them and a white word in each, nose-in
      // from the street with a strip of paving before them, a notice board and trees behind.
      ['桃花坞大街中街路口停车场', [[-1130, 1135.5], [-1120, 1135.8], [-1120, 1146], [-1130, 1146]], { w: 2.5, d: 5, look: 1 }],
      // Across 廖家巷's mouth west of it (2022-09 #11 looking 350°, 中街路 #2 looking 345°): the brick forecourt before the
      // old white houses, bays marked out in yellow lines, nose-in from the street.
      ['廖家巷口停车场', [[-1158, 1133.5], [-1146, 1135], [-1146, 1141], [-1158, 1140]], { w: 2.5, d: 5, look: 1 }],
    ];
    for (const [where, ring, { w = 2.5, d = 5, look = 0 } = {}] of LOT_BAYS) {
      const R = ring.map(([x, y]) => warp(x, y));
      const [a, b] = R, L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      // Inward: toward the ring's middle.
      const cx = R.reduce((t, p) => t + p[0], 0) / R.length, cy = R.reduce((t, p) => t + p[1], 0) / R.length;
      const sgn = ((cx - a[0]) * -uy + (cy - a[1]) * ux) > 0 ? 1 : -1, nx = -uy * sgn, ny = ux * sgn;
      const inside = (x, y) => pointInRing([x, y], R);
      let n = 0;
      // Row lines: 0, then pairs after each 6 m aisle.
      for (let row = 0; row < 12; row++) {
        const off = row === 0 ? 0 : d + 6 + (row - 1) * d + Math.floor((row - 1) / 2) * 6;
        let put = 0;
        for (let u = 0; u + w <= L + 0.01; u += w) {
          const corners = [[u, off], [u + w, off], [u + w, off + d], [u, off + d]].map(([p, q]) => [a[0] + ux * p + nx * q, a[1] + uy * p + ny * q]);
          if (!corners.every(([x, y]) => inside(x, y) || closestOnSegment(x, y, a[0], a[1], b[0], b[1])[2] < 0.05)) continue;
          const mx = a[0] + ux * (u + w / 2) + nx * (off + d / 2), my = a[1] + uy * (u + w / 2) + ny * (off + d / 2);
          // (Kind 5 a yellow bay, 6 a white-outlined one: along the row its width, across it its depth.)
          paintMarks.push(look ? 6 : 5, r1(mx), r1(my), r3(Math.atan2(uy, ux)), w, d);
          put++; n++;
        }
        if (!put && row > 0) break;
      }
      done.push(`${where}车位 ${n}`);
    }
    // ---------- The scenic spots' main gates, where the T-key tour lands (ISSUES B126, src/world/scenicGates.ts) ----------
    // The tour used to land on whatever road was nearest the middle of each place: behind 拙政园, on 狮子林's far side,
    // 盘门's back street. Each gate is built from the panoramas (the kinds' looks are in scenicGates.ts) at its real
    // point, and the tour lands on the pavement or forecourt in front of it, facing it. Records: x, y (the middle of
    // the gate's front), the angle along its front (the place on the left, +w), kind, name, the landing spot x, y.
    // Mirrors SCENIC in scenicGates.ts.
    {
      const SCENIC = { SPOT: 0, ZHUOZHENG: 1, MUSEUM: 2, SHIZILIN: 3, BEISITA: 4, SHUANGTA: 5, CANGLANG: 6, WANGSHI: 7, YIYUAN: 8, WENMIAO: 9, PANMEN: 10, ARCH: 11, TING: 12 };
      // [place, street, real point of the gate's front middle, kind, set back (true: where the real point is, behind a
      //  forecourt; false: its front at the back of the pavement), the ground it takes [u0, u1, depth] (u to the right
      //  seen from the street), the core no building may reach into [u0, u1, depth], how far out the tour lands (m)]
      const SCENIC_GATES = [
        // 东北街 north side facing 园林路's mouth (全景 2017-05 (434,1501)): a gatehouse faced in grey square tiles
        // set diagonally (砖细), 拙政园 in gold on a dark board, black doors in a stone frame, a little tiled roof; east
        // a long board of the garden's picture on the wall, then the two-storey dark timber 西售票处; west a white wall
        // with a moon gate.
        ['拙政园', '东北街', [431, 1509], SCENIC.ZHUOZHENG, false, [-15, 27, 10], [-4, 26, 8], 6],
        // 东北街 north side (全景 2017-05 (305,1472)): 贝聿铭's gate, an opening framed in dark grey stone under a steel
        // truss canopy with a timber ceiling, white walls edged in grey; the name on a white panel to the east; a long
        // grey canvas awning along the west wall over the queue.
        ['苏州博物馆', '东北街', [303, 1482], SCENIC.MUSEUM, false, [-28, 17, 8], [-6.5, 6.5, 5], 7],
        // 园林路 west side (全景 2019-04 (490,1268)): a round-headed opening in a high white wall under a dark tiled
        // coping, black iron gates folded back, the name board over it, a poster frame beside.
        ['狮子林', '园林路', [482, 1266], SCENIC.SHIZILIN, false, [-12, 12, 3], [-2.5, 2.5, 2], 5],
        // The north edge of the forecourt at 人民路 and 西北街 (全景 2022-09 人民路, 2019-04 西北街, satellite): a gate of
        // three bays under three sweeping roofs, the middle one higher, on dark red posts, facing the square.
        ['北寺塔', '西北街', [-468, 1352], SCENIC.BEISITA, true, [-7, 7, 6], [-6.5, 6.5, 5], 9],
        // 定慧寺巷 north side on the 双塔 court's axis (全景 2017-05, 2019-04 (866,-339)): a three-bay gate hall open behind
        // red timber railings, red lanterns, a white gable wall on its west, a stone lion at its east corner.
        ['双塔', '定慧寺巷', [880, -332], SCENIC.SHUANGTA, false, [-6.5, 7.5, 7], [-5.5, 6, 5.5], 4],
        // 阔家头巷 north side (全景 2014-08 (936,-1285)): a gate house with a black door between grey stone piers and drum
        // stones, red lanterns and couplets, the heritage plates on the wall to its west. (On 轿厅's axis, below.)
        ['网师园', '阔家头巷', [931, -1279], SCENIC.WANGSHI, false, [-6, 9, 7], [-5, 8, 6.5], 3.5],
        // 人民路 west side (全景 2022-11 (-252,-162)): a white gate block a little higher than the wall of lattice windows
        // on its south, a stone-framed door with 怡园 over it, a big blue-framed picture of the garden beside.
        ['怡园', '人民路', [-270, -166], SCENIC.YIYUAN, false, [-5.5, 5.5, 5], [-4.6, 4.6, 4], 3],
        // 人民路 west side (全景 2022-01 (-67,-1501)): a plain opening in the long red wall, one dark red leaf open, black
        // plates either side, the blue number plate 人民路 613.
        ['苏州文庙', '人民路', [-79, -1503], SCENIC.WENMIAO, false, [-8, 8, 2], [-2, 2, 1], 3],
        // West of 东大街 at 西二路's mouth (全景 2022-01 (-495,-2227), satellite): across a big car park, a memorial gate of
        // three bays on granite posts with drum stones, red-lacquered beams, the middle roof high and sweeping, the
        // ticket hall behind it, 瑞光塔 beyond on the axis. The way in to both 盘门 and 瑞光塔 from the town.
        ['盘门景区', '东大街', [-540, -2238], SCENIC.PANMEN, true, [-9, 9, 16], [-8, 8, 14], 10],
        // F3 (B128): not a scenic spot but 狮林苑's gate on 狮子林巷's south side, built with the same kit (scenicGates.ts
        // estateArch; no tour stop): a round-headed opening in the estate's white wall, the middle raised under its own
        // tiled roof, black iron gates folded back, 狮林苑 on a stone tablet over it (全景 2019-04 狮子林巷 #4 looking
        // 132–171°, 传芳巷 #1 looking 172°).
        ['狮林苑', '狮子林巷', [621, 1226], SCENIC.ARCH, false, [-6, 6, 4], [-1.8, 1.8, 2], 3],
        // 平江路's stele pavilion at its south mouth, on the river side facing the street, under big camphors (全景
        // 2017-05 (966,-25) looking 270–300°; scenicGates.ts stelePavilion; ISSUES B129). No tour stop (the 平江路
        // landing is up the street).
        ['平江路碑亭', '平江路', [960, -21], SCENIC.TING, false, [-3.6, 3.6, 4.2], [-2.2, 2.2, 3.6], 3],
      ];
      /** Cuts the garden walls where they run inside the ring (a compact-map ring), piece by half metre. */
      const cutGardenWalls = (ring) => {
        const R = unflat(ring);
        let cut = 0;
        for (let i = gardenWalls.length - 1; i >= 0; i--) {
          const w = gardenWalls[i], pts = [];
          for (let k = 0; k + 3 < w.length; k += 2) {
            const [ax, ay, bx, by] = w.slice(k, k + 4), L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L / 0.5));
            for (let j = k ? 1 : 0; j <= n; j++) pts.push([ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n]);
          }
          if (!pts.some((p) => pointInRing(p, R))) continue;
          const runs = [];
          let run = [];
          for (const p of pts) {
            if (pointInRing(p, R)) { if (run.length >= 2) runs.push(run); run = []; cut++; } else run.push(p);
          }
          if (run.length >= 2) runs.push(run);
          gardenWalls.splice(i, 1, ...runs.filter((r) => Math.hypot(r[r.length - 1][0] - r[0][0], r[r.length - 1][1] - r[0][1]) > 0.6).map((r) => {
            const keep = r.map((_, j) => j === 0 || j === r.length - 1);
            thin(r, keep, 0, r.length - 1, 0.05);
            return r.filter((_, j) => keep[j]).flat().map(r1);
          }));
        }
        return cut;
      };
      /** The garden's own gate records (gardenGates, 6 numbers each) near the scenic gate go; others are side ways in. */
      const settleGardenGates = (n, gx, gy, near) => {
        for (let i = gardenGates.length - 6; i >= 0; i -= 6) {
          if (gardenGates[i + 5] !== n) continue;
          if (Math.hypot(gardenGates[i] - gx, gardenGates[i + 1] - gy) < near) gardenGates.splice(i, 6);
          else gardenGates[i + 4] = 0;
        }
      };
      const pushGate = (F, u, w, kind, n, spot) => {
        const [gx, gy] = F.at(u, w);
        scenicGates.push(r1(gx), r1(gy), r3(F.ang), kind, n, r1(spot[0]), r1(spot[1]));
      };
      for (const [place, street, [rx, ry], kind, setBack, [s0, s1, sd], [c0, c1, cd], out] of SCENIC_GATES) {
        const F = streetFrameAt(street, rx, ry);
        if (!F) { done.push(`${place}大门：没有${street}`); continue; }
        const n = nameIndex(place);
        let u = 0, w = F.w0;
        if (setBack) [u, w] = F.uw(...warp(rx, ry));
        // 网师园's gate stands on its 轿厅's axis (the residence runs north from it: 轿厅, 万卷堂, 撷秀楼).
        if (kind === SCENIC.WANGSHI) {
          const [mx, my] = warp(rx, ry);
          const halls = outBuildings.filter((b) => !b.gone && b.n != null && nameOf(b.n) === '轿厅').map((b) => [b, Math.hypot(ringCentre(b.p)[0] - mx, ringCentre(b.p)[1] - my)]).sort((a, c) => a[1] - c[1]);
          if (halls.length && halls[0][1] < 40) u = F.uw(...ringCentre(halls[0][0].p))[0];
        }
        const G = frame(...F.at(u, w), F.ux, F.uy);
        let cleared = clearSite(rectRing(G, s0, s1, -1.5, sd), keepReal);
        civicKeepOut.push(rectRing(G, s0, s1, -2.6, sd));
        gateGround.push(rectRing(G, s0, s1, -0.5, sd));
        // No shop board or shopfront in the gate's ground (the museum's name board had hung under its canopy).
        gateRaster.fill([rectRing(G, s0, s1, -0.5, sd)], 1, 0.3);
        scenicGround.fill([rectRing(G, s0, s1, -1.5, sd)], 1, 0.3);
        // Set back behind a forecourt: the forecourt is open to the street (北寺塔's had an old block on its edge).
        if (setBack && w - F.w0 > 2) {
          const yard = rectRing(F, u + c0, u + c1, F.w0, w);
          cleared += clearSite(yard, (b) => !Array.isArray(b) && b.n != null);
          const Y = unflat(yard);
          for (const b of outBuildings) if (!b.gone && b.n == null && b !== station && b.s !== STYLE.PAGODA && (unflat(b.p).some((pt) => pointInRing(pt, Y)) || Y.some((pt) => pointInRing(pt, unflat(b.p))))) { b.gone = true; cleared++; }
          civicKeepOut.push(yard);
          gateGround.push(yard);
        }
        // Nothing (the museum's entrance block on the map, a house) stands in the gate's own ground.
        const core = unflat(rectRing(G, c0, c1, 0, cd));
        let gone = 0;
        for (const b of outBuildings) {
          if (b.gone || b === station || b.s === STYLE.PAGODA) continue;
          const B = unflat(b.p);
          if (B.some((pt) => pointInRing(pt, core)) || core.some((pt) => pointInRing(pt, B))) { b.gone = true; gone++; }
        }
        const cut = cutGardenWalls(rectRing(G, s0 - 0.3, s1 + 0.3, -1.2, 2.2));
        settleGardenGates(n, ...G.at(0, 0), 30);
        // 盘门景区: the car park between 东大街 and the gate (OSM still had a block on it).
        if (kind === SCENIC.PANMEN) {
          const lot = rectRing(F, u - 16, u + 16, F.w0, w + 0.5);
          clearSite(lot, (b) => !Array.isArray(b) && b.n != null);
          for (const b of outBuildings) if (!b.gone && b.n == null && pointInRing(ringCentre(b.p), unflat(lot))) b.gone = true;
          plazas.push({ p: signedArea(unflat(lot)) > 0 ? lot : unflat(lot).reverse().flat() });
          civicKeepOut.push(lot);
        }
        // (The stele pavilion stands on the strip of cobbles between the street and the river: its front pulled 1.1 m
        // in from the paving's edge, or its back hangs over the water.)
        pushGate(G, 0, kind === SCENIC.TING ? -1.1 : 0, kind, n, G.at(0, -out));
        done.push(`${place}大门 清 ${cleared + gone}、园墙 ${cut}`);
      }
      // 沧浪亭 (全景 沧浪亭街 2019-04 (65,-1577)): from 沧浪亭街 a slab bridge over the pond to a door in the white wall on
      // the south bank under a little tiled hood, the gate hall behind. The garden's outline runs out over the pond, so
      // the wall's own gate had stood halfway along the bridge (the user, 11-05: 门怎么开在桥中间): the gate goes where
      // the bridge comes ashore on the garden's side, square to it, the hall behind it in place of the map's block there;
      // the landing at the bridge's other end on 沧浪亭街.
      {
        const n = nameIndex('沧浪亭');
        let at = -1;
        for (let i = 0; i + 5 < gardenGates.length; i += 6) if (gardenGates[i + 5] === n && gardenGates[i + 4] === 1) at = i;
        if (at < 0) done.push('沧浪亭大门：没有园门');
        else {
          const [gx, gy, ang] = gardenGates.slice(at, at + 3);
          gardenGates.splice(at, 6);
          const W0 = frame(gx, gy, Math.cos(ang), Math.sin(ang));
          const wet = (x, y) => waterPolys.some((q) => pointInRing([x, y], unflat(q.p)));
          // The bridge through the old gate, and its end on the garden's side (+w), the way it runs there.
          let end = null;
          for (const r of kept) {
            if (!r.b) continue;
            let near = Infinity;
            for (let j = 0; j + 3 < r.p.length; j += 2) near = Math.min(near, closestOnSegment(gx, gy, ...r.p.slice(j, j + 4))[2]);
            if (near > 3 || (end && near >= end.near)) continue;
            const k = r.p.length - 2, pick = W0.uw(r.p[k], r.p[k + 1])[1] > W0.uw(r.p[0], r.p[1])[1];
            const [ex, ey, fx, fy] = pick ? [r.p[k], r.p[k + 1], r.p[k - 2], r.p[k - 1]] : [r.p[0], r.p[1], r.p[2], r.p[3]];
            const L = Math.hypot(ex - fx, ey - fy) || 1;
            end = { near, x: ex, y: ey, dx: (ex - fx) / L, dy: (ey - fy) / L, road: r };
          }
          // The bridge itself is a low flat run of granite slabs between short posts (全景 2019-04, 2022-01), not a hump.
          if (end?.road) end.road.fb = 1;
          // (No bridge: from the old gate inward to dry ground.)
          if (!end) { let s = 0; while (s < 15 && wet(...W0.at(0, s))) s += 0.25; const [x, y] = W0.at(0, s); end = { x, y, dx: -W0.uy, dy: W0.ux }; }
          const B = frame(end.x, end.y, end.dy, -end.dx);
          let ashore = 0;
          while (ashore < 3 && wet(...B.at(0, ashore))) ashore += 0.25;
          const G = frame(...B.at(0, ashore), B.ux, B.uy);
          cutGardenWalls(rectRing(G, -5.3, 5.3, -1.2, 1.2));
          let cleared = clearSite(rectRing(G, -5.5, 5.5, 0, 6.5), keepReal);
          const core = unflat(rectRing(G, -5.2, 5.2, 0.3, 6.2));
          for (const b of outBuildings) {
            if (b.gone || b === station || b.s === STYLE.PAGODA) continue;
            const R = unflat(b.p);
            if (R.some((pt) => pointInRing(pt, core)) || core.some((pt) => pointInRing(pt, R))) { b.gone = true; cleared++; }
          }
          civicKeepOut.push(rectRing(G, -5.5, 5.5, -1, 6.5));
          gateRaster.fill([rectRing(G, -5.5, 5.5, -0.5, 6.5)], 1, 0.3);
          // Back over the water to the far bank, and a couple of metres on.
          let d = 0.5, seenWater = false;
          for (; d < 40; d += 0.5) { const p = G.at(0, -d); if (wet(...p)) seenWater = true; else if (seenWater) break; }
          pushGate(G, 0, 0, SCENIC.CANGLANG, n, G.at(0, -(d + 2.5)));
          done.push(`沧浪亭大门 挪到桥南头 ${Math.hypot(G.ox - gx, G.oy - gy).toFixed(1)} m、桥长 ${d.toFixed(1)}、清 ${cleared}`);
        }
      }
      // Landing spots with no gate of their own: 观前街 before 玄妙观's 山门 (its front faces the street, on the right of
      // its angle); 平江路 at its south mouth on 干将东路, looking up it (no gate or archway there, 全景 2017-05, 2022-11);
      // 阊门 on 西中市 inside the gate, facing it.
      if (templeHalls.length >= 6) {
        const [hx, hy, ang, , hw] = templeHalls;
        const G = frame(hx, hy, Math.cos(ang), Math.sin(ang));
        pushGate(G, 0, 0, SCENIC.SPOT, nameIndex('观前街'), G.at(0, -(hw + 9)));
      }
      {
        let end = null;
        for (const r of kept) {
          if (nameOf(r.n) !== '平江路') continue;
          for (const k of [0, r.p.length - 2]) if (!end || r.p[k + 1] < end.y) {
            const j = k ? k - 2 : 2, L = Math.hypot(r.p[j] - r.p[k], r.p[j + 1] - r.p[k + 1]) || 1;
            end = { x: r.p[k], y: r.p[k + 1], ux: (r.p[j] - r.p[k]) / L, uy: (r.p[j + 1] - r.p[k + 1]) / L };
          }
        }
        if (end) {
          // On the street's own line up from its mouth, over 苑桥 (the mouth is the bridge over 干将河) onto the street
          // proper (it bends along 平江河; straight on is the water).
          const along = (d) => {
            let best = null;
            for (const r of kept) {
              if (nameOf(r.n) !== '平江路') continue;
              for (let j = 0; j + 3 < r.p.length; j += 2) {
                const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
                for (let t = 0; t <= L; t += 0.5) {
                  const x = ax + ((bx - ax) * t) / (L || 1), y = ay + ((by - ay) * t) / (L || 1), e = Math.abs(Math.hypot(x - end.x, y - end.y) - d);
                  if (e < 0.6 && (!best || y > best[1])) best = [x, y];
                }
              }
            }
            return best;
          };
          const at = along(36), look = along(60);
          if (at && look) scenicGates.push(r1(look[0]), r1(look[1]), 0, SCENIC.SPOT, nameIndex('平江路'), r1(at[0]), r1(at[1]));
          else done.push('平江路南口：找不到落点');
        } else done.push('平江路南口：没有平江路');
      }
      {
        const n = nameIndex('阊门');
        let at = -1;
        for (let i = 0; i + 3 < cityGates.length; i += 4) if (cityGates[i + 3] === n) at = i;
        if (at >= 0) {
          const [gx, gy, ang] = cityGates.slice(at, at + 3);
          const G = frame(gx, gy, Math.cos(ang), Math.sin(ang));
          const [ix, iy] = G.at(0, 18), R = nearestOn('西中市', ix, iy);
          const spot = R && R.d < 12 ? [R.x, R.y] : [ix, iy];
          const T = frame(gx, gy, -Math.cos(ang), -Math.sin(ang));
          pushGate(T, 0, 0, SCENIC.SPOT, n, spot);
        } else done.push('阊门：没有城门');
      }
    }
    // 太湖雪丝绸大厦 (dark glass, 19.6 m, OSM) on 人民路 at 闾邱坊巷's corner, which the compact map had dropped (B106):
    // placed before the lanes are lined, so 闾邱坊巷's blocks keep off it (B107).
    {
      const F = streetFrameAt('人民路', -355, 687);
      if (F) {
        clearSite(rectRing(F, -13, 13, F.w0 - 0.2, F.w0 + 20), keepReal);
        const b = placeBox(F, [-12, 12, F.w0, F.w0 + 18], 19.6, { s: STYLE.COMMERCIAL, ns: 0, gw: 1, n: nameIndex('太湖雪丝绸大厦') }, undefined, false, 6);
        done.push(b ? '太湖雪' : '太湖雪 放不下');
      }
    }
    // E6 (B115): 苏州温德姆花园酒店 on 干将东路's north side by 宫巷 (全景 2022-09 #21: eight storeys in cream render under a
    // grey hipped roof, a green glass entrance tower, set back behind a forecourt of parked cars, windmill palms and
    // shrubs); OSM has it, the compact map had dropped it for shops.
    {
      // (East of it an unnamed path runs up from 干将路 at real x ≈ 150: the block keeps west of it.)
      const F = streetFrameAt('干将东路', 116, -178);
      if (F) {
        clearSite(rectRing(F, -14, 14, F.w0 - 0.2, F.w0 + 18), keepReal);
        // (Its back is short of 富仁坊巷's carriageway at the compact map's half scale: a shallower block.)
        const b = placeBox(F, [-12, 12, F.w0 + 6, F.w0 + 17], 27, { s: STYLE.COMMERCIAL, ns: 0, n: nameIndex('苏州温德姆花园酒店') }, ROOF.HIP, false, 6);
        plazas.push({ p: rectRing(F, -12, 12, F.w0, F.w0 + 5.5) });
        civicKeepOut.push(rectRing(F, -13, 13, F.w0 - 0.2, F.w0 + 18));
        for (const [u, w] of [[-11, 1.0], [-5, 1.0], [5, 1.0], [11, 1.0], [-11, 4.5], [11, 4.5]]) tree(F, u, F.w0 + w, 0.9, TREE.PALM);
        done.push(b ? '温德姆' : '温德姆 放不下');
      } else done.push('温德姆：没有干将东路');
    }
    // C5 (B109): 城隍庙's whitewashed wall along 王天井巷's east side north of 范庄前, under a wave of dark tiles with
    // lattice windows (全景 2019-04, 2022-09 #15–16); the shops the compact map had there go.
    {
      // (Along the east way, 百度's 河沿下塘 since B146: the name it is found and lined by.)
      const F = streetFrameAt('河沿下塘', -640, 385);
      if (F) {
        const cleared = clearSite(rectRing(F, -36, 36, F.w0 - 0.2, F.w0 + 14), keepReal);
        // (Laid once the lanes are lined: clearing their strips takes street walls with it.)
        // Each 2 m piece set off the lane where it runs there (the lane bends; a straight run reached onto it).
        const [sx, sy] = F.at(0, 1), [ox, oy] = F.at(0, 0), side = [sx - ox, sy - oy];
        const edge = (u) => { const [x, y] = F.at(u, 0), R = nearestOn('河沿下塘', x, y), nx = -R.uy, ny = R.ux, k = nx * side[0] + ny * side[1] > 0 ? 1 : -1; return [R.x + nx * k * (R.reach + 0.7), R.y + ny * k * (R.reach + 0.7)]; };
        // (Clear of the lanes that meet it, 范庄前 at its south end: the wall stands north of it.)
        const others = kept.filter((r) => nameOf(r.n) !== '河沿下塘' && !r.u && !r.b);
        const onOther = (x, y) => others.some((r) => { for (let j = 0; j + 3 < r.p.length; j += 2) if (closestOnSegment(x, y, ...r.p.slice(j, j + 4))[2] < r.w / 2 + frontOf(r) + 2) return true; return false; });
        // (B115: a garden wall, so it has the lattice windows of the panoramas; one run between the lanes that cross it.)
        lateWalls.push(() => {
          let run = [];
          const flush = () => { if (run.length >= 4) gardenWalls.push(run.map(r1)); run = []; };
          for (let u = -35; u < 35; u += 2) {
            const a = edge(u), b = edge(Math.min(35, u + 2));
            if (onOther(a[0], a[1]) || onOther(b[0], b[1])) { flush(); continue; }
            if (!run.length) run.push(...a);
            run.push(...b);
          }
          flush();
        });
        civicKeepOut.push(rectRing(F, -36, 36, F.w0, F.w0 + 3));
        // (The lanes lined next, 范庄前's corner blocks, keep behind it: the temple's ground.)
        quarterKeepOut.push(rectRing(F, -36, 36, F.w0 - 0.2, F.w0 + 14));
        done.push(`城隍庙墙 清 ${cleared}`);
      } else done.push('城隍庙墙：没有河沿下塘');
    }
    // 吉买盛 on the south side of 马大篡巷 by 人民路 (全景 2019-04 马大篡巷 #1: a four-storey box in grey stone cladding over a
    // glass ground floor, motorbikes parked along it), B107. The compact map had small houses there.
    {
      const F = streetFrameAt('马大篡巷', -452, 498);
      if (F) {
        clearSite(rectRing(F, -16, 16, F.w0 - 0.2, F.w0 + 22), keepReal);
        const b = placeBox(F, [-15, 15, F.w0, F.w0 + 20], 17.5, { s: STYLE.COMMERCIAL, ns: 0, n: nameIndex('吉买盛') }, undefined, false, 6);
        done.push(b ? '吉买盛' : '吉买盛 放不下');
      } else done.push('吉买盛：没有马大篡巷');
    }
    // F6 (B120): the whole block between 干将东路, 凤凰街 and the two arms of 鹅颈湾 is a building site (中亿丰建设,
    // 全景 2019-04 to 2022-11; satellite: bare earth, piling, a makeshift car park, site cabins): hoardings round it
    // (laid with the sweep's finds), nothing standing inside but a row of two-storey white cabins behind the south
    // hoarding (鹅颈湾 #4). The map had 仿古 shops and walk-ups there.
    {
      const site = warpFlat([[586, -152], [694, -150], [697, -282], [588, -284]].flat(), true, 3);
      const cleared = clearSite(site, (b) => !Array.isArray(b) && b.n != null);
      quarterKeepOut.push(site);
      const F = streetFrameAt('鹅颈湾', 655, -270);
      const cabin = F && placeBox(F, [-11, 11, F.w0 + 1.5, F.w0 + 7.5], 5.8, { s: STYLE.MODERN, ns: 1, wt: 1, civic: true }, undefined, true, 4);
      done.push(`鹅颈湾工地 清 ${cleared}${cabin ? '、板房' : '、板房放不下'}`);
    }
    // E3 (B123): 苏州市立医院东区 fills the block between 白塔西路, 谢衙前 and 临顿河 (全景 2017-05 无名巷 #1–8): five- to
    // seven-storey white ward blocks, 住院部 with green glass over a canopied entrance, a footbridge between two of them,
    // car parks and gardens; the map had walk-ups and old houses there and no lanes to line. Its street fronts are lined
    // as the streets are (白塔西路's `ward`, 谢衙前's QUARTERS); inside, the small houses go and three blocks stand.
    {
      const ring = warpFlat([[135, 990], [290, 990], [290, 1140], [135, 1112]].flat(), true, 3);
      const cleared = clearSite(ring, keepReal);
      const F = streetFrameAt('白塔西路', 205, 962);
      const wards = F ? [[[-26, -2, 26, 38], 22], [[4, 28, 26, 38], 19], [[-18, 12, 44, 55], 19]].map(([[a, b, c, d], h]) => placeBox(F, [a, b, F.w0 + c, F.w0 + d], h, { s: STYLE.MODERN, ns: 1, wt: 1, civic: true }, undefined, true, 4)).filter(Boolean).length : 0;
      done.push(`市立医院东区 清 ${cleared}、病房楼 ${wards}/3`);
    }
    // 定慧寺巷's mouth on 凤凰街: a granite 牌坊 of two posts and a lintel a few metres in from the kerb (全景 2017-05
    // 定慧寺巷 #8, 2019-04 凤凰街 #17; B120).
    {
      const segs = kept.filter((r) => nameOf(r.n) === '定慧寺巷' && !r.u && !r.b);
      const [fx, fy] = warp(704, -359);
      let best = null;
      for (const r of segs) for (const [i, j] of [[0, 2], [r.p.length - 2, r.p.length - 4]]) {
        const d = Math.hypot(r.p[i] - fx, r.p[i + 1] - fy);
        if (!best || d < best.d) best = { d, x: r.p[i], y: r.p[i + 1], tx: r.p[j] - r.p[i], ty: r.p[j + 1] - r.p[i + 1], w: r.w };
      }
      const Fh = best && nearestOn('凤凰街', best.x, best.y);
      if (best && Fh) {
        const l = Math.hypot(best.tx, best.ty) || 1, ux = best.tx / l, uy = best.ty / l;
        // In from 凤凰街's kerb by 3 m (its pavement): 苏公弄 comes in only 17 m on, the compact map's squeeze (B120).
        const half = Math.max(...kept.filter((r) => nameOf(r.n) === '凤凰街').map((r) => r.w / 2));
        let s = 0;
        while (s < 40 && (nearestOn('凤凰街', best.x + ux * s, best.y + uy * s)?.d ?? 99) < half + 3) s += 0.5;
        // (Two posts and one opening, kind 2, the posts clear of the carriageway.)
        archways.push(r1(best.x + ux * s), r1(best.y + uy * s), Math.round(Math.atan2(ux, -uy) * 1000) / 1000, r1(best.w + 2), 2);
        done.push('定慧寺巷牌坊');
      } else done.push('定慧寺巷牌坊：没有路');
    }
    // 定慧寺巷's little garden on the south side by 八宝街: a hexagonal 仿古 pavilion under grey tiles among shrubs, stone
    // benches (全景 2019-04 定慧寺巷 #4; B120).
    {
      const F = streetFrameAt('定慧寺巷', 878, -352);
      const pav = F && placeBox(F, [-1.7, 1.7, F.w0 + 3, F.w0 + 6.4], 3.6, { s: STYLE.PAVILION }, undefined, true, 6);
      done.push(pav ? '定慧寺巷小亭' : '定慧寺巷小亭放不下');
    }
    // ---------- F3 (ISSUES B128; 全景 2014-05, 2017-05, 2019-04, satellite) ----------
    {
      /** A real rectangle [x0, x1, y0, y1] as a box in frame F: centre and length from the warp, `depth` metres deep. */
      const realBox = (F, [x0, x1, y0, y1], depth) => {
        const c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => F.uw(...warp(x, y)));
        const u0 = Math.min(...c.map((p) => p[0])), u1 = Math.max(...c.map((p) => p[0])), wm = c.reduce((s, p) => s + p[1], 0) / 4;
        return [u0, u1, wm - depth / 2, wm + depth / 2];
      };
      const WALKUP = { s: STYLE.MODERN, ns: 1, wt: 1, od: 1 };
      // The height data has the 1980s walk-ups between 狮子林巷, 平江河, 潘儒巷 and 园林路 as seven- and eight-storey
      // blocks (20–24 m); the panoramas show five storeys under a roof south of 坝上巷 (狮子林巷 #2–3, 坝上巷 #1–2, #4,
      // 后芳弄 #1) and four between 坝上巷 and 潘儒巷 (satellite: rows of white gables).
      let capped = 0;
      for (const [ring, top] of [
        [[[495, 1232], [712, 1246], [712, 1322], [495, 1302]], 15.5],
        [[[495, 1302], [712, 1322], [712, 1380], [495, 1392]], 12.5],
      ]) {
        const R = unflat(warpFlat(ring.flat(), true, 3));
        for (const b of outBuildings) if (!b.gone && b.n == null && b.h > top && b.s !== STYLE.PAGODA && pointInRing(ringCentre(b.p), R)) { b.h = top; capped++; }
      }
      // 狮林苑 (the name on its arch gate, 狮子林巷 #4): the estate filling the block between 白塔东路's walk-ups, 园林路's
      // shops, 狮子林巷 and 平江河, rows of five-storey white walk-ups running east–west round a green (satellite; 全景
      // 2019-04 狮子林巷 #2–4, 传芳巷 #1–2). The compact map had three blocks and a few houses on bare ground there. Its
      // rows here are every other one of the real ones (the map is half the size); the lanes round it line the edges.
      const estate = warpFlat([[552, 1062], [693, 1066], [697, 1196], [548, 1192]].flat(), true, 3);
      const estCleared = clearSite(estate);
      const FE = streetFrameAt('白塔东路', 620, 1100);
      let rows = 0;
      // (Placed in the compact map's own metres, between the estate's two lanes there: the old lane round its west and
      // south, the lane in from 园林路 across its middle. Placed by the real rows first, three of six pressed on them.)
      if (FE) for (const [mx, my, hl] of [[338, 606, 11], [370, 608, 12], [334, 632, 13], [368, 628, 12]]) {
        const b = placeBox(frame(mx, my, FE.ux, FE.uy), [-hl, hl, -5, 5], 15, WALKUP, ROOF.HIP, false, 4);
        if (b) { rows++; quarterKeepOut.push(b.p); }
      }
      // The green in the middle: grass and a few big trees.
      const [gx, gy] = warp(605, 1150);
      lawn(boxRing(gx, gy, FE?.ang ?? 0, 6, 4).map(r1));
      for (const [x, y, k] of [[598, 1146, TREE.CAMPHOR], [612, 1156, TREE.PLANE], [606, 1140, TREE.OSMANTHUS]]) { const [tx, ty] = warp(x, y); civicTrees.push(r1(tx), r1(ty), 0.9, k); }
      done.push(`狮林苑 清 ${estCleared}、楼 ${rows}/4、限高 ${capped}`);
      // 书香府邸·平江府 (our reading: the name isn't legible in the panoramas): the hotel filling the block east of 平江路
      // between 白塔东路 and 传芳巷, white three-storey 苏式 blocks under grey roofs, a dark timber gallery, a car park by
      // 平江路, a garden of rocks and a pavilion inside; on 白塔东路 a timber porch, a high white wall and a yellow box
      // before the drive (白塔东路 #5–6, 无名巷 #1–2, #4, #6–9, 传芳巷 #3). The compact map had 仿古 shops through it.
      const hotel = warpFlat([[792, 1104], [930, 1124], [958, 1150], [952, 1244], [792, 1244]].flat(), true, 3);
      const hotCleared = clearSite(hotel);
      quarterKeepOut.push(hotel);
      const FH = streetFrameAt('白塔东路', 870, 1150);
      let halls = 0;
      if (FH) {
        for (const [r, h, roof] of [[[800, 860, 1150, 1158], 10.5, ROOF.HIP_GABLE], [[870, 950, 1180, 1188], 10.5, ROOF.HIP_GABLE], [[830, 930, 1226, 1234], 10.5, ROOF.GABLE], [[880, 935, 1130, 1138], 7.5, ROOF.HIP_GABLE]]) {
          // 第 4 座殿东头收到 x 935：原来到 950，缩小版里顶到 无名38 西侧表楼第一排（F3-无名38 6，R9 诊断 D）
          if (placeBox(FH, realBox(FH, r, 11), h, { s: STYLE.CIVIC, lm: CIVIC_LOOK.WHITE }, roof, true, 4)) halls++;
        }
        const [px, py] = warp(800, 1126);
        const lot = boxRing(px, py, FH.ang, 7, 5).map(r1);
        plazas.push({ p: signedArea(unflat(lot)) > 0 ? lot : unflat(lot).reverse().flat() });
        // 亭放在第 2、4 座殿之间的院子里：原来 (842,1200) 落在 无名36 18 的前院里（R9 诊断 D），挪到 (842,1188) 又挡了
        // 无名37 北侧表楼 6 的店门（R9 第二次生成），院子当中离两条巷的表楼都 25 m 以上
        const [qx, qy] = warp(910, 1158);
        const pav = placeBox(frame(qx, qy, FH.ux, FH.uy), [-1.7, 1.7, -1.7, 1.7], 3.6, { s: STYLE.PAVILION }, undefined, true, 3);
        rockeries.push(r1(qx + 3), r1(qy - 2.5), 2.2, 1.6, 31);
        for (const [x, y] of [[828, 1190], [858, 1212], [888, 1166], [930, 1210]]) { const [tx, ty] = warp(x, y); civicTrees.push(r1(tx), r1(ty), 0.85, TREE.CAMPHOR); }
        done.push(`书香府邸 清 ${hotCleared}、楼 ${halls}/4${pav ? '、亭' : ''}`);
      }
      // 白塔东路 and 园林路's north-east corner: a four-storey white 苏式 block whose corner rises as an octagonal tower
      // of balconied storeys under swept eaves, 全家 on its ground floor (全景 2019-04 白塔东路 #12–13, 园林路 #1).
      // (Its corner where the compact map leaves room: from the real spot in toward the block, up to 7 m.)
      const R8 = 3.6, [c0x, c0y] = warp(557, 1036), [inx, iny] = warp(575, 1060);
      const il = Math.hypot(inx - c0x, iny - c0y) || 1;
      let oct = null, cx = c0x, cy = c0y;
      for (let d = 0; d <= 7 && !oct; d += 0.5) {
        cx = c0x + ((inx - c0x) / il) * d; cy = c0y + ((iny - c0y) / il) * d;
        const o = [];
        for (let k = 0; k < 8; k++) { const a = (k + 0.5) * Math.PI / 4; o.push(r1(cx + Math.cos(a) * R8), r1(cy + Math.sin(a) * R8)); }
        if (intrusion(o).d <= 0) oct = o;
      }
      // (B152: the five-storey pagoda here was made up, B128. The panorama shows a three-storey corner block with a small
      // octagonal pavilion on its roof corner: the F3 tables' 园林路 8 / 白塔东路 11 build the block, the pavilion is put
      // on it as the buildings are written out; the quarters stay off the corner.)
      if (oct) {
        quarterKeepOut.push(oct);
        cornerPavilion.push(r1(c0x), r1(c0y));
        done.push('园林路口楼顶八角亭');
      } else done.push('园林路口楼顶八角亭放不下');
      // 狮子林巷 #4: a little railed garden of shrubs and trees on the north side (left empty by the lining).
      const [sx, sy] = warp(612, 1244);
      lawn(boxRing(sx, sy, FE?.ang ?? 0, 4, 3).map(r1));
      for (const [x, y] of [[607, 1244], [616, 1247]]) { const [tx, ty] = warp(x, y); civicTrees.push(r1(tx), r1(ty), 0.75, TREE.CAMPHOR); }
      // 坝上巷 #3: a small car park under big trees on the south side, a 仿古 pavilion among them.
      const FB = streetFrameAt('坝上巷', 585, 1300);
      const bp = FB && placeBox(FB, [-1.6, 1.6, FB.w0 + 6, FB.w0 + 9.2], 3.6, { s: STYLE.PAVILION }, undefined, true, 4);
      if (FB) {
        const yard = rectRing(FB, -6, 6, FB.w0 + 0.2, FB.w0 + 5);
        plazas.push({ p: signedArea(unflat(yard)) > 0 ? yard : unflat(yard).reverse().flat() });
        for (const u of [-5, 5]) tree(FB, u, FB.w0 + 8, 1.0, TREE.CAMPHOR);
      }
      done.push(bp ? '坝上巷小亭' : '坝上巷小亭放不下');
    }
    // ---------- G3 (ISSUES B131; 全景 2014-05, 2019-04, satellite) ----------
    // South of 白塔东路 from about 40 m east of 仓街 to 北仓街's corner by 东园's lake: a big asphalt car park packed with
    // cars, plane trees along its edges, the toll booth and P sign on 白塔东路 (全景 #2–3 looking south, satellite). The
    // compact map had shops there.
    {
      const lot = warpFlat([1152, 1092, 1224, 1092, 1226, 1146, 1150, 1142], true, 3);
      const cleared = clearSite(lot, (b) => !Array.isArray(b) && (b.n != null || b.civic));
      plazas.push({ p: signedArea(unflat(lot)) > 0 ? lot : unflat(lot).reverse().flat() });
      civicKeepOut.push(lot);
      quarterKeepOut.push(lot);
      for (const [x, y] of [[1158, 1098], [1182, 1096], [1206, 1096], [1220, 1112], [1220, 1130]]) { const [tx, ty] = warp(x, y); civicTrees.push(r1(tx), r1(ty), 1.0, TREE.PLANE); }
      done.push(`白塔东路停车场 清 ${cleared}`);
    }
    // ---------- 平江路中段 (用户 11-06, ISSUES B129) ----------
    // Trees along the river side of the street, in the cobbles between the slabs and the water: camphors, smooth grey
    // deciduous trees and now and then a willow leaning out (全景 2015-07 新桥, 2017-05 干将路口, 2019-04 大儒巷 #10).
    // And the rowed tourist boats' way (摇橹船, from the landing in the basin behind the visitor centre by 白塔东路,
    // satellite: a dozen boats moored there): down 平江河's middle to 干将路 and back, WorldData.rowBoats (boats.ts).
    {
      const polys = waterPolys.filter((w) => { const [x0, y0, x1, y1] = bboxOf(w.p); return x1 > 330 && x0 < 620 && y1 > -90 && y0 < 640; }).map((w) => unflat(w.p));
      const wet = (x, y) => polys.some((P) => pointInRing([x, y], P));
      const samples = [];
      for (const r of pingjiang.mid) {
        if (r.b) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
          for (let t = 0; t < L; t += 2) samples.push({ x: ax + ((bx - ax) * t) / L, y: ay + ((by - ay) * t) / L, nx: -(by - ay) / L, ny: (bx - ax) / L, half: r.w / 2 });
        }
      }
      samples.sort((a, b) => b.y - a.y);
      // The river beside each sample: the first stretch of water out either side, its middle.
      const carRoads = kept.filter((r) => r.k <= 2 && !r.u && nameOf(r.n) !== '平江路').flatMap((r) => { const o = []; for (let i = 0; i + 3 < r.p.length; i += 2) if (pingjiang.dist(r.p[i], r.p[i + 1]) < 30) o.push([...r.p.slice(i, i + 4), r.w / 2 + frontOf(r) + 1.0]); return o; });
      const river = [], banks = [];
      let lastMid = null, lastY = Infinity, trees = 0, k = 0, nextTree = Infinity;
      for (const s of samples) {
        // (After a stretch with no water found beside the street, its bridges over the side canals, take up again.)
        if (lastY - s.y > 12) lastMid = null;
        if (s.y < pingjiang.yMin + 6 || s.y > pingjiang.yMax - 4) continue;
        let best = null;
        for (const side of [1, -1]) {
          let a = null, b = null;
          for (let d = s.half; d <= 30; d += 0.5) {
            const x = s.x + s.nx * side * d, y = s.y + s.ny * side * d;
            if (wet(x, y)) { if (a === null) a = d; b = d; } else if (a !== null) break;
          }
          if (a === null || b - a < 3) continue;
          const m = (a + b) / 2, mx = s.x + s.nx * side * m, my = s.y + s.ny * side * m;
          if (lastMid && Math.hypot(mx - lastMid[0], my - lastMid[1]) > 9) continue;
          if (!best || a < best.a) best = { a, b, side, mx, my };
        }
        if (!best) continue;
        river.push([best.mx, best.my]);
        banks.push({ x: s.x + s.nx * best.side * best.a, y: s.y + s.ny * best.side * best.a, rx: s.nx * best.side, ry: s.ny * best.side, s, a: best.a, b: best.b });
        lastMid = [best.mx, best.my];
        lastY = s.y;
        // A tree every 5–7 m on that side (their crowns meet over the water's edge), in the river side's cobbles 0.8 m short of the water (the street is paved to
        // the water's edge; the slabs down its middle keep 1.6 m clear).
        if (s.y > nextTree) continue;
        const off = Math.min(best.a - 0.8, s.half + 0.6), tx = s.x + s.nx * best.side * off, ty = s.y + s.ny * best.side * off;
        if (off < 1.6 || wet(tx, ty)) continue;
        // (Not where the street it meets carries cars: 白塔东路 and 干将东路 at its two ends.)
        if (carRoads.some(([ax, ay, bx, by, reach]) => closestOnSegment(tx, ty, ax, ay, bx, by)[2] < reach)) continue;
        const h = hash01(++k * 13 + 7), kind = h < 0.45 ? TREE.CAMPHOR : h < 0.8 ? TREE.PLANE : TREE.WILLOW;
        // (Their own list: they stand within the street's paving, which the civic trees are kept off.)
        pingjiangTrees.push(r1(tx), r1(ty), r2(0.9 + hash01(k * 13 + 8) * 0.25), kind);
        trees++;
        nextTree = s.y - (4.5 + hash01(k * 13 + 9) * 2.5);
      }
      // Thinned and smoothed, from the landing down; turning back short of 干将路's bridge (苑桥).
      const route = [];
      const [, southEnd] = warp(955, -18);
      for (let i = 0; i < river.length; i += 2) {
        if (river[i][1] < southEnd) break;
        const a = river[Math.max(0, i - 2)], b = river[i], c = river[Math.min(river.length - 1, i + 2)];
        route.push([(a[0] + b[0] * 2 + c[0]) / 4, (a[1] + b[1] * 2 + c[1]) / 4]);
      }
      // From the landing: what the river samples found north of it (up to 白塔东路's bridge) is left out.
      const pier = warp(735, 1012);
      if (wet(...pier)) {
        let near = 0;
        route.forEach((p, i) => { if (Math.hypot(p[0] - pier[0], p[1] - pier[1]) < Math.hypot(route[near][0] - pier[0], route[near][1] - pier[1])) near = i; });
        route.splice(0, near, pier);
      }
      // Where they take their passengers on: river steps (河埠头) down from 平江路's own bank a little south of 白塔东路
      // (satellite: boats tied along that bank too), a ticket booth and the boats' board on the bank above
      // (scenicGates.ts tourPier, kind 13, no tour stop).
      const [lx, ly] = warp(756, 1028);
      let landing = null;
      for (const b of banks) if (!landing || Math.hypot(b.x - lx, b.y - ly) < Math.hypot(landing.x - lx, landing.y - ly)) landing = b;
      if (route.length >= 4) rowBoats.push({ p: route.flat().map(r1), pier: pier.map(r1), ...(landing ? { landing: [r1(landing.x), r1(landing.y)] } : {}) });
      if (landing) {
        // At its north end the street stands well back from the water (the mouth by 白塔东路's bridge): the ground
        // between is paved in the same cobbles (a stone-ball row on 白塔东路, 全景 2019-04 白塔东路 #7).
        const wide = banks.filter((b) => Math.abs(b.s.y - landing.s.y) < 14 && b.a - b.s.half > 1.5);
        if (wide.length >= 3) {
          const edge = wide.map((b) => [b.s.x + b.rx * (b.s.half + 0.6), b.s.y + b.ry * (b.s.half + 0.6)]);
          const water = wide.map((b) => [b.x - b.rx * 0.25, b.y - b.ry * 0.25]).reverse();
          const ring = [...edge, ...water].flat().map(r1);
          plazas.push({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat(), pv: 2 });
        }
        // The booth 2 m back from the water's edge, its back to the river, its front to the street; the steps beside it.
        const kx = landing.x - landing.rx * 2.0 - landing.ry * 3.2, ky = landing.y - landing.ry * 2.0 + landing.rx * 3.2;
        scenicGates.push(r1(kx), r1(ky), r3(Math.atan2(-landing.rx, landing.ry)), 13, nameIndex('平江路游船码头'), r1(kx - landing.rx * 3), r1(ky - landing.ry * 3));
      }
      // Across the water the houses stand on the bank, their white back walls and garden walls under grey tiles straight
      // up from the stone (全景 2015-07 新桥 looking 265°, 2017-05 干将路口 looking 270°; lattice windows here and there):
      // a white wall along the far bank, 0.35 m back from the water, but not at the bridges' ends or across a lane.
      let farWalls = 0;
      const bridgeEnds = kept.filter((r) => r.b && !r.u).flatMap((r) => unflat(r.p));
      for (let i = 0; i + 1 < banks.length; i++) {
        const A = banks[i], B = banks[i + 1];
        const ax = A.s.x + A.rx * (A.b + 0.85), ay = A.s.y + A.ry * (A.b + 0.85), bx = B.s.x + B.rx * (B.b + 0.85), by = B.s.y + B.ry * (B.b + 0.85);
        const L = Math.hypot(bx - ax, by - ay);
        if (L < 0.5 || L > 6) continue;
        const ring = boxRing((ax + bx) / 2, (ay + by) / 2, Math.atan2(by - ay, bx - ax), L / 2, 0.3).map(r1);
        if (wet((ax + bx) / 2, (ay + by) / 2) || intrusion(ring).d > 0 || bridgeEnds.some(([x, y]) => Math.hypot(x - (ax + bx) / 2, y - (ay + by) / 2) < 7)) continue;
        frontage.walls.push(r1(ax), r1(ay), r1(bx), r1(by), WALL_COLOR.white);
        farWalls++;
      }
      // The houses along it are of one and two storeys (全景 2015-07, 2017-05; the satellite's small roofs), not three.
      let lowered = 0;
      for (const h of outHouses) if (!h.gone && h[5] > 7.6 && pingjiang.dist(h[0], h[1]) < 12) { h[5] = r1(2 * LEVEL_HEIGHT + 0.4); lowered++; }
      done.push(`平江路沿河树 ${trees}、游船航线 ${route.length} 点${wet(...pier) ? '' : '（码头不在水里）'}${landing ? '、码头' : ''}、矮房 ${lowered}、对岸白墙 ${farWalls} 段`);
    }
    // 前新街's east corner at 大营弄 (B3 fourth re-sweep, 2017-05 #1 looking east and north): the red-brick works stands
    // by the lane with the five-storey white block (大营弄 2022-09 #1, #2, the retouch below) behind it to the east; the
    // compact map had the block hard on the lane, where the works should be. Moved 13 m east and a little south, into
    // the empty middle of the block, before the quarters line the lane.
    {
      const [px, py] = warp(-1075, 1328);
      const old = outBuildings.find((b) => !b.gone && b.n == null && b.h >= 9 && Math.hypot(...ringCentre(b.p).map((v, i) => v - [px, py][i])) < 10);
      if (old) {
        const [ox, oy] = ringCentre(old.p);
        old.gone = true;
        const moved = placeBox(frame(ox + 13, oy - 6.5, 1, 0), [-7.5, 7.5, -6, 6], old.h, { s: STYLE.MODERN, wt: 1, od: 1, fl: 1 }, undefined, true, 3);
        done.push(`前新街大营弄口五层楼${moved ? '挪到东边' : '挪不动'}`);
      } else done.push('前新街大营弄口没有五层楼');
    }
    for (const [qname, realRing, lanes] of QUARTERS) {
      const names = new Set(Object.keys(lanes));
      // '*': the unnamed lanes with a point inside the quarter's ring (B120, 附一院's campus).
      const ringW = lanes['*'] && realRing ? unflat(warpFlat(realRing.flat(), true, 3)) : null;
      const roads = lanesOf(names).concat(ringW ? kept.filter((r) => !r.u && !r.b && r.k >= 1 && r.k <= 3 && !nameOf(r.n) && unflat(r.p).some((pt) => pointInRing(pt, ringW))) : []);
      const kindsOf = (r) => lanes[nameOf(r.n)] ?? lanes['*'];
      if (!roads.length) { done.push(`${qname} 没有路`); continue; }
      // Clear: the quarter's ring, or a strip either side of each lane as deep as its deepest kind of block and 3 m
      // more (at most 22 m). (B117: a flat 22 m left the old houses behind a row of 9 m 老房子 cleared to bare ground,
      // 新春巷 and the lanes off it a wide open yard.)
      let cleared = 0;
      const rings = [], hardRings = [];
      const kindsIn = (v) => (typeof v === 'string' ? (FRONTAGE[v] ? [v] : []) : Array.isArray(v) ? v.flatMap(kindsIn) : v && typeof v === 'object' ? Object.values(v).flatMap(kindsIn) : []);
      const stripOf = (lane) => Math.min(22, Math.max(8, ...kindsIn(lanes[lane]).map((k) => FRONTAGE[k].depth[1] + (FRONTAGE[k].back ?? 0))) + 3);
      if (realRing) rings.push(warpFlat(realRing.flat(), true, 3));
      else for (const r of roads) for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4); const L = Math.hypot(bx - ax, by - ay); if (L < 4) continue;
        const own = sidesOf(kindsOf(r)), D = stripOf(nameOf(r.n));
        if (!own && !zoned(kindsOf(r))) { rings.push(boxRing((ax + bx) / 2, (ay + by) / 2, Math.atan2(by - ay, bx - ax), L / 2 + 2, r.w / 2 + frontOf(r) + D).map(r1)); continue; }
        // One side only (B114, 北园路's north): a strip on that side, the other side's walls left standing. (By zone, B117:
        // only where the zone at the piece's middle is not null.)
        const nx = -(by - ay) / L, ny = (bx - ax) / L, reach = r.w / 2 + frontOf(r);
        for (const side of [1, -1]) {
          const key = own ? sideKey(own, nx * side, ny * side) : null;
          const theKinds = own ? own[key] : kindsOf(r);
          if (!theKinds) continue;
          // (A piece whose ends lie in different zones is cleared bit by bit, each by the zone at its middle: B3 re-sweep,
          // 桃花坞大街's 60 m piece across 单家桥's latitude was cleared to its far end by the zone at its middle, the part
          // the street profile lines left bare.)
          const k = Array.isArray(theKinds[0]) && zoneAt(theKinds, ax, ay) !== zoneAt(theKinds, bx, by) ? Math.ceil(L / 4) : 1;
          for (let q = 0; q < k; q++) {
            const f0 = q / k, f1 = (q + 1) / k, cx = ax + (bx - ax) * (f0 + f1) / 2, cy = ay + (by - ay) * (f0 + f1) / 2;
            const z = zoneAt(theKinds, cx, cy);
            if (!z) continue;
            // (A zone led by '!' clears the real blocks too, all but the named and the civic: B3 re-sweep, the compact map
            // drew 桃花坞大街's estates and a four-storey block hard on the street where the panorama has low walls, trees,
            // old houses and a garage.)
            if (z[0] === '!') hardRings.push(boxRing(cx + nx * side * (reach + D / 2), cy + ny * side * (reach + D / 2), Math.atan2(by - ay, bx - ax), (L * (f1 - f0)) / 2 + (k > 1 ? 0.2 : 2), D / 2 + 0.1).map(r1));
            rings.push(boxRing(cx + nx * side * (reach + D / 2), cy + ny * side * (reach + D / 2), Math.atan2(by - ay, bx - ax), (L * (f1 - f0)) / 2 + (k > 1 ? 0.2 : 2), D / 2 + 0.1).map(r1));
          }
        }
      }
      for (const ring of hardRings) cleared += clearSite(ring, (b) => !Array.isArray(b) && (b.n != null || b.civic));
      for (const ring of rings) cleared += clearSite(ring, keepReal);
      const inside = (x, y) => rings.some((ring) => pointInRing([x, y], unflat(ring)));
      let n = 0;
      for (const r of roads) {
        const kinds = kindsOf(r);
        const off = r.w / 2 + frontOf(r) + 0.2;
        // The lane as one line: cumulative distance along its polyline, a point and tangent at any distance.
        const pts = unflat(r.p), cum = [0];
        for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
        const total = cum[cum.length - 1];
        if (total < 8) continue;
        const at = (d) => { let i = 0; while (i < pts.length - 2 && cum[i + 1] < d) i++; const f = (d - cum[i]) / (cum[i + 1] - cum[i] || 1); const [ax, ay] = pts[i], [bx, by] = pts[i + 1]; const L = Math.hypot(bx - ax, by - ay) || 1; return [ax + (bx - ax) * f, ay + (by - ay) * f, (bx - ax) / L, (by - ay) / L]; };
        // Junctions kept clear as far as the other street's own ground and a metre (B119: a flat 6 m either side of every
        // shared vertex left 12 m gaps where a 3 m alley came in, and where the lane's own next piece of OSM way began).
        const clear = [];
        pts.forEach(([x, y], i) => {
          if ((vertexUse.get(vkey(x, y)) ?? 0) < 2) return;
          let c = 0;
          for (const q of kept) {
            if (q === r || q.u || nameOf(q.n) === nameOf(r.n)) continue;
            for (let j = 0; j < q.p.length; j += 2) if (Math.abs(q.p[j] - x) < 0.01 && Math.abs(q.p[j + 1] - y) < 0.01) { c = Math.max(c, q.w / 2 + (q.k === 4 ? 0.3 : frontOf(q)) + 1); break; }
          }
          if (c) clear.push([cum[i] - c, cum[i] + c]);
        });
        const blocked = (a, b) => clear.some(([c0, c1]) => b > c0 && a < c1);
        // (Not on the side where the street's other carriageway runs, across its yellow line or belt: B3 re-sweep, 桃花坞大街
        // west of 中街路 is two one-way ways drawn together, and the south one's north side put the north side's estates
        // and shops a few metres behind the north one's kerb.)
        const ownOthers = roads.filter((q) => q !== r && nameOf(q.n) === nameOf(r.n) && q.o && r.o);
        const across = (px, py, nx, ny) => ownOthers.some((q) => {
          for (let d = r.w / 2 + 1; d <= r.w / 2 + 9; d += 2) for (let j = 0; j + 3 < q.p.length; j += 2) if (closestOnSegment(px + nx * d, py + ny * d, q.p[j], q.p[j + 1], q.p[j + 2], q.p[j + 3])[2] < q.w / 2 + 0.5) return true;
          return false;
        });
        for (const side of [1, -1]) {
          let t = 0.5;
          while (t < total - 5) {
            const [px, py, dx, dy] = at(t);
            const nx = -dy * side, ny = dx * side, ang = Math.atan2(dy, dx);
            if (ownOthers.length && across(px, py, nx, ny)) { t += 2; continue; }
            const seed = (Math.imul(Math.round(px), 73856093) ^ Math.imul(Math.round(py), 19349663) ^ side) >>> 12;
            // Kinds for the whole lane, or by zone: [[real anchor, kinds], ...], the zone whose anchor is nearest; or by
            // side, { north: …, south: … } (east, west), either of those for the side this block faces from (B114).
            const sided = sidesOf(kinds);
            if (sided && !sided[sideKey(sided, nx, ny)]) { t += 2; continue; }
            const theKinds = sided ? sided[sideKey(sided, nx, ny)] : kinds;
            const pool = zoneAt(theKinds, px, py)?.filter((k) => k !== '!');
            if (!pool?.length) { t += 2; continue; }
            const kind = pool[Math.floor(hash01(seed * 7 + 1) * pool.length)], K = FRONTAGE[kind];
            let w = Math.min(K.width[0] + hash01(seed * 7 + 2) * (K.width[1] - K.width[0]), total - 0.5 - t);
            // Inside a junction's clearance: skip to its end; a block reaching into the next one is cut short at it.
            const inside0 = clear.find(([c0, c1]) => t >= c0 && t < c1);
            if (inside0) { t = inside0[1] + 0.3; continue; }
            for (const [c0] of clear) if (c0 > t) w = Math.min(w, c0 - t - 0.3);
            if (w < 4) { t += 1.5; continue; }
            void blocked;
            const storeys = Math.round(K.storeys[0] + hash01(seed * 7 + 3) * (K.storeys[1] - K.storeys[0]));
            const h = r1(storeys * K.level + (K.roof ? 0 : 0.6));
            let placed = null;
            // (Narrower if it doesn't fit, down to six tenths of the kind's narrowest and 6 m, before moving on: B119, a
            // block too wide for the room left the whole stretch to the next junction empty.)
            const minW = Math.max(6, K.width[0] * 0.6);
            for (const ww of [w, Math.max(minW, w * 0.6), minW].filter((v, i, a) => v <= w && a.indexOf(v) === i)) {
              // The block's centre line follows the lane: its middle at t + ww/2, turned to the tangent there.
              const [mx, my, mdx, mdy] = at(t + ww / 2);
              const mnx = -mdy * side, mny = mdx * side, mang = Math.atan2(mdy, mdx);
              for (const depth of [K.depth[0] + hash01(seed * 7 + 4) * (K.depth[1] - K.depth[0]), 9, 6.5, 5]) {
                const back = off + (K.back ?? 0);
                const cx = mx + mnx * (back + depth / 2), cy = my + mny * (back + depth / 2);
                if (!inside(cx, cy) || !inTownNew(cx, cy)) break;
                const hl = ww / 2 - 0.15, hw = depth / 2;
                const p = boxRing(cx, cy, mang, hl, hw).map(r1);
                // (Not even the tolerance onto a street: at a bend a corner within it stood in a car's way, 范庄前 B109.)
                if (intrusion(p).d > 0 || overlaps(p)) continue;
                placed = { p, h, s: STYLE_OF[K.style], civic: true };
                if (K.white) placed.wt = 1;
                if (K.old) placed.od = 1;
                if (K.noShops) placed.ns = 1;
                if (K.shutters) placed.sh = 1;
                if (K.brick) placed.bk = K.brick === 'red' ? 2 : 1;
                if (K.tar) placed.dk = 1;
                if (K.fresh) placed.nw = 1;
                if (K.flat) placed.fl = 1;
                if (K.timber) placed.tm = 1;
                // (B3 fifth re-sweep) Shops shut behind their roller shutters, none let; a railing round a flat roof.
                if (K.closed) placed.cl = 1;
                if (K.roofRail) placed.rr = 1;
                if (K.roof) placed.g = hl >= hw ? [r1(cx), r1(cy), r3(mang), r2(hl), r2(hw), K.hip ? ROOF.HIP : ROOF.GABLE] : [r1(cx), r1(cy), r3(mang + Math.PI / 2), r2(hw), r2(hl), K.hip ? ROOF.HIP : ROOF.GABLE];
                outBuildings.push(placed);
                n++;
                // An estate's block stands back behind a whitewashed wall under grey tiles along the lane, a clipped
                // hedge between (B109).
                if (K.yardWall) {
                  // (A gate's gap of 3 m at its far end, into the estate.)
                  for (let u = t; u < t + ww - 3; u += 2) {
                    const [ax, ay, adx, ady] = at(u), [bx, by] = at(Math.min(t + ww - 3, u + 2));
                    const anx = -ady * side, any = adx * side;
                    const mx0 = (ax + bx) / 2 + anx * (off + 0.3), my0 = (ay + by) / 2 + any * (off + 0.3);
                    if (gateGround.some((g) => pointInRing([mx0, my0], unflat(g)))) continue;
                    const [wx0, wy0, wx1, wy1] = [ax + anx * (off + 0.3), ay + any * (off + 0.3), bx + anx * (off + 0.3), by + any * (off + 0.3)];
                    // (Not where a sharp bend swings the piece onto the lane's own next stretch: 附一院, B120.)
                    if (intrusion(boxRing((wx0 + wx1) / 2, (wy0 + wy1) / 2, Math.atan2(wy1 - wy0, wx1 - wx0), Math.hypot(wx1 - wx0, wy1 - wy0) / 2, 0.1)).d > 0) continue;
                    estateWalls.push(r1(wx0), r1(wy0), r1(wx1), r1(wy1));
                  }
                  for (let u = t + 1.5; u < t + ww - 1; u += 2.5) {
                    const [ax, ay, adx, ady] = at(u), sx = ax - ady * side * (off + 1.6), sy = ay + adx * side * (off + 1.6);
                    // (Not on an estate gate's drive.)
                    if (gateGround.some((g) => pointInRing([sx, sy], unflat(g)))) continue;
                    civicTrees.push(r1(sx), r1(sy), 0.7, TREE.SHRUB);
                  }
                }
                break;
              }
              if (placed) { w = ww; break; }
            }
            void nx; void ny; void ang;
            t += placed ? w + 0.3 : 2;
          }
        }
      }
      done.push(`${qname} 清 ${cleared}、盖 ${n}`);
    }
    // 前新街's little garden in the bend (B3 fourth re-sweep, 2017-05 #2 looking 312° and 42°): a lawn, a 苏式 pavilion
    // under swept eaves, a lake rock before it and a big tree over it, the one-storey white house beside it the quarter's.
    {
      // (Set off from where the compact map has #2, north-west of it as the panorama's garden is: the warp squeezes the
      // real ten metres to the lane's edge.)
      const [qx, qy] = warp(-1093, 1263), [px, py] = [qx - 7, qy + 6.5], [tx, ty] = [qx - 3.5, qy + 10], [rx, ry] = [qx - 4.5, qy + 4];
      const lawn = boxRing(qx - 6, qy + 6, 0, 4.5, 4).map(r1);
      green.push({ p: signedArea(unflat(lawn)) > 0 ? lawn : unflat(lawn).reverse().flat(), k: 0 });
      const pav = placeBox(frame(px, py, 1, 0), [-1.6, 1.6, -1.6, 1.6], 3.6, { s: STYLE.PAVILION }, undefined, true, 3);
      rockeries.push(r1(rx), r1(ry), 1.2, 1.8, 517);
      civicTrees.push(r1(tx), r1(ty), 1.25, TREE.CAMPHOR);
      done.push(`前新街小园：草地${pav ? '、亭' : '（亭放不下）'}、湖石、大树`);
    }
    // Blocks standing back from a lane made over to the panorama where the map's height and roof were wrong: every block
    // of 9 m or more whose middle is inside the real ring, [real ring, storeys of 3 m, flat roof]. (B3 third re-sweep:
    // behind 大营弄's fan-painted wall a five-storey white block, flat-roofed with a steel stair up its outside, 2022-09
    // #1, #2; the map had a four-storey estate block under a hip roof and a seven-storey tower there.)
    // (And south of the wall by 前新街 a seven-storey tower the map has where the panoramas show old two- and three-storey
    // houses, 前新街 2017-05 #1, #2, seen over the wall from 大营弄 #3: three storeys. [.., the least height it takes].)
    for (const [ring, storeys, flat, minH = 9] of [[[[-985, 1352], [-1078, 1338], [-1078, 1300], [-985, 1300]], 5, true], [[[-1060, 1290], [-1125, 1290], [-1125, 1200], [-1060, 1200]], 3, true, 18]]) {
      const R = ring.map((pt) => warp(...pt));
      let k = 0;
      for (const b of outBuildings) {
        if (b.gone || b.n != null || b.h < minH || !pointInRing(ringCentre(b.p), R)) continue;
        b.h = storeys * 3 + (flat ? 0.6 : 0);
        if (flat) { delete b.g; b.fl = 1; }
        b.wt = 1;
        b.od = 1;
        b.ns = 1;
        k++;
      }
      done.push(`改样子：(${ring[0]}) ${k} 栋 ${storeys} 层`);
    }
    // (B3 fifth re-sweep, 大营弄 #1 全景 2022-09 looking 166° and 76°) The five-storey block behind the fan wall has a steel
    // stair zigzagging up the outside of its north face by its west end: an outer stair find on that face.
    {
      const R = [[-985, 1352], [-1078, 1338], [-1078, 1300], [-985, 1300]].map((pt) => warp(...pt)), [wx, wy] = warp(-1078, 1330);
      const b = outBuildings.find((q) => !q.gone && q.h >= 14 && pointInRing(ringCentre(q.p), R));
      if (b) {
        const P = signedArea(unflat(b.p)) > 0 ? unflat(b.p) : unflat(b.p).reverse();
        // The face looking most nearly north (a CCW ring's outside is to the right of each edge).
        let face = null;
        for (let k = 0; k < P.length; k++) {
          const [ax, ay] = P[k], [bx, by] = P[(k + 1) % P.length], L = Math.hypot(bx - ax, by - ay), out = -(bx - ax) / L;
          if (L > 6 && (!face || out > face.out)) face = { ax, ay, bx, by, L, out };
        }
        // Along it from its west end, 4.2 m.
        const { ax, ay, bx, by, L } = face, ux = (bx - ax) / L, uy = (by - ay) / L;
        const fromA = Math.hypot(ax - wx, ay - wy) < Math.hypot(bx - wx, by - wy);
        const s0 = fromA ? 0.6 : L - 4.8;
        earlyFinds.push(...[ax + ux * s0, ay + uy * s0, ax + ux * (s0 + 4.2), ay + uy * (s0 + 4.2)].map(r1), 26, 0, r1(b.h - 3.6));
        done.push('大营弄五层楼外挂铁楼梯');
      } else done.push('大营弄五层楼外挂铁楼梯：没有楼');
    }
    // Blocks laid out one by one where a quarter's rows can't give the panorama's (B3 fifth re-sweep): [what, street, real
    // point on the frontage (the frame's middle), the block's u extent along the street (compact-map metres from that
    // point's foot, or { from: [mini x, y], len } from a lane's mouth), w from the pavement's back [w0, w1], height, extra
    // fields, roof]. Each clears its ground first.
    {
      // 桃花坞大街 house by house (B3 road re-sweep 11-07, 全景 2020-03 #1–4, #9, #12, 2022-09 #5–18): [what, side (1 north,
      // -1 south), real x from, to, w from the pavement's back [w0, w1], height (0: only cleared), extra fields, roof]. The
      // street's real middle line, for points beside it (the frame takes the carriageway on that side).
      const twY = (x) => {
        const T = [[-940, 1163], [-999, 1151.5], [-1040, 1142], [-1082, 1136], [-1122, 1132], [-1140, 1129], [-1156, 1126], [-1194, 1117], [-1205, 1114], [-1231, 1106], [-1241, 1103], [-1271, 1094.5], [-1309, 1084.5], [-1321, 1081], [-1346, 1076], [-1357, 1074], [-1387, 1069], [-1415, 1066]];
        for (let i = 0; i + 1 < T.length; i++) if (x <= T[i][0] && x >= T[i + 1][0]) return T[i][1] + ((T[i + 1][1] - T[i][1]) * (x - T[i][0])) / (T[i + 1][0] - T[i][0]);
        return x > -940 ? 1163 : 1066;
      };
      const TW = (what, side, x0, x1, w, h, extra, roof) => [what, '桃花坞大街', [(x0 + x1) / 2, twY((x0 + x1) / 2) + side * 14], { real: [[x0, twY(x0) + side * 14], [x1, twY(x1) + side * 14]], trim: 0.2 }, w, h, extra, roof];
      // (ww: whitewashed all round; nw: freshly whitewashed, 桃花坞大街's houses were done up, 2022-09; cl: shopfronts shut
      // with no shop let, their boards SWEEP_FINDS' own. Houses one by one, heights and roofs as the panorama has them:
      // a block deeper than it is long turns its gable to the street, one shallower its eaves.)
      const WHITE = { s: STYLE.TRADITIONAL, wt: 1, ww: 1, nw: 1 }, G = ROOF.GABLE;
      const MOD = { s: STYLE.MODERN, wt: 1, nw: 1 };
      // (B3 现实表 11-07: the first row both sides is built from docs/sweep/B3-桃花坞大街.tsv below, house by house, after
      // these. What stays here: the corners and the ground behind the first row cleared, the blocks standing behind it, and
      // the police station's block (the table's 政府 row, left as it is).)
      const TAOHUAWU = [
        TW('桃花坞大街北中街路口让开', 1, -1100, -1134, [0.2, 26], 0),
        // (The one-storey house behind the car park and the white one behind the forecourt went 11-08: they stood on
        // 廖家巷's first row, its table's now, sweep-plan 第 5 步.)
        TW('桃花坞大街北四层楼', 1, -1104, -1118, [6.6, 15], 12.2, { ...MOD, od: 1 }, G),
        TW('桃花坞大街北公房东', 1, -1312, -1330, [18, 28], 12, { ...MOD, od: 1 }, ROOF.HIP),
        TW('桃花坞大街西北角让开', 1, -1380, -1408, [0.2, 12], 0),
        TW('桃花坞大街北侧巷口让开', 1, -1300, -1331, [0.2, 22], 0),
        TW('桃花坞大街北树后让开', 1, -1353, -1380, [0.2, 40], 0),
        TW('桃花坞大街东南角让开', -1, -1107, -1132, [0.2, 16], 0),
      ];
      const SWEEP_BLOCKS = [
        // (B3 现实表 11-08, sweep-plan 第 5 步: 桃花桥路, 前新街 and the other streets of B3 have their tables now; the
        // houses laid out here by hand before (桃花桥路's long new block, the white house and the flat-roofed block
        // opposite 韩衙庄, 前新街's hall, B132) went, the tables build the first row.)
        ...TAOHUAWU,
        // D5 spot-check 11-10: the unnamed lanes the sweep's points stand in, the frontage the panoramas have where the
        // squeeze had left one-storey infill houses ('' the nearest lane without a name to the point).
        // 宜多宾巷 (全景 2019-04 #1): north, the grey stone wall of the four- to five-storey mall (looking 347°); south, the
        // 苏州装饰 block, five storeys and more of stone over shops, 电信 and steps (looking 167°, 77°).
        ['宜多宾巷北商场', '', [-317, -38], { real: [[-347, -52.5], [-298, -44.8]], trim: 0.2 }, [0.2, 10], 17, { s: STYLE.COMMERCIAL, ns: 1 }],
        ['宜多宾巷南苏州装饰', '', [-317, -58], { real: [[-338, -51], [-298, -44.8]], trim: 0.2 }, [0.2, 10], 20, { s: STYLE.COMMERCIAL, ns: 0, so: 1 }],
        // 泗通桥弄 (全景 2019-04 #1): west, a paved yard with young trees before four- and five-storey shops in red brick and
        // white (looking 263°); east, a six-storey white block of homes over shops by a red-brick one (looking 83°).
        ['泗通桥弄西前场', '', [-118, 412], { real: [[-108.5, 424], [-107.5, 402]], trim: 0.2 }, [0.2, 7], 0],
        ['泗通桥弄西店楼', '', [-118, 412], { real: [[-108.5, 424], [-107.5, 402]], trim: 0.2 }, [7, 16], 15, { s: STYLE.COMMERCIAL, ns: 0, so: 1 }],
        ['泗通桥弄东住宅', '', [-98, 412], { real: [[-108.5, 428], [-107.5, 405]], trim: 0.2 }, [0.2, 10], 18, { s: STYLE.MODERN, wt: 1, fl: 1, od: 1 }],
        // 庆元坊's arm north to 马医科 (全景 2014-05 庆元坊 #1): east, a high white wall under grey tile coping the length of the
        // lane (looking 79°; the wall itself SWEEP_FINDS'), a two-storey white house behind it.
        ['庆元坊东墙前让开', '', [-445, -45], { real: [[-452.5, -61], [-457, -30]], trim: 0.2 }, [0.2, 3], 0],
        ['庆元坊东墙后白屋', '', [-445, -45], { real: [[-452.5, -61], [-457, -30]], trim: 0.2 }, [3, 10], 6.6, { s: STYLE.TRADITIONAL, wt: 1, ww: 1, ns: 1 }, ROOF.GABLE],
        // B3 spot-check 11-10 evening (韩衙庄 #6 looking 250° and 340°, 全景 2014-05; the table's 北16–21 说明 「后面露两层房」
        // 「后面两层白房（红窗框）」): close behind the north side's yard walls, small tiled house and one-storey house, the
        // second row of old two-storey white houses. The squeeze had left open ground there out to the infill 10–15 m back,
        // seen over the walls and down the lane's mouth (北20, kept open between the two). At 6.3 m, past the 6 m the
        // walls' rows keep clear (frontage-check FIRST_ROW). Real points 14 m north of the middle line, as the table's rows have them.
        ['韩衙庄北院墙后两层屋', '韩衙庄', [-1291.5, 1305], { real: [[-1305, 1299.8], [-1278, 1310.1]], trim: 0.2 }, [6.3, 11.5], 6.6, { s: STYLE.TRADITIONAL, wt: 1, ww: 1, od: 1, ns: 1 }, ROOF.GABLE],
        ['韩衙庄北21后两层屋', '韩衙庄', [-1265.5, 1314.8], { real: [[-1273, 1312], [-1258, 1317.7]], trim: 0.2 }, [7, 12], 6.6, { s: STYLE.TRADITIONAL, wt: 1, ww: 1, od: 1, ns: 1 }, ROOF.GABLE],
      ];
      const ours = new Set();
      /** Named hand-placed blocks a 现实表 row built over: their names, for the row's house (below). */
      const yieldedNames = [];
      /** How much of ring Q lies inside ring S (by a 1 m grid over Q's box). */
      const shareIn = (Q, S) => {
        const xs = Q.map((p) => p[0]), ys = Q.map((p) => p[1]);
        let n = 0, k = 0;
        for (let x = Math.min(...xs) + 0.5; x < Math.max(...xs); x += 1) for (let y = Math.min(...ys) + 0.5; y < Math.max(...ys); y += 1) {
          if (!pointInRing([x, y], Q)) continue;
          n++;
          if (pointInRing([x, y], S)) k++;
        }
        return n ? k / n : 0;
      };
      for (const [what, street, real, span, [w0r, w1r], h, extra, roof] of SWEEP_BLOCKS) {
        const F = streetFrameAt(street, ...real);
        if (!F) { done.push(`${what}：没有${street}`); continue; }
        // Which way along u is north (for the lane's mouth).
        const north = F.at(1, 0)[1] > F.oy ? 1 : -1;
        let u0, u1;
        if (span.lane) {
          const ul = F.uw(...span.lane)[0], dir = -north;
          [u0, u1] = [ul + dir * span.gap, ul + dir * (span.gap + span.len)].sort((p, q) => p - q);
        } else if (span.real) {
          [u0, u1] = span.real.map((pt) => F.uw(...warp(...pt))[0]).sort((p, q) => p - q);
          if (span.trim) { u0 += span.trim; u1 -= span.trim; }
        } else {
          const uc = F.uw(...warp(...real))[0] + north * span.at;
          [u0, u1] = [uc - span.half, uc + span.half];
        }
        const w0 = F.w0 + w0r, w1 = F.w0 + w1r;
        const site = rectRing(F, u0 - 0.5, u1 + 0.5, w0 - 0.3, w1 + 0.5), S = unflat(site);
        let cleared = clearSite(site);
        // (And the lane-lining quarters' own houses reaching onto it: they are civic, which clearSite keeps.)
        for (const q of outBuildings) {
          if (q.gone || !q.civic || q.lm || q.n != null || q.s === STYLE.PAVILION || ours.has(q)) continue;
          const Q = unflat(q.p);
          if (Q.some((pt) => pointInRing(pt, S)) || S.some((pt) => pointInRing(pt, Q))) { q.gone = true; cleared++; }
        }
        // (Height 0: only cleared, B3 桃花坞大街's open corners.)
        if (!h) { done.push(`${what}（清 ${cleared}）`); continue; }
        const o = placeBox(F, [u0, u1, w0, w1], h, extra, roof, true, 0);
        if (o && extra.ns === 0) delete o.ns;
        if (o) ours.add(o);
        const B = unflat(rectRing(F, u0, u1, w0, w1)), by = outBuildings.filter((q) => !q.gone && q.civic && q !== o && (unflat(q.p).some((pt) => pointInRing(pt, B)) || B.some((pt) => pointInRing(pt, unflat(q.p)))));
        done.push(`${what}${o ? '' : `放不下（压路 ${intrusion(rectRing(F, u0, u1, w0, w1)).d.toFixed(1)} m，碰 ${by.map((q) => `${ringCentre(q.p).map((v) => v.toFixed(0))}/${q.s}/${q.h}`).join(' ')}）`}（清 ${cleared}）`);
      }
      // ----- 现实表 frontages (B3 11-07, docs/sweep.md) -----
      // A street's first row both sides as the panorama has it, docs/sweep/<cell>-<road>.tsv, built row by row where
      // frontage-check.mjs looks for it: the row's real ends 14 m off the real street's middle line, warped, along the
      // compact map's street nearest the row's middle (lib/frontageTable.mjs). Each row's ground is cleared out to its
      // first row (the street profiles' walk-ups, the infill houses, the quarters' rows; not the blocks above, nor
      // landmarks); then a 楼 row gets a house over all of it: 层数 its height, 屋顶 and 朝向 its roof and which way the
      // ridge runs, 沿街 shops open (so), shut behind shutters (cl), a garage's shutters (sh), a home's plain front (ns),
      // empty (vc), 墙 white (wt ww; 新 nw, 旧 od), bare brick (bk), white tiles over shops (a walk-up, ti), 退后m how far
      // back from the pavement. A 巷口 the compact map has no road for gets a yard of its paving; 树, 绿篱 and 矮墙 rows get
      // theirs with the street's finds below (frontageRows). The 政府 row is left as it is (sweep.md).
      // The bridges and their pavements, as the last word below (onBridge) clears houses off them: a table's house must
      // keep off them too, or it is built and then dropped (桃花坞大街's west end by 桃花桥, sweep-plan 第 5 步).
      const tableBridges = [];
      for (const q of kept) {
        if (q.k > 3 || !q.b || q.u || q.bx) continue;
        for (let j = 0; j + 3 < q.p.length; j += 2) tableBridges.push({ s: q.p.slice(j, j + 4), reach: q.w / 2 + frontOf(q) - 0.2, r: q });
      }
      // (By a grid of their boxes: every try of every table row's house asked every bridge in the town.)
      const bridgeGrid = new BoxGrid(20);
      for (const B of tableBridges) bridgeGrid.add(Math.min(B.s[0], B.s[2]) - B.reach, Math.min(B.s[1], B.s[3]) - B.reach, Math.max(B.s[0], B.s[2]) + B.reach, Math.max(B.s[1], B.s[3]) + B.reach, B);
      const onTableBridge = (x, y, tol = 0) => { for (const { s, reach } of bridgeGrid.near(x, y, 0)) if (reach - closestOnSegment(x, y, ...s)[2] > tol) return true; return false; };
      const ringOnBridge = (p) => unflat(p).some(([x, y], i, P) => { const [bx, by] = P[(i + 1) % P.length]; for (let k = 0; k < 6; k++) if (onTableBridge(x + ((bx - x) * k) / 6, y + ((by - y) * k) / 6, STREET_TOL)) return true; return false; });
      /** How far out from a street (frame F, its road `road`) its side of the block reaches between u0 and u1: where another
       * road's line is first as near as this one's, less that road's half width and pavement (the least over three points). */
      // (The ways' segments by a grid, built at the first call, after the lanes below have given way: each look had
      // gone through every way in the town.)
      let hbGrid = null, hbReach = 0;
      const halfBlock = (F, road, u0, u1, from) => {
        if (!hbGrid) {
          hbGrid = new BoxGrid(20);
          for (const q of kept) {
            if (q.u) continue;
            hbReach = Math.max(hbReach, q.w / 2 + frontOf(q));
            for (let i = 0; i + 3 < q.p.length; i += 2) hbGrid.add(Math.min(q.p[i], q.p[i + 2]), Math.min(q.p[i + 1], q.p[i + 3]), Math.max(q.p[i], q.p[i + 2]), Math.max(q.p[i + 1], q.p[i + 3]), { q, s: q.p.slice(i, i + 4) });
          }
        }
        let best = Infinity;
        for (const u of [u0 + 0.3, (u0 + u1) / 2, u1 - 0.3]) {
          for (let w = from; w < from + 14 && w < best; w += 0.5) {
            const [x, y] = F.at(u, w);
            // (Nor into the water behind: 悬桥巷's south houses had reached into the canal the squeeze put behind them, and
            // 干将路's halves into the river, invariants.mjs 楼压水面, T47.)
            let hit = !!wetGround.get(x, y);
            for (const { q, s } of hit ? [] : hbGrid.near(x, y, hbReach + Math.max(0, w - F.w0) + 1)) {
              if (keyOf(q) === road) continue;
              if (closestOnSegment(x, y, ...s)[2] - q.w / 2 - frontOf(q) < w - F.w0 + 0.01) { hit = true; break; }
            }
            if (hit) { best = Math.min(best, w); break; }
          }
        }
        return best;
      };
      // An unnamed lane running in a table's first row gives way (sweep-plan 第 5 步, B3 中街路's west side: a 6 m lane some
      // 13 m off its middle line in reality, the houses on the 5 m between; the compact map halves the distance, not the
      // widths, and the lane lay on the pavement's back). Its points by such a row move back far enough for the row at
      // its 退后m and the shallowest house, 3 m; what the lane then runs over is cleared.
      {
        const need = [];
        lap('现实表三遍（前两遍）');
        for (const [cell, road] of FRONTAGE_TABLES) {
          const { rows, errors } = readFrontageTable(`docs/sweep/${cell}-${road}.tsv`);
          const real = realStreet(core, road, { box: cellBox(cell) });
          if (errors.length || !real) continue;
          for (const r of rows) {
            if (r.类 !== '楼') continue;
            const [axis, side] = FRONTAGE_SIDES[r.侧];
            const F = tableFrameAt(road, ...real.realPoint(axis, side, (+r.x从 + +r.x到) / 2));
            if (!F) continue;
            const [u0, u1] = [+r.x从, +r.x到].map((t) => F.uw(...warp(...real.realPoint(axis, side, t)))[0]).sort((p, q) => p - q);
            const front = F.w0 + Math.max(r.退后m === '' ? 0 : +r.退后m, 0.2);
            need.push({ road, F, u0, u1, front, w: front + 3 });
          }
        }
        let moved = 0, cleared = 0;
        /** All of the push along the row, less and less out to 15 m past its ends: no sharp jog where the moved stretch ends. */
        const fade = (u, n) => Math.max(0, Math.min(1, 1 - Math.max(n.u0 - u, u - n.u1, 0) / 15));
        for (const q of kept) {
          // (Or the old lane of the street's own name, a lower class than its main line, which the table has in front of
          // the row's houses: 廖家巷's old lane beside the new road, moved toward the street, in front of them.)
          const own = !!keyOf(q) && need.some((n) => n.road === keyOf(q)) && q.k > Math.min(...kept.filter((o) => keyOf(o) === keyOf(q) && !o.u).map((o) => o.k));
          if (q.u || q.b || (nameOf(q.n) && !own) || q.k < 2) continue;
          // (Every 3 m along it: its points are 15 m apart, and the lines between them had stayed on the row.)
          const P = [];
          unflat(q.p).forEach((pt, i, all) => {
            if (i) { const [ax, ay] = all[i - 1], k = Math.ceil(Math.hypot(pt[0] - ax, pt[1] - ay) / 3); for (let j = 1; j < k; j++) P.push([ax + ((pt[0] - ax) * j) / k, ay + ((pt[1] - ay) * j) / k]); }
            P.push([...pt]);
          });
          // (Pinned where another way runs through it, or where a higher-class way meets it: 胡厢使巷 and 潘儒巷 were pushed
          // off the points they shared with the lanes crossing them and the cars' network fell apart there; the push
          // fades to nothing 12 m from such a point.)
          const S = [0];
          for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
          const pinK = new Set();
          for (const o of kept) if (o !== q && !o.u) for (let j = 0; j < o.p.length; j += 2) if ((j > 0 && j < o.p.length - 2) || o.k < q.k) pinK.add(`${o.p[j]},${o.p[j + 1]}`);
          const pins = [];
          P.forEach((pt, i) => { if (pinK.has(`${pt[0]},${pt[1]}`)) pins.push(S[i]); });
          const held = (i) => (pins.length ? Math.min(1, Math.min(...pins.map((s) => Math.abs(S[i] - s))) / 12) : 1);
          let any = false;
          for (const [pi, pt] of P.entries()) {
            const hold = held(pi);
            if (hold <= 0) continue;
            let push = null;
            for (const n of need) {
              const [u, w] = n.F.uw(...pt);
              // (Points of the lane alongside the row, out to 15 m past its ends, on the row's side and within reach.)
              const reach = q.w / 2 + frontOf(q);
              if (own) {
                if (n.road !== keyOf(q) || u < n.u0 - 15 || u > n.u1 + 15) continue;
                // In front of the row's houses, where the table has it, when there is room there.
                const to = n.front - reach - 0.2;
                if (w > to && w < n.w + reach && to - q.w / 2 > n.F.w0 - 1.5) { const by = (to - w) * fade(u, n); if (!push || by < push.by) push = { by, n }; }
                continue;
              }
              if (u < n.u0 - 15 || u > n.u1 + 15 || w < n.F.w0 - 1 || w > n.w + reach + 6) continue;
              const by = (n.w + reach - w) * fade(u, n);
              if (by > 0 && (!push || by > push.by)) push = { by, n };
            }
            if (!push || Math.abs(push.by) > 8) continue;
            const { F } = push.n, by = push.by * hold, to = [pt[0] - F.uy * by, pt[1] + F.ux * by];
            // (Not onto another row's first row: 宝城桥街's west end, where two tabled streets meet.)
            const reach = q.w / 2 + frontOf(q);
            if (need.some((n) => n !== push.n && (() => { const [u, w] = n.F.uw(...to); return u > n.u0 - 1 && u < n.u1 + 1 && w > n.F.w0 - reach && w < n.w + reach; })())) continue;
            pt[0] = to[0]; pt[1] = to[1];
            any = true;
          }
          if (!any) continue;
          // (Lanes ending where one of its first or last points was carry their ends along.)
          const ends = [[q.p[0], q.p[1], P[0]], [q.p[q.p.length - 2], q.p[q.p.length - 1], P[P.length - 1]]];
          for (const o of kept) {
            if (o === q || o.u) continue;
            for (const k of [0, o.p.length - 2]) for (const [ex, ey, to] of ends) if (Math.hypot(o.p[k] - ex, o.p[k + 1] - ey) < 0.5) { o.p[k] = r1(to[0]); o.p[k + 1] = r1(to[1]); }
          }
          // (And lanes meeting it part way, at a point that moved.)
          const was = unflat(q.p);
          for (const o of kept) {
            if (o === q || o.u) continue;
            for (const k of [0, o.p.length - 2]) {
              const hit = was.findIndex(([x, y]) => Math.hypot(o.p[k] - x, o.p[k + 1] - y) < 0.5);
              if (hit < 0) continue;
              let best = null;
              for (const pt of P) { const d = Math.hypot(pt[0] - was[hit][0], pt[1] - was[hit][1]); if (!best || d < best.d) best = { d, pt }; }
              o.p[k] = r1(best.pt[0]); o.p[k + 1] = r1(best.pt[1]);
            }
          }
          q.p = P.map(([x, y]) => [r1(x), r1(y)]).flat();
          moved++;
          for (let i = 0; i + 1 < P.length; i++) {
            const [ax, ay] = P[i], [bx, by] = P[i + 1], L = Math.hypot(bx - ax, by - ay);
            if (L < 0.1) continue;
            const ring = boxRing((ax + bx) / 2, (ay + by) / 2, Math.atan2(by - ay, bx - ax), L / 2, q.w / 2 + 0.3).map(r1), R = unflat(ring);
            for (const o of outBuildings) {
              if (o.gone || o === station || KEEP.has(o.s) || o.lm || o.n != null) continue;
              const Q = unflat(o.p);
              if (Q.some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, Q))) { o.gone = true; cleared++; }
            }
            for (const h of outHouses) if (!h.gone && pointInRing([h[0], h[1]], R)) { h.gone = true; cleared++; }
            for (let i = civicTrees.length - 4; i >= 0; i -= 4) if (pointInRing([civicTrees[i], civicTrees[i + 1]], R)) { civicTrees.splice(i, 4); cleared++; }
            // (And the frontage walls it now runs over.)
            const onIt = (x0, y0, x1, y1) => [0, 0.5, 1].some((k) => pointInRing([x0 + (x1 - x0) * k, y0 + (y1 - y0) * k], R));
            for (let i = frontage.walls.length - 5; i >= 0; i -= 5) if (onIt(...frontage.walls.slice(i, i + 4))) { frontage.walls.splice(i, 5); cleared++; }
          }
        }
        if (moved) { fillFronts(); done.push(`现实表首排让路的小巷 ${moved} 条，清 ${cleared}`); }
      }
      // Two houses the table has wall to wall that the compact map's bend still leaves apart at the street front, as
      // frontage-check measures it (the later row's front ends in the earlier row's frame, MEET m): the end of one of
      // them follows the turn. Its end moves along its own street front up to 8 m — the whole end (a corner the
      // street turns round: 观巷 西11 runs on to the jog where 西12 begins, E5), or only its front corner or only its
      // back one, a party wall set square to neither street (碧凤坊 北19、20, 2 m apart at the front and touching at the
      // back across a 14° bend, E5) — the least move that closes it, off the streets and the bridges and clear of
      // every other house. A pitched roof only goes with a whole end, or a corner moved under 1.5 m: its box
      // lengthened alike.
      const MEET_AT_BEND = 1;
      /** A house's outline box [x0, y0, x1, y1], kept until its outline changes. */
      const boxes = new WeakMap();
      const boxOf = (q) => {
        let c = boxes.get(q);
        if (!c || c.p !== q.p) {
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          for (let i = 0; i + 1 < q.p.length; i += 2) { x0 = Math.min(x0, q.p[i]); x1 = Math.max(x1, q.p[i]); y0 = Math.min(y0, q.p[i + 1]); y1 = Math.max(y1, q.p[i + 1]); }
          c = { p: q.p, bb: [x0, y0, x1, y1] };
          boxes.set(q, c);
        }
        return c.bb;
      };
      /** The table rows' houses by cell and row (b.tr has no cell: two cells' tables of one street share it), as they are built. */
      const byRow = new Map();
      const joinAtBend = (row, rows, cell, road, debugRow, note) => {
        const { r } = row;
        if (r.类 !== '楼') return;
        const lo = (x) => Math.min(+x.x从, +x.x到);
        const housesOf = (q) => (byRow.get(`${cell}:${road}:${q.line}`) ?? []).filter((b) => !b.gone);
        const ext = (R, H) => { let a = Infinity, b = -Infinity; for (const h of H) for (const pt of unflat(h.p)) { const u = R.F.uw(...pt)[0]; a = Math.min(a, u); b = Math.max(b, u); } return { a, b }; };
        const slitOf = (A, B) => {
          const ea = ext(A, housesOf(A.r)), eb = ext(B, housesOf(B.r));
          const ub = [B.F.at(eb.a, B.F.w0), B.F.at(eb.b, B.F.w0)].map((pt) => A.F.uw(...pt)[0]);
          return Math.max(Math.min(...ub) - ea.b, ea.a - Math.max(...ub));
        };
        for (const q of rows) {
          if (q === r || q.侧 !== r.侧 || q.类 !== '楼' || Math.abs((+q.退后m || 0) - (+r.退后m || 0)) >= 2) continue;
          if (![+q.x从, +q.x到].some((v) => [+r.x从, +r.x到].some((t) => Math.abs(v - t) <= 0.5))) continue;
          const other = frontageRows.find((x) => x.road === road && x.r === q);
          if (!other || !housesOf(q).length || !housesOf(r).length) continue;
          const [A, B] = lo(q) < lo(r) ? [other, row] : [row, other];
          const was = slitOf(A, B);
          if (was <= 1.5) continue;
          let best = null;
          for (const [R, N] of [[A, B], [B, A]]) {
            // (The house of R at the end facing N, in R's frame.)
            const mid = (() => { const e = ext(R, housesOf(N.r)); return (e.a + e.b) / 2; })();
            const own = ext(R, housesOf(R.r)), sg = mid > (own.a + own.b) / 2 ? 1 : -1;
            const key = (h) => { const e = ext(R, [h]); return sg > 0 ? e.b : -e.a; };
            const H = housesOf(R.r).sort((h1, h2) => key(h2) - key(h1))[0];
            const P = unflat(H.p), UW = P.map((pt) => R.F.uw(...pt)), endU = sg > 0 ? Math.max(...UW.map((x) => x[0])) : Math.min(...UW.map((x) => x[0]));
            const endIdx = UW.map((x, i) => i).filter((i) => Math.abs(UW[i][0] - endU) < 1.2 && UW.length === 4).sort((i, j) => UW[i][1] - UW[j][1]);
            if (endIdx.length !== 2) continue;
            // (The houses near enough to matter, once.)
            const [hx, hy] = ringCentre(H.p);
            const around = outBuildings.filter((o) => o !== H && !o.gone && Math.abs(o.p[0] - hx) < 60 && Math.abs(o.p[1] - hy) < 60).map((o) => unflat(o.p));
            for (const mode of ['whole', 'front', 'back']) {
              const moving = mode === 'whole' ? endIdx : mode === 'front' ? [endIdx[0]] : [endIdx[1]];
              for (let d = 0.25; d <= 8 + 1e-6; d += 0.25) {
                if (H.g && mode !== 'whole' && d > 1.5) break;
                const NP = P.map((pt, i) => (moving.includes(i) ? R.F.at(UW[i][0] + sg * d, UW[i][1]) : pt));
                const ring = NP.flat().map(r2);
                if (intrusion(ring).d > Math.max(STREET_TOL, intrusion(H.p).d + 0.01) || ringOnBridge(ring)) continue;
                // (The ground it gains clear of every other house: points of it pulled a tenth toward its middle.)
                const gained = mode === 'whole' ? [P[endIdx[0]], P[endIdx[1]], NP[endIdx[1]], NP[endIdx[0]]] : [P[moving[0]], NP[moving[0]], P[endIdx[mode === 'front' ? 1 : 0]]];
                const gc = gained.reduce((s, pt) => [s[0] + pt[0] / gained.length, s[1] + pt[1] / gained.length], [0, 0]);
                const probe = [gc, ...gained.map((pt) => [pt[0] + (gc[0] - pt[0]) * 0.1, pt[1] + (gc[1] - pt[1]) * 0.1])];
                for (let k = 0; k < gained.length; k++) { const p0 = probe[k + 1], p1 = probe[((k + 1) % gained.length) + 1]; probe.push([(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2]); }
                if (around.some((Q) => probe.some((pt) => pointInRing(pt, Q)))) break;
                const keep = H.p;
                H.p = ring;
                const now = slitOf(A, B);
                // (Still its own row's house as the check shares houses out: more of it along its row than along N's.)
                const span = (X) => { const e = ext(X, [H]); return Math.min(e.b, X.u1) - Math.max(e.a, X.u0); };
                const mineStill = span(R) > span(N);
                H.p = keep;
                if (!mineStill) break;
                if (now <= MEET_AT_BEND && (!best || d < best.d)) best = { H, ring, d, mode, R, sg, now };
                if (now <= MEET_AT_BEND) break;
              }
              if (best && best.H === H) break;
            }
          }
          if (debugRow || best) log(`[mini] ${road}:${r.line} 拐弯接 ${q.line}：空 ${was.toFixed(2)} → ${best ? `${best.R.r.line} ${best.mode} 挪 ${best.d} m，空 ${best.now.toFixed(2)}` : '接不上'}`);
          if (!best) continue;
          const { H, ring, d, R, sg } = best;
          H.p = ring;
          if (H.g) {
            const g = H.g.slice(), al = Math.abs(Math.cos(g[2]) * R.F.ux + Math.sin(g[2]) * R.F.uy) > 0.7;
            g[0] = r1(g[0] + (sg * d * R.F.ux) / 2); g[1] = r1(g[1] + (sg * d * R.F.uy) / 2);
            if (al) g[3] = r2(g[3] + d / 2); else g[4] = r2(g[4] + d / 2);
            H.g = g;
          }
          // (Infill houses on the ground it gains go.)
          const RR = unflat(ring);
          for (const h of outHouses) if (!h.gone && pointInRing([h[0], h[1]], RR)) h.gone = true;
          note('拐弯处跟着转');
        }
      };
      // Every 楼 row's forecourt, the ground between the pavement's back and its house set back 1.5 m or more: no other
      // row's house stands on it, whichever is built first. Where the compact map squeezes a corner, the cross street's
      // corner house had reached over it and stood right before the set-back house, whose street front then had no door
      // nor shop (人民路 东15 10 m back behind 张果老巷 南13's corner block, 干将西路 北25 behind 新春巷 东27; streetscape's
      // 「挡」, B146 → B147). A house that fits nowhere off them is laid out as before.
      const forecourts = [], shopDoors = [];
      for (const [cell, road] of FRONTAGE_TABLES) {
        const { rows, errors } = readFrontageTable(`docs/sweep/${cell}-${road}.tsv`);
        const real = realStreet(core, road, { box: cellBox(cell) });
        if (errors.length || !real) continue;
        for (const r of rows) {
          if (r.类 !== '楼' || r.退后m === '' || +r.退后m < 1.5) continue;
          const [axis, side] = FRONTAGE_SIDES[r.侧];
          const F = tableFrameAt(road, ...real.realPoint(axis, side, (+r.x从 + +r.x到) / 2));
          if (!F) continue;
          const [u0, u1] = [+r.x从, +r.x到].map((t) => F.uw(...warp(...real.realPoint(axis, side, t)))[0]).sort((p, q) => p - q);
          if (u1 - u0 < 1.5) continue;
          const wr = waterRoom(waterProfile(F, u0, u1, (x, y) => !!wetGround.get(x, y)));
          const b = backByWater(+r.退后m, rowDepth(+r.层数 || 1, r.朝向 === '山墙朝街'), wr);
          if (!(b >= 1.5)) continue;
          const Q = unflat(rectRing(F, u0 + 0.3, u1 - 0.3, F.w0 + 0.3, F.w0 + b - 0.05));
          // (Its doorstep, the last 1.6 m before the house: a house of the same table that fits nowhere off the forecourt
          // still keeps off this, so the set-back house's front shows, streetscape's 「挡」 looking 1.5 m out. 敬文里 西51's
          // corner house, the compact map wrapping its row round the street's own corner, stood against 南36's front, B152.
          // Other tables' houses not: kept off every row's doorstep and the house's first 2 m, 30 houses moved and 9 rows
          // came out short, gen 3.)
          const S = unflat(rectRing(F, u0 + 0.3, u1 - 0.3, F.w0 + Math.max(0.3, b - 1.6), F.w0 + b + 0.5));
          const xs = [...Q, ...S].map((q) => q[0]), ys = [...Q, ...S].map((q) => q[1]);
          forecourts.push({ key: `${cell}:${road}:${r.line}`, Q, S, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
        }
        // (A shop's doorway on the pavement, a 店开 row set back under 1.5 m: a metre out from its front and half a metre
        // in. A row of another table the compact map squeezes under 1.5 m builds nothing over it, below, r9.)
        for (const r of rows) {
          if (r.类 !== '楼' || r.沿街 !== '店开' || (r.退后m !== '' && +r.退后m >= 1.5)) continue;
          const [axis, side] = FRONTAGE_SIDES[r.侧];
          const F = tableFrameAt(road, ...real.realPoint(axis, side, (+r.x从 + +r.x到) / 2));
          if (!F) continue;
          const [u0, u1] = [+r.x从, +r.x到].map((t) => F.uw(...warp(...real.realPoint(axis, side, t)))[0]).sort((p, q) => p - q);
          if (u1 - u0 < 2.5) continue;
          const bk = Math.max(r.退后m === '' ? 0 : +r.退后m, 0.2);
          shopDoors.push({ key: `${cell}:${road}:${r.line}`, S: unflat(rectRing(F, u0 + 0.3, u1 - 0.3, F.w0 + bk - 1, F.w0 + bk + 0.5)) });
        }
      }
      let forecourtYields = 0;
      // (FORECOURTS=0: the forecourts are still gathered but no row keeps off them, to weigh B147's rule row by row
      // against a build with it, B149. The rows whose house then stands on another row's forecourt are logged.)
      const forecourtsOn = process.env.FORECOURTS !== '0';
      const onCourts = [], fragRows = [], fragKept = [], stepsFloored = [];
      // (The floor a house the doorsteps cut thin is deepened back to, in place, B156; STEPS_FLOOR=0 turns it off.)
      const STEPS_FLOOR = +(process.env.STEPS_FLOOR ?? 4);
      lap('现实表照表清地盖楼');
      for (const [cell, road] of FRONTAGE_TABLES) {
        const { rows, fixtures, errors } = readFrontageTable(`docs/sweep/${cell}-${road}.tsv`);
        const real = realStreet(core, road, { box: cellBox(cell) });
        if (errors.length || !real) { done.push(`${cell}-${road} 现实表：${errors.join('；') || '现实地图里没有这条路'}`); continue; }
        for (const r of fixtures) frontageFixtures.push({ r, road, axis: FRONTAGE_SIDES[r.侧][0], side: FRONTAGE_SIDES[r.侧][1], realPoint: real.realPoint });
        const tally = {};
        let cur = null;
        const note = (k) => { tally[k] = (tally[k] ?? 0) + 1; if (cur) cur.why = k; };
        for (const r of rows) {
          cur = null;
          // (无资料: no panorama of today to build from, sweep-plan 第 3 步; the stretch is left as it is.)
          if (r.类 === FRONTAGE_NO_DATA) { note('无资料'); continue; }
          const [axis, side] = FRONTAGE_SIDES[r.侧], t0 = +r.x从, t1 = +r.x到;
          const F = tableFrameAt(road, ...real.realPoint(axis, side, (t0 + t1) / 2));
          if (!F) { note('没有路'); continue; }
          let [u0, u1] = [t0, t1].map((t) => F.uw(...warp(...real.realPoint(axis, side, t)))[0]).sort((p, q) => p - q);
          const back = r.退后m === '' ? null : +r.退后m;
          const row = { r, road, F, u0, u1, back, axis, side, realPoint: real.realPoint };
          frontageRows.push(row);
          cur = row;
          if (r.类 === '政府') continue;
          // Two houses the table has wall to wall meet where the street bends too. Each row lies in its own straight
          // frame, its ends the table's points (14 m off the middle line) dropped onto the frame's kerb line: across a
          // bend the two rows' frames turn, and the one shared point lands apart on the outside of the bend (韩衙庄 南43、
          // 南44 by 16°: 2.3 m between the houses, which frontage-check's 「相接」 found, 11-11) and crossed on the
          // inside. Both ends go to the middle between the two.
          if (r.类 === '楼') for (const t of [t0, t1]) {
            const q = rows.find((x) => x !== r && x.侧 === r.侧 && x.类 === '楼' && [+x.x从, +x.x到].some((v) => Math.abs(v - t) <= 0.5) && Math.abs((+x.退后m || 0) - (back ?? 0)) < 2);
            const Fq = q && tableFrameAt(road, ...real.realPoint(axis, side, (+q.x从 + +q.x到) / 2));
            if (!Fq) continue;
            const P = warp(...real.realPoint(axis, side, t)), ut = F.uw(...P)[0], mine = F.at(ut, F.w0), theirs = Fq.at(Fq.uw(...P)[0], Fq.w0);
            const apart = Math.hypot(mine[0] - theirs[0], mine[1] - theirs[1]);
            if ((process.env.FRONTAGE_DEBUG ?? '').split(',').includes(`${road}:${r.line}`)) log(`[mini] ${road}:${r.line} 接邻栋 t ${t} mine ${mine.map(r1)} theirs ${theirs.map(r1)} apart ${apart.toFixed(2)} u ${u0.toFixed(1)}..${u1.toFixed(1)}`);
            if (apart < 0.5 || apart > 4) continue;
            const um = F.uw((mine[0] + theirs[0]) / 2, (mine[1] + theirs[1]) / 2)[0];
            if (Math.abs(ut - u0) < Math.abs(ut - u1)) u0 = um; else u1 = um;
            note('拐弯处接上邻栋');
          }
          // The first row's ground: a 楼 row's to the back of its house, the others' as far back as frontage-check wants
          // nothing standing (退后m − 1, at least 3 m; 6 m without).
          // (A house set in a wall, its row between two wall rows on its side: the tables give walls no 退后m and SWEEP_FINDS
          // lays them 0.3 m in from the pavement's back, so the house stands in their line, not back behind a gap in them.
          // 桃花桥路 西35, a 瓦顶门头 cafe opening in the cloud wall, had stood 1.7 m behind it and out of sight, B3 spot-check
          // 11-10, ISSUES B141.)
          const mine = rows.filter((q) => q.侧 === r.侧), wi = mine.indexOf(r), WALLS = ['漏窗墙', '矮墙', '月洞门墙'];
          // (Only a house set back 3 m or less, which frontage-check's 退后 still takes at the wall's line (it wants the front
          // no more than 3 m before the table's): 潘儒巷 北7's one storey 6 m back behind its garden wall and 传芳巷 南16's
          // four 12 m back behind the moon-gate wall had stood on the wall line, «挡在前面», B149.)
          const inWall = r.类 === '楼' && back != null && back <= 3 && WALLS.includes(mine[wi - 1]?.类) && WALLS.includes(mine[wi + 1]?.类);
          const storeys = Math.max(1, +r.层数 || 1);
          // (A house keeps to its own street's half of the block, sweep-plan 第 5 步: the compact map's blocks are half the
          // real ones, and the table built first had reached over the middle, so the street behind could put no house.)
          const fullDepth = rowDepth(storeys, r.朝向 === '山墙朝街');
          // (Where the compact map has the water nearer behind than the row's 退后m and its house's depth, both shrink by
          // one ratio and the house stops short of the water: 悬桥巷 南45, 12 m back with the canal 11 m behind the
          // pavement, had stood in it, invariants.mjs 楼压水面; frontage-check reads the same, lib/frontageTable.mjs
          // backByWater, B147.)
          const wetProf = r.类 === '楼' ? waterProfile(F, u0, u1, (x, y) => !!wetGround.get(x, y)) : [];
          const wetRoom = waterRoom(wetProf), wetBest = Math.max(-Infinity, ...wetProf.map((q) => q[1]));
          const backW = backByWater(back, fullDepth, wetRoom);
          const front = F.w0 + Math.max(inWall ? Math.min(backW, 0.3) : backW ?? 0, 0.2);
          // (For «转角楼占了» after the rows are laid out, below at the map's end.)
          Object.assign(row, { cell, front, cu: [u0, u1] });
          const roomLeft = wetRoom - (front - F.w0);
          const hbRoom = halfBlock(F, road, u0, u1, front) - front;
          const depth = Math.min(fullDepth, Math.max(Math.min(3, roomLeft), hbRoom));
          if (r.类 === '楼' && (process.env.FRONTAGE_DEBUG ?? '').split(',').includes(`${road}:${r.line}`)) log(`[mini] ${road}:${r.line} 进深 fullDepth ${fullDepth} halfBlock−front ${hbRoom.toFixed(1)} roomLeft ${roomLeft.toFixed(1)} → depth ${depth.toFixed(1)}（front ${(front - F.w0).toFixed(1)} inWall ${inWall}）`);
          // (The depth the row may have, for frontage-check's 薄片楼 print, B156: not a house in a wall, nor one the water
          // behind holds back, nor a gatehouse, a lean-to, a walk, a pavilion or a house over the lane.)
          if (r.类 === '楼' && !inWall && !(roomLeft < fullDepth + 0.5) && !/门楼|披屋|廊|亭|过街楼/.test(r.说明 ?? '')) tableDepth[`${cell}-${road}:${r.line}`] = r1(depth);
          const reach = r.类 === '楼' ? front + depth + 0.5 : F.w0 + (back == null ? 6 : Math.max(back - 1, 3));
          const site = rectRing(F, u0 - 0.1, u1 + 0.1, F.w0 - 1, reach), S = unflat(site);
          // (丁2 ①, ISSUES B170: what stood here before this row cleared its ground, to trim back what only reaches in.)
          let rt = performance.now();
          const liveB = outBuildings.filter((q) => !q.gone), liveH = outHouses.filter((h) => !h.gone);
          rowT.live += performance.now() - rt; rt = performance.now(); rowT.rows++;
          let cleared = clearSite(site, (q) => ours.has(q));
          rowT.clear += performance.now() - rt;
          const goneFirst = new Set(liveB.filter((q) => q.gone));
          // (A named shop block put down by hand before the street had a table (placeBox: 太湖雪丝绸大厦, 吉买盛) gives way
          // where a 楼 row's ground covers a quarter of it or more, or it stands along half the row's front: the table is the panorama, and the hand-placed box, dark glass
          // or no shop, stood on the rows of three tables at 人民路/闾邱坊巷/祥符寺巷 and the rows could build nothing, D4.
          // Its name goes to the table's house that covers most of it, below.)
          // (So does an OSM public toilet (B64) the map set on the street's edge: where the table has a house there, the
          // panorama shows that house; the toilet had stood on 大新巷 东25 (a one-storey white house) and the row could
          // put nothing, E4.)
          const toilet = (q) => q.civic && !q.tr && (q.lm === CIVIC_LOOK.TOILET || q.lm === CIVIC_LOOK.TOILET_OLD);
          if (r.类 === '楼') for (const q of outBuildings) {
            if (q.gone || ours.has(q) || q.tr) continue;
            // (Any named block put down by hand in the town's own looks, not only a shop block: 金生文化艺术品广场's tiled hall,
            // laid along 牛角浜 before the street had a table, stood on 西7 (a five-storey white block of shops) though the
            // table has it south of the row, E4.)
            if (!toilet(q) && (q.lm || !q.civic || ![STYLE.COMMERCIAL, STYLE.TRADITIONAL, STYLE.MODERN].includes(q.s) || q.n == null)) continue;
            const Q = unflat(q.p);
            if (!(Q.some((pt) => pointInRing(pt, S)) || S.some((pt) => pointInRing(pt, Q)) || ringsOverlap(Q, S))) continue;
            // (Or it stands along half the row's front at least: the compact map's block there is shallow, and the row's
            // ground only 3 m deep took 18% of 太湖雪's box on 人民路 东13, D4.)
            let on = 0, of = 0;
            for (let u = u0; u <= u1; u += 0.5) { of++; if (pointInRing(F.at(u, front + 0.75), Q)) on++; }
            if ((process.env.FRONTAGE_DEBUG ?? '').split(',').includes(`${road}:${r.line}`)) log(`[mini] ${road}:${r.line} 压着 ${nameOf(q.n)} ${(shareIn(Q, S) * 100).toFixed(0)}%，前脸 ${on}/${of}`);
            if (shareIn(Q, S) < 0.25 && on < of / 2) continue;
            q.gone = true;
            if (q.n != null) yieldedNames.push({ n: q.n, Q });
            else note('公厕让给表里的楼');
            cleared++;
          }
          // (FRONTAGE_DEBUG=<road>:<line>: the ground cleared and every house and shed within 30 m with why it stays or goes:
          // 悬桥巷 58, 中张家巷 13 kept a house and a shed on their river-bank ground and logged no 「清 河岸」, r10 diag C 三.)
          if ((process.env.FRONTAGE_DEBUG ?? '').split(',').includes(`${road}:${r.line}`)) {
            const [scx, scy] = ringCentre(site), hit = (Q) => Q.some((pt) => pointInRing(pt, S)) || S.some((pt) => pointInRing(pt, Q)) || ringsOverlap(Q, S);
            log(`[mini] ${road}:${r.line} 清地 ${r.类} u ${u0.toFixed(1)}..${u1.toFixed(1)} w ${(F.w0 - 1).toFixed(1)}..${reach.toFixed(1)} S ${JSON.stringify(site.map(r1))}`);
            outBuildings.forEach((q, qi) => {
              const [qx, qy] = ringCentre(q.p);
              if (Math.hypot(qx - scx, qy - scy) > 30) return;
              log(`[mini] ${road}:${r.line}   楼 #${qi} (${r1(qx)},${r1(qy)}) gone ${!!q.gone} ours ${ours.has(q)} station ${q === station} keep ${KEEP.has(q.s)} lm ${q.lm ?? ''} n ${q.n ?? ''} tr ${q.tr ?? ''} s ${q.s} 压地 ${hit(unflat(q.p))}`);
            });
            outHouses.forEach((h, hi) => {
              if (Math.hypot(h[0] - scx, h[1] - scy) > 30) return;
              log(`[mini] ${road}:${r.line}   小屋 #${hi} (${r1(h[0])},${r1(h[1])}) gone ${!!h.gone} 压地 ${hit(unflat(boxRing(h[0], h[1], h[2], h[3], h[4])))}`);
            });
          }
          const goneHand = new Set(liveB.filter((q) => q.gone && !goneFirst.has(q)));
          for (const q of outBuildings) {
            if (q.gone || ours.has(q) || q === station || KEEP.has(q.s) || q.lm || q.n != null) continue;
            // (Crossed like a plus too, no corner of either inside the other: a quarter's 23 m block across 大成坊 西14's
            // 4 m deep site, which then stood in the way of the row's house, E5.)
            const Q = unflat(q.p);
            if (Q.some((pt) => pointInRing(pt, S)) || S.some((pt) => pointInRing(pt, Q)) || ringsOverlap(Q, S)) { q.gone = true; cleared++; }
          }
          for (const h of outHouses) {
            if (h.gone) continue;
            const Q = unflat(boxRing(h[0], h[1], h[2], h[3], h[4]));
            // (Crossed with no corner inside too, as the houses above and as frontage-check's 「不能有楼」 reads it: a shed
            // lying across 悬桥巷 58's and 中张家巷 13's river-bank ground, no corner in it, stayed, r9.)
            if (Q.some((pt) => pointInRing(pt, S)) || S.some((pt) => pointInRing(pt, Q)) || ringsOverlap(Q, S)) { if (!Q.some((pt) => pointInRing(pt, S)) && !S.some((pt) => pointInRing(pt, Q))) R9.shedsCleared++; h.gone = true; cleared++; }
          }
          // 丁2 ① (ISSUES B170): a 楼 row's or a wall row's ground is cleared only to make room for the table's house (or
          // to keep the first 6 m behind the wall free, as frontage-check's 「不能有楼」 reads it). A plain building or
          // infill house that only reaches into that ground is cut back to the ground's back edge (or its end beside the
          // row), keeping at least half of itself and 3 m across; one reaching in deeper still goes whole.
          // What it keeps is a part of what stood, so it comes on nothing new. The open rows (空地, 停车场, 围挡, 绿篱,
          // 巷口, 路口, 桥, 河岸) likewise: their ground stays open, what stands beyond it stays (TRIM_OPEN). (TRIM_ROWS=0: as before.)
          rt = performance.now();
          {
            const trimHere = TRIM_ROWS && (TRIM_OPEN || r.类 === '楼' || WALLS.includes(r.类));
            // (A mouth, a bridge or a bank goes on behind its row: a lane or drive leads in, water lies beyond. Only what
            // stands beside it is kept there, never the part behind, which would shut the mouth: D5 景德路:14's drive, t7.)
            const shutBehind = ['巷口', '路口', '桥', '河岸'].includes(r.类);
            const lo = u0 - 0.1 - 0.05, hi = u1 + 0.1 + 0.05, back = shutBehind ? Infinity : reach + 0.05;
            // (Nor where what is kept stands on a table's house already up, another row's or another street's: the trial
            // left 18 so, 桃花坞大街:67's infill house on its neighbour's, D5 观前街:42's block on its own. One a later
            // row's house comes on stays down when the kept parts come back, below.)
            const onTableHouse = (Q) => outBuildings.some((o) => o.tr && !o.gone && ringsOverlap(Q, unflat(o.p)) && shareIn(Q, unflat(o.p)) > 0);
            // (Nor hollow, nor with an old yard wall piece by it (TRIM_FULL, TRIM_WALL): the walls laid so far, the estates'.)
            const hollow = (Q) => hullShare(Q) < TRIM_FULL && ++trimStats.hollow > 0;
            const byWall = (Q) => {
              const xs = Q.map((p) => p[0]), ys = Q.map((p) => p[1]), x0 = Math.min(...xs) - TRIM_WALL, x1 = Math.max(...xs) + TRIM_WALL, y0 = Math.min(...ys) - TRIM_WALL, y1 = Math.max(...ys) + TRIM_WALL;
              for (const L of [estateWalls, lateYardWalls]) for (let i = 0; i + 3 < L.length; i += 4) {
                const [ax, ay, bx, by] = L.slice(i, i + 4);
                if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(ay, by) < y0 || Math.min(ay, by) > y1) continue;
                if (pointInRing([ax, ay], Q) || Q.some(([x, y]) => closestOnSegment(x, y, ax, ay, bx, by)[2] <= TRIM_WALL)) { trimStats.byWall++; return true; }
                for (let k = 0; k < Q.length; k++) { const [px, py] = Q[k], [qx, qy] = Q[(k + 1) % Q.length]; if (closestOnSegment(ax, ay, px, py, qx, qy)[2] <= TRIM_WALL || closestOnSegment(bx, by, px, py, qx, qy)[2] <= TRIM_WALL) { trimStats.byWall++; return true; } }
              }
              return false;
            };
            // (丁2c, ISSUES B170: what is kept stays down (gone) while the tables' rows are laid out, so every table's house
            // goes up as it did before 丁2 — 2b's kept parts, back up at once, had been stepped round by later rows' houses,
            // which their own later houses then took away again: 仓街:34 54.7 → 21.3 m², 甫桥下塘:25, 凤凰街:12 1 m wide.
            // It comes back after the last row (D2_CANDS, below), where it stands on no house and before no street face of
            // a table's house. A kept part a later row's ground reaches is cut again by that row, as if it stood.)
            const hitsS = (Q) => Q.some((pt) => pointInRing(pt, S)) || S.some((pt) => pointInRing(pt, Q)) || ringsOverlap(Q, S);
            const sx = S.map((p) => p[0]), sy = S.map((p) => p[1]), sb = [Math.min(...sx), Math.min(...sy), Math.max(...sx), Math.max(...sy)];
            const nearS = (xs, ys) => !(Math.max(...xs) < sb[0] || Math.min(...xs) > sb[2] || Math.max(...ys) < sb[1] || Math.min(...ys) > sb[3]);
            const cutB = (q, how) => {
              const P = unflat(q.p), a0 = Math.abs(signedArea(P)), t = trimRing(F, P, lo, hi, back);
              // (Half of what first stood, not of what an earlier row's cut left: one block cut by several rows kept 3%.)
              const ok = t && t.area >= TRIM_KEEP * (q.d2a0 ?? a0) && t.across >= TRIM_ACROSS && !onTableHouse(t.ring) && !hollow(t.ring) && !byWall(t.ring);
              const rec = D2_CLEAR && { k: 'b', cls: r.类, at: `${cell}-${road}:${r.line}`, p: q.p.slice(), area: r1(a0), kept: t ? r1(t.area) : 0, across: t ? r1(t.across) : 0, side: t?.side ?? '', how, s: q.s, h: q.h, site, cut: 0 };
              if (trimHere && ok) {
                q.d2a0 ??= a0;
                q.p = t.ring.flat().map(r2);
                if (q.g) { const o = orientedBox(t.ring); q.g = [r1(o.cx), r1(o.cy), Math.round(o.ang * 1000) / 1000, r2(o.hl), r2(o.hw), ...q.g.slice(5)]; }
                D2_CANDS.b.add(q);
                trimStats.b++;
                if (rec) { rec.cut = 1; rec.np = q.p.slice(); }
              } else {
                D2_CANDS.b.delete(q);
                if (trimHere) trimStats.bGone++;
              }
              if (rec) D2_CLEAR.push(rec);
            };
            const cutH = (h) => {
              const t = trimBox(F, h, lo, hi, back);
              const ok = t && t.keep * h[3] * h[4] >= TRIM_KEEP * (h.d2a0 ?? h[3] * h[4]) && t.across >= TRIM_ACROSS_HOUSE && !onTableHouse(unflat(boxRing(t.cx, t.cy, h[2], t.hl, t.hw)));
              const rec = D2_CLEAR && { k: 'h', cls: r.类, at: `${cell}-${road}:${r.line}`, p: boxRing(h[0], h[1], h[2], h[3], h[4]).map(r2), area: r1(4 * h[3] * h[4]), kept: t ? r1(t.keep * 4 * h[3] * h[4]) : 0, across: t ? r1(t.across) : 0, side: t?.side ?? '', how: '', site, cut: 0 };
              if (trimHere && ok) {
                h.d2a0 ??= h[3] * h[4];
                h[0] = r2(t.cx); h[1] = r2(t.cy); h[3] = r2(t.hl); h[4] = r2(t.hw);
                D2_CANDS.h.add(h);
                trimStats.h++;
                if (rec) { rec.cut = 1; rec.np = boxRing(h[0], h[1], h[2], h[3], h[4]).map(r2); }
              } else {
                D2_CANDS.h.delete(h);
                if (trimHere) trimStats.hGone++;
              }
              if (rec) D2_CLEAR.push(rec);
            };
            // Kept by an earlier row, reached by this one's ground: cut again (or dropped).
            for (const q of [...D2_CANDS.b]) { const xs = [], ys = []; for (let k = 0; k < q.p.length; k += 2) { xs.push(q.p[k]); ys.push(q.p[k + 1]); } if (nearS(xs, ys) && hitsS(unflat(q.p))) { trimStats.again++; cutB(q, '再裁'); } }
            for (const h of [...D2_CANDS.h]) { const Q = unflat(boxRing(h[0], h[1], h[2], h[3], h[4])); if (nearS(Q.map((p) => p[0]), Q.map((p) => p[1])) && hitsS(Q)) { trimStats.again++; cutH(h); } }
            // What this row's clearing took.
            for (const q of liveB) if (q.gone && !goneHand.has(q)) cutB(q, goneFirst.has(q) ? '中心' : '压到');
            for (const h of liveH) if (h.gone) cutH(h);
          }
          rowT.trim += performance.now() - rt;
          if (cleared) note(`清 ${r.类}`);
          // (A row with no house, no 退后m (a wall, a hedge, open ground): nothing stands in its first 6 m. A landmark the
          // map put down from its OSM outline whose front comes inside that ground moves straight back off it, whole, up
          // to 4 m, where it meets no street, bridge, water nor other house: the compact map's block squeezes the yard
          // behind the wall, and 天主堂 stood 3.5 m behind 大新巷's iron fence, E4.)
          if (r.类 !== '楼' && r.类 !== '巷口' && r.类 !== '路口' && back == null) for (const q of outBuildings) {
            if (q.gone || ours.has(q) || q.tr || !(q.civic || q.lm != null) || q === station || KEEP.has(q.s)) continue;
            const Q = unflat(q.p);
            if (!(Q.some((pt) => pointInRing(pt, S)) || S.some((pt) => pointInRing(pt, Q)) || ringsOverlap(Q, S))) continue;
            const UW = Q.map((pt) => F.uw(...pt)), on = UW.filter(([u]) => u > u0 - 0.1 && u < u1 + 0.1);
            // (Only one standing mostly along this row, half its width or more: not a neighbouring row's own house the
            // ground just reaches, 定慧寺's 不二法门 by its wall.)
            const bu0 = Math.min(...UW.map(([u]) => u)), bu1 = Math.max(...UW.map(([u]) => u));
            if (Math.min(bu1, u1) - Math.max(bu0, u0) < 0.5 * (bu1 - bu0)) continue;
            const wMin = Math.min(...(on.length ? on : UW).map(([, w]) => w)), d = r2(reach - wMin + 0.1);
            if (!(d > 0 && d <= 4)) continue;
            const [ox, oy] = F.at(0, 0), [nx, ny] = F.at(0, 1), dx = (nx - ox) * d, dy = (ny - oy) * d;
            const ring = q.p.map((v, i) => r2(v + (i % 2 ? dy : dx))), R = unflat(ring);
            const hit = intrusion(ring).d > STREET_TOL || ringOnBridge(ring) || R.some((pt) => waterPolys.some((w) => pointInRing(pt, unflat(w.p))))
              || outBuildings.some((o) => o !== q && !o.gone && ringsOverlap(R, unflat(o.p)));
            if ((process.env.FRONTAGE_DEBUG ?? '').split(',').includes(`${road}:${r.line}`)) log(`[mini] ${road}:${r.line} 往后挪 ${nameOf(q.n) || q.lm} ${d} m：${hit ? '挪不了' : '挪了'}`);
            if (hit) continue;
            q.p = ring;
            if (q.g) q.g = [r1(q.g[0] + dx), r1(q.g[1] + dy), ...q.g.slice(2)];
            for (const h of outHouses) if (!h.gone && pointInRing([h[0], h[1]], R)) h.gone = true;
            note(`${nameOf(q.n) || '地标'}往后挪`);
          }
          // (B152: a wall row's landmark halls stand behind the wall, as the panorama has them — 狮子林's 门厅 and 云林逸韵
          // behind its 5 m white wall on 园林路, their eaves at the wall's tiles: the part of one reaching nearer the
          // street than 1.1 m behind the pavement's back is cut off, the wall (SWEEP_FINDS' lowwall, 0.6 m in) in front
          // of it. Not a pagoda, nor a church (its front edge is counted, lmf). Too thin left, it goes.)
          if ((r.类 === '矮墙' || r.类 === '漏窗墙') && back == null) {
            const HALLS = [STYLE.TEMPLE, STYLE.GARDEN, STYLE.PAVILION, STYLE.MUSEUM, STYLE.CIVIC], cutW = F.w0 + 1.1;
            for (const q of outBuildings) {
              if (q.gone || ours.has(q) || q.tr || q === station || !HALLS.includes(q.s) || q.pg || q.lmf != null) continue;
              const Q = unflat(q.p);
              if (!(Q.some((pt) => pointInRing(pt, S)) || S.some((pt) => pointInRing(pt, Q)) || ringsOverlap(Q, S))) continue;
              const UW = Q.map((pt) => F.uw(...pt));
              const bu0 = Math.min(...UW.map(([u]) => u)), bu1 = Math.max(...UW.map(([u]) => u));
              if (Math.min(bu1, u1) - Math.max(bu0, u0) < 0.5 || Math.min(...UW.map(([, w]) => w)) >= cutW - 0.05) continue;
              const out = [];
              for (let i = 0; i < UW.length; i++) {
                const [ua, wa] = UW[i], [ub, wb] = UW[(i + 1) % UW.length];
                if (wa >= cutW) out.push(F.at(ua, wa));
                if ((wa >= cutW) !== (wb >= cutW)) { const t = (cutW - wa) / (wb - wa); out.push(F.at(ua + (ub - ua) * t, cutW)); }
              }
              if (out.length < 3 || Math.max(...UW.map(([, w]) => w)) - cutW < 2.5) { q.gone = true; note(`${nameOf(q.n) || '地标'}在墙线上，太薄不留`); continue; }
              q.p = out.flat().map(r2);
              if (q.g) { const o = orientedBox(out); q.g = [r1(o.cx), r1(o.cy), Math.round(o.ang * 1000) / 1000, r2(o.hl), r2(o.hw), ...q.g.slice(5)]; }
              note(`${nameOf(q.n) || '地标'}退到墙后`);
            }
          }
          if ((process.env.FRONTAGE_DEBUG ?? '').split(',').includes(`${road}:${r.line}`)) for (const q of outBuildings) if (!q.gone && ringsOverlap(S, unflat(q.p))) log(`[mini] ${road}:${r.line} 地上还有${JSON.stringify({ c: ringCentre(q.p).map(r1), s: q.s, h: q.h, civic: q.civic, lm: q.lm, n: q.n, tr: q.tr, ours: ours.has(q), keep: KEEP.has(q.s) })}`);
          if (r.类 === '巷口' || r.类 === '路口') {
            // A lane's mouth the compact map has no road for: a yard of its paving (stone or tiles, else concrete).
            // (A 路口 too, asphalt unless the 说明 has it paved: 马医科's lane south to 庆元坊, brick, which the compact map
            // has some metres off, D5.)
            const yard = rectRing(F, u0 + 0.05, u1 - 0.05, F.w0 - 0.2, F.w0 + 8), Y = unflat(yard);
            // (Along each way every half metre: a lane's end that just reaches into a yard a
            // metre deep had slipped between five points along a 12 m segment, 社坛巷 at 青州观前, E5.)
            const crossed = kept.some((q) => keyOf(q) !== road && !q.u && unflat(q.p).some((pt, i, P) => {
              if (i + 1 >= P.length) return false;
              const n = Math.max(4, Math.ceil(Math.hypot(P[i + 1][0] - pt[0], P[i + 1][1] - pt[1]) / 0.5));
              for (let k = 0; k <= n; k++) if (pointInRing([pt[0] + ((P[i + 1][0] - pt[0]) * k) / n, pt[1] + ((P[i + 1][1] - pt[1]) * k) / n], Y)) return true;
              return false;
            }));
            // (Nor a sliver of a mouth under a metre and a half that another street's carriageway runs along: 社坛巷's
            // own mouth at 青州观前 came out 0.3 m wide lying along the lane, its middle line just outside, E5.)
            const along = u1 - u0 < 1.5 && kept.some((q) => keyOf(q) !== road && !q.u && q.k <= 3 && Y.some((pt) => { for (let i = 0; i + 3 < q.p.length; i += 2) if (closestOnSegment(...pt, ...q.p.slice(i, i + 4))[2] < q.w / 2) return true; return false; }));
            if (!crossed && !along) {
              const pl = { p: signedArea(Y) > 0 ? yard : Y.reverse().flat(), ...(/石板|地砖|铺砖|石/.test(r.说明) ? { pv: 1 } : r.类 === '路口' ? { as: 1 } : {}) };
              plazas.push(pl);
              MOUTH_YARDS.add(pl);
              MOUTH_YARD_FRAME.set(pl, F);
              note(`${r.类}铺地`);
            }
            continue;
          }
          if (r.类 !== '楼') continue;
          // (A garden's hall whose back wall is the street front, 狮子林's 暗香疏影楼, 五松园, 指柏轩 on 潘儒巷 (全景 2017-05
          // h167, B152): from the street a white house wall under its eaves with small windows, two storeys of wall where the
          // table has two, not the garden's timber lattice; the garden side keeps its lattice.)
          // (Its ridge turned to the row's 朝向 where the hall is near square or the table says so; it then stands in the
          // row's way as a landmark does, civic, and a row it mostly covers builds nothing more.)
          // (Only where the row shows no door to it, 住家 or 围墙: a hall opening on the street, 评弹博物馆's on 中张家巷, is its
          // lattice front, gen 1.)
          const hallRings = [];
          if (/^白/.test(r.墙) && ['住家', '围墙'].includes(r.沿街)) {
            const cover = new Set();
            for (const q of outBuildings) {
              if (q.gone || q.s !== STYLE.GARDEN || q.tr) continue;
              const Q = unflat(q.p);
              let on = 0, of = 0;
              for (let u = u0; u <= u1; u += 0.5) { of++; if ([0.75, 2].some((w) => pointInRing(F.at(u, F.w0 + w), Q))) { on++; cover.add(u); } }
              if (!on || on < Math.min(of / 4, 6)) continue;
              q.wt = 1; q.ww = 1; q.civic = true;
              hallRings.push(Q);
              if (r.墙 === '白旧') q.od = 1; else if (r.墙 === '白新') q.nw = 1;
              if (r.沿街 === '围墙') q.bw = 1;
              const tall = r1(3.6 + 3 * (storeys - 1));
              if (q.h < tall) q.h = tall;
              if (q.g && r.屋顶 === '坡' && r.朝向) {
                const along = Math.abs(Math.cos(q.g[2] - F.ang)) > 0.7, want = r.朝向 === '檐口顺街';
                if (along !== want) q.g = [q.g[0], q.g[1], r3(q.g[2] + Math.PI / 2), q.g[4], q.g[3], ...q.g.slice(5)];
              }
              gardenFronts.push(`${cell}-${road}:${r.line} ${nameOf(q.n) || '园林厅堂'}`);
              note(`${nameOf(q.n) || '园林厅堂'}临街一面照表画白墙`);
            }
            if (cover.size >= (Math.floor((u1 - u0) / 0.5) + 1) * 0.6) { note('园林厅堂就是这行的楼'); continue; }
          }
          // (A row whose wall is a landmark's word, 黄 a temple's, 粉 a church's, 木 a garden hall's: that landmark is the row's
          // house; no plain white house is put up for it, B152.)
          if (['黄', '粉', '木'].includes(r.墙)) { note(`墙${r.墙}的行不另盖楼`); continue; }
          // (No room for a house before the water at all: none, B147.)
          if (r.类 === '楼' && wetBest - (front - F.w0) < WATER_MIN_HOUSE) { note('离水太近，不盖'); done.push(`${cell}-${road} 现实表第 ${r.line} 行离水最多只剩 ${Math.max(0, wetBest).toFixed(1)} m，不盖楼`); continue; }
          // (Squeezed under 1.5 m by the compact map, its house would stand in another table's shop doorway or before a
          // set-back house's front: nothing built. Its sliver had stood 0.2 m before 永定寺弄 东20's and 社坛巷 东11's only
          // shop slots and shut them, r9. frontage-check takes the row as squeezed out, m.squeezedOut.)
          if (u1 - u0 < 1.5) {
            const H = unflat(rectRing(F, u0, u1, front, front + depth)), other = (k) => !k.startsWith(`${cell}:${road}:`);
            const hit = [...shopDoors.filter((d) => other(d.key)), ...forecourts.filter((c) => other(c.key)).map((c) => ({ key: c.key, S: c.S }))].find((d) => ringsOverlap(H, d.S));
            if (hit) { note('挤没了不盖'); squeezedOut.push(`${cell}-${road}:${r.line}`); R9.squeezedSkip++; log(`[mini] ${cell}-${road} 第 ${r.line} 行缩小版只有 ${(u1 - u0).toFixed(1)} m，盖了会挡 ${hit.key} 的门，挤没了不盖`); continue; }
          }
          // The house: style and walls, what its front does, its height.
          // (玻璃: a glass curtain wall over a tiled walk-up's frame, b.gw; 因果巷's corner block, D5 spot-check 11-10.)
          // (石材米/石材灰/石材红, 金属板: a block clad all round, b.sc / b.mp, its storeys a mall's 4 m, B143.)
          const stone = { 石材米: 1, 石材灰: 2, 石材红: 3 }[r.墙], clad = !!stone || r.墙 === '金属板';
          const tiles = r.墙 === '瓷砖' || r.墙 === '玻璃' || clad;
          const extra = tiles ? { s: STYLE.MODERN, ti: 1, ...(r.墙 === '玻璃' ? { gw: 1 } : {}), ...(stone ? { sc: stone } : {}), ...(r.墙 === '金属板' ? { mp: 1 } : {}) } : r.墙 === '清水砖' ? { s: STYLE.TRADITIONAL, bk: 1, ww: 1 } : { s: STYLE.TRADITIONAL, wt: 1, ww: 1 };
          if (r.墙 === '白新') extra.nw = 1;
          // (Grey tiled pent eaves on its street fronts, 现实表 檐: ev, B144.)
          if (r.檐 && eaveBits(r.檐)) extra.ev = eaveBits(r.檐);
          if (r.墙 === '白旧') extra.od = 1;
          // (Bare cement render, and a street wall without doors or windows: B3 spot-check 11-10.)
          if (r.墙 === '水泥') { delete extra.wt; delete extra.ww; extra.cm = 1; }
          // (围墙 with the house 2 m or more back: the wall stands at the pavement, SWEEP_FINDS' lowwall below, and the house
          // behind shows its windows over it; 乔司空巷's walk-up behind a block wall, D5 spot-check 11-10.)
          if (r.沿街 === '围墙' && !(back >= 2)) extra.bw = 1;
          if (r.沿街 === '店开') { extra.so = 1; if (tiles) extra.op = 1; }
          else if (r.沿街 === '卷帘关') extra.cl = 1;
          else if (r.沿街 === '车库卷帘') { extra.cl = 1; extra.sh = 1; }
          // (空关 boarded up as a derelict old house, b.vc, only with old walls: the tables write 空关 for new 苏式 rows
          // nobody has moved into yet and empty glass shop floors too, 桃花桥路 东25, 大营弄 北10–14, whose windows the
          // bricked-up facade took away, B3 spot-check 11-10 evening. Those keep plain windows and no shop, ns.)
          else if (r.沿街 === '空关' && r.墙 === '白旧') extra.vc = 1;
          if (r.屋顶 === '平' && tiles) extra.fl = 1;
          const h = clad ? r1(4.5 + 4 * (storeys - 1) + hash01(r.line * 13 + t0) * 0.4 - 0.1) : r1(3.6 + 3 * (storeys - 1) + hash01(r.line * 13 + t0) * 0.4 - 0.1);
          // A long row of houses turned gable-on to the street is several houses.
          const len = u1 - u0, gableOn = r.朝向 === '山墙朝街' && r.屋顶 === '坡';
          // (Split by the house's own depth, not what the block leaves it: else a row cut to 3 m came out 2 m wide houses, too
          // narrow for a shop front.)
          // (The row in pieces where a road crosses its front or a house another row built first stands on it: a lane's
          // mouth the compact map has across it, a corner where the street the row runs to begins, sweep-plan 第 5 步. Each
          // free stretch of 2.5 m or more gets its houses.)
          // (Over the house's whole depth: a road can come in from behind, 前新街's end at 廖家巷.)
          const across = [0.5, 1.5, 2.5, depth / 2, depth - 0.5].map((w) => front + w);
          // (Other rows' houses: those whose box reaches the row's ground, once.)
          const ground = unflat(rectRing(F, u0 - 1, u1 + 1, front, front + depth + 1));
          const gx0 = Math.min(...ground.map((q) => q[0])), gx1 = Math.max(...ground.map((q) => q[0])), gy0 = Math.min(...ground.map((q) => q[1])), gy1 = Math.max(...ground.map((q) => q[1]));
          const othersHere = [...ours].filter((q) => { if (!q.tr || q.gone || q.tr === `${road}:${r.line}`) return false; const bb = boxOf(q); return bb[0] <= gx1 && bb[2] >= gx0 && bb[1] <= gy1 && bb[3] >= gy0; }).map((q) => Object.assign(unflat(q.p), { same: q.tc === cell && q.tr.startsWith(`${road}:`) }));
          // (A row of the same table's house reaching only 0.8 m or less in past one of the row's ends, at any depth — its
          // gable slanting in behind, the frames of two rows a few degrees apart: the row's end gives way to it, as before
          // B152, and the house keeps its depth. Cut shallower instead, 桃花坞大街 南49 came out 3.5 m (HEAD 7.1) and six
          // more under 4 m, B156 r8 → r9.)
          for (const Q of othersHere) {
            if (!Q.same) continue;
            let lo = Infinity, hi = -Infinity;
            for (let u = u0 - 1; u <= u1 + 1 + 1e-6; u += 0.1) if (across.some((w) => pointInRing(F.at(u, w), Q))) { lo = Math.min(lo, u); hi = Math.max(hi, u); }
            if (hi > u0 && hi <= u0 + 0.8 && lo < u1) Q.edge = true;
            else if (lo < u1 && lo >= u1 - 0.8 && hi > u0) Q.edge = true;
            if (Q.edge) R9.edgeYields++;
          }
          const blockedAt = (u) => across.some((w) => {
            const [x, y] = F.at(u, w);
            return [...fronts.near(x, y, 0)].some((sg) => nameOf(sg.r.n) !== road && closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.reach);
          }) || across.some((w) => onTableBridge(...F.at(u, w)))
            // (A row of the same table's house only where it stands in the house's first 2.5 m: one deeper behind leaves the
            // row whole and the fit below makes the house shallower, down to 2 m, to keep off it. Where the compact map
            // squeezes 敬文里's corner, 南36's house 7 m behind 西50's front cut 西50 to 45% of its row, B152. Other tables'
            // houses over the whole depth as before: let through, corner houses ran on over the cross street's rows, gen 3.)
            || othersHere.some((Q) => across.some((w) => (!Q.same || Q.edge || w <= front + 2.5) && pointInRing(F.at(u, w), Q)))
            // (And the garden halls standing on the row above: its houses fill the gaps between them, 潘儒巷 31, gen 1.)
            || hallRings.some((Q) => across.some((w) => pointInRing(F.at(u, w), Q)));
          const pieces = [];
          {
            let at = null;
            for (let u = u0; u <= u1 + 1e-6; u += 0.25) {
              const free = u < u1 - 1e-6 && !blockedAt(u);
              if (free && at == null) at = u;
              if (!free && at != null) { if (u - at >= 2.5 || (at <= u0 + 1e-6 && u >= u1 - 1e-6)) pieces.push([at, Math.min(u, u1)]); at = null; }
            }
            // (A free stretch running on to the row's end: the quarter-metre steps can stop short of u1 and never close it.
            // 沙皮巷 北7's 10 m east of 桑叶弄's corner house went unbuilt, D4.)
            if (at != null && (u1 - at >= 2.5 || at <= u0 + 1e-6)) pieces.push([at, u1]);
            if (!pieces.length && !blockedAt((u0 + u1) / 2)) pieces.push([u0, u1]);
          }
          const parts = [];
          for (const [p0, p1] of pieces) {
            const L = p1 - p0, n = gableOn && L > fullDepth * 1.15 ? Math.round(L / (fullDepth * 0.85)) : 1;
            for (let k = 0; k < n; k++) parts.push([p0 + (L * k) / n + 0.02, p0 + (L * (k + 1)) / n - 0.02]);
          }
          // (FRONTAGE_DEBUG=<road>:<line>[,…]: how those rows were cut and laid out.)
          const debugRow = (process.env.FRONTAGE_DEBUG ?? '').split(',').includes(`${road}:${r.line}`);
          // (Nothing free: the whole row anyway, unless another table's corner house stands on it, which frontage-check then
          // takes for the row's house; built over it, the two overlapped and neither kept its shop front, D5 观前街 at
          // 施相公弄, 磨坊里 at 景德路.)
          if (!parts.length) {
            // (A free strip under 2.5 m but 1.8 m or more at an end of the row where the row before or after's own house
            // stands, the rest of the row another table's corner house: the strip is this row's house, between the two —
            // left to the corner house, a 2 m gap stood open between it and the next row's house, 西北街 北34 by 公管弄,
            // B156 r8. Not under 1.8 m: 干将西路 北18's 1.3 m strip was not built and the row lost «转角楼占了», gen 1.)
            const runs = [];
            { let at = null; for (let u = u0; u <= u1 + 1e-6; u += 0.25) { const free = u < u1 - 1e-6 && !blockedAt(u); if (free && at == null) at = u; if (!free && at != null) { runs.push([at, Math.min(u, u1)]); at = null; } } if (at != null) runs.push([at, u1]); }
            const neighbourAt = (u) => [...ours].some((q) => q.tr && q.tr !== `${road}:${r.line}` && q.tr.startsWith(`${road}:`) && q.tc === cell && !q.gone && pointInRing(F.at(u, front + 1), unflat(q.p)));
            const strip = runs.find(([a, b]) => b - a >= 1.8 && ((a <= u0 + 0.3 && neighbourAt(u0 - 0.4)) || (b >= u1 - 0.3 && neighbourAt(u1 + 0.4))));
            if (strip) { parts.push([strip[0] + 0.02, strip[1] - 0.02]); log(`[mini] ${road}:${r.line} 转角楼和邻行的楼之间 ${(strip[1] - strip[0]).toFixed(1)} m 窄条盖这行的楼（B156 r8）`); }
          }
          if (!parts.length) {
            // (Over the row's middle, where frontage-check looks for it — the row's length less 1.5 m or a quarter at each
            // end: a corner house only touching an end of 落瓜桥下塘 西19 was taken for its house, and the check found none, E5.)
            // (And in its first metre and a half: one standing behind left it for the check to find none.)
            // (lib/frontageTable.mjs cornerHousesOn: frontage-check asks the same of a row with no house of its own, B150.)
            if (cornerHousesOn(F, u0, u1, front, [...ours].filter((q) => q.tr && (!q.tr.startsWith(`${road}:`) || q.tc !== cell)).map((q) => q.p)).length) { note('转角楼占了'); cornerTaken.push(`${cell}-${road}:${r.line}`); if (debugRow) log(`[mini] ${road}:${r.line} 别的表的转角楼占了`); continue; }
            parts.push([u0 + 0.02, u1 - 0.02]);
          }
          if (debugRow) for (let u = u0; u <= u1; u += 2) log(`[mini] ${road}:${r.line} u ${u.toFixed(1)} front ${front.toFixed(1)} depth ${depth.toFixed(1)}：${across.map((w) => { const [x, y] = F.at(u, w); const rd = [...fronts.near(x, y, 0)].find((sg) => nameOf(sg.r.n) !== road && closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.reach); return rd ? `路${nameOf(rd.r.n) || '无名'}` : onTableBridge(x, y) ? '桥' : othersHere.some((Q) => pointInRing([x, y], Q)) ? '楼' : '.'; }).join('')}`);
          if (debugRow) log(`[mini] ${road}:${r.line} u ${u0.toFixed(1)}..${u1.toFixed(1)} 段 ${JSON.stringify(pieces.map((q) => q.map((v) => +v.toFixed(1))))} 份 ${parts.length}；挡的：${[...ours].filter((q) => q.tr && q.tr !== `${road}:${r.line}` && across.some((w) => { for (let u = u0; u <= u1; u += 1) if (pointInRing(F.at(u, w), unflat(q.p))) return true; return false; })).map((q) => `${q.tr}${q.gone ? '(gone)' : ''}`).join(' ')}`);
          // (Off the stretches where the water comes so near behind the pavement that no house fits — a canal slanting in
          // over more of the row than the end cuts below take off: 悬桥巷 南60's 6 m, 北仓街 东11's 9 m, B147.)
          const dryNeed = front - F.w0 + Math.min(2, depth);
          const dryParts = !wetProf.some((q) => q[1] < dryNeed) ? parts : parts.flatMap(([a, b]) => {
            const out = [], half = wetProf.length > 1 ? (wetProf[1][0] - wetProf[0][0]) / 2 : 0;
            let start = null;
            for (const [u, room] of wetProf) {
              if (u < a - half || u > b + half) continue;
              if (room >= dryNeed) { if (start == null) start = Math.max(a, u - half); }
              else if (start != null) { out.push([start, Math.min(b, u - half)]); start = null; }
            }
            if (start != null) out.push([start, b]);
            return out.filter(([p, q]) => q - p >= 1.5);
          });
          if (debugRow && dryParts !== parts) log(`[mini] ${road}:${r.line} 离水够的段 ${JSON.stringify(dryParts.map((q) => q.map((v) => +v.toFixed(1))))}`);
          // (A row cut into pieces whose house in one of them comes out under 2.5 m — a road's corner or the tries' end cuts
          // leaving a sliver — while the others already cover more than half the row: the sliver is not built. Too short for
          // a shop front or a door, it stood as a blank box in a row of shops: 干将东路 北11's 1.6 m beside its 4.4 m shop by
          // 临顿路's corner, «没有开着的店», B149. Not at a row end another row's house meets there (frontage-check's 相接).
          // Held back until the row is laid out, and built after all where the rest comes out short.)
          const partLen = dryParts.reduce((s0, [p, q]) => s0 + q - p, 0), frags = [];
          let builtLen = 0;
          const uOf = (t) => F.uw(...warp(...real.realPoint(axis, side, t)))[0];
          const meetsAt = (u) => {
            const t = Math.abs(uOf(t0) - u) < Math.abs(uOf(t1) - u) ? t0 : t1;
            return rows.some((x) => x !== r && x.侧 === r.侧 && x.类 === '楼' && [+x.x从, +x.x到].some((v) => Math.abs(v - t) <= 0.5));
          };
          const putUp = (o) => {
            outBuildings.push(o);
            ours.add(o);
            if (!byRow.has(`${cell}:${o.tr}`)) byRow.set(`${cell}:${o.tr}`, []);
            byRow.get(`${cell}:${o.tr}`).push(o);
            note('楼');
          };
          for (const [a0, b0] of dryParts) {
            let o = null, oLen = 0, oStep = 0;
            // Off any other street at its ends or back: its back first, then its ends, a little at a time.
            const tries = [];
            // (Down to half its length: 廖家巷 crosses the east end of the row west of its mouth on the compact map.)
            // (One end before both, a little at a time: 观前街's 7 m row the compact map squeezes to 2.8 m had lost 0.3 m at
            // each end for a neighbour's corner and come out under the 2.5 m a shop front wants, D5.)
            // (Each end by its own amount, the least cut in all first: 观前街 南36 had to lose 3 m at its west end for 南35's
            // corner and lost 3 m at the east too, where 1 m did, and a 3 m gap opened between the two, D5 spot-check 11-10
            // evening.)
            const E = [0, 0.1, 0.2, 0.3, 0.6, 1, 1.5, 2, 3, 4, 5];
            const cuts = E.flatMap((ea) => E.map((eb) => [ea, eb])).sort((p, q) => p[0] + p[1] - (q[0] + q[1]) || Math.min(...p) - Math.min(...q));
            // (Down to 2.5 m, a shop front's, where that is 40% of it or more: 碧凤坊 南36's 36 m squeezed to 5.8 m, half of it
            // under 碧凤坊一弄's pavement, E5.)
            const triesFor = (A0, B0) => {
              const keepAt = Math.max(0.3, Math.min(0.5 * (B0 - A0), Math.max(2.5, 0.4 * (B0 - A0))));
              tries.length = 0;
              for (const [ea, eb] of cuts) if (B0 - eb - (A0 + ea) >= keepAt) tries.push([A0 + ea, B0 - eb]);
            };
            triesFor(a0, b0);
            // (Then a metre further back at a time, up to the 4 m frontage-check allows: 廖家巷's west side behind the old lane
            // of its name, sweep-plan 第 5 步.)
            const fit = (preferWide = false, floorOnly = false) => {
              // (Only the civic and landmark houses whose outline's box comes near what the tries can cover, once per
              // fit: tested against all of the town's every try, a row that fits nowhere took minutes, and the shop
              // rows' borrowing below fits again several times.)
              let lo = Infinity, hi = -Infinity;
              for (const [a, b] of tries) { lo = Math.min(lo, a); hi = Math.max(hi, b); }
              const box = unflat(rectRing(F, lo, hi, front, front + 4 + depth));
              const bx0 = Math.min(...box.map((q) => q[0])) - 1, bx1 = Math.max(...box.map((q) => q[0])) + 1, by0 = Math.min(...box.map((q) => q[1])) - 1, by1 = Math.max(...box.map((q) => q[1])) + 1;
              const near = outBuildings.filter((q) => {
                if (q.gone || !(q.civic || q.lm)) return false;
                const bb = boxOf(q);
                return bb[0] <= bx1 && bb[2] >= bx0 && bb[1] <= by1 && bb[3] >= by0;
              }).map((q) => unflat(q.p));
              // (preferWide, a shop row whose first fit came out under a shop front's 2.5 m: the tries leaving 2.6 m first, up
              // to a metre back, then the rest; at the pavement's back cut to 2.4 m it had no shop front, 落瓜桥下塘 西28, E4.)
              const order = [0, 1, 2, 3, 4].flatMap((k) => tries.map(([a, b]) => [a, b, k]));
              const wide = (t) => t[1] - t[0] >= 2.6 && t[2] <= 1;
              if (preferWide) order.sort((p, q) => wide(q) - wide(p));
              // (Other rows' forecourts near, B147: kept off first, then, where nothing fits, as before.)
              const courtsNear = forecourts.filter((c) => c.key !== `${cell}:${road}:${r.line}` && c.box[0] <= bx1 && c.box[2] >= bx0 && c.box[1] <= by1 && c.box[3] >= by0);
              const courts = courtsNear.map((c) => c.Q), steps = courtsNear.filter((c) => c.key.startsWith(`${cell}:${road}:`)).map((c) => c.S);
              // (Off the forecourts and doorsteps; then off the doorsteps only; then as before, B152. Then the floor, B156.)
              const stepMode = (m) => m === true || m === 'steps';
              const lo2 = Math.min(2, depth);
              const modes = courts.length && forecourtsOn ? (steps.length ? [true, 'steps', false] : [true, false]) : [false];
              /** The first try that fits, by mode, then the order, then depth from the deepest: { o, a, b, step, d, mode },
               * or null; nothing recorded (fit runs several times a row). `keep(a, b, step)`: which tries may be used. */
              const search = (list, keep = null) => {
                for (const [offCourts, loD] of list) {
                  for (const [a, b, step] of order) {
                    if (keep && !keep(a, b, step)) continue;
                    for (let d = floorOnly ? lo2 : depth; d >= loD - 1e-9; d -= 0.5) {
                      // (Not stepped back into the water, under this try's own stretch of the row: a canal slanting in at one end keeps
                      // the house off that end, B147.)
                      if (front + step + d > F.w0 + roomOver(wetProf, a, b) + 0.01) continue;
                      const p = rectRing(F, a, b, front + step, front + step + d);
                      if (intrusion(p).d > STREET_TOL || ringOnBridge(p)) continue;
                      const R = unflat(p);
                      // (By edges crossing too: 平安坊's deep corner house lay across 观前街's shallow row like a plus, D5.)
                      if (near.some((Q) => ringsOverlap(R, Q))) continue;
                      if ((offCourts === true || offCourts === 'courts') && courts.some((Q) => ringsOverlap(R, Q))) continue;
                      if (stepMode(offCourts) && steps.some((Q) => ringsOverlap(R, Q))) continue;
                      return { p, a, b, step, d, mode: offCourts };
                    }
                  }
                }
                return null;
              };
              let got = search(modes.map((m) => [m, lo2]));
              // (The old order first; only where it leaves a house deeper than 4 m by right under min(depth, 4), the floor:
              // off the forecourts (and the doorsteps, or not), no deeper than 4 m, never further back nor longer than the old
              // try — the doorstep of 人民路 西31, the street bending between the two frames, had cut 西32's ten-storey house
              // to a 2.4 m slice and the fire spread over it (fire-spread (-182,25)); 桃花坞大街 19 and 48, 西北街 13 the same.
              // B156's first STEPS_FLOOR had tried the floor before the old order and over 'steps' too, and moved houses
              // the old order had placed well onto other rows' ground (R7); the floor now only deepens in place. STEPS_FLOOR=0
              // turns it off.)
              const want = Math.min(depth, STEPS_FLOOR);
              if (STEPS_FLOOR && got && !floorOnly && depth > STEPS_FLOOR && got.d < want - 1e-6 && courts.length && forecourtsOn) {
                const old = got;
                // (As long as the old one, within half a metre: deepened by giving up its frontage, F6 无名30 北9 came out
                // 4 m square on a 8.7 m row, gen 1 r8.)
                const alt = search([[true, want], ['courts', want]], (a, b, step) => a >= old.a - 1e-6 && b <= old.b + 1e-6 && b - a >= old.b - old.a - 0.5 && step <= old.step + 1e-6);
                if (debugRow) log(`[mini] ${road}:${r.line} 保底：旧 ${old.mode} 深 ${old.d.toFixed(1)} 退 ${old.step} 长 ${(old.b - old.a).toFixed(1)}，保底 ${alt ? `${alt.mode} 深 ${alt.d.toFixed(1)} 退 ${alt.step} 长 ${(alt.b - alt.a).toFixed(1)}` : '没有'}`);
                if (alt) {
                  got = alt;
                  // (The doorsteps it now stands on: the rows whose steps give way, logged as standing on their forecourt.)
                  const R = unflat(alt.p), on = courtsNear.filter((c) => c.key !== `${cell}:${road}:${r.line}` && ringsOverlap(R, c.S)).map((c) => c.key);
                  stepsFloored.push(`${cell}-${road}:${r.line}(${old.d.toFixed(1)}→${alt.d.toFixed(1)} m)`);
                  if (on.length) onCourts.push(`${cell}:${road}:${r.line}→${on.join('/')}（门前，B156）`);
                }
              }
              if (!got) return;
              const { p, a, b, step, d, mode: offCourts } = got;
              // (tr: which table's row built it, so frontage-check knows a corner house another table put there.)
              o = { p, h, civic: true, ...extra, tr: `${road}:${r.line}`, tc: cell };
              oLen = b - a;
              oStep = step;
              if (!extra.so) o.ns = 1;
              if (r.屋顶 === '坡') {
                const [cx, cy] = F.at((a + b) / 2, front + step + d / 2), hu = (b - a) / 2, hw = d / 2;
                const along = r.朝向 === '檐口顺街' || (r.朝向 !== '山墙朝街' && hu >= hw);
                // (A 仿古 roof on top with its corners swept up, the 说明's 「顶上…翘角 / 起翘」: hip-and-gable with the
                // flicks, which show from the street where a low gable roof on a tall block hides behind its eaves;
                // 景德路's five-storey block, 乔司空巷's corner, D5 spot-check 11-10.)
                const kind = /顶上[^，；。]*(翘角|起翘)/.test(r.说明) && r.朝向 !== '山墙朝街' ? ROOF.HIP_GABLE : ROOF.GABLE;
                o.g = along ? [r1(cx), r1(cy), r3(F.ang), r2(hu), r2(hw), kind] : [r1(cx), r1(cy), r3(F.ang + Math.PI / 2), r2(hw), r2(hu), kind];
              }
              if (offCourts !== true && offCourts !== 'courts' && courts.length) {
                forecourtYields++;
                const R = unflat(o.p), on = forecourts.filter((c) => c.key !== `${cell}:${road}:${r.line}` && ringsOverlap(R, c.Q)).map((c) => c.key);
                if (on.length) onCourts.push(`${cell}:${road}:${r.line}→${on.join('/')}`);
              }
            };
            fit();
            if (extra.so && o && oLen < 2.48) { const had = { o, oLen, oStep }; o = null; fit(true); if (!o || oLen < 2.48) ({ o, oLen, oStep } = had); }
            if (o && oLen < 2.5 && dryParts.length > 1 && partLen - (b0 - a0) >= 0.55 * partLen && !(a0 - u0 < 0.5 && meetsAt(u0)) && !(u1 - b0 < 0.5 && meetsAt(u1))) {
              frags.push(o);
              if (debugRow) log(`[mini] ${road}:${r.line} 碎段 ${a0.toFixed(1)}..${b0.toFixed(1)} 楼长 ${oLen.toFixed(1)}，先不盖`);
              continue;
            }
            // (Another table's house over the end of this row's ground — a long house of the cross street reaching into
            // this street's first row where the compact map squeezes the corner — gives up its end, half a metre at a
            // time up to 4 m and never under 60% of its length, so this row's house fits: 大成坊 西12's one-storey corner
            // shops and 乔司空巷 北 27..-31's walled walk-up behind them, E5.)
            // (And where the house came out under the 2.5 m a shop front wants, in a row the panorama has shops open in:
            // 颜家巷 北8 by 宫巷 西24's corner house, 北22 by 落瓜桥下塘's.)
            const squeezed = () => !o || (extra.so && oLen < 2.5 && b0 - a0 >= 2.5);
            if (squeezed()) {
              const R0 = unflat(rectRing(F, a0, b0, front, front + 2)), had = { o, oLen, oStep };
              for (const q of outBuildings) {
                if (!squeezed() || q.gone || !ours.has(q) || !q.tr || q.tr.startsWith(`${road}:`) || q.p.length !== 8 || !ringsOverlap(R0, unflat(q.p))) continue;
                const P = unflat(q.p), was = { p: q.p, g: q.g };
                const L = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]), ux = (P[1][0] - P[0][0]) / L, uy = (P[1][1] - P[0][1]) / L;
                const [mx, my] = F.at((a0 + b0) / 2, front + 1), atB = (mx - P[0][0]) * ux + (my - P[0][1]) * uy > L / 2;
                // (Its back first, where the end it would give up stands wall to wall with the next house of its own table:
                // 凤凰街 西19 gave up its south end, 2 m, against 西18, where 甫桥下塘 22 wanted only a metre of 19's back,
                // F6, r11 diag B. Never under 4 m deep. q.p is rectRing's order here: 0, 1 the front, 2, 3 the back.)
                const endPts = atB ? [P[1], P[2]] : [P[0], P[3]], street0 = q.tr.split(':')[0];
                const meets = outBuildings.some((o2) => o2 !== q && !o2.gone && o2.tr && o2.tc === q.tc && o2.tr.split(':')[0] === street0
                  && unflat(o2.p).some((pt, k, Q) => endPts.some(([ex, ey]) => closestOnSegment(ex, ey, ...pt, ...Q[(k + 1) % Q.length])[2] < 0.5)));
                if (meets) {
                  const fx = (P[0][0] + P[1][0]) / 2, fy = (P[0][1] + P[1][1]) / 2, bx = (P[2][0] + P[3][0]) / 2, by = (P[2][1] + P[3][1]) / 2;
                  const D = Math.hypot(fx - bx, fy - by), nx = (fx - bx) / D, ny = (fy - by) / D;
                  for (const c of [0.5, 1, 1.5, 2, 2.5, 3]) {
                    if (D - c < 4) break;
                    q.p = P.flatMap(([x, y], k) => (k === 2 || k === 3 ? [r2(x + c * nx), r2(y + c * ny)] : [x, y]));
                    if (was.g) {
                      const g = was.g.slice(), al = Math.abs(Math.cos(g[2]) * ux + Math.sin(g[2]) * uy) > 0.7;
                      g[0] = r1(g[0] + (c * nx) / 2); g[1] = r1(g[1] + (c * ny) / 2);
                      if (al) g[4] = r2(g[4] - c / 2); else g[3] = r2(g[3] - c / 2);
                      q.g = g;
                    }
                    o = null;
                    fit();
                    if (!squeezed()) { note('别的表的楼让出后身'); log(`[mini] ${road}:${r.line} ${q.tr} 让出后身 ${c} m`); break; }
                  }
                  if (!squeezed()) continue;
                  q.p = was.p; if (was.g) q.g = was.g; else delete q.g; o = had.o; oLen = had.oLen; oStep = had.oStep;
                }
                for (const c of [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]) {
                  if (L - c < Math.max(3, 0.6 * L)) break;
                  const moves = atB ? [1, 2] : [0, 3], sg = atB ? -1 : 1;
                  q.p = P.flatMap(([x, y], k) => (moves.includes(k) ? [r2(x + sg * c * ux), r2(y + sg * c * uy)] : [x, y]));
                  if (was.g) {
                    const g = was.g.slice(), al = Math.abs(Math.cos(g[2]) * ux + Math.sin(g[2]) * uy) > 0.7;
                    g[0] = r1(g[0] + (sg * c * ux) / 2); g[1] = r1(g[1] + (sg * c * uy) / 2);
                    if (al) g[3] = r2(g[3] - c / 2); else g[4] = r2(g[4] - c / 2);
                    q.g = g;
                  }
                  o = null;
                  fit();
                  if (!squeezed()) { note('别的表的楼让出一头'); log(`[mini] ${road}:${r.line} ${q.tr} 让出 ${c} m`); break; }
                }
                if (squeezed()) { q.p = was.p; if (was.g) q.g = was.g; else delete q.g; o = had.o; oLen = had.oLen; oStep = had.oStep; }
              }
            }
            // (A shop row the compact map squeezes whole under the 2.5 m a shop front wants takes what it lacks from the
            // ground of the row wall to wall with it at one end, not built yet and with room to spare there (3 m left,
            // a shop's 2.6), which then builds on what is left: 落瓜桥下塘 西13's 12 m of hair salon and studio came out
            // 1.8 m between 西12 and 西14, the hotel's 20 m closed wall, E5.)
            // (Or its stretch is 2.5 m or a little over and the house comes out under it, its ends kept off its neighbours:
            // 史家巷 南66's 永乐宾馆 had 2.6 m and stood 2.45 m wide, no shop front, E4.)
            if (extra.so && parts.length === 1 && b0 - a0 < 3 && (!o || oLen < 2.5)) {
              const had = { o, oLen, oStep };
              for (const t of [t0, t1]) {
                if (o && oLen >= 2.5) break;
                const q = rows.find((x) => x !== r && x.侧 === r.侧 && x.类 === '楼' && [+x.x从, +x.x到].some((v) => Math.abs(v - t) <= 0.5) && Math.abs((+x.退后m || 0) - (back ?? 0)) < 2);
                if (!q || byRow.has(`${cell}:${road}:${q.line}`)) continue;
                const far = [+q.x从, +q.x到].find((v) => Math.abs(v - t) > 0.5);
                const ut = F.uw(...warp(...real.realPoint(axis, side, t)))[0], uf = F.uw(...warp(...real.realPoint(axis, side, far)))[0];
                const hi = Math.abs(ut - u1) < Math.abs(ut - u0);
                if (Math.sign(uf - ut) !== (hi ? 1 : -1)) continue;
                const spare = Math.abs(uf - ut) - (q.沿街 === '店开' ? 2.6 : 3);
                if (debugRow) log(`[mini] ${road}:${r.line} 借地 第 ${q.line} 行 ut ${ut.toFixed(1)} uf ${uf.toFixed(1)} 余 ${spare.toFixed(1)} 端 ${hi ? 'u1' : 'u0'}`);
                const e0 = Math.max(0.25, 2.6 - (b0 - a0));
                for (let e = e0; e <= Math.min(spare, e0 + 1.5) + 1e-6; e += 0.25) {
                  o = null;
                  triesFor(hi ? a0 : a0 - e, hi ? b0 + e : b0);
                  fit();
                  if (debugRow) log(`[mini] ${road}:${r.line} 借 ${e.toFixed(2)}：${o ? `${oLen.toFixed(2)} 退 ${oStep}` : '放不下'} 压路 ${intrusion(rectRing(F, hi ? a0 : a0 - e, hi ? b0 + e : b0, front, front + 2)).d.toFixed(2)}`);
                  if (o && oLen >= 2.5) { note('挤小的店往邻栋借地'); if (debugRow) log(`[mini] ${road}:${r.line} 往第 ${q.line} 行借 ${e.toFixed(2)} m`); break; }
                }
              }
              if (!o || oLen < 2.5) ({ o, oLen, oStep } = had);
            }
            // (Half a metre at a time from the depth the block allows never comes to the 2 m floor the dry stretches were cut
            // for, unless that depth is 2 m and a whole number of half metres: 悬桥巷 南50, two storeys 5 m back with the canal
            // 4 m behind the pavement, its setback shrunk to 1.7 m and its depth to 2.3, found no try with 2.3 m before the
            // water and stood nowhere, «楼放不下（压路 0.0 m）», B147 → B149. The floor last, where nothing else, other tables' houses giving up an end included, fitted.)
            if (!o && depth > 2 && Math.abs((depth - 2) / 0.5 - Math.round((depth - 2) / 0.5)) > 1e-6) { o = null; triesFor(a0, b0); fit(false, true); if (o) { note('只盖得下最浅'); if (debugRow) log(`[mini] ${road}:${r.line} 只盖得下 2 m 深`); } }
            if (!o && debugRow) log(`[mini] ${road}:${r.line} 放不下 front ${front.toFixed(1)} depth ${depth.toFixed(1)} 全长 d2 ${JSON.stringify(rectRing(F, a0, b0, front, front + 2))} 压路 ${intrusion(rectRing(F, a0, b0, front, front + 2)).d.toFixed(2)}（${nameOf(intrusion(rectRing(F, a0, b0, front, front + 2)).r?.n)}） 段上 ${[0, 0.25, 0.5, 0.75, 1].map((k) => +blockedAt(a0 + (b0 - a0) * k)).join('')}`);
            if (!o) { const p = rectRing(F, a0, b0, front, front + 3), R = unflat(p); done.push(`${road}现实表第 ${r.line} 行 ${r.x从}..${r.x到} 楼放不下（压路 ${intrusion(p).d.toFixed(1)} m，碰 ${outBuildings.filter((q) => !q.gone && (q.civic || q.lm) && (unflat(q.p).some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, unflat(q.p))))).map((q) => `${ringCentre(q.p).map((v) => v.toFixed(0))}/${q.s}/${q.h}`).join(' ')}）`); note('放不下'); continue; }
            if (debugRow) log(`[mini] ${road}:${r.line} 盖在 ${a0.toFixed(1)}..${b0.toFixed(1)}：${JSON.stringify(o.p)}`);
            // (A row the compact map leaves no free stretch for (no piece of 2.5 m) whose house comes out a sliver under
            // 1.5 m along the street: not built. It told nothing, and stood in the doorway of the corner shop another
            // table built: 宫巷 西12's 1.1 m sliver 3 m back in front of 珍珠弄 南29's 果唯伊, E5. frontage-check has such
            // a row for a person to look at, 除去别的路只剩不到 2.5 m.)
            if (!pieces.length && oLen < 1.5 && oStep >= 1) { note('挤没'); if (debugRow) log(`[mini] ${road}:${r.line} 只剩 ${oLen.toFixed(1)} m，不盖`); continue; }
            putUp(o);
            builtLen += oLen;
          }
          if (frags.length) {
            const len0 = (o) => { const P = unflat(o.p); return Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]); };
            // (Not where the rest covers under 70% of the row and every sliver is 2 m or more: the row then came out short,
            // «占满», and a 2–2.5 m house still has a door. 无名34 西11's 7.6 m of 16.4 by 住院楼's corner, its 2.5 m piece
            // left out, R6, B153. FRAG_KEEP=0 leaves it out.)
            const keepFrags = process.env.FRAG_KEEP !== '0' && builtLen < 0.7 * (u1 - u0) && frags.every((o) => len0(o) >= 2);
            if (keepFrags) { note('碎段照盖（余下不到七成）'); fragKept.push(`${cell}-${road}:${r.line}(${frags.map((o) => len0(o).toFixed(1)).join('/')} m)`); for (const o of frags) putUp(o); }
            else if (builtLen >= 0.55 * partLen) { note('碎段不盖'); fragRows.push(`${cell}-${road}:${r.line}(${frags.map((o) => len0(o).toFixed(1)).join('/')} m)`); }
            else for (const o of frags) putUp(o);
          }
          joinAtBend(row, rows, cell, road, debugRow, note);
        }
        done.push(`${cell}-${road} 现实表 ${rows.length} 行：${Object.entries(tally).map(([k, v]) => `${k} ${v}`).join('，')}`);
      }
      // 丁2c ① (ISSUES B170): the parts the rows' clearing kept (D2_CANDS, above) come back now that every table's house
      // is up, only where one stands on no house (a table's or any other: a landmark the rows moved back) and before no
      // street face of a table's house: 2 m out from any wall of one 2 m or more along with a way roughly along it on its
      // outer side within 32 m (streetscape's reading of a front, MAX_OPEN_GAP). 2b's had stood 0.3–1.6 m before 21
      // faces of table houses, which then lost their doors and shops (景德路:9, 观前街:30). A 填空屋 3 m across and
      // 12 m² at least (TRIM_ACROSS_HOUSE, TRIM_HOUSE_M2). Their own points 0.1 m in from their walls are tried, every
      // quarter metre, so a wall shared with a neighbour isn't a hit.
      {
        const t0 = performance.now(), RV = { b: 0, h: 0, 压楼: 0, 挡表楼临街面: 0, 屋太小: 0, strips: 0 };
        const G = 10, grid = new Map();
        const boxOf2 = (R) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of R) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return [x0, y0, x1, y1]; };
        const put = (R, v) => { const [x0, y0, x1, y1] = boxOf2(R); v.R = R; v.bb = [x0, y0, x1, y1]; for (let gx = Math.floor(x0 / G); gx <= Math.floor(x1 / G); gx++) for (let gy = Math.floor(y0 / G); gy <= Math.floor(y1 / G); gy++) { const k = gx + ',' + gy; (grid.get(k) ?? grid.set(k, []).get(k)).push(v); } };
        for (const o of outBuildings) if (!o.gone) put(unflat(o.p), { what: '压楼' });
        const segs = new BoxGrid(40);
        for (const w of kept) {
          if (w.u) continue;
          for (let j = 0; j + 3 < w.p.length; j += 2) { const [ax, ay, bx, by] = w.p.slice(j, j + 4), pad = w.w / 2 + 32; segs.add(Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad, { ax, ay, bx, by, half: w.w / 2 }); }
        }
        for (const o of outBuildings) {
          if (!o.tr || o.gone) continue;
          const R = unflat(o.p);
          for (let i = 0; i < R.length; i++) {
            const [ax, ay] = R[i], [bx, by] = R[(i + 1) % R.length], len = Math.hypot(bx - ax, by - ay);
            if (len < 2) continue;
            const dx = (bx - ax) / len, dy = (by - ay) / len, mx = (ax + bx) / 2, my = (ay + by) / 2;
            let nx = dy, ny = -dx;
            if (pointInRing([mx + nx * 0.05, my + ny * 0.05], R)) { nx = -nx; ny = -ny; }
            let face = false;
            for (const g of segs.near(mx, my, 0)) {
              const [cx, cy, d] = closestOnSegment(mx, my, g.ax, g.ay, g.bx, g.by);
              if (d - g.half > 32 || (cx - mx) * nx + (cy - my) * ny <= 0.3) continue;
              const sl = Math.hypot(g.bx - g.ax, g.by - g.ay) || 1;
              if (Math.abs(((g.bx - g.ax) * dx + (g.by - g.ay) * dy) / sl) < 0.7) continue;
              face = true;
              break;
            }
            if (!face) continue;
            put([[ax, ay], [bx, by], [bx + 2 * nx, by + 2 * ny], [ax + 2 * nx, ay + 2 * ny]], { what: '挡表楼临街面' });
            RV.strips++;
          }
        }
        const segIn = (x, y, R) => { let d = Infinity; for (let i = 0; i < R.length; i++) d = Math.min(d, closestOnSegment(x, y, ...R[i], ...R[(i + 1) % R.length])[2]); return d; };
        const blocked = (Q) => {
          const [x0, y0, x1, y1] = boxOf2(Q), near = new Set();
          for (let gx = Math.floor(x0 / G); gx <= Math.floor(x1 / G); gx++) for (let gy = Math.floor(y0 / G); gy <= Math.floor(y1 / G); gy++) for (const v of grid.get(gx + ',' + gy) ?? []) if (!(v.bb[2] < x0 || v.bb[0] > x1 || v.bb[3] < y0 || v.bb[1] > y1)) near.add(v);
          if (!near.size) return null;
          for (let x = x0 + 0.125; x < x1; x += 0.25) for (let y = y0 + 0.125; y < y1; y += 0.25) {
            if (!pointInRing([x, y], Q) || segIn(x, y, Q) < 0.1) continue;
            for (const v of near) if (pointInRing([x, y], v.R)) return v.what;
          }
          return null;
        };
        for (const q of D2_CANDS.b) {
          const Q = unflat(q.p), why = blocked(Q);
          if (why) { RV[why]++; continue; }
          delete q.gone;
          q.d2cut = 1;
          put(Q, { what: '压楼' });
          RV.b++;
        }
        for (const h of D2_CANDS.h) {
          if (2 * Math.min(h[3], h[4]) < TRIM_ACROSS_HOUSE || 4 * h[3] * h[4] < TRIM_HOUSE_M2) { RV.屋太小++; continue; }
          const Q = unflat(boxRing(h[0], h[1], h[2], h[3], h[4])), why = blocked(Q);
          if (why) { RV[why]++; continue; }
          delete h.gone;
          h.d2cut = 1;
          RV.h++;
        }
        log(`[mini] 照表清地裁剩的等表楼都盖完再复活 (丁2c, B170)：候选楼 ${D2_CANDS.b.size}、屋 ${D2_CANDS.h.size}，复活 ${JSON.stringify(RV)}，${((performance.now() - t0) / 1000).toFixed(1)} s`);
      }
      done.push(`现实表楼的前院 ${forecourts.length} 处（让开${forecourtsOn ? '开' : '关'}），放不下只好压着别的行前院的楼 ${forecourtYields} 栋`);
      if (fragRows.length) log(`[mini] 现实表楼行切成几段时不到 2.5 m 的碎段不盖 ${fragRows.length} 行：${fragRows.join('；')}`);
      if (fragKept.length) log(`[mini] 碎段照盖（余下不到行长七成，碎段都有 2 m）${fragKept.length} 行：${fragKept.join('；')}`);
      if (onCourts.length) log(`[mini] 压着别的行前院的楼 ${onCourts.length} 栋（行→被压前院的行）：${onCourts.join('；')}`);
      log(`[mini] 让开同表门前就深不到 ${STEPS_FLOOR} m、原地加深到 ${STEPS_FLOOR} m 以上的楼 (B156) ${new Set(stepsFloored).size} 栋：${[...new Set(stepsFloored)].join('；')}`);
      // (The name of a hand-placed block a table built over: on the table's house covering most of its ground.)
      for (const { n, Q } of yieldedNames) {
        let best = null, most = 0;
        for (const q of ours) {
          if (q.gone || q.n != null || !q.tr) continue;
          const s = shareIn(Q, unflat(q.p));
          if (s > most) { most = s; best = q; }
        }
        if (best) best.n = n;
        done.push(`${nameOf(n)} 照现实表盖${best ? `，名字给 ${best.tr}` : '，没有楼接名字'}`);
      }
    }
    // Asphalt yards where the panorama has a lane's mouth or the asphalt of a wide corner the map has no road for
    // (B3 桃花坞大街 road re-sweep 11-07): the lane north into the estates at -1318 (2022-09 #7 looking 346°, #15 looking
    // 346°), between the low walls. [real ring]
    // (And the wide asphalt of the junctions' corners: 中街路's south-east by the lane's mouth, 2020-03 #4 looking 173°;
    // 桃花桥路's south-east towards 阊门西街, 2022-09 #17 looking 167°.)
    // (Second road re-sweep 11-07: the south-east corner's asphalt reaches the canal's balustrade, no paving between,
    // 2020-03 #4 looking 173°.)
    for (const ring of [[[-1306, 1088], [-1330, 1082], [-1334, 1108], [-1310, 1113]], [[-1104, 1129.5], [-1127, 1127.5], [-1127, 1115], [-1104, 1117]], [[-1362, 1064], [-1398, 1058], [-1398, 1046], [-1362, 1052]],
      [[-1131, 1135.3], [-1119, 1135.6], [-1119, 1147], [-1131, 1147]], [[-1112, 1134], [-1126, 1133.5], [-1126, 1129], [-1112, 1129.5]]]) {
      const R = ring.map((pt) => warp(...pt).map(r1));
      plazas.push({ p: (signedArea(R) > 0 ? R : R.slice().reverse()).flat(), as: 1 });
    }
    // (B3 现实表 11-07: across from 中街路, which ends at 桃花坞大街, a concrete ramp some 5 m wide up into the quarter's
    // site, green hoardings either side, 2022; the table's row -1135..-1141.)
    {
      const R = [[-1135, 1137], [-1141, 1136], [-1141, 1146], [-1135, 1147]].map((pt) => warp(...pt).map(r1));
      plazas.push({ p: (signedArea(R) > 0 ? R : R.slice().reverse()).flat() });
    }
    lap('补空当及以后到商业背街收尾');
    // ----- 补空当 (ISSUES B119) -----
    // Frontage the panoramas and the satellite show built up to the pavement that came out empty in the cells swept so
    // far (no house fitted there, or a block was left out): [street (null: the nearest), real point on the empty
    // frontage, kinds]. Blocks along that side of the street, 25 m either way of the point, wherever one fits clear of
    // the streets, the houses, the walls and the lawns (scripts: the empty-frontage scan, ISSUES B119).
    const GAP_FILLS = [
      // C4: 曹家巷 old two-storey houses (#8), 东中市's south side shops and a walk-up (#3), 王天井巷 a white three-storey
      // block by the school's wall (#11).
      ['曹家巷', [-952, 636], ['oldrow']],
      ['东中市', [-923, 775], ['oldrow', 'walkup']],
      ['河沿下塘', [-658, 465], ['walkup', 'oldrow']],
      // C5: 西百花巷 old houses and a walk-up behind a lattice-windowed wall (#3), 斑竹巷's corner shop (#2), 景德路 a
      // four-storey block (#3).
      ['西百花巷', [-1052, 230], ['oldrow', 'walkup']],
      ['斑竹巷', [-640, 106], ['oldrow']],
      ['景德路', [-896, 88], ['walkup', 'store']],
      // C6: 养育巷's west side, a row of two-storey shops behind the parking strip (#4).
      ['养育巷', [-841, -167], ['shop']],
      // D4: 皮市街 four-storey shops (圆通, #7), 人民路's low shops under the trees (#8), 白塔西路's south side (#7).
      ['皮市街', [-15, 663], ['walkup', 'store']],
      ['人民路', [-408, 670], ['shop']],
      ['白塔西路', [-243, 911], ['oldrow']],
      // D6: the lane by 庆元坊, a four-storey block with garages (庆元坊 #3).
      [null, [-386, -258], ['walkup']],
      // E4: 雅园里 walk-ups (史家巷 #12), the lane off 旧学前 (#5), 临顿路's two-storey 仿古 shops (#4).
      ['雅园里', [157, 722], ['walkup']],
      [null, [237, 486], ['walkup', 'shop']],
      ['临顿路', [382, 822], ['arcade']],
      // E5: 珍珠弄 old four-storey blocks (#3), 第一天门's mall building (#1).
      ['珍珠弄', [237, 106], ['walkup', 'oldrow']],
      ['第一天门', [126, 5], ['store']],
      // E6: 前根子巷 at 五卅路 (五卅路 #1). F5: 临顿路's three-storey 仿古 shops (#3).
      ['前根子巷', [126, -334], ['walkup', 'shop']],
      ['临顿路', [530, 128], ['fanggu']],
      // Left after the first pass (the scan again): 王天井巷's two-storey shops (#4, 2022-09); 皮市街's four-storey shops
      // (#6); 祥符寺巷 where 詹氏花园's lawn was (#2); 大井巷's vivo block (#1); 调丰巷 (宫巷 #4); 临顿路's two-storey
      // 仿古 row (#7) and a three-storey block (#11), where its profiled row came out shifted; 嘉馀坊's south side, dark
      // timber 仿古 shops between the street and 怡园 all the way (#3, 2020-03).
      ['王天井巷', [-687, 695], ['oldrow', 'shop']],
      ['皮市街', [-26, 765], ['walkup', 'store']],
      ['祥符寺巷', [-32, 782], ['oldrow']],
      ['大井巷', [-220, -64], ['store', 'shop']],
      ['调丰巷', [141, -113], ['walkup']],
      ['调丰巷', [175, -108], ['walkup']],
      ['临顿路', [402, 705], ['arcade']],
      ['临顿路', [450, 529], ['walkup']],
      ['嘉馀坊', [-312, -149], ['loft']],
      ['嘉馀坊', [-349, -154], ['loft']],
      ['嘉馀坊', [-385, -159], ['loft']],
      // F6 (B120): 定慧寺巷's south side west of the garden, two-storey white 仿古 houses with lattice balconies over shops
      // (#5). (凤凰街's west side opposite it, shops under the camphors, #7, has no room: 甫桥下塘 runs 20 m behind.)
      ['定慧寺巷', [825, -356], ['arcade']],
      // E3 (B123): 谢衙前 #5, a shabby two-storey shop row on the south (福恒便利店) and one-storey whitewashed houses on the
      // north; 前庙巷 #3, one-storey shops under tiles by the walk-ups.
      ['谢衙前', [42, 1097], ['oldrow']],
      ['谢衙前', [46, 1118], ['oldhouse']],
      [null, [-22, 1256], ['oldrow']],
      // F3 (B128, the empty-frontage scan): the alley north from 东潘儒巷, white walls and one-storey houses with round
      // windows both sides (无名巷 #12); the alley by 后芳弄, a four-storey walk-up on the west and old walls on the east
      // (无名巷 #10); 狮林苑's south lane behind 白塔东路's walk-ups; 后芳弄's south side (#1); 白塔东路's south side by
      // 金刀桥巷 (#11) and across from the hotel (#5, one-storey old shops).
      [null, [603, 1450], ['oldhouse']],
      [null, [614, 1450], ['oldhouse']],
      [null, [654, 1379], ['oldrow']],
      [null, [666, 1379], ['oldhouse']],
      [null, [590, 1068], ['oldrow']],
      ['后芳弄', [640, 1336], ['oldrow']],
      ['白塔东路', [600, 1023], ['oldrow']],
      ['白塔东路', [850, 1076], ['oldrow']],
      // B3 (B132): 廖家巷's west side by 中街路, old white houses (2022-09 桃花坞大街 #10); 桃花桥路's east side by 韩衙庄, the
      // three-storey new 苏式 block of shops (#7); 桃花坞大街's south corner at 中街路, a two-storey white house with lattice
      // windows (#10). (B3 third re-sweep: the 廖家巷 ones one-storey and whitewashed, low behind the hoarding at the
      // corner, 桃花坞大街 2022-09 #11, not the dark timber house it was; the one south of 大营弄 is QUARTERS' now.)
      // (B3 fifth re-sweep, 桃花坞大街 2022-09 #11 looking 350°: behind the forecourt two-storey houses of clean white
      // under grey tiles, not dark timber nor one-storey.)
      // (桃花坞大街 second road re-sweep 11-07: the forecourt's one-storey houses and the two-storey ones behind are laid out
      // house by house now, SWEEP_BLOCKS' 桃花坞大街北前场后一层屋 and 北前场后白屋; this fill had put a two-storey house on the
      // forecourt itself, 2022-09 #11 looking 350°.)
      // (B3 现实表 11-08: 桃花桥路's fill by 韩衙庄 went, its table builds that side, sweep-plan 第 5 步.)
      // (B3 road re-sweep 11-07: 桃花坞大街's corner house is SWEEP_BLOCKS' now, a flat-roofed one with a lattice band.)      // B3 第四轮 (sweep-plan 第 5 步, 11-10): the unnamed lanes' empty frontage the panoramas show built up (empty-frontage
      // #8, #15, #20, #21, #25: two-storey whitewashed houses on the lane; 石幢弄 #17: one-storey houses with railed
      // yards). The two by 中街路 behind its hoardings stay empty (B132), and #6 (seen only from 桃花桥路) waits for a
      // nearer panorama.
      [null, [-1369, 1210], ['oldwhite2']],
      [null, [-1208, 1236], ['oldwhite2'], { eat: true }],
      [null, [-1420, 1299], ['oldwhite2'], { eat: true }],
      [null, [-1172, 1257], ['oldwhite2']],
      [null, [-1127, 988], ['oldwhite2']],
      ['石幢弄', [-1489, 1087], ['oldwhite1']],
      // D5 现实表重做 (sweep-plan 第 8 步, 11-10): empty-frontage #8 the block over the car-park ramp by 邵磨针巷, #21 a big
      // block's wall by 宜多宾巷, #10 富仁坊巷's shops under a block (罗莱家纺), #15 a row of open shops on 景德路's side
      // road. (#20, the mall's corner on 太监弄, the table's 无资料 stretch: no fill fits there, eat or not.)
      [null, [-16, 85], ['store']],
      [null, [-309, -35], ['store']],
      ['富仁坊巷', [-164, -116], ['walkup', 'store']],
      [null, [-527, 177], ['shop']],
      // D5 spot-check 11-10 (马医科 #1巷 looking 261°, 全景 2017-05): west of the lane north to 景德路 马医科 goes on between
      // two- and three-storey white houses, cars parked before them; the squeeze had left it open ground and sheds.
      ['马医科', [-525, 13], ['oldrow23'], { eat: true }],
      ['马医科', [-525, -3], ['oldrow23'], { eat: true }],
    ];
    {
      const segHits = (ax, ay, bx, by, R) => {
        const side = (px, py, qx, qy, x, y) => Math.sign((qx - px) * (y - py) - (qy - py) * (x - px));
        if (pointInRing([ax, ay], R) || pointInRing([bx, by], R)) return true;
        return R.some(([cx, cy], i) => { const [dx, dy] = R[(i + 1) % R.length]; return side(ax, ay, bx, by, cx, cy) !== side(ax, ay, bx, by, dx, dy) && side(cx, cy, dx, dy, ax, ay) !== side(cx, cy, dx, dy, bx, by); });
      };
      // (eat: an array, and the small infill houses in the way don't block but go into it, to be cleared; see below.)
      const blocked = (ring, eat = null) => {
        const R = unflat(ring), [x0, y0, x1, y1] = bboxOf(ring), near = (...v) => v.some((x, i) => (i % 2 ? x > y0 - 30 && x < y1 + 30 : x > x0 - 30 && x < x1 + 30)) && true;
        for (const h of outHouses) {
          const [cx, cy, ang, hl, hw] = h;
          if ((eat && h.gone) || Math.abs(cx - (x0 + x1) / 2) > 40 || Math.abs(cy - (y0 + y1) / 2) > 40) continue;
          const Q = unflat(boxRing(cx, cy, ang, hl, hw));
          if (Q.some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, Q))) { if (eat) { eat.push(h); continue; } return true; }
        }
        for (let i = 0; i + 4 < frontage.walls.length; i += 5) { const w = frontage.walls.slice(i, i + 4); if (near(...w) && segHits(...w, R)) return true; }
        // (Nor on a 现实表 row's open ground, a 树, 停车场, 路口… row as far back as nothing may stand: sweep-plan 第 5 步.)
        // (Nor on a 楼 row's first row, out to the back of its shallowest house, 3 m: 大井巷's vivo fill stood over the
        // table's five-storey block, D5. By edges crossing too: a deep fill and a long shallow row cross like a plus.)
        for (const row of frontageRows) {
          if (row.r.类 === '政府') continue;
          const reach = row.F.w0 + (row.r.类 === '楼' ? Math.max(row.back ?? 0, 0.2) + 3 : row.back == null ? 6 : Math.max(row.back - 1, 3));
          const G = unflat(rectRing(row.F, row.u0, row.u1, row.F.w0 - 1, reach));
          if (G.some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, G)) || R.some(([ax, ay], i) => segHits(ax, ay, ...R[(i + 1) % R.length], G))) return true;
        }
        for (const w of gardenWalls) for (let j = 0; j + 3 < w.length; j += 2) if (segHits(...w.slice(j, j + 4), R)) return true;
        for (const list of [lateYardWalls, estateWalls]) for (let i = 0; i + 3 < list.length; i += 4) if (segHits(...list.slice(i, i + 4), R)) return true;
        return false;
      };
      let filled = 0;
      const missed = [];
      for (const [street, pt, kinds, opt] of GAP_FILLS) {
        const [gx, gy] = warp(...pt);
        // Every piece of the street (OSM splits a lane into several ways) passing within 30 m of the point; unnamed, the nearest.
        const pieces = [];
        for (const r of kept) {
          if (r.u || r.b || r.k > 3 || (street ? nameOf(r.n) !== street : false)) continue;
          let best = null;
          for (let j = 0; j + 3 < r.p.length; j += 2) { const [px, py, d] = closestOnSegment(gx, gy, ...r.p.slice(j, j + 4)); if (!best || d < best.d) best = { r, j, px, py, d }; }
          if (best && best.d < 30) pieces.push(best);
        }
        if (!street) pieces.sort((a, b) => a.d - b.d).splice(1);
        if (!pieces.length) { missed.push(`${street ?? '无名'}（没有这条路）`); continue; }
        let n = 0;
        // Nothing fitted: a second go, the infill's small houses set back off the lane giving way to the frontage the
        // panorama shows (B3 lanes 11-10: one-storey infill sheds 2–4 m across a few metres back left the lane's edge bare
        // and no room behind it). Only where the first go placed nothing, so fills that fitted stay as they were; fills
        // marked { eat: true } go that way from the start (their first go fitted off to one side of the bare stretch).
        for (const eatInfill of opt?.eat ? [true] : [false, true]) { if (eatInfill && n) break;
        for (const best of pieces) {
          const { r } = best, pts = unflat(r.p), cum = [0];
          for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
          const total = cum[cum.length - 1], seg = best.j / 2;
          const at = (d) => { let i = 0; while (i < pts.length - 2 && cum[i + 1] < d) i++; const f = (d - cum[i]) / (cum[i + 1] - cum[i] || 1); const [ax, ay] = pts[i], [bx, by] = pts[i + 1]; const L = Math.hypot(bx - ax, by - ay) || 1; return [ax + (bx - ax) * f, ay + (by - ay) * f, (bx - ax) / L, (by - ay) / L]; };
          const tc = cum[seg] + Math.hypot(best.px - pts[seg][0], best.py - pts[seg][1]);
          const [, , tdx, tdy] = at(tc), side = (gx - best.px) * -tdy + (gy - best.py) * tdx > 0 ? 1 : -1;
          const off = r.w / 2 + frontOf(r) + 0.2;
          for (let t = Math.max(0.5, tc - 25); t < Math.min(total - 4, tc + 25);) {
            const seed = (Math.imul(Math.round(t * 10), 73856093) ^ Math.imul(Math.round(gx), 19349663) ^ side) >>> 12;
            const kind = kinds[Math.floor(hash01(seed * 7 + 1) * kinds.length)], K = FRONTAGE[kind];
            const w0 = Math.min(K.width[0] + hash01(seed * 7 + 2) * (K.width[1] - K.width[0]), total - 0.5 - t);
            let placed = null, w = w0;
            const minW = Math.max(6, K.width[0] * 0.6);
            for (const ww of [w0, Math.max(minW, w0 * 0.6), minW].filter((v, i, a) => v <= w0 && a.indexOf(v) === i)) {
              const [mx, my, mdx, mdy] = at(t + ww / 2), mnx = -mdy * side, mny = mdx * side, mang = Math.atan2(mdy, mdx);
              // (Behind a street wall along the pavement, a step back from it: 王天井巷's white wall with the block behind.)
              for (const [depth, behindWall] of [K.depth[0] + hash01(seed * 7 + 4) * (K.depth[1] - K.depth[0]), 9, 6.5, 5].flatMap((d) => [[d, 0], [d, 1.2]])) {
                const back = off + (K.back ?? 0) + behindWall, cx = mx + mnx * (back + depth / 2), cy = my + mny * (back + depth / 2);
                if (!inTownNew(cx, cy) || Math.hypot(cx - gx, cy - gy) > 25) break;
                const hl = ww / 2 - 0.15, hw = depth / 2, p = boxRing(cx, cy, mang, hl, hw).map(r1);
                const eat = eatInfill ? [] : null;
                if (intrusion(p).d > 0 || overlaps(p) || blocked(p, eat)) continue;
                for (const h of eat ?? []) h.gone = true;
                const storeys = Math.round(K.storeys[0] + hash01(seed * 7 + 3) * (K.storeys[1] - K.storeys[0]));
                placed = { p, h: r1(storeys * K.level + (K.roof ? 0 : 0.6)), s: STYLE_OF[K.style], civic: true };
                if (K.white) placed.wt = 1;
                if (K.old) placed.od = 1;
                if (K.noShops) placed.ns = 1;
                if (K.shutters) placed.sh = 1;
                if (K.brick) placed.bk = K.brick === 'red' ? 2 : 1;
                if (K.tar) placed.dk = 1;
                if (K.fresh) placed.nw = 1;
                if (K.flat) placed.fl = 1;
                if (K.timber) placed.tm = 1;
                // (B3 fifth re-sweep) Shops shut behind their roller shutters, none let; a railing round a flat roof.
                if (K.closed) placed.cl = 1;
                if (K.roofRail) placed.rr = 1;
                if (K.roof) placed.g = hl >= hw ? [r1(cx), r1(cy), r3(mang), r2(hl), r2(hw), K.hip ? ROOF.HIP : ROOF.GABLE] : [r1(cx), r1(cy), r3(mang + Math.PI / 2), r2(hw), r2(hl), K.hip ? ROOF.HIP : ROOF.GABLE];
                outBuildings.push(placed);
                n++;
                break;
              }
              if (placed) { w = ww; break; }
            }
            t += placed ? w + 0.3 : 1.5;
          }
        }
        }
        filled += n;
        if (!n) missed.push(`${street ?? '无名'} (${pt})`);
      }
      done.push(`补空当 ${filled} 栋${missed.length ? `（没补上：${missed.join(' ')}）` : ''}`);
    }
    // (因果巷's forecourt before a walk-up set 3 m back by the bike dock, B119, went: D5's 现实表 builds that side from the
    // panoramas, an old two-storey white house on the pavement there and a one-storey shop; the dock stays at the kerb.)
    for (const lay of lateWalls) lay();
    for (const lay of templeLateWalls) lay();
    /**
     * A block bridging a lane (过街楼): between two real points on the lane, as wide as the lane and its pavements plus
     * `extra` m each side, walls from `lf` up to `h`. Its ring runs along the lane (edges 0→1 and 2→3 the long sides,
     * buildings.ts addBridgeBlock puts the columns along them).
     */
    const bridgeOver = (lane, a, b, lf, h, style, extra = 0.4) => {
      const [ax, ay] = warp(...a), [bx, by] = warp(...b);
      const R = nearestOn(lane, (ax + bx) / 2, (ay + by) / 2);
      if (!R) { done.push(`${lane} 过街楼：没有这条路`); return null; }
      const F = frame(R.x, R.y, R.ux, R.uy);
      const [ua] = F.uw(ax, ay), [ub] = F.uw(bx, by);
      let u0 = Math.min(ua, ub), u1 = Math.max(ua, ub);
      const W = R.reach + extra;
      // Its ends keep off every other street's ground (人民路's carriageway at 九胜巷's west end): drawn in a metre at a
      // time while an end edge reaches onto one.
      const others = kept.filter((r) => nameOf(r.n) !== lane && !r.u);
      const onOther = (u) => { const [x0, y0] = F.at(u, -W), [x1, y1] = F.at(u, W); for (const r of others) { const reach = r.w / 2 + frontOf(r); for (let j = 0; j + 3 < r.p.length; j += 2) for (const [x, y] of [[x0, y0], [x1, y1], [(x0 + x1) / 2, (y0 + y1) / 2]]) if (closestOnSegment(x, y, ...r.p.slice(j, j + 4))[2] < reach - STREET_TOL) return true; } return false; };
      for (let k = 0; k < 25 && u1 - u0 > 6 && onOther(u0); k++) u0 += 1;
      for (let k = 0; k < 25 && u1 - u0 > 6 && onOther(u1); k++) u1 -= 1;
      const p = [...F.at(u0, -W), ...F.at(u1, -W), ...F.at(u1, W), ...F.at(u0, W)].map(r1);
      // Counter-clockwise, as every ring is (the columns go a metre inward from each long side).
      const ring = signedArea(unflat(p)) > 0 ? p : [...p.slice(6, 8), ...p.slice(4, 6), ...p.slice(2, 4), ...p.slice(0, 2)];
      // Whatever small houses stand in its footprint go; the blocks either side stay as its legs.
      clearSite(ring, keepReal);
      const rec = { p: ring, h, s: style, lf, ns: 1, civic: true };
      outBuildings.push(rec);
      done.push(`${lane} 过街楼 ${Math.round(u1 - u0)} m`);
      return rec;
    };
    // 第一百货's annex over 九胜巷 (全景 2019-04: a car passage under pink-clad columns, 美罗's side), and the two-storey
    // stone-clad arch over 泗通桥弄 by 乔司空巷 (全景 2019-04).
    bridgeOver('九胜巷', [-280, 73], [-205, 84], 4.6, 16.5, STYLE.COMMERCIAL);
    // (D5 spot-check 11-10: 泗通桥弄 is in the map, without its name: the arch over it ten metres south of 全景 2019-04 #1,
    // grey stone piers, 英煌足道 along the beam, a railed deck on top. 宜多宾巷's blocks are SWEEP_BLOCKS'.)
    bridgeOver('', [-107.4, 403], [-107, 397], 4.6, 7.4, STYLE.COMMERCIAL);
    // The pocket park west of 平安坊 (全景 2019-04: camphors and planes over lawn behind a low iron railing).
    {
      const F = streetFrameAt('平安坊', -165, 278);
      if (F) {
        const w0 = F.w0;
        const ring = rectRing(F, -20, 20, w0, w0 + 24);
        clearSite(rectRing(F, -21, 21, w0 - 0.2, w0 + 25), keepReal);
        lawn(ring, 0);
        civicKeepOut.push(ring);
        for (const [u, w, sc, kind] of [[-15, 6, 1.1, TREE.CAMPHOR], [-6, 9, 1.2, TREE.PLANE], [4, 5, 1.0, TREE.CAMPHOR], [13, 10, 1.15, TREE.PLANE], [-10, 17, 1.05, TREE.CAMPHOR], [2, 19, 1.1, TREE.PLANE], [14, 20, 0.95, TREE.CAMPHOR], [-16, 21, 1.0, TREE.CAMPHOR]]) tree(F, u, w0 + w, sc, kind);
        for (let u = -20; u < 20; u += 4) civic.fences.push(...F.at(u, w0 + 0.3).map(r1), ...F.at(Math.min(20, u + 4), w0 + 0.3).map(r1));
        done.push('平安坊小园');
      } else done.push('平安坊小园：没有这条路');
    }
    // 观前公园 south of 开明大戏院 (E6 富仁坊巷 rows 6, 8; 全景 2019-04 h344): a low black iron railing along 富仁坊巷,
    // grass slopes, rocks, red maples and big trees behind it (B152). The ring is set by the 北局 block.
    if (kaimingQuad.length === 4) {
      const [SW, FW, FE, SE] = kaimingQuad;
      // a: west → east, b: theatre wall → 富仁坊巷 building line.
      const at = (a, b) => { const n = [SW[0] + (FW[0] - SW[0]) * b, SW[1] + (FW[1] - SW[1]) * b], e = [SE[0] + (FE[0] - SE[0]) * b, SE[1] + (FE[1] - SE[1]) * b]; return [n[0] + (e[0] - n[0]) * a, n[1] + (e[1] - n[1]) * a]; };
      const ring = kaimingPark[0];
      clearSite(ring, keepReal);
      civicKeepOut.push(ring);
      const depth = Math.hypot(FW[0] - SW[0], FW[1] - SW[1]);
      for (const [a, b, sc, kind] of [[0.08, 0.35, 1.15, TREE.CAMPHOR], [0.3, 0.3, 1.2, TREE.CAMPHOR], [0.55, 0.32, 1.1, TREE.PLANE], [0.85, 0.35, 1.15, TREE.CAMPHOR],
        [0.18, 0.7, 0.75, TREE.MAPLE], [0.45, 0.68, 0.8, TREE.MAPLE], [0.68, 0.72, 0.7, TREE.MAPLE], [0.93, 0.72, 0.7, TREE.OSMANTHUS]]) {
        const [x, y] = at(a, b); civicTrees.push(r1(x), r1(y), r2(sc), kind);
      }
      for (let a = 0.04; a < 0.97; a += 0.07) { const [x, y] = at(a, Math.max(0.6, 1 - 1.4 / depth)); civicTrees.push(r1(x), r1(y), 0.65, TREE.SHRUB); }
      for (const [a, b, r, h, seed] of [[0.24, 0.55, 1.4, 1.3, 351], [0.6, 0.5, 1.1, 1.0, 353], [0.78, 0.55, 1.6, 1.5, 357]]) { const [x, y] = at(a, b); rockeries.push(r1(x), r1(y), r, h, seed); }
      // The railing just inside the building line, open for a path in the middle.
      const bF = 1 - 0.3 / depth;
      for (const [a0, a1] of [[0, 0.47], [0.53, 1]]) for (let a = a0; a < a1 - 1e-6; a += 0.08) civic.fences.push(...at(a, bF).map(r1), ...at(Math.min(a1, a + 0.08), bF).map(r1));
      // A small kiosk by the path and two notice boards behind the railing, facing the street (estateFix kinds 51, 54).
      const face = Math.round(Math.atan2(FW[1] - SW[1], FW[0] - SW[0]) * 1000) / 1000;
      for (const [a, b, kind] of [[0.58, 0.78, 51], [0.38, 1 - 0.9 / depth, 54], [0.72, 1 - 0.9 / depth, 54]]) kaimingFix.push(...at(a, b).map(r1), face, kind, 0);
      done.push(`观前公园 ${Math.round(Math.abs(signedArea(unflat(ring))))} m²`);
    }
    // The 观前 car park between 观巷 and 珍珠弄 (OSM amenity=parking, 全景 2019-04: an asphalt lot ringed with a clipped
    // hedge and bollards, 仿古 shops round it), ISSUES B104.
    // (Its edges as the 2019-04 panoramas have them, B153: the east one the west kerb of 无名3, the lane the lot's bays
    // are drawn up to (站点 (320,132), (324,106)), 3 m in from where it was — it had swallowed 无名3's road and 东7/东8's
    // houses; the west one the bollards at x 272–274 east of 观巷 (站点 (269,132)), off the lane; the north-east
    // corner back to y 160 off 碧凤坊 (站点 (303,165)).)
    {
      const ring = warpFlat([273, 157, 275, 91, 323, 94, 319, 129, 315, 160], true, 3);
      const cleared = clearSite(ring, keepReal);
      plazas.push({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat(), pv: 1 });
      civicKeepOut.push(ring);
      // A hedge just inside the edge, a shrub every 2.5 m.
      const R = unflat(ring);
      for (let i = 0; i < R.length; i++) {
        const [ax, ay] = R[i], [bx, by] = R[(i + 1) % R.length], L = Math.hypot(bx - ax, by - ay);
        for (let t = 1.5; t < L - 1; t += 2.5) { const x = ax + ((bx - ax) * t) / L, y = ay + ((by - ay) * t) / L; const [cx, cy] = ringCentre(ring); const d = Math.hypot(cx - x, cy - y) || 1; civicTrees.push(r1(x + ((cx - x) / d) * 0.8), r1(y + ((cy - y) / d) * 0.8), 0.7, TREE.SHRUB); }
      }
      done.push(`观前停车场 清 ${cleared}`);
    }
    // Behind 玄妙观 (ISSUES B105; 全景 观成巷 2019-04): the ground north of 观成巷 is the 观前 culture square's asphalt car park,
    // not a lawn; the two-storey 仿古 shops along the lane stand between it and the lane.
    {
      // (B108: only the ground just behind 观成巷's shops; east of 牛角浜 and along 旧学前 stand 大鸿运酒楼, the
      // 金生文化艺术品广场 market hall and walk-ups, 全景 牛角浜 2019-04, 旧学前 #7–9.)
      const ring = warpFlat([70, 432, 150, 432, 150, 462, 70, 462], true, 3);
      const cleared = clearSite(ring, keepReal);
      plazas.push({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat(), pv: 1 });
      civicKeepOut.push(ring);
      done.push(`玄妙观后停车场 清 ${cleared}`);
      // 牛角浜 (B108; not in the OSM roads): 大鸿运酒楼, three storeys behind a dark timber front under big red letters,
      // and across the lane the long one-storey 仿古 hall of 金生文化艺术品广场 under grey tiles.
      const F = streetFrameAt('旧学前', 190, 455);
      if (F) {
        clearSite(rectRing(F, -15, 17, F.w0 + 12.5, F.w0 + 25), keepReal);
        const a = placeBox(F, [-14, -3, F.w0 + 13, F.w0 + 24], 11.5, { s: STYLE.TRADITIONAL, tm: 1, n: nameIndex('大鸿运酒楼') }, ROOF.GABLE, false, 4);
        const b = placeBox(F, [7, 21, F.w0 + 13, F.w0 + 22], 5.5, { s: STYLE.TRADITIONAL, n: nameIndex('金生文化艺术品广场') }, ROOF.GABLE, false, 8);
        done.push(`牛角浜 ${a ? '大鸿运' : '大鸿运放不下'}、${b ? '金生' : '金生放不下'}`);
      } else done.push('牛角浜：没有旧学前');
    }
    // D4 (ISSUES B106): the cleared lot west of 人民路 between 因果巷 and 闾邱坊巷 (全景 2017-05: a gravel car park full of
    // cars, 2022-09: a hoarding along 人民路), as a plain hard lot.
    {
      // (B107: it runs south to 因果巷's walk-ups east of the lane at x −160, 全景 2017-05 无名巷 #1; nothing but named and
      // placed buildings stays on it, not even the tall old blocks.)
      const ring = warpFlat([-335, 535, -160, 535, -160, 492, -75, 492, -75, 605, -335, 605], true, 3);
      const cleared = clearSite(ring, (b) => !Array.isArray(b) && (b.n != null || b.civic));
      plazas.push({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat() });
      civicKeepOut.push(ring);
      done.push(`察院场北空地 清 ${cleared}`);
    }
    // D3 (ISSUES B122): the north-east corner of 人民路 and 西北街 is 北寺塔's forecourt, not houses (全景 2017-05 无名巷 #5, #8,
    // 2021-04 人民路 #1 #21, satellite): a square of light paving with a bed of red shrubs and young trees at the corner,
    // granite balls along 西北街, the temple's yellow wall only some 45 m north of the corner; east of it an asphalt car
    // park packed with cars and e-bikes. Across 西北街 the south-east corner is a garden of camphors and red shrubs before
    // the 仿古 rows (2021-04 人民路 #12 #21).
    {
      const open = (b) => !Array.isArray(b) && (b.n != null || b.civic);
      const square = warpFlat([-483, 1306, -444, 1306, -444, 1343, -483, 1343], true, 3);
      const carPark = warpFlat([-442, 1306, -405, 1306, -405, 1345, -442, 1345], true, 3);
      const garden = warpFlat([-466, 1252, -428, 1252, -428, 1290, -466, 1290], true, 3);
      let cleared = 0;
      for (const [ring, pv] of [[square, 1], [carPark, 0]]) {
        cleared += clearSite(ring, open);
        plazas.push({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat(), ...(pv ? { pv: 1 } : {}) });
        civicKeepOut.push(ring);
      }
      cleared += clearSite(garden, open);
      lawn(garden, 0);
      civicKeepOut.push(garden);
      // The corner bed on the square and the garden's trees, by real point.
      const bed = warpFlat([-478, 1309, -452, 1309, -452, 1320, -478, 1320], true, 3);
      lawn(bed, 0);
      for (const [x, y, sc, kind] of [[-474, 1315, 0.7, TREE.PLANE], [-462, 1316, 0.7, TREE.PLANE], [-456, 1312, 0.65, TREE.PLANE],
        [-460, 1260, 1.1, TREE.CAMPHOR], [-448, 1272, 1.15, TREE.CAMPHOR], [-436, 1258, 1.0, TREE.CAMPHOR], [-456, 1282, 1.05, TREE.CAMPHOR], [-438, 1284, 0.95, TREE.CAMPHOR]]) {
        const [tx, ty] = warp(x, y);
        civicTrees.push(r1(tx), r1(ty), sc, kind);
      }
      for (const [x, y] of [[-470, 1312], [-452, 1310], [-458, 1268], [-444, 1262], [-450, 1284]]) { const [tx, ty] = warp(x, y); civicTrees.push(r1(tx), r1(ty), 0.8, TREE.SHRUB); }
      done.push(`北寺塔前广场、停车场、西北街口小园 清 ${cleared}`);
    }
    // 美罗商城 at the north-east corner of 人民路 and 观前街 (全景 2015-07): a dark glass curtain wall all round, B105
    // (the user, 11-03: earlier "leave the malls" decisions no longer hold). The two commercial blocks nearest the real corner.
    {
      const [mx, my] = warp(-265, 200);
      const near = outBuildings.filter((b) => !b.gone && b.s === STYLE.COMMERCIAL && b.h >= 15 && Math.hypot(ringCentre(b.p)[0] - mx, ringCentre(b.p)[1] - my) < 45).sort((a, b) => Math.hypot(ringCentre(a.p)[0] - mx, ringCentre(a.p)[1] - my) - Math.hypot(ringCentre(b.p)[0] - mx, ringCentre(b.p)[1] - my)).slice(0, 2);
      for (const b of near) b.gw = 1;
      done.push(`美罗玻璃幕墙 ${near.length} 栋`);
    }
    log(`[mini] 商业背街 (B103): ${done.join('；')}`);
    lateYardWalls.push(...estateWalls);
  }
  // Their names on the map and in the corner as one walks by (as the other landmarks' points of interest).
  for (const [name, k, at] of [['苏州图书馆', 'library', '苏州图书馆'], ['苏州市体育场', 'stadium', '苏州市体育场'], ['东吴大学旧址', 'monument', '林堂'], ['织造署旧址', 'monument', '振华堂'], ['苏州公园', 'park', null], ['定慧寺', 'attraction', '天王殿'], ['苏州吴宫泛太平洋酒店', 'hotel', '苏州吴宫泛太平洋酒店']]) {
    if (pois.some((q) => nameOf(q.n) === name)) continue;
    const b = at ? outBuildings.find((q) => q.civic && nameOf(q.n) === at) : null;
    const g = !at ? green.find((q) => nameOf(q.n) === name && q.k === 0) : null;
    const c = b ? ringCentre(b.p) : g ? ringCentre(g.p) : null;
    if (c) pois.push({ n: nameIndex(name), x: r1(c[0]), y: r1(c[1]), k });
  }
  // None of the trees on a street or its pavement.
  {
    const kept2 = [];
    for (let i = 0; i + 3 < civicTrees.length; i += 4) {
      const [x, y] = [civicTrees[i], civicTrees[i + 1]];
      let onStreet = false;
      for (const sg of fronts.near(x, y, 0)) if (closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.reach + 0.5) { onStreet = true; break; }
      if (!onStreet) kept2.push(...civicTrees.slice(i, i + 4));
    }
    stats.push(`树 ${kept2.length / 4} 棵（${(civicTrees.length - kept2.length) / 4} 棵在路上去掉）`);
    civicTrees.length = 0;
    civicTrees.push(...kept2);
  }
  log(`[mini] 补做的地标 (B60): ${stats.join('，')}`);
}
lap('楼不压路收尾、枕河、城墙');
// Last word: no unnamed building or house stands on a street or its pavement, whichever step put it
// there (苏州中学's gate hall on the school's drive, B28). The named ones were moved back above.
// The bridges over the canals count here too, their pavements carried across (五龙堂, 中街路: ISSUES R41).
const bridgeFronts = new BoxGrid(20);
for (const r of kept) {
  if (r.k > 3 || !r.b || r.u || r.bx) continue;
  const reach = r.w / 2 + frontOf(r) - 0.2;
  for (let j = 0; j + 3 < r.p.length; j += 2) {
    const [ax, ay, bx, by] = r.p.slice(j, j + 4);
    bridgeFronts.add(Math.min(ax, bx) - reach, Math.min(ay, by) - reach, Math.max(ax, bx) + reach, Math.max(ay, by) + reach, { ax, ay, bx, by, reach });
  }
}
const onBridge = (p) => {
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, L = Math.hypot(p[2 * j] - p[2 * i], p[2 * j + 1] - p[2 * i + 1]), steps = Math.max(1, Math.ceil(L / 0.5));
    for (let k = 0; k < steps; k++) {
      const x = p[2 * i] + ((p[2 * j] - p[2 * i]) * k) / steps, y = p[2 * i + 1] + ((p[2 * j + 1] - p[2 * i + 1]) * k) / steps;
      for (const sg of bridgeFronts.near(x, y, 0)) if (sg.reach - closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] > STREET_TOL) return true;
    }
  }
  return false;
};
{
  let dropped = 0;
  for (let i = outBuildings.length - 1; i >= 0; i--) {
    const b = outBuildings[i];
    // (A block bridging a lane, b.lf, stands over the street on purpose: ISSUES B103.)
    if (b === station || b.n != null || b.s === STYLE.PAGODA || b.s === STYLE.TEMPLE || b.lf) continue;
    if (intrusion(b.p).d > STREET_TOL || onBridge(b.p)) { outBuildings.splice(i, 1); dropped++; }
  }
  for (let i = outHouses.length - 1; i >= 0; i--) {
    const [cx, cy, ang, hl, hw] = outHouses[i];
    const ring = boxRing(cx, cy, ang, hl, hw);
    if (intrusion(ring).d > STREET_TOL || onBridge(ring)) { outHouses.splice(i, 1); dropped++; }
  }
  log(`[mini] buildings still on a street or its pavement dropped: ${dropped}`);
}
// Houses that back on to a canal stand on its bank, their walls going straight down into the water (平江河, 中张家巷河:
// 卫星图 and 全景; ISSUES G11 R43). The squeezed map leaves most of them 2-8 m off the water with a strip of ground
// behind. Where nothing comes between (no street, footpath or other house), the back wall is moved out to the water,
// a hand's breadth short of it; its pitched roof grows with it. The street fronts stay where they are, so do the shops.
{
  const water = new Raster(gridBounds, 0.5), ways = new Raster(gridBounds, 0.5), built = new Raster(gridBounds, 0.5);
  for (const w of waterPolys) water.fill([w.p, ...(w.hl ?? [])]);
  // (A street's pavement too, as far as the houses keep back from it: frontOf.)
  for (const r of kept) ways.strokeLine(r.p, r.w / 2 + (r.k === 4 ? 0.6 : frontOf(r) + 0.3));
  // (Nor across a garden, a park, the moat belt or a square to a pond or the moat.)
  for (const g of green) ways.fill([g.p]);
  for (const q of plazas) ways.fill([q.p]);
  for (const b of outBuildings) if (!b.gone) built.fill([b.p]);
  for (const h of outHouses) if (!h.gone) built.fill([boxRing(h[0], h[1], h[2], h[3], h[4])]);
  const REACH = 8, GAP = 0.3;
  /** How far out from (x, y) along (nx, ny) the water starts; null when a way or another house comes first, or none near. */
  const toWater = (x, y, nx, ny) => {
    for (let d = 0.4; d <= REACH; d += 0.25) {
      const px = x + nx * d, py = y + ny * d;
      if (water.get(px, py)) return d;
      if (ways.get(px, py) || (d > 0.9 && built.get(px, py))) return null;
    }
    return null;
  };
  /** How far an edge (a to b, outward normal n) can move out to the water: the least of three probes along it, or 0. */
  const reach = (ax, ay, bx, by, nx, ny) => {
    let least = Infinity;
    for (const t of [0.15, 0.5, 0.85]) {
      const d = toWater(ax + (bx - ax) * t, ay + (by - ay) * t, nx, ny);
      if (d === null) return 0;
      least = Math.min(least, d);
    }
    return least - GAP >= 0.5 ? least - GAP : 0;
  };
  let walls = 0, houses = 0, metres = 0, held = 0;
  for (const b of outBuildings) {
    if (b.gone || b.n != null || b.civic || b.rh || (b.s !== STYLE.TRADITIONAL && b.s !== STYLE.MODERN)) continue;
    const P = unflat(b.p), sgn = signedArea(P) > 0 ? 1 : -1, n = P.length;
    for (let i = 0; i < n; i++) {
      const [ax, ay] = P[i], [bx, by] = P[(i + 1) % n], L = Math.hypot(bx - ax, by - ay);
      if (L < 2) continue;
      // Outward normal: right of the edge for a counter-clockwise ring.
      const nx = ((by - ay) / L) * sgn, ny = (-(bx - ax) / L) * sgn;
      const d = reach(ax, ay, bx, by, nx, ny);
      if (!d) continue;
      P[i] = [ax + nx * d, ay + ny * d];
      P[(i + 1) % n] = [bx + nx * d, by + ny * d];
      // (The probes look straight out from the wall; its corners, carried along, can still cut into a street or a bridge
      // beside it: 白塔东路 over 平江河 at (404,560). Then the wall stays.)
      if (intrusion(P.flat()).d > STREET_TOL || onBridge(P.flat())) {
        held++;
        P[i] = [ax, ay];
        P[(i + 1) % n] = [bx, by];
        continue;
      }
      // The roof's box, where the wall is one of its ends or sides.
      if (b.g) {
        const [cx, cy, ang, hl, hw, kind] = b.g, ux = Math.cos(ang), uy = Math.sin(ang), along = nx * ux + ny * uy;
        if (Math.abs(along) > 0.9) b.g = [r1(cx + nx * d / 2), r1(cy + ny * d / 2), ang, r2(hl + d / 2), hw, kind];
        else if (Math.abs(along) < 0.45) b.g = [r1(cx + nx * d / 2), r1(cy + ny * d / 2), ang, hl, r2(hw + d / 2), kind];
      }
      walls++;
      metres += d;
    }
    b.p = P.flat().map(r1);
  }
  for (const h of outHouses) {
    if (h.gone) continue;
    const [cx, cy, ang, hl, hw] = h, ux = Math.cos(ang), uy = Math.sin(ang);
    // Its four sides: (normal, half extent across it).
    for (const [nx, ny, key] of [[ux, uy, 3], [-ux, -uy, 3], [-uy, ux, 4], [uy, -ux, 4]]) {
      const half = key === 3 ? h[3] : h[4], along = key === 3 ? h[4] : h[3], px = h[0] + nx * half, py = h[1] + ny * half;
      const tx = -ny, ty = nx;
      const d = reach(px - tx * along, py - ty * along, px + tx * along, py + ty * along, nx, ny);
      if (!d) continue;
      const grown = key === 3 ? [h[0] + nx * d / 2, h[1] + ny * d / 2, ang, h[3] + d / 2, h[4]] : [h[0] + nx * d / 2, h[1] + ny * d / 2, ang, h[3], h[4] + d / 2];
      if (intrusion(boxRing(...grown)).d > STREET_TOL || onBridge(boxRing(...grown))) { held++; continue; }
      h[key] = r2(h[key] + d / 2);
      h[0] = r1(h[0] + nx * d / 2);
      h[1] = r1(h[1] + ny * d / 2);
      houses++;
      metres += d;
    }
  }
  log(`[mini] walls moved out to the canal they back on to: ${walls} on buildings, ${houses} on houses, ${metres.toFixed(0)} m in all; ${held} kept where a corner would cut into a street`);
}
// Nothing on the city walls, their gates and stairs, whatever was moved since (the walls to the canals above).
{
  let n = 0;
  for (const b of outBuildings) if (!b.gone && b.n == null && wallGround.hits([b.p])) { b.gone = true; n++; }
  for (const h of outHouses) if (!h.gone && wallGround.hits([boxRing(h[0], h[1], h[2], h[3], h[4])])) { h.gone = true; n++; }
  log(`[mini] city walls: ${n} buildings and houses on them taken away`);
}
lap('医院、派出所、消防站');
// ---------- 医院、派出所、消防站 (ISSUES B76) ----------
// Their own buildings as the 百度全景 shows them, outside only (the user, 10-18; what goes on inside is phase 7). The
// compact map's frontages stand on the back of the pavement, so each is put up as the landmarks were (B60): a stretch of
// the street's frontage at the real place cleared, the building set back behind a forecourt where the duty vehicles
// park; no shops in it, white. What marks it out is drawn by dutySites.ts along the wall that faces the street (a
// hospital's name on the roof in red, a red cross and 急诊; a police station's blue band with 公安 POLICE; the fire
// station's blue canopy over red engine doors). `at`: the real place (full-size map metres), `street` the one it faces;
// `size`: [along the street, deep, high, forecourt] (half size or so, as the blocks are). Police `look`: 1 the 观前 band
// with the words, 2 blue bands only (大石头巷: no sign seen from the street).
const DUTY_SITES = [
  // 十梓街 2020-03: a long white block behind a forecourt, the name in red characters along the roof, a red name wall.
  { k: 0, name: '苏州大学附属第一医院', at: [931, -745], street: '十梓街', size: [40, 16, 16, 11], cars: [0, 0], wall: true },
  // 道前街 2022-09: white and blue glass behind the camphors.
  { k: 0, name: '苏州市立医院', at: [-300, -895], street: '道前街', size: [30, 14, 19, 9], cars: [0] },
  // 白塔西路 2019-04: white with blue glass curtain walls above, railings, rows of e-bikes.
  { k: 0, name: '苏州市立医院东区', at: [186, 975], street: '白塔西路', size: [28, 14, 16, 8], cars: [0] },
  // 景德路 2020-03: low white blocks behind the trees and railings.
  { k: 0, name: '苏州大学附属儿童医院', at: [-1106, 45], street: '景德路', size: [28, 13, 15, 8], cars: [0] },
  // 西二路 2022-01: a tiled gatehouse, white blocks behind.
  { k: 0, name: '苏州市第五人民医院', at: [-368, -2248], street: '西二路', size: [26, 13, 15, 8], cars: [0] },
  // 皮市街 2019-04, by 白塔西路: three storeys of white, a blue band along the top of the ground floor, 公安, the badge, POLICE.
  { k: 1, name: '观前派出所', at: [-18, 872], street: '皮市街', size: [16, 10, 11, 5], cars: [1, 1], look: 1 },
  // 大石头巷 at 三山巷 2014, 2019: three storeys of white with blue bands at the floors (大石头巷21号, the city's list).
  { k: 1, name: '沧浪派出所', at: [-322, -580], street: '大石头巷', size: [14, 9, 10, 4.5], cars: [1], look: 2 },
  // 因果巷 2016-19: a five-storey white block, along its foot a blue canopy with 人民消防为人民 in red and the badge.
  { k: 2, name: '因果巷消防站', at: [-200, 446], street: '因果巷', size: [26, 12, 17, 8], cars: [2, 2] },
];
const duty = [], dutyCars = [];
{
  const KEEP = new Set([STYLE.PAGODA, STYLE.MUSEUM, STYLE.GARDEN, STYLE.PAVILION, STYLE.STATION]);
  const out = [];
  const rectOf = (o, u, r, u0, u1, w0, w1) => [[u0, w0], [u1, w0], [u1, w1], [u0, w1]].flatMap(([a, b]) => [o[0] + u[0] * a + r[0] * b, o[1] + u[1] * a + r[1] * b]).map(r1);
  for (const site of DUTY_SITES) {
    const [mx, my] = warp(...site.at);
    let st = null;
    for (const r of kept) {
      if (nameOf(r.n) !== site.street || r.k > 2 || r.b) continue;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), [px, py, d] = closestOnSegment(mx, my, ax, ay, bx, by);
        if (!st || d < st.d) { const L = Math.hypot(bx - ax, by - ay) || 1; st = { x: px, y: py, d, ux: (bx - ax) / L, uy: (by - ay) / L, reach: r.w / 2 + frontOf(r) }; }
      }
    }
    if (!st) { out.push(`${site.name} 找不到${site.street}`); continue; }
    // Frame: u along the street, r away from it toward the site (the street then on the facade's right, looking along u... set below).
    let u = [st.ux, st.uy], r = [-st.uy, st.ux];
    if ((mx - st.x) * r[0] + (my - st.y) * r[1] < 0) r = [-r[0], -r[1]];
    let o = [st.x, st.y];
    let [W, D, H, F] = site.size, placed = null;
    // (Where a 现实表's 楼 row has already put the house the panorama shows on the site's front, the sign goes on that
    // house and no box is put down in front of the table's: 苏州市立医院东区's box, shrunk to 7×8 m, stood in 白塔西路 9's
    // 15 m forecourt before the table's own hospital block, r9.)
    {
      const R0 = unflat(rectOf(o, u, r, -W / 2, W / 2, st.reach + 0.3, st.reach + 0.3 + F + D + 10));
      const tb = outBuildings.filter((q) => !q.gone && q.tr && pointInRing(ringCentre(q.p), R0)).map((q) => [q, Math.hypot(ringCentre(q.p)[0] - mx, ringCentre(q.p)[1] - my)]).sort((p, q) => p[1] - q[1])[0]?.[0];
      if (tb) {
        const UW = unflat(tb.p).map(([x, y]) => [(x - st.x) * u[0] + (y - st.y) * u[1], (x - st.x) * r[0] + (y - st.y) * r[1]]);
        const ua = Math.min(...UW.map((q) => q[0])), ub = Math.max(...UW.map((q) => q[0])), wb = Math.min(...UW.map((q) => q[1]));
        o = [st.x + u[0] * (ua + ub) / 2, st.y + u[1] * (ua + ub) / 2];
        W = ub - ua + 1; F = Math.max(0, wb - st.reach - 0.3); D = Math.max(...UW.map((q) => q[1])) - wb; H = tb.h;
        placed = { plot: null, body: null, wb, w1: wb + D, w0: st.reach + 0.3, onTable: tb.tr };
        R9.dutyYield++;
      }
    }
    // Shrink till it fits, sliding along the street up to 9 m first: the plot off every street, the building clear of
    // what is kept (landmarks, other sites).
    for (let k = 0; k < 8 && !placed; k++) for (const slide of [0, 3, -3, 6, -6, 9, -9]) {
      if (placed) break;
      const w0 = st.reach + 0.3, wb = w0 + F, w1 = wb + D;
      o = [st.x + u[0] * slide, st.y + u[1] * slide];
      const plot = rectOf(o, u, r, -W / 2, W / 2, w0, w1), body = rectOf(o, u, r, -W / 2 + 0.5, W / 2 - 0.5, wb, w1);
      const R = unflat(plot);
      const clash = outBuildings.some((q) => !q.gone && (KEEP.has(q.s) || q.civic) && unflat(q.p).some((pt) => pointInRing(pt, R)));
      if (intrusion(body).d <= STREET_TOL && intrusion(plot).d <= 1.0 && !clash) placed = { plot, body, wb, w1, w0 };
      else if (slide === -9) { W -= 3; D = Math.max(8, D - 1); F = Math.max(site.k === 1 ? 4 : 6, F - 1); }
    }
    if (!placed) { out.push(`${site.name} 放不下`); continue; }
    // Clear the plot: buildings and houses whose centres are in it, the frontage's street walls.
    let cleared = 0;
    if (placed.plot) {
      const R = unflat(placed.plot);
      for (const b of outBuildings) if (!b.gone && !KEEP.has(b.s) && !b.civic && pointInRing(ringCentre(b.p), R)) { b.gone = true; cleared++; }
      for (const h of outHouses) if (!h.gone && pointInRing([h[0], h[1]], R)) { h.gone = true; cleared++; }
      const fw = frontage.walls;
      for (let i = fw.length - 5; i >= 0; i -= 5) if (pointInRing([(fw[i] + fw[i + 2]) / 2, (fw[i + 1] + fw[i + 3]) / 2], R)) fw.splice(i, 5);
      civicSites.push(placed.plot);
      outBuildings.push({ p: placed.body, h: H, s: STYLE.MODERN, ns: 1, wt: 1, civic: true });
    }
    // The facade: the body's street side, a→b with the street on its right.
    const half = W / 2 - 0.5;
    let a = [o[0] + u[0] * -half + r[0] * placed.wb, o[1] + u[1] * -half + r[1] * placed.wb], c = [o[0] + u[0] * half + r[0] * placed.wb, o[1] + u[1] * half + r[1] * placed.wb];
    // Right of a→b is (dy, -dx): that must point back to the street (-r).
    if ((c[1] - a[1]) * -r[0] + -(c[0] - a[0]) * -r[1] < 0) [a, c] = [c, a];
    const rec = { k: site.k, n: nameIndex(site.name), f: [...a, ...c].map(r1), h: H, d: r1(F + 0.3) };
    if (site.look) rec.l = site.look;
    if (site.wall) rec.w = 1;
    duty.push(rec);
    // The duty vehicles in the forecourt, nose along the street, side by side from the middle.
    const fu = [(c[0] - a[0]) / (2 * half), (c[1] - a[1]) / (2 * half)];
    let parked = 0;
    const slots = site.cars.length === 1 ? [0] : [-4, 4, -11, 11];
    site.cars.forEach((kind, i) => {
      const su = slots[i], hl = kind === 1 ? 2.5 : 3.2;
      if (Math.abs(su) + hl > half) return;
      // (A forecourt under 5 m leaves no room to get in at the door beside the wall: none parked there, 大石头巷.)
      const wc = placed.wb - (kind === 1 ? 2.4 : 2.7);
      if (placed.wb - placed.w0 < 5 || wc - 1.3 < placed.w0) return;
      const cx = o[0] + u[0] * su + r[0] * wc, cy = o[1] + u[1] * su + r[1] * wc;
      dutyCars.push(r1(cx), r1(cy), Math.round(Math.atan2(fu[1], fu[0]) * 1000) / 1000, kind);
      parked++;
    });
    // On the minimap and in the corner's place name when near (not on the T tour).
    pois.push({ n: rec.n, x: r1((a[0] + c[0]) / 2 - r[0] * 2), y: r1((a[1] + c[1]) / 2 - r[1] * 2), k: 'duty' });
    // Nothing of the streetscape's in the forecourt (trees, lamps, parked bikes and cars).
    civicKeepOut.push(rectOf(o, u, r, -W / 2, W / 2, placed.w0 - 0.2, placed.wb));
    out.push(`${site.name} ${placed.onTable ? `挂在现实表的楼 ${placed.onTable} 上、` : ''}${Math.round(W)}×${Math.round(D)} m、${H} m 高、门前 ${r1(F)} m、清掉 ${cleared}、停车 ${parked}/${site.cars.length}`);
  }
  log(`[mini] 医院派出所消防站 (B76): ${out.join('；')}`);
}
// No house standing in the water (invariants.mjs 楼压水面, T47): a plain building or an infill house whose footprint is
// over a quarter in a river, canal, moat or pond goes (the squeeze had pushed filler houses off the moat's and the
// canals' banks). A house on the bank with its back wall at the edge keeps; a 现实表 house (tr), a named one, a garden
// pavilion or a block over a lane (lf) is not dropped here: the invariant lists it.
{
  const wetNow = new Raster(bounds, 0.5);
  for (const w of waterPolys) wetNow.fill([w.p, ...(w.hl ?? [])]);
  // (And the rivers drawn as lines, their width: the moat's south reach and the canals, as terrain.ts's water mask.)
  for (const l of waterLines) for (let i = 0; i + 3 < l.p.length; i += 2) wetNow.scanSeg(...l.p.slice(i, i + 4), l.w / 2, (k) => { wetNow.a[k] = 1; });
  const wetShare = (ring) => { let all = 0, n = 0; wetNow.scanRings([ring], (k) => { all++; if (wetNow.a[k]) n++; }); return { n: n * 0.25, share: all ? n / all : 0 }; };
  const tooWet = (ring) => { const w = wetShare(ring); return w.n >= 4 && w.share > 0.25; };
  let blocks = 0, houses = 0;
  for (const b of outBuildings) if (!b.gone && !b.tr && b.n == null && !b.lf && b.s !== STYLE.PAVILION && tooWet(b.p)) { b.gone = true; blocks++; }
  for (const h of outHouses) if (!h.gone && tooWet(boxRing(h[0], h[1], h[2], h[3], h[4]))) { h.gone = true; houses++; }
  log(`[mini] 压在水面上的楼去掉 ${blocks} 栋、小屋 ${houses} 间`);
}
// DICE_DROP=x,y (compact-map metres): drop the plain building nearest there, to see the rest of the town keep its
// dice (scripts/dice-stable.mjs, ISSUES B134).
if (process.env.DICE_DROP) {
  const [qx, qy] = process.env.DICE_DROP.split(',').map(Number);
  let best = null;
  for (const b of outBuildings) { if (b.gone || b.n != null || b.civic) continue; const [cx, cy] = ringCentre(b.p); const d = Math.hypot(cx - qx, cy - qy); if (!best || d < best.d) best = { b, d, c: [cx, cy] }; }
  best.b.gone = true; log(`[mini] DICE_DROP 删了 (${best.c.map((v) => v.toFixed(1))}) 序号 ${outBuildings.indexOf(best.b)}/${outBuildings.length}`);
}
const streetBuildings = outBuildings.map((b, i) => {
  b.p = ccw(b.p);
  return { id: i + 1, ring: unflat(b.p), holes: (b.hl ?? []).map(unflat), style: b.s, h: b.h, name: nameOf(b.n) || undefined, noShops: b.ns === 1, closed: b.cl === 1, openShops: b.so === 1, ...(b.tr ? { ownStreet: b.tr.slice(0, b.tr.indexOf(':')) } : {}), blank: b.bw === 1, keepStyle: !!b.tr, lifted: !!b.lf, out: b, ...(b.rh === 1 ? { zone: '仁恒仓街' } : {}), ...(b.d2cut ? { late: true } : {}) };
}).filter((sb) => !sb.out.gone);
const streetHouses = outHouses.map(([cx, cy, ang, hl, hw, h], i) => ({
  id: 1e6 + i, ring: unflat(boxRing(cx, cy, ang, hl, hw)), holes: [], style: STYLE.TRADITIONAL, h, obb: [cx, cy, ang, hl, hw], gone: outHouses[i].gone, ...(outHouses[i].d2cut ? { late: true } : {}),
})).filter((sh) => !sh.gone);
// (仁恒仓街's cleared buildings and houses go now they're numbered.)
for (const list of [outBuildings, outHouses]) for (let i = list.length - 1; i >= 0; i--) if (list[i].gone) list.splice(i, 1);
// The real shops (OSM), moved to where their walls went, keep their places as in the full-size
// map; the other shops are drawn again here from each area's mix (lib/shopAssign.mjs).
lap('buildStreetscape 及店名');
const street = buildStreetscape([...streetBuildings, ...streetHouses], {
  roads: kept,
  waterPolys: waterPolys.map((w) => ({ ring: unflat(w.p) })),
  waterLines,
  green: green.map((g) => ({ ring: unflat(g.p), k: g.k })),
  rawElements: raw.elements,
  project: (el) => fromLonLat(el.lon, el.lat),
  // Which shop goes where goes by street name and by real places (lib/shopAssign.mjs); distances shrink with the blocks.
  streetName: (r) => nameOf(r.n) || null,
  // (And by the 现实表's key, an unnamed lane's sk too: whose own street a table's house faces, B146.)
  tableKey: (r) => keyOf(r) || null,
  locate: ([lon, lat]) => fromLonLat(lon, lat),
  playable: inTownNew,
  // (The street walls along the fronts, 2 m pieces: no shop opens behind one, R43.)
  streetWalls: frontage.walls,
  // (And the city walls, 阊门's and 相门's: half as thick as CITY_WALL.foot in landmarkGates.ts, and a stride; the gates'
  // bases and towers (gateGround); the garden walls.)
  cityWalls: [...cityWalls.map((l) => ({ p: l, reach: CITY_WALL_FOOT + 0.35 })), ...wallStairLines.map((l) => ({ p: l, reach: WALL_STAIR.width / 2 + 0.35 })), ...gardenWalls.map((l) => ({ p: l, reach: 0.5 }))],
  blockedAt: (x, y) => gateGround.get(x, y) !== 0,
  scale: 0.6,
  laneMouth: 30,
  // Lanes lined with shops all the way (百度全景 2014-2022, ISSUES B36): round 观前街, 人民路 and 十全街.
  shopLanes: new Set(['邵磨针巷', '富仁坊巷', '吴趋坊', '定慧寺巷', '八宝街', '碧凤坊', '乔司空巷', '旧学前', '嘉馀坊', '珍珠弄',
    '施相公弄', '平安坊', '闾巷', '憩桥巷', '吉由巷', '诗巷', '塔倪巷', '大井巷', '观巷', '九胜巷', '蔡汇河头']),
  // Nearly every street-facing ground floor is a shop. Not in the lanes: they are white walls and houses, the
  // odd shop near where they open onto a street (百度全景 2014-2022, ISSUES B36).
  shopChance: {
    [STYLE.TRADITIONAL]: [0.95, 0.95, 0.15, 1, 0],
    [STYLE.MODERN]: [0.9, 0.9, 0.15, 1, 0],
    [STYLE.COMMERCIAL]: [1, 1, 1, 1, 0],
  },
});
/** Lantern lamps ([x, y, armAngle] each): 干将河's banks and the 乐桥 cutting. */
let lanterns = [];
// Nothing stands inside a bus shelter.
{
  const clearOfStops = (x, y) => !stopList.some((st) => Math.abs(st.x - x) < 6 && Math.abs(st.y - y) < 6 && Math.hypot(st.x - x, st.y - y) < 5.5);
  const filter = (arr, stride) => {
    const out = [];
    for (let i = 0; i + stride - 1 < arr.length; i += stride) if (clearOfStops(arr[i], arr[i + 1])) out.push(...arr.slice(i, i + stride));
    return out;
  };
  // The street and canal trees the streetscape put on 干将河's banks give way to the willows and
  // the replanting; none grow along the 乐桥 cutting. The street lamps on the banks and along the
  // cutting give way to the lantern lamps.
  const banks = new Raster(gridBounds, 0.5);
  for (const ring of bankStrips) banks.fill([ring], 1, 1);
  const offBanks = [];
  for (let i = 0; i + TREE_STRIDE - 1 < street.trees.length; i += TREE_STRIDE) {
    const x = street.trees[i], y = street.trees[i + 1];
    if (!banks.get(x, y) && !inLeqiao(x, y)) offBanks.push(...street.trees.slice(i, i + TREE_STRIDE));
  }
  street.trees = filter([...offBanks, ...bankTrees, ...bankPlants, ...gardenTrees], TREE_STRIDE);
  // No tree stands on a carriageway, and none on a bridge (whose deck is wider than its road). A pedestrian street
  // with a row of its own (宫巷, STREET_TREES) keeps it where no cars go: the trees stand in its paving (ISSUES G10).
  // South of 碧凤坊 cars drive one way down 宫巷, in a lane about 6 m wide in the middle of the paving with cars parked
  // either side (全景 2016-19): only that lane is kept clear (PAVED_CAR_LANE, as src/dev/checks.ts; R43).
  const decks = new Raster(gridBounds, 0.5);
  for (const r of kept) {
    const paved = r.s === STD.PEDESTRIAN && r.pt >= 0 && !r.b;
    if (paved && r.o) decks.strokeLine(r.p, Math.min(r.w / 2, PAVED_CAR_LANE / 2) + 0.2);
    else if (!paved) decks.strokeLine(r.p, r.w / 2 + (r.b ? 1.6 : 0.2));
  }
  street.trees = street.trees.filter((_, i, arr) => !decks.get(arr[i - (i % TREE_STRIDE)], arr[i - (i % TREE_STRIDE) + 1]) && !onMoatDeck(arr[i - (i % TREE_STRIDE)], arr[i - (i % TREE_STRIDE) + 1]));
  street.lamps = filter(street.lamps, 3).filter((_, i, arr) => !inLeqiao(arr[i - (i % 3)], arr[i - (i % 3) + 1]) && !banks.get(arr[i - (i % 3)], arr[i - (i % 3) + 1]));
  // Lantern lamps along the top of the 乐桥 cutting's outer walls, between the balustrade and the slip road.
  const cutLanterns = [];
  for (const r of kept) {
    if (!r.u) continue;
    const pts = unflat(r.p);
    if (r.o < 0) pts.reverse();
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1], L = Math.hypot(bx - ax, by - ay);
      if (L < 1) continue;
      const tx = (bx - ax) / L, ty = (by - ay) / L, off = r.w / 2 + 0.35 + 1.45;
      for (let t = L / 2 % 22; t < L; t += 22) {
        const x = ax + tx * t + ty * off, y = ay + ty * t - tx * off;
        if (decks.get(x, y) || cutLanterns.some((_, k) => k % 3 === 0 && Math.hypot(cutLanterns[k] - x, cutLanterns[k + 1] - y) < 12)) continue;
        cutLanterns.push(r1(x), r1(y), Math.round(Math.atan2(-tx, ty) * 1000) / 1000);
      }
    }
  }
  lanterns = filter([...bankLanterns, ...cutLanterns], 3).filter((_, i, arr) => !decks.get(arr[i - (i % 3)], arr[i - (i % 3) + 1]));
  // Lantern lamps down both sides of the pedestrian streets, 1.2 m in from the shopfronts, every 20 m
  // and staggered side to side; none where a street for traffic crosses, and none out in another paved
  // street a side street runs into (步行街 and 洙泗巷 into 观前街: their line goes on to its centre, R38).
  const traffic = new Raster(gridBounds, 0.5);
  for (const r of kept) if (r.k <= 2) traffic.strokeLine(r.p, r.w / 2 + 2.5);
  const pavedRoads = kept.filter((r) => (r.s === STD.PEDESTRIAN || r.s === STD.STONE || r.s === STD.OLD_LANE) && !r.b);
  const inOtherPaved = (x, y, r) => pavedRoads.some((o) => {
    if (o === r || (o.n != null && o.n >= 0 && o.n === r.n)) return false;
    for (let i = 0; i + 3 < o.p.length; i += 2) if (closestOnSegment(x, y, o.p[i], o.p[i + 1], o.p[i + 2], o.p[i + 3])[2] < o.w / 2 - 0.6) return true;
    return false;
  });
  const pedLanterns = [];
  for (const r of kept) {
    if (r.s !== STD.PEDESTRIAN || r.b || r.w < 6) continue;
    const pts = unflat(r.p), off = r.w / 2 - 1.2;
    for (const side of [1, -1]) {
      let carry = side > 0 ? 6 : 16;
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1], L = Math.hypot(bx - ax, by - ay);
        if (L < 0.5) continue;
        const tx = (bx - ax) / L, ty = (by - ay) / L;
        for (let t = carry; t < L; t += 20) {
          const x = ax + tx * t - ty * off * side, y = ay + ty * t + tx * off * side;
          if (!traffic.get(x, y) && !wet.get(x, y) && !inOtherPaved(x, y, r)) pedLanterns.push(r1(x), r1(y), Math.round(Math.atan2(tx * side, -ty * side) * 1000) / 1000);
        }
        carry = (((carry - L) % 20) + 20) % 20;
      }
    }
  }
  lanterns.push(...filter(pedLanterns, 3));
  // 观前街's big round planters (each a young tree in a red or green tub), down both sides 2.6 m in from
  // the shopfronts, every 24 m, between the lanterns; none on its bridge or where traffic crosses.
  // 玄妙观's forecourt is open paving: nothing of the streetscape's stands on it.
  const inCourt = (x, y) => gqCourt.some((ring) => pointInRing([x, y], unflat(ring)));
  const offCourt = (arr, stride) => arr.filter((_, i) => !inCourt(arr[i - (i % stride)], arr[i - (i % stride) + 1]));
  street.trees = offCourt(street.trees, TREE_STRIDE);
  street.lamps = offCourt(street.lamps, 3);
  street.vehicles = offCourt(street.vehicles, 5);
  lanterns = offCourt(lanterns, 3);
  // 桃花坞大街 west of 中街路 is lit by 宫灯 lamps, two square lanterns on a short cross-arm along the kerb (全景 2022-09
  // #7, #9, #13, #16; B3 road re-sweep): its street lamps become lantern lamps, the arm turned along the street.
  {
    const tw = kept.filter((r) => nameOf(r.n) === '桃花坞大街' && r.o && r.s !== 3 && !r.b);
    const keepL = [];
    let n = 0;
    for (let i = 0; i + 2 < street.lamps.length; i += 3) {
      const [x, y, a] = street.lamps.slice(i, i + 3);
      const near = tw.some((r) => { for (let j = 0; j + 3 < r.p.length; j += 2) if (closestOnSegment(x, y, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3])[2] < r.w / 2 + 4.5) return true; return false; });
      if (near) { lanterns.push(x, y, Math.round((a + Math.PI / 2) * 1000) / 1000); n++; } else keepL.push(x, y, a);
    }
    street.lamps = keepL;
    log(`[mini] 桃花坞大街宫灯路灯 ${n} 盏`);
  }
  let planters = 0;
  for (const r of kept) {
    if (nameOf(r.n) !== '观前街' || r.b || r.k !== 3) continue;
    const pts = unflat(r.p), off = r.w / 2 - 2.6;
    for (const side of [1, -1]) {
      let carry = side > 0 ? 16 : 4;
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1], L = Math.hypot(bx - ax, by - ay);
        if (L < 0.5) continue;
        const tx = (bx - ax) / L, ty = (by - ay) / L;
        for (let t = carry; t < L; t += 24) {
          const x = ax + tx * t - ty * off * side, y = ay + ty * t + tx * off * side;
          if (traffic.get(x, y) || wet.get(x, y) || inCourt(x, y)) continue;
          street.trees.push(r1(x), r1(y), Math.round((0.9 + hash01(Math.round(x * 13 + y * 7)) * 0.25) * 100) / 100, TREE.PLANTER);
          planters++;
        }
        carry = (((carry - L) % 24) + 24) % 24;
      }
    }
  }
  street.trees.push(...gqTrees);
  log(`[mini] 观前街: ${planters} planters`);
  // 相门广场: the lawn's trees go; young camphors stand in rows across the paving, each in a low square
  // granite planter (pavedStreets.ts draws them).
  if (xiangmenSquare) {
    const sq = unflat(xiangmenSquare), inSq = (x, y) => pointInRing([x, y], sq);
    street.trees = street.trees.filter((_, i, arr) => !inSq(arr[i - (i % TREE_STRIDE)], arr[i - (i % TREE_STRIDE) + 1]));
    street.lamps = street.lamps.filter((_, i, arr) => !inSq(arr[i - (i % 3)], arr[i - (i % 3) + 1]));
    const { gap, inset } = XIANGMEN_SQUARE;
    // In rows square to 干将东路 (the square's longest edge).
    let ang = 0, longest = 0;
    for (let i = 0; i < sq.length; i++) {
      const [ax, ay] = sq[i], [bx, by] = sq[(i + 1) % sq.length], L = Math.hypot(bx - ax, by - ay);
      if (L > longest) { longest = L; ang = Math.atan2(by - ay, bx - ax); }
    }
    const c = Math.cos(ang), sn = Math.sin(ang), [ox, oy] = sq[0];
    const edgeDist = (x, y) => Math.min(...sq.map((p, i) => closestOnSegment(x, y, p[0], p[1], sq[(i + 1) % sq.length][0], sq[(i + 1) % sq.length][1])[2]));
    let n = 0;
    for (let u = -200; u <= 200; u += gap) for (let v = -200; v <= 200; v += gap) {
      const x = ox + u * c - v * sn, y = oy + u * sn + v * c;
      if (!inSq(x, y) || edgeDist(x, y) < inset || wet.get(x, y) || traffic.get(x, y) || gateGround.get(x, y)) continue;
      street.trees.push(r1(x), r1(y), Math.round((0.55 + hash01(Math.round(x * 13 + y * 7)) * 0.15) * 100) / 100, TREE.CAMPHOR);
      n++;
    }
    log(`[mini] 相门广场: ${n} trees in planters`);
  }
  // 仁恒仓街's square: its grove of camphors, close set (the satellite); nothing else of the streetscape's on it.
  if (renhengSquare) {
    const sq = unflat(renhengSquare), inSq = (x, y) => pointInRing([x, y], sq);
    street.trees = street.trees.filter((_, i, arr) => !inSq(arr[i - (i % TREE_STRIDE)], arr[i - (i % TREE_STRIDE) + 1]));
    street.lamps = street.lamps.filter((_, i, arr) => !inSq(arr[i - (i % 3)], arr[i - (i % 3) + 1]));
    street.vehicles = street.vehicles.filter((_, i, arr) => !inSq(arr[i - (i % 5)], arr[i - (i % 5) + 1]));
    const { at: [gx, gy], r } = renhengGrove;
    let n = 0;
    for (let dx = -r; dx <= r; dx += 4) for (let dy = -r; dy <= r; dy += 4) {
      const j = hash01(Math.round((gx + dx) * 7) * 131 + Math.round((gy + dy) * 7));
      const x = gx + dx + (j - 0.5) * 1.6, y = gy + dy + (hash01(j * 1e6) - 0.5) * 1.6;
      if (Math.hypot(x - gx, y - gy) > r || !inSq(x, y) || traffic.get(x, y)) continue;
      street.trees.push(r1(x), r1(y), Math.round((0.75 + j * 0.25) * 100) / 100, TREE.CAMPHOR);
      n++;
    }
    log(`[mini] 仁恒仓街 square: ${n} trees in the grove`);
  }
  // The landmarks made again (B60): nothing of the streetscape's on their squares, tracks and courtyards; their own trees.
  if (civicKeepOut.length) {
    const rings = civicKeepOut.map(unflat), inside = (x, y) => rings.some((R) => pointInRing([x, y], R));
    street.trees = street.trees.filter((_, i, arr) => !inside(arr[i - (i % TREE_STRIDE)], arr[i - (i % TREE_STRIDE) + 1]));
    street.lamps = street.lamps.filter((_, i, arr) => !inside(arr[i - (i % 3)], arr[i - (i % 3) + 1]));
    street.vehicles = street.vehicles.filter((_, i, arr) => !inside(arr[i - (i % 5)], arr[i - (i % 5) + 1]));
  }
  street.trees.push(...civicTrees, ...pingjiangTrees);
  // Nothing stands on 相门's wall or in 苏州大学's forecourt, but the old ginkgo by the gatehouse.
  const offGates = (arr, stride) => arr.filter((_, i) => !gateGround.get(arr[i - (i % stride)], arr[i - (i % stride) + 1]));
  street.trees = offGates(street.trees, TREE_STRIDE);
  street.lamps = offGates(street.lamps, 3);
  street.vehicles = offGates(street.vehicles, 5);
  lanterns = offGates(lanterns, 3);
  if (sudaGate) {
    const { x, y, ang } = sudaGate, c = Math.cos(ang), sn = Math.sin(ang), u = -(SUDA.drive / 2 + 10), w = -2;
    street.trees.push(r1(x + c * u - sn * w), r1(y + sn * u + c * w), 1.15, TREE.GINKGO);
  }
  log(`[mini] lantern lamps: ${bankLanterns.length / 3} on 干将河's banks, ${cutLanterns.length / 3} along the 乐桥 cutting, ${pedLanterns.length / 3} down the pedestrian streets`);
  street.vehicles = filter(street.vehicles, 5);
  // Nor in a garden wall.
  const walls = new Raster(gridBounds, 0.5);
  for (const w of gardenWalls) walls.strokeLine(w, 1);
  const offWalls = (arr, stride) => {
    const out = [];
    for (let i = 0; i + stride - 1 < arr.length; i += stride) if (!walls.get(arr[i], arr[i + 1])) out.push(...arr.slice(i, i + stride));
    return out;
  };
  street.trees = offWalls(street.trees, TREE_STRIDE);
  // Nor in a rockery (the garden planting already keeps clear of them; the parks' doesn't).
  const onRock = (x, y) => { for (let i = 0; i + 4 < rockeries.length; i += 5) if (Math.hypot(rockeries[i] - x, rockeries[i + 1] - y) < rockeries[i + 2] + 0.5) return true; return false; };
  street.trees = street.trees.filter((_, i, arr) => !onRock(arr[i - (i % TREE_STRIDE)], arr[i - (i % TREE_STRIDE) + 1]));
  street.lamps = offWalls(street.lamps, 3);
  street.vehicles = offWalls(street.vehicles, 5);
  // Along the planted belts the trees and lamps stand in the belt (planted by the game, greenBelts.ts),
  // not on the pavement; some stretches have none at all.
  // The streets whose kerb lamps are lantern lamps (kl: 人民路, 道前街, 百度全景 2021-22; ISSUES B58) have
  // them in place of the plain lamps, bare pavements notwithstanding (where there are belts, the lamps are in them).
  const kerbLamps = new Raster(gridBounds, 0.5);
  for (const r of kept) if (r.kl && !r.v) kerbLamps.strokeLine(r.p, r.w / 2 + 1.2);
  // (第 9 步能盖: a 路面表's 路灯 by stretch, over the way's kl: a lamp by a stretch of 宫灯 is a lantern lamp, by one of
  // 普通 a plain lamp, by one of 无 none. A lamp goes by the nearest way's stretch, within its pavement.)
  const tabled = roadTableStretches(kept);
  const tableLamp = (x, y) => {
    let best = null;
    for (const [way, list] of tabled) {
      // (Not the cutting's ways, down below the street (R70): its lamps are up on the street's.)
      if (way.u) continue;
      const at = roadArcAt(way.p, x, y), reach = way.w / 2 + frontOf(way) + 1.5;
      if (at.d > reach || (best && at.d - way.w / 2 >= best.edge)) continue;
      const st = list.find((q) => at.s >= q.from - 0.5 && at.s <= q.to + 0.5);
      best = { edge: at.d - way.w / 2, lamp: st?.lamp ?? null };
    }
    if (!best?.lamp) return null;
    // (Not a cross street's lamp: no other way nearer.)
    for (const r of kept) {
      if (tabled.has(r) || r.u || Math.abs(r.p[0] - x) > 400 || Math.abs(r.p[1] - y) > 400) continue;
      if (roadArcAt(r.p, x, y).d - r.w / 2 < best.edge - 0.5) return null;
    }
    return best.lamp;
  };
  const plainLamps = [];
  let kerbLanterns = 0, byTable = 0, dropped = 0;
  for (let i = 0; i + 2 < street.lamps.length; i += 3) {
    const lamp = street.lamps.slice(i, i + 3), want = tabled.size ? tableLamp(lamp[0], lamp[1]) : null;
    if (want) byTable++;
    if (want === '无') { dropped++; continue; }
    if (want === '宫灯' || (!want && kerbLamps.get(lamp[0], lamp[1]))) { lanterns.push(...lamp); kerbLanterns++; } else plainLamps.push(...lamp);
  }
  street.lamps = plainLamps;
  // (A stretch of 宫灯 or 普通 with no lamp along it — a lane's, which the streetscape never lit: lamps every 25 m down
  // it, at the back of its pavement or against its walls, the side kept clear of buildings and other carriageways.)
  let tableLit = 0;
  {
    const solidL = new Raster(gridBounds, 0.5);
    for (const b of outBuildings) solidL.fill([b.p], 1, 0.1);
    for (const [cx, cy, ang, hl, hw] of outHouses) solidL.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.1);
    const carriage = new Raster(gridBounds, 0.5);
    for (const r of kept) if (r.k <= 3 && !r.u) carriage.strokeLine(r.p, r.w / 2 + 0.15);
    // (Only a lamp of the kind the stretch wants counts: a cross street's of the other kind doesn't light it.)
    // (Nor a cross street's lamp: one nearer another named street's kerb than this way's, as the check reads it.)
    const named = kept.filter((o) => nameOf(o.n) && !o.u && o.k <= 3);
    const ownLamp = (way, lx, ly) => {
      const own = roadArcAt(way.p, lx, ly).d - way.w / 2;
      return !named.some((o) => nameOf(o.n) !== nameOf(way.n) && Math.abs(o.p[0] - lx) < 800 && roadArcAt(o.p, lx, ly).d - o.w / 2 < own + 0.5);
    };
    const lit = (x, y, R, arr, way) => {
      for (let i = 0; i + 2 < arr.length; i += 3) if (Math.abs(arr[i] - x) < R && Math.abs(arr[i + 1] - y) < R && Math.hypot(arr[i] - x, arr[i + 1] - y) < R && ownLamp(way, arr[i], arr[i + 1])) return true;
      return false;
    };
    const pointAt = (p, s) => {
      let t = 0;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const L = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
        if (t + L >= s || i + 4 >= p.length) { const f = L ? Math.min(1, Math.max(0, (s - t) / L)) : 0; return [p[i] + (p[i + 2] - p[i]) * f, p[i + 1] + (p[i + 3] - p[i + 1]) * f, (p[i + 2] - p[i]) / (L || 1), (p[i + 3] - p[i + 1]) / (L || 1)]; }
        t += L;
      }
      return [p[0], p[1], 1, 0];
    };
    for (const [way, list] of tabled) {
      if (way.u) continue;
      for (const q of list) {
        if (q.lamp !== '宫灯' && q.lamp !== '普通') continue;
        const len = q.to - q.from, n = Math.max(1, Math.round(len / 25)), arr = q.lamp === '宫灯' ? lanterns : street.lamps;
        for (let k = 0; k < n; k++) {
          const s0 = q.from + (len * (k + 0.5)) / n;
          if (lit(...pointAt(way.p, s0).slice(0, 2), 14, arr, way)) continue;
          // (The middle of its share first, then nearer its ends; either side; a short stretch at a junction mouth has
          // the cross street's carriageway over most of it.)
          let done = false;
          for (const f of [0, 0.25, -0.25, 0.45, -0.45]) {
            const [px, py, tx, ty] = pointAt(way.p, s0 + (f * len) / n);
            const back = way.w / 2 + Math.max(0.25, frontOf(way) - 0.35);
            for (const side of k % 2 ? [-1, 1] : [1, -1]) {
              const x = px - ty * back * side, y = py + tx * back * side;
              if (carriage.get(x, y) || solidL.get(x, y) || !ownLamp(way, x, y)) continue;
              const ang = Math.round(Math.atan2(-tx * side, ty * side) * 1000) / 1000;
              arr.push(r1(x), r1(y), ang);
              tableLit++;
              done = true;
              break;
            }
            if (done) break;
          }
        }
      }
    }
  }
  log(`[mini] ${kerbLanterns} lantern lamps at the kerbs (路面表 ${byTable} lamps by their stretch, ${dropped} left out, ${tableLit} put up where a stretch had none)`);
  // 行道树 by row (R65): a side the table has 无 loses the street trees standing along it (on its pavement or at its
  // back, as the check looks); a side with a kind, where none of that kind stands near, has its trees made that kind,
  // or, with none at all, a row of it planted every 8 m at the back of its kerb, clear of buildings, carriageways and
  // other streets' corners. Before the 现实表's 树 rows are answered (SWEEP_FINDS), so a corner tree a 现实表 wants
  // and a 路面表 takes off a pavement is put back where it stands.
  {
    const { parseTrees, AXIS_SIDES: SIDES2, readRoadTable } = await import('./lib/roadTable.mjs');
    const { streetAxis: axisOf } = await import('./lib/roadCheck.mjs');
    const KIND = { 法桐: TREE.PLANE_STREET, 香樟: TREE.CAMPHOR_STREET, 银杏: TREE.GINKGO_GOLD_STREET, 杂树: TREE.MAPLE };
    const NAME = { [TREE.PLANE]: '法桐', [TREE.PLANE_STREET]: '法桐', [TREE.CAMPHOR]: '香樟', [TREE.CAMPHOR_STREET]: '香樟', [TREE.GINKGO]: '银杏', [TREE.GINKGO_GOLD]: '银杏', [TREE.GINKGO_GOLD_STREET]: '银杏' };
    const nameOfTree = (k) => NAME[k] ?? '杂树';
    const solidT = new Raster(gridBounds, 0.5);
    const wetT = new Raster(gridBounds, 0.5);
    for (const w of waterPolys) wetT.fill([w.p, ...(w.hl ?? [])]);
    for (const b of outBuildings) solidT.fill([b.p], 1, 0.6);
    for (const [cx, cy, ang, hl, hw] of outHouses) solidT.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.6);
    const carriageT = new Raster(gridBounds, 0.5);
    for (const r of kept) if (r.k <= 3 && !r.u) carriageT.strokeLine(r.p, r.w / 2 + 0.4);
    const carriageTight = new Raster(gridBounds, 0.25);
    for (const r of kept) if (r.k <= 3 && !r.u) carriageTight.strokeLine(r.p, r.w / 2 + 0.15);
    const m = { roads: kept, names, trees: street.trees, lamps: street.lamps, lanterns, amenities: [] };
    const drop = new Set(), rekind = new Map(), planted = [], EARLY = true, AMEN_T = null;
    const key = (q) => `${q[0]},${q[1]}`;
    for (const [cell, road] of ROAD_TABLE_LIST) {
      const T = roadTableParts(PANO_CORE, road, `docs/sweep/${cell}-${road}-路面.tsv`);
      if (T.error) continue;
      // (Each axis's rows along their own leg: an L-shaped lane's, T46.)
      for (const { axis, rows, mixed } of T.parts) {
      const Gof = rowRoadAtNow(m, PANO_CORE, road, { axis, mixed }, cell);
      if (Gof({}).error) continue;
      const [plus, minus] = SIDES2[axis];
      for (const r of rows) {
        const G = Gof(r);
        if (G.error) continue;
        const tv = parseTrees(r.行道树);
        if (!tv) continue;
        const a = Math.min(+r.x从, +r.x到), b = Math.max(+r.x从, +r.x到);
        const inside = G.sideThings(G.trees, a, b, TREE_SLACK), near = G.sideThings(G.trees, a - 6, b + 6, TREE_SLACK);
        for (const side of [plus, minus]) {
          const want = tv.both ?? tv[side];
          if (want == null) continue;
          if (want === '无') { for (const q of inside[side]) drop.add(key(q)); continue; }
          if (EARLY) continue;
          if (near[side].some((q) => nameOfTree(q[3]) === want && !rekind.has(key(q))) || [...near[side]].some((q) => rekind.get(key(q)) === KIND[want])) continue;
          if (inside[side].length) { for (const q of inside[side]) rekind.set(key(q), KIND[want]); continue; }
          const sg = side === plus ? 1 : -1;
          // (Where the spot is taken — a corner, a house, another carriageway, the water — a little way along, as far
          // as the check looks past the row's ends (6 m), and nearer the kerb or further back: 临顿路's row by 碧凤坊's
          // mouth, E5.)
          const why = {}, miss = (k) => { why[k] = (why[k] ?? 0) + 1; };
          let put = 0;
          const mine = [], first = a + Math.min(4, (b - a) / 2), steps = [];
          // (Tried every 2 table metres, planted 6.5 m from the row's last one on the compact map: every 8 table metres
          // the warp had them under 2 m apart, 人民路 by (-80,-304), R77. Where none went in, the old search, every 8 m a little either way:
          // a row shorter than 6.5 m keeps one.)
          for (let t0 = first; t0 <= Math.max(b - 2, first); t0 += 2) steps.push(t0);
          for (let pass = 0; pass < 2 && !(pass && put); pass++) for (const t0 of pass ? steps.filter((_, i) => i % 4 === 0) : steps) {
            let ok = false;
            for (const dt of pass ? [0, 2, -2, 4, -4, 6, -6] : [0]) {
              const t = t0 + dt;
              if (t < a - 5 || t > b + 5) continue;
              const L = G.look(t);
              if (!L) { miss('look'); continue; }
              let edgeAt = 0;
              for (const w of L.W) edgeAt = Math.max(edgeAt, sg * w.off + w.r.w / 2);
              // (Within the pavement's back and 0.2 m, where the check looks: a lane with no pavement to speak of has
              // them at its edge, 落瓜桥下塘's riverside camphors, E5.)
              // (0.7 m off the kerb where the pavement is 2.5 m or more, the pit at the kerb and the walk behind it free (no
              // further than 0.8, a trunk and a body clear of the 1.45 m line on a 小马路, invariants 7); on a narrow one a
              // third of it; or at the pavement's back, R77.)
              const fo = frontOf(L.r), base = fo >= 2.5 ? 0.7 : Math.max(0.3, Math.min(0.5, fo / 3));
              for (const o of fo >= 0.6 ? [base, base - 0.2, base + 0.1, Math.max(base, fo - 0.4)].filter((v) => v > 0.25 && v <= fo + 0.2) : [Math.max(0.3, fo + 0.1)]) {
                const x = L.P[0] + L.N[0] * sg * (edgeAt + o), y = L.P[1] + L.N[1] * sg * (edgeAt + o);
                if (mine.some((q) => Math.hypot(q[0] - x, q[1] - y) < 6.5)) { miss('spacing'); continue; }
                if (AMEN_T?.get(x, y)) { miss('amenity'); continue; }
                if (solidT.get(x, y)) { miss('house'); continue; }
                if ((o < 0.6 ? carriageTight : carriageT).get(x, y)) { miss('road'); continue; }
                if (wetT.get(x, y)) { miss('water'); continue; }
                // (Not at a corner, by another street's kerb: that street's ground.)
                if (kept.some((q) => keyOf(q) && keyOf(q) !== road && !q.u && q.k <= 3 && Math.abs(q.p[0] - x) < 600 && roadArcAt(q.p, x, y).d - q.w / 2 < 1.5)) { miss('corner'); continue; }
                // (Where the check finds it, on the row: off square to the street where the warp shears it (干将东路 by
                // 锦帆路) a tree put out from the look at the row's start stood nearer the look before it, past the row's
                // end, and the row still read 没有, D6 东 14, R70.)
                if (!G.sideThings([[x, y]], a - 6, b + 6, TREE_SLACK)[side].length || !G.ownThing([x, y])) { miss('unseen'); continue; }
                planted.push(r1(x), r1(y), 0.9, KIND[want]);
                mine.push([x, y]);
                ok = true;
                put++;
                break;
              }
              if (ok) break;
            }
          }
          if (!put) log(`[mini] 路面表行道树 ${cell}-${road} 第 ${r.line} 行${side}侧种不下：${JSON.stringify(why)}`);
        }
      }
      }
    }
    const before = street.trees.length / TREE_STRIDE, kept2 = [];
    for (let i = 0; i + TREE_STRIDE - 1 < street.trees.length; i += TREE_STRIDE) {
      const q = street.trees.slice(i, i + TREE_STRIDE), k = key(q);
      if (drop.has(k)) continue;
      if (rekind.has(k)) q[3] = rekind.get(k);
      for (const v of q) kept2.push(v);
    }
    street.trees.length = 0;
    for (const v of kept2) street.trees.push(v);
    for (const v of planted) street.trees.push(v);
    m.trees = street.trees;
    log(`[mini] 路面表行道树：去掉 ${before - kept2.length / TREE_STRIDE} 棵`);
  }

  // Nothing parked in a kerb hedge (kh: 新市路), where the shared bikes' rows would stand on other streets.
  const hedgeStrip = new Raster(gridBounds, 0.5), hedgeStreet = new Raster(gridBounds, 0.5);
  for (const r of kept) if (r.kh) { hedgeStrip.strokeLine(r.p, r.w / 2 + 1.8); hedgeStreet.strokeLine(r.p, r.w / 2); }
  street.vehicles = street.vehicles.filter((_, i, arr) => {
    const j = i - (i % 5), x = arr[j], y = arr[j + 1];
    return !hedgeStrip.get(x, y) || hedgeStreet.get(x, y);
  });
  // A car parked along the kerb is the old town's way (the user 11-08); one standing out in the lanes isn't: every corner
  // within 2.2 m of a carriageway's edge (KERB_PARKING in scripts/invariants.mjs, its invariant 1), or the car goes.
  {
    const deep = new Raster(gridBounds, 0.25);
    const STD = { Lane: 2, Pedestrian: 3, Stone: 4, OldLane: 5 };
    for (const r of kept) {
      const sd = r.s ?? (r.k === 3 ? STD.Stone : r.k);
      const car = r.k <= 2 && (sd <= STD.Lane || (r.k < 2 && sd === STD.Pedestrian));
      const half = sd === STD.Pedestrian && r.o ? Math.min(r.w / 2, 3) : r.w / 2;
      if (car && half - 2.2 > 0) deep.strokeLine(r.p, half - 2.2);
    }
    let dropped = 0;
    const out = [];
    for (let i = 0; i + 4 < street.vehicles.length; i += 5) {
      const [x, y, h, type] = street.vehicles.slice(i, i + 4);
      const c = Math.cos(h), sn = Math.sin(h), hl = type === 2 ? 5 : type === 0 ? 2.1 : 0.9, hw = type === 2 ? 1.25 : type === 0 ? 0.85 : 0.3;
      const inLane = [[0, 0], [hl, hw], [-hl, hw], [-hl, -hw], [hl, -hw]].some(([u, v]) => deep.get(x + u * c - v * sn, y + u * sn + v * c));
      if (inLane) dropped++;
      else out.push(...street.vehicles.slice(i, i + 5));
    }
    street.vehicles = out;
    log(`[mini] parked: ${dropped} standing out in the lanes left out`);
  }
  const pave = new Raster(gridBounds, 0.5), carriage = new Raster(gridBounds, 0.5);
  for (const r of roadProfiles.bare) { pave.strokeLine(r.p, r.w / 2 + 4.5); carriage.strokeLine(r.p, r.w / 2 - 0.3); }
  // (Potted plants by the shop doors stay.)
  const offPavement = (arr, stride) => {
    const out = [];
    for (let i = 0; i + stride - 1 < arr.length; i += stride) {
      if (!pave.get(arr[i], arr[i + 1]) || carriage.get(arr[i], arr[i + 1]) || (stride === TREE_STRIDE && arr[i + 3] === TREE.POT)) out.push(...arr.slice(i, i + stride));
    }
    return out;
  };
  street.trees = offPavement(street.trees, TREE_STRIDE);
  street.lamps = offPavement(street.lamps, 3);
  // 道前街's ginkgos stand at the back of a bare pavement, so they go in only now.
  street.trees.push(...offWalls(filter(riverTrees, TREE_STRIDE), TREE_STRIDE));
  lanterns.push(...offWalls(filter(riverLanterns, 3), 3));
}
log(`[mini] streetscape ${JSON.stringify(street.stats)}`);
// (现实表 houses the panorama has shops open in that got none, and why by wall: B146.)
if (street.blindHouses.length) log(`[mini] 现实表的楼朝自己那条街没有门窗 ${street.blindHouses.length} 栋：${street.blindHouses.join('；')}`);
if (street.ownOverLane?.length) log(`[mini] 现实表的楼朝自己的街、旁边的巷不算背街 ${street.ownOverLane.length} 面墙：${street.ownOverLane.join('；')}`);
if (street.shutShops.length) log(`[mini] 现实表店开的楼没开出店 ${street.shutShops.length} 栋：${street.shutShops.join('；')}`);

// The museum's name over its gate, and the forecourt kept clear of trees and parked bikes. (Since B126 the gate is
// 贝聿铭's as the panorama shows it, scenicGates.ts, the name on the white panel east of it: no board over the gate.)
if (museumGate) {
  const { x, y, ang, hl, hw } = museumGate;
  const c = Math.cos(ang), sn = Math.sin(ang);
  const NAME = '苏州博物馆';
  const height = 0.8, width = NAME.length * height * 0.78 + height * 0.9;
  // Front face at v = -hw - 0.25 (on the granite band); left to right as seen from the street is +u.
  const fx = x + sn * (hw + 0.25), fy = y - c * (hw + 0.25);
  let t = street.signTexts.indexOf(NAME);
  if (t < 0) { t = street.signTexts.length; street.signTexts.push(NAME); }
  if (!scenicGates.some((v, i) => i % 7 === 3 && v === 2)) street.signs.push(r1(fx - (c * width) / 2), r1(fy - (sn * width) / 2), r1(fx + (c * width) / 2), r1(fy + (sn * width) / 2), 5.0, height, 6, t);
  const inFront = (px, py) => {
    const du = (px - x) * c + (py - y) * sn, dv = -(px - x) * sn + (py - y) * c;
    return Math.abs(du) < hl + 2 && dv < 0 && dv > -hw - 9;
  };
  const keep = (list, stride) => { const out = []; for (let i = 0; i < list.length; i += stride) if (!inFront(list[i], list[i + 1])) out.push(...list.slice(i, i + stride)); return out; };
  street.trees = keep(street.trees, TREE_STRIDE);
  street.vehicles = keep(street.vehicles, 5);
  street.lamps = keep(street.lamps, 3);
  log(`[mini] museum gate sign and forecourt`);
}

// The big name on 开明大戏院: red letters high on the sides facing the square and 第一天门.
// (玄妙观's plaque is landmarkGates.ts's.)
{
  const sign = (a, b, n, name, bottom, height, style) => {
    let t = street.signTexts.indexOf(name);
    if (t < 0) { t = street.signTexts.length; street.signTexts.push(name); }
    street.signs.push(r1(a[0] + n[0] * 0.3), r1(a[1] + n[1] * 0.3), r1(b[0] + n[0] * 0.3), r1(b[1] + n[1] * 0.3), r1(bottom), height, style, t);
  };
  for (const { a, b, n, name, style, bottom } of gqNames) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const height = Math.min(3.4, (len - 2) / (name.length * 1.05)), width = Math.min(len - 2, name.length * height * 1.05);
    if (width < 4 || height < 1.4) continue;
    const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    sign([mx - (ux * width) / 2, my - (uy * width) / 2], [mx + (ux * width) / 2, my + (uy * width) / 2], n, name, bottom + 3.4 - height, r1(height), style);
  }
}

// The station's name in big letters on the side facing the town.
if (station) {
  const p = station.p, n = p.length / 2;
  let best = null;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = p[2 * i], ay = p[2 * i + 1], bx = p[2 * j], by = p[2 * j + 1];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 30) continue;
    const ny = -(bx - ax) / len; // outward normal of a CCW ring: (dy, -dx)
    const score = -ny * len;
    if (ny < -0.5 && (!best || score > best.score)) best = { ax, ay, bx, by, len, score };
  }
  if (best) {
    const { ax, ay, bx, by, len } = best;
    const ux = (bx - ax) / len, uy = (by - ay) / len, nx = uy, ny = -ux;
    const height = 9, width = 3 * height * 0.78 + height * 0.9;
    const cx = (ax + bx) / 2 + nx * 0.3, cy = (ay + by) / 2 + ny * 0.3;
    let t = street.signTexts.indexOf(STATION);
    if (t < 0) { t = street.signTexts.length; street.signTexts.push(STATION); }
    street.signs.push(r1(cx - (ux * width) / 2), r1(cy - (uy * width) / 2), r1(cx + (ux * width) / 2), r1(cy + (uy * width) / 2), Math.min(station.h - height - 2, 12), height, 3, t);
    log(`[mini] station sign on a ${len.toFixed(0)} m wall`);
  }
}

// The malls' names in big letters high on the side facing the street, as the
// real ones have them (太滑商城's in steel, the next in red, and so on).
{
  const MALL_SIGN = [SIGN.STEEL, SIGN.RED_LETTERS, SIGN.STEEL, SIGN.RED];
  frontage.malls.forEach(({ building: b, name, slot }) => {
    // boxRing's third edge, from (hl, hw) to (-hl, hw), faces the street.
    const [ax, ay, bx, by] = [b.p[4], b.p[5], b.p[6], b.p[7]];
    const len = Math.hypot(bx - ax, by - ay);
    const ux = (bx - ax) / len, uy = (by - ay) / len, nx = uy, ny = -ux;
    const height = Math.min(4.2, (len - 2) / (name.length * 1.05)), width = Math.min(len - 2, name.length * height * 1.05);
    if (width < 4 || height < 1.6) return;
    const cx = (ax + bx) / 2 + nx * 0.3, cy = (ay + by) / 2 + ny * 0.3;
    let t = street.signTexts.indexOf(name);
    if (t < 0) { t = street.signTexts.length; street.signTexts.push(name); }
    street.signs.push(r1(cx - (ux * width) / 2), r1(cy - (uy * width) / 2), r1(cx + (ux * width) / 2), r1(cy + (uy * width) / 2), r1(b.h - height - 1.2), height, MALL_SIGN[slot % MALL_SIGN.length], t);
  });
}

lap('courtyard walls and trees');
// ---------- courtyard walls and trees ----------
// In the old town the houses stand along the lanes wall to wall, and where a
// yard comes out to the lane it is closed by a whitewashed wall under grey
// tiles (院墙): nowhere does open ground run up to a lane. Each lane, side
// street and pedestrian street gets such walls along its frontage wherever no
// house stands there but a house stands behind. Whatever open ground is left
// inside the blocks is yards and gardens, so it gets trees.
// (Not across a 现实表's lane mouth or junction: the estates' walls along their lanes (B109) are laid before the
// tables are read, and ran on across 敬文里 北20, 皇宫后 8/12, 坝上巷 14 and five more mouths, frontage-check's
// 「口子被院墙封住」. Each piece is cut where it passes through a 巷口/路口 row, from 2 m before the pavement's back to
// 6 m behind it, as the check looks; B148.)
const yardWalls = [];
{
  const mouths = frontageRows.filter((q) => (q.r.类 === '巷口' || q.r.类 === '路口') && q.u1 - q.u0 > 0.5);
  let cut = 0;
  for (let i = 0; i + 3 < lateYardWalls.length; i += 4) {
    const [ax, ay, bx, by] = lateYardWalls.slice(i, i + 4), L = Math.hypot(bx - ax, by - ay);
    const near = mouths.filter((q) => [[ax, ay], [bx, by], [(ax + bx) / 2, (ay + by) / 2]].some(([x, y]) => { const [u, w] = q.F.uw(x, y); return u > q.u0 - L && u < q.u1 + L && w > q.F.w0 - 4 && w < q.F.w0 + 8; }));
    if (!near.length) { yardWalls.push(ax, ay, bx, by); continue; }
    const k = Math.max(1, Math.ceil(L / 0.25)), inMouth = (f) => { const x = ax + (bx - ax) * f, y = ay + (by - ay) * f; return near.some((q) => { const [u, w] = q.F.uw(x, y); return u >= q.u0 && u <= q.u1 && w >= q.F.w0 - 2 && w <= q.F.w0 + 6; }); };
    let start = null;
    for (let j = 0; j <= k; j++) {
      const f = j / k, open = !inMouth(f);
      if (open && start === null) start = f;
      if ((!open || j === k) && start !== null) {
        const end = open ? f : (j - 1) / k;
        if ((end - start) * L >= 0.5) yardWalls.push(...[ax + (bx - ax) * start, ay + (by - ay) * start, ax + (bx - ax) * end, ay + (by - ay) * end].map(r1));
        start = null;
      }
    }
    cut++;
  }
  // (And the clipped hedge the estates plant behind those walls, B109: it would stand across the opened mouth.)
  const inMouth = (x, y) => mouths.some((q) => { const [u, w] = q.F.uw(x, y); return u >= q.u0 && u <= q.u1 && w >= q.F.w0 - 2 && w <= q.F.w0 + 6; });
  let shrubs = 0;
  for (let i = civicTrees.length - 4; i >= 0; i -= 4) if (civicTrees[i + 3] === TREE.SHRUB && inMouth(civicTrees[i], civicTrees[i + 1])) { civicTrees.splice(i, 4); shrubs++; }
  log(`[mini] 小区院墙让开现实表巷口/路口：碰到 ${cut} 段，绿篱去 ${shrubs} 棵`);
}
const yardCement = [];
/** The estates' fixtures (B65): [x, y, face, kind, n] each; and their footprints. */
const estateFix = [...kaimingFix];
/** The asphalt under the junctions as the game lays it (lib/junctionFillRings.mjs) and whether (x, y) shows it, as `kept`
 * stands now: the street kit and the 现实表's fixtures keep off it (R68, R70). */
// (strict, B156 r8: also where the pavement as the game draws it stops short, which the band reading took for covered —
// past a way's end, where its band's round cap counted, and within its half width and pavement of the vertex where it
// ends at a junction, a corner piece's ground, not the band's; and the bare mouth against every way met there, not only
// the lanes without pavements. 西北街's guide sign at (-216,732) by the service road's start and 潘儒巷's cabinet at
// (152,740) stood on the fill so, invariants.mjs 压路口补底. For the 现实表's single fixtures, which move off it.)
function fillTest(verges = false, strict = false) {
  const fillRings = junctionFillRings(kept, (r) => !!r.u).map((ring) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < ring.length; i += 2) { x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); y0 = Math.min(y0, ring[i + 1]); y1 = Math.max(y1, ring[i + 1]); } return { ring: unflat(ring), x0, y0, x1, y1 }; });
  // (Where a lane with no pavement of its own comes into a street, the street's pavement stops short of its mouth —
  // pavements.ts, roadGraph.ts clearance: as far as the pavement's band runs inside the lane's carriageway, and 1 m —
  // and no corner piece rounds it, the lane having none: the fill shows there, B151. 潘儒巷 at the 无名 lanes' mouths.)
  const users = new Map();
  kept.forEach((q, i) => { if (q.u) return; for (let j = 0; j < q.p.length; j += 2) { const k = `${q.p[j]},${q.p[j + 1]}`; if (!users.has(k)) users.set(k, []); users.get(k).push(i); } });
  const dirAt = (r, v, dir) => { const w = v + 2 * dir, dx = r.p[w] - r.p[v], dy = r.p[w + 1] - r.p[v + 1], L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; };
  const clearance = (d, od, W, fs) => {
    const rx = d[1], ry = -d[0], A = od[0] * d[1] - od[1] * d[0], C = od[0] * d[0] + od[1] * d[1];
    let reach = -1;
    for (const off of fs) {
      const B = off * (od[0] * ry - od[1] * rx), D = off * (od[0] * rx + od[1] * ry);
      let lo = 0, hi = 20;
      if (Math.abs(A) < 1e-6) { if (Math.abs(B) >= W) continue; } else { const t1 = (-W - B) / A, t2 = (W - B) / A; lo = Math.max(lo, Math.min(t1, t2)); hi = Math.min(hi, Math.max(t1, t2)); }
      if (Math.abs(C) < 1e-6) { if (D < 0) continue; } else if (C > 0) lo = Math.max(lo, -D / C); else hi = Math.min(hi, -D / C);
      if (hi > lo) reach = Math.max(reach, hi);
    }
    return reach >= 0 ? reach + 1 : 0;
  };
  const atBareMouth = (q, qi, x, y) => {
    const walk = walkOf(q), half = q.w / 2;
    for (let v = 0; v < q.p.length; v += 2) {
      const at = users.get(`${q.p[v]},${q.p[v + 1]}`) ?? [];
      if (at.length < 2) continue;
      for (const dir of [1, -1]) {
        if ((dir > 0 && v + 2 >= q.p.length) || (dir < 0 && v === 0)) continue;
        const d = dirAt(q, v, dir), px = x - q.p[v], py = y - q.p[v + 1], t = px * d[0] + py * d[1], side = px * d[1] - py * d[0] > 0 ? 1 : -1;
        if (t < 0 || t > 21 || t > Math.hypot(q.p[v + 2 * dir] - q.p[v], q.p[v + 2 * dir + 1] - q.p[v + 1])) continue;
        for (const oi of at) {
          const o = kept[oi];
          if (oi === qi || (!strict && (o.k > 2 || walkOf(o)))) continue;
          let ov = -1;
          for (let w = 0; w < o.p.length; w += 2) if (o.p[w] === q.p[v] && o.p[w + 1] === q.p[v + 1]) { ov = w; break; }
          for (const odir of [1, -1]) {
            if (ov < 0 || (odir > 0 && ov + 2 >= o.p.length) || (odir < 0 && ov === 0)) continue;
            if (t < clearance(d, dirAt(o, ov, odir), o.w / 2, [half + 0.05, half + walk / 2, half + walk].map((f) => side * f))) return true;
          }
        }
      }
    }
    return false;
  };
  const along = (ax, ay, bx, by, x, y) => ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (Math.hypot(bx - ax, by - ay) || 1);
  const beforeStart = (q, x, y) => along(q.p[0], q.p[1], q.p[2], q.p[3], x, y) < 0;
  const pastEnd = (q, x, y) => { const n = q.p.length; return along(q.p[n - 4], q.p[n - 3], q.p[n - 2], q.p[n - 1], x, y) > Math.hypot(q.p[n - 2] - q.p[n - 4], q.p[n - 1] - q.p[n - 3]); };
  const nearEndJoint = (q, x, y, band) => { for (const v of [0, q.p.length - 2]) { if ((users.get(`${q.p[v]},${q.p[v + 1]}`) ?? []).length < 2) continue; if (Math.hypot(x - q.p[v], y - q.p[v + 1]) < q.w / 2 + band) return true; } return false; };
  const onFill = (x, y, rings = fillRings) => {
    if (!rings.some((f) => x >= f.x0 && x <= f.x1 && y >= f.y0 && y <= f.y1 && pointInRing([x, y], f.ring))) return false;
    // (Covered: on a pavement, or within a narrow lane's apron by its walls.)
    return !kept.some((q, qi) => { if (q.u || q.k > 3) return false; const walk = walkOf(q), apron = q.s === STD.LANE && (q.w < 5.5 || q.nw) ? APRON : 0; if (!walk && !apron) return false; if (strict && nearEndJoint(q, x, y, Math.max(walk, apron))) return false; for (let j = 0; j + 3 < q.p.length; j += 2) { if (strict && ((j === 0 && beforeStart(q, x, y)) || (j + 4 >= q.p.length && pastEnd(q, x, y)))) continue; const d = closestOnSegment(x, y, ...q.p.slice(j, j + 4))[2]; if (d >= q.w / 2 - 0.05 && d <= q.w / 2 + Math.max(walk, apron) && !(verges && q.g && q.o && ((q.p[j + 2] - q.p[j]) * (y - q.p[j + 1]) - (q.p[j + 3] - q.p[j + 1]) * (x - q.p[j])) * q.o < 0)) return !(walk && d > q.w / 2 + apron && atBareMouth(q, qi, x, y)); } return false; });
    // (verges: not the green verge's side of a one-way carriageway either (g, left of travel: pavements.ts gives it only a
    // kerb), for the street kit: the ground part of 干将东路 the 乐桥 cutting comes up before, by 锦帆路, R70. The
    // 现实表's fixtures keep the old reading until a generation can check what it moves.)
  };
  return { fillRings, onFill };
}
/** Where the 现实表's own 路灯 rows put a lamp (amenity kind 27): a 路面表 row of 无 over one is the two tables disagreeing,
 * left standing and logged for the recorder, not taken away (F6-无名16, F6-鹅颈湾). */
const tableLampAt = new Set();
/** Whether (x, y) shows the junctions' fill (set where the fixtures are placed, R68), for what moves a fixture later. */
let onFillAt = () => false;
/** Texts of the street signs (G14): kinds 20-24 in estateFix point here. */
const kitTexts = [];
const fixRings = [];
/** Concrete utility poles (B67): [x, y, angle along the street, run] each. */
const poles = [];
/** Building sites (B69): [ax, ay, bx, by, height, hoarding distance, look] each. */
const sites = [];
/** What the grid sweep found on the streets (B115, src/world/streetFinds.ts): [ax, ay, bx, by, kind, n, h] each. */
const finds = [...earlyFinds];
const FIND_STRIDE = 7;
let yardTrees = 0;
{
  const solid = new Raster(gridBounds, 0.5);
  for (const b of outBuildings) solid.fill([b.p], 1, 0.2);
  for (const [cx, cy, ang, hl, hw] of outHouses) solid.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.2);
  // What never gets a yard wall in front (user 10-08: short walls standing in front of shops; 长春巷, 百度全景 2017):
  // a walk-up or block set back from the lane has open ground before it (bikes, planters, a vegetable bed), and a
  // shopfront faces the street with nothing in front. Whole modern and commercial buildings, and the shopfront walls.
  const openFront = new Raster(gridBounds, 0.5);
  for (const b of [...streetBuildings, ...streetHouses]) {
    if (b.style === STYLE.MODERN || b.style === STYLE.COMMERCIAL) { openFront.fill([b.ring.flat()], 1, 0.7); continue; }
    b.fronts?.forEach((f, e) => {
      if (f !== 2) return;
      const p = b.ring[e], q = b.ring[(e + 1) % b.ring.length];
      openFront.strokeLine([p[0], p[1], q[0], q[1]], 0.7);
    });
  }
  const blocked = new Raster(gridBounds, 0.5);
  for (const r of kept) blocked.strokeLine(r.p, r.w / 2 + 0.35);
  for (const w of waterPolys) blocked.fill([w.p, ...(w.hl ?? [])], 1, 0.6);
  for (const g of green) blocked.fill([g.p, ...(g.hl ?? [])], 1, 0.3);
  for (const pz of plazas) blocked.fill([pz.p, ...(pz.hl ?? [])], 1, 0.3);
  for (const st of stopList) blocked.fill([st.ring], 1, 0.5);
  for (const w of gardenWalls) blocked.strokeLine(w, 1.5);
  // (The landmarks made again keep their own planting and walls, B60.)
  for (const ring of civicSites) blocked.fill([ring], 1, 0.5);
  // (Nor across a 现实表's lane mouth or junction, where the compact map has a road through it or not: 敬文里 东32,
  // 皇宫后 8, 坝上巷 14 had a yard wall closing the mouth, frontage-check's 「口子被院墙封住」, B147.)
  for (const q of frontageRows) if ((q.r.类 === '巷口' || q.r.类 === '路口') && q.u1 - q.u0 > 0.5) blocked.fill([[q.F.at(q.u0, q.F.w0 - 2), q.F.at(q.u1, q.F.w0 - 2), q.F.at(q.u1, q.F.w0 + 6), q.F.at(q.u0, q.F.w0 + 6)].flat()], 1, 0);
  const walled = new Raster(gridBounds, 0.5);
  for (const r of kept) {
    if (r.k === 0 || r.b || r.u) continue;
    if (!inTownNew(r.p[0], r.p[1]) && !inTownNew(r.p[r.p.length - 2], r.p[r.p.length - 1])) continue;
    // At the back of the pavement, or where a street paved to the walls ends.
    const off = r.w / 2 + (r.k === 4 ? 0.55 : Math.max(frontOf(r), APRON));
    for (const side of [1, -1]) {
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4);
        const L = Math.hypot(bx - ax, by - ay);
        if (L < 4) continue;
        const ux = (bx - ax) / L, uy = (by - ay) / L, nx = -uy * side, ny = ux * side;
        const at = (t, d) => [ax + ux * t + nx * (off + d), ay + uy * t + ny * (off + d)];
        const open = [];
        for (let t = 0.5; t < L; t += 1) {
          const [x, y] = at(t, 0);
          let ok = inTownNew(x, y) && !blocked.get(x, y) && !solid.get(x, y) && !walled.get(x, y);
          // Nothing at the frontage, nor a street just behind (a corner)...
          for (let d = 0.5; ok && d <= 3; d += 0.5) { const [px, py] = at(t, d); if (solid.get(px, py) || blocked.get(px, py)) ok = false; }
          // ...but a house further back, whose yard this is.
          if (ok) {
            let behind = false, front = false;
            for (let d = 3.5; d <= 14 && !behind; d += 0.5) { const [px, py] = at(t, d); behind = !!solid.get(px, py); front = behind && !!openFront.get(px, py); }
            ok = behind && !front;
          }
          open.push(ok);
        }
        for (let i = 0; i < open.length;) {
          if (!open[i]) { i++; continue; }
          let k = i;
          while (k < open.length && open[k]) k++;
          // A yard wall closes a gap between houses: each end against a house or another wall (or running on into
          // the next stretch of the street). A short piece standing free at both ends, or a long one at one end, isn't
          // one (user 10-08, 长春巷: a stub of wall alone in the open ground before a set-back house).
          const anchored = (t0, dir) => {
            for (let s = 0.5; s <= 2; s += 0.5) {
              const t = t0 + dir * s;
              if (t < 0 || t > L) return true;
              for (let d = -0.5; d <= 1.5; d += 0.5) { const [px, py] = at(t, d); if (solid.get(px, py) || walled.get(px, py)) return true; }
            }
            return false;
          };
          const ends = (anchored(i + 0.5, -1) ? 1 : 0) + (anchored(k - 0.5, 1) ? 1 : 0);
          if (k - i >= 2.5 && (ends === 2 || (ends === 1 && k - i >= 8))) {
            const p0 = at(i, 0), p1 = at(Math.min(L, k), 0);
            // Some are a compound's bare cement render, its whitewash long gone (平家巷, 百度全景 2016; ISSUES B50):
            // about one run in five along the lanes, one in fifteen on the side streets, none on the renovated paved streets.
            const bare = r.s === STD.LANE || r.s === STD.OLD_LANE ? 0.2 : r.s === STD.STREET ? 0.07 : 0;
            if (hash01(Math.round(p0[0] * 7) * 7919 + Math.round(p0[1] * 7)) < bare) yardCement.push(yardWalls.length / 4);
            yardWalls.push(r1(p0[0]), r1(p0[1]), r1(p1[0]), r1(p1[1]));
            walled.strokeLine([...p0, ...p1], 1.2);
          }
          i = k;
        }
      }
    }
  }
  // Street furniture standing in a new wall moves out of the way (is dropped).
  const wallLine = new Raster(gridBounds, 0.5);
  for (let i = 0; i + 3 < yardWalls.length; i += 4) wallLine.strokeLine(yardWalls.slice(i, i + 4), 0.45);
  for (let i = 0; i + 4 < frontage.walls.length; i += 5) wallLine.strokeLine(frontage.walls.slice(i, i + 4), 0.5);
  const clear = (arr, stride) => { const out = []; for (let i = 0; i + stride - 1 < arr.length; i += stride) if (!wallLine.get(arr[i], arr[i + 1])) out.push(...arr.slice(i, i + stride)); return out; };
  street.trees = clear(street.trees, TREE_STRIDE);
  street.vehicles = clear(street.vehicles, 5);
  street.lamps = clear(street.lamps, 3);
  lanterns = clear(lanterns, 3);

  // ----- 小区里的设施 (ISSUES B65; art-style.html「公厕和小区里的设施」, B62) -----
  // The old estates (老新村: walk-ups of four to six storeys, three or more together) get, in the open ground between
  // the blocks: a covered bike shed along a block's long side with e-bikes on charge in it (about one for two
  // blocks), a waste point (投放点) against a gable end, a parcel locker against another, and, in the bigger ones,
  // a few fitness machines and a bench. The benches OSM has (sz 文庙 square, 南园) stand where they are. Each keeps
  // to free ground with a way in front of it. Records: [x, y, face, kind, n], face the map angle its front looks
  // to; kind as src/world/amenities.ts (0 waste point, 1 bike shed of n bays, 2 parcel locker, 3 bench,
  // 5 waist twister, 6 leg-stretch bars, 7 walker).
  // (The estates' ground, where the yard trees are mostly osmanthus, G7.)
  const estateGround = new Raster(gridBounds, 1);
  {
    const FIX = { WASTE: 0, SHED: 1, LOCKER: 2, BENCH: 3, TWISTER: 5, LEGBARS: 6, WALKER: 7 };
    const things = new Raster(gridBounds, 0.5);
    for (let i = 0; i + 3 < street.trees.length; i += TREE_STRIDE) things.strokeLine([street.trees[i], street.trees[i + 1], street.trees[i], street.trees[i + 1]], 0.9);
    for (let i = 0; i + 4 < street.vehicles.length; i += 5) things.strokeLine([street.vehicles[i], street.vehicles[i + 1], street.vehicles[i], street.vehicles[i + 1]], 1.2);
    for (let i = 0; i + 2 < street.lamps.length; i += 3) things.strokeLine([street.lamps[i], street.lamps[i + 1], street.lamps[i], street.lamps[i + 1]], 0.6);
    // (Nor in front of a shop's door: a waste point or a bike shed stood in the way of some, R43.)
    for (let i = 0; i + 7 < street.signs.length; i += 8) things.strokeLine(street.signs.slice(i, i + 4), 1.8);
    const taken = new Raster(gridBounds, 0.5);
    /** A fixture's footprint: local x across its front (to the left of the way it faces), z out of its front. */
    const ringAt = (x, y, face, x0, x1, z0, z1) => {
      const fx = Math.cos(face), fy = Math.sin(face), lx = -fy, ly = fx;
      return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].flatMap(([a, b]) => [x + lx * a + fx * b, y + ly * a + fy * b]);
    };
    const free = (ring, pad) => !solid.hits([ring], pad) && !blocked.hits([ring], pad) && !wallLine.hits([ring], pad) && !things.hits([ring], 0) && !taken.hits([ring], 0.4) && unflat(ring).every(([x, y]) => inTownNew(x, y)) && intrusion(ring).d <= 0;
    const put = (x, y, face, kind, n, ring) => {
      estateFix.push(r1(x), r1(y), Math.round(face * 1000) / 1000, kind, n);
      taken.fill([ring], 1, 0.3);
      fixRings.push(ring);
    };
    // A fixture against a block: its back `gap` from the wall at (u, side) of the block's box, facing out; slid along
    // up to 4 m; with `aisle` metres free in front. Returns whether it went down.
    const against = (o, onGable, side, size, gap, aisle, kind, n, extra) => {
      const c = Math.cos(o.ang), s = Math.sin(o.ang);
      const face = o.ang + (onGable ? (side > 0 ? 0 : Math.PI) : side * Math.PI / 2);
      const reach = onGable ? o.hl : o.hw, room = onGable ? o.hw : o.hl;
      for (const slide of [0, 1.5, -1.5, 3, -3, 4.5, -4.5]) {
        if (Math.abs(slide) + size.half > room + 1) continue;
        const d = reach + gap + size.depth / 2, u = onGable ? side * d : slide, w = onGable ? slide : side * d;
        const x = o.cx + u * c - w * s, y = o.cy + u * s + w * c;
        const ring = ringAt(x, y, face, -size.half, size.half, -size.depth / 2, size.depth / 2);
        const front = ringAt(x, y, face, -size.half, size.half, size.depth / 2, size.depth / 2 + aisle);
        if (!free(ring, 0.25) || !free(front, 0)) continue;
        put(x, y, face, kind, n, ring);
        extra?.(x, y, face);
        return true;
      }
      return false;
    };
    // (Not a part kept by the 现实表's clearing (丁2 ①, d2cut): the estates are counted in order, ei below dices each, and
    // a kept walk-up joining one had moved six transformer rooms 10–60 m and the sheds and bins of every estate after it.)
    const walkUps = outBuildings.filter((b) => b.s === STYLE.MODERN && b.h >= 10 && b.h <= 21 && !b.civic && b.n == null && !b.d2cut && inTownNew(...ringCentre(b.p)));
    const centres = walkUps.map((b) => ringCentre(b.p));
    const parent = walkUps.map((_, i) => i), root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
    for (let i = 0; i < walkUps.length; i++) for (let j = i + 1; j < walkUps.length; j++) if (Math.hypot(centres[i][0] - centres[j][0], centres[i][1] - centres[j][1]) < 30) parent[root(i)] = root(j);
    const groups = new Map();
    walkUps.forEach((_, i) => { const r = root(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); });
    const estates = [...groups.values()].filter((g) => g.length >= 3);
    for (const g of estates) estateGround.fill(g.map((i) => walkUps[i].p), 1, 12);
    const tally = { estates: estates.length, sheds: 0, ebikes: 0, waste: 0, lockers: 0, fitness: 0, benches: 0, substations: 0 };
    estates.forEach((g, ei) => {
      const boxes = g.map((i) => orientedBox(unflat(walkUps[i].p)));
      const h = (k) => hash01(ei * 131 + k * 17 + 5);
      // Bike sheds: along the long sides, about one for two blocks.
      let sheds = 0;
      boxes.forEach((o, bi) => {
        if (sheds >= Math.ceil(g.length / 2) || h(bi) > 0.75) return;
        const n = Math.max(3, Math.min(7, Math.floor((2 * o.hl - 2) / 1.1)));
        const L = n * 1.1 + 0.4;
        for (const side of h(bi + 50) < 0.5 ? [1, -1] : [-1, 1]) {
          if (against(o, false, side, { half: L / 2, depth: 2.6 }, 1.0, 1.6, FIX.SHED, n, (x, y, face) => {
            // E-bikes in it on charge, noses to the back; a bay or two empty.
            const fx = Math.cos(face), fy = Math.sin(face), lx = -fy, ly = fx;
            for (let k = 0; k < n; k++) {
              if (h(bi * 7 + k + 100) < 0.25) continue;
              const a = -L / 2 + 0.75 + k * 1.1;
              street.vehicles.push(r1(x + lx * a + fx * 0.15), r1(y + ly * a + fy * 0.15), Math.round((face + Math.PI + (h(k + bi) - 0.5) * 0.1) * 1000) / 1000, VEHICLE.EBIKE, Math.floor(h(bi * 3 + k + 200) * 8));
              tally.ebikes++;
            }
          })) { sheds++; break; }
        }
      });
      tally.sheds += sheds;
      // A waste point and a parcel locker against gable ends (a second waste point in a big estate).
      const ends = boxes.flatMap((o, bi) => [[o, 1, bi], [o, -1, bi]]).sort((p, q) => h(p[2] * 2 + (p[1] > 0 ? 1 : 0) + 300) - h(q[2] * 2 + (q[1] > 0 ? 1 : 0) + 300));
      let waste = 0, lockers = 0;
      for (const [o, side] of ends) {
        if (waste < (g.length >= 10 ? 2 : 1) && against(o, true, side, { half: 2.5, depth: 1.6 }, 0.4, 1.5, FIX.WASTE, 0)) { waste++; continue; }
        if (lockers < (g.length >= 4 ? 1 : 0) && against(o, true, side, { half: 1.4, depth: 1.0 }, 0.3, 1.5, FIX.LOCKER, 0)) lockers++;
      }
      // A transformer room (配电房, B67) in an estate of five blocks or more: a small brick building of its own
      // against a gable end, its door facing out.
      if (g.length >= 5) {
        for (const [o, side] of ends.slice().reverse()) {
          if (against(o, true, side, { half: 1.8, depth: 2.8 }, 1.2, 1.5, -1, 0, (x, y, face) => {
            estateFix.length -= 5;
            // Counter-clockwise (as the serialiser keeps it); the door on the edge facing out.
            let ring = ringAt(x, y, face, -1.8, 1.8, -1.4, 1.4).map(r1);
            if (signedArea(unflat(ring)) < 0) ring = unflat(ring).reverse().flat();
            let lmf = 0, far = -Infinity;
            for (let e = 0; e < 4; e++) {
              const mx = (ring[e * 2] + ring[((e + 1) % 4) * 2]) / 2 - x, my = (ring[e * 2 + 1] + ring[((e + 1) % 4) * 2 + 1]) / 2 - y;
              if (mx * Math.cos(face) + my * Math.sin(face) > far) { far = mx * Math.cos(face) + my * Math.sin(face); lmf = e; }
            }
            const sub = { p: ring, h: 3.0, ns: 1, civic: true, s: STYLE.CIVIC, lm: CIVIC_LOOK.SUBSTATION, lmf };
            // (The streetscape is laid out already: written out with the street buildings.)
            outBuildings.push(sub);
            streetBuildings.push({ id: 2e6 + tally.substations, ring: unflat(ring), holes: [], style: STYLE.CIVIC, h: 3.0, out: sub });
            solid.fill([ring], 1, 0.2);
            tally.substations++;
          })) break;
        }
      }
      // Waste points also go against a long side where no gable end has room.
      for (const [o, side] of ends) if (!waste && against(o, false, side, { half: 2.5, depth: 1.6 }, 0.4, 1.5, FIX.WASTE, 0)) waste++;
      tally.waste += waste;
      tally.lockers += lockers;
      // Fitness machines and a bench in the open ground near the estate's middle.
      if (g.length >= 6) {
        const cx = g.reduce((t, i) => t + centres[i][0], 0) / g.length, cy = g.reduce((t, i) => t + centres[i][1], 0) / g.length;
        const face = boxes[0].ang + Math.PI / 2;
        let spot = null;
        for (let r = 0; r <= 40 && !spot; r += 2) {
          for (let k = 0; k < Math.max(1, r * 2); k++) {
            const a = (k / Math.max(1, r * 2)) * Math.PI * 2, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
            const ring = ringAt(x, y, face, -3.6, 3.6, -1.8, 1.4);
            if (free(ring, 0.6)) { spot = [x, y, ring]; break; }
          }
        }
        if (spot) {
          const [x, y, ring] = spot, fx = Math.cos(face), fy = Math.sin(face), lx = -fy, ly = fx;
          const at = (a, b) => [x + lx * a + fx * b, y + ly * a + fy * b];
          for (const [a, b, kind] of [[-2.4, 0.3, FIX.WALKER], [0.2, 0.3, FIX.TWISTER], [2.4, 0.3, FIX.LEGBARS]]) estateFix.push(...at(a, b).map(r1), Math.round(face * 1000) / 1000, kind, 0);
          estateFix.push(...at(0, -1.3).map(r1), Math.round(face * 1000) / 1000, FIX.BENCH, 0);
          taken.fill([ring], 1, 0.3);
          fixRings.push(ring);
          tally.fitness++;
        }
      }
    });
    // The benches OSM has, facing the nearest street (warped; where there's room).
    const phi = (core.meta.origin.lat * Math.PI) / 180;
    const mLat = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi), mLon = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
    for (const e of JSON.parse(readFileSync('data/amenities.json', 'utf8')).items) {
      if (e.kind !== 'bench') continue;
      const [x, y] = warp((e.lon - core.meta.origin.lon) * mLon, (e.lat - core.meta.origin.lat) * mLat);
      let best = null;
      for (const sg of fronts.near(x, y, 30)) {
        const [px, py, d] = closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by);
        if (!best || d < best.d) best = { d, face: Math.atan2(py - y, px - x) };
      }
      const face = best ? best.face : 0, ring = ringAt(x, y, face, -1.0, 1.0, -0.45, 0.45);
      if (!free(ring, 0.2)) continue;
      put(x, y, face, FIX.BENCH, 0, ring);
      tally.benches++;
    }
    log(`[mini] 小区设施 (B65): ${JSON.stringify(tally)}`);
  }

  // Whether a footprint reaches onto a carriageway (a street for cars, bridges and all), for the poles and street furniture below.
  // Measured from the lines themselves along the footprint's edges: a 0.5 m raster sampled at cell centres missed
  // footprints thinner than a cell (the road-name light box's is 0.4 m), which then stood anywhere, in the middle of
  // junctions and on the cross streets' lanes too (ISSUES R52).
  const carLines = new BoxGrid(20);
  for (const r of kept) {
    if (r.k > 3 || r.u || ((r.s === STD.PEDESTRIAN || r.s === STD.STONE || r.s === STD.OLD_LANE) && !r.o)) continue;
    const hw = r.w / 2 + 0.15;
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4);
      carLines.add(Math.min(ax, bx) - hw, Math.min(ay, by) - hw, Math.max(ax, bx) + hw, Math.max(ay, by) + hw, { ax, ay, bx, by, hw });
    }
  }
  const onCarriageway = (ring) => {
    const n = ring.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, L = Math.hypot(ring[2 * j] - ring[2 * i], ring[2 * j + 1] - ring[2 * i + 1]), steps = Math.max(1, Math.ceil(L / 0.25));
      for (let k = 0; k < steps; k++) {
        const x = ring[2 * i] + ((ring[2 * j] - ring[2 * i]) * k) / steps, y = ring[2 * i + 1] + ((ring[2 * j + 1] - ring[2 * i + 1]) * k) / steps;
        for (const sg of carLines.near(x, y, 0)) if (closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.hw) return true;
      }
    }
    return false;
  };
  /** Whether a ring is crossed by a street wall, a garden wall or a yard wall (what stands behind a pavement besides the houses, B118). */
  const crossesWalls = (ring) => {
    const pts = unflat(ring), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const side = (ax, ay, bx, by, px, py) => Math.sign((bx - ax) * (py - ay) - (by - ay) * (px - ax));
    const cuts = (ax, ay, bx, by) => {
      if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(ay, by) < y0 || Math.min(ay, by) > y1) return false;
      if (pointInRing([ax, ay], pts) || pointInRing([bx, by], pts)) return true;
      return pts.some(([cx, cy], i) => {
        const [dx, dy] = pts[(i + 1) % pts.length];
        return side(ax, ay, bx, by, cx, cy) !== side(ax, ay, bx, by, dx, dy) && side(cx, cy, dx, dy, ax, ay) !== side(cx, cy, dx, dy, bx, by);
      });
    };
    for (let i = 0; i + 4 < frontage.walls.length; i += 5) if (cuts(...frontage.walls.slice(i, i + 4))) return true;
    for (let i = 0; i + 3 < yardWalls.length; i += 4) if (cuts(...yardWalls.slice(i, i + 4))) return true;
    for (const w of gardenWalls) for (let j = 0; j + 3 < w.length; j += 2) if (cuts(...w.slice(j, j + 4))) return true;
    return false;
  };

  // ----- 水泥电线杆 (ISSUES B67; art-style.html「水泥电线杆和架空线」) -----
  // The streets whose panorama (百度全景 2014-22, one mid-street view each, 10-09) shows concrete poles and
  // overhead lines: most of the lanes that haven't been done up, a few side streets. The renovated old lanes, the
  // shopping lanes and most side streets have their lines underground. Down one side, every 24 m or so, on the
  // pavement by the kerb (or at a lane's edge by the walls); not in a junction, a wall, a house. Records
  // [x, y, angle along the street, run]: a run's poles in order, the lines strung pole to pole.
  {
    const POLE_STREETS = new Set([
      '北园路', '白塔东路', '西北街', '乌鹊桥路', '吉庆街', '相王路', '北仓街', '园林路', '民治路', '东二路', '西二路', '阊门西街',
      '专诸巷', '南石皮弄', '汤家巷', '吴趋坊', '星桥巷', '新春巷', '宝城桥街', '普福寺路', '带城桥下塘', '钮家巷', '古吴路', '前庙巷',
      '新桥巷', '建新巷', '阊门横街', '河沿街', '曹家巷', '侍其巷', '西善长巷', '曹胡徐巷', '史家巷', '庙堂巷', '瓣莲巷', '富郎中巷',
      '梵门桥弄', '盛家带', '潘儒巷', '宝林寺前', '天薇巷', '大石头巷', '长洲路', '马医科', '地方弄', '仓米巷', '包衙前', '闾邱坊巷',
      '西百花巷', '三茅观巷', '装驾桥巷', '养蚕里西弄', '宋仙洲巷', '大王家巷', '刘家浜', '传芳巷', '望星桥北堍', '养蚕里中弄', '桥湾街',
      '张思良巷', '韩衙庄', '由巷', '施林巷', '狮林寺巷', '元和路', '体育场路', '甲辰巷', '骆驼桥浜', '皇宫后', '高师巷', '沧浪亭街',
      '混堂巷', '马大箓巷', '寿宁弄', '东小桥弄', '张家巷', '东百花巷', '百步街', '小教场', '莲目巷', '幽兰巷', '大新巷', '花驳巷',
      '殿基巷', '桑叶弄', '巷门里', '长春巷', '狮子林巷', '花街巷', '皇废基', '洋环路', '西瓦爿弄',
    ]);
    const SPACING = 24;
    const others = kept.filter((r) => r.k <= 3 && !r.b && !r.u);
    const inJunction = (x, y, self) => {
      for (const sg of fronts.near(x, y, 4)) {
        if (sg.r === self) continue;
        if (closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.reach + 2.5) return true;
      }
      return false;
    };
    // Not before a shop: walkers going round a pole along the house fronts would be pushed in at its door.
    const shopFront = new Raster(gridBounds, 0.5);
    for (let i = 0; i + 7 < street.signs.length; i += 8) shopFront.strokeLine(street.signs.slice(i, i + 4), 3);
    let run = 0;
    const streets = new Set();
    for (const r of others) {
      const name = nameOf(r.n);
      if (!POLE_STREETS.has(name) || !inTownNew(r.p[0], r.p[1])) continue;
      const side = hash01(r.n * 977 + 3) < 0.5 ? 1 : -1;
      // (Off the carriageway: cars get by. Real ones often stand a little into the lane.)
      const off = r.w / 2 + 0.3;
      let next = SPACING * 0.4, last = null;
      run++;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4);
        const L = Math.hypot(bx - ax, by - ay);
        if (L < 1e-3) continue;
        const ux = (bx - ax) / L, uy = (by - ay) / L, nx = -uy * side, ny = ux * side;
        for (; next < L; next += 3) {
          const x = ax + ux * next + nx * off, y = ay + uy * next + ny * off;
          const ring = [x - 0.25, y - 0.25, x + 0.25, y - 0.25, x + 0.25, y + 0.25, x - 0.25, y + 0.25];
          if (solid.hits([ring], 0.05) || wallLine.hits([ring], 0.1) || shopFront.get(x, y) || inJunction(x, y, r) || !inTownNew(x, y)) continue;
          // (Nor on the lane's own asphalt on the inside of a bend, where inJunction doesn't look: R52.)
          if (onCarriageway([x - 0.1, y - 0.1, x + 0.1, y - 0.1, x + 0.1, y + 0.1, x - 0.1, y + 0.1])) continue;
          // A long gap (a junction, a wall in the way) starts a new run: no line strung across it.
          if (last && Math.hypot(x - last[0], y - last[1]) > SPACING * 1.8) run++;
          poles.push(r1(x), r1(y), Math.round(Math.atan2(uy, ux) * 1000) / 1000, run);
          last = [x, y];
          streets.add(name);
          next += SPACING - 3;
        }
        next -= L;
      }
    }
    // Nothing parked, planted or lit where a pole stands.
    const at = new Raster(gridBounds, 0.5);
    for (let i = 0; i + 3 < poles.length; i += 4) at.strokeLine([poles[i], poles[i + 1], poles[i], poles[i + 1]], 1.0);
    const keep = (arr, stride, pad) => { const out = []; for (let i = 0; i + stride - 1 < arr.length; i += stride) if (!at.hits([[arr[i] - pad, arr[i + 1] - pad, arr[i] + pad, arr[i + 1] - pad, arr[i] + pad, arr[i + 1] + pad, arr[i] - pad, arr[i + 1] + pad]])) out.push(...arr.slice(i, i + stride)); return out; };
    street.vehicles = keep(street.vehicles, 5, 0.9);
    street.trees = keep(street.trees, TREE_STRIDE, 0.3);
    street.lamps = keep(street.lamps, 3, 0.3);
    log(`[mini] 电线杆 (B67): ${poles.length / 4} 根，${streets.size} 条街（名单 ${POLE_STREETS.size} 条）；没有的：${[...POLE_STREETS].filter((n) => !streets.has(n)).join(' ')}`);
  }

  // ----- 路名灯箱、立式海报灯箱 (ISSUES B68; art-style.html「广告」, B49) -----
  // On the pavement by the kerb, faces along the street: the road-name light boxes of 十全街 (百度全景 2022: dark
  // blue, the name and pinyin on top, two lit adverts under it), the tall red poster boxes on two short legs of
  // 景德路 (2020) and 凤凰街 (2022). Clear of junctions, bus stops, trees, lamps, poles. Records in `amenities`:
  // kind 8 a road-name box (n: the name's index), 9 a poster box (n: which advert).
  {
    // (干将东路's pavements too between 宫巷 and 公园路, E6 sweep 全景 2021-22, B115.)
    // (B116, the first ten cells again: 临顿路 2019, 中街路 2020, 干将西路 2021, 皮市街 2019, 旧学前 2019 too.)
    const LIGHTBOXES = [['十全街', 8, 85], ['景德路', 9, 55], ['凤凰街', 9, 55], ['干将东路', 9, 70], ['临顿路', 9, 60], ['中街路', 9, 70], ['干将西路', 9, 80], ['皮市街', 9, 90], ['旧学前', 9, 90]];
    const obst = new Raster(gridBounds, 0.5);
    for (let i = 0; i + 3 < street.trees.length; i += TREE_STRIDE) obst.strokeLine([street.trees[i], street.trees[i + 1], street.trees[i], street.trees[i + 1]], 1.2);
    for (let i = 0; i + 2 < street.lamps.length; i += 3) obst.strokeLine([street.lamps[i], street.lamps[i + 1], street.lamps[i], street.lamps[i + 1]], 1.0);
    for (let i = 0; i + 3 < poles.length; i += 4) obst.strokeLine([poles[i], poles[i + 1], poles[i], poles[i + 1]], 1.0);
    for (const st of stopList) obst.fill([st.ring], 1, 3);
    for (const ring of fixRings) obst.fill([ring], 1, 0.5);
    let n = 0, ad = 0;
    for (const [name, kind, spacing] of LIGHTBOXES) {
      for (const r of kept) {
        if (nameOf(r.n) !== name || r.k > 3 || r.b || r.u || frontOf(r) < 1.5) continue;
        let side = 1, next = spacing * 0.5;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
          if (L < 1e-3) continue;
          const ux = (bx - ax) / L, uy = (by - ay) / L;
          for (; next < L; next += 4) {
            const nx = -uy * side, ny = ux * side, off = r.w / 2 + 0.7;
            const x = ax + ux * next + nx * off, y = ay + uy * next + ny * off;
            const ring = [x - ux * 0.8 - nx * 0.3, y - uy * 0.8 - ny * 0.3, x + ux * 0.8 - nx * 0.3, y + uy * 0.8 - ny * 0.3, x + ux * 0.8 + nx * 0.3, y + uy * 0.8 + ny * 0.3, x - ux * 0.8 + nx * 0.3, y - uy * 0.8 + ny * 0.3];
            let junction = false;
            // (6 m clear of the other street's ground: at 4 one stood on the asphalt rounding 干将东路's corner into 官太尉桥, B120.)
            for (const sg of fronts.near(x, y, 6)) if (sg.r !== r && closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.reach + 6) junction = true;
            if (junction || obst.hits([ring]) || solid.hits([ring], 0.3) || onCarriageway(ring) || !inTownNew(x, y)) continue;
            // (干将东路's only where the sweep saw them, E6: B115; F6, 全景 2019-22 #7, #9, #22: B120.)
            if (name === '干将东路' && !inE6Ganjiang(x) && !inF6Ganjiang(x)) continue;
            // Faces along the street (local +z along it).
            estateFix.push(r1(x), r1(y), Math.round(Math.atan2(uy, ux) * 1000) / 1000, kind, kind === 8 ? nameIndex(name) : ad++ % 10);
            obst.fill([ring], 1, 0.5);
            fixRings.push(ring);
            n++;
            side = -side;
            next += spacing - 4;
          }
          next -= L;
        }
      }
    }
    log(`[mini] 灯箱 (B68): ${n} 个`);
  }

  // ----- 街道设施 (ISSUES G14; art-style.html「街道设施」, B23) -----
  // What stands on the streets' pavements besides trees, lamps and the light boxes, by the design's cards (each from
  // the 百度全景 it names) and the rules the city keeps: pairs of sorting bins (十全街 2022, 临顿路 2019) and the
  // wooden ones of 观前街 (2016); fire hydrants (one every 120 m at most, the fire code); grey switch cabinets (十全街,
  // 东北街) at the back of the pavement; a green road-name sign before each junction (临顿路 2019); the blue cantilever
  // direction signs with the 回纹 border on the approaches where two main roads cross (东北街 2019); brown signs to the
  // sights near them (耦园 870m); speed limits (40 on the main roads, 30 on the streets: 干将东路 2021, 凤凰街 2022) and
  // no lorries where a road comes in over the moat; car-park guidance screens (凤凰街 2022); two public bike docks
  // (东北街 2019, 景德路 2020: fewer since 2022). The plain lamps of 景德路 west of 学士街 and 带城桥路 become hanging
  // lanterns on a scrolled arm (2020, 2022), 干将路's tall twin LED lamps (2021); 十全街's lamp posts carry the 姑苏
  // banners (2022). Records in `amenities` (kinds 16-28, amenities.ts); texts in `kitTexts`.
  {
    const KIT = { BINS: 16, WOODBIN: 17, HYDRANT: 18, CABINET: 19, NAME: 20, GUIDE: 21, BROWN: 22, ROUND: 23, PARK: 24, DOCK: 25, HANG: 26, TALL: 27, FLAG: 28, BOARD: 34 };
    const ROUND = { LIMIT30: 0, LIMIT40: 1, NO_LORRY: 2 };
    const text = (t) => { let i = kitTexts.indexOf(t); if (i < 0) { i = kitTexts.length; kitTexts.push(t); } return i; };
    const py = (name) => {
      // Road signs' pinyin: the proper part run together, the generic word apart (临顿路 LINDUN LU, 干将东路 GANJIANG DONGLU).
      const syl = pinyin(name, { toneType: 'none', type: 'array' }).map((s) => s.toUpperCase());
      const generic = /[路街巷弄坊桥]$/.test(name) ? 1 + (/[东西南北中][路街]$/.test(name) ? 1 : 0) : 0;
      return generic ? `${syl.slice(0, syl.length - generic).join('')} ${syl.slice(syl.length - generic).join('')}` : syl.join('');
    };
    /** Whether the named road as a whole runs more east-west than north-south (its name strip blue, else green). */
    const runsEastWest = (name) => {
      let ew = 0, ns = 0;
      for (const r of kept) {
        if (nameOf(r.n) !== name) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) { ew += Math.abs(r.p[j + 2] - r.p[j]); ns += Math.abs(r.p[j + 3] - r.p[j + 1]); }
      }
      return ew > ns;
    };
    const obst = new Raster(gridBounds, 0.5);
    for (let i = 0; i + 3 < street.trees.length; i += TREE_STRIDE) obst.strokeLine([street.trees[i], street.trees[i + 1], street.trees[i], street.trees[i + 1]], 1.0);
    for (let i = 0; i + 2 < street.lamps.length; i += 3) obst.strokeLine([street.lamps[i], street.lamps[i + 1], street.lamps[i], street.lamps[i + 1]], 0.8);
    for (let i = 0; i + 2 < lanterns.length; i += 3) obst.strokeLine([lanterns[i], lanterns[i + 1], lanterns[i], lanterns[i + 1]], 0.8);
    for (let i = 0; i + 3 < poles.length; i += 4) obst.strokeLine([poles[i], poles[i + 1], poles[i], poles[i + 1]], 1.0);
    for (let i = 0; i + 4 < street.vehicles.length; i += 5) obst.strokeLine([street.vehicles[i], street.vehicles[i + 1], street.vehicles[i], street.vehicles[i + 1]], 1.2);
    for (const st of stopList) obst.fill([st.ring], 1, 3);
    for (const ring of fixRings) obst.fill([ring], 1, 0.5);
    // The mouths of the paved streets cars don't use, where the stone balls stand across (pavedStreets.ts): 12 m clear,
    // so nothing solid stands in the gap between the row's end and the next wall (the ball-gaps check, R19).
    {
      const uses = new Map();
      for (const r of kept) for (let j = 0; j < r.p.length; j += 2) { const k = vkey(r.p[j], r.p[j + 1]); uses.set(k, (uses.get(k) ?? 0) + 1); }
      for (const r of kept) {
        if (!((r.s === STD.PEDESTRIAN || r.s === STD.STONE || r.s === STD.OLD_LANE) && !r.o)) continue;
        for (const j of [0, r.p.length - 2]) if ((uses.get(vkey(r.p[j], r.p[j + 1])) ?? 0) > 1) obst.strokeLine([r.p[j], r.p[j + 1], r.p[j], r.p[j + 1]], 12);
      }
    }
    const nearJunction = (x, y, r, d) => {
      for (const sg of fronts.near(x, y, d)) if (sg.r !== r && nameOf(sg.r.n) !== nameOf(r.n) && closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.reach + d) return true;
      return false;
    };
    const counts = {};
    const put = (x, y, face, kind, n, ring) => {
      estateFix.push(r1(x), r1(y), Math.round(face * 1000) / 1000, kind, n);
      obst.fill([ring], 1, 0.6);
      fixRings.push(ring);
      counts[kind] = (counts[kind] ?? 0) + 1;
    };
    /** A footprint ha along the street × hc across it, centred `off` m out from the line. */
    const footprint = (x, y, ux, uy, nx, ny, ha, hc) => [x - ux * ha - nx * hc, y - uy * ha - ny * hc, x + ux * ha - nx * hc, y + uy * ha - ny * hc, x + ux * ha + nx * hc, y + uy * ha + ny * hc, x - ux * ha + nx * hc, y - uy * ha + ny * hc];
    // Off every carriageway (a sign 9 m short of a corner can reach into the cross street, a slip road or the other
    // half of a divided road), and off the paved streets' walking lines (onCarriageway, R52).
    // (Nor on the junctions' fill, as the 现实表's fixtures keep off it (R68): 干将东路's name box 9 m short of 锦帆路
    // stood on it where the 乐桥 cutting now comes up before the corner, R70. Its outline every 0.1 m and its middle.)
    const { onFill: kitOnFill } = fillTest(true);
    const onKitFill = (ring) => { for (let i = 0; i < ring.length; i += 2) { const j = (i + 2) % ring.length, L = Math.hypot(ring[j] - ring[i], ring[j + 1] - ring[i + 1]), k = Math.max(1, Math.ceil(L / 0.1)); for (let t = 0; t < k; t++) if (kitOnFill(ring[i] + ((ring[j] - ring[i]) * t) / k, ring[i + 1] + ((ring[j + 1] - ring[i + 1]) * t) / k)) return true; } let cx = 0, cy = 0; for (let i = 0; i < ring.length; i += 2) { cx += ring[i]; cy += ring[i + 1]; } return kitOnFill((cx * 2) / ring.length, (cy * 2) / ring.length); };
    const free = (ring, x, y) => !obst.hits([ring]) && !solid.hits([ring], 0.3) && !onCarriageway(ring) && inTownNew(x, y) && !onKitFill(ring);
    const { onFill: strictKitFill } = fillTest(true, true);
    const onStrictFill = (ring) => { let cx = 0, cy = 0; for (let i = 0; i < ring.length; i += 2) { cx += ring[i]; cy += ring[i + 1]; if (strictKitFill(ring[i], ring[i + 1])) return true; } return strictKitFill((cx * 2) / ring.length, (cy * 2) / ring.length); };
    /**
     * Walks a street's carriageways at `spacing`, trying spots `off(r)` m out from the line (both sides of a two-way
     * road in turn; the kerb side of a one-way one), and calls place(x, y, ux, uy, nx, ny, r) until it says yes.
     */
    const along = (filter, spacing, off, place, start = 0.5) => {
      for (const r of kept) {
        if (r.k > 3 || r.b || r.u || !filter(r)) continue;
        let side = r.o ? -r.o : 1, next = spacing * start;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
          if (L < 1e-3) continue;
          const ux = (bx - ax) / L, uy = (by - ay) / L;
          for (; next < L; next += 3) {
            const nx = -uy * side, ny = ux * side, o = off(r);
            const x = ax + ux * next + nx * o, y = ay + uy * next + ny * o;
            if (!place(x, y, ux, uy, nx, ny, r)) continue;
            if (!r.o) side = -side;
            next += spacing - 3;
          }
          next -= L;
        }
      }
    };
    const streetWay = (r) => (r.s === STD.MAIN || r.s === STD.STREET) && frontOf(r) >= 2 && !!nameOf(r.n) && nameOf(r.n) !== '无名';

    // Sorting bins, a pair every 40 m (was 80; 十全街 2022 has one about every block: ISSUES B96), at the kerb (the
    // furniture strip), alternating sides.
    along(streetWay, 40, (r) => r.w / 2 + 0.75, (x, y, ux, uy, nx, ny, r) => {
      const ring = footprint(x, y, ux, uy, nx, ny, 0.75, 0.35);
      if (nearJunction(x, y, r, 6) || !free(ring, x, y)) return false;
      put(x, y, Math.atan2(-ny, -nx), KIT.BINS, 0, ring);
      return true;
    });
    // The wooden box bins of 观前街 and the streets off it (pedestrian streets round 玄妙观), every 50 m down each side;
    // and granite-and-timber benches every 40 m, staggered side to side, 1.6 m in from the shopfronts (观前街 2016 has
    // rows of them down the middle band's edges: ISSUES B96).
    const GUANQIAN = new Set(['观前街', '太监弄', '宫巷', '大成坊', '北局', '东脚门', '西脚门', '第一天门', '碧凤坊']);
    for (const r of kept) {
      if (r.s !== STD.PEDESTRIAN || r.b || !GUANQIAN.has(nameOf(r.n)) || r.w < 8) continue;
      let next = 22, side = -1;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
        if (L < 1e-3) continue;
        const ux = (bx - ax) / L, uy = (by - ay) / L;
        for (; next < L; next += 3) {
          // At the edge of the middle band (观前街's benches stand along it, their backs to the band, out of the
          // walking lines along the shops), facing the shops.
          const nx = -uy * side, ny = ux * side, o = r.w / 2 - 3.9;
          const x = ax + ux * next + nx * o, y = ay + uy * next + ny * o, ring = footprint(x, y, ux, uy, nx, ny, 1.0, 0.45);
          if (nearJunction(x, y, r, 3) || !free(ring, x, y)) continue;
          put(x, y, Math.atan2(ny, nx), 3, 0, ring);
          side = -side;
          next += 30 - 3;
        }
        next -= L;
      }
    }
    for (const r of kept) {
      if (r.s !== STD.PEDESTRIAN || r.b || !GUANQIAN.has(nameOf(r.n)) || r.w < 5) continue;
      let next = 18, side = 1;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
        if (L < 1e-3) continue;
        const ux = (bx - ax) / L, uy = (by - ay) / L;
        for (; next < L; next += 3) {
          const nx = -uy * side, ny = ux * side, o = r.w / 2 - 1.0;
          const x = ax + ux * next + nx * o, y = ay + uy * next + ny * o, ring = footprint(x, y, ux, uy, nx, ny, 0.4, 0.35);
          if (!free(ring, x, y)) continue;
          put(x, y, Math.atan2(-ny, -nx), KIT.WOODBIN, 0, ring);
          side = -side;
          next += 50 - 3;
        }
        next -= L;
      }
    }
    // Fire hydrants, one every 120 m, half a metre in from the kerb.
    along((r) => streetWay(r) || (r.s === STD.LANE && r.w >= 5.5), 120, (r) => r.w / 2 + (frontOf(r) >= 1 ? 0.45 : 0.5), (x, y, ux, uy, nx, ny, r) => {
      const ring = footprint(x, y, ux, uy, nx, ny, 0.25, 0.25);
      if (nearJunction(x, y, r, 3) || !free(ring, x, y)) return false;
      put(x, y, Math.atan2(-ny, -nx), KIT.HYDRANT, 0, ring);
      return true;
    }, 0.3);
    // Switch cabinets at the back of the pavement, against a wall or a fence, every 250 m.
    along(streetWay, 250, (r) => r.w / 2 + frontOf(r) - 0.45, (x, y, ux, uy, nx, ny, r) => {
      const ring = footprint(x, y, ux, uy, nx, ny, 0.6, 0.3);
      if (nearJunction(x, y, r, 4) || !free(ring, x, y) || openFront.get(x + nx * 0.6, y + ny * 0.6)) return false;
      put(x, y, Math.atan2(-ny, -nx), KIT.CABINET, 0, ring);
      return true;
    }, 0.7);

    // Junctions of named car roads: where a way's vertex is shared with a way of another name.
    const ends = new Map();
    for (const r of kept) {
      // (Car roads only: a paved street cars don't use is closed off with stone balls, not signed.)
      if (r.k > 3 || r.u || nameOf(r.n) === '无名' || ((r.s === STD.PEDESTRIAN || r.s === STD.STONE || r.s === STD.OLD_LANE) && !r.o)) continue;
      for (let j = 0; j < r.p.length; j += 2) {
        const k = vkey(r.p[j], r.p[j + 1]);
        if (!ends.has(k)) ends.set(k, []);
        ends.get(k).push({ r, j });
      }
    }
    /** From vertex j of r, d metres along it in steps of dir (±2): the point and the unit direction of the walk, or null past its end. */
    const walk = (r, j, dir, d) => {
      let left = d, k = j;
      while (k + dir >= 0 && k + dir + 1 < r.p.length) {
        const ax = r.p[k], ay = r.p[k + 1], bx = r.p[k + dir], by = r.p[k + dir + 1], L = Math.hypot(bx - ax, by - ay);
        if (L >= left && L > 1e-3) return { x: ax + ((bx - ax) * left) / L, y: ay + ((by - ay) * left) / L, ux: (bx - ax) / L, uy: (by - ay) / L };
        left -= L;
        k += dir;
      }
      return null;
    };
    /**
     * The named car road that heads off from a junction (jx, jy) most nearly in direction (ux, uy): of the ways with a
     * vertex within 20 m of it, the one whose run 20-70 m out lies that way (a divided road's two carriageways leave
     * from different points). `prefer`: the road arrived on, for straight on.
     */
    const towards = (jx, jy, ux, uy, prefer) => {
      let best = null, bestDot = 0.75;
      for (const r of kept) {
        if (r.k > 3 || r.u || !nameOf(r.n) || nameOf(r.n) === '无名') continue;
        let near = false, far = null;
        for (let k = 0; k < r.p.length; k += 2) {
          const d = Math.hypot(r.p[k] - jx, r.p[k + 1] - jy);
          if (d < 20) near = true;
          if (d > 20 && d < 70 && (!far || d > far.d)) far = { d, x: r.p[k], y: r.p[k + 1] };
        }
        if (!near || !far) continue;
        const dot = ((far.x - jx) * ux + (far.y - jy) * uy) / far.d + (nameOf(r.n) === prefer ? 0.05 : 0);
        if (dot > bestDot) { bestDot = dot; best = nameOf(r.n); }
      }
      return best;
    };
    const signed = [];
    const tooClose = (x, y, name, d) => signed.some((s) => s.name === name && Math.hypot(s.x - x, s.y - y) < d);
    /** The way leaving a junction vertex in direction (ux, uy) most nearly, and its unit vector. */
    const leaving = (list, ux, uy) => {
      let best = null, bestDot = 0.7;
      for (const { r, j } of list) {
        for (const dj of [2, -2]) {
          const k = j + dj;
          if (k < 0 || k + 1 >= r.p.length) continue;
          if (r.o && (dj > 0 ? r.o < 0 : r.o > 0)) continue;
          const vx = r.p[k] - r.p[j], vy = r.p[k + 1] - r.p[j + 1], L = Math.hypot(vx, vy) || 1;
          const dot = (vx * ux + vy * uy) / L;
          if (dot > bestDot) { bestDot = dot; best = { r, ux: vx / L, uy: vy / L }; }
        }
      }
      return best;
    };
    for (const list of ends.values()) {
      const named = new Set(list.map(({ r }) => nameOf(r.n)));
      if (named.size < 2) continue;
      for (const { r, j } of list) {
        if (!streetWay(r) || r.b) continue;
        // Arriving along r from the side of dj (one-way: only in its direction of travel); the kerb on the right.
        for (const dj of [-2, 2]) {
          if (r.o && (dj < 0 ? r.o < 0 : r.o > 0)) continue;
          const name = nameOf(r.n);
          const sign = (back, o, ha, hc) => {
            const w = walk(r, j, dj, back);
            if (!w) return null;
            // w.ux, w.uy point away from the junction: travel is the other way.
            const ux = -w.ux, uy = -w.uy, nx = uy, ny = -ux, x = w.x + nx * o, y = w.y + ny * o;
            return { x, y, ux, uy, ring: footprint(x, y, ux, uy, nx, ny, ha, hc) };
          };
          // The road-name light box, 9 m short of the junction on the right-hand corner, standing along the road it
          // names (its faces to the carriageway and the shops, as Suzhou's are); blue strip east-west, green north-south.
          const s9 = sign(9, r.w / 2 + 0.6, 0.5, 0.2);
          // (And off the fill by the strict reading, as the 现实表's fixtures: 临顿路's box by 建新巷 came on it at
          // (285,-26) when the ways were cleaned, invariants r9 gen 2. No 现实表 row records these boxes.)
          if (s9 && !tooClose(s9.x, s9.y, name, 25) && free(s9.ring, s9.x, s9.y) && !onStrictFill(s9.ring)) {
            put(s9.x, s9.y, Math.atan2(s9.ux, -s9.uy), KIT.NAME, text(`${name}|${py(name)}|${runsEastWest(name) ? 'ew' : 'ns'}`), s9.ring);
            signed.push({ x: s9.x, y: s9.y, name });
          }
          // Where two main roads cross: the direction sign 35 m before, over the right-hand lanes.
          const cross = list.find((o) => o.r !== r && o.r.s === STD.MAIN && nameOf(o.r.n) !== name);
          if (r.s !== STD.MAIN || !cross) continue;
          const s35 = sign(35, r.w / 2 + 0.7, 0.35, 0.35);
          if (!s35) continue;
          const { ux, uy } = s35;
          const jx = r.p[j], jy = r.p[j + 1];
          const left = towards(jx, jy, -uy, ux), right = towards(jx, jy, uy, -ux), ahead = towards(jx, jy, ux, uy, name);
          if (left && right && free(s35.ring, s35.x, s35.y) && !tooClose(s35.x, s35.y, '指路' + name, 60)) {
            put(s35.x, s35.y, Math.atan2(-uy, -ux), KIT.GUIDE, text(`${left}|${ahead || name}|${right}`), s35.ring);
            signed.push({ x: s35.x, y: s35.y, name: '指路' + name });
          }
        }
      }
    }
    // Brown signs to the sights, at junctions within 700 m of them: name, arrow (which way, as the traffic sees it),
    // distance in tens of metres. One per sight per 250 m.
    const SIGHTS = { 拙政园: 'Humble Administrator\'s Garden', 狮子林: 'Lion Grove Garden', 网师园: 'Master of Nets Garden', 沧浪亭: 'Canglang Pavilion', 耦园: 'Couple\'s Garden', 北寺塔: 'North Temple Pagoda', 苏州博物馆: 'Suzhou Museum', 观前街: 'Guanqian Street', 盘门景区: 'Panmen Scenic Area', 双塔: 'Twin Pagodas', 怡园: 'Garden of Pleasance', 苏州文庙: 'Confucian Temple', 玄妙观: 'Xuanmiao Temple', 平江路: 'Pingjiang Road' };
    const brown = [];
    for (const list of ends.values()) {
      if (new Set(list.map(({ r }) => nameOf(r.n))).size < 2) continue;
      for (const { r, j } of list) {
        if (!streetWay(r) || r.b || r.o) continue;
        const k = j >= 2 ? j - 2 : j + 2;
        const jx = r.p[j], jy = r.p[j + 1], L = Math.hypot(r.p[k] - jx, r.p[k + 1] - jy);
        if (L < 30) continue;
        const ux = (jx - r.p[k]) / L, uy = (jy - r.p[k + 1]) / L, nx = uy, ny = -ux;
        for (const p of pois) {
          const sight = nameOf(p.n);
          if (!SIGHTS[sight]) continue;
          const d = Math.hypot(p.x - jx, p.y - jy);
          if (d < 120 || d > 700 || brown.some((b) => b.sight === sight && Math.hypot(b.x - jx, b.y - jy) < 250)) continue;
          const o = r.w / 2 + 0.6, x = jx - ux * 16 + nx * o, y = jy - uy * 16 + ny * o, ring = footprint(x, y, ux, uy, nx, ny, 0.45, 0.3);
          if (!free(ring, x, y)) continue;
          const vx = (p.x - jx) / d, vy = (p.y - jy) / d, fwd = vx * ux + vy * uy, lat = vx * nx + vy * ny;
          const arrow = fwd > 0.7 ? '↑' : lat > 0 ? '→' : '←';
          put(x, y, Math.atan2(-uy, -ux), KIT.BROWN, text(`${sight}|${SIGHTS[sight]}|${arrow}|${Math.round(d / 10) * 10}m`), ring);
          brown.push({ sight, x: jx, y: jy });
          break;
        }
      }
    }
    // On the pedestrian streets too (观前街 2016: brown fingerposts to 玄妙观 and the gardens at the corners), 8 m short
    // of the corner by the shops' side, one per sight per 150 m (ISSUES B101). (`ends` leaves the pedestrian streets
    // out: their corners are gathered here, with whatever meets them.)
    const pedEnds = new Map();
    for (const r of kept) {
      if (r.k > 3 || r.u || !nameOf(r.n) || nameOf(r.n) === '无名') continue;
      for (let j = 0; j < r.p.length; j += 2) {
        const k = vkey(r.p[j], r.p[j + 1]);
        if (!pedEnds.has(k)) pedEnds.set(k, []);
        pedEnds.get(k).push({ r, j });
      }
    }
    for (const list of pedEnds.values()) {
      if (new Set(list.map(({ r }) => nameOf(r.n))).size < 2) continue;
      for (const { r, j } of list) {
        // (Not on a paved street cars drive down, 仓街: a post there stands in their lane; those get the drivers' signs.)
        if (r.s !== STD.PEDESTRIAN || r.b || r.w < 5 || r.k < 2) continue;
        const k = j >= 2 ? j - 2 : j + 2;
        const jx = r.p[j], jy = r.p[j + 1], L = Math.hypot(r.p[k] - jx, r.p[k + 1] - jy);
        if (L < 20) continue;
        const ux = (jx - r.p[k]) / L, uy = (jy - r.p[k + 1]) / L, nx = uy, ny = -ux;
        for (const p of pois) {
          const sight = nameOf(p.n);
          if (!SIGHTS[sight] || sight === nameOf(r.n)) continue;
          const d = Math.hypot(p.x - jx, p.y - jy);
          // (Further than the drivers' signs: on foot a garden a kilometre off is still the way to go.)
          if (d < 60 || d > 1000 || brown.some((b) => b.sight === sight && Math.hypot(b.x - jx, b.y - jy) < 150)) continue;
          // A spot clear of the lanterns, planters and bins along the sides, back past the junction's asphalt (the paving
          // stops at the cross street's edge, and a post there stood on the junction fill: the furniture check), a little
          // further in or back if need be.
          const reach = Math.max(...list.map(({ r: q }) => q.w / 2)) + 5;
          let spot = null;
          for (const back of [reach, reach + 4, reach + 8]) {
            for (const o of [r.w / 2 - 1.0, r.w / 2 - 1.9, r.w / 2 - 2.8]) {
              const x = jx - ux * back + nx * o, y = jy - uy * back + ny * o, ring = footprint(x, y, ux, uy, nx, ny, 0.45, 0.3);
              if (free(ring, x, y)) { spot = { x, y, ring }; break; }
            }
            if (spot) break;
          }
          if (!spot) continue;
          const vx = (p.x - jx) / d, vy = (p.y - jy) / d, fwd = vx * ux + vy * uy, lat = vx * nx + vy * ny;
          const arrow = fwd > 0.7 ? '↑' : lat > 0 ? '→' : '←';
          put(spot.x, spot.y, Math.atan2(-uy, -ux), KIT.BROWN, text(`${sight}|${SIGHTS[sight]}|${arrow}|${Math.round(d / 10) * 10}m`), spot.ring);
          brown.push({ sight, x: jx, y: jy });
          break;
        }
      }
    }
    // The tourist map boards of the 观前街 streets (观前街 2016: a framed map of the streets round 玄妙观 on two posts at
    // the middle band's edge every hundred metres or so), each showing the streets round where it stands (amenities.ts
    // draws the map from the data; eight at most, the atlas's room). ISSUES B101.
    {
      let boards = 0;
      for (const r of kept) {
        if (boards >= 8 || r.s !== STD.PEDESTRIAN || r.b || !GUANQIAN.has(nameOf(r.n)) || r.w < 8) continue;
        let next = 60, side = 1;
        for (let j = 0; j + 3 < r.p.length && boards < 8; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
          if (L < 1e-3) continue;
          const ux = (bx - ax) / L, uy = (by - ay) / L;
          for (; next < L && boards < 8; next += 3) {
            const nx = -uy * side, ny = ux * side, o = r.w / 2 - 3.9;
            const x = ax + ux * next + nx * o, y = ay + uy * next + ny * o, ring = footprint(x, y, ux, uy, nx, ny, 0.75, 0.3);
            if (nearJunction(x, y, r, 6) || !free(ring, x, y)) continue;
            put(x, y, Math.atan2(ny, nx), KIT.BOARD, text(`${nameOf(r.n)}|${r1(x)}|${r1(y)}`), ring);
            boards++;
            side = -side;
            next += 120 - 3;
          }
          next -= L;
        }
      }
    }
    // Speed limits, 40 m past a junction where the way runs on: 40 on the main roads, 30 on the streets; 150 m apart.
    const limits = [];
    for (const list of ends.values()) {
      if (new Set(list.map(({ r }) => nameOf(r.n))).size < 2) continue;
      for (const { r, j } of list) {
        if (!streetWay(r) || r.b) continue;
        for (const dj of [2, -2]) {
          if (r.o && (dj > 0 ? r.o < 0 : r.o > 0)) continue;
          if (!walk(r, j, dj, 120)) continue;
          const w = walk(r, j, dj, 40);
          const ux = w.ux, uy = w.uy, nx = uy, ny = -ux, o = r.w / 2 + 0.6, x = w.x + nx * o, y = w.y + ny * o;
          const ring = footprint(x, y, ux, uy, nx, ny, 0.3, 0.3);
          if (limits.some((l) => Math.hypot(l[0] - x, l[1] - y) < 150) || nearJunction(x, y, r, 4) || !free(ring, x, y)) continue;
          put(x, y, Math.atan2(-uy, -ux), KIT.ROUND, r.s === STD.MAIN ? ROUND.LIMIT40 : ROUND.LIMIT30, ring);
          limits.push([x, y]);
        }
      }
    }
    // No lorries where a car road comes in over the moat: 25 m inside the town line, on the right of the way in.
    const townLine = [...boundary, boundary[0], boundary[1]];
    for (const r of kept) {
      if (r.k > 3 || r.u) continue;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const seg = r.p.slice(j, j + 4);
        if (!segsCross(seg, townLine)) continue;
        const [ax, ay, bx, by] = seg, L = Math.hypot(bx - ax, by - ay) || 1;
        // Inward: toward the end of the segment that lies in town.
        const inward = inTownNew(bx, by) ? 1 : -1;
        if (r.o && r.o !== inward) continue;
        const ux = ((bx - ax) / L) * inward, uy = ((by - ay) / L) * inward, nx = uy, ny = -ux;
        const [sx, sy] = inward > 0 ? [ax, ay] : [bx, by];
        for (const d of [30, 38, 46, 54]) {
          const o = r.w / 2 + 0.6, x = sx + ux * d + nx * o, y = sy + uy * d + ny * o, ring = footprint(x, y, ux, uy, nx, ny, 0.3, 0.3);
          if (!free(ring, x, y) || wet.get(x, y)) continue;
          put(x, y, Math.atan2(-uy, -ux), KIT.ROUND, ROUND.NO_LORRY, ring);
          break;
        }
      }
    }
    // Car-park guidance screens: one on each of these main roads, 30-150 m before its junction with the cross street
    // the car park is named after (凤凰街 2022: the screen before 西大街's car parks).
    for (const [road, crossRoad, label] of [['凤凰街', '十全街', '十全街停车场'], ['人民路', '景德路', '察院场停车场'], ['干将东路', '临顿路', '临顿路停车场'], ['临顿路', '干将东路', '观前街停车场'], ['竹辉路', '凤凰街', '竹辉路停车场']]) {
      let target = null;
      for (const list of ends.values()) {
        const names = new Set(list.map(({ r }) => nameOf(r.n)));
        if (names.has(road) && names.has(crossRoad)) { const { r, j } = list[0]; target = [r.p[j], r.p[j + 1]]; break; }
      }
      if (!target) { log(`[mini] 停车诱导屏: ${road} 和 ${crossRoad} 不相交`); continue; }
      let best = null;
      along((r) => nameOf(r.n) === road && r.s === STD.MAIN, 12, (r) => r.w / 2 + 1.15, (x, y, ux, uy, nx, ny, r) => {
        const d = Math.hypot(x - target[0], y - target[1]);
        if (d < 30 || d > 150) return false;
        // (The board faces the traffic, so its 1.7 m runs across the pavement: B118, it reached 0.1 m into the road.)
        const ring = footprint(x, y, ux, uy, nx, ny, 0.15, 0.85);
        if (nearJunction(x, y, r, 10) || !free(ring, x, y)) return false;
        // Facing the traffic that comes on toward the junction.
        const toward = (target[0] - x) * ux + (target[1] - y) * uy > 0 ? 1 : -1;
        if (!best || d < best.d) best = { d, x, y, face: Math.atan2(-uy * toward, -ux * toward), ring };
        return false;
      }, 0.2);
      if (best) put(best.x, best.y, best.face, KIT.PARK, text(`${label}|${20 + Math.floor(hash01(best.x * 7 + best.y) * 180)}`), best.ring);
    }
    // Public bike docks: one row of eight on each street the panoramas still show them on, 1.85 m deep, 3.3 / 4.15 m
    // along with the kiosk (B118: on the far side of the street the bikes and the kiosk reached 0.1 m into it). A
    // street's 2.6 m pavement would keep 0.45 m beside it, so first just behind the pavement where nothing stands,
    // then by the kerb.
    for (const road of ['东北街', '景德路']) {
      let done = false;
      for (const behind of [true, false]) {
        along((r) => nameOf(r.n) === road && frontOf(r) >= 2.4, 60, (r) => (behind ? r.w / 2 + frontOf(r) + 0.6 : r.w / 2 + 0.95), (x, y, ux, uy, nx, ny, r) => {
          if (done) return false;
          const face = Math.atan2(-nx, ny), fx = Math.cos(face), fy = Math.sin(face);
          const ring = [[-0.65, -3.3], [1.2, -3.3], [1.2, 4.15], [-0.65, 4.15]].flatMap(([p, q]) => [x - fy * p + fx * q, y + fx * p + fy * q]);
          if (nearJunction(x, y, r, 8) || !free(ring, x, y) || (behind && crossesWalls(ring))) return false;
          // (Turned round over the same ground: the rail and kiosk at the back, the bikes' backs to the street.)
          put(x + nx * 0.55, y + ny * 0.55, Math.atan2(-Math.sin(face), -Math.cos(face)), KIT.DOCK, 8, ring);
          done = true;
          return true;
        });
      }
    }
    // Railings and planters (art-style.html「护栏和花箱」), only where 百度全景 shows them, each a stretch of a named
    // street round a real spot (suzhou-core metres, warped here), on one side (a compass direction):
    //  - the brown lattice railing between the non-motor lane and the pavement, in front of the shops of 干将东路's
    //    north side by 唐家巷 and 百润家 (2021; none by 仓街, 苏公弄, 官太尉桥). The game has no non-motor lane there,
    //    so it stands at the kerb, panels of 1.6 m, unbroken past the trees behind it; the grey kerb railing gives way
    //    to it there (the way's kx, laneFences.ts): one railing, as the panoramas have, not two (r12 had both, R80).
    //  - the light blue and white railing at 景德路's kerb, short runs where the kerb hedges stop (学士街, 养育巷, 2020).
    //  - white square planters in a row along the kerb of 干将东路's south side inside 相门 (2021, 2022).
    //  - red-brown wooden planters with a young tree, along the west pavement of 带城桥路 north of 竹辉路 (2020, 2022).
    //  - dark brown flower troughs joined by low iron rails, in front of the shops at 十全街's west end (2022).
    // Kinds 29-33 (amenities.ts); a railing panel's n is its length in dm, a trough's n is 1 when a rail joins it to the
    // next. The planters' greenery is a tree record (a shrub in the white box, a young osmanthus in the wooden one).
    {
      const RAIL = { LATTICE: 29, BLUE: 30, WHITE: 31, WOOD: 32, TROUGH: 33 };
      const N = [0, 1], S = [0, -1], W = [-1, 0];
      // [street, real x, real y, half length (m), side, kind, spacing (m), offset from the kerb (m), half depth across]
      const RUNS = [
        // (r12 全景: 干将东路's lattice at the kerb of the bike lane, 0.2–0.4 m in, one run unbroken past the trees behind it,
        // 1135 h330, 1147 h320, 2021-04, and no other railing there; the compact map has no bike lane, so 0.3 m in from
        // its kerb, where the grey kerb railing (laneFences.ts, 0.35 m in) stood, which gives way to it (R80: r12 put it
        // 0.6 m in, behind the grey one). The trees behind it at the pavement's back.
        // 景德路's blue rail stands between the motor lanes and the bike lane, 2022-09 b h170 c h180: no bike lane on the
        // compact map's 景德路 either, so at the kerb too, the trees behind it.)
        ['干将东路', 728, -97, 32, N, RAIL.LATTICE, 1.6, 0.3, 0.06],
        ['干将东路', 1136, 17, 32, N, RAIL.LATTICE, 1.6, 0.3, 0.06],
        ['景德路', -1335, 20, 8, S, RAIL.BLUE, 2.0, 0.3, 0.12],
        ['景德路', -1145, 58, 8, N, RAIL.BLUE, 2.0, 0.3, 0.12],
        ['景德路', -1040, 72, 8, S, RAIL.BLUE, 2.0, 0.3, 0.12],
        ['景德路', -858, 108, 6, N, RAIL.BLUE, 2.0, 0.3, 0.12],
        ['干将东路', 1506, 90, 24, S, RAIL.WHITE, 3.0, 0.6, 0.38],
        ['带城桥路', 757, -1640, 6, W, RAIL.WOOD, 5.0, 1.3, 0.62],
        ['带城桥路', 760, -1555, 40, W, RAIL.WOOD, 5.5, 1.3, 0.62],
        ['带城桥路', 762, -1422, 22, W, RAIL.WOOD, 5.5, 1.3, 0.62],
        ['十全街', 30, -1205, 7, N, RAIL.TROUGH, 1.7, 0.55, 0.26],
      ];
      // Narrow keep-outs: the railing may pass a street tree's trunk or a lamp at arm's length, not go through it.
      // (Not the trees for the lattice and the blue rail at the kerb, which run on past them, the trees moved in behind by
      // kerbBand.mjs: r12 全景.)
      const hard = new Raster(gridBounds, 0.25), treesHard = new Raster(gridBounds, 0.25);
      for (let i = 0; i + 3 < street.trees.length; i += TREE_STRIDE) treesHard.strokeLine([street.trees[i], street.trees[i + 1], street.trees[i], street.trees[i + 1]], 0.35);
      for (let i = 0; i + 2 < street.lamps.length; i += 3) hard.strokeLine([street.lamps[i], street.lamps[i + 1], street.lamps[i], street.lamps[i + 1]], 0.3);
      for (let i = 0; i + 2 < lanterns.length; i += 3) hard.strokeLine([lanterns[i], lanterns[i + 1], lanterns[i], lanterns[i + 1]], 0.3);
      for (let i = 0; i + 3 < poles.length; i += 4) hard.strokeLine([poles[i], poles[i + 1], poles[i], poles[i + 1]], 0.3);
      for (const st of stopList) hard.fill([st.ring], 1, 1);
      for (const ring of fixRings) hard.fill([ring], 1, 0.2);
      // (The kerb railings stand just up on the pavement: off the carriageways, with no half metre to spare.)
      const kerbs = new Raster(gridBounds, 0.25);
      for (const r of kept) if (r.k <= 3 && !r.u && !((r.s === STD.PEDESTRIAN || r.s === STD.STONE || r.s === STD.OLD_LANE) && !r.o)) kerbs.strokeLine(r.p, r.w / 2 + 0.05);
      const missing = [];
      for (const [name, rx, ry, half, [dx, dy], kind, step, off, depth] of RUNS) {
        const [cx, cy] = warp(rx, ry);
        const placed = [], why = { near: 0, side: 0, junction: 0, hard: 0, solid: 0, road: 0, town: 0 };
        let best = 1e9;
        for (const r of kept) {
          if (nameOf(r.n) !== name || r.k > 3 || r.b || r.u) continue;
          for (const side of r.o ? [-r.o] : [1, -1]) {
            let next = 0;
            for (let j = 0; j + 3 < r.p.length; j += 2) {
              const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
              if (L < 1e-3) continue;
              const ux = (bx - ax) / L, uy = (by - ay) / L, nx = -uy * side, ny = ux * side;
              if (nx * dx + ny * dy < 0.5) { why.side++; next = 0; continue; }
              // (A spot that's taken moves on half a metre; a placed one a full step.)
              for (; next < L; next += 0.5) {
                const px = ax + ux * next, py = ay + uy * next;
                best = Math.min(best, Math.hypot(px - cx, py - cy));
                if (Math.hypot(px - cx, py - cy) > half) continue;
                why.near++;
                const x = px + nx * (r.w / 2 + off), y = py + ny * (r.w / 2 + off);
                const ring = footprint(x, y, ux, uy, nx, ny, step / 2 - 0.05, depth);
                if (nearJunction(x, y, r, 3)) { why.junction++; continue; }
                if (hard.hits([ring]) || (kind !== RAIL.LATTICE && kind !== RAIL.BLUE && treesHard.hits([ring]))) { why.hard++; continue; }
                if (solid.hits([ring], 0.2)) { why.solid++; continue; }
                if (kerbs.hits([ring])) { why.road++; continue; }
                if (!inTownNew(x, y)) { why.town++; continue; }
                next += step - 0.5;
                placed.push([x, y, Math.atan2(-ny, -nx), kind, kind === RAIL.LATTICE || kind === RAIL.BLUE ? Math.round(step * 10) : 0, ring, r, ux, uy]);
              }
              next -= L;
            }
          }
        }
        if (!placed.length) { missing.push(`${name}(${rx},${ry})→(${cx.toFixed(0)},${cy.toFixed(0)}) 最近 ${best.toFixed(0)} m ${JSON.stringify(why)}`); continue; }
        // A trough joins the next one along when it stands a step away.
        if (kind === RAIL.TROUGH) for (const p of placed) p[4] = placed.some((q) => q !== p && Math.abs(Math.hypot(q[0] - p[0], q[1] - p[1]) - step) < 0.2 && (q[0] - p[0]) * Math.cos(p[2] + Math.PI / 2) + (q[1] - p[1]) * Math.sin(p[2] + Math.PI / 2) > 0) ? 1 : 0;
        // Where the lattice stands, the way's grey kerb railing gives way (kx: its first panel's end to its last's, per way).
        if (kind === RAIL.LATTICE) {
          const byWay = new Map();
          for (const p of placed) byWay.set(p[6], [...(byWay.get(p[6]) ?? []), p]);
          for (const [r, ps] of byWay) {
            if (!r.kp) continue;
            const [, , , , , , , ux, uy] = ps[0], along = (p) => p[0] * ux + p[1] * uy;
            ps.sort((p, q) => along(p) - along(q));
            const a = ps[0], b = ps[ps.length - 1], h = step / 2;
            r.kx = [...(r.kx ?? []), r1(a[0] - ux * h), r1(a[1] - uy * h), r1(b[0] + ux * h), r1(b[1] + uy * h)];
          }
        }
        for (const [x, y, face, k, n, ring] of placed) {
          put(x, y, face, k, n, ring);
          if (k === RAIL.WHITE) street.trees.push(r1(x), r1(y), 0.8, TREE.SHRUB);
          if (k === RAIL.WOOD) street.trees.push(r1(x), r1(y), Math.round((0.75 + hash01(Math.round(x * 13 + y * 7)) * 0.1) * 100) / 100, TREE.OSMANTHUS);
        }
      }
      if (missing.length) log(`[mini] 护栏和花箱：这些地方没放上 ${missing.join(' ')}`);
      Object.assign(KIT, { LATTICE: 29, BLUE: 30, WHITE: 31, WOOD: 32, TROUGH: 33 });
    }
    // Lamps by the street: hanging lanterns on 景德路 west of 学士街 and 带城桥路; tall twin LED lamps on 干将路.
    const HANG = new Set(['景德路', '带城桥路']), TALL = new Set(['干将东路', '干将西路']);
    // (养育巷 red, 全景 2020-03 C6 #2, B117.)
    const FLAG_STREETS = new Map([['临顿路', 0], ['北园路', 1], ['王天井巷', 1], ['河沿下塘', 1], ['中街路', 1], ['养育巷', 1]]);
    const lampWay = new Map();
    for (const r of kept) {
      const n = nameOf(r.n);
      if (HANG.has(n) || TALL.has(n) || n === '十全街' || FLAG_STREETS.has(n)) for (let j = 0; j + 3 < r.p.length; j += 2) lampWay.set(r, n);
    }
    const nearestWay = (x, y) => {
      let best = null, bd = 12;
      for (const sg of fronts.near(x, y, 6)) {
        const d = closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2];
        if (d < bd) { bd = d; best = sg.r; }
      }
      return best;
    };
    const plain = [];
    let flags = 0;
    for (let i = 0; i + 2 < street.lamps.length; i += 3) {
      const [x, y, a] = street.lamps.slice(i, i + 3);
      const r = nearestWay(x, y), n = r ? nameOf(r.n) : '';
      // (景德路: only the stretch without belts, west of 学士街; the belts carry the 宫灯.)
      if (HANG.has(n) && !(n === '景德路' && r.v)) { estateFix.push(x, y, a, KIT.HANG, 0); counts[KIT.HANG] = (counts[KIT.HANG] ?? 0) + 1; continue; }
      if (TALL.has(n) && inTownNew(x, y)) { estateFix.push(x, y, a, KIT.TALL, 0); counts[KIT.TALL] = (counts[KIT.TALL] ?? 0) + 1; continue; }
      if (n === '十全街' && flags++ % 2 === 0) { estateFix.push(x, y, a, KIT.FLAG, 0); counts[KIT.FLAG] = (counts[KIT.FLAG] ?? 0) + 1; }
      // (B116: banners on the lamps of 临顿路 (blue 姑苏) and 北园路, 王天井巷, 中街路 (red 文明苏州), 全景 2019-20.)
      else if (FLAG_STREETS.has(n) && inTownNew(x, y) && flags++ % 2 === 0) { estateFix.push(x, y, a, KIT.FLAG, FLAG_STREETS.get(n)); counts[KIT.FLAG] = (counts[KIT.FLAG] ?? 0) + 1; }
      plain.push(x, y, a);
    }
    street.lamps = plain;
    const label = { 3: 'BENCH', ...Object.fromEntries(Object.entries(KIT).map(([k, v]) => [v, k])) };
    log(`[mini] 街道设施 (G14): ${Object.entries(counts).map(([k, n]) => `${label[k]} ${n}`).join('，')}`);
  }

  // ----- 工地：外墙出新 (ISSUES B69; art-style.html「工地：外墙出新」, B27) -----
  // Four walk-ups (4-6 storeys, on a street or in an estate) having their walls done up at once, far apart: steel
  // tube scaffolding up a long side (the street front if it has room) under green safety netting, a hoarding round the ground before it (dark
  // green panels with a white top band over a yellow-and-black striped foot, 西大营门 2022; or blue profiled sheet,
  // 东二路 2020), a gap in it for the gate, the blue 工程概况牌 by the gate, sand, bricks, cement and rubble in bags
  // (东一路 2020), mud trodden out. Only where the building stands back from the street enough for all that to be off
  // the pavement. Records [ax, ay, bx, by, height, hoarding distance, look]: the front a→b (outside to the right).
  {
    const SITES = 4, GAP = 320, OUT = 3.2;
    const fixed = new Raster(gridBounds, 0.5);
    for (const ring of fixRings) fixed.fill([ring], 1, 0.5);
    const cands = [];
    for (const b of streetBuildings) {
      if (b.style !== STYLE.MODERN || b.h < 10 || b.h > 21 || b.out?.civic) continue;
      const R = b.ring;
      R.forEach((_, e) => {
        // (A street front first; else a long side on the estate's open ground.)
        const front = b.fronts?.[e] === 1;
        const [ax, ay] = R[e], [bx, by] = R[(e + 1) % R.length], L = Math.hypot(bx - ax, by - ay);
        if (L < 12 || L > 34) return;
        const ux = (bx - ax) / L, uy = (by - ay) / L, nx = uy, ny = -ux;
        // The ground before it, to the hoarding and a metre past: clear of streets, houses, walls, trees.
        const yard = [ax - ux * 0.8 + nx * 0.2, ay - uy * 0.8 + ny * 0.2, bx + ux * 0.8 + nx * 0.2, by + uy * 0.8 + ny * 0.2, bx + ux * 0.8 + nx * (OUT + 1), by + uy * 0.8 + ny * (OUT + 1), ax - ux * 0.8 + nx * (OUT + 1), ay - uy * 0.8 + ny * (OUT + 1)];
        if (intrusion(yard).d > 0 || blocked.hits([yard]) || wallLine.hits([yard]) || fixed.hits([yard]) || !inTownNew(ax, ay)) return;
        // And open ground past the hoarding (not a slot between two blocks): no house within 3 m of it.
        const beyond = [ax + nx * (OUT + 1), ay + ny * (OUT + 1), bx + nx * (OUT + 1), by + ny * (OUT + 1), bx + nx * (OUT + 4), by + ny * (OUT + 4), ax + nx * (OUT + 4), ay + ny * (OUT + 4)];
        if (solid.hits([beyond])) return;
        let clear = true;
        for (const q of streetBuildings) if (q !== b && Math.hypot(q.ring[0][0] - ax, q.ring[0][1] - ay) < 60 && pointInRing(q.ring[0], unflat(yard))) clear = false;
        if (clear && !solid.hits([[ax + ux * 0.5 + nx * 0.6, ay + uy * 0.5 + ny * 0.6, bx - ux * 0.5 + nx * 0.6, by - uy * 0.5 + ny * 0.6, bx - ux * 0.5 + nx * OUT, by - uy * 0.5 + ny * OUT, ax + ux * 0.5 + nx * OUT, ay + uy * 0.5 + ny * OUT]])) cands.push({ ax, ay, bx, by, h: b.h, yard, score: hash01(Math.round(ax * 13) + Math.round(ay * 7)) - (front ? 1 : 0) });
      });
    }
    cands.sort((p, q) => p.score - q.score);
    const picked = [];
    for (const c of cands) {
      if (picked.length >= SITES || picked.some((p) => Math.hypot(p.ax - c.ax, p.ay - c.ay) < GAP)) continue;
      picked.push(c);
      sites.push(r1(c.ax), r1(c.ay), r1(c.bx), r1(c.by), c.h, OUT, picked.length % 2);
      fixRings.push(c.yard);
    }
    // Nothing of the street's in the yard.
    const yards = picked.map((c) => unflat(c.yard)), inYard = (x, y) => yards.some((R) => pointInRing([x, y], R));
    street.trees = street.trees.filter((_, i, a) => !inYard(a[i - (i % TREE_STRIDE)], a[i - (i % TREE_STRIDE) + 1]));
    street.vehicles = street.vehicles.filter((_, i, a) => !inYard(a[i - (i % 5)], a[i - (i % 5) + 1]));
    log(`[mini] 工地 (B69): ${picked.length} 处（候选 ${cands.length}）：${picked.map((c) => `(${Math.round(c.ax)},${Math.round(c.ay)})`).join(' ')}`);
  }

  // ----- 仁恒仓街的设施 (ISSUES B70; B52's leftovers) -----
  // No panorama inside; the opening reports (腾讯新闻、搜狐 2023-24) and the satellite: in 叠翠庭院 李尚秀's cats,
  // abstract line drawings in metal sitting on the steps; on 枕河广场 by the inner canal 大卷伸嗣's「重力与恩宠」, a
  // 7 m vase of pierced gold metal; on the square at 仓街 Florentijn Hofman's two stainless magpies「喜上眉梢」; down
  // the canal a row of small white-roofed stalls (the satellite); slim modern lamps in place of the pedestrian
  // streets' palace lanterns. Records in `amenities`: 10 the cats on their steps, 11 the vase, 12 the magpies,
  // 13 a white stall, 14 a slim lamp.
  if (renhengSite) {
    const inSite = (x, y) => pointInRing([x, y], renhengSite);
    let lamps = 0;
    const kept2 = [];
    for (let i = 0; i + 2 < lanterns.length; i += 3) {
      if (inSite(lanterns[i], lanterns[i + 1])) { estateFix.push(lanterns[i], lanterns[i + 1], lanterns[i + 2], 14, 0); lamps++; } else kept2.push(...lanterns.slice(i, i + 3));
    }
    lanterns = kept2;
    const at = renhengAt, lv = at.laneV, ang = (u, v) => { const [x0, y0] = at(u, v), [x1, y1] = at(u + 1, v); return Math.atan2(y1 - y0, x1 - x0); };
    const room = (x, y, r) => { const ring = [x - r, y - r, x + r, y - r, x + r, y + r, x - r, y + r]; return !solid.hits([ring], 0.2) && intrusion(ring).d <= 0; };
    const put = (u, v, kind, r, faceOff = 0) => {
      const [x, y] = at(u, v);
      if (!room(x, y, r)) return false;
      estateFix.push(r1(x), r1(y), Math.round((ang(u, v) + faceOff) * 1000) / 1000, kind, 0);
      fixRings.push([x - r, y - r, x + r, y - r, x + r, y + r, x - r, y + r]);
      return true;
    };
    const court = (lv('戴家弄', 158) + lv('三官弄', 158)) / 2;
    const done = { cats: put(158, court, 10, 3, Math.PI / 2), vase: put(201, (lv('戴家弄', 201) + lv('三官弄', 201)) / 2, 11, 2) };
    // The magpies on the square by 仓街 (wherever on it there's room, nearest the corner first).
    done.magpies = [[26, 6], [30, 14], [24, 20], [34, 8], [30, 50], [24, 44]].some(([u, v]) => put(u, v, 12, 2.5, Math.PI / 2));
    // The stalls between the blocks and the lane by the canal: at each step along, the first place across with room.
    let stalls = 0;
    for (let v = lv('狮子口', 200) + 6; v < lv('塔巷', 200) - 4; v += 7) if ([190, 193, 196, 199, 202].some((u) => put(u, v, 13, 1.8, -Math.PI / 2))) stalls++;
    log(`[mini] 仁恒仓街设施 (B70): 现代路灯 ${lamps}，小猫 ${done.cats ? 1 : 0}，宝瓶 ${done.vase ? 1 : 0}，喜鹊 ${done.magpies ? 1 : 0}，白棚 ${stalls}`);
  }

  // ----- 环古城风貌带的灯和坐凳 (ISSUES B71; B61's leftovers) -----
  // Along the moat walk (the footpaths kept in the belts, `mp`): a small 仿古 garden lamp every 30 m on the land side,
  // a bench every 60 m on the water side looking out over the moat. Where there's room (the belts' trees, walls).
  // Records in `amenities`: 15 a garden lamp, 3 a bench.
  {
    const near = new Raster(gridBounds, 0.5);
    for (let i = 0; i + 3 < street.trees.length; i += TREE_STRIDE) near.strokeLine([street.trees[i], street.trees[i + 1], street.trees[i], street.trees[i + 1]], 0.9);
    for (const ring of fixRings) near.fill([ring], 1, 0.5);
    let lamps = 0, benches = 0;
    for (const r of kept) {
      if (!r.mp || r.b) continue;
      let next = 10;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
        if (L < 1e-3) continue;
        const ux = (bx - ax) / L, uy = (by - ay) / L;
        for (; next < L; next += 30) {
          const cx = ax + ux * next, cy = ay + uy * next;
          // Which side the water is: the one wet a few metres out.
          let water = 0;
          for (const sd of [1, -1]) for (let d = 2; d <= 12 && !water; d += 1) if (wet.get(cx - uy * sd * d, cy + ux * sd * d)) water = sd;
          const land = water ? -water : 1;
          const off = r.w / 2 + 0.5;
          const lx = cx - uy * land * off, ly = cy + ux * land * off;
          const ok = (x, y, rad) => { const ring = [x - rad, y - rad, x + rad, y - rad, x + rad, y + rad, x - rad, y + rad]; return !solid.hits([ring], 0.1) && !wallLine.hits([ring], 0.1) && !near.hits([ring]) && !wet.get(x, y) && intrusion(ring).d <= 0 && !onCarriageway(ring); };
          if (ok(lx, ly, 0.3)) { estateFix.push(r1(lx), r1(ly), Math.round(Math.atan2(uy, ux) * 1000) / 1000, 15, 0); near.strokeLine([lx, ly, lx, ly], 0.6); lamps++; }
          if (water && Math.round(next / 30) % 2 === 0) {
            const bx2 = cx - uy * water * (r.w / 2 + 0.8), by2 = cy + ux * water * (r.w / 2 + 0.8);
            // Facing the water: its back to the path.
            const face = Math.atan2(ux * water, -uy * water);
            if (ok(bx2, by2, 0.9)) { estateFix.push(r1(bx2), r1(by2), Math.round(face * 1000) / 1000, 3, 0); near.strokeLine([bx2, by2, bx2, by2], 1.2); benches++; }
          }
        }
        next -= L;
      }
    }
    log(`[mini] 风貌带灯和坐凳 (B71): 庭院灯 ${lamps}，长椅 ${benches}`);
  }

  // ----- 扫街补的街头元素 (ISSUES B115; docs/sweep.md, the user 11-04: everything seen on the streets goes in) -----
  // From the panoramas, by real points (data/suzhou-core.json metres) snapped to their street: [what, street, from, to,
  // opts]; `to` null for a single thing. what, in `finds` (streetFinds.ts): 'art' a printed hoarding (opts.n its first
  // picture), 'hoard' a plain one (n 0 green, 1 blue), 'ad' an advert on the wall (n which, h its foot), 'stall'
  // vegetable stalls one after another, 'banner' a red banner on the wall (n its words, h its foot), 'railwall' a
  // brick-and-railing front, 'archway' (n 0 granite, 1 timber), 'balustrade'; in `estateFix` (amenities.ts kinds): 'cones',
  // 'posts' (flexible bollards), 'balls' (stone balls), 'bollards' (yellow and black), 'water' (water barriers, n 1
  // yellow), 'crowd' (steel crowd barriers), and one each of 'mirror', 'mast', 'psign', 'canopy', 'poster' (a poster light
  // box), 'cabinet'; 'wall' a white wall with lattice windows (`gardenWalls`); 'rock' a 太湖石 (`rockeries`); 'truck',
  // 'van', 'container', 'lorry', 'crane' parked (`dutyCars`). opts.at: 'back' the back of the pavement (default), 'kerb'
  // on the pavement by the kerb, 'road' on the carriageway by the kerb, 'water' at the water's edge beyond the kerb (干将路's
  // river), 'free' at the real point itself; opts.off: metres further out from there; opts.len: the line's length on the
  // compact map, about its middle (things kept at their real size). The side of the street is the side the real points
  // are on.
  {
    // A railing along the kerb stands just behind the kerb stone, its middle 0.25 m in (at 'kerb' is 0.75 in): the street
    // trees go behind it (kerbBand.mjs), road-standard 栏杆 (r12, 全景 0.2–0.5 m on 桃花桥路, 园林路, 干将东路).
    const KERB_RAIL_OFF = -0.5;
    const SWEEP_FINDS = [
      // D5 spot-check 11-10: 庆元坊's arm north to 马医科, the high white wall under grey tile coping along its east side,
      // a small door in it (全景 2014-05 庆元坊 #1 looking 79°, 349°, 169°).
      ['lowwall', '', [-450, -58], [-454, -33], { off: 0.3, h: 3.2 }],
      // D4 (B107's leftovers): 人民路's east side by the cleared lot north of 察院场, a white wall with lattice windows
      // under dark tiles, a blue printed hoarding at its south end (全景 2022-09 #17–18).
      ['wall', '人民路', [-358, 562], [-370, 606]],
      ['art', '人民路', [-354, 536], [-357, 559], { n: 4 }],
      // F1 (B114's leftovers): 北园路's south side east of 百家巷, printed hoardings of the city's public-service
      // pictures (全景 2019-04 #6–7); north of the road east of 880, lorries and a van on the open ground (#11–12).
      ['art', '北园路', [690, 1975], [768, 1966], { n: 0 }],
      ['truck', '北园路', [905, 1975], null, { at: 'free' }],
      ['truck', '北园路', [925, 1972], null, { at: 'free' }],
      ['van', '北园路', [945, 1969], null, { at: 'free' }],
      // D6 (B113's leftovers): along the shed row on 锦帆路's east side, the long 国家公益彩票 board over the shutters;
      // cones and flexible bollards by the gate opposite (全景 2019-04 #4–5).
      ['ad', '锦帆路', [-48, -446], [-48, -478], { n: 0, h: 3.0 }],
      ['cones', '锦帆路', [-75, -412], [-75, -424], { at: 'kerb' }],
      ['posts', '锦帆路', [-52, -414], [-52, -422], { at: 'kerb' }],
      // 吉由巷's corner: granite balls keeping cars off the step (#3).
      ['balls', '吉由巷', [-160, -190], [-150, -190], { at: 'kerb' }],
      // C5 (B109's leftovers): 新春巷's street market, stalls along both sides (全景 2016-03, 2022-01 #2).
      ['stall', '新春巷', [-655, 100], [-655, 72]],
      ['stall', '新春巷', [-638, 96], [-638, 76]],
      // E6 (B115). 干将东路's river belt by 宫巷: a terrace on the water with a big 太湖石, a red timber 牌楼 under grey
      // tiles between two granite 牌坊, a granite balustrade along the water (全景 2019-04 #18, 2021-04 #2).
      ['archway', '干将东路', [210, -228], [216, -228], { at: 'kerb', off: 3.5, len: 5, n: 0 }],
      ['archway', '干将东路', [232, -228], [240, -228], { at: 'kerb', off: 3.5, len: 7, n: 1 }],
      ['archway', '干将东路', [256, -228], [262, -228], { at: 'kerb', off: 3.5, len: 5, n: 0 }],
      ['rock', '干将东路', [224, -232], null, { at: 'kerb', off: 1.6 }],
      ['balustrade', '干将东路', [204, -228], [268, -228], { at: 'water', off: -0.5 }],
      // The telecom mast at 公园路's corner (干将东路 #9, 公园路 #2, 2021-22).
      ['mast', '干将东路', [334, -242], null],
      // 公园路: stone balls before the school's forecourt (#5), a blue canopy and crowd barriers at a school gate (#4),
      // cones by the park (#8), a poster box on the east side (#5).
      ['balls', '公园路', [356, -328], [357, -342], { at: 'kerb' }],
      ['canopy', '公园路', [376, -302], null, { at: 'back', off: -1.8 }],
      ['crowd', '公园路', [374, -296], [375, -308], { at: 'kerb' }],
      ['cones', '公园路', [387, -452], [388, -460], { at: 'kerb' }],
      ['poster', '公园路', [376, -338], null, { at: 'kerb' }],
      // 五卅路: stone balls and cones (#3), a water barrier and a flexible bollard (#4), a convex mirror at a lane's mouth
      // (#5), stone balls at the stadium end (#7), poster boxes (#4, #6).
      ['balls', '五卅路', [166, -386], [166, -394], { at: 'kerb' }],
      ['cones', '五卅路', [179, -396], [179, -400], { at: 'kerb' }],
      ['water', '五卅路', [181, -410], [181, -413], { at: 'kerb', n: 1 }],
      ['posts', '五卅路', [181, -418], null, { at: 'kerb' }],
      ['mirror', '五卅路', [164, -450], null, { at: 'kerb' }],
      ['balls', '五卅路', [184, -536], [184, -548], { at: 'kerb' }],
      ['poster', '五卅路', [181, -425], null, { at: 'kerb' }],
      ['poster', '五卅路', [168, -470], null, { at: 'kerb' }],
      // 富仁坊巷 by the little green: stone balls at the kerbs (#4–5).
      ['balls', '富仁坊巷', [44, -84], [52, -83], { at: 'kerb' }],
      ['balls', '富仁坊巷', [14, -77], [21, -76], { at: 'kerb' }],
      // 宫巷's P sign by the parked cars (#2); 阔巷's P sign, switch cabinets and red banner on the west wall (#2).
      ['psign', '宫巷', [228, -160], null, { at: 'back' }],
      ['psign', '阔巷', [52, -224], null, { at: 'back' }],
      ['cabinet', '阔巷', [52, -229], null, { at: 'kerb' }],
      ['banner', '阔巷', [51, -220], [51, -236], { n: 0, h: 1.9 }],
      // 由巷's stone balls by 干将路 (#1); 前根子巷's balls by 干将路 (#1); kept back from the junctions.
      ['balls', '由巷', [361, -158], [369, -158], { at: 'kerb' }],
      ['balls', '前根子巷', [66, -296], [76, -296], { at: 'kerb' }],
      // 草桥弄: the school gate is in ESTATE_GATES; blue crowd barriers round the car park (#3).
      ['crowd', '草桥弄', [238, -333], [246, -332], { at: 'kerb' }],
      // 元和路's north side: 市一中's front, grey brick under a white wave of coping between stone piers with lamp balls,
      // black railings over it (全景 2019-04 #1–3).
      // (In two, its gate between them: B119.)
      ['railwall', '元和路', [410, -352], [458, -342]],
      ['railwall', '元和路', [474, -338], [495, -332]],
      // 环体路 by the stadium: yellow and black bollards along the kerbs (#1, #2, #4); a red container lorry and a truck
      // crane on the north side, a blue lorry on the south (#3, 2019-04; the user, 11-04: build the big lorries).
      ['bollards', '环体路', [92, -514], [165, -510], { at: 'kerb' }],
      ['bollards', '环体路', [48, -540], [66, -522], { at: 'kerb' }],
      ['container', '环体路', [100, -498], null],
      ['crane', '环体路', [80, -500], null],
      ['lorry', '环体路', [128, -514], null],
      // ===== B116: the first ten cells looked at again for every street thing (the user, 11-04). =====
      // D5 (全景 2016-22). 乔司空巷: a yellow site cabin, a little square of palms (#1, #3), wooden tubs with trees along
      // both pavements (#4, #7–8), a P sign (#5).
      ['tubs', '乔司空巷', [-130, 350], [-110, 350], { at: 'kerb' }],
      ['tubs', '乔司空巷', [-280, 340], [-232, 340], { at: 'kerb' }],
      ['tubs', '乔司空巷', [-280, 324], [-232, 324], { at: 'kerb' }],
      ['psign', '乔司空巷', [-175, 342], null, { at: 'kerb' }],
      // 九胜巷: stone balls and a P sign at 观前's end (#1), a cone (#3), stone balls at 人民路 (#5).
      ['balls', '九胜巷', [-100, 106], [-92, 106], { at: 'kerb' }],
      ['psign', '九胜巷', [-106, 96], null, { at: 'kerb' }],
      ['cones', '九胜巷', [-188, 84], null, { at: 'kerb' }],
      ['balls', '九胜巷', [-270, 82], [-262, 82], { at: 'kerb' }],
      // 人民路: poster boxes on the east pavement (#4, #8), a two-sided poster board in the median (#16).
      ['poster', '人民路', [-270, 15], null, { at: 'kerb' }],
      ['poster', '人民路', [-269, 40], null, { at: 'kerb' }],
      ['polePoster', '人民路', [-340, 291], null, { at: 'kerb', off: 0.6 }],
      // 北局: A-boards (#1). 因果巷: a limit-5 sign (#4), public bike docks (#5).
      ['aboard', '北局', [-90, 10], null, { at: 'kerb', n: 0 }],
      ['aboard', '北局', [-80, 10], null, { at: 'kerb', n: 1 }],
      ['sign', '因果巷', [-238, 438], null, { at: 'kerb', n: 4 }],
      ['dock', '因果巷', [-286, 430], null, { at: 'kerb', n: 8 }],
      // 塔倪巷: no-parking, P and straight-on signs (#1), the big printed posters along the mall's foot (#3–4), cones
      // along the white wall (#5), a P sign (#4).
      ['sign', '塔倪巷', [-102, 52], null, { at: 'kerb', n: 3 }],
      ['ad', '塔倪巷', [-200, 44], [-160, 44], { n: 9, h: 0.3 }],
      ['cones', '塔倪巷', [-262, 14], [-250, 14], { at: 'kerb' }],
      ['psign', '塔倪巷', [-212, 22], null, { at: 'kerb' }],
      // 大井巷: an A-board, cones in the car park (#1–4). 宜多宾巷's cones.
      ['aboard', '大井巷', [-226, -36], null, { at: 'kerb', n: 0 }],
      ['cones', '大井巷', [-150, -14], [-146, -14], { at: 'kerb' }],
      // 平安坊: three flagpoles before the hall (#1), two more (#3), the brown 步行区域 sign (#5, 2016: a notice board).
      ['flags', '平安坊', [-138, 348], null, { at: 'back' }],
      ['notice', '平安坊', [-118, 186], null, { at: 'kerb' }],
      // 施相公弄: a P sign (#3), three red umbrellas by the chemist (#4). 泗通桥弄: a P sign, a stone bowl (#1).
      ['psign', '施相公弄', [-38, 262], null, { at: 'kerb' }],
      ['umbrellas', '施相公弄', [-42, 300], [-36, 306], { at: 'kerb', n: 0 }],
      // (泗通桥弄 is not in OSM: by 人民路 at its mouth.)
      ['psign', '人民路', [-102, 404], null, { at: 'back' }],
      ['pot', '人民路', [-114, 404], null, { at: 'back' }],
      // 邵磨针巷: red A-boards (#4), yellow cones along the east side (#6). 马医科: stone balls (#5).
      ['aboard', '邵磨针巷', [-92, 48], null, { at: 'kerb', n: 0 }],
      ['aboard', '邵磨针巷', [-84, 60], null, { at: 'kerb', n: 0 }],
      ['cones', '邵磨针巷', [-74, -30], [-74, -20], { at: 'kerb' }],
      ['balls', '马医科', [-308, 40], [-290, 40], { at: 'kerb' }],
      // E5 (2014-19). 大成坊: a P sign and cones (#1–2), the food stalls' green umbrellas down the east side (#3–6).
      ['psign', '大成坊', [40, 410], null, { at: 'kerb' }],
      ['cones', '大成坊', [44, 404], [44, 400], { at: 'kerb' }],
      ['umbrellas', '大成坊', [62, 262], [62, 300], { at: 'kerb', n: 1 }],
      // 宫巷: a P sign and a cone at 观前 (#1), no-parking signs (#4).
      ['psign', '宫巷', [170, 104], null, { at: 'kerb' }],
      ['cones', '宫巷', [186, 104], null, { at: 'kerb' }],
      ['sign', '宫巷', [200, -2], null, { at: 'kerb', n: 3 }],
      // 洙泗巷: a site's striped tarp wall and bollards across the end (#1), concrete bowls with trees (#2), the long
      // printed board along a shed's eaves (#5).
      ['hoard', '洙泗巷', [276, 262], [276, 280], { n: 1 }],
      ['posts2', '洙泗巷', [266, 266], [274, 266], { at: 'free', n: 0 }],
      ['pot', '洙泗巷', [254, 316], null, { at: 'kerb' }],
      ['pot', '洙泗巷', [264, 326], null, { at: 'kerb' }],
      ['ad', '洙泗巷', [252, 430], [252, 450], { n: 10, h: 3.2 }],
      // 珍珠弄: a no-parking sign (#2), stone balls (#4). 碧凤坊: white A-boards (#5), a red umbrella and a no-parking sign
      // (#8, #10). 碧凤坊一弄: glass notice cases along the wall (#4). 蔡汇河头: the same (#1).
      ['sign', '珍珠弄', [270, 86], null, { at: 'kerb', n: 3 }],
      ['balls', '珍珠弄', [188, 78], [188, 84], { at: 'kerb' }],
      ['aboard', '碧凤坊', [336, 166], null, { at: 'kerb', n: 1 }],
      ['aboard', '碧凤坊', [342, 178], null, { at: 'kerb', n: 1 }],
      ['umbrella', '碧凤坊', [468, 190], null, { at: 'kerb', n: 0 }],
      ['sign', '碧凤坊', [484, 206], null, { at: 'kerb', n: 3 }],
      ['cases', '碧凤坊一弄', [430, 58], [430, 80], { h: 1.0 }],
      ['cases', '蔡汇河头', [372, 96], [372, 104], { h: 1.0 }],
      // 第一天门 a switch cabinet; 落瓜桥下塘 a restaurant's tables out on the pavement; 西脚门 a no-parking sign, a P sign, a cone.
      ['cabinet', '第一天门', [160, 46], null, { at: 'kerb' }],
      ['stoneTable', '落瓜桥下塘', [460, 172], null, { at: 'kerb' }],
      ['sign', '西脚门', [106, 404], null, { at: 'kerb', n: 3 }],
      ['psign', '西脚门', [106, 410], null, { at: 'kerb' }],
      ['cones', '西脚门', [104, 400], null, { at: 'kerb' }],
      // 观巷: a cone and black-and-yellow bollards round the open ground (#2). 观成巷: orange cones (#4).
      ['bollards', '观巷', [284, 112], [284, 130], { at: 'kerb' }],
      ['cones', '观成巷', [48, 382], [56, 382], { at: 'kerb' }],
      // 青州观前: clothes racks out in the lane (#1–2). 颜家巷: the school's name board (#2), a no-parking sign (#4).
      ['rack', '青州观前', [258, 348], null, { at: 'kerb' }],
      ['rack', '青州观前', [300, 357], null, { at: 'kerb' }],
      ['notice', '颜家巷', [276, -10], null, { at: 'back', n: 1 }],
      ['sign', '颜家巷', [433, 40], null, { at: 'kerb', n: 3 }],
      // D4 (2017-22). 人民路: red-and-white crash posts on the medians' ends (#1–2), a two-sided light box in the median
      // (#19), the blue chevrons at a railing's end (#21), the green printed hoarding along the lot (#11–14, west side),
      // the blue one before the white wall (#17), an LED message board (马大篡巷 #3).
      ['posts2', '人民路', [-428, 925], null, { at: 'kerb', n: 1 }],
      ['posts2', '人民路', [-428, 885], null, { at: 'kerb', n: 1 }],
      ['polePoster', '人民路', [-386, 650], null, { at: 'kerb', off: 0.6 }],
      ['chevron', '人民路', [-404, 769], null, { at: 'kerb', face: 'along' }],
      ['art', '人民路', [-394, 455], [-396, 540], { n: 3 }],
      ['art', '人民路', [-360, 565], [-360, 585], { n: 5 }],
      ['polePoster', '人民路', [-385, 540], null, { at: 'kerb', off: 0.6, n: 1 }],
      // 察院场北's lot: a string of pennants and loose cones (无名巷 #5).
      ['pennants', '人民路', [-110, 554], [-80, 554], { at: 'free', h: 2.0 }],
      // 史家巷: a green switch cabinet (#1); 因果巷: a red hoarding round a shop being fitted out (#3).
      ['cabinet', '史家巷', [-10, 702], null, { at: 'kerb' }],
      ['hoard', '因果巷', [-92, 452], [-76, 452], { n: 0 }],
      // 白塔西路: walk-ups being done up under green nets (#2–3, #6), a yellow 注意行人 triangle (#4), a cone (#7).
      ['site', '白塔西路', [-46, 934], [-30, 934], { h: 15 }],
      ['site', '白塔西路', [-86, 928], [-68, 928], { h: 15 }],
      ['site', '白塔西路', [-206, 908], [-188, 908], { h: 15 }],
      ['triangle', '白塔西路', [-112, 918], null, { at: 'kerb' }],
      ['cones', '白塔西路', [-240, 900], null, { at: 'kerb' }],
      // 皮市街: a fruit stall (#1), a stall at the kerb (#4). 祥符寺巷: a coloured umbrella over a stall (#1).
      ['stall', '皮市街', [8, 594], [8, 600]],
      ['stall', '皮市街', [-32, 832], [-32, 838]],
      ['umbrella', '祥符寺巷', [-30, 794], null, { at: 'kerb', n: 4 }],
      // 闾邱坊巷: a red 足浴 A-board (#3), a red banner on the wall (#8). 马大篡巷: cones in the yellow bays (#1), a brick-red cabinet (#2).
      ['aboard', '闾邱坊巷', [-322, 648], null, { at: 'kerb', n: 1 }],
      ['banner', '闾邱坊巷', [-130, 696], [-112, 696], { n: 1, h: 1.6 }],
      ['cones', '马大篡巷', [-455, 512], [-450, 512], { at: 'kerb' }],
      ['cabinet', '马大篡巷', [-418, 515], null, { at: 'kerb' }],
      // E4 (2017-19). 临顿路: crash posts at a median (#5), poster boxes in the belt (#6–7: the light boxes rule).
      ['posts2', '临顿路', [376, 792], null, { at: 'kerb', n: 1 }],
      // 史家巷: a red banner hoarding (#1), quilts on a rack (#4), the community board (#5), a fruit stall (#8), a seafood
      // stall under a blue umbrella and the 中国福利彩票 board (#9).
      ['banner', '史家巷', [166, 742], [176, 742], { n: 2, h: 0.6 }],
      ['rack', '史家巷', [290, 776], null, { at: 'kerb' }],
      ['notice', '史家巷', [334, 772], null, { at: 'kerb' }],
      ['stall', '史家巷', [4, 720], [4, 726]],
      ['stall', '史家巷', [36, 726], [36, 731]],
      ['umbrella', '史家巷', [33, 728], null, { at: 'kerb', n: 3 }],
      ['ad', '史家巷', [36, 714], [46, 714], { n: 8, h: 2.4 }],
      // 大新巷: stone balls at 白塔西路 (#1), a fishmonger's tubs (#2), a red banner (#5).
      ['balls', '大新巷', [90, 488], [100, 488], { at: 'kerb' }],
      ['stall', '大新巷', [92, 528], [92, 533]],
      ['banner', '大新巷', [68, 640], [68, 660], { n: 3, h: 1.8 }],
      // 旧学前: an upright digital screen and a light box (#8, #10). 温家岸: a white umbrella (#2).
      ['poster', '旧学前', [127, 506], null, { at: 'kerb' }],
      ['umbrella', '温家岸', [316, 946], null, { at: 'kerb', n: 2 }],
      // 皮市街 #4: light boxes and a P sign; 苏绣里: a covered bike shed; 菉葭巷: a stall's blue awning (#2), a limit-5 sign (#4).
      ['psign', '皮市街', [30, 516], null, { at: 'kerb' }],
      ['umbrella', '菉葭巷', [432, 660], null, { at: 'kerb', n: 3 }],
      ['sign', '菉葭巷', [384, 634], null, { at: 'kerb', n: 4 }],
      // 落瓜桥下塘: a breakfast cart (#2), a red banner on the wall (#7). 赛银巷: three vans.
      ['foodCart', '落瓜桥下塘', [336, 778], null, { at: 'kerb' }],
      ['banner', '落瓜桥下塘', [374, 590], [374, 598], { n: 0, h: 1.6 }],
      ['van', '东花桥巷', [482, 944], null, { at: 'free' }],
      ['van', '东花桥巷', [490, 944], null, { at: 'free' }],
      // C5 (2016-22). 中街路, 养育巷辅路: red poster boxes in the belts (the light boxes rule; #1, #5). 包衙前: stone balls.
      ['balls', '包衙前', [-972, 444], [-960, 444], { at: 'kerb' }],
      // 斑竹巷: red and yellow water barriers at the corner (#2, 2017), by the wall a few metres in from 新春巷 (B118:
      // at the corner itself they stood on the junction's asphalt).
      ['water', '斑竹巷', [-642, 128], [-634, 128], { at: 'kerb', n: 0 }],
      // 新春巷: the 中国福利彩票 board over a shop (#5). 海红坊: more stalls under striped awnings (#1).
      ['ad', '新春巷', [-632, -26], [-632, -34], { n: 8, h: 2.6 }],
      ['stall', '海红坊', [-636, -12], [-636, 0]],
      // (城隍庙's yellow west wall under dark tiles, 无名巷 #1–4, is drawn with the temple now: templeLateWalls, B152.)
      // 景德路: red banners on the south side (#12). 王天井巷: P signs (#7, #9), no-parking (#9), parking fee boards and the
      // waste point's grey hut (#11–12), the little 仿古 pavilion (#14), bollards and a red barrier by the temple wall
      // (#15–17, C4 #10–11), cones (C4 #3, #10).
      ['banner', '景德路', [-570, 138], [-555, 138], { n: 1, h: 1.2 }],
      ['psign', '王天井巷', [-654, 212], null, { at: 'kerb' }],
      ['sign', '河沿下塘', [-625, 132], null, { at: 'kerb', n: 3 }],
      ['psign', '王天井巷', [-676, 492], null, { at: 'kerb' }],
      ['psign', '王天井巷', [-676, 500], null, { at: 'kerb' }],
      ['bollards', '河沿下塘', [-662, 370], [-662, 440], { at: 'kerb' }],
      ['bollards', '河沿下塘', [-660, 448], [-660, 462], { at: 'kerb' }],
      ['water', '河沿下塘', [-660, 446], null, { at: 'kerb', n: 0 }],
      ['cones', '河沿下塘', [-674, 448], null, { at: 'kerb' }],
      ['cones', '王天井巷', [-704, 738], null, { at: 'kerb' }],
      // 花驳巷: blue bins and a green cabinet (#7). 
      ['blueBins', '花驳巷', [-690, 386], null, { at: 'kerb' }],
      ['cabinet', '花驳巷', [-684, 390], null, { at: 'kerb' }],
      // F5 (2017-19). 临顿路: stone balls round a lingbi stone at 钮家巷 (#5). 大儒巷: a glass notice board (#1), the
      // factory's barrier (#2), cones (#7, #10), a P sign (#9).
      ['balls', '临顿路', [536, 74], [536, 80], { at: 'kerb' }],
      ['notice', '大儒巷', [504, 304], null, { at: 'kerb' }],
      // (The arm across the gate, along the street: B118, turned `along` it reached across the pavement into the lane.)
      ['boom', '大儒巷', [548, 314], null, { at: 'back' }],
      ['cones', '大儒巷', [744, 362], [752, 362], { at: 'kerb' }],
      ['psign', '大儒巷', [818, 374], null, { at: 'kerb' }],
      ['cones', '大儒巷', [858, 382], [864, 382], { at: 'kerb' }],
      // 平江路: a red umbrella (#1). 建新巷: a straight-on sign (#3), black-and-white bollards (#4).
      ['umbrella', '平江路', [962, 44], null, { at: 'kerb', n: 0 }],
      ['sign', '建新巷', [686, 8], null, { at: 'kerb', n: 5 }],
      ['posts2', '建新巷', [650, -6], [665, -6], { at: 'kerb', n: 2 }],
      // 肖家巷: notice cases on the walls (#3–4), a P sign (#3). 钮家巷: no-parking (#1), a planter (#3), a red banner and a
      // cabinet (#8), a stone table (#9), stone balls and a red planter at 临顿路 (#11).
      ['cases', '肖家巷', [536, 232], [548, 232], { h: 1.0 }],
      ['cases', '肖家巷', [580, 240], [594, 240], { h: 1.0 }],
      ['psign', '肖家巷', [548, 244], null, { at: 'kerb' }],
      ['sign', '钮家巷', [912, 146], null, { at: 'kerb', n: 3 }],
      ['pot', '钮家巷', [848, 130], null, { at: 'kerb' }],
      ['banner', '钮家巷', [646, 110], [660, 110], { n: 0, h: 1.4 }],
      ['cabinet', '钮家巷', [650, 108], null, { at: 'kerb' }],
      ['stoneTable', '钮家巷', [622, 92], null, { at: 'kerb' }],
      ['balls', '钮家巷', [532, 68], [544, 68], { at: 'kerb' }],
      // C4 (2015-22). 东中市: crash posts at the railings' ends (#1, #5). 中街路: poster boxes (the rule). 宋仙洲巷: a stall (#1).
      ['posts2', '东中市', [-595, 830], null, { at: 'kerb', n: 1 }],
      ['posts2', '东中市', [-837, 792], null, { at: 'kerb', n: 1 }],
      ['stall', '宋仙洲巷', [-990, 644], [-990, 648]],
      // 河沿街: blue bins under a shed (无名巷 #3), washing on a rack (无名巷 #5). 曹家巷: blue bins (#7).
      // (The bins 12 m south of the bend: on it they stood out on the corner's asphalt, B118.)
      ['blueBins', '河沿街', [-716, 834], null, { at: 'kerb' }],
      ['rack', '河沿街', [-608, 948], null, { at: 'kerb' }],
      ['blueBins', '曹家巷', [-890, 656], null, { at: 'kerb' }],
      // 桑叶弄: an estate's barrier arm and a red banner (#4). 沙皮巷: P signs (#1), a green lorry.
      ['boom', '桑叶弄', [-512, 716], null, { at: 'back' }],
      ['banner', '桑叶弄', [-512, 722], [-512, 712], { n: 2, h: 2.4 }],
      ['psign', '沙皮巷', [-670, 668], null, { at: 'kerb' }],
      ['truck', '沙皮巷', [-680, 680], null],
      // 阁村坊巷: a yellow water barrier and a crowd barrier (#1). 马大箓巷: a red banner (#6).
      // (Clear of the corner with 王天井巷 and 高师巷, B118.)
      ['water', '阁村坊巷', [-686, 588], null, { at: 'kerb', n: 1 }],
      ['crowd', '阁村坊巷', [-680, 588], null, { at: 'kerb' }],
      ['banner', '马大箓巷', [-712, 478], [-700, 478], { n: 3, h: 1.6 }],
      // F4 (2015-19). 平江路: a wooden A-board (#1). 菉葭巷: no-parking (#3), a red banner, a painted wall and a warning
      // triangle (#4), wooden tubs and a wooden bin by the hotel (#6), granite blocks and a P sign (#8).
      ['aboard', '平江路', [856, 590], null, { at: 'kerb', n: 2 }],
      ['sign', '菉葭巷', [588, 688], null, { at: 'kerb', n: 3 }],
      ['banner', '菉葭巷', [612, 698], [624, 698], { n: 1, h: 2.2 }],
      ['wallart', '菉葭巷', [620, 682], [640, 682], { n: 2, h: 0.5 }],
      ['triangle', '菉葭巷', [632, 684], null, { at: 'kerb' }],
      ['tubs', '菉葭巷', [696, 698], [702, 698], { at: 'kerb' }],
      ['blocks', '菉葭巷', [768, 714], [788, 714], { at: 'kerb' }],
      ['psign', '菉葭巷', [770, 716], null, { at: 'kerb' }],
      // D6 (2019-22). 人民路 by 乐桥: chevrons on the medians' noses (#1, #4), the LED screen's tall red board (#8), red-
      // and-white posts across the junction (#9), the TOD site's green hoarding (#8–9), a limit-30 sign (#10), a light
      // box (#11), the non-motor lane sign (#29).
      ['chevron', '人民路', [-214, -349], null, { at: 'kerb', face: 'along' }],
      ['chevron', '人民路', [-202, -465], null, { at: 'kerb', face: 'along' }],
      ['polePoster', '人民路', [-256, -90], null, { at: 'kerb' }],
      ['posts2', '人民路', [-262, -126], [-250, -126], { at: 'free', n: 1 }],
      ['art', '人民路', [-246, -82], [-246, -140], { n: 0 }],
      ['sign', '人民路', [-254, -170], null, { at: 'kerb', n: 0 }],
      ['poster', '人民路', [-240, -210], null, { at: 'kerb' }],
      ['sign', '人民路', [-206, -344], null, { at: 'kerb', n: 6 }],
      // 干将东路: the gantry advert over the tunnel's mouth at 乐桥 (#9).
      ['gantry', '干将东路', [-200, -301], [-200, -313], { at: 'free', h: 5.0 }],
      // 吉由巷: red flower troughs (#2: wooden tubs), a no-parking sign (#3). 嘉馀坊: the green hoarding (#2).
      ['tubs', '吉由巷', [-198, -214], [-192, -214], { at: 'kerb' }],
      ['sign', '吉由巷', [-152, -192], null, { at: 'kerb', n: 3 }],
      ['hoard', '嘉馀坊', [-305, -142], [-290, -142], { n: 0 }],
      // 富仁坊巷: a crash post in the junction (#1), a red kiosk (#3). 调丰巷 and 邵磨针巷: red kiosks (#1, #3).
      ['posts2', '富仁坊巷', [-246, -130], null, { at: 'free', n: 1 }],
      ['kiosk', '富仁坊巷', [-160, -114], null, { at: 'back', off: -0.4, n: 1 }],
      ['kiosk', '调丰巷', [-44, -176], null, { at: 'back', off: -0.4, n: 1 }],
      ['kiosk', '邵磨针巷', [-48, -170], null, { at: 'back', off: -0.4, n: 0 }],
      // 幽兰巷: green bins and a cabinet, a no-parking sign (#1). 庆元坊: cones along the cleared lot (#3). 张果老巷: a yellow
      // water barrier, a green cabinet (#1). 锦帆路: crash barrels (#2), yellow cones (#3), a P sign (#5).
      ['blueBins', '幽兰巷', [-414, -492], null, { at: 'kerb', n: 1 }],
      ['sign', '幽兰巷', [-418, -490], null, { at: 'kerb', n: 3 }],
      ['cones', '庆元坊', [-430, -280], [-430, -262], { at: 'kerb' }],
      ['water', '张果老巷', [-74, -356], null, { at: 'kerb', n: 1 }],
      ['cabinet', '张果老巷', [-80, -354], null, { at: 'kerb' }],
      ['barrel', '锦帆路', [-80, -334], null, { at: 'kerb' }],
      ['barrel', '锦帆路', [-80, -344], null, { at: 'kerb' }],
      ['cones', '锦帆路', [-72, -392], [-72, -388], { at: 'kerb' }],
      ['psign', '锦帆路', [-70, -458], null, { at: 'kerb' }],
      // F1 (2017-19). 北园路: dark granite blocks along the north pavement (#1–4), public bike docks and a clothes-recycling
      // bin (#5), cones at a gate (#9). 政园小区's notice board (无名巷 #1).
      ['blocks', '北园路', [500, 2015], [630, 1998], { at: 'kerb', n: 1 }],
      ['dock', '北园路', [660, 2000], null, { at: 'kerb', n: 8 }],
      ['blueBins', '北园路', [650, 2000], null, { at: 'kerb', n: 1 }],
      ['cones', '北园路', [800, 1966], [812, 1966], { at: 'kerb' }],
      ['notice', '北园路', [766, 2010], null, { at: 'back' }],
      // C6 (B117). 新春巷: the 3.8 m white wall round the cleared lot on its west side, 西麒麟巷 to 吴直殿巷 (全景 2016-03
      // #2–5, ivy over it); a blue-bin station on 长春巷 by the lot (#2).
      ['wwall', '新春巷', [-623, -100], [-609, -240]],
      ['blueBins', '长春巷', [-650, -180], null, { at: 'kerb', n: 0 }],
      // 西美巷's and 花街巷's estate walls with lattice windows under dark tiles (全景 2022-09 #2–3, 2019-04 #2–5); stone
      // balls at 西美巷's mouth and along its east pavement, a P sign (#1–2); a no-entry sign and green bins at 花街巷's
      // east end (#1).
      ['wall', '西美巷', [-575, -440], [-569, -520]],
      ['wall', '花街巷', [-585, -516], [-735, -526]],
      ['balls', '西美巷', [-580, -424], [-580, -434], { at: 'kerb' }],
      ['balls', '西美巷', [-561, -448], [-561, -462], { at: 'kerb' }],
      ['psign', '西美巷', [-566, -430], null, { at: 'kerb' }],
      ['sign', '花街巷', [-566, -519], null, { at: 'kerb', n: 7 }],
      ['blueBins', '花街巷', [-572, -506], null, { at: 'kerb', n: 1 }],
      // 养育巷: a red folding canopy on the east side (#2, 2020-03), a poster box in the east belt (#4). 干将西路: two
      // poster cases on the north pavement east of 芮桥 (#14), stone balls before the bank at the west end (#23).
      ['canopy', '养育巷', [-830, -98], null, { at: 'back', off: -1.8, n: 1 }],
      ['poster', '养育巷', [-814, -170], null, { at: 'kerb' }],
      ['poster', '干将西路', [-552, -374], null, { at: 'kerb' }],
      ['poster', '干将西路', [-544, -373], null, { at: 'kerb' }],
      ['balls', '干将西路', [-932, -431], [-920, -430], { at: 'kerb' }],
      // 古吴路: a noodle stall's green umbrella (#2).
      ['umbrella', '古吴路', [-898, -209], null, { at: 'back', n: 1 }],
      // F6 (B120). The building site between 干将东路, 凤凰街 and 鹅颈湾: green hoardings along 凤凰街 (中亿丰建设,
      // 全景 2022-11 凤凰街 #3–5), white ones printed with the city's blue public-service pictures over a yellow-and-black
      // footing along both arms of 鹅颈湾, both sides of its north–south arm (2021-04, 2022-09 鹅颈湾 #1–4), and round the
      // corner onto 干将东路 (2021-04 #3, 2022-11 #17).
      // (In three pieces along 凤凰街's bend, and clear of 鹅颈湾's corner: one straight run cut across the carriageway.)
      ['hoard', '凤凰街', [683, -160], [685, -195], { n: 0 }],
      ['hoard', '凤凰街', [685, -195], [687, -228], { n: 0 }],
      ['hoard', '凤凰街', [687, -228], [691, -260], { n: 0 }],
      ['art', '鹅颈湾', [614, -277], [684, -270], { n: 1 }],
      // (The corner where 鹅颈湾 turns is most of that side on the compact map: two short runs round it.)
      ['art', '鹅颈湾', [585, -262], [594, -276], { n: 4 }],
      ['art', '鹅颈湾', [596, -278], [612, -278], { n: 0 }],
      ['art', '鹅颈湾', [580, -172], [590, -262], { n: 3 }],
      ['art', '鹅颈湾', [562, -178], [574, -258], { n: 5 }],
      ['art', '干将东路', [640, -158], [680, -152], { n: 2 }],
      // 凤凰街: stone balls at 鹅颈湾's south-west corner (#5).
      ['balls', '凤凰街', [686, -292], [687, -302], { at: 'kerb' }],
      // 丁家巷 at 干将东路: stone balls along the west pavement, a big name rock at the corner (丁家巷 #1).
      ['balls', '丁家巷', [674, -97], [673, -86], { at: 'kerb' }],
      // (Up the lane a little: at the corner itself it came out on 干将东路's carriageway.)
      ['rock', '丁家巷', [672, -90], null, { at: 'back' }],
      // 苏公弄's mouth on 干将东路: stone balls on its west pavement (苏公弄 #1, 干将东路 #19).
      ['balls', '苏公弄', [762, -134], [763, -142], { at: 'kerb' }],
      // 官太尉桥: the estate's lattice-windowed wall along the west side (#2–4), a blue-bin station and a notice board at
      // its north end (#5).
      ['wall', '官太尉桥', [938, -165], [980, -268]],
      ['blueBins', '官太尉桥', [931, -140], null, { at: 'kerb', n: 1 }],
      ['notice', '官太尉桥', [928, -132], null, { at: 'back' }],
      // 元和路 east of 草桥弄: 市一中's grey-brick wall under a white wave, railings and ball-lamp piers goes on along the north
      // side; opposite, the school playground's wave-topped block wall with brown railings (元和路 #1).
      ['railwall', '元和路', [504, -330], [536, -320]],
      ['railwall', '元和路', [504, -346], [536, -336]],
      // 皇宫后's west side: the playground's wall with railings (#1–4), then a long whitewashed wall under dark tiles (#5–6).
      ['railwall', '皇宫后', [538, -340], [546, -446]],
      ['wwall', '皇宫后', [550, -462], [562, -540]],
      // 定慧寺巷's little garden (#4): stone tables and benches by the pavilion.
      ['stoneTable', '定慧寺巷', [884, -350], null, { at: 'back', off: 2 }],
      // D3 (B122). Granite balls along 西北街 before 北寺塔's forecourt (2017-05 无名巷 #8, 2019-04 西北街 #1).
      ['balls', '西北街', [-476, 1303], [-450, 1306], { at: 'kerb' }],
      // 装驾桥巷's fruit market at the 皮市街 end, stalls under umbrellas on both sides (2014-05 #1).
      ['stall', '装驾桥巷', [-82, 1081], [-98, 1078]],
      ['stall', '装驾桥巷', [-86, 1071], [-100, 1068]],
      ['umbrella', '装驾桥巷', [-104, 1077], null, { at: 'back', n: 1 }],
      // E3 (B123). 谢衙前: the school's and the hospital's railings on grey piers either side (全景 2017-05 #2–3).
      ['railwall', '谢衙前', [145, 1134], [186, 1142]],
      ['railwall', '谢衙前', [202, 1146], [268, 1159]],
      ['railwall', '谢衙前', [145, 1121], [268, 1146]],
      // 临顿路's covered walkway by the river (2019-04 #4–5): red posts and a tiled roof, the back wall to the river hung
      // with pictures, benches. (North of 潘儒巷 another stands between the road and its east service road, its back wall
      // to the road, 2019-04 #3: the compact map's service road lies over the pavement there, no room.)
      ['corridor', '临顿路', [274, 1252], [263, 1302], { at: 'back', off: -0.6, n: 1 }],
      // A convex mirror where 敬文里 bends (2017-05 #3); the estate's blue-bin station on 大王家巷 (#6).
      ['mirror', '敬文里', [-366, 1205], null, { at: 'kerb' }],
      ['blueBins', '大王家巷', [-282, 1160], null, { at: 'kerb', n: 1 }],
      // C3 (B127). 西大营门 north of 大营弄: the rebuilt quarter's dark green hoarding along the west side, a small fan-shaped
      // picture now and then (全景 2022-09 #2–3; the plain green, the big printed pictures were too much).
      ['hoard', '西大营门', [-897, 1400], [-918, 1508], { n: 0 }],
      // 桃花坞大街 by 骆驼桥浜 and 官库巷: brown timber planter boxes of shrubs before the north side's shops (2022-09 #9–10).
      // (Off the 9 m the cars use, the shops 1.2 m back for them: in the first go they stood 0.6 m inside it, 26 in the
      // regression check's furniture and trees on the carriageway.)
      ['woodBoxes', '桃花坞大街', [-530, 1284], [-588, 1271], { at: 'back', off: 0.05 }],
      ['woodBoxes', '桃花坞大街', [-600, 1268], [-640, 1258], { at: 'back', off: 0.05 }],
      // Its west part: the tall grey wall painted with a mural on the north side (2020-03 #6).
      ['wallart', '桃花坞大街', [-948, 1166], [-968, 1162], { n: 1, h: 0.6 }],
      // 官库巷: the stalls under striped awnings before the east side's walk-ups (2017-05 #1b); the blue bins by the bath
      // house (#2).
      ['stall', '官库巷', [-654, 1290], [-657, 1302]],
      ['blueBins', '官库巷', [-673, 1334], null, { at: 'kerb' }],
      // 骆驼桥浜 at 桃花坞大街: a street-food cart on the west corner, a vegetable stall on the east (2017-05 #1).
      ['foodCart', '骆驼桥浜', [-598, 1276], null, { at: 'kerb' }],
      ['stall', '骆驼桥浜', [-590, 1277], [-591, 1283]],
      // F3 (B128). 园林路 from 白塔东路 to 狮子林巷: low black steel rails along both kerbs, gaps at the shops' doors and the
      // lanes (全景 2019-04 #2–5). (r12, 全景 a h215 h150 h330: just in from the kerb stone, 0.2–0.3 m, the plane trees on
      // the same line a little further in and a gap at most of them, which kerbBand.mjs leaves where a tree stands.)
      ['kerbRail', '园林路', [547, 1050], [532, 1112], { at: 'kerb', off: KERB_RAIL_OFF, n: 20 }],
      ['kerbRail', '园林路', [529, 1125], [517, 1170], { at: 'kerb', off: KERB_RAIL_OFF, n: 20 }],
      ['kerbRail', '园林路', [537, 1050], [522, 1112], { at: 'kerb', off: KERB_RAIL_OFF, n: 20 }],
      ['kerbRail', '园林路', [519, 1125], [507, 1170], { at: 'kerb', off: KERB_RAIL_OFF, n: 20 }],
      // 坝上巷 #1: a timber-framed notice board under its little roof and a green electricity cabinet by the walk-up's
      // gable on the south side; #3 cones at the car park.
      ['notice', '坝上巷', [512, 1296], null, { at: 'kerb' }],
      ['cabinet', '坝上巷', [521, 1298], null, { at: 'kerb' }],
      ['cones', '坝上巷', [578, 1313], [586, 1315], { at: 'kerb' }],
      // 东麒麟巷 by the river (2014-05 #1): blue bins under a little timber shelter.
      ['blueBins', '东麒麟巷', [826, 1354], null, { at: 'kerb' }],
      // 后芳弄 #2: red market umbrellas over the car park's stalls on the south side.
      ['umbrellas', '后芳弄', [652, 1344], [664, 1346], { at: 'kerb', n: 0 }],
      // 白塔东路: granite blocks on the pavement before the shops (#2 north, #6 south), stone balls on the corner by
      // 平江路's bridge (#8 north).
      ['blocks', '白塔东路', [952, 1112], [960, 1114], { at: 'kerb' }],
      ['blocks', '白塔东路', [792, 1062], [808, 1066], { at: 'kerb' }],
      ['balls', '白塔东路', [732, 1066], [740, 1068], { at: 'kerb' }],
      // 潘儒巷's north side at its west end: a long white wall under tiles with lattice windows between the lane and
      // 狮子林's coach park behind it (2017-05 #1–2; the park had lain open to the lane).
      ['wwall', '潘儒巷', [440, 1376], [500, 1391]],
      // G3 (B131). 仓街 south of 白塔东路: blue corrugated hoardings along the east side round cleared ground, blue bins
      // before them (2019-04 #3–5); a grey electricity cabinet on the west side (#2).
      ['hoard', '仓街', [1133, 1072], [1141, 1025], { n: 1 }],
      ['hoard', '仓街', [1141, 1025], [1151, 975], { n: 1 }],
      ['blueBins', '仓街', [1133, 1052], null],
      ['cabinet', '仓街', [1113, 1100], null],
      // 北仓街 from 白塔东路 to 张家巷: 东园's long whitewashed wall under tiles with lattice windows along the east side,
      // the lake behind it (2019-04 #1–5); granite balls along both kerbs.
      ['wall', '北仓街', [1238, 1186], [1234, 1250]],
      ['wall', '北仓街', [1234, 1250], [1224, 1322]],
      ['balls', '北仓街', [1219, 1236], [1215, 1316], { at: 'kerb' }],
      ['balls', '北仓街', [1231, 1240], [1226, 1300], { at: 'kerb' }],
      // 白塔东路: the car park's P sign by its entrance on the south side (#1–2).
      ['psign', '白塔东路', [1214, 1148], null, { at: 'kerb' }],
      // B3 (B132). 中街路 from 西墙角 to the bridge: the rebuilt 桃花坞 quarter's dark green hoarding along both sides under
      // the camphors (2022-09 #1, #4); on the east by the bridge a tiled white wall behind the bike dock (#1), at 西墙角 a
      // car park, its P sign and stone balls by the entrance (#5).
      // (B3 second re-sweep: the hoarding stands at the kerb, white roundels printed on its green every few panels, n 3;
      // trees behind it, not houses (#4, 中街路-1巷). On the east by the bridge no white wall: the public bike dock along
      // the kerb, a hedge and trees behind it (中街路-1巷). At 桃坞桥 granite, stone balls and camphors, no willows and no
      // kiosk shops (#1, #3); bins and e-bikes by the balustrade south of it (#3). At 西墙角 on the east a blue board on
      // posts and cars in the lot (#5). North of 桃花坞大街 the quarter's hoarding round 廖家巷's east corner (#2).)
      ['hoard', '中街路', [-1111, 1000], [-1132, 1085], { n: 3, at: 'kerb' }],
      ['hoard', '中街路', [-1099, 1004], [-1104, 1045], { n: 3, at: 'kerb' }],
      ['wall', '中街路', [-1093, 986], [-1097, 1000]],
      ['tree', '中街路', [-1100, 1058], null, { at: 'free', n: 14 }],
      ['tree', '中街路', [-1097, 1076], null, { at: 'free', n: 13 }],
      ['tree', '中街路', [-1103, 1067], null, { at: 'free', n: 14 }],
      ['tree', '中街路', [-1092, 1064], null, { at: 'free', n: 13 }],
      ['tree', '中街路', [-1093, 1048], null, { at: 'free', n: 12 }],
      ['tree', '中街路', [-1137, 1042], null, { at: 'free', n: 14 }],
      ['tree', '中街路', [-1142, 1064], null, { at: 'free', n: 13 }],
      ['tree', '中街路', [-1131, 1016], null, { at: 'free', n: 12 }],
      ['hedge', '中街路', [-1108, 1052], [-1116, 1088], { off: 1.5 }],
      ['dock', '中街路', [-1109, 1066], null, { at: 'kerb', n: 8 }],
      ['clearTrees', '中街路', [-1150, 1108], [-1100, 1108], { at: 'free', n: 14 }],
      ['tree', '中街路', [-1114, 1074], null, { at: 'free', n: 13 }],
      ['tree', '中街路', [-1112, 1088], null, { at: 'free', n: 12 }],
      ['tree', '中街路', [-1119, 1124], null, { at: 'free', n: 13 }],
      ['tree', '中街路', [-1110, 1120], null, { at: 'free', n: 12 }],
      ['tree', '中街路', [-1146, 1100], null, { at: 'free', n: 12 }],
      ['tree', '中街路', [-1112, 1100], null, { at: 'free', n: 12 }],
      ['balls', '中街路', [-1125, 1124], [-1124, 1119], { at: 'kerb' }],
      ['blueBins', '中街路', [-1121, 1101], null],
      ['ebikes', '中街路', [-1119, 1097], [-1114, 1098], { at: 'free' }],
      ['tree', '中街路', [-1121, 1030], null, { at: 'free', n: 14 }],
      ['tree', '中街路', [-1127, 1060], null, { at: 'free', n: 13 }],
      ['tree', '中街路', [-1086, 1025], null, { at: 'free', n: 14 }],
      ['tree', '中街路', [-1092, 1040], null, { at: 'free', n: 12 }],
      ['psign', '中街路', [-1089, 984], null, { at: 'kerb' }],
      // (B3 third re-sweep: at the lot's mouth behind the pavement, not on it: at the kerb one left no room to walk past,
      // the check's 0.6 m.)
      ['balls', '中街路', [-1089, 977], [-1090, 981], { off: 0.4 }],
      ['ad', '中街路', [-1078, 990], [-1079, 985], { n: 14, h: 1.0 }],
      ['cars', '中街路', [-1080, 970], [-1078, 976], { at: 'free' }],
      ['tree', '中街路', [-1113, 968], null, { at: 'free', n: 13 }],
      // (桃花坞大街 second road re-sweep 11-07: not on the corner itself, where 2020-03 桃花坞大街 #4 looking 353° and 263° has
      // the hedge and one-storey white houses behind the car park; from some thirty metres up.)
      ['hoard', '廖家巷', [-1134, 1160], [-1135, 1172], { n: 3, at: 'kerb' }],
      // 桃花桥路: the hoarding along the east side by 平四路, small fan pictures on its dark green (2022-09 #1–2); a green
      // steel railing along the west kerb from 韩衙庄's latitude to 桃花坞大街 before the old houses (#7–10).
      // (B3 second re-sweep, 2022-09 #1–10. The hoarding is hung all along with coloured boards and fans, n 2, trees
      // behind it, and a short stretch of it on the west by the 公房 (#1, #2); the 公房's low white wall with a wavy coping
      // and a big tree (#1); on the east trees behind a low white wall (#3); stone balls before the new shops (#6); on the
      // west from 韩衙庄's latitude big trees and low white walls before old houses (#5–#9); a direction sign on an arm
      // over the road (#9, #10); the green railing on the east kerb too at the corner (#10), a hedge and e-bikes before
      // the shops there, cars in the lot north of them and before the shops opposite (#10).)
      ['hoard', '桃花桥路', [-1449, 1462], [-1444, 1404], { n: 2 }],
      ['hoard', '桃花桥路', [-1460, 1404], [-1461, 1392], { n: 2 }],
      ['tree', '桃花桥路', [-1437, 1452], null, { at: 'free', n: 13 }],
      ['tree', '桃花桥路', [-1435, 1432], null, { at: 'free', n: 12 }],
      ['tree', '桃花桥路', [-1432, 1412], null, { at: 'free', n: 14 }],
      ['lowwall', '桃花桥路', [-1466, 1452], [-1464, 1420], { off: 0.5 }],
      ['tree', '桃花桥路', [-1468, 1428], null, { at: 'free', n: 14 }],
      ['lowwall', '桃花桥路', [-1444, 1386], [-1442, 1352], { off: 0.5 }],
      ['tree', '桃花桥路', [-1436, 1380], null, { at: 'free', n: 14 }],
      ['tree', '桃花桥路', [-1434, 1364], null, { at: 'free', n: 13 }],
      ['tree', '桃花桥路', [-1435, 1354], null, { at: 'free', n: 12 }],
      ['balls', '桃花桥路', [-1438, 1262], [-1436, 1244], { at: 'kerb' }],
      ['lowwall', '桃花桥路', [-1451, 1300], [-1449, 1274], { off: 0.5 }],
      ['lowwall', '桃花桥路', [-1447, 1266], [-1441, 1214], { off: 0.5 }],
      ['tree', '桃花桥路', [-1456, 1294], null, { at: 'free', n: 14 }],
      ['tree', '桃花桥路', [-1452, 1258], null, { at: 'free', n: 13 }],
      ['tree', '桃花桥路', [-1449, 1240], null, { at: 'free', n: 14 }],
      ['tree', '桃花桥路', [-1446, 1222], null, { at: 'free', n: 12 }],
      ['tree', '桃花桥路', [-1438, 1180], null, { at: 'free', n: 14 }],
      ['tree', '桃花桥路', [-1430, 1150], null, { at: 'free', n: 13 }],
      ['tree', '桃花桥路', [-1424, 1120], null, { at: 'free', n: 14 }],
      // (r12 全景 2022-09 B h255 h285, C h275: the west side's rail 0.3–0.5 m behind the kerb stone, the trees right behind
      // it; the east side's round the corner lawn 2.5–3 m back, the trees in pits at the kerb in front, D h70, B h85.)
      ['greenRail', '桃花桥路', [-1440, 1228], [-1411, 1098], { at: 'kerb', off: KERB_RAIL_OFF, n: 20 }],
      ['signArm', '桃花桥路', [-1421, 1122], null, { n: 6 }],
      ['greenRail', '桃花桥路', [-1401, 1106], [-1397, 1080], { n: 20 }],
      ['hedge', '桃花桥路', [-1398, 1092], [-1395, 1076], { off: 0.3 }],
      ['ebikes', '桃花桥路', [-1395, 1090], [-1393, 1080], { off: -1 }],
      ['cars', '桃花桥路', [-1396, 1112], [-1394, 1100], { off: 3 }],
      ['cars', '桃花桥路', [-1416, 1090], [-1413, 1078], { off: 2 }],
      // 桃花坞大街 west of 中街路 (B3 re-sweep, 2020-03 and 2022-09 #4–18). North side: at 中街路's corner a dark green
      // hoarding with a red banner (#11); a white wall with lattice windows between the old blocks (#9, #12); from about
      // -1290 to 桃花桥路 a low whitewashed wall under grey tiles, broken at the lane into the estates, a clipped hedge before
      // it, big camphors behind, a row of e-bikes, a red banner on the hedge, black-and-yellow bollards along the kerb, a
      // green railing at the west end (#5, #6, #15, #16); a direction sign on an arm in a grey lattice frame (#16); a light
      // box at 桃花桥路's corner under a big camphor (#17). South side: the moon gate (月洞门) in a garden's white wall
      // under a big camphor (#14); the direction sign over the road at about -1200 (#9, #12); at 中街路's corner a light
      // box, bins and a map board (#10). East of 中街路 on the north: the corner car park, a red tent, a notice board and
      // trees, a blue board about the quarter's rebuilding (#4, #18); a hedged car park full of cars before the block (#3).
      // (B3 fifth re-sweep, 2022-09 #11 looking 350°, 中街路 #2 looking 345°: the hoarding is only a small square of it
      // back behind the forecourt by the lane, white roundels on its green; west of it the brick forecourt, yellow bays
      // and the old white houses are open to the street.)
      // (Second road re-sweep: the hoarding's square at the corner only, the forecourt's one-storey houses west of it,
      // 2022-09 #11 looking 350°; the lattice wall from #12's point to #9's, 2020-03 #9 looking 344°, #12 looking 344°.)
      ['hoard', '桃花坞大街', [-1142.5, 1138], [-1147.5, 1138.8], { n: 3, at: 'free', across: 1 }],
      // (B3 现实表 11-07: the hoardings either side of the ramp up into the site, -1135 and -1141.)
      ['hoard', '桃花坞大街', [-1134.6, 1138], [-1134.6, 1145], { n: 3, at: 'free', across: 1 }],
      ['hoard', '桃花坞大街', [-1141.4, 1137.5], [-1141.4, 1145], { n: 3, at: 'free', across: 1 }],
      ['wall', '桃花坞大街', [-1193, 1121.5], [-1206, 1118]],
      ['lowwall', '桃花坞大街', [-1290, 1095], [-1311, 1090], { off: 1.0 }],
      ['lowwall', '桃花坞大街', [-1327, 1086], [-1382, 1074], { off: 1.0 }],
      ['hedge', '桃花坞大街', [-1290, 1095], [-1311, 1090], { off: 0.2 }],
      ['hedge', '桃花坞大街', [-1327, 1086], [-1382, 1074], { off: 0.2 }],
      ['greenRail', '桃花坞大街', [-1384, 1074], [-1396, 1070], { n: 20 }],
      ['tree', '桃花坞大街', [-1300, 1101], null, { at: 'free', n: 12 }],
      ['tree', '桃花坞大街', [-1331, 1094], null, { at: 'free', n: 13 }],
      ['tree', '桃花坞大街', [-1353, 1088], null, { at: 'free', n: 12 }],
      ['tree', '桃花坞大街', [-1374, 1083], null, { at: 'free', n: 18 }],
      ['tree', '桃花坞大街', [-1392, 1078], null, { at: 'free', n: 20 }],
      ['bollards', '桃花坞大街', [-1295, 1094], [-1385, 1072], { at: 'kerb' }],
      ['ebikes', '桃花坞大街', [-1338, 1086], [-1362, 1080], { off: -1.1 }],
      ['banner', '桃花坞大街', [-1364, 1080], [-1371, 1078], { n: 0, h: 0.5, off: 0.1 }],
      // (A small lattice-framed sign on its pole at the kerb, not a board across the road: 2022-09 #6 looking 77°, #16.)
      // (B3 现实表 11-07: a direction gantry's post after all, white lattice, its blue board for 桃花桥路, row -1325..-1340.)
      ['signArm', '桃花坞大街', [-1336, 1083.5], null, { n: 6 }],
      ['poster', '桃花坞大街', [-1388, 1073], null, { at: 'kerb' }],
      // (B3 road re-sweep 11-07: the gate in the middle of the wall at about -1268, right across from #14, 2022-09 #14
      // looking 165°; its camphor behind it, the biggest tree on the street.)
      // (Second road re-sweep: a short wall, the gate's two-storey neighbours close either side, 2022-09 #8 looking 254°,
      // #13 looking 254°, #15 looking 76°; west of it a hedge and trees, #14 looking 255°.)
      ['moon', '桃花坞大街', [-1261, 1085.2], [-1271.5, 1082.5]],
      ['hedge', '桃花坞大街', [-1274, 1081.5], [-1287, 1078.5], { off: 0.3 }],
      ['tree', '桃花坞大街', [-1279, 1076], null, { at: 'free', n: 14 }],
      ['tree', '桃花坞大街', [-1285, 1075], null, { at: 'free', n: 12 }],
      ['tree', '桃花坞大街', [-1265, 1080], null, { at: 'free', n: 26 }],
      // (Its arm 4.9 m up: the warp leaves #9 and #12 a metre and a half either side of it, and at 5.6 m its board was
      // above both their views, B3 road re-sweep.)
      // (B3 现实表 11-07: its post at about -1198 on the south side, row -1197..-1209, 2020-03 only. West of 中街路 the
      // 2020 panoramas' concrete poles too, the table's rows -1163..-1222: two on the north before the houses, a pair with
      // a transformer and one more on the south.)
      ['signArm', '桃花坞大街', [-1198, 1104], null, { n: 8, h: 5.2 }],
      ['pole', '桃花坞大街', [-1171, 1130], null, { at: 'back', off: 0.2, run: 910 }],
      ['pole', '桃花坞大街', [-1184, 1127], null, { at: 'back', off: 0.2, run: 910 }],
      ['pole', '桃花坞大街', [-1194, 1125], null, { at: 'back', off: 0.2, run: 910 }],
      ['pole', '桃花坞大街', [-1218, 1118], null, { at: 'back', off: 0.2, run: 910 }],
      ['pole', '桃花坞大街', [-1200, 1101], null, { at: 'back', off: 0.2, run: 911, n: 2 }],
      ['pole', '桃花坞大街', [-1205, 1100], null, { at: 'back', off: 0.2, run: 911, n: 2 }],
      ['pole', '桃花坞大街', [-1215, 1097], null, { at: 'back', off: 0.2, run: 911 }],
      // (A lattice-framed advert board on its arm over the south kerb where #12 looks west, 2020-03 #12 looking 254°, 164°;
      // the direction gantry is east of #12, #9 looking 74°. A second gantry over the westbound way some 25 m short of
      // 桃花桥路, 2022-09 #7 looking 256°.)
      // (Second road re-sweep 11-07: no gantry over the westbound way short of 桃花桥路, 2022-09 #5 looking 77°, #6 looking
      // 257°, #17 looking 77°; the lattice frame over the south kerb was the direction sign's back, seen from #12.)
      ['poster', '桃花坞大街', [-1150, 1116], null],
      ['blueBins', '桃花坞大街', [-1157, 1114], null],
      ['notice', '桃花坞大街', [-1170, 1110], null],
      ['canopy', '桃花坞大街', [-1117, 1137], null, { n: 2, off: 1.0 }],
      ['notice', '桃花坞大街', [-1108, 1138], null, { off: 0.5, n: 2 }],
      // (B3 fifth re-sweep, 2022-09 #18 looking 70° and 340°, 中街路 #2 looking 35° and 75°: big camphors over the corner
      // and before the old block, which they hide but for its gable; a blue board on posts at the corner.)
      ['tree', '桃花坞大街', [-1126, 1161], null, { at: 'free', n: 17 }],
      ['tree', '桃花坞大街', [-1116, 1153], null, { at: 'free', n: 16 }],
      ['tree', '桃花坞大街', [-1105, 1151], null, { at: 'free', n: 15 }],
      ['tree', '桃花坞大街', [-1133, 1149], null, { at: 'free', n: 14 }],
      ['ad', '桃花坞大街', [-1134, 1137], [-1131, 1137.5], { n: 14, h: 0.3, at: 'free' }],
      ['ad', '桃花坞大街', [-1100, 1140], [-1106, 1139], { n: 14, h: 1.0, off: 1.5 }],
      // (B3 fifth re-sweep) The crossing's tall lamps (2022-09 #18 looking 70°, 160°, 250°; 中街路 #2 looking 75°): two-
      // headed ones on its south-east and south-west corners and either side of the bridge's north end, a high mast with
      // floodlights by the south-east one; big camphors and a blue board on posts on the south-east corner too.
      ['mastLamp', '桃花坞大街', [-1112, 1119], null, { n: 0 }],
      ['mastLamp', '桃花坞大街', [-1104, 1121], null, { n: 1 }],
      ['mastLamp', '中街路', [-1121, 1106], null, { n: 0 }],
      ['mastLamp', '桃花坞大街', [-1150, 1117], null, { n: 0 }],
      ['mastLamp', '中街路', [-1144, 1104], null, { n: 0 }],
      ['tree', '桃花坞大街', [-1104, 1110], null, { at: 'free', n: 16 }],
      ['tree', '桃花坞大街', [-1094, 1113], null, { at: 'free', n: 15 }],
      // (At the real points: snapped to the pavement's back round the corner the two ends fell on different streets.)
      ['ad', '桃花坞大街', [-1121, 1114], [-1117, 1114.5], { n: 14, h: 1.0, at: 'free' }],
      // The supermarket's long blue board along the shops of the north side's blocks (#8, #13).
      // (B3 road re-sweep 11-07: its own words, 洋河蓝色经典 and 太平洋超市, along both the three-storey and the two-storey
      // blocks; the restaurant's dark red board at the east end (#13 looking 344°); the fruit shop's green one (#14).)
      ['ad', '桃花坞大街', [-1227, 1110], [-1239, 1106], { n: 15, h: 3.45 }],
      ['ad', '桃花坞大街', [-1241, 1105], [-1259, 1100], { n: 15, h: 3.45 }],
      ['ad', '桃花坞大街', [-1216.5, 1112.5], [-1223.5, 1110.5], { n: 17, h: 3.45 }],
      ['ad', '桃花坞大街', [-1261, 1100], [-1273, 1097], { n: 16, h: 3.45 }],
      ['wallBits', '桃花坞大街', [-1200, 1116], [-1207, 1114], { n: 1, h: 3.2 }],
      ['wallBits', '桃花坞大街', [-1208, 1114], [-1215, 1112], { n: 2, h: 3.2 }],
      ['wallBits', '桃花坞大街', [-1201, 1116], [-1206, 1115], { n: 0, h: 7.8 }],
      ['wallBits', '桃花坞大街', [-1305, 1074], [-1311, 1073], { n: 9, h: 5.0 }],
      ['wallBits', '桃花坞大街', [-1314, 1072], [-1320, 1071], { n: 9, h: 5.0 }],
      // (Second road re-sweep 11-07: no concrete poles west of 中街路 now, 2022-09 #8 looking 74°, 164°, #10 looking 256°,
      // #13 looking 74°, 164°, #14 looking 75°; the 2020-03 points, #9 and #12, still had them.)
      ['ad', '桃花坞大街', [-1057, 1145], [-1066, 1143], { n: 18, h: 3.45, off: 6 }],
      ['ad', '桃花坞大街', [-1068, 1143], [-1077, 1141], { n: 19, h: 3.45, off: 6 }],
      ['ad', '桃花坞大街', [-1079, 1141], [-1088, 1139], { n: 18, h: 3.45, off: 6 }],
      ['ad', '桃花坞大街', [-1090, 1139], [-1098, 1137], { n: 19, h: 3.45, off: 6 }],
      // (Second road re-sweep: the hedge on the car park's edge a couple of metres in, where #3 looking 354° has it.)
      ['hedge', '桃花坞大街', [-1058, 1142], [-1102, 1136], { off: 2.2 }],
      ['cars', '桃花坞大街', [-1062, 1146], [-1100, 1140], { off: 5 }],
      ['cars', '桃花坞大街', [-1110, 1142], [-1121, 1141], { off: 3 }],
      // 中街路 south of 桃花坞大街, its west side: the same blue board by the bridge (#18).
      ['ad', '中街路', [-1142, 1112], [-1143, 1105], { n: 14, h: 1.0 }],
      // (B3 桃花坞大街 road re-sweep 11-07, every row again.) East of 中街路, the lane (2020-03 #1–4): concrete poles with
      // orange and white sleeves on the north side by #1 and on the south by #3, the lines overhead; on the north old
      // house a notice board, an iron bar gate and a roller shutter, a notice board along the tall white house, hooded
      // timber doors on the two-storey ones; on the south a blue awning over a glass door (#1 looking 78°), a hooded door
      // and a lattice window (#1 looking 168°), a bicycle at a door (#2 looking 78°), another hooded door and a lamp (#2
      // looking 168°), the brick house's shutter, cones by the gabled houses (#3 looking 84°); the car park's pole with a
      // transformer and a green notice board (#4 looking 353°); a signal on an arm over the lane's mouth from the south
      // corner, red boards on its pole (#4 looking 83°, 173°).
      // (Poles both sides by turns, the lines strung across the lane between them as thick as the panorama has them.)
      // (B3 现实表 11-07: the poles stand along the south side, one on the north by the old house's shutter, -999; two
      // carrying a transformer at about -1080 and -1088; orange and white sleeves at their feet.)
      ['pole', '桃花坞大街', [-948, 1157], null, { at: 'back', off: 0.2, run: 901, n: 1 }],
      ['pole', '桃花坞大街', [-972, 1150], null, { at: 'back', off: 0.2, run: 901, n: 1 }],
      ['pole', '桃花坞大街', [-999, 1157], null, { at: 'back', off: 0.2, run: 901, n: 1 }],
      ['pole', '桃花坞大街', [-1017, 1140], null, { at: 'back', off: 0.2, run: 901, n: 1 }],
      ['pole', '桃花坞大街', [-1061, 1131], null, { at: 'back', off: 0.4, run: 901, n: 1 }],
      ['pole', '桃花坞大街', [-1080, 1132], null, { at: 'back', off: 0.4, run: 903, n: 2 }],
      ['pole', '桃花坞大街', [-1088, 1131], null, { at: 'back', off: 0.4, run: 903, n: 2 }],
      ['pole', '桃花坞大街', [-1103, 1126], null, { at: 'back', off: 0.4, run: 903, n: 1 }],
      // (Second road re-sweep: the transformer pole at the car park's east edge before the four-storey block, its lines
      // on to the lane's poles, 2020-03 #4 looking 353°, 83°.)
      ['pole', '桃花坞大街', [-1118.5, 1137], null, { at: 'free', run: 903, n: 2 }],
      // (Second road re-sweep: the hedge along the back of the corner car park's bays, the signal mast on its corner at
      // 中街路, #4 looking 353°, 263°; a sign pole with a red board on the lane's south kerb by the mouth, #4 looking 173°.
      // B3 现实表 11-07: the south-east corner has its big camphors after all, the table's row -1107..-1124.)
      ['hedge', '桃花坞大街', [-1120, 1147], [-1131, 1147], { at: 'free' }],
      ['signArm', '桃花坞大街', [-1131, 1143], null, { n: 1, reach: 5, at: 'free' }],
      ['signArm', '桃花坞大街', [-1117, 1125], null, { n: 1, reach: 2, at: 'free' }],
      ['pole', '桃花坞大街', [-1112, 1137.5], null, { at: 'free', run: 903 }],
      ['notice', '桃花坞大街', [-1127, 1146], null, { at: 'free', n: 2 }],
      ['cases', '桃花坞大街', [-1001.5, 1155], [-1004, 1154.5]],
      ['wallBits', '桃花坞大街', [-997, 1156], [-1001, 1155], { n: 8 }],
      ['wallBits', '桃花坞大街', [-990, 1157], [-996, 1156], { n: 9, h: 2.4 }],
      ['cases', '桃花坞大街', [-1007, 1153], [-1016, 1152]],
      ['wallBits', '桃花坞大街', [-1019, 1150], [-1020.6, 1150], { n: 10 }],
      ['wallBits', '桃花坞大街', [-1018.8, 1150], [-1020.8, 1150], { n: 7, h: 2.3 }],
      ['wallBits', '桃花坞大街', [-1040, 1146], [-1041.6, 1146], { n: 10 }],
      ['wallBits', '桃花坞大街', [-1039.8, 1146], [-1041.8, 1146], { n: 7, h: 2.3 }],
      ['wallBits', '桃花坞大街', [-992, 1149], [-998, 1148], { n: 2, h: 2.5 }],
      ['wallBits', '桃花坞大街', [-993.5, 1149], [-996.5, 1148], { n: 11 }],
      ['wallBits', '桃花坞大街', [-1002, 1147], [-1005, 1146.5], { n: 9, h: 2.2 }],
      // Tiled eaves along the one-storey houses' fronts (#1 looking 168°, #2 looking 78°); long tiled hoods on brackets
      // over doors and windows (#2 looking 348°, 168°, 78°; #3 looking 174°).
      ['wallBits', '桃花坞大街', [-981, 1150], [-1005, 1146], { n: 7, h: 3.2 }],
      ['wallBits', '桃花坞大街', [-1007, 1146], [-1015, 1144.5], { n: 7, h: 3.0 }],
      ['wallBits', '桃花坞大街', [-1020, 1143], [-1029, 1141], { n: 7, h: 3.4 }],
      ['wallBits', '桃花坞大街', [-1005, 1154], [-1016, 1152], { n: 7, h: 3.5 }],
      ['wallBits', '桃花坞大街', [-1018, 1151], [-1029, 1149], { n: 7, h: 3.9 }],
      ['wallBits', '桃花坞大街', [-1042, 1147], [-1051, 1145], { n: 7, h: 2.4 }],
      ['wallBits', '桃花坞大街', [-1044, 1147], [-1045.6, 1147], { n: 10 }],
      // (Second road re-sweep: on the long-hooded house as it now stands, east of the brick house.)
      ['wallBits', '桃花坞大街', [-1021, 1141], [-1030, 1139.5], { n: 7, h: 2.4 }],
      ['wallBits', '桃花坞大街', [-1022, 1141], [-1023.6, 1141], { n: 10 }],
      ['wallBits', '桃花坞大街', [-1027, 1140], [-1028.6, 1140], { n: 10 }],
      ['wallBits', '桃花坞大街', [-1008, 1145], [-1012, 1144], { n: 7, h: 2.3 }],
      ['wallBits', '桃花坞大街', [-1009, 1145], [-1010.6, 1145], { n: 10 }],
      ['wallBits', '桃花坞大街', [-1059, 1135], [-1063, 1134], { n: 7, h: 2.3 }],
      ['wallBits', '桃花坞大街', [-1072, 1133], [-1076, 1132], { n: 7, h: 2.3 }],
      ['wallBits', '桃花坞大街', [-1086, 1131], [-1090, 1130], { n: 7, h: 2.3 }],
      ['water', '桃花坞大街', [-1078, 1131], [-1080, 1131], { off: -0.3 }],
      ['wallBits', '桃花坞大街', [-997, 1147], [-998.6, 1147], { n: 10 }],
      ['wallBits', '桃花坞大街', [-996.8, 1147], [-998.8, 1147], { n: 7, h: 2.3 }],
      ['wallBits', '桃花坞大街', [-1002, 1146], [-1003.4, 1146], { n: 6, h: 1.1 }],
      ['wallBits', '桃花坞大街', [-1043, 1137], [-1049, 1136], { n: 9, h: 2.5 }],
      ['wallBits', '桃花坞大街', [-1067, 1133], [-1068.6, 1133], { n: 10 }],
      ['wallBits', '桃花坞大街', [-1093, 1129], [-1094.6, 1129], { n: 10 }],
      ['bikes', '桃花坞大街', [-1025, 1140], [-1026, 1140], { off: -0.6 }],
      // (B3 现实表 11-07: the east part's lamps are black posts with one lantern on the south side, before the shop at
      // -980, the shutters at -1009 and -1038.)
      ['gardenLamp', '桃花坞大街', [-980, 1149], null, { off: -0.4 }],
      ['gardenLamp', '桃花坞大街', [-1009, 1144], null, { off: -0.4 }],
      ['gardenLamp', '桃花坞大街', [-1038, 1137], null, { off: -0.4 }],
      ['cones', '桃花坞大街', [-1081, 1131], [-1084, 1130.5], { off: -0.3 }],
      ['signArm', '桃花坞大街', [-1113, 1127], null, { n: 1, reach: 4 }],
      // The north blocks' AC units and the corner tree before the four-storey one (#3, #4, #18 looking 70°).
      ['wallBits', '桃花坞大街', [-1060, 1146], [-1061, 1146], { n: 0, h: 5.4 }],
      ['wallBits', '桃花坞大街', [-1072, 1144], [-1073, 1144], { n: 0, h: 5.4 }],
      ['wallBits', '桃花坞大街', [-1086, 1142], [-1087, 1142], { n: 0, h: 5.4 }],
      // West of 中街路. North side: a signal on an arm over the north carriageway at 廖家巷's west corner, a low white wall
      // before the house there (#10 looking 346°, #11 looking 350°, 260°), a red banner on the hoarding (#11 looking 350°);
      // the old house's blue awning and shutter, a pole with a sleeve (#12 looking 344°, 74°); the blocks' AC units (#13);
      // the one-storey house's shutter (#14 looking 345°). South side: the corner house's band of lattice windows round its
      // upper floor (#10 looking 166°), a tree on its wide pavement (#18 looking 250°), the map light box (#10 looking
      // 256°); shutters and doors along the old homes (#9, #12, #13, #16); the pole by #9; the garage's two big roller
      // doors (#7, #15 looking 166°); a hedge east of the moon gate (#14 looking 165°); trees by the low house (#14 looking 255°).
      ['signArm', '桃花坞大街', [-1156, 1134], null, { n: 1, reach: 5 }],
      ['banner', '桃花坞大街', [-1143, 1141], [-1150, 1140], { n: 0, h: 0.8, at: 'free' }],
      ['wallBits', '桃花坞大街', [-1182, 1128], [-1190, 1126], { n: 2, h: 2.6 }],
      ['wallBits', '桃花坞大街', [-1183, 1128], [-1187, 1127], { n: 9, h: 2.3 }],
      ['wallBits', '桃花坞大街', [-1206, 1117], [-1207, 1117], { n: 0, h: 5.6 }],
      ['wallBits', '桃花坞大街', [-1222, 1112], [-1223, 1112], { n: 0, h: 8.6 }],
      ['wallBits', '桃花坞大街', [-1230, 1110], [-1231, 1110], { n: 0, h: 5.6 }],
      ['wallBits', '桃花坞大街', [-1248, 1104], [-1249, 1104], { n: 0, h: 5.2 }],
      ['wallBits', '桃花坞大街', [-1277, 1096], [-1281, 1095], { n: 9, h: 2.4 }],
      ['wallBits', '桃花坞大街', [-1284, 1095], [-1288, 1094], { n: 9, h: 2.4 }],
      ['wallBits', '桃花坞大街', [-1291, 1093], [-1295, 1092], { n: 9, h: 2.3 }],
      ['hedge', '桃花坞大街', [-1290, 1094], [-1299, 1091], { off: -0.3 }],
      ['wallBits', '桃花坞大街', [-1149, 1111], [-1166, 1107], { n: 5, h: 5.0 }],
      // (Second road re-sweep: between the corner house and 中街路 a big tree by the bridge's balustrade, 2022-09 #18
      // looking 250°.)
      ['tree', '桃花坞大街', [-1141, 1116], null, { at: 'free', n: 15 }],
      ['wallBits', '中街路', [-1136, 1110], [-1137, 1120], { n: 5, h: 5.0 }],
      ['poster', '桃花坞大街', [-1168, 1117], null, { at: 'kerb' }],
      ['wallBits', '桃花坞大街', [-1166, 1112], [-1170, 1111], { n: 9, h: 2.5 }],
      ['wallBits', '桃花坞大街', [-1185, 1107], [-1189, 1106], { n: 9, h: 2.5 }],
      ['wallBits', '桃花坞大街', [-1192, 1105], [-1193.6, 1105], { n: 10 }],
      ['wallBits', '桃花坞大街', [-1203, 1102], [-1207, 1101], { n: 9, h: 2.5 }],
      ['wallBits', '桃花坞大街', [-1222, 1097], [-1226, 1096], { n: 9, h: 2.5 }],
      ['wallBits', '桃花坞大街', [-1229, 1095], [-1230.6, 1095], { n: 10 }],
      ['wallBits', '桃花坞大街', [-1244, 1091], [-1248, 1090], { n: 9, h: 2.5 }],
      ['tree', '桃花坞大街', [-1383, 1078], null, { at: 'free', n: 22 }],
      ['tree', '桃花坞大街', [-1379, 1080], null, { at: 'free', n: 24 }],
      ['clearWillows', '桃花坞大街', [-1140, 1127], [-1410, 1067], { n: 22 }],
      // Parked cars in the bays both sides (2022-09 #8 looking 74°, #9 looking 74°, #12 looking 254°, 74°); the bridge's
      // granite balustrade at 中街路's north end and along the canal by the lane's mouth (#4 looking 83°, 173°, #18 160°);
      // the north house's two small upper windows (#2 looking 348°).
      ['parked', '桃花坞大街', [-1172, 1112], [-1186, 1108], { at: 'road', off: 0.35 }],
      ['parked', '桃花坞大街', [-1214, 1101], [-1228, 1097], { at: 'road', off: 0.35 }],
      ['parked', '桃花坞大街', [-1238, 1094], [-1250, 1091], { at: 'road', off: 0.35 }],
      ['parked', '桃花坞大街', [-1186, 1125], [-1196, 1122], { at: 'road', off: 0.35 }],
      ['parked', '桃花坞大街', [-1240, 1110], [-1252, 1107], { at: 'road', off: 0.35 }],
      ['balustrade', '中街路', [-1125, 1120], [-1124, 1110]],
      ['balustrade', '中街路', [-1141, 1120], [-1142, 1110]],
      ['balustrade', '桃花坞大街', [-1104, 1124], [-1118, 1123], { off: 2.5 }],
      ['wallBits', '桃花坞大街', [-1043, 1147], [-1044.4, 1147], { n: 6, h: 3.9 }],
      ['wallBits', '桃花坞大街', [-1048, 1146], [-1049.4, 1146], { n: 6, h: 3.9 }],
      // (Second road re-sweep: right across the mouth, 2022-09 桃花坞大街 #5 looking 167°; not cut where it crosses the road.)
      ['art', '阊门西街', [-1399.5, 1047.5], [-1389, 1048.5], { n: 0, at: 'free', across: 1 }],
      ['signArm', '阊门西街', [-1392, 1058], null, { n: 1, reach: 4 }],
      ['signArm', '阊门西街', [-1406, 1056], null, { n: 1, reach: 4 }],
      ['banner', '桃花坞大街', [-1352, 1083], [-1360, 1081], { n: 0, h: 0.6 }],
      ['wallBits', '桃花坞大街', [-1326, 1068], [-1330, 1067], { n: 9, h: 2.5 }],
      ['wallBits', '桃花坞大街', [-1342, 1064], [-1346, 1063], { n: 9, h: 2.5 }],
      ['wallBits', '桃花坞大街', [-1359, 1061], [-1363, 1060], { n: 9, h: 2.5 }],
      // Across 桃花桥路 at the west end: the blue sheet hoarding of a site along 阊门西街's west side and round the corner
      // into 宝城桥街, camphors on the north corner (#5, #17).
      // (B3 桃花坞大街 road re-sweep: low printed blue-and-white panels, not blue sheet, 2022-09 #5 looking 167°, 257°;
      // no willows at its mouth. Second road re-sweep: the panels stand across the mouth, not along its west side, #5
      // looking 167°: the `hoard` across it above.)
      ['clearTrees', '阊门西街', [-1401, 1064], [-1400, 1040], { n: 7 }],
      ['tree', '宝城桥街', [-1409, 1073], null, { at: 'free', n: 13 }],
      ['tree', '宝城桥街', [-1420, 1071], null, { at: 'free', n: 12 }],
      // 宝城桥街 (B3 fourth re-sweep, 2019-04 #1, 2017-05 #2–3; 2022-09 from (-1410,1080) and (-1392,1066)). The hoarding
      // does not turn the corner into it: the south corner is a low white wall under tiles with trees behind it (2019-04
      // #1 front, 2022-09 a newer two-storey house back behind, QUARTERS). The north corner a white wall with lattice
      // windows behind a hedge, round onto 桃花桥路 as far as the green railing (#1 front and right). At #3 the north
      // side a yard open to the lane: parked cars, a big tree, blue bins and washing on a rack (#3 right, front).
      ['wall', '宝城桥街', [-1409, 1063], [-1436, 1057], { off: 1.2 }],
      ['hedge', '宝城桥街', [-1411, 1062], [-1434, 1057], { off: 0.3 }],
      ['wall', '桃花桥路', [-1413, 1066], [-1416, 1079], { off: 1.2 }],
      ['hedge', '桃花桥路', [-1413, 1067], [-1416, 1078], { off: 0.3 }],
      ['lowwall', '宝城桥街', [-1409, 1055], [-1432, 1050], { off: 0.6 }],
      ['tree', '宝城桥街', [-1416, 1049], null, { at: 'free', n: 11 }],
      ['tree', '宝城桥街', [-1427, 1047], null, { at: 'free', n: 12 }],
      ['cars', '宝城桥街', [-1465, 1052], [-1478, 1051], { off: 1.5 }],
      ['tree', '宝城桥街', [-1470, 1058], null, { at: 'free', n: 12 }],
      ['tree', '宝城桥街', [-1484, 1053], null, { at: 'free', n: 11 }],
      ['blueBins', '宝城桥街', [-1480, 1050], null],
      ['rack', '宝城桥街', [-1473, 1056], null],
      // 前新街 (B3 fourth re-sweep, 2017-05 #1–3). East side: a yellow wheel loader parked before the red-brick works
      // (#1 left and back); south of it a high wall smothered in ivy over a red brick foot (#1 front); then the long
      // peeling white yard wall to the bend, two doors under little tiled hoods in it, one red (#2 left and back). West
      // side: hedges along the compound's forecourt (#1 right and back). The west-running end: a row of granite balls
      // along its north edge (#2, #3 back), a tree, blue bins and a van in the yard on the north (#3 right), a hedge
      // before the three-storey block on the south (#3 left), a green cabinet by the house past it (#3 front).
      ['loader', '前新街', [-1083, 1314], [-1083, 1308], { off: 0.1, len: 5.8 }],
      // (East of the line by a good margin: the compact map squeezes the lane's east side, and points a few metres east
      // of the real lane came out on its west.)
      ['ivy', '前新街', [-1074, 1303], [-1075, 1290], { off: 0.3, h: 4.5 }],
      ['yardwall', '前新街', [-1075, 1289], [-1082, 1270], { off: 0.2, hoods: 1 }],
      ['hedge', '前新街', [-1090, 1336], [-1091, 1294], { off: 0.3 }],
      // (B3 fifth re-sweep, 2017-05 #2 looking 42°: big trees over the garden's corner by the lane, the works and the
      // five-storey block out of sight behind them and the houses at the bend.)
      ['tree', '前新街', [-1093, 1276], null, { at: 'free', n: 16 }],
      ['tree', '前新街', [-1092, 1285], null, { at: 'free', n: 15 }],
      ['balls', '前新街', [-1098, 1262], [-1118, 1257], { at: 'kerb' }],
      ['tree', '前新街', [-1114, 1263], null, { at: 'free', n: 12 }],
      ['blueBins', '前新街', [-1121, 1257], null],
      ['van', '前新街', [-1126, 1258], null, { at: 'back', off: 2 }],
      ['hedge', '前新街', [-1108, 1250], [-1126, 1248], { off: 0.3 }],
      ['cabinet', '前新街', [-1134, 1251], null],
      // 大营弄 west of the new houses: the long whitewashed wall along the south side (fan paintings on it), a white
      // railing along its kerb (2022-09 #1–5); the rebuilt quarter's green hoarding on the north (#3).
      // (B3 third re-sweep, 2022-09 #1–5: east of 前新街 the wall has no lattice windows, a row of fans painted along it
      // instead, a five-storey block behind (the retouch after QUARTERS); west of it lattice windows (#4); at 廖家巷's
      // corner a no-entry sign by the house (#5).)
      ['yardwall', '大营弄', [-998, 1361], [-1084, 1342], { fans: 1, h: 1.2 }],
      ['wall', '大营弄', [-1084, 1342], [-1142, 1329]],
      // (Two runs, broken at 前新街's mouth: one panel stood on its junction fill, B132.)
      // (B3 fifth re-sweep: 前新街's mouth moved 4.5 m west along 大营弄, as the panorama has it from #3: the runs with it.)
      ['whiteRail', '大营弄', [-996, 1362], [-1080, 1344], { at: 'kerb', n: 20 }],
      ['whiteRail', '大营弄', [-1114, 1336], [-1144, 1328], { at: 'kerb', n: 20 }],
      ['sign', '大营弄', [-1152, 1327], null, { at: 'kerb', n: 7 }],
      // (B3 third re-sweep) North side: the red timber block's forecourt, a hedge along it, ginkgos and stone blocks at
      // the kerb (#1, #2); the hoarding only from about -1060, fans on its green and black-and-yellow stripes at its foot,
      // a no-left-turn sign before it, big trees behind (#3); then a hedge and a row of big trees before a high grey
      // stone-faced wall (#4); at 廖家巷 the corner's forecourt: a black guard booth, a row of stone balls, dawn redwoods
      // (#5).
      ['hedge', '大营弄', [-998, 1369], [-1022, 1364], { off: 0.4 }],
      ['hedge', '大营弄', [-1028, 1362], [-1048, 1358], { off: 0.4 }],
      ['tree', '大营弄', [-1002, 1373], null, { at: 'free', n: 9, sp: 'ginkgo' }],
      ['tree', '大营弄', [-1024, 1368], null, { at: 'free', n: 8, sp: 'ginkgo' }],
      ['tree', '大营弄', [-1044, 1364], null, { at: 'free', n: 9, sp: 'ginkgo' }],
      ['blocks', '大营弄', [-1006, 1366], [-1040, 1359], { at: 'kerb' }],
      ['hoard', '大营弄', [-1060, 1357], [-1102, 1350], { n: 4 }],
      ['sign', '大营弄', [-1080, 1355], null, { at: 'kerb', n: 8 }],
      ['tree', '大营弄', [-1068, 1366], null, { at: 'free', n: 13 }],
      ['tree', '大营弄', [-1090, 1362], null, { at: 'free', n: 14 }],
      ['hedge', '大营弄', [-1106, 1348], [-1140, 1340], { off: 0.3 }],
      ['gwall', '大营弄', [-1104, 1349], [-1142, 1340], { off: 3.5 }],
      ['tree', '大营弄', [-1110, 1351], null, { at: 'free', n: 13 }],
      ['tree', '大营弄', [-1122, 1348], null, { at: 'free', n: 14 }],
      ['tree', '大营弄', [-1134, 1346], null, { at: 'free', n: 13 }],
      ['booth', '大营弄', [-1151, 1340], [-1155, 1339], { off: 2.2, len: 1.8 }],
      ['balls', '大营弄', [-1143, 1338], [-1150, 1337], { at: 'kerb' }],
      ['tree', '大营弄', [-1146, 1347], null, { at: 'free', n: 10, sp: 'meta' }],
      ['tree', '大营弄', [-1156, 1349], null, { at: 'free', n: 11, sp: 'meta' }],
      // 韩衙庄's north side: the high whitewashed wall with lattice windows (2014-05 #3–4).
      // (B3 third re-sweep: from 桃花桥路 on, grass before it at first (#2), in pieces along the lane's bends so none cuts
      // across the lane (#4 had a gap where it did); tall dawn redwoods and parked e-bikes at the 廖家巷 end (大营弄 #5);
      // a row of black-and-yellow bollards along 桃花桥路's kerb at the lane's south corner (#1).)
      // (The grass past the lane's paving, which runs 1.1 m on from its edge: off 0.5.)
      ['grass', '韩衙庄', [-1412, 1207], [-1358, 1246], { off: 0.5, n: 0.9 }],
      ['wall', '韩衙庄', [-1414, 1206], [-1376, 1232], { off: 1.6 }],
      ['wall', '韩衙庄', [-1376, 1232], [-1356, 1247], { off: 1.6 }],
      ['wall', '韩衙庄', [-1356, 1247], [-1334, 1271], { off: 0.5 }],
      ['wall', '韩衙庄', [-1334, 1271], [-1310, 1291], { off: 0.5 }],
      ['tree', '韩衙庄', [-1176, 1338], null, { at: 'free', n: 11, sp: 'meta' }],
      ['tree', '韩衙庄', [-1186, 1336], null, { at: 'free', n: 10, sp: 'meta' }],
      ['ebikes', '韩衙庄', [-1190, 1330], [-1172, 1333], { off: -0.4 }],
      ['bollards', '桃花桥路', [-1427, 1193], [-1425, 1184], { at: 'kerb' }],
      ['rack', '韩衙庄', [-1296, 1296], null],
      ['rack', '韩衙庄', [-1200, 1315], null],
      // 廖家巷 (B3 third re-sweep, 2017-05, 2019-04, 2022-01 #1–5). East side by 平四路 a green mesh fence round a lawn
      // (#2); a grey stone-faced wall under trees, grass before it, black 仿古 lamps (#3, #4 looking north); e-bikes and a
      // tree before the modern block (#4).
      // West side: e-bikes before the little shops (#2); trees before the estates (#3); dawn redwoods and stone balls along
      // the kerb by the nursing home (#4); a green cabinet by the old gable at 韩衙庄 (#5). South of 大营弄 on the east
      // scaffolding in green net up the old house (#5), cars parked in the lot at 前新街 (#1).
      ['mesh', '廖家巷', [-1184, 1462], [-1179, 1428], { off: 0.2 }],
      ['grass', '廖家巷', [-1184, 1462], [-1179, 1428], { off: 0.4, n: 5 }],
      ['tree', '廖家巷', [-1170, 1450], null, { at: 'free', n: 9, sp: 'ginkgo' }],
      ['gwall', '廖家巷', [-1178, 1424], [-1171, 1392], { off: 1.6 }],
      ['grass', '廖家巷', [-1178, 1424], [-1171, 1392], { off: -0.2, n: 1.4 }],
      ['gardenLamp', '廖家巷', [-1176, 1432], null],
      ['gardenLamp', '廖家巷', [-1172, 1408], null],
      ['gardenLamp', '廖家巷', [-1168, 1384], null],
      ['tree', '廖家巷', [-1170, 1418], null, { at: 'free', n: 10 }],
      ['tree', '廖家巷', [-1167, 1402], null, { at: 'free', n: 11 }],
      ['ebikes', '廖家巷', [-1169, 1376], [-1167, 1366], { off: -0.6 }],
      ['tree', '廖家巷', [-1162, 1360], null, { at: 'free', n: 9, sp: 'ginkgo' }],
      ['ebikes', '廖家巷', [-1192, 1449], [-1191, 1440], { off: -0.6 }],
      ['tree', '廖家巷', [-1194, 1420], null, { at: 'free', n: 13 }],
      ['tree', '廖家巷', [-1192, 1404], null, { at: 'free', n: 12 }],
      ['hedge', '廖家巷', [-1188, 1425], [-1184, 1395], { off: 0.3 }],
      ['tree', '廖家巷', [-1179, 1356], null, { at: 'free', n: 11, sp: 'meta' }],
      ['tree', '廖家巷', [-1178, 1347], null, { at: 'free', n: 10, sp: 'meta' }],
      // (Not at -1177: in the compact map that stood on the carriageway, the check's 树不长在车道上.)
      ['tree', '廖家巷', [-1186, 1385], null, { at: 'free', n: 11, sp: 'meta' }],
      ['balls', '廖家巷', [-1171, 1360], [-1169, 1349], { at: 'kerb' }],
      ['cabinet', '廖家巷', [-1166, 1302], null],
      ['site', '廖家巷', [-1151, 1292], [-1150, 1280], { h: 7 }],
      ['cars', '廖家巷', [-1146, 1236], [-1145, 1216], { off: 2 }],
      // ===== B3 fifth re-sweep: the near things made as the panoramas have them. =====
      // 桃花坞大街's north-east corner lot (2020-03 #4 looking 353°): cars nose-in in its yellow bays.
      ['cars', '桃花坞大街', [-1129, 1138.5], [-1124, 1138.8], { at: 'free' }],
      // 桃花桥路: the green public-bike posts along the kerb before the long new block (2022-09 #4 looking 85°, 175°); the
      // notice case on the one-storey house opposite 韩衙庄 (韩衙庄 #1 looking 239°).
      ['dock', '桃花桥路', [-1436, 1296], null, { at: 'kerb', n: 8 }],
      ['cases', '桃花桥路', [-1439, 1186], [-1439, 1191], { h: 1.0 }],
      // 韩衙庄's brick shed (2014-05 #4 looking 135°): corrugated asbestos over it, a heap of broken brick before it, a
      // table under a tarp, washing on the line by it.
      ['sheetRoof', '韩衙庄', [-1336, 1257], null],
      ['rubble', '韩衙庄', [-1333, 1260], [-1329, 1263]],
      ['tarpTable', '韩衙庄', [-1327, 1264], [-1325, 1266]],
      // On the lane's house fronts (韩衙庄 #5–#7, 无名巷 2014-05; wallBits n: 0 AC unit, 1 green rain hood, 2 grey-blue
      // one, 3 doorstep clutter, 4 washing on a pole, 7 a tiled door hood; h their height).
      ['wallBits', '韩衙庄', [-1297.8, 1285.2], [-1297.0, 1285.6], { n: 0, h: 4.0 }],
      ['wallBits', '韩衙庄', [-1296.0, 1286.0], [-1294.7, 1286.6], { n: 1, h: 2.4 }],
      ['wallBits', '韩衙庄', [-1300.6, 1284.1], [-1298.3, 1285.0], { n: 4, h: 2.2 }],
      ['wallBits', '韩衙庄', [-1301.1, 1290.4], [-1298.7, 1291.4], { n: 4, h: 2.1 }],
      ['wallBits', '韩衙庄', [-1263.0, 1298.5], [-1261.7, 1299.0], { n: 1, h: 2.3 }],
      ['wallBits', '韩衙庄', [-1264.9, 1297.8], [-1264.1, 1298.1], { n: 0, h: 2.0 }],
      ['wallBits', '韩衙庄', [-1267.0, 1303.5], [-1264.5, 1304.4], { n: 3 }],
      ['wallBits', '韩衙庄', [-1192.4, 1319.1], [-1191.1, 1319.3], { n: 7, h: 2.3 }],
      ['wallBits', '韩衙庄', [-1194.1, 1324.8], [-1193.2, 1325.0], { n: 0, h: 2.2 }],
      ['wallBits', '韩衙庄', [-1197.5, 1324.2], [-1195.0, 1324.7], { n: 4, h: 2.1 }],
      ['wallBits', '韩衙庄', [-1192.6, 1325.1], [-1190.6, 1325.5], { n: 3 }],
      ['wallBits', '韩衙庄', [-1331, 1262], [-1328.5, 1264.5], { n: 4, h: 2.4 }],
      // 无名巷 (the compact map's 韩衙庄 there, 2014-05 #1): an AC unit and washing on the north side, tiled door hoods
      // and a rain hood over an upper window on the south, washing and more hoods on the two-storey house east of it.
      ['wallBits', '韩衙庄', [-1230.6, 1319.0], [-1229.8, 1319.3], { n: 0, h: 2.0 }],
      ['wallBits', '韩衙庄', [-1236.7, 1316.7], [-1234.3, 1317.5], { n: 4, h: 2.0 }],
      ['wallBits', '韩衙庄', [-1228.6, 1313.3], [-1227.3, 1313.8], { n: 7, h: 2.3 }],
      ['wallBits', '韩衙庄', [-1230.8, 1312.5], [-1229.5, 1313.0], { n: 2, h: 5.0 }],
      ['wallBits', '韩衙庄', [-1235.5, 1310.7], [-1234.2, 1311.2], { n: 7, h: 2.2 }],
      ['wallBits', '韩衙庄', [-1222.4, 1315.7], [-1219.6, 1316.8], { n: 2, h: 5.0 }],
      ['wallBits', '韩衙庄', [-1224.3, 1315.0], [-1221.5, 1316.1], { n: 4, h: 2.2 }],
    ];
    // (ground: a 现实表 fixture row's, where its street's nearest way at the point is a sunken one (乐桥's cutting, u) the
    // nearest way on the ground of any street, as frontage-check's fixture rows read it: 干将东路 28's booth, by 人民路,
    // went to 干将东路's ground piece 48 m off and the check, on the cutting, found none, r9.)
    const sunkenNearest = (name, x, y) => {
      let b = null;
      for (const r of kept) { if (keyOf(r) !== name) continue; for (let j = 0; j + 3 < r.p.length; j += 2) { const d = closestOnSegment(x, y, ...r.p.slice(j, j + 4))[2]; if (!b || d < b.d) b = { d, r }; } }
      return !!b?.r.u;
    };
    const nearOn = (name, x, y, ground = false) => {
      let best = null;
      const any = ground && sunkenNearest(name, x, y);
      for (const r of kept) {
        if (any ? r.u || r.k > 3 || r.b || r.mp : keyOf(r) !== name || r.u) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4);
          const [px, py, d] = closestOnSegment(x, y, ax, ay, bx, by);
          if (best && d >= best.d) continue;
          const L = Math.hypot(bx - ax, by - ay) || 1;
          best = { x: px, y: py, d, ux: (bx - ax) / L, uy: (by - ay) / L, half: r.w / 2, reach: r.w / 2 + frontOf(r), r };
        }
      }
      return best;
    };
    /**
     * The line from real p0 to p1 set on its street at `at`, the street to the right of a→b; or null. `outer`: a 现实表
     * row's, on its half's outer side where the street has two (geometry.mjs awayFromOtherHalf, as tableFrameAt and
     * frontage-check's frameAt): the row's point, 14 m off the real middle line in 干将河, lands on its own half's
     * centre line on the compact map, and the side it fell on was a toss; 干将西路's signal masts and guide posts stood
     * by the river and frontage-check, looking on the outer side, found none (T47).
     */
    const lineOn = (street, p0, p1, at, off, len, outer = false) => {
      const [x0, y0] = warp(...p0), [x1, y1] = p1 ? warp(...p1) : [x0, y0];
      const M = nearOn(street, (x0 + x1) / 2, (y0 + y1) / 2, outer);
      if (!M) return null;
      let side = Math.sign(((x0 + x1) / 2 - M.x) * -M.uy + ((y0 + y1) / 2 - M.y) * M.ux) || 1;
      if (outer && keyOf(M.r) === street) { const [fx, fy] = awayFromOtherHalf(kept.filter((q) => keyOf(q) === street), M.r, M.x, M.y, M.ux * side, M.uy * side); if ((fx * M.ux + fy * M.uy) * side < 0) side = -side; }
      const put = (x, y) => {
        if (at === 'free') return [x, y];
        const R = nearOn(street, x, y, outer), nx = -R.uy * side, ny = R.ux * side;
        // (kerb: far enough in that a 0.35 m footprint keeps off the carriageway's 0.15 m margin, B116.)
        let o = at === 'kerb' ? R.half + 0.75 : at === 'road' ? R.half - 1.4 : R.reach + 0.3;
        if (at === 'water') { o = R.half + 0.5; while (o < 45 && !wet.get(R.x + nx * o, R.y + ny * o)) o += 0.25; }
        o += off;
        return [R.x + nx * o, R.y + ny * o];
      };
      let a = put(x0, y0), b = put(x1, y1);
      if (len) {
        const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / d, uy = (b[1] - a[1]) / d;
        a = [cx - ux * len / 2, cy - uy * len / 2]; b = [cx + ux * len / 2, cy + uy * len / 2];
      }
      if (p1 && ((M.x - a[0]) * (b[1] - a[1]) - (M.y - a[1]) * (b[0] - a[0])) < 0) [a, b] = [b, a];
      return { a, b, M };
    };
    /** Takes out what stands within `pad` of the segment: parked vehicles, and street walls (a hoarding or wall replaces them). */
    const clearAlong = (a, b, pad, walls) => {
      const near = (x, y) => closestOnSegment(x, y, a[0], a[1], b[0], b[1])[2] < pad;
      const keep = [];
      for (let i = 0; i + 4 < street.vehicles.length; i += 5) if (!near(street.vehicles[i], street.vehicles[i + 1])) keep.push(...street.vehicles.slice(i, i + 5));
      street.vehicles = keep;
      if (walls) {
        const out = [];
        for (let i = 0; i + 4 < frontage.walls.length; i += 5) {
          const w = frontage.walls.slice(i, i + 5);
          if (!near((w[0] + w[2]) / 2, (w[1] + w[3]) / 2)) out.push(...w);
        }
        frontage.walls = out;
        // (And an estate's low yard wall on the same line, B117: 西美巷's lattice-windowed wall replaces it.)
        // (The bare cement runs are listed by run number: the ones after a run taken out move down one. B3 fourth
        // re-sweep: they pointed at the wrong runs once a later find cleared an earlier wall.)
        for (let i = yardWalls.length - 4; i >= 0; i -= 4) {
          if (!near((yardWalls[i] + yardWalls[i + 2]) / 2, (yardWalls[i + 1] + yardWalls[i + 3]) / 2)) continue;
          yardWalls.splice(i, 4);
          const run = i / 4;
          for (let k = yardCement.length - 1; k >= 0; k--) { if (yardCement[k] === run) yardCement.splice(k, 1); else if (yardCement[k] > run) yardCement[k]--; }
        }
      }
    };
    /** The pieces of a→b clear of the other roads that cross it (a lane into the lot behind a hoarding keeps its mouth). */
    // (wide: off the other streets' pavements too, not only 1 m past their carriageways — a 现实表 row's hoarding had
    // reached a junction's rounded fill at 桃花坞大街 by 廖家巷, B3 11-10.)
    const mouthRings = [...MOUTH_YARDS].map((pl) => unflat(pl.p));
    // (A 现实表 row's own table's lane mouths and junctions on its side: its wall stops at them, though not at the next
    // table's yard (mouths, below). Each row lies in its own frame, and where the compact map squeezes a mouth to 3 m
    // the frame of the wall row before it carried the wall 2 m into it: 无名34 东15's side gate onto 临顿路, B147.)
    const rowMouths = (street, row) => frontageRows.filter((q) => q !== row && q.road === street && q.r.侧 === row.r.侧 && (q.r.类 === '巷口' || q.r.类 === '路口') && q.u1 - q.u0 > 1)
      .map((q) => [q.F.at(q.u0 + 0.3, q.F.w0 - 3), q.F.at(q.u1 - 0.3, q.F.w0 - 3), q.F.at(q.u1 - 0.3, q.F.w0 + 6), q.F.at(q.u0 + 0.3, q.F.w0 + 6)]);
    const openings = (street, a, b, wide = false, mouths = false, tight = false, own = null) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), out = [];
      // (A 现实表 row's wall kept 1.5 m off another street's pavement (wide) and left under half its length — a short row
      // the compact map squeezes against a lane's mouth — keeps clear of that pavement only, as frontage-check reads the
      // row: 颜家巷 北19's lattice wall by 碧凤坊一弄, E5.)
      if (wide && !tight) {
        const runs = openings(street, a, b, true, mouths, 'probe', own), kept = runs.reduce((n, [p, q]) => n + Math.hypot(q[0] - p[0], q[1] - p[1]), 0);
        if (kept < 0.5 * len) { const t = openings(street, a, b, true, mouths, true, own), kt = t.reduce((n, [p, q]) => n + Math.hypot(q[0] - p[0], q[1] - p[1]), 0); return kt > kept ? t : runs; }
        return runs;
      }
      if (len < 0.5) return out;
      const others = kept.filter((r) => keyOf(r) !== street && !r.u && !r.b && r.k <= 3);
      // (And off every carriageway, its own street's too where the street bends away from the line: 元和路's railed
      // wall cut across its corner, B118.)
      // (A garden wall, mouths: nor across a 现实表 lane mouth's or junction's yard, MOUTH_YARDS: 韩衙庄 北14's drive into
      // the estate had the garden walls either side meet in the middle of it, B3 spot-check 11-10 evening. Not the low
      // walls and hoardings: the next table's yard at a corner overlaps their rows' ends and took whole rows away.)
      const blocked = (x, y) => onCarriageway([x - 0.15, y - 0.15, x + 0.15, y - 0.15, x + 0.15, y + 0.15, x - 0.15, y + 0.15])
        || (mouths && (Array.isArray(mouths) ? mouths : mouthRings).some((R) => pointInRing([x, y], R)))
        || (own && own.some((R) => pointInRing([x, y], R)))
        || others.some((r) => { const pad = tight === true ? Math.max(0.3, frontOf(r) - 0.1) : wide ? frontOf(r) + 1.5 : 1; for (let j = 0; j + 3 < r.p.length; j += 2) if (closestOnSegment(x, y, ...r.p.slice(j, j + 4))[2] < r.w / 2 + pad) return true; return false; });
      let from = null;
      // (Tight, every quarter metre and down to half a metre: the stub left by a cross street's mouth carries on the
      // wall that turns the corner along that street, 颜家巷 北19's 0.7 m after 碧凤坊一弄's pavement, E5.)
      const step = tight === true ? 0.25 : 0.5, least = tight === true ? 0.5 : 1.5;
      for (let t = 0; t <= len + 1e-6; t += step) {
        const f = Math.min(t, len) / len, x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
        if (blocked(x, y)) { if (from && t - step - from.t > least) out.push([from.p, [a[0] + (b[0] - a[0]) * (t - step) / len, a[1] + (b[1] - a[1]) * (t - step) / len]]); from = null; }
        else if (!from) from = { t, p: [x, y] };
      }
      if (from && len - from.t > least) out.push([from.p, b]);
      return out;
    };
    /** How far to move the line a→b (street to its right) away from the street onto the nearest house front behind it, or null. */
    const toWall = (a, b, ux, uy) => {
      const nx = -uy, ny = ux, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      const hit = (d) => solid.get(mx + nx * d, my + ny * d);
      let shift = null;
      // (The raster is padded 0.2 m and 0.5 m a cell: refine to 5 cm on the house's own outline.)
      if (hit(0)) { for (let d = 0; d > -6; d -= 0.25) if (!hit(d)) { shift = d; break; } }
      else for (let d = 0.25; d < 12; d += 0.25) if (hit(d)) { shift = d - 0.5; break; }
      if (shift === null) return null;
      const inside = (d) => outBuildings.some((q) => !q.gone && pointInRing([mx + nx * d, my + ny * d], unflat(q.p)));
      let d = shift;
      while (d < shift + 1.5 && !inside(d + 0.05)) d += 0.05;
      return d - 0.03;
    };
    /**
     * The fixtures' footprints, [x0, x1, z0, z1] in their own frame (+z the way they face, x across it): each kind's
     * `solid` in amenities.ts. (B118: only the spot itself was tested, 0.35 m about it, so 因果巷's row of public
     * bikes, eight bikes and a kiosk 8 m long, stood on the pavement by its middle and reached across the lane.)
     */
    const FOOT = {
      9: [-0.1, 0.1, -0.53, 0.53], 19: [-0.53, 0.53, -0.24, 0.24], 23: [-0.06, 0.06, -0.06, 0.06], 35: [-0.15, 0.15, -0.15, 0.15],
      36: [-0.06, 0.06, -0.06, 0.06], 37: [-0.24, 0.24, -0.24, 0.24], 38: [-0.07, 0.07, -0.07, 0.07], 39: [-0.05, 0.05, -0.05, 0.05],
      40: [-0.45, 1.55, -0.45, 0.45], 41: [-0.05, 0.05, -0.05, 0.05], 42: [-0.75, 0.75, -0.21, 0.21], 43: [-1.0, 1.0, -0.05, 0.05],
      44: [-1.48, 1.48, -1.48, 1.48], 45: [-0.26, 0.26, -0.2, 0.2], 46: [-0.23, 0.23, -0.23, 0.23], 47: [-1.3, 1.3, -0.1, 0.1],
      48: [-0.4, 0.4, -0.4, 0.4], 49: [-0.1, 0.1, -0.1, 0.1], 50: [-0.6, 0.6, -0.05, 0.05], 51: [-0.92, 0.92, -0.72, 0.72],
      52: [-0.42, 0.42, -0.42, 0.42], 53: [-2.28, 2.0, -0.15, 0.15], 54: [-0.95, 0.95, -0.06, 0.06], 55: [-0.3, 0.3, -0.2, 0.2],
      56: [-0.95, 0.95, -0.3, 0.3], 57: [-1.0, 1.95, -0.36, 0.36], 58: [-0.5, 0.5, -0.5, 0.5], 59: [-0.78, 0.78, -0.42, 0.42],
      60: [-0.05, 0.05, -0.05, 0.05], 32: [-0.62, 0.62, -0.62, 0.62], 61: [-1.0, 1.0, -0.04, 0.04],
      62: [-1.0, 1.0, -0.05, 0.05], 63: [-1.0, 1.0, -0.05, 0.05], 15: [-0.11, 0.11, -0.11, 0.11],
      18: [-0.15, 0.15, -0.15, 0.15], 21: [-0.45, 0.45, -0.08, 0.08], 27: [-0.15, 0.15, -0.15, 0.15],
    };
    /** Whether a ring overlaps a building or a house, by their outlines (the 0.5 m raster, padded, shut 因果巷's dock out of a 3 m forecourt, B119). */
    const onBuilding = (ring) => {
      const bboxOf = (p) => [Math.min(...p.filter((_, i) => i % 2 === 0)), Math.min(...p.filter((_, i) => i % 2)), Math.max(...p.filter((_, i) => i % 2 === 0)), Math.max(...p.filter((_, i) => i % 2))];
      const R = unflat(ring), [x0, y0, x1, y1] = bboxOf(ring);
      const meets = (Q) => Q.some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, Q));
      for (const b of outBuildings) { if (b.gone) continue; const [bx0, by0, bx1, by1] = bboxOf(b.p); if (bx1 >= x0 && bx0 <= x1 && by1 >= y0 && by0 <= y1 && meets(unflat(b.p))) return true; }
      for (const [cx, cy, ang, hl, hw] of outHouses) if (Math.abs(cx - (x0 + x1) / 2) < 30 && Math.abs(cy - (y0 + y1) / 2) < 30 && meets(unflat(boxRing(cx, cy, ang, hl, hw)))) return true;
      return false;
    };
    /** A dock of n bikes: the rail along local z, the bikes across it to +x, the kiosk past its +z end. */
    const dockFoot = (n) => [-0.65, 1.2, -n * 0.4 - 0.1, n * 0.4 + 0.95];
    /** The docks put so far (r9: none on another): street, the row's point, spot, footprint ring, locks, index in estateFix. */
    const docksPut = [];
    /** The footprint [x0, x1, z0, z1] of a fixture at (x, y) facing `face`, as a map ring. */
    const ringOf = (x, y, face, [x0, x1, z0, z1]) => {
      const fx = Math.cos(face), fy = Math.sin(face);
      return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].flatMap(([p, q]) => [x - fy * p + fx * q, y + fx * p + fy * q]);
    };
    /** Whether a footprint is off the carriageways and out of the mouths of the other streets, all round (R52's rule, B116, B118). */
    // The asphalt under the junctions (junctionFills.ts, as lib/junctionFillRings.mjs lays it): a fixture keeps off
    // where it shows — not under a pavement nor by a narrow lane's walls, where something else is drawn on top — as the
    // signal masts do (R67); 西北街's 人民路 corner and an unnamed lane's cabinet stood on it, invariants.mjs 压路口补底, R68.
    const { fillRings, onFill } = fillTest();
    // (The 现实表's single fixtures, fitStrict: off the fill as the game draws it, fillTest's strict reading with the green
    // verges; one with nowhere strict within reach as before, logged, so no row loses its thing. B156 r8.)
    const strictOnFill = fillTest(true, true).onFill, onFillLoose = onFill;
    let fitStrict = false, strictFallbacks = [];
    /** The pieces of a run [a, b] off the junctions' fill (0.25 m steps; pieces under 0.5 m dropped). */
    const offFill = (a, b) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 0.25)), out = [];
      let start = null;
      for (let i = 0; i <= n; i++) {
        const p = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n], ok = !onFill(p[0], p[1]);
        if (ok && !start) start = p;
        if (start && (!ok || i === n)) { const end = ok ? p : [a[0] + ((b[0] - a[0]) * (i - 1)) / n, a[1] + ((b[1] - a[1]) * (i - 1)) / n]; if (Math.hypot(end[0] - start[0], end[1] - start[1]) >= 0.5) out.push([start, end]); start = null; }
      }
      return out;
    };
    /** Points round a rectangular ring grown `pad` m each way, every 0.1 m, and its middle. */
    const outline = (ring, pad) => {
      const u = [ring[2] - ring[0], ring[3] - ring[1]], v = [ring[6] - ring[0], ring[7] - ring[1]], lu = Math.hypot(...u) || 1, lv = Math.hypot(...v) || 1;
      const du = [(u[0] / lu) * pad, (u[1] / lu) * pad], dv = [(v[0] / lv) * pad, (v[1] / lv) * pad];
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b], i) => [ring[2 * i] + a * du[0] + b * dv[0], ring[2 * i + 1] + a * du[1] + b * dv[1]]);
      const pts = [[(ring[0] + ring[4]) / 2, (ring[1] + ring[5]) / 2]];
      for (let i = 0; i < 4; i++) { const p = c[i], q = c[(i + 1) % 4], k = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.1)); for (let t = 0; t < k; t++) pts.push([p[0] + ((q[0] - p[0]) * t) / k, p[1] + ((q[1] - p[1]) * t) / k]); }
      return pts;
    };
    onFillAt = strictOnFill;
    const fits = (ring, street) => {
      const onFill = fitStrict ? strictOnFill : onFillLoose;
      if (onCarriageway(ring)) return false;
      // (Its whole outline 0.1 m out, every 0.1 m, and its middle: the fill's edge cuts a corner off between two of the
      // footprint's corners, as invariants.mjs samples the collider — 大成坊's tall lamp by 观前街 and an unnamed lane's
      // cabinet stood on it with all four corners clear, R68.)
      {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let i = 0; i < ring.length; i += 2) { x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); y0 = Math.min(y0, ring[i + 1]); y1 = Math.max(y1, ring[i + 1]); }
        const near = fillRings.filter((f) => f.x1 >= x0 - 0.2 && f.x0 <= x1 + 0.2 && f.y1 >= y0 - 0.2 && f.y0 <= y1 + 0.2);
        if (near.length && outline(ring, 0.1).some(([x, y]) => onFill(x, y, near))) return false;
      }
      const pts = [];
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4, L = Math.hypot(ring[2 * j] - ring[2 * i], ring[2 * j + 1] - ring[2 * i + 1]), k = Math.max(1, Math.ceil(L / 0.5));
        for (let t = 0; t < k; t++) pts.push([ring[2 * i] + ((ring[2 * j] - ring[2 * i]) * t) / k, ring[2 * i + 1] + ((ring[2 * j + 1] - ring[2 * i + 1]) * t) / k]);
      }
      return !kept.some((q) => keyOf(q) !== street && q.k <= 3 && !q.u && !q.b && pts.some(([x, y]) => { for (let j = 0; j + 3 < q.p.length; j += 2) if (closestOnSegment(x, y, ...q.p.slice(j, j + 4))[2] < q.w / 2 + 0.6) return true; return false; }));
    };
    /**
     * The nearest spot to (x, y) where the footprint fits: back from the street (out, up to `push` m, clear of the houses)
     * and along it (ux, uy, up to `slide` m either way, by half metres); or null. `behind`: off the pavement, clear of
     * the houses and walls wherever it is.
     */
    // (room, a 现实表 fixture row's street at the spot, M of lineOn: first where it leaves 0.6 m of pavement on its house
    // side or its kerb side, toward the kerb too (d down to -1 m); else as before, logged. 园林路's and an unnamed lane's
    // tall lamps stood mid-pavement with 0.5 m either side, fixtures-block-pavements, B156 r8.)
    const ROOM_BESIDE = 0.6;
    let roomFallbacks = 0;
    const leavesRoom = (ring, out, M) => {
      const lat = [0, 2, 4, 6].map((k) => (ring[k] - M.x) * out[0] + (ring[k + 1] - M.y) * out[1]), inner = Math.min(...lat), outer = Math.max(...lat);
      if (inner - M.half >= ROOM_BESIDE - 1e-6) return true;
      if (M.reach - outer < ROOM_BESIDE - 1e-6) return false;
      const shifted = ring.map((v, k) => v + out[k % 2] * ROOM_BESIDE);
      return !solid.hits([shifted], 0) && !onBuilding(shifted);
    };
    const placeFree = (x, y, face, foot, out, ux, uy, street, push = 1.5, slide = 6, behind = false, room = null) => {
      if (room && !behind) {
        // (Within 3 m along: 落瓜桥下塘 西36's cabinet went 5.5 m for its room and the check found none, gen 1.)
        for (let s = 0; s <= Math.min(slide, 3) + 1e-6; s += 0.5) {
          for (const sg of s ? [s, -s] : [0]) {
            for (let d = -1; d <= push + 1e-6; d += 0.1) {
              const px = x + ux * sg + out[0] * d, py = y + uy * sg + out[1] * d, ring = ringOf(px, py, face, foot);
              if (fits(ring, street) && (Math.abs(d) < 1e-6 || !solid.hits([ring], 0)) && leavesRoom(ring, out, room)) return [px, py];
            }
          }
        }
        roomFallbacks++;
      }
      for (let s = 0; s <= slide + 1e-6; s += 0.5) {
        for (const sg of s ? [s, -s] : [0]) {
          for (let d = 0; d <= push + 1e-6; d += 0.1) {
            const px = x + ux * sg + out[0] * d, py = y + uy * sg + out[1] * d, ring = ringOf(px, py, face, foot);
            if (fits(ring, street) && (behind ? !onBuilding(ring) && !crossesWalls(ring) : d === 0 || !solid.hits([ring], 0))) return [px, py];
          }
        }
      }
      return null;
    };
    const KIND = { art: 0, hoard: 1, ad: 2, stall: 3, banner: 4, railwall: 5, archway: 6, balustrade: 7, wallart: 8, cases: 9, gantry: 10, pennants: 11, corridor: 12, signArm: 13, lowwall: 14, booth: 15, mesh: 17, loader: 18, ivy: 19, doorHood: 20,
      // (B3 fifth re-sweep) tall lamps, a shed's asbestos roof, rubble, a tarped table, what hangs on a house front.
      mastLamp: 21, sheetRoof: 22, rubble: 23, tarpTable: 24, wallBits: 25, poleKit: 27 };
    // [amenity kind, spacing (0: one)]
    const FIX = {
      cones: [35, 1.4], posts: [36, 1.2], balls: [37, 1.6], bollards: [38, 1.5], water: [42, 1.6], crowd: [43, 2.1],
      mirror: [39, 0], mast: [40, 0], psign: [41, 0], canopy: [44, 0], poster: [9, 0], cabinet: [19, 0],
      // (B116) the first ten cells again.
      aboard: [45, 0], umbrella: [46, 0], umbrellas: [46, 3.2], flags: [47, 0], tubs: [48, 6], polePoster: [49, 0], chevron: [50, 0],
      kiosk: [51, 0], barrel: [52, 0], boom: [53, 0], notice: [54, 0], blocks: [55, 4], rack: [56, 0], blueBins: [57, 0],
      stoneTable: [58, 0], foodCart: [59, 0], triangle: [60, 0], sign: [23, 0], dock: [25, 0],
      // (Sweep-plan 第 7 步: the 现实表's 消防栓, 指路牌 and 路灯 rows.)
      hydrant: [18, 0], guide: [21, 0], tallLamp: [27, 0],
      // (B127) brown timber planter boxes (G15's 带城桥路 kind) one after another, a shrub in each: 桃花坞大街.
      woodBoxes: [32, 3.0],
      // (B118: the red-and-white and black-and-white posts, n 1 and 2, had no entry here and were never put down.)
      posts2: [38, 1.5],
      // (B128) the low kerb railing, 2 m panels with a metre's gap between for people and bikes (r12 全景 2019-04): 园林路.
      kerbRail: [61, 3.0],
      // (B132) the white pedestrian railing along a kerb (大营弄) and the dark green steel one (桃花桥路), 2 m panels.
      whiteRail: [62, 2.1], greenRail: [63, 2.1],
      // (B3 third re-sweep) the black 仿古 lamp with a square lantern, the moat walk's garden lamp (B71): 廖家巷 by the
      // compound's grass (全景 2017-05 #3, 2019-04 #4).
      gardenLamp: [15, 0],
    };
    const CAR = { truck: 3, van: 4, container: 5, lorry: 6, crane: 7 };
    const tally = {}, scape = street, gaveWay = [];
    // The 现实表 rows' trees, hedges and low walls (B3 11-07): one in each 树, 绿篱 or 矮墙 row that has none of its own by
    // then (opts.row), as frontage-check looks for them: a camphor 2.5 m in from the pavement's back at the row's middle,
    // a hedge or a low wall along the row just behind it.
    for (const row of frontageRows) {
      const { r, road, axis, side, realPoint } = row, t0 = +r.x从, t1 = +r.x到, tm = (t0 + t1) / 2;
      if (r.类 === '树') SWEEP_FINDS.push(['tree', road, realPoint(axis, side, tm), null, { at: 'back', off: 2.5, n: 14, row }]);
      if (r.类 === '绿篱') SWEEP_FINDS.push(['hedge', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: 0.3, row }]);
      // (A row the compact map squeezes under 1.8 m gets a wall that long, the shortest run a wall is put down in.)
      // (Its colour and height as the 说明 has them, B152: a temple's yellow wall (城隍庙 on 无名5, 报恩寺 on 人民路) in
      // the temple yellow, 狮子林's 5 m white wall 5 m high; else white, 1.3 m.)
      if (r.类 === '矮墙') {
        const hm = /约\s*(\d+(?:\.\d+)?)\s*m\s*高|高约\s*(\d+(?:\.\d+)?)\s*m/.exec(r.说明), hv = hm ? +(hm[1] ?? hm[2]) : 0;
        const yellow = /黄(粉)?墙|黄色.{0,2}墙/.test(r.说明);
        SWEEP_FINDS.push(['lowwall', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: row.u1 - row.u0 < 1.8 ? 0 : 0.6, row, ...(row.u1 - row.u0 < 1.8 ? { len: 1.8 } : {}), ...(hv >= 1.5 && hv <= 5.5 ? { h: hv } : {}), ...(yellow ? { n: 1 } : {}) }]);
      }
      // (A 楼 row walled at the pavement with its house 2 m or more behind: the wall, as high as the 说明 has it, else
      // 2.2 m; frontage-check looks for it. 乔司空巷's block wall, D5 spot-check 11-10.)
      if (r.类 === '楼' && r.沿街 === '围墙' && row.back >= 2) {
        const hm = /(\d+(?:\.\d+)?)\s*m高/.exec(r.说明);
        SWEEP_FINDS.push(['lowwall', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: 0.3, row: { ...row, back: row.back - 0.5 }, h: hm ? Math.min(3.5, +hm[1]) : 2.2 }]);
      }
      // (B3 现实表 11-08, sweep-plan 第 5 步: a white wall with lattice windows, a plain hoarding (blue where the 说明 says
      // so, else green), along the row at the pavement's back.)
      if (r.类 === '漏窗墙') SWEEP_FINDS.push(['wall', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: 0.3, row }]);
      // (A garden wall with a moon gate in its middle, as frontage-check looks for one: 骆驼桥浜 14, 狮林寺巷 22 and 传芳巷 15
      // had no way from the table into the game, B148.)
      if (r.类 === '月洞门墙') SWEEP_FINDS.push(['moon', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: 0.3, row }]);
      if (r.类 === '围挡') SWEEP_FINDS.push(['hoard', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: 0.3, n: /蓝/.test(r.说明) && !/绿/.test(r.说明) ? 1 : 0, row }]);
    }
    // The tables' fixture rows (sweep-plan 第 7 步): each its thing at the kerb on its side, as a hand-written find would
    // be (FIXTURE_FINDS); a bus stop the game lays out itself (frontage-check looks for it).
    for (const { r, road, axis, side, realPoint } of frontageFixtures) {
      const spec = FRONTAGE_FIXTURE_FINDS[r.类];
      if (!spec) continue;
      const [what, o] = spec, t = (+r.x从 + +r.x到) / 2;
      const p1 = o.len ? realPoint(axis, side, t + o.len) : null;
      SWEEP_FINDS.push([what, road, realPoint(axis, side, t), p1, { at: 'kerb', fixture: r.line, ...o }]);
    }
    /** Whether a 现实表 row has its tree, hedge or low wall already (frontage-check's look-up). */
    const rowHas = (row, what) => {
      const { F, u0, u1 } = row, w1 = (row.back ?? 6) + 6, TOL = 1.5;
      const inBand = (x, y) => { const [u, w] = F.uw(x, y); return u >= u0 - TOL && u <= u1 + TOL && w - F.w0 >= -3 && w - F.w0 <= w1; };
      const segHits = (x0, y0, x1, y1) => [0, 0.25, 0.5, 0.75, 1].some((k) => inBand(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k));
      // (Along half the row at least, as frontage-check wants: rowCover. B3 spot-check 11-10.)
      const enough = (segs) => u1 - u0 < 2 ? segs.some((g) => segHits(...g)) : rowCover(F, u0 - TOL, u1 + TOL, segs, w1) * (u1 - u0 + 2 * TOL) >= 0.5 * (u1 - u0);
      if (what === 'lowwall' || what === 'hoard') {
        const kinds = what === 'lowwall' ? [KIND.lowwall] : [KIND.hoard, KIND.art, KIND.mesh];
        const segs = [];
        for (let i = 0; i + 6 < finds.length; i += FIND_STRIDE) if (kinds.includes(finds[i + 4])) segs.push(finds.slice(i, i + 4));
        // (A building site's fence counts as hoarding too.)
        if (what === 'hoard') for (let i = 0; i + 6 < (sites?.length ?? 0); i += 7) segs.push(sites.slice(i, i + 4));
        return enough(segs);
      }
      if (what === 'wall') return enough(gardenWalls.flatMap((q) => { const out = []; for (let i = 0; i + 3 < q.length; i += 2) out.push(q.slice(i, i + 4)); return out; }));
      if (what === 'moon') { for (let i = 0; i + 5 < gardenGates.length; i += 6) if (gardenGates[i + 3] < 3.2 && inBand(gardenGates[i], gardenGates[i + 1])) return true; return false; }
      let n = 0;
      for (let i = 0; i + 3 < scape.trees.length; i += TREE_STRIDE) {
        const k = scape.trees[i + 3], shrub = k === TREE.SHRUB;
        // (Not a willow: 桃花坞大街's go after the finds, below.)
        if (what === 'hedge' ? !shrub : shrub || k === TREE.POT || k === TREE.PLANTER || k === TREE.WILLOW) continue;
        if (inBand(scape.trees[i], scape.trees[i + 1])) n++;
      }
      return what === 'hedge' ? n >= 3 : n > 0;
    };
    lap('SWEEP_FINDS 扫街补件');
    for (const [what, street, p0, p1, opts = {}] of SWEEP_FINDS) {
      if (opts.row && rowHas(opts.row, what)) { tally[`${what} 表里那行已有`] = (tally[`${what} 表里那行已有`] ?? 0) + 1; if (process.env.FRONTAGE_DEBUG?.split(',').includes(`${street}:${opts.row.r.line}`)) log(`[mini] ${street}:${opts.row.r.line} ${what} 已有`); continue; }
      const at = opts.at ?? (what in CAR ? 'road' : 'back');
      const L0 = lineOn(street, p0, p1, at, opts.off ?? 0, opts.len, opts.fixture != null || !!opts.row);
      if (!L0) { log(`[mini] 扫街补的街头元素：没有${street}`); continue; }
      // (A 现实表 row's wall, hedge or hoarding along the row's own frame, its street's main line: lineOn takes the nearest
      // line of the name, 廖家巷's old lane by the new road, sweep-plan 第 5 步.)
      if (opts.row && p1 && opts.row.F.w0) {
        const { F, u0: ru0, u1: ru1 } = opts.row, back = F.w0 - 0.4 + (opts.off ?? 0);
        const [c0, c1] = opts.len ? [(ru0 + ru1) / 2 - opts.len / 2, (ru0 + ru1) / 2 + opts.len / 2] : [ru0, ru1];
        L0.a = F.at(c0, back); L0.b = F.at(c1, back);
      }
      // (A 现实表 fixture row whose place the compact map squeezes onto a crossing street's carriageway, which keeps its
      // full width while the block shrinks: along this street, half a metre at a time either way up to 20 m, to the
      // nearest spot clear of it, as frontage-check measures it. 东花桥巷 南365's cabinet and 菉葭巷 南416's booth, a few
      // metres off 临顿路, had stood on 临顿路's lanes and were left out, E4.)
      if (opts.fixture != null) {
        // (And a piece of its own street wider than the piece it stands by: where the street steps out at a joint — the
        // ends of 西北街's main road and service road, r3 — the junction's fill fills the step, as far as the wider piece's
        // kerb and 0.3 m more.)
        const dTo = (q, x, y) => { let d = Infinity; for (let j = 0; j + 3 < q.p.length; j += 2) d = Math.min(d, closestOnSegment(x, y, ...q.p.slice(j, j + 4))[2]); return d; };
        const own = kept.filter((q) => !q.u && q.k <= 3 && keyOf(q) === street).map((q) => [q, dTo(q, ...L0.a)]).sort((p, q) => p[1] - q[1])[0]?.[0];
        const steps = own ? kept.filter((q) => q !== own && !q.u && !q.b && q.k <= 3 && keyOf(q) === street && q.w > own.w + 0.5) : [];
        const onCross = (x, y, pad = 0.6) => kept.some((q) => !q.u && q.k <= 3 && keyOf(q) !== street && unflat(q.p).some((pt, i, P) => i + 1 < P.length && closestOnSegment(x, y, ...pt, ...P[i + 1])[2] < q.w / 2 + pad))
          || steps.some((q) => dTo(q, x, y) < q.w / 2 + 0.3);
        // (Only one right out on the other street's carriageway: one by a lane's mouth the placing below sees to.)
        if (onCross(...L0.a, 0) || onCross(...L0.b, 0)) for (let d = 0.5; d <= 20; d += 0.5) {
          const sg = [1, -1].find((s) => [L0.a, L0.b].every(([x, y]) => !onCross(x + L0.M.ux * d * s, y + L0.M.uy * d * s)));
          if (sg) { L0.alt = { a: [L0.a[0] + L0.M.ux * d * sg, L0.a[1] + L0.M.uy * d * sg], b: [L0.b[0] + L0.M.ux * d * sg, L0.b[1] + L0.M.uy * d * sg] }; break; }
        }
      }
      // (A 现实表 booth whose two ends the compact map puts on one point — its place past the end of its street on the
      // compact map, both ends taken to the street's end: 无名34 东21 at (136,574) out on the 无名 lane, 干将东路 北28 at
      // (-46.7,-202.7) on 人民路's corner — came out 0 m long, neither built nor slid nor logged: rebuilt along its street
      // at its length, its whole 1.6 m-deep footprint off every carriageway and the junctions' fill (fits), half a metre
      // at a time up to 6 m either way, frontage-check's reach, and up to 2 m further back; else left out and logged, B157.)
      if (opts.fixture != null && what === 'booth' && opts.len && Math.hypot(L0.b[0] - L0.a[0], L0.b[1] - L0.a[1]) < 0.5 * opts.len) {
        const M = L0.M, len = opts.len, c0 = L0.a, sd = ((c0[0] - M.x) * -M.uy + (c0[1] - M.y) * M.ux) < 0 ? -1 : 1, out = [-M.uy * sd, M.ux * sd];
        let got = null;
        for (let d = 0; d <= 6 + 1e-6 && !got; d += 0.5) for (const sg of d ? [1, -1] : [1]) for (const o of [0, 0.5, 1, 1.5, 2]) {
          if (got) break;
          const cx = c0[0] + M.ux * d * sg + out[0] * o, cy = c0[1] + M.uy * d * sg + out[1] * o;
          const a2 = [cx - (M.ux * len) / 2, cy - (M.uy * len) / 2], b2 = [cx + (M.ux * len) / 2, cy + (M.uy * len) / 2];
          if (fits([...a2, ...b2, b2[0] + out[0] * 1.6, b2[1] + out[1] * 1.6, a2[0] + out[0] * 1.6, a2[1] + out[1] * 1.6], street)) got = { a2, b2, d: d * sg, o };
        }
        if (got) {
          let { a2, b2 } = got;
          if (((M.x - a2[0]) * (b2[1] - a2[1]) - (M.y - a2[1]) * (b2[0] - a2[0])) < 0) [a2, b2] = [b2, a2];
          L0.a = a2; L0.b = b2; L0.alt = null;
          tally['现实表岗亭两头落一点、顺街重摆'] = (tally['现实表岗亭两头落一点、顺街重摆'] ?? 0) + 1;
          log(`[mini] 现实表 ${street} 第 ${opts.fixture} 行 booth 两头落在一点 ${c0.map(r1)}，顺街挪 ${got.d} m、往里 ${got.o} m 摆成 ${len} m (B157)`);
        } else {
          log(`[mini] 现实表 ${street} 第 ${opts.fixture} 行 booth 两头落在一点 ${c0.map(r1)}，前后 6 m、往里 2 m 都放不下，不放 (B157)`);
          continue;
        }
      }
      // (Taken where it can't be put at its own place: a one-off by placeFree's 6 m slide, a run by what openings leaves.)
      const useAlt = () => { if (!L0.alt) return false; for (const k of ['a', 'b']) { L0[k][0] = L0.alt[k][0]; L0[k][1] = L0.alt[k][1]; } L0.alt = null; tally['现实表设施挪出横街'] = (tally['现实表设施挪出横街'] ?? 0) + 1; return true; };
      const { a, b, M } = L0, len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / (len || 1), uy = (b[1] - a[1]) / (len || 1);
      if (what === 'signArm') {
        // (B3 re-sweep) A direction sign on an arm: its pole on the kerb of the side the point is on, the arm reaching
        // opts.n metres out across the street (square to it), 5.6 m up.
        // (opts.at 'free': its pole where given, off the kerb on a corner's open ground, B3 桃花坞大街 second road re-sweep.)
        let K = lineOn(street, p0, null, opts.at ?? 'kerb', 0, undefined, opts.fixture != null);
        // (On a pavement too narrow to leave 0.6 m behind its 0.5 m foot at the usual 0.75 m in, nearer the kerb, down to
        // 0.5 m in (a table's row comes with at 'kerb', so not only the hand-placed ones): 临顿路 东548's signal mast at 悬桥巷's corner left 0.5 m, R52's fixtures-block-pavements, E4.)
        if ((opts.at ?? 'kerb') === 'kerb' && K.M.reach - K.M.half - 1.0 < 0.6) K = lineOn(street, p0, null, 'kerb', Math.max(-0.25, K.M.reach - K.M.half - 1.6), undefined, opts.fixture != null);
        // (A signal mast at a corner: out of the corner's curve, where the pavement narrows to a strip along the kerb,
        // along its street half a metre at a time up to 6 m, to where a crossing street's carriageway is a pavement's
        // width and a metre off; 临顿路 东548 at 悬桥巷's mouth stood on a 1.5 m strip and left 0.5 m, R52's
        // fixtures-block-pavements, E4.)
        if (opts.fixture != null && opts.at === 'kerb' && opts.n === 1) {
          const pw = Math.max(1.5, K.M.reach - K.M.half), [kx, ky] = K.a;
          const cross = kept.filter((q) => !q.u && q.k <= 3 && keyOf(q) !== street && (() => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i + 1 < q.p.length; i += 2) { x0 = Math.min(x0, q.p[i]); x1 = Math.max(x1, q.p[i]); y0 = Math.min(y0, q.p[i + 1]); y1 = Math.max(y1, q.p[i + 1]); } return kx > x0 - 30 && kx < x1 + 30 && ky > y0 - 30 && ky < y1 + 30; })());
          // (Off the cross street's centre by the wider of the two half widths, as junctionFills.ts reaches along each arm
          // the widest street's half width and pavement: 干将东路's masts at 五卅路, 公园路 and 官太尉桥 had moved only 4.5 m
          // past their kerbs, by 五卅路's 3 m half width, and stood on the fill, R67.)
          const inCorner = (x, y) => cross.some((q) => unflat(q.p).some((pt, i, P) => i + 1 < P.length && closestOnSegment(x, y, ...pt, ...P[i + 1])[2] < Math.max(q.w / 2, K.M.half) + pw + 1));
          let movedOut = !inCorner(kx, ky);
          if (!movedOut) for (let d = 0.5; d <= 6; d += 0.5) {
            const sg = [1, -1].find((s) => !inCorner(kx + K.M.ux * d * s, ky + K.M.uy * d * s));
            if (!sg) continue;
            const sx = K.M.ux * d * sg, sy = K.M.uy * d * sg;
            K = { ...K, a: [kx + sx, ky + sy], M: { ...K.M, x: K.M.x + sx, y: K.M.y + sy } };
            tally['信号灯挪出路口转角'] = (tally['信号灯挪出路口转角'] ?? 0) + 1;
            movedOut = true;
            break;
          }
          // (No spot clear of every corner within 6 m — a street crossing both halves of a dual carriageway, the corners of
          // the two junctions meeting on the bridge between — and within 3 m of a crossing kerb: up to 12 m either way, to
          // where it stands furthest from the crossing carriageways' edges, off both junctions' fills, R67.)
          if (!movedOut) {
            const clear = (x, y) => Math.min(...cross.map((q) => { let d = Infinity; for (let i = 0; i + 3 < q.p.length; i += 2) d = Math.min(d, closestOnSegment(x, y, ...q.p.slice(i, i + 4))[2]); return d - q.w / 2; }));
            let best = { d: 0, c: clear(kx, ky) };
            // (Only one within 3 m of a crossing kerb, where a fill reaches; the rest stay as they were.)
            if (best.c < 3) for (let d = 0.5; d <= 12; d += 0.5) for (const sg of [1, -1]) { const c = clear(kx + K.M.ux * d * sg, ky + K.M.uy * d * sg); if (c > best.c + 0.25) best = { d: d * sg, c }; }
            if (best.d) {
              const sx = K.M.ux * best.d, sy = K.M.uy * best.d;
              K = { ...K, a: [kx + sx, ky + sy], M: { ...K.M, x: K.M.x + sx, y: K.M.y + sy } };
              tally['信号灯挪到两个路口转角之间'] = (tally['信号灯挪到两个路口转角之间'] ?? 0) + 1;
            }
          }
        }
        // (opts.n 1: a signal mast, its reach opts.reach: B3 桃花坞大街 road re-sweep.)
        const dx = K.M.x - K.a[0], dy = K.M.y - K.a[1], dl = Math.hypot(dx, dy) || 1, reach = opts.n === 1 ? opts.reach ?? 4 : opts.n === 3 ? 2.6 : opts.n ?? 6;
        const tip = [K.a[0] + (dx / dl) * reach, K.a[1] + (dy / dl) * reach];
        const spot = placeFree(K.a[0], K.a[1], 0, [-0.25, 0.25, -0.25, 0.25], [-dx / dl, -dy / dl], K.M.ux, K.M.uy, street);
        if (!spot) { tally['signArm 让路'] = (tally['signArm 让路'] ?? 0) + 1; gaveWay.push(`${street}signArm`); continue; }
        const shift = [spot[0] - K.a[0], spot[1] - K.a[1]];
        finds.push(r1(spot[0]), r1(spot[1]), r1(tip[0] + shift[0]), r1(tip[1] + shift[1]), KIND.signArm, opts.n === 1 || opts.n === 3 ? opts.n : 0, opts.h ?? 5.6);
      } else if (what === 'pole') {
        // (B3 桃花坞大街 road re-sweep 11-07) A concrete utility pole (B67's) where the panorama has one, at the kerb (or
        // opts.at) on the point's side; the overhead lines run between the poles of one opts.run in list order; opts.n what
        // it carries (FindKind.PoleKit: 1 an orange and white reflective sleeve, 2 a transformer).
        const K = lineOn(street, p0, null, opts.at ?? 'kerb', opts.off ?? 0, undefined, opts.fixture != null);
        // (Off another road's carriageway where the compact map puts a lane's mouth at its kerb: along the kerb a half
        // metre at a time either way, up to 6 m; 马医科's poles by 庆元坊's arm, D5 spot-check 11-10.)
        // (Its own street's wider piece at a step counts too, as for the fixtures above: E3 西北街 49's pole stood in the
        // round end of the main road's widened joint by the belt head, r3.)
        const dToK = (q, x, y) => { let d = Infinity; for (let j = 0; j + 3 < q.p.length; j += 2) d = Math.min(d, closestOnSegment(x, y, ...q.p.slice(j, j + 4))[2]); return d; };
        const ownK = kept.filter((q) => !q.u && q.k <= 3 && keyOf(q) === street).map((q) => [q, dToK(q, ...K.a)]).sort((p, q) => p[1] - q[1])[0]?.[0];
        const stepsK = ownK ? kept.filter((q) => q !== ownK && !q.u && !q.b && q.k <= 3 && keyOf(q) === street && q.w > ownK.w + 0.5) : [];
        const onCarriage = (x, y) => kept.some((q) => !q.u && q.k <= 3 && keyOf(q) !== street && unflat(q.p).some((pt, i, P) => i + 1 < P.length && closestOnSegment(x, y, ...pt, ...P[i + 1])[2] < q.w / 2 + 0.6))
          || stepsK.some((q) => dToK(q, x, y) < q.w / 2 + 0.3);
        // (And off every carriageway and the junctions' fill as the game draws it: 潘儒巷 北300's pole stood on a w6 lane's
        // T fill (153,739), 悬桥巷's on the fill where #83 became a lane (462,324), 新春巷 东-71's in 永定寺弄's carriageway the
        // compact map squeezed 3.9 m off (-342,-53), r9. First along the kerb, then back toward the houses too; with nowhere,
        // left out and logged, for the check to report.)
        const offAll = (x, y) => !onCarriage(x, y) && !onFillAt(x, y) && !onCarriageway([x - 0.15, y - 0.15, x + 0.15, y - 0.15, x + 0.15, y + 0.15, x - 0.15, y + 0.15]);
        if (!offAll(...K.a)) {
          const bx = K.a[0] - K.M.x, by = K.a[1] - K.M.y, bl = Math.hypot(bx, by) || 1, ox = bx / bl, oy = by / bl;
          let sp = null;
          for (const back of [0, 0.5, 1, 1.5]) {
            for (let d = 0; d <= 6 && !sp; d += 0.5) sp = [1, -1].map((sg) => [K.a[0] + K.M.ux * d * sg + ox * back, K.a[1] + K.M.uy * d * sg + oy * back]).find((pt) => offAll(...pt) && (!back || !solid.hits([[pt[0] - 0.15, pt[1] - 0.15, pt[0] + 0.15, pt[1] - 0.15, pt[0] + 0.15, pt[1] + 0.15, pt[0] - 0.15, pt[1] + 0.15]], 0))) ?? null;
            if (sp) break;
          }
          // (Nowhere within 6 m: the nearest spot further along, up to 12 m, rather than none — the pole is in the panorama.
          // The compact map squeezes 新春巷's kerb at 永定寺弄 to 0.06–0.26 m for 12 real metres; the pole stands at the first
          // spot past it, outside the check's window (C6-新春巷 57, C6-新春巷-路面 8 in known-spots), r10 diag C 1b.)
          for (const back of [0, 0.5, 1, 1.5]) {
            if (sp) break;
            for (let d = 6.5; d <= 12 && !sp; d += 0.5) sp = [1, -1].map((sg) => [K.a[0] + K.M.ux * d * sg + ox * back, K.a[1] + K.M.uy * d * sg + oy * back]).find((pt) => offAll(...pt) && (!back || !solid.hits([[pt[0] - 0.15, pt[1] - 0.15, pt[0] + 0.15, pt[1] - 0.15, pt[0] + 0.15, pt[1] + 0.15, pt[0] - 0.15, pt[1] + 0.15]], 0))) ?? null;
            if (sp) { R9.polesFar = (R9.polesFar ?? 0) + 1; log(`[mini] 电线杆 ${street}${opts.fixture != null ? ` 第 ${opts.fixture} 行` : ''} 6 m 内放不下，挪到最近处：${K.a.map(r1)} → ${sp.map(r1)}`); }
          }
          if (!sp) { R9.polesOff++; log(`[mini] 电线杆 ${street}${opts.fixture != null ? ` 第 ${opts.fixture} 行` : ''} 压车行道或路口补底、挪不开，不放：${K.a.map(r1)}`); tally['pole 让路'] = (tally['pole 让路'] ?? 0) + 1; continue; }
          if (Math.hypot(sp[0] - K.a[0], sp[1] - K.a[1]) > 0.01) R9.polesMoved = (R9.polesMoved ?? 0) + 1;
          K.a = sp;
        }
        poles.push(r1(K.a[0]), r1(K.a[1]), Math.round(Math.atan2(K.M.uy, K.M.ux) * 1000) / 1000, opts.run ?? 900);
        if (opts.n) finds.push(r1(K.a[0]), r1(K.a[1]), r1(K.a[0] + K.M.ux * 0.5), r1(K.a[1] + K.M.uy * 0.5), KIND.poleKit, opts.n, 0);
        tally.pole = (tally.pole ?? 0) + 1;
      } else if (what === 'bikes') {
        // A bicycle or two leant at a door, square to the line (B3 桃花坞大街 #2 looking 78°).
        const fs = (M.x - a[0]) * -uy + (M.y - a[1]) * ux < 0 ? -1 : 1, face = Math.atan2(-ux * fs, uy * fs);
        scape.vehicles.push(r1(a[0]), r1(a[1]), Math.round(face * 1000) / 1000, VEHICLE.BIKE, 2);
      } else if (what === 'mastLamp') {
        // (B3 fifth re-sweep) A tall lamp at the point (kerb by default), its heads turned to the street: a→b along it with
        // the street on the right, 1 m.
        const K = lineOn(street, p0, null, opts.at ?? 'kerb', opts.off ?? 0);
        const tx = K.M.x - K.a[0], ty = K.M.y - K.a[1], tl = Math.hypot(tx, ty) || 1, dx = -ty / tl, dy = tx / tl;
        const spot = placeFree(K.a[0], K.a[1], 0, [-0.45, 0.45, -0.45, 0.45], [-tx / tl, -ty / tl], K.M.ux, K.M.uy, street);
        if (!spot) { tally['mastLamp 让路'] = (tally['mastLamp 让路'] ?? 0) + 1; gaveWay.push(`${street}mastLamp`); continue; }
        finds.push(r1(spot[0]), r1(spot[1]), r1(spot[0] + dx), r1(spot[1] + dy), KIND.mastLamp, opts.n ?? 0, opts.h ?? 0);
      } else if (what === 'sheetRoof') {
        // (B3 fifth re-sweep) A corrugated asbestos roof over the shed nearest the point (a bare-brick one first): over its
        // whole footprint from its wall nearest the street, at its height.
        const [px, py] = warp(...p0);
        let best = null;
        for (const q of outBuildings) {
          if (q.gone || q.h > 4) continue;
          const [cx, cy] = ringCentre(q.p), d = Math.hypot(cx - px, cy - py) - (q.bk ? 3 : 0);
          if (d < 10 && (!best || d < best.d)) best = { q, d };
        }
        if (!best) { tally['sheetRoof 没有棚'] = (tally['sheetRoof 没有棚'] ?? 0) + 1; continue; }
        const P = signedArea(unflat(best.q.p)) > 0 ? unflat(best.q.p) : unflat(best.q.p).reverse();
        let edge = null;
        for (let k = 0; k < P.length; k++) {
          const [ax, ay] = P[k], [bx, by] = P[(k + 1) % P.length], d = Math.hypot((ax + bx) / 2 - M.x, (ay + by) / 2 - M.y);
          if (Math.hypot(bx - ax, by - ay) > 1.5 && (!edge || d < edge.d)) edge = { ax, ay, bx, by, d };
        }
        const L = Math.hypot(edge.bx - edge.ax, edge.by - edge.ay), nx = (edge.by - edge.ay) / L, ny = -(edge.bx - edge.ax) / L;
        const depth = Math.max(...P.map(([x, y]) => -((x - edge.ax) * nx + (y - edge.ay) * ny)));
        // (Its flat roof's parapet would stand through it: none, b.sr.)
        best.q.fl = 1;
        best.q.sr = 1;
        finds.push(...[edge.ax, edge.ay, edge.bx, edge.by].map(r1), KIND.sheetRoof, Math.round(depth * 10), r1(best.q.h + 0.05));
      } else if (what === 'moon') {
        // (B3 re-sweep) A garden's whitewashed wall with a moon gate (月洞门) in its middle: the two runs either side of a
        // 2.6 m opening, and the gate (gardenWalls.ts draws an opening this narrow as a moon gate).
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, half = 1.3;
        for (const [pa, pb] of openings(street, a, [mx - ux * half, my - uy * half])) gardenWalls.push([...pa, ...pb].map(r1));
        for (const [pa, pb] of openings(street, [mx + ux * half, my + uy * half], b)) gardenWalls.push([...pa, ...pb].map(r1));
        gardenGates.push(r1(mx), r1(my), Math.round(Math.atan2(uy, ux) * 1000) / 1000, 2.6, 0, 0);
        clearAlong(a, b, 1.5, true);
      } else if (what === 'hedge') {
        // (B3 re-sweep) A clipped hedge along the line: shrubs close together.
        // (Three at least, as frontage-check wants of a 绿篱 row, where the compact map squeezes it to a metre: 大井巷, D5.
        // None on a carriageway: a row squeezed into a junction reached across the lane there, 乔司空巷 and 大成坊.)
        const n = Math.max(2, Math.round(len / 0.9));
        for (let k = 0; k <= n; k++) {
          let x = a[0] + ux * len * k / n, y = a[1] + uy * len * k / n;
          const onRoad = (px, py) => [...fronts.near(px, py, 0)].some((sg) => closestOnSegment(px, py, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.r.w / 2 + 0.3);
          // (A shrub on a carriageway steps off it, straight away from the road's line to 0.5 m past its edge, before it
          // is left out: 无名34 北8's 2.4 m at the bend where the lane turns north kept none, B152.)
          if (onRoad(x, y)) {
            const sg = [...fronts.near(x, y, 0)].find((g) => closestOnSegment(x, y, g.ax, g.ay, g.bx, g.by)[2] < g.r.w / 2 + 0.3);
            const [cx, cy, d] = closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by);
            const sl = Math.hypot(sg.bx - sg.ax, sg.by - sg.ay) || 1;
            const [dx, dy] = d > 0.05 ? [(x - cx) / d, (y - cy) / d] : [(sg.by - sg.ay) / sl, -(sg.bx - sg.ax) / sl];
            for (const side of d > 0.05 ? [1] : [1, -1]) {
              const q = [cx + side * dx * (sg.r.w / 2 + 0.8), cy + side * dy * (sg.r.w / 2 + 0.8)];
              if (!onRoad(...q)) { [x, y] = q; break; }
            }
          }
          // (Still on a carriageway — stepped off one road onto the other at a bend, 无名34 北8 where the lane turns north
          // (all four shrubs, R6) — it goes back from the street along the row's frame, half a metre at a time up to 4 m.)
          if (onRoad(x, y) && opts.row?.F) {
            const F = opts.row.F, [x0, y0] = F.at(0, 0), [x1, y1] = F.at(0, 1), ix = x1 - x0, iy = y1 - y0;
            for (let d = 0.5; d <= 4 + 1e-6; d += 0.5) if (!onRoad(x + ix * d, y + iy * d)) { x += ix * d; y += iy * d; hedgeBack++; break; }
          }
          if (process.env.FRONTAGE_DEBUG?.split(',').includes(`${street}:${opts.row?.r.line}`)) log(`[mini] ${street}:${opts.row.r.line} 绿篱 ${[x, y].map(r1)}${onRoad(x, y) ? ' 在车行道上，不种' : ''}`);
          if (onRoad(x, y)) continue;
          scape.trees.push(r1(x), r1(y), 0.75, TREE.SHRUB);
        }
      } else if (what === 'clearWillows') {
        // (B3 桃花坞大街 road re-sweep) No weeping willow within opts.n metres of the line: the canal's willows the map lines
        // its banks with show along 桃花坞大街, whose panoramas have none.
        const pad = opts.n ?? 20;
        for (let i = scape.trees.length - TREE_STRIDE; i >= 0; i -= TREE_STRIDE) if (scape.trees[i + 3] === TREE.WILLOW && closestOnSegment(scape.trees[i], scape.trees[i + 1], a[0], a[1], b[0], b[1])[2] < pad) scape.trees.splice(i, TREE_STRIDE);
      } else if (what === 'clearTrees') {
        // (B3 second re-sweep) No tree within opts.n metres of the line a→b: 桃坞桥's banks have camphors on granite, not
        // the willows the canal banks get.
        const pad = opts.n ?? 10;
        for (let i = scape.trees.length - 4; i >= 0; i -= 4) if (closestOnSegment(scape.trees[i], scape.trees[i + 1], a[0], a[1], b[0], b[1])[2] < pad) scape.trees.splice(i, 4);
      } else if (what === 'tree') {
        // (B3 re-sweep) A big camphor where it stands; opts.n its size in tenths.
        // (B3 third re-sweep) opts.sp another kind: 'ginkgo', 'meta' a dawn redwood (水杉).
        // (Not on a carriageway: a lane moved off a 现实表's first row may run where one stood, sweep-plan 第 5 步.)
        const onRoad = (x, y) => [...fronts.near(x, y, 0)].some((sg) => closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.r.w / 2 + 0.6);
        let spot = onRoad(a[0], a[1]) ? null : a;
        // (A 现实表 row's tree: elsewhere along its row, or further back, before giving way — 北局's south corner, where its
        // middle falls on 邵磨针巷 once that street's pavement trees went by its 路面表, R65.)
        if (!spot && opts.row?.F?.w0) {
          const { F, u0: ru0, u1: ru1 } = opts.row;
          for (const f of [0.25, 0.75, 0.1, 0.9]) for (const dw of [0, 1.5, 3]) { const q = F.at(ru0 + (ru1 - ru0) * f, F.w0 - 0.4 + (opts.off ?? 0) + dw); if (!spot && !onRoad(q[0], q[1])) spot = q; }
        }
        if (!spot) { tally['tree 让路'] = (tally['tree 让路'] ?? 0) + 1; gaveWay.push(`${street}tree`); continue; }
        scape.trees.push(r1(spot[0]), r1(spot[1]), (opts.n ?? 12) / 10, { ginkgo: TREE.GINKGO, meta: TREE.METASEQUOIA }[opts.sp] ?? TREE.CAMPHOR);
      } else if (what === 'parked') {
        // (B3 桃花坞大街 road re-sweep) Cars parked nose to tail along the kerb in the bays, 5.4 m apart (2022-09 #8, #12).
        const n = Math.max(1, Math.floor(len / 5.4) + 1);
        for (let k = 0; k < n; k++) {
          const hsh = hash01(Math.round(a[0] * 7 + k * 13));
          scape.vehicles.push(r1(a[0] + ux * 5.4 * k), r1(a[1] + uy * 5.4 * k), Math.round((Math.atan2(uy, ux) + (hsh < 0.5 ? Math.PI : 0)) * 1000) / 1000, VEHICLE.CAR, Math.floor(hsh * 8));
        }
      } else if (what === 'ebikes' || what === 'cars') {
        // (B3 re-sweep) Parked side by side square to the line, noses away from the street: e-bikes 0.8 m apart, cars 2.6.
        const step = what === 'cars' ? 2.6 : 0.8, n = Math.max(1, Math.floor(len / step) + 1);
        const fs = (M.x - a[0]) * -uy + (M.y - a[1]) * ux < 0 ? -1 : 1, face = Math.atan2(-ux * fs, uy * fs);
        for (let k = 0; k < n; k++) {
          const hsh = hash01(Math.round(a[0] * 7 + k * 13));
          scape.vehicles.push(r1(a[0] + ux * step * k), r1(a[1] + uy * step * k), Math.round((face + (hsh - 0.5) * 0.12) * 1000) / 1000, what === 'cars' ? VEHICLE.CAR : VEHICLE.EBIKE, Math.floor(hsh * 8));
        }
      } else if (what in KIND) {
        if (what === 'stall') {
          // Stalls of 2.6 m with a metre between, each built out toward the street from the line (its trestles 1.1 m,
          // the stool 0.6 more, the crates 0.9 m past its end), set back from the line as far as 1.5 m to keep it
          // whole off the carriageway, or left out (B118: 新春巷's reached into the 4 m lane).
          const sx = uy, sy = -ux;
          for (let s = 0; s + 2.6 <= len + 0.01; s += 3.6) {
            let put = null;
            for (let d = 0; d <= 1.5 + 1e-6 && !put; d += 0.1) {
              const p0 = [a[0] + ux * s - sx * d, a[1] + uy * s - sy * d], p1 = [p0[0] + ux * 2.6, p0[1] + uy * 2.6];
              const ring = [p0[0] - ux * 0.2, p0[1] - uy * 0.2, p1[0] + ux * 0.9, p1[1] + uy * 0.9, p1[0] + ux * 0.9 + sx * 1.7, p1[1] + uy * 0.9 + sy * 1.7, p0[0] - ux * 0.2 + sx * 1.7, p0[1] - uy * 0.2 + sy * 1.7];
              if (fits(ring, street)) put = [p0, p1];
            }
            if (!put) { tally['stall 让路'] = (tally['stall 让路'] ?? 0) + 1; gaveWay.push(`${street}stall`); continue; }
            finds.push(...[...put[0], ...put[1]].map(r1), KIND.stall, finds.length / FIND_STRIDE % 8, 0);
          }
          clearAlong(a, b, 2.5, false);
        } else if (what === 'ad' || what === 'banner' || what === 'archway' || what === 'wallart' || what === 'cases' || what === 'gantry' || what === 'wallBits') {
          // What hangs on a wall goes onto the nearest house front behind the line, a few cm proud of it (B116: at the
          // pavement's back they stood inside the houses or out in the open).
          let [pa, pb] = [a, b];
          if (what !== 'archway' && what !== 'gantry') {
            const shift = toWall(a, b, ux, uy), nx = -uy, ny = ux;
            if (shift !== null) { pa = [a[0] + nx * shift, a[1] + ny * shift]; pb = [b[0] + nx * shift, b[1] + ny * shift]; }
            // No wall behind it: an advert or a banner stands on posts of its own (a negative h), a painting or a case is left out.
            else if (what === 'wallart' || what === 'cases' || what === 'wallBits') { tally[`${what} 没有墙`] = (tally[`${what} 没有墙`] ?? 0) + 1; continue; }
          }
          const standing = what !== 'archway' && what !== 'gantry' && pa === a;
          finds.push(...[...pa, ...pb].map(r1), KIND[what], opts.n ?? 0, standing ? -(opts.h || 2) : opts.h ?? 0);
          if (what === 'archway') clearAlong(a, b, 3, true);
        } else {
          // (Runs on the ground open where another road crosses: 察院场北's lot lane off 人民路, B115.)
          // (opts.across: right across a road shut behind it, not cut where it crosses: 阊门西街's mouth, B3 桃花坞大街 second
          // road re-sweep.)
          // (A run put down by hand before the street had a 现实表 gives way at the table's lane mouths and junctions,
          // MOUTH_YARDS: 桃花桥路's two low walls of the first sweep ran across 西40's and 西50's mouths, which
          // frontage-check's 「口子被墙封住」 found, 11-11. Not a table row's own: see openings.)
          const own = opts.row ? rowMouths(street, opts.row) : null;
          let runs = opts.across ? [[a, b]] : openings(street, a, b, !!opts.row, !opts.row && (what === 'lowwall' || what === 'hoard'), false, own);
          if (!runs.length && useAlt()) runs = openings(street, a, b, !!opts.row, false, false, own);
          // (A table row's low wall on the kerb line where its own street's carriageway, bending, takes every sample — 包衙前
          // 北8, 1.87 m set 2.53 m off the middle line of a 4.5 m lane at its bend, r11 diag B: stepped back from the street
          // a quarter metre at a time, up to 1 m, clear of houses.)
          let wa = a, wb = b;
          if (!runs.length && opts.row && what === 'lowwall' && !opts.across) {
            const toStreet = (M.x - a[0]) * -uy + (M.y - a[1]) * ux, sx = toStreet < 0 ? -uy : uy, sy = toStreet < 0 ? ux : -ux;
            for (let d = 0.25; d <= 1 + 1e-6 && !runs.length; d += 0.25) {
              const a2 = [a[0] + sx * d, a[1] + sy * d], b2 = [b[0] + sx * d, b[1] + sy * d];
              const got = openings(street, a2, b2, true, false, false, own);
              if (got.length && !onBuilding([...a2, ...b2, b2[0] + sx * 0.3, b2[1] + sy * 0.3, a2[0] + sx * 0.3, a2[1] + sy * 0.3])) { runs = got; wa = a2; wb = b2; tally['矮墙 往里挪'] = (tally['矮墙 往里挪'] ?? 0) + 1; log(`[mini] 现实表 ${street} 第 ${opts.row.r.line} 行矮墙往里挪 ${d} m`); }
            }
          }
          // (Off the junctions' fill, R68: a run reaching onto it is cut back to where it shows no asphalt.)
          let pieces = runs.flatMap(([pa0, pb0]) => opts.across ? [[pa0, pb0]] : offFill(pa0, pb0));
          // (A 现实表 fixture row's booth with nothing left of it at its place — a corner's kerb within a metre of the cross
          // street, or on the junction's fill — slides along its street up to 4 m, whole, frontage-check looking 6 m either
          // way: the 交警 booths at 人民路 × 干将路 and the gate booths at lane mouths were never put down, B148.)
          if (!pieces.length && opts.fixture != null && len >= 0.5) {
            for (let d = 0.5; d <= 4 + 1e-6 && !pieces.length; d += 0.5) for (const sg of [1, -1]) {
              const a2 = [a[0] + ux * d * sg, a[1] + uy * d * sg], b2 = [b[0] + ux * d * sg, b[1] + uy * d * sg];
              const got = openings(street, a2, b2).flatMap(([p, q]) => offFill(p, q)).filter(([p, q]) => Math.hypot(q[0] - p[0], q[1] - p[1]) >= 0.8 * len);
              if (got.length) { pieces = got; tally[`${what} 顺街挪开`] = (tally[`${what} 顺街挪开`] ?? 0) + 1; break; }
            }
            if (!pieces.length) {
              const why = [];
              for (let t = 0; t <= len + 1e-6; t += 0.5) { const x = a[0] + ux * Math.min(t, len), y = a[1] + uy * Math.min(t, len); why.push(onCarriageway([x - 0.15, y - 0.15, x + 0.15, y - 0.15, x + 0.15, y + 0.15, x - 0.15, y + 0.15]) ? 'c' : onFill(x, y) ? 'f' : (kept.find((q) => keyOf(q) !== street && !q.u && !q.b && q.k <= 3 && unflat(q.p).some((pt, i, P) => i + 1 < P.length && closestOnSegment(x, y, ...pt, ...P[i + 1])[2] < q.w / 2 + 1)) ? nameOf(kept.find((q) => keyOf(q) !== street && !q.u && !q.b && q.k <= 3 && unflat(q.p).some((pt, i, P) => i + 1 < P.length && closestOnSegment(x, y, ...pt, ...P[i + 1])[2] < q.w / 2 + 1)).n) || '无名' : '.')); }
              log(`[mini] 现实表 ${street} 第 ${opts.fixture} 行 ${what} 放不下：${JSON.stringify([a, b].map((q) => q.map(r1)))} ${why.join(' ')}`);
            }
          }
          // (A table row's low wall stops at a scenic gate's ground: 狮子林's gate wall on 园林路 is the gate's own, the
          // row's 5 m wall carries it on either side, B152. The stretch the gate's wall stands in is kept as a record the
          // game does not draw (n 2), the row's wall there being the gate's.)
          const gateOwn = [];
          if (what === 'lowwall' && opts.row) pieces = pieces.flatMap(([pa, pb]) => {
            const L = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), n = Math.max(1, Math.ceil(L / 0.25)), out = [];
            const at = (t) => [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t];
            let s = 0, was = !scenicGround.get(...at(0));
            for (let k = 1; k <= n + 1; k++) {
              const free = k <= n ? !scenicGround.get(...at(k / n)) : !was;
              if (free === was) continue;
              const e = Math.min(1, k / n);
              if ((e - s) * L >= 0.3) (was ? out : gateOwn).push([at(s), at(e)]);
              s = e; was = free;
            }
            return out;
          });
          // (Table walls too, by their row: 包衙前 8's low wall went in openings, r10 diag C 三.)
          if ((opts.fixture ?? opts.row?.r.line) != null && process.env.FRONTAGE_DEBUG?.split(',').includes(`${street}:${opts.fixture ?? opts.row?.r.line}`)) log(`[mini] ${street}:${opts.fixture ?? opts.row?.r.line} ${what} a ${wa.map(r1)} b ${wb.map(r1)} runs ${JSON.stringify(runs.map((q) => q.flat().map(r1)))} pieces ${JSON.stringify(pieces.map((q) => q.flat().map(r1)))}`);
          for (const [pa, pb] of gateOwn) finds.push(...[...pa, ...pb].map(r1), KIND[what], 2, opts.h ?? 0);
          for (const [pa, pb] of pieces) finds.push(...[...pa, ...pb].map(r1), KIND[what], opts.n ?? 0, opts.h ?? 0);
          // (A door hood goes on the yard wall it is listed with, and a parked loader stands before one: neither takes
          // the walls away, B3 fourth re-sweep.)
          clearAlong(wa, wb, 1.5, what !== 'doorHood' && what !== 'loader' && what !== 'rubble' && what !== 'tarpTable');
        }
      } else if (what in FIX) {
        const [kind, step] = FIX[what];
        // Away from the street, on the side the line is on.
        const side = (a[0] - M.x) * -M.uy + (a[1] - M.y) * M.ux < 0 ? -1 : 1, out = [-M.uy * side, M.ux * side];
        if (!step || len < 0.1) {
          // One, facing the street (or, `face: 'along'`, along it: a chevron on a median's nose). A bike
          // dock runs along the kerb (found with its frame's +x away from the street, then turned round below).
          const face = what === 'dock' ? Math.atan2(-out[0], out[1])
            : opts.face === 'along' ? Math.atan2(M.uy, M.ux) + (opts.flip ? Math.PI : 0) : Math.atan2(M.y - a[1], M.x - a[0]);
          const foot = kind === 25 ? dockFoot(opts.n ?? 0) : FOOT[kind];
          // (A dock on a pavement too narrow to leave 0.6 m beside it, as on 因果巷's 1.2 m, goes just behind the
          // pavement where nothing stands there, the pavement kept clear: B118.)
          const room = M.reach - M.half - 0.1 - 0.3 - (foot[1] - foot[0]);
          const back = kind === 25 && room < 0.6 ? M.reach - M.half - 0.05 : null;
          const pick = () => (back !== null ? placeFree(a[0] + out[0] * back, a[1] + out[1] * back, face, foot, out, M.ux, M.uy, street, 0.6, 12, true) : null)
            ?? placeFree(a[0], a[1], face, foot, out, M.ux, M.uy, street, 1.5, 6, false, opts.fixture != null ? M : null)
            ?? (useAlt() ? placeFree(a[0], a[1], face, foot, out, M.ux, M.uy, street) : null);
          fitStrict = opts.fixture != null;
          let spot = pick();
          if (!spot && fitStrict) { fitStrict = false; spot = pick(); if (spot) strictFallbacks.push(`${street}:${opts.fixture}${what}(${spot.map(r1)})`); }
          fitStrict = false;
          if (!spot) { tally[`${what} 让路`] = (tally[`${what} 让路`] ?? 0) + 1; gaveWay.push(`${street}${what}`); if (opts.fixture != null) log(`[mini] 现实表 ${street} 第 ${opts.fixture} 行 ${what} 放不下：${a.map(r1)}`); continue; }
          if (opts.fixture != null && Math.hypot(spot[0] - a[0], spot[1] - a[1]) > 3) log(`[mini] 现实表 ${street} 第 ${opts.fixture} 行 ${what} 挪了 ${r1(Math.hypot(spot[0] - a[0], spot[1] - a[1]))} m：${a.map(r1)} → ${spot.map(r1)}（路中 ${r1(M.x)},${r1(M.y)}）`);
          // (Two docks never one on another: a dock whose spot overlaps one already put on its street joins it, one dock with
          // both rows' locks, moved to between the rows' points where it fits there — 景德路 北-955 and 北-938's stood
          // 0.3 m apart, the second shifted 10 m onto the first, and the check found none for row 51, r9. Only when the
          // joined dock stands within 6.5 m along the street of every row it holds (the check looks 8 m): 因果巷 北26 joined
          // a dock 9.4 m off and the check lost it, r9 gen 2; a limit of 2 m between the rows' points kept 景德路's two
          // apart, r9 gen 3. r10 diag C 二.)
          if (kind === 25) {
            const ring = ringOf(spot[0], spot[1], face, foot);
            let hit = docksPut.find((d) => d.street === street && ringsOverlap(unflat(d.ring), unflat(ring)));
            if (hit) {
              const a0s = [...hit.a0s, [...a]], n2 = hit.n + (opts.n ?? 0), foot2 = dockFoot(n2);
              const mid = [a0s.reduce((t, q) => t + q[0], 0) / a0s.length, a0s.reduce((t, q) => t + q[1], 0) / a0s.length];
              const sp2 = placeFree(mid[0], mid[1], face, foot2, out, M.ux, M.uy, street, 1.5, 6, false) ?? hit.spot;
              const along = (q) => Math.abs((sp2[0] - q[0]) * M.ux + (sp2[1] - q[1]) * M.uy);
              if (a0s.some((q) => along(q) > 6.5)) {
                log(`[mini] 自行车桩 ${street}${opts.fixture != null ? ` 第 ${opts.fixture} 行` : ''} 和同街已放的叠着，并了离某一行原点超过 6.5 m：不并，各放各的`);
                hit = null;
              } else {
                const turned = face + Math.PI, i = hit.at;
                estateFix[i] = r1(sp2[0] + out[0] * 0.55); estateFix[i + 1] = r1(sp2[1] + out[1] * 0.55);
                estateFix[i + 2] = Math.round(Math.atan2(Math.sin(turned), Math.cos(turned)) * 1000) / 1000; estateFix[i + 4] = n2;
                Object.assign(hit, { n: n2, spot: sp2, ring: ringOf(sp2[0], sp2[1], face, foot2), a0s });
                R9.docksMerged++;
                log(`[mini] 自行车桩 ${street}${opts.fixture != null ? ` 第 ${opts.fixture} 行` : ''} 和同街已放的叠在一起，并成一座：(${sp2.map(r1)}) n ${n2}`);
                continue;
              }
            }
            docksPut.push({ street, a0s: [[...a]], spot, ring, n: opts.n ?? 0, at: estateFix.length });
          }
          a[0] = spot[0]; a[1] = spot[1];
          // A dock the other way about over the same ground: the rail and kiosk at the back, the bikes' front wheels
          // in the locks and their backs to the street (因果巷 2019, B118).
          if (kind === 25) { a[0] += out[0] * 0.55; a[1] += out[1] * 0.55; }
          const turned = kind === 25 ? face + Math.PI : face;
          estateFix.push(r1(a[0]), r1(a[1]), Math.round(Math.atan2(Math.sin(turned), Math.cos(turned)) * 1000) / 1000, kind, kind === 9 ? (Math.round(a[0] + a[1]) & 7) : opts.n ?? 0);
          if (what === 'tallLamp') tableLampAt.add(`${r1(a[0])},${r1(a[1])}`);
          clearAlong(a, [a[0] + 0.01, a[1]], kind === 25 ? 4.5 : 1.5, false);
        } else {
          const n = Math.max(1, Math.floor(len / step) + 1);
          // (All face the street, so the barriers' panels run along the line: B118, turned along it they stood across
          // the pavement, 公园路's crowd barriers out into the road; each kept whole off the carriageway, a little
          // further back if it must, else left out.)
          // (Square to their own line, toward the street: on a short bent lane the nearest point of it can be off to the side.)
          const fs = (M.x - a[0]) * -uy + (M.y - a[1]) * ux < 0 ? -1 : 1, face = Math.atan2(ux * fs, -uy * fs);
          // (A run's pieces by the strict reading of the junctions' fill too, as the single fixtures: 西北街's stone balls at
          // its 无名21 corner stood on the fill with the loose one, which takes a way's joint for pavement, (-240,737) r9; one
          // with no strict spot is left out, logged — unless none of the run has one: then the whole run as before, so no
          // row loses its thing; the strict reading takes a mouth's whole corner for fill, and 49 pieces of 16 runs went
          // with it in the first r9 generation, 人民路's eight posts across a mouth among them.)
          const at = (k) => [a[0] + ux * step * k, a[1] + uy * step * k];
          fitStrict = true;
          let spots = Array.from({ length: n }, (_, k) => placeFree(...at(k), face, FOOT[kind], out, ux, uy, street, 1.0, Math.min(1, step / 2)));
          fitStrict = false;
          if (!spots.some(Boolean)) { R9.runsLoose++; spots = Array.from({ length: n }, (_, k) => placeFree(...at(k), face, FOOT[kind], out, ux, uy, street, 1.0, Math.min(1, step / 2))); }
          for (let k = 0; k < n; k++) {
            const spot = spots[k];
            if (!spot && spots.some(Boolean)) { R9.ballsDropped++; log(`[mini] 成排 ${street} ${what} 第 ${k + 1} 个压路口补底或车行道，不放：${at(k).map(r1)}`); }
            if (spot) {
              estateFix.push(r1(spot[0]), r1(spot[1]), Math.round(face * 1000) / 1000, kind, opts.n ?? k);
              // (A timber planter box holds a clipped shrub standing well out of its 0.8 m sides, B127: at 0.9 it hid inside.)
              if (what === 'woodBoxes') scape.trees.push(r1(spot[0]), r1(spot[1]), 1.4, TREE.SHRUB);
            } else { tally[`${what} 让路`] = (tally[`${what} 让路`] ?? 0) + 1; gaveWay.push(`${street}${what}#${k}`); }
          }
          fitStrict = false;
        }
      } else if (what === 'wall') {
        // (A 现实表 row's garden wall keeps off the yards of mouths along its own line only — those whose street runs
        // within 30° of it, as frontage-check's 「口子被墙封住」 counts a wall only along the mouth: a cross lane's junction
        // yard at its end lay over 马医科 南25's whole row and left it no wall, B148.)
        const yards = opts.row ? [...MOUTH_YARDS].filter((pl) => { const F = MOUTH_YARD_FRAME.get(pl); if (!F) return true; const p0 = F.at(0, F.w0), p1 = F.at(1, F.w0), fx = p1[0] - p0[0], fy = p1[1] - p0[1]; return Math.abs(fx * uy - fy * ux) / (Math.hypot(fx, fy) || 1) < Math.sin(Math.PI / 6); }).map((pl) => unflat(pl.p)) : true;
        const runs = openings(street, a, b, !!opts.row, yards);
        if (opts.row && !runs.length) {
          // (What is in the way, every half metre: c the carriageway, y a lane mouth's yard, or the street whose pavement.)
          const why = [];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          for (let t = 0; t <= len + 1e-6; t += 0.5) {
            const f = Math.min(t, len) / (len || 1), x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
            if (onCarriageway([x - 0.15, y - 0.15, x + 0.15, y - 0.15, x + 0.15, y + 0.15, x - 0.15, y + 0.15])) { why.push('c'); continue; }
            if ((Array.isArray(yards) ? yards : mouthRings).some((R) => pointInRing([x, y], R))) { why.push('y'); continue; }
            const o = kept.find((r) => keyOf(r) !== street && !r.u && !r.b && r.k <= 3 && (() => { for (let j = 0; j + 3 < r.p.length; j += 2) if (closestOnSegment(x, y, ...r.p.slice(j, j + 4))[2] < r.w / 2 + Math.max(0.3, frontOf(r) - 0.1)) return true; return false; })());
            why.push(o ? nameOf(o.n) || '无名' : '.');
          }
          log(`[mini] 现实表 ${street} 第 ${opts.row.r.line} 行漏窗墙放不下：${JSON.stringify([a, b].map((q) => q.map(r1)))} ${why.join(' ')}`);
        }
        for (const [pa, pb] of runs) gardenWalls.push([...pa, ...pb].map(r1));
        clearAlong(a, b, 1.5, true);
      } else if (what === 'yardwall') {
        // (B3 third re-sweep) A whitewashed wall 2.5 m high under grey tiles with no lattice windows, in pieces under 6 m
        // so none has a door (大营弄's south side, 全景 2022-09 #1–3); opts.n 1 bare grey cement; opts.fans: fans painted
        // along its street face, opts.fans - 1 the first picture, opts.h their foot.
        clearAlong(a, b, 1.5, true);
        for (const [pa, pb] of openings(street, a, b)) {
          const L1 = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), k = Math.max(1, Math.ceil(L1 / 5.5));
          for (let i = 0; i < k; i++) {
            if (opts.n === 1) yardCement.push(yardWalls.length / 4);
            yardWalls.push(...[pa[0] + (pb[0] - pa[0]) * i / k, pa[1] + (pb[1] - pa[1]) * i / k, pa[0] + (pb[0] - pa[0]) * (i + 1) / k, pa[1] + (pb[1] - pa[1]) * (i + 1) / k].map(r1));
          }
          if (opts.fans) finds.push(...[...pa, ...pb].map(r1), 16, opts.fans - 1, opts.h ?? 0);
          // (B3 fourth re-sweep) opts.hoods: a door under a little tiled hood (门罩) in the middle of each run of 2.4 m or
          // more, on the wall's own line, every other one red (前新街 2017-05 #2).
          if (opts.hoods && L1 >= 2.4) {
            const mx = (pa[0] + pb[0]) / 2, my = (pa[1] + pb[1]) / 2, dx = (pb[0] - pa[0]) / L1, dy = (pb[1] - pa[1]) / L1;
            finds.push(...[mx - dx * 0.9, my - dy * 0.9, mx + dx * 0.9, my + dy * 0.9].map(r1), KIND.doorHood, (tally.doorHood = (tally.doorHood ?? 0) + 1) % 2, 0);
          }
        }
      } else if (what === 'grass') {
        // (B3 third re-sweep) A strip of grass along the line, opts.n metres deep away from the street (韩衙庄's north side
        // before its wall, 2014-05 #2; 廖家巷's lawn behind the mesh fence, 2022-01 #2).
        const d = opts.n ?? 2, ax2 = -uy * d, ay2 = ux * d;
        const ring = [a[0], a[1], b[0], b[1], b[0] + ax2, b[1] + ay2, a[0] + ax2, a[1] + ay2].map(r1);
        green.push({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat(), k: 0 });
      } else if (what === 'ywall' || what === 'wwall' || what === 'gwall') {
        // A temple's yellow wall under dark tiles (城隍庙's back lanes, C5, B116), or a 3.8 m whitewashed one round a
        // cleared lot (新春巷, C6, B117): street wall pieces in WALL_COLOR.
        for (const [pa, pb] of openings(street, a, b)) {
          const L1 = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), k = Math.max(1, Math.round(L1 / 2));
          for (let i = 0; i < k; i++) frontage.walls.push(...[pa[0] + (pb[0] - pa[0]) * i / k, pa[1] + (pb[1] - pa[1]) * i / k, pa[0] + (pb[0] - pa[0]) * (i + 1) / k, pa[1] + (pb[1] - pa[1]) * (i + 1) / k].map(r1), what === 'wwall' ? WALL_COLOR.white : what === 'gwall' ? WALL_COLOR.grey : WALL_COLOR.yellow);
        }
        clearAlong(a, b, 1.2, false);
      } else if (what === 'site') {
        // Scaffolding and a green net up a walk-up's front being done up (白塔西路 2019, B69's kind): the wall a→b, street to the right.
        // (On the house front behind the line, the hoarding out over the pavement short of the kerb.)
        const shift = toWall(a, b, ux, uy);
        if (shift === null) { tally['site 没有墙'] = (tally['site 没有墙'] ?? 0) + 1; continue; }
        const nx = -uy, ny = ux, room = (M.reach - M.half) + shift - 0.4;
        if (room < 0.9) { tally['site 太窄'] = (tally['site 太窄'] ?? 0) + 1; continue; }
        sites.push(...[a[0] + nx * shift, a[1] + ny * shift, b[0] + nx * shift, b[1] + ny * shift].map(r1), opts.h ?? 15, Math.round(Math.min(2.2, room) * 10) / 10, 0);
      } else if (what === 'pot') {
        scape.trees.push(r1(a[0]), r1(a[1]), 1, TREE.POT);
      } else if (what === 'rock') {
        rockeries.push(r1(a[0]), r1(a[1]), 1.5, 2.6, 733);
      } else if (what in CAR) {
        // Nose with the traffic on its side of the street (the kerb on its right): along the street, turned to suit.
        const side = Math.sign((a[0] - M.x) * -M.uy + (a[1] - M.y) * M.ux) || 1;
        const ang = Math.atan2(M.uy * -side, M.ux * -side);
        dutyCars.push(r1(a[0]), r1(a[1]), Math.round(ang * 1000) / 1000, CAR[what]);
        clearAlong(a, [a[0] + 0.01, a[1]], what === 'truck' || what === 'van' ? 4 : 7, false);
      }
      tally[what] = (tally[what] ?? 0) + 1;
    }
    log(`[mini] 扫街补的街头元素 (B115): ${Object.entries(tally).map(([k, v]) => `${k} ${v}`).join('，')}`);
    log(`[mini] 扫街补的街头元素让路的 (B118): ${gaveWay.join(' ')}`);
    log(`[mini] 现实表设施找不到两边留 0.6 m 的地方、照旧摆的 (B156 r8): ${roomFallbacks}`);
    log(`[mini] 现实表设施照严的路口补底读法放不下、照旧读法摆的 (B156 r8): ${strictFallbacks.length} ${strictFallbacks.join(' ')}`);
  }

  // Trees in the yards: open ground well clear of houses, walls, streets and water.
  const busy = new Raster(gridBounds, 1);
  for (const ring of fixRings) busy.fill([ring], 1, 1);
  for (const b of outBuildings) busy.fill([b.p], 1, 1.2);
  for (const [cx, cy, ang, hl, hw] of outHouses) busy.fill([boxRing(cx, cy, ang, hl, hw)], 1, 1.2);
  for (const r of kept) busy.strokeLine(r.p, r.w / 2 + 1.5);
  for (const w of waterPolys) busy.fill([w.p, ...(w.hl ?? [])], 1, 1.5);
  for (const g of green) busy.fill([g.p, ...(g.hl ?? [])], 1, 0.5);
  for (const pz of plazas) busy.fill([pz.p, ...(pz.hl ?? [])], 1, 0.5);
  for (const w of gardenWalls) busy.strokeLine(w, 2);
  for (let i = 0; i + 3 < yardWalls.length; i += 4) busy.strokeLine(yardWalls.slice(i, i + 4), 1.2);
  for (let i = 0; i + 3 < street.trees.length; i += TREE_STRIDE) { const [x, y] = [street.trees[i], street.trees[i + 1]]; busy.strokeLine([x, y, x, y], 2.5); }
  for (const ring of civicSites) busy.fill([ring], 1, 0.5);
  const YARD_TREES = [TREE.CAMPHOR, TREE.OSMANTHUS, TREE.OSMANTHUS, TREE.CAMPHOR, TREE.GINKGO, TREE.MAPLE, TREE.PLANE];
  const ESTATE_TREES = [TREE.OSMANTHUS, TREE.OSMANTHUS, TREE.OSMANTHUS, TREE.CAMPHOR, TREE.GINKGO, TREE.OSMANTHUS, TREE.CAMPHOR];
  let tseed = 0;
  for (let gx = bounds.minX + 3; gx < bounds.maxX; gx += 6)
    for (let gy = bounds.minY + 3; gy < bounds.maxY; gy += 6) {
      tseed++;
      const x = gx + (hash01(tseed * 7 + 1) - 0.5) * 3, y = gy + (hash01(tseed * 7 + 2) - 0.5) * 3;
      if (hash01(tseed * 7 + 3) > 0.6 || !inTownNew(x, y)) continue;
      let free = true;
      for (const [dx, dy] of [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) if (busy.get(x + dx, y + dy)) { free = false; break; }
      if (!free) continue;
      // In the estates (老新村) mostly osmanthus, the town's flower, as in any 小区 (art-style「银杏、桂花」, G7).
      const pool = estateGround.get(x, y) ? ESTATE_TREES : YARD_TREES;
      const kind = pool[Math.floor(hash01(tseed * 7 + 4) * pool.length)];
      street.trees.push(r1(x), r1(y), Math.round((0.6 + hash01(tseed * 7 + 5) * 0.35) * 100) / 100, kind);
      busy.strokeLine([x, y, x, y], 3);
      yardTrees++;
    }
}
log(`[mini] courtyard walls: ${yardWalls.length / 4} runs (${Math.round((() => { let s = 0; for (let i = 0; i + 3 < yardWalls.length; i += 4) s += Math.hypot(yardWalls[i + 2] - yardWalls[i], yardWalls[i + 3] - yardWalls[i + 1]); return s; })())} m); ${yardTrees} trees in the yards`);

lap('serialise');
// ---------- serialise ----------

const FRONT_NONE = 0;
/** Pagoda looks (src/world/buildings.ts addPagoda): 0 plain (light walls, dark eaves), 1 red with timber galleries. */
// RED 北寺塔 (B38); RUIGUANG 瑞光塔, dark red-brown with red galleries; WHITE 方塔 (文星阁), whitewashed, narrow eaves (B56).
const PAGODA_LOOK = { PLAIN: 0, RED: 1, RUIGUANG: 2, WHITE: 3 };
const PAGODA_LOOKS = { 北寺塔: PAGODA_LOOK.RED, 瑞光塔: PAGODA_LOOK.RUIGUANG, 方塔: PAGODA_LOOK.WHITE };
// Wear grade (art-style「街头和破旧」, ISSUES B44): houses whose nearest street is a lane or an old lane are the
// old grade, their plain walls peeling down to the brick, cracked, with the grey blocks where small ads were
// painted out. Not the renovated stone and pedestrian streets (平江路, 观前街), which are the new grade.
const OLD_GRADE = new Set([STD.LANE, STD.OLD_LANE]);
const gradeRoads = new BoxGrid(40);
for (const r of kept) {
  if (r.b || r.u || r.k === 4) continue;
  for (let j = 0; j + 3 < r.p.length; j += 2) {
    const [ax, ay, bx, by] = r.p.slice(j, j + 4);
    gradeRoads.add(Math.min(ax, bx) - 25, Math.min(ay, by) - 25, Math.max(ax, bx) + 25, Math.max(ay, by) + 25, { ax, ay, bx, by, half: r.w / 2, s: r.s, n: r.n ?? -1 });
  }
}
/** The lane an old-grade house stands on (its nearest street, a lane or old lane within 20 m), or null. */
const gradeLane = (x, y) => {
  let best = null;
  for (const q of gradeRoads.near(x, y, 0)) {
    const g = closestOnSegment(x, y, q.ax, q.ay, q.bx, q.by)[2] - q.half;
    if (!best || g < best.g) best = { g, s: q.s, n: q.n };
  }
  return best && best.g < 20 && OLD_GRADE.has(best.s) ? best : null;
};
const oldGrade = (x, y) => !!gradeLane(x, y);
let oldWalls = 0;
if (gardenFronts.length) log(`[mini] 园林厅堂临街照表画白墙 ${gardenFronts.length}：${gardenFronts.join('；')}`);
// The octagonal pavilion on the roof corner of the F3 corner block (B152): on the table-built house nearest the corner,
// 2.4 m in from its nearest corner.
if (cornerPavilion.length) {
  const [px, py] = cornerPavilion;
  let best = null;
  for (const sb of streetBuildings) {
    const o = sb.out;
    if (!o.tr || !/^(园林路:8|白塔东路:11)$/.test(o.tr) || (o.tc && o.tc !== 'F3')) continue;
    const ring = unflat(o.p);
    for (const v of ring) { const d = Math.hypot(v[0] - px, v[1] - py); if (!best || d < best.d) best = { d, o, v, c: ringCentre(o.p) }; }
  }
  if (best && best.d < 12) {
    const { o, v, c } = best, l = Math.hypot(c[0] - v[0], c[1] - v[1]) || 1, k = Math.min(2.4, l * 0.4);
    o.rp = [r1(v[0] + ((c[0] - v[0]) / l) * k), r1(v[1] + ((c[1] - v[1]) / l) * k), 1.8, 4.5];
    log(`[mini] 园林路口楼顶八角亭：${o.tr} 楼角 ${v.map(r1)}，离路口 ${r1(best.d)} m`);
  } else log('[mini] 园林路口楼顶八角亭：没找到 F3 园林路 8 / 白塔东路 11 盖的楼');
}
// A house left under 0.8 m thick after the cutting back (roads, yards, lots) is a sliver, never a house: D4-无名4 11's
// parking lot had a 0.3 m × 6 m two-storey strip on it at (-95,328) (B158). Only off-table, unnamed four-cornered houses.
const SLIVER = process.env.SLIVER === '0' ? 0 : 0.8, slivers = [];
const sliverOK = ({ out }) => {
  const p = out.p;
  if (!SLIVER || out.tr || out.n != null || out.lm || p.length !== 8) return true;
  const d = (a) => Math.hypot(p[(a + 2) % 8] - p[a], p[(a + 3) % 8] - p[a + 1]);
  if (Math.min(d(0), d(2)) >= SLIVER) return true;
  slivers.push(`(${r1(p[0])},${r1(p[1])}) ${r1(Math.min(d(0), d(2)))}×${r1(Math.max(d(0), d(2)))} m`);
  return false;
};
const buildingsOut = streetBuildings.filter(sliverOK).map(({ out, style, fronts }) => {
  const o = { p: out.p, h: out.h, s: style };
  if (out.hl?.length) o.hl = out.hl;
  if (out.n != null) o.n = out.n;
  if (out.g) o.g = out.g;
  // 北寺塔 is red: ochre-red walls and a red timber gallery round every storey (百度全景 2022-09, ISSUES B38).
  if (out.pg) o.pg = PAGODA_LOOKS[nameOf(out.n)] ? [...out.pg.slice(0, 4), PAGODA_LOOKS[nameOf(out.n)]] : out.pg;
  if (out.wt) o.wt = 1;
  // 开元寺无梁殿 (百度全景 2017-05, ISSUES B40): two storeys of bare grey brick, some 19 m to the ridge, under a
  // grey hip-and-gable roof with turned-up corners; not a yellow temple hall.
  if (nameOf(out.n) === '开元寺无梁殿') { o.bk = 1; o.h = 12; if (o.g) o.g = [...o.g.slice(0, 5), 3]; }
  if (out.tm) o.tm = 1;
  if (out.op) o.op = 1;
  if (out.rh) o.rh = out.rh;
  if (out.lm) { o.lm = out.lm; if (out.lmf != null) o.lmf = out.lmf; }
  // (A temple gate's front, a roof pavilion, a tower with no spire: B152.)
  if (out.tg) o.tg = out.tg;
  if (out.rp) o.rp = out.rp;
  if (out.tf) o.tf = 1;
  if (out.lf) o.lf = out.lf;
  if (out.gw) o.gw = 1;
  // (Stone or aluminium cladding from a 现实表 row, B143.)
  if (out.sc) o.sc = out.sc;
  if (out.mp) o.mp = 1;
  if (out.ev) o.ev = out.ev;
  // (B3 third re-sweep: the lane-lining kinds' roller doors, bare brick and flat roofs never reached the map; the
  // garage block on 桃花坞大街 had its doors only by chance.)
  if (out.sh) o.sh = 1;
  if (out.bk) o.bk = out.bk;
  // (B3 桃花坞大街 road re-sweep) Whitewashed all round, no bare brick side walls by chance.
  if (out.ww) o.ww = 1;
  if (out.nw) o.nw = 1;
  // (B3 现实表) White ceramic tiles over shops, not an estate's walk-up.
  if (out.ti) o.ti = 1;
  // (B3 现实表) An empty old house the table has (空关), not left to the dice below.
  if (out.vc) o.vc = 1;
  // (B3 fourth re-sweep) Walls tarred black a metre up from the ground (无名巷 2014-05 #1).
  if (out.dk) o.dk = 1;
  if (out.fl) o.fl = 1;
  if (out.cl) o.cl = 1;
  // (现实表 店开: every unit of its shop fronts open, none shut by the dice; 九胜巷's 美罗 east block, D5 spot-check 11-10.)
  if (out.so) o.so = 1;
  if (out.rr) o.rr = 1;
  if (out.sr) o.sr = 1;
  if (out.bw) o.bw = 1;
  if (out.cm) o.cm = 1;
  // (现实表: which table's row built it, '<road>:<line>', for frontage-check's corner houses; the game doesn't read it.)
  if (out.tr) o.tr = out.tr;
  // (And its table's cell: two cells' tables of one street both have the stretch at the cell edge, B147.)
  if (out.tc) o.tc = out.tc;
  if (out.od || ((style === STYLE.TRADITIONAL || style === STYLE.MODERN) && out.n == null && !out.wt && oldGrade(...ringCentre(out.p)))) { o.od = 1; oldWalls++; }
  const fr = [];
  fronts?.forEach((f, i) => { if (f !== FRONT_NONE) fr.push(i, f); });
  if (fr.length) o.fr = fr;
  return o;
});
log(`[mini] 削剩不到 ${SLIVER} m 厚的细条楼去掉 (B158) ${slivers.length} 栋：${slivers.join('；')}`);
// The houses filling in along the streets are whitewashed, as the panoramas have them (ISSUES B42): a house
// within reach of a 大马路 or 小马路 gets the white bit (256), so it is never drawn in brown timber and its
// shops are white 仿古 fronts. Not on the old tourist streets lined with dark timber shopfronts (B32).
const TIMBER_STREETS = new Set(['东北街', '园林路']);
const whiteStreets = new BoxGrid(40);
for (const r of kept) {
  if (!(r.s === STD.MAIN || r.s === STD.STREET) || r.b || r.u || TIMBER_STREETS.has(nameOf(r.n))) continue;
  for (let j = 0; j + 3 < r.p.length; j += 2) {
    const [ax, ay, bx, by] = r.p.slice(j, j + 4), pad = r.w / 2 + frontOf(r) + 12;
    whiteStreets.add(Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad, { ax, ay, bx, by, reach: r.w / 2 + frontOf(r) + 2 });
  }
}
const WHITE_BIT = 256;
let whiteHouses = 0;
const infill = [];
/** The houses of `infill` that are parts the 现实表's clearing kept (丁2 ①, late), by centre, for 丁1a's last pass
 * below (丁2c). By centre, not by index: 苏州站南广场 drops houses from `infill` in between (stationSquare dropRecords). */
const infillLate = new Set();
for (const hsh of streetHouses) {
  let bits = 0;
  hsh.fronts.forEach((f, i) => { bits |= f << (i * 2); });
  const [cx, cy, , hl, hw] = hsh.obb;
  if (bits && [...whiteStreets.near(cx, cy, 0)].some((q) => closestOnSegment(cx, cy, q.ax, q.ay, q.bx, q.by)[2] < q.reach + Math.max(hl, hw))) { bits |= WHITE_BIT; whiteHouses++; }
  // (512: the old wear grade, B44.)
  else if (oldGrade(cx, cy)) { bits |= 512; oldWalls++; }
  infill.push(...hsh.obb, hsh.h, bits);
  if (hsh.late) infillLate.add(`${hsh.obb[0]},${hsh.obb[1]}`);
}
// Empty old houses (空关老宅, art-style「街头和破旧」, ISSUES B50): on the old grade's lanes a few houses stand empty,
// windows and side doors bricked up, a rusty sheet nailed over the door, a 危房 sign. Old houses facing the lane with
// no shop in them; three lanes in five have one to three, by length (the design: a few stretches in each old lane).
{
  const FRONT_STREET = 1, FRONT_SHOP = 2, VACANT_BIT = 1024;
  const byLane = new Map();
  const add = (lane, x, y, mark) => { if (!byLane.has(lane)) byLane.set(lane, []); byLane.get(lane).push({ x, y, mark }); };
  buildingsOut.forEach((o) => {
    // (Not a 现实表 house, o.tr: its row says whether it stands empty, 空关; 乔司空巷's walk-up behind its wall came out
    // boarded up, B3/D5 spot-check 11-10 evening.)
    if (!o.od || o.s !== STYLE.TRADITIONAL || !o.fr || o.tr) return;
    const codes = o.fr.filter((_, i) => i % 2);
    if (!codes.includes(FRONT_STREET) || codes.includes(FRONT_SHOP)) return;
    const [x, y] = ringCentre(o.p), lane = gradeLane(x, y);
    if (lane && lane.n >= 0) add(lane.n, x, y, () => { o.vc = 1; });
  });
  for (let i = 0; i + 6 < infill.length; i += 7) {
    const bits = infill[i + 6];
    if (!(bits & 512)) continue;
    const codes = [0, 1, 2, 3].map((e) => (bits >> (e * 2)) & 3);
    if (!codes.includes(FRONT_STREET) || codes.includes(FRONT_SHOP)) continue;
    const lane = gradeLane(infill[i], infill[i + 1]);
    if (lane && lane.n >= 0) add(lane.n, infill[i], infill[i + 1], () => { infill[i + 6] |= VACANT_BIT; });
  }
  let vacant = 0, lanes = 0;
  for (const [n, list] of byLane) {
    const h = hash01(n * 31 + 7);
    if (h < 0.4) continue;
    list.sort((a, b) => hash01(Math.round(a.x * 10) * 131 + Math.round(a.y * 10)) - hash01(Math.round(b.x * 10) * 131 + Math.round(b.y * 10)));
    const k = Math.min(list.length, 1 + Math.floor(((h - 0.4) / 0.6) * 3 * Math.min(1, list.length / 12)));
    for (let j = 0; j < k; j++) list[j].mark();
    vacant += k;
    lanes++;
  }
  log(`[mini] empty old houses: ${vacant} on ${lanes} lanes (of ${byLane.size} old-grade lanes with houses facing them)`);
}
log(`[mini] infill houses along the streets whitewashed: ${whiteHouses}`);
log(`[mini] old wear grade (lanes): ${oldWalls} buildings and houses`);

let spawn = core.spawn;
const spawnRoad = kept.filter((r) => nameOf(r.n) === '观前街').sort((a, b) => b.p.length - a.p.length)[0];
if (spawnRoad) {
  const n = spawnRoad.p.length / 2;
  const i = Math.max(0, Math.floor(n / 2) - 1);
  const [ax, ay, bx, by] = spawnRoad.p.slice(i * 2, i * 2 + 4);
  spawn = { x: r1((ax + bx) / 2), y: r1((ay + by) / 2), heading: Math.round(Math.atan2(by - ay, bx - ax) * 1000) / 1000 };
}

// The moat bridges' own lamps, in place of any the streetscape set on their decks.
street.lamps = street.lamps.filter((_, i, arr) => !onMoatDeck(arr[i - (i % 3)], arr[i - (i % 3) + 1])).concat(moatLamps);
lanterns = lanterns.filter((_, i, arr) => !onMoatDeck(arr[i - (i % 3)], arr[i - (i % 3) + 1])).concat(moatLanterns);
// The footbridges over the moat (万年桥, 吴门桥 ...) are walked all the way across (ISSUES B61): the edge of the
// town runs out along each one to just past its far end, so the barrier stands at the far bridgehead, not
// on the hump in the middle. The player still can't step off onto the far bank.
const boundaryOut = [...boundary];
{
  const notches = [];
  const ring = unflat(boundary), n = ring.length;
  for (const r of kept) {
    // (Not the covered walkways along 人民桥, 平门桥 and 阊门吊桥: they go with their streets, barred at the middle.)
    if (!r.b || !((r.k === 4 && !nameOf(r.n)) || FOOT_BRIDGES.has(nameOf(r.n)) || r.vd)) continue;
    const pts = unflat(r.p);
    for (let j = 0; j + 1 < pts.length; j++) {
      const [ax, ay] = pts[j], [bx, by] = pts[j + 1];
      for (let i = 0; i < n; i++) {
        const [cx, cy] = ring[i], [dx, dy] = ring[(i + 1) % n];
        const den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
        if (!den) continue;
        const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        // Outward along the bridge: from the crossing toward whichever end is outside the town.
        const X = ax + (bx - ax) * t, Y = ay + (by - ay) * t;
        const outward = inTownNew(ax, ay) ? 1 : -1;
        const L = Math.hypot(bx - ax, by - ay) || 1, ux = ((bx - ax) / L) * outward, uy = ((by - ay) / L) * outward;
        let reach = 0;
        for (let s = 1, dry = 0; s < 120 && dry < 2; s++) { dry = wet.get(X + ux * s, Y + uy * s) ? 0 : dry + 1; reach = s; }
        reach += 2;
        const hw = r.w / 2 + 0.6, nx = -uy, ny = ux;
        // The notch's first side is the one toward the edge's start, so the ring doesn't cross itself.
        const sd = (nx * (dx - cx) + ny * (dy - cy)) > 0 ? -1 : 1;
        notches.push({ i, u, pts: [
          [X + nx * hw * sd, Y + ny * hw * sd], [X + ux * reach + nx * hw * sd, Y + uy * reach + ny * hw * sd],
          [X + ux * reach - nx * hw * sd, Y + uy * reach - ny * hw * sd], [X - nx * hw * sd, Y - ny * hw * sd],
        ], name: nameOf(r.n) || '(无名)', reach, X, Y, hw });
      }
    }
  }
  notches.sort((a, b) => b.i - a.i || b.u - a.u);
  // (A bend of the centre line inside a notch's mouth would cross it: those points go.)
  const mouth = (x, y) => notches.some((c) => Math.hypot(x - c.X, y - c.Y) < c.hw + 0.5);
  const out = ring.map((q) => (mouth(q[0], q[1]) ? null : q));
  for (const c of notches) out.splice(c.i + 1, 0, ...c.pts);
  for (let k = out.length - 1; k >= 0; k--) if (!out[k]) out.splice(k, 1);
  boundaryOut.length = 0;
  for (const [x, y] of out) boundaryOut.push(r1(x), r1(y));
  log(`[mini] footbridges walked across: ${notches.map((c) => `${c.name} ${c.reach.toFixed(0)} m`).join(', ')}`);
}
// The moat belt's footpath (环古城河健身步道) is tarmac (步道 全景 2017, north side; ISSUES R43), but for the 盘门 stretch
// from 新市桥 round to 蟠龙桥, relaid in porous concrete (透水混凝土: 江苏网络电视台 2015-10), which keeps the pale
// footway colour. Its bridges keep their stone.
{
  let tar = 0, concrete = 0;
  for (const r of kept) {
    if (!r.mp || r.b) continue;
    const xs = r.p.filter((_, i) => i % 2 === 0), ys = r.p.filter((_, i) => i % 2 === 1);
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
    const panmen = mx > -700 && mx < -195 && my < -1080;
    r.ws = panmen ? 2 : 1;
    if (panmen) concrete++; else tar++;
  }
  log(`[mini] moat belt footpaths: ${tar} tarmac, ${concrete} porous concrete (盘门)`);
}
// 干将河's banks once more, at the very end (ISSUES R46): lawn from the kerb on each carriageway's river side (no
// pavement there, `g`) out to the water, or to the other carriageway where the two run side by side with the river
// beyond both (仓街 at 干将东路). The strips above drop a stretch where the far bank is out of their reach, and leave
// slivers between segments; bare ground showed between the kerb and the lawn. Drawn only: nothing after this looks
// at them, so no house, tree or wall elsewhere moves for them.
{
  const water = new Raster(gridBounds, 0.5), cars = new Raster(gridBounds, 0.5), built = new Raster(gridBounds, 0.5);
  for (const w of waterPolys) water.fill([w.p, ...(w.hl ?? [])]);
  for (const r of kept) if (r.k <= 2 && !r.u) cars.strokeLine(r.p, r.w / 2);
  for (const b of buildingsOut) built.fill([b.p]);
  for (let i = 0; i + 6 < infill.length; i += 7) built.fill([boxRing(infill[i], infill[i + 1], infill[i + 2], infill[i + 3], infill[i + 4])]);
  let lawns = 0;
  for (const r of kept) {
    if (!GANJIANG.has(nameOf(r.n)) || r.k !== 0 || r.u || r.g !== 1 || !r.o) continue;
    const near = r.w / 2 + 0.3;
    let run = [];
    const flush = () => {
      if (run.length >= 2) {
        const ring = [...run.map((q) => [r1(q.x + q.nx * near), r1(q.y + q.ny * near)]), ...run.slice().reverse().map((q) => [r1(q.x + q.nx * q.far), r1(q.y + q.ny * q.far)])];
        green.push({ p: (signedArea(ring) > 0 ? ring : ring.reverse()).flat(), k: 0 });
        lawns++;
      }
      run = [];
    };
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
      if (L < 0.5) continue;
      // The river side: left of travel.
      const nx = (-(by - ay) / L) * r.o, ny = ((bx - ax) / L) * r.o;
      const step = L / Math.max(1, Math.ceil(L / 2));
      for (let t = 0; t <= L + 1e-6; t += step) {
        const x = ax + ((bx - ax) * t) / L, y = ay + ((by - ay) * t) / L;
        let far = null;
        if (!inLeqiao(x, y)) {
          for (let d = near + 0.5; d <= 45; d += 0.5) {
            const px = x + nx * d, py = y + ny * d;
            if (water.get(px, py)) { far = d; break; }
            if (cars.get(px, py) || built.get(px, py)) { far = d - 0.4; break; }
          }
        }
        if (far === null || far - near < 0.6) { flush(); continue; }
        run.push({ x, y, nx, ny, far });
      }
    }
    flush();
  }
  log(`[mini] 干将河 bank lawns down to the kerb: ${lawns}`);
}
lap('lanes each way');
// ---------- lanes each way (ISSUES R55) ----------
// Once every street has its final width: one lane count along each named street, by its kind and the panorama.
{
  // (The streets streetProfiles.mjs lays out, carriageways and all: widths from the panorama.)
  const measured = new Set(Object.entries(PROFILES).filter(([, p]) => (!p.fronts || p.road) && p.layout !== false).map(([n]) => n));
  log(`[mini] lanes each way (R55): ${JSON.stringify(laneCounts(kept, nameOf, measured, inTownNew))}`);
  for (const r of kept) delete r.lt;
}
// 桃花坞大街 between 中街路 and 桃花桥路 has no weeping willows in sight (全景 2022-09 #5–17; B3 road re-sweep): the
// canal banks' willows behind its houses, planted after the sweep's finds, go within 25 m of it.
{
  const tw = kept.filter((r) => nameOf(r.n) === '桃花坞大街' && r.o && !r.b);
  let n = 0;
  for (let i = street.trees.length - TREE_STRIDE; i >= 0; i -= TREE_STRIDE) {
    if (street.trees[i + 3] !== TREE.WILLOW) continue;
    const x = street.trees[i], y = street.trees[i + 1];
    if (tw.some((r) => { for (let j = 0; j + 3 < r.p.length; j += 2) if (closestOnSegment(x, y, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3])[2] < 25) return true; return false; })) { street.trees.splice(i, TREE_STRIDE); n++; }
  }
  log(`[mini] 桃花坞大街两边的垂柳拿掉 ${n} 棵`);
  // 阊门西街 is shut behind the works' hoarding across its mouth (2022-09 桃花坞大街 #5 looking 167°): the town's traffic
  // keeps out of it (nt, as behind a barrier gate).
  let g = 0;
  for (const r of kept) if (nameOf(r.n) === '阊门西街' && !r.nt) { r.nt = 1; g++; }
  log(`[mini] 阊门西街封路 ${g} 段`);
}
lap('paved squares and the streets');
// ---------- paved squares and the streets (invariants.mjs 3, ISSUES T34) ----------
// A square paved like the pedestrian streets (pv) is drawn at their level, over the lanes. Where the squeeze ran a lane
// or a pedestrian street through a landmark's paved court (玄妙观's between the gate hall and 三清殿, 苏州图书馆's
// forecourt), the street stops at the court's edge: the part inside goes (a piece wholly inside becomes a footway).
// Then a square still reaching into a carriageway beside it (相门广场 into 干将东路, 北寺塔's forecourt into 人民路,
// 玄妙观's court by 碧凤坊) is cut back to 0.3 m off its edge, on the square's side of each segment it reaches.
{
  const isCar = (r) => r.k <= 2 && ((r.s ?? r.k) <= 2 || (r.k < 2 && r.s === 3));
  // (Not a 现实表's lane-mouth yards: paved, one laid over the junction of 廖家巷, 大营弄 and 韩衙庄 had 廖家巷 stopped
  // 11 m short of it and the ring drive stuck there, B3 11-10.)
  const SQ = plazas.filter((pl) => pl.pv && pl.p.length >= 6 && !MOUTH_YARDS.has(pl)).map((pl) => unflat(pl.p));
  const inSq = (x, y) => SQ.some((R) => pointInRing([x, y], R));
  const ended = [], stopped = new Set();
  for (const r of [...kept]) {
    if (!isCar(r) || (r.s ?? r.k) <= 1) continue;
    const pts = [];
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4), n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
      for (let k = j === 0 ? 0 : 1; k <= n; k++) {
        const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n;
        pts.push({ x: r1(x), y: r1(y), out: !inSq(x, y), v: k === 0 || k === n });
      }
    }
    if (pts.every((q) => q.out)) continue;
    // Each run of points outside keeps its ends and the road's own vertices between.
    const runs = [];
    for (let i = 0; i < pts.length; i++) {
      const q = pts[i];
      if (!q.out) continue;
      const first = i === 0 || !pts[i - 1].out, last = i === pts.length - 1 || !pts[i + 1].out;
      if (first) runs.push([]);
      if (first || last || q.v) runs[runs.length - 1].push(q.x, q.y);
    }
    const len = (p) => { let L = 0; for (let i = 0; i + 3 < p.length; i += 2) L += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); return L; };
    const keep = runs.filter((p) => p.length >= 4 && len(p) >= 4);
    // (A square only clipping a through road — a few metres inside with the road going on at both ends — leaves it
    // whole: 无名21 cut 6 m short by plaza #721 split the cars' network, 汽车不连通.)
    const inside = pts.filter((q) => !q.out).length * 0.5;
    if (keep.length >= 2 && inside <= Math.max(10, 2 * r.w)) continue;
    stopped.add(r);
    if (!keep.length) { r.k = 4; ended.push(`${nameOf(r.n) || '无名路'}（整段在里面，改步行道）`); continue; }
    r.p = keep[0];
    for (const p of keep.slice(1)) { const o = { ...r, p }; kept.push(o); stopped.add(o); }
    ended.push(nameOf(r.n) || '无名路');
  }
  const clipHalf = (ring, px, py, nx, ny) => {
    const out = [], n = ring.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = ring[i * 2], ay = ring[i * 2 + 1], bx = ring[j * 2], by = ring[j * 2 + 1];
      const da = (ax - px) * nx + (ay - py) * ny, db = (bx - px) * nx + (by - py) * ny;
      if (da >= 0) out.push(ax, ay);
      if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push(ax + (bx - ax) * t, ay + (by - ay) * t); }
    }
    return out;
  };
  const cut = [];
  for (const pl of plazas) {
    if (!pl.pv) continue;
    for (const r of kept) {
      if (!isCar(r) || stopped.has(r)) continue;
      const reach = (r.s === 3 && r.o ? Math.min(r.w / 2, 3) : r.w / 2) + 0.3;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
        if (L < 1 || pl.p.length < 6) continue;
        const ux = (bx - ax) / L, uy = (by - ay) / L, R = unflat(pl.p);
        let hit = false;
        for (let t = 0; t <= L && !hit; t += 0.5) for (const o of [-reach + 0.3, 0, reach - 0.3]) if (pointInRing([ax + ux * t - uy * o, ay + uy * t + ux * o], R)) hit = true;
        if (!hit) continue;
        let cx = 0, cy = 0;
        for (let k = 0; k < pl.p.length; k += 2) { cx += pl.p[k]; cy += pl.p[k + 1]; }
        cx /= pl.p.length / 2; cy /= pl.p.length / 2;
        const sg = Math.sign((cx - ax) * -uy + (cy - ay) * ux) || 1, nx = -uy * sg, ny = ux * sg;
        pl.p = clipHalf(pl.p, ax + nx * reach, ay + ny * reach, nx, ny).map(r1);
        cut.push(nameOf(r.n) || '无名路');
      }
    }
  }
  log(`[mini] streets stopped at paved courts: ${ended.length ? ended.join('、') : '0'}; squares cut back off the streets: ${cut.length}${cut.length ? ` (${[...new Set(cut)].join('、')})` : ''}`);
}
lap('苏州站南广场 and the ferry to 平门');
// ---------- 苏州站南广场 and the ferry to 平门 (ISSUES B74) ----------
// Last of all, so the town's houses, shops, trees and cars stay as they were: the square's ground is cleared, the
// moat's bank along it made a straight quay, the landings and the ferry's round laid out (scripts/lib/stationSquare.mjs).
const stationSquare = buildStationSquare({
  names, cityGates, waterPolys, buildings: buildingsOut, infill, roads: kept, trees: street.trees, lamps: street.lamps, lanterns,
  vehicles: street.vehicles, signs: street.signs, amenities: estateFix, poles, sites, streetWalls: frontage.walls, busStops, green, plazas, pois, yardWalls,
}, log);
for (const r of kept) { delete r.mp; delete r.lu; delete r.vb; }
// 路面表 能盖 (sweep-plan 第 9 步第三项, ISSUES R64): each table's 段 rows on its street's ways as stretches, RoadData.sg
// [from, to, 中线, 边线, 路缘] (lib/roadTable.mjs), which markings.ts paints in place of the way's own rule; then its point
// rows the check finds nothing for (公交港湾线, 黄网格, 斑马线, 导向箭头, 减速带) put in the paint the check looks for, as
// the 现实表's fixture rows go into SWEEP_FINDS. (Rows something hand-placed already answers stay as they are.)
{
  const tabled = roadTableStretches(kept);
  let n = 0;
  for (const r of kept) delete r.sg;
  for (const [way, list] of tabled) { way.sg = list.flatMap((q) => [r1(q.from), r1(q.to), ...q.codes]); n += list.length; }
  const R3 = (v) => Math.round(v * 1000) / 1000;
  const m = { roads: kept, names, paintMarks, yellowBoxes, poles, trees: street.trees, lamps: street.lamps, lanterns, amenities: estateFix };
  const made = [];
  for (const [cell, road] of ROAD_TABLE_LIST) {
    const rep = checkRoadTableNow(m, PANO_CORE, cell, road);
    if (rep.error) continue;
    const T = roadTableParts(PANO_CORE, road, `docs/sweep/${cell}-${road}-路面.tsv`);
    if (T.error) continue;
    // (Each axis's rows along their own leg: an L-shaped lane's, T46.)
    for (const { axis, rows, points, mixed } of T.parts) {
    const G = roadTableAt(m, PANO_CORE, road, axis, { along: mixed, cell });
    if (G.error) continue;
    const ends = rows.flatMap((r) => [+r.x从, +r.x到]), lo = Math.min(...ends), hi = Math.max(...ends);
    const [plusSide] = axis === 'x' ? ['北'] : ['东'];
    for (const x of rep.results) {
      if (!points.some((p) => p.line === x.line)) continue;
      if (x.ok || x.类 === '段' || x.类 === '电线杆' || x.problems.some((p) => p.项 !== '有无')) continue;
      const pr = points.find((p) => p.line === x.line), t = (x.x从 + x.x到) / 2, L = G.look(t);
      if (!pr || !L) continue;
      // The side the row is on: N's way (+1) for 北/东; s 1 for the left of the way's a→b. (On a dual carriageway, the
      // half on that side.)
      const sideN = pr.侧 ? (pr.侧 === plusSide ? 1 : -1) : 0;
      const w0 = (sideN && L.W.find((w) => Math.sign(w.off) === sideN)) || L.W[0], way = w0.r, at = roadArcAt(way.p, w0.px, w0.py), ang = Math.atan2(at.dy, at.dx);
      const left = Math.sign(-at.dy * L.N[0] + at.dx * L.N[1]) || 1;
      const kerbOff = (wid) => sideN * left * (way.w / 2 - 0.3 - wid / 2);
      const at2 = (o) => [w0.px - at.dy * o, w0.py + at.dx * o];
      if (x.类 === '黄网格') {
        const wid = sideN ? 2.2 : way.w - 0.6, [bx, by] = at2(sideN ? kerbOff(wid) : 0);
        yellowBoxes.push(r1(bx), r1(by), R3(ang), 6, r1(wid));
      } else if (x.类 === '公交港湾线') {
        const s = sideN * left || 1, [bx, by] = at2(s * (way.w / 2 - 0.3 - 1.1));
        // (Turned so the kerb is on its left, +w in markings.ts.)
        paintMarks.push(2, r1(bx), r1(by), R3(s > 0 ? ang : ang + Math.PI), 18, 2.2);
      } else if (x.类 === '斑马线') {
        paintMarks.push(0, r1(w0.px), r1(w0.py), R3(ang), 4, r1(way.w - 0.6));
      } else if (x.类 === '减速带') {
        paintMarks.push(8, r1(w0.px), r1(w0.py), R3(ang), 0.4, r1(way.w - 0.6));
      } else if (x.类 === '导向箭头') {
        // In the lane toward the nearer end of the table (where the street meets the junction it is painted for).
        const toward = t - lo < hi - t ? lo : hi, Q = G.look(toward + (toward === lo ? 3 : -3));
        if (!Q) continue;
        let tx = at.dx, ty = at.dy;
        if (tx * (Q.P[0] - L.P[0]) + ty * (Q.P[1] - L.P[1]) < 0) { tx = -tx; ty = -ty; }
        const strip = way.sg || way.pk ? 2.2 : 0, lane = (way.w / 2 - strip) / 2;
        paintMarks.push(7, r1(w0.px + ty * lane), r1(w0.py - tx * lane), R3(Math.atan2(ty, tx)), 4.5, 2);
      } else continue;
      made.push(`${road}${x.类}${pr.侧 ?? ''}@${t}`);
    }
    }
  }
  log(`[mini] 路面表照表盖：${tabled.size} 条路 ${n} 段按段画${made.length ? `；点状补 ${made.join('、')}` : ''}`);

  // 行道树 by row (R65): a side the table has 无 loses the street trees standing along it (out to the back of its
  // pavement, as the check looks); a side with a kind, where none of that kind stands near, has its trees made that kind,
  // or, with none at all, a row of it planted every 8 m at the back of its kerb, clear of buildings and carriageways.
  {
    const { parseTrees, AXIS_SIDES: SIDES2 } = await import('./lib/roadTable.mjs');
    const KIND = { 法桐: TREE.PLANE_STREET, 香樟: TREE.CAMPHOR_STREET, 银杏: TREE.GINKGO_GOLD_STREET, 杂树: TREE.MAPLE };
    const NAME = { [TREE.PLANE]: '法桐', [TREE.PLANE_STREET]: '法桐', [TREE.CAMPHOR]: '香樟', [TREE.CAMPHOR_STREET]: '香樟', [TREE.GINKGO]: '银杏', [TREE.GINKGO_GOLD]: '银杏', [TREE.GINKGO_GOLD_STREET]: '银杏' };
    const nameOfTree = (k) => NAME[k] ?? '杂树';
    const solidT = new Raster(gridBounds, 0.5);
    const wetT = new Raster(gridBounds, 0.5);
    for (const w of waterPolys) wetT.fill([w.p, ...(w.hl ?? [])]);
    for (const b of outBuildings) solidT.fill([b.p], 1, 0.6);
    for (const [cx, cy, ang, hl, hw] of outHouses) solidT.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.6);
    const solidP = new Raster(gridBounds, 0.5);
    for (const b of outBuildings) solidP.fill([b.p], 1, 0.05);
    for (const [cx, cy, ang, hl, hw] of outHouses) solidP.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.05);
    const carriageT = new Raster(gridBounds, 0.5);
    for (const r of kept) if (r.k <= 3 && !r.u) carriageT.strokeLine(r.p, r.w / 2 + 0.4);
    const carriageTight = new Raster(gridBounds, 0.25);
    for (const r of kept) if (r.k <= 3 && !r.u) carriageTight.strokeLine(r.p, r.w / 2 + 0.15);
    const drop = new Set(), rekind = new Map(), planted = [], held = new Set();
    // (Clear of the benches, boards and lamps put so far, 0.9 m round each, R77.)
    const AMEN_T = new Raster(gridBounds, 0.25);
    for (let i = 0; i + 4 < estateFix.length; i += 5) AMEN_T.strokeLine([estateFix[i], estateFix[i + 1], estateFix[i], estateFix[i + 1]], 0.9);
    let poleRun = 0, polesPut = 0;
    const lampsFixed = [];
    for (let i = 3; i < poles.length; i += 4) poleRun = Math.max(poleRun, poles[i]);
    const key = (q) => `${q[0]},${q[1]}`;
    // (Two passes: the first plants trees, takes the lamps out of every table's 无 rows and puts poles; the second, with
    // every table's lamps taken out, lights the rows wanting one. One table at a time, 人民路's row 12 found 无名20's lamp
    // standing and wanted none; 无名20's 无 row, after it, took that lamp out: D3-人民路-路面 12 went dark, r10 diag C 1a.)
    for (const lampPass of [0, 1]) for (const [cell, road] of ROAD_TABLE_LIST) {
      const T = roadTableParts(PANO_CORE, road, `docs/sweep/${cell}-${road}-路面.tsv`);
      if (T.error) continue;
      // (Each axis's rows along their own leg: an L-shaped lane's, T46.)
      for (const { axis, rows, points, mixed } of T.parts) {
      const Gof = rowRoadAtNow(m, PANO_CORE, road, { axis, mixed }, cell);
      if (Gof({}).error) continue;
      const [plus, minus] = SIDES2[axis];
      // 电线杆 rows the map doesn't answer: poles put along the row (one per 50 m, as the check counts), on its side,
      // just off the kerb, clear of buildings and carriageways; a run of them strung together (a run number of their own).
      for (const r of lampPass ? [] : rows) {
        const G = Gof(r);
        if (G.error) continue;
        const tv = parseTrees(r.行道树);
        if (!tv) continue;
        const a = Math.min(+r.x从, +r.x到), b = Math.max(+r.x从, +r.x到);
        const inside = G.sideThings(G.trees, a, b, TREE_SLACK), near = G.sideThings(G.trees, a - 6, b + 6, TREE_SLACK);
        for (const side of [plus, minus]) {
          const want = tv.both ?? tv[side];
          if (want == null) continue;
          if (want === '无') continue;
          // (A tree a row's kind rests on is held to it: the next row along, wanting another kind, rekinds the rest of its
          // own and leaves that one — 干将东路 -46～-30 杂树 next to -30～0 香樟, r3.)
          const holds = near[side].filter((q) => (rekind.has(key(q)) ? rekind.get(key(q)) === KIND[want] : nameOfTree(q[3]) === want));
          if (holds.length) { for (const q of holds) held.add(key(q)); continue; }
          // (Only trees the check counts, near as well as inside: where the warp shears the frame, a tree inside by one look
          // is past the row's end by another — 干将东路 -46～-30's maple at (-22,-205), r3 — and rekinding it did nothing.)
          const free = inside[side].filter((q) => !held.has(key(q)) && near[side].includes(q));
          if (free.length) { for (const q of free) rekind.set(key(q), KIND[want]); continue; }
          const sg = side === plus ? 1 : -1;
          // (Where the spot is taken — a corner, a house, another carriageway, the water — a little way along, as far
          // as the check looks past the row's ends (6 m), and nearer the kerb or further back: 临顿路's row by 碧凤坊's
          // mouth, E5.)
          const why = {}, miss = (k) => { why[k] = (why[k] ?? 0) + 1; };
          let put = 0;
          const mine = [], first = a + Math.min(4, (b - a) / 2), steps = [];
          // (Tried every 2 table metres, planted 6.5 m from the row's last one on the compact map: every 8 table metres
          // the warp had them under 2 m apart, 人民路 by (-80,-304), R77. Where none went in, the old search, every 8 m a little either way:
          // a row shorter than 6.5 m keeps one.)
          for (let t0 = first; t0 <= Math.max(b - 2, first); t0 += 2) steps.push(t0);
          for (let pass = 0; pass < 2 && !(pass && put); pass++) for (const t0 of pass ? steps.filter((_, i) => i % 4 === 0) : steps) {
            let ok = false;
            for (const dt of pass ? [0, 2, -2, 4, -4, 6, -6] : [0]) {
              const t = t0 + dt;
              if (t < a - 5 || t > b + 5) continue;
              const L = G.look(t);
              if (!L) { miss('look'); continue; }
              let edgeAt = 0;
              for (const w of L.W) edgeAt = Math.max(edgeAt, sg * w.off + w.r.w / 2);
              // (Within the pavement's back and 0.2 m, where the check looks: a lane with no pavement to speak of has
              // them at its edge, 落瓜桥下塘's riverside camphors, E5.)
              // (0.7 m off the kerb where the pavement is 2.5 m or more, the pit at the kerb and the walk behind it free (no
              // further than 0.8, a trunk and a body clear of the 1.45 m line on a 小马路, invariants 7); on a narrow one a
              // third of it; or at the pavement's back, R77.)
              const fo = frontOf(L.r), base = fo >= 2.5 ? 0.7 : Math.max(0.3, Math.min(0.5, fo / 3));
              for (const o of fo >= 0.6 ? [base, base - 0.2, base + 0.1, Math.max(base, fo - 0.4)].filter((v) => v > 0.25 && v <= fo + 0.2) : [Math.max(0.3, fo + 0.1)]) {
                const x = L.P[0] + L.N[0] * sg * (edgeAt + o), y = L.P[1] + L.N[1] * sg * (edgeAt + o);
                if (mine.some((q) => Math.hypot(q[0] - x, q[1] - y) < 6.5)) { miss('spacing'); continue; }
                if (AMEN_T?.get(x, y)) { miss('amenity'); continue; }
                if (solidT.get(x, y)) { miss('house'); continue; }
                if ((o < 0.6 ? carriageTight : carriageT).get(x, y)) { miss('road'); continue; }
                if (wetT.get(x, y)) { miss('water'); continue; }
                // (Not at a corner, by another street's kerb: that street's ground.)
                if (kept.some((q) => keyOf(q) && keyOf(q) !== road && !q.u && q.k <= 3 && Math.abs(q.p[0] - x) < 600 && roadArcAt(q.p, x, y).d - q.w / 2 < 1.5)) { miss('corner'); continue; }
                // (Where the check finds it, on the row: off square to the street where the warp shears it (干将东路 by
                // 锦帆路) a tree put out from the look at the row's start stood nearer the look before it, past the row's
                // end, and the row still read 没有, D6 东 14, R70.)
                if (!G.sideThings([[x, y]], a - 6, b + 6, TREE_SLACK)[side].length || !G.ownThing([x, y])) { miss('unseen'); continue; }
                planted.push(r1(x), r1(y), 0.9, KIND[want]);
                mine.push([x, y]);
                ok = true;
                put++;
                break;
              }
              if (ok) break;
            }
          }
          if (!put) log(`[mini] 路面表行道树 ${cell}-${road} 第 ${r.line} 行${side}侧种不下：${JSON.stringify(why)}`);
        }
      }
      // 路灯 by row, as the check reads it (after the lamps by stretch above, which go by distances on the compact map:
      // a short row squeezed by the warp could be lit from 14 m off and still have none within the check's 15 real m,
      // 宫巷's mouth on 观前街, 青州观前's east end, E5): a row wanting 宫灯 or 普通 with none of that kind within 15 m
      // past its ends gets one at its middle (either side, at the pavement's back, a little along if the spot is taken);
      // a row of 无 loses the lamps standing in it.
      for (const r of rows) {
        const G = Gof(r);
        if (G.error) continue;
        const want = r.路灯;
        if (!want) continue;
        const a = Math.min(+r.x从, +r.x到), b = Math.max(+r.x从, +r.x到);
        if (want === '无') {
          if (lampPass) continue;
          const inside = G.sideThings(G.lamps, Math.min(a + 2, (a + b) / 2), Math.max(b - 2, (a + b) / 2), 0, 0.3);
          for (const q of [...inside[plus], ...inside[minus]]) {
            // (One on a corner it shares with a cross street may be that street's: the check lets it be, R68.)
            if (G.atCorner(q)) continue;
            for (const arr of [street.lamps, lanterns]) for (let i = 0; i + 2 < arr.length; i += 3) if (arr[i] === q[0] && arr[i + 1] === q[1]) { arr.splice(i, 3); lampsFixed.push(`${road}第${r.line}行去掉一盏`); break; }
            // (The tall and slim lamps the check also counts — amenities 14, 27, and 26 the hanging lanterns — go too: 调丰巷's
            // two kind-27 lamps in its 无 row, E6. One the 现实表 put there is the tables disagreeing: kept, logged.)
            for (let i = 0; i + 4 < estateFix.length; i += 5) {
              if (estateFix[i] !== q[0] || estateFix[i + 1] !== q[1] || ![14, 26, 27].includes(estateFix[i + 3])) continue;
              if (tableLampAt.has(`${q[0]},${q[1]}`)) {
                // (A 现实表 lamp — a courtyard lamp before a house, 无名16 — steps back behind the pavement, out of the
                // street's reach, where the ground is free; where it is not, the two tables disagree: kept, logged.)
                let best = null;
                for (let t = a - 2; t <= b + 2; t += 1) { const L = G.look(t); if (L) { const d = Math.hypot(q[0] - L.P[0], q[1] - L.P[1]); if (!best || d < best.d) best = { d, L }; } }
                let moved = false;
                if (best) {
                  const L = best.L, w = L.lat(q[0], q[1]) - L.mid, side = w >= 0 ? plus : minus, sg = Math.sign(w) || 1;
                  for (const back of [0.6, 1.2, 2]) {
                    const dw = sg * (L.reach[side] + back) - w, x = r1(q[0] + L.N[0] * dw), y = r1(q[1] + L.N[1] * dw);
                    if (solidP.get(x, y) || carriageT.get(x, y) || [[0, 0], [0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]].some(([dx, dy]) => onFillAt(x + dx, y + dy))) continue;
                    estateFix[i] = x; estateFix[i + 1] = y; tableLampAt.add(`${x},${y}`);
                    lampsFixed.push(`${road}第${r.line}行现实表路灯退到人行道后`); moved = true; break;
                  }
                }
                if (!moved) log(`[mini] 路面表路灯 ${cell}-${road} 第 ${r.line} 行写无，现实表在 (${q[0]},${q[1]}) 有路灯（本街的，或横街转角的），退不到人行道后：两表对不上或转角灯算给了这条街`);
                break;
              }
              estateFix.splice(i, 5); lampsFixed.push(`${road}第${r.line}行去掉一盏`); break;
            }
          }
          continue;
        }
        if (want !== '宫灯' && want !== '普通' || !lampPass) continue;
        const near = G.sideThings(G.lamps, a - 15, b + 15);
        if ([...near[plus], ...near[minus]].some((q) => q[2] === want)) continue;
        const arr = want === '宫灯' ? lanterns : street.lamps;
        let ok = false;
        // (Out to 14 m past the row's ends, inside the check's 15: 临顿路 636..654 squeezed into 菉葭巷's crossing, every
        // spot within 10 m of its middle on 菉葭巷's carriageway or corners, E4.)
        for (const dt of [0, 3, -3, 6, -6, 10, -10, (b - a) / 2 + 6, -(b - a) / 2 - 6, (b - a) / 2 + 10, -(b - a) / 2 - 10, (b - a) / 2 + 14, -(b - a) / 2 - 14]) {
          const t = (a + b) / 2 + dt;
          if (t < a - 14 || t > b + 14) continue;
          const L = G.look(t);
          if (!L) continue;
          for (const sg of [1, -1]) {
            let edgeAt = 0;
            for (const w of L.W) edgeAt = Math.max(edgeAt, sg * w.off + w.r.w / 2);
            // (Further back too, 1.2–2 m: 青州观前 8's and 社坛巷 6's lamps found every spot within 0.8 m taken, r9.)
            for (const o of [Math.max(0.25, frontOf(L.r) - 0.35), 0.4, 0.8]) {
              const x = L.P[0] + L.N[0] * sg * (edgeAt + o), y = L.P[1] + L.N[1] * sg * (edgeAt + o);
              if (solidP.get(x, y) || carriageT.get(x, y)) continue;
              // (Not a cross street's: no other named street's kerb as near, as the check reads it.)
              if (kept.some((q) => keyOf(q) && keyOf(q) !== road && !q.u && q.k <= 3 && Math.abs(q.p[0] - x) < 600 && roadArcAt(q.p, x, y).d - q.w / 2 < o + 0.5)) continue;
              arr.push(r1(x), r1(y), Math.round(Math.atan2(-L.N[1] * sg, -L.N[0] * sg) * 1000) / 1000);
              lampsFixed.push(`${road}第${r.line}行补一盏${want}`);
              ok = true;
              break;
            }
            if (ok) break;
          }
          if (ok) break;
        }
        if (!ok) log(`[mini] 路面表路灯 ${cell}-${road} 第 ${r.line} 行 ${want} 立不下`);
      }
      for (const pr of lampPass ? [] : points) {
        if (pr.类 !== '电线杆') continue;
        const G = Gof(pr);
        if (G.error) continue;
        const a = Math.min(+pr.x从, +pr.x到), b = Math.max(+pr.x从, +pr.x到);
        const want = b - a > 0.5 ? Math.max(1, Math.round((b - a) / 50)) : 1;
        // (The check's window, poleWindow: a point row's 6 m either side made up to 3 m on the compact map, R65 复发.)
        const [wa, wb] = G.poleWindow(a, b);
        const near = G.sideThings(G.poles, wa, wb), sides = pr.侧 ? [pr.侧] : [plus, minus];
        const have = sides.reduce((n, sd) => n + near[sd].length, 0);
        if (have >= want) continue;
        const run = ++poleRun;
        let added = 0;
        for (let i = 0; i < want && have + added < want; i++) {
          const t = b - a > 0.5 ? a + ((b - a) * (i + 0.5)) / want : a;
          // (Up to half the spacing either way, not just 12 m: a slot falling on a cross lane's mouth that the compact map
          // squeezes 30 m of the real street into, 落瓜桥下塘 550..790's second pole in 菉葭巷's mouth, E4.)
          const reachT = Math.max(12, b - a > 0.5 ? (b - a) / want / 2 : 12), dts = [0];
          for (let d = 3; d <= reachT + 1e-6; d += 3) dts.push(d, -d);
          for (const dt of dts) {
            if (t + dt < wa || t + dt > wb) continue;
            const L = G.look(t + dt);
            if (!L) continue;
            let put = false;
            for (const sd of sides) {
              const sg = sd === plus ? 1 : -1;
              let edgeAt = 0;
              for (const w of L.W) edgeAt = Math.max(edgeAt, sg * w.off + w.r.w / 2);
              let x = 0, y = 0, ok = false;
              for (const out of [edgeAt + 0.65, edgeAt + 1.0, edgeAt + 0.45, edgeAt + 1.6, edgeAt + 2.3]) {
                x = L.P[0] + L.N[0] * sg * out; y = L.P[1] + L.N[1] * sg * out;
                // (Where the check counts it: within the row and 6 m past, on that side. On a bend the look's square to
                // the real street isn't the compact map's, and a pole put at the row's own point fell just past its window,
                // 蔡汇河头 南340, E5.)
                if (!solidP.get(x, y) && !carriageT.get(x, y) && !onFillAt(x, y) && G.sideThings([[x, y]], wa, wb)[sd].length) { ok = true; break; }
              }
              if (!ok) continue;
              poles.push(r1(x), r1(y), Math.round(Math.atan2(L.T[1], L.T[0]) * 1000) / 1000, run);
              polesPut++; added++; put = true;
              break;
            }
            if (put) break;
          }
        }
        // (Still short, a slot or two falling in cross lanes' mouths: anywhere along the row on its side, 3 m apart from
        // this run's others, 落瓜桥下塘 550..790's fifth pole by 菉葭巷, E4.)
        for (let t = a; have + added < want && t <= b + 1e-6; t += 1.5) {
          const L = G.look(t);
          if (!L) continue;
          for (const sd of sides) {
            const sg = sd === plus ? 1 : -1;
            let edgeAt = 0;
            for (const w of L.W) edgeAt = Math.max(edgeAt, sg * w.off + w.r.w / 2);
            const spot = [edgeAt + 0.65, edgeAt + 1.0, edgeAt + 0.45].map((o) => [L.P[0] + L.N[0] * sg * o, L.P[1] + L.N[1] * sg * o])
              .find(([x, y]) => !solidP.get(x, y) && !carriageT.get(x, y) && G.sideThings([[x, y]], wa, wb)[sd].length && !poles.some((v, k) => k % 4 === 0 && poles[k + 3] === run && Math.hypot(v - x, poles[k + 1] - y) < 3));
            if (!spot) continue;
            poles.push(r1(spot[0]), r1(spot[1]), Math.round(Math.atan2(L.T[1], L.T[0]) * 1000) / 1000, run);
            polesPut++; added++;
            break;
          }
        }
        if (have + added < want) log(`[mini] 路面表电线杆 ${cell}-${road} 第 ${pr.line} 行 ${pr.x从} 立不下（${sides.join('')}侧，原有 ${have}、补 ${added}、要 ${want}）`);
      }
      }

    }
    const before = street.trees.length / TREE_STRIDE, kept2 = [];
    for (let i = 0; i + TREE_STRIDE - 1 < street.trees.length; i += TREE_STRIDE) {
      const q = street.trees.slice(i, i + TREE_STRIDE), k = key(q);
      if (drop.has(k)) continue;
      if (rekind.has(k)) q[3] = rekind.get(k);
      for (const v of q) kept2.push(v);
    }
    street.trees.length = 0;
    for (const v of kept2) street.trees.push(v);
    for (const v of planted) street.trees.push(v);
    m.trees = street.trees;
    log(`[mini] 路面表行道树：改种 ${rekind.size} 棵，补种 ${planted.length / TREE_STRIDE} 棵；电线杆补 ${polesPut} 根；路灯照行 ${lampsFixed.join('、') || '不用改'}`);
  }
}

// (Once more, step 3 alone, after the last cuts: two ways meeting end to end only after the 路面表's cuts and the squares,
// 无名路 #3037 into the s5 lane #1968 at (489,641), car-road-into-paved r8.)
{
  // (Repeated points and half-metre pieces first: the passes since the first clean bring some back, and roadGraph cuts a
  // way at a point it repeats, 无名33 (87,560) cars could not get through, R73 r10. Step 1 alone, not the whole clean.)
  R9.routeDupesLate = cleanRoutes(kept, { log, dupesOnly: true }).dupes;
  const st = cleanRoutes(kept, { log, joinsOnly: true });
  R9.routeJoinsLate = st.joins;
}
// A short two-way stub whose one end meets only a one-way way of its own street, the other end a junction: only logged,
// not made one-way (r13). The one found, 公园路 #917 by its bridge (9 m two-way between the one-way bridge and the
// 干将东路 crossing), lies partly in the 路面表 row E6 公园路 -230..-210, which the panoramas give one lane each way
// (two-way up to the crossing): made one-way it puts that row's 车道数 wrong (2 of 6 samples). Which to follow — the
// row as written, a cut at the table's -210, or the stub one-way — waits on the coordinator (ISSUES 待办 ②, T57).
{
  const key = (x, y) => `${x},${y}`, uses = new Map();
  kept.forEach((r, i) => { for (let j = 0; j < r.p.length; j += 2) { const k = key(r.p[j], r.p[j + 1]); if (!uses.has(k)) uses.set(k, []); uses.get(k).push(i); } });
  const len = (p) => { let L = 0; for (let j = 2; j < p.length; j += 2) L += Math.hypot(p[j] - p[j - 2], p[j + 1] - p[j - 1]); return L; };
  const made = [];
  kept.forEach((r, i) => {
    if (r.o || r.k > 2 || r.u || r.b || len(r.p) > 30) return;
    const n = r.p.length, ends = [[r.p[0], r.p[1], true], [r.p[n - 2], r.p[n - 1], false]];
    const others = ends.map(([x, y]) => uses.get(key(x, y)).filter((q) => q !== i));
    let dir = 0, via = -1;
    for (let e = 0; e < 2; e++) {
      const [x, y, atStart] = ends[e], far = others[1 - e];
      if (others[e].length !== 1 || far.length < 2) continue;
      const o = kept[others[e][0]], m2 = o.p.length;
      if (!o.o || nameOf(o.n) !== nameOf(r.n)) continue;
      const oStart = o.p[0] === x && o.p[1] === y, oEnd = o.p[m2 - 2] === x && o.p[m2 - 1] === y;
      if (!oStart && !oEnd) continue;
      // (Arriving here off the one-way way: the stub runs on away from this end.)
      const arrives = (oEnd && o.o > 0) || (oStart && o.o < 0);
      dir = arrives === atStart ? 1 : -1;
      via = others[e][0];
    }
    if (!dir) return;
    made.push(`#${i} ${nameOf(r.n) ?? '无名'} (${r.p[0]},${r.p[1]})→(${r.p[n - 2]},${r.p[n - 1]}) o=${dir}（接 #${via}）`);
  });
  log(`[mini] 单行短接头（只记，没改单行）：${made.length} 条 ${made.join('；')}`);
}
// 丁1a (ISSUES B170): infill houses standing in the water or on a building go. Last of all, on the houses as written,
// so that nothing else moves: the 公厕 and 岗亭 sites, the yard walls, trees, cars and the other houses' fronts were all
// laid out with these houses there (a pass before the streetscape moved signs, trees and walls town-wide, 丁1a gen 1).
// None is moved or added; a sign on a house that goes goes with it.
//  · Water: 1 m² or more of the footprint in a river, canal, moat or pond (waterPolys, and waterLines at their width:
//    the rivers drawn as lines never went into occ). A house with its back wall on the bank stays (枕河人家); a bank kept
//    open (2 m) would take some 1700 canal-side houses, 丁1a gen 1, left to the 主线.
//  · Buildings: 1 m² of the house's inside (0.3 m off its walls) 0.3 m or more inside a building (not in a courtyard's
//    hole, not an arcade over a lane, lf); of two houses so, the smaller goes. plausibility.mjs 填空屋压楼 measures the same.
{
  const H = [];
  for (let i = 0; i + 6 < infill.length; i += 7) H.push({ h: infill.slice(i, i + 7), why: null });
  // (丁2c: a house the 现实表's clearing kept (late) with no door on any wall — no front, its low 8 bits 0 — goes too:
  // 2b kept 344, 227 of them doorless (66%, the town 50%). First, so it stands in no other house's way below.)
  for (const q of H) if (infillLate.has(`${q.h[0]},${q.h[1]}`) && !(q.h[6] & 255)) q.why = '新留没门';
  const wetNow = new Raster(bounds, 0.5);
  for (const w of waterPolys) wetNow.fill([w.p, ...(w.hl ?? [])]);
  for (const l of waterLines) wetNow.strokeLine(l.p, l.w / 2);
  for (const q of H) {
    let n = 0;
    wetNow.scanRings([boxRing(...q.h.slice(0, 5))], (k) => { if (wetNow.a[k]) n++; });
    if (n * 0.25 >= 1) q.why = '压水';
  }
  const bg = new BoxGrid(40);
  for (const b of buildingsOut) {
    if (b.lf) continue;
    const R = unflat(b.p), xs = R.map((p) => p[0]), ys = R.map((p) => p[1]);
    bg.add(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), { R, holes: (b.hl ?? []).map(unflat) });
  }
  const insidePts = ([cx, cy, a, hl, hw]) => {
    const c = Math.cos(a), s = Math.sin(a), out = [];
    for (let u = -hl + 0.3 + 0.25; u < hl - 0.3; u += 0.5) for (let v = -hw + 0.3 + 0.25; v < hw - 0.3; v += 0.5) out.push([cx + u * c - v * s, cy + u * s + v * c]);
    return out;
  };
  const edgeD = (pt, R) => { let d = Infinity; for (let i = 0; i < R.length; i++) d = Math.min(d, closestOnSegment(pt[0], pt[1], ...R[i], ...R[(i + 1) % R.length])[2]); return d; };
  const inHouse = (pt, [cx, cy, a, hl, hw]) => { const c = Math.cos(a), s = Math.sin(a), dx = pt[0] - cx, dy = pt[1] - cy; return Math.abs(dx * c + dy * s) <= hl - 0.3 && Math.abs(-dx * s + dy * c) <= hw - 0.3; };
  for (const q of H) {
    if (q.why) continue;
    const P = insidePts(q.h);
    for (const { R, holes } of bg.near(q.h[0], q.h[1], Math.hypot(q.h[3], q.h[4]))) {
      if (P.filter((pt) => pointInRing(pt, R) && !holes.some((o) => pointInRing(pt, o)) && edgeD(pt, R) >= 0.3).length * 0.25 >= 1) { q.why = '压楼'; break; }
    }
  }
  const hg = new BoxGrid(20);
  for (const q of H) if (!q.why) hg.add(q.h[0] - q.h[3] - q.h[4], q.h[1] - q.h[3] - q.h[4], q.h[0] + q.h[3] + q.h[4], q.h[1] + q.h[3] + q.h[4], q);
  // (The smaller of the two goes; equal ones by where they stand, never by their place in the list, B134.)
  const before = (a, b) => a[3] * a[4] - b[3] * b[4] || a[0] - b[0] || a[1] - b[1];
  for (const q of H) {
    if (q.why) continue;
    const P = insidePts(q.h);
    for (const o of hg.near(q.h[0], q.h[1], q.h[3] + q.h[4])) {
      if (o === q || o.why || before(q.h, o.h) > 0 || P.filter((pt) => inHouse(pt, o.h)).length * 0.25 < 1) continue;
      q.why = '压填空屋'; break;
    }
  }
  const gone = H.filter((q) => q.why);
  // Signs on a house that goes (on its walls, 0.8 m, and no standing house or building nearer).
  const boxD = (x, y, [cx, cy, a, hl, hw]) => { const c = Math.cos(a), s = Math.sin(a), dx = x - cx, dy = y - cy, u = Math.abs(dx * c + dy * s) - hl, v = Math.abs(-dx * s + dy * c) - hw; return u <= 0 && v <= 0 ? -Math.min(-u, -v) : Math.hypot(Math.max(u, 0), Math.max(v, 0)); };
  const kept1a = new BoxGrid(20);
  for (const q of H) if (!q.why) kept1a.add(q.h[0] - 10, q.h[1] - 10, q.h[0] + 10, q.h[1] + 10, q);
  const gg = new BoxGrid(20);
  for (const q of gone) gg.add(q.h[0] - 10, q.h[1] - 10, q.h[0] + 10, q.h[1] + 10, q);
  let signsGone = 0;
  const S = street.signs;
  for (let i = S.length - 8; i >= 0; i -= 8) {
    const x = (S[i] + S[i + 2]) / 2, y = (S[i + 1] + S[i + 3]) / 2;
    let dGone = Infinity;
    for (const q of gg.near(x, y, 0)) dGone = Math.min(dGone, Math.abs(boxD(x, y, q.h)));
    if (dGone > 0.8) continue;
    let dKept = Infinity;
    for (const q of kept1a.near(x, y, 0)) dKept = Math.min(dKept, Math.abs(boxD(x, y, q.h)));
    for (const { R } of bg.near(x, y, 3)) dKept = Math.min(dKept, edgeD([x, y], R));
    if (dKept <= dGone) continue;
    S.splice(i, 8); signsGone++;
  }
  infill.length = 0;
  for (const q of H) if (!q.why) infill.push(...q.h);
  const by = {};
  for (const q of gone) by[q.why] = (by[q.why] ?? 0) + 1;
  log(`[mini] 填空屋让水和楼 (丁1a, B170)：拿掉 ${gone.length} 间 ${JSON.stringify(by)}，招牌跟着去 ${signsGone} 块`);
  log(`[mini] 丁1a 拿掉的填空屋：${gone.map((q) => `(${q.h[0]},${q.h[1]})${q.why}`).join(' ')}`);
}

const world = {
  meta: {
    ...core.meta,
    region: 'suzhou-mini',
    name: { zh: '苏州古城（缩小版）', en: 'Suzhou Old Town (compact)' },
    scale: SCALE,
    derivedFrom: core.meta.region,
    // (Which warp and core this map is of: the checks refuse a map, warp file and core file of different runs, T45.)
    // (And which generator code, and the tables as they were: miniWarp.mjs codeMismatch, tablesChanged, R9 T52.)
    build: { warpKey, coreHash, code: BUILD_CODE, tables: tableHashes(process.cwd()) },
  },
  bounds,
  spawn,
  boundary: boundaryOut,
  names,
  buildings: buildingsOut,
  cornerTaken,
  squeezedOut,
  tableDepth,
  infill,
  roads: kept,
  plazas,
  water: { polys: waterPolys, lines: waterLines },
  green,
  pois,
  signs: street.signs,
  signTexts: street.signTexts,
  signLooks: street.signLooks,
  trees: street.trees,
  lamps: street.lamps,
  vehicles: street.vehicles,
  busStops,
  gardenWalls,
  gardenGates,
  yardWalls,
  yardCement,
  amenities: estateFix,
  kitTexts,
  poles,
  sites,
  finds,
  streetWalls: frontage.walls,
  compoundGates: frontage.gates,
  estateGates,
  yellowBoxes,
  paintMarks,
  bridgeWalks,
  rowBoats,
  rockeries,
  mounds,
  lanterns,
  plantedBeds,
  cityWalls,
  cityWallStairs,
  cityGates,
  civic,
  duty,
  dutyCars,
  scenicGates,
  campusGates: sudaGate ? [sudaGate.x, sudaGate.y, sudaGate.ang, SUDA.drive, SUDA.court, SUDA.building.hl, SUDA.building.hw, nameIndex(SUDA.name)] : [],
  moatBridges,
  archways,
  templeHalls,
  ...(stationSquare ? { station: stationSquare } : {}),
};
// 丁1c (ISSUES B170, 用户 11-19): along the lanes and streets the gaps between one house and the next closed with a
// white yard wall and, on the longer ones, a yard door (lib/laneWalls.mjs), last of all on the map as written and only
// adding: the walls go on the end of yardWalls from yardLaneFrom on, their doors into yardGates. Kept off: the
// 现实表's rows that are not houses (空地, 停车场, 围挡, 巷口, 路口, walls, banks) to their depth and its houses set back
// 1.5 m or more to their line, OSM's open ground and compounds, the landmark patches and ranges, the town's edge.
// LANE_SIDE=1 writes what is kept off to data/cache/lane-side.json (offline tries).
{
  const TABLE_OPEN = { 河岸: 8, 桥: 8, 矮墙: 0, 漏窗墙: 0 };
  const rect = (q, d) => [q.F.at(q.u0 - 2, q.F.w0 - 1), q.F.at(q.u1 + 2, q.F.w0 - 1), q.F.at(q.u1 + 2, q.F.w0 + d), q.F.at(q.u0 - 2, q.F.w0 + d)].flat().map(r1);
  const keepOff = [];
  for (const q of frontageRows) {
    if (q.u1 - q.u0 <= 0.3) continue;
    if (q.r.类 !== '楼') keepOff.push(rect(q, (TABLE_OPEN[q.r.类] ?? 15) || (q.back == null ? 6 : Math.max(q.back - 1, 3))));
    else if (q.back != null && q.back >= 1.5) keepOff.push(rect(q, q.back - 0.3));
  }
  for (const p of openGroundRings(raw.elements, fromLonLat)) keepOff.push(p);
  for (const P of W.patches) {
    const ring = [], hx = (P.half[0] - P.round) * P.k, hy = (P.half[1] - P.round) * P.k, rd = P.round * P.k;
    for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]]) for (let a = a0; a <= a0 + 90; a += 15) { const t = (a * Math.PI) / 180; ring.push(r1(P.nc[0] + sx * hx + Math.cos(t) * rd), r1(P.nc[1] + sy * hy + Math.sin(t) * rd)); }
    keepOff.push(ring);
  }
  // (LANE_SIDE: the map as it stands here too, data/cache/lane-world.json, with the town's edge, to try laneWalls offline.)
  if (process.env.LANE_SIDE) {
    writeAtomic('data/cache/lane-side.json', JSON.stringify({ keepOff, ringT: unflat(boundaryOut) }));
    writeAtomic('data/cache/lane-world.json', JSON.stringify(world));
  }
  const ringT = unflat(boundaryOut);
  lap('laneWalls 巷边院墙和角墙');
  const lw = laneWalls(world, { landmarkAt: landmarkAt(world), keepOff, inTown: (x, y) => pointInRing([x, y], ringT) });
  // 丁2 ③ (丁1d's corner walls without its paving): where two fronts don't line up, an L after the walls above.
  const { corner, ...st1c } = lw.stats;
  world.yardLaneFrom = writeLaneWalls(world, [...lw.walls, ...lw.corners], r1);
  log(`[mini] 巷边院墙 (丁1c, B170)：${JSON.stringify(st1c)}；院墙段 ${world.yardLaneFrom} → ${world.yardWalls.length / 4}，院门 ${world.yardGates.length / 4}`);
  log(`[mini] 接不上的角墙 (丁2 ③, B170)：${JSON.stringify(corner)}`);
}
// The tour's landings (B126) must be on open ground: not in a house, a block or the water.
{
  const bad = [];
  for (let i = 0; i + 6 < scenicGates.length; i += 7) {
    const [sx, sy] = [scenicGates[i + 5], scenicGates[i + 6]], name = nameOf(scenicGates[i + 4]);
    const inBlock = buildingsOut.some((b) => pointInRing([sx, sy], unflat(b.p)));
    let inHouse = false;
    for (let k = 0; k + 6 < infill.length; k += 7) {
      const [cx, cy, ang, hl, hw] = infill.slice(k, k + 5);
      if (Math.abs(cx - sx) > 20 || Math.abs(cy - sy) > 20) continue;
      const dx = sx - cx, dy = sy - cy, u = dx * Math.cos(ang) + dy * Math.sin(ang), v = -dx * Math.sin(ang) + dy * Math.cos(ang);
      if (Math.abs(u) < hl && Math.abs(v) < hw) inHouse = true;
    }
    const wet = waterPolys.some((q) => pointInRing([sx, sy], unflat(q.p)));
    if (inBlock || inHouse || wet) bad.push(`${name}${inBlock ? '在楼里' : inHouse ? '在房子里' : '在水里'}`);
    // Nor the gate itself on the water or on a bridge (沧浪亭's had stood halfway along its bridge, 11-05).
    if (scenicGates[i + 3] !== 0) {
      const [gx, gy, ang] = scenicGates.slice(i, i + 3), ux = Math.cos(ang), uy = Math.sin(ang);
      let over = 0;
      for (let u = -3; u <= 3; u += 0.5) for (const w of [0.2, 1, 2]) {
        const x = gx + ux * u - uy * w, y = gy + uy * u + ux * w;
        // (On the bridge's deck, not just by its end where it comes ashore at the gate.)
        const onDeck = (r) => r.b && unflat(r.p).some((_, j, P) => {
          if (j + 1 >= P.length) return false;
          const [[ax, ay], [bx, by]] = [P[j], P[j + 1]], L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1, t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2;
          return t > 0.02 && t < 0.98 && closestOnSegment(x, y, ax, ay, bx, by)[2] < r.w / 2;
        });
        if (waterPolys.some((q) => pointInRing([x, y], unflat(q.p))) || kept.some(onDeck)) over++;
      }
      if (over) bad.push(`${name}的门压在水上或桥上（${over} 点）`);
    }
  }
  log(`[mini] 景区大门 (B126): ${scenicGates.length / 7} 处落点${bad.length ? `，不对：${bad.join('、')}` : '，都在空地上'}`);
}
// (Every lane registered with a key of its own (sk: 无名路.tsv, extra-ways, T44) is in the map: a table is kept on it.)
{
  const have = new Set(world.roads.map((r) => r.sk).filter(Boolean));
  const lost = [...new Set(core.roads.filter((r) => r.sk && !have.has(r.sk) && midInTown(r)).map((r) => r.sk))];
  log(`[mini] 登记的无名路：缩小版里 ${have.size} 条${lost.length ? `，丢了 ${lost.length} 条：${lost.join('、')}` : '，一条没丢'}`);
}
// «转角楼占了» for every 楼 row that comes out of the build with no house of its own, whatever the way (碎段不盖, 挤没, its
// house taken off by a later pass, …), where another table's house stands over its middle: the same cornerHousesOn test
// frontage-check asks of a row without a house, on the final map. Only the «nothing free» exit had recorded it, and
// the check reported 10 rows «build-mini 没记「转角楼占了」» whose corner house build-mini's own test found (R6, B153).
// A row whose own house stands anywhere is left alone: the check judges that house. CORNER_LATE=0 leaves it out.
if (process.env.CORNER_LATE !== '0') {
  const had = new Set(cornerTaken), own = new Set(buildingsOut.filter((b) => b.tr && b.tc).map((b) => `${b.tc}-${b.tr}`)), late = [];
  for (const row of frontageRows) {
    if (row.r.类 !== '楼' || row.front == null) continue;
    const key = `${row.cell}-${row.road}:${row.r.line}`;
    if (had.has(key) || own.has(key)) continue;
    const theirs = buildingsOut.filter((b) => b.tr && !(b.tc === row.cell && b.tr.startsWith(`${row.road}:`))).map((b) => b.p);
    if (!cornerHousesOn(row.F, row.cu[0], row.cu[1], row.front, theirs).length) continue;
    cornerTaken.push(key);
    late.push(`${key}（${row.why ?? '没盖'}）`);
  }
  log(`[mini] 没盖自己楼、转角楼站在中段的行记「转角楼占了」(B153)：${late.length} 行${late.length ? `：${late.join('、')}` : ''}`);
  log(`[mini] 绿篱灌木退离车行道 (B153)：${hedgeBack} 棵`);
}
// 按面分墙和檐 (B151): a house another street's 现实表 row built (b.tr) stands in this street's rows too — a corner house,
// a house through the block — and each of its walls is as the table of the street it faces has it: the walls facing a
// row of another street's table get that row's 墙 and 檐 (b.fw [edge, wall code (FACE_WALLS, 0 its own), eave bits (-1
// its own)] …), on the frames frontage-check finds the rows by (lib/frontageCheck.mjs tableRowFrames), which then judges
// the row's 墙 and 檐 on the wall facing it. Not the walls that face the row that built it more squarely, nor a row of
// the same street's table of the next cell (one wall, the conflict list's). Every row whose band the house stands in,
// first row or not: more than the check reads, never less.
if (FRONTAGE_TABLES.length) {
  const { giveFaces, settleFaces } = await import('./lib/frontageCheck.mjs');
  lap('giveFaces settleFaces');
  const f = giveFaces(world, PANO_CORE, FRONTAGE_TABLES);
  const st = settleFaces(world, PANO_CORE, FRONTAGE_TABLES);
  log(`[mini] 按面分墙和檐 (B151)：${f.houses} 栋楼 ${f.walls} 面照所临街的现实表行${f.clash ? `；同一面两行记得不一样 ${f.clash} 处（照先到的）` : ''}${f.lostMain.length ? `；朝这条街最正的那面更朝盖楼那条街，没给 ${f.lostMain.length} 处：${f.lostMain.slice(0, 12).join('、')}` : ''}`);
  log(`[mini] 按面分墙和檐，照核对改 (B151)：核对查的 ${st.judged} 面里改了 ${st.set} 面${st.clashes.length ? `；两行记得不一样 ${st.clashes.length} 面（进转角冲突）：${st.clashes.slice(0, 12).join('、')}` : ''}`);
}
// The street's edge last (R77 r12, lib/kerbBand.mjs): cars standing out in the lanes or leaving under 2.5 m, the low kerb
// railing's gaps at the trees, the street trees out of the walking band and off the fixtures, on the game's geometry.
{
  const { kerbBand } = await import('./lib/kerbBand.mjs');
  lap('kerbBand 路缘带');
  const kb = kerbBand(world);
  log(`[mini] 路缘带排位 (R77)：${JSON.stringify(kb.counts)}`);
  for (const line of kb.log) log(`[mini]   ${line}`);
}
// 丁2 (ISSUES B170): no tree or shrub stands in a building or 填空屋 as the map ends (invariants.mjs 树在楼里, check 5):
// the estates' hedge shrubs (civicTrees, planted along their yard walls) had been put down before the 现实表's houses
// came on them, and a few street and yard trees under blocks laid after them; 147 in all. Same reading as the check:
// the middle inside the footprint, not in a courtyard's hole nor under an arcade (lf), more than 0.3 m in from the walls.
{
  const G = 10, grid = new Map(), put = (x0, y0, x1, y1, v) => { for (let gx = Math.floor(x0 / G); gx <= Math.floor(x1 / G); gx++) for (let gy = Math.floor(y0 / G); gy <= Math.floor(y1 / G); gy++) { const k = gx + ',' + gy; (grid.get(k) ?? grid.set(k, []).get(k)).push(v); } };
  const segD = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0; return Math.hypot(x - ax - u * dx, y - ay - u * dy); };
  for (const b of world.buildings) {
    if (b.lf) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < b.p.length; k += 2) { x0 = Math.min(x0, b.p[k]); x1 = Math.max(x1, b.p[k]); y0 = Math.min(y0, b.p[k + 1]); y1 = Math.max(y1, b.p[k + 1]); }
    put(x0, y0, x1, y1, { b });
  }
  for (let k = 0; k + 6 < world.infill.length; k += 7) { const h = world.infill.slice(k, k + 5), r = h[3] + h[4]; put(h[0] - r, h[1] - r, h[0] + r, h[1] + r, { h }); }
  const inside = (x, y) => (grid.get(Math.floor(x / G) + ',' + Math.floor(y / G)) ?? []).some(({ b, h }) => {
    if (h) { const [cx, cy, a, hl, hw] = h, c = Math.cos(a), s = Math.sin(a), dx = x - cx, dy = y - cy; return Math.abs(dx * c + dy * s) < hl - 0.3 && Math.abs(-dx * s + dy * c) < hw - 0.3; }
    const P = unflat(b.p);
    if (!pointInRing([x, y], P) || (b.hl ?? []).some((q) => pointInRing([x, y], unflat(q)))) return false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (segD(x, y, P[j][0], P[j][1], P[i][0], P[i][1]) <= 0.3) return false;
    return true;
  });
  const T = world.trees, keptT = [];
  let shrubs = 0, others = 0;
  for (let i = 0; i + TREE_STRIDE - 1 < T.length; i += TREE_STRIDE) {
    if (inside(T[i], T[i + 1])) { if (T[i + 3] === TREE.SHRUB) shrubs++; else others++; continue; }
    for (let k = 0; k < TREE_STRIDE; k++) keptT.push(T[i + k]);
  }
  T.length = keptT.length;
  for (let i = 0; i < keptT.length; i++) T[i] = keptT[i];
  log(`[mini] 树让楼 (丁2, B170)：楼和填空屋里的灌木去 ${shrubs} 棵、树去 ${others} 棵`);
}
log(`[mini] 耗时 现实表行内 (丁2b，秒)：${JSON.stringify(Object.fromEntries(Object.entries(rowT).map(([k, v]) => [k, k === 'rows' ? v : +(v / 1000).toFixed(1)])))}`);
log(`[mini] 照表清地裁短 (丁2 ①, B170)：${JSON.stringify(trimStats)}${TRIM_ROWS ? '' : '（TRIM_ROWS=0，没裁）'}`);
if (D2_CLEAR) writeAtomic(process.env.D2_DUMP, JSON.stringify(D2_CLEAR));
lap('序列化写盘');
const json = JSON.stringify(world);
log(`[mini] R9 各类改动计数: ${JSON.stringify(R9)}`);
writeAtomic(OUT, json);
log(`[mini] bounds ${Math.round(bounds.maxX - bounds.minX)} x ${Math.round(bounds.maxY - bounds.minY)} m; buildings ${buildingsOut.length}, houses ${infill.length / 7}, roads ${kept.length}, pois ${pois.length}`);
log(`[mini] spawn ${JSON.stringify(spawn)}; wrote ${OUT} (${(json.length / 1024).toFixed(0)} KB)`);

// 不变量 (scripts/invariants.mjs, sweep-plan 第 2 步, ISSUES T34): checked on the map just written, a dozen seconds; every
// place not in scripts/known-spots.json printed. (NO_INVARIANTS=1 skips it, e.g. DICE_DROP runs.)
lap('不变量');
if (!process.env.NO_INVARIANTS) {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync('node', ['scripts/invariants.mjs', '--json'], { encoding: 'utf8', maxBuffer: 1 << 26 });
  let J = null;
  try { J = JSON.parse(r.stdout); } catch { /* reported below */ }
  if (!J) log(`[mini] 不变量没跑完：${(r.stderr || '').slice(-300)}`);
  else {
    // The whole list of places not in known-spots, written every run with the run before kept beside it, and what is
    // new and what has gone by place (category and rounded position) printed: no comparing logs by hand, whose ✗ lines
    // stop at 40 (R68).
    const { existsSync, mkdirSync, renameSync, writeFileSync } = await import('node:fs');
    const dir = 'data/cache/invariants', cur = `${dir}/last.json`, prev = `${dir}/prev.json`;
    mkdirSync(dir, { recursive: true });
    const before = existsSync(cur) ? JSON.parse(readFileSync(cur, 'utf8')) : null;
    if (before) renameSync(cur, prev);
    const spots = J.spots.filter((s) => !s.known).map((s) => ({ cat: s.cat, at: `(${Math.round(s.x)},${Math.round(s.y)})`, what: s.what ?? '' }));
    writeFileSync(cur, JSON.stringify({ build: new Date().toISOString(), new: J.new, known: J.known, spots }, null, 1));
    for (const s of spots.slice(0, 40)) log(`[mini] ✗ ${s.cat} ${s.at} ${s.what}`.slice(0, 260));
    log(`[mini] 不变量：${J.new} 处新问题（白名单 ${J.known} 处），${(J.seconds ?? 0).toFixed?.(1) ?? J.seconds} 秒；全量清单 ${cur}`);
    if (before) {
      // (By category and place, a spot within 1.5 m of one before the same one: the rounding moves a fixture's metre
      // (456,742 → 456,741) and the summary categories list the others in their text. The text is printed only where it
      // says what stands there, not a list of places.)
      const { invariantDiff } = await import('./lib/invariantDiff.mjs');
      const { added, gone } = invariantDiff(before.spots, spots);
      const say = (s) => `${s.cat} ${s.at}${s.what && !s.what.startsWith('(') ? ` ${s.what}` : ''}`.slice(0, 120);
      log(`[mini] 不变量比上一次生成：新增 ${added.length} 处${added.length ? `：${added.map(say).join('；')}` : ''}；消失 ${gone.length} 处${gone.length ? `：${gone.map(say).join('；')}` : ''}`);
    }
  }
}

// 现实表核对 (lib/frontageCheck.mjs, sweep-plan 第 4 步): every table built above checked on the map just written, so a
// row the build couldn't lay out shows here, not at the gate a day later. (NO_FRONTAGE_CHECK=1 skips it.)
/** Each table's check on this run: '<cell>-<road>' and '<cell>-<road>-路面' → report, for the 回退 section below (T45). */
const tableReps = new Map();
lap('现实表核对及以后');
if (!process.env.NO_FRONTAGE_CHECK && FRONTAGE_TABLES.length) {
  const { checkTable } = await import('./lib/frontageCheck.mjs');
  // (新口径 T57: 不对 the rows with a hard problem, the old count beside; lib/rowGrade.mjs.)
  const { gradeReport } = await import('./lib/rowGrade.mjs');
  // (The real map as frontage-check reads it, not this script's copy, which the build may have changed.)
  const { core: realCore } = await import('./lib/baiduPano.mjs');
  const written = JSON.parse(json);
  let all = 0, hard = 0;
  for (const [cell, road] of FRONTAGE_TABLES) {
    const rep = checkTable(written, realCore, cell, road);
    if (rep.error) { log(`[mini] 现实表 ${cell}-${road}：读不了：${rep.error}`); continue; }
    gradeReport(rep, false, written, realCore);
    hard += rep.bad; all += rep.badAll;
    tableReps.set(`${cell}-${road}`, rep);
    log(`[mini] 现实表 ${cell}-${road}：对 ${rep.ok} 行、不对 ${rep.bad} 行（硬；旧口径不对 ${rep.badAll}）${rep.nodata ? `、无资料 ${rep.nodata} 行` : ''}`);
    for (const x of rep.results.filter((x) => !x.okAll).slice(0, 30)) log(`[mini]   第 ${x.line} 行 ${x.侧} ${x.x从}..${x.x到} ${x.类}：${x.problems.map((p) => `${p.项} 表「${p.表}」游戏「${p.游戏}」${p.硬 ? '（硬）' : '（软）'}`).join('；')}`);
  }
  log(`[mini] 现实表合计：不对 ${hard} 行（硬），旧口径不对 ${all} 行`);
  // 转角冲突 (T47): one house two tables' 楼 rows both stand over, written down differently; printed only (the whole
  // list: node scripts/table-conflicts.mjs).
  const { conflictLine, tableConflicts } = await import('./lib/tableConflicts.mjs');
  const clash = tableConflicts(written, tableReps);
  log(`[mini] 转角冲突（同一栋楼两张现实表记得不一样）：${clash.length} 处${clash.length ? '，前 10 处（全部：node scripts/table-conflicts.mjs）' : ''}`);
  for (const c of clash.slice(0, 10)) log(`[mini]   ${conflictLine(c)}`);
}
// 路面表核对 (lib/roadCheck.mjs, sweep-plan 第 9 步): every docs/sweep/<cell>-<road>-路面.tsv on the map just written. Not
// built from yet (第 9 步 第三项), so a row not right says what the road data lacks. (NO_FRONTAGE_CHECK=1 skips it too.)
const ROAD_TABLES = readdirSync('docs/sweep').map((f) => f.match(ROAD_TABLE_RE)).filter(Boolean).map((m) => [m[1], m[2]]);
if (!process.env.NO_FRONTAGE_CHECK && ROAD_TABLES.length) {
  const { checkRoadTable } = await import('./lib/roadCheck.mjs');
  const { gradeReport } = await import('./lib/rowGrade.mjs');
  const { core: realCore } = await import('./lib/baiduPano.mjs');
  const written = JSON.parse(json);
  let all = 0, hard = 0, ways = 0;
  for (const [cell, road] of ROAD_TABLES) {
    const rep = checkRoadTable(written, realCore, cell, road);
    if (rep.error) { log(`[mini] 路面表 ${cell}-${road}：读不了：${rep.error}`); continue; }
    gradeReport(rep, true, written, realCore);
    hard += rep.bad; all += rep.badAll; ways += rep.oneWays?.length ?? 0;
    for (const w of rep.oneWays ?? []) log(`[mini]   单行 ${w.from}..${w.to} 往${w.dir}：游戏${w.game}`);
    tableReps.set(`${cell}-${road}-路面`, rep);
    log(`[mini] 路面表 ${cell}-${road}：对 ${rep.ok} 行、不对 ${rep.bad} 行（硬；旧口径不对 ${rep.badAll}）${rep.nodata ? `、无资料 ${rep.nodata} 行` : ''}${rep.elsewhere ? `、见邻格 ${rep.elsewhere} 行` : ''}`);
    for (const x of rep.results.filter((x) => !x.okAll).slice(0, 30)) log(`[mini]   第 ${x.line} 行 ${x.类} ${x.x从}..${x.x到}：${x.problems.map((p) => `${p.项} 表「${p.表}」游戏「${p.游戏}」${p.硬 ? '（硬）' : '（软）'}`).join('；')}`);
  }
  log(`[mini] 路面表合计：不对 ${hard} 行（硬），单行不对 ${ways} 行，旧口径不对 ${all} 行`);
}
// 已过关格回退 (T45): the ✓ cells' tables against what they checked to at the gate (data/cache/sweep/<格>/gate-baseline.json),
// on this run's own map, warp and core. Printed only: npm run check's sweep-gate fails on them. Tables edited since take
// the baseline again; tables a stricter rule asks for (T44) are listed apart.
if (!process.env.NO_FRONTAGE_CHECK) {
  const { gateRegressions } = await import('./lib/sweepGate.mjs');
  const reg = gateRegressions(process.cwd(), { m: JSON.parse(json), reps: tableReps });
  if (reg.mixed) log(`[mini] 已过关格回退：没比，${reg.mixed}`);
  else if (reg.cells.length) {
    log(`[mini] 已过关格（${reg.cells.join('、')}）回退：${reg.regress.length} 行${reg.regress.length ? '（npm run check 的 sweep-gate 会拦）' : ''}`);
    for (const r of reg.regress.slice(0, 40)) log(`[mini]   回退 ${r}`);
    log(`[mini] 已过关格旧口径回退（只打印，T57）：${reg.regressAll.length} 行${reg.regressAll.length ? `：${reg.regressAll.slice(0, 20).join('；')}` : ''}`);
    for (const r of reg.rebased) log(`[mini]   ${r}`);
    if (reg.missing.length) log(`[mini] 已过关格缺表（规矩变严，T44，不算回退）${reg.missing.length} 条：${reg.missing.join('；')}`);
  }
}
lap('结束');
