import * as THREE from 'three';
import type { Input } from './input';
import type { WallCollider } from '../world/collision';
import { STEP, type Terrain } from '../world/terrain';
import { HERO_LOOK, RIDING, STANDING, walkPose, type Look, type Pose } from '../people/figures';
import { WALKING, blendMocap, gaitPose, mocapClip, newMocapPose, stepPhase, type Gait } from '../people/mocap';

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
const ACCEL = 18;
const GRAVITY = 22;
const JUMP_SPEED = 6.5;
const RADIUS = 0.35;
const MAX_STEP = 0.25;
/** Walking down a slope (a bridge) sticks to it rather than hopping off. */
const STEP_DOWN = 0.35;
/** How quickly the feet catch up with ground that rises under them (1/s): steps and ramps without a jolt. */
const CLIMB_RATE = 25;
/** The player stands a little less straight than people in the street (mocap.ts calmMocap). */
const GAIT: Gait = { ...WALKING, calm: 0.3 };

export class Player {
  /** Where the player is drawn (an empty transform; the figure itself goes in the shared FigureBatch). */
  readonly object = new THREE.Group();
  readonly look: Look = HERO_LOOK;
  readonly pose: Pose = { ...STANDING };
  /** Scene-space position of the feet. */
  readonly position = new THREE.Vector3();
  heading = 0;
  speed = 0;
  private vy = 0;
  private grounded = true;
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
    this.position.set(x, this.terrain.heightAt(x, north, ref), -north);
    this.vy = 0;
    this.grounded = true;
    this.speed = 0;
    if (heading !== undefined) this.heading = heading;
    this.syncObject();
  }

  update(dt: number, input: Input, cameraYaw: number): void {
    const fwd = (input.isDown('KeyW', 'ArrowUp') ? 1 : 0) - (input.isDown('KeyS', 'ArrowDown') ? 1 : 0);
    const side = (input.isDown('KeyD', 'ArrowRight') ? 1 : 0) - (input.isDown('KeyA', 'ArrowLeft') ? 1 : 0);
    const sin = Math.sin(cameraYaw), cos = Math.cos(cameraYaw);
    // Camera forward is (-sin, -cos) on the ground; right is (cos, -sin).
    this.move.set(-sin * fwd + cos * side, 0, -cos * fwd - sin * side);
    const moving = this.move.lengthSq() > 0;
    const target = moving ? this.pace(dt, input.isDown('ShiftLeft', 'ShiftRight')) : 0;
    this.speed += THREE.MathUtils.clamp(target - this.speed, -ACCEL * dt, ACCEL * dt);

    if (moving) {
      this.move.normalize();
      const want = Math.atan2(this.move.x, this.move.z);
      let delta = want - this.heading;
      delta = Math.atan2(Math.sin(delta), Math.cos(delta));
      this.heading += delta * Math.min(1, dt * 12);
    }

    // Move along the facing direction in sub-steps so we can't tunnel through walls.
    const dist = this.speed * dt;
    const steps = Math.max(1, Math.ceil(dist / MAX_STEP));
    const dx = (Math.sin(this.heading) * dist) / steps;
    const dz = (Math.cos(this.heading) * dist) / steps;
    const feet = this.position.y;
    for (let i = 0; i < steps; i++) {
      this.mapPos.x = this.position.x + dx;
      this.mapPos.y = -(this.position.z + dz);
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

    const ground = this.terrain.heightAt(this.position.x, -this.position.z, feet);
    if (this.grounded && input.consume('Space')) {
      this.vy = JUMP_SPEED;
      this.grounded = false;
    }
    this.vy -= GRAVITY * dt;
    let y = feet + this.vy * dt;
    if (y <= ground || (this.grounded && this.vy <= 0 && y - ground < STEP_DOWN)) {
      // Ease up onto a step or up a ramp rather than popping up in one frame.
      y = this.grounded && ground > feet ? ground - (ground - feet) * Math.exp(-dt * CLIMB_RATE) : ground;
      this.vy = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }
    this.position.y = y;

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
  }

  /** Puts the player back on foot at a map-space point, on the level of height z. */
  dismount(scene: THREE.Object3D, x: number, north: number, heading: number, z = 0): void {
    scene.add(this.object);
    this.object.visible = true;
    this.teleport(x, north, heading, z);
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
    // By the clips the steps keep pace with the ground covered.
    this.phase = mocapClip(GAIT.walk) ? stepPhase(this.phase, this.speed, dt, GAIT) : this.phase + dt * (4 + this.speed * 1.6);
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
    if (gaitPose(this.mocap, this.speed, this.phase, this.idle, GAIT)) {
      if (jump && this.air > 0) blendMocap(this.mocap, jump.sample(this.airTime, this.jump), this.air);
      this.pose.mocap = this.mocap;
    } else {
      this.pose.mocap = undefined;
    }
  }

  private syncObject(): void {
    this.object.position.copy(this.position);
    this.object.rotation.y = this.heading;
  }
}
