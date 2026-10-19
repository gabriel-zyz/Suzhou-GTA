import * as THREE from 'three';
import { NIGHT } from '../world/night';

// Exhaust from the cars that burn petrol (ISSUES V10): faint grey puffs out of the tailpipe, a few a
// second ticking over and more pulling away, that drift back and up, spread and fade in a couple of
// seconds. The electric cars (green plates) have none. One instanced mesh of soft round billboards.

const MAX = 260;

/** Its own random stream (the regression checks replay Math.random seeded). */
let seed = 0x51ed27;
const rnd = (): number => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
/** Puffs a second idling, and more for each m/s² of speeding up. */
const IDLE_RATE = 2.2;
const ACCEL_RATE = 3.5;

interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  grow: number;
  /** How thick it starts. */
  dense: number;
  /** 0 exhaust; 1 smoke from a wrecked engine (darker, bigger, rising); 2 water from a burst hydrant (falls). */
  kind: number;
  /** The ground under water from a hydrant. */
  floor?: number;
}

/** A soft round blot, white in the middle fading out, for the puffs. */
function puffTexture(): THREE.DataTexture {
  const S = 64, data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (x + 0.5) / S - 0.5, dy = (y + 0.5) / S - 0.5;
      const r = Math.hypot(dx, dy) * 2;
      // Lumpy at the edge, so the puffs aren't perfect discs.
      const lump = 0.85 + 0.15 * Math.sin(Math.atan2(dy, dx) * 5 + r * 6);
      const a = Math.max(0, 1 - r / lump) ** 1.6;
      const i = (y * S + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  const t = new THREE.DataTexture(data, S, S);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export class Exhaust {
  readonly mesh: THREE.InstancedMesh;
  private readonly puffs: Puff[] = [];
  private readonly alpha: THREE.InstancedBufferAttribute;
  private readonly shade: THREE.InstancedBufferAttribute;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  /** Fractions of a puff owed, by emitter key (each call to emit is its own). */
  private owed = 0;

  constructor() {
    const geometry = new THREE.PlaneGeometry(1, 1);
    this.alpha = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
    this.alpha.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aAlpha', this.alpha);
    this.shade = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
    this.shade.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aShade', this.shade);
    const material = new THREE.MeshBasicMaterial({ color: '#d6d5cf', map: puffTexture(), transparent: true, depthWrite: false, fog: true });
    const uNight = NIGHT;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uNight = uNight;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aAlpha;\nattribute float aShade;\nvarying float vAlpha;\nvarying float vShade;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlpha = aAlpha;\nvShade = aShade;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying float vAlpha;\nvarying float vShade;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          diffuseColor.a *= vAlpha;
          // Smoke greyer and darker the more of it; water a pale blue-white.
          diffuseColor.rgb = vShade > 1.5 ? vec3(0.82, 0.9, 0.96) : mix(diffuseColor.rgb, vec3(0.16, 0.155, 0.15), vShade);
          diffuseColor.rgb *= mix(1.0, 0.3, uNight);`);
    };
    material.customProgramCacheKey = () => 'exhaust';
    this.mesh = new THREE.InstancedMesh(geometry, material, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.name = 'exhaust';
  }

  /**
   * A car's tailpipe at map point (x, y), height h, for `dt` s: the car going at (vx, vy) (map m/s),
   * the pipe pointing (bx, by), speeding up at `accel` m/s².
   */
  emit(x: number, y: number, h: number, vx: number, vy: number, bx: number, by: number, accel: number, dt: number): void {
    this.owed += (IDLE_RATE + ACCEL_RATE * Math.min(accel, 3)) * dt;
    while (this.owed >= 1) {
      this.owed -= 1;
      if (this.puffs.length >= MAX) this.puffs.shift();
      const jitter = () => (rnd() - 0.5) * 0.3;
      const out = 0.5 + rnd() * 0.4 + accel * 0.15;
      this.puffs.push({
        // Scene space: x east, y up, z south.
        x, y: h, z: -y,
        vx: vx * 0.35 + bx * out + jitter(), vy: 0.12 + rnd() * 0.15, vz: -(vy * 0.35 + by * out) + jitter(),
        age: 0, life: 1.4 + rnd() * 1.0, size: 0.08, grow: 0.35 + rnd() * 0.2,
        dense: 0.16 + Math.min(accel, 3) * 0.05, kind: 0,
      });
    }
  }

  private owedSmoke = 0;
  private owedWater = 0;

  /**
   * Smoke from a knocked-about engine at map point (x, y), height h, for `dt` s, the car going at
   * (vx, vy): `level` 0 the first thin white wisps of steam (a cracked radiator) .. 0.5 grey smoke
   * .. 1 thick black smoke (ISSUES V13, V21: it builds up as the engine gets worse).
   */
  smoke(x: number, y: number, h: number, vx: number, vy: number, level: number, dt: number): void {
    this.owedSmoke += (1.2 + level * 13) * dt;
    while (this.owedSmoke >= 1) {
      this.owedSmoke -= 1;
      if (this.puffs.length >= MAX) this.puffs.shift();
      this.puffs.push({
        x: x + (rnd() - 0.5) * 0.5, y: h, z: -y + (rnd() - 0.5) * 0.5,
        vx: vx * 0.25 + (rnd() - 0.5) * 0.3, vy: 0.6 + rnd() * 0.5 + (1 - level) * 0.4, vz: -vy * 0.25 + (rnd() - 0.5) * 0.3,
        age: 0, life: 1.2 + level * 2 + rnd() * 1.2, size: 0.25 + level * 0.3, grow: 0.5 + level * 0.7,
        // How thick (and so how dark) it is: from a pale wisp to black.
        dense: 0.6 + level * 0.4, kind: 1,
      });
    }
  }

  private owedTyre = 0;

  /** Tyre smoke where a wheel scrubs at map point (x, y), the road at height h, `amount` 0..1 (ISSUES V21): pale, low, hanging behind. */
  tyre(x: number, y: number, h: number, vx: number, vy: number, amount: number, dt: number): void {
    this.owedTyre += amount * 22 * dt;
    while (this.owedTyre >= 1) {
      this.owedTyre -= 1;
      if (this.puffs.length >= MAX) this.puffs.shift();
      this.puffs.push({
        x: x + (rnd() - 0.5) * 0.3, y: h + 0.15, z: -y + (rnd() - 0.5) * 0.3,
        vx: vx * 0.15 + (rnd() - 0.5) * 0.6, vy: 0.25 + rnd() * 0.3, vz: -vy * 0.15 + (rnd() - 0.5) * 0.6,
        age: 0, life: 1.2 + rnd() * 1.0, size: 0.3, grow: 1.1 + rnd() * 0.4,
        dense: 0.52 + amount * 0.08, kind: 1,
      });
    }
  }

  /** Water from a burst hydrant at map point (x, y), its top at height h, for `dt` s: `strength` 0..1 as it dies down. */
  water(x: number, y: number, h: number, strength: number, dt: number): void {
    this.owedWater += 60 * strength * dt;
    while (this.owedWater >= 1) {
      this.owedWater -= 1;
      if (this.puffs.length >= MAX) this.puffs.shift();
      const a = rnd() * Math.PI * 2, out = 0.4 + rnd() * 0.6;
      this.puffs.push({
        x, y: h, z: -y,
        vx: Math.cos(a) * out, vy: (7 + rnd() * 2.5) * (0.5 + 0.5 * strength), vz: Math.sin(a) * out,
        age: 0, life: 1.8 + rnd() * 0.4, size: 0.22, grow: 0.45,
        dense: 0.9, kind: 2, floor: h - 0.75,
      });
    }
  }

  /**
   * Something going into the water at map point (x, y), the surface at height h, at `speed` m/s
   * (ISSUES P41): a crown of spray thrown up and out round it, falling back, the harder the bigger.
   */
  splash(x: number, y: number, h: number, speed: number): void {
    const k = Math.min(1, speed / 8), n = Math.round(14 + 40 * k);
    for (let i = 0; i < n; i++) {
      if (this.puffs.length >= MAX) this.puffs.shift();
      const a = rnd() * Math.PI * 2, out = 0.6 + rnd() * (1 + 2 * k);
      this.puffs.push({
        x: x + Math.cos(a) * 0.25, y: h + 0.05, z: -y + Math.sin(a) * 0.25,
        vx: Math.cos(a) * out, vy: 1.5 + rnd() * (2 + 4 * k), vz: Math.sin(a) * out,
        age: 0, life: 0.8 + rnd() * 0.5, size: 0.18 + 0.12 * k, grow: 0.5,
        dense: 0.85, kind: 2, floor: h,
      });
    }
  }

  update(dt: number, camera: THREE.Camera): void {
    camera.getWorldQuaternion(this.q);
    let n = 0;
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.age += dt;
      if (p.age >= p.life) { this.puffs.splice(i, 1); continue; }
      if (p.kind === 2) {
        // Water falls, and splashes out where it lands.
        p.vy -= 9.81 * dt;
        if (p.y < (p.floor ?? 0) && p.vy < 0) { p.y = p.floor ?? 0; p.vy = 0; p.vx *= 0.9; p.vz *= 0.9; }
      } else {
        // The air slows it; warm, it rises a little (smoke from a hot engine, more).
        const drag = Math.exp(-dt * (p.kind ? 1.2 : 2.2));
        p.vx *= drag;
        p.vz *= drag;
        p.vy = p.vy * drag + (p.kind ? 0.35 : 0.08) * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.size += p.grow * dt;
    }
    for (const p of this.puffs) {
      if (n >= MAX) break;
      const t = p.age / p.life;
      this.m.compose(this.p.set(p.x, p.y, p.z), this.q, this.s.setScalar(p.size));
      this.mesh.setMatrixAt(n, this.m);
      this.alpha.setX(n, p.dense * Math.min(1, p.age / 0.12) * (1 - t) ** 1.5);
      this.shade.setX(n, p.kind === 2 ? 2 : p.kind === 1 ? Math.max(0, Math.min(1, (p.dense - 0.68) * 3)) : 0);
      n++;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.alpha.needsUpdate = true;
      this.shade.needsUpdate = true;
    }
  }
}
