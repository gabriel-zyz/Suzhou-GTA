import * as THREE from 'three';
import { BODY, HEAD_Y, SHIN, SHOULDER_Y, THIGH } from './body';
import { BONE, blendMocap, mocapClip, newMocapPose, type MocapPose } from './mocap';
import { STANDING, type Look, type Pose } from './figures';
import { CHARACTERS } from './characters';
import { carTops, TOP_SAMPLES } from '../vehicles/cars';
import { VehicleType, isCycle } from '../vehicles/models';
import type { Mover } from '../vehicles/fleet';
import { WATER_LEVEL } from '../world/terrain';

// Someone knocked off their feet (ISSUES P25): by a car, thrown off a scooter, pulled out of a car,
// jumping out of a moving one. The body goes limp, as GTA's do: fifteen points (hips, neck, head,
// shoulders, elbows, hands, hip joints, knees, ankles) joined by fixed lengths, the trunk a rigid
// box, the knees and elbows bending only their own way, falling under gravity, sliding to a stop
// on the ground, stopped by walls and posts, and pushed by the cars they're hit by: hit at speed,
// the legs go with the bumper and the body folds over onto the bonnet, then slides off as the car
// slows. Once it has lain still a moment, the figure takes over from where it lies, by the clip of
// getting up off the ground (mocap.ts), and stands. The joints' turns for the figure (MocapPose)
// come from the points, so the body bends exactly as they lie.

/**
 * Whether a knock at `dv` m/s (the speed it sends someone off at) leaves them lying there, too hurt to
 * get up (ISSUES P39): never under 9 m/s (about 32 km/h), more and more likely to 12 m/s (43 km/h),
 * always over that.
 */
export function tooHurt(dv: number, u = Math.random()): boolean {
  return dv >= 12 || (dv >= 9 && u < (dv - 9) / 3);
}

/** The points, and the bones between them. */
const PELVIS = 0, NECK = 1, HEAD = 2, SH_L = 3, EL_L = 4, HD_L = 5, SH_R = 6, EL_R = 7, HD_R = 8, HIP_L = 9, KN_L = 10, FT_L = 11, HIP_R = 12, KN_R = 13, FT_R = 14;
const N = 15;
/** How big each point is (m, at full size): how far it keeps off the ground, walls and cars. */
const RADIUS = [0.13, 0.11, 0.11, 0.08, 0.05, 0.05, 0.08, 0.05, 0.05, 0.09, 0.06, 0.06, 0.09, 0.06, 0.06];
/**
 * How thick the body is round each point (m, at full size), for bodies thrown against each other
 * (ISSUES P37): rounder than RADIUS, which keeps the bones off the ground.
 */
const FLESH = [0.17, 0.14, 0.11, 0.12, 0.07, 0.06, 0.12, 0.07, 0.06, 0.12, 0.08, 0.06, 0.12, 0.08, 0.06];
/** The waist, halfway up the trunk (pelvis to neck), and how thick. */
const WAIST = 0.17;
/** The ones heavy enough to be kept out of walls every sub-step (the rest once a frame). */
const CORE = [PELVIS, NECK, HEAD];
/** Getting up off the ground (UAL2), lying on the back to start with. */
const GET_UP = 'LayToIdle';
const GRAVITY = 9.81;
/** Sliding on the ground: how much of the speed along it is left after a second (friction). */
const SCRAPE = 0.02;
/**
 * In the water (ISSUES P41): how deep the canals are under the surface (m), and how strongly each
 * point is held up once under (a share of its weight): the chest, with the air in the lungs, a
 * little more than all of it, the limbs and head a little less; so a body floats face down or up
 * with the back of the head and the shoulders at the surface, as one does.
 */
const CANAL_DEPTH = 2.2;
const LIFT = [1.05, 1.12, 0.92, 1.08, 0.94, 0.9, 1.08, 0.94, 0.9, 1.02, 0.95, 0.9, 1.02, 0.95, 0.9];
/** Afloat this long (s) and settling, they start swimming (swim.ts); thrashing about, sooner or later anyway. */
const FLOAT_FOR = 1.6;
/** A car's body starts this far off the ground (m): what lies lower passes under it. */
const CLEARANCE = 0.3;
/** Lain still this long (s), they start to get up. */
const LIE = 0.9;
/** Seconds the trunk alone must lie still for, when a limb won't. */
const SETTLED = 2.2;
/**
 * Seconds the hips may stay within PARKED (× the figure's size, m) of one place, whatever twitches
 * (a hand wedged against a wall, the body draped on a kerb or another's legs, ISSUES P33): lying there.
 */
const PARKED_FOR = 2.5;
const PARKED = 0.15;
/** Blending from where they lie into the first frame of getting up (s). */
const BLEND = 0.35;
const HIP_X = BODY.hip * 0.55;
const SH_X = BODY.shoulder * 0.9;

/** The rest pose (figure frame, feet origin, facing +z, left +x, full size). */
const REST: number[] = (() => {
  const p = new Array(N * 3).fill(0);
  const set = (i: number, x: number, y: number, z: number) => { p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z; };
  const hy = BODY.hipY;
  set(PELVIS, 0, hy, 0);
  set(NECK, 0, hy + SHOULDER_Y, 0);
  set(HEAD, 0, hy + HEAD_Y, 0);
  for (const [s, sh, el, hd, hip, kn, ft] of [[1, SH_L, EL_L, HD_L, HIP_L, KN_L, FT_L], [-1, SH_R, EL_R, HD_R, HIP_R, KN_R, FT_R]]) {
    set(sh, s * SH_X, hy + SHOULDER_Y, 0);
    set(el, s * SH_X, hy + SHOULDER_Y - BODY.upLen, 0);
    set(hd, s * SH_X, hy + SHOULDER_Y - BODY.upLen - BODY.foLen, 0);
    set(hip, s * HIP_X, hy, 0);
    set(kn, s * HIP_X, hy - THIGH, 0);
    set(ft, s * HIP_X, hy - THIGH - SHIN, 0);
  }
  return p;
})();

/**
 * Sat astride a scooter or bike (figure frame, feet origin on the ground, facing +z, full size), as
 * riders are drawn (figures.ts ridePose): the hips at `seat` m, leant forward a little, the thighs
 * forward and the feet down on the footboard or pedals, the hands out to the bars (ISSUES P38).
 */
export function seatedRest(seat: number): number[] {
  const p = new Array(N * 3).fill(0);
  const set = (i: number, x: number, y: number, z: number) => { p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z; };
  const dir = (y: number, z: number, len: number) => { const l = Math.hypot(y, z); return [(y / l) * len, (z / l) * len]; };
  const lean = 0.25;
  const [ny, nz] = dir(Math.cos(lean), Math.sin(lean), SHOULDER_Y), [hy, hz] = dir(Math.cos(lean), Math.sin(lean), HEAD_Y);
  set(PELVIS, 0, seat, 0);
  set(NECK, 0, seat + ny, nz);
  set(HEAD, 0, seat + hy, hz);
  for (const [s, sh, el, hd, hip, kn, ft] of [[1, SH_L, EL_L, HD_L, HIP_L, KN_L, FT_L], [-1, SH_R, EL_R, HD_R, HIP_R, KN_R, FT_R]]) {
    set(sh, s * SH_X, seat + ny, nz);
    const [ey, ez] = dir(-0.55, 0.85, BODY.upLen), [wy, wz] = dir(0.1, 1, BODY.foLen);
    set(el, s * SH_X, seat + ny + ey, nz + ez);
    set(hd, s * SH_X * 0.95, seat + ny + ey + wy, nz + ez + wz);
    set(hip, s * HIP_X, seat, 0);
    const [ty, tz] = dir(-0.3, 1, THIGH), [sy, sz] = dir(-1, -0.12, SHIN);
    set(kn, s * HIP_X, seat + ty, tz);
    set(ft, s * HIP_X, seat + ty + sy, tz + sz);
  }
  return p;
}

/** Fixed lengths: the bones, and the trunk braced corner to corner so it keeps its shape. */
const LINKS: [number, number][] = [
  [NECK, HEAD], [SH_L, HEAD], [SH_R, HEAD],
  [SH_L, EL_L], [EL_L, HD_L], [SH_R, EL_R], [EL_R, HD_R],
  [HIP_L, KN_L], [KN_L, FT_L], [HIP_R, KN_R], [KN_R, FT_R],
  // The trunk.
  [PELVIS, NECK], [PELVIS, HIP_L], [PELVIS, HIP_R], [HIP_L, HIP_R], [NECK, SH_L], [NECK, SH_R], [SH_L, SH_R],
  [HIP_L, SH_L], [HIP_R, SH_R], [HIP_L, SH_R], [HIP_R, SH_L], [PELVIS, SH_L], [PELVIS, SH_R],
];
/** How far apart the ends of a limb may come (a share of its length): a knee folds only so far. */
const FOLD: [number, number, number][] = [[HIP_L, FT_L, 0.45], [HIP_R, FT_R, 0.45], [SH_L, HD_L, 0.35], [SH_R, HD_R, 0.35], [PELVIS, HEAD, 0.9]];

/** What a body is thrown about in. */
export interface RagdollWorld {
  /** Ground height at a map point (on the level nearest ref). */
  ground(x: number, y: number, ref: number): number;
  /** Pushes a circle (map) with its feet at height z out of walls and posts. */
  solid(pos: { x: number; y: number }, radius: number, z: number): void;
  /** Vehicles near a map point, moving or not: what bodies hit and land on. */
  bodies: Mover[];
  /**
   * People in the way of a body flying at (vx, vy) map m/s, its hips at map (x, y) and height z
   * (ISSUES P27): knocked over (or staggered) with what they take of its momentum; returns the
   * share of its speed it lost to them (0: nobody there).
   */
  bowl?(rag: Ragdoll, x: number, y: number, z: number, vx: number, vy: number): number;
  /** Whether map (x, y) at height ref is open water (a canal), and a splash where something goes in at `speed` m/s (ISSUES P41). */
  water?(x: number, y: number, ref: number): boolean;
  splash?(x: number, y: number, speed: number): void;
}

const v3 = new THREE.Vector3(), w3 = new THREE.Vector3(), u3 = new THREE.Vector3();
const bx = new THREE.Vector3(), by = new THREE.Vector3(), bz = new THREE.Vector3();
const basis = new THREE.Matrix4(), qy = new THREE.Quaternion();
const up = new THREE.Vector3(0, 1, 0);
const pos2 = { x: 0, y: 0 };

/** A rotation whose x, y, z axes are the given (unit, at right angles). */
function frame(out: THREE.Quaternion, x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3): THREE.Quaternion {
  basis.makeBasis(x, y, z);
  return out.setFromRotationMatrix(basis);
}

/** Flying and lying limp, getting up, up; or afloat and ready to swim (ISSUES P41: whoever owns it takes over, swim.ts). */
export type RagdollPhase = 'fly' | 'rise' | 'done' | 'swim';

/** One limp body. Scene coordinates throughout (x east, y up, z south); the map's y is -z. */
export class Ragdoll {
  readonly p = new Float32Array(N * 3);
  private readonly prev = new Float32Array(N * 3);
  private readonly rest = new Float32Array(LINKS.length);
  private readonly fold = new Float32Array(FOLD.length);
  private readonly ground = new Float32Array(N);
  phase: RagdollPhase = 'fly';
  /** Seconds lying still (all of it, or the trunk alone), and into getting up. */
  private still = 0;
  private settled = 0;
  /** Where the hips have stayed near (scene), and how long (PARKED_FOR). */
  private readonly anchor = new THREE.Vector3();
  private parked = 0;
  private time = 0;
  private riseT = 0;
  /** Where the figure stands, as drawn: the feet (scene) and heading; and its pose. */
  readonly feet = new THREE.Vector3();
  heading = 0;
  readonly pose: Pose = { ...STANDING, hold: false };
  private readonly mocap = newMocapPose();
  private readonly lying = newMocapPose();
  /** Ground under the hips, for the soft shadow. */
  floor = 0;
  /** Its size (the figure's scale). */
  readonly scale: number;
  /** The fastest it has gone since thrown (m/s), and the hardest it has hit the ground. */
  topSpeed = 0;
  hardest = 0;
  /**
   * Hurt too badly to get up (ISSUES P39): they lie where they came to rest, and once still the body
   * sleeps (isn't stepped) until something moving comes near or it's knocked again.
   */
  out = false;
  /** Which points are over open water (ISSUES P41), whether it has splashed in, and seconds afloat. */
  private readonly wet = new Uint8Array(N);
  private splashed = false;
  private afloat = 0;

  constructor(readonly look: Look | null, scale: number) {
    this.scale = scale;
    for (let k = 0; k < LINKS.length; k++) {
      const [a, b] = LINKS[k];
      this.rest[k] = Math.hypot(REST[a * 3] - REST[b * 3], REST[a * 3 + 1] - REST[b * 3 + 1], REST[a * 3 + 2] - REST[b * 3 + 2]) * scale;
    }
    for (let k = 0; k < FOLD.length; k++) {
      const [a, b, f] = FOLD[k];
      this.fold[k] = Math.hypot(REST[a * 3] - REST[b * 3], REST[a * 3 + 1] - REST[b * 3 + 1], REST[a * 3 + 2] - REST[b * 3 + 2]) * scale * f;
    }
    this.pose.mocap = this.mocap;
  }

  /** The size of a figure of this look. */
  static scaleOf(look: Look | null): number {
    return look ? look.scale * (CHARACTERS[look.type]?.scale ?? 1) : 1;
  }

  /**
   * Lays the points out as the figure stands: feet at scene point `feet`, facing `heading`, in its
   * pose by the clips `mp` (or standing), all moving at (vx, vy, vz) (scene m/s).
   */
  start(feet: THREE.Vector3, heading: number, mp: MocapPose | null | undefined, vx: number, vy: number, vz: number, rest: ArrayLike<number> = REST): void {
    const s = this.scale, p = this.p;
    if (mp) {
      // The figure's own way of placing its joints (figures.ts), with the plain body's lengths.
      const hip = w3.set(mp.hip.x, BODY.hipY + mp.hip.y, mp.hip.z);
      const at = (i: number, from: THREE.Vector3, q: THREE.Quaternion, x: number, y: number, z: number) => {
        v3.set(x, y, z).applyQuaternion(q).add(from);
        p[i * 3] = v3.x; p[i * 3 + 1] = v3.y; p[i * 3 + 2] = v3.z;
        return v3;
      };
      const chest = mp.q[BONE.chest], hips = mp.q[BONE.hips];
      at(PELVIS, hip, chest, 0, 0, 0);
      at(NECK, hip, chest, 0, SHOULDER_Y, 0);
      at(HEAD, hip, chest, 0, HEAD_Y, 0);
      for (const [s2, sh, el, hd, hp, kn, ft, up0, fo, th, sn] of [
        [1, SH_L, EL_L, HD_L, HIP_L, KN_L, FT_L, BONE.upperL, BONE.foreL, BONE.thighL, BONE.shinL],
        [-1, SH_R, EL_R, HD_R, HIP_R, KN_R, FT_R, BONE.upperR, BONE.foreR, BONE.thighR, BONE.shinR],
      ]) {
        const shoulder = at(sh, hip, chest, s2 * SH_X, SHOULDER_Y, 0).clone();
        const elbow = at(el, shoulder, mp.q[up0], 0, -BODY.upLen, 0).clone();
        at(hd, elbow, mp.q[fo], 0, -BODY.foLen, 0);
        const joint = at(hp, hip, hips, s2 * HIP_X, 0, 0).clone();
        const knee = at(kn, joint, mp.q[th], 0, -THIGH, 0).clone();
        at(ft, knee, mp.q[sn], 0, -SHIN, 0);
      }
    } else p.set(rest);
    // Into the scene: sized, turned and set on the feet.
    qy.setFromAxisAngle(up, heading);
    for (let i = 0; i < N; i++) {
      v3.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]).multiplyScalar(s).applyQuaternion(qy).add(feet);
      p[i * 3] = v3.x; p[i * 3 + 1] = v3.y; p[i * 3 + 2] = v3.z;
    }
    // (Moving at the start: the previous positions a step back, at 1/60 s.)
    for (let i = 0; i < N; i++) {
      this.prev[i * 3] = p[i * 3] - vx / 60;
      this.prev[i * 3 + 1] = p[i * 3 + 1] - vy / 60;
      this.prev[i * 3 + 2] = p[i * 3 + 2] - vz / 60;
    }
    this.lastDt = 1 / 60;
    this.phase = 'fly';
    this.still = this.settled = this.time = this.riseT = this.parked = 0;
    this.anchor.set(p[PELVIS * 3], p[PELVIS * 3 + 1], p[PELVIS * 3 + 2]);
    this.topSpeed = Math.hypot(vx, vy, vz);
    this.hardest = 0;
    this.feet.copy(feet);
    this.heading = heading;
    this.floor = feet.y;
    this.ground.fill(feet.y);
    this.toPose();
  }

  /** The step the velocities are measured over (the last sub-step's length). */
  private lastDt = 1 / 60;

  /**
   * A knock: every point's velocity changes by (vx, vy, vz) scene m/s, the ones up to `low` m off
   * the ground by all of it, and less the higher they are, down to `top` share at `high` m (a bumper
   * takes the legs, the body follows over the bonnet).
   */
  hit(vx: number, vy: number, vz: number, low = 0.6, high = 1.6, top = 0.4): void {
    const k = this.lastDt;
    for (let i = 0; i < N; i++) {
      const h = this.p[i * 3 + 1] - this.ground[i];
      const f = h <= low ? 1 : h >= high ? top : 1 - ((h - low) / (high - low)) * (1 - top);
      this.prev[i * 3] -= vx * f * k;
      this.prev[i * 3 + 1] -= vy * f * k;
      this.prev[i * 3 + 2] -= vz * f * k;
    }
    if (this.phase !== 'fly') {
      this.phase = 'fly';
      this.still = this.settled = 0;
    }
  }

  /**
   * Tips the whole body over about its hips, towards map direction (dx, dy), by `angle` rad (a dive
   * out of a door, over the bars): as it is, moving as it was.
   */
  tilt(dx: number, dy: number, angle: number): void {
    const l = Math.hypot(dx, dy) || 1;
    // The axis across the way it tips (scene): up × (dx, 0, -dy).
    v3.set(-dy / l, 0, -dx / l);
    qy.setFromAxisAngle(v3, angle);
    const cx = this.p[PELVIS * 3], cy = this.p[PELVIS * 3 + 1], cz = this.p[PELVIS * 3 + 2];
    for (const arr of [this.p, this.prev]) {
      for (let i = 0; i < N; i++) {
        w3.set(arr[i * 3] - cx, arr[i * 3 + 1] - cy, arr[i * 3 + 2] - cz).applyQuaternion(qy);
        arr[i * 3] = cx + w3.x;
        arr[i * 3 + 1] = Math.max(cy + w3.y, this.ground[i] + 0.05);
        arr[i * 3 + 2] = cz + w3.z;
      }
    }
  }

  /** The hips' place on the map and height. */
  /**
   * Two bodies down at once kept out of each other (ISSUES P37): every point of each (and the waist)
   * against every point of the other, pushed apart along the line between them, each moved by the
   * other's share of the weight. The step before is left where it was, so the push is a change of
   * velocity: one flying into one lying hands it on some of its speed. Returns how far they were in (m).
   */
  static collide(a: Ragdoll, b: Ragdoll): number {
    const pa = a.p, pb = b.p, sa = a.scale, sb = b.scale;
    const ma = sa * sa * sa, mb = sb * sb * sb, wa = mb / (ma + mb), wb = ma / (ma + mb);
    let deepest = 0;
    // Points 0..14, and 15: the waist (moved by moving the pelvis and neck alike).
    const at = (p: Float32Array, i: number, k: number) => (i < N ? p[i * 3 + k] : (p[PELVIS * 3 + k] + p[NECK * 3 + k]) / 2);
    const move = (p: Float32Array, i: number, dx: number, dy: number, dz: number) => {
      for (const j of i < N ? [i] : [PELVIS, NECK]) { p[j * 3] += dx; p[j * 3 + 1] += dy; p[j * 3 + 2] += dz; }
    };
    for (let i = 0; i <= N; i++) {
      const ra = (i < N ? FLESH[i] : WAIST) * sa;
      for (let j = 0; j <= N; j++) {
        const r = ra + (j < N ? FLESH[j] : WAIST) * sb;
        const dx = at(pb, j, 0) - at(pa, i, 0), dy = at(pb, j, 1) - at(pa, i, 1), dz = at(pb, j, 2) - at(pa, i, 2);
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r * r) continue;
        const d = Math.sqrt(d2) || 1e-4, over = r - d;
        deepest = Math.max(deepest, over);
        const ux = d2 > 1e-8 ? dx / d : 1, uy = d2 > 1e-8 ? dy / d : 0, uz = d2 > 1e-8 ? dz / d : 0;
        move(pa, i, -ux * over * wa, -uy * over * wa, -uz * over * wa);
        move(pb, j, ux * over * wb, uy * over * wb, uz * over * wb);
      }
    }
    if (deepest > 0.02) {
      // Knocked about again: not lying still yet.
      a.still = b.still = 0;
      a.settled = b.settled = a.parked = b.parked = 0;
    }
    return deepest;
  }

  get x(): number { return this.p[PELVIS * 3]; }
  get y(): number { return -this.p[PELVIS * 3 + 2]; }
  get z(): number { return this.p[PELVIS * 3 + 1]; }

  /** How fast the hips are going, into out: scene x, y (up), z. */
  velocity(out: THREE.Vector3): THREE.Vector3 {
    const i = PELVIS * 3;
    return out.set(this.p[i] - this.prev[i], this.p[i + 1] - this.prev[i + 1], this.p[i + 2] - this.prev[i + 2]).divideScalar(this.lastDt);
  }

  /** How fast the hips are going (m/s). */
  speed(): number {
    const i = PELVIS * 3;
    return Math.hypot(this.p[i] - this.prev[i], this.p[i + 1] - this.prev[i + 1], this.p[i + 2] - this.prev[i + 2]) / this.lastDt;
  }

  update(dt: number, world: RagdollWorld): void {
    if (dt <= 0) return;
    this.time += dt;
    if (this.phase === 'fly') this.fly(dt, world);
    else if (this.phase === 'rise') this.rise(dt);
    if (this.phase !== 'done') this.toPose();
  }

  private fly(dt: number, world: RagdollWorld): void {
    if (this.out && this.still > 3 && !world.bodies.some((b) => Math.hypot(b.vx, b.vy) > 0.3)) return;
    const p = this.p, prev = this.prev, s = this.scale;
    // The ground under each point, once a frame (on the level it is on); over a canal, its bed (ISSUES P41).
    for (let i = 0; i < N; i++) {
      const g = world.ground(p[i * 3], -p[i * 3 + 2], p[i * 3 + 1]);
      this.wet[i] = g <= WATER_LEVEL + 1e-3 && !!world.water?.(p[i * 3], -p[i * 3 + 2], p[i * 3 + 1]) ? 1 : 0;
      this.ground[i] = this.wet[i] ? WATER_LEVEL - CANAL_DEPTH : g;
    }
    const steps = Math.max(1, Math.ceil(dt / (1 / 90)));
    const h = dt / steps;
    let fastest = 0;
    for (let step = 0; step < steps; step++) {
      // Verlet: on at the velocity it has (the step before scaled to this one), and gravity.
      const k = h / this.lastDt;
      for (let i = 0; i < N; i++) {
        const j = i * 3;
        let vx = (p[j] - prev[j]) * k, vy = (p[j + 1] - prev[j + 1]) * k, vz = (p[j + 2] - prev[j + 2]) * k;
        prev[j] = p[j]; prev[j + 1] = p[j + 1]; prev[j + 2] = p[j + 2];
        let ay = -GRAVITY;
        if (this.wet[i]) {
          // Under the surface: held up by the water it pushes aside, and slowed hard by it.
          const r = RADIUS[i] * s, under = Math.min(1, Math.max(0, (WATER_LEVEL - p[j + 1] + r) / (2 * r)));
          if (under > 0) {
            ay += GRAVITY * LIFT[i] * under;
            const f = Math.exp(-h * 4.5 * under);
            vx *= f; vy *= f; vz *= f;
          }
        }
        p[j] += vx * 0.999;
        p[j + 1] += vy * 0.999 + ay * h * h;
        p[j + 2] += vz * 0.999;
      }
      this.lastDt = h;
      for (let it = 0; it < 6; it++) {
        this.links();
        this.hinges();
      }
      this.cars(world.bodies, h);
      // Walls and posts every step for the trunk, so a body thrown hard doesn't pass through one.
      for (const i of CORE) this.wall(i, world);
      this.floorAll(h);
    }
    for (let i = 0; i < N; i++) if (!CORE.includes(i)) this.wall(i, world);
    this.links();
    let core = 0;
    for (let i = 0; i < N; i++) {
      const j = i * 3, v = Math.hypot(p[j] - prev[j], p[j + 1] - prev[j + 1], p[j + 2] - prev[j + 2]) / h;
      fastest = Math.max(fastest, v);
      if (i === PELVIS || i === NECK) core = Math.max(core, v);
    }
    this.topSpeed = Math.max(this.topSpeed, fastest);
    // Into the water: a splash as it goes in; afloat and settling, they start to swim (the too hurt just float).
    if (this.wet[PELVIS] && p[PELVIS * 3 + 1] < WATER_LEVEL + 0.25 * s) {
      if (!this.splashed) {
        this.splashed = true;
        world.splash?.(p[PELVIS * 3], -p[PELVIS * 3 + 2], Math.max(this.topSpeed * 0.5, (prev[PELVIS * 3 + 1] - p[PELVIS * 3 + 1]) / h));
      }
      this.afloat += dt;
      this.floor = WATER_LEVEL;
      if (!this.out && ((this.afloat > FLOAT_FOR && core < 1.2) || this.afloat > 5)) this.phase = 'swim';
      return;
    }
    this.afloat = 0;
    this.still = fastest < 0.45 * s + 0.1 ? this.still + dt : 0;
    // The trunk (hips and neck) lying still on the ground though the head or a limb may still twitch
    // (a joint the solver can't settle, ISSUES P33): that's lying still too, a little longer.
    const down = p[PELVIS * 3 + 1] - this.ground[PELVIS] < 0.45 * s;
    this.settled = core < 0.3 * s + 0.05 && down ? this.settled + dt : 0;
    // The hips going nowhere, however the rest twitches or whatever they lie on: lying there too.
    const pi = PELVIS * 3;
    if (Math.hypot(p[pi] - this.anchor.x, p[pi + 1] - this.anchor.y, p[pi + 2] - this.anchor.z) > PARKED * s) {
      this.anchor.set(p[pi], p[pi + 1], p[pi + 2]);
      this.parked = 0;
    } else this.parked += dt;
    // Lain still long enough (or a long time anyway, wedged somewhere): up they get.
    if (!this.out && (this.still > LIE || this.settled > SETTLED || this.parked > PARKED_FOR || this.time > 12)) this.beginRise(world);
  }

  /** Keeps the bones their length and the trunk its shape. */
  private links(): void {
    const p = this.p;
    for (let k = 0; k < LINKS.length; k++) {
      const [a, b] = LINKS[k];
      const ia = a * 3, ib = b * 3;
      const dx = p[ib] - p[ia], dy = p[ib + 1] - p[ia + 1], dz = p[ib + 2] - p[ia + 2];
      const d = Math.hypot(dx, dy, dz) || 1e-6;
      // The trunk is stiff; the neck gives a little.
      const f = ((d - this.rest[k]) / d) * 0.5 * (k < 3 ? 0.6 : 1);
      p[ia] += dx * f; p[ia + 1] += dy * f; p[ia + 2] += dz * f;
      p[ib] -= dx * f; p[ib + 1] -= dy * f; p[ib + 2] -= dz * f;
    }
    for (let k = 0; k < FOLD.length; k++) {
      const [a, b] = FOLD[k];
      const ia = a * 3, ib = b * 3;
      const dx = p[ib] - p[ia], dy = p[ib + 1] - p[ia + 1], dz = p[ib + 2] - p[ia + 2];
      const d = Math.hypot(dx, dy, dz) || 1e-6;
      if (d >= this.fold[k]) continue;
      const f = ((d - this.fold[k]) / d) * 0.5;
      p[ia] += dx * f; p[ia + 1] += dy * f; p[ia + 2] += dz * f;
      p[ib] -= dx * f; p[ib + 1] -= dy * f; p[ib + 2] -= dz * f;
    }
  }

  /** The trunk's frame: x to its left, y up the spine, z out of the chest. */
  private trunk(x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3, left: number, right: number): void {
    const p = this.p;
    x.set(p[left * 3] - p[right * 3], p[left * 3 + 1] - p[right * 3 + 1], p[left * 3 + 2] - p[right * 3 + 2]).normalize();
    y.set(p[NECK * 3] - p[PELVIS * 3], p[NECK * 3 + 1] - p[PELVIS * 3 + 1], p[NECK * 3 + 2] - p[PELVIS * 3 + 2]);
    y.addScaledVector(x, -y.dot(x)).normalize();
    z.crossVectors(x, y);
  }

  /** Knees bend only backwards and elbows only forwards: a joint on the wrong side of the line between its ends goes back over it. */
  private hinges(): void {
    const p = this.p;
    this.trunk(bx, by, bz, HIP_L, HIP_R);
    for (const [a, b, c, way] of [[HIP_L, KN_L, FT_L, 1], [HIP_R, KN_R, FT_R, 1], [SH_L, EL_L, HD_L, -1], [SH_R, EL_R, HD_R, -1]]) {
      // The knee forward of the hip-to-ankle line (the elbow behind the shoulder-to-hand one).
      v3.set(p[c * 3] - p[a * 3], p[c * 3 + 1] - p[a * 3 + 1], p[c * 3 + 2] - p[a * 3 + 2]);
      const len2 = v3.lengthSq() || 1e-6;
      w3.set(p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]);
      u3.copy(w3).addScaledVector(v3, -w3.dot(v3) / len2);
      const off = u3.dot(bz) * way;
      if (off >= 0) continue;
      p[b * 3] -= bz.x * off * way; p[b * 3 + 1] -= bz.y * off * way; p[b * 3 + 2] -= bz.z * off * way;
    }
  }

  /** A point kept out of walls and posts (map), at its own height (and no lower than the ground under it). */
  private wall(i: number, world: RagdollWorld): void {
    const p = this.p, j = i * 3, r = RADIUS[i] * this.scale;
    pos2.x = p[j];
    pos2.y = -p[j + 2];
    // Met by a wall whose top is above the bottom of the point (thrown high, it goes over a low one).
    // Not by the ground under it: over the drop into the 乐桥 underpass that's the road down there,
    // and the railing at the top went unmet (ISSUES P33).
    world.solid(pos2, r, Math.max(this.ground[i], p[j + 1] - r));
    const dx = pos2.x - p[j], dz = -pos2.y - p[j + 2];
    if (dx === 0 && dz === 0) return;
    p[j] = pos2.x;
    p[j + 2] = -pos2.y;
    // Against a wall it stops (and loses the speed along it to the scrape).
    const d = Math.hypot(dx, dz), nx = dx / d, nz = dz / d;
    const vx = p[j] - this.prev[j], vz = p[j + 2] - this.prev[j + 2], vn = vx * nx + vz * nz;
    if (vn < 0) {
      this.prev[j] += vn * nx * 1.2;
      this.prev[j + 2] += vn * nz * 1.2;
    }
  }

  /** On the ground: not through it, and sliding to a stop on it. */
  private floorAll(h: number): void {
    const p = this.p, prev = this.prev;
    const keep = Math.pow(SCRAPE, h);
    for (let i = 0; i < N; i++) {
      const j = i * 3, r = RADIUS[i] * this.scale, g = this.ground[i] + r;
      if (p[j + 1] >= g) continue;
      const vy = (p[j + 1] - prev[j + 1]) / h;
      if (-vy > this.hardest) this.hardest = -vy;
      p[j + 1] = g;
      // A little bounce off a hard fall, else it stays down; along the ground it scrapes.
      prev[j + 1] = vy < -4 ? g + vy * 0.15 * h : g;
      prev[j] = p[j] - (p[j] - prev[j]) * keep;
      prev[j + 2] = p[j + 2] - (p[j + 2] - prev[j + 2]) * keep;
    }
  }

  /** The cars' bodies: boxes topped by the bonnet, roof and boot; what is in one is pushed out and carried along. */
  private cars(bodies: Mover[], h: number): void {
    const p = this.p, prev = this.prev;
    for (const b of bodies) {
      if (isCycle(b.type)) continue;
      const fx = Math.sin(b.heading), fz = Math.cos(b.heading);
      // Scene: forward (fx, -(-cos)) → (sin h, 0, cos h); its right (map (fy, -fx)) is (-cos h, 0, sin h)... in scene x and z.
      const rx = -fz, rz = fx;
      const tops = b.type === VehicleType.Car ? carTops(b.model) : null;
      for (let i = 0; i < N; i++) {
        const j = i * 3, r = RADIUS[i] * this.scale;
        const dx = p[j] - b.x, dz = p[j + 2] + b.y;
        const lf = dx * fx + dz * fz, lr = dx * rx + dz * rz;
        if (Math.abs(lf) > b.hl + r || Math.abs(lr) > b.hw + r) continue;
        const k = tops ? Math.min(TOP_SAMPLES - 1, Math.max(0, Math.floor(((lf + b.hl) / (2 * b.hl)) * TOP_SAMPLES))) : 0;
        const top = (tops ? tops[k] : b.type === VehicleType.Bus ? 2.7 : 1.5) + b.z;
        const above = p[j + 1] - top;
        // Under the bumper there's clearance: someone lying in the road is run over, not shoved along.
        if (above > r || p[j + 1] < b.z + CLEARANCE) continue;
        // Out the nearest way: over the top, or out of a side or an end.
        const outs = [r - above, b.hl + r - lf, lf + b.hl + r, b.hw + r - lr, lr + b.hw + r];
        let best = 0;
        for (let o = 1; o < 5; o++) if (outs[o] < outs[best]) best = o;
        // The car's velocity at that point (scene: x, z = -map y).
        const cvx = b.vx - b.spin * (-p[j + 2] - b.y), cvz = -(b.vy + b.spin * (p[j] - b.x));
        if (best === 0) {
          p[j + 1] = top + r;
          const vy = p[j + 1] - prev[j + 1];
          if (vy < 0) prev[j + 1] = p[j + 1];
          // Lying on it, as on a bonnet: friction drags it along with the car, no harder than it can
          // (so as the car brakes, it slides off the front).
          const vx = (p[j] - prev[j]) / h, vz = (p[j + 2] - prev[j + 2]) / h;
          const rx2 = vx - cvx, rz2 = vz - cvz, rel = Math.hypot(rx2, rz2);
          const k2 = rel > 1e-6 ? Math.max(0, rel - 0.5 * GRAVITY * h) / rel : 0;
          prev[j] = p[j] - (cvx + rx2 * k2) * h;
          prev[j + 2] = p[j + 2] - (cvz + rz2 * k2) * h;
        } else {
          const nx = best === 1 ? fx : best === 2 ? -fx : best === 3 ? rx : -rx;
          const nz = best === 1 ? fz : best === 2 ? -fz : best === 3 ? rz : -rz;
          p[j] += nx * outs[best];
          p[j + 2] += nz * outs[best];
          // Going no slower than the face pushing it, out of it.
          const vx = (p[j] - prev[j]) / h, vz = (p[j + 2] - prev[j + 2]) / h;
          const vn = vx * nx + vz * nz, cn = cvx * nx + cvz * nz;
          if (vn < cn) {
            prev[j] -= (cn - vn) * nx * h;
            prev[j + 2] -= (cn - vn) * nz * h;
          }
        }
      }
    }
  }

  /** Starts getting up from where it lies: the clip's first frame laid over the body, then the clip. */
  private beginRise(world: RagdollWorld): void {
    const clip = mocapClip(GET_UP);
    const p = this.p;
    this.phase = 'rise';
    this.riseT = 0;
    if (!clip) {
      this.phase = 'done';
      pos2.x = p[PELVIS * 3];
      pos2.y = -p[PELVIS * 3 + 2];
      world.solid(pos2, 0.3, this.ground[PELVIS]);
      this.feet.set(pos2.x, this.ground[PELVIS], -pos2.y);
      return;
    }
    // Turned so the clip's body lies along this one's (head the same way), its hips where these are.
    const first = clip.sample(0, this.mocap);
    v3.set(0, 1, 0).applyQuaternion(first.q[BONE.chest]);
    const clipWay = Math.atan2(v3.x, v3.z);
    const lyWay = Math.atan2(p[NECK * 3] - p[PELVIS * 3], p[NECK * 3 + 2] - p[PELVIS * 3 + 2]);
    this.heading = lyWay - clipWay;
    qy.setFromAxisAngle(up, this.heading);
    v3.set(first.hip.x, 0, first.hip.z).multiplyScalar(this.scale).applyQuaternion(qy);
    // Where the clip puts the feet; lying at the edge of a drop (the 乐桥 underpass, a canal bank) or a
    // step, that may be over it: drawn in towards the hips until the ground there is where they lie.
    const g0 = this.ground[PELVIS];
    for (const f of [1, 0.6, 0.3, 0]) {
      this.feet.set(p[PELVIS * 3] - v3.x * f, g0, p[PELVIS * 3 + 2] - v3.z * f);
      if (Math.abs(world.ground(this.feet.x, -this.feet.z, g0) - g0) < 0.4) break;
    }
    // Lying by a wall, the feet the clip puts them on may be in it, or past it. Pushed once by the walls then the posts,
    // a shop's flower pot 0.17 m off the glass pushed them back into it (临顿路 (167,688), ISSUES P25 复发). So: the hips
    // pushed till walls and posts both leave them alone, then a walk from there toward the clip's feet in 0.1 m steps,
    // keeping the last spot nothing moves; the feet stay on the hips' side and never go through a wall.
    const hx = p[PELVIS * 3], hy = -p[PELVIS * 3 + 2], fx = this.feet.x, fy = -this.feet.z;
    let bx = hx, by = hy;
    for (let k = 0; k < 6; k++) {
      pos2.x = bx; pos2.y = by; world.solid(pos2, 0.3, this.feet.y);
      const m = Math.hypot(pos2.x - bx, pos2.y - by);
      bx = pos2.x; by = pos2.y;
      if (m < 0.005) break;
    }
    const n = Math.ceil(Math.hypot(fx - bx, fy - by) / 0.1);
    for (let i = 1; i <= n; i++) {
      const cx = bx + (fx - bx) / (n - i + 1), cy = by + (fy - by) / (n - i + 1);
      pos2.x = cx; pos2.y = cy; world.solid(pos2, 0.3, this.feet.y);
      if (Math.hypot(pos2.x - cx, pos2.y - cy) > 0.005) break;
      bx = cx; by = cy;
    }
    this.feet.x = bx;
    this.feet.z = -by;
    // As it lies, in that frame, to blend from.
    this.frameOf(this.lying);
  }

  private rise(dt: number): void {
    const clip = mocapClip(GET_UP)!;
    this.riseT += dt;
    if (this.riseT >= clip.duration) {
      this.phase = 'done';
      return;
    }
  }

  /**
   * The figure's joints from the points (as MocapPose takes them: in the figure's frame, about its
   * feet), into `out`: for the frame at this.feet turned this.heading.
   */
  private frameOf(out: MocapPose): void {
    const p = this.p, s = this.scale;
    qy.setFromAxisAngle(up, -this.heading);
    const local = (i: number, v: THREE.Vector3) => v.set(p[i * 3] - this.feet.x, p[i * 3 + 1] - this.feet.y, p[i * 3 + 2] - this.feet.z).applyQuaternion(qy).divideScalar(s);
    const L = Array.from({ length: N }, (_, i) => local(i, new THREE.Vector3()));
    out.hip.set(L[PELVIS].x, L[PELVIS].y - BODY.hipY, L[PELVIS].z);
    // The trunk: hips square to the hip joints, chest to the shoulders, both up the spine.
    const trunk = (left: number, right: number, q: THREE.Quaternion) => {
      bx.subVectors(L[left], L[right]).normalize();
      by.subVectors(L[NECK], L[PELVIS]);
      by.addScaledVector(bx, -by.dot(bx)).normalize();
      bz.crossVectors(bx, by);
      return frame(q, bx, by, bz);
    };
    trunk(HIP_L, HIP_R, out.q[BONE.hips]);
    trunk(SH_L, SH_R, out.q[BONE.chest]);
    const hipsZ = new THREE.Vector3(0, 0, 1).applyQuaternion(out.q[BONE.hips]);
    const chestZ = new THREE.Vector3(0, 0, 1).applyQuaternion(out.q[BONE.chest]);
    // A bone down from a to b, its front as near `front` as it can be.
    const bone = (a: number, b: number, front: THREE.Vector3, q: THREE.Quaternion) => {
      by.subVectors(L[a], L[b]).normalize();
      bz.copy(front).addScaledVector(by, -front.dot(by));
      if (bz.lengthSq() < 1e-6) bz.set(0, 0, 1).addScaledVector(by, -by.z);
      bz.normalize();
      bx.crossVectors(by, bz);
      return frame(q, bx, by, bz);
    };
    // The head up from the neck.
    by.subVectors(L[HEAD], L[NECK]).normalize();
    bz.copy(chestZ).addScaledVector(by, -chestZ.dot(by)).normalize();
    bx.crossVectors(by, bz);
    frame(out.q[BONE.head], bx, by, bz);
    bone(SH_L, EL_L, chestZ, out.q[BONE.upperL]);
    bone(EL_L, HD_L, chestZ, out.q[BONE.foreL]);
    out.q[BONE.handL].copy(out.q[BONE.foreL]);
    bone(SH_R, EL_R, chestZ, out.q[BONE.upperR]);
    bone(EL_R, HD_R, chestZ, out.q[BONE.foreR]);
    out.q[BONE.handR].copy(out.q[BONE.foreR]);
    bone(HIP_L, KN_L, hipsZ, out.q[BONE.thighL]);
    bone(KN_L, FT_L, hipsZ, out.q[BONE.shinL]);
    out.q[BONE.footL].copy(out.q[BONE.shinL]);
    bone(HIP_R, KN_R, hipsZ, out.q[BONE.thighR]);
    bone(KN_R, FT_R, hipsZ, out.q[BONE.shinR]);
    out.q[BONE.footR].copy(out.q[BONE.shinR]);
  }

  /** The figure's pose as it is now: limp from the points, or getting up. */
  private toPose(): void {
    const p = this.p;
    if (this.phase === 'fly') {
      // Drawn about the ground under the hips, unturned: the joints' turns are the scene's.
      this.feet.set(p[PELVIS * 3], this.ground[PELVIS], p[PELVIS * 3 + 2]);
      this.floor = this.ground[PELVIS];
      this.heading = 0;
      this.frameOf(this.mocap);
    } else if (this.phase === 'rise') {
      const clip = mocapClip(GET_UP)!;
      clip.sample(this.riseT, this.mocap);
      const w = Math.min(1, this.riseT / BLEND);
      if (w < 1) {
        // From as it lay into the clip.
        const k = 1 - w * w * (3 - 2 * w);
        blendMocap(this.mocap, this.lying, k);
      }
    }
    this.pose.mocap = this.mocap;
    this.pose.down = 0;
    this.pose.hold = false;
    this.pose.bend = undefined;
    this.pose.arms = undefined;
    this.pose.phoneAtEar = false;
  }

  /** Where the figure is drawn: its feet, turned. */
  matrix(out: THREE.Matrix4): THREE.Matrix4 {
    return out.makeRotationY(this.heading).setPosition(this.feet);
  }
}

/**
 * Everyone lying limp at once, up to a few dozen (the oldest gets up first): stepped together.
 * Those owned by no one (pulled out of a car, thrown off a scooter) are drawn here, and handed on
 * (`onUp`) once they're on their feet; the crowd and the player draw their own.
 */
export class Ragdolls {
  readonly list: { rag: Ragdoll; own: boolean; onUp?: (rag: Ragdoll) => void }[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly bodies: Mover[] = [];
  private readonly world: RagdollWorld = { ground: () => 0, solid: () => {}, bodies: this.bodies };
  private readonly vel = new THREE.Vector3();

  constructor(private readonly max = 24) {}

  /** A new limp body for `look` (`own`: drawn and handed on by whoever asked). */
  spawn(look: Look | null, own: boolean, onUp?: (rag: Ragdoll) => void): Ragdoll {
    if (this.list.length >= this.max) {
      // The one down longest gets up at once (one who could, before one lying there hurt).
      const k = Math.max(0, this.list.findIndex((e) => !e.rag.out));
      const [old] = this.list.splice(k, 1);
      old.rag.phase = 'done';
      if (!old.rag.out) old.onUp?.(old.rag);
    }
    const rag = new Ragdoll(look, Ragdoll.scaleOf(look));
    this.list.push({ rag, own, onUp });
    return rag;
  }

  /** Lets go of the hurt ones nobody owns lying farther than r from (x, y) (map): left behind. */
  prune(x: number, y: number, r: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      if (!e.own && e.rag.out && Math.hypot(e.rag.x - x, e.rag.y - y) > r) this.list.splice(i, 1);
    }
  }

  /** Lets go of one (its owner is done with it). */
  remove(rag: Ragdoll): void {
    const i = this.list.findIndex((e) => e.rag === rag);
    if (i >= 0) this.list.splice(i, 1);
  }

  get count(): number {
    return this.list.length;
  }

  /** Everyone up at once (a teleport): those nobody owns are handed on where they lie. */
  clear(): void {
    for (const e of this.list.splice(0)) {
      e.rag.phase = 'done';
      if (!e.own) e.onUp?.(e.rag);
    }
  }

  /**
   * Steps them all. `world` gives the ground, walls and posts; `near(x, y, z, out)` the vehicles
   * near a body's hips.
   */
  update(dt: number, world: Omit<RagdollWorld, 'bodies'>, near: (x: number, y: number, z: number, out: Mover[]) => void): void {
    this.world.ground = world.ground;
    this.world.solid = world.solid;
    this.world.water = world.water;
    this.world.splash = world.splash;
    // Bodies down near each other: the frame cut finer, so one thrown hard doesn't pass through
    // another between frames (ISSUES P37).
    const pairs: [Ragdoll, Ragdoll][] = [];
    let fastest = 0;
    for (let i = 0; i < this.list.length; i++) {
      const a = this.list[i].rag;
      if (a.phase !== 'fly') continue;
      for (let j = i + 1; j < this.list.length; j++) {
        const b = this.list[j].rag;
        if (b.phase !== 'fly' || Math.abs(a.x - b.x) > 3 || Math.abs(a.y - b.y) > 3 || Math.abs(a.z - b.z) > 3) continue;
        pairs.push([a, b]);
        fastest = Math.max(fastest, a.speed(), b.speed());
      }
    }
    const n = pairs.length ? Math.min(6, Math.max(1, Math.ceil((fastest * dt) / 0.12))) : 1;
    for (let k = 0; k < n; k++) {
      this.step(dt / n, world, near);
      for (const [a, b] of pairs) if (a.phase === 'fly' && b.phase === 'fly') this.contact = Math.max(this.contact, Ragdoll.collide(a, b));
    }
  }

  private step(dt: number, world: Omit<RagdollWorld, 'bodies'>, near: (x: number, y: number, z: number, out: Mover[]) => void): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      const r = e.rag;
      this.bodies.length = 0;
      if (r.phase === 'fly') near(r.x, r.y, r.z, this.bodies);
      r.update(dt, this.world);
      // Flying into someone standing: they go over too, and take some of its speed (ISSUES P27).
      if (r.phase === 'fly' && world.bowl) {
        const u = r.velocity(this.vel);
        if (u.x * u.x + u.z * u.z > 9) {
          const lost = world.bowl(r, r.x, r.y, r.z, u.x, -u.z);
          if (lost > 0) r.hit(-u.x * lost, 0, -u.z * lost, 5, 6, 1);
        }
      }
      if (r.phase === 'done' && !e.own) {
        this.list.splice(i, 1);
        e.onUp?.(r);
      } else if (r.phase === 'swim' && !e.own) {
        // Afloat, and nobody's own: the crowd takes them on as a swimmer (ISSUES P41).
        this.list.splice(i, 1);
        if (this.onSwim) this.onSwim(r);
        else e.onUp?.(r);
      }
    }
  }

  /** The deepest two bodies have been in each other (m), for the checks. */
  contact = 0;
  /** Someone afloat who isn't the crowd's or the player's (main.ts: the crowd takes them on, ISSUES P41). */
  onSwim: ((rag: Ragdoll) => void) | null = null;

  /**
   * A car going up at map point (x, y), height z (ISSUES V16): bodies already down within `radius`
   * m are thrown again, away from it and up, the nearer the harder (`power` 1: a car's blast).
   */
  blast(x: number, y: number, z: number, radius: number, power: number): void {
    for (const e of this.list) {
      const r = e.rag;
      if (r.phase === 'done' || Math.abs(r.z - z) > 3) continue;
      const dx = r.x - x, dy = r.y - y, d = Math.hypot(dx, dy), f = 1 - d / radius;
      if (f <= 0) continue;
      const go = power * 12 * f, ux = dx / (d || 1), uy = dy / (d || 1);
      r.hit(ux * go, 2 + power * 5 * f, -uy * go, 5, 6, 1);
    }
  }

  /** Draws the bodies nobody else draws. */
  draw(add: (m: THREE.Matrix4, look: Look, pose: Pose, ground?: number) => void): void {
    for (const e of this.list) if (!e.own && e.rag.look && e.rag.phase !== 'done') add(e.rag.matrix(this.m), e.rag.look, e.rag.pose, e.rag.floor);
  }
}
