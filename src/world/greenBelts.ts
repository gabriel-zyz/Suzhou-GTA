import * as THREE from 'three';
import { FACADE_LAYOUT, Facade } from './facadeAtlas';
import { MeshBuilder, v3, type Surface } from './meshBuilder';
import type { GraphEdge, Leg, RoadGraph } from './roadGraph';
import type { Terrain } from './terrain';
import { BUS_STOP_STRIDE, TreeKind, type WorldData } from './types';

// The planted belts (机非分隔带) of the three-panel main roads (三块板, 人民路):
// a kerbed strip between the motor lanes and the non-motor lane, with a
// clipped hedge (or red-leaved shrubs) and a row of trees, plane trees with
// whitewashed trunks along most of 人民路, and the two-lantern lamps. Open at
// the junctions and the zebra crossings. Where a bus stop stands in the belt
// (an island stop: the bus stops in the motor lane, the e-bikes pass behind)
// the belt is paved instead. Hedges stop people; cars plough through them.

const TOP = 0.27;
const KERB = 0.2;
const HEDGE = 0.78;
const RED_SHRUB = 0.5;
/** Trees along a belt, and lamps. */
const TREE_STEP = 6.5;
const LAMP_STEP = 32;
/** Half the length of a bus stop island's paving (the shelter is 7.2 m long). */
const ISLAND = 4.6;
const STONE_BAY = FACADE_LAYOUT[Facade.Stone].bay;
const SIDEWALK_BAY = FACADE_LAYOUT[Facade.Sidewalk].bay;
const UP = new THREE.Vector3(0, 1, 0);
const tint = new THREE.Color(), tint2 = new THREE.Color();
const TINT = {
  kerb: new THREE.Color('#f1efe9'),
  paving: new THREE.Color('#ffffff'),
  face: new THREE.Color('#d6d3ca'),
  soil: new THREE.Color('#5a4e3f'),
  hedge: new THREE.Color('#355423'),
  hedgeTop: new THREE.Color('#47702c'),
  red: new THREE.Color('#5e3634'),
  redTop: new THREE.Color('#7a3f3a'),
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
}

export class GreenBelts {
  private readonly runs: Run[] = [];

  /**
   * `gap`: where the zebra crossings cut through (Signals.onCrosswalk); the
   * bus stops standing in a belt (WorldData.busStops) get a paved island.
   */
  constructor(private readonly graph: RoadGraph, private readonly terrain: Terrain, world: WorldData, gap: (x: number, y: number) => boolean) {
    const tmp = [0, 0, 0, 0];
    // Bus stops standing in a belt, by its leg (as distances along its travel).
    const stops = world.busStops ?? [];
    const stopsOn = new Map<number, number[]>();
    for (let i = 0; i + BUS_STOP_STRIDE - 1 < stops.length; i += BUS_STOP_STRIDE) {
      const x = stops[i], y = stops[i + 1];
      graph.forEachNear(x, y, 14, (edge, s) => {
        if (!edge.belt || edge.elevated) return;
        const t = edge.oneway > 0 ? s : edge.line.length - s;
        graph.point({ edge, dir: edge.oneway as 1 | -1 }, t, edge.w / 2 - edge.fence - edge.belt / 2, tmp);
        if (Math.hypot(tmp[0] - x, tmp[1] - y) > edge.belt / 2 + 0.6) return;
        if (!stopsOn.has(edge.id)) stopsOn.set(edge.id, []);
        stopsOn.get(edge.id)!.push(t);
      });
    }
    for (const e of graph.edges) {
      if (!e.belt || e.elevated || !e.oneway) continue;
      const road = world.roads[e.road];
      const outer = e.w / 2 - e.fence, inner = outer - e.belt;
      const leg: Leg = { edge: e, dir: e.oneway };
      const L = e.line.length;
      const start = e.oneway > 0 ? e.a : e.b, end = e.oneway > 0 ? e.b : e.a;
      // (The same road carrying on through a bend, within 25°, isn't a cross street.)
      const g0 = graph.isJunction(start) ? graph.clearance(start, e, outer, 0.42) + 1.5 : 0;
      const g1 = graph.isJunction(end) ? graph.clearance(end, e, outer, 0.42) + 1.5 : 0;
      // Closed stretches: between the junctions, less the crossings; the bus stops' islands apart.
      const islands: [number, number][] = (stopsOn.get(e.id) ?? []).map((t) => [Math.max(g0, t - ISLAND), Math.min(L - g1, t + ISLAND)]);
      const open: [number, number][] = [...islands];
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
      const kind = { red: road?.vh === 1, tree: road?.vt ?? -1, scale: road?.vs ?? 1.15 };
      for (const [s0, s1] of spans) if (s1 - s0 >= 3) this.runs.push({ edge: e, inner, outer, s0, s1, ...kind, island: false });
      for (const [s0, s1] of islands) if (s1 - s0 >= 3) this.runs.push({ edge: e, inner, outer, s0, s1, ...kind, island: true });
    }
  }

  get count(): number {
    return this.runs.length;
  }

  /** Whether a map point is on a belt (planted or paved): it stands a kerb above the street. */
  contains(x: number, y: number): boolean {
    return this.runAt(x, y) !== null;
  }

  /** Whether a bus stop at this point stands on an island in a belt. */
  islandAt(x: number, y: number): boolean {
    return this.runAt(x, y)?.island === true;
  }

  /** The shrubs planted at a map point: 0 none (or a paved island), 1 a green hedge, 2 red-leaved shrubs. */
  hedgeAt(x: number, y: number): number {
    const r = this.runAt(x, y);
    return !r || r.island ? 0 : r.red ? 2 : 1;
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
    for (const r of this.runs) {
      const ps = this.pieces(r);
      ps.forEach(([sa, sb], i) => {
        const i0 = this.at(r, sa, r.inner), i1 = this.at(r, sb, r.inner), o0 = this.at(r, sa, r.outer), o1 = this.at(r, sb, r.outer);
        const b = chunkAt((i0[0] + o1[0]) / 2, (i0[1] + o1[1]) / 2);
        if (!counted.has(b)) counted.set(b, b.triangleCount);
        const lerp = (p: number[], q: number[], f: number) => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
        const width = r.outer - r.inner, kf = Math.min(0.45, KERB / width);
        const ki0 = lerp(i0, o0, kf), ki1 = lerp(i1, o1, kf), ko0 = lerp(o0, i0, kf), ko1 = lerp(o1, i1, kf);
        const toInner = v3(i0[0] - o0[0], i0[1] - o0[1]).normalize(), toOuter = toInner.clone().negate();
        const len = Math.hypot(i1[0] - i0[0], i1[1] - i0[1]);
        const u0 = ((i0[0] * 0.37 + i0[1] * 0.61) % 13) / STONE_BAY, u1 = u0 + len / STONE_BAY;
        const stone = (v0: number, v1: number): Surface => ({ kind: Facade.Stone, seed: 7, uv: [[u0, v0 + 3], [u1, v0 + 3], [u1, v1 + 3], [u0, v1 + 3]] });
        // Kerbstones both sides: top and the face down to the road.
        b.quad(v3(i0[0], i0[1], TOP), v3(i1[0], i1[1], TOP), v3(ki1[0], ki1[1], TOP), v3(ki0[0], ki0[1], TOP), TINT.kerb, UP, stone(0, KERB));
        b.quad(v3(o0[0], o0[1], TOP), v3(o1[0], o1[1], TOP), v3(ko1[0], ko1[1], TOP), v3(ko0[0], ko0[1], TOP), TINT.kerb, UP, stone(0, KERB));
        b.quad(v3(i0[0], i0[1], 0.05), v3(i1[0], i1[1], 0.05), v3(i1[0], i1[1], TOP), v3(i0[0], i0[1], TOP), TINT.face, toInner, stone(0.05, TOP));
        b.quad(v3(o0[0], o0[1], 0.05), v3(o1[0], o1[1], 0.05), v3(o1[0], o1[1], TOP), v3(o0[0], o0[1], TOP), TINT.face, toOuter, stone(0.05, TOP));
        if (r.island) {
          // Paved between the kerbs, for the people waiting.
          b.quad(v3(ki0[0], ki0[1], TOP), v3(ki1[0], ki1[1], TOP), v3(ko1[0], ko1[1], TOP), v3(ko0[0], ko0[1], TOP), TINT.paving, UP,
            { kind: Facade.Sidewalk, seed: 3, uv: [[u0 * (STONE_BAY / SIDEWALK_BAY), 0], [u1 * (STONE_BAY / SIDEWALK_BAY), 0], [u1 * (STONE_BAY / SIDEWALK_BAY), width], [u0 * (STONE_BAY / SIDEWALK_BAY), width]] });
          for (const [a, c, sgn, end] of [[i0, o0, -1, i === 0], [i1, o1, 1, i === ps.length - 1]] as const) {
            if (!end) continue;
            const dir = v3((i1[0] - i0[0]) * sgn, (i1[1] - i0[1]) * sgn).normalize();
            b.quad(v3(a[0], a[1], 0.05), v3(c[0], c[1], 0.05), v3(c[0], c[1], TOP), v3(a[0], a[1], TOP), TINT.face, dir);
          }
          return;
        }
        // Soil, then the shrubs a little in from the kerbs.
        b.quad(v3(ki0[0], ki0[1], TOP - 0.02), v3(ki1[0], ki1[1], TOP - 0.02), v3(ko1[0], ko1[1], TOP - 0.02), v3(ko0[0], ko0[1], TOP - 0.02), TINT.soil, UP);
        const hf = Math.min(0.45, (KERB + 0.12) / width);
        const hi0 = lerp(i0, o0, hf), hi1 = lerp(i1, o1, hf), ho0 = lerp(o0, i0, hf), ho1 = lerp(o1, i1, hf);
        const top = TOP + (r.red ? RED_SHRUB : HEDGE);
        const side = r.red ? TINT.red : TINT.hedge, cap = r.red ? TINT.redTop : TINT.hedgeTop;
        // Clipped in blocks a metre or so long, each a little higher or lower and lighter or darker than the next.
        const blocks = Math.max(1, Math.round(len / 0.8));
        const along = v3(i1[0] - i0[0], i1[1] - i0[1]).normalize();
        for (let k = 0; k < blocks; k++) {
          const f0 = k / blocks, f1 = (k + 1) / blocks;
          const h = Math.sin((i0[0] + i0[1]) * 3.1 + k * 12.9898) * 43758.5453;
          const jitter = h - Math.floor(h);
          const t = top + (jitter - 0.5) * (r.red ? 0.1 : 0.2);
          const shade = 0.88 + jitter * 0.22;
          const sc = tint.copy(side).multiplyScalar(shade), cc = tint2.copy(cap).multiplyScalar(shade);
          const a0 = lerp(hi0, hi1, f0), a1 = lerp(hi0, hi1, f1), c0 = lerp(ho0, ho1, f0), c1 = lerp(ho0, ho1, f1);
          b.quad(v3(a0[0], a0[1], TOP), v3(a1[0], a1[1], TOP), v3(a1[0], a1[1], t), v3(a0[0], a0[1], t), sc, toInner);
          b.quad(v3(c0[0], c0[1], TOP), v3(c1[0], c1[1], TOP), v3(c1[0], c1[1], t), v3(c0[0], c0[1], t), sc, toOuter);
          b.quad(v3(a0[0], a0[1], t), v3(a1[0], a1[1], t), v3(c1[0], c1[1], t), v3(c0[0], c0[1], t), cc, UP);
          // The step up or down to the next block.
          for (const [p, q, f, dir] of [[a0, c0, f0, -1], [a1, c1, f1, 1]] as const) {
            if (f > 0 && f < 1) b.quad(v3(p[0], p[1], TOP), v3(q[0], q[1], TOP), v3(q[0], q[1], t), v3(p[0], p[1], t), sc, along.clone().multiplyScalar(dir));
          }
        }
        // Ends of the run: the kerb's end face and the hedge's.
        const ends: [number[], number[], number[], number[], number][] = [];
        if (i === 0) ends.push([i0, o0, hi0, ho0, -1]);
        if (i === ps.length - 1) ends.push([i1, o1, hi1, ho1, 1]);
        for (const [a, c, ha, hc, sgn] of ends) {
          const dir = v3((i1[0] - i0[0]) * sgn, (i1[1] - i0[1]) * sgn).normalize();
          b.quad(v3(a[0], a[1], 0.05), v3(c[0], c[1], 0.05), v3(c[0], c[1], TOP), v3(a[0], a[1], TOP), TINT.face, dir);
          b.quad(v3(ha[0], ha[1], TOP), v3(hc[0], hc[1], TOP), v3(hc[0], hc[1], top), v3(ha[0], ha[1], top), side, dir);
        }
      });
    }
    for (const [b, n] of counted) tris += b.triangleCount - n;
    console.info(`[greenBelts] ${this.runs.length} runs, ${tris} triangles`);
    return tris;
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
          out.push(a[0], a[1], b[0], b[1], TOP + HEDGE);
        }
      }
      // And across the ends.
      for (const s of [r.s0, r.s1]) {
        const a = this.at(r, s, r.inner), b = this.at(r, s, r.outer);
        out.push(a[0], a[1], b[0], b[1], TOP + HEDGE);
      }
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
      if (r.island) continue;
      const mid = (r.inner + r.outer) / 2, len = r.s1 - r.s0;
      const hash = (s: number) => Math.abs(Math.sin(s * 12.9898 + r.edge.id * 78.233) * 43758.5453) % 1;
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
