import * as THREE from 'three';
import { NIGHT } from '../world/night';

// Fire and what flies about in a crash (ISSUES V16): flames licking up out of a burning car, the
// fireball when it goes up, sparks off a wheel rim scraping the road, the glow fire throws on the
// ground round it (brighter after dark; no real lights, which would cost every material a pass),
// the black scorch left under a burnt-out wreck; and, lit like everything else, the crumbs of a
// broken window and bits of a car blown apart, falling, bouncing and lying in the road.
//
// Kept small and steady: every kind lives in a fixed pool, its numbers in typed arrays, the newest
// taking the place of the oldest; nothing is made while it runs.

/** Its own random stream (the regression checks replay Math.random seeded). */
let seed = 0x2f6e2b;
const rnd = (): number => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

const FLAMES = 260;
const BITS = 420;
const GLOWS = 10;
const SCORCHES = 10;
const GRAVITY = 9.81;

/** A tongue of flame: hot white-yellow at the bottom middle, ragged, fading to its tip. */
function flameTexture(): THREE.DataTexture {
  const W = 32, H = 64, data = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) {
    const v = (j + 0.5) / H;
    for (let i = 0; i < W; i++) {
      const u = (i + 0.5) / W - 0.5;
      // Wide at the bottom, to a point at the top, the edge wavering.
      const width = 0.48 * Math.pow(1 - v, 0.6) * (0.85 + 0.15 * Math.sin(v * 19 + u * 5));
      const across = Math.max(0, 1 - Math.abs(u) / Math.max(width, 1e-3));
      const a = Math.pow(across, 1.4) * Math.min(1, v * 6) * (1 - v * 0.55);
      const k = (j * W + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255;
      data[k + 3] = Math.round(Math.min(1, a) * 255);
    }
  }
  const t = new THREE.DataTexture(data, W, H);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** A soft round spot, `edge` how hard its rim is: the fireball's puffs, the glow on the ground, the scorch. */
function roundTexture(power: number): THREE.DataTexture {
  const S = 64, data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const r = Math.hypot((x + 0.5) / S - 0.5, (y + 0.5) / S - 0.5) * 2;
      const a = Math.max(0, 1 - r) ** power;
      const k = (y * S + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255;
      data[k + 3] = Math.round(a * 255);
    }
  }
  const t = new THREE.DataTexture(data, S, S);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/** Kinds of hot thing. */
const Flame = 0, Ball = 1, Spark = 2;

/**
 * Flames, fireballs and sparks: billboards added onto what's behind them, their colour by how hot
 * they still are (white-yellow, orange, deep red). Plus the glow on the ground and the scorches.
 */
export class Flames {
  readonly group = new THREE.Group();
  private readonly mesh: THREE.InstancedMesh;
  private readonly heat: THREE.InstancedBufferAttribute;
  private readonly fade: THREE.InstancedBufferAttribute;
  // Per particle: place and velocity (scene), age and life, size and growth, kind, how hot.
  private readonly px = new Float32Array(FLAMES);
  private readonly py = new Float32Array(FLAMES);
  private readonly pz = new Float32Array(FLAMES);
  private readonly vx = new Float32Array(FLAMES);
  private readonly vy = new Float32Array(FLAMES);
  private readonly vz = new Float32Array(FLAMES);
  private readonly age = new Float32Array(FLAMES);
  private readonly life = new Float32Array(FLAMES);
  private readonly size = new Float32Array(FLAMES);
  private readonly grow = new Float32Array(FLAMES);
  private readonly kind = new Uint8Array(FLAMES);
  private readonly hot = new Float32Array(FLAMES);
  private readonly floor = new Float32Array(FLAMES);
  private next = 0;
  private alive = 0;
  private owed = 0;
  private readonly glows: THREE.InstancedMesh;
  private glowCount = 0;
  private readonly scorches: THREE.InstancedMesh;
  private scorchNext = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  /** Frames left drawing an empty pool, so its shader is built at the start rather than at the first fire. */
  private warm = 3;
  private time = 0;

  constructor() {
    this.group.name = 'fire';
    const geometry = new THREE.PlaneGeometry(1, 1).translate(0, 0.35, 0);
    this.heat = new THREE.InstancedBufferAttribute(new Float32Array(FLAMES), 1);
    this.heat.setUsage(THREE.DynamicDrawUsage);
    this.fade = new THREE.InstancedBufferAttribute(new Float32Array(FLAMES), 1);
    this.fade.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aHeat', this.heat);
    geometry.setAttribute('aFade', this.fade);
    const flame = flameTexture(), ball = roundTexture(1.6);
    const material = new THREE.MeshBasicMaterial({ map: flame, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: true });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uBall = { value: ball };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aHeat;\nattribute float aFade;\nvarying float vHeat;\nvarying float vFade;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeat = aHeat;\nvFade = aFade;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uBall;\nvarying float vHeat;\nvarying float vFade;')
        .replace('#include <map_fragment>', `
          // Flames are tongues (heat under 2); fireballs and sparks round (2 + heat).
          float a = vHeat < 1.5 ? texture2D(map, vMapUv).a : texture2D(uBall, vMapUv).a;
          float h = fract(vHeat * 0.9999);
          // White-yellow, orange, a deep smoky red as it cools.
          vec3 col = mix(vec3(0.55, 0.08, 0.02), vec3(1.0, 0.45, 0.08), smoothstep(0.0, 0.55, h));
          col = mix(col, vec3(1.0, 0.92, 0.6), smoothstep(0.6, 1.0, h));
          diffuseColor.rgb = col;
          diffuseColor.a = a * vFade;`);
    };
    material.customProgramCacheKey = () => 'fire';
    this.mesh = new THREE.InstancedMesh(geometry, material, FLAMES);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < FLAMES; i++) this.mesh.setMatrixAt(i, ZERO);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.group.add(this.mesh);

    // The glow on the ground round a fire: flat, added on, orange.
    const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.glows = new THREE.InstancedMesh(flat, new THREE.MeshBasicMaterial({
      map: roundTexture(2.2), color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false,
    }), GLOWS);
    this.glows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.glows.setColorAt(0, this.c.setRGB(0, 0, 0));
    this.glows.count = 0;
    this.glows.frustumCulled = false;
    this.glows.renderOrder = 1;
    this.group.add(this.glows);
    // Scorch marks: a dark ring of soot on the road under a burnt-out car.
    this.scorches = new THREE.InstancedMesh(flat, new THREE.MeshBasicMaterial({
      map: roundTexture(0.9), color: '#0c0b0a', transparent: true, opacity: 0.8, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }), SCORCHES);
    for (let i = 0; i < SCORCHES; i++) this.scorches.setMatrixAt(i, ZERO);
    this.scorches.count = 0;
    this.scorches.frustumCulled = false;
    this.scorches.renderOrder = 1;
    this.group.add(this.scorches);
  }

  private add(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, grow: number, hot: number, floor = -1e9): void {
    const i = this.next;
    this.next = (this.next + 1) % FLAMES;
    if (this.life[i] <= this.age[i]) this.alive++;
    this.px[i] = x; this.py[i] = y; this.pz[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = 0;
    this.life[i] = life;
    this.size[i] = size;
    this.grow[i] = grow;
    this.kind[i] = kind;
    this.hot[i] = hot;
    this.floor[i] = floor;
  }

  /** A fire burning at map point (x, y), its base at height h, `size` 0..1 (a small one under a bonnet .. a car burning out), for `dt` s. */
  flame(x: number, y: number, h: number, size: number, dt: number): void {
    this.owed += (6 + size * 30) * dt;
    while (this.owed >= 1) {
      this.owed -= 1;
      const r = 0.25 + size * 0.55;
      this.add(Flame, x + (rnd() - 0.5) * r * 2, h + rnd() * 0.15, -y + (rnd() - 0.5) * r * 2,
        (rnd() - 0.5) * 0.4, 1.2 + rnd() * 1.4 * (0.5 + size), (rnd() - 0.5) * 0.4,
        0.35 + rnd() * 0.45, 0.35 + size * 0.7 * (0.6 + rnd() * 0.6), -0.4, 0.75 + rnd() * 0.25);
    }
  }

  /** A car going up at map point (x, y), height h: a ball of fire rolling out and up, and sparks. */
  fireball(x: number, y: number, h: number, power = 1): void {
    for (let k = 0; k < 26; k++) {
      const a = rnd() * Math.PI * 2, out = (2 + rnd() * 5) * power, up = 1.5 + rnd() * 5 * power;
      this.add(Ball, x + Math.cos(a) * 0.6, h + rnd() * 0.8, -y + Math.sin(a) * 0.6, Math.cos(a) * out, up, Math.sin(a) * out,
        0.7 + rnd() * 0.6, 1.2 + rnd() * 1.4, 3.2 * power, 0.85 + rnd() * 0.15);
    }
    this.sparks(x, y, h + 0.5, 0, 0, 0, 40, 9);
  }

  /** `n` sparks thrown from map point (x, y), height h, going (vx, vy, vz) map m/s, scattered by `spread` m/s; landing at height `floor`. */
  sparks(x: number, y: number, h: number, vx: number, vy: number, vz: number, n: number, spread: number, floor = h - 0.6): void {
    for (let k = 0; k < n; k++) {
      this.add(Spark, x, h, -y, vx + (rnd() - 0.5) * spread, vz + rnd() * spread * 0.6, -vy + (rnd() - 0.5) * spread,
        0.25 + rnd() * 0.45, 0.05 + rnd() * 0.04, -0.05, 1, floor);
    }
  }

  /** Starts a frame's glows on the ground. */
  begin(): void {
    this.glowCount = 0;
  }

  /** The glow round a fire at map point (x, y), ground height z, `radius` m across, `power` 0..1. */
  glow(x: number, y: number, z: number, radius: number, power: number): void {
    if (this.glowCount >= GLOWS) return;
    const flicker = 0.85 + 0.15 * Math.sin(this.time * 37 + x) * Math.sin(this.time * 23 + y);
    const k = power * flicker * (0.12 + 0.55 * NIGHT.value);
    this.m.compose(this.p.set(x, z + 0.04, -y), this.q.identity(), this.s.set(radius * 2, 1, radius * 2));
    this.glows.setMatrixAt(this.glowCount, this.m);
    this.glows.setColorAt(this.glowCount++, this.c.setRGB(k, k * 0.45, k * 0.12));
  }

  /** A scorch on the road at map point (x, y), ground height z, `radius` m: it stays (the oldest goes first). */
  scorch(x: number, y: number, z: number, radius: number, heading: number): void {
    this.m.compose(this.p.set(x, z + 0.03, -y), this.q.setFromAxisAngle(this.p.set(0, 1, 0), heading), this.s.set(radius * 2, 1, radius * 2.6));
    this.scorches.setMatrixAt(this.scorchNext, this.m);
    this.scorchNext = (this.scorchNext + 1) % SCORCHES;
    this.scorches.count = Math.min(SCORCHES, Math.max(this.scorches.count, this.scorchNext === 0 ? SCORCHES : this.scorchNext));
    this.scorches.instanceMatrix.needsUpdate = true;
  }

  /** Clears the scorches (a teleport). */
  reset(): void {
    this.scorches.count = 0;
    this.scorchNext = 0;
  }

  update(dt: number, camera: THREE.Camera): void {
    this.time += dt;
    this.glows.count = this.glowCount;
    this.glows.visible = this.glowCount > 0;
    if (this.glowCount) {
      this.glows.instanceMatrix.needsUpdate = true;
      if (this.glows.instanceColor) this.glows.instanceColor.needsUpdate = true;
    }
    this.scorches.visible = this.scorches.count > 0;
    if (this.warm > 0) this.warm--;
    this.mesh.visible = this.alive > 0 || this.warm > 0;
    if (!this.alive) return;
    camera.getWorldQuaternion(this.q);
    let alive = 0;
    for (let i = 0; i < FLAMES; i++) {
      if (this.age[i] >= this.life[i]) continue;
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        this.mesh.setMatrixAt(i, ZERO);
        continue;
      }
      alive++;
      const kind = this.kind[i], t = this.age[i] / this.life[i];
      if (kind === Spark) {
        this.vy[i] -= GRAVITY * dt;
        if (this.py[i] < this.floor[i] && this.vy[i] < 0) { this.vy[i] *= -0.3; this.vx[i] *= 0.6; this.vz[i] *= 0.6; this.py[i] = this.floor[i]; }
      } else {
        // The air holds it back; hot, it rises.
        const drag = Math.exp(-dt * (kind === Ball ? 2.6 : 1.5));
        this.vx[i] *= drag;
        this.vz[i] *= drag;
        this.vy[i] = this.vy[i] * drag + (kind === Ball ? 2.2 : 1.2) * dt;
      }
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
      this.size[i] = Math.max(0.02, this.size[i] + this.grow[i] * dt);
      const sz = this.size[i];
      this.m.compose(this.p.set(this.px[i], this.py[i], this.pz[i]), this.q, kind === Flame ? this.s.set(sz * 0.7, sz * 1.5, 1) : this.s.setScalar(sz));
      this.mesh.setMatrixAt(i, this.m);
      const h = this.hot[i] * (1 - t * (kind === Ball ? 0.95 : 0.7));
      // Flames under 1, fireballs and sparks as 2 + heat (round).
      this.heat.setX(i, kind === Flame ? Math.min(0.999, h) : 2 + Math.min(0.999, h));
      this.fade.setX(i, (kind === Ball ? 0.9 : kind === Spark ? 1.6 : 0.7) * Math.min(1, this.age[i] / 0.06) * (1 - t) ** (kind === Ball ? 1.3 : 0.8));
    }
    this.alive = alive;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.heat.needsUpdate = true;
    this.fade.needsUpdate = true;
  }
}

/**
 * Bits lit like everything else: a window's crumbs (pale, catching the light), bits of black trim
 * and charred metal from a car blown apart. They fly, bounce off the ground they came down on, and
 * lie there a while before they go.
 */
export class Bits {
  readonly mesh: THREE.InstancedMesh;
  private readonly px = new Float32Array(BITS);
  private readonly py = new Float32Array(BITS);
  private readonly pz = new Float32Array(BITS);
  private readonly vx = new Float32Array(BITS);
  private readonly vy = new Float32Array(BITS);
  private readonly vz = new Float32Array(BITS);
  private readonly rx = new Float32Array(BITS);
  private readonly ry = new Float32Array(BITS);
  private readonly spin = new Float32Array(BITS);
  private readonly size = new Float32Array(BITS);
  private readonly floor = new Float32Array(BITS);
  private readonly age = new Float32Array(BITS);
  private readonly life = new Float32Array(BITS);
  /** 1 while it moves (its place is worked out again each frame). */
  private readonly moving = new Uint8Array(BITS);
  private next = 0;
  private alive = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private warm = 3;

  constructor() {
    // A chip: a flat four-sided bit.
    const geometry = new THREE.OctahedronGeometry(1, 0).scale(1, 0.25, 0.8);
    this.mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ color: '#ffffff' }), BITS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < BITS; i++) {
      this.mesh.setMatrixAt(i, ZERO);
      this.mesh.setColorAt(i, this.c.set('#cfe0e6'));
    }
    this.mesh.frustumCulled = false;
    this.mesh.name = 'bits';
  }

  /**
   * `n` bits from map point (x, y), height h, going (vx, vy, vz) map m/s scattered by `spread`,
   * landing on the ground at height `floor`: `glass` (pale) or not (charred, dark), about `size` m.
   */
  throw(x: number, y: number, h: number, vx: number, vy: number, vz: number, n: number, spread: number, floor: number, glass: boolean, size = 0.03): void {
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % BITS;
      if (this.age[i] >= this.life[i]) this.alive++;
      this.px[i] = x + (rnd() - 0.5) * 0.4; this.py[i] = h + (rnd() - 0.5) * 0.2; this.pz[i] = -y + (rnd() - 0.5) * 0.4;
      this.vx[i] = vx + (rnd() - 0.5) * spread; this.vy[i] = vz + rnd() * spread * 0.5; this.vz[i] = -vy + (rnd() - 0.5) * spread;
      this.rx[i] = rnd() * 6; this.ry[i] = rnd() * 6; this.spin[i] = 6 + rnd() * 14;
      this.size[i] = size * (0.5 + rnd());
      this.floor[i] = floor + 0.01;
      this.age[i] = 0;
      this.life[i] = glass ? 40 + rnd() * 20 : 60;
      this.moving[i] = 1;
      const g = glass ? 0.78 + rnd() * 0.15 : 0.06 + rnd() * 0.08;
      this.mesh.setColorAt(i, glass ? this.c.setRGB(g * 0.92, g, g * 1.02) : this.c.setRGB(g, g * 0.95, g * 0.9));
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /** Clears them all (a teleport). */
  reset(): void {
    for (let i = 0; i < BITS; i++) {
      this.age[i] = this.life[i] = 0;
      this.moving[i] = 0;
      this.mesh.setMatrixAt(i, ZERO);
    }
    this.alive = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number): void {
    if (this.warm > 0) this.warm--;
    this.mesh.visible = this.alive > 0 || this.warm > 0;
    if (!this.alive) return;
    let changed = false, alive = 0;
    for (let i = 0; i < BITS; i++) {
      if (this.age[i] >= this.life[i]) continue;
      this.age[i] += dt;
      const left = this.life[i] - this.age[i];
      if (left <= 0) {
        this.mesh.setMatrixAt(i, ZERO);
        this.moving[i] = 0;
        changed = true;
        continue;
      }
      alive++;
      // In its last two seconds it shrinks away.
      const going = left < 2;
      if (!this.moving[i] && !going) continue;
      if (this.moving[i]) {
        this.vy[i] -= GRAVITY * dt;
        this.px[i] += this.vx[i] * dt;
        this.py[i] += this.vy[i] * dt;
        this.pz[i] += this.vz[i] * dt;
        this.rx[i] += this.spin[i] * dt;
        this.ry[i] += this.spin[i] * 0.7 * dt;
        if (this.py[i] < this.floor[i]) {
          this.py[i] = this.floor[i];
          // A tinkling bounce, then it skids and lies flat.
          if (this.vy[i] < -1.5) { this.vy[i] *= -0.25; this.vx[i] *= 0.5; this.vz[i] *= 0.5; this.spin[i] *= 0.5; }
          else { this.vy[i] = 0; this.vx[i] *= 0.3; this.vz[i] *= 0.3; this.spin[i] = 0; this.rx[i] = 0; this.moving[i] = 0; }
        }
      }
      const sz = this.size[i] * (going ? left / 2 : 1);
      this.m.compose(this.p.set(this.px[i], this.py[i], this.pz[i]), this.q.setFromEuler(this.e.set(this.rx[i], this.ry[i], 0)), this.s.setScalar(sz));
      this.mesh.setMatrixAt(i, this.m);
      changed = true;
    }
    this.alive = alive;
    if (changed) this.mesh.instanceMatrix.needsUpdate = true;
  }
}
