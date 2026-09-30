import { RoadClass, type WorldData } from './types';
import { SegmentGrid } from './segmentGrid';
import { polyline, segmentAt, type Polyline } from './terrain';

// The street network as a graph for AI traffic and pedestrians. OSM ways
// that meet share a vertex exactly (coordinates are rounded to 0.1 m), so
// nodes sit at shared vertices and at way ends; edges are the polylines
// between them.

export interface GraphNode {
  x: number;
  y: number;
  edges: number[];
}

export interface GraphEdge {
  id: number;
  a: number;
  b: number;
  line: Polyline;
  /** Mitered right-hand normals (of the a→b direction) at each vertex, scaled so offsets keep their width at bends. */
  normals: number[];
  k: RoadClass;
  w: number;
  /** 1: traffic only a→b, -1: only b→a, 0: both ways. */
  oneway: 0 | 1 | -1;
  name: number;
  /** Carried on a viaduct (an expressway): no pedestrians or e-bikes, and it passes over whatever is below. */
  elevated: boolean;
}

/** Travel along an edge: `dir` 1 runs a→b, -1 runs b→a. */
export interface Leg {
  edge: GraphEdge;
  dir: 1 | -1;
}

export class RoadGraph {
  readonly nodes: GraphNode[] = [];
  readonly edges: GraphEdge[] = [];
  private readonly grid = new SegmentGrid(40);

  /** `elevated`: indices of the roads on viaducts (Terrain.elevated). */
  constructor(world: WorldData, elevated: ReadonlySet<number> = new Set()) {
    const key = (x: number, y: number) => `${x},${y}`;
    const uses = new Map<string, number>();
    for (const r of world.roads) {
      for (let i = 0; i < r.p.length; i += 2) {
        const k = key(r.p[i], r.p[i + 1]);
        uses.set(k, (uses.get(k) ?? 0) + (i === 0 || i === r.p.length - 2 ? 2 : 1));
      }
    }
    const nodeIds = new Map<string, number>();
    const nodeAt = (x: number, y: number) => {
      const k = key(x, y);
      let id = nodeIds.get(k);
      if (id === undefined) {
        id = this.nodes.length;
        nodeIds.set(k, id);
        this.nodes.push({ x, y, edges: [] });
      }
      return id;
    };
    world.roads.forEach((r, ri) => {
      if (r.p.length < 4) return;
      let start = 0;
      for (let i = 2; i < r.p.length; i += 2) {
        const last = i === r.p.length - 2;
        if (!last && (uses.get(key(r.p[i], r.p[i + 1])) ?? 0) < 2) continue;
        this.addEdge(r.p.slice(start, i + 2), nodeAt(r.p[start], r.p[start + 1]), nodeAt(r.p[i], r.p[i + 1]), r.k, r.w, r.o ?? 0, r.n, elevated.has(ri));
        start = i;
      }
    });
  }

  private addEdge(pts: number[], a: number, b: number, k: RoadClass, w: number, oneway: 0 | 1 | -1, name: number, elevated: boolean): void {
    const line = polyline(pts);
    if (line.length < 0.5) return;
    const n = pts.length / 2;
    const normals: number[] = [];
    for (let i = 0; i < n; i++) {
      const pi = Math.max(i - 1, 0), ni = Math.min(i + 1, n - 1);
      let tx0 = pts[i * 2] - pts[pi * 2], ty0 = pts[i * 2 + 1] - pts[pi * 2 + 1];
      let tx1 = pts[ni * 2] - pts[i * 2], ty1 = pts[ni * 2 + 1] - pts[i * 2 + 1];
      const l0 = Math.hypot(tx0, ty0) || 1, l1 = Math.hypot(tx1, ty1) || 1;
      tx0 /= l0; ty0 /= l0; tx1 /= l1; ty1 /= l1;
      if (i === 0) { tx0 = tx1; ty0 = ty1; }
      if (i === n - 1) { tx1 = tx0; ty1 = ty0; }
      let mx = tx0 + tx1, my = ty0 + ty1;
      const ml = Math.hypot(mx, my) || 1;
      mx /= ml; my /= ml;
      // Right of the averaged tangent, stretched to keep the offset at a bend.
      const scale = 1 / Math.max(mx * tx1 + my * ty1, 0.5);
      normals.push(my * scale, -mx * scale);
    }
    const id = this.edges.length;
    this.edges.push({ id, a, b, line, normals, k, w, oneway, name, elevated });
    this.nodes[a].edges.push(id);
    this.nodes[b].edges.push(id);
    for (let i = 0; i + 3 < pts.length && i / 2 < 4096; i += 2) this.grid.add(pts[i], pts[i + 1], pts[i + 2], pts[i + 3], id * 4096 + i / 2);
  }

  /** The node at the far end of a leg. */
  endNode(leg: Leg): number {
    return leg.dir > 0 ? leg.edge.b : leg.edge.a;
  }

  /**
   * Point on a leg at distance t from its start, offset sideways by `offset`
   * (positive = right of the direction of travel). Writes [x, y, tx, ty] with
   * the unit direction of travel.
   */
  point(leg: Leg, t: number, offset: number, out: number[]): number[] {
    const { line, normals } = leg.edge;
    const s = leg.dir > 0 ? t : line.length - t;
    const i = segmentAt(line, s);
    const len = line.cum[i + 1] - line.cum[i] || 1;
    const f = Math.min(Math.max((s - line.cum[i]) / len, 0), 1);
    const p = line.pts;
    const nx = normals[i * 2] + (normals[i * 2 + 2] - normals[i * 2]) * f;
    const ny = normals[i * 2 + 1] + (normals[i * 2 + 3] - normals[i * 2 + 1]) * f;
    const o = offset * leg.dir;
    out[0] = p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * f + nx * o;
    out[1] = p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * f + ny * o;
    out[2] = ((p[i * 2 + 2] - p[i * 2]) / len) * leg.dir;
    out[3] = ((p[i * 2 + 3] - p[i * 2 + 1]) / len) * leg.dir;
    return out;
  }

  /** Calls fn once per edge passing within r of (x, y), with its distance and the position along it of its closest point. */
  forEachNear(x: number, y: number, r: number, fn: (edge: GraphEdge, s: number, dist: number) => void): void {
    const best = new Map<number, [number, number]>();
    this.grid.forEachNear(x - r, y - r, x + r, y + r, (i, segs) => {
      const id = Math.floor(segs[i + 4] / 4096), seg = segs[i + 4] % 4096;
      const ax = segs[i], ay = segs[i + 1], bx = segs[i + 2], by = segs[i + 3];
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / len2, 0), 1) : 0;
      const d = Math.hypot(x - ax - dx * t, y - ay - dy * t);
      if (d > r) return;
      const prev = best.get(id);
      if (!prev || d < prev[1]) best.set(id, [this.edges[id].line.cum[seg] + t * Math.sqrt(len2), d]);
    });
    for (const [id, [s, d]] of best) fn(this.edges[id], s, d);
  }
}

/**
 * A polyline an agent follows, grown ahead of it as it plans its route and
 * trimmed behind it. Distances are absolute along the route, so an agent
 * just keeps a running odometer.
 */
export class Path {
  private xs: number[] = [];
  private ys: number[] = [];
  private cum: number[] = [];
  private hint = 0;
  private origin = 0;

  get length(): number {
    return this.cum.length ? this.cum[this.cum.length - 1] : 0;
  }

  get empty(): boolean {
    return this.cum.length === 0;
  }

  clear(start = 0): void {
    this.xs.length = this.ys.length = this.cum.length = 0;
    this.hint = 0;
    this.origin = start;
  }

  /** Appends a point; skips points closer than 5 cm to the last one. */
  push(x: number, y: number): void {
    const n = this.cum.length;
    if (!n) {
      this.xs.push(x);
      this.ys.push(y);
      this.cum.push(this.origin);
      return;
    }
    const d = Math.hypot(x - this.xs[n - 1], y - this.ys[n - 1]);
    if (d < 0.05) return;
    this.xs.push(x);
    this.ys.push(y);
    this.cum.push(this.cum[n - 1] + d);
  }

  /** Drops points more than `keep` metres behind distance d. */
  trim(d: number, keep = 8): void {
    let drop = 0;
    while (drop + 2 < this.cum.length && this.cum[drop + 1] < d - keep) drop++;
    if (drop < 16) return;
    this.xs.splice(0, drop);
    this.ys.splice(0, drop);
    this.cum.splice(0, drop);
    this.hint = 0;
  }

  /** Position and unit direction at distance d (clamped to the ends): writes [x, y, tx, ty]. */
  sample(d: number, out: number[]): number[] {
    const c = this.cum;
    const n = c.length;
    if (n < 2) {
      out[0] = n ? this.xs[0] : 0;
      out[1] = n ? this.ys[0] : 0;
      out[2] = 1;
      out[3] = 0;
      return out;
    }
    let i = Math.min(this.hint, n - 2);
    while (i > 0 && c[i] > d) i--;
    while (i < n - 2 && c[i + 1] < d) i++;
    this.hint = i;
    const len = c[i + 1] - c[i] || 1;
    const f = Math.min(Math.max((d - c[i]) / len, 0), 1);
    const dx = this.xs[i + 1] - this.xs[i], dy = this.ys[i + 1] - this.ys[i];
    out[0] = this.xs[i] + dx * f;
    out[1] = this.ys[i] + dy * f;
    out[2] = dx / len;
    out[3] = dy / len;
    return out;
  }
}
