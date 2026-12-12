// A city station seen from the occupied platform face (ISSUES B255). The
// walker keeps the coordinates of that face (O), as the train, the island and
// the cameras do. The island and its stair core are answered as before; the
// hall, the exit corridors, the deeper platforms' second flights and the
// gallery come from the station plan in its frame S, converted on the way.
import { ISLAND, MID, RAMP, SIDE_WALL, acrossTracks, otherFace } from './island';
import { beltSpeed, height as islandHeight, walkable as islandWalkable } from './path';
import {
  CORE_TOP,
  HALL_Y,
  arrival,
  cores,
  beltLane,
  deep,
  doorLocalS,
  faceB as turnFace,
  floorAt,
  inside,
  fromS,
  galleryAt,
  project,
  toS,
  walkablePlan,
  type Deck,
  type Door,
  type Plan,
  type Pose,
} from './stationPlan';
import type { Flight } from './footing';

const P = Math.PI;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** The island's stair core, in face A coordinates. */
const inCoreA = (x: number, z: number) => x >= RAMP - 0.35 && x < 0.92 && Math.abs(z - MID) < 1.5;
/** Cabin of a street lift: its last metres before the threshold. */
export const CABIN = 4;

export interface Portal {
  x: number;
  z: number;
  dx: number;
  dz: number;
}
export class StationFrame {
  deck: Deck;
  faceB = false;
  readonly plan: Plan;
  constructor(plan: Plan) {
    this.plan = plan;
    this.deck = plan.decks[0];
  }
  /** Pose of the occupied face in S. */
  get pose(): Pose {
    return this.faceB ? turnFace(this.deck.pose, this.deck.side) : this.deck.pose;
  }
  /** Face B of an island, whose geometry is face A's seen from across the
   * axis. Each side platform is a face A of its own. */
  get mirrored() {
    return this.faceB && !this.deck.side;
  }
  /** Map azimuth of O: constant while in this station, whatever the walker does. */
  get frameAngle() {
    return wrap(this.plan.frame + this.pose.a);
  }
  s(x: number, z: number) {
    return toS(this.pose, x, z);
  }
  o(x: number, z: number) {
    return fromS(this.pose, x, z);
  }
  /** A direction of S in O. */
  dirO(dx: number, dz: number) {
    return fromS({ ...this.pose, x: 0, z: 0 }, dx, dz);
  }
  inCore(x: number, z: number) {
    const c = this.mirrored ? otherFace(x, z) : { x, z };
    return inCoreA(c.x, c.z);
  }
  /** Island or plan: a walker is on the island below the hall until the
   * upper half of a core flight, and stays up until the lower half. */
  level(x: number, z: number, upper: boolean) {
    if (!this.inCore(x, z)) return upper;
    const c = this.mirrored ? otherFace(x, z) : { x, z };
    return c.x - RAMP > 6;
  }
  floor(x: number, z: number, y: number, upper: boolean) {
    if (!upper || this.inCore(x, z)) return islandHeight(x, z, [], false, 12, false, this.mirrored);
    const p = this.s(x, z),
      f = floorAt(this.plan, p.x, p.z, y + this.pose.y, 0);
    return f ? f.y - this.pose.y : y;
  }
  walkable(x: number, z: number, y: number, upper: boolean, aboard: boolean, open: boolean, reach: number) {
    if (!upper || this.inCore(x, z)) {
      if (upper && !this.inCore(x, z)) return false;
      // The back wall of a side platform, just past its stair core.
      if (this.deck.side && z > SIDE_WALL - 0.42) return false;
      return islandWalkable(x, z, [], false, false, aboard, open, false, this.mirrored, reach);
    }
    if (aboard) return false;
    const p = this.s(x, z);
    return walkablePlan(this.plan, p.x, p.z, y + this.pose.y);
  }
  /** Room for the lens: walkable floor at or below the walker within 3 m,
   * so it can hang back over the flight just climbed. */
  lensRoom(x: number, z: number, y: number, upper: boolean) {
    if (!upper || this.inCore(x, z)) return this.walkable(x, z, y, upper, false, false, 60);
    const p = this.s(x, z);
    for (const dy of [0, -1.2, -2.4]) if (walkablePlan(this.plan, p.x, p.z, y + this.pose.y + dy)) return true;
    return false;
  }
  /** The street door whose corridor the walker is in, with its threshold in O. */
  door(x: number, z: number, y: number, upper: boolean): { door: Door; portal: Portal } | undefined {
    if (!upper) return;
    const p = this.s(x, z);
    const f = floorAt(this.plan, p.x, p.z, y + this.pose.y, 0);
    // A lift shaft at any height of its cabin.
    const door = f?.strip?.door ?? this.plan.strips.find((s) => s.kind === 'lift' && inside(s, p.x, p.z))?.door;
    if (!door) return;
    return { door, portal: this.portal(door) };
  }
  portal(door: Door): Portal {
    const t = this.o(door.x, door.z),
      v = this.dirO(door.dx, door.dz);
    return { x: t.x, z: t.z, dx: v.x, dz: v.z };
  }
  /** The flight under the walker: a street flight, a deep platform's second
   * flight, or the island core (answered by footing's own rule). */
  flight(x: number, z: number, y: number, upper: boolean, clock: number, pitch: number): Flight | undefined {
    if (!upper || this.inCore(x, z)) return;
    const p = this.s(x, z);
    const f = floorAt(this.plan, p.x, p.z, y + this.pose.y, 0);
    const s = f?.strip;
    if (!s || s.kind !== 'flight') return;
    const { t, L } = project(s, p.x, p.z);
    const v = this.dirO((s.bx - s.ax) / L, (s.bz - s.az) / L);
    const lane = beltLane(s, p.x, p.z);
    const rate = lane && lane.gap > 0 ? lane.dir * beltSpeed : 0;
    return {
      dx: v.x,
      dz: v.z,
      distance: t * (12 / L),
      base: s.ya - this.pose.y,
      offset: rate ? (((clock * rate) % pitch) + pitch) % pitch : 0,
      belt: !!rate,
    };
  }
  /** Velocity of the escalator under the walker, in O. */
  belt(x: number, z: number, y: number, upper: boolean) {
    if (!upper || this.inCore(x, z)) return;
    const p = this.s(x, z);
    const s = floorAt(this.plan, p.x, p.z, y + this.pose.y, 0)?.strip;
    const lane = s && beltLane(s, p.x, p.z);
    if (!s || !lane || lane.gap <= 0) return;
    const L = Math.hypot(s.bx - s.ax, s.bz - s.az);
    return this.dirO(((s.bx - s.ax) / L) * lane.dir * beltSpeed, ((s.bz - s.az) / L) * lane.dir * beltSpeed);
  }
  /** Another platform's stair is nearer in the hall than the occupied one's:
   * the walker now belongs to that line's face A, or to the other side
   * platform of the same line (B255). */
  deckChange(x: number, z: number, y: number, upper: boolean): { deck: Deck; faceB: boolean } | undefined {
    if (!upper || Math.abs(y + this.pose.y - HALL_Y) > 0.5) return;
    const p = this.s(x, z);
    const gap = (d: Deck, pose: Pose) => {
      const a = toS(pose, deep(d) ? CORE_TOP : RAMP, MID),
        b = toS(pose, arrival(d), MID);
      const { t, q, L } = project({ ax: a.x, az: a.z, bx: b.x, bz: b.z }, p.x, p.z);
      return Math.hypot(Math.max(0, -t, t - L), q);
    };
    const mine = gap(this.deck, this.deck.side ? this.pose : this.deck.pose);
    let best: { deck: Deck; faceB: boolean } | undefined,
      near = mine - 3;
    for (const d of this.plan.decks)
      cores(d).forEach((pose, i) => {
        const faceB = i === 1;
        if (d === this.deck && (!d.side || faceB === this.faceB)) return;
        const g = gap(d, pose);
        if (g < Math.min(near, 9)) {
          best = { deck: d, faceB };
          near = g;
        }
      });
    return best;
  }
  /** Rebase onto `deck` face A of `plan` (this one or the neighbour across a
   * gallery): position, heading turn and height shift in the new O. */
  rebase(x: number, z: number, deck: Deck, next: StationFrame = this, faceB = false) {
    let p = this.s(x, z),
      a = this.pose.a,
      y = this.pose.y;
    if (next !== this) {
      const g = this.plan.gallery!,
        h = next.plan.gallery!;
      const l = fromS(g.pose, p.x, p.z);
      p = toS(h.pose, l.x, l.z);
      a += h.pose.a - g.pose.a;
    }
    next.deck = deck;
    next.faceB = faceB;
    const o = next.o(p.x, p.z);
    return { x: o.x, z: o.z, turn: wrap(a - next.pose.a), dy: y - next.pose.y };
  }
  /** Past the middle of the gallery towards the other station. */
  galleryEnd(x: number, z: number, upper: boolean) {
    if (!upper) return;
    const p = this.s(x, z),
      g = galleryAt(this.plan, p.x, p.z);
    if (!g || !this.plan.gallery) return;
    const half = this.plan.gallery.length / 2;
    return this.plan.gallery.north ? g.along > half + 1 : g.along < half - 1;
  }
  /** Along the gallery from its north end, when in it. */
  galleryAlong(x: number, z: number) {
    const p = this.s(x, z);
    return galleryAt(this.plan, p.x, p.z);
  }
  /** Where the hall lies over the tracks, away from the occupied stair:
   * the track level can be hidden there. */
  overTracks(x: number, z: number, y: number) {
    if (y < 5.5) return false;
    const c = this.mirrored ? otherFace(x, z) : { x, z };
    const away = (c: { x: number; z: number }) =>
      Math.hypot(Math.max(0, RAMP - 2 - c.x, c.x - 4), Math.max(0, Math.abs(c.z - MID) - 3)) > 7;
    // Either side platform's stair looks down on the tracks.
    return away(c) && (!this.deck.side || away(acrossTracks(c.x, c.z)));
  }
  doorLocal(d: Door, x: number, z: number) {
    const p = this.s(x, z);
    return doorLocalS(d, p.x, p.z);
  }
}
export const islandBelt = (x: number, z: number, faceB: boolean) => {
  const c = faceB ? otherFace(x, z) : { x, z };
  return MID - c.z > 0.52 && MID - c.z < 1.08 && c.x >= RAMP - 0.09 && c.x < RAMP + 12.17 ? (faceB ? -1 : 1) * beltSpeed : 0;
};
export { ISLAND, P };
