import { RoadClass } from './types';
import type { GraphEdge, RoadGraph } from './roadGraph';

/** Driving, a little dearer the smaller the road, so a route keeps to the main roads like a driver would. */
const CLASS_COST: Record<number, number> = { [RoadClass.Major]: 1, [RoadClass.Medium]: 1.05, [RoadClass.Minor]: 1.15 };
const LANE_COST = 1.4;
/** How far from the start and the end (m) a usable road is looked for. */
const SNAP = 80;
/**
 * From a piece of paths apart from the streets, how far the streets are looked for (m): the footpaths in the green by
 * the moat's south-east corner lie further than SNAP from any street (the map-route check's walk from (989,-1026)
 * found no route, ISSUES B127).
 */
const SNAP_FAR = 300;

/** A place on an edge: the edge and how far along it (m). */
interface Spot { edge: GraphEdge; s: number; x: number; y: number }

/** A small binary heap of node ids by cost. */
class Heap {
  private readonly ids: number[] = [];
  private readonly keys: number[] = [];
  get size(): number { return this.ids.length; }
  push(id: number, k: number): void {
    const ids = this.ids, keys = this.keys;
    let i = ids.length;
    ids.push(id);
    keys.push(k);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= k) break;
      ids[i] = ids[p]; keys[i] = keys[p];
      i = p;
    }
    ids[i] = id; keys[i] = k;
  }
  pop(): number {
    const ids = this.ids, keys = this.keys, top = ids[0];
    const id = ids.pop()!, k = keys.pop()!;
    if (ids.length) {
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i, mk = k;
        if (l < ids.length && keys[l] < mk) { m = l; mk = keys[l]; }
        if (r < ids.length && keys[r] < mk) { m = r; mk = keys[r]; }
        if (m === i) break;
        ids[i] = ids[m]; keys[i] = keys[m];
        i = m;
      }
      ids[i] = id; keys[i] = k;
    }
    return top;
  }
}

/**
 * Routes over the street network for the map's waypoint (ISSUES P47): the shortest way along the
 * graph's edges, from the road nearest the start to the road nearest the end. On foot any street,
 * lane or footway will do in either direction; driving only what the vehicle can use (`drivable`),
 * one-way streets the right way, keeping to the bigger roads.
 */
export class Router {
  /** Which connected piece of the walkable network each edge is in, and the biggest piece (the streets). */
  private readonly piece: Int32Array;
  private readonly main: number;

  constructor(private readonly graph: RoadGraph) {
    // Pieces apart from the streets: paths along the moat's green belt, the station's square across the water.
    const piece = (this.piece = new Int32Array(graph.edges.length).fill(-1));
    const sizes: number[] = [];
    for (const e0 of graph.edges) {
      if (piece[e0.id] >= 0 || e0.elevated) continue;
      const id = sizes.length, stack = [e0];
      piece[e0.id] = id;
      let n = 0;
      while (stack.length) {
        const e = stack.pop()!;
        n++;
        for (const node of [e.a, e.b]) for (const j of graph.nodes[node].edges) {
          const f = graph.edges[j];
          if (piece[j] < 0 && !f.elevated) { piece[j] = id; stack.push(f); }
        }
      }
      sizes.push(n);
    }
    this.main = sizes.indexOf(Math.max(...sizes));
  }

  /** Nearest point on a usable edge within `reach` (SNAP) of (x, y), or null. */
  private snap(x: number, y: number, ok: (e: GraphEdge) => boolean, reach = SNAP): Spot | null {
    let best: Spot | null = null, bestD = Infinity;
    const tmp = [0, 0, 0, 0];
    this.graph.forEachNear(x, y, reach, (e, s, d) => {
      if (d >= bestD || !ok(e)) return;
      bestD = d;
      this.graph.point({ edge: e, dir: 1 }, s, 0, tmp);
      best = { edge: e, s, x: tmp[0], y: tmp[1] };
    });
    return best;
  }

  /**
   * The route as map points [x0, y0, x1, y1, ...] from (fx, fy) to (tx, ty), or null when there is
   * none. `drivable`: driving, which edges the vehicle can use; omitted, on foot.
   */
  route(fx: number, fy: number, tx: number, ty: number, drivable?: (e: GraphEdge) => boolean): number[] | null {
    const ok = drivable ? (e: GraphEdge) => !e.elevated && drivable(e) : (e: GraphEdge) => !e.elevated;
    // The end on a road of the same piece as the start's; from a piece apart (a path along the moat), from the streets.
    let a = this.snap(fx, fy, ok), b = a && this.snap(tx, ty, (e) => ok(e) && this.piece[e.id] === this.piece[a!.edge.id]);
    if (!b) {
      const main = (e: GraphEdge) => ok(e) && this.piece[e.id] === this.main;
      a = this.snap(fx, fy, main) ?? this.snap(fx, fy, main, SNAP_FAR);
      b = this.snap(tx, ty, main) ?? this.snap(tx, ty, main, SNAP_FAR);
    }
    if (!a || !b) return null;
    const cost = (e: GraphEdge) => (drivable ? CLASS_COST[e.k] ?? LANE_COST : 1);
    /** May the edge be travelled from node `from`? (One-way only matters driving.) */
    const can = (e: GraphEdge, from: number) => !drivable || !e.oneway || (e.oneway === 1 ? e.a === from : e.b === from);
    // On the same edge, and that way allowed: straight along it.
    if (a.edge === b.edge && (!drivable || !a.edge.oneway || Math.sign(b.s - a.s) === a.edge.oneway || b.s === a.s))
      return this.slice(a.edge, a.s, b.s, [a.x, a.y], [b.x, b.y]);

    const nodes = this.graph.nodes, n = nodes.length;
    const g = new Float64Array(n).fill(Infinity), via = new Int32Array(n).fill(-1);
    const heap = new Heap();
    const h = (i: number) => Math.hypot(nodes[i].x - b.x, nodes[i].y - b.y);
    // From the start along its edge to either end it may go to.
    const L = a.edge.line.length;
    if (!drivable || a.edge.oneway !== 1) { g[a.edge.a] = a.s * cost(a.edge); heap.push(a.edge.a, g[a.edge.a] + h(a.edge.a)); }
    if (!drivable || a.edge.oneway !== -1) {
      const c = (L - a.s) * cost(a.edge);
      if (c < g[a.edge.b]) { g[a.edge.b] = c; heap.push(a.edge.b, c + h(a.edge.b)); }
    }
    // And onto the end's edge from either of its ends.
    const Lb = b.edge.line.length;
    const last = (node: number): number => {
      if (node === b.edge.a && (!drivable || b.edge.oneway !== -1)) return b.s * cost(b.edge);
      if (node === b.edge.b && (!drivable || b.edge.oneway !== 1)) return (Lb - b.s) * cost(b.edge);
      return Infinity;
    };
    let bestEnd = -1, bestTotal = Infinity;
    const done = new Uint8Array(n);
    while (heap.size) {
      const i = heap.pop();
      if (done[i]) continue;
      done[i] = 1;
      if (g[i] >= bestTotal) break;
      const tail = last(i);
      if (g[i] + tail < bestTotal) { bestTotal = g[i] + tail; bestEnd = i; }
      for (const id of nodes[i].edges) {
        const e = this.graph.edges[id];
        if (!ok(e) || !can(e, i)) continue;
        const j = e.a === i ? e.b : e.a;
        const c = g[i] + e.line.length * cost(e);
        if (c < g[j]) { g[j] = c; via[j] = id; heap.push(j, c + h(j)); }
      }
    }
    if (bestEnd < 0) return null;
    // Back from the end's node to the start's, then the pieces in order.
    const chain: { e: GraphEdge; from: number }[] = [];
    for (let i = bestEnd; via[i] >= 0;) {
      const e = this.graph.edges[via[i]], from = e.a === i ? e.b : e.a;
      chain.push({ e, from });
      i = from;
      if (chain.length > n) return null;
    }
    chain.reverse();
    const start = chain.length ? chain[0].from : bestEnd;
    const out: number[] = this.slice(a.edge, a.s, start === a.edge.a ? 0 : L, [a.x, a.y]);
    for (const { e, from } of chain) this.slice(e, from === e.a ? 0 : e.line.length, from === e.a ? e.line.length : 0, undefined, undefined, out);
    this.slice(b.edge, bestEnd === b.edge.a ? 0 : Lb, b.s, undefined, [b.x, b.y], out);
    return out;
  }

  /** The edge's line from s0 to s1 (either way), appended to `out`; `first`/`end` replace its end points. */
  private slice(e: GraphEdge, s0: number, s1: number, first?: number[], end?: number[], out: number[] = []): number[] {
    const p = e.line.pts, cum = e.line.cum;
    const add = (x: number, y: number) => {
      const k = out.length;
      if (k >= 2 && Math.abs(out[k - 2] - x) < 0.05 && Math.abs(out[k - 1] - y) < 0.05) return;
      out.push(x, y);
    };
    const at = (s: number) => {
      let i = 0;
      while (i < cum.length - 2 && cum[i + 1] < s) i++;
      const f = Math.min(Math.max((s - cum[i]) / (cum[i + 1] - cum[i] || 1), 0), 1);
      return [p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * f, p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * f];
    };
    const [ax, ay] = first ?? at(s0);
    add(ax, ay);
    if (s1 >= s0) { for (let i = 1; i < cum.length - 1; i++) if (cum[i] > s0 && cum[i] < s1) add(p[i * 2], p[i * 2 + 1]); }
    else for (let i = cum.length - 2; i >= 1; i--) if (cum[i] < s0 && cum[i] > s1) add(p[i * 2], p[i * 2 + 1]);
    const [bx, by] = end ?? at(s1);
    add(bx, by);
    return out;
  }
}
