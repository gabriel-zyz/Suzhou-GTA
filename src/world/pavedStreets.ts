import * as THREE from 'three';
import { RoadClass, RoadStandard, TREE_STRIDE, isPaved, type WorldData } from './types';
import { MeshBuilder, v3, type Surface } from './meshBuilder';
import { FACADE_LAYOUT, Facade, GRANITE_GAIN } from './facadeAtlas';
import { APRON, EDGE_BAND, ROAD_Y } from './ground';
import { Paving, roadLevel } from './surfaceLevels';
import { walkWidth } from './pavements';
import type { GraphEdge, Leg, RoadGraph } from './roadGraph';
import type { Terrain } from './terrain';
import type { WallCollider } from './collision';
import { apronPoint, apronQuads, laneAprons, type LaneApron } from './laneAprons';
import { wangshiWalkRoads } from './wangshi';

// The pedestrian and stone streets (docs/road-standard.md), paved from wall
// to wall rather than drawn as a strip of colour:
// - 步行街 (观前街): warm granite tiles, a dark border course along each edge;
//   down the middle of the wide ones (观前街) a band of darker, browner granite
//   a fifth of the width each side of the centre line, across the narrow ones
//   a dark band every 6 m.
// - 石板路 (平江路): 青石板, the slabs of the stone bridges, with a dark kerb
//   course along each edge; along a canal the strip by the water is cobbled (弹石).
// - 老巷 (悬桥巷, 醋库巷): small granite setts (小方石) in rows across the lane,
//   and three rows laid along it at each edge, by the house fronts.
// The paving runs APRON past the street's edge, under the house fronts. Where
// a street for traffic is met, it starts behind that street's pavement with a
// pale threshold stone, and a row of stone balls (石球) keeps cars out: spread
// evenly across the street with about 1.4 m clear between them (never more
// than 1.7 m), room for people, bikes and e-bikes but not a car (not at the old
// lanes, which cars use, nor where a lane crosses a 步行街 that goes on beyond it:
// 观前街 runs straight across 邵磨针巷, whose ends are paved and gated further back).
// The paved squares (玄妙观's forecourt and court, 北局) take the same tiles.
// A lane paved in brick (`hb`, ISSUES R61: grey concrete pavers in rows across it, herringbone at 定慧寺巷,
// old and worn at 敬文里) is paved here too, over its asphalt, from the edge of each street it meets: between its
// kerbs where it has pavements, else on to the concrete band at the walls; no thresholds or balls. Where two
// brick lanes meet, the one carrying on across (then the wider) runs through and the other stops at its edge.
// A lane of asphalt with brick to the walls each side (`hs`, 殿基巷) gets the two strips of brick.
// The geometry goes into the building chunks, which share the facade atlas material.

const Y = ROAD_Y[RoadClass.Pedestrian];
const UP = new THREE.Vector3(0, 1, 0);
const BAY = FACADE_LAYOUT[Facade.PedTiles].bay;
const TINT = {
  paving: new THREE.Color('#ffffff'),
  warmBrick: new THREE.Color('#d9c9b4'),
  band: new THREE.Color('#77706a'),
  /** The band of darker, browner granite down the middle of 观前街 (百度全景 2016). */
  centre: new THREE.Color('#aea29a'),
  kerb: new THREE.Color('#9a9da0'),
  cobble: new THREE.Color('#9c968c'),
  border: new THREE.Color('#e4e4e0'),
  threshold: new THREE.Color('#fff8ec'),
  ball: new THREE.Color('#d9d4c8'),
  soil: new THREE.Color('#4a3d30'),
  /** 观前街's 金山石 since 2020 (B225): the warm tiles' colour a touch greyer (grey or cooler showed blue in the shade under the sky's light, B225 盲看); the drain course a little darker. */
  gqPaving: new THREE.Color().setRGB(1.0, 0.98, 0.95, THREE.SRGBColorSpace),
  gqDrain: new THREE.Color().setRGB(0.82, 0.83, 0.84, THREE.SRGBColorSpace),
  gqSlot: new THREE.Color('#2e2f2e'),
};
/** 观前街's linear drains (B225): how far in from the street's edge the course's outer side lies, and its width (m). */
const GQ_DRAIN_IN = 1.1, GQ_DRAIN_W = 0.45;
/** The stone balls' colour, raised to make up for the granite texture's grey (facadeAtlas). */
/** 玄妙观's court, the middle of its paved square (scripts/gen/guanqian.mjs). */
const XUANMIAO_COURT = [81.8, 148.5];
const BALL_TINT = TINT.ball.clone().multiplyScalar(GRANITE_GAIN);
const GRANITE_BAY = FACADE_LAYOUT[Facade.Granite].bay;
/** Pedestrian streets at least this wide get the band down the middle instead of the bands across. */
const WIDE = 10;
/** Where 平江路's slabs run wall to wall, north of 白塔东路 (map y; ISSUES B234). */
const PJ_NORTH = 595;
/** 平江路's spine of slabs: half its width, and the slab tile's length along (Facade.SlabBand's bay). */
const SPINE = 0.9, SPINE_BAY = FACADE_LAYOUT[Facade.SlabBand].bay;
/** Stone balls: radius, and how far in from the threshold. */
const BALL = 0.28, BALL_IN = 1.2;
export const BALL_RADIUS = BALL;
/** The brick lanes' facade kinds by `hb` (types.ts). */
// (5: poured concrete, a lane a 路面表 has in 水泥 — the compound walls' bare cement, a joint every 3 m; R65.)
const BRICK_KINDS: Record<number, number> = { 1: Facade.Herringbone, 2: Facade.BrickBond, 3: Facade.BrickAlong, 4: Facade.BrickOld, 5: Facade.WallCement };
/** How far out a brick lane's brick reaches: its kerbs, or for a lane too narrow for pavements the concrete band at the walls. */
const brickHalf = (e: GraphEdge) => e.w / 2 + (e.s === RoadStandard.Lane && (e.w < 5.5 || e.nw) ? APRON - EDGE_BAND : 0);
/** A lane of asphalt with brick by the walls (殿基巷): the brick reaches this far in over the asphalt's edge. */
const SIDE_IN = 0.8;
/**
 * Clear gap between neighbouring balls (and between the end balls and the street's edges): as near
 * this as the width allows, and never more than GAP_MAX. An e-bike (collision radius 0.38 m) gets
 * through a 1.4 m gap with a hand's breadth either side; a car (0.9 m) needs over 1.8 m.
 */
const GAP = 1.4, GAP_MAX = 1.7;
/** Room a car needs to slip past the end of a row, between the last ball and a wall. */
const CAR_ROOM = 1.75;
/** The least gap an e-bike (collision radius 0.38 m) gets through, with a little to spare. */
const BIKE_GAP = 0.85;
/** A row carries on past the street's edge only to a wall within REACH m, with at most MAX_BEYOND more balls. */
const REACH = 8, MAX_BEYOND = 4;
/** The square planters of 相门广场 (照片 2023): half the outer side, the kerb's width and height (m). */
const PLANTER = { half: 0.9, kerb: 0.2, top: 0.45 };
/** Height of a ball's collider (a car can't drive over one). */
const BALL_TOP = 0.65;
const THRESHOLD = 0.5;
/** 平江路's south mouth at 干将东路 (B239): the node, and how far up the street from it its row of balls stands. */
const PJ_SOUTH_MOUTH = { x: 551.2, y: -42.8, back: 4.3 };
/** Added to the facade v coordinate (a whole number of tiles). */
const V0 = 36;
/** The same for the squares, whose v is a map coordinate (as far below zero as the town reaches). */
const SQUARE_V0 = 4800;

/** Whether (x, y) lies inside the triangle t ([ax, ay, bx, by, cx, cy]), a few cm either side of its edges. */
function inTri(x: number, y: number, t: number[]): boolean {
  const cross = (ax: number, ay: number, bx: number, by: number) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
  const d1 = cross(t[0], t[1], t[2], t[3]), d2 = cross(t[2], t[3], t[4], t[5]), d3 = cross(t[4], t[5], t[0], t[1]);
  const e = -0.05;
  return (d1 >= e * Math.hypot(t[2] - t[0], t[3] - t[1]) && d2 >= e * Math.hypot(t[4] - t[2], t[5] - t[3]) && d3 >= e * Math.hypot(t[0] - t[4], t[1] - t[5]))
    || (d1 <= -e * Math.hypot(t[2] - t[0], t[3] - t[1]) && d2 <= -e * Math.hypot(t[4] - t[2], t[5] - t[3]) && d3 <= -e * Math.hypot(t[0] - t[4], t[1] - t[5]));
}

/** Distance from (x, y) to the polyline p. */
function toLine(p: number[], x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], ay = p[i + 1], dx = p[i + 2] - ax, dy = p[i + 3] - ay, l2 = dx * dx + dy * dy || 1;
    const t = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
}

/** Whether (x, y) lies inside the flat ring p. */
function inside(x: number, y: number, p: number[]): boolean {
  let hit = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) hit = !hit;
  }
  return hit;
}

interface Run {
  e: GraphEdge;
  t0: number;
  t1: number;
  /** Threshold and stone balls at the start / end. */
  gate0: boolean;
  gate1: boolean;
  /** A brick lane (its facade kind) rather than a street paved to the walls; `sides`, only its strips by the walls. */
  brick?: number;
  /** A warm brown-grey brick (桃花坞大街). */
  warm?: boolean;
  sides?: boolean;
  /** A bridge's way: paved only where it runs over land at each end, its deck carrying it over the water (ISSUES R46). */
  bridge?: boolean;
  /** The wider paved street this one starts / ends at the edge of: the corner between them is filled (ISSUES R60). */
  over0?: GraphEdge[];
  over1?: GraphEdge[];
}

/**
 * Offsets across a street `w` wide of a row of stone balls spaced evenly from edge to edge: the
 * number of balls whose gaps come nearest GAP without going over GAP_MAX.
 */
export function ballOffsets(w: number): number[] {
  const gap = (n: number) => (w - n * 2 * BALL) / (n + 1);
  let n = 1;
  while (gap(n) > GAP_MAX || (gap(n + 1) > 0 && Math.abs(gap(n + 1) - GAP) < Math.abs(gap(n) - GAP) && gap(n + 1) >= GAP * 0.8)) n++;
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(-w / 2 + gap(n) * (i + 1) + BALL * (2 * i + 1));
  return out;
}

export class PavedStreets {
  private readonly runs: Run[] = [];
  /** The paved squares' outlines (玄妙观's forecourt and court, 北局), and whether in cobbles (`pv` 2, 平江路's landing). */
  private readonly squares: number[][];
  private readonly cobbled: boolean[];
  /** Stone balls: [x, y] each. */
  readonly balls: number[] = [];
  /** The corners filled where a street meets a wider paved one at a slant: [ax, ay, bx, by, cx, cy] each (ISSUES R60). */
  private readonly corners: number[][] = [];
  /** Square planters round the trees of a square that has them (`tp`, 相门广场): [x, y, angle] each. */
  readonly planters: number[] = [];
  /** 平江路's name index: paved in its own way, cobbles to the walls and the water and two rows of slabs down the middle (B129). */
  private readonly pingjiang: number;
  /** 观前街's name index: paved as it has been since the 2020 renovation (B225), not in the warm tiles. */
  private readonly guanqian: number;
  /**
   * The brick lanes' and old lanes' strips out to the walls (丙3, ISSUES R91, laneAprons.ts), in their own bricks or
   * setts: the strip, its facade kind, height and tint, and how its pattern runs on from the lane's own (the graph's
   * piece it lies along: where the strip's metres along the line are on that piece, which way it runs, its seed).
   */
  private readonly aprons: { a: LaneApron; kind: number; h: number; tint: THREE.Color; at0: number; dir: 1 | -1; seed: number; setts: boolean }[] = [];
  private readonly world: WorldData;
  /** Mouths gated at a pedestrian street's own short stub (B238), and balls not carried on off any paving: the log. */
  private stubGates = 0;
  private offPaving = 0;
  private rowsMoved = 0;
  /** Asphalt drawn on top at a point (a junction's, or a street's for cars): no stone ball stands there. */
  private onAsphalt(x: number, y: number): boolean {
    if (this.pavementsAt?.contains(x, y)) return false;
    // (The junction's fill counts, though the terrain has the paving over it: at 东北街's mouth it is what shows, b237.)
    if (this.terrain.junctionFillAt(x, y)) return true;
    // A street's asphalt drawn there: not bare ground, which pavingAt calls asphalt too (B238 stopped two rows short of
    // the wall on it, a car's way left open: ball-gaps (−717,576), ISSUES B239).
    if (this.terrain.pavingAt(x, y) !== Paving.Asphalt) return false;
    let on = false;
    // (Beside the asphalt street, not round its end: 平江路's own asphalt stub south to 干将东路 (#3049) ends where the slabs
    // start, and the half-disc about its end point pushed the south mouth's row up the slabs to one ball, B239.)
    this.graph.forEachNear(x, y, 12, (e, s, d) => { if (!on && !e.elevated && !isPaved(e.s) && d < e.w / 2 && s > 0.05 && s < e.line.length - 0.05) on = true; });
    return on;
  }
  private readonly pavementsAt?: { contains(x: number, y: number): boolean };
  /** 网师园: 阔家头巷's walk west of the tablet wall (wangshiWalkRoads), plain square slabs edge to edge (B250). */
  private readonly wsWalk: Set<number>;

  /** `walls`: buildings and walls already known, which the rows of balls run out to. */
  /** `pavements`: the raised pavements, whose back edge the paving starts from where they run across its mouth. */
  constructor(private readonly graph: RoadGraph, private readonly terrain: Terrain, world: WorldData, private readonly walls?: WallCollider, pavements?: { contains(x: number, y: number): boolean }) {
    this.pavementsAt = pavements;
    this.pingjiang = world.names.indexOf('平江路');
    this.guanqian = world.names.indexOf('观前街');
    this.wsWalk = wangshiWalkRoads(world);
    this.world = world;
    // (Each strip's pattern on from its lane's: the graph's piece of the lane its middle lies on, s there and which way.)
    const byRoad = new Map<number, GraphEdge[]>();
    for (const e of graph.edges) (byRoad.get(e.road) ?? byRoad.set(e.road, []).get(e.road)!).push(e);
    const mid = [0, 0], ahead = [0, 0];
    for (const a of laneAprons(world)) {
      const r = world.roads[a.road], setts = r.s === RoadStandard.OldLane && !r.hb;
      if (!(r.hb || r.hs || setts)) continue;
      const fm = (a.pts[0][0] + a.pts.at(-1)![0]) / 2;
      apronPoint(world, a, fm, 0, mid);
      apronPoint(world, a, Math.min(fm + 0.01, 1), 0, ahead);
      let best: { e: GraphEdge; s: number; d: number; dir: 1 | -1 } | null = null;
      for (const e of byRoad.get(a.road) ?? []) {
        if (e.elevated) continue;
        const P = e.line.pts;
        for (let k = 0; k + 3 < P.length; k += 2) {
          const dx = P[k + 2] - P[k], dy = P[k + 3] - P[k + 1], L2 = dx * dx + dy * dy;
          if (!L2) continue;
          const t = Math.max(0, Math.min(1, ((mid[0] - P[k]) * dx + (mid[1] - P[k + 1]) * dy) / L2)), d = Math.hypot(mid[0] - P[k] - dx * t, mid[1] - P[k + 1] - dy * t);
          if (best && d >= best.d) continue;
          const dir = dx * (ahead[0] - mid[0]) + dy * (ahead[1] - mid[1]) >= 0 ? 1 : -1;
          best = { e, s: e.line.cum[k / 2] + Math.sqrt(L2) * t, d, dir };
        }
      }
      if (!best || best.d > 0.05) continue;
      const sMid = a.from + fm * a.len, kind = setts ? Facade.Setts : r.hb ? BRICK_KINDS[r.hb] ?? Facade.BrickBond : Facade.BrickBond;
      this.aprons.push({ a, kind, h: setts ? Y : roadLevel(r.s, r.k) + 0.003, tint: !setts && world.names[r.n] === '桃花坞大街' ? TINT.warmBrick : TINT.paving, at0: best.s - best.dir * sMid, dir: best.dir, seed: 11 + (best.e.id % 7), setts });
    }
    this.squares = world.plazas.filter((p) => p.pv).map((p) => p.p);
    this.cobbled = world.plazas.filter((p) => p.pv).map((p) => p.pv === 2);
    for (const sq of world.plazas) {
      if (!sq.tp) continue;
      // Square to the square's first edge, as its tiles are.
      const ang = Math.atan2(sq.p[3] - sq.p[1], sq.p[2] - sq.p[0]);
      for (let i = 0; i + TREE_STRIDE - 1 < world.trees.length; i += TREE_STRIDE) {
        if (inside(world.trees[i], world.trees[i + 1], sq.p)) this.planters.push(world.trees[i], world.trees[i + 1], ang);
      }
    }
    // Which of two paved streets meeting at a node runs on across the other: one that carries on across it
    // over one that ends there, then the wider, then a named one, then by name, so all the pieces of one
    // street win at a crossing of two the same width (太监弄 and 北局一弄, 戴家弄 into the street by the moat: R38).
    const same = (o: GraphEdge, e: GraphEdge) => o.road === e.road || (o.name >= 0 && o.name === e.name);
    const carriesOn = (o: GraphEdge, node: number) => graph.nodes[node].edges.some((id) => graph.edges[id] !== o && isPaved(graph.edges[id].s) && same(graph.edges[id], o));
    const named = (e: GraphEdge) => (e.name >= 0 ? 1 : 0);
    const wins = (o: GraphEdge, e: GraphEdge, node: number) =>
      carriesOn(o, node) !== carriesOn(e, node) ? carriesOn(o, node)
        : o.w !== e.w ? o.w > e.w : named(o) !== named(e) ? named(o) > named(e) : named(o) && o.name !== e.name ? o.name < e.name : o.id < e.id;
    const traffic = (e: GraphEdge) => !e.elevated && e.s !== null && e.s <= RoadStandard.Lane;
    for (const e of graph.edges) {
      const road = world.roads[e.road];
      if ((road?.hb || road?.hs) && !e.elevated) {
        // A brick lane: from the carriageway edge of each street it meets; straight on into another piece, from the
        // joint; where brick lanes meet, from the edge of the one that runs through (carrying on across, then wider).
        const brickOf = (o: GraphEdge) => !!world.roads[o.road]?.hb;
        const through = (o: GraphEdge, node: number) => graph.nodes[node].edges.some((id) => graph.edges[id] !== o && same(graph.edges[id], o));
        const beats = (o: GraphEdge, node: number) => through(o, node) !== through(e, node) ? through(o, node) : o.w !== e.w ? o.w > e.w : o.id < e.id;
        const end = (node: number) => {
          const others = graph.nodes[node].edges.map((id) => graph.edges[id]).filter((o) => o !== e && o.s !== null);
          if (others.length === 1 && !(road.hb && !brickOf(others[0]) && others[0].s !== RoadStandard.Lane && !(same(others[0], e) && others[0].s !== null && others[0].s >= RoadStandard.Pedestrian))) return 0;
          // (Two pieces of one lane meet end to end at the joint, neither giving way to the other: the one that lost
          // started half a width past the joint, and where a third street met there that left a square of bare ground
          // across the lane, 曹胡徐巷 at 佛兰弄, ISSUES B139.)
          // (Nor where it goes on as a paved piece of itself, end to end: a 路面表 cuts 施相公弄 from slabs to concrete, R65.)
          const pavedOn = (o: GraphEdge) => same(o, e) && o.s !== null && o.s >= RoadStandard.Pedestrian;
          // (A paved lane that is not brick ending at the side of this one where it carries on across: this one's bricks run
          // over its mouth; that lane stops at this one's edge, and the node between them was nobody's, bare ground: 苏公弄 at
          // 无名30 (385,-162), 官太尉桥 (522,-137), 肖家巷 at 志恒里 (459,175), ISSUES R74. The bricks there are drawn at this
          // lane's roadLevel like the rest of it, and Terrain.heightAt already stands people on this lane's ribbon there, R18.)
          const mouth = (o: GraphEdge) => !brickOf(o) && o.s !== null && isPaved(o.s) && through(e, node) && !through(o, node);
          return Math.max(0, ...others.map((o) => (same(o, e) && (brickOf(o) || pavedOn(o)) ? 0 : mouth(o) ? 0 : !brickOf(o) || !road.hb ? o.w / 2 : beats(o, node) ? brickHalf(o) : 0)));
        };
        const t0 = end(e.a), t1 = e.line.length - end(e.b);
        const kind = road.hb ? BRICK_KINDS[road.hb] ?? Facade.BrickBond : Facade.BrickBond;
        // (桃花坞大街's old herringbone is a warm brown-grey, not the new grey pavers: 全景 2020-03 B3 #1–3 looking down.)
        if (t1 - t0 >= 1) this.runs.push({ e, t0, t1, gate0: false, gate1: false, brick: kind, sides: !road.hb, warm: world.names[road.n] === '桃花坞大街' });
        continue;
      }
      if (!isPaved(e.s) || e.elevated) continue;
      const bridge = world.roads[e.road]?.b === 1;
      const L = e.line.length, probe = [0, 0, 0, 0], da = [0, 0, 0, 0], db = [0, 0, 0, 0];
      const straightOn = (node: number, o: GraphEdge) => {
        // (Round a bend with nothing else meeting there counts too.)
        if (graph.nodes[node].edges.filter((id) => graph.edges[id].k <= RoadClass.Pedestrian).length === 2) return true;
        graph.point({ edge: e, dir: e.a === node ? 1 : -1 }, 0, 0, da);
        graph.point({ edge: o, dir: o.a === node ? 1 : -1 }, 0, 0, db);
        return da[2] * db[2] + da[3] * db[3] < -0.95;
      };
      // o carries on straight across the node: another piece of the same street there, the two within ~18° of a line
      // (or o alone, ending there: a T, which this one meets at its side).
      const runsAcross = (node: number, o: GraphEdge) => {
        const more = graph.nodes[node].edges.map((id) => graph.edges[id]).filter((q) => q !== o && q !== e && same(q, o));
        if (!more.length) return true;
        graph.point({ edge: o, dir: o.a === node ? 1 : -1 }, 0, 0, da);
        return more.some((q) => { graph.point({ edge: q, dir: q.a === node ? 1 : -1 }, 0, 0, db); return da[2] * db[2] + da[3] * db[3] < -0.95; });
      };
      // Where it starts at each end: behind a crossing street's pavement, or at the edge of a wider paved street.
      const end = (node: number): [number, boolean, GraphEdge[]] => {
        let start = 0, gate = false;
        const over: GraphEdge[] = [];
        const own = world.roads[e.road]?.n;
        // The pedestrian street carries on across this node (and a lane crosses it).
        const through = graph.nodes[node].edges.some((id) => graph.edges[id] !== e && isPaved(graph.edges[id].s) && own != null && own >= 0 && world.roads[graph.edges[id].road]?.n === own);
        for (const id of graph.nodes[node].edges) {
          const o = graph.edges[id];
          if (o === e) continue;
          // Two pieces of paving meeting end to end with nothing else there (an unnamed stone lane in two ways
          // south of 干将东路): they join, neither crossing the other (it left a strip of bare ground across, ISSUES R60).
          if (isPaved(o.s) && graph.nodes[node].edges.length === 2) continue;
          // A lane across a paved street that carries on: the paving runs over its mouth (R38).
          if (graph.pavedAcross(node, o).includes(e)) continue;
          // (Old lanes take cars themselves: no threshold or stone balls at their mouths.)
          // A street for cars carrying on into this one (洙泗巷, 第一天门, 肖家巷): the paving starts where it ends (R38).
          if (traffic(o) && straightOn(node, o)) {
            // The street's own short piece on across a main road's pavement to its kerb, drawn as a lane but closed to
            // cars (平江路 at 干将东路, #3049): its mouth is here, the row of balls behind the zebra on the paving
            // (pj_pano_苑桥_看南口; 第 13 项, ISSUES B238).
            if (e.k === RoadClass.Pedestrian && o.k === RoadClass.Pedestrian && own != null && own >= 0 && world.roads[o.road]?.n === own && o.line.length < 15) { gate = true; this.stubGates++; }
            continue;
          }
          if (traffic(o)) {
            // Behind the street's pavement, or from its carriageway's edge where the pavement stops at the mouth
            // (干将东路 at 官太尉桥, an old lane cars drive into, has no corners to wrap it round: R38).
            const walk = walkWidth(o);
            let back = o.w / 2 + walk + 0.1;
            if (walk && pavements) {
              graph.point({ edge: e, dir: e.a === node ? 1 : -1 }, o.w / 2 + walk / 2, 0, probe);
              if (!pavements.contains(probe[0], probe[1])) back = o.w / 2 + 0.1;
            }
            start = Math.max(start, back);
            gate ||= e.k === RoadClass.Pedestrian && !(through && o.k >= RoadClass.Minor && e.s === RoadStandard.Pedestrian);
          }
          // The wider street's paving runs on across; the same street carrying on meets this piece end to end.
          // (Only to one that runs straight on across the node: where the wider street turns a corner there, its two
          // pieces end square at the node and the corner on this side is nobody's, so this one comes in to the node
          // and covers it, 石幢弄 at its bend, ISSUES B139.)
          else if (isPaved(o.s) && !same(o, e) && wins(o, e, node) && runsAcross(node, o)) { start = Math.max(start, o.w / 2 + APRON); over.push(o); }
        }
        return [start, gate, over];
      };
      const [t0, gate0, over0] = end(e.a), [b1, gate1, over1] = end(e.b);
      const t1 = L - b1;
      if (t1 - t0 < 1) continue;
      // (No threshold and stone balls at a bridge's foot: its steps.)
      this.runs.push({ e, t0, t1, gate0: gate0 && t1 - t0 > 6 && !bridge, gate1: gate1 && t1 - t0 > 6 && !bridge, bridge, over0: over0.filter((o) => o.w / 2 + APRON >= t0 - 0.01), over1: over1.filter((o) => o.w / 2 + APRON >= b1 - 0.01) });
    }
    const leg: Leg = { edge: null as unknown as GraphEdge, dir: 1 }, p = [0, 0, 0, 0];
    // Where a street starts at the edge of a wider paved one it meets at a slant, its square-cut end leaves a
    // corner of bare ground on the sharp side between the two pavings (宫巷 into 观前街, 中张家巷 into 平江路):
    // filled with a triangle, from where its edge meets the other's to the end of its paving (ISSUES R60).
    const a = [0, 0, 0, 0], b = [0, 0, 0, 0], c = [0, 0, 0, 0];
    for (const r of this.runs) {
      if (r.brick) continue;
      leg.edge = r.e;
      const W = r.e.w / 2 + APRON;
      for (const [os, t, dir] of [[r.over0, r.t0, -1], [r.over1, r.t1, 1]] as const) {
        if (!os?.length) continue;
        const on = (x: number, y: number, more = 0) => os.some((o) => toLine(o.line.pts, x, y) <= o.w / 2 + APRON + more);
        for (const side of [1, -1]) {
          // Along this side's edge from the end of the paving toward the node, until it is on the other's.
          let s = t, found = false;
          for (let k = 0; k < 120; k++) {
            s += dir * 0.1;
            if (s < 0 || s > r.e.line.length) break;
            this.graph.point(leg, s, side * W, a);
            if (on(a[0], a[1])) { found = true; break; }
          }
          if (!found || Math.abs(s - t) < 0.15) continue;
          this.graph.point(leg, t, side * W, b);
          // The far corner: across the end, the point nearest the other street's edge.
          let l = side * W;
          for (let k = 0; k < 200 && Math.abs(l) > 0; k++) {
            this.graph.point(leg, t, l, c);
            if (on(c[0], c[1], 0.02)) break;
            l -= side * 0.05;
          }
          if (this.terrain.inWater(a[0], a[1]) || this.terrain.inWater(b[0], b[1])) continue;
          this.corners.push([a[0], a[1], b[0], b[1], c[0], c[1]]);
        }
      }
    }
    for (const r of this.runs) {
      leg.edge = r.e;
      for (const [gate, t0, inward] of [[r.gate0, r.t0 + THRESHOLD + BALL_IN, 1], [r.gate1, r.t1 - THRESHOLD - BALL_IN, -1]] as const) {
        if (!gate) continue;
        // (平江路's south mouth: its own row, PJ_SOUTH_MOUTH below.)
        const pjRow = this.pjSouthMouthRow(leg, inward);
        if (pjRow) { for (const [x, y] of pjRow) this.balls.push(x, y); continue; }
        const offsets = ballOffsets(r.e.w);
        // Further in while any of the row is on a junction's asphalt drawn over the paving's end (东北街 at 平江路's
        // north mouth, b237 pj-nmouth: four balls out on the asphalt; ISSUES B238).
        let t = t0;
        for (let k = 0; k < 16 && offsets.some((l) => (this.graph.point(leg, t, l, p), this.onAsphalt(p[0], p[1]))); k++) t += inward * 0.25;
        if (t !== t0) this.rowsMoved++;
        const extra = this.carryOn(leg, t, offsets);
        const row: number[][] = [];
        for (const l of [...extra[-1].slice().reverse(), ...offsets, ...extra[1]]) {
          this.graph.point(leg, t, l, p);
          if (!this.terrain.inWater(p[0], p[1])) row.push([p[0], p[1]]);
        }
        for (const [x, y] of this.trimRow(row)) this.balls.push(x, y);
      }
    }
  }

  // ---- 平江路南口 (一级地标, 清单第 13 项, B239): the row of stone balls across the street's mouth at 干将东路 stands
  // between the 碑亭's east side and the white wall across the way, on the slabs (pj 全景 2022 苑桥), not at the usual
  // distance in from the paving's end: there the 碑亭's front post took the west ball, and the one left stood alone
  // with the way open beside it (b238 pj-smouth, ball-gaps). Laid evenly over what is clear between the two.
  private pjSouthMouthRow(leg: Leg, inward: number): number[][] | null {
    const line = leg.edge.line.pts, n = line.length;
    const [ex, ey] = inward < 0 ? [line[n - 2], line[n - 1]] : [line[0], line[1]];
    if (Math.hypot(ex - PJ_SOUTH_MOUTH.x, ey - PJ_SOUTH_MOUTH.y) > 1 || !this.walls) return null;
    const t = inward < 0 ? leg.edge.line.length - PJ_SOUTH_MOUTH.back : PJ_SOUTH_MOUTH.back, p = [0, 0, 0, 0];
    const clear = (l: number) => {
      this.graph.point(leg, t, l, p);
      if (this.terrain.inWater(p[0], p[1]) || this.onAsphalt(p[0], p[1])) return false;
      const c = { x: p[0], y: p[1] };
      this.walls!.resolveCircle(c, BALL, 0, true);
      return Math.hypot(c.x - p[0], c.y - p[1]) < 0.01;
    };
    if (!clear(0)) return null;
    // Out to what stands in the way, or the paving's edge (the white wall across from the 碑亭 is drawn later, not yet
    // among the walls here; it stands about there).
    const reach = leg.edge.w / 2 + APRON - 0.5;
    let a = 0, b = 0;
    while (a > -reach && clear(a - 0.05)) a -= 0.05;
    while (b < reach && clear(b + 0.05)) b += 0.05;
    const mid = (a + b) / 2;
    return ballOffsets(b - a + 2 * BALL).map((l) => (this.graph.point(leg, t, mid + l, p), [p[0], p[1]]));
  }

  /**
   * A row's ends trimmed where they jam against a wall: an end ball in one, or with no e-bike's way between
   * it and the next (a house front close beside the row, 观成巷: B57).
   */
  private trimRow(row: number[][]): number[][] {
    if (!this.walls) return row;
    const jammed = (a: number[], b: number[]) => {
      for (const q of [{ x: a[0], y: a[1], r: BALL }, { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, r: BIKE_GAP / 2 }]) {
        const c = { x: q.x, y: q.y };
        this.walls!.resolveCircle(c, q.r, 0, true);
        if (Math.hypot(c.x - q.x, c.y - q.y) > 0.01) return true;
      }
      return false;
    };
    let i = 0, j = row.length - 1;
    while (j - i >= 1 && jammed(row[i], row[i + 1])) i++;
    while (j - i >= 1 && jammed(row[j], row[j - 1])) j--;
    return row.slice(i, j + 1);
  }

  /**
   * Where the houses stand a little back from the street's edge (at corners), carries a row on
   * past each edge at the same spacing until no car could slip between its last ball and the
   * wall; never onto a carriageway or into water (then the row stops there), nor out into open
   * ground with no wall within REACH.
   */
  private carryOn(leg: Leg, t: number, offsets: number[]): { [side: number]: number[] } {
    const extra: { [side: number]: number[] } = { [-1]: [], [1]: [] };
    if (!this.walls) return extra;
    const pitch = offsets.length > 1 ? offsets[1] - offsets[0] : 2 * BALL + GAP;
    const a = [0, 0, 0, 0], b = [0, 0, 0, 0], p = [0, 0, 0, 0];
    for (const side of [1, -1]) {
      let last = side > 0 ? offsets[offsets.length - 1] : offsets[0];
      for (let k = 0; k < MAX_BEYOND; k++) {
        // Clear ground beyond the last ball, as far as the first wall within REACH.
        this.graph.point(leg, t, last, a);
        this.graph.point(leg, t, last + side * REACH, b);
        const hit = this.walls.raycast(a[0], a[1], 0.3, b[0], b[1], 0.3, true);
        // Open ground (a square, a forecourt): a row out into it would close nothing off.
        if (k === 0 && hit === 1) break;
        const room = hit * REACH - BALL;
        if (room < CAR_ROOM) break;
        // The next ball, or one in the middle of what's left if the wall is nearer than the spacing; where the
        // middle would leave too little either side for an e-bike, an e-bike's gap from the last ball and
        // the narrower one against the wall (B57: the wall a car's width off).
        const step = Math.max(Math.min(pitch, BALL + room / 2), 2 * BALL + BIKE_GAP);
        const next = last + side * step;
        this.graph.point(leg, t, next, p);
        let road = false;
        this.graph.forEachNear(p[0], p[1], 12, (e, _s, d) => {
          if (e !== leg.edge && e.k <= RoadClass.Minor && !e.elevated && d < e.w / 2 + 0.3) road = true;
        });
        if (road || this.terrain.inWater(p[0], p[1])) break;
        // Nor off the paving and pavements on to bare asphalt (平江路's north mouth at 东北街, b237 pj-nmouth; B238).
        if (this.onAsphalt(p[0], p[1])) { this.offPaving++; break; }
        extra[side].push(next);
        last = next;
      }
    }
    return extra;
  }

  /** Whether a paved street's paving covers the map point (out to the walls, APRON past its edges), or a brick carriageway (between its kerbs): the regression checks. */
  paves(x: number, y: number, pastEnds = true): boolean {
    let hit = false;
    this.graph.forEachNear(x, y, 16, (e, s, d) => {
      // `pastEnds` false: not past either end of the street's line, where the distance is to its end point.
      if (!hit && (pastEnds || (s > 0.01 && s < e.line.length - 0.01))) hit = this.runs.some((r) => r.e === e && !r.sides && s >= r.t0 - 0.05 && s <= r.t1 + 0.05 && d <= (r.brick ? brickHalf(e) : e.w / 2 + APRON - 0.1) && !(r.bridge && (this.terrain.deckAt(x, y) || this.terrain.inWater(x, y))));
    });
    if (!hit) for (const t of this.corners) if (inTri(x, y, t)) return true;
    return hit;
  }

  /** The stone balls as solid walls for the collider ([x0, y0, x1, y1, top] each, four per ball). */
  colliders(): number[] {
    const out: number[] = [];
    const h = BALL * 0.9;
    for (let i = 0; i + 1 < this.balls.length; i += 2) {
      const x = this.balls[i], y = this.balls[i + 1];
      out.push(x - h, y - h, x + h, y - h, BALL_TOP, x + h, y - h, x + h, y + h, BALL_TOP, x + h, y + h, x - h, y + h, BALL_TOP, x - h, y + h, x - h, y - h, BALL_TOP);
    }
    for (let i = 0; i + 2 < this.planters.length; i += 3) {
      const c = this.planterCorners(i);
      for (let k = 0; k < 4; k++) out.push(c[k][0], c[k][1], c[(k + 1) % 4][0], c[(k + 1) % 4][1], PLANTER.top);
    }
    return out;
  }

  /** A planter's outer corners, round from its local (-, -). */
  private planterCorners(i: number, half = PLANTER.half): [number, number][] {
    const x = this.planters[i], y = this.planters[i + 1], c = Math.cos(this.planters[i + 2]), sn = Math.sin(this.planters[i + 2]);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [x + (u * c - v * sn) * half, y + (u * sn + v * c) * half]);
  }

  addTo(chunkAt: (x: number, y: number) => MeshBuilder): number {
    const before = new Map<MeshBuilder, number>();
    const at = (x: number, y: number) => {
      const b = chunkAt(x, y);
      if (!before.has(b)) before.set(b, b.triangleCount);
      return b;
    };
    const leg: Leg = { edge: null as unknown as GraphEdge, dir: 1 };
    const pa = [0, 0, 0, 0], pb = [0, 0, 0, 0], pc = [0, 0, 0, 0], pd = [0, 0, 0, 0], q = [0, 0, 0, 0];
    let pieces = 0;
    for (const r of this.runs) {
      const e = r.e;
      leg.edge = e;
      if (r.brick) {
        // Over the asphalt, in pieces every 3 m: between the kerbs, or on to the band at the walls; the strips by the
        // walls only where the lane is asphalt down the middle.
        const half = brickHalf(e), h = roadLevel(e.s, e.k) + 0.003;
        const bands: [number, number][] = r.sides ? [[-half, -(e.w / 2 - SIDE_IN)], [e.w / 2 - SIDE_IN, half]] : [[-half, half]];
        const uv = (s: number, l: number): [number, number] => [s / BAY, l + V0];
        for (let sa = r.t0; sa < r.t1 - 0.01; sa += 3) {
          const sb = Math.min(sa + 3, r.t1);
          for (const [l0, l1] of bands) {
            this.graph.point(leg, sa, l0, pa);
            this.graph.point(leg, sa, l1, pb);
            this.graph.point(leg, sb, l1, pc);
            this.graph.point(leg, sb, l0, pd);
            const surf: Surface = { kind: r.brick, seed: 11 + (e.id % 7), uv: [uv(sa, l0), uv(sa, l1), uv(sb, l1), uv(sb, l0)] };
            at(pa[0], pa[1]).quad(v3(pa[0], pa[1], h), v3(pb[0], pb[1], h), v3(pc[0], pc[1], h), v3(pd[0], pd[1], h), r.warm ? TINT.warmBrick : TINT.paving, UP, surf);
            pieces++;
          }
        }
        continue;
      }
      const tiles = e.s === RoadStandard.Pedestrian, setts = e.s === RoadStandard.OldLane;
      const kind = tiles ? Facade.PedTiles : setts ? Facade.Setts : Facade.Paving;
      const half = e.w / 2;
      // Stations every 3 m and at the vertices.
      const st = [r.t0, r.t1];
      for (const s of e.line.cum) if (s > r.t0 + 0.05 && s < r.t1 - 0.05) st.push(s);
      for (let s = r.t0 + 3; s < r.t1 - 0.5; s += 3) st.push(s);
      st.sort((a, b) => a - b);
      // How far the paving reaches on each side at a station: to the walls, short of any water. (平江路, B129: on its river
      // side right to the water's edge, however far that is within 9 m: the street runs along the bank.)
      const pjRiver = e.name === this.pingjiang && e.s === RoadStandard.Stone;
      const reach = (s: number, side: number) => {
        if (pjRiver) {
          for (let w = half; w <= half + 9; w += 0.25) {
            this.graph.point(leg, s, side * w, q);
            if (this.terrain.inWater(q[0], q[1])) return Math.max(w - 0.05, 0.5);
          }
        }
        for (let w = half + APRON; w > 0.5; w -= 0.25) {
          this.graph.point(leg, s, side * w, q);
          if (!this.terrain.inWater(q[0], q[1])) return w;
        }
        return 0.5;
      };
      // `turn`: the tile turned a quarter, u across the street from that offset and v along it.
      const quad = (sa: number, sb: number, la0: number, la1: number, lb0: number, lb1: number, h: number, tint: THREE.Color, k: number, scale = 1, turn?: number, across = scale) => {
        this.graph.point(leg, sa, la0, pa);
        this.graph.point(leg, sa, la1, pb);
        this.graph.point(leg, sb, lb1, pc);
        this.graph.point(leg, sb, lb0, pd);
        // Across the street in metres, lifted clear of zero: the atlas shader wraps only from the first storey up.
        const uv = (s: number, l: number): [number, number] => (turn === undefined ? [(s / BAY) * scale, l * across + V0] : [(l - turn) / BAY, s + V0]);
        const surf: Surface = { kind: k, seed: 11 + (e.id % 7), uv: [uv(sa, la0), uv(sa, la1), uv(sb, lb1), uv(sb, lb0)] };
        at(pa[0], pa[1]).quad(v3(pa[0], pa[1], h), v3(pb[0], pb[1], h), v3(pc[0], pc[1], h), v3(pd[0], pd[1], h), tint, UP, surf);
      };
      let prevL = reach(st[0], 1), prevR = reach(st[0], -1);
      for (let i = 0; i + 1 < st.length; i++) {
        const sa = st[i], sb = st[i + 1];
        const nextL = reach(sb, 1), nextR = reach(sb, -1);
        if (r.bridge) {
          this.graph.point(leg, (sa + sb) / 2, 0, q);
          if (this.terrain.deckAt(q[0], q[1]) || this.terrain.inWater(q[0], q[1])) { prevL = nextL; prevR = nextR; continue; }
        }
        if (e.name === this.pingjiang && e.s === RoadStandard.Stone) {
          // 平江路 (全景 2015-07 新桥, 2017-05 干将路口; B129): cobbles (弹石) out to the walls and the water, and down the
          // middle a band of two rows of long slabs laid along it, 1.8 m across; no kerb course.
          // North of 白塔东路 (B234, 一级清单第 2、14 项; pj_pano_北段 2014, _39): granite slabs wall to wall instead.
          this.graph.point(leg, (sa + sb) / 2, 0, q);
          if (q[1] > PJ_NORTH) {
            // (Long granite slabs laid across the street, rows about 0.6 m deep, joints staggered, worn: the spine's
            // slabs turned, B235.)
            this.graph.point(leg, sa, -prevR, pa);
            this.graph.point(leg, sa, prevL, pb);
            this.graph.point(leg, sb, nextL, pc);
            this.graph.point(leg, sb, -nextR, pd);
            const nu = (l: number, s: number): [number, number] => [l / 1.4, s * 2 + V0];
            const slabs: Surface = { kind: Facade.SlabBand, seed: 11 + (e.id % 7), uv: [nu(-prevR, sa), nu(prevL, sa), nu(nextL, sb), nu(-nextR, sb)] };
            at(pa[0], pa[1]).quad(v3(pa[0], pa[1], Y), v3(pb[0], pb[1], Y), v3(pc[0], pc[1], Y), v3(pd[0], pd[1], Y), TINT.paving, UP, slabs);
            pieces++;
            prevL = nextL; prevR = nextR;
            continue;
          }
          quad(sa, sb, -prevR, prevL, -nextR, nextL, Y, TINT.paving, Facade.Cobbles);
          this.graph.point(leg, sa, -SPINE, pa);
          this.graph.point(leg, sa, SPINE, pb);
          this.graph.point(leg, sb, SPINE, pc);
          this.graph.point(leg, sb, -SPINE, pd);
          const bv = (l: number) => ((l + SPINE) * SPINE_BAY) / (2 * SPINE) + V0;
          const surf: Surface = { kind: Facade.SlabBand, seed: 11 + (e.id % 7), uv: [[sa / SPINE_BAY, bv(-SPINE)], [sa / SPINE_BAY, bv(SPINE)], [sb / SPINE_BAY, bv(SPINE)], [sb / SPINE_BAY, bv(-SPINE)]] };
          at(pa[0], pa[1]).quad(v3(pa[0], pa[1], Y + 0.003), v3(pb[0], pb[1], Y + 0.003), v3(pc[0], pc[1], Y + 0.003), v3(pd[0], pd[1], Y + 0.003), TINT.paving, UP, surf);
          pieces++;
          prevL = nextL; prevR = nextR;
          continue;
        }
        if (tiles && e.name === this.guanqian) {
          // 观前街 (改造 2020; 照片 2024-10, Commons, ISSUES B225): pale grey 金山石 slabs 60 cm along the street and
          // 30 across (the street's granite tiles, halved across), the joints fine, from wall to wall, no band down the
          // middle; along each side, a metre or so in from the shop fronts, a linear drain: a course of narrow slabs
          // laid across with a dark slot down it.
          quad(sa, sb, -prevR, prevL, -nextR, nextL, Y, TINT.gqPaving, Facade.PedTiles, 1, undefined, 2);
          for (const side of [1, -1]) {
            const ra = side > 0 ? prevL : prevR, rb = side > 0 ? nextL : nextR;
            const GQ_DRAIN = [half - GQ_DRAIN_IN - GQ_DRAIN_W, half - GQ_DRAIN_IN];
            if (Math.min(ra, rb) < GQ_DRAIN[1]) continue;
            const o0 = side * GQ_DRAIN[0], o1 = side * GQ_DRAIN[1], m = side * (GQ_DRAIN[0] + GQ_DRAIN[1]) / 2;
            quad(sa, sb, o0, o1, o0, o1, Y + 0.003, TINT.gqDrain, Facade.PedTiles, 1, o0);
            quad(sa, sb, m - side * 0.02, m + side * 0.02, m - side * 0.02, m + side * 0.02, Y + 0.005, TINT.gqSlot, Facade.Granite);
          }
          pieces++;
          prevL = nextL; prevR = nextR;
          continue;
        }
        quad(sa, sb, -prevR, prevL, -nextR, nextL, Y, TINT.paving, kind);
        if (tiles && e.w >= WIDE) quad(sa, sb, -half * 0.4, half * 0.4, -half * 0.4, half * 0.4, Y + 0.002, TINT.centre, kind);
        pieces++;
        // Edge courses along each edge of the street proper: a dark border (tiles), a kerb course (slabs),
        // or three rows of setts laid along the lane just outside it, by the house fronts.
        const [in0, out0] = tiles ? [half - 0.6, half] : setts ? [half, half + 0.3] : [half - 0.3, half];
        // (网师园, B250: the walk west of the tablet wall is square slabs between a lawn and a wall, no dark border,
        // arch_2014_h215_x918.)
        const wsPlain = this.wsWalk.has(e.road);
        for (const side of wsPlain ? [] : [1, -1]) {
          const o0 = side * in0, o1 = side * out0;
          const ra = side > 0 ? prevL : prevR, rb = side > 0 ? nextL : nextR;
          // (An old lane paved on to the walls past here (丙3, R91) has its rows by the walls on the strip instead.)
          const paved = setts && [sa, sb].every((sx) => (this.graph.point(leg, sx, side * (half + APRON + 0.2), q), this.terrain.onLaneApron(q[0], q[1])));
          if (Math.min(ra, rb) >= out0 && !paved) {
            if (setts) quad(sa, sb, o0, o1, o0, o1, Y + 0.003, TINT.border, kind, 1, o0);
            else quad(sa, sb, o0, o1, o0, o1, Y + 0.003, tiles ? TINT.band : TINT.kerb, kind);
          }
          // By a canal, the strip between the stone street and the water is cobbled: the same slabs at a quarter the size.
          if (!tiles && !setts && ra < half + APRON - 0.1 && rb < half + APRON - 0.1) {
            const c0 = side * Math.max(0.6, Math.min(ra, half) - 1.0), c1 = side * ra, d0 = side * Math.max(0.6, Math.min(rb, half) - 1.0), d1 = side * rb;
            quad(sa, sb, c0, c1, d0, d1, Y + 0.004, TINT.cobble, Facade.Paving, 4);
          }
        }
        prevL = nextL; prevR = nextR;
      }
      // The dark bands across a pedestrian street, every 6 m.
      if (tiles && e.w < WIDE && !this.wsWalk.has(e.road)) for (let s = r.t0 + 4; s + 0.3 < r.t1 - 1; s += 6) quad(s, s + 0.3, -half, half, -half, half, Y + 0.003, TINT.band, kind);
      // Thresholds where a street for traffic is met.
      if (r.gate0) quad(r.t0, r.t0 + THRESHOLD, -half, half, -half, half, Y + 0.005, TINT.threshold, Facade.Paving);
      if (r.gate1) quad(r.t1 - THRESHOLD, r.t1, -half, half, -half, half, Y + 0.005, TINT.threshold, Facade.Paving);
    }
    // The lanes' strips out to the walls (丙3): bricks on to the concrete band at the walls (ground.ts), setts to the walls
    // with the three rows along by the house fronts; the pattern in the graph piece's metres along and its offsets across
    // (to its right), as the lane's own.
    for (const { a, kind, h, tint, at0, dir, seed, setts } of this.aprons) {
      const uv = (f: number, l: number): [number, number] => [(at0 + dir * (a.from + f * a.len)) / BAY, -dir * a.side * l + V0];
      const draw = (l0: (f: number, r: number) => number, l1: (f: number, r: number) => number, hh: number, t: THREE.Color, k: number, turned: boolean) => {
        for (const { f0, f1, ring: q } of apronQuads(this.world, a, l0, l1)) {
          const ra = a.pts.find((p) => p[0] === f0)![1], rb = [...a.pts].reverse().find((p) => p[0] === f1)![1];
          const la0 = l0(f0, ra), la1 = l1(f0, ra), lb0 = l0(f1, rb), lb1 = l1(f1, rb);
          // (The rows along by the walls: turned a quarter, u across from the wall's offset, v along.)
          const tv = (f: number, l: number, o: number): [number, number] => [(-dir * a.side * (l - o)) / BAY, at0 + dir * (a.from + f * a.len) + V0];
          const uvs: [number, number][] = turned ? [tv(f0, la0, la1), tv(f1, lb0, lb1), tv(f1, lb1, lb1), tv(f0, la1, la1)] : [uv(f0, la0), uv(f1, lb0), uv(f1, lb1), uv(f0, la1)];
          const I0 = v3(q[0], q[1], hh), I1 = v3(q[2], q[3], hh), O1 = v3(q[4], q[5], hh), O0 = v3(q[6], q[7], hh);
          // (Wound up: on the left of the line inner to outer runs against its direction.)
          if (a.side > 0) at(q[0], q[1]).quad(O0, I0, I1, O1, t, UP, { kind: k, seed, uv: [uvs[3], uvs[0], uvs[1], uvs[2]] });
          else at(q[0], q[1]).quad(I0, O0, O1, I1, t, UP, { kind: k, seed, uv: [uvs[0], uvs[3], uvs[2], uvs[1]] });
          pieces++;
        }
      };
      // (Under the lane's own edge a hand's breadth, a little lower: the lane's pieces run along the graph's line, which
      // rounds its bends, the strip along the road's mitred one, and a sliver of ground showed between them, 敬文里.)
      draw(() => a.inner - 0.2, () => a.inner + 0.05, h - 0.002, tint, kind, false);
      if (setts) {
        draw(() => a.inner, (_f, R) => R, h, tint, kind, false);
        draw((_f, R) => Math.max(a.inner, R - 0.3), (_f, R) => R, h + 0.003, TINT.border, kind, true);
      } else draw(() => a.inner, (_f, R) => Math.max(a.inner, R - EDGE_BAND), h, tint, kind, false);
    }
    // The corners between two pavings meeting at a slant (ISSUES R60), in the plain stone slabs, in map coordinates.
    for (const t of this.corners) {
      const uv = (x: number, y: number): [number, number] => [x / BAY, y + SQUARE_V0];
      at(t[0], t[1]).tri(v3(t[0], t[1], Y), v3(t[2], t[3], Y), v3(t[4], t[5], Y), TINT.paving, UP, { kind: Facade.Paving, seed: 17, uv: [uv(t[0], t[1]), uv(t[2], t[3]), uv(t[4], t[5])] });
      pieces++;
    }
    // The paved squares: the same tiles, square to the outline's first edge, and a dark border course round them.
    let xuanmiaoPaved = false;
    for (const [n, ring] of this.squares.entries()) {
      const ang = Math.atan2(ring[3] - ring[1], ring[2] - ring[0]), c = Math.cos(ang), sn = Math.sin(ang);
      let cxr = 0, cyr = 0;
      for (let i = 0; i < ring.length; i += 2) { cxr += ring[i]; cyr += ring[i + 1]; }
      cxr /= ring.length / 2; cyr /= ring.length / 2;
      // 玄妙观 (一级地标, ISSUES B243): its court is paved in big grey granite slabs (Commons 2013–2017), not 观前街's warm tiles.
      const xuanmiao = Math.hypot(cxr - XUANMIAO_COURT[0], cyr - XUANMIAO_COURT[1]) < 12;
      if (xuanmiao) xuanmiaoPaved = true;
      const kind = this.cobbled[n] ? Facade.Cobbles : xuanmiao ? Facade.Sidewalk : Facade.PedTiles;
      // (Shifted a whole number of tiles clear of zero, as on the streets.)
      const uv = (x: number, y: number): [number, number] => [(x * c + y * sn) / BAY, -x * sn + y * c + SQUARE_V0];
      const pts = [];
      let cx = 0, cy = 0;
      for (let i = 0; i < ring.length; i += 2) { pts.push(new THREE.Vector2(ring[i], ring[i + 1])); cx += ring[i]; cy += ring[i + 1]; }
      const b = at(cx / pts.length, cy / pts.length);
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(pts, [])) {
        const [p, q, r] = [pts[i], pts[j], pts[k]];
        b.tri(v3(p.x, p.y, Y), v3(q.x, q.y, Y), v3(r.x, r.y, Y), TINT.paving, UP, { kind, seed: 13, uv: [uv(p.x, p.y), uv(q.x, q.y), uv(r.x, r.y)] });
      }
      pieces++;
    }
    if (this.squares.length && !xuanmiaoPaved) console.warn('[paved] 玄妙观的院子没找到（XUANMIAO_COURT），铺地没换成灰石板');
    // Planters: a low box of granite kerbs, soil inside, round each tree of the square (相门广场).
    for (let i = 0; i + 2 < this.planters.length; i += 3) {
      const b = at(this.planters[i], this.planters[i + 1]);
      const o = this.planterCorners(i), n = this.planterCorners(i, PLANTER.half - PLANTER.kerb), top = Y + PLANTER.top;
      const face = (x0: number, x1: number, h0: number, h1: number): Surface => ({ kind: Facade.Granite, seed: i, uv: [[x0, h0], [x1, h0], [x1, h1], [x0, h1]] });
      const side = (PLANTER.half * 2) / GRANITE_BAY, rise = PLANTER.top;
      for (let k = 0; k < 4; k++) {
        const j = (k + 1) % 4;
        const out = v3(o[k][0] + o[j][0] - 2 * this.planters[i], o[k][1] + o[j][1] - 2 * this.planters[i + 1]);
        b.quad(v3(o[k][0], o[k][1], Y), v3(o[j][0], o[j][1], Y), v3(o[j][0], o[j][1], top), v3(o[k][0], o[k][1], top), BALL_TINT, out, face(0, side, 0, rise));
        // The kerb's top, from the outer edge to the inner.
        b.quad(v3(o[k][0], o[k][1], top), v3(o[j][0], o[j][1], top), v3(n[j][0], n[j][1], top), v3(n[k][0], n[k][1], top), BALL_TINT, UP, face(0, side, 0, PLANTER.kerb / GRANITE_BAY));
      }
      b.quad(v3(n[0][0], n[0][1], top - 0.06), v3(n[1][0], n[1][1], top - 0.06), v3(n[2][0], n[2][1], top - 0.06), v3(n[3][0], n[3][1], top - 0.06), TINT.soil, UP);
      pieces++;
    }
    // Stone balls on a low square-edged plinth: a round ball, smooth-shaded (B238: the old eight-sided ball of two
    // rings read as a white polyhedron, 平江路 north mouth b237).
    const SIDES = 12, LAT = [-0.9, -0.45, 0, 0.45, 0.9, Math.PI / 2];
    const ring = (r: number, h: number, x: number, y: number) => Array.from({ length: SIDES }, (_, k) => v3(x + Math.cos((k / SIDES) * Math.PI * 2) * r, y + Math.sin((k / SIDES) * Math.PI * 2) * r, h));
    for (let i = 0; i + 1 < this.balls.length; i += 2) {
      const x = this.balls[i], y = this.balls[i + 1];
      const b = at(x, y);
      const g0 = Y, base = ring(BALL * 0.78, g0, x, y), plinth = ring(BALL * 0.78, g0 + 0.08, x, y);
      // In fine granite (facadeAtlas Row.Granite), u round the ball, v up it, in metres.
      const step = (Math.PI * 2 * BALL) / SIDES / GRANITE_BAY;
      const face = (k: number, y0: number, y1: number): Surface => ({ kind: Facade.Granite, seed: i, uv: [[k * step, y0], [(k + 1) * step, y0], [(k + 1) * step, y1], [k * step, y1]] });
      for (let k = 0; k < SIDES; k++) {
        const j = (k + 1) % SIDES;
        const out = v3(Math.cos(((k + 0.5) / SIDES) * Math.PI * 2), Math.sin(((k + 0.5) / SIDES) * Math.PI * 2));
        b.quad(base[k], base[j], plinth[j], plinth[k], BALL_TINT, out, face(k, 0, 0.08));
      }
      // The ball sits a little down into its plinth.
      const hc = g0 + 0.08 + BALL * 0.8, mark = b.mark;
      const rings = LAT.map((t) => ring(BALL * Math.cos(t), hc + BALL * Math.sin(t), x, y));
      const vOf = (t: number) => 0.08 + BALL * 0.8 + BALL * Math.sin(t);
      for (let r = 0; r + 1 < LAT.length; r++) {
        for (let k = 0; k < SIDES; k++) {
          const j = (k + 1) % SIDES;
          const out = v3(Math.cos(((k + 0.5) / SIDES) * Math.PI * 2), Math.sin(((k + 0.5) / SIDES) * Math.PI * 2), Math.sin((LAT[r] + LAT[r + 1]) / 2));
          if (r + 2 === LAT.length) b.tri(rings[r][k], rings[r][j], rings[r + 1][0], BALL_TINT, UP, { kind: Facade.Granite, seed: i, uv: [[k * step, vOf(LAT[r])], [(k + 1) * step, vOf(LAT[r])], [(k + 0.5) * step, vOf(LAT[r + 1])]] });
          else b.quad(rings[r][k], rings[r][j], rings[r + 1][j], rings[r + 1][k], BALL_TINT, out, face(k, vOf(LAT[r]), vOf(LAT[r + 1])));
        }
      }
      b.roundFrom(mark, v3(x, y, hc));
    }
    let triangles = 0;
    for (const [b, n] of before) triangles += b.triangleCount - n;
    console.info(`[pavedStreets] ${this.runs.length} streets, ${pieces} pieces, ${this.balls.length / 2} stone balls (${this.stubGates} mouths at own stubs, ${this.rowsMoved} rows moved in off asphalt, ${this.offPaving} rows stopped at asphalt), ${triangles} triangles`);
    return triangles;
  }
}
