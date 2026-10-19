import * as THREE from 'three';
import type { Input } from './input';
import type { WallCollider } from '../world/collision';
import { STEP, type Terrain } from '../world/terrain';
import { HERO_LOOK, RIDING, STANDING, walkPose, type Look, type Pose } from '../people/figures';
import { WALKING, blendMocap, copyMocap, gaitPose, mocapClip, newMocapPose, stepPhase, type Gait, type MocapPose } from '../people/mocap';
import { BRISK, Carriage } from '../people/motion';
import type { Ragdoll, Ragdolls } from '../people/ragdoll';
import { Swimmer, type WaterExits } from '../people/swim';

/** Anything else the player can bump into (parked vehicles), at height z. */
export interface Obstacles {
  resolveCircle(pos: { x: number; y: number }, radius: number, z: number): void;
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
/**
 * Turning at most (rad/s): round on the spot at a walk, a wide arc at a sprint. Turning right round
 * at a run means slowing nearly to a stop first.
 */
const TURN_WALK = 12.5, TURN_JOG = 7.5, TURN_SPRINT = 3.6;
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

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Player {
  /** Where the player is drawn (an empty transform; the figure itself goes in the shared FigureBatch). */
  readonly object = new THREE.Group();
  readonly look: Look = HERO_LOOK;
  readonly pose: Pose = { ...STANDING };
  /** Scene-space position of the feet. */
  readonly position = new THREE.Vector3();
  heading = 0;
  /** Speed over the ground (m/s), and the velocity it makes (scene x and z). */
  speed = 0;
  private readonly velocity = new THREE.Vector2();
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
    this.position.set(x, this.terrain.heightAt(x, north, ref), -north);
    this.vy = 0;
    this.grounded = true;
    this.speed = 0;
    this.velocity.set(0, 0);
    if (heading !== undefined) this.heading = heading;
    this.carriage.reset();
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
    // Out of the water if they were in it (a blast over the canal).
    this.swim = null;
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
    let along = this.velocity.x * fx + this.velocity.y * fz;
    const sx = this.velocity.x - fx * along, sz = this.velocity.y - fz * along;
    const rate = !this.grounded ? AIR
      : target > along + 0.05 ? (along < 0.8 ? START : along < 1.6 ? PICK_UP : target > 4.8 ? WIND_UP : STRIDE_OUT)
      : this.coast > 0 ? RUN_OUT : target > 0.5 ? EASE_OFF : STOP;
    along += THREE.MathUtils.clamp(target - along, -rate * dt, rate * dt);
    along = Math.max(0, along);
    const grip = this.grounded ? Math.exp(-GRIP * dt) : 1;
    this.velocity.set(fx * along + sx * grip, fz * along + sz * grip);

    // Move in sub-steps so we can't tunnel through walls.
    const ox = this.position.x, oz = this.position.z;
    const mx = this.velocity.x * dt, mz = this.velocity.y * dt;
    const steps = Math.max(1, Math.ceil(Math.hypot(mx, mz) / MAX_STEP));
    const feet = this.position.y;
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
    // Held up by a wall (or sliding along it): only what was actually covered carries on, so the
    // player doesn't run on the spot against it.
    // Never quicker than before, though: over a very short frame a push out of a wall is a fling (ISSUES P24).
    if (dt > 0) {
      const gx = (this.position.x - ox) / dt, gz = (this.position.z - oz) / dt;
      if (Math.hypot(gx - this.velocity.x, gz - this.velocity.y) > 0.3) {
        const k = Math.min(1, Math.hypot(this.velocity.x, this.velocity.y) / (Math.hypot(gx, gz) || 1));
        this.velocity.set(gx * k, gz * k);
      }
    }
    this.speed = Math.hypot(this.velocity.x, this.velocity.y);

    const ground = this.terrain.heightAt(this.position.x, -this.position.z, feet);
    this.coyote = this.grounded ? COYOTE : this.coyote - dt;
    this.jumpBuffer = input.consume('Space') ? JUMP_BUFFER : this.jumpBuffer - dt;
    if (this.jumpBuffer > 0 && this.coyote > 0) {
      // A run-up jumps a little higher.
      this.vy = JUMP_SPEED + Math.min(1, this.speed / SPRINT_SPEED) * 0.7;
      this.grounded = false;
      this.coyote = this.jumpBuffer = 0;
    }
    this.vy -= GRAVITY * dt;
    let y = feet + this.vy * dt;
    if (y <= ground || (this.grounded && this.vy <= 0 && y - ground < STEP_DOWN)) {
      if (!this.grounded) this.landed = Math.max(this.landed, -this.vy);
      // Ease up onto a step or up a ramp rather than popping up in one frame.
      y = this.grounded && ground > feet ? ground - (ground - feet) * Math.exp(-dt * CLIMB_RATE) : ground;
      this.vy = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }
    this.position.y = y;

    this.carriage.update(dt, this.heading, this.speed, this.grounded);
    this.sprint += ((this.sprinting && this.speed > 5 ? 1 : 0) - this.sprint) * Math.min(1, dt * 3);
    this.animate(dt);
    this.syncObject();
  }

  /** Sits the player on a scooter or a bike (feet origin at seatY, seatZ): parents the model to it in a riding pose. */
  mount(parent: THREE.Object3D, seatZ: number, seatY = -0.08, pose: Pose = RIDING, seatX = 0): void {
    parent.add(this.object);
    this.object.position.set(seatX, seatY, seatZ);
    this.object.rotation.set(0, 0, 0);
    if (pose !== this.pose) Object.assign(this.pose, pose);
    this.pose.mocap = undefined;
    this.pose.bend = undefined;
  }

  /** Puts the player back on foot at a map-space point, on the level of height z. */
  dismount(scene: THREE.Object3D, x: number, north: number, heading: number, z = 0): void {
    scene.add(this.object);
    this.object.visible = true;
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
    const sx = -sin * fwd + cos * side, sz = -cos * fwd - sin * side;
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
    this.hop = Math.max(0, this.hop - dt / HOP_OFF);
    if (gaitPose(this.mocap, steps, this.phase, this.idle, GAIT)) {
      if (jump && this.air > 0) blendMocap(this.mocap, jump.sample(this.airTime, this.jump), this.air);
      // Coming out of the saddle into the run.
      if (this.hop > 0) blendMocap(this.mocap, this.hopFrom, this.hop * this.hop * (3 - 2 * this.hop));
      this.bob = this.mocap.hip.y;
      this.pose.bend = this.carriage.apply(this.mocap);
      this.pose.mocap = this.mocap;
    } else {
      this.bob = 0;
      this.pose.bend = undefined;
      this.pose.mocap = undefined;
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
