// The water off the streets (修C, ISSUES R95; sample look 1 s022: on 临顿路 #2446 a stone railing ran across the pavement
// and a man stood in the carriageway sunk to his head, swimming in a 0.6 × 8 m ditch). Two things the warp leaves:
//   · stubs of canals: OSM's last metre or two of a waterway before it goes under a culvert (tunnel=culvert is left out
//     by build-world), a line shorter than it is wide, drawn as a w-wide strip across whatever it lies on (23 lines);
//   · the water's edge reaching onto a pavement or a carriageway by a metre or two where the warp drew the street and the
//     river a little nearer than they are; the bank's wall and railing then run across the pavement.
// The street comes first: the stubs go, and each point of the water's edge (a pond's, a river's, the moat's; a canal
// line's ribbon) standing on a street's ground is moved straight out from that street's line to clear its pavement (or
// its drawn asphalt) by CLEAR. Not under or beside a bridge (bridgeZone): there the water runs on under the deck as it
// should, and a pavement beside a deck over the water is the deck's business, not the water's.
//
//   streetWater(g, opts)   where a pavement or a carriageway stands in the water, on the game's geometry (nodeWorld `g`),
//                          clustered; invariants.mjs check 3 counts them (路面在水里).
//   waterOffStreets(world) build-mini's pass (finishMap, before kerbBand: its trees and cars then stand on the street the
//                          water left), in a child Node with Vite as kerbBand.
//   node scripts/lib/waterOffStreets.mjs <in.json> <out.json>
//
// WATER_OFF=0 leaves the pass out.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { asphaltHalf, narrowLane } from '../../src/world/surfaceLevels.ts';

/** The water's edge put this far out past a street's pavement (or drawn asphalt). */
export const CLEAR = 0.3;
/** A carriageway's edge this wide doesn't count (lib/parkedCar.mjs SEAM). */
const SEAM = 0.3;
/** Beside a deck: its half width and this much (the widest pavement, 3.4, and a hand). */
const DECK_SIDE = 3.9;
/** Sampling of the streets for streetWater (m). */
const STEP = 0.5;
/** The water's edge cut into pieces this long near the streets before its points are moved. */
const DENSE = 0.5;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const lineLength = (p) => { let L = 0; for (let j = 2; j < p.length; j += 2) L += Math.hypot(p[j] - p[j - 2], p[j + 1] - p[j - 1]); return L; };
/** A canal line shorter than it is wide: a stub, not a canal. */
export const isStub = (l) => lineLength(l.p) < l.w;

/** (x, y) under a deck or beside it within DECK_SIDE of its edge, along its length. */
export function bridgeZone(terrain) {
  const C = 16, grid = new Map();
  terrain.decks.forEach((d, i) => {
    const p = d.line.pts, R = d.hw + DECK_SIDE;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let j = 0; j < p.length; j += 2) { x0 = Math.min(x0, p[j]); x1 = Math.max(x1, p[j]); y0 = Math.min(y0, p[j + 1]); y1 = Math.max(y1, p[j + 1]); }
    for (let gx = Math.floor((x0 - R) / C); gx <= Math.floor((x1 + R) / C); gx++) for (let gy = Math.floor((y0 - R) / C); gy <= Math.floor((y1 + R) / C); gy++) { const k = gx + ',' + gy; (grid.get(k) ?? grid.set(k, []).get(k)).push(i); }
  });
  return (x, y) => (grid.get(Math.floor(x / C) + ',' + Math.floor(y / C)) ?? []).some((i) => {
    const d = terrain.decks[i], p = d.line.pts, n = p.length / 2;
    for (let j = 0; j + 3 < p.length; j += 2) {
      const ax = p[j], ay = p[j + 1], dx = p[j + 2] - ax, dy = p[j + 3] - ay, L2 = dx * dx + dy * dy || 1e-9;
      let u = ((x - ax) * dx + (y - ay) * dy) / L2;
      // (Along its length: the first and last pieces don't run on past the deck's ends.)
      if ((j === 0 && u < 0) || (j === 2 * n - 4 && u > 1)) continue;
      u = Math.max(0, Math.min(1, u));
      if (Math.hypot(x - ax - dx * u, y - ay - dy * u) <= d.hw + DECK_SIDE) return true;
    }
    return false;
  });
}

/**
 * Where a street's ground stands in the water, not on or beside a deck: { x, y, kind 人行道|车行道, e } per point on a
 * STEP grid along and across each street (its carriageway more than SEAM in from the edge, its pavement), clustered
 * within 12 m into { x, y, kind, n, road }. `wet` overrides the water test (the self-test's made-up pond); `walkWidth`
 * is pavements.ts's.
 */
export function streetWater(g, { wet, walkWidth } = {}) {
  const { graph, terrain, pavements } = g;
  const zone = bridgeZone(terrain);
  const inWater = wet ?? ((x, y) => terrain.inWater(x, y));
  const walkOf = walkWidth ?? g.walkWidth;
  const pts = new Map(), pt = [0, 0, 0, 0];
  for (const e of graph.edges) {
    if (e.elevated || e.a === e.b || e.k > 3) continue;
    const half = e.w / 2, reach = half + (walkOf ? walkOf(e) : 3.4);
    for (let s = 0; s <= e.line.length; s += STEP) {
      graph.point({ edge: e, dir: 1 }, s, 0, pt);
      const [cx, cy, ux, uy] = pt;
      for (let o = -reach; o <= reach + 1e-6; o += STEP) {
        const x = cx - uy * o, y = cy + ux * o;
        if (!inWater(x, y) || terrain.deckAt(x, y) || zone(x, y)) continue;
        const car = Math.abs(o) < half - SEAM, pav = !car && pavements.contains(x, y);
        if (!car && !pav) continue;
        const k = `${Math.round(x / STEP)},${Math.round(y / STEP)}`;
        if (!pts.has(k) || car) pts.set(k, { x, y, kind: car ? '车行道' : '人行道', road: e.road });
      }
    }
  }
  // In the order of position, not of the roads (a road dropped or added elsewhere renumbers the rest, B223).
  const cl = [];
  for (const p of [...pts.values()].sort((a, b) => a.x - b.x || a.y - b.y)) { const c = cl.find((c) => c.kind === p.kind && Math.hypot(c.x - p.x, c.y - p.y) < 12); if (c) c.n++; else cl.push({ ...p, n: 1 }); }
  return cl;
}

/** build-mini: runs the pass on `world` (in a child Node with Vite) and puts its edits in. */
export function waterOffStreets(world) {
  if (process.env.WATER_OFF === '0') return { log: ['WATER_OFF=0：没跑'], counts: {} };
  const dir = join(ROOT, 'data', 'cache', 'waterOff');
  mkdirSync(dir, { recursive: true });
  const inF = join(dir, 'in.json'), outF = join(dir, 'out.json');
  writeFileSync(inF, JSON.stringify(world));
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), inF, outF], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, env: process.env });
  if (r.status !== 0) throw new Error(`waterOffStreets 没跑完：${(r.stderr || r.stdout).slice(-1200)}`);
  const res = JSON.parse(readFileSync(outF, 'utf8'));
  world.water = res.water;
  rmSync(inF, { force: true });
  return { log: res.log, counts: res.counts };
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
    const { walkWidth } = await vite.ssrLoadModule('/src/world/pavements.ts');
    const { ribbonEdges } = await vite.ssrLoadModule('/src/world/meshBuilder.ts');
    return edit(W, buildNodeWorld, walkWidth, ribbonEdges);
  } finally {
    await vite.close();
    console.info = quiet; console.log = quietLog;
  }
}

/** Do segments ab and cd cross (properly)? */
const crosses = (ax, ay, bx, by, cx, cy, dx, dy) => {
  const o = (px, py, qx, qy, rx, ry) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return o(ax, ay, bx, by, cx, cy) * o(ax, ay, bx, by, dx, dy) < 0 && o(cx, cy, dx, dy, ax, ay) * o(cx, cy, dx, dy, bx, by) < 0;
};
/** Does a closed ring (flat) cross itself? */
function selfCrosses(P, all = false) {
  const found = [];
  const n = P.length / 2, C = 8, grid = new Map();
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, x0 = Math.min(P[2 * i], P[2 * j]), x1 = Math.max(P[2 * i], P[2 * j]), y0 = Math.min(P[2 * i + 1], P[2 * j + 1]), y1 = Math.max(P[2 * i + 1], P[2 * j + 1]);
    for (let gx = Math.floor(x0 / C); gx <= Math.floor(x1 / C); gx++) for (let gy = Math.floor(y0 / C); gy <= Math.floor(y1 / C); gy++) { const k = gx + ',' + gy; (grid.get(k) ?? grid.set(k, []).get(k)).push(i); }
  }
  for (const list of grid.values()) for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
    const i = list[a], k = list[b];
    if (Math.abs(i - k) <= 1 || Math.abs(i - k) === n - 1) continue;
    const j = (i + 1) % n, l = (k + 1) % n;
    if (crosses(P[2 * i], P[2 * i + 1], P[2 * j], P[2 * j + 1], P[2 * k], P[2 * k + 1], P[2 * l], P[2 * l + 1])) { if (!all) return [P[2 * i], P[2 * i + 1]]; if (!found.some((f) => f[2] === i && f[3] === k)) found.push([P[2 * i], P[2 * i + 1], i, k]); }
  }
  return all ? found : null;
}

function edit(W, buildNodeWorld, walkWidth, ribbonEdges) {
  const log = [], counts = {};
  const tally = (k, n = 1) => { counts[k] = (counts[k] ?? 0) + n; };
  const r1 = (v) => Math.round(v * 10) / 10, at = (x, y) => `(${x.toFixed(1)},${y.toFixed(1)})`;
  const build = () => { const g = buildNodeWorld(JSON.parse(JSON.stringify(W))); g.walkWidth = walkWidth; return g; };

  // ---------- the stubs ----------
  const lines = [];
  for (const l of W.water.lines) {
    if (!isStub(l)) { lines.push(l); continue; }
    const n = l.p.length;
    tally('短水线：去掉');
    log.push(`短水线 宽 ${l.w} m 长 ${lineLength(l.p).toFixed(2)} m ${at((l.p[0] + l.p[n - 2]) / 2, (l.p[1] + l.p[n - 1]) / 2)}：去掉`);
  }
  W.water = { ...W.water, lines };

  const before = streetWater(build());
  tally('压路的水（去掉短水线后、挪之前，处）', before.length);

  // ---------- the water's edge off the streets, a few rounds (the pavements come back where the water leaves) ----------
  for (let round = 1; round <= 3; round++) {
    const g = build(), { graph, terrain, pavements, world } = g;
    const zone = bridgeZone(terrain);
    const groundOf = (e) => { const r = world.roads[e.road]; return Math.max(e.w / 2 + walkWidth(e), r && narrowLane(r) ? asphaltHalf(r) : e.w / 2); };
    const ok = (e) => !e.elevated && e.a !== e.b && e.k <= 3;
    /** The street whose ground (x, y) is deepest in, and how far out it must go; null if on none (or on/by a deck). */
    const onStreet = (x, y) => {
      if (terrain.deckAt(x, y) || zone(x, y)) return null;
      let best = null;
      graph.forEachNear(x, y, 14, (e, s, d) => { if (!ok(e)) return; const D = groundOf(e); if (d < D && (!best || D - d > best.over)) best = { e, s, d, D, over: D - d }; });
      if (best) return best;
      if (!pavements.contains(x, y)) return null;
      // (A pavement's corner piece: out from the nearest street.)
      graph.forEachNear(x, y, 14, (e, s, d) => { if (ok(e) && (!best || d < best.d)) best = { e, s, d, D: d + 0.5, over: 0.5 }; });
      return best;
    };
    const pt = [0, 0, 0, 0];
    /** The way out for (x, y): the vector to add, or null when there is no clear spot within 4 m. */
    const wayOut = (x, y) => {
      let px = x, py = y;
      for (let k = 0; k < 6; k++) {
        const h = onStreet(px, py);
        if (!h) return [px - x, py - y];
        graph.point({ edge: h.e, dir: 1 }, h.s, 0, pt);
        // (The foot on the street's line: its point at s, and the side (x, y) is on.)
        const side = Math.sign((px - pt[0]) * -pt[3] + (py - pt[1]) * pt[2]) || 1, nx = -pt[3] * side, ny = pt[2] * side;
        const o = (px - pt[0]) * nx + (py - pt[1]) * ny;
        const go = h.D + CLEAR - o + (k ? 0.5 : 0);
        px += nx * go; py += ny * go;
        if (Math.hypot(px - x, py - y) > 4) return null;
      }
      return null;
    };
    const near = (x, y, r) => { let hit = false; graph.forEachNear(x, y, r, (e) => { if (!hit && ok(e)) hit = true; }); return hit; };
    let moved = 0, stuck = 0;
    const stuckAt = [], crossAt = new Set();
    // Rings: the polygons' outlines and their holes.
    const doRing = (P) => {
      const out = [], added = [], hit = [];
      const n = P.length / 2;
      for (let i = 0; i < n; i++) {
        const ax = P[2 * i], ay = P[2 * i + 1], j = (i + 1) % n, bx = P[2 * j], by = P[2 * j + 1], L = Math.hypot(bx - ax, by - ay);
        out.push(ax, ay); added.push(false);
        if (!near((ax + bx) / 2, (ay + by) / 2, L / 2 + 16)) continue;
        const m = Math.ceil(L / DENSE);
        for (let k = 1; k < m; k++) { out.push(ax + ((bx - ax) * k) / m, ay + ((by - ay) * k) / m); added.push(true); }
      }
      const N = out.length / 2, orig = out.slice();
      let any = false;
      for (let i = 0; i < N; i++) {
        hit[i] = false;
        if (!onStreet(out[2 * i], out[2 * i + 1])) continue;
        const v = wayOut(out[2 * i], out[2 * i + 1]);
        if (!v) { stuck++; stuckAt.push(at(out[2 * i], out[2 * i + 1])); continue; }
        out[2 * i] += v[0]; out[2 * i + 1] += v[1];
        hit[i] = any = true;
      }
      if (!any) return P;
      // Back to the outline's own points, the moved ones and their neighbours. Where that crosses itself (a canal's end
      // at a street, slanting: its banks' last points pushed out past the other bank), those points are left out instead:
      // the outline runs straight from the last point off the street to the next (a canal's end cut along the street);
      // where that still crosses, they stay where they were.
      const drop = new Array(N).fill(false);
      const keepOf = () => { const k = []; for (let i = 0; i < N; i++) if (!drop[i] && (!added[i] || hit[i] || hit[(i + 1) % N] || hit[(i + N - 1) % N] || drop[(i + 1) % N] || drop[(i + N - 1) % N])) k.push(r1(out[2 * i]), r1(out[2 * i + 1])); return k; };
      let keep = keepOf();
      for (let t = 0, R = 4; t < 60; t++) {
        const x = selfCrosses(keep);
        if (!x) break;
        let back = 0;
        for (let i = 0; i < N; i++) {
          if (Math.hypot(orig[2 * i] - x[0], orig[2 * i + 1] - x[1]) >= R) continue;
          if (hit[i]) { hit[i] = false; drop[i] = true; out[2 * i] = orig[2 * i]; out[2 * i + 1] = orig[2 * i + 1]; back++; }
          else if (drop[i] && t > 20) { drop[i] = false; back++; }
        }
        if (!back) R *= 2;
        if (R > 64 || t === 59) { tally('水面挪了会自交，整圈不挪'); log.push(`水面一圈挪了会自交 ${at(...x)}，这一圈不挪`); return P; }
        if (back) crossAt.add(at(...x));
        keep = keepOf();
      }
      const nd = drop.filter(Boolean).length;
      if (nd) tally('水面自交处改成截掉的点', nd);
      const m = hit.filter(Boolean).length;
      if (!m && !nd) return P;
      moved += m;
      return keep;
    };
    W.water.polys = W.water.polys.map((w) => {
      const p = doRing(w.p), hl = w.hl?.map((h) => doRing(h));
      return p === w.p && (!hl || hl.every((h, k) => h === w.hl[k])) ? w : { ...w, p, ...(hl ? { hl } : {}) };
    });
    // Lines (the canals boats run on, boats.ts): the middle moved so the ribbon's edge clears the street. Kept only where
    // that helps and harms next to nothing: at most half the ribbon's points on a street left, at most 3 on a street the
    // old one wasn't on, and
    // the ribbon's outline not crossing itself (a kinked middle's ribbon folds over, and the fold winds the other way:
    // the pond under it goes dry; 北环西路 (-1239,1004) on the first try).
    const ribbonRing = (P, w) => { const { left, right } = ribbonEdges(P, w), r = left.slice(); for (let i = right.length - 2; i >= 0; i -= 2) r.push(right[i], right[i + 1]); return r; };
    const dense = (P) => { const o = []; for (let i = 0; i + 3 < P.length; i += 2) { const L = Math.hypot(P[i + 2] - P[i], P[i + 3] - P[i + 1]), m = Math.max(1, Math.ceil(L / 0.5)); for (let k = 0; k < m; k++) o.push(P[i] + ((P[i + 2] - P[i]) * k) / m, P[i + 1] + ((P[i + 3] - P[i + 1]) * k) / m); } o.push(P[P.length - 2], P[P.length - 1]); return o; };
    const ribbonHits = (P, w) => {
      const hits = new Set(), { left, right } = ribbonEdges(dense(P), w);
      for (let i = 0; i + 1 < left.length; i += 2) {
        const n = Math.max(1, Math.ceil(Math.hypot(right[i] - left[i], right[i + 1] - left[i + 1]) / 0.5));
        for (let k = 0; k <= n; k++) { const x = left[i] + ((right[i] - left[i]) * k) / n, y = left[i + 1] + ((right[i + 1] - left[i + 1]) * k) / n; if (onStreet(x, y)) hits.add(`${Math.round(x)},${Math.round(y)}`); }
      }
      return hits;
    };
    W.water.lines = W.water.lines.map((l) => {
      const P = l.p, out = [], added = [];
      for (let i = 0; i + 1 < P.length / 2; i++) {
        const ax = P[2 * i], ay = P[2 * i + 1], bx = P[2 * i + 2], by = P[2 * i + 3], L = Math.hypot(bx - ax, by - ay);
        out.push(ax, ay); added.push(false);
        if (!near((ax + bx) / 2, (ay + by) / 2, L / 2 + l.w / 2 + 16)) continue;
        // (None within w/2 of the line's own points: at a bend the ribbon's inner edge would fold over short pieces.)
        const e0 = Math.min(L / 2, l.w / 2 + 0.5), m = Math.ceil((L - 2 * e0) / 2);
        for (let k = 0; k <= m && L - 2 * e0 > 0.5; k++) { const d = e0 + ((L - 2 * e0) * k) / m; out.push(ax + ((bx - ax) * d) / L, ay + ((by - ay) * d) / L); added.push(true); }
      }
      out.push(P[P.length - 2], P[P.length - 1]); added.push(false);
      const N = out.length / 2, hit = new Array(N).fill(false), push = new Array(N).fill(0), nrm = [];
      let any = false;
      for (let i = 0; i < N; i++) {
        const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1), tx = out[2 * b] - out[2 * a], ty = out[2 * b + 1] - out[2 * a + 1], tl = Math.hypot(tx, ty) || 1, nx = -ty / tl, ny = tx / tl;
        nrm.push([nx, ny]);
        let best = 0, ok = true;
        for (const f of [-1, -0.5, 0, 0.5, 1]) {
          const x = out[2 * i] + nx * (l.w / 2) * f, y = out[2 * i + 1] + ny * (l.w / 2) * f;
          if (!onStreet(x, y)) continue;
          const v = wayOut(x, y);
          if (!v) { ok = false; break; }
          // (Along the ribbon's normal: the line moves sideways only.)
          const q = v[0] * nx + v[1] * ny;
          if (Math.abs(q) > Math.abs(best)) best = q;
        }
        if (ok && best) { push[i] = best; any = true; }
      }
      // Ramped in and out over RAMP points either side (2 m apart, 24 m): a smooth bend, not a kink the ribbon folds at.
      const RAMP = 12, sm = new Array(N).fill(0);
      for (let i = 0; i < N; i++) for (let j = Math.max(0, i - RAMP); j <= Math.min(N - 1, i + RAMP); j++) {
        const q = push[j] * (1 - Math.abs(i - j) / (RAMP + 1));
        if (Math.abs(q) > Math.abs(sm[i])) sm[i] = q;
      }
      for (let i = 0; i < N; i++) if (sm[i]) { out[2 * i] += nrm[i][0] * sm[i]; out[2 * i + 1] += nrm[i][1] * sm[i]; hit[i] = true; }
      if (!any) return l;
      const keep = [];
      for (let i = 0; i < N; i++) if (!added[i] || hit[i] || hit[Math.min(N - 1, i + 1)] || hit[Math.max(0, i - 1)]) keep.push(r1(out[2 * i]), r1(out[2 * i + 1]));
      const was = ribbonHits(P, l.w), now = ribbonHits(keep, l.w);
      const fresh = [...now].filter((k) => !was.has(k)).length, f0 = selfCrosses(ribbonRing(P, l.w), true), f1 = selfCrosses(ribbonRing(keep, l.w), true), folds = f1.length > f0.length ? f1.find((a) => !f0.some((b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 3)) ?? f1[0] : null;
      if (now.size > was.size / 2 || fresh > 3 || folds) { tally('水线挪了中线不更好，没挪（条）'); log.push(`水线 宽 ${l.w} m ${at(P[0], P[1])} 挪中线：路上 ${was.size} → ${now.size} 格${fresh ? `，新压 ${fresh} 格` : ''}${folds ? `，带子自交 ${at(...folds)}` : ''}，不挪`); return l; }
      tally('水线挪了中线（条）');
      log.push(`水线 宽 ${l.w} m ${at(P[0], P[1])} 挪中线：路上 ${was.size} → ${now.size} 格`);
      moved += hit.filter(Boolean).length;
      return { ...l, p: keep };
    });
    tally(`第 ${round} 轮挪的水边点`, moved);
    if (stuck) { tally(`第 ${round} 轮挪不开的水边点`, stuck); log.push(`第 ${round} 轮挪不开（4 m 内没有不在路上的地方）：${stuckAt.slice(0, 20).join(' ')}`); }
    if (crossAt.size) log.push(`第 ${round} 轮自交退回处：${[...crossAt].slice(0, 30).join(' ')}`);
    if (!moved) break;
  }
  const g = build();
  const after = streetWater(g);
  tally('压路的水（挪之后，处）', after.length);
  for (const c of after) log.push(`还压着路：${c.kind} ${at(c.x, c.y)} ${c.n} 格 ${g.world.roads[c.road]?.n >= 0 ? g.world.names[g.world.roads[c.road].n] : `无名${c.road}`}`);
  return { water: W.water, log, counts };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [inF, outF] = process.argv.slice(2);
  writeFileSync(outF, JSON.stringify(await run(JSON.parse(readFileSync(inF, 'utf8')))));
}
