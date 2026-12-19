import * as THREE from 'three';
import { RoadClass, RoadStandard, TREE_STRIDE, TreeKind, standardOf, type VergeData, type VergeRaw } from './types';
import { vergesOf } from './vergeData';
import { MeshBuilder, addFlatPolygon, v3, type Surface } from './meshBuilder';
import { FACADE_LAYOUT, Facade, HEDGE_GAIN } from './facadeAtlas';
import { SegmentGrid } from './segmentGrid';
import { PAVEMENT_TOP, SURFACE_Y, VERGE_ASPHALT_Y, VERGE_Y } from './surfaceLevels';
import { REAL_GREENS, REAL_HEDGE, drift, hedgeSolid, registerHedge, type HedgeBlock } from './realGreens';
import type { GraphEdge, Leg, RoadGraph } from './roadGraph';
import type { Terrain } from './terrain';

// Raised pavements (人行道) along the streets: a granite kerb a hand's
// breadth above the carriageway, then grey granite paving out to the
// shopfronts, with the yellow tactile strip (盲道) along the main roads.
// Where a divided road's two carriageways run close together the strip
// between them becomes a kerbed median planted with a low hedge. Pavements
// stop where the cross streets' carriageways begin; at the corners between
// two streets the paving wraps round on a curved kerb. People stand on them
// (heightAt), and the geometry goes into the building chunks, which share
// the facade atlas material.

/** Height of the pavement above the street, as people and vehicles stand on it. */
export const KERB_HEIGHT = 0.15;
/** Drawn height of the paving: the road ribbons sit 0.07-0.13 m up, the pavement a kerb above them. */
const TOP = PAVEMENT_TOP;
const KERB = 0.24;
/** The row of kerbstones along a lawn behind a pavement or its paving (WorldData.verges). */
const VERGE_KERB = 0.12;
const SIDEWALK_BAY = FACADE_LAYOUT[Facade.Sidewalk].bay;
const STONE_BAY = FACADE_LAYOUT[Facade.Stone].bay;
const HEDGE_BAY = FACADE_LAYOUT[Facade.Hedge].bay;
const UP = new THREE.Vector3(0, 1, 0);
const TINT = {
  paving: new THREE.Color('#ffffff'),
  kerb: new THREE.Color('#f4f2ec'),
  // (Darker than the top, and its lower half darker still, the gutter's grime and the contact shadow: ISSUES B100.)
  face: new THREE.Color('#c4c1b8'),
  faceFoot: new THREE.Color('#6a6862'),
  back: new THREE.Color('#bdb9ae'),
  tactile: new THREE.Color('#d9b23a'),
  hedge: new THREE.Color('#47672f'),
  hedgeTop: new THREE.Color('#567a39'),
  soil: new THREE.Color('#5d5040'),
};
/** The median hedges' colours, raised to make up for the leaf texture's grey (facadeAtlas). */
// (?real=1: the darker olive the planted belts' hedges take there, realGreens.ts REAL_HEDGE.)
const HEDGE_SIDE = (REAL_GREENS ? REAL_HEDGE.hedge : TINT.hedge).clone().multiplyScalar(HEDGE_GAIN), HEDGE_TOP = (REAL_GREENS ? REAL_HEDGE.hedgeTop : TINT.hedgeTop).clone().multiplyScalar(HEDGE_GAIN);

/**
 * Pavement width (m) by road standard (docs/road-standard.md): 3.4 m along a 大马路, 2.6 m along a
 * 小马路, 1.2 m along a lane 5.5 m wide or more; none along narrower lanes, pedestrian and stone
 * streets, which are paved to the walls. Only the first two are wide enough for the tactile strip.
 */
export function walkWidth(e: { k: RoadClass; w: number; s?: RoadStandard | null; nw?: boolean | 1 }): number {
  if (e.nw) return 0;
  const s = e.s === undefined ? standardOf(e as { k: RoadClass }) : e.s;
  if (s === RoadStandard.Main) return 3.4;
  if (s === RoadStandard.Street) return 2.6;
  if (s === RoadStandard.Lane && e.w >= 5.5) return 1.2;
  return 0;
}

/** Whether the point is within `r` of the polyline. */
function nearLine(p: ArrayLike<number>, x: number, y: number, r: number): boolean {
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (y - p[i + 1]) * dy) / l2));
    if (Math.hypot(p[i] + dx * t - x, p[i + 1] + dy * t - y) < r) return true;
  }
  return false;
}

/** Street trees that stand in tree pits (树池) when they grow on a pavement. */
const PIT_TREES = new Set<number>([TreeKind.Plane, TreeKind.PlaneStreet, TreeKind.Camphor, TreeKind.CamphorStreet, TreeKind.Ginkgo, TreeKind.GinkgoGoldStreet, TreeKind.Osmanthus]);
const PIT = 1.2;

interface Piece {
  /** Corners: kerb and outer edge at the start and end of the piece. */
  k0: number[]; o0: number[]; k1: number[]; o1: number[];
  width: number;
  median: boolean;
  /** First / last piece of its run: the ends get a kerb face. */
  first: boolean;
  last: boolean;
}

export class Pavements {
  private readonly grid = new SegmentGrid(16);
  private readonly half: number[] = [];
  private readonly pieces: Piece[] = [];
  private readonly corners: number[][] = [];
  private readonly cornerGrid = new SegmentGrid(16);
  private maxHalf = 0;
  private readonly isMedian: boolean[] = [];
  /** Per registered piece: does it start / end its run? Interior joints get a small overlap so seams aren't holes. */
  private readonly opensRun: boolean[] = [];
  private readonly closesRun: boolean[] = [];
  /** Where pedestrian crossings cut through the medians (set once the crossings are known). */
  private gap: (x: number, y: number) => boolean = () => false;
  /** WorldData.trees, for the tree pits. */
  private trees: number[] = [];

  constructor(private readonly graph: RoadGraph, private readonly terrain: Terrain) {
    const a = [0, 0, 0, 0], b = [0, 0, 0, 0];
    // A point on some other carriageway than e's.
    const onOther = (x: number, y: number, e: GraphEdge) => {
      let hit = false;
      graph.forEachNear(x, y, 14, (o, _s, dist) => {
        if (o !== e && o.k <= RoadClass.Minor && !o.elevated && dist < o.w / 2 + 0.3) hit = true;
      });
      return hit;
    };
    // A point well inside some other 大马路 or 小马路's carriageway (not its kerb seam): no pavement goes there, junction node or
    // not (a lane crossing the far half of a divided road, where the graph has no node: invariants.mjs, T34). A lane's
    // mouth isn't one: the pavement carries on across it as it always has.
    const inOther = (x: number, y: number, e: GraphEdge) => {
      let hit = false;
      graph.forEachNear(x, y, 14, (o, _s, dist) => {
        if (!hit && o !== e && o.road !== e.road && o.k <= RoadClass.Minor && !o.elevated && (o.s === null || o.s < RoadStandard.Lane) && dist < o.w / 2 - 0.3) hit = true;
      });
      return hit;
    };
    // A street whose own line doubles back on itself (a vertex turning over 135°, the generator's spike test that the
    // late-added roads missed: 无名34 #2925 at (127.0,585.1), red7 批二): there a side's pavement, set off along the fold,
    // lies on the street's own carriageway further along; it goes, as over any other street's (inOther). Only such
    // edges: on an ordinary bend the inside pieces overlapping the kerb a little are how it has always been (B161).
    const folded = (e: GraphEdge) => {
      const p = e.line.pts;
      for (let i = 2; i + 3 < p.length; i += 2) {
        const ax = p[i] - p[i - 2], ay = p[i + 1] - p[i - 1], bx = p[i + 2] - p[i], by = p[i + 3] - p[i + 1];
        if (ax * bx + ay * by < Math.cos((135 * Math.PI) / 180) * Math.hypot(ax, ay) * Math.hypot(bx, by)) return true;
      }
      return false;
    };
    const inSelf = (x: number, y: number, e: GraphEdge) => {
      let hit = false;
      graph.forEachNear(x, y, e.w, (o, _s, dist) => { if (o === e && dist < o.w / 2 - 0.3) hit = true; });
      return hit;
    };
    /** Ends of pavement runs at junction nodes, by node: where each street's pavement stops on each side. */
    const ends = new Map<number, { e: GraphEdge; side: number; t: number; width: number; out: boolean }[]>();
    /** Ends of pavement runs where a street goes on in the next edge (no junction there), by node. */
    const joins = new Map<number, { e: GraphEdge; side: number; t: number; width: number; out: boolean }[]>();
    const joinAt = (node: number, end: { e: GraphEdge; side: number; t: number; width: number; out: boolean }) => {
      if (!joins.has(node)) joins.set(node, []);
      joins.get(node)!.push(end);
    };
    const leg: Leg = { edge: null as unknown as GraphEdge, dir: 1 };
    for (const e of graph.edges) {
      if (e.elevated || e.a === e.b || terrain.cutHeightAt(e.line.pts[0], e.line.pts[1]) !== null) continue;
      const walk = walkWidth(e);
      if (!walk) continue;
      // (Nor inside a junction, between a divided cross street's carriageways: RoadGraph.insideJunction, R88.)
      if (graph.insideJunction(e)) continue;
      leg.edge = e;
      // None on a low slab footbridge (平江河's, a half-metre rise in steps, B238): it is steps and slabs from side to side,
      // and the pieces on land at its ends stood out past its corners as raised slabs (积庆桥, b238 pj-jiqing, B239).
      graph.point(leg, e.line.length / 2, 0, a);
      if (terrain.decks.some((d) => d.plateau && d.rise < 1 && nearLine(d.line.pts, a[0], a[1], 0.5))) continue;
      const fold = folded(e);
      const onRoad = (x: number, y: number) => inOther(x, y, e) || (fold && inSelf(x, y, e));
      const L = e.line.length, half = e.w / 2;
      // A junction where only paved streets come in from the side (观前街 into 人民路) has no corners to
      // close the gap: the pavement carries straight on across their mouths (R38).
      const stops = (node: number) => {
        if (!graph.isJunction(node)) return false;
        if (graph.pavedAcross(node, e).length) return true;
        graph.point({ edge: e, dir: e.a === node ? 1 : -1 }, 0, 0, a);
        return graph.nodes[node].edges.some((id) => {
          const o = graph.edges[id];
          if (o === e || o.k > RoadClass.Minor || o.elevated) return false;
          graph.point({ edge: o, dir: o.a === node ? 1 : -1 }, 0, 0, b);
          return Math.abs(a[2] * b[3] - a[3] * b[2]) > 0.2 || a[2] * b[2] + a[3] * b[3] > 0;
        });
      };
      const j0 = stops(e.a), j1 = stops(e.b);
      for (const side of [1, -1] as const) {
        // Flower boxes down the middle stand on the asphalt: no median there.
        if (e.median === 3 && side === -e.oneway) continue;
        // Each side stops short of the streets that cross it there: on the far side of a T it carries on (R46).
        // (A lane's pavements stop short of a paved street it crosses, whose paving runs across its mouth: R38.)
        const p0 = j0 ? graph.clearance(e.a, e, half + walk, 0.2, true, side, half) : 0, p1 = L - (j1 ? graph.clearance(e.b, e, half + walk, 0.2, true, side, half) : 0);
        if (p1 - p0 < 1) continue;
        // Stations: every polyline vertex, plus every 6 m, so pieces can be dropped where they'd stand in water.
        const st = [p0, p1];
        for (const s of e.line.cum) if (s > p0 + 0.05 && s < p1 - 0.05) st.push(s);
        for (let s = p0 + 6; s < p1 - 1; s += 6) st.push(s);
        st.sort((p, q) => p - q);
        // Where it runs onto another street's carriageway, a station every metre, so only the metres on it go.
        for (let i = st.length - 2; i >= 0; i--) {
          let near = false;
          for (const s of [st[i], (st[i] + st[i + 1]) / 2, st[i + 1]]) for (const o of [0.3, walk]) {
            graph.point(leg, s, side * (half + o), a);
            if (!near && onRoad(a[0], a[1])) near = true;
          }
          if (!near) continue;
          const add: number[] = [];
          for (let s = st[i] + 1; s < st[i + 1] - 0.3; s += 1) add.push(s);
          st.splice(i + 1, 0, ...add);
        }
        let runStart = -1;
        let runWidth = 0, runMedian = false;
        const push = (node: number, end: { e: GraphEdge; side: number; t: number; width: number; out: boolean }) => {
          if (!ends.has(node)) ends.set(node, []);
          ends.get(node)!.push(end);
        };
        const flush = (endT: number, endIndex: number) => {
          if (runStart < 0) return;
          this.emitRun(e, side, st, runStart, endIndex, runWidth, runMedian);
          if (!runMedian && !verge) {
            if (runStart === 0 && j0) push(e.a, { e, side, t: p0, width: runWidth, out: true });
            if (endT >= p1 - 1e-6 && j1) push(e.b, { e, side, t: p1, width: runWidth, out: false });
          }
          if (!runMedian) {
            if (runStart === 0 && !j0) joinAt(e.a, { e, side, t: p0, width: runWidth, out: true });
            if (endT >= p1 - 1e-6 && !j1) joinAt(e.b, { e, side, t: p1, width: runWidth, out: false });
          }
          runStart = -1;
        };
        // A green verge (干将路's river side) gets only its kerbstones, and no corners.
        const verge = e.verge && side === -e.oneway;
        for (let i = 0; i + 1 < st.length; i++) {
          const sm = (st[i] + st[i + 1]) / 2;
          // How far across is clear: a median if another carriageway is close by, a pavement otherwise.
          let width = verge ? KERB + 0.02 : walk, median = false;
          for (const g of verge ? [] : [0.5, 1.0, 1.6, 2.4, 3.2, 4.2]) {
            graph.point(leg, sm, side * (half + g), a);
            if (onOther(a[0], a[1], e)) {
              if (g < walk + 1) { median = g <= 4.2; width = Math.max(0.2, (g - 0.3) / 2); }
              break;
            }
          }
          graph.point(leg, sm, side * (half + width / 2), b);
          // (Over 乐桥 the deck carries the pavement across.)
          let crosses = false;
          for (const s of [st[i], sm, st[i + 1]]) for (const o of [0.3, width - 0.2]) {
            graph.point(leg, s, side * (half + o), a);
            if (!crosses && onRoad(a[0], a[1])) crosses = true;
          }
          const ok = !crosses && (terrain.walkwayAt(b[0], b[1]) || (!terrain.inWater(b[0], b[1]) && !terrain.deckAt(b[0], b[1]) && terrain.cutHeightAt(b[0], b[1]) === null)) && (median ? width >= 0.25 : true);
          if (runStart >= 0 && (!ok || Math.abs(width - runWidth) > 0.3 || median !== runMedian)) flush(st[i], i);
          if (ok && runStart < 0) { runStart = i; runWidth = width; runMedian = median; }
        }
        flush(st[st.length - 1], st.length - 1);
      }
    }
    // Where a street goes on in the next edge round a bend (its way cut there, R70), each edge's run ends square, which
    // left a wedge of bare ground on the outside of the bend (凤凰街 (376,-215)): a piece from one end to the other fills it.
    for (const [node, list] of joins) {
      if (graph.nodes[node].edges.length !== 2) continue;
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const A = list[i], B = list[j];
        // The same side of the street: going away from the node, one's right is the other's left.
        if (A.e === B.e || A.side * (A.out ? 1 : -1) !== -B.side * (B.out ? 1 : -1) || Math.abs(A.width - B.width) > 0.3) continue;
        const P = (it: typeof A, o: number) => this.graph.point({ edge: it.e, dir: 1 }, it.t, it.side * o, [0, 0, 0, 0]);
        const ha = A.e.w / 2, hb = B.e.w / 2, width = Math.min(A.width, B.width);
        const k0 = P(A, ha), o0 = P(A, ha + width), k1 = P(B, hb), o1 = P(B, hb + width);
        // (Only the outside of a bend opens; on the inside the two runs already overlap.)
        const gk = Math.hypot(k1[0] - k0[0], k1[1] - k0[1]), go = Math.hypot(o1[0] - o0[0], o1[1] - o0[1]);
        if (go < 0.05 || go <= gk || go > 4) continue;
        this.pieces.push({ k0, o0, k1, o1, width, median: false, first: false, last: false });
        const m0 = P(A, ha + width / 2), m1 = P(B, hb + width / 2);
        this.register(m0[0], m0[1], m1[0], m1[1], width / 2, false);
      }
    }
    // Corners: between two streets meeting at a junction, the pavements of the facing sides join round a curved kerb.
    for (const [node, list] of ends) {
      const n = graph.nodes[node];
      // Direction away from the node of each end, and which side of it the pavement is on.
      const items = list.map((it) => {
        graph.point({ edge: it.e, dir: it.out ? 1 : -1 }, it.out ? 0 : it.e.line.length, 0, a);
        // Leaving the node: travel direction away from it.
        const away = it.out ? 1 : -1;
        graph.point({ edge: it.e, dir: away }, Math.min(2, it.e.line.length / 2), 0, b);
        const ang = Math.atan2(b[1] - n.y, b[0] - n.x);
        // Side relative to the away direction: positive = right of travel away from the node.
        return { ...it, ang, awaySide: it.side * away };
      });
      // (The two sides of one street leave at the same angle: its right side first, so that going round, its left
      // side and the next street's right side, which make a corner, come one after the other. The order they were
      // listed in had half the corners missing, a square notch of bare ground at each: ISSUES R46.)
      items.sort((p, q) => p.ang - q.ang || q.awaySide - p.awaySide);
      for (let i = 0; i < items.length; i++) {
        const A = items[i], B = items[(i + 1) % items.length];
        // Going counter-clockwise from A to B, the corner lies left of A (away) and right of B.
        if (A.awaySide !== -1 || B.awaySide !== 1 || A.e === B.e) continue;
        let gap = B.ang - A.ang;
        if (gap <= 0) gap += Math.PI * 2;
        if (gap > Math.PI * 0.95 || gap < 0.35) continue;
        this.addCorner(A, B);
      }
    }
    this.findRamps();
  }

  /**
   * The ramps (沿街不留裸地 第二轮, 用户 12-19 清荫路巷口): a run's end with nothing raised ahead of it (a lane's mouth, a
   * corner without a kerbed corner, the pavement stopping short of a street) slopes down to what is ahead over its last
   * RAMP m, instead of standing there as a 0.27 m block with a square face. Not a median's end (a crossing cut through an
   * island), nor one at the water or a bridge's deck (the bank and the deck have their own edges), nor the green verge's
   * kerbstones. The piece drawn is cut back to the ramp's top; people stand on the slope (Terrain.addPads sl).
   */
  readonly ramps: { k: number[]; o: number[]; kt: number[]; ot: number[]; yb: number; pc?: Piece; first?: boolean }[] = [];
  /** Ramps steeper than 1:8 (a short piece leaves no room for more), counted for the checks. */
  steepRamps = 0;
  private findRamps(): void {
    // (?ramps=0: the square ends as before, for shooting the old look side by side.)
    if (typeof location !== 'undefined' && /[?&]ramps=0\b/.test(location.search)) return;
    // (About 1:12 as built kerb ramps are, 1:8 at the steepest where the piece is short; 第三轮, was 1.2 m, about 1:7.)
    const SLOPE = 12, STEEP = 8, pads: { ring: number[]; y: number; sl: number[] }[] = [];
    const lerp = (p: number[], q: number[], f: number) => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
    for (const pc of this.pieces) {
      if (pc.median || pc.width < 0.6) continue;
      const len = Math.hypot(pc.k1[0] - pc.k0[0], pc.k1[1] - pc.k0[1]);
      if (len < 0.8) continue;
      // (Both ends measured on the piece as it was, and cut after: the second end's ramp was laid on the piece already cut
      // by the first, with the first's share of it, and the two overlapped, (425,580) 第三轮.)
      const K0 = pc.k0, K1 = pc.k1, O0 = pc.o0, O1 = pc.o1, both = pc.first && pc.last, cut: (() => void)[] = [];
      for (const first of [true, false]) {
        if (first ? !pc.first : !pc.last) continue;
        const k = first ? K0 : K1, o = first ? O0 : O1, kk = first ? K1 : K0, oo = first ? O1 : O0;
        const dx = (k[0] - kk[0]) / len, dy = (k[1] - kk[1]) / len;
        // Ahead: 0.4 m on, across the band; anything raised there (the next piece, a corner) and it's a joint.
        let free = true, foot = 0;
        for (const f of [0.15, 0.5, 0.85]) {
          const m = lerp(k, o, f), x = m[0] + dx * 0.4, y = m[1] + dy * 0.4;
          if (this.contains(x, y) || this.terrain.inWater(x, y) || this.terrain.deckAt(x, y)) { free = false; break; }
          foot = Math.max(foot, this.terrain.roadSurfaceAt(x, y));
        }
        if (!free) continue;
        const drop = Math.max(0.05, TOP - (foot + 0.012));
        const r = Math.min(SLOPE * drop, len * (both ? 0.45 : 0.85));
        if (r < STEEP * drop - 0.01) this.steepRamps++;
        const kt = lerp(k, kk, r / len), ot = lerp(o, oo, r / len);
        const yb = foot + 0.012;
        this.ramps.push({ k, o, kt, ot, yb, pc, first });
        cut.push(first ? () => { pc.k0 = kt; pc.o0 = ot; pc.first = false; } : () => { pc.k1 = kt; pc.o1 = ot; pc.last = false; });
        const mt = lerp(kt, ot, 0.5), mb = lerp(k, o, 0.5);
        // (The ring a few cm past the foot and the sides, so its edges don't leave a seam to stand in.)
        const e = 0.04, nx = o[0] - k[0], ny = o[1] - k[1], nl = Math.hypot(nx, ny) || 1, sx = (nx / nl) * e, sy = (ny / nl) * e;
        pads.push({ ring: [kt[0] - sx, kt[1] - sy, k[0] - sx + dx * e, k[1] - sy + dy * e, o[0] + sx + dx * e, o[1] + sy + dy * e, ot[0] + sx, ot[1] + sy], y: TOP, sl: [mt[0], mt[1], mb[0], mb[1], TOP, yb] });
      }
      for (const f of cut) f();
    }
    this.terrain.addPads(pads);
  }

  private corner(e: GraphEdge, out: boolean, t: number, offset: number, outv: number[]): number[] {
    // Point on edge e at distance t (in its a→b frame), offset to the right of travel away from the node.
    const away = out ? 1 : -1;
    return this.graph.point({ edge: e, dir: away }, out ? t : e.line.length - t, offset, outv);
  }

  private addCorner(A: { e: GraphEdge; t: number; width: number; out: boolean }, B: { e: GraphEdge; t: number; width: number; out: boolean }): void {
    const ha = A.e.w / 2, hb = B.e.w / 2;
    const ka = this.corner(A.e, A.out, A.t, -ha, [0, 0, 0, 0]), oa = this.corner(A.e, A.out, A.t, -(ha + A.width), [0, 0, 0, 0]);
    const kb = this.corner(B.e, B.out, B.t, hb, [0, 0, 0, 0]), ob = this.corner(B.e, B.out, B.t, hb + B.width, [0, 0, 0, 0]);
    // Kerb lines meet at kc, outer edges at oc (lines along each street's direction away from the node).
    const meet = (p: number[], q: number[]) => {
      const d = p[2] * q[3] - p[3] * q[2];
      if (Math.abs(d) < 0.05) return null;
      const t = ((q[0] - p[0]) * q[3] - (q[1] - p[1]) * q[2]) / d;
      return [p[0] + p[2] * t, p[1] + p[3] * t];
    };
    const kc = meet(ka, kb), oc = meet(oa, ob);
    if (!kc || !oc) return;
    // Corners pointing the wrong way (the lines meet ahead of the pavement ends) or far off are skipped.
    if (Math.hypot(kc[0] - ka[0], kc[1] - ka[1]) > 25 || Math.hypot(oc[0] - oa[0], oc[1] - oa[1]) > 30) return;
    const ring: number[] = [];
    // Curved kerb from ka to kb (quadratic Bezier through kc), then out along kb-ob, round oc, back to oa.
    const steps = 6;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, u = 1 - t;
      ring.push(u * u * ka[0] + 2 * u * t * kc[0] + t * t * kb[0], u * u * ka[1] + 2 * u * t * kc[1] + t * t * kb[1]);
    }
    ring.push(ob[0], ob[1], oc[0], oc[1], oa[0], oa[1]);
    const c = [0, 0];
    for (let i = 0; i < ring.length; i += 2) { c[0] += ring[i]; c[1] += ring[i + 1]; }
    c[0] /= ring.length / 2; c[1] /= ring.length / 2;
    if (this.terrain.inWater(c[0], c[1])) return;
    this.corners.push(ring);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < ring.length; i += 2) { minX = Math.min(minX, ring[i]); maxX = Math.max(maxX, ring[i]); minY = Math.min(minY, ring[i + 1]); maxY = Math.max(maxY, ring[i + 1]); }
    this.cornerGrid.add(minX, minY, maxX, maxY, this.corners.length - 1);
  }

  private register(ax: number, ay: number, bx: number, by: number, half: number, median = false, first = true, last = true): void {
    this.grid.add(ax, ay, bx, by, this.half.length);
    this.half.push(half);
    this.isMedian.push(median);
    this.opensRun.push(first);
    this.closesRun.push(last);
    this.maxHalf = Math.max(this.maxHalf, half);
  }

  /** One run of pieces along edge e on `side`, between stations st[i0] and st[i1]. */
  private emitRun(e: GraphEdge, side: number, st: number[], i0: number, i1: number, width: number, median: boolean): void {
    const leg: Leg = { edge: e, dir: 1 };
    const half = e.w / 2;
    // Merge stations within the same polyline segment: the band is straight there.
    const segOf = (t: number) => {
      let i = 0;
      while (i + 2 < e.line.cum.length && e.line.cum[i + 1] <= t + 1e-6) i++;
      return i;
    };
    const cuts = [st[i0]];
    for (let i = i0 + 1; i < i1; i++) if (segOf((st[i - 1] + st[i]) / 2) !== segOf((st[i] + st[i + 1]) / 2)) cuts.push(st[i]);
    cuts.push(st[i1]);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const sa = cuts[i], sb = cuts[i + 1];
      if (sb - sa < 0.05) continue;
      const P = (s: number, o: number) => this.graph.point(leg, s, side * o, [0, 0, 0, 0]);
      const piece: Piece = { k0: P(sa, half), o0: P(sa, half + width), k1: P(sb, half), o1: P(sb, half + width), width, median, first: i === 0, last: i + 2 === cuts.length };
      this.pieces.push(piece);
      const m0 = P(sa, half + width / 2), m1 = P(sb, half + width / 2);
      this.register(m0[0], m0[1], m1[0], m1[1], width / 2, median, piece.first, piece.last);
    }
  }

  /** Height of the pavement under a map point: KERB_HEIGHT on it, 0 off it. */
  heightAt(x: number, y: number): number {
    return this.contains(x, y) ? KERB_HEIGHT : 0;
  }

  /** (x, y) is on a piece drawn as a median (a 机非 or centre island) and on no ordinary pavement: scripts/invariants.mjs
   *  check 7 leaves a tree there alone, nobody walks along an island (R77 r12). */
  onMedian(x: number, y: number): boolean {
    let med = false, plain = false;
    const r = this.maxHalf + 0.1;
    this.grid.forEachNear(x - r, y - r, x + r, y + r, (i, s) => {
      const ax = s[i], ay = s[i + 1], dx = s[i + 2] - ax, dy = s[i + 3] - ay, len2 = dx * dx + dy * dy;
      if (!len2) return;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
      if (Math.hypot(x - ax - dx * t, y - ay - dy * t) <= this.half[s[i + 4]]) { if (this.isMedian[s[i + 4]]) med = true; else plain = true; }
    });
    return med && !plain;
  }

  contains(x: number, y: number): boolean {
    let inside = false;
    const r = this.maxHalf + 0.1;
    this.grid.forEachNear(x - r, y - r, x + r, y + r, (i, s) => {
      if (inside) return;
      const ax = s[i], ay = s[i + 1], dx = s[i + 2] - ax, dy = s[i + 3] - ay;
      const len2 = dx * dx + dy * dy;
      if (!len2) return;
      const t = ((x - ax) * dx + (y - ay) * dy) / len2;
      // Between two pieces of one run the cut lines meet at an angle on a bend; 5 cm of overlap closes the seam.
      const e = 0.05 / Math.sqrt(len2), k = s[i + 4];
      if ((t < 0 && (this.opensRun[k] || t < -e)) || (t > 1 && (this.closesRun[k] || t > 1 + e))) return;
      if (Math.hypot(x - ax - dx * t, y - ay - dy * t) <= this.half[s[i + 4]] && !(this.isMedian[s[i + 4]] && this.gap(x, y))) inside = true;
    });
    if (inside) return true;
    this.cornerGrid.forEachNear(x, y, x, y, (i, s) => {
      if (inside || x < Math.min(s[i], s[i + 2]) || x > Math.max(s[i], s[i + 2]) || y < Math.min(s[i + 1], s[i + 3]) || y > Math.max(s[i + 1], s[i + 3])) return;
      const ring = this.corners[s[i + 4]];
      let inRing = false;
      for (let a = 0, b = ring.length - 2; a < ring.length; b = a, a += 2) {
        const xa = ring[a], ya = ring[a + 1], xb = ring[b], yb = ring[b + 1];
        if (ya > y !== yb > y && x < ((xb - xa) * (y - ya)) / (yb - ya) + xa) inRing = !inRing;
      }
      if (inRing) inside = true;
    });
    return inside;
  }

  /** Cuts the medians open where pedestrian crossings run through them. */
  setGaps(gap: (x: number, y: number) => boolean): void {
    this.gap = gap;
  }

  /** The ground behind the pavements covered (WorldData.verges, 沿街不留裸地), and where each is, in 10 m squares. */
  private verges: VergeData[] = [];
  private readonly vergeGrid = new Map<string, number[]>();

  /**
   * The paving and lawns laid behind the pavements (scripts/lib/vergeFill.mjs): drawn with the pavements (addTo; the lawns'
   * grass is ground.ts's), people stand on them (Terrain.addPads). Call before anything standing on them takes its height.
   * Without them (a map made before them) nothing changes.
   */
  setVerges(raw: VergeRaw[] | undefined): void {
    // (Only the raised ones, behind the pavements: those beside the lanes lie at the ground, ground.ts's.)
    const all = vergesOf(raw);
    // (Those at the ground beside the lanes, ground.ts's, only stood on: at their drawn level, not the bare ground's 0 —
    // feet sank 5 cm into the paving, 第二轮 7.)
    this.terrain.addPads(all.filter((v) => v.k === 2 || v.k === 3).map((v) => ({ ring: v.p, hl: v.hl, y: v.k === 2 ? SURFACE_Y.green : v.a ? VERGE_ASPHALT_Y : SURFACE_Y.plaza })));
    const verges = all.filter((v) => v.k <= 1 || v.k === 4);
    if (!verges.length) return;
    this.verges = verges;
    verges.forEach((v, i) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < v.p.length; k += 2) { x0 = Math.min(x0, v.p[k]); x1 = Math.max(x1, v.p[k]); y0 = Math.min(y0, v.p[k + 1]); y1 = Math.max(y1, v.p[k + 1]); }
      for (let gx = Math.floor(x0 / 10); gx <= Math.floor(x1 / 10); gx++) for (let gy = Math.floor(y0 / 10); gy <= Math.floor(y1 / 10); gy++) {
        const key = `${gx},${gy}`;
        const list = this.vergeGrid.get(key);
        if (list) list.push(i); else this.vergeGrid.set(key, [i]);
      }
    });
    this.terrain.addPads(verges.map((v) => ({ ring: v.p, hl: v.hl, y: v.k === 1 ? VERGE_Y.lawn : VERGE_Y.paving, sl: v.k === 4 && v.s ? this.rampSlope(v.s) : undefined })));
  }

  /** A ramp verge's slope (k 4): the pavements' paving level at s's first point, down to the ground at its second. */
  private rampSlope(s: number[]): number[] {
    return [s[0], s[1], s[2], s[3], VERGE_Y.paving, this.terrain.roadSurfaceAt(s[2], s[3]) + 0.012];
  }

  /** What covers a point behind the pavements: 0 paving, 1 lawn (paving over lawn wins), 4 a ramp, -1 neither. */
  vergeAt(x: number, y: number): number {
    let k = -1;
    for (const i of this.vergeGrid.get(`${Math.floor(x / 10)},${Math.floor(y / 10)}`) ?? []) {
      const v = this.verges[i];
      if (v.k === 1 && k >= 1) continue;
      if (!inFlatRing(x, y, v.p) || v.hl?.some((h) => inFlatRing(x, y, h))) continue;
      if (v.k === 0) return 0;
      if (v.k === 4 || k < 0) k = v.k;
    }
    return k;
  }

  /** The street trees (WorldData.trees): those on a pavement get a tree pit. */
  setTrees(trees: number[]): void {
    this.trees = trees;
  }

  /** Writes the kerbs, paving, medians and corners into the chunks. */
  addTo(chunkAt: (x: number, y: number) => MeshBuilder): number {
    const before = new Map<MeshBuilder, number>();
    const at = (x: number, y: number) => {
      const b = chunkAt(x, y);
      if (!before.has(b)) before.set(b, b.triangleCount);
      return b;
    };
    const lerp2 = (p: number[], q: number[], f: number) => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
    // Medians in metre-long pieces, leaving out those a crossing runs through.
    const drawn: Piece[] = [];
    for (const pc of this.pieces) {
      if (!pc.median) { drawn.push(pc); continue; }
      const n = Math.max(1, Math.ceil(Math.hypot(pc.k1[0] - pc.k0[0], pc.k1[1] - pc.k0[1])));
      const slice = (f: number) => [lerp2(pc.k0, pc.k1, f), lerp2(pc.o0, pc.o1, f)];
      const cut = Array.from({ length: n }, (_, i) => {
        const [k, o] = slice((i + 0.5) / n);
        return this.gap((k[0] + o[0]) / 2, (k[1] + o[1]) / 2);
      });
      for (let i = 0; i < n; i++) {
        if (cut[i]) continue;
        const [k0, o0] = slice(i / n), [k1, o1] = slice((i + 1) / n);
        // A gap's edges are run ends, with faces of their own.
        drawn.push({ ...pc, k0, k1, o0, o1, first: i === 0 ? pc.first : cut[i - 1], last: i === n - 1 ? pc.last : cut[i + 1] });
      }
    }
    for (const pc of drawn) {
      const b = at((pc.k0[0] + pc.o1[0]) / 2, (pc.k0[1] + pc.o1[1]) / 2);
      const len = Math.hypot(pc.k1[0] - pc.k0[0], pc.k1[1] - pc.k0[1]);
      const u0 = ((pc.k0[0] * 0.37 + pc.k0[1] * 0.61) % 13) / SIDEWALK_BAY;
      const u1 = u0 + len / SIDEWALK_BAY;
      const kf = Math.min(1, KERB / pc.width);
      const ki0 = lerp2(pc.k0, pc.o0, kf), ki1 = lerp2(pc.k1, pc.o1, kf);
      const toRoad = v3(pc.k0[0] - pc.o0[0], pc.k0[1] - pc.o0[1]).normalize();
      // Kerbstone top and its face down to the road.
      const kerbSurf = (uA: number, uB: number, v0: number, v1: number): Surface => ({ kind: Facade.Stone, seed: 7, uv: [[uA, v0 + 3], [uB, v0 + 3], [uB, v1 + 3], [uA, v1 + 3]] });
      // (The stone row's joints half as often along the kerb: kerbstones about a metre long, ISSUES B100.)
      const su0 = u0 * (SIDEWALK_BAY / STONE_BAY) * 0.5, su1 = u1 * (SIDEWALK_BAY / STONE_BAY) * 0.5;
      b.quad(v3(pc.k0[0], pc.k0[1], TOP), v3(pc.k1[0], pc.k1[1], TOP), v3(ki1[0], ki1[1], TOP), v3(ki0[0], ki0[1], TOP), TINT.kerb, UP, kerbSurf(su0, su1, 0, KERB));
      // The face in two: the upper band, and the lower band darkened where the gutter's grime and the road's
      // shadow sit against it, a dark line along the foot of every kerb (ISSUES B100).
      const FOOT = TOP - 0.07;
      b.quad(v3(pc.k0[0], pc.k0[1], FOOT), v3(pc.k1[0], pc.k1[1], FOOT), v3(pc.k1[0], pc.k1[1], TOP), v3(pc.k0[0], pc.k0[1], TOP), TINT.face, toRoad, kerbSurf(su0, su1, FOOT, TOP));
      b.quad(v3(pc.k0[0], pc.k0[1], 0.05), v3(pc.k1[0], pc.k1[1], 0.05), v3(pc.k1[0], pc.k1[1], FOOT), v3(pc.k0[0], pc.k0[1], FOOT), TINT.faceFoot, toRoad, kerbSurf(su0, su1, 0.05, FOOT));
      if (pc.median) {
        // Soil and a clipped hedge along the median; the other carriageway's half meets this one in the middle.
        if (pc.width > KERB + 0.05) {
          b.quad(v3(ki0[0], ki0[1], TOP - 0.03), v3(ki1[0], ki1[1], TOP - 0.03), v3(pc.o1[0], pc.o1[1], TOP - 0.03), v3(pc.o0[0], pc.o0[1], TOP - 0.03), TINT.soil, UP);
          const hh = TOP + 0.55;
          // Leaves textured as on the planted belts (greenBelts.ts).
          const hu1 = u0 * (SIDEWALK_BAY / HEDGE_BAY), hu2 = hu1 + len / HEDGE_BAY, hw = Math.max(0.1, pc.width - KERB);
          // (Each piece's two ends closed: a median's half standing alone, a stub by a crossing, was open at its ends.)
          // (?real=1, world/realGreens.ts: round-shouldered, its height and width drifting along it, as the planted
          // belts' hedges are there, under scanned leaves; a station every 0.8 m or so.)
          if (REAL_GREENS) {
            const blocks = Math.max(1, Math.round(len / 0.8));
            const st = Array.from({ length: blocks + 1 }, (_v, k) => {
              const a = lerp2(ki0, ki1, k / blocks), c = lerp2(pc.o0, pc.o1, k / blocks);
              return { a, c, top: hh + (drift(c[0], c[1], 3.4, 1) - 0.5) * 0.1, inset: 0.02 + 0.07 * drift(a[0], a[1], 2.7, 3) };
            });
            for (let k = 0; k < blocks; k++) {
              const block: HedgeBlock = { a0: st[k].a, a1: st[k + 1].a, c0: st[k].c, c1: st[k + 1].c, level: TOP, top0: st[k].top, top1: st[k + 1].top, in0: st[k].inset, in1: st[k + 1].inset, k0: 1, k1: 1, red: false, shade: 1, start: k === 0, end: k === blocks - 1, inner: true };
              registerHedge(block);
              const ua = hu1 + (hu2 - hu1) * (k / blocks), ub = hu1 + (hu2 - hu1) * ((k + 1) / blocks);
              hedgeSolid(block, ua, ub, (pts, facing, topness, foot, uv) => {
                b.quad(v3(pts[0][0], pts[0][1], pts[0][2]), v3(pts[1][0], pts[1][1], pts[1][2]), v3(pts[2][0], pts[2][1], pts[2][2]), v3(pts[3][0], pts[3][1], pts[3][2]),
                  HEDGE_SIDE.clone().lerp(HEDGE_TOP, topness).multiplyScalar(foot ? 0.5 : 1), v3(facing[0], facing[1], facing[2]).normalize(), { kind: Facade.Hedge, seed: 5, uv });
              });
            }
          } else {
            b.quad(v3(ki0[0], ki0[1], TOP), v3(ki1[0], ki1[1], TOP), v3(ki1[0], ki1[1], hh), v3(ki0[0], ki0[1], hh), HEDGE_SIDE, toRoad,
              { kind: Facade.Hedge, seed: 5, uv: [[hu1, TOP], [hu2, TOP], [hu2, hh], [hu1, hh]] });
            b.quad(v3(ki0[0], ki0[1], hh), v3(ki1[0], ki1[1], hh), v3(pc.o1[0], pc.o1[1], hh), v3(pc.o0[0], pc.o0[1], hh), HEDGE_TOP, UP,
              { kind: Facade.Hedge, seed: 5, uv: [[hu1, 0.1], [hu2, 0.1], [hu2, 0.1 + hw], [hu1, 0.1 + hw]] });
          }
        }
        continue;
      }
      // Paving out to the back edge, with the tactile strip along the wide pavements.
      const paveSurf = (pa: number[], pb: number[], qa: number[], qb: number[], v0: number, v1: number): void => {
        b.quad(v3(pa[0], pa[1], TOP), v3(pb[0], pb[1], TOP), v3(qb[0], qb[1], TOP), v3(qa[0], qa[1], TOP), TINT.paving, UP,
          { kind: Facade.Sidewalk, seed: 3, uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] });
      };
      if (pc.width >= 2.4) {
        const f0 = (pc.width - 1.2) / pc.width, f1 = (pc.width - 0.9) / pc.width;
        const t0a = lerp2(pc.k0, pc.o0, f0), t0b = lerp2(pc.k1, pc.o1, f0), t1a = lerp2(pc.k0, pc.o0, f1), t1b = lerp2(pc.k1, pc.o1, f1);
        paveSurf(ki0, ki1, t0a, t0b, KERB, pc.width - 1.2);
        b.quad(v3(t0a[0], t0a[1], TOP + 0.004), v3(t0b[0], t0b[1], TOP + 0.004), v3(t1b[0], t1b[1], TOP + 0.004), v3(t1a[0], t1a[1], TOP + 0.004), TINT.tactile, UP);
        paveSurf(t1a, t1b, pc.o0, pc.o1, pc.width - 0.9, pc.width);
      } else paveSurf(ki0, ki1, pc.o0, pc.o1, KERB, pc.width);
      // The back edge steps down to the ground; not where paving runs on behind it, only to the lawn where a lawn does
      // (WorldData.verges: in metre lengths, each as what lies 0.3 m behind its middle).
      const away = toRoad.clone().negate();
      if (!this.verges.length) b.quad(v3(pc.o0[0], pc.o0[1], 0), v3(pc.o1[0], pc.o1[1], 0), v3(pc.o1[0], pc.o1[1], TOP), v3(pc.o0[0], pc.o0[1], TOP), TINT.back, away, kerbSurf(su0, su1, 0, TOP));
      else {
        const n = Math.max(1, Math.round(len)), ax = away.x, ay = -away.z;
        // (Metres alike in a row drawn as one: a face a metre long each doubled the pavements' triangles, 第三轮.)
        const kinds: number[] = [];
        for (let i = 0; i < n; i++) { const p = lerp2(pc.o0, pc.o1, i / n), q = lerp2(pc.o0, pc.o1, (i + 1) / n); kinds.push(this.vergeAt((p[0] + q[0]) / 2 + ax * 0.3, (p[1] + q[1]) / 2 + ay * 0.3)); }
        for (let i0 = 0; i0 < n;) {
          let i1 = i0 + 1;
          while (i1 < n && kinds[i1] === kinds[i0]) i1++;
          const k = kinds[i0], p = lerp2(pc.o0, pc.o1, i0 / n), q = lerp2(pc.o0, pc.o1, i1 / n);
          const ua = su0 + ((su1 - su0) * i0) / n, ub = su0 + ((su1 - su0) * i1) / n;
          i0 = i1;
          if (k === 0 || k === 4) continue;
          if (k === 1) {
            // A lawn behind: a row of kerbstones along it at the pavement's level, their face down to the grass.
            const p2 = [p[0] + ax * VERGE_KERB, p[1] + ay * VERGE_KERB], q2 = [q[0] + ax * VERGE_KERB, q[1] + ay * VERGE_KERB];
            b.quad(v3(p[0], p[1], TOP), v3(q[0], q[1], TOP), v3(q2[0], q2[1], TOP), v3(p2[0], p2[1], TOP), TINT.kerb, UP, kerbSurf(ua, ub, 0, VERGE_KERB));
            b.quad(v3(p2[0], p2[1], VERGE_Y.lawn), v3(q2[0], q2[1], VERGE_Y.lawn), v3(q2[0], q2[1], TOP), v3(p2[0], p2[1], TOP), TINT.face, away, kerbSurf(ua, ub, VERGE_Y.lawn, TOP));
            continue;
          }
          b.quad(v3(p[0], p[1], 0), v3(q[0], q[1], 0), v3(q[0], q[1], TOP), v3(p[0], p[1], TOP), TINT.back, away, kerbSurf(ua, ub, 0, TOP));
        }
      }
    }
    // The paving behind the pavements (WorldData.verges), and its faces and the lawns' down to what lies beyond.
    for (const v of this.verges) {
      let cx = 0, cy = 0;
      for (let i = 0; i < v.p.length; i += 2) { cx += v.p[i]; cy += v.p[i + 1]; }
      const b = at(cx / (v.p.length / 2), cy / (v.p.length / 2));
      if (v.k === 4) {
        // A ramp behind a pavement's ramped end: the paving sloping down with it (a fan, each corner at its height).
        if (!v.s) continue;
        const sl = this.rampSlope(v.s), dx = sl[2] - sl[0], dy = sl[3] - sl[1], l2 = dx * dx + dy * dy || 1;
        const hAt = (x: number, y: number) => sl[4] + (sl[5] - sl[4]) * Math.max(0, Math.min(1, ((x - sl[0]) * dx + (y - sl[1]) * dy) / l2));
        const P = (i: number) => v3(v.p[i], v.p[i + 1], hAt(v.p[i], v.p[i + 1]));
        // (Map metres as addFlatPolygon lays the flat paving beside it, so the joints run on across: 第三轮, was / BAY both ways.)
        const uv = (i: number): [number, number] => [v.p[i] / SIDEWALK_BAY, v.p[i + 1]];
        for (let i = 2; i + 3 < v.p.length; i += 2) {
          const n = new THREE.Vector3().subVectors(P(i), P(0)).cross(new THREE.Vector3().subVectors(P(i + 2), P(0))).normalize();
          if (n.y < 0) n.negate();
          b.tri(P(0), P(i), P(i + 2), TINT.paving, n, { kind: Facade.Sidewalk, seed: 3, uv: [uv(0), uv(i), uv(i + 2)] });
        }
        continue;
      }
      const top = v.k === 0 ? VERGE_Y.paving : VERGE_Y.lawn;
      if (v.k === 0) addFlatPolygon(b, v.p, v.hl, top, TINT.paving, { kind: Facade.Sidewalk, seed: 3, scale: SIDEWALK_BAY });
      for (const [ring, codes] of [[v.p, v.e], ...(v.hl ?? []).map((h, i) => [h, v.he?.[i] ?? ''] as const)] as const) {
        for (let i = 0; i < ring.length; i += 2) {
          const code = +codes[i / 2];
          if (!code) continue;
          const j = (i + 2) % ring.length, ax = ring[i], ay = ring[i + 1], bx = ring[j], by = ring[j + 1], L = Math.hypot(bx - ax, by - ay);
          if (L < 0.01) continue;
          // (The rings run with their ground on the left: out is to the right.)
          const lo = code === 1 ? VERGE_Y.lawn : 0, out = v3(by - ay, -(bx - ax)).normalize();
          const u0 = ((ax * 0.37 + ay * 0.61) % 13) / STONE_BAY * 0.5, u1 = u0 + L / STONE_BAY * 0.5;
          const stone = (v0: number, v1: number): Surface => ({ kind: Facade.Stone, seed: 7, uv: [[u0, v0 + 3], [u1, v0 + 3], [u1, v1 + 3], [u0, v1 + 3]] });
          let fa = [ax, ay], fb = [bx, by];
          if (code === 1) {
            // Paving meeting a lawn: kerbstones along the lawn's edge, as behind the pavements.
            const nx = (by - ay) / L, ny = -(bx - ax) / L;
            fa = [ax + nx * VERGE_KERB, ay + ny * VERGE_KERB]; fb = [bx + nx * VERGE_KERB, by + ny * VERGE_KERB];
            b.quad(v3(ax, ay, top), v3(bx, by, top), v3(fb[0], fb[1], top), v3(fa[0], fa[1], top), TINT.kerb, UP, stone(0, VERGE_KERB));
          }
          b.quad(v3(fa[0], fa[1], lo), v3(fb[0], fb[1], lo), v3(fb[0], fb[1], top), v3(fa[0], fa[1], top), v.k === 0 && code === 2 ? TINT.back : TINT.face, out, stone(lo, top));
        }
      }
    }
    // Ends of runs: a short face from the road up to the paving (both ends; inner joints are hidden under the next piece).
    for (const pc of drawn) {
      const b = at(pc.k0[0], pc.k0[1]);
      for (const [k, o, sgn, end] of [[pc.k0, pc.o0, -1, pc.first], [pc.k1, pc.o1, 1, pc.last]] as const) {
        if (!end) continue;
        const dir = v3((pc.k1[0] - pc.k0[0]) * sgn, (pc.k1[1] - pc.k0[1]) * sgn).normalize();
        b.quad(v3(k[0], k[1], TOP - 0.07), v3(o[0], o[1], TOP - 0.07), v3(o[0], o[1], TOP), v3(k[0], k[1], TOP), TINT.face, dir);
        b.quad(v3(k[0], k[1], 0.05), v3(o[0], o[1], 0.05), v3(o[0], o[1], TOP - 0.07), v3(k[0], k[1], TOP - 0.07), TINT.faceFoot, dir);
      }
    }
    // The ramps at the free ends: the paving sloping down to what is ahead, the kerbstone's top with it, and the two
    // triangles under the slope's sides closed (down to the road on the kerb side; on the back only where nothing is
    // behind: a ramp verge there carries on down beside it).
    // (第三轮: the slope in the piece's own paving, kerbstones and tint, its joints carried on from the piece's (u along
    // it in bays, v across in metres from the kerb), the kerbstones' row sloping down along the side with it, and where
    // the pavement has a tactile strip a row of warning tiles across the top, where the strip meets it, as built.)
    for (const r of this.ramps) {
      const b = at(r.k[0], r.k[1]);
      const L = Math.hypot(r.kt[0] - r.k[0], r.kt[1] - r.k[1]), W = Math.hypot(r.o[0] - r.k[0], r.o[1] - r.k[1]);
      let uTop = ((r.k[0] * 0.37 + r.k[1] * 0.61) % 13) / SIDEWALK_BAY, uFoot = uTop + L / SIDEWALK_BAY;
      if (r.pc) {
        const pc = r.pc, u0 = ((pc.k0[0] * 0.37 + pc.k0[1] * 0.61) % 13) / SIDEWALK_BAY, plen = Math.hypot(pc.k1[0] - pc.k0[0], pc.k1[1] - pc.k0[1]);
        uTop = r.first ? u0 : u0 + plen / SIDEWALK_BAY;
        uFoot = r.first ? uTop - L / SIDEWALK_BAY : uTop + L / SIDEWALK_BAY;
      }
      const kf = Math.min(1, KERB / (W || 1));
      const ki = lerp2(r.k, r.o, kf), kit = lerp2(r.kt, r.ot, kf);
      const kt = v3(r.kt[0], r.kt[1], TOP), ot = v3(r.ot[0], r.ot[1], TOP), kb = v3(r.k[0], r.k[1], r.yb), ob = v3(r.o[0], r.o[1], r.yb);
      const kiT = v3(kit[0], kit[1], TOP), kiB = v3(ki[0], ki[1], r.yb);
      const n = new THREE.Vector3().subVectors(kb, kt).cross(new THREE.Vector3().subVectors(ot, kt)).normalize();
      if (n.y < 0) n.negate();
      const sTop = uTop * (SIDEWALK_BAY / STONE_BAY) * 0.5, sFoot = uFoot * (SIDEWALK_BAY / STONE_BAY) * 0.5;
      b.quad(kt, kb, kiB, kiT, TINT.kerb, n, { kind: Facade.Stone, seed: 7, uv: [[sTop, 3], [sFoot, 3], [sFoot, KERB + 3], [sTop, KERB + 3]] });
      b.quad(kiT, kiB, ob, ot, TINT.paving, n, { kind: Facade.Sidewalk, seed: 3, uv: [[uTop, KERB], [uFoot, KERB], [uFoot, W], [uTop, W]] });
      if (W >= 2.4 && r.pc) {
        // The warning row on the flat, 0.4 m deep, just short of the slope.
        const pc = r.pc, far = r.first ? pc.k1 : pc.k0, farO = r.first ? pc.o1 : pc.o0, plen = Math.hypot(far[0] - r.kt[0], far[1] - r.kt[1]);
        const f = Math.min(0.4, plen * 0.5) / (plen || 1), a = lerp2(r.kt, far, f), c = lerp2(r.ot, farO, f);
        const p0 = lerp2(r.kt, r.ot, kf), p1 = lerp2(a, c, kf), h = TOP + 0.005;
        b.quad(v3(p0[0], p0[1], h), v3(p1[0], p1[1], h), v3(c[0], c[1], h), v3(r.ot[0], r.ot[1], h), TINT.tactile, UP);
      }
      const out = v3(r.k[0] - r.o[0], r.k[1] - r.o[1]).normalize();
      const road = this.terrain.roadSurfaceAt(r.kt[0] + (r.k[0] - r.o[0]) * 0.1, r.kt[1] + (r.k[1] - r.o[1]) * 0.1);
      if (TOP > road + 0.02) b.tri(v3(r.kt[0], r.kt[1], road), kb, kt, TINT.faceFoot, out);
      const bx = r.ot[0] + (r.o[0] - r.k[0]) / (W || 1) * 0.3 + (r.o[0] - r.ot[0]) * 0.5, by = r.ot[1] + (r.o[1] - r.k[1]) / (W || 1) * 0.3 + (r.o[1] - r.ot[1]) * 0.5;
      const behind = this.vergeAt(bx, by);
      if (behind !== 4 && behind !== 0) b.tri(v3(r.ot[0], r.ot[1], behind === 1 ? VERGE_Y.lawn : 0), ot, ob, TINT.back, out.clone().negate());
    }
    for (const ring of this.corners) {
      const n = ring.length / 2;
      let cx = 0, cy = 0;
      for (let i = 0; i < n; i++) { cx += ring[i * 2]; cy += ring[i * 2 + 1]; }
      cx /= n; cy /= n;
      const b = at(cx, cy);
      const centre = v3(cx, cy, TOP);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const p = v3(ring[i * 2], ring[i * 2 + 1], TOP), q = v3(ring[j * 2], ring[j * 2 + 1], TOP);
        b.tri(centre, p, q, TINT.paving, UP, { kind: Facade.Sidewalk, seed: 3, uv: [[cx / SIDEWALK_BAY, cy], [ring[i * 2] / SIDEWALK_BAY, ring[i * 2 + 1]], [ring[j * 2] / SIDEWALK_BAY, ring[j * 2 + 1]]] });
      }
      // The curved kerb face (the first 7 points), facing out of the corner.
      for (let i = 0; i < 6; i++) {
        const p = [ring[i * 2], ring[i * 2 + 1]], q = [ring[i * 2 + 2], ring[i * 2 + 3]];
        const out = v3(p[0] + q[0] - 2 * cx, p[1] + q[1] - 2 * cy);
        b.quad(v3(p[0], p[1], TOP - 0.07), v3(q[0], q[1], TOP - 0.07), v3(q[0], q[1], TOP), v3(p[0], p[1], TOP), TINT.face, out);
        b.quad(v3(p[0], p[1], 0.05), v3(q[0], q[1], 0.05), v3(q[0], q[1], TOP - 0.07), v3(p[0], p[1], TOP - 0.07), TINT.faceFoot, out);
      }
    }
    // Tree pits: a square of soil in a granite frame round each street tree on a pavement, square to the street.
    let pits = 0;
    const leg: Leg = { edge: null as unknown as GraphEdge, dir: 1 }, p = [0, 0, 0, 0], q = [0, 0, 0, 0];
    for (let i = 0; i + TREE_STRIDE - 1 < this.trees.length; i += TREE_STRIDE) {
      const x = this.trees[i], y = this.trees[i + 1];
      if (!PIT_TREES.has(this.trees[i + 3]) || !this.contains(x, y)) continue;
      let near: GraphEdge | null = null, at0 = 0, best = Infinity;
      this.graph.forEachNear(x, y, 12, (e, s, dist) => { if (dist < best && e.k <= RoadClass.Minor) { best = dist; near = e; at0 = s; } });
      if (!near) continue;
      leg.edge = near;
      this.graph.point(leg, Math.max(0, at0 - 0.5), 0, p);
      this.graph.point(leg, Math.min(leg.edge.line.length, at0 + 0.5), 0, q);
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len;
      const b = at(x, y);
      // (No wider than twice its way in from the kerb: at 0.3–0.5 m on a narrow pavement a full pit stood out over the
      // kerb, R77.)
      const pit = Math.max(0.5, Math.min(PIT, 2 * (best - (near as GraphEdge).w / 2)));
      const square = (h: number, half: number, color: THREE.Color) => {
        const c = (su: number, sv: number) => v3(x + (ux * su - uy * sv) * half, y + (uy * su + ux * sv) * half, h);
        b.quad(c(-1, -1), c(1, -1), c(1, 1), c(-1, 1), color, UP);
      };
      square(TOP + 0.004, pit / 2, TINT.kerb);
      square(TOP + 0.008, pit / 2 - 0.1, TINT.soil);
      pits++;
    }
    let triangles = 0;
    for (const [b, n] of before) triangles += b.triangleCount - n;
    console.info(`[pavements] ${this.pieces.length} pieces, ${this.corners.length} corners, ${pits} tree pits, ${triangles} triangles`);
    return triangles;
  }
}

/** Whether (x, y) is inside a flat ring [x, y, ...] (even-odd). */
function inFlatRing(x: number, y: number, p: ArrayLike<number>): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
