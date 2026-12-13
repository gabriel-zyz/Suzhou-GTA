import * as T from 'three';
import { CHARACTERS } from '../people/characters';
import { BODY } from '../people/body';
import {
  LONERS,
  DRIVING_CAB,
  type FigureBatch,
  type Look,
  type Pose,
  randomLook,
  uploadSkinRows,
  figureRoomMaterials,
  FigureDaylight,
} from '../people/figures';
import { StationGait, FootShadows, flightAt } from './footing';
import { passageFor, height, layouts, walkable, otherFace, ISLAND, MID, RAMP, SHORT_HALF, LONG_HALF } from './path';
import {
  boarding,
  exitsOf,
  galleryTrip,
  GATES,
  inbound,
  outbound,
  sample,
  SPOT,
  timing,
  type Face,
  type Point,
} from './flows';
import type { Service } from './network';
import { PlanRoutes, galleryLoop, inboundOn as planIn, outboundOn as planOut } from './planFlows';
import { SIDE_GAP, acrossTracks } from './island';
import type { Flight } from './footing';
import type { Deck, Plan } from './stationPlan';

/** A planned station as the occupied face sees it (B255). */
export interface Ground {
  plan: Plan;
  routes: PlanRoutes;
  deck: Deck;
  /** Side platforms: face B lies across the tracks, not across the island. */
  side: boolean;
  flight(x: number, z: number, y: number): Flight | undefined;
  /** Floor height nearest `y` in the occupied frame. */
  height(x: number, z: number, y: number): number;
  walkable(x: number, z: number, y: number): boolean;
  /** S to the occupied frame, with height and heading. */
  toO(x: number, z: number, y: number, heading: number): { x: number; z: number; y: number; heading: number };
}
import type { MetroModel } from './model';

const P = Math.PI;
const { clamp, smoothstep } = T.MathUtils;
export interface Walker {
  x: number;
  z: number;
  heading: number;
  pace: number;
  look: Look;
  floor?: number;
  outside?: boolean;
  landing?: boolean;
  upper?: boolean;
  faceB?: boolean;
  /** Lean over the ankles towards +x, standing in a train that speeds up or brakes (rad, B259). */
  lean?: number;
  /** Sitting down on a car bench: 0 standing .. 1 seated (B259). */
  sit?: number;
}
// Where the 24 seated passengers sit, from the train's middle: along the car
// and which bench (B259: the player sits only where nobody does).
export const SITTERS = Array.from({ length: 24 }, (_, i) => {
  const j = Math.floor(i / 2);
  return { x: (Math.floor(j / 2) - 3) * 5 + (j % 2 ? 3.34 : 1.63), side: i % 2 === 0 ? 1 : -1 };
});
/** The nearest free bench place within reach of (x, z), x from the train's
 * middle. Six places to each 3.07 m bench; one within 0.45 m of a sitter is
 * theirs (B259). */
export function freeSeat(x: number, z: number) {
  let best: { x: number; side: number } | undefined,
    near = 1.15;
  for (let seg = -4; seg < 4; seg++)
    for (const p of [-1.25, -0.75, -0.25, 0.25, 0.75, 1.25])
      for (const side of [-1, 1]) {
        const at = seg * 5 + 2.5 + p;
        if (Math.abs(at) > 17.2 || SITTERS.some((o) => o.side === side && Math.abs(o.x - at) < 0.45)) continue;
        const d = Math.hypot(at - x, side * 0.6 - z);
        if (d < near) [near, best] = [d, { x: at, side }];
      }
  return best;
}
// The player sitting down on a bench (B259): from standing to the sitters' pose.
const SIT: Pose = {
  ...DRIVING_CAB,
  armL: -0.15,
  elbowL: -0.82,
  armR: -0.17,
  elbowR: -0.71,
  head: 0.07,
  tilt: -0.065,
  legL: -1.58,
  legR: -1.59,
  kneeL: 1.53,
  kneeR: 1.65,
};
const STAND: Pose = { ...SIT, legL: 0, legR: 0, kneeL: 0, kneeR: 0, armL: 0, armR: 0, elbowL: -0.12, elbowR: -0.12, tilt: 0, head: 0 };
const SIT_KEYS = ['legL', 'legR', 'kneeL', 'kneeR', 'armL', 'armR', 'elbowL', 'elbowR', 'tilt', 'head'] as const;
function commuter(rng: () => number, i: number): Look {
  let look = randomLook(rng);
  for (let j = 0; j < 40; j++) {
    const c = CHARACTERS[look.type];
    if (!LONERS.has(c.id) && !c.gait && !c.dog && !c.hat && !c.hold && c.scale > 0.89) break;
    look = randomLook(rng);
  }
  return { ...look, indoor: true, phone: i >= 32 && i < 56 && i % 3 !== 0 };
}
function turnTo(old: number, next: number, k: number) {
  return old + clamp(Math.atan2(Math.sin(next - old), Math.cos(next - old)), -k, k);
}

// One-way trips along the station's passenger flow (flows.ts, B254): off a
// train, up the escalator, through the gates and out of an exit; or in from
// an exit, down the fixed stair, waiting beside a door and boarding the next
// train. People appear only at a train door or an exit stair and leave the
// same way. Slots are actor indices free of other roles.
const SLOTS = [
  ...Array(22).keys(),
  ...Array.from({ length: 21 }, (_, i) => 59 + i),
  ...Array.from({ length: 12 }, (_, i) => 132 + i),
];
interface Trip {
  slot: number;
  kind: 'out' | 'in' | 'wait' | 'board';
  route: (Point & { y?: number })[];
  times: number[];
  start: number;
  face: Face;
  spot: number;
  door: number;
  v: number;
  order: number;
}
class Flow {
  trips: Trip[] = [];
  key = '';
  ground?: Ground;
  private nextIn = 0;
  private phases: string[] = ['', ''];
  private seed = 1;
  private rnd() {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }
  private pick<T>(a: T[]) {
    return a[Math.floor(this.rnd() * a.length) % a.length];
  }
  private free() {
    return SLOTS.find((slot) => !this.trips.some((t) => t.slot === slot));
  }
  private door(line: number) {
    const reach = (line === 1 ? SHORT_HALF : LONG_HALF) - 5;
    const n = Math.floor(reach / 5);
    return 5 * (Math.floor(this.rnd() * (2 * n + 1)) - n);
  }
  private trip(
    kind: Trip['kind'],
    route: Point[],
    start: number,
    face: Face,
    door: number,
    spot: number,
    v: number,
    slot: number,
  ) {
    this.trips.push({
      slot,
      kind,
      route,
      times: timing(route),
      start,
      face,
      door,
      spot,
      v,
      order: this.rnd(),
    });
  }
  private addIn(station: string, reverse: boolean, line: number, start: number) {
    const slot = this.free();
    const exits = exitsOf(station);
    if (slot === undefined || !exits.length) return;
    const face = (this.rnd() < 0.5 ? 0 : 1) as Face,
      door = this.door(line),
      spot = door + (this.rnd() < 0.5 ? -1.12 : 1.12),
      v = 1.05 + this.rnd() * 0.3;
    const g = this.ground;
    const route = g
      ? planIn(g.routes, g.deck, this.pick(g.plan.doors.filter((d) => !d.lift)), Math.floor(this.rnd() * 3), face, spot, v)
      : inbound(station, reverse, this.pick(exits), this.pick(GATES), face, spot, v);
    if (!route) return;
    this.trip('in', route, start, face, door, spot, v, slot);
  }
  private addOut(station: string, reverse: boolean, face: Face, door: number, start: number) {
    const slot = this.free();
    const exits = exitsOf(station);
    if (slot === undefined || !exits.length) return;
    const v = 1.1 + this.rnd() * 0.32;
    const g = this.ground;
    const route = g
      ? planOut(g.routes, g.deck, face, door, this.pick(g.plan.doors.filter((d) => !d.lift)), Math.floor(this.rnd() * 3), v)
      : outbound(station, reverse, face, door, this.pick(exits), this.pick(GATES), v);
    if (!route) return;
    this.trip('out', route, start, face, door, door, v, slot);
  }
  private wait(face: Face, line: number, slot: number) {
    const door = this.door(line),
      spot = door + (this.rnd() < 0.5 ? -1.12 : 1.12);
    this.trip('wait', [{ x: spot, z: SPOT[face], hall: false, speed: 0 }], 0, face, door, spot, 1.1, slot);
  }
  /** Advance every trip; `faces` are the services of face A and face B with their dwell clocks. */
  update(
    station: string,
    reverse: boolean,
    t: number,
    faces: ({ s: Service; dwell: number } | undefined)[],
    released: (slot: number) => void,
  ) {
    const line = (faces[0] ?? faces[1])!.s.line.id;
    const key = station + reverse + line;
    if (key !== this.key) {
      this.key = key;
      for (const trip of this.trips) released(trip.slot);
      this.trips = [];
      this.seed = 7 + ([...station].reduce((n, c) => n * 31 + c.charCodeAt(0), 0) % 100000);
      // A station already in use: people waiting, others half way along a trip.
      for (const face of [0, 1] as Face[])
        for (let i = 0; i < 4; i++) {
          const slot = this.free();
          if (slot !== undefined) this.wait(face, line, slot);
        }
      for (let i = 0; i < 9; i++) {
        this.addOut(station, reverse, (i % 2) as Face, this.door(line), 0);
        const trip = this.trips.at(-1);
        if (trip) trip.start = t - this.rnd() * trip.times.at(-1)! * 0.9;
      }
      for (let i = 0; i < 7; i++) {
        this.addIn(station, reverse, line, 0);
        const trip = this.trips.at(-1);
        if (trip) trip.start = t - this.rnd() * trip.times.at(-1)! * 0.9;
      }
      this.nextIn = t + 2;
      this.phases = faces.map((f) => f?.s.phase ?? '');
    }
    if (t >= this.nextIn) {
      this.addIn(station, reverse, line, t);
      this.nextIn = t + 3.5 + this.rnd() * 4;
    }
    faces.forEach((f, face) => {
      if (!f) return;
      // Doors open: a few step off at doors along the train.
      if (f.s.phase === 'dwell' && this.phases[face] !== 'dwell') {
        const n = 2 + Math.floor(this.rnd() * 3);
        for (let i = 0; i < n; i++) this.addOut(station, reverse, face as Face, this.door(line), t + i * 0.6);
      }
      this.phases[face] = f.s.phase;
    });
    this.trips = this.trips.filter((trip) => {
      const age = t - trip.start;
      if (trip.kind === 'wait') {
        const f = faces[trip.face];
        if (f && f.s.phase === 'dwell' && f.dwell > 1.6 + trip.order * 2.2) {
          trip.kind = 'board';
          trip.route = boarding(trip.face, trip.spot, trip.door, trip.v);
          trip.times = timing(trip.route);
          trip.start = t;
        }
        return true;
      }
      if (age < trip.times.at(-1)!) return true;
      if (trip.kind === 'in') {
        trip.kind = 'wait';
        trip.route = [trip.route.at(-1)!];
        trip.times = [0];
        return true;
      }
      released(trip.slot);
      return false;
    });
  }
}

/** Floor height along a route whose points carry one. */
function routeHeight(route: Trip['route'], times: number[], s: number) {
  if (route[0].y === undefined) return;
  let i = 1;
  while (i < route.length - 1 && times[i] < s) i++;
  const u = Math.min(1, Math.max(0, (s - times[i - 1]) / Math.max(1e-6, times[i] - times[i - 1])));
  return route[i - 1].y! + (route[i].y! - route[i - 1].y!) * u;
}
export class Passengers {
  private occupants;
  private feet = new T.Matrix4();
  private tip = new T.Matrix4();
  readonly hero = new StationGait(0);
  readonly daylight = new FigureDaylight();
  private shadows: FootShadows;
  private suit;
  private previous = 0;
  private lastDirection = false;
  private lastFace = false;
  private lastStation = '';
  /** Where this frame drew each passenger (x, z, heading, pace, place, hold; the occupied frame): for the smoke test's overlap check. */
  readonly drawn: number[] = [];
  private seated: Pose = { ...DRIVING_CAB, armL: -0.15, elbowL: -0.82 };
  private heroSit: Pose = { ...STAND };
  constructor(
    private model: MetroModel,
    private figures: FigureBatch,
    rng: () => number = Math.random,
  ) {
    this.occupants = Array.from({ length: 144 }, (_, i) => ({
      look: commuter(rng, i),
      gait: new StationGait(i * 2.34),
      heading: 0,
      sideX: 0,
      sideZ: 0,
      hold: 0,
      stall: false,
      active: false,
    }));
    this.shadows = new FootShadows(model.scene);
    this.suit = figureRoomMaterials(figures.group, this.daylight);
  }
  private flow = new Flow();
  draw(
    renderer: T.WebGLRenderer,
    s: Service,
    reverse: boolean,
    t: number,
    exchange: number,
    hero: Walker,
    far?: Service,
    ground?: Ground,
  ) {
    const f = this.figures,
      m = this.model,
      branches = layouts[s.station];
    const dt = Math.max(0, t - this.previous);
    this.previous = t;
    if (f.group.parent !== m.scene) m.scene.add(f.group);
    this.drawn.length = 0;
    this.suit(true);
    f.begin(m.camera.position, t);
    this.shadows.begin();
    const faceB = !!hero.faceB;
    const changed = reverse !== this.lastDirection || this.lastStation !== s.station || faceB !== this.lastFace;
    this.lastFace = faceB;
    this.lastDirection = reverse;
    this.lastStation = s.station;
    const travel = m.platform.position.x,
      train = m.activeTrain.position.x;
    const person = (
      i: number,
      x: number,
      z: number,
      a: number,
      pace = 0,
      place: 'hall' | 'platform' | 'car' | 'door' = 'hall',
      level?: number,
    ) => {
      // With the track level hidden, so is everyone on the platforms.
      const below = ground ? (level ?? 0) < 5 : z < ISLAND;
      if (hero.landing && i >= 0 && (below || (x - hero.x) ** 2 + (z - hero.z) ** 2 > 30 * 30)) return;
      const actor = this.occupants[i];
      const look = actor?.look ?? hero.look;
      const scale = look.scale * CHARACTERS[look.type].scale;
      const offsetX = i >= 0 && (place === 'platform' || place === 'hall') ? travel : 0;
      const localX = x - offsetX;
      const isNear = Math.abs(hero.x - x) < 2.5 && Math.abs(hero.z - z) < 2.5;
      const zone = place === 'hall' || (place === 'platform' && z > 22);
      const upstairs = i === -1 ? !!hero.upper : zone;
      if (actor) {
        // A passer-by sidesteps the player in their own lane, rather than disappearing
        // as soon as they approach the camera. Reject offsets through a wall or gate.
        const reset = changed || !actor.active || dt > 0.2;
        actor.active = true;
        actor.heading = reset ? a : turnTo(actor.heading, a, dt * 4.85);
        a = actor.heading;
        let dx = 0,
          dz = 0;
        if (isNear) {
          const dist = Math.hypot(x - hero.x, z - hero.z);
          const push = 1 - smoothstep(dist, 0.24, 1.44);
          if (place === 'car') {
            dz = (hero.z > z ? -1 : 1) * push * 0.69;
            dz = clamp(z + dz, -0.42, 0.42) - z;
          } else if (place === 'door') {
            dx = (hero.x > x ? -1 : 1) * push * 0.37;
          } else if (pace > 0.02) {
            const sn = Math.sin(a),
              cs = Math.cos(a);
            const offset = (x - hero.x) * cs - (z - hero.z) * sn;
            const sign = Math.abs(offset) < 0.09 ? (i % 2 ? 1 : -1) : Math.sign(offset);
            const shift = push * sign * Math.max(0, 0.85 - Math.abs(offset));
            dx = cs * shift;
            dz = -sn * shift;
          } else {
            dx = ((x - hero.x) / (dist || 1)) * push * 0.78;
            dz = ((z - hero.z) / (dist || 1)) * push * 0.78;
          }
        }
        const free = (ox: number, oz: number) =>
          place === 'car' ||
          place === 'door' ||
          (ground
            ? ground.walkable(localX + ox, z + oz, level ?? 0)
            : walkable(localX + ox, z + oz, branches, reverse, false, false, false, upstairs, faceB));
        // A wall or gate on the chosen side: step round the other way, or half as far on a
        // narrow flight (B256).
        if (dx || dz)
          for (const [kx, kz] of [
            [dx, dz],
            [-dx, -dz],
            [dx / 2, dz / 2],
            [-dx / 2, -dz / 2],
          ] as const)
            if (free(kx, kz)) {
              [dx, dz] = [kx, kz];
              break;
            }
        const ease = reset ? 1 : 1 - Math.exp(-dt * 10);
        actor.sideX += (dx - actor.sideX) * ease;
        actor.sideZ += (dz - actor.sideZ) * ease;
        if (free(actor.sideX, actor.sideZ)) {
          x += actor.sideX;
          z += actor.sideZ;
        }
        // Still walking into the player with no room either side: wait behind them, then catch up
        // at a brisk walk rather than jumping back onto the schedule.
        const fx = Math.sin(a),
          fz = Math.cos(a);
        // `hold` sets them back along their own way: the way they came, so a car door on the platform too.
        const ahead = (hero.x - x) * fx + (hero.z - z) * fz;
        const across = Math.abs((hero.x - x) * fz - (hero.z - z) * fx);
        const walking = pace > 0.02 && place !== 'car' && across < 0.5;
        if (reset)
          // Appearing at a car door or stair head right in front of the player: start out held back there.
          actor.hold = walking && ahead > 0 && ahead < 0.62 ? 0.62 - ahead : 0;
        else if (walking && ahead + actor.hold > 0 && ahead + actor.hold < 0.62) {
          // Held back 3 m, they wait: the trip's own clock stops until the player
          // moves (B256), however long they stand. 3 m keeps one following the
          // player behind the camera (2.6 m back), not standing in its view.
          actor.stall = actor.hold >= 3;
          actor.hold = Math.min(3, actor.hold + pace * dt);
        } else actor.hold = Math.max(0, actor.hold - 0.45 * dt);
        // Back along their own way, where they have just walked: no wall check, which on a
        // flight failed and let them walk into the player (B256).
        if (actor.hold > 0) {
          x -= fx * actor.hold;
          z -= fz * actor.hold;
        }
      }
      const y =
        i === -1 && hero.floor !== undefined
          ? hero.floor
          : ground
            ? ground.height(x - offsetX, z, level ?? 0)
            : zone
              ? height(x - offsetX, z, branches, reverse, 12, true, faceB)
              : 0;
      const flight = ground
        ? ground.flight(x - offsetX, z, y)
        : zone
          ? flightAt(x - offsetX, z, branches, reverse, t, faceB)
          : undefined;
      const pose = (actor?.gait ?? this.hero).sample(dt, t + (i + 1) * 1.77, pace, a, scale, y, flight);
      if (actor) pose.head += 0.08 * Math.sin(t * 0.77 + i * 1.13);
      if (i >= 0) this.drawn.push(x, z, a, pace, ['hall', 'platform', 'car', 'door'].indexOf(place), actor?.hold ?? 0);
      const feet = this.feet.makeRotationY(a);
      // Standing aboard, the player sways over the ankles as the train pulls away and brakes (B259).
      if (i === -1 && hero.lean) feet.premultiply(this.tip.makeRotationZ(-hero.lean));
      f.add(feet.setPosition(x, y, z), look, pose, y, 1, this.shadows.at(x, y, z, flight));
    };
    if (hero.sit !== undefined && s.aboard) {
      const k = smoothstep(hero.sit, 0.35, 1),
        look = hero.look,
        pose = this.heroSit;
      for (const key of SIT_KEYS) pose[key] = STAND[key] + (SIT[key] - STAND[key]) * k;
      const y = (0.517 - BODY.hipY * look.scale * CHARACTERS[look.type].scale) * k;
      f.add(
        this.feet.makeRotationY(hero.heading).setPosition(hero.x, y, hero.z),
        look,
        pose,
        undefined,
        1,
        this.shadows.at(hero.x, 0, hero.z),
      );
    } else if (!hero.outside) {
      const c = faceB ? otherFace(hero.x, hero.z) : hero;
      const stair = c.x > RAMP - 0.4 && c.x < 0.92 && Math.abs(c.z - MID) < 1.5;
      person(
        -1,
        hero.x,
        hero.z,
        hero.heading,
        hero.pace,
        s.aboard ? 'car' : hero.upper || stair || hero.z > ISLAND ? 'hall' : 'platform',
      );
    }
    const sign = reverse ? -1 : 1;
    // In the middle of a trip the whole platform and its occupants are out of sight.
    if (Math.abs(travel) < 94) {
      // Face A of the canonical frame is the occupied face unless the hero
      // crossed the island. Its dwell clock is held while the hero boards.
      this.flow.ground = ground;
      const mine = { s, dwell: s.phase === 'dwell' ? exchange : 0 },
        other = far && { s: far, dwell: far.phase === 'dwell' ? far.time : 0 };
      this.flow.update(s.station, reverse, t, faceB ? [other, mine] : [mine, other], (slot) => {
        this.occupants[slot].active = false;
      });
      for (const trip of this.flow.trips) {
        let x: number, z: number, a: number, pace: number, inHall: boolean, level: number | undefined;
        if (trip.kind === 'wait') {
          const across = ground?.side && trip.face;
          x = trip.spot;
          z = across ? -SIDE_GAP - SPOT[0] : SPOT[trip.face];
          a = Math.atan2(trip.door - trip.spot, (across ? -SIDE_GAP : trip.face ? ISLAND : 0) - z);
          pace = 0;
          inHall = false;
        } else {
          const at = sample(trip.route, trip.times, t - trip.start);
          if (t < trip.start) continue;
          ({ x, z } = at);
          a = at.heading;
          pace = at.pace;
          inHall = at.hall;
          level = routeHeight(trip.route, trip.times, t - trip.start);
        }
        if (faceB) {
          ({ x, z } = ground?.side ? acrossTracks(x, z) : otherFace(x, z));
          a += P;
        }
        person(trip.slot, travel + x, z, a, pace, inHall ? 'hall' : 'platform', level);
        const held = this.occupants[trip.slot];
        if (held.stall) trip.start += dt;
        held.stall = false;
      }
      // Gallery walkers come down one street stair and leave up another
      // (B254): never turning back at a wall. Along-distance and actor
      // identity carry over when the far end becomes the active station.
      const gallery = !ground && passageFor(s.station);
      if (ground?.plan.gallery)
        for (let j = 0; j < 16; j++) {
          const v = 1.02 + (j % 4) * 0.09;
          const at = galleryLoop(ground.plan, j, v, t);
          if (!at) continue;
          const o = ground.toO(at.x, at.z, at.y, at.heading);
          if (Math.abs(o.x - hero.x) > 64 || Math.abs(o.z - hero.z) > 64) continue;
          person(80 + j, travel + o.x, o.z, o.heading, at.pace, 'hall', o.y);
        }
      if (gallery && !faceB) {
        const base = gallery.north === s.station ? 14 : -14 - gallery.length;
        const doors = gallery.branches;
        for (let j = 0; j < 16; j++) {
          const v = 1.02 + (j % 4) * 0.09;
          const route = galleryTrip(doors, j, v, t);
          if (!route) continue;
          const x = travel + sign * (base + route.along);
          if (Math.abs(x - hero.x) > 64) continue;
          person(80 + j, x, 32 + sign * route.w, route.heading + (reverse ? P : 0), route.pace);
        }
      }
      if (s.station === '苏州火车站' && !faceB) {
        // Line 2 cannot be boarded: its riders wait on the two red platforms.
        for (let j = 0; j < 9; j++) person(80 + j, travel + (j - 4) * 5.3 + 1.2, j % 2 ? 48.58 : 52.67, j % 2 ? 0 : P, 0);
      }
    }
    // Sitters keep their seat and clothing as the train passes between stations.
    if (!hero.landing && Math.abs(train) < 108) {
      for (let i = 0; i < 24; i++) {
        const k = SITTERS[i].side;
        const x = train + SITTERS[i].x;
        const look = this.occupants[32 + i].look,
          pose = this.seated;
        const gentle = Math.sin(t * 0.65 + i * 1.18);
        pose.head = (look.phone ? 0.39 : 0.07) + 0.058 * gentle;
        pose.armR = look.phone ? -0.45 : -0.17;
        pose.elbowR = look.phone ? -1.75 + 0.064 * gentle : -0.71;
        pose.tilt = (look.phone ? 0.125 : -0.065) + 0.019 * gentle;
        pose.legL = -1.58 + 0.025 * Math.cos(i);
        pose.legR = -1.59 - 0.025 * Math.cos(i);
        pose.kneeL = 1.53 + (i % 4) * 0.052;
        pose.kneeR = 1.65 - (i % 5) * 0.036;
        const y = 0.517 - BODY.hipY * look.scale * CHARACTERS[look.type].scale;
        f.add(
          this.feet.makeRotationY(k > 0 ? P : 0).setPosition(x, y, k * 1.09),
          look,
          pose,
          undefined,
          1,
          this.shadows.at(x, 0, k * 1.09),
        );
      }
      for (let i = 0; i < 6; i++) {
        const x = train + [-16.7, -11.4, -6.55, 6.72, 11.4, 16.28][i];
        person(22 + i, x, i % 2 ? 0.28 : -0.32, i % 2 ? P - 0.36 : 0.12, 0, 'car');
      }
    }
    const flow = s.phase === 'arrive' || s.phase === 'open' ? 0 : s.phase === 'dwell' ? exchange : 5;
    for (const k of [-1, 1]) {
      const leaving = smoothstep(flow, 0, 1.88);
      const joining = s.next ? smoothstep(flow, 1.9, 3.91) : 0;
      const moving = (v: number) => (v > 0 && v < 1 ? 1.46 : 0);
      person(29 + k, 10 * k + (leaving === 1 ? travel : train), 0.28 + 3.58 * leaving, 0, moving(leaving), 'door');
      person(
        57 + k,
        10 * k + (joining === 1 ? train : travel) + k * (1 - smoothstep(flow, 1.4, 2.37)) * 0.97,
        2.97 - 3.14 * joining,
        P,
        moving(joining),
        'door',
      );
    }
    f.end();
    this.shadows.end();
    uploadSkinRows(renderer);
  }
  street() {
    this.suit(false);
  }
}
