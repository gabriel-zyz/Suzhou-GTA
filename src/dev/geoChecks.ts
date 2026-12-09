// The town's geometry checks (docs/sweep-plan.md 第 2 步): only coordinates, no renderer and no physics, so they run in
// Node on the game's own geometry (src/dev/nodeWorld.ts, scripts/invariants.mjs) in seconds, the moment build-mini has
// written the map, instead of in the headless browser at the end. Moved from checks.ts as they were (each one reports
// the same places as it did there, 11-08).
import { BAND_OUT, LANTERN_HEAD, ballShutRoads, beijuBalls, beijuCladding, beijuTowers, TOWER_CLEAR, TOWER_R } from '../world/beiju';
import { cornerHorns, cornerRoofs, eastLanternSpots, eastTallHeads, taijianSignSpots } from '../world/taijian';
import { CivicLook, FIND_STRIDE, RoadClass, RoadStandard, isPaved, TREE_STRIDE, BUS_STOP_STRIDE, type WorldData } from '../world/types';
import { archwayColliders, gongxiangGateCount, gongxiangPieces } from '../world/archways';
import { YY, kerbStrip, longSegments, yiyuanPlan, yiyuanRings, yiyuanTrim, yiyuanWindows } from '../world/yiyuan';
import { churchFront, galleryRuns, GALLERY, porchRing, northCurls, isNorthRow, isChurchShop, gongxiangMouth, mouthPanel, oneWaySignAt, sideWindows, ONE_WAY_SIGN, type GalleryRun as GalleryRunT } from '../world/gongxiang';
import { guideTexts } from '../world/guideTexts';
import { Amenity, GUIDE_CELLS } from '../world/amenities';
import { walkWidth } from '../world/pavements';
import { FindKind } from '../world/streetFinds';
import { APRON } from '../world/surfaceLevels';
import type { GraphEdge } from '../world/roadGraph';
import { asphaltTrims, trimEnds } from '../world/roadTrims';


// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Game = Record<string, any>;
const VehicleType = { Car: 0, EBike: 1, Bus: 2, Bike: 3 } as const;
export interface GeoResult { id: string; value: number; detail: string[]; time: number; /** Every place it found (the detail lists only the first few). */ spots: [number, number][] }

/** The places the check now running has listed (places() adds to it). */
let spotted: [number, number][] = [];

const fmt = (x: number, y: number) => `(${Math.round(x)},${Math.round(y)})`;

// A paved street mapped as a medium road (宫巷: R24) takes cars too; not one shut behind a gate (nt: the stone footbridges
// of 悬桥巷 and 钮家巷, the only four such edges, all bridge decks), which is walked over, not driven (red7 批一, T63). Only
// paved ones: a gated lane or road (R36 苏大, R37 BEHIND_CAR_FREE) keeps out the town's traffic, not the player's car,
// and is still a carriageway.
export const gatedWalk = (e: GraphEdge) => e.gated && e.s === RoadStandard.Pedestrian;
export const carEdge = (e: GraphEdge) => e.k <= RoadClass.Minor && !e.elevated && (e.s === null || e.s <= RoadStandard.Lane || (e.k < RoadClass.Minor && e.s === RoadStandard.Pedestrian && !e.gated));
/** Half the width cars drive on: a paved street one way for cars has a 6 m lane down its middle (宫巷: build-mini PAVED_CAR_LANE, R43). */
const driveHalf = (e: GraphEdge) => (e.s === RoadStandard.Pedestrian && e.oneway ? Math.min(e.w / 2, 3) : e.w / 2);

/**
 * R4 car-road-into-paved (src/dev/checks.ts runs it in the page; scripts/invariants.mjs self-tests it in Node): the ends of
 * the streets for cars, as ground.ts draws them (trimmed by `trimAt`, asphaltTrims), half a metre in, that lie in a paved
 * street's paving (not past the end of its line). Not one the asphalt meets end to end, as asphaltTrims leaves it on
 * purpose (R38: the paved street ends at the asphalt's own end and nothing else meets there, the two at any angle; red7
 * 批一: (488,640), an asphalt lane turning a right-angled corner into a 4.4 m cobbled stub). A lane meeting a paved street
 * that goes on through (a T, a node with three edges or more) still counts.
 */
export function carRoadIntoPaved(g: Game, trimAt = asphaltTrims((g.world as WorldData).roads)): [number, number][] {
  const world: WorldData = g.world, graph = g.graph, terrain = g.terrain;
  const bad: [number, number][] = [];
  const carriagewayAt = (x: number, y: number, skip: (e: GraphEdge) => boolean) => {
    let hit = false;
    graph.forEachNear(x, y, 16, (e: GraphEdge, _s: number, d: number) => { if (!hit && carEdge(e) && !skip(e) && d < driveHalf(e) - 0.1) hit = true; });
    return hit;
  };
  const N = graph.nodes as { x: number; y: number; edges: number[] }[];
  /** e's end node at (x, y), or -1. */
  const endNode = (e: GraphEdge, x: number, y: number) => (Math.hypot(N[e.a].x - x, N[e.a].y - y) < 1e-3 ? e.a : Math.hypot(N[e.b].x - x, N[e.b].y - y) < 1e-3 ? e.b : -1);
  world.roads.forEach((r, i) => {
    if (r.k > RoadClass.Minor || isPaved(r.s ?? null) || terrain.elevated.has(i)) return;
    for (const end of [0, r.p.length - 2]) {
      // The end of the asphalt as ground.ts draws it, half a metre in (asphalt meeting paving end to end, R38, is fine).
      const p = trimEnds(r.p, end === 0 ? trimAt(r, 0) : 0, end === 0 ? 0 : trimAt(r, end));
      if (p.length < 4) continue;
      const [ex, ey, nx, ny] = end === 0 ? [p[0], p[1], p[2], p[3]] : [p[p.length - 2], p[p.length - 1], p[p.length - 4], p[p.length - 3]];
      const l = Math.hypot(nx - ex, ny - ey) || 1, k = Math.min(0.5, l / 2) / l;
      const x = ex + (nx - ex) * k, y = ey + (ny - ey) * k;
      let inside = false;
      graph.forEachNear(x, y, 12, (e: GraphEdge, s: number, d: number) => {
        // Paved streets cars use count too (宫巷 south of 富仁坊巷, 仓街, old lanes: R38); not past the end of one's line.
        if (e.road !== i && isPaved(e.s) && d < e.w / 2 - 0.5 && s > 0.01 && s < e.line.length - 0.01) {
          // End to end: the paved street ends at this road's own end, and only the two meet there.
          const at = endNode(e, r.p[end], r.p[end + 1]);
          if (at >= 0 && N[at].edges.length === 2) return;
          // Unless a street for cars (not paved) carries on there (a crossing).
          if (!carriagewayAt(x, y, (o) => o.road === i || isPaved(o.s))) inside = true;
        }
      });
      if (inside) bad.push([x, y]);
    }
  });
  return bad;
}
/** Places listed in a detail line: the first `n`, then how many more. */
function places(list: [number, number][], n = 8): string {
  spotted.push(...list);
  const shown = list.slice(0, n).map(([x, y]) => fmt(x, y)).join(' ');
  return list.length > n ? `${shown} … 共 ${list.length} 处` : shown;
}

/** Runs the geometry checks on `g` (the parts of the game nodeWorld builds); `only`: just these ids. */
export async function geoChecks(g: Game, only?: string[]): Promise<GeoResult[]> {
  const world: WorldData = g.world;
  const graph = g.graph, terrain = g.terrain, belts = g.belts, paved = g.paved, signals = g.signals;
  const names = world.names;
  const nameOf = (e: GraphEdge) => (world.roads[e.road]?.n ?? -1) >= 0 ? names[world.roads[e.road].n] : '无名路';
  /** The carriageway (of a street for cars) that (x, y) is on, at least `margin` in from its edge. */
  const carriagewayAt = (x: number, y: number, margin = 0.1, skip?: (e: GraphEdge) => boolean): GraphEdge | null => {
    let hit: GraphEdge | null = null;
    graph.forEachNear(x, y, 16, (e: GraphEdge, _s: number, d: number) => {
      if (!hit && carEdge(e) && !skip?.(e) && d < driveHalf(e) - margin) hit = e;
    });
    return hit;
  };
  const results: GeoResult[] = [];
  const check = async (id: string, fn: () => { value: number; detail?: string[] } | Promise<{ value: number; detail?: string[] }>) => {
    if (only && !only.includes(id)) return;
    const t0 = performance.now();
    spotted = [];
    try {
      const { value, detail = [] } = await fn();
      results.push({ id, value, detail, time: (performance.now() - t0) / 1000, spots: spotted });
    } catch (err) {
      results.push({ id, value: NaN, detail: [`出错：${(err as Error).stack ?? err}`], time: (performance.now() - t0) / 1000, spots: [] });
    }
  };

  // R1 R21：同名、方向相反的两幅单行道，每 2 m 取点，到对面那幅中线的距离小于两幅半宽之和 0.3 m 以上算重叠。
  // 不算的（R27）：两幅收成一个点之前的 30 m（R21 照地图的连法收拢，黄线收尖不画）；路口里面
  // （三条路以上交的点，最宽那条的半宽加 2 m 以内，整片都是路面）；同一条街前后两段首尾相接（宫巷）。
  // 收拢点也包括一幅的端点落在对向那幅中间的顶点上（两条拆了两幅的街相交：养育巷接景德路，R30）。
  await check('carriageway-overlap', () => {
    const byName = new Map<number, number[]>();
    world.roads.forEach((r, i) => {
      if (!r.o || r.n < 0 || r.k > RoadClass.Minor) return;
      if (!byName.has(r.n)) byName.set(r.n, []);
      byName.get(r.n)!.push(i);
    });
    // Each one-way end: the way leaving the point (away from it) and whether traffic leaves there.
    type End = { i: number; n: number; tx: number; ty: number; out: boolean };
    const ends = new Map<string, End[]>();
    world.roads.forEach((r, i) => {
      if (!r.o || r.n < 0 || r.k > RoadClass.Minor) return;
      const p = r.p, n = p.length;
      for (const last of [false, true]) {
        const [ax, ay, bx, by] = last ? [p[n - 2], p[n - 1], p[n - 4], p[n - 3]] : [p[0], p[1], p[2], p[3]];
        const l = Math.hypot(bx - ax, by - ay) || 1, key = `${ax},${ay}`;
        if (!ends.has(key)) ends.set(key, []);
        ends.get(key)!.push({ i, n: r.n, tx: (bx - ax) / l, ty: (by - ay) / l, out: !last === r.o! > 0 });
      }
    });
    const merges: [number, number, number][] = [];
    const headOn = new Set<string>();
    for (const [key, list] of ends) {
      for (const a of list) for (const b of list) {
        if (a.i >= b.i || a.n !== b.n) continue;
        const dot = a.tx * b.tx + a.ty * b.ty;
        if (a.out !== b.out && dot > 0.5) { const [x, y] = key.split(',').map(Number); merges.push([x, y, a.n]); }
        if (dot < -0.5) { headOn.add(`${a.i}|${b.i}`); headOn.add(`${b.i}|${a.i}`); }
      }
    }
    // A divided street closing up onto a divided cross street (养育巷 at 景德路, R30): one carriageway ends on
    // the cross street's near carriageway, at a point the other passes through on its way to the far one.
    // That counts as closing up too: an end lying on a vertex of the opposite carriageway.
    for (const [key, list] of ends) {
      const [x, y] = key.split(',').map(Number);
      for (const a of list) {
        const ra = world.roads[a.i];
        const ax = a.out ? a.tx : -a.tx, ay = a.out ? a.ty : -a.ty;
        for (const j of byName.get(a.n) ?? []) {
          if (j === a.i) continue;
          const p = world.roads[j].p;
          for (let k = 2; k + 2 < p.length; k += 2) {
            if (p[k] !== x || p[k + 1] !== y) continue;
            const l = Math.hypot(p[k + 2] - x, p[k + 3] - y) || 1, o = world.roads[j].o!;
            if (((p[k + 2] - x) * ax + (p[k + 3] - y) * ay) * o / l < -0.5 && ra.o) merges.push([x, y, a.n]);
          }
        }
      }
    }
    const users = new Map<string, Set<number>>();
    world.roads.forEach((r, i) => {
      if (r.k > RoadClass.Pedestrian) return;
      for (let k = 0; k < r.p.length; k += 2) {
        const key = `${r.p[k]},${r.p[k + 1]}`;
        if (!users.has(key)) users.set(key, new Set());
        users.get(key)!.add(i);
      }
    });
    const junctions: [number, number, number][] = [];
    for (const [key, set] of users) {
      if (set.size < 3) continue;
      const [x, y] = key.split(',').map(Number);
      junctions.push([x, y, Math.max(...[...set].map((i) => world.roads[i].w)) / 2 + 2]);
    }
    const excused = (n: number, x: number, y: number) =>
      merges.some(([mx, my, mn]) => mn === n && Math.hypot(mx - x, my - y) <= 30) ||
      junctions.some(([jx, jy, r]) => Math.abs(jx - x) < r && Math.abs(jy - y) < r && Math.hypot(jx - x, jy - y) < r);
    const tangentAt = (p: number[], x: number, y: number): [number, number, number] => {
      let best = Infinity, tx = 0, ty = 0;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ax = p[i], ay = p[i + 1], dx = p[i + 2] - ax, dy = p[i + 3] - ay, l2 = dx * dx + dy * dy || 1;
        const t = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1);
        const d = Math.hypot(x - ax - dx * t, y - ay - dy * t);
        if (d < best) { best = d; const l = Math.sqrt(l2); tx = dx / l; ty = dy / l; }
      }
      return [best, tx, ty];
    };
    const perName: [string, number, [number, number][]][] = [];
    let total = 0;
    for (const [n, list] of byName) {
      let len = 0;
      const at: [number, number][] = [];
      for (const i of list) {
        const r = world.roads[i], p = r.p, dir = r.o!;
        for (let k = 0; k + 3 < p.length; k += 2) {
          const ax = p[k], ay = p[k + 1], dx = p[k + 2] - ax, dy = p[k + 3] - ay, l = Math.hypot(dx, dy);
          const tx = (dx / (l || 1)) * dir, ty = (dy / (l || 1)) * dir;
          for (let s = 1; s < l; s += 2) {
            const x = ax + (dx * s) / l, y = ay + (dy * s) / l;
            if (excused(n, x, y)) continue;
            for (const j of list) {
              if (j === i || headOn.has(`${i}|${j}`)) continue;
              const o = world.roads[j];
              const [d, ox, oy] = tangentAt(o.p, x, y);
              if ((ox * tx + oy * ty) * o.o! >= -0.5) continue;
              if (d < (r.w + o.w) / 2 - 0.3) { len += 2; if (!at.some(([ax, ay]) => Math.hypot(ax - x, ay - y) < 20)) at.push([x, y]); break; }
            }
          }
        }
      }
      // Both carriageways count the overlap; halve to get its length along the street.
      len /= 2;
      if (len > 0) perName.push([names[n], len, at]);
      total += len;
    }
    perName.sort((a, b) => b[1] - a[1]);
    return { value: Math.round(total), detail: perName.slice(0, 10).map(([k, v, at]) => `${k} ${Math.round(v)} m：${places(at, 4)}`) };
  });
  // R21：大马路的单行车道连成链，数 S 弯（一处折 4° 以上，40 m 内反向折 4° 以上）。
  await check('carriageway-wiggle', () => {
    const main = (graph.edges as GraphEdge[]).filter((e) => e.s === RoadStandard.Main && e.oneway && !e.elevated);
    const used = new Set<number>();
    const startsAt = new Map<number, GraphEdge[]>();
    const at = (e: GraphEdge, end: boolean) => (e.oneway > 0) === end ? e.b : e.a;
    for (const e of main) {
      const n = at(e, false);
      if (!startsAt.has(n)) startsAt.set(n, []);
      startsAt.get(n)!.push(e);
    }
    const pts = (e: GraphEdge) => {
      const p = e.line.pts, out: number[] = [];
      if (e.oneway > 0) return p.slice();
      for (let i = p.length - 2; i >= 0; i -= 2) out.push(p[i], p[i + 1]);
      return out;
    };
    const heading = (p: number[], i: number) => Math.atan2(p[i + 3] - p[i + 1], p[i + 2] - p[i]);
    const found: [string, number, number][] = [];
    const hasIncoming = new Set<number>();
    for (const e of main) {
      for (const o of startsAt.get(at(e, true)) ?? []) if (o.road !== e.road ? world.roads[o.road].n === world.roads[e.road].n : true) hasIncoming.add(o.id);
    }
    // Chains from where a street starts first, then whatever is left (loops).
    for (const first of [...main.filter((e) => !hasIncoming.has(e.id)), ...main]) {
      if (used.has(first.id)) continue;
      // Walk the chain: at each end the same street carrying on straightest.
      const chain: number[] = [];
      let e: GraphEdge | undefined = first;
      while (e && !used.has(e.id)) {
        used.add(e.id);
        const p = pts(e);
        for (let i = chain.length ? 2 : 0; i < p.length; i++) chain.push(p[i]);
        const h = heading(p, p.length - 4);
        let best: GraphEdge | undefined, bestCos = Math.cos((40 * Math.PI) / 180);
        for (const o of startsAt.get(at(e, true)) ?? []) {
          if (used.has(o.id) || world.roads[o.road].n !== world.roads[e.road].n) continue;
          const c = Math.cos(heading(pts(o), 0) - h);
          if (c > bestCos) { bestCos = c; best = o; }
        }
        e = best;
      }
      // Bends: where the heading turns by more than 4°, and which way.
      const bends: { s: number; sign: number; x: number; y: number }[] = [];
      let s = 0;
      for (let i = 2; i + 3 < chain.length; i += 2) {
        s += Math.hypot(chain[i] - chain[i - 2], chain[i + 1] - chain[i - 1]);
        let d = heading(chain, i) - heading(chain, i - 2);
        d = Math.atan2(Math.sin(d), Math.cos(d));
        if (Math.abs(d) > (4 * Math.PI) / 180) bends.push({ s, sign: Math.sign(d), x: chain[i], y: chain[i + 1] });
      }
      for (let i = 0; i + 1 < bends.length; i++) {
        if (bends[i + 1].sign !== bends[i].sign && bends[i + 1].s - bends[i].s < 40) {
          found.push([nameOf(first), bends[i].x, bends[i].y]);
          i++;
        }
      }
    }
    const byName = new Map<string, [number, number][]>();
    for (const [n, x, y] of found) { if (!byName.has(n)) byName.set(n, []); byName.get(n)!.push([x, y]); }
    return { value: found.length, detail: [...byName].map(([n, v]) => `${n} ${v.length}：${places(v, 4)}`) };
  });
  // R38：步行街、石板路、老巷的铺装不断。沿每条（桥除外）中线和两边往里 1 m 每米取点，不在铺装、车行道、
  // 人行道、水面或桥面上的算缺口（巷口铺装断开、露出底下的地）。R46 起路口下面的补底沥青也算铺了。
  await check('paving-gaps', () => {
    const pv = g.pavements, p = [0, 0, 0, 0], bad: [number, number][] = [];
    let n = 0;
    const onCar = (x: number, y: number) => carriagewayAt(x, y, -0.2) !== null;
    for (const e of graph.edges as GraphEdge[]) {
      if (!isPaved(e.s) || e.elevated || world.roads[e.road]?.b) continue;
      const leg = { edge: e, dir: 1 as const };
      for (let t = 0.5; t < e.line.length; t += 1) {
        for (const off of [0, e.w / 2 - 1, 1 - e.w / 2]) {
          graph.point(leg, t, off, p);
          n++;
          const [x, y] = p;
          if (!paved.paves(x, y) && !onCar(x, y) && !terrain.inWater(x, y) && !terrain.deckAt(x, y) && !pv.contains(x, y) && !terrain.junctionFillAt(x, y)) bad.push([x, y]);
        }
      }
    }
    return { value: bad.length, detail: [`取了 ${n} 点`, ...(bad.length ? [places(bad, 12)] : [])] };
  });
  // R38：人行道不伸进步行街、石板路、老巷的铺装（巷子人行道伸到宫巷中间那种）。数中点落在铺装上的人行道段；
  // 斜着 T 接的铺装街口，横过口子的人行道压在铺装上是对的，也会算进来。
  await check('pavements-on-paving', () => {
    const bad: [number, number][] = [];
    let n = 0;
    for (const pc of g.pavements.pieces as { k0: number[]; k1: number[]; o0: number[]; o1: number[]; median: boolean }[]) {
      if (pc.median) continue;
      n++;
      const x = (pc.k0[0] + pc.k1[0] + pc.o0[0] + pc.o1[0]) / 4, y = (pc.k0[1] + pc.k1[1] + pc.o0[1] + pc.o1[1]) / 4;
      if (paved.paves(x, y, false)) bad.push([x, y]);
    }
    return { value: bad.length, detail: [`共 ${n} 段`, ...(bad.length ? [places(bad)] : [])] };
  });
  // R46：斑马线和它横过的路垂直，不横在小巷口。每条斑马线的每一段车道，取斑马线中点在那条路上最近的一点，
  // 路的走向和斑马线条纹的方向差 20° 以上算一处；横在小巷（s 2）上的也算。乐桥两条斜着分出去的辅道并进
  // 人民路的斑马线一起过，斜穿是对的，和城外两处弯路一起留在基线里（4）。
  await check('zebra-square', () => {
    const bad: [number, number][] = [], t = [0, 0, 0, 0];
    let n = 0, lanes = 0;
    for (const cw of signals.crosswalks) {
      for (const ln of cw.lanes as { edge: GraphEdge; lo: number; hi: number }[]) {
        n++;
        const e = ln.edge, sm = (cw.near + cw.far) / 2, lm = (ln.lo + ln.hi) / 2;
        const x = cw.ox + cw.ux * sm - cw.uy * lm, y = cw.oy + cw.uy * sm + cw.ux * lm;
        if (e.s === RoadStandard.Lane) { lanes++; bad.push([x, y]); continue; }
        let best = Infinity, bt = 0;
        for (let s = 0; s <= e.line.length; s += 0.5) { graph.point({ edge: e, dir: 1 }, s, 0, t); const d = Math.hypot(t[0] - x, t[1] - y); if (d < best) { best = d; bt = s; } }
        graph.point({ edge: e, dir: 1 }, bt, 0, t);
        if (Math.abs(t[2] * cw.ux + t[3] * cw.uy) < Math.cos(Math.PI / 9)) bad.push([x, y]);
      }
    }
    return { value: bad.length, detail: [`斑马线 ${signals.crosswalks.length} 条、${n} 段车道，横在小巷上的 ${lanes} 段`, ...(bad.length ? [places(bad)] : [])] };
  });

  // ---------- 第 3 阶段：建筑 ----------
  // R5：车行道上压着房子、墙。能开车的路（够宽）里，汽车因为撞墙而不走的。
  await check('walls-on-carriageways', () => {
    const bad: [string, number, number][] = [];
    for (const e of graph.edges as GraphEdge[]) {
      // (Behind a barrier gate the town's traffic is kept out on purpose: 苏州大学, R36.)
      if (e.a === e.b || e.k > RoadClass.Minor || e.w < 4.5 || e.elevated || e.gated) continue;
      if (g.traffic.canDrive(VehicleType.Car, e)) continue;
      const p = e.line.pts, m = Math.floor(p.length / 4) * 2;
      bad.push([nameOf(e), p[m], p[m + 1]]);
    }
    const byName = new Map<string, [number, number][]>();
    for (const [n, x, y] of bad) { if (!byName.has(n)) byName.set(n, []); byName.get(n)!.push([x, y]); }
    return { value: bad.length, detail: [...byName].slice(0, 12).map(([n, v]) => `${n} ${v.length} 段：${places(v, 3)}`) };
  });

  // B13 B14 B17：店名合规在 scripts/check.mjs 里查（规则在 scripts/lib，Node 里读）。
  // R6 R13：桥栏杆不站在别的车行道上。
  await check('bridge-rails', () => {
    const bad: [number, number][] = [];
    const out = [0, 0];
    for (const d of terrain.decks) {
      if (!d.rail) continue;
      for (const side of [0, 1] as const) {
        const spans = d.rails[side];
        for (let i = 0; i + 1 < spans.length; i += 2) {
          for (let s = spans[i]; s <= spans[i + 1]; s += 1) {
            sampleSide(d.line, s, (side ? 1 : -1) * d.hw, out);
            // (A parapet with open water beyond it, no deck there, closes no roadway: a lane's width drawn out over a side
            // canal's mouth is not a way anyone drives, 平江路's 新桥 over 大新桥巷's canal, B240.)
            // (Its ends run 0.3 m on past the water to meet the bank's coping, so the water is looked for half a metre
            // either way along.)
            const far = [0, 0];
            const wetBeyond = (ds: number) => {
              sampleSide(d.line, Math.min(Math.max(s + ds, 0), d.line.length), (side ? 1 : -1) * (d.hw + 0.4), far);
              return terrain.inWater(far[0], far[1]) && !terrain.deckAt(far[0], far[1]);
            };
            if (d.pjSlab && (wetBeyond(0) || wetBeyond(-0.5) || wetBeyond(0.5))) continue;
            // (Past the end of a street, beyond the middle of the junction it ends in, is not its roadway: B57.)
            let e = false;
            graph.forEachNear(out[0], out[1], 16, (o: GraphEdge, at: number, dd: number) => {
              if (e || !carEdge(o) || world.roads[o.road]?.b === 1 || o.w < 4.5 || dd >= o.w / 2 - 0.1) return;
              if (at > 0.01 && at < o.line.length - 0.01) e = true;
            });
            if (e) bad.push([out[0], out[1]]);
          }
        }
      }
    }
    return { value: bad.length, detail: bad.length ? [places(bad)] : [] };
  });
  // R11 R17 R20：花箱护栏、中央护栏的每一片不伸进别的车行道（中央护栏只算别的路名）。
  for (const [id, kind] of [['planter-rails', 2], ['median-rails', 1]] as const) {
    await check(id, () => {
      const f = g.fences, seg: number[] = f.seg, kinds: number[] = f.kind;
      const bad: [number, number][] = [];
      let n = 0;
      // Which road each panel stands on: the nearest edge with a fence of this kind.
      for (let i = 0; i < kinds.length; i++) {
        if (kinds[i] !== kind) continue;
        n++;
        const x = (seg[i * 4] + seg[i * 4 + 2]) / 2, y = (seg[i * 4 + 1] + seg[i * 4 + 3]) / 2;
        // Its own street: the nearest carriageway.
        let own: GraphEdge | null = null, best = Infinity;
        graph.forEachNear(x, y, 16, (e: GraphEdge, _s: number, d: number) => { if (carEdge(e) && d - e.w / 2 < best) { best = d - e.w / 2; own = e; } });
        const ownName = own ? world.roads[(own as GraphEdge).road].n : -2;
        const on = carriagewayAt(x, y, 0.1, (o) => o.road === (own as GraphEdge | null)?.road || (kind === 1 && world.roads[o.road].n === ownName && ownName >= 0));
        if (on) { bad.push([x, y]); continue; }
        // Nor standing loose inside a junction: between the two carriageways of a divided cross street, met within
        // 12 m both ways along the panel, on bare asphalt (干将东路's flower boxes between 莫邪路's halves at 相门桥, 丙1,
        // ISSUES R88; one on the refuge island where two medians cross, 人民路×南门路, is right).
        const ux = seg[i * 4 + 2] - seg[i * 4], uy = seg[i * 4 + 3] - seg[i * 4 + 1], ul = Math.hypot(ux, uy) || 1;
        const meet = (sg: number): number => {
          for (let d = 1; d <= 12; d += 0.5) {
            const hit = carriagewayAt(x + (ux / ul) * d * sg, y + (uy / ul) * d * sg, 0.1, (o) => world.roads[o.road].n === ownName);
            if (hit) return world.roads[hit.road].n;
          }
          return -9;
        };
        if (g.pavements.contains(x, y)) continue;
        const ahead = meet(1);
        if (ahead >= 0 && meet(-1) === ahead) bad.push([x, y]);
      }
      return { value: bad.length, detail: [`共 ${n} 片`, ...(bad.length ? [places(bad)] : [])] };
    });
  }
  // G4 R11 R17：树不长在车行道上（绿化带里的除外），桥面上的树不画。
  await check('trees-on-carriageways', () => {
    const bad: [number, number][] = [];
    let onDeck = 0;
    const t = world.trees;
    for (let i = 0; i + TREE_STRIDE - 1 < t.length; i += TREE_STRIDE) {
      const x = t[i], y = t[i + 1];
      if (terrain.deckAt(x, y)) { onDeck++; continue; }
      if (belts.contains(x, y)) continue;
      if (carriagewayAt(x, y, 0.3)) bad.push([x, y]);
    }
    return { value: bad.length, detail: [`桥面上 ${onDeck} 棵（不画）`, ...(bad.length ? [places(bad)] : [])] };
  });
  // R52：路名灯箱、指示牌、限速牌、消防栓、垃圾桶这些街道设施（world.amenities）和电线杆不立在车行道上，
  // 也不立在路口中间的补底沥青上（人行道、铺装、桥面上的不算；窄巷边上铺到墙根的那 1.1 m 也不算，巷口的杆子本来就立在那）。
  await check('furniture-on-carriageways', () => {
    const bad: [number, number][] = [];
    const kinds = new Map<string, number>();
    const byWall = (x: number, y: number) => {
      let hit = false;
      graph.forEachNear(x, y, 8, (e: GraphEdge, _s: number, d: number) => { if (!hit && e.s === RoadStandard.Lane && (e.w < 5.5 || e.nw) && d < e.w / 2 + APRON) hit = true; });
      return hit;
    };
    const at = (x: number, y: number, what: string) => {
      const asphalt = !!carriagewayAt(x, y, 0.1)
        || (terrain.junctionFillAt(x, y) && !g.pavements.contains(x, y) && !paved.paves(x, y) && !terrain.deckAt(x, y) && !byWall(x, y));
      if (!asphalt) return;
      bad.push([x, y]);
      kinds.set(what, (kinds.get(what) ?? 0) + 1);
    };
    const a = world.amenities ?? [];
    for (let i = 0; i + 4 < a.length; i += 5) at(a[i], a[i + 1], `设施种类 ${a[i + 3]}`);
    const p = world.poles ?? [];
    for (let i = 0; i + 3 < p.length; i += 4) at(p[i], p[i + 1], '电线杆');
    return { value: bad.length, detail: [`设施 ${a.length / 5} 个，电线杆 ${p.length / 4} 根`, ...[...kinds].map(([k, n]) => `${k}：${n}`), ...(bad.length ? [places(bad)] : [])] };
  });
  // B118：街道设施和扫街补的东西整个占地（不光中心）不伸进车行道，人行道上留得出 0.6 m（行人身宽，crowd.ts RADIUS 的两倍）让人走过去。
  // 因果巷的一排公共自行车中心在人行道上，八辆车和服务亭却横着伸进了车道（SWEEP_FINDS 一律朝街放，车架沿朝向排）。
  {
    type Fixture = { what: string; pts: number[] };
    const fixtures: Fixture[] = [];
    const amenityName = new Map(Object.entries(Amenity).map(([k, v]) => [v as number, k]));
    const findName = new Map(Object.entries(FindKind).map(([k, v]) => [v as number, k]));
    /** The outline of each fixture: its solid sides every 0.2 m, its round footprints as eight points about each circle. */
    const sides = (list: number[], owners: number[] | null, named: (o: number) => string) => {
      const byOwner = new Map<number, Fixture>();
      for (let i = 0, k = 0; i + 4 < list.length; i += 5, k++) {
        const o = owners ? owners[k] : k;
        let f = byOwner.get(o);
        if (!f) { f = { what: named(o), pts: [] }; byOwner.set(o, f); fixtures.push(f); }
        const [ax, ay, bx, by] = list.slice(i, i + 4), n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.2));
        for (let j = 0; j <= n; j++) f.pts.push(ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n);
      }
    };
    const A = world.amenities ?? [], F = world.finds ?? [];
    sides(g.amenities.colliders, g.amenities.owners, (o) => amenityName.get(A[o + 3]) ?? `设施 ${A[o + 3]}`);
    for (const b of g.amenities.breakables) {
      const f: Fixture = { what: amenityName.get(A[b.start + 3]) ?? `设施 ${A[b.start + 3]}`, pts: [] };
      for (let i = 0; i + 2 < b.circles.length; i += 3) for (let k = 0; k < 8; k++) f.pts.push(b.circles[i] + Math.cos((k * Math.PI) / 4) * b.circles[i + 2], b.circles[i + 1] + Math.sin((k * Math.PI) / 4) * b.circles[i + 2]);
      fixtures.push(f);
    }
    sides(g.finds.colliders, g.finds.owners, (o) => `扫街 ${findName.get(F[o + 4]) ?? F[o + 4]}`);
    sides(g.sites.colliders, null, () => '脚手架');
    const centre = (f: Fixture) => { let x = 0, y = 0; for (let i = 0; i < f.pts.length; i += 2) { x += f.pts[i]; y += f.pts[i + 1]; } return [(x * 2) / f.pts.length, (y * 2) / f.pts.length]; };
    const streetAt = (x: number, y: number) => { let best: GraphEdge | null = null, bd = 1e9, bs = 0; graph.forEachNear(x, y, 20, (e: GraphEdge, s: number, d: number) => { if (!e.elevated && d < bd) { best = e; bd = d; bs = s; } }); return best ? { e: best as GraphEdge, s: bs } : null; };
    /** The 1.1 m by the walls of a narrow lane (its apron), where the junction's fill runs up to the houses. */
    const byWall = (x: number, y: number) => {
      let hit = false;
      graph.forEachNear(x, y, 8, (e: GraphEdge, _s: number, d: number) => { if (!hit && e.s === RoadStandard.Lane && (e.w < 5.5 || e.nw) && d < e.w / 2 + APRON) hit = true; });
      return hit;
    };
    const onRoad: [number, number, string][] = [], blocking: [number, number, string][] = [];
    for (const f of fixtures) {
      if (!f.pts.length) continue;
      const [cx, cy] = centre(f);
      const label = () => { const at = streetAt(cx, cy); return `${at ? nameOf(at.e) : '?'} ${f.what}`; };
      let road = '';
      for (let i = 0; i < f.pts.length && !road; i += 2) {
        const x = f.pts[i], y = f.pts[i + 1];
        if (g.pavements.contains(x, y) || belts.contains(x, y) || paved.paves(x, y) || terrain.deckAt(x, y)) continue;
        // (A works' hoarding right across a road shut behind it is the road's end, not in its way: 阊门西街's mouth, B3
        // 桃花坞大街 second road re-sweep.)
        const across = f.what.startsWith('扫街 Hoard');
        const e = carriagewayAt(x, y, 0.1, (q) => across && q.gated);
        let shut = false;
        if (across) graph.forEachNear(x, y, 8, (q: GraphEdge, _s: number, d: number) => { if (q.gated && d < q.w / 2 + 0.5) shut = true; });
        if (e) road = `压${nameOf(e)}车道 ${fmt(x, y)}`;
        else if (terrain.junctionFillAt(x, y) && !byWall(x, y) && !shut) road = `压路口补底 ${fmt(x, y)}`;
      }
      if (road) { onRoad.push([cx, cy, `${label()} ${road}`]); continue; }
      // Across the pavement it stands on: the free width beside it on either side, 0.6 m at least for someone to get by.
      // (Only the raised pavements of the 大马路 and 小马路: in a lane people walk in the lane, 1.1 m from the walls. A
      // tent is walked under, between its legs.)
      if (f.what === 'Canopy' || !f.pts.some((_, i) => i % 2 === 0 && g.pavements.contains(f.pts[i], f.pts[i + 1]))) continue;
      // (The street whose pavement it is on: near a corner the nearest centreline can be the cross street's.)
      let at: { e: GraphEdge; s: number } | null = null, miss = 1e9;
      graph.forEachNear(cx, cy, 20, (e: GraphEdge, s: number, d: number) => {
        const walk = walkWidth(e), m = Math.abs(d - e.w / 2 - walk / 2);
        if (!e.elevated && walk && m < walk / 2 + 0.5 && m < miss) { at = { e, s }; miss = m; }
      });
      if (!at || !((at as { e: GraphEdge }).e.s === RoadStandard.Main || (at as { e: GraphEdge }).e.s === RoadStandard.Street)) continue;
      const on = at as { e: GraphEdge; s: number };
      const p = graph.point({ edge: on.e, dir: 1 }, on.s, 0, [0, 0, 0, 0]), tx = p[2], ty = p[3], nx = -ty, ny = tx;
      // Metre by metre along it (a long hoarding's ends lie off a bending street's line), where the pavement goes on past
      // both its ends (at a pavement's end or a corner one walks round it).
      const chunks = new Map<number, [number, number]>();
      let a0 = 1e9, a1 = -1e9;
      for (let i = 0; i < f.pts.length; i += 2) {
        const u = (f.pts[i] - cx) * tx + (f.pts[i + 1] - cy) * ty, v = (f.pts[i] - cx) * nx + (f.pts[i + 1] - cy) * ny, k = Math.round(u);
        const c = chunks.get(k) ?? [1e9, -1e9];
        chunks.set(k, [Math.min(c[0], v), Math.max(c[1], v)]);
        a0 = Math.min(a0, u); a1 = Math.max(a1, u);
      }
      let free = 1e9, v0 = 1e9, v1 = -1e9;
      for (const [k, [lo, hi]] of chunks) {
        const bx = cx + tx * k, by = cy + ty * k;
        v0 = Math.min(v0, lo); v1 = Math.max(v1, hi);
        const walk = (from: number, dir: number) => { let t = from; while (Math.abs(t - from) < 4 && g.pavements.contains(bx + nx * (t + dir * 0.1), by + ny * (t + dir * 0.1))) t += dir * 0.1; return Math.abs(t - from); };
        free = Math.min(free, Math.max(walk(lo, -1), walk(hi, 1)));
      }
      const vm = (v0 + v1) / 2, past = (u: number) => [0, 0.3, -0.3].some((d) => g.pavements.contains(cx + tx * u + nx * (vm + d), cy + ty * u + ny * (vm + d)));
      if (free < 0.6 - 1e-6 && past(a0 - 1) && past(a1 + 1)) blocking.push([cx, cy, `${label()} 让出 ${free.toFixed(2)} m`]);
    }
    const listed = (list: [number, number, string][]) => { spotted.push(...list.map(([x, y]) => [x, y] as [number, number])); return list.map(([x, y, s]) => `${s} ${fmt(x, y)}`); };
    await check('fixtures-on-carriageways', () => ({ value: onRoad.length, detail: [`设施和扫街补的东西 ${fixtures.length} 件（按占地）`, ...listed(onRoad)] }));
    await check('fixtures-block-pavements', () => ({ value: blocking.length, detail: listed(blocking) }));
  }
  // R53：公交候车亭不立在车行道和路口中间：站在人行道上，或三幅路上铺了站台的隔离带里（岛式站台）。
  // 量亭子占地的四角和中间，有一点落在沥青上就算。
  await check('shelters-on-carriageways', () => {
    const bad: [number, number][] = [];
    const b = world.busStops ?? [];
    for (let i = 0; i + BUS_STOP_STRIDE - 1 < b.length; i += BUS_STOP_STRIDE) {
      const x = b[i], y = b[i + 1], fx = Math.cos(b[i + 2]), fy = Math.sin(b[i + 2]);
      const hit = [[0, 0], [-3.4, -0.7], [3.4, -0.7], [-3.4, 0.7], [3.4, 0.7]].some(([u, v]) => {
        const px = x - fy * u + fx * v, py = y + fx * u + fy * v;
        if (g.pavements.contains(px, py) || belts.contains(px, py)) return false;
        return !!carriagewayAt(px, py, 0.1) || (terrain.junctionFillAt(px, py) && !paved.paves(px, py));
      });
      if (hit) bad.push([x, y]);
    }
    return { value: bad.length, detail: [`候车亭 ${b.length / BUS_STOP_STRIDE} 个`, ...(bad.length ? [places(bad, 20)] : [])] };
  });
  // B154：判在绿化带里（belts.contains）的点都要落在画出来的绿化带上。每段带两头往外 0.3–6 m 取点：
  // 以前路段端点外沿切线几米都判在带里，车开过那里算「开进绿化带」。
  await check('belt-strays', () => {
    const bad = belts.strays();
    // (One spot per 5 m, the rest are the same end.)
    const one = new Map<string, [number, number]>();
    for (const [x, y] of bad) { const k = `${Math.round(x / 5)},${Math.round(y / 5)}`; if (!one.has(k)) one.set(k, [x, y]); }
    const list = [...one.values()];
    return { value: list.length, detail: list.length ? [places(list, 20)] : [] };
  });
  // R38：路灯和灯笼路灯不立在车行道上，也不立在步行街路面中间（离两边都超过 1.7 m；步行街的灯在边上往里 1.2 m）。
  await check('lamps-in-streets', () => {
    const bad: [number, number][] = [];
    let n = 0;
    for (const arr of [world.lamps ?? [], world.lanterns ?? []]) {
      for (let i = 0; i + 2 < arr.length; i += 3) {
        const x = arr[i], y = arr[i + 1];
        n++;
        let hit = false;
        graph.forEachNear(x, y, 16, (e: GraphEdge, _s: number, d: number) => {
          if (!hit && !e.elevated && e.s !== null) hit = d < e.w / 2 - (isPaved(e.s) ? 1.7 : 0.3);
        });
        if (hit) bad.push([x, y]);
      }
    }
    return { value: bad.length, detail: [`共 ${n} 盏`, ...(bad.length ? [places(bad)] : [])] };
  });
  // R14 B12 R19：石球不挡车行道。
  await check('balls-on-carriageways', () => {
    const b: number[] = paved.balls, bad: [number, number][] = [];
    // (Not the two stubs the balls themselves shut to traffic: 太监弄's and 北局's mouths at 邵磨针巷, whose 路面表 have no
    // lane, beiju.ts beijuBalls / ballShutRoads, B244 第二批. Other gated roads still count.)
    for (let i = 0; i + 1 < b.length; i += 2) if (carriagewayAt(b[i], b[i + 1], 0, (e) => ballShutRoads.has(e.road))) bad.push([b[i], b[i + 1]]);
    return { value: bad.length, detail: [`共 ${b.length / 2} 颗`, ...(bad.length ? [places(bad)] : [])] };
  });
  // B12：牌坊立柱、券门墩不挡车行道。
  const pillars: [number, number][] = [];
  {
    const c = archwayColliders(world);
    for (let i = 0; i + 19 < c.length; i += 20) {
      let x = 0, y = 0;
      for (let k = 0; k < 4; k++) { x += c[i + k * 5]; y += c[i + k * 5 + 1]; }
      pillars.push([x / 4, y / 4]);
    }
  }
  // B244 第三批：太监弄和北局的件互相让开。人民商场两座电梯塔的占地圈里没有招牌、店门洞和雨篷、店家摆的东西、停的车，塔是实心的
  // （人碰得到，绕着走）；太监弄东段的红灯笼离电线杆、路灯宫灯杆、设施 1 m 以上、离竖招牌 1 m 以上；竖招牌离灯杆 1.8 m 以上；东段高杆灯离带披檐的墙 1.9 m 以上。
  await check('tj-bj-clear', () => {
    const bad: [number, number][] = [], why: string[] = [];
    const flag = (x: number, y: number, w: string) => { bad.push([x, y]); if (why.length < 12) why.push(`${w} (${x.toFixed(1)},${y.toFixed(1)})`); };
    const placed = beijuTowers(world), R = TOWER_R;
    const heightAt = (x: number, y: number) => terrain.heightAt(x, y);
    const segD = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L));
      return Math.hypot(px - ax - dx * t, py - ay - dy * t);
    };
    for (const t of placed?.towers ?? []) {
      const S = world.signs;
      // (0.2 m off the glass in plan, B244 第六批: rm-foot2 read 郭师傅运动's board as behind the drum; it is 1.2 m clear along
      // the wall, the camera looks past the drum at a slant.)
      for (let i = 0; i + 7 < S.length; i += 8) if (segD(t.x, t.y, S[i], S[i + 1], S[i + 2], S[i + 3]) < R + 0.2) flag(t.x, t.y, '招牌进塔');
      for (const sh of g.shops.list) {
        // The opening and its awning (0.45 m past it either side, buildings.ts addAwning; 1.7 m out), 0.2 m off the glass
        // (B244 第四批: a white awning's end stood in the glass).
        for (const a of [sh.open0 - 0.45, (sh.open0 + sh.open1) / 2, sh.open1 + 0.45]) for (const d of [0, 0.5, 1.0, 1.7]) {
          const x = sh.cx + sh.ux * a + sh.nx * d, y = sh.cy + sh.uy * a + sh.ny * d;
          if (Math.hypot(x - t.x, y - t.y) < R + 0.2) { flag(t.x, t.y, '店门洞或雨篷贴塔'); break; }
        }
      }
      // Along the wall, no shop opening or board within 1.4 m of its glass: they stand on the fronts past the stone (B244
      // 第七批 rm-foot2: 郭师傅运动 1.2 m off read as inside the glass from up the street).
      if (placed) {
        const { sw, sU, sN } = placed, uw = (x: number, y: number) => [(x - sw[0]) * sU[0] + (y - sw[1]) * sU[1], (x - sw[0]) * sN[0] + (y - sw[1]) * sN[1]];
        for (const sh of g.shops.list) for (const a of [sh.open0, sh.open1]) {
          const [u, w] = uw(sh.cx + sh.ux * a, sh.cy + sh.uy * a);
          if (Math.abs(w) < 0.8 && Math.abs(u - t.u) - R < 1.4) { flag(t.x, t.y, '塔边 1.4 m 内开店门'); break; }
        }
        for (let i = 0; i + 7 < S.length; i += 8) {
          const [ua, wa] = uw(S[i], S[i + 1]), [ub, wb] = uw(S[i + 2], S[i + 3]);
          if (Math.abs(wa) > 0.8 || Math.abs(wb) > 0.8) continue;
          const lo = Math.min(ua, ub), hi = Math.max(ua, ub);
          if (hi > t.u - R - 1.4 && lo < t.u + R + 1.4) flag(t.x, t.y, '塔边 1.4 m 内挂招牌');
        }
      }
      // Behind it, the block's stone down to the pavement, not the facade's painted shop windows (B244 第四批).
      if (placed) {
        const { sw, sU, sN } = placed, clad = beijuCladding(world);
        for (let u = t.u - TOWER_CLEAR; u <= t.u + TOWER_CLEAR; u += 0.1) {
          const x = sw[0] + sU[0] * u, y = sw[1] + sU[1] * u;
          const wall = world.buildings.some((b) => { const p = b.p; for (let k = 0; k < p.length; k += 2) if (segD(x, y, p[k], p[k + 1], p[(k + 2) % p.length], p[(k + 3) % p.length]) < 0.8) return true; return false; });
          if (wall && !clad.some((c) => segD(x, y, c[0], c[1], c[2], c[3]) < 0.85)) { flag(x, y, '塔后露店面贴图'); break; }
        }
        // No wall of shops along 北局 left with none (a painted front and a plain awning the wall's length).
        world.buildings.forEach((b, bi) => {
          const p = b.p, fr = b.fr ?? [];
          for (let k = 0; k + 1 < fr.length; k += 2) {
            if (fr[k + 1] !== 2) continue;
            const e = fr[k], ax = p[e * 2], ay = p[e * 2 + 1], bx = p[(e * 2 + 2) % p.length], by = p[(e * 2 + 3) % p.length];
            const wa = (ax - sw[0]) * sN[0] + (ay - sw[1]) * sN[1], wb = (bx - sw[0]) * sN[0] + (by - sw[1]) * sN[1];
            const ua = (ax - sw[0]) * sU[0] + (ay - sw[1]) * sU[1], ub = (bx - sw[0]) * sU[0] + (by - sw[1]) * sU[1];
            if (Math.abs(wa) > 0.8 || Math.abs(wb) > 0.8 || Math.max(ua, ub) < t.u - TOWER_CLEAR || Math.min(ua, ub) > t.u + TOWER_CLEAR) continue;
            if (Math.hypot(bx - ax, by - ay) >= 2.5 && !(g.shops.onWall(bi, e)?.length)) flag((ax + bx) / 2, (ay + by) / 2, '北局一面墙没有店');
          }
        });
      }
      const f = g.fronts?.colliders ?? [];
      for (let i = 0; i + 4 < f.length; i += 5) if (segD(t.x, t.y, f[i], f[i + 1], f[i + 2], f[i + 3]) < R + 0.12) flag(t.x, t.y, '店家摆的东西进塔');
      const v = world.vehicles;
      for (let i = 0; i + 4 < v.length; i += 5) if (Math.hypot(v[i] - t.x, v[i + 1] - t.y) < R + 0.4) flag(t.x, t.y, '停的车进塔');
      // Solid: someone standing just inside the glass is pushed out (people walk round it, crowd.ts resolveCircle).
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2, p = { x: t.x + Math.cos(a) * (R - 0.2), y: t.y + Math.sin(a) * (R - 0.2) };
        const x0 = p.x, y0 = p.y;
        g.walls.resolveCircle(p, 0.3, heightAt(x0, y0));
        if (Math.hypot(p.x - x0, p.y - y0) < 0.05) { flag(x0, y0, '塔不挡人'); break; }
      }
    }
    const posts: [number, number][] = [];
    for (const [list, st] of [[world.poles ?? [], 4], [world.lamps, 3], [world.lanterns ?? [], 3], [world.amenities ?? [], 5]] as const) for (let i = 0; i + 1 < list.length; i += st) posts.push([list[i], list[i + 1]]);
    const signSpots = taijianSignSpots(world, heightAt);
    const lamps: [number, number][] = [];
    for (const list of [world.lamps, world.lanterns ?? []]) for (let i = 0; i + 1 < list.length; i += 3) lamps.push([list[i], list[i + 1]]);
    const signMid = signSpots.map((sp) => [sp.x + sp.nx * 1.025, sp.y + sp.ny * 1.025] as const);
    for (const [x, y] of signMid) if (lamps.some(([lx, ly]) => Math.hypot(lx - x, ly - y) < 1.8)) flag(x, y, '竖招牌贴着灯杆');
    const L = eastLanternSpots(world, heightAt, g.fronts?.lanterns ?? []);
    for (let i = 0; i + 2 < L.length; i += 3) {
      const x = L[i], y = L[i + 1];
      if (posts.some(([px, py]) => Math.hypot(px - x, py - y) < 1.0)) flag(x, y, '灯笼套在杆上');
      else if (signMid.some(([px, py]) => Math.hypot(px - x, py - y) < 1.0)) flag(x, y, '灯笼贴着竖招牌');
    }
    // The east stretch's tall lamps stand out past the tiled eave over its shops (clearEastEaves).
    const A = world.amenities ?? [];
    for (let i = 0; i + 4 < A.length; i += 5) {
      if (A[i + 3] !== 27 || A[i] < 46 || A[i] > 96 || A[i + 1] < 40 || A[i + 1] > 66) continue;
      for (const b of world.buildings) {
        if (!(b.ev && b.ev & 1) || b.rm) continue;
        const p = b.p;
        for (let k = 0; k < p.length; k += 2) if (segD(A[i], A[i + 1], p[k], p[k + 1], p[(k + 2) % p.length], p[(k + 3) % p.length]) < 1.9) { flag(A[i], A[i + 1], '高杆灯穿披檐'); k = p.length; }
      }
    }
    // The tall lamps' heads (9.8 m up, either way along the pole's facing) over the lane: 1.0 m in plan off every house's
    // roof and eaves (its walls and 0.9 m of eaves: B244 第六批, measured to the walls alone 1.0 m left 0.1 m to an eave
    // edge), off the corner roofs' horns, and off the hanging signs (B244 第四批 tj-ehigh: one head over 华记菜馆's roof).
    const heads = eastTallHeads(world), horns = cornerHorns(world);
    for (const [x, y] of heads) {
      const inHouse = world.buildings.some((b) => { const p = b.p; let ins = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins; });
      const near = world.buildings.some((b) => { const p = b.p; for (let k = 0; k < p.length; k += 2) if (segD(x, y, p[k], p[k + 1], p[(k + 2) % p.length], p[(k + 3) % p.length]) < 1.9) return true; return false; });
      if (inHouse || near) flag(x, y, '高杆灯灯头在屋顶上');
      else if (signMid.some(([sx, sy]) => Math.hypot(sx - x, sy - y) < 1.5)) flag(x, y, '高杆灯灯头碰竖招牌');
      else if (horns.some((h) => segD(x, y, h.foot[0], h.foot[1], h.tip[0], h.tip[1]) < 1.0)) flag(x, y, '高杆灯灯头碰翘角');
    }
    // No hanging sign on 人民商场 (none on its stone in the panoramas; B244 第四批).
    for (const sp of signSpots) {
      const x = sp.x - sp.nx * 1.2, y = sp.y - sp.ny * 1.2;
      if (world.buildings.some((b) => b.rm && (() => { const p = b.p; let ins = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins; })())) flag(sp.x, sp.y, '人民商场挂竖招牌');
    }
    // 宫巷口's corner houses carry their horned roofs (taijian.ts buildCornerRoofs, over the HipGable roofs).
    // 五芳斋's horns and curled eaves (taijian.ts cornerHorns) only on its two wings (太监弄:12, 宫巷:17, hipped roofs), none
    // on 顺记轩 (宫巷:19: a plain flat eave in the panorama, B244 第七批 判官); each horn on its wing's eave line (its walls
    // and 0.9 m of eaves out; at a corner that is 0.9·√2 off the wall's corner) within FACET + 0.5 m of an eave corner; neither horns nor curled eaves where the roof runs
    // into another house's (B244 第六批: horns stood up out of 太监弄:8's and 太监弄:12's roofs where the houses join).
    const roofs = cornerRoofs(world), WUFANG = new Set(['太监弄:12', '宫巷:17']);
    if (roofs.length !== 2 || !roofs.every((r) => WUFANG.has(world.buildings[r.bi].tr ?? ''))) flag(86, 46, `五芳斋四坡顶认出 ${roofs.map((r) => world.buildings[r.bi].tr ?? r.bi).join('、') || '0 栋'}`);
    const eaveCorners = (p: number[]) => {
      const n = p.length / 2, out: [number, number][] = [];
      let area = 0;
      for (let i = 0; i < n; i++) area += p[2 * i] * p[(2 * i + 3) % p.length] - p[(2 * i + 2) % p.length] * p[2 * i + 1];
      const sg = area > 0 ? 1 : -1, nrm = (i: number) => { const ax = p[2 * i], ay = p[2 * i + 1], bx = p[(2 * i + 2) % p.length], by = p[(2 * i + 3) % p.length], l = Math.hypot(bx - ax, by - ay) || 1; return [sg * (by - ay) / l, -sg * (bx - ax) / l]; };
      for (let i = 0; i < n; i++) { const a = nrm((i + n - 1) % n), b = nrm(i), d = 1 + a[0] * b[0] + a[1] * b[1]; if (d > 0.2) out.push([p[2 * i] + (0.9 * (a[0] + b[0])) / d, p[2 * i + 1] + (0.9 * (a[1] + b[1])) / d]); }
      return out;
    };
    const wallD = (p: number[], x: number, y: number) => { let d = Infinity; for (let k = 0; k < p.length; k += 2) d = Math.min(d, segD(x, y, p[k], p[k + 1], p[(k + 2) % p.length], p[(k + 3) % p.length])); return d; };
    const onOther = (bi: number, x: number, y: number, z: number) => world.buildings.some((o, oi) => oi !== bi && o.h >= z - 1 && (() => { const p = o.p; let ins = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } if (ins) return true; return wallD(p, x, y) < 0.9; })());
    let atCorner = 0;
    for (const h of horns) {
      const b = world.buildings[h.bi], [x, y] = h.foot;
      if (!WUFANG.has(b.tr ?? '')) { flag(x, y, `翘角落在 ${b.tr ?? h.bi} 上`); continue; }
      const dc = Math.min(...eaveCorners(b.p).map(([cx, cy]) => Math.hypot(cx - x, cy - y))), dw = wallD(b.p, x, y);
      if (dc > 1.6 + 0.5 || dw < 0.6 || dw > 0.9 * Math.SQRT2 + 0.2) flag(x, y, '翘角不在檐口上、离檐角太远');
      if (dc <= 0.5) atCorner++;
      if (onOther(h.bi, x, y, h.foot[2])) flag(x, y, '翘角插在别家屋面上');
    }
    for (const run of horns.eaves) {
      const q = run[Math.floor(run.length / 2)], bi = roofs.find((r) => wallD(world.buildings[r.bi].p, q[0], q[1]) < 1.2)?.bi ?? -1;
      if (run.some((p) => onOther(bi, p[0], p[1], p[2] - 0.5))) flag(q[0], q[1], '翘起的檐口伸进别家屋面');
    }
    // (五芳斋's free corner at 宫巷口 and the two either side of it round its rounded street corner, B244 第七批.)
    if (horns.length < 3 || atCorner < 1) flag(88, 50, `五芳斋翘角 ${horns.length} 只、檐角上 ${atCorner} 只`);
    // The lantern lamps before the block: both lanterns out of its black band (5.06–5.95 m up against the band's 4.55–5.45 m,
    // BAND_OUT off the wall): B244 第七批 rm-bj, one at 北局 by the west tower stood 1.21 m off the wall, its arm square to it.
    {
      const LN = world.lanterns ?? [];
      const rmWalls = world.buildings.filter((b) => b.rm).map((b) => b.p);
      const wallD = (p: number[], x: number, y: number) => { let d = Infinity; for (let k = 0; k < p.length; k += 2) d = Math.min(d, segD(x, y, p[k], p[k + 1], p[(k + 2) % p.length], p[(k + 3) % p.length])); return d; };
      // (One whose pole stands under the band has the band broken round it, beiju.ts buildBeiju: not counted.)
      for (let i = 0; i + 2 < LN.length; i += 3) if (rmWalls.every((p) => wallD(p, LN[i], LN[i + 1]) >= BAND_OUT + 0.7)) for (const sg of [1, -1]) {
        const x = LN[i] + Math.cos(LN[i + 2]) * sg * LANTERN_HEAD.at, y = LN[i + 1] + Math.sin(LN[i + 2]) * sg * LANTERN_HEAD.at;
        if (rmWalls.some((p) => { for (let k = 0; k < p.length; k += 2) if (segD(x, y, p[k], p[k + 1], p[(k + 2) % p.length], p[(k + 3) % p.length]) < BAND_OUT + LANTERN_HEAD.half) return true; return false; })) { flag(x, y, '灯笼灯头进人民商场黑雨棚带'); break; }
      }
    }
    // The ball rows: straight runs, at most one corner a row, each leg of it a full ball's pitch or more (B244 第四批
    // tj-wmouth: the corner ball stood 1.5 m off both rows, the row turning twice).
    const rows: number[][] = [];
    beijuBalls(world, undefined, rows);
    for (const r of rows) {
      let corners = 0;
      for (let i = 2; i + 3 < r.length; i += 2) {
        const ax = r[i] - r[i - 2], ay = r[i + 1] - r[i - 1], bx = r[i + 2] - r[i], by = r[i + 3] - r[i + 1];
        const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
        const turn = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb || 1))));
        if (turn < 0.35) continue;
        corners++;
        if (la < 1.2 || lb < 1.2) flag(r[i], r[i + 1], '石球拐角太挤');
      }
      if (corners > 1) flag(r[0], r[1], `一排石球拐了 ${corners} 次`);
    }
    return { value: bad.length, detail: [`塔 ${placed?.towers.length ?? 0} 座，东段灯笼 ${L.length / 3} 盏，竖招牌 ${signSpots.length} 块，高杆灯头 ${heads.length} 个，五芳斋四坡顶 ${roofs.length} 栋（翘角 ${horns.length} 只、翘起的檐口 ${horns.eaves.length} 段），石球 ${rows.map((r) => r.length / 2).join('/')} 颗`, ...why, ...(bad.length ? [places(bad)] : [])] };
  });
  // B245：宫巷二级地标的件互相让开，别处不变。牌坊六根柱和两段实墙不压房子、不在车行道、不碰招牌和店门雨篷、不压路灯电线杆设施树
  // 和扫街补的件；乐群社会堂的两座塔、门廊台阶不碰别家楼、不挂别家招牌，门廊里没有杆和设施，台阶停在栏杆前，栏杆不穿楼；北段二楼
  // 外廊不穿招牌、不碰别家楼、不套路灯电线杆。只有一座牌坊画成宫巷牌坊，粉色教堂墙只有这一座和它两座塔，外廊只在 E5 宫巷 20、33。
  // 带自测：把一栋假楼放进牌坊、一块假招牌挂进外廊、一根假杆插进门廊、一座塔挪进别家楼，各自要报出来，报不出来算一处。
  await check('gx-clear', () => {
    // (runsOf: the galleries as drawn on the real map, so a sign added by the self-test is measured against them, not cut round.)
    const gxRun = (W: WorldData, runsOf: GalleryRunT[] = galleryRuns(W)) => {
      const bad: [number, number][] = [], why: string[] = [];
      const flag = (x: number, y: number, w: string) => { bad.push([x, y]); if (why.length < 12) why.push(`${w} (${x.toFixed(1)},${y.toFixed(1)})`); };
      const segD = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
        const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L));
        return Math.hypot(px - ax - dx * t, py - ay - dy * t);
      };
      const inRing = (p: number[], x: number, y: number) => { let ins = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins; };
      const ringD = (p: number[], x: number, y: number) => { if (inRing(p, x, y)) return 0; let d = Infinity; for (let k = 0; k < p.length; k += 2) d = Math.min(d, segD(x, y, p[k], p[k + 1], p[(k + 2) % p.length], p[(k + 3) % p.length])); return d; };
      /** Sample points of a ring: its corners, edge midpoints, centre. */
      const samples = (p: number[]) => { const o: [number, number][] = []; let cx = 0, cy = 0; const n = p.length / 2; for (let k = 0; k < p.length; k += 2) { o.push([p[k], p[k + 1]], [(p[k] + p[(k + 2) % p.length]) / 2, (p[k + 1] + p[(k + 3) % p.length]) / 2]); cx += p[k] / n; cy += p[k + 1] / n; } o.push([cx, cy]); return o; };
      const ringsClose = (a: number[], b: number[], gap: number) => samples(a).some(([x, y]) => ringD(b, x, y) < gap) || samples(b).some(([x, y]) => ringD(a, x, y) < gap);
      const S = W.signs ?? [];
      const signNear = (p: number[], gap: number) => { for (let i = 0; i + 7 < S.length; i += 8) for (const k of [0, 0.5, 1]) { const x = S[i] + (S[i + 2] - S[i]) * k, y = S[i + 1] + (S[i + 3] - S[i + 1]) * k; if (ringD(p, x, y) < gap) return [x, y]; } return null; };
      const posts: [number, number][] = [];
      for (const [list, st] of [[W.poles ?? [], 4], [W.lamps, 3], [W.lanterns ?? [], 3], [W.amenities ?? [], 5]] as const) for (let i = 0; i + 1 < list.length; i += st) posts.push([list[i], list[i + 1]]);
      const trees: [number, number][] = [];
      for (let i = 0; i + 1 < W.trees.length; i += TREE_STRIDE) trees.push([W.trees[i], W.trees[i + 1]]);
      const F = W.finds ?? [];
      // 牌坊.
      const nGate = gongxiangGateCount(W);
      if (nGate !== 1) flag(0, 0, `画成宫巷牌坊的 ${nGate} 座（要 1 座）`);
      for (const piece of gongxiangPieces(W)) {
        const [cx, cy] = samples(piece).at(-1)!;
        W.buildings.forEach((b) => { if (ringsClose(piece, b.p, 0.3)) flag(cx, cy, '牌坊压房子'); });
        if (samples(piece).some(([x, y]) => carriagewayAt(x, y, 0))) flag(cx, cy, '牌坊在车行道上');
        const sg = signNear(piece, 0.3);
        if (sg) flag(sg[0], sg[1], '牌坊碰招牌');
        for (const [x, y] of posts) if (ringD(piece, x, y) < 0.4) flag(x, y, '牌坊压杆或设施');
        for (const [x, y] of trees) if (ringD(piece, x, y) < 0.5) flag(x, y, '牌坊压树');
        for (let i = 0; i + FIND_STRIDE - 1 < F.length; i += FIND_STRIDE) for (const k of [0, 0.25, 0.5, 0.75, 1]) { const x = F[i] + (F[i + 2] - F[i]) * k, y = F[i + 1] + (F[i + 3] - F[i + 1]) * k; if (ringD(piece, x, y) < 0.2) { flag(x, y, '牌坊压扫街补的件'); break; } }
        for (const sh of g.shops?.list ?? []) for (const a of [sh.open0 - 0.45, (sh.open0 + sh.open1) / 2, sh.open1 + 0.45]) for (const d of [0, 0.85, 1.7]) {
          const x = sh.cx + sh.ux * a + sh.nx * d, y = sh.cy + sh.uy * a + sh.ny * d;
          if (W === world && ringD(piece, x, y) < 0.2) flag(x, y, '牌坊碰店门或雨篷');
        }
      }
      // 乐群社会堂.
      const pinks = W.buildings.filter((b) => b.lm === CivicLook.ChurchPink).length, pinkTowers = W.buildings.filter((b) => b.lm === CivicLook.Tower && b.lmf === 1).length;
      if (pinks !== 1 || pinkTowers !== 2) flag(0, 0, `粉色教堂 ${pinks} 栋、粉塔 ${pinkTowers} 座（要 1、2）`);
      const c = churchFront(W), porch = porchRing(W);
      if (!c || !porch) flag(0, 0, '乐群社会堂正面没找到');
      else {
        const own = new Set(W.buildings.filter((b) => b.lm === CivicLook.ChurchPink || (b.lm === CivicLook.Tower && b.lmf === 1)));
        const towers = W.buildings.filter((b) => b.lm === CivicLook.Tower && b.lmf === 1);
        for (const part of [...towers.map((b) => b.p), porch]) {
          const [cx, cy] = samples(part).at(-1)!;
          for (const b of W.buildings) if (!own.has(b) && ringsClose(part, b.p, 0.2)) flag(cx, cy, '教堂塔或门廊碰别家楼');
          const sg = signNear(part, 0.4);
          if (sg) flag(sg[0], sg[1], '教堂塔或门廊碰招牌');
        }
        for (const [x, y] of [...posts, ...trees]) if (ringD(porch, x, y) < 0.4) flag(x, y, '门廊台阶上有杆、设施或树');
        let rail = 0;
        for (let i = 0; i + FIND_STRIDE - 1 < F.length; i += FIND_STRIDE) {
          if (F[i + 4] !== FindKind.LowWall || F[i + 5] !== 3) continue;
          rail++;
          for (const k of [0, 0.25, 0.5, 0.75, 1]) {
            const x = F[i] + (F[i + 2] - F[i]) * k, y = F[i + 1] + (F[i + 3] - F[i + 1]) * k;
            if (W.buildings.some((b) => ringD(b.p, x, y) < 0.15)) { flag(x, y, '教堂栏杆穿楼'); break; }
            if (ringD(porch, x, y) < 0.15) { flag(x, y, '台阶伸进栏杆'); break; }
          }
        }
        if (!rail) flag(c.ax, c.ay, '教堂前没有粉柱铁栏杆');
      }
      // 北段外廊.
      const runs = runsOf;
      const rows = new Set(runs.map((r) => W.buildings[r.bi].tr));
      if (rows.size !== 2 || runs.some((r) => W.buildings[r.bi].tc !== 'E5')) flag(0, 0, `外廊在 ${[...rows].join('、') || '没有楼'}（要 E5 宫巷:20、宫巷:33）`);
      for (const r of runs) {
        const D = GALLERY.depth + 0.1;
        const P = (t: number, n: number) => [r.ax + r.ux * t + r.nx * n, r.ay + r.uy * t + r.ny * n];
        const ring = [...P(r.t0, 0.05), ...P(r.t1, 0.05), ...P(r.t1, D), ...P(r.t0, D)];
        const [mx, my] = P((r.t0 + r.t1) / 2, D / 2);
        for (let i = 0; i + 7 < S.length; i += 8) {
          const z0 = S[i + 4], z1 = z0 + S[i + 5];
          if (z1 <= GALLERY.floor - 0.16 || z0 >= GALLERY.floor + GALLERY.rail) continue;
          for (const k of [0, 0.5, 1]) { const x = S[i] + (S[i + 2] - S[i]) * k, y = S[i + 1] + (S[i + 3] - S[i + 1]) * k; if (inRing(ring, x, y)) { flag(x, y, '外廊穿招牌'); break; } }
        }
        W.buildings.forEach((b, bi) => { if (bi !== r.bi && ringsClose(ring, b.p, 0.15)) flag(mx, my, '外廊碰别家楼'); });
        for (const [x, y] of posts) if (ringD(ring, x, y) < 0.3) flag(x, y, '外廊套着杆或设施');
      }
      // 第二批：塔顶只这两座（b.tf）；粉店只一栋；翘檐只在北段两排、翘角不伸到别家楼上。
      const tf = W.buildings.filter((b) => b.tf).length;
      if (tf !== 2) flag(0, 0, `平顶塔 ${tf} 座（要 2）`);
      const shops = W.buildings.filter((b) => isChurchShop(b)).length;
      if (shops !== 1) flag(0, 0, `粉色小店 ${shops} 栋（要 E6 宫巷:18 一栋）`);
      const curls = northCurls(W), curlRows = new Set(curls.map((r) => W.buildings[r.bi].tr));
      if (curls.length !== 2 || W.buildings.filter((b) => isNorthRow(b)).length !== 2) flag(0, 0, `翘檐的楼 ${curls.length} 栋、${[...curlRows].join('、')}（要 E5 宫巷:20、33）`);
      for (const r of curls) {
        if (!r.tips.length) flag(W.buildings[r.bi].p[0], W.buildings[r.bi].p[1], `${W.buildings[r.bi].tr} 一个翘起的屋角也没有`);
        for (const t of r.tips) W.buildings.forEach((b, bi) => { if (bi !== r.bi && ringD(b.p, t.tip[0], t.tip[1]) < 0.3) flag(t.tip[0], t.tip[1], '翘角伸到别家楼上'); });
      }
      // 教堂莲目巷面的方窗：窗外 0.2 m 不在别家楼里，0.4 m 内没有招牌。
      for (const w of sideWindows(W)) {
        const x = w.ox + w.ux * w.t + w.nx * 0.2, y = w.oy + w.uy * w.t + w.ny * 0.2;
        if (W.buildings.some((b) => b.lm !== CivicLook.ChurchPink && !(b.lm === CivicLook.Tower && b.lmf === 1) && inRing(b.p, x, y))) flag(x, y, '教堂侧窗开进别家楼');
        if (signNear([x - 0.6, y - 0.6, x + 0.6, y - 0.6, x + 0.6, y + 0.6, x - 0.6, y + 0.6], 0.4)) flag(x, y, '教堂侧窗碰招牌');
      }
      // 南段东边停的车：在路边车位里（离路中线 half−2.2 到 half−0.9）、不压树杆设施和楼、互不重叠，至少 5 辆。
      const m = gongxiangMouth(W);
      if (!m) flag(0, 0, '宫巷南口没找到');
      else {
        const V = W.vehicles, cars: [number, number, number][] = [];
        for (let i = 0; i + 4 < V.length; i += 5) {
          const dx = V[i] - m.x, dy = V[i + 1] - m.y, t = dx * m.ux + dy * m.uy, o = dx * m.nx + dy * m.ny;
          if (t > -1 && t < 75 && o > 2 && o < m.half + 1) cars.push([V[i], V[i + 1], V[i + 2]]);
        }
        if (cars.length < 5) flag(m.x, m.y, `南段东边只停了 ${cars.length} 辆车（要 5 辆以上）`);
        cars.forEach(([x, y, a], k) => {
          const o = (x - m.x) * m.nx + (y - m.y) * m.ny;
          if (o < m.half - 2.2 || o > m.half - 0.9) flag(x, y, `停的车不在车位里（离中线 ${o.toFixed(2)} m）`);
          const ca = Math.cos(a), sa = Math.sin(a), inCar = (px: number, py: number, pad: number) => { const u = (px - x) * ca + (py - y) * sa, v = -(px - x) * sa + (py - y) * ca; return Math.abs(u) < 2.35 + pad && Math.abs(v) < 0.9 + pad; };
          for (const [px, py] of [...posts, ...trees]) if (inCar(px, py, 0.15)) flag(px, py, '停的车压树、杆或设施');
          for (const [u, v] of [[2.3, 0.85], [2.3, -0.85], [-2.3, 0.85], [-2.3, -0.85], [0, 0]]) { const px = x + ca * u - sa * v, py = y + sa * u + ca * v; if (W.buildings.some((b) => inRing(b.p, px, py))) { flag(px, py, '停的车压楼'); break; } }
          cars.forEach(([x2, y2], j) => { if (j > k && Math.hypot(x2 - x, y2 - y) < 4.8) flag(x, y, '停的车互相重叠'); });
        });
        // 单行线牌：不在车行道上，离杆、设施、树、停的车至少 0.5 m。
        const at = oneWaySignAt(W)!;
        if (carriagewayAt(at[0], at[1], 0)) flag(at[0], at[1], '单行线牌在车行道上');
        for (const [x, y] of [...posts, ...trees]) if (Math.hypot(x - at[0], y - at[1]) < 0.5) flag(x, y, '单行线牌碰杆、设施或树');
        for (const [x, y] of cars) if (Math.hypot(x - at[0], y - at[1]) < 1.6) flag(x, y, '单行线牌碰停的车');
        void ONE_WAY_SIGN;
        // 口上的菱形嵌石：整块在宫巷的路面里，不伸进干将路的车道（离干将东路中线超过半宽）。
        const gj = W.names.indexOf('干将东路');
        for (const [x, y] of mouthPanel(W)) {
          if ((x - m.x) * m.nx + (y - m.y) * m.ny > m.half) flag(x, y, '菱形嵌石伸出宫巷路面');
          for (const r of W.roads) if (r.n === gj) for (let k = 0; k + 3 < r.p.length; k += 2) if (segD(x, y, r.p[k], r.p[k + 1], r.p[k + 2], r.p[k + 3]) < r.w / 2) { flag(x, y, '菱形嵌石伸进干将路'); break; }
        }
      }
      // 指路牌：每块的字是「左|直|右」，不是路名牌的「名|拼音|ns」，不全空；不同的字不超过图集的格数（超了就落回机柜面）。
      const A = W.amenities ?? [], T = W.kitTexts ?? [], gt = guideTexts(W), faces = new Set<string>();
      for (let i = 0; i + 4 < A.length; i += 5) {
        if (A[i + 3] !== Amenity.Guide) continue;
        const t = gt.get(i / 5) ?? T[A[i + 4]] ?? '', parts = t.split('|');
        faces.add(t);
        if (parts.length !== 3 || /^(ns|ew)$/.test(parts[2])) flag(A[i], A[i + 1], `指路牌写的是路名牌的字「${t}」`);
        else if (!parts.some((q) => q)) flag(A[i], A[i + 1], '指路牌一个路名也没有');
      }
      if (faces.size > GUIDE_CELLS.cols * GUIDE_CELLS.rows) flag(0, 0, `指路牌 ${faces.size} 种字，图集只有 ${GUIDE_CELLS.cols * GUIDE_CELLS.rows} 格`);
      return { bad, why, runs: runs.length, pieces: gongxiangPieces(W).length, faces: faces.size, tips: curls.map((r) => `${W.buildings[r.bi].tr} ${r.tips.length}`).join('、'), windows: sideWindows(W).length };
    };
    const real = gxRun(world);
    // 自测：故意改坏四处，每处都要报。
    const tests: [string, () => WorldData][] = [];
    const pieces = gongxiangPieces(world), runs = galleryRuns(world), porch = porchRing(world);
    if (pieces.length) { const p = pieces[2]; tests.push(['假楼放进牌坊', () => ({ ...world, buildings: [...world.buildings, { p: p.map((v, k) => v + (k % 2 ? 0.1 : 0.1)), h: 6 } as WorldData['buildings'][number]] })]); }
    if (runs.length) { const r = runs[0], t = (r.t0 + r.t1) / 2; tests.push(['假招牌挂进外廊', () => ({ ...world, signs: [...(world.signs ?? []), r.ax + r.ux * t, r.ay + r.uy * t, r.ax + r.ux * t + r.nx * 0.5, r.ay + r.uy * t + r.ny * 0.5, 2.9, 1.6, 0, 0] })]); }
    if (porch) tests.push(['假杆插进门廊', () => ({ ...world, poles: [...(world.poles ?? []), (porch[0] + porch[4]) / 2, (porch[1] + porch[5]) / 2, 0, 0] })]);
    { const ti = world.buildings.findIndex((b) => b.lm === CivicLook.Tower && b.lmf === 1), other = world.buildings.find((b) => b.tr === '宫巷:18' && b.tc === 'E6');
      if (ti >= 0 && other) { const t = world.buildings[ti], dx = other.p[0] - t.p[0], dy = other.p[1] - t.p[1]; tests.push(['塔挪进别家楼', () => ({ ...world, buildings: world.buildings.map((b, i) => (i === ti ? { ...b, p: b.p.map((v, k) => v + (k % 2 ? dy : dx)) } : b)) })]); } }
    // 第二批的自测：多一座平顶塔、北段之外多一排翘檐、翘角底下塞一栋矮楼、停的车边上种一棵树、单行线牌底下插一根杆、
    // 一块指路牌一个路名也没有。
    { const t = world.buildings.find((b) => b.tf); if (t) tests.push(['多一座平顶塔', () => ({ ...world, buildings: [...world.buildings, { ...t, p: t.p.map((v, k) => v + (k % 2 ? 30 : 30)) }] })]); }
    { const r = world.buildings.find((b) => isNorthRow(b)); if (r) tests.push(['北段之外多一排翘檐', () => ({ ...world, buildings: [...world.buildings, { ...r, p: r.p.map((v, k) => v + (k % 2 ? 40 : 40)), g: r.g ? ([r.g[0] + 40, r.g[1] + 40, r.g[2], r.g[3], r.g[4], r.g[5]] as typeof r.g) : r.g }] })]); }
    { const tip = northCurls(world)[0]?.tips[0]?.tip; if (tip) tests.push(['翘角底下塞一栋矮楼', () => ({ ...world, buildings: [...world.buildings, { p: [tip[0] - 0.2, tip[1] - 0.2, tip[0] + 0.2, tip[1] - 0.2, tip[0] + 0.2, tip[1] + 0.2, tip[0] - 0.2, tip[1] + 0.2], h: 2.5 } as WorldData['buildings'][number]] })]); }
    { const m = gongxiangMouth(world); const V = world.vehicles; let car: number[] | null = null;
      if (m) for (let i = 0; i + 4 < V.length && !car; i += 5) { const dx = V[i] - m.x, dy = V[i + 1] - m.y, t = dx * m.ux + dy * m.uy, o = dx * m.nx + dy * m.ny; if (t > -1 && t < 75 && o > 2 && o < m.half + 1) car = [V[i], V[i + 1]]; }
      if (car) { const c = car; tests.push(['停的车边上种一棵树', () => ({ ...world, trees: [...world.trees, c[0] + 0.3, c[1], 1, 0, ...new Array(Math.max(0, TREE_STRIDE - 4)).fill(0)] })]); } }
    { const at = oneWaySignAt(world); if (at) tests.push(['单行线牌底下插一根杆', () => ({ ...world, poles: [...(world.poles ?? []), at[0] + 0.2, at[1], 0, 0] })]); }
    { const A = world.amenities ?? [], i = A.findIndex((v, k) => k % 5 === 3 && v === Amenity.Guide);
      if (i >= 0) tests.push(['指路牌一个路名也没有', () => { const T = [...(world.kitTexts ?? []), '||'], B = [...A]; B[i + 1] = T.length - 1; return { ...world, kitTexts: T, amenities: B }; }]); }
    { const pc = mouthPanel(world), gj = world.names.indexOf('干将东路');
      if (pc.length && gj >= 0) { const [x, y] = pc[0]; tests.push(['干将路挪到嵌石上', () => ({ ...world, roads: [...world.roads, { ...world.roads.find((r) => r.n === gj)!, p: [x - 3, y, x + 3, y], w: 2 }] })]); } }
    { const w = sideWindows(world)[0];
      if (w) { const x = w.ox + w.ux * w.t + w.nx * 0.2, y = w.oy + w.uy * w.t + w.ny * 0.2; tests.push(['侧窗外塞一栋楼', () => ({ ...world, buildings: [...world.buildings, { p: [x - 0.3, y - 0.3, x + 0.3, y - 0.3, x + 0.3, y + 0.3, x - 0.3, y + 0.3], h: 4 } as WorldData['buildings'][number]] })]); } }
    const missed: string[] = [];
    for (const [name, make] of tests) { const before = real.bad.length, r = gxRun(make(), runs); if (r.bad.length <= before) missed.push(name); }
    if (tests.length < 12) missed.push(`自测只摆出 ${tests.length} 项（要 12 项）`);
    const value = real.bad.length + missed.length;
    return { value, detail: [`牌坊件 ${real.pieces} 块，外廊 ${real.runs} 段，翘角 ${real.tips}，侧窗 ${real.windows}，指路牌 ${real.faces} 种字，自测 ${tests.length - missed.length}/${tests.length} 项报出`, ...real.why, ...missed.map((m) => `自测没报：${m}`), ...(real.bad.length ? [places(real.bad)] : [])] };
  });
  // B246：怡园沿人民路的件互相让开、别处不变。门屋里没有园墙（长墙停在门屋南头、接得上）；怡园这段园墙不叠画；只有人民路 40 那栋
  // 表楼让给门屋；长墙南头转角、北边矮墙、黑铁花栏、路缘绿篱和绿铁栏不碰别家楼、招牌、杆树设施，不在车行道上；绿篱后人行道
  // 留得出 1.8 m，绿篱里没有停的车；漏窗花格各不同。带自测：假楼放进北边矮墙、假招牌挂到黑铁花栏、假杆插进绿篱、长墙上叠一道
  // 园墙、园墙伸进门屋、多一栋人民路 40、停的车压进绿篱，各自要报，报不出算一处。
  await check('yy-clear', () => {
    const yyRun = (W: WorldData) => {
      const bad: [number, number][] = [], why: string[] = [];
      const flag = (x: number, y: number, w: string) => { bad.push([x, y]); if (why.length < 12) why.push(`${w} (${x.toFixed(1)},${y.toFixed(1)})`); };
      const p = yiyuanPlan(W);
      if (!p) { flag(0, 0, '怡园大门没找到'); return { bad, why, wins: 0, rings: 0 }; }
      const f = p.f, uw = (x: number, y: number) => { const dx = x - f.ox, dy = y - f.oy; return [dx * f.ux + dy * f.uy, -dx * f.uy + dy * f.ux]; };
      const segD = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
        const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L));
        return Math.hypot(px - ax - dx * t, py - ay - dy * t);
      };
      const inRing = (r: number[], x: number, y: number) => { let ins = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins; };
      const ringD = (r: number[], x: number, y: number) => { if (inRing(r, x, y)) return 0; let d = Infinity; for (let k = 0; k < r.length; k += 2) d = Math.min(d, segD(x, y, r[k], r[k + 1], r[(k + 2) % r.length], r[(k + 3) % r.length])); return d; };
      const samples = (r: number[]) => { const o: [number, number][] = []; for (let k = 0; k < r.length; k += 2) for (const t of [0, 0.25, 0.5, 0.75]) o.push([r[k] + (r[(k + 2) % r.length] - r[k]) * t, r[k + 1] + (r[(k + 3) % r.length] - r[k + 1]) * t]); return o; };
      const ringsClose = (a: number[], b: number[], gap: number) => samples(a).some(([x, y]) => ringD(b, x, y) < gap) || samples(b).some(([x, y]) => ringD(a, x, y) < gap);
      const runs = W.gardenWalls ?? [];
      // 门屋里没有园墙；长墙的头接到门屋南头。
      for (const w of runs) for (let k = 0; k + 3 < w.length; k += 2) for (const t of [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]) {
        const x = w[k] + (w[k + 2] - w[k]) * t, y = w[k + 1] + (w[k + 3] - w[k + 1]) * t, [u, ww] = uw(x, y);
        if (u > p.south + 0.25 && u < p.north && ww > -0.6 && ww < 0.5) { flag(x, y, '园墙伸进门屋'); break; }
      }
      let end = -Infinity;
      for (const wi of p.wallRuns) { const w = runs[wi]; for (let k = 0; k + 1 < w.length; k += 2) end = Math.max(end, uw(w[k], w[k + 1])[0]); }
      if (!p.wallRuns.size) flag(f.ox, f.oy, '门屋南边没有长墙');
      else if (Math.abs(end - p.south) > 0.3) flag(f.ox, f.oy, `长墙停在门屋南头外 ${(p.south - end).toFixed(2)} m`);
      // 怡园 40 m 内的园墙不叠画（两段相距 0.3 m 内、顺着走 1 m 以上）。
      const segs: [number, number, number, number, number][] = [];
      runs.forEach((w, wi) => { for (let k = 0; k + 3 < w.length; k += 2) if (Math.hypot(w[k] - f.ox, w[k + 1] - f.oy) < 40) segs.push([wi, w[k], w[k + 1], w[k + 2], w[k + 3]]); });
      for (const a of segs) {
        const L = Math.hypot(a[3] - a[1], a[4] - a[2]), n = Math.max(1, Math.ceil(L / 0.25));
        for (const b of segs) {
          if (b[0] <= a[0]) continue;
          let along = 0;
          for (let i = 0; i <= n; i++) { const x = a[1] + ((a[3] - a[1]) * i) / n, y = a[2] + ((a[4] - a[2]) * i) / n; if (segD(x, y, b[1], b[2], b[3], b[4]) < 0.3) along += L / n; }
          if (along >= 1) { flag((a[1] + a[3]) / 2, (a[2] + a[4]) / 2, `园墙叠画 ${along.toFixed(1)} m`); }
        }
      }
      // 只有人民路 40 那栋表楼让给门屋。
      const houses = W.buildings.filter((b) => b.tc === 'D6' && b.tr === '人民路:40').length;
      if (houses !== 1 || p.house < 0) flag(f.ox, f.oy, `人民路 40 的表楼 ${houses} 栋（要 1 栋）`);
      // 新件不碰别家楼、招牌、杆树设施，不在车行道上。
      const posts: [number, number][] = [];
      for (const [list, st] of [[W.poles ?? [], 4], [W.lamps, 3], [W.lanterns ?? [], 3], [W.amenities ?? [], 5]] as const) for (let i = 0; i + 1 < list.length; i += st) posts.push([list[i], list[i + 1]]);
      for (let i = 0; i + 1 < W.trees.length; i += TREE_STRIDE) posts.push([W.trees[i], W.trees[i + 1]]);
      const S = W.signs ?? [];
      const rings = yiyuanRings(W);
      for (const { name, ring, own } of rings) {
        const [cx, cy] = [ring.filter((_, k) => k % 2 === 0).reduce((a, b) => a + b, 0) / (ring.length / 2), ring.filter((_, k) => k % 2 === 1).reduce((a, b) => a + b, 0) / (ring.length / 2)];
        W.buildings.forEach((b, bi) => { if (bi !== p.house && bi !== own && ringsClose(ring, b.p, 0.08)) flag(cx, cy, `${name}碰别家楼`); });
        // (B246 第二批) 卡萨帝的退进三楼站在自己楼顶上，不出楼的地界。
        if (own !== undefined && name === '卡萨帝三楼' && samples(ring).some(([x, y]) => ringD(W.buildings[own].p, x, y) > 0.5)) flag(cx, cy, `${name}出了自家楼的地界`);
        for (let i = 0; i + 7 < S.length; i += 8) for (const t of [0, 0.5, 1]) { const x = S[i] + (S[i + 2] - S[i]) * t, y = S[i + 1] + (S[i + 3] - S[i + 1]) * t; if (ringD(ring, x, y) < 0.3) { flag(x, y, `${name}碰招牌`); break; } }
        // (The long wall stands among the garden's own trees: only what is in front of it, on the street side.)
        for (const [x, y] of posts) if (ringD(ring, x, y) < 0.3 && (name !== '长墙' && name !== '门屋' || uw(x, y)[1] < 0)) flag(x, y, `${name}压杆、设施或树`);
        if (samples(ring).some(([x, y]) => carriagewayAt(x, y, 0))) flag(cx, cy, `${name}在车行道上`);
      }
      // 路缘绿篱：后面人行道留 1.8 m，绿篱里没有停的车。
      const k = kerbStrip(p);
      if (k) {
        if (-(k.rail + 0.04) < 1.8) flag(...at(k.u0, k.rail), `绿篱后人行道只剩 ${(-(k.rail + 0.04)).toFixed(2)} m`);
        const hedge = rings.find((r) => r.name === '绿篱')!.ring, V = W.vehicles;
        for (let i = 0; i + 4 < V.length; i += 5) if (ringD(hedge, V[i], V[i + 1]) < 0.6) flag(V[i], V[i + 1], '停的车压进绿篱');
        // (B246 第二轮盲看) 绿篱绿栏和小院黑铁花栏首尾相接，不在同一段人行道上并排。
        if (p.yardEnd - p.north > 2 && k.u1 > p.north + 0.05) flag(...at(p.north, k.rail), `绿篱绿栏伸过门屋北头 ${(k.u1 - p.north).toFixed(1)} m，和黑铁花栏并排`);
      }
      // 漏窗花格各不同。
      const wins = yiyuanWindows(W), cells = new Set(wins.map((w) => w.cell));
      if (cells.size !== wins.length) flag(f.ox, f.oy, `漏窗 ${wins.length} 扇只有 ${cells.size} 种花格`);
      if (wins.length < 6) flag(f.ox, f.oy, `漏窗只有 ${wins.length} 扇`);
      // (B246 第二批) 长墙漏窗照现实比例：相邻中距是勒脚到枋子之间白墙高的 0.8–1.1 倍，窗连框宽是中距的 0.4–0.6；最北一扇离门屋
      // 留出门牌的地方。
      for (const why of windowSpacing(wins.filter((w) => w.long), p.south, uw)) flag(f.ox, f.oy, why);
      // (B246 第二批) 压顶连续：别的园墙顶头接到长墙上的，墙身、压顶和压顶的收头都不过长墙中线（原来 gw88 的收头从街面一侧穿出来，
      // 切开压顶成黑三角）。
      const segL = longSegments(W, p);
      runs.forEach((w0, wi) => {
        if (p.wallRuns.has(wi) || w0.length < 4) return;
        const w = yiyuanTrim(W, w0);
        for (const [e, nb] of [[0, 2], [w.length - 2, w.length - 4]]) {
          const ex = w[e], ey = w[e + 1], L = Math.hypot(ex - w[nb], ey - w[nb + 1]) || 1, dx = (ex - w[nb]) / L, dy = (ey - w[nb + 1]) / L;
          for (const g of segL) {
            const sOf = (x: number, y: number) => (x - g.ax) * g.nx + (y - g.ay) * g.ny, aOf = (x: number, y: number) => (x - g.ax) * g.dx + (y - g.ay) * g.dy;
            if (Math.abs(sOf(ex, ey)) > 1.2 || aOf(ex, ey) < -0.5 || aOf(ex, ey) > g.len + 0.5) continue;
            // The coping runs 0.15 m past the end (gardenWalls.ts coping).
            const tx = ex + dx * 0.15, ty = ey + dy * 0.15;
            if (sOf(tx, ty) < -0.02 || sOf(ex, ey) < 0) { flag(ex, ey, `园墙 ${wi} 的头穿过长墙、切开压顶`); break; }
          }
        }
      });
      return { bad, why, wins: wins.length, rings: rings.length };
      function at(u: number, w: number): [number, number] { return [f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w]; }
    };
    const real = yyRun(world);
    const tests: [string, () => WorldData][] = [];
    const p = yiyuanPlan(world);
    if (p) {
      const f = p.f, at = (u: number, w: number) => [f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w];
      const sq = (u: number, w: number, r: number) => [...at(u - r, w - r), ...at(u + r, w - r), ...at(u + r, w + r), ...at(u - r, w + r)];
      const ym = (p.north + p.yardEnd) / 2, k = kerbStrip(p);
      tests.push(['假楼放进北边矮墙', () => ({ ...world, buildings: [...world.buildings, { p: sq(ym, YY.yard.back, 0.4), h: 6 } as WorldData['buildings'][number]] })]);
      tests.push(['假招牌挂到黑铁花栏', () => ({ ...world, signs: [...(world.signs ?? []), ...at(ym - 0.5, YY.fence.w - 0.1), ...at(ym + 0.5, YY.fence.w - 0.1), 2, 0.8, 0, 0] })]);
      if (k) tests.push(['假杆插进绿篱', () => ({ ...world, poles: [...(world.poles ?? []), ...at((k.u0 + k.u1) / 2, (k.hedge0 + k.hedge1) / 2), 0, 0] })]);
      const lw = [...p.wallRuns][0];
      if (lw !== undefined) tests.push(['长墙上叠一道园墙', () => ({ ...world, gardenWalls: [...(world.gardenWalls ?? []), world.gardenWalls![lw].map((v, i) => v + (i % 2 ? 0.05 : 0.05))] })]);
      tests.push(['园墙伸进门屋', () => ({ ...world, gardenWalls: [...(world.gardenWalls ?? []), [...at(-3, 0.2), ...at(1, 0.2)]] })]);
      { const h = world.buildings[p.house]; if (h) tests.push(['多一栋人民路 40', () => ({ ...world, buildings: [...world.buildings, { ...h, p: h.p.map((v, i) => v + (i % 2 ? 60 : 60)) }] })]); }
      if (k) tests.push(['停的车压进绿篱', () => ({ ...world, vehicles: [...world.vehicles, ...at((k.u0 + k.u1) / 2, (k.hedge0 + k.hedge1) / 2), 0, 3, 0] })]);
      // (B246 第二批) 一道园墙从园里穿过长墙到街面一侧。
      tests.push(['园墙穿过长墙', () => ({ ...world, gardenWalls: [...(world.gardenWalls ?? []), [...at(-10, 4), ...at(-10, -0.9)]] })]);
      // (B246 第二批) 卡萨帝招牌带前又挂一块招牌。
      { const band = yiyuanRings(world).find((r) => r.name === '卡萨帝招牌带');
        if (band) { const [x0, y0, x1, y1] = band.ring; tests.push(['假招牌挂到卡萨帝招牌带', () => ({ ...world, signs: [...(world.signs ?? []), x0 + (x1 - x0) * 0.3, y0 + (y1 - y0) * 0.3, x0 + (x1 - x0) * 0.6, y0 + (y1 - y0) * 0.6, 3.4, 0.8, 0, 0] })]); } }
    }
    const missed: string[] = [];
    for (const [name, make] of tests) { const r = yyRun(make()); if (r.bad.length <= real.bad.length) missed.push(name); }
    // (B246 第二批) 漏窗间距的量法本身：照第一批的 3.86 m 中距、1.15 m 宽摆的一排要报，照现实摆的一排不报。
    if (p) {
      const H = YY.wall.body - YY.wall.plinth, uw0 = (x: number, y: number) => [x, y], row = (pitch: number, side: number) => Array.from({ length: 6 }, (_, i) => ({ x: p.south - 2 - i * pitch, y: 0, cell: i, long: true, side }));
      if (!windowSpacing(row(3.86, 1.15), p.south, uw0).length) missed.push('第一批那样稀、大的漏窗');
      if (windowSpacing(row(0.94 * H, 0.47 * H), p.south, uw0).length) missed.push('照现实比例的漏窗也报了');
    }
    if (tests.length < 9) missed.push(`自测只摆出 ${tests.length} 项（要 9 项）`);
    return { value: real.bad.length + missed.length, detail: [`件 ${real.rings} 块，漏窗 ${real.wins} 扇，自测 ${tests.length - missed.length}/${tests.length} 项报出`, ...real.why, ...missed.map((m) => `自测没报：${m}`), ...(real.bad.length ? [places(real.bad)] : [])] };
  });
  await check('archway-posts', () => {
    const bad = pillars.filter(([x, y]) => carriagewayAt(x, y, 0));
    return { value: bad.length, detail: [`共 ${pillars.length} 根`, ...(bad.length ? [places(bad)] : [])] };
  });

  return results;
}

/** A point `offset` to the right of a polyline at distance s along it. */
function sampleSide(line: { pts: number[]; cum: number[] }, s: number, offset: number, out: number[]): void {
  const p = line.pts, c = line.cum;
  let i = 0;
  while (i + 2 < c.length && c[i + 1] < s) i++;
  const len = c[i + 1] - c[i] || 1, f = Math.min(Math.max((s - c[i]) / len, 0), 1);
  const dx = (p[i * 2 + 2] - p[i * 2]) / len, dy = (p[i * 2 + 3] - p[i * 2 + 1]) / len;
  out[0] = p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * f + dy * offset;
  out[1] = p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * f - dx * offset;
}

/**
 * 怡园's long wall windows against the real ones (wall_2016_h270_z60, wall_2022-09_h247_z50; B246 第二批): one middle to
 * the next 0.8–1.1 of the white between the plinth and the 枋子, a window with its frame 0.4–0.6 of that, the one nearest
 * the gate house far enough off it for the number plate. What is wrong, as lines; uw takes a window to the gate's (u, w).
 */
function windowSpacing(wins: { x: number; y: number; side?: number }[], south: number, uw: (x: number, y: number) => number[]): string[] {
  const H = YY.wall.body - YY.wall.plinth, out: string[] = [];
  const us = wins.map((w) => uw(w.x, w.y)[0]).sort((a, b) => a - b);
  for (let i = 1; i < us.length; i++) {
    const d = us[i] - us[i - 1];
    if (d < 0.8 * H || d > 1.1 * H) { out.push(`漏窗中距 ${d.toFixed(2)} m，是白墙高 ${H.toFixed(2)} m 的 ${(d / H).toFixed(2)} 倍（要 0.8–1.1）`); break; }
  }
  const side = wins[0]?.side ?? YY.win.size + 2 * YY.win.frame, pitch = us.length > 1 ? (us.at(-1)! - us[0]) / (us.length - 1) : 0;
  if (pitch && (side / pitch < 0.4 || side / pitch > 0.6)) out.push(`漏窗连框宽 ${side.toFixed(2)} m，是中距的 ${(side / pitch).toFixed(2)}（要 0.4–0.6）`);
  if (us.length && south - (us.at(-1)! + side / 2) < 0.75) out.push(`最北一扇漏窗离门屋只 ${(south - us.at(-1)! - side / 2).toFixed(2)} m，挡门牌`);
  return out;
}
