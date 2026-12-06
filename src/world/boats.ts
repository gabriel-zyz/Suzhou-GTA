import * as THREE from 'three';
import type { WorldData } from './types';
import { WATER_LEVEL, polyline, sampleAt, type Polyline, type Terrain } from './terrain';
import { DRIVING_CAB, FigureBatch, STANDING, randomLook, type Look, type Pose } from '../people/figures';
import { REAL_LAYERS } from './realLook';
import { BODY } from '../people/body';
import { pingjiangArchRoute } from './pingjiang';

// Canal boats: wooden boats with a black awning (乌篷船) moored along the
// banks, and a few rowed along the canals near the player, a boatman
// standing at the stern working the oar (摇橹).

const LENGTH = 7;
const BEAM = 1.7;
/** Hull bottom below the water line. */
const DRAFT = 0.25;
const MOVING = 7;
const RANGE = 260;

function paint(g: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const geometry = g.index ? g.toNonIndexed() : g;
  geometry.deleteAttribute('uv');
  geometry.computeVertexNormals();
  const c = new THREE.Color(color);
  const colors = new Float32Array(geometry.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const arrays = parts.map((p) => p.getAttribute(name).array as Float32Array);
    const out = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
    let offset = 0;
    for (const a of arrays) {
      out.set(a, offset);
      offset += a.length;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  merged.computeBoundingSphere();
  return merged;
}

/** A 7 m boat, bow along local +z, keel at y = 0. */
function boatGeometry(): THREE.BufferGeometry {
  // Hull: pointed at both ends in plan, raised toward the bow and stern.
  const shape = new THREE.Shape();
  const h = LENGTH / 2, b = BEAM / 2;
  shape.moveTo(0, -h);
  shape.quadraticCurveTo(b * 1.1, -h * 0.55, b, 0);
  shape.quadraticCurveTo(b * 1.1, h * 0.55, 0, h);
  shape.quadraticCurveTo(-b * 1.1, h * 0.55, -b, 0);
  shape.quadraticCurveTo(-b * 1.1, -h * 0.55, 0, -h);
  // Plan in the shape's x/y, extruded up: shape y becomes the length along z.
  const hull = new THREE.ExtrudeGeometry(shape, { depth: 0.62, bevelEnabled: false, curveSegments: 3 }).rotateX(Math.PI / 2).translate(0, 0.62, 0);
  const deck = new THREE.BoxGeometry(BEAM * 0.8, 0.05, LENGTH * 0.62).translate(0, 0.6, 0);
  // Black awning (乌篷) over the middle, and a short one aft.
  // Half cylinders, arched over the deck.
  const awning = new THREE.CylinderGeometry(0.78, 0.78, 2.4, 6, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, 0.62, 0.3);
  const awning2 = new THREE.CylinderGeometry(0.7, 0.7, 1.0, 5, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, 0.62, -1.5);
  const rim = new THREE.BoxGeometry(BEAM * 0.9, 0.08, 0.08).translate(0, 0.66, 1.9);
  return merge([paint(hull, '#5e4632'), paint(deck, '#7a5c3e'), paint(awning, '#2b2825'), paint(awning2, '#34302c'), paint(rim, '#3a2c20')]);
}

/** Oar (橹): a long sweep over the stern, rotated per frame. */
function oarGeometry(): THREE.BufferGeometry {
  return merge([paint(new THREE.BoxGeometry(0.07, 0.07, 3.2).translate(0, 0, -1.6), '#6b5238'), paint(new THREE.BoxGeometry(0.03, 0.22, 0.9).translate(0, 0, -2.9), '#6b5238')]);
}

interface Mover {
  line: Polyline;
  s: number;
  dir: 1 | -1;
  speed: number;
  /** Sideways offset from the centreline (right of travel). */
  lane: number;
  look: Look;
  phase: number;
  x: number;
  y: number;
  heading: number;
}

/**
 * 平江河's rowed tourist boats (摇橹船, 用户 11-06, ISSUES B129): from the landing in the basin behind the visitor centre
 * by 白塔东路 down the river beside 平江路 to 干将路 and back, under the lanes' bridges; a boatwoman in blue-print cloth
 * standing on the stern working the oar, two to four visitors sitting under the black awning. A few more lie at the
 * landing, nose to tail. Slow (about 3 km/h), a long pause at each end before they turn round.
 */
interface Tour {
  route: Polyline;
  s: number;
  dir: 1 | -1;
  wait: number;
  look: Look;
  riders: { look: Look; x: number; z: number }[];
  phase: number;
  x: number;
  y: number;
  heading: number;
}
const TOUR = { boats: 3, speed: 0.8, wait: 25, moored: 5 };
const SEATED: Pose = { ...DRIVING_CAB, armL: -0.35, armR: -0.35, elbowL: -1.2, elbowR: -1.2, head: 0.1 };
/** Where the visitors sit under the awning (x across, z along: bow +z). */
const TOUR_SEATS: [number, number][] = [[-0.33, 0.9], [0.33, 0.9], [-0.33, -0.05], [0.33, -0.05]];

export class Boats {
  readonly group = new THREE.Group();
  private readonly lines: Polyline[] = [];
  private readonly movers: Mover[] = [];
  private readonly moving: THREE.InstancedMesh;
  private readonly oars: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly rower = new THREE.Matrix4();
  private readonly pose: Pose = { ...STANDING };
  private time = 0;
  private refill = 0;
  private readonly tours: Tour[] = [];
  private readonly tourHulls: THREE.InstancedMesh;
  private readonly tourOars: THREE.InstancedMesh;
  private readonly seat = new THREE.Matrix4();

  constructor(
    world: WorldData, private readonly terrain: Terrain, private readonly figures: FigureBatch, steps: { x: number; y: number; r: number }[] = [],
    /** Where no boat ties up (the station's quay and the ferry's landings, ISSUES B74). */
    keepOut: (x: number, y: number) => boolean = () => false,
  ) {
    this.group.name = 'boats';
    // Lambert, no highlight (art-style 定稿规则; ISSUES G11).
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    const geometry = boatGeometry();
    // Wide enough canals, clear of the edges, carry the moving boats.
    for (const l of world.water.lines) if (l.w >= 6 && l.p.length >= 4) this.lines.push(polyline(l.p));

    // Moored boats: nose to tail along the banks here and there, clear of bridges.
    const moored: THREE.Matrix4[] = [];
    let seed = 1;
    const rand = () => {
      const x = Math.sin(seed++ * 12.9898) * 43758.5453;
      return x - Math.floor(x);
    };
    for (const r of terrain.banks) {
      if (r.underDeck || r.passable) continue;
      const len = Math.hypot(r.bx - r.ax, r.by - r.ay);
      if (len < LENGTH + 1) continue;
      const ux = (r.bx - r.ax) / len, uy = (r.by - r.ay) / len;
      for (let s = LENGTH / 2 + 0.5; s < len - LENGTH / 2; s += 45) {
        if (rand() > 0.15) continue;
        const count = 1 + Math.floor(rand() * 2.2);
        for (let k = 0; k < count; k++) {
          const t = s + k * (LENGTH + 0.8);
          if (t > len - LENGTH / 2) break;
          const x = r.ax + ux * t + r.nx * (BEAM / 2 + 0.35), y = r.ay + uy * t + r.ny * (BEAM / 2 + 0.35);
          // Room left in the canal, and nothing (a deck) overhead.
          if (!terrain.inWater(x + r.nx * 2.5, y + r.ny * 2.5) || terrain.heightAt(x, y) !== WATER_LEVEL) continue;
          // Not over a flight of river steps (moored beside it, not on it).
          if (steps.some((p) => Math.hypot(p.x - x, p.y - y) < p.r + LENGTH / 2)) continue;
          if (keepOut(x, y)) continue;
          const heading = Math.atan2(ux, -uy) + (rand() < 0.5 ? Math.PI : 0);
          this.e.set(0, heading, (rand() - 0.5) * 0.03);
          moored.push(new THREE.Matrix4().compose(this.p.set(x, WATER_LEVEL - DRAFT, -y), this.q.setFromEuler(this.e), this.one));
        }
      }
    }
    // 平江河's tourist boats on their way, spread along it; and the ones waiting at the landing.
    let k = 1;
    const rng = () => { const x = Math.sin(k++ * 78.233) * 43758.5453; return x - Math.floor(x); };
    const tmp = [0, 0, 0, 0];
    for (const t of world.rowBoats ?? []) {
      const route = polyline(pingjiangArchRoute(t.p, terrain));
      if (route.length < 20) continue;
      for (let i = 0; i < TOUR.boats; i++) {
        const s = route.length * (0.15 + (0.7 * i) / Math.max(1, TOUR.boats - 1));
        sampleAt(route, s, tmp);
        const n = 2 + Math.floor(rng() * 3);
        const riders = TOUR_SEATS.slice(0, n).map(([x, z]) => ({ look: randomLook(rng, 'walk'), x, z }));
        this.tours.push({ route, s, dir: i % 2 ? -1 : 1, wait: 0, look: randomLook(rng, 'rower'), riders, phase: rng() * 6, x: tmp[0], y: tmp[1], heading: Math.atan2(tmp[2], -tmp[3]) });
      }
      // Moored at the landing nose to tail along its edge, out from the route's first point.
      sampleAt(route, 0, tmp);
      const [px, py] = t.pier, ux = tmp[2], uy = tmp[3];
      for (let i = 0; i < TOUR.moored; i++) {
        const x = px - uy * (i - (TOUR.moored - 1) / 2) * (BEAM + 0.25), y = py + ux * (i - (TOUR.moored - 1) / 2) * (BEAM + 0.25);
        if (!terrain.inWater(x, y)) continue;
        this.e.set(0, Math.atan2(ux, -uy), (rng() - 0.5) * 0.03);
        moored.push(new THREE.Matrix4().compose(this.p.set(x, WATER_LEVEL - DRAFT, -y), this.q.setFromEuler(this.e), this.one));
      }
      // Two more tied along 平江路's bank either side of the landing's steps, waiting for passengers.
      if (t.landing) {
        const [lx, ly] = t.landing;
        let best = 0, bd = Infinity;
        for (let i = 0; i + 3 < t.p.length; i += 2) { const d = Math.hypot(t.p[i] - lx, t.p[i + 1] - ly); if (d < bd) { bd = d; best = i; } }
        const dx = t.p[best + 2] - t.p[best], dy = t.p[best + 3] - t.p[best + 1], dl = Math.hypot(dx, dy) || 1, bx = dx / dl, by = dy / dl;
        // Out from the bank toward the route.
        const ox = t.p[best] - lx, oy = t.p[best + 1] - ly, ol = Math.hypot(ox, oy) || 1;
        for (const along of [-5.5, 5.5]) {
          const x = lx + bx * along + (ox / ol) * (BEAM / 2 + 0.45), y = ly + by * along + (oy / ol) * (BEAM / 2 + 0.45);
          if (!terrain.inWater(x, y)) continue;
          this.e.set(0, Math.atan2(bx, -by), (rng() - 0.5) * 0.03);
          moored.push(new THREE.Matrix4().compose(this.p.set(x, WATER_LEVEL - DRAFT, -y), this.q.setFromEuler(this.e), this.one));
        }
      }
    }
    // In 800 m tiles, so frustum culling skips the ones out of view.
    const tiles = new Map<string, THREE.Matrix4[]>();
    const at = new THREE.Vector3();
    for (const m of moored) {
      at.setFromMatrixPosition(m);
      const key = `${Math.floor(at.x / 800)},${Math.floor(at.z / 800)}`;
      if (!tiles.has(key)) tiles.set(key, []);
      tiles.get(key)!.push(m);
    }
    for (const list of tiles.values()) {
      const still = new THREE.InstancedMesh(geometry, material, list.length);
      list.forEach((m, i) => still.setMatrixAt(i, m));
      still.receiveShadow = true;
      still.computeBoundingSphere();
      this.group.add(still);
    }

    // Hulls and oars move in separate instance matrices. Sample wear before either transform.
    const movingMaterial = REAL_LAYERS >= 2 && new URLSearchParams(location.search).get('rboatwear') !== '0'
      ? material.clone() : material;
    if (movingMaterial !== material) {
      movingMaterial.defines = { BOAT_LOCAL_WEAR: 1 };
      movingMaterial.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vBoatPosition;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBoatPosition = position;');
      };
    }
    this.moving = new THREE.InstancedMesh(geometry, movingMaterial, MOVING);
    this.moving.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.moving.count = 0;
    this.moving.frustumCulled = false;
    this.moving.castShadow = true;
    this.oars = new THREE.InstancedMesh(oarGeometry(), movingMaterial, MOVING);
    this.oars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.oars.count = 0;
    this.oars.frustumCulled = false;
    this.group.add(this.moving, this.oars);

    this.tourHulls = new THREE.InstancedMesh(geometry, movingMaterial, Math.max(1, this.tours.length));
    this.tourHulls.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tourHulls.count = 0;
    this.tourHulls.frustumCulled = false;
    this.tourHulls.castShadow = true;
    this.tourOars = new THREE.InstancedMesh(oarGeometry(), movingMaterial, Math.max(1, this.tours.length));
    this.tourOars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tourOars.count = 0;
    this.tourOars.frustumCulled = false;
    this.group.add(this.tourHulls, this.tourOars);
    console.info(`[boats] ${moored.length} moored boats, ${this.lines.length} canals for boats under way, ${this.tours.length} tourist boats on 平江河`);
  }

  /** Where the rowed boats under way are (the ferry gives way to them). */
  positions(): { x: number; y: number }[] {
    return this.movers;
  }

  /** Clears the boats under way (after a teleport) so they refill around the new spot. */
  reset(): void {
    this.movers.length = 0;
  }

  private spawn(px: number, py: number): void {
    const tmp = [0, 0, 0, 0];
    for (let attempt = 0; attempt < 12; attempt++) {
      const line = this.lines[Math.floor(Math.random() * this.lines.length)];
      if (!line) return;
      const s = Math.random() * line.length;
      sampleAt(line, s, tmp);
      if (Math.hypot(tmp[0] - px, tmp[1] - py) > RANGE) continue;
      if (this.movers.some((m) => m.line === line && Math.abs(m.s - s) < 30)) continue;
      const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
      this.movers.push({ line, s, dir, speed: 0.9 + Math.random() * 0.6, lane: 1 + Math.random() * 0.6, look: randomLook(Math.random, 'rower'), phase: Math.random() * 6, x: tmp[0], y: tmp[1], heading: 0 });
      return;
    }
  }

  update(dt: number, px: number, py: number): void {
    this.time += dt;
    this.refill -= dt;
    if (this.refill <= 0 && this.movers.length < MOVING) {
      this.refill = 0.5;
      this.spawn(px, py);
    }
    const tmp = [0, 0, 0, 0];
    let n = 0;
    for (let i = this.movers.length - 1; i >= 0; i--) {
      const b = this.movers[i];
      b.s += b.speed * b.dir * dt;
      if (b.s < 2 || b.s > b.line.length - 2) {
        b.dir = -b.dir as 1 | -1;
        b.s = Math.min(Math.max(b.s, 2), b.line.length - 2);
      }
      sampleAt(b.line, b.s, tmp);
      const tx = tmp[2] * b.dir, ty = tmp[3] * b.dir;
      // Keep right of the canal's centreline; stay in the water.
      let x = tmp[0] + ty * b.lane, y = tmp[1] - tx * b.lane;
      if (!this.terrain.inWater(x, y)) { x = tmp[0]; y = tmp[1]; }
      const want = Math.atan2(tx, -ty);
      let dh = want - b.heading;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      b.heading += dh * Math.min(1, dt * 1.5);
      b.x += (x - b.x) * Math.min(1, dt * 2);
      b.y += (y - b.y) * Math.min(1, dt * 2);
      if (Math.hypot(b.x - px, b.y - py) > RANGE + 60) {
        this.movers.splice(i, 1);
        continue;
      }
      // Bobbing and a slight roll with each stroke of the oar.
      b.phase += dt * 1.6;
      const stroke = Math.sin(b.phase);
      this.e.set(Math.sin(this.time * 1.3 + i) * 0.01, b.heading, stroke * 0.02);
      this.m.compose(this.p.set(b.x, WATER_LEVEL - DRAFT + Math.sin(this.time * 1.7 + i) * 0.03, -b.y), this.q.setFromEuler(this.e), this.one);
      this.moving.setMatrixAt(n, this.m);
      // The boatman stands on the stern, working the oar over the side.
      this.rower.multiplyMatrices(this.m, new THREE.Matrix4().makeRotationY(Math.PI / 2 + stroke * 0.3).setPosition(0.15, 0.62, -2.55));
      this.pose.armL = this.pose.armR = -0.9 + stroke * 0.35;
      this.pose.tilt = 0.15 + stroke * 0.1;
      this.figures.add(this.rower, b.look, this.pose);
      this.oars.setMatrixAt(n, new THREE.Matrix4().multiplyMatrices(this.m, new THREE.Matrix4().makeRotationY(0.35 + stroke * 0.35).setPosition(0.3, 0.95, -2.9).multiply(new THREE.Matrix4().makeRotationX(-0.28))));
      n++;
    }
    this.moving.count = this.oars.count = n;
    this.moving.instanceMatrix.needsUpdate = true;
    this.oars.instanceMatrix.needsUpdate = true;
    this.updateTours(dt, px, py, tmp);
  }

  /** 平江河's tourist boats: along their way at a walking pace, a pause at each end, turning slowly round (B129). */
  private updateTours(dt: number, px: number, py: number, tmp: number[]): void {
    let n = 0;
    this.tours.forEach((b, i) => {
      const L = b.route.length;
      if (b.wait > 0) b.wait -= dt;
      else {
        b.s += TOUR.speed * b.dir * dt;
        if (b.s <= 0 || b.s >= L) { b.s = Math.min(Math.max(b.s, 0), L); b.dir = -b.dir as 1 | -1; b.wait = TOUR.wait; }
      }
      sampleAt(b.route, b.s, tmp);
      const tx = tmp[2] * b.dir, ty = tmp[3] * b.dir;
      // A little right of the middle (they keep right as they pass one another); on the water.
      let x = tmp[0] + ty * 0.7, y = tmp[1] - tx * 0.7;
      if (!this.terrain.inWater(x, y)) { x = tmp[0]; y = tmp[1]; }
      let dh = Math.atan2(tx, -ty) - b.heading;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      // (Turning round at the ends is slow: the boat swings about under the oar.)
      b.heading += dh * Math.min(1, dt * (b.wait > 0 ? 0.25 : 1.0));
      b.x += (x - b.x) * Math.min(1, dt * 1.5);
      b.y += (y - b.y) * Math.min(1, dt * 1.5);
      if (Math.hypot(b.x - px, b.y - py) > RANGE + 60) return;
      b.phase += dt * (b.wait > 0 ? 0.4 : 1.4);
      const stroke = Math.sin(b.phase);
      this.e.set(Math.sin(this.time * 1.1 + i) * 0.008, b.heading, stroke * 0.015);
      this.m.compose(this.p.set(b.x, WATER_LEVEL - DRAFT + Math.sin(this.time * 1.5 + i) * 0.025, -b.y), this.q.setFromEuler(this.e), this.one);
      this.tourHulls.setMatrixAt(n, this.m);
      // The boatwoman on the stern at the oar; under a bridge she bends low.
      const low = this.terrain.deckAt(b.x, b.y) ? 0.45 : 0;
      this.rower.multiplyMatrices(this.m, new THREE.Matrix4().makeRotationY(Math.PI / 2 + stroke * 0.3).setPosition(0.15, 0.62 - low, -2.55));
      this.pose.armL = this.pose.armR = -0.9 + stroke * 0.35;
      this.pose.tilt = 0.15 + stroke * 0.1 + low;
      this.figures.add(this.rower, b.look, this.pose);
      this.tourOars.setMatrixAt(n, new THREE.Matrix4().multiplyMatrices(this.m, new THREE.Matrix4().makeRotationY(0.35 + stroke * 0.35).setPosition(0.3, 0.95 - low, -2.9).multiply(new THREE.Matrix4().makeRotationX(-0.35))));
      // The visitors on low benches in the hull's well, under the awning (its arch is 1.33 m up over them: sat on the
      // deck's height their heads and shoulders came up through it, 盲看 b234 img28, ISSUES B235).
      for (const r of b.riders) {
        this.seat.makeTranslation(r.x, 0.42 - BODY.hipY, r.z);
        this.figures.add(this.seat.premultiply(this.m), r.look, SEATED);
      }
      n++;
    });
    this.tourHulls.count = this.tourOars.count = n;
    this.tourHulls.instanceMatrix.needsUpdate = true;
    this.tourOars.instanceMatrix.needsUpdate = true;
  }
}
