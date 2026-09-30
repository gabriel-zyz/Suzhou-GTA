import * as THREE from 'three';
import type { Input } from './input';
import type { WallCollider } from '../world/collision';
import { STEP, type Terrain } from '../world/terrain';

/** Anything else the player can bump into (parked vehicles), at height z. */
export interface Obstacles {
  resolveCircle(pos: { x: number; y: number }, radius: number, z: number): void;
}

const JOG_SPEED = 4.2;
const SPRINT_SPEED = 7.5;
const ACCEL = 18;
const GRAVITY = 22;
const JUMP_SPEED = 6.5;
const RADIUS = 0.35;
const MAX_STEP = 0.25;
/** Walking down a slope (a bridge) sticks to it rather than hopping off. */
const STEP_DOWN = 0.35;
/** How quickly the feet catch up with ground that rises under them (1/s): steps and ramps without a jolt. */
const CLIMB_RATE = 25;

function box(w: number, h: number, d: number, color: string, y: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
  mesh.position.y = y;
  mesh.castShadow = true;
  return mesh;
}

/** A limb that swings from a pivot at its top. */
function limb(w: number, h: number, d: number, color: string, pivot: THREE.Vector3): THREE.Group {
  const g = new THREE.Group();
  g.position.copy(pivot);
  g.add(box(w, h, d, color, -h / 2));
  return g;
}

export class Player {
  readonly object = new THREE.Group();
  /** Scene-space position of the feet. */
  readonly position = new THREE.Vector3();
  heading = 0;
  speed = 0;
  private vy = 0;
  private grounded = true;
  private phase = 0;
  private readonly legs: THREE.Group[];
  private readonly arms: THREE.Group[];
  private readonly body = new THREE.Group();
  private readonly move = new THREE.Vector3();
  private readonly mapPos = { x: 0, y: 0 };

  constructor(
    private readonly walls: WallCollider,
    private readonly terrain: Terrain,
    private readonly bounds: { minX: number; minY: number; maxX: number; maxY: number },
    private readonly obstacles?: Obstacles,
  ) {
    const jeans = '#34425e', jacket = '#2f6f64', skin = '#e2b894';
    this.legs = [
      limb(0.17, 0.9, 0.19, jeans, new THREE.Vector3(-0.11, 0.93, 0)),
      limb(0.17, 0.9, 0.19, jeans, new THREE.Vector3(0.11, 0.93, 0)),
    ];
    this.arms = [
      limb(0.13, 0.62, 0.14, jacket, new THREE.Vector3(-0.31, 1.52, 0)),
      limb(0.13, 0.62, 0.14, jacket, new THREE.Vector3(0.31, 1.52, 0)),
    ];
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), new THREE.MeshStandardMaterial({ color: skin, roughness: 0.7 }));
    head.position.y = 1.73;
    head.castShadow = true;
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.138, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#1c1a19', roughness: 0.9 }),
    );
    hair.position.y = 1.745;
    this.body.add(box(0.46, 0.62, 0.26, jacket, 1.23), head, hair, ...this.arms);
    this.object.add(this.body, ...this.legs);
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
    const target = moving ? (input.isDown('ShiftLeft', 'ShiftRight') ? SPRINT_SPEED : JOG_SPEED) : 0;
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

  /** Sits the player on a scooter: parents the model to it in a riding pose. */
  mount(parent: THREE.Object3D, seatZ: number): void {
    parent.add(this.object);
    this.object.position.set(0, -0.08, seatZ);
    this.object.rotation.set(0, 0, 0);
    this.legs.forEach((l) => (l.rotation.x = -1.05));
    this.arms.forEach((a) => (a.rotation.x = -1.15));
    this.body.position.y = 0;
    this.body.rotation.x = 0.18;
  }

  /** Puts the player back on foot at a map-space point, on the level of height z. */
  dismount(scene: THREE.Object3D, x: number, north: number, heading: number, z = 0): void {
    scene.add(this.object);
    this.object.visible = true;
    this.teleport(x, north, heading, z);
  }

  private animate(dt: number): void {
    const run = this.speed / SPRINT_SPEED;
    this.phase += dt * (4 + this.speed * 1.6);
    const swing = Math.sin(this.phase) * 0.9 * Math.min(run * 1.4, 1);
    this.legs[0].rotation.x = swing;
    this.legs[1].rotation.x = -swing;
    this.arms[0].rotation.x = -swing * 0.8;
    this.arms[1].rotation.x = swing * 0.8;
    this.body.position.y = Math.abs(Math.cos(this.phase)) * 0.05 * run;
    this.body.rotation.x = run * 0.12;
  }

  private syncObject(): void {
    this.object.position.copy(this.position);
    this.object.rotation.y = this.heading;
  }
}
