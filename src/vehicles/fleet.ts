import * as THREE from 'three';
import type { WorldData } from '../world/types';
import type { Terrain } from '../world/terrain';
import { BODY_COLORS, VehicleType, vehicleGeometry } from './models';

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
  instance?: { mesh: THREE.InstancedMesh; index: number };
  /** Set once the player has taken the vehicle; it stays a standalone object afterwards. */
  object?: THREE.Mesh;
}

/** All vehicles in the world: parked batches plus the few the player has moved. */
export class Fleet {
  readonly group = new THREE.Group();
  private readonly vehicles: Vehicle[] = [];
  private readonly cells = new Map<string, Vehicle[]>();
  private readonly free: Vehicle[] = [];

  /** `keep` can turn away parked vehicles (those in the way of traffic at a junction). */
  constructor(world: WorldData, private readonly terrain: Terrain, keep: (x: number, y: number, type: VehicleType) => boolean = () => true) {
    this.group.name = 'vehicles';
    const v = world.vehicles ?? [];
    for (let i = 0; i + 4 < v.length; i += 5) {
      const type = v[i + 3] as VehicleType;
      if (terrain.inWater(v[i], v[i + 1]) || !keep(v[i], v[i + 1], type)) continue;
      const vehicle: Vehicle = {
        type,
        color: BODY_COLORS[type][v[i + 4] % BODY_COLORS[type].length],
        x: v[i],
        y: v[i + 1],
        z: 0,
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
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 });
    const batches = new Map<string, Vehicle[]>();
    for (const v of this.vehicles) {
      const k = `${v.type}|${Math.floor(v.x / CHUNK_SIZE)},${Math.floor(v.y / CHUNK_SIZE)}`;
      if (!batches.has(k)) batches.set(k, []);
      batches.get(k)!.push(v);
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const up = new THREE.Vector3(0, 1, 0);
    for (const list of batches.values()) {
      const mesh = new THREE.InstancedMesh(vehicleGeometry(list[0].type), material, list.length);
      list.forEach((v, i) => {
        m.compose(p.set(v.x, 0, -v.y), q.setFromAxisAngle(up, v.heading), one);
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, v.color);
        v.instance = { mesh, index: i };
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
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
      if (Math.abs(v.z - z) > LEVEL_GAP) return;
      const d = this.distanceToBody(v, x, y);
      if (d < bestD) { bestD = d; best = v; }
    });
    return best;
  }

  /** Turns a vehicle into a standalone object the player can move. */
  take(v: Vehicle): THREE.Mesh {
    if (v.object) return v.object;
    if (v.instance) {
      v.instance.mesh.setMatrixAt(v.instance.index, HIDDEN);
      v.instance.mesh.instanceMatrix.needsUpdate = true;
      v.instance = undefined;
    }
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15, color: v.color });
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
    if (!v.object) return;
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
      if (v === ignore || Math.abs(v.z - z) > LEVEL_GAP) return;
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
}
