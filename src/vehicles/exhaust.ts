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
    const material = new THREE.MeshBasicMaterial({ color: '#d6d5cf', map: puffTexture(), transparent: true, depthWrite: false, fog: true });
    const uNight = NIGHT;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uNight = uNight;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aAlpha;\nvarying float vAlpha;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlpha = aAlpha;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying float vAlpha;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vAlpha;\ndiffuseColor.rgb *= mix(1.0, 0.3, uNight);');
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
        dense: 0.16 + Math.min(accel, 3) * 0.05,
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
      // The air slows it; warm, it rises a little.
      const drag = Math.exp(-dt * 2.2);
      p.vx *= drag;
      p.vz *= drag;
      p.vy = p.vy * drag + 0.08 * dt;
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
      n++;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.alpha.needsUpdate = true;
    }
  }
}
