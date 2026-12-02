import * as THREE from 'three';
import type { WorldData } from './types';
import { sampleAt } from './terrain';
import { CITY_WALL, at, flightsOf, towerOf, towersOf, wallRuns, type Frame } from './ramparts';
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
/**
 * 盘门 (B204, landmarks.md「盘门景区」夜景): lit only by its own floodlight on the tower's back (buildings.ts「盘门」), the rest
 * dark: no band on its barbican, water gates and tower, nor on the wall within this far (m) of its pieces.
 */
const PANMEN_DARK = 30;
/**
 * (盲判第二轮后) Where a wall comes away from 盘门, its band starts at the stairs nearest 盘门 (城墙 7's 马道 by the barbican,
 * 38 m out), not wherever the 30 m ran out, and comes up to full over this far (m) from there instead of all at once.
 */
const PANMEN_FADE = 12;
const panmenPiece = (name: string) => name.startsWith('盘门');

export class NightTrim {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshBasicMaterial;

  constructor(world: WorldData) {
    const pos: number[] = [], col: number[] = [];
    /** A band from (x0, y0) to (x1, y1) on the map, its bottom at height h; how bright at each end (0–1). */
    const band = (x0: number, y0: number, x1: number, y1: number, h: number, b0 = 1, b1 = 1) => {
      pos.push(x0, h, -y0, x1, h, -y1, x1, h + BAND, -y1, x0, h, -y0, x1, h + BAND, -y1, x0, h + BAND, -y0);
      for (const b of [b0, b1, b1, b0, b1, b0]) col.push(b, b, b);
    };
    /** A band round a rectangle in a frame: half length along u, half depth across, at height h. */
    const ring = (f: Frame, hl: number, hw: number, h: number) => {
      const c = [at(f, -hl, -hw), at(f, hl, -hw), at(f, hl, hw), at(f, -hl, hw)];
      for (let i = 0; i < 4; i++) band(c[i][0], c[i][1], c[(i + 1) % 4][0], c[(i + 1) % 4][1], h);
    };
    // The walls: under the parapets on both faces, at the walkway's height.
    const p = [0, 0, 0, 0], q = [0, 0, 0, 0];
    const dark = towersOf(world).filter((t) => panmenPiece(t.name)).map((t) => t.f);
    const inDark = (x: number, y: number) => dark.some((f) => Math.hypot(x - f.ox, y - f.oy) < PANMEN_DARK);
    const flights = flightsOf(world);
    wallRuns(world).forEach(({ line, runs }, wi) => {
      for (const [r0, r1] of runs) {
        // A run's end at 盘门: dark from there to its nearest stairs' far side, then fading up.
        let s0 = r0, s1 = r1, fade0 = 0, fade1 = 0;
        for (const [end, k] of [[r0, 0], [r1, 1]] as const) {
          sampleAt(line, end, p);
          if (!inDark(p[0], p[1])) continue;
          const fl = flights.filter((f) => f.wall === wi && f.s0 >= r0 && f.s1 <= r1).sort((a, b) => Math.abs(a.s0 - end) - Math.abs(b.s0 - end))[0];
          if (!fl) continue;
          if (k) { s1 = fl.s1; fade1 = PANMEN_FADE; } else { s0 = fl.s0; fade0 = PANMEN_FADE; }
        }
        const lit = (s: number) => Math.min(fade0 ? Math.min(Math.max((s - s0) / fade0, 0), 1) : 1, fade1 ? Math.min(Math.max((s1 - s) / fade1, 0), 1) : 1);
        const n = Math.max(1, Math.ceil((s1 - s0) / STEP));
        for (let i = 0; i < n; i++) {
          const sa = s0 + ((s1 - s0) * i) / n, sb = s0 + ((s1 - s0) * (i + 1)) / n;
          sampleAt(line, sa, p);
          sampleAt(line, sb, q);
          if (!fade0 && !fade1 && inDark((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)) continue;
          for (const side of [-1, 1]) {
            const w = side * (CITY_WALL.top + OFF);
            band(p[0] - p[3] * w, p[1] + p[2] * w, q[0] - q[3] * w, q[1] + q[2] * w, CITY_WALL.height - BAND, lit(sa), lit(sb));
          }
        }
      }
    });
    // The gates: round the top of the base, and along the eaves of the tower's lower and upper storeys.
    for (const t of towersOf(world)) {
      if (panmenPiece(t.name)) continue;
      const top = t.base.H;
      ring(t.f, t.base.half + OFF, t.base.W + OFF, top - BAND);
      if (t.base.tower === false) continue;
      const T = towerOf(t.base), eave = top + T.plinth + T.low;
      ring(t.f, T.hl + 0.9, T.hw + 0.9, eave);
      ring(t.f, T.upHl + 0.8, T.upHw + 0.8, eave + T.up);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.material = new THREE.MeshBasicMaterial({ color: WARM, vertexColors: true, side: THREE.DoubleSide, fog: true });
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
