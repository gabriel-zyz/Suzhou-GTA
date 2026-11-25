// Parked vehicles standing on a tree trunk, a pole, a lamp or a fixture (修C, ISSUES V47; sample look 1 s012: a white
// e-bike's tail through a street tree's trunk on 十全街 #778). The e-bikes nose-in at a shop's door (streetscape.mjs
// bikeFits) and the cars and bikes along the kerb were put down without looking at the trees, poles and lamps standing in
// the same strip; 170-odd e-bikes, a few cars and bikes stood in one.
//
//   parkedOn(g)          the parked vehicles whose body (lib/parkedCar.mjs vehicleCorners) overlaps something standing,
//                        on the game's geometry (src/dev/nodeWorld.ts `g`); invariants.mjs check 1 counts them.
//   parkedClear(world)   build-mini's pass (finishMap, the last of the street's edge, after laneAsphalt): each such vehicle
//                        slid along the kerb (its street's line where one is near, else its own heading) ±0.3…±3 m to the
//                        nearest spot where it stands clear of everything, of the other vehicles, of houses and water, and
//                        no further into the carriageway than it may (parkedCar.mjs standsOut; a car leaves ROOM); else taken
//                        out. Trees, poles and fixtures stay where they are (kerbBand and laneAsphalt put them).
//   node scripts/lib/parkedClear.mjs <in.json> <out.json>   (the child it runs, as kerbBand)
//
// PARKED_CLEAR=0 leaves the pass out.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { carriageways, standsOut, vehicleCorners, vehicleHalf, TWO_WHEEL_HALF, isTwoWheel } from './parkedCar.mjs';
import { wallIndex } from './laneAsphalt.mjs';
import { ROOM } from './kerbBand.mjs';

/** Radius at the ground (m): a tree's trunk (per unit of the tree's scale: props.ts draws the widest, a whitewashed 悬铃木, 0.27 +
 *  0.015 lime at the foot; 修C 盲判 22/05), a bamboo clump, a pot, a planter; a lamp's and a lantern lamp's post. Not the
 *  shrubs (TreeKind 8: a bike against a hedge is how it is). */
const TRUNK_R = 0.29, TREE_R = { 5: 0.3, 9: 0.25, 12: 0.45 }, SHRUB = 8, LAMP_R = 0.12;
/** The fixtures a vehicle stands in by design: a public bike dock (Amenity.Dock, V39). */
const PARKED_IN = new Set([25]);
/** The solids (nodeWorld) that stand on the ground where a vehicle could: outlines of boxes and posts. Not the shopfronts'
 *  steps and doors (a bike's nose at a door) nor the buildings (houses: kept off by the placing, wallIndex here). */
const SOLIDS = ['街道设施', '电线杆', '扫街补的', '执勤点', '工地', '公建', '牌坊立柱', '铺装街柱球'];
/** A touch under this (m) doesn't count: a vehicle drawn up against a post. */
const TOUCH = 0.03;
/** Tried along the kerb (m). */
const SLIDES = [];
for (let s = 0.3; s <= 3.001; s += 0.3) SLIDES.push(+s.toFixed(1), -s.toFixed(1));

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const KIND = (t) => (t === 1 ? '电动车' : t === 3 ? '单车' : t === 2 ? '公交' : '汽车');

/** What stands on the ground, in a grid: [label, ax, ay, bx, by, r] (a post a point with a radius, a box its outline). */
function thingGrid(g) {
  const W = g.world, C = 8, grid = new Map();
  const put = (k, ax, ay, bx, by, r) => {
    for (let gx = Math.floor((Math.min(ax, bx) - r) / C); gx <= Math.floor((Math.max(ax, bx) + r) / C); gx++) for (let gy = Math.floor((Math.min(ay, by) - r) / C); gy <= Math.floor((Math.max(ay, by) + r) / C); gy++) {
      const key = gx + ',' + gy; (grid.get(key) ?? grid.set(key, []).get(key)).push([k, ax, ay, bx, by, r]);
    }
  };
  const T = W.trees;
  for (let i = 0; i + 3 < T.length; i += 4) { const k = T[i + 3]; if (k !== SHRUB) put(k in TREE_R ? (k === 9 ? '盆栽' : k === 12 ? '花箱' : '竹子') : '树', T[i], T[i + 1], T[i], T[i + 1], TREE_R[k] ?? TRUNK_R * T[i + 2]); }
  for (let i = 0; i + 2 < W.lamps.length; i += 3) put('路灯', W.lamps[i], W.lamps[i + 1], W.lamps[i], W.lamps[i + 1], LAMP_R);
  const L = g.lanterns ?? [];
  for (let i = 0; i + 2 < L.length; i += 3) put('宫灯', L[i], L[i + 1], L[i], L[i + 1], LAMP_R);
  for (const label of SOLIDS) {
    const S = g.solids[label] ?? [];
    for (let i = 0, c = 0; i + 4 < S.length; i += 5, c++) {
      if (label === '街道设施' && PARKED_IN.has(W.amenities[g.amenities.owners[c] + 3])) continue;
      put(label === '街道设施' ? '设施' : label, S[i], S[i + 1], S[i + 2], S[i + 3], 0);
    }
  }
  return { grid, C };
}

/** The first thing the body of a vehicle at (x, y, h) of `type` overlaps, or null. */
function bodyHit({ grid, C }, x, y, h, type) {
  const [hl, hw] = vehicleHalf(type) ?? TWO_WHEEL_HALF, c = Math.cos(h), s = Math.sin(h), R = hl + 1;
  for (let gx = Math.floor((x - R) / C); gx <= Math.floor((x + R) / C); gx++) for (let gy = Math.floor((y - R) / C); gy <= Math.floor((y + R) / C); gy++) {
    for (const [k, ax, ay, bx, by, r] of grid.get(gx + ',' + gy) ?? []) {
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.1));
      for (let q = 0; q <= n; q++) {
        const px = ax + ((bx - ax) * q) / n, py = ay + ((by - ay) * q) / n, dx = px - x, dy = py - y;
        if (Math.abs(dx * c + dy * s) < hl + r - TOUCH && Math.abs(-dx * s + dy * c) < hw + r - TOUCH) return { what: k, x: px, y: py };
      }
    }
  }
  return null;
}

/** The parked vehicles standing on something: { i (index into world.vehicles), x, y, type, kind, what, hx, hy }. */
export function parkedOn(g) {
  const tg = thingGrid(g), V = g.world.vehicles, out = [];
  for (let i = 0; i + 4 < V.length; i += 5) {
    const hit = bodyHit(tg, V[i], V[i + 1], V[i + 2], V[i + 3]);
    if (hit) out.push({ i, x: V[i], y: V[i + 1], type: V[i + 3], kind: KIND(V[i + 3]), what: hit.what, hx: hit.x, hy: hit.y });
  }
  return out;
}

/** build-mini: runs the pass on `world` (in a child Node with Vite, as kerbBand) and puts its edits in. */
export function parkedClear(world) {
  if (process.env.PARKED_CLEAR === '0') return { log: ['PARKED_CLEAR=0：没跑'], counts: {} };
  const dir = join(ROOT, 'data', 'cache', 'parkedClear');
  mkdirSync(dir, { recursive: true });
  const inF = join(dir, 'in.json'), outF = join(dir, 'out.json');
  writeFileSync(inF, JSON.stringify(world));
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), inF, outF], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, env: process.env });
  if (r.status !== 0) throw new Error(`parkedClear 没跑完：${(r.stderr || r.stdout).slice(-1200)}`);
  const res = JSON.parse(readFileSync(outF, 'utf8'));
  world.vehicles = res.vehicles;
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
    const T = await vite.ssrLoadModule('/src/world/types.ts');
    return edit(W, buildNodeWorld, T);
  } finally {
    await vite.close();
    console.info = quiet; console.log = quietLog;
  }
}

/** Do two vehicles' bodies overlap (separating axes on the two rectangles)? */
function bodiesMeet(a, b) {
  const P = vehicleCorners(a[0], a[1], a[2], a[3]), Q = vehicleCorners(b[0], b[1], b[2], b[3]);
  for (const R of [P, Q]) for (let k = 0; k < 2; k++) {
    const ex = R[k + 1][0] - R[k][0], ey = R[k + 1][1] - R[k][1], L = Math.hypot(ex, ey) || 1, nx = -ey / L, ny = ex / L;
    const pr = (S) => S.map(([x, y]) => x * nx + y * ny);
    const p = pr(P), q = pr(Q);
    if (Math.max(...p) <= Math.min(...q) + 0.02 || Math.max(...q) <= Math.min(...p) + 0.02) return false;
  }
  return true;
}

function edit(W, buildNodeWorld, T) {
  const log = [], counts = {};
  const tally = (k) => { counts[k] = (counts[k] ?? 0) + 1; };
  const r1 = (v) => Math.round(v * 10) / 10, at = (x, y) => `(${x.toFixed(1)},${y.toFixed(1)})`;
  // (buildNodeWorld rewrites what it's given: a copy. The vehicles are read from W, which this edits.)
  const g = buildNodeWorld(JSON.parse(JSON.stringify(W)));
  const { graph, terrain } = g;
  const { carriagewayAt, carEdge, driveHalf } = carriageways(g, T);
  const walls = wallIndex(g.world), tg = thingGrid(g);
  const V = W.vehicles;
  const nameOf = (e) => (e && W.roads[e.road]?.n >= 0 ? W.names[W.roads[e.road].n] : '无名路');
  // The other vehicles, by grid, to keep a moved one off them.
  const C = 8, vg = new Map();
  const vKey = (x, y) => Math.floor(x / C) + ',' + Math.floor(y / C);
  for (let i = 0; i + 4 < V.length; i += 5) { const k = vKey(V[i], V[i + 1]); (vg.get(k) ?? vg.set(k, []).get(k)).push(i); }
  const meetsOther = (self, b) => {
    for (let gx = Math.floor((b[0] - 7) / C); gx <= Math.floor((b[0] + 7) / C); gx++) for (let gy = Math.floor((b[1] - 7) / C); gy <= Math.floor((b[1] + 7) / C); gy++) {
      for (const j of vg.get(gx + ',' + gy) ?? []) if (j !== self && !gone.has(j) && bodiesMeet(b, V.slice(j, j + 4))) return true;
    }
    return false;
  };
  const pt = [0, 0, 0, 0];
  // A car: the carriageway it stands on, and what it leaves to drive through, alone and with one parked across (kerbBand 1).
  const leaves = (self, x, y, h, type) => {
    const hh = vehicleHalf(type);
    if (!hh || isTwoWheel(type)) return Infinity;
    let best = null;
    graph.forEachNear(x, y, 16, (e, s, d) => { if (carEdge(e) && d < driveHalf(e) + 0.5 && (!best || d < best.d)) best = { e, s, d }; });
    if (!best) return Infinity;
    const reachOf = (cx, cy, ch, ct) => { let near = Infinity; for (const [px, py] of vehicleCorners(cx, cy, ch, ct)) graph.forEachNear(px, py, 16, (e, _s, d) => { if (e === best.e) near = Math.min(near, d); }); return Math.max(0, driveHalf(best.e) - near); };
    let left = 2 * driveHalf(best.e) - reachOf(x, y, h, type);
    graph.point({ edge: best.e, dir: 1 }, best.s, 0, pt);
    const side = Math.sign((x - pt[0]) * -pt[3] + (y - pt[1]) * pt[2]) || 1;
    for (let gx = Math.floor((x - 8) / C); gx <= Math.floor((x + 8) / C); gx++) for (let gy = Math.floor((y - 8) / C); gy <= Math.floor((y + 8) / C); gy++) {
      for (const j of vg.get(gx + ',' + gy) ?? []) {
        if (j === self || gone.has(j) || !vehicleHalf(V[j + 3]) || isTwoWheel(V[j + 3])) continue;
        let o = null;
        graph.forEachNear(V[j], V[j + 1], 16, (e, s, d) => { if (e === best.e && d < driveHalf(e) + 0.5) o = { s }; });
        if (!o) continue;
        graph.point({ edge: best.e, dir: 1 }, o.s, 0, pt);
        const os = Math.sign((V[j] - pt[0]) * -pt[3] + (V[j + 1] - pt[1]) * pt[2]) || 1;
        if (os === side || Math.abs(o.s - best.s) >= hh[0] + vehicleHalf(V[j + 3])[0]) continue;
        left = Math.min(left, 2 * driveHalf(best.e) - reachOf(x, y, h, type) - reachOf(V[j], V[j + 1], V[j + 2], V[j + 3]));
      }
    }
    return left;
  };
  /** A spot the vehicle may stand on: clear of things and the other vehicles, of houses and water, not out in the lanes. */
  const fits = (self, x, y, h, type) => {
    if (bodyHit(tg, x, y, h, type)) return false;
    for (const [px, py] of vehicleCorners(x, y, h, type)) if (walls.inside(px, py) || terrain.inWater(px, py) || terrain.deckAt(px, py)) return false;
    if (standsOut(carriagewayAt, x, y, h, type)) return false;
    if (meetsOther(self, [x, y, h, type])) return false;
    if (leaves(self, x, y, h, type) < ROOM) return false;
    return true;
  };
  const gone = new Set();
  const found = parkedOn(g);
  for (const f of found) {
    const { i } = f, [x, y, h, type] = V.slice(i, i + 4);
    // Along the kerb: the street's line nearest it (within 12 m), else its own heading.
    let best = null;
    graph.forEachNear(x, y, 12, (e, s, d) => { if (!e.elevated && e.k <= T.RoadClass.Pedestrian && (!best || d < best.d)) best = { e, s, d }; });
    let ux = Math.cos(h), uy = Math.sin(h);
    if (best) { graph.point({ edge: best.e, dir: 1 }, best.s, 0, pt); ux = pt[2]; uy = pt[3]; }
    let to = null;
    for (const ds of SLIDES) {
      const nx = r1(x + ux * ds), ny = r1(y + uy * ds);
      if (fits(i, nx, ny, h, type)) { to = [nx, ny, ds]; break; }
    }
    const what = `${f.kind}压${f.what}`;
    if (to) {
      V[i] = to[0]; V[i + 1] = to[1];
      tally(`${f.kind}：挪开`);
      log.push(`${f.kind} ${at(x, y)} ${best ? nameOf(best.e) : ''}压着${f.what} ${at(f.hx, f.hy)}：顺路边挪 ${to[2]} m 到 ${at(to[0], to[1])}`);
    } else {
      gone.add(i);
      tally(`${f.kind}：挪不开，去掉`);
      log.push(`${f.kind} ${at(x, y)} ${best ? nameOf(best.e) : ''}压着${f.what} ${at(f.hx, f.hy)}：前后 3 m 都放不下，去掉`);
    }
    tally(what);
  }
  const out = [];
  for (let i = 0; i + 4 < V.length; i += 5) if (!gone.has(i)) out.push(...V.slice(i, i + 5));
  return { vehicles: out, log, counts };
}
