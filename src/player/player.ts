import * as THREE from 'three';
import type { Input } from './input';
import type { WallCollider } from '../world/collision';
import { STEP, type Terrain } from '../world/terrain';
import { HERO_LOOK, RIDING, STANDING, newReach, walkPose, type Look, type Pose } from '../people/figures';
import { CHARACTERS } from '../people/characters';
import { BODY } from '../people/body';
import { ROLL_R, STRIKE_LANDS, crouchPose, newHandAims, rollPose, staggerArms, strikePose, vaultPose, type Strike } from '../people/moves';
import { BONE, WALKING, blendMocap, copyMocap, gaitPose, mocapClip, newMocapPose, stepPhase, type Gait, type MocapPose } from '../people/mocap';

/** The arm joints the idle clip lends the standing hero (ISSUES B100). */
const IDLE_ARMS = [BONE.upperL, BONE.foreL, BONE.handL, BONE.upperR, BONE.foreR, BONE.handR];
import { BRISK, Carriage } from '../people/motion';
import type { Ragdoll, Ragdolls } from '../people/ragdoll';
import { Swimmer, type WaterExits } from '../people/swim';

/** Anything else the player can bump into (parked vehicles), at height z. */
export interface Obstacles {
  resolveCircle(pos: { x: number; y: number }, radius: number, z: number): void;
  /** The highest top of what's within `radius` of `pos` in the way of feet at z (railings, posts: to climb over); -Infinity if none. */
  topAt?(pos: { x: number; y: number }, radius: number, z: number): number;
}

/** Walking as people in the street do; Shift held jogs, and held on (or pressed twice) sprints. */
const WALK_SPEED = 1.4;
const JOG_SPEED = 4.2;
const SPRINT_SPEED = 7.5;
/** Shift held this long (s), or pressed again within DOUBLE_TAP of letting go, sprints until let go. */
const SPRINT_HOLD = 1;
const DOUBLE_TAP = 0.3;
/**
 * Speeding up (m/s², by how fast already): quick off the mark, slower to wind up into a sprint.
 * Slowing down: to a walk, and to a stop. In the air the feet have nothing to push on.
 */
const START = 11, PICK_UP = 15, STRIDE_OUT = 11, WIND_UP = 7.5, EASE_OFF = 9, STOP = 8, AIR = 2.5;
/** How hard the legs brake (m/s²) short of the town's edge (Player.fence): as to a stop. */
export const FOOT_BRAKE = STOP;
/**
 * Turning at most (rad/s): round on the spot at a walk, a wide arc at a sprint. Turning right round
 * at a run means slowing nearly to a stop first.
 */
const TURN_WALK = 12.5, TURN_JOG = 7.5, TURN_SPRINT = 3.6;
/** Within this of the town's edge (m) a swimmer's strokes no longer push toward it. */
const SWIM_FENCE = 2;
/** How quickly sideways sliding dies away when the facing changes under way (1/s). */
const GRIP = 16;
const GRAVITY = 22;
const JUMP_SPEED = 6.5;
/** A jump still goes off this long after running off an edge, or pressed this long before landing (s). */
const COYOTE = 0.12;
const JUMP_BUFFER = 0.15;
const RADIUS = 0.35;
const MAX_STEP = 0.25;
/** Walking down a slope (a bridge) sticks to it rather than hopping off. */
const STEP_DOWN = 0.35;
/** How quickly the feet catch up with ground that rises under them (1/s): steps and ramps without a jolt. */
const CLIMB_RATE = 25;
/** The player gets about as people in the street do (mocap.ts). */
const GAIT: Gait = WALKING;
/**
 * Off a bike or scooter going at a run (ISSUES P30): the legs carry on running for this long (s),
 * slowing no harder than RUN_OUT m/s² whatever the keys say, while the body comes out of the
 * seated pose over HOP_OFF s.
 */
const COAST = 1.3, RUN_OUT = 3.5, HOP_OFF = 0.32;
/**
 * Over a wall, a railing or a flower box (ISSUES P43): jumping at one whose top is this high over the
 * feet (m) and that has room to stand beyond it within VAULT_ACROSS (m past its near face), the
 * hands go on it and the body goes over. Lower than VAULT_MIN is a kerb, to step or jump.
 */
const VAULT_MIN = 0.3, VAULT_MAX = 1.35, VAULT_ACROSS = 1.8;
/** The feet go this far over the top (m): walls let past feet 0.2 m over them (collision.ts CLEAR). */
const VAULT_CLEAR = 0.24;
/**
 * Landing (m/s down): over HEAVY the legs can't take it straight; at a run (ROLL_SPEED m/s and up)
 * they roll it off, up to ROLL_MAX; standing, they go down on their knees, and over BUCKLE the legs
 * give and they fall. Over HARD, standing or not rolling, they're knocked flat.
 */
const HEAVY = 8.5, BUCKLE = 12.5, HARD = 14, ROLL_MAX = 15, ROLL_SPEED = 3.2;
/** A roll is over once round to upright again (rad): it starts already bent over the knees. */
const ROLL_END = Math.PI * 2 - 1;
/** Run into a wall (m/s lost): over STAGGER they reel back off it, over FLOORED they go down. Rebound: this much of it. */
const STAGGER = 3.2, FLOORED = 6.4, REBOUND = 0.25;
/** The speed lost to walls is summed over the last moment, fading at this rate (1/s). */
const BANG_FADE = 8;
/** Into someone at a sprint (m/s closing): over this they both go down. */
const FLOORED_BY_PERSON = 8;
/**
 * Breath (ISSUES P43): a sprint from full lasts SPRINT_BREATH s; jogging holds it; walking it comes
 * back in RECOVER s, standing in REST s. Out of it, no sprint until it's back to SECOND_WIND. In the
 * water a stroke uses it up in SWIM_BREATH s, and spent they swim at SWIM_SPENT of the pace.
 */
const SPRINT_BREATH = 13, RECOVER = 9, REST = 6, SECOND_WIND = 0.3, SWIM_BREATH = 45, SWIM_SPENT = 0.5, VAULT_BREATH = 0.04;

/**
 * Blows (ISSUES P44): how long each takes (s), and the speed it puts into whoever it lands on (m/s;
 * over 2.2 they go down, crowd.ts KNOCK_DOWN), and how far in front it reaches (m, past their own
 * width: people keep about 1.05 m off the player, middle to middle). A shove adds some of the player's own way. Punches
 * follow on one from another, pressed again before the last is done: a jab, a hook, an uppercut.
 */
const BLOW: Record<Strike, { T: number; dv: number; reach: number }> = {
  jab: { T: 0.42, dv: 1.6, reach: 0.85 },
  hook: { T: 0.5, dv: 2.0, reach: 0.8 },
  upper: { T: 0.58, dv: 2.8, reach: 0.75 },
  shove: { T: 0.5, dv: 1.9, reach: 0.8 },
};
const NEXT: Record<Strike, Strike> = { jab: 'hook', hook: 'upper', upper: 'jab', shove: 'shove' };
/** The fists stay up this long after the last blow (s); hit this hard at once (m/s), or this much in all lately, the player goes down. */
const GUARD_HOLD = 1.4, FLOORING_BLOW = 2.6, FLOORING_BEATING = 5;
/** The furthest a blow steps in to whoever it's aimed at (m). */
const LUNGE = 0.8;

/** A move that has the legs instead of the keys (ISSUES P43). */
type Act =
  /** Over something: from (x0, y0) (map) along (fx, fy), its near face `face` m on, room to stand `exit` m on; the hands at (hx, hy). */
  | { kind: 'vault'; t: number; rise: number; x0: number; y0: number; fx: number; fy: number; face: number; exit: number; feet: number; floor: number; top: number; land: number; v0: number; hx: number; hy: number }
  /** Rolling: `turn` rad round, at v m/s. */
  | { kind: 'roll'; turn: number; v: number }
  /** Down on the knees off a hard landing, or reeling off a wall (back) or someone: t of T s. */
  | { kind: 'crouch' | 'stagger'; t: number; T: number; back?: boolean };

/** Where something goes through a move: keyframes [u, along, height, across] eased between, at u. */
function track(keys: [number, number, number, number][], u: number): [number, number, number] {
  let i = 0;
  while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
  const [u0, a0, b0, c0] = keys[i], [u1, a1, b1, c1] = keys[i + 1];
  const k = THREE.MathUtils.smoothstep(u, u0, u1);
  return [a0 + (a1 - a0) * k, b0 + (b1 - b0) * k, c0 + (c1 - c0) * k];
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Player {
  /** Where the player is drawn (an empty transform; the figure itself goes in the shared FigureBatch). */
  readonly object = new THREE.Group();
  readonly look: Look = { ...HERO_LOOK };
  readonly pose: Pose = { ...STANDING };
  /** Scene-space position of the feet. */
  readonly position = new THREE.Vector3();
  heading = 0;
  /** Speed over the ground (m/s), and the velocity it makes (scene x and z). */
  speed = 0;
  private readonly velocity = new THREE.Vector2();
  /**
   * The town's edge ahead (main.ts footFence, ISSUES V45 甲批收尾二): the way across it (map x, y, unit) and how far
   * the feet are from where they must stop short of it (m). Toward it the legs slow the player no harder than they
   * stop (FOOT_BRAKE), so a run comes to a stand short of the line; along it and away they go as they like.
   * In the water the strokes don't push toward it. Null: no edge near.
   */
  fence: { nx: number; ny: number; room: number } | null = null;
  /** How far into a sprint (0..1), for the camera. */
  sprint = 0;
  /** The hips' bob up and down in the step (m), for the camera. */
  bob = 0;
  /** How hard the last landing was (m/s down), until read. */
  landed = 0;
  private vy = 0;
  private grounded = true;
  private coyote = 0;
  private jumpBuffer = 0;
  private readonly carriage = new Carriage(BRISK);
  private phase = 0;
  /** By the clips: seconds standing about, seconds off the ground and how far into the jump pose. */
  private readonly mocap = newMocapPose();
  private readonly jump = newMocapPose();
  private readonly idleFrom = newMocapPose();
  private idle = 0;
  private airTime = 0;
  private air = 0;
  private readonly move = new THREE.Vector3();
  private readonly mapPos = { x: 0, y: 0 };
  /** Seconds Shift has been held (0 when up), since it was let go, and whether this hold sprints. */
  private shiftHeld = 0;
  private shiftUp = Infinity;
  private sprinting = false;
  /** Running on off a bike (s left), and the seated pose the body comes out of (its own frame), how far still in it. */
  private coast = 0;
  private readonly hopFrom = newMocapPose();
  private hop = 0;
  /** Knocked off their feet: limp (people/ragdoll.ts) until up again; no control meanwhile. */
  rag: Ragdoll | null = null;
  private ragdolls: Ragdolls | null = null;
  /** In the water (ISSUES P41): swimming as steered, and climbing out at steps or a clear bank; the ways out (main.ts sets them). */
  swim: Swimmer | null = null;
  exits: WaterExits | null = null;
  private readonly ragFeet = new THREE.Matrix4();
  /** Breath, 0..1 (ISSUES P43), and whether it ran out (no sprint till some is back). */
  stamina = 1;
  private winded = false;
  private act: Act | null = null;
  /** In the air off a jump of their own: what they come up against on the way may be climbed. */
  private leap = false;
  /** Speed lost to walls lately (m/s, fading): a run into one is felt as one knock. */
  private bang = 0;
  private bangX = 0;
  private bangZ = 0;
  /** Knocked down by their own doing (landing from too high, a wall at a sprint): main.ts puts them down so (map m/s, z up). */
  fall: { vx: number; vy: number; vz: number; low: number; high: number } | null = null;
  private readonly moved = newMocapPose();
  /** Which way the hands point and face throwing a blow (ISSUES P44). */
  private readonly palms = newHandAims();
  private pant = 0;
  private readonly reach = newReach();
  /** The figure's own size: what its frame's units are (m at scale 1). */
  private readonly size = HERO_LOOK.scale * (CHARACTERS[HERO_LOOK.type]?.scale ?? 1);
  private readonly probe = { x: 0, y: 0 };
  /** The blow being thrown (ISSUES P44): t of T s through, landed yet, the one asked for next, the way to turn to (a heading). */
  /** (`step`: how far it has lunged in so far, m.) */
  private blow: { kind: Strike; t: number; T: number; done: boolean; next: Strike | null; aim: number | null; step: number } | null = null;
  /** Who a blow is aimed at (main.ts: the nearest person in front within `within` m): the way to them and how far. */
  aimer: ((within: number) => { heading: number; gap: number } | null) | null = null;
  /** How far the fists are up (0..1), and seconds they stay up. */
  private guard = 0;
  private guardHold = 0;
  /** Blows taken lately (m/s summed, fading). */
  private beaten = 0;
  /**
   * A blow landing this frame, for main.ts to put on whoever is there (crowd.ts hitFrom): from map
   * (x, y) at height z, along (fx, fy), within `reach` m in front, sending them off at dv m/s.
   */
  strike: { kind: Strike; x: number; y: number; z: number; fx: number; fy: number; reach: number; dv: number } | null = null;

  constructor(
    private readonly walls: WallCollider,
    private readonly terrain: Terrain,
    private readonly bounds: { minX: number; minY: number; maxX: number; maxY: number },
    private readonly obstacles?: Obstacles,
  ) {
    this.object.name = 'player';
  }

  /** Places the player at a map-space point (x = east, y = north), on the level nearest height `ref`. */
  teleport(x: number, north: number, heading?: number, ref = 0): void {
    this.swim = null;
    this.act = null;
    this.position.set(x, this.terrain.heightAt(x, north, ref), -north);
    this.vy = 0;
    this.grounded = true;
    this.speed = 0;
    this.velocity.set(0, 0);
    if (heading !== undefined) this.heading = heading;
    this.carriage.reset();
    this.syncObject();
  }

  get walkPhase(): number { return this.phase; }

  /** Stairs and trains move in a local frame, but breath still recovers on the same clock. */
  indoorStep(dt: number, speed: number) {
    this.breathe(dt, speed > 3 ? 0 : speed > 0.3 ? 1 / RECOVER : 1 / REST);
    this.sprint *= Math.max(0, 1 - 3 * dt);
  }

  /** Resume surface physics at the exact point where the walker crosses the station threshold. */
  resumeWalk(x: number, north: number, heading: number, floor: number, pace = 0, phase = this.phase, dt = 0): void {
    this.position.set(x, this.terrain.heightAt(x, north, floor), -north);
    this.heading = heading;
    this.speed = pace;
    this.phase = phase;
    this.velocity.set(Math.sin(heading) * pace, Math.cos(heading) * pace);
    this.grounded = true;
    this.vy = 0;
    this.carriage.reset();
    this.animate(dt);
    this.syncObject();
  }

  /** Map velocity (m/s, x east, y north). */
  get mapVx(): number { return this.velocity.x; }
  get mapVy(): number { return -this.velocity.y; }

  /**
   * Knocks the player off their feet (ISSUES P25): they go limp, sent off at (vx, vy, vz) (map m/s;
   * z up), the legs taking all of it up to `low` m and the body less (ragdoll.ts hit). `at`: from
   * somewhere else than where they stand (a car's seat), at map point and heading; `dive`: the way
   * they throw themselves out (map m/s), the shoulders leading.
   */
  knockDown(ragdolls: Ragdolls, vx: number, vy: number, vz: number, low = 0.6, high = 1.6, at?: { x: number; y: number; z: number; heading: number }, dive?: { x: number; y: number }): void {
    if (this.rag) {
      this.rag.hit(vx, vz, -vy, low, high, 0.45);
      return;
    }
    this.ragdolls = ragdolls;
    // Out of the water if they were in it (a blast over the canal), and out of whatever they were doing.
    this.swim = null;
    this.act = null;
    const rag = ragdolls.spawn(this.look, true);
    const from = new THREE.Vector3();
    if (at) from.set(at.x, at.z, -at.y);
    else from.copy(this.position);
    rag.start(from, at?.heading ?? this.heading, at ? null : this.pose.mocap ?? null, at ? 0 : this.velocity.x, 0, at ? 0 : this.velocity.y);
    rag.hit(vx - (at ? 0 : this.velocity.x), vz, -vy - (at ? 0 : this.velocity.y), low, high, at ? 1 : 0.45);
    // Out of a seat they dive: already going over, the shoulders first, so the body rolls.
    if (at && dive) {
      rag.tilt(dive.x, dive.y, 1.1);
      rag.hit(dive.x, 0.6, -dive.y, 0.3, 1.4, 3);
    }
    this.rag = rag;
    this.speed = 0;
    this.velocity.set(0, 0);
    this.grounded = true;
    this.vy = 0;
  }

  /**
   * Off a bike or scooter too fast to run it out (ISSUES P30): feet first onto the road at `at`
   * (map, heading as it was going), going (vx, vy) map m/s; the feet catch on the road and lose most
   * of that while the body goes on, so they pitch forward and go down, rolling, rather than diving.
   */
  stumble(ragdolls: Ragdolls, vx: number, vy: number, at: { x: number; y: number; z: number; heading: number }): void {
    if (this.rag) return;
    this.ragdolls = ragdolls;
    this.act = null;
    const rag = ragdolls.spawn(this.look, true);
    const from = new THREE.Vector3(at.x, at.z, -at.y);
    rag.start(from, at.heading, null, vx, 0.4, -vy);
    // Leaning into it already, and the feet dragged back by the road.
    rag.tilt(vx, vy, 0.3);
    rag.hit(-vx * 0.65, 0, vy * 0.65, 0.25, 0.75, 0);
    this.rag = rag;
    this.speed = 0;
    this.velocity.set(0, 0);
    this.grounded = true;
    this.vy = 0;
  }

  /**
   * Off a bike or scooter at a run (ISSUES P30): on foot at once, going (vx, vy) map m/s and facing
   * `heading`, the body coming out of `seated` (the riding pose, in this frame: about the feet where
   * they land) into the run; the legs run it out for a moment before the keys take over again.
   */
  runOff(vx: number, vy: number, heading: number, seated: MocapPose | null): void {
    this.heading = heading;
    this.velocity.set(vx, -vy);
    this.speed = Math.hypot(vx, vy);
    this.coast = COAST;
    this.act = null;
    this.idle = 0;
    this.carriage.reset();
    if (seated) {
      copyMocap(this.hopFrom, seated);
      this.hop = 1;
    }
    this.syncObject();
  }

  /** Up at once, wherever the body lies (moved elsewhere: a teleport). */
  recover(): void {
    if (!this.rag) return;
    this.rag.phase = 'done';
    this.limp();
  }

  /** Lying (or getting up) limp: where the body is, the player is, until on their feet again. */
  private limp(): void {
    const r = this.rag!;
    if (r.phase === 'swim' && this.exits) {
      // Afloat: from here they swim, as steered.
      this.ragdolls?.remove(r);
      this.rag = null;
      this.swim = new Swimmer(r.x, r.y, this.heading, this.exits, false);
      this.velocity.set(0, 0);
      this.speed = 0;
      this.vy = 0;
      return;
    }
    if (r.phase === 'done') {
      this.ragdolls?.remove(r);
      this.rag = null;
      this.position.copy(r.feet);
      this.heading = r.heading;
      this.carriage.reset();
      this.idle = 0;
      Object.assign(this.pose, STANDING);
      this.pose.mocap = undefined;
      this.pose.bend = undefined;
      this.syncObject();
      return;
    }
    this.position.copy(r.feet);
    Object.assign(this.pose, r.pose);
    this.bob = 0;
    this.sprint = 0;
    r.matrix(this.ragFeet).decompose(this.object.position, this.object.quaternion, this.object.scale);
  }

  /**
   * One frame on foot, by the keys (forward as the camera faces), or `steer`: walking itself
   * somewhere (to a car's door, ISSUES P29), the way to go (map x east, y north) at `pace` m/s.
   */
  update(dt: number, input: Input, cameraYaw: number, steer?: { x: number; y: number; pace: number }): void {
    if (this.rag) {
      this.limp();
      return;
    }
    if (this.swim) {
      this.swimming(dt, input, cameraYaw);
      return;
    }
    if (this.act?.kind === 'vault') {
      this.vaulting(dt);
      return;
    }
    if (this.act?.kind === 'roll') {
      this.rolling(dt);
      return;
    }
    // On the knees or reeling: the keys do nothing till it's over.
    const held = this.act !== null;
    if (held) this.blow = null;
    this.blowing(dt);
    this.beaten = Math.max(0, this.beaten - dt * 0.8);
    if (held) steer = { x: 0, y: 0, pace: 0 };
    let target: number;
    if (steer) {
      this.move.set(steer.x, 0, -steer.y);
      target = this.move.lengthSq() > 0 ? steer.pace : 0;
    } else {
      const fwd = (input.isDown('KeyW', 'ArrowUp') ? 1 : 0) - (input.isDown('KeyS', 'ArrowDown') ? 1 : 0);
      const side = (input.isDown('KeyD', 'ArrowRight') ? 1 : 0) - (input.isDown('KeyA', 'ArrowLeft') ? 1 : 0);
      const sin = Math.sin(cameraYaw), cos = Math.cos(cameraYaw);
      // Camera forward is (-sin, -cos) on the ground; right is (cos, -sin).
      this.move.set(-sin * fwd + cos * side, 0, -cos * fwd - sin * side);
      target = this.move.lengthSq() > 0 ? this.pace(dt, input.isDown('ShiftLeft', 'ShiftRight')) : 0;
    }
    // Running it out off a bike: on the way it was going, no quicker to stop than the legs can.
    if (this.coast > 0) {
      this.coast -= dt;
      if (this.move.lengthSq() === 0) {
        this.move.set(Math.sin(this.heading), 0, Math.cos(this.heading));
        target = 0;
      }
    }
    // Throwing a punch, no more than a step on (the turn is to whoever it's aimed at, lunging in to
    // them as the arm goes out); a shove goes with the body's way, at a run all the more.
    if (this.blow && this.blow.kind !== 'shove') {
      target = Math.min(target, 1.2);
      if (this.blow.aim !== null) {
        this.move.set(0, 0, 0);
        target = 0;
      }
    }
    const moving = this.move.lengthSq() > 0;

    // Turn towards the way wanted, no quicker than the feet can at this speed; turning right round
    // at a run, slow down first and turn on the spot.
    if (moving) {
      this.move.normalize();
      const want = Math.atan2(this.move.x, this.move.z);
      const off = wrap(want - this.heading);
      const v = this.speed;
      let rate = !this.grounded ? 3
        : v < 2 ? TURN_WALK
        : v < JOG_SPEED ? THREE.MathUtils.lerp(TURN_WALK, TURN_JOG, (v - 2) / (JOG_SPEED - 2))
        : THREE.MathUtils.lerp(TURN_JOG, TURN_SPRINT, THREE.MathUtils.clamp((v - JOG_SPEED) / (SPRINT_SPEED - JOG_SPEED), 0, 1));
      if (Math.abs(off) > 2.5 && v > 4 && this.grounded) {
        target *= 0.2;
        rate = 9;
      }
      this.heading = wrap(this.heading + THREE.MathUtils.clamp(off * (1 - Math.exp(-18 * dt)), -rate * dt, rate * dt));
      // Still facing well off the way wanted: no full speed until round.
      target *= Math.max(0.2, Math.cos(Math.min(Math.abs(wrap(want - this.heading)), Math.PI / 2)));
    }

    // Along the facing the feet push towards the speed wanted; sideways the grip takes out any slide.
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    if (this.act?.kind === 'stagger') {
      // Reeling: carried on the way the knock sent them, the feet scrabbling to stop it.
      this.velocity.multiplyScalar(Math.exp(-3.5 * dt));
    } else {
      let along = this.velocity.x * fx + this.velocity.y * fz;
      const sx = this.velocity.x - fx * along, sz = this.velocity.y - fz * along;
      const rate = !this.grounded ? AIR
        : target > along + 0.05 ? (along < 0.8 ? START : along < 1.6 ? PICK_UP : target > 4.8 ? WIND_UP : STRIDE_OUT)
        : this.coast > 0 ? RUN_OUT : target > 0.5 ? EASE_OFF : STOP;
      along += THREE.MathUtils.clamp(target - along, -rate * dt, rate * dt);
      along = Math.max(0, along);
      const grip = this.grounded ? Math.exp(-GRIP * dt) : 1;
      this.velocity.set(fx * along + sx * grip, fz * along + sz * grip);
    }

    // Short of the town's edge: no faster toward it than the legs can still stop in the room left. (In a jump too, so
    // a leap at the line eases off over the room left rather than stopping dead in the air at it.)
    if (this.fence) {
      const f = this.fence, toward = this.velocity.x * f.nx - this.velocity.y * f.ny;
      const most = Math.sqrt(2 * FOOT_BRAKE * Math.max(0, f.room));
      if (toward > most) {
        this.velocity.x -= f.nx * (toward - most);
        this.velocity.y += f.ny * (toward - most);
      }
    }
    const ox = this.position.x, oz = this.position.z;
    const feet = this.position.y;
    this.bang *= Math.exp(-BANG_FADE * dt);
    this.slide(this.velocity.x * dt, this.velocity.y * dt, feet);
    // Held up by a wall (or sliding along it): only what was actually covered carries on, so the
    // player doesn't run on the spot against it.
    // Never quicker than before, though: over a very short frame a push out of a wall is a fling (ISSUES P24).
    if (dt > 0) {
      const gx = (this.position.x - ox) / dt, gz = (this.position.z - oz) / dt;
      const lost = Math.hypot(gx - this.velocity.x, gz - this.velocity.y);
      if (lost > 0.3) {
        const k = Math.min(1, Math.hypot(this.velocity.x, this.velocity.y) / (Math.hypot(gx, gz) || 1));
        const nx = (gx - this.velocity.x) / lost, nz = (gz - this.velocity.y) / lost;
        this.velocity.set(gx * k, gz * k);
        // The stop comes over two or three frames as the body meets the wall: summed over a moment.
        this.bang += lost;
        this.bangX = nx;
        this.bangZ = nz;
      }
      // Into it at a run (ISSUES P43): too hard and they go down at once; otherwise, once stopped, they reel back off it.
      const hit = this.bang;
      if (this.grounded && !held && (hit > FLOORED || (hit > STAGGER && lost <= 0.3))) {
        this.bang = 0;
        const bx = this.bangX * hit * REBOUND, bz = this.bangZ * hit * REBOUND;
        if (hit > FLOORED) this.fall = { vx: bx, vy: -bz, vz: 0.5, low: 0.3, high: 1.4 };
        else {
          this.velocity.set(this.velocity.x + bx, this.velocity.y + bz);
          this.act = { kind: 'stagger', t: 0, T: 0.3 + 0.09 * hit, back: true };
        }
      }
    }
    this.speed = Math.hypot(this.velocity.x, this.velocity.y);

    // This displacement belongs to the tread, not to gait or impact velocity.
    const terminal=this.terrain.station;
    if(terminal&&this.grounded){
      const speed=terminal.beltAt(this.position.x,-this.position.z);
      if(speed)this.slide(-terminal.frame.uy*speed*dt,-terminal.frame.ux*speed*dt,feet);
    }
    const ground = this.terrain.heightAt(this.position.x, -this.position.z, feet);
    this.coyote = this.grounded ? COYOTE : this.coyote - dt;
    this.jumpBuffer = input.consume('Space') ? JUMP_BUFFER : this.jumpBuffer - dt;
    // Jumping at something low enough, or coming up against it in a jump: over it (ISSUES P43).
    const vault = (this.jumpBuffer > 0 && this.grounded) || (this.leap && !this.grounded && this.vy > -4);
    if (vault && !held && this.tryVault()) {
      this.jumpBuffer = 0;
      this.leap = false;
      this.vaulting(0);
      return;
    }
    if (this.jumpBuffer > 0 && this.coyote > 0 && !held) {
      // A run-up jumps a little higher.
      this.vy = JUMP_SPEED + Math.min(1, this.speed / SPRINT_SPEED) * 0.7;
      this.grounded = false;
      this.leap = true;
      this.coyote = this.jumpBuffer = 0;
    }
    this.vy -= GRAVITY * dt;
    let y = feet + this.vy * dt;
    let impact = 0;
    if (y <= ground || (this.grounded && this.vy <= 0 && y - ground < STEP_DOWN)) {
      if (!this.grounded) {
        impact = -this.vy;
        this.landed = Math.max(this.landed, impact);
      }
      // Ease up onto a step or up a ramp rather than popping up in one frame.
      y = this.grounded && ground > feet ? ground - (ground - feet) * Math.exp(-dt * CLIMB_RATE) : ground;
      this.vy = 0;
      this.grounded = true;
      this.leap = false;
    } else {
      this.grounded = false;
    }
    this.position.y = y;
    if (impact > HEAVY) this.land(impact);
    // (land may just have started a roll: not narrowed by the returns above.)
    const act = this.act as Act | null;
    if (act && (act.kind === 'crouch' || act.kind === 'stagger') && (act.t += dt) >= act.T) this.act = null;
    this.breathe(dt, this.sprinting && this.speed > 5 ? -1 / SPRINT_BREATH : this.speed > 3 ? 0 : this.speed > 0.3 ? 1 / RECOVER : 1 / REST);

    // The head turned the way the camera looks (the way the player is about to go): all the way standing, less
    // the faster they move (ISSUES P55). (Forward for the camera is the heading cameraYaw + π, see `move`.)
    const ahead = wrap(cameraYaw + Math.PI - this.heading);
    this.carriage.setLook(Math.abs(ahead) > 2.4 ? 0 : ahead * (this.speed < 0.5 ? 1 : this.speed < 4.4 ? 0.6 : 0.3));
    this.carriage.update(dt, this.heading, this.speed, this.grounded);
    this.sprint += ((this.sprinting && this.speed > 5 ? 1 : 0) - this.sprint) * Math.min(1, dt * 3);
    this.animate(dt);
    this.syncObject();
  }

  /** Moves the feet by (mx, mz) (scene) in sub-steps so as not to tunnel through walls, stopped by walls, kerbs too high and the water's edge. */
  private slide(mx: number, mz: number, feet: number): void {
    const steps = Math.max(1, Math.ceil(Math.hypot(mx, mz) / MAX_STEP));
    for (let i = 0; i < steps; i++) {
      this.mapPos.x = this.position.x + mx / steps;
      this.mapPos.y = -(this.position.z + mz / steps);
      this.walls.resolveCircle(this.mapPos, RADIUS, feet);
      this.obstacles?.resolveCircle(this.mapPos, RADIUS, feet);
      this.mapPos.x = THREE.MathUtils.clamp(this.mapPos.x, this.bounds.minX, this.bounds.maxX);
      this.mapPos.y = THREE.MathUtils.clamp(this.mapPos.y, this.bounds.minY, this.bounds.maxY);
      // Belt and braces with the bank walls: never step off into a canal, nor up onto anything wall-high.
      if (this.terrain.isOpenWater(this.mapPos.x, this.mapPos.y, feet)) break;
      if (this.terrain.heightAt(this.mapPos.x, this.mapPos.y, feet) > feet + STEP) break;
      this.position.x = this.mapPos.x;
      this.position.z = -this.mapPos.y;
    }
  }

  /**
   * How high whatever stands at map point (x, y) in the way of feet at z reaches (scene height): a
   * wall's or railing's top, a ledge the ground steps up to; Infinity for what can't be climbed (a
   * car, the town's edge, a shop's inside); -Infinity if nothing's there.
   */
  private topAt(x: number, y: number, z: number, r = 0.12): number {
    const p = this.probe;
    p.x = x;
    p.y = y;
    let top = Math.max(this.walls.topAt(p, r, z), this.obstacles?.topAt?.(p, r, z) ?? -Infinity);
    const ledge = this.terrain.heightAt(x, y, z + VAULT_MAX + 0.1);
    if (ledge > z + VAULT_MIN && ledge > top) top = ledge;
    if (top === -Infinity) {
      // Something pushes, but says no top: a vehicle, a shop's inside, or a wall just past the probe.
      this.walls.resolveCircle(p, r, z);
      this.obstacles?.resolveCircle(p, r, z);
      if (Math.hypot(p.x - x, p.y - y) > 1e-3) {
        p.x = x;
        p.y = y;
        top = Math.max(this.walls.topAt(p, r + 0.1, z), this.obstacles?.topAt?.(p, r + 0.1, z) ?? -Infinity);
        return top === -Infinity ? Infinity : top;
      }
    }
    return top;
  }

  /** Whether a body (RADIUS) with its feet at z fits at map point (x, y): nothing pushes it. */
  private roomAt(x: number, y: number, z: number): boolean {
    const p = this.probe;
    p.x = x;
    p.y = y;
    this.walls.resolveCircle(p, RADIUS, z);
    this.obstacles?.resolveCircle(p, RADIUS, z);
    return Math.hypot(p.x - x, p.y - y) < 0.02;
  }

  /**
   * Jumping at something low enough to get over (ISSUES P43): a wall, a railing, a flower box, a
   * ledge, with nothing taller beyond it and room to stand on the far side (or on top). Starts the
   * move and says so; otherwise it's an ordinary jump.
   */
  private tryVault(): boolean {
    const plan = this.planVault();
    if (!plan) return false;
    this.act = plan;
    this.stamina = Math.max(0, this.stamina - VAULT_BREATH);
    this.idle = 0;
    return true;
  }

  /**
   * What's right ahead could be got over with a jump (ISSUES P43): standing on the ground, free to
   * move, facing it. For the key hint (ISSUES P48): 'up' onto something higher, 'over' otherwise; null if not.
   */
  vaultAhead(): 'over' | 'up' | null {
    if (!this.grounded || this.rag || this.swim || this.act) return null;
    const plan = this.planVault();
    return !plan ? null : plan.land > plan.floor + 0.3 ? 'up' : 'over';
  }

  /** The vault jumping now would start (see tryVault), worked out without starting it. */
  private planVault(): Extract<Act, { kind: 'vault' }> | null {
    const feet = this.position.y, x = this.position.x, y = -this.position.z;
    if(this.terrain.station?.onFlight(x,y))return null;
    // In the air, what counts is how high it stands off the ground they took off from.
    const floor = this.grounded ? feet : Math.min(feet, this.terrain.heightAt(x, y, feet));
    const fx = Math.sin(this.heading), fy = -Math.cos(this.heading);
    // The near face: the first thing within reach of the hands that's more than a kerb.
    let face = -1, top = -Infinity;
    for (let d = 0.3; d <= 1.0001; d += 0.05) {
      const t = this.topAt(x + fx * d, y + fy * d, floor);
      if (t > floor + VAULT_MIN) {
        face = d;
        top = t;
        break;
      }
    }
    if (face < 0 || top > floor + VAULT_MAX) return null;
    // Across it: clear for the body over the top all the way, to where there's room to stand.
    const over = top + VAULT_CLEAR;
    let exit = -1, land = 0;
    for (let d = face; d <= face + VAULT_ACROSS + 0.0001; d += 0.05) {
      const px = x + fx * d, py = y + fy * d;
      const t = this.topAt(px, py, over);
      if (t > -Infinity) return null;
      if (d < face + 0.15) continue;
      const g = this.terrain.heightAt(px, py, over);
      if (g > over || this.terrain.isOpenWater(px, py, g)) return null;
      if (this.topAt(px, py, g + 0.05, RADIUS) === -Infinity && this.roomAt(px, py, g)) {
        exit = d;
        land = g;
        break;
      }
    }
    if (exit < 0) return null;
    const h = top - floor, v0 = Math.max(0, this.velocity.x * fx - this.velocity.y * fy);
    // Up onto it: quicker with a run at it, slower the higher it is.
    const rise = (0.22 + 0.32 * (h - VAULT_MIN) / (VAULT_MAX - VAULT_MIN)) * (v0 > 3 ? 0.7 : 1);
    return { kind: 'vault', t: 0, rise, x0: x, y0: y, fx, fy, face, exit, feet, floor, top, land, v0, hx: x + fx * (face + 0.1), hy: y + fy * (face + 0.1) };
  }

  /**
   * Over it (ISSUES P43), stepped over a leg at a time: the hands go on the top, the hips come up
   * over it, the leading foot goes over and down on the far side while the other still stands, then
   * the trailing one follows; a run at it goes the same way, quicker. Each foot is put where it goes
   * (reach), on the ground or up over the top. Off the far side where it drops away, they let go
   * and fall as anything does.
   */
  private vaulting(dt: number): void {
    const a = this.act as Extract<Act, { kind: 'vault' }>;
    a.t += dt;
    const run = a.v0 > 3;
    const T = a.top - a.floor, G = a.land - a.floor, drop = G < -0.4;
    // Along the way from the start (m): the near face, the middle of the top, where the feet come down beyond it.
    const near = Math.max(0, a.face - 0.4), mid = (a.face + a.exit - RADIUS) / 2, far = a.exit - 0.05;
    // Through the move by time: up onto the hands, across, down onto the feet.
    const across = Math.max(run ? 2.2 : 1.1, Math.min(a.v0, 6) * 0.9), cross = (far - a.face + 0.3) / across, down = run ? 0.15 : 0.3;
    const u = a.t < a.rise ? 0.35 * (a.t / a.rise) : a.t < a.rise + cross ? 0.35 + 0.45 * ((a.t - a.rise) / cross) : Math.min(1, 0.8 + 0.2 * ((a.t - a.rise - cross) / down));
    const lift = Math.max(0.95, T + 0.15), start = a.feet - a.floor + BODY.hipY;
    const end = drop ? T + 0.1 : G + BODY.hipY;
    // Where the hips go (along, height over the near ground), and each foot (along, height, out to its side).
    const [hs, hh] = track([[0, 0, start, 0], [0.18, Math.max(0.02, a.face - 0.3), start - 0.06, 0], [0.35, a.face - 0.05, lift, 0], [0.6, mid + 0.1, lift + 0.03, 0], [0.8, far - 0.15, drop ? end : G + 0.84, 0], [1, a.exit, end, 0]], u);
    const lead = track([[0, 0, 0, 0.11], [0.08, near / 2, 0.08, 0.11], [0.16, near, 0, 0.11], [0.2, near, 0, 0.11], [0.32, a.face - 0.05, T + 0.25, 0.3], [0.42, mid, T + 0.18, 0.28], [0.5, far, G, 0.13], [1, far, G, 0.13]], u);
    const trail = track([[0, 0, 0, -0.11], [0.1, near / 2, 0.08, -0.11], [0.18, near, 0, -0.11], [0.5, near, 0, -0.11], [0.58, a.face - 0.1, T * 0.7, -0.3], [0.66, mid, T + 0.2, -0.32], [0.76, far + 0.05, G, -0.14], [1, far + 0.05, G, -0.13]], u);
    this.position.set(a.x0 + a.fx * hs, a.floor + hh - BODY.hipY * this.size, -(a.y0 + a.fy * hs));
    this.speed = Math.min(across, Math.max(1, a.v0));
    this.velocity.set(a.fx * this.speed, -a.fy * this.speed);
    this.grounded = false;
    this.vy = 0;
    // Turned a little to the right as the leading leg comes across, square again coming down.
    vaultPose(this.mocap, u, -0.45 * Math.max(0, 1 - Math.abs(u - 0.5) / 0.35));
    const lx = Math.cos(this.heading), ly = Math.sin(this.heading), sx = Math.sin(this.heading), cy = Math.cos(this.heading);
    // A map point and height into the figure's frame about its feet.
    const local = (out: THREE.Vector3, px: number, py: number, h: number) => {
      const dx = px - this.position.x, dy = py + this.position.z;
      out.set(dx * lx + dy * ly, h - this.position.y, dx * sx - dy * cy).divideScalar(this.size);
    };
    // The hands down on the top (where they went on it) till they push off it.
    const w = u < 0.12 ? u / 0.12 : u < 0.7 ? 1 : Math.max(0, 1 - (u - 0.7) / 0.15);
    for (const [hand, side] of [[this.reach.handL, 1], [this.reach.handR, -1]] as const) {
      local(hand.at, a.hx + lx * 0.2 * side, a.hy + ly * 0.2 * side, a.top + 0.04);
      hand.pole.set(side * 0.6, -0.2, -1);
      hand.w = w;
    }
    // The feet: the ankle a foot's height over where it's put; past the top the far ground counts.
    for (const [foot, [s, h, x], side] of [[this.reach.footL, lead, 1], [this.reach.footR, trail, -1]] as const) {
      local(foot.at, a.x0 + a.fx * s + lx * x, a.y0 + a.fy * s + ly * x, a.floor + h + BODY.footH);
      // Going over, the knee points forward and out; standing, forward.
      const out = Math.min(1, Math.abs(x) / 0.3);
      foot.pole.set(side * (0.1 + 0.6 * out), 0.2, 1);
      foot.w = 1;
    }
    this.pose.mocap = this.mocap;
    this.pose.bend = undefined;
    this.pose.reach = this.reach;
    this.bob = 0;
    this.sprint *= 0.9;
    if (u >= 1 || (drop && u >= 0.8)) {
      // Over: on the feet, going on the way they were going, or off the top to fall from it; the pose eases out.
      this.act = null;
      const out = run ? across * 0.9 : 1.2;
      this.velocity.set(a.fx * out, -a.fy * out);
      this.speed = out;
      this.vy = 0;
      if (!drop) {
        this.position.y = a.land;
        this.grounded = true;
      }
      copyMocap(this.hopFrom, this.mocap);
      this.hop = 1;
      this.pose.reach = undefined;
      this.carriage.reset();
    }
    this.syncObject();
  }

  /**
   * Landing from high up (ISSUES P43), `impact` m/s down: at a run they roll it off, standing they
   * drop to their knees; too high, the legs give or they're knocked flat (main.ts, by `fall`).
   */
  private land(impact: number): void {
    const run = this.speed;
    const flat = () => (this.fall = { vx: this.mapVx * 0.7, vy: this.mapVy * 0.7, vz: -impact * (impact > HARD ? 0.3 : 0.2), low: 0.3, high: impact > HARD ? 1.2 : 0.9 });
    if (run >= ROLL_SPEED && impact <= ROLL_MAX) {
      // Into a roll the way they're going: the fall turned into turning over, some of the run kept.
      this.act = { kind: 'roll', turn: 0, v: Math.min(run, 6.5) * 0.85 };
      this.heading = Math.atan2(this.velocity.x, this.velocity.y);
    } else if (impact > BUCKLE) flat();
    else this.act = { kind: 'crouch', t: 0, T: 0.3 + (impact - HEAVY) * 0.08 };
  }

  /** Rolling (ISSUES P43): turning over as a ball of ROLL_R would on the ground covered, slowing, then up onto the feet running on. */
  private rolling(dt: number): void {
    const a = this.act as Extract<Act, { kind: 'roll' }>;
    a.v = Math.max(2.2, a.v - 3 * dt);
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const ox = this.position.x, oz = this.position.z, feet = this.position.y;
    this.slide(fx * a.v * dt, fz * a.v * dt, feet);
    const covered = Math.hypot(this.position.x - ox, this.position.z - oz);
    a.turn = Math.min(ROLL_END, a.turn + covered / ROLL_R);
    const ground = this.terrain.heightAt(this.position.x, -this.position.z, feet);
    this.position.y = ground;
    this.velocity.set(fx * a.v, fz * a.v);
    this.speed = a.v;
    this.vy = 0;
    this.grounded = true;
    // Curled up through the middle of it, opening out at the end.
    const curl = Math.min(1, a.turn / 0.8, (ROLL_END - a.turn) / 1.0 + 0.2);
    rollPose(this.mocap, a.turn, curl);
    this.pose.mocap = this.mocap;
    this.pose.bend = undefined;
    this.pose.reach = undefined;
    this.bob = 0;
    // Round, stopped by a wall, or off the edge of something: up on the feet.
    const stopped = dt > 0 && covered < a.v * dt * 0.4;
    if (a.turn >= ROLL_END || stopped || ground < feet - STEP_DOWN) {
      this.act = stopped ? { kind: 'stagger', t: 0, T: 0.5, back: true } : null;
      if (stopped) this.velocity.set(0, 0);
      this.speed = Math.hypot(this.velocity.x, this.velocity.y);
      copyMocap(this.hopFrom, this.mocap);
      this.hop = 1;
      this.carriage.reset();
    }
    this.syncObject();
  }

  /**
   * A punch or a shove (ISSUES P44), turned towards `aim` (a heading: the nearest person in front,
   * main.ts) if any. Punches pressed while one is still going follow on from it.
   */
  attack(kind: 'punch' | 'shove'): void {
    if (this.rag || this.swim || this.act) return;
    const b = this.blow;
    if (b) {
      // (Pressed again a moment into it, the next is lined up: pressing early isn't lost.)
      if (kind === 'punch' && b.kind !== 'shove' && b.t > 0.05) b.next = NEXT[b.kind];
      return;
    }
    // A punch soon after the last one goes on from it; otherwise it starts with a jab.
    const first = kind === 'shove' ? 'shove' : this.lastPunch && this.guardHold > GUARD_HOLD - 0.5 ? NEXT[this.lastPunch] : 'jab';
    this.throwBlow(first);
  }

  private lastPunch: Strike | null = null;

  private throwBlow(kind: Strike): void {
    // At whoever is nearest in front, stepping in to them if they're out of reach (the last blow sent them back).
    const at = this.aimer?.(kind === 'shove' ? 1.8 : 2.2) ?? null;
    this.blow = { kind, t: 0, T: BLOW[kind].T, done: false, next: null, aim: at?.heading ?? null, step: 0 };
    if (kind !== 'shove') this.lastPunch = kind;
    this.idle = 0;
  }

  /** Throwing a blow this frame (ISSUES P44): turned to it, and landing it at the moment the arm is out. */
  private blowing(dt: number): void {
    const b = this.blow;
    this.guardHold = Math.max(0, this.guardHold - dt);
    this.guard = b ? Math.min(1, this.guard + dt * 8) : this.guardHold > 0 ? this.guard : Math.max(0, this.guard - dt * 2.5);
    if (!b) return;
    b.t += dt;
    // Till it lands, kept on whoever it's aimed at, lunging in if they're out of reach (stopped by
    // what's in the way, LUNGE at most): they may still be reeling from the last one.
    const left = b.T * STRIKE_LANDS - b.t;
    if (b.aim !== null && left > 0) {
      const at = this.aimer?.(2.2);
      if (at) b.aim = at.heading;
      const short = at ? at.gap - BLOW[b.kind].reach - 0.1 : 0;
      if (short > 0 && b.step < LUNGE) {
        const go = Math.min(short * Math.min(1, dt / left), 3.5 * dt, LUNGE - b.step);
        b.step += go;
        this.slide(Math.sin(this.heading) * go, Math.cos(this.heading) * go, this.position.y);
      }
    }
    if (b.aim !== null) this.heading = wrap(this.heading + THREE.MathUtils.clamp(wrap(b.aim - this.heading), -10 * dt, 10 * dt));
    if (!b.done && b.t >= b.T * STRIKE_LANDS) {
      b.done = true;
      const fx = Math.sin(this.heading), fy = -Math.cos(this.heading), w = BLOW[b.kind];
      // Shoving at a run, the body's own way goes into it.
      const along = Math.max(0, this.mapVx * fx + this.mapVy * fy);
      this.strike = { kind: b.kind, x: this.position.x, y: -this.position.z, z: this.position.y, fx, fy, reach: w.reach, dv: w.dv + (b.kind === 'shove' ? 0.6 * along : 0) };
    }
    if (b.t >= b.T) {
      this.blow = null;
      this.guardHold = GUARD_HOLD;
      if (b.next) this.throwBlow(b.next);
    }
  }

  /**
   * Hit by someone (ISSUES P44): sent (vx, vy) map m/s. The player reels back off it; a hard one, or
   * one too many lately, and they go down. Whatever they were throwing is gone.
   */
  punched(vx: number, vy: number): void {
    if (this.rag || this.swim || this.act?.kind === 'vault' || this.act?.kind === 'roll') return;
    const dv = Math.hypot(vx, vy);
    this.beaten += dv;
    this.blow = null;
    if (dv >= FLOORING_BLOW || this.beaten > FLOORING_BEATING) {
      this.beaten = 0;
      this.fall = { vx, vy, vz: 0.4, low: 1.0, high: 1.7 };
      return;
    }
    this.velocity.set(this.velocity.x + vx * 0.6, this.velocity.y - vy * 0.6);
    this.act = { kind: 'stagger', t: 0, T: 0.3 + 0.12 * dv, back: true };
  }

  /**
   * Into someone at a sprint (ISSUES P43): `closing` m/s between them, of which the other took about
   * half (crowd.ts shoulder); the player loses as much and reels on, or both go down.
   */
  bump(closing: number): void {
    if (this.rag || this.act?.kind === 'vault' || this.act?.kind === 'roll') return;
    const keep = Math.max(0.25, 1 - (0.6 * closing) / (this.speed || 1));
    if (closing > FLOORED_BY_PERSON) {
      this.fall = { vx: this.mapVx * keep, vy: this.mapVy * keep, vz: 0.3, low: 0.25, high: 1.2 };
      return;
    }
    this.velocity.multiplyScalar(keep);
    this.speed *= keep;
    this.act = { kind: 'stagger', t: 0, T: 0.35 + 0.06 * closing, back: false };
  }

  /**
   * On a bike (ISSUES V37): stood up on the pedals the breath goes as at a sprint, sat down it comes
   * back as at a walk. Whether there's breath to stand up.
   */
  pedal(dt: number, hard: boolean): boolean {
    this.breathe(dt, hard ? -1 / SPRINT_BREATH : 1 / RECOVER);
    return !this.winded;
  }

  /** Breath in or out by `rate` a second (ISSUES P43); out of it, winded till some is back. */
  private breathe(dt: number, rate: number): void {
    this.stamina = THREE.MathUtils.clamp(this.stamina + rate * dt, 0, 1);
    if (this.stamina <= 0) this.winded = true;
    else if (this.stamina >= SECOND_WIND) this.winded = false;
  }

  /** Sits the player on a scooter or a bike (feet origin at seatY, seatZ): parents the model to it in a riding pose. */
  mount(parent: THREE.Object3D, seatZ: number, seatY = -0.08, pose: Pose = RIDING, seatX = 0): void {
    parent.add(this.object);
    this.object.position.set(seatX, seatY, seatZ);
    this.object.rotation.set(0, 0, 0);
    // (Astride a scooter, a helmet on: ISSUES V49. And known as the player's seat to the fine tier, fineTier.ts.)
    this.look.helmet = pose === RIDING && seatX === 0;
    this.object.userData.player = true;
    if (pose !== this.pose) Object.assign(this.pose, pose);
    this.pose.mocap = undefined;
    this.pose.bend = undefined;
  }

  /** Puts the player back on foot at a map-space point, on the level of height z. */
  dismount(scene: THREE.Object3D, x: number, north: number, heading: number, z = 0): void {
    scene.add(this.object);
    this.object.visible = true;
    this.look.helmet = false;
    this.teleport(x, north, heading, z);
    // Whatever the seat or a move set (a nod, the hands on the bars) goes; standing at ease from the start.
    Object.assign(this.pose, STANDING);
    this.pose.reach = undefined;
    this.pose.arms = undefined;
    this.pose.mocap = undefined;
    this.idle = 0;
    this.coast = 0;
    this.hop = 0;
  }

  /** Whether the player is in the water, swimming (not yet climbing out). */
  get afloat(): boolean {
    return !!this.swim?.swimming;
  }

  /** In the water (ISSUES P41): swimming the way the keys say; against a bank with a way up, out they climb. */
  private swimming(dt: number, input: Input, cameraYaw: number): void {
    const w = this.swim!;
    const fwd = (input.isDown('KeyW', 'ArrowUp') ? 1 : 0) - (input.isDown('KeyS', 'ArrowDown') ? 1 : 0);
    const side = (input.isDown('KeyD', 'ArrowRight') ? 1 : 0) - (input.isDown('KeyA', 'ArrowLeft') ? 1 : 0);
    const sin = Math.sin(cameraYaw), cos = Math.cos(cameraYaw);
    // Scene (x, z) to map (x, -z).
    const stroke = fwd !== 0 || side !== 0;
    this.breathe(dt, stroke ? -1 / SWIM_BREATH : 1 / REST);
    // Out of breath, the strokes come slower and weaker.
    const k = this.winded ? SWIM_SPENT : 1;
    let sx = (-sin * fwd + cos * side) * k, sz = (-cos * fwd - sin * side) * k;
    // Near the town's edge (the moat's middle): no stroke toward it, the water slows them (ISSUES V45 甲批收尾二).
    if (this.fence && this.fence.room < SWIM_FENCE) {
      const f = this.fence, toward = sx * f.nx - sz * f.ny;
      if (toward > 0) {
        sx -= f.nx * toward;
        sz += f.ny * toward;
      }
    }
    w.step(dt, { x: sx, y: -sz });
    this.position.set(w.x, w.z, -w.y);
    this.heading = w.heading;
    this.speed = w.speed;
    this.velocity.set(Math.sin(w.heading) * w.speed, Math.cos(w.heading) * w.speed);
    this.bob = 0;
    this.sprint = 0;
    this.grounded = true;
    w.pose(this.mocap, dt);
    Object.assign(this.pose, STANDING);
    this.pose.mocap = this.mocap;
    this.pose.hold = false;
    if (w.done) {
      this.swim = null;
      this.position.y = this.terrain.heightAt(w.x, w.y, w.z);
      this.velocity.set(0, 0);
      this.speed = 0;
      this.carriage.reset();
      this.idle = 0;
    }
    this.syncObject();
  }

  /** How fast the player means to go, by how Shift is held. */
  private pace(dt: number, shift: boolean): number {
    if (shift) {
      if (this.shiftHeld === 0 && this.shiftUp < DOUBLE_TAP) this.sprinting = true;
      this.shiftHeld += dt;
      if (this.shiftHeld >= SPRINT_HOLD) this.sprinting = true;
      // Out of breath: no more than a jog till some is back.
      if (this.winded) this.sprinting = false;
      return this.sprinting ? SPRINT_SPEED : JOG_SPEED;
    }
    if (this.shiftHeld > 0) this.shiftUp = 0;
    this.shiftUp += dt;
    this.shiftHeld = 0;
    this.sprinting = false;
    return WALK_SPEED;
  }

  private animate(dt: number): void {
    // By the clips the steps keep pace with the ground covered; turning on the spot, the feet shuffle round.
    const steps = this.grounded ? this.carriage.shuffle(this.speed) : this.speed;
    this.phase = mocapClip(GAIT.walk) ? stepPhase(this.phase, steps, dt, GAIT) : this.phase + dt * (4 + this.speed * 1.6);
    walkPose(this.pose, this.phase, Math.min(1, this.speed / 1.5), THREE.MathUtils.clamp((this.speed - 1.5) / (SPRINT_SPEED - 1.5), 0, 1));
    if (!this.grounded) {
      // Knees up in a jump.
      this.pose.kneeL = this.pose.kneeR = 0.9;
      this.pose.legL = this.pose.legR = -0.45;
    }
    this.idle += dt;
    this.airTime = this.grounded ? 0 : this.airTime + dt;
    // Into the jump pose quickly on leaving the ground, and out of it as quickly on landing.
    this.air = THREE.MathUtils.clamp(this.air + (this.grounded ? -dt * 6 : dt * 8), 0, 1);
    const jump = mocapClip('Jump_Loop');
    this.pose.reach = undefined;
    this.pose.arms = undefined;
    this.pose.fist = undefined;
    this.pose.palms = undefined;
    this.hop = Math.max(0, this.hop - dt / HOP_OFF);
    if (gaitPose(this.mocap, steps, this.phase, this.idle, GAIT)) {
      // Standing: the arms of the Quaternius idle (a little out from the body, the elbows bent) blended into the
      // motion-captured stance, whose arms hang straight down the sides (ISSUES B100); and the chest ahead of
      // the hips through a turn on the spot.
      const idle = mocapClip('Idle_Loop'), still = THREE.MathUtils.clamp(1 - this.speed / 0.6, 0, 1);
      if (idle && still > 0) {
        const sample = idle.sample(this.idle, this.idleFrom);
        for (const b of IDLE_ARMS) this.mocap.q[b].slerp(sample.q[b], 0.35 * still);
      }
      this.pose.twist = THREE.MathUtils.clamp(this.carriage.turnRate * 0.25, -0.35, 0.35);
      if (jump && this.air > 0) blendMocap(this.mocap, jump.sample(this.airTime, this.jump), this.air);
      // Coming out of the saddle into the run.
      if (this.hop > 0) blendMocap(this.mocap, this.hopFrom, this.hop * this.hop * (3 - 2 * this.hop));
      this.bob = this.mocap.hip.y;
      this.pose.bend = this.carriage.apply(this.mocap);
      this.moves(dt);
      this.stairStep(dt);
      this.pose.mocap = this.mocap;
    } else {
      this.bob = 0;
      this.pose.bend = undefined;
      this.pose.mocap = undefined;
    }
  }

  private slope = 0;
  private readonly stairFootQ = new THREE.Quaternion();
  private readonly stairX = new THREE.Vector3(1, 0, 0);

  /** Terrain-adaptive stair/slope Foot-IK & posture so walking up/down bridges, pagoda & entrance stairs looks natural. */
  private stairStep(dt: number): void {
    if (!this.grounded || this.pose.reach || this.air > 0.05) {
      this.slope = THREE.MathUtils.damp(this.slope, 0, 12, dt);
      return;
    }
    const px = this.position.x, py = -this.position.z, ref = this.position.y;
    const sn = Math.sin(this.heading), cs = Math.cos(this.heading);
    const hAhead = this.terrain.heightAt(px + sn * 0.32, py + cs * 0.32, ref);
    const hBehind = this.terrain.heightAt(px - sn * 0.32, py - cs * 0.32, ref);
    const rawSlope = THREE.MathUtils.clamp((hAhead - hBehind) / 0.64, -0.95, 0.95);
    this.slope = dt > 0 && dt < 0.2 ? THREE.MathUtils.damp(this.slope, rawSlope, 10, dt) : rawSlope;
    const stairW = THREE.MathUtils.smoothstep(Math.abs(this.slope), 0.14, 0.34);
    if (stairW <= 0.01) return;

    const moving = THREE.MathUtils.smoothstep(this.speed, 0.08, 0.65);
    const up = this.slope > 0;
    // Lean forward ascending stairs, keep torso upright/slightly back descending while looking slightly down at treads
    const lean = up ? this.slope * 0.34 : this.slope * 0.16;
    this.pose.bend = (this.pose.bend ?? 0) + lean * stairW * (0.35 + 0.65 * moving);
    this.pose.head = (this.pose.head ?? 0) + (up ? -0.06 : 0.16) * stairW;

    let hipDrop = 0;
    const strideHalf = 0.24 * moving;
    for (const left of [true, false]) {
      const side = left ? 1 : -1;
      const ik = left ? this.reach.footL : this.reach.footR;
      const fPhase = this.phase + (left ? 0 : Math.PI);
      const fz = Math.sin(fPhase) * strideHalf;
      const lift = Math.max(0, Math.cos(fPhase)) * moving;
      const hFoot = this.terrain.heightAt(px + sn * fz, py + cs * fz, ref);
      const dy = THREE.MathUtils.clamp(hFoot - ref, -0.34, 0.34);
      const arc = (up ? 0.125 : 0.055) * lift;
      ik.at.set(side * 0.105, BODY.footH + dy + arc, fz);
      ik.pole.set(side * 0.08, 0.25, 1);
      ik.w = stairW;
      const anklePitch = (up ? -0.22 : 0.24) * lift;
      this.stairFootQ.setFromAxisAngle(this.stairX, anklePitch);
      this.mocap.q[left ? BONE.footL : BONE.footR].slerp(this.stairFootQ, stairW);
      hipDrop = Math.min(hipDrop, dy - fz * fz * 0.6);
    }
    this.reach.handL.w = this.reach.handR.w = 0;
    this.mocap.hip.y = THREE.MathUtils.lerp(this.mocap.hip.y, hipDrop - 0.022 + 0.008 * Math.cos(this.phase * 2), stairW);
    this.bob = this.mocap.hip.y;
    this.pose.reach = this.reach;
  }

  /** Over the walk (ISSUES P43): down on the knees off a hard landing, reeling with the arms out, out of breath. */
  private moves(dt: number): void {
    const a = this.act;
    if (a?.kind === 'crouch') {
      // Down at once as the legs take it, held, and slowly up again.
      const u = a.t / a.T, k = u < 0.15 ? u / 0.15 : u < 0.55 ? 1 : 1 - (u - 0.55) / 0.45;
      crouchPose(this.moved, 1);
      blendMocap(this.mocap, this.moved, k);
      // The feet stay flat on the ground under the hips, the knees pointing on.
      for (const [foot, side] of [[this.reach.footL, 1], [this.reach.footR, -1]] as const) {
        foot.at.set(0.12 * side, BODY.footH, 0.04);
        foot.pole.set(0.1 * side, 0.3, 1);
        foot.w = k;
      }
      this.reach.handL.w = this.reach.handR.w = 0;
      this.pose.reach = this.reach;
      this.bob = this.mocap.hip.y;
    } else if (a?.kind === 'stagger') {
      const u = a.t / a.T, k = Math.sin(Math.PI * Math.min(1, u * 1.4)) * (1 - u * 0.3);
      staggerArms(this.mocap, k, !!a.back, a.t);
      this.pose.bend = (this.pose.bend ?? 0) + (a.back ? -0.3 : 0.35) * k;
    } else if (this.blow || this.guard > 0) {
      // Fists up, and the blow (ISSUES P44): leant into it a little.
      const b = this.blow, u = b ? b.t / b.T : 0;
      strikePose(this.mocap, this.guard, b?.kind ?? null, u, this.palms);
      this.pose.palms = this.palms;
      // Fists made as they come up; a shove is with the hands open.
      const f = b?.kind === 'shove' ? 0 : Math.max(this.guard, b ? 1 : 0);
      this.pose.fist = [f, f];
      const into = b ? Math.sin(Math.PI * Math.min(1, u / 0.6)) : 0;
      this.pose.bend = (this.pose.bend ?? 0) + 0.08 * this.guard + (b?.kind === 'shove' ? 0.25 : 0.12) * into;
      this.pose.arms = 'clip';
    } else if (this.stamina < 0.35 && this.speed < 2) {
      // Winded: bent over a little, heaving.
      this.pant += dt * 5;
      const k = 1 - this.stamina / 0.35;
      this.pose.bend = (this.pose.bend ?? 0) + k * (0.18 + 0.04 * Math.sin(this.pant));
    }
  }

  private syncObject(): void {
    this.object.position.copy(this.position);
    // All three: lying limp the body's matrix was decomposed into the object, and a heading past a
    // right angle comes out as (π, π − h, π), which with only y set again draws the figure facing
    // π − heading: walking backwards (ISSUES P28).
    this.object.rotation.set(0, this.heading, 0);
    this.object.scale.setScalar(1);
  }
}
