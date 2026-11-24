// The lanes paved on to the walls (丙3, ISSUES R91; 用户 11-24): WorldData.laneAprons, strips beside the 小巷 too narrow
// for pavements and the 老巷 whose houses and walls stand back from where the lane's surface ends, paved on to them
// (scripts/lib/laneWalls.mjs laneAprons decides where). Each strip lies along one piece of the lane's line (between two
// of its vertices) on one side: from where the lane's own surface ends (`inner`) out to the walls, its outer edge given
// as points [s m along the line, r m out from its middle], straight between them, square steps at the house corners.
// ground.ts draws an asphalt lane's concrete band out to the walls on them (its asphalt keeps its width), pavedStreets.ts
// a brick lane's bricks and an old lane's setts; terrain.ts stands people and wheels on them at the lane's height; the
// carriageway, its traffic and its parking are not on them.
import { RoadStandard, standardOf, type RoadData, type WorldData } from './types';
import { APRON } from './surfaceLevels';

/** ground.ts EDGE_BAND: the concrete band a narrow lane meets the walls with. */
const BAND = 0.3;

/** A strip: road, side (1 left of the line's direction, -1 right), its piece of the line and its outer edge. */
export interface LaneApron {
  road: number;
  side: 1 | -1;
  /** The segment of the road's line it lies along. */
  seg: number;
  /** Metres along the line where the strip starts and ends, and where its segment starts and how long that is. */
  s0: number;
  s1: number;
  from: number;
  len: number;
  /** Where the lane's own surface ends (m from its middle): a brick lane's bricks, else its apron. */
  inner: number;
  /** The outer edge: [fraction along the segment, m out from the middle] each, in order along it. */
  pts: [number, number][];
}

/** Where a lane's own surface ends and its strip starts (scripts/lib/laneWalls.mjs apronInner). */
export const apronInner = (r: RoadData): number => r.w / 2 + (r.hb || r.hs ? APRON - BAND : APRON);

/** Whether the strip is an asphalt lane's (a concrete band to the walls), not bricks or setts. */
export const asphaltApron = (r: RoadData): boolean => !r.hb && !r.hs && standardOf(r) !== RoadStandard.OldLane;

/**
 * How far an asphalt lane's concrete runs on past its own band at most (m): the band with it 1.5 m at most, as wide as
 * the walls are near (用户 11-24: a narrow band, 0.5–1.5 m by how far the wall is). The strips keep the walls' true
 * reach; past this a lane whose houses stand further back keeps its bare ground behind the band, as before.
 */
export const ASPHALT_REACH = 1.5 - BAND;

/** A strip's outer edge as drawn (m out at [f, r]): an asphalt lane's no further than ASPHALT_REACH past `inner`. */
export const apronOuter = (world: WorldData, a: LaneApron): ((f: number, r: number) => number) =>
  asphaltApron(world.roads[a.road]) ? (_f, r) => Math.min(r, a.inner + ASPHALT_REACH) : (_f, r) => r;

const missing: LaneApron[] = [];
const cache = new WeakMap<WorldData, LaneApron[]>();
const miterCache = new WeakMap<RoadData, number[]>();

/** The strips of `world` (none on a map without them). */
export function laneAprons(world: WorldData): LaneApron[] {
  const A = world.laneAprons;
  if (!A?.length) return missing;
  const hit = cache.get(world);
  if (hit) return hit;
  const out: LaneApron[] = [];
  for (let i = 0; i + 2 < A.length; ) {
    const road = A[i], side = A[i + 1] > 0 ? 1 : -1, n = A[i + 2], at = i + 3;
    i = at + n * 2;
    const r = world.roads[road];
    if (!r || n < 2) continue;
    const p = r.p, s0 = A[at], s1 = A[at + (n - 1) * 2], mid = (s0 + s1) / 2;
    let cum = 0, seg = 0, L = 0;
    for (let k = 0; k + 3 < p.length; k += 2) {
      L = Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]);
      seg = k / 2;
      if (mid <= cum + L || k + 4 >= p.length) break;
      cum += L;
    }
    if (L < 1e-6) continue;
    const pts: [number, number][] = [];
    for (let k = 0; k < n; k++) pts.push([Math.min(Math.max((A[at + k * 2] - cum) / L, 0), 1), A[at + k * 2 + 1]]);
    out.push({ road, side, seg, s0, s1, from: cum, len: L, inner: apronInner(r), pts });
  }
  cache.set(world, out);
  return out;
}

/** Per-vertex offset vectors of a road's line, mitered as meshBuilder.ts ribbonEdges has them (to the left). */
function miters(r: RoadData): number[] {
  const hit = miterCache.get(r);
  if (hit) return hit;
  const p = r.p, n = p.length / 2, out: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = p[i * 2], z = p[i * 2 + 1], pi = Math.max(i - 1, 0), ni = Math.min(i + 1, n - 1);
    let tx0 = x - p[pi * 2], tz0 = z - p[pi * 2 + 1], tx1 = p[ni * 2] - x, tz1 = p[ni * 2 + 1] - z;
    const l0 = Math.hypot(tx0, tz0) || 1, l1 = Math.hypot(tx1, tz1) || 1;
    tx0 /= l0; tz0 /= l0; tx1 /= l1; tz1 /= l1;
    if (i === 0) { tx0 = tx1; tz0 = tz1; }
    if (i === n - 1) { tx1 = tx0; tz1 = tz0; }
    let mx = tx0 + tx1, mz = tz0 + tz1;
    const ml = Math.hypot(mx, mz) || 1;
    mx /= ml; mz /= ml;
    const px = -mz, pz = mx, sc = 1 / Math.max(px * -tz1 + pz * tx1, 0.35);
    out.push(px * sc, pz * sc);
  }
  miterCache.set(r, out);
  return out;
}

/** The map point `l` m out on the strip's side at fraction f along its segment. */
export function apronPoint(world: WorldData, a: LaneApron, f: number, l: number, out: number[] = [0, 0]): number[] {
  const p = world.roads[a.road].p, m = miters(world.roads[a.road]), i = a.seg, o = l * a.side;
  out[0] = p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * f + (m[i * 2] + (m[i * 2 + 2] - m[i * 2]) * f) * o;
  out[1] = p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * f + (m[i * 2 + 1] + (m[i * 2 + 3] - m[i * 2 + 1]) * f) * o;
  return out;
}

/**
 * The strip's ring between l0 and l1 out (each a function of the point's [f, r]; by default from `inner` to the outer
 * edge): the inner points in order, then the outer ones back.
 */
export function apronRing(world: WorldData, a: LaneApron, l0: (f: number, r: number) => number = () => a.inner, l1: (f: number, r: number) => number = (_f, r) => r): number[] {
  const q = [0, 0], inner: number[] = [], outer: number[] = [];
  for (const [f, r] of a.pts) {
    apronPoint(world, a, f, l0(f, r), q); inner.push(q[0], q[1]);
    apronPoint(world, a, f, l1(f, r), q); outer.push(q[0], q[1]);
  }
  for (let k = outer.length - 2; k >= 0; k -= 2) inner.push(outer[k], outer[k + 1]);
  return inner;
}

/**
 * The strip's quads between l0 and l1 out (functions of [f, r] as apronRing's), one between each two points of its
 * edge that are apart along it: [f0, f1, inner0, inner1 (map x, y), outer1, outer0], the steps (two points at one f) none.
 */
export function apronQuads(world: WorldData, a: LaneApron, l0: (f: number, r: number) => number, l1: (f: number, r: number) => number): { f0: number; f1: number; ring: number[] }[] {
  const out: { f0: number; f1: number; ring: number[] }[] = [], q = [0, 0];
  for (let k = 0; k + 1 < a.pts.length; k++) {
    const [fa, ra] = a.pts[k], [fb, rb] = a.pts[k + 1];
    if (fb - fa < 1e-6) continue;
    const ring: number[] = [];
    for (const [f, l] of [[fa, l0(fa, ra)], [fb, l0(fb, rb)], [fb, l1(fb, rb)], [fa, l1(fa, ra)]]) { apronPoint(world, a, f, l, q); ring.push(q[0], q[1]); }
    out.push({ f0: fa, f1: fb, ring });
  }
  return out;
}

/** Each lane's strips' stretches (m along its line, each side), for what is drawn under them to stop there. */
export function apronSpans(world: WorldData): Map<RoadData, { side: 1 | -1; s0: number; s1: number }[]> {
  const out = new Map<RoadData, { side: 1 | -1; s0: number; s1: number }[]>();
  for (const a of laneAprons(world)) {
    const r = world.roads[a.road];
    (out.get(r) ?? out.set(r, []).get(r)!).push({ side: a.side, s0: a.s0, s1: a.s1 });
  }
  return out;
}
