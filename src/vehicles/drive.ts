import * as THREE from 'three';
import type { Input } from '../player/input';
import type { WallCollider } from '../world/collision';
import { STEP, type Terrain } from '../world/terrain';
import type { Fleet, Vehicle } from './fleet';
import { BIKE, VehicleType, isCycle } from './models';
import { swayStep } from './suspension';
import { CARS, carLayout } from './cars';
import { NIGHT } from '../world/night';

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
}

/** How quickly the pedals go down and come up (1/s): power and braking build over a moment. */
const PEDAL = 6;

export const HANDLING: Record<VehicleType, Handling> = {
  [VehicleType.Car]: {
    maxSpeed: 24, accel: 7, brake: 14, maxReverse: 7, maxSteer: 0.6, steerFalloff: 10, wheelbase: 2.7,
    circles: [-1.45, 0, 1.45], radius: 0.9, cameraHeight: 1.4, cameraDistance: 7.5,
  },
  [VehicleType.Ebike]: {
    maxSpeed: 12.5, accel: 6, brake: 10, maxReverse: 2.5, maxSteer: 0.7, steerFalloff: 9, wheelbase: 1.2,
    circles: [-0.5, 0.5], radius: 0.38, cameraHeight: 1.5, cameraDistance: 5,
  },
  [VehicleType.Bus]: {
    maxSpeed: 17, accel: 3.2, brake: 9, maxReverse: 4, maxSteer: 0.55, steerFalloff: 8, wheelbase: 6.2,
    circles: [-4.75, -1.6, 1.6, 4.75], radius: 1.3, cameraHeight: 3, cameraDistance: 15,
  },
  // A shared bike under leg power: slow to get going, about 23 km/h flat out, and it freewheels a
  // long way. Backwards it's only pushed, at a shuffle.
  [VehicleType.Bike]: {
    maxSpeed: 6.5, accel: 1.7, brake: 4.5, maxReverse: 0.8, maxSteer: 0.75, steerFalloff: 6, wheelbase: 1.07,
    circles: [-0.45, 0.45], radius: 0.3, cameraHeight: 1.5, cameraDistance: 4.6, roll: 0.15, drag: 0.006,
  },
};

const MAX_STEP = 0.3;

/** Moving or breakable things the player's vehicle can hit besides walls and parked vehicles (AI traffic, railings), at height z. */
export interface Collidable {
  resolveCircle(pos: { x: number; y: number }, radius: number, z: number): void;
  /**
   * Knocks over light things (riders, railings) the circle touches at speed (vx, vy) when driving
   * a vehicle of `type`; returns the share of speed kept.
   */
  strike?(pos: { x: number; y: number }, radius: number, z: number, vx: number, vy: number, type: VehicleType): number;
  /** It moves when hit (traffic): `strike` already traded momentum, so pushing clear of it costs no more speed. */
  soft?: boolean;
}

/** Ground that can be driven over but drags and shakes the body: the hedges of the planted belts. */
export interface Rough {
  contains(x: number, y: number): boolean;
  /** Called each frame (dt s long) the vehicle ploughs through at (x, y), ground height z, moving at (vx, vy). */
  trample?(x: number, y: number, z: number, vx: number, vy: number, dt: number): void;
}

/** Arcade driving model for the vehicle the player is in. */
export class Driver {
  /** Speed along the heading (m/s, negative reversing), and sideways, right of it, while sliding. */
  speed = 0;
  slip = 0;
  private steer = 0;
  /** How far the accelerator and the brake (or reverse) are down (0..1). */
  private gas = 0;
  private back = 0;
  lean = 0;
  /** Crank angle of a pedalled bike (rad, see pedalPose). */
  crank = 0;
  /** How hard the body is being shaken (0..1), driving through hedges. */
  private shake = 0;
  readonly handling: Handling;
  private readonly circle = { x: 0, y: 0 };

  constructor(
    readonly vehicle: Vehicle,
    private readonly walls: WallCollider,
    private readonly fleet: Fleet,
    private readonly terrain: Terrain,
    private readonly others: Collidable[] = [],
    private readonly rough: Rough | null = null,
  ) {
    const h = HANDLING[vehicle.type];
    if (vehicle.type === VehicleType.Car) {
      // A car's wheelbase and bulk by its model.
      const l = carLayout(vehicle.model), off = l.hl - l.hw, def = CARS[vehicle.model];
      const n = Math.max(3, Math.ceil((2 * off) / 1.5) + 1);
      this.handling = { ...h, wheelbase: l.axles[0] - l.axles[l.axles.length - 1], circles: Array.from({ length: n }, (_, i) => -off + (2 * off * i) / (n - 1)), radius: l.hw };
      // The slow ones (three-wheelers, runabouts, the sightseeing cart): their own top speed and
      // pull, and the camera as far back as their size wants.
      if (def?.top) Object.assign(this.handling, { maxSpeed: def.top, accel: def.accel ?? h.accel, maxReverse: 3, cameraDistance: Math.max(5.5, 1.7 * l.hl + 1.3), cameraHeight: def.trike ? 1.5 : h.cameraHeight + Math.max(0, def.h - 1.6) });
    } else this.handling = h;
  }

  /** Seconds the throttle has been down, and the speed a moment ago (for the exhaust). */
  private lastSpeed = 0;
  /** How hard the car is speeding up (m/s², smoothed). */
  accel = 0;

  update(dt: number, input: Input): void {
    const h = this.handling;
    const throttle = input.isDown('KeyW', 'ArrowUp');
    const reverse = input.isDown('KeyS', 'ArrowDown');
    const handbrake = input.isDown('Space');
    const steerInput = (input.isDown('KeyA', 'ArrowLeft') ? 1 : 0) - (input.isDown('KeyD', 'ArrowRight') ? 1 : 0);

    // Longitudinal: throttle, brake-then-reverse, rolling resistance and drag; the pedals go down
    // and come up over a moment rather than at once.
    this.gas += ((throttle ? 1 : 0) - this.gas) * Math.min(1, dt * PEDAL);
    this.back += ((reverse ? 1 : 0) - this.back) * Math.min(1, dt * PEDAL);
    if (this.gas > 0.01) {
      this.speed += (this.speed < 0 ? h.brake : h.accel * (1 - Math.max(this.speed, 0) / h.maxSpeed)) * this.gas * dt;
    }
    if (this.back > 0.01) {
      this.speed -= (this.speed > 0.5 ? h.brake : h.accel * 0.6) * this.back * dt;
      this.speed = Math.max(this.speed, -h.maxReverse);
    }
    if (this.gas + this.back < 0.5) {
      const drag = ((h.roll ?? 1.2) + (h.drag ?? 0.02) * this.speed * this.speed) * (1 - this.gas - this.back) * dt;
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), drag);
    }
    if (handbrake) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 9 * dt);

    // Steering: less lock at speed; the handbrake tightens the turn.
    const limit = h.maxSteer / (1 + Math.abs(this.speed) / h.steerFalloff);
    this.steer += (steerInput * limit - this.steer) * Math.min(1, dt * 8);
    let yawRate = (this.speed / h.wheelbase) * Math.tan(this.steer);
    if (handbrake && Math.abs(this.speed) > 3) yawRate *= 1.6;
    const v = this.vehicle;
    // The body turns but keeps going the way it was: turned under it, the motion is part forward,
    // part sideways, and the tyres' grip takes the sideways part out (the handbrake much less: a slide).
    const turn = yawRate * dt, c = Math.cos(turn), sn = Math.sin(turn);
    [this.speed, this.slip] = [this.speed * c - this.slip * sn, this.slip * c + this.speed * sn];
    v.heading += turn;
    const grip = (h.grip ?? 10) * (handbrake && Math.abs(this.speed) > 3 ? 0.18 : 1);
    this.slip *= Math.exp(-grip * dt);
    if (Math.abs(this.slip) < 0.01) this.slip = 0;

    // Move in sub-steps, resolving walls and other vehicles at each.
    const dist = this.speed * dt, side = this.slip * dt;
    const steps = Math.max(1, Math.ceil(Math.hypot(dist, side) / MAX_STEP));
    for (let i = 0; i < steps; i++) {
      const fx = Math.sin(v.heading), fy = -Math.cos(v.heading);
      const x0 = v.x, y0 = v.y;
      // Right of the heading is (fy, -fx) on the map.
      v.x += (fx * dist + fy * side) / steps;
      v.y += (fy * dist - fx * side) / steps;
      let px = 0, py = 0, hx = 0, hy = 0;
      for (const off of h.circles) {
        const c = this.circle;
        c.x = v.x + fx * off;
        c.y = v.y + fy * off;
        const x0 = c.x, y0 = c.y;
        this.walls.resolveCircle(c, h.radius, v.z, true);
        // Parked e-bikes go flying, parked cars are shoved along, traffic too: what it hits takes
        // a share of its momentum, and railings it can knock over don't stop it either.
        this.speed *= this.fleet.strike(c, h.radius, v.z, fx * this.speed, fy * this.speed, v.type, v);
        for (const o of this.others) if (o.strike) this.speed *= o.strike(c, h.radius, v.z, fx * this.speed, fy * this.speed, v.type);
        for (const o of this.others) if (!o.soft) o.resolveCircle(c, h.radius, v.z);
        if (Math.abs(c.x - x0) > Math.abs(hx)) hx = c.x - x0;
        if (Math.abs(c.y - y0) > Math.abs(hy)) hy = c.y - y0;
        // Then clear of the vehicles it just traded momentum with.
        this.fleet.resolveCircle(c, h.radius, v, v.z);
        for (const o of this.others) if (o.soft) o.resolveCircle(c, h.radius, v.z);
        if (Math.abs(c.x - x0) > Math.abs(px)) px = c.x - x0;
        if (Math.abs(c.y - y0) > Math.abs(py)) py = c.y - y0;
      }
      if (Math.hypot(px, py) > 1e-3) {
        v.x += px;
        v.y += py;
      }
      const push = Math.hypot(hx, hy);
      if (push > 1e-3) {
        // Scrub speed by how squarely we hit a wall; bounce off head-on impacts.
        const impact = -((fx * hx + fy * hy) / push) * Math.sign(this.speed || 1);
        if (impact > 0) {
          if (impact > 0.8 && Math.abs(this.speed) > 6) this.speed *= -0.25;
          else this.speed *= 1 - 0.9 * impact;
        }
        // Into a wall sideways: the slide stops against it.
        if (((fy * hx - fx * hy) / push) * Math.sign(this.slip) < -0.3) this.slip *= 0.3;
      }
      // The bank walls should already stop us; never drive off into a canal, nor up a wall-high step.
      if (this.terrain.isOpenWater(v.x, v.y, v.z) || this.terrain.heightAt(v.x, v.y, v.z) > v.z + STEP) {
        v.x = x0;
        v.y = y0;
        this.speed = 0;
        break;
      }
    }

    // Through a hedge: the shrubs drag at the body, more the faster it goes, and shake it about.
    let rough = 0;
    if (this.rough) {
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

    // Scooters lean into turns.
    const targetLean = isCycle(v.type) ? THREE.MathUtils.clamp(-yawRate * Math.abs(this.speed) * 0.05, -0.45, 0.45) : 0;
    this.lean += (targetLean - this.lean) * Math.min(1, dt * 6);
    const jolt = this.shake > 0.01 ? (Math.random() - 0.5) * this.shake : 0;
    // The lamps: running lights (headlamps after dark), the brake lamps braking or held at a stop,
    // the reversing lamps going backwards.
    if (v.lamps) {
      v.lamps.x = NIGHT.value > 0.3 ? 1 : 0.5;
      const braking = (reverse && this.speed > 0.3) || (throttle && this.speed < -0.3) || handbrake || (Math.abs(this.speed) < 0.3 && !throttle && !reverse);
      v.lamps.y += ((braking ? 1 : 0) - v.lamps.y) * Math.min(1, dt * 12);
      v.lamps.z = this.speed < -0.2 ? 4 : 0;
    }
    if (dt > 0) this.accel += ((this.speed - this.lastSpeed) / dt - this.accel) * Math.min(1, dt * 5);
    this.lastSpeed = this.speed;
    // The body on its springs, the wheels rolling and steered as the player steers.
    if (v.sway) swayStep(v.sway, v.type, dt, this.speed, v.heading, this.terrain.heightAt(v.x, v.y, v.z), this.steer);
    this.fleet.sync(v, this.lean + jolt * 0.07, Math.abs(jolt) * 0.08);
    // The cranks follow the back wheel while pedalling (freewheeling, they stop).
    if (v.type === VehicleType.Bike) {
      if (throttle && this.speed > 0) this.crank += (this.speed * dt / (2 * Math.PI * BIKE.wheel)) * (2 / 3) * Math.PI * 2;
      const cranks = v.object?.getObjectByName('cranks');
      // About +x: the front pedal goes down, as the feet push it (pedalPose).
      if (cranks) cranks.rotation.x = this.crank;
    }
  }
}
