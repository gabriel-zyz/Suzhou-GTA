import * as THREE from 'three';
import type { WorldData } from './types';
import { sampleAt } from './terrain';
import { CITY_WALL, TOWER, at, towersOf, wallRuns, type Frame } from './ramparts';
import { LAMPS } from './night';

// The warm light strips that outline the old town's walls and gate towers after dark (the user, 11-21: 「苏州古城晚上
// 绿化带里或者古建筑上都会有灯光带」; ISSUES B179): a thin lit band along the top of each wall on both faces, round the
// top of each gate's base, and along the eaves of the tower's two storeys. Bands of flat colour added onto the
// picture, on with the street lamps; they light nothing round them.

/** A band's height (m), how far it stands off the masonry, and its colour at full strength. */
const BAND = 0.16, OFF = 0.06;
const WARM = new THREE.Color('#ffcf8f');
/** Along a wall, a band's pieces are this long at most (m), following its bends. */
const STEP = 4;

export class NightTrim {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshBasicMaterial;

  constructor(world: WorldData) {
    const pos: number[] = [];
    /** A band from (x0, y0) to (x1, y1) on the map, its bottom at height h. */
    const band = (x0: number, y0: number, x1: number, y1: number, h: number) => {
      pos.push(x0, h, -y0, x1, h, -y1, x1, h + BAND, -y1, x0, h, -y0, x1, h + BAND, -y1, x0, h + BAND, -y0);
    };
    /** A band round a rectangle in a frame: half length along u, half depth across, at height h. */
    const ring = (f: Frame, hl: number, hw: number, h: number) => {
      const c = [at(f, -hl, -hw), at(f, hl, -hw), at(f, hl, hw), at(f, -hl, hw)];
      for (let i = 0; i < 4; i++) band(c[i][0], c[i][1], c[(i + 1) % 4][0], c[(i + 1) % 4][1], h);
    };
    // The walls: under the parapets on both faces, at the walkway's height.
    const p = [0, 0, 0, 0], q = [0, 0, 0, 0];
    for (const { line, runs } of wallRuns(world)) {
      for (const [s0, s1] of runs) {
        const n = Math.max(1, Math.ceil((s1 - s0) / STEP));
        for (let i = 0; i < n; i++) {
          sampleAt(line, s0 + ((s1 - s0) * i) / n, p);
          sampleAt(line, s0 + ((s1 - s0) * (i + 1)) / n, q);
          for (const side of [-1, 1]) {
            const w = side * (CITY_WALL.top + OFF);
            band(p[0] - p[3] * w, p[1] + p[2] * w, q[0] - q[3] * w, q[1] + q[2] * w, CITY_WALL.height - BAND);
          }
        }
      }
    }
    // The gates: round the top of the base, and along the eaves of the tower's lower and upper storeys.
    for (const t of towersOf(world)) {
      const top = t.base.H;
      ring(t.f, t.base.half + OFF, t.base.W + OFF, top - BAND);
      if (t.base.tower === false) continue;
      const eave = top + TOWER.plinth + TOWER.low;
      ring(t.f, TOWER.hl + 0.9, TOWER.hw + 0.9, eave);
      ring(t.f, TOWER.upHl + 0.8, TOWER.upHw + 0.8, eave + TOWER.up);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.material = new THREE.MeshBasicMaterial({ color: WARM, side: THREE.DoubleSide, fog: true });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'night-trim';
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
  }

  /** How many bands there are (two triangles each), for the checks. */
  get bands(): number {
    return this.mesh.geometry.getAttribute('position').count / 6;
  }

  /** On with the street lamps (night.ts LAMPS), brightening as they do. */
  update(): void {
    const on = LAMPS.value;
    this.mesh.visible = on > 0.01;
    if (this.mesh.visible) this.material.color.copy(WARM).multiplyScalar(1.5 * on);
  }
}
