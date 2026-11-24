import { RoadClass, RoadStandard, isPaved } from './types';
import type { GraphEdge, Leg, RoadGraph } from './roadGraph';
import type { Signals } from '../vehicles/signals';

// Which way each motor lane coming into a junction may go (ISSUES R49). One table for the arrows painted
// on the road (markings.ts), the lane signs over the approaches (laneSigns.ts) and the lane the traffic
// takes (traffic.ts), so the three always agree.
//
// At a signalled crossroads the lanes are marked as in Suzhou (凤凰街 at 十梓街, 百度全景 2020): the
// left lane turns left, the kerb lane goes straight on and turns right, the lanes between go straight;
// with four or more lanes the kerb lane only turns right, with five the two on the left turn left. The
// lane lines are solid for the last stretch before the stop line (导向车道), where nobody changes lane.
// Elsewhere nothing is painted, but drivers still turn left from the left lane and right from the kerb.

/** Where a lane may go, as bits. */
export const Move = { Left: 1, Straight: 2, Right: 4, U: 8 } as const;

/** Solid lane lines before a signalled stop line (导向车道线), at most (m). */
export const GUIDE = 30;
/** The painted arrow's length (m): 4.5 on streets up to 60 km/h (GB 5768.3). */
export const ARROW = 4.5;

/** A way through a junction: the legs taken (the last leaves it) and which way that is. */
export interface Route {
  legs: Leg[];
  move: number;
  /** Cosine between the heading in and out. */
  cos: number;
}

/** The lanes of an approach, left to right: their offsets (m, right of travel) and moves. */
export interface Approach {
  offsets: number[];
  masks: number[];
  /** Arrows on the road and solid lane lines before the stop line (a signalled junction's approach). */
  painted: boolean;
  /** Where the stop line is, from the junction end of the leg (m), and how long the solid lines run back from it. */
  stop: number;
  guide: number;
}

const tmp = [0, 0, 0, 0], tmp2 = [0, 0, 0, 0];

/** What cars use (traffic.ts allows). */
export const forCars = (e: GraphEdge): boolean => !e.gated && e.k <= RoadClass.Minor && e.w >= 4.5;

/**
 * Motor lane centres on an edge (m, right of travel), left to right, as painted (markings.ts): on a
 * one-way carriageway left of its non-motor lane and belt; on a two-way street right of the centre
 * line, one lane where a 小马路 has its non-motor lane painted off along the kerb.
 */
export function carLanes(e: GraphEdge): number[] {
  if (e.s === RoadStandard.Pedestrian && e.oneway) return [0];
  const out: number[] = [];
  if (e.oneway) {
    // (Left of the parking bays along its kerb, a one-way half of a street drawn together across a yellow line, B3.)
    // (Right of its belt where the belt runs along its left, a service road's: RoadData.vl.)
    const left = -e.w / 2 + (e.beltLeft ? e.belt : 0), width = e.w - e.fence - e.belt - (e.bays ? PARKING_BAY : 0);
    const n = laneCount(e, width);
    for (let i = 0; i < n; i++) out.push(left + ((i + 0.5) * width) / n);
  } else if (paintsBikeLanes(e)) {
    out.push((e.w / 2 - BIKE_LANE) / 2);
  } else if (e.bays) {
    // Inside the parking bays along the kerb (ISSUES R56).
    out.push((e.w / 2 - PARKING_BAY) / 2);
  } else {
    const half = e.w / 2, n = laneCount(e, half);
    for (let i = 0; i < n; i++) out.push(((i + 0.5) * half) / n);
  }
  return out;
}

/** Motor lanes each way across `width` m of carriageway: the street's own count (RoadData.ln, ISSUES R55), else by width. */
export const laneCount = (e: GraphEdge, width: number): number => e.lanes || Math.max(1, Math.floor(width / 3.2));

/** A two-way 小马路 wide enough to paint a non-motor lane off along each kerb, one motor lane each way inside them. */
export const paintsBikeLanes = (e: GraphEdge): boolean => !e.oneway && !e.bays && e.s === RoadStandard.Street && e.w >= BIKE_LANES_FROM && e.lanes <= 1;

/** A 小马路's non-motor lane, painted off along each kerb when its carriageway is this wide (markings.ts). */
export const BIKE_LANE = 2.25, BIKE_LANES_FROM = 10.5;
/** Depth (m) of a parking bay painted along the kerb (markings.ts), and how long each bay is (ISSUES R56). */
export const PARKING_BAY = 2.2, BAY_LENGTH = 6;

export const legKey = (leg: Leg): number => leg.edge.id * 2 + (leg.dir > 0 ? 1 : 0);

export class TurnLanes {
  private readonly routeCache = new Map<number, Route[]>();
  private readonly approachCache = new Map<number, Approach>();

  constructor(private readonly graph: RoadGraph, private readonly signals: Signals) {}

  /** Which way leaving `out` is, coming in along `inn`. */
  moveOf(inn: Leg, out: Leg): { move: number; cos: number } {
    this.graph.point(inn, inn.edge.line.length, 0, tmp);
    this.graph.point(out, 0, 0, tmp2);
    const cos = tmp[2] * tmp2[2] + tmp[3] * tmp2[3], cross = tmp[2] * tmp2[3] - tmp[3] * tmp2[2];
    const move = cos > 0.7 ? Move.Straight : cos < -0.75 ? Move.U : cross > 0 ? Move.Left : Move.Right;
    return { move, cos };
  }

  /**
   * The ways on for a car at the end of a leg. Through a signalled crossroads of several nodes (a dual
   * carriageway's) a way runs on across the short edges inside it to the edge that leaves it, and its
   * move is that edge's heading against the one coming in.
   */
  routes(leg: Leg): Route[] {
    const key = legKey(leg);
    let out = this.routeCache.get(key);
    if (out) return out;
    out = [];
    const node = this.graph.endNode(leg);
    const ix = this.signals.intersectionAt(node);
    const inside = ix >= 0 ? new Set(this.signals.intersections[ix].nodes) : null;
    const seen = new Set([node]);
    const walk = (n: number, prev: GraphEdge, legs: Leg[]) => {
      for (const id of this.graph.nodes[n].edges) {
        const e = this.graph.edges[id];
        if (e === prev || e.a === e.b || !forCars(e)) continue;
        const dir: 1 | -1 = e.a === n ? 1 : -1;
        if (e.oneway && e.oneway !== dir) continue;
        const next: Leg = { edge: e, dir }, far = this.graph.endNode(next);
        if (inside?.has(far)) {
          // On across the junction (a ring of short edges at some: 人民路 at 十梓街), never round it twice.
          if (!seen.has(far) && legs.length < 6) {
            seen.add(far);
            walk(far, e, [...legs, next]);
            seen.delete(far);
          }
        } else if (e !== leg.edge) out!.push({ legs: [...legs, next], ...this.moveOf(leg, next) });
      }
    };
    walk(node, leg.edge, []);
    // One way to each street out, the shortest across the junction: no going round its inner edges to come out
    // where a straighter way does. At 惠济桥 (广济路 and 清塘路 both dual carriageways, crossed when 丙1 cut the bridge,
    // ISSUES R88) a car in the left lane took a left that circled back across the junction, was put off it at the
    // turn back (backWay) and went right instead, from the left lane.
    const across = (r: Route) => r.legs.slice(0, -1).reduce((s, l) => s + l.edge.line.length, 0);
    const best = new Map<number, Route>();
    for (const r of out) {
      const k = legKey(r.legs[r.legs.length - 1]), b = best.get(k);
      if (!b || across(r) < across(b) - 1e-6) best.set(k, r);
    }
    out = out.filter((r) => best.get(legKey(r.legs[r.legs.length - 1])) === r);
    this.routeCache.set(key, out);
    return out;
  }

  /** The lanes of a leg as it comes to the node at its end, and which way each may go. */
  approach(leg: Leg): Approach {
    const key = legKey(leg);
    let ap = this.approachCache.get(key);
    if (ap) return ap;
    const e = leg.edge, L = e.line.length, node = this.graph.endNode(leg);
    const offsets = carLanes(e);
    let present = 0;
    for (const r of this.routes(leg)) present |= r.move;
    const ix = this.signals.intersectionAt(node);
    const from = leg.dir > 0 ? e.a : e.b;
    const signalled = ix >= 0 && !this.signals.intersections[ix].nodes.includes(from);
    const painted = signalled && !e.elevated && e.s !== null && !isPaved(e.s) && e.s !== RoadStandard.Lane && e.k <= RoadClass.Minor && e.w >= 6;
    const stop = this.graph.cut(node, L) + (signalled ? this.signals.stopBack(leg) : 0);
    const guide = painted ? Math.max(0, Math.min(GUIDE, L - stop - 8)) : 0;
    const masks = assign(offsets.length, present, signalled);
    ap = { offsets, masks, painted: painted && present !== 0, stop, guide };
    this.approachCache.set(key, ap);
    return ap;
  }
}

/**
 * Moves for n lanes, left to right, of those present. At a signal (strict) as the arrows are painted;
 * elsewhere any lane goes straight on and the outer ones turn too.
 */
export function assign(n: number, present: number, strict: boolean): number[] {
  const { Left: L, Straight: S, Right: R, U } = Move;
  const turnL = present & (L | U);
  let masks: number[];
  if (n === 1) masks = [present];
  else if (!strict) {
    masks = Array.from({ length: n }, (_, i) => S | (i === 0 ? L | U : 0) | (i === n - 1 ? R : 0));
  } else {
    masks = Array(n).fill(S);
    if (!(present & S)) {
      // No way straight on (a T): the left half turns left, the right half right.
      for (let i = 0; i < n; i++) masks[i] = i < n / 2 ? L | U : R;
      if (!turnL) masks.fill(R);
      if (!(present & R)) masks.fill(L | U);
    } else {
      if (present & L) {
        const k = n >= 5 ? 2 : 1;
        for (let i = 0; i < k; i++) masks[i] = L | U;
      } else if (turnL) masks[0] = S | U;
      if (present & R) masks[n - 1] = n >= 4 ? R : masks[n - 1] === S ? S | R : R;
      // Two lanes, left and right both: the kerb lane goes straight on and right.
      if (n === 2 && turnL && present & R) masks[1] = S | R;
    }
  }
  masks = masks.map((m) => m & present);
  // Every lane goes somewhere.
  for (let i = 0; i < n; i++) if (!masks[i]) masks[i] = present & S || present;
  return masks;
}

/**
 * The 导向箭头 for a lane's moves (turnLanes Move bits), in a frame along the lane (the same on the lane signs, laneSigns.ts): u from the tail (0)
 * to the tip (ARROW) toward the junction, v right of travel. Thick strokes and heads, after GB 5768.3's
 * shapes. Null for what isn't painted (one lane going all three ways).
 */
export function arrowGlyph(mask: number): { segs: number[][]; heads: number[][] } | null {
  const { Left: L, Straight: S, Right: R } = Move;
  // Straight, left and right only: no U-turn arrow (the user, R49), though the left lane may still turn back.
  mask &= L | S | R;
  if (mask === (L | S | R) || !mask) return null;
  const k = ARROW / 4.5;
  const segs: number[][] = [], heads: number[][] = [];
  // [u0, v0, u1, v1] strokes; [u, v, du, dv, length, width] heads (base centre, direction).
  const W = 0.22;
  if (mask & S) {
    segs.push([0, 0, 3.0, 0]);
    heads.push([3.0, 0, 1, 0, 1.5, 0.75]);
  } else segs.push([0, 0, mask & (L | R) ? 2.3 : 2.1, 0]);
  for (const [bit, side] of [[L, -1], [R, 1]] as const) {
    if (!(mask & bit)) continue;
    const at = mask & S ? 1.3 : 2.2;
    segs.push([at - 0.1, 0, at + 0.6, side * 0.5]);
    heads.push([at + 0.6, side * 0.5, 0.6, side * 0.8, 1.2, 0.75]);
  }
  return { segs: segs.map((s) => [s[0] * k, s[1], s[2] * k, s[3], W]), heads: heads.map((h) => [h[0] * k, h[1], h[2], h[3], h[4] * k, h[5]]) };
}
