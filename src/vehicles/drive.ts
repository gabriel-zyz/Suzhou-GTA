import * as THREE from 'three';
import type { Input } from '../player/input';
import type { WallCollider } from '../world/collision';
import { STEP, type Terrain } from '../world/terrain';
import { MASS, clearKick, contact, damage, groundPose, inertiaOf, loadFeelOf, newKick, rackOf, sizeOf, spotsOf, type Driven, type Fleet, type Kick, type Mover, type Vehicle } from './fleet';
import { BIKE, VehicleType, isCycle, wheelSpots } from './models';
import { swayStep } from './suspension';
import { feel, newRattle, rattleStep } from './rattle';
import { steering } from './steering';
import { CARS, carLayout, carTops, handlingOf, isElectric } from './cars';
import { cycleKind } from './cycles';
import { BUS } from './bus';
import { Tumble } from './tumble';
import { burst, shatter } from './wreck';
import { HEADLAMPS } from '../world/night';
import { FOOT_LEAN, newFooting, type Footing } from '../people/figures';

interface Handling {
  maxSpeed: number; // m/s
  accel: number;
  brake: number;
  maxReverse: number;
  /** Front-wheel angle at walking pace; shrinks with speed. */
  maxSteer: number;
  steerFalloff: number; // m/s at which steering halves
  wheelbase: number;
  /** Collision circles along the body: offsets from the centre (m) and radius. */
  circles: number[];
  radius: number;
  /** Camera target height and default distance while driving. */
  cameraHeight: number;
  cameraDistance: number;
  /** Coasting: rolling resistance (m/s²) and air drag (per m/s, squared). */
  roll?: number;
  drag?: number;
  /** How quickly the tyres take out a sideways slide (1/s); the handbrake leaves the back wheels much less. */
  grip?: number;
  /**
   * The most the tyres can turn it (m/s² sideways, ISSUES V13): steering harder than that at speed,
   * the nose turns no quicker and the rest is a slide.
   */
  corner: number;
  /** Mass (a car = 1) and the half extents of the body, for knocks. */
  mass: number;
  hw: number;
  hl: number;
}

/** How quickly the pedals come up (1/s): power and braking ease off over a moment. */
const PEDAL = 6;
/** And go down: quicker, so a car moves off within 100 ms of the key (ISSUES P51); a motor's twist grip or pedal quicker still, its pull there at once. */
const PEDAL_DOWN = 16, PEDAL_DOWN_ELECTRIC = 30;
const GRAVITY = 9.81;
/** Bounce and scrape off walls and posts: a crumpling body keeps little of the speed it hits with. */
const WALL_BOUNCE = 0.15;
const WALL_SCRAPE = 0.35;
/**
 * Knocks that change a bike's or e-bike's speed by this much (m/s) in a moment throw its rider off
 * (ISSUES P25), going at least THROW_SPEED. What stops the bike along its way counts in full (that is
 * what pitches a rider over the bars); a knock across it, as brushing a wall, only THROW_SIDE of it: the
 * bike is shoved aside and the rider rides on (user 11-30: riders were thrown off far too easily, a
 * 10° brush of a wall at 25 km/h did it).
 */
const THROW_KNOCK = 4;
const THROW_SIDE = 0.5;
const THROW_SPEED = 4.5;
/**
 * Tipping up (ISSUES V15): knocked sideways by another vehicle by more than TIP_KNOCK (m/s), or
 * sliding sideways faster than TRIP_SLIP into a kerb at least TRIP_KERB (m) high, the tyres catch
 * and it starts to go over about them at TRIP_ROLL rad/s for each m/s it was going sideways (its
 * centre of mass half a metre up: for a car about 8 m/s goes right over, slower it rocks back).
 */
const TIP_KNOCK = 6;
const TRIP_SLIP = 5;
const TRIP_KERB = 0.12;
const TRIP_ROLL = 0.32;
/**
 * A bike or scooter has no reverse (ISSUES P30): held at a stop, S has the rider shuffle it back
 * with the left foot, a push at a time. One push takes SCOOT s: the foot comes down by SCOOT_PLANT
 * of the way through, pushes it back (up to SCOOT_SPEED m/s, at SCOOT_PUSH m/s²) until SCOOT_LIFT,
 * then lifts and swings forward again while it rolls to a stop (SCOOT_STOP m/s²): about a quarter
 * of a metre a push.
 */
const SCOOT = 0.85, SCOOT_PLANT = 0.15, SCOOT_LIFT = 0.6, SCOOT_SPEED = 0.62, SCOOT_PUSH = 3, SCOOT_STOP = 2.2;
/** Slower than this (m/s) and not pedalling, the rider puts a foot down; and the bike leans onto it (rad). */
const FOOT_DOWN_SPEED = 0.45;
/** The cranks at a stop: the right pedal up and forward, ready to push off on (see pedalPose). */
const READY_CRANK = BIKE.ready;
/**
 * Pedalling (ISSUES V37): the push comes as each pedal goes down, strongest with a crank level and
 * forward, little at the top and bottom: the pull swings PULSE either side of its mean twice a turn.
 * Up out of the saddle (Shift, while there's breath) it pulls STAND_PULL times as hard and tops out
 * STAND_TOP times higher, and the bike rocks under the rider, STAND_ROCK rad each way a stroke
 * (SEAT_ROCK sat down).
 */
const PULSE = 0.5, STAND_PULL = 1.7, STAND_TOP = 1.18, STAND_ROCK = 0.07, SEAT_ROCK = 0.012;
/** A bunny hop (Space on a bike): up at HOP m/s, about a third of a metre; once down, again after HOP_GAP s. */
const HOP = 2.6, HOP_GAP = 0.45;
/**
 * Two wheels lean into a turn as far as balances it (tan lean = sideways pull / g), up to MAX_LEAN,
 * catching up at LEAN_RATE /s.
 */
const MAX_LEAN = 0.7, LEAN_RATE = 6;
/**
 * Braking hard on a scooter (ISSUES V37): the front brake pitches it forward about the front tyre;
 * past g × (front axle to the weight) / (its height) the back wheel comes up. The rider eases off
 * at ENDO_MAX rad. Weight forward of the back wheel by `ahead` of the wheelbase, `high` m up; k: the
 * radius it turns with about its weight.
 */
const ENDO_MAX = 0.32, ENDO_K = 0.35;
/**
 * Rocking an overturned car back (ISSUES P45): A / D held throws the weight in it that way, a push
 * every ROCK_GAP s, each turning it ROCK rad/s more about the edge it lies on. From its side one or
 * two pushes get it over onto its wheels; off its roof, onto its side first. Nearly upright (its
 * top within ROCK_UP of straight up) it is left to fall back on its wheels.
 */
const ROCK = 1, ROCK_GAP = 0.25, ROCK_UP = 0.5;
/**
 * Stuck (ISSUES P45): both pedals tried, each for STUCK_TRY s, and it has gone no further than
 * STUCK_MOVE m: it is worked free over FREE_TIME s to the nearest place within FREE_REACH m where it
 * stands clear (FREE_MARGIN m off everything), and the player drives on.
 */
const STUCK_TRY = 1.2, STUCK_MOVE = 0.5, FREE_TIME = 0.8, FREE_REACH = 6, FREE_MARGIN = 0.15;
/** Turns it may be worked round by to stand clear, least first (wedged across a lane: a quarter turn). */
const TURNS = [0, 0.25, -0.25, 0.5, -0.5, 0.9, -0.9, Math.PI / 2, -Math.PI / 2];

export const HANDLING: Record<VehicleType, Handling> = {
  [VehicleType.Car]: {
    maxSpeed: 24, accel: 7, brake: 14, maxReverse: 7, maxSteer: 0.6, steerFalloff: 10, wheelbase: 2.7,
    circles: [-1.45, 0, 1.45], radius: 0.9, cameraHeight: 1.4, cameraDistance: 7.5, corner: 15, mass: MASS[VehicleType.Car], hw: 0.92, hl: 2.25,
  },
  [VehicleType.Ebike]: {
    maxSpeed: 12.5, accel: 6, brake: 10, maxReverse: 2.5, maxSteer: 0.7, steerFalloff: 9, wheelbase: 1.2,
    circles: [-0.5, 0.5], radius: 0.38, cameraHeight: 1.5, cameraDistance: 5, corner: 9.5, mass: MASS[VehicleType.Ebike], hw: 0.25, hl: 0.85,
  },
  [VehicleType.Bus]: {
    maxSpeed: 17, accel: 3.2, brake: 9, maxReverse: 4, maxSteer: 0.55, steerFalloff: 8, wheelbase: BUS.axles[0] - BUS.axles[1],
    circles: [-4.25, -1.42, 1.42, 4.25], radius: 1.17, cameraHeight: 2.7, cameraDistance: 13.5, corner: 6, mass: MASS[VehicleType.Bus], hw: BUS.hw, hl: BUS.hl,
  },
  // A shared bike under leg power: slow to get going, about 23 km/h flat out, and it freewheels a
  // long way. Backwards it's only pushed, at a shuffle.
  [VehicleType.Bike]: {
    maxSpeed: 6.5, accel: 1.7, brake: 4.5, maxReverse: 0.8, maxSteer: 0.75, steerFalloff: 6, wheelbase: 1.07,
    circles: [-0.45, 0.45], radius: 0.3, cameraHeight: 1.5, cameraDistance: 4.6, roll: 0.15, drag: 0.006, corner: 7, mass: MASS[VehicleType.Bike], hw: 0.3, hl: 0.9,
  },
};

const MAX_STEP = 0.3;

/** Moving or breakable things the player's vehicle can hit besides walls and parked vehicles (AI traffic, railings, posts), at height z. */
export interface Collidable {
  resolveCircle(pos: { x: number; y: number }, radius: number, z: number): void;
  /**
   * Hits what the circle (part of a body of `type` and `mass`, moving at (vx, vy)) touches: shoves
   * traffic, knocks over riders, railings and posts. The impulse back on the striker goes into `kick`.
   */
  strike?(pos: { x: number; y: number }, radius: number, z: number, vx: number, vy: number, type: VehicleType, mass: number, kick: Kick): void;
  /** It moves when hit (traffic): `strike` already traded momentum, so pushing clear of it costs no more speed. */
  soft?: boolean;
}

/** The trunks and posts along the streets (world/posts.ts), as the player's vehicle meets them. */
export interface Posts {
  /** Each standing post's circle near a point, in the way at height z, and the impulse that snaps it. */
  near(x: number, y: number, r: number, z: number, fn: (it: number, cx: number, cy: number, cr: number, strength: number) => void): void;
  /** Snaps one off, sent the way (vx, vy) the vehicle was going. */
  snap(it: number, vx: number, vy: number): void;
}

/** Ground that can be driven over but drags and shakes the body: the hedges of the planted belts. */
export interface Rough {
  contains(x: number, y: number): boolean;
  /** Called each frame (dt s long) the vehicle ploughs through at (x, y), ground height z, moving at (vx, vy). */
  trample?(x: number, y: number, z: number, vx: number, vy: number, dt: number): void;
}

/** What the pedals and the wheel are doing: the player's keys, or nobody's (Driver.loose). */
interface Controls {
  throttle: boolean;
  reverse: boolean;
  handbrake: boolean;
  steer: number;
}

const nobody: Controls = { throttle: false, reverse: false, handbrake: false, steer: 0 };

/** Its own random stream (a misfiring engine), so the regression checks' Math.random is left alone. */
let driveSeed = 0x51ed27;
const driveRandom = (): number => ((driveSeed = (Math.imul(driveSeed, 1664525) + 1013904223) >>> 0) / 4294967296);

/**
 * Shuffling a bike or scooter back (ISSUES P30), one push of the left foot at a time: down, push,
 * then up and forward again while it rolls to a stop. Where the planted foot is goes into a Footing
 * (figures.ts), for the pose.
 */
export class Shuffle {
  /** How far through a push (0..1; -1 not shuffling), and how far along the foot was when it lifted. */
  private phase = -1;
  private liftedAt = 0;

  stop(): void {
    this.phase = -1;
  }

  /** One step of `dt` s going at `speed` (m/s along the bike, negative back): the speed after it. */
  step(dt: number, speed: number, f: Footing): number {
    // From a stop the foot is down already: straight into the push.
    if (this.phase < 0) {
      this.phase = SCOOT_PLANT;
      f.along = 0;
    }
    this.phase += dt / SCOOT;
    if (this.phase >= 1) {
      this.phase -= 1;
      f.along = 0;
    }
    const p = this.phase;
    if (p < SCOOT_PLANT) {
      // Coming down where it'll push from.
      f.lift = 1 - p / SCOOT_PLANT;
      f.along = 0;
      return Math.min(0, speed + SCOOT_STOP * dt);
    }
    if (p < SCOOT_LIFT) {
      // Pushing: the foot stays on the ground while the bike goes back past it.
      f.lift = 0;
      speed = Math.max(-SCOOT_SPEED, speed - SCOOT_PUSH * dt);
      f.along += -speed * dt;
      this.liftedAt = f.along;
      return speed;
    }
    // Up off the ground and forward again for the next push, the brakes on.
    const k = (p - SCOOT_LIFT) / (1 - SCOOT_LIFT);
    f.lift = Math.min(1, k * 3);
    f.along = this.liftedAt * (1 - THREE.MathUtils.smoothstep(k, 0.15, 0.9));
    return Math.min(0, speed + SCOOT_STOP * dt);
  }
}

/**
 * A rider's footing over `dt` s (ISSUES P30): the left foot going down when `stopped` (and up again
 * when not), the bike leaning onto it, the head turning back while `scooting`.
 */
export function footwork(f: Footing, dt: number, stopped: boolean, scooting: boolean): void {
  f.down = THREE.MathUtils.clamp(f.down + (stopped ? dt / 0.35 : -dt / 0.25), 0, 1);
  if (!scooting) {
    f.lift *= Math.exp(-dt * 10);
    f.along *= Math.exp(-dt * 8);
  }
  f.look += ((scooting ? 1 : 0) - f.look) * Math.min(1, dt * 3.5);
  f.roll += (FOOT_LEAN * THREE.MathUtils.smoothstep(f.down, 0, 1) - f.roll) * Math.min(1, dt * 8);
}

/**
 * The vehicle the player is in (and, once they have got out, rolling on until it stops): an arcade
 * bicycle model on a rigid body (ISSUES V12 V13). The tyres turn it as the wheel says, up to what
 * they can grip; whatever they can't becomes a slide. What it hits pushes back on it as an impulse
 * where they touch: it slows, glances off, and turns about that point (a pole clipped with a
 * corner spins it round). Over a crest at speed it leaves the ground and comes down on its springs.
 * Hard knocks dent the body and wear it out: smoke, then a tired engine.
 */
export class Driver implements Driven {
  /** Speed along the heading (m/s, negative reversing), and sideways, right of it, while sliding. */
  speed = 0;
  slip = 0;
  /** Turning from knocks (rad/s, + to the left), on top of what the wheel does; the tyres take it out. */
  spin = 0;
  private steer = 0;
  /** How far the accelerator and the brake (or reverse) are down (0..1). */
  private gas = 0;
  private back = 0;
  lean = 0;
  /** Crank angle of a pedalled bike (rad, see pedalPose). */
  crank = 0;
  /** On a bike or scooter (ISSUES P30): the left foot down at a stop, and shuffling it back (figures.ts pedalPose, ridePose). */
  readonly footing: Footing = newFooting();
  private readonly shuffle = new Shuffle();
  /** Asked to stop (getting off at a crawl): the brakes on, whatever the keys, until it stands. */
  halt = false;
  /**
   * The town's edge ahead (main.ts boundaryBrake, ISSUES V45 甲批收尾): how hard the brakes go on (m/s², 0 none), and
   * which way it lies, 1 ahead or -1 behind. The pedal that way does nothing and the vehicle slows to a stop short of
   * it, its own brakes at most, as a driver would; the other pedal still works, to turn round or back off.
   */
  fence = 0;
  fenceDir: 1 | -1 = 1;
  /** A duty vehicle's beacons going (E). */
  sirens = false;
  /** How hard the body is being shaken (0..1), driving through hedges. */
  private shake = 0;
  readonly handling: Handling;
  private readonly circle = { x: 0, y: 0 };
  private readonly c4 = [0, 0, 0, 0];
  private readonly inertia: number;
  private readonly kickAcc = newKick();
  /** Turning from the wheel this step (rad/s), for the speed of a point on the body. */
  private yawRate = 0;
  /** Off the ground: height of the body's base, how fast it is rising, and its nose-up pitch. */
  air = false;
  private y = 0;
  private climb = 0;
  private pitch = 0;
  /** The road's rise along the way it faces (rad, nose up +), last step. */
  private slope = 0;
  /**
   * The hardest knock this frame (change of speed, m/s), how hard it last came down (m/s), and,
   * on a bike or e-bike, the velocity it was going at when a knock threw the rider off (main.ts).
   */
  knock = 0;
  landed = 0;
  thrown: { vx: number; vy: number } | null = null;
  /** Speed lost to knocks lately (m/s, fading over a quarter second), and the speed it had just before. */
  private jar = 0;
  private fastest = 0;
  /** Rolling over (tumble.ts), and the roll a knock or a kerb has just set going (rad/s, + over to its right). */
  private tumble: Tumble | null = null;
  private tip = 0;
  /** Knocks from other vehicles can roll it over (set while they're being traded). */
  private tripping = false;
  /** Rocking it back onto its wheels (the tumble is the player's own doing), and the wait till the next push. */
  rocking = false;
  private rockWait = 0;
  /** Trying to get it unstuck: where it was when the trying began, seconds on each pedal since. */
  private stuckAt = { x: 0, y: 0 };
  private triedOn = 0;
  private triedBack = 0;
  /** How the two-wheeler is ridden (cycles.ts Ride), null for anything else. */
  private readonly ride: 'sit' | 'pedal' | 'kick' | 'board' | null = null;
  /** Breath enough to stand on the pedals (main.ts, from the player's). */
  fresh = true;
  /** Up out of the saddle (0..1): pedalling standing, or crouched for a hop. */
  rise = 0;
  /** Back wheel up off a hard stop (rad, and rad/s); and the wait till the next hop. */
  endo = 0;
  private endoV = 0;
  private hopWait = 0;
  /** Being worked free (ISSUES P45): from where to where, how far through. */
  private freeing: { x0: number; y0: number; h0: number; x1: number; y1: number; h1: number; t: number } | null = null;
  /** Set the frame it starts to be worked free (main.ts says so). */
  freed = false;
  /** Nobody at the wheel: 'brake' (got out at a crawl: the handbrake on) or 'coast' (jumped out while it ran on). */
  loose: 'brake' | 'coast' | null = null;
  /** Seconds it has stood still with nobody at the wheel. */
  still = 0;
  /**
   * How it drives beyond the handling numbers (ISSUES V21): how readily the back steps out (0..1),
   * how high its weight sits (m: tipping over), electric (all its pull from a standstill).
   */
  private readonly drift: number = 0.3;
  private readonly com: number = 0.5;
  private readonly electric: boolean = false;
  /** A worn engine missing (s left of a cut-out), and the wait to the next. */
  private misfire = 0;
  private nextMisfire = 1;
  /** How hard the tyres are scrubbing this frame (0..1): skid marks and tyre smoke (main.ts). */
  skid = 0;

  constructor(
    readonly vehicle: Vehicle,
    private readonly walls: WallCollider,
    private readonly fleet: Fleet,
    private readonly terrain: Terrain,
    private readonly others: Collidable[] = [],
    private readonly rough: Rough | null = null,
    /** The trunks and posts along the street (world/posts.ts): snapped off, or stood against like walls. */
    private readonly posts: Posts | null = null,
  ) {
    const h = HANDLING[vehicle.type];
    if (vehicle.type === VehicleType.Car) {
      // A car's wheelbase and bulk by its model, and how it drives by its kind (ISSUES V21): its pull,
      // top speed, brakes, grip, weight; the drifters' tyres let go sooner sideways.
      const l = carLayout(vehicle.model), off = l.hl - l.hw, def = CARS[vehicle.model], H = handlingOf(vehicle.model);
      const n = Math.max(3, Math.ceil((2 * off) / 1.5) + 1);
      this.handling = {
        ...h, wheelbase: l.axles[0] - l.axles[l.axles.length - 1], circles: Array.from({ length: n }, (_, i) => -off + (2 * off * i) / (n - 1)), radius: l.hw, hw: l.hw, hl: l.hl,
        maxSpeed: H.top, accel: H.accel, brake: H.brake, corner: H.corner, mass: H.mass, maxReverse: H.reverse, grip: 10 * (1 - 0.45 * (H.drift - 0.3)),
        cameraDistance: Math.max(h.cameraDistance, 1.6 * l.hl + 0.8), cameraHeight: h.cameraHeight + Math.max(0, (def?.h ?? 1.45) - 1.6) * 0.8,
      };
      this.drift = H.drift;
      this.com = H.com;
      this.electric = isElectric(vehicle.model);
      // The slow ones (three-wheelers, runabouts, the sightseeing cart): their own top speed and
      // pull, and the camera as far back as their size wants; they grip and weigh less.
      if (def?.top) Object.assign(this.handling, { maxSpeed: def.top, accel: def.accel ?? h.accel, maxReverse: 3, cameraDistance: Math.max(5.5, 1.7 * l.hl + 1.3), cameraHeight: def.trike ? 1.5 : h.cameraHeight + Math.max(0, def.h - 1.6), corner: def.drive?.corner ?? 9, mass: def.drive?.mass ?? (def.trike ? 0.4 : 0.7) });
    } else if (isCycle(vehicle.type) && vehicle.variant) {
      // A kick scooter, a balance scooter, a town bicycle (cycles.ts): its own pull, top speed and weight; a balance scooter turns on the spot.
      const k = cycleKind(vehicle.type, vehicle.variant);
      this.ride = k.ride;
      this.handling = { ...h, maxSpeed: k.top, accel: k.accel, mass: k.mass, hw: k.hw, hl: k.hl, circles: [-k.hl * 0.5, k.hl * 0.5], radius: Math.max(0.22, k.hw), maxReverse: k.ride === 'board' ? 1.2 : h.maxReverse, corner: k.ride === 'board' ? 5 : h.corner };
      if (k.ride === 'board') Object.assign(this.handling, { maxSteer: 1.1, wheelbase: 0.35, steerFalloff: 3, cameraDistance: 4.2 });
      if (k.ride === 'kick') Object.assign(this.handling, { wheelbase: 0.88, cameraDistance: 4.4 });
    } else this.handling = h;
    if (!this.ride && isCycle(vehicle.type)) this.ride = vehicle.type === VehicleType.Bike ? 'pedal' : 'sit';
    this.inertia = inertiaOf(this.handling.mass, this.handling.hw, this.handling.hl);
    this.y = vehicle.z;
    vehicle.health ??= 1;
    vehicle.driven = this;
  }

  /** Seconds the throttle has been down, and the speed a moment ago (for the exhaust). */
  private lastSpeed = 0;
  /** How hard the car is speeding up (m/s², smoothed). */
  accel = 0;

  /** Map velocity (m/s). */
  get vx(): number {
    if (this.tumble) return this.tumble.v.x;
    return Math.sin(this.vehicle.heading) * this.speed - Math.cos(this.vehicle.heading) * this.slip;
  }

  get vy(): number {
    if (this.tumble) return -this.tumble.v.z;
    return -Math.cos(this.vehicle.heading) * this.speed - Math.sin(this.vehicle.heading) * this.slip;
  }

  /** Over on its side or roof: it can't be driven. */
  get overturned(): boolean {
    return !!this.vehicle.overturned;
  }

  /** Rolling over right now. */
  get rolling(): boolean {
    return !!this.tumble;
  }

  private body: Mover | null = null;

  /** The vehicle as a moving body that can run people down and that they're thrown against (crowd.ts, ragdoll.ts). */
  mover(player = false): Mover {
    const v = this.vehicle;
    const m = (this.body ??= {
      x: 0, y: 0, z: 0, heading: 0, hw: 0, hl: 0, vx: 0, vy: 0, spin: 0, mass: this.handling.mass, type: v.type, model: v.model,
      kick: (jx, jy, px, py) => this.kick(jx, jy, px, py, 1),
    });
    const [hw, hl] = sizeOf(v);
    m.x = v.x;
    m.y = v.y;
    m.z = v.z;
    m.heading = v.heading;
    m.hw = hw;
    m.hl = hl;
    m.vx = this.vx;
    m.vy = this.vy;
    m.spin = this.yawRate + this.spin;
    m.player = player;
    return m;
  }

  /** Done with: nobody drives it any more (it stays where it is, a parked vehicle again). */
  release(): void {
    if (this.vehicle.driven === this) this.vehicle.driven = undefined;
    this.vehicle.rattle = undefined;
  }

  /**
   * An impulse (jx, jy) on the body (map, mass × m/s) at map point (px, py), `h` m up: it changes
   * the velocity and the turning, and a hard one dents the body there and throws a rider off.
   */
  kick(jx: number, jy: number, px: number, py: number, h = 0.5): void {
    const v = this.vehicle, m = this.handling.mass;
    const dvx = jx / m, dvy = jy / m, dv = Math.hypot(dvx, dvy);
    if (dv < 1e-6) return;
    if (this.tumble) {
      // Rolling: it takes the knock as the box it is.
      this.tumble.v.x += dvx;
      this.tumble.v.z -= dvy;
      return;
    }
    const fx = Math.sin(v.heading), fy = -Math.cos(v.heading);
    this.speed += dvx * fx + dvy * fy;
    // Right of the heading is (fy, -fx) on the map.
    this.slip += dvx * fy - dvy * fx;
    this.spin += ((px - v.x) * jy - (py - v.y) * jx) / this.inertia;
    this.spin = THREE.MathUtils.clamp(this.spin, -6, 6);
    this.knock = Math.max(this.knock, dv);
    damage(v, px, py, h, dv);
    // Hit hard in the side by another vehicle: over it goes, away from the blow (right of the heading is (fy, -fx)).
    const lat = dvx * fy - dvy * fx;
    if (this.tripping && Math.abs(lat) > TIP_KNOCK) this.tip = lat * TRIP_ROLL;
  }

  /** The circle at (cx, cy) touching a fixed surface whose normal (out of it) is (nx, ny): bounces and scrapes off it. */
  private hitSurface(cx: number, cy: number, nx: number, ny: number, radius: number): void {
    this.hitAt(cx - nx * radius, cy - ny * radius, nx, ny);
  }

  /** The body touching something fixed at map point (px, py), its normal out of it (nx, ny): bounces and scrapes off it. */
  private hitAt(px: number, py: number, nx: number, ny: number): void {
    const v = this.vehicle, h = this.handling;
    const rx = px - v.x, ry = py - v.y;
    const w = this.yawRate + this.spin;
    const pvx = this.vx - w * ry, pvy = this.vy + w * rx;
    const vn = pvx * nx + pvy * ny;
    if (vn >= -0.05) return;
    const rn = rx * ny - ry * nx;
    const jn = (-(1 + WALL_BOUNCE) * vn) / (1 / h.mass + (rn * rn) / this.inertia);
    // Scraping along it: friction, no more than stops the sliding along.
    const tx = -ny, ty = nx, vt = pvx * tx + pvy * ty, rt = rx * ty - ry * tx;
    const jt = THREE.MathUtils.clamp(-vt / (1 / h.mass + (rt * rt) / this.inertia), -WALL_SCRAPE * jn, WALL_SCRAPE * jn);
    this.kick(nx * jn + tx * jt, ny * jn + ty * jt, v.x + rx, v.y + ry, 0.5);
  }

  update(dt: number, input: Input | null): void {
    const c = input ? this.controls(input) : this.loose === 'brake' ? { ...nobody, handbrake: true, reverse: this.speed > 0.3, throttle: this.speed < -0.3 } : nobody;
    const h = this.handling;
    const v = this.vehicle;
    this.knock = 0;
    this.landed = 0;
    this.freed = false;
    if (input && (v.overturned || (this.tumble && this.rocking))) this.rock(dt, input);
    if (this.tumble) {
      this.rollOn(dt);
      return;
    }
    if (this.freeing) {
      this.workFree(dt);
      return;
    }
    if (v.overturned) {
      // On its side or roof: nothing to drive; it lies there.
      this.speed = this.slip = this.spin = 0;
      this.still += dt;
      if (v.lamps) v.lamps.set(0, 0, 0, v.lamps.w);
      return;
    }
    // A worn-out engine pulls less and tops out lower (ISSUES V13), more so the worse it is, and
    // once badly knocked about it misfires: the power cuts out for a moment now and then (V21).
    const health = v.health ?? 1;
    let engine = 0.3 + 0.7 * THREE.MathUtils.smoothstep(health, 0.05, 0.55);
    if (health < 0.35 && v.type === VehicleType.Car) {
      this.nextMisfire -= dt;
      if (this.nextMisfire <= 0) {
        this.misfire = 0.12 + driveRandom() * 0.25;
        this.nextMisfire = 0.4 + driveRandom() * 2.5 * health;
      }
    }
    if (this.misfire > 0) { this.misfire -= dt; engine *= 0.12; }
    const grounded = !this.air;
    // Burst tyres (ISSUES V16): on the rims it grips and corners worse, drags, tops out lower, and
    // pulls to the side they're on.
    const tyres = v.wreck?.tyres ?? 0;
    let flats = 0, pull = 0;
    if (tyres) {
      const spots = wheelSpots(v.type, v.model);
      for (let i = 0; i < spots.length && i < 4; i++) if (tyres & (1 << i)) { flats++; pull += Math.sign(spots[i].x); }
    }
    const worn = 1 - 0.16 * flats;

    // Longitudinal: throttle, brake-then-reverse, rolling resistance and drag; the pedals go down
    // and come up over a moment rather than at once. Off the ground the wheels push on nothing.
    if (this.halt) c.throttle = c.reverse = false;
    if (this.fence > 0 && input) {
      if (this.fenceDir > 0) c.throttle = false;
      else c.reverse = false;
    }
    const cycle = isCycle(v.type);
    // On a bike: Space hops (it has no handbrake to pull); Shift stands up on the pedals while there's breath.
    const pedals = this.ride === 'pedal';
    if (pedals) {
      c.handbrake = false;
      this.hopWait -= dt;
      if (input?.consume('Space') && grounded && this.hopWait <= 0) this.hop();
      const standing = !!input?.isDown('ShiftLeft', 'ShiftRight') && c.throttle && this.fresh && grounded;
      this.rise += ((standing || this.air ? 1 : 0) - this.rise) * Math.min(1, dt * 5);
    }
    // A bike or scooter backs up only as the rider shuffles it (ISSUES P30).
    const scooting = cycle && c.reverse && this.speed < 0.3 && grounded && !this.halt;
    this.gas += ((c.throttle ? 1 : 0) - this.gas) * Math.min(1, dt * (c.throttle ? (this.electric || v.type === VehicleType.Ebike ? PEDAL_DOWN_ELECTRIC : PEDAL_DOWN) : PEDAL));
    this.back += ((c.reverse && !scooting ? 1 : 0) - this.back) * Math.min(1, dt * (c.reverse ? PEDAL_DOWN : PEDAL));
    if (grounded) {
      if (this.gas > 0.01) {
        // Petrol: the pull falls away steadily with speed; electric: nearly all of it until well up (V21).
        // Legs: a push a stroke, harder stood up (V37).
        const stood = pedals ? this.rise * (this.air ? 0 : 1) : 0;
        const top = h.maxSpeed * (0.6 + 0.4 * engine) * worn * (1 + (STAND_TOP - 1) * stood), f = Math.max(this.speed, 0) / top;
        const pull = (this.electric ? 1 - f ** 2.4 : 1 - f) * (pedals ? (1 + PULSE * Math.cos(2 * this.crank)) * (1 + (STAND_PULL - 1) * stood) : 1);
        this.speed += (this.speed < 0 ? h.brake : h.accel * engine * pull) * this.gas * dt;
      }
      if (this.back > 0.01) {
        this.speed -= (this.speed > 0.5 || cycle ? h.brake : h.accel * 0.6) * this.back * dt;
        this.speed = Math.max(this.speed, cycle ? 0 : -h.maxReverse);
      }
      if (scooting) this.speed = this.shuffle.step(dt, this.speed, this.footing);
      else {
        this.shuffle.stop();
        // Rolling back off a shuffle, or stopping on purpose: the brakes on.
        if (cycle && this.speed < 0 && !c.throttle) this.speed = Math.min(0, this.speed + SCOOT_STOP * dt);
        if (this.halt) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), h.brake * dt);
      }
      // Short of the town's edge: braking toward it, no harder than its brakes (ISSUES V45 甲批收尾).
      if (this.fence > 0 && this.speed * this.fenceDir > 0) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), Math.min(this.fence, h.brake) * dt);
      // (Not while a pedal is going down: the engine braking would eat the first moment of the push, ISSUES P51.)
      if (this.gas + this.back < 0.5 && !scooting && !c.throttle && !c.reverse) {
        // Off the pedals the engine holds it back; with nobody at the wheel it rolls on freely, out of gear.
        const free = this.loose === 'coast';
        const drag = ((free ? 0.35 : h.roll ?? 1.2) + (free ? 0.004 : h.drag ?? 0.02) * this.speed * this.speed) * (1 - this.gas - this.back) * dt;
        this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), drag);
      }
      if (c.handbrake) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 9 * dt);
      // Rims grinding on the road.
      if (flats) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), flats * 0.9 * dt);
      // Up a slope gravity holds it back, down one it runs on (a bridge's hump, a ramp).
      this.speed -= GRAVITY * Math.sin(this.slope) * dt;
    }

    // Steering: less lock at speed; the handbrake tightens the turn. The nose turns no quicker than
    // the tyres can carry the car round at this speed (h.corner), handbrake or not.
    // (How readily it answers the keys, the player's setting: quicker, and more lock kept at speed; ISSUES P59.)
    const quick = steering.value;
    const limit = h.maxSteer / (1 + Math.abs(this.speed) / (h.steerFalloff * quick));
    this.steer += (c.steer * limit - this.steer) * Math.min(1, dt * 8 * quick);
    let yawRate = grounded ? (this.speed / h.wheelbase) * Math.tan(this.steer) : 0;
    // The handbrake locks the back wheels: they slide, the nose comes round (the drifters more).
    const sliding = c.handbrake && Math.abs(this.speed) > 3;
    if (sliding) yawRate *= 1.6 + 0.6 * (this.drift - 0.3);
    // Power on in a bend: a car that drifts steps its tail out (V21).
    if (!sliding && grounded && this.drift > 0.4 && this.gas > 0.6 && Math.abs(this.steer) > 0.15 && this.speed > 6) yawRate *= 1 + (this.drift - 0.4) * 0.6 * this.gas;
    const most = ((sliding ? 1.6 : 1.25) * h.corner * worn) / Math.max(Math.abs(this.speed), 1);
    yawRate = THREE.MathUtils.clamp(yawRate, -most, most);
    if (pull && grounded) yawRate += pull * 0.008 * this.speed;
    this.yawRate = yawRate;
    // The body turns but keeps going the way it was: turned under it, the motion is part forward,
    // part sideways, and the tyres' grip takes the sideways part out (the handbrake much less: a
    // slide), no harder than they can. A knock's spin turns it the same way, and dies away as the
    // tyres bite (slowly in the air).
    const turn = (yawRate + this.spin) * dt, cs = Math.cos(turn), sn = Math.sin(turn);
    [this.speed, this.slip] = [this.speed * cs - this.slip * sn, this.slip * cs + this.speed * sn];
    v.heading += turn;
    this.spin *= Math.exp(-dt * (grounded ? 2.5 : 0.3));
    if (Math.abs(this.spin) < 0.01) this.spin = 0;
    if (grounded) {
      const grip = (h.grip ?? 10) * (sliding ? 0.18 + 0.12 * (0.3 - this.drift) : 1) * worn;
      const take = this.slip * (1 - Math.exp(-grip * dt)), most = h.corner * 1.2 * worn * dt;
      this.slip -= THREE.MathUtils.clamp(take, -most, most);
      // Sideways the tyres also scrub speed.
      this.slip -= Math.sign(this.slip) * Math.min(Math.abs(this.slip), 1.5 * dt);
      if (Math.abs(this.slip) < 0.01) this.slip = 0;
    }
    // Scrubbing: sliding sideways, locked up under the handbrake, or braking or pulling away flat out (V21).
    const hardBrake = grounded && this.back > 0.8 && this.speed > 8, launch = grounded && this.gas > 0.9 && this.speed < 5 && this.speed > 0.3 && h.accel > 7.5;
    this.skid = !grounded || isCycle(v.type) ? 0 : Math.min(1, Math.max(THREE.MathUtils.smoothstep(Math.abs(this.slip), 1.8, 5), sliding ? 0.8 : 0, hardBrake ? 0.6 : 0, launch ? 0.5 : 0));

    // Move in sub-steps, resolving walls and other vehicles at each; what is hit pushes back.
    const feet = this.air ? this.y : v.z;
    const vx0 = this.vx, vy0 = this.vy;
    const steps = Math.max(1, Math.ceil((Math.hypot(this.speed, this.slip) * dt) / MAX_STEP));
    const kick = this.kickAcc;
    for (let i = 0; i < steps; i++) {
      const fx = Math.sin(v.heading), fy = -Math.cos(v.heading);
      const x0 = v.x, y0 = v.y;
      v.x += (this.vx * dt) / steps;
      v.y += (this.vy * dt) / steps;
      let px = 0, py = 0;
      for (const off of h.circles) {
        const c = this.circle;
        c.x = v.x + fx * off;
        c.y = v.y + fy * off;
        const cx0 = c.x, cy0 = c.y;
        // Parked e-bikes go flying, parked cars are shoved along, traffic too, posts snap: what it
        // hits takes a share of its momentum, and gives the same back.
        const strike = (fn: (vx: number, vy: number) => void) => {
          const w = this.yawRate + this.spin;
          clearKick(kick, v.x, v.y);
          fn(this.vx - w * (c.y - v.y), this.vy + w * (c.x - v.x));
          if (kick.w > 0) this.kick(kick.jx, kick.jy, kick.px / kick.w, kick.py / kick.w, 0.55);
        };
        // Walls: it bounces and scrapes off them.
        this.walls.resolveCircle(c, h.radius, feet, true);
        const wx = c.x - cx0, wy = c.y - cy0, wall = Math.hypot(wx, wy);
        if (wall > 1e-3) this.hitSurface(c.x, c.y, wx / wall, wy / wall, h.radius);
        this.tripping = true;
        strike((vx, vy) => this.fleet.strike(c, h.radius, feet, vx, vy, v.type, v, kick, h.mass));
        for (const o of this.others) if (o.strike) strike((vx, vy) => o.strike!(c, h.radius, feet, vx, vy, v.type, h.mass, kick));
        this.tripping = false;
        for (const o of this.others) if (!o.soft) o.resolveCircle(c, h.radius, feet);
        // Then clear of the vehicles it just traded momentum with.
        this.fleet.resolveCircle(c, h.radius, v, feet);
        for (const o of this.others) if (o.soft) o.resolveCircle(c, h.radius, feet);
        if (Math.abs(c.x - cx0) > Math.abs(px)) px = c.x - cx0;
        if (Math.abs(c.y - cy0) > Math.abs(py)) py = c.y - cy0;
      }
      // (Each circle has been pushed clear on its own; the body moves by the biggest push.)
      if (Math.hypot(px, py) > 1e-3) {
        v.x += px;
        v.y += py;
      }
      // The trunks and posts against the body's own outline, corners and all (they're thin: a corner
      // would let one in): snapped off if hit hard enough, else stood against, bounced off and turned about.
      this.posts?.near(v.x, v.y, h.hl + 1, feet, (it, cx, cy, cr, strength) => {
        const c4 = this.c4, depth = contact(cx, cy, cr, v.x, v.y, v.heading, h.hw, h.hl, c4);
        if (!depth) return;
        const px2 = c4[0], py2 = c4[1], nx = c4[2], ny = c4[3];
        const w = this.yawRate + this.spin, rx = px2 - v.x, ry = py2 - v.y;
        const vn = (this.vx - w * ry) * nx + (this.vy + w * rx) * ny;
        if (vn < 0) {
          const rn = rx * ny - ry * nx;
          const need = (-(1 + WALL_BOUNCE) * vn) / (1 / h.mass + (rn * rn) / this.inertia);
          if (need > strength) {
            this.kick(nx * strength, ny * strength, px2, py2, 0.6);
            this.posts!.snap(it, this.vx, this.vy);
            return;
          }
        }
        v.x += nx * depth;
        v.y += ny * depth;
        this.hitAt(px2, py2, nx, ny);
      });
      // The bank walls should already stop us; never drive off into a canal, nor up a wall-high step.
      if (this.terrain.isOpenWater(v.x, v.y, v.z) || this.terrain.heightAt(v.x, v.y, feet) > feet + STEP) {
        v.x = x0;
        v.y = y0;
        this.speed = this.slip = 0;
        break;
      }
    }

    // Knocked hard off a bike or scooter (the speed it lost to what it hit, this frame): the rider
    // goes on without it, over the bars (main.ts).
    // (Summed over the last quarter second: one crash is often a few knocks.)
    {
      const fx = Math.sin(v.heading), fy = -Math.cos(v.heading), dvx = this.vx - vx0, dvy = this.vy - vy0;
      const along = dvx * fx + dvy * fy, across = dvx * fy - dvy * fx;
      this.jar = this.jar * Math.exp(-dt / 0.25) + Math.hypot(along, across * THROW_SIDE);
    }
    if (Math.hypot(vx0, vy0) > this.fastest) this.fastest = Math.hypot(vx0, vy0);
    this.fastest *= Math.exp(-dt / 0.3);
    if (isCycle(v.type) && !this.thrown && this.fastest > THROW_SPEED && this.jar > THROW_KNOCK) {
      const k = this.fastest / (Math.hypot(vx0, vy0) || 1);
      this.thrown = { vx: vx0 * k, vy: vy0 * k };
    }

    // Up and down: the body follows the road's rise along the way it goes; where the road falls
    // away quicker than it would drop, it flies, and comes down on its springs.
    const [ground, slope] = groundPose(this.terrain, v.x, v.y, v.heading, h.hl * 0.6, this.air ? this.y : v.z);
    this.slope = this.air ? 0 : slope;
    if (this.air) {
      this.climb -= GRAVITY * dt;
      this.y += this.climb * dt;
      this.pitch = Math.max(-0.5, this.pitch - 0.25 * dt);
      if (this.y <= ground) {
        const hit = Math.max(0, Math.sin(slope) * this.speed - this.climb);
        this.landed = hit;
        this.air = false;
        this.y = ground;
        this.climb = Math.sin(slope) * this.speed;
        if (v.sway) v.sway.liftV -= Math.min(hit, 8) * 0.35;
        // A hard landing jars the body like a knock, and bursts the front tyres.
        if (hit > 7) damage(v, v.x, v.y, 0.2, hit - 5);
        if (hit > 9 && v.type === VehicleType.Car) burst(v, 0);
        if (hit > 11 && v.type === VehicleType.Car) burst(v, 1);
      }
    } else {
      // Over a crest the road turns down under the wheels; turning down quicker than gravity can
      // pull the car down after it (a humped bridge taken fast), it takes off going up as it was.
      const rise = Math.sin(slope) * this.speed;
      const bend = dt > 0 ? (rise - this.climb) / dt : 0;
      if (this.climb > 1.2 && bend < -GRAVITY * 1.05 && !isCycle(v.type)) {
        this.air = true;
        this.y += this.climb * dt - 0.5 * GRAVITY * dt * dt;
        this.pitch = slope;
        this.climb -= GRAVITY * dt;
        if (this.y < ground) {
          this.air = false;
          this.y = ground;
        }
      } else {
        this.y = ground;
        this.climb = rise;
      }
    }

    // Through a hedge: the shrubs drag at the body, more the faster it goes, and shake it about.
    let rough = 0;
    if (this.rough && !this.air) {
      const fx = Math.sin(v.heading), fy = -Math.cos(v.heading);
      const ends = [h.circles[0], h.circles[h.circles.length - 1]];
      for (const off of ends) if (this.rough.contains(v.x + fx * off, v.y + fy * off)) rough += 1 / ends.length;
      if (rough > 0) {
        const drag = (2 + 0.22 * Math.abs(this.speed)) * rough * (v.type === VehicleType.Bus ? 0.4 : 1) * dt;
        this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), drag);
        if (Math.abs(this.speed) > 1) this.rough.trample?.(v.x, v.y, v.z, fx * this.speed, fy * this.speed, dt);
      }
    }
    this.shake += ((rough > 0 ? Math.min(1, Math.abs(this.speed) / 8) : 0) - this.shake) * Math.min(1, dt * 10);

    // Two wheels lean into turns as far as balances the turn (V37); a balance scooter stands up.
    // Pedalling, the bike rocks under the strokes, much more stood up.
    const lat = yawRate * Math.abs(this.speed);
    let targetLean = cycle && this.ride !== 'board' ? THREE.MathUtils.clamp(-Math.atan(lat / GRAVITY), -MAX_LEAN, MAX_LEAN) : 0;
    if (pedals && c.throttle && this.speed > 0.3 && grounded) targetLean += Math.sin(this.crank) * (SEAT_ROCK + (STAND_ROCK - SEAT_ROCK) * this.rise);
    this.lean += (targetLean - this.lean) * Math.min(1, dt * LEAN_RATE);
    if (cycle) this.stoppie(dt, grounded);
    const jolt = this.shake > 0.01 ? (Math.random() - 0.5) * this.shake : 0;
    // The lamps: running lights (headlamps after dark), the brake lamps braking or held at a stop,
    // the reversing lamps going backwards; out with nobody at the wheel, but for the brakes held on.
    if (v.lamps) {
      v.lamps.x = this.loose ? 0 : HEADLAMPS.value > 0.3 ? 1 : 0.5;
      const braking = (c.reverse && this.speed > 0.3) || (c.throttle && this.speed < -0.3) || c.handbrake || (Math.abs(this.speed) < 0.3 && !c.throttle && !c.reverse && !this.loose);
      v.lamps.y += ((braking ? 1 : 0) - v.lamps.y) * Math.min(1, dt * 12);
      v.lamps.z = (this.speed < -0.2 && !this.loose ? 4 : 0) + (this.sirens ? 8 : 0);
    }
    if (dt > 0) this.accel += ((this.speed - this.lastSpeed) / dt - this.accel) * Math.min(1, dt * 5);
    this.lastSpeed = this.speed;
    // The body on its springs, the wheels rolling and steered as the player steers.
    if (v.sway) swayStep(v.sway, v.type, dt, this.speed, v.heading, this.air ? this.y : ground, this.steer);
    // A bike or scooter shaken by what it rolls on, its box rocking on the rack (ISSUES V41); in the air, off it.
    if (this.ride) {
      const r = (v.rattle ??= newRattle(7)), k = cycleKind(v.type, v.variant ?? 0);
      feel(r, v.x, v.y, (x, y) => this.terrain.pavingAt(x, y), 0.3);
      rattleStep(r, dt, this.air ? 0 : this.speed, this.accel, this.lean + this.footing.roll, this.ride, k.wheels, loadFeelOf(v), rackOf(v)[0]);
    }
    if (cycle) this.footwork(dt, c, scooting);
    // Ridden, the kickstand is up (getting on flicks it up, main.ts stepBoarding; got straight on, it's kicked up now).
    // (An e-bike's centre stand swings up as it's rocked forward off it, ISSUES V33.)
    if (isCycle(v.type) && (v.stand ?? 0) < 1) v.stand = Math.min(1, (v.stand ?? 0) + dt * 4);
    v.roll = 0;
    this.fleet.sync(v, this.lean + jolt * 0.07 + this.footing.roll, Math.abs(jolt) * 0.08, this.air ? [this.y, this.pitch] : undefined);
    if (this.endo > 0) this.tipForward(this.endo);
    // The cranks follow the back wheel while pedalling (freewheeling, they stop); a pedicab's too.
    if (v.type === VehicleType.Bike || (v.type === VehicleType.Car && CARS[v.model]?.trike === 'pedicab')) {
      if (c.throttle && this.speed > 0) this.crank += (this.speed * dt / (2 * Math.PI * BIKE.wheel)) * BIKE.gear * Math.PI * 2;
      // Stopped with a foot down, the other pedal is brought round to push off on.
      else if (this.footing.down > 0.5) this.crank += Math.atan2(Math.sin(READY_CRANK - this.crank), Math.cos(READY_CRANK - this.crank)) * Math.min(1, dt * 4);
      const cranks = v.object?.getObjectByName('cranks');
      // About +x: the front pedal goes down, as the feet push it (pedalPose).
      if (cranks) cranks.rotation.x = this.crank;
    }
    const moving = Math.abs(this.speed) > 0.05 || Math.abs(this.slip) > 0.05 || Math.abs(this.spin) > 0.02 || this.air;
    this.still = moving ? 0 : this.still + dt;
    if (input) this.stuck(dt, c);
    // Sliding sideways fast into a kerb: the tyres catch on it and it trips over.
    // A tall car (its weight high up) trips at a lower sideways speed and goes over harder (V21).
    const tall = this.com / 0.5;
    if (!this.air && !this.tip && Math.abs(this.slip) > TRIP_SLIP / tall && v.type === VehicleType.Car) {
      const side = Math.sign(this.slip), fx = Math.sin(v.heading), fy = -Math.cos(v.heading);
      let kerb = 0;
      for (const along of [-h.hl * 0.5, 0, h.hl * 0.5]) {
        const x = v.x + fx * along + fy * side * (h.hw + 0.25), y = v.y + fy * along - fx * side * (h.hw + 0.25);
        kerb = Math.max(kerb, this.terrain.heightAt(x, y, v.z) - v.z);
      }
      if (kerb > TRIP_KERB && kerb < STEP + 0.1) {
        this.tip = this.slip * TRIP_ROLL * Math.sqrt(tall);
        // Into the kerb sideways, hard: the tyres on that side burst (right of it: the odd ones).
        if (Math.abs(this.slip) > 7) for (const i of side > 0 ? [1, 3] : [0, 2]) burst(v, i);
      }
    }
    if (this.tip) this.rollOver(this.tip);
    this.tip = 0;
  }

  /** A bunny hop (V37): up off both wheels, the front a moment first, crouched over the bike. */
  private hop(): void {
    this.air = true;
    this.y = this.vehicle.z;
    this.climb = HOP;
    this.pitch = this.slope + 0.12;
    this.hopWait = HOP_GAP;
  }

  /**
   * The back wheel coming up under hard braking (V37): it turns about the front tyre's contact, the
   * braking tipping it over and its weight pulling it back. The rider won't let it past ENDO_MAX.
   */
  private stoppie(dt: number, grounded: boolean): void {
    const h = this.handling;
    const decel = grounded && this.speed > 0.5 && this.back > 0.01 ? h.brake * this.back : 0;
    const high = this.ride === 'kick' ? 1 : this.ride === 'pedal' ? 0.95 : 0.8, ahead = this.ride === 'board' ? 0 : 0.5 * h.wheelbase;
    // (Only a real stop from speed lifts it: easing to a halt at a crawl doesn't.)
    if (!ahead || (this.endo <= 0 && (decel * high <= GRAVITY * ahead || this.speed < 3))) {
      this.endo = this.endoV = 0;
      return;
    }
    const r = Math.hypot(ahead, high), phi = Math.atan2(high, ahead) + this.endo;
    this.endoV += ((decel * Math.sin(phi) - GRAVITY * Math.cos(phi)) * r) / (r * r + ENDO_K * ENDO_K) * dt;
    this.endo += this.endoV * dt;
    if (this.endo >= ENDO_MAX) { this.endo = ENDO_MAX; this.endoV = Math.min(this.endoV, 0); }
    if (this.endo <= 0) {
      // Down on the back wheel again: a jolt on the springs.
      if (this.vehicle.sway) this.vehicle.sway.liftV -= Math.min(2, -this.endoV) * 0.3;
      this.endo = this.endoV = 0;
    }
  }

  /** The body pitched forward by `a` rad about where its front tyre meets the road (the rider, sat on it, with it). */
  private tipForward(a: number): void {
    const o = this.vehicle.object;
    if (!o) return;
    let front = 0;
    for (const w of spotsOf(this.vehicle)) front = Math.max(front, w.z);
    const p = this.tipAt.set(0, 0, front).applyQuaternion(o.quaternion);
    o.position.add(p);
    o.rotateX(a);
    o.position.sub(p.set(0, 0, front).applyQuaternion(o.quaternion));
  }
  private readonly tipAt = new THREE.Vector3();

  /** At a stop the rider puts the left foot down and the bike leans onto it; shuffling back they look back over their shoulder. */
  private footwork(dt: number, c: Controls, scooting: boolean): void {
    const stopped = scooting || (Math.abs(this.speed) < FOOT_DOWN_SPEED && !c.throttle && !this.air && !this.tumble);
    footwork(this.footing, dt, stopped, scooting);
  }

  /**
   * On its side or roof, or rocking (ISSUES P45): A or D held throws the weight that way, a push
   * about its length now and then; the ground and gravity do the rest.
   */
  private rock(dt: number, input: Input): void {
    this.rockWait -= dt;
    const left = input.isDown('KeyA', 'ArrowLeft'), right = input.isDown('KeyD', 'ArrowRight');
    if (left === right) this.rockWait = 0;
    if (left === right || this.rockWait > 0) return;
    const v = this.vehicle, h = this.handling;
    if (v.type !== VehicleType.Car || h.mass > 1.5 || !v.object) return;
    this.rockWait = ROCK_GAP;
    let t = this.tumble;
    if (!t) {
      const tops = carTops(v.model);
      let height = 0;
      for (const top of tops) height = Math.max(height, top);
      t = this.tumble = new Tumble(h.hw, h.hl, height || 1.5, h.mass);
      t.start(v.x, v.y, v.z, v.heading, 0, 0, 0, new THREE.Vector3());
      t.fromObject(v.object);
      v.overturned = false;
      this.rocking = true;
    }
    // About its own length (+: over to its right, as rollOver), whichever way up it lies.
    if (new THREE.Vector3(0, 1, 0).applyQuaternion(t.q).y > ROCK_UP) return;
    t.swing(new THREE.Vector3(0, 0, 1).applyQuaternion(t.q), (right ? 1 : -1) * ROCK);
  }

  /**
   * Both pedals tried and it hardly moves: wedged (between a wall and a flower box, up against a
   * step): worked free to the nearest clear place (ISSUES P45).
   */
  private stuck(dt: number, c: Controls): void {
    const v = this.vehicle;
    if (Math.hypot(v.x - this.stuckAt.x, v.y - this.stuckAt.y) > STUCK_MOVE || (!c.throttle && !c.reverse && Math.abs(this.speed) < 0.05 && this.triedOn + this.triedBack === 0)) {
      this.stuckAt.x = v.x;
      this.stuckAt.y = v.y;
      this.triedOn = this.triedBack = 0;
      return;
    }
    if (c.throttle) this.triedOn += dt;
    if (c.reverse) this.triedBack += dt;
    if (this.triedOn < STUCK_TRY || this.triedBack < STUCK_TRY) return;
    this.triedOn = this.triedBack = 0;
    const to = this.clearPlace();
    if (!to) return;
    this.freeing = { x0: v.x, y0: v.y, h0: v.heading, x1: to.x, y1: to.y, h1: to.heading, t: 0 };
    this.freed = true;
  }

  /**
   * Whether the body would stand at (x, y) facing `heading`, `margin` m clear of everything, its wheels on one run of
   * ground: the ground there no more than a step from z, give or take a slope's rise to it, and under each part of the
   * body within 0.3 m of the ground at the middle, plus what a slope of 1 in 3 rises over the distance (a lane up a
   * humped bridge, ISSUES T28: level within 0.3 m of the height it was at, nowhere on the ramp would do).
   */
  standsClear(x: number, y: number, heading: number, z: number, margin = FREE_MARGIN): boolean {
    const h = this.handling, v = this.vehicle, c = this.circle;
    const fx = Math.sin(heading), fy = -Math.cos(heading), r = h.radius + margin;
    const ground = this.terrain.heightAt(x, y, z);
    if (Math.abs(ground - z) > 0.3 + Math.hypot(x - v.x, y - v.y) / 3) return false;
    for (const off of h.circles) {
      const cx = x + fx * off, cy = y + fy * off;
      for (const side of [-1, 0, 1]) {
        // Along the middle and out to the corners (a car's body is wider than its circles reach at the ends).
        const px = cx + fy * side * Math.max(0, h.hw - h.radius), py = cy - fx * side * Math.max(0, h.hw - h.radius);
        if (this.terrain.isOpenWater(px, py, ground) || Math.abs(this.terrain.heightAt(px, py, ground) - ground) > 0.3 + Math.hypot(px - x, py - y) / 3) return false;
      }
      c.x = cx; c.y = cy;
      this.walls.resolveCircle(c, r, ground, true);
      for (const o of this.others) if (!o.soft) o.resolveCircle(c, r, ground);
      this.fleet.resolveCircle(c, r, v, ground);
      if (Math.hypot(c.x - cx, c.y - cy) > 1e-3) return false;
    }
    let hit = false;
    this.posts?.near(x, y, h.hl + 1, ground, (_it, px, py, pr) => {
      if (!hit && contact(px, py, pr + margin, x, y, heading, h.hw, h.hl, this.c4)) hit = true;
    });
    return !hit;
  }

  /** The nearest place it stands clear, as it faces or turned (as little as will do), that it can get to without going through a wall. */
  private clearPlace(): { x: number; y: number; heading: number } | null {
    const v = this.vehicle, z = v.z;
    // Near and roomy first; failing that, further and only just clear.
    for (const [reach, margin] of [[FREE_REACH, FREE_MARGIN], [FREE_REACH * 2, 0.03]]) {
      for (let r = 0.4; r <= reach; r += 0.4) {
        const n = Math.max(8, Math.ceil((2 * Math.PI * r) / 0.5));
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2, x = v.x + Math.cos(a) * r, y = v.y + Math.sin(a) * r;
          if (this.walls.raycast(v.x, v.y, z + 0.5, x, y, z + 0.5, true) < 1) continue;
          for (const dh of TURNS) if (this.standsClear(x, y, v.heading + dh, z, margin)) return { x, y, heading: v.heading + dh };
        }
      }
    }
    return null;
  }

  /** Worked free: eased over to the clear place, a shuffle at a time, then it drives on. */
  private workFree(dt: number): void {
    const f = this.freeing!, v = this.vehicle;
    f.t = Math.min(1, f.t + dt / FREE_TIME);
    const k = THREE.MathUtils.smootherstep(f.t, 0, 1);
    v.x = f.x0 + (f.x1 - f.x0) * k;
    v.y = f.y0 + (f.y1 - f.y0) * k;
    v.heading = f.h0 + Math.atan2(Math.sin(f.h1 - f.h0), Math.cos(f.h1 - f.h0)) * k;
    this.speed = this.slip = this.spin = 0;
    this.fleet.sync(v);
    this.y = v.z;
    if (f.t >= 1) {
      this.freeing = null;
      this.stuckAt.x = v.x;
      this.stuckAt.y = v.y;
    }
  }

  /** Being worked free right now. */
  get working(): boolean {
    return !!this.freeing;
  }

  /** Sets it rolling over at `rate` rad/s about its length (+: over to its right), as it was going. */
  private rollOver(rate: number): void {
    const v = this.vehicle, h = this.handling;
    if (v.type !== VehicleType.Car || h.mass > 1.5 || this.tumble) return;
    const tops = carTops(v.model);
    let height = 0;
    for (const t of tops) height = Math.max(height, t);
    const t = (this.tumble = new Tumble(h.hw, h.hl, height || 1.5, h.mass));
    // About its length (scene (sin h, 0, cos h)), turning as it was, and going over about the edge of
    // its tyres on the side it goes over to: that edge held, the body swings up and over it, so the
    // middle rises and goes sideways as it turns about it (ω × the edge-to-middle offset); along its
    // length it goes on as it was.
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const w = new THREE.Vector3(fx, 0, fz).multiplyScalar(rate);
    const side = Math.sign(rate);
    // Right of the heading in the scene is (-cos h, 0, sin h); the edge is that way (side > 0) at the ground.
    const edgeToMiddle = new THREE.Vector3(fz * side * h.hw, 0.5, -fx * side * h.hw);
    const swing = new THREE.Vector3().crossVectors(w, edgeToMiddle);
    const along = this.speed;
    w.y += this.yawRate + this.spin;
    t.start(v.x, v.y, v.z, v.heading, fx * along + swing.x, -(fz * along) - swing.z, swing.y, w);
    this.air = false;
  }

  /**
   * Thrown by an explosion (its own, or one next to it, ISSUES V16): going (vx, vy, vz) map m/s and
   * turning at `w` (scene axis × rad/s), it tumbles as a box and lands as it lands. A bus or a
   * scooter only takes the shove.
   */
  blast(vx: number, vy: number, vz: number, w: THREE.Vector3): void {
    const v = this.vehicle, h = this.handling;
    if (v.type !== VehicleType.Car || h.mass > 1.5) {
      this.kick((vx - this.vx) * h.mass, (vy - this.vy) * h.mass, v.x, v.y, 0.5);
      return;
    }
    if (this.tumble) {
      this.tumble.v.x += vx;
      this.tumble.v.y += vz;
      this.tumble.v.z -= vy;
      this.tumble.w.add(w);
      return;
    }
    const tops = carTops(v.model);
    let height = 0;
    for (const t of tops) height = Math.max(height, t);
    const t = (this.tumble = new Tumble(h.hw, h.hl, height || 1.5, h.mass));
    t.start(v.x, v.y, v.z, v.heading, vx, vy, vz, w);
    // Lying on its side or roof already: from as it lies.
    if (v.overturned && v.object) t.fromObject(v.object);
    v.overturned = false;
    this.air = false;
  }

  /** Rolling over: the box tumbles on, and comes to rest the right way up (it drives on) or not (it's done for). */
  private rollOn(dt: number): void {
    const v = this.vehicle, h = this.handling, t = this.tumble!;
    const hard = t.hardest;
    const done = t.step(dt, (x, y, ref) => this.terrain.heightAt(x, y, ref), (pos, r, z) => this.walls.resolveCircle(pos, r, z, true), h.hw);
    v.x = t.x;
    v.y = t.y;
    v.z = this.terrain.heightAt(v.x, v.y, t.base);
    v.heading = t.heading();
    if (v.object) t.place(v.object);
    // Coming down on its roof or side crumples it, and breaks windows.
    if (t.hardest > hard && t.hardest > 4) {
      damage(v, v.x, v.y, 1.2, t.hardest);
      if (t.hardest > 5) shatter(v, 1);
    }
    this.knock = Math.max(this.knock, t.hardest - hard);
    this.speed = Math.hypot(t.v.x, t.v.z);
    this.slip = this.spin = 0;
    if (!done) return;
    this.tumble = null;
    this.rocking = false;
    if (t.upright()) {
      // Back on its wheels: it drives on.
      this.speed = 0;
      this.y = v.z;
      this.fleet.sync(v);
    } else {
      v.overturned = true;
      v.health = Math.min(v.health ?? 1, 0.3);
    }
  }

  /** The keys as pedals and a wheel. */
  private controls(input: Input): Controls {
    return {
      throttle: input.isDown('KeyW', 'ArrowUp'),
      reverse: input.isDown('KeyS', 'ArrowDown'),
      handbrake: input.isDown('Space'),
      steer: (input.isDown('KeyA', 'ArrowLeft') ? 1 : 0) - (input.isDown('KeyD', 'ArrowRight') ? 1 : 0),
    };
  }
}
