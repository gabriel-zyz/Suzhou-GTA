import * as THREE from 'three';
import { BuildingStyle, Front, RoadStandard, TREE_STRIDE, type WorldData } from './types';
import type { RoadGraph } from './roadGraph';
import type { Terrain } from './terrain';
import type { Shops } from './shops';
import { BoxGrid } from './boxGrid';

// What the old town's people keep along the foot of their walls (ISSUES B273; art-style 943「门口停电瓶车」and its
// 5289 sample with pots and an e-bike; the panoramas 仓街-2 and pj_commons_28: pots and an old chair by a door, a bike
// against the whitewash, a bucket and a mop, polystyrene boxes of greens): on the lanes (小巷, 老巷) only, against the
// traditional houses' walls, a few to a house and about one stretch in three left bare. Never in a doorway: the doors
// are painted into the facades by a hash the GPU works out (buildings.ts facadeHash), which script cannot follow, so
// the things stand only where no door is drawn in any of a bay's four looks (the doors are within 0.10–0.70 of a 3.6 m
// bay seen from outside; at the bays' joins there is never one). Never in the carriageway: every corner of a thing is
// clear of it by the measure scripts/invariants.mjs keeps (lib/parkedCar.mjs carriageways, SEAM 0.3 m), with room to
// spare; nor on a pavement, in the water, on a bridge, against a pole, a tree, a parked vehicle or anything else solid.
// Each is solid (WallCollider.addSolid): people and cars stop against it as against a wall (it is not knocked about).
// The dice are by position (dice-by-position): taking a house away leaves the rest as they were.
//
// `?rclutter=0`: none (and none in the walls' colliders either).

const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
export const CLUTTER_ON = params.get('rclutter') !== '0';
/** How many of the stretches where a thing could stand get one (?rclutterk, 0–1). */
const SHARE = params.has('rclutterk') ? Number(params.get('rclutterk')) : 0.6;

export const ClutterKind = { Pots: 0, Foam: 1, Stool: 2, Mop: 3, Bike: 4, EBike: 5, Chair: 6 } as const;
export type ClutterKind = (typeof ClutterKind)[keyof typeof ClutterKind];

/** Each kind's half length along the wall, its depth out from it, its height (m) and how often it is picked. */
const SIZE: Record<ClutterKind, { half: number; depth: number; top: number; weight: number; variants: number }> = {
  [ClutterKind.Pots]: { half: 0.46, depth: 0.4, top: 0.9, weight: 0.27, variants: 3 },
  [ClutterKind.Foam]: { half: 0.5, depth: 0.42, top: 0.55, weight: 0.13, variants: 2 },
  [ClutterKind.Stool]: { half: 0.2, depth: 0.4, top: 0.45, weight: 0.1, variants: 3 },
  [ClutterKind.Mop]: { half: 0.32, depth: 0.36, top: 1.3, weight: 0.12, variants: 2 },
  [ClutterKind.Bike]: { half: 0.86, depth: 0.42, top: 1.05, weight: 0.13, variants: 2 },
  // (An e-bike is no picture: it is parked, world.vehicles, rideable like the town's others; its footprint here.)
  [ClutterKind.EBike]: { half: 0.92, depth: 0.82, top: 1.15, weight: 0.17, variants: 1 },
  [ClutterKind.Chair]: { half: 0.28, depth: 0.5, top: 0.85, weight: 0.08, variants: 1 },
};

/** How the placing went (for tuning; the last plan's): stretches looked at by front, and why each kind was turned away. */
export const CLUTTER_STATS = { stretches: [0, 0, 0], skipped: 0, tooShort: 0, carriageway: 0, solid: 0, nearby: 0 };

export interface ClutterItem {
  kind: ClutterKind;
  variant: number;
  /** Where its middle meets the wall (map), the wall's direction (left to right seen from the lane) and out from it. */
  x: number;
  y: number;
  ux: number;
  uy: number;
  nx: number;
  ny: number;
  /** The ground's height there. */
  z: number;
  /** The building and its wall edge it stands against; how far along that edge its middle is, its half length; the edge's front (Front). */
  building: number;
  edge: number;
  at: number;
  half: number;
  front: number;
}

/**
 * Whether a thing stands in a doorway (scripts/invariants.mjs 巷子杂物挡门): its length along the wall over one of the
 * wall's door stretches (doorStretches, the facade shader's door bands at their widest), or on a wall with a shop's
 * opening. The reason, or null.
 */
export function clutterInDoor(world: WorldData, shops: { onWall(b: number, e: number): unknown[] | undefined }, it: ClutterItem): string | null {
  const b = world.buildings[it.building];
  if (!b) return '没有这栋楼';
  if (shops.onWall(it.building, it.edge)?.length) return '靠在有店面的墙上';
  const n = b.p.length / 2, j = (it.edge + 1) % n;
  const len = Math.hypot(b.p[j * 2] - b.p[it.edge * 2], b.p[j * 2 + 1] - b.p[it.edge * 2 + 1]);
  for (const [d0, d1] of doorStretches(len, it.front)) if (it.at + it.half > d0 && it.at - it.half < d1) return `压着门的范围 ${d0.toFixed(1)}–${d1.toFixed(1)} m（墙长 ${len.toFixed(1)} m，东西在 ${(it.at - it.half).toFixed(1)}–${(it.at + it.half).toFixed(1)} m）`;
  return null;
}

/** What the placing needs of the town (main.ts and src/dev/nodeWorld.ts hand in the same). */
export interface ClutterContext {
  graph: RoadGraph;
  terrain: Terrain;
  pavements: { contains(x: number, y: number): boolean };
  belts: { contains(x: number, y: number): boolean };
  shops: Shops;
  /** Whether something solid other than the host wall comes within r of (x, y) (WallCollider.solidNear). */
  solidNear: (x: number, y: number, r: number, skip: (ax: number, ay: number, bx: number, by: number) => boolean) => boolean;
  /** (Tuning: told why a building's wall took nothing.) */
  why?: (building: number, edge: number, reason: string) => void;
}

/** A well-mixed number 0..1 by a map point (to the decimetre) and a key: by position, not by the house's index. */
export function clutterDice(x: number, y: number, key: number): number {
  let h = Math.imul(Math.round(x * 10) ^ 0x27d4eb2d, 0x85ebca6b) ^ Math.imul(Math.round(y * 10) + 0x165667b1, 0xc2b2ae35) ^ Math.imul(key + 0x7f4a7c15, 0x9e3779b1);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** The carriageway as invariants.mjs measures it (lib/parkedCar.mjs carriageways): (x, y) more than `margin` in from its edge. */
function inCarriageway(graph: RoadGraph, belts: ClutterContext['belts'], x: number, y: number, margin: number): boolean {
  if (belts.contains(x, y)) return false;
  let hit = false;
  graph.forEachNear(x, y, 16, (e, _s, d) => {
    if (hit) return;
    const s = e.s;
    const car = e.k <= 2 && !e.elevated && (s === null || s <= RoadStandard.Lane || (e.k < 2 && s === RoadStandard.Pedestrian));
    if (!car) return;
    const half = s === RoadStandard.Pedestrian && e.oneway ? Math.min(e.w / 2, 3) : e.w / 2;
    if (d < half - margin) hit = true;
  });
  return hit;
}

/** How far in from the carriageway's edge a corner may reach (invariants allow SEAM 0.3 m; this keeps 0.1 m spare). */
const CARRIAGEWAY_MARGIN = 0.2;
/** The same for a parked e-bike's outline (invariants: a two-wheeler within TWO_WHEEL_KERB 0.7 + 0.2 m of the edge is parked along the kerb). */
const EBIKE_MARGIN = 0.75;
/** The stretches at each join of two 3.6 m bays (and in from the wall's ends) where no door is drawn, as shares of a bay. */
const BAY = 3.6;

/**
 * The doorless stretches of a traditional house's wall, [t0, t1] in metres from its start (seen from outside, left to
 * right): at each join of two bays, and in from the ends. A street front's doors (TradHouseGround: 0.30–0.70 and
 * 0.10–0.375 of a bay) leave 0.74 … 1.08 of each join; a side wall's (TradBlankGround: 0.36–0.64) 0.70 … 1.30.
 */
export function doorlessStretches(len: number, front: number): [number, number][] {
  const bays = Math.max(1, Math.round(len / BAY)), w = len / bays;
  const [before, after] = front === Front.Street ? [0.26, 0.08] : [0.3, 0.3];
  const out: [number, number][] = [];
  out.push([0.35, Math.min(after, 0.3) * w]);
  for (let j = 1; j < bays; j++) out.push([(j - before) * w, (j + after) * w]);
  out.push([len - before * w, len - 0.35]);
  return out.filter(([a, b]) => b - a > 0.3);
}

/** The doors' stretches of a wall (the complement's worst case), for the check: [t0, t1] each. */
export function doorStretches(len: number, front: number): [number, number][] {
  const bays = Math.max(1, Math.round(len / BAY)), w = len / bays;
  const out: [number, number][] = [];
  for (let k = 0; k < bays; k++) out.push(front === Front.Street ? [(k + 0.1) * w, (k + 0.7) * w] : [(k + 0.36) * w, (k + 0.64) * w]);
  return out;
}

/** The houses whose walls take things: traditional, low, plain dwellings (not halls, temples, landmarks, 仿古 rows or empty houses). */
const takes = (b: WorldData['buildings'][number]): boolean => b.s === BuildingStyle.Traditional && !b.lf && b.n == null && !b.tg && !b.rp && !b.wt && !b.vc && b.h <= 12;

/**
 * Plans the things along the lanes' walls: their places and their colliders ([x0, y0, x1, y1, top] each, as
 * WallCollider.addSolid takes). Pure: no meshes; src/dev/nodeWorld.ts calls it as main.ts does.
 */
export function planLaneClutter(world: WorldData, ctx: ClutterContext): { items: ClutterItem[]; colliders: number[]; parked: number[] } {
  const items: ClutterItem[] = [], colliders: number[] = [], parked: number[] = [];
  if (!CLUTTER_ON) return { items, colliders, parked };
  const { graph, terrain, pavements, belts, shops } = ctx;
  const veh = world.vehicles ?? [], trees = world.trees ?? [];
  // (The town's trees and parked vehicles in a grid, asked a little wide and tested as before: the same answers, ISSUES
  // F28; scanning every tree and vehicle for every spot tried was 2.6 s of the loading.)
  const vehGrid = new BoxGrid(16), treeGrid = new BoxGrid(16);
  for (let i = 0; i + 4 < veh.length; i += 5) vehGrid.add(veh[i], veh[i + 1], veh[i], veh[i + 1]);
  for (let i = 0; i + TREE_STRIDE - 1 < trees.length; i += TREE_STRIDE) treeGrid.add(trees[i], trees[i + 1], trees[i], trees[i + 1]);
  const vehicleHit = (v: ArrayLike<number>, i: number, x: number, y: number, r: number) => {
    const two = v[i + 3] === 1 || v[i + 3] === 3;
    return Math.hypot(v[i] - x, v[i + 1] - y) < r + (two ? 1.0 : 2.6);
  };
  const nearVehicle = (x: number, y: number, r: number) => {
    for (const id of vehGrid.near(x, y, r + 2.7)) if (vehicleHit(veh, id * 5, x, y, r)) return true;
    for (let i = 0; i + 4 < parked.length; i += 5) if (vehicleHit(parked, i, x, y, r)) return true;
    return false;
  };
  const nearTree = (x: number, y: number, r: number) => {
    for (const id of treeGrid.near(x, y, r + 0.65)) { const i = id * TREE_STRIDE; if (Math.hypot(trees[i] - x, trees[i + 1] - y) < r + 0.55) return true; }
    return false;
  };
  const kinds = Object.keys(SIZE).map(Number) as ClutterKind[];
  const weightSum = kinds.reduce((s: number, k) => s + SIZE[k].weight, 0);
  world.buildings.forEach((b, bi) => {
    if (!takes(b)) { ctx.why?.(bi, -1, 'takes'); return; }
    const fronts = new Map<number, number>();
    for (let i = 0; i + 1 < (b.fr?.length ?? 0); i += 2) fronts.set(b.fr![i], b.fr![i + 1]);
    const n = b.p.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = b.p[i * 2], ay = b.p[i * 2 + 1], bx = b.p[j * 2], by = b.p[j * 2 + 1];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 2.6) { ctx.why?.(bi, i, 'short'); continue; }
      const front = fronts.get(i) ?? Front.None;
      if (front === Front.Shop || shops.onWall(bi, i)?.length) { ctx.why?.(bi, i, 'shop'); continue; }
      const ux = (bx - ax) / len, uy = (by - ay) / len, nx = uy, ny = -ux;
      // On a lane: a 小巷 or 老巷 within 3 m of the wall's middle, out in front of it; none where a stone street or a
      // pedestrian street (平江路, 观前街: the landmarks, built from their panoramas) is within 15 m.
      // (Or facing a lane across an open yard: many of the old town's back lanes open out between the houses, their
      // walls 5–10 m off the lane's line (lane1, lane2): within w/2 + 9 m, the lane nearer 4 m further out.)
      const mx = (ax + bx) / 2 + nx * 1.2, my = (ay + by) / 2 + ny * 1.2;
      let lane = false, landmark = false;
      const laneEdge = (e: { s?: number | null; elevated?: boolean }) => (e.s === RoadStandard.Lane || e.s === RoadStandard.OldLane) && !e.elevated;
      graph.forEachNear(mx, my, 15, (e, _s, d) => {
        if (e.s === RoadStandard.Stone || e.s === RoadStandard.Pedestrian) landmark = true;
        else if (laneEdge(e) && d < e.w / 2 + 2.2) lane = true;
        else if (laneEdge(e) && d < e.w / 2 + 9) {
          let further = Infinity;
          graph.forEachNear(mx + nx * 4, my + ny * 4, 15, (f, _t, d2) => { if (f === e) further = Math.min(further, d2); });
          if (further < d - 3) lane = true;
        }
      });
      if (!lane || landmark) { ctx.why?.(bi, i, landmark ? 'landmark' : 'nolane'); continue; }
      // (The host wall itself is not something in the way: a segment lying along its line.)
      const along = (px: number, py: number) => Math.abs((px - ax) * nx + (py - ay) * ny) < 0.08;
      const skip = (x0: number, y0: number, x1: number, y1: number) => along(x0, y0) && along(x1, y1);
      for (const [t0, t1] of doorlessStretches(len, front)) {
        const cx0 = ax + ux * (t0 + t1) / 2, cy0 = ay + uy * (t0 + t1) / 2;
        CLUTTER_STATS.stretches[front]++;
        if (clutterDice(cx0, cy0, 1) > SHARE) { CLUTTER_STATS.skipped++; continue; }
        // The kind, from those that fit the stretch, by their weights.
        let pick = clutterDice(cx0, cy0, 2) * weightSum, kind = ClutterKind.Pots as ClutterKind;
        for (const k of kinds) { pick -= SIZE[k].weight; if (pick <= 0) { kind = k; break; } }
        // (Where the chosen kind does not fit, something smaller now and then: a short stretch by a corner mostly bare.)
        const tries: ClutterKind[] = SIZE[kind].half * 2 <= t1 - t0 + 0.05 || clutterDice(cx0, cy0, 7) < 0.45 ? [kind, ClutterKind.Pots, ClutterKind.Mop] : [kind];
        for (const k of tries) {
          const sz = SIZE[k];
          if (sz.half * 2 > t1 - t0 + 0.05) { if (k === kind) CLUTTER_STATS.tooShort++; continue; }
          // Pushed to one end of the stretch or the other, or in its middle.
          const slack = t1 - t0 - sz.half * 2, at = t0 + sz.half + Math.max(0, slack) * clutterDice(cx0, cy0, 3);
          const x = ax + ux * at, y = ay + uy * at;
          // (An e-bike's outline may reach further in: a two-wheeler along the kerb is parked where the old town parks
          // them, invariants' TWO_WHEEL_KERB 0.7 m, the user 11-08.)
          if (!fits(x, y, ux, uy, nx, ny, sz.half, sz.depth, k === ClutterKind.EBike ? EBIKE_MARGIN : CARRIAGEWAY_MARGIN)) { if (k === kind) CLUTTER_STATS.carriageway++; continue; }
          if (ctx.solidNear(x + nx * (sz.depth / 2 + 0.04), y + ny * (sz.depth / 2 + 0.04), Math.max(sz.half, sz.depth / 2) + 0.12, skip)) { if (k === kind) CLUTTER_STATS.solid++; continue; }
          if (nearVehicle(x, y, sz.half) || nearTree(x, y, sz.half)) { if (k === kind) CLUTTER_STATS.nearby++; continue; }
          if (k === ClutterKind.EBike) {
            // Nose one way or the other along the wall; its middle 0.42 m out (the body 0.1–0.75 m from the wall).
            const fwd = clutterDice(x, y, 5) < 0.5 ? 1 : -1;
            parked.push(x + nx * 0.42, y + ny * 0.42, Math.atan2(uy * fwd, ux * fwd), 1, Math.floor(clutterDice(x, y, 6) * 8));
            break;
          }
          const variant = Math.floor(clutterDice(x, y, 4) * sz.variants);
          // (Standing on the lane's surface as drawn: it runs on to the wall's foot (surfaceLevels APRON), where heightAt
          // can give the bare ground a few centimetres under it — the pots stood 9 cm sunk in it, B273 review. The
          // highest of the foot and the footprint's middle, if no more than a kerb's step apart.)
          const zFoot = terrain.heightAt(x + nx * 0.2, y + ny * 0.2), zMid = terrain.heightAt(x + nx * sz.depth * 0.6, y + ny * sz.depth * 0.6);
          const z = zMid > zFoot && zMid - zFoot < 0.15 ? zMid : zFoot;
          items.push({ kind: k, variant, x, y, ux, uy, nx, ny, z, building: bi, edge: i, at, half: sz.half, front });
          // Its footprint's outline, out from the wall by its depth.
          const c = (s: number, d: number): [number, number] => [x + ux * s * sz.half + nx * d, y + uy * s * sz.half + ny * d];
          const pts = [c(-1, 0.02), c(1, 0.02), c(1, sz.depth), c(-1, sz.depth)];
          for (let q = 0; q < 4; q++) colliders.push(...pts[q], ...pts[(q + 1) % 4], sz.top);
          break;
        }
      }
    }
  });
  return { items, colliders, parked };

  /** Every corner and the middle of the outer edge clear of the carriageway, off any pavement, ashore and off any bridge. */
  function fits(x: number, y: number, ux: number, uy: number, nx: number, ny: number, half: number, depth: number, margin: number): boolean {
    for (const [s, d] of [[-1, depth + 0.03], [1, depth + 0.03], [0, depth + 0.03], [-1, 0.1], [1, 0.1]]) {
      const px = x + ux * s * half + nx * d, py = y + uy * s * half + ny * d;
      if (inCarriageway(graph, belts, px, py, margin) || pavements.contains(px, py) || terrain.inWater(px, py) || terrain.deckAt(px, py)) return false;
    }
    // Nor narrowing a kerbed pavement that runs short of the wall: its walkers keep 0.8 m more (a back lane has none).
    for (const s of [-1, 0, 1]) if (pavements.contains(x + ux * s * half + nx * (depth + 0.8), y + uy * s * half + ny * (depth + 0.8))) return false;
    return true;
  }
}

// ----- drawing -----

type Part = THREE.BufferGeometry;
const C = (hex: string) => new THREE.Color(hex);

/** A geometry painted one colour (non-indexed, with a colour attribute), moved by `m`. */
function paint(g: THREE.BufferGeometry, color: THREE.Color, m?: THREE.Matrix4): Part {
  const out = (g.index ? g.toNonIndexed() : g);
  if (m) out.applyMatrix4(m);
  out.deleteAttribute('uv');
  const n = out.getAttribute('position').count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = color.r; col[i * 3 + 1] = color.g; col[i * 3 + 2] = color.b; }
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
const T = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
/** A cylinder from a to b (local metres: x along the wall, y up, z out from it). */
function bar(a: THREE.Vector3, b: THREE.Vector3, r: number, color: THREE.Color, sides = 6): Part {
  const len = a.distanceTo(b), g = new THREE.CylinderGeometry(r, r, len, sides, 1, true);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return paint(g, color, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function box(w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.Color): Part {
  return paint(new THREE.BoxGeometry(w, h, d), color, T(x, y + h / 2, z));
}
/** A tapered open-topped pot or bucket of radii rb (foot) to rt (rim), its soil or water `fill` down from the rim. */
function pot(rb: number, rt: number, h: number, x: number, z: number, color: THREE.Color, fill: THREE.Color | null, sides = 10): Part[] {
  const parts = [paint(new THREE.CylinderGeometry(rt, rb, h, sides, 1, true), color, T(x, h / 2, z)),
    paint(new THREE.CircleGeometry(rb, sides).rotateX(-Math.PI / 2), color.clone().multiplyScalar(0.6), T(x, 0.005, z)),
    // (The rim's lip, a hand's width darker inside.)
    paint(new THREE.CylinderGeometry(rt * 0.94, rt * 0.94 - (rt - rb) * 0.15, h * 0.15, sides, 1, true), color.clone().multiplyScalar(0.45), T(x, h * 0.925, z))];
  if (fill) parts.push(paint(new THREE.CircleGeometry(rt * 0.93, sides).rotateX(-Math.PI / 2), fill, T(x, h * 0.86, z)));
  return parts;
}
/**
 * A leafy plant (a 绿萝, a 发财树 seedling, a pot of mint): stems from the soil fanning out, each with leaves along
 * it, single leaves as folded diamonds, nodding outward and down with their weight; lighter on top, darker and a
 * little yellowed underneath where the light doesn't get. `r` across and `h` tall, its foot at (x, y, z).
 */
function plant(r: number, h: number, x: number, y: number, z: number, seed: number, greens: string[]): Part[] {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pos: number[] = [], col: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, k: THREE.Color, kb: THREE.Color) => {
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    col.push(kb.r, kb.g, kb.b, k.r, k.g, k.b, k.r, k.g, k.b);
  };
  const stems = 5 + Math.floor(rnd() * 4);
  const leafLen = Math.max(0.045, r * 0.42);
  for (let k = 0; k < stems; k++) {
    const a = rnd() * 6.28, out = r * (0.35 + rnd() * 0.65), up = h * (0.55 + rnd() * 0.45);
    const ca = Math.cos(a), sa = Math.sin(a);
    const leaves = 3 + Math.floor(rnd() * 4);
    for (let j = 0; j < leaves; j++) {
      // Along the stem's arc: up first, then out (a quarter-ellipse), each leaf off it at the node.
      const t = (j + 0.6) / (leaves + 0.2), th = t * Math.PI / 2;
      const px = x + ca * out * (1 - Math.cos(th)), pz = z + sa * out * (1 - Math.cos(th)), py = y + up * Math.sin(th);
      const la = a + (j % 2 ? 0.9 : -0.9) + (rnd() - 0.5) * 0.8, droop = -0.15 - rnd() * 0.55 - t * 0.25;
      const L = leafLen * (0.7 + rnd() * 0.5) * (1 - 0.25 * t), W = L * (0.32 + rnd() * 0.14);
      const dir = V(Math.cos(la) * Math.cos(droop), Math.sin(droop), Math.sin(la) * Math.cos(droop));
      const side = V(-Math.sin(la), 0, Math.cos(la));
      const base = V(px, py, pz), tip = base.clone().addScaledVector(dir, L);
      // The midrib a little up, the halves folded down from it.
      const mid = base.clone().addScaledVector(dir, L * 0.42).add(V(0, W * 0.25, 0));
      const l = mid.clone().addScaledVector(side, W).add(V(0, -W * 0.35, 0)), rr = mid.clone().addScaledVector(side, -W).add(V(0, -W * 0.35, 0));
      const lit = 0.72 + 0.45 * (py - y) / h + rnd() * 0.15;
      const c = C(greens[Math.floor(rnd() * greens.length)]).multiplyScalar(lit), cb = c.clone().multiplyScalar(0.62);
      tri(base, mid, l, c, cb); tri(mid, tip, l, c, c);
      tri(base, rr, mid, c, cb); tri(mid, rr, tip, c, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return [g];
}
/** Thin upright blades (scallions, garlic shoots): `n` of them in a bed `w` by `d`. */
function blades(n: number, w: number, d: number, h: number, x: number, y: number, z: number, seed: number, color: string): Part[] {
  const parts: Part[] = [];
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < n; k++) {
    const px = x + (rnd() - 0.5) * w, pz = z + (rnd() - 0.5) * d, hh = h * (0.6 + rnd() * 0.5);
    parts.push(bar(V(px, y, pz), V(px + (rnd() - 0.5) * 0.08, y + hh, pz + (rnd() - 0.5) * 0.08), 0.006, C(color).multiplyScalar(0.75 + rnd() * 0.4), 3));
  }
  return parts;
}
function wheel(x: number, y: number, z: number, r: number, color: THREE.Color, tyre = 0.022): Part[] {
  const parts = [paint(new THREE.TorusGeometry(r, tyre, 5, 18), color, T(x, y, z))];
  // Spokes, a few, as thin bars.
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI;
    parts.push(bar(V(x - Math.cos(a) * r, y - Math.sin(a) * r, z), V(x + Math.cos(a) * r, y + Math.sin(a) * r, z), 0.0025, C('#8a8c8e'), 3));
  }
  return parts;
}

/** The geometries of each kind's looks (local: x along the wall, y up, z out from it; the wall at z = 0). */
function shapes(kind: ClutterKind, v: number): Part[] {
  const out: Part[] = [];
  switch (kind) {
    case ClutterKind.Pots: {
      // Glazed and terracotta pots, a plastic one; green things in them, one dry.
      const sets = [
        [[0.13, 0.17, 0.3, -0.28, '#9a5a3c'], [0.1, 0.13, 0.22, 0.02, '#7d4a33'], [0.15, 0.2, 0.34, 0.3, '#3d4a52']],
        [[0.16, 0.2, 0.32, -0.22, '#a86a48'], [0.09, 0.12, 0.2, 0.2, '#5b6e3e'], [0.08, 0.1, 0.16, 0.38, '#b9b2a4']],
        [[0.12, 0.16, 0.28, -0.32, '#8b5034'], [0.12, 0.16, 0.28, -0.02, '#8b5034'], [0.17, 0.22, 0.36, 0.28, '#6b2e24']],
      ][v];
      sets.forEach(([rb, rt, h, x, col], k) => {
        const zz = 0.06 + (rt as number) + (k === 1 ? 0.06 : 0);
        out.push(...pot(rb as number, rt as number, h as number, x as number, zz, C(col as string), C('#3a2f26')));
        if (!(v === 1 && k === 2)) out.push(...plant((rt as number) * 2.1, 0.25 + (h as number) * 1.2, x as number, (h as number) * 0.86, zz, 1000 + v * 37 + k * 11, ['#4f6b2e', '#3e5a28', '#6a7f3a', '#58712f']));
      });
      break;
    }
    case ClutterKind.Foam: {
      // White polystyrene boxes, a little grimy, greens or scallions growing in them; one on a brick.
      const n = v === 0 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const x = n === 2 ? (k - 0.5) * 0.52 : 0, y0 = v === 1 ? 0.12 : 0;
        if (v === 1) out.push(box(0.24, 0.12, 0.11, -0.15, 0, 0.2, C('#7b5a48')), box(0.24, 0.12, 0.11, 0.15, 0, 0.2, C('#7b5a48')));
        const col = C('#dcdad2').multiplyScalar(0.92 + 0.06 * k);
        out.push(box(0.5, 0.04, 0.36, x, y0, 0.22, col));
        // Its four walls, open at the top.
        out.push(box(0.5, 0.24, 0.035, x, y0, 0.06, col), box(0.5, 0.24, 0.035, x, y0, 0.38, col), box(0.035, 0.24, 0.36, x - 0.23, y0, 0.22, col), box(0.035, 0.24, 0.36, x + 0.23, y0, 0.22, col));
        out.push(box(0.43, 0.01, 0.29, x, y0 + 0.19, 0.22, C('#3b3027')));
        if ((k + v) % 2 === 0) out.push(...blades(34, 0.4, 0.26, 0.28, x, y0 + 0.2, 0.22, 77 + k, '#5f8a3a'));
        else out.push(...plant(0.36, 0.2, x, y0 + 0.19, 0.22, 91 + k, ['#5d7d34', '#4b6c2d', '#6f8c3b']));
      }
      break;
    }
    case ClutterKind.Stool: {
      // A low plastic stool (red, blue) or an old timber one; a basin on the plastic one now and then.
      const col = C(['#a8322e', '#2f5d8a', '#6e4a2e'][v]), wood = v === 2;
      const h = wood ? 0.32 : 0.28, z = 0.22;
      out.push(box(0.3, 0.03, 0.26, 0, h - 0.03, z, col));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(box(0.03, h - 0.03, 0.03, sx * 0.12, 0, z + sz * 0.1, col.clone().multiplyScalar(0.85)));
      if (v === 0) out.push(...pot(0.13, 0.19, 0.09, 0.0, z, C('#c9c3b8'), C('#8d8f86'), 12).map((g) => g.applyMatrix4(T(0, h, 0))));
      break;
    }
    case ClutterKind.Mop: {
      // A plastic bucket, the mop leant against the wall beside it, its head on the ground; a broom with it on the second.
      const col = C(v ? '#2f6aa0' : '#c2463a');
      out.push(...pot(0.12, 0.15, 0.28, -0.12, 0.18, col, C('#5d6466')));
      // The handle from the ground 0.25 m out to the wall 1.3 m up.
      out.push(bar(V(0.18, 0.1, 0.24), V(0.24, 1.3, 0.03), 0.014, C('#b8b2a2')));
      out.push(paint(new THREE.ConeGeometry(0.14, 0.24, 9, 1, true), C('#9c958a'), T(0.18, 0.12, 0.24)));
      if (v) {
        out.push(bar(V(0.3, 0.08, 0.2), V(0.33, 1.22, 0.04), 0.012, C('#a08a5c')));
        out.push(paint(new THREE.ConeGeometry(0.11, 0.3, 8, 1, true).scale(1.6, 1, 0.5), C('#b49a5e'), T(0.3, 0.13, 0.2)));
      }
      break;
    }
    case ClutterKind.Bike: {
      // An old black or green upright bike (二八大杠), leant on the wall: two wheels, the diamond frame, a carrier.
      const frame = C(v ? '#2f4a3a' : '#1f2124'), z = 0.22, r = 0.33, lean = new THREE.Matrix4().makeRotationX(-0.1);
      const p: Part[] = [];
      p.push(...wheel(-0.56, r, z, r, C('#141414')), ...wheel(0.56, r, z, r, C('#141414')));
      const bb = V(-0.05, 0.3, z), seat = V(-0.2, 0.86, z), head = V(0.42, 0.9, z), rearHub = V(-0.56, r, z), frontHub = V(0.56, r, z);
      p.push(bar(bb, seat, 0.017, frame), bar(seat, head, 0.016, frame), bar(bb, head, 0.018, frame), bar(bb, rearHub, 0.012, frame), bar(seat, rearHub, 0.012, frame), bar(head, frontHub, 0.014, frame));
      p.push(bar(V(-0.2, 0.86, z), V(-0.22, 0.96, z), 0.012, C('#888a8c')), box(0.22, 0.05, 0.12, -0.24, 0.96, z, C('#2a2624')));
      // (The handlebars turned in to the wall, as a bike leant on one has them.)
      p.push(bar(V(0.42, 0.9, z), V(0.4, 1.02, z), 0.012, C('#9a9c9e')), bar(V(0.28, 1.02, z - 0.18), V(0.52, 1.02, z + 0.17), 0.011, C('#9a9c9e')));
      p.push(box(0.36, 0.02, 0.14, -0.5, 0.72, z, C('#5a5c5e')));
      for (const g of p) out.push(g.applyMatrix4(lean));
      break;
    }
    case ClutterKind.EBike: {
      // A scooter-shaped e-bike (电瓶车) parked along the wall: its plastic shell, the seat, small wheels, a basket; one
      // with a windshield quilt (挡风被) on the handlebars, as the old town's are half the year.
      const shell = C(['#e6e4de', '#7a1f24', '#2c3d55'][v]), z = 0.36;
      out.push(...wheel(-0.6, 0.23, z, 0.2, C('#151515'), 0.045), ...wheel(0.62, 0.23, z, 0.2, C('#151515'), 0.045));
      out.push(box(0.92, 0.24, 0.34, -0.12, 0.34, z, shell));
      out.push(box(0.5, 0.07, 0.3, -0.18, 0.62, z, C('#1d1c1b')));
      out.push(box(0.12, 0.5, 0.3, 0.42, 0.28, z, shell.clone().multiplyScalar(0.92)));
      out.push(box(0.38, 0.04, 0.28, 0.22, 0.3, z, C('#2a2a2a')));
      out.push(bar(V(0.5, 0.55, z), V(0.56, 1.0, z), 0.02, C('#3a3a3a')), bar(V(0.56, 1.0, z - 0.3), V(0.56, 1.0, z + 0.3), 0.014, C('#2a2a2a')));
      out.push(box(0.26, 0.2, 0.3, 0.72, 0.78, z, C('#2d2f31')));
      if (v === 1) out.push(paint(new THREE.BoxGeometry(0.06, 0.62, 0.66), C('#2b3e6b'), T(0.6, 0.82, z)));
      break;
    }
    case ClutterKind.Chair: {
      // An old bamboo-and-timber chair put out by the door.
      const col = C('#8c6a3e'), z = 0.25;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(box(0.035, sz < 0 ? 0.85 : 0.42, 0.035, sx * 0.2, 0, z + sz * 0.17, col.clone().multiplyScalar(0.8)));
      out.push(box(0.44, 0.04, 0.38, 0, 0.42, z, col), box(0.44, 0.3, 0.025, 0, 0.55, z - 0.17, col.clone().multiplyScalar(0.9)));
      break;
    }
  }
  return out;
}

function merge(parts: Part[]): THREE.BufferGeometry {
  let n = 0;
  for (const p of parts) n += p.getAttribute('position').count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const p of parts) {
    if (!p.getAttribute('normal')) p.computeVertexNormals();
    pos.set(p.getAttribute('position').array as Float32Array, o * 3);
    nor.set(p.getAttribute('normal').array as Float32Array, o * 3);
    col.set(p.getAttribute('color').array as Float32Array, o * 3);
    o += p.getAttribute('position').count;
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

/**
 * The things drawn: one BatchedMesh for the whole town (one draw, each thing frustum-culled on its own and hidden
 * beyond `reach` by main.ts's DistanceCull); Lambert in vertex colours, each a shade of its own; the lamps' light on
 * them after dark (`lamp`: lampLight.ts withLampLight).
 */
export function buildLaneClutter(items: ClutterItem[], lamp?: (shader: THREE.WebGLProgramParametersWithUniforms) => void): THREE.BatchedMesh | null {
  if (!items.length) return null;
  const geos = new Map<string, THREE.BufferGeometry>();
  for (const it of items) {
    const key = `${it.kind}/${it.variant}`;
    if (!geos.has(key)) geos.set(key, merge(shapes(it.kind, it.variant)));
  }
  let verts = 0;
  for (const g of geos.values()) verts += g.getAttribute('position').count;
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  if (lamp) material.onBeforeCompile = lamp;
  material.customProgramCacheKey = () => 'lane-clutter';
  const mesh = new THREE.BatchedMesh(items.length, verts, 0, material);
  // (Opaque: no sorting of the instances by depth each pass.)
  mesh.sortObjects = false;
  const ids = new Map<string, number>();
  for (const [key, g] of geos) ids.set(key, mesh.addGeometry(g));
  const m = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(), c = new THREE.Color();
  for (const it of items) {
    const i = mesh.addInstance(ids.get(`${it.kind}/${it.variant}`)!);
    X.set(it.ux, 0, -it.uy);
    Z.set(it.nx, 0, -it.ny);
    m.makeBasis(X, Y, Z).setPosition(it.x, it.z, -it.y);
    mesh.setMatrixAt(i, m);
    // Each a shade of its own: lighter or darker, a touch warmer or cooler, as weather and wear leave them.
    const k = 0.84 + clutterDice(it.x, it.y, 9) * 0.26, w = (clutterDice(it.x, it.y, 10) - 0.5) * 0.08;
    mesh.setColorAt(i, c.setRGB(k * (1 + w), k, k * (1 - w)));
  }
  for (const g of geos.values()) g.dispose();
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.sortObjects = false;
  mesh.computeBoundingSphere();
  mesh.name = 'lane-clutter';
  return mesh;
}

/**
 * The dark under and behind each thing where the sky can't get in (B273 review: the foam boxes and stools in the shade
 * looked to float, the sun's shadow being the only dark they had): a soft patch on the ground a little beyond its
 * footprint, darkest at the wall's foot and under the thing, fading out into the lane. One instanced quad each, drawn
 * over the ground (multiplied, no depth written). `?rclutterao=0`: none.
 */
export const CLUTTER_AO = params.get('rclutterao') !== '0';
const AO_DARK = Number(params.get('rclutteraok') ?? 0.55);
export function buildClutterShadows(items: ClutterItem[]): THREE.InstancedMesh | null {
  const list = items.filter((it) => it.kind !== ClutterKind.EBike);
  if (!CLUTTER_AO || !list.length) return null;
  // The patch's shading, on the quad's 0–1 (u along the wall, v out from it): an ellipse round the footprint, darker
  // against the wall (v = 0) where the wall's foot shuts out half the sky as well.
  const S = 64, data = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const u = ((i + 0.5) / S) * 2 - 1, v = (j + 0.5) / S;
    // (A squircle round the footprint, solid over most of it and soft at its rim, as under a parked car, Undershadows.)
    const r = Math.pow(Math.abs(u) ** 4 + Math.abs((v - 0.42) / 0.58) ** 4, 0.25);
    const core = (1 - THREE.MathUtils.smoothstep(r, 0.45, 1)) ** 1.4, wall = Math.max(0, 1 - v / 0.3) ** 2 * Math.max(0, 1 - Math.abs(u) ** 6);
    const a = Math.min(1, core * 0.8 + wall * 0.35);
    const k = (j * S + i) * 4;
    data[k] = data[k + 1] = data[k + 2] = 0;
    data[k + 3] = Math.round(255 * a);
  }
  const tex = new THREE.DataTexture(data, S, S);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
  const material = new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: tex, transparent: true, opacity: AO_DARK, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  material.alphaMap!.colorSpace = THREE.NoColorSpace;
  // (The alpha map reads green; the patch's alpha written there too.)
  for (let k = 0; k < S * S; k++) data[k * 4 + 1] = data[k * 4 + 3];
  // A flat quad, u along x, v out along +z from the wall at z = 0.
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
  // (PlaneGeometry rotated: its v runs from far (z = 1) to near; turned so v = 0 is at the wall.)
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - uv.getY(k));
  const mesh = new THREE.InstancedMesh(geo, material, list.length);
  const m = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3();
  list.forEach((it, i) => {
    const sz = SIZE[it.kind];
    X.set(it.ux, 0, -it.uy).multiplyScalar(2 * it.half + 0.24);
    Z.set(it.nx, 0, -it.ny).multiplyScalar(sz.depth + 0.22);
    m.makeBasis(X, Y, Z).setPosition(it.x, it.z + 0.008, -it.y);
    mesh.setMatrixAt(i, m);
  });
  mesh.renderOrder = 1;
  mesh.computeBoundingSphere();
  mesh.name = 'lane-clutter-ao';
  return mesh;
}
