import * as THREE from 'three';
import { WATER_LEVEL, type BankRun, type Terrain } from '../world/terrain';
import type { BankLadder, RiverStep } from '../world/canals';
import { BODY, SHOULDER_Y } from './body';
import { BONE, WALKING, blendMocap, gaitPose, newMocapPose, stepPhase, type MocapPose } from './mocap';

// Someone in the water (ISSUES P41): thrown off a bank into a canal, or blown off a bridge. They come
// up and float with the head and shoulders out, as a body does (a little lighter than the water with
// air in the lungs), and swim breaststroke, head up, a stroke at a time (P42: the arms sweep out
// and in under the chin and shoot forward, the legs draw up and kick round), to the nearest way out:
// a flight of river steps (河埠头), up which they walk, or one of the steel ladders up the bank, up
// which they climb hand over hand, a rung at a time, and step off over the coping between its grab
// rails. Only where neither is anywhere near do they haul themselves up the stone. The player swims
// as they steer, and climbs out at steps or a ladder they swim to.

/** The body's lean forward from upright, swimming (rad): well over in the glide, lifting to breathe. */
const LEAN = 0.88;
/** Where the feet's origin is, afloat (m): the shoulders at the surface, the head out of it. */
export const AFLOAT = WATER_LEVEL - (BODY.hipY + SHOULDER_Y * Math.cos(LEAN)) + 0.02;
/** Swimming, breaststroke at an easy pace (m/s), and the time of a stroke (s). */
export const SWIM_SPEED = 0.8;
const STROKE = 1.3;
/** Walking up a flight of steps, climbing a ladder (up it), hauling up a bank wall (m/s along the way). */
const CLIMB_SPEED = 0.6;
const LADDER_SPEED = 0.42;
const HAUL_SPEED = 0.45;
/** A ladder's rungs (m apart): a whole cycle of hands and feet takes two. */
const RUNG = 0.3;
/** Steps or a ladder further than this (m) aren't swum for; with none within reach, the nearest clear bank. */
const EXIT_NEAR = 120;
/** The player hauls up a bank only with no steps or ladder within this (m). */
const HAUL_IF_NONE = 60;
/** Too high a wall to haul oneself up (m above the water). */
const HAUL_MOST = 2.1;

/** What the way out is looked for in. */
export interface WaterExits {
  terrain: Terrain;
  steps: readonly RiverStep[];
  ladders: readonly BankLadder[];
  /** Whether someone can stand at map (x, y), height z, and get there from the bank's edge: no wall nor railing in the way. */
  clear(fromX: number, fromY: number, x: number, y: number, z: number): boolean;
  /** A little splash at map (x, y) on the surface, `speed` m/s (the arms breaking the water as they come forward). */
  splash?(x: number, y: number, speed: number): void;
}

/**
 * A way out: the point in the water to swim to, and from there the way up (map x, y, height); how
 * (a flight of steps, a ladder, a haul up the wall), and for a ladder or a haul, how many of the
 * points are on the wall (climbed facing it, `face` the heading) before stepping off onto the bank.
 */
export interface WayOut {
  water: [number, number];
  climb: [number, number, number][];
  kind: 'steps' | 'ladder' | 'haul';
  wall?: number;
  face?: number;
}

/** The heading (as the figures have it: forward along map (sin, -cos)) that faces a bank whose normal into the water is (nx, ny). */
const facing = (nx: number, ny: number): number => Math.atan2(-nx, ny);

/** The way up a bank at run r, at the point (px, py) on its edge, or null if it's walled or too high. */
function haulAt(w: WaterExits, r: BankRun, px: number, py: number): WayOut | null {
  const ax = px - r.nx * 0.6, ay = py - r.ny * 0.6;
  if (w.terrain.inWater(ax, ay)) return null;
  const top = w.terrain.heightAt(ax, ay, 0);
  if (top - WATER_LEVEL > HAUL_MOST || !w.clear(px - r.nx * 0.1, py - r.ny * 0.1, ax, ay, top)) return null;
  return {
    water: [px + r.nx * 0.45, py + r.ny * 0.45],
    climb: [[px + r.nx * 0.4, py + r.ny * 0.4, WATER_LEVEL - 0.8], [px + r.nx * 0.4, py + r.ny * 0.4, top - 0.75], [px - r.nx * 0.05, py - r.ny * 0.05, top], [ax, ay, top]],
    kind: 'haul', wall: 2, face: facing(r.nx, r.ny),
  };
}

/** A ladder's way up: onto its foot under the water, up the rungs, over the coping between the grab rails, onto the bank. */
function ladderWay(l: BankLadder): WayOut {
  const at = (d: number, z: number): [number, number, number] => [l.x + l.nx * d, l.y + l.ny * d, z];
  return { water: l.water, climb: [at(0.27, l.foot + 0.05), at(0.27, l.top - 0.38), at(-0.15, l.top), at(-0.75, l.top)], kind: 'ladder', wall: 2, face: facing(l.nx, l.ny) };
}

/** A flight that does lead out: its landing off open water, its top on dry land (a few squeezed in by the map don't). */
const usable = (w: WaterExits, s: RiverStep): boolean => {
  const top = s.climb[s.climb.length - 1];
  return w.terrain.inWater(s.water[0], s.water[1]) && !w.terrain.inWater(top[0], top[1]);
};

/** The nearest steps or ladder to (x, y) within `within` m, as a way out. */
function nearestExit(w: WaterExits, x: number, y: number, within: number): WayOut | null {
  let best: WayOut | null = null, bestD = within;
  for (const s of w.steps) {
    const d = Math.hypot(s.water[0] - x, s.water[1] - y);
    if (d < bestD && usable(w, s)) { bestD = d; best = { water: s.water, climb: s.climb, kind: 'steps' }; }
  }
  for (const l of w.ladders) {
    const d = Math.hypot(l.water[0] - x, l.water[1] - y);
    if (d < bestD) { bestD = d; best = ladderWay(l); }
  }
  return best;
}

/** The nearest way out for someone in the water at map (x, y): river steps or a ladder within reach, else a clear bank. */
export function wayOut(w: WaterExits, x: number, y: number): WayOut | null {
  const exit = nearestExit(w, x, y, EXIT_NEAR);
  if (exit) return exit;
  // The bank: its nearest points first, the first clear one.
  const near: { r: BankRun; px: number; py: number; d: number }[] = [];
  for (const r of w.terrain.banks) {
    if (r.passable || r.underDeck) continue;
    const dx = r.bx - r.ax, dy = r.by - r.ay, l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - r.ax) * dx + (y - r.ay) * dy) / l2));
    const px = r.ax + dx * t, py = r.ay + dy * t, d = Math.hypot(px - x, py - y);
    if (d < 60) near.push({ r, px, py, d });
  }
  near.sort((a, b) => a.d - b.d);
  for (const n of near.slice(0, 40)) {
    const o = haulAt(w, n.r, n.px, n.py);
    if (o) return o;
  }
  return null;
}

/**
 * A way out right where the player at (x, y), swimming along (dx, dy), is: steps or a ladder close
 * in front; against a bank with neither anywhere near, a haul up it.
 */
export function wayOutHere(w: WaterExits, x: number, y: number, dx: number, dy: number, blocked: boolean): WayOut | null {
  for (const s of w.steps) {
    const [lx, ly] = s.climb[0];
    if (Math.abs(lx - x) < 2.4 && Math.abs(ly - y) < 2.4 && Math.hypot(lx - x, ly - y) < 1.6 && (lx - x) * dx + (ly - y) * dy > -0.2 && usable(w, s)) return { water: s.water, climb: s.climb, kind: 'steps' };
  }
  for (const l of w.ladders) {
    const ex = l.x - x, ey = l.y - y;
    if (Math.abs(ex) < 2 && Math.abs(ey) < 2 && Math.hypot(ex, ey) < 1.3 && ex * dx + ey * dy > 0) return ladderWay(l);
  }
  if (!blocked || nearestExit(w, x, y, HAUL_IF_NONE)) return null;
  let best: WayOut | null = null, bestD = 1.4;
  for (const r of w.terrain.banks) {
    if (Math.min(r.ax, r.bx) > x + 2 || Math.max(r.ax, r.bx) < x - 2 || Math.min(r.ay, r.by) > y + 2 || Math.max(r.ay, r.by) < y - 2) continue;
    if (r.passable || r.underDeck || r.nx * dx + r.ny * dy > -0.3) continue;
    const ex = r.bx - r.ax, ey = r.by - r.ay, l2 = ex * ex + ey * ey || 1;
    const t = Math.max(0, Math.min(1, ((x - r.ax) * ex + (y - r.ay) * ey) / l2));
    const px = r.ax + ex * t, py = r.ay + ey * t, d = Math.hypot(px - x, py - y);
    if (d >= bestD) continue;
    const o = haulAt(w, r, px, py);
    if (o) { best = o; bestD = d; }
  }
  return best;
}

// ---------- poses: each bone's turn in the figure's frame (y up, facing +z, its left +x), as mocap.ts has them ----------

const bx = new THREE.Vector3(), by = new THREE.Vector3(), bz = new THREE.Vector3(), basis = new THREE.Matrix4();
const ty = new THREE.Vector3(), tz = new THREE.Vector3(), d3 = new THREE.Vector3(), f3 = new THREE.Vector3();

/** A bone's turn: `up` along it towards its parent (the spine up, a limb back to its joint), its front as near `front` as it goes. */
function frameTo(q: THREE.Quaternion, up: THREE.Vector3, front: THREE.Vector3): void {
  by.copy(up).normalize();
  bz.copy(front).addScaledVector(by, -front.dot(by));
  if (bz.lengthSq() < 1e-4) bz.set(0, 0, 1).addScaledVector(by, -by.z);
  if (bz.lengthSq() < 1e-4) bz.set(0, 1, 0).addScaledVector(by, -by.y);
  bz.normalize();
  bx.crossVectors(by, bz);
  basis.makeBasis(bx, by, bz);
  q.setFromRotationMatrix(basis);
}

/** Into the trunk's frame leant forward by `a` (x left, y up the spine, z out of the chest): a direction in the figure's. */
function lean(v: [number, number, number], a: number, out: THREE.Vector3): THREE.Vector3 {
  const c = Math.cos(a), s = Math.sin(a);
  // y up the spine: (0, c, s); z the chest's front: (0, -s, c).
  return out.set(v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c).normalize();
}

/** A limb pointing along `dir` (from its joint out to its end, the trunk's frame leant by `a`), its front `front`. */
function limb(q: THREE.Quaternion, dir: [number, number, number], a: number, front: [number, number, number]): void {
  lean(dir, a, d3).negate();
  lean(front, a, f3);
  frameTo(q, d3, f3);
}

type Dir = [number, number, number];
const mix = (a: Dir, b: Dir, t: number): Dir => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const ease = (t: number) => t * t * (3 - 2 * t);

/** Keyframed directions through a stroke (u 0..1): [time, upper/thigh, fore/shin] for the left side (x flips for the right). */
type Keys = [number, Dir, Dir][];
function along(keys: Keys, u: number, s: number): [Dir, Dir] {
  let i = 0;
  while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
  const [t0, a0, b0] = keys[i], [t1, a1, b1] = keys[i + 1];
  const t = ease(Math.min(1, Math.max(0, (u - t0) / (t1 - t0 || 1))));
  const side = (v: Dir): Dir => [v[0] * s, v[1], v[2]];
  return [side(mix(a0, a1, t)), side(mix(b0, b1, t))];
}

// Breaststroke, head up: the glide with the arms out in front and the legs together; the arms sweep
// out, then in and down under the chest, the hands meet under the chin and shoot forward again; as
// they go forward the knees draw up and apart, the heels to the seat, and the legs kick round and
// back together into the glide.
const ARMS: Keys = [
  [0.0, [0.12, 0.95, 0.3], [0.08, 0.97, 0.25]],
  [0.25, [0.12, 0.95, 0.3], [0.08, 0.97, 0.25]],
  [0.4, [0.62, 0.72, 0.3], [0.68, 0.66, 0.3]],
  [0.52, [0.85, 0.25, 0.45], [-0.2, 0.15, 1]],
  [0.64, [0.42, 0.1, 0.9], [-0.55, 0.62, 0.5]],
  [0.8, [0.12, 0.95, 0.3], [0.08, 0.97, 0.25]],
  [1.0, [0.12, 0.95, 0.3], [0.08, 0.97, 0.25]],
];
const LEGS: Keys = [
  [0.0, [0.06, -1, -0.05], [0.04, -1, -0.12]],
  [0.5, [0.06, -1, -0.05], [0.04, -1, -0.12]],
  [0.68, [0.4, -0.7, 0.6], [0.45, 0.15, -0.9]],
  [0.8, [0.55, -0.8, 0.12], [0.7, -0.7, -0.1]],
  [0.93, [0.06, -1, -0.05], [0.04, -1, -0.12]],
  [1.0, [0.06, -1, -0.05], [0.04, -1, -0.12]],
];

/** Swimming at stroke `u` (0..1): the body leant well over, lifting to breathe as the arms come in. */
function swimPose(out: MocapPose, u: number): void {
  const breathe = Math.max(0, 1 - Math.abs(u - 0.55) / 0.2);
  const a = LEAN + 0.12 - 0.3 * ease(breathe);
  out.hip.set(0, 0, 0);
  frameTo(out.q[BONE.hips], lean([0, 1, 0], a, ty), lean([0, 0, 1], a, tz));
  frameTo(out.q[BONE.chest], lean([0, 1, 0], a - 0.12, ty), lean([0, 0, 1], a - 0.12, tz));
  // The head held up, looking ahead over the water.
  frameTo(out.q[BONE.head], lean([0, 1, 0], 0.3, ty), lean([0, 0, 1], 0.3, tz));
  for (const s of [1, -1]) {
    // (The arms work level, just under the surface, in front: their frame leant on till along the
    // spine is straight ahead and a little down.)
    const [up, fore] = along(ARMS, u, s), arms = Math.PI / 2 + 0.12;
    limb(out.q[s > 0 ? BONE.upperL : BONE.upperR], up, arms, [0, 0, 1]);
    limb(out.q[s > 0 ? BONE.foreL : BONE.foreR], fore, arms, [0, -1, 0]);
    out.q[s > 0 ? BONE.handL : BONE.handR].copy(out.q[s > 0 ? BONE.foreL : BONE.foreR]);
    const [thigh, shin] = along(LEGS, u, s);
    limb(out.q[s > 0 ? BONE.thighL : BONE.thighR], thigh, a, [0, 0, 1]);
    limb(out.q[s > 0 ? BONE.shinL : BONE.shinR], shin, a, [0, 0, 1]);
    out.q[s > 0 ? BONE.footL : BONE.footR].copy(out.q[s > 0 ? BONE.shinL : BONE.shinR]);
  }
}

/**
 * Climbing a ladder, facing it, `c` rungs up (two rungs a cycle): a hand reaches up to the next
 * rung as the other foot steps up, then the other pair; the body hangs a little back off it.
 */
function ladderPose(out: MocapPose, c: number): void {
  const th = Math.PI * c, sn = Math.sin(th);
  const a = 0.06;
  out.hip.set(0, 0, -0.04);
  frameTo(out.q[BONE.hips], lean([0, 1, 0], a, ty), lean([0, 0, 1], a, tz));
  frameTo(out.q[BONE.chest], lean([0, 1, 0], a + 0.04, ty), lean([0, 0, 1], a + 0.04, tz));
  // Looking up the ladder, at the next rung.
  frameTo(out.q[BONE.head], lean([0, 1, 0], -0.25, ty), lean([0, 0, 1], -0.25, tz));
  for (const s of [1, -1]) {
    const reach = 0.5 + 0.5 * sn * s, step = Math.max(0, -sn * s);
    const up = mix([0.2, -0.3, 0.93], [0.12, 0.88, 0.45], ease(reach)), fore = mix([0, 0.8, 0.6], [0.05, 0.95, 0.3], ease(reach));
    limb(out.q[s > 0 ? BONE.upperL : BONE.upperR], [up[0] * s, up[1], up[2]], a, [0, 0, 1]);
    limb(out.q[s > 0 ? BONE.foreL : BONE.foreR], [fore[0] * s, fore[1], fore[2]], a, [0, 0, -1]);
    out.q[s > 0 ? BONE.handL : BONE.handR].copy(out.q[s > 0 ? BONE.foreL : BONE.foreR]);
    const thigh = mix([0.08, -1, 0.08], [0.1, -0.35, 0.94], ease(step)), shin = mix([0.03, -1, -0.05], [0.05, -0.95, -0.3], ease(step));
    limb(out.q[s > 0 ? BONE.thighL : BONE.thighR], [thigh[0] * s, thigh[1], thigh[2]], a, [0, 0, 1]);
    limb(out.q[s > 0 ? BONE.shinL : BONE.shinR], [shin[0] * s, shin[1], shin[2]], a, [0, 0, 1]);
    out.q[s > 0 ? BONE.footL : BONE.footR].copy(out.q[s > 0 ? BONE.shinL : BONE.shinR]);
  }
}

const target = newMocapPose();

/**
 * One person in the water: where they are (map x, y; feet at height z), which way they face (as
 * the figures do: forward along map (sin, -cos)), swimming or climbing out, and the pose for it.
 */
export class Swimmer {
  z = AFLOAT;
  speed = 0;
  phase = 0;
  time = 0;
  mode: 'swim' | 'climb' | 'out' = 'swim';
  way: WayOut | null = null;
  private k = 0;
  private walk = 0;

  constructor(public x: number, public y: number, public heading: number, private readonly exits: WaterExits, own = true) {
    // Swimming for the nearest way out on their own; the player steers.
    if (own) this.way = wayOut(exits, x, y);
  }

  /** On land again. */
  get done(): boolean {
    return this.mode === 'out';
  }

  /** Whether they're still swimming for the bank (not yet climbing). */
  get swimming(): boolean {
    return this.mode === 'swim';
  }

  /** On the wall (a ladder's rungs, or hauling up the stone), facing it. */
  get onWall(): boolean {
    return this.mode === 'climb' && this.way?.wall !== undefined && this.k < this.way.wall;
  }

  /**
   * A frame: swimming for the way out, or `steer` (the player, map direction, length up to 1:
   * how hard); swimming at steps or a ladder, or against a bank with neither near, they climb out.
   */
  step(dt: number, steer?: { x: number; y: number }): void {
    this.time += dt;
    if (this.mode === 'climb') { this.climb(dt); return; }
    if (this.mode === 'out') return;
    let dx = 0, dy = 0, want = 0;
    if (steer) {
      const l = Math.hypot(steer.x, steer.y);
      if (l > 0.05) { dx = steer.x / l; dy = steer.y / l; want = Math.min(1, l); }
    } else if (this.way) {
      const ex = this.way.water[0] - this.x, ey = this.way.water[1] - this.y, d = Math.hypot(ex, ey);
      if (d < 0.35) { this.startClimb(this.way); return; }
      dx = ex / d; dy = ey / d; want = Math.min(1, d / 0.8 + 0.3);
    }
    // Turning in the water: slowly.
    if (want > 0) {
      const aim = Math.atan2(dx, -dy);
      let off = aim - this.heading;
      off = Math.atan2(Math.sin(off), Math.cos(off));
      this.heading += Math.max(-1.6 * dt, Math.min(1.6 * dt, off));
    }
    // A stroke at a time: the surge comes with the kick and the arms' pull, then a glide.
    const was = this.phase % 1;
    this.phase += dt / STROKE;
    const u = this.phase % 1;
    // The hands shooting forward break the surface in front of the face.
    if (was < 0.66 && u >= 0.66 && want > 0) this.exits.splash?.(this.x + Math.sin(this.heading) * 0.45, this.y - Math.cos(this.heading) * 0.45, 1.2);
    const surge = 0.35 + 1.1 * Math.max(Math.max(0, 1 - Math.abs(u - 0.85) / 0.12), 0.6 * Math.max(0, 1 - Math.abs(u - 0.45) / 0.12)) + 0.35 * Math.max(0, 1 - u / 0.3);
    const ahead = Math.max(0, Math.cos(Math.atan2(dx, -dy) - this.heading));
    const speed = want * SWIM_SPEED * surge * (steer ? 1 : ahead * 0.8 + 0.2);
    this.speed += (speed - this.speed) * Math.min(1, dt * 4);
    // The player at steps or a ladder: up it.
    if (steer && want > 0.3) {
      const o = wayOutHere(this.exits, this.x, this.y, dx, dy, false);
      if (o) { this.startClimb(o); return; }
    }
    const fx = Math.sin(this.heading), fy = -Math.cos(this.heading);
    const nx = this.x + fx * this.speed * dt, ny = this.y + fy * this.speed * dt;
    const t = this.exits.terrain;
    if (t.inWater(nx, ny)) { this.x = nx; this.y = ny; }
    else {
      // Against the bank: along it, if it goes that way; the player hauls up here if there's no other way out near.
      if (steer && want > 0.3) {
        const o = wayOutHere(this.exits, this.x, this.y, dx, dy, true);
        if (o) { this.startClimb(o); return; }
      }
      if (t.inWater(nx, this.y)) this.x = nx;
      else if (t.inWater(this.x, ny)) this.y = ny;
      else this.speed = 0;
    }
    // Up a little as they lift to breathe, down into the glide.
    this.z = AFLOAT + 0.07 * Math.max(0, 1 - Math.abs(u - 0.55) / 0.25) - 0.02;
  }

  private startClimb(o: WayOut): void {
    this.way = o;
    this.mode = 'climb';
    this.k = 0;
  }

  /** Up out of the water along the way: walking up the steps, climbing the ladder (or the wall) facing it, stepping off onto the bank. */
  private climb(dt: number): void {
    const way = this.way!, pts = way.climb;
    const wall = this.onWall;
    // Up a ladder by pulls, a rung at a time.
    const f = (((this.z / RUNG) % 1) + 1) % 1, pull = wall ? 0.35 + 1.3 * Math.sin(Math.PI * f) ** 2 : 1;
    let left = (wall ? (way.kind === 'haul' ? HAUL_SPEED : LADDER_SPEED) * pull : CLIMB_SPEED) * dt;
    while (left > 0 && this.k < pts.length) {
      const [px, py, pz] = pts[this.k];
      const ex = px - this.x, ey = py - this.y, ez = pz - this.z, d = Math.hypot(ex, ey, ez);
      if (this.onWall && way.face !== undefined) this.heading = way.face;
      else if (Math.hypot(ex, ey) > 0.05) this.heading = Math.atan2(ex, -ey);
      if (d <= left) { this.x = px; this.y = py; this.z = pz; this.k++; left -= d; continue; }
      this.x += (ex / d) * left; this.y += (ey / d) * left; this.z += (ez / d) * left;
      left = 0;
    }
    this.speed = wall ? 0 : CLIMB_SPEED;
    if (this.k >= pts.length) this.mode = 'out';
  }

  /** Their pose: the breaststroke, climbing hand over hand, or walking up and off; eased from one into the next. */
  pose(out: MocapPose, dt: number): void {
    if (this.mode === 'swim') swimPose(target, this.phase % 1);
    else if (this.onWall) ladderPose(target, this.z / RUNG);
    else {
      this.walk = stepPhase(this.walk, this.speed * 1.4, dt, WALKING);
      gaitPose(target, this.speed * 1.4, this.walk, this.time, WALKING);
    }
    blendMocap(out, target, Math.min(1, dt * 12));
  }
}
