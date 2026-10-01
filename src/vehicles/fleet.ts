import * as THREE from 'three';
import type { WorldData } from '../world/types';
import { WATER_LEVEL, type Terrain } from '../world/terrain';
import { BODY_COLORS, VehicleType, vehicleGeometry, vehicleGeometryFar, vehicleMaterial } from './models';

const CHUNK_SIZE = 200;
const GRID = 20;
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

/** Footprint half extents (m): [halfWidth, halfLength]. */
export const VEHICLE_SIZE: Record<VehicleType, [number, number]> = {
  [VehicleType.Car]: [0.92, 2.25],
  [VehicleType.Ebike]: [0.22, 0.85],
  [VehicleType.Bus]: [1.25, 6.0],
};

/** Two things this far apart in height are on different levels (a viaduct and the street under it). */
export const LEVEL_GAP = 2.5;

/**
 * Height and nose-up pitch for a vehicle at a map point, from the ground under
 * its front and rear axles (`half` apart from the centre). Points over open
 * water fall back to the centre height, so a wheel off a bank edge can't tip it.
 * `ref` is the vehicle's height a moment ago (see Terrain.heightAt).
 */
export function groundPose(terrain: Terrain, x: number, y: number, heading: number, half: number, ref = 0): [number, number] {
  const fx = Math.sin(heading) * half, fy = -Math.cos(heading) * half;
  const hc = terrain.heightAt(x, y, ref);
  let hf = terrain.heightAt(x + fx, y + fy, hc), hb = terrain.heightAt(x - fx, y - fy, hc);
  if (hf < hc - 0.8) hf = hc;
  if (hb < hc - 0.8) hb = hc;
  return [Math.max(hc, (hf + hb) / 2), Math.atan2(hf - hb, 2 * half)];
}

/**
 * A vehicle in map space (x = east, y = north). `heading` uses the scene
 * convention shared with the player: the nose points along (sin h, cos h)
 * in scene x/z, i.e. (sin h, -cos h) on the map.
 */
export interface Vehicle {
  type: VehicleType;
  color: THREE.Color;
  x: number;
  y: number;
  /** Height of the surface it stands on (0 on the street, more on a bridge or viaduct). */
  z: number;
  heading: number;
  /** Set while parked as part of an instanced batch. */
  instance?: { meshes: THREE.InstancedMesh[]; index: number };
  /** Set once the player has taken the vehicle; it stays a standalone object afterwards. */
  object?: THREE.Mesh;
  /** Knocked over by a car: flying or tumbling (`moving`), or lying on its side, where it can be driven over. */
  knocked?: Knock;
}

/** An e-bike sent flying: velocity, spin, and how it ends up lying. */
interface Knock {
  vx: number;
  vy: number;
  vz: number;
  /** Height above the ground. */
  air: number;
  spin: THREE.Vector3;
  quat: THREE.Quaternion;
  moving: boolean;
  /** Which side it ends up lying on. */
  side: number;
  /** Seconds since it came to rest (settling onto its side). */
  rest: number;
  sunk: boolean;
}

/** Closing speed (m/s) above which a car knocks a parked e-bike over rather than being stopped by it. */
const KNOCK_SPEED = 0.8;
const GRAVITY = 13;
const BIKE_RADIUS = 0.45;

/** All vehicles in the world: parked batches plus the few the player has moved. */
export class Fleet {
  readonly group = new THREE.Group();
  /** Parked batches in full detail, drawn nearby, and their plain stand-ins for afar. */
  readonly detailed = new THREE.Group();
  readonly plain = new THREE.Group();
  private readonly vehicles: Vehicle[] = [];
  private readonly cells = new Map<string, Vehicle[]>();
  private readonly free: Vehicle[] = [];
  private readonly flying: Vehicle[] = [];

  /** `keep` can turn away parked vehicles (those in the way of traffic at a junction). */
  constructor(world: WorldData, private readonly terrain: Terrain, keep: (x: number, y: number, type: VehicleType) => boolean = () => true) {
    this.group.name = 'vehicles';
    this.group.add(this.detailed, this.plain);
    const v = world.vehicles ?? [];
    for (let i = 0; i + 4 < v.length; i += 5) {
      const type = v[i + 3] as VehicleType;
      if (terrain.inWater(v[i], v[i + 1]) || !keep(v[i], v[i + 1], type)) continue;
      const vehicle: Vehicle = {
        type,
        color: BODY_COLORS[type][v[i + 4] % BODY_COLORS[type].length],
        x: v[i],
        y: v[i + 1],
        // On the street, or a kerb up on the pavement.
        z: terrain.heightAt(v[i], v[i + 1]),
        // Map angle of the nose -> scene heading.
        heading: Math.PI / 2 + v[i + 2],
      };
      this.vehicles.push(vehicle);
      this.index(vehicle);
    }
    this.buildBatches();
  }

  private key(x: number, y: number): string {
    return `${Math.floor(x / GRID)},${Math.floor(y / GRID)}`;
  }

  private index(v: Vehicle): void {
    const k = this.key(v.x, v.y);
    let cell = this.cells.get(k);
    if (!cell) this.cells.set(k, (cell = []));
    cell.push(v);
  }

  private buildBatches(): void {
    const material = vehicleMaterial();
    const batches = new Map<string, Vehicle[]>();
    for (const v of this.vehicles) {
      const k = `${v.type}|${Math.floor(v.x / CHUNK_SIZE)},${Math.floor(v.y / CHUNK_SIZE)}`;
      if (!batches.has(k)) batches.set(k, []);
      batches.get(k)!.push(v);
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const up = new THREE.Vector3(0, 1, 0);
    for (const list of batches.values()) {
      // A detailed batch for up close and a plain one for afar (see DistanceCull).
      const meshes = [vehicleGeometry(list[0].type), vehicleGeometryFar(list[0].type)].map((geometry, lod) => {
        const mesh = new THREE.InstancedMesh(geometry, material, list.length);
        list.forEach((v, i) => {
          m.compose(p.set(v.x, v.z, -v.y), q.setFromAxisAngle(up, v.heading), one);
          mesh.setMatrixAt(i, m);
          mesh.setColorAt(i, v.color);
        });
        mesh.castShadow = lod === 0;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        (lod === 0 ? this.detailed : this.plain).add(mesh);
        return mesh;
      });
      list.forEach((v, i) => { v.instance = { meshes, index: i }; });
    }
  }

  get count(): number {
    return this.vehicles.length;
  }

  private forEachNear(x: number, y: number, r: number, fn: (v: Vehicle) => void): void {
    for (let cx = Math.floor((x - r) / GRID); cx <= Math.floor((x + r) / GRID); cx++) {
      for (let cy = Math.floor((y - r) / GRID); cy <= Math.floor((y + r) / GRID); cy++) {
        for (const v of this.cells.get(`${cx},${cy}`) ?? []) if (!v.object) fn(v);
      }
    }
    for (const v of this.free) fn(v);
  }

  /** Closest vehicle on the level of height z whose body is within `reach` of the point. */
  nearest(x: number, y: number, reach: number, z = 0): Vehicle | null {
    let best: Vehicle | null = null, bestD = reach;
    this.forEachNear(x, y, reach + 3, (v) => {
      if (Math.abs(v.z - z) > LEVEL_GAP || v.knocked?.moving || v.knocked?.sunk) return;
      const d = this.distanceToBody(v, x, y);
      if (d < bestD) { bestD = d; best = v; }
    });
    return best;
  }

  /** Turns a vehicle into a standalone object the player can move. */
  take(v: Vehicle): THREE.Mesh {
    if (v.object) {
      // Picking a knocked-over scooter back up.
      if (v.knocked && !v.knocked.moving) { v.knocked = undefined; this.sync(v); }
      return v.object;
    }
    if (v.instance) {
      for (const mesh of v.instance.meshes) {
        mesh.setMatrixAt(v.instance.index, HIDDEN);
        mesh.instanceMatrix.needsUpdate = true;
      }
      v.instance = undefined;
    }
    const material = vehicleMaterial(v.color);
    const object = new THREE.Mesh(vehicleGeometry(v.type), material);
    object.castShadow = true;
    object.receiveShadow = true;
    object.rotation.order = 'YXZ';
    v.object = object;
    this.free.push(v);
    this.group.add(object);
    this.sync(v);
    return object;
  }

  /** Adds a standalone vehicle (e.g. the one waiting at the spawn point, or one taken from traffic at height z). */
  spawn(type: VehicleType, x: number, y: number, heading: number, color: number | THREE.Color = 0, z = 0): Vehicle {
    const c = typeof color === 'number' ? BODY_COLORS[type][color % BODY_COLORS[type].length] : color;
    const v: Vehicle = { type, color: c, x, y, z, heading };
    this.vehicles.push(v);
    this.take(v);
    return v;
  }

  /** Copies a standalone vehicle's map position/heading onto its object, riding the ground's slope. */
  sync(v: Vehicle, lean = 0): void {
    if (!v.object || v.knocked) return;
    v.z = this.terrain.heightAt(v.x, v.y, v.z);
    const [y, pitch] = groundPose(this.terrain, v.x, v.y, v.heading, VEHICLE_SIZE[v.type][1] * 0.6, v.z);
    v.object.position.set(v.x, y, -v.y);
    v.object.rotation.y = v.heading;
    v.object.rotation.x = -pitch;
    v.object.rotation.z = lean;
  }

  /** Calls fn for every parked or standalone vehicle near a map point. */
  near(x: number, y: number, r: number, fn: (v: Vehicle) => void): void {
    this.forEachNear(x, y, r, fn);
  }

  /** Distance from a point to the vehicle's footprint rectangle (0 inside). */
  distanceToBody(v: Vehicle, x: number, y: number): number {
    const [hw, hl] = VEHICLE_SIZE[v.type];
    const fx = Math.sin(v.heading), fy = -Math.cos(v.heading);
    const dx = x - v.x, dy = y - v.y;
    const lf = dx * fx + dy * fy, lr = dx * -fy + dy * fx;
    const ef = Math.max(Math.abs(lf) - hl, 0), er = Math.max(Math.abs(lr) - hw, 0);
    return Math.hypot(ef, er);
  }

  /** Pushes a circle (map space) at height z out of every vehicle footprint on that level except `ignore`. Mutates pos. */
  resolveCircle(pos: { x: number; y: number }, radius: number, ignore?: Vehicle, z = 0): void {
    this.forEachNear(pos.x, pos.y, radius + 3, (v) => {
      if (v === ignore || v.knocked || Math.abs(v.z - z) > LEVEL_GAP) return;
      const [hw, hl] = VEHICLE_SIZE[v.type];
      const fx = Math.sin(v.heading), fy = -Math.cos(v.heading);
      // Lateral axis on the map (the footprint is symmetric, so its sign doesn't matter).
      const rx = -fy, ry = fx;
      const dx = pos.x - v.x, dy = pos.y - v.y;
      const lf = dx * fx + dy * fy, lr = dx * rx + dy * ry;
      const cf = Math.max(-hl, Math.min(hl, lf)), cr = Math.max(-hw, Math.min(hw, lr));
      const ox = lf - cf, or = lr - cr;
      const d = Math.hypot(ox, or);
      if (d >= radius) return;
      let pf: number, pr: number;
      if (d > 1e-6) {
        pf = (ox / d) * (radius - d);
        pr = (or / d) * (radius - d);
      } else {
        // Centre inside the footprint: leave along the shallowest axis.
        const df = hl - Math.abs(lf), dr = hw - Math.abs(lr);
        if (df < dr) { pf = Math.sign(lf || 1) * (df + radius); pr = 0; }
        else { pr = Math.sign(lr || 1) * (dr + radius); pf = 0; }
      }
      pos.x += fx * pf + rx * pr;
      pos.y += fy * pf + ry * pr;
    });
  }

  /**
   * A car or bus (moving at (vx, vy), circle `radius` at `pos`) hitting parked e-bikes: they weigh a
   * fraction of a car, so instead of stopping it they are sent flying, or at a crawl just pushed
   * over. Returns the share of its speed the vehicle keeps.
   */
  strike(pos: { x: number; y: number }, radius: number, z: number, vx: number, vy: number, type: VehicleType, self?: Vehicle): number {
    if (type === VehicleType.Ebike) return 1;
    const sp = Math.hypot(vx, vy);
    if (sp < KNOCK_SPEED) return 1;
    let keep = 1;
    this.forEachNear(pos.x, pos.y, radius + 2, (v) => {
      if (v === self || v.type !== VehicleType.Ebike || v.knocked || Math.abs(v.z - z) > LEVEL_GAP) return;
      if (this.distanceToBody(v, pos.x, pos.y) >= radius) return;
      const object = this.take(v);
      const ux = vx / sp, uy = vy / sp;
      // Off to the side it was struck on, faster than the car, and up in proportion to the speed.
      const lx = -uy, ly = ux;
      const side = Math.sign((v.x - pos.x) * lx + (v.y - pos.y) * ly) || 1;
      const s = Math.min(sp, 22);
      const r = Math.random();
      const knock: Knock = {
        vx: vx * (1.05 + r * 0.3) + lx * side * (1 + s * 0.12),
        vy: vy * (1.05 + r * 0.3) + ly * side * (1 + s * 0.12),
        vz: s > 3 ? 1.2 + s * 0.3 : 0.6,
        air: 0.02,
        spin: new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 2).normalize().multiplyScalar(2 + s * 0.6),
        quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, v.heading, 0, 'YXZ')),
        moving: true,
        side: Math.random() < 0.5 ? 1 : -1,
        rest: 0,
        sunk: false,
      };
      v.knocked = knock;
      object.rotation.order = 'YXZ';
      this.flying.push(v);
      keep *= type === VehicleType.Bus ? 0.985 : 0.93;
    });
    return keep;
  }

  /** Moves the e-bikes that have been knocked flying. `walls` keeps them out of buildings. */
  update(dt: number, walls?: { resolveCircle(pos: { x: number; y: number }, radius: number, y?: number): void }): void {
    const pos = { x: 0, y: 0 };
    const q = new THREE.Quaternion(), axis = new THREE.Vector3(), rest = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const v = this.flying[i], k = v.knocked;
      if (!k || !v.object) { this.flying.splice(i, 1); continue; }
      if (k.moving) {
        pos.x = v.x + k.vx * dt;
        pos.y = v.y + k.vy * dt;
        const x0 = pos.x, y0 = pos.y;
        walls?.resolveCircle(pos, BIKE_RADIUS, v.z + k.air);
        if (Math.hypot(pos.x - x0, pos.y - y0) > 1e-3) {
          // Off a wall: lose most of the speed.
          k.vx *= -0.25;
          k.vy *= -0.25;
          k.spin.multiplyScalar(0.6);
        }
        v.x = pos.x;
        v.y = pos.y;
        const ground = this.terrain.heightAt(v.x, v.y, v.z + k.air);
        if (this.terrain.isOpenWater(v.x, v.y, v.z)) {
          // Into the canal: it sinks out of sight.
          k.sunk = true;
          k.moving = false;
          v.z = WATER_LEVEL - 1.2;
          k.air = 0;
        } else {
          const h = v.z + k.air;
          k.vz -= GRAVITY * dt;
          let nh = h + k.vz * dt;
          if (nh <= ground) {
            nh = ground;
            // Bounce, scrape and slow down.
            k.vz = k.vz < -2.5 ? -k.vz * 0.3 : 0;
            const f = Math.max(0, 1 - dt * 6);
            k.vx *= f;
            k.vy *= f;
            k.spin.multiplyScalar(Math.max(0, 1 - dt * 5));
          }
          v.z = ground;
          k.air = nh - ground;
          const sp = Math.hypot(k.vx, k.vy);
          if (sp < 0.3 && k.air < 0.01 && Math.abs(k.vz) < 0.01) {
            k.moving = false;
            euler.setFromQuaternion(k.quat);
            v.heading = euler.y;
          }
        }
        if (k.moving) {
          const w = k.spin.length();
          if (w > 1e-4) k.quat.premultiply(q.setFromAxisAngle(axis.copy(k.spin).divideScalar(w), w * dt));
        }
      } else if (!k.sunk) {
        // Settle onto its side.
        k.rest += dt;
        rest.setFromEuler(euler.set(0, v.heading, k.side * 1.38, 'YXZ'));
        k.quat.slerp(rest, Math.min(1, dt * 6));
        if (k.rest > 1.5) this.flying.splice(i, 1);
      } else {
        this.flying.splice(i, 1);
      }
      const settled = !k.moving && !k.sunk ? Math.min(1, k.rest * 3) : 0;
      v.object.position.set(v.x, v.z + k.air + (k.moving ? 0.45 : 0.26 * settled), -v.y);
      v.object.quaternion.copy(k.quat);
    }
  }
}
