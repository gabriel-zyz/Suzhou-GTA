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

async function readClips(url: string, into: Map<string, MocapClip>): Promise<void> {
  const buf = await (await fetch(url)).arrayBuffer();
  if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'MOCP') throw new Error(`mocap: ${url} is not a baked clip file`);
  const len = new DataView(buf).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len))) as {
    bones: string[];
    hipUnit: number;
    clips: { name: string; frames: number; duration: number; loop: boolean; leftForward: number; speed: number; offset: number }[];
  };
  if (header.bones.join() !== MOCAP_BONES.join()) throw new Error("mocap: the file's joints aren't the figures'");
  const data = new Int16Array(buf, 8 + len);
  for (const c of header.clips) into.set(c.name, new MocapClip(c.name, c.duration, c.loop, c.leftForward, c.speed, c.frames, data, c.offset, header.hipUnit));
}

/**
 * Loads the baked clips; figures move by them from then on: Quaternius' (bake-mocap.mjs) and the
 * CMU database's real walkers (bake-cmu.mjs). Without the CMU file people still move, by the others.
 */
export async function loadMocap(base = `${import.meta.env.BASE_URL}data/`): Promise<void> {
  const out = new Map<string, MocapClip>();
  const cmu = readClips(`${base}mocap-cmu.bin`, out).catch((e) => console.warn('mocap: CMU clips not loaded', e));
  await readClips(`${base}mocap.bin`, out);
  await cmu;
  clips = out;
  paces.clear();
}

/** A clip by name, once loaded. */
export function mocapClip(name: string): MocapClip | undefined {
  return clips?.get(name);
}

// ---------- getting about ----------

/** Standing turns into walking up to this speed (m/s). */
const STAND_TO = 0.3;
/** Past the fastest clip the steps lengthen up to this much, and quicken for the rest. */
const MAX_REACH = 1.35;

/** How someone gets about: the clips for standing, and for each pace from a stroll to a sprint. */
export interface Gait {
  /** What sort: an everyday walk, or one that keeps its arms (phone, folded) or carries something. */
  kind?: 'phone' | 'folded' | 'carry';
  /** Standing still (null: as the walk's mean, as someone carrying something stands). */
  idle: string | null;
  /** Their own walk, the slowest pace. */
  walk: string;
  /** Quicker paces, in order (a brisk walk, a jog, a run, a sprint): blended between by speed. */
  faster?: string[];
  /** How far the standing clip is toned down (calmMocap), and whether its arms are kept. */
  calm?: number;
  calmArms?: boolean;
  /** A clip whose right arm is kept whatever the rest does (a phone held to the ear). */
  armR?: string;
  /** The standing clip's movement made bigger by this (an argument's gestures, ISSUES P39). */
  idleScale?: number;
}

/** One man's walk to sprint (CMU subject 16, as Taipei Rush), and a sprint off a track. */
const PACES = ['cmu_walk_fast', 'cmu_jog', 'cmu_run', 'Sprint_Loop'];
export const WALKING: Gait = { idle: 'cmu_wait', walk: 'cmu_walk', faster: PACES, calm: 0 };
/** On the phone, held to the ear standing and walking. */
export const ON_PHONE: Gait = { ...WALKING, kind: 'phone', idle: 'Idle_TalkingPhone_Loop', calm: 0.5, calmArms: false, armR: 'Idle_TalkingPhone_Loop' };
/** Standing with the arms folded. */
export const ARMS_FOLDED: Gait = { ...WALKING, kind: 'folded', idle: 'Idle_FoldArms_Loop', calm: 0.5, calmArms: false };
/** Carrying something in both arms in front (a parcel, a watermelon): no clip of their own for standing. */
export const CARRYING: Gait = { kind: 'carry', idle: null, walk: 'Walk_Carry_Loop', faster: ['cmu_jog', 'cmu_run'] };

const styled = new Map<string, Gait>();
/** A gait walked and stood in someone's own way (CMU clips): the same object for the same style. */
export function ownStyle(base: Gait, walk: string, idle?: string): Gait {
  if (base.kind === 'carry') return base;
  const key = `${base.kind ?? ''}|${walk}|${idle ?? ''}`;
  let g = styled.get(key);
  if (!g) {
    g = { ...base, walk, idle: base.kind ? base.idle : idle ?? base.idle };
    styled.set(key, g);
  }
  return g;
}

/** A gait's clips that are loaded, slowest first. */
const paces = new Map<Gait, MocapClip[]>();
function pacesOf(g: Gait): MocapClip[] {
  let list = paces.get(g);
  if (!list) {
    list = [g.walk, ...(g.faster ?? [])].map((n) => mocapClip(n)).filter((c): c is MocapClip => !!c && c.speed > 0);
    // Someone's own walk can be quicker than the brisk walk that follows it: those it outpaces are left out.
    list = list.filter((c, i) => i === 0 || c.speed > list![0].speed + 0.1);
    list.sort((a, b) => a.speed - b.speed);
    if (clips) paces.set(g, list);
  }
  return list;
}

/** Which two clips (by index) and how much of the second for `speed`, and past either end how much longer the steps. */
interface Mix { i: number; j: number; w: number; reach: number; cadence: number }
const mix: Mix = { i: 0, j: 0, w: 0, reach: 1, cadence: 1 };

function mixFor(list: MocapClip[], speed: number): Mix {
  const n = list.length, v = Math.max(speed, 1e-3);
  mix.reach = 1;
  if (v <= list[0].speed || n === 1) {
    // Slower than the slowest (or quicker than the only one): shorter and slower steps, about evenly.
    const c = list[0], r = v / c.speed;
    mix.i = mix.j = 0;
    mix.w = 0;
    mix.reach = Math.min(MAX_REACH, r ** 0.6);
    mix.cadence = r / mix.reach / c.duration;
    return mix;
  }
  const last = list[n - 1];
  if (v >= last.speed) {
    const r = v / last.speed;
    mix.i = mix.j = n - 1;
    mix.w = 0;
    mix.reach = Math.min(MAX_REACH, r ** 0.6);
    mix.cadence = r / mix.reach / last.duration;
    return mix;
  }
  let i = 0;
  while (list[i + 1].speed < v) i++;
  const a = list[i], b = list[i + 1];
  mix.i = i;
  mix.j = i + 1;
  mix.w = (v - a.speed) / (b.speed - a.speed);
  // A cycle covers the blended stride: the steps keep pace with the ground.
  const stride = THREE.MathUtils.lerp(a.stride, b.stride, mix.w), cycle = THREE.MathUtils.lerp(a.duration, b.duration, mix.w);
  mix.cadence = THREE.MathUtils.clamp(v / stride, 0.5 / cycle, 1.5 / cycle);
  return mix;
}

/**
 * Advances a step cycle `phase` (radians, 2π a cycle) by `dt` at `speed` (m/s), so the steps keep
 * pace with the ground covered. Returns the old phase if the clips aren't loaded.
 */
export function stepPhase(phase: number, speed: number, dt: number, gait: Gait = WALKING): number {
  const list = pacesOf(gait);
  if (!list.length || speed <= 0) return phase;
  return phase + dt * Math.PI * 2 * mixFor(list, speed).cadence;
}

const tmpRun = newMocapPose(), tmpOther = newMocapPose();

/**
 * Poses `out` for someone going at `speed` (m/s) at step phase `phase`, standing by the idle clip
 * `time` seconds in when still. Returns false (leaving `out` alone) if the clips aren't loaded.
 */
export function gaitPose(out: MocapPose, speed: number, phase: number, time: number, gait: Gait = WALKING): boolean {
  const list = pacesOf(gait);
  if (!list.length) return false;
  const m = mixFor(list, speed);
  list[m.i].atPhase(phase, out);
  if (m.w > 0) blendMocap(out, list[m.j].atPhase(phase, tmpRun), m.w);
  else if (m.reach !== 1) scaleMocap(out, list[m.i].mean, m.reach);
  const still = 1 - THREE.MathUtils.smoothstep(speed, 0, STAND_TO);
  if (still > 0) {
    const idle = gait.idle ? mocapClip(gait.idle) : undefined;
    if (idle) {
      calmMocap(idle.sample(time, tmpOther), gait.calm ?? 0, gait.calmArms ?? true);
      if (gait.idleScale) scaleMocap(tmpOther, idle.mean, gait.idleScale);
    }
    else copyMocap(tmpOther, list[0].mean);
    blendMocap(out, tmpOther, still);
  }
  const arm = gait.armR ? mocapClip(gait.armR) : undefined;
  if (arm) {
    arm.sample(time, tmpOther);
    for (const b of [BONE.upperR, BONE.foreR, BONE.handR]) out.q[b].copy(tmpOther.q[b]);
  }
  return true;
}
