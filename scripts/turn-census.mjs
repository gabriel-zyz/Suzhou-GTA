// 路口转弯普查（丙2，ISSUES V45 待办 ②）：全城每个路口的每个转法，照游戏自己的车道和转弯弧（traffic.ts 的
// entryAt、roomyEntry、curve，和 planNext 一样的取法）算出车走的线，量：
//   半径：线上最急的一处（三点定圆），汽车 < 4 m、< 1 m 各几个；
//   扫人行道：车身（汽车、公交，按 pose() 的前后轮取朝向）沿弧每 0.25 m 取四角和两侧中点、四分点，有一点在抬高的
//            人行道上就算（和游戏 main.ts 一样：人行道、绿化带的路缘、单车桩的台子）；
//   相交在后：两条车道线在停车线后才相交（弧取不成，用旧的三次曲线）；
//   短接头：同一个路口两个节点之间不到 SHORT m 的车路。
// 只量，不改。
//
//   node scripts/turn-census.mjs [--data=F] [--out=F.json]   打印合计，--out 写每个转法
//
// 半径和扫人行道都只看路口里那一段（停车线前 BACK m 到出口车道起点后 2 m）。
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const args = process.argv.slice(2);
const DATA = args.find((a) => a.startsWith('--data='))?.slice(7) ?? 'public/data/suzhou-mini.json';
const OUT = args.find((a) => a.startsWith('--out='))?.slice(6);
const SHORT = 5;
const MID = args.includes('--mid');
/** --at=x,y: also dump that junction (40 m round it) for a picture: the pavement raster, edges, each turn's path. */
const AT = args.find((a) => a.startsWith('--at='))?.slice(5).split(',').map(Number);
const OLD = process.argv.includes('--old');
const BACK = 12;

globalThis.location ??= { search: '', hash: '', href: 'http://localhost/', pathname: '/' };
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.navigator ??= { userAgent: 'node', language: 'zh-CN', languages: ['zh-CN'] };
const any = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : any()), apply: () => any(), construct: () => any(), set: () => true });
globalThis.document ??= any();
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};
globalThis.innerWidth ??= 1280; globalThis.innerHeight ??= 720; globalThis.devicePixelRatio ??= 1;
const log = console.log;
console.info = () => {};
console.log = () => {};
const vite = await createServer({ root: process.cwd(), server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
let res;
const dump = { paths: [], edges: [], pav: [], nodes: [] };
try {
  const { buildNodeWorld } = await vite.ssrLoadModule('/src/dev/nodeWorld.ts');
  const { VehicleType } = await vite.ssrLoadModule('/src/vehicles/models.ts');
  const { BUS } = await vite.ssrLoadModule('/src/vehicles/bus.ts');
  const { Move } = await vite.ssrLoadModule('/src/world/turnLanes.ts');
  const { RoadClass } = await vite.ssrLoadModule('/src/world/types.ts');
  const { Path } = await vite.ssrLoadModule('/src/world/roadGraph.ts');
  const g = buildNodeWorld(JSON.parse(readFileSync(DATA, 'utf8')));
  res = census(g, { VehicleType, BUS, Move, RoadClass, Path });
} finally {
  await vite.close();
}
const { rows, shorts } = res;
console.log = log;
const sum = (cls) => {
  const r = rows.filter((t) => t.cls === cls);
  const n = r.length, lt4 = r.filter((t) => t.R < 4).length, lt1 = r.filter((t) => t.R < 1).length, sweep = r.filter((t) => t.sweep).length, back = r.filter((t) => t.back).length;
  const lt75 = r.filter((t) => t.R < 7.5).length;
  const med = r.map((t) => t.R).sort((a, b) => a - b)[Math.floor(n / 2)];
  // A bus's sweeping turn it leaves for another way (busSkip) counts only where every way on from that leg is one.
  const allSkip = new Set(), anyOk = new Set();
  for (const t of r) (t.busSkip ? allSkip : anyOk).add(`${t.node}|${t.from}`);
  const sweepLeft = r.filter((t) => t.sweep && (!t.busSkip || !anyOk.has(`${t.node}|${t.from}`))).length;
  return { n, lt4, lt1, lt75, sweep, sweepLeft, back, med: +med?.toFixed(2) };
};
const out = { car: sum('car'), bus: sum('bus'), shorts: shorts.length };
console.log(JSON.stringify(out));
console.log('短接头（同一路口两节点间 <', SHORT, 'm 的车路）：', shorts.length);
for (const s of shorts) console.log(`  #${s.edge} ${s.len.toFixed(2)} m (${s.x},${s.y}) 路 ${s.road}`);
if (AT) writeFileSync('data/cache/bing2/at.json', JSON.stringify(dump));
if (OUT) writeFileSync(OUT, JSON.stringify({ summary: out, rows, shorts }, null, 0));

function census(g, { VehicleType, BUS, Move, RoadClass, Path }) {
  const { graph, traffic: T, pavements } = g;
  // What the game counts as kerb (main.ts setPavements): raised pavements, green belts' kerbs, bike docks' pads. nodeWorld
  // leaves the belts out; the turns are laid against all three in the game, and measured against them here.
  // What if the pavement corners were rounded to radius CORNER_R (env, m; 丙2b what-if): the pavement in the corner
  // between the two kerb lines' meeting point, the tangent points and the circle's middle, outside the circle, goes.
  const RC = +(process.env.CORNER_R ?? 0), cuts = [];
  if (RC > 0) for (const ring of pavements.corners) {
    const ka = [ring[0], ring[1]], kb = [ring[12], ring[13]], mid = [ring[6], ring[7]];
    const kc = [2 * mid[0] - (ka[0] + kb[0]) / 2, 2 * mid[1] - (ka[1] + kb[1]) / 2];
    // Directions along each kerb away from the corner: from kc on past ka (kb), else the curve's end tangent.
    const dir = (k, q) => { let x = k[0] - kc[0], y = k[1] - kc[1], l = Math.hypot(x, y); if (l < 0.05) { x = k[0] - q[0]; y = k[1] - q[1]; l = Math.hypot(x, y); } return [x / l, y / l]; };
    const ua = dir(ka, [ring[2], ring[3]]), ub = dir(kb, [ring[10], ring[11]]);
    const cos = ua[0] * ub[0] + ua[1] * ub[1], th = Math.acos(Math.max(-1, Math.min(1, cos)));
    if (th < 0.3 || th > Math.PI - 0.2) continue;
    const d = RC / Math.tan(th / 2), bis = [ua[0] + ub[0], ua[1] + ub[1]], bl = Math.hypot(...bis), h = RC / Math.sin(th / 2);
    const C = [kc[0] + (bis[0] / bl) * h, kc[1] + (bis[1] / bl) * h];
    const quad = [kc, [kc[0] + ua[0] * d, kc[1] + ua[1] * d], C, [kc[0] + ub[0] * d, kc[1] + ub[1] * d]];
    cuts.push({ quad, C, x0: Math.min(...quad.map((q) => q[0])), x1: Math.max(...quad.map((q) => q[0])), y0: Math.min(...quad.map((q) => q[1])), y1: Math.max(...quad.map((q) => q[1])) });
  }
  const inQuad = (x, y, q) => { let c = false; for (let i = 0, j = 3; i < 4; j = i++) if ((q[i][1] > y) !== (q[j][1] > y) && x < ((q[j][0] - q[i][0]) * (y - q[i][1])) / (q[j][1] - q[i][1]) + q[i][0]) c = !c; return c; };
  const rounded = (x, y) => cuts.some((c) => x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1 && inQuad(x, y, c.quad) && Math.hypot(x - c.C[0], y - c.C[1]) > RC);
  const kerbs = { contains: (x, y) => (pavements.contains(x, y) && !(RC > 0 && rounded(x, y))) || g.belts.contains(x, y) || g.pads.contains(x, y) };
  g.terrain.setPavements(kerbs, g.terrain.kerb);
  const CAR = VehicleType.Car, BUSV = VehicleType.Bus;
  const specs = { car: { cls: CAR, hw: 0.92, hl: 2.25, gap: 2.2 }, bus: { cls: BUSV, hw: BUS.hw, hl: BUS.hl, gap: 2.6 } };
  census.one = new Set(); census.used = null;
  const rows = [];
  const P = () => [0, 0, 0, 0];
  if (AT) {
    const [cx, cy] = AT, pav = [];
    for (let y = cy - 30; y <= cy + 30; y += 0.25) for (let x = cx - 30; x <= cx + 30; x += 0.25) if (kerbs.contains(x, y)) pav.push(+x.toFixed(2), +y.toFixed(2));
    dump.pav = pav;
    graph.forEachNear(cx, cy, 40, (e) => dump.edges.push({ id: e.id, w: e.w, pts: e.line.pts, k: e.k, oneway: e.oneway, a: e.a, b: e.b }));
    dump.nodes = graph.nodes.map((q, i) => ({ i, x: q.x, y: q.y })).filter((q) => Math.hypot(q.x - cx, q.y - cy) < 40);
  }
  // (丙5, R92: a way across a signalled crossroads' short inner edges is driven as one turn, traffic.ts acrossShape. Such a
  // way is counted once, from the leg coming in to the leg going out; a turn at an inner node of the crossroads (along an
  // edge inside it, in or out) only where some way through it is driven node by node, as the game does then. --nodes: the
  // count as before 丙5, every pair at every node.)
  const NODES = OLD || args.includes('--nodes');
  const sigOf = (q) => g.signals.intersectionAt(q);
  // (第二刀: a dual carriageway's middle gap, traffic.ts medianLink, counts as inside too; a way across it runs on
  // from its far end, every way on from there one turn, a U-turn back along the other half too.)
  const median = (l) => !OLD && !!T.medianLink && T.medianLink(l.edge) && graph.isJunction(graph.endNode(l));
  const innerLeg = (l) => { const s0 = sigOf(l.dir > 0 ? l.edge.a : l.edge.b); return (s0 >= 0 && s0 === sigOf(l.dir > 0 ? l.edge.b : l.edge.a)) || median(l); };
  const acrossWays = (leg, routes, sp) => {
    const out = [];
    for (const r of routes) {
      if (r.legs.length > 1) out.push(r);
      else if (median(r.legs[0])) for (const q of T.routesOf(sp.cls, sp.hw, r.legs[0], true)) if (q.legs.every((l) => !T.medianLink(l.edge))) out.push({ legs: [r.legs[0], ...q.legs], move: T.turns.moveOf(leg, q.legs[q.legs.length - 1]).move });
    }
    return out;
  };
  const key3 = (q, a, b) => `${q}|${a.edge.id * a.dir}|${b.edge.id * b.dir}`;
  for (const pass of NODES ? [2] : [1, 2]) {
  const used = census.used ??= new Set();
  for (let n = 0; n < graph.nodes.length; n++) {
    if (!graph.isJunction(n)) continue;
    const node = graph.nodes[n];
    for (const id of node.edges) {
      const e = graph.edges[id];
      if (e.a === e.b) continue;
      const dir = e.b === n ? 1 : -1;
      if (e.oneway && e.oneway !== dir) continue;
      const leg = { edge: e, dir };
      for (const [name, sp] of Object.entries(specs)) {
        if (!T.canDrive(sp.cls, e, sp.hw)) continue;
        const routes = T.routesOf(sp.cls, sp.hw, leg, true);
        const agent = { cls: sp.cls, type: sp.cls, spec: { hw: sp.hw, hl: sp.hl } };
        const lanes = T.laneSet(agent, e);
        const ap = T.keepsLanes(agent) ? T.turns.approach(leg) : null;
        const seen = new Set();
        for (const r of pass === 1 && !NODES ? acrossWays(leg, routes, sp) : routes) {
          const one = !NODES && r.legs.length > 1 && !innerLeg(leg);
          if (pass === 1 && !one) continue;
          const out = r.legs[0], fin = r.legs[r.legs.length - 1];
          let ok = [];
          if (ap && ap.offsets.length === lanes.length) ap.masks.forEach((m, i) => m & r.move && ok.push(i));
          if (!ok.length) ok = lanes.map((_, i) => i);
          // The lane a car turning that way is in: the kerb one for a right, the left one for a left, else the kerb one.
          const i = r.move & Move.Right ? ok[ok.length - 1] : r.move & (Move.Left | Move.U) ? ok[0] : ok[ok.length - 1];
          const last = { leg, offset: lanes[i], exit: lanes[i], c0: 0, c1: 0, from: 0, limit: 10, d0: 0, d1: 0, d2: 0, junction: -1, curve: [], curveSpeed: 0 };
          const laneOut = (to) => { const outLanes = T.laneSet(agent, to.edge); return outLanes[r.move & (Move.Left | Move.U) ? 0 : r.move & Move.Right ? outLanes.length - 1 : sp.cls === BUSV ? outLanes.length - 1 - Math.min(outLanes.length - 1, lanes.length - 1 - i) : Math.min(i, outLanes.length - 1)]; };
          const room = wayRoom(leg, dir, e, n, last);
          if (pass === 1) {
            // The way across as one turn, or else each of its turns at the nodes inside counted.
            const got = T.acrossShape({ ...sp }, sp.cls, last, r, laneOut(fin), room);
            const k = `${n}|${e.id * dir}|${fin.edge.id * fin.dir}|${name}`;
            if (got) { census.one.add(k); measure(name, sp, n, leg, e, dir, fin, last, got.plan, got.plan.from, { pts: got.pts, arcFrom: got.back }, r.move, room, true); }
            else { let a = leg, q = n; for (const b of r.legs) { used.add(`${key3(q, a, b)}|${name}`); a = b; q = graph.endNode(b); } }
            continue;
          }
          if (one && census.one.has(`${n}|${e.id * dir}|${fin.edge.id * fin.dir}|${name}`)) continue;
          if (!NODES && (innerLeg(leg) || innerLeg(out)) && !used.has(`${key3(n, leg, out)}|${name}`)) continue;
          const k = out.edge.id * 2 + (out.dir > 0 ? 1 : 0);
          if (seen.has(k)) continue;
          seen.add(k);
          const plan = { leg: out, offset: laneOut(out), exit: laneOut(out), c0: 0, c1: 0, from: 0, limit: 10, d0: 0, d1: 0, d2: 0, junction: -1, curve: [], curveSpeed: 0 };
          plan.from = T.entryAt(last, plan);
          const entry = plan.from;
          plan.from = T.roomyEntry(last, plan);
          const shape = !OLD && T.turnShape ? T.turnShape(sp.spec ?? sp, sp.cls, last, plan, entry, room) : null;
          if (shape) plan.from = shape.from;
          const curve = shape ? { pts: shape.pts, arcFrom: shape.back } : T.curve(last, plan, false, true);
          measure(name, sp, n, leg, e, dir, out, last, plan, plan.from, curve, null, room, !!shape);
        }
      }
    }
  }
  }

  /** Its way in as the game lays it: this leg's lane from the start node's cut (or on from the leg before, over a node where nothing else meets), to the stop line; how far back that runs straight (backRoom). */
  function wayRoom(leg, dir, e, n, last) {
          const way = new Path(), s0n = dir > 0 ? e.a : e.b, stopA = e.line.length - graph.cut(n, e.line.length);
          const others = graph.nodes[s0n].edges.filter((id) => id !== e.id && graph.edges[id].k <= RoadClass.Pedestrian);
          if (!graph.isJunction(s0n) && others.length === 1) {
            const pe = graph.edges[others[0]], pl = { edge: pe, dir: pe.b === s0n ? 1 : -1 }, Lp = pe.line.length;
            for (let s = Math.max(0, Lp - 15); s < Lp; s += 1) { const q = graph.point(pl, s, last.exit, P()); way.push(q[0], q[1]); }
          }
          for (let s = graph.isJunction(s0n) ? graph.cut(s0n, e.line.length) : 0; s < stopA; s += 1) { const q = graph.point(leg, s, last.exit, P()); way.push(q[0], q[1]); }
          { const q = graph.point(leg, stopA, last.exit, P()); way.push(q[0], q[1]); }
          return T.backRoom ? T.backRoom(way, way.length, -Infinity) : 0;
  }

  /** One turn's row: from `leg`'s stop line at n along `curve` into `out` (from `from` on it). `move`: the way's (one turn across). */
  function measure(name, sp, n, leg, e, dir, out, last, plan, from, curve, move, room, shaped) {
          const node = graph.nodes[n];
          const hop = move ?? T.turns.moveOf(leg, out).move;
          const LA = e.line.length, LB = out.edge.line.length, outStart = graph.endNode({ edge: out.edge, dir: -out.dir });
          const p0 = graph.point(leg, LA - graph.cut(n, LA), last.exit, P());
          const p2 = graph.point(out, from > 0 ? from : graph.cut(outStart, LB), plan.offset, P());
          const back = meet(p0, p2) === null && hop !== Move.Straight;
          // The path the body follows: BACK m of its lane, the curve, on along the next lane.
          const path = [];
          const s0 = curve.arcFrom ?? 0;
          for (let s = BACK; s > 0.01; s -= 0.5) { const q = graph.point(leg, LA - graph.cut(n, LA) - s - s0, last.exit, P()); path.push(q[0], q[1]); }
          const pts = curve.pts ?? curve;
          for (let j = 0; j < pts.length; j += 2) path.push(pts[j], pts[j + 1]);
          for (let s = 0.5; s <= BACK; s += 0.5) { const q = graph.point(out, (from > 0 ? from : graph.cut(outStart, LB)) + s, plan.offset, P()); path.push(q[0], q[1]); }
          const R = radiusOf(pts);
          // (A bus takes another way than this if it can: traffic.ts planNext, busArcClear, R90.)
          const busSkip = name === 'bus' && !shaped && !OLD && T.busArcClear ? !T.busArcClear(sp.spec ?? sp, last, plan, pts) : false;
          const sweepAt = sweep(path, sp, BACK, kerbs);
          if (AT && Math.hypot(node.x - AT[0], node.y - AT[1]) < 25) dump.paths.push({ cls: name, node: n, move: hop, R, path, sweep: sweepAt, from: e.id * dir, to: out.edge.id * out.dir });
          const s0n = dir > 0 ? e.a : e.b;
          rows.push({ cls: name, node: n, x: +node.x.toFixed(1), y: +node.y.toFixed(1), from: e.id * dir, to: out.edge.id * out.dir, move: hop, R: Math.min(R, 99), back, sweep: sweepAt, across: move !== null, LA: +LA.toFixed(1), LB: +LB.toFixed(1), cA: +graph.cut(n, LA).toFixed(1), cB: +graph.cut(outStart, LB).toFixed(1), cBf: +graph.cut(graph.endNode(out), LB).toFixed(1), shaped, jA: graph.isJunction(s0n), jB: graph.isJunction(graph.endNode(out)), cAs: graph.isJunction(s0n) ? +graph.cut(s0n, LA).toFixed(1) : 0, wA: e.w, wB: out.edge.w, sA: e.s, sB: out.edge.s, kA: e.k, kB: out.edge.k, busSkip, toStops: T.stopsOn?.get(out.edge.id * 2 + (out.dir > 0 ? 1 : 0))?.length ?? 0 });
  }
  // Short links: an edge for cars between two junction nodes, shorter than SHORT.
  const shorts = [];
  for (const e of graph.edges) {
    if (e.k > 1 || e.a === e.b || e.line.length >= SHORT || !graph.isJunction(e.a) || !graph.isJunction(e.b)) continue;
    if (!T.canDrive(VehicleType.Car, e, 0.92)) continue;
    const a = graph.nodes[e.a];
    shorts.push({ edge: e.id, len: e.line.length, x: +a.x.toFixed(1), y: +a.y.toFixed(1), road: e.road, a: e.a, b: e.b });
  }
  return { rows, shorts };
}

function meet(p0, p2) {
  const den = p0[2] * p2[3] - p0[3] * p2[2];
  const th = Math.abs(Math.atan2(den, p0[2] * p2[2] + p0[3] * p2[3]));
  if (th < 0.15 || th > 2.6) return null;
  const dx = p2[0] - p0[0], dy = p2[1] - p0[1];
  const a = (dx * p2[3] - dy * p2[2]) / den, b = (dy * p0[2] - dx * p0[3]) / den;
  if (a < 0.3 || b < 0.3) return null;
  return [a, b];
}

function radiusOf(pts) {
  let r = Infinity;
  for (let i = 2; i + 3 < pts.length; i += 2) {
    const ax = pts[i - 2], ay = pts[i - 1], bx = pts[i], by = pts[i + 1], cx = pts[i + 2], cy = pts[i + 3];
    const cr = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    if (cr < 1e-6) continue;
    r = Math.min(r, (Math.hypot(bx - ax, by - ay) * Math.hypot(cx - bx, cy - by) * Math.hypot(cx - ax, cy - ay)) / (2 * cr));
  }
  return r;
}

/** The body along the path (pose(): centre on it, nose from 0.6 hl behind to 0.6 hl ahead), through the turn part only. */
function sweep(path, sp, back, pav) {
  const cum = [0];
  for (let i = 2; i < path.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(path[i] - path[i - 2], path[i + 1] - path[i - 1]));
  const L = cum[cum.length - 1];
  const at = (d) => {
    d = Math.max(0, Math.min(L, d));
    let i = 0;
    while (i < cum.length - 2 && cum[i + 1] < d) i++;
    const f = (d - cum[i]) / ((cum[i + 1] - cum[i]) || 1);
    return [path[i * 2] + (path[i * 2 + 2] - path[i * 2]) * f, path[i * 2 + 1] + (path[i * 2 + 3] - path[i * 2 + 1]) * f];
  };
  const wb = sp.hl * 0.6;
  // From 2 m before the curve to 2 m into the next lane (the straight lanes' own sweep is the lane's business).
  const d0 = back - 2, d1 = L - back + 2;
  for (let d = d0; d <= d1; d += 0.25) {
    const b = at(d - wb), f = at(d + wb), c = MID && sp.cls === 2 ? [(b[0] + f[0]) / 2, (b[1] + f[1]) / 2] : at(d);
    let fx = f[0] - b[0], fy = f[1] - b[1];
    const l = Math.hypot(fx, fy) || 1;
    fx /= l; fy /= l;
    const rx = fy, ry = -fx;
    for (const u of [-1, -0.5, 0, 0.5, 1]) for (const v of [-1, 1]) {
      const x = c[0] + fx * u * sp.hl + rx * v * sp.hw, y = c[1] + fy * u * sp.hl + ry * v * sp.hw;
      if (pav.contains(x, y)) return [+x.toFixed(1), +y.toFixed(1), u, v];
    }
  }
  return null;
}
