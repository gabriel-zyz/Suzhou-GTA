// 合理性四项（只打印，ISSUES T59）：在游戏自己的几何上（src/dev/nodeWorld.ts，同 invariants.mjs）数
//   things-in-water   东西不在水里、不在楼里（设施、路灯、宫灯、电线杆、树、停着的车）
//   buildings-overlap 楼不压别的（楼压水、填空屋压楼；墙穿楼只列不计）
//   kerb-band         路缘带（栏杆穿杆穿树、设施卡栏线、栏挡斑马线口、斑马线口净宽、杆叠杆、设施压人线、两轮车横栏、
//                     慢行路和步道中间摆东西、车路断头接铺装口上没挡车物）
//   frontage-empty    沿街空地（缩小版空段量回真实坐标，12 m 内 CMAB 楼占样本 ≥ 0.3）
//   bare-land         街坊里成片光地、全城街坊楼占、独栋比例（只在单跑时量，不进 npm run check，丁批）
// 量法照诊断 3A、3C（〇节为准）、3D、3B 的普查，数城内（古城范围）。量错的口径写在规则里，不进 known-spots。
// 跑法：node scripts/plausibility.mjs [--json]；全表写 data/cache/invariants/plausibility.json。
// 不在 build-mini 的 import 闭包里（只读）。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const t0 = Date.now();
const JSON_OUT = process.argv.includes('--json');
const { createServer } = await import(process.cwd() + '/node_modules/vite/dist/node/index.js');
const { SEAM, carriageways, vehicleOutline } = await import('./lib/parkedCar.mjs');
const { emptyRuns } = await import('./lib/emptyFrontage.mjs');
const { warp } = await import('./lib/miniWarp.mjs');

globalThis.location ??= { search: '', hash: '', href: 'http://localhost/', pathname: '/' };
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.navigator ??= { userAgent: 'node', language: 'zh-CN', languages: ['zh-CN'] };
const any = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : any()), apply: () => any(), construct: () => any(), set: () => true });
globalThis.document ??= any(); globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {};
globalThis.innerWidth ??= 1280; globalThis.innerHeight ??= 720; globalThis.devicePixelRatio ??= 1;
const qi = console.info, ql = console.log; console.info = () => {};
const vite = await createServer({ root: process.cwd(), server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
const raw = JSON.parse(readFileSync('public/data/suzhou-mini.json', 'utf8'));
// (Before buildNodeWorld: it appends the 填空屋 to raw.buildings, and the ones from here on are infill.)
const nOsm = raw.buildings.length;
let G, T, walkWidth, VehicleType;
try {
  console.log = () => {};
  const { buildNodeWorld } = await vite.ssrLoadModule('/src/dev/nodeWorld.ts');
  T = { ...(await vite.ssrLoadModule('/src/world/types.ts')) };
  T.Amenity = (await vite.ssrLoadModule('/src/world/amenities.ts')).Amenity;
  ({ walkWidth } = await vite.ssrLoadModule('/src/world/pavements.ts'));
  ({ VehicleType } = await vite.ssrLoadModule('/src/vehicles/models.ts'));
  G = buildNodeWorld(raw);
} finally { await vite.close(); console.log = ql; console.info = qi; }

const { RoadClass, RoadStandard, TREE_STRIDE, Amenity } = T;
const W = G.world, graph = G.graph, pv = G.pavements, terrain = G.terrain;
const AK = Object.fromEntries(Object.entries(Amenity).map(([k, v]) => [v, k]));
const { carriagewayAt } = carriageways({ graph, belts: G.belts }, { RoadClass, RoadStandard });
const inTown = (x, y) => !G.boundary || G.boundary.contains(x, y);
// Open water and no bridge deck over it (the look round's "in water" on 干将路's 人民路 bridge was a deck, ISSUES V45 甲批).
const wet = (x, y) => terrain.isOpenWater(x, y, 0) && !terrain.deckAt(x, y);
const nm = (i) => (i != null && i >= 0 ? W.names[i] : null);
const R1 = (v) => Math.round(v * 10) / 10;
const at = (x, y) => `(${x.toFixed(1)},${y.toFixed(1)})`;
const segD = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0; return Math.hypot(x - ax - u * dx, y - ay - u * dy); };
const segSeg = (a, b) => {
  const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const A = [a[0], a[1]], B = [a[2], a[3]], C = [b[0], b[1]], D = [b[2], b[3]];
  const d1 = cross(A, B, C), d2 = cross(A, B, D), d3 = cross(C, D, A), d4 = cross(C, D, B);
  if ((d1 > 0) !== (d2 > 0) && (d3 > 0) !== (d4 > 0)) return 0;
  return Math.min(segD(...C, ...a), segD(...D, ...a), segD(...A, ...b), segD(...B, ...b));
};
const inRing = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
const ringD = (x, y, r) => { let d = Infinity; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) d = Math.min(d, segD(x, y, r[j], r[j + 1], r[i], r[i + 1])); return d; };
class Grid { constructor(c = 4) { this.c = c; this.m = new Map(); } add(x, y, v) { const k = `${Math.floor(x / this.c)},${Math.floor(y / this.c)}`; (this.m.get(k) ?? this.m.set(k, []).get(k)).push(v); }
  near(x, y, r, f) { const c = this.c; for (let a = Math.floor((x - r) / c); a <= Math.floor((x + r) / c); a++) for (let b = Math.floor((y - r) / c); b <= Math.floor((y + r) / c); b++) for (const v of this.m.get(`${a},${b}`) ?? []) f(v); } }

/** Per row: category → list of {at, town, what}. The value counts the in-town ones of the counted categories. */
const rows = { 'things-in-water': {}, 'buildings-overlap': {}, 'kerb-band': {}, 'frontage-empty': {}, 'bare-land': {} };
let bareSummary = null;
const LIST_ONLY = new Set(['墙穿楼（只列）']);
const put = (row, cat, x, y, what) => (rows[row][cat] ??= []).push({ at: at(x, y), x: R1(x), y: R1(y), town: inTown(x, y), what });

// ---------- buildings ----------
const B = W.buildings.map((b, i) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let k = 0; k < b.p.length; k += 2) { x0 = Math.min(x0, b.p[k]); x1 = Math.max(x1, b.p[k]); y0 = Math.min(y0, b.p[k + 1]); y1 = Math.max(y1, b.p[k + 1]); } return { b, i, x0, y0, x1, y1, infill: i >= nOsm }; });
const BG = 10, bgrid = new Map();
for (const q of B) for (let gx = Math.floor(q.x0 / BG); gx <= Math.floor(q.x1 / BG); gx++) for (let gy = Math.floor(q.y0 / BG); gy <= Math.floor(q.y1 / BG); gy++) { const k = gx + ',' + gy; (bgrid.get(k) ?? bgrid.set(k, []).get(k)).push(q); }
/** The building (x,y) is at least `inset` inside; arcades over a street (lf) don't count. */
function bldAt(x, y, inset = 0) {
  for (const q of bgrid.get(Math.floor(x / BG) + ',' + Math.floor(y / BG)) ?? []) {
    if (q.b.lf || x < q.x0 || x > q.x1 || y < q.y0 || y > q.y1 || !inRing(x, y, q.b.p)) continue;
    const d = ringD(x, y, q.b.p);
    if (d >= inset) return { q, d };
  }
  return null;
}
const bLabel = (q) => `#${q.i}${q.infill ? '填空屋' : ''}${q.b.n != null ? ' ' + W.names[q.b.n] : ''} s${q.b.s}${q.b.tr ? ' 表' + q.b.tr : ''}`;

// ---------- 1. things-in-water (诊断 3C 〇.2) ----------
// In water: the thing's centre and a 1 m ring round it all open water (3C's depth; the 0–0.5 m ones stand on the edge
// stones). Bridge decks, and the pavements of bridges (3C facWet-1..3: within w/2+3 m of a b/bx road) are not water.
const roadSegs = new Grid(20);
W.roads.forEach((r) => { if (!(r.b || r.bx)) return; for (let k = 2; k < r.p.length; k += 2) { const s = { r, ax: r.p[k - 2], ay: r.p[k - 1], bx: r.p[k], by: r.p[k + 1] }; roadSegs.add((s.ax + s.bx) / 2, (s.ay + s.by) / 2, s); } });
const onBridge = (x, y) => { if (terrain.deckAt(x, y)) return true; let hit = false; roadSegs.near(x, y, 40, (s) => { if (!hit && segD(x, y, s.ax, s.ay, s.bx, s.by) < s.r.w / 2 + 3) hit = true; }); return hit; };
const afloat = (x, y, r = 1) => { if (!wet(x, y)) return false; for (let a = 0; a < 8; a++) if (!wet(x + r * Math.cos((a * Math.PI) / 4), y + r * Math.sin((a * Math.PI) / 4))) return false; return true; };
const things = [];
const A = W.amenities ?? [];
for (let i = 0; i + 4 < A.length; i += 5) things.push(['设施 ' + (AK[A[i + 3]] ?? A[i + 3]), A[i], A[i + 1], 0.15]);
for (let i = 0; i + 2 < W.lamps.length; i += 3) things.push(['路灯', W.lamps[i], W.lamps[i + 1], 0.15]);
for (let i = 0; i + 2 < G.lanterns.length; i += 3) things.push(['宫灯', G.lanterns[i], G.lanterns[i + 1], 0.15]);
for (let i = 0; i + 3 < (W.poles ?? []).length; i += 4) things.push(['电线杆', W.poles[i], W.poles[i + 1], 0.15]);
for (let i = 0; i + TREE_STRIDE - 1 < W.trees.length; i += TREE_STRIDE) things.push([`树 kind${W.trees[i + 3]}`, W.trees[i], W.trees[i + 1], 0.2]);
for (const [what, x, y, inset] of things) {
  if (onBridge(x, y)) continue;
  if (afloat(x, y)) put('things-in-water', what.split(' ')[0] + '在水里', x, y, what);
  const h = bldAt(x, y, inset);
  if (h) put('things-in-water', (what.startsWith('树') ? '树' : what.split(' ')[0]) + '在楼里', x, y, `${what} 在 ${bLabel(h.q)} 里 ${h.d.toFixed(1)} m`);
}
{ const V = W.vehicles; for (let i = 0; i + 4 < V.length; i += 5) {
  const [x, y, h, type] = [V[i], V[i + 1], V[i + 2], V[i + 3]], lab = type === 1 || type === 3 ? '两轮车' : type === 2 ? '大车' : '汽车';
  if (onBridge(x, y)) continue;
  if (afloat(x, y)) put('things-in-water', '车在水里', x, y, lab);
  let b = null; for (const [px, py] of vehicleOutline(x, y, h, type)) if (!b) b = bldAt(px, py, 0.3);
  if (b) put('things-in-water', '车在楼里', x, y, `${lab} 压进 ${bLabel(b.q)} ${b.d.toFixed(1)} m`);
} }

// ---------- 2. buildings-overlap (3C 〇.2) ----------
// On water: > 1 m² of it deeper than 1.5 m from its walls in the water, and ≥ 20 % of it, not a garden's (s 7, 8:
// 水榭 touch the pond). Rear walls of 枕河 houses on the bank are only along the wall, so they don't count.
for (const q of B) {
  const b = q.b; if (b.lf) continue;
  let all = 0, w = 0, deep = 0, sx = 0, sy = 0;
  for (let x = q.x0 + 0.25; x < q.x1; x += 0.5) for (let y = q.y0 + 0.25; y < q.y1; y += 0.5) {
    if (!inRing(x, y, b.p)) continue; all++;
    if (terrain.inWater(x, y)) { w++; sx += x; sy += y; if (ringD(x, y, b.p) > 1.5) deep++; }
  }
  if (!all || !w) continue;
  if (deep * 0.25 >= 1 && w / all >= 0.2 && b.s !== 7 && b.s !== 8) put('buildings-overlap', '楼压水', sx / w, sy / w, `${bLabel(q)} 水里 ${(w * 0.25).toFixed(1)} m²（${Math.round((100 * w) / all)}%），深处 ${(deep * 0.25).toFixed(1)} m²`);
}
// Infill on a building: ≥ 1 m² of both insides (0.3 m off each wall) overlapping, one of the two a 填空屋.
{
  const pairs = new Map();
  for (const q of B) {
    if (q.b.lf) continue;
    for (let x = q.x0 + 0.25; x < q.x1; x += 0.5) for (let y = q.y0 + 0.25; y < q.y1; y += 0.5) {
      if (!inRing(x, y, q.b.p) || ringD(x, y, q.b.p) < 0.3) continue;
      for (const o of bgrid.get(Math.floor(x / BG) + ',' + Math.floor(y / BG)) ?? []) {
        if (o.i <= q.i || o.b.lf || !(q.infill || o.infill) || x < o.x0 || x > o.x1 || y < o.y0 || y > o.y1 || !inRing(x, y, o.b.p) || ringD(x, y, o.b.p) < 0.3) continue;
        const k = q.i + '|' + o.i, v = pairs.get(k) ?? pairs.set(k, { n: 0, x, y, q, o }).get(k); v.n++;
      }
    }
  }
  for (const v of pairs.values()) if (v.n * 0.25 >= 1) put('buildings-overlap', '填空屋压楼', v.x, v.y, `${bLabel(v.q)} × ${bLabel(v.o)} ${(v.n * 0.25).toFixed(1)} m²`);
}
// Walls through buildings: listed only (3C: about 8 slight, mostly 园墙 meeting street houses as in life).
{
  const walls = [];
  const Y = W.yardWalls ?? []; for (let i = 0; i + 3 < Y.length; i += 4) walls.push(['院墙', Y[i], Y[i + 1], Y[i + 2], Y[i + 3]]);
  for (const w of W.gardenWalls ?? []) for (let i = 2; i < w.length; i += 2) walls.push(['园墙', w[i - 2], w[i - 1], w[i], w[i + 1]]);
  const SW = W.streetWalls ?? []; for (let i = 0; i + 4 < SW.length; i += 5) walls.push(['寺墙', SW[i], SW[i + 1], SW[i + 2], SW[i + 3]]);
  for (const [label, ax, ay, bx, by] of walls) {
    const L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L / 0.5));
    let inB = 0, px = 0, py = 0, bl = '';
    for (let k = 0; k <= n; k++) { const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n, h = bldAt(x, y, 0.6); if (h) { if (!inB) { px = x; py = y; bl = bLabel(h.q); } inB++; } }
    if (inB * (L / n) >= 1) put('buildings-overlap', '墙穿楼（只列）', px, py, `${label} ${(inB * (L / n)).toFixed(1)} m 在 ${bl} 里`);
  }
}

// ---------- 3. kerb-band (诊断 3A, 3C 〇.4, 3B) ----------
const pt = [0, 0, 0, 0];
const kerbAt = (x, y, onlyMain = true) => {
  let best = null;
  graph.forEachNear(x, y, 14, (e, s, d) => {
    if (e.elevated || e.k > RoadClass.Minor) return;
    if (onlyMain && e.s !== RoadStandard.Main && e.s !== RoadStandard.Street) return;
    const walk = walkWidth(e), o = d - e.w / 2;
    if (walk >= 1 && o >= -0.4 && o <= walk + 0.4 && (!best || o < best.o)) best = { e, o, walk, s };
  });
  if (!best) return null;
  graph.point({ edge: best.e, dir: 1 }, best.s, 0, pt);
  return { ...best, name: nm(W.roads[best.e.road]?.n) ?? '无名路' };
};
const walkLine = (walk) => ({ 3.4: 1.5, 2.6: 1.45 })[walk] ?? Math.max(0.6, walk - 1.15);
const RAILK = { 29: '花格栏', 30: '蓝栏', 61: '矮管栏', 62: '白栏', 63: '绿栏' };
const PLANTERK = new Set([31, 32, 33]), DECOR = new Set([28]);
const POSTK = { 14: '细杆灯', 26: '挂灯', 27: '高杆灯', 40: '通信杆', 15: '庭院灯' };
const foot = new Map();
{ const L = G.amenities.colliders, O = G.amenities.owners; for (let i = 0, c = 0; i + 4 < L.length; i += 5, c++) { const o = O[c]; (foot.get(o) ?? foot.set(o, { segs: [], circles: [] }).get(o)).segs.push([L[i], L[i + 1], L[i + 2], L[i + 3]]); } }
for (const b of G.amenities.breakables) { const f = foot.get(b.start) ?? foot.set(b.start, { segs: [], circles: [] }).get(b.start); for (let k = 0; k + 2 < b.circles.length; k += 3) f.circles.push([b.circles[k], b.circles[k + 1], b.circles[k + 2]]); }
const footPts = (f, x, y) => { const P = []; for (const s of f.segs) for (let t = 0; t <= 1.0001; t += 0.25) P.push([s[0] + (s[2] - s[0]) * t, s[1] + (s[3] - s[1]) * t]); for (const c of f.circles) for (let q = 0; q < 8; q++) P.push([c[0] + Math.cos((q * Math.PI) / 4) * c[2], c[1] + Math.sin((q * Math.PI) / 4) * c[2]]); if (!P.length) P.push([x, y]); return P; };
const rails = [], fixtures = [], posts = [];
for (let i = 0; i + 4 < A.length; i += 5) {
  const [x, y, f, k, n] = A.slice(i, i + 5);
  if (RAILK[k]) { const h = n / 20, ax = -Math.sin(f), ay = Math.cos(f); rails.push({ name: RAILK[k], x, y, seg: [x - ax * h, y - ay * h, x + ax * h, y + ay * h] }); continue; }
  if (PLANTERK.has(k) || DECOR.has(k)) continue;
  if (POSTK[k]) { posts.push({ kind: POSTK[k], x, y }); continue; }
  fixtures.push({ i, k, name: AK[k] ?? `设施${k}`, x, y, f: foot.get(i) ?? { segs: [], circles: [] } });
}
{ const { seg } = G.fences.panels(); for (let i = 0; i + 3 < seg.length; i += 4) { const s = seg.slice(i, i + 4), mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2; const K = kerbAt(mx, my, false); if (!K || K.o < 0 || K.o > 0.8 || pv.onMedian(mx, my)) continue; rails.push({ name: '路缘钢栏', x: mx, y: my, seg: s }); } }
for (let i = 0; i + 2 < W.lamps.length; i += 3) posts.push({ kind: '路灯', x: W.lamps[i], y: W.lamps[i + 1] });
for (let i = 0; i + 2 < G.lanterns.length; i += 3) posts.push({ kind: '宫灯', x: G.lanterns[i], y: G.lanterns[i + 1] });
for (let i = 0; i + 3 < (W.poles ?? []).length; i += 4) posts.push({ kind: '电线杆', x: W.poles[i], y: W.poles[i + 1] });
const TRUNK = { 0: 0.24, 1: 0.27, 2: 0.2, 3: 0.22, 4: 0.2, 6: 0.11, 7: 0.2, 10: 0.27, 11: 0.24, 13: 0.2, 14: 0.2, 15: 0.12, 16: 0.13, 17: 0.2 };
const trees = [];
for (let j = 0; j + 3 < W.trees.length; j += 4) { const k = W.trees[j + 3]; if (TRUNK[k] == null) continue; trees.push({ x: W.trees[j], y: W.trees[j + 1], r: TRUNK[k] * Math.max(0.6, W.trees[j + 2]) }); }
const onPave = (x, y) => pv.contains(x, y) && !pv.onMedian(x, y) && !G.belts.contains(x, y) && !terrain.deckAt(x, y);
const landings = [];
for (const c of G.signals.crosswalks) for (const [l0, l1] of [[c.hi, c.hi + 1.6], [c.lo - 1.6, c.lo]]) landings.push({ kind: '信号斑马线', ox: c.ox, oy: c.oy, ux: c.ux, uy: c.uy, s0: c.near - 0.5, s1: c.far + 0.5, l0, l1 });
{ const P = W.paintMarks ?? []; for (let i = 0; i + 5 < P.length; i += 6) { if (P[i] !== 0) continue; const [, x, y, a, len, wid] = P.slice(i, i + 6), ux = Math.cos(a), uy = Math.sin(a);
  for (const [s0, s1] of [[-wid / 2 - 1.6, -wid / 2], [wid / 2, wid / 2 + 1.6]]) landings.push({ kind: '无灯斑马线', ox: x, oy: y, ux: -uy, uy: ux, s0, s1, l0: -len / 2 - 0.5, l1: len / 2 + 0.5, swap: true }); } }
const inLanding = (x, y) => { for (const L of landings) { const dx = x - L.ox, dy = y - L.oy; if (Math.abs(dx) + Math.abs(dy) > 60) continue; const s = dx * L.ux + dy * L.uy, l = -dx * L.uy + dy * L.ux; if (s > L.s0 && s < L.s1 && l > L.l0 && l < L.l1) return L; } return null; };
const gP = new Grid(), gF = new Grid(), gR = new Grid(), gT = new Grid();
posts.forEach((p) => gP.add(p.x, p.y, p)); fixtures.forEach((f) => gF.add(f.x, f.y, f)); rails.forEach((r) => gR.add(r.x, r.y, r)); trees.forEach((t) => gT.add(t.x, t.y, t));
const KB = 'kerb-band';
// Railing through a tree, a lamp or a pole.
for (const r of rails) {
  const L = Math.hypot(r.seg[2] - r.seg[0], r.seg[3] - r.seg[1]) / 2 + 1;
  gT.near(r.x, r.y, L, (t) => { const d = segD(t.x, t.y, ...r.seg); if (d < t.r + 0.03) put(KB, '栏杆穿过树', t.x, t.y, `${r.name} 离树心 ${d.toFixed(2)} m`); });
  gP.near(r.x, r.y, L, (p) => { const d = segD(p.x, p.y, ...r.seg); if (d < 0.15) put(KB, '栏杆穿过灯杆/电线杆', p.x, p.y, `${r.name} 穿 ${p.kind}（${d.toFixed(2)} m）`); });
}
// Fixture on a railing's line.
for (const f of fixtures) { let hit = null; gR.near(f.x, f.y, 4, (r) => { if (!hit) for (const p of footPts(f.f, f.x, f.y)) if (segD(p[0], p[1], ...r.seg) < 0.12) { hit = r; break; } }); if (hit) put(KB, '设施卡在栏杆线上', f.x, f.y, `${f.name} 碰 ${hit.name}`); }
// Railing across a crossing's landing.
for (const r of rails) for (let t = 0; t <= 1.0001; t += 0.25) { const L = inLanding(r.seg[0] + (r.seg[2] - r.seg[0]) * t, r.seg[1] + (r.seg[3] - r.seg[1]) * t); if (L) { put(KB, '栏杆挡斑马线口', r.x, r.y, `${r.name} ${L.kind}`); break; } }
// Clear width of each crossing landing on a 大/小马路 kerb: the longest run along it with nothing within 0.3 m of a walker.
for (const L of landings) {
  const mx = L.ox + (L.ux * (L.s0 + L.s1)) / 2 - (L.uy * (L.l0 + L.l1)) / 2, my = L.oy + (L.uy * (L.s0 + L.s1)) / 2 + (L.ux * (L.l0 + L.l1)) / 2;
  if (!kerbAt(mx, my)) continue;
  const wa = (L.swap ? L.l0 : L.s0) + 0.5, wb = (L.swap ? L.l1 : L.s1) - 0.5, blocks = [], who = [];
  const block = (x, y, r, what) => { const dx = x - L.ox, dy = y - L.oy, s = dx * L.ux + dy * L.uy, l = -dx * L.uy + dy * L.ux; const dep = L.swap ? s : l, wid = L.swap ? l : s, d0 = L.swap ? L.s0 : L.l0, d1 = L.swap ? L.s1 : L.l1; if (dep < d0 - r || dep > d1 + r || wid < wa - r - 0.3 || wid > wb + r + 0.3) return; blocks.push([wid - r - 0.3, wid + r + 0.3]); who.push(what); };
  gT.near(mx, my, 8, (t) => block(t.x, t.y, t.r, '树'));
  gP.near(mx, my, 8, (p) => block(p.x, p.y, 0.12, p.kind));
  gF.near(mx, my, 9, (f) => { for (const [x, y] of footPts(f.f, f.x, f.y)) block(x, y, 0.05, f.name); });
  gR.near(mx, my, 9, (r) => { for (let t = 0; t <= 1.0001; t += 0.1) block(r.seg[0] + (r.seg[2] - r.seg[0]) * t, r.seg[1] + (r.seg[3] - r.seg[1]) * t, 0.03, r.name); });
  blocks.sort((a, b) => a[0] - b[0]); let best = 0, from = wa;
  for (const [a, b] of blocks) { if (a > from) best = Math.max(best, Math.min(a, wb) - from); from = Math.max(from, b); }
  best = Math.max(best, wb - from);
  if (best < Math.min(2, wb - wa - 0.05)) put(KB, '斑马线口净宽不到 2 m', mx, my, `${L.kind} 宽 ${(wb - wa).toFixed(1)} m 净空 ${Math.max(0, best).toFixed(2)} m 挡的：${[...new Set(who)].join('、')}`);
}
// Two posts within 0.6 m (a flag hung on a lamp, 28, is not a post of its own).
posts.forEach((p, i) => gP.near(p.x, p.y, 0.6, (q) => { const j = posts.indexOf(q); if (j <= i) return; const d = Math.hypot(p.x - q.x, p.y - q.y); if (d < 0.6) put(KB, '杆和杆叠在一起（<0.6 m）', p.x, p.y, `${p.kind}+${q.kind} ${d.toFixed(2)} m`); }));
// Fixtures on the walking line of a pavement ≥ 2.5 m.
for (const f of fixtures) {
  const K = kerbAt(f.x, f.y); if (!K || K.walk < 2.5 || !onPave(f.x, f.y)) continue;
  const line = walkLine(K.walk); let lo = 9, hi = -9;
  for (const [x, y] of footPts(f.f, f.x, f.y)) { const k2 = kerbAt(x, y); if (!k2) continue; lo = Math.min(lo, k2.o); hi = Math.max(hi, k2.o); }
  if (lo < line + 0.3 && hi > line - 0.3) put(KB, '设施压人走的线', f.x, f.y, `${f.name} ${K.name} 占 ${lo.toFixed(2)}–${hi.toFixed(2)} m，人线 ${line} m`);
}
// Parked two-wheelers across a railing or through a trunk or post on a kerb.
{ const V = W.vehicles; for (let i = 0; i + 4 < V.length; i += 5) { const [x, y, h, ty] = V.slice(i, i + 4); if (ty !== 1 && ty !== 3) continue; const HL = ty === 1 ? 0.85 : 0.9, sg = [x - Math.cos(h) * HL, y - Math.sin(h) * HL, x + Math.cos(h) * HL, y + Math.sin(h) * HL]; let w = null;
  gR.near(x, y, 3, (r) => { if (!w && segSeg(sg, r.seg) < 0.08) w = `横过${r.name}`; });
  gT.near(x, y, 2, (t) => { if (!w && segD(t.x, t.y, ...sg) < t.r + 0.05) w = '穿过树干'; });
  gP.near(x, y, 2, (p) => { if (!w && segD(p.x, p.y, ...sg) < 0.15) w = `穿过${p.kind}`; });
  if (w && kerbAt(x, y, false)) put(KB, '停着的两轮车横过栏杆/穿过树杆', x, y, w); } }
// Things in the middle of a slow road (k3, 步行街, 石板路, 老巷) or a k4 path (3C 〇.4): the road nearest the thing,
// ≥ 3 m from its ends, ≥ 2 m wide, not a bridge; centre within w/4 of the centre line, or the wider side's clear width
// under 1.5 m. 观前街 and 宫巷 have a centre band of benches and signs (B12): not counted.
{
  const SLOW = (r) => r.k === 3 || r.s === RoadStandard.Pedestrian || r.s === RoadStandard.Stone || r.s === RoadStandard.OldLane;
  const BAND = new Set(['观前街', '宫巷'].map((n) => W.names.indexOf(n)).filter((i) => i >= 0));
  const sg = new Grid(20);
  W.roads.forEach((r) => { if (r.b || r.bx || r.w < 2) return; let acc = 0; const L = []; for (let k = 2; k < r.p.length; k += 2) { L.push(acc); acc += Math.hypot(r.p[k] - r.p[k - 2], r.p[k + 1] - r.p[k - 1]); } for (let k = 2; k < r.p.length; k += 2) sg.add((r.p[k - 2] + r.p[k]) / 2, (r.p[k - 1] + r.p[k + 1]) / 2, { r, ax: r.p[k - 2], ay: r.p[k - 1], bx: r.p[k], by: r.p[k + 1], s0: L[(k - 2) / 2], len: acc }); });
  const nearest = (x, y) => { let best = null; sg.near(x, y, 40, (s) => { const dx = s.bx - s.ax, dy = s.by - s.ay, L2 = dx * dx + dy * dy, u = L2 ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / L2)) : 0; const d = Math.hypot(x - s.ax - u * dx, y - s.ay - u * dy); if (!best || d - s.r.w / 2 < best.dEdge) best = { s, d, dEdge: d - s.r.w / 2, along: s.s0 + u * Math.sqrt(L2) }; }); return best; };
  const items = [];
  for (let i = 0; i + 4 < A.length; i += 5) { const k = A[i + 3]; if (RAILK[k] || POSTK[k]) continue; items.push({ x: A[i], y: A[i + 1], what: '设施 ' + (AK[k] ?? k), r: k === 25 ? 1.0 : k === 3 ? 0.7 : 0.35 }); }
  for (let i = 0; i + 3 < W.trees.length; i += 4) items.push({ x: W.trees[i], y: W.trees[i + 1], what: '树', r: W.trees[i + 3] === 8 ? 0.4 : 0.5 });
  for (const p of posts) items.push({ x: p.x, y: p.y, what: p.kind, r: 0.15 });
  { const V = W.vehicles; for (let i = 0; i + 4 < V.length; i += 5) { const t = V[i + 3]; items.push({ x: V[i], y: V[i + 1], what: t === 1 || t === 3 ? '停着的两轮车' : '停着的车', r: t === 0 ? 0.9 : t === 2 ? 1.3 : 0.35 }); } }
  for (const it of items) {
    if (carriagewayAt(it.x, it.y, SEAM)) continue;
    const nb = nearest(it.x, it.y); if (!nb || nb.dEdge > 0) continue;
    const r = nb.s.r; if (!SLOW(r) && r.k !== 4) continue;
    if (BAND.has(r.n) || nb.along < 3 || nb.along > nb.s.len - 3) continue;
    const wide = r.w / 2 + nb.d - it.r;
    if (nb.d <= r.w / 4 || wide < 1.5) put(KB, r.k === 4 ? '步道中间摆东西' : '慢行路中间摆东西', it.x, it.y, `${it.what} ${nm(r.n) ?? '无名'} 宽 ${r.w} m 离中线 ${nb.d.toFixed(2)} m`);
  }
}
// A car road's dead end that runs on into a 步行街/石板路/老巷 or a gated (nt) stretch with no ball, post or railing
// within 3 m of the end to keep cars out (3B 的 b 类 29).
{
  const stoppers = new Grid(4);
  const balls = G.paved.balls ?? []; for (let i = 0; i + 1 < balls.length; i += 2) stoppers.add(balls[i], balls[i + 1], [balls[i], balls[i + 1]]);
  for (let i = 0; i + 4 < A.length; i += 5) { const k = A[i + 3]; if (k === 37 || k === 38 || RAILK[k]) stoppers.add(A[i], A[i + 1], [A[i], A[i + 1]]); }
  { const L = G.amenities.colliders; for (let i = 0; i + 4 < L.length; i += 5) stoppers.add((L[i] + L[i + 2]) / 2, (L[i + 1] + L[i + 3]) / 2, [(L[i] + L[i + 2]) / 2, (L[i + 1] + L[i + 3]) / 2]); }
  const seen = new Set();
  for (const [id, dir] of G.traffic.deadEnds(VehicleType.Car)) {
    const e = graph.edges[id], node = dir > 0 ? e.b : e.a; if (seen.has(node)) continue; seen.add(node);
    const N = graph.nodes[node], on = N.edges.filter((o) => o !== id).map((o) => graph.edges[o]);
    const into = on.find((o) => (o.gated && o.k <= 2) || (o.s != null && o.s >= RoadStandard.Pedestrian));
    if (!into) continue;
    let near = false; stoppers.near(N.x, N.y, 4, (p) => { if (!near && Math.hypot(p[0] - N.x, p[1] - N.y) < 3) near = true; });
    if (!near) put(KB, '车路断头接铺装、口上没挡车物', N.x, N.y, `${nm(W.roads[e.road]?.n) ?? '无名'} 接 ${nm(W.roads[into.road]?.n) ?? '无名'}${into.gated ? '（道闸段）' : ` s${into.s}`}`);
  }
}

// ---------- 4. frontage-empty (诊断 3D：b 类) ----------
// Empty runs ≥ 15 m in the compact map (emptyFrontage.mjs) taken back to real metres: counted when CMAB/core has a
// building within 12 m of the real kerb at ≥ 30 % of the run's samples, and the run isn't along water (≥ 40 % wet).
{
  const core = JSON.parse(readFileSync('data/suzhou-core.json', 'utf8'));
  const flat = (p) => (Array.isArray(p[0]) ? p.flat() : p);
  const CB = core.bounds, tab = new Map(), BK = 40;
  for (let x = CB.minX; x <= CB.maxX; x += 20) for (let y = CB.minY; y <= CB.maxY; y += 20) { const [a, b] = warp(x, y), k = Math.floor(a / BK) * 100000 + Math.floor(b / BK); (tab.get(k) ?? tab.set(k, []).get(k)).push([a, b, x, y]); }
  const unwarp = (mx, my) => {
    let best = null, bd = 1e9;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const t of tab.get((Math.floor(mx / BK) + di) * 100000 + Math.floor(my / BK) + dj) ?? []) { const d = Math.hypot(t[0] - mx, t[1] - my); if (d < bd) { bd = d; best = t; } }
    let x = best ? best[2] : mx * 2, y = best ? best[3] : my * 2;
    for (let it = 0; it < 30; it++) {
      const [wx, wy] = warp(x, y), [ax, ay] = warp(x + 1, y), [bx, by] = warp(x, y + 1);
      const j11 = ax - wx, j21 = ay - wy, j12 = bx - wx, j22 = by - wy, det = j11 * j22 - j12 * j21, ex = mx - wx, ey = my - wy;
      if (Math.hypot(ex, ey) < 0.05) break;
      x += (j22 * ex - j12 * ey) / det; y += (-j21 * ex + j11 * ey) / det;
    }
    return [x, y];
  };
  const cg = new Map(), ck = (i, j) => i * 100000 + j;
  const addG = (x0, y0, x1, y1, it) => { for (let i = Math.floor(x0 / 10); i <= Math.floor(x1 / 10); i++) for (let j = Math.floor(y0 / 10); j <= Math.floor(y1 / 10); j++) (cg.get(ck(i, j)) ?? cg.set(ck(i, j), []).get(ck(i, j))).push(it); };
  for (const b of core.buildings) { const p = flat(b.p); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); } addG(x0, y0, x1, y1, { poly: p }); }
  const ci = core.infill ?? []; for (let i = 0; i + 6 < ci.length; i += 7) { const [cx, cy, a, hl, hw] = ci.slice(i, i + 5), r = Math.hypot(hl, hw); addG(cx - r, cy - r, cx + r, cy + r, { box: [cx, cy, a, hl, hw] }); }
  const coreBldg = (x, y) => { for (const it of cg.get(ck(Math.floor(x / 10), Math.floor(y / 10))) ?? []) { if (it.poly && inRing(x, y, it.poly)) return true; if (it.box) { const [cx, cy, a, hl, hw] = it.box, dx = x - cx, dy = y - cy, c = Math.cos(a), s = Math.sin(a); if (Math.abs(dx * c + dy * s) <= hl && Math.abs(-dx * s + dy * c) <= hw) return true; } } return false; };
  const WP = (raw.water.polys ?? []).map((w) => { const p = flat(w.p ?? w); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); } return { p, x0, y0, x1, y1 }; });
  const wetPoly = (x, y) => WP.some((w) => x >= w.x0 && x <= w.x1 && y >= w.y0 && y <= w.y1 && inRing(x, y, w.p));
  const walk = (r) => (r.s === 0 ? 3.4 : r.s === 1 ? 2.6 : r.s === 2 && r.w >= 5.5 ? 1.2 : 0);
  for (const run of emptyRuns(raw)) {
    if (run.len < 15) continue;
    const r = run.r, s = run.samples, mid = s[Math.floor(s.length / 2)];
    if (!inRing(mid[0], mid[1], raw.boundary)) continue;
    const o0 = r.w / 2 + (walk(r) ? walk(r) + 0.1 : 0.3) + 0.5;
    let near = 0, nWet = 0;
    for (const [x, y, nx, ny] of s) {
      let w = false; for (let o = o0 + 1; o <= o0 + 12 && !w; o += 2) w = wetPoly(x + nx * o, y + ny * o);
      if (w) nWet++;
      const [cx0, cy0] = unwarp(x, y), [cx1, cy1] = unwarp(x + nx * 3, y + ny * 3), nl = Math.hypot(cx1 - cx0, cy1 - cy0) || 1, rnx = (cx1 - cx0) / nl, rny = (cy1 - cy0) / nl;
      for (let o = o0 + 0.5; o <= o0 + 12; o += 1.5) if (coreBldg(cx0 + rnx * o, cy0 + rny * o)) { near++; break; }
    }
    if (nWet / s.length >= 0.4 || near / s.length < 0.3) continue;
    const mx = mid[0] + mid[2] * (o0 + 6), my = mid[1] + mid[3] * (o0 + 6), [rx, ry] = unwarp(mx, my);
    put('frontage-empty', '沿街空着、现实 12 m 内有楼', mx, my, `${r.n >= 0 ? raw.names[r.n] : '无名'} ${run.side} 空 ${run.len} m，现实楼占 ${Math.round((100 * near) / s.length)}%，真实坐标 (${rx.toFixed(0)},${ry.toFixed(0)})`);
  }

  // ---------- 5. bare-land (第 3 步丁批诊断) ----------
  const t1 = Date.now();
  // 街坊里的大片光地：没楼、没路（车道、路口补底、铺装街、人行道）、没水、没绿地广场绿化带、不是桥面店里台子的地，
  // 照 surface-diff.mjs 的 __meant 口径（8 = 裸地）在 1 m 格上量。墙（院墙、园墙、庙墙、城墙、工地围挡）当隔断：
  // 墙后面一块算一块。先腐蚀 2 m 再长回 2 m，楼与楼之间 4 m 以下的缝不算「大片」（缝另用覆盖率和独栋比例量）。
  // 街坊 = 被车道、人行道、铺装街和水隔开的一块地。每个街坊记最大的一块光地，列全城前 30（值 = 城内 ≥ 300 m² 的街坊数）。
  // 每块再查：地标范围（landmarks.mjs）、四级设施、OSM 里学校医院停车场操场工地的多边形、现实（core/CMAB）有楼的比例、扫街格。
  // 只在单跑时量（约 40–76 秒）：npm run check 带 --json 调这里，不量这一项；要在 --json 里也量就加 --bare-land。
  if (!JSON_OUT || process.argv.includes('--bare-land')) {
    const TB = raw.boundary, X0 = Math.floor(Math.min(...TB.filter((_, i) => i % 2 === 0))) - 2, Y0 = Math.floor(Math.min(...TB.filter((_, i) => i % 2))) - 2;
    const NX = Math.ceil(Math.max(...TB.filter((_, i) => i % 2 === 0))) + 2 - X0, NY = Math.ceil(Math.max(...TB.filter((_, i) => i % 2))) + 2 - Y0;
    const N = NX * NY, K = new Uint8Array(N); // 0 城外 1 光地 2 楼 3 街面 4 水 5 绿地广场绿化带体育场 6 桥面店里台子高处 7 墙
    const BLD = 2, STREET = 3, WATER = 4, GREEN = 5, OTHER = 6, WALL = 7;
    // Scanline fill of a flat ring on the cell centres: f(index) for each cell inside.
    const scan = (p, f) => {
      let y0 = Infinity, y1 = -Infinity; for (let i = 1; i < p.length; i += 2) { y0 = Math.min(y0, p[i]); y1 = Math.max(y1, p[i]); }
      for (let j = Math.max(0, Math.ceil(y0 - Y0 - 0.5)); j <= Math.min(NY - 1, Math.floor(y1 - Y0 - 0.5)); j++) {
        const y = Y0 + j + 0.5, xs = [];
        for (let i = 0, k = p.length - 2; i < p.length; k = i, i += 2) if ((p[i + 1] > y) !== (p[k + 1] > y)) xs.push(p[i] + ((y - p[i + 1]) * (p[k] - p[i])) / (p[k + 1] - p[i + 1]));
        xs.sort((a, b) => a - b);
        for (let q = 0; q + 1 < xs.length; q += 2) for (let i = Math.max(0, Math.ceil(xs[q] - X0 - 0.5)); i <= Math.min(NX - 1, Math.floor(xs[q + 1] - X0 - 0.5)); i++) f(j * NX + i);
      }
    };
    scan(TB, (k) => { K[k] = 1; });
    const flatP = (p) => (Array.isArray(p[0]) ? p.flat() : p);
    for (const b of W.buildings) if (!b.lf) scan(b.p, (k) => { if (K[k]) K[k] = BLD; });
    const civicRings = [];
    for (const [key, stride] of [['stadium', 7], ['courts', 6]]) { const a = (W.civic ?? {})[key] ?? []; for (let i = 0; i + stride - 1 < a.length; i += stride) { const [cx, cy, an, hl, hw] = a.slice(i, i + 5), c = Math.cos(an), s = Math.sin(an), L = hl + 2, H = hw + 2; civicRings.push([[-L, -H], [L, -H], [L, H], [-L, H]].flatMap(([u, v]) => [cx + u * c - v * s, cy + u * s + v * c])); } }
    const soft = new Uint8Array(N); // 绿地、广场、体育场：在楼、街、水之后才算
    for (const q of [...(W.plazas ?? []), ...(W.green ?? [])]) scan(flatP(q.p), (k) => { soft[k] = 1; });
    for (const p of civicRings) scan(p, (k) => { soft[k] = 1; });
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const k = j * NX + i; if (K[k] !== 1) continue;
      const x = X0 + i + 0.5, y = Y0 + j + 0.5;
      if (terrain.inWater(x, y)) K[k] = terrain.roadSurfaceAt(x, y) > 0 ? OTHER : WATER;
      else if (terrain.deckAt(x, y) || G.shops.roomAt(x, y) || terrain.platformAt(x, y, 1) !== null) K[k] = OTHER;
      else if (G.belts.contains(x, y)) K[k] = GREEN;
      else if (terrain.roadSurfaceAt(x, y) > 0 || terrain.junctionFillAt(x, y) || G.paved.paves(x, y) || G.pavements.contains(x, y)) K[k] = STREET;
      else if (soft[k]) K[k] = GREEN;
      else if (terrain.heightAt(x, y, 100) > 0.6) K[k] = OTHER;
    }
    // Walls as partitions: only cut the bare ground.
    const stroke = (ax, ay, bx, by, hw, v, only = 1) => {
      const L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L / 0.4));
      for (let s = 0; s <= n; s++) { const x = ax + ((bx - ax) * s) / n, y = ay + ((by - ay) * s) / n; const r = Math.ceil(hw);
        for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { const i = Math.floor(x - X0) + di, j = Math.floor(y - Y0) + dj; if (i < 0 || j < 0 || i >= NX || j >= NY) continue; const cx = X0 + i + 0.5, cy = Y0 + j + 0.5; if (Math.hypot(cx - x, cy - y) > hw + 0.5) continue; const k = j * NX + i; if (K[k] === only) K[k] = v; } }
    };
    const Y = W.yardWalls ?? []; for (let i = 0; i + 3 < Y.length; i += 4) stroke(Y[i], Y[i + 1], Y[i + 2], Y[i + 3], 0.2, WALL);
    const SW = W.streetWalls ?? []; for (let i = 0; i + 4 < SW.length; i += 5) stroke(SW[i], SW[i + 1], SW[i + 2], SW[i + 3], 0.3, WALL);
    for (const w of W.gardenWalls ?? []) { const p = flatP(w); for (let i = 0; i + 3 < p.length; i += 2) stroke(p[i], p[i + 1], p[i + 2], p[i + 3], 0.3, WALL); }
    for (const w of W.cityWalls ?? []) { const p = flatP(Array.isArray(w) ? w : w.p); for (let i = 0; i + 3 < p.length; i += 2) stroke(p[i], p[i + 1], p[i + 2], p[i + 3], 5.4, OTHER); }
    const siteMark = new Uint8Array(N), ST = W.sites ?? [];
    for (let i = 0; i + 6 < ST.length; i += 7) { stroke(ST[i], ST[i + 1], ST[i + 2], ST[i + 3], 0.3, WALL); const hw = 6; const L = Math.hypot(ST[i + 2] - ST[i], ST[i + 3] - ST[i + 1]); for (let s = 0; s <= L; s += 1) { const x = ST[i] + ((ST[i + 2] - ST[i]) * s) / L, y = ST[i + 1] + ((ST[i + 3] - ST[i + 1]) * s) / L; for (let o = -hw; o <= hw; o++) { const ii = Math.floor(x - X0 + o), jj = Math.floor(y - Y0); for (let d = -hw; d <= hw; d++) { const j2 = jj + d; if (ii >= 0 && j2 >= 0 && ii < NX && j2 < NY) siteMark[j2 * NX + ii] = 1; } } } }
    // Chamfer distance (3-4) to the nearest cell that isn't bare ground.
    const D = new Uint16Array(N);
    for (let k = 0; k < N; k++) D[k] = K[k] === 1 ? 65535 : 0;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const k = j * NX + i; if (!D[k]) continue; let d = D[k];
      if (i > 0) d = Math.min(d, D[k - 1] + 3); if (j > 0) { d = Math.min(d, D[k - NX] + 3); if (i > 0) d = Math.min(d, D[k - NX - 1] + 4); if (i < NX - 1) d = Math.min(d, D[k - NX + 1] + 4); } D[k] = d; }
    for (let j = NY - 1; j >= 0; j--) for (let i = NX - 1; i >= 0; i--) { const k = j * NX + i; if (!D[k]) continue; let d = D[k];
      if (i < NX - 1) d = Math.min(d, D[k + 1] + 3); if (j < NY - 1) { d = Math.min(d, D[k + NX] + 3); if (i < NX - 1) d = Math.min(d, D[k + NX + 1] + 4); if (i > 0) d = Math.min(d, D[k + NX - 1] + 4); } D[k] = d; }
    const CORE = 6; // 2 m
    const lab = new Int32Array(N).fill(-1), blobs = [], stack = new Int32Array(N);
    for (let k0 = 0; k0 < N; k0++) {
      if (D[k0] < CORE || lab[k0] >= 0) continue;
      const id = blobs.length, B = { id, cells: 0, core: 0, sx: 0, sy: 0, maxD: 0, seeds: [] }; blobs.push(B);
      let sp = 0; stack[sp++] = k0; lab[k0] = id;
      while (sp) { const k = stack[--sp], i = k % NX, j = (k - i) / NX; B.core++; B.seeds.push(k); B.maxD = Math.max(B.maxD, D[k]);
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= NX || jj >= NY) continue; const q = jj * NX + ii; if (lab[q] < 0 && D[q] >= CORE) { lab[q] = id; stack[sp++] = q; } } }
    }
    // Grow each core back by 2 m through bare ground (breadth first, all blobs together).
    let front = blobs.flatMap((B) => B.seeds);
    for (let step = 0; step < 2; step++) { const next = []; for (const k of front) { const i = k % NX, j = (k - i) / NX; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= NX || jj >= NY) continue; const q = jj * NX + ii; if (K[q] === 1 && lab[q] < 0) { lab[q] = lab[k]; next.push(q); } } } front = next; }
    let bareAll = 0, town = 0;
    const edge = blobs.map(() => new Uint32Array(8));
    for (let k = 0; k < N; k++) {
      if (K[k]) town++;
      if (K[k] === 1) bareAll++;
      const id = lab[k]; if (id < 0) continue;
      const B = blobs[id], i = k % NX, j = (k - i) / NX; B.cells++; B.sx += i; B.sy += j; B.site = (B.site ?? 0) + siteMark[k];
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= NX || jj >= NY) continue; const q = jj * NX + ii; if (lab[q] !== id) edge[id][K[q] === 1 ? 1 : K[q]]++; }
    }
    // Blocks: connected ground between streets and water (4-connected).
    const blk = new Int32Array(N).fill(-1), blocks = [];
    for (let k0 = 0; k0 < N; k0++) {
      if (blk[k0] >= 0 || !K[k0] || K[k0] === STREET || K[k0] === WATER) continue;
      const id = blocks.length, Q = { id, cells: 0, bld: 0, open: 0 }; blocks.push(Q);
      let sp = 0; stack[sp++] = k0; blk[k0] = id;
      while (sp) { const k = stack[--sp], i = k % NX, j = (k - i) / NX; Q.cells++; if (K[k] === BLD) Q.bld++; if (K[k] === GREEN || K[k] === OTHER) Q.open++;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= NX || jj >= NY) continue; const q = jj * NX + ii; if (blk[q] < 0 && K[q] && K[q] !== STREET && K[q] !== WATER) { blk[q] = id; stack[sp++] = q; } } }
    }
    // Detached houses: no other building within 0.5 m (ring to ring), by block.
    for (const q of B) {
      if (q.b.lf) continue;
      const cx = (q.x0 + q.x1) / 2, cy = (q.y0 + q.y1) / 2, ci = Math.floor(cx - X0), cj = Math.floor(cy - Y0);
      if (ci < 0 || cj < 0 || ci >= NX || cj >= NY) continue;
      const Qb = blocks[blk[cj * NX + ci]]; if (!Qb) continue;
      let touch = false;
      for (let gx = Math.floor((q.x0 - 0.5) / BG); gx <= Math.floor((q.x1 + 0.5) / BG) && !touch; gx++) for (let gy = Math.floor((q.y0 - 0.5) / BG); gy <= Math.floor((q.y1 + 0.5) / BG) && !touch; gy++) for (const o of bgrid.get(gx + ',' + gy) ?? []) {
        if (o === q || o.b.lf || o.x0 > q.x1 + 0.5 || o.x1 < q.x0 - 0.5 || o.y0 > q.y1 + 0.5 || o.y1 < q.y0 - 0.5) continue;
        let d = Infinity; for (let i = 0; i < q.b.p.length; i += 2) d = Math.min(d, ringD(q.b.p[i], q.b.p[i + 1], o.b.p)); for (let i = 0; i < o.b.p.length; i += 2) d = Math.min(d, ringD(o.b.p[i], o.b.p[i + 1], q.b.p));
        if (d <= 0.5 || inRing(q.b.p[0], q.b.p[1], o.b.p)) { touch = true; break; }
      }
      Qb.n = (Qb.n ?? 0) + 1; if (!touch) Qb.alone = (Qb.alone ?? 0) + 1;
    }
    // OSM polygons that say what open land is (学校、医院、停车场、操场、工地…), projected and warped onto the compact map.
    const osmKinds = [];
    try {
      const osm = JSON.parse(readFileSync('data/raw/suzhou-core.osm.json', 'utf8'));
      const S = 31.289, Wl = 120.596, Nl = 31.334, E = 120.645, lat0 = (S + Nl) / 2, lon0 = (Wl + E) / 2, phi = (lat0 * Math.PI) / 180;
      const MLAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi), MLON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
      const pr = ({ lat, lon }) => warp((lon - lon0) * MLON, (lat - lat0) * MLAT);
      const KIND = (t) => (['school', 'university', 'college', 'kindergarten'].includes(t.amenity) ? '学校' : t.amenity === 'hospital' ? '医院' : t.amenity === 'parking' ? '停车场'
        : ['pitch', 'stadium', 'sports_centre', 'track', 'playground'].includes(t.leisure) ? '操场' : ['construction', 'brownfield'].includes(t.landuse) ? '工地'
        : t.leisure === 'park' || t.leisure === 'garden' ? '公园园林' : t.place === 'square' || t.highway === 'pedestrian' && t.area === 'yes' ? '广场' : t.historic || t.tourism === 'attraction' ? '名胜' : t.landuse === 'religious' || t.amenity === 'place_of_worship' ? '寺观' : null);
      for (const el of osm.elements) {
        const t = el.tags ?? {}, kind = KIND(t); if (!kind) continue;
        const rings = el.type === 'way' && el.geometry?.length > 3 ? [el.geometry] : el.type === 'relation' ? (el.members ?? []).filter((m) => m.role === 'outer' && m.geometry?.length > 3).map((m) => m.geometry) : [];
        for (const g of rings) { const p = g.flatMap(pr); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); } osmKinds.push({ kind, name: t.name ?? '', p, x0, y0, x1, y1 }); }
      }
    } catch { /* no raw OSM: the column stays empty */ }
    const { landmarkAt, TIER4 } = await import('./lib/landmarks.mjs');
    const { cellBox, sweptCells } = await import('./lib/sweepCells.mjs');
    const lmAt = landmarkAt(raw), passed = new Set(sweptCells(process.cwd()).map((c) => c.id));
    const cellOf = (x, y) => { for (const c of 'ABCDEFGH') for (let r = 1; r <= 10; r++) { const [a, b, cc, d] = cellBox(c + r); if (x >= a && x < cc && y >= b && y < d) return c + r; } return '?'; };
    // The biggest blob of each block; then the town's top 30.
    const best = new Map();
    for (const Bb of blobs) {
      if (Bb.cells < 30) continue;
      const i = Math.round(Bb.sx / Bb.cells), j = Math.round(Bb.sy / Bb.cells);
      let k = Bb.seeds[0]; for (const s of Bb.seeds) { if (D[s] === Bb.maxD) { k = s; break; } }
      Bb.x = X0 + i + 0.5; Bb.y = Y0 + j + 0.5; Bb.kx = X0 + (k % NX) + 0.5; Bb.ky = Y0 + Math.floor(k / NX) + 0.5; Bb.block = blk[k];
      const o = best.get(Bb.block); if (!o || o.cells < Bb.cells) best.set(Bb.block, Bb);
    }
    const top = [...best.values()].filter((b) => b.cells >= 300 && inTown(b.kx, b.ky)).sort((a, b) => b.cells - a.cells);
    for (const Bb of top) {
      const e = edge[Bb.id], tot = e.reduce((a, b) => a + b, 0) || 1, pc = (v) => Math.round((100 * v) / tot);
      // Samples over the blob (every ~3rd cell of the core, up to 400).
      const samp = Bb.seeds.filter((_, n) => n % Math.max(1, Math.floor(Bb.seeds.length / 400)) === 0).map((s) => [X0 + (s % NX) + 0.5, Y0 + Math.floor(s / NX) + 0.5]);
      let real = 0; const osmHit = {}; const lm = {};
      for (const [x, y] of samp) {
        const [rx, ry] = unwarp(x, y); if (coreBldg(rx, ry)) real++;
        for (const o of osmKinds) if (x >= o.x0 && x <= o.x1 && y >= o.y0 && y <= o.y1 && inRing(x, y, o.p)) { const key = o.kind + (o.name ? '·' + o.name : ''); osmHit[key] = (osmHit[key] ?? 0) + 1; }
        const L = lmAt(x, y); if (L) lm[`${L.tier}级${L.name}`] = (lm[`${L.tier}级${L.name}`] ?? 0) + 1;
      }
      const [rx, ry] = unwarp(Bb.kx, Bb.ky), cell = cellOf(rx, ry);
      const t4 = TIER4.filter((t) => t.at && Math.hypot(t.at[0] - Bb.kx, t.at[1] - Bb.ky) < 70).map((t) => t.name);
      const Qb = blocks[Bb.block];
      Object.assign(Bb, {
        area: Bb.cells, radius: +(Bb.maxD / 3).toFixed(1), real: Math.round((100 * real) / samp.length),
        osm: Object.entries(osmHit).filter(([, v]) => v / samp.length >= 0.2).map(([k, v]) => `${k} ${Math.round((100 * v) / samp.length)}%`),
        landmark: Object.entries(lm).filter(([, v]) => v / samp.length >= 0.2).map(([k, v]) => `${k} ${Math.round((100 * v) / samp.length)}%`), tier4: t4,
        rim: { 楼: pc(e[BLD]), 街: pc(e[STREET]), 水: pc(e[WATER]), 绿广场: pc(e[GREEN]), 墙: pc(e[WALL]), 其它: pc(e[OTHER] + e[0]) },
        yard: e[STREET] / tot < 0.05 && (e[BLD] + e[WALL]) / tot >= 0.8, site: Bb.site > Bb.cells * 0.3,
        blockArea: Qb.cells, cover: Math.round((100 * Qb.bld) / Math.max(1, Qb.cells - Qb.open)), alone: Qb.n ? Math.round((100 * (Qb.alone ?? 0)) / Qb.n) : null, houses: Qb.n ?? 0,
        real0: [Math.round(rx), Math.round(ry)], cell, passed: passed.has(cell),
      });
    }
    // Town-wide: blocks' cover and detached share (houses ≥ 5 in the block).
    let cb = 0, cn = 0, an = 0, aa = 0; for (const Q of blocks) { if (Q.cells < 200) continue; cb += Q.bld; cn += Q.cells - Q.open; if (Q.n >= 5) { an += Q.n; aa += Q.alone ?? 0; } }
    for (const Bb of top) put('bare-land', '街坊里 ≥ 300 m² 的光地（每街坊最大一块）', Bb.kx, Bb.ky, `${Bb.area} m²`);
    for (const Bb of top.filter((b) => b.area >= 1000)) put('bare-land', '其中 ≥ 1000 m²（只列）', Bb.kx, Bb.ky, `${Bb.area} m²`);
    LIST_ONLY.add('其中 ≥ 1000 m²（只列）');
    const table = top.map((b, n) => ({ 名次: n + 1, 点: [R1(b.kx), R1(b.ky)], 重心: [R1(b.x), R1(b.y)], 面积: b.area, 最宽半径: b.radius, 院内: b.yard, 工地: b.site, 四周: b.rim, 街坊面积: b.blockArea, 街坊楼占: b.cover, 街坊独栋: b.alone, 街坊楼数: b.houses, 现实有楼: b.real, OSM: b.osm, 地标: b.landmark, 四级: b.tier4, 真实坐标: b.real0, 格: b.cell + (b.passed ? '✓' : '') }));
    bareSummary = { 城内格: town, 光地: bareAll, 光地占: +((100 * bareAll) / town).toFixed(1), 成片块数_ge300: top.length, 成片面积_ge300: top.reduce((a, b) => a + b.area, 0), 全城街坊楼占: Math.round((100 * cb) / cn), 全城独栋比例: Math.round((100 * aa) / an), 秒: +((Date.now() - t1) / 1000).toFixed(1), 前30: table.slice(0, 30), 全部: table };
  }
}

// ---------- out ----------
const results = Object.entries(rows).map(([id, cats]) => {
  const byCat = Object.fromEntries(Object.entries(cats).map(([c, l]) => [c, { 城内: l.filter((s) => s.town).length, 全城: l.length, counted: !LIST_ONLY.has(c) }]));
  const value = Object.entries(byCat).reduce((a, [, v]) => a + (v.counted ? v.城内 : 0), 0);
  return { id, value, byCat };
});
mkdirSync('data/cache/invariants', { recursive: true });
if (bareSummary) writeFileSync('data/cache/invariants/bare-land.json', JSON.stringify(bareSummary, null, 1));
writeFileSync('data/cache/invariants/plausibility.json', JSON.stringify({ seconds: +((Date.now() - t0) / 1000).toFixed(1), results, rows }, null, 1));
if (JSON_OUT) console.log(JSON.stringify({ seconds: +((Date.now() - t0) / 1000).toFixed(1), results }));
else for (const r of results) { console.log(`${r.id}\t${r.value}`); for (const [c, v] of Object.entries(r.byCat)) console.log(`  ${c}\t城内 ${v.城内}\t全城 ${v.全城}${v.counted ? '' : '\t（只列）'}`); }
if (bareSummary && !JSON_OUT) { const { 前30, 全部, ...rest } = bareSummary; console.log('bare-land 总数', JSON.stringify(rest)); for (const r of 前30) console.log(`  #${r.名次} ${r.点} ${r.面积} m² 半径${r.最宽半径} 楼占${r.街坊楼占}% 独栋${r.街坊独栋}% 现实楼${r.现实有楼}% ${r.院内 ? '院内 ' : ''}${r.工地 ? '工地 ' : ''}${r.地标.join(',')} ${r.OSM.join(',')} ${r.四级.join(',')} 格${r.格} 四周${JSON.stringify(r.四周)}`); }
process.exit(0);
