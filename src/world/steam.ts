import * as THREE from 'three';
import { NIGHT, SHOPS_OPEN } from './night';
import { RAIN } from './weather';
import { windAt } from './wind';

// Steam off the shops' steamers and smoke off their grills (ISSUES B273; 苏式糕团 and 生煎 counters, 烧烤 out front):
// soft billboards that leave the top of the stack warm and buoyant, rise fast at first and slow as they cool, spread,
// lean with the wind (wind.ts: the gust where each one is, so a gust bends the plume and it straightens again) and
// thin out in a couple of seconds; thicker on a cold wet day, as breath is. The steam white and faint, a grill's smoke
// a little grey. Only near the camera (STEAM_REACH), only while the shops are open. Its own small pool, so the cars'
// exhaust and a wreck's smoke (vehicles/exhaust.ts) are never crowded out. `?rsteam=0`: none.

const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
export const STEAM_ON = params.get('rsteam') !== '0';
/** Puffs a second off one steamer (a grill takes 0.6 of it), how far off they are made. */
const RATE = Number(params.get('rsteamrate') ?? 11), STEAM_REACH = 45;
const MAX = 160;

let seed = 0x5be3a1;
const rnd = (): number => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

interface Puff { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; dense: number; grey: number }

function puffTexture(): THREE.DataTexture {
  const S = 64, data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (x + 0.5) / S - 0.5, dy = (y + 0.5) / S - 0.5, r = Math.hypot(dx, dy) * 2;
    // Wispy: a soft core, its edge broken by a few lobes.
    const lump = 0.78 + 0.12 * Math.sin(Math.atan2(dy, dx) * 4 + r * 7) + 0.1 * Math.sin(Math.atan2(dy, dx) * 9 + 1.7);
    const a = Math.max(0, 1 - r / lump) ** 2.2;
    const i = (y * S + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = 255;
    data[i + 3] = Math.round(a * 255);
  }
  const t = new THREE.DataTexture(data, S, S);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export class Steam {
  readonly mesh: THREE.InstancedMesh;
  private readonly puffs: Puff[] = [];
  private readonly alpha: THREE.InstancedBufferAttribute;
  private readonly grey: THREE.InstancedBufferAttribute;
  private readonly owed: number[];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly w = { x: 0, y: 0 };
  /** Off while running (for timing one way against the other in one page). */
  enabled = STEAM_ON;

  /** `sources`: ShopFronts.steamers ([x, y, height, kind] each). */
  constructor(private readonly sources: number[]) {
    this.owed = new Array(sources.length / 4).fill(0);
    const geometry = new THREE.PlaneGeometry(1, 1);
    this.alpha = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1).setUsage(THREE.DynamicDrawUsage);
    this.grey = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aAlpha', this.alpha);
    geometry.setAttribute('aGrey', this.grey);
    const material = new THREE.MeshBasicMaterial({ color: '#f2f1ec', map: puffTexture(), transparent: true, depthWrite: false, fog: true });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uNight = NIGHT;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aAlpha;\nattribute float aGrey;\nvarying float vAlpha;\nvarying float vGrey;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlpha = aAlpha;\nvGrey = aGrey;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying float vAlpha;\nvarying float vGrey;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          diffuseColor.a *= vAlpha;
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.55, 0.54, 0.52 ), vGrey );
          // (After dark lit by the shop it comes off: dimmer, warmer.)
          diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.42, 0.36, 0.28 ), uNight );`);
    };
    material.customProgramCacheKey = () => 'steam';
    this.mesh = new THREE.InstancedMesh(geometry, material, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.name = 'steam';
  }

  /** On by `dt` s, round the camera (`eye` map x, y). */
  update(dt: number, camera: THREE.Camera, ex: number, ey: number): void {
    if (this.enabled && SHOPS_OPEN.value > 0.5 && dt > 0) {
      const src = this.sources, wet = RAIN.value;
      for (let i = 0, k = 0; i + 3 < src.length; i += 4, k++) {
        const x = src[i], y = src[i + 1];
        if (Math.abs(x - ex) > STEAM_REACH || Math.abs(y - ey) > STEAM_REACH) continue;
        const grill = src[i + 3] === 1;
        this.owed[k] += RATE * (grill ? 0.6 : 1) * (1 + wet * 0.5) * dt;
        while (this.owed[k] >= 1) {
          this.owed[k] -= 1;
          if (this.puffs.length >= MAX) this.puffs.shift();
          const spread = grill ? 0.35 : 0.18;
          this.puffs.push({
            x: x + (rnd() - 0.5) * spread, y: src[i + 2] + 0.02, z: -(y + (rnd() - 0.5) * spread),
            vx: (rnd() - 0.5) * 0.12, vy: 0.55 + rnd() * 0.35, vz: (rnd() - 0.5) * 0.12,
            age: 0, life: (grill ? 1.6 : 1.5) + rnd() * 1.0 + wet * 0.8, size: grill ? 0.2 : 0.16,
            dense: (grill ? 0.2 : 0.36) * (1 + wet * 0.5), grey: grill ? 0.35 + rnd() * 0.2 : 0,
          });
        }
      }
    }
    if (!this.puffs.length && this.mesh.count === 0) return;
    let n = 0;
    this.q.copy(camera.quaternion);
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.age += dt;
      if (p.age >= p.life) { this.puffs.splice(i, 1); continue; }
      // Buoyant while warm, slowing as it cools and mixes; carried by the air's own speed there (a first-order lag,
      // its little mass: it takes the wind in a few tenths of a second).
      windAt(p.x, -p.z, this.w);
      const k = 1 - Math.exp(-dt / 0.35);
      // (Half the open street's wind: a shopfront is in the lee of its own house.)
      p.vx += (this.w.x * 0.5 - p.vx) * k;
      p.vz += (-this.w.y * 0.5 - p.vz) * k;
      p.vy += (0.08 - p.vy) * (1 - Math.exp(-dt / 0.9));
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const t = p.age / p.life;
      const size = p.size + t * 0.75;
      // Thickest just off the lid (half of it already as it leaves, B273 review: it came in only 15 cm up, as if from
      // behind the counter), fading as it spreads.
      const a = p.dense * (0.5 + 0.5 * Math.min(1, t * 8)) * (1 - t) ** 1.4;
      this.m.compose(this.p.set(p.x, p.y, p.z), this.q, this.s.set(size, size, size));
      this.mesh.setMatrixAt(n, this.m);
      this.alpha.setX(n, a);
      this.grey.setX(n, p.grey);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.alpha.needsUpdate = true;
    this.grey.needsUpdate = true;
  }
}
