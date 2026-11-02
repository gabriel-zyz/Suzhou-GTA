import * as THREE from 'three';
import { BONE, MOCAP_BONES, type MocapPose } from './mocap';
import { BODY } from './body';

// How a body carries itself because of how it is moving, on top of the clips (mocap.ts): it leans
// into a turn as far as the turn needs (a body going round at v with turn rate ω leans by
// atan(v ω / g) to keep its balance), forward while speeding up and back while slowing down, and a
// little further forward the faster it runs. The lean is about the feet, which stay where they are.

const G = 9.81;
/** How far the clips' hips are above the ground (m): the lean turns the body about the feet, this far below. */
const PIVOT = BODY.hipY;
/** Leaning into a turn: the hips and legs take all of it, the upper body less, and the head keeps nearly level. */
const LEAN_SHARE: number[] = MOCAP_BONES.map((b) => (b === 'head' ? 0.45 : b === 'chest' || b.startsWith('upper') || b.startsWith('fore') || b.startsWith('hand') ? 0.7 : 1));

const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const Z = new THREE.Vector3(0, 0, 1);
const Y = new THREE.Vector3(0, 1, 0);
const qLean = new THREE.Quaternion();
const qLook = new THREE.Quaternion();
/** The furthest the head turns to look at something (rad), and how fast it gets there (1/s). */
const LOOK_MAX = 1.0, LOOK_RATE = 5;

export interface CarriageStyle {
  /** The most it will lean into a turn (rad). */
  maxLean: number;
  /** Share of the lean the turn calls for that it actually leans (people lean a little less than balance needs). */
  leanShare: number;
  /** Forward lean per m/s² of speeding up (rad), and the most forward and back. */
  pitchPerAccel: number;
  maxPitch: number;
  minPitch: number;
}

/** The player, quick on their feet. */
export const BRISK: CarriageStyle = { maxLean: 0.36, leanShare: 0.8, pitchPerAccel: 0.03, maxPitch: 0.14, minPitch: -0.1 };
/** People in the street, who don't throw themselves about. */
export const CALM: CarriageStyle = { maxLean: 0.22, leanShare: 0.7, pitchPerAccel: 0.025, maxPitch: 0.1, minPitch: -0.06 };

/** One walker's lean into turns and forward or back, followed from their heading and speed each frame. */
export class Carriage {
  /** Leaning to their left (rad; negative to the right). */
  lean = 0;
  /** Leaning forward from the waist (rad; negative back). */
  pitch = 0;
  /** How fast they are turning (rad/s, positive to their left) and speeding up (m/s²), smoothed. */
  turnRate = 0;
  /** Seconds of stepping left after a turn on the spot, so the feet come round and settle rather than stop dead (ISSUES B100). */
  private settle = 0;
  accel = 0;
  private lastHeading = NaN;
  private lastSpeed = NaN;
  /** Where the head is turned to look, left of the body's way (rad), and where it is turning to (ISSUES P55). */
  look = 0;
  private wantLook = 0;

  constructor(private readonly style: CarriageStyle = CALM) {}

  /** Turns the head towards something `yaw` left of the body's way (rad; 0 looks ahead), over a moment. */
  setLook(yaw: number): void {
    this.wantLook = THREE.MathUtils.clamp(yaw, -LOOK_MAX, LOOK_MAX);
  }

  /** Starts afresh (a teleport, getting off a scooter): no turn or speeding up from before. */
  reset(): void {
    this.lastHeading = this.lastSpeed = NaN;
    this.turnRate = this.accel = this.lean = this.pitch = this.look = this.wantLook = 0;
  }

  /** Follows the heading (rad; increasing turns left) and speed (m/s) this frame. `grounded` false: in the air, no new lean. */
  update(dt: number, heading: number, speed: number, grounded = true): void {
    if (dt <= 0) return;
    const s = this.style;
    if (!Number.isNaN(this.lastHeading)) {
      this.turnRate += (THREE.MathUtils.clamp(wrap(heading - this.lastHeading) / dt, -12, 12) - this.turnRate) * ease(12, dt);
      this.settle = Math.abs(this.turnRate) > 0.8 ? 0.45 : Math.max(0, this.settle - dt);
      this.accel += ((speed - this.lastSpeed) / dt - this.accel) * ease(8, dt);
    }
    this.lastHeading = heading;
    this.lastSpeed = speed;
    const lean = grounded ? THREE.MathUtils.clamp(Math.atan((speed * this.turnRate) / G) * s.leanShare, -s.maxLean, s.maxLean) : this.lean;
    this.lean += (lean - this.lean) * ease(7, dt);
    // Speeding up leans forward, slowing down back, and running fast forward a little more.
    const run = THREE.MathUtils.clamp((speed - 4.4) / 2.8, 0, 1) * 0.1;
    const pitch = grounded ? THREE.MathUtils.clamp(this.accel * s.pitchPerAccel, s.minPitch, s.maxPitch) + run : this.pitch;
    this.pitch += (pitch - this.pitch) * ease(5, dt);
    this.look += (this.wantLook - this.look) * ease(LOOK_RATE, dt);
  }

  /** Step speed for someone turning on the spot: their feet shuffle round rather than the body spinning on them (m/s). */
  shuffle(speed: number): number {
    return Math.max(speed, Math.min(0.6, Math.abs(this.turnRate) * 0.22), this.settle > 0 ? 0.8 : 0);
  }

  /** Leans a clip's pose about the feet; returns the forward lean for the waist (Pose.bend). */
  apply(pose: MocapPose): number {
    const a = this.lean;
    if (Math.abs(a) > 1e-4) {
      for (let i = 0; i < pose.q.length; i++) pose.q[i].premultiply(qLean.setFromAxisAngle(Z, -a * LEAN_SHARE[i]));
      // Turned about the hips the feet would swing out: move the hips over so they stay put.
      pose.hip.x += PIVOT * Math.sin(a);
      pose.hip.y -= PIVOT * (1 - Math.cos(a));
    }
    // The head turned to what they look at (the body's frame faces +z, +x to its left: a turn about +y looks left).
    if (Math.abs(this.look) > 1e-3) pose.q[BONE.head].premultiply(qLook.setFromAxisAngle(Y, this.look));
    return this.pitch;
  }
}

