import * as THREE from 'three';
import { LAMPS, NIGHT } from './night';
import { WET } from './weather';

// The street lamps' light on the ground after dark (art-style「昼夜」: 路灯照亮脚下一圈), painted the way
// the headlamps' pools are (vehicles/headlights.ts): a flat quad under each lamp head near the camera,
// a soft round pool added onto what's under it. No real lights; a knocked-down lamp has none.

/** How many pools at most, and how far from the camera they are drawn (fading out before). */
const MAX = 320;
const REACH = 170;
/** A lamp's reflection on the wet road (art-style「下雨」: 夜里映出路灯的竖条倒影): across, and how long toward the eye (m). */
const STREAK_W = 0.8, STREAK_L = 8;
/** A pool's strength at its middle with the lamps full on. */
const POOL = 0.18;
/** Grid cell for finding the lamps near the camera (m). */
const CELL = 50;
/** Lamps fitted to the ground round them per frame at most (about 0.7 ms each); the rest wait, unlit. */
const FITS_PER_FRAME = 4;

/** A pool's brightness from its middle out: full under the lamp, half by about 45% out, gone at the edge. */
function poolTexture(): THREE.DataTexture {
  const N = 64, data = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const r = Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2;
      const v = Math.round(255 * Math.max(0, 1 - THREE.MathUtils.smoothstep(r, 0, 1)) ** 1.2);
      data.set([v, v, v, 255], (j * N + i) * 4);
    }
  }
  const t = new THREE.DataTexture(data, N, N);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** A streak's brightness: soft either side, brightest near the lamp, fading toward the eye. */
function streakTexture(): THREE.DataTexture {
  const W = 16, H = 64, data = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const x = Math.abs((i + 0.5) / W - 0.5) * 2, t = (j + 0.5) / H;
      const v = Math.round(255 * (1 - THREE.MathUtils.smoothstep(x, 0.2, 1)) * THREE.MathUtils.smoothstep(t, 0, 0.12) * (1 - t) ** 1.4);
      data.set([v, v, v, 255], (j * W + i) * 4);
    }
  }
  const t = new THREE.DataTexture(data, W, H);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export interface LampHead {
  /** Where on the map the light falls (under the head), the ground's height there, the pool's radius (m). */
  x: number; y: number; z: number; r: number;
  /** Which prop it is ('lamp' or 'lantern', its start in its list), for knocking it out. */
  key: string;
}

export class LampPools {
  readonly mesh: THREE.InstancedMesh;
  /** The lamps' streaks on the wet road, toward the camera. */
  readonly streaks: THREE.InstancedMesh;
  private readonly streakMaterial: THREE.MeshBasicMaterial;
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly cells = new Map<string, LampHead[]>();
  private readonly out = new Set<string>();
  private readonly m = new THREE.Matrix4();
  private readonly material: THREE.MeshBasicMaterial;
  /** The heads already fitted to the ground round them (`fit`, props.ts fitPool). */
  private readonly fitted = new Set<LampHead>();

  constructor(heads: LampHead[], private readonly fit: (h: LampHead) => void = () => {}) {
    for (const h of heads) {
      const k = `${Math.floor(h.x / CELL)},${Math.floor(h.y / CELL)}`;
      let list = this.cells.get(k);
      if (!list) this.cells.set(k, (list = []));
      list.push(h);
    }
    const geometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.material = new THREE.MeshBasicMaterial({
      map: poolTexture(), color: '#ffc988', transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false,
    });
    this.mesh = new THREE.InstancedMesh(geometry, this.material, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'lamp-pools';
    this.mesh.visible = false;
    // Along +z from the lamp (z 0) to STREAK_L.
    const streak = new THREE.PlaneGeometry(STREAK_W, STREAK_L).rotateX(-Math.PI / 2).translate(0, 0, STREAK_L / 2);
    const uv = streak.getAttribute('uv'), pos = streak.getAttribute('position');
    for (let i = 0; i < uv.count; i++) uv.setY(i, pos.getZ(i) / STREAK_L);
    this.streakMaterial = new THREE.MeshBasicMaterial({
      map: streakTexture(), color: '#ffcf8a', transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, fog: false,
    });
    this.streaks = new THREE.InstancedMesh(streak, this.streakMaterial, MAX);
    this.streaks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.streaks.count = 0;
    this.streaks.frustumCulled = false;
    this.streaks.renderOrder = 1;
    this.streaks.name = 'lamp-streaks';
    this.streaks.visible = false;
  }

  /** A lamp knocked down (no light) or stood up again. */
  setDown(kind: 'lamp' | 'lantern', start: number, down: boolean): void {
    const key = `${kind}:${start}`;
    if (down) this.out.add(key);
    else this.out.delete(key);
  }

  /** The pools round `eye` (three.js), by how far the lamps are on (night.ts LAMPS). */
  update(eye: THREE.Vector3): void {
    const on = LAMPS.value;
    this.mesh.visible = on > 0.01;
    this.streaks.visible = this.mesh.visible && WET.value > 0.05;
    if (!this.mesh.visible) return;
    this.streakMaterial.opacity = 0.55 * on * WET.value;
    // Fading in as they warm up. A pool is added onto whatever is under it, whatever its colour: at 0.46 (B90, before
    // the ground took the lamps' light from the map, B125) two or three overlapping on a road of close-set lamps
    // washed the asphalt to a pale sand, paler than by day (道前街, ISSUES B174). Now only the brighter spot under a head.
    this.material.opacity = POOL * on;
    const ex = eye.x, ey = -eye.z, r = Math.ceil(REACH / CELL);
    const cx = Math.floor(ex / CELL), cy = Math.floor(ey / CELL);
    let n = 0, fits = FITS_PER_FRAME;
    for (let i = cx - r; i <= cx + r && n < MAX; i++) {
      for (let j = cy - r; j <= cy + r && n < MAX; j++) {
        const list = this.cells.get(`${i},${j}`);
        if (!list) continue;
        for (const h of list) {
          if (n >= MAX) break;
          const d = Math.hypot(h.x - ex, h.y - ey);
          if (d > REACH || this.out.has(h.key)) continue;
          if (!this.fitted.has(h)) {
            if (fits-- <= 0) continue;
            this.fit(h);
            this.fitted.add(h);
          }
          // Shrunk to nothing towards the edge of the reach, rather than popping out.
          const s = h.r * (1 - THREE.MathUtils.smoothstep(d, REACH * 0.75, REACH));
          if (s < 0.05) continue;
          this.m.makeScale(s, 1, s).setPosition(h.x, h.z, -h.y);
          this.mesh.setMatrixAt(n, this.m);
          if (this.streaks.visible) {
            // Turned toward the eye about the vertical: its +z (scene) runs from the lamp to the camera.
            this.q.setFromAxisAngle(this.up, Math.atan2(ex - h.x, h.y - ey));
            this.m.compose(this.p.set(h.x, h.z + 0.005, -h.y), this.q, this.one.set(s / h.r, 1, s / h.r));
            this.streaks.setMatrixAt(n, this.m);
          }
          n++;
        }
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.streaks.count = this.streaks.visible ? n : 0;
    this.streaks.instanceMatrix.needsUpdate = true;
  }
}

/** How far from the camera the signs' reflections are drawn, and how many at most. */
const SIGN_REACH = 90, SIGN_MAX = 240;

/**
 * The shop signs' reflections on a wet street at night (art-style「下雨」: 映出招牌的竖条倒影, ISSUES B82):
 * as the lamps' streaks, a strip in the sign's colour on the ground in front of it, drawn out toward the camera.
 */
export class SignStreaks {
  readonly mesh: THREE.InstancedMesh;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly cells = new Map<string, number[]>();
  private readonly z: Float32Array;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor(private readonly signs: { x: number; y: number; nx: number; ny: number; w: number; color: THREE.Color }[], heightAt: (x: number, y: number) => number) {
    this.z = new Float32Array(signs.length);
    signs.forEach((g, i) => {
      // A metre and a half out from the wall, on the pavement or the road there.
      const gx = g.x + g.nx * 1.5, gy = g.y + g.ny * 1.5;
      this.z[i] = heightAt(gx, gy) + 0.03;
      const k = `${Math.floor(gx / CELL)},${Math.floor(gy / CELL)}`;
      let list = this.cells.get(k);
      if (!list) this.cells.set(k, (list = []));
      list.push(i);
    });
    const streak = new THREE.PlaneGeometry(1, STREAK_L).rotateX(-Math.PI / 2).translate(0, 0, STREAK_L / 2);
    const uv = streak.getAttribute('uv'), pos = streak.getAttribute('position');
    for (let i = 0; i < uv.count; i++) uv.setY(i, pos.getZ(i) / STREAK_L);
    this.material = new THREE.MeshBasicMaterial({
      map: streakTexture(), transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, fog: false,
    });
    this.mesh = new THREE.InstancedMesh(streak, this.material, SIGN_MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'sign-streaks';
    this.mesh.visible = false;
  }

  update(eye: THREE.Vector3): void {
    const k = WET.value * Math.min(1, NIGHT.value * 1.5);
    this.mesh.visible = k > 0.03;
    if (!this.mesh.visible) return;
    this.material.opacity = 0.5 * k;
    const ex = eye.x, ey = -eye.z, r = Math.ceil(SIGN_REACH / CELL);
    const cx = Math.floor(ex / CELL), cy = Math.floor(ey / CELL);
    let n = 0;
    for (let i = cx - r; i <= cx + r && n < SIGN_MAX; i++) {
      for (let j = cy - r; j <= cy + r && n < SIGN_MAX; j++) {
        for (const si of this.cells.get(`${i},${j}`) ?? []) {
          if (n >= SIGN_MAX) break;
          const g = this.signs[si];
          const gx = g.x + g.nx * 1.5, gy = g.y + g.ny * 1.5;
          const d = Math.hypot(gx - ex, gy - ey);
          // Only seen from the street side, within reach.
          if (d > SIGN_REACH || (ex - g.x) * g.nx + (ey - g.y) * g.ny < 0) continue;
          const fade = 1 - THREE.MathUtils.smoothstep(d, SIGN_REACH * 0.7, SIGN_REACH);
          this.q.setFromAxisAngle(this.up, Math.atan2(ex - gx, gy - ey));
          this.m.compose(this.p.set(gx, this.z[si], -gy), this.q, this.s.set(Math.min(g.w, 3) * 0.55, 1, fade));
          this.mesh.setMatrixAt(n, this.m);
          this.mesh.setColorAt(n, g.color);
          n++;
        }
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
