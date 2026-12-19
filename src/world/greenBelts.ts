import * as THREE from 'three';
import { FACADE_LAYOUT, Facade, HEDGE_GAIN } from './facadeAtlas';
import { MeshBuilder, v3, type Surface } from './meshBuilder';
import type { GraphEdge, Leg, RoadGraph } from './roadGraph';
import type { Terrain } from './terrain';
import { BUS_STOP_STRIDE, RoadClass, RoadStandard, TREE_STRIDE, TreeKind, type WorldData } from './types';
import { Leaf, cellUv } from './foliageAtlas';
import { PAVEMENT_TOP, SURFACE_Y, VERGE_Y } from './surfaceLevels';
import { vergesOf } from './vergeData';
import { leafMaterial } from './props';
import { wangshiLawns } from './wangshi';
import { REAL_GREENS, REAL_HEDGE, drift, hedgeCards, hedgeSolid, lawnTufts, type HedgeBlock } from './realGreens';
import { SCAN_NOISE_GLSL } from './realScans';
import { surface as shaded } from './shading';

// The planted belts (机非分隔带) of the three-panel main roads (三块板, 人民路):
// a kerbed strip between the motor lanes and the non-motor lane, with a
// clipped hedge (or red-leaved shrubs) and a row of trees, plane trees with
// whitewashed trunks along most of 人民路, and the two-lantern lamps. Open at
// the junctions and the zebra crossings. Where a bus stop stands in the belt
// (an island stop: the bus stops in the motor lane, the e-bikes pass behind)
// the belt is paved instead. Hedges stop people; cars plough through them.
// The planted beds beside the 乐桥 cutting (WorldData.plantedBeds) are kerbed
// and hedged the same way, with lawn behind the hedge.

const TOP = PAVEMENT_TOP;
const KERB = 0.2;
const HEDGE = 0.78;
const RED_SHRUB = 0.5;
/** Trees along a belt, and lamps. */
const TREE_STEP = 6.5;
const LAMP_STEP = 32;
/** How far a belt keeps off the end of a section of its street without one (ISSUES R30). */
const BELT_TAPER = 15;
/** How far a belt keeps off a crossing where its street's two carriageways close up into one point (lib/carriageways.mjs DIVIDE_TAPER). */
const BELT_CLOSING = 30;
/** How far a service road's belt (RoadData.vl) keeps off where the service road runs into its main road: its taper,
 *  build-mini SERVICE_TAPER, and a metre. */
const BELT_MERGE = 16;

/**
 * Shortest planted stretch: a stub of belt between a bridge and the next junction (乐桥) would
 * stand in the way of the traffic turning there, so the belt stays open instead.
 */
const MIN_RUN = 16;
/** Half the width of the gap 汀步 open through a service road's hedge (RoadData.vw): four 0.5 m slabs' worth, B156 r8. */
const STONES_HALF = 0.6;
/** Half the length of a bus stop island's paving (the shelter is 7.2 m long). */
const ISLAND = 4.6;
/**
 * A kerb hedge's strip on the pavement (RoadData.kh, 新市路): from just behind the kerbstones to past the street
 * trees' line (streetscape.mjs plants them 1.3 m in), raised a little on its own kerbs. People walk behind it.
 */
export const KERB_HEDGE = { inner: 0.15, outer: 1.55, lift: 0.12 };
/** How far a kerb hedge keeps off a cross street: round the corner of its pavement. */
const KERB_CORNER = 3.5;
/** Shortest stretch of kerb hedge left between two openings. */
const MIN_KERB_RUN = 4;
/** Width of the hedge along a 乐桥 bed's kerb, its kerbstones included; lawn fills the rest. */
const BED_HEDGE = 1.5;
/** The lawn behind it lies a little below the kerbs. */
const LAWN_TOP = TOP - 0.06;
const STONE_BAY = FACADE_LAYOUT[Facade.Stone].bay;
const HEDGE_BAY = FACADE_LAYOUT[Facade.Hedge].bay;
/** Height of the leafy fringe standing up from a hedge's clipped top. */
const FRINGE = 0.34;
const SIDEWALK_BAY = FACADE_LAYOUT[Facade.Sidewalk].bay;
const UP = new THREE.Vector3(0, 1, 0);
const tint = new THREE.Color(), tint2 = new THREE.Color();
const TINT = {
  kerb: new THREE.Color('#f1efe9'),
  paving: new THREE.Color('#ffffff'),
  face: new THREE.Color('#c4c1b8'),
  faceFoot: new THREE.Color('#6a6862'),
  soil: new THREE.Color('#5a4e3f'),
  hedge: new THREE.Color('#355423'),
  hedgeTop: new THREE.Color('#47702c'),
  red: new THREE.Color('#5e3634'),
  redTop: new THREE.Color('#7a3f3a'),
  // The parks' grass (ground.ts).
  lawn: new THREE.Color('#7c9763'),
};

interface Run {
  edge: GraphEdge;
  /** Offsets (right of travel) of the motor-lane side and the non-motor side of the belt. */
  inner: number;
  outer: number;
  s0: number;
  s1: number;
  red: boolean;
  tree: number;
  scale: number;
  /** Paved for a bus stop, not planted. */
  island: boolean;
  /** A kerb hedge on the pavement (RoadData.kh), not a belt in the street: raised from the pavement, nothing planted in it. */
  kerb: boolean;
}

/** A piece of a 乐桥 bed between two stations: kerb side k, the hedge's back h, the far side f. */
interface BedPiece {
  k0: number[]; k1: number[];
  h0: number[]; h1: number[];
  f0: number[]; f1: number[];
  /** First / last piece of its bed (or next to a crossing through it): the ends get faces. */
  first: boolean;
  last: boolean;
}

const lerp = (p: number[], q: number[], f: number) => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
/** Whether (x, y) lies in the quad a-b-c-d (convex, either winding). */
function inQuad(x: number, y: number, a: number[], b: number[], c: number[], d: number[]): boolean {
  let pos = false, neg = false;
  for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) {
    const cr = (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
    if (cr > 1e-9) pos = true;
    else if (cr < -1e-9) neg = true;
  }
  return !(pos && neg);
}

/** Across a one-way edge (right of travel), the middle of its belt: before its non-motor lane, or along its left (RoadData.vl). */
const beltMid = (e: GraphEdge): number => (e.beltLeft ? -e.w / 2 + e.belt / 2 : e.w / 2 - e.fence - e.belt / 2);

/** The way the traffic on a one-way edge heads where the edge meets one of its end nodes. */
function travel(edge: GraphEdge, node: number): [number, number] {
  const p = edge.line.pts, n = p.length;
  const [dx, dy] = node === edge.a ? [p[2] - p[0], p[3] - p[1]] : [p[n - 2] - p[n - 4], p[n - 1] - p[n - 3]];
  return [dx * edge.oneway, dy * edge.oneway];
}

export class GreenBelts {
  private readonly runs: Run[] = [];
  /** Fringe cards along the hedge tops, written by addTo: [x0, y0, x1, y1, top, red, shade] each. */
  private readonly fringe: number[] = [];
  /** Under ?real=1 (world/realGreens.ts) the hedges' blocks instead, for the scanned leaves laid over them. */
  private readonly blocks: HedgeBlock[] = [];
  /** The town, kept under ?real=1 for the lawns' standing grass (fringes()). */
  private readonly world: WorldData | null;
  private readonly beds: BedPiece[] = [];
  private readonly bedGrid = new Map<string, number[]>();

  /**
   * `gap`: where the zebra crossings cut through (Signals.onCrosswalk); the
   * bus stops standing in a belt (WorldData.busStops) get a paved island.
   */
  constructor(private readonly graph: RoadGraph, private readonly terrain: Terrain, world: WorldData, gap: (x: number, y: number) => boolean) {
    this.world = REAL_GREENS ? world : null;
    const tmp = [0, 0, 0, 0];
    // Bus stops standing in a belt, by its leg (as distances along its travel).
    const stops = world.busStops ?? [];
    const stopsOn = new Map<number, number[]>(), kerbStopsOn = new Map<number, number[]>();
    for (let i = 0; i + BUS_STOP_STRIDE - 1 < stops.length; i += BUS_STOP_STRIDE) {
      const x = stops[i], y = stops[i + 1];
      graph.forEachNear(x, y, 14, (edge, s) => {
        if (edge.elevated || !edge.oneway) return;
        const t = edge.oneway > 0 ? s : edge.line.length - s;
        const leg: Leg = { edge, dir: edge.oneway };
        if (edge.belt && !edge.open) {
          graph.point(leg, t, beltMid(edge), tmp);
          if (Math.hypot(tmp[0] - x, tmp[1] - y) <= edge.belt / 2 + 0.6) {
            if (!stopsOn.has(edge.id)) stopsOn.set(edge.id, []);
            stopsOn.get(edge.id)!.push(t);
          }
        }
        // A shelter on the pavement opens the kerb hedge in front of it.
        if (edge.kerbHedge) {
          graph.point(leg, t, edge.w / 2 + 1.5, tmp);
          if (Math.hypot(tmp[0] - x, tmp[1] - y) <= 2.5) {
            if (!kerbStopsOn.has(edge.id)) kerbStopsOn.set(edge.id, []);
            kerbStopsOn.get(edge.id)!.push(t);
          }
        }
      });
    }
    // 汀步 across a service road's belt (RoadData.vw): the hedge open over STONES_HALF either side, paved like an island.
    const stonesOn = new Map<number, number[]>();
    world.roads.forEach((r, ri) => {
      for (let i = 0; i + 1 < (r.vw?.length ?? 0); i += 2) {
        const x = r.vw![i], y = r.vw![i + 1];
        graph.forEachNear(x, y, 4, (edge, s, dist) => {
          if (edge.road !== ri || !edge.belt || !edge.beltLeft || !edge.oneway || edge.elevated || dist > edge.w / 2 + 0.5 || s <= 0.01 || s >= edge.line.length - 0.01) return;
          const t = edge.oneway > 0 ? s : edge.line.length - s;
          if (!stonesOn.has(edge.id)) stonesOn.set(edge.id, []);
          if (!stonesOn.get(edge.id)!.some((u) => Math.abs(u - t) < 1)) stonesOn.get(edge.id)!.push(t);
        });
      }
    });
    for (const e of graph.edges) {
      if (!e.belt || e.elevated || !e.oneway || e.open) continue;
      const road = world.roads[e.road];
      // (A service road's belt along its left, RoadData.vl: from its left edge in.)
      const outer = e.beltLeft ? -e.w / 2 + e.belt : e.w / 2 - e.fence, inner = outer - e.belt;
      const leg: Leg = { edge: e, dir: e.oneway };
      const L = e.line.length;
      const start = e.oneway > 0 ? e.a : e.b, end = e.oneway > 0 ? e.b : e.a;
      // (The same road carrying on through a bend, within 25°, isn't a cross street.)
      // Where the street carries on without a belt (a section of its profile that widens to more motor lanes
      // at a crossing: 养育巷 by 干将路), the belt starts some way off, so traffic in the outer lane can merge.
      const plain = (node: number) => graph.nodes[node].edges.some((id) => id !== e.id && graph.edges[id].name === e.name && graph.edges[id].oneway !== 0 && graph.edges[id].belt < e.belt);
      // (The planting reads a next edge whose belt is only drawn open (fo, a short 无 stretch of the 路面表) as one without a
      // belt, and keeps BELT_TAPER off it like any plain stretch: it had run right up to the open stretch's asphalt, B154.
      // Not the islands: an island at a stop by the open stretch carries on over it, below. Nor a service road's belt
      // (RoadData.vl): its openings are cut where the panorama has them, 西北街 -232～-222, R71.)
      const plainPlanted = (node: number) => graph.nodes[node].edges.some((id) => id !== e.id && graph.edges[id].name === e.name && graph.edges[id].oneway !== 0 && (graph.edges[id].open && !e.beltLeft ? 0 : graph.edges[id].belt) < e.belt);
      // Where the two carriageways close up into one point at a crossing (景德路 at 人民路), they run in at a slant
      // over the last DIVIDE_TAPER metres: the belt keeps out of that, or traffic turning in cuts across its end.
      // That is the other carriageway, running the other way, meeting this one at the node; the same carriageway carrying
      // on through a crossing runs the same way (ISSUES B58: every crossing counted, and the belts were mostly gone).
      const closing = (node: number) => {
        const [ex, ey] = travel(e, node);
        return graph.nodes[node].edges.some((id) => {
          const o = graph.edges[id];
          // (A service road's belt keeps off where it runs into its main road, which comes in two-way: RoadData.vl.)
          if (e.beltLeft && id !== e.id && o.name === e.name && o.oneway === 0 && o.a !== o.b) return true;
          if (id === e.id || o.name !== e.name || o.oneway === 0 || o.a === o.b) return false;
          const [ox, oy] = travel(o, node);
          return ex * ox + ey * oy < 0;
        });
      };
      const keep = (node: number) => (graph.isJunction(node) ? Math.max(graph.clearance(node, e, Math.max(Math.abs(outer), Math.abs(inner)), 0.42) + 1.5, closing(node) ? (e.beltLeft ? BELT_MERGE : BELT_CLOSING) : 0) : plainPlanted(node) ? BELT_TAPER : 0);
      const g0 = keep(start), g1 = keep(end);
      // (An island's paving keeps off where the carriageways close up and where the belt starts after a plain stretch,
      // not off a junction's corner as the planting does: busstops.mjs keeps its shelter off the cross street's
      // carriageway, and clipped there the shelter's end stood on the corner's asphalt, 临顿路 东30 just north of
      // 碧凤坊, E5, R53.)
      const islandKeep = (node: number) => (graph.isJunction(node) ? (closing(node) ? (e.beltLeft ? BELT_MERGE : BELT_CLOSING) : 0) : plain(node) ? BELT_TAPER : 0);
      const i0 = islandKeep(start), i1 = islandKeep(end);
      // Closed stretches: between the junctions, less the crossings; the bus stops' islands apart.
      const islands: [number, number][] = (stopsOn.get(e.id) ?? []).map((t) => [Math.max(i0, t - ISLAND), Math.min(L - i1, t + ISLAND)]);
      const stones: [number, number][] = (stonesOn.get(e.id) ?? []).map((t) => [Math.max(g0, t - STONES_HALF), Math.min(L - g1, t + STONES_HALF)]);
      const open: [number, number][] = [...islands, ...stones];
      let cross = -1;
      for (let s = g0; s <= L - g1; s += 0.5) {
        graph.point(leg, s, (inner + outer) / 2, tmp);
        const on = gap(tmp[0], tmp[1]) || this.terrain.inWater(tmp[0], tmp[1]);
        if (on && cross < 0) cross = s;
        if (!on && cross >= 0) { open.push([cross - 0.5, s + 0.5]); cross = -1; }
      }
      if (cross >= 0) open.push([cross - 0.5, L]);
      open.sort((a, b) => a[0] - b[0]);
      let from = g0;
      const spans: [number, number][] = [];
      for (const [a, b] of open) {
        if (a > from) spans.push([from, Math.min(a, L - g1)]);
        from = Math.max(from, b);
      }
      spans.push([from, L - g1]);
      // A run's end lying on the other carriageway's lanes (one-way, running against this one, not meeting it at a node,
      // not just its end cap), where a divided street's two carriageways close up past a plain node (no junction keep
      // there), goes back until the belt is clear of them: 白塔东路 #3039's belt began
      // 7 m out on #2428's lanes past node 3451, and the oncoming traffic drove through it (red7 批二, (400,582)).
      // Only the ends, only edges not meeting this one (its own next stretch and the cross streets at its junctions
      // are what keep() is for), and a run is shortened, never dropped under MIN_RUN for it.
      const inRoad = (s: number) => {
        let hit = false;
        for (const off of [inner, outer]) {
          graph.point(leg, s, off, tmp);
          const x = tmp[0], y = tmp[1], tx = tmp[2], ty = tmp[3];
          graph.forEachNear(x, y, 14, (o, os, dist) => {
            if (hit || o === e || o.oneway === 0 || o.elevated || o.k > RoadClass.Minor || (o.s !== null && o.s >= RoadStandard.Lane)) return;
            if (dist >= o.w / 2 - 0.3 || os <= 0.01 || os >= o.line.length - 0.01) return;
            if ([o.a, o.b].some((n) => n === e.a || n === e.b)) return;
            graph.point({ edge: o, dir: 1 }, os, 0, tmp);
            if ((tmp[2] * tx + tmp[3] * ty) * o.oneway < -0.5) hit = true;
          });
        }
        return hit;
      };
      const kind = { red: road?.vh === 1, tree: road?.vt ?? -1, scale: road?.vs ?? 1.15 };
      for (let [s0, s1] of spans) {
        if (s1 - s0 < MIN_RUN) continue;
        while (s1 - s0 > 1 && inRoad(s0)) s0 += 0.5;
        while (s1 - s0 > 1 && inRoad(s1)) s1 -= 0.5;
        this.runs.push({ edge: e, inner, outer, s0, s1, ...kind, island: false, kerb: false });
      }
      for (const [s0, s1] of islands) if (s1 - s0 >= 3) this.runs.push({ edge: e, inner, outer, s0, s1, ...kind, island: true, kerb: false });
      for (const [s0, s1] of stones) if (s1 - s0 >= 0.6) this.runs.push({ edge: e, inner, outer, s0, s1, ...kind, island: true, kerb: false });
      // (An island reaching past this edge's end goes on over the same carriageway's next edge where its belt is only
      // drawn open (fo, a short 无 stretch of the 路面表), which lays no belt of its own: 凤凰街's shelter at (374,-241)
      // stood 0.2 m past the end on the asphalt, R70.)
      for (const t of stopsOn.get(e.id) ?? []) {
        for (const [node, over] of [[end, t + ISLAND - L], [start, ISLAND - t]] as [number, number][]) {
          if (over <= 0 || graph.nodes[node].edges.length !== 2) continue;
          const next = graph.edges[graph.nodes[node].edges.find((id) => id !== e.id)!];
          if (!next?.open || next.name !== e.name || next.oneway === 0 || next.elevated || next.belt <= 0) continue;
          const nl = next.line.length, atStart = (next.oneway > 0 ? next.a : next.b) === node;
          const [s0, s1] = atStart ? [0, Math.min(over, nl)] : [Math.max(0, nl - over), nl];
          const nOuter = next.beltLeft ? -next.w / 2 + next.belt : next.w / 2 - next.fence;
          this.runs.push({ edge: next, inner: nOuter - next.belt, outer: nOuter, s0, s1, ...kind, island: true, kerb: false });
        }
      }
    }
    // The kerb hedges (新市路): open round the corners into the cross streets, where a zebra crossing
    // meets the kerb and in front of the bus shelters.
    for (const e of graph.edges) {
      if (!e.kerbHedge || e.elevated || !e.oneway) continue;
      const leg: Leg = { edge: e, dir: e.oneway };
      const L = e.line.length;
      const inner = e.w / 2 + KERB_HEDGE.inner, outer = e.w / 2 + KERB_HEDGE.outer;
      const keep = (node: number) => (graph.isJunction(node) ? graph.clearance(node, e, outer, 0.42) + KERB_CORNER : 0);
      const g0 = keep(e.oneway > 0 ? e.a : e.b), g1 = keep(e.oneway > 0 ? e.b : e.a);
      const open: [number, number][] = (kerbStopsOn.get(e.id) ?? []).map((t) => [t - ISLAND, t + ISLAND]);
      let cross = -1;
      for (let s = g0; s <= L - g1; s += 0.5) {
        // (The crossing is painted on the street, just off the kerb.)
        graph.point(leg, s, e.w / 2 - 0.6, tmp);
        const on = gap(tmp[0], tmp[1]) || this.terrain.inWater(tmp[0], tmp[1]);
        if (on && cross < 0) cross = s;
        if (!on && cross >= 0) { open.push([cross - 1, s + 1]); cross = -1; }
      }
      if (cross >= 0) open.push([cross - 1, L]);
      open.sort((a, b) => a[0] - b[0]);
      let from = g0;
      for (const [a, b] of open) {
        if (Math.min(a, L - g1) - from >= MIN_KERB_RUN) this.runs.push(this.kerbRun(e, inner, outer, from, Math.min(a, L - g1)));
        from = Math.max(from, b);
      }
      if (L - g1 - from >= MIN_KERB_RUN) this.runs.push(this.kerbRun(e, inner, outer, from, L - g1));
    }
    // The 乐桥 beds, open where a crossing runs through.
    for (const strip of world.plantedBeds ?? []) {
      const n = strip.length / 4;
      const st = (i: number) => strip.slice(i * 4, i * 4 + 4);
      const open: boolean[] = [];
      for (let i = 0; i + 1 < n; i++) {
        const a = st(i), b = st(i + 1);
        const mx = (a[0] + b[0] + a[2] + b[2]) / 4, my = (a[1] + b[1] + a[3] + b[3]) / 4;
        open.push(gap((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) || gap(mx, my) || this.terrain.inWater(mx, my));
      }
      // Stubs left between crossings stay open too, as on the belts.
      for (let i = 0; i + 1 < n;) {
        if (open[i]) { i++; continue; }
        let j = i, len = 0;
        for (; j + 1 < n && !open[j]; j++) len += Math.hypot(strip[j * 4 + 4] - strip[j * 4], strip[j * 4 + 5] - strip[j * 4 + 1]);
        if (len < MIN_RUN) for (let k = i; k < j; k++) open[k] = true;
        i = j;
      }
      for (let i = 0; i + 1 < n; i++) {
        if (open[i]) continue;
        const a = st(i), b = st(i + 1);
        const k0 = [a[0], a[1]], k1 = [b[0], b[1]], f0 = [a[2], a[3]], f1 = [b[2], b[3]];
        const w0 = Math.hypot(f0[0] - k0[0], f0[1] - k0[1]), w1 = Math.hypot(f1[0] - k1[0], f1[1] - k1[1]);
        const piece: BedPiece = {
          k0, k1, f0, f1, h0: lerp(k0, f0, Math.min(1, BED_HEDGE / Math.max(w0, 0.01))), h1: lerp(k1, f1, Math.min(1, BED_HEDGE / Math.max(w1, 0.01))),
          first: i === 0 || open[i - 1], last: i + 2 === n || open[i + 1],
        };
        const id = this.beds.length;
        this.beds.push(piece);
        const xs = [k0[0], k1[0], f0[0], f1[0]], ys = [k0[1], k1[1], f0[1], f1[1]];
        for (let cx = Math.floor(Math.min(...xs) / 10); cx <= Math.floor(Math.max(...xs) / 10); cx++) {
          for (let cy = Math.floor(Math.min(...ys) / 10); cy <= Math.floor(Math.max(...ys) / 10); cy++) {
            const key = `${cx},${cy}`;
            if (!this.bedGrid.has(key)) this.bedGrid.set(key, []);
            this.bedGrid.get(key)!.push(id);
          }
        }
      }
    }
  }

  private kerbRun(edge: GraphEdge, inner: number, outer: number, s0: number, s1: number): Run {
    return { edge, inner, outer, s0, s1, red: edge.kerbHedge === 2, tree: -1, scale: 1, island: false, kerb: true };
  }

  get count(): number {
    return this.runs.length;
  }

  /** Whether a map point is on a belt (planted or paved): it stands a kerb above the street. */
  contains(x: number, y: number): boolean {
    return this.runAt(x, y) !== null || this.bedAt(x, y) !== null;
  }

  /**
   * Points that read as in a belt (contains) but lie outside every belt piece drawn: sampled just past each run's two
   * ends, across its band, out to 6 m along its tangent (B154: past the ends of an edge the belt had read on for metres
   * where nothing is drawn). Each point once, rounded to 0.1 m.
   */
  strays(): [number, number][] {
    const out: [number, number][] = [], seen = new Set<string>();
    // (Within 0.6 m of a piece counts as on it: a piece's corners are set off along the polyline's mitred normals, so
    // its end runs a little aslant where contains cuts square, 0.3 m apart 4 m out on 齐门路's island at (113,836).)
    const drawn = (x: number, y: number) => [[0, 0], ...Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4) * 0.6, Math.sin((k * Math.PI) / 4) * 0.6])].some(([dx, dy]) => drawnAt(x + dx, y + dy));
    const drawnAt = (x: number, y: number) => {
      if (this.bedAt(x, y) !== null) return true;
      for (const r of this.near(x, y)) {
        for (const [sa, sb] of this.pieces(r)) {
          const i0 = this.at(r, sa, r.inner), i1 = this.at(r, sb, r.inner), o0 = this.at(r, sa, r.outer), o1 = this.at(r, sb, r.outer);
          if (inQuad(x, y, i0, i1, o1, o0)) return true;
        }
      }
      return false;
    };
    for (const r of this.runs) {
      for (const [s, sg] of [[r.s0, -1], [r.s1, 1]] as const) {
        for (const off of [r.inner + 0.1, (r.inner + r.outer) / 2, r.outer - 0.1]) {
          const p = this.at(r, s, off);
          for (const d of [0.3, 1, 2, 4, 6]) {
            const x = p[0] + p[2] * d * sg, y = p[1] + p[3] * d * sg;
            const k = `${Math.round(x * 10)},${Math.round(y * 10)}`;
            if (seen.has(k)) continue;
            seen.add(k);
            if (this.contains(x, y) && !drawn(x, y)) out.push([x, y]);
          }
        }
      }
    }
    return out;
  }

  /** Whether a bus stop at this point stands on an island in a belt. */
  islandAt(x: number, y: number): boolean {
    return this.runAt(x, y)?.island === true;
  }

  /** The shrubs planted at a map point: 0 none (or a paved island), 1 a green hedge, 2 red-leaved shrubs. */
  hedgeAt(x: number, y: number): number {
    const r = this.runAt(x, y);
    if (r) return r.island ? 0 : r.red ? 2 : 1;
    return this.bedAt(x, y) === 'hedge' ? 1 : 0;
  }

  /** Where a map point falls in a 乐桥 bed: in its hedge, on its lawn, or not in one. */
  private bedAt(x: number, y: number): 'hedge' | 'lawn' | null {
    for (const id of this.bedGrid.get(`${Math.floor(x / 10)},${Math.floor(y / 10)}`) ?? []) {
      const p = this.beds[id];
      if (!inQuad(x, y, p.k0, p.k1, p.f1, p.f0)) continue;
      return inQuad(x, y, p.k0, p.k1, p.h1, p.h0) ? 'hedge' : 'lawn';
    }
    return null;
  }

  private runAt(x: number, y: number): Run | null {
    for (const r of this.near(x, y)) {
      // Position along the leg and across it.
      let best = Infinity, along = 0, across = 0;
      this.graph.forEachNear(x, y, r.edge.w, (e, t, d) => {
        if (e !== r.edge || d >= best) return;
        best = d;
        along = e.oneway > 0 ? t : e.line.length - t;
        const p = this.graph.point({ edge: e, dir: e.oneway as 1 | -1 }, along, 0, this.tmp);
        // Right of travel is (ty, -tx).
        across = (x - p[0]) * p[3] - (y - p[1]) * p[2];
        // (A point past either end of the edge projects onto that end, clamped: it is not in a run reaching the end. It
        // read as in the belt over the next few metres beyond, on along the tangent where the street carries on with its
        // belt open (fo) or on the cross street, and the traffic there counted as driving in the belt, R70 → B154. Only
        // at the edge's two ends: at a bend inside it the closest point is the bend's, and the belt is drawn round it.)
        const L = e.line.length;
        if (along <= 1e-6 || along >= L - 1e-6) {
          const ahead = (x - p[0]) * p[2] + (y - p[1]) * p[3];
          if (along <= 1e-6 && ahead < -0.01) along = ahead;
          else if (along >= L - 1e-6 && ahead > 0.01) along = L + ahead;
        }
      });
      if (best < Infinity && along >= r.s0 && along <= r.s1 && across >= r.inner && across <= r.outer) return r;
    }
    return null;
  }

  private readonly tmp = [0, 0, 0, 0];
  private grid: Map<string, Run[]> | null = null;
  /** Runs whose bounds come within a few metres of a point. */
  private near(x: number, y: number): Run[] {
    if (!this.grid) {
      this.grid = new Map();
      for (const r of this.runs) {
        const pts = [this.at(r, r.s0, r.inner), this.at(r, r.s1, r.outer), this.at(r, (r.s0 + r.s1) / 2, r.inner)];
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let s = r.s0; s <= r.s1 + 0.01; s += Math.max(1, (r.s1 - r.s0) / 8)) for (const o of [r.inner, r.outer]) pts.push(this.at(r, Math.min(s, r.s1), o));
        for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
        for (let cx = Math.floor((x0 - 1) / 20); cx <= Math.floor((x1 + 1) / 20); cx++) {
          for (let cy = Math.floor((y0 - 1) / 20); cy <= Math.floor((y1 + 1) / 20); cy++) {
            const k = `${cx},${cy}`;
            if (!this.grid.has(k)) this.grid.set(k, []);
            this.grid.get(k)!.push(r);
          }
        }
      }
    }
    return this.grid.get(`${Math.floor(x / 20)},${Math.floor(y / 20)}`) ?? [];
  }

  /** Corners of a run's band at distance s: inner and outer edge points. */
  private at(r: Run, s: number, off: number): number[] {
    return this.graph.point({ edge: r.edge, dir: r.edge.oneway as 1 | -1 }, s, off, [0, 0, 0, 0]);
  }

  /** Pieces of a run, cut where its polyline bends. */
  private pieces(r: Run): [number, number][] {
    const e = r.edge, L = e.line.length;
    // Bends in travel order (distances along the leg).
    const bends = e.line.cum.slice(1, -1).map((c) => (e.oneway > 0 ? c : L - c)).filter((s) => s > r.s0 + 0.05 && s < r.s1 - 0.05).sort((a, b) => a - b);
    const cuts = [r.s0, ...bends, r.s1];
    const out: [number, number][] = [];
    for (let i = 0; i + 1 < cuts.length; i++) out.push([cuts[i], cuts[i + 1]]);
    return out;
  }

  /** Kerbs, soil and shrubs into the building chunks. */
  addTo(chunkAt: (x: number, y: number) => MeshBuilder): number {
    let tris = 0;
    const counted = new Map<MeshBuilder, number>();
    const at = (x: number, y: number) => {
      const b = chunkAt(x, y);
      if (!counted.has(b)) counted.set(b, b.triangleCount);
      return b;
    };
    for (const r of this.runs) {
      const ps = this.pieces(r);
      ps.forEach(([sa, sb], i) => {
        const i0 = this.at(r, sa, r.inner), i1 = this.at(r, sb, r.inner), o0 = this.at(r, sa, r.outer), o1 = this.at(r, sb, r.outer);
        this.piece(at((i0[0] + o1[0]) / 2, (i0[1] + o1[1]) / 2), i0, i1, o0, o1, r.island, r.red, i === 0, i === ps.length - 1, true,
          ...(r.kerb ? [TOP + KERB_HEDGE.lift, TOP - 0.02] as const : []));
      });
    }
    for (const p of this.beds) {
      const b = at((p.k0[0] + p.f1[0]) / 2, (p.k0[1] + p.f1[1]) / 2);
      // The slip road's own kerbstones stand in front of the hedge.
      this.piece(b, p.k0, p.k1, p.h0, p.h1, false, false, p.first, p.last, false);
      this.lawn(b, p);
    }
    for (const [b, n] of counted) tris += b.triangleCount - n;
    console.info(`[greenBelts] ${this.runs.length} runs, ${this.beds.length} bed pieces, ${tris} triangles`);
    return tris;
  }

  /**
   * One straight piece of belt from i (the kerb toward the road) to o: kerbstones both sides
   * (`roadKerb`: the one on the i side too), then paving for a bus stop island, or soil and the
   * clipped shrubs; faces across the run's ends. `level`: the kerbs' top (a kerb hedge's stands a little above
   * the pavement), `bottom`: where their faces start (the street, or just under the pavement).
   */
  private piece(b: MeshBuilder, i0: number[], i1: number[], o0: number[], o1: number[], island: boolean, red: boolean, start: boolean, end: boolean, roadKerb: boolean, level = TOP, bottom = 0.05): void {
    const width = (Math.hypot(o0[0] - i0[0], o0[1] - i0[1]) + Math.hypot(o1[0] - i1[0], o1[1] - i1[1])) / 2;
    const kf = Math.min(0.45, KERB / width), ki = roadKerb ? kf : 0;
    const ki0 = lerp(i0, o0, ki), ki1 = lerp(i1, o1, ki), ko0 = lerp(o0, i0, kf), ko1 = lerp(o1, i1, kf);
    const toInner = v3(i0[0] - o0[0], i0[1] - o0[1]).normalize(), toOuter = toInner.clone().negate();
    const len = Math.hypot(i1[0] - i0[0], i1[1] - i0[1]);
    const u0 = ((i0[0] * 0.37 + i0[1] * 0.61) % 13) / STONE_BAY, u1 = u0 + len / STONE_BAY;
    const stone = (v0: number, v1: number): Surface => ({ kind: Facade.Stone, seed: 7, uv: [[u0, v0 + 3], [u1, v0 + 3], [u1, v1 + 3], [u0, v1 + 3]] });
    // Kerbstones both sides: top and the face down to the road.
    if (roadKerb) b.quad(v3(i0[0], i0[1], level), v3(i1[0], i1[1], level), v3(ki1[0], ki1[1], level), v3(ki0[0], ki0[1], level), TINT.kerb, UP, stone(0, KERB));
    b.quad(v3(o0[0], o0[1], level), v3(o1[0], o1[1], level), v3(ko1[0], ko1[1], level), v3(ko0[0], ko0[1], level), TINT.kerb, UP, stone(0, KERB));
    // (The lower band of each face darkened, the gutter line at the foot of the kerb: ISSUES B100.)
    const foot = Math.max(bottom, level - 0.07);
    b.quad(v3(i0[0], i0[1], foot), v3(i1[0], i1[1], foot), v3(i1[0], i1[1], level), v3(i0[0], i0[1], level), TINT.face, toInner, stone(foot, level));
    b.quad(v3(o0[0], o0[1], foot), v3(o1[0], o1[1], foot), v3(o1[0], o1[1], level), v3(o0[0], o0[1], level), TINT.face, toOuter, stone(foot, level));
    if (foot > bottom) {
      b.quad(v3(i0[0], i0[1], bottom), v3(i1[0], i1[1], bottom), v3(i1[0], i1[1], foot), v3(i0[0], i0[1], foot), TINT.faceFoot, toInner, stone(bottom, foot));
      b.quad(v3(o0[0], o0[1], bottom), v3(o1[0], o1[1], bottom), v3(o1[0], o1[1], foot), v3(o0[0], o0[1], foot), TINT.faceFoot, toOuter, stone(bottom, foot));
    }
    if (island) {
      // Paved between the kerbs, for the people waiting.
      b.quad(v3(ki0[0], ki0[1], level), v3(ki1[0], ki1[1], level), v3(ko1[0], ko1[1], level), v3(ko0[0], ko0[1], level), TINT.paving, UP,
        { kind: Facade.Sidewalk, seed: 3, uv: [[u0 * (STONE_BAY / SIDEWALK_BAY), 0], [u1 * (STONE_BAY / SIDEWALK_BAY), 0], [u1 * (STONE_BAY / SIDEWALK_BAY), width], [u0 * (STONE_BAY / SIDEWALK_BAY), width]] });
      for (const [a, c, sgn, last] of [[i0, o0, -1, start], [i1, o1, 1, end]] as const) {
        if (!last) continue;
        const dir = v3((i1[0] - i0[0]) * sgn, (i1[1] - i0[1]) * sgn).normalize();
        b.quad(v3(a[0], a[1], bottom), v3(c[0], c[1], bottom), v3(c[0], c[1], level), v3(a[0], a[1], level), TINT.face, dir);
      }
      return;
    }
    // Soil, then the shrubs a little in from the kerbs.
    b.quad(v3(ki0[0], ki0[1], level - 0.02), v3(ki1[0], ki1[1], level - 0.02), v3(ko1[0], ko1[1], level - 0.02), v3(ko0[0], ko0[1], level - 0.02), REAL_GREENS ? tint.copy(TINT.soil).multiplyScalar(0.62) : TINT.soil, UP);
    const hf = Math.min(0.45, (KERB + 0.12) / width), hfi = roadKerb ? hf : Math.min(0.45, 0.12 / width);
    const hi0 = lerp(i0, o0, hfi), hi1 = lerp(i1, o1, hfi), ho0 = lerp(o0, i0, hf), ho1 = lerp(o1, i1, hf);
    const top = level + (red ? RED_SHRUB : HEDGE);
    const look = REAL_GREENS ? REAL_HEDGE : TINT;
    const side = red ? look.red : look.hedge, cap = red ? look.redTop : look.hedgeTop;
    // Clipped in blocks a metre or so long, each a little higher or lower and lighter or darker than the next.
    const blocks = Math.max(1, Math.round(len / 0.8));
    const along = v3(i1[0] - i0[0], i1[1] - i0[1]).normalize();
    if (REAL_GREENS) {
      // ?real=1 (world/realGreens.ts): not a row of boxes. The hedge's section has round shoulders and a drawn-in
      // foot (hedgeSection); from station to station along it, its height and width drift by a hand's width, by
      // where on the map it is; a run's two ends are drawn in to a round head over the last 40 cm. All inside the
      // box's footprint, which stays what walks into it finds (walls()).
      const fs: number[] = [];
      for (let k = 0; k <= blocks; k++) fs.push(k / blocks);
      const head = [0.12, 0.38].map((d) => d / len).filter((f) => f < 0.4);
      if (start) fs.push(...head);
      if (end) fs.push(...head.map((f) => 1 - f));
      fs.sort((p, q) => p - q);
      const stations = fs.filter((f, i) => i === 0 || (f - fs[i - 1]) * len > 0.05).map((f) => {
        const a = lerp(hi0, hi1, f), c = lerp(ho0, ho1, f), mx = (a[0] + c[0]) / 2, my = (a[1] + c[1]) / 2;
        const toEnd = Math.min(start ? f * len : 9, end ? (1 - f) * len : 9);
        return {
          a, c, top: top + (drift(mx, my, 3.4, 1) - 0.5) * (red ? 0.1 : 0.16) + (drift(mx, my, 1.3, 2) - 0.5) * 0.04,
          inset: 0.02 + 0.1 * drift(mx, my, 2.7, 3), k: toEnd < 0.01 ? 0.42 : toEnd < 0.13 ? 0.8 : 1, shade: 0.9 + 0.2 * drift(mx, my, 5, 4),
        };
      });
      for (let k = 0; k + 1 < stations.length; k++) {
        const p = stations[k], q = stations[k + 1];
        const block: HedgeBlock = {
          a0: p.a, a1: q.a, c0: p.c, c1: q.c, level, top0: p.top, top1: q.top, in0: p.inset, in1: q.inset, k0: p.k, k1: q.k,
          red, shade: (p.shade + q.shade) / 2, start: start && k === 0, end: end && k === stations.length - 2,
        };
        this.blocks.push(block);
        const ua = ((p.a[0] * 0.37 + p.a[1] * 0.61) % 13) / HEDGE_BAY, ub = ua + Math.hypot(q.a[0] - p.a[0], q.a[1] - p.a[1]) / HEDGE_BAY;
        hedgeSolid(block, ua, ub, (pts, facing, topness, foot, uv) => {
          // (The band at the foot dark: where the hedge meets the soil is in its own shade.)
          const colour = tint.copy(side).lerp(cap, topness).multiplyScalar(block.shade * HEDGE_GAIN * (foot ? 0.5 : 1));
          b.quad(v3(pts[0][0], pts[0][1], pts[0][2]), v3(pts[1][0], pts[1][1], pts[1][2]), v3(pts[2][0], pts[2][1], pts[2][2]), v3(pts[3][0], pts[3][1], pts[3][2]), colour,
            v3(facing[0], facing[1], facing[2]).normalize(), { kind: Facade.Hedge, seed: k, uv });
        });
      }
    }
    for (let k = 0; k < blocks && !REAL_GREENS; k++) {
      const f0 = k / blocks, f1 = (k + 1) / blocks;
      const h = Math.sin((i0[0] + i0[1]) * 3.1 + k * 12.9898) * 43758.5453;
      const jitter = h - Math.floor(h);
      const t = top + (jitter - 0.5) * (red ? 0.1 : 0.2);
      const shade = 0.88 + jitter * 0.22;
      const sc = tint.copy(side).multiplyScalar(shade * HEDGE_GAIN), cc = tint2.copy(cap).multiplyScalar(shade * HEDGE_GAIN);
      const a0 = lerp(hi0, hi1, f0), a1 = lerp(hi0, hi1, f1), c0 = lerp(ho0, ho1, f0), c1 = lerp(ho0, ho1, f1);
      // Leaves textured along the hedge (u in metres from a point fixed in the map, v the height).
      const ua = ((a0[0] * 0.37 + a0[1] * 0.61) % 13) / HEDGE_BAY, ub = ua + (len / blocks) / HEDGE_BAY;
      const leaves = (y0: number, y1: number): Surface => ({ kind: Facade.Hedge, seed: k, uv: [[ua, y0], [ub, y0], [ub, y1], [ua, y1]] });
      const bw = Math.hypot(c0[0] - a0[0], c0[1] - a0[1]);
      b.quad(v3(a0[0], a0[1], level), v3(a1[0], a1[1], level), v3(a1[0], a1[1], t), v3(a0[0], a0[1], t), sc, toInner, leaves(level, t));
      b.quad(v3(c0[0], c0[1], level), v3(c1[0], c1[1], level), v3(c1[0], c1[1], t), v3(c0[0], c0[1], t), sc, toOuter, leaves(level, t));
      b.quad(v3(a0[0], a0[1], t), v3(a1[0], a1[1], t), v3(c1[0], c1[1], t), v3(c0[0], c0[1], t), cc, UP,
        { kind: Facade.Hedge, seed: k, uv: [[ua, 0.1], [ub, 0.1], [ub, 0.1 + bw], [ua, 0.1 + bw]] });
      // The step up or down to the next block.
      for (const [p, q, f, dir] of [[a0, c0, f0, -1], [a1, c1, f1, 1]] as const) {
        if (f > 0 && f < 1) b.quad(v3(p[0], p[1], level), v3(q[0], q[1], level), v3(q[0], q[1], t), v3(p[0], p[1], t), sc, along.clone().multiplyScalar(dir), { kind: Facade.Hedge, seed: k, uv: [[0, level], [bw / HEDGE_BAY, level], [bw / HEDGE_BAY, t], [0, t]] });
      }
      // Fringe: shoots standing up from the clipped top, along its edges and its middle.
      for (const fx of [0.04, 0.27, 0.5, 0.73, 0.96]) {
        const p = lerp(a0, c0, fx), q = lerp(a1, c1, fx);
        this.fringe.push(p[0], p[1], q[0], q[1], t, red ? 1 : 0, shade);
      }
    }
    // Ends of the run: the kerb's end face and the hedge's.
    const ends: [number[], number[], number[], number[], number][] = [];
    if (start) ends.push([i0, o0, hi0, ho0, -1]);
    if (end) ends.push([i1, o1, hi1, ho1, 1]);
    for (const [a, c, ha, hc, sgn] of ends) {
      const dir = v3((i1[0] - i0[0]) * sgn, (i1[1] - i0[1]) * sgn).normalize();
      b.quad(v3(a[0], a[1], bottom), v3(c[0], c[1], bottom), v3(c[0], c[1], level), v3(a[0], a[1], level), TINT.face, dir);
      // (?real=1: the hedge's round head is its own, above.)
      if (!REAL_GREENS) b.quad(v3(ha[0], ha[1], level), v3(hc[0], hc[1], level), v3(hc[0], hc[1], top), v3(ha[0], ha[1], top), side, dir);
    }
  }

  /** A 乐桥 bed's lawn, from behind its hedge to the cutting's flower boxes, a little below the kerbs. */
  private lawn(b: MeshBuilder, p: BedPiece): void {
    const w0 = Math.hypot(p.f0[0] - p.h0[0], p.f0[1] - p.h0[1]), w1 = Math.hypot(p.f1[0] - p.h1[0], p.f1[1] - p.h1[1]);
    if (w0 < 0.05 && w1 < 0.05) return;
    b.quad(v3(p.h0[0], p.h0[1], LAWN_TOP), v3(p.h1[0], p.h1[1], LAWN_TOP), v3(p.f1[0], p.f1[1], LAWN_TOP), v3(p.f0[0], p.f0[1], LAWN_TOP), TINT.lawn, UP);
    // Its edge against the flower boxes (seen where the cutting is too shallow for them), and its ends.
    const toFar = v3(p.f0[0] - p.h0[0], p.f0[1] - p.h0[1]).normalize();
    b.quad(v3(p.f0[0], p.f0[1], 0.05), v3(p.f1[0], p.f1[1], 0.05), v3(p.f1[0], p.f1[1], LAWN_TOP), v3(p.f0[0], p.f0[1], LAWN_TOP), TINT.face, toFar);
    for (const [h, f, sgn, last] of [[p.h0, p.f0, -1, p.first], [p.h1, p.f1, 1, p.last]] as const) {
      if (!last) continue;
      const dir = v3((p.k1[0] - p.k0[0]) * sgn, (p.k1[1] - p.k0[1]) * sgn).normalize();
      b.quad(v3(h[0], h[1], 0.05), v3(f[0], f[1], 0.05), v3(f[0], f[1], LAWN_TOP), v3(h[0], h[1], LAWN_TOP), TINT.face, dir);
    }
  }

  /**
   * The hedges' fringes (docs/art-style.html, step 4): upright leaf cards along their tops, in the
   * tree material, in 100 m chunks to be drawn only nearby. Call after addTo.
   */
  fringes(): THREE.Group {
    // (?real=1: scanned leaves over every face, world/realGreens.ts.)
    const group = REAL_GREENS ? hedgeCards(this.blocks) : new THREE.Group();
    group.name = 'hedge-fringes';
    if (REAL_GREENS) {
      // The grass standing on the town's lawns goes in with them (the group is already in the scene, and the
      // planting is one thing under ?real=1): the parks' lawns, off the buildings and the paved squares; 网师园's
      // lawn west of the tablet wall too (a landmark's own, drawn in scenicGates; B250).
      const w = this.world!;
      const trunks: number[] = [];
      for (let i = 0; i + TREE_STRIDE - 1 < w.trees.length; i += TREE_STRIDE) if (w.trees[i + 3] !== TreeKind.Shrub) trunks.push(w.trees[i], w.trees[i + 1]);
      group.add(lawnTufts([...w.green.filter((g) => g.k !== 1), ...wangshiLawns(w), ...vergesOf(w.verges).filter((v) => v.k === 2)], [...w.buildings, ...w.plazas], trunks, this.terrain,
        (color, flat) => shaded({ vertexColors: true, color, side: flat ? THREE.FrontSide : THREE.DoubleSide, polygonOffset: flat, polygonOffsetFactor: flat ? -3 : 0, polygonOffsetUnits: flat ? -6 : 0 }, { roughness: 0.95 }),
        TINT.lawn, SURFACE_Y.green, SCAN_NOISE_GLSL));
      // The lawns behind the pavements (WorldData.verges, 沿街不留裸地), raised to VERGE_Y.lawn: the ground asked how far
      // above that it is, so the grass stands on them and not on the paving or the pavements round them.
      const verge = vergesOf(w.verges).filter((v) => v.k === 1);
      if (verge.length) group.add(lawnTufts(verge, [...w.buildings, ...w.plazas], trunks, { heightAt: (x, y) => this.terrain.heightAt(x, y) - VERGE_Y.lawn },
        (color, flat) => shaded({ vertexColors: true, color, side: flat ? THREE.FrontSide : THREE.DoubleSide, polygonOffset: flat, polygonOffsetFactor: flat ? -3 : 0, polygonOffsetUnits: flat ? -6 : 0 }, { roughness: 0.95 }),
        TINT.lawn, VERGE_Y.lawn, SCAN_NOISE_GLSL));
      return group;
    }
    const chunks = new Map<string, { pos: number[]; nor: number[]; col: number[]; uv: number[] }>();
    const F = this.fringe;
    for (let i = 0; i + 6 < F.length; i += 7) {
      const [x0, y0, x1, y1, top, red, shade] = F.slice(i, i + 7);
      const key = `${Math.floor(x0 / 100)},${Math.floor(y0 / 100)}`;
      if (!chunks.has(key)) chunks.set(key, { pos: [], nor: [], col: [], uv: [] });
      const c = chunks.get(key)!;
      const len = Math.hypot(x1 - x0, y1 - y0), span = Math.min(0.95, len / HEDGE_BAY);
      // A stretch of the fringe strip starting somewhere along it; green half on top, red below.
      const h = Math.abs(Math.sin(x0 * 12.9898 + y0 * 78.233) * 43758.5453) % 1;
      const [u0, v0, u1, v1] = cellUv(Leaf.Fringe, h * (1 - span), red ? 0 : 0.5, h * (1 - span) + span, red ? 0.5 : 1);
      const lo = top - 0.1, hi = top + FRINGE - 0.1;
      const corners = [[x0, lo, y0, u0, v0], [x1, lo, y1, u1, v0], [x1, hi, y1, u1, v1], [x0, hi, y0, u0, v1]];
      const k = Math.min(1, shade);
      for (const j of [0, 1, 2, 0, 2, 3]) {
        const [x, y, n, u, v] = corners[j];
        c.pos.push(x, y, -n);
        c.nor.push(0, 1, 0);
        c.col.push(k, k, k);
        c.uv.push(u, v);
      }
    }
    const material = leafMaterial();
    for (const c of chunks.values()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(c.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(c.nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(c.col, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(c.uv, 2));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, material);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    return group;
  }

  /** Both long sides of every run as solid walls (x0, y0, x1, y1, top) for the collider. */
  walls(): number[] {
    const out: number[] = [];
    for (const r of this.runs) {
      // An island is open to walk on and off.
      if (r.island) continue;
      for (const [sa, sb] of this.pieces(r)) {
        for (const off of [r.inner, r.outer]) {
          const a = this.at(r, sa, off), b = this.at(r, sb, off);
          out.push(a[0], a[1], b[0], b[1], TOP + HEDGE + (r.kerb ? KERB_HEDGE.lift : 0));
        }
      }
      // And across the ends.
      for (const s of [r.s0, r.s1]) {
        const a = this.at(r, s, r.inner), b = this.at(r, s, r.outer);
        out.push(a[0], a[1], b[0], b[1], TOP + HEDGE + (r.kerb ? KERB_HEDGE.lift : 0));
      }
    }
    // The hedges along the 乐桥 beds.
    for (const p of this.beds) {
      out.push(p.k0[0], p.k0[1], p.k1[0], p.k1[1], TOP + HEDGE, p.h0[0], p.h0[1], p.h1[0], p.h1[1], TOP + HEDGE);
      if (p.first) out.push(p.k0[0], p.k0[1], p.h0[0], p.h0[1], TOP + HEDGE);
      if (p.last) out.push(p.k1[0], p.k1[1], p.h1[0], p.h1[1], TOP + HEDGE);
    }
    return out;
  }

  /**
   * Trees along the belts ([x, y, scale, kind] each, as WorldData.trees; plane
   * trees and camphors with whitewashed trunks) and the lamps ([x, y, angle],
   * the pair of lanterns square across the road).
   */
  planting(): { trees: number[]; lamps: number[] } {
    const trees: number[] = [], lamps: number[] = [];
    for (const r of this.runs) {
      // (A kerb hedge's trees and lamps are the street's own, streetscape.mjs's.)
      if (r.island || r.kerb) continue;
      const mid = (r.inner + r.outer) / 2, len = r.s1 - r.s0;
      // (Diced by where the edge runs, not its number: taking a street out elsewhere left these trees as they were, B134 r11.)
      const ep = r.edge.line.pts, at = (ep[0] * 0.731 + ep[1] * 1.379 + ep[ep.length - 2] * 2.117 + ep[ep.length - 1] * 0.577) % 997;
      const hash = (s: number) => Math.abs(Math.sin(s * 12.9898 + at * 78.233) * 43758.5453) % 1;
      if (r.tree >= 0 && len > 4) {
        const n = Math.max(1, Math.round((len - 2) / TREE_STEP));
        const step = (len - 2) / n;
        for (let k = 0; k <= n; k++) {
          const p = this.at(r, r.s0 + 1 + k * step, mid);
          const s = r.scale * (0.9 + hash(k) * 0.22);
          trees.push(Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10, Math.round(s * 100) / 100, r.tree === TreeKind.Plane ? TreeKind.PlaneStreet : r.tree === TreeKind.Camphor ? TreeKind.CamphorStreet : r.tree);
        }
      }
      if (len > 10) {
        // Halfway between two trees, every few trees.
        const trees = Math.max(1, Math.round((len - 2) / TREE_STEP)), tstep = (len - 2) / trees;
        const every = Math.max(1, Math.round(LAMP_STEP / tstep));
        for (let k = Math.floor(every / 2); k < trees; k += every) {
          const s = r.s0 + 1 + (k + 0.5) * tstep;
          const p = this.at(r, s, mid);
          lamps.push(Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10, Math.round(Math.atan2(-p[2], p[3]) * 1000) / 1000);
        }
      }
    }
    return { trees, lamps };
  }
}
