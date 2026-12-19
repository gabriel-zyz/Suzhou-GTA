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
//      on the edge and garden pavilions aside; T47). No 填空屋 stands on a building or on another 填空屋 (丁1a, B170).
//      The yard walls put along the lanes (丁1c, B170) rest on a building or wall at both ends, and stand on no street,
//      pavement or path, in no building, before no door or shop, along or across no other wall (--old-walls: all walls).
//      The lanes' paving out to the walls (丙3, R91) lies on no carriageway, pavement, path, square, lawn, water or other
//      strip, and runs through no house or wall (巷边铺面压别的面).
//   6. The ways' lines hold no point repeated and no piece under 0.5 m that the route clean (lib/routeClean.mjs step 1)
//      would take out: roadGraph makes a node of a repeated point and drops an edge under 0.5 m, and the way comes apart
//      there (无名33 (87,560), R73 r10: a pass after the first clean brought them back). Pieces between two junctions or a
//      way's ends, which the clean can't move, aren't counted.
//   7. A tree on a 大马路 or 小马路's pavement stands in the strip by the kerb (its middle within TREE_KERB of it) or
//      behind the line people walk first (crowd.ts sidewalk(): 1.5 m out on a 3.4 m pavement, 1.45 on 2.6), a trunk
//      0.27 and a body 0.35 clear of it either way, and not in a bench, bin, board, pole or lamp (TREE_CLEAR of it): 人民路
//      (-80,-304), whose camphors 1.0–1.2 m out put the walkers on the carriageway, r11 diag A, ISSUES R77.
//   8. One railing along a kerb, not two side by side: no two railings (the game's steel ones from the road data and the
//      placed panels) run the same way within 1.5 m of each other (干将东路's lattice behind the grey rail, R80).
//   9. Nothing standing on a pitch, a court, a track or in a parking bay but a car in its bay (丁3, B189).
//   4. and the coordinate checks moved out of src/dev/checks.ts (src/dev/geoChecks.ts): pavements leave 0.6 m by
//      the fixtures, rails, lamps, balls, zebras, carriageway overlaps and wiggles, paving gaps...
//   Self-test (red7 批一, selfTest below): bad cases made on purpose that the narrowed measures must still find (poles in
//   the middle of carriageways, the asphalt drawn untrimmed); one missed counts as a new place, 检查自测没报.
//
//   node scripts/invariants.mjs            every place, the new ones marked ✗; exit 1 when any is new
//   node scripts/invariants.mjs --json     { new, known, results } for scripts/check.mjs
//   node scripts/invariants.mjs --all      also print the places the known-spots list covers
//   node scripts/invariants.mjs --data=F   check another compact map (an earlier round's), known-spots as for this one
//
// A seam of 0.3 m along a carriageway's edge doesn't count; a surface patch counts from 3 m² (3 one-metre cells).
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { cleanRoutes } from './lib/routeClean.mjs';
import { clipPts } from './lib/laneWalls.mjs';
import { SEAM, carriageways, standsOut } from './lib/parkedCar.mjs';
import { laneStanders, wallIndex } from './lib/laneAsphalt.mjs';
import { asphaltHalf, narrowLane } from '../src/world/surfaceLevels.ts';
import { parkedOn } from './lib/parkedClear.mjs';
import { streetWater } from './lib/waterOffStreets.mjs';
import { checkGardenModels } from './lib/gardenModels.mjs';
import { bareFloor, vergeIssues } from './lib/vergeChecks.mjs';

const args = process.argv.slice(2), JSON_OUT = args.includes('--json'), ALL = args.includes('--all'), OLD_WALLS = args.includes('--old-walls');
/** --geo=id,…: only these coordinate checks (geoChecks.ts), no invariants or self-test — a landmark check alone in
 *  a minute or two instead of the whole set's 11–15 (B248 写手报的拖慢). check.mjs passes it when --only names nothing else. */
const GEO_ONLY = args.find((a) => a.startsWith('--geo='))?.slice(6).split(',').filter(Boolean);
/** --data=<file>: another compact map than public/data's (an earlier round's, to tell what a change brought). */
const DATA = args.find((a) => a.startsWith('--data='))?.slice(7) ?? process.env.MAP ?? 'public/data/suzhou-mini.json';
/** --bare-floor: also print where the floor shows just outside a pavement's back or a lane's edge (vergeChecks.mjs bareFloor;
 *  print only until the whole map is made with vergeFill, when the main thread makes it a rule: ISSUES 沿街不留裸地). */
const BARE_FLOOR = args.includes('--bare-floor');
const PATCH = 3;
const KNOWN_FILE = 'scripts/known-spots.json';
/** A house over the water: more than this share of its footprint, and WET_AREA m² of it at least (check 5). */
const WET_EDGE = 0.25, WET_AREA = 4;
/** Check 7: a tree's middle this far out from the kerb at most, or this near the pavement's back, or clear of a thing. */
const TREE_KERB = 0.85, TREE_CLEAR = 0.5;
/** TreeKind Bamboo, Shrub, Pot, Planter (src/world/types.ts). */
const NOT_TREES = new Set([5, 8, 9, 12]);
/** Check 7: the first line people walk on a 3.4 m and a 2.6 m pavement (crowd.ts sidewalk()), and a trunk and a body. */
const WALK_LINE = { 3.4: 1.5, 2.6: 1.45 }, TRUNK_BODY = 0.62;
/** Check 7: Amenity WhiteBox, WoodBox, Trough (src/world/amenities.ts), and how far from one's middle a tree is in it. */
const PLANTERS = new Set([31, 32, 33]), PLANTER_REACH = 0.8;
/** Check 8: the placed railings (Amenity Lattice, BlueRail, KerbRail, WhiteRail, GreenRail; a panel's n its length in dm). */
const RAIL_KINDS = { 29: '花格栏', 30: '蓝白栏', 61: '矮管栏', 62: '白栏', 63: '绿栏' };
/** Check 8: two railings this near across (m) and overlapping this far along are two where one stands. */
const RAIL_PAIR = 1.5, RAIL_OVERLAP = 0.5;
/** A bank railing piece this near a ladder (along the bank) stands across it (check 8, 修A P63). */
const LADDER_SPAN = 0.3;
/** Self-test: car-road-into-paved with the asphalt untrimmed finds this many places at least (22 on 13fa485's map). */
const CRIP_MIN = 10;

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

/** laneClutter.ts's door test and door stretches (B273), loaded with the game's modules. */
let clutterInDoor, doorStretches;
const t0 = performance.now();
const quiet = console.info, quietLog = console.log;
console.info = () => {};
if (JSON_OUT) console.log = () => {};
const vite = await createServer({ root: process.cwd(), server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
let report;
try {
  const { buildNodeWorld } = await vite.ssrLoadModule('/src/dev/nodeWorld.ts');
  const geoMod = await vite.ssrLoadModule('/src/dev/geoChecks.ts');
  const { geoChecks, gatedWalk } = geoMod;
  const { RoadClass, RoadStandard, TREE_STRIDE } = await vite.ssrLoadModule('/src/world/types.ts');
  const { Paving } = await vite.ssrLoadModule('/src/world/surfaceLevels.ts');
  const { walkWidth } = await vite.ssrLoadModule('/src/world/pavements.ts');
  ({ clutterInDoor, doorStretches } = await vite.ssrLoadModule('/src/world/laneClutter.ts'));
  const data = JSON.parse(readFileSync(DATA, 'utf8'));
  // (The 填空屋 as written, before buildNodeWorld appends them to the buildings: check 5's houses on buildings.)
  const nOsm = data.buildings.length, infill = data.infill.slice();
  const g = buildNodeWorld(data);
  const T = { RoadClass, RoadStandard, walkWidth };
  const thingAt = thingCarriageways(g, T, gatedWalk);
  if (GEO_ONLY) report = geoOnly(await geoChecks(g, GEO_ONLY));
  else report = await run(g, await geoChecks(g), { RoadClass, RoadStandard, TREE_STRIDE, Paving, walkWidth, nOsm, infill, thingAt, gatedWalk });
  // The self-test (red7 批一): each narrowed measure still finds a bad case made on purpose; one it misses is a new place.
  const { lines, fails } = GEO_ONLY ? { lines: [], fails: [] } : await selfTest(g, geoMod, T, thingAt);
  report.selftest = lines;
  for (const what of fails) { report.spots.push({ cat: '检查自测没报', x: 0, y: 0, at: '-', what }); report.new++; (report.byCat['检查自测没报'] ??= { new: 0, known: 0 }).new++; }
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
  for (const l of report.selftest ?? []) console.log(`自测：${l}`);
  for (const l of report.models ?? []) console.log(`园林模型：${l}`);
  const noteBy = {};
  for (const s of report.notes ?? []) noteBy[s.cat] = (noteBy[s.cat] ?? 0) + 1;
  for (const [cat, n] of Object.entries(noteBy)) console.log(`只打印（不拦）：${cat} ${n} 处${ALL ? '：' + report.notes.filter((s) => s.cat === cat).map((s) => `${s.at} ${s.what}`).join('；') : ''}`);
  console.log(`不变量：${report.new} 处新问题（白名单 ${report.known} 处），${report.seconds} 秒`);
}
process.exitCode = report.new ? 1 : 0;

/**
 * Check 1's carriageway for the things standing (not the parked cars, which keep lib/parkedCar.mjs's own measure, the one
 * build-mini's last pass takes them out by): parkedCar.mjs's carriagewayAt over the graph less the paved edges shut behind
 * a gate (geoChecks.ts gatedWalk: the stone footbridges of 悬桥巷 and 钮家巷), which are walked, not driven. The pole at
 * 悬桥巷's 新桥 (462,324) stood on one (red7 批一). parkedCar.mjs is in the generator's closure, so it is left as it is.
 */
function thingCarriageways(g, T, gatedWalk) {
  const graph = { forEachNear: (x, y, r, fn) => g.graph.forEachNear(x, y, r, (e, s, d) => { if (!gatedWalk(e)) fn(e, s, d); }) };
  return carriageways({ graph, belts: g.belts }, T).carriagewayAt;
}

/**
 * The narrowed measures still fail on a bad case (red7 批一; like frontage-selftest): a pole put in the middle of a plain
 * street, of a gated lane (R36 R37: the town's traffic kept out, still a carriageway) and of a paved street cars use
 * (宫巷 south) is found by furniture-on-carriageways and by check 1; car-road-into-paved with the asphalt drawn untrimmed
 * (ground.ts's trims off: the lanes' asphalt runs on to the paved streets' middles, as before R38's fix) finds at least
 * CRIP_MIN. Returns the lines to print and what it missed.
 */
async function selfTest(g, { geoChecks, carRoadIntoPaved, carEdge, gatedWalk }, T, thingAt) {
  const { world, graph, terrain, belts } = g;
  const lines = [], fails = [];
  const at = (x, y) => `(${Math.round(x)},${Math.round(y)})`;
  const carEdgeNear = (x, y) => !!thingAt(x, y, 0);
  const pick = (what, f) => {
    for (const e of graph.edges) {
      if (e.a === e.b || e.line.length < 10 || !f(e)) continue;
      const p = graph.point({ edge: e, dir: 1 }, e.line.length / 2, 0, [0, 0, 0, 0]);
      if (!terrain.deckAt(p[0], p[1]) && !belts.contains(p[0], p[1])) return { what, x: p[0], y: p[1] };
    }
    fails.push(`找不到${what}来放自测的杆`);
    return null;
  };
  const probes = [
    pick('大马路车道正中', (e) => carEdge(e) && e.s === T.RoadStandard.Main),
    pick('闸住的巷子车道正中', (e) => carEdge(e) && e.gated && e.s === T.RoadStandard.Lane),
    pick('走车的铺装街正中', (e) => carEdge(e) && !e.gated && e.s === T.RoadStandard.Pedestrian),
  ].filter(Boolean);
  const poles = world.poles ?? (world.poles = []), n0 = poles.length;
  for (const p of probes) poles.push(p.x, p.y, 0, 0);
  let spots = [];
  try { spots = (await geoChecks(g, ['furniture-on-carriageways']))[0]?.spots ?? []; } finally { poles.length = n0; }
  for (const p of probes) {
    const geo = spots.some(([x, y]) => Math.hypot(x - p.x, y - p.y) < 0.5), own = !!thingAt(p.x, p.y, SEAM);
    if (!geo) fails.push(`furniture-on-carriageways 没报${p.what}的杆 ${at(p.x, p.y)}`);
    if (!own) fails.push(`车行道上有东西 没报${p.what}的杆 ${at(p.x, p.y)}`);
    lines.push(`${p.what} ${at(p.x, p.y)} 放一根杆：furniture-on-carriageways ${geo ? '报' : '没报'}、车行道上有东西 ${own ? '报' : '没报'}`);
  }
  // 修B (R94): a pole put 0.5 m past a narrow lane's width, on its drawn asphalt (w/2 + 0.8), no wall within 1.5 m, is found.
  {
    const walls = wallIndex(world), pt = [0, 0, 0, 0];
    let probe = null;
    for (const e of graph.edges) {
      const r = world.roads[e.road];
      if (probe || e.a === e.b || e.elevated || gatedWalk(e) || e.line.length < 10 || !r || !narrowLane(r)) continue;
      graph.point({ edge: e, dir: 1 }, e.line.length / 2, 0, pt);
      const x = pt[0] - pt[3] * (r.w / 2 + 0.5), y = pt[1] + pt[2] * (r.w / 2 + 0.5);
      if (walls.dist(x, y, 2) > 1.5 && !terrain.deckAt(x, y) && !belts.contains(x, y) && asphaltHalf(r) > r.w / 2 + 0.5 && !carEdgeNear(x, y)) probe = { x, y };
    }
    if (!probe) fails.push('找不到窄巷来放自测的杆（修B）');
    else {
      const poles = world.poles ?? (world.poles = []), n0 = poles.length;
      poles.push(probe.x, probe.y, 0, 0);
      let hit = false;
      try { hit = laneStanders(g, { gated: gatedWalk }).some((f) => f.list === 'poles' && f.at === n0 && !f.hug); } finally { poles.length = n0; }
      if (!hit) fails.push(`车行道上有东西 没报窄巷画出来的沥青上的杆 ${at(probe.x, probe.y)}`);
      lines.push(`窄巷离路边 0.5 m（画出来的沥青上）${at(probe.x, probe.y)} 放一根杆：车行道上有东西 ${hit ? '报' : '没报'}`);
    }
  }
  // 修C (V47): an e-bike put on a street tree's trunk is found by 停着的车压着东西.
  {
    const t = world.trees, v = world.vehicles, n0 = v.length;
    let k = -1;
    for (let i = 0; i + 3 < t.length; i += 4) if (![5, 8, 9, 12].includes(t[i + 3]) && !terrain.deckAt(t[i], t[i + 1])) { k = i; break; }
    if (k < 0) fails.push('找不到树来放自测的电动车（修C）');
    else {
      v.push(t[k] + 0.5, t[k + 1], 0, 1, 0);
      let hit = false;
      try { hit = parkedOn(g).some((p) => p.i === n0); } finally { v.length = n0; }
      if (!hit) fails.push(`停着的车压着东西 没报压着树的电动车 ${at(t[k], t[k + 1])}`);
      lines.push(`树 ${at(t[k], t[k + 1])} 旁 0.5 m 放一辆电动车（车尾穿树干）：停着的车压着东西 ${hit ? '报' : '没报'}`);
    }
  }
  // B273: a thing put against a lane's wall in the middle of a door stretch is found by 巷子杂物挡门.
  {
    const it0 = g.clutter?.items?.[0];
    if (!it0) fails.push('没有巷子杂物来放自测的门口（B273）');
    else {
      const b = world.buildings[it0.building], n = b.p.length / 2, j = (it0.edge + 1) % n;
      const len = Math.hypot(b.p[j * 2] - b.p[it0.edge * 2], b.p[j * 2 + 1] - b.p[it0.edge * 2 + 1]);
      const [d0, d1] = doorStretches(len, it0.front)[0];
      const why = clutterInDoor(world, g.shops, { ...it0, at: (d0 + d1) / 2 });
      if (!why) fails.push(`巷子杂物挡门 没报放在门口正中的东西 ${at(it0.x, it0.y)}`);
      lines.push(`巷子杂物 ${at(it0.x, it0.y)} 挪到第一扇门的正中：巷子杂物挡门 ${why ? '报' : '没报'}`);
    }
  }
  // 修C (R95): a made-up pond 3 m across on a 小马路's pavement, away from any bridge, is found by 路面在水里.
  {
    const pt = [0, 0, 0, 0];
    let probe = null;
    for (const e of graph.edges) {
      if (probe || e.a === e.b || e.elevated || e.line.length < 20 || e.s !== T.RoadStandard.Street) continue;
      graph.point({ edge: e, dir: 1 }, e.line.length / 2, 0, pt);
      const o = e.w / 2 + 1.3, x = pt[0] - pt[3] * o, y = pt[1] + pt[2] * o;
      if (g.pavements.contains(x, y) && !terrain.inWater(x, y) && !terrain.deckAt(x, y)) probe = { x, y };
    }
    if (!probe) fails.push('找不到小马路人行道来放自测的水（修C）');
    else {
      const wet = (x, y) => Math.hypot(x - probe.x, y - probe.y) < 1.5 || terrain.inWater(x, y);
      const hit = streetWater(g, { wet, walkWidth: T.walkWidth }).some((c) => Math.hypot(c.x - probe.x, c.y - probe.y) < 3);
      if (!hit) fails.push(`路面在水里 没报人行道上的水 ${at(probe.x, probe.y)}`);
      lines.push(`小马路人行道 ${at(probe.x, probe.y)} 放一片 3 m 的水：路面在水里 ${hit ? '报' : '没报'}`);
    }
  }
  // (Those carEdge took before: k 1 or 2 mapped, paved, gated.)
  const walk = graph.edges.filter((e) => e.a !== e.b && !e.elevated && e.k < T.RoadClass.Minor && gatedWalk(e));
  lines.push(`闸住的铺装路段不再算车行道 ${walk.length} 段：${walk.map((e) => `${at(e.line.pts[0], e.line.pts[1])}${terrain.deckAt(e.line.pts[0], e.line.pts[1]) ? '桥面' : ''}`).join(' ')}`);
  const real = carRoadIntoPaved(g).length, off = carRoadIntoPaved(g, () => 0).length;
  if (off < CRIP_MIN) fails.push(`car-road-into-paved 沥青不裁时只报 ${off} 处（应 ≥ ${CRIP_MIN}）`);
  lines.push(`car-road-into-paved 沥青不裁时报 ${off} 处（应 ≥ ${CRIP_MIN}；照裁切 ${real} 处）`);
  return { lines, fails };
}

/**
 * Check 2 at the moat bridges' ends (丙1, ISSUES R88): a moat deck's carriageways are no graph edges, so the grid above
 * skips them (deckAt). Along each of a deck's carriageways (`cw`, the lane's middle), every BH_STEP m: over the deck no
 * pavement; past the deck's end, where a car street crosses its line within BH_REACH m, on into that street up to its
 * middle (a divided street's two carriageways: up to the middle between them) every point on a carriageway
 * (carriagewayAt, no deckAt to fall back on) and on no pavement. On 13fa485's map 娄门桥 and 相门桥 ran over 莫邪路's
 * pavement and five more bridges met their cross street with no junction (the pavement ran on across them). One spot
 * per deck end and carriageway, at its first bad point.
 */
function bridgeHeads(world, pavements, carriagewayAt, add) {
  const BH_STEP = 0.25, BH_REACH = 40, BH_PAIR = 20, BH_ON = 2.5;
  const cars = world.roads.filter((r) => r.k <= 2 && !r.bx);
  const nameOf = (r) => (r.n >= 0 ? world.names[r.n] : '无名路');
  // Where the segment p + t·d, 0 ≤ t ≤ L, crosses a road's line: [{ t, r }].
  const hits = (px, py, dx, dy, L) => {
    const out = [];
    for (const r of cars) for (let j = 0; j + 3 < r.p.length; j += 2) {
      const ax = r.p[j], ay = r.p[j + 1], ex = r.p[j + 2] - ax, ey = r.p[j + 3] - ay, den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((ax - px) * ey - (ay - py) * ex) / den, u = ((ax - px) * dy - (ay - py) * dx) / den;
      if (t >= 0 && t <= L && u >= 0 && u <= 1) out.push({ t, r });
    }
    return out.sort((a, b) => a.t - b.t);
  };
  for (const m of world.moatBridges ?? []) {
    const P = [];
    for (let i = 0; i + 1 < m.p.length; i += 2) P.push([m.p[i], m.p[i + 1]]);
    // The deck's own name: the bridge way nearest its middle.
    const mid = P[Math.floor(P.length / 2)];
    let own = null, od = Infinity;
    for (const r of world.roads) if (r.bx) for (let j = 0; j + 3 < r.p.length; j += 2) {
      const ax = r.p[j], ay = r.p[j + 1], ex = r.p[j + 2] - ax, ey = r.p[j + 3] - ay, l2 = ex * ex + ey * ey || 1;
      const u = Math.max(0, Math.min(1, ((mid[0] - ax) * ex + (mid[1] - ay) * ey) / l2)), d = Math.hypot(mid[0] - ax - ex * u, mid[1] - ay - ey * u);
      if (d < od) { od = d; own = r; }
    }
    const lanes = [];
    for (let k = 0; k + 4 < m.cw.length; k += 5) lanes.push(m.cw[k]);
    for (const off of lanes) {
      // Over the deck: no pavement under its carriageway.
      let bad = null;
      for (let i = 0; i + 1 < P.length && !bad; i++) {
        const [ax, ay] = P[i], [bx, by] = P[i + 1], L = Math.hypot(bx - ax, by - ay) || 1, tx = (bx - ax) / L, ty = (by - ay) / L;
        for (let s = 0; s <= L && !bad; s += BH_STEP) { const x = ax + tx * s + ty * off, y = ay + ty * s - tx * off; if (pavements.contains(x, y)) bad = [x, y]; }
      }
      if (bad) add('桥头不通', bad[0], bad[1], `${nameOf(own)}的护城河桥面车道下面有人行道（车道偏 ${off} m）`);
      for (const end of [0, 1]) {
        const [ex, ey] = end ? P[P.length - 1] : P[0], [qx, qy] = end ? P[P.length - 2] : P[1], L = Math.hypot(ex - qx, ey - qy) || 1;
        // Out along the deck's line from its end; the lane to the right of the line by `off` (moatCrossings.mjs cw).
        const tx = (ex - qx) / L, ty = (ey - qy) / L, sgn = end ? 1 : -1, sx = ex + sgn * ty * off, sy = ey - sgn * tx * off;
        // On along the street: each step goes the way of the nearest piece of a street of the bridge's name (its line
        // bends: 清塘路), straight on where there is none within BH_ON; the crossings met on the way, [{ s, r }].
        const pts = [], met = [];
        let x = sx, y = sy, dx = tx, dy = ty;
        for (let s = 0; s <= BH_REACH; s += BH_STEP) {
          pts.push([x, y, s]);
          let best = null;
          for (const r of world.roads) {
            if (r.k > 2 || (own && r.n >= 0 ? r.n !== own.n : r !== own)) continue;
            for (let j = 0; j + 3 < r.p.length; j += 2) {
              const ax = r.p[j], ay = r.p[j + 1], ex2 = r.p[j + 2] - ax, ey2 = r.p[j + 3] - ay, l2 = ex2 * ex2 + ey2 * ey2 || 1;
              const u = Math.max(0, Math.min(1, ((x - ax) * ex2 + (y - ay) * ey2) / l2)), d = Math.hypot(x - ax - ex2 * u, y - ay - ey2 * u);
              const l = Math.sqrt(l2), c = (ex2 * dx + ey2 * dy) / l;
              if (d < BH_ON && Math.abs(c) > 0.7 && (!best || d < best.d)) best = { d, ux: (ex2 / l) * Math.sign(c), uy: (ey2 / l) * Math.sign(c) };
            }
          }
          if (best) { dx = best.ux; dy = best.uy; }
          for (const h of hits(x, y, dx, dy, BH_STEP)) if (h.r.n !== own?.n || h.r.n < 0) met.push({ s: s + h.t, r: h.r });
          x += dx * BH_STEP; y += dy * BH_STEP;
        }
        if (!met.length) continue;
        const pair = met.find((h) => h.r !== met[0].r && h.r.n === met[0].r.n && h.r.n >= 0 && h.s - met[0].s < BH_PAIR);
        const D = pair ? (met[0].s + pair.s) / 2 : met[0].s;
        let first = null;
        for (const [x, y, s] of pts) {
          if (s > D + 1e-6 || first) break;
          const cw = carriagewayAt(x, y, 0), pv = pavements.contains(x, y);
          if (!cw || pv) first = [x, y, s, cw ? '在人行道上' : pv ? '不在车行道上、在人行道上' : '不在车行道上'];
        }
        if (first) add('桥头不通', first[0], first[1], `${nameOf(own)}的护城河桥${end ? '尾' : '头'}到${nameOf(met[0].r)}中线 ${D.toFixed(1)} m，第 ${first[2].toFixed(2)} m ${first[3]}（车道偏 ${off} m）`);
      }
    }
  }
}

/**
 * Check 1 at every bridge's ends (B272 ⑩, R93 复发): a carriageway carries on onto a deck with no step standing across it.
 * Every deck, level or arched, raised or lifted (surface-heights' 平桥桥头 only measured the level ones, and 人民路's
 * bridge end came back as a dark line across the road): where the ground 0.6 m out past a deck's end is a carriageway
 * (carriagewayAt), walk its middle line from there 2 m into the deck (half its length at most) every 0.1 m; heightAt
 * jumping more than DECK_STEP between two points is a face standing up across the road, one spot per deck end.
 * A level deck's end (sloped to the street, Terrain.rampDeckEnds) blocks; an arched, raised or lifted deck's is only
 * printed (`note`): none of those is sloped to the street, 201 ends on 12-19's map stood 5–7 cm over the carriageway
 * (HEAD the same), which the main thread is to decide on (ramp them or list them), 待办 ⑤. What this cannot see is a
 * seam in the drawing (the street's surface stopping short of the deck, 人民路 12-19): the heights there are whole.
 */
function deckSteps(terrain, carriagewayAt, add, note) {
  const DECK_STEP = 0.03;
  for (const d of terrain.decks) {
    const pts = d.line.pts, n = pts.length / 2, L = d.line.length;
    if (n < 2) continue;
    for (const k of [0, 1]) {
      const [ex, ey] = k ? [pts[n * 2 - 2], pts[n * 2 - 1]] : [pts[0], pts[1]];
      const [qx, qy] = k ? [pts[n * 2 - 4], pts[n * 2 - 3]] : [pts[2], pts[3]];
      const len = Math.hypot(ex - qx, ey - qy) || 1, tx = (ex - qx) / len, ty = (ey - qy) / len;
      const ox = ex + tx * 0.6, oy = ey + ty * 0.6;
      if (terrain.deckAt(ox, oy) || terrain.inWater(ox, oy) || !carriagewayAt(ox, oy, 0)) continue;
      let prev = terrain.heightAt(ox, oy), worst = 0;
      for (let u = 0.5; u >= -Math.min(2, L / 2); u -= 0.1) {
        const h = terrain.heightAt(ex + tx * u, ey + ty * u);
        worst = Math.max(worst, Math.abs(h - prev));
        prev = h;
      }
      if (worst <= DECK_STEP) continue;
      const what = `桥头${d.arched ? '（拱桥）' : d.rise ? '（高桥）' : d.lift ? '（抬高）' : ''}和车行道之间一道 ${(worst * 100).toFixed(0)} cm 的坎`;
      if (d.arched || d.rise || d.lift) note('车行道上有坎（拱桥高桥，只打印）', ex, ey, what);
      else add('车行道上有坎', ex, ey, what);
    }
  }
}

async function run(g, geo, { RoadClass, RoadStandard, TREE_STRIDE, Paving, walkWidth, nOsm, infill, thingAt, gatedWalk }) {
  const { world, graph, terrain, belts, pavements, solids } = g;
  const roadName = (e) => (e && world.roads[e.road]?.n >= 0 ? world.names[world.roads[e.road].n] : '无名路');
  // The carriageway (x, y) is on, more than `margin` in from its edge; not in a planted belt or its island (lib/parkedCar.mjs,
  // the copy build-mini's last pass takes the parked cars out with, r12).
  const { carEdge, driveHalf, carriagewayAt } = carriageways({ graph, belts }, { RoadClass, RoadStandard });

  const spots = [], notes = [];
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
  // (The signal poles too, and none on a moat bridge's deck: the deck's lanes are no graph edges, 丙1, ISSUES R88.)
  const sp = g.signals?.poles ?? [];
  for (let i = 0; i + 1 < sp.length; i += 2) {
    things.push(['红绿灯杆', sp[i], sp[i + 1], sp[i], sp[i + 1]]);
    if (terrain.deckAt(sp[i], sp[i + 1])) add('车行道上有东西', sp[i], sp[i + 1], '红绿灯杆立在护城河桥面上');
  }
  const t = world.trees;
  for (let i = 0; i + TREE_STRIDE - 1 < t.length; i += TREE_STRIDE) if (!terrain.deckAt(t[i], t[i + 1])) things.push(['树', t[i], t[i + 1], t[i], t[i + 1]]);
  const seen = new Set();
  const v = world.vehicles;
  for (let i = 0; i + 4 < v.length; i += 5) {
    const label = v[i + 3] === 1 || v[i + 3] === 3 ? '停着的单车电动车' : '停着的车', hit = standsOut(carriagewayAt, v[i], v[i + 1], v[i + 2], v[i + 3]);
    if (!hit) continue;
    const key = `${label}|${Math.round(hit.x / 2)},${Math.round(hit.y / 2)}`;
    if (!seen.has(key)) { seen.add(key); add('车行道上有东西', hit.x, hit.y, `${label}压在${roadName(hit.e)}的车行道上`); }
  }
  for (const [label, ax, ay, bx, by] of things) {
    const L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L / 0.25));
    for (let k = 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n;
      const e = thingAt(x, y, SEAM);
      if (!e) continue;
      // (Not the balls beiju.ts lays across 太监弄's and 北局's mouths: they shut those stubs, 路面表 车道数 0, B244 第二批.)
      if (label === '铺装街柱球' && g.ballShutRoads?.has(e.road)) break;
      const key = `${label}|${Math.round(x / 2)},${Math.round(y / 2)}`;
      if (!seen.has(key)) { seen.add(key); add('车行道上有东西', x, y, `${label}压在${roadName(e)}的车行道上`); }
      break;
    }
  }
  // (修B, ISSUES R94: nor on a narrow lane's asphalt as the game draws it, w/2 + 0.8 (surfaceLevels.ts asphaltHalf) past its
  // width, not only its width: a pole, lamp, lantern lamp, fixture, tree or find reaching onto it, unless it stands up
  // against a wall (lib/laneAsphalt.mjs laneStanders; build-mini's pass of the same name moves them off it).)
  for (const f of laneStanders(g, { gated: gatedWalk })) {
    if (f.hug) continue;
    const key = `${f.kind}|${Math.round(f.cx / 2)},${Math.round(f.cy / 2)}`;
    if (!seen.has(key)) { seen.add(key); add('车行道上有东西', f.cx, f.cy, `${f.kind}伸进${roadName(f.e)}画出来的沥青 ${f.need.toFixed(2)} m`); }
  }

  // (B273: nor a thing along a lane's wall, laneClutter.ts, in a doorway or against a shop's wall: clutterInDoor.)
  for (const it of g.clutter?.items ?? []) {
    const why = clutterInDoor(world, g.shops, it);
    if (why) add('巷子杂物挡门', it.x, it.y, `墙边的东西${why}`);
  }

  // (修C, ISSUES V47: nor a parked car, e-bike or bike through a tree's trunk, a pole, a lamp or a fixture anywhere, its
  // body's outline on the thing's: lib/parkedClear.mjs parkedOn, build-mini's pass of the same name slides them clear.)
  for (const p of parkedOn(g)) add('停着的车压着东西', p.hx, p.hy, `${p.kind}压着${p.what}`);

  // (修C, ISSUES R95, with check 3's one surface at a point: no pavement nor carriageway in the water, not on or beside a
  // bridge's deck; lib/waterOffStreets.mjs streetWater, build-mini's pass moves the water's edge off the streets.)
  for (const c of streetWater(g, { walkWidth })) add('路面在水里', c.x, c.y, `${roadName({ road: c.road })}的${c.kind}在水里 ${c.n} 格（0.5 m）`);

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
  // Nor any pavement or median slab on a link inside one junction, between a divided cross street's carriageways
  // (RoadGraph.insideJunction: 干将东路 between 莫邪路's halves at 相门桥, 丙1, ISSUES R88): sampled across its
  // carriageway and 2 m into the median on its left, over its middle half (the cross street's own median noses reach
  // its ends), so a change in pavements.ts that draws them again shows here. (In the median only between its two
  // halves, both inside: a wide median the cross street keeps, 北环东路's at 齐门路, is its own.)
  const inside = new Set(graph.edges.filter((e) => graph.insideJunction(e)));
  const greensNear = world.green.map((q) => { const p = q.p; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); } return { p, x0, y0, x1, y1 }; })
    .filter((q) => [...inside].some((e) => e.line.pts[0] > q.x0 - 30 && e.line.pts[0] < q.x1 + 30 && e.line.pts[1] > q.y0 - 30 && e.line.pts[1] < q.y1 + 30));
  const twin = (e, x, y) => { let t = false; graph.forEachNear(x, y, 8, (o, _s, d) => { if (!t && o !== e && inside.has(o) && o.name === e.name && d < o.w / 2 + 2.5) t = true; }); return t; };
  for (const e of inside) {
    const L = e.line.length, leg = { edge: e, dir: 1 }, half = e.w / 2, w0 = e.oneway > 0 ? -half - 2 : -half, w1 = e.oneway > 0 ? half : half + 2;
    for (let s = L / 4; s <= (3 * L) / 4; s += 0.5) {
      for (let w = w0; w <= w1 + 1e-6; w += 0.5) {
        graph.point(leg, s, w, out);
        const x = out[0], y = out[1];
        if (!terrain.deckAt(x, y) && pavements.contains(x, y) && (Math.abs(w) <= half || twin(e, x, y))) cells.人行道压车行道.set(`${Math.round(x)},${Math.round(y)}`, [x, y, `${roadName(e)}夹在路口里的一段`]);
        // Nor a lawn or bare ground there between its two halves: the whole box is asphalt (junctionFills.ts, R88).
        if (Math.abs(w) > half && twin(e, x, y) && !terrain.deckAt(x, y)) {
          let road = false;
          graph.forEachNear(x, y, 16, (o, _s, d) => { if (!road && !o.elevated && d < o.w / 2) road = true; });
          const lawn = greensNear.some((q) => x >= q.x0 && x <= q.x1 && y >= q.y0 && y <= q.y1 && inRing(x, y, q.p));
          if (lawn || (!road && !terrain.junctionFillAt(x, y))) cells.车行道上一块别的路面.set(`${Math.round(x)},${Math.round(y)}`, [x, y, `${roadName(e)}夹在路口里的一段两幅中间${lawn ? '是草地' : '露底'}`]);
        }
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
  bridgeHeads(world, pavements, carriagewayAt, add);
  deckSteps(terrain, carriagewayAt, add, (cat, x, y, what) => notes.push({ cat, x, y, at: `(${Math.round(x)},${Math.round(y)})`, what }));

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

  // And no 填空屋 standing on a building or on another 填空屋 (丁1a, ISSUES B170): 1 m² of the house's inside (points
  // 0.5 m apart, 0.3 m off its walls) 0.3 m or more inside the other (not in a courtyard's hole, not an arcade, lf).
  // build-mini's last pass takes such houses out the same way; plausibility.mjs 填空屋压楼 lists it on the buildings' grid.
  {
    const segD = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0; return Math.hypot(x - ax - u * dx, y - ay - u * dy); };
    const ringD = (x, y, r) => { let d = Infinity; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) d = Math.min(d, segD(x, y, r[j], r[j + 1], r[i], r[i + 1])); return d; };
    const BG = 20, grid = new Map();
    const put = (x0, y0, x1, y1, v) => { for (let gx = Math.floor(x0 / BG); gx <= Math.floor(x1 / BG); gx++) for (let gy = Math.floor(y0 / BG); gy <= Math.floor(y1 / BG); gy++) { const k = gx + ',' + gy; (grid.get(k) ?? grid.set(k, []).get(k)).push(v); } };
    world.buildings.slice(0, nOsm).forEach((b, i) => { if (b.lf) return; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let k = 0; k < b.p.length; k += 2) { x0 = Math.min(x0, b.p[k]); x1 = Math.max(x1, b.p[k]); y0 = Math.min(y0, b.p[k + 1]); y1 = Math.max(y1, b.p[k + 1]); } put(x0, y0, x1, y1, { b, i }); });
    const H = [];
    for (let i = 0; i + 6 < infill.length; i += 7) H.push(infill.slice(i, i + 5));
    H.forEach((h, i) => { const r = h[3] + h[4]; put(h[0] - r, h[1] - r, h[0] + r, h[1] + r, { h, i }); });
    const inHouse = (x, y, [cx, cy, a, hl, hw]) => { const c = Math.cos(a), s = Math.sin(a), dx = x - cx, dy = y - cy; return Math.abs(dx * c + dy * s) <= hl - 0.3 && Math.abs(-dx * s + dy * c) <= hw - 0.3; };
    const bigger = (p, q) => p[3] * p[4] - q[3] * q[4] || p[0] - q[0] || p[1] - q[1];
    H.forEach(([cx, cy, a, hl, hw], hi) => {
      const c = Math.cos(a), s = Math.sin(a), n = new Map();
      for (let u = -hl + 0.55; u < hl - 0.3; u += 0.5) for (let v = -hw + 0.55; v < hw - 0.3; v += 0.5) {
        const x = cx + u * c - v * s, y = cy + u * s + v * c;
        for (const o of grid.get(Math.floor(x / BG) + ',' + Math.floor(y / BG)) ?? []) {
          if (o.h ? o.i === hi || bigger(H[hi], o.h) > 0 || !inHouse(x, y, o.h) : !inRing(x, y, o.b.p) || (o.b.hl ?? []).some((q) => inRing(x, y, q)) || ringD(x, y, o.b.p) < 0.3) continue;
          n.set(o, (n.get(o) ?? 0) + 1);
        }
      }
      for (const [o, k] of n) if (k * 0.25 >= 1) { add('填空屋压楼', cx, cy, `填空屋 ${(2 * hl).toFixed(1)}×${(2 * hw).toFixed(1)} m 有 ${(k * 0.25).toFixed(1)} m² 压在${o.h ? '另一间填空屋' : o.b.n != null ? `楼 ${world.names[o.b.n]}` : '楼'}里`); break; }
    });
    // And no tree or shrub standing in a building or 填空屋 (丁2, B170): its middle inside the footprint (not in a
    // courtyard's hole, not under an arcade, lf) and more than 0.3 m in from the walls. The estates' hedge shrubs
    // (civicTrees) had been planted before the 现实表's houses came on them, 147 so.
    const TB = 10, bg = new Map();
    for (const b of world.buildings) {
      if (b.lf) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < b.p.length; k += 2) { x0 = Math.min(x0, b.p[k]); x1 = Math.max(x1, b.p[k]); y0 = Math.min(y0, b.p[k + 1]); y1 = Math.max(y1, b.p[k + 1]); }
      for (let gx = Math.floor(x0 / TB); gx <= Math.floor(x1 / TB); gx++) for (let gy = Math.floor(y0 / TB); gy <= Math.floor(y1 / TB); gy++) { const k = gx + ',' + gy; (bg.get(k) ?? bg.set(k, []).get(k)).push(b); }
    }
    const tr = world.trees;
    for (let i = 0; i + TREE_STRIDE - 1 < tr.length; i += TREE_STRIDE) {
      const x = tr[i], y = tr[i + 1];
      const b = (bg.get(Math.floor(x / TB) + ',' + Math.floor(y / TB)) ?? []).find((b) => inRing(x, y, b.p) && !(b.hl ?? []).some((q) => inRing(x, y, q)) && ringD(x, y, b.p) > 0.3);
      if (b) add('树在楼里', x, y, `${NOT_TREES.has(tr[i + 3]) ? '灌木' : '树'}（kind ${tr[i + 3]}）在${b.tr ? `表楼 ${b.tr}` : b.n != null ? `楼 ${world.names[b.n]}` : b.s === 0 && b.g ? '填空屋或老房子' : '楼'}里`);
    }
    // And no 填空屋 or other building standing in the 2 m before a street face of a 现实表 house (丁2c, B170): build-mini's
    // reading of a face (a wall 2 m or more along, a way roughly along it, 0.7, on its outer side within 32 m of the
    // carriageway); points along the middle nine tenths of the wall, 0.25–1.75 m out, inside the other more than 0.15 m
    // from its walls. 丁2b's kept houses stood 0.3–1.6 m before 21 such faces and took their doors and shops (景德路:9).
    // Printed only, not failed (丁2c): HEAD a1774c7 already had 84 (65 填空屋, 8 plain buildings, the rest named ones),
    // ISSUES 待办 ⑤; the data marks none as a part the clearing kept, so the batch's new ones can't be told apart here —
    // build-mini puts none back in the strip (照表清地裁剩的等表楼都盖完再复活), and the count is compared by hand.
    {
      const RG = 40, roadsG = new Map();
      for (const r of world.roads) {
        if (r.u || !r.p) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4), pad = r.w / 2 + 32, sg = { ax, ay, bx, by, half: r.w / 2 };
          for (let gx = Math.floor((Math.min(ax, bx) - pad) / RG); gx <= Math.floor((Math.max(ax, bx) + pad) / RG); gx++) for (let gy = Math.floor((Math.min(ay, by) - pad) / RG); gy <= Math.floor((Math.max(ay, by) + pad) / RG); gy++) { const k = gx + ',' + gy; (roadsG.get(k) ?? roadsG.set(k, []).get(k)).push(sg); }
        }
      }
      for (const b of world.buildings) {
        if (!b.tr) continue;
        const P = b.p, n = P.length / 2;
        const inP = (x, y) => inRing(x, y, P);
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n, ax = P[2 * i], ay = P[2 * i + 1], bx = P[2 * j], by = P[2 * j + 1], len = Math.hypot(bx - ax, by - ay);
          if (len < 2) continue;
          const dx = (bx - ax) / len, dy = (by - ay) / len, mx = (ax + bx) / 2, my = (ay + by) / 2;
          let nx = dy, ny = -dx;
          if (inP(mx + nx * 0.05, my + ny * 0.05)) { nx = -nx; ny = -ny; }
          const face = (roadsG.get(Math.floor(mx / RG) + ',' + Math.floor(my / RG)) ?? []).some((g) => {
            const sd = segD(mx, my, g.ax, g.ay, g.bx, g.by);
            if (sd - g.half > 32) return false;
            const L2 = (g.bx - g.ax) ** 2 + (g.by - g.ay) ** 2, u = L2 ? Math.max(0, Math.min(1, ((mx - g.ax) * (g.bx - g.ax) + (my - g.ay) * (g.by - g.ay)) / L2)) : 0;
            const cx = g.ax + u * (g.bx - g.ax), cy = g.ay + u * (g.by - g.ay);
            if ((cx - mx) * nx + (cy - my) * ny <= 0.3) return false;
            return Math.abs(((g.bx - g.ax) * dx + (g.by - g.ay) * dy) / (Math.sqrt(L2) || 1)) >= 0.7;
          });
          if (!face) continue;
          let hit = null;
          for (let t = 0.05; t < 0.96 && !hit; t += 0.1) for (const o of [0.25, 0.75, 1.25, 1.75]) {
            const x = ax + (bx - ax) * t + nx * o, y = ay + (by - ay) * t + ny * o;
            const q = (bg.get(Math.floor(x / TB) + ',' + Math.floor(y / TB)) ?? []).find((q) => q !== b && !q.tr && inRing(x, y, q.p) && !(q.hl ?? []).some((h) => inRing(x, y, h)) && ringD(x, y, q.p) > 0.15);
            if (q) { hit = { q, o, x, y }; break; }
          }
          if (hit) notes.push({ cat: '表楼临街面前有房子', x: mx, y: my, at: `(${Math.round(mx)},${Math.round(my)})`, what: `表楼 ${b.tr} 面${i} 前 ${hit.o} m 站着${hit.q.s === 0 && hit.q.g ? '填空屋' : hit.q.n != null ? `楼 ${world.names[hit.q.n]}` : '楼'}` });
        }
      }
    }
  }

  // And the yard walls put up along the lanes (丁1c, ISSUES B170; yardWalls from yardLaneFrom on) stand on nothing and
  // rest on something: both ends of a wall on a house, a building or another wall (院墙孤头); not on a carriageway, a
  // pavement or a path (院墙压路); not through a building or 填空屋 (院墙穿楼); not within 1.2 m in front of a door or a
  // shop front (院墙挡门); not along or across another wall (院墙叠墙). --old-walls: the walls before them as well.
  {
    const Y = world.yardWalls ?? [], from = OLD_WALLS ? 0 : world.yardLaneFrom ?? Y.length / 4;
    const segD = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0; return Math.hypot(x - ax - u * dx, y - ay - u * dy); };
    const G = 8, grid = new Map(), put = (x0, y0, x1, y1, v) => { for (let gx = Math.floor(x0 / G); gx <= Math.floor(x1 / G); gx++) for (let gy = Math.floor(y0 / G); gy <= Math.floor(y1 / G); gy++) { const k = gx + ',' + gy; (grid.get(k) ?? grid.set(k, []).get(k)).push(v); } };
    const near = (x, y) => grid.get(Math.floor(x / G) + ',' + Math.floor(y / G)) ?? [];
    // Every wall piece and every building edge, with its door code (buildings and 填空屋 alike, as the game has them).
    const walls = [];
    for (let i = 0; i + 3 < Y.length; i += 4) walls.push({ ax: Y[i], ay: Y[i + 1], bx: Y[i + 2], by: Y[i + 3], run: i / 4 });
    for (const w of world.gardenWalls ?? []) for (let i = 2; i < w.length; i += 2) walls.push({ ax: w[i - 2], ay: w[i - 1], bx: w[i], by: w[i + 1], run: -1 });
    const SW = world.streetWalls ?? [];
    for (let i = 0; i + 4 < SW.length; i += 5) walls.push({ ax: SW[i], ay: SW[i + 1], bx: SW[i + 2], by: SW[i + 3], run: -1 });
    for (const w of walls) put(Math.min(w.ax, w.bx) - 0.2, Math.min(w.ay, w.by) - 0.2, Math.max(w.ax, w.bx) + 0.2, Math.max(w.ay, w.by) + 0.2, { w });
    const blds = world.buildings.filter((b) => !b.lf);
    for (const b of blds) {
      const n = b.p.length / 2, fr = [];
      for (let i = 0; i + 1 < (b.fr ?? []).length; i += 2) fr[b.fr[i]] = b.fr[i + 1];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < b.p.length; k += 2) { x0 = Math.min(x0, b.p[k]); x1 = Math.max(x1, b.p[k]); y0 = Math.min(y0, b.p[k + 1]); y1 = Math.max(y1, b.p[k + 1]); }
      put(x0 - 1.3, y0 - 1.3, x1 + 1.3, y1 + 1.3, { b });
      b._fr = fr;
    }
    const inB = (x, y, inset) => near(x, y).some((q) => q.b && inRing(x, y, q.b.p) && !(q.b.hl ?? []).some((h) => inRing(x, y, h)) && (() => { let d = Infinity; for (let i = 0, j = q.b.p.length - 2; i < q.b.p.length; j = i, i += 2) d = Math.min(d, segD(x, y, q.b.p[j], q.b.p[j + 1], q.b.p[i], q.b.p[i + 1])); return d >= inset; })());
    const said = new Set();
    const once = (cat, x, y, what) => { const k = `${cat}|${Math.round(x)},${Math.round(y)}`; if (!said.has(k)) { said.add(k); add(cat, x, y, what); } };
    for (const w of walls) {
      if (w.run < from) continue;
      const L = Math.hypot(w.bx - w.ax, w.by - w.ay);
      if (L < 0.05) continue;
      const ux = (w.bx - w.ax) / L, uy = (w.by - w.ay) / L;
      // Its ends: on a building, or on another wall (the next piece of its own run counts).
      for (const [x, y] of [[w.ax, w.ay], [w.bx, w.by]]) {
        const rest = near(x, y).some((q) => (q.w ? q.w !== w && segD(x, y, q.w.ax, q.w.ay, q.w.bx, q.w.by) < 0.12 : inRing(x, y, q.b.p) || (() => { for (let i = 0, j = q.b.p.length - 2; i < q.b.p.length; j = i, i += 2) if (segD(x, y, q.b.p[j], q.b.p[j + 1], q.b.p[i], q.b.p[i + 1]) < 0.12) return true; return false; })()));
        if (!rest) once('院墙孤头', x, y, `院墙第 ${w.run} 段这头没接着楼或墙`);
      }
      const n = Math.max(2, Math.ceil(L / 0.25));
      let inside = 0, roadHit = null, doorHit = null;
      for (let k = 0; k <= n; k++) {
        const s = (L * k) / n, x = w.ax + ux * s, y = w.ay + uy * s;
        if (!roadHit) {
          const e = carriagewayAt(x, y, 0);
          if (e) roadHit = [x, y, `${roadName(e)}的车行道`];
          else if (pavements.contains(x, y)) roadHit = [x, y, '人行道'];
          else graph.forEachNear(x, y, 8, (o, _s, d) => { if (!roadHit && o.k === RoadClass.Footway && d < o.w / 2) roadHit = [x, y, '步道']; });
        }
        if (s > 0.15 && s < L - 0.15 && inB(x, y, 0.1)) inside++;
        if (!doorHit) for (const q of near(x, y)) {
          if (!q.b) continue;
          const P = q.b.p, m = P.length / 2;
          for (let i = 0; i < m && !doorHit; i++) {
            if (!q.b._fr[i]) continue;
            const px = P[i * 2], py = P[i * 2 + 1], qx = P[((i + 1) % m) * 2], qy = P[((i + 1) % m) * 2 + 1], eL = Math.hypot(qx - px, qy - py);
            if (eL < 0.8) continue;
            const ex = (qx - px) / eL, ey = (qy - py) / eL, u = (x - px) * ex + (y - py) * ey, v = (x - px) * ey - (y - py) * ex;
            if (u > 0.3 && u < eL - 0.3 && v > 0.05 && v <= 1.2) doorHit = [x, y, q.b._fr[i] === 2 ? '店面' : '门'];
          }
        }
      }
      if (roadHit) once('院墙压路', roadHit[0], roadHit[1], `院墙第 ${w.run} 段压在${roadHit[2]}上`);
      if (inside * (L / n) >= 0.25) once('院墙穿楼', w.ax + ux * L / 2, w.ay + uy * L / 2, `院墙第 ${w.run} 段有 ${(inside * L / n).toFixed(1)} m 在楼里`);
      if (doorHit) once('院墙挡门', doorHit[0], doorHit[1], `院墙第 ${w.run} 段在${doorHit[2]}前 1.2 m 内`);
      // Along or across another wall (meeting it at an end is how it rests on it).
      for (const q of near((w.ax + w.bx) / 2, (w.ay + w.by) / 2)) {
        if (!q.w || q.w === w || (q.w.run >= 0 && q.w.run < w.run && q.w.run >= from)) continue;
        const o = q.w, oL = Math.hypot(o.bx - o.ax, o.by - o.ay);
        if (oL < 0.05) continue;
        const ox = (o.bx - o.ax) / oL, oy = (o.by - o.ay) / oL;
        const s0 = (o.ax - w.ax) * ux + (o.ay - w.ay) * uy, s1 = (o.bx - w.ax) * ux + (o.by - w.ay) * uy;
        const lap = Math.min(L, Math.max(s0, s1)) - Math.max(0, Math.min(s0, s1));
        const across = Math.max(Math.abs((o.ax - w.ax) * uy - (o.ay - w.ay) * ux), Math.abs((o.bx - w.ax) * uy - (o.by - w.ay) * ux));
        if (Math.abs(ox * ux + oy * uy) > 0.95 && across < 0.3 && lap > 0.3) { once('院墙叠墙', w.ax + ux * L / 2, w.ay + uy * L / 2, `院墙第 ${w.run} 段和另一道墙叠着 ${lap.toFixed(1)} m`); break; }
        // (Crossing: each segment's ends on both sides of the other, both more than 0.15 m off it.)
        const sd = (x, y, ax, ay, dx, dy) => (x - ax) * dy - (y - ay) * dx;
        const a1 = sd(o.ax, o.ay, w.ax, w.ay, ux, uy), a2 = sd(o.bx, o.by, w.ax, w.ay, ux, uy), b1 = sd(w.ax, w.ay, o.ax, o.ay, ox, oy), b2 = sd(w.bx, w.by, o.ax, o.ay, ox, oy);
        if (a1 * a2 < 0 && b1 * b2 < 0 && Math.min(Math.abs(a1), Math.abs(a2), Math.abs(b1), Math.abs(b2)) > 0.15) { once('院墙叠墙', w.ax + ux * L / 2, w.ay + uy * L / 2, `院墙第 ${w.run} 段穿过另一道墙`); break; }
      }
    }
  }

  // And the lanes paved on to the walls (丙3, ISSUES R91, src/world/laneAprons.ts) lie on nothing else's ground: no
  // street's carriageway, pavement or path, square, lawn or water, nor another strip; and run through no house, 填空屋
  // or wall (the yard, garden and temple walls and the street finds standing as walls: 围挡, 栏墙, 石栏, 矮墙, 铁丝网),
  // measured from the lane's own edge to 0.25 m short of the strip's reach, cut 0.1 m in at its ends (巷边铺面压别的面;
  // 丁1d's strips had run behind low walls into the yards, 114 places).
  {
    const { laneAprons, apronPoint, apronRing } = await vite.ssrLoadModule('/src/world/laneAprons.ts');
    const list = laneAprons(world), rings = list.map((a) => apronRing(world, a));
    const G = 8, grid = new Map(), put = (map, x0, y0, x1, y1, v) => { for (let gx = Math.floor(x0 / G); gx <= Math.floor(x1 / G); gx++) for (let gy = Math.floor(y0 / G); gy <= Math.floor(y1 / G); gy++) { const k = gx + ',' + gy; (map.get(k) ?? map.set(k, []).get(k)).push(v); } };
    const box = (r) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let k = 0; k < r.length; k += 2) { x0 = Math.min(x0, r[k]); x1 = Math.max(x1, r[k]); y0 = Math.min(y0, r[k + 1]); y1 = Math.max(y1, r[k + 1]); } return [x0, y0, x1, y1]; };
    rings.forEach((r, i) => put(grid, ...box(r), i));
    const greens = world.green ?? [], squares = world.plazas ?? [];
    const said = new Set(), q = [0, 0];
    const edgeGrid = new Map();
    const edge = (ax, ay, bx, by, what) => put(edgeGrid, Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), { ax, ay, bx, by, what });
    for (const b of world.buildings) if (!b.lf) for (let i = 0, j = b.p.length - 2; i < b.p.length; j = i, i += 2) edge(b.p[j], b.p[j + 1], b.p[i], b.p[i + 1], '楼');
    for (let i = 0; i + 6 < infill.length; i += 7) {
      const [cx, cy, a, hl, hw] = infill.slice(i, i + 5), c = Math.cos(a), sn = Math.sin(a);
      const P = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([u, v]) => [cx + u * c - v * sn, cy + u * sn + v * c]);
      for (let e = 0; e < 4; e++) edge(...P[e], ...P[(e + 1) % 4], '填空屋');
    }
    const YW = world.yardWalls ?? [];
    for (let i = 0; i + 3 < YW.length; i += 4) edge(YW[i], YW[i + 1], YW[i + 2], YW[i + 3], '院墙');
    for (const w of world.gardenWalls ?? []) for (let i = 2; i < w.length; i += 2) edge(w[i - 2], w[i - 1], w[i], w[i + 1], '园墙');
    const SWs = world.streetWalls ?? [];
    for (let i = 0; i + 4 < SWs.length; i += 5) edge(SWs[i], SWs[i + 1], SWs[i + 2], SWs[i + 3], '寺庙墙');
    const FW = { 0: '围挡', 1: '围挡', 5: '栏墙', 7: '石栏', 14: '矮墙', 17: '铁丝网' }, FD = world.finds ?? [];
    for (let i = 0; i + 6 < FD.length; i += 7) if (FW[FD[i + 4]]) edge(FD[i], FD[i + 1], FD[i + 2], FD[i + 3], FW[FD[i + 4]]);
    const segsCross = (ax, ay, bx, by, cx, cy, dx, dy) => { const o = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px); const d1 = o(cx, cy, dx, dy, ax, ay), d2 = o(cx, cy, dx, dy, bx, by), d3 = o(ax, ay, bx, by, cx, cy), d4 = o(ax, ay, bx, by, dx, dy); return d1 * d2 < 0 && d3 * d4 < 0; };
    list.forEach((a, i) => {
      const r = world.roads[a.road], len = (a.s1 - a.s0);
      let hit = null;
      // Points every 0.3 m (5 cm in from the strip's edges) on nothing else.
      for (let k = 0; k + 1 < a.pts.length && !hit; k++) {
        const [fa, ra] = a.pts[k], [fb, rb] = a.pts[k + 1], seg = (fb - fa) * (len / Math.max(a.pts.at(-1)[0] - a.pts[0][0], 1e-9));
        if (fb - fa < 1e-9) continue;
        const nu = Math.max(1, Math.ceil(seg / 0.3)), e = Math.min(0.05 / Math.max(seg, 0.1), 0.25);
        for (let j = 0; j <= nu && !hit; j++) {
          const u = Math.min(Math.max(j / nu, k === 0 ? e : 0), k + 2 === a.pts.length ? 1 - e : 1), f = fa + (fb - fa) * u, R = ra + (rb - ra) * u;
          for (let l = a.inner + 0.05; l <= R - 0.05 + 1e-6 && !hit; l += 0.3) {
            const [x, y] = apronPoint(world, a, f, Math.min(l, R - 0.05), q);
            const e2 = carriagewayAt(x, y, 0);
            if (e2) hit = [x, y, `${roadName(e2)}的车行道`];
            else if (pavements.contains(x, y)) hit = [x, y, '人行道'];
            else if (terrain.inWater(x, y)) hit = [x, y, '水'];
            else if (squares.some((p) => inRing(x, y, p.p))) hit = [x, y, '广场'];
            else if (greens.some((g) => inRing(x, y, g.p) && !(g.hl ?? []).some((h) => inRing(x, y, h)))) hit = [x, y, '绿地'];
            else {
              graph.forEachNear(x, y, 8, (o, _s, d) => { if (!hit && o.k === RoadClass.Footway && d < o.w / 2) hit = [x, y, '步道']; });
              if (!hit) for (const j2 of grid.get(Math.floor(x / G) + ',' + Math.floor(y / G)) ?? []) if (j2 !== i && inRing(x, y, rings[j2])) { hit = [x, y, '另一段铺到墙根的面']; break; }
            }
          }
        }
      }
      // Through no house or wall: from the lane's own edge (a wall on its apron with paving behind it is through it too).
      if (!hit) {
        const f0 = a.pts[0][0], f1 = a.pts.at(-1)[0], d = Math.min(0.1 / Math.max(len, 0.1), 0.25) * (f1 - f0), lane0 = r.w / 2 + 0.05;
        const b = { ...a, pts: clipPts(a.pts, f0 + d, f1 - d) };
        if (b.pts.every(([, R]) => R - 0.25 > lane0)) {
          const ring = apronRing(world, b, () => lane0, (_f, R) => R - 0.25), n = ring.length;
          const [x0, y0, x1, y1] = box(ring);
          for (let gx = Math.floor(x0 / G); gx <= Math.floor(x1 / G) && !hit; gx++) for (let gy = Math.floor(y0 / G); gy <= Math.floor(y1 / G) && !hit; gy++) {
            for (const e of edgeGrid.get(gx + ',' + gy) ?? []) {
              let through = inRing(e.ax, e.ay, ring) || inRing(e.bx, e.by, ring);
              for (let k = 0; !through && k < n; k += 2) through = segsCross(e.ax, e.ay, e.bx, e.by, ring[k], ring[k + 1], ring[(k + 2) % n], ring[(k + 3) % n]);
              if (through) { hit = [(e.ax + e.bx) / 2, (e.ay + e.by) / 2, e.what]; break; }
            }
          }
        }
      }
      if (!hit) return;
      const key = `${Math.round(hit[0])},${Math.round(hit[1])}`;
      if (said.has(key)) return;
      said.add(key);
      add('巷边铺面压别的面', hit[0], hit[1], `${r.n >= 0 ? world.names[r.n] : '无名巷'}铺到墙根的面压在${hit[2]}上`);
    });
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

  // ----- 7. a tree on a wide pavement by the kerb or at the back, clear of the things standing there (R77 r11) -----
  {
    const grid = new Map(), cell = (x, y) => `${Math.floor(x / 4)},${Math.floor(y / 4)}`;
    const put = (label, ax, ay, bx, by) => { const k = cell((ax + bx) / 2, (ay + by) / 2); (grid.get(k) ?? grid.set(k, []).get(k)).push([label, ax, ay, bx, by]); };
    for (const label of ['街道设施', '电线杆']) { const L = solids[label] ?? []; for (let i = 0; i + 4 < L.length; i += 5) put(label, L[i], L[i + 1], L[i + 2], L[i + 3]); }
    for (let i = 0; i + 2 < world.lamps.length; i += 3) put('路灯', world.lamps[i], world.lamps[i + 1], world.lamps[i], world.lamps[i + 1]);
    const segD = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0; return Math.hypot(x - ax - u * dx, y - ay - u * dy); };
    // A tree planted in a planter box (WhiteBox, WoodBox, Trough) stands where the box is, which people walk round anyway
    // (r12: 5 of 135 were these, 12B).
    const A = world.amenities, planters = new Map();
    for (let i = 0; i + 4 < A.length; i += 5) if (PLANTERS.has(A[i + 3])) { const k = cell(A[i], A[i + 1]); (planters.get(k) ?? planters.set(k, []).get(k)).push([A[i], A[i + 1]]); }
    const inPlanter = (x, y) => { for (let gx = -1; gx <= 1; gx++) for (let gy = -1; gy <= 1; gy++) for (const [px, py] of planters.get(`${Math.floor(x / 4) + gx},${Math.floor(y / 4) + gy}`) ?? []) if (Math.abs(px - x) < PLANTER_REACH && Math.abs(py - y) < PLANTER_REACH) return true; return false; };
    for (let i = 0; i + TREE_STRIDE - 1 < t.length; i += TREE_STRIDE) {
      const x = t[i], y = t[i + 1];
      // (Trees only: not the shrubs, pots, planters and bamboo, roadCheck NOT_TREES, nothing a trunk to walk into.)
      if (NOT_TREES.has(t[i + 3])) continue;
      if (terrain.deckAt(x, y) || belts.contains(x, y) || !pavements.contains(x, y)) continue;
      // (Nor one in a planter box, or on a median island nobody walks along: r12, 12B found 7 such.)
      if (inPlanter(x, y) || pavements.onMedian(x, y)) continue;
      // The street whose pavement it is on: the nearest 大马路 or 小马路 with it between the kerb and the pavement's back.
      let best = null;
      graph.forEachNear(x, y, 12, (e, _s, d) => {
        if (e.k > RoadClass.Minor || e.elevated || (e.s !== RoadStandard.Main && e.s !== RoadStandard.Street)) return;
        const walk = walkWidth(e), o = d - e.w / 2;
        if (walk >= 2.5 && o >= 0 && o <= walk && (!best || o < best.o)) best = { e, o, walk };
      });
      if (!best) continue;
      // (Another street's carriageway nearer: at a corner, where its pavement is not this one's.)
      let cross = false;
      graph.forEachNear(x, y, 12, (e, _s, d) => { if (e !== best.e && e.road !== best.e.road && e.k <= RoadClass.Minor && d < e.w / 2 + 0.3) cross = true; });
      if (cross) continue;
      if (best.o > TREE_KERB && best.o < (WALK_LINE[best.walk] ?? best.walk - 1.15) + TRUNK_BODY) add('行道树挡人行道', x, y, `${roadName(best.e)}的树离路缘 ${best.o.toFixed(2)} m（人行道 ${best.walk} m）`);
      let hit = null;
      for (let gx = -1; gx <= 1 && !hit; gx++) for (let gy = -1; gy <= 1 && !hit; gy++) for (const q of grid.get(`${Math.floor(x / 4) + gx},${Math.floor(y / 4) + gy}`) ?? []) if (segD(x, y, q[1], q[2], q[3], q[4]) < TREE_CLEAR) { hit = q[0]; break; }
      if (hit) add('行道树压着设施', x, y, `${roadName(best.e)}人行道上的树站在${hit}里`);
    }
  }

  // ----- 8. one railing along a kerb, not two side by side (user 11-16, ISSUES R80) -----
  // Every railing as it stands: the game's own (laneFences: the lane, centre-line, flower-box and grey kerb railings, as
  // laid out from the road data) and the placed panels (amenities: lattice, blue, kerb, white and green railings). Two
  // of them running the same way within RAIL_PAIR of each other, overlapping along RAIL_OVERLAP or more, is a place:
  // 干将东路's brown lattice put 0.25 m behind the grey kerb railing (r12), where the panoramas show the lattice alone.
  {
    const rails = [];
    const { seg, run } = g.fences.panels();
    for (let i = 0, k = 0; i + 3 < seg.length; i += 4, k++) rails.push({ ax: seg[i], ay: seg[i + 1], bx: seg[i + 2], by: seg[i + 3], src: `f${run[k]}`, what: '路边钢栏' });
    const A = world.amenities;
    for (let i = 0; i + 4 < A.length; i += 5) {
      const kind = A[i + 3];
      if (!RAIL_KINDS[kind]) continue;
      const L = A[i + 4] / 10, f = A[i + 2], ux = -Math.sin(f) * (L / 2), uy = Math.cos(f) * (L / 2);
      rails.push({ ax: A[i] - ux, ay: A[i + 1] - uy, bx: A[i] + ux, by: A[i + 1] + uy, src: `a${kind}`, what: RAIL_KINDS[kind] });
    }
    const grid = new Map(), G = 4, key = (i, j) => `${i},${j}`;
    rails.forEach((r, n) => { const i = Math.floor((r.ax + r.bx) / 2 / G), j = Math.floor((r.ay + r.by) / 2 / G); (grid.get(key(i, j)) ?? grid.set(key(i, j), []).get(key(i, j))).push(n); });
    const seenPair = new Set();
    rails.forEach((r, n) => {
      const L = Math.hypot(r.bx - r.ax, r.by - r.ay);
      if (L < 0.3) return;
      const ux = (r.bx - r.ax) / L, uy = (r.by - r.ay) / L, mx = (r.ax + r.bx) / 2, my = (r.ay + r.by) / 2;
      const i0 = Math.floor(mx / G), j0 = Math.floor(my / G);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const m of grid.get(key(i0 + di, j0 + dj)) ?? []) {
        if (m <= n) continue;
        const q = rails[m];
        // (Panels of one run follow each other end to end; a run is one railing.)
        if (q.src === r.src && q.src.startsWith('f')) continue;
        const Lq = Math.hypot(q.bx - q.ax, q.by - q.ay);
        if (Lq < 0.3 || Math.abs(((q.bx - q.ax) * ux + (q.by - q.ay) * uy) / Lq) < Math.cos(Math.PI / 9)) continue;
        // Across: q's middle from r's line; along: how much of q lies over r.
        const qx = (q.ax + q.bx) / 2, qy = (q.ay + q.by) / 2, across = Math.abs(-(qx - r.ax) * uy + (qy - r.ay) * ux);
        // (Any two railings, however close: a grey rail left 0.05 m in front of the lattice is two, r13.)
        if (across > RAIL_PAIR || (across < 0.1 && q.src === r.src)) continue;
        const s0 = (q.ax - r.ax) * ux + (q.ay - r.ay) * uy, s1 = (q.bx - r.ax) * ux + (q.by - r.ay) * uy;
        if (Math.min(L, Math.max(s0, s1)) - Math.max(0, Math.min(s0, s1)) < RAIL_OVERLAP) continue;
        const x = (mx + qx) / 2, y = (my + qy) / 2, k = `${Math.round(x / 6)},${Math.round(y / 6)}`;
        if (seenPair.has(k)) continue;
        seenPair.add(k);
        let best = null;
        graph.forEachNear(x, y, 20, (e, _s, d) => { if (!best || d < best.d) best = { e, d }; });
        add('同侧并排两道栏', x, y, `${roadName(best?.e)}：${r.what}和${q.what}相隔 ${across.toFixed(2)} m 并排`);
      }
    });
    // A bank railing beside a grass strip's kerb wall along the same water (B240): the strip's raised kerb is the edge
    // already, a railing a metre behind or before it is a second one, the grass between them (平江路 south mouth on 干将河,
    // b239 pj-smouth, posts and kerb staggered over each other). Not the benches (they are seats along the kerb's line).
    {
      const kerbs = [];
      for (const q of world.green) if (q.k === 0) for (let i = 0; i < q.p.length; i += 2) { const j = (i + 2) % q.p.length; kerbs.push([q.p[i], q.p[i + 1], q.p[j], q.p[j + 1]]); }
      const kg = new Map();
      kerbs.forEach((c, n) => { const kk = key(Math.floor((c[0] + c[2]) / 2 / G), Math.floor((c[1] + c[3]) / 2 / G)); (kg.get(kk) ?? kg.set(kk, []).get(kk)).push(n); });
      const seenK = new Set();
      // (平江路's landmark range only, 25 m: town-wide 1325 such pairs along the moat's and canals' grass verges, most of
      // them flat lawns with no raised kerb, not looked at; ISSUES B240, 待办 ⑤.)
      const pjN = world.names.indexOf('平江路'), pjS = [];
      for (const q of world.roads) if (q.n === pjN) for (let i = 0; i + 3 < q.p.length; i += 2) pjS.push(q.p.slice(i, i + 4));
      const sd = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)); return Math.hypot(x - ax - u * dx, y - ay - u * dy); };
      for (const r of g.banks.rails) {
        if (r.bench) continue;
        if (!pjS.some((q) => sd((r.ax + r.bx) / 2, (r.ay + r.by) / 2, ...q) < 25)) continue;
        const L = Math.hypot(r.bx - r.ax, r.by - r.ay);
        if (L < 0.5) continue;
        const ux = (r.bx - r.ax) / L, uy = (r.by - r.ay) / L, mx = (r.ax + r.bx) / 2, my = (r.ay + r.by) / 2;
        for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const m of kg.get(key(Math.floor(mx / G) + di, Math.floor(my / G) + dj)) ?? []) {
          const [ax, ay, bx, by] = kerbs[m], Lq = Math.hypot(bx - ax, by - ay);
          if (Lq < 0.5 || Math.abs(((bx - ax) * ux + (by - ay) * uy) / Lq) < Math.cos(Math.PI / 9)) continue;
          const qx = (ax + bx) / 2, qy = (ay + by) / 2, across = Math.abs(-(qx - r.ax) * uy + (qy - r.ay) * ux);
          if (across < 0.25 || across > RAIL_PAIR) continue;
          const s0 = (ax - r.ax) * ux + (ay - r.ay) * uy, s1 = (bx - r.ax) * ux + (by - r.ay) * uy;
          if (Math.min(L, Math.max(s0, s1)) - Math.max(0, Math.min(s0, s1)) < RAIL_OVERLAP) continue;
          const kk = `${Math.round(mx / 6)},${Math.round(my / 6)}`;
          if (seenK.has(kk)) continue;
          seenK.add(kk);
          add('同侧并排两道栏', mx, my, `河岸栏杆和草带矮墙相隔 ${across.toFixed(2)} m 并排`);
        }
      }
    }
    // A bank railing's piece run across a ladder up the bank (修A, ISSUES P63): the railing opens over every ladder
    // (canals.ts addCanalStone, LADDER_OPEN); a piece whose any point along the bank comes within LADDER_SPAN of one
    // stands across its grab rails, a frame in the way of anyone climbing out (3.6 m piece at (1257.0,-677.7)).
    const segD = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0; return Math.hypot(x - ax - u * dx, y - ay - u * dy); };
    for (const r of g.banks.rails) for (const l of g.banks.ladders) {
      if (r.bench) continue;
      if (Math.abs(l.x - r.ax) > 8 || Math.abs(l.y - r.ay) > 8) continue;
      if (segD(l.x, l.y, r.ax, r.ay, r.bx, r.by) < LADDER_SPAN) add('栏杆段跨过爬梯', l.x, l.y, `河岸栏杆一段 ${Math.hypot(r.bx - r.ax, r.by - r.ay).toFixed(1)} m 横过爬梯`);
    }
  }

  // ----- 8b. 平江路 (一级地标): where people walk or drive along the water, the edge is closed (B237) -----
  // The bank of 平江河 and its side canals' mouths within 25 m of 平江路: every piece of bank whose land side, a metre in,
  // is on a street or lane (its width and 3 m beside) has a railing, a bench, a bridge's parapet, or river steps, a ladder or
  // the boats' landing at it. 盲看 b236: 积庆桥's foot with only the coping left (A2), a lane's tarmac straight to the
  // water beside a narrowed bridge (A3), 干将路口's crossing onto a wall (B4).
  {
    const pj = world.names.indexOf('平江路');
    const pjSegs = [];
    for (const r of world.roads) if (r.n === pj) for (let i = 0; i + 3 < r.p.length; i += 2) if (r.p[i + 1] > -55 && r.p[i + 1] < 900) pjSegs.push(r.p.slice(i, i + 4));
    const segD = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0; return Math.hypot(x - ax - u * dx, y - ay - u * dy); };
    const nearPj = (x, y) => pjSegs.some((s) => segD(x, y, ...s) < 25);
    // (Each piece by its footprint as drawn, its four sides, B241: the bank's line beside a piece's end trimmed back from a
    // corner is open, though the piece's listed line once ran on to the corner.)
    // A piece closes a point of the bank's line within 0.15 m of its ends along it and from 0.3 m on the water side of
    // its line (a row of benches lined up on one chord stands up to 0.1 m off the bank's own line) to its back; a corner
    // post, within 0.25 m of its outline (it stands in the corner a bench's depth in, B241).
    const closers = g.banks.rails.map((r) => {
      const L = Math.hypot(r.bx - r.ax, r.by - r.ay) || 1, ux = (r.bx - r.ax) / L, uy = (r.by - r.ay) / L;
      if (r.nx == null) return (x, y) => segD(x, y, r.ax, r.ay, r.bx, r.by) < 0.15;
      if (r.i0 === 0 && Math.abs(r.i1 - L) < 1e-3) {
        const p = [[r.ax, r.ay], [r.bx, r.by], [r.bx - r.nx * r.i1, r.by - r.ny * r.i1], [r.ax - r.nx * r.i1, r.ay - r.ny * r.i1]];
        return (x, y) => p.some((q, i) => segD(x, y, ...q, ...p[(i + 1) % 4]) < 0.25);
      }
      return (x, y) => { const t = (x - r.ax) * ux + (y - r.ay) * uy, d = -((x - r.ax) * r.nx + (y - r.ay) * r.ny); return t > -0.15 && t < L + 0.15 && d > -0.3 && d < r.i1; };
    });
    const landings = (world.rowBoats ?? []).flatMap((b) => [b.landing, b.pier].filter(Boolean));
    const seen = new Set();
    const ring = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
    const nearHouses = world.buildings.filter((b) => { for (let i = 0; i < b.p.length; i += 2) if (b.p[i + 1] > -80 && b.p[i + 1] < 920 && b.p[i] > 300 && b.p[i] < 650) return true; return false; });
    const houseIn = (x, y) => nearHouses.some((b) => ring(b.p, x, y));
    const bankWalls = [];
    for (let i = 0, sw = world.streetWalls ?? []; i + 4 < sw.length; i += 5) bankWalls.push(sw.slice(i, i + 4));
    // (A grass strip's kerb wall along the water is the edge too: 干将河's north bank at 平江路's south end, B240.)
    const grass = world.green.filter((q) => q.k === 0 && q.p.some((v, i) => i % 2 === 0 && v > 300 && v < 650 && q.p[i + 1] > -90 && q.p[i + 1] < 920)).map((q) => q.p);
    const inGrass = (x, y) => grass.some((p) => ring(p, x, y));
    // Along each piece every 0.2 m (B240: a gap of under a metre between a bench's end and a bridge's corner went
    // unseen, the whole piece let off for a deck within 1.5 m of its middle; 积庆桥头 b239 pj-jqhead).
    for (const r of g.terrain.banks) {
      if (r.underDeck || r.passable) continue;
      const L = Math.hypot(r.bx - r.ax, r.by - r.ay);
      if (L < 0.2) continue;
      const mx = (r.ax + r.bx) / 2, my = (r.ay + r.by) / 2;
      if (!nearPj(mx, my)) continue;
      let open = 0, ox = 0, oy = 0;
      const n = Math.max(1, Math.ceil(L / 0.2));
      for (let k = 0; k <= n; k++) {
        const x = r.ax + ((r.bx - r.ax) * k) / n, y = r.ay + ((r.by - r.ay) * k) / n;
        const lx = x - r.nx * 1.0, ly = y - r.ny * 1.0;
        let onStreet = false;
        graph.forEachNear(lx, ly, 12, (e, _s, d) => { if (d < e.w / 2 + 3) onStreet = true; });
        // (Or a strip of walkable land under 2 m across between two waters, land a quarter and 0.6 m in: the basin's jetty,
        // a metre in is water on its other side, the test above never looked at it, its point stood open, b240 pj-bay,
        // B241. All walkable land off the streets, as canals.ts edged takes it, finds 8 more old places, ISSUES 待办 ⑤.)
        if (!onStreet && !g.terrain.inWater(x - r.nx * 0.25, y - r.ny * 0.25) && !g.terrain.inWater(x - r.nx * 0.6, y - r.ny * 0.6)
          && [1.0, 1.5, 2.0].some((k) => g.terrain.inWater(x - r.nx * k, y - r.ny * k))) onStreet = true;
        const closed = !onStreet
          // (A house's or yard's wall going down into the water is the edge itself: canals.ts walled, onWall.)
          || [[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].some(([dx, dy]) => houseIn(x + dx, y + dy)) || bankWalls.some((c) => segD(x, y, ...c) < 1.0)
          || closers.some((c) => c(x, y))
          // (A deck within 0.6 m: it is drawn some 0.25 m out past its line, and benches and parapets keep their whole
          // footprint 0.2 m off that, canals.ts PJ_DECK_MARGIN, B241; where the deck meets the bank aslant, the back
          // corner keeps the piece's end that bit further off along the bank.)
          || [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6], [0.42, 0.42], [0.42, -0.42], [-0.42, 0.42], [-0.42, -0.42]].some(([dx, dy]) => g.terrain.deckAt(x + dx, y + dy))
          || g.banks.riverSteps.some((p) => Math.hypot(p.x - x, p.y - y) < (p.r ?? 1) + 0.5) || g.banks.ladders.some((p) => Math.hypot(p.x - x, p.y - y) < 1.2)
          || landings.some(([px, py]) => Math.hypot(px - x, py - y) < 6)
          || [0.6, 1.0, 1.5].some((k) => inGrass(x - r.nx * k, y - r.ny * k));
        if (!closed) { if (!open) { ox = x; oy = y; } open += L / n; }
        if ((closed || k === n) && open >= 0.3) {
          const k2 = `${Math.round(ox / 3)},${Math.round(oy / 3)}`;
          if (!seen.has(k2)) { seen.add(k2); add('水边没栏没凳', ox, oy, `平江河岸 ${open.toFixed(1)} m 一段挨着街，没有栏杆、条石凳或桥栏`); }
        }
        if (closed) open = 0;
      }
    }
    // 平江路's bank furniture as drawn (B241; 盲看 b240): one thing on a stretch of bank, a bench, a low slab parapet or a
    // railing, not two run into each other (pj-ting two benches staggered on a jogging bank, pj-shade2 benches round 苏军桥's
    // south corner, pj-sujun-boat a parapet's end into a bench's); none within 0.2 m of a bridge's deck (积庆桥头 pj-jqhead,
    // a parapet run in under the half-metre bridge's slab); none on a house. Footprints from canals.ts (BankRail i0–i1).
    {
      const feet = g.banks.rails.filter((r) => r.nx != null && nearPj((r.ax + r.bx) / 2, (r.ay + r.by) / 2)).map((r) => {
        const lx = -r.nx, ly = -r.ny;
        return { r, what: r.bench ? '条石凳' : r.wing ? '条石矮栏' : '栏杆', pts: [[r.ax + lx * r.i0, r.ay + ly * r.i0], [r.bx + lx * r.i0, r.by + ly * r.i0], [r.bx + lx * r.i1, r.by + ly * r.i1], [r.ax + lx * r.i1, r.ay + ly * r.i1]] };
      });
      // How far two convex outlines run into each other (the least overlap over their edges' normals; ≤ 0 apart).
      const pen = (A, B) => {
        let least = Infinity;
        for (const P of [A, B]) for (let i = 0; i < 4; i++) {
          const [x0, y0] = P[i], [x1, y1] = P[(i + 1) % 4], l = Math.hypot(x1 - x0, y1 - y0);
          if (l < 1e-6) continue;
          const nx = -(y1 - y0) / l, ny = (x1 - x0) / l;
          const pa = A.map(([x, y]) => x * nx + y * ny), pb = B.map(([x, y]) => x * nx + y * ny);
          least = Math.min(least, Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb)));
        }
        return least;
      };
      const seenF = new Set();
      const once = (x, y, what) => { const k = `${Math.round(x / 2)},${Math.round(y / 2)},${what.slice(0, 6)}`; if (!seenF.has(k)) { seenF.add(k); add('同侧并排两道栏', x, y, what); } };
      feet.forEach((a, i) => {
        for (let j = i + 1; j < feet.length; j++) {
          const b = feet[j];
          if (Math.abs(a.r.ax - b.r.ax) > 6 || Math.abs(a.r.ay - b.r.ay) > 6) continue;
          // (Two pieces of the town's railing meeting at a corner share its post.)
          if (!a.r.bench && !a.r.wing && !b.r.bench && !b.r.wing) continue;
          const p = pen(a.pts, b.pts);
          if (p > 0.02) once((a.r.bx + b.r.ax) / 2, (a.r.by + b.r.ay) / 2, `凳栏相叠：平江河岸${a.what}和${b.what}叠进 ${p.toFixed(2)} m`);
          // Two on the same side 0.08–0.4 m apart, with nothing in between that opens the edge (a bridge, steps, a ladder,
          // a house): a gap in the wall's top (pj-ting b240: a parapet stopped 0.19 m short of the bench, the coping
          // showing; the sampling above lets a piece's ends off 0.15 m each way, so it never saw it). Benches stand
          // BENCH.gap 0.03 apart. Only along a straight stretch (within 14°, as canals.ts layPj lines pieces up): at a
          // corner the pieces stand broken, their inset corners apart by design.
          // (Nor a corner's post, set clear of both pieces beside it, canals.ts layPj.)
          const post = (r) => r.wing && r.i0 === 0;
          if (a.r.nx * b.r.nx + a.r.ny * b.r.ny < 0.97 || p > 0 || post(a.r) || post(b.r)) continue;
          let gap = Infinity, gx = 0, gy = 0, hx = 0, hy = 0;
          for (const [P, Q] of [[a.pts, b.pts], [b.pts, a.pts]]) for (const [x, y] of P) for (let k = 0; k < 4; k++) {
            const d = segD(x, y, ...Q[k], ...Q[(k + 1) % 4]);
            if (d < gap) { gap = d; gx = x; gy = y; const [q0, q1] = [Q[k], Q[(k + 1) % 4]], dx = q1[0] - q0[0], dy = q1[1] - q0[1], u = Math.max(0, Math.min(1, ((x - q0[0]) * dx + (y - q0[1]) * dy) / (dx * dx + dy * dy || 1))); hx = q0[0] + u * dx; hy = q0[1] + u * dy; }
          }
          if (gap < 0.08 || gap > 0.4) continue;
          // (Unless a third piece stands in it: 积庆桥东 (519,215), two banks' lines 0.2 m apart, each with its railing.)
          const mx = (gx + hx) / 2, my = (gy + hy) / 2;
          if (feet.some((f) => f !== a && f !== b && Math.abs(f.r.ax - mx) < 8 && Math.abs(f.r.ay - my) < 8 && f.pts.some((q, k) => segD(mx, my, ...q, ...f.pts[(k + 1) % 4]) < 0.06))) continue;
          if ([[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]].some(([dx, dy]) => g.terrain.deckAt(gx + dx, gy + dy)) || houseIn(gx, gy)
            || g.banks.riverSteps.some((s) => Math.hypot(s.x - gx, s.y - gy) < (s.r ?? 1) + 0.5) || g.banks.ladders.some((s) => Math.hypot(s.x - gx, s.y - gy) < 1.2)) continue;
          if (!seen.has(`gap${Math.round(gx * 2)},${Math.round(gy * 2)}`)) { seen.add(`gap${Math.round(gx * 2)},${Math.round(gy * 2)}`); add('水边没栏没凳', gx, gy, `凳栏之间断口：平江河岸${a.what}和${b.what}隔 ${gap.toFixed(2)} m`); }
        }
        // Its outline every 0.1 m, and 0.2 m out from it all round, on no deck; its middle and corners in no house.
        const [p0, p1, p2, p3] = a.pts, L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), ux = (p1[0] - p0[0]) / (L || 1), uy = (p1[1] - p0[1]) / (L || 1);
        const lx = -a.r.nx, ly = -a.r.ny;
        let under = null;
        // (0.45 m round the footprint: a deck is drawn some 0.25 m out past its own line's half width, the slab's side and
        // its parapet; 积庆桥 #110 hw 4, side at 4.18–4.25.)
        for (let s = -0.45; s <= L + 0.45 && !under; s += 0.1) for (let d = a.r.i0 - 0.45; d <= a.r.i1 + 0.45 + 1e-6; d += 0.1) {
          const x = a.r.ax + ux * s + lx * d, y = a.r.ay + uy * s + ly * d;
          if (g.terrain.deckAt(x, y)) { under = [x, y]; break; }
        }
        if (under) once(under[0], under[1], `伸进桥下：平江河岸${a.what}离桥面不到 0.2 m`);
        // (A bench off an arch bridge's face, 0.26 m out past its walkable half width, by about a metre (canals.ts
        // PJ_ARCH_CLEAR, B242): it ran on to the arch's side and a sitter sat under its ring, 盲看 b241 pj-sujun-boat.)
        let arch = null;
        if (a.r.bench) for (let s = 0; s <= L + 1e-6 && !arch; s += 0.1) for (let d = a.r.i0; d <= a.r.i1 + 1e-6; d += 0.1) {
          const x = a.r.ax + ux * s + lx * d, y = a.r.ay + uy * s + ly * d;
          if (g.terrain.archNear(x, y, 0.26 + 0.9)) { arch = [x, y]; break; }
        }
        if (arch) once(arch[0], arch[1], `伸进桥下：平江河岸${a.what}离拱桥侧面不到 0.9 m`);
        const mid = [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2];
        if ([mid, p0, p1, p2, p3].some(([x, y]) => houseIn(x, y))) once(mid[0], mid[1], `搁在墙上：平江河岸${a.what}压进房子`);
      });
    }
  }

  // ----- 8c. 平江河's boats lying still (一级清单第 12 项, B240): each one's whole outline as drawn (tyres, blunt ends) on
  // open water, under no deck, a hand clear of every bank's line, and no two overlapping. 盲看 b239: awnings over the
  // bank's wall and a bow in the jetty (pj-pier, pj-bay), five side by side at the landing closer than a boat's width.
  {
    const M = await vite.ssrLoadModule('/src/world/pjMoorings.ts');
    const { hulls } = M.pjMooredHulls(world, g.terrain, g.banks.riverSteps, () => 0.5);
    const segD = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)); return Math.hypot(x - ax - u * dx, y - ay - u * dy); };
    hulls.forEach((h, i) => {
      const pts = M.hullOutline(h);
      const dry = pts.find(([x, y]) => !g.terrain.inWater(x, y) || g.terrain.deckAt(x, y));
      const bank = g.terrain.banks.find((b) => Math.abs(b.ax - h.x) < 12 && Math.abs(b.ay - h.y) < 12 && pts.some(([x, y]) => segD(x, y, b.ax, b.ay, b.bx, b.by) < 0.1));
      if (dry || bank) add('停船压岸或叠船', h.x, h.y, `平江河停着的船${dry ? `外廓 (${dry.map((v) => v.toFixed(1)).join(',')}) 不在水上或在桥下` : '外廓贴进驳岸'}`);
      for (let j = i + 1; j < hulls.length; j++) if (M.hullsClash(h, hulls[j], 0)) add('停船压岸或叠船', (h.x + hulls[j].x) / 2, (h.y + hulls[j].y) / 2, '平江河两条停着的船外廓叠在一起');
    });
  }

  // ----- 9. nothing standing on a pitch, a court, a track or in a parking bay (丁3, ISSUES B189) -----
  // Every thing of check 1's set and every parked car, its outline sampled every 0.25 m, inside one of them (in 0.2 m
  // from its edges); a car in a bay is what the bay is for.
  {
    const areas = [];
    // (A track: its oval, the straights hl − hw long either way of the middle, the bends of radius hw.)
    const box = (what, x, y, a, hl, hw, cars, oval = false) => areas.push({ what, x, y, c: Math.cos(a), s: Math.sin(a), hl: hl - 0.2, hw: hw - 0.2, cars, oval });
    const C = world.civic ?? {}, st = C.stadium ?? [], co = C.courts ?? [], pm = world.paintMarks ?? [];
    for (let i = 0; i + 6 < st.length; i += 7) box('跑道', st[i], st[i + 1], st[i + 2], st[i + 3], st[i + 4], false, true);
    for (let i = 0; i + 5 < co.length; i += 6) box(co[i + 5] === 1 ? '足球场' : '球场', co[i], co[i + 1], co[i + 2], co[i + 3], co[i + 4], false);
    for (let i = 0; i + 5 < pm.length; i += 6) if (pm[i] === 5 || pm[i] === 6) box('车位', pm[i + 1], pm[i + 2], pm[i + 3], pm[i + 4] / 2, pm[i + 5] / 2, true);
    const grid = new Map(), G = 20;
    areas.forEach((A) => { const r = Math.hypot(A.hl, A.hw); for (let i = Math.floor((A.x - r) / G); i <= Math.floor((A.x + r) / G); i++) for (let j = Math.floor((A.y - r) / G); j <= Math.floor((A.y + r) / G); j++) (grid.get(`${i},${j}`) ?? grid.set(`${i},${j}`, []).get(`${i},${j}`)).push(A); });
    const areaAt = (x, y, car) => (grid.get(`${Math.floor(x / G)},${Math.floor(y / G)}`) ?? []).find((A) => {
      if (car && A.cars) return false;
      const u = Math.abs((x - A.x) * A.c + (y - A.y) * A.s), w = Math.abs(-(x - A.x) * A.s + (y - A.y) * A.c);
      return A.oval ? w < A.hw && Math.hypot(Math.max(0, u - (A.hl - A.hw)), w) < A.hw : u < A.hl && w < A.hw;
    });
    const seen9 = new Set();
    const hit = (label, x, y, car = false) => {
      const A = areaAt(x, y, car);
      if (!A) return false;
      const k = `${label}|${Math.round(A.x)},${Math.round(A.y)}`;
      if (!seen9.has(k)) { seen9.add(k); add('球场车位里有东西', x, y, `${label}在${A.what}里`); }
      return true;
    };
    for (const [label, ax, ay, bx, by] of things) {
      const L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L / 0.25));
      for (let k = 0; k <= n; k++) if (hit(label, ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n)) break;
    }
    for (let i = 0; i + 4 < v.length; i += 5) {
      const label = v[i + 3] === 1 || v[i + 3] === 3 ? '停着的单车电动车' : '停着的车';
      hit(label, v[i], v[i + 1], v[i + 3] === 0);
    }
  }

  // ----- 1, 3, 5, 7 for the street edges' cover (沿街不留裸地, WorldData.verges; none on a map without it): not on water, a
  // carriageway, a bridge, a pavement or a lane's surface, no tree in the middle of its paved way (lib/vergeChecks.mjs) -----
  for (const s of vergeIssues(world, { paveAt: (x, y) => pavements.contains(x, y) })) add(s.cat, s.x, s.y, s.what);
  if (BARE_FLOOR) for (const s of bareFloor(world, { paveAt: (x, y) => pavements.contains(x, y) })) notes.push({ cat: '人行道后沿、巷面外沿露底板（只打印）', x: s.x, y: s.y, at: `(${Math.round(s.x)},${Math.round(s.y)})`, what: `沿街 ${s.len} m` });

  // ----- 10. the Blender garden models (拙政园, 狮子林; 园林修一批, ISSUES B216): what stands over water reaches down into
  // it, no rock sliver or loose bit, no wall-coloured face pitched as a roof (scripts/lib/gardenModels.mjs) -----
  const modelLines = checkGardenModels(world, terrain, add);

  // ----- 4. the moved coordinate checks -----
  for (const r of geo) for (const [x, y] of r.spots) add(r.id, x, y, r.detail.find((d) => d.includes(`(${Math.round(x)},${Math.round(y)})`))?.split('：')[0] ?? '');

  return withKnown(spots, notes, modelLines, geo);
}

/** --geo: just the coordinate checks' places, matched against the known ones like the whole run's. */
function geoOnly(geo) {
  const spots = [];
  for (const r of geo) for (const [x, y] of r.spots) spots.push({ cat: r.id, x, y, at: `(${Math.round(x)},${Math.round(y)})`, what: r.detail.find((d) => d.includes(`(${Math.round(x)},${Math.round(y)})`))?.split('：')[0] ?? '' });
  return withKnown(spots, [], [], geo);
}

function withKnown(spots, notes, modelLines, geo) {
  // ----- the known places -----
  const known = JSON.parse(readFileSync(KNOWN_FILE, 'utf8')).spots;
  for (const s of spots) {
    const k = known.find((k) => k.cat === s.cat && Math.hypot(k.x - s.x, k.y - s.y) <= 3);
    if (k) s.known = `${k.issue} ${k.why}`;
  }
  const fresh = spots.filter((s) => !s.known).length;
  const byCat = {};
  for (const s of spots) (byCat[s.cat] ??= { new: 0, known: 0 })[s.known ? 'known' : 'new']++;
  return { new: fresh, known: spots.length - fresh, byCat, spots, notes, models: modelLines, results: geo.map(({ id, value, detail, time }) => ({ id, value, detail, time })) };
}
