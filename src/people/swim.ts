import { WATER_LEVEL, type BankRun, type Terrain } from '../world/terrain';
import type { RiverStep } from '../world/canals';
import { WALKING, gaitPose, stepPhase, type MocapPose } from './mocap';

// Someone in the water (ISSUES P41): thrown off a bank into a canal, or blown off a bridge. They come
// up and float with the head and shoulders out, as a body does (a little lighter than the water with
// air in the lungs), and swim slowly, a stroke at a time, to the nearest way out: a flight of river
// steps (河埠头) if there is one within reach, up which they walk out; otherwise wherever the bank is
// clear behind its coping, where they haul themselves up the stone. The player swims as they steer,
// and climbs out at steps or a clear bank they swim against.

/** Where the feet are, afloat (m): head and shoulders out of the water, the rest under it. */
export const AFLOAT = WATER_LEVEL - 1.32;
/** Swimming, breaststroke at an easy pace (m/s), and the time of a stroke (s). */
export const SWIM_SPEED = 0.8;
const STROKE = 1.3;
/** Walking up a flight of steps, and hauling up a bank wall (m/s along the way). */
const CLIMB_SPEED = 0.6;
const HAUL_SPEED = 0.45;
/** River steps further than this (m) aren't swum for: the nearest clear bank instead. */
const STEPS_NEAR = 70;
/** Too high a wall to haul oneself up (m above the water). */
const HAUL_MOST = 2.1;

/** What the way out is looked for in. */
export interface WaterExits {
  terrain: Terrain;
  steps: readonly RiverStep[];
  /** Whether someone can stand at map (x, y), height z, and get there from the bank's edge: no wall nor railing in the way. */
  clear(fromX: number, fromY: number, x: number, y: number, z: number): boolean;
}

/** A way out: the point in the water to swim to, and from there the way up (map x, y, height), and whether it's a haul up a wall. */
export interface WayOut {
  water: [number, number];
  climb: [number, number, number][];
  haul: boolean;
}

/** The way up a bank at run r, at the point (px, py) on its edge, or null if it's walled or too high. */
function haulAt(w: WaterExits, r: BankRun, px: number, py: number): WayOut | null {
  const ax = px - r.nx * 0.6, ay = py - r.ny * 0.6;
  if (w.terrain.inWater(ax, ay)) return null;
  const top = w.terrain.heightAt(ax, ay, 0);
  if (top - WATER_LEVEL > HAUL_MOST || !w.clear(px - r.nx * 0.1, py - r.ny * 0.1, ax, ay, top)) return null;
  return {
    water: [px + r.nx * 0.45, py + r.ny * 0.45],
    climb: [[px + r.nx * 0.28, py + r.ny * 0.28, WATER_LEVEL - 0.55], [px - r.nx * 0.05, py - r.ny * 0.05, top - 0.35], [ax, ay, top]],
    haul: true,
  };
}

/** A flight that does lead out: its landing off open water, its top on dry land (a few squeezed in by the map don't). */
const usable = (w: WaterExits, s: RiverStep): boolean => {
  const top = s.climb[s.climb.length - 1];
  return w.terrain.inWater(s.water[0], s.water[1]) && !w.terrain.inWater(top[0], top[1]);
};

/** The nearest way out for someone in the water at map (x, y): river steps within reach, else a clear bank. */
export function wayOut(w: WaterExits, x: number, y: number): WayOut | null {
  let best: WayOut | null = null, bestD = Infinity;
  for (const s of w.steps) {
    const d = Math.hypot(s.water[0] - x, s.water[1] - y);
    if (d < bestD && d < STEPS_NEAR && usable(w, s)) { bestD = d; best = { water: s.water, climb: s.climb, haul: false }; }
  }
  if (best) return best;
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

/** A way out right where someone at (x, y) swims against the bank (the player): steps close by, or a clear bank in front. */
export function wayOutHere(w: WaterExits, x: number, y: number, dx: number, dy: number): WayOut | null {
  for (const s of w.steps) if (Math.hypot(s.water[0] - x, s.water[1] - y) < 2.4 && usable(w, s)) return { water: s.water, climb: s.climb, haul: false };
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
  private way: WayOut | null = null;
  private k = 0;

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

  /**
   * A frame: swimming for the way out, or `steer` (the player, map direction, length up to 1:
   * how hard); swimming against the bank where there's a way up, they take it.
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
      const target = Math.atan2(dx, -dy);
      let off = target - this.heading;
      off = Math.atan2(Math.sin(off), Math.cos(off));
      this.heading += Math.max(-1.6 * dt, Math.min(1.6 * dt, off));
    }
    // A stroke at a time: a surge as the arms and legs push, gliding off between.
    this.phase += dt / STROKE;
    const surge = 0.45 + 0.9 * Math.max(0, Math.sin(this.phase * Math.PI * 2)) ** 2;
    const facing = Math.max(0, Math.cos(Math.atan2(dx, -dy) - this.heading));
    const target = want * SWIM_SPEED * surge * (steer ? 1 : facing * 0.8 + 0.2);
    this.speed += (target - this.speed) * Math.min(1, dt * 2.5);
    // The player at a flight of steps (they stand in the water, so the bank isn't met first): up it.
    if (steer && want > 0.3) {
      for (const s of this.exits.steps) {
        const [lx, ly] = s.climb[0];
        if (Math.abs(lx - this.x) < 1.6 && Math.abs(ly - this.y) < 1.6 && Math.hypot(lx - this.x, ly - this.y) < 1.4 && (lx - this.x) * dx + (ly - this.y) * dy > -0.2 && usable(this.exits, s)) {
          this.startClimb({ water: s.water, climb: s.climb, haul: false });
          return;
        }
      }
    }
    const fx = Math.sin(this.heading), fy = -Math.cos(this.heading);
    const nx = this.x + fx * this.speed * dt, ny = this.y + fy * this.speed * dt;
    const t = this.exits.terrain;
    if (t.inWater(nx, ny)) { this.x = nx; this.y = ny; }
    else {
      // Against the bank: along it, if it goes that way; the player looks for a way up here.
      if (steer && want > 0.3) {
        const o = wayOutHere(this.exits, this.x, this.y, dx, dy);
        if (o) { this.startClimb(o); return; }
      }
      if (t.inWater(nx, this.y)) this.x = nx;
      else if (t.inWater(this.x, ny)) this.y = ny;
      else this.speed = 0;
    }
    // Bobbing with the strokes.
    this.z = AFLOAT + 0.05 * Math.sin(this.phase * Math.PI * 2 + 0.6);
  }

  private startClimb(o: WayOut): void {
    this.way = o;
    this.mode = 'climb';
    this.k = 0;
  }

  /** Up out of the water along the way: walking up the steps, or hauling up the wall. */
  private climb(dt: number): void {
    const way = this.way!, pts = way.climb;
    let left = (way.haul ? HAUL_SPEED : CLIMB_SPEED) * dt;
    while (left > 0 && this.k < pts.length) {
      const [px, py, pz] = pts[this.k];
      const ex = px - this.x, ey = py - this.y, ez = pz - this.z, d = Math.hypot(ex, ey, ez);
      if (Math.hypot(ex, ey) > 0.05) this.heading = Math.atan2(ex, -ey);
      if (d <= left) { this.x = px; this.y = py; this.z = pz; this.k++; left -= d; continue; }
      this.x += (ex / d) * left; this.y += (ey / d) * left; this.z += (ez / d) * left;
      left = 0;
    }
    this.speed = way.haul ? 0.3 : CLIMB_SPEED;
    if (this.k >= pts.length) this.mode = 'out';
  }

  /** Their pose: treading water and stroking (the legs by the walk, slow, under the surface), or walking up out of it. */
  pose(out: MocapPose, dt: number): void {
    const sp = this.mode === 'swim' ? 0.55 + this.speed * 0.4 : this.speed * 1.4;
    this.phase2 = stepPhase(this.phase2, sp, dt, WALKING);
    gaitPose(out, sp, this.phase2, this.time, WALKING);
  }

  private phase2 = 0;
}
