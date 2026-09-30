import * as THREE from 'three';
import { RoadClass } from '../world/types';
import type { WallCollider } from '../world/collision';
import type { Terrain } from '../world/terrain';
import type { GraphEdge, Leg, RoadGraph } from '../world/roadGraph';
import type { Fleet, Vehicle } from '../vehicles/fleet';
import { LEVEL_GAP, VEHICLE_SIZE } from '../vehicles/fleet';
import type { PlayerState, Traffic } from '../vehicles/traffic';
import type { Signals } from '../vehicles/signals';
import { FigureBatch, STANDING, randomLook, walkPose, type Look, type Pose } from './figures';

// Pedestrians on the sidewalks, pedestrian streets (观前街, 平江路) and
// footways near the player. Each walks after a point that moves along its
// street, slides along walls, steps around the player and other people, and
// gets bowled over (then runs off) when the player drives into them.
// People keep off the carriageways: each street is walked only up to where
// the cross streets' carriageways begin, roads are crossed at the corners
// (waiting for the lights at signalled crossroads), never down the median of
// a dual carriageway, and turning back means turning round on the same side.

const TARGET = 90;
const SPAWN_RADIUS = 100;
const DESPAWN_RADIUS = 130;
/** People may appear in view only beyond this distance. */
const VISIBLE_SPAWN = 55;
const RADIUS = 0.3;
const RUN_SPEED = 4.2;

const State = { Walk: 0, Down: 1, Flee: 2 } as const;
type State = (typeof State)[keyof typeof State];

interface Ped {
  x: number;
  y: number;
  /** Height of the ground under them (a bridge's hump). */
  z: number;
  /** Current speed (m/s); traffic reads it to tell standing from walking. */
  speed: number;
  look: Look;
  leg: Leg;
  /** Distance of the walked-toward point along the leg, and its sideways offset (right of travel). */
  t: number;
  offset: number;
  pace: number;
  heading: number;
  phase: number;
  state: State;
  timer: number;
  /** Slide velocity while knocked down, or run direction while fleeing. */
  vx: number;
  vy: number;
  down: number;
  /** Seconds without getting closer to where it's walking. */
  stuck: number;
  lastGap: number;
  pose: Pose;
  /** Approaches of a signalled crossroads they're about to cross: wait at the kerb until these have red. */
  waitFor: Leg[] | null;
  waited: number;
  /** Street corner to walk round on the way to the next street, before any crossing. */
  via: { x: number; y: number } | null;
}

const tmp = [0, 0, 0, 0];

export class Crowd {
  readonly peds: Ped[] = [];
  private readonly sidewalks = new Map<number, number>();
  private readonly walkable = new Map<number, boolean>();
  private readonly clearance = new Map<string, number>();
  /** Streets around the player: the stretch [from, to] of each inside the spawn radius, and how busy it should be. */
  private candidates: { edge: GraphEdge; from: number; to: number; weight: number }[] = [];
  private candidateTimer = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly projScreen = new THREE.Matrix4();
  private readonly m = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private readonly pos = { x: 0, y: 0 };

  constructor(
    private readonly graph: RoadGraph,
    private readonly walls: WallCollider,
    private readonly terrain: Terrain,
    private readonly fleet: Fleet,
    private readonly traffic: Traffic,
    private readonly figures: FigureBatch,
    private readonly signals: Signals | null = null,
  ) {
    traffic.walkers = this.peds;
  }

  // ---------- where people walk ----------

  /** A point where someone can stand: not in a wall or a canal, nor on a carriageway other than `own`'s. */
  private free(x: number, y: number, own?: GraphEdge): boolean {
    const p = this.pos;
    p.x = x;
    p.y = y;
    this.walls.resolveCircle(p, 0.35);
    if (Math.hypot(p.x - x, p.y - y) > 0.05 || this.terrain.isOpenWater(x, y)) return false;
    let road = false;
    this.graph.forEachNear(x, y, 12, (e, _s, d) => {
      if (e !== own && e.k <= RoadClass.Minor && d < e.w / 2 + 0.2) road = true;
    });
    return !road;
  }

  private canWalk(e: GraphEdge): boolean {
    let ok = this.walkable.get(e.id);
    if (ok === undefined) {
      // Footpaths through buildings (indoor corridors, gateways) and paths mapped in water are out.
      let bad = 0;
      const n = Math.max(2, Math.ceil(e.line.length / 6));
      for (let i = 0; i <= n; i++) {
        this.graph.point({ edge: e, dir: 1 }, (e.line.length * i) / n, 0, tmp);
        if (this.terrain.isOpenWater(tmp[0], tmp[1])) bad++;
      }
      ok = bad <= n * 0.2 && !e.elevated;
      for (let i = 0; ok && i + 3 < e.line.pts.length; i += 2) {
        if (this.walls.raycast(e.line.pts[i], e.line.pts[i + 1], 2, e.line.pts[i + 2], e.line.pts[i + 3], 2) < 1) ok = false;
      }
      // Roads need a sidewalk on at least one side, and some length of it outside the junctions:
      // the short links inside a big crossroads are all carriageway.
      if (ok && e.k <= RoadClass.Minor && this.sidewalk(e, 1) < 0 && this.sidewalk(e, -1) < 0) ok = false;
      if (ok && e.k <= RoadClass.Minor && this.clear(e.a, e) + this.clear(e.b, e) > e.line.length) ok = false;
      // Footpaths mapped down the middle of a carriageway (other than short crossings) are out.
      if (ok && e.k >= RoadClass.Pedestrian && e.line.length > 25) {
        let wet = 0;
        for (let i = 0; i <= n; i++) {
          this.graph.point({ edge: e, dir: 1 }, (e.line.length * i) / n, 0, tmp);
          if (this.onCarriageway(tmp[0], tmp[1], e)) wet++;
        }
        if (wet > n * 0.3) ok = false;
      }
      this.walkable.set(e.id, ok);
    }
    return ok;
  }

  /** True inside the carriageway of a road (other than `own`) that cars drive on. */
  private onCarriageway(x: number, y: number, own?: GraphEdge): boolean {
    let road = false;
    this.graph.forEachNear(x, y, 12, (e, _s, d) => {
      if (e !== own && e.k <= RoadClass.Minor && !e.elevated && d < e.w / 2) road = true;
    });
    return road;
  }

  /**
   * How far from a node along edge `e` the other streets' carriageways reach
   * the pavements beside it: people keep to the pavement until there. At an
   * oblique junction that is further than the cross street's half width.
   */
  private clear(node: number, e: GraphEdge): number {
    const key = `${node}|${e.id}`;
    let c = this.clearance.get(key);
    if (c === undefined) {
      c = 0;
      const d = [0, 0, 0, 0];
      this.graph.point({ edge: e, dir: e.a === node ? 1 : -1 }, 0, 0, d);
      // Widest pavement offset on this street.
      const o = e.k <= RoadClass.Minor ? e.w / 2 + 1.1 : e.w / 2;
      for (const id of this.graph.nodes[node].edges) {
        const other = this.graph.edges[id];
        if (other === e || other.k > RoadClass.Minor || other.elevated) continue;
        this.graph.point({ edge: other, dir: other.a === node ? 1 : -1 }, 0, 0, tmp);
        const cos = d[2] * tmp[2] + d[3] * tmp[3], sin = Math.abs(d[2] * tmp[3] - d[3] * tmp[2]);
        // The pavement line t·d + o·n is inside the other carriageway while |t·sin − o·cos| < w/2.
        const reach = sin > 0.2 ? (other.w / 2 + Math.abs(o * cos)) / sin : other.w / 2;
        c = Math.max(c, Math.min(reach, 20) + 1);
      }
      this.clearance.set(key, c);
    }
    return c;
  }

  /** The stretch [from, to] of a leg people walk along: short of the carriageways at either end. */
  private span(leg: Leg): [number, number] {
    const e = leg.edge, L = e.line.length;
    const start = leg.dir > 0 ? e.a : e.b;
    return [Math.min(this.clear(start, e), L * 0.45), Math.max(L - this.clear(this.graph.endNode(leg), e), L * 0.55)];
  }

  /**
   * Whether one side of a road is the median of a dual carriageway: another
   * carriageway runs alongside, close by, with no wall in between.
   */
  private median(e: GraphEdge, side: 1 | -1): boolean {
    const half = e.w / 2;
    let hits = 0;
    const q = [0, 0, 0, 0];
    for (let i = 1; i <= 3; i++) {
      this.graph.point({ edge: e, dir: 1 }, (e.line.length * i) / 4, 0, q);
      const tx = q[2], ty = q[3];
      // Right of a→b is (ty, -tx).
      const nx = ty * side, ny = -tx * side;
      let found = false;
      for (let d = half + 1.5; d <= half + 14 && !found; d += 1) {
        const x = q[0] + nx * d, y = q[1] + ny * d;
        this.graph.forEachNear(x, y, 12, (o, s, dist) => {
          if (found || o === e || o.k > RoadClass.Minor || o.elevated || dist >= o.w / 2) return;
          this.graph.point({ edge: o, dir: 1 }, s, 0, tmp);
          if (Math.abs(tmp[2] * tx + tmp[3] * ty) > 0.9) found = true;
        });
        if (found && this.walls.raycast(q[0] + nx * half, q[1] + ny * half, 1, x, y, 1) < 1) found = false;
      }
      if (found) hits++;
    }
    return hits >= 2;
  }

  /**
   * How far from the centreline people walk on one side of an edge (side 1 =
   * right of a→b): the sidewalk beyond the kerb where there's room, else the
   * kerb itself. Pedestrian streets and footways are walked down the middle.
   * -1 when that side has no footing at all (the median of a dual carriageway).
   */
  private sidewalk(e: GraphEdge, side: 1 | -1): number {
    const key = e.id * 2 + (side > 0 ? 1 : 0);
    let off = this.sidewalks.get(key);
    if (off !== undefined) return off;
    const half = e.w / 2;
    // Never inside a carriageway: at worst on the kerb, sliding along the walls.
    const tries = e.k <= RoadClass.Minor ? [half + 1.1, half + 0.6, half + 0.25] : e.k === RoadClass.Pedestrian ? [half - 0.9, half * 0.5, 0.3] : [Math.min(0.5, half - 0.3), 0];
    off = e.k <= RoadClass.Minor ? -1 : tries[tries.length - 1];
    for (const o of tries) {
      let bad = 0;
      for (let i = 1; i <= 5; i++) {
        this.graph.point({ edge: e, dir: 1 }, (e.line.length * i) / 6, o * side, tmp);
        if (!this.free(tmp[0], tmp[1], e)) bad++;
      }
      if (bad <= 1) { off = o; break; }
    }
    if (off > 0 && e.k <= RoadClass.Minor && this.median(e, side)) off = -1;
    this.sidewalks.set(key, off);
    return off;
  }

  /** Offset (right of travel) for walking a leg on the given side of the street, or the other side if that one has no footing. */
  private offsetFor(leg: Leg, side: 1 | -1): number {
    let off = this.sidewalk(leg.edge, (side * leg.dir) as 1 | -1);
    if (off < 0) {
      side = -side as 1 | -1;
      off = this.sidewalk(leg.edge, (side * leg.dir) as 1 | -1);
    }
    // No sidewalk either side (shouldn't be walked; canWalk rules it out): keep to the kerb.
    if (off < 0) off = leg.edge.w / 2 + 0.25;
    // Spread out across pedestrian streets.
    if (leg.edge.k === RoadClass.Pedestrian) off *= 0.35 + Math.random() * 0.65;
    return off * side;
  }

  private chooseNext(p: Ped): void {
    const node = this.graph.endNode(p.leg);
    const options: Leg[] = [];
    for (const id of this.graph.nodes[node].edges) {
      const e = this.graph.edges[id];
      if (e === p.leg.edge || e.a === e.b || !this.canWalk(e)) continue;
      options.push({ edge: e, dir: e.a === node ? 1 : -1 });
    }
    if (!options.length) {
      // Dead end: turn round on the same pavement (now on the other side of travel).
      this.turnRound(p);
      return;
    }
    const leg = options[Math.floor(Math.random() * options.length)];
    const [t0] = this.span(leg);
    // Where this pavement meets the next street's, to walk round the corner rather than cut across.
    this.graph.point(p.leg, this.span(p.leg)[1], p.offset, tmp);
    const ax = tmp[0], ay = tmp[1], adx = tmp[2], ady = tmp[3];
    // Carry on along the nearer pavement of the next street (the one this corner is on);
    // now and then cross to the far one.
    const sides = ([1, -1] as const).map((sd) => {
      const off = this.offsetFor(leg, sd);
      this.graph.point(leg, t0, off, tmp);
      return { off, d: Math.hypot(tmp[0] - p.x, tmp[1] - p.y) };
    }).sort((a, b) => a.d - b.d);
    p.leg = leg;
    p.offset = (Math.random() < 0.15 ? sides[1] : sides[0]).off;
    p.t = t0;
    this.graph.point(leg, t0, p.offset, tmp);
    p.via = this.corner(ax, ay, adx, ady, tmp[0], tmp[1], tmp[2], tmp[3]);
    p.waitFor = this.crossing(p, node);
    p.waited = 0;
  }

  /**
   * The corner where a pavement leaving (ax, ay) along (adx, ady) meets one
   * arriving at (bx, by) along (bdx, bdy), if it's somewhere to stand.
   */
  private corner(ax: number, ay: number, adx: number, ady: number, bx: number, by: number, bdx: number, bdy: number): { x: number; y: number } | null {
    const den = adx * bdy - ady * bdx;
    if (Math.abs(den) > 0.25) {
      // a + s·ad = b − u·bd
      const s = ((bx - ax) * bdy - (by - ay) * bdx) / den;
      const u = ((bx - ax) * ady - (by - ay) * adx) / den;
      if (s > 0.5 && u > 0.5 && s < 30 && u < 30) {
        const x = ax + adx * s, y = ay + ady * s;
        if (this.free(x, y)) return { x, y };
      }
    }
    // Otherwise cross straight over to the next pavement, then walk along it.
    const u = (bx - ax) * bdx + (by - ay) * bdy;
    if (u < 2 || u > 30) return null;
    const x = bx - bdx * u, y = by - bdy * u;
    return this.free(x, y) ? { x, y } : null;
  }

  /** Turns round to walk back the way they came, on the same pavement. */
  private turnRound(p: Ped): void {
    const side = (Math.sign(p.offset) || 1) as 1 | -1;
    const L = p.leg.edge.line.length;
    p.leg = { edge: p.leg.edge, dir: (-p.leg.dir) as 1 | -1 };
    const [t0, t1] = this.span(p.leg);
    p.t = Math.min(Math.max(L - p.t, t0), t1);
    p.offset = this.offsetFor(p.leg, -side as 1 | -1);
    p.waitFor = null;
    p.via = null;
  }

  /**
   * The approaches of the signalled crossroads at `node` whose carriageways
   * lie between a pedestrian and where they're headed, or null.
   */
  private crossing(p: Ped, node: number): Leg[] | null {
    const signals = this.signals;
    const ix = signals ? signals.intersectionAt(node) : -1;
    if (!signals || ix < 0) return null;
    this.graph.point(p.leg, p.t, p.offset, tmp);
    const tx = tmp[0], ty = tmp[1];
    // The crossing starts at the corner, if they're walking round one.
    const fx = p.via?.x ?? p.x, fy = p.via?.y ?? p.y;
    const len = Math.hypot(tx - fx, ty - fy);
    const legs: Leg[] = [];
    const seen = new Set<GraphEdge>();
    for (let d = 0; d <= len; d += 0.8) {
      const x = fx + ((tx - fx) * d) / (len || 1), y = fy + ((ty - fy) * d) / (len || 1);
      this.graph.forEachNear(x, y, 12, (e, _s, dist) => {
        if (seen.has(e) || e.k > RoadClass.Minor || e.elevated || dist >= e.w / 2) return;
        seen.add(e);
        const dir = signals.intersectionAt(e.b) === ix ? 1 : signals.intersectionAt(e.a) === ix ? -1 : 0;
        if (dir) legs.push({ edge: e, dir });
      });
    }
    return legs.length ? legs : null;
  }

  // ---------- spawning ----------

  private refreshCandidates(px: number, py: number): void {
    const list: { edge: GraphEdge; from: number; to: number; weight: number }[] = [];
    this.graph.forEachNear(px, py, SPAWN_RADIUS, (edge, s, d) => {
      if (edge.line.length < 4) return;
      // The chord of the street inside the radius, around its closest point.
      const half = Math.sqrt(Math.max(0, SPAWN_RADIUS * SPAWN_RADIUS - d * d));
      const from = Math.max(0, s - half), to = Math.min(edge.line.length, s + half);
      // Pedestrian streets are where the crowds are.
      list.push({ edge, from, to, weight: (to - from) * [1, 1.2, 1, 7, 0.8][edge.k] });
    });
    this.candidates = list;
  }

  private visible(x: number, y: number): boolean {
    return this.frustum.containsPoint(this.v.set(x, 1, -y));
  }

  private trySpawn(px: number, py: number, anywhere: boolean): void {
    const list = this.candidates;
    if (!list.length) return;
    let total = 0;
    for (const c of list) total += c.weight;
    let r = Math.random() * total;
    let pick = list[0];
    for (const c of list) {
      r -= c.weight;
      if (r <= 0) { pick = c; break; }
    }
    const edge = pick.edge;
    if (!this.canWalk(edge)) return;
    const leg: Leg = { edge, dir: Math.random() < 0.5 ? 1 : -1 };
    const side: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    const offset = this.offsetFor(leg, side);
    const s = pick.from + Math.random() * (pick.to - pick.from);
    const [t0, t1] = this.span(leg);
    const t = Math.min(Math.max(leg.dir > 0 ? s : edge.line.length - s, t0), t1);
    this.graph.point(leg, t, offset, tmp);
    const x = tmp[0], y = tmp[1];
    const dist = Math.hypot(x - px, y - py);
    if (dist > SPAWN_RADIUS || dist < (anywhere ? 12 : 20)) return;
    if (!anywhere && dist < VISIBLE_SPAWN && this.visible(x, y)) return;
    if (!this.free(x, y, edge)) return;
    for (const o of this.peds) if (Math.abs(o.x - x) < 1.2 && Math.abs(o.y - y) < 1.2) return;
    this.add(x, y, leg, t, offset, randomLook());
  }

  private add(x: number, y: number, leg: Leg, t: number, offset: number, look: Look): Ped {
    const p: Ped = {
      x, y, z: this.terrain.heightAt(x, y), speed: 0, look, leg, t: Math.min(t + 1.5, this.span(leg)[1]), offset, pace: 1.1 + Math.random() * 0.5,
      heading: 0, phase: Math.random() * 6, state: State.Walk, timer: 0, vx: 0, vy: 0, down: 0, stuck: 0, lastGap: Infinity,
      pose: { ...STANDING }, waitFor: null, waited: 0, via: null,
    };
    this.graph.point(leg, p.t, offset, tmp);
    p.heading = Math.atan2(tmp[0] - x, -(tmp[1] - y));
    this.peds.push(p);
    return p;
  }

  /** Someone thrown out of a hijacked vehicle, running away from (fromX, fromY). */
  spawnFleeing(x: number, y: number, look: Look, fromX: number, fromY: number): void {
    const near = this.nearestLeg(x, y);
    if (!near) return;
    const p = this.add(x, y, near.leg, near.t, near.offset, look);
    this.flee(p, fromX, fromY, 7);
  }

  private nearestLeg(x: number, y: number): { leg: Leg; t: number; offset: number } | null {
    let best: { leg: Leg; t: number; offset: number } | null = null, bestD = Infinity;
    this.graph.forEachNear(x, y, 30, (edge, s, d) => {
      if (d >= bestD || !this.canWalk(edge)) return;
      bestD = d;
      const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
      const leg = { edge, dir };
      const [t0, t1] = this.span(leg);
      best = { leg, t: Math.min(Math.max(dir > 0 ? s : edge.line.length - s, t0), t1), offset: 0 };
    });
    if (best) {
      const b = best as { leg: Leg; t: number; offset: number };
      b.offset = this.offsetFor(b.leg, Math.random() < 0.5 ? 1 : -1);
    }
    return best;
  }

  private flee(p: Ped, fromX: number, fromY: number, seconds: number): void {
    if (p.state === State.Down) return;
    p.state = State.Flee;
    p.timer = seconds * (0.8 + Math.random() * 0.4);
    const dx = p.x - fromX, dy = p.y - fromY;
    const d = Math.hypot(dx, dy) || 1;
    p.vx = dx / d;
    p.vy = dy / d;
  }

  reset(): void {
    this.peds.length = 0;
    this.candidateTimer = 0;
  }

  // ---------- per frame ----------

  /**
   * `player` is the player on foot or at the wheel (`vehicle` set, with its
   * speed). Returns how many people the player's vehicle knocked over.
   */
  update(dt: number, camera: THREE.Camera, player: PlayerState): number {
    this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen);
    this.candidateTimer -= dt;
    const empty = this.peds.length === 0;
    if (this.candidateTimer <= 0) {
      this.candidateTimer = 1;
      this.refreshCandidates(player.x, player.y);
    }
    const tries = empty ? TARGET * 8 : Math.min(TARGET - this.peds.length, 3) * 3;
    for (let i = 0; i < tries && this.peds.length < TARGET; i++) this.trySpawn(player.x, player.y, empty);

    let hits = 0;
    const v = player.vehicle;
    for (let i = this.peds.length - 1; i >= 0; i--) {
      const p = this.peds[i];
      if (v && Math.abs(player.speed) > 1.5 && p.state !== State.Down && Math.abs(v.z - p.z) < LEVEL_GAP && this.hitBy(p, v, player.speed)) {
        hits++;
        for (const o of this.peds) if (o !== p && Math.hypot(o.x - p.x, o.y - p.y) < 15) this.flee(o, v.x, v.y, 6);
      }
      // Scatter from a car bearing down on them.
      if (v && Math.abs(player.speed) > 6 && p.state === State.Walk && Math.abs(v.z - p.z) < LEVEL_GAP && Math.hypot(p.x - v.x, p.y - v.y) < 7) this.flee(p, v.x, v.y, 3);
      this.step(p, dt, player);
      if (Math.hypot(p.x - player.x, p.y - player.y) > DESPAWN_RADIUS) this.peds.splice(i, 1);
    }
    this.separate();
    for (const p of this.peds) {
      p.z = this.terrain.heightAt(p.x, p.y, p.z);
      this.m.makeRotationY(p.heading).setPosition(p.x, p.z, -p.y);
      this.figures.add(this.m, p.look, p.pose);
    }
    return hits;
  }

  /** Knocks a pedestrian over if the player's vehicle is touching them. */
  private hitBy(p: Ped, v: Vehicle, speed: number): boolean {
    const [hw, hl] = VEHICLE_SIZE[v.type];
    const fx = Math.sin(v.heading), fy = -Math.cos(v.heading);
    const dx = p.x - v.x, dy = p.y - v.y;
    if (Math.abs(dx) > hl + 1 || Math.abs(dy) > hl + 1) return false;
    const lf = dx * fx + dy * fy, lr = dx * -fy + dy * fx;
    if (Math.abs(lf) > hl + RADIUS || Math.abs(lr) > hw + RADIUS) return false;
    // Thrown along the car's motion and off to the side it was hit on.
    const side = Math.sign(lr) || 1;
    const sp = Math.min(Math.abs(speed), 14);
    p.state = State.Down;
    p.timer = 1.6 + Math.random() * 0.8;
    p.vx = fx * Math.sign(speed) * sp * 0.6 + -fy * side * (2 + sp * 0.25);
    p.vy = fy * Math.sign(speed) * sp * 0.6 + fx * side * (2 + sp * 0.25);
    return true;
  }

  private step(p: Ped, dt: number, player: PlayerState): void {
    let mx = 0, my = 0, speed = 0;
    if (p.state === State.Down) {
      // Slide to a stop, lie there a moment, get up and run.
      mx = p.vx * dt;
      my = p.vy * dt;
      const sp = Math.hypot(p.vx, p.vy);
      const slow = Math.max(0, sp - 7 * dt) / (sp || 1);
      p.vx *= slow;
      p.vy *= slow;
      p.timer -= dt;
      p.down = Math.min(1, p.down + dt * 5);
      if (p.timer <= 0) {
        p.state = State.Walk;
        this.flee(p, player.x, player.y, 8);
      }
      speed = 0;
    } else {
      p.down = Math.max(0, p.down - dt * 2.5);
      let dx: number, dy: number;
      if (p.state === State.Flee) {
        // Keep running away from the player.
        const ax = p.x - player.x, ay = p.y - player.y, ad = Math.hypot(ax, ay) || 1;
        p.vx += ((ax / ad) - p.vx) * Math.min(1, dt * 2);
        p.vy += ((ay / ad) - p.vy) * Math.min(1, dt * 2);
        dx = p.vx;
        dy = p.vy;
        speed = p.down > 0.3 ? 0 : RUN_SPEED;
        p.timer -= dt;
        if (p.timer <= 0) {
          const near = this.nearestLeg(p.x, p.y);
          if (near) Object.assign(p, near);
          p.state = State.Walk;
          p.waitFor = null;
          p.via = null;
        }
      } else {
        // Walk toward a point moving along the street (round the corner first, if turning).
        if (p.via && Math.hypot(p.via.x - p.x, p.via.y - p.y) < 1.2) p.via = null;
        this.graph.point(p.leg, p.t, p.offset, tmp);
        const gx = p.via?.x ?? tmp[0], gy = p.via?.y ?? tmp[1];
        dx = gx - p.x;
        dy = gy - p.y;
        const gap = Math.hypot(dx, dy);
        // At the kerb of a signalled crossroads: wait for the traffic across the way to get red.
        if (p.waitFor && !p.via) {
          p.waited += dt;
          if (p.waited > 70 || p.waitFor.every((leg) => this.signals!.walkFor(leg))) p.waitFor = null;
        }
        const waiting = p.waitFor !== null && !p.via;
        if (gap < 1.5 && !waiting && !p.via) {
          p.t += p.pace * dt * 1.3;
          if (p.t >= this.span(p.leg)[1]) this.chooseNext(p);
        }
        // Getting nowhere (a wall, a crowd): turn back.
        p.stuck = gap > p.lastGap - 0.02 * dt && gap > 1.5 && !waiting ? p.stuck + dt : 0;
        p.lastGap = gap;
        if (p.stuck > 3) {
          this.turnRound(p);
          p.stuck = 0;
          p.lastGap = Infinity;
        }
        speed = waiting ? 0 : p.pace;
        // Step around the player on foot, and around vehicles in the way.
        const dl = Math.hypot(dx, dy) || 1;
        const ux = dx / dl, uy = dy / dl;
        let sx = 0, sy = 0;
        const avoid = (ox: number, oy: number, range: number) => {
          const rx = ox - p.x, ry = oy - p.y, d = Math.hypot(rx, ry);
          if (d > range || d < 1e-3 || (rx * ux + ry * uy) / d < -0.2) return;
          // Sidestep perpendicular to the way they're going, away from the obstacle
          // ((uy, -ux) is to their right; an obstacle on the right sends them left).
          const side = rx * uy - ry * ux > 0 ? -1 : 1;
          const push = 2 * (1 - d / range);
          sx += uy * side * push;
          sy += -ux * side * push;
        };
        if (!player.vehicle && Math.abs(player.z - p.z) < LEVEL_GAP) avoid(player.x, player.y, 2.8);
        this.traffic.forEachNear(p.x, p.y, 7, (vx, vy, heading, hw, hl, vs) => {
          // Nearest point of the vehicle's footprint.
          const fx = Math.sin(heading), fy = -Math.cos(heading);
          const lx = p.x - vx, ly = p.y - vy;
          const along = lx * fx + ly * fy, across = lx * fy - ly * fx;
          const lf = Math.max(-hl, Math.min(hl, along)), lr = Math.max(-hw, Math.min(hw, lx * -fy + ly * fx));
          avoid(vx + fx * lf - fy * lr, vy + fy * lf + fx * lr, 1.6);
          // In front of a moving vehicle: step further aside, whichever way they're walking.
          if (vs > 0.5 && along > hl && along < hl + 5 && Math.abs(across) < hw + 0.9) {
            const side = across >= 0 ? 1 : -1;
            sx += fy * side * 1.4;
            sy += -fx * side * 1.4;
          }
        }, p.z);
        dx = ux + sx;
        dy = uy + sy;
      }
      const dl = Math.hypot(dx, dy);
      if (dl > 1e-3) {
        mx = (dx / dl) * speed * dt;
        my = (dy / dl) * speed * dt;
        const want = Math.atan2(dx, -dy);
        let dh = want - p.heading;
        dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        p.heading += dh * Math.min(1, dt * 8);
      }
    }
    const pos = this.pos;
    pos.x = p.x + mx;
    pos.y = p.y + my;
    this.walls.resolveCircle(pos, RADIUS, p.z);
    this.fleet.resolveCircle(pos, RADIUS, player.vehicle ?? undefined, p.z);
    this.traffic.resolveCircle(pos, RADIUS, false, p.z);
    if (!player.vehicle && Math.abs(player.z - p.z) < LEVEL_GAP) {
      // The player shoulders people aside.
      const ox = pos.x - player.x, oy = pos.y - player.y, od = Math.hypot(ox, oy);
      if (od < RADIUS + 0.35 && od > 1e-4) {
        pos.x += (ox / od) * (RADIUS + 0.35 - od);
        pos.y += (oy / od) * (RADIUS + 0.35 - od);
      }
    }
    if (!this.terrain.isOpenWater(pos.x, pos.y)) {
      p.speed = dt > 0 ? Math.hypot(pos.x - p.x, pos.y - p.y) / dt : 0;
      p.x = pos.x;
      p.y = pos.y;
    } else {
      p.speed = 0;
    }
    // Walk cycle, or tumbling over.
    p.phase += dt * (3 + p.speed * 2.2);
    walkPose(p.pose, p.phase, Math.min(1, p.speed / 1.2), Math.min(1, Math.max(0, (p.speed - 1.8) / 2)));
    p.pose.down = p.down;
    if (p.down > 0) {
      p.pose.armL = p.pose.armR = -2.4 * p.down;
      p.pose.legL = 0.3 * p.down;
      p.pose.legR = -0.2 * p.down;
    }
  }

  /** Keeps people from walking through each other. */
  private separate(): void {
    const peds = this.peds;
    for (let i = 0; i < peds.length; i++) {
      const a = peds[i];
      for (let j = i + 1; j < peds.length; j++) {
        const b = peds[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        if (Math.abs(dx) > 0.7 || Math.abs(dy) > 0.7) continue;
        const d = Math.hypot(dx, dy);
        if (d >= 0.65 || d < 1e-4) continue;
        const push = (0.65 - d) / 2 / d;
        if (!this.terrain.isOpenWater(a.x - dx * push, a.y - dy * push)) {
          a.x -= dx * push;
          a.y -= dy * push;
        }
        if (!this.terrain.isOpenWater(b.x + dx * push, b.y + dy * push)) {
          b.x += dx * push;
          b.y += dy * push;
        }
      }
    }
  }
}
