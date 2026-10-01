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
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildWarp } from './lib/warp.mjs';
import { STREET_POOLS, STYLE, buildStreetscape, parodyName } from './lib/streetscape.mjs';
import { placeBusStops } from './lib/busstops.mjs';
import { BoxGrid, closestOnSegment, hash01, orientedBox, pointInRing, r1, signedArea, unflat } from './lib/geometry.mjs';

const SRC = 'public/data/suzhou-core.json';
const OUT = 'public/data/suzhou-mini.json';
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
]);
const STATION = '苏州站';

const core = JSON.parse(readFileSync(SRC, 'utf8'));
const { names } = core;
const nameOf = (n) => (n != null && n >= 0 ? names[n] : '');
const log = (m) => console.log(m);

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

// ---------- warp ----------

const distOutside = (x, y) => {
  if (pointInRing([x, y], moatRing)) return 0;
  let d = Infinity;
  for (const s of ringSegs.near(x, y, 600)) d = Math.min(d, closestOnSegment(x, y, s[0], s[1], s[2], s[3])[2]);
  return d;
};
const LEVELS = [60, 30, 20];
// The solve takes a few minutes; it is cached under a key of everything it depends on.
const warpKey = createHash('sha1')
  .update(readFileSync(new URL('./lib/warp.mjs', import.meta.url)))
  .update(JSON.stringify({ PATCHES, SCALE, FABRIC, LEVELS, data: core.meta.retrievedAt, roads: core.roads.length }))
  .digest('hex');
const W = buildWarp(core, {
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
const { warp, rotation, patchAt } = W;

/**
 * Warps a polyline or ring: points every `step` metres are mapped, then the
 * added points are thinned again, always keeping the original vertices (roads
 * meet at shared vertices, which must land on the same spot).
 */
function warpFlat(p, closed, step, tol = 0.3) {
  const n = p.length / 2;
  const pts = [], orig = [];
  const m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % n;
    const ax = p[2 * i], ay = p[2 * i + 1], bx = p[2 * j], by = p[2 * j + 1];
    const seg = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let s = 0; s < seg; s++) { pts.push(warp(ax + ((bx - ax) * s) / seg, ay + ((by - ay) * s) / seg)); orig.push(s === 0); }
  }
  if (!closed) { pts.push(warp(p[p.length - 2], p[p.length - 1])); orig.push(true); }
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

// ---------- water, green, plazas ----------

const warpPoly = (poly, step) => {
  const o = { p: warpFlat(poly.p, true, step) };
  const hl = (poly.hl ?? []).map((h) => warpFlat(h, true, step)).filter((h) => h.length >= 6);
  if (hl.length) o.hl = hl;
  return o;
};
const waterPolys = core.water.polys.map((w) => warpPoly(w, 4)).filter((w) => w.p.length >= 6);
const waterLines = core.water.lines.map((l) => ({ ...l, p: warpFlat(l.p, false, 6) })).filter((l) => l.p.length >= 4);
const green = core.green.map((g) => ({ ...warpPoly(g, 6), k: g.k, ...(g.n !== undefined ? { n: g.n } : {}) })).filter((g) => g.p.length >= 6);
const plazas = core.plazas.map((p) => warpPoly(p, 6)).filter((p) => p.p.length >= 6);
const wet = new Raster(bounds, 1);
for (const w of waterPolys) wet.fill([w.p, ...(w.hl ?? [])]);
log(`[mini] water ${waterPolys.length} polys, ${waterLines.length} lines; green ${green.length}; plazas ${plazas.length}`);

// ---------- roads ----------
// Main roads, pedestrian streets, the named historic streets and everything
// inside a patch stay. Minor lanes would crowd together in the squeezed
// blocks, so they are thinned: a lane is dropped where it runs alongside a
// road already kept, or where it would end up in a canal.

const kept = [];
const candidates = [];
core.roads.forEach((r, i) => {
  const inside = allInPatch(r.p);
  if (r.k === 4 && !inside) return;
  const p = warpFlat(r.p, false, 8);
  if (p.length < 4) return;
  const road = { ...r, p };
  if (inside || r.k <= 1 || r.k === 3 || KEY_STREETS.has(nameOf(r.n))) kept.push(road);
  else {
    let len = 0;
    for (let j = 0; j + 3 < p.length; j += 2) len += Math.hypot(p[j + 2] - p[j], p[j + 3] - p[j + 1]);
    candidates.push({ road, len, prio: (r.n >= 0 ? 1000 : 0) + len + hash01(i) });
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
  if (samples && crowded / samples > 0.35) { droppedCrowded++; continue; }
  if (samples && inWater / samples > 0.1) { droppedWet++; continue; }
  kept.push(road);
  addSegs(road);
}
// Bridges and stubs whose connections were dropped would float on their own.
const vkey = (x, y) => `${x},${y}`;
for (let pass = 0; pass < 4; pass++) {
  const uses = new Map();
  for (const r of kept) for (let j = 0; j < r.p.length; j += 2) { const k = vkey(r.p[j], r.p[j + 1]); uses.set(k, (uses.get(k) ?? 0) + 1); }
  const before = kept.length;
  for (let i = kept.length - 1; i >= 0; i--) {
    const r = kept[i];
    if (r.k <= 1 || r.k === 3 || allInPatch(r.p)) continue;
    const n = r.p.length;
    const a = uses.get(vkey(r.p[0], r.p[1])) > 1, b = uses.get(vkey(r.p[n - 2], r.p[n - 1])) > 1;
    let len = 0;
    for (let j = 0; j + 3 < n; j += 2) len += Math.hypot(r.p[j + 2] - r.p[j], r.p[j + 3] - r.p[j + 1]);
    if ((r.b && !(a && b)) || (!a && !b && len < 40)) kept.splice(i, 1);
  }
  if (kept.length === before) break;
}
log(`[mini] roads kept ${kept.length} of ${core.roads.length} (lanes dropped: ${droppedCrowded} crowded, ${droppedWet} in water)`);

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

// Iron railings split the non-motor lane off the kerb side of the main roads'
// carriageways (f: its width). Not on bridges or down in the 乐桥 dip.
const FENCED = new Set(['人民路', '干将东路', '干将西路', '竹辉路']);
let fenced = 0;
for (const r of kept) {
  if (!FENCED.has(nameOf(r.n)) || !r.o || r.b || r.u || r.k > 1 || r.w < 8.4) continue;
  r.f = r.w >= 9.9 ? 2.6 : 2.3;
  fenced++;
}
log(`[mini] lane fences on ${fenced} carriageway ways`);


const boundary = warpFlat(moatRing.flat(), true, 5, 0.5);
const boundaryRing = unflat(boundary);
const inTownNew = (x, y) => pointInRing([x, y], boundaryRing);
const pois = core.pois
  .map((p) => { const [x, y] = warp(p.x, p.y); return { ...p, x: r1(x), y: r1(y) }; })
  .filter((p) => inTownNew(p.x, p.y));

// ---------- buildings ----------

const occ = new Raster(bounds, 1);
for (const r of kept) occ.strokeLine(r.p, r.w / 2 + (r.k === 4 ? 0.3 : 1.5));
for (const w of waterPolys) occ.fill([w.p, ...(w.hl ?? [])], 1, 1.2);
for (const g of green) occ.fill([g.p, ...(g.hl ?? [])], 1, 0.8);
for (const p of plazas) occ.fill([p.p, ...(p.hl ?? [])], 1, 0.8);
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
const stopList = placeBusStops(kept.filter((r) => !r.u), {
  names, pois, spacing: 260, inTown: inTownNew, allRoads: kept,
  isClear: (ring) => !hard.hits([ring]),
});
if (stopList.missing.length) log(`[mini] real bus stops not placed: ${stopList.missing.join(' ')}`);
for (const st of stopList) occ.fill([st.ring], 1, 0.5);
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
// Patch houses were placed without checks; mark them so nothing overlaps them.
for (const b of outBuildings) occ.fill([b.p], 1, 0.8);
for (const [cx, cy, ang, hl, hw] of outHouses) occ.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.8);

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
const vertexUse = new Map();
for (const r of kept) for (let j = 0; j < r.p.length; j += 2) { const k = vkey(r.p[j], r.p[j + 1]); vertexUse.set(k, (vertexUse.get(k) ?? 0) + 1); }
let rowHouses = 0, rowSeed = 0;
for (const r of kept) {
  if (r.u || r.b || !(r.k <= 1 || r.k === 3 || KEY_STREETS.has(nameOf(r.n)))) continue;
  // Pavement between the kerb and the shopfronts.
  const setback = r.k <= 1 ? 2.0 : 1.6;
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
        rowSeed++;
        const w = Math.min(5 + hash01(rowSeed * 5 + 1) * 3.5, t1 - t);
        let placed = false;
        for (const depth of [9 + hash01(rowSeed * 5 + 2) * 4, 7, 5]) {
          const off = r.w / 2 + setback + depth / 2;
          const cx = ax + dx * (t + w / 2) + nx * off, cy = ay + dy * (t + w / 2) + ny * off;
          const ring = boxRing(cx, cy, ang, w / 2 - 0.1, depth / 2);
          if (occ.hits([ring], 0.1)) continue;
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

// Fill what is still open land near a street with small traditional houses.
const streetSegs = new BoxGrid(40);
for (const r of kept) {
  if (r.k === 4) continue;
  for (let j = 0; j + 3 < r.p.length; j += 2) {
    const [ax, ay, bx, by] = r.p.slice(j, j + 4);
    streetSegs.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), { ax, ay, bx, by });
  }
}
// A dense lattice of tries; each house faces its nearest street and shrinks
// a little if the full size doesn't fit.
let infilled = 0, seed = 0;
const SPACING = 7.5;
for (let gx = bounds.minX + SPACING / 2; gx < bounds.maxX; gx += SPACING)
  for (let gy = bounds.minY + SPACING / 2; gy < bounds.maxY; gy += SPACING) {
    seed++;
    const rA = hash01(seed * 3 + 11), rB = hash01(seed * 3 + 12), rC = hash01(seed * 3 + 13);
    const cx = gx + (rA - 0.5) * 3, cy = gy + (rB - 0.5) * 3;
    if (occ.get(cx, cy)) continue;
    let best = null, bd = 40;
    for (const s of streetSegs.near(cx, cy, 40)) {
      const d = closestOnSegment(cx, cy, s.ax, s.ay, s.bx, s.by)[2];
      if (d < bd) { bd = d; best = s; }
    }
    if (!best) continue;
    const ang = Math.round(Math.atan2(best.by - best.ay, best.bx - best.ax) * 1000) / 1000;
    for (const k of [1, 0.78, 0.6]) {
      const hl = r1(((7 + rC * 4) / 2) * k), hw = r1(((5.5 + rA * 2.5) / 2) * k);
      if (hw < 2) break;
      const ring = boxRing(cx, cy, ang, hl, hw);
      if (occ.hits([ring], GAP)) continue;
      const levels = rB < 0.25 || k < 0.7 ? 1 : rB < 0.85 ? 2 : 3;
      outHouses.push([r1(cx), r1(cy), ang, hl, hw, r1(levels * LEVEL_HEIGHT + 0.4)]);
      occ.fill([ring], 1, GAP);
      infilled++;
      break;
    }
  }
log(`[mini] infill houses ${infilled}`);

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
    // The great halls of 文庙 and 玄妙观: double-eaved hip roofs (重檐).
    b.s = STYLE.TEMPLE;
    b.h = Math.max(b.h, 7.5);
    b.g ??= roofBox(b, 2);
    if (b.g) b.g[5] = 2;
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
log(`[mini] landmarks ${JSON.stringify(landmarkCounts)}${museumBox ? `, museum ${museumBox.map(Math.round).join(',')}` : ''}`);

// ---------- garden walls ----------
// Each walled garden gets whitewashed walls along its outline wherever no
// building stands on it (the halls make up the rest of the enclosure), open
// only where a street or path crosses the outline. Those openings are gates:
// people walk through, vehicles can't. The one nearest a street is the main
// gate, with a gatehouse and the garden's name.
const bld = new Raster(bounds, 0.5);
for (const b of outBuildings) bld.fill([b.p], 1, 0.3);
for (const [cx, cy, ang, hl, hw] of outHouses) bld.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.3);
const segHit = (ax, ay, bx, by, cx, cy, dx, dy) => {
  const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (Math.abs(d) < 1e-9) return -1;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1;
};
const drivable = kept.filter((r) => r.k <= 3);
const wallPts = new BoxGrid(10);
const gardenWalls = [];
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
    const [x, y, ang] = at((g[0] + g[1]) / 2);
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
    const [x, y] = at(s);
    let dup = false;
    for (const q of wallPts.near(x, y, 0.8)) if (Math.hypot(q[0] - x, q[1] - y) < 0.8 && q[2] !== G) { dup = true; break; }
    if (inGap(s % perimeter) || bld.get(x, y) || wet.get(x, y) || dup) { flush(); continue; }
    run.push([x, y]);
    wallPts.add(x, y, x, y, [x, y, G]);
  }
  flush();
}
log(`[mini] garden walls: ${gardens.length} gardens, ${gardenWalls.length} runs (${Math.round(gardenWalls.reduce((s, p) => { for (let i = 0; i + 3 < p.length; i += 2) s += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); return s; }, 0))} m), ${gardenGates.length / 6} gates`);

// ---------- streetscape ----------

const ccw = (p) => {
  let s = 0;
  const n = p.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) s += (p[2 * j] - p[2 * i]) * (p[2 * j + 1] + p[2 * i + 1]);
  return s > 0 ? p : unflat(p).reverse().flat();
};
const streetBuildings = outBuildings.map((b, i) => {
  b.p = ccw(b.p);
  return { id: i + 1, ring: unflat(b.p), holes: (b.hl ?? []).map(unflat), style: b.s, h: b.h, name: nameOf(b.n) || undefined, out: b };
});
const streetHouses = outHouses.map(([cx, cy, ang, hl, hw, h], i) => ({
  id: 1e6 + i, ring: unflat(boxRing(cx, cy, ang, hl, hw)), holes: [], style: STYLE.TRADITIONAL, h, obb: [cx, cy, ang, hl, hw],
}));
// Real shop names from the full-size signs, moved to where their walls went.
const shops = [];
for (let i = 0; i + 7 < core.signs.length; i += 8) {
  // Real shops show the parody of their brand; the rest of the slots get generated names.
  const text = parodyName(core.signTexts[core.signs[i + 7]]);
  if (!text) continue;
  const [x, y] = warp((core.signs[i] + core.signs[i + 2]) / 2, (core.signs[i + 1] + core.signs[i + 3]) / 2);
  shops.push({ type: 'node', x, y, tags: { shop: 'yes', name: text } });
}
const street = buildStreetscape([...streetBuildings, ...streetHouses], {
  roads: kept,
  waterPolys: waterPolys.map((w) => ({ ring: unflat(w.p) })),
  waterLines,
  green: green.map((g) => ({ ring: unflat(g.p), k: g.k })),
  rawElements: shops,
  project: (el) => [el.x, el.y],
  // 观前街 and 十全街 have shops of their own kind.
  poolFor: (r) => (nameOf(r.n) === '观前街' ? STREET_POOLS.guanqian : nameOf(r.n) === '十全街' ? STREET_POOLS.shiquan : null),
  // Nearly every street-facing ground floor is a shop.
  shopChance: {
    [STYLE.TRADITIONAL]: [0.95, 0.95, 0.7, 1, 0],
    [STYLE.MODERN]: [0.9, 0.9, 0.55, 1, 0],
    [STYLE.COMMERCIAL]: [1, 1, 1, 1, 0],
  },
});
// Nothing stands inside a bus shelter.
{
  const clearOfStops = (x, y) => !stopList.some((st) => Math.abs(st.x - x) < 6 && Math.abs(st.y - y) < 6 && Math.hypot(st.x - x, st.y - y) < 5.5);
  const filter = (arr, stride) => {
    const out = [];
    for (let i = 0; i + stride - 1 < arr.length; i += stride) if (clearOfStops(arr[i], arr[i + 1])) out.push(...arr.slice(i, i + stride));
    return out;
  };
  street.trees = filter(street.trees, 3);
  street.lamps = filter(street.lamps, 3);
  street.vehicles = filter(street.vehicles, 5);
  // Nor in a garden wall.
  const walls = new Raster(bounds, 0.5);
  for (const w of gardenWalls) walls.strokeLine(w, 1);
  const offWalls = (arr, stride) => {
    const out = [];
    for (let i = 0; i + stride - 1 < arr.length; i += stride) if (!walls.get(arr[i], arr[i + 1])) out.push(...arr.slice(i, i + stride));
    return out;
  };
  street.trees = offWalls(street.trees, 3);
  street.lamps = offWalls(street.lamps, 3);
  street.vehicles = offWalls(street.vehicles, 5);
}
log(`[mini] streetscape ${JSON.stringify(street.stats)}`);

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

// ---------- serialise ----------

const FRONT_NONE = 0;
const buildingsOut = streetBuildings.map(({ out, style, fronts }) => {
  const o = { p: out.p, h: out.h, s: style };
  if (out.hl?.length) o.hl = out.hl;
  if (out.n != null) o.n = out.n;
  if (out.g) o.g = out.g;
  if (out.pg) o.pg = out.pg;
  const fr = [];
  fronts?.forEach((f, i) => { if (f !== FRONT_NONE) fr.push(i, f); });
  if (fr.length) o.fr = fr;
  return o;
});
const infill = [];
for (const hsh of streetHouses) {
  let bits = 0;
  hsh.fronts.forEach((f, i) => { bits |= f << (i * 2); });
  infill.push(...hsh.obb, hsh.h, bits);
}

let spawn = core.spawn;
const spawnRoad = kept.filter((r) => nameOf(r.n) === '观前街').sort((a, b) => b.p.length - a.p.length)[0];
if (spawnRoad) {
  const n = spawnRoad.p.length / 2;
  const i = Math.max(0, Math.floor(n / 2) - 1);
  const [ax, ay, bx, by] = spawnRoad.p.slice(i * 2, i * 2 + 4);
  spawn = { x: r1((ax + bx) / 2), y: r1((ay + by) / 2), heading: Math.round(Math.atan2(by - ay, bx - ax) * 1000) / 1000 };
}

const world = {
  meta: {
    ...core.meta,
    region: 'suzhou-mini',
    name: { zh: '苏州古城（缩小版）', en: 'Suzhou Old Town (compact)' },
    scale: SCALE,
    derivedFrom: core.meta.region,
  },
  bounds,
  spawn,
  boundary,
  names,
  buildings: buildingsOut,
  infill,
  roads: kept,
  plazas,
  water: { polys: waterPolys, lines: waterLines },
  green,
  pois,
  signs: street.signs,
  signTexts: street.signTexts,
  trees: street.trees,
  lamps: street.lamps,
  vehicles: street.vehicles,
  busStops,
  gardenWalls,
  gardenGates,
};
const json = JSON.stringify(world);
writeFileSync(OUT, json);
log(`[mini] bounds ${Math.round(bounds.maxX - bounds.minX)} x ${Math.round(bounds.maxY - bounds.minY)} m; buildings ${buildingsOut.length}, houses ${infill.length / 7}, roads ${kept.length}, pois ${pois.length}`);
log(`[mini] spawn ${JSON.stringify(spawn)}; wrote ${OUT} (${(json.length / 1024).toFixed(0)} KB)`);
