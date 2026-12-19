import * as THREE from 'three';
import { merge, paint } from './body';
import type { Crowd } from './crowd';
import type { PlayerState } from '../vehicles/traffic';
import type { WallCollider } from '../world/collision';
import type { Terrain } from '../world/terrain';
import { NIGHT } from '../world/night';
import { RAIN } from '../world/weather';
import { contact, type Mover } from '../vehicles/fleet';

// A few animals about town: stray cats on the pavements, dogs out with their
// owners (drawn by FigureBatch), pigeons on the pedestrian streets that fly
// off when you come close, and swallows and egrets overhead. Like the people,
// each body part is one InstancedMesh shared by every animal of a kind.

export type QuadKind = 'shiba' | 'bichon' | 'catOrange' | 'catBlack' | 'catCalico';
export type BirdKind = 'pigeon' | 'swallow' | 'egret' | 'sparrow';
export type QuadState = 'walk' | 'sit' | 'loaf';

const sphere = (r: number, a = 10, b = 7) => new THREE.SphereGeometry(r, a, b);
const blob = (sx: number, sy: number, sz: number, x: number, y: number, z: number, color: string, a = 10, b = 7) =>
  paint(sphere(1, a, b).scale(sx, sy, sz).translate(x, y, z), color);
const cone = (r: number, h: number, x: number, y: number, z: number, color: string, rx = 0, rz = 0) =>
  paint(new THREE.ConeGeometry(r, h, 6).rotateX(rx).rotateZ(rz).translate(x, y, z), color);

// ---------- four-legged animals: a body with its head, legs that swing from the hip, a tail ----------

interface QuadModel {
  body: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
  tail: THREE.BufferGeometry;
  /** Hip and shoulder joints (x, y, z of the front left leg; mirrored and copied to the back). */
  hip: [number, number, number];
  tailAt: [number, number, number];
  /** Rest angle of the tail (radians back from straight up). */
  tailTilt: number;
  legLen: number;
}

function cat(coat: string, belly: string, patches: [string, number, number, number][] = []): QuadModel {
  return {
    body: merge([
      blob(0.085, 0.09, 0.2, 0, 0.21, 0, coat),
      blob(0.06, 0.07, 0.07, 0, 0.2, 0.15, belly),
      ...patches.map(([c, x, y, z]) => blob(0.05, 0.05, 0.07, x, y, z, c)),
      blob(0.074, 0.067, 0.07, 0, 0.29, 0.22, coat, 12, 9),
      blob(0.036, 0.025, 0.028, 0, 0.27, 0.28, belly),
      blob(0.007, 0.006, 0.005, 0, 0.283, 0.302, '#c98a8a'),
      blob(0.009, 0.009, 0.006, 0.027, 0.3, 0.283, '#3c4a24'),
      blob(0.009, 0.009, 0.006, -0.027, 0.3, 0.283, '#3c4a24'),
      cone(0.024, 0.05, 0.042, 0.35, 0.21, coat, 0, -0.35),
      cone(0.024, 0.05, -0.042, 0.35, 0.21, coat, 0, 0.35),
    ]),
    leg: merge([paint(new THREE.CylinderGeometry(0.021, 0.017, 0.16, 6).translate(0, -0.08, 0), coat), blob(0.02, 0.012, 0.026, 0, -0.158, 0.008, belly, 6, 4)]),
    tail: paint(new THREE.CylinderGeometry(0.01, 0.016, 0.26, 6).translate(0, 0.13, 0), coat),
    hip: [0.045, 0.17, 0.12],
    tailAt: [0, 0.25, -0.19],
    tailTilt: 0.6,
    legLen: 0.16,
  };
}

const MODELS: Record<QuadKind, QuadModel> = {
  shiba: {
    body: merge([
      blob(0.1, 0.12, 0.25, 0, 0.33, 0, '#c8803d'),
      blob(0.08, 0.08, 0.16, 0, 0.28, 0.04, '#f2ead8'),
      blob(0.085, 0.085, 0.085, 0, 0.37, 0.2, '#f2ead8'),
      blob(0.095, 0.09, 0.095, 0, 0.47, 0.28, '#c8803d', 12, 9),
      blob(0.048, 0.042, 0.07, 0, 0.44, 0.36, '#f2ead8'),
      blob(0.015, 0.013, 0.012, 0, 0.452, 0.428, '#1b1b1b'),
      blob(0.011, 0.011, 0.007, 0.036, 0.49, 0.36, '#1b1b1b'),
      blob(0.011, 0.011, 0.007, -0.036, 0.49, 0.36, '#1b1b1b'),
      cone(0.03, 0.07, 0.05, 0.565, 0.26, '#c8803d', 0, -0.25),
      cone(0.03, 0.07, -0.05, 0.565, 0.26, '#c8803d', 0, 0.25),
    ]),
    leg: merge([paint(new THREE.CylinderGeometry(0.03, 0.025, 0.24, 6).translate(0, -0.12, 0), '#c8803d'), blob(0.028, 0.016, 0.036, 0, -0.232, 0.01, '#f2ead8', 6, 4)]),
    tail: paint(new THREE.TorusGeometry(0.055, 0.022, 6, 10, Math.PI * 1.5).rotateY(Math.PI / 2).translate(0, 0.055, 0), '#c8803d'),
    hip: [0.06, 0.26, 0.17],
    tailAt: [0, 0.4, -0.2],
    tailTilt: 0.2,
    legLen: 0.24,
  },
  bichon: {
    body: merge([
      blob(0.1, 0.1, 0.17, 0, 0.21, 0, '#f4f1ea'),
      ...[[0.05, 0.27, 0.06], [-0.05, 0.27, -0.06], [0.06, 0.2, -0.08], [-0.06, 0.2, 0.08]].map(([x, y, z]) => blob(0.05, 0.05, 0.05, x, y, z, '#f4f1ea', 8, 6)),
      blob(0.1, 0.095, 0.095, 0, 0.33, 0.17, '#f4f1ea', 12, 9),
      blob(0.012, 0.011, 0.01, 0, 0.32, 0.262, '#1b1b1b'),
      blob(0.01, 0.01, 0.006, 0.035, 0.35, 0.25, '#1b1b1b'),
      blob(0.01, 0.01, 0.006, -0.035, 0.35, 0.25, '#1b1b1b'),
      blob(0.03, 0.06, 0.03, 0.085, 0.3, 0.15, '#ebe5d8'),
      blob(0.03, 0.06, 0.03, -0.085, 0.3, 0.15, '#ebe5d8'),
    ]),
    leg: paint(new THREE.CylinderGeometry(0.032, 0.03, 0.14, 6).translate(0, -0.07, 0), '#f4f1ea'),
    tail: blob(0.05, 0.05, 0.05, 0, 0.03, 0, '#f4f1ea', 8, 6),
    hip: [0.05, 0.15, 0.1],
    tailAt: [0, 0.28, -0.17],
    tailTilt: 0.3,
    legLen: 0.14,
  },
  catOrange: cat('#d98a3a', '#f4ede0'),
  catBlack: cat('#1e1e22', '#2a2a2e'),
  catCalico: cat('#f2efe8', '#f2efe8', [['#d98a3a', 0.05, 0.25, 0.05], ['#2a2626', -0.04, 0.26, -0.09], ['#d98a3a', -0.03, 0.31, 0.24]]),
};

// ---------- birds: a body with head and tail, and a wing hinged at the shoulder ----------

interface BirdModel {
  body: THREE.BufferGeometry;
  /** The right wing, spread out along +x from the shoulder. */
  wing: THREE.BufferGeometry;
  shoulder: [number, number, number];
}

const BIRDS: Record<BirdKind, BirdModel> = {
  pigeon: {
    body: merge([
      blob(0.06, 0.065, 0.12, 0, 0.13, 0, '#8f949c'),
      blob(0.048, 0.05, 0.05, 0, 0.16, 0.07, '#5f7769'),
      blob(0.036, 0.036, 0.038, 0, 0.21, 0.09, '#6e7480'),
      cone(0.008, 0.025, 0, 0.205, 0.135, '#d9cfc0', Math.PI / 2),
      blob(0.006, 0.006, 0.004, 0.025, 0.218, 0.108, '#c96a2b', 6, 4),
      blob(0.006, 0.006, 0.004, -0.025, 0.218, 0.108, '#c96a2b', 6, 4),
      paint(new THREE.BoxGeometry(0.06, 0.012, 0.08).rotateX(-0.2).translate(0, 0.13, -0.15), '#5c6068'),
      paint(new THREE.BoxGeometry(0.062, 0.013, 0.015).rotateX(-0.2).translate(0, 0.137, -0.185), '#2a2c30'),
      paint(new THREE.CylinderGeometry(0.004, 0.004, 0.075, 4).translate(0.02, 0.037, 0.01), '#c25a5a'),
      paint(new THREE.CylinderGeometry(0.004, 0.004, 0.075, 4).translate(-0.02, 0.037, 0.01), '#c25a5a'),
    ]),
    wing: merge([blob(0.12, 0.01, 0.065, 0.11, 0, 0, '#9aa0a8', 8, 5), blob(0.02, 0.012, 0.05, 0.07, 0.002, -0.02, '#3e4148', 6, 4), blob(0.02, 0.012, 0.05, 0.12, 0.002, -0.02, '#3e4148', 6, 4)]),
    shoulder: [0.045, 0.165, 0.04],
  },
  swallow: {
    body: merge([
      blob(0.03, 0.03, 0.08, 0, 0, 0, '#1d2230'),
      blob(0.022, 0.02, 0.05, 0, -0.01, 0.01, '#efe8dc'),
      blob(0.022, 0.022, 0.024, 0, 0.012, 0.07, '#1d2230'),
      blob(0.012, 0.008, 0.01, 0, 0.0, 0.085, '#8a3a2a', 6, 4),
      paint(new THREE.BoxGeometry(0.008, 0.004, 0.09).rotateY(0.25).translate(0.015, 0, -0.11), '#1d2230'),
      paint(new THREE.BoxGeometry(0.008, 0.004, 0.09).rotateY(-0.25).translate(-0.015, 0, -0.11), '#1d2230'),
    ]),
    wing: blob(0.13, 0.006, 0.03, 0.12, 0, -0.01, '#1d2230', 8, 4),
    shoulder: [0.02, 0.01, 0.01],
  },
  // 麻雀 (the tree sparrow, the town's all-year bird on the wires): plump, brown above and buff below, a chestnut cap, a
  // white cheek with its black spot and a black bib, a short square tail.
  sparrow: {
    body: merge([
      blob(0.034, 0.033, 0.058, 0, 0, 0, '#86684a'),
      blob(0.028, 0.026, 0.044, 0, -0.01, 0.012, '#cfc3ae'),
      blob(0.025, 0.025, 0.026, 0, 0.018, 0.05, '#7a4a2c'),
      blob(0.012, 0.014, 0.012, 0.016, 0.012, 0.056, '#ebe5d9', 6, 4),
      blob(0.012, 0.014, 0.012, -0.016, 0.012, 0.056, '#ebe5d9', 6, 4),
      blob(0.004, 0.004, 0.004, 0.024, 0.012, 0.058, '#1b1b1b', 5, 3),
      blob(0.004, 0.004, 0.004, -0.024, 0.012, 0.058, '#1b1b1b', 5, 3),
      blob(0.012, 0.01, 0.008, 0, 0.0, 0.07, '#1d1a18', 6, 4),
      cone(0.006, 0.016, 0, 0.016, 0.078, '#3a3430', Math.PI / 2),
      paint(new THREE.BoxGeometry(0.03, 0.006, 0.05).translate(0, 0.004, -0.075), '#5a4630'),
    ]),
    wing: merge([blob(0.07, 0.007, 0.03, 0.065, 0, -0.005, '#7d5d3e', 8, 4), blob(0.03, 0.008, 0.012, 0.04, 0.002, 0.012, '#efe8da', 6, 3)]),
    shoulder: [0.026, 0.01, 0.01],
  },
  egret: {
    body: merge([
      blob(0.06, 0.06, 0.16, 0, 0, 0, '#f6f5f0'),
      blob(0.03, 0.03, 0.09, 0, 0.04, 0.16, '#f6f5f0'),
      blob(0.03, 0.028, 0.04, 0, 0.05, 0.25, '#f6f5f0'),
      cone(0.008, 0.11, 0, 0.05, 0.32, '#e2b33a', Math.PI / 2),
      paint(new THREE.CylinderGeometry(0.006, 0.006, 0.32, 4).rotateX(Math.PI / 2 - 0.1).translate(0.02, -0.02, -0.28), '#1b1b1b'),
      paint(new THREE.CylinderGeometry(0.006, 0.006, 0.32, 4).rotateX(Math.PI / 2 - 0.1).translate(-0.02, -0.02, -0.28), '#1b1b1b'),
    ]),
    wing: blob(0.36, 0.012, 0.12, 0.33, 0, -0.02, '#f2f1ec', 10, 5),
    shoulder: [0.04, 0.02, 0.03],
  },
};

interface Part {
  mesh: THREE.InstancedMesh;
  count: number;
}

/** Draws animals; FigureBatch owns one (its begin and end run this one's). */
export class AnimalBatch {
  readonly group = new THREE.Group();
  private readonly parts = new Map<string, Part>();
  private readonly m = new THREE.Matrix4();
  private readonly body = new THREE.Matrix4();
  private readonly t = new THREE.Matrix4();
  private readonly r = new THREE.Matrix4();
  private readonly mirror = new THREE.Matrix4().makeScale(-1, 1, 1);

  constructor(capacity = 24) {
    this.group.name = 'animals';
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const add = (key: string, geometry: THREE.BufferGeometry, n: number) => {
      const mesh = new THREE.InstancedMesh(geometry, material, n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.parts.set(key, { mesh, count: 0 });
    };
    for (const [kind, model] of Object.entries(MODELS)) {
      add(`${kind}-body`, model.body, capacity);
      add(`${kind}-leg`, model.leg, capacity * 4);
      add(`${kind}-tail`, model.tail, capacity);
    }
    for (const [kind, model] of Object.entries(BIRDS)) {
      add(`${kind}-body`, model.body, capacity);
      add(`${kind}-wing`, model.wing, capacity * 2);
    }
  }

  begin(): void {
    for (const p of this.parts.values()) p.count = 0;
  }

  private put(key: string, matrix: THREE.Matrix4): void {
    const p = this.parts.get(key);
    if (!p || p.count >= p.mesh.instanceMatrix.count) return;
    p.mesh.setMatrixAt(p.count++, matrix);
  }

  /** A cat or dog standing at `feet` facing +z: walking (`amount` 0..1 of a stride at `phase`), sitting or lying in a loaf. */
  quad(kind: QuadKind, feet: THREE.Matrix4, phase: number, amount: number, state: QuadState, wag = 0): void {
    const model = MODELS[kind], { m, body, t, r } = this;
    const [hx, hy, hz] = model.hip;
    body.copy(feet);
    let front = 0, back = 0;
    if (state === 'sit') {
      // Rear down on the ground, chest up, front legs straight.
      body.multiply(t.makeTranslation(0, hy * 0.35, -hz * 0.85)).multiply(r.makeRotationX(-0.6)).multiply(t.makeTranslation(0, -hy, hz));
      front = 0.6;
      back = -1.3;
    } else if (state === 'loaf') {
      body.multiply(t.makeTranslation(0, -model.legLen * 0.75, 0));
    } else {
      body.multiply(t.makeTranslation(0, Math.abs(Math.cos(phase * 2)) * 0.012 * amount, 0));
    }
    this.put(`${kind}-body`, body);
    if (state !== 'loaf') {
      const swing = Math.sin(phase * 2) * 0.55 * amount;
      for (const [x, z, a] of [[hx, hz, swing + front], [-hx, hz, -swing + front], [hx, -hz, -swing + back], [-hx, -hz, swing + back]]) {
        this.put(`${kind}-leg`, m.copy(body).multiply(t.makeTranslation(x, hy, z)).multiply(r.makeRotationX(a)));
      }
    }
    const [tx, ty, tz] = model.tailAt;
    m.copy(body).multiply(t.makeTranslation(tx, ty, tz));
    if (state === 'loaf') m.multiply(r.makeRotationY(0.9)).multiply(t.makeRotationX(-1.45));
    else m.multiply(r.makeRotationZ(Math.sin(phase * 3 + wag) * (0.15 + wag * 0.3))).multiply(t.makeRotationX(-model.tailTilt));
    this.put(`${kind}-tail`, m);
  }

  /** A bird at `at` facing +z: wings spread and beating to angle `flap`, or folded along its sides. */
  bird(kind: BirdKind, at: THREE.Matrix4, flap: number, folded: boolean): void {
    const model = BIRDS[kind], { m, t, r } = this;
    this.put(`${kind}-body`, at);
    const [sx, sy, sz] = model.shoulder;
    for (const side of [1, -1]) {
      m.copy(at).multiply(t.makeTranslation(side * sx, sy, sz));
      // Folded: swung back along the side, drooping a little.
      if (folded) m.multiply(r.makeRotationY(side * 1.5)).multiply(t.makeRotationZ(side * -0.2));
      else m.multiply(r.makeRotationZ(side * flap));
      if (side < 0) m.multiply(this.mirror);
      this.put(`${kind}-wing`, m);
    }
  }

  end(): void {
    for (const p of this.parts.values()) {
      p.mesh.count = p.count;
      p.mesh.visible = p.count > 0;
      if (p.count) p.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

// ---------- behaviour ----------

const CATS = 5;
const PIGEON_FLOCKS = 2;
const KEEP_RADIUS = 110;
const CAT_KINDS: QuadKind[] = ['catOrange', 'catBlack', 'catCalico'];

interface Cat {
  kind: QuadKind;
  x: number;
  y: number;
  z: number;
  heading: number;
  state: 'loaf' | 'sit' | 'walk' | 'run';
  timer: number;
  phase: number;
  /** Bowled over by a vehicle (ISSUES P25): flying at (vx, vy, vz), `air` m up, tumbling, until it lands on its feet and bolts. */
  vx?: number;
  vy?: number;
  vz?: number;
  air?: number;
  roll?: number;
}
interface Pigeon {
  x: number;
  y: number;
  z: number;
  heading: number;
  tx: number;
  ty: number;
  vx: number;
  vy: number;
  vz: number;
  phase: number;
}
interface Flock {
  x: number;
  y: number;
  birds: Pigeon[];
  flying: number;
}
interface SkyFlock {
  kind: BirdKind;
  x: number;
  y: number;
  angle: number;
  speed: number;
  radius: number;
  height: number;
  birds: { a: number; r: number; h: number; phase: number }[];
}
/**
 * A bird in the air flying by itself (B273, `?rbirds=0` the old circling flocks): a point with a velocity, steered by a
 * capped acceleration toward where it means to go, so it carves its turns, banks by its sideways pull, climbs and dives.
 * A swallow hawks insects: a new aim every second or two somewhere round its patch of sky (above the player), quick, low,
 * jinking. An egret crosses the sky on a long straight line, slow beats and glides, and is replaced on the far side.
 */
interface SkyBird {
  kind: BirdKind;
  x: number; y: number; h: number;
  vx: number; vy: number; vh: number;
  tx: number; ty: number; th: number;
  /** Gone to roost (after dark, in a downpour): not drawn, until it comes back out of sight. */
  off?: boolean;
  timer: number; phase: number; bank: number;
}
const SKY_BIRDS = typeof location === 'undefined' || new URLSearchParams(location.search).get('rbirds') !== '0';

export class Animals {
  private readonly cats: Cat[] = [];
  private readonly flocks: Flock[] = [];
  private readonly sky: SkyFlock[] = [];
  private readonly flyers: SkyBird[] = [];
  /** poles.ts's perches: x, y, height, the wire's heading (map angle), each. */
  perches: number[] = [];
  private spawnTimer = 0;
  private pigeonCooldown = 0;
  private time = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly projScreen = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly pos = { x: 0, y: 0 };
  private readonly c4 = [0, 0, 0, 0];

  constructor(
    private readonly batch: AnimalBatch,
    private readonly crowd: Crowd,
    private readonly terrain: Terrain,
    private readonly walls: WallCollider,
  ) {}

  reset(): void {
    this.cats.length = 0;
    this.flocks.length = 0;
    this.sky.length = 0;
    this.flyers.length = 0;
  }

  /**
   * A car going up at map point (x, y), height z (ISSUES V16): cats within `radius` m are thrown
   * clear, the nearer the harder, and every pigeon for a good way round takes off.
   */
  blast(x: number, y: number, z: number, radius: number, power: number): void {
    for (const c of this.cats) {
      if (c.air !== undefined || Math.abs(c.z - z) > 3) continue;
      const dx = c.x - x, dy = c.y - y, d = Math.hypot(dx, dy), f = 1 - d / radius;
      if (f <= 0) continue;
      const go = power * 10 * f;
      c.vx = (dx / (d || 1)) * go;
      c.vy = (dy / (d || 1)) * go;
      c.vz = 2 + power * 4 * f;
      c.air = 0.01;
      c.roll = 0;
    }
    for (const f of this.flocks) {
      if (f.flying || Math.hypot(f.x - x, f.y - y) > radius * 6) continue;
      f.flying = 0.001;
      f.birds.forEach((b, k) => {
        const a = Math.atan2(b.x - x, b.y - y) + ((k % 5) - 2) * 0.25, sp = 4.5 + (k % 3);
        b.vx = Math.sin(a) * sp;
        b.vy = Math.cos(a) * sp;
        b.vz = 2.5 + (k % 4) * 0.4;
      });
    }
  }

  /** `movers`: the vehicles on the move (crowd.ts), which bowl over a cat too slow to get out of the way. */
  update(dt: number, camera: THREE.Camera, player: PlayerState, movers: Mover[] = []): void {
    this.time += dt;
    this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen);
    const px = player.x, py = player.y;
    this.spawnTimer -= dt;
    this.pigeonCooldown -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 0.5;
      this.spawn(px, py);
    }
    // Things to run or fly from: the player on foot up close, or a moving vehicle further out.
    const moving = player.vehicle && Math.abs(player.speed) > 2;
    const scare = (x: number, y: number, onFoot: number, driving: number) => Math.hypot(x - px, y - py) < (moving ? driving : player.vehicle ? 0 : onFoot);

    for (let i = this.cats.length - 1; i >= 0; i--) {
      const c = this.cats[i];
      if (Math.hypot(c.x - px, c.y - py) > KEEP_RADIUS) { this.cats.splice(i, 1); continue; }
      if (c.state !== 'run' && scare(c.x, c.y, 3, 8)) {
        c.state = 'run';
        c.timer = 2 + Math.random();
        c.heading = Math.atan2(c.x - px, -(c.y - py)) + (Math.random() - 0.5);
      }
      c.timer -= dt;
      if (c.timer <= 0) {
        const r = Math.random();
        if (c.state === 'run' || c.state === 'walk') { c.state = r < 0.5 ? 'sit' : 'loaf'; c.timer = 8 + Math.random() * 14; }
        else if (r < 0.35) { c.state = 'walk'; c.timer = 2 + Math.random() * 4; c.heading += (Math.random() - 0.5) * 2.5; }
        else { c.state = r < 0.65 ? 'sit' : 'loaf'; c.timer = 6 + Math.random() * 12; }
      }
      // Clipped by a vehicle: off it flies, a few kilos against a tonne, and comes down on its feet running.
      if (c.air === undefined) {
        for (const m of movers) {
          if (Math.abs(m.z - c.z) > 2 || !contact(c.x, c.y, 0.18, m.x, m.y, m.heading, m.hw, m.hl, this.c4)) continue;
          const wx = m.vx - m.spin * (this.c4[1] - m.y), wy = m.vy + m.spin * (this.c4[0] - m.x);
          const closing = -(wx * this.c4[2] + wy * this.c4[3]);
          if (closing < 1.2) continue;
          c.vx = -this.c4[2] * closing * 1.1 + wx * 0.3;
          c.vy = -this.c4[3] * closing * 1.1 + wy * 0.3;
          c.vz = 1 + closing * 0.18;
          c.air = 0.01;
          c.roll = 0;
          break;
        }
      }
      if (c.air !== undefined) {
        c.vz! -= 9.81 * dt;
        c.air += c.vz! * dt;
        c.roll! += dt * 9;
        this.pos.x = c.x + c.vx! * dt;
        this.pos.y = c.y + c.vy! * dt;
        this.walls.resolveCircle(this.pos, 0.15, c.z);
        if (!this.terrain.isOpenWater(this.pos.x, this.pos.y, c.z)) { c.x = this.pos.x; c.y = this.pos.y; }
        c.z = this.terrain.heightAt(c.x, c.y, c.z);
        if (c.air <= 0) {
          // Down on its feet (a cat), and away.
          c.air = c.vx = c.vy = c.vz = c.roll = undefined;
          c.state = 'run';
          c.timer = 3;
          c.heading = Math.atan2(c.x - px, -(c.y - py)) + (Math.random() - 0.5);
        } else {
          this.e.set(c.roll!, c.heading, 0);
          this.m.compose(this.p.set(c.x, c.z + c.air, -c.y), this.q.setFromEuler(this.e), this.one);
          this.batch.quad(c.kind, this.m, c.phase, 1, 'walk');
          continue;
        }
      }
      const speed = c.state === 'run' ? 4.5 : c.state === 'walk' ? 0.5 : 0;
      if (speed) {
        c.phase += dt * speed * 5;
        this.pos.x = c.x + Math.sin(c.heading) * speed * dt;
        this.pos.y = c.y - Math.cos(c.heading) * speed * dt;
        this.walls.resolveCircle(this.pos, 0.15, c.z);
        if (!this.terrain.isOpenWater(this.pos.x, this.pos.y, c.z)) {
          c.x = this.pos.x;
          c.y = this.pos.y;
          c.z = this.terrain.heightAt(c.x, c.y, c.z);
        } else c.heading += Math.PI;
      }
      this.m.makeRotationY(c.heading).setPosition(c.x, c.z, -c.y);
      this.batch.quad(c.kind, this.m, c.phase, speed ? Math.min(1, speed / 2 + 0.4) : 0, c.state === 'run' || c.state === 'walk' ? 'walk' : c.state);
    }

    for (let i = this.flocks.length - 1; i >= 0; i--) {
      const f = this.flocks[i];
      if (Math.hypot(f.x - px, f.y - py) > KEEP_RADIUS || f.flying > 6) { this.flocks.splice(i, 1); continue; }
      if (!f.flying && scare(f.x, f.y, 5, 12)) {
        f.flying = 0.001;
        this.pigeonCooldown = 15;
        for (const b of f.birds) {
          const a = Math.atan2(b.x - px, b.y - py) + (Math.random() - 0.5) * 1.2, s = 4 + Math.random() * 2.5;
          b.vx = Math.sin(a) * s;
          b.vy = Math.cos(a) * s;
          b.vz = 2.2 + Math.random() * 1.5;
        }
      }
      if (f.flying) f.flying += dt;
      for (const b of f.birds) {
        b.phase += dt;
        if (f.flying) {
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.z += b.vz * dt;
          b.heading = Math.atan2(b.vx, -b.vy);
          this.e.set(-0.35, b.heading, 0);
          this.batch.bird('pigeon', this.m.compose(this.p.set(b.x, b.z, -b.y), this.q.setFromEuler(this.e), this.one), Math.sin(b.phase * 16) * 0.9, false);
          continue;
        }
        // Pottering about and pecking.
        const dx = b.tx - b.x, dy = b.ty - b.y, d = Math.hypot(dx, dy);
        let peck = 0;
        if (d > 0.1) {
          b.x += (dx / d) * 0.3 * dt;
          b.y += (dy / d) * 0.3 * dt;
          b.heading = Math.atan2(dx, -dy);
        } else {
          peck = Math.max(0, Math.sin(b.phase * 7)) * 0.5;
          if (Math.random() < dt * 0.4) {
            b.tx = f.x + (Math.random() - 0.5) * 4;
            b.ty = f.y + (Math.random() - 0.5) * 4;
          }
        }
        this.e.set(peck, b.heading, 0);
        this.batch.bird('pigeon', this.m.compose(this.p.set(b.x, b.z, -b.y), this.q.setFromEuler(this.e), this.one), 0, true);
      }
    }

    if (SKY_BIRDS) this.fly(dt, px, py);
    for (const f of this.sky) {
      // The flock drifts along to stay over the player.
      if (Math.hypot(f.x - px, f.y - py) > 50) {
        f.x += (px - f.x) * Math.min(1, dt * 0.15);
        f.y += (py - f.y) * Math.min(1, dt * 0.15);
      }
      f.angle += f.speed * dt;
      for (const b of f.birds) {
        b.phase += dt;
        const a = f.angle + b.a, r = f.radius * b.r;
        const x = f.x + Math.cos(a) * r, y = f.y + Math.sin(a) * r;
        const h = this.terrain.heightAt(x, y) + f.height + b.h + Math.sin(b.phase * 0.7) * 1.5;
        // Heading along the circle, banking into the turn.
        const turn = Math.sign(f.speed);
        const heading = Math.atan2(-Math.sin(a) * turn, -Math.cos(a) * turn);
        this.e.set(0, heading, -0.35 * turn);
        const glide = Math.sin(b.phase * 0.8 + b.a * 3) < -0.2;
        const flap = f.kind === 'swallow' ? (glide ? 0.1 : Math.sin(b.phase * 22) * 0.8) : Math.sin(b.phase * 3.5) * 0.5;
        this.batch.bird(f.kind, this.m.compose(this.p.set(x, h, -y), this.q.setFromEuler(this.e), this.one), flap, false);
      }
    }
  }

  /** The free-flying birds and those sat on the wires (B273). */
  private fly(dt: number, px: number, py: number): void {
    if (!this.flyers.length) {
      for (let i = 0; i < 6; i++) this.flyers.push(this.newBird('swallow', px, py));
      for (let i = 0; i < 2; i++) this.flyers.push(this.newBird('egret', px, py, i));
    }
    // Swallows and egrets fly by day, the swallows busiest in the dusk's insects, and go to roost with the dark and in a
    // heavy rain (B273 review): as it gets darker or wetter one after another drops out, each only while out of sight,
    // and comes back the same way (from where the player is now, so out of sight again).
    const aloft = Math.min(1, Math.max(0, (0.85 - NIGHT.value) / 0.3)) * Math.min(1, Math.max(0, (0.65 - RAIN.value) / 0.3));
    for (let idx = 0; idx < this.flyers.length; idx++) {
      const b = this.flyers[idx];
      const want = aloft > (idx % 6 + 0.5) / 6;
      if (!want && !b.off && (Math.hypot(b.x - px, b.y - py) > 150 || !this.frustum.containsPoint(this.v.set(b.x, b.h, -b.y)))) b.off = true;
      else if (want && b.off) {
        const nb = this.newBird(b.kind, px, py, idx - 6);
        if (!this.frustum.containsPoint(this.v.set(nb.x, nb.h, -nb.y))) Object.assign(b, nb, { off: false });
      }
      if (b.off) continue;
      b.phase += dt;
      const ground = this.terrain.heightAt(b.x, b.y);
      if (b.kind === 'swallow') {
        b.timer -= dt;
        // Its patch of sky follows the player; a new aim when it gets there or tires of it.
        if (b.timer <= 0 || Math.hypot(b.tx - b.x, b.ty - b.y) < 3) {
          const a = Math.random() * Math.PI * 2, r = 6 + Math.random() * 30;
          b.tx = px + Math.cos(a) * r; b.ty = py + Math.sin(a) * r;
          b.th = 5 + Math.random() * 16;
          b.timer = 0.8 + Math.random() * 1.8;
        }
      } else if (Math.hypot(b.x - px, b.y - py) > 260) Object.assign(b, this.newBird('egret', px, py));
      // Toward the aim at its cruising speed; the acceleration capped (a swallow pulls about 2 g, an egret a fraction).
      const cruise = b.kind === 'swallow' ? 9 : 7, pull = b.kind === 'swallow' ? 20 : 2.5;
      const dx = b.tx - b.x, dy = b.ty - b.y, dz = ground + b.th - b.h, d = Math.hypot(dx, dy, dz) || 1;
      let ax = (dx / d * cruise - b.vx) * 2.5, ay = (dy / d * cruise - b.vy) * 2.5, az = (dz / d * cruise - b.vh) * 2.5;
      const am = Math.hypot(ax, ay, az);
      if (am > pull) { ax *= pull / am; ay *= pull / am; az *= pull / am; }
      b.vx += ax * dt; b.vy += ay * dt; b.vh += az * dt;
      // (A swallow trades height for speed, swooping; it never goes below the eaves, nor the egret below the roofs.)
      b.x += b.vx * dt; b.y += b.vy * dt; b.h = Math.max(ground + (b.kind === 'swallow' ? 4 : 18), b.h + b.vh * dt);
      const sp = Math.hypot(b.vx, b.vy) || 1;
      // Banked by its sideways pull (left positive), eased.
      const lat = (b.vx * ay - b.vy * ax) / sp;
      b.bank += (-Math.atan(lat / 9.8) - b.bank) * Math.min(1, dt * 6);
      const heading = Math.atan2(b.vx, -b.vy), pitch = -Math.atan2(b.vh, sp) * 0.6;
      this.e.set(pitch, heading, b.bank);
      let flap: number;
      if (b.kind === 'swallow') {
        // Bursts of quick beats and short glides, wings half-shut in a hard turn.
        const glide = Math.sin(b.phase * 1.3 + b.tx) < -0.3;
        flap = glide ? 0.15 - Math.min(0.5, Math.abs(lat) * 0.03) : Math.sin(b.phase * 22) * 0.8;
      } else flap = Math.sin(b.phase * 0.5) < -0.5 ? 0.05 : Math.sin(b.phase * 3.2) * 0.55;
      this.batch.bird(b.kind, this.m.compose(this.p.set(b.x, b.h, -b.y), this.q.setFromEuler(this.e), this.one), flap, false);
    }
    // Sat on the wires near the player (poles.ts's perches), facing across the wire, turning now and then.
    const pp = this.perches;
    for (let i = 0, k = 0; i + 3 < pp.length; i += 4, k++) {
      const x = pp[i], y = pp[i + 1];
      if (Math.abs(x - px) > 60 || Math.abs(y - py) > 60) continue;
      const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453, seed = h - Math.floor(h);
      // Facing across the wire one way or the other, the head (the whole bird here) looking about: a new way every second
      // or so (its own pace), turned to in a quick tenth of a second, not snapped (B273 review).
      const t = (this.time + seed * 50) * (0.55 + seed * 0.4), n = Math.floor(t), f = t - n;
      const way = (j: number) => { const v = Math.sin((j + seed * 97) * 91.7) * 4375.85; return Math.floor((v - Math.floor(v)) * 3) - 1; };
      const e = Math.min(1, f / 0.14), look = (way(n - 1) + (way(n) - way(n - 1)) * e * e * (3 - 2 * e)) * 0.35;
      const heading = pp[i + 3] + (seed > 0.5 ? Math.PI : 0) + look;
      // (Sat up, the body tipped head-up, the tail hanging past the wire. Sparrows, not swallows: the town has no seasons
      // and its ginkgos are gold, when the swallows are long gone; the sparrows sit the wires all year.)
      this.e.set(-0.45, heading, 0);
      this.batch.bird('sparrow', this.m.compose(this.p.set(x, pp[i + 2] + 0.035, -y), this.q.setFromEuler(this.e), this.one), 0, true);
    }
  }

  private newBird(kind: BirdKind, px: number, py: number, i = 0): SkyBird {
    const a = Math.random() * Math.PI * 2;
    if (kind === 'egret') {
      // From far off on one side, across over the player's way to the far side; high, a long straight line.
      const r = 200 + i * 40, off = (Math.random() - 0.5) * 120;
      const x = px + Math.cos(a) * r - Math.sin(a) * off, y = py + Math.sin(a) * r + Math.cos(a) * off;
      const tx = px - Math.cos(a) * 400 - Math.sin(a) * off, ty = py - Math.sin(a) * 400 + Math.cos(a) * off;
      const h = this.terrain.heightAt(x, y) + 28 + Math.random() * 12;
      const d = Math.hypot(tx - x, ty - y);
      return { kind, x, y, h, vx: (tx - x) / d * 7, vy: (ty - y) / d * 7, vh: 0, tx, ty, th: h - this.terrain.heightAt(x, y), timer: 0, phase: Math.random() * 10, bank: 0 };
    }
    const r = 10 + Math.random() * 25, x = px + Math.cos(a) * r, y = py + Math.sin(a) * r;
    return { kind, x, y, h: this.terrain.heightAt(x, y) + 8 + Math.random() * 10, vx: -Math.sin(a) * 8, vy: Math.cos(a) * 8, vh: 0, tx: x, ty: y, th: 10, timer: 0, phase: Math.random() * 10, bank: 0 };
  }

  private visible(x: number, y: number): boolean {
    return this.frustum.containsPoint(this.v.set(x, 1, -y));
  }

  private spawn(px: number, py: number): void {
    if (!SKY_BIRDS && !this.sky.length) {
      for (let k = 0; k < 2; k++) {
        this.sky.push({
          kind: 'swallow', x: px, y: py, angle: Math.random() * 6, speed: (k ? -1 : 1) * (0.45 + Math.random() * 0.2), radius: 14 + k * 8, height: 17 + k * 5,
          birds: Array.from({ length: 3 + k }, () => ({ a: Math.random() * 1.2, r: 0.8 + Math.random() * 0.4, h: Math.random() * 3, phase: Math.random() * 10 })),
        });
      }
      this.sky.push({
        kind: 'egret', x: px + 30, y: py, angle: 0, speed: 0.1, radius: 40, height: 32,
        birds: [{ a: 0, r: 1, h: 0, phase: 0 }, { a: 0.12, r: 1.04, h: 1.2, phase: 1.3 }],
      });
    }
    if (this.cats.length < CATS) {
      const s = this.crowd.groundSpot(px, py, this.cats.length ? 20 : 10, 80);
      if (s && !(this.cats.length && Math.hypot(s.x - px, s.y - py) < 45 && this.visible(s.x, s.y)) && this.cats.every((c) => Math.hypot(c.x - s.x, c.y - s.y) > 12)) {
        const z = this.terrain.heightAt(s.x, s.y);
        this.cats.push({ kind: CAT_KINDS[Math.floor(Math.random() * CAT_KINDS.length)], x: s.x, y: s.y, z, heading: s.heading + (Math.random() < 0.5 ? 0 : Math.PI), state: Math.random() < 0.5 ? 'loaf' : 'sit', timer: 5 + Math.random() * 15, phase: 0 });
      }
    }
    if (this.flocks.length < PIGEON_FLOCKS && this.pigeonCooldown <= 0) {
      const s = this.crowd.groundSpot(px, py, 25, 90, Math.random() < 0.8);
      if (s && !(Math.hypot(s.x - px, s.y - py) < 50 && this.visible(s.x, s.y)) && this.flocks.every((f) => Math.hypot(f.x - s.x, f.y - s.y) > 35)) {
        const z = this.terrain.heightAt(s.x, s.y);
        const birds: Pigeon[] = [];
        for (let i = 5 + Math.floor(Math.random() * 4); i > 0; i--) {
          const x = s.x + (Math.random() - 0.5) * 3, y = s.y + (Math.random() - 0.5) * 3;
          birds.push({ x, y, z, heading: Math.random() * 6, tx: x, ty: y, vx: 0, vy: 0, vz: 0, phase: Math.random() * 6 });
        }
        this.flocks.push({ x: s.x, y: s.y, birds, flying: 0 });
      }
    }
  }
}
