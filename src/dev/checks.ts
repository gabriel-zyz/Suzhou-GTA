// The regression checks (docs/ISSUES.md 回归检查清单), run in the game page against the loaded town:
// `?check` loads this after the world is built and leaves the results on window.__checks.
// `npm run check` (scripts/check.mjs) opens the page in headless Chrome, compares each number
// with scripts/check-baseline.json and prints the table.
//
// Every check returns a count (or a measurement) and, where it helps find the cause, the first few
// places. Most counts should be 0; the rest must not get worse than the baseline.

import * as THREE from 'three';
import { RoadClass, RoadStandard, isPaved, BUS_STOP_STRIDE, type WorldData } from '../world/types';
import { archwayColliders } from '../world/archways';
import { BALL_RADIUS } from '../world/pavedStreets';
import { carRoadIntoPaved } from './geoChecks';
import { inFlatRing, polyline, sampleAt } from '../world/terrain';
import zhuozhengStructures from '../world/zhuozhengStructures.json';
import { CITY_WALL, STAIR, at, baseJoins, towerOf, flightsOf, towersOf, wallRuns } from '../world/ramparts';
import {  PAVEMENT_TOP, Paving, SURFACE_Y } from '../world/surfaceLevels';
import { setSteering, steering } from '../vehicles/steering';
import { FOOT_LEAN, HERO_LOOK, RIDING, newFooting, pedalPose, ridePose, randomLook, type Pose, type UmbrellaProbe } from '../people/figures';
import { ON_PHONE, ownStyle, type Gait } from '../people/mocap';
import { BIKE, STAND_LEAN, bikeCranksGeometry, brakeGeometry, parkedCarGeometry, riddenBikeGeometry, rimGeometry, rimGeometryFine } from '../vehicles/models';
import { ebikeReady } from '../vehicles/ebikeModel';
import { FINE_TIER, fineScooter, fineTier } from '../vehicles/fineTier';
import { centreTopOf, cycleGeometry, cycleKind } from '../vehicles/cycles';
import { Load, loadGeometry } from '../vehicles/loads';
import { KIND } from '../vehicles/parts';
import { CHARACTERS, isMinor, type Role } from '../people/characters';
import { carIn, standing } from '../people/boarding';
import { BODY } from '../people/body';
import { toLocal, toMap, WALL_T, type Shop } from '../world/shops';
import { opening } from '../world/shopfronts';
import { Daylight, moonAt, moonPhase, sunAt, sunTimes } from '../world/clock';
import { CLOUD, FOG, RAIN, WET, Weather, parseWeather } from '../world/weather';
import { HEADLAMPS, setNight } from '../world/night';
import { lateness } from '../world/shopLayouts';
import type { GraphEdge } from '../world/roadGraph';
import { CARS, carGeometry, carLayout, carShape } from '../vehicles/cars';
import { BONNET, BOOT, LEFT_FRONT, LEFT_REAR, RIGHT_FRONT, RIGHT_REAR, panelOf, regions } from '../vehicles/panels';
import { massOf, sizeOf } from '../vehicles/fleet';
import { holdDoor } from '../vehicles/wreck';
import { reseedLooks } from '../vehicles/traffic';
import { hoardings } from '../world/boundary';
import { SCENIC, scenicGatesOf, type QueueLine } from '../world/scenicGates';
import lionGarden from '../world/shizilinGarden.json';
import { gardenTreeLog, treeHits } from '../world/gardenTrees';
import { lionBankRun } from '../world/landmarks';
import { inRing } from '../world/junctionFills';
import { zhuozhengPadEnds, zhuozhengSolids } from '../world/zhuozhengVisit';
import { shizilinSolids } from '../world/shizilinVisit';
import { quality } from '../quality';
import { BUS, BUS_PANES, busGeometry, busWheel } from '../vehicles/bus';

/** One check's outcome: `value` is what scripts/check.mjs compares with the baseline. */
export interface CheckResult {
  id: string;
  value: number;
  /** A few lines for finding the cause. */
  detail: string[];
  /** Seconds the check took. */
  time: number;
  /**
   * The traffic and crowd simulation's items only: who it happened to, by 10 m cell (`x,y` rounded to 10 m) and seed,
   * one number per seed in the order run (scripts/check.mjs prints every cell and --json keeps them, for --diff; 审关
   * 11-19).
   */
  cells?: Record<string, number[]>;
  /** Parts of an item counted and compared by place on their own (only printed; --diff takes each as `id/name`, 丙4 P62). */
  sub?: Record<string, { value: number; cells: Record<string, number[]> }>;
}

// The game's internals, as main.ts exposes them on window.__game. Typed loosely: the checks read
// private fields (fence panels, traffic agents) that the classes keep to themselves.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Game = Record<string, any>;

const VehicleType = { Car: 0, EBike: 1, Bus: 2, Bike: 3 } as const;
const fmt = (x: number, y: number) => `(${Math.round(x)},${Math.round(y)})`;

/** Deterministic Math.random for the simulation, so a run gives the same numbers twice. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Places listed in a detail line: the first `n`, then how many more. */
function places(list: [number, number][], n = 8): string {
  const shown = list.slice(0, n).map(([x, y]) => fmt(x, y)).join(' ');
  return list.length > n ? `${shown} … 共 ${list.length} 处` : shown;
}

export async function runChecks(g: Game, only?: string[]): Promise<CheckResult[]> {
  const world: WorldData = g.world;
  const graph = g.graph, terrain = g.terrain, walls = g.walls, belts = g.belts, paved = g.paved, signals = g.signals;
  const names = world.names;
  const nameOf = (e: GraphEdge) => (world.roads[e.road]?.n ?? -1) >= 0 ? names[world.roads[e.road].n] : '无名路';
  // A paved street mapped as a medium road (宫巷: R24) takes cars too.
  const carEdge = (e: GraphEdge) => e.k <= RoadClass.Minor && !e.elevated && (e.s === null || e.s <= RoadStandard.Lane || (e.k < RoadClass.Minor && e.s === RoadStandard.Pedestrian));
  /** Half the width cars drive on: a paved street one way for cars has a 6 m lane down its middle (宫巷: build-mini PAVED_CAR_LANE, R43). */
  const driveHalf = (e: GraphEdge) => (e.s === RoadStandard.Pedestrian && e.oneway ? Math.min(e.w / 2, 3) : e.w / 2);
  /** The carriageway (of a street for cars) that (x, y) is on, at least `margin` in from its edge. */
  const carriagewayAt = (x: number, y: number, margin = 0.1, skip?: (e: GraphEdge) => boolean): GraphEdge | null => {
    let hit: GraphEdge | null = null;
    graph.forEachNear(x, y, 16, (e: GraphEdge, _s: number, d: number) => {
      if (!hit && carEdge(e) && !skip?.(e) && d < driveHalf(e) - margin) hit = e;
    });
    return hit;
  };

  /** Puts the player and camera at the spawn, as when the game starts, and draws what is near. */
  const atSpawn = () => {
    const camera = g.camera;
    g.player.teleport(world.spawn.x, world.spawn.y);
    const px = g.player.position.x, pz = g.player.position.z;
    camera.position.set(px, 4, pz + 12);
    camera.lookAt(px, 2, pz);
    camera.updateMatrixWorld();
    g.cull?.update?.(0, camera);
    g.props?.updateFar?.(camera);
    // Signs come in a few cells a frame; keep going until none are waiting.
    g.signs?.update(1, camera);
    for (let i = 0; i < 500 && g.signs?.queue?.length; i++) g.signs.update(0, camera);
  };

  const results: CheckResult[] = [];
  type Outcome = { value: number; detail?: string[]; cells?: Record<string, number[]>; sub?: CheckResult['sub'] };
  /** Seconds of work shared by the items after it (the 8 streets' simulation), put on the first of them (审关 11-19). */
  let shared = 0;
  const check = async (id: string, fn: () => Outcome | Promise<Outcome>) => {
    if (only && !only.includes(id)) return;
    const t0 = performance.now(), before = shared;
    shared = 0;
    try {
      const { value, detail = [], cells, sub } = await fn();
      results.push({ id, value, detail, time: before + (performance.now() - t0) / 1000, ...(cells ? { cells } : {}), ...(sub ? { sub } : {}) });
    } catch (err) {
      results.push({ id, value: NaN, detail: [`出错：${(err as Error).stack ?? err}`], time: before + (performance.now() - t0) / 1000 });
    }
    // Let the page breathe between checks (the headless browser's watchdog).
    await new Promise((r) => setTimeout(r, 0));
  };

  // ---------- 第 1 阶段：路网 ----------

  // R2：每条能开车的路都开得进、也开得出。把汽车能走的每个方向当作一个点、能转过去的连起来，
  // 不在最大强连通块里的就是开进去出不来（或开不进去）的。
  await check('car-network', () => {
    const traffic = g.traffic;
    const legs: { e: GraphEdge; dir: 1 | -1 }[] = [];
    const index = new Map<number, number>();
    for (const e of graph.edges as GraphEdge[]) {
      if (e.a === e.b || !traffic.canDrive(VehicleType.Car, e)) continue;
      for (const dir of [1, -1] as const) {
        if (e.oneway && e.oneway !== dir) continue;
        index.set(e.id * 2 + (dir > 0 ? 1 : 0), legs.length);
        legs.push({ e, dir });
      }
    }
    const next: number[][] = legs.map(({ e, dir }) => {
      const node = dir > 0 ? e.b : e.a;
      const out: number[] = [];
      for (const id of graph.nodes[node].edges) {
        const o = graph.edges[id];
        if (o === e) continue;
        const d = o.a === node ? 1 : -1;
        const k = index.get(o.id * 2 + (d > 0 ? 1 : 0));
        if (k !== undefined) out.push(k);
      }
      // A dead end: traffic turns round, or (one way, or off the edge of the town) vanishes,
      // and new traffic comes in at the ends: all of them meet at one point outside (the last one).
      if (!out.length) { const back = index.get(e.id * 2 + (dir > 0 ? 0 : 1)); out.push(back !== undefined ? back : legs.length); }
      // A moat bridge goes on out of town from here (RoadGraph.bridgeEnds, ISSUES R40).
      else if (graph.bridgeEnds.has(node)) out.push(legs.length);
      return out;
    });
    const outside: number[] = [];
    legs.forEach(({ e, dir }, i) => {
      const from = dir > 0 ? e.a : e.b;
      if (graph.bridgeEnds.has(from) || !graph.nodes[from].edges.some((id: number) => id !== e.id && traffic.canDrive(VehicleType.Car, graph.edges[id]))) outside.push(i);
    });
    next.push(outside);
    // Tarjan, iteratively.
    const n = legs.length + 1, idx = new Int32Array(n).fill(-1), low = new Int32Array(n), on = new Uint8Array(n), comp = new Int32Array(n).fill(-1);
    const stack: number[] = [];
    let counter = 0, comps = 0;
    for (let s = 0; s < n; s++) {
      if (idx[s] >= 0) continue;
      const work: [number, number][] = [[s, 0]];
      while (work.length) {
        const top = work[work.length - 1];
        const [v, i] = top;
        if (i === 0) { idx[v] = low[v] = counter++; stack.push(v); on[v] = 1; }
        if (i < next[v].length) {
          top[1]++;
          const w = next[v][i];
          if (idx[w] < 0) work.push([w, 0]);
          else if (on[w]) low[v] = Math.min(low[v], idx[w]);
        } else {
          work.pop();
          if (work.length) { const u = work[work.length - 1][0]; low[u] = Math.min(low[u], low[v]); }
          if (low[v] === idx[v]) {
            let w;
            do { w = stack.pop()!; on[w] = 0; comp[w] = comps; } while (w !== v);
            comps++;
          }
        }
      }
    }
    const sizes = new Map<number, number>();
    for (let i = 0; i < n; i++) sizes.set(comp[i], (sizes.get(comp[i]) ?? 0) + 1);
    let main = 0, best = 0;
    for (const [c, s] of sizes) if (s > best) { best = s; main = c; }
    const stray = new Map<string, [number, number][]>();
    for (let i = 0; i < legs.length; i++) {
      if (comp[i] === main) continue;
      const { e } = legs[i], p = e.line.pts, m = Math.floor(p.length / 4) * 2;
      const name = nameOf(e);
      if (!stray.has(name)) stray.set(name, []);
      stray.get(name)!.push([p[m], p[m + 1]]);
    }
    const count = n - best;
    // Inside the moat first: that's where phase 3 needs it 0 (outside is scenery for now).
    const inside = [...stray].flatMap(([k, v]) => v.filter(([x, y]) => !world.boundary || inFlatRing(x, y, world.boundary)).map(([x, y]) => `${k} ${fmt(x, y)}`));
    return { value: count, detail: [`汽车能走的方向 ${legs.length} 个，不连通的 ${count} 个（路的尽头算作通到城外），城内 ${inside.length} 个${inside.length ? '：' + inside.slice(0, 8).join(' ') : ''}`, ...[...stray].slice(0, 12).map(([k, v]) => `${k}：${places(v, 3)}`)] };
  });



  // R4：开车的路伸进步行街、石板路。照 ground.ts 的 trimAt 裁过两头之后，端点还在铺石的街的路面里的。
  // 量法在 geoChecks.ts carRoadIntoPaved（invariants.mjs 在 Node 里拿它做自测）；首尾相接、那一点只有这两条路的不算（red7 批一）。
  await check('car-road-into-paved', () => {
    const bad = carRoadIntoPaved(g);
    return { value: bad.length, detail: bad.length ? [places(bad)] : [] };
  });

  // ---------- 第 2 阶段：路面和高度 ----------

  // R18：人和车站的高度。马路上 0.07–0.13，人行道上 0.27。
  await check('surface-heights', () => {
    const bad: string[] = [];
    let roads = 0, walks = 0;
    const lo = Math.min(...SURFACE_Y.road) - 0.01, hi = Math.max(...SURFACE_Y.road) + 0.01;
    const out = [0, 0, 0, 0];
    for (const e of graph.edges as GraphEdge[]) {
      if (!carEdge(e) || e.line.length < 20) continue;
      graph.point({ edge: e, dir: 1 }, e.line.length / 2, 0, out);
      const [x, y] = out;
      if (terrain.deckAt(x, y) || terrain.cutHeightAt(x, y) !== null || terrain.inWater(x, y) || belts.contains(x, y) || g.pavements.contains(x, y)) continue;
      // Only where this carriageway is the only one (medians and crossings lie between).
      if (carriagewayAt(x, y, 0.1, (o) => o === e)) continue;
      roads++;
      const h = terrain.heightAt(x, y);
      const town = (px: number, py: number) => (!world.boundary || inFlatRing(px, py, world.boundary) ? '城内 ' : '城外 ');
      if (h < lo || h > hi) bad.push(`${town(x, y)}马路 ${nameOf(e)} ${fmt(x, y)} 高 ${h.toFixed(3)}${g.shops.roomAt(x, y) ? '（店压在马路上）' : ''}`);
      // The pavement beside it.
      for (const side of [1, -1]) {
        graph.point({ edge: e, dir: 1 }, e.line.length / 2, side * (e.w / 2 + 1.2), out);
        if (!g.pavements.contains(out[0], out[1]) || terrain.deckAt(out[0], out[1])) continue;
        if (terrain.inWater(out[0], out[1])) {
          // The paving's edge runs a little past a canal's railing (百花洲): out of reach, not a pit.
          const [px, py] = [out[0], out[1]];
          graph.point({ edge: e, dir: 1 }, e.line.length / 2, side * (e.w / 2 + 0.1), out);
          if (walls.raycast(out[0], out[1], 0.5, px, py, 0.5) < 1) continue;
          [out[0], out[1]] = [px, py];
        }
        walks++;
        const hp = terrain.heightAt(out[0], out[1]);
        // (A shop pushed out over the pavement stands on its own floor where that is a step above the paving, B101.)
        const room = g.shops.roomAt(out[0], out[1]), want = room && room.floor > PAVEMENT_TOP ? room.floor : PAVEMENT_TOP;
        if (Math.abs(hp - want) > 0.015) bad.push(`${town(out[0], out[1])}人行道 ${nameOf(e)} ${fmt(out[0], out[1])} 高 ${hp.toFixed(3)}${room ? '（店压在人行道上）' : ''}`);
      }
    }
    // 平桥桥头（修A R93）：桥面比马路高 5–11 cm，桥头像一道路牙横在车道上。顺着桥的中线从桥头外 0.6 m 走到桥上
    // 2 m，每 10 cm 量一次 heightAt，相邻两点差过 3 cm 算一处坎。接别的桥、接水、接人行道的头和桥台（lift）不量。
    let ends = 0;
    const steps: string[] = [];
    const dt = [0, 0, 0, 0];
    for (const d of terrain.decks) {
      if (d.arched || d.rise || d.lift) continue;
      const L = d.line.length;
      for (const k of [0, 1]) {
        sampleAt(d.line, k ? L : 0, dt);
        const [ex, ey, tx, ty] = dt, dir = k ? 1 : -1;
        const ox = ex + tx * dir * 0.6, oy = ey + ty * dir * 0.6;
        if (terrain.deckAt(ox, oy) || terrain.inWater(ox, oy) || g.pavements.contains(ox, oy) || terrain.heightAt(ox, oy) <= 0) continue;
        ends++;
        let prev = terrain.heightAt(ox, oy), worst = 0;
        for (let u = 0.5; u >= -Math.min(2, L / 2); u -= 0.1) {
          const h = terrain.heightAt(ex + tx * dir * u, ey + ty * dir * u);
          worst = Math.max(worst, Math.abs(h - prev));
          prev = h;
        }
        if (worst > 0.03) steps.push(`平桥桥头坎 ${fmt(ex, ey)} ${(worst * 100).toFixed(0)} cm`);
      }
    }
    bad.push(...steps);
    return { value: bad.length, detail: [`查了马路 ${roads} 点、人行道 ${walks} 点、平桥桥头 ${ends} 个（坎 ${steps.length}）`, ...bad.sort().slice(0, 80)] };
  });



  // R38：铺装街（宫巷南段这种走车的）上不画斑马线（停止线跟着斑马线走，markings.ts 也跳过铺装街）。
  await check('paint-on-paving', () => {
    const bad: [number, number][] = [];
    for (const cw of signals.crosswalks) if (cw.lanes.some((l: { edge: GraphEdge }) => isPaved(l.edge.s))) bad.push([cw.ox, cw.oy]);
    let arms = 0;
    for (const ix of signals.intersections) for (const ap of ix.approaches) if (isPaved(ap.leg.edge.s)) arms++;
    return { value: bad.length, detail: [`红绿灯路口进来的铺装街 ${arms} 个方向`, ...(bad.length ? [places(bad)] : [])] };
  });



  // B17：招牌贴图。镜头放到出生点、把近处的招牌画完以后，带贴图的格子数（只记录）。检查在主循环
  // 启动前跑，招牌还没按镜头载入，所以要自己推一遍 `signs.update`。
  await check('sign-cells', () => {
    atSpawn();
    const cells = g.signs?.cells ?? [];
    return { value: cells.filter((c: { mesh: unknown }) => c.mesh).length, detail: [`共 ${cells.length} 格`] };
  });

  // B18：门只在门洞能进。每种门各取一家，从门外 1 m 往里推一个半径 0.3 m 的圆：门的那一段进得去
  // （楼梯门停在第一级台阶前），门洞里不是门的地方（玻璃、门扇、窗口的墙、柜台）挡在门外。
  await check('doors', () => {
    const byDoor = new Map<string, Shop>();
    for (const s of g.shops.list as Shop[]) {
      if (s.closed) continue;
      const door = opening(s).door;
      if (!byDoor.has(door)) byDoor.set(door, s);
    }
    const bad: string[] = [];
    const push = (s: Shop, lx: number) => {
      const pos = { x: s.cx + s.ux * lx + s.nx * 1, y: s.cy + s.uy * lx + s.ny * 1 };
      for (let k = 0; k < 60; k++) {
        pos.x -= s.nx * 0.05;
        pos.y -= s.ny * 0.05;
        walls.resolveCircle(pos, 0.3, s.floor);
        g.interiors.resolveCircle(pos, 0.3);
      }
      return toLocal(s, pos.x, pos.y)[1];
    };
    for (const [door, s] of byDoor) {
      const o = opening(s);
      const enough = door === 'stairs' ? 0.1 : 0.6;
      for (const [a, b] of o.gaps) {
        const z = push(s, (a + b) / 2);
        if (z < enough) bad.push(`${door}：门进不去（停在 ${z.toFixed(2)} m）${fmt(s.cx, s.cy)}`);
      }
      // The widest stretch of the opening that isn't door.
      const edges = [s.open0, ...o.gaps.flat(), s.open1];
      let best: [number, number] | null = null;
      for (let i = 0; i + 1 < edges.length; i += 2) if (edges[i + 1] - edges[i] > 0.9 && (!best || edges[i + 1] - edges[i] > best[1] - best[0])) best = [edges[i], edges[i + 1]];
      if (best) {
        const z = push(s, (best[0] + best[1]) / 2);
        if (z > WALL_T) bad.push(`${door}：门洞里不是门的地方穿得过去（到了 ${z.toFixed(2)} m）`);
      }
    }
    return { value: bad.length, detail: [`门 ${byDoor.size} 种：${[...byDoor.keys()].join('、')}`, ...bad] };
  });

  // ---------- 第 4 阶段：街道设施和绿化 ----------







  // B58：有绿化带的路（断面 split: 'belt'）两个路口之间够长的，中段要画出绿化带（以前一处判断写宽了，大半没画）。
  // 斑马线、水上、公交站岛（铺装的也算绿化带）让开的不算。
  await check('belts-drawn', () => {
    const bad: [number, number][] = [];
    let n = 0;
    const p = [0, 0, 0, 0];
    for (const e of graph.edges as GraphEdge[]) {
      if (!e.belt || e.open || e.elevated || !e.oneway || e.line.length < 60) continue;
      n++;
      const leg = { edge: e, dir: e.oneway };
      let missing = 0;
      for (const f of [0.4, 0.5, 0.6]) {
        graph.point(leg, e.line.length * f, e.beltLeft ? -e.w / 2 + e.belt / 2 : e.w / 2 - e.fence - e.belt / 2, p);
        if (!belts.contains(p[0], p[1]) && !signals.onCrosswalk(p[0], p[1]) && !terrain.inWater(p[0], p[1]) && !terrain.deckAt(p[0], p[1])) missing++;
      }
      if (missing >= 2) bad.push([p[0], p[1]]);
    }
    return { value: bad.length, detail: [`够长的绿化带路段 ${n} 段`, ...(bad.length ? [places(bad)] : [])] };
  });



  // R19：电动车钻得过石球，汽车过不去。相邻两球中间推一个圆：半径 0.38（电动车）不碰，0.9（汽车）被挡；
  // 每排两头往外打射线到第一堵墙，空当不到 1.8 m。
  await check('ball-gaps', () => {
    const b: number[] = paved.balls, n = b.length / 2;
    const pitch = 2 * BALL_RADIUS + 1.7 + 0.15;
    const bad: string[] = [];
    let pairs = 0, ends = 0;
    for (let i = 0; i < n; i++) {
      const xi = b[i * 2], yi = b[i * 2 + 1];
      let neighbours = 0, nx = 0, ny = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const d = Math.hypot(b[j * 2] - xi, b[j * 2 + 1] - yi);
        if (d > pitch) continue;
        neighbours++;
        nx = b[j * 2] - xi; ny = b[j * 2 + 1] - yi;
        if (j < i) continue;
        pairs++;
        const mx = (xi + b[j * 2]) / 2, my = (yi + b[j * 2 + 1]) / 2;
        const bike = { x: mx, y: my };
        walls.resolveCircle(bike, 0.38, 0, true);
        if (Math.hypot(bike.x - mx, bike.y - my) > 0.01) bad.push(`电动车过不去 ${fmt(mx, my)}`);
        const car = { x: mx, y: my };
        walls.resolveCircle(car, 0.9, 0, true);
        if (Math.hypot(car.x - mx, car.y - my) < 0.05) bad.push(`汽车挤得过去 ${fmt(mx, my)}`);
      }
      if (neighbours !== 1) continue;
      // The end of a row: out the other way to the first wall.
      ends++;
      const l = Math.hypot(nx, ny), ux = -nx / l, uy = -ny / l;
      const a = { x: xi + ux * (BALL_RADIUS + 0.05), y: yi + uy * (BALL_RADIUS + 0.05) };
      // A car's width wide: along the row and 0.9 m either side of it (a house front close beside the row
      // closes the way as well as one across its end, B57).
      // (Open ground along the row itself stays open ground: nothing to close off.)
      let hit = walls.raycast(a.x, a.y, 0.3, a.x + ux * 8, a.y + uy * 8, 0.3, true);
      if (hit < 1) {
        for (const o of [0.9, -0.9]) {
          const ox = -uy * o, oy = ux * o;
          hit = Math.min(hit, walls.raycast(a.x + ox, a.y + oy, 0.3, a.x + ox + ux * 8, a.y + oy + uy * 8, 0.3, true));
        }
      }
      if (hit < 1 && hit * 8 >= 1.8) bad.push(`排头到墙 ${(hit * 8).toFixed(2)} m ${fmt(xi, yi)}`);
    }
    return { value: bad.length, detail: [`相邻 ${pairs} 对、排头 ${ends} 个`, ...bad.slice(0, 80)] };
  });


  // The archways' posts (for ped-at-posts; archway-posts itself is in geoChecks.ts).
  const pillars: [number, number][] = [];
  {
    const c = archwayColliders(world);
    for (let i = 0; i + 19 < c.length; i += 20) {
      let x = 0, y = 0;
      for (let k = 0; k < 4; k++) { x += c[i + k * 5]; y += c[i + k * 5 + 1]; }
      pillars.push([x / 4, y / 4]);
    }
  }
  // V6：共享单车只停在人行道上，不挡公交站。
  await check('bikes-parked', () => {
    let n = 0;
    const off: [number, number][] = [], atStop: [number, number][] = [];
    const stops = world.busStops ?? [];
    for (const v of g.fleet.all ?? g.fleet.vehicles ?? []) {
      // (A public bike in its dock stands where the dock is, B118.)
      if (v.type !== VehicleType.Bike || v.moving || v.dock) continue;
      n++;
      // Scene heading back to the map angle of the nose (fleet.ts).
      const c = Math.cos(v.heading - Math.PI / 2), s = Math.sin(v.heading - Math.PI / 2);
      if ([0, 0.85, -0.85].some((k) => terrain.heightAt(v.x + c * k, v.y + s * k) < PAVEMENT_TOP - 0.01)) off.push([v.x, v.y]);
      for (let i = 0; i + BUS_STOP_STRIDE - 1 < stops.length; i += BUS_STOP_STRIDE) if (Math.hypot(stops[i] - v.x, stops[i + 1] - v.y) < 4) atStop.push([v.x, v.y]);
    }
    return { value: off.length + atStop.length, detail: [`共 ${n} 辆，不在人行道上 ${off.length}，公交站旁 ${atStop.length}`, ...(off.length ? [places(off)] : []), ...(atStop.length ? [places(atStop)] : [])] };
  });

  // ---------- 第 5 阶段：活物 ----------

  // P7：没有未成年人。三种角色各抽 20 万次。
  await check('no-minors', () => {
    const rng = seeded(7);
    let minors = 0;
    for (const role of ['walk', 'rider', 'rower'] as Role[]) {
      for (let i = 0; i < 200000; i++) if (isMinor(CHARACTERS[randomLook(rng, role).type])) minors++;
    }
    return { value: minors, detail: ['3 × 20 万次'] };
  });

  // 手动步进车流和行人（ISSUES T10），在几个街口各跑一段，统计各种不该有的情况。
  // Fixed places, so every run samples the same streets (map x, y). Each street is run once per seed,
  // each run from its own seed, so a change at one street (or in a check before this one) doesn't
  // reshuffle the others. The numbers are people and cars, not samples: one person stuck on a
  // carriageway for ten seconds is one, not a hundred (T20). `?check&seeds=5,6,7,8` runs other seeds,
  // for telling noise from a real change.
  const SPOTS: [string, number, number][] = [['观前街', -16, 75], ['乐桥', -112, -216], ['察院场', -150, 53], ['平江路', 522, 121], ['十全街', 676, -607], ['养育巷', -409, -107], ['临顿路', 158, 679], ['道前街', -519, -543]];
  const SEEDS = new URLSearchParams(location.search).get('seeds')?.split(',').map(Number).filter((n) => n > 0) ?? [1, 2, 3, 4];
  const STEPS = 600, DT = 1 / 30;
  /** Samples (a tenth of a second apart) someone just walking may spend in the same 1.5 m (ped-stuck, P54). */
  const STUCK_SAMPLES = 80;
  /** ped-stuck's spinning, only printed (甲批, the look round's 报告 一.1): 3 s of samples, over 300° turned, within 1.5 m. */
  const SPIN_SAMPLES = 30, SPIN_TURN = (300 * Math.PI) / 180, SPIN_NEAR = 1.5;
  /**
   * ped-stuck's turning back, only printed (丙4, P62; the look round's 「走到同一点就掉头」): the way walked over the BACK_SAMPLES
   * before a sample and the BACK_SAMPLES after, each over BACK_GONE m, over PED_BACK apart. Counted once a person a 10 m cell
   * (many people each turning back once at one spot is the fault as much as one pacing it), and apart, a person turning
   * back again within SHUTTLE_NEAR m of a turn of theirs SHUTTLE_T s before (pacing to and fro).
   */
  const BACK_SAMPLES = 10, BACK_GONE = 0.5, PED_BACK = (150 * Math.PI) / 180, SHUTTLE_NEAR = 2, SHUTTLE_T = 30;
  /** car-turns' jams, only printed: seconds stood in a junction, not at a red light, behind another vehicle (甲批收尾). */
  const JAM_T = 8;
  /**
   * car-turns' bodies through each other (V45 batchA5, counted apart, not yet in the check's number): two vehicles, neither
   * squeezing past a gridlock (ghost), on one level, their outlines crossing for OVERLAP_T s together; once a pair.
   */
  const OVERLAP_T = 1;
  type Body = { x: number; y: number; heading: number; spec: { hw: number; hl: number } };
  const bodiesCross = (p: Body, q: Body): boolean => {
    const ax = [Math.sin(p.heading), -Math.cos(p.heading)], bx = [Math.sin(q.heading), -Math.cos(q.heading)];
    for (const [ux, uy] of [ax, [-ax[1], ax[0]], bx, [-bx[1], bx[0]]]) {
      const reach = (b: Body, f: number[]) => b.spec.hl * Math.abs(f[0] * ux + f[1] * uy) + b.spec.hw * Math.abs(-f[1] * ux + f[0] * uy);
      if (Math.abs((q.x - p.x) * ux + (q.y - p.y) * uy) > reach(p, ax) + reach(q, bx) - 0.05) return false;
    }
    return true;
  };
  const simIds = ['ped-crossings', 'ped-in-shops', 'traffic-in-belts', 'cars-on-paved', 'ped-at-posts', 'ped-at-props', 'ped-stuck', 'traffic-blocked', 'ride-over-balls', 'car-corners-paved', 'car-turns'];
  /** One kind of incident: who it happened to (per run), where it first did, how many samples, per seed. */
  const tally = () => ({ who: new Set<unknown>(), at: [] as [number, number][], samples: 0, bySeed: SEEDS.map(() => 0), cells: new Map<string, number[]>(), notes: [] as string[] });
  type Tally = ReturnType<typeof tally>;
  let seedIndex = 0;
  /** What a vehicle was doing (red7 批二, printed only): kind, the leg it is on (edge:dir), how far along, its lane offset in → out and where it
   *  moves over (c0..c1), speed, the legs ahead. Read off the agent; nothing in it feeds back into the run. */
  type LegNote = { leg: { edge: GraphEdge; dir: number }; offset: number; exit: number; c0: number; c1: number; from: number; d0: number; d2: number };
  const legNote = (a: { type: number; d: number; speed: number; backs: number; legs: LegNote[]; bias?: number; targetBias?: number; wait?: number; blocker?: number; ghost?: number; heading?: number }) => {
    const p = a.legs.find((l) => a.d >= l.d0 - 1e-6 && a.d <= l.d2 + 1e-6) ?? a.legs[0];
    const kind = ['汽车', '电动车', '公交', '单车'][a.type] ?? `类${a.type}`;
    if (!p) return `${kind} 无腿`;
    return `${kind} ${p.leg.edge.id}:${p.leg.dir} 沿 ${(p.from + a.d - p.d0).toFixed(1)}/${p.leg.edge.line.length.toFixed(1)} 偏移 ${p.offset.toFixed(1)}→${p.exit.toFixed(1)}（${p.c0.toFixed(1)}..${p.c1.toFixed(1)}）速 ${a.speed.toFixed(1)} 掉头过 ${a.backs} 次 让 ${(a.bias ?? 0).toFixed(2)}→${(a.targetBias ?? 0).toFixed(2)} 等 ${(a.wait ?? 0).toFixed(1)} 挡 ${a.blocker ?? 0} 鬼 ${(a.ghost ?? 0).toFixed?.(1) ?? a.ghost} 朝 ${((a.heading ?? 0) * 180 / Math.PI).toFixed(0)}°；腿 ${a.legs.map((l) => `${l.leg.edge.id}:${l.leg.dir}`).join('>')}`;
  };
  const hit = (t: Tally, who: unknown, x: number, y: number, note?: () => string) => {
    t.samples++;
    if (t.who.has(who)) return;
    t.who.add(who);
    if (note) t.notes.push(`${fmt(x, y)} 种子${SEEDS[seedIndex]} ${note()}`);
    t.at.push([x, y]);
    t.bySeed[seedIndex]++;
    // By 10 m cell and seed (审关 11-19): where, not just how many, so two runs compare place by place.
    const k = `${Math.round(x / 10) * 10},${Math.round(y / 10) * 10}`;
    let c = t.cells.get(k);
    if (!c) t.cells.set(k, (c = SEEDS.map(() => 0)));
    c[seedIndex]++;
  };
  const sim = { peds: 0, cars: 0, pedOnMain: tally(), pedInShop: tally(), carInBelt: tally(), carOnPaved: tally(), pedAtPost: tally(), pedAtProps: tally(), pedStuck: tally(), carBlocked: tally(), rideOverBall: tally(), blockedAt: new Map<string, number>(),
    carCorner: tally(), carGoneInView: tally(), carYaw: tally(), carTight: tally(), carJam: tally(), carOverlap: tally(), carKerb: tally(), pedSpin: tally(), pedBack: tally(), pedShuttle: tally(), carBack: tally(), cycleBack: tally(), cycleShuttle: tally(), pedFloat: tally(), pedHip: tally() };
  const tallies = [sim.pedOnMain, sim.pedInShop, sim.carInBelt, sim.carOnPaved, sim.pedAtPost, sim.pedAtProps, sim.pedStuck, sim.carBlocked, sim.rideOverBall, sim.carCorner, sim.carGoneInView, sim.carYaw, sim.carTight, sim.pedSpin, sim.pedBack, sim.pedShuttle, sim.carBack, sim.cycleBack, sim.cycleShuttle];
  /** 平江路's name (its stretches are not for cars whatever their standard: user 11-06, the brief of 第 3 步第 1 批). */
  const pingjiang = world.names.indexOf('平江路');
  /** On paving people walk on (a pedestrian or stone street, 平江路) and on no street cars may use: cars-on-paved's test, for any point. */
  const onPavedOnly = (x: number, y: number) => {
    let onPaved = false, onRoad = false;
    graph.forEachNear(x, y, 12, (e: GraphEdge, _s: number, d: number) => {
      const walkOnly = ((e.s === RoadStandard.Pedestrian || e.s === RoadStandard.Stone) && e.k > RoadClass.Minor) || (pingjiang >= 0 && e.name === pingjiang);
      if (walkOnly && d < e.w / 2) onPaved = true;
      if (!walkOnly && e.k <= RoadClass.Minor && d < e.w / 2 + 0.5) onRoad = true;
    });
    return onPaved && !onRoad;
  };
  /** Turning no tighter than a 4.5 m radius at the speed it goes (rad/s), with a little for the sampling. */
  const YAW_SLACK = 0.2, TURN_RADIUS = 4.5;
  /**
   * car-turns by pose alone (ISSUES V45): turned back is facing over BACK_ANGLE away from where it faced within the last
   * BACK_RUN m (a car or bus: round tighter than TURN_RADIUS, as half a turn on that radius is π × 4.5 = 14 m) or the
   * last CYCLE_BACK_T s (a bike or e-bike: round in a moment, on the spot); gone is no longer there within GONE_NEAR m
   * of the player; stopped is still for STOP_T s in a lane (not pulled in at the kerb), not at a red light.
   */
  /** ped-stuck's feet and hips (修A ②): off the ground by more than FLOAT_UP or sunk FLOAT_DOWN (m), the hip HIP_OFF across or HIP_UP up (m, scaled). */
  const FLOAT_UP = 0.35, FLOAT_DOWN = 0.15, HIP_OFF = 0.5, HIP_UP = 0.3;
  const BACK_ANGLE = (150 * Math.PI) / 180, BACK_RUN = 12, CYCLE_BACK_T = 2, GONE_NEAR = 45, STOP_T = 8;
  /**
   * Within 4 m (plus half the road) of a bend in a road's own centre line too sharp for a 4.5 m radius to fit
   * between its neighbouring vertices: a jog in the road data (generator), not a car turning on the spot (V45).
   */
  const roadKinkAt = (x: number, y: number): boolean =>
    graph.edges.some((e: { w: number; line: { pts: number[]; cum: number[] } }) => {
      const p = e.line.pts, c = e.line.cum, reach = 4 + e.w / 2;
      for (let i = 1; i < c.length - 1; i++) {
        const vx = p[2 * i], vy = p[2 * i + 1];
        if (Math.hypot(vx - x, vy - y) > reach) continue;
        const ax = vx - p[2 * i - 2], ay = vy - p[2 * i - 1], bx = p[2 * i + 2] - vx, by = p[2 * i + 3] - vy;
        const th = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
        if (th < 0.1) continue;
        const fit = Math.min(c[i] - c[i - 1], c[i + 1] - c[i]) / 2 / Math.tan(th / 2);
        if (fit < TURN_RADIUS) return true;
      }
      return false;
    });
  /**
   * car-turns' tight corners (第 3 步甲批): a car or bus at a junction turning rounder than TIGHT_R, its radius the
   * heading it turned over the last TIGHT_RUN m it went (not a step's yaw, which a lane's polyline spikes). Counted once
   * a vehicle; a jog in the road's own data (roadKinkAt) stays apart, the generator's.
   */
  const TIGHT_R = 4, TIGHT_RUN = 3;
  const junctionCells = new Map<string, number[]>();
  (graph.nodes as { x: number; y: number; edges: number[] }[]).forEach((n, i) => {
    const roads = n.edges.filter((id) => { const e = graph.edges[id]; return e.a !== e.b && e.k <= RoadClass.Minor; });
    if (roads.length < 3) return;
    const k = `${Math.floor(n.x / 20)},${Math.floor(n.y / 20)}`;
    if (!junctionCells.has(k)) junctionCells.set(k, []);
    junctionCells.get(k)!.push(i);
  });
  /** The junction node a point is in (within its widest road's half width plus 6 m), or -1. */
  const junctionAt = (x: number, y: number): number => {
    let best = -1, bd = Infinity;
    for (let cx = -1; cx <= 1; cx++) for (let cy = -1; cy <= 1; cy++) for (const i of junctionCells.get(`${Math.floor(x / 20) + cx},${Math.floor(y / 20) + cy}`) ?? []) {
      const n = graph.nodes[i], d = Math.hypot(n.x - x, n.y - y);
      const reach = 6 + Math.max(...n.edges.map((id: number) => graph.edges[id].w)) / 2;
      if (d < reach && d < bd) { bd = d; best = i; }
    }
    return best;
  };
  /** The radius turned over the last TIGHT_RUN m of a trail of (distance gone, heading) pairs, Infinity if barely turning. */
  const tightOf = (trail: number[], run: number, heading: number): number => {
    for (let k = trail.length - 2; k >= 0; k -= 2) {
      if (trail[k] > run - TIGHT_RUN) continue;
      const dh = Math.abs(Math.atan2(Math.sin(heading - trail[k + 1]), Math.cos(heading - trail[k + 1])));
      return dh < 0.3 ? Infinity : (run - trail[k]) / dh;
    }
    return Infinity;
  };
  if (!only || simIds.some((id) => only.includes(id))) {
    const random = Math.random, simT0 = performance.now();
    try {
      const camera: THREE.PerspectiveCamera = g.camera;
      const props: number[] = g.fronts?.colliders ?? [];
      const propGrid = new Map<string, number[]>();
      for (let i = 0; i + 4 < props.length; i += 5) {
        const k = `${Math.floor(props[i] / 8)},${Math.floor(props[i + 1] / 8)}`;
        if (!propGrid.has(k)) propGrid.set(k, []);
        propGrid.get(k)!.push(i);
      }
      // What a walker caught out was doing (P62): their leg, where along it, the pavement line, any way over planned.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pedNote = (p: any) => `腿 ${p.leg.edge.id}:${p.leg.dir} 沿 ${p.t.toFixed(1)} 偏移 ${p.offset.toFixed(2)} 路点 ${p.route.length} 过街 ${+p.crossing} 卡 ${p.stuck.toFixed(1)} 速 ${Math.hypot(p.mvx, p.mvy).toFixed(2)} 让 ${p.squeeze > 0 ? 1 : 0}`;
      const nearProp = (x: number, y: number) => {
        for (let cx = -1; cx <= 1; cx++) for (let cy = -1; cy <= 1; cy++) {
          for (const i of propGrid.get(`${Math.floor(x / 8) + cx},${Math.floor(y / 8) + cy}`) ?? []) {
            const ax = props[i], ay = props[i + 1], dx = props[i + 2] - ax, dy = props[i + 3] - ay, l2 = dx * dx + dy * dy || 1;
            const t = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1);
            if (Math.hypot(x - ax - dx * t, y - ay - dy * t) < 0.5) return true;
          }
        }
        return false;
      };
      const balls: number[] = paved.balls;
      for (seedIndex = 0; seedIndex < SEEDS.length; seedIndex++) {
        for (let si = 0; si < SPOTS.length; si++) {
          const [, px, py] = SPOTS[si];
          Math.random = seeded(SEEDS[seedIndex] * 1000 + si);
          // People and cars are told apart per run (a car's id is new each run; the people are new objects).
          for (const t of tallies) t.who.clear();
          g.player.teleport(px, py);
          g.traffic.reset();
          g.crowd.reset();
          // The lights from the start of their cycle, whatever the game did before.
          signals.time = 0;
          camera.position.set(px, 30, -py + 30);
          camera.lookAt(px, 0, -py);
          camera.updateMatrixWorld();
          const who = { x: px, y: py, z: 0, speed: 0, vehicle: null };
          // Where each walker has been, a sample a tenth of a second, while just walking (ped-stuck).
          const trail = new Map<unknown, number[]>(), spin = new Map<unknown, number[]>();
          // ped-stuck's turning back (P62): each walker's last 2 × BACK_SAMPLES + 1 positions, and their turns (time, x, y).
          const backs = new Map<unknown, { at: number[]; turns: number[] }>();
          const pedIds = new Map<unknown, number>();
          // Each vehicle as last stepped, by its pose alone (car-turns: never gone beside the player, never turning on the
          // spot, never turning back; ISSUES V45): where, facing, how fast, and its headings over the last BACK_RUN m it
          // went (a car or bus) or the last CYCLE_BACK_T s (a bike or e-bike), and how often it has turned back.
          const last = new Map<number, { x: number; y: number; heading: number; speed: number; cycle: boolean; run: number; trail: number[]; backs: number }>();
          // car-turns' jams (甲批收尾, the look round's (223,356)): how long each vehicle has stood in a junction, not at a red
          // light, held up by another vehicle.
          const jammed = new Map<number, number>();
          // car-turns' overlaps (batchA5): how long each pair's outlines have crossed.
          const overlapped = new Map<string, number>();
          let time = 0;
          // ped-stuck's feet and hips (修A ②, sample look s022 s023, only printed): every figure drawn, each second, its
          // feet against the ground under them (off it by FLOAT_UP or sunk FLOAT_DOWN) and the mocap hip's offset from
          // them (HIP_OFF across, HIP_UP up). Not in the water nor in a shop's room (boats, interiors: their own floors), nor
          // inside a vehicle's body (its driver and riders sit on its seats; a parked car's, a crashed one's too, 修B).
          const figAdd = g.figures.add, figures = g.figures;
          let drawing = '';
          type Body = { x: number; y: number; heading: number; spec: { hl: number; hw: number } };
          const bodies = new Map<string, Body[]>();
          const inVehicle = (x: number, y: number) => {
            for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const a of bodies.get(`${Math.floor(x / 8) + i},${Math.floor(y / 8) + j}`) ?? []) {
              const fx = Math.sin(a.heading), fy = -Math.cos(a.heading), dx = x - a.x, dy = y - a.y;
              if (Math.abs(dx * fx + dy * fy) < a.spec.hl + 0.8 && Math.abs(-dx * fy + dy * fx) < a.spec.hw + 0.3) return true;
            }
            return false;
          };
          // The vehicles' bodies, gathered at the first figure drawn in a probed step: after traffic has moved and spawned (a car
          // spawned this step had its driver drawn sunk in its seat outside the bodies gathered before, 修B).
          let bodiesStale = false;
          const gatherBodies = () => {
            bodiesStale = false;
            bodies.clear();
            for (const a of g.traffic.agents as Body[]) {
              const k = `${Math.floor(a.x / 8)},${Math.floor(a.y / 8)}`;
              (bodies.get(k) ?? bodies.set(k, []).get(k)!).push(a);
            }
            // (修B: and the parked cars someone waits in, the ones a crash knocked out of traffic with their driver still
            // in: traffic.ts draws them sat in those too, their feet down in the body below the street.)
            for (const v of [...g.fleet.nearParked, ...g.fleet.standalone] as { x: number; y: number; heading: number; type: number; model?: number; variant?: number }[]) {
              const [hw, hl] = sizeOf(v as Parameters<typeof sizeOf>[0]), k = `${Math.floor(v.x / 8)},${Math.floor(v.y / 8)}`;
              (bodies.get(k) ?? bodies.set(k, []).get(k)!).push({ x: v.x, y: v.y, heading: v.heading, spec: { hl, hw } });
            }
          };
          const probe = (feet: { elements: number[] }, look?: { scale?: number }, pose?: { mocap?: { hip?: { x: number; y: number; z: number } } }) => {
            const e = feet.elements, x = e[12], h = e[13], y = -e[14];
            if (bodiesStale) gatherBodies();
            if (terrain.inWater(x, y) || g.shops.roomAt(x, y) || inVehicle(x, y)) return;
            const up = h - terrain.heightAt(x, y, h), key = `${Math.round(x)},${Math.round(y)}`;
            if (up > FLOAT_UP || up < -FLOAT_DOWN) hit(sim.pedFloat, key, x, y, () => `离地 ${up.toFixed(2)} m（${drawing}画的，${(look as { type?: string })?.type ?? '?'}）`);
            const hp = pose?.mocap?.hip, sc = look?.scale ?? 1;
            if (hp && (Math.hypot(hp.x, hp.z) * sc > HIP_OFF || hp.y * sc > HIP_UP)) hit(sim.pedHip, key, x, y, () => `胯 ${hp.x.toFixed(2)},${hp.y.toFixed(2)},${hp.z.toFixed(2)}`);
          };
          for (let step = 0; step < STEPS; step++) {
            time += DT;
            signals.update(DT);
            g.figures.begin(camera.position, time);
            const probing = step % Math.round(1 / DT) === 0;
            if (probing) bodiesStale = true;
            if (probing) figures.add = function (this: unknown, ...args: unknown[]) {
              try { probe(...(args as [{ elements: number[] }])); } catch { /* a figure the probe can't read */ }
              return figAdd.apply(figures, args);
            };
            try {
              drawing = '车流';
              g.traffic.update(DT, camera, who);
              drawing = '人流';
              g.crowd.update(DT, camera, who);
            } finally {
              if (probing) figures.add = figAdd;
            }
            g.figures.end();
            {
              const now = new Set<number>();
              for (const a of g.traffic.agents) {
                now.add(a.id);
                const cycle = a.type === VehicleType.EBike || a.type === VehicleType.Bike;
                const was = last.get(a.id) ?? { x: a.x, y: a.y, heading: a.heading, speed: a.speed, cycle, run: 0, trail: [] as number[], backs: 0 };
                const free = !a.stunned && !a.out && Math.abs(a.yaw) < 0.01 && Math.abs(a.spin) < 0.01;
                if (!free) was.trail.length = 0;
                else {
                  if (!cycle && last.has(a.id)) {
                    const turn = Math.abs(Math.atan2(Math.sin(a.heading - was.heading), Math.cos(a.heading - was.heading))) / DT;
                    if (turn > Math.max(a.speed, was.speed) / TURN_RADIUS + YAW_SLACK) hit(sim.carYaw, a.id, a.x, a.y);
                  }
                  was.run += Math.hypot(a.x - was.x, a.y - was.y);
                  // Turned back: facing the other way (over BACK_ANGLE) from where it faced within the last stretch.
                  const t = cycle ? time : was.run, keep = cycle ? CYCLE_BACK_T : BACK_RUN;
                  was.trail.push(t, a.heading);
                  while (was.trail.length > 2 && was.trail[0] < t - keep) was.trail.splice(0, 2);
                  if (!cycle && a.speed > 0.5 && tightOf(was.trail, was.run, a.heading) < TIGHT_R && junctionAt(a.x, a.y) >= 0 && !roadKinkAt(a.x, a.y)) hit(sim.carTight, a.id, a.x, a.y);
                  // A turning car's or bus's body over a raised pavement corner (V45 转弯续项, only printed): its corners and side middles.
                  if (!cycle && a.speed > 1 && junctionAt(a.x, a.y) >= 0) {
                    const fx = Math.sin(a.heading), fy = -Math.cos(a.heading), sp = a.spec;
                    for (const [u, v] of [[sp.hl, sp.hw], [sp.hl, -sp.hw], [0, sp.hw], [0, -sp.hw], [-sp.hl, sp.hw], [-sp.hl, -sp.hw]]) {
                      if (g.pavements.contains(a.x + fx * u - fy * v, a.y + fy * u + fx * v)) { hit(sim.carKerb, a.id, a.x, a.y); break; }
                    }
                  }
                  for (let i = 0; i < was.trail.length; i += 2) {
                    if (Math.cos(a.heading - was.trail[i + 1]) > Math.cos(BACK_ANGLE)) continue;
                    if (++was.backs > 1 && cycle) hit(sim.cycleShuttle, a.id, a.x, a.y);
                    hit(cycle ? sim.cycleBack : sim.carBack, a.id, a.x, a.y, () => legNote(a));
                    was.trail.length = 0;
                    break;
                  }
                }
                Object.assign(was, { x: a.x, y: a.y, heading: a.heading, speed: a.speed });
                last.set(a.id, was);
                if (Math.abs(a.speed) < 0.1 && !a.red && a.blocker > 0 && junctionAt(a.x, a.y) >= 0) {
                  const t = (jammed.get(a.id) ?? 0) + DT;
                  jammed.set(a.id, t);
                  if (t >= JAM_T) hit(sim.carJam, a.id, a.x, a.y);
                } else jammed.delete(a.id);
              }
              {
                const ags = g.traffic.agents, crossing = new Set<string>();
                for (let i = 0; i < ags.length; i++) for (let j = i + 1; j < ags.length; j++) {
                  const p = ags[i], q = ags[j];
                  if (p.ghost > 0 || q.ghost > 0 || Math.abs(p.x - q.x) > 14 || Math.abs(p.y - q.y) > 14 || Math.abs(p.z - q.z) > 2 || !bodiesCross(p, q)) continue;
                  const k = p.id < q.id ? `${p.id}:${q.id}` : `${q.id}:${p.id}`;
                  crossing.add(k);
                  const t = (overlapped.get(k) ?? 0) + DT;
                  overlapped.set(k, t);
                  if (t >= OVERLAP_T) hit(sim.carOverlap, k, (p.x + q.x) / 2, (p.y + q.y) / 2);
                }
                for (const k of [...overlapped.keys()]) if (!crossing.has(k)) overlapped.delete(k);
              }
              for (const [id, w] of last) {
                if (now.has(id)) continue;
                last.delete(id);
                // Gone beside the player, not wrecked: whatever the camera showed (the game's own test is its frustum).
                if (Math.hypot(w.x - px, w.y - py) < GONE_NEAR && !g.traffic.wrecks.some((k: { x: number; y: number }) => Math.hypot(k.x - w.x, k.y - w.y) < 3)) hit(sim.carGoneInView, id, w.x, w.y);
              }
            }
            // Sample every third frame after the first five seconds (the crowd settling in).
            if (step < 150 || step % 3) continue;
            for (const p of g.crowd.peds) {
              sim.peds++;
              if (p.state !== 0) { trail.delete(p); continue; }
              const main = carriagewayAt(p.x, p.y, 0.3, (e) => e.s !== RoadStandard.Main);
              // (Off a bus at an island stop, over the cycle lane at the island's end: their way crosses on purpose, V32.)
            if (main && !signals.onCrosswalk(p.x, p.y) && !belts.contains(p.x, p.y) && !(p.crossing && p.route.length)) hit(sim.pedOnMain, p, p.x, p.y, () => pedNote(p));
              if (g.shops.roomAt(p.x, p.y)) hit(sim.pedInShop, p, p.x, p.y);
              if (pillars.some(([x, y]) => Math.hypot(p.x - x, p.y - y) < 0.25)) hit(sim.pedAtPost, p, p.x, p.y);
              if (nearProp(p.x, p.y)) hit(sim.pedAtProps, p, p.x, p.y, () => pedNote(p));
              // Just walking (not at the lights, a bus stop, watching, arguing, fighting, swimming), yet
              // in the same 1.5 m for 8 s: stuck, standing or turning about on the spot (P54).
              let tr = trail.get(p);
              if (!tr) trail.set(p, (tr = []));
              let sp = spin.get(p);
              if (!sp) spin.set(p, (sp = []));
              let bk = backs.get(p);
              if (!bk) backs.set(p, (bk = { at: [], turns: [] }));
              if (p.waited > 0 || p.argue || p.watch || p.fight || p.bus || p.swim || p.grudge) tr.length = sp.length = bk.at.length = 0;
              else {
                // Turned back (P62): the way gone over the second before the middle sample against the second after.
                bk.at.push(p.x, p.y);
                if (bk.at.length > (2 * BACK_SAMPLES + 1) * 2) bk.at.splice(0, 2);
                if (bk.at.length === (2 * BACK_SAMPLES + 1) * 2) {
                  const a = bk.at, m = BACK_SAMPLES * 2, e = a.length - 2;
                  const ux = a[m] - a[0], uy = a[m + 1] - a[1], vx = a[e] - a[m], vy = a[e + 1] - a[m + 1];
                  const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
                  if (lu > BACK_GONE && lv > BACK_GONE && (ux * vx + uy * vy) / (lu * lv) < Math.cos(PED_BACK)) {
                    const x = a[m], y = a[m + 1];
                    // (hit() counts a who once: here a person in a 10 m cell.)
                    if (!pedIds.has(p)) pedIds.set(p, pedIds.size);
                    hit(sim.pedBack, `${pedIds.get(p)}:${Math.round(x / 10) * 10},${Math.round(y / 10) * 10}`, x, y);
                    if (bk.turns.some((_, i) => i % 3 === 0 && time - bk!.turns[i] < SHUTTLE_T && Math.hypot(bk!.turns[i + 1] - x, bk!.turns[i + 2] - y) < SHUTTLE_NEAR)) hit(sim.pedShuttle, p, x, y);
                    bk.turns.push(time, x, y);
                    bk.at.splice(0, m);
                  }
                }
                // Spinning (甲批, only printed): over the last SPIN_SAMPLES its heading turned SPIN_TURN all told, yet it
                // is within SPIN_NEAR of where it was (turning round and round at something in its way, P54's leftover).
                sp.push(p.x, p.y, p.heading);
                if (sp.length > SPIN_SAMPLES * 3) sp.splice(0, 3);
                if (sp.length === SPIN_SAMPLES * 3 && Math.hypot(p.x - sp[0], p.y - sp[1]) < SPIN_NEAR) {
                  let turned = 0;
                  for (let i = 5; i < sp.length; i += 3) turned += Math.abs(Math.atan2(Math.sin(sp[i] - sp[i - 3]), Math.cos(sp[i] - sp[i - 3])));
                  if (turned > SPIN_TURN) { hit(sim.pedSpin, p, p.x, p.y); sp.length = 0; }
                }
                tr.push(p.x, p.y);
                if (tr.length > STUCK_SAMPLES * 2) tr.splice(0, 2);
                if (tr.length === STUCK_SAMPLES * 2) {
                  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
                  for (let i = 0; i < tr.length; i += 2) {
                    x0 = Math.min(x0, tr[i]); x1 = Math.max(x1, tr[i]);
                    y0 = Math.min(y0, tr[i + 1]); y1 = Math.max(y1, tr[i + 1]);
                  }
                  if (x1 - x0 < 1.5 && y1 - y0 < 1.5) hit(sim.pedStuck, p, p.x, p.y);
                }
              }
            }
            for (const a of g.traffic.agents) {
              sim.cars++;
              if (belts.contains(a.x, a.y) && !belts.islandAt(a.x, a.y)) hit(sim.carInBelt, a.id, a.x, a.y, () => legNote(a));
              // The sightseeing carts (V11) are meant to be down the pedestrian streets.
              if (a.type === VehicleType.Car && CARS[a.model]?.lane !== 'walk') {
                // On a pedestrian or stone street (老巷 carries cars: R15), and on no street cars may use.
                // A paved street mapped as a car road (宫巷: R24) takes cars.
                let onPaved = false, onRoad = false;
                graph.forEachNear(a.x, a.y, 12, (e: GraphEdge, _s: number, d: number) => {
                  const walkOnly = (e.s === RoadStandard.Pedestrian || e.s === RoadStandard.Stone) && e.k > RoadClass.Minor;
                  if (walkOnly && d < e.w / 2) onPaved = true;
                  if (!walkOnly && e.k <= RoadClass.Minor && d < e.w / 2 + 0.5) onRoad = true;
                });
                if (onPaved && !onRoad) hit(sim.carOnPaved, a.id, a.x, a.y);
                // The body's four corners too (car-corners-paved).
                const fx = Math.sin(a.heading), fy = -Math.cos(a.heading), hl = a.spec.hl, hw = a.spec.hw;
                for (const [u, v] of [[hl, hw], [hl, -hw], [-hl, hw], [-hl, -hw]]) {
                  const cx = a.x + fx * u + Math.cos(a.heading) * v, cy = a.y + fy * u + Math.sin(a.heading) * v;
                  if (onPavedOnly(cx, cy)) { hit(sim.carCorner, a.id, cx, cy); break; }
                }
              }
              if (a.wait > 0.5 && (a.blocker === -3 || a.blocker === -4)) {
                const first = !sim.carBlocked.who.has(a.id);
                hit(sim.carBlocked, a.id, a.x, a.y);
                // Where, to 10 m, and by what (-3 a parked vehicle, -4 a fixed obstacle): cars held there.
                const k = `${a.blocker === -3 ? '停着的车' : '固定障碍'} ${fmt(Math.round(a.x / 10) * 10, Math.round(a.y / 10) * 10)}`;
                if (first) sim.blockedAt.set(k, (sim.blockedAt.get(k) ?? 0) + 1);
              }
              if (a.type === VehicleType.EBike || a.type === VehicleType.Bike) {
                for (let i = 0; i + 1 < balls.length; i += 2) {
                  if (Math.abs(balls[i] - a.x) < 1 && Math.abs(balls[i + 1] - a.y) < 1 && Math.hypot(balls[i] - a.x, balls[i + 1] - a.y) < BALL_RADIUS + 0.1) { hit(sim.rideOverBall, a.id, a.x, a.y); break; }
                }
              }
            }
          }
        }
      }
    } finally {
      Math.random = random;
      shared = (performance.now() - simT0) / 1000;
    }
    const where = `${SPOTS.map((s) => s[0]).join('、')} 各 ${STEPS} 步 × 种子 ${SEEDS.join(' / ')}：行人 ${sim.peds} 人次、车 ${sim.cars} 车次`;
    const spread = (t: Tally, unit: string) => `各种子 ${t.bySeed.join(' / ')}${unit}，采样 ${t.samples} 次`;
    /** The places, to the metre, most-hit first, with how many people or cars when more than one. */
    const spots = (t: Tally) => {
      const n = new Map<string, number>();
      for (const [x, y] of t.at) n.set(fmt(x, y), (n.get(fmt(x, y)) ?? 0) + 1);
      const s = [...n].sort((a, b) => b[1] - a[1]);
      return s.slice(0, 8).map(([k, c]) => (c > 1 ? `${k} ×${c}` : k)).join(' ') + (s.length > 8 ? ` … 共 ${s.length} 处` : '');
    };
    const cellsOf = (t: Tally) => Object.fromEntries(t.cells);
    const list = (id: string, t: Tally, unit = ' 人') => check(id, () => ({ value: t.at.length, detail: [where, spread(t, unit), ...(t.at.length ? [spots(t)] : []), ...t.notes.slice(0, 8).map((n) => `（只打印）${n}`)], cells: cellsOf(t) }));
    // R8：行人只从斑马线过大马路。
    await list('ped-crossings', sim.pedOnMain);
    // P5：行人不走进店里。
    await list('ped-in-shops', sim.pedInShop);
    // R10 R12 R13：车不开进绿化带。
    await list('traffic-in-belts', sim.carInBelt, ' 辆');
    // R14 R15：汽车不开上步行街、石板路、老巷。
    await list('cars-on-paved', sim.carOnPaved, ' 辆');
    // B12：行人不穿牌坊立柱。
    await list('ped-at-posts', sim.pedAtPost);
    // B18：行人不碰门口摆设。
    await list('ped-at-props', sim.pedAtProps);
    // P8 P54：行人卡住（不在等灯、等车、围观、理论、打架，却 8 秒走不出 1.5 m：站住或原地打转）。
    await check('ped-stuck', () => ({ value: sim.pedStuck.at.length, detail: [where, spread(sim.pedStuck, ' 人'), ...(sim.pedStuck.at.length ? [spots(sim.pedStuck)] : []),
      `（只打印，甲批）原地打转（${SPIN_SAMPLES / 10} s 里朝向累计转过 ${Math.round((SPIN_TURN * 180) / Math.PI)}°、离开不到 ${SPIN_NEAR} m）${sim.pedSpin.at.length} 人，${spread(sim.pedSpin, ' 人')}${sim.pedSpin.at.length ? '：' + spots(sim.pedSpin) : ''}`,
      `（只打印，丙4 P62）掉头（前后各 ${BACK_SAMPLES / 10} s 走出 ${BACK_GONE} m 以上、方向差 ${Math.round((PED_BACK * 180) / Math.PI)}° 以上，每人每 10 m 格算一次）${sim.pedBack.at.length} 人次，${spread(sim.pedBack, ' 人次')}${sim.pedBack.at.length ? '：' + spots(sim.pedBack) : ''}`,
      `（只打印，丙4 P62）来回（同一人 ${SHUTTLE_T} s 内在 ${SHUTTLE_NEAR} m 内又掉头）${sim.pedShuttle.at.length} 人，${spread(sim.pedShuttle, ' 人')}${sim.pedShuttle.at.length ? '：' + spots(sim.pedShuttle) : ''}`,
      `（只打印，修A）人的脚离地（高出脚下地面 ${FLOAT_UP} m 以上或陷下 ${FLOAT_DOWN} m 以上，每秒看一次，每 1 m 处算一次）${sim.pedFloat.at.length} 处，${spread(sim.pedFloat, ' 处')}${sim.pedFloat.at.length ? '：' + spots(sim.pedFloat) : ''}`,
      `（只打印，修A）胯部偏移（动作的胯离脚横向 ${HIP_OFF} m 以上或抬高 ${HIP_UP} m 以上）${sim.pedHip.at.length} 处，${spread(sim.pedHip, ' 处')}${sim.pedHip.at.length ? '：' + spots(sim.pedHip) : ''}`,
      ...[...sim.pedFloat.notes, ...sim.pedHip.notes].slice(0, 6).map((n) => `（只打印）${n}`)],
    cells: cellsOf(sim.pedStuck), sub: { 打转: { value: sim.pedSpin.at.length, cells: cellsOf(sim.pedSpin) }, 掉头: { value: sim.pedBack.at.length, cells: cellsOf(sim.pedBack) }, 来回: { value: sim.pedShuttle.at.length, cells: cellsOf(sim.pedShuttle) }, 脚离地: { value: sim.pedFloat.at.length, cells: cellsOf(sim.pedFloat) }, 胯偏: { value: sim.pedHip.at.length, cells: cellsOf(sim.pedHip) } } }));
    // V7：车被停着的车或固定障碍挡停（停了半秒以上）。
    await check('traffic-blocked', () => ({ value: sim.carBlocked.at.length, detail: [where, spread(sim.carBlocked, ' 辆'), [...sim.blockedAt].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ${n}`).join('，')], cells: cellsOf(sim.carBlocked) }));
    // V7：骑车的压到石球。
    await list('ride-over-balls', sim.rideOverBall, ' 辆');
    // 第 3 步第 1 批：汽车车身四个角都不上步行街、石板路、平江路（cars-on-paved 只看车中心）。先只打印。
    await list('car-corners-paved', sim.carCorner, ' 辆');
  }

  // ---------- 第 5 阶段：公交到站上下客（ISSUES V32） ----------

  // At a few stops, traffic and the crowd stepped by hand until buses have come and gone: people wait
  // at the stop, get on by the front door, off by the middle one, and the bus doesn't stand there for
  // ever. Counts what went wrong: a bus standing more than 35 s, someone waiting or just off a bus
  // standing in a motor lane, and no bus served at all.
  if (!only || only.includes('bus-riders')) {
    await check('bus-riders', () => {
      const random = Math.random;
      const shelters: ({ x: number; y: number; nx: number; ny: number } | null)[] = g.crowd.shelters;
      const STOPS = [20, 74, 8].filter((i) => shelters[i]);
      const camera: THREE.PerspectiveCamera = g.camera;
      /** In a lane motor traffic uses (not a cycle lane, not a planted island). */
      const inMotorLane = (x: number, y: number) => {
        let hit = false;
        graph.forEachNear(x, y, 12, (e: GraphEdge, _s: number, d: number) => {
          if (!hit && e.k <= RoadClass.Minor && !e.elevated && d < e.w / 2 - e.fence - e.belt - 0.1) hit = true;
        });
        return hit;
      };
      let served = 0, on = 0, off = 0;
      const bad: string[] = [];
      try {
        for (let n = 0; n < STOPS.length; n++) {
          const idx = STOPS[n], sh = shelters[idx]!;
          Math.random = seeded(500 + n);
          // (The cars' looks have a stream of their own, which every check before this one has drawn from: started over,
          // so the same buses come whether it runs alone or after the crowds; run after them none came, B118.)
          reseedLooks(0x51a + n);
          const px = sh.x - sh.nx * 4, py = sh.y - sh.ny * 4;
          g.player.teleport(px, py);
          g.traffic.reset();
          g.crowd.reset();
          signals.time = 0;
          camera.position.set(px, 30, -py + 30);
          camera.lookAt(px, 0, -py);
          camera.updateMatrixWorld();
          const who = { x: px, y: py, z: 0, speed: 0, vehicle: null };
          const stood = new Map<number, [number, number]>();
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const stepped = new Map<any, number>();
          let time = 0;
          for (let step = 0; step < 30 * 150; step++) {
            time += DT;
            const waiting = new Set(g.crowd.peds.filter((p: { bus: { stop: number } | null }) => p.bus?.stop === idx));
            const before = new Set(g.crowd.peds);
            signals.update(DT);
            g.figures.begin(camera.position, time);
            g.traffic.update(DT, camera, who);
            g.crowd.update(DT, camera, who);
            g.figures.end();
            const buses = g.traffic.servingBuses().filter((b: { stop: number }) => b.stop === idx);
            for (const b of buses) {
              const t = stood.get(b.id);
              stood.set(b.id, [t?.[0] ?? time, time]);
            }
            const now = new Set(g.crowd.peds);
            for (const p of waiting) if (!now.has(p) && buses.length) on++;
            for (const p of g.crowd.peds) {
              if (before.has(p) || p.bus) continue;
              if (buses.some((b: { x: number; y: number }) => Math.hypot(p.x - b.x, p.y - b.y) < 6)) { off++; stepped.set(p, time); }
            }
            if (step % 30) continue;
            for (const [p, t] of stepped) {
              if (time - t < 3) continue;
              stepped.delete(p);
              if (now.has(p) && p.state === 0 && inMotorLane(p.x, p.y)) bad.push(`下车 3 秒还在车道上 ${fmt(p.x, p.y)}`);
            }
            for (const p of g.crowd.peds) if (p.bus?.stop === idx && !p.bus.boarding && inMotorLane(p.x, p.y)) bad.push(`等车的站在车道上 ${fmt(p.x, p.y)}`);
          }
          for (const [, [t0, t1]] of stood) {
            served++;
            if (t1 - t0 > 35) bad.push(`第 ${idx} 站停了 ${Math.round(t1 - t0)} 秒`);
          }
        }
      } finally {
        Math.random = random;
      }
      if (!served) bad.push('没有公交到站');
      return { value: bad.length, detail: [`${STOPS.length} 个站各 150 秒：到站 ${served} 辆、上车 ${on} 人、下车 ${off} 人`, ...bad.slice(0, 6)] };
    });
  }

  // ---------- 第 5 阶段：碰撞和动量（ISSUES V13 V14 P25 P26） ----------

  // Crashes driven by hand, frame by frame, at the same streets as above: into big trees and lone
  // lamp posts, knocking people down, jumping out of a moving car, ramming parked cars, rolling over,
  // smashing windows and doors, a car going up, lamps falling on cars and people, people thrown into
  // people. Each check counts the runs that went wrong.
  const physIds = ['crash-trunks', 'crash-lamps', 'ragdolls-up', 'hurt-or-argue', 'crowd-watch', 'bail-out', 'crash-momentum', 'rollover', 'glass-doors', 'traffic-knocks', 'explosion', 'bus-glass', 'fire-spread', 'ebike-fire', 'swim-out', 'post-falls-on', 'body-bowls', 'bodies-apart', 'rider-tumble', 'board-in-out', 'lift-fallen', 'kickstand', 'pedal-feet', 'green-pipe', 'car-budget', 'car-budget-fine', 'boot-pops', 'cycle-back', 'cycle-bail', 'jack-still'];
  if (!only || physIds.some((id) => only.includes(id))) {
    const random = Math.random;
    Math.random = seeded(3);
    const fleet = g.fleet, posts = g.posts, player = g.player, ragdolls = g.ragdolls;
    const DT = 1 / 60;
    try {
      /** Moves the physics on n frames (no traffic or crowd about), calling fn after each. */
      const step = (n: number, fn?: (i: number) => boolean | void) => {
        for (let i = 0; i < n; i++) {
          g.driver?.update(DT, null);
          for (const d of [...g.loose]) d.update(DT, null);
          fleet.update(DT, walls);
          ragdolls.update(DT, g.ragWorld, g.ragNear);
          if (!g.driver) player.update(DT, g.input, g.view.yaw);
          const p = player.position;
          posts.update(DT, p.x, -p.z);
          if (fn?.(i)) return;
        }
      };
      /** Back as before: out of the car, everything stood up and tidied away. */
      const tidy = () => {
        g.abortBoarding();
        if (g.driver) { g.driver.speed = g.driver.slip = 0; g.exit(undefined, true); }
        for (const d of [...g.loose]) d.release();
        g.loose.length = 0;
        player.recover();
        ragdolls.clear();
        posts.standUp();
        for (const v of fleet.standalone) v.transient = true;
        fleet.prune(1e7, 1e7, 0);
        g.wrecks.reset();
        g.bits.reset();
        g.flames.reset();
      };
      /** A straight, clear run of `dist` m on the level up to map point t (nothing in the way but t itself). */
      const runUp = (t: { x: number; y: number }, dist: number, it = -1, target?: unknown, angles?: number[]) => {
        for (const ang of angles ?? Array.from({ length: 24 }, (_, a) => (a / 24) * Math.PI * 2)) {
          const ux = Math.cos(ang), uy = Math.sin(ang);
          const sx = t.x - ux * dist, sy = t.y - uy * dist, z = terrain.heightAt(sx, sy);
          if (Math.abs(z - terrain.heightAt(t.x, t.y)) > 0.25 || terrain.isOpenWater(sx, sy, z)) continue;
          let ok = true;
          // Walls a car's width either side, all the way to it.
          // (Low ones too: a planter's knee-high wall stops a car as surely as a house's.)
          // (Every 30 cm across: a concrete utility pole is only 36 cm.)
          for (let off = -1.2; off <= 1.21; off += 0.3) {
            for (const hh of [0.05, 0.4]) if (walls.raycast(sx - uy * off, sy + ux * off, z + hh, t.x - ux * 0.6 - uy * off, t.y - uy * 0.6 + ux * off, z + hh, true) < 0.999) ok = false;
          }
          for (let s = 0; ok && s < dist - 1; s += 0.8) {
            const x = sx + ux * s, y = sy + uy * s;
            // (On the level all the way, and over no planted belt's kerb, a car's width across: a run into 乐桥's
            // underpass ramp had the car stop short of the one it was to hit, P51, T28.)
            for (const off of [-0.9, 0, 0.9]) {
              const px = x - uy * off, py = y + ux * off;
              if (Math.abs(terrain.heightAt(px, py, z) - z) > 0.25 || belts.contains(px, py)) ok = false;
            }
            const post = posts.nearest(x, y, 1.5, ['trunk', 'lamp', 'fixture', 'sapling']);
            if (post && post.it !== it) ok = false;
            const v = fleet.nearest(x, y, 2.2, z);
            if (v && v !== target) ok = false;
          }
          if (ok) return { sx, sy, ang, z, ux, uy };
        }
        return null;
      };
      /** Clear runs of `len` m on the level near the streets checked, nothing at their end (for jumping out). */
      const openRuns = (len: number, n: number) => {
        const out: { sx: number; sy: number; ang: number; z: number; ux: number; uy: number }[] = [];
        for (const [, x0, y0] of SPOTS) {
          for (let k = 0; k < 16 && out.length < n; k++) {
            const r = 5 + k * 4, a0 = k * 2.4;
            const sx = x0 + Math.cos(a0) * r, sy = y0 + Math.sin(a0) * r;
            const run = runUp({ x: sx + Math.cos(a0 + 1.3) * len, y: sy + Math.sin(a0 + 1.3) * len }, len);
            if (run) { out.push(run); break; }
          }
        }
        return out;
      };
      /** At the wheel of a new car at the start of a run, going `speed` along it. */
      const drive = (run: { sx: number; sy: number; ang: number; z: number }, speed: number) => {
        const h = Math.atan2(Math.cos(run.ang), -Math.sin(run.ang));
        player.teleport(run.sx, run.sy);
        const v = fleet.spawn(VehicleType.Car, run.sx, run.sy, h, 3, run.z, undefined, 0);
        v.transient = true;
        g.enter(v);
        g.driver.speed = speed;
        return v;
      };
      /** Posts of the kinds asked, standing alone (nothing else within 2.5 m), round the streets checked. */
      const lone = (kinds: ('trunk' | 'lamp' | 'fixture' | 'sapling')[], n: number) => {
        const found = new Map<number, { it: number; x: number; y: number; r: number }>();
        for (const [, x0, y0] of SPOTS) {
          for (let r = 10; r < 320 && found.size < n * 3; r += 12) {
            for (let a = 0; a < 10; a++) {
              const t = posts.nearest(x0 + Math.cos(a * 0.628) * r, y0 + Math.sin(a * 0.628) * r, 12, kinds);
              if (!t || found.has(t.it)) continue;
              if (!posts.others(t.x, t.y, 2.5, t.it)) found.set(t.it, t);
            }
          }
        }
        return [...found.values()];
      };
      tidy();

      // V14：汽车 13 m/s 撞大树：撞上停住，不穿过去。
      const trunks: [number, number][] = [];
      let trunkRuns = 0;
      for (const t of lone(['trunk'], 12)) {
        if (trunkRuns >= 12) break;
        const run = runUp(t, 16, t.it);
        if (!run) continue;
        trunkRuns++;
        const v = drive(run, 13);
        let through = false;
        step(150, () => { if (fleet.distanceToBody(v, t.x, t.y) < 0.02) through = true; return through; });
        if (through) trunks.push([t.x, t.y]);
        tidy();
      }
      await check('crash-trunks', () => ({ value: trunks.length, detail: [`${trunkRuns} 次撞大树`, ...(trunks.length ? [`穿过去：${places(trunks)}`] : [])] }));

      // V14：汽车 13 m/s 撞路灯：灯杆撞断倒下，车只损失断它的那一点速度（剩一半以上）。
      const lamps: [number, number][] = [];
      let lampRuns = 0, kept = 0;
      for (const t of lone(['lamp'], 12)) {
        if (lampRuns >= 12) break;
        const run = runUp(t, 16, t.it);
        if (!run) continue;
        lampRuns++;
        drive(run, 13);
        let before = 0, after = -1;
        step(150, (i) => {
          if (posts.standing(t.it)) before = Math.abs(g.driver.speed);
          else if (after < 0 && i > 0) after = Math.abs(g.driver.speed);
          return after >= 0;
        });
        if (after < 0 || after < before * 0.5) lamps.push([t.x, t.y]);
        else kept += after / before;
        tidy();
      }
      await check('crash-lamps', () => ({ value: lamps.length, detail: [`${lampRuns} 次撞路灯，撞断后车速平均剩 ${Math.round((kept / Math.max(1, lampRuns - lamps.length)) * 100)}%`, ...(lamps.length ? [`没撞断或车停住：${places(lamps)}`] : [])] }));

      // P25：路人被 9 m/s 撞倒：软下来、落地、12 秒内爬起来，不落水、不卡在墙里、不陷进地面。
      const stuck: [number, number][] = [], reasons: string[] = [];
      let knocked = 0;
      const crowd = g.crowd;
      // (Each person on a seed of their own, as hurt-or-argue: on the one stream for the whole block, a tree moved
      // anywhere in town changed what the crash checks before drew, and so who stood here, how big, which way:
      // ragdolls-up came and went with the data, r9 临顿路 (167,688), ISSUES P25 复发.)
      const blockRandom = Math.random;
      for (const [, x0, y0] of SPOTS) {
        for (let k = 0; k < 2; k++) {
          Math.random = seeded(40 + knocked);
          const a = k * Math.PI;
          // A place to stand off the carriageway near the street (crowd.free), facing round the compass.
          let spot: { x: number; y: number; heading: number } | null = null;
          for (let r = 2; r < 40 && !spot; r += 1.5) {
            const x = x0 + Math.cos(r * 1.7 + k) * r, y = y0 + Math.sin(r * 1.7 + k) * r;
            if (crowd.free(x, y)) spot = { x, y, heading: r * 0.9 };
          }
          if (!spot) continue;
          const near = crowd.nearestLeg(spot.x, spot.y);
          if (!near) continue;
          const p = crowd.add(spot.x, spot.y, near.leg, near.t, near.offset, randomLook(Math.random, 'walk'));
          knocked++;
          crowd.knockDown(p, Math.cos(a + spot.heading) * 9, Math.sin(a + spot.heading) * 9, 0.55, 1.5);
          const rag = p.rag;
          step(720, () => rag.phase === 'done' || rag.phase === 'swim');
          const fx = rag.feet.x, fy = -rag.feet.z, ground = terrain.heightAt(fx, fy, rag.feet.y);
          const pos = { x: fx, y: fy };
          walls.resolveCircle(pos, 0.2, ground);
          // (Into the canal they swim out: swim-out, ISSUES P41.)
          const why = rag.phase === 'swim' ? '' : rag.phase !== 'done' ? '没起来' : terrain.isOpenWater(fx, fy, ground) ? '落水' : Math.hypot(pos.x - fx, pos.y - fy) > 0.1 ? '卡墙' : Math.abs(rag.feet.y - ground) > 0.4 ? `高差 ${(rag.feet.y - ground).toFixed(2)}` : '';
          if (why) { stuck.push([fx, fy]); reasons.push(why); }
          crowd.peds.splice(crowd.peds.indexOf(p), 1);
          tidy();
        }
      }
      Math.random = blockRandom;
      await check('ragdolls-up', () => ({ value: stuck.length, detail: [`${knocked} 人被撞倒`, ...(stuck.length ? [`没爬起来、落水、卡墙或陷地：${places(stuck)}（${reasons.join('、')}）`] : [])] }));

      // P39：被主角撞，14 m/s 重的倒地不起（15 秒还躺着）；5 m/s 轻的爬起来走到主角跟前（主角步行、在 6 m 外）理论，主角在 100 m 外就不去。
      const wrong: [number, number][] = [], wrongWhy: string[] = [];
      let hurtRuns = 0;
      const cam: THREE.PerspectiveCamera = g.camera;
      for (const [, x0, y0] of SPOTS.slice(0, 4)) {
        let spot: { x: number; y: number } | null = null, mine: { x: number; y: number } | null = null;
        for (let r = 2; r < 40 && !spot; r += 1.5) {
          const x = x0 + Math.cos(r * 1.7) * r, y = y0 + Math.sin(r * 1.7) * r;
          if (!crowd.free(x, y)) continue;
          // Where the player stands, 6 m off along the pavement.
          for (const a of [0, 1, 2, 3, 4, 5]) {
            const px = x + Math.cos(a) * 6, py = y + Math.sin(a) * 6;
            if (crowd.free(px, py) && walls.raycast(x, y, 1, px, py, 1) >= 1) { mine = { x: px, y: py }; break; }
          }
          if (mine) spot = { x, y };
        }
        if (!spot || !mine) continue;
        const sp = spot;
        for (const [kind, speed, playerAt] of [['重', 14, mine], ['轻', 5, mine], ['轻、主角走远', 5, { x: sp.x + 100, y: sp.y }]] as const) {
          hurtRuns++;
          player.teleport(playerAt.x, playerAt.y);
          const who = { x: playerAt.x, y: playerAt.y, z: terrain.heightAt(playerAt.x, playerAt.y), speed: 0, vehicle: null };
          cam.position.set(sp.x, 30, -sp.y + 30);
          cam.lookAt(sp.x, 0, -sp.y);
          cam.updateMatrixWorld();
          const near = crowd.nearestLeg(sp.x, sp.y);
          if (!near) continue;
          const p = crowd.add(sp.x, sp.y, near.leg, near.t, near.offset, randomLook(Math.random, 'walk'));
          const a = Math.atan2(sp.y - mine.y, sp.x - mine.x);
          crowd.knockDown(p, Math.cos(a) * speed, Math.sin(a) * speed, 0.55, 1.5, speed, true);
          let argued = false, closest = Infinity;
          const trail: [string, string][] = [];
          for (let k = 0; k < 60 * 25; k++) {
            ragdolls.update(DT, g.ragWorld, g.ragNear);
            crowd.update(DT, cam, who);
            if (!crowd.peds.includes(p)) break;
            if (!p.rag) closest = Math.min(closest, Math.hypot(p.x - who.x, p.y - who.y));
            if (p.argue?.mode === 'talk') argued = true;
            const m = p.rag ? 'down' : p.argue ? p.argue.mode : `walk${p.state}`;
            if (trail[trail.length - 1]?.[0] !== m) trail.push([m, `${(k / 60).toFixed(1)}s ${Math.hypot(p.x - who.x, p.y - who.y).toFixed(1)}m`]);
            if (kind === '重' && k === 60 * 15) break;
          }
          const why = kind === '重' ? (!p.rag || p.rag.phase === 'done' ? '重伤爬起来了' : '')
            // (Setting off for them and giving up where there's no way across, the river between, counts.)
            : kind === '轻' ? (p.rag ? '轻伤没起来' : !argued && !trail.some((t) => t[0] === 'go') ? `没去理论（最近 ${closest.toFixed(1)} m，${crowd.peds.includes(p) ? `状态 ${p.state}、${p.argue?.mode ?? '没在理论'}` : '人没了'}；${trail.map((t) => t.join(' ')).join(' → ')}）` : '')
            : argued ? '主角走远了还去理论' : '';
          if (why) { wrong.push([sp.x, sp.y]); wrongWhy.push(why); }
          crowd.reset();
          tidy();
        }
      }
      await check('hurt-or-argue', () => ({ value: wrong.length, detail: [`${hurtRuns} 次（重伤、轻伤、轻伤主角走远各一次 × 街口）`, ...(wrong.length ? [`${places(wrong)}（${wrongWhy.join('、')}）`] : [])] }));

      // P40：有人被撞倒，旁边 12 m 内的路人走过来围着看（倒着时有人站定在离身体 1.5–7 m、人行道上，不跑开、不下车道、不站到离骨盆 0.9 m 以内），
      // 人起来后 30 秒内散开。轻伤、主角在 100 m 外（不去理论），一个街口 8 个路人。
      const badWatch: [number, number][] = [], badWatchWhy: string[] = [];
      let watchRuns = 0, watchers = 0;
      for (const [, x0, y0] of SPOTS) {
        let sp: { x: number; y: number } | null = null;
        for (let r = 2; r < 40 && !sp; r += 1.5) {
          const x = x0 + Math.cos(r * 1.7) * r, y = y0 + Math.sin(r * 1.7) * r;
          if (crowd.free(x, y) && !crowd.offKerb(x, y)) sp = { x, y };
        }
        if (!sp) continue;
        // (Each street corner from a crowd and a seed of its own: the first took over whoever the checks before had
        // left about, and who came to watch went by them, P51, T28.)
        crowd.reset();
        Math.random = seeded(900 + watchRuns);
        watchRuns++;
        const far = { x: sp.x + 100, y: sp.y, z: terrain.heightAt(sp.x + 100, sp.y), speed: 0, vehicle: null };
        player.teleport(far.x, far.y);
        cam.position.set(sp.x, 30, -sp.y + 30);
        cam.lookAt(sp.x, 0, -sp.y);
        cam.updateMatrixWorld();
        const near = crowd.nearestLeg(sp.x, sp.y);
        if (!near) continue;
        const others: { p: any; kerb: boolean }[] = [];
        for (let i = 0; i < 24 && others.length < 8; i++) {
          const a = i * 2.4, r = 4 + (i % 4) * 2.5, x = sp.x + Math.cos(a) * r, y = sp.y + Math.sin(a) * r;
          if (!crowd.free(x, y) || crowd.offKerb(x, y)) continue;
          const n = crowd.nearestLeg(x, y);
          if (n) others.push({ p: crowd.add(x, y, n.leg, n.t, n.offset, randomLook(Math.random, 'walk')), kerb: true });
        }
        const p = crowd.add(sp.x, sp.y, near.leg, near.t, near.offset, randomLook(Math.random, 'walk'));
        crowd.knockDown(p, 5, 0, 0.55, 1.5, 5);
        (crowd as any).gather(p, 16);
        let upWhere = '', came = 0, fled = 0, offKerb = 0, upAt = -1, left = -1, closeMin = Infinity;
        const at10 = new Set<any>();
        for (let k = 0; k < 60 * 60; k++) {
          ragdolls.update(DT, g.ragWorld, g.ragNear);
          crowd.update(DT, cam, far);
          for (const o of others) {
            if (!crowd.peds.includes(o.p)) continue;
            if (o.p.state === 2) fled++;
            if (o.p.watch && crowd.offKerb(o.p.x, o.p.y)) offKerb++;
            if (o.p.watch && p.rag && o.p.speed < 0.3 && p.rag.speed() < 0.5) closeMin = Math.min(closeMin, Math.hypot(o.p.x - p.rag.x, o.p.y - p.rag.y));
          }
          // Stood still watching, the body down or them just up.
          for (const o of others) {
            const d = p.rag ? Math.hypot(o.p.x - p.rag.x, o.p.y - p.rag.y) : Math.hypot(o.p.x - p.x, o.p.y - p.y);
            if (o.p.watch && o.p.speed < 0.3 && d > 1.5 && d < 7) at10.add(o.p);
          }
          if (upAt < 0 && !p.rag && p.state !== 1) {
            upAt = k;
            upWhere = others.map((o) => `${o.p.watch ? '看' : o.p.state}${Math.hypot(o.p.x - p.x, o.p.y - p.y).toFixed(1)}${crowd.offKerb(p.x, p.y) ? '车道' : ''}`).join('/');
          }
          if (upAt >= 0 && left < 0 && others.every((o) => !o.p.watch)) left = k;
          if (left >= 0) break;
        }
        came = at10.size;
        watchers += came;
        const why = came < 2 ? `只有 ${came}/${others.length} 人围过来，倒地 ${upAt < 0 ? '没起' : (upAt / 60).toFixed(1) + ' 秒'}，起来时 ${upWhere}` : fled ? '有人跑开' : offKerb ? `围观的人站上车道（${(offKerb / 60).toFixed(1)} 人秒）` : closeMin < 0.9 ? `站到身上 ${closeMin.toFixed(1)} m` : upAt < 0 ? '倒地的人没起来' : left < 0 || (left - upAt) / 60 > 30 ? '起来后围观的人不散' : '';
        if (why) { badWatch.push([sp.x, sp.y]); badWatchWhy.push(why); }
        crowd.reset();
        tidy();
      }
      await check('crowd-watch', () => ({ value: badWatch.length, detail: [`${watchRuns} 个街口，站定围着看的 ${watchers} 人`, ...(badWatch.length ? [`${places(badWatch)}（${badWatchWhy.join('、')}）`] : [])] }));

      // P26：14 m/s 跳车：主角倒地后爬起来，车没人开继续往前溜。
      const bails: [number, number][] = [];
      let bailRuns = 0;
      for (const run of openRuns(40, 8)) {
        if (bailRuns >= 6) break;
        bailRuns++;
        const v = drive(run, 14);
        step(20);
        const x0 = v.x, y0 = v.y;
        g.exit();
        const limp = !!player.rag;
        step(90);
        const rolled = Math.hypot(v.x - x0, v.y - y0);
        step(720, () => !player.rag);
        // Up again, the figure is drawn facing the way the player is heading (P28).
        step(5);
        player.object.updateWorldMatrix(true, false);
        const e = player.object.matrixWorld.elements;
        const facing = Math.abs(Math.atan2(Math.sin(Math.atan2(e[8], e[10]) - player.heading), Math.cos(Math.atan2(e[8], e[10]) - player.heading)));
        if (!limp || rolled < 8 || player.rag || facing > 0.05) bails.push([run.sx, run.sy]);
        tidy();
      }
      await check('bail-out', () => ({ value: bails.length, detail: [`${bailRuns} 次跳车`, ...(bails.length ? [`没摔倒、车没溜、没爬起来或爬起来朝向反了：${places(bails)}`] : [])] }));

      // V13：汽车 10 m/s 撞停着的车：撞后一帧两车的动量和撞前差不到两成。
      const pushes: [number, number][] = [];
      let pushRuns = 0, worst = 0;
      const parked: { x: number; y: number }[] = [];
      for (const [, x0, y0] of SPOTS) fleet.near(x0, y0, 120, (v: { type: number; x: number; y: number }) => { if (v.type === VehicleType.Car && parked.length < 80) parked.push(v); });
      for (const target of parked) {
        if (pushRuns >= 8) break;
        const run = runUp(target, 14, -1, target);
        if (!run) continue;
        pushRuns++;
        const car = drive(run, 10);
        let p0x = 0, p0y = 0, done = false;
        // Each by its own mass (V21: a parked SUV weighs more than the saloon hitting it).
        const m1 = g.driver.handling.mass, m2 = massOf(target as unknown as Parameters<typeof massOf>[0]);
        step(150, () => {
          const s = fleet.shoved.get(target);
          if (!s) { p0x = m1 * g.driver.vx; p0y = m1 * g.driver.vy; return false; }
          const err = Math.hypot(m1 * g.driver.vx + m2 * s.vx - p0x, m1 * g.driver.vy + m2 * s.vy - p0y) / (Math.hypot(p0x, p0y) || 1);
          worst = Math.max(worst, err);
          if (err > 0.2) pushes.push([target.x, target.y]);
          done = true;
          return true;
        });
        if (!done) pushes.push([target.x, target.y]);
        void car;
        tidy();
      }
      await check('crash-momentum', () => ({ value: pushes.length, detail: [`${pushRuns} 次撞停着的车，动量差最多 ${Math.round(worst * 100)}%`, ...(pushes.length ? [`没撞上或动量差两成以上：${places(pushes)}`] : [])] }));

      // V15：横着滑向路缘：12 m/s 绊到路缘翻车，4 m/s 不翻。
      const rolls: [number, number][] = [];
      let rollRuns = 0;
      const lampsData = world.lamps ?? [];
      for (let i = 0; i + 2 < lampsData.length && rollRuns < 12; i += 3 * 7) {
        const [x, y, a] = [lampsData[i], lampsData[i + 1], lampsData[i + 2]];
        // Open road beside a lamp's kerb, level, nothing about.
        const nx = Math.cos(a), ny = Math.sin(a), cx = x + nx * 3.2, cy = y + ny * 3.2;
        const zc = terrain.heightAt(cx, cy), zl = terrain.heightAt(x, y);
        if (zl - zc < 0.14 || zl - zc > 0.3 || terrain.isOpenWater(cx, cy, zc)) continue;
        let ok = true;
        for (let k = -7; k <= 7 && ok; k++) {
          const qx = cx - ny * k, qy = cy + nx * k;
          if (Math.abs(terrain.heightAt(qx, qy) - zc) > 0.05 || fleet.nearest(qx, qy, 3, zc) || posts.nearest(qx, qy, 2.6, ['trunk', 'lamp', 'fixture', 'sapling'])) ok = false;
          const wp = { x: qx, y: qy };
          walls.resolveCircle(wp, 1.5, zc, true);
          if (Math.hypot(wp.x - qx, wp.y - qy) > 0.01) ok = false;
        }
        if (!ok) continue;
        const fast = rollRuns % 2 === 0;
        rollRuns++;
        const h = Math.atan2(-ny, -nx);
        player.teleport(cx, cy);
        const v = fleet.spawn(VehicleType.Car, cx, cy, h, 3, zc, undefined, 0);
        v.transient = true;
        g.enter(v);
        g.driver.speed = 3;
        g.driver.slip = fast ? -12 : -4;
        let tipped = false;
        step(300, () => { if (g.driver.rolling) tipped = true; return false; });
        if (fast ? !tipped : tipped) rolls.push([cx, cy]);
        tidy();
      }
      await check('rollover', () => ({ value: rolls.length, detail: [`${rollRuns} 次横滑撞路缘（一半 12 m/s、一半 4 m/s）`, ...(rolls.length ? [`快的没翻或慢的翻了：${places(rolls)}`] : [])] }));

      /** Someone standing still at (x, y) (crowd.add's), or null where nobody can stand. */
      const stand = (x: number, y: number) => {
        const near = crowd.nearestLeg(x, y);
        if (!near) return null;
        const p = crowd.add(x, y, near.leg, near.t, near.offset, randomLook(Math.random, 'walk'));
        p.mvx = p.mvy = 0;
        return p;
      };
      const dropPeople = () => { for (let i = crowd.peds.length - 1; i >= 0; i--) if (crowd.peds[i].checkMade) crowd.peds.splice(i, 1); };

      // V16：13 m/s 撞停着的车的侧面：那边车窗碎、车门撞松或撞掉，撞人的车挡风玻璃裂；4 m/s 碰一下什么都不坏。
      const smashes: [number, number][] = [];
      let smashRuns = 0, slowRuns = 0;
      const cars: { x: number; y: number; heading: number }[] = [];
      // An ordinary car (a saloon's weight or so: a heavy one takes a smaller knock, V21).
      for (const [, x0, y0] of SPOTS) fleet.near(x0, y0, 220, (v: { type: number; model: number; x: number; y: number; heading: number }) => { if (v.type === VehicleType.Car && carShape(v.model)?.doors && massOf(v as Parameters<typeof massOf>[0]) <= 1.2 && cars.length < 400) cars.push(v); });
      for (const target of cars) {
        if (smashRuns + slowRuns >= 10) break;
        const h = target.heading, sides = [Math.atan2(-Math.sin(h), -Math.cos(h)), Math.atan2(Math.sin(h), Math.cos(h))];
        const run = runUp(target, 14, -1, target, sides);
        if (!run) continue;
        const fast = smashRuns < 6;
        if (fast) smashRuns++; else slowRuns++;
        const car = drive(run, fast ? 13 : 4);
        step(90);
        const w = (target as { wreck?: { panes: THREE.Vector4; panesB: THREE.Vector4; look: THREE.Vector4 } }).wreck, mine = (car as { wreck?: { panes: THREE.Vector4 } }).wreck;
        const side = w ? Math.max(w.panes.z, w.panes.w, w.panesB.x, w.panesB.y) : 0, door = w ? w.look.x & 30 : 0, screen = mine?.panes.x ?? 0;
        if (fast ? side < 2 || !door || screen < 1 : side > 0 || (w?.look.x ?? 0) > 0 || screen > 0 || (w?.panes.x ?? 0) > 0) smashes.push([target.x, target.y]);
        tidy();
      }
      await check('glass-doors', () => ({ value: smashes.length, detail: [`${smashRuns} 次 13 m/s、${slowRuns} 次 4 m/s 撞车侧面`, ...(smashes.length ? [`快的没碎没松或慢的坏了：${places(smashes)}`] : [])] }));

      // V33：车流里的车侧面被追着连撞几下（每下都不到出车流的 4.5 m/s）：合起来够了就出车流，照单独的车碎窗松门；
      // 只挨一下，留在车流里什么都不坏。
      const knocksBad: string[] = [];
      let knockRuns = 0;
      {
        const traffic = g.traffic, cam: THREE.PerspectiveCamera = g.camera;
        for (const [name, px, py] of SPOTS) {
          if (knockRuns >= 6) break;
          Math.random = seeded(11 + knockRuns);
          player.teleport(px, py);
          traffic.reset();
          cam.position.set(px, 30, -py + 30);
          cam.lookAt(px, 0, -py);
          cam.updateMatrixWorld();
          const who = { x: px, y: py, z: terrain.heightAt(px, py), speed: 0, vehicle: null };
          for (let k = 0; k < 120; k++) traffic.update(DT, cam, who);
          // (A saloon's weight or so, as the 3.9 m/s a knock is meant to be: the 0.7 小电动车 takes 4.8 from one, past the 4.5 that
          // puts a car out of traffic, so one knock was enough and three never added up to a crash; which car comes first
          // turns on what the checks before drew, 平江路 / 十全街 in round 11.)
          const a = traffic.agents.find((o: any) => o.type === VehicleType.Car && carShape(o.model)?.doors && massOf(o) >= 0.9 && massOf(o) <= 1.2 && CARS[o.model]?.lane !== 'walk');
          if (!a) continue;
          const many = knockRuns % 2 === 0;
          knockRuns++;
          // From its left side, square on, at the middle of the doors.
          const fx = Math.sin(a.heading), fy = -Math.cos(a.heading), lx = -fy, ly = fx;
          const hits = many ? 3 : 1, seen: string[] = [], had = new Set(fleet.standalone);
          for (let k = 0; k < hits; k++) {
            if (!traffic.agents.includes(a)) break;
            const pos = { x: a.x + lx * (a.spec.hw + 0.3), y: a.y + ly * (a.spec.hw + 0.3) };
            const before = a.jolt;
            // (Coming on at it again as it's shoved off: 6.5 m/s faster than it goes, each time.)
            traffic.strike(pos, 0.45, a.z, -lx * 6.5 + fx * a.speed + a.kvx, -ly * 6.5 + fy * a.speed + a.kvy, VehicleType.Car);
            seen.push((a.jolt - before).toFixed(1));
            traffic.update(DT, cam, who);
          }
          const left = !traffic.agents.includes(a);
          let broke = false;
          for (const v of fleet.standalone as any[]) if (!had.has(v) && v.wreck && (Math.max(v.wreck.panes.z, v.wreck.panes.w, v.wreck.panesB.x, v.wreck.panesB.y) >= 2 || (v.wreck.look.x & 30))) broke = true;
          if (many && (!left || !broke)) knocksBad.push(`${name} 连挨三下${left ? '出了车流没坏' : '还在车流里'}（每下 ${seen.join('/')}）`);
          if (!many && (left || broke)) knocksBad.push(`${name} 挨一下（${seen.join('/')}）就${left ? '出了车流' : '坏了'}`);
          traffic.reset();
          tidy();
        }
      }
      await check('traffic-knocks', () => ({ value: knocksBad.length + (knockRuns < 4 ? 1 : 0), detail: [`${knockRuns} 次（一半连挨三下、一半挨一下，每下约 3.9 m/s）`, ...knocksBad] }));

      // V16：车况到零：着火，十二秒内爆炸，车被掀起来，旁边 4 m 的人被冲倒，前面 6.5 m 的车被推开。
      const booms: [number, number][] = [];
      let boomRuns = 0;
      for (const run of openRuns(30, 3)) {
        boomRuns++;
        const h = Math.atan2(Math.cos(run.ang), -Math.sin(run.ang));
        const x = run.sx + run.ux * 10, y = run.sy + run.uy * 10;
        const v = fleet.spawn(VehicleType.Car, x, y, h, 0, run.z, undefined, 0);
        v.transient = true;
        v.health = 0;
        const other = fleet.spawn(VehicleType.Car, x + run.ux * 6.5, y + run.uy * 6.5, h, 2, run.z, undefined, 0);
        other.transient = true;
        const ped = stand(x - run.uy * 4, y + run.ux * 4);
        if (ped) ped.checkMade = true;
        let blown = -1, top = 0, down = false;
        const ox = other.x, oy = other.y;
        for (let i = 0; i < 16 * 60; i++) {
          step(1);
          g.wrecks.update(DT, player.position.x, -player.position.z);
          if (v.wreck?.blown && blown < 0) blown = i * DT;
          if (blown >= 0 && v.object) top = Math.max(top, v.object.position.y - v.z);
          if (ped?.rag) down = true;
          if (blown >= 0 && i * DT > blown + 3) break;
        }
        const pushed = Math.hypot(other.x - ox, other.y - oy);
        if (blown < 0 || blown > 12 || top < 0.6 || (ped && !down) || pushed < 0.8) booms.push([x, y]);
        dropPeople();
        tidy();
      }
      await check('explosion', () => ({ value: booms.length, detail: [`${boomRuns} 次车况到零`, ...(booms.length ? [`没炸、没掀起来、人没倒或车没推开：${places(booms)}`] : [])] }));

      // V35：公交的车窗一块块碎：侧面挨一下（相当于小汽车 8 m/s 的冲量）那一块碎、别的不碎；
      // 轻碰（3 m/s）什么都不坏；中门挨重的（12 m/s）门玻璃碎、门掉；车流里的公交侧面被撞出车流、窗碎。
      const busBad: string[] = [];
      let busRuns = 0;
      {
        const { damage } = await import('../vehicles/fleet');
        const gone = (v: any, i: number) => Math.floor(v.wreck.panes.z / 2 ** i) % 2 === 1;
        /** A knock on the bus at its own (x left, z forward), taking dv m/s off it. */
        const knock = (v: any, x: number, z: number, dv: number) => {
          const fx = Math.sin(v.heading), fy = -Math.cos(v.heading), lx = -fy, ly = fx;
          damage(v, v.x + lx * x + fx * z, v.y + ly * x + fy * z, 1, dv);
        };
        for (const run of openRuns(30, 3)) {
          const h = Math.atan2(Math.cos(run.ang), -Math.sin(run.ang));
          const v = fleet.spawn(VehicleType.Bus, run.sx + run.ux * 12, run.sy + run.uy * 12, h, 0, run.z, undefined, 0);
          v.transient = true;
          fleet.take(v);
          busRuns++;
          // Each its own pane: one on the left, square on.
          const k = 2 + (busRuns % 4), p = BUS_PANES[k];
          knock(v, BUS.hw, (p.z0 + p.z1) / 2, 8 / 6);
          const broke = BUS_PANES.map((_, i) => i).filter((i) => gone(v, i));
          if (broke.length !== 1 || broke[0] !== k) busBad.push(`左侧第 ${k} 块挨一下碎了 [${broke.join(',')}]`);
          step(60, () => { g.wrecks.update(DT, player.position.x, -player.position.z); });
          // A brush: nothing.
          const before = v.wreck.panes.z;
          knock(v, -BUS.hw, -3.5, 3 / 6);
          if (v.wreck.panes.z !== before || v.wreck.panes.x) busBad.push('轻碰也碎了');
          step(60, () => { g.wrecks.update(DT, player.position.x, -player.position.z); });
          // The middle door, hard: its glass and the door.
          knock(v, -BUS.hw, -1.15, 12 / 6);
          if (!gone(v, BUS_PANES.length - 1) || !(v.wreck.look.x & 2)) busBad.push('中门重撞没碎没掉');
          tidy();
        }
        // In traffic: shoved out of it, a pane gone.
        const traffic = g.traffic, cam: THREE.PerspectiveCamera = g.camera;
        for (const [name, px, py] of SPOTS) {
          if (busRuns >= 5) break;
          Math.random = seeded(21 + busRuns);
          player.teleport(px, py);
          traffic.reset();
          cam.position.set(px, 30, -py + 30);
          cam.lookAt(px, 0, -py);
          cam.updateMatrixWorld();
          const who = { x: px, y: py, z: terrain.heightAt(px, py), speed: 0, vehicle: null };
          for (let k = 0; k < 240; k++) traffic.update(DT, cam, who);
          const a = traffic.agents.find((o: any) => o.type === VehicleType.Bus);
          if (!a) continue;
          busRuns++;
          const fx = Math.sin(a.heading), fy = -Math.cos(a.heading), lx = -fy, ly = fx, had = new Set(fleet.standalone);
          traffic.strike({ x: a.x + lx * (a.spec.hw + 0.3), y: a.y + ly * (a.spec.hw + 0.3) }, 0.45, a.z, -lx * 8 + fx * a.speed, -ly * 8 + fy * a.speed, VehicleType.Car);
          traffic.update(DT, cam, who);
          const out = !traffic.agents.includes(a);
          const bus = (fleet.standalone as any[]).find((v) => !had.has(v) && v.type === VehicleType.Bus);
          if (!out || !bus?.wreck?.panes.z) busBad.push(`${name} 车流里的公交被 8 m/s 侧撞${out ? '出了车流窗没碎' : '还在车流里'}`);
          traffic.reset();
          tidy();
        }
      }
      await check('bus-glass', () => ({ value: busBad.length + (busRuns < 4 ? 1 : 0), detail: [`${busRuns} 辆公交`, ...busBad] }));

      // V36：火蔓延：烧着的车旁边 0.6 m 停的车 20 秒内着，6 m 外的 30 秒不着；挨着火的电动车着；
      // 4 m 外的路人躲开，贴着火的路人衣服着火。
      const fireBad: string[] = [];
      let fireRuns = 0;
      for (const run of openRuns(30, 3)) {
        fireRuns++;
        const h = Math.atan2(Math.cos(run.ang), -Math.sin(run.ang));
        const lx = -run.uy, ly = run.ux;
        const x = run.sx + run.ux * 12, y = run.sy + run.uy * 12;
        const a = fleet.spawn(VehicleType.Car, x, y, h, 0, run.z, undefined, 0);
        const [hw, hl] = [g.fleet.distanceToBody(a, x + lx * 50, y + ly * 50), g.fleet.distanceToBody(a, x + run.ux * 50, y + run.uy * 50)].map((d) => 50 - d);
        const b = fleet.spawn(VehicleType.Car, x + lx * (2 * hw + 0.6), y + ly * (2 * hw + 0.6), h, 2, run.z, undefined, 0);
        const c = fleet.spawn(VehicleType.Car, x - lx * (2 * hw + 6), y - ly * (2 * hw + 6), h, 3, run.z, undefined, 0);
        const e = fleet.spawn(VehicleType.EBike, x + run.ux * (hl + 1.1), y + run.uy * (hl + 1.1), h, 1, run.z, undefined, 0);
        for (const v of [a, b, c, e]) v.transient = true;
        const far = stand(x - lx * (hw + 4), y - ly * (hw + 4)), close = stand(x - run.ux * (hl + 0.3), y - run.uy * (hl + 0.3));
        if (far) far.checkMade = true;
        if (close) close.checkMade = true;
        fleet.take(a);
        // Burning out (no blast, which would throw the others off).
        const boom = g.wrecks.onExplode;
        g.wrecks.onExplode = null;
        g.wrecks.explode(a);
        g.wrecks.onExplode = boom;
        let bAt = -1, cAt = -1, eAt = -1, fled = false, caught = false;
        for (let i = 0; i < 30 * 60; i++) {
          step(1);
          g.wrecks.update(DT, player.position.x, -player.position.z);
          const t = i * DT;
          if (bAt < 0 && (b.wreck?.fire ?? -1) >= 0) bAt = t;
          if (cAt < 0 && (c.wreck?.fire ?? -1) >= 0) cAt = t;
          if (eAt < 0 && (e.wreck?.fire ?? -1) >= 0) eAt = t;
          if (far?.state === 2) fled = true;
          if ((close?.burn ?? 0) > 0) caught = true;
        }
        if (bAt < 0 || bAt > 20) fireBad.push(`${fmt(x, y)} 旁边 0.6 m 的车${bAt < 0 ? '30 秒没着' : `${bAt.toFixed(0)} 秒才着`}`);
        if (cAt >= 0) fireBad.push(`${fmt(x, y)} 6 m 外的车也着了（${cAt.toFixed(0)} 秒）`);
        if (eAt < 0) fireBad.push(`${fmt(x, y)} 挨着的电动车没着`);
        if (far && !fled) fireBad.push(`${fmt(x, y)} 4 m 外的路人没躲开`);
        if (close && !caught) fireBad.push(`${fmt(x, y)} 贴着火的路人衣服没着`);
        dropPeople();
        tidy();
      }
      // The traffic held up beside a fire (V40): a car in it next to the flames for ten seconds is out of the traffic
      // (to catch as any parked one); one 15 m off stays in it.
      {
        // (Traffic about the spawn first: the crashes above run with none.)
        atSpawn();
        g.traffic.reset();
        const p0 = g.player.position, by = { x: p0.x, y: -p0.z, z: 0, speed: 0, vehicle: null };
        for (let i = 0; i < 300; i++) g.traffic.update(1 / 30, g.camera, by);
        const cars = (g.traffic.agents as { id: number; type: number; x: number; y: number; z: number }[]).filter((a) => a.type === VehicleType.Car);
        const nearCar = cars[0], farCar = cars.find((a) => nearCar && Math.hypot(a.x - nearCar.x, a.y - nearCar.y) > 25);
        if (!nearCar || !farCar) fireBad.push('找不到车流里的车试火边');
        else {
          const fx = nearCar.x + 2, fy = nearCar.y, ids = () => new Set((g.traffic.agents as { id: number }[]).map((a) => a.id));
          for (let i = 0; i < 600; i++) g.traffic.heat(fx, fy, nearCar.z, 1, 1.2, 1 / 60);
          const left = ids();
          if (left.has(nearCar.id)) fireBad.push(`车流里贴着火 10 秒的车 ${fmt(nearCar.x, nearCar.y)} 还在车流里`);
          if (!left.has(farCar.id)) fireBad.push('离火很远的车也出了车流');
        }
        // (Back to no traffic about, as the checks after this one expect.)
        g.traffic.reset();
        tidy();
      }
      await check('fire-spread', () => ({ value: fireBad.length + (fireRuns < 3 ? 1 : 0), detail: [`${fireRuns} 处车烧起来`, ...fireBad] }));

      // V36：电动车电池着火：先冒烟，5 秒内喷火，40 秒内烧完、烧黑，不像汽车那样爆炸。
      const ebikeBad: string[] = [];
      let ebikeRuns = 0;
      for (const run of openRuns(20, 3)) {
        ebikeRuns++;
        const h = Math.atan2(Math.cos(run.ang), -Math.sin(run.ang));
        const e = fleet.spawn(VehicleType.EBike, run.sx + run.ux * 8, run.sy + run.uy * 8, h, 1, run.z, undefined, 0);
        e.transient = true;
        fleet.take(e);
        const boom = g.wrecks.onExplode;
        let exploded = false;
        g.wrecks.onExplode = () => { exploded = true; };
        g.wrecks.ignite(e);
        let vent = -1, out = -1;
        for (let i = 0; i < 45 * 60 && out < 0; i++) {
          step(1);
          g.wrecks.update(DT, player.position.x, -player.position.z);
          if (vent < 0 && e.wreck.fuse < 0) vent = i * DT;
          if (e.wreck.blown) out = i * DT;
        }
        g.wrecks.onExplode = boom;
        if (vent < 0 || vent > 5) ebikeBad.push(`${fmt(e.x, e.y)} ${vent < 0 ? '没喷火' : `${vent.toFixed(1)} 秒才喷火`}`);
        if (out < 0) ebikeBad.push(`${fmt(e.x, e.y)} 45 秒没烧完`);
        if (e.wreck.look.y < 0.99) ebikeBad.push(`${fmt(e.x, e.y)} 没烧黑`);
        if (exploded) ebikeBad.push(`${fmt(e.x, e.y)} 像汽车一样炸了`);
        tidy();
      }
      await check('ebike-fire', () => ({ value: ebikeBad.length + (ebikeRuns < 3 ? 1 : 0), detail: [`${ebikeRuns} 辆电动车电池着火`, ...ebikeBad] }));

      // P41：掉进河里的人浮起来、游到河埠头走上岸，附近没有河埠头的爬上岸边，上岸后接着走；
      // 90 秒内都上岸，脚站在地面上。
      const swimBad: string[] = [];
      let swimRuns = 0, swimSteps = 0, swimHauls = 0, swimLadders = 0;
      {
        const cam: THREE.PerspectiveCamera = g.camera;
        const steps: { water: [number, number]; climb: [number, number, number][] }[] = g.riverSteps;
        const spots: { x: number; y: number }[] = [];
        // (Where the whole person floats: the spot and 1 m round it all open water. A spot 4 m out by a narrow canal's
        // bank had the body on the stones beside it, and (230,-625) never swam, B156 r8.)
        const roomy = (x: number, y: number) => [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].every(([dx, dy]) => terrain.isOpenWater(x + dx, y + dy));
        // Off some of the river steps (4 m out along the water, else 6 m; a step with neither, the next one along), and
        // off banks well away from any.
        const stride = Math.max(1, Math.floor(steps.length / 5));
        for (let i0 = 0; i0 < steps.length && spots.length < 5; i0 += stride) {
          for (let i = i0; i < Math.min(steps.length, i0 + stride); i++) {
            const s = steps[i], top = s.climb[s.climb.length - 1];
            if (terrain.inWater(top[0], top[1])) continue;
            const at = [4, 6].flatMap((r) => [[r, 0], [-r, 0], [0, r], [0, -r]]).map(([dx, dy]) => [s.water[0] + dx, s.water[1] + dy]).find(([x, y]) => roomy(x, y));
            if (at) { spots.push({ x: at[0], y: at[1] }); break; }
          }
        }
        // Off some of the bank ladders (5 m out along the water, away from any steps).
        const ladders: { x: number; y: number; nx: number; ny: number; tx: number; ty: number }[] = g.ladders;
        // (One from each third of the list: the first in that third that will do, not only the third's first ladder.
        // Taking just every third one, two of the three were by narrow water (not roomy) after B204 changed the list,
        // and only one person climbed a ladder, 12-02.)
        const third = Math.max(1, Math.floor(ladders.length / 3));
        for (let i0 = 0; i0 < ladders.length; i0 += third) {
          for (let i = i0; i < Math.min(ladders.length, i0 + third); i++) {
            const l = ladders[i], x = l.x + l.nx * 2 + l.tx * 5, y = l.y + l.ny * 2 + l.ty * 5;
            if (!roomy(x, y) || steps.some((s) => Math.hypot(s.water[0] - x, s.water[1] - y) < Math.hypot(l.x - x, l.y - y) + 1)) continue;
            // (A ladder with no walkway within 90 m is no place to drop someone and watch them walk on: the stride over the
            // list lands on a different ladder whenever the data changes, B131 drew one in a walled-off stretch of moat.)
            if (!crowd.nearestLeg(x, y, 90)) continue;
            spots.push({ x, y });
            break;
          }
        }
        for (const sp of spots) {
          swimRuns++;
          player.teleport(sp.x + 30, sp.y + 30);
          const who = { x: sp.x, y: sp.y, z: 0, speed: 0, vehicle: null };
          cam.position.set(sp.x, 30, -sp.y + 30);
          cam.lookAt(sp.x, 0, -sp.y);
          cam.updateMatrixWorld();
          const near = crowd.nearestLeg(sp.x, sp.y) ?? crowd.nearestLeg(sp.x, sp.y, 90);
          if (!near) { swimBad.push(`${fmt(sp.x, sp.y)} 附近没有路`); continue; }
          const p = crowd.add(sp.x, sp.y, near.leg, near.t, near.offset, randomLook(Math.random, 'walk'));
          p.z = 0.2;
          crowd.knockDown(p, 1, 0, 0.55, 1.5, 3);
          let swam = false, hauled = false, laddered = false, outAt = -1;
          for (let k = 0; k < 60 * 90; k++) {
            ragdolls.update(DT, g.ragWorld, g.ragNear);
            crowd.update(DT, cam, who);
            if (!crowd.peds.includes(p)) break;
            if (p.swim) { swam = true; hauled ||= p.swim.way?.kind === "haul"; laddered ||= p.swim.way?.kind === "ladder"; }
            if (swam && !p.swim && !p.rag) { outAt = k * DT; break; }
          }
          if (hauled) swimHauls++; else if (laddered && outAt >= 0) swimLadders++; else if (outAt >= 0) swimSteps++;
          const ground = terrain.heightAt(p.x, p.y, p.z);
          const why = !crowd.peds.includes(p) ? '人没了' : !swam ? (p.rag ? `没游（${p.rag.phase}）` : '没下水') : outAt < 0 ? `90 秒没上岸（${p.swim?.mode ?? '?'}）` : terrain.isOpenWater(p.x, p.y, p.z) ? '上岸站在水上' : Math.abs(p.z - ground) > 0.3 ? `上岸脚高差 ${(p.z - ground).toFixed(2)}` : '';
          if (why) swimBad.push(`${fmt(sp.x, sp.y)} ${why}`);
          crowd.reset();
          tidy();
        }
      }
      await check('swim-out', () => ({ value: swimBad.length + (swimRuns < 5 ? 1 : 0) + (swimLadders < 2 ? 1 : 0), detail: [`${swimRuns} 人落水：从河埠头上岸 ${swimSteps}、爬梯子 ${swimLadders}、爬岸 ${swimHauls}`, ...swimBad, ...(swimLadders < 2 ? ['爬梯子上岸的不到 2 人'] : [])] }));

      // V17 P27：路灯朝停着的车倒下，架在车上、车顶凹下去；朝路人倒下，把人砸倒。
      const falls: [number, number][] = [], whys: string[] = [];
      let carFalls = 0, pedFalls = 0;
      for (let i = 0; i + 2 < lampsData.length && carFalls + pedFalls < 10; i += 3 * 5) {
        const [x, y, a] = [lampsData[i], lampsData[i + 1], lampsData[i + 2]];
        const lamp = posts.nearest(x, y, 0.3, ['lamp']);
        if (!lamp || posts.others(x, y, 4, lamp.it)) continue;
        const nx = Math.cos(a), ny = Math.sin(a), zc = terrain.heightAt(x + nx * 3.5, y + ny * 3.5);
        if (Math.abs(zc - terrain.heightAt(x, y)) > 0.3 || terrain.isOpenWater(x + nx * 3.5, y + ny * 3.5, zc) || fleet.nearest(x + nx * 3.5, y + ny * 3.5, 4, zc)) continue;
        // Nothing in the way between it and where it falls.
        if (walls.raycast(x, y, zc + 1.2, x + nx * 7, y + ny * 7, zc + 1.2, false) < 0.999) continue;
        const onCar = carFalls < 6;
        let ok = false;
        if (onCar) {
          carFalls++;
          const car = fleet.spawn(VehicleType.Car, x + nx * 3.6, y + ny * 3.6, Math.atan2(-ny, -nx) + Math.PI / 2, 0, zc, undefined, 0);
          car.transient = true;
          posts.snap(lamp.it, nx * 4, ny * 4);
          step(150);
          const f = posts.fallen.find((o: { it: number }) => o.it === lamp.it);
          ok = !!f && f.angle < 1.45 && (car.dents ?? []).some((d: THREE.Vector4) => d.w > 0.04);
        } else {
          // In the line it goes over along (a little off the knock's: posts.ts fell).
          posts.snap(lamp.it, nx * 4, ny * 4);
          const f = posts.fallen.find((o: { it: number }) => o.it === lamp.it);
          const ped = f && stand(x + f.dx * 3, y + f.dy * 3);
          if (!ped) { tidy(); continue; }
          pedFalls++;
          ped.checkMade = true;
          step(150, () => !!ped.rag);
          ok = !!ped.rag;
          dropPeople();
        }
        if (!ok) {
          falls.push([x, y]);
          const f = posts.fallen.find((o: { it: number }) => o.it === lamp.it);
          whys.push(onCar ? `车：倒到 ${f ? f.angle.toFixed(2) : '没倒'}` : '人没倒');
        }
        tidy();
      }
      await check('post-falls-on', () => ({ value: falls.length, detail: [`${carFalls} 根倒在车上、${pedFalls} 根倒向路人`, ...(falls.length ? [`没架在车上、车没凹或人没倒：${places(falls)}（${whys.join('、')}）`] : [])] }));

      // P27：被撞飞的人（9 m/s）撞到前面 2 m 站着的人，把他也撞倒。
      const bowls: [number, number][] = [], misses: string[] = [];
      let bowlRuns = 0;
      for (const run of openRuns(20, 8)) {
        if (bowlRuns >= 6) break;
        const ax = run.sx + run.ux * 8, ay = run.sy + run.uy * 8;
        // On the level (off a kerb a body goes where the kerb sends it).
        if ([0.5, 1, 1.5, 2, 2.5].some((k) => Math.abs(terrain.heightAt(ax + run.ux * k, ay + run.uy * k) - terrain.heightAt(ax, ay)) > 0.05)) continue;
        const A = stand(ax, ay), B = stand(ax + run.ux * 2, ay + run.uy * 2);
        if (!A || !B) { dropPeople(); continue; }
        A.checkMade = B.checkMade = true;
        bowlRuns++;
        crowd.knockDown(A, run.ux * 9, run.uy * 9, 0.6, 1.6, 9);
        let closest = 9;
        step(90, () => { closest = Math.min(closest, Math.hypot(A.rag.x - B.x, A.rag.y - B.y)); return !!B.rag; });
        if (!B.rag) {
          bowls.push([ax, ay]);
          const hs = [0, 0.5, 1, 1.5, 2].map((k) => terrain.heightAt(ax + run.ux * k, ay + run.uy * k).toFixed(2)).join('/');
          const post = posts.nearest(ax + run.ux, ay + run.uy, 1.2, ['trunk', 'lamp', 'fixture', 'sapling']);
          misses.push(`${closest.toFixed(2)} m，走了 ${Math.hypot(A.rag.x - ax, A.rag.y - ay).toFixed(2)} m，地面 ${hs}${post ? `，柱子 (${post.x.toFixed(1)},${post.y.toFixed(1)})` : ''}`);
        }
        dropPeople();
        tidy();
      }
      await check('body-bowls', () => ({ value: bowls.length, detail: [`${bowlRuns} 次人撞人`, ...(bowls.length ? [`前面的人没倒：${places(bowls)}（最近 ${misses.join('、')}）`] : [])] }));

      // P37：被撞飞的人（9 m/s）撞上前面 2.5 m 刚倒在地上的人：不穿过去（两人躯干始终隔开 0.2 m 以上），把他推动 0.2 m 以上。
      const through: [number, number][] = [], throughWhy: string[] = [];
      let pileRuns = 0;
      /** Nearest two bodies' trunks come (m): hips, neck and the waist between, each against each. */
      const trunkGap = (a: { p: Float32Array }, b: { p: Float32Array }) => {
        const pts = (p: Float32Array) => [[p[0], p[1], p[2]], [p[3], p[4], p[5]], [(p[0] + p[3]) / 2, (p[1] + p[4]) / 2, (p[2] + p[5]) / 2]];
        let best = Infinity;
        for (const u of pts(a.p)) for (const v of pts(b.p)) best = Math.min(best, Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]));
        return best;
      };
      for (const run of openRuns(20, 8)) {
        if (pileRuns >= 6) break;
        const ax = run.sx + run.ux * 8, ay = run.sy + run.uy * 8;
        if ([0.5, 1, 1.5, 2, 2.5, 3].some((k) => Math.abs(terrain.heightAt(ax + run.ux * k, ay + run.uy * k) - terrain.heightAt(ax, ay)) > 0.05)) continue;
        const A = stand(ax, ay), B = stand(ax + run.ux * 2.5, ay + run.uy * 2.5);
        if (!A || !B) { dropPeople(); continue; }
        A.checkMade = B.checkMade = true;
        pileRuns++;
        // B over first, gently, onto the ground; then A thrown along at them.
        crowd.knockDown(B, run.ux * 2.5, run.uy * 2.5, 0.6, 1.6, 2.5);
        step(15);
        if (!B.rag) { dropPeople(); tidy(); continue; }
        const bx0 = B.rag.x, by0 = B.rag.y;
        crowd.knockDown(A, run.ux * 9, run.uy * 9, 0.6, 1.6, 9);
        let gap = 9;
        step(60, () => { if (A.rag && B.rag && A.rag.phase === 'fly' && B.rag.phase === 'fly') gap = Math.min(gap, trunkGap(A.rag, B.rag)); return false; });
        const pushed = B.rag ? Math.hypot(B.rag.x - bx0, B.rag.y - by0) : 9;
        if (gap < 0.2 || pushed < 0.2) {
          through.push([ax, ay]);
          throughWhy.push(`躯干最近 ${gap.toFixed(2)} m、推动 ${pushed.toFixed(2)} m`);
        }
        dropPeople();
        tidy();
      }
      await check('bodies-apart', () => ({ value: through.length, detail: [`${pileRuns} 次飞起的人撞倒地的人`, ...(through.length ? [`穿过去或没推动：${places(through)}（${throughWhy.join('、')}）`] : [])] }));

      // P38：车流里骑电动车的人被汽车从侧面 10 m/s 撞：0.5 秒内身子翻倒（躯干和竖直的夹角过 60°），不是直挺挺地往上飞（骨盆不比坐着时高出 0.6 m 以上）。
      const upright: [number, number][] = [], uprightWhy: string[] = [];
      let tumbleRuns = 0;
      const camera: THREE.PerspectiveCamera = g.camera;
      for (const [, sx, sy] of SPOTS) {
        if (tumbleRuns >= 6) break;
        player.teleport(sx, sy);
        g.traffic.reset();
        camera.position.set(sx, 30, -sy + 30);
        camera.lookAt(sx, 0, -sy);
        camera.updateMatrixWorld();
        const who = { x: sx, y: sy, z: 0, speed: 0, vehicle: null };
        for (let k = 0; k < 90; k++) g.traffic.update(DT, camera, who);
        const a = g.traffic.agents.find((o: { type: number; rider: unknown; speed: number }) => o.type === VehicleType.EBike && o.rider && o.speed > 3);
        if (!a) continue;
        tumbleRuns++;
        const fx = Math.sin(a.heading), fy = -Math.cos(a.heading), rx = fy, ry = -fx, ax = a.x, ay = a.y;
        const before = ragdolls.count;
        g.traffic.knockOver(g.traffic.agents.indexOf(a), -rx * 10, -ry * 10, ax + rx * 2, ay + ry * 2);
        const rag = ragdolls.count > before ? ragdolls.list[ragdolls.list.length - 1].rag : null;
        if (!rag) continue;
        const seat = rag.z;
        let tilt = 0, rise = 0;
        step(30, () => {
          const q = rag.p, tx = q[3] - q[0], ty = q[4] - q[1], tz = q[5] - q[2];
          tilt = Math.max(tilt, Math.acos(ty / Math.hypot(tx, ty, tz)));
          rise = Math.max(rise, rag.z - seat);
        });
        if (tilt < Math.PI / 3 || rise > 0.6) {
          upright.push([ax, ay]);
          uprightWhy.push(`最多倒 ${Math.round((tilt * 180) / Math.PI)}°、骨盆升高 ${rise.toFixed(2)} m`);
        }
        tidy();
      }
      g.traffic.reset();
      await check('rider-tumble', () => ({ value: upright.length, detail: [`${tumbleRuns} 次侧撞骑电动车的人`, ...(upright.length ? [`直着飞出去：${places(upright)}（${uprightWhy.join('、')}）`] : [])] }));

      // ---------- 上下车、骑车（ISSUES P29 P30） ----------

      /** Keys held, for the vehicle and the walk (the checks hold them themselves). */
      const keys = (down: string[]) => ({ isDown: (...codes: string[]) => codes.some((c) => down.includes(c)), consume: () => false, endFrame: () => {} });
      const none = keys([]);
      /** One frame of what getting in and out goes with: the walk up and the move (main.ts stepBoarding), the vehicle, bodies. */
      const tick = (input = none) => {
        if (g.boarding) g.stepBoarding(DT);
        else if (g.driver) g.driver.update(DT, input);
        // (Limp, the player is still updated: that's where they get up.)
        else player.update(DT, input, g.view.yaw);
        for (const d of [...g.loose]) d.update(DT, null);
        fleet.update(DT, walls);
        ragdolls.update(DT, g.ragWorld, g.ragNear);
      };
      /** Frames until `done` (at most n; -1 if never). */
      const until = (n: number, done: () => boolean, input = none) => {
        for (let i = 0; i < n; i++) {
          tick(input);
          if (done()) return i + 1;
        }
        return -1;
      };
      /** Map point `side` m to the left of a vehicle's middle and `ahead` m along it. */
      const beside = (v: { x: number; y: number; heading: number }, side: number, ahead = 0) => ({
        x: v.x + Math.cos(v.heading) * side + Math.sin(v.heading) * ahead,
        y: v.y + Math.sin(v.heading) * side - Math.cos(v.heading) * ahead,
      });
      /** Nothing in the way at a map point (walls, posts, other vehicles). */
      const open = (x: number, y: number, z: number, r: number) => {
        const p = { x, y };
        walls.resolveCircle(p, r, z);
        posts.resolveCircle(p, r, z);
        return Math.hypot(p.x - x, p.y - y) < 0.02 && !fleet.nearest(x, y, r, z);
      };
      /** A bike or scooter of `type` stood on open ground at the start of a run, the player beside it on its left. */
      const cycleAt = (run: { sx: number; sy: number; ang: number; z: number }, type: number) => {
        const h = Math.atan2(Math.cos(run.ang), -Math.sin(run.ang));
        const v = fleet.spawn(type, run.sx, run.sy, h, 1, run.z);
        v.transient = true;
        const at = beside(v, 1.1);
        player.teleport(at.x, at.y, h, run.z);
        return v;
      };
      const doorHeld = (v: { wreck?: { hinges: { held?: unknown }[] } }) => !!v.wreck?.hinges.some((h: { held?: unknown }) => h.held);
      /** Free of walls where the player stands. */
      const clearOfWalls = () => {
        const x = player.position.x, y = -player.position.z, p = { x, y };
        walls.resolveCircle(p, 0.3, player.position.y);
        return Math.hypot(p.x - x, p.y - y) < 0.06;
      };

      // P29：停着的车上下车：走到车门、开门、坐进去、关门（10 秒内坐到驾驶座，门关上）；再下车（8 秒内站在车外，门关上，不在墙里）。汽车 6 次，单车、电动车各 2 次。
      const boards: [number, number][] = [], boardWhy: string[] = [];
      let carRuns = 0, cycleRuns = 0;
      const doorCars: { type: number; model: number; x: number; y: number; z: number; heading: number }[] = [];
      for (const [, x0, y0] of SPOTS) fleet.near(x0, y0, 160, (v: { type: number; model: number; x: number; y: number; z: number; heading: number; occupied?: boolean }) => { if (v.type === VehicleType.Car && carShape(v.model)?.doors && !v.occupied && doorCars.length < 300) doorCars.push(v); });
      const ride = (v: { x: number; y: number; wreck?: { hinges: { held?: unknown }[] } }, label: string) => {
        // Walking up: never standing about by the door or the handlebars waiting for the clock (ISSUES P31).
        let idle = 0, worstIdle = 0;
        for (let i = 0; i < 300 && g.boarding && !g.boarding.move; i++) {
          const wx = player.position.x, wz = player.position.z;
          tick();
          // (Pressing against the vehicle the legs still go: how far the feet got, not the speed.)
          idle = Math.hypot(player.position.x - wx, player.position.z - wz) < 0.1 * DT && i > 20 ? idle + DT : 0;
          worstIdle = Math.max(worstIdle, idle);
        }
        if (worstIdle > 0.3) { boards.push([v.x, v.y]); boardWhy.push(`${label}走到跟前站着等了 ${worstIdle.toFixed(1)} 秒`); }
        if (until(600, () => !!g.driver && !g.boarding) < 0) { boards.push([v.x, v.y]); boardWhy.push(`${label}没坐上`); return; }
        if (doorHeld(v)) { boards.push([v.x, v.y]); boardWhy.push(`${label}门没关`); return; }
        g.exit();
        if (until(480, () => !g.driver && !g.boarding) < 0 || doorHeld(v) || !clearOfWalls()) { boards.push([v.x, v.y]); boardWhy.push(`${label}没下来、门没关或卡墙`); }
      };
      for (const v of doorCars) {
        if (carRuns >= 6) break;
        const sh = carShape(v.model)!, at = beside(v, sh.half + 0.9, -0.6);
        if (!open(at.x, at.y, v.z, 0.4)) continue;
        player.teleport(at.x, at.y, v.heading, v.z);
        if (!g.getIn(v)) { tidy(); continue; }
        carRuns++;
        ride(v, '汽车');
        tidy();
      }
      for (const run of openRuns(12, 4)) {
        if (cycleRuns >= 4) break;
        const v = cycleAt(run, cycleRuns % 2 ? VehicleType.EBike : VehicleType.Bike);
        if (!g.getIn(v)) { tidy(); continue; }
        cycleRuns++;
        ride(v, cycleRuns % 2 ? '单车' : '电动车');
        tidy();
      }
      // P32：倒在地上的单车、电动车扶起来骑：走到车座车把指着的那边（中途不站着等）、扶起来、骑上去（12 秒内坐上，车立直、不再算倒着）。单车、电动车，倒向左右各一次，人从车的另一边走过来。
      const lifts: [number, number][] = [], liftWhy: string[] = [];
      let liftRuns = 0;
      const liftCases = [[VehicleType.Bike, 1], [VehicleType.Bike, -1], [VehicleType.EBike, 1], [VehicleType.EBike, -1]];
      for (const run of openRuns(12, 12)) {
        if (liftRuns >= liftCases.length) break;
        const [type, side] = liftCases[liftRuns];
        const h = Math.atan2(Math.cos(run.ang), -Math.sin(run.ang));
        const v = fleet.spawn(type, run.sx, run.sy, h, 1, run.z);
        v.transient = true;
        fleet.lay(v, side);
        // From the side its tyres point to: round its end to the saddle's side.
        const at = beside(v, side * 1.6, 0.4);
        if (!open(at.x, at.y, run.z, 0.4)) { tidy(); continue; }
        player.teleport(at.x, at.y, h, run.z);
        if (!g.getIn(v)) { tidy(); continue; }
        liftRuns++;
        const label = `${type === VehicleType.Bike ? '单车' : '电动车'}倒向${side > 0 ? '右' : '左'}`;
        let idle = 0, worstIdle = 0, walked = 0;
        for (let i = 0; i < 720 && g.boarding && !g.boarding.move; i++, walked++) {
          const wx = player.position.x, wz = player.position.z;
          tick();
          idle = Math.hypot(player.position.x - wx, player.position.z - wz) < 0.1 * DT && i > 20 ? idle + DT : 0;
          worstIdle = Math.max(worstIdle, idle);
        }
        if (worstIdle > 0.3) { lifts.push([v.x, v.y]); liftWhy.push(`${label}走到跟前站着等了 ${worstIdle.toFixed(1)} 秒`); }
        if (until(720 - walked, () => !!g.driver && !g.boarding) < 0) { lifts.push([v.x, v.y]); liftWhy.push(`${label}没骑上`); }
        else if (v.knocked || Math.abs((v.object?.rotation.z ?? 0) - FOOT_LEAN) > 0.05) { lifts.push([v.x, v.y]); liftWhy.push(`${label}车没立直`); }
        tidy();
      }
      await check('lift-fallen', () => ({ value: lifts.length + (liftRuns < liftCases.length ? 1 : 0), detail: [`${liftRuns} 次扶起来骑`, ...(lifts.length ? [`${places(lifts)}（${liftWhy.join('、')}）`] : [])] }));

      // V20：单车骑着时脚撑收起来：上车时踢起来、骑着一直收着、下车时踢下去；车流里骑着的单车脚撑收着（车身最低点离地 5 cm 以上，不算轮子）。
      const stands: string[] = [];
      const riddenLow = new THREE.Box3().setFromBufferAttribute(riddenBikeGeometry(false).getAttribute('position') as THREE.BufferAttribute).min.y;
      if (riddenLow < 0.05) stands.push(`车流里的单车脚撑放着（最低 ${Math.round(riddenLow * 100)} cm）`);
      let standRuns = 0;
      for (const run of openRuns(12, 6)) {
        if (standRuns >= 2) break;
        const v = cycleAt(run, VehicleType.Bike);
        if ((v.stand ?? 0) > 0.01 || !g.getIn(v)) { tidy(); continue; }
        standRuns++;
        if (until(600, () => !!g.driver && !g.boarding) < 0) { stands.push('没骑上'); tidy(); continue; }
        if ((v.stand ?? 0) < 0.99) stands.push(`坐上后脚撑 ${(v.stand ?? 0).toFixed(2)}`);
        until(60, () => false, keys(['KeyW']));
        if ((v.stand ?? 0) < 0.99) stands.push(`骑着脚撑 ${(v.stand ?? 0).toFixed(2)}`);
        // Brought to a stop, a foot down (as F does at a crawl), then off.
        g.driver.halt = true;
        until(300, () => Math.abs(g.driver.speed) < 0.08 && g.driver.footing.down > 0.95);
        g.exit();
        if (until(600, () => !g.driver && !g.boarding) < 0) stands.push('没下来');
        else if ((v.stand ?? 1) > 0.01) stands.push(`下车后脚撑 ${(v.stand ?? 1).toFixed(2)}`);
        // V33：放下脚撑后 2 秒内往脚撑那边斜到 STAND_LEAN。
        else if (until(120, () => Math.abs((v.roll ?? 0) - STAND_LEAN) < 0.005) < 0) stands.push(`下车后没斜到脚撑上（${(v.roll ?? 0).toFixed(3)}）`);
        tidy();
      }
      if (standRuns < 2) stands.push(`只跑了 ${standRuns} 次`);
      // V33：电动车停着中撑放下，骑着收起，下车后 1 秒内放下。
      let centreRuns = 0;
      for (const run of openRuns(12, 6)) {
        if (centreRuns >= 2) break;
        const v = cycleAt(run, VehicleType.EBike);
        if (centreTopOf(v.type, v.variant ?? 0) === null || (v.stand ?? 0) > 0.01 || !g.getIn(v)) { tidy(); continue; }
        centreRuns++;
        if (until(600, () => !!g.driver && !g.boarding) < 0) { stands.push('电动车没骑上'); tidy(); continue; }
        until(60, () => false, keys(['KeyW']));
        if ((v.stand ?? 0) < 0.99) stands.push(`电动车骑着中撑 ${(v.stand ?? 0).toFixed(2)}`);
        g.driver.halt = true;
        until(300, () => Math.abs(g.driver.speed) < 0.08 && g.driver.footing.down > 0.95);
        g.exit();
        if (until(600, () => !g.driver && !g.boarding) < 0) stands.push('电动车没下来');
        else if (until(60, () => (v.stand ?? 1) <= 0) < 0) stands.push(`电动车下车后中撑 ${(v.stand ?? 1).toFixed(2)}`);
        tidy();
      }
      if (centreRuns < 2) stands.push(`电动车只跑了 ${centreRuns} 次`);
      await check('kickstand', () => ({ value: stands.length, detail: [`${standRuns} 次上下单车，${centreRuns} 次上下电动车`, ...stands] }));

      await check('board-in-out', () => ({ value: boards.length, detail: [`${carRuns} 次汽车、${cycleRuns} 次单车电动车上下车`, ...(boards.length ? [`${places(boards)}（${boardWhy.join('、')}）`] : [])] }));

      // P29：骑单车脚踩在踏板上：曲柄转一圈 24 个角度，两只脚的脚踝都在踏板正上方一点（离踏板中心 7–15 cm、左右差 3 cm 内）；主角和三种高矮的路人。
      const figs = g.figures, probe = { ankles: [new THREE.Vector3(), new THREE.Vector3()] as [THREE.Vector3, THREE.Vector3] };
      figs.probe = probe;
      let pedalSamples = 0, pedalOff = 0, worstPedal = 0;
      const riders = [{ look: HERO_LOOK, s: 1 }, ...[0.93, 1.0, 1.06].map((k) => ({ look: { type: CHARACTERS.findIndex((c) => c.id === 'officeMan'), scale: k / 1.02 }, s: k }))];
      const seat = new THREE.Matrix4().makeTranslation(0, 0, BIKE.saddle[1]);
      for (const r of riders) {
        for (let k = 0; k < 24; k++) {
          const crank = (k / 24) * Math.PI * 2;
          const pose = pedalPose({ ...RIDING }, crank, r.s);
          figs.begin(new THREE.Vector3(0, 1, 2), 0);
          figs.add(seat, r.look, pose);
          figs.end();
          for (const left of [true, false]) {
            const a = -crank + (left ? 0 : Math.PI);
            const px = (left ? 1 : -1) * BIKE.pedalX, py = BIKE.bb[0] + Math.sin(a) * BIKE.crank, pz = BIKE.bb[1] + Math.cos(a) * BIKE.crank;
            const an = probe.ankles[left ? 0 : 1];
            const across = Math.abs(an.x - px), d = Math.hypot(an.y - py, an.z - pz);
            pedalSamples++;
            worstPedal = Math.max(worstPedal, across, Math.abs(d - 0.11));
            if (across > 0.03 || d < 0.07 || d > 0.15) pedalOff++;
          }
        }
      }
      figs.probe = null;
      // And the cranks that are drawn turning (the player's, traffic's) turn about the bottom bracket:
      // their shared geometry centred on it, not moved by whatever else was built from it (ISSUES V8).
      const crankBox = new THREE.Box3().setFromBufferAttribute(bikeCranksGeometry().getAttribute('position') as THREE.BufferAttribute);
      const crankMid = crankBox.getCenter(new THREE.Vector3()), crankOff = crankMid.length() > 0.01 ? 1 : 0;
      await check('pedal-feet', () => ({ value: pedalOff + crankOff, detail: [`${pedalSamples} 个脚和踏板（${riders.length} 个人 × 24 个曲柄角 × 2 只脚），最差差 ${Math.round(worstPedal * 100)} cm`, `曲柄中心离中轴 ${Math.round(crankMid.length() * 100)} cm`] }));

      // V19：绿牌车（新能源）没有排气管：每种车停着的绿牌样子里，排气管的点都缩没了（开着的、车流里的由着色器按车牌去掉）。
      const piped: string[] = [];
      CARS.forEach((c, m) => {
        const geo = parkedCarGeometry(m, true), pos = geo.getAttribute('position'), kind = geo.getAttribute('aKind');
        for (let i = 0; i < pos.count; i++) if (kind.getX(i) === KIND.pipe && (pos.getX(i) || pos.getY(i) || pos.getZ(i))) { piped.push(c.name); break; }
      });
      // Parked cars share one geometry a kind (V21): their plates and tailpipe go by the traits in their batch colour.
      const parkedList = (fleet as unknown as { parkedCars: { green: boolean; traits?: number }[] }).parkedCars;
      const badTraits = parkedList.filter((v) => !!((v.traits ?? 0) & 8) !== v.green).length;
      await check('green-pipe', () => ({ value: piped.length + badTraits, detail: [`${CARS.length} 种车`, `停着的车 ${parkedList.length} 辆，绿牌标记不对 ${badTraits} 辆`, ...(piped.length ? [piped.join('、')] : [])] }));

      // V21：每种车的面数不超预算（车身 6000、停着的整车连轮子 9000、轮子 900 个三角形）、没有坏点：管着内存和帧时。
      const overBudget: string[] = [];
      const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;
      const broken = (g: THREE.BufferGeometry) => { const a = g.getAttribute('position').array as Float32Array; for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return true; return false; };
      CARS.forEach((c, m) => {
        const geo = carGeometry(m), near = parkedCarGeometry(m, false);
        if (tris(geo.body) > 6000 || tris(near) > 9000 || broken(geo.body) || broken(geo.far)) overBudget.push(`${c.name} ${Math.round(tris(geo.body))}/${Math.round(tris(near))}`);
      });
      for (const r of ['five', 'twin', 'multi', 'aero', 'steel', 'lux', 'sport', 'spoke'] as const) if (tris(rimGeometry(r)) > 900) overBudget.push(`轮毂 ${r} ${Math.round(tris(rimGeometry(r)))}`);
      // V27：公交车身连车里 12000、轮子 1200、远处的 800 个三角形以内。
      const bus = busGeometry();
      if (tris(bus.body) > 12000 || tris(busWheel()) > 1200 || tris(bus.far) > 800 || broken(bus.body) || broken(bus.glass) || broken(bus.far)) overBudget.push(`公交 ${Math.round(tris(bus.body))}/${Math.round(tris(busWheel()))}/${Math.round(tris(bus.far))}`);
      await check('car-budget', () => ({ value: overBudget.length, detail: [`${CARS.length} 种车、公交`, ...overBudget.slice(0, 8)] }));

      // V49：精细档（离镜头最近的一两辆，fineTier.ts）另有一套预算：轿车车身连玻璃 40000、整车带轮和刹车 50000、
      // 一个轮子（胎加毂）4000；踏板电动车整车加外卖箱 20000（骑手不算）。同一辆车的精细档和中档外轮廓要对得上
      // （包围盒各边差 4 cm 以内：后视镜、把手这些小件形状不同），换的时候才不跳；没有坏点。
      const overFine: string[] = [];
      let fineBody = 0, fineWhole = 0, fineWheel = 0, fineOff = 0, fineCars = 0;
      let panelsCut = 0;
      const PANEL_BITS = [BONNET, LEFT_FRONT, LEFT_REAR, RIGHT_FRONT, RIGHT_REAR, BOOT];
      const PANEL_NAMES: Record<number, string> = { [BONNET]: '引擎盖', [LEFT_FRONT]: '左前门', [LEFT_REAR]: '左后门', [RIGHT_FRONT]: '右前门', [RIGHT_REAR]: '右后门', [BOOT]: '后备厢盖' };
      /** What is wrong with panel `bit` cut out of `body` ('' nothing; null: the car has no such panel). */
      const panelFault = (body: THREE.BufferGeometry, glass: THREE.BufferGeometry, sh: NonNullable<ReturnType<typeof carShape>>, bit: number): string | null => {
        const panel = panelOf(body, glass, sh, bit);
        if (!regions(sh, bit).length) return panel ? '这种车没有这一件，却切出来了' : null;
        if (!panel || panel.own < 40) return '没切出来';
        const lid = bit === BONNET || bit === BOOT, side = bit === LEFT_FRONT || bit === LEFT_REAR ? 1 : -1;
        // (The panel's points back in the body's space, in 1 mm cells; a body's point is on the panel if one lies within 0.05 mm of it.)
        const pp = panel.skin.getAttribute('position'), o = panel.origin, CELL = 1e-3, NEAR = 5e-5;
        const cells = new Map<string, number[]>();
        for (let i = 0; i < panel.own * 3; i++) {
          const x = pp.getX(i) + o.x, y = pp.getY(i) + o.y, z = pp.getZ(i) + o.z, k = `${Math.floor(x / CELL)},${Math.floor(y / CELL)},${Math.floor(z / CELL)}`;
          let c = cells.get(k);
          if (!c) cells.set(k, (c = []));
          c.push(x, y, z);
        }
        const onPanel = (x: number, y: number, z: number) => {
          for (let a = Math.floor((x - NEAR) / CELL); a <= Math.floor((x + NEAR) / CELL); a++) for (let b = Math.floor((y - NEAR) / CELL); b <= Math.floor((y + NEAR) / CELL); b++) for (let c = Math.floor((z - NEAR) / CELL); c <= Math.floor((z + NEAR) / CELL); c++) {
            const q = cells.get(`${a},${b},${c}`);
            if (q) for (let i = 0; i < q.length; i += 3) if (Math.abs(q[i] - x) < NEAR && Math.abs(q[i + 1] - y) < NEAR && Math.abs(q[i + 2] - z) < NEAR) return true;
          }
          return false;
        };
        // The body's own points well inside the region: each is on the panel where the body has it; how far they spread across the panel's thickness.
        const bp = body.getAttribute('position'), bn = body.getAttribute('normal'), kind = body.getAttribute('aKind');
        let missing = 0, inside = 0, lo = Infinity, hi = -Infinity;
        for (let i = 0; i < bp.count; i++) {
          const x = bp.getX(i), y = bp.getY(i), z = bp.getZ(i);
          if (!regions(sh, bit).some((r) => r.every((at) => at(x, y, z, bn.getY(i), kind.getX(i)) > 2e-4))) continue;
          inside++;
          if (!onPanel(x, y, z)) missing++;
          if (kind.getX(i) !== KIND.paint) continue;
          if (lid) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
          else if (bn.getX(i) * side > 0.7 && y > sh.sill + 0.05 && y < sh.belt - 0.05) { lo = Math.min(lo, x * side); hi = Math.max(hi, x * side); }
        }
        // 门不伸出它的门缝（返修：后门窗框曾悬出门缝后面 0.77 m）：挂件上车身原有的点，前后都不超出这扇门的两道门缝 3 cm；
        // 只有门缝后面 20 cm 内立着柱子的后门，窗框可以到那根柱子。按车的数据算，不按裁切用的范围算。
        if (!lid && sh.doors) {
          const front = bit === LEFT_FRONT || bit === RIGHT_FRONT, [d0, d1, d2] = sh.doors, def = CARS[CARS.findIndex((_c, i) => carShape(i) === sh)];
          const z0u = def.doors[def.doors.length - 3], pillarBehind = !front && def.doors.length >= 3 && def.pillars.some((q) => z0u - q > -0.1 && z0u - q < 0.2);
          const from = (front ? d1 : d0) - (pillarBehind ? 0.22 : 0.03), to = (front ? d2 : d1) + 0.03;
          let zmin = Infinity, zmax = -Infinity;
          for (let i = 0; i < panel.own * 3; i++) { const z = pp.getZ(i) + o.z; zmin = Math.min(zmin, z); zmax = Math.max(zmax, z); }
          if (zmin < from || zmax > to) return `伸出门缝：挂件前后 ${zmin.toFixed(2)}–${zmax.toFixed(2)} m，门缝 ${(front ? d1 : d0).toFixed(2)}–${(front ? d2 : d1).toFixed(2)} m`;
        }
        if (inside < 30) return `车身上这一块只有 ${inside} 个点`;
        if (missing) return `车身上这一块有 ${missing}/${inside} 个点不在挂着的那一件上（不转时和车身对不上）`;
        if (!(hi - lo > 0.003)) return `外皮是平的（${lid ? '高低' : '里外'}只差 ${((hi - lo) * 1000).toFixed(1)} mm）`;
        const bb = panel.skin.boundingBox!, thick = lid ? bb.max.y - bb.min.y : bb.max.x - bb.min.x;
        if (tris(panel.skin) < panel.own * 1.4 || thick < hi - lo + 0.02) return `没有内衬（${Math.round(tris(panel.skin))} 面里车身原有 ${panel.own}，厚 ${(thick * 100).toFixed(1)} cm）`;
        if (!lid && !panel.glass) return '门上没有窗玻璃';
        return '';
      };
      const RIMS = ['five', 'twin', 'multi', 'aero', 'steel', 'lux', 'sport', 'spoke'] as const;
      for (const r of RIMS) { const n = tris(rimGeometryFine(r)); fineWheel = Math.max(fineWheel, n); if (n > 4000 || broken(rimGeometryFine(r))) overFine.push(`轮 ${r} ${Math.round(n)}`); }
      CARS.forEach((c, m) => {
        const geo = carGeometry(m), fine = geo.fine;
        if (!fine) return;
        fineCars++;
        const rim = c.rim ?? 'five', brake = brakeGeometry(rim);
        const body = tris(fine.body) + tris(fine.glass), whole = body + carLayout(m).spots.length * (tris(rimGeometryFine(rim)) + (brake ? tris(brake) : 0));
        const a = fine.body.boundingBox!, b = geo.body.boundingBox!;
        const sides = (['x', 'y', 'z'] as const).flatMap((k) => [[`${k}-`, a.min[k] - b.min[k]], [`${k}+`, a.max[k] - b.max[k]]] as [string, number][]);
        const off = Math.max(...sides.map((q) => Math.abs(q[1]))), where = sides.reduce((w, q) => (Math.abs(q[1]) > Math.abs(w[1]) ? q : w))[0];
        fineBody = Math.max(fineBody, body); fineWhole = Math.max(fineWhole, whole); fineOff = Math.max(fineOff, off);
        if (body > 40000 || whole > 50000 || off > 0.04 || broken(fine.body) || broken(fine.glass)) overFine.push(`${c.name} ${Math.round(body)}/${Math.round(whole)}，外轮廓差 ${(off * 100).toFixed(1)} cm（${where}）`);
        // 开着的门、掀起的盖得是车身上原来那一块（用户 11-27「车门打开时会变成方形」；panels.ts）：中档、精细档的每扇门、
        // 引擎盖、后备厢盖都切一遍，车身上落在这一块里的每个点都得原样在挂着的那一件上（所以不转时和车身重合、不是另画的平板），
        // 外皮不是一个平面，背后有内衬（有厚度），门带着它那块窗玻璃。
        const sh = carShape(m);
        if (sh) for (const [tier, b] of [['中档', geo], ['精细档', fine]] as const) for (const bit of PANEL_BITS) {
          const why = panelFault(b.body, b.glass, sh, bit);
          if (why === null) continue;
          panelsCut++;
          if (why) overFine.push(`${c.name} ${tier} ${PANEL_NAMES[bit]}：${why}`);
        }
      });
      await ebikeReady;
      const sc = fineScooter();
      const scooter = sc ? tris(sc.parked) + tris(sc.steer) + tris(sc.wheelF) + tris(sc.wheelR) + tris(sc.box) : 0;
      if (!sc || scooter > 20000 || [sc.parked, sc.steer, sc.wheelF, sc.wheelR, sc.box].some(broken)) overFine.push(sc ? `电动车加箱子 ${Math.round(scooter)}` : '电动车模型 ebike.glb 没读到');
      // The scooter and its box against the ordinary ones (the step-through standing with its wheels, loads.ts's box): the same outline too.
      let scooterOff = 0, boxOff = 0;
      if (sc) {
        const boxOf = (gs: THREE.BufferGeometry[]) => { const b = new THREE.Box3(); for (const q of gs) { q.computeBoundingBox(); b.union(q.boundingBox!); } return b; };
        const gap = (a: THREE.Box3, b: THREE.Box3) => Math.max(...(['x', 'y', 'z'] as const).flatMap((k) => [Math.abs(a.min[k] - b.min[k]), Math.abs(a.max[k] - b.max[k])]));
        const [wf, wr] = cycleKind(VehicleType.EBike, 0).wheels;
        const whole = boxOf([sc.parked, sc.wheelF.clone().translate(wf.x, wf.y, wf.z), sc.steer.clone().translate(wf.x, wf.y, wf.z), sc.wheelR.clone().translate(wr.x, wr.y, wr.z)]);
        scooterOff = gap(whole, boxOf([cycleGeometry(VehicleType.EBike, 0, true)]));
        boxOff = gap(boxOf([sc.box]), boxOf([loadGeometry(Load.Delivery)]));
        if (scooterOff > 0.04 || boxOff > 0.04) overFine.push(`电动车外轮廓和中档差 ${(scooterOff * 100).toFixed(1)} cm、外卖箱差 ${(boxOff * 100).toFixed(1)} cm`);
      }
      if (FINE_TIER.cars > 2 || FINE_TIER.cycles > 2) overFine.push(`同时 ${FINE_TIER.cars} 辆车、${FINE_TIER.cycles} 辆两轮车（各不超过 2）`);
      // 高画质下真走一遍（用户 11-27；check 页固定中画质，精细档只在高画质才画，别的检查都够不着它）：切到高画质，镜头旁
      // 5 m 放一辆轿车，画几帧，它得换成精细车身（车身、玻璃、四个轮、四个刹车）；切回中画质再画几帧，得原样换回来
      // （几何是中档那几个、刹车拿掉、挂着的件数和换之前一样）；这几帧里页面不报错（着色器编译失败也走 console.error）。
      {
        const tierWas = quality.tier, errors: string[] = [];
        const onError = (e: ErrorEvent) => { errors.push(e.message); };
        const consoleError = console.error;
        window.addEventListener('error', onError);
        console.error = (...a: unknown[]) => { errors.push(a.map(String).join(' ').slice(0, 160)); consoleError(...a); };
        try {
          quality.set({ tier: 'high' });
          const eye = g.camera.position as THREE.Vector3, x = eye.x + 5, y = -eye.z;
          const v = fleet.spawn(VehicleType.Car, x, y, 0, 2, g.terrain.heightAt(x, y), undefined, 0);
          v.transient = true;
          const geo = carGeometry(0), rim = CARS[0].rim ?? 'five';
          const count = () => { let n = 0; v.object!.traverse(() => { n++; }); return n; };
          const glassOf = () => (v.object!.getObjectByName('glass') as THREE.Mesh | undefined)?.geometry;
          const wheelsAre = (w: THREE.BufferGeometry) => !!v.wheels?.length && v.wheels.every((m: THREE.Object3D) => (m as THREE.Mesh).geometry === w);
          const draw = (n: number) => { for (let i = 0; i < n; i++) { fleet.lodUpdate(DT, eye); g.renderer.render(g.scene, g.camera); } };
          const before = count();
          draw(3);
          const fine = geo.fine;
          if (!fineTier.on || !fine) overFine.push('高画质下精细档没开');
          else if (!v.fine || v.object!.geometry !== fine.body || glassOf() !== fine.glass || !wheelsAre(rimGeometryFine(rim)) || v.brakes?.length !== 4 || fineTier.count('car') < 1 || count() !== before + 4)
            overFine.push(`高画质下镜头旁 5 m 的轿车没画成精细档：fine ${!!v.fine}、刹车 ${v.brakes?.length ?? 0} 个、选中 ${fineTier.count('car')} 辆、件数 ${before} → ${count()}`);
          // 开着的门跟着车身换档：精细档时挂着的是从精细车身切的那扇，切回中画质换成从中档车身切的。
          const sh0 = carShape(0)!, doorOf = () => (v.wreck?.hinges as { held?: unknown; mesh: THREE.Mesh }[] | undefined)?.find((h) => h.held)?.mesh.geometry;
          holdDoor(v, 1, 0.6);
          draw(1);
          if (fine && doorOf() !== panelOf(fine.body, fine.glass, sh0, LEFT_FRONT)?.skin) overFine.push('精细档的车开着的门不是从精细车身切下来的那扇');
          quality.set({ tier: 'mid' });
          draw(3);
          if (doorOf() !== panelOf(geo.body, geo.glass, sh0, LEFT_FRONT)?.skin) overFine.push('切回中画质后开着的门没换成从中档车身切下来的那扇');
          holdDoor(v, 1, 0);
          if (v.wreck?.hinges.length || (v.wreck?.look.x ?? 0) !== 0) overFine.push('门关上后还挂着');
          if (v.fine || v.brakes || v.object!.geometry !== geo.body || glassOf() !== geo.glass || !wheelsAre(rimGeometry(rim)) || count() !== before)
            overFine.push(`切回中画质后没换回中档：fine ${!!v.fine}、刹车 ${v.brakes?.length ?? 0} 个、件数 ${before} → ${count()}`);
          if (errors.length) overFine.push(`高画质画精细档那几帧页面报错 ${errors.length} 条：${errors[0]}`);
        } catch (e) {
          overFine.push(`高画质跑精细档时抛错：${String(e).slice(0, 160)}`);
        } finally {
          quality.set({ tier: tierWas });
          window.removeEventListener('error', onError);
          console.error = consoleError;
          tidy();
        }
      }
      await check('car-budget-fine', () => ({ value: overFine.length, detail: [`${fineCars} 种车有精细档：车身连玻璃最多 ${Math.round(fineBody)}、整车最多 ${Math.round(fineWhole)}、轮子最多 ${Math.round(fineWheel)}，和中档外轮廓最多差 ${(fineOff * 100).toFixed(1)} cm；电动车加箱子 ${Math.round(scooter)}，和中档外轮廓差 ${(scooterOff * 100).toFixed(1)} cm、箱子差 ${(boxOff * 100).toFixed(1)} cm；${panelsCut} 件门和盖从车身切出、和车身对得上、有厚度；高画质下放一辆轿车：换成精细档、开着的门跟着换、切回中画质换回、不报错`, ...overFine.slice(0, 16)] }));

      // V21：轿车追尾 11 m/s：被撞车的后备厢盖弹开（盖子立起来）；4 m/s 碰一下不开。
      const boots: [number, number][] = [];
      let bootRuns = 0, missed = 0, fastRuns = 0;
      for (const run of openRuns(34, 8)) {
        if (bootRuns >= 4) break;
        const fast = fastRuns < 2;
        // (Each from a seed of its own: which car is hit, and so how heavy, went by what the checks before had drawn,
        // and the knock came out either side of V26's 4.8 now and then: P51, T28.)
        const random = Math.random;
        Math.random = seeded(800 + bootRuns + missed);
        const h = Math.atan2(Math.cos(run.ang), -Math.sin(run.ang));
        const x = run.sx + run.ux * 14, y = run.sy + run.uy * 14;
        const target = fleet.spawn(VehicleType.Car, x, y, h, 2, run.z, undefined, 0);
        target.transient = true;
        // Held at its speed till it meets the car (coasting the 14 m it came in at 7.4–8.4 m/s, right on V26's 4.8 m/s
        // change, and the slow one stopped 8 m short and never touched it: P51, T28).
        const car = drive(run, fast ? 11 : 4);
        step(150, () => { if (g.driver && Math.hypot(car.x - x, car.y - y) > 4.8) g.driver.speed = Math.max(g.driver.speed, fast ? 11 : 4); });
        // (A run where it never reached the car, something the checks before had left lying in the way, says
        // nothing about the boot: another run instead, T28.)
        const hit = Math.hypot(target.x - x, target.y - y) > 0.05;
        if (!hit) { missed++; tidy(); Math.random = random; continue; }
        bootRuns++;
        if (fast) fastRuns++;
        const open = !!((target.wreck?.look.x ?? 0) & 32);
        if (open !== fast) boots.push([x, y]);
        tidy();
        Math.random = random;
      }
      await check('boot-pops', () => ({ value: boots.length + (bootRuns < 4 ? 1 : 0), detail: [`${bootRuns} 次追尾停着的轿车（2 次 11 m/s、2 次 4 m/s）${missed ? `，${missed} 条跑道没撞上、换了` : ''}`, ...(boots.length ? [`快的没开或慢的开了：${places(boots)}`] : [])] }));

      // P30：单车、电动车停着按住 S：一下一下往后挪，3 秒退 0.5–1.5 m、没往前走；推的时候左脚踩在地上（脚踝离地 12 cm 内），头往后看。各 2 次。
      const backs: [number, number][] = [], backWhy: string[] = [];
      let backRuns = 0;
      figs.probe = probe;
      for (const run of openRuns(12, 4)) {
        if (backRuns >= 4) break;
        const type = backRuns % 2 ? VehicleType.EBike : VehicleType.Bike;
        const v = cycleAt(run, type);
        g.enter(v);
        Object.assign(g.driver.footing, newFooting(), { down: 1, roll: FOOT_LEAN });
        backRuns++;
        const x0 = v.x, y0 = v.y, fx = Math.sin(v.heading), fy = -Math.cos(v.heading);
        let ahead = 0, high = 0, pushes = 0;
        until(180, () => {
          ahead = Math.max(ahead, (v.x - x0) * fx + (v.y - y0) * fy);
          const f = g.driver.footing;
          if (f.lift === 0 && f.down > 0.95) {
            // Drawn as main.ts draws the rider: the left ankle on the ground.
            if (type === VehicleType.Bike) pedalPose(player.pose, g.driver.crank, 1, f);
            else ridePose(player.pose, 1, f);
            player.object.updateWorldMatrix(true, false);
            figs.begin(player.position, 0);
            figs.add(player.object.matrixWorld, player.look, player.pose);
            figs.end();
            const an = probe.ankles[0];
            high = Math.max(high, an.y - terrain.heightAt(an.x, -an.z, v.z) - 0.07);
            pushes++;
          }
          return false;
        }, keys(['KeyS']));
        const back = -((v.x - x0) * fx + (v.y - y0) * fy);
        if (back < 0.5 || back > 1.5 || ahead > 0.02 || high > 0.12 || g.driver.footing.look < 0.8) {
          backs.push([x0, y0]);
          backWhy.push(`${type === VehicleType.Bike ? '单车' : '电动车'}退 ${back.toFixed(2)} m，脚踝离地 ${high.toFixed(2)}`);
        }
        tidy();
      }
      figs.probe = null;
      await check('cycle-back', () => ({ value: backs.length, detail: [`${backRuns} 次按住 S 往后挪`, ...(backs.length ? [`${places(backs)}（${backWhy.join('、')}）`] : [])] }));

      // P30：骑单车 4.5 m/s 按 F：跳下来跑几步，不倒，2 秒内停下、跑出 1.5 m 以上；骑电动车 10 m/s 按 F：脚先着地绊倒，12 秒内爬起来。各 3 次。
      const hops: [number, number][] = [], hopWhy: string[] = [];
      let hopRuns = 0;
      for (const run of openRuns(40, 8)) {
        if (hopRuns >= 6) break;
        const fast = hopRuns % 2 === 1;
        const v = cycleAt(run, fast ? VehicleType.EBike : VehicleType.Bike);
        player.teleport(v.x, v.y, v.heading, v.z);
        g.enter(v);
        g.driver.speed = fast ? 10 : 4.5;
        hopRuns++;
        tick(keys(['KeyW']));
        const x0 = player.position.x, z0 = player.position.z;
        g.exit();
        if (fast) {
          const limp = !!player.rag;
          const up = until(720, () => !player.rag);
          if (!limp || up < 0) { hops.push([run.sx, run.sy]); hopWhy.push(limp ? '电动车摔了没起来' : '电动车 10 m/s 没摔'); }
        } else {
          let fell = false;
          const stop = until(120, () => { if (player.rag) fell = true; return player.speed < 0.05; });
          const ran = Math.hypot(player.position.x - x0, player.position.z - z0);
          if (fell || stop < 0 || ran < 1.5) { hops.push([run.sx, run.sy]); hopWhy.push(`单车${fell ? '摔倒了' : stop < 0 ? '没停下' : `只跑了 ${ran.toFixed(1)} m`}`); }
        }
        tidy();
      }
      await check('cycle-bail', () => ({ value: hops.length, detail: [`${hopRuns} 次骑车跳车`, ...(hops.length ? [`${places(hops)}（${hopWhy.join('、')}）`] : [])] }));

      // P29：抢停着的车：走到车门边、开门把坐着的人拽出来摔在地上，自己坐进去（10 秒内）；被拽出来的人 15 秒内爬起来跑开。汽车 3 次，电动车、单车各 1 次。
      const jacks: [number, number][] = [], jackWhy: string[] = [];
      let jackRuns = 0;
      const tryJack = (v: { x: number; y: number }, victim: unknown, tip: number, label: string) => {
        const peds = crowd.peds.length;
        if (!g.getIn(v, victim, tip)) return false;
        jackRuns++;
        if (until(600, () => !!g.driver && !g.boarding) < 0) { jacks.push([v.x, v.y]); jackWhy.push(`${label}没坐上`); return true; }
        if (until(900, () => crowd.peds.length > peds) < 0) { jacks.push([v.x, v.y]); jackWhy.push(`${label}被拽出来的人没起来跑开`); }
        return true;
      };
      for (const v of doorCars) {
        if (jackRuns >= 3) break;
        const sh = carShape(v.model)!, at = beside(v, sh.half + 0.9, -0.6);
        if (!open(at.x, at.y, v.z, 0.4)) continue;
        player.teleport(at.x, at.y, v.heading, v.z);
        (v as { occupied?: boolean }).occupied = true;
        if (!tryJack(v, g.seatedIn(v, randomLook(Math.random, 'walk'), true), 0, '汽车')) (v as { occupied?: boolean }).occupied = false;
        dropPeople();
        tidy();
      }
      for (const run of openRuns(12, 6)) {
        if (jackRuns >= 5) break;
        const type = jackRuns === 3 ? VehicleType.EBike : VehicleType.Bike;
        const v = cycleAt(run, type);
        tryJack(v, g.seatedIn(v, randomLook(Math.random, type === VehicleType.EBike ? 'rider' : 'walk')), FOOT_LEAN, type === VehicleType.EBike ? '电动车' : '单车');
        dropPeople();
        tidy();
      }
      await check('jack-still', () => ({ value: jacks.length, detail: [`${jackRuns} 次抢停着的车`, ...(jacks.length ? [`${places(jacks)}（${jackWhy.join('、')}）`] : [])] }));
    } finally {
      Math.random = random;
    }
  }

  // ---------- 苏州站南广场和摆渡船（ISSUES B74） ----------

  // B74：南广场站得上、出不去：广场、台阶、岸边步道、浮码头和跳板的高度对；跳板过岸不被岸墙挡；浮码头外是水；
  // 站房、广场和它这边的码头可通行，北站房尽头仍封闭；广场上给行人走的步道不穿墙。不对的处数。
  await check('station-square', () => {
    const st = g.station, f = st?.frame;
    if (!st || !f) return { value: 1, detail: ['没有南广场（数据里没有 station）'] };
    const bad: string[] = [];
    const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
    const at = (u: number, v: number) => f.at(u, v) as [number, number];
    const heights: [string, number, number, number][] = [
      ['南进站厅', 0, 73, 1], ['候车厅', 0, 150, 9.7], ['北站房', 0, 225, 1],
      ['南楼梯', 0, 97.1, 5.52], ['北楼梯', 0, 202.9, 5.52],
      ['南侧地铁通道', 16, 81, 1], ['北侧地铁通道', -16, 219, 1],
      ['广场', 30, 30, 1.0], ['范仲淹像南', 0, -10, 1.0], ['台阶中', 20, -28, 0.53], ['岸边步道', 50, -34, 0.06], ['观景平台', 0, -46, 0.06], ['连廊里', -107, 40, 1.0],
    ];
    for (const [name, u, v, h] of heights) {
      const [x, y] = at(u, v), z = terrain.heightAt(x, y, 2);
      if (!near(z, h, 0.13)) bad.push(`${name}高 ${z.toFixed(2)}，应为 ${h}`);
      if (!st.contains(x, y)) bad.push(`${name}不算在南广场里`);
    }
    for (const [name, u, v] of [['铁路站台区', 20, 100], ['北站房以北', 0, 239], ['站房侧墙外', -53, 120], ['连廊后面', -120, 30], ['东头铁门外', 150, -34], ['水里', 40, -60]] as [string, number, number][]) {
      const [x, y] = at(u, v);
      if (st.contains(x, y)) bad.push(`${name}算在南广场里`);
    }
    st.data.docks.forEach((d: { n: string; x: number; y: number; g: number[]; a: number; w: number }) => {
      const label = d.n || '西边码头';
      if (!near(terrain.heightAt(d.x, d.y, -1), -1.15, 0.05)) bad.push(`${label}浮码头高 ${terrain.heightAt(d.x, d.y, -1).toFixed(2)}`);
      const ox = d.x - Math.sin(d.a) * (d.w / 2 + 1.5), oy = d.y + Math.cos(d.a) * (d.w / 2 + 1.5), qx = d.x + Math.sin(d.a) * (d.w / 2 + 1.5), qy = d.y - Math.cos(d.a) * (d.w / 2 + 1.5);
      if (!terrain.isOpenWater(ox, oy, -1) && !terrain.isOpenWater(qx, qy, -1)) bad.push(`${label}两边都不是水`);
      // Down the gangway from the land: nothing pushes a walker back.
      const [x0, y0, x1, y1] = d.g;
      for (let t = 0; t <= 1.001; t += 0.05) {
        const p = { x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t };
        const z = terrain.heightAt(p.x, p.y, 0), qx0 = p.x, qy0 = p.y;
        walls.resolveCircle(p, 0.3, z);
        if (Math.hypot(p.x - qx0, p.y - qy0) > 0.05 || terrain.isOpenWater(qx0, qy0, z)) { bad.push(`${label}跳板 ${Math.round(t * 100)}% 处走不过去 ${fmt(qx0, qy0)}`); break; }
      }
    });
    let plazaEdges = 0;
    for (const e of graph.edges as GraphEdge[]) {
      if (!e.plaza) continue;
      plazaEdges++;
      const p = e.line.pts;
      if (walls.raycast(p[0], p[1], 2, p[2], p[3], 2) < 1) bad.push(`广场步道穿墙 ${fmt(p[0], p[1])}→${fmt(p[2], p[3])}`);
    }
    return { value: bad.length, detail: [`广场步道 ${plazaEdges} 段`, ...bad.slice(0, 12)] };
  });

  // B75：城墙走得上去：从每道马道的脚下走上去、上城墙，顺着墙往两头走到头（城楼当路的就从城楼两边绕过去），
  // 一路不掉下来；在墙上往两边撞垛墙、女墙也不掉下去；车开不上马道。不对的次数。
  await check('city-walls', () => {
    const player = g.player, input = g.input, H = CITY_WALL.height;
    const bad: string[] = [];
    const home = { x: player.position.x, y: -player.position.z, z: player.position.y, heading: player.heading };
    let low = Infinity;
    const walk = (tx: number, ty: number, maxT = 20, pace = 2.5) => {
      for (let t = 0; t < maxT; t += 1 / 60) {
        const x = player.position.x, y = -player.position.z, d = Math.hypot(tx - x, ty - y);
        if (d < 0.4) return true;
        player.update(1 / 60, input, 0, { x: (tx - x) / d, y: (ty - y) / d, pace });
        low = Math.min(low, player.position.y);
      }
      return false;
    };
    const flights = flightsOf(world), q = [0, 0, 0, 0];
    const towers = towersOf(world);
    for (const fl of flights) {
      const mid = fl.ws * (CITY_WALL.foot + STAIR.width / 2 - 0.2);
      player.teleport(...at(fl.f, STAIR.run + 2, mid), 0, 0);
      if (!walk(...at(fl.f, -1.2, mid)) || Math.abs(player.position.y - H) > 0.1) { bad.push(`马道走不上去 ${fmt(fl.f.ox, fl.f.oy)}`); continue; }
      if (!walk(...at(fl.f, -1.2, 0))) { bad.push(`马道上不了墙 ${fmt(fl.f.ox, fl.f.oy)}`); continue; }
      const line = polyline(world.cityWalls![fl.wall]);
      for (const dir of [-1, 1]) {
        player.teleport(...at(fl.f, -1.2, 0), 0, H);
        low = Infinity;
        let s = (fl.s0 + fl.s1) / 2, reached = true;
        while (reached && s + dir * 3 >= 0 && s + dir * 3 <= line.length) {
          s += dir * 3;
          sampleAt(line, s, q);
          // A tower in the way: round it on the base, by its town side.
          const tw = towers.find((t) => t.base.tower !== false && Math.hypot(q[0] - t.f.ox, q[1] - t.f.oy) < towerOf(t.base).hl + 2);
          if (tw) {
            const x = player.position.x - tw.f.ox, y = -player.position.z - tw.f.oy, u0 = x * tw.f.ux + y * tw.f.uy, side = towerOf(tw.base).hw + 0.5;
            const u1 = -Math.sign(u0) * (tw.base.half - 1);
            walk(...at(tw.f, Math.sign(u0) * (tw.base.half - 1), 0)); walk(...at(tw.f, Math.sign(u0) * (tw.base.half - 1), side));
            walk(...at(tw.f, u1, side)); reached = walk(...at(tw.f, u1, 0));
            // Carry on from where the wall leaves the far side of the base.
            for (let k = 0; k < 80 && s >= 0 && s <= line.length && Math.hypot(q[0] - tw.f.ox, q[1] - tw.f.oy) < tw.base.half + 2; k++) { s += dir; sampleAt(line, s, q); }
            if (s < 0 || s > line.length) break;
            continue;
          }
          reached = walk(q[0], q[1], 6);
        }
        // Into the parapets either way: they hold.
        sampleAt(line, Math.min(Math.max(s, 0), line.length), q);
        walk(q[0] - q[3] * 10, q[1] + q[2] * 10, 2); walk(q[0] + q[3] * 10, q[1] - q[2] * 10, 2);
        if (low < H - 0.15) bad.push(`墙上掉下来 ${fmt(fl.f.ox, fl.f.oy)} 往${dir > 0 ? '前' : '后'}（最低 ${low.toFixed(2)}）`);
        if (!reached && s > 6 && s < line.length - 6) bad.push(`墙上走不到头 ${fmt(q[0], q[1])}（${s.toFixed(0)} / ${line.length.toFixed(0)} m）`);
      }
      // Nothing on wheels gets on: driving in at the foot meets the bar there.
      const w = fl.ws * (CITY_WALL.foot + STAIR.width / 2), [ax, ay] = at(fl.f, STAIR.run + 3, w), [bx, by] = at(fl.f, STAIR.run - 2, w);
      if (walls.raycast(ax, ay, 0.3, bx, by, 0.3, true) >= 1) bad.push(`车开得上马道 ${fmt(ax, ay)}`);
    }
    // B204: where two bases join (盘门's barbican, its water gates), or a wall's walkway ends against a base (城墙 7 at 盘门瓮城东,
    // 盲判第二轮后), across from the one's walkway into the other's: no
    // parapet in the way, nobody falls.
    let joins = 0;
    const runsAll = wallRuns(world);
    for (const t of towers) for (const sg of [-1, 1]) for (const [a, b] of baseJoins(t, towers, sg, runsAll)) {
      joins++;
      const u = (a + b) / 2, to = at(t.f, u, sg * (t.base.W + 1.2));
      player.teleport(...at(t.f, u, sg * (t.base.W - 1.2)), 0, t.base.H);
      low = Infinity;
      if (!walk(...to, 6) || low < t.base.H - 0.15) bad.push(`台座接头过不去 ${t.name} ${fmt(...to)}（最低 ${low.toFixed(2)}）`);
    }
    player.teleport(home.x, home.y, home.heading, home.z);
    return { value: bad.length, detail: [`马道 ${flights.length} 道、城墙 ${world.cityWalls?.length ?? 0} 段、台座接头 ${joins} 处`, ...bad.slice(0, 20)] };
  });

  // P43：翻越和落地：走到护栏、花箱、矮墙跟前按空格翻过去，落到另一边，脚贴地、不陷不悬空，翻的时候脚不穿过顶；
  // 从 2.5 m 站着落地蹲下、跑着落地翻滚（身体不钻进地里，滚完接着跑），5 m 站着落地摔倒。不对的次数。
  await check('vault-land', () => {
    const player = g.player, f = g.fences;
    const bad: string[] = [];
    const home = { x: player.position.x, y: -player.position.z, z: player.position.y, heading: player.heading };
    const keys = new Set<string>(), hits = new Set<string>();
    const input = { isDown: (...c: string[]) => c.some((k) => keys.has(k)), consume: (c: string) => hits.delete(c), endFrame: () => hits.clear() };
    /** One frame, the keys held as given, the camera behind the player's heading. */
    const tick = (heading: number) => {
      player.update(1 / 60, input, heading + Math.PI);
      hits.clear();
    };
    const onGround = () => Math.abs(player.position.y - terrain.heightAt(player.position.x, -player.position.z, player.position.y)) < 0.03;
    // Over the railings and flower boxes, a spread of them round the town.
    let vaults = 0, tried = 0;
    // Picked by where they stand (a hash of the middle, 0.1 m), not every n/40-th by number: 丙1's cut bridges (R88)
    // took a few railings off the bridge heads and every pick after them moved on, to an old miss at (145,-148).
    const place = (i: number) => {
      const x = Math.round((f.seg[i * 4] + f.seg[i * 4 + 2]) * 5), y = Math.round((f.seg[i * 4 + 1] + f.seg[i * 4 + 3]) * 5);
      let t = Math.imul(x ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(y ^ 0x7f4a7c15, 0xc2b2ae35);
      t = Math.imul(t ^ (t >>> 13), 0x27d4eb2d);
      return (t ^ (t >>> 15)) >>> 0;
    };
    const picks = [...Array(f.z.length).keys()].filter((i) => f.state[i] === 0).map((i) => ({ i, h: place(i) })).sort((p, q) => p.h - q.h || p.i - q.i);
    for (const { i } of picks) {
      if (tried >= 40) break;
      const ax = f.seg[i * 4], ay = f.seg[i * 4 + 1], bx = f.seg[i * 4 + 2], by = f.seg[i * 4 + 3];
      const len = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / len, uy = (by - ay) / len;
      for (const s of f.kind[i] === 2 ? [0.7, 2.6] : [len / 2]) {
        if (s > len - 0.3) continue;
        const cx = ax + ux * s, cy = ay + uy * s;
        // From whichever side there's room to start from.
        const side = [1, -1].find((k) => player.roomAt(cx - uy * 1.6 * k, cy + ux * 1.6 * k, f.z[i]) && !terrain.isOpenWater(cx - uy * 1.6 * k, cy + ux * 1.6 * k, f.z[i]));
        if (!side) continue;
        const nx = -uy * side, ny = ux * side, heading = Math.atan2(-nx, ny);
        player.recover();
        player.teleport(cx + nx * 1.6, cy + ny * 1.6, heading, f.z[i]);
        tried++;
        const top = f.z[i] + (f.kind[i] !== 2 ? 1.1 : s < 1.4 ? 0.7 : 1.0);
        let vaulted = false, clipped = false, settled = 0;
        keys.clear();
        keys.add('KeyW');
        for (let k = 0; k < 240 && settled < 20; k++) {
          const d = (player.position.x - cx) * nx + (-player.position.z - cy) * ny;
          if (!vaulted && d < 0.75 && d > 0) hits.add('Space');
          tick(heading);
          if (player.act?.kind === 'vault') vaulted = true;
          // Crossing the top the hips are over it (the feet go over it one at a time, put there by reach).
          if (Math.abs(d) < 0.06 && player.position.y + 0.9 < top + 0.05) clipped = true;
          if (player.fall) { player.fall = null; break; }
          if (vaulted && !player.act && player.grounded && d < -0.3) {
            keys.clear();
            settled++;
          }
        }
        keys.clear();
        if (!vaulted) continue;
        vaults++;
        const d = (player.position.x - cx) * nx + (-player.position.z - cy) * ny;
        if (clipped) bad.push(`翻的时候身子穿过顶 ${fmt(cx, cy)}`);
        if (d > -0.3) bad.push(`没翻过去 ${fmt(cx, cy)}`);
        else if (!onGround()) bad.push(`落地不贴地 ${fmt(cx, cy)}（差 ${(player.position.y - terrain.heightAt(player.position.x, -player.position.z, player.position.y)).toFixed(2)} m）`);
      }
    }
    if (vaults < 20) bad.push(`翻过去的不到 20 处（${vaults} / ${tried}）`);
    // Landings, where there's 8 m of open ground ahead.
    const sx = world.spawn.x, sy = world.spawn.y, z0 = terrain.heightAt(sx, sy, 0);
    const open = [...Array(16).keys()].map((k) => (k * Math.PI) / 8).find((h) => [1, 2, 3, 4, 5, 6, 7, 8].every((d) => player.roomAt(sx + Math.sin(h) * d, sy - Math.cos(h) * d, z0)));
    if (open === undefined) bad.push('出生点附近找不到 8 m 空地');
    else {
      const drop = (height: number, run: boolean) => {
        player.recover();
        player.teleport(sx, sy, open, z0);
        player.position.y += height;
        player.grounded = false;
        if (run) player.velocity.set(Math.sin(open) * 5.5, Math.cos(open) * 5.5);
        keys.clear();
        if (run) keys.add('KeyW');
        const seen = new Set<string>();
        let fell = false, under = 0;
        for (let k = 0; k < 150; k++) {
          tick(open);
          if (player.act) seen.add(player.act.kind);
          if (player.fall) { fell = true; player.fall = null; break; }
          const hip = player.pose.mocap ? player.pose.mocap.hip.y + 0.9 : 1;
          if (player.act?.kind === 'roll' && hip < 0.05) under++;
        }
        keys.clear();
        return { seen, fell, under, ground: onGround(), speed: player.speed };
      };
      const crouch = drop(2.5, false);
      if (!crouch.seen.has('crouch') || crouch.fell || !crouch.ground) bad.push(`2.5 m 站着落地没蹲下缓冲（${[...crouch.seen].join('、') || '无'}${crouch.fell ? '、摔倒' : ''}）`);
      const roll = drop(2.5, true);
      if (!roll.seen.has('roll') || roll.fell) bad.push(`2.5 m 跑着落地没翻滚（${[...roll.seen].join('、') || '无'}${roll.fell ? '、摔倒' : ''}）`);
      if (roll.under) bad.push(`翻滚时身体钻进地里 ${roll.under} 帧`);
      if (!roll.ground) bad.push('翻滚完不贴地');
      const flat = drop(5, false);
      if (!flat.fell) bad.push('5 m 站着落地没摔倒');
    }
    player.recover();
    player.teleport(home.x, home.y, home.heading, home.z);
    return { value: bad.length, detail: [`${tried} 处护栏花箱试翻，翻过去 ${vaults}`, ...bad.slice(0, 12)] };
  });

  // P43：踉跄和体力：慢跑撞墙往后踉跄、冲刺撞墙摔倒、走路撞墙没事；冲刺约 13 秒喘不上气只能慢跑，歇一会儿又能冲刺；
  // 冲刺撞人自己也踉跄或一起倒。不对的次数。
  /**
   * The player as the game starts them, whatever the checks before left (P51, T28: a sprint run winded, punches
   * taken still counting, people squared up round the spawn): on their feet and still, rested, unbeaten, the crowd
   * started over.
   */
  const freshPlayer = () => {
    const player = g.player;
    player.recover();
    player.stamina = 1;
    player.winded = false;
    player.beaten = 0;
    player.velocity.set(0, 0);
    player.speed = 0;
    player.fall = null;
    g.crowd.reset();
  };
  /** Whether a run of `d` m from (x, y) heading h (map: 0 north) is open: room to stand all along, no wall across it, no shop's floor (P51, T28: the sprint ran into a shop off 观前街 and stood at its counter). */
  const openRun = (x: number, y: number, z: number, h: number, d: number) => {
    for (let s = 1; s <= d; s += 1) {
      const px = x + Math.sin(h) * s, py = y - Math.cos(h) * s;
      if (!g.player.roomAt(px, py, z) || g.shops.roomAt(px, py) !== null) return false;
    }
    return walls.raycast(x, y, z + 1, x + Math.sin(h) * d, y - Math.cos(h) * d, z + 1) >= 1;
  };

  await check('stagger-breath', () => {
    const player = g.player;
    const bad: string[] = [];
    const random = Math.random;
    Math.random = seeded(43);
    freshPlayer();
    const home = { x: player.position.x, y: -player.position.z, z: player.position.y, heading: player.heading };
    const keys = new Set<string>();
    const input = { isDown: (...c: string[]) => c.some((k) => keys.has(k)), consume: () => false, endFrame: () => {} };
    // Into the walls of a few buildings near the start, at a walk, a jog and a sprint.
    const sx = world.spawn.x, sy = world.spawn.y;
    const sides: [number, number, number, number][] = [];
    for (const b of world.buildings) {
      const r = b.p;
      if (Math.hypot(r[0] - sx, r[1] - sy) > 150 || b.h < 3) continue;
      for (let i = 0; i + 3 < r.length && sides.length < 6; i += 2) {
        const ax = r[i], ay = r[i + 1], bx = r[(i + 2) % r.length], by = r[(i + 3) % r.length], l = Math.hypot(bx - ax, by - ay);
        if (l < 6) continue;
        const mx = (ax + bx) / 2, my = (ay + by) / 2, nx = -(by - ay) / l, ny = (bx - ax) / l;
        for (const k of [1, -1]) {
          const ox = mx + nx * k * 5, oy = my + ny * k * 5, z = terrain.heightAt(ox, oy, 0);
          if (player.roomAt(ox, oy, z) && walls.raycast(ox, oy, z + 1, mx - nx * k * 0.3, my - ny * k * 0.3, z + 1) < 1 && [1, 2, 3, 4].every((d) => player.roomAt(ox - nx * k * d, oy - ny * k * d, z))) {
            sides.push([ox, oy, -nx * k, -ny * k]);
            break;
          }
        }
      }
      if (sides.length >= 6) break;
    }
    if (sides.length < 3) bad.push(`出生点附近找不到能撞的墙（${sides.length}）`);
    for (const [ox, oy, dx, dy] of sides) {
      for (const [pace, want] of [[1.4, ''], [4.2, 'stagger'], [7.5, 'fall']] as const) {
        player.recover();
        player.teleport(ox, oy, Math.atan2(dx, -dy), terrain.heightAt(ox, oy, 0));
        player.velocity.set(dx * pace, -dy * pace);
        let got = '';
        for (let k = 0; k < 120 && !got; k++) {
          player.update(1 / 60, input, 0, { x: dx, y: dy, pace });
          if (player.fall) { got = 'fall'; player.fall = null; }
          else if (player.act?.kind === 'stagger') got = 'stagger';
        }
        if (got !== want) bad.push(`${pace} m/s 撞墙 ${fmt(ox + dx * 5, oy + dy * 5)}：应${want || '没事'}，结果${got || '没事'}`);
      }
    }
    // Breath: sprinting on (put back at the start whenever something's in the way), then resting.
    const z0 = terrain.heightAt(sx, sy, 0);
    const open = [...Array(16).keys()].map((k) => (k * Math.PI) / 8).find((h) => openRun(sx, sy, z0, h, 10));
    if (open === undefined) bad.push('出生点附近找不到 10 m 空地');
    else {
      player.recover();
      player.teleport(sx, sy, open, z0);
      player.stamina = 1;
      keys.add('KeyW');
      keys.add('ShiftLeft');
      let windedAt = -1, fastWinded = 0;
      for (let k = 0; k < 60 * 20; k++) {
        if (Math.hypot(player.position.x - sx, -player.position.z - sy) > 9) {
          // Back to the start, still going.
          const v = player.speed;
          player.teleport(sx, sy, open, z0);
          player.velocity.set(Math.sin(open) * v, Math.cos(open) * v);
        }
        player.update(1 / 60, input, open + Math.PI);
        if (player.fall) player.fall = null;
        if (player.winded && windedAt < 0) windedAt = k / 60;
        if (windedAt >= 0 && k / 60 > windedAt + 1.5 && player.speed > 4.3) fastWinded++;
      }
      keys.clear();
      if (windedAt < 0 || windedAt < 10 || windedAt > 16) bad.push(`冲刺 ${windedAt < 0 ? '20 秒还没累' : `${windedAt.toFixed(1)} 秒就累`}（应 13 秒左右）`);
      if (fastWinded) bad.push(`累了还冲刺 ${fastWinded} 帧`);
      for (let k = 0; k < 60 * 8; k++) player.update(1 / 60, input, open + Math.PI);
      if (player.winded || player.stamina < 0.99) bad.push(`站着歇 8 秒体力只回到 ${player.stamina.toFixed(2)}`);
    }
    // Into someone: at a run they reel, head on at a sprint they go down.
    player.recover();
    player.teleport(sx, sy, open ?? 0, z0);
    player.velocity.set(6, 0);
    player.speed = 6;
    player.bump(5);
    if (player.act?.kind !== 'stagger' || player.speed > 4) bad.push(`冲刺撞人没踉跄、没减速（${player.act?.kind ?? '无'}，${player.speed.toFixed(1)} m/s）`);
    player.recover();
    player.teleport(sx, sy, open ?? 0, z0);
    player.bump(9);
    if (!player.fall) bad.push('对面冲刺撞人自己没倒');
    player.fall = null;
    player.recover();
    player.teleport(home.x, home.y, home.heading, home.z);
    Math.random = random;
    return { value: bad.length, detail: [`${sides.length} 面墙`, ...bad.slice(0, 12)] };
  });

  // P44：推人和挥拳：在出生点附近对路人打组合拳（直拳、勾拳、上勾拳）、站着推、跑着推。直拳打得着，组合拳跟得上；
  // 上勾拳、跑着推把人打倒，站着推只踉跄；挨打的人跑开、回来理论或还手，还手的拳打得到主角，挨多了主角倒。不对的次数。
  await check('fists', () => {
    const player = g.player, crowd = g.crowd, ragdolls = g.ragdolls;
    const bad: string[] = [];
    const random = Math.random;
    Math.random = seeded(44);
    const home = { x: player.position.x, y: -player.position.z, z: player.position.y, heading: player.heading };
    const keys = new Set<string>();
    const input = { isDown: (...c: string[]) => c.some((k) => keys.has(k)), consume: () => false, endFrame: () => {} };
    let taken = 0, floored = 0;
    const hitsOnPlayer = crowd.onPlayerHit;
    crowd.onPlayerHit = (vx: number, vy: number) => { taken++; player.punched(vx, vy); };
    const landed: Record<string, number> = {}, thrown: Record<string, number> = {};
    /** n frames on foot with the crowd about, pressing `press(k)` (a punch or a shove) that frame. */
    const sim = (n: number, press?: (k: number) => 'punch' | 'shove' | null, toward?: { x: number; y: number }) => {
      for (let k = 0; k < n; k++) {
        const pr = press?.(k);
        if (pr) player.attack(pr);
        // Running at someone, the keys steer at them (forward as the camera faces).
        const way = toward ? Math.atan2(toward.x - player.position.x, -(toward.y + player.position.z)) : player.heading;
        player.update(1 / 60, input, way + Math.PI);
        if (player.strike) {
          const st = player.strike;
          player.strike = null;
          thrown[st.kind] = (thrown[st.kind] ?? 0) + 1;
          if (crowd.hitFrom(st.kind, st.x, st.y, st.z, st.fx, st.fy, st.reach, st.dv)) landed[st.kind] = (landed[st.kind] ?? 0) + 1;
        }
        if (player.fall) {
          const f = player.fall;
          player.fall = null;
          player.knockDown(ragdolls, f.vx, f.vy, f.vz, f.low, f.high);
          floored++;
        }
        g.figures.begin(g.camera.position, k / 60);
        crowd.update(1 / 60, g.camera, { x: player.position.x, y: -player.position.z, z: player.position.y, speed: player.speed, vehicle: null }, []);
        ragdolls.update(1 / 60, g.ragWorld, g.ragNear);
        g.figures.end();
      }
    };
    /** The nearest person walking, the player stood `d` m in front of them facing them. */
    /** Nothing parked and no wall on the way from `d` m in front of `q` to them (a run-up into a parked e-bike is a stumble, not a shove: V42). */
    const clear = (q: { x: number; y: number; z: number; heading: number }, d: number) => {
      const fx = Math.sin(q.heading), fy = -Math.cos(q.heading);
      for (let t = 0.25; t <= d; t += 0.25) {
        const x = q.x + fx * t, y = q.y + fy * t;
        if (g.fleet.nearest(x, y, 0.7, q.z) || !player.roomAt(x, y, q.z)) return false;
      }
      return true;
    };
    const faceSomeone = (d: number) => {
      const o = crowd.peds.filter((q: Record<string, unknown>) => !q.rag && q.state === 0 && !q.swim && !q.fight && !q.argue)
        .map((q: { x: number; y: number }) => ({ q, d: Math.hypot(q.x - player.position.x, q.y + player.position.z) }))
        .sort((a: { d: number }, b: { d: number }) => a.d - b.d)
        .find((c: { q: { x: number; y: number; z: number; heading: number } }) => d <= 1 || clear(c.q, d))?.q;
      if (!o) return null;
      const fx = Math.sin(o.heading), fy = -Math.cos(o.heading);
      player.recover();
      player.teleport(o.x + fx * d, o.y + fy * d, Math.atan2(-fx, fy), o.z);
      return o;
    };
    try {
      freshPlayer();
      player.teleport(world.spawn.x, world.spawn.y, world.spawn.heading);
      sim(30);
      const ends: Record<string, number> = {};
      let squared = 0, combos = 0;
      for (let i = 0; i < 12; i++) {
        const o = faceSomeone(1);
        if (!o) { bad.push('出生点附近没有路人'); break; }
        const before = { ...landed };
        sim(260, (k) => ([0, 14, 28].includes(k) ? 'punch' : null));
        if ((landed.jab ?? 0) <= (before.jab ?? 0)) bad.push(`1 m 外的直拳没打着 ${fmt(o.x, o.y)}`);
        if ((landed.hook ?? 0) > (before.hook ?? 0)) combos++;
        if (o.fight || o.floored) squared++;
        const end = o.rag ? '倒地' : o.fight ? '还手' : o.state === 2 ? '跑开' : o.argue ? '理论' : '走开';
        ends[end] = (ends[end] ?? 0) + 1;
        // Each on a fresh street: one still squared up would knock the player about in the next.
        crowd.reset();
        player.recover();
        player.teleport(world.spawn.x, world.spawn.y, world.spawn.heading);
        sim(90);
      }
      if (combos < 8) bad.push(`组合拳第二拳跟上的不到 8 / 12（${combos}）`);
      if (!squared) bad.push('12 人里没有一个还手');
      if (!taken) bad.push('还手的拳一拳也没打到主角');
      // A shove standing: they reel, not down. At a run: down. (A fresh street: those still squared up would knock the player about.)
      crowd.reset();
      player.recover();
      player.teleport(world.spawn.x, world.spawn.y, world.spawn.heading);
      sim(30);
      let standDown = 0, runUp = 0;
      for (let i = 0; i < 4; i++) {
        const o = faceSomeone(1);
        if (!o) break;
        sim(20, (k) => (k === 2 ? 'shove' : null));
        if (o.rag) standDown++;
        crowd.reset();
        sim(2);
        const r = faceSomeone(4);
        if (!r) break;
        keys.add('KeyW');
        keys.add('ShiftLeft');
        let fired = false;
        // (Whoever the shove lands on: someone stepping in between at the last goes down instead, P44, T28.)
        const down = () => crowd.peds.filter((q: { rag: unknown }) => q.rag).length, before = down();
        sim(90, () => (!fired && Math.hypot(r.x - player.position.x, r.y + player.position.z) < 1.6 ? ((fired = true), 'shove') : null), r);
        keys.clear();
        if (!r.rag && down() <= before) runUp++;
        crowd.reset();
        sim(2);
      }
      if (standDown) bad.push(`站着推把人推倒 ${standDown} / 4`);
      if (runUp) bad.push(`跑着推没把人推倒 ${runUp} / 4`);
      // Hit enough, the player goes down.
      player.recover();
      player.teleport(world.spawn.x, world.spawn.y, world.spawn.heading);
      const was = floored;
      for (let i = 0; i < 4 && floored === was; i++) player.punched(1.8, 0);
      if (player.fall) {
        player.fall = null;
        floored++;
      }
      if (floored === was) bad.push('连挨 4 拳主角没倒');
      crowd.reset();
      return { value: bad.length, detail: [`直拳 ${landed.jab ?? 0}/${thrown.jab ?? 0}、勾拳 ${landed.hook ?? 0}/${thrown.hook ?? 0}、上勾拳 ${landed.upper ?? 0}/${thrown.upper ?? 0}、推 ${landed.shove ?? 0}/${thrown.shove ?? 0}；挨打后：${Object.entries(ends).map(([k, v]) => `${k} ${v}`).join('、')}；主角挨了 ${taken} 拳`, ...bad.slice(0, 10)] };
    } finally {
      crowd.onPlayerHit = hitsOnPlayer;
      player.recover();
      player.teleport(home.x, home.y, home.heading, home.z);
      Math.random = random;
    }
  });

  // P45：卡住复位：车翻在侧面、车顶朝下，按 A / D 跟着晃 12 秒内回到四轮着地；横卡在窄巷里的车前后都开不动，
  // 挪到巷子里站得开的地方、挪完开得走；人掉到地下 4 m、卡进房子里，送回最近的人行道（或巷子的铺地），站得住、
  // 在城里、离原处不远；沿人行道走的地方不误判成在房子里、被围住。不对的次数。
  await check('unstuck', () => {
    const player = g.player, fleet = g.fleet, rescue = g.rescue;
    const bad: string[] = [];
    const random = Math.random;
    Math.random = seeded(45);
    const home = { x: player.position.x, y: -player.position.z, z: player.position.y, heading: player.heading };
    const keys = new Set<string>(), hits = new Set<string>();
    const input = { isDown: (...c: string[]) => c.some((k) => keys.has(k)), consume: (c: string) => hits.delete(c), endFrame: () => hits.clear() };
    const DT = 1 / 60;
    const out = () => {
      if (g.driver) { g.driver.speed = g.driver.slip = 0; g.exit(undefined, true); }
      for (const d of [...g.loose]) d.release();
      g.loose.length = 0;
      for (const v of fleet.standalone) v.transient = true;
      fleet.prune(1e7, 1e7, 0);
      g.wrecks.reset();
      g.flames.reset();
    };
    const q = [0, 0, 0, 0];
    try {
      // Open, level carriageway round the eight spots, room for a car to lie and roll.
      const open: { x: number; y: number; h: number; z: number }[] = [];
      for (const e of graph.edges as GraphEdge[]) {
        if (open.length >= 8) break;
        if (e.k > RoadClass.Minor || e.elevated || e.w < 9 || e.line.length < 40) continue;
        sampleAt(e.line, e.line.length / 2, q);
        const x = q[0], y = q[1];
        if (!SPOTS.some(([, sx, sy]) => Math.hypot(sx - x, sy - y) < 400) || open.some((o) => Math.hypot(o.x - x, o.y - y) < 150)) continue;
        open.push({ x, y, h: Math.atan2(q[2], -q[3]), z: terrain.heightAt(x, y) });
      }
      let rocks = 0, righted = 0;
      for (const [i, o] of open.entries()) {
        player.teleport(o.x, o.y);
        const v = fleet.spawn(VehicleType.Car, o.x, o.y, o.h, 3, o.z, undefined, 0);
        v.transient = true;
        g.enter(v);
        const d = g.driver;
        if (!d.standsClear(o.x, o.y, o.h, o.z, 1.2)) { out(); continue; }
        // On its side (either one) or on its roof, as it would lie.
        const roof = i % 3 === 2, side = i % 2 ? 1 : -1;
        const qt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), o.h).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), roof ? Math.PI : (side * Math.PI) / 2));
        const height = 1.45, lift = roof ? height - 0.5 : d.handling.hw;
        v.object.quaternion.copy(qt);
        v.object.position.set(o.x, o.z + lift, -o.y).add(new THREE.Vector3(0, -0.5, 0).applyQuaternion(qt));
        v.overturned = true;
        rocks++;
        // Rock it as a player would: holding the key that rights it (off its roof, either).
        let up = false;
        for (let k = 0; k < 720 && !up; k++) {
          const u = new THREE.Vector3(0, 1, 0).applyQuaternion(v.object.quaternion);
          const s = u.dot(new THREE.Vector3(-Math.cos(v.heading), 0, Math.sin(v.heading)));
          keys.clear();
          if (s > 0.2) keys.add('KeyA');
          else if (s < -0.2 || u.y < 0) keys.add('KeyD');
          d.update(DT, input);
          up = !v.overturned && !d.rolling && !d.rocking && k > 5;
        }
        keys.clear();
        if (up) righted++;
        else bad.push(`${roof ? '车顶朝下' : '侧翻'}晃不回来 ${fmt(o.x, o.y)}`);
        // Righted, it drives.
        if (up) {
          const x0 = v.x, y0 = v.y;
          keys.add('KeyW');
          for (let k = 0; k < 60; k++) d.update(DT, input);
          keys.clear();
          if (Math.hypot(v.x - x0, v.y - y0) < 1) bad.push(`扶正后开不走 ${fmt(o.x, o.y)}`);
        }
        out();
      }
      if (rocks < 6) bad.push(`找到的空地不到 6 处（${rocks}）`);

      // Wedged across a narrow lane, a car longer than the lane is wide: both pedals and it goes nowhere.
      let wedges = 0, freed = 0;
      const lanes: { x: number; y: number; z: number; nx: number; ny: number; gap: number }[] = [];
      for (const e of graph.edges as GraphEdge[]) {
        if (lanes.length >= 40) break;
        if (e.k > RoadClass.Pedestrian || e.elevated || e.line.length < 20) continue;
        // Where it pinches between house walls, every 8 m along: the gap and its middle.
        for (let s = 4; s < e.line.length - 4; s += 8) {
          sampleAt(e.line, s, q);
          const z = terrain.heightAt(q[0], q[1]);
          if (terrain.isOpenWater(q[0], q[1], z) || lanes.some((l) => Math.hypot(l.x - q[0], l.y - q[1]) < 200)) continue;
          const nx = -q[3], ny = q[2], reach = 2.2;
          const r1 = walls.raycast(q[0], q[1], z + 0.5, q[0] + nx * reach, q[1] + ny * reach, z + 0.5) * reach;
          const r2 = walls.raycast(q[0], q[1], z + 0.5, q[0] - nx * reach, q[1] - ny * reach, z + 0.5) * reach;
          if (r1 >= reach || r2 >= reach || r1 + r2 < 2.6) continue;
          lanes.push({ x: q[0] + (nx * (r1 - r2)) / 2, y: q[1] + (ny * (r1 - r2)) / 2, z, nx, ny, gap: r1 + r2 });
          break;
        }
      }
      for (const { x, y, z, nx, ny, gap } of lanes) {
        if (wedges >= 6) break;
        player.teleport(x, y);
        const v = fleet.spawn(VehicleType.Car, x, y, Math.atan2(nx, -ny), 3, z, undefined, 0);
        v.transient = true;
        g.enter(v);
        const d = g.driver;
        // Too long to fit across, room enough along.
        if (2 * d.handling.hl < gap + 0.3) { out(); continue; }
        wedges++;
        let worked = false;
        for (let k = 0; k < 600 && !worked; k++) {
          keys.clear();
          keys.add(Math.floor(k / 90) % 2 ? 'KeyS' : 'KeyW');
          d.update(DT, input);
          if (d.freed) worked = true;
        }
        keys.clear();
        for (let k = 0; k < 60; k++) d.update(DT, input);
        // (Worked free, or it found its own way out wriggling: either way it must stand clear and drive now.)
        if (worked && !d.standsClear(v.x, v.y, v.heading, v.z, 0)) bad.push(`挪出来的地方站不开 ${fmt(v.x, v.y)}`);
        if (worked && Math.hypot(v.x - x, v.y - y) > 13) bad.push(`挪得太远 ${fmt(x, y)}（${Math.hypot(v.x - x, v.y - y).toFixed(1)} m）`);
        const x0 = v.x, y0 = v.y;
        let went = 0;
        keys.add('KeyW');
        for (let k = 0; k < 60; k++) { d.update(DT, input); went = Math.max(went, Math.hypot(v.x - x0, v.y - y0)); }
        keys.clear();
        keys.add('KeyS');
        for (let k = 0; k < 120; k++) { d.update(DT, input); went = Math.max(went, Math.hypot(v.x - x0, v.y - y0)); }
        keys.clear();
        if (went < 0.5) bad.push(`${worked ? '挪出来后' : '没挪，'}前后都开不动 ${fmt(v.x, v.y)}`);
        else freed++;
        out();
      }
      if (wedges < 4) bad.push(`找到的窄巷不到 4 处（${wedges}）`);

      // On foot: under the ground, and inside houses.
      const watch = (frames: number) => {
        let trouble: string | null = null;
        // (Only the watching: the player's own footing would have them climb straight back.)
        for (let k = 0; k < frames && !trouble; k++) {
          trouble = rescue.watch(DT, player.position.x, -player.position.z, player.position.y, false);
        }
        return trouble;
      };
      const landed = (x0: number, y0: number, what: string) => {
        const x = player.position.x, y = -player.position.z, z = player.position.y;
        const ground = terrain.heightAt(x, y, z);
        if (Math.abs(z - ground) > 0.05) bad.push(`${what}送回后不贴地 ${fmt(x, y)}`);
        if (!g.boundary?.contains(x, y)) bad.push(`${what}送到城外 ${fmt(x, y)}`);
        if (rescue.inBuilding(x, y, z)) bad.push(`${what}送进房子里 ${fmt(x, y)}`);
        if (!g.pavements.contains(x, y)) {
          // A lane paved to the walls has no pavement: within its paving then.
          let paved = false;
          graph.forEachNear(x, y, 8, (e: GraphEdge, _s: number, dd: number) => { if (dd < e.w / 2 + 0.3) paved = true; });
          if (!paved) bad.push(`${what}送回的地方不是人行道 ${fmt(x, y)}`);
        }
        if (Math.hypot(x - x0, y - y0) > 45) bad.push(`${what}送得太远 ${fmt(x0, y0)}（${Math.hypot(x - x0, y - y0).toFixed(0)} m）`);
      };
      let sinks = 0;
      for (const [, sx, sy] of SPOTS) {
        player.recover();
        player.teleport(sx, sy);
        rescue.reset();
        player.position.y -= 4;
        const t = watch(60);
        sinks++;
        if (t !== 'lost') { bad.push(`掉到地下没发现 ${fmt(sx, sy)}`); continue; }
        g.rescueFoot(t);
        landed(sx, sy, '掉到地下');
      }
      let houses = 0;
      for (const [, sx, sy] of SPOTS) {
        // The nearest house with no shop in it, its middle.
        let best: { x: number; y: number } | null = null, bestD = 200;
        for (const b of world.buildings) {
          if (b.h < 4 || b.p.length < 6) continue;
          let cx = 0, cy = 0;
          for (let k = 0; k < b.p.length; k += 2) { cx += b.p[k]; cy += b.p[k + 1]; }
          cx /= b.p.length / 2; cy /= b.p.length / 2;
          const dd = Math.hypot(cx - sx, cy - sy);
          if (dd < bestD && rescue.inBuilding(cx, cy, terrain.heightAt(cx, cy))) { best = { x: cx, y: cy }; bestD = dd; }
        }
        if (!best) continue;
        houses++;
        player.recover();
        player.teleport(best.x, best.y);
        rescue.reset();
        const t = watch(60);
        if (t !== 'housed') { bad.push(`卡在房子里没发现 ${fmt(best.x, best.y)}`); continue; }
        g.rescueFoot(t);
        landed(best.x, best.y, '房子里');
      }
      if (houses < 6) bad.push(`找到的房子不到 6 处（${houses}）`);

      // Where people walk (the pavements and lanes round the eight spots) is never taken for in a house or boxed in.
      let walked = 0;
      const wrong: [number, number][] = [], boxed: [number, number][] = [];
      for (const e of graph.edges as GraphEdge[]) {
        if (e.elevated) continue;
        sampleAt(e.line, e.line.length / 2, q);
        if (!SPOTS.some(([, sx, sy]) => Math.hypot(sx - q[0], sy - q[1]) < 250)) continue;
        for (let s = 2; s < e.line.length - 2; s += 3) {
          sampleAt(e.line, s, q);
          for (const off of e.k <= RoadClass.Minor ? [e.w / 2 + 1, -(e.w / 2 + 1)] : e.k === RoadClass.Pedestrian ? [0] : []) {
            const x = q[0] - q[3] * off, y = q[1] + q[2] * off, z = terrain.heightAt(x, y);
            if (!g.pavements.contains(x, y) && off !== 0) continue;
            if (terrain.isOpenWater(x, y, z)) continue;
            // (Only where someone can stand: a footway drawn through a house isn't walked.)
            const wp = { x, y };
            walls.resolveCircle(wp, 0.35, z);
            if (Math.hypot(wp.x - x, wp.y - y) > 0.01) continue;
            walked++;
            if (rescue.inBuilding(x, y, z)) wrong.push([x, y]);
            else if (rescue.boxedIn(x, y, z)) boxed.push([x, y]);
          }
        }
      }
      if (wrong.length) bad.push(`走路的地方被当成在房子里：${places(wrong)}`);
      if (boxed.length) bad.push(`走路的地方被当成被围住：${places(boxed)}`);

      // The gardens' paths lead through doors and under roofs above surfaces a player should be able to walk.
      const queues: { line: QueueLine }[] = g.crowd.queues;
      const gardenTotals: string[] = [];
      for (const gate of scenicGatesOf(world)) {
        const lionGrove = gate.kind === SCENIC.SHIZILIN;
        if (!lionGrove && gate.kind !== SCENIC.ZHUOZHENG) continue;
        const visit = queues.find(({ line }) => line.x === gate.f.ox && line.y === gate.f.oy)?.line.visit;
        const gardenWrong: [number, number][] = [], blocked: [number, number][] = [];
        let gardenWalked = 0, high = 0;
        // 拙政园's 水廊 rises over two humps (ISSUES B218): its highest ramp ends, which the tour must walk up to.
        const crests = lionGrove ? [] : Object.entries(zhuozhengStructures as Record<string, { ramp?: number[] }>)
          .filter(([name, spec]) => name.startsWith('水廊') && spec.ramp && spec.ramp[5] > spec.ramp[4] && spec.ramp[5] > 0.5)
          .map(([, { ramp }]) => {
            const [, , u, w, , h] = ramp!, { ox, oy, ux, uy } = gate.f;
            return { x: ox + ux * u - uy * w, y: oy + uy * u + ux * w, h, reached: 0 };
          });
        if (lionGrove) {
          const [u, w] = lionGarden.yardExit.at(-1)!;
          const { ox, oy, ux, uy } = gate.f;
          const exit = [ox + ux * u - uy * w, oy + uy * u + ux * w];
          if (visit?.itineraries.length !== 4 || visit.itineraries.some(({ path }) => {
            const end = path.at(-1);
            return !end || Math.hypot(end[0] - exit[0], end[1] - exit[1]) > 0.5;
          })) bad.push('狮子林四条游线应从园林路出口出园');
        }
        for (const { path } of visit?.itineraries ?? []) {
          const line = polyline(path.flat());
          for (let s = 0; s <= line.length; s += 0.25) {
            sampleAt(line, s, q);
            const [x, y] = q, z = terrain.heightAt(x, y);
            const wp = { x, y };
            walls.resolveCircle(wp, 0.35, z);
            if (terrain.isOpenWater(x, y, z) || Math.hypot(wp.x - x, wp.y - y) > 0.02) {
              blocked.push([x, y]);
              continue;
            }
            gardenWalked++;
            high = Math.max(high, z);
            for (const c of crests) if (Math.hypot(c.x - x, c.y - y) < 0.6) c.reached = Math.max(c.reached, z);
            if (rescue.inBuilding(x, y, z)) gardenWrong.push([x, y]);
          }
        }
        if (!gardenWalked) bad.push(`没有检查到${gate.name}游线`);
        if (gardenWrong.length) bad.push(`${gate.name}游线被当成在房子里：${places(gardenWrong)}`);
        // Both gardens' tours block (拙政园's printed only while its nine old spots waited, ISSUES B223, B224).
        if (blocked.length) bad.push(`${gate.name}游线碰墙或落水：${places(blocked)}`);
        if (lionGrove && high < 1.5) bad.push('狮子林游线未走上假山高处');
        const flat = crests.filter((c) => c.reached < c.h - 0.12);
        if (flat.length) bad.push(`拙政园游线没走上水廊的起伏：${places(flat.map((c): [number, number] => [c.x, c.y]))}`);
        gardenTotals.push(`${gate.name} ${gardenWalked} 点`);
      }
      // The gardens' trees and their Blender buildings (ISSUES B216): no trunk in a hall or pavilion, no crown through a
      // roof or through the garden's wall under its coping (狮子林 荷花厅's pine, the 五松园 pines through the exit gallery).
      const treeBad: string[] = [];
      for (const { solids, garden } of [zhuozhengSolids(world), shizilinSolids(world)]) {
        if (!garden) continue;
        for (let i = 0; i + 3 < world.trees.length; i += 4) {
          const [x, y, size, kind] = world.trees.slice(i, i + 4);
          if (!inRing(x, y, garden)) continue;
          const hit = treeHits(x, y, size, kind, solids);
          if (hit) treeBad.push(`${hit.trunk ? '树干在' : '树冠穿过'}${hit.solid.name} ${fmt(x, y)}`);
        }
      }
      if (treeBad.length) bad.push(`园林树和建筑相撞 ${treeBad.length} 处：${treeBad.slice(0, 6).join('；')}`);
      gardenTotals.push(`园林树撤 ${gardenTreeLog.removed.length} 棵、收小 ${gardenTreeLog.trimmed.length} 棵`);
      // 拙政园's laid stone meets the paving at both ends, not stopping on the grass (zz q49 q50, ISSUES B216).
      if (zhuozhengPadEnds.loose.length) bad.push(`拙政园补铺没接上园路 ${zhuozhengPadEnds.loose.length} 头：${zhuozhengPadEnds.loose.slice(0, 6).map(([x, y]) => fmt(x, y)).join('；')}`);
      gardenTotals.push(`拙政园补铺 ${zhuozhengPadEnds.total / 2} 段`);
      // 狮子林's bank stones not one shape on down the shore (szl q26, ISSUES B216).
      if (lionBankRun.longest > 3) bad.push(`狮子林驳岸同一石形连排 ${lionBankRun.longest} 块`);
      gardenTotals.push(`狮子林驳岸同形最长连排 ${lionBankRun.longest}`);
      return { value: bad.length, detail: [`翻车 ${righted}/${rocks} 晃回来；窄巷卡车 ${freed}/${wedges} 挪出来；掉地下 ${sinks} 次、房子里 ${houses} 次；人行道 ${walked} 点，${gardenTotals.join('，')}`, ...bad.slice(0, 14)] };
    } finally {
      out();
      player.recover();
      player.teleport(home.x, home.y, home.heading, home.z);
      rescue.reset();
      Math.random = random;
    }
  });

  // V37：两轮车手感：单车蹬一下给一下劲（一圈两下）、按住 Shift 站起来蹬更快、喘不上气就站不起来；电动车急刹
  // 车尾翘起又落回、慢刹不翘、单车刹车不翘；转弯照离心力压弯；单车按空格跳起约 0.3 m、落回来接着骑。不对的次数。
  await check('two-wheels', () => {
    const player = g.player, fleet = g.fleet;
    const bad: string[] = [];
    const random = Math.random;
    Math.random = seeded(37);
    const home = { x: player.position.x, y: -player.position.z, z: player.position.y, heading: player.heading };
    const keys = new Set<string>(), hits = new Set<string>();
    const input = { isDown: (...c: string[]) => c.some((k) => keys.has(k)), consume: (c: string) => hits.delete(c), endFrame: () => hits.clear() };
    const DT = 1 / 60;
    const out = () => {
      if (g.driver) { g.driver.speed = g.driver.slip = 0; g.exit(undefined, true); }
      for (const d of [...g.loose]) d.release();
      g.loose.length = 0;
      for (const v of fleet.standalone) v.transient = true;
      fleet.prune(1e7, 1e7, 0);
      player.recover();
    };
    const q = [0, 0, 0, 0];
    try {
      // A long straight open stretch of a big road (a hundred metres clear ahead).
      let spot: { x: number; y: number; h: number; z: number } | null = null;
      for (const e of graph.edges as GraphEdge[]) {
        if (e.k > RoadClass.Medium || e.elevated || e.line.length < 160) continue;
        sampleAt(e.line, 20, q);
        const x = q[0], y = q[1], z = terrain.heightAt(x, y), ux = q[2], uy = q[3];
        let ok = true;
        for (let d = 0; d <= 120 && ok; d += 4) {
          sampleAt(e.line, 20 + d, q);
          if (Math.abs(q[2] * ux + q[3] * uy) < 0.995 || Math.abs(terrain.heightAt(q[0], q[1]) - z) > 0.3 || fleet.nearest(q[0], q[1], 3, z)) ok = false;
        }
        if (ok) { spot = { x, y, h: Math.atan2(ux, -uy), z }; break; }
      }
      if (!spot) return { value: 1, detail: ['找不到 120 m 直路'] };
      const S = spot;
      /** On a fresh one of `type` (`variant`) at the start, going `speed` m/s. */
      const ride = (type: number, variant: number, speed: number) => {
        out();
        player.teleport(S.x, S.y);
        const v = fleet.spawn(type, S.x, S.y, S.h, 0, S.z, undefined, 0, false, undefined, undefined, variant);
        v.transient = true;
        g.enter(v);
        const d = g.driver;
        d.speed = speed;
        player.stamina = 1;
        d.fresh = true;
        return { v, d };
      };
      /** n frames with the keys as held; main.ts's breath on a bike too. */
      const run = (d: Record<string, any>, n: number, each?: (k: number) => void) => {
        for (let k = 0; k < n; k++) {
          d.update(DT, input);
          if (d.vehicle.type === VehicleType.Bike) d.fresh = player.pedal(DT, d.rise > 0.5 && !d.air && d.speed > 2);
          hits.clear();
          each?.(k);
        }
      };

      // Pedalling: the push comes and goes, twice a turn of the cranks.
      {
        const { d } = ride(VehicleType.Bike, 0, 0);
        keys.clear(); keys.add('KeyW');
        const acc: number[] = [];
        let last = 0;
        const c0 = d.crank;
        run(d, 150, () => { acc.push((d.speed - last) / DT); last = d.speed; });
        const turns = (d.crank - c0) / (Math.PI * 2);
        let peaks = 0;
        for (let i = 2; i < acc.length - 1; i++) if (acc[i] > acc[i - 1] && acc[i] >= acc[i + 1] && acc[i] > 0.05) peaks++;
        const lo = Math.min(...acc.slice(10)), hi = Math.max(...acc.slice(10));
        if (hi < lo * 2) bad.push(`蹬车的劲不分轻重（${lo.toFixed(2)}–${hi.toFixed(2)} m/s²）`);
        if (Math.abs(peaks - 2 * turns) > 1.5) bad.push(`蹬一圈不是两下劲（${turns.toFixed(1)} 圈 ${peaks} 下）`);
        // Sat down flat out, then stood up: quicker; and out of breath, back down in the saddle.
        run(d, 600);
        const seated = d.speed;
        keys.add('ShiftLeft');
        let stoodFor = 0, fastest = 0, spent = -1, stillUp = 0;
        run(d, 60 * 18, (k) => {
          if (d.rise > 0.5 && spent < 0) stoodFor += DT;
          fastest = Math.max(fastest, d.speed);
          if (!d.fresh && spent < 0) spent = k;
          // Out of breath: down in the saddle within half a second.
          if (spent >= 0 && k - spent > 30 && !d.fresh && d.rise > 0.3) stillUp++;
        });
        if (fastest < seated * 1.1) bad.push(`站起来蹬没更快（坐 ${seated.toFixed(1)}、站 ${fastest.toFixed(1)} m/s）`);
        if (stoodFor > 16 || stoodFor < 8) bad.push(`站着蹬的时间不对（${stoodFor.toFixed(1)} s，该是约 13 s 喘不上气）`);
        if (spent < 0) bad.push('站着蹬 18 秒还没喘不上气');
        if (stillUp) bad.push(`喘不上气还站着蹬 ${stillUp} 帧`);
        keys.clear();
      }

      // Leaning into a steady turn as far as balances it.
      {
        const { v, d } = ride(VehicleType.EBike, 0, 8);
        keys.clear(); keys.add('KeyW'); keys.add('KeyA');
        let h0 = v.heading;
        let worst = 0, most = 0;
        run(d, 90, (k) => {
          const w = (v.heading - h0) / DT;
          h0 = v.heading;
          if (k > 60) {
            const want = Math.min(0.7, Math.atan((Math.abs(w) * Math.abs(d.speed)) / 9.81));
            worst = Math.max(worst, Math.abs(Math.abs(d.lean) - want));
            most = Math.max(most, Math.abs(d.lean));
          }
        });
        if (worst > 0.06) bad.push(`压弯和离心力对不上（差 ${worst.toFixed(2)} rad）`);
        if (most < 0.2) bad.push(`电动车转弯压得不够（${most.toFixed(2)} rad）`);
        keys.clear();
      }

      // A hard stop on a scooter lifts the back wheel, and it comes down; gently, or on a bike, it doesn't.
      const stop = (type: number, speed: number) => {
        const { d } = ride(type, 0, speed);
        keys.clear(); keys.add('KeyS');
        let top = 0;
        run(d, 150, () => { top = Math.max(top, d.endo); });
        keys.clear();
        run(d, 60);
        return { top, after: d.endo };
      };
      const hard = stop(VehicleType.EBike, 11);
      if (hard.top < 0.12) bad.push(`电动车急刹车尾没翘（${hard.top.toFixed(2)} rad）`);
      if (hard.top > 0.33) bad.push(`电动车急刹翘过头（${hard.top.toFixed(2)} rad）`);
      if (hard.after > 0) bad.push('电动车刹停后车尾没落回来');
      const slow = stop(VehicleType.EBike, 2.5);
      if (slow.top > 0) bad.push(`电动车慢刹也翘尾（${slow.top.toFixed(2)} rad）`);
      const bike = stop(VehicleType.Bike, 6);
      if (bike.top > 0) bad.push(`单车刹车翘尾（${bike.top.toFixed(2)} rad）`);

      // A hop: about a third of a metre up, down again, riding on.
      for (const speed of [0, 4]) {
        const { v, d } = ride(VehicleType.Bike, 0, speed);
        keys.clear(); if (speed) keys.add('KeyW');
        run(d, 10);
        hits.add('Space');
        let high = 0, airborne = 0;
        run(d, 90, () => {
          if (d.air) airborne += DT;
          high = Math.max(high, (v.object?.position.y ?? 0) - terrain.heightAt(v.x, v.y, v.z));
        });
        if (high < 0.22 || high > 0.5) bad.push(`单车跳得${high < 0.22 ? '太低' : '太高'}（${high.toFixed(2)} m，${speed} m/s）`);
        if (d.air || airborne > 0.8 || airborne < 0.25) bad.push(`单车跳了没落回来或太快（离地 ${airborne.toFixed(2)} s）`);
        if (speed && d.speed < 3) bad.push(`跳完骑不动（${d.speed.toFixed(1)} m/s）`);
        keys.clear();
      }
      return { value: bad.length, detail: [`直路 ${fmt(S.x, S.y)}；电动车急刹最多翘 ${hard.top.toFixed(2)} rad`, ...bad.slice(0, 12)] };
    } finally {
      keys.clear();
      out();
      player.stamina = 1;
      player.teleport(home.x, home.y, home.heading, home.z);
      Math.random = random;
    }
  });

  // V41：两轮车在石砖路上抖、外卖箱晃：骑电动车（带外卖箱）走老巷的小方石和一段沥青、骑单车走小方石，各约 5 m/s：
  // 小方石上车架上下抖 2–12 mm（均方根）、比沥青上大两倍半以上，沥青上不超过 1.2 mm；外卖箱在小方石上前后晃 0.4° 以上、
  // 不超过绑带的上限，沥青上晃得比小方石少；单车在小方石上也抖；停下来就不抖了。不对的次数。
  await check('cobble-rattle', () => {
    const player = g.player, fleet = g.fleet;
    const bad: string[] = [];
    const random = Math.random;
    Math.random = seeded(41);
    const home = { x: player.position.x, y: -player.position.z, z: player.position.y, heading: player.heading };
    const keys = new Set<string>();
    const input = { isDown: (...c: string[]) => c.some((k) => keys.has(k)), consume: () => false, endFrame: () => {} };
    const DT = 1 / 60, D = 180 / Math.PI;
    const out = () => {
      if (g.driver) { g.driver.speed = g.driver.slip = 0; g.exit(undefined, true); }
      for (const d of [...g.loose]) d.release();
      g.loose.length = 0;
      for (const v of fleet.standalone) v.transient = true;
      fleet.prune(1e7, 1e7, 0);
      player.recover();
    };
    const q = [0, 0, 0, 0];
    /** A straight 40 m of `paving` on a street, flat and clear of parked vehicles. */
    const find = (paving: Paving, pick: (e: GraphEdge) => boolean) => {
      for (const e of graph.edges as GraphEdge[]) {
        if (e.elevated || e.line.length < 50 || !pick(e)) continue;
        sampleAt(e.line, 5, q);
        const x = q[0], y = q[1], z = terrain.heightAt(x, y), ux = q[2], uy = q[3];
        let ok = true;
        for (let d = 0; d <= 40 && ok; d += 2) {
          sampleAt(e.line, 5 + d, q);
          if (Math.abs(q[2] * ux + q[3] * uy) < 0.995 || Math.abs(terrain.heightAt(q[0], q[1]) - z) > 0.3 || terrain.pavingAt(q[0], q[1]) !== paving || fleet.nearest(q[0], q[1], 2, z)) ok = false;
        }
        if (ok) return { x, y, h: Math.atan2(ux, -uy), z };
      }
      return null;
    };
    const rms = (a: number[]) => { const m = a.reduce((s, x) => s + x, 0) / (a.length || 1); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length || 1)); };
    try {
      const setts = find(Paving.Setts, (e) => e.s === RoadStandard.OldLane);
      const asphalt = find(Paving.Asphalt, (e) => e.k <= RoadClass.Minor && e.s !== null && e.s <= RoadStandard.Lane);
      if (!setts || !asphalt) return { value: 1, detail: [`找不到 40 m 直的${setts ? '沥青路' : '小方石巷'}`] };
      /** Riding `type` with a box or not along `at` at about 5 m/s: the frame's bob (mm) and the box's tip (°), each as it goes. */
      const ride = (type: number, at: { x: number; y: number; h: number; z: number }, box?: string) => {
        out();
        player.teleport(at.x, at.y);
        const v = fleet.spawn(type, at.x, at.y, at.h, 0, at.z, box);
        v.transient = true;
        g.enter(v);
        const d = g.driver;
        d.speed = 5;
        const lift: number[] = [], tip: number[] = [], kinds = new Set<number>();
        for (let k = 0; k < 150; k++) {
          if (d.speed < 5) keys.add('KeyW'); else keys.delete('KeyW');
          d.update(DT, input);
          const r = v.rattle;
          if (!r || k < 30) continue;
          lift.push(((r.front + r.back) / 2) * 1000);
          tip.push(r.tipP * D);
          kinds.add(r.paving);
        }
        keys.clear();
        return { v, d, lift: rms(lift), tip: rms(tip), most: Math.max(0, ...tip.map(Math.abs)), kinds: [...kinds] };
      };
      const rough = ride(VehicleType.EBike, setts, '#f2c21b');
      // Then stopped there: brakes on, a second to settle; the frame no longer bobs.
      keys.add('KeyS');
      for (let k = 0; k < 120 && Math.abs(rough.d.speed) > 0.05; k++) rough.d.update(DT, input);
      keys.clear();
      for (let k = 0; k < 90; k++) rough.d.update(DT, input);
      const still = rough.v.rattle ? Math.abs(rough.v.rattle.frontV) + Math.abs(rough.v.rattle.backV) : 0;
      const smooth = ride(VehicleType.EBike, asphalt, '#f2c21b');
      const bike = ride(VehicleType.Bike, setts);
      const mm = (x: number) => `${x.toFixed(1)} mm`, deg = (x: number) => `${x.toFixed(2)}°`;
      if (rough.kinds.some((k) => k !== Paving.Setts)) bad.push(`小方石巷 ${fmt(setts.x, setts.y)} 认成了别的路面（${rough.kinds.join('、')}）`);
      if (rough.lift < 2 || rough.lift > 12) bad.push(`电动车在小方石上抖 ${mm(rough.lift)}，该在 2–12 mm`);
      if (smooth.lift > 1.2) bad.push(`电动车在沥青上抖 ${mm(smooth.lift)}，太多`);
      if (rough.lift < smooth.lift * 2.5) bad.push(`小方石（${mm(rough.lift)}）比沥青（${mm(smooth.lift)}）抖得不够多`);
      if (rough.tip < 0.4) bad.push(`外卖箱在小方石上不晃（${deg(rough.tip)}）`);
      if (rough.most > 5.8) bad.push(`外卖箱晃过绑带的上限（${deg(rough.most)}）`);
      if (smooth.tip > rough.tip) bad.push(`外卖箱在沥青上（${deg(smooth.tip)}）比小方石上（${deg(rough.tip)}）晃得多`);
      if (bike.lift < 2) bad.push(`单车在小方石上不抖（${mm(bike.lift)}）`);
      if (still > 0.01) bad.push(`停下来还在抖（${(still * 1000).toFixed(1)} mm/s）`);
      return { value: bad.length, detail: [`小方石 ${fmt(setts.x, setts.y)}：电动车 ${mm(rough.lift)}、箱 ${deg(rough.tip)}，单车 ${mm(bike.lift)}；沥青 ${fmt(asphalt.x, asphalt.y)}：${mm(smooth.lift)}、箱 ${deg(smooth.tip)}`, ...bad] };
    } finally {
      keys.clear();
      out();
      player.teleport(home.x, home.y, home.heading, home.z);
      Math.random = random;
    }
  });

  // P46：镜头跟进乐桥下穿、城门洞、桥底，不跑到桥面上、不钻进拱里；小巷里镜头偏开也不贴到人身上；
  // V 车头视角在车前，按住 C 往后看从前面看回来。
  await check('camera', () => {
    const view = g.view, player = g.player, terrain = g.terrain, fleet = g.fleet, cam: THREE.PerspectiveCamera = view.camera;
    const overhead = view.overhead;
    const bad: string[] = [];
    const home = { x: player.position.x, y: -player.position.z, z: player.position.y, heading: player.heading };
    const DT = 1 / 60;
    let frames = 0, lanesNear = 0, laneRuns = 0;
    /** Wrong this frame: the camera in (or just under, where the near plane cuts in) something spanning overhead, or on top of a deck the player is under. */
    const wrong = (): string => {
      const cx = cam.position.x, cy = cam.position.y, cz = cam.position.z;
      if (overhead.solid(cx, -cz, cy + 0.3)) return '钻进桥或门洞里';
      let over = '';
      terrain.spansAt(cx, -cz, (under: number) => { if (under > player.position.y + 1 && cy > under) over = '跑到桥面上面'; });
      return over;
    };
    /** Walks (or swims, at height z) along a path of points, the camera following; counts the frames it is wrong. */
    const walk = (what: string, path: number[][], speed: number, z?: number, pitch = 0.28) => {
      let fails = 0, first = '';
      const h0 = Math.atan2(path[1][0] - path[0][0], -(path[1][1] - path[0][1]));
      player.teleport(path[0][0], path[0][1], h0, z ?? path[0][2] ?? 0);
      view.yaw = h0 + Math.PI;
      view.pitch = pitch;
      view.cut();
      for (let i = 0; i + 1 < path.length; i++) {
        const [ax, ay] = path[i], [bx, by] = path[i + 1], L = Math.hypot(bx - ax, by - ay), h = Math.atan2(bx - ax, -(by - ay));
        for (let s = 0; s < L; s += speed * DT) {
          const x = ax + ((bx - ax) * s) / L, y = ay + ((by - ay) * s) / L;
          player.teleport(x, y, h, z ?? player.position.y);
          if (z !== undefined) player.position.y = z;
          view.onFoot(h, speed);
          view.update(DT, player.position);
          frames++;
          const w = wrong();
          if (w) { fails++; first ||= `${w} ${fmt(x, y)}`; }
        }
      }
      if (fails) bad.push(`${what}：${fails} 帧，${first}`);
    };
    const random = Math.random;
    Math.random = seeded(46);
    const savedDrive = view.driveView, savedFoot = view.footView;
    try {
      view.footView = 1;
      // 乐桥下穿：四条下穿道从头走到尾，平视和往下看各一遍。
      for (const c of terrain.cuts) {
        const pts: number[][] = [];
        for (let i = 0; i < c.line.pts.length; i += 2) pts.push([c.line.pts[i], c.line.pts[i + 1], c.h[i / 2]]);
        for (const pitch of [0.28, 0.9]) walk(`乐桥下穿 ${fmt(pts[0][0], pts[0][1])}`, pts, 6, undefined, pitch);
      }
      // 城门洞、寺庙门厅：每个门洞从外面穿过去，往下看。
      for (const t of towersOf(g.world)) for (const [u, , spring] of t.base.doors) {
        if (spring < 1.5) continue;
        const a = at(t.f, u, -t.base.W - 8), b = at(t.f, u, t.base.W + 8);
        walk(`${t.name}门洞`, [a, b], 3, terrain.heightAt(a[0], a[1], 0), 0.8);
      }
      // 桥底游过去：城里的石拱桥，从拱的正中游过去。
      const arched = terrain.decks.filter((d: { arched: boolean; arches: unknown[]; line: { pts: number[] } }) => d.arched && d.arches.length && g.boundary.contains(d.line.pts[0], d.line.pts[1]));
      for (const d of arched.slice(0, 10)) {
        const a = d.arches[Math.floor(d.arches.length / 2)], tmp = [0, 0, 0, 0];
        sampleAt(d.line, a.m, tmp);
        const nx = -tmp[3], ny = tmp[2], r = d.hw + 8;
        if (!terrain.inWater(tmp[0] + nx * r, tmp[1] + ny * r) || !terrain.inWater(tmp[0] - nx * r, tmp[1] - ny * r)) continue;
        walk(`桥底游 ${fmt(tmp[0], tmp[1])}`, [[tmp[0] + nx * r, tmp[1] + ny * r], [tmp[0] - nx * r, tmp[1] - ny * r]], 1.2, -2.69);
      }
      // 小巷：随机 150 处 4 m 以下的巷子，人顺着巷子走，镜头偏开 0.8、1.2 rad 起步，1.5 s 后离人不到 2.5 m 的算一次。
      const lanes = g.world.roads.filter((r: { w?: number; n: number }) => (r.w ?? 9) <= 4 && r.n >= 0);
      for (let k = 0, n = 0; n < 150 && k < 4000; k++) {
        const r = lanes[Math.floor(Math.random() * lanes.length)], p = r.p;
        const i = Math.floor(Math.random() * (p.length / 2 - 1)) * 2, L = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
        if (L < 6) continue;
        const f = Math.random(), x = p[i] + (p[i + 2] - p[i]) * f, y = p[i + 1] + (p[i + 3] - p[i + 1]) * f;
        if (!g.boundary.contains(x, y)) continue;
        n++;
        const h = Math.atan2((p[i + 2] - p[i]) / L, -(p[i + 3] - p[i + 1]) / L) + (Math.random() < 0.5 ? Math.PI : 0);
        for (const off of [0.8, -0.8, 1.2, -1.2]) {
          player.teleport(x, y, h);
          view.yaw = h + Math.PI + off;
          view.pitch = 0.28;
          view.cut();
          for (let fr = 0; fr < 90; fr++) { view.onFoot(h, 3); view.update(DT, player.position); }
          laneRuns++;
          const d = Math.hypot(cam.position.x - player.position.x, cam.position.z - player.position.z, cam.position.y - player.position.y - view.targetHeight);
          if (d < 2.5) { lanesNear++; if (lanesNear <= 4) bad.push(`小巷 ${fmt(x, y)} 镜头离人 ${d.toFixed(1)} m（偏 ${off}）`); }
        }
      }
      // R51：镜头在下穿坡道上、街面以下河面以上，河面不画进下穿（开着、关掉河面各渲染一次，下半幅不该有差别）。
      const water = g.scene.getObjectByName('water'), eye = new THREE.PerspectiveCamera(60, 1.6, 0.3, 2000);
      const rt = new THREE.WebGLRenderTarget(240, 150, { depthBuffer: true, stencilBuffer: true });
      // (Before the game's first frame nothing has its world matrix yet: the loop brings the scene up to date each frame.)
      g.scene.updateMatrixWorld();
      const shot = () => {
        g.renderer.setRenderTarget(rt);
        g.renderer.render(g.scene, eye);
        const px = new Uint8Array(240 * 150 * 4);
        g.renderer.readRenderTargetPixels(rt, 0, 0, 240, 75, px);
        g.renderer.setRenderTarget(null);
        return px.subarray(0, 240 * 75 * 4);
      };
      let looks = 0;
      const diffs: number[] = [];
      for (const c of terrain.cuts) for (let i = 0; i + 1 < c.h.length; i++) {
        if (!(c.h[i] > -3.6 && c.h[i] < -2.4)) continue;
        const ax = c.line.pts[i * 2], ay = c.line.pts[i * 2 + 1], deeper = c.h[i + 1] < c.h[i] ? 1 : -1, j = i + deeper;
        if (j < 0 || j * 2 + 1 >= c.line.pts.length) continue;
        const bx = c.line.pts[j * 2], by = c.line.pts[j * 2 + 1];
        eye.position.set(ax, -1, -ay);
        eye.lookAt(ax + (bx - ax) * 3, -4.5, -(ay + (by - ay) * 3));
        eye.updateMatrixWorld();
        water.visible = true;
        const a = shot().slice();
        water.visible = false;
        const b = shot();
        water.visible = true;
        looks++;
        let differ = 0;
        for (let k = 0; k < a.length; k += 4) if (Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2]) > 30) differ++;
        diffs.push(Math.round((differ / (a.length / 4)) * 100));
        if (differ > (a.length / 4) * 0.02) bad.push(`下穿坡道 ${fmt(ax, ay)} 河面画进下穿（${Math.round((differ / (a.length / 4)) * 100)}% 像素）`);
      }
      rt.dispose();
      if (!looks) bad.push('下穿坡道上没找到看河面的位置');
      // 车头视角和往后看：直路上的车，V 换到车头，镜头在车前；按住 C，镜头到车前面看回来。
      const run = terrain.cuts[0], sx = run.line.pts[0], sy = run.line.pts[1];
      const hd = Math.atan2(run.line.pts[2] - sx, -(run.line.pts[3] - sy));
      player.teleport(sx, sy, hd, run.h[0]);
      const v = fleet.spawn(VehicleType.Car, sx, sy, hd, 3, run.h[0], undefined, 0);
      v.transient = true;
      g.enter(v);
      view.follow(DT, v.heading, 0);
      view.update(DT, player.position);
      let views = 0;
      while (view.cycleView() !== '车头' && views++ < 6);
      const ahead = () => {
        view.follow(DT, v.heading, 0);
        for (let fr = 0; fr < 30; fr++) view.update(DT, player.position);
        const dx = cam.position.x - v.x, dy = -cam.position.z - v.y, look = new THREE.Vector3();
        cam.getWorldDirection(look);
        return { along: dx * Math.sin(v.heading) - dy * Math.cos(v.heading), facing: look.x * Math.sin(v.heading) + look.z * Math.cos(v.heading) };
      };
      const hood = ahead();
      if (!view.inHood || hood.along < 0.3 || hood.facing < 0.8) bad.push(`车头视角不在车前或没朝前（${hood.along.toFixed(2)} m，朝向 ${hood.facing.toFixed(2)}）`);
      view.lookBack = true;
      const back = ahead();
      if (back.along < 1 || back.facing > -0.5) bad.push(`往后看没从车前看回来（${back.along.toFixed(2)} m，朝向 ${back.facing.toFixed(2)}）`);
      view.lookBack = false;
      g.driver.speed = 0;
      g.exit(undefined, true);
      for (const d of [...g.loose]) d.release();
      g.loose.length = 0;
      for (const sv of fleet.standalone) sv.transient = true;
      fleet.prune(1e7, 1e7, 0);
      return { value: bad.length, detail: [`跟着走了 ${frames} 帧（下穿 ${terrain.cuts.length} 条 × 2、门洞、石拱桥底），下穿坡道看河面 ${looks} 处（河面开关差 ${diffs.join('/')}%）；小巷 ${laneRuns} 次，离人不到 2.5 m ${lanesNear} 次`, ...bad.slice(0, 12)] };
    } finally {
      view.lookBack = false;
      view.driveView = savedDrive;
      view.footView = savedFoot;
      player.teleport(home.x, home.y, home.heading, home.z);
      view.yaw = home.heading + Math.PI;
      view.pitch = 0.28;
      view.cut();
      Math.random = random;
    }
  });

  // P47：地图上医院、派出所、消防站、码头、公交站的图标都在；路线连着、贴着路走，开车不逆行单行道、
  // 不走开不进去的路（步行街、小路），去南广场经摆渡船；开快了小地图拉远、慢下来收回；大地图点图标选中那处。
  await check('map-route', () => {
    const minimap = g.minimap, router = g.router, graph = g.graph, traffic = g.traffic, bigMap = g.bigMap;
    const bad: string[] = [];
    const count = (k: string) => minimap.icons.filter((i: { kind: string }) => i.kind === k).length;
    const duty = g.world.duty ?? [];
    const want: [string, number][] = [
      ['hospital', duty.filter((d: { k: number }) => d.k === 0).length], ['police', duty.filter((d: { k: number }) => d.k === 1).length],
      ['fire', duty.filter((d: { k: number }) => d.k === 2).length], ['ferry', 2], ['bus', (g.world.busStops ?? []).length / BUS_STOP_STRIDE],
    ];
    for (const [k, n] of want) if (count(k) !== n || !n) bad.push(`${k} 图标 ${count(k)} 个，应有 ${n}`);
    /** Nearest graph edge to a point within r, with the tangent there (a→b), or null. */
    const tmp = [0, 0, 0, 0];
    const edgesAt = (x: number, y: number, r: number) => {
      const out: { e: GraphEdge; d: number; tx: number; ty: number }[] = [];
      graph.forEachNear(x, y, r, (e: GraphEdge, s: number, d: number) => {
        graph.point({ edge: e, dir: 1 }, s, 0, tmp);
        out.push({ e, d, tx: tmp[2], ty: tmp[3] });
      });
      return out;
    };
    const random = Math.random;
    Math.random = seeded(47);
    let walks = 0, drives = 0, found = 0;
    try {
      const roads = (graph.edges as GraphEdge[]).filter((e) => !e.elevated && g.boundary.contains(e.line.pts[0], e.line.pts[1]));
      const pick = () => {
        for (;;) {
          const e = roads[Math.floor(Math.random() * roads.length)];
          graph.point({ edge: e, dir: 1 }, Math.random() * e.line.length, 0, tmp);
          if (g.boundary.contains(tmp[0], tmp[1])) return [tmp[0], tmp[1]];
        }
      };
      const car = (e: GraphEdge) => traffic.canDrive(VehicleType.Car, e);
      for (let k = 0; k < 60; k++) {
        const driving = k % 2 === 1;
        const [fx, fy] = pick(), [tx, ty] = pick();
        const route: number[] | null = router.route(fx, fy, tx, ty, driving ? car : undefined);
        if (driving) drives++; else walks++;
        if (!route) {
          // Driving, a pick on a lane cars can't use has no road near enough: only then is no route all right.
          if (!driving) bad.push(`走路 ${fmt(fx, fy)} → ${fmt(tx, ty)} 找不到路`);
          continue;
        }
        found++;
        let length = 0, off = 0, wrong = 0, closed = 0;
        for (let i = 0; i + 3 < route.length; i += 2) {
          const ax = route[i], ay = route[i + 1], bx = route[i + 2], by = route[i + 3], L = Math.hypot(bx - ax, by - ay);
          length += L;
          if (L < 0.5) continue;
          const mx = (ax + bx) / 2, my = (ay + by) / 2, ux = (bx - ax) / L, uy = (by - ay) / L;
          const near = edgesAt(mx, my, 1.5);
          if (!near.length) { off++; continue; }
          if (!driving) continue;
          // On a road it can drive, and along a one-way road the right way.
          const along = near.filter((n) => Math.abs(n.tx * ux + n.ty * uy) > 0.9);
          if (!along.some((n) => car(n.e))) closed++;
          else if (!along.some((n) => car(n.e) && (!n.e.oneway || (n.tx * ux + n.ty * uy) * n.e.oneway > 0))) wrong++;
        }
        // (Driving, from where the route really starts and ends: a pick on a lane cars can't use is taken to the nearest road
        // they can, and the straight line from the pick said nothing about that: (-498,-181) on a 4 m lane to one-way 景德路, B129.)
        const crow = driving ? Math.hypot(route[route.length - 2] - route[0], route[route.length - 1] - route[1]) : Math.hypot(tx - fx, ty - fy);
        const what = `${driving ? '开车' : '走路'} ${fmt(fx, fy)} → ${fmt(tx, ty)}`;
        if (off) bad.push(`${what}：${off} 段不在路上`);
        if (wrong) bad.push(`${what}：${wrong} 段逆行单行道`);
        if (closed) bad.push(`${what}：${closed} 段走了汽车开不进去的路`);
        // (Driving to a point on one carriageway of a divided road, the way round to that side once it has come alongside on
        // the other isn't a detour: counted only as far as it first comes within 25 m of the point. B129: 景德路's westbound
        // half, reached along the eastbound one, round by 养育巷 and 中街路 and back.)
        let upTo = length;
        if (driving) {
          let acc = 0;
          for (let i = 0; i + 3 < route.length; i += 2) {
            if (Math.hypot(route[i] - tx, route[i + 1] - ty) < 25) { upTo = acc; break; }
            acc += Math.hypot(route[i + 2] - route[i], route[i + 3] - route[i + 1]);
          }
        }
        if (crow > 50 && upTo > crow * (driving ? 4 : 2.5)) bad.push(`${what}：绕了 ${(upTo / crow).toFixed(1)} 倍`);
        // Driving, to a lane it can't take: as far as the nearest road it can.
        // On foot, from one path apart (along the moat) to another: as far as the nearest street.
        let reach = 2;
        const nearest = (ok: (e: GraphEdge) => boolean) => { let d = Infinity; graph.forEachNear(tx, ty, 80, (e: GraphEdge, _s: number, dist: number) => { if (ok(e) && !e.elevated) d = Math.min(d, dist); }); return d + 2; };
        if (driving) reach = nearest(car);
        else {
          // (Which piece the route ran in: that of the road at its start.)
          let p0 = -1, pt = -1, d0 = Infinity, dt = Infinity;
          graph.forEachNear(route[0], route[1], 3, (e: GraphEdge, _s: number, d: number) => { if (d < d0 && !e.elevated) { d0 = d; p0 = router.piece[e.id]; } });
          graph.forEachNear(tx, ty, 3, (e: GraphEdge, _s: number, d: number) => { if (d < dt && !e.elevated) { dt = d; pt = router.piece[e.id]; } });
          if (p0 !== pt) reach = nearest((e) => router.piece[e.id] === p0);
        }
        if (Math.hypot(route[route.length - 2] - tx, route[route.length - 1] - ty) > reach) bad.push(`${what}：没走到目的地`);
      }
      // To the station's square and back: by the ferry, between its landings.
      const st = g.station, ferry = g.ferry;
      if (st && ferry) {
        const [sx, sy] = st.frame.at(30, 30);
        const save = minimap.target;
        for (const [ax, ay, bx, by, what] of [[-12, 77, sx, sy, '去南广场'], [sx, sy, -12, 77, '从南广场回来']] as [number, number, number, number, string][]) {
          minimap.target = { x: bx, y: by };
          g.planRoute(ax, ay);
          const r: number[] = minimap.route;
          const passes = (p: { x: number; y: number }) => r.some((_, i) => i % 2 === 0 && Math.hypot(r[i] - p.x, r[i + 1] - p.y) < 3);
          if (!r.length || !passes(ferry.gates[0]) || !passes(ferry.gates[1])) bad.push(`${what}的路线不经过两个码头（${r.length / 2} 点）`);
        }
        minimap.target = save;
        minimap.route = [];
      }
      // Speeding, the radar pulls out; slowing down, it comes back in.
      const r0 = minimap.radius;
      for (let i = 0; i < 300; i++) minimap.draw(0, 0, 0, 0, 22, 1 / 60);
      const fast = minimap.radius;
      for (let i = 0; i < 900; i++) minimap.draw(0, 0, 0, 0, 0, 1 / 60);
      const slow = minimap.radius;
      if (fast < 420 || slow > 240) bad.push(`小地图拉远 ${Math.round(fast)} m、收回 ${Math.round(slow)} m（要 ≥ 420、≤ 240）`);
      minimap.radius = r0;
      // The big map: a click on a hospital's icon makes it the waypoint, a click on the waypoint takes it off.
      const hospital = minimap.icons.find((i: { kind: string }) => i.kind === 'hospital');
      bigMap.open(hospital.x + 40, hospital.y + 20, 0);
      const [hx, hy] = bigMap.toScreen(hospital.x, hospital.y);
      bigMap.click(hx + 3, hy - 2);
      const picked = minimap.target && Math.hypot(minimap.target.x - hospital.x, minimap.target.y - hospital.y) < 0.01;
      bigMap.click(hx, hy - 10);
      if (!picked || minimap.target) bad.push(`大地图点医院图标${picked ? '' : '没选中'}${minimap.target ? '，再点没取消' : ''}`);
      bigMap.close();
      minimap.target = null;
      minimap.route = [];
    } finally {
      Math.random = random;
    }
    return { value: bad.length, detail: [`图标 ${minimap.icons.length} 个；随机路线走路 ${walks}、开车 ${drives}，找到 ${found}`, ...bad.slice(0, 12)] };
  });

  await check('ride-skip', async () => {
    const player = g.player, traffic = g.traffic, cam: THREE.PerspectiveCamera = g.camera, ragdolls = g.ragdolls;
    const DT = 1 / 60;
    const bad: string[] = [];
    const info: string[] = [];
    // Across the front seats from the passenger's door (ISSUES P49): over the middle, bent under the roof.
    {
      const model = CARS.findIndex((c) => c.id === 'sedan');
      const move = carIn(Math.max(0, model), -1, standing(-1.4, 0.3, Math.PI / 2), 1);
      const out = { mocap: null } as unknown as Parameters<typeof move.pose>[1], root = new THREE.Vector3(), at = { door: 0, tip: 0 };
      let lowest = Infinity, highest = -Infinity, across = 0;
      for (let t = move.duration - 1.4; t <= move.duration; t += 0.05) {
        move.pose(t, out, root, at);
        const hipY = ((out as { mocap: { hip: THREE.Vector3 } }).mocap.hip.y + BODY.hipY);
        const hipX = root.x + (out as { mocap: { hip: THREE.Vector3 } }).mocap.hip.x;
        highest = Math.max(highest, hipY);
        lowest = Math.min(lowest, hipX);
        across = Math.max(across, hipX);
      }
      info.push(`副驾驶爬过去：髋最高 ${highest.toFixed(2)} m，从 ${lowest.toFixed(2)} 到 ${across.toFixed(2)} m`);
      if (lowest > -0.2 || across < 0.2) bad.push('副驾驶爬过去没从右边座位挪到左边');
      // (Up no more than 0.1 m off the seat: sat up straight the head is already close under a saloon's roof.)
      const seatY = carLayout(Math.max(0, model)).seat.y;
      if (highest > seatY + 0.1) bad.push(`副驾驶爬过去髋抬到座位上 ${(highest - seatY).toFixed(2)} m，头会顶穿车顶`);
    }
    // A bus: walked up to, on by the front door to a seat, on to the next stop, off; another taken.
    const random = Math.random;
    Math.random = seeded(49);
    try {
      const sx = world.spawn.x, sy = world.spawn.y;
      player.teleport(sx, sy);
      traffic.reset();
      cam.position.set(sx, 40, -sy + 40);
      cam.lookAt(sx, 0, -sy);
      cam.updateMatrixWorld();
      const who = () => ({ x: player.position.x, y: -player.position.z, z: player.position.y, speed: 0, vehicle: null, riding: g.riding });
      for (let k = 0; k < 240; k++) traffic.update(DT, cam, who());
      const spot = (a: { x: number; y: number; heading: number }) => { const fx = Math.sin(a.heading), fy = -Math.cos(a.heading); return [a.x + fx * BUS.frontDoor + fy * (BUS.hw + 1.2), a.y + fy * BUS.frontDoor - fx * (BUS.hw + 1.2)]; };
      const standable = (a: { x: number; y: number; z: number; heading: number }) => { const [x, y] = spot(a); return player.roomAt(x, y, a.z) && Math.abs(terrain.heightAt(x, y, a.z) - a.z) < 0.3 && !terrain.isOpenWater(x, y, a.z); };
      const buses = () => (traffic.agents as { id: number; type: number; x: number; y: number; z: number; heading: number; speed: number; dwell: number; passengers: { player?: boolean }[] }[]).filter((a) => a.type === VehicleType.Bus);
      const tick = () => {
        traffic.update(DT, cam, who());
        if (g.boarding) g.stepBoarding(DT);
        ragdolls.update(DT, g.ragWorld, g.ragNear);
      };
      const until = (n: number, done: () => boolean) => { for (let i = 0; i < n; i++) { tick(); if (done()) return true; } return false; };
      /** A bus held where it stands, the player put by its front door. */
      const pick = (skip = 0) => {
        // (Not one at the end of its run, about to drive off out of town: no stop ahead to skip to. Which bus is
        // nearest goes with where the camera was, and so with the camera's own moves: ISSUES P58.)
        const a = buses().filter((b) => standable(b) && !(b as unknown as { ending?: boolean }).ending)[skip] ?? null;
        if (!a) return null;
        traffic.holdBus(a.id, 30);
        until(600, () => Math.abs(a.speed) < 0.05);
        const [x, y] = spot(a);
        player.recover();
        player.teleport(x, y, a.heading - Math.PI / 2, a.z);
        return a;
      };
      const a = pick();
      if (!a) bad.push(`出生点附近 ${buses().length} 辆公交，车门外都站不住`);
      else {
        info.push(`公交 ${a.id}，门外 ${fmt(spot(a)[0], spot(a)[1])}`);
        if (!g.startBus(a.id, false)) bad.push('上公交没开始');
        until(1200, () => !g.boarding);
        const me = a.passengers.find((p) => p.player);
        if (g.boarding || g.riding !== a.id || !me) bad.push(`没坐上公交（${g.boarding ? '还在上车' : `riding ${g.riding}`}）`);
        else {
          // On to the next stop: there, stopped at it with its doors about to open.
          const got = traffic.skipToStop(a.id);
          const stops: number[] = world.busStops ?? [];
          let near = Infinity;
          for (let i = 0; i + 1 < stops.length; i += BUS_STOP_STRIDE) near = Math.min(near, Math.hypot(stops[i] - a.x, stops[i + 1] - a.y));
          if (!got) bad.push('跳不到下一站');
          else {
            info.push(`跳到 ${got.stop}，${Math.round(got.distance)} m，离站牌 ${near.toFixed(1)} m`);
            if (near > 12 || a.dwell <= 0) bad.push(`跳站后车不在站上（离站牌 ${near.toFixed(1)} m，停站 ${a.dwell.toFixed(1)} s）`);
            if (!a.passengers.some((p) => p.player)) bad.push('跳站后主角不在车上');
          }
          // (Riding, the player goes along with the bus: main.ts puts them at their seat each frame.)
          player.teleport(a.x, a.y, a.heading, a.z);
          // Off: the doors open, up out of the seat, down the step onto the road beside it.
          until(400, () => traffic.busDoors(a.id) >= 0.8);
          g.leaveBus();
          until(900, () => !g.boarding);
          const px = player.position.x, py = -player.position.z;
          const fx = Math.sin(a.heading), fy = -Math.cos(a.heading), side = (px - a.x) * fy + (py - a.y) * -fx;
          const ground = terrain.heightAt(px, py, player.position.y);
          if (g.boarding || g.riding) bad.push('没下得了车');
          else if (side < BUS.hw + 0.1) bad.push(`下车后人在车身里（离车中线 ${side.toFixed(2)} m）`);
          else if (Math.abs(player.position.y - ground) > 0.05) bad.push(`下车后脚不贴地（差 ${(player.position.y - ground).toFixed(2)} m）`);
          if (a.passengers.some((p) => p.player)) bad.push('下车后主角还在乘客里');
        }
      }
      // Taking one: up the step, the driver hauled out of the door, at the wheel.
      const b = pick(1) ?? pick(0);
      if (b) {
        const rags = ragdolls.count;
        if (!g.startBus(b.id, true)) bad.push('抢公交没开始');
        until(1200, () => !g.boarding);
        if (g.driver?.vehicle.type !== VehicleType.Bus) bad.push('抢公交没坐到方向盘后面');
        else if (traffic.agents.some((o: { id: number }) => o.id === b.id)) bad.push('抢到的公交还在车流里');
        if (ragdolls.count <= rags) bad.push('司机没被拽下车');
        else info.push(`抢公交 ${b.id}：司机拽下车，坐上方向盘`);
        if (g.driver) g.exit(undefined, true);
      }
      // The ferry: straight across, alongside the other landing.
      const ferry = g.ferry;
      if (ferry) {
        const i = ferry.boats.findIndex((x: { docked: boolean }) => x.docked);
        ferry.board(i);
        const eye = cam.position;
        for (let k = 0; k < 6000 && ferry.boats[i].docked; k++) ferry.update(DT, eye);
        const to = ferry.ride()?.to;
        // (The other boat lying at the landing it goes to: not till that one has gone.)
        for (let k = 0; k < 3600 && !ferry.canSkip() && !ferry.boats[i].docked; k++) ferry.update(DT, eye);
        if (!ferry.canSkip()) info.push('渡船：一直没能跳（对岸有船或已经到了）');
        else if (!ferry.skip()) bad.push('渡船跳不过去');
        else {
          ferry.update(DT, eye);
          const r = ferry.ride();
          if (!r?.docked || r.at !== to) bad.push(`渡船跳过去没靠上${to}（${r?.docked ? r.at : '还在开'}）`);
          else info.push(`渡船：直接到${to}`);
        }
        ferry.alight();
      }
      // A taxi: to the waypoint, the fare by the way it drives.
      for (let k = 0; k < 240 && !(traffic.agents as { type: number; model: number; driver: unknown }[]).some((o) => o.type === VehicleType.Car && CARS[o.model]?.extra === 'taxi' && o.driver); k++) tick();
      const taxi = (traffic.agents as { id: number; type: number; model: number; driver: unknown; x: number; y: number; z: number }[]).find((o) => o.type === VehicleType.Car && CARS[o.model]?.extra === 'taxi' && o.driver);
      if (!taxi) info.push('附近没有出租车，没试打车');
      else {
        player.recover();
        player.teleport(taxi.x + 3, taxi.y, 0, taxi.z);
        // A street cars drive, a kilometre or so off, that a car can get to from here (not a one-way coming in
        // from the map's edge, 人民路南 #13: which street came first went with where the taxi was, 丙4 P62).
        let tx = taxi.x, ty = taxi.y;
        const drive = (e: GraphEdge) => traffic.canDrive(VehicleType.Car, e);
        for (const e of graph.edges as GraphEdge[]) {
          if (!drive(e) || e.line.length < 40) continue;
          const m = Math.floor(e.line.pts.length / 4) * 2, ex = e.line.pts[m], ey = e.line.pts[m + 1], d = Math.hypot(ex - taxi.x, ey - taxi.y);
          if (d > 900 && d < 1400 && g.boundary.contains(ex, ey) && (g.router.route(taxi.x + 3, taxi.y, ex, ey, drive)?.length ?? 0) >= 4) { tx = ex; ty = ey; break; }
        }
        const save = g.minimap.target;
        g.minimap.target = { x: tx, y: ty };
        const toast = document.getElementById('toast')!;
        toast.textContent = '';
        g.hailTaxi(taxi.id);
        await new Promise((r) => setTimeout(r, 900));
        const d = Math.hypot(player.position.x - tx, -player.position.z - ty);
        info.push(`打车：${toast.textContent}，下车离目的地 ${Math.round(d)} m`);
        if (!/元/.test(toast.textContent ?? '')) bad.push(`打车没到（${toast.textContent}）`);
        else if (d > 80) bad.push(`打车下车离目的地 ${Math.round(d)} m`);
        g.minimap.target = save;
      }
    } finally {
      Math.random = random;
      traffic.reset();
      player.recover();
      atSpawn();
    }
    return { value: bad.length, detail: [...info, ...bad] };
  });

  await check('hud-keys', () => {
    const hud = g.hud, pause = g.pause, view = g.view, player = g.player, f = g.fences;
    const bad: string[] = [];
    // The prompt's keys on key caps.
    const caps = (t: string) => { hud.setPrompt(t); return [...document.querySelectorAll('#prompt kbd')].map((k) => k.textContent).join(','); };
    for (const [t, want] of [['按 F 上车', 'F'], ['按 空格 翻过去', '空格'], ['车翻了：按住 A / D 晃回来 · 按 F 爬出来', 'A,D,F'], ['乘坐 2 路 · 下一站：察院场　按 F 下车 · G 抢方向盘', 'F,G'], ['南广场只能坐摆渡船回古城', '']] as [string, string][]) {
      if (caps(t) !== want) bad.push(`提示「${t}」的键帽是 ${caps(t) || '无'}，应为 ${want || '无'}`);
    }
    hud.setPrompt('');
    // H: hidden till asked for, then the groups for what the player is doing, following along.
    const helpEl = document.getElementById('help')!;
    const titles = () => [...helpEl.querySelectorAll('section > b')].map((b) => b.textContent).join(',');
    if (hud.helpShown) bad.push('一开始操作说明就开着');
    hud.toggleHelp('drive');
    if (!titles().includes('开车') || titles().includes('走路')) bad.push(`开车时 H 弹出的是 ${titles()}`);
    hud.setHelpMode('swim');
    if (!titles().includes('游泳') || titles().includes('开车')) bad.push(`游泳时 H 弹出的是 ${titles()}`);
    hud.setHelpMode('metro');
    const metroKeys = [...helpEl.querySelectorAll('kbd')].map((k) => k.textContent);
    if (!titles().includes('地铁') || titles().includes('走路') || metroKeys.includes('T') ||
        !['M', 'V', 'C', 'W'].every((key) => metroKeys.includes(key))) bad.push(`地铁里 H 弹出的是 ${titles()}，按键 ${metroKeys}`);
    hud.toggleHelp('foot');
    if (hud.helpShown) bad.push('再按 H 没收起来');
    // The pause menu: up, the same Esc doesn't shut it, settings take and are kept.
    pause.open();
    if (!pause.isOpen || pause.root.hidden) bad.push('暂停菜单没打开');
    pause.key();
    if (!pause.isOpen) bad.push('打开暂停的同一下 Esc 把它又关了');
    const keys = pause.root.querySelectorAll('.pause-keys kbd').length;
    if (keys < 40) bad.push(`暂停菜单的操作说明只有 ${keys} 个键帽`);
    const was = { sensitivity: Math.round(view.sensitivity * 100), invertY: view.invertY };
    view.configure({ sensitivity: 150, invertY: false });
    // (Driving, the mouse tilts the look round on top of the chase; on foot, the camera's own pitch: whichever this camera is in after the checks before.)
    const tilt = () => (view.mode === 'vehicle' ? view.userPitch : view.pitch);
    const saved = { pitch: view.pitch, userPitch: view.userPitch };
    const p0 = tilt();
    view.rotate(0, 20);
    const up = tilt() - p0;
    view.configure({ invertY: true });
    const p1 = tilt();
    view.rotate(0, 20);
    if (Math.abs(view.sensitivity - 1.5) > 1e-6) bad.push(`灵敏度设 150% 后是 ${view.sensitivity}`);
    if (Math.sign(tilt() - p1) !== -Math.sign(up) || !up) bad.push('鼠标上下反过来没反');
    Object.assign(view, saved);
    view.configure(was);
    // The vehicles' steering (P59): set from the settings pane's slider and kept; back as it was after.
    const steer0 = steering.value;
    pause.show('settings');
    const slider = (pause.root as HTMLElement).querySelector('input[name="steering"]') as HTMLInputElement | null;
    if (!slider) bad.push('设置里没有载具转向灵敏度');
    else {
      slider.value = '130';
      slider.dispatchEvent(new Event('input'));
      let kept = 0;
      try { kept = Number(JSON.parse(localStorage.getItem('suzhou-gta.steering') ?? '{}').value); } catch { /* none */ }
      if (Math.abs(steering.value - 1.3) > 1e-6 || kept !== 130) bad.push(`转向灵敏度设 130% 后是 ${steering.value}、存的是 ${kept}`);
    }
    setSteering(steer0 * 100);
    pause.show('help');
    pause.close();
    if (pause.isOpen || !pause.root.hidden) bad.push('暂停菜单关不掉');
    // Facing a railing or a flower box, near enough to climb it: the space key hint; turned away, or on open ground, none.
    let shown = 0, tried = 0, wrong = 0;
    const n = f.z.length, stride = Math.max(1, Math.floor(n / 40));
    for (let i = 0; i < n && tried < 40; i += stride) {
      if (f.state[i] !== 0) continue;
      const ax = f.seg[i * 4], ay = f.seg[i * 4 + 1], bx = f.seg[i * 4 + 2], by = f.seg[i * 4 + 3];
      const len = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / len, uy = (by - ay) / len;
      const cx = ax + ux * len / 2, cy = ay + uy * len / 2;
      const side = [1, -1].find((k) => player.roomAt(cx - uy * 1.6 * k, cy + ux * 1.6 * k, f.z[i]) && !terrain.isOpenWater(cx - uy * 1.6 * k, cy + ux * 1.6 * k, f.z[i]));
      if (!side) continue;
      const nx = -uy * side, ny = ux * side, heading = Math.atan2(-nx, ny);
      player.recover();
      player.teleport(cx + nx * 0.7, cy + ny * 0.7, heading, f.z[i]);
      tried++;
      if (player.vaultAhead()) shown++;
      player.teleport(cx + nx * 0.7, cy + ny * 0.7, heading + Math.PI, f.z[i]);
      if (player.vaultAhead() && [1.1, 1.4, 1.7].every((d) => player.roomAt(cx + nx * d, cy + ny * d, f.z[i]))) wrong++;
    }
    if (shown < tried * 0.8 || tried < 20) bad.push(`对着栏杆花箱提示翻过去的只有 ${shown} / ${tried} 处`);
    const sx = world.spawn.x, sy = world.spawn.y, z0 = terrain.heightAt(sx, sy, 0);
    let open = 0;
    for (let k = 0; k < 16; k++) {
      const h = (k * Math.PI) / 8;
      if (![0.5, 1, 1.5, 2].every((d) => player.roomAt(sx + Math.sin(h) * d, sy - Math.cos(h) * d, z0))) continue;
      player.teleport(sx, sy, h, z0);
      if (player.vaultAhead()) wrong++;
      open++;
    }
    if (wrong) bad.push(`没东西可翻也提示翻过去 ${wrong} 次`);
    // Swimming near a ladder, near river steps: pointed out.
    const lad = (g.ladders ?? [])[0], step = (g.riverSteps ?? [])[0];
    if (lad && !g.swimPrompt(lad.x + lad.nx * 3, lad.y + lad.ny * 3).includes('爬梯')) bad.push(`爬梯 ${fmt(lad.x, lad.y)} 边上游泳没提示`);
    if (step && !g.swimPrompt(step.x, step.y).includes('河埠头')) bad.push(`河埠头 ${fmt(step.x, step.y)} 边上游泳没提示`);
    player.recover();
    atSpawn();
    return { value: bad.length, detail: [`栏杆花箱 ${shown}/${tried} 处提示，出生点空地 ${open} 个方向`, ...bad.slice(0, 12)] };
  });

  // B74：摆渡船来回：两条船都靠得上两个码头，走的时候一直在水里、彼此不撞、加减速不超过船的能耐；在平门码头上船，
  // 坐到南广场码头下船，人在南广场的浮码头上。用自己的随机数跑 420 秒，跑完照原样放回。不对的次数。
  await check('ferry-round', () => {
    const ferry = g.ferry, st = g.station;
    if (!ferry || !st) return { value: 1, detail: ['没有摆渡船'] };
    const random = Math.random;
    Math.random = seeded(74);
    const saved = JSON.parse(JSON.stringify(ferry.boats.map((b: Record<string, unknown>) => ({ ...b, aboard: undefined, captain: undefined }))));
    const bad: string[] = [];
    try {
      const arrivals = ferry.boats.map(() => new Set<number>());
      let minGap = Infinity, maxAccel = 0, rode = '';
      const speeds = ferry.boats.map((b: { speed: number }) => b.speed);
      const dt = 0.1;
      let boarded = -1;
      for (let k = 0; k < 4200; k++) {
        g.figures.begin(g.camera.position, k * dt);
        // Aboard the first boat to lie at 平门码头 with time to spare.
        if (boarded < 0 && ferry.riding < 0) {
          const i = ferry.boats.findIndex((b: { docked: boolean; route: number; wait: number }) => b.docked && b.route === 1 && b.wait > 3);
          if (i >= 0) { ferry.board(i); boarded = i; }
        }
        const was = ferry.boats.map((b: { docked: boolean }) => b.docked);
        ferry.update(dt, g.camera.position);
        ferry.boats.forEach((b: { docked: boolean; route: number; speed: number; x: number; y: number }, i: number) => {
          if (b.docked && !was[i]) arrivals[i].add(b.route);
          // (Not the moment it touches the fenders, coming in at a crawl.)
          if (b.docked === was[i]) maxAccel = Math.max(maxAccel, Math.abs(b.speed - speeds[i]) / dt);
          speeds[i] = b.speed;
          if (!b.docked && !terrain.inWater(b.x, b.y)) bad.push(`船 ${i} 开上了岸 ${fmt(b.x, b.y)}`);
        });
        const [a, b] = ferry.boats;
        minGap = Math.min(minGap, Math.hypot(a.x - b.x, a.y - b.y));
        // Off once it lies at 南广场码头.
        if (boarded >= 0 && ferry.riding === boarded && ferry.boats[boarded].docked && ferry.boats[boarded].route === 0 && !rode) {
          const off = ferry.alight();
          rode = off ? (st.contains(off.x, off.y) && Math.abs(terrain.heightAt(off.x, off.y, -1) + 1.15) < 0.05 ? 'ok' : `下船的地方不对 ${fmt(off.x, off.y)}`) : '下不了船';
        }
      }
      arrivals.forEach((set: Set<number>, i: number) => { if (set.size < 2) bad.push(`船 ${i} 只靠了 ${set.size} 个码头`); });
      if (minGap < 8) bad.push(`两条船相距只有 ${minGap.toFixed(1)} m`);
      if (maxAccel > 0.45) bad.push(`加减速 ${maxAccel.toFixed(2)} m/s²，太猛`);
      if (rode !== 'ok') bad.push(rode || '在平门码头上了船，没到南广场码头');
      return { value: bad.length, detail: [`420 秒：两船相距最近 ${minGap.toFixed(1)} m，加减速最大 ${maxAccel.toFixed(2)} m/s²，平门上船到南广场下船 ${rode === 'ok' ? '对' : '不对'}`, ...bad.slice(0, 8)] };
    } finally {
      Math.random = random;
      ferry.riding = -1;
      ferry.boats.forEach((b: Record<string, unknown>, i: number) => Object.assign(b, { ...saved[i], aboard: b.aboard, captain: b.captain }));
    }
  });

  // ---------- 第 5 阶段：按导向箭头选车道（ISSUES R49） ----------

  // Run last of the traffic checks, as it leaves traffic and the fleet changed for whatever follows.
  // At the signalled crossroads with the most lanes coming in, traffic stepped by hand: each car or bus
  // that reaches the start of the curve through the junction from an approach with arrows is looked at
  // once, where it actually is across the road, against the arrows of the lane it is in. Counts those
  // in a lane whose arrows don't go its way, and approaches where some way on has no lane.
  if (!only || only.includes('lane-turns')) {
    await check('lane-turns', () => {
      const random = Math.random;
      const turns = g.turns;
      const bad: string[] = [];
      let seen = 0, noLane = 0, painted = 0;
      const tmp = [0, 0, 0, 0];
      // Every way on has a lane with its arrow.
      const ixs: { i: number; lanes: number }[] = [];
      signals.intersections.forEach((ix: { approaches: { leg: { edge: GraphEdge; dir: 1 | -1 } }[] }, i: number) => {
        let lanes = 0;
        for (const ap of ix.approaches) {
          const t = turns.approach(ap.leg);
          if (!t.painted) continue;
          painted++;
          lanes += t.offsets.length;
          let present = 0;
          for (const r of turns.routes(ap.leg)) present |= r.move;
          let covered = 0;
          for (const m of t.masks) covered |= m;
          if ((present & ~covered) !== 0) { noLane++; bad.push(`没车道的方向 ${fmt(ix.approaches[0] ? signals.intersections[i].x : 0, signals.intersections[i].y)}`); }
        }
        ixs.push({ i, lanes });
      });
      ixs.sort((a, b) => b.lanes - a.lanes || a.i - b.i);
      const camera: THREE.PerspectiveCamera = g.camera;
      try {
        for (let n = 0; n < 6 && n < ixs.length; n++) {
          const ix = signals.intersections[ixs[n].i];
          const inside = new Set<number>(ix.nodes);
          for (const seed of [1, 2]) {
            Math.random = seeded(700 + n * 10 + seed);
            g.player.teleport(ix.x + 40, ix.y + 40);
            g.traffic.reset();
            g.crowd.reset();
            signals.time = 0;
            camera.position.set(ix.x, 30, -ix.y + 30);
            camera.lookAt(ix.x, 0, -ix.y);
            camera.updateMatrixWorld();
            const who = { x: ix.x + 40, y: ix.y + 40, z: 0, speed: 0, vehicle: null };
            const done = new Set<string>();
            let time = 0;
            for (let step = 0; step < 1200; step++) {
              time += DT;
              signals.update(DT);
              g.figures.begin(camera.position, time);
              g.traffic.update(DT, camera, who);
              g.crowd.update(DT, camera, who);
              g.figures.end();
              for (const a of g.traffic.agents) {
                if ((a.type !== VehicleType.Car && a.type !== VehicleType.Bus) || CARS[a.model]?.lane || a.out || Math.abs(a.bias) > 0.4) continue;
                const k = a.legs.findIndex((p: { d1: number; d2: number }) => a.d >= p.d1 - 0.5 && a.d < p.d1 + 0.5);
                if (k < 0) continue;
                const p = a.legs[k];
                const node = graph.endNode(p.leg);
                if (!inside.has(node) || inside.has(p.leg.dir > 0 ? p.leg.edge.a : p.leg.edge.b)) continue;
                const t = turns.approach(p.leg);
                const key = `${a.id}|${p.leg.edge.id}`;
                if (!t.painted || done.has(key)) continue;
                // Where it leaves the junction.
                let j = k + 1;
                while (j < a.legs.length && inside.has(graph.endNode(a.legs[j].leg))) j++;
                if (j >= a.legs.length) continue;
                done.add(key);
                seen++;
                const move = turns.moveOf(p.leg, a.legs[j].leg).move;
                // Across the road from the leg's centre line, right of travel.
                const L = p.leg.edge.line.length;
                graph.point(p.leg, L - graph.cut(node, L), 0, tmp);
                const lat = (a.x - tmp[0]) * tmp[3] - (a.y - tmp[1]) * tmp[2];
                let lane = 0;
                t.offsets.forEach((o: number, i: number) => { if (Math.abs(o - lat) < Math.abs(t.offsets[lane] - lat)) lane = i; });
                if (!(t.masks[lane] & move)) bad.push(`${fmt(a.x, a.y)} 第 ${lane + 1}/${t.offsets.length} 道（${t.masks[lane]}）走 ${move}`);
              }
            }
          }
        }
      } finally {
        Math.random = random;
        g.traffic.reset();
      }
      const wrong = bad.length - noLane;
      return { value: bad.length, detail: [`画了箭头的进口道 ${painted} 个；车道最多的 6 个路口各 1200 步 × 种子 1 / 2，到停止线的车 ${seen} 辆，走错道 ${wrong} 辆，没车道的方向 ${noLane} 处`, ...bad.slice(0, 12)] };
    });
  }

  // ---------- 第 6 阶段验收（ROADMAP）：走路、环城开车、按键延迟 ----------

  /** Follows a route: the point `ahead` m past the nearest the mover has come to, and how far along that is. */
  const chase = (line: ReturnType<typeof polyline>, from: number, x: number, y: number, ahead: number, q: number[]) => {
    let s = from;
    sampleAt(line, s, q);
    while (s < line.length && Math.hypot(q[0] - x, q[1] - y) < ahead) { s = Math.min(line.length, s + 0.5); sampleAt(line, s, q); }
    return s;
  };

  // 走路不卡：八对地点之间，照地图的步行路线慢跑过去（3 m/s；顶着东西走不动就往旁边让开再走，像人一样），
  // 12 秒走不出 2 m 算卡住一次（记下地方，往前挪 15 m 接着走），摔倒、掉进水里也算。不对的次数。
  await check('walk-routes', () => {
    const player = g.player, router = g.router, input = g.input;
    const bad: string[] = [];
    const home = { x: player.position.x, y: -player.position.z, z: player.position.y, heading: player.heading };
    const PAIRS: [number, number][] = [[0, 2], [1, 5], [3, 6], [4, 7], [7, 1], [6, 0], [5, 2], [3, 0]];
    const DT = 1 / 60, PACE = 3, q = [0, 0, 0, 0];
    // Nobody about: the people would stand where the checks before left them, frozen (a person runs round them).
    // On foot and fresh: not still reeling from the punches of the checks before (fists).
    // No traffic either, nor what fell out of it: a bus knocked out of traffic at 乐桥北 (Traffic.leave) stood
    // on 人民路 till the end, in the walk's way, whenever the checks before (or the page's first unseeded
    // seconds) happened to leave one there (ISSUES T37). Only the vehicles taken from traffic go (prune).
    g.crowd.reset();
    if (g.driver) { g.driver.speed = g.driver.slip = 0; g.exit(undefined, true); }
    g.traffic.reset();
    for (const d of [...g.loose]) d.release();
    g.loose.length = 0;
    g.fleet.prune(1e7, 1e7, 0);
    const random = Math.random;
    Math.random = seeded(61);
    let metres = 0, seconds = 0;
    for (const [i, j] of PAIRS) {
      const [na, fx, fy] = SPOTS[i], [nb, tx, ty] = SPOTS[j];
      const route: number[] | null = router.route(fx, fy, tx, ty);
      if (!route) { bad.push(`${na} → ${nb} 找不到路`); continue; }
      const line = polyline(route);
      metres += line.length;
      player.recover();
      player.teleport(route[0], route[1], undefined, terrain.heightAt(route[0], route[1], 0));
      player.fall = null;
      player.beaten = 0;
      let s = 0, mark = 0, wait = 0, t = 0;
      while (s < line.length - 1 && t < line.length / PACE * 3 + 30) {
        const x = player.position.x, y = -player.position.z;
        s = chase(line, s, x, y, 2.5, q);
        const d = Math.hypot(q[0] - x, q[1] - y) || 1;
        let dx = (q[0] - x) / d, dy = (q[1] - y) / d;
        // Up against something (a stone ball dead ahead, a bus shelter's back): steps aside, as a person
        // would, further to the left each time, then (that not working) back and further to the right.
        const tried = Math.floor(wait / 1.5);
        if (tried > 0 && wait % 1.5 < (tried <= 3 ? 0.4 * tried : 1.2 + 0.4 * (tried - 3))) { const side = tried <= 3 ? 1 : -1; [dx, dy] = [-dy * side, dx * side]; }
        player.update(DT, input, 0, { x: dx, y: dy, pace: PACE });
        t += DT;
        let trouble = '';
        if (player.fall) { trouble = '摔倒'; player.fall = null; }
        else if (player.swim) trouble = '掉进水里';
        else if (s > mark + 2) { mark = s; wait = 0; }
        else if ((wait += DT) > 12) trouble = '卡住';
        if (!trouble) continue;
        bad.push(`${na} → ${nb} ${trouble} ${fmt(x, y)}（第 ${s.toFixed(0)} / ${line.length.toFixed(0)} m）`);
        s = mark = Math.min(line.length, s + 15);
        wait = 0;
        sampleAt(line, s, q);
        player.recover();
        player.teleport(q[0], q[1], undefined, terrain.heightAt(q[0], q[1], 0));
      }
      seconds += t;
      if (s < line.length - 1) bad.push(`${na} → ${nb} 超时没走到（${s.toFixed(0)} / ${line.length.toFixed(0)} m）`);
    }
    Math.random = random;
    player.recover();
    player.teleport(home.x, home.y, home.heading, home.z);
    return { value: bad.length, detail: [`${PAIRS.length} 条路线共 ${metres.toFixed(0)} m，用时 ${seconds.toFixed(0)} s`, ...bad.slice(0, 16)] };
  });

  // 环城开车：东南西北和四角八个方向上、城界内最靠外的汽车路连成一圈，自动驾驶（只按 W A S D，拐弯顶住了倒一下再走，
  // 像人开车一样）开一圈：翻车、卡住（8 秒开不出 3 m，记下地方，往前挪 25 m 接着开）、掉进水里各算一次。不对的次数。
  await check('ring-drive', () => {
    const player = g.player, fleet = g.fleet, router = g.router, traffic = g.traffic;
    const bad: string[] = [];
    const home = { x: player.position.x, y: -player.position.z, z: player.position.y, heading: player.heading };
    const keys = new Set<string>();
    const input = { isDown: (...c: string[]) => c.some((k) => keys.has(k)), consume: () => false, endFrame: () => {} };
    // On the streets, not down the lanes (百步街 off 十全街 takes backing and filling).
    const car = (e: GraphEdge) => e.k <= RoadClass.Medium && traffic.canDrive(VehicleType.Car, e);
    const q = [0, 0, 0, 0], DT = 1 / 60;
    // No traffic or people: they would stand where the checks before left them, frozen; nor the vehicles
    // knocked out of traffic or taken from it (T37).
    traffic.reset();
    g.crowd.reset();
    for (const d of [...g.loose]) d.release();
    g.loose.length = 0;
    g.fleet.prune(1e7, 1e7, 0);
    const random = Math.random;
    Math.random = seeded(62);
    // The outermost point each way of the car roads that can be driven to from the start and back
    // (not the roads over the water reached only by ferry, nor a one-way stub out of town).
    const sx = world.spawn.x, sy = world.spawn.y;
    let first: GraphEdge | null = null;
    graph.forEachNear(sx, sy, 200, (e: GraphEdge) => { if (!first && car(e) && !e.elevated) first = e; });
    /** The nodes reachable from the start's, driving the right way (`back`: the nodes it can be reached from). */
    const reach = (back: boolean) => {
      const seen = new Uint8Array(graph.nodes.length), stack = [first!.a];
      seen[first!.a] = 1;
      while (stack.length) {
        const i = stack.pop()!;
        for (const id of graph.nodes[i].edges) {
          const e: GraphEdge = graph.edges[id], j = e.a === i ? e.b : e.a;
          if (seen[j] || !car(e) || e.elevated) continue;
          if (e.oneway && (e.oneway === 1) === (e.a === i) === back) continue;
          seen[j] = 1;
          stack.push(j);
        }
      }
      return seen;
    };
    const there = reach(false), from = reach(true);
    const far = [...Array(8).keys()].map(() => ({ x: 0, y: 0, p: -Infinity }));
    for (const e of graph.edges as GraphEdge[]) {
      // (On a two-way road: on a one-way carriageway the way round might come to it from the wrong end and turn back.)
      if (!car(e) || e.elevated || e.oneway || !there[e.a] || !there[e.b] || !from[e.a] || !from[e.b]) continue;
      for (let s = 0; s <= e.line.length; s += 10) {
        sampleAt(e.line, s, q);
        if (!g.boundary.contains(q[0], q[1])) continue;
        far.forEach((f, k) => {
          const p = q[0] * Math.cos((k * Math.PI) / 4) + q[1] * Math.sin((k * Math.PI) / 4);
          if (p > f.p) Object.assign(f, { x: q[0], y: q[1], p });
        });
      }
    }
    const pts: number[] = [];
    for (let k = 0; k < 8; k++) {
      const a = far[k], b = far[(k + 1) % 8];
      const leg: number[] | null = router.route(a.x, a.y, b.x, b.y, (e: GraphEdge) => car(e) && !!there[e.a] && !!there[e.b] && !!from[e.a] && !!from[e.b]);
      if (!leg) { bad.push(`${fmt(a.x, a.y)} → ${fmt(b.x, b.y)} 开车找不到路`); continue; }
      pts.push(...(pts.length ? leg.slice(2) : leg));
    }
    // Every 2 m; out and back along the same road (to a waypoint past where the way round turns off) cut out.
    const whole = polyline(pts), dense: number[] = [];
    for (let s = 0; s <= whole.length; s += 2) {
      sampleAt(whole, s, q);
      const x = q[0], y = q[1];
      for (let n = dense.length; n >= 4; n = dense.length) {
        const ux = dense[n - 2] - dense[n - 4], uy = dense[n - 1] - dense[n - 3], vx = x - dense[n - 2], vy = y - dense[n - 1];
        if (ux * vx + uy * vy < -0.5 * Math.hypot(ux, uy) * Math.hypot(vx, vy)) dense.length -= 2;
        else break;
      }
      const n = dense.length;
      if (!n || Math.hypot(x - dense[n - 2], y - dense[n - 1]) > 0.5) dense.push(x, y);
    }
    // On a road with a planted belt between the motor lanes and the cycle lane, down the middle of the
    // motor lanes (the carriageway's centre line runs along the belt).
    const centre = polyline(dense), drive: number[] = [];
    for (let s = 0; s <= centre.length; s += 2) {
      sampleAt(centre, s, q);
      let shift = 0;
      graph.forEachNear(q[0], q[1], 1.5, (e: GraphEdge, along: number, d: number) => {
        if (d > 1 || !e.belt || !car(e)) return;
        const t = [0, 0, 0, 0];
        sampleAt(e.line, along, t);
        if ((t[2] * q[2] + t[3] * q[3]) * e.oneway > 0.7) shift = (e.fence + e.belt) / 2;
      });
      // To the left of the way it goes.
      drive.push(q[0] - q[3] * shift, q[1] + q[2] * shift);
    }
    const line = polyline(drive);
    let v: Record<string, any> | null = null, d: Record<string, any> | null = null;
    const out = () => {
      if (g.driver) { g.driver.speed = g.driver.slip = 0; g.exit(undefined, true); }
      for (const o of fleet.standalone) o.transient = true;
      fleet.prune(1e7, 1e7, 0);
      g.wrecks.reset();
      g.flames.reset();
    };
    /** A fresh car at s along the ring, facing along it. */
    const start = (s: number) => {
      out();
      sampleAt(line, s, q);
      player.recover();
      player.teleport(q[0], q[1]);
      v = fleet.spawn(VehicleType.Car, q[0], q[1], Math.atan2(q[2], -q[3]), 3, terrain.heightAt(q[0], q[1], 0), undefined, 0);
      v!.transient = true;
      g.enter(v);
      d = g.driver;
    };
    let s = 0, mark = 0, wait = 0, t = 0, top = 0, pressed = 0, backing = 0, backs = 0;
    start(0);
    while (s < line.length - 2 && t < line.length / 5 + 60) {
      const x = v!.x, y = v!.y, speed = d!.speed;
      const ahead = Math.max(5, Math.abs(speed) * 0.7);
      s = chase(line, s, x, y, ahead, q);
      // Pure pursuit to that point; the wheel by the keys towards the angle it wants.
      const alpha = Math.atan2(Math.sin(Math.atan2(q[0] - x, -(q[1] - y)) - v!.heading), Math.cos(Math.atan2(q[0] - x, -(q[1] - y)) - v!.heading));
      const want = Math.atan((2 * d!.handling.wheelbase * Math.sin(alpha)) / ahead);
      // As fast as the bend in the next 35 m lets it.
      sampleAt(line, s, q);
      const tx = q[2], ty = q[3];
      let bend = 0;
      for (let k = 5; k <= 35; k += 5) { sampleAt(line, Math.min(line.length, s + k), q); bend = Math.max(bend, Math.acos(Math.max(-1, Math.min(1, tx * q[2] + ty * q[3])))); }
      const pace = bend > 1.2 ? 4 : bend > 0.7 ? 6.5 : bend > 0.35 ? 9 : 13;
      keys.clear();
      // Nosed into a corner: back off a little on the other lock, as a driver would, and go again.
      if (backing > 0) {
        backing -= DT;
        keys.add('KeyS').add(want > 0 ? 'KeyD' : 'KeyA');
      } else {
        if (want > d!.steer + 0.02) keys.add('KeyA');
        else if (want < d!.steer - 0.02) keys.add('KeyD');
        if (speed < pace - 0.5) keys.add('KeyW');
        else if (speed > pace + 1.5) keys.add('KeyS');
        pressed = keys.has('KeyW') && Math.abs(speed) < 0.3 ? pressed + DT : 0;
        if (pressed > 1.5) { backing = 1.5; pressed = 0; backs++; }
      }
      d!.update(DT, input);
      t += DT;
      top = Math.max(top, speed);
      let trouble = '';
      if (v!.overturned || d!.tumble) trouble = '翻车';
      else if (terrain.isOpenWater(v!.x, v!.y, v!.z)) trouble = '开进水里';
      else if (s > mark + 3) { mark = s; wait = 0; }
      else if ((wait += DT) > 8) trouble = '卡住';
      if (!trouble) continue;
      bad.push(`${trouble} ${fmt(x, y)}（第 ${s.toFixed(0)} / ${line.length.toFixed(0)} m）`);
      s = mark = Math.min(line.length - 2, s + 25);
      wait = 0;
      start(s);
    }
    keys.clear();
    if (s < line.length - 2) bad.push(`超时没开完（${s.toFixed(0)} / ${line.length.toFixed(0)} m）`);
    Math.random = random;
    out();
    player.recover();
    player.teleport(home.x, home.y, home.heading, home.z);
    return { value: bad.length, detail: [`一圈 ${line.length.toFixed(0)} m，用时 ${t.toFixed(0)} s（平均 ${(line.length / 1000 / (t / 3600)).toFixed(0)} km/h，最快 ${(top * 3.6).toFixed(0)}），顶住倒车 ${backs} 次；八个点 ${far.map((f) => fmt(f.x, f.y)).join(' ')}`, ...bad.slice(0, 16)] };
  });

  // 按键延迟：真的按下键（window 上的 keydown，和玩家按键走同一条路），数要几帧画面才开始动（走路往前挪 1 cm、
  // 起跳离地 1 cm、车开出 1 cm、方向盘打过 1°），加上画出来那一帧，按 60 帧算，不能超过 100 ms。超的次数。
  await check('key-latency', () => {
    const player = g.player, fleet = g.fleet, input = g.input;
    const bad: string[] = [], got: string[] = [];
    const home = { x: player.position.x, y: -player.position.z, z: player.position.y, heading: player.heading };
    const FRAME = 1000 / 60, LIMIT = 100;
    const key = (type: 'keydown' | 'keyup', code: string) => window.dispatchEvent(new KeyboardEvent(type, { code }));
    /** Frames from the key going down till `moved` says it shows, the key let go after. */
    const frames = (what: string, code: string, step: () => void, moved: () => boolean) => {
      input.clear();
      key('keydown', code);
      if (!input.isDown(code)) bad.push(`${what}：按键没进到游戏`);
      let n = 0, shown = false;
      while (n < 30 && !(shown = moved())) { step(); input.endFrame(); n++; }
      key('keyup', code);
      for (let k = 0; k < 30; k++) { step(); input.endFrame(); }
      const ms = (n + 1) * FRAME;
      got.push(`${what} ${ms.toFixed(0)} ms`);
      if (!shown || ms > LIMIT) bad.push(`${what}：${n >= 30 ? '半秒还没动' : `${ms.toFixed(0)} ms`}`);
    };
    const sx = world.spawn.x, sy = world.spawn.y, z0 = terrain.heightAt(sx, sy, 0);
    // Facing open ground, as the camera does when the game starts.
    const open = [...Array(16).keys()].map((k) => (k * Math.PI) / 8).find((h) => [1, 2, 3, 4, 5, 6].every((d) => player.roomAt(sx + Math.sin(h) * d, sy - Math.cos(h) * d, z0))) ?? 0;
    const foot = () => player.update(1 / 60, input, open + Math.PI);
    const settle = () => { player.recover(); player.teleport(sx, sy, open, z0); for (let k = 0; k < 30; k++) foot(); };
    settle();
    frames('走路 W', 'KeyW', foot, () => Math.hypot(player.position.x - sx, -player.position.z - sy) > 0.01);
    settle();
    frames('跳 空格', 'Space', foot, () => player.position.y - z0 > 0.01 || !!player.act);
    // In a car on a straight bit of road near the start, and on an e-bike.
    const q = [0, 0, 0, 0];
    let road: GraphEdge | null = null;
    graph.forEachNear(sx, sy, 300, (e: GraphEdge) => { if (!road && carEdge(e) && e.w >= 7 && e.line.length > 40) road = e; });
    if (!road) bad.push('出生点附近找不到能开车的路');
    else {
      const e: GraphEdge = road;
      sampleAt(e.line, e.line.length / 2, q);
      for (const [name, type] of [['汽车', VehicleType.Car], ['电动车', VehicleType.EBike]] as const) {
        player.teleport(q[0], q[1]);
        const v = fleet.spawn(type, q[0], q[1], Math.atan2(q[2], -q[3]), 0, terrain.heightAt(q[0], q[1], 0), undefined, 0);
        v.transient = true;
        g.enter(v);
        const d = g.driver, step = () => d.update(1 / 60, input);
        for (let k = 0; k < 30; k++) step();
        const x0 = v.x, y0 = v.y;
        frames(`${name} W`, 'KeyW', step, () => Math.hypot(v.x - x0, v.y - y0) > 0.01);
        for (let k = 0; k < 120 && Math.abs(d.speed) > 0.05; k++) { input.clear(); key('keydown', 'KeyS'); step(); key('keyup', 'KeyS'); }
        frames(`${name} A`, 'KeyA', step, () => Math.abs(d.steer) > Math.PI / 180);
        d.speed = d.slip = 0;
        g.exit(undefined, true);
        for (const o of fleet.standalone) o.transient = true;
        fleet.prune(1e7, 1e7, 0);
      }
    }
    input.clear();
    player.recover();
    player.teleport(home.x, home.y, home.heading, home.z);
    return { value: bad.length, detail: [got.join('，'), ...bad] };
  });

  // ---------- 第 8 阶段：昼夜 ----------

  // B80：游戏时钟和昼夜。日出日落照设计稿的苏州时刻；正午太阳在南、高度随季节；光一分钟一分钟变、不跳；
  // 夜里路灯亮、照地，窗户六成亮，十点后店一家家关、便利店不关，后半夜窗户剩一成多；摆渡船 9:00–17:30 开。
  await check('day-night', () => {
    const clock = g.clock, bad: string[] = [], info: string[] = [];
    const hm = (m: number) => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, '0')}`;
    // Sunrise and sunset as the design doc has them, the sun on the horizon then.
    for (const [day, rise, set] of [[172, 290, 1145], [355, 410, 1025], [79, 355, 1085]] as [number, number, number][]) {
      const t = sunTimes(day);
      if (Math.abs(t.rise - rise) > 1 || Math.abs(t.set - set) > 1) bad.push(`第 ${day} 天日出日落 ${hm(t.rise)} / ${hm(t.set)}，设计稿是 ${hm(rise)} / ${hm(set)}`);
      for (const m of [t.rise, t.set]) {
        const e = sunAt(day, m).elevation;
        if (Math.abs(e) > 0.5) bad.push(`第 ${day} 天 ${hm(m)} 太阳高度 ${e.toFixed(1)}°，应在地平线上`);
      }
      const noon = sunAt(day, (t.rise + t.set) / 2);
      if (Math.abs(noon.azimuth - 180) > 3) bad.push(`第 ${day} 天正午太阳方位 ${noon.azimuth.toFixed(0)}°，应在正南`);
      info.push(`第 ${day} 天：日出 ${hm(t.rise)}、日落 ${hm(t.set)}，正午太阳高 ${noon.elevation.toFixed(0)}°`);
    }
    if (sunAt(172, 720).elevation < 75 || sunAt(355, 720).elevation > 40) bad.push(`正午太阳高度夏至 ${sunAt(172, 720).elevation.toFixed(0)}°、冬至 ${sunAt(355, 720).elevation.toFixed(0)}°，应约 82° 和 35°`);
    // Minute by minute through a day: no jumps in the light (the moon taking over from the sun is in the dark, both near nothing).
    const light = new Daylight();
    let prev: { dir: THREE.Vector3; sunI: number; fog: THREE.Color; top: THREE.Color; night: number } | null = null;
    let jumps = 0;
    const where: string[] = [];
    for (let m = 0; m <= 1440; m++) {
      // (Past midnight is the next day: the moon has moved on a day by then, ISSUES B125.)
      const L = light.at(299 + Math.floor(m / 1440), m % 1440);
      const now = { dir: L.direction.clone(), sunI: L.sunI, fog: L.fog.clone(), top: L.top.clone(), night: L.night };
      if (prev) {
        const turn = prev.dir.angleTo(now.dir) * Math.min(prev.sunI, now.sunI);
        const colour = Math.max(Math.abs(prev.fog.r - now.fog.r), Math.abs(prev.fog.g - now.fog.g), Math.abs(prev.top.b - now.top.b));
        // (The sun's thresholds scaled with its strength, 2.7 → 4.2 in B93: the dawn's ramp is as smooth as it was.)
        if (turn > 0.03 || colour > 0.03 || Math.abs(prev.night - now.night) > 0.03 || Math.abs(prev.sunI - now.sunI) > 0.13) {
          jumps++;
          if (where.length < 4) where.push(hm(m));
        }
      }
      prev = now;
    }
    if (jumps) bad.push(`光一分钟里跳变 ${jumps} 次：${where.join(' ')}`);
    // What lights up when.
    // (A copy each: `at` hands back the same object every time.)
    const at = (m: number) => ({ ...light.at(299, m) });
    const noonL = at(720), duskL = at(sunTimes(299).set), night = at(22 * 60), late = at(23 * 60 + 40), small = at(2 * 60);
    if (noonL.night > 0 || noonL.lamps > 0) bad.push(`中午夜色 ${noonL.night.toFixed(2)}、路灯 ${noonL.lamps.toFixed(2)}，应都是 0`);
    if (duskL.lamps < 0.5 || duskL.night <= 0 || duskL.night >= 1) bad.push(`日落时路灯 ${duskL.lamps.toFixed(2)}、夜色 ${duskL.night.toFixed(2)}，应已亮、半暗`);
    if (night.night < 1 || night.lamps < 1 || Math.abs(night.windows - 0.6) > 0.01 || night.shops < 0.99) bad.push(`22:00 夜色 ${night.night}、路灯 ${night.lamps}、窗户 ${night.windows.toFixed(2)}、店 ${night.shops.toFixed(2)}，应 1、1、0.6、1`);
    if (late.shops > 0.25) bad.push(`23:40 还开着 ${(late.shops * 100).toFixed(0)}% 的店`);
    // The moon (B125): full on 26 October 2026 (day 298), then high in the south at midnight; new on 9 November (312).
    const full = moonPhase(2026, 298, 12 * 60), fresh = moonPhase(2026, 312, 12 * 60), mid = moonAt(298, 0, full);
    if (Math.abs(full - 0.5) > 0.04 || Math.min(fresh, 1 - fresh) > 0.04) bad.push(`月相：2026-10-26 ${full.toFixed(2)}（应约 0.5）、11-09 ${fresh.toFixed(2)}（应约 0）`);
    if (mid.elevation < 30 || Math.abs(mid.azimuth - 180) > 30) bad.push(`满月半夜高 ${mid.elevation.toFixed(0)}°、方位 ${mid.azimuth.toFixed(0)}°，应在南边高处`);
    if (small.windows > 0.16) bad.push(`2:00 还有 ${(small.windows * 100).toFixed(0)}% 的窗户亮着`);
    if (lateness({ kind: 'convenience', seed: 3 } as never) !== 0 || lateness({ kind: 'clothing', seed: 3 } as never) < 0.15) bad.push('便利店会关门，或服装店开到后半夜');
    // In the game: ten at night, the lamps' pools round the spawn; then the clock's day as it was.
    const saved = { minutes: clock.minutes, stopped: clock.stopped };
    try {
      atSpawn();
      clock.minutes = 22 * 60;
      g.lightByClock();
      // The pools are fitted to the ground a few a frame (ISSUES B91): as after a second or two of play.
      for (let i = 0; i < 120; i++) g.lampPools.update(g.camera.position);
      const fog = (g.scene.fog as THREE.Fog).color;
      if (fog.r + fog.g + fog.b > 0.3) bad.push('22:00 雾色还亮');
      if (g.lampPools.mesh.count < 5) bad.push(`22:00 出生点附近只有 ${g.lampPools.mesh.count} 个路灯光圈`);
      info.push(`22:00 出生点附近路灯光圈 ${g.lampPools.mesh.count} 个`);
      // B125: a town's night sky isn't black, and the road between two street lamps still takes their light.
      const sky22 = light.at(299, 22 * 60), top22 = sky22.top.clone(), horizon22 = sky22.horizon.clone();
      // (B274: the night sky darker, as photographed: thresholds 0.008 / 0.03 → 0.005 / 0.015; still not black.)
      if (top22.b < 0.005 || horizon22.r < 0.015) bad.push(`22:00 天顶 #${top22.getHexString()}、地平线 #${horizon22.getHexString()}，城里的夜空不该是黑的`);
      const heads = (g.props.heads as { x: number; y: number; key: string }[]).filter((h) => Math.hypot(h.x - g.camera.position.x, h.y + g.camera.position.z) < 300);
      let gaps = 0, dark = 0;
      for (let i = 0; i < heads.length && gaps < 40; i++) {
        for (let j = i + 1; j < heads.length; j++) {
          const d = Math.hypot(heads[i].x - heads[j].x, heads[i].y - heads[j].y);
          if (d < 24 || d > 36) continue;
          gaps++;
          // (B274: the floor between lamps taken down, 0.22 → 0.1, to read as a real night street, bright under the heads and
          // dark between; the midpoint must still take some of their light, 0.1 → 0.04, not none. B275: between two of a
          // road's tall street lamps 0.08 again, a main road lit evenly lamp to lamp; 0.04 stays for the lanterns.)
          const tallPair = heads[i].key.startsWith('lamp:') && heads[j].key.startsWith('lamp:');
          const mx = (heads[i].x + heads[j].x) / 2, my = (heads[i].y + heads[j].y) / 2;
          if ((tallPair ? g.lampLight.roadAt(mx, my) : g.lampLight.groundAt(mx, my)) < (tallPair ? 0.08 : 0.04)) dark++;
          break;
        }
      }
      if (!gaps || dark) bad.push(`出生点附近相隔 24–36 m 的路灯 ${gaps} 对，中间路面没光的 ${dark} 对`);
      // B173: the lit shopfronts' light falls on the paving before them (观前街 at the spawn has shops both sides).
      let spill = 0;
      for (let dx = -60; dx <= 60; dx += 2) for (let dy = -60; dy <= 60; dy += 2) spill = Math.max(spill, g.shopLight.at(g.camera.position.x + dx, -g.camera.position.z + dy));
      if (spill < 0.3) bad.push(`出生点 60 m 内店面前的地面最亮只有 ${spill.toFixed(2)} 的店面光`);
      // The ferry: lying alongside out of hours, running in them.
      const ferry = g.ferry;
      if (ferry) {
        clock.minutes = 18 * 60;
        if (ferry.offHours() <= 0) bad.push('18:00 摆渡船还在开');
        clock.minutes = 8 * 60 + 50;
        if (Math.abs(ferry.offHours() - 10) > 0.01) bad.push(`8:50 离首班还有 ${ferry.offHours()} 分钟，应为 10`);
        clock.minutes = 12 * 60;
        if (ferry.offHours() !== 0) bad.push('12:00 摆渡船不开');
      }
      // A shop shut for the night (B124): its shutter down, nobody gets in; one open late lets them in; by day all do.
      const shops = (g.shops.list as Shop[]).filter((s) => !s.closed && !s.mall);
      const early = shops.find((s) => lateness(s) > 0.9), open = shops.find((s) => lateness(s) === 0);
      const inside = (s: Shop) => {
        const p = { x: 0, y: 0 };
        [p.x, p.y] = toMap(s, (s.open0 + s.open1) / 2, 0.6);
        g.interiors.resolveCircle(p, 0.3);
        return toLocal(s, p.x, p.y)[1] > 0;
      };
      for (const [m, label] of [[23 * 60 + 50, '23:50'], [20 * 60, '20:00']] as const) {
        clock.minutes = m;
        g.lightByClock();
        if (early && inside(early) !== (m < 22 * 60)) bad.push(`${label} 早关的店（${early.name}）${m < 22 * 60 ? '进不去' : '还进得去'}`);
        if (open && !inside(open)) bad.push(`${label} 开到后半夜的店（${open.name}）进不去`);
      }
      if (!early || !open) bad.push('找不到早关的店或开到后半夜的店');
    } finally {
      Object.assign(clock, saved);
      g.resetLight();
      g.lampPools.update(g.camera.position);
    }
    return { value: bad.length, detail: [...info, ...bad] };
  });

  // B81：天气。晴阴雨雾几个小时换一次、慢慢过渡；雾只在冬天早上、十点前散；梅雨季雨多；下雨路湿、雨停慢慢干；
  // 阴天没影子，下雨雾拉近、车开灯、有雨丝，大雾几十米外看不见。
  await check('weather', () => {
    const bad: string[] = [], info: string[] = [];
    const saved = { cloud: CLOUD.value, rain: RAIN.value, fog: FOG.value, wet: WET.value };
    try {
      if (parseWeather('雨') !== 'rain' || parseWeather('fog') !== 'fog' || parseWeather('snow') !== null) bad.push('?weather= 认不对');
      // Thirty days on, minute by minute: how it turns, when fog comes, the plum rains' share.
      const run = (day0: number, days: number) => {
        const w = new Weather(null, 7 + day0);
        const kinds: Record<string, number> = { clear: 0, cloudy: 0, rain: 0, fog: 0 };
        let jumps = 0, fogWrong = 0, prev = CLOUD.value;
        let wetAfter = -1, dryWet = 0, lastRain = -1e9;
        for (let m = 0; m < days * 1440; m++) {
          const day = (day0 + Math.floor(m / 1440)) % 365, minute = m % 1440;
          w.tick(1, day, minute);
          kinds[w.kind]++;
          if (Math.abs(CLOUD.value - prev) > 1 / 30) jumps++;
          prev = CLOUD.value;
          if (w.kind === 'fog' && (minute > 10 * 60 + 5 || minute < 4 * 60 || (day >= 59 && day < 305))) fogWrong++;
          if (w.kind === 'rain') lastRain = m;
          // An hour after the rain has gone, the ground still damp.
          if (lastRain > 0 && m - lastRain === 60 && RAIN.value < 0.2) { wetAfter = WET.value; dryWet++; }
        }
        const total = days * 1440;
        return { share: (k: string) => kinds[k] / total, jumps, fogWrong, wetAfter, dryWet };
      };
      const plum = run(165, 25), autumn = run(240, 25), winter = run(330, 40);
      info.push(`梅雨季下雨 ${(plum.share('rain') * 100).toFixed(0)}%，秋天 ${(autumn.share('rain') * 100).toFixed(0)}%；冬天有雾 ${(winter.share('fog') * 100).toFixed(1)}%`);
      if (plum.share('rain') <= autumn.share('rain')) bad.push('梅雨季雨不比平时多');
      if (winter.share('fog') <= 0) bad.push('冬天四十天一次雾也没有');
      if (autumn.share('fog') > 0) bad.push('秋天有雾');
      for (const [name, r] of [['梅雨', plum], ['秋天', autumn], ['冬天', winter]] as const) {
        if (r.jumps) bad.push(`${name}天气一分钟里突变 ${r.jumps} 次`);
        if (r.fogWrong) bad.push(`${name}雾出现在冬天早上以外 ${r.fogWrong} 分钟`);
      }
      if (autumn.dryWet && autumn.wetAfter < 0.3) bad.push(`雨停一小时路面已经干了（${autumn.wetAfter.toFixed(2)}）`);
      // In the game: rain and fog at two in the afternoon, against clear.
      const g8 = g.weather, clock = g.clock, fog = g.scene.fog as THREE.Fog;
      const keep = clock.minutes;
      clock.minutes = 14 * 60;
      const look = (kind: 'clear' | 'cloudy' | 'rain' | 'fog') => {
        g8.hold(kind);
        g8.settle();
        g.lightByClock();
        return { sun: g.sun.intensity, shadow: g.sun.shadow.intensity, far: fog.far, lamps: HEADLAMPS.value, wet: WET.value };
      };
      const clear = look('clear'), cloudy = look('cloudy'), rain = look('rain');
      g.rain.update(0.016, g.camera.position);
      const raining = g.rain.mesh.visible;
      const thick = look('fog');
      if (cloudy.shadow > clear.shadow * 0.15) bad.push(`阴天影子还有 ${cloudy.shadow.toFixed(2)}`);
      if (cloudy.sun > clear.sun * 0.5) bad.push('阴天太阳没变弱');
      if (rain.far > 800 || !raining || rain.lamps < 0.3 || rain.wet < 0.9) bad.push(`雨天：雾 ${rain.far.toFixed(0)} m、雨丝${raining ? '有' : '没有'}、车灯 ${rain.lamps.toFixed(2)}、路湿 ${rain.wet.toFixed(2)}`);
      if (thick.far > 150 || thick.lamps < 0.3) bad.push(`大雾能看到 ${thick.far.toFixed(0)} m、车灯 ${thick.lamps.toFixed(2)}`);
      info.push(`下午两点：晴雾 ${clear.far.toFixed(0)} m，雨 ${rain.far.toFixed(0)} m，大雾 ${thick.far.toFixed(0)} m`);
      clock.minutes = keep;
      g8.hold('clear');
    } finally {
      Object.assign(CLOUD, { value: saved.cloud });
      Object.assign(RAIN, { value: saved.rain });
      Object.assign(FOG, { value: saved.fog });
      Object.assign(WET, { value: saved.wet });
      g.rain.update(0, g.camera.position);
      g.resetLight();
    }
    return { value: bad.length, detail: [...info, ...bad] };
  });

  // B82：雨天的细节。下雨街上人少、骑车的少、车慢；房子里、屋檐下、桥下不下雨，露天下；雨夜招牌在地上有倒影，干的时候没有。
  await check('rain-details', () => {
    const bad: string[] = [], info: string[] = [], random = Math.random;
    // The street cube the wet ground, the puddles, the glass and the paint mirror: its six cameras each looking its own
    // way (B271 复修: never turned, all six looked north and a puddle mirrored whatever lay north, black under a roof).
    {
      const cube = (g.streetCube as { rig?: THREE.Object3D } | null)?.rig;
      if (cube) {
        const dirs = cube.children.map((c) => (c as THREE.Camera).getWorldDirection(new THREE.Vector3()));
        let same = 0;
        for (let i = 0; i < dirs.length; i++) for (let j = i + 1; j < dirs.length; j++) if (dirs[i].dot(dirs[j]) > 0.5) same++;
        if (same) bad.push(`街景立方图六个相机有 ${same} 对朝同一方向（倒影会映错方向）`);
      }
    }
    const DT = 1 / 20, [, px, py] = SPOTS[6];
    const camera = new THREE.PerspectiveCamera(60, 1.6, 0.3, 2000);
    const run = (rain: number) => {
      RAIN.value = rain;
      Math.random = seeded(4242);
      // (The cars' looks too: run after the 8 streets the dry and wet runs drew other models and 大雨时车没慢下来 came
      // and went with what ran before, 审关 11-19.)
      reseedLooks(0x4242);
      // Both from the same lights: otherwise the dry run starts wherever the checks before left them and the
      // wet one 45 s on, and which meets the reds decides the speeds (T37).
      signals.time = 0;
      g.player.teleport(px, py);
      g.traffic.reset();
      g.crowd.reset();
      camera.position.set(px, 30, -py + 30);
      camera.lookAt(px, 0, -py);
      camera.updateMatrixWorld();
      const who = { x: px, y: py, z: 0, speed: 0, vehicle: null };
      let speed = 0, n = 0;
      for (let step = 0; step < 900; step++) {
        signals.update(DT);
        g.figures.begin(camera.position, step * DT);
        g.traffic.update(DT, camera, who);
        g.crowd.update(DT, camera, who);
        g.figures.end();
        if (step > 300) for (const a of g.traffic.agents) if (a.type === VehicleType.Car && a.speed > 1) { speed += a.speed; n++; }
      }
      return { peds: g.crowd.peds.length, cars: g.traffic.countOf(VehicleType.Car), ebikes: g.traffic.countOf(VehicleType.EBike), bikes: g.traffic.countOf(VehicleType.Bike), speed: n ? speed / n : 0 };
    };
    try {
      const dry = run(0), wet = run(1);
      info.push(`临顿路 45 秒：晴天 ${dry.peds} 人、${dry.cars} 车、${dry.ebikes} 电动车、${dry.bikes} 单车、车速 ${dry.speed.toFixed(1)} m/s；大雨 ${wet.peds} 人、${wet.cars} 车、${wet.ebikes} 电动车、${wet.bikes} 单车、车速 ${wet.speed.toFixed(1)} m/s`);
      if (wet.peds > dry.peds * 0.6) bad.push('大雨时街上的人没少');
      if (wet.ebikes > dry.ebikes * 0.65 || wet.bikes > dry.bikes * 0.5) bad.push('大雨时骑车的没少');
      if (wet.cars < dry.cars * 0.75) bad.push('大雨时汽车少得太多');
      // (0.2 m/s of slack: after a full run the two came out 6.0 and 6.1 twice, alone it passes; what ran before still
      // leaks into the runs. A rain that speeds traffic up by more than that is still caught. The user, 11-28, ISSUES T70.)
      if (!(wet.speed < dry.speed + 0.2)) bad.push('大雨时车没慢下来');
      // 行人脚下的软影真画得出来（P9 复发，B270：贴图换过一回之后整片透明，摆得对却看不见）：大雨里离临顿路这点最近的
      // 八个人，只留影子、藏起人身，斜上方各渲染一次有影和无影，最明显的那个影子中间要比地面暗一成半以上。
      const fb = g.figures as unknown as { group: THREE.Group; blob: THREE.InstancedMesh };
      if (fb.blob.count === 0) bad.push('大雨里临顿路一个行人脚下的影子都没摆');
      else {
        // (The eight nearest, the best of them: one may stand in a shop, under an awning or behind a car.)
        const m = new THREE.Matrix4(), near: THREE.Vector3[] = [];
        for (let i = 0; i < fb.blob.count; i++) {
          fb.blob.getMatrixAt(i, m);
          near.push(new THREE.Vector3().setFromMatrixPosition(m));
        }
        near.sort((a, b) => Math.hypot(a.x - px, a.z + py) - Math.hypot(b.x - px, b.z + py));
        const eye = new THREE.PerspectiveCamera(30, 1, 0.1, 100), rt = new THREE.WebGLRenderTarget(64, 64, { depthBuffer: true });
        const shown = fb.group.children.filter((o) => o !== fb.blob && o.visible);
        const shot = () => {
          g.renderer.setRenderTarget(rt);
          g.renderer.render(g.scene, eye);
          const px8 = new Uint8Array(16 * 16 * 4);
          g.renderer.readRenderTargetPixels(rt, 24, 24, 16, 16, px8);
          g.renderer.setRenderTarget(null);
          let sum = 0;
          for (let i = 0; i < px8.length; i += 4) sum += px8[i] * 0.2126 + px8[i + 1] * 0.7152 + px8[i + 2] * 0.0722;
          return sum / 256;
        };
        let best = { on: 0, off: 0, k: Infinity };
        try {
          for (const o of shown) o.visible = false;
          g.scene.updateMatrixWorld();
          for (const p of near.slice(0, 8)) {
            eye.position.set(p.x + 1.5, p.y + 2.5, p.z + 1.5);
            eye.lookAt(p);
            eye.updateMatrixWorld();
            fb.blob.visible = true;
            const on = shot();
            fb.blob.visible = false;
            const off = shot();
            if (off > 0 && on / off < best.k) best = { on, off, k: on / off };
          }
          info.push(`行人脚下的影子：最近 ${Math.min(8, near.length)} 人里最明显的有影 ${best.on.toFixed(0)}、无影 ${best.off.toFixed(0)}`);
          if (!(best.k < 0.85)) bad.push(`行人脚下的影子画不出来或太淡：最近 ${Math.min(8, near.length)} 人里最明显的中间有影 ${best.on.toFixed(0)}、无影 ${best.off.toFixed(0)}（要暗一成半以上）`);
        } finally {
          for (const o of shown) o.visible = true;
          fb.blob.visible = fb.blob.count > 0;
          rt.dispose();
        }
      }
    } finally {
      Math.random = random;
      RAIN.value = 0;
      g.traffic.reset();
      g.crowd.reset();
    }
    // Umbrellas (ISSUES B167): on 临顿路, 观前街 and two spots on 人民路 in heavy rain, each seed a run of its own; from the 10th second three of
    // those under an umbrella are made to take a phone call, stagger and run off. Each person under an umbrella
    // is wrong if ever: the arm holding it isn't posed for it (left to the clip) or is the one at the ear; the
    // canopy's middle more than 0.25 m to the side of the head's, below the top of the head or more than 0.5 m
    // over it; the stick 20° or more off the vertical; the stick through the head.
    const umbrellas = { people: 0, wrong: 0, kinds: new Map<string, [number, number]>(), why: new Map<string, number>() };
    type Walker = { pose: Pose; speed: number; x: number; y: number; heading: number; reel: number; gait: Gait };
    const crowd = g.crowd as unknown as { peds: Walker[]; flee(p: Walker, x: number, y: number, seconds: number): void };
    try {
      for (const seed of SEEDS) for (const [ux, uy] of [[px, py], [-16, 75], [-112, -105.3], [-212.6, -606.1]]) {
        RAIN.value = 1;
        Math.random = seeded(seed * 1000 + 4242);
        reseedLooks(seed * 1000 + 0x4242 + ux);
        signals.time = 0;
        g.player.teleport(ux, uy);
        camera.position.set(ux, 30, -uy + 30);
        camera.lookAt(ux, 0, -uy);
        g.traffic.reset();
        g.crowd.reset();
        const who = { x: ux, y: uy, z: 0, speed: 0, vehicle: null };
        const probe: UmbrellaProbe[] = [], seen = new Map<Pose, { kind: string; why: Set<string> }>();
        const forced = new Map<Walker, string>();
        for (let step = 0; step < 500; step++) {
          signals.update(DT);
          const on = step >= 200;
          g.figures.probe = on ? { ankles: [new THREE.Vector3(), new THREE.Vector3()], umbrellas: probe } : null;
          g.figures.begin(camera.position, step * DT);
          g.traffic.update(DT, camera, who);
          g.crowd.update(DT, camera, who);
          g.figures.end();
          if (step === 200) {
            const under = new Set(probe.map((u) => u.pose));
            const peds = crowd.peds.filter((p) => under.has(p.pose) && p.speed > 0.3).slice(0, 3);
            peds.forEach((p, i) => {
              const kind = ['phone', 'reel', 'run'][i];
              forced.set(p, kind);
              if (kind === 'phone') p.gait = ownStyle(ON_PHONE, p.gait.walk);
              if (kind === 'run') crowd.flee(p, p.x - Math.sin(p.heading) * 5, p.y + Math.cos(p.heading) * 5, 8);
            });
          }
          for (const [p, kind] of forced) if (kind === 'reel' && step < 300) p.reel = Math.max(p.reel, 0.8);
          for (const u of probe) {
            let r = seen.get(u.pose);
            if (!r) {
              const ped = crowd.peds.find((p) => p.pose === u.pose);
              const kind = !ped ? '别的' : forced.get(ped) === 'phone' ? '打电话' : forced.get(ped) === 'reel' ? '踉跄' : forced.get(ped) === 'run' || ped.speed > 2.2 ? '跑' : ped.speed < 0.3 ? '站' : '走';
              seen.set(u.pose, (r = { kind, why: new Set() }));
            }
            const dx = u.canopy.x - u.head.x, dz = u.canopy.z - u.head.z, over = u.canopy.y - (u.head.y + 0.13 * u.scale);
            const gx = u.head.x - u.grip.x, gy = u.head.y - u.grip.y, gz = u.head.z - u.grip.z;
            const along = THREE.MathUtils.clamp(gx * u.up.x + gy * u.up.y + gz * u.up.z, 0, 0.82 * u.scale);
            if (!u.posed || (u.phone && u.hand === 'r')) r.why.add('手占着');
            if (Math.hypot(dx, dz) > 0.25) r.why.add('伞没罩住头');
            if (over < 0 || over > 0.5) r.why.add('伞面高度不对');
            if (u.up.y < Math.cos(THREE.MathUtils.degToRad(20))) r.why.add('伞柄歪');
            if (Math.hypot(gx - u.up.x * along, gy - u.up.y * along, gz - u.up.z * along) < 0.09 * u.scale) r.why.add('伞柄穿头');
          }
          probe.length = 0;
        }
        g.figures.probe = null;
        for (const r of seen.values()) {
          umbrellas.people++;
          const k = umbrellas.kinds.get(r.kind) ?? [0, 0];
          k[0]++;
          if (r.why.size) {
            umbrellas.wrong++;
            k[1]++;
            for (const w of r.why) umbrellas.why.set(w, (umbrellas.why.get(w) ?? 0) + 1);
          }
          umbrellas.kinds.set(r.kind, k);
        }
      }
    } finally {
      g.figures.probe = null;
      Math.random = random;
      RAIN.value = 0;
      g.traffic.reset();
      g.crowd.reset();
    }
    info.push(`临顿路、观前街、人民路两处大雨打伞（种子 ${SEEDS.join(' / ')} 各处 25 秒）：${umbrellas.people} 人，${[...umbrellas.kinds].map(([k, [n, w]]) => `${k} ${n} 人错 ${w}`).join('，')}${umbrellas.why.size ? `；${[...umbrellas.why].map(([w, n]) => `${w} ${n}`).join('、')}` : ''}`);
    if (umbrellas.wrong) bad.push(`打伞不对 ${umbrellas.wrong} / ${umbrellas.people} 人`);
    if (umbrellas.people < 8 * SEEDS.length) bad.push(`打伞的人太少（${umbrellas.people}），量不出来`);
    // Cover: inside a shop and under its eaves none, the open street some; under a bridge none, on it some.
    const cover = g.rain.cover, eye = new THREE.Vector3();
    let wrong = 0, tried = 0;
    for (const s of g.shops.list.slice(0, 400)) {
      if (s.closed || tried >= 40) continue;
      tried++;
      eye.set(s.cx, 2, -s.cy);
      cover.update(eye, true);
      const inside = cover.heightAt(s.cx - s.nx * 2, s.cy - s.ny * 2), eave = cover.heightAt(s.cx + s.nx * 0.3, s.cy + s.ny * 0.3), street = cover.heightAt(s.cx + s.nx * 4, s.cy + s.ny * 4);
      if (inside < 2.5 || eave < 2.5) wrong++;
      void street;
    }
    if (wrong > tried * 0.15) bad.push(`${wrong} / ${tried} 家店里或门口屋檐下还下雨`);
    let decks = 0, under = 0;
    for (const d of g.terrain.decks) {
      if (decks >= 20 || d.line.length < 8) continue;
      // Halfway along (over the water, not on the bank).
      const pts = d.line.pts, k = Math.floor((pts.length / 2 - 1) / 2) * 2;
      const x = (pts[k] + pts[k + 2]) / 2, y = (pts[k + 1] + pts[k + 3]) / 2;
      eye.set(x, 2, -y);
      cover.update(eye, true);
      decks++;
      if (cover.heightAt(x, y) > 0) under++;
    }
    if (under < decks) bad.push(`${decks - under} / ${decks} 座桥底下还下雨`);
    info.push(`雨的遮挡：${tried} 家店 ${wrong} 家不对，${decks} 座桥 ${decks - under} 座不对`);
    // The signs' reflections: on a wet street at night, none when it's dry.
    const spot = new THREE.Vector3(30, 1.7, -40);
    setNight(1);
    WET.value = 1;
    g.signStreaks.update(spot);
    const shown = g.signStreaks.mesh.visible ? g.signStreaks.mesh.count : 0;
    WET.value = 0;
    g.signStreaks.update(spot);
    if (shown < 3 || g.signStreaks.mesh.visible) bad.push(`雨夜观前街招牌倒影 ${shown} 条，干的时候${g.signStreaks.mesh.visible ? '还有' : '没有'}`);
    info.push(`雨夜观前街招牌倒影 ${shown} 条`);
    setNight(0);
    g.signStreaks.update(spot);
    atSpawn();
    return { value: bad.length, detail: [...info, ...bad] };
  });

  // ---------- 第 3 步第 1 批：车不进断头、不原地掉头（ISSUES V45） ----------

  // Every dead end a car can drive into (no way on, no way out of town), up to DEAD_PROBES of them spread over the list:
  // the player stands on the pavement beside the end, looking at it; a car is put on the leg 45 m short of the end and
  // stepped 20 s with no other traffic. Wrong: it turns faster than its speed allows on a 4.5 m radius (a turn on the
  // spot), or is gone while the player looks at it. Then the camera turns away and it should go (only noted). With the
  // 8 streets' runs: motor vehicles off the end of the streets gone in front of the camera. The turns tighter than that
  // radius anywhere in those runs (at junctions too) are noted, not counted.
  if (!only || only.includes('car-turns')) {
    await check('car-turns', () => {
      // By the cars' poses alone (where, facing, how fast, step by step), nothing traffic.ts adds for itself, so the
      // same check runs on an older traffic.ts (ISSUES V45). Single cars put at the ends of streets where traffic
      // has gone wrong: every moat bridge's end (from the near side, and watched from the far bank), dead ends, and
      // ends where the road goes back the other way (a divided road's two halves meeting, 娄门).
      const T = g.traffic, random = Math.random, density = quality.settings.traffic;
      const camera: THREE.PerspectiveCamera = g.camera;
      const tmp = [0, 0, 0, 0], N = graph.nodes as { x: number; y: number; edges: number[] }[];
      const DEAD_PROBES = 40, AGAIN = 12;
      // Where the look round (data/cache/looks/batch1) saw a car turn back, run AGAIN times over: a car takes a U-turn
      // only now and then, so once may well not show it (娄门, 莫邪路's halves meeting).
      const SEEN: [number, number][] = [[831.6, 968.7]];
      type Leg = { edge: GraphEdge; dir: 1 | -1 };
      const endOf = (l: Leg) => (l.dir > 0 ? l.edge.b : l.edge.a);
      let proto: { model: number; cls: number; spec: { hw: number } } | null = null;
      const hw = () => proto?.spec.hw ?? 0.95;
      const drives = (e: GraphEdge) => e.a !== e.b && !e.elevated && T.canDrive(VehicleType.Car, e, hw());
      /** The legs leaving a node a car may take (one-ways the right way), but `but`. */
      const leaving = (node: number, but?: GraphEdge): Leg[] => N[node].edges.map((id) => graph.edges[id] as GraphEdge).filter((e) => e !== but && drives(e))
        .map((e) => ({ edge: e, dir: (e.a === node ? 1 : -1) as 1 | -1 })).filter((l) => !l.edge.oneway || l.edge.oneway === l.dir);
      /** The moat bridges' ways (not edges): their nodes at each end (-1 none) and one-way, from the map data. */
      const nodeNear = (x: number, y: number) => { let best = -1, bd = 0.05; N.forEach((n, i) => { const d = Math.hypot(n.x - x, n.y - y); if (d < bd) { bd = d; best = i; } }); return best; };
      const bridges = (world.roads as { bx?: number; k: number; o?: number; p: number[] }[]).filter((r) => r.bx && r.p.length >= 4 && r.k <= RoadClass.Pedestrian)
        .map((r) => ({ a: nodeNear(r.p[0], r.p[1]), b: nodeNear(r.p[r.p.length - 2], r.p[r.p.length - 1]), o: r.o ?? 0 }))
        // And the streets over the town's edge left out of the graph, 人民路 over 人民桥 (RoadGraph.crossWays, 甲批).
        .concat((graph.crossWays as { a: number; b: number; oneway: number }[]).map((c) => ({ a: c.a, b: c.b, o: c.oneway })));
      const ends = new Set<number>(); for (const b of bridges) { if (b.a >= 0) ends.add(b.a); if (b.b >= 0) ends.add(b.b); }
      // The short pieces between a deck's end and the street the bridge meets on land (bhd, R90): the bridge head is that
      // street's junction; seen from the far bank at the deck's other end, or that end's own piece's junction.
      const head = new Map<number, number>(), headOf = new Map<number, number>();
      for (const r of world.roads as { bhd?: number; p: number[] }[]) {
        if (!r.bhd || r.p.length < 4) continue;
        const a = nodeNear(r.p[0], r.p[1]), b = nodeNear(r.p[r.p.length - 2], r.p[r.p.length - 1]);
        const [deck, street] = ends.has(a) ? [a, b] : ends.has(b) ? [b, a] : [-1, -1];
        if (deck >= 0 && street >= 0 && !ends.has(street)) { head.set(street, deck); headOf.set(deck, street); }
      }
      const farDeck = (node: number) => { for (const b of bridges) { if (b.a === node && b.o !== -1) return b.b; if (b.b === node && b.o !== 1) return b.a; } return -1; };
      const farEnd = (node: number) => { const f = farDeck(head.get(node) ?? node); return f >= 0 ? headOf.get(f) ?? f : -1; };
      for (const n of head.keys()) ends.add(n);
      try {
        // A plain car's model, class and size, from one the traffic itself spawns (no helper of traffic.ts's own).
        quality.settings.traffic = 1;
        Math.random = seeded(4242);
        // (The looks stream too, else the model — 7 or 5 turns — hung on whether rain-details ran before, 审关 11-19.)
        reseedLooks(0x4242);
        T.reset();
        const [, sx, sy] = SPOTS[0];
        g.player.teleport(sx, sy);
        for (let i = 0; i < 900 && !proto; i++) {
          T.update(DT, camera, { x: sx, y: sy, z: 0, speed: 0, vehicle: null });
          const a = T.agents.find((o: { type: number; model: number }) => o.type === VehicleType.Car && !CARS[o.model]?.lane && !CARS[o.model]?.scenic && !CARS[o.model]?.beacons && !CARS[o.model]?.extra);
          if (a) proto = { model: a.model, cls: a.cls, spec: a.spec };
        }
      } finally { quality.settings.traffic = density; }
      if (!proto) return { value: 1, detail: ['放不出一辆普通轿车来查'] };
      // The probes: [leg, where the player stands, a point the camera looks at, seconds, label].
      type Probe = { leg: Leg; px: number; py: number; lx: number; ly: number; steps: number; seed: number; kind: string };
      const probes: Probe[] = [];
      const beside = (l: Leg, kind: string, steps: number, seed: number) => {
        const L = l.edge.line.length;
        graph.point(l, L - 1, 0, tmp);
        const ex = tmp[0], ey = tmp[1], fx = tmp[2], fy = tmp[3], side = l.edge.w / 2 + 3;
        probes.push({ leg: l, px: ex + fy * side, py: ey - fx * side, lx: ex - fx * 20, ly: ey - fy * 20, steps, seed, kind });
      };
      const legs: Leg[] = [];
      for (const e of graph.edges as GraphEdge[]) if (drives(e) && e.line.length >= 20) for (const dir of [1, -1] as const) if (!e.oneway || e.oneway === dir) legs.push({ edge: e, dir });
      const dead: Leg[] = [], back: Leg[] = [];
      for (const l of legs) {
        const node = endOf(l);
        // (At a street's junction with a bridge-head piece: only a leg that may go on onto it.)
        if (ends.has(node) && (!head.has(node) || leaving(node, l.edge).some((o) => endOf(o) === head.get(node)))) {
          beside(l, '桥头', 600, 0);
          // Watched from the far bank too, as one standing at the bridge's other end sees it come over (干将东路 848.9,4.8).
          const far = farEnd(node);
          if (far >= 0) {
            const fn = N[far], nn = N[node], d = Math.hypot(fn.x - nn.x, fn.y - nn.y) || 1, ux = (fn.x - nn.x) / d, uy = (fn.y - nn.y) / d;
            probes.push({ leg: l, px: fn.x + ux * 6 - uy * 9, py: fn.y + uy * 6 + ux * 9, lx: fn.x - ux * 10, ly: fn.y - uy * 10, steps: 900, seed: 0, kind: '对岸看桥' });
          }
          continue;
        }
        graph.point(l, l.edge.line.length, 0, tmp);
        const ex = tmp[2], ey = tmp[3], on = leaving(endOf(l), l.edge);
        if (!on.length) { dead.push(l); continue; }
        if (on.some((o) => { graph.point(o, 0, 0, tmp); return ex * tmp[2] + ey * tmp[3] < -0.7; })) back.push(l);
      }
      const even = <X,>(xs: X[], n: number) => (xs.length <= n ? xs : Array.from({ length: n }, (_, i) => xs[Math.floor((i * xs.length) / n)]));
      // A dead end's car starts 30 m further back (and runs 300 steps longer): the traffic never sets a car going up a
      // dead end part way along (trySpawn turns it round), so it lays the way in from the street's start, and a car put
      // 45 m short of the end came down beside the cars parked there with no room left to pull in behind them (东一路
      // #2238, V46).
      for (const l of even(dead, DEAD_PROBES)) beside(l, '断头', 900, 0);
      for (const l of back) {
        const n = N[endOf(l)], again = SEEN.some(([x, y]) => Math.hypot(n.x - x, n.y - y) < 3);
        for (let k = 0; k < (again ? AGAIN : 1); k++) beside(l, again ? '看图见过掉头的路口' : '能掉头的路口', 450, k);
      }
      const bad: string[] = [], kinks = new Set<string>(), sharp = new Set<string>(), tight = new Map<number, { r: number; at: string }>();
      const why = new Map<string, number>(), outside: string[] = [];
      let runs = 0;
      try {
        quality.settings.traffic = 0;
        for (const pr of probes) {
          const { leg, px, py } = pr, L = leg.edge.line.length, t = Math.max(1, L - (pr.kind === '断头' ? 75 : 45));
          const lanes: number[] = T.lanes(proto.cls, leg.edge);
          if (!lanes.length) continue;
          // Seeded by where the leg ends, not its edge id: a change that renumbers the roads (丙1's cut bridges, R88)
          // would otherwise deal every probe in town a new seed and move reports far from the change.
          const ne = N[endOf(leg)];
          Math.random = seeded(900 + Math.round(ne.x * 10) * 7919 + Math.round(ne.y * 10) * 104729 + (leg.dir > 0 ? 1 : 0) + pr.seed * 100003 + (pr.kind === '对岸看桥' ? 50021 : 0));
          T.reset();
          g.crowd.reset();
          signals.time = 0;
          g.player.teleport(px, py);
          const pz = terrain.heightAt(px, py);
          camera.position.set(px, pz + 7, -py);
          camera.lookAt(pr.lx, pz, -pr.ly);
          camera.updateMatrixWorld();
          const who = { x: px, y: py, z: pz, speed: 0, vehicle: null };
          const offset = Math.max(...lanes);
          graph.point(leg, t, offset, tmp);
          const n0 = T.agents.length;
          T.enlist(VehicleType.Car, proto.model, 0, null, proto.cls, proto.spec, leg, t, offset, tmp[0], tmp[1], terrain.heightAt(tmp[0], tmp[1]));
          if (T.agents.length === n0) continue;
          const car = T.agents[T.agents.length - 1].id;
          runs++;
          let prev: { x: number; y: number; heading: number; speed: number } | null = null, run = 0, still = 0, time = 0, wrong = '';
          const trail: number[] = [];
          for (let step = 0; step < pr.steps && !wrong; step++) {
            time += DT;
            signals.update(DT);
            g.figures.begin(camera.position, time);
            T.update(DT, camera, who);
            g.figures.end();
            const a = T.agents.find((o: { id: number }) => o.id === car);
            if (!a) {
              if (prev && Math.hypot(prev.x - px, prev.y - py) < GONE_NEAR) wrong = `离玩家 ${Math.hypot(prev.x - px, prev.y - py).toFixed(0)} m 处消失 ${fmt(prev.x, prev.y)}`;
              break;
            }
            if (a.stunned || a.out) break;
            if (prev) {
              const turn = Math.abs(Math.atan2(Math.sin(a.heading - prev.heading), Math.cos(a.heading - prev.heading))) / DT;
              // Sharper than the 4.5 m radius: slower than 1 m/s it is turning on the spot, counted (sidling round a
              // parked car at a dead end, 1345,-789, V45); moving, it is noted (a jog in the road's own line, the
              // generator's; a lane's kink at a node or a tight corner, the lanes'); turning back within BACK_RUN m counts.
              if (turn > Math.max(a.speed, prev.speed) / TURN_RADIUS + YAW_SLACK) {
                if (Math.max(a.speed, prev.speed) < 1) wrong = `原地转 ${turn.toFixed(1)} rad/s（车速 ${a.speed.toFixed(1)} m/s）${fmt(a.x, a.y)}`;
                else (roadKinkAt(a.x, a.y) ? kinks : sharp).add(`${fmt(a.x, a.y)} ${turn.toFixed(1)} rad/s（车速 ${a.speed.toFixed(1)} m/s）`);
              }
              run += Math.hypot(a.x - prev.x, a.y - prev.y);
            }
            trail.push(run, a.heading);
            while (trail.length > 2 && trail[0] < run - BACK_RUN) trail.splice(0, 2);
            if (a.speed > 0.5) {
              // (The tightest it went round at that junction, not the first reading under TIGHT_R.)
              const R = tightOf(trail, run, a.heading), j = R < TIGHT_R ? junctionAt(a.x, a.y) : -1;
              if (j >= 0 && R < (tight.get(j)?.r ?? Infinity) && !roadKinkAt(a.x, a.y)) tight.set(j, { r: R, at: `${fmt(graph.nodes[j].x, graph.nodes[j].y)} ${R.toFixed(1)} m（${leg.edge.id}:${leg.dir}）` });
            }
            for (let i = 0; i < trail.length && !wrong; i += 2) if (Math.cos(a.heading - trail[i + 1]) < Math.cos(BACK_ANGLE)) wrong = `${BACK_RUN} m 内掉头 ${fmt(a.x, a.y)}`;
            // Still in a lane: not at a red light, not pulled in to the kerb on its right (of any street it is on: at
            // a street's end the next street's line is near too), right taken along the street's own line where it is,
            // the way the car is going (not the car's heading: on a bend at the end it is off the line's, 3311 -264,-310).
            if (a.speed < 0.1 && !a.red) {
              let kerb = false;
              const fx = Math.sin(a.heading), fy = -Math.cos(a.heading);
              graph.forEachNear(a.x, a.y, 10, (e: GraphEdge, s2: number, d: number) => {
                if (d > e.w / 2 + 1) return;
                graph.point({ edge: e, dir: 1 }, s2, 0, tmp);
                const k = tmp[2] * fx + tmp[3] * fy < 0 ? -1 : 1, tx = tmp[2] * k, ty = tmp[3] * k;
                if ((a.x - tmp[0]) * ty - (a.y - tmp[1]) * tx >= e.w / 2 - a.spec.hw - 0.9) kerb = true;
              });
              still = kerb ? 0 : still + DT;
              if (still >= STOP_T) wrong = `停在车道上 ${STOP_T} s ${fmt(a.x, a.y)}（挡它的 ${a.blocker}，等了 ${a.wait.toFixed(0)} s）`;
            } else still = 0;
            prev = { x: a.x, y: a.y, heading: a.heading, speed: a.speed };
          }
          // A dead end outside the town (out of the moat ring, not swept: CLAUDE.md ④) is only printed, the one seen
          // stopping behind a kerbside car at (1331,-1218) (red7 批一). The probes picked are the same either way.
          const endNode = N[endOf(leg)];
          if (wrong && pr.kind === '断头' && world.boundary && !inFlatRing(endNode.x, endNode.y, world.boundary)) {
            outside.push(`路段 ${leg.edge.id}:${leg.dir}：${wrong}`);
            continue;
          }
          if (wrong) {
            const k = wrong.replace(/ .*/, '').replace(/离玩家.*/, '当面消失');
            why.set(k, (why.get(k) ?? 0) + 1);
            bad.push(`${pr.kind}${pr.seed ? `（第 ${pr.seed + 1} 回）` : ''} 路段 ${leg.edge.id}:${leg.dir}：${wrong}`);
          }
        }
      } finally {
        Math.random = random;
        quality.settings.traffic = density;
        T.reset();
        atSpawn();
      }
      const simGone = sim.carGoneInView.at.length, simBack = sim.carBack.at.length;
      const cyc = sim.cycleBack.at.length, simTight = sim.carTight.at.length;
      // The town edge's hoardings (甲批) stand off every carriageway: the streets' and the moat bridges' own lanes.
      const lanesAt = (x: number, y: number) => terrain.decks.some((d: { lanes?: number[]; hw: number; line: { pts: number[] } }) => {
        const cw = d.lanes, p = d.line.pts;
        if (!cw?.length) return false;
        for (let i = 0; i + 3 < p.length; i += 2) {
          const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]) || 1, tx = (p[i + 2] - p[i]) / l, ty = (p[i + 3] - p[i + 1]) / l;
          const u = (x - p[i]) * tx + (y - p[i + 1]) * ty, off = (x - p[i]) * ty - (y - p[i + 1]) * tx;
          if (u >= 0 && u <= l && Math.abs(off) < d.hw + 1) for (let k = 0; k + 4 < cw.length; k += 5) if (Math.abs(off - cw[k]) < cw[k + 1] / 2) return true;
        }
        return false;
      });
      const hoards = g.boundary ? hoardings(g.boundary, world, terrain) : [], onLanes: string[] = [];
      for (const h of hoards) {
        const n = Math.max(1, Math.ceil(Math.hypot(h.bx - h.ax, h.by - h.ay) / 0.2));
        for (let i = 0; i <= n; i++) {
          const x = h.ax + ((h.bx - h.ax) * i) / n, y = h.ay + ((h.by - h.ay) * i) / n;
          let on = lanesAt(x, y);
          graph.forEachNear(x, y, 12, (e: GraphEdge, _s: number, d: number) => { if (e.k <= RoadClass.Minor && !e.elevated && d < e.w / 2) on = true; });
          if (on) { onLanes.push(fmt(x, y)); break; }
        }
      }
      // The sim's tight turns, by the junction they were at.
      const byJunction = new Map<number, number>();
      for (const [x, y] of sim.carTight.at) { const j = junctionAt(x, y); byJunction.set(j, (byJunction.get(j) ?? 0) + 1); }
      return {
        // (The junctions' tight turns, 甲批, only printed till the rest of that job is done: ISSUES V45 甲批收尾.)
        // (The eight junctions' traffic — gone in view, U-turns, bikes turning on the spot — is only printed and compared
        // cell by cell with --diff, as traffic-blocked is: which seed lands where moves with any change, HEAD's 0 was luck,
        // user 11-24, ISSUES R88. The single-car probes still count.)
        value: bad.length + onLanes.length,
        cells: (() => {
          const all = new Map<string, number[]>();
          for (const t of [sim.carGoneInView, sim.carBack, sim.cycleBack]) for (const [k, c] of t.cells) {
            const m = all.get(k) ?? SEEDS.map(() => 0);
            c.forEach((v, i) => { m[i] += v; });
            all.set(k, m);
          }
          return Object.fromEntries(all);
        })(),
        detail: [
          `单放一辆车开到路段头上，玩家站在一边（桥头另从对岸看）：桥头 ${probes.filter((p) => p.kind === '桥头' || p.kind === '对岸看桥').length} 回、断头 ${Math.min(dead.length, DEAD_PROBES)}/${dead.length} 个、能掉头的路口 ${back.length} 个（看图见过掉头的 ${SEEN.length} 处各 ${AGAIN} 回），共开 ${runs} 回；出错 ${bad.length}（${[...why].map(([k, n]) => `${k} ${n}`).join('、') || '无'}）`,
          // (The place the look round saw, apart: 娄门, ISSUES V45.)
          `看图见过掉头的 ${SEEN.map(([x, y]) => fmt(x, y)).join(' ')}：${probes.filter((p) => p.kind === '看图见过掉头的路口').length} 回里出错 ${bad.filter((b) => b.startsWith('看图见过掉头的路口')).length} 回`,
          ...bad.slice(0, 14),
          ...(outside.length ? [`城外的断头出错（④，只打印、不计数）${outside.length} 回：${outside.slice(0, 4).join('；')}`] : []),
          `（只打印，按格比）八个街口跑车流（只看位置朝向）：离玩家 ${GONE_NEAR} m 内消失 ${simGone} 辆${simGone ? '：' + sim.carGoneInView.at.slice(0, 6).map(([x, y]) => fmt(x, y)).join(' ') : ''}；汽车、公交掉头 ${simBack} 辆${simBack ? '：' + sim.carBack.at.slice(0, 6).map(([x, y]) => fmt(x, y)).join(' ') : ''}`,
          `（只打印，按格比）八个街口两轮车 ${CYCLE_BACK_T} s 内原地掉头 ${cyc} 次${cyc ? '：' + sim.cycleBack.at.slice(0, 6).map(([x, y]) => fmt(x, y)).join(' ') : ''}，其中来回掉头（一趟里第二次起）${sim.cycleShuttle.at.length} 次`,
          `城界施工围挡 ${hoards.length} 道，压在车行道上的 ${onLanes.length} 道${onLanes.length ? '：' + onLanes.slice(0, 6).join(' ') : ''}（甲批）`,
          `（只打印，转弯续项修完前不拦）路口转弯半径不到 ${TIGHT_R} m（量最后 ${TIGHT_RUN} m 转过的角度；甲批）：单放的车 ${tight.size} 个路口${tight.size ? '：' + [...tight.values()].sort((p, q) => p.r - q.r).slice(0, 8).map((t) => t.at).join('；') : ''}；八个街口跑车流 ${simTight} 辆（各种子 ${sim.carTight.bySeed.join('/')}）${simTight ? '：' + [...byJunction].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([j, n]) => `${j >= 0 ? fmt(graph.nodes[j].x, graph.nodes[j].y) : '?'}×${n}`).join(' ') : ''}`,
          `（只记录）单放的车转得比 ${TURN_RADIUS} m 半径急一下：路数据本身折线急折 ${kinks.size} 处（生成器的活，待办）${kinks.size ? '：' + [...kinks].slice(0, 4).join('；') : ''}；路口转角、节点处换车道 ${sharp.size} 处${sharp.size ? '：' + [...sharp].slice(0, 6).join('；') : ''}`,
          `（计数，暂不进拦的数，batchA5）八个街口跑车流里在路口里不等红灯、被别的车挡着停 ${JAM_T} s 以上的 ${sim.carJam.at.length} 辆（各种子 ${sim.carJam.bySeed.join('/')}）${sim.carJam.at.length ? '：' + sim.carJam.at.slice(0, 10).map(([x, y]) => fmt(x, y)).join(' ') : ''}`,
          `（计数，暂不进拦的数，batchA5）八个街口跑车流里两车（含两轮车，不算挤过死锁的 ghost）外框相交 ${OVERLAP_T} s 以上的 ${sim.carOverlap.at.length} 对（各种子 ${sim.carOverlap.bySeed.join('/')}）${sim.carOverlap.at.length ? '：' + sim.carOverlap.at.slice(0, 10).map(([x, y]) => fmt(x, y)).join(' ') : ''}`,
          `（只记录）八个街口跑车流里转弯比 ${TURN_RADIUS} m 半径还急的汽车、公交 ${sim.carYaw.at.length} 辆（路口急弯也算）`,
          `（只打印，转弯续项）八个街口跑车流里转弯时车身压上路缘、人行道的汽车、公交 ${sim.carKerb.at.length} 辆（各种子 ${sim.carKerb.bySeed.join('/')}）${sim.carKerb.at.length ? '：' + sim.carKerb.at.slice(0, 8).map(([x, y]) => fmt(x, y)).join(' ') : ''}`,
          ...[...sim.carBack.notes, ...sim.cycleBack.notes].slice(0, 8).map((n) => `（只打印，掉头的车在做什么）${n}`),
        ],
      };
    });
  }

  // ---------- 第 8 阶段：性能 ----------

  // F4 F7：出生点单帧耗时（渲染 30 帧取平均，读回一个像素让显卡做完）。只记录。
  await check('frame-ms', () => {
    const { renderer, scene, camera } = g;
    atSpawn();
    const gl = renderer.getContext(), pixel = new Uint8Array(4);
    scene.updateMatrixWorld();
    for (let i = 0; i < 5; i++) renderer.render(scene, camera);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const t0 = performance.now();
    for (let i = 0; i < 30; i++) renderer.render(scene, camera);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const ms = (performance.now() - t0) / 30;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    return { value: Math.round(ms * 10) / 10, detail: [`出生点（观前街），画布 ${size.x}×${size.y}，${renderer.info.render.calls} 次绘制、${(renderer.info.render.triangles / 1e6).toFixed(2)}M 三角形`] };
  });

  return results;
}

