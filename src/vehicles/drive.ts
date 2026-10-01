import * as THREE from 'three';
import type { Input } from '../player/input';
import type { WallCollider } from '../world/collision';
import { STEP, type Terrain } from '../world/terrain';
import type { Fleet, Vehicle } from './fleet';
import { VehicleType } from './models';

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
}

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
}

/** Arcade driving model for the vehicle the player is in. */
export class Driver {
  speed = 0;
  private steer = 0;
  lean = 0;
  readonly handling: Handling;
  private readonly circle = { x: 0, y: 0 };

  constructor(
    readonly vehicle: Vehicle,
    private readonly walls: WallCollider,
    private readonly fleet: Fleet,
    private readonly terrain: Terrain,
    private readonly others: Collidable[] = [],
  ) {
    this.handling = HANDLING[vehicle.type];
  }

  update(dt: number, input: Input): void {
    const h = this.handling;
    const throttle = input.isDown('KeyW', 'ArrowUp');
    const reverse = input.isDown('KeyS', 'ArrowDown');
    const handbrake = input.isDown('Space');
    const steerInput = (input.isDown('KeyA', 'ArrowLeft') ? 1 : 0) - (input.isDown('KeyD', 'ArrowRight') ? 1 : 0);

    // Longitudinal: throttle, brake-then-reverse, rolling resistance and drag.
    if (throttle) {
      this.speed += this.speed < 0 ? h.brake * dt : h.accel * (1 - Math.max(this.speed, 0) / h.maxSpeed) * dt;
    } else if (reverse) {
      this.speed -= this.speed > 0.5 ? h.brake * dt : h.accel * 0.6 * dt;
      this.speed = Math.max(this.speed, -h.maxReverse);
    } else {
      const drag = (1.2 + 0.02 * this.speed * this.speed) * dt;
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), drag);
    }
    if (handbrake) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 9 * dt);

    // Steering: less lock at speed; the handbrake tightens the turn.
    const limit = h.maxSteer / (1 + Math.abs(this.speed) / h.steerFalloff);
    this.steer += (steerInput * limit - this.steer) * Math.min(1, dt * 8);
    let yawRate = (this.speed / h.wheelbase) * Math.tan(this.steer);
    if (handbrake && Math.abs(this.speed) > 3) yawRate *= 1.6;
    const v = this.vehicle;
    v.heading += yawRate * dt;

    // Move in sub-steps, resolving walls and other vehicles at each.
    const dist = this.speed * dt;
    const steps = Math.max(1, Math.ceil(Math.abs(dist) / MAX_STEP));
    for (let i = 0; i < steps; i++) {
      const fx = Math.sin(v.heading), fy = -Math.cos(v.heading);
      const x0 = v.x, y0 = v.y;
      v.x += (fx * dist) / steps;
      v.y += (fy * dist) / steps;
      let px = 0, py = 0;
      for (const off of h.circles) {
        const c = this.circle;
        c.x = v.x + fx * off;
        c.y = v.y + fy * off;
        const x0 = c.x, y0 = c.y;
        this.walls.resolveCircle(c, h.radius, v.z, true);
        // Parked e-bikes go flying rather than stopping a car; parked cars still stop it.
        this.speed *= this.fleet.strike(c, h.radius, v.z, fx * this.speed, fy * this.speed, v.type, v);
        this.fleet.resolveCircle(c, h.radius, v, v.z);
        for (const o of this.others) {
          // Ploughs through what it can knock over (e-bikes, railings) rather than stopping against it.
          if (o.strike) this.speed *= o.strike(c, h.radius, v.z, fx * this.speed, fy * this.speed, v.type);
          o.resolveCircle(c, h.radius, v.z);
        }
        if (Math.abs(c.x - x0) > Math.abs(px)) px = c.x - x0;
        if (Math.abs(c.y - y0) > Math.abs(py)) py = c.y - y0;
      }
      const push = Math.hypot(px, py);
      if (push > 1e-3) {
        v.x += px;
        v.y += py;
        // Scrub speed by how squarely we hit; bounce off head-on impacts.
        const impact = -((fx * px + fy * py) / push) * Math.sign(this.speed || 1);
        if (impact > 0) {
          if (impact > 0.8 && Math.abs(this.speed) > 6) this.speed *= -0.25;
          else this.speed *= 1 - 0.9 * impact;
        }
      }
      // The bank walls should already stop us; never drive off into a canal, nor up a wall-high step.
      if (this.terrain.isOpenWater(v.x, v.y, v.z) || this.terrain.heightAt(v.x, v.y, v.z) > v.z + STEP) {
        v.x = x0;
        v.y = y0;
        this.speed = 0;
        break;
      }
    }

    // Scooters lean into turns.
    const targetLean = v.type === VehicleType.Ebike ? THREE.MathUtils.clamp(-yawRate * Math.abs(this.speed) * 0.05, -0.45, 0.45) : 0;
    this.lean += (targetLean - this.lean) * Math.min(1, dt * 6);
    this.fleet.sync(v, this.lean);
  }
}
