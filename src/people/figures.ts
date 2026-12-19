import * as THREE from 'three';
import { withLampLight } from '../world/lampLight';
import {
  BODY, CARRIED, FAR, HAIR_KINDS, HAT_KINDS, HEAD_Y, NEAR, NEAR_ONLY, PROP_FRAME, SHIN, SHOULDER_Y, THIGH, UMBRELLA_CANOPY, UMBRELLA_TILT,
  elbowGeometry, forearmGeometry, hairGeometry, hairTexture, handGeometry, hatGeometry, headGeometry, kneeGeometry, neckGeometry, propGeometry,
  shinGeometry, shortSleeveGeometry, shoeGeometry, shoulderGeometry, skirtGeometry, soleGeometry, thighGeometry, torsoGeometry,
  upperArmGeometry, wideSleeveGeometry,
  type Detail, type Frame, type PropKind, type ShoeKind,
} from './body';
import { CHARACTERS, HERO, HOLD_PROP, SKIN_FABRIC, TINTED, isMinor, paintAtlases, paintFaces, tropicalPrint, type Atlas, type Character, type Fabric, type Hold, type Role } from './characters';
import { AnimalBatch } from './animals';
import { BONE, newMocapPose, type MocapPose } from './mocap';
import { BIKE } from '../vehicles/models';
import { ebikeModel } from '../vehicles/ebikeModel';
import { REGION, REGIONS, avatarHdGpu, avatarSheets, avatarShapes, bodyShapes, cookImmediateHd, onAvatarHdEvict, requestAvatarHd, type AvatarSheet, type AvatarShape, type BodyShape } from './bodyMesh';
import { PBR } from '../world/shading';
import { avatarColours, avatarFor } from './avatars';
import { heroHairGeometry } from './heroHair';
import { NIGHT } from '../world/night';
import { RAIN } from '../world/weather';

// People in the street-realistic style: every figure is drawn from shared
// body parts, one InstancedMesh per part, so a whole crowd costs a few dozen
// draw calls. Clothes and faces come from texture atlases, a tile per kind of
// person (src/people/characters.ts). Figures near the camera get the detailed
// parts; the rest get coarse ones. Callers describe each figure every frame
// with begin/add/end.
//
// The parts of the body are skinned to their neighbours, so the body is one
// piece that bends: the ends of an upper arm and a forearm both go half way
// with the other at the elbow and meet, the belly follows the hips and the
// chest the shoulders, a skirt swings with the legs. Each figure's joints go
// into a small float texture every frame (PartSet.skin); a part's vertices
// carry how much they follow the joint above and the one below (aSkin).

/** Which kind of person (an index into CHARACTERS), and a little variation. */
export interface Look {
  type: number;
  scale: number;
  /** Rides a bike or e-bike in the street: puts on a raincoat in the rain (ISSUES B81). */
  coat?: boolean;
  /** Indoors (in a shop): never puts up an umbrella. */
  indoor?: boolean;
  /** Riding an e-bike: a helmet on (ISSUES V49), unless they wear a hat of their own; its colour by who they are. */
  helmet?: boolean;
  /**
   * Looking at a phone in the right hand, whatever they carry otherwise (sitting on a bench: guanqianSitters.ts, B242).
   * The pose's own arms and legs are kept as given (not holdPose's, nor a walker's shortened stride).
   */
  phone?: boolean;
}

/** The colours riders' helmets come in. */
const HELMETS = ['#e9e7e2', '#2a2c30', '#b3232a', '#2d5aa0', '#e2b224', '#f2b8c6', '#8fbf9f'].map((c) => new THREE.Color(c));

/**
 * The fine helmet out of the scooter's model (scripts/blender/ebike.py, vehicles/ebikeModel.ts), as a hat for a head
 * of the figures' own size: its shell white for the wearer's colour, the rest as modelled. Null without the model.
 */
function fineHelmet(): THREE.BufferGeometry | null {
  const m = ebikeModel()?.helmet;
  if (!m) return null;
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) g.setAttribute(name, m.getAttribute(name).clone());
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(m.getAttribute('position').count * 2), 2));
  // (A size up, over the hair; a little forward and down onto the brow.)
  return g.scale(1.12, 1.1, 1.1).translate(0, 0.012, 0.004);
}

/** Umbrellas and raincoats in the rain (art-style「下雨」: 路人六成打伞，骑电动车的穿雨披). */
/** How strongly the street lamps light the people near them after dark (world/lampLight.ts, ISSUES B124). */
const LAMP_PEOPLE = 1.3;

const UMBRELLAS = ['#2b2d33', '#3d5f8f', '#a8423a', '#e9e4da', '#5c3f6e', '#2f6b5a'];
const COATS = ['#3d6fb8', '#b8423a', '#d9b23a', '#2e3b5e', '#4f8a5a'];
/** Of the people out walking in the rain, the share under an umbrella (those carrying something else keep it). */
const UMBRELLA_SHARE = 0.6;
/** The arm holding an umbrella up (ISSUES B167): upper arm gently forward, elbow bent comfortably before the shoulder. */
const UMBRELLA_ARM = [-0.20, -1.72, -0.11, 0.20] as const;
/** Where the umbrella's stick points: above the head's middle and slightly ahead of it (m at scale 1, up and forward). */
const UMBRELLA_OVER = [0.38, 0.03] as const;
/** How far ahead of the head's middle the stick passes, at least (m at scale 1): in front of the face. */
const UMBRELLA_CLEAR = 0.14;
/** The furthest the stick leans off the vertical (~19.2 deg, strictly inside the 20 deg check). */
const UMBRELLA_LEAN = 0.335;

/** Joint angles (radians) of one figure this frame. */
export interface Pose {
  legL: number;
  legR: number;
  kneeL: number;
  kneeR: number;
  armL: number;
  armR: number;
  elbowL: number;
  elbowR: number;
  /** Forward lean of the upper body. */
  tilt: number;
  /** Upper body bounce (m). */
  bob: number;
  /** 0 standing .. 1 lying on its back (knocked over). */
  down: number;
  /** Head nod (looking down at a phone). */
  head: number;
  /** Whether the hands may hold what this person carries (not while riding). */
  hold: boolean;
  /** Walk cycle, for things that move with it (a fan, a broom, a dog's legs). */
  phase: number;
  /** How much of a walk this is (0 standing .. 1), for the dog on the lead. */
  gait?: number;
  /** Feet pointed down from flat (rad; toes on a pedal). */
  footL?: number;
  footR?: number;
  /**
   * Joints from a motion-captured clip (mocap.ts), in place of the angles above for the body, legs
   * and the arms not busy with what this person holds. Not used while knocked down.
   */
  mocap?: MocapPose;
  /**
   * With a clip, where the arms come from: 'clip' even while holding something (a phone at the ear,
   * a box carried in both arms), 'angles' always (working at a counter); by default the clip except
   * for an arm busy with what's held.
   */
  arms?: 'clip' | 'angles';
  /** With a clip, an extra forward bend of the upper body (rad), as `tilt` is without one. */
  bend?: number;
  /** With a clip, the right hand up at the ear (on the phone), whatever the figure's arm length. */
  phoneAtEar?: boolean;
  /**
   * With a clip, limbs placed by where their ends go (ISSUES P29): a hand on a grip or a door
   * handle, a foot on a pedal or the ground, whatever the figure's arm length.
   */
  reach?: Reach;
  /** How far each hand is curled into a fist, left and right (0 open .. 1; ISSUES P44). */
  fist?: [number, number];
  /** Each hand turned at the wrist to point and face as given (left, right; ISSUES P44), whatever the avatar's own hand. */
  palms?: [HandAim | null, HandAim | null];
  /** The chest turned ahead of the hips (radians about the up axis): the upper body leading a turn (ISSUES B100). */
  twist?: number;
}

/** A hand's aim (figure's frame): which way the fingers (or a fist's knuckles) point, which way the palm faces, `w` how far (0..1). */
export interface HandAim {
  point: THREE.Vector3;
  palm: THREE.Vector3;
  w: number;
}

/**
 * One limb placed by its end: the middle of the hand (a hand) or the ankle (a foot) at `at`, in the
 * figure's frame about its feet and in its own units (m at scale 1, as MocapPose.hip), the elbow or
 * knee pointing towards `pole`; `w` how far (0 as the clip has it .. 1 there).
 */
export interface LimbReach {
  at: THREE.Vector3;
  pole: THREE.Vector3;
  w: number;
}

export interface Reach {
  handL?: LimbReach | null;
  handR?: LimbReach | null;
  footL?: LimbReach | null;
  footR?: LimbReach | null;
}

/** All four limbs. */
export type FullReach = { handL: LimbReach; handR: LimbReach; footL: LimbReach; footR: LimbReach };

export const newLimb = (): LimbReach => ({ at: new THREE.Vector3(), pole: new THREE.Vector3(0, 0, 1), w: 0 });
export const newReach = (): FullReach => ({ handL: newLimb(), handR: newLimb(), footL: newLimb(), footR: newLimb() });

export const STANDING: Pose = { legL: 0, legR: 0, kneeL: 0.02, kneeR: 0.02, armL: 0, armR: 0, elbowL: -0.15, elbowR: -0.15, tilt: 0, bob: 0, down: 0, head: 0, hold: true, phase: 0, gait: 0, footL: 0, footR: 0 };
/** Sitting on a scooter: thighs forward, shins down to the footboard, hands on the bars. */
export const RIDING: Pose = { legL: -1.3, legR: -1.3, kneeL: 1.45, kneeR: 1.45, armL: -1.15, armR: -1.15, elbowL: -0.35, elbowR: -0.35, tilt: 0.18, bob: 0, down: 0, head: 0, hold: false, phase: 0, footL: 0, footR: 0 };

/**
 * Behind the wheel of a car: leaning back in the seat, the legs out forward into the footwell (the
 * feet stay inside the body, above its underside), the hands up on the wheel.
 */
export const DRIVING: Pose = { legL: -1.55, legR: -1.55, kneeL: 0.35, kneeR: 0.35, armL: -0.62, armR: -0.62, elbowL: -1.05, elbowR: -1.05, tilt: -0.38, bob: 0, down: 0, head: 0.3, hold: false, phase: 0, footL: 0.4, footR: 0.4 };

/** Up in a truck's cab: sat upright, the shins down to the pedals, the hands on a wheel set more upright. */
export const DRIVING_CAB: Pose = { legL: -1.5, legR: -1.5, kneeL: 1.35, kneeR: 1.35, armL: -0.85, armR: -0.85, elbowL: -0.75, elbowR: -0.75, tilt: -0.1, bob: 0, down: 0, head: 0.08, hold: false, phase: 0, footL: 0, footR: 0 };

export const HERO_LOOK: Look = { type: CHARACTERS.indexOf(HERO), scale: 1 };

const qx = new THREE.Quaternion(), qz = new THREE.Quaternion();
const X_AXIS = new THREE.Vector3(1, 0, 0), Z_AXIS = new THREE.Vector3(0, 0, 1);

/**
 * A pose of joint angles (sat on a scooter, at the wheel) as a clip's joints (MocapPose), drawn the
 * same: what a move into or out of the seat (people/boarding.ts) blends from and to. Only the body,
 * arms and legs; the head's nod stays `pose.head`.
 */
export function mocapOf(pose: Pose, out: MocapPose): MocapPose {
  out.hip.set(0, pose.bob, 0);
  out.q[BONE.hips].identity();
  out.q[BONE.chest].setFromAxisAngle(X_AXIS, pose.tilt);
  out.q[BONE.head].copy(out.q[BONE.chest]);
  const flat = pose.down > 0 ? 0 : pose.hold ? 0.7 : 1;
  for (const left of [true, false]) {
    const side = left ? 1 : -1;
    const up = out.q[left ? BONE.upperL : BONE.upperR], fo = out.q[left ? BONE.foreL : BONE.foreR];
    up.copy(out.q[BONE.chest]).multiply(qz.setFromAxisAngle(Z_AXIS, side * 0.07)).multiply(qx.setFromAxisAngle(X_AXIS, left ? pose.armL : pose.armR));
    fo.copy(up).multiply(qx.setFromAxisAngle(X_AXIS, left ? pose.elbowL : pose.elbowR));
    out.q[left ? BONE.handL : BONE.handR].copy(fo);
    const leg = left ? pose.legL : pose.legR, knee = left ? pose.kneeL : pose.kneeR;
    const th = out.q[left ? BONE.thighL : BONE.thighR], sh = out.q[left ? BONE.shinL : BONE.shinR];
    th.setFromAxisAngle(X_AXIS, leg);
    sh.copy(th).multiply(qx.setFromAxisAngle(X_AXIS, knee));
    out.q[left ? BONE.footL : BONE.footR].copy(sh).multiply(qx.setFromAxisAngle(X_AXIS, -(leg + knee) * flat + ((left ? pose.footL : pose.footR) ?? 0)));
  }
  return out;
}

/**
 * A shared bike's saddle, bottom bracket, crank and grips (vehicles/models BIKE), relative to the
 * rider's feet origin on the ground under the middle of the saddle (m: up, forward). The hip joint
 * sits SIT above the saddle's top: the seat of the trousers (the torso reaches 0.1 m below the
 * hips) rests on it.
 */
const SIT = 0.09;
const RIDE = {
  hip: BIKE.saddle[0] + BIKE.saddleTop + SIT,
  bbY: BIKE.bb[0], bbZ: BIKE.bb[1] - BIKE.saddle[1], crank: BIKE.crank,
  gripY: BIKE.grip[0], gripZ: BIKE.grip[1] - BIKE.saddle[1],
};
/** From the ankle to where the ball of the foot presses on a pedal, the foot flat: down (sole and pedal), forward. */
const FOOT_Y = 0.076, FOOT_Z = 0.08;
/** From the wrist to the middle of the hand round a grip. */
const HAND_GRIP = 0.07;

/** How far out from the middle the ankle is over a shared bike's pedal (m): the foot square on it. */
const ANKLE_X = BIKE.pedalX - 0.01;

/**
 * At a stop, or shuffling a bike or scooter backwards (ISSUES P30), as Driver works it out: how far
 * the left foot is down on the ground (0 on its pedal or the footboard .. 1 down), the vehicle's
 * lean (its roll, rad: negative over to the left, onto that foot), and shuffling back: how far
 * ahead of where it was put down the planted foot now is along the vehicle (m: the vehicle has
 * gone back that far under it), how far it's lifted for the next push (0..1), and how far round the
 * rider has turned to look back over the left shoulder (0..1).
 */
export interface Footing {
  down: number;
  roll: number;
  along: number;
  lift: number;
  look: number;
}

export const newFooting = (): Footing => ({ down: 0, roll: 0, along: 0, lift: 0, look: 0 });

/** How far a bike or scooter leans onto its rider's foot at a stop (rad, its roll: over to the left). */
export const FOOT_LEAN = -0.08;

/** Where the left foot goes down beside a bike or scooter, about the rider's feet origin (m: across, forward). */
const DOWN_X = 0.34, DOWN_Z = 0.1;

const pq = new THREE.Quaternion(), pe = new THREE.Euler();
const pv = new THREE.Vector3();

/** A clip pose's joint as an absolute turn: yaw (to its left +), pitch (forward +) and roll (over to its right +), applied in that order. */
export function turn(out: THREE.Quaternion, yaw: number, pitch: number, roll = 0): THREE.Quaternion {
  return out.setFromEuler(pe.set(pitch, yaw, roll, 'YXZ'));
}

/**
 * The left foot down on the ground at a stop, or pushing the vehicle back (ISSUES P30): blends the
 * left ankle from where it rides (`ride`, already in reach.footL.at) to the ground beside the
 * vehicle, lifted over in an arc; the foot turns flat and a little out. `ground` is the height of
 * the ground under the rider's feet origin (figure units); `s` the figure's size.
 */
function footDown(mp: MocapPose, reach: FullReach, f: Footing, ground: number, s: number): void {
  const d = THREE.MathUtils.smoothstep(f.down, 0, 1);
  if (d <= 0) return;
  const foot = reach.footL;
  // The ground beside it, where the lean puts it (leaning left it comes up to meet the foot).
  const x = DOWN_X / s, z = (DOWN_Z + f.along) / s;
  const y = ground - x * Math.tan(f.roll) + (BODY.footH + 0.075 * f.lift) / s;
  pv.set(x, y, z);
  foot.at.lerp(pv, d);
  // Over in an arc: up off the pedal and out, then down.
  foot.at.y += Math.sin(Math.PI * d) * 0.08 / s;
  foot.pole.set(0.6, 0.1, 1);
  const q = mp.q[BONE.footL];
  q.slerp(turn(pq, 0.3, -0.1 * f.lift), d);
}

/** Looking back over the left shoulder (shuffling back): the chest turns a little, the head most of the way. */
function lookBack(mp: MocapPose, look: number): void {
  if (look <= 0) return;
  const k = THREE.MathUtils.smoothstep(look, 0, 1);
  mp.q[BONE.chest].premultiply(pq.setFromAxisAngle(pv.set(0, 1, 0), 0.45 * k));
  mp.q[BONE.head].premultiply(pq.setFromAxisAngle(pv.set(0, 1, 0), 1.45 * k));
}

/**
 * Riding a shared bike, the feet on the pedals at crank angle `crank` (rad, growing as one pedals;
 * the left pedal forward and level at 0, the right one opposite), about the rider's feet origin on
 * the ground under the middle of the saddle: sat on the saddle, the hips where it puts them
 * whatever the rider's size, leaning forward to the bars. Each ankle is placed over its pedal, out
 * where the pedal is (ISSUES P29: the legs were solved straight down from the hips, the feet a
 * pedal's width inside the pedals), the toes pointed down as far as a shorter rider needs to reach
 * the bottom of the stroke; the knees forward and a little out; the hands on the grips. `scale` is
 * the figure's size; `footing`: at a stop, the left foot down and the bike leant onto it, or
 * shuffling it back (ISSUES P30). Matches the cranks the bike draws (Driver.crank, Traffic's crank
 * instances).
 */
/** How far the hips go up and forward stood on the pedals (m). */
const RISE = { up: 0.13, forward: 0.12 };

export function pedalPose(out: Pose, crank: number, scale = 1, footing?: Footing, rise = 0): Pose {
  Object.assign(out, RIDING);
  const mp = (out.mocap ??= newMocapPose());
  const reach = (out.reach ??= newReach()) as FullReach;
  out.arms = 'clip';
  out.bend = undefined;
  out.phoneAtEar = false;
  out.head = -0.12;
  // Up out of the saddle (`rise` 1: standing on the pedals, or crouched over it in a hop, ISSUES
  // V37): the hips up and forward over the cranks, the body down towards the bars.
  const s = scale, hip = (RIDE.hip + RISE.up * rise) / s;
  mp.hip.set(0, hip - BODY.hipY, (RISE.forward * rise) / s);
  turn(mp.q[BONE.hips], 0, 0.22 + 0.25 * rise);
  turn(mp.q[BONE.chest], 0, 0.3 + 0.1 * rise);
  mp.q[BONE.head].copy(mp.q[BONE.chest]);
  const reachLeg = (THIGH + SHIN) * 0.995;
  for (const left of [true, false]) {
    const side = left ? 1 : -1;
    // Pedalling forward: over the top towards the front, so the angle from forward-and-level falls.
    const a = -crank + (left ? 0 : Math.PI);
    const py = (RIDE.bbY + Math.sin(a) * RIDE.crank) / s, pz = (RIDE.bbZ + Math.cos(a) * RIDE.crank) / s;
    const ax = (side * ANKLE_X) / s;
    let foot = 0, ay = 0, az = 0;
    for (let i = 0; i <= 10; i++) {
      foot = i * 0.1;
      ay = py + FOOT_Y * Math.cos(foot) + FOOT_Z * Math.sin(foot);
      az = pz + FOOT_Y * Math.sin(foot) - FOOT_Z * Math.cos(foot);
      if (Math.hypot(ax - side * 0.09, ay - hip, az - (RISE.forward * rise) / s) <= reachLeg) break;
    }
    const limb = left ? reach.footL : reach.footR;
    limb.at.set(ax, ay, az);
    limb.pole.set(side * 0.25, 0.1, 1);
    limb.w = 1;
    turn(mp.q[left ? BONE.footL : BONE.footR], 0, foot);
    // The legs as the clip would have them, for anything that blends from them.
    turn(mp.q[left ? BONE.thighL : BONE.thighR], 0, -1.2);
    turn(mp.q[left ? BONE.shinL : BONE.shinR], 0, -0.2);
    // Hands round the grips, the elbows down and a little out.
    const hand = left ? reach.handL : reach.handR;
    hand.at.set((side * (BIKE.gripX - 0.02)) / s, RIDE.gripY / s, RIDE.gripZ / s);
    hand.pole.set(side * 0.5, -0.7, -0.5);
    hand.w = 1;
    for (const b of left ? [BONE.upperL, BONE.foreL, BONE.handL] : [BONE.upperR, BONE.foreR, BONE.handR]) turn(mp.q[b], 0, -1.1);
  }
  if (footing) {
    footDown(mp, reach, footing, 0, s);
    lookBack(mp, footing.look);
  }
  out.phase = crank;
  return out;
}

/**
 * The rider's feet origin on an e-bike (vehicles/models ebikeGeometry), relative to the scooter's
 * own (m: up, forward): a little below the ground, the hips over the saddle.
 */
export const EBIKE_SEAT = { y: -0.08, z: -0.32 };
/** An e-bike's grips and footboard about the rider's feet origin (m: across, up, forward). */
const EBIKE = { gripX: 0.3, gripY: 1.17 - EBIKE_SEAT.y, gripZ: 0.38 - EBIKE_SEAT.z, boardY: 0.34 - EBIKE_SEAT.y, boardZ: 0.02 - EBIKE_SEAT.z };

let riding: MocapPose | null = null;

/**
 * Sat on an e-bike (or astride a three-wheeler, whose saddle, bars and footboard stand to the
 * rider as on an e-bike), about the rider's feet origin (EBIKE_SEAT): the body as RIDING has it,
 * the hands round the grips and the feet flat on the footboard (ISSUES P29); `footing` at a stop
 * or shuffling back as on a bike (ISSUES P30).
 */
export function ridePose(out: Pose, scale = 1, footing?: Footing): Pose {
  Object.assign(out, RIDING);
  const mp = (out.mocap ??= newMocapPose());
  const reach = (out.reach ??= newReach()) as FullReach;
  out.arms = 'clip';
  out.bend = undefined;
  out.phoneAtEar = false;
  const s = scale;
  copyRiding(mp);
  for (const left of [true, false]) {
    const side = left ? 1 : -1;
    const foot = left ? reach.footL : reach.footR;
    foot.at.set((side * 0.11) / s, (EBIKE.boardY + BODY.footH) / s, EBIKE.boardZ / s);
    foot.pole.set(side * 0.15, 0.2, 1);
    foot.w = 1;
    mp.q[left ? BONE.footL : BONE.footR].identity();
    const hand = left ? reach.handL : reach.handR;
    hand.at.set((side * EBIKE.gripX) / s, EBIKE.gripY / s, EBIKE.gripZ / s);
    hand.pole.set(side * 0.5, -0.7, -0.5);
    hand.w = 1;
  }
  if (footing) {
    // The ground is a little above the rider's feet origin here.
    footDown(mp, reach, footing, -EBIKE_SEAT.y / s, s);
    lookBack(mp, footing.look);
  }
  return out;
}

let standing: MocapPose | null = null;

/**
 * Stood on a kick scooter or a balance scooter (ISSUES V21), about the rider's feet origin on its
 * deck: upright, the knees a little bent, the feet where `feet` says (x, z each, the front one
 * first), the hands round the grips (x either side, y, z from the deck; none: down by the sides on a
 * balance scooter), leaning `lean` (rad) forward as it speeds up.
 */
export function standPose(out: Pose, feet: [[number, number], [number, number]], grips: [number, number, number] | null, scale = 1, lean = 0): Pose {
  Object.assign(out, STANDING);
  out.hold = false;
  const mp = (out.mocap ??= newMocapPose());
  const reach = (out.reach ??= newReach()) as FullReach;
  out.arms = 'clip';
  out.bend = undefined;
  out.phoneAtEar = false;
  standing ??= mocapOf(STANDING, newMocapPose());
  mp.hip.copy(standing.hip);
  for (let i = 0; i < mp.q.length; i++) mp.q[i].copy(standing.q[i]);
  // Knees a touch bent, the body over the front foot, leaning into the pull.
  mp.hip.y -= 0.035 / scale;
  turn(mp.q[BONE.chest], 0, 0.06 + lean);
  const s = scale;
  for (const left of [true, false]) {
    const side = left ? 1 : -1;
    const [fx, fz] = feet[left ? 0 : 1];
    const foot = left ? reach.footL : reach.footR;
    foot.at.set(fx / s + side * 0.0, BODY.footH / s, fz / s);
    foot.pole.set(side * 0.1, 0.2, 1);
    foot.w = 1;
    mp.q[left ? BONE.footL : BONE.footR].identity();
    const hand = left ? reach.handL : reach.handR;
    if (grips) {
      hand.at.set((side * grips[0]) / s, grips[1] / s, grips[2] / s);
      hand.pole.set(side * 0.5, -0.7, -0.5);
      hand.w = 1;
    } else hand.w = 0;
  }
  return out;
}

function copyRiding(out: MocapPose): void {
  riding ??= mocapOf(RIDING, newMocapPose());
  out.hip.copy(riding.hip);
  for (let i = 0; i < out.q.length; i++) out.q[i].copy(riding.q[i]);
}

/** Beyond this distance from the camera figures use the coarse parts (m). */
const NEAR_DISTANCE = 38;
/** Within this distance (m), at most two avatars a frame upgrade to the streamed HD mesh and 1024 px textures with the skin, eye and hair shading (not on the low tier). */
const ULTRA_DISTANCE = 6.0;

// ---------- who is about ----------

const byRole = new Map<Role, { cumulative: number[]; total: number }>();
for (const role of ['walk', 'rider', 'rower'] as Role[]) {
  let total = 0;
  // No minors in the town.
  const cumulative = CHARACTERS.map((ch) => (total += isMinor(ch) ? 0 : ch.roles?.[role] ?? (role === 'walk' && ch !== HERO ? 1 : 0)));
  byRole.set(role, { cumulative, total });
}

/** Someone for the streets (or, by role, on a scooter or rowing a boat), weighted by how common they are. */
export function randomLook(rng: () => number = Math.random, role: Role = 'walk'): Look {
  const { cumulative, total } = byRole.get(role)!;
  const r = rng() * total;
  let type = cumulative.findIndex((c) => c > r);
  if (type < 0) type = cumulative.length - 1;
  return { type, scale: 0.96 + rng() * 0.08 };
}

/** Who walks alone: on duty, or in no state for company. */
export const LONERS = new Set(['riderY', 'riderB', 'courier', 'sweeper', 'guard', 'warden', 'chef', 'worker', 'boatwoman', 'boatman', 'flowerGranny', 'fisher', 'photographer']);

/**
 * Someone to walk with `lead` (ISSUES B101; art-style「路人」B25: 情侣、阿姨团、旅游团): a tourist takes another tourist
 * (the same caps, a tour party), the old take the old (a couple as often as not), the young and the middle-aged a
 * partner of the other sex or a friend of their own; never anyone on duty or in no state for company, and never a
 * twin, but for the tourists.
 */
export function companionLook(lead: Look, rng: () => number = Math.random): Look {
  const L = CHARACTERS[lead.type];
  const group = (ch: Character) => (ch.id.startsWith('tourist') ? 'tourist' : ch.age === 'old' ? 'old' : 'grown');
  const lg = L ? group(L) : 'grown';
  const wantSex = !L || lg === 'tourist' ? null : rng() < (lg === 'old' ? 0.6 : 0.5) ? (L.sex === 'm' ? 'f' : 'm') : L.sex;
  const pool: { type: number; w: number }[] = [];
  const leadAv = L ? avatarFor(L) : null;
  CHARACTERS.forEach((ch, type) => {
    const w = ch.roles?.walk ?? 1;
    if (!w || isMinor(ch) || LONERS.has(ch.id) || ch.gait || ch.dog || ch === HERO) return;
    if (group(ch) !== lg || (wantSex && ch.sex !== wantSex) || type === lead.type) return;
    if (leadAv && lg !== 'tourist' && avatarFor(ch) === leadAv) return;
    pool.push({ type, w });
  });
  if (!pool.length) return randomLook(rng);
  let r = rng() * pool.reduce((t, q) => t + q.w, 0);
  for (const q of pool) {
    r -= q.w;
    if (r <= 0) return { type: q.type, scale: 0.96 + rng() * 0.08 };
  }
  return { type: pool[pool.length - 1].type, scale: 0.96 + rng() * 0.08 };
}

/** Swinging limbs for a walk or run cycle at `phase`, scaled by `amount` (0..1). */
export function walkPose(out: Pose, phase: number, amount: number, run = 0): Pose {
  const s = Math.sin(phase), c = Math.cos(phase);
  const legs = (0.5 + run * 0.35) * amount, arms = (0.45 + run * 0.4) * amount;
  out.legL = -legs * s;
  out.legR = legs * s;
  out.kneeL = 0.02 + amount * (Math.max(0, c) ** 1.5 * (1 + run * 0.5) + 0.05);
  out.kneeR = 0.02 + amount * (Math.max(0, -c) ** 1.5 * (1 + run * 0.5) + 0.05);
  out.armL = arms * s;
  out.armR = -arms * s;
  out.elbowL = -0.15 - amount * (0.2 + run * 0.9 + 0.25 * Math.max(0, -s));
  out.elbowR = -0.15 - amount * (0.2 + run * 0.9 + 0.25 * Math.max(0, s));
  out.bob = Math.abs(c) * (0.03 + run * 0.03) * amount;
  out.tilt = amount * (0.04 + run * 0.16);
  out.down = 0;
  out.head = 0;
  out.hold = true;
  out.phase = phase;
  out.gait = amount;
  out.footL = out.footR = 0;
  return out;
}

// ---------- materials ----------

/** Tiles of an atlas picked per instance (attribute aTile, the tile's corner in texture space). */
// Lambert, not Standard: matte like the rest of the restyled city (docs/art-style.html), and the
// light and shade are mostly painted into the atlases already.
function atlasMaterial(atlas: Atlas, side: THREE.Side = THREE.FrontSide, skin: THREE.Texture | null = null): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ map: atlas.texture(), side });
  // A couple of texels in from each edge, so neighbouring tiles don't bleed in.
  const tile = new THREE.Vector4(1 / atlas.cols, 1 / atlas.rows, 2 / atlas.canvas.width, 2 / atlas.canvas.height);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTile = { value: tile };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aTile;\nuniform vec4 uTile;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = aTile + uTile.zw + clamp(vMapUv, 0.0, 1.0) * (uTile.xy - 2.0 * uTile.zw);');
    if (skin) skinShader(shader, skin, true);
    withLampLight(shader, LAMP_PEOPLE);
  };
  material.customProgramCacheKey = () => (skin ? 'figure-atlas-skin' : 'figure-atlas');
  return material;
}

/**
 * Bends a part's vertices with its neighbouring joints: each vertex follows its own part (the
 * instance matrix) and, by its weights aSkin, the joint above and the one below, whose moves
 * relative to the part are read from the figure's row of `skin` (entries aSkinRef.yz of row
 * aSkinRef.x, three texels each: the rows of an affine matrix).
 */
function skinShader(shader: THREE.WebGLProgramParametersWithUniforms, skin: THREE.Texture, normals: boolean): void {
  shader.uniforms.uSkin = { value: skin };
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
attribute vec2 aSkin;
attribute vec3 aSkinRef;
uniform highp sampler2D uSkin;
mat4 figureSkin() {
  float w = aSkin.x + aSkin.y;
  if (w <= 0.0) return mat4(1.0);
  int row = int(aSkinRef.x + 0.5), a = int(aSkinRef.y + 0.5) * 3, b = int(aSkinRef.z + 0.5) * 3;
  vec4 r0 = vec4(1.0 - w, 0.0, 0.0, 0.0) + aSkin.x * texelFetch(uSkin, ivec2(a, row), 0) + aSkin.y * texelFetch(uSkin, ivec2(b, row), 0);
  vec4 r1 = vec4(0.0, 1.0 - w, 0.0, 0.0) + aSkin.x * texelFetch(uSkin, ivec2(a + 1, row), 0) + aSkin.y * texelFetch(uSkin, ivec2(b + 1, row), 0);
  vec4 r2 = vec4(0.0, 0.0, 1.0 - w, 0.0) + aSkin.x * texelFetch(uSkin, ivec2(a + 2, row), 0) + aSkin.y * texelFetch(uSkin, ivec2(b + 2, row), 0);
  return transpose(mat4(r0, r1, r2, vec4(0.0, 0.0, 0.0, 1.0)));
}`)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = (figureSkin() * vec4(transformed, 1.0)).xyz;');
  if (normals) shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = mat3(figureSkin()) * objectNormal;');
}

/** The parts' skin entries in a figure's row (SK). */
const SKIN_ENTRIES = 19;
/** Where in a figure's row of the skin texture its body's joints start (three texels each), and its paint (two per region). */
const BONE_AT = SKIN_ENTRIES * 3;
const PAINT_AT = BONE_AT + 15 * 3;

/**
 * The body's skinning (bodyMesh.ts): each vertex follows up to four of the figure's joints by its
 * weights; a joint's matrix (its frame now, times its bind frame inverted) is read from the
 * figure's row (aFig). `normals`: the normals too (not for the shadow pass). Also reads the
 * vertex's region's paint, and stands clothes off the skin by it.
 */
function bodySkinShader(shader: THREE.WebGLProgramParametersWithUniforms, skin: THREE.Texture, normals: boolean): void {
  shader.uniforms.uSkin = { value: skin };
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
attribute vec4 aBones;
attribute vec4 aWeights;
attribute float aRegion;
attribute float aFig;
uniform highp sampler2D uSkin;
varying vec2 vBodyUv;
varying vec4 vPaint;
varying vec3 vTile;
varying vec3 vPaint2;
varying vec3 vTile2;
varying vec3 vSkinPaint;
mat4 bodyBone(int row, float b) {
  int c = ${BONE_AT} + int(b + 0.5) * 3;
  return transpose(mat4(texelFetch(uSkin, ivec2(c, row), 0), texelFetch(uSkin, ivec2(c + 1, row), 0), texelFetch(uSkin, ivec2(c + 2, row), 0), vec4(0.0, 0.0, 0.0, 1.0)));
}
mat4 bodySkin(int row) {
  mat4 m = aWeights.x * bodyBone(row, aBones.x);
  if (aWeights.y > 0.0) m += aWeights.y * bodyBone(row, aBones.y);
  if (aWeights.z > 0.0) m += aWeights.z * bodyBone(row, aBones.z);
  if (aWeights.w > 0.0) m += aWeights.w * bodyBone(row, aBones.w);
  return m;
}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
int bodyRow = int(aFig + 0.5);
int bodyAt = ${PAINT_AT} + int(aRegion + 0.5) * 4;
vec4 bodyP0 = texelFetch(uSkin, ivec2(bodyAt, bodyRow), 0);
vec4 bodyP1 = texelFetch(uSkin, ivec2(bodyAt + 1, bodyRow), 0);
vec4 bodyP2 = texelFetch(uSkin, ivec2(bodyAt + 2, bodyRow), 0);
transformed += normal * (uv.y < bodyP1.w ? bodyP2.w : bodyP0.w);
${normals ? '' : 'mat4 bodyM = bodySkin(bodyRow);'}
transformed = (bodyM * vec4(transformed, 1.0)).xyz;
vBodyUv = uv;
vTile = bodyP0.xyz;
vPaint = bodyP1;
vTile2 = bodyP2.xyz;
vPaint2 = texelFetch(uSkin, ivec2(bodyAt + 3, bodyRow), 0).rgb;
vSkinPaint = texelFetch(uSkin, ivec2(${PAINT_AT} + ${REGION.neck * 4 + 1}, bodyRow), 0).rgb;`);
  if (normals) shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
mat4 bodyM = bodySkin(int(aFig + 0.5));
objectNormal = normalize(mat3(bodyM) * objectNormal);`);
}

/**
 * The body's material: its regions painted from the figures' atlases (cloth, torso, face), each
 * from the tile its paint names, tinted by the paint's colour.
 */
function bodyMaterial(fabric: Atlas, torso: Atlas, face: Atlas, skin: THREE.Texture): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ map: fabric.texture() });
  const tile = (a: Atlas) => new THREE.Vector4(1 / a.cols, 1 / a.rows, 2 / a.canvas.width, 2 / a.canvas.height);
  material.onBeforeCompile = (shader) => {
    bodySkinShader(shader, skin, true);
    withLampLight(shader, LAMP_PEOPLE);
    Object.assign(shader.uniforms, {
      uTorsoMap: { value: torso.texture() }, uFaceMap: { value: face.texture() },
      uTileF: { value: tile(fabric) }, uTileT: { value: tile(torso) }, uTileH: { value: tile(face) },
    });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uTorsoMap;
uniform sampler2D uFaceMap;
uniform vec4 uTileF;
uniform vec4 uTileT;
uniform vec4 uTileH;
varying vec2 vBodyUv;
varying vec4 vPaint;
varying vec3 vTile;
varying vec3 vPaint2;
varying vec3 vTile2;
varying vec3 vSkinPaint;`)
      .replace('#include <map_fragment>', `
// Round the body the texture repeats; along it, it stops at the tile's edges.
vec2 bodyUv = vec2(fract(vBodyUv.x), clamp(vBodyUv.y, 0.0, 1.0));
// Below the cut, the second paint.
bool second = vBodyUv.y < vPaint.w;
vec3 tileAt = second ? vTile2 : vTile;
vec4 ti = tileAt.z < 0.5 ? uTileF : tileAt.z < 1.5 ? uTileT : uTileH;
vec2 span = ti.xy - 2.0 * ti.zw;
vec2 at = tileAt.xy + ti.zw + bodyUv * span;
vec2 gx = dFdx(vBodyUv) * span, gy = dFdy(vBodyUv) * span;
vec4 bodyTex = tileAt.z < 0.5 ? textureGrad(map, at, gx, gy) : tileAt.z < 1.5 ? textureGrad(uTorsoMap, at, gx, gy) : textureGrad(uFaceMap, at, gx, gy);
diffuseColor *= bodyTex;
diffuseColor.rgb *= second ? vPaint2 : vPaint.rgb;
// Above the torso's texture, the neck: plain skin.
if (vTile.z > 0.5 && vTile.z < 1.5 && vBodyUv.y > 1.0) diffuseColor.rgb = vSkinPaint * 0.93;`);
  };
  material.customProgramCacheKey = () => 'figure-body';
  return material;
}

/**
 * An avatar's skinning (bodyMesh.ts AvatarShape): as the body's, each vertex following up to four
 * of the figure's joints read from its row, without the painted regions. The row is the instance's
 * `aFig`, or, `batched` (an AvatarBatch: every kind of avatar in one BatchedMesh), the x of its batch
 * matrix, which then moves nothing. `normals`: the normals too (not for the shadow pass).
 */
function avatarSkinShader(
  shader: THREE.WebGLProgramParametersWithUniforms,
  skin: THREE.Texture,
  normals: boolean,
  batched = false,
  eyeCenters?: { l: THREE.Vector3; r: THREE.Vector3 },
): void {
  const row = batched ? 'figRow' : 'int(aFig + 0.5)';
  shader.uniforms.uSkin = { value: skin };
  if (eyeCenters) {
    shader.uniforms.uEyeL = { value: eyeCenters.l };
    shader.uniforms.uEyeR = { value: eyeCenters.r };
  }
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
attribute vec4 aBones;
attribute vec4 aWeights;
attribute float aFig;
attribute float aFlex;
attribute vec4 aFist;
attribute vec3 aFistN;
attribute vec2 aFace;
uniform highp sampler2D uSkin;
${eyeCenters ? 'uniform vec3 uEyeL;\nuniform vec3 uEyeR;' : ''}
float fistOf(int row) {
  if (aFist.w == 0.0) return 0.0;
  vec2 f = texelFetch(uSkin, ivec2(${PAINT_AT + 5}, row), 0).xy;
  return aFist.w > 0.0 ? f.x : f.y;
}
mat4 bodyBone(int row, float b) {
  int c = ${BONE_AT} + int(b + 0.5) * 3;
  return transpose(mat4(texelFetch(uSkin, ivec2(c, row), 0), texelFetch(uSkin, ivec2(c + 1, row), 0), texelFetch(uSkin, ivec2(c + 2, row), 0), vec4(0.0, 0.0, 0.0, 1.0)));
}
mat4 bodySkin(int row) {
  mat4 m = aWeights.x * bodyBone(row, aBones.x);
  if (aWeights.y > 0.0) m += aWeights.y * bodyBone(row, aBones.y);
  if (aWeights.z > 0.0) m += aWeights.z * bodyBone(row, aBones.z);
  if (aWeights.w > 0.0) m += aWeights.w * bodyBone(row, aBones.w);
  return m;
}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
${normals ? '' : `mat4 bodyM = bodySkin(${row});`}
int microRow = ${row};
vec4 microD = texelFetch(uSkin, ivec2(${PAINT_AT + 6}, microRow), 0);
// Anatomical upper-eyelid blink & subtle jaw micro-motion (aFace.y > 0 upper lid, < 0 jaw)
if (aFace.y > 0.0 && microD.x > 0.0) transformed.y -= 0.0082 * aFace.y * microD.x;
${eyeCenters ? `
// Eyeball micro-saccade gaze rotation around exact anatomical eye center
float eyeSide = aFace.x;
vec3 eyeLocal = vec3(0.0);
if (abs(eyeSide) > 0.5) {
  vec3 ec = eyeSide > 0.0 ? uEyeL : uEyeR;
  vec3 rel = transformed - ec;
  eyeLocal = normalize(rel + vec3(0.0, 0.0, 1e-5));
  float cy = cos(microD.y), sy = sin(microD.y);
  float cx = cos(microD.z), sx = sin(microD.z);
  vec3 r1 = vec3(rel.x * cy + rel.z * sy, rel.y, -rel.x * sy + rel.z * cy);
  vec3 r2 = vec3(r1.x, r1.y * cx - r1.z * sx, r1.y * sx + r1.z * cx);
  transformed = ec + r2;
}` : ''}
// Subtle chest ribcage breathing swell (chest bone = 1)
if (microD.w != 0.0 && aBones.x > 0.5 && aBones.x < 1.5) {
  transformed.z += microD.w * 0.0028 * aWeights.x * max(0.0, normal.z);
  transformed.y += microD.w * 0.0014 * aWeights.x;
}
// Hair sway (in head bind frame)
if (aFlex > 0.0) transformed += aFlex * texelFetch(uSkin, ivec2(${PAINT_AT + 4}, microRow), 0).xyz;
// Anatomical finger curl (thumb-to-pinky cascade baked into aFist)
transformed += aFist.xyz * fistOf(microRow);
transformed = (bodyM * vec4(transformed, 1.0)).xyz;
${normals ? `int tintRow = microRow;
vTintTop = texelFetch(uSkin, ivec2(${PAINT_AT}, tintRow), 0);
vTintBottom = texelFetch(uSkin, ivec2(${PAINT_AT + 1}, tintRow), 0);
vTintShoes = texelFetch(uSkin, ivec2(${PAINT_AT + 2}, tintRow), 0);
vTintHair = texelFetch(uSkin, ivec2(${PAINT_AT + 3}, tintRow), 0);
vEyeMask = abs(aFace.x);
${eyeCenters ? 'vEyeLocal = eyeLocal;' : 'vEyeLocal = vec3(0.0);'}` : ''}`);
  if (batched) {
    shader.vertexShader = shader.vertexShader.replace('#include <batching_vertex>', `#include <batching_vertex>
int figRow = int(batchingMatrix[3][0] + 0.5);
batchingMatrix = mat4(1.0);`);
  }
  if (normals) {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vTintTop;\nvarying vec4 vTintBottom;\nvarying vec4 vTintShoes;\nvarying vec4 vTintHair;\nvarying float vEyeMask;\nvarying vec3 vEyeLocal;')
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
mat4 bodyM = bodySkin(${row});
objectNormal = normalize(mat3(bodyM) * normalize(objectNormal + aFistN * fistOf(${row})));`);
  }
}

/** What an avatar material is drawn from: one avatar's texture and mask, or the sheet of all of them (`cols` across, `aAvatar` saying whose). */
interface AvatarLook {
  map: THREE.Texture;
  mask: THREE.Texture;
  ns?: THREE.Texture | null;
  slot2?: 'hair' | 'acc' | 'none';
  eyeCenters?: { l: THREE.Vector3; r: THREE.Vector3 };
  average: THREE.Vector4[];
  cols: number;
  batched: boolean;
  print?: THREE.Texture;
}

/** The hero's shirt print (characters.ts tropicalPrint, ISSUES P56): one square over the body's part of their texture. */
function heroPrint(): THREE.Texture {
  const t = new THREE.CanvasTexture(tropicalPrint(1024, 640));
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

const avgOf = (shape: AvatarShape) => (['top', 'bottom', 'shoes', 'hair'] as const).map((k) => {
  const [r, g, b] = shape.average[k];
  return new THREE.Vector4(r, g, b, 0.2126 * r + 0.7152 * g + 0.0722 * b);
});

/**
 * An avatar's material: its own photographed clothes, face and hair, the hair cut out by its alpha.
 * What's worn is recoloured to the figure's own colours (its row of the skin texture: top, bottom,
 * shoes, hair, linear, the strength in alpha) about the avatar's own average colour, keeping the
 * photograph's folds, light and shade; the mask (bake-avatars.mjs) says what's where.
 */
/** Outdoor diffuse light on people in a doorway. The plane is measured
 * in the room frame so turning the camera cannot change the light level. */
export class FigureDaylight {
  readonly doorPlane = { value: new THREE.Vector4(0, 0, 1, 0) };
  readonly streetSun = { value: new THREE.Color() };
  readonly streetSky = { value: new THREE.Color() };
  readonly streetGround = { value: new THREE.Color() };
  readonly streetDirection = { value: new THREE.Vector3() };
}
/** The avatars' average colours (four an avatar) as a texture, a row an avatar, for the batch's shader. */
function averageTexture(average: THREE.Vector4[]): THREE.DataTexture {
  const data = new Float32Array(average.length * 4);
  average.forEach((v, i) => v.toArray(data, i * 4));
  const t = new THREE.DataTexture(data, 4, average.length / 4, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
}

const roomVariants = new WeakMap<THREE.Material, (light: FigureDaylight) => THREE.MeshStandardMaterial>();

function avatarMaterial(look: AvatarLook, skin: THREE.Texture, indoor: FigureDaylight): THREE.MeshStandardMaterial;
function avatarMaterial(look: AvatarLook, skin: THREE.Texture): THREE.MeshLambertMaterial | THREE.MeshStandardMaterial;
function avatarMaterial(look: AvatarLook, skin: THREE.Texture, indoor?: FigureDaylight) {
  const hd = !!look.ns && PBR;
  const hasHairCards = look.slot2 !== 'acc';
  const opts: THREE.MeshStandardMaterialParameters = {
    map: look.map,
    alphaTest: hasHairCards ? (hd ? 0.34 : 0.5) : 0.0,
    side: THREE.DoubleSide,
  };
  const material = (indoor || hd)
    ? new THREE.MeshStandardMaterial({ ...opts, roughness: 0.72, metalness: 0.0, alphaToCoverage: false })
    : new THREE.MeshLambertMaterial(opts);
  if (!indoor) roomVariants.set(material, (light) => avatarMaterial(look, skin, light));
  material.onBeforeCompile = (shader) => {
    avatarSkinShader(shader, skin, true, look.batched, look.eyeCenters);
    if (!indoor) withLampLight(shader, LAMP_PEOPLE);
    Object.assign(shader.uniforms, {
      uMask: { value: look.mask },
      ...(look.batched ? { uAvgTex: { value: averageTexture(look.average) } } : { uAvg: { value: look.average } }),
      uCols: { value: look.cols },
      uNight: NIGHT,
      uPrint: { value: look.print ?? null },
      ...(hd ? { uNormSpec: { value: look.ns } } : {}),
    });
    if (look.batched) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aAvatar;\nflat varying int vAvatar;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAvatar = int(aAvatar + 0.5);');
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uMask;
${hd ? 'uniform sampler2D uNormSpec;' : ''}
${look.batched
  // (A row an avatar: 72 avatars' four colours as uniforms would be 288 vectors, and WebGL2 promises only 224.)
  ? 'uniform highp sampler2D uAvgTex;\n#define AVG(i) texelFetch(uAvgTex, ivec2((i) & 3, (i) >> 2), 0)'
  : `uniform vec4 uAvg[${look.average.length}];\n#define AVG(i) uAvg[i]`}
uniform float uCols;
uniform float uNight;
${look.print ? 'uniform sampler2D uPrint;' : ''}
${look.batched ? 'flat varying int vAvatar;' : ''}
varying vec4 vTintTop;
varying vec4 vTintBottom;
varying vec4 vTintShoes;
varying vec4 vTintHair;
varying float vEyeMask;
varying vec3 vEyeLocal;
vec3 recolour(vec3 c, float l, float m, vec4 tint, vec4 avg, float kMax) {
  if (m <= 0.0 || tint.a <= 0.0) return c;
  float k = clamp(pow(l / max(avg.w, 1e-3), 0.8), 0.15, kMax);
  return mix(c, clamp(tint.rgb * k + 0.04 * (k - 1.0), 0.0, 0.92), m * tint.a);
}
${hd ? `
// NaN-safe Christian Schuler screen-space cotangent frame for tangent-space normal mapping without vertex tangents
vec3 perturbAvatarNormal(vec3 N, vec3 V, vec2 uv, vec2 nxy, float strength) {
  if (strength <= 0.001) return N;
  vec3 dp1 = dFdx(-V);
  vec3 dp2 = dFdy(-V);
  vec2 duv1 = dFdx(uv);
  vec2 duv2 = dFdy(uv);
  vec3 dp2perp = cross(dp2, N);
  vec3 dp1perp = cross(N, dp1);
  vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
  vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
  float invmax = max(dot(T, T), dot(B, B));
  if (invmax < 1e-10) return N;
  invmax = inversesqrt(invmax);
  vec2 xy = nxy * strength;
  float z = sqrt(max(0.05, 1.0 - dot(xy, xy)));
  return normalize(mat3(T * invmax, B * invmax, N) * vec3(xy, z));
}` : ''}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
vec3 worn = texture2D(uMask, vMapUv).rgb;
float bodyUV = fract(vMapUv.x * uCols);
float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
int avg0 = ${look.batched ? 'vAvatar * 4' : '0'};
bool isEyeFrag = vEyeMask > 0.5;
bool isAccFrag = bodyUV >= 0.6667 && worn.b > 0.45;
bool isHairFrag = bodyUV >= 0.3333 && worn.r > 0.45 && !isAccFrag;
bool isSkinFrag = !isEyeFrag && !isHairFrag && !isAccFrag && ((bodyUV >= 0.3333 && bodyUV < 0.6667 && worn.g > 0.35) || (bodyUV < 0.3333 && max(worn.r, max(worn.g, worn.b)) < 0.25));
if (bodyUV < 0.3333) {
  ${look.print
    ? 'diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(uPrint, vec2(bodyUV * 3.0, vMapUv.y)).rgb * clamp(pow(lum / max(AVG(avg0).w, 1e-3), 0.6), 0.35, 1.6), worn.r);'
    : 'diffuseColor.rgb = recolour(diffuseColor.rgb, lum, worn.r, vTintTop, AVG(avg0), 2.5);'}
  diffuseColor.rgb = recolour(diffuseColor.rgb, lum, worn.g, vTintBottom, AVG(avg0 + 1), 2.5);
  diffuseColor.rgb = recolour(diffuseColor.rgb, lum, worn.b, vTintShoes, AVG(avg0 + 2), 2.5);
  // Pre-lighting dark wool floor so black suits (S01, S03) catch directional key light on lapels & sleeve folds instead of crushing to #000000
  if (max(worn.r, worn.g) > 0.35) {
    diffuseColor.rgb = max(diffuseColor.rgb, vec3(0.017, 0.017, 0.019));
  }
} else if (!isAccFrag && !isEyeFrag) {
  diffuseColor.rgb = recolour(diffuseColor.rgb, lum, worn.r, vTintHair, AVG(avg0 + 3), 5.0);
}
${hd ? `vec3 nsTex = texture2D(uNormSpec, vMapUv).rgb;` : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
${hd ? `
{
  // Prevent DoubleSide backface normal inversion on hair cards so spherical outward normals stay outward
  if (isHairFrag && !gl_FrontFacing) normal = -normal;
  vec2 nxy = nsTex.rg * 2.0 - 1.0;
  // Subtle high-frequency micro-pore normal breakup on close-up skin so faces never read waxy/airbrushed
  if (isSkinFrag) {
    vec2 pUv = vMapUv * 620.0;
    nxy += vec2(sin(pUv.x) * cos(pUv.y * 1.13), cos(pUv.x * 1.07) * sin(pUv.y)) * 0.030;
  }
  float nStrength = isEyeFrag ? 0.0 : isSkinFrag ? 1.08 : isHairFrag ? 0.35 : isAccFrag ? 1.05 : 1.25;
  normal = perturbAvatarNormal(normal, normalize(vViewPosition), vMapUv, nxy, nStrength);
}` : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float cloth = bodyUV < 0.3333 ? max(worn.r, worn.g) : 0.0;
float hair = isHairFrag ? 1.0 : 0.0;
${hd ? `
float specTex = nsTex.b;
bool isGoldAcc = isAccFrag && diffuseColor.r > diffuseColor.b * 2.1 && diffuseColor.g > diffuseColor.r * 0.52 && diffuseColor.r > 0.12;
if (isEyeFrag) {
  roughnessFactor = 0.20;
} else if (isSkinFrag) {
  // Natural velvety matte-satin skin (prevents porcelain/greasy cheek hotspots while preserving pore micro-specular)
  roughnessFactor = clamp(0.68 - specTex * 0.16, 0.50, 0.76);
} else if (isGoldAcc) {
  roughnessFactor = 0.26;
} else if (isAccFrag) {
  // Matte navy wool on pilot cap crown (specTex < 0.72), jet-black glossy patent visor (lum <= 0.14), glossy ABS on bright hard hats
  roughnessFactor = (specTex < 0.72) ? 0.86 : (lum <= 0.14) ? 0.08 : 0.12;
} else if (isHairFrag) {
  roughnessFactor = clamp(0.66 - specTex * 0.14, 0.50, 0.74);
} else {
  roughnessFactor = clamp(0.92 - specTex * 0.20 - 0.18 * worn.b, 0.24, 0.96);
}` : `
roughnessFactor = clamp(0.56 + 0.27 * cloth - 0.15 * hair - 0.10 * worn.b + (0.31 - lum) * 0.085, 0.34, 0.91);`}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
${hd ? `if (isGoldAcc) metalnessFactor = 0.88;` : ''}`);

    if (hd) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{
  vec3 V = normalize(vViewPosition);
  float NdotV = max(0.0, dot(normal, V));
  float fresnel = pow(1.0 - NdotV, 3.6);

  // 1. Dual-lobe wrapped Subsurface Scattering on skin (warm blood-rich terminator on nose, ears, cheeks, neck)
  if (isSkinFrag) {
    #if NUM_DIR_LIGHTS > 0
      vec3 L0 = normalize(directionalLights[0].direction);
      float ndl = dot(geometryNormal, L0);
      float wrapR = clamp((ndl + 0.44) / 1.44, 0.0, 1.0);
      float wrapG = clamp((ndl + 0.20) / 1.20, 0.0, 1.0);
      float wrapB = clamp((ndl + 0.06) / 1.06, 0.0, 1.0);
      vec3 sssBand = max(vec3(wrapR, wrapG, wrapB) - vec3(max(0.0, ndl)), vec3(0.0));
      reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * sssBand * vec3(0.58, 0.20, 0.06) * RECIPROCAL_PI;
    #endif
    // Keep natural skin micro-oil sheen without waxy white IBL hotspots, plus warm skin bounce
    reflectedLight.indirectSpecular *= 0.36;
    reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.11, 0.052, 0.025) * fresnel;
  }

  // 2. Wet Eye Cornea: damp milky sky IBL reflection so dark iris & pupil stay crystal-clear + crisp pinpoint catchlight + upper-lid AO
  if (isEyeFrag) {
    float lidAo = mix(0.48, 1.0, smoothstep(0.55, -0.10, vEyeLocal.y));
    reflectedLight.directDiffuse *= lidAo * 0.90;
    reflectedLight.indirectDiffuse *= lidAo * 0.80;
    reflectedLight.indirectSpecular *= 0.12;
    reflectedLight.directSpecular *= 0.18;
    #if NUM_DIR_LIGHTS > 0
      vec3 H0 = normalize(normalize(directionalLights[0].direction) + V);
      float specCornea = pow(max(0.0, dot(geometryNormal, H0)), 340.0);
      reflectedLight.directSpecular += directionalLights[0].color * specCornea * 1.95;
    #endif
  }

  // 3. Kajiya-Kay Anisotropic Hair Sheen + Cylindrical Wrapped Scattering (prevents dark hair-card banding on blonde hair)
  if (isHairFrag) {
    #if NUM_DIR_LIGHTS > 0
      vec3 Lh = normalize(directionalLights[0].direction);
      float ndlh = dot(geometryNormal, Lh);
      float wrapHair = clamp((ndlh + 0.68) / 1.68, 0.0, 1.0);
      float addHair = max(0.0, wrapHair - max(0.0, ndlh));
      reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * addHair * 0.65 * RECIPROCAL_PI;
    #endif
    reflectedLight.indirectDiffuse += diffuseColor.rgb * 0.24;
    reflectedLight.indirectSpecular *= 0.10;
    reflectedLight.directSpecular *= 0.25;
    vec3 Traw = vec3(0.0, 1.0, 0.0) - normal * normal.y;
    vec3 T = length(Traw) > 1e-4 ? normalize(Traw) : vec3(1.0, 0.0, 0.0);
    #if NUM_DIR_LIGHTS > 0
      vec3 Hh = normalize(normalize(directionalLights[0].direction) + V);
      float tdoth = dot(T, Hh);
      float sinTH = sqrt(max(0.0, 1.0 - tdoth * tdoth));
      float hairSpec = pow(sinTH, 26.0) * (0.35 + 0.65 * max(0.0, dot(normal, normalize(directionalLights[0].direction))));
      reflectedLight.directSpecular += (diffuseColor.rgb * 1.35 + vec3(0.02)) * directionalLights[0].color * hairSpec * 0.18;
    #endif
  }

  // 4. Neubelt Microfiber Cloth Sheen, Anti-Black-Crush Lift & Retroreflective Silver Safety Tape
  if (cloth > 0.35) {
    reflectedLight.indirectSpecular *= 0.16;
    reflectedLight.directSpecular *= 0.34;
    // Prevent dark wool suits (S01, S03) & chocolate ribbed knit sweaters (S04) from crushing to #000000
    vec3 liftCloth = max(diffuseColor.rgb, vec3(0.032, 0.030, 0.033));
    reflectedLight.indirectDiffuse += liftCloth * (0.24 + 0.54 * fresnel);
    float mx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
    float mn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
    float sat = mx > 1e-4 ? (mx - mn) / mx : 0.0;
    if (lum > 0.42 && sat < 0.16 && nsTex.b > 0.48) {
      #if NUM_DIR_LIGHTS > 0
        float retro = pow(max(0.0, dot(V, normalize(directionalLights[0].direction))), 3.5);
        reflectedLight.directSpecular += vec3(0.82, 0.85, 0.88) * retro * 0.45;
      #endif
    }
  }
  // 5. Glossy ABS clearcoat on bright hard hats (crisp studio env reflection on white HDPE, controlled env on vivid safety-orange!)
  //    + deep glossy patent-leather visor (matte wool cap crown & band untouched!)
  if (isAccFrag && !isGoldAcc && nsTex.b >= 0.72 && lum > 0.14) {
    float accSat = (max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b))) / max(1e-4, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
    #if NUM_DIR_LIGHTS > 0
      vec3 La = normalize(directionalLights[0].direction);
      float ndla = max(0.0, dot(normal, La));
      reflectedLight.directDiffuse = max(reflectedLight.directDiffuse, diffuseColor.rgb * directionalLights[0].color * (0.28 + 0.92 * ndla) * RECIPROCAL_PI);
      vec3 Ha = normalize(La + V);
      float specBroad = pow(max(0.0, dot(normal, Ha)), 32.0);
      float specSharp = pow(max(0.0, dot(normal, Ha)), 120.0);
      reflectedLight.directSpecular += directionalLights[0].color * (specBroad * 0.55 + specSharp * 1.05);
    #endif
    reflectedLight.indirectDiffuse *= 1.52;
    reflectedLight.indirectSpecular *= accSat < 0.25 ? 1.35 : 0.42;
  } else if (isAccFrag && !isGoldAcc && nsTex.b >= 0.72 && lum <= 0.14) {
    reflectedLight.indirectSpecular *= 0.20;
    #if NUM_DIR_LIGHTS > 0
      vec3 Hv = normalize(normalize(directionalLights[0].direction) + V);
      float specVis = pow(max(0.0, dot(normal, Hv)), 150.0);
      reflectedLight.directSpecular += directionalLights[0].color * specVis * 0.88;
    #endif
  }
}`);
    }

    if (indoor) {
      Object.assign(shader.uniforms, indoor);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform vec4 doorPlane;
          uniform vec3 streetSun, streetSky, streetGround, streetDirection;`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          vec3 wn = (vec4(normal, 0.) * viewMatrix).xyz;
          float rim = pow(1. - max(0., dot(normal,normalize(vViewPosition))), 3.);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * (vec3(.21,.205,.19) + .12*wn.y);
          float sheen = mix(.68, .12, smoothstep(.3333,.34,bodyUV));
          reflectedLight.indirectSpecular *= sheen;
          reflectedLight.directSpecular *= mix(.42,1.,cloth);
          reflectedLight.indirectSpecular += vec3(.026,.028,.03) * rim * (.48 + .52*wn.y) * (.15 + .85*cloth);
          if (doorPlane.w>0.) {
            vec3 at = cameraPosition - (vec4(vViewPosition,0.) * viewMatrix).xyz;
            float depth = doorPlane.z-dot(at.xz,doorPlane.xy);
            float inside = smoothstep(0.,doorPlane.w,depth);
            vec3 lit = mix(streetGround,streetSky,.5+.5*wn.y);
            lit += streetSun * max(0., dot(normal,streetDirection));
            vec3 street = diffuseColor.rgb * (lit * RECIPROCAL_PI + .28*uNight);
            reflectedLight.directDiffuse *= inside;
            reflectedLight.indirectDiffuse = mix(street,reflectedLight.indirectDiffuse,inside);
            reflectedLight.indirectSpecular *= inside;
            reflectedLight.directSpecular *= inside;
          }`);
    } else shader.fragmentShader = shader.fragmentShader
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.28 * uNight;');
  };
  material.customProgramCacheKey = () =>
    (indoor ? 'room-' : '') + (hd ? 'hd-' : '') + (hasHairCards ? 'hc-' : 'ac-') + (look.batched ? 'figure-avatar-batch' : look.print ? 'figure-avatar-print' : 'figure-avatar');
  return material;
}

// The city and underground passes share skinning and geometry, but have different lighting.
export function figureRoomMaterials(group: THREE.Group, light: FigureDaylight) {
  const swaps: { mesh: THREE.Mesh; street: THREE.Material; room: THREE.Material; receive: boolean }[] = [];
  group.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh) || Array.isArray(mesh.material)) return;
    const make = roomVariants.get(mesh.material);
    if (make) swaps.push({ mesh, street: mesh.material, room: make(light), receive: mesh.receiveShadow });
  });
  return (inside: boolean) => {
    for (const { mesh, street, room, receive } of swaps) {
      mesh.material = inside ? room : street;
      mesh.receiveShadow = inside || receive;
    }
  };
}

/**
 * Every kind of avatar in one BatchedMesh (bodyMesh.ts AvatarSheet): the crowd in one draw call
 * whatever they're dressed as (ISSUES F9). Each figure is an instance whose geometry is its avatar
 * and whose matrix carries its row of the skin texture (the joints place it).
 */
class AvatarBatch {
  readonly mesh: THREE.BatchedMesh;
  private readonly geometryOf = new Map<string, number>();
  private readonly current: number[] = [];
  private count = 0;
  private shown = 0;
  private readonly m = new THREE.Matrix4();

  constructor(sheet: AvatarSheet, fine: boolean, private readonly capacity: number, skin: THREE.Texture) {
    const geometries = sheet.order.map((id) => sheet.lods[id][fine ? 0 : 1]);
    const verts = geometries.reduce((n, g) => n + g.getAttribute('position').count, 0);
    const index = geometries.reduce((n, g) => n + (g.index?.count ?? 0), 0);
    const look: AvatarLook = { map: sheet.atlas, mask: sheet.mask, average: sheet.average, cols: sheet.cols, batched: true };
    this.mesh = new THREE.BatchedMesh(capacity, verts, index, avatarMaterial(look, skin));
    sheet.order.forEach((id, k) => this.geometryOf.set(id, this.mesh.addGeometry(geometries[k])));
    const first = this.geometryOf.get(sheet.order[0])!;
    for (let i = 0; i < capacity; i++) {
      this.mesh.addInstance(first);
      this.mesh.setVisibleAt(i, false);
      this.current.push(first);
    }
    // Opaque depth material without per-pixel alphaTest keeps Metal Early-Z fast across multi-page crowd shadow passes!
    const depth = new THREE.MeshDepthMaterial();
    depth.onBeforeCompile = (shader) => avatarSkinShader(shader, skin, false, true);
    depth.customProgramCacheKey = () => 'figure-avatar-batch-depth-fast';
    this.mesh.customDepthMaterial = depth;
    this.mesh.name = 'figure-avatars';
    this.mesh.perObjectFrustumCulled = false;
    this.mesh.sortObjects = false;
    this.mesh.frustumCulled = false;
    // The far figures cast too (one more draw in the shadow pass; ISSUES B93): a crowd down the street reads as standing on it.
    this.mesh.castShadow = true;
    this.mesh.visible = false;
  }

  begin(): void {
    this.count = 0;
  }

  /** Adds a figure dressed as avatar `id`, its joints in skin texture row `row`; false if it isn't on the sheet. */
  put(id: string, row: number): boolean {
    const geometry = this.geometryOf.get(id);
    if (geometry === undefined) return false;
    const k = this.count;
    if (k >= this.capacity) return true;
    this.count++;
    if (this.current[k] !== geometry) {
      this.mesh.setGeometryIdAt(k, geometry);
      this.current[k] = geometry;
    }
    this.mesh.setMatrixAt(k, this.m.makeTranslation(row, 0, 0));
    if (k >= this.shown) this.mesh.setVisibleAt(k, true);
    return true;
  }

  end(): void {
    for (let k = this.count; k < this.shown; k++) this.mesh.setVisibleAt(k, false);
    this.shown = this.count;
    this.mesh.visible = this.count > 0;
  }
}

/**
 * Hair: the strands of hairTexture darken the hair's colour lock by lock, a sheen of light across
 * the crown is added on top (so black hair shows it too), and the tips are cut out along the edges.
 */
function hairMaterial(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, map: hairTexture(), alphaTest: 0.5 });
  material.onBeforeCompile = (shader) => {
    // The locks lag behind the head (FigureBatch.swayOf): each vertex as far as it's free to.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aFlex;\nattribute vec3 aSway;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += aSway * aFlex;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', 'vec4 hairTex = texture2D(map, vMapUv);\ndiffuseColor.rgb *= hairTex.r;\ndiffuseColor.a *= hairTex.a;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb += hairTex.g * vec3(0.12, 0.112, 0.104);');
    withLampLight(shader, LAMP_PEOPLE);
  };
  material.customProgramCacheKey = () => 'figure-hair';
  return material;
}

type MaterialKey = 'torso' | 'face' | 'fabric' | 'fabric2' | 'plain' | 'hair' | 'prop' | 'gloss' | 'body';

// ---------- one kind of person, ready to draw ----------

interface Paint {
  color: THREE.Color;
  tile: [number, number];
}
interface Rig {
  ch: Character;
  torso: string;
  torsoTile: [number, number];
  faceTile: [number, number];
  /** Sideways scale of the body for build. */
  w: number;
  headK: number;
  /** The middle of the head above the hip joint, and forward of it. */
  headY: number;
  headZ: number;
  /** The left shoulder joint from the hip joint (x out, widened for build), the arm's two lengths. */
  shoulderX: number;
  shoulderY: number;
  shoulderZ: number;
  upLen: number;
  foLen: number;
  hipX: number;
  /** One continuous body (bodyMesh.ts; null: the old parts), which of them, and how what's worn on the head is sized to its skull. */
  body: BodyShape | null;
  /** The body is a Rocketbox avatar in its own clothes, face and hair (avatars.ts): none of the painted clothes, hair or shoes go on it. */
  avatar: boolean;
  /** How an avatar's hair swings, by its head's hairstyle. */
  avatarSwing: HairSwing | null;
  bodyKind: string;
  /** Sideways scale of the body's joints for build. */
  bw: number;
  headFit: THREE.Vector3;
  /**
   * Each region of the body's paint, 16 floats: tile corner (u, v), atlas (0 cloth, 1 torso, 2 face),
   * how far it stands off the skin (m), colour (r, g, b), the texture v below which the second paint
   * goes on (-1: none); then the second paint the same way.
   */
  paint: Float32Array;
  skin: THREE.Color;
  upper: Paint;
  /** In a sleeve (fuller, hanging straighter) or bare (muscles, a slim wrist). */
  upperKey: string;
  elbow: Paint;
  fore: Paint;
  foreKey: string;
  shortSleeve: Paint | null;
  wideSleeve: Paint | null;
  thigh: { key: string; paint: Paint } | null;
  knee: { key: string; paint: Paint };
  shin: { key: string; paint: Paint };
  skirt: { key: string; paint: Paint } | null;
  /** Shorter steps in long skirts. */
  stride: number;
  shoe: string;
  shoeColor: THREE.Color;
  sole: string | null;
  hair: string | null;
  /** The hair is made for the body's own skull (heroHair.ts), put with the head's unscaled frame. */
  hairFitted?: boolean;
  hairColor: THREE.Color;
  hat: string | null;
  hatColor: THREE.Color;
  props: { kind: PropKind; key: string; frame: Frame; color: THREE.Color; held: boolean }[];
  hold: Hold | null;
}

/** The skull the hair, hats and glasses are made for (body.ts R and HS): what's worn on the head is scaled from it to each body's. */
const SKULL = new THREE.Vector3(BODY.head * BODY.headScale[0], BODY.head * BODY.headScale[1], BODY.head * BODY.headScale[2]);

/** How much bigger than the skull what's worn on it is: a real skull is squarer than the ellipsoid, its forehead most. */
const HAIR_FIT = new THREE.Vector3(1.1, 1.06, 1.14);

/** Where a dog walks beside its owner (feet space: to the left and ahead), and where its lead is clipped on. */
const DOG_AT = new THREE.Vector3(0.4, 0, 0.95);
const COLLAR = { shiba: new THREE.Vector3(0, 0.4, 0.22), bichon: new THREE.Vector3(0, 0.27, 0.13) };

const WHITE = new THREE.Color('#ffffff');

/** A figure's hair: where its free ends are and how fast they go (world), the head's smoothed velocity, a phase for the breeze. */
interface HairSpring { t: number; p: THREE.Vector3; v: THREE.Vector3; last: THREE.Vector3; vel: THREE.Vector3; seed: number }
/** The hair's spring (1/s²) and damping (1/s); how much of its lag shows, the air's push (s) and the most the ends move (m). */
const TAU_F = Math.PI * 2;
/**
 * The hair's spring by how long it is: k (1/s²) and damping c (1/s), how much of its lag shows, the
 * air's push (s) and the most its ends move (m, times each vertex's aFlex). Short hair springs back
 * quickly (2.4 Hz, quicker than the steps so they don't swing it up); a ponytail, pigtails and long
 * hair swing like a pendulum their length (about 1 Hz), a bob in between.
 */
interface HairSwing { k: number; c: number; lag: number; drag: number; max: number }
const SHORT_SWING: HairSwing = { k: 220, c: 16, lag: 0.5, drag: 0.008, max: 0.025 };
const HAIR_SWING: Partial<Record<string, HairSwing>> = {
  hair_ponytail: { k: 42, c: 5, lag: 0.8, drag: 0.01, max: 0.026 },
  hair_pigtails: { k: 42, c: 5, lag: 0.8, drag: 0.01, max: 0.026 },
  hair_long: { k: 55, c: 6.5, lag: 0.6, drag: 0.009, max: 0.02 },
  hair_bob: { k: 100, c: 9, lag: 0.6, drag: 0.008, max: 0.022 },
  hair_loose: { k: 30, c: 4, lag: 0.9, drag: 0.012, max: 0.05 },
};
/** The avatars' heads' hairstyles (bake-avatars.mjs), for how their hair swings; the rest are short. */
const AVATAR_HAIR: Partial<Record<string, string>> = {
  Male_Adult_09: 'hair_ponytail', Female_Adult_12: 'hair_ponytail', Sports_Female_02: 'hair_ponytail',
  Female_Adult_03: 'hair_long', Business_Female_03: 'hair_bob', Medical_Female_01: 'hair_bob',
};
const LEASH_RED = new THREE.Color('#b8323a');
const LEASH_BLUE = new THREE.Color('#3d6fb5');
const SOLE = new THREE.Color('#efede6');
const PROP_TINT: Partial<Record<PropKind, string>> = {
  backpack: '#3a3f48', tote: '#d9cdb2', satchel: '#5a3a2a', handbag: '#3a2a22', shopping: '#efeee8', umbrella: '#2b2d33', flag: '#d93a2f', clutch: '#2a1f18', fan: '#d8c08a',
};

function rig(ch: Character, atlases: ReturnType<typeof paintAtlases>, index: number): Rig {
  const color = (c: string) => new THREE.Color(c);
  const off = (atlas: Atlas, i: number) => atlas.offset(i);
  const fabric = (c: string, f?: Fabric): Paint => ({
    color: f && !TINTED.includes(f.k) ? WHITE.clone() : color(c),
    tile: off(atlases.fabric, atlases.fabricTile(f)),
  });
  const skinPaint = (c = ch.skin): Paint => ({ color: color(c), tile: off(atlases.fabric, atlases.fabricTile(SKIN_FABRIC)) });
  const fem = ch.sex === 'f', kid = ch.age === 'kid';
  const w = (ch.build === 'thin' ? 0.9 : ch.build === 'stout' ? 1.12 : ch.build === 'belly' ? 1.05 : 1) * (fem ? 0.95 : 1) * (kid ? 1.04 : 1) * (ch.wide ?? 1);
  const headK = kid ? 1.28 : 1;
  const torso = ch.build === 'belly' ? 'torso_b' : fem ? 'torso_f' : 'torso_m';
  const shoulder = fem ? 0.182 : ch.build === 'belly' ? 0.212 : 0.205, hip = fem ? 0.156 : ch.build === 'belly' ? 0.162 : 0.148;

  const sleeve = fabric(ch.sleeveColor, ch.sleeveFabric);
  const bare = skinPaint();
  let upper = sleeve, fore = sleeve, shortSleeve: Paint | null = null, wideSleeve: Paint | null = null;
  if (ch.sleeve === 'short') { upper = bare; fore = bare; shortSleeve = sleeve; }
  if (ch.sleeve === 'none') { upper = bare; fore = bare; }
  if (ch.sleeve === 'wide') { fore = bare; wideSleeve = sleeve; }
  const upperKey = upper === sleeve ? 'upperSleeve' : 'upper';
  const foreKey = fore === sleeve ? 'foreSleeve' : 'fore';
  if (ch.forearm) fore = fabric(ch.forearm.color, ch.forearm.fabric);
  const elbow = ch.sleeve === 'long' || ch.sleeve === 'wide' ? sleeve : bare;

  const cloth = fabric(ch.bottomColor, ch.bottomFabric);
  const leg = ch.legFabric ? fabric(ch.legColor ?? ch.skin, ch.legFabric) : skinPaint(ch.legColor ?? ch.skin);
  let thigh: Rig['thigh'] = { key: 'thigh', paint: cloth };
  let knee = { key: 'knee', paint: cloth }, shin = { key: 'shin', paint: cloth };
  let skirt: Rig['skirt'] = null, stride = 1;
  switch (ch.bottom) {
    case 'wide': thigh = { key: 'thighWide', paint: cloth }; knee = { key: 'kneeWide', paint: cloth }; shin = { key: 'shinWide', paint: cloth }; break;
    case 'shorts': thigh = { key: 'thighWide', paint: cloth }; knee = { key: 'knee', paint: leg }; shin = { key: 'shinBare', paint: leg }; break;
    case 'skirt': thigh = { key: 'thighBare', paint: leg }; knee = { key: 'knee', paint: leg }; shin = { key: 'shinBare', paint: leg }; skirt = { key: 'skirt_short', paint: cloth }; stride = 0.9; break;
    case 'longskirt': thigh = null; knee = { key: 'knee', paint: leg }; shin = { key: 'shinBare', paint: leg }; skirt = { key: 'skirt_long', paint: cloth }; stride = 0.55; break;
    case 'pencil': thigh = null; knee = { key: 'knee', paint: leg }; shin = { key: 'shinBare', paint: leg }; skirt = { key: 'skirt_pencil', paint: cloth }; stride = 0.45; break;
  }

  const kinds = new Set<PropKind>(ch.props ?? []);
  const held = ch.hold ? HOLD_PROP[ch.hold] : null;
  if (held) kinds.add(held);

  // One continuous body when they're loaded: a woman's, a man's, or a man's with a belly; it has its
  // own proportions (a woman's narrower already, so not narrowed again).
  // Or an avatar in its own clothes, which keeps its own build.
  const avatarId = avatarFor(ch), avatar = avatarId ? avatarShapes()?.[avatarId] ?? null : null;
  const bodyKind = avatar ? `avatar:${avatarId}` : fem ? 'f' : ch.build === 'belly' ? 'b' : 'm';
  const body = avatar ?? bodyShapes()?.[bodyKind] ?? null;
  const wb = avatar ? 1 : body && fem ? w / 0.95 : w;
  const torsoTile = off(atlases.torso, atlases.torsoTile[index] ?? 0), faceTile = off(atlases.face, atlases.faceTile[index] ?? 0);
  const paint = new Float32Array(REGIONS * 16);
  /** A region's paint, and below `cut` (texture v) another (a short sleeve, then the bare arm). */
  const region = (r: number, tile: [number, number], atlas: number, color: THREE.Color, stand = 0, cut = -1, below: Paint | null = null) => {
    const b = below ?? { tile, color };
    paint.set([tile[0], tile[1], atlas, stand, color.r, color.g, color.b, cut, b.tile[0], b.tile[1], atlas, 0, b.color.r, b.color.g, b.color.b, 1], r * 16);
  };
  const plain = off(atlases.fabric, atlases.fabricTile(undefined));
  // Clothes are painted on tight: standing them off the skin would open cracks where the regions meet.
  region(REGION.torso, torsoTile, 1, WHITE);
  // A short sleeve is painted on the upper arm, down to a little above the elbow.
  if (shortSleeve) region(REGION.upper, shortSleeve.tile, 0, shortSleeve.color, 0, 0.42, bare);
  else region(REGION.upper, upper.tile, 0, upper.color);
  region(REGION.fore, fore.tile, 0, fore.color);
  region(REGION.hand, bare.tile, 0, bare.color);
  const th = thigh ?? knee;
  region(REGION.thigh, th.paint.tile, 0, th.paint.color);
  region(REGION.shin, shin.paint.tile, 0, shin.paint.color);
  region(REGION.foot, ch.shoe === 'sandal' ? leg.tile : plain, 0, ch.shoe === 'sandal' ? leg.color : color(ch.shoeColor));
  region(REGION.neck, bare.tile, 0, bare.color);
  region(REGION.head, faceTile, 2, WHITE);
  if (avatar) {
    // On an avatar the paint is its colours (avatarMaterial): top, bottom, shoes and hair.
    // nativeColors keeps Rocketbox's photographed multi-tone shirt/tie/stripes/badges untouched (alpha = 0).
    paint.fill(0);
    const strength = ch.nativeColors ? 0 : 1;
    avatarColours(ch).forEach((c, k) => {
      const v = color(c);
      paint.set([v.r, v.g, v.b, strength], k * 4);
    });
  }
  const d = body?.dims;
  return {
    ch,
    torso,
    torsoTile,
    faceTile,
    w,
    headK,
    headY: d ? d.head.y : HEAD_Y + BODY.head * BODY.headScale[1] * (headK - 1),
    headZ: d ? d.head.z : 0.008,
    shoulderX: d ? d.shoulder.x * wb : shoulder * 0.9 * w,
    shoulderY: d ? d.shoulder.y : SHOULDER_Y,
    shoulderZ: d ? d.shoulder.z : 0,
    upLen: d ? d.upLen : BODY.upLen,
    foLen: d ? d.foLen : BODY.foLen,
    hipX: d ? d.hipX * wb : hip * 0.52 * w,
    body,
    avatar: !!avatar,
    avatarSwing: avatar ? HAIR_SWING[AVATAR_HAIR[avatar.head] ?? ''] ?? SHORT_SWING : null,
    bodyKind,
    bw: wb,
    // A little bigger than the skull: a real one is squarer than the ellipsoid they were made for.
    headFit: d ? new THREE.Vector3(d.skull.x / SKULL.x, d.skull.y / SKULL.y, d.skull.z / SKULL.z).multiply(HAIR_FIT) : new THREE.Vector3(1, 1, 1),
    paint,
    skin: color(ch.skin),
    upper, upperKey, elbow, fore, foreKey, shortSleeve, wideSleeve: avatar ? null : wideSleeve, thigh, knee, shin, skirt: avatar ? null : skirt, stride: avatar ? 1 : stride,
    shoe: `shoe_${ch.shoe}`,
    shoeColor: color(ch.shoeColor),
    sole: !avatar && (ch.shoe === 'sneaker' || ch.shoe === 'cloth') ? `sole_${ch.shoe}` : null,
    hair: (avatar && !ch.hairOver) || ch.hair === 'none' ? null : `hair_${ch.hair}`,
    hairColor: color(ch.hairColor),
    hat: ch.hat ? `hat_${ch.hat}` : null,
    hatColor: color(ch.hatColor ?? '#ffffff'),
    props: [...kinds].map((kind) => ({
      kind,
      key: `prop_${kind}`,
      frame: PROP_FRAME[kind],
      color: color(ch.tints?.[kind] ?? PROP_TINT[kind] ?? '#ffffff'),
      held: kind === held,
    })),
    hold: ch.hold ?? null,
  };
}

// ---------- parts ----------

interface Part {
  mesh: THREE.InstancedMesh;
  tile: THREE.InstancedBufferAttribute | null;
  /** Skinned parts: the figure's row in the skin texture and the two neighbouring joints' entries. */
  ref: THREE.InstancedBufferAttribute | null;
  /** Hair: how far its free ends are swung, in its own frame. */
  sway: THREE.InstancedBufferAttribute | null;
  count: number;
}

// ---------- skinning ----------

/**
 * The joints a part bends with, as entries in each figure's row of the skin texture: how the
 * neighbouring joint has moved relative to the part (left side; the right is the next entry).
 */
const SK = {
  /** Torso: the hips (the belly and seat follow them, the chest the shoulders). */
  hips: 0,
  /** Upper arm: the chest at the shoulder, and the forearm at the elbow. */
  shoulder: 1, elbowUp: 3,
  /** Forearm: the upper arm at the elbow, and the hand at the wrist. */
  armFore: 5, hand: 7,
  /** Thigh: the hips at the hip joint, and the shin at the knee. */
  hipLeg: 9, kneeUp: 11,
  /** Shin: the thigh at the knee, and the foot at the ankle. */
  legShin: 13, ankle: 15,
  /** Skirt: each leg about the hips. */
  skirt: 17,
};
/** Texels in a figure's row: three per entry, then the body's joints and paint. */
const SKIN_W = PAINT_AT + REGIONS * 4;

/** Skin textures and how many of their rows were filled this frame (uploadSkinRows). */
const filledRows = new Map<THREE.DataTexture, number>();

/**
 * Sends the rows of the skin textures filled this frame to the graphics card, not the whole texture
 * (138 × 320 floats, some 700 KB a frame, of which a few dozen rows are used: ISSUES F16). three.js
 * only updates a single row per range, so it's done here, through its state so its caches stay true;
 * the first time three.js uploads the whole texture. Call once a frame before drawing.
 */
export function uploadSkinRows(renderer: THREE.WebGLRenderer): void {
  if (!filledRows.size) return;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const state = renderer.state as unknown as {
    activeTexture(unit: number): void;
    bindTexture(target: number, texture: WebGLTexture | null): void;
    pixelStorei(name: number, value: number | boolean): void;
  };
  for (const [t, rows] of filledRows) {
    const tex = (renderer.properties.get(t) as { __webglTexture?: WebGLTexture }).__webglTexture;
    if (!tex || t.version === 0) {
      t.needsUpdate = true;
      continue;
    }
    state.activeTexture(gl.TEXTURE0);
    state.bindTexture(gl.TEXTURE_2D, tex);
    state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    state.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    state.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    state.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    state.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, t.image.width, rows, gl.RGBA, gl.FLOAT, t.image.data as Float32Array);
  }
  filledRows.clear();
}

type SkinKind = 'torso' | 'upper' | 'fore' | 'thigh' | 'shin' | 'skirt';
/** Which joints a part bends with, by its key (null: rigid). */
function skinKind(key: string): SkinKind | null {
  if (key.startsWith('torso_')) return 'torso';
  if (key.startsWith('skirt_')) return 'skirt';
  if (['upper', 'upperSleeve', 'sleeveShort', 'shoulder'].includes(key)) return 'upper';
  if (['fore', 'foreSleeve', 'sleeveWide', 'elbow'].includes(key)) return 'fore';
  if (key.startsWith('thigh')) return 'thigh';
  if (key.startsWith('shin') || key.startsWith('knee')) return 'shin';
  return null;
}
/** How far a long skirt follows the legs at its hem (the rest stays with the hips): a tight one more, a full one less. */
const SKIRT_FOLLOW: Record<string, number> = { skirt_short: 0.95, skirt_long: 0.7, skirt_pencil: 1 };

/**
 * Each vertex's weights for the joint above (x) and below (y), by where it is down the part:
 * near a joint half way with the neighbour, so the two parts meeting there move together;
 * the hips carry the torso up to the waist; a skirt's sides follow the leg on that side,
 * more towards the hem.
 */
function skinWeights(g: THREE.BufferGeometry, kind: SkinKind, key: string): void {
  const pos = g.getAttribute('position');
  const w = new Float32Array(pos.count * 2);
  const ss = THREE.MathUtils.smoothstep;
  let hem = 0;
  if (kind === 'skirt') for (let i = 0; i < pos.count; i++) hem = Math.max(hem, -pos.getY(i));
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    let a = 0, b = 0;
    switch (kind) {
      case 'torso': a = 1 - ss(y, -0.02, 0.3); break;
      case 'upper': { const t = -y / BODY.upLen; a = 0.45 * (1 - ss(t, 0, 0.35)); b = 0.5 * ss(t, 0.6, 1); break; }
      case 'fore': { const t = -y / BODY.foLen; a = 0.5 * (1 - ss(t, 0, 0.4)); b = 0.5 * ss(t, 0.7, 1); break; }
      case 'thigh': { const t = -y / THIGH; a = 0.5 * (1 - ss(t, 0, 0.35)); b = 0.5 * ss(t, 0.6, 1); break; }
      case 'shin': { const t = -y / SHIN; a = 0.5 * (1 - ss(t, 0, 0.4)); b = 0.35 * ss(t, 0.75, 1); break; }
      case 'skirt': {
        const f = SKIRT_FOLLOW[key] * ss(-y, 0, hem);
        const left = ss(x / (Math.hypot(x, z / 0.82) || 1), -0.5, 0.5);
        a = f * left;
        b = f * (1 - left);
        break;
      }
    }
    w[i * 2] = a;
    w[i * 2 + 1] = b;
  }
  g.setAttribute('aSkin', new THREE.BufferAttribute(w, 2));
}

// Glasses would only blot the face with shadow-map speckle.
const NO_SHADOW = ['handL', 'handR', 'shoulder', 'elbow', 'knee', 'kneeWide', 'sole_sneaker', 'sole_cloth', 'prop_sunglasses', 'prop_aviators', ...NEAR_ONLY.map((k) => `prop_${k}`)];
const FAR_SHADOW = ['torso_m', 'torso_f', 'torso_b', 'head', 'thigh', 'thighBare', 'thighWide', 'shin', 'shinBare', 'shinWide', 'skirt_short', 'skirt_long', 'skirt_pencil'];
const SHOES: ShoeKind[] = ['sneaker', 'leather', 'cloth', 'heel', 'sandal', 'boot'];
const PROPS = Object.keys(PROP_FRAME) as PropKind[];

/** Every part: its key, material, how many per figure, and its geometry at a level of detail (null: none at that level). */
function partList(): [string, MaterialKey, number, (d: Detail) => THREE.BufferGeometry | null][] {
  return [
    ['torso_m', 'torso', 1, (d) => torsoGeometry('m', d)],
    ['leash', 'plain', 1, () => new THREE.CylinderGeometry(0.005, 0.005, 1, 4)],
    ['torso_f', 'torso', 1, (d) => torsoGeometry('f', d)],
    ['torso_b', 'torso', 1, (d) => torsoGeometry('b', d)],
    ['head', 'face', 1, headGeometry],
    ['neck', 'plain', 1, neckGeometry],
    ['upper', 'fabric', 2, (d) => upperArmGeometry(d)],
    ['upperSleeve', 'fabric', 2, (d) => upperArmGeometry(d, true)],
    ['fore', 'fabric', 2, (d) => forearmGeometry(d)],
    ['foreSleeve', 'fabric', 2, (d) => forearmGeometry(d, true)],
    ['sleeveShort', 'fabric', 2, shortSleeveGeometry],
    ['sleeveWide', 'fabric2', 2, wideSleeveGeometry],
    ['shoulder', 'fabric', 2, (d) => (d.fine ? shoulderGeometry(d) : null)],
    ['elbow', 'fabric', 2, (d) => (d.fine ? elbowGeometry(d) : null)],
    ['handL', 'plain', 1, (d) => handGeometry(d, 1)],
    ['handR', 'plain', 1, (d) => handGeometry(d, -1)],
    ['thigh', 'fabric', 2, (d) => thighGeometry(d, false)],
    ['thighBare', 'fabric', 2, (d) => thighGeometry(d, false, true)],
    ['thighWide', 'fabric', 2, (d) => thighGeometry(d, true)],
    ['knee', 'fabric', 2, (d) => (d.fine ? kneeGeometry(d, false) : null)],
    ['kneeWide', 'fabric', 2, (d) => (d.fine ? kneeGeometry(d, true) : null)],
    ['shin', 'fabric', 2, (d) => shinGeometry(d, false)],
    ['shinBare', 'fabric', 2, (d) => shinGeometry(d, false, true)],
    ['shinWide', 'fabric', 2, (d) => shinGeometry(d, true)],
    ['skirt_short', 'fabric2', 1, (d) => skirtGeometry('short', d)],
    ['skirt_long', 'fabric2', 1, (d) => skirtGeometry('long', d)],
    ['skirt_pencil', 'fabric2', 1, (d) => skirtGeometry('pencil', d)],
    ...SHOES.map((k) => [`shoe_${k}`, 'plain', 2, (d: Detail) => shoeGeometry(k, d)] as [string, MaterialKey, number, (d: Detail) => THREE.BufferGeometry | null]),
    ...(['sneaker', 'cloth'] as ShoeKind[]).map((k) => [`sole_${k}`, 'plain', 2, (d: Detail) => (d.fine ? soleGeometry(k) : null)] as [string, MaterialKey, number, (d: Detail) => THREE.BufferGeometry | null]),
    ...HAIR_KINDS.map((k) => [`hair_${k}`, 'hair', 1, (d: Detail) => hairGeometry(k, d)] as [string, MaterialKey, number, (d: Detail) => THREE.BufferGeometry | null]),
    // The player's, grown on the real skull (heroHair.ts): near only.
    ['hair_hero', 'hair', 1, (d) => (d.fine ? heroHairGeometry(bodyShapes()?.m) : null)],
    ...HAT_KINDS.map((k) => [`hat_${k}`, 'prop', 1, (d: Detail) => (k === 'helmet' && d.fine && fineHelmet()) || hatGeometry(k, d)] as [string, MaterialKey, number, (d: Detail) => THREE.BufferGeometry | null]),
    ...PROPS.map((k) => [`prop_${k}`, k === 'aviators' ? 'gloss' : 'prop', 1, (d: Detail) => (d.fine || !NEAR_ONLY.includes(k) ? propGeometry(k, d) : null)] as [string, MaterialKey, number, (d: Detail) => THREE.BufferGeometry | null]),
  ];
}

/** One kind of body drawn for a set: the figures wearing it this frame, by their rows. */
interface BodyPart {
  mesh: THREE.InstancedMesh;
  fig: THREE.InstancedBufferAttribute;
  count: number;
  /** An HD body whose programs are still compiling: drawn off the sheet until they're ready (ISSUES F23). */
  pending?: boolean;
}

/** Holds gripped in the left hand, and those the right hand doesn't grip. */
const GRIP_LEFT: readonly Hold[] = ['basket', 'flowers', 'leash', 'broom'];
const NO_GRIP_RIGHT: readonly Hold[] = ['basket', 'flowers', 'leash', 'ball', 'behind', 'clap', 'melon', 'parcel', 'umbrella'];

class PartSet {
  private readonly parts = new Map<string, Part>();
  private readonly bodies = new Map<string, BodyPart>();
  /** Each figure's joints for skinning: a row of SKIN_W texels per figure (PartSet.skin). */
  private readonly skinData: Float32Array;
  readonly skinTexture: THREE.DataTexture;
  private rows = 0;
  /** The row of the figure being added. */
  private row = 0;

  /** All the avatars, a BatchedMesh a page of the sheet (bodyMesh.ts). */
  private avatarBatches: AvatarBatch[] = [];
  private avatarPageOf = new Map<string, AvatarBatch>();
  /** Demand-streamed HD InstancedMeshes for avatars within ULTRA_DISTANCE. */
  private readonly hdBodies = new Map<string, BodyPart>();
  private readonly hdGroup: THREE.Group;
  private readonly enableHd: boolean;

  constructor(readonly detail: Detail, group: THREE.Group, materials: (skin: THREE.Texture) => Record<MaterialKey, THREE.Material>, capacity: number, batchAvatars = true, enableHd = false) {
    this.hdGroup = group;
    this.enableHd = enableHd && PBR;
    if (this.enableHd) {
      onAvatarHdEvict((id) => {
        const bp = this.hdBodies.get(id);
        if (bp) {
          this.hdGroup.remove(bp.mesh);
          bp.mesh.geometry.dispose();
          if (Array.isArray(bp.mesh.material)) bp.mesh.material.forEach((m) => m.dispose());
          else bp.mesh.material.dispose();
          if (bp.mesh.customDepthMaterial && bp.mesh.customDepthMaterial !== this.sharedHdDepth) {
            bp.mesh.customDepthMaterial.dispose();
          }
          this.hdBodies.delete(id);
        }
      });
    }
    this.skinData = new Float32Array(SKIN_W * capacity * 4);
    this.skinTexture = new THREE.DataTexture(this.skinData, SKIN_W, capacity, THREE.RGBAFormat, THREE.FloatType);
    this.skinTexture.needsUpdate = true;
    const mats = materials(this.skinTexture);
    // Shadows bend with the body too.
    const depth = new THREE.MeshDepthMaterial();
    depth.onBeforeCompile = (shader) => skinShader(shader, this.skinTexture, false);
    depth.customProgramCacheKey = () => 'figure-skin-depth';
    for (const [key, mat, per, build] of partList()) {
      const geometry = build(detail);
      if (!geometry) continue;
      const n = capacity * per;
      const atlas = mat === 'torso' || mat === 'face' || mat === 'fabric' || mat === 'fabric2';
      const tile = atlas ? new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2) : null;
      if (tile) {
        tile.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute('aTile', tile);
      }
      // Every part drawn with a skinned material has the skinning attributes (rigid ones weigh nothing).
      const skinned = mat === 'torso' || mat === 'fabric' || mat === 'fabric2';
      const ref = skinned ? new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3) : null;
      if (ref) {
        ref.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute('aSkinRef', ref);
        const kind = skinKind(key);
        if (kind) skinWeights(geometry, kind, key);
        else geometry.setAttribute('aSkin', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 2), 2));
      }
      let sway: THREE.InstancedBufferAttribute | null = null;
      if (mat === 'hair') {
        sway = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
        sway.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute('aSway', sway);
        if (!geometry.getAttribute('aFlex')) geometry.setAttribute('aFlex', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count), 1));
      }
      const mesh = new THREE.InstancedMesh(geometry, mats[mat], n);
      if (skinned) mesh.customDepthMaterial = depth;
      mesh.name = `figure-${key}`;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, WHITE);
      mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      // Only the bigger parts cast shadows, and far away only the body.
      mesh.castShadow = !NO_SHADOW.includes(key) && (detail.fine || FAR_SHADOW.includes(key));
      // Figures move every frame; they stay near the player anyway.
      mesh.frustumCulled = false;
      group.add(mesh);
      this.parts.set(key, { mesh, tile, ref, sway, count: 0 });
    }
    // The continuous bodies, each skinned in the shader from the figure's row.
    const shapes = bodyShapes();
    if (shapes) {
      const bodyDepth = new THREE.MeshDepthMaterial();
      bodyDepth.onBeforeCompile = (shader) => bodySkinShader(shader, this.skinTexture, false);
      bodyDepth.customProgramCacheKey = () => 'figure-body-depth';
      for (const [kind, shape] of Object.entries(shapes)) {
        const geometry = shape.lods[detail.fine ? 0 : 1].clone();
        const fig = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
        fig.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute('aFig', fig);
        const mesh = new THREE.InstancedMesh(geometry, mats.body, capacity);
        // The joints place it: the instances stay where they are.
        mesh.customDepthMaterial = bodyDepth;
        mesh.name = `figure-body-${kind}`;
        mesh.count = 0;
        mesh.visible = false;
        mesh.castShadow = true;
        mesh.frustumCulled = false;
        group.add(mesh);
        this.bodies.set(kind, { mesh, fig, count: 0 });
      }
    }
    const pages = avatarSheets();
    if (pages && pages.length && batchAvatars) {
      // (Every page with room for everyone: a street's crowd may all be of one page.)
      const pageCap = capacity;
      for (const pg of pages) {
        const batch = new AvatarBatch(pg, detail.fine, pageCap, this.skinTexture);
        // Far tier (> 38 m) skips redundant shadow map draws to protect GPU frame budget; near tier (< 38 m) keeps full shadows!
        if (!detail.fine) batch.mesh.castShadow = false;
        this.avatarBatches.push(batch);
        for (const id of pg.order) this.avatarPageOf.set(id, batch);
        group.add(batch.mesh);
      }
    }
    const avatars = avatarShapes();
    if (avatars && !this.avatarBatches.length) {
      // Non-batched PartSet (heroNear): ONLY instantiate the hero avatar (1 mesh instead of 72!).
      const heroId = avatarFor(HERO);
      const list = heroId && avatars[heroId] ? [[heroId, avatars[heroId]] as const] : Object.entries(avatars);
      for (const [id, shape] of list) {
        const depth = new THREE.MeshDepthMaterial({ map: shape.atlas, alphaTest: shape.slot2 === 'acc' ? 0 : 0.5 });
        depth.onBeforeCompile = (shader) => avatarSkinShader(shader, this.skinTexture, false);
        depth.customProgramCacheKey = () => 'figure-avatar-depth';
        // The player up close: their HD mesh (bodyMesh.ts heroLod).
        const geometry = ((detail.fine && id === heroId && shape.heroLod) || shape.lods[detail.fine ? 0 : 1]).clone();
        const fig = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
        fig.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute('aFig', fig);
        const print = id === heroId ? heroPrint() : undefined;
        const look: AvatarLook = {
          map: shape.atlas, mask: shape.mask, ns: shape.ns, slot2: shape.slot2,
          eyeCenters: { l: shape.eyeL, r: shape.eyeR },
          average: avgOf(shape), cols: 1, batched: false, print,
        };
        const mesh = new THREE.InstancedMesh(geometry, avatarMaterial(look, this.skinTexture), capacity);
        mesh.customDepthMaterial = depth;
        mesh.name = `figure-avatar-${id}`;
        mesh.count = 0;
        mesh.visible = false;
        mesh.castShadow = true;
        mesh.frustumCulled = false;
        group.add(mesh);
        this.bodies.set(`avatar:${id}`, { mesh, fig, count: 0 });
      }
    }
  }

  private sharedHdDepth: THREE.MeshDepthMaterial | null = null;
  private hdActiveCount = 0;

  /** Lazily creates or reuses an Ultra-HD LOD 0 InstancedMesh for `shape` once its HD bundle is loaded. */
  private getHdBody(shape: AvatarShape): BodyPart | null {
    const hd = requestAvatarHd(shape);
    if (!hd) return null;
    let bp = this.hdBodies.get(shape.id);
    if (!bp) {
      const cap = 8;
      const g = hd.geometry.clone();
      const fig = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
      fig.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aFig', fig);
      const print = shape.id === avatarFor(HERO) ? heroPrint() : undefined;
      const look: AvatarLook = {
        map: hd.atlas, mask: hd.mask, ns: hd.ns, slot2: shape.slot2,
        eyeCenters: { l: shape.eyeL, r: shape.eyeR },
        average: avgOf(shape), cols: 1, batched: false, print,
      };
      const mesh = new THREE.InstancedMesh(g, avatarMaterial(look, this.skinTexture), cap);
      if (shape.slot2 === 'hair') {
        // Alpha-tested depth material prevents hair-card quads from casting solid dark shadow stripes onto blonde hair!
        const depth = new THREE.MeshDepthMaterial({ map: hd.atlas, alphaTest: 0.34 });
        depth.onBeforeCompile = (shader) => avatarSkinShader(shader, this.skinTexture, false);
        depth.customProgramCacheKey = () => 'figure-avatar-hd-depth-alpha';
        mesh.customDepthMaterial = depth;
      } else {
        if (!this.sharedHdDepth) {
          this.sharedHdDepth = new THREE.MeshDepthMaterial();
          this.sharedHdDepth.onBeforeCompile = (shader) => avatarSkinShader(shader, this.skinTexture, false);
          this.sharedHdDepth.customProgramCacheKey = () => 'figure-avatar-hd-depth';
        }
        mesh.customDepthMaterial = this.sharedHdDepth;
      }
      mesh.name = `figure-avatar-hd-${shape.id}`;
      mesh.count = 0;
      mesh.visible = false;
      mesh.castShadow = true;
      mesh.receiveShadow = shape.slot2 === 'acc';
      mesh.frustumCulled = false;
      this.hdGroup.add(mesh);
      const body: BodyPart = { mesh, fig, count: 0 };
      bp = body;
      this.hdBodies.set(shape.id, bp);
      // Its programs compiled off the frame (the first of each kind takes 100 ms and more otherwise).
      const gpu = cookImmediateHd() ? null : avatarHdGpu();
      if (gpu) {
        body.pending = true;
        const done = () => { body.pending = false; };
        gpu.compile(mesh).then(done, done);
      }
    }
    return bp;
  }

  /** Adds the figure being added's body (its joints and paint already in its row). */
  putBody(kind: string, ultra = false): void {
    if (kind.startsWith('avatar:')) {
      const id = kind.slice(7);
      const maxHd = cookImmediateHd() ? 8 : 2;
      if (ultra && this.enableHd && this.hdActiveCount < maxHd) {
        const shape = avatarShapes()?.[id];
        if (shape) {
          const bp = this.getHdBody(shape);
          if (bp && !bp.pending && bp.count < bp.fig.count) {
            bp.fig.setX(bp.count++, this.row);
            this.hdActiveCount++;
            return;
          }
        }
      }
      const batch = this.avatarPageOf.get(id);
      if (batch && batch.put(id, this.row)) return;
    }
    const b = this.bodies.get(kind);
    if (!b || b.count >= b.fig.count) return;
    b.fig.setX(b.count++, this.row);
  }

  /** Sets the figure's body joint `bone`: its frame `frame` (widened `w` across, or not), times its bind frame inverted. */
  bone(bone: number, frame: THREE.Matrix4, w: number, bindInverse: THREE.Matrix4): void {
    const m = this.boneM.copy(frame);
    if (w !== 1) m.multiply(this.wideM.makeScale(w, 1, w));
    m.multiply(bindInverse);
    const e = m.elements, d = this.skinData;
    const o = (this.row * SKIN_W + BONE_AT + bone * 3) * 4;
    // The rows of the affine matrix.
    d[o] = e[0]; d[o + 1] = e[4]; d[o + 2] = e[8]; d[o + 3] = e[12];
    d[o + 4] = e[1]; d[o + 5] = e[5]; d[o + 6] = e[9]; d[o + 7] = e[13];
    d[o + 8] = e[2]; d[o + 9] = e[6]; d[o + 10] = e[10]; d[o + 11] = e[14];
  }

  /** Sets the figure's body paint (Rig.paint). */
  paint(paint: Float32Array): void {
    this.skinData.set(paint, (this.row * SKIN_W + PAINT_AT) * 4);
  }

  /** Curls an avatar's hands into fists, the left by `l` and the right by `r` (0 open .. 1; after paint, which clears it). */
  fist(l: number, r: number): void {
    const o = (this.row * SKIN_W + PAINT_AT + 5) * 4;
    this.skinData[o] = l;
    this.skinData[o + 1] = r;
  }

  /** Swings an avatar's hair (in its head's frame, m; after paint, which clears it). */
  hairSway(by: THREE.Vector3): void {
    const o = (this.row * SKIN_W + PAINT_AT + 4) * 4;
    this.skinData[o] = by.x;
    this.skinData[o + 1] = by.y;
    this.skinData[o + 2] = by.z;
  }

  /** Facial & breathing micro-motion (blink 0..1, gazeX/Y rad, ribcage breath -1..1). */
  micro(blink: number, gazeX: number, gazeY: number, breath: number): void {
    const o = (this.row * SKIN_W + PAINT_AT + 6) * 4;
    this.skinData[o] = blink;
    this.skinData[o + 1] = gazeX;
    this.skinData[o + 2] = gazeY;
    this.skinData[o + 3] = breath;
  }

  private readonly boneM = new THREE.Matrix4();
  private readonly wideM = new THREE.Matrix4();

  /** The figure being added is this much darker (someone deep in a shop by day, interiors.ts; ISSUES B101). */
  dim = 1;
  private readonly dimColor = new THREE.Color();

  /** Starts a figure: its row of joints in the skin texture. */
  figure(): void {
    this.row = Math.min(this.rows++, this.skinTexture.image.height - 1);
  }

  /**
   * Sets this figure's skin entry `entry`: where joint `J`, carried to the part's joint by `o`
   * (J's frame, before widening), has gone relative to the part's own joint `F`, both widened by
   * `w` across, as the parts are drawn: W⁻¹ · F⁻¹ · J · T(o) · W. F and J are rigid but for a
   * uniform scale.
   */
  skin(entry: number, F: THREE.Matrix4, J: THREE.Matrix4, ox: number, oy: number, oz: number, w: number): void {
    const f = F.elements, j = J.elements, d = this.skinData;
    const s2 = f[0] * f[0] + f[1] * f[1] + f[2] * f[2];
    const tx = j[12] - f[12], ty = j[13] - f[13], tz = j[14] - f[14];
    let o = (this.row * SKIN_W + entry * 3) * 4;
    for (let i = 0; i < 3; i++, o += 4) {
      // Row i of F⁻¹ · J: column i of F (its rotation transposed) against J's columns.
      const fx = f[i * 4] / s2, fy = f[i * 4 + 1] / s2, fz = f[i * 4 + 2] / s2;
      const r0 = fx * j[0] + fy * j[1] + fz * j[2];
      const r1 = fx * j[4] + fy * j[5] + fz * j[6];
      const r2 = fx * j[8] + fy * j[9] + fz * j[10];
      const t = fx * tx + fy * ty + fz * tz + r0 * ox + r1 * oy + r2 * oz;
      // Widened: W⁻¹ on the left divides row i by its width, W on the right multiplies columns.
      const wi = i === 1 ? 1 : w;
      d[o] = (r0 * w) / wi;
      d[o + 1] = r1 / wi;
      d[o + 2] = (r2 * w) / wi;
      d[o + 3] = t / wi;
    }
  }

  get fine(): boolean {
    return this.detail.fine;
  }

  /** Adds a part of the figure being added; `a`, `b`: the skin entries of the joints above and below it. */
  put(key: string, matrix: THREE.Matrix4, color: THREE.Color, tile?: [number, number], a = 0, b = 0): void {
    const p = this.parts.get(key);
    if (!p || p.count >= p.mesh.instanceMatrix.count) return;
    p.mesh.setMatrixAt(p.count, matrix);
    p.mesh.setColorAt(p.count, this.dim === 1 ? color : this.dimColor.copy(color).multiplyScalar(this.dim));
    if (p.tile && tile) p.tile.setXY(p.count, tile[0], tile[1]);
    if (p.ref) p.ref.setXYZ(p.count, this.row, a, b);
    if (p.sway) p.sway.setXYZ(p.count, 0, 0, 0);
    p.count++;
  }

  /** Swings the free ends of the hair just put (its own frame, m). */
  sway(key: string, by: THREE.Vector3): void {
    const p = this.parts.get(key);
    if (p?.sway && p.count) p.sway.setXYZ(p.count - 1, by.x, by.y, by.z);
  }

  begin(): void {
    for (const p of this.parts.values()) p.count = 0;
    for (const b of this.bodies.values()) b.count = 0;
    for (const b of this.hdBodies.values()) b.count = 0;
    for (const ab of this.avatarBatches) ab.begin();
    this.hdActiveCount = 0;
    this.rows = 0;
  }

  end(): void {
    if (this.rows) filledRows.set(this.skinTexture, Math.min(this.rows, this.skinTexture.image.height));
    for (const ab of this.avatarBatches) ab.end();
    for (const b of this.hdBodies.values()) {
      b.mesh.count = b.count;
      b.mesh.visible = b.count > 0;
      if (b.count) b.fig.needsUpdate = true;
    }
    for (const b of this.bodies.values()) {
      b.mesh.count = b.count;
      b.mesh.visible = b.count > 0;
      if (b.count) b.fig.needsUpdate = true;
    }
    for (const p of this.parts.values()) {
      p.mesh.count = p.count;
      p.mesh.visible = p.count > 0;
      if (!p.count) continue;
      p.mesh.instanceMatrix.needsUpdate = true;
      if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
      if (p.tile) p.tile.needsUpdate = true;
      if (p.ref) p.ref.needsUpdate = true;
      if (p.sway) p.sway.needsUpdate = true;
    }
  }
}

/** For the checks (ISSUES B167): where an umbrella was put, world space. */
export interface UmbrellaProbe {
  pose: Pose;
  /** The grip (the handle in the fist), the canopy's middle, the shaft's direction, the head's middle. */
  grip: THREE.Vector3;
  canopy: THREE.Vector3;
  up: THREE.Vector3;
  head: THREE.Vector3;
  scale: number;
  /** The grip from the head's middle along the figure's own left, up and forward (m). */
  rel: number[];
  /** How far the grip is out from the chest's middle to the hand's own side (m; the chest's x is the figure's left). */
  side: number;
  /** Which hand, and whether that arm was posed for it (not left to the clip). */
  hand: 'l' | 'r';
  posed: boolean;
  clipArms: boolean;
  phone: boolean;
  gait: number;
  mocap: boolean;
}

/** What's held at the side, the arm swinging as it walks: a clip moves these arms too. */
const SWINGING: Hold[] = ['briefcase', 'handbag', 'shopping', 'takeout', 'beer', 'basket', 'flowers', 'birdcage'];
const ONE = new THREE.Vector3(1, 1, 1);
/** Where the right wrist goes for a phone at the ear, in the head's frame. */
const EAR = new THREE.Vector3(-0.13, -0.11, 0.03);

/** How far above the ground the soft shadow under a figure lies (m). */
const BLOB_LIFT = 0.02;

/**
 * A soft dark spot, darkest in the middle (for the shadow under each figure): an alpha map, as the cars' (undershadow.ts).
 * (A canvas texture of black with its alpha until 12-18, ISSUES B270: on screen the spots were not there at all, under
 * anyone, by day or by night; the same mesh with a plain opaque colour showed every one in its place.)
 */
function blobTexture(): THREE.Texture {
  const S = 64, data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const d = Math.min(1, Math.hypot(x + 0.5 - S / 2, y + 0.5 - S / 2) / (S / 2));
      // 0.68 in the middle, 0.42 at 0.45 of the radius, nothing at the rim (the canvas gradient's stops), eased.
      // (0.85 in the middle since B270 第二轮: at 0.68 the spot under someone on paving in the rain read only as a little
      // darkness at the soles.)
      const a = d < 0.45 ? BLOB_CORE - (BLOB_CORE - 0.42) * (d / 0.45) : 0.42 * (1 - THREE.MathUtils.smoothstep(d, 0.45, 1));
      data.fill(Math.round(255 * a), (y * S + x) * 4, (y * S + x) * 4 + 4);
    }
  }
  const tex = new THREE.DataTexture(data, S, S);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
const blobParams = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
/** The spots' strength (?rblob, 0 none): in the sun a little lighter (the sun's own shadow does the rest), in the shade, at night, in rain fuller. */
const BLOB_K = Number(blobParams.get('rblob') ?? 1);
/**
 * Their size, a multiplier (?rblobs; 1 as it was until B270 第二轮), and the middle's darkness (0.68 as it was). The
 * spot spreads a little past the shoes, as the darkness under someone does on an overcast day.
 */
const BLOB_SIZE = Number(blobParams.get('rblobs') ?? 1.35), BLOB_CORE = blobParams.get('rblobs') === '1' ? 0.68 : 0.85;

// ---------- the batch ----------

export class FigureBatch {
  readonly group = new THREE.Group();
  /** Cats, pigeons and birds go in here too; dogs are drawn with their owners. */
  readonly animals = new AnimalBatch(48);
  private readonly near: PartSet;
  private readonly far: PartSet;
  private readonly heroNear: PartSet;
  private readonly heroRig: Rig;
  private readonly rigs: Rig[];
  /** Each character under an umbrella (null for those carrying something already), and in a raincoat. */
  private readonly umbrellaRigs: (Rig | null)[];
  private readonly phoneRigs: Rig[];
  private readonly coatRigs: Rig[];
  private readonly eye = new THREE.Vector3();
  private time = 0;
  private count = 0;
  private readonly q: Pose = { ...STANDING };
  private readonly at = new THREE.Vector3();
  private readonly base = new THREE.Matrix4();
  private readonly hips = new THREE.Matrix4();
  private readonly spine = new THREE.Matrix4();
  private readonly head = new THREE.Matrix4();
  private readonly arm = new THREE.Matrix4();
  private readonly elbow = new THREE.Matrix4();
  private readonly wrist = new THREE.Matrix4();
  private readonly lHand = new THREE.Matrix4();
  private readonly rHand = new THREE.Matrix4();
  private readonly leg = new THREE.Matrix4();
  private readonly knee = new THREE.Matrix4();
  private readonly ankle = new THREE.Matrix4();
  /** A figure's joints about its feet, when they come from a clip. */
  private readonly mc = { hips: new THREE.Matrix4(), chest: new THREE.Matrix4(), arm: new THREE.Matrix4(), elbow: new THREE.Matrix4(), leg: new THREE.Matrix4(), knee: new THREE.Matrix4() };
  private readonly mv = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly t = new THREE.Matrix4();
  private readonly r = new THREE.Matrix4();
  private readonly wide = new THREE.Matrix4();
  private readonly dog = new THREE.Matrix4();
  private readonly blob: THREE.InstancedMesh;
  private readonly blobM = new THREE.Matrix4();
  private blobCount = 0;
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  /** A limb placed by its end (solve): its bones' turns, and the wrist's. */
  private readonly qa = new THREE.Quaternion();
  private readonly qb = new THREE.Quaternion();
  private readonly qc = new THREE.Quaternion();
  private readonly qx = new THREE.Quaternion();
  private readonly ik = { dir: new THREE.Vector3(), pole: new THREE.Vector3(), mid: new THREE.Vector3(), tip: new THREE.Vector3(), x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3(), basis: new THREE.Matrix4() };
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly m3 = new THREE.Matrix3();
  private readonly hairV = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private readonly hairM = new THREE.Matrix4();
  /** For the regression checks (ISSUES P29): where the last figure added has its ankles (world; left, right), if set. */
  probe: { ankles: [THREE.Vector3, THREE.Vector3]; umbrellas?: UmbrellaProbe[] } | null = null;
  /** Each figure's hair spring (putHair), by its pose (every figure keeps its own). */
  private readonly hairSprings = new WeakMap<Pose, HairSpring>();
  /** Spreads the breeze's phase from one head to the next (not Math.random: the checks replay a seeded stream). */
  private hairSeeds = 0;

  constructor(private readonly capacity: number) {
    this.group.name = 'figures';
    this.group.add(this.animals.group);
    const shapes = avatarShapes();
    const allAvatars = !!(shapes && [HERO, ...CHARACTERS].every((ch) => shapes[avatarFor(ch) ?? '']));
    // When all characters use Rocketbox avatars, paint only a 1-character placeholder atlas instead of 280+ throwaway 2D tiles.
    const atlases = paintAtlases(allAvatars ? [HERO] : CHARACTERS);
    const shared = {
      plain: new THREE.MeshLambertMaterial(),
      hair: hairMaterial(),
      prop: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      gloss: new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: '#9a9a9a', side: THREE.DoubleSide }),
    };
    const materials = (a: typeof atlases, face = a.face) => (skin: THREE.Texture): Record<MaterialKey, THREE.Material> => ({
      torso: atlasMaterial(a.torso, THREE.FrontSide, skin),
      face: atlasMaterial(face),
      body: bodyMaterial(a.fabric, a.torso, face, skin),
      fabric: atlasMaterial(a.fabric, THREE.FrontSide, skin),
      fabric2: atlasMaterial(a.fabric, THREE.DoubleSide, skin),
      ...shared,
    });
    const nearFaces = paintFaces(allAvatars ? [HERO] : CHARACTERS, allAvatars ? 1 : 2);
    this.near = new PartSet(NEAR, this.group, materials(atlases, nearFaces), capacity, true, true);
    this.far = new PartSet(FAR, this.group, materials(atlases), capacity, true, false);
    this.rigs = CHARACTERS.map((ch, i) => rig(ch, atlases, i));
    this.umbrellaRigs = CHARACTERS.map((ch, i) => (ch.hold ? null : rig({ ...ch, hold: 'umbrella', tints: { ...ch.tints, umbrella: UMBRELLAS[i % UMBRELLAS.length] } }, atlases, i)));
    this.phoneRigs = CHARACTERS.map((ch, i) => rig({ ...ch, hold: 'phone', dog: undefined, gait: ch.gait === 'drunk' ? undefined : ch.gait }, atlases, i));
    this.coatRigs = CHARACTERS.map((ch, i) => {
      const coat = COATS[i % COATS.length];
      return rig({ ...ch, top: { ...ch.top, c: coat }, bottomColor: coat }, atlases, i);
    });
    const heroAtlases = paintAtlases([HERO], allAvatars ? 1 : 4);
    // Hero already uses dedicated UASTC KTX2 (m10.ktx2 + m10-ns.ktx2) — skip duplicate 38 MB WebP HD streaming!
    this.heroNear = new PartSet(NEAR, this.group, materials(heroAtlases), 2, false, false);
    this.heroRig = rig(HERO, heroAtlases, 0);
    if (this.heroRig.body && this.heroRig.bodyKind === 'm') Object.assign(this.heroRig, { hair: 'hair_hero', hairFitted: true });
    if (allAvatars) {
      for (const a of [atlases.torso, atlases.face, atlases.fabric, nearFaces, heroAtlases.torso, heroAtlases.face, heroAtlases.fabric]) a.release();
    }
    this.blob = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#000000', alphaMap: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      capacity,
    );
    this.blob.name = 'figure-blob';
    this.blob.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.blob.frustumCulled = false;
    this.blob.count = 0;
    this.group.add(this.blob);
  }

  /** Starts a frame: `eye` (the camera) decides who gets the detailed parts. */
  begin(eye?: THREE.Vector3, time = 0): void {
    if (eye) this.eye.copy(eye);
    this.time = time;
    this.count = 0;
    this.blobCount = 0;
    this.near.begin();
    this.far.begin();
    this.heroNear.begin();
    this.animals.begin();
  }

  /**
   * Adds a figure standing on `feet` (a transform at ground level, facing +z). `ground`: the height
   * of the ground under it when the feet may be off it (the player jumping), for the soft shadow.
   */
  add(feet: THREE.Matrix4, look: Look, pose: Pose, ground?: number, dim = 1, contact?: (ankle: THREE.Matrix4) => void): void {
    if (this.count >= this.capacity) return;
    this.count++;
    const dist = this.at.setFromMatrixPosition(feet).distanceTo(this.eye);
    const close = dist < NEAR_DISTANCE;
    const ultraDist = cookImmediateHd() ? 12.0 : ULTRA_DISTANCE;
    const ultra = dist < ultraDist;
    const hero = close && look.type === HERO_LOOK.type;
    let rg = hero ? this.heroRig : (look.phone ? this.phoneRigs[look.type] : this.rigs[look.type]) ?? this.rigs[1];
    // In the rain (ISSUES B81): riders in raincoats; six in ten of those out walking with empty hands under umbrellas.
    if (!hero && RAIN.value > 0.3 && pose.down === 0) {
      if (look.coat && !pose.hold) rg = this.coatRigs[look.type] ?? rg;
      else if (pose.hold && !look.indoor && !rg.hold && (look.scale * 7919.3) % 1 < UMBRELLA_SHARE) rg = this.umbrellaRigs[look.type] ?? rg;
    }
    const set = hero ? this.heroNear : close ? this.near : this.far;
    set.figure();
    set.dim = dim;
    const q = Object.assign(this.q, pose);
    q.footL = pose.footL ?? 0;
    q.footR = pose.footR ?? 0;
    const holding = (pose.hold || (!!look.phone && !hero)) && pose.down === 0;
    if (holding && pose.hold && rg.stride < 1) {
      q.legL *= rg.stride;
      q.legR *= rg.stride;
      q.kneeL *= rg.stride;
      q.kneeR *= rg.stride;
    }
    // Arms: how far out from the body (outward positive) and turned in about their length.
    let outL = 0, outR = 0, twistL = 0, twistR = 0;
    const armL0 = q.armL, armR0 = q.armR, elbowL0 = q.elbowL, elbowR0 = q.elbowR;
    // An umbrella is held up in one hand whatever the clip does with the arms (staggering, running off); with
    // the phone at the right ear it goes to the left hand (ISSUES B167).
    const umbrellaArm = holding && rg.hold === 'umbrella' ? (pose.phoneAtEar ? 'l' : 'r') : null;
    if (umbrellaArm === 'l') {
      q.armL = UMBRELLA_ARM[0];
      q.elbowL = UMBRELLA_ARM[1];
      outL = UMBRELLA_ARM[2];
      twistL = -UMBRELLA_ARM[3];
    } else if (umbrellaArm === 'r') [outL, outR, twistL, twistR] = this.holdPose('umbrella', q);
    // (Look.phone: the pose's own arms hold it, as a sitter's on a bench, B242; holdPose's are a walker's.)
    else if (holding && rg.hold && !look.phone && !(pose.mocap && pose.arms === 'clip')) [outL, outR, twistL, twistR] = this.holdPose(rg.hold, q);
    // Whole-body sway (a drunk), and a twist and lean of the upper body (a drunk, or dancing on a scooter).
    let roll = 0, yaw = 0, lean = 0, turn = 0;
    const seed = look.scale * 977;
    if (holding && rg.ch.gait === 'drunk') {
      const t = this.time;
      roll = Math.sin(t * 1.7 + seed) * 0.12;
      yaw = Math.sin(t * 0.9 + seed * 1.3) * 0.25;
      lean = Math.sin(t * 2.3 + seed) * 0.1;
      q.head += 0.12 + Math.sin(t * 1.1 + seed) * 0.12;
      q.armL += Math.sin(t * 2.6 + seed) * 0.4;
      outL += 0.2 + Math.sin(t * 2 + seed) * 0.15;
    }
    if (rg.ch.dance && !pose.hold && pose.down === 0) {
      // Both hands off the handlebars.
      const t = this.time + seed;
      q.armL = -2.5 + 0.55 * Math.sin(t * 5);
      q.armR = -2.5 + 0.55 * Math.sin(t * 5 + Math.PI);
      q.elbowL = -0.45 - 0.35 * Math.sin(t * 5);
      q.elbowR = -0.45 + 0.35 * Math.sin(t * 5);
      outL = 0.35 + 0.2 * Math.sin(t * 2.5);
      outR = 0.35 - 0.2 * Math.sin(t * 2.5);
      turn = 0.35 * Math.sin(t * 2.5);
      lean = 0.12 * Math.sin(t * 5);
      q.head = 0.18 * Math.sin(t * 10);
    }
    // On their feet (not sitting, riding or knocked down): walking, the hips turn with the legs and
    // the shoulders against them, the weight goes over the foot on the ground and the head keeps
    // looking ahead; standing, they breathe, shift their weight from foot to foot and glance about.
    // Turns are about the vertical, in the body's frame: hips, chest and head each relative to the feet.
    let hipYaw = 0, chestYaw = 0, headYaw = 0, sway = 0, breath = 0;
    if (q.down === 0 && Math.abs(q.legL + q.legR) < 0.3) {
      const g = THREE.MathUtils.clamp(pose.gait ?? 0, 0, 1), sn = Math.sin(pose.phase), cs = Math.cos(pose.phase);
      hipYaw = -0.13 * g * sn;
      chestYaw = 0.09 * g * sn;
      // Over the right foot as the left swings through (its knee bent at phase 0), and back.
      sway = -0.02 * g * cs;
      const idle = 1 - THREE.MathUtils.smoothstep(g, 0, 0.15);
      if (idle > 0) {
        const k = look.type * 12.9898 + seed, tm = this.time;
        breath = idle * 0.004 * Math.sin(tm * 1.6 + k);
        const shift = Math.sin(tm * 0.31 + k);
        const onto = THREE.MathUtils.smoothstep(Math.abs(shift), 0.3, 0.9) * Math.sign(shift);
        sway += idle * 0.025 * onto;
        // The other knee eases.
        if (onto > 0) q.kneeR += idle * 0.1 * onto; else q.kneeL -= idle * 0.1 * onto;
        const glance = Math.sin(tm * 0.23 + k * 1.7) * Math.sin(tm * 0.57 + k);
        headYaw = idle * 0.55 * THREE.MathUtils.smoothstep(Math.abs(glance), 0.3, 0.6) * Math.sign(glance);
        chestYaw += headYaw * 0.2;
      if (pose.twist) chestYaw += pose.twist;
      }
    }

    const { base, hips, spine, head, arm, elbow, wrist, leg, knee, ankle, m, t, r } = this;
    const s = look.scale * rg.ch.scale, w = rg.w;
    const widen = this.wide.makeScale(w, 1, w);

    // A soft shadow on the ground under the feet (stretched out under someone knocked flat), smaller
    // the higher they are off it.
    const blob = this.blobM.copy(feet);
    let lift = 1;
    if (ground !== undefined) {
      lift = THREE.MathUtils.clamp(1 - (blob.elements[13] - ground) / 1.5, 0.35, 1);
      blob.elements[13] = Math.min(blob.elements[13], ground);
    }
    blob.multiply(t.makeTranslation(0, BLOB_LIFT, -0.85 * q.down * s)).multiply(r.makeScale(0.62 * BLOB_SIZE * w * s * lift, 1, (0.5 * BLOB_SIZE + 1.1 * q.down) * s * lift));
    if (this.blobCount < this.capacity) this.blob.setMatrixAt(this.blobCount++, blob);

    base.copy(feet);
    // Walking backwards for exercise: facing the other way.
    if (rg.ch.gait === 'backward' && q.down === 0) base.multiply(r.makeRotationY(Math.PI));
    if (yaw) base.multiply(r.makeRotationY(yaw));
    if (roll) base.multiply(r.makeRotationZ(roll));
    base.multiply(t.makeScale(s, s, s));
    if (q.down > 0) {
      // Tip over backwards about the heels.
      base.multiply(t.makeTranslation(0, 0.14 * q.down, -0.1 * q.down)).multiply(r.makeRotationX(-q.down * Math.PI * 0.5));
    }
    // From a clip: each joint is placed at the end of its parent with the figure's own lengths, and
    // takes the clip's turn (mocap.ts); the frames are first made about the feet (`mc`), then put
    // on the base. The arms busy holding something keep their poses from holdPose.
    const mp = q.down === 0 ? pose.mocap : undefined;
    const mc = this.mc, v = this.mv;
    const held = (arm: number, arm0: number, el: number, el0: number, out: number, twist: number) =>
      holding && rg.hold !== null && !SWINGING.includes(rg.hold) && (arm !== arm0 || el !== el0 || out !== 0 || twist !== 0);
    const angles = !mp || pose.arms === 'angles', clipArms = pose.arms === 'clip';
    const busyL = angles || umbrellaArm === 'l' || (!clipArms && (held(q.armL, armL0, q.elbowL, elbowL0, outL, twistL) || rg.ch.gait === 'drunk'));
    const busyR = angles || umbrellaArm === 'r' || (!clipArms && held(q.armR, armR0, q.elbowR, elbowR0, outR, twistR));
    if (mp) {
      v.set(mp.hip.x, BODY.hipY + mp.hip.y, mp.hip.z);
      mc.hips.compose(v, mp.q[BONE.hips], ONE);
      mc.chest.compose(v, mp.q[BONE.chest], ONE);
      // Bending, swaying and twisting at the waist carry the shoulders and head along.
      if (pose.bend) mc.chest.multiply(r.makeRotationX(pose.bend));
      if (lean) mc.chest.multiply(r.makeRotationZ(lean));
      if (turn) mc.chest.multiply(r.makeRotationY(turn));
      hips.copy(base).multiply(mc.hips);
      spine.copy(base).multiply(mc.chest);
    } else {
      hips.copy(base).multiply(t.makeTranslation(sway, BODY.hipY + q.bob, 0));
      if (hipYaw) hips.multiply(r.makeRotationY(hipYaw));
      spine.copy(hips);
      if (chestYaw !== hipYaw) spine.multiply(r.makeRotationY(chestYaw - hipYaw));
      spine.multiply(r.makeRotationX(q.tilt));
      if (lean) spine.multiply(r.makeRotationZ(lean));
      if (turn) spine.multiply(r.makeRotationY(turn));
      if (breath) spine.multiply(t.makeTranslation(0, breath, 0));
    }
    // One continuous body: each joint's frame goes into the figure's row and the body follows them
    // (bodyMesh.ts); otherwise the old parts, one per bone.
    const body = rg.body, inv = body?.bindInverse;
    if (inv) {
      set.paint(rg.paint);
      // Gentle relaxed finger curl when empty-handed, and firm grip curl (0.82) on whichever hand holds an umbrella or prop!
      const gWave = Math.sin(pose.phase);
      const gripL = holding && (umbrellaArm === 'l' || (!!rg.hold && GRIP_LEFT.includes(rg.hold)));
      const gripR = holding && (umbrellaArm === 'r' || (!!rg.hold && !NO_GRIP_RIGHT.includes(rg.hold)));
      const restL = pose.fist ? pose.fist[0] : gripL ? 0.84 : (0.34 + 0.04 * gWave);
      const restR = pose.fist ? pose.fist[1] : gripR ? 0.84 : (0.36 - 0.04 * gWave);
      set.fist(restL, restR);
      // Procedural eye blink, subtle micro-saccade gaze, and ribcage breathing for living near-camera faces
      if (ultra && q.down === 0) {
        const personSeed = look.type * 17.31 + look.scale * 53.7;
        const period = 3.6 + (personSeed % 2.2);
        const cyc = (this.time + personSeed * 0.7) % period;
        // Crisp 150 ms anatomical blink pulse (stays open at early studio t=0.4s so portraits don't catch mid-blink)
        const blink = this.time > 0.5 && cyc < 0.15 ? Math.sin((cyc / 0.15) * Math.PI) : 0;
        const gazeX = 0.055 * Math.sin(this.time * 0.65 + personSeed) + 0.025 * Math.sin(this.time * 1.9 + personSeed * 2.1);
        const gazeY = 0.028 * Math.sin(this.time * 0.48 + personSeed * 1.3);
        const breathAmt = Math.sin(this.time * 1.55 + personSeed);
        set.micro(blink, gazeX, gazeY, breathAmt);
      } else {
        set.micro(0, 0, 0, 0);
      }
      set.putBody(rg.bodyKind, ultra);
      set.bone(BONE.hips, hips, rg.bw, inv[BONE.hips]);
      set.bone(BONE.chest, spine, rg.bw, inv[BONE.chest]);
    }
    set.skin(SK.hips, spine, hips, 0, 0, 0, w);
    if (!body) {
      set.put(rg.torso, m.copy(spine).multiply(widen), WHITE, rg.torsoTile, SK.hips);
      set.put('neck', m.copy(spine).multiply(widen), rg.skin);
    }
    if (mp) {
      v.set(0, rg.headY, rg.headZ).applyMatrix4(mc.chest);
      head.copy(base).multiply(t.compose(v, mp.q[BONE.head], ONE));
    } else {
      head.copy(spine).multiply(t.makeTranslation(0, rg.headY, rg.headZ));
      if (headYaw !== chestYaw) head.multiply(r.makeRotationY(headYaw - chestYaw));
    }
    head.multiply(r.makeRotationX(q.head));
    if (inv) set.bone(BONE.head, head, 1, inv[BONE.head]);
    if (rg.hair && rg.hairFitted) this.putHair(set, rg, head, pose);
    if (rg.avatarSwing && set !== this.far) set.hairSway(this.swayOf(rg.avatarSwing, head, pose));
    // What's worn on the head, made for one skull, sized to this one.
    const hk = rg.headK, hf = rg.headFit;
    head.multiply(t.makeScale(hk * hf.x, hk * hf.y, hk * hf.z));
    if (!body) set.put('head', head, WHITE, rg.faceTile);
    if (rg.hair && !rg.hairFitted) this.putHair(set, rg, head, pose);
    if (rg.hat) set.put(rg.hat, head, rg.hatColor);
    else if (look.helmet) set.put('hat_helmet', head, hero ? HELMETS[2] : HELMETS[Math.floor(look.type * 3 + look.scale * 977) % HELMETS.length]);

    for (const side of [1, -1]) {
      const left = side > 0;
      if (mp && !(left ? busyL : busyR)) {
        v.set(side * rg.shoulderX, rg.shoulderY, rg.shoulderZ).applyMatrix4(mc.chest);
        if (!left && pose.phoneAtEar) this.toEar(mp, rg, v);
        let qu = mp.q[left ? BONE.upperL : BONE.upperR], qf = mp.q[left ? BONE.foreL : BONE.foreR], qh = mp.q[left ? BONE.handL : BONE.handR];
        const ik = left ? pose.reach?.handL : pose.reach?.handR;
        if (ik && ik.w > 0) {
          // The middle of the hand where it's wanted, by this figure's own arm; the wrist keeps
          // the clip's turn from the forearm.
          this.solve(v, ik.at, rg.upLen, rg.foLen + HAND_GRIP, ik.pole, true, this.qa, this.qb);
          if (ik.w < 1) {
            // (From the clip's towards the solution: slerpQuaternions would copy the clip's over the solution first.)
            this.qa.copy(this.qx.copy(qu).slerp(this.qa, ik.w));
            this.qb.copy(this.qx.copy(qf).slerp(this.qb, ik.w));
          }
          this.qc.copy(qf).invert().multiply(qh).premultiply(this.qb);
          qu = this.qa;
          qf = this.qb;
          qh = this.qc;
        }
        mc.arm.compose(v, qu, ONE);
        arm.copy(base).multiply(mc.arm);
        v.set(0, -rg.upLen, 0).applyMatrix4(mc.arm);
        mc.elbow.compose(v, qf, ONE);
        elbow.copy(base).multiply(mc.elbow);
        v.set(0, -rg.foLen, 0).applyMatrix4(mc.elbow);
        // Turned to point and face as the pose has it (a fist's knuckles on, the palm on a shove).
        // Otherwise damp raw CMU mocap wrist bend 78% toward the forearm so walking hands stay anatomically aligned!
        const aim = pose.palms?.[left ? 0 : 1], own = rg.body?.palm?.[left ? 0 : 1];
        if (aim && aim.w > 0 && own) qh = this.aimHand(qh, aim, own);
        else qh = this.qc.copy(qh).slerp(qf, 0.78);
        wrist.copy(base).multiply(t.compose(v, qh, ONE));
      } else {
        arm.copy(spine)
          .multiply(t.makeTranslation(side * rg.shoulderX, rg.shoulderY, rg.shoulderZ))
          .multiply(r.makeRotationZ(side * (0.07 + (left ? outL : outR))))
          .multiply(t.makeRotationX(left ? q.armL : q.armR));
        const twist = left ? twistL : twistR;
        if (twist) arm.multiply(r.makeRotationY(twist));
        elbow.copy(arm).multiply(t.makeTranslation(0, -rg.upLen, 0)).multiply(r.makeRotationX(left ? q.elbowL : q.elbowR));
        wrist.copy(elbow).multiply(t.makeTranslation(0, -rg.foLen, 0));
      }
      if (inv) {
        set.bone(left ? BONE.upperL : BONE.upperR, arm, rg.bw, inv[left ? BONE.upperL : BONE.upperR]);
        set.bone(left ? BONE.foreL : BONE.foreR, elbow, rg.bw, inv[left ? BONE.foreL : BONE.foreR]);
        set.bone(left ? BONE.handL : BONE.handR, wrist, rg.bw, inv[left ? BONE.handL : BONE.handR]);
      }
      // The arm bends into the shoulder, the upper arm and forearm into each other, the cuff with the hand.
      const k = left ? 0 : 1;
      set.skin(SK.shoulder + k, arm, spine, side * rg.shoulderX, rg.shoulderY, rg.shoulderZ, w);
      set.skin(SK.elbowUp + k, arm, elbow, 0, rg.upLen, 0, w);
      set.skin(SK.armFore + k, elbow, arm, 0, -rg.upLen, 0, w);
      set.skin(SK.hand + k, elbow, wrist, 0, rg.foLen, 0, w);
      const ua = SK.shoulder + k, ub = SK.elbowUp + k, fa = SK.armFore + k, fb = SK.hand + k;
      m.copy(arm).multiply(widen);
      // With a body, only what's worn over it: a wide sleeve (a short one is painted on).
      if (!body) set.put(rg.upperKey, m, rg.upper.color, rg.upper.tile, ua, ub);
      if (rg.shortSleeve && !body) set.put('sleeveShort', m, rg.shortSleeve.color, rg.shortSleeve.tile, ua, ub);
      const top = rg.shortSleeve ?? rg.upper;
      if (set.fine && !body) set.put('shoulder', m, top.color, top.tile, ua, ub);
      m.copy(elbow).multiply(widen);
      if (set.fine && !body) set.put('elbow', m, rg.elbow.color, rg.elbow.tile, fa, fb);
      if (!body) set.put(rg.foreKey, m, rg.fore.color, rg.fore.tile, fa, fb);
      if (rg.wideSleeve) set.put('sleeveWide', m, rg.wideSleeve.color, rg.wideSleeve.tile, fa, fb);
      if (!body) set.put(left ? 'handL' : 'handR', m.copy(wrist).multiply(widen), rg.skin);
      (left ? this.lHand : this.rHand).copy(wrist);
    }

    const flat = q.down > 0 ? 0 : pose.hold ? 0.7 : 1;
    for (const side of [1, -1]) {
      const left = side > 0;
      const kneeAngle = left ? q.kneeL : q.kneeR, legAngle = left ? q.legL : q.legR;
      if (mp) {
        v.set(side * rg.hipX, 0, 0).applyMatrix4(mc.hips);
        let qt = mp.q[left ? BONE.thighL : BONE.thighR], qs = mp.q[left ? BONE.shinL : BONE.shinR];
        const ik = left ? pose.reach?.footL : pose.reach?.footR;
        if (ik && ik.w > 0) {
          // The ankle where it's wanted (on a pedal, on the ground); the foot keeps its own turn.
          this.solve(v, ik.at, THIGH, SHIN, ik.pole, false, this.qa, this.qb);
          if (ik.w < 1) {
            this.qa.copy(this.qx.copy(qt).slerp(this.qa, ik.w));
            this.qb.copy(this.qx.copy(qs).slerp(this.qb, ik.w));
          }
          qt = this.qa;
          qs = this.qb;
        }
        mc.leg.compose(v, qt, ONE);
        leg.copy(base).multiply(mc.leg);
        v.set(0, -THIGH, 0).applyMatrix4(mc.leg);
        mc.knee.compose(v, qs, ONE);
        knee.copy(base).multiply(mc.knee);
        v.set(0, -SHIN, 0).applyMatrix4(mc.knee);
        ankle.copy(base).multiply(t.compose(v, mp.q[left ? BONE.footL : BONE.footR], ONE));
      } else {
        leg.copy(hips).multiply(t.makeTranslation(side * rg.hipX, 0, 0));
        if (hipYaw) leg.multiply(r.makeRotationY(-hipYaw));
        if (sway) leg.multiply(r.makeRotationZ(-sway / (THIGH + SHIN)));
        leg.multiply(r.makeRotationX(legAngle));
        knee.copy(leg).multiply(t.makeTranslation(0, -THIGH, 0)).multiply(r.makeRotationX(kneeAngle));
        ankle.copy(knee).multiply(t.makeTranslation(0, -SHIN, 0)).multiply(r.makeRotationX(-(legAngle + kneeAngle) * flat + ((left ? q.footL : q.footR) ?? 0)));
      }
      contact?.(ankle);
      if (this.probe) this.probe.ankles[left ? 0 : 1].setFromMatrixPosition(ankle);
      // The thigh bends into the hips, thigh and shin into each other, the hem with the foot; a skirt swings with each leg.
      const k = left ? 0 : 1;
      set.skin(SK.hipLeg + k, leg, hips, side * rg.hipX, 0, 0, w);
      set.skin(SK.kneeUp + k, leg, knee, 0, THIGH, 0, w);
      set.skin(SK.legShin + k, knee, leg, 0, -THIGH, 0, w);
      set.skin(SK.ankle + k, knee, ankle, 0, SHIN, 0, w);
      if (rg.skirt) set.skin(SK.skirt + k, hips, leg, -side * rg.hipX, 0, 0, w);
      if (inv) {
        set.bone(left ? BONE.thighL : BONE.thighR, leg, rg.bw, inv[left ? BONE.thighL : BONE.thighR]);
        set.bone(left ? BONE.shinL : BONE.shinR, knee, rg.bw, inv[left ? BONE.shinL : BONE.shinR]);
        set.bone(left ? BONE.footL : BONE.footR, ankle, 1, inv[left ? BONE.footL : BONE.footR]);
      }
      // With a body, only wide trouser legs and shorts go over it; nothing over an avatar's own clothes.
      const over = (key: string) => !rg.avatar && (!body || key.endsWith('Wide'));
      if (rg.thigh && over(rg.thigh.key)) set.put(rg.thigh.key, m.copy(leg).multiply(widen), rg.thigh.paint.color, rg.thigh.paint.tile, SK.hipLeg + k, SK.kneeUp + k);
      m.copy(knee).multiply(widen);
      if (set.fine && over(rg.knee.key)) set.put(rg.knee.key, m, rg.knee.paint.color, rg.knee.paint.tile, SK.legShin + k, SK.ankle + k);
      if (over(rg.shin.key)) set.put(rg.shin.key, m, rg.shin.paint.color, rg.shin.paint.tile, SK.legShin + k, SK.ankle + k);
      if (!rg.avatar) set.put(rg.shoe, ankle, rg.shoeColor);
      if (rg.sole && set.fine) set.put(rg.sole, ankle, SOLE);
    }
    if (rg.skirt) set.put(rg.skirt.key, m.copy(hips).multiply(widen), rg.skirt.paint.color, rg.skirt.paint.tile, SK.skirt, SK.skirt + 1);

    for (const p of rg.props) {
      if (p.held && !holding) continue;
      let frame: THREE.Matrix4;
      switch (p.frame) {
        case 'rHand':
          frame = this.rHand;
          if (p.kind === 'umbrella') frame = this.umbrellaFrame(umbrellaArm === 'l' ? this.lHand : this.rHand, base, head, m);
          break;
        case 'lHand': frame = this.lHand; break;
        case 'head':
          if (rg.avatar && (p.kind === 'glasses' || p.kind === 'sunglasses' || p.kind === 'aviators')) {
            // Undo HAIR_FIT inflation so eyewear sits snugly on Rocketbox nose bridge & ears
            frame = m.copy(head).multiply(t.makeTranslation(0, -0.008, -0.005)).multiply(r.makeScale(0.91, 0.92, 0.89));
          } else frame = head;
          break;
        case 'hips':
          // A broom swept from side to side.
          frame = m.copy(hips).multiply(r.makeRotationY(Math.sin(this.time * 2.4) * 0.35));
          break;
        default: {
          frame = spine;
          // Fit torso-worn bags & camera to each Rocketbox avatar's actual shoulder width/height so straps never float!
          if (rg.avatar && (p.kind === 'tote' || p.kind === 'satchel' || p.kind === 'backpack' || p.kind === 'camera')) {
            const sx = THREE.MathUtils.clamp(rg.shoulderX / 0.185, 0.78, 1.08);
            const sy = THREE.MathUtils.clamp(rg.shoulderY / BODY.torso, 0.84, 1.04);
            frame = m.copy(spine).multiply(r.makeScale(sx, sy, 0.94));
          }
          // Carried in both arms: sat on the hands where the clip has them.
          const c = CARRIED[p.kind];
          if (c && mp && !busyL && !busyR) {
            this.a.set(c[0], c[1], c[2]).applyMatrix4(spine);
            this.b.set(0, -HAND_GRIP, 0).applyMatrix4(this.lHand);
            this.b.add(this.mv.set(0, -HAND_GRIP, 0).applyMatrix4(this.rHand)).multiplyScalar(0.5);
            this.b.y += (c[3] + 0.03) * s;
            frame = m.copy(spine);
            frame.elements[12] += this.b.x - this.a.x;
            frame.elements[13] += this.b.y - this.a.y;
            frame.elements[14] += this.b.z - this.a.z;
          }
        }
      }
      set.put(p.key, frame, p.color);
      if (p.kind === 'umbrella' && this.probe?.umbrellas) {
        const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyEuler(UMBRELLA_TILT);
        this.probe.umbrellas.push({
          pose, grip: new THREE.Vector3().setFromMatrixPosition(frame), canopy: at(0, UMBRELLA_CANOPY, 0).applyMatrix4(frame),
          up: at(0, 1, 0).transformDirection(frame), head: new THREE.Vector3().setFromMatrixPosition(head), scale: s,
          // Sideways from the chest's middle, towards the hand's own side (+), in the chest's frame.
          side: new THREE.Vector3().setFromMatrixPosition(frame).sub(new THREE.Vector3().setFromMatrixPosition(spine))
            .dot(new THREE.Vector3().setFromMatrixColumn(spine, 0).normalize()) * (umbrellaArm === 'l' ? 1 : -1),
          rel: ((d: THREE.Vector3) => [0, 1, 2].map((c) => d.dot(new THREE.Vector3().setFromMatrixColumn(base, c).normalize())))(
            new THREE.Vector3().setFromMatrixPosition(frame).sub(new THREE.Vector3().setFromMatrixPosition(head))),
          hand: umbrellaArm === 'l' ? 'l' : 'r', posed: umbrellaArm === 'l' ? busyL : busyR,
          clipArms: pose.arms === 'clip', phone: !!pose.phoneAtEar, gait: pose.gait ?? 0, mocap: !!mp,
        });
      }
    }

    if (rg.ch.dog && pose.hold) {
      // The dog trots alongside, or sits when its owner stops; the lead runs from the left hand to its collar.
      const gait = pose.gait ?? 0;
      this.dog.copy(feet).multiply(t.makeTranslation(DOG_AT.x, DOG_AT.y, DOG_AT.z));
      this.animals.quad(rg.ch.dog, this.dog, pose.phase * 1.3, Math.min(1, gait * 1.2), gait > 0.15 || q.down > 0 ? 'walk' : 'sit', 1);
      if (holding) {
        this.a.set(0, -0.09, 0).applyMatrix4(this.lHand);
        this.b.copy(COLLAR[rg.ch.dog]).applyMatrix4(this.dog);
        const d = this.b.sub(this.a);
        const len = d.length();
        this.quat.setFromUnitVectors(this.up, d.divideScalar(len || 1));
        m.compose(this.a.addScaledVector(d, len / 2), this.quat, this.b.set(1, len, 1));
        set.put('leash', m, rg.ch.dog === 'shiba' ? LEASH_RED : LEASH_BLUE);
      }
    }
  }

  /**
   * Swings the right arm of a clip pose about the shoulder (at `shoulder`, about the feet) so the
   * wrist comes up beside the ear, the phone in the hand reaching it: the figures' upper arms are
   * longer than the clips', which leaves the hand short of the head.
   */
  /**
   * Puts the figure's hair on `head`, its free ends swung by a spring that follows the top of the
   * head (near figures only): they lag as the head bobs, turns and stops, and stream back a little
   * in the air as the figure goes along, with a faint breeze standing still.
   */
  private putHair(set: PartSet, rg: Rig, head: THREE.Matrix4, pose: Pose): void {
    set.put(rg.hair!, head, rg.hairColor);
    if (set === this.far) return;
    set.sway(rg.hair!, this.swayOf(HAIR_SWING[rg.hair!] ?? SHORT_SWING, head, pose));
  }

  /**
   * How far the free ends of a figure's hair are swung (in the frame of `head`, m), by a spring
   * that follows the top of the head: they lag as the head bobs, turns and stops, and stream back a
   * little in the air as the figure goes along, with a faint breeze standing still.
   */
  private swayOf(sw: HairSwing, head: THREE.Matrix4, pose: Pose): THREE.Vector3 {
    const anchor = this.hairV[0].set(0, 0.09, -0.01).applyMatrix4(head);
    let s = this.hairSprings.get(pose);
    const dt = s ? this.time - s.t : 0;
    if (!s || dt <= 0 || dt > 0.25) {
      if (!s) {
        s = { t: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), last: new THREE.Vector3(), vel: new THREE.Vector3(), seed: (this.hairSeeds++ * 2.39996) % TAU_F };
        this.hairSprings.set(pose, s);
      }
      s.p.copy(anchor);
      s.v.set(0, 0, 0);
      s.vel.set(0, 0, 0);
    } else {
      // The head's velocity, smoothed over a few frames.
      const vel = this.hairV[1].subVectors(anchor, s.last).divideScalar(dt);
      s.vel.lerp(vel, Math.min(1, dt * 12));
      // A damped spring toward the head (HAIR_SWING), in sub-steps for stability.
      const n = Math.ceil(dt / 0.016), h = dt / n;
      for (let i = 0; i < n; i++) {
        const ax = sw.k * (anchor.x - s.p.x) - sw.c * (s.v.x - s.vel.x);
        const ay = sw.k * (anchor.y - s.p.y) - sw.c * (s.v.y - s.vel.y);
        const az = sw.k * (anchor.z - s.p.z) - sw.c * (s.v.z - s.vel.z);
        s.v.x += ax * h; s.v.y += ay * h; s.v.z += az * h;
        s.p.addScaledVector(s.v, h);
      }
    }
    s.t = this.time;
    s.last.copy(anchor);
    // How far the ends hang behind: the spring's lag and the air going past, kept within a few centimetres.
    const by = this.hairV[2].subVectors(s.p, anchor).multiplyScalar(sw.lag).addScaledVector(s.vel, -sw.drag);
    const breeze = 0.0025 * Math.sin(this.time * 1.3 + s.seed) + 0.0015 * Math.sin(this.time * 3.1 + s.seed * 2);
    by.x += breeze;
    by.z += breeze * 0.5;
    // Up and down less: hair lying on the head can't drop into it.
    by.y *= 0.5;
    if (by.length() > sw.max) by.setLength(sw.max);
    // Into the hair's own frame.
    by.applyMatrix3(this.m3.setFromMatrix4(this.hairM.copy(head).invert()));
    return by;
  }

  /**
   * Two bones from `root` reaching for `end` (lengths a and b; short of it if it's too far), the
   * middle joint towards `pole` (ISSUES P29): their turns into qa and qb as a clip has them (each
   * bone's y up from its far end; z the way the limb folds: an arm's to the inside of the elbow, a
   * leg's to the front of the knee, as the figures' own swing makes them). `arm`: an elbow, which
   * points at the pole while the forearm folds away from it; else a knee, which does the same with
   * the shin.
   */
  private readonly aimQ = new THREE.Quaternion();
  private readonly aimM = new THREE.Matrix4();
  private readonly aimN = new THREE.Matrix4();
  private readonly aimU = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private readonly aimV = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  /**
   * A hand's turn (figure's frame) eased `aim.w` of the way from `from` to pointing along aim.point
   * with its palm facing aim.palm, the palm being `own` in the hand joint's frame (the avatar's,
   * bodyMesh.ts). The joint points down its -y.
   */
  private aimHand(from: THREE.Quaternion, aim: HandAim, own: THREE.Vector3): THREE.Quaternion {
    const [u1, u2, u3] = this.aimU, [v1, v2, v3] = this.aimV;
    u1.set(0, -1, 0);
    u2.copy(own).addScaledVector(u1, -own.dot(u1)).normalize();
    u3.crossVectors(u1, u2);
    v1.copy(aim.point).normalize();
    v2.copy(aim.palm).addScaledVector(v1, -aim.palm.dot(v1));
    if (v2.lengthSq() < 1e-6) return from;
    v2.normalize();
    v3.crossVectors(v1, v2);
    this.aimM.makeBasis(v1, v2, v3).multiply(this.aimN.makeBasis(u1, u2, u3).transpose());
    this.aimQ.setFromRotationMatrix(this.aimM);
    return aim.w >= 1 ? this.aimQ : this.aimQ.copy(this.qx.copy(from).slerp(this.aimQ, aim.w));
  }

  private solve(root: THREE.Vector3, end: THREE.Vector3, a: number, b: number, pole: THREE.Vector3, arm: boolean, qa: THREE.Quaternion, qb: THREE.Quaternion): void {
    const { dir, pole: p, mid, tip, x, y, z, basis } = this.ik;
    dir.subVectors(end, root);
    let len = dir.length();
    if (len > 1e-6) dir.divideScalar(len);
    else dir.set(0, -1, 0);
    len = THREE.MathUtils.clamp(len, Math.abs(a - b) + 1e-3, (a + b) * 0.999);
    const along = (a * a - b * b + len * len) / (2 * len), out = Math.sqrt(Math.max(0, a * a - along * along));
    p.copy(pole).addScaledVector(dir, -pole.dot(dir));
    if (p.lengthSq() < 1e-8) p.set(0, 0, arm ? -1 : 1).addScaledVector(dir, -dir.z);
    p.normalize();
    mid.copy(root).addScaledVector(dir, along).addScaledVector(p, out);
    tip.copy(root).addScaledVector(dir, len);
    // The upper bone: z the way the lower one folds (an arm's), or against it (a leg's).
    y.subVectors(root, mid).normalize();
    z.subVectors(tip, mid);
    z.addScaledVector(y, -z.dot(y));
    if (z.lengthSq() < 1e-8) z.copy(p).negate().addScaledVector(y, p.dot(y));
    z.normalize();
    if (!arm) z.negate();
    x.crossVectors(y, z);
    qa.setFromRotationMatrix(basis.makeBasis(x, y, z));
    // The lower bone: z towards the upper one (an arm's), or away from it (a leg's).
    const z0x = z.x, z0y = z.y, z0z = z.z;
    y.subVectors(mid, tip).normalize();
    z.subVectors(root, mid);
    z.addScaledVector(y, -z.dot(y));
    if (z.lengthSq() < 1e-8) z.set(z0x, z0y, z0z).addScaledVector(y, -(z0x * y.x + z0y * y.y + z0z * y.z));
    else if (!arm) z.negate();
    z.normalize();
    x.crossVectors(y, z);
    qb.setFromRotationMatrix(basis.makeBasis(x, y, z));
  }

  private toEar(mp: MocapPose, rg: Rig, shoulder: THREE.Vector3): void {
    const mc = this.mc, v = this.a, w = this.b;
    // Where the wrist is: down the upper arm, then down the forearm.
    v.set(0, -rg.upLen, 0).applyQuaternion(mp.q[BONE.upperR]).add(shoulder);
    v.add(w.set(0, -rg.foLen, 0).applyQuaternion(mp.q[BONE.foreR]));
    // Where it should be: beside the right ear (the head's -x side), a little below and forward.
    mc.leg.compose(w.set(0, rg.headY, rg.headZ).applyMatrix4(mc.chest), mp.q[BONE.head], ONE);
    w.copy(EAR).applyMatrix4(mc.leg);
    const swing = this.quat.setFromUnitVectors(v.sub(shoulder).normalize(), w.sub(shoulder).normalize());
    for (const b of [BONE.upperR, BONE.foreR, BONE.handR]) mp.q[b].premultiply(swing);
  }

  /**
   * Where the umbrella goes (ISSUES B167): out of the fist, its stick leaning from there towards a point
   * just above the head and a little ahead of it, so the canopy covers the head however the body
   * leans or the arm swings, but never more than UMBRELLA_LEAN off the vertical.
   */
  private umbrellaFrame(hand: THREE.Matrix4, base: THREE.Matrix4, head: THREE.Matrix4, out: THREE.Matrix4): THREE.Matrix4 {
    const grip = this.a.set(0, -HAND_GRIP, 0).applyMatrix4(hand);
    const aim = this.b.setFromMatrixPosition(head);
    const e = base.elements;
    // The figure's own up and forward, its scale in them.
    aim.x += e[4] * UMBRELLA_OVER[0] + e[8] * UMBRELLA_OVER[1];
    aim.y += e[5] * UMBRELLA_OVER[0] + e[9] * UMBRELLA_OVER[1];
    aim.z += e[6] * UMBRELLA_OVER[0] + e[10] * UMBRELLA_OVER[1];
    // The stick goes up in front of the face, not through it: where it passes the head's middle, at least
    // UMBRELLA_CLEAR ahead of it (a head bent or turned over the hand), else the top is moved forward till it is.
    const t = (head.elements[13] - grip.y) / (aim.y - grip.y);
    if (t > 0 && t < 1) {
      const sc = Math.hypot(e[8], e[9], e[10]), fx = e[8] / sc, fz = e[10] / sc;
      const ahead = (grip.x + (aim.x - grip.x) * t - head.elements[12]) * fx + (grip.z + (aim.z - grip.z) * t - head.elements[14]) * fz;
      const short = UMBRELLA_CLEAR * sc - ahead;
      if (short > 0) {
        aim.x += fx * short / t;
        aim.z += fz * short / t;
      }
    }
    const want = aim.sub(grip).normalize();
    const off = Math.acos(THREE.MathUtils.clamp(want.y, -1, 1));
    if (off > UMBRELLA_LEAN) {
      const h = Math.hypot(want.x, want.z), k = Math.sin(UMBRELLA_LEAN) / h;
      want.set(want.x * k, Math.cos(UMBRELLA_LEAN), want.z * k);
    }
    // As made, the stick leans back with the canopy (UMBRELLA_TILT); turn it about onto `want`.
    out.copy(base).setPosition(0, 0, 0);
    const now = this.mv.set(0, 1, 0).applyEuler(UMBRELLA_TILT).transformDirection(out);
    this.quat.setFromUnitVectors(now, want);
    return out.premultiply(this.t.makeRotationFromQuaternion(this.quat)).setPosition(grip);
  }

  /** Arm angles for what the hands are doing; returns [outL, outR, twistL, twistR]. */
  private holdPose(hold: Hold, q: Pose): [number, number, number, number] {
    const t = this.time;
    switch (hold) {
      case 'phone': q.armR = -0.3; q.elbowR = -1.35; q.head = 0.32; return [0, -0.23, 0, 0];
      case 'selfie': q.armR = -2.05; q.elbowR = -0.2; q.head = -0.08; return [0, 0.5, 0, 0];
      // Fanning the face.
      case 'fan': q.armR = -0.55; q.elbowR = -1.9 + 0.3 * Math.sin(t * 7); return [0, -0.2, 0, 0];
      case 'umbrella': q.armR = UMBRELLA_ARM[0]; q.elbowR = UMBRELLA_ARM[1]; return [0, UMBRELLA_ARM[2], 0, UMBRELLA_ARM[3]];
      case 'basket': case 'flowers': q.armL *= 0.3; q.elbowL = -0.25; return [0.17, 0, 0, 0];
      case 'briefcase': case 'handbag': case 'shopping': q.armR *= 0.45; q.elbowR = -0.08; return [0, 0.05, 0, 0];
      // The order swings at the side, the arm held a little out so it clears the running legs.
      case 'takeout': q.armR *= 0.4; q.elbowR = -0.3; return [0, 0.16, 0, 0];
      case 'clutch': q.armR = 0.08; q.elbowR = -1.0; return [0, -0.05, 0, 0];
      case 'cane': q.armR = -0.22 + q.armR * 0.2; q.elbowR = -0.3; return [0, 0.05, 0, 0];
      case 'coffee': case 'tea': case 'tanghulu': q.armR = -0.2; q.elbowR = -1.3; return [0, -0.02, 0, 0];
      case 'broom':
        q.armR = -0.55; q.elbowR = -0.6; q.armL = -0.45; q.elbowL = -0.9;
        return [-0.12, -0.05, 0, 0];
      case 'parcel': q.armL = q.armR = -0.55; q.elbowL = q.elbowR = -1.05; return [-0.04, -0.04, 0, 0];
      case 'rod': q.armR = -0.35; q.elbowR = -1.1; return [0, -0.05, 0, 0];
      case 'foldfan': q.armR = -0.12; q.elbowR = -0.8; return [0, -0.02, 0, 0];
      case 'flag': q.armR = -2.75; q.elbowR = -0.15; return [0, -0.1, 0, 0];
      case 'birdcage': q.armR = -0.25; q.elbowR = -0.5; return [0, 0.04, 0, 0];
      case 'ball': q.armL = 0; q.elbowL = -1.2; return [0.12, 0, 0, 0];
      case 'behind': q.armL = q.armR = 0.42; q.elbowL = q.elbowR = -1.35; return [-0.12, -0.12, -1.5, 1.5];
      case 'beer': q.armR *= 0.6; q.elbowR = -0.25; return [0, 0.08, 0, 0];
      case 'melon': q.armL = q.armR = -0.45; q.elbowL = q.elbowR = -1.25; return [-0.02, -0.02, 0, 0];
      case 'leash': q.armL = -0.3; q.elbowL = -0.55; return [0.12, 0, 0, 0];
      case 'clap': {
        q.armL = q.armR = -0.6;
        q.elbowL = q.elbowR = -1.25;
        const o = -0.17 + 0.11 * Math.sin(t * 5);
        return [o, o, 0, 0];
      }
    }
  }

  end(): void {
    (this.blob.material as THREE.MeshBasicMaterial).opacity = BLOB_K * (0.75 + 0.25 * Math.max(NIGHT.value, RAIN.value));
    this.blob.count = this.blobCount;
    this.blob.visible = this.blobCount > 0;
    this.blob.instanceMatrix.needsUpdate = true;
    this.near.end();
    this.far.end();
    this.heroNear.end();
    this.animals.end();
  }
}
