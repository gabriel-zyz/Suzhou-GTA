import * as THREE from 'three';
import { TREE_STRIDE, TreeKind, type WorldData } from './types';
import type { Terrain } from './terrain';
import type { PropInstance, Props } from './props';
import { MAX_HIDDEN, type Amenities, type Breakable } from './amenities';
import { LEVEL_GAP, addKick, type Kick } from '../vehicles/fleet';
import type { VehicleType } from '../vehicles/models';
import { CL, isCanglangLamp } from './canglang';

// The trunks and posts along the streets as round solid things (ISSUES V14): the trees' trunks, the
// street and lantern lamps, the signal poles, and the street furniture that can be knocked down
// (bins, hydrants, sign posts, the small lamps). People walk round them, vehicles stop against them.
// The big trees and the signal poles don't give; the rest snap off when hit hard enough (a car at a
// crawl just stops against a lamp post; at speed it goes over and the car loses a few m/s), and fall
// as a rod pivoting on its foot, or, short and light, tumble away; where one lies across a road the
// traffic steers round it. Far from the player they stand up again.
//
// Kept small: a few numbers per post in typed arrays and an 8 m grid of them. Knocked over, a
// lamp's or tree's instance is moved (props.ts); a fixture is hidden where it stood (amenities.ts)
// and built again on its own to fall.

const CELL = 8;
const cellKey = (cx: number, cy: number) => (cx + 4096) * 8192 + cy + 4096;

const Kind = { Trunk: 0, Sapling: 1, Lamp: 2, Lantern: 3, Pole: 4, Fixture: 5, Pot: 6 } as const;
type Kind = (typeof Kind)[keyof typeof Kind];
const SOLID = 1e9;
/** The strength of a post that never gives. */
export const SOLID_POST = SOLID;
const GRAVITY = 9.81;
/** Knocked-down posts stand up again once the player is this far off (m). */
const RESTORE = 260;
/** At most this many lie knocked down at once: the furthest stands up again first. */
const MAX_DOWN = 48;

/** Trunk radius at full size (m) of each tree kind; none: nothing to hit (bamboo, shrubs). */
const TRUNK: Partial<Record<TreeKind, number>> = {
  [TreeKind.Camphor]: 0.24, [TreeKind.Plane]: 0.27, [TreeKind.Willow]: 0.2, [TreeKind.Osmanthus]: 0.22, [TreeKind.Pine]: 0.2,
  [TreeKind.Maple]: 0.11, [TreeKind.Ginkgo]: 0.2, [TreeKind.Pot]: 0.32, [TreeKind.PlaneStreet]: 0.27, [TreeKind.CamphorStreet]: 0.24,
  [TreeKind.Planter]: 0.55, [TreeKind.GinkgoGold]: 0.2, [TreeKind.GinkgoGoldStreet]: 0.2, [TreeKind.CrapeMyrtle]: 0.12, [TreeKind.Palm]: 0.13, [TreeKind.Metasequoia]: 0.2, [TreeKind.GardenPine]: 0.2,
};
/** A trunk thinner than this (m) snaps: a young tree, a maple, an osmanthus's stems. */
const SAPLING = 0.13;

/** What a post is when it falls: height (m), mass (a car = 1) and how it goes over. */
interface Falling {
  /** Item, and its moving foot (map x, y; height z) and speed. */
  it: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Tall ones go over on their foot: the way (map unit vector), how far over (rad) and how fast. */
  topple: boolean;
  dx: number;
  dy: number;
  angle: number;
  rate: number;
  /** Short ones tumble: their turn, and how fast they turn (scene axis × rad/s). */
  q: THREE.Quaternion;
  w: THREE.Vector3;
  /** Seconds it has lain still. */
  rest: number;
  /** How it is drawn: a lamp's or tree's instance (and where it stood), or a fixture built on its own and its hidden slot. */
  inst: PropInstance | null;
  m0: THREE.Matrix4;
  piece: THREE.Object3D | null;
  slot: number;
  /** Where it lies, as obstacles the traffic steers round. */
  blocks: number[] | null;
  /** Held up by a vehicle's roof or bonnet under it. */
  leaning: boolean;
}

/** What breaking a post gives: a callback for leaves off a tree, sparks, a burst hydrant (main.ts). */
export type BreakListener = (kind: 'tree' | 'lamp' | 'hydrant' | 'fixture', x: number, y: number, z: number, vx: number, vy: number) => void;

/**
 * What a post going over can come down on (main.ts sets it, ISSUES V17): the top of any vehicle's
 * body over a map point on the level of z (-Infinity: none), crushing it there coming down at dv
 * m/s; and the people at a point it passes through (height z, within r), knocked over going at
 * (vx, vy, vz) map m/s: whether anyone was.
 */
export interface Underneath {
  top(x: number, y: number, z: number): number;
  crush(x: number, y: number, z: number, dv: number): void;
  people(x: number, y: number, z: number, r: number, vx: number, vy: number, vz: number): boolean;
}

/** Traffic as the posts see it: what lies across a road is in its way. */
export interface Obstructed {
  addObstacles(circles: number[]): void;
  removeObstacles(circles: number[]): void;
}

export class StreetPosts {
  /** The fixtures knocked down, falling and lying (their pieces). */
  readonly group = new THREE.Group();
  // Per post: kind, its start in its data, foot (map x, y, ground z), how hard a hit snaps it, height, mass, down or not.
  private readonly kind: Uint8Array;
  private readonly ref: Int32Array;
  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly z: Float32Array;
  private readonly strength: Float32Array;
  private readonly height: Float32Array;
  private readonly mass: Float32Array;
  private readonly down: Uint8Array;
  // Per circle: centre, radius and its post.
  private readonly cx: Float32Array;
  private readonly cy: Float32Array;
  private readonly cr: Float32Array;
  private readonly item: Int32Array;
  private readonly grid = new Map<number, Int32Array>();
  /** A circle spanning cells is listed in each: the lookup it was last met in, so each is met once a lookup. */
  private readonly seen: Uint32Array;
  private lookup = 0;
  private readonly fallen: Falling[] = [];
  private readonly slots: (Falling | null)[] = Array.from({ length: MAX_HIDDEN }, () => null);
  private readonly fixtures = new Map<number, Breakable>();
  private readonly m = new THREE.Matrix4();
  private readonly r = new THREE.Matrix4();
  private readonly t = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();
  /** Called as each post snaps (main.ts). */
  onBreak: BreakListener | null = null;
  /** A street lamp or lantern lamp knocked down (its light out) or stood up again (world/lampPools.ts). */
  onLamp: ((kind: 'lamp' | 'lantern', start: number, down: boolean) => void) | null = null;
  /** The traffic, steering round what lies across its roads (main.ts sets it). */
  traffic: Obstructed | null = null;
  /** The vehicles and people a post can come down on (main.ts sets it). */
  under: Underneath | null = null;

  /**
   * `keep`: trees and lamps are left where they stand by props (in a canal, on a bridge: not);
   * `lanterns` as props has them; `poles`: the signal poles ([x, y] each).
   */
  constructor(
    world: WorldData,
    private readonly terrain: Terrain,
    private readonly props: Props,
    private readonly amenities: Amenities,
    { keep, keepLamp, lanterns, poles }: { keep: (x: number, y: number) => boolean; keepLamp: (x: number, y: number) => boolean; lanterns: number[]; poles: number[] },
  ) {
    this.group.name = 'knocked-posts';
    const items: number[][] = [];
    const circles: number[] = [];
    const add = (kind: Kind, ref: number, x: number, y: number, strength: number, height: number, mass: number, cs: number[]) => {
      const it = items.length;
      items.push([kind, ref, x, y, terrain.heightAt(x, y), strength, height, mass]);
      for (let k = 0; k + 2 < cs.length; k += 3) circles.push(cs[k], cs[k + 1], cs[k + 2], it);
    };
    const trees = world.trees ?? [];
    for (let i = 0; i + TREE_STRIDE - 1 < trees.length; i += TREE_STRIDE) {
      const [x, y, s, k] = [trees[i], trees[i + 1], trees[i + 2], trees[i + 3] as TreeKind];
      const r0 = TRUNK[k];
      if (!r0 || !keep(x, y)) continue;
      const r = r0 * s;
      if (k === TreeKind.Pot) add(Kind.Pot, i, x, y, 0.35, 1.1, 0.03, [x, y, r]);
      else if (k === TreeKind.Planter) add(Kind.Trunk, i, x, y, SOLID, 0.82, 1, [x, y, r]);
      // An osmanthus is a clump of thin stems: it gives like a young tree.
      else if (r < SAPLING || k === TreeKind.Osmanthus) add(Kind.Sapling, i, x, y, 2.4 * s * s, 3 * s, 0.08 * s * s, [x, y, k === TreeKind.Osmanthus ? 0.25 * s : r]);
      else add(Kind.Trunk, i, x, y, SOLID, 3, 1, [x, y, r]);
    }
    const lamps = world.lamps ?? [];
    // (沧浪亭街's garden lamps stand lower, canglang.ts CL.lamp: they fall from their own height, B247 第三批.)
    for (let i = 0; i + 2 < lamps.length; i += 3) if (keepLamp(lamps[i], lamps[i + 1])) add(Kind.Lamp, i, lamps[i], lamps[i + 1], 4, isCanglangLamp(world, lamps[i], lamps[i + 1]) ? CL.lamp.post : 7, 0.12, [lamps[i], lamps[i + 1], 0.12]);
    for (let i = 0; i + 2 < lanterns.length; i += 3) add(Kind.Lantern, i, lanterns[i], lanterns[i + 1], 4.5, 5.7, 0.14, [lanterns[i], lanterns[i + 1], 0.17]);
    for (let i = 0; i + 1 < poles.length; i += 2) add(Kind.Pole, i, poles[i], poles[i + 1], SOLID, 6.4, 1, [poles[i], poles[i + 1], 0.14]);
    for (const b of amenities.breakables) {
      this.fixtures.set(items.length, b);
      add(Kind.Fixture, b.start, b.x, b.y, b.strength, b.top, Math.min(0.08, 0.02 + b.top * 0.012), b.circles);
    }
    const n = items.length, nc = circles.length / 4;
    this.kind = new Uint8Array(n);
    this.ref = new Int32Array(n);
    this.x = new Float32Array(n);
    this.y = new Float32Array(n);
    this.z = new Float32Array(n);
    this.strength = new Float32Array(n);
    this.height = new Float32Array(n);
    this.mass = new Float32Array(n);
    this.down = new Uint8Array(n);
    items.forEach(([k, ref, x, y, z, st, h, m], i) => {
      this.kind[i] = k;
      this.ref[i] = ref;
      this.x[i] = x;
      this.y[i] = y;
      this.z[i] = z;
      this.strength[i] = st;
      this.height[i] = h;
      this.mass[i] = m;
    });
    this.cx = new Float32Array(nc);
    this.cy = new Float32Array(nc);
    this.cr = new Float32Array(nc);
    this.item = new Int32Array(nc);
    this.seen = new Uint32Array(nc);
    const cells = new Map<number, number[]>();
    for (let c = 0; c < nc; c++) {
      const [x, y, r, it] = circles.slice(c * 4, c * 4 + 4);
      this.cx[c] = x;
      this.cy[c] = y;
      this.cr[c] = r;
      this.item[c] = it;
      // In every cell its circle reaches into, so a lookup needs only the cells round the asker.
      for (let gx = Math.floor((x - r) / CELL); gx <= Math.floor((x + r) / CELL); gx++) {
        for (let gy = Math.floor((y - r) / CELL); gy <= Math.floor((y + r) / CELL); gy++) {
          const key = cellKey(gx, gy);
          let list = cells.get(key);
          if (!list) cells.set(key, (list = []));
          list.push(c);
        }
      }
    }
    for (const [key, list] of cells) this.grid.set(key, Int32Array.from(list));
    console.info(`[posts] ${n} posts (${nc} circles) in ${this.grid.size} cells`);
  }

  get count(): number {
    return this.kind.length;
  }

  /** Calls fn for each standing post's circle near a map point (within r of it). */
  private forEachNear(x: number, y: number, r: number, fn: (c: number) => void): void {
    const stamp = ++this.lookup;
    for (let gx = Math.floor((x - r) / CELL); gx <= Math.floor((x + r) / CELL); gx++) {
      for (let gy = Math.floor((y - r) / CELL); gy <= Math.floor((y + r) / CELL); gy++) {
        const list = this.grid.get(cellKey(gx, gy));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const c = list[k];
          if (this.seen[c] === stamp || this.down[this.item[c]]) continue;
          this.seen[c] = stamp;
          fn(c);
        }
      }
    }
  }

  /** Whether a post stands in the way of something whose feet (or wheels) are at height z: not over it, nor on another level. */
  private within(it: number, z: number): boolean {
    return z < this.z[it] + this.height[it] - 0.2 && z > this.z[it] - LEVEL_GAP;
  }

  /** Pushes a circle (map space) with its feet at z out of every standing post. Mutates pos. */
  resolveCircle(pos: { x: number; y: number }, radius: number, z: number): void {
    // Asked for by everyone walking about, every frame: no callbacks, and each circle is listed in
    // every cell it reaches into, so only the cells this one reaches into need looking in.
    const gx0 = Math.floor((pos.x - radius) / CELL), gx1 = Math.floor((pos.x + radius) / CELL);
    const gy0 = Math.floor((pos.y - radius) / CELL), gy1 = Math.floor((pos.y + radius) / CELL);
    const one = gx0 === gx1 && gy0 === gy1, stamp = one ? 0 : ++this.lookup;
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        const list = this.grid.get(cellKey(gx, gy));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const c = list[k], it = this.item[c];
          if (this.down[it]) continue;
          if (!one) {
            if (this.seen[c] === stamp) continue;
            this.seen[c] = stamp;
          }
          const dx = pos.x - this.cx[c], dy = pos.y - this.cy[c], rr = radius + this.cr[c];
          if (dx * dx + dy * dy >= rr * rr || !this.within(it, z)) continue;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < 1e-6) { pos.x += rr; continue; }
          pos.x += (dx / d) * (rr - d);
          pos.y += (dy / d) * (rr - d);
        }
      }
    }
  }

  /** The highest top of the standing posts within `radius` of map point `pos` in the way of feet at z (to climb over: ISSUES P43); -Infinity if none. */
  topAt(pos: { x: number; y: number }, radius: number, z: number): number {
    let top = -Infinity;
    this.forEachNear(pos.x, pos.y, radius, (c) => {
      const it = this.item[c];
      if (this.within(it, z) && Math.hypot(pos.x - this.cx[c], pos.y - this.cy[c]) < radius + this.cr[c]) top = Math.max(top, this.z[it] + this.height[it]);
    });
    return top;
  }

  /**
   * Each standing post's circle within r of map point (x, y) that stands in the way of something at
   * height z: fn(post, centre x, y, radius, the impulse that snaps it (SOLID: never)).
   */
  near(x: number, y: number, r: number, z: number, fn: (it: number, cx: number, cy: number, cr: number, strength: number) => void): void {
    this.forEachNear(x, y, r, (c) => {
      const it = this.item[c];
      if (this.within(it, z)) fn(it, this.cx[c], this.cy[c], this.cr[c], this.strength[it]);
    });
  }

  /** Snaps post `it` off, sent the way (vx, vy) (map m/s) the thing that hit it was going, a little faster. */
  snap(it: number, vx: number, vy: number): void {
    const sp = Math.hypot(vx, vy) || 1, go = Math.min(sp * 1.15, (this.strength[it] * 1.6) / this.mass[it] + sp * 0.5);
    this.fell(it, (vx / sp) * go, (vy / sp) * go);
  }

  /** How many standing posts other than `except` stand within r of a point (the checks pick lone ones). */
  others(x: number, y: number, r: number, except: number): number {
    let n = 0;
    this.forEachNear(x, y, r, (c) => {
      if (this.item[c] !== except && Math.hypot(this.cx[c] - x, this.cy[c] - y) < r + this.cr[c]) n++;
    });
    return n;
  }

  /**
   * A body of `type` and `mass` (its circle at `pos`, moving at (vx, vy)) hitting the posts: any
   * that it would take more than its strength to stop snaps and goes over, the striker losing that
   * much (into `kick`). Those it can't snap are left standing: resolveCircle stops it against them
   * as against a wall.
   */
  strike(pos: { x: number; y: number }, radius: number, z: number, vx: number, vy: number, _type: VehicleType, mass: number, kick: Kick): void {
    this.forEachNear(pos.x, pos.y, radius + 0.05, (c) => {
      const it = this.item[c];
      if (this.strength[it] >= SOLID || this.down[it] || !this.within(it, z)) return;
      const dx = pos.x - this.cx[c], dy = pos.y - this.cy[c], d = Math.hypot(dx, dy);
      if (d >= radius + this.cr[c] + 0.02 || d < 1e-6) return;
      const nx = dx / d, ny = dy / d, vn = vx * nx + vy * ny;
      if (vn >= 0) return;
      // What it would take to stop the striker against it (its bounce included).
      const j = -1.15 * vn * mass;
      if (j <= this.strength[it]) return;
      const jb = this.strength[it];
      addKick(kick, nx * jb, ny * jb, this.cx[c] + nx * this.cr[c], this.cy[c] + ny * this.cr[c]);
      vx += (nx * jb) / mass;
      vy += (ny * jb) / mass;
      // Off it goes the way the striker comes at it, a little faster (light, it bounces off), but
      // no faster than the knock can send something of its weight.
      const sp = Math.hypot(vx, vy) || 1, go = Math.min(sp * 1.15, (jb * 1.6) / this.mass[it] + sp * 0.5);
      this.fell(it, (vx / sp) * go, (vy / sp) * go);
    });
  }

  /** Knocks post `it` over, sent off at (vx, vy) map m/s. */
  private fell(it: number, vx: number, vy: number): void {
    if (this.down[it]) return;
    // Make room: the furthest one lying stands up again.
    if (this.fallen.length >= MAX_DOWN) {
      let far = 0;
      for (let i = 1; i < this.fallen.length; i++) if (Math.hypot(this.fallen[i].x - this.x[it], this.fallen[i].y - this.y[it]) > Math.hypot(this.fallen[far].x - this.x[it], this.fallen[far].y - this.y[it])) far = i;
      this.restore(this.fallen[far]);
    }
    const kind = this.kind[it] as Kind, x = this.x[it], y = this.y[it], z = this.z[it], h = this.height[it];
    const sp = Math.hypot(vx, vy) || 1;
    const topple = kind !== Kind.Pot && h > 1.4;
    // A little off the straight line, and up for the light ones.
    const turn = (Math.random() - 0.5) * 0.5, dx = Math.cos(turn) * (vx / sp) - Math.sin(turn) * (vy / sp), dy = Math.sin(turn) * (vx / sp) + Math.cos(turn) * (vy / sp);
    const f: Falling = {
      it, x, y, z,
      vx: topple ? vx * 0.35 : vx, vy: topple ? vy * 0.35 : vy, vz: topple ? 0 : 1 + sp * 0.25,
      topple, dx, dy, angle: 0,
      // Kicked out at the foot, the top comes over quicker the faster it was hit.
      rate: Math.min(4, (sp * 0.9) / Math.max(1, h * 0.5)),
      q: new THREE.Quaternion(),
      w: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(3 + sp * 0.6),
      rest: 0, inst: null, m0: new THREE.Matrix4(), piece: null, slot: -1, blocks: null, leaning: false,
    };
    if (kind === Kind.Fixture) {
      const b = this.fixtures.get(it)!;
      let slot = this.slots.indexOf(null);
      if (slot < 0) {
        // Every slot taken: the furthest fixture lying down stands up again.
        let far: Falling | null = null;
        for (const o of this.slots) if (o && (!far || Math.hypot(o.x - x, o.y - y) > Math.hypot(far.x - x, far.y - y))) far = o;
        this.restore(far!);
        slot = this.slots.indexOf(null);
      }
      f.slot = slot;
      this.slots[slot] = f;
      this.amenities.hide(slot, b.x, b.y, b.reach, b.z + b.top + 0.5);
      f.piece = this.amenities.debris(b);
      f.piece.matrixAutoUpdate = false;
      this.group.add(f.piece);
    } else {
      f.inst = this.props.instance(kind === Kind.Lamp ? 'lamp' : kind === Kind.Lantern ? 'lantern' : 'tree', this.ref[it]);
      f.inst?.mesh.getMatrixAt(f.inst.index, f.m0);
      if (kind === Kind.Lamp || kind === Kind.Lantern) this.onLamp?.(kind === Kind.Lamp ? 'lamp' : 'lantern', this.ref[it], true);
    }
    this.down[it] = 1;
    this.fallen.push(f);
    this.place(f);
    const what = kind === Kind.Sapling || kind === Kind.Pot ? 'tree' : kind === Kind.Lamp || kind === Kind.Lantern ? 'lamp' : this.fixtures.get(it) && this.isHydrant(it) ? 'hydrant' : 'fixture';
    this.onBreak?.(what, x, y, z, vx, vy);
  }

  private isHydrant(it: number): boolean {
    // Hydrants are the only fixtures as strong as 2 and under a metre tall.
    return this.strength[it] >= 2 && this.height[it] < 1;
  }

  /** Stands a knocked-down post up again where it was. */
  private restore(f: Falling): void {
    const i = this.fallen.indexOf(f);
    if (i >= 0) this.fallen.splice(i, 1);
    this.down[f.it] = 0;
    const k = this.kind[f.it];
    if (k === Kind.Lamp || k === Kind.Lantern) this.onLamp?.(k === Kind.Lamp ? 'lamp' : 'lantern', this.ref[f.it], false);
    if (f.inst) {
      if (this.kind[f.it] === Kind.Sapling || this.kind[f.it] === Kind.Pot) this.props.moveTree(this.ref[f.it], null);
      else {
        f.inst.mesh.setMatrixAt(f.inst.index, f.m0);
        f.inst.mesh.instanceMatrix.needsUpdate = true;
      }
    }
    if (f.piece) {
      this.group.remove(f.piece);
      f.piece.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    }
    if (f.slot >= 0) {
      this.amenities.hide(f.slot, 0, 0, 0, 0);
      this.slots[f.slot] = null;
    }
    if (f.blocks) this.traffic?.removeObstacles(f.blocks);
  }

  /** Draws a knocked-down post where it has got to. */
  private place(f: Falling): void {
    const { x0, y0, z0 } = { x0: this.x[f.it], y0: this.y[f.it], z0: this.z[f.it] };
    const turn = f.topple ? this.q.setFromAxisAngle(this.axis.set(-f.dy, 0, -f.dx), f.angle) : f.q;
    // About its foot: from where it stood to where the foot is now, turned.
    this.r.makeRotationFromQuaternion(turn);
    this.m.makeTranslation(f.x, f.z, -f.y).multiply(this.r);
    if (f.piece) {
      f.piece.matrix.copy(this.m);
      f.piece.matrixWorldNeedsUpdate = true;
      return;
    }
    if (!f.inst) return;
    this.m.multiply(this.t.makeTranslation(-x0, -z0, y0)).multiply(f.m0);
    if (this.kind[f.it] === Kind.Sapling || this.kind[f.it] === Kind.Pot) this.props.moveTree(this.ref[f.it], this.m);
    else {
      f.inst.mesh.setMatrixAt(f.inst.index, this.m);
      f.inst.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Moves what is falling or tumbling on, and stands up what lies far from the player at (px, py). */
  update(dt: number, px: number, py: number): void {
    for (let i = this.fallen.length - 1; i >= 0; i--) {
      const f = this.fallen[i];
      if (f.rest > 1) {
        if (Math.hypot(f.x - px, f.y - py) > RESTORE) this.restore(f);
        continue;
      }
      const h = this.height[f.it];
      // The foot slides on, scraping to a stop.
      const sp = Math.hypot(f.vx, f.vy);
      const ground = this.terrain.heightAt(f.x, f.y, f.z);
      const onGround = f.z <= ground + 0.02;
      if (sp > 0) {
        const k = onGround ? Math.max(0, sp - 6 * dt) / sp : 1;
        f.vx *= k;
        f.vy *= k;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
      }
      let moving = sp > 0.05;
      if (f.topple) {
        // A rod going over on its foot: gravity pulls it over faster the further over it is, until it lies.
        const most = Math.PI / 2 - 0.03;
        f.rate += ((3 * GRAVITY) / (2 * h)) * Math.sin(Math.max(f.angle, 0.05)) * dt;
        f.angle += f.rate * dt;
        if (f.angle >= most) {
          f.angle = most;
          f.rate = f.rate > 0.6 ? -f.rate * 0.2 : 0;
        }
        f.z = ground;
        if (this.under && h > 1.4) this.comeDown(f, h);
        moving ||= Math.abs(f.rate) > 0.02 || f.angle < most - 0.01 || f.leaning;
      } else {
        // Thrown: flies, bounces, tumbles, ends lying on its side.
        f.vz -= GRAVITY * dt;
        f.z += f.vz * dt;
        if (f.z <= ground) {
          f.z = ground;
          f.vz = f.vz < -2 ? -f.vz * 0.3 : 0;
          f.w.multiplyScalar(Math.max(0, 1 - dt * 4));
        }
        const w = f.w.length();
        if (w > 0.05) f.q.premultiply(this.q.setFromAxisAngle(this.axis.copy(f.w).divideScalar(w), w * dt));
        else {
          // On its side, the way it was going.
          this.q.setFromAxisAngle(this.axis.set(-f.dy, 0, -f.dx), Math.PI / 2 - 0.1);
          f.q.slerp(this.q, Math.min(1, dt * 4));
        }
        moving ||= f.z > ground + 0.01 || w > 0.05;
      }
      f.rest = moving ? 0 : f.rest + dt * 2;
      this.place(f);
      // Lying across a road: the traffic steers round it.
      if (f.rest > 1 && f.topple && h > 2 && this.traffic && !f.blocks) {
        f.blocks = [];
        for (let s = 0.5; s < h * 0.95; s += 1.2) f.blocks.push(f.x + f.dx * s, f.y + f.dy * s, 0.4);
        this.traffic.addObstacles(f.blocks);
      }
    }
  }

  /**
   * A tall post going over (ISSUES V17): on a vehicle under it, it comes down on the roof or bonnet
   * and rests there at the angle it meets it (denting it, the harder the faster it fell), and goes
   * on over once the vehicle moves out from under it; anyone it falls through is knocked over.
   */
  private comeDown(f: Falling, h: number): void {
    const under = this.under!;
    const sinA = Math.sin(f.angle), cosA = Math.cos(f.angle);
    // Where along it a vehicle holds it up, and how far over that lets it go.
    let most = Math.PI / 2, at = 0;
    for (let k = 0; k < 6; k++) {
      const s = h * (0.35 + k * 0.13);
      const x = f.x + f.dx * s * sinA, y = f.y + f.dy * s * sinA;
      const t = under.top(x, y, f.z);
      if (t < f.z + 0.3 || t > f.z + s - 0.05) continue;
      const a = Math.acos(Math.min(1, (t + 0.05 - f.z) / s));
      if (a < most) { most = a; at = s; }
    }
    if (f.angle >= most) {
      if (f.rate > 0.4) {
        // Down on it: the faster at that point, the harder.
        under.crush(f.x + f.dx * at * Math.sin(most), f.y + f.dy * at * Math.sin(most), f.z, Math.min(14, f.rate * at * 1.2));
        f.rate = f.rate > 1.5 ? -f.rate * 0.12 : 0;
      } else f.rate = Math.min(f.rate, 0);
      f.angle = most;
      f.leaning = true;
    } else f.leaning = false;
    // Through anyone in the way as it comes over.
    if (f.rate > 1 && f.angle < Math.PI / 2 - 0.1) {
      for (let k = 0; k < 4; k++) {
        const s = h * (0.3 + k * 0.2), x = f.x + f.dx * s * sinA, y = f.y + f.dy * s * sinA, z = f.z + s * cosA;
        const tip = f.rate * s;
        if (under.people(x, y, z, 0.35, f.dx * tip * cosA * 0.7, f.dy * tip * cosA * 0.7, -tip * sinA * 0.5)) f.rate *= 0.85;
      }
    }
  }

  /**
   * A car going up at map point (x, y), height z (ISSUES V16): what can be knocked down within
   * `radius` m goes over, away from it, the nearer the more surely (`power` 1: a car's blast).
   */
  blast(x: number, y: number, z: number, radius: number, power: number): void {
    const hit: number[] = [];
    this.forEachNear(x, y, radius, (c) => {
      const it = this.item[c];
      if (hit.includes(it) || this.strength[it] >= SOLID || this.down[it] || Math.abs(this.z[it] - z) > LEVEL_GAP) return;
      hit.push(it);
    });
    for (const it of hit) {
      const dx = this.x[it] - x, dy = this.y[it] - y, d = Math.hypot(dx, dy), f = 1 - d / radius;
      if (f <= 0 || power * 9 * f < this.strength[it]) continue;
      const go = Math.min(12, power * 10 * f), ux = dx / (d || 1), uy = dy / (d || 1);
      this.fell(it, ux * go, uy * go);
    }
  }

  /** Stands everything knocked down up again (a teleport, the checks). */
  standUp(): void {
    for (const f of [...this.fallen]) this.restore(f);
  }

  /** Every post standing or not: for the checks (dev/checks.ts). */
  standing(it: number): boolean {
    return !this.down[it];
  }

  /** The nearest standing post of the kinds asked within r of a point: its index, foot and radius. */
  nearest(x: number, y: number, r: number, kinds: ('trunk' | 'lamp' | 'fixture' | 'sapling')[]): { it: number; x: number; y: number; r: number } | null {
    const want = new Set<Kind>(kinds.map((k) => ({ trunk: Kind.Trunk, lamp: Kind.Lamp, fixture: Kind.Fixture, sapling: Kind.Sapling })[k]));
    let best: { it: number; x: number; y: number; r: number } | null = null, bestD = r;
    this.forEachNear(x, y, r, (c) => {
      const it = this.item[c];
      if (!want.has(this.kind[it] as Kind)) return;
      const d = Math.hypot(this.cx[c] - x, this.cy[c] - y);
      if (d < bestD) { bestD = d; best = { it, x: this.cx[c], y: this.cy[c], r: this.cr[c] }; }
    });
    return best;
  }
}
