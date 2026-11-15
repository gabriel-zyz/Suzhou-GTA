// 不变量 (docs/sweep-plan.md 第 2 步): what must hold everywhere in the compact map, checked on the game's own geometry
// (src/dev/nodeWorld.ts, built in Node through Vite from public/data/suzhou-mini.json, as main.ts builds it) in seconds,
// right after build-mini has written the map. Not one check per symptom: one per rule, zero tolerance, every place
// it finds either fixed or listed by position in scripts/known-spots.json with why (no counts to stay under).
//
//   1. A carriageway (streets for cars, docs/road-standard.md) holds nothing but its surface and paint: no building,
//      house, archway post, civic piece, street furniture, pole, building site, sweep find, shopfront, paved-street
//      post or ball, tree, parked car (one along the kerb, within 2 m of the edge or in the bays, is fine: the user 11-08). Everything standing anywhere is one set, sampled along its outline.
//   2. No pavement runs onto a 大马路 or 小马路's carriageway (across a lane's mouth it carries on: R38 R46).
//   3. One surface at a point: on a carriageway no paved square (pv) and no patch of other paving than its own street's.
//   5. No house stands in the water: a building's footprint over a river, canal, moat or pond (a bank house's back wall
//      on the edge and garden pavilions aside; T47).
//   6. The ways' lines hold no point repeated and no piece under 0.5 m that the route clean (lib/routeClean.mjs step 1)
//      would take out: roadGraph makes a node of a repeated point and drops an edge under 0.5 m, and the way comes apart
//      there (无名33 (87,560), R73 r10: a pass after the first clean brought them back). Pieces between two junctions or a
//      way's ends, which the clean can't move, aren't counted.
//   4. and the coordinate checks moved out of src/dev/checks.ts (src/dev/geoChecks.ts): pavements leave 0.6 m by
//      the fixtures, rails, lamps, balls, zebras, carriageway overlaps and wiggles, paving gaps...
//
//   node scripts/invariants.mjs            every place, the new ones marked ✗; exit 1 when any is new
//   node scripts/invariants.mjs --json     { new, known, results } for scripts/check.mjs
//   node scripts/invariants.mjs --all      also print the places the known-spots list covers
//
// A seam of 0.3 m along a carriageway's edge doesn't count; a surface patch counts from 3 m² (3 one-metre cells).
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { cleanRoutes } from './lib/routeClean.mjs';

const args = process.argv.slice(2), JSON_OUT = args.includes('--json'), ALL = args.includes('--all');
const SEAM = 0.3, PATCH = 3;
/** src/world/turnLanes.ts PARKING_BAY. */
const PARKING_BAY = 2.2;
/** How far in from a carriageway's edge a car parked along the kerb reaches (a car's width and a little). */
const KERB_PARKING = 2.0;
const KNOWN_FILE = 'scripts/known-spots.json';
/** A house over the water: more than this share of its footprint, and WET_AREA m² of it at least (check 5). */
const WET_EDGE = 0.25, WET_AREA = 4;

// The game's modules read a few browser globals as they load; Node has none.
globalThis.location ??= { search: '', hash: '', href: 'http://localhost/', pathname: '/' };
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.navigator ??= { userAgent: 'node', language: 'zh-CN', languages: ['zh-CN'] };
// Anything else (document, canvases made for textures at load) takes whatever is done to it.
const any = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : any()), apply: () => any(), construct: () => any(), set: () => true });
globalThis.document ??= any();
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};
globalThis.innerWidth ??= 1280; globalThis.innerHeight ??= 720; globalThis.devicePixelRatio ??= 1;

const t0 = performance.now();
const quiet = console.info, quietLog = console.log;
console.info = () => {};
if (JSON_OUT) console.log = () => {};
const vite = await createServer({ root: process.cwd(), server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
let report;
try {
  const { buildNodeWorld } = await vite.ssrLoadModule('/src/dev/nodeWorld.ts');
  const { geoChecks } = await vite.ssrLoadModule('/src/dev/geoChecks.ts');
  const { RoadClass, RoadStandard, TREE_STRIDE } = await vite.ssrLoadModule('/src/world/types.ts');
  const { Paving } = await vite.ssrLoadModule('/src/world/surfaceLevels.ts');
  const g = buildNodeWorld(JSON.parse(readFileSync('public/data/suzhou-mini.json', 'utf8')));
  report = await run(g, await geoChecks(g), { RoadClass, RoadStandard, TREE_STRIDE, Paving });
} finally {
  await vite.close();
  console.info = quiet;
  console.log = quietLog;
}
report.seconds = +((performance.now() - t0) / 1000).toFixed(1);
if (JSON_OUT) {
  console.log(JSON.stringify(report));
} else {
  for (const s of report.spots) if (!s.known || ALL) console.log(`${s.known ? '  ' : '✗ '}${s.cat} ${s.at} ${s.what}${s.known ? `（已知：${s.known}）` : ''}`);
  for (const r of report.results.filter((r) => Number.isNaN(r.value))) console.log(`✗ ${r.id} 出错：${r.detail[0]}`);
  console.log(`不变量：${report.new} 处新问题（白名单 ${report.known} 处），${report.seconds} 秒`);
}
process.exitCode = report.new ? 1 : 0;

async function run(g, geo, { RoadClass, RoadStandard, TREE_STRIDE, Paving }) {
  const { world, graph, terrain, belts, pavements, solids } = g;
  const roadName = (e) => (e && world.roads[e.road]?.n >= 0 ? world.names[world.roads[e.road].n] : '无名路');
  const carEdge = (e) => e.k <= RoadClass.Minor && !e.elevated && (e.s === null || e.s <= RoadStandard.Lane || (e.k < RoadClass.Minor && e.s === RoadStandard.Pedestrian));
  const driveHalf = (e) => (e.s === RoadStandard.Pedestrian && e.oneway ? Math.min(e.w / 2, 3) : e.w / 2);
  /** The carriageway (x, y) is on, more than `margin` in from its edge; not in a planted belt or its island. */
  const carriagewayAt = (x, y, margin = SEAM, bay = false) => {
    if (belts.contains(x, y)) return null;
    let hit = null;
    graph.forEachNear(x, y, 16, (e, _s, d) => {
      if (hit || !carEdge(e) || d >= driveHalf(e) - margin) return;
      // A parked car or bike along the kerb is where it is in the old town (the user 11-08: 贴路缘停的照现实留着),
      // in the bays painted along it (ISSUES R56) or not; only one standing out in the lanes counts.
      if (bay && d >= driveHalf(e) - (e.bays ? PARKING_BAY : KERB_PARKING) - 0.2) return;
      hit = e;
    });
    return hit;
  };

  const spots = [];
  const STD_NAME = { 0: '大马路', 1: '小马路', 2: '小巷', 3: '步行街' };
  const add = (cat, x, y, what) => spots.push({ cat, x, y, at: `(${Math.round(x)},${Math.round(y)})`, what });

  // ----- 1. nothing on a carriageway: every thing standing, one set, sampled along its outline -----
  const things = [];
  const segsOf = (label, list) => { for (let i = 0; i + 4 < list.length; i += 5) things.push([label, list[i], list[i + 1], list[i + 2], list[i + 3]]); };
  for (const b of world.buildings) {
    if (b.lf) continue; // (a block bridging a lane: open underneath)
    const n = b.p.length / 2, label = b.n != null ? `楼 ${world.names[b.n]}` : b.s === 0 && b.g ? '小屋或老房子' : '楼';
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; things.push([label, b.p[i * 2], b.p[i * 2 + 1], b.p[j * 2], b.p[j * 2 + 1]]); }
  }
  for (const [label, list] of Object.entries(solids)) segsOf(label, list);
  const t = world.trees;
  for (let i = 0; i + TREE_STRIDE - 1 < t.length; i += TREE_STRIDE) if (!terrain.deckAt(t[i], t[i + 1])) things.push(['树', t[i], t[i + 1], t[i], t[i + 1]]);
  const v = world.vehicles;
  for (let i = 0; i + 4 < v.length; i += 5) {
    const [x, y, h, type] = [v[i], v[i + 1], v[i + 2], v[i + 3]];
    if (type === 1 || type === 3) { things.push(['停着的单车电动车', x, y, x, y]); continue; }
    const c = Math.cos(h), s = Math.sin(h), hl = type === 2 ? 5 : 2.1, hw = type === 2 ? 1.25 : 0.85;
    const P = [[hl, hw], [-hl, hw], [-hl, -hw], [hl, -hw]].map(([u, w]) => [x + u * c - w * s, y + u * s + w * c]);
    for (let k = 0; k < 4; k++) things.push(['停着的车', ...P[k], ...P[(k + 1) % 4]]);
  }
  const seen = new Set();
  for (const [label, ax, ay, bx, by] of things) {
    const L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L / 0.25));
    for (let k = 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n;
      const e = carriagewayAt(x, y, SEAM, label.startsWith('停着的'));
      if (!e) continue;
      const key = `${label}|${Math.round(x / 2)},${Math.round(y / 2)}`;
      if (!seen.has(key)) { seen.add(key); add('车行道上有东西', x, y, `${label}压在${roadName(e)}的车行道上`); }
      break;
    }
  }

  // ----- 2, 3. one surface at a point: a metre grid over every carriageway -----
  // (Only the squares paved like the pedestrian streets, pv, drawn at their level over the lanes: a plain plaza is drawn
  // under every street, ground.ts, so a street over it shows as the street.)
  const plazas = world.plazas.map((p, i) => ({ ...p, i })).filter((p) => p.pv).map((p) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < p.p.length; i += 2) { x0 = Math.min(x0, p.p[i]); x1 = Math.max(x1, p.p[i]); y0 = Math.min(y0, p.p[i + 1]); y1 = Math.max(y1, p.p[i + 1]); } return { p: p.p, i: p.i, pv: p.pv, x0, y0, x1, y1 }; });
  const inRing = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
  const plazaAt = (x, y) => plazas.find((q) => x >= q.x0 && x <= q.x1 && y >= q.y0 && y <= q.y1 && inRing(x, y, q.p));
  const cells = { 人行道压车行道: new Map(), 车行道上有广场: new Map(), 车行道上一块别的路面: new Map() };
  const done = new Set(), out = [0, 0, 0, 0];
  const PAVE = Object.fromEntries(Object.entries(Paving).map(([k, n]) => [n, k]));
  for (const e of graph.edges) {
    if (!carEdge(e) || e.a === e.b) continue;
    const half = driveHalf(e) - SEAM, L = e.line.length, leg = { edge: e, dir: 1 };
    for (let s = 0.5; s < L; s += 1) {
      for (let w = -half; w <= half + 1e-6; w += 1) {
        graph.point(leg, s, w, out);
        const x = out[0], y = out[1], key = `${Math.round(x)},${Math.round(y)}`;
        if (done.has(key)) continue;
        done.add(key);
        if (belts.contains(x, y) || terrain.deckAt(x, y)) continue;
        // Where two streets' carriageways meet, the junction's surfaces meet too: only one street's ground counts.
        let others = 0;
        // (Its surface as drawn: the street's width and its apron, and a little; R61 brick starts at the streets it meets.)
        graph.forEachNear(x, y, 16, (o, _s, d) => { if (o !== e && o.road !== e.road && d < o.w / 2 + 1.5) others++; });
        // (A lane's mouth isn't counted: the street's pavement carries on across it, R38 R46.)
        if ((e.s === null || e.s < RoadStandard.Lane) && pavements.contains(x, y)) cells.人行道压车行道.set(key, [x, y, roadName(e)]);
        if (others) continue;
        const pz = plazaAt(x, y);
        if (pz) cells.车行道上有广场.set(key, [x, y, `${roadName(e)}（${STD_NAME[e.s] ?? '路'}）在第 ${pz.i} 块广场下面`]);
        // What this street is paved with at this distance from its middle (terrain.ts roadPaving: [paving, from]).
        const p = terrain.roadPaving.get(e.road), own = p && Math.abs(w) >= p[1] ? p[0] : Paving.Asphalt;
        const here = terrain.pavingAt(x, y);
        if (here !== own && here !== Paving.Sidewalk) cells.车行道上一块别的路面.set(key, [x, y, `${roadName(e)}本身是${PAVE[own]}，这块是${PAVE[here]}`]);
      }
    }
  }
  for (const [cat, map] of Object.entries(cells)) {
    // Patches: cells joined at a side or corner; one of PATCH m² or more counts.
    const left = new Set(map.keys());
    for (const k0 of map.keys()) {
      if (!left.has(k0)) continue;
      left.delete(k0);
      const group = [k0];
      for (let i = 0; i < group.length; i++) {
        const [gx, gy] = group[i].split(',').map(Number);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const k = `${gx + dx},${gy + dy}`; if (left.has(k)) { left.delete(k); group.push(k); } }
      }
      if (group.length < PATCH) continue;
      let sx = 0, sy = 0;
      for (const k of group) { const [x, y] = map.get(k); sx += x; sy += y; }
      add(cat, sx / group.length, sy / group.length, `${map.get(k0)[2]}，约 ${group.length} m²`);
    }
  }

  // ----- 5. no house standing in the water: a building's footprint over a river, canal, moat or pond (terrain.inWater) -----
  // (A house on the bank may put its back wall on the water's edge, as the old town's canal-side houses do, and a
  // garden's pavilion or a 水榭 stands over its pond: those are WET_EDGE of its footprint at most, or pavilions. More
  // than that is a house built in the river: 干将路's frontage put in the median, T47.)
  for (const b of world.buildings) {
    if (b.lf || b.s === 8) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < b.p.length; k += 2) { x0 = Math.min(x0, b.p[k]); x1 = Math.max(x1, b.p[k]); y0 = Math.min(y0, b.p[k + 1]); y1 = Math.max(y1, b.p[k + 1]); }
    let all = 0, wet = 0, sx = 0, sy = 0;
    for (let x = x0 + 0.25; x < x1; x += 0.5) for (let y = y0 + 0.25; y < y1; y += 0.5) {
      if (!inRing(x, y, b.p)) continue;
      all++;
      if (terrain.inWater(x, y)) { wet++; sx += x; sy += y; }
    }
    if (wet && wet * 0.25 >= WET_AREA && wet > WET_EDGE * all) add('楼压水面', sx / wet, sy / wet, `${b.n != null ? `楼 ${world.names[b.n]}` : b.s === 0 && b.g ? '小屋或老房子' : '楼'}${b.tr ? `（现实表 ${b.tr}）` : ''}有 ${(wet * 0.25).toFixed(0)} m²（${Math.round((wet / all) * 100)}%）压在水面上`);
  }

  // ----- 6. no repeated point or half-metre piece the route clean would take out (R73 r10) -----
  {
    const copy = world.roads.map((r) => ({ ...r, p: r.p.slice(), sg: r.sg?.slice() }));
    cleanRoutes(copy, { dupesOnly: true });
    world.roads.forEach((r, i) => {
      if (copy[i].p.length === r.p.length) return;
      for (let k = 2; k < r.p.length; k += 2) {
        const d = Math.hypot(r.p[k] - r.p[k - 2], r.p[k + 1] - r.p[k - 1]);
        if (d < 0.5) add('路线坏点', r.p[k], r.p[k + 1], `${r.n != null ? world.names[r.n] : `路 #${i}`}${d === 0 ? '重复点' : ` ${d.toFixed(2)} m 碎段`}`);
      }
    });
  }

  // ----- 4. the moved coordinate checks -----
  for (const r of geo) for (const [x, y] of r.spots) add(r.id, x, y, r.detail.find((d) => d.includes(`(${Math.round(x)},${Math.round(y)})`))?.split('：')[0] ?? '');

  // ----- the known places -----
  const known = JSON.parse(readFileSync(KNOWN_FILE, 'utf8')).spots;
  for (const s of spots) {
    const k = known.find((k) => k.cat === s.cat && Math.hypot(k.x - s.x, k.y - s.y) <= 3);
    if (k) s.known = `${k.issue} ${k.why}`;
  }
  const fresh = spots.filter((s) => !s.known).length;
  const byCat = {};
  for (const s of spots) (byCat[s.cat] ??= { new: 0, known: 0 })[s.known ? 'known' : 'new']++;
  return { new: fresh, known: spots.length - fresh, byCat, spots, results: geo.map(({ id, value, detail, time }) => ({ id, value, detail, time })) };
}
