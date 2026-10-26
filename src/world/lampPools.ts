import * as THREE from 'three';
import { LAMPS } from './night';

// The street lamps' light on the ground after dark (art-style「昼夜」: 路灯照亮脚下一圈), painted the way
// the headlamps' pools are (vehicles/headlights.ts): a flat quad under each lamp head near the camera,
// a soft round pool added onto what's under it. No real lights; a knocked-down lamp has none.

/** How many pools at most, and how far from the camera they are drawn (fading out before). */
const MAX = 320;
const REACH = 170;
/** Grid cell for finding the lamps near the camera (m). */
const CELL = 50;

/** A pool's brightness from its middle out: full under the lamp, half by 40% out, gone at the edge. */
function poolTexture(): THREE.DataTexture {
  const N = 64, data = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const r = Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2;
      const v = Math.round(255 * Math.max(0, 1 - THREE.MathUtils.smoothstep(r, 0, 1)) ** 1.6);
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

export interface LampHead {
  /** Where on the map the light falls (under the head), the ground's height there, the pool's radius (m). */
  x: number; y: number; z: number; r: number;
  /** Which prop it is ('lamp' or 'lantern', its start in its list), for knocking it out. */
  key: string;
}

export class LampPools {
  readonly mesh: THREE.InstancedMesh;
  private readonly cells = new Map<string, LampHead[]>();
  private readonly out = new Set<string>();
  private readonly m = new THREE.Matrix4();
  private readonly material: THREE.MeshBasicMaterial;

  constructor(heads: LampHead[]) {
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
    if (!this.mesh.visible) return;
    // Brighter than the headlamps' (the lamps are high and bright), fading in as they warm up.
    this.material.opacity = 0.34 * on;
    const ex = eye.x, ey = -eye.z, r = Math.ceil(REACH / CELL);
    const cx = Math.floor(ex / CELL), cy = Math.floor(ey / CELL);
    let n = 0;
    for (let i = cx - r; i <= cx + r && n < MAX; i++) {
      for (let j = cy - r; j <= cy + r && n < MAX; j++) {
        const list = this.cells.get(`${i},${j}`);
        if (!list) continue;
        for (const h of list) {
          if (n >= MAX) break;
          const d = Math.hypot(h.x - ex, h.y - ey);
          if (d > REACH || this.out.has(h.key)) continue;
          // Shrunk to nothing towards the edge of the reach, rather than popping out.
          const s = h.r * (1 - THREE.MathUtils.smoothstep(d, REACH * 0.75, REACH));
          if (s < 0.05) continue;
          this.m.makeScale(s, 1, s).setPosition(h.x, h.z, -h.y);
          this.mesh.setMatrixAt(n++, this.m);
        }
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
