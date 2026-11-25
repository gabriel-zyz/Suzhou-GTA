// What stands on a narrow lane's asphalt as the game draws it (修B, ISSUES R94): a lane too narrow for pavements is drawn
// in asphalt out to w/2 + 0.8 (src/world/surfaceLevels.ts asphaltHalf, ground.ts), past its width; the poles, lamps,
// lantern lamps, fixtures and trees put 0.25–0.4 m past its width (streetFurniture, streetscapeAndShops, the tables'
// rows…) stood on that asphalt, a pole in the lane's road (sample look 1, s055 s117 s035).
//
//   laneStanders(g, at)   the things on a narrow lane's drawn asphalt, on the game's geometry (src/dev/nodeWorld.ts `g`),
//                         each with whether it stands against a wall (`hug`); invariants.mjs check 1 counts the others.
//   laneAsphalt(world)    build-mini's pass (finishMap, after kerbBand): each one moved straight out from the lane until
//                         clear of the asphalt by its own radius; where a wall is nearer, up against the wall; slid along
//                         where that spot is taken; else taken out. In a child Node with Vite, as kerbBand.
//   node scripts/lib/laneAsphalt.mjs <in.json> <out.json>   (the child it runs)
//
// LANE_ASPHALT=0 leaves the pass out.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { APRON, asphaltHalf, narrowLane } from '../../src/world/surfaceLevels.ts';
import { SEAM, carriageways, vehicleOutline } from './parkedCar.mjs';

/** Kept this far off the drawn asphalt (m); a thing this near a wall (its outer side) stands against it. */
export const CLEAR = 0.05, HUG = 0.25;
/** Each kind's radius at the ground (m): poles.ts's collider, a lamp's and a lantern lamp's post, a trunk, a pot, a shrub. */
const POLE_R = 0.18, LAMP_R = 0.12;
const TREE_R = { 5: 0.3, 8: 0.35, 9: 0.25, 12: 0.45 }, TRUNK_R = 0.2;
/** A fixture with no collider: a circle this wide. */
const FIX_R = 0.25;
/** The fixtures put on the road to keep traffic out or warn it (amenities.ts Amenity: cone, warning post, stone ball,
 *  bollard, water and crowd barriers, chevron, crash barrel, boom gate, block, warning triangle): where they stand is
 *  the point, at a lane's mouth or across it, not moved. */
const ON_ROAD = new Set([35, 36, 37, 38, 42, 43, 50, 52, 53, 55, 60]);
/** Tried along the lane (m) where the spot out of the asphalt is taken. */
const SLIDES = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6, 2.0, -2.0, 2.5, -2.5, 3.0, -3.0];

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ring = (x, y, r, n = 8) => { const out = []; for (let k = 0; k < n; k++) out.push([x + Math.cos((k * 2 * Math.PI) / n) * r, y + Math.sin((k * 2 * Math.PI) / n) * r]); return out; };

/** A find of the sweep this long (m) or more, a hoarding or a low wall, is a wall: things stand up against it, it is not moved. */
const WALL_FIND = 1.0;
const findIsWall = (F, i) => Math.hypot(F[i + 2] - F[i], F[i + 3] - F[i + 1]) >= WALL_FIND;

/** The walls things stand against: buildings (the 填空屋 among them once nodeWorld has them), yard, garden and street walls, the long finds. */
export function wallIndex(W) {
  const C = 8, grid = new Map(), segs = [];
  const add = (ax, ay, bx, by) => {
    const s = [ax, ay, bx, by];
    segs.push(s);
    for (let gx = Math.floor(Math.min(ax, bx) / C); gx <= Math.floor(Math.max(ax, bx) / C); gx++) for (let gy = Math.floor(Math.min(ay, by) / C); gy <= Math.floor(Math.max(ay, by) / C); gy++) { const k = gx + ',' + gy; (grid.get(k) ?? grid.set(k, []).get(k)).push(s); }
  };
  for (const b of W.buildings) {
    if (b.lf) continue;
    const p = b.p, n = p.length / 2;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; add(p[2 * i], p[2 * i + 1], p[2 * j], p[2 * j + 1]); }
  }
  // (The infill houses (填空屋, finishMap's 树让楼 reads them so too): boxes, centre, angle, half length and width.)
  const boxes = [];
  for (let k = 0; k + 6 < (W.infill ?? []).length; k += 7) {
    const [cx, cy, a, hl, hw] = W.infill.slice(k, k + 5), c = Math.cos(a), s = Math.sin(a);
    const q = [[hl, hw], [-hl, hw], [-hl, -hw], [hl, -hw]].map(([u, v]) => [cx + c * u - s * v, cy + s * u + c * v]);
    for (let i = 0; i < 4; i++) add(...q[i], ...q[(i + 1) % 4]);
    boxes.push({ cx, cy, c, s, hl, hw });
  }
  const polys = [];
  for (const b of W.buildings) if (!b.lf) polys.push(b);
  for (let i = 0; i + 3 < (W.yardWalls ?? []).length; i += 4) add(...W.yardWalls.slice(i, i + 4));
  for (let i = 0; i + 4 < (W.streetWalls ?? []).length; i += 5) add(...W.streetWalls.slice(i, i + 4));
  for (const l of W.gardenWalls ?? []) for (let j = 0; j + 3 < l.length; j += 2) add(l[j], l[j + 1], l[j + 2], l[j + 3]);
  // (The sweep's long finds, a site's hoarding, a low wall: walls the lane's surface runs to, not things on it.)
  for (let i = 0; i + 6 < (W.finds ?? []).length; i += 7) if (findIsWall(W.finds, i)) add(...W.finds.slice(i, i + 4));
  const near = (x, y, r) => { const out = new Set(); for (let gx = Math.floor((x - r) / C); gx <= Math.floor((x + r) / C); gx++) for (let gy = Math.floor((y - r) / C); gy <= Math.floor((y + r) / C); gy++) for (const s of grid.get(gx + ',' + gy) ?? []) out.add(s); return out; };
  /** Distance from (x, y) to the nearest wall within r, or Infinity. */
  const dist = (x, y, r) => {
    let best = Infinity;
    for (const [ax, ay, bx, by] of near(x, y, r)) {
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0;
      best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
    }
    return best;
  };
  /** How far along (nx, ny) from (x, y) the first wall is, up to L; Infinity if none. */
  const ray = (x, y, nx, ny, L) => {
    let best = Infinity;
    const ex = x + nx * L, ey = y + ny * L;
    for (const [ax, ay, bx, by] of near((x + ex) / 2, (y + ey) / 2, L / 2 + 0.5)) {
      const sx = bx - ax, sy = by - ay, den = nx * sy - ny * sx;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((ax - x) * sy - (ay - y) * sx) / den, u = ((ax - x) * ny - (ay - y) * nx) / den;
      if (t >= -1e-6 && t <= L && u >= 0 && u <= 1) best = Math.min(best, Math.max(0, t));
    }
    return best;
  };
  // Inside a house (a building's footprint, not its courtyards; an infill box).
  const pip = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) { const xi = P[i], yi = P[i + 1], xj = P[j], yj = P[j + 1]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const PG = new Map();
  for (const b of polys) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < b.p.length; k += 2) { x0 = Math.min(x0, b.p[k]); x1 = Math.max(x1, b.p[k]); y0 = Math.min(y0, b.p[k + 1]); y1 = Math.max(y1, b.p[k + 1]); }
    for (let gx = Math.floor(x0 / C); gx <= Math.floor(x1 / C); gx++) for (let gy = Math.floor(y0 / C); gy <= Math.floor(y1 / C); gy++) { const k = gx + ',' + gy; (PG.get(k) ?? PG.set(k, []).get(k)).push(b); }
  }
  for (const h of boxes) {
    const r = h.hl + h.hw;
    for (let gx = Math.floor((h.cx - r) / C); gx <= Math.floor((h.cx + r) / C); gx++) for (let gy = Math.floor((h.cy - r) / C); gy <= Math.floor((h.cy + r) / C); gy++) { const k = gx + ',' + gy; (PG.get(k) ?? PG.set(k, []).get(k)).push({ box: h }); }
  }
  const inside = (x, y) => (PG.get(Math.floor(x / C) + ',' + Math.floor(y / C)) ?? []).some((b) => {
    if (b.box) { const h = b.box, dx = x - h.cx, dy = y - h.cy; return Math.abs(dx * h.c + dy * h.s) < h.hl && Math.abs(-dx * h.s + dy * h.c) < h.hw; }
    return pip(x, y, b.p) && !(b.hl ?? []).some((q) => pip(x, y, q));
  });
  return { dist, ray, inside };
}

/**
 * On the game's geometry `g`: onto(x, y), the narrow lane edge whose drawn asphalt (x, y) is furthest onto and by how
 * much ({ e, s, d, over } or null); over(pts), how far the furthest of them is onto any (0 off). Not where a pavement, a
 * planted belt, a paved street's paving or a bridge deck is (their own ground), nor on a gated walk (`gated`).
 */
export function asphaltOver(g, gated = () => false) {
  const { world: W, graph, terrain, belts, pavements, paved } = g;
  const own = (x, y) => belts.contains(x, y) || pavements.contains(x, y) || terrain.deckAt(x, y) || paved.paves(x, y);
  const onto = (x, y) => {
    if (own(x, y)) return null;
    let hit = null;
    graph.forEachNear(x, y, 6, (e, s, d) => {
      if (e.elevated || gated(e)) return;
      const r = W.roads[e.road];
      if (!r || !narrowLane(r)) return;
      const o = asphaltHalf(r) - d;
      if (o > 0 && (!hit || o > hit.over)) hit = { e, s, d, over: o };
    });
    return hit;
  };
  const over = (pts) => { let worst = 0; for (const [x, y] of pts) worst = Math.max(worst, onto(x, y)?.over ?? 0); return worst; };
  return { onto, over };
}

/**
 * The things standing (poles, lamps, lantern lamps, fixtures, trees, the sweep's finds) whose outline reaches onto a
 * narrow lane's drawn asphalt: not where a pavement, a planted belt, a paved street's paving or a bridge deck is (their
 * own ground), nor a gated walk (`gated`). Each { kind, list, at, cx, cy, pts, e, road, need, hug }: `need` how far it
 * reaches onto the asphalt (m), `hug` its outer side within HUG of a wall.
 */
export function laneStanders(g, { gated = () => false, walls = wallIndex(g.world) } = {}) {
  const { world: W, graph, terrain } = g;
  const { onto, over } = asphaltOver(g, gated);
  const out = [];
  const take = (kind, list, at, cx, cy, pts) => {
    let worst = null;
    for (const [x, y] of pts) {
      const h = onto(x, y);
      if (h && (!worst || h.over > worst.over)) worst = h;
    }
    if (!worst) return;
    // Its outward side from the lane: the point of the lane's line it is beside, the side it stands on.
    const pt = graph.point({ edge: worst.e, dir: 1 }, worst.s, 0, [0, 0, 0, 0]);
    const side = Math.sign((cx - pt[0]) * -pt[3] + (cy - pt[1]) * pt[2]) || 1, nx = -pt[3] * side, ny = pt[2] * side;
    let ext = 0;
    for (const [x, y] of pts) ext = Math.max(ext, (x - cx) * nx + (y - cy) * ny);
    const hug = walls.dist(cx + nx * ext, cy + ny * ext, HUG + 0.5) <= HUG;
    out.push({ kind, list, at, cx, cy, pts, e: worst.e, road: worst.e.road, need: worst.over, nx, ny, ext, hug });
  };
  const P = W.poles ?? [];
  for (let i = 0; i + 3 < P.length; i += 4) take('电线杆', 'poles', i, P[i], P[i + 1], ring(P[i], P[i + 1], POLE_R));
  const L = W.lamps ?? [];
  for (let i = 0; i + 2 < L.length; i += 3) take('路灯', 'lamps', i, L[i], L[i + 1], ring(L[i], L[i + 1], LAMP_R));
  const N = W.lanterns ?? [];
  for (let i = 0; i + 2 < N.length; i += 3) take('灯笼路灯', 'lanterns', i, N[i], N[i + 1], ring(N[i], N[i + 1], LAMP_R));
  const T = W.trees ?? [];
  for (let i = 0; i + 3 < T.length; i += 4) if (!terrain.deckAt(T[i], T[i + 1])) take(T[i + 3] === 9 ? '盆栽' : T[i + 3] === 8 ? '灌木' : '树', 'trees', i, T[i], T[i + 1], ring(T[i], T[i + 1], TREE_R[T[i + 3]] ?? TRUNK_R));
  // Fixtures and finds by their outline in the game (colliders by owner, the breakables' circles), else a circle.
  const outline = (colliders, owners, extra) => {
    const by = new Map();
    for (let i = 0, k = 0; i + 4 < colliders.length; i += 5, k++) {
      const pts = by.get(owners[k]) ?? by.set(owners[k], []).get(owners[k]);
      const [ax, ay, bx, by_] = colliders.slice(i, i + 4), n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by_ - ay) / 0.2));
      for (let j = 0; j <= n; j++) pts.push([ax + ((bx - ax) * j) / n, ay + ((by_ - ay) * j) / n]);
    }
    for (const [o, pts] of extra ?? []) (by.get(o) ?? by.set(o, []).get(o)).push(...pts);
    return by;
  };
  const A = W.amenities ?? [];
  const circles = [];
  for (const b of g.amenities.breakables) { const pts = []; for (let i = 0; i + 2 < b.circles.length; i += 3) pts.push(...ring(b.circles[i], b.circles[i + 1], b.circles[i + 2])); circles.push([b.start, pts]); }
  const fix = outline(g.amenities.colliders, g.amenities.owners, circles);
  for (let i = 0; i + 4 < A.length; i += 5) if (!ON_ROAD.has(A[i + 3])) take(`设施 ${A[i + 3]}`, 'amenities', i, A[i], A[i + 1], fix.get(i) ?? ring(A[i], A[i + 1], FIX_R));
  const F = W.finds ?? [], fo = outline(g.finds.colliders, g.finds.owners);
  for (const [o, pts] of fo) if (!findIsWall(F, o)) take(`扫街 ${F[o + 4]}`, 'finds', o, (F[o] + F[o + 2]) / 2, (F[o + 1] + F[o + 3]) / 2, pts);
  return out;
}

/** build-mini: the pass on `world` (in a child Node with Vite, as kerbBand.mjs) with its edits put in. */
export function laneAsphalt(world) {
  if (process.env.LANE_ASPHALT === '0') return { log: ['LANE_ASPHALT=0：没跑'], counts: {} };
  const dir = join(ROOT, 'data', 'cache', 'laneAsphalt');
  mkdirSync(dir, { recursive: true });
  const inF = join(dir, 'in.json'), outF = join(dir, 'out.json');
  writeFileSync(inF, JSON.stringify(world));
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), inF, outF], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, env: process.env });
  if (r.status !== 0) throw new Error(`laneAsphalt 没跑完：${(r.stderr || r.stdout).slice(-1200)}`);
  const res = JSON.parse(readFileSync(outF, 'utf8'));
  for (const k of ['poles', 'lamps', 'lanterns', 'trees', 'amenities', 'finds']) world[k] = res[k];
  rmSync(inF, { force: true });
  return { log: res.log, counts: res.counts };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [inF, outF] = process.argv.slice(2);
  writeFileSync(outF, JSON.stringify(await run(JSON.parse(readFileSync(inF, 'utf8')))));
}

async function run(W) {
  globalThis.location ??= { search: '', hash: '', href: 'http://localhost/', pathname: '/' };
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.navigator ??= { userAgent: 'node', language: 'zh-CN', languages: ['zh-CN'] };
  const any = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : any()), apply: () => any(), construct: () => any(), set: () => true });
  globalThis.document ??= any();
  globalThis.window ??= globalThis;
  globalThis.addEventListener ??= () => {};
  globalThis.removeEventListener ??= () => {};
  globalThis.innerWidth ??= 1280; globalThis.innerHeight ??= 720; globalThis.devicePixelRatio ??= 1;
  const quiet = console.info, quietLog = console.log;
  console.info = () => {}; console.log = () => {};
  const { createServer } = await import('vite');
  const vite = await createServer({ root: ROOT, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const { buildNodeWorld } = await vite.ssrLoadModule('/src/dev/nodeWorld.ts');
    const { gatedWalk } = await vite.ssrLoadModule('/src/dev/geoChecks.ts');
    const T = await vite.ssrLoadModule('/src/world/types.ts');
    return edit(W, buildNodeWorld, gatedWalk, T);
  } finally {
    await vite.close();
    console.info = quiet; console.log = quietLog;
  }
}

function edit(W, buildNodeWorld, gatedWalk, T) {
  const log = [], counts = {};
  const tally = (k) => { counts[k] = (counts[k] ?? 0) + 1; };
  const r2 = (v) => Math.round(v * 100) / 100, at = (x, y) => `(${x.toFixed(1)},${y.toFixed(1)})`;
  // (buildNodeWorld rewrites what it's given: a copy.)
  const g = buildNodeWorld(JSON.parse(JSON.stringify(W)));
  const walls = wallIndex(g.world);
  const found = laneStanders(g, { gated: gatedWalk, walls });
  const { graph, terrain } = g;
  const nameOf = (road) => (W.roads[road]?.n >= 0 ? W.names[W.roads[road].n] : '无名巷');
  const { over } = asphaltOver(g, gatedWalk);
  // What else stands (the spots taken): every thing's middle and radius, the parked vehicles' outlines, the yard doors.
  const C = 4, taken = new Map();
  const mine = new Map();
  const put = (x, y, r, who) => { const k = Math.floor(x / C) + ',' + Math.floor(y / C), q = { x, y, r, who }; (taken.get(k) ?? taken.set(k, []).get(k)).push(q); (mine.get(who) ?? mine.set(who, []).get(who)).push(q); };
  const P = W.poles ?? [], L = W.lamps ?? [], N = W.lanterns ?? [], Tr = W.trees ?? [], A = W.amenities ?? [], F = W.finds ?? [];
  for (let i = 0; i + 3 < P.length; i += 4) put(P[i], P[i + 1], POLE_R, `poles:${i}`);
  for (let i = 0; i + 2 < L.length; i += 3) put(L[i], L[i + 1], LAMP_R, `lamps:${i}`);
  for (let i = 0; i + 2 < N.length; i += 3) put(N[i], N[i + 1], LAMP_R, `lanterns:${i}`);
  for (let i = 0; i + 3 < Tr.length; i += 4) put(Tr[i], Tr[i + 1], TREE_R[Tr[i + 3]] ?? TRUNK_R, `trees:${i}`);
  for (let i = 0; i + 4 < A.length; i += 5) put(A[i], A[i + 1], FIX_R, `amenities:${i}`);
  const V = W.vehicles ?? [];
  for (let i = 0; i + 4 < V.length; i += 5) for (const [x, y] of vehicleOutline(V[i], V[i + 1], V[i + 2], V[i + 3])) put(x, y, 0.05, `vehicles:${i}`);
  const YG = W.yardGates ?? [];
  for (let i = 0; i + 3 < YG.length; i += 4) put(YG[i], YG[i + 1], 0.6, `yardGates:${i}`);
  const clash = (pts, cx, cy, who) => {
    for (const [x, y] of [[cx, cy], ...pts]) for (let gx = Math.floor((x - 1.5) / C); gx <= Math.floor((x + 1.5) / C); gx++) for (let gy = Math.floor((y - 1.5) / C); gy <= Math.floor((y + 1.5) / C); gy++) {
      for (const q of taken.get(gx + ',' + gy) ?? []) if (q.who !== who && !q.gone && Math.hypot(q.x - x, q.y - y) < q.r + 0.08) return q.who.split(':')[0];
    }
    return null;
  };
  const inHouse = (x, y) => walls.dist(x, y, 0.05) < 0.03;
  // (Not onto a carriageway as furniture-on-carriageways measures it (more than 0.1 m in; check 1 takes 0.3), nor a
  // junction's asphalt corner away from a narrow lane's walls (fixtures-on-carriageways' 路口补底, its byWall).)
  const open = { forEachNear: (x, y, r, fn) => graph.forEachNear(x, y, r, (e, s, d) => { if (!gatedWalk(e)) fn(e, s, d); }) };
  const { carriagewayAt } = carriageways({ graph: open, belts: g.belts }, T);
  const byWall = (x, y) => { let hit = false; graph.forEachNear(x, y, 8, (e, _s, d) => { if (!hit && e.s === T.RoadStandard.Lane && (e.w < 5.5 || e.nw) && d < e.w / 2 + APRON) hit = true; }); return hit; };
  const carriageway = (x, y) => !!carriagewayAt(x, y, 0.1) || (!!terrain.junctionFillAt(x, y) && !byWall(x, y));
  // The game's copy is not the map's order: keepWalkwaysClear (walkways.ts) drops and slides fixtures, nodeWorld adds the
  // belts' planting to the trees. Each found one back to its place in the map by where it stands; one the game moved or
  // made itself is left as it is (counted).
  const STRIDE = { poles: 4, lamps: 3, lanterns: 3, trees: 4, amenities: 5, finds: 7 };
  const keyOf = (arr, i, list) => list === 'finds' ? arr.slice(i, i + 4).join(',') : `${arr[i]},${arr[i + 1]}${list === 'amenities' ? ',' + arr[i + 3] : ''}`;
  const where = {};
  for (const [list, stride] of Object.entries(STRIDE)) {
    const m = (where[list] = new Map()), arr = W[list] ?? [];
    for (let i = 0; i + stride - 1 < arr.length; i += stride) { const k = keyOf(arr, i, list); (m.get(k) ?? m.set(k, []).get(k)).push(i); }
  }
  const drop = new Map();
  for (const g0 of found) {
    if (g0.hug) { tally(`${g0.kind.split(' ')[0]}：靠墙，不挪`); continue; }
    const mapAt = where[g0.list].get(keyOf(g.world[g0.list], g0.at, g0.list))?.shift();
    if (mapAt === undefined) { tally(`${g0.kind.split(' ')[0]}：游戏里另摆的，没挪`); log.push(`${g0.kind} ${at(g0.cx, g0.cy)}：地图里找不到（游戏里另摆的），没挪`); continue; }
    const f = { ...g0, at: mapAt }, who = `${f.list}:${f.at}`;
    // Straight out from the lane: how far to clear the asphalt, how far the wall behind lets it go.
    const shift = (pts) => { let t = 0; for (let k = 0; k < 3; k++) { const o = over(pts.map(([x, y]) => [x + f.nx * t, y + f.ny * t])); if (o <= 0) break; t += o + CLEAR; } return t; };
    const room = walls.ray(f.cx + f.nx * f.ext, f.cy + f.ny * f.ext, f.nx, f.ny, 4);
    let done = null;
    const why = new Set();
    // (Not into a house, sliding along past its corner or onto an infill one; one already in a house the lane runs into is
    // only kept off its walls.)
    const startIn = walls.inside(f.cx, f.cy);
    for (const along of SLIDES) {
      const ux = -f.ny, uy = f.nx;
      const base = f.pts.map(([x, y]) => [x + ux * along, y + uy * along]);
      let t = shift(base), hug = false;
      // (The wall behind, from where it stands now: no further than up against it.)
      const wall = along ? walls.ray(f.cx + ux * along + f.nx * f.ext, f.cy + uy * along + f.ny * f.ext, f.nx, f.ny, 4) : room;
      if (t > wall - 0.03) { t = Math.max(0, wall - 0.03); hug = true; }
      const pts = base.map(([x, y]) => [x + f.nx * t, y + f.ny * t]), cx = f.cx + ux * along + f.nx * t, cy = f.cy + uy * along + f.ny * t;
      // (Off the asphalt, another lane's too, unless up against a wall; and not onto a carriageway, this lane's own width
      // among them, as furniture-on-carriageways measures it (to 0.1 m of its edge): no room for it there.)
      if (!hug && over(pts) > 0) { why.add('还在沥青上'); continue; }
      const bad = pts.find(([x, y]) => terrain.inWater(x, y) || carriageway(x, y) || inHouse(x, y) || (!startIn && walls.inside(x, y)));
      if (bad) { why.add(terrain.inWater(...bad) ? '水里' : carriageway(...bad) ? '车行道或路口' : '墙里'); continue; }
      const c = clash(pts, cx, cy, who);
      if (c) { why.add(`碰${c}`); continue; }
      done = { t, along, hug, cx, cy, ux, uy };
      break;
    }
    // (Neither straight out nor slid along: the nearest spot round it, to 2.5 m (a pole in a lane's mouth on a main road: the road tables' rows want it kept), off the asphalt or against a wall as
    // check 1 counts it, where nothing else is.)
    for (let d = 0.25; !done && d <= 2.51; d += 0.25) for (let a = 0; !done && a < 24; a++) {
      const ox = Math.cos((a * Math.PI) / 12) * d, oy = Math.sin((a * Math.PI) / 12) * d;
      const pts = f.pts.map(([x, y]) => [x + ox, y + oy]), cx = f.cx + ox, cy = f.cy + oy;
      const hug = walls.dist(cx + f.nx * f.ext, cy + f.ny * f.ext, HUG + 0.5) <= HUG - 0.1; // (kept clear of HUG's edge: the map rounds)
      // (Against a wall only going out from the lane: back in toward its middle a wall near is another thing's (修B 盲判三轮).)
      if (hug && ox * f.nx + oy * f.ny < 0) continue;
      if (!hug && over(pts) > 0) continue;
      if (pts.some(([x, y]) => terrain.inWater(x, y) || carriageway(x, y) || inHouse(x, y) || (!startIn && walls.inside(x, y)))) continue;
      if (clash(pts, cx, cy, who)) continue;
      const t = ox * f.nx + oy * f.ny, along = ox * -f.ny + oy * f.nx;
      done = { t, along, hug, cx, cy, ux: -f.ny, uy: f.nx };
    }
    const k = f.kind.split(' ')[0];
    if (!done) {
      drop.set(who, f);
      for (const q of mine.get(who) ?? []) q.gone = true;
      tally(`${k}：挪不开，去掉`);
      log.push(`${f.kind} ${at(f.cx, f.cy)} 在${nameOf(f.road)}画出来的沥青上 ${f.need.toFixed(2)} m：挪不开（${[...why].join('、')}），去掉`);
      continue;
    }
    const dx = done.ux * done.along + f.nx * done.t, dy = done.uy * done.along + f.ny * done.t;
    const arr = W[f.list];
    arr[f.at] = r2(arr[f.at] + dx); arr[f.at + 1] = r2(arr[f.at + 1] + dy);
    if (f.list === 'finds') { arr[f.at + 2] = r2(arr[f.at + 2] + dx); arr[f.at + 3] = r2(arr[f.at + 3] + dy); }
    for (const q of mine.get(who) ?? []) q.gone = true;
    put(done.cx, done.cy, 0.2, who);
    tally(`${k}：${done.hug ? '挪到墙根' : '挪出沥青'}${done.along ? '（顺巷挪开）' : ''}`);
    log.push(`${f.kind} ${at(f.cx, f.cy)} 在${nameOf(f.road)}画出来的沥青上 ${f.need.toFixed(2)} m：往外 ${done.t.toFixed(2)} m${done.along ? `、顺巷 ${+done.along.toFixed(1)} m` : ''}${done.hug ? '，靠墙' : ''}`);
  }
  // Taken out last (offsets stay right while moving).
  for (const [list, stride] of Object.entries(STRIDE)) {
    const gone = new Set([...drop.keys()].filter((k) => k.startsWith(list + ':')).map((k) => +k.split(':')[1]));
    if (!gone.size) continue;
    const arr = W[list], keep = [];
    for (let i = 0; i + stride - 1 < arr.length; i += stride) if (!gone.has(i)) for (let k = 0; k < stride; k++) keep.push(arr[i + k]);
    W[list] = keep;
  }
  return { poles: W.poles, lamps: W.lamps, lanterns: W.lanterns, trees: W.trees, amenities: W.amenities, finds: W.finds, log, counts };
}
