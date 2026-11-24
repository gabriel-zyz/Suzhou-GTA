// build-mini's last pass on the street's edge (R77 r12, ISSUES 12B and 12C), on the game's own geometry
// (src/dev/nodeWorld.ts, as scripts/invariants.mjs builds it), after every other pass has had its say:
//
//   1. Parked cars. One standing out in the lanes goes (lib/parkedCar.mjs, the same outline and test as invariants 1);
//      and one that leaves less than ROOM m of carriageway to drive through goes, alone or with the car parked across
//      from it (then one of the two, by where it stands: B134).
//   2. Railings by the kerb. The low kerb railing (KerbRail, 园林路) leaves a gap where a street tree stands (全景
//      2019-04: a gap at most of the trees): its panel within TREE_CLEAR of a tree goes.
//   3. Street trees on a 大马路's or 小马路's pavement (invariants 7): one in the band people walk in goes into the kerb
//      strip (KERB_AT out, up to 2 m along), or to the pavement's back when the water is behind it (a river street's
//      trees lean to the bank) or there's no room by the kerb, else it goes. One on a fixture, pole or lamp in the kerb
//      strip moves: behind a railing (RAIL_CLEAR from its line), else along the kerb 0.5–3.5 m, else to the
//      pavement's back, else it goes. Not the trees in planter boxes nor on median islands (invariants 7 leaves those).
//
//   const { kerbBand } = await import('./lib/kerbBand.mjs'); const r = kerbBand(world)   (build-mini; edits world)
//   node scripts/lib/kerbBand.mjs <in.json> <out.json>                                     (the child it runs)
//
// Every move and every one taken out is in r.log with where. KERB_BAND=0 leaves the pass out; KERB_BAND_CARS=0,
// KERB_BAND_RAILS=0, KERB_BAND_TREES=0 one part of it.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { carriageways, standsOut, vehicleOutline, vehicleHalf } from './parkedCar.mjs';
import { positionSeed } from './geometry.mjs';

/** Less carriageway than this left beside a parked car (or two across from each other): no car parks there. */
export const ROOM = 2.5;
/** invariants 7: a tree's middle this far out from the kerb at most, and this clear of a fixture, pole or lamp. */
export const TREE_KERB = 0.85, TREE_CLEAR = 0.5;
/** Where a tree goes in the kerb strip, how much clear of a thing a moved one keeps, and in from the pavement's back. */
const KERB_AT = 0.7, CLEAR = 0.52, BACKS = [0.45, 0.6, 0.75];
/** Behind a railing by the kerb: this far from its line (a railing 0.25–0.3 m in puts the tree 0.78–0.83 m in). */
const RAIL_CLEAR = 0.53;
const WALK_LINE = { 3.4: 1.5, 2.6: 1.45 }, TRUNK_BODY = 0.62;
/** TreeKind Bamboo, Shrub, Pot, Planter; Amenity WhiteBox, WoodBox, Trough; the railings (src/world/amenities.ts). */
const NOT_TREES = new Set([5, 8, 9, 12]), PLANTERS = new Set([31, 32, 33]), PLANTER_REACH = 0.8;
const RAILS = new Set([29, 30, 61, 62, 63]), KERB_RAIL = 61;
const AS = 5;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** build-mini: runs the pass on `world` (in a child Node with Vite, as invariants.mjs) and puts its edits in. */
export function kerbBand(world) {
  if (process.env.KERB_BAND === '0') return { log: ['KERB_BAND=0：没跑'], counts: {} };
  const dir = join(ROOT, 'data', 'cache', 'kerbBand');
  mkdirSync(dir, { recursive: true });
  const inF = join(dir, 'in.json'), outF = join(dir, 'out.json');
  writeFileSync(inF, JSON.stringify(world));
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), inF, outF], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, env: process.env });
  if (r.status !== 0) throw new Error(`kerbBand 没跑完：${(r.stderr || r.stdout).slice(-1200)}`);
  const res = JSON.parse(readFileSync(outF, 'utf8'));
  world.vehicles = res.vehicles;
  world.trees = res.trees;
  world.amenities = res.amenities;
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
    const { walkWidth } = await vite.ssrLoadModule('/src/world/pavements.ts');
    return edit(W, buildNodeWorld, T, walkWidth);
  } finally {
    await vite.close();
    console.info = quiet; console.log = quietLog;
  }
}

function edit(W, buildNodeWorld, T, walkWidth) {
  const { RoadClass, RoadStandard, TREE_STRIDE } = T;
  const log = [], counts = {};
  const tally = (k) => { counts[k] = (counts[k] ?? 0) + 1; };
  // (A moved tree to the centimetre: behind a railing it has 0.07 m to stand in, 0.78–0.85 m out.)
  const r2 = (v) => Math.round(v * 100) / 100, at = (x, y) => `(${x.toFixed(1)},${y.toFixed(1)})`;
  // (buildNodeWorld rewrites what it's given: always a copy.)
  const build = () => buildNodeWorld(JSON.parse(JSON.stringify(W)));
  const nameOf = (G, e) => (e && W.roads[e.road]?.n >= 0 ? W.names[W.roads[e.road].n] : '无名路');
  const pt = [0, 0, 0, 0];

  // ---------- 1. parked cars ----------
  if (process.env.KERB_BAND_CARS !== '0') {
    const G = build(), { carriagewayAt, carEdge, driveHalf } = carriageways(G, T);
    const V = W.vehicles, drop = new Set(), cars = [];
    for (let i = 0; i + 4 < V.length; i += 5) {
      const [x, y, h, type] = [V[i], V[i + 1], V[i + 2], V[i + 3]];
      const hit = standsOut(carriagewayAt, x, y, h, type);
      if (hit) {
        const what = type === 3 ? '单车' : type === 1 ? '电动车' : '车';
        drop.add(i); tally(`${what}：停在车道里`); log.push(`${what} ${at(x, y)} 停在${nameOf(G, hit.e)}的车道里（${at(hit.x, hit.y)}），去掉`);
        continue;
      }
      const hh = vehicleHalf(type);
      if (!hh) continue;
      // The carriageway it stands on, how far along, which side, and how far in from that side's edge it reaches.
      let best = null;
      G.graph.forEachNear(x, y, 16, (e, s, d) => { if (carEdge(e) && d < driveHalf(e) + 0.5 && (!best || d < best.d)) best = { e, s, d }; });
      if (!best) continue;
      G.graph.point({ edge: best.e, dir: 1 }, best.s, 0, pt);
      const side = Math.sign((x - pt[0]) * -pt[3] + (y - pt[1]) * pt[2]) || 1;
      let near = Infinity;
      for (const [px, py] of vehicleOutline(x, y, h, type)) G.graph.forEachNear(px, py, 16, (e, _s, d) => { if (e === best.e) near = Math.min(near, d); });
      const half = driveHalf(best.e), reach = Math.max(0, half - near);
      cars.push({ i, x, y, e: best.e, s: best.s, side, reach, hl: hh[0], name: nameOf(G, best.e) });
    }
    // Alone: the carriageway's width less what it takes.
    for (const c of cars) {
      if (drop.has(c.i)) continue;
      const left = 2 * driveHalf(c.e) - c.reach;
      if (left < ROOM) { drop.add(c.i); tally('车：只剩不到 2.5 m'); log.push(`车 ${at(c.x, c.y)} 在${c.name}（车行道 ${(2 * driveHalf(c.e)).toFixed(1)} m）只给车留 ${left.toFixed(2)} m，去掉`); }
    }
    // Across from another: the two take what's between them; one goes, by where each stands (not the list's order).
    const byEdge = new Map();
    for (const c of cars) if (!drop.has(c.i)) (byEdge.get(c.e) ?? byEdge.set(c.e, []).get(c.e)).push(c);
    for (const list of byEdge.values()) {
      for (const a of list) for (const b of list) {
        if (a === b || a.side <= 0 || b.side >= 0 || drop.has(a.i) || drop.has(b.i)) continue;
        if (Math.abs(a.s - b.s) >= a.hl + b.hl) continue;
        const left = 2 * driveHalf(a.e) - a.reach - b.reach;
        if (left >= ROOM) continue;
        const go = positionSeed([a.x, a.y]) <= positionSeed([b.x, b.y]) ? a : b, stay = go === a ? b : a;
        drop.add(go.i); tally('车：对面也停着只剩不到 2.5 m');
        log.push(`车 ${at(go.x, go.y)} 和对面 ${at(stay.x, stay.y)} 在${a.name}之间只剩 ${left.toFixed(2)} m，去掉前一辆`);
      }
    }
    const out = [];
    for (let i = 0; i + 4 < V.length; i += 5) if (!drop.has(i)) out.push(...V.slice(i, i + 5));
    W.vehicles = out;
  }

  /** The 大/小马路 whose pavement (x, y) is on, as invariants 7 finds it, with its kerb frame there; or null. */
  const streetAt = (G, x, y, slack = 0) => {
    let best = null;
    G.graph.forEachNear(x, y, 12, (e, s, d) => {
      if (e.k > RoadClass.Minor || e.elevated || (e.s !== RoadStandard.Main && e.s !== RoadStandard.Street)) return;
      const walk = walkWidth(e), o = d - e.w / 2;
      if (walk >= 2.5 && o >= -slack && o <= walk + slack && (!best || o < best.o)) best = { e, o, walk, s };
    });
    if (!best) return null;
    let cross = false;
    G.graph.forEachNear(x, y, 12, (e, _s, d) => { if (e !== best.e && e.road !== best.e.road && e.k <= RoadClass.Minor && d < e.w / 2 + 0.3) cross = true; });
    if (cross) return null;
    G.graph.point({ edge: best.e, dir: 1 }, best.s, 0, pt);
    const side = Math.sign((x - pt[0]) * -pt[3] + (y - pt[1]) * pt[2]) || 1;
    return { ...best, cx: pt[0], cy: pt[1], ux: pt[2], uy: pt[3], nx: -pt[3] * side, ny: pt[2] * side };
  };
  const bandOf = (S) => S.o > TREE_KERB && S.o < (WALK_LINE[S.walk] ?? S.walk - 1.15) + TRUNK_BODY;
  const segD = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0; return Math.hypot(x - ax - u * dx, y - ay - u * dy); };
  const key = (x, y) => `${Math.floor(x / 4)},${Math.floor(y / 4)}`;
  const isTree = (t, i) => !NOT_TREES.has(t[i + 3]);
  const planterGrid = () => {
    const m = new Map(), A = W.amenities;
    for (let i = 0; i + AS - 1 < A.length; i += AS) if (PLANTERS.has(A[i + 3])) { const k = key(A[i], A[i + 1]); (m.get(k) ?? m.set(k, []).get(k)).push([A[i], A[i + 1]]); }
    return (x, y) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [px, py] of m.get(`${Math.floor(x / 4) + a},${Math.floor(y / 4) + b}`) ?? []) if (Math.abs(px - x) < PLANTER_REACH && Math.abs(py - y) < PLANTER_REACH) return true; return false; };
  };
  /** A street tree invariants 7 looks at: on a 大/小马路's pavement, not in a belt, a planter box or on a median. */
  const looked = (G, inPlanter, x, y) => !G.terrain.deckAt(x, y) && !G.belts.contains(x, y) && G.pavements.contains(x, y) && !inPlanter(x, y) && !G.pavements.onMedian(x, y);

  // ---------- 2. the low kerb railing leaves a gap at a tree ----------
  if (process.env.KERB_BAND_RAILS !== '0') {
    const G = build(), inPlanter = planterGrid(), t = W.trees, A = W.amenities;
    const tg = new Map();
    for (let j = 0; j + TREE_STRIDE - 1 < t.length; j += TREE_STRIDE) if (isTree(t, j)) { const k = key(t[j], t[j + 1]); (tg.get(k) ?? tg.set(k, []).get(k)).push(j); }
    const L = G.solids['街道设施'] ?? [], cut = new Set();
    for (let i = 0, c = 0; i + 4 < L.length; i += 5, c++) {
      const o = G.amenities.owners[c];
      if (G.world.amenities[o + 3] !== KERB_RAIL) continue;
      const mx = (L[i] + L[i + 2]) / 2, my = (L[i + 1] + L[i + 3]) / 2;
      let tree = null;
      for (let a = -1; a <= 1 && !tree; a++) for (let b = -1; b <= 1 && !tree; b++) for (const j of tg.get(`${Math.floor(mx / 4) + a},${Math.floor(my / 4) + b}`) ?? []) {
        const x = t[j], y = t[j + 1];
        if (segD(x, y, L[i], L[i + 1], L[i + 2], L[i + 3]) < TREE_CLEAR && looked(G, inPlanter, x, y) && streetAt(G, x, y)) { tree = [x, y]; break; }
      }
      if (!tree) continue;
      // (The panel in the data: the one of its kind standing where the game put it.)
      const gx = G.world.amenities[o], gy = G.world.amenities[o + 1];
      let best = -1, bd = 0.3;
      for (let k = 0; k + AS - 1 < A.length; k += AS) if (A[k + 3] === KERB_RAIL) { const d = Math.hypot(A[k] - gx, A[k + 1] - gy); if (d < bd) { bd = d; best = k; } }
      if (best < 0 || cut.has(best)) continue;
      cut.add(best); tally('栏杆：树处留口');
      log.push(`矮栏杆 ${at(A[best], A[best + 1])} 碰着树 ${at(...tree)}，这一段去掉留口`);
    }
    const out = [];
    for (let k = 0; k + AS - 1 < A.length; k += AS) if (!cut.has(k)) out.push(...A.slice(k, k + AS));
    W.amenities = out;
  }

  // ---------- 3. street trees: by the kerb or at the back, clear of what stands there ----------
  if (process.env.KERB_BAND_TREES !== '0') {
    const G = build(), inPlanter = planterGrid(), t = W.trees;
    // What a tree keeps clear of, as invariants 7: the fixtures, poles and lamps (the railings with their line's distance
    // from the kerb, for the tree to go behind).
    const grid = new Map();
    const put = (label, ax, ay, bx, by, rail) => { const k = key((ax + bx) / 2, (ay + by) / 2); (grid.get(k) ?? grid.set(k, []).get(k)).push([label, ax, ay, bx, by, rail]); };
    { const L = G.solids['街道设施'] ?? []; for (let i = 0, c = 0; i + 4 < L.length; i += 5, c++) { const kind = G.world.amenities[G.amenities.owners[c] + 3]; put(`设施 ${kind}`, L[i], L[i + 1], L[i + 2], L[i + 3], RAILS.has(kind)); } }
    { const L = G.solids['电线杆'] ?? []; for (let i = 0; i + 4 < L.length; i += 5) put('电线杆', L[i], L[i + 1], L[i + 2], L[i + 3], false); }
    for (let i = 0; i + 2 < W.lamps.length; i += 3) put('路灯', W.lamps[i], W.lamps[i + 1], W.lamps[i], W.lamps[i + 1], false);
    const hitAt = (x, y, lim) => { let h = null; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const s of grid.get(`${Math.floor(x / 4) + a},${Math.floor(y / 4) + b}`) ?? []) { const d = segD(x, y, s[1], s[2], s[3], s[4]); if (d < lim && (!h || d < h.d)) h = { d, label: s[0], rail: s[5], seg: s }; } return h; };
    const inRing = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
    const houses = W.buildings.map((b) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let k = 0; k < b.p.length; k += 2) { x0 = Math.min(x0, b.p[k]); x1 = Math.max(x1, b.p[k]); y0 = Math.min(y0, b.p[k + 1]); y1 = Math.max(y1, b.p[k + 1]); } return [x0, y0, x1, y1, b.p]; });
    const hg = new Map();
    houses.forEach((h, n) => { for (let a = Math.floor(h[0] / 8); a <= Math.floor(h[2] / 8); a++) for (let b = Math.floor(h[1] / 8); b <= Math.floor(h[3] / 8); b++) { const k = `${a},${b}`; (hg.get(k) ?? hg.set(k, []).get(k)).push(n); } });
    const inHouse = (x, y, pad = 0.5) => (hg.get(`${Math.floor(x / 8)},${Math.floor(y / 8)}`) ?? []).some((n) => { const [x0, y0, x1, y1, p] = houses[n]; return x > x0 - pad && x < x1 + pad && y > y0 - pad && y < y1 + pad && (inRing(x, y, p) || inRing(x + pad, y, p) || inRing(x - pad, y, p) || inRing(x, y + pad, p) || inRing(x, y - pad, p)); });
    const tg = new Map();
    const tAdd = (j) => { const k = key(t[j], t[j + 1]); (tg.get(k) ?? tg.set(k, []).get(k)).push(j); };
    const tDel = (j) => { const l = tg.get(key(t[j], t[j + 1])); if (l) l.splice(l.indexOf(j), 1); };
    for (let j = 0; j + TREE_STRIDE - 1 < t.length; j += TREE_STRIDE) if (isTree(t, j)) tAdd(j);
    const treeNear = (x, y, self, lim) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of tg.get(`${Math.floor(x / 4) + a},${Math.floor(y / 4) + b}`) ?? []) if (j !== self && Math.hypot(t[j] - x, t[j + 1] - y) < lim) return true; return false; };
    /** A spot a tree may stand on: on this street's pavement, out of the walking band, clear of things, houses, water. */
    const ok = (x, y, self, spacing) => {
      if (!G.pavements.contains(x, y) || G.belts.contains(x, y) || G.terrain.deckAt(x, y) || G.terrain.inWater(x, y)) return false;
      const S = streetAt(G, x, y);
      if (!S || bandOf(S) || hitAt(x, y, CLEAR) || inHouse(x, y) || treeNear(x, y, self, spacing)) return false;
      return true;
    };
    const drop = new Set();
    const move = (j, x, y, what) => { tDel(j); t[j] = r2(x); t[j + 1] = r2(y); tAdd(j); tally(what); };
    const toBack = (S, j) => {
      for (const back of BACKS) {
        const o = S.walk - back, qx = S.cx + S.nx * (S.e.w / 2 + o), qy = S.cy + S.ny * (S.e.w / 2 + o);
        for (const ds of [0, 0.5, -0.5, 1, -1]) { const px = qx + S.ux * ds, py = qy + S.uy * ds; if (ok(r2(px), r2(py), j, 2.5)) return [px, py]; }
      }
      return null;
    };
    const toKerb = (S, j, o = KERB_AT, along = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2]) => {
      for (const ds of along) { const px = S.cx + S.nx * (S.e.w / 2 + o) + S.ux * ds, py = S.cy + S.ny * (S.e.w / 2 + o) + S.uy * ds; if (ok(r2(px), r2(py), j, 2.5)) return [px, py]; }
      return null;
    };
    for (let j = 0; j + TREE_STRIDE - 1 < t.length; j += TREE_STRIDE) {
      if (!isTree(t, j)) continue;
      const x = t[j], y = t[j + 1];
      if (!looked(G, inPlanter, x, y)) continue;
      const S = streetAt(G, x, y);
      if (!S) continue;
      const name = nameOf(G, S.e), inBand = bandOf(S), h = hitAt(x, y, TREE_CLEAR);
      if (!inBand && !h) continue;
      let to = null, how = '';
      if (inBand) {
        // (A river street: the water behind the pavement, the trees lean to the bank.)
        const wet = G.terrain.inWater(S.cx + S.nx * (S.e.w / 2 + S.walk + 0.6), S.cy + S.ny * (S.e.w / 2 + S.walk + 0.6));
        if (wet && (to = toBack(S, j))) how = '人行道中间→靠河的后沿';
        else if ((to = toKerb(S, j))) how = '人行道中间→路缘带';
        else if ((to = toBack(S, j))) how = '人行道中间→后沿';
      } else {
        const what = h.label;
        if (h.rail) {
          // Behind the railing: its line's distance from the kerb and CLEAR more, if that's still the kerb strip.
          const R = streetAt(G, (h.seg[1] + h.seg[3]) / 2, (h.seg[2] + h.seg[4]) / 2, 0.3);
          const o = R ? R.o + RAIL_CLEAR : Infinity;
          if (o <= TREE_KERB && (to = toKerb(S, j, Math.max(o, S.o), [0, 0.5, -0.5, 1, -1]))) how = `碰${what}→栏杆后面`;
          else if ((to = toBack(S, j))) how = `碰${what}→栏杆后面的人行道后沿`;
        }
        if (!to) for (const ds of [0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2, 2.5, -2.5, 3, -3, 3.5, -3.5]) {
          const px = x + S.ux * ds, py = y + S.uy * ds;
          if (ok(r2(px), r2(py), j, 3)) { to = [px, py]; how = `碰${what}→顺路缘挪 ${ds} m`; break; }
        }
        if (!to && (to = toBack(S, j))) how = `碰${what}→后沿`;
      }
      if (to) { move(j, to[0], to[1], `树：${how.replace(/ -?[\d.]+ m$/, '').replace(/设施 \d+/, '设施')}`); log.push(`树 ${at(x, y)} ${name} 离路缘 ${S.o.toFixed(2)} m：${how}，到 ${at(t[j], t[j + 1])}`); }
      else { drop.add(j); tDel(j); tally(inBand ? '树：人行道中间放不下，去掉' : '树：碰设施挪不开，去掉'); log.push(`树 ${at(x, y)} ${name} 离路缘 ${S.o.toFixed(2)} m${h ? `，碰${h.label}` : ''}：挪不开，去掉`); }
    }
    const kept = [];
    for (let j = 0; j + TREE_STRIDE - 1 < t.length; j += TREE_STRIDE) if (!drop.has(j)) kept.push(...t.slice(j, j + TREE_STRIDE));
    W.trees = kept;
  }
  return { vehicles: W.vehicles, trees: W.trees, amenities: W.amenities, log, counts };
}
