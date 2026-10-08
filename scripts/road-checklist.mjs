// The town-wide road checklist (docs/road-checklist.md, ROADMAP「全城逐条」):
// every named road of the compact map with its kind, a point to look up in
// 百度全景, and hints from comparing it with the real map (suzhou-core.json):
// bearing off by more than a few degrees, junctions with named roads that the
// game lacks or has extra, and open problems in ISSUES「待办」that name it.
// Only junctions inside the moat are compared (outside it the compact map is
// just scenery). Phase 2 adds the game's cross-section of each road (游戏断面)
// to hold against the panorama, phase 3 what stands along it (游戏沿街), phase 4
// its street furniture and planting (游戏设施). The hand-filled columns (新旧档,
// 走向, 类别, 连接, 日期, 备注, 现实断面, 断面, 断面日期, 现实沿街, 房子, 房子日期,
// 现实设施, 设施, 设施日期) are kept when the file is regenerated.
//
//   node scripts/road-checklist.mjs

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { BoxGrid, closestOnSegment, pointInRing, unflat } from './lib/geometry.mjs';
import { walkOf } from './lib/roadStandard.mjs';
import { STYLE } from './lib/streetscape.mjs';

const OUT = 'docs/road-checklist.md';
const core = JSON.parse(readFileSync('data/suzhou-core.json', 'utf8'));
const mini = JSON.parse(readFileSync('public/data/suzhou-mini.json', 'utf8'));

const KIND = ['大马路', '小马路', '小巷', '步行街', '石板路', '老巷'];
const ORDER = ['大马路', '小马路', '步行街', '石板路', '老巷', '小巷', '人行小路'];
const CLASS = ['主干', '次干', '支路', '步行', '小路'];
/** Bearing differences above this (degrees) are flagged. */
const BEARING_TOL = 8;

// ---------- coordinates: core local metres -> WGS84 -> GCJ-02 -> BD-09 ----------

const { south, west, north, east } = core.meta.bbox;
const lat0 = (south + north) / 2, lon0 = (west + east) / 2;
const phi = (lat0 * Math.PI) / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
const M_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);

function wgsToGcj(lon, lat) {
  const a = 6378245.0, ee = 0.00669342162296594323;
  const x = lon - 105, y = lat - 35;
  let dLat = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  dLat += ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3;
  dLat += ((20 * Math.sin(y * Math.PI) + 40 * Math.sin((y / 3) * Math.PI)) * 2) / 3;
  dLat += ((160 * Math.sin((y / 12) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30)) * 2) / 3;
  let dLon = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  dLon += ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3;
  dLon += ((20 * Math.sin(x * Math.PI) + 40 * Math.sin((x / 3) * Math.PI)) * 2) / 3;
  dLon += ((150 * Math.sin((x / 12) * Math.PI) + 300 * Math.sin((x / 30) * Math.PI)) * 2) / 3;
  const rad = (lat / 180) * Math.PI;
  let magic = Math.sin(rad);
  magic = 1 - ee * magic * magic;
  const sq = Math.sqrt(magic);
  dLat = (dLat * 180) / (((a * (1 - ee)) / (magic * sq)) * Math.PI);
  dLon = (dLon * 180) / ((a / sq) * Math.cos(rad) * Math.PI);
  return [lon + dLon, lat + dLat];
}
function gcjToBd(lon, lat) {
  const xp = (Math.PI * 3000) / 180;
  const z = Math.sqrt(lon * lon + lat * lat) + 0.00002 * Math.sin(lat * xp);
  const t = Math.atan2(lat, lon) + 0.000003 * Math.cos(lon * xp);
  return [z * Math.cos(t) + 0.0065, z * Math.sin(t) + 0.006];
}
const toBd = (x, y) => gcjToBd(...wgsToGcj(lon0 + x / M_LON, lat0 + y / M_LAT));

// ---------- per-map analysis ----------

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

const segLen = (p, i) => Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);

/**
 * Per road name: length per kind, length-weighted axial bearing of the part
 * inside the town, and the names of the roads it meets inside the town.
 */
function analyse(world, town, tol) {
  const nameOf = (n) => (n != null && n >= 0 ? world.names[n] : '');
  const inside = (x, y) => pointInRing([x, y], town);
  const by = new Map();
  const get = (name) => {
    if (!by.has(name)) by.set(name, { name, len: 0, inLen: 0, kinds: new Map(), classes: new Map(), oneway: 0, c: 0, s: 0, meets: new Set(), roads: [] });
    return by.get(name);
  };
  const grid = new BoxGrid(30);
  for (const r of world.roads) {
    const name = nameOf(r.n);
    if (!name) continue;
    const a = get(name);
    a.roads.push(r);
    const kind = r.k === 4 ? '人行小路' : KIND[r.s ?? r.k];
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const L = segLen(r.p, i);
      a.len += L;
      a.kinds.set(kind, (a.kinds.get(kind) ?? 0) + L);
      a.classes.set(r.k, (a.classes.get(r.k) ?? 0) + L);
      if (r.o) a.oneway += L;
      const [ax, ay, bx, by_] = r.p.slice(i, i + 4);
      if (inside((ax + bx) / 2, (ay + by_) / 2)) {
        a.inLen += L;
        // Axial bearing: double the angle so opposite directions add up.
        const t = 2 * Math.atan2(by_ - ay, bx - ax);
        a.c += L * Math.cos(t);
        a.s += L * Math.sin(t);
      }
      grid.add(Math.min(ax, bx) - tol, Math.min(ay, by_) - tol, Math.max(ax, bx) + tol, Math.max(ay, by_) + tol, [ax, ay, bx, by_, name]);
    }
  }
  // Two roads meet where a vertex of one lies on the other.
  for (const a of by.values()) {
    for (const r of a.roads) {
      for (let i = 0; i < r.p.length; i += 2) {
        const x = r.p[i], y = r.p[i + 1];
        if (!inside(x, y)) continue;
        for (const s of grid.near(x, y, tol)) {
          if (s[4] === a.name || a.meets.has(s[4])) continue;
          if (closestOnSegment(x, y, s[0], s[1], s[2], s[3])[2] <= tol) {
            a.meets.add(s[4]);
            get(s[4]).meets.add(a.name);
          }
        }
      }
    }
  }
  for (const a of by.values()) {
    a.inTown = a.c * a.c + a.s * a.s > 0;
    a.bearing = (((Math.atan2(a.s, a.c) / 2) * 180) / Math.PI + 180) % 180;
    // One-way length travelling either way along the road's axis: both ways means a divided road.
    const t = Math.atan2(a.s, a.c) / 2, ux = Math.cos(t), uy = Math.sin(t);
    a.travel = 0;
    for (const r of a.roads) {
      if (!r.o) continue;
      for (let i = 0; i + 3 < r.p.length; i += 2) a.travel += r.o * ((r.p[i + 2] - r.p[i]) * ux + (r.p[i + 3] - r.p[i + 1]) * uy);
    }
  }
  return by;
}

/** The point halfway along a name's longest polyline (preferring one inside the town). */
function midpoint(roads, town) {
  const lenOf = (r) => { let L = 0; for (let i = 0; i + 3 < r.p.length; i += 2) L += segLen(r.p, i); return L; };
  const inTown = roads.filter((r) => pointInRing([r.p[0], r.p[1]], town) || pointInRing([r.p[r.p.length - 2], r.p[r.p.length - 1]], town));
  const pool = inTown.length ? inTown : roads;
  const r = pool.reduce((best, x) => (lenOf(x) > lenOf(best) ? x : best));
  let half = lenOf(r) / 2;
  for (let i = 0; i + 3 < r.p.length; i += 2) {
    const L = segLen(r.p, i);
    if (half <= L) {
      const t = L ? half / L : 0;
      return [r.p[i] + (r.p[i + 2] - r.p[i]) * t, r.p[i + 1] + (r.p[i + 3] - r.p[i + 1]) * t];
    }
    half -= L;
  }
  return [r.p[0], r.p[1]];
}

const coreTown = joinLines(core.water.lines.filter((l) => core.names[l.n] === '外城河'));
const miniTown = unflat(mini.boundary);
const real = analyse(core, coreTown, 0.5);
const game = analyse(mini, miniTown, 1.5);

// ---------- the game's cross-section (phase 2) ----------

const m1 = (v) => (Math.round(v * 10) / 10).toString();
/** One road's cross-section as the game draws it (src/world/markings.ts, pavements.ts; docs/road-standard.md). */
function section(r) {
  if (r.k === 4 && r.s === undefined) return `人行小路 ${m1(r.w)} m`;
  const kind = KIND[r.s];
  if (r.s >= 3) return `${kind} ${m1(r.w)} m，铺到墙`;
  const parts = [];
  if (r.o) {
    // One carriageway of a divided road: lanes, then what lies along its kerb, then across the middle.
    const motor = r.w - (r.f ?? 0) - (r.v ?? 0);
    parts.push(`每幅 ${m1(r.w)} m：机动 ${Math.max(1, Math.floor(motor / 3.2))} 道`);
    if (r.f) parts.push(`非机 ${m1(r.f)}${r.v ? `，绿带 ${m1(r.v)}` : r.fp ? '，画线' : '，栏杆'}`);
    if (r.kp) parts.push(r.kp === 2 ? '路缘护栏' : '路缘花箱');
    const MEDIAN = { 1: '中央护栏', 2: '黄双线', 3: '花箱护栏' };
    if (r.m) parts.push(MEDIAN[r.m]);
    if (r.g) parts.push('中间一侧草地（河边）');
  } else {
    const half = r.w / 2;
    if (r.s === 2) parts.push(`${m1(r.w)} m，无中线`);
    else if (r.s === 1 && r.w >= 10.5) parts.push(`双向 ${m1(r.w)} m，${r.w >= 12 ? '黄双线' : '黄单线'}，每向 1 道＋非机线`);
    else parts.push(`双向 ${m1(r.w)} m，${r.w >= 12 ? '黄双线' : '黄单线'}，每向 ${Math.max(1, Math.floor(half / 3.2))} 道`);
  }
  if (r.u) parts.push(`下穿 ${m1(r.u)} m`);
  const walk = walkOf(r);
  parts.push(walk ? `人行道 ${m1(walk)}` : '无人行道');
  if (r.rv) parts.push('人行道外是河');
  return parts.join('；');
}

/** The cross-section of most of a road's length in town (or anywhere), and how many others it has. */
function sectionOf(roads, town) {
  const by = new Map();
  const inTown = roads.some((r) => pointInRing([r.p[0], r.p[1]], town));
  for (const r of roads) {
    if (inTown && !pointInRing([r.p[0], r.p[1]], town) && !pointInRing([r.p[r.p.length - 2], r.p[r.p.length - 1]], town)) continue;
    let L = 0;
    for (let i = 0; i + 3 < r.p.length; i += 2) L += segLen(r.p, i);
    const k = section(r);
    by.set(k, (by.get(k) ?? 0) + L);
  }
  const list = [...by].sort((a, b) => b[1] - a[1]);
  if (!list.length) return '';
  const total = list.reduce((t, [, L]) => t + L, 0);
  const others = list.slice(1).filter(([, L]) => L > 0.1 * total);
  return list[0][0] + (others.length ? `（另有 ${others.map(([k, L]) => `${k} ${Math.round(L)} m`).join('；')}）` : '');
}

// ---------- what stands along the road (phase 3) ----------

// Every building and generated house of the compact map as a ring, with its style and name.
const fabricRings = mini.buildings.map((b) => ({ p: b.p, s: b.s, name: b.n != null ? mini.names[b.n] : '' }));
for (let i = 0; i + 6 < mini.infill.length; i += 7) {
  const [cx, cy, a, hl, hw] = mini.infill.slice(i, i + 5), c = Math.cos(a), sn = Math.sin(a), p = [];
  for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) p.push(cx + u * c - v * sn, cy + u * sn + v * c);
  fabricRings.push({ p, s: -1, name: '' });
}
const fabricGrid = new BoxGrid(30);
fabricRings.forEach((b, i) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < b.p.length; k += 2) { x0 = Math.min(x0, b.p[k]); x1 = Math.max(x1, b.p[k]); y0 = Math.min(y0, b.p[k + 1]); y1 = Math.max(y1, b.p[k + 1]); }
  fabricGrid.add(x0, y0, x1, y1, i);
});
const signMid = [];
for (let i = 0; i + 7 < mini.signs.length; i += 8) signMid.push([(mini.signs[i] + mini.signs[i + 2]) / 2, (mini.signs[i + 1] + mini.signs[i + 3]) / 2]);
const signGrid = new BoxGrid(30);
signMid.forEach(([x, y], i) => signGrid.add(x, y, x, y, i));
const STYLE_NAME = { [STYLE.TRADITIONAL]: '老式', [STYLE.MODERN]: '现代', [STYLE.COMMERCIAL]: '商场', [STYLE.TEMPLE]: '寺庙', [STYLE.PAGODA]: '塔', [STYLE.MUSEUM]: '博物馆', [STYLE.STATION]: '车站', [STYLE.GARDEN]: '园林', [STYLE.PAVILION]: '亭', [-1]: '生成小屋' };
/**
 * What stands along a road inside the town in the game: the buildings within reach of its line (the
 * back of the pavement and 3 m more), by style; the shop signs on them; the named ones.
 */
function frontageOf(roads, town) {
  const seen = new Set(), signs = new Set();
  for (const r of roads) {
    const reach = r.w / 2 + walkOf(r) + 3;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const [ax, ay, bx, by] = r.p.slice(i, i + 4);
      if (!pointInRing([(ax + bx) / 2, (ay + by) / 2], town)) continue;
      const L = Math.hypot(bx - ax, by - ay);
      for (let t = 0; t <= L; t += 3) {
        const x = ax + ((bx - ax) * t) / (L || 1), y = ay + ((by - ay) * t) / (L || 1);
        for (const k of fabricGrid.near(x, y, reach)) {
          if (seen.has(k)) continue;
          const p = fabricRings[k].p;
          for (let j = 0; j < p.length; j += 2) {
            const q = (j + 2) % p.length;
            if (closestOnSegment(x, y, p[j], p[j + 1], p[q], p[q + 1])[2] <= reach) { seen.add(k); break; }
          }
        }
        for (const k of signGrid.near(x, y, reach + 1)) if (Math.hypot(signMid[k][0] - x, signMid[k][1] - y) <= reach + 1) signs.add(k);
      }
    }
  }
  if (!seen.size) return '';
  const by = new Map(), named = [];
  for (const k of seen) {
    const b = fabricRings[k];
    by.set(b.s, (by.get(b.s) ?? 0) + 1);
    if (b.name && !named.includes(b.name)) named.push(b.name);
  }
  const kinds = [...by].sort((a, b) => b[1] - a[1]).map(([st, n]) => `${STYLE_NAME[st] ?? st} ${n}`).join('、');
  return `${seen.size} 栋（${kinds}）；店招 ${signs.size}${named.length ? `；有名：${named.slice(0, 6).join('、')}${named.length > 6 ? ` 等 ${named.length}` : ''}` : ''}`;
}

// ---------- what stands on its pavements (phase 4) ----------

/** Points of the data's flat arrays in a grid: index of each item's first number. */
function pointGrid(arr, stride) {
  const g = new BoxGrid(30);
  for (let i = 0; i + stride - 1 < arr.length; i += stride) g.add(arr[i], arr[i + 1], arr[i], arr[i + 1], i);
  return g;
}
const treeGrid = pointGrid(mini.trees ?? [], 4), lampGrid = pointGrid(mini.lamps ?? [], 3), lanternGrid = pointGrid(mini.lanterns ?? [], 3);
const stopGrid = pointGrid(mini.busStops ?? [], 6), vehicleGrid = pointGrid(mini.vehicles ?? [], 5);
const TREE_NAME = { 0: '香樟', 1: '悬铃木', 2: '垂柳', 3: '桂花', 4: '松', 5: '竹', 6: '槭', 7: '银杏', 8: '灌木', 9: '盆栽', 12: '花箱', 13: '银杏', 14: '银杏' };
const VEHICLE_NAME = { 0: '汽车', 1: '电动车', 3: '单车' };
const MEDIAN = { 1: '中央钢护栏', 2: '中央双黄线', 3: '中央花箱护栏' };
/**
 * The street furniture and planting along a road inside the town in the game: the trees (by kind), lamps, lanterns,
 * bus stops and parked vehicles on its carriageway and pavements (within the half width and the pavement, and 1 m
 * more); what divides the carriageways and the non-motor lanes. (The planted belts' trees and lamps, the stone balls,
 * fences and hedges the game lays out as it loads are not in the data: only whether there is a belt and its tree.)
 */
function facilitiesOf(roads, town) {
  // Seen trees, lamps, lanterns, bus stops, parked vehicles (by their index in the data).
  const trees = new Map(), seen = [new Set(), new Set(), new Set(), new Set(), new Set()];
  const rails = new Set();
  const near = (grid, arr, x, y, reach, set, fn) => {
    for (const i of grid.near(x, y, reach)) if (!set.has(i) && Math.hypot(arr[i] - x, arr[i + 1] - y) <= reach) { set.add(i); fn?.(i); }
  };
  for (const r of roads) {
    const reach = r.w / 2 + walkOf(r) + 1;
    let inside = false;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const [ax, ay, bx, by] = r.p.slice(i, i + 4);
      if (!pointInRing([(ax + bx) / 2, (ay + by) / 2], town)) continue;
      inside = true;
      const L = Math.hypot(bx - ax, by - ay);
      for (let t = 0; t <= L; t += 2) {
        const x = ax + ((bx - ax) * t) / (L || 1), y = ay + ((by - ay) * t) / (L || 1);
        near(treeGrid, mini.trees, x, y, reach, seen[0], (k) => { const n = TREE_NAME[mini.trees[k + 3]] ?? '树'; trees.set(n, (trees.get(n) ?? 0) + 1); });
        near(lampGrid, mini.lamps, x, y, reach, seen[1]);
        near(lanternGrid, mini.lanterns ?? [], x, y, reach, seen[2]);
        near(stopGrid, mini.busStops ?? [], x, y, reach + 3, seen[3]);
        near(vehicleGrid, mini.vehicles, x, y, reach, seen[4]);
      }
    }
    if (!inside) continue;
    if (r.m) rails.add(MEDIAN[r.m]);
    if (r.v) rails.add(`机非绿化带${r.vt != null ? `（${TREE_NAME[r.vt] ?? '树'}）` : ''}`);
    else if (r.f) rails.add(r.fp ? '机非画线' : '机非护栏');
    if (r.kp) rails.add(r.kp === 2 ? '路缘钢护栏' : '路缘花箱护栏');
    if (r.kh) rails.add(r.kh === 2 ? '路缘红叶绿篱' : '路缘绿篱');
  }
  const parts = [];
  const nTrees = [...trees.values()].reduce((a, b) => a + b, 0);
  if (nTrees) parts.push(`树 ${nTrees}（${[...trees].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join('、')}）`);
  if (seen[1].size) parts.push(`路灯 ${seen[1].size}`);
  if (seen[2].size) parts.push(`宫灯 ${seen[2].size}`);
  if (seen[3].size) parts.push(`公交站 ${seen[3].size}`);
  const byType = new Map();
  for (const i of seen[4]) { const n = VEHICLE_NAME[mini.vehicles[i + 3]] ?? '车'; byType.set(n, (byType.get(n) ?? 0) + 1); }
  if (byType.size) parts.push(`停 ${[...byType].map(([k, n]) => `${k} ${n}`).join('、')}`);
  parts.push(...rails);
  return parts.join('；');
}

// ---------- open phase-1 and phase-2 problems in ISSUES「待办」 ----------

const todo = [];
{
  const issues = readFileSync('docs/ISSUES.md', 'utf8');
  const sec = issues.split(/^## 待办/m)[1]?.split(/^## /m)[0] ?? '';
  for (const line of sec.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    if (cells.length < 7 || !/^\d+$/.test(cells[1])) continue;
    todo.push({ phase: +cells[1], id: cells[3].replace(/`/g, ''), where: cells[5] });
  }
}

// ---------- hand-filled columns of the existing file ----------

const HAND = ['新旧档', '走向', '类别', '连接', '日期', '备注', '现实断面', '断面', '断面日期', '现实沿街', '房子', '房子日期', '现实设施', '设施', '设施日期'];
const kept = new Map();
if (existsSync(OUT)) {
  let head = null;
  for (const line of readFileSync(OUT, 'utf8').split('\n')) {
    if (!line.startsWith('|')) { head = null; continue; }
    const cells = line.slice(1, -1).split('|').map((c) => c.trim());
    if (!head) { head = cells; continue; }
    if (cells[0].startsWith('---')) continue;
    const name = cells[head.indexOf('路名')];
    kept.set(name, Object.fromEntries(HAND.map((h) => [h, cells[head.indexOf(h)] ?? ''])));
  }
}

// ---------- table ----------

const fmt = (v) => Math.round(v);
const rows = new Map(ORDER.map((k) => [k, []]));
for (const g of game.values()) {
  const r = real.get(g.name);
  const kinds = [...g.kinds].sort((a, b) => b[1] - a[1]);
  const kind = kinds[0][0];
  const cls = [...g.classes].sort((a, b) => b[1] - a[1]).map(([k]) => CLASS[k]).join('、');
  const hints = [];
  if (kinds.length > 1) hints.push('分段：' + kinds.map(([k, L]) => `${k} ${fmt(L)} m`).join('，'));
  if (r?.inTown && g.inTown) {
    let d = Math.abs(g.bearing - r.bearing);
    d = Math.min(d, 180 - d);
    if (d > BEARING_TOL) hints.push(`走向差 ${fmt(d)}°`);
  }
  if (r && g.inTown) {
    const missing = [...r.meets].filter((n) => game.has(n) && game.get(n).inTown && !g.meets.has(n));
    const extra = [...g.meets].filter((n) => !r.meets.has(n));
    if (missing.length) hints.push('少接：' + missing.join('、'));
    if (extra.length) hints.push('多接：' + extra.join('、'));
  }
  for (const phase of [1, 2, 3, 4]) {
    const problems = todo.filter((t) => t.phase === phase && t.where.includes(g.name)).map((t) => `\`${t.id}\``);
    if (problems.length) hints.push(`待办${phase > 1 ? `（第 ${phase} 阶段）` : ''} ` + problems.join(' '));
  }
  const [gx, gy] = midpoint(g.roads, miniTown);
  const bd = r ? toBd(...midpoint(r.roads, coreTown)) : null;
  const where = g.inLen > 0.9 * g.len ? '城内' : g.inLen < 0.1 * g.len ? '城外' : '跨城河';
  const oneway = g.oneway / g.len < 0.1 ? '' : Math.abs(g.travel) < 0.5 * g.oneway ? '双幅' : g.oneway / g.len > 0.9 ? '单行' : '部分单行';
  rows.get(kind).push({
    len: g.len,
    cells: {
      路名: g.name, 范围: where, 归类: kind, 数据等级: cls, 行车: oneway, '游戏长 m': fmt(g.len),
      游戏坐标: `${fmt(gx)},${fmt(gy)}`, '全景 BD-09': bd ? `${bd[0].toFixed(5)},${bd[1].toFixed(5)}` : '',
      自动提示: hints.join('；'), 游戏断面: sectionOf(g.roads, miniTown), 游戏沿街: frontageOf(g.roads, miniTown), 游戏设施: facilitiesOf(g.roads, miniTown),
      ...Object.fromEntries(HAND.map((h) => [h, kept.get(g.name)?.[h] ?? ''])),
    },
  });
}

const COLS = ['#', '路名', '范围', '归类', '数据等级', '行车', '游戏长 m', '游戏坐标', '全景 BD-09', '自动提示', ...HAND.slice(0, 6), '游戏断面', ...HAND.slice(6, 9), '游戏沿街', ...HAND.slice(9, 12), '游戏设施', ...HAND.slice(12)];
let n = 0;
const out = [];
out.push('# 全城道路核对表');
out.push('');
out.push('第 1–4 阶段逐条核对用（[ROADMAP.md](ROADMAP.md)「全城逐条」）。由 `node scripts/road-checklist.mjs` 从 `suzhou-mini.json` 和 `data/suzhou-core.json` 生成；重新生成时手填的几列（新旧档、走向、类别、连接、日期、备注、现实断面、断面、断面日期、现实沿街、房子、房子日期、现实设施、设施、设施日期）会保留，其余列重算。');
out.push('');
out.push('- **归类**：游戏里这条路按 road-standard 归的类（`roadStandard.mjs` 的 `s`），按长度取最多的一种；**数据等级**是 OSM 的等级。**行车**：「双幅」是中间分隔的两幅单行（大马路多是这样），「单行」「部分单行」是真单行，空着是双向。');
out.push('- **游戏坐标**：缩小版地图里这条路中段的一点（米）。**全景 BD-09**：真实这条路中段的一点，百度坐标（经度,纬度），查全景的方法见 ISSUES T9。两个点不一定是同一处。');
out.push(`- **自动提示**（只比古城护城河以内）：「走向差」是游戏和现实整条路的平均走向差超过 ${BEARING_TOL}°；「少接」是现实里和这条路相接、游戏里也有但没接上的路；「多接」是游戏里接上了、现实里不相接的路（高架、立交、两路靠得太近也会报，要看图判断）；「待办」是 ISSUES 待办表里第 1、2 阶段点名这条路的问题。提示只是线索，以全景和卫星图为准。`);
out.push('- **范围**：游戏里这条路在护城河以内的长度占九成以上算「城内」，一成以下算「城外」，其余「跨城河」。**古城以外的路先不管**（2026-10-06 用户定）：城外的不核，跨城河的只核城内那段。');
out.push('- **新旧档**：新 / 一般 / 旧（ROADMAP「现实和美术规范怎么分工」），第 2–3 阶段扫街时填。');
out.push('- **走向、类别、连接**：第 1 阶段核对，对照「归类」和真实的车道数核类别；对了打 ✓，不对写「✗」并在备注里写清楚，改好后再改成 ✓。');
out.push('- **游戏断面**（第 2 阶段，自动）：游戏现在画出来的横断面，从地图数据算（车道数照 `markings.ts` 每 3.2 m 一道，人行道宽照 `roadStandard.mjs` 的 `walkOf`）。分两幅的路写一幅，「每幅」宽含非机动车道和绿带。城内的路只算城内那段；占一成以上长度的其他断面写在括号里。');
out.push('- **现实断面、断面、断面日期**（第 2 阶段，手填）：照百度全景写现实的横断面（车道数、非机动车道和怎么隔、对向怎么分、人行道宽和铺装、路缘、标线），和「游戏断面」比；对了在「断面」打 ✓，不对写 ✗、在备注里写怎么改，改好后打 ✓。新旧档这一阶段一起填。');
out.push('- **游戏沿街**（第 3 阶段，自动）：城内那段两边离路中线「半宽 + 人行道 + 3 m」以内的房子，按样式数（老式、现代、商场、园林……；「生成小屋」是自动补的老式小房子），店招块数，有名字的楼。');
out.push('- **现实沿街、房子、房子日期**（第 3 阶段，手填）：照百度全景写两边现实是什么房子（层数、老式还是现代、粉墙黛瓦还是瓷砖水泥、连排店面还是围墙、有没有地标），用 `node scripts/pano-at.mjs` 取全景、`node scripts/shot.mjs` 截游戏同一处比；对了在「房子」打 ✓，不对写 ✗、在备注里写怎么改，改好后打 ✓。');
out.push('- **游戏设施**（第 4 阶段，自动）：城内那段车行道和人行道上（半宽 + 人行道 + 1 m 以内）的树（按树种）、路灯、宫灯、公交站、停着的汽车电动车单车，和路本身的中央分隔、机非分隔、路缘花箱护栏、路缘绿篱。机非绿化带里的树和路灯、石球、护栏、绿篱是游戏载入时才摆的（`greenBelts.ts`、`pavedStreets.ts`、`laneFences.ts`），不计数，绿化带只写有没有、种什么树。');
out.push('- **现实设施、设施、设施日期**（第 4 阶段，手填）：照百度全景写现实的行道树（树种、几排、种在哪）、绿化带、护栏、路灯样式、公交站、单车停放、石球；对了在「设施」打 ✓，不对写 ✗、在备注里写怎么改，改好后打 ✓。');
out.push('');
for (const kind of ORDER) {
  const list = rows.get(kind).sort((a, b) => b.len - a.len);
  if (!list.length) continue;
  const done = list.filter((r) => ['走向', '类别', '连接'].every((h) => r.cells[h] === '✓')).length;
  const done2 = list.filter((r) => r.cells.断面 === '✓').length;
  const done3 = list.filter((r) => r.cells.房子 === '✓').length;
  const done4 = list.filter((r) => r.cells.设施 === '✓').length;
  const outside = list.filter((r) => r.cells.范围 === '城外').length;
  out.push(`## ${kind}（${list.length} 条，城外 ${outside}；第 1 阶段已核 ${done}，第 2 阶段已核 ${done2}，第 3 阶段已核 ${done3}，第 4 阶段已核 ${done4}）`);
  out.push('');
  out.push(`| ${COLS.join(' | ')} |`);
  out.push(`|${COLS.map(() => '---').join('|')}|`);
  for (const r of list) out.push(`| ${++n} | ${COLS.slice(1).map((c) => String(r.cells[c]).replace(/\|/g, '／')).join(' | ')} |`);
  out.push('');
}
// Named roads inside the moat that the compact map dropped altogether (园林路, R25): footpaths aside.
const lost = [...real.values()].filter((r) => !game.has(r.name) && r.inLen > 30 && [...r.classes.keys()].some((k) => k <= 3))
  .sort((a, b) => b.inLen - a.inLen);
if (lost.length) {
  const LCOLS = ['#', '路名', '数据等级', '现实城内长 m', '全景 BD-09', '接的路', ...HAND.slice(0, 6)];
  const done = lost.filter((r) => kept.get(r.name)?.连接 === '✓').length;
  out.push(`## 缩小版里没有的路（${lost.length} 条，城内；第 1 阶段已核 ${done}）`);
  out.push('');
  out.push('现实里在护城河以内、缩小时整条删掉的有名字的路（人行小路不算）。核的时候看该不该补回：现实里通车、接着别的路的要补；连接列打 ✓ 表示补好了或者确认不用补，备注写理由。');
  out.push('');
  out.push(`| ${LCOLS.join(' | ')} |`);
  out.push(`|${LCOLS.map(() => '---').join('|')}|`);
  for (const r of lost) {
    const bd = toBd(...midpoint(r.roads, coreTown));
    const cls = [...r.classes].sort((a, b) => b[1] - a[1]).map(([k]) => CLASS[k]).join('、');
    const cells = { 路名: r.name, 数据等级: cls, '现实城内长 m': fmt(r.inLen), '全景 BD-09': `${bd[0].toFixed(5)},${bd[1].toFixed(5)}`, 接的路: [...r.meets].slice(0, 6).join('、'), ...Object.fromEntries(HAND.map((h) => [h, kept.get(r.name)?.[h] ?? ''])) };
    out.push(`| ${++n} | ${LCOLS.slice(1).map((c) => String(cells[c]).replace(/\|/g, '／')).join(' | ')} |`);
  }
  out.push('');
}
writeFileSync(OUT, out.join('\n'));
console.log(`[checklist] ${n} named roads -> ${OUT}`);
