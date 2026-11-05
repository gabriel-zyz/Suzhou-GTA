import * as THREE from 'three';
import { BODY, SHOULDER_Y } from './body';
import { BONE, MOCAP_BONES, mocapClip, newMocapPose, type MocapPose } from './mocap';
import { DRIVING, DRIVING_CAB, EBIKE_SEAT, mocapOf, newReach, pedalPose, ridePose, turn, type Footing, type Pose } from './figures';
import { BIKE, STAND, lieLift } from '../vehicles/models';
import { CARS, carLayout, carShape } from '../vehicles/cars';
import { BUS, BUS_DRIVER } from '../vehicles/bus';

// Getting into and out of a vehicle that stands still, and pulling someone out of theirs (ISSUES
// P29), as people really do it: walk up to the driver's door, pull the handle and swing the door
// open stepping back out of its way, step the near leg in, duck under the roof and sit, bring the
// other leg in, pull the door shut; on a bike or a scooter take hold of the bars, step the right leg
// through the frame (or over the footboard) and sit, the left foot still down. Out again the other
// way round. A driver at a stop is pulled out by the collar and thrown down; a rider is pulled off
// sideways.
//
// A move is a handful of moments written down by hand (Frame: where the hips are, how the trunk
// and head turn, where each hand and foot goes, what the hands hold, the door's angle, the lean of
// a bike), in the vehicle's level frame (x to its left, y up, z forward; the figure's own units:
// m at scale 1). In between, every number runs along a monotone cubic through them (Track), so the
// body moves on smoothly from one to the next and nothing overshoots: a foot keyed in the same place
// twice stays put. A foot that moves from one place on the ground to another lifts as it goes. The
// figure is drawn by FigureBatch, the hands and feet put where they're wanted by its reach (P29).

type V = [number, number, number];

const NB = MOCAP_BONES.length;
/** Channels of a packed moment: hips, joints, the head's nod, four limbs, the door, the lean. */
const C_HIP = 0, C_Q = 3, C_NOD = C_Q + NB * 4, C_LIMB = C_NOD + 1, LIMB_N = 8, C_DOOR = C_LIMB + 4 * LIMB_N, C_TIP = C_DOOR + 1, CH = C_TIP + 1;
const LIMBS = ['handL', 'handR', 'footL', 'footR'] as const;
/** Within a limb's channels: where it reaches (3), which way the elbow or knee points (3), how far (1), how much it holds on to what the move says (1). */
const L_AT = 0, L_POLE = 3, L_W = 6, L_GRIP = 7;

const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
const va = new THREE.Vector3(), vb = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

/** (x, y, z) turned about y by `yaw` (to the left: +z goes to +x). */
const rotY = (v: V, yaw: number): V => [v[0] * Math.cos(yaw) + v[2] * Math.sin(yaw), v[1], -v[0] * Math.sin(yaw) + v[2] * Math.cos(yaw)];

/** One moment of a move as written: the body in the vehicle's frame (figure units), and what goes with it. */
class Frame {
  readonly mp = newMocapPose();
  readonly reach = newReach();
  nod = 0;
  /** How much each hand holds on to what the move has it hold at this moment (a door handle, someone's collar). */
  readonly grip: [number, number] = [0, 0];
  door = 0;
  /** The vehicle's lean (rad, its roll: negative over to its left). */
  tip = 0;

  constructor(readonly t: number) {}

  pack(): Float32Array {
    const f = new Float32Array(CH);
    f[C_HIP] = this.mp.hip.x;
    f[C_HIP + 1] = this.mp.hip.y;
    f[C_HIP + 2] = this.mp.hip.z;
    for (let b = 0; b < NB; b++) this.mp.q[b].toArray(f, C_Q + b * 4);
    f[C_NOD] = this.nod;
    LIMBS.forEach((k, i) => {
      const l = this.reach[k], o = C_LIMB + i * LIMB_N;
      l.at.toArray(f, o + L_AT);
      l.pole.toArray(f, o + L_POLE);
      f[o + L_W] = l.w;
      f[o + L_GRIP] = i < 2 ? this.grip[i] : 0;
    });
    f[C_DOOR] = this.door;
    f[C_TIP] = this.tip;
    return f;
  }
}

/**
 * Moments in time and a monotone cubic through each of their numbers (Fritsch and Butland's
 * slopes): smooth, stopping only where a number turns back or holds, never overshooting.
 */
export class Track {
  readonly duration: number;
  private readonly times: number[];
  private readonly keys: Float32Array[];
  private readonly slopes: Float32Array[];

  constructor(frames: Frame[]) {
    frames = [...frames].sort((a, b) => a.t - b.t);
    this.times = frames.map((f) => f.t);
    this.duration = this.times[this.times.length - 1];
    const keys = (this.keys = frames.map((f) => f.pack()));
    const n = keys.length;
    // A limb not placed at a moment takes its place from the nearest moment that does place it, so
    // reaching out or letting go doesn't drag the target about on the way.
    for (let k = 0; k < 4; k++) {
      const o = C_LIMB + k * LIMB_N;
      for (let i = 0; i < n; i++) {
        if (keys[i][o + L_W] > 0) continue;
        let j = -1;
        for (let d = 1; d < n && j < 0; d++) {
          if (i + d < n && keys[i + d][o + L_W] > 0) j = i + d;
          else if (i - d >= 0 && keys[i - d][o + L_W] > 0) j = i - d;
        }
        if (j >= 0) keys[i].set(keys[j].subarray(o, o + L_W), o);
      }
    }
    // Joints on the same side of the sphere from one moment to the next.
    for (let i = 1; i < n; i++) {
      for (let b = 0; b < NB; b++) {
        const o = C_Q + b * 4, p = keys[i - 1], c = keys[i];
        if (p[o] * c[o] + p[o + 1] * c[o + 1] + p[o + 2] * c[o + 2] + p[o + 3] * c[o + 3] < 0) for (let k = 0; k < 4; k++) c[o + k] = -c[o + k];
      }
    }
    this.slopes = keys.map(() => new Float32Array(CH));
    for (let c = 0; c < CH; c++) {
      for (let i = 1; i < n - 1; i++) {
        const h0 = this.times[i] - this.times[i - 1], h1 = this.times[i + 1] - this.times[i];
        const d0 = h0 > 0 ? (keys[i][c] - keys[i - 1][c]) / h0 : 0, d1 = h1 > 0 ? (keys[i + 1][c] - keys[i][c]) / h1 : 0;
        if (d0 * d1 <= 0) continue;
        const w1 = 2 * h1 + h0, w2 = h1 + 2 * h0;
        this.slopes[i][c] = (w1 + w2) / (w1 / d0 + w2 / d1);
      }
    }
  }

  /** The numbers `t` s in (held before the first moment and after the last). */
  sample(t: number, out: Float32Array): Float32Array {
    const ts = this.times, n = ts.length;
    if (t <= ts[0]) return out.set(this.keys[0]), out;
    if (t >= ts[n - 1]) return out.set(this.keys[n - 1]), out;
    let i = 0;
    while (i < n - 2 && ts[i + 1] <= t) i++;
    const h = ts[i + 1] - ts[i], u = h > 0 ? (t - ts[i]) / h : 1;
    const u2 = u * u, u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
    const a = this.keys[i], b = this.keys[i + 1], ma = this.slopes[i], mb = this.slopes[i + 1];
    for (let c = 0; c < CH; c++) out[c] = h00 * a[c] + h10 * h * ma[c] + h01 * b[c] + h11 * h * mb[c];
    // A foot going from one place on the ground to another steps: up and over, not sliding.
    for (let k = 2; k < 4; k++) {
      const o = C_LIMB + k * LIMB_N;
      if (a[o + L_W] < 0.99 || b[o + L_W] < 0.99) continue;
      if (Math.abs(a[o + 1] - BODY.footH) > 0.02 || Math.abs(b[o + 1] - BODY.footH) > 0.02) continue;
      const d = Math.hypot(b[o] - a[o], b[o + 2] - a[o + 2]);
      if (d > 0.04) out[o + 1] += Math.min(0.1, 0.35 * d) * Math.sin(Math.PI * u);
    }
    return out;
  }
}

/** Unpacks a moment into a pose (its joints normalised), the limbs as they are (before any holding on). */
function unpack(f: Float32Array, out: Pose): void {
  const mp = (out.mocap ??= newMocapPose());
  const reach = (out.reach ??= newReach()) as ReturnType<typeof newReach>;
  mp.hip.set(f[C_HIP], f[C_HIP + 1], f[C_HIP + 2]);
  for (let b = 0; b < NB; b++) mp.q[b].fromArray(f, C_Q + b * 4).normalize();
  out.head = f[C_NOD];
  LIMBS.forEach((k, i) => {
    const l = reach[k], o = C_LIMB + i * LIMB_N;
    l.at.fromArray(f, o + L_AT);
    l.pole.fromArray(f, o + L_POLE);
    if (l.pole.lengthSq() < 1e-8) l.pole.set(0, 0, 1);
    l.pole.normalize();
    l.w = THREE.MathUtils.clamp(f[o + L_W], 0, 1);
  });
  out.down = 0;
  out.hold = false;
  out.arms = 'clip';
  out.bend = undefined;
  out.phoneAtEar = false;
}

// ---------- writing moments down ----------

/** A hand going somewhere: the middle of the hand at `at` (vehicle frame, m), the elbow towards `pole` (default down, out and back). */
interface Hand { at: V; pole?: V }
/** A foot: the ankle at `at` (m), the knee towards `pole` (default ahead of and above the hips, a little out), pointing `yaw` (default as the hips) and its toes down `toe`. */
interface Foot { at: V; pole?: V; yaw?: number; toe?: number }

/** The whole body at one moment (m and rad, the vehicle's frame). */
interface Body {
  /** The hip joints' middle. */
  hip: V;
  /** Which way the hips face (0 along the vehicle, + to its left), tipped forward (sat down), and rolled over to the right. */
  yaw?: number;
  pitch?: number;
  roll?: number;
  /** The chest from the hips: bent forward, turned left, leant to its right. */
  bend?: number;
  twist?: number;
  lean?: number;
  /** The head from the chest: turned left; nodded down. */
  look?: number;
  nod?: number;
  hands?: [Hand | null, Hand | null];
  feet: [Foot, Foot];
  grip?: [number, number];
  door?: number;
  tip?: number;
}

/** A moment written as a whole body, `s` the figure's size. */
function body(t: number, s: number, b: Body): Frame {
  const f = new Frame(t), mp = f.mp;
  const yaw = b.yaw ?? 0;
  mp.hip.set(b.hip[0] / s, b.hip[1] / s - BODY.hipY, b.hip[2] / s);
  turn(mp.q[BONE.hips], yaw, b.pitch ?? 0, b.roll ?? 0);
  mp.q[BONE.chest].copy(mp.q[BONE.hips]).multiply(turn(qa, b.twist ?? 0, b.bend ?? 0, b.lean ?? 0));
  mp.q[BONE.head].copy(mp.q[BONE.chest]).multiply(turn(qa, b.look ?? 0, 0));
  f.nod = b.nod ?? 0;
  for (const left of [true, false]) {
    const side = left ? 1 : -1, i = left ? 0 : 1;
    // An arm not reaching for anything hangs, a little out and bent.
    const up = mp.q[left ? BONE.upperL : BONE.upperR], fo = mp.q[left ? BONE.foreL : BONE.foreR];
    up.copy(mp.q[BONE.chest]).multiply(turn(qa, 0, -0.06, -side * 0.1));
    fo.copy(up).multiply(turn(qa, 0, -0.3));
    mp.q[left ? BONE.handL : BONE.handR].copy(fo);
    const hand = b.hands?.[i], hr = f.reach[left ? 'handL' : 'handR'];
    if (hand) {
      hr.at.set(hand.at[0] / s, hand.at[1] / s, hand.at[2] / s);
      hr.pole.fromArray(hand.pole ?? rotY([side * 0.6, -0.6, -0.5], yaw));
      hr.w = 1;
    } else hr.w = 0;
    const foot = b.feet[i], fr = f.reach[left ? 'footL' : 'footR'];
    fr.at.set(foot.at[0] / s, foot.at[1] / s, foot.at[2] / s);
    // The knee ahead of the hips and up: standing the up is along the leg and drops out, sat the
    // ahead is, so the knee points forward on the feet and up in a seat.
    fr.pole.fromArray(foot.pole ?? rotY([side * 0.15, 0.6, 1], yaw));
    fr.w = 1;
    turn(mp.q[left ? BONE.thighL : BONE.thighR], yaw, -0.1);
    turn(mp.q[left ? BONE.shinL : BONE.shinR], yaw, 0.05);
    turn(mp.q[left ? BONE.footL : BONE.footR], foot.yaw ?? yaw, foot.toe ?? 0);
  }
  f.grip[0] = b.grip?.[0] ?? 0;
  f.grip[1] = b.grip?.[1] ?? 0;
  f.door = b.door ?? 0;
  f.tip = b.tip ?? 0;
  return f;
}

/** Someone on foot as they are now: their clip pose with its forward bend and nod, feet at (x, z) (m, the vehicle's frame) facing `yaw`. */
export interface Walker {
  mp: MocapPose;
  bend: number;
  nod: number;
  x: number;
  z: number;
  yaw: number;
  /** The vehicle's lean as it stands (a bike leant onto its rider's foot). */
  tip?: number;
}

/** A walker's pose as a moment: the clip's own limbs (nothing reached for). */
function walkerFrame(t: number, w: Walker, s: number): Frame {
  const f = new Frame(t), mp = f.mp;
  qa.setFromAxisAngle(Y, w.yaw);
  va.copy(w.mp.hip).applyQuaternion(qa);
  mp.hip.set(w.x / s + va.x, va.y, w.z / s + va.z);
  for (let b = 0; b < NB; b++) mp.q[b].copy(w.mp.q[b]).premultiply(qa);
  if (w.bend) mp.q[BONE.chest].multiply(qb.setFromAxisAngle(va.set(1, 0, 0), w.bend));
  f.nod = w.nod;
  f.tip = w.tip ?? 0;
  for (const k of LIMBS) f.reach[k].w = 0;
  return f;
}

/** Standing at ease (the clip people stand by, at its start), feet at (x, z) facing `yaw`: how a move out of a vehicle ends. */
function standFrame(t: number, x: number, z: number, yaw: number, s: number, floor = 0): Frame {
  const mp = newMocapPose();
  const idle = mocapClip('cmu_wait');
  if (idle) idle.sample(0, mp);
  const f = walkerFrame(t, { mp, bend: 0, nod: 0, x, z, yaw }, s);
  f.mp.hip.y += floor / s;
  return f;
}

/**
 * Sat in a vehicle: a seated pose about the rider's feet origin, that origin at `origin` (m, the
 * vehicle's frame), turned with the vehicle's lean `tip`. The seated pose's own limbs carry over:
 * those it places by reach, at their places.
 */
function seatFrame(t: number, pose: Pose, origin: V, s: number, tip = 0): Frame {
  const f = new Frame(t), mp = f.mp;
  const from = pose.mocap ?? mocapOf(pose, newMocapPose());
  // Leant with the vehicle, about its own origin on the ground.
  qa.setFromAxisAngle(va.set(0, 0, 1), tip);
  const ox = origin[0] / s, oy = origin[1] / s, oz = origin[2] / s;
  vb.set(from.hip.x + ox, from.hip.y + BODY.hipY + oy, from.hip.z + oz).applyQuaternion(qa);
  mp.hip.set(vb.x, vb.y - BODY.hipY, vb.z);
  for (let b = 0; b < NB; b++) mp.q[b].copy(from.q[b]).premultiply(qa);
  f.nod = pose.head;
  for (const k of LIMBS) {
    const l = pose.reach?.[k], r = f.reach[k];
    if (l && l.w > 0) {
      r.at.copy(l.at).add(va.set(ox, oy, oz)).applyQuaternion(qa);
      r.pole.copy(l.pole).applyQuaternion(qa);
      r.w = l.w;
    } else r.w = 0;
  }
  f.tip = tip;
  return f;
}

/** Where the shoulder of a pose is (figure units, its frame), by the plain body's measurements. */
function shoulder(mp: MocapPose, side: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(side * BODY.shoulder * 0.9, SHOULDER_Y, 0).applyQuaternion(mp.q[BONE.chest]).add(vb.set(mp.hip.x, mp.hip.y + BODY.hipY, mp.hip.z));
}

// ---------- a move ----------

/** What the hands hold at a moment (m, the vehicle's frame): a door handle as the door swings, someone's collar, a fallen bike's bars as it comes up (`tip` its lean). */
type Holds = (hand: 0 | 1, t: number, door: number, victim: Pose | null, out: THREE.Vector3, tip: number) => boolean;

/** Someone pulled out of their seat: their own moments, until they're let go limp. */
export interface Victim {
  readonly track: Track;
  readonly scale: number;
  /** When they're let go (s into the move), and going how fast then (m/s, the vehicle's frame). */
  readonly letGo: number;
  readonly fling: THREE.Vector3;
}

export type MoveKind = 'car-in' | 'car-out' | 'cycle-on' | 'cycle-off' | 'bus-on' | 'bus-off';

/**
 * Getting in or out (or pulling someone out and getting in): sampled each frame for the body, the
 * door's angle and the vehicle's lean.
 */
export class Move {
  readonly duration: number;
  private readonly f = new Float32Array(CH);
  private readonly vf = new Float32Array(CH);
  private readonly held = new THREE.Vector3();
  /** The victim as they are this frame (sample), for the hands that hold them. */
  readonly victimPose: Pose | null;
  /** A shared bike's kickstand swung from wherever it was to `to` (0 down, 1 up) between t0 and t1 (s; ISSUES V20). */
  stand: { t0: number; t1: number; to: number } | null = null;

  constructor(
    readonly kind: MoveKind,
    private readonly track: Track,
    readonly scale: number,
    private readonly holds: Holds | null,
    readonly victim: Victim | null,
    /** The door that opens and shuts (+1 the left, the driver's; -1 the right), if any. */
    readonly door: number,
    /** Where they stand at the end of getting out (m, the vehicle's frame), and facing which way. */
    readonly end: { x: number; z: number; yaw: number } | null,
    /** Getting in from the passenger's side: at the end they're in the driver's seat, slid across. */
    readonly side: number,
  ) {
    this.duration = track.duration;
    this.victimPose = victim ? { ...DRIVING } : null;
  }

  /**
   * The body `t` s in, into `out`, about `root` (set here: the ground under the hips, m, the
   * vehicle's frame, where the figure is drawn from); returns the door's angle and the lean into `at`.
   */
  pose(t: number, out: Pose, root: THREE.Vector3, at: { door: number; tip: number }): void {
    const f = this.track.sample(t, this.f), s = this.scale;
    if (this.victim && this.victimPose) {
      this.victim.track.sample(Math.min(t, this.victim.letGo), this.vf);
      unpack(this.vf, this.victimPose);
    }
    // The hands holding on: the target eased onto what they hold.
    for (const i of [0, 1] as const) {
      const o = C_LIMB + i * LIMB_N, g = THREE.MathUtils.clamp(f[o + L_GRIP], 0, 1);
      if (g <= 0 || !this.holds?.(i, t, f[C_DOOR], this.victimPose, this.held, f[C_TIP])) continue;
      for (let k = 0; k < 3; k++) f[o + k] += (this.held.getComponent(k) / s - f[o + k]) * g;
      f[o + L_W] = Math.max(f[o + L_W], g);
    }
    // Feet on the ground stay on it as the vehicle leans under the figure (its frame leans with it).
    unpack(f, out);
    root.set(out.mocap!.hip.x * s, 0, out.mocap!.hip.z * s);
    const dx = root.x / s, dz = root.z / s;
    out.mocap!.hip.x -= dx;
    out.mocap!.hip.z -= dz;
    const reach = out.reach!;
    for (const k of LIMBS) {
      reach[k]!.at.x -= dx;
      reach[k]!.at.z -= dz;
    }
    at.door = f[C_DOOR];
    at.tip = f[C_TIP];
  }

  /** The victim `t` s in (vehicle frame, about its origin), until let go. */
  victimAt(t: number, out: Pose): void {
    if (!this.victim) return;
    this.victim.track.sample(Math.min(t, this.victim.letGo), this.vf);
    unpack(this.vf, out);
  }
}

// ---------- a car ----------

/** How far a car door swings open (rad) if nothing is in the way. */
export const DOOR_OPEN = 1.15;

/** A car as someone getting in on side `side` sees it (m, its frame). */
interface CarSpot {
  half: number;
  sill: number;
  belt: number;
  top: number;
  /** The front door's back edge and hinge (z), its length; no doors (the sightseeing cart's open side): the seat's. */
  z1: number;
  z2: number;
  len: number;
  doors: boolean;
  /** The hip point of the seat on this side, and of the driver's. */
  seat: V;
  driver: V;
  /** The ankle's height on the floor of the footwell. */
  floor: number;
  /** The top of the steering wheel's rim. */
  wheel: V;
  /** How the driver sits, and their feet origin (as main.ts mounts them). */
  pose: Pose;
  origin: V;
}

function carSpot(model: number, side: number): CarSpot {
  const sh = carShape(model), lay = carLayout(model), def = CARS[model] ?? CARS[0];
  const seat = lay.seat;
  const half = sh?.half ?? lay.hw - 0.03;
  const z2 = sh?.doors ? sh.doors[2] : seat.z + 0.75, z1 = sh?.doors ? sh.doors[1] : seat.z - 0.25;
  const cab = !!def.cab, k = 0.95;
  return {
    half,
    sill: sh?.sill ?? 0.4,
    belt: sh?.belt ?? 1.0,
    top: sh?.top ?? 1.45,
    z1, z2, len: z2 - z1,
    doors: !!sh?.doors,
    seat: [side * Math.abs(seat.x), seat.y, seat.z],
    driver: [Math.abs(seat.x), seat.y, seat.z],
    floor: seat.y - (cab ? 0.42 : 0.16),
    wheel: [Math.abs(seat.x), seat.y + (cab ? 0.36 : 0.42) * k + 0.15, seat.z + (cab ? 0.4 : 0.42) * k - 0.06],
    pose: cab ? DRIVING_CAB : DRIVING,
    origin: [Math.abs(seat.x), seat.y - BODY.hipY, seat.z],
  };
}

/** A point on the front door on side `side` (its own frame: x out from the car's side, y up, z back from the hinge, negative) opened `angle`, in the car's frame. */
function doorPoint(c: CarSpot, side: number, x: number, y: number, z: number, angle: number, out: THREE.Vector3): THREE.Vector3 {
  const ph = -side * angle, cs = Math.cos(ph), sn = Math.sin(ph);
  return out.set(side * c.half + x * cs + z * sn, y, c.z2 - x * sn + z * cs);
}

/** The outside handle, the inside pull, and the top of the window frame at the back edge (door-local). */
const outerHandle = (c: CarSpot, side: number): V => [side * 0.04, c.belt - 0.1, -(c.len - 0.17)];
const innerHandle = (c: CarSpot, side: number): V => [-side * 0.09, c.belt - 0.12, -(c.len - 0.3)];
const doorEdge = (c: CarSpot, side: number): V => [side * 0.04, c.top - 0.1, -(c.len - 0.08)];

const toV = (v: THREE.Vector3): V => [v.x, v.y, v.z];

/** Where a driver's hands and feet are as the seated pose has them (m, the car's frame), for the moments just before sitting back. */
function seatedEnds(c: CarSpot, s: number): { feet: [V, V]; hands: [V, V] } {
  const mp = mocapOf(c.pose, newMocapPose());
  const o = c.origin, end = (q1: THREE.Quaternion, q2: THREE.Quaternion, from: THREE.Vector3, l1: number, l2: number): V => {
    const p = from.clone().add(va.set(0, -l1, 0).applyQuaternion(q1)).add(vb.set(0, -l2, 0).applyQuaternion(q2));
    return [p.x * s + o[0], p.y * s + o[1], p.z * s + o[2]];
  };
  const hip = new THREE.Vector3(mp.hip.x, mp.hip.y + BODY.hipY, mp.hip.z);
  const hx = BODY.hip * 0.55;
  const feet: [V, V] = [true, false].map((left) => {
    const side = left ? 1 : -1;
    const at = hip.clone().add(va.set(side * hx, 0, 0).applyQuaternion(mp.q[BONE.hips]));
    return end(mp.q[left ? BONE.thighL : BONE.thighR], mp.q[left ? BONE.shinL : BONE.shinR], at, BODY.hipY / 2 - BODY.footH / 2, BODY.hipY / 2 - BODY.footH / 2);
  }) as [V, V];
  const hands: [V, V] = [true, false].map((left) => {
    const side = left ? 1 : -1;
    const at = shoulder(mp, side, new THREE.Vector3());
    return end(mp.q[left ? BONE.upperL : BONE.upperR], mp.q[left ? BONE.foreL : BONE.foreR], at, BODY.upLen, BODY.foLen + 0.07);
  }) as [V, V];
  return { feet, hands };
}

/**
 * Getting into a car standing still on side `side` (+1 its left, the driver's), from as the walker
 * is now (beside the door, ISSUES P29); the door opens no further than `open` (rad: something in
 * the way). `victim`: someone sat at the wheel, pulled out by the collar first and thrown down.
 */
export function carIn(model: number, side: number, from: Walker, s: number, open = DOOR_OPEN, victim?: { scale: number; pose: Pose }): Move {
  const c = carSpot(model, side), S = side;
  const inner = S > 0 ? 1 : 0;
  const hipH = BODY.hipY * s, ank = BODY.footH * s;
  const g = (x: number, z: number): V => [x, ank, z];
  const X = (d: number) => S * (c.half + d);
  const H = c.seat;
  const frames: Frame[] = [walkerFrame(0, from, s)];
  const doorAt = (a: number, local: V) => toV(doorPoint(c, S, local[0], local[1], local[2], a, new THREE.Vector3()));
  const hand = (h: Hand | null, other: Hand | null): [Hand | null, Hand | null] => (inner === 1 ? [other, h] : [h, other]);
  const feet = (fIn: Foot, fOut: Foot): [Foot, Foot] => (inner === 1 ? [fOut, fIn] : [fIn, fOut]);
  const grips = (gIn: number, gOut: number): [number, number] => (inner === 1 ? [gOut, gIn] : [gIn, gOut]);
  const seated = seatedEnds(c, s);
  // The seated feet on this side: the driver's, mirrored across for the passenger's seat.
  const sitFeet = (left: boolean): V => {
    const f = seated.feet[left ? 0 : 1];
    return S > 0 ? f : [-seated.feet[left ? 1 : 0][0], seated.feet[left ? 1 : 0][1], seated.feet[left ? 1 : 0][2]];
  };
  let t = 0;
  const v: Victim | null = victim ? carVictim(c, S, victim.pose, victim.scale) : null;
  // The hands' holds: the outside handle while opening (then, pulling someone out, over from it to
  // their collar), their arm, and the inside pull while shutting.
  let shutFrom = Infinity;
  const held = new THREE.Vector3();
  const holds: Holds = (h, time, door, vp, out) => {
    if (h === inner && time < shutFrom) {
      doorPoint(c, S, ...outerHandle(c, S), door, out);
      if (vp && time > JACK_REACH[0] && grab(vp, S, v!.scale, false, held)) out.lerp(held, THREE.MathUtils.smoothstep(time, JACK_REACH[0], JACK_REACH[1]));
      return true;
    }
    if (h !== inner && vp && time < shutFrom) return grab(vp, S, v!.scale, true, out);
    if (h !== inner && time >= shutFrom) {
      doorPoint(c, S, ...innerHandle(c, S), door, out);
      return true;
    }
    return false;
  };
  const stand: V = [X(0.45), hipH - 0.02, c.z1 - 0.12];
  if (c.doors) {
    // Reach for the handle, turned towards the car.
    t = 0.32;
    frames.push(body(t, s, {
      hip: stand, yaw: -S * 0.55, bend: 0.12, look: -S * 0.15, nod: 0.2,
      hands: hand({ at: doorAt(0, outerHandle(c, S)) }, null), grip: grips(1, 0),
      feet: feet({ at: g(X(0.32), c.z1 - 0.02) }, { at: g(X(0.56), c.z1 - 0.26) }),
    }));
    if (v) {
      // Yanked open, then in for the collar with both hands, and out with them.
      t = 0.55;
      frames.push(body(t, s, {
        hip: [X(0.6), hipH - 0.04, c.z1 - 0.24], yaw: -S * 0.75, bend: 0.1, look: -S * 0.3,
        hands: hand({ at: doorAt(open, outerHandle(c, S)) }, null), grip: grips(1, 0), door: open,
        feet: feet({ at: g(X(0.32), c.z1 - 0.02) }, { at: g(X(0.74), c.z1 - 0.4) }),
      }));
      t = 0.82;
      frames.push(body(t, s, {
        hip: [X(0.3), hipH - 0.1, H[2] - 0.16], yaw: -S * 1.0, bend: 0.45, look: -S * 0.1, nod: 0.2,
        hands: hand({ at: [S * (Math.abs(H[0]) + 0.1), H[1] + 0.5, H[2]] }, { at: [S * (Math.abs(H[0]) + 0.22), H[1] + 0.48, H[2] - 0.05] }), grip: grips(1, 1), door: open,
        feet: feet({ at: g(X(0.28), H[2] - 0.02) }, { at: g(X(0.55), c.z1 - 0.2) }),
      }));
      // Out with them, stepping back and round: they come out past the front of the one pulling.
      t = 1.12;
      frames.push(body(t, s, {
        hip: [X(0.5), hipH - 0.06, c.z1 - 0.42], yaw: -S * 0.35, bend: 0.15, pitch: -0.05, look: -S * 0.4,
        hands: hand({ at: [X(0.5), 1.05 * s, H[2] - 0.12] }, { at: [X(0.62), 1.0 * s, H[2] - 0.2] }), grip: grips(1, 1), door: open,
        feet: feet({ at: g(X(0.34), c.z1 - 0.3) }, { at: g(X(0.66), c.z1 - 0.6) }),
      }));
      t = 1.38;
      // Thrown down and gone: back round to the door.
      frames.push(body(t, s, {
        hip: [X(0.5), hipH - 0.03, c.z1 - 0.32], yaw: S * 0.1, bend: 0.1, look: S * 0.5,
        hands: hand({ at: [X(0.85), 1.0 * s, H[2] - 0.05] }, null), door: open,
        feet: feet({ at: g(X(0.36), c.z1 - 0.22) }, { at: g(X(0.62), c.z1 - 0.48) }),
      }));
    } else {
      // Pulled open, stepping back out of the door's way.
      t = 0.78;
      frames.push(body(t, s, {
        hip: [X(0.6), hipH - 0.02, c.z1 - 0.26], yaw: -S * 0.75, bend: 0.08, look: -S * 0.2, nod: 0.1,
        hands: hand({ at: doorAt(open * 0.75, outerHandle(c, S)) }, null), grip: grips(1, 0), door: open * 0.75,
        feet: feet({ at: g(X(0.32), c.z1 - 0.02) }, { at: g(X(0.74), c.z1 - 0.42) }),
      }));
    }
    // Wide open; the near foot steps into the gap and the hand lets go.
    t += 0.26;
    frames.push(body(t, s, {
      hip: [X(0.5), hipH - 0.02, c.z1 - 0.1], yaw: -S * 0.32, bend: 0.06,
      hands: hand({ at: doorAt(open, outerHandle(c, S)) }, null), grip: grips(v ? 0 : 0.5, 0), door: open,
      feet: feet({ at: g(X(0.24), H[2] + 0.02) }, { at: g(X(0.74), c.z1 - 0.42) }),
    }));
  } else {
    // An open side: straight up to the seat.
    t = 0.3;
    frames.push(body(t, s, {
      hip: [X(0.45), hipH - 0.02, H[2] - 0.1], yaw: -S * 0.2,
      feet: feet({ at: g(X(0.25), H[2]) }, { at: g(X(0.5), H[2] - 0.25) }),
    }));
  }
  // Squared up beside the seat, close to the sill: a hand on the wheel (or the seat back), the other up on the roof edge.
  const grab0: Hand = S > 0 ? { at: c.wheel, pole: [0.3, -0.5, -0.8] } : { at: [H[0], H[1] + 0.62, H[2] - 0.12] };
  const roof: Hand = { at: [S * (c.half - 0.02), c.top + 0.04, H[2] + 0.15], pole: [S * 0.4, -0.5, -0.4] };
  t += 0.26;
  frames.push(body(t, s, {
    hip: [X(0.36), hipH - 0.04, H[2] - 0.06], yaw: -S * 0.12, bend: 0.12,
    hands: hand(grab0, roof), door: open,
    feet: feet({ at: g(X(0.18), H[2] + 0.05) }, { at: g(X(0.3), H[2] - 0.14) }),
  }));
  // The near leg up over the sill, ducking under the roof.
  t += 0.24;
  frames.push(body(t, s, {
    hip: [X(0.26), hipH - 0.12, H[2] - 0.03], yaw: -S * 0.15, bend: 0.38, nod: 0.25, look: -S * 0.15,
    hands: hand(grab0, roof), door: open,
    feet: feet({ at: [S * (c.half - 0.06), c.sill + 0.17, H[2] + 0.36] }, { at: g(X(0.3), H[2] - 0.14) }),
  }));
  // And down on the floor just in over the sill; the hips over the sill.
  const inFoot: V = sitFeet(inner === 0);
  t += 0.22;
  frames.push(body(t, s, {
    hip: [X(0.1), Math.max(H[1] + 0.36, c.sill + 0.42), H[2] + 0.02], yaw: -S * 0.2, bend: 0.45, lean: -S * 0.2, nod: 0.35, look: -S * 0.1,
    hands: hand(grab0, roof), door: open,
    feet: feet({ at: [S * (c.half - 0.24), inFoot[1], H[2] + 0.34] }, { at: g(X(0.3), H[2] - 0.14) }),
  }));
  // Sat on the edge of the seat, turned a little out, the far leg still out on the road; the near
  // foot slides on towards the pedals. The head's still bent out under the edge of the roof (sat up
  // straight it would be through it: a saloon's roof is only some 0.85 m over the seat).
  t += 0.32;
  frames.push(body(t, s, {
    hip: [S * (Math.abs(H[0]) + 0.1), H[1] + 0.04, H[2]], yaw: S * 0.35, pitch: 0.05, bend: 0.3, lean: -S * 0.35, nod: 0.2,
    hands: hand(grab0, { at: [S * (c.half - 0.04), c.belt + 0.02, H[2] + 0.35] }), door: open,
    feet: feet({ at: [inFoot[0] + S * 0.06, inFoot[1], (H[2] + inFoot[2]) / 2 + 0.12] }, { at: g(X(0.3), H[2] - 0.12), yaw: S * 0.6 }),
  }));
  // The far leg up and in.
  t += 0.26;
  frames.push(body(t, s, {
    hip: [S * (Math.abs(H[0]) + 0.04), H[1] + 0.02, H[2]], yaw: S * 0.12, bend: -0.12, lean: -S * 0.1, nod: 0.1,
    hands: hand(grab0, null), door: open,
    feet: feet({ at: inFoot }, { at: [S * (c.half - 0.04), c.sill + 0.16, H[2] + 0.42] }),
  }));
  const outFoot: V = sitFeet(inner !== 0);
  const pull = toV(doorPoint(c, S, ...innerHandle(c, S), open, new THREE.Vector3()));
  const handsSeat = seated.hands;
  const seatHands = (S > 0 ? handsSeat : [[-handsSeat[1][0], handsSeat[1][1], handsSeat[1][2]], [-handsSeat[0][0], handsSeat[0][1], handsSeat[0][2]]]) as [V, V];
  // In: the far hand out for the pull on the door.
  t += 0.22;
  frames.push(body(t, s, {
    hip: H, yaw: S * 0.08, pitch: 0, bend: -0.36, look: S * 0.35, nod: 0.2,
    hands: hand({ at: seatHands[inner] }, { at: pull }), door: open,
    feet: feet({ at: inFoot }, { at: outFoot }),
  }));
  // Pulled shut (the last of it slams).
  shutFrom = t;
  t += 0.42;
  frames.push(body(t, s, {
    hip: H, yaw: S * 0.04, bend: -0.38, look: S * 0.15, nod: 0.25,
    hands: hand({ at: seatHands[inner] }, { at: pull }), grip: grips(0, 1), door: 0.22,
    feet: feet({ at: inFoot }, { at: outFoot }),
  }));
  t += 0.1;
  frames.push(body(t, s, {
    hip: H, bend: -0.38, look: S * 0.05, nod: 0.28,
    hands: hand({ at: seatHands[inner] }, { at: seatHands[1 - inner] }), grip: grips(0, 0.4), door: 0,
    feet: feet({ at: inFoot }, { at: outFoot }),
  }));
  // Sat back, hands on the wheel.
  t += 0.25;
  const origin: V = S > 0 ? c.origin : [-c.origin[0], c.origin[1], c.origin[2]];
  frames.push(seatFrame(t, c.pose, origin, s));
  // In from the passenger's side: across to the driver's seat (ISSUES P49).
  if (S < 0) t = crossSeats(frames, c, s, t, true);
  // Holding the inside pull from when the far hand reaches it.
  shutFrom -= 0.2;
  return new Move('car-in', new Track(frames), s, c.doors ? holds : null, v, c.doors ? S : 0, null, S);
}

/**
 * Clambering across the front seats (ISSUES P49), as in a car with a door blocked: from the
 * passenger's seat to the driver's (`toWheel`) or back. Weight onto the hands, bent well over under
 * the roof, the hips lifted just clear over the middle with the near leg already across and the other
 * lifted over after, then down onto the seat and sat back. Adds the moments to `frames` after `t`;
 * returns when they end.
 */
function crossSeats(frames: Frame[], c: CarSpot, s: number, t: number, toWheel: boolean): number {
  const D = c.driver, seated = seatedEnds(c, s), dF = seated.feet;
  const mirror = (v: V): V => [-v[0], v[1], v[2]];
  // The footwells: the driver's feet as sat, and the same across the car.
  const passFeet: [V, V] = [mirror(dF[1]), mirror(dF[0])];
  /** The way across (+1 towards the wheel), so the frames read the same either way. */
  const w = toWheel ? 1 : -1;
  const from = toWheel ? -1 : 1;
  const fromFeet = toWheel ? passFeet : dF, toFeet = toWheel ? dF : passFeet;
  // The leg nearest the way across goes first: towards the wheel, the left.
  const lead = toWheel ? 0 : 1, trail = 1 - lead;
  const pair = (a: Foot, b: Foot): [Foot, Foot] => (lead === 0 ? [a, b] : [b, a]);
  const hands = (ahead: Hand, behind: Hand): [Hand, Hand] => (lead === 0 ? [ahead, behind] : [behind, ahead]);
  const seatTop = (k: number, dz = 0): V => [k * D[0] * 0.9, D[1] + 0.06, D[2] + dz];
  const console: V = [0, D[1] + 0.1, D[2] + 0.18];
  // Hands out across: the lead hand onto the far seat, the other pushing up off this one; leant over that way, head down.
  t += 0.3;
  frames.push(body(t, s, {
    hip: [from * D[0] * 0.92, D[1] + 0.03, D[2] + 0.02], yaw: w * 0.25, bend: 0.5, lean: -w * 0.3, look: w * 0.35, nod: 0.35,
    hands: hands({ at: seatTop(-from, 0.08) }, { at: seatTop(from, -0.12) }),
    feet: pair({ at: fromFeet[lead] }, { at: fromFeet[trail] }),
  }));
  // The hips up just clear and over the middle, bent right over under the roof; the lead foot across.
  t += 0.38;
  frames.push(body(t, s, {
    hip: [0, D[1] + 0.07, D[2] + 0.05], yaw: w * 0.45, bend: 0.7, lean: -w * 0.2, look: w * 0.2, nod: 0.45,
    hands: hands({ at: c.wheel[0] * w > 0 ? c.wheel : seatTop(-from, 0.15) }, { at: console }),
    feet: pair({ at: [toFeet[lead][0] - w * 0.12, toFeet[lead][1], toFeet[lead][2] - 0.1] }, { at: [w * -0.08, fromFeet[trail][1] + 0.22, fromFeet[trail][2] - 0.12] }),
  }));
  // Down onto the far seat's edge, the trailing leg lifted over the middle after.
  t += 0.34;
  frames.push(body(t, s, {
    hip: [-from * D[0] * 0.85, D[1] + 0.03, D[2] + 0.02], yaw: w * 0.2, bend: 0.4, lean: w * 0.1, look: -w * 0.15, nod: 0.3,
    hands: hands({ at: toWheel ? c.wheel : seatTop(-from, 0.2) }, { at: seatTop(from, 0) }),
    feet: pair({ at: toFeet[lead] }, { at: [w * 0.06, toFeet[trail][1] + 0.18, toFeet[trail][2] - 0.08] }),
  }));
  // Sat back.
  t += 0.34;
  frames.push(seatFrame(t, c.pose, toWheel ? c.origin : [-c.origin[0], c.origin[1], c.origin[2]], s));
  return t;
}

/** When the hand on the door handle goes over to the collar of the one at the wheel (s into pulling them out). */
const JACK_REACH = [0.56, 0.8];

/** A hand on the one being pulled out: the near hand on the collar by their shoulder, the far one (`arm`) on the upper arm below it; m in the car's frame. */
function grab(vp: Pose, side: number, scale: number, arm: boolean, out: THREE.Vector3): boolean {
  if (!vp.mocap) return false;
  shoulder(vp.mocap, side, out).multiplyScalar(scale);
  out.y += arm ? -0.13 : 0.03;
  return true;
}

/** The driver at the wheel: sat (as traffic draws them), startled, turned to the door, dragged out over the sill, let go. */
function carVictim(c: CarSpot, S: number, seatedPose: Pose, s: number): Victim {
  const H = c.driver, hipH = BODY.hipY * s, ank = BODY.footH * s;
  const g = (x: number, z: number): V => [x, ank, z];
  const X = (d: number) => S * (c.half + d);
  const seated = seatedEnds(c, s);
  const frames = [seatFrame(0, seatedPose, c.origin, s), seatFrame(0.5, seatedPose, c.origin, s)];
  // The door's yanked open: they turn to it, hands up.
  frames.push(body(0.82, s, {
    hip: [H[0], H[1], H[2]], yaw: S * 0.35, bend: -0.1, look: S * 0.45, nod: -0.1,
    hands: [{ at: [H[0] + 0.12, H[1] + 0.62, H[2] + 0.25] }, { at: [H[0] - 0.05, H[1] + 0.58, H[2] + 0.3] }],
    feet: [{ at: seated.feet[0] }, { at: seated.feet[1] }],
  }));
  // Dragged round and out over the sill, the near leg first.
  frames.push(body(1.0, s, {
    hip: [S * (c.half - 0.05), H[1] + 0.12, H[2] + 0.02], yaw: S * 1.1, bend: 0.25, look: S * 0.2, nod: 0.2,
    hands: [{ at: [X(0.1), c.belt + 0.05, H[2] + 0.2] }, { at: [X(0.05), c.belt - 0.05, H[2] + 0.35] }],
    feet: [{ at: g(X(0.3), H[2] + 0.22) }, { at: [S * (c.half - 0.08), c.sill + 0.12, H[2] + 0.4] }],
  }));
  frames.push(body(1.12, s, {
    hip: [X(0.3), Math.max(hipH * 0.72, H[1] + 0.05), H[2] + 0.08], yaw: S * 1.5, bend: 0.45, roll: -S * 0.15, nod: 0.3,
    hands: [{ at: [X(0.62), 0.9 * s, H[2] + 0.05] }, { at: [X(0.55), 0.85 * s, H[2] - 0.12] }],
    feet: [{ at: g(X(0.42), H[2] + 0.25) }, { at: [X(0.02), c.sill + 0.05, H[2] + 0.3] }],
  }));
  return {
    track: new Track(frames),
    scale: s,
    letGo: 1.12,
    // Out from the car between the door and the one who pulled them, and down.
    fling: new THREE.Vector3(S * 2.4, 0.3, 0.25),
  };
}

/**
 * Getting out of a car standing still (ISSUES P29): from the seat, the door pushed open, the near
 * leg out onto the road, up and out ducking under the roof, the other leg after, a step back and
 * the door pushed shut. Out on side `side` (-1: across the passenger's seat first).
 */
export function carOut(model: number, side: number, s: number, open = DOOR_OPEN): Move {
  const c = carSpot(model, side), S = side;
  const outer = S > 0 ? 0 : 1;
  const hipH = BODY.hipY * s, ank = BODY.footH * s;
  const g = (x: number, z: number): V => [x, ank, z];
  const X = (d: number) => S * (c.half + d);
  const H = c.seat;
  const seated = seatedEnds(c, s);
  const hand = (hOut: Hand | null, hIn: Hand | null): [Hand | null, Hand | null] => (outer === 0 ? [hOut, hIn] : [hIn, hOut]);
  const feet = (fOut: Foot, fIn: Foot): [Foot, Foot] => (outer === 0 ? [fOut, fIn] : [fIn, fOut]);
  const grips = (gOut: number, gIn: number): [number, number] => (outer === 0 ? [gOut, gIn] : [gIn, gOut]);
  const frames: Frame[] = [seatFrame(0, c.pose, c.origin, s)];
  let t = 0;
  const dF = seated.feet, dH = seated.hands;
  // Seat-side hands and feet (mirrored across for the passenger's seat).
  const mirror = (v: V): V => [-v[0], v[1], v[2]];
  const seatFeet: [V, V] = S > 0 ? [dF[0], dF[1]] : [mirror(dF[1]), mirror(dF[0])];
  const seatHands: [V, V] = S > 0 ? [dH[0], dH[1]] : [mirror(dH[1]), mirror(dH[0])];
  // Across to the passenger's seat first, the driver's door blocked (ISSUES P49).
  if (S < 0) t = crossSeats(frames, c, s, t, false);
  const t0 = t;
  const pull = (a: number) => toV(doorPoint(c, S, ...innerHandle(c, S), a, new THREE.Vector3()));
  const edge = (a: number) => toV(doorPoint(c, S, ...doorEdge(c, S), a, new THREE.Vector3()));
  // The near hand to the pull, looking out.
  t = t0 + 0.32;
  frames.push(body(t, s, {
    hip: H, bend: -0.36, look: S * 0.45, nod: 0.25,
    hands: hand({ at: pull(0) }, { at: seatHands[1 - outer] }), grip: grips(c.doors ? 1 : 0, 0),
    feet: feet({ at: seatFeet[outer] }, { at: seatFeet[1 - outer] }),
  }));
  // Pushed open, the near leg up over the sill.
  t = t0 + 0.72;
  frames.push(body(t, s, {
    hip: [S * (Math.abs(H[0]) + 0.04), H[1] + 0.02, H[2]], yaw: S * 0.2, bend: -0.3, lean: -S * 0.15, look: S * 0.3, nod: 0.25,
    hands: hand({ at: pull(open * 0.85) }, { at: seatHands[1 - outer] }), grip: grips(c.doors ? 1 : 0, 0), door: open * 0.85,
    feet: feet({ at: [S * (c.half - 0.04), c.sill + 0.16, H[2] + 0.42] }, { at: seatFeet[1 - outer] }),
  }));
  // Down on the road; turned out on the seat's edge, a hand on the roof edge.
  const roof: Hand = { at: [S * (c.half - 0.02), c.top + 0.04, H[2] + 0.15], pole: [S * 0.4, -0.5, -0.4] };
  const push: Hand = S > 0 ? { at: c.wheel, pole: [0.3, -0.5, -0.8] } : { at: [H[0] * 0.6, H[1] + 0.05, H[2] + 0.05] };
  t = t0 + 1.0;
  frames.push(body(t, s, {
    hip: [S * (Math.abs(H[0]) + 0.1), H[1] + 0.04, H[2]], yaw: S * 0.4, bend: 0.2, lean: -S * 0.35, nod: 0.15, look: S * 0.1,
    hands: hand({ at: pull(open) }, push), grip: grips(c.doors ? 0.4 : 0, 0), door: open,
    feet: feet({ at: g(X(0.22), H[2] + 0.12), yaw: S * 0.5 }, { at: seatFeet[1 - outer] }),
  }));
  // Up off the seat and out, ducking under the roof.
  t = t0 + 1.36;
  frames.push(body(t, s, {
    hip: [X(0.1), Math.max(H[1] + 0.36, c.sill + 0.42), H[2] + 0.02], yaw: S * 0.15, bend: 0.45, lean: -S * 0.2, nod: 0.35,
    hands: hand(roof, push), door: open,
    feet: feet({ at: g(X(0.22), H[2] + 0.12), yaw: S * 0.4 }, { at: seatFeet[1 - outer] }),
  }));
  // Standing in the gap, the far leg up over the sill.
  t = t0 + 1.66;
  frames.push(body(t, s, {
    hip: [X(0.3), hipH - 0.08, H[2] - 0.02], yaw: S * 0.05, bend: 0.28, nod: 0.15,
    hands: hand(roof, null), door: open,
    feet: feet({ at: g(X(0.22), H[2] + 0.12), yaw: S * 0.3 }, { at: [S * (c.half - 0.05), c.sill + 0.17, H[2] + 0.3] }),
  }));
  // Both feet on the road.
  t = t0 + 1.92;
  frames.push(body(t, s, {
    hip: [X(0.4), hipH - 0.02, H[2] - 0.02], bend: 0.05,
    door: open,
    feet: feet({ at: g(X(0.5), H[2] - 0.1) }, { at: g(X(0.28), H[2] + 0.08) }),
  }));
  if (c.doors) {
    // A step back past the door's edge, turned to it, a hand on the top of its frame...
    t = t0 + 2.25;
    frames.push(body(t, s, {
      hip: [X(0.62), hipH - 0.02, c.z1 - 0.3], yaw: S * 0.45, bend: 0.05, look: S * 0.1,
      hands: hand({ at: edge(open) }, null), grip: grips(0.6, 0), door: open,
      feet: feet({ at: g(X(0.75), c.z1 - 0.38) }, { at: g(X(0.45), c.z1 - 0.16) }),
    }));
    // ...and it's pushed shut.
    t = t0 + 2.62;
    frames.push(body(t, s, {
      hip: [X(0.55), hipH - 0.02, c.z1 - 0.18], yaw: S * 0.15, bend: 0.12, look: -S * 0.1,
      hands: hand({ at: edge(0.25) }, null), grip: grips(1, 0), door: 0.25,
      feet: feet({ at: g(X(0.75), c.z1 - 0.38) }, { at: g(X(0.45), c.z1 - 0.16) }),
    }));
    t = t0 + 2.72;
    frames.push(body(t, s, {
      hip: [X(0.55), hipH - 0.02, c.z1 - 0.18], yaw: S * 0.1, bend: 0.08,
      hands: hand({ at: edge(0) }, null), grip: grips(0.3, 0), door: 0,
      feet: feet({ at: g(X(0.75), c.z1 - 0.38) }, { at: g(X(0.45), c.z1 - 0.16) }),
    }));
  }
  t += 0.35;
  const endX = X(0.6), endZ = c.doors ? c.z1 - 0.26 : H[2] - 0.05;
  frames.push(standFrame(t, endX, endZ, 0, s));
  const holds: Holds = (h, time, door, _vp, out) => {
    if (h !== outer) return false;
    if (time < t0 + 1.5) doorPoint(c, S, ...innerHandle(c, S), door, out);
    else doorPoint(c, S, ...doorEdge(c, S), door, out);
    return true;
  };
  return new Move('car-out', new Track(frames), s, c.doors ? holds : null, null, c.doors ? S : 0, { x: endX, z: endZ, yaw: 0 }, S);
}

// ---------- bikes and scooters ----------

export type CycleKind = 'bike' | 'ebike' | 'trike';

/** A bike's or scooter's rider: their feet origin (m, the vehicle's frame), the grips, and where a foot goes over. */
interface CycleSpot {
  origin: V;
  /** The grips (left one; the right mirrored). */
  grip: V;
  /** Where the right foot passes over or through the frame (the ankle), and where it's set down on the far side. */
  over: V;
  /** The far-side foot on the footboard (scooters) or the road (bikes) before sitting. */
  far: V;
  /** Leans onto the rider's foot at a stop (bikes and scooters; a three-wheeler stands up by itself). */
  leans: boolean;
}

function cycleSpot(kind: CycleKind, trikeSeat?: THREE.Vector3): CycleSpot {
  if (kind === 'bike') {
    const oz = BIKE.saddle[1];
    return { origin: [0, 0, oz], grip: [BIKE.gripX - 0.02, BIKE.grip[0], BIKE.grip[1]], over: [0.04, 0.5, 0.02], far: [-0.3, BODY.footH, -0.06], leans: true };
  }
  const o: V = kind === 'trike' && trikeSeat ? [trikeSeat.x, trikeSeat.y, trikeSeat.z] : [0, EBIKE_SEAT.y, EBIKE_SEAT.z];
  // As figures.ts ridePose has them about the rider: grips 1.25 up and 0.7 ahead, the footboard 0.42 up and 0.34 ahead.
  return {
    origin: o,
    grip: [0.3, o[1] + 1.25, o[2] + 0.7],
    over: [0.02, o[1] + 0.68, o[2] + 0.36],
    far: [-0.11, o[1] + 0.42 + BODY.footH, o[2] + 0.34],
    leans: kind !== 'trike',
  };
}

/** The seated pose (stopped, the left foot down: as Driver's footing has it once on; the pedals at `crank`), and the lean that goes with it. */
function cycleSeated(kind: CycleKind, s: number, footing: Footing | null, crank: number = BIKE.ready): Pose {
  const pose = { ...DRIVING };
  pose.mocap = undefined;
  pose.reach = undefined;
  if (kind === 'bike') pedalPose(pose, crank, s, footing ?? undefined);
  else ridePose(pose, s, footing ?? undefined);
  return pose;
}

/**
 * Getting on a bike or scooter standing still, from its left (ISSUES P29): hands on the bars (the
 * bike tipped a little towards the rider), the right leg through the frame or over the footboard,
 * sat, the left foot still on the road. `footing`: the stopped rider's footing to end in (Driver's).
 * `victim`: its rider, pulled off sideways first and thrown down.
 */
export function cycleOn(kind: CycleKind, from: Walker, s: number, footing: Footing | null, trikeSeat?: THREE.Vector3, victim?: { pose: Pose; scale: number }): Move {
  const c = cycleSpot(kind, trikeSeat), O = c.origin;
  const hipH = BODY.hipY * s, ank = BODY.footH * s;
  const g = (x: number, z: number): V => [x, ank, z];
  const lean = (a: number) => (c.leans ? a : 0);
  const frames: Frame[] = [walkerFrame(0, from, s)];
  let t = 0;
  const v = victim ? cycleVictim(kind, c, victim.pose, victim.scale) : null;
  if (v) {
    // Hands on their shoulder and arm, and off they're pulled.
    t = 0.32;
    frames.push(body(t, s, {
      hip: [0.5, hipH - 0.03, O[2] - 0.05], yaw: -0.6, bend: 0.15, look: -0.1,
      hands: [{ at: [0.25, 1.3 * s, O[2] + 0.1] }, { at: [0.2, 1.25 * s, O[2]] }], grip: [1, 1], tip: from.tip,
      feet: [{ at: g(0.62, O[2] - 0.15) }, { at: g(0.4, O[2] + 0.02) }],
    }));
    t = 0.62;
    frames.push(body(t, s, {
      hip: [0.68, hipH - 0.02, O[2] - 0.28], yaw: -0.4, bend: 0.05, pitch: -0.05,
      hands: [{ at: [0.62, 1.2 * s, O[2] - 0.15] }, { at: [0.55, 1.15 * s, O[2] - 0.2] }], grip: [1, 1], tip: lean(-0.03),
      feet: [{ at: g(0.8, O[2] - 0.42) }, { at: g(0.5, O[2] - 0.12) }],
    }));
    t = 0.9;
    frames.push(body(t, s, {
      hip: [0.5, hipH - 0.02, O[2] + 0.05], yaw: -0.2,
      feet: [{ at: g(0.6, O[2] - 0.1) }, { at: g(0.4, O[2] + 0.12) }],
    }));
  }
  // Hands on the grips, turned to it, the bike tipped towards the rider.
  t += 0.36;
  const on = mount(frames, t, kind, c, s, footing);
  const move = new Move('cycle-on', new Track(frames), s, v ? cycleHolds(v) : null, v, 0, null, 1);
  move.stand = on.stand;
  return move;
}

/**
 * Getting on from standing at the left of the bars (`t`: when they have hold of them): the bike
 * tipped towards the rider, the right leg up and through the frame or over the footboard, down on
 * the far side, a shared bike's kickstand flicked up with the left heel (`flick`; without, it
 * swings up as they sit), sat with the left foot still down (`footing`). Returns when they're sat,
 * and when the kickstand goes up (a shared bike).
 */
function mount(frames: Frame[], t: number, kind: CycleKind, c: CycleSpot, s: number, footing: Footing | null, crank: number = BIKE.ready, flick = true): { end: number; stand: Move['stand'] } {
  const O = c.origin, hipH = BODY.hipY * s, ank = BODY.footH * s;
  const g = (x: number, z: number): V => [x, ank, z];
  const lean = (a: number) => (c.leans ? a : 0);
  const grips = cycleGrips(c);
  frames.push(body(t, s, {
    hip: [0.4, hipH - 0.04, O[2] + 0.06], yaw: -0.35, bend: 0.3, nod: 0.1,
    hands: grips, tip: lean(-0.1),
    feet: [{ at: g(0.42, O[2] - 0.02) }, { at: g(0.26, O[2] + 0.16) }],
  }));
  // The right leg up and through.
  t += 0.36;
  frames.push(body(t, s, {
    hip: [0.3, hipH - 0.06, O[2] + 0.04], yaw: -0.2, bend: 0.3, pitch: 0.05,
    hands: grips, tip: lean(-0.14),
    feet: [{ at: g(0.42, O[2] - 0.02) }, { at: c.over, pole: [-0.2, 0.3, 1] }],
  }));
  // Down on the far side, standing over the frame.
  t += 0.26;
  const over = (at: number, left: Foot) => body(at, s, {
    hip: [0.12, Math.max(hipH - 0.05, c.far[1] + 0.72 * s), O[2] + 0.04], yaw: -0.05, bend: 0.25,
    hands: grips, tip: lean(-0.06),
    feet: [left, { at: c.far }],
  });
  frames.push(over(t, { at: g(0.4, O[2] + 0.02) }));
  let stand: Move['stand'] = null;
  if (kind === 'bike' && flick) {
    // The left heel back against the kickstand's foot, and a flick back and up: it swings up.
    t += 0.16;
    frames.push(over(t, { at: [STAND.pivot.x + STAND.down.x + 0.05, ank + 0.02, STAND.pivot.z + STAND.down.z + 0.05], pole: [0.3, 0.4, 1] }));
    stand = { t0: t, t1: t + 0.14, to: 1 };
    t += 0.16;
    frames.push(over(t, { at: [STAND.pivot.x + 0.12, ank + 0.1, STAND.pivot.z + STAND.up.z * 0.6], pole: [0.3, 0.2, 1], toe: 0.3 }));
  } else if (kind === 'bike') stand = { t0: t, t1: t + 0.3, to: 1 };
  // Sat, the left foot still down.
  t += 0.32;
  const seat = cycleSeated(kind, s, footing, crank);
  frames.push(seatFrame(t, seat, O, s, lean(footing?.roll ?? 0)));
  return { end: t, stand };
}

/** Both hands round the grips (the left one's elbow out, the right's down). */
const cycleGrips = (c: CycleSpot): [Hand, Hand] => [{ at: c.grip, pole: [0.5, -0.6, -0.4] }, { at: [-c.grip[0], c.grip[1], c.grip[2]], pole: [-0.2, -0.8, -0.5] }];

/** The hands on the rider being pulled off: the near shoulder and upper arm. */
function cycleHolds(v: Victim): Holds {
  return (h, _time, _door, vp, out) => {
    if (!vp?.mocap) return false;
    shoulder(vp.mocap, 1, out).multiplyScalar(v.scale);
    if (h === 1) out.y -= 0.12;
    return true;
  };
}

/** A rider sat (stopped), startled, pulled off to the left over the frame, let go. */
function cycleVictim(kind: CycleKind, c: CycleSpot, seated: Pose, s: number): Victim {
  const O = c.origin, hipH = BODY.hipY * s, ank = BODY.footH * s;
  const g = (x: number, z: number): V => [x, ank, z];
  const frames = [seatFrame(0, seated, O, s, c.leans ? -0.08 : 0), seatFrame(0.2, seated, O, s, c.leans ? -0.08 : 0)];
  frames.push(body(0.42, s, {
    hip: [0.2, Math.max(hipH * 0.9, O[1] + BODY.hipY * s + 0.02), O[2] - 0.05], yaw: 0.7, bend: 0.1, roll: -0.2, look: 0.4,
    hands: [{ at: [0.45, 1.2 * s, O[2] + 0.2] }, { at: [0.2, 1.15 * s, O[2] + 0.35] }],
    feet: [{ at: g(0.42, O[2] + 0.1) }, { at: [0.05, kind === 'bike' ? 0.55 : O[1] + 0.7, O[2] + 0.3] }],
  }));
  frames.push(body(0.6, s, {
    hip: [0.55, hipH * 0.85, O[2] - 0.3], yaw: 1.0, bend: 0.35, roll: -0.25, nod: 0.2,
    hands: [{ at: [0.8, 0.9 * s, O[2] - 0.3] }, { at: [0.7, 0.95 * s, O[2] - 0.5] }],
    feet: [{ at: g(0.6, O[2] - 0.05) }, { at: [0.3, 0.35, O[2] + 0.15] }],
  }));
  return { track: new Track(frames), scale: s, letGo: 0.6, fling: new THREE.Vector3(1.7, 0.4, -1.2) };
}

/**
 * Getting off a bike or scooter standing still, to its left (ISSUES P29): up off the seat onto the
 * left foot, the right leg back through, standing beside it holding the bars, then letting go.
 */
export function cycleOff(kind: CycleKind, s: number, footing: Footing | null, trikeSeat?: THREE.Vector3): Move {
  const c = cycleSpot(kind, trikeSeat), O = c.origin;
  const hipH = BODY.hipY * s, ank = BODY.footH * s;
  const g = (x: number, z: number): V => [x, ank, z];
  const lean = (a: number) => (c.leans ? a : 0);
  const grips = cycleGrips(c);
  const seat = cycleSeated(kind, s, footing);
  const frames: Frame[] = [seatFrame(0, seat, O, s, lean(footing?.roll ?? 0))];
  // Up off the seat onto the left foot, the right foot down on the far side.
  frames.push(body(0.34, s, {
    hip: [0.1, Math.max(hipH - 0.05, c.far[1] + 0.72 * s), O[2] + 0.04], yaw: -0.05, bend: 0.25,
    hands: grips, tip: lean(-0.07),
    feet: [{ at: g(0.36, O[2] + 0.1) }, { at: c.far }],
  }));
  // The right leg back through.
  frames.push(body(0.66, s, {
    hip: [0.3, hipH - 0.06, O[2] + 0.04], yaw: -0.2, bend: 0.3,
    hands: grips, tip: lean(-0.12),
    feet: [{ at: g(0.4, O[2] + 0.06) }, { at: c.over, pole: [-0.2, 0.3, 1] }],
  }));
  // Beside it on both feet, the bars still held, the bike stood up.
  const beside = (at: number, left: Foot) => body(at, s, {
    hip: [0.42, hipH - 0.03, O[2] + 0.02], yaw: -0.3, bend: 0.25,
    hands: grips, tip: lean(-0.04),
    feet: [left, { at: g(0.26, O[2] + 0.14) }],
  });
  frames.push(beside(0.92, { at: g(0.44, O[2] - 0.02) }));
  // A shared bike: the left foot back onto the kickstand's tab, and it's pushed down to the road.
  const bike = kind === 'bike', k = bike ? 0.34 : 0;
  if (bike) {
    const tab = STAND.pivot.clone().addScaledVector(STAND.up, 0.55);
    frames.push(beside(1.06, { at: [tab.x + 0.06, tab.y + ank * 0.6, tab.z + 0.02], pole: [0.6, 0.3, 1], toe: 0.2 }));
    frames.push(beside(1.24, { at: [STAND.pivot.x + STAND.down.x + 0.08, ank, STAND.pivot.z + STAND.down.z + 0.06], pole: [0.6, 0.4, 1] }));
  }
  // Letting go, and standing back from it.
  const endX = 0.55, endZ = O[2] + 0.02;
  frames.push(body(1.15 + k, s, {
    hip: [0.48, hipH - 0.02, O[2] + 0.02], yaw: -0.15, bend: 0.08,
    hands: [grips[0], null], tip: 0,
    feet: [{ at: g(0.6, O[2] - 0.05) }, { at: g(0.4, O[2] + 0.12) }],
  }));
  frames.push(standFrame(1.45 + k, endX, endZ, 0, s));
  const move = new Move('cycle-off', new Track(frames), s, null, null, 0, { x: endX, z: endZ, yaw: 0 }, 1);
  if (bike) move.stand = { t0: 1.08, t1: 1.24, to: 0 };
  return move;
}


// ---------- picking a fallen bike or scooter up ----------

/**
 * What the hands take hold of to lift a fallen bike or scooter (m, its frame stood up): the grip
 * that's uppermost (its right, lying over to its left) and the saddle (a scooter: the rack behind
 * it), and how long the lift takes (a scooter weighs five times what a bike does).
 */
const LIFT: Record<'bike' | 'ebike', { bar: V; seat: V; time: number }> = {
  bike: { bar: [-(BIKE.gripX - 0.02), BIKE.grip[0], BIKE.grip[1]], seat: [0, BIKE.saddle[0] + 0.02, BIKE.saddle[1] - 0.06], time: 1 },
  ebike: { bar: [-0.3, 1.17, 0.38], seat: [0, 0.88, -0.66], time: 1.45 },
};

/** A point on a bike or scooter (its frame, stood up) where it is leant over by `tip` (lying down: lieLift raises it off its bars). */
function tipped(p: V, tip: number, out: THREE.Vector3): THREE.Vector3 {
  const c = Math.cos(tip), sn = Math.sin(tip);
  return out.set(p[0] * c - p[1] * sn, p[0] * sn + p[1] * c + lieLift(tip), p[2]);
}

/** The joints swapped left for right (MOCAP_BONES). */
const PAIRS = [[BONE.upperL, BONE.upperR], [BONE.foreL, BONE.foreR], [BONE.handL, BONE.handR], [BONE.thighL, BONE.thighR], [BONE.shinL, BONE.shinR], [BONE.footL, BONE.footR]];

/** A moment mirrored left for right (the vehicle's x): the body, its reach, its holds and the lean. */
function mirror(f: Frame): Frame {
  const mp = f.mp;
  mp.hip.x = -mp.hip.x;
  // Each joint's turn reflected in the vehicle's middle (it's an absolute turn): (x, y, z, w) to (x, -y, -z, w).
  for (const q of mp.q) q.set(q.x, -q.y, -q.z, q.w);
  for (const [a, b] of PAIRS) {
    qa.copy(mp.q[a]);
    mp.q[a].copy(mp.q[b]);
    mp.q[b].copy(qa);
  }
  for (const k of LIMBS) {
    const l = f.reach[k];
    l.at.x = -l.at.x;
    l.pole.x = -l.pole.x;
  }
  for (const [a, b] of [['handL', 'handR'], ['footL', 'footR']] as const) {
    const ra = f.reach[a], rb = f.reach[b];
    va.copy(ra.at); ra.at.copy(rb.at); rb.at.copy(va);
    va.copy(ra.pole); ra.pole.copy(rb.pole); rb.pole.copy(va);
    const w = ra.w; ra.w = rb.w; rb.w = w;
  }
  const g = f.grip[0];
  f.grip[0] = f.grip[1];
  f.grip[1] = g;
  f.tip = -f.tip;
  return f;
}

/**
 * Where someone stands to lift a fallen bike or scooter lying over by `lie` (rad, its roll: +
 * over to its right; m, its frame): on the side its saddle and bars point to, just beyond them,
 * between the two, facing it.
 */
export function liftSpot(kind: 'bike' | 'ebike', lie: number): { x: number; z: number; yaw: number } {
  const L = LIFT[kind], T = -Math.abs(lie), S = lie > 0 ? -1 : 1;
  const x = Math.max(tipped(L.bar, T, va).x, tipped(L.seat, T, vb).x) + 0.45;
  return { x: S * x, z: (L.bar[2] + L.seat[2]) / 2, yaw: -S * Math.PI / 2 };
}

/**
 * Picking up a bike or scooter that lies on its side (`lie`: its roll, + over to its right; ISSUES
 * P32), and getting on: walk round to where the saddle and bars point, crouch and take hold of the
 * uppermost grip and the saddle (a scooter: its rack), take the weight and lift it on its tyres,
 * stepping in under it as it comes up (a scooter slower, the back kept straighter), turn to the bars
 * and get on as cycleOn does. Lying over to its right, it's lifted from that side the same way
 * mirrored, the rider getting on from the right and then putting the left foot down.
 */
export function cycleLift(kind: 'bike' | 'ebike', from: Walker, s: number, footing: Footing | null, lie: number): Move {
  const c = cycleSpot(kind), O = c.origin, L = LIFT[kind], T = -Math.abs(lie), right = lie > 0;
  const hipH = BODY.hipY * s, ank = BODY.footH * s;
  const g = (x: number, z: number): V => [x, ank, z];
  const spot = liftSpot(kind, -Math.abs(lie)), xs = spot.x, zm = spot.z, k = L.time;
  const heavy = kind === 'ebike';
  const at = (p: V, tip: number): V => tipped(p, tip, va).toArray() as V;
  // Facing the bike across it (to its right): the left hand to the front, on the bars.
  const across = -Math.PI / 2;
  const frames: Frame[] = [];
  // Crouched beside it, reaching for the bars and the saddle.
  let t = 0.42;
  frames.push(body(t, s, {
    hip: [xs + 0.1, hipH * (heavy ? 0.74 : 0.7), zm], yaw: across, bend: heavy ? 0.7 : 0.85, nod: 0.3,
    hands: [{ at: at(L.bar, T), pole: [0.3, -0.5, 0.6] }, { at: at(L.seat, T), pole: [0.3, -0.5, -0.6] }], grip: [0.6, 0.6], tip: T,
    feet: [{ at: g(xs + 0.1, zm + 0.17), pole: [-1, 0.6, 0.3] }, { at: g(xs + 0.14, zm - 0.18), pole: [-1, 0.6, -0.3] }],
  }));
  // Hold of it, the weight taken.
  t += 0.22 * k;
  frames.push(body(t, s, {
    hip: [xs + 0.12, hipH * (heavy ? 0.71 : 0.68), zm], yaw: across, bend: heavy ? 0.65 : 0.8, nod: 0.2,
    hands: [{ at: at(L.bar, T) }, { at: at(L.seat, T) }], grip: [1, 1], tip: T,
    feet: [{ at: g(xs + 0.1, zm + 0.17), pole: [-1, 0.6, 0.3] }, { at: g(xs + 0.14, zm - 0.18), pole: [-1, 0.6, -0.3] }],
  }));
  // Halfway up, a step in under it.
  const T1 = T * 0.55, x1 = Math.max(tipped(L.bar, T1, va).x, tipped(L.seat, T1, vb).x) + 0.42;
  t += 0.42 * k;
  frames.push(body(t, s, {
    hip: [x1 + 0.06, hipH * 0.86, zm], yaw: across + 0.15, bend: heavy ? 0.42 : 0.5, nod: 0.1,
    hands: [{ at: at(L.bar, T1) }, { at: at(L.seat, T1) }], grip: [1, 1], tip: T1,
    feet: [{ at: g(x1 + 0.02, zm + 0.2), pole: [-1, 0.5, 0.4] }, { at: g(xs + 0.12, zm - 0.18), pole: [-1, 0.6, -0.3] }],
  }));
  // Nearly up, standing beside it, turning to the bars.
  const T2 = T * 0.16;
  t += 0.36 * k;
  frames.push(body(t, s, {
    hip: [0.56, hipH * 0.97, zm + 0.04], yaw: -1.05, bend: 0.3,
    hands: [{ at: at(L.bar, T2) }, { at: at(L.seat, T2) }], grip: [1, 1], tip: T2,
    feet: [{ at: g(0.6, zm + 0.2) }, { at: g(0.66, zm - 0.18) }],
  }));
  // The right hand from the saddle to its grip, and on as getting on. (Mirrored, sat with both
  // feet up, on the pedals as they stand: the cranks half a turn round, mirrored, are where they are.)
  t += 0.34;
  // (Mirrored, the left heel would be on the wrong side for the kickstand: it just goes up.)
  const on = mount(frames, t, kind, c, s, right ? null : footing, right ? BIKE.ready + Math.PI : BIKE.ready, !right), end = on.end;
  const holds: Holds = (h, _time, _door, _vp, out, tip) => {
    // (Mirrored, the hands are swapped and the lean turned the other way.)
    const hand = right ? 1 - h : h, lean = right ? -tip : tip;
    tipped(hand === 0 ? L.bar : L.seat, lean, out);
    if (right) out.x = -out.x;
    return true;
  };
  if (right) {
    frames.forEach(mirror);
    // Sat from the right, the right foot down: over onto the left one, as the rider stops with.
    frames.push(seatFrame(end + 0.42, cycleSeated(kind, s, footing), O, s, footing?.roll ?? 0));
  }
  frames.unshift(walkerFrame(0, from, s));
  const move = new Move('cycle-on', new Track(frames), s, holds, null, 0, null, 1);
  move.stand = on.stand;
  return move;
}

// ---------- where a move starts ----------

/** Where someone stands to get in (m, the vehicle's frame, facing along it): beside the car's front door on side `side`, or beside a bike's or scooter's seat on its left. */
export function startSpot(kind: 'car' | CycleKind, model: number, side: number, trikeSeat?: THREE.Vector3): { x: number; z: number; yaw: number } {
  if (kind === 'car') {
    const c = carSpot(model, side);
    return { x: side * (c.half + 0.45), z: c.doors ? c.z1 - 0.12 : c.seat[2] - 0.1, yaw: 0 };
  }
  const c = cycleSpot(kind, trikeSeat);
  return { x: 0.45, z: c.origin[2] + 0.02, yaw: 0 };
}

/** Someone standing at ease at (x, z) facing `yaw` (m, rad, the vehicle's frame). */
export function standing(x: number, z: number, yaw: number): Walker {
  const mp = newMocapPose();
  mocapClip('cmu_wait')?.sample(0, mp);
  return { mp, bend: 0, nod: 0, x, z, yaw };
}

// ---------- a bus (ISSUES P49) ----------

/** In a bus's frame (m): the front door's middle along it, the step up by it (its sill's outer edge), the aisle's line. */
const DOOR_Z = BUS.frontDoor, OFF_Z = BUS.middleDoor, SILL_X = -(BUS.hw - 0.12), AISLE_X = -0.12;
/** Where someone stands in the road to step up into the front door, and faces. */
export const BUS_DOOR_SPOT = { x: -(BUS.hw + 0.42), z: DOOR_Z, yaw: Math.PI / 2 };

/** Where in a bus someone ends up: sat (hips at `hip`, sat as `pose`), or standing with the feet at `hip` facing `face`. */
export interface BusPlace { hip: V; pose: Pose | null; face: number }

/** Walking from where the feet are along to (x, z) on a floor at y: a step every 0.55 m or so, the feet either side of the line. Adds frames from `t`, returns the end. */
function strideTo(frames: Frame[], s: number, t: number, feet: [V, V], x: number, z: number, y: number, lead: 0 | 1, bend = 0.06): { t: number; lead: 0 | 1 } {
  const mx = (feet[0][0] + feet[1][0]) / 2, mz = (feet[0][2] + feet[1][2]) / 2;
  const dx = x - mx, dz = z - mz, L = Math.hypot(dx, dz);
  if (L < 0.05) return { t, lead };
  const yaw = Math.atan2(dx, dz), lx = Math.cos(yaw), lz = -Math.sin(yaw), hipH = BODY.hipY * s, ank = BODY.footH * s;
  const n = Math.max(1, Math.ceil(L / 0.55));
  for (let k = 1; k <= n; k++) {
    const u = k / n, cx = mx + dx * u, cz = mz + dz * u;
    // The stepping foot out ahead of the hips, the other where it was.
    const side = lead === 0 ? 1 : -1, ahead = k === n ? 0 : 0.2;
    feet[lead] = [cx + (dx / L) * ahead + lx * side * 0.1, y + ank, cz + (dz / L) * ahead + lz * side * 0.1];
    t += 0.36;
    frames.push(body(t, s, { hip: [cx - (dx / L) * 0.05, y + hipH - 0.03, cz - (dz / L) * 0.05], yaw, bend, feet: [{ at: feet[0] }, { at: feet[1] }] }));
    lead = (1 - lead) as 0 | 1;
  }
  // The trailing foot brought up beside the other.
  const side = lead === 0 ? 1 : -1;
  feet[lead] = [x + lx * side * 0.1, y + ank, z + lz * side * 0.1];
  t += 0.3;
  frames.push(body(t, s, { hip: [x, y + hipH - 0.02, z], yaw, bend: bend * 0.5, feet: [{ at: feet[0] }, { at: feet[1] }] }));
  return { t, lead: (1 - lead) as 0 | 1 };
}

/** From standing in the aisle beside a seat: turned and sat down in it. */
function sitInto(frames: Frame[], s: number, t: number, feet: [V, V], place: BusPlace, floor: number): number {
  const H = place.hip, ank = BODY.footH * s;
  // Turned to face along the bus beside it, lowered onto its front edge, then sat back.
  t += 0.35;
  frames.push(body(t, s, { hip: [(H[0] + AISLE_X) / 2, H[1] + 0.12, H[2] + 0.12], yaw: -0.3 * Math.sign(H[0] - AISLE_X), bend: 0.35, nod: 0.1, feet: [{ at: [H[0] + 0.1, floor + ank, H[2] + 0.38] }, { at: [H[0] - 0.1, floor + ank, H[2] + 0.36] }] }));
  t += 0.35;
  frames.push(seatFrame(t, place.pose!, [H[0], H[1] - BODY.hipY, H[2]], s));
  void feet;
  return t;
}

/** The floor's height under a point along a bus (the low floor, the raised one at the back, the pod over the front wheel). */
const busFloor = (z: number) => (z < -1.95 ? 0.62 : BUS.floor);

/**
 * Getting on a bus by its front door (ISSUES P49), from as the walker stands by it: a hand on the
 * door's pole, a step up onto the low floor, in past the fare box, down the aisle, and sat in `place`
 * (or stood there holding on).
 */
export function busOn(from: Walker, s: number, place: BusPlace): Move {
  const frames: Frame[] = [walkerFrame(0, from, s)];
  const hipH = BODY.hipY * s, ank = BODY.footH * s, F = BUS.floor;
  const pole: Hand = { at: [-(BUS.hw - 0.08), 1.25, DOOR_Z - 0.5], pole: [0.3, -0.6, 0.6] };
  // A hand on the pole, the leading foot up on the step.
  let feet: [V, V] = [[SILL_X + 0.05, F + ank, DOOR_Z + 0.12], [BUS_DOOR_SPOT.x - 0.05, ank, DOOR_Z - 0.12]];
  frames.push(body(0.4, s, { hip: [-(BUS.hw + 0.12), hipH + 0.05, DOOR_Z], yaw: Math.PI / 2, bend: 0.18, nod: 0.15, hands: [null, pole], grip: [0, 1], feet: [{ at: feet[0] }, { at: feet[1] }] }));
  // Up and in, the other foot after.
  feet = [[SILL_X + 0.05, F + ank, DOOR_Z + 0.12], [SILL_X + 0.4, F + ank, DOOR_Z - 0.1]];
  frames.push(body(0.8, s, { hip: [SILL_X + 0.28, F + hipH - 0.02, DOOR_Z], yaw: Math.PI / 2 + 0.4, bend: 0.1, hands: [null, pole], grip: [0, 0.6], feet: [{ at: feet[0] }, { at: feet[1] }] }));
  let t = 0.8, lead: 0 | 1 = 0;
  const H = place.hip, seated = !!place.pose;
  // Down the aisle to beside the seat (the seat's row, from the aisle), or to the standing place.
  const endX = seated ? AISLE_X : H[0], endZ = seated ? H[2] + 0.35 : H[2];
  ({ t, lead } = strideTo(frames, s, t, feet, AISLE_X, Math.min(DOOR_Z - 0.6, endZ + 0.6), F, lead));
  ({ t, lead } = strideTo(frames, s, t, feet, endX, endZ, busFloor(endZ), lead));
  if (seated) t = sitInto(frames, s, t, feet, place, busFloor(H[2]));
  else {
    t += 0.4;
    frames.push(standFrame(t, H[0], H[2], place.face, s, H[1]));
  }
  return new Move('bus-on', new Track(frames), s, null, null, 0, null, 1);
}

/** Getting off by the front door (ISSUES P49): up out of `place`, along the aisle, down the step, a pace out from the bus. */
export function busOff(s: number, place: BusPlace): Move {
  const H = place.hip, ank = BODY.footH * s, F = BUS.floor, hipH = BODY.hipY * s;
  const frames: Frame[] = [];
  let t = 0;
  const floor = busFloor(H[2]);
  let feet: [V, V];
  if (place.pose) {
    frames.push(seatFrame(0, place.pose, [H[0], H[1] - BODY.hipY, H[2]], s));
    // Up out of the seat into the aisle.
    feet = [[AISLE_X + 0.1, floor + ank, H[2] + 0.35], [AISLE_X - 0.1, floor + ank, H[2] + 0.3]];
    t = 0.45;
    frames.push(body(t, s, { hip: [(H[0] + AISLE_X) / 2, H[1] + 0.15, H[2] + 0.15], yaw: 0, bend: 0.4, nod: 0.1, feet: [{ at: feet[0] }, { at: feet[1] }] }));
    t += 0.35;
    frames.push(body(t, s, { hip: [AISLE_X, floor + hipH - 0.02, H[2] + 0.3], yaw: 0, bend: 0.05, feet: [{ at: feet[0] }, { at: feet[1] }] }));
  } else {
    frames.push(standFrame(0, H[0], H[2], place.face, s, H[1]));
    feet = [[H[0] + 0.1, H[1] + ank, H[2]], [H[0] - 0.1, H[1] + ank, H[2]]];
  }
  let lead: 0 | 1 = 1;
  // Off by the middle door, as everyone gets off a Suzhou bus (front door on, middle door off; ISSUES P49), from
  // whichever side of it they sat; the floor's low there.
  const side = H[2] >= OFF_Z ? 1 : -1;
  ({ t, lead } = strideTo(frames, s, t, feet, AISLE_X, OFF_Z + side * 0.55, busFloor(OFF_Z), lead));
  ({ t, lead } = strideTo(frames, s, t, feet, SILL_X + 0.3, OFF_Z, F, lead));
  // A hand on the pole, down the step, and a pace out.
  const pole: Hand = { at: [-(BUS.hw - 0.08), 1.25, OFF_Z + 0.5], pole: [0.3, -0.6, 0.6] };
  t += 0.4;
  feet = [[BUS_DOOR_SPOT.x - 0.1, ank, OFF_Z + 0.12], feet[1]];
  frames.push(body(t, s, { hip: [-(BUS.hw + 0.05), hipH + 0.05, OFF_Z], yaw: -Math.PI / 2, bend: 0.15, nod: 0.15, hands: [null, pole], grip: [0, 1], feet: [{ at: feet[0] }, { at: feet[1] }] }));
  // A pace out, turned to go on along the kerb the way the bus faces.
  t += 0.5;
  const endX = BUS_DOOR_SPOT.x - 0.4, endYaw = -0.5;
  frames.push(standFrame(t, endX, OFF_Z + 0.15, endYaw, s));
  return new Move('bus-off', new Track(frames), s, null, null, 0, { x: endX, z: OFF_Z + 0.15, yaw: endYaw }, 1);
}

/**
 * Taking a bus (ISSUES P49): up the step by the front door, across to the driver, hauled up out of
 * the seat by the collar and shoved out of the door, and sat down at the wheel. `victim`: the driver as sat.
 */
export function busJack(from: Walker, s: number, victim: { scale: number; pose: Pose }): Move {
  const frames: Frame[] = [walkerFrame(0, from, s)];
  const hipH = BODY.hipY * s, ank = BODY.footH * s, F = BUS.floor, D: V = [BUS_DRIVER.x, BUS_DRIVER.y, BUS_DRIVER.z];
  const pole: Hand = { at: [-(BUS.hw - 0.08), 1.25, DOOR_Z - 0.5], pole: [0.3, -0.6, 0.6] };
  frames.push(body(0.3, s, { hip: [-(BUS.hw + 0.1), hipH + 0.05, DOOR_Z], yaw: Math.PI / 2, bend: 0.2, nod: 0.15, hands: [null, pole], grip: [0, 1], feet: [{ at: [SILL_X + 0.05, F + ank, DOOR_Z + 0.12] }, { at: [BUS_DOOR_SPOT.x - 0.05, ank, DOOR_Z - 0.12] }] }));
  // In and straight across at the driver, hands on the collar.
  const collar = (k: number): V => [D[0] - 0.05 * k, D[1] + 0.48 + 0.1 * k, D[2] + 0.02];
  frames.push(body(0.62, s, { hip: [SILL_X + 0.35, F + hipH - 0.02, DOOR_Z + 0.05], yaw: Math.PI / 2 + 0.25, bend: 0.2, look: 0.2, feet: [{ at: [SILL_X + 0.45, F + ank, DOOR_Z + 0.2] }, { at: [SILL_X + 0.2, F + ank, DOOR_Z - 0.1] }] }));
  frames.push(body(0.95, s, { hip: [0.0, F + hipH - 0.05, D[2] - 0.1], yaw: Math.PI / 2 + 0.3, bend: 0.4, nod: 0.15, hands: [{ at: collar(0) }, { at: [D[0] - 0.12, D[1] + 0.35, D[2] - 0.1] }], feet: [{ at: [0.05, F + ank, D[2] + 0.12] }, { at: [-0.25, F + ank, D[2] - 0.3] }] }));
  // Hauled up and round, and flung out of the door.
  frames.push(body(1.3, s, { hip: [-0.25, F + hipH - 0.04, D[2] - 0.3], yaw: -Math.PI / 2 + 0.6, bend: 0.2, look: -0.3, hands: [{ at: [0.15, F + 1.15, D[2] - 0.2] }, { at: [0.1, F + 1.0, D[2] - 0.45] }], feet: [{ at: [-0.1, F + ank, D[2] - 0.05] }, { at: [-0.45, F + ank, D[2] - 0.5] }] }));
  frames.push(body(1.6, s, { hip: [-0.45, F + hipH - 0.06, D[2] - 0.45], yaw: -Math.PI / 2 + 0.2, bend: 0.25, hands: [{ at: [-0.95, F + 1.0, DOOR_Z] }, { at: [-0.9, F + 0.9, DOOR_Z - 0.25] }], feet: [{ at: [-0.3, F + ank, D[2] - 0.25] }, { at: [-0.65, F + ank, DOOR_Z - 0.1] }] }));
  // Round to the seat and down behind the wheel.
  frames.push(body(2.0, s, { hip: [0.25, F + hipH - 0.04, D[2] - 0.1], yaw: Math.PI / 2 + 0.8, bend: 0.15, feet: [{ at: [0.35, F + ank, D[2] + 0.1] }, { at: [0.1, F + ank, D[2] - 0.2] }] }));
  frames.push(body(2.35, s, { hip: [D[0] - 0.12, D[1] + 0.12, D[2] - 0.05], yaw: 0.6, bend: 0.3, feet: [{ at: [D[0] + 0.05, F + ank, D[2] + 0.4] }, { at: [D[0] - 0.25, F + ank, D[2] + 0.25] }] }));
  frames.push(seatFrame(2.7, DRIVING_CAB, [D[0], D[1] - BODY.hipY, D[2]], s));
  // The driver: sat, startled, hauled up and round, out of the door.
  const vs = victim.scale, vh = BODY.hipY * vs, vank = BODY.footH * vs;
  const vf = [seatFrame(0, victim.pose, [D[0], D[1] - BODY.hipY, D[2]], vs), seatFrame(0.7, victim.pose, [D[0], D[1] - BODY.hipY, D[2]], vs)];
  vf.push(body(0.95, vs, { hip: [D[0], D[1] + 0.05, D[2]], yaw: -0.5, bend: -0.1, look: -0.5, hands: [{ at: [D[0] + 0.05, D[1] + 0.55, D[2] + 0.25] }, { at: [D[0] - 0.15, D[1] + 0.5, D[2] + 0.3] }], feet: [{ at: [D[0] + 0.1, F + vank, D[2] + 0.45] }, { at: [D[0] - 0.1, F + vank, D[2] + 0.45] }] }));
  vf.push(body(1.3, vs, { hip: [0.1, F + vh - 0.1, D[2] - 0.2], yaw: -Math.PI / 2 + 0.4, bend: 0.35, nod: 0.3, feet: [{ at: [0.25, F + vank, D[2] - 0.05] }, { at: [-0.1, F + vank, D[2] - 0.3] }] }));
  vf.push(body(1.6, vs, { hip: [-0.85, F + vh - 0.15, DOOR_Z - 0.05], yaw: -Math.PI / 2, bend: 0.5, nod: 0.3, roll: 0.2, feet: [{ at: [-0.6, F + vank, DOOR_Z] }, { at: [-1.05, F + vank, DOOR_Z - 0.2] }] }));
  const v: Victim = { track: new Track(vf), scale: vs, letGo: 1.6, fling: new THREE.Vector3(-2.6, 0.6, -0.2) };
  return new Move('bus-on', new Track(frames), s, null, v, 0, null, 1);
}
