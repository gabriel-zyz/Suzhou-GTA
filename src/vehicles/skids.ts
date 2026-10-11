import * as THREE from 'three';
import { NIGHT } from '../world/night';

// Skid marks (ISSUES V21): where the player's tyres scrub the road (sliding sideways, locked up
// under the handbrake, braking hard, pulling away flat out) a dark streak is laid down behind each
// wheel, darker the harder they scrub; the marks fade over a minute, the oldest going first when
// there are too many. One mesh of quads in a ring, drawn just over the road.

/** Quads kept at once, and how long one lasts (s). */
const MAX = 900;
const LIFE = 60;
/** A new piece of mark every this far (m), this wide (m). */
const STEP = 0.22;
const WIDTH = 0.19;

export class Skids {
  readonly mesh: THREE.Mesh;
  private readonly pos: Float32Array;
  private readonly alpha: Float32Array;
  private readonly born = new Float32Array(MAX);
  private readonly dark = new Float32Array(MAX);
  private next = 0;
  private time = 0;
  private moved = false;
  private fade = 0;
  /** Where each wheel's mark last ended (map x, y, height; NaN: not marking). */
  private readonly last = new Map<number, [number, number, number]>();

  constructor() {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX * 4 * 3);
    this.alpha = new Float32Array(MAX * 4);
    const index = new Uint32Array(MAX * 6);
    for (let i = 0; i < MAX; i++) index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const material = new THREE.MeshBasicMaterial({ color: '#0d0c0b', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uNight = NIGHT;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float aAlpha;\nvarying float vAlpha;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlpha = aAlpha;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vAlpha;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vAlpha;');
    };
    material.customProgramCacheKey = () => 'skids';
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'skids';
  }

  /**
   * Wheel `key` at map point (x, y), the road at height h, scrubbing `amount` (0..1) this frame: a
   * piece of mark from where it last was, once it has gone far enough. Not scrubbing ends the mark.
   */
  wheel(key: number, x: number, y: number, h: number, amount: number): void {
    const prev = this.last.get(key);
    if (amount < 0.15) {
      this.last.delete(key);
      return;
    }
    if (!prev) {
      this.last.set(key, [x, y, h]);
      return;
    }
    const dx = x - prev[0], dy = y - prev[1], d = Math.hypot(dx, dy);
    if (d < STEP) return;
    if (d > 3 || Math.abs(h - prev[2]) > 0.3) {
      // Jumped (a teleport, off a kerb): start again.
      this.last.set(key, [x, y, h]);
      return;
    }
    const nx = (-dy / d) * WIDTH * 0.5, ny = (dx / d) * WIDTH * 0.5;
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    // Scene space: x east, y up, z south; just over the road.
    const put = (k: number, px: number, py: number, ph: number) => this.pos.set([px, ph + 0.012, -py], (i * 4 + k) * 3);
    put(0, prev[0] + nx, prev[1] + ny, prev[2]);
    put(1, x + nx, y + ny, h);
    put(2, x - nx, y - ny, h);
    put(3, prev[0] - nx, prev[1] - ny, prev[2]);
    this.moved = true;
    this.born[i] = this.time;
    this.dark[i] = 0.25 + 0.5 * amount;
    this.alpha.fill(this.dark[i], i * 4, i * 4 + 4);
    this.mesh.geometry.getAttribute('aAlpha').needsUpdate = true;
    this.last.set(key, [x, y, h]);
  }

  /** Fades the marks on by dt s. */
  update(dt: number): void {
    this.time += dt;
    // The fading a few times a second is plenty; the new pieces when there are some.
    this.fade -= dt;
    const g = this.mesh.geometry;
    if (this.moved) { g.getAttribute('position').needsUpdate = true; this.moved = false; }
    if (this.fade > 0) return;
    this.fade = 0.2;
    for (let i = 0; i < MAX; i++) {
      const age = this.time - this.born[i];
      const a = this.dark[i] > 0 && age < LIFE ? this.dark[i] * (1 - THREE.MathUtils.smoothstep(age, LIFE * 0.5, LIFE)) : 0;
      this.alpha[i * 4] = this.alpha[i * 4 + 1] = this.alpha[i * 4 + 2] = this.alpha[i * 4 + 3] = a;
    }
    g.getAttribute('aAlpha').needsUpdate = true;
  }

  /** Clears them all (a teleport). */
  reset(): void {
    this.dark.fill(0);
    this.last.clear();
  }
}
