import { RoadClass, RoadStandard, isPaved, standardOf, type WorldData } from './types';
import { SegmentGrid } from './segmentGrid';
import { polyline, segmentAt, type Polyline } from './terrain';

/** Longest edge RoadGraph.insideJunction counts as lying inside one junction (m). */
const INSIDE_JUNCTION = 20;
/** How far from a moat bridge's deck end a link inside a junction still counts as at its head (m). */
const BRIDGE_HEAD = 40;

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
  /** Width of the non-motor lane kept apart on the right of travel (0: none). */
  fence: number;
  /** Width of the planted belt between the motor lanes and that non-motor lane (0: a railing or a line instead), or the kerb where there is none (齐门路's east side). */
  belt: number;
  /** The non-motor lane is only painted off (no railing, no belt). */
  painted: boolean;
  /** The non-motor lane and belt are open here, only as drawn (RoadData.fo): fence and belt still place the lanes. */
  open?: boolean;
  /** The belt lies along the left of travel, a service road's against the main carriageway beside it (RoadData.vl). */
  beltLeft?: boolean;
  /** What divides it from the opposite carriageway on its left: 0 the usual median, 1 a railing on the centre line, 2 paint only, 3 flower boxes on the centre line. */
  median: 0 | 1 | 2 | 3;
  /** One-way with a green verge, not a pavement, on the left of travel (offset side -oneway). */
  verge: boolean;
  /** Behind a barrier gate: the town's traffic stays out (RoadData.nt). */
  gated: boolean;
  /** Yellow no-parking lines along both kerbs (RoadData.ye): 0 none, 1 double, 2 single. */
  noParking: 0 | 1 | 2;
  /** Index of the road (WorldData.roads) it is part of. */
  road: number;
  /** One-way with a railing of flower boxes along its kerb (干将路's 花箱护栏). */
  planters: boolean;
  /** One-way with a plain steel railing along its kerb (干将东路). */
  kerbRail: boolean;
  /** One-way with a strip of shrubs along its kerb on the pavement (RoadData.kh): 0 none, 1 green, 2 red-leaved. */
  kerbHedge: 0 | 1 | 2;
  /** Road standard (null: a footway). */
  s: RoadStandard | null;
  /** Motor lanes each way (RoadData.ln; 0: as many as its width gives). */
  lanes: number;
  /** Parking bays painted along both kerbs (RoadData.pk, two-way streets; ISSUES R56), or along the kerb of a one-way
   *  carriageway drawn together with its other half across a yellow line (median 2: 桃花坞大街 west of 中街路, B3). */
  bays: boolean;
  /** Few of the town's cars come down it (RoadData.fc, 平江路's quarter; ISSUES B129). */
  fewCars?: boolean;
  /** No pavements (RoadData.nw). */
  nw?: boolean;
  /** A footway over an open square (苏州站南广场, ISSUES B74): walked spread across it, like a pedestrian street. */
  plaza?: boolean;
  /** Its stretches from a 路面表 (RoadData.sg), from/to in metres along this edge from a. */
  sg?: number[];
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

  /**
   * `elevated`: indices of the roads on viaducts (Terrain.elevated). `crosses`: edges for
   * which it returns true (those crossing the town's edge) are left out, and so are the roads
   * over the moat bridges (`bx`): past the edge, their decks carry their lines and railings.
   */
  constructor(world: WorldData, elevated: ReadonlySet<number> = new Set(), crosses: (pts: number[]) => boolean = () => false) {
    const key = (x: number, y: number) => `${x},${y}`;
    const uses = new Map<string, number>();
    for (const r of world.roads) {
      for (let i = 0; i < r.p.length; i += 2) {
        const k = key(r.p[i], r.p[i + 1]);
        uses.set(k, (uses.get(k) ?? 0) + (i === 0 || i === r.p.length - 2 ? 2 : 1));
      }
    }
    const nodeIds = this.nodeIds;
    const nodeAt = (x: number, y: number) => this.nodeAt(x, y);
    // (The stretches of street left out for crossing the town's edge, for crossWays below.)
    const cut: { pts: number[]; oneway: -1 | 0 | 1; w: number }[] = [];
    world.roads.forEach((r, ri) => {
      if (r.p.length < 4 || r.bx) return;
      let start = 0, at = 0, startAt = 0;
      for (let i = 2; i < r.p.length; i += 2) {
        at += Math.hypot(r.p[i] - r.p[i - 2], r.p[i + 1] - r.p[i - 1]);
        const last = i === r.p.length - 2;
        if (!last && (uses.get(key(r.p[i], r.p[i + 1])) ?? 0) < 2) continue;
        const pts = r.p.slice(start, i + 2);
        const n0 = this.edges.length;
        if (crosses(pts) && r.k <= RoadClass.Minor && !r.ar) cut.push({ pts, oneway: (r.o ?? 0) as -1 | 0 | 1, w: r.w });
        else if (!crosses(pts)) this.addEdge(pts, nodeAt(r.p[start], r.p[start + 1]), nodeAt(r.p[i], r.p[i + 1]), r.k, r.w, r.o ?? 0, r.n, elevated.has(ri), r.f ?? 0, r.g === 1, r.v ?? 0, r.fp === 1, r.m ?? 0, ri, r.kp === 1, standardOf(r), r.nt === 1, r.ye ?? 0, r.kh ?? 0, r.kp === 2, r.ln ?? 0, r.pk === 2 && r.o ? 2 : r.pk === 1, r.fc === 1, r.nw === 1);
        if (r.fo) for (let k = n0; k < this.edges.length; k++) if (this.edges[k].oneway) this.edges[k].open = true;
        if (r.vl) for (let k = n0; k < this.edges.length; k++) if (this.edges[k].oneway && this.edges[k].belt) this.edges[k].beltLeft = true;
        // (A 路面表's stretches, RoadData.sg, in the edge's own metres from a.)
        if (r.sg && this.edges.length > n0) {
          const sg: number[] = [];
          for (let k = 0; k + 4 < r.sg.length; k += 5) {
            const from = Math.max(r.sg[k], startAt) - startAt, to = Math.min(r.sg[k + 1], at) - startAt;
            if (to - from > 0.05) sg.push(from, to, r.sg[k + 2], r.sg[k + 3], r.sg[k + 4]);
          }
          if (sg.length) this.edges[n0].sg = sg;
        }
        start = i;
        startAt = at;
      }
    });
    // A moat bridge's way, left out above, still counts as a street at the nodes it ends on: the street on land
    // past it and one meeting it there make a junction (南新路 at 景德桥, ISSUES R40).
    for (const r of world.roads) {
      if (!r.bx || r.p.length < 4) continue;
      for (const j of [0, r.p.length - 2]) {
        const id = nodeIds.get(key(r.p[j], r.p[j + 1]));
        if (id !== undefined && r.k <= RoadClass.Pedestrian) this.bridgeEnds.add(id);
      }
      // (Its line and the nodes at its two ends, -1 where none, for the traffic going over it: ISSUES V45.)
      if (r.k <= RoadClass.Pedestrian) {
        const a = nodeIds.get(key(r.p[0], r.p[1])) ?? -1, b = nodeIds.get(key(r.p[r.p.length - 2], r.p[r.p.length - 1])) ?? -1;
        this.bridgeWays.push({ pts: r.p, a, b, oneway: (r.o ?? 0) as -1 | 0 | 1, w: r.w });
      }
    }
    for (const c of cut) {
      const n = c.pts.length;
      this.crossWays.push({ ...c, a: nodeIds.get(key(c.pts[0], c.pts[1])) ?? -1, b: nodeIds.get(key(c.pts[n - 2], c.pts[n - 1])) ?? -1 });
    }
  }

  /**
   * The stretches of a street for traffic (not a moat bridge's, not a footbridge on arches) left out where they
   * cross the town's edge, as bridgeWays: 人民路 over 人民桥 (38.6,-1296.7), whose ends are no bridgeEnds (they make
   * no junction) yet are ways out of town for the traffic (ISSUES V45 甲批). Only traffic.ts reads them.
   */
  readonly crossWays: { pts: number[]; a: number; b: number; oneway: -1 | 0 | 1; w: number }[] = [];

  /** Nodes a moat bridge's way ends on (it isn't an edge): one more street meeting there, the way out of town. */
  readonly bridgeEnds = new Set<number>();
  /** The moat bridges' ways themselves (not edges): line, the node at each end (-1 if none), one-way as RoadData.o. */
  readonly bridgeWays: { pts: number[]; a: number; b: number; oneway: -1 | 0 | 1; w: number }[] = [];

  private readonly nodeIds = new Map<string, number>();

  private nodeAt(x: number, y: number): number {
    const k = `${x},${y}`;
    let id = this.nodeIds.get(k);
    if (id === undefined) {
      id = this.nodes.length;
      this.nodeIds.set(k, id);
      this.nodes.push({ x, y, edges: [] });
    }
    return id;
  }

  /**
   * Footways over an open square (苏州站南广场, ISSUES B74), each a straight piece [ax, ay, bx, by] with its width:
   * walked spread across like a pedestrian street, never driven or ridden (footways), not part of any road.
   */
  addPaths(paths: { p: number[]; w: number }[]): void {
    for (const { p, w } of paths) {
      for (let i = 0; i + 3 < p.length; i += 2) {
        const n0 = this.edges.length;
        this.addEdge(p.slice(i, i + 4), this.nodeAt(p[i], p[i + 1]), this.nodeAt(p[i + 2], p[i + 3]), RoadClass.Footway, w, 0, -1, false, 0, false, 0, false, 0, -1, false, null);
        if (this.edges.length > n0) this.edges[n0].plaza = true;
      }
    }
  }

  private addEdge(
    pts: number[], a: number, b: number, k: RoadClass, w: number, oneway: 0 | 1 | -1, name: number, elevated: boolean,
    fence: number, verge: boolean, belt: number, painted: boolean, median: 0 | 1 | 2 | 3, road: number, planters: boolean, s: RoadStandard | null,
    gated = false, noParking: 0 | 1 | 2 = 0, kerbHedge: 0 | 1 | 2 = 0, kerbRail = false, lanes = 0, bays: boolean | 2 = false, fewCars = false, noWalk = false,
  ): void {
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
    this.edges.push({
      id, a, b, line, normals, k, w, oneway, name, elevated, fence: oneway ? fence : 0, verge: verge && oneway !== 0,
      belt: oneway ? belt : 0, painted: painted && oneway !== 0, median: oneway ? median : 0, road, planters: planters && oneway !== 0, s, gated, noParking,
      kerbHedge: oneway ? kerbHedge : 0, kerbRail, lanes, bays: (bays === 2 && oneway !== 0) || (bays === true && (oneway === 0 || median === 2)), ...(fewCars ? { fewCars } : {}), ...(noWalk ? { nw: true } : {}),
    });
    this.nodes[a].edges.push(id);
    this.nodes[b].edges.push(id);
    for (let i = 0; i + 3 < pts.length && i / 2 < 4096; i += 2) this.grid.add(pts[i], pts[i + 1], pts[i + 2], pts[i + 3], id * 4096 + i / 2);
  }

  /** The node at the far end of a leg. */
  endNode(leg: Leg): number {
    return leg.dir > 0 ? leg.edge.b : leg.edge.a;
  }

  private readonly junctionCache = new Map<number, boolean>();
  private readonly widthCache = new Map<number, number>();
  private readonly clearCache = new Map<string, number>();

  /**
   * Whether one half of a divided street lies inside a junction at a moat bridge's head: short, both its ends junctions where the same divided cross street's
   * two carriageways meet it (干将东路 between 莫邪路's halves at 相门桥, 丙1, ISSUES R88). No pavement nor centre
   * railing or flower boxes there: it is all crossing.
   */
  insideJunction(e: GraphEdge): boolean {
    if (e.k > RoadClass.Minor || !e.oneway || e.line.length >= INSIDE_JUNCTION || !this.isJunction(e.a) || !this.isJunction(e.b)) return false;
    const cross = (node: number) => new Set(this.nodes[node].edges.map((id) => this.edges[id]).filter((o) => o !== e && o.k <= RoadClass.Minor && o.name >= 0 && o.name !== e.name).map((o) => o.name));
    const A = cross(e.a), B = cross(e.b);
    if (![...A].some((n) => B.has(n))) return false;
    // Only at a moat bridge's head, where the bridge's street was cut and joined to the cross street (丙1): the same
    // links at other divided crossings were drawn so before and are listed in ISSUES 待办 ⑤ for a batch of their own.
    // (Either way through the junction: 莫邪路's east half between 干将东路's halves too, 30 m from the deck end.)
    const ax = this.nodes[e.a].x, ay = this.nodes[e.a].y;
    for (const n of this.bridgeEnds) if (Math.hypot(this.nodes[n].x - ax, this.nodes[n].y - ay) < BRIDGE_HEAD) return true;
    return false;
  }

  /** Where three or more streets (anything vehicles use) meet. */
  isJunction(node: number): boolean {
    let j = this.junctionCache.get(node);
    if (j === undefined) {
      j = this.nodes[node].edges.filter((id) => this.edges[id].k <= RoadClass.Pedestrian).length + (this.bridgeEnds.has(node) ? 1 : 0) >= 3;
      this.junctionCache.set(node, j);
    }
    return j;
  }

  /** Widest street meeting at a node, which sets how early turns start. */
  nodeWidth(node: number): number {
    let w = this.widthCache.get(node);
    if (w === undefined) {
      w = 0;
      for (const id of this.nodes[node].edges) {
        const e = this.edges[id];
        if (e.k <= RoadClass.Pedestrian) w = Math.max(w, e.w);
      }
      this.widthCache.set(node, w);
    }
    return w;
  }

  /**
   * How far before a node (or after it) along an edge of this length traffic
   * lanes give way to the curve through it: the stop line of a junction.
   */
  cut(node: number, length: number): number {
    return this.isJunction(node) ? Math.min(Math.max(this.nodeWidth(node) / 2 + 1.5, 2), length * 0.45) : Math.min(1.5, length * 0.3);
  }

  /**
   * How far from a node along edge `e` the other streets' carriageways reach
   * a line `offset` metres to either side of it (a pavement, a kerb). At an
   * oblique junction that is further than the cross street's half width;
   * streets meeting it within asin(straight) of straight on count as carrying on.
   */
  /**
   * Where lane `e` (小巷) meets a paved street (步行街, 石板路, 老巷) that carries straight on across
   * `node`, the paving runs on across the lane's mouth and the lane's asphalt and pavements stop at
   * its edge (宫巷 at 碧凤坊, 观前街 at 施相公弄, 平江路 at its lanes; ISSUES R38): those paved edges,
   * else none. Streets for traffic (小马路, 大马路) cut across the paving instead.
   */
  pavedAcross(node: number, e: GraphEdge): GraphEdge[] {
    if (e.s !== RoadStandard.Lane || e.elevated) return [];
    const paved = this.nodes[node].edges.map((id) => this.edges[id]).filter((o) => o !== e && !o.elevated && isPaved(o.s));
    return paved.filter((o) => paved.some((q) => q !== o && (q.road === o.road || (o.name >= 0 && q.name === o.name))));
  }

  /**
   * `paved`: also keep clear of a paved street the lane meets that carries on across (pavedAcross).
   * `side` (1 right, -1 left of e's a→b direction): only the band on that side, from `inner` out to `offset`
   * metres, and only of the carriageways that run across it there: a pavement goes on past a side street
   * on the far side of a T, and along the outside of a dual carriageway parting at a slant (临顿路 by
   * the river, ISSUES R46). Without it, both sides at once, as far as the furthest crossing.
   */
  clearance(node: number, e: GraphEdge, offset: number, straight = 0.2, paved = false, side: 0 | 1 | -1 = 0, inner = offset): number {
    const key = `${node}|${e.id}|${offset.toFixed(1)}|${straight}|${paved}|${side}|${inner.toFixed(1)}`;
    let c = this.clearCache.get(key);
    if (c === undefined) {
      c = 0;
      const d = [0, 0, 0, 0], o = [0, 0, 0, 0];
      const away = e.a === node ? 1 : -1;
      this.point({ edge: e, dir: away }, 0, 0, d);
      const across = paved ? this.pavedAcross(node, e) : [];
      for (const id of this.nodes[node].edges) {
        const other = this.edges[id];
        if (other === e || (other.k > RoadClass.Minor && !across.includes(other)) || other.elevated) continue;
        this.point({ edge: other, dir: other.a === node ? 1 : -1 }, 0, 0, o);
        const cos = d[2] * o[2] + d[3] * o[3], sin = Math.abs(d[2] * o[3] - d[3] * o[2]);
        // The line t·d + offset·n lies inside the other carriageway while |t·sin − offset·cos| < w/2.
        // A street carrying straight on (within asin(straight)) only takes its half width.
        if (!side) {
          const reach = sin > straight ? (other.w / 2 + Math.abs(offset * cos)) / sin : other.w / 2;
          c = Math.max(c, Math.min(reach, 20) + 1);
          continue;
        }
        // One side: the lines t·d + f·r (r right of d, f across the band) against the other's arm, lateral
        // |cross(o, p)| < w/2 and along it dot(o, p) ≥ 0. The furthest t (up to 20 m) any of them is inside it.
        // (A street carrying straight on stays beside the band: the pavement runs on into its own.)
        const rx = d[3], ry = -d[2], W = other.w / 2;
        const A = o[2] * d[3] - o[3] * d[2], C = o[2] * d[2] + o[3] * d[3];
        let reach = -1;
        // (The kerb line a hair in from the kerb: a street carrying on, the same width, lies edge to edge with it.)
        for (const f of [inner + 0.05, (inner + offset) / 2, offset]) {
          const off = side * away * f;
          const B = off * (o[2] * ry - o[3] * rx), D = off * (o[2] * rx + o[3] * ry);
          let lo = 0, hi = 20;
          if (Math.abs(A) < 1e-6) { if (Math.abs(B) >= W) continue; }
          else { const t1 = (-W - B) / A, t2 = (W - B) / A; lo = Math.max(lo, Math.min(t1, t2)); hi = Math.min(hi, Math.max(t1, t2)); }
          if (Math.abs(C) < 1e-6) { if (D < 0) continue; }
          else if (C > 0) lo = Math.max(lo, -D / C);
          else hi = Math.min(hi, -D / C);
          if (hi > lo) reach = Math.max(reach, hi);
        }
        if (reach >= 0) c = Math.max(c, reach + 1);
      }
      this.clearCache.set(key, c);
    }
    return c;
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

  /** Distance at the first point still kept (see trim). */
  get start(): number {
    return this.cum.length ? this.cum[0] : this.origin;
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

  /** Drops the points past distance d (the way ahead laid again from there: Traffic.keepIn). */
  cut(d: number): void {
    let n = this.cum.length;
    while (n > 1 && this.cum[n - 1] > d + 1e-6) n--;
    this.xs.length = this.ys.length = this.cum.length = n;
    this.hint = Math.min(this.hint, Math.max(0, n - 2));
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
