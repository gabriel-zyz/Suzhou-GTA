import * as THREE from 'three';
import { VehicleType, WHEELS, type WheelSpot } from './models';

// A moving vehicle's body on its springs, and its wheels rolling and steering. The body is a mass
// on springs: speeding up squats it back (nose up), braking pitches it forward, cornering rolls it
// towards the outside of the turn, and when the road under it steps (a kerb, a bridge's hump) it
// lags behind and springs back. Each of these is a damped spring driven by what the vehicle is
// doing, so the body overshoots a little and settles, as a real one does. Scooters and bikes lean
// into turns instead (traffic.ts, drive.ts), so only their wheels turn here.

export interface Springs {
  /** Body pitch for each m/s² of speeding up or braking (rad). */
  pitch: number;
  /** Body roll for each m/s² sideways, going round a bend (rad). */
  roll: number;
  /** How quickly the body bobs on its springs (Hz), and how soon that dies away (damping ratio). */
  hz: number;
  damping: number;
}

/** Cars: about 3° nose-down braking hard, 3° roll in a brisk turn; a bus is softer, slower and rolls more. */
const SPRINGS: Record<VehicleType, Springs | null> = {
  [VehicleType.Car]: { pitch: 0.007, roll: 0.011, hz: 1.5, damping: 0.45 },
  [VehicleType.Bus]: { pitch: 0.005, roll: 0.016, hz: 1.0, damping: 0.35 },
  [VehicleType.Ebike]: null,
  [VehicleType.Bike]: null,
};
/** Furthest the body pitches or rolls (rad, about 5°), and rides up or down (m). */
const MAX_TILT = 0.09;
const MAX_LIFT = 0.12;
/** Furthest the front wheels turn (rad). */
const MAX_STEER = 0.6;

/** A moving vehicle's springs and wheels. */
export interface Sway {
  /** Nose up (rad), roll to its right (rad), height above where it rests (m), and how fast each changes. */
  pitch: number;
  pitchV: number;
  roll: number;
  rollV: number;
  lift: number;
  liftV: number;
  /** How far round the wheels have turned (rad), and the front wheels' steer (rad, + to the left). */
  spin: number;
  steer: number;
  /** Last step's speed, heading and ground height (`fresh` before the first). */
  speed: number;
  heading: number;
  ground: number;
  fresh: boolean;
  /** Its wheels, where they aren't its type's (a car's are its model's: models.wheelSpots). */
  spots?: WheelSpot[];
  /** Its springs, where they aren't its type's (a car's are its kind's: an SUV rolls more, a van pitches more; ISSUES V21). */
  springs?: Springs;
}

export const newSway = (spots?: WheelSpot[], springs?: Springs): Sway => ({ pitch: 0, pitchV: 0, roll: 0, rollV: 0, lift: 0, liftV: 0, spin: 0, steer: 0, speed: 0, heading: 0, ground: 0, fresh: true, spots, springs });

/** Speeding up of a damped spring at x moving at v, pulled towards `target` (w: 2π × its frequency). */
const pull = (x: number, v: number, target: number, w: number, damping: number) => w * w * (target - x) - 2 * damping * w * v;

/**
 * Moves a vehicle's springs and wheels on by `dt` s: going at `speed` (m/s, forward +), facing
 * `heading` (scene heading, + turns left), the road under it at height `ground`. `steer`: the front
 * wheels' angle if known (the player's), otherwise worked out from how fast it turns.
 */
export function swayStep(s: Sway, type: VehicleType, dt: number, speed: number, heading: number, ground: number, steer?: number): void {
  if (dt <= 0) return;
  if (s.fresh) {
    s.speed = speed;
    s.heading = heading;
    s.ground = ground;
    s.fresh = false;
  }
  const wheels = s.spots ?? WHEELS[type];
  const accel = THREE.MathUtils.clamp((speed - s.speed) / dt, -15, 15);
  const turn = Math.atan2(Math.sin(heading - s.heading), Math.cos(heading - s.heading)) / dt;
  s.spin = (s.spin + (speed * dt) / wheels[0].r) % (Math.PI * 2);
  // A bicycle model: turning at `turn` rad/s at this speed takes this much lock.
  const base = wheels[0].z - wheels[wheels.length - 1].z;
  const want = steer ?? Math.atan((base * turn) / Math.max(Math.abs(speed), 1.5)) * Math.sign(speed || 1);
  s.steer += (THREE.MathUtils.clamp(want, -MAX_STEER, MAX_STEER) - s.steer) * Math.min(1, dt * 8);
  const k = s.springs ?? SPRINGS[type];
  if (k) {
    // Over a kerb or onto a step the body is left behind by the wheels, then catches up.
    const rise = ground - s.ground;
    if (Math.abs(rise) < 0.4) s.lift = THREE.MathUtils.clamp(s.lift - rise, -MAX_LIFT, MAX_LIFT);
    const pitch = THREE.MathUtils.clamp(k.pitch * accel, -MAX_TILT, MAX_TILT);
    // Going round to the left (turn > 0), the body rolls out to the right.
    const roll = THREE.MathUtils.clamp(k.roll * speed * turn, -MAX_TILT, MAX_TILT);
    // In short steps, so a long frame doesn't throw the springs out.
    const w = Math.PI * 2 * k.hz, wl = w * 1.4;
    for (let t = dt; t > 1e-6; t -= 1 / 60) {
      const h = Math.min(t, 1 / 60);
      s.pitchV += pull(s.pitch, s.pitchV, pitch, w, k.damping) * h;
      s.pitch += s.pitchV * h;
      s.rollV += pull(s.roll, s.rollV, roll, w, k.damping) * h;
      s.roll += s.rollV * h;
      s.liftV += pull(s.lift, s.liftV, 0, wl, k.damping) * h;
      s.lift += s.liftV * h;
    }
  }
  s.speed = speed;
  s.heading = heading;
  s.ground = ground;
}

const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const pivot = new THREE.Vector3();
const scale = new THREE.Vector3();

/**
 * The body on its springs, in the vehicle's frame (on the ground, nose along +z): pitched and
 * rolled about the middle of the wheelbase at axle height, and lifted.
 */
export function bodyMatrix(out: THREE.Matrix4, s: Sway, type: VehicleType): THREE.Matrix4 {
  if (!SPRINGS[type] && !s.springs) return out.identity();
  const w = s.spots ?? WHEELS[type];
  pivot.set(0, w[0].r, (w[0].z + w[w.length - 1].z) / 2);
  out.makeRotationFromEuler(euler.set(-s.pitch, 0, s.roll));
  // Turn about the pivot: p + lift - R p.
  const e = out.elements;
  const rx = e[0] * pivot.x + e[4] * pivot.y + e[8] * pivot.z;
  const ry = e[1] * pivot.x + e[5] * pivot.y + e[9] * pivot.z;
  const rz = e[2] * pivot.x + e[6] * pivot.y + e[10] * pivot.z;
  return out.setPosition(pivot.x - rx, pivot.y + s.lift - ry, pivot.z - rz);
}

/** A wheel in the vehicle's frame: at its place, steered if it's a front one, turned as far as it has rolled. */
export function wheelMatrix(out: THREE.Matrix4, s: Sway, w: WheelSpot): THREE.Matrix4 {
  out.makeRotationFromEuler(euler.set(s.spin, w.steer ? s.steer : 0, 0));
  if (w.k && w.k !== 1) out.scale(scale.setScalar(w.k));
  return out.setPosition(w.x, w.y, w.z);
}
