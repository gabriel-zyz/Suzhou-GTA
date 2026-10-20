import * as THREE from 'three';
import { BODY, SHIN, THIGH } from './body';
import { BONE, type MocapPose } from './mocap';
import { along, ease, frameTo, lean, limb, type Dir, type Keys } from './posing';
import type { HandAim } from './figures';

// The player's moves on foot that no clip has (ISSUES P43): over a low wall or railing, a roll on
// landing from high up at a run, the knees giving on a hard landing standing, a stagger off a wall.
// Poses by hand, in the figure's frame (y up, facing +z, its left +x); hands and feet that must be
// on something (the wall's top, the ground) are put there by the caller's reach.

const ty = new THREE.Vector3(), tz = new THREE.Vector3();
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();

/** The spine and head leant forward by `a` (rad; the chest `c` more, the head `h` from upright). */
function trunk(out: MocapPose, a: number, c: number, h: number): void {
  frameTo(out.q[BONE.hips], lean([0, 1, 0], a, ty), lean([0, 0, 1], a, tz));
  frameTo(out.q[BONE.chest], lean([0, 1, 0], a + c, ty), lean([0, 0, 1], a + c, tz));
  frameTo(out.q[BONE.head], lean([0, 1, 0], h, ty), lean([0, 0, 1], h, tz));
}

/** One side's arm and leg, pointing as given in the figure's frame (left side; x flips for the right). */
function side(out: MocapPose, s: number, upper: Dir, fore: Dir, thigh: Dir, shin: Dir): void {
  const f = (v: Dir): Dir => [v[0] * s, v[1], v[2]];
  const L = s > 0;
  limb(out.q[L ? BONE.upperL : BONE.upperR], f(upper), 0, [0, 0, 1]);
  limb(out.q[L ? BONE.foreL : BONE.foreR], f(fore), 0, [0, 1, 0]);
  out.q[L ? BONE.handL : BONE.handR].copy(out.q[L ? BONE.foreL : BONE.foreR]);
  limb(out.q[L ? BONE.thighL : BONE.thighR], f(thigh), 0, [0, 0, 1]);
  limb(out.q[L ? BONE.shinL : BONE.shinR], f(shin), 0, [0, 0, 1]);
  out.q[L ? BONE.footL : BONE.footR].copy(out.q[L ? BONE.shinL : BONE.shinR]);
}

// Over a railing or a low wall (u 0..1 through the move), stepped over one leg at a time: the hands
// go down on the top, the leading leg (the left) comes up and over and down on the far side while
// the other still stands, the body goes over on the hands turned a little to the right, and the
// trailing leg follows it over. The feet are put where they go by the caller (reach); these are the
// body and the arms.
/** The arms (upper, fore) when not on the top: reaching for it, then out for balance coming down. */
const ARMS: Keys = [
  [0.0, [0.15, -0.6, 0.8], [0.1, -0.5, 0.85]],
  [0.3, [0.2, -0.8, 0.55], [0.12, -0.9, 0.4]],
  [0.75, [0.3, -0.85, -0.3], [0.2, -0.95, -0.1]],
  [1.0, [0.12, -1, 0.05], [0.08, -1, 0.15]],
];
const qy = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);

/** Over it `u` (0..1) through: leant over the hands, and turned `turn` rad (to the left; right is less than 0) at the waist and above. */
export function vaultPose(out: MocapPose, u: number, turn: number): void {
  const a = 0.12 + 0.4 * ease(Math.min(1, u / 0.3)) - 0.45 * ease(Math.max(0, (u - 0.7) / 0.3));
  out.hip.set(0, 0, 0);
  trunk(out, a, 0.08, a - 0.35);
  const [up, fore] = along(ARMS, u, 1);
  // Legs standing; the feet go where the caller puts them.
  side(out, 1, up, fore, [0.06, -1, 0.05], [0.04, -1, -0.05]);
  side(out, -1, up, fore, [0.06, -1, 0.05], [0.04, -1, -0.05]);
  if (turn) {
    qy.setFromAxisAngle(Y, turn);
    for (const b of [BONE.hips, BONE.chest, BONE.head, BONE.upperL, BONE.foreL, BONE.handL, BONE.upperR, BONE.foreR, BONE.handR]) out.q[b].premultiply(qy);
  }
}

/** A roll turns over as a ball this wide would (m): a turn of it covers 2π·ROLL_R of ground. */
export const ROLL_R = 0.38;
const qr = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), down = new THREE.Vector3();
const hips = new THREE.Vector3(), neck = new THREE.Vector3(), knee = new THREE.Vector3(), elbow = new THREE.Vector3(), pt = new THREE.Vector3();
/** How far above the ground the lowest joint stays (m): the body's own thickness round it. */
const SKIN = 0.1;

/**
 * A forward roll, turned `turn` rad over (0..2π) about the left-right axis, curled `curl` (0
 * crouched over, 1 tucked tight): off the hands, over the shoulder and back onto the feet, the chin
 * to the chest and the arms round the shins. The hips go where the lowest of the joints just
 * touches the ground, centred over the feet's origin.
 */
export function rollPose(out: MocapPose, turn: number, curl: number): void {
  const k = ease(curl);
  trunk(out, 0.9 + 0.5 * k, 0.3 + 0.5 * k, 1.8 + 0.6 * k);
  const thigh: Dir = [0.14, -0.35 + 0.6 * k, 0.94], shin: Dir = [0.08, -1, -0.35 * k];
  const upper: Dir = [0.22, -0.4 - 0.15 * k, 0.85], fore: Dir = [0.1, -0.6 - 0.3 * k, 0.6 - 0.25 * k];
  side(out, 1, upper, fore, thigh, shin);
  side(out, -1, upper, fore, thigh, shin);
  qr.setFromAxisAngle(X, turn);
  for (const q of out.q) q.premultiply(qr);
  // Coming up off the back the arms let go of the shins and reach on, to come up to the feet.
  const reach = ease(THREE.MathUtils.clamp((turn - 2.6) / 1.6, 0, 1));
  if (reach > 0) {
    for (const [u, f, h, sgn] of [[BONE.upperL, BONE.foreL, BONE.handL, 1], [BONE.upperR, BONE.foreR, BONE.handR, -1]]) {
      limb(qa, [0.25 * sgn, -0.45, 0.85], 0, [0, 0, 1]);
      limb(qb, [0.15 * sgn, -0.25, 0.95], 0, [0, 1, 0]);
      out.q[u].slerp(qa, reach);
      out.q[f].slerp(qb, reach);
      out.q[h].copy(out.q[f]);
    }
  }
  // Where the joints end up about the hips (each bone runs along its −y), lowest and middle.
  let low = 0, mid = 0, n = 0;
  const at = (q: THREE.Quaternion, len: number, from: THREE.Vector3, into = pt) => into.copy(from).add(down.set(0, -len, 0).applyQuaternion(q));
  const see = (v: THREE.Vector3) => { low = Math.min(low, v.y); mid += v.z; n++; };
  see(hips.set(0, 0, 0));
  see(at(out.q[BONE.chest], -BODY.torso, hips, neck));
  see(at(out.q[BONE.head], -0.22, neck));
  for (const [t, sh, u, f] of [[BONE.thighL, BONE.shinL, BONE.upperL, BONE.foreL], [BONE.thighR, BONE.shinR, BONE.upperR, BONE.foreR]]) {
    see(at(out.q[t], THIGH, hips, knee));
    see(at(out.q[sh], SHIN, knee));
    see(at(out.q[u], BODY.upLen, neck, elbow));
    see(at(out.q[f], BODY.foLen, elbow));
  }
  out.hip.set(0, SKIN - low - BODY.hipY, -mid / n);
}

/** Down on the knees from a hard landing, `k` (0..1) of the way: the hips low, leant over the knees, the hands out in front. */
export function crouchPose(out: MocapPose, k: number): void {
  const e = ease(k);
  out.hip.set(0, -0.38 * e, -0.05 * e);
  trunk(out, 0.55 * e, 0.1 * e, 0.2 * e);
  const upper: Dir = [0.25, -0.75, 0.6], fore: Dir = [0.15, -0.55, 0.8];
  // The legs are put by the feet on the ground (the caller's reach); these are only the start.
  const thigh: Dir = [0.1, -0.55, 0.83], shin: Dir = [0.05, -0.95, -0.3];
  side(out, 1, upper, fore, thigh, shin);
  side(out, -1, upper, fore, thigh, shin);
}

/**
 * The arms thrown out to keep from falling, staggering `k` (0..1) and leant back off a wall (`back`)
 * or forward into someone: put over a walking pose.
 */
export function staggerArms(out: MocapPose, k: number, back: boolean, t: number): void {
  const flail = Math.sin(t * 11) * 0.25;
  for (const s of [1, -1]) {
    const upper: Dir = [0.85 * s, back ? 0.25 + flail * s : -0.1 + flail * s, back ? 0.45 : 0.6];
    const fore: Dir = [0.5 * s, back ? 0.6 : 0.2, 0.6];
    limb(qa, upper, 0, [0, 0, 1]);
    limb(qb, fore, 0, [0, 1, 0]);
    const U = s > 0 ? BONE.upperL : BONE.upperR, F = s > 0 ? BONE.foreL : BONE.foreR, H = s > 0 ? BONE.handL : BONE.handR;
    out.q[U].slerp(qa, k);
    out.q[F].slerp(qb, k);
    out.q[H].copy(out.q[F]);
  }
}

// Fists and hands (ISSUES P44): a guard with the fists up by the chin, a jab or a hook or an
// uppercut thrown from it and back, a shove with both hands. Laid over a standing or walking pose,
// arms and a twist of the chest into the blow; the legs keep stepping as they were. Directions are
// for the left arm (x flips for the right).
export type Strike = 'jab' | 'hook' | 'upper' | 'shove';
type Arm = [Dir, Dir];
const GUARD: Arm = [[0.3, -0.7, 0.6], [-0.25, 0.8, 0.5]];
const THROWN: Record<Exclude<Strike, 'shove'>, Arm> = {
  jab: [[-0.05, 0.12, 1], [-0.05, 0.1, 1]],
  hook: [[0.75, 0.25, 0.6], [-0.85, 0.1, 0.5]],
  upper: [[0.1, -0.25, 0.95], [-0.1, 0.95, 0.3]],
};
const SHOVE_FROM: Arm = [[0.25, -0.65, 0.7], [0.05, 0.35, 0.95]];
const SHOVE_TO: Arm = [[0.22, 0.05, 1], [0.15, 0.1, 1]];
/** Which hand each blow is thrown with: +1 the left, -1 the right. */
export const STRIKE_HAND: Record<Strike, number> = { jab: -1, hook: 1, upper: -1, shove: 0 };
/** Through a blow (0..1) where it lands: the arm straight, the hand on them. */
export const STRIKE_LANDS = 0.32;

const mixArm = (a: Arm, b: Arm, t: number): Arm => [
  [a[0][0] + (b[0][0] - a[0][0]) * t, a[0][1] + (b[0][1] - a[0][1]) * t, a[0][2] + (b[0][2] - a[0][2]) * t],
  [a[1][0] + (b[1][0] - a[1][0]) * t, a[1][1] + (b[1][1] - a[1][1]) * t, a[1][2] + (b[1][2] - a[1][2]) * t],
];

/** One arm (s +1 left, -1 right) blended `w` of the way to pointing as given. */
function armTo(out: MocapPose, s: number, [upper, fore]: Arm, w: number): void {
  if (w <= 0) return;
  const L = s > 0;
  limb(qa, [upper[0] * s, upper[1], upper[2]], 0, [0, 0, 1]);
  limb(qb, [fore[0] * s, fore[1], fore[2]], 0, [0, 1, 0]);
  out.q[L ? BONE.upperL : BONE.upperR].slerp(qa, w);
  out.q[L ? BONE.foreL : BONE.foreR].slerp(qb, w);
  out.q[L ? BONE.handL : BONE.handR].copy(out.q[L ? BONE.foreL : BONE.foreR]);
}

/**
 * The fists up (`guard` 0..1 of the way), and a blow `u` (0..1) through, or none: out fast to
 * STRIKE_LANDS, held a moment, back to the guard; the chest turns into it and leans on a little.
 */
export function strikePose(out: MocapPose, guard: number, kind: Strike | null, u: number, palms?: [HandAim, HandAim]): void {
  const g = ease(Math.min(1, guard));
  if (!kind) {
    armTo(out, 1, GUARD, g);
    armTo(out, -1, GUARD, g);
    if (palms) strikeHands(out, palms, g, null, 0);
    return;
  }
  const reach = u < STRIKE_LANDS ? ease(u / STRIKE_LANDS) : u < 0.5 ? 1 : 1 - ease((u - 0.5) / 0.5);
  let twist = 0;
  if (kind === 'shove') {
    const arm = mixArm(SHOVE_FROM, SHOVE_TO, reach), w = Math.max(g, Math.min(1, u * 6, (1 - u) * 6));
    armTo(out, 1, arm, w);
    armTo(out, -1, arm, w);
  } else {
    const hand = STRIKE_HAND[kind];
    armTo(out, hand, mixArm(GUARD, THROWN[kind], reach), Math.max(g, Math.min(1, u * 8, (1 - u) * 5)));
    armTo(out, -hand, GUARD, Math.max(g, 0.85));
    // The shoulder of the hand thrown goes forward: the right's turns the chest left.
    twist = -hand * (kind === 'hook' ? 0.55 : 0.4) * reach;
  }
  if (twist) {
    qy.setFromAxisAngle(Y, twist);
    for (const b of [BONE.chest, BONE.head, BONE.upperL, BONE.foreL, BONE.handL, BONE.upperR, BONE.foreR, BONE.handR]) out.q[b].premultiply(qy);
  }
  if (palms) strikeHands(out, palms, Math.max(g, Math.min(1, u * 8, (1 - u) * 5)), kind, reach);
}

export const newHandAims = (): [HandAim, HandAim] => [0, 1].map(() => ({ point: new THREE.Vector3(), palm: new THREE.Vector3(), w: 0 })) as [HandAim, HandAim];
const fore = new THREE.Vector3(), TO_FACE = new THREE.Vector3(0, 0, -1), DOWN = new THREE.Vector3(0, -1, 0);

/**
 * Which way the hands point and face for a blow (ISSUES P44), `w` of the way: a fist straight on
 * from the forearm, knuckles on, the palm in towards the other in the guard and turning down as a
 * jab or hook goes out (up towards the face for an uppercut); a shove with the fingers up and the
 * palms flat on whoever is shoved.
 */
function strikeHands(out: MocapPose, palms: [HandAim, HandAim], w: number, kind: Strike | null, reach: number): void {
  for (const [i, s] of [[0, 1], [1, -1]] as const) {
    const a = palms[i];
    a.w = w;
    fore.set(0, -1, 0).applyQuaternion(out.q[s > 0 ? BONE.foreL : BONE.foreR]);
    if (kind === 'shove') {
      // Bent back at the wrist, the fingers up and the palm forward: more so as the arms go out.
      a.point.set(0.1 * s, 0.9, 0.2).normalize();
      a.palm.set(0, -0.15, 1);
      a.w = w * (0.5 + 0.5 * reach);
      continue;
    }
    a.point.copy(fore);
    const out_ = kind && STRIKE_HAND[kind] === s ? reach : 0;
    // In the guard the palms face in, towards each other; thrown, a jab's and a hook's turn down, an uppercut's to the face.
    a.palm.set(-s, 0, 0).lerp(kind === 'upper' ? TO_FACE : DOWN, out_);
  }
}
