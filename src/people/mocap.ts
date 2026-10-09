import * as THREE from 'three';

// Motion-captured clips (Quaternius' Universal Animation Library 1 and 2, CC0) on the figures' own
// joints, baked by scripts/bake-mocap.mjs into public/data/mocap.bin. Each of a figure's 15 parts
// takes the turn of the matching bone in the clip and keeps its own length (figures.ts places them).
// Rotations are in the figure's frame: y up, facing +z, its left at +x. Until the file has loaded
// (or if it fails), figures move by the made-up swing in walkPose as before.

/** The figure's joints driven by a clip, in the order MocapPose.q keeps them. */
export const MOCAP_BONES = [
  'hips', 'chest', 'head',
  'upperL', 'foreL', 'handL', 'upperR', 'foreR', 'handR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR',
] as const;
export type MocapBone = (typeof MOCAP_BONES)[number];
export const BONE = Object.fromEntries(MOCAP_BONES.map((b, i) => [b, i])) as Record<MocapBone, number>;
const N = MOCAP_BONES.length;
const STRIDE = 3 + N * 4;
/** The arm joints, which a pose may keep while the rest is toned down. */
const ARMS: number[] = [BONE.upperL, BONE.foreL, BONE.handL, BONE.upperR, BONE.foreR, BONE.handR];

/** One figure's joints this frame: where the hips are from standing (m), and each joint's turn. */
export interface MocapPose {
  hip: THREE.Vector3;
  q: THREE.Quaternion[];
}

export const newMocapPose = (): MocapPose => ({ hip: new THREE.Vector3(), q: MOCAP_BONES.map(() => new THREE.Quaternion()) });

export function copyMocap(out: MocapPose, from: MocapPose): MocapPose {
  out.hip.copy(from.hip);
  for (let i = 0; i < N; i++) out.q[i].copy(from.q[i]);
  return out;
}

const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();

export class MocapClip {
  /** The pose about which the clip moves (its frames averaged): a walk's is someone standing mid-step. */
  readonly mean = newMocapPose();

  constructor(
    readonly name: string,
    readonly duration: number,
    readonly loop: boolean,
    /** Where in the cycle (0..1) the left foot is furthest ahead, to line clips up with a step phase. */
    readonly leftForward: number,
    /** For a walk or a run, the speed its steps were made for (m/s): a foot on the ground stays put at it. */
    readonly speed: number,
    private readonly frames: number,
    private readonly data: Int16Array,
    private readonly offset: number,
    private readonly hipUnit: number,
  ) {
    // Hips averaged; turns summed on one side of the sphere and normalised.
    const sum = new Float64Array(STRIDE);
    for (let f = 0; f < frames; f++) {
      const o = offset + f * STRIDE;
      for (let k = 0; k < 3; k++) sum[k] += data[o + k];
      for (let b = 0; b < N; b++) {
        const j = o + 3 + b * 4, s = 3 + b * 4;
        const flip = sum[s] * data[j] + sum[s + 1] * data[j + 1] + sum[s + 2] * data[j + 2] + sum[s + 3] * data[j + 3] < 0 ? -1 : 1;
        for (let k = 0; k < 4; k++) sum[s + k] += flip * data[j + k];
      }
    }
    this.mean.hip.set(sum[0], sum[1], sum[2]).divideScalar(frames * hipUnit);
    for (let b = 0; b < N; b++) this.mean.q[b].set(sum[3 + b * 4], sum[4 + b * 4], sum[5 + b * 4], sum[6 + b * 4]).normalize();
  }

  /** Ground one cycle covers at the speed it was made for (m). */
  get stride(): number {
    return this.speed * this.duration;
  }

  /** The pose `t` seconds in: a loop wraps round, a one-off holds its first and last frames. */
  sample(t: number, out: MocapPose): MocapPose {
    const span = this.loop ? this.frames : this.frames - 1;
    let f = (t / this.duration) * span;
    f = this.loop ? ((f % span) + span) % span : THREE.MathUtils.clamp(f, 0, span);
    const i0 = Math.min(Math.floor(f), this.frames - 1);
    const i1 = this.loop ? (i0 + 1) % this.frames : Math.min(i0 + 1, this.frames - 1);
    const a = f - Math.floor(f);
    const d = this.data, o0 = this.offset + i0 * STRIDE, o1 = this.offset + i1 * STRIDE;
    out.hip.set(d[o0] + (d[o1] - d[o0]) * a, d[o0 + 1] + (d[o1 + 1] - d[o0 + 1]) * a, d[o0 + 2] + (d[o1 + 2] - d[o0 + 2]) * a).divideScalar(this.hipUnit);
    for (let b = 0; b < N; b++) {
      const j0 = o0 + 3 + b * 4, j1 = o1 + 3 + b * 4;
      qa.set(d[j0], d[j0 + 1], d[j0 + 2], d[j0 + 3]).normalize();
      qb.set(d[j1], d[j1 + 1], d[j1 + 2], d[j1 + 3]).normalize();
      out.q[b].copy(qa).slerp(qb, a);
    }
    return out;
  }

  /**
   * The pose at a step phase (radians, as walkPose takes it: a whole cycle of both steps is 2π and
   * the left foot is furthest ahead at π/2), so clips line up with each other and with the swing.
   */
  atPhase(phase: number, out: MocapPose): MocapPose {
    return this.sample((phase / (Math.PI * 2) - 0.25 + this.leftForward) * this.duration, out);
  }
}

/** Blends `b` into `a` by `w` (0 all a .. 1 all b), into `a`. */
export function blendMocap(a: MocapPose, b: MocapPose, w: number): MocapPose {
  if (w <= 0) return a;
  if (w >= 1) return copyMocap(a, b);
  a.hip.lerp(b.hip, w);
  for (let i = 0; i < N; i++) a.q[i].slerp(b.q[i], w);
  return a;
}

/**
 * Scales how far a pose is from `about` by `k` (0 gives `about`, 1 the pose, over 1 further than
 * the pose): shorter or longer steps, smaller or bigger swings.
 */
export function scaleMocap(out: MocapPose, about: MocapPose, k: number): MocapPose {
  if (k === 1) return out;
  out.hip.sub(about.hip).multiplyScalar(k).add(about.hip);
  for (let i = 0; i < N; i++) out.q[i].copy(qa.copy(about.q[i]).slerp(out.q[i], k));
  return out;
}

const STRAIGHT = newMocapPose();

/**
 * Tones a pose down towards standing straight with the arms at the sides, by `k` (0..1): the clips
 * are acted for games (a wide stance, the arms held out), people in the street are calmer.
 * `arms` false keeps the arms as they are (folded, a phone at the ear).
 */
export function calmMocap(out: MocapPose, k: number, arms = true): MocapPose {
  if (k <= 0) return out;
  out.hip.multiplyScalar(1 - k);
  for (let i = 0; i < N; i++) if (arms || !ARMS.includes(i)) out.q[i].slerp(STRAIGHT.q[i], k);
  return out;
}

// ---------- the library ----------

let clips: Map<string, MocapClip> | null = null;

/** Loads the baked clips; figures move by them from then on. */
export async function loadMocap(url = `${import.meta.env.BASE_URL}data/mocap.bin`): Promise<void> {
  const buf = await (await fetch(url)).arrayBuffer();
  if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'MOCP') throw new Error('mocap: not a baked clip file');
  const len = new DataView(buf).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len))) as {
    bones: string[];
    hipUnit: number;
    clips: { name: string; frames: number; duration: number; loop: boolean; leftForward: number; speed: number; offset: number }[];
  };
  if (header.bones.join() !== MOCAP_BONES.join()) throw new Error("mocap: the file's joints aren't the figures'");
  const data = new Int16Array(buf, 8 + len);
  const out = new Map<string, MocapClip>();
  for (const c of header.clips) out.set(c.name, new MocapClip(c.name, c.duration, c.loop, c.leftForward, c.speed, c.frames, data, c.offset, header.hipUnit));
  clips = out;
}

/** A clip by name, once loaded. */
export function mocapClip(name: string): MocapClip | undefined {
  return clips?.get(name);
}

// ---------- getting about ----------

/** Walking turns into running between these speeds (m/s). */
const RUN_FROM = 2.0, RUN_TO = 2.8;
/** Standing turns into walking up to this speed (m/s). */
const STAND_TO = 0.3;

/** How someone gets about: the clips for standing, walking and running. */
export interface Gait {
  /** Standing still (null: as the walk's mean, as someone carrying something stands). */
  idle: string | null;
  walk: string;
  /** Running and sprinting (none: they only walk). */
  run?: string;
  sprint?: string;
  /** How far the standing clip is toned down (calmMocap), and whether its arms are kept. */
  calm?: number;
  calmArms?: boolean;
  /** A clip whose right arm is kept whatever the rest does (a phone held to the ear). */
  armR?: string;
}

export const WALKING: Gait = { idle: 'Idle_Loop', walk: 'Walk_Loop', run: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop', calm: 0.5 };
/** On the phone, held to the ear standing and walking. */
export const ON_PHONE: Gait = { ...WALKING, idle: 'Idle_TalkingPhone_Loop', calmArms: false, armR: 'Idle_TalkingPhone_Loop' };
/** Standing with the arms folded. */
export const ARMS_FOLDED: Gait = { ...WALKING, idle: 'Idle_FoldArms_Loop', calmArms: false };
/** Carrying something in both arms in front (a parcel, a watermelon): no clip of their own for standing. */
export const CARRYING: Gait = { ...WALKING, idle: null, walk: 'Walk_Carry_Loop' };

/**
 * For a walk or run clip at `speed`: how much quicker the steps and how much longer. Stride times
 * cadence is the speed, so a planted foot stays put; away from the clip's own speed people change
 * the length of their steps a little more than how fast they take them.
 */
function fit(clip: MocapClip, speed: number): [cadence: number, reach: number] {
  const r = Math.max(0.05, speed / clip.speed);
  return [r ** 0.4, Math.min(1.35, r ** 0.6)];
}

/** Cycles a second of the step cycle at `speed` (m/s). */
function cadence(speed: number, walk: MocapClip, run?: MocapClip, sprint?: MocapClip): number {
  const w = fit(walk, speed)[0] / walk.duration;
  if (!run) return w;
  let r = fit(run, speed)[0] / run.duration;
  if (sprint && speed > run.speed) {
    r = speed >= sprint.speed
      ? fit(sprint, speed)[0] / sprint.duration
      : speed / THREE.MathUtils.lerp(run.stride, sprint.stride, (speed - run.speed) / (sprint.speed - run.speed));
  }
  return THREE.MathUtils.lerp(w, r, THREE.MathUtils.smoothstep(speed, RUN_FROM, RUN_TO));
}

const clipsOf = (g: Gait) => [mocapClip(g.walk), g.run ? mocapClip(g.run) : undefined, g.sprint ? mocapClip(g.sprint) : undefined] as const;

/**
 * Advances a step cycle `phase` (radians, 2π a cycle) by `dt` at `speed` (m/s), so the steps keep
 * pace with the ground covered. Returns the old phase if the clips aren't loaded.
 */
export function stepPhase(phase: number, speed: number, dt: number, gait: Gait = WALKING): number {
  const [walk, run, sprint] = clipsOf(gait);
  if (!walk || speed <= 0) return phase;
  return phase + dt * Math.PI * 2 * cadence(speed, walk, run, sprint);
}

const tmpRun = newMocapPose(), tmpOther = newMocapPose();

/**
 * Poses `out` for someone going at `speed` (m/s) at step phase `phase`, standing by the idle clip
 * `time` seconds in when still. Returns false (leaving `out` alone) if the clips aren't loaded.
 */
export function gaitPose(out: MocapPose, speed: number, phase: number, time: number, gait: Gait = WALKING): boolean {
  const [walk, run, sprint] = clipsOf(gait);
  if (!walk) return false;
  scaleMocap(walk.atPhase(phase, out), walk.mean, fit(walk, Math.max(speed, 1e-3))[1]);
  const toRun = run ? THREE.MathUtils.smoothstep(speed, RUN_FROM, RUN_TO) : 0;
  if (run && toRun > 0) {
    run.atPhase(phase, tmpRun);
    if (sprint && speed > run.speed) {
      blendMocap(tmpRun, sprint.atPhase(phase, tmpOther), Math.min(1, (speed - run.speed) / (sprint.speed - run.speed)));
      if (speed > sprint.speed) scaleMocap(tmpRun, sprint.mean, fit(sprint, speed)[1]);
    } else {
      scaleMocap(tmpRun, run.mean, fit(run, speed)[1]);
    }
    blendMocap(out, tmpRun, toRun);
  }
  const still = 1 - THREE.MathUtils.smoothstep(speed, 0, STAND_TO);
  if (still > 0) {
    const idle = gait.idle ? mocapClip(gait.idle) : undefined;
    if (idle) calmMocap(idle.sample(time, tmpOther), gait.calm ?? 0, gait.calmArms ?? true);
    else copyMocap(tmpOther, walk.mean);
    blendMocap(out, tmpOther, still);
  }
  const arm = gait.armR ? mocapClip(gait.armR) : undefined;
  if (arm) {
    arm.sample(time, tmpOther);
    for (const b of [BONE.upperR, BONE.foreR, BONE.handR]) out.q[b].copy(tmpOther.q[b]);
  }
  return true;
}
