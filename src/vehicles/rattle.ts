import * as THREE from 'three';
import type { Ride } from './cycles';
import type { WheelSpot } from './models';
import { Paving } from '../world/surfaceLevels';

// A bike or scooter shaken by the road (ISSUES V41). No road is flat: setts, pavers and slabs each sit a little
// high or low with their joints sunk between, and even asphalt has its patches. Under each wheel the road's height
// goes by as it rolls: bumps from a metre and a half long down to the size of the stones, the longer the higher (as
// a road's unevenness goes); slabs a knock at every joint; old pavers sunk in patches. Each wheel rides that on its
// tyre (and an e-bike's springs) as a damped spring, and the frame between them bobs and pitches with them, the back
// wheel meeting each bump a wheelbase after the front; the bumps' sideways kicks at the front tyre rock it a little
// over, the rider holding it up. The faster it goes, the more of the bumps come at the springs' own beat, so the
// harder it shakes; standing still, it rests on the stones it stands on. A bicycle (no springs but its tyres)
// shakes more than an e-bike, a kick scooter's small solid wheels most. Rider, wheels and all go with the frame.
//
// A load on the rack (外卖箱, 尾箱, a carton; loads.ts) is held by its foot: it rocks on its straps or plate, a damped spring about its foot,
// left behind as the rack moves under it (speeding up tips it back, braking forward; the frame's shaking and the
// rider's swerving rock it fore and aft and side to side), and the air going by leans it back and buffets it, more
// the faster it goes.

interface Surface {
  /** The bumps' height (m) at a wavelength of 1 m; the shorter ones lower, by the square root of their length. */
  a: number;
  /** The shortest bumps (m): the size of the stones and the spacing of their joints. */
  min: number;
  /** Laid in slabs this long (m), each sitting up to `step` (m) high or low, a sunk joint between. */
  slab?: number;
  step?: number;
  /** Sunk patches this deep (m) here and there (old pavers). */
  dip?: number;
}

/** Each paving (Paving) as a profile. */
const SURFACES: Surface[] = [];
// Asphalt: worn and patched, a whisper.
SURFACES[Paving.Asphalt] = { a: 0.0012, min: 0.4 };
// Grey concrete pavers about 20 x 10 cm (a brick lane, R61): a joint every brick, each a little proud or sunk.
SURFACES[Paving.Pavers] = { a: 0.005, min: 0.1 };
// Old pavers worn round, wide joints, sunk in patches (敬文里, 河沿街).
SURFACES[Paving.OldPavers] = { a: 0.0065, min: 0.1, dip: 0.012 };
// Small granite setts, 10 cm, domed and uneven (老巷 悬桥巷, 落瓜桥下塘): the roughest.
SURFACES[Paving.Setts] = { a: 0.008, min: 0.1 };
// Granite slabs across the street (平江路), a stone bridge's: smooth to ride, a knock at every joint.
SURFACES[Paving.Slabs] = { a: 0.0025, min: 0.3, slab: 0.85, step: 0.006 };
// A pedestrian street's big polished tiles (观前街): barely.
SURFACES[Paving.Tiles] = { a: 0.0012, min: 0.6, slab: 0.6, step: 0.0012 };
// A pavement's tiles (人行道): small and a few rocking.
SURFACES[Paving.Sidewalk] = { a: 0.0035, min: 0.2, slab: 0.3, step: 0.002 };

/** The longest bumps (m). */
const LONGEST = 1.6;
/** A tyre's footprint (m): a joint's step is rolled over in this much, not jumped. */
const TYRE = 0.05;
/** How far onto a new paving (m) before its bumps are all there (it starts at a kerb or a joint, not all at once). */
const BLEND = 0.4;

/**
 * Each way of riding on its tyres: how fast the frame bobs on them (Hz), how soon that dies away (damping ratio),
 * and how much of a bump comes through (small wheels drop into the joints; an e-bike's springs take some).
 */
const RIDES: Record<Ride, { hz: number; damping: number; gain: number }> = {
  sit: { hz: 6.5, damping: 0.4, gain: 1 },
  pedal: { hz: 9, damping: 0.2, gain: 1 },
  kick: { hz: 13, damping: 0.15, gain: 1.6 },
  board: { hz: 8, damping: 0.25, gain: 1.2 },
};
/** The sideways kick at the front tyre, as a share of the bumps, over the height it rocks the rider about (m). */
const SIDE = 0.6;
const HIP = 0.9;
/** The rider holding it upright against the kicks: how fast it rocks back (Hz), and how damped. */
const ROLL_HZ = 3;
const ROLL_DAMPING = 0.5;

/**
 * A load on the rack (loads.ts LOAD_FEEL): how fast it rocks on its straps or its plate (Hz) and how soon that dies
 * away (damping ratio); its rocking length (m: its moment of inertia about its foot over its weight's height there,
 * 0.35 for a 46 x 40 x 44 cm delivery box, its weight 20 cm up); and how far it can go before the straps or the plate
 * pull it up (rad). The rack's height throws its foot about as the frame rocks.
 */
export interface LoadFeel {
  hz: number;
  damping: number;
  arm: number;
  max: number;
}
/** The air going by: how hard it pushes a load back for each (m/s)² (rad/s²), and how much it gusts (share). */
const DRAG = 0.036;
const GUST = 0.35;

/** A two-wheeler's shaking. */
export interface Rattle {
  /** How far it has rolled (m): the road's bumps go by under it. */
  odo: number;
  /** The front and back wheels' heights over where they'd rest (m), and how fast they rise (m/s). */
  front: number;
  frontV: number;
  back: number;
  backV: number;
  /** Rocked over by the kicks at the front tyre (rad, as its lean), and how fast. */
  roll: number;
  rollV: number;
  /** The road under the front and back wheels and the sideways kick, last step (m, m, rad). */
  uf: number;
  ub: number;
  ul: number;
  /** The paving under it, the one before, and how far onto this one it has rolled (0..1). */
  paving: Paving;
  was: Paving;
  onto: number;
  /** Where it last asked what's under it. */
  ax: number;
  ay: number;
  /** Its lean last frame (rad). */
  lean: number;
  /** The box rocking on its straps (base-moved coordinates, see rattleStep; rad and rad/s), fore and aft and sideways. */
  boxP: number;
  boxPV: number;
  boxR: number;
  boxRV: number;
  /** The box's tip on the rack (rad): forward +, and sideways as the lean. */
  tipP: number;
  tipR: number;
  /** Seconds gone, for the gusts, and its own bumps' and gusts' offset. */
  time: number;
  seed: number;
  fresh: boolean;
}

export const newRattle = (seed: number): Rattle => ({
  odo: 0, front: 0, frontV: 0, back: 0, backV: 0, roll: 0, rollV: 0, uf: 0, ub: 0, ul: 0,
  paving: Paving.Asphalt, was: Paving.Asphalt, onto: 1, ax: Infinity, ay: Infinity, lean: 0,
  boxP: 0, boxPV: 0, boxR: 0, boxRV: 0, tipP: 0, tipR: 0, time: 0, seed: (seed * 7919) % 100003, fresh: true,
});

/** An integer to -1..1. */
function hash(i: number): number {
  let h = Math.imul(i | 0, 0x27d4eb2d) ^ 0x165667b1;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h & 0xffff) / 32767.5 - 1;
}

/** Smooth noise along a line, a fresh value every 1. */
function noise(x: number): number {
  const i = Math.floor(x), f = x - i, a = hash(i);
  return a + (hash(i + 1) - a) * f * f * (3 - 2 * f);
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** The height of surface f (m) `s` m along wheel track `track` (each track its own stones). */
function road(f: Surface, s: number, track: number): number {
  const o = track * 7001;
  let h = 0;
  for (let l = LONGEST, k = 0; l > f.min * 0.7; l *= 0.5, k++) h += f.a * Math.sqrt(l) * noise(s / l + o + k * 131);
  if (f.slab && f.step) {
    // Onto the next slab over a tyre's length; the joint between sunk.
    const u = s / f.slab, i = Math.floor(u), into = (u - i) * f.slab, t = smooth(into / TYRE);
    h += f.step * (hash(i + o) * t + hash(i - 1 + o) * (1 - t));
    const gap = Math.min(into, f.slab - into);
    if (gap < TYRE) h -= f.step * 0.6 * (1 - gap / TYRE);
  }
  if (f.dip) {
    const d = noise(s / 1.3 + o + 977);
    if (d > 0.3) h -= f.dip * ((d - 0.3) / 0.7) ** 2;
  }
  return h;
}

/** What is under it (`ask`), asked again once it has gone on `every` m. */
export function feel(r: Rattle, x: number, y: number, ask: (x: number, y: number) => Paving, every = 1): Paving {
  if (Math.abs(x - r.ax) + Math.abs(y - r.ay) > every) {
    r.ax = x;
    r.ay = y;
    const p = ask(x, y);
    if (p !== r.paving) {
      r.was = r.paving;
      r.paving = p;
      r.onto = 0;
    }
  }
  return r.paving;
}

/**
 * Moves a two-wheeler's shaking on by `dt` s: going at `speed` (m/s, forward +), speeding up at `accel` (m/s²),
 * leant over `lean` (rad, as drawn), on paving `feel` last found, ridden as `ride` on its `wheels` (cycles.ts),
 * with `load` on its rack (null: nothing), its foot `rack` m up.
 */
export function rattleStep(r: Rattle, dt: number, speed: number, accel: number, lean: number, ride: Ride, wheels: WheelSpot[], load: LoadFeel | null, rack = 0.9): void {
  if (dt <= 0) return;
  dt = Math.min(dt, 0.1);
  const k = RIDES[ride], w = Math.PI * 2 * k.hz, wr = Math.PI * 2 * ROLL_HZ;
  // How much a turn of the frame turns the load against it: its own inertia, and its foot thrown about by the rack.
  const wb = Math.PI * 2 * (load?.hz ?? 1), THROW = load ? 1 + rack / load.arm : 0, arm = load?.arm ?? 1, give = load?.damping ?? 0, max = load?.max ?? 0.1;
  const taut = (a: number) => max * Math.tanh(a / max);
  const f = wheels[0], b = wheels[wheels.length - 1], base = f.z - b.z;
  // Side by side (a balance scooter): each wheel on its own stones.
  const twin = Math.abs(base) < 0.1;
  const now = SURFACES[r.paving], was = SURFACES[r.was];
  const at = (s: number, track: number) => {
    const h = road(now, s, track);
    return (r.onto >= 1 ? h : road(was, s, track) * (1 - r.onto) + h * r.onto) * k.gain;
  };
  const under = () => {
    r.uf = at(r.odo, r.seed);
    r.ub = twin ? at(r.odo, r.seed + 1) : at(r.odo - base, r.seed);
    r.ul = (at(r.odo, r.seed + 2) * SIDE) / HIP;
  };
  const lean0 = r.fresh ? lean : r.lean;
  if (r.fresh) {
    // Set down on the stones it stands on, the box upright.
    under();
    r.front = r.uf;
    r.back = r.ub;
    r.roll = r.ul;
    r.boxP = twin ? 0 : (THROW * (r.ub - r.uf)) / base;
    r.boxR = THROW * (lean + r.roll);
    r.fresh = false;
  }
  // In steps short enough to follow the shortest bumps going by (and the springs).
  const shortest = Math.min(now.min, was.min);
  const n = Math.min(24, Math.max(1, Math.ceil(dt * 240), Math.ceil((Math.abs(speed) * dt * 3) / shortest)));
  const h = dt / n, leanRate = (lean - lean0) / dt;
  for (let i = 0; i < n; i++) {
    r.odo += speed * h;
    r.onto = Math.min(1, r.onto + (Math.abs(speed) * h) / BLEND);
    r.time += h;
    const uf = r.uf, ub = r.ub, ul = r.ul;
    under();
    const vf = (r.uf - uf) / h, vb = (r.ub - ub) / h, vl = (r.ul - ul) / h;
    // Each wheel on its tyre, a spring and damper pushed by the road under it; the kicks rocking it over.
    r.frontV += (w * w * (r.uf - r.front) + 2 * k.damping * w * (vf - r.frontV)) * h;
    r.front += r.frontV * h;
    r.backV += (w * w * (r.ub - r.back) + 2 * k.damping * w * (vb - r.backV)) * h;
    r.back += r.backV * h;
    r.rollV += (wr * wr * (r.ul - r.roll) + 2 * ROLL_DAMPING * wr * (vl - r.rollV)) * h;
    r.roll += r.rollV * h;
    if (!load || twin) continue;
    // The box against the rack, tip = q - THROW · (the frame's turn): q is pulled toward the frame's turn
    // times THROW, so the frame's rocking and swerving rock the box on its straps, and a steady lean doesn't.
    // Speeding up leaves it behind (tips it back), the air pushes it back and gusts at it.
    const pitch = (r.back - r.front) / base, pitchV = (r.backV - r.frontV) / base;
    const roll = lean0 + ((lean - lean0) * (i + 1)) / n + r.roll, rollV = leanRate + r.rollV;
    const air = DRAG * speed * Math.abs(speed);
    const back = air * (1 + GUST * noise(r.time * 2.3 + r.seed)), side = air * GUST * 0.7 * noise(r.time * 1.7 + r.seed + 50);
    r.boxPV += (wb * wb * (THROW * pitch - r.boxP) + 2 * give * wb * (THROW * pitchV - r.boxPV) - accel / arm - back) * h;
    r.boxP += r.boxPV * h;
    r.boxRV += (wb * wb * (THROW * roll - r.boxR) + 2 * give * wb * (THROW * rollV - r.boxRV) + side) * h;
    r.boxR += r.boxRV * h;
    r.tipP = taut(r.boxP - THROW * pitch);
    r.tipR = taut(r.boxR - THROW * roll);
  }
  r.lean = lean;
  // (Never to run away: a frame thrown out of all reason starts again at rest.)
  if (!Number.isFinite(r.front + r.back + r.roll + r.boxP + r.boxR) || Math.abs(r.front) + Math.abs(r.back) > 0.2) Object.assign(r, newRattle(r.seed), { odo: r.odo, paving: r.paving, was: r.paving });
}

const euler = new THREE.Euler(0, 0, 0, 'YXZ');

/** Turn `out` (a rotation) about `pivot` and lift it by `lift`: p + lift - R p. */
function about(out: THREE.Matrix4, x: number, y: number, z: number, lift: number): THREE.Matrix4 {
  const e = out.elements;
  return out.setPosition(x - (e[0] * x + e[4] * y + e[8] * z), y + lift - (e[1] * x + e[5] * y + e[9] * z), z - (e[2] * x + e[6] * y + e[10] * z));
}

/**
 * The frame shaken on its tyres, in the vehicle's frame (on the ground, nose along +z): lifted, pitched about the
 * middle between the wheels, rocked over where they touch the road (side by side: rocked across between them).
 */
export function rattleMatrix(out: THREE.Matrix4, r: Rattle, wheels: WheelSpot[]): THREE.Matrix4 {
  const f = wheels[0], b = wheels[wheels.length - 1], base = f.z - b.z;
  const lift = (r.front + r.back) / 2;
  if (Math.abs(base) < 0.1) {
    out.makeRotationFromEuler(euler.set(0, 0, (r.front - r.back) / (f.x - b.x || 1)));
    return about(out, (f.x + b.x) / 2, 0, 0, lift);
  }
  out.makeRotationFromEuler(euler.set((r.back - r.front) / base, 0, r.roll));
  return about(out, 0, 0, (f.z + b.z) / 2, lift);
}

/**
 * A load on its foot (loads.ts) placed on the rack at `foot` ([y, z], CycleKind.rack) and rocked there on its straps,
 * in the bike's frame; `r` null: standing still on it.
 */
export function boxMatrix(out: THREE.Matrix4, r: Rattle | null | undefined, foot: readonly [number, number]): THREE.Matrix4 {
  out.makeRotationFromEuler(euler.set(r?.tipP ?? 0, 0, r?.tipR ?? 0));
  return out.setPosition(0, foot[0], foot[1]);
}
