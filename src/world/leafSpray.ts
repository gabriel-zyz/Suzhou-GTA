import * as THREE from 'three';

// Leaves and twigs thrown up when a vehicle ploughs through a hedge, and fallen
// ginkgo leaves swept up off the ground by a passing vehicle (leafLitter.ts): a
// small pool of points that fly, tumble down and settle for a moment before fading.

const POOL = 360;
const GRAVITY = 9;
const LIFE = 1.6;
const GREENS = ['#2f4a1f', '#3f6427', '#4f7a30', '#5d8a3a', '#6b4a2e'].map((c) => new THREE.Color(c));
const REDS = ['#5e3634', '#7a3f3a', '#8f4a3e', '#4f6a2c'].map((c) => new THREE.Color(c));
const GOLDS = ['#d6a424', '#e3b52e', '#ecc23a', '#f2cf4c', '#b07c22'].map((c) => new THREE.Color(c));
const PALETTES = { green: GREENS, red: REDS, gold: GOLDS };
/** What the leaves come off: a hedge's shrubs (green or red-leaved), or fallen ginkgo leaves on the ground. */
export type LeafSource = keyof typeof PALETTES;

export class LeafSpray {
  readonly points: THREE.Points;
  private readonly pos = new Float32Array(POOL * 3);
  private readonly col = new Float32Array(POOL * 3);
  private readonly vel = new Float32Array(POOL * 3);
  private readonly age = new Float32Array(POOL).fill(LIFE);
  private next = 0;
  private live = 0;
  private carry = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    this.pos.fill(-1000);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.09, vertexColors: true, sizeAttenuation: true }));
    this.points.frustumCulled = false;
    this.points.name = 'leaf spray';
  }

  /**
   * A vehicle at (x, y), ground height z, moving at (vx, vy) through shrubs or over fallen leaves
   * for dt seconds: leaves in proportion to its speed. Leaves lying on the ground are only lifted
   * by the air the vehicle drags along, so they rise lower and fewer of them, the faster the more.
   */
  emit(x: number, y: number, z: number, vx: number, vy: number, dt: number, source: LeafSource = 'green'): void {
    const sp = Math.hypot(vx, vy);
    const ground = source === 'gold';
    this.carry += sp * dt * (ground ? 3 + sp * 0.25 : 9);
    const palette = PALETTES[source];
    for (; this.carry >= 1; this.carry--) {
      const i = this.next;
      this.next = (this.next + 1) % POOL;
      const k = i * 3;
      const side = Math.random() < 0.5 ? -1 : 1, spread = 0.6 + Math.random() * 1.6;
      // Scene space: x east, y up, z south.
      const ux = sp > 0 ? vx / sp : 0, uy = sp > 0 ? vy / sp : 0;
      // Off the ground: from behind the wheels, in the wake.
      const back = ground ? -1 - Math.random() * 1.5 : 0;
      this.pos[k] = x + ux * back + (Math.random() - 0.5) * 1.6;
      this.pos[k + 1] = ground ? z + 0.05 + Math.random() * 0.15 : z + 0.5 + Math.random() * 0.4;
      this.pos[k + 2] = -(y + uy * back + (Math.random() - 0.5) * 1.6);
      this.vel[k] = vx * (ground ? 0.25 : 0.35) + -uy * side * spread + (Math.random() - 0.5);
      this.vel[k + 1] = ground ? 0.6 + Math.random() * (0.6 + sp * 0.12) : 1.5 + Math.random() * (1.5 + sp * 0.15);
      this.vel[k + 2] = -(vy * (ground ? 0.25 : 0.35) + ux * side * spread + (Math.random() - 0.5));
      const c = palette[Math.floor(Math.random() * palette.length)];
      this.col[k] = c.r;
      this.col[k + 1] = c.g;
      this.col[k + 2] = c.b;
      if (this.age[i] >= LIFE) this.live++;
      this.age[i] = 0;
    }
    (this.points.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  /** Moves the leaves; `ground` gives the height to settle on. */
  update(dt: number, ground: (x: number, y: number) => number): void {
    if (!this.live) return;
    for (let i = 0; i < POOL; i++) {
      if (this.age[i] >= LIFE) continue;
      const k = i * 3;
      this.age[i] += dt;
      if (this.age[i] >= LIFE) {
        this.pos[k + 1] = -1000;
        this.live--;
        continue;
      }
      // Air drag slows them fast; they flutter down rather than drop.
      const drag = Math.exp(-dt * 3);
      this.vel[k] *= drag;
      this.vel[k + 2] *= drag;
      this.vel[k + 1] = Math.max(this.vel[k + 1] - GRAVITY * dt, -1.6);
      const floor = ground(this.pos[k], -this.pos[k + 2]) + 0.03;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      if (this.pos[k + 1] <= floor) {
        this.pos[k + 1] = floor;
        this.vel[k] = this.vel[k + 1] = this.vel[k + 2] = 0;
      }
    }
    (this.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}
