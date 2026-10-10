// Bakes motion-captured clips from the CMU Graphics Lab Motion Capture Database onto the figures'
// joints, alongside the Quaternius clips (bake-mocap.mjs): public/data/mocap-cmu.bin, which
// src/people/mocap.ts reads after mocap.bin, in the same format.
//
//   node scripts/bake-cmu.mjs <folder of .bvh files>
//
// The clips are the BVH conversion by Bruce Hahne (cgspeed.com) of the CMU database, mirrored at
//   https://github.com/una-dinosauria/cmu-mocap   (data/NNN/NN_MM.bvh, a few hundred KB each)
// Only the files named in CLIPS below are needed; they aren't kept in the repo (ISSUES P19).
// "The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with
// funding from NSF EIA-0196217." Free to use, in commercial products too (not to resell as data).
//
// These are real people walking about (Taipei Rush uses the same database): each walks a little
// differently, which the Quaternius clips (acted for games) don't. Every file starts with a T-pose
// facing +z, which is what each joint's turn is measured from, as bake-mocap.mjs does with its
// clips' T-pose: the figure's arms and legs hang straight down, so each limb bone is first swung
// from straight down to where it points in the T-pose.
//
// A walk or run loop is one stride cut out of a longer take: the window where the pose at its end
// best matches its start, the little that's left over spread across it so it loops seamlessly, the
// ground covered taken out (the game moves the figure) and turned to walk along +z. Standing clips
// loop the same way over a few seconds.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { BVHLoader } from 'three/examples/jsm/loaders/BVHLoader.js';

const OUT = 'public/data/mocap-cmu.bin';
const FPS = 30;
const HIP_UNIT = 10000;
/** The figures' leg, hip joint to ankle (body.ts: BODY.hipY - BODY.footH), m. */
const LEG = 0.9 - 0.07;

/** The figure's joints, in the order the frames keep them (mocap.ts MOCAP_BONES). */
const BONES = ['hips', 'chest', 'head', 'upperL', 'foreL', 'handL', 'upperR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
/** The BVH bone for each joint. The torso is one rigid piece, so it turns with the middle of the spine. */
const SOURCE = {
  hips: 'Hips', chest: 'Spine', head: 'Head',
  upperL: 'LeftArm', foreL: 'LeftForeArm', handL: 'LeftHand',
  upperR: 'RightArm', foreR: 'RightForeArm', handR: 'RightHand',
  thighL: 'LeftUpLeg', shinL: 'LeftLeg', footL: 'LeftFoot',
  thighR: 'RightUpLeg', shinR: 'RightLeg', footR: 'RightFoot',
};
/** What each limb bone points at: it hangs straight down on the figure. */
const TIP = {
  upperL: 'LeftForeArm', foreL: 'LeftHand', handL: 'LeftFingerBase',
  upperR: 'RightForeArm', foreR: 'RightHand', handR: 'RightFingerBase',
  thighL: 'LeftLeg', shinL: 'LeftFoot', thighR: 'RightLeg', shinR: 'RightFoot',
};

/**
 * The clips: name in the game, file, the stretch of the take to look in (s), and for a loop how
 * long one cycle may be (s). Walks and runs are one stride (two steps); standing loops a few seconds.
 */
const CLIPS = [
  // One man (subject 16) at five paces, the locomotion Taipei Rush uses too.
  { name: 'cmu_walk', file: '16_15', from: 0.3, to: 3.5, cycle: [0.9, 1.4] },
  { name: 'cmu_walk_fast', file: '16_21', from: 0.3, to: 3.0, cycle: [0.8, 1.2] },
  { name: 'cmu_jog', file: '16_35', from: 0.3, to: 2.5, cycle: [0.6, 0.9] },
  { name: 'cmu_run', file: '16_46', from: 0.1, to: 2.0, cycle: [0.5, 0.8] },
  // Other people's everyday walks, so the street isn't one man walking (windows where they're under way).
  { name: 'cmu_walk_b', file: '137_29', from: 1.2, to: 7.5, cycle: [0.9, 1.5] },
  { name: 'cmu_walk_c', file: '91_29', from: 3.5, to: 7.5, cycle: [0.9, 1.5] },
  { name: 'cmu_walk_d', file: '104_19', from: 1.5, to: 5, cycle: [0.9, 1.5] },
  { name: 'cmu_walk_e', file: '82_08', from: 9.6, to: 13.2, cycle: [0.9, 1.5] },
  { name: 'cmu_walk_f', file: '35_01', from: 0.2, to: 2.9, cycle: [0.9, 1.4] },
  { name: 'cmu_walk_g', file: '07_01', from: 0.2, to: 2.5, cycle: [0.9, 1.4] },
  { name: 'cmu_walk_quick', file: '91_22', from: 3.5, to: 7, cycle: [0.8, 1.3] },
  { name: 'cmu_walk_woman', file: '113_25', from: 0.4, to: 3.8, cycle: [0.9, 1.5] },
  { name: 'cmu_walk_woman_b', file: '111_34', from: 2, to: 14, cycle: [0.9, 1.6] },
  // Standing about, in windows where they stay on the spot.
  { name: 'cmu_wait', file: '82_08', from: 0.4, to: 8, cycle: [3, 7], stand: true },
  { name: 'cmu_wait_bus', file: '40_10', from: 0.3, to: 4.8, cycle: [2.5, 4.4], stand: true },
  { name: 'cmu_stand_woman', file: '113_21', from: 1, to: 11, cycle: [4, 8], stand: true },
  { name: 'cmu_stand_woman_b', file: '111_28', from: 9.5, to: 15.5, cycle: [3, 5.5], stand: true },
];

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node scripts/bake-cmu.mjs <folder of .bvh files>');
  process.exit(1);
}

const Y = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

/** Every frame of a take, as the world turn of each joint (from the T-pose) and where the hips and feet are. */
function sample(file) {
  const { skeleton, clip } = new BVHLoader().parse(readFileSync(join(dir, `${file}.bvh`), 'utf8'));
  const root = skeleton.bones[0];
  const holder = new THREE.Group();
  holder.add(root);
  const bone = (n) => {
    const b = skeleton.bones.find((x) => x.name === n);
    if (!b) throw new Error(`${file}: no bone ${n}`);
    return b;
  };
  const mixer = new THREE.AnimationMixer(holder);
  mixer.clipAction(clip).play();
  const src = BONES.map((b) => bone(SOURCE[b]));
  const thighs = [bone('LeftUpLeg'), bone('RightUpLeg')];
  const feet = [bone('LeftFoot'), bone('RightFoot')];
  const pos = (o, v = new THREE.Vector3()) => o.getWorldPosition(v);

  // Frame 0 is the T-pose: what every turn is measured from, and how long the leg is.
  mixer.setTime(0);
  holder.updateMatrixWorld(true);
  const offset = BONES.map((b, i) => {
    const q = src[i].getWorldQuaternion(new THREE.Quaternion()).invert();
    if (TIP[b]) q.multiply(new THREE.Quaternion().setFromUnitVectors(DOWN, pos(bone(TIP[b])).sub(pos(src[i])).normalize()));
    return q;
  });
  const hip0 = pos(thighs[0]).add(pos(thighs[1])).multiplyScalar(0.5);
  const leg = pos(thighs[0]).distanceTo(pos(feet[0]));
  const scale = LEG / leg;

  const step = 1 / FPS;
  const total = Math.floor((clip.duration - 1 / 120) / step);
  const frames = [];
  const q = new THREE.Quaternion();
  for (let f = 0; f < total; f++) {
    mixer.setTime(1 / 120 + f * step);
    holder.updateMatrixWorld(true);
    frames.push({
      hip: pos(thighs[0]).add(pos(thighs[1])).multiplyScalar(0.5).sub(hip0).multiplyScalar(scale),
      q: src.map((s, i) => s.getWorldQuaternion(q).multiply(offset[i]).clone()),
      feet: feet.map((o) => pos(o).sub(hip0).multiplyScalar(scale)),
    });
  }
  return frames;
}

const angle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a.dot(b))));
/** Which way the hips face (rad about y, 0 along +z). */
const facing = (fr) => {
  const v = new THREE.Vector3(0, 0, 1).applyQuaternion(fr.q[0]);
  return Math.atan2(v.x, v.z);
};
const yawQ = (a) => new THREE.Quaternion().setFromAxisAngle(Y, a);

/** How far apart two frames are once turned to face the same way: the joints' turns, and the hips' height. */
function distance(a, b) {
  const turn = yawQ(facing(a) - facing(b));
  let d = Math.abs(a.hip.y - b.hip.y) * 20;
  for (let i = 0; i < BONES.length; i++) d += angle(a.q[i], turn.clone().multiply(b.q[i]));
  return d;
}

/** Whether someone standing stays within a hand's breadth of where they started, through the window. */
function onTheSpot(all, s, len) {
  for (let f = s + 1; f <= s + len; f += 3) if (Math.hypot(all[f].hip.x - all[s].hip.x, all[f].hip.z - all[s].hip.z) > 0.12) return false;
  return true;
}

function bake(spec) {
  const all = sample(spec.file);
  const lo = Math.max(0, Math.round(spec.from * FPS)), hi = Math.min(all.length - 1, Math.round(spec.to * FPS));
  const [pMin, pMax] = spec.cycle.map((s) => Math.round(s * FPS));
  // The window whose end best matches its start (and the frame after its start), steady going.
  let best = { d: Infinity, start: lo, len: pMin };
  // A walk or run must be under way through the window (takes often start and end standing still).
  const least = spec.stand ? 0 : (spec.least ?? 0.6);
  for (let len = pMin; len <= pMax; len++) {
    for (let s = lo; s + len + 1 <= hi; s++) {
      if (least && Math.hypot(all[s + len].hip.x - all[s].hip.x, all[s + len].hip.z - all[s].hip.z) < least * (len / FPS)) continue;
      if (spec.stand && !onTheSpot(all, s, len)) continue;
      const d = distance(all[s], all[s + len]) + distance(all[s + 1], all[s + len + 1]);
      if (d < best.d) best = { d, start: s, len };
    }
  }
  const { start, len } = best;
  const cycle = all.slice(start, start + len + 1).map((f) => ({ hip: f.hip.clone(), q: f.q.map((x) => x.clone()), feet: f.feet.map((x) => x.clone()) }));

  // Turned so the ground covered is along +z (standing: so the hips face +z on average).
  const travel = cycle[len].hip.clone().sub(cycle[0].hip).setY(0);
  const walking = !spec.stand;
  let heading;
  if (walking) heading = Math.atan2(travel.x, travel.z);
  else {
    let sx = 0, sz = 0;
    for (const f of cycle) { const a = facing(f); sx += Math.sin(a); sz += Math.cos(a); }
    heading = Math.atan2(sx, sz);
  }
  const turn = yawQ(-heading);
  for (const f of cycle) {
    f.hip.applyQuaternion(turn);
    for (const x of f.q) x.premultiply(turn);
    for (const x of f.feet) x.applyQuaternion(turn);
  }
  // On the spot: the ground covered taken out evenly, the hips kept swaying about where they are.
  const gone = cycle[len].hip.clone().sub(cycle[0].hip);
  for (let f = 0; f <= len; f++) {
    const k = f / len;
    cycle[f].hip.x -= gone.x * k;
    cycle[f].hip.z -= gone.z * k;
    cycle[f].hip.y -= gone.y * k;
    for (const x of cycle[f].feet) x.sub(new THREE.Vector3(gone.x * k, 0, gone.z * k));
  }
  for (const k of ['x', 'z']) {
    const mean = cycle.slice(0, len).reduce((s, f) => s + f.hip[k], 0) / len;
    for (const f of cycle) f.hip[k] -= mean;
  }
  // What's left between the end and the start, spread across the cycle so it closes up.
  for (let i = 0; i < BONES.length; i++) {
    const rest = cycle[0].q[i].clone().multiply(cycle[len].q[i].clone().invert());
    for (let f = 0; f <= len; f++) cycle[f].q[i].premultiply(new THREE.Quaternion().slerp(rest, f / len)).normalize();
  }
  const frames = cycle.slice(0, len);

  // Where in the cycle the left foot is furthest ahead of the right.
  let leftForward = 0, ahead = -Infinity;
  frames.forEach((f, i) => { const a = f.feet[0].z - f.feet[1].z; if (a > ahead) { ahead = a; leftForward = i / len; } });
  const duration = len / FPS;
  const speed = walking ? Math.hypot(gone.x, gone.z) / duration : 0;
  return { name: spec.name, frames: len, duration, loop: true, leftForward: walking ? +leftForward.toFixed(4) : 0, speed: +speed.toFixed(3), hip: frames.map((f) => f.hip.toArray()), quats: frames.map((f) => f.q.map((x) => x.toArray())), fit: best.d };
}

const missing = CLIPS.filter((c) => !existsSync(join(dir, `${c.file}.bvh`)));
if (missing.length) {
  console.error(`missing in ${dir}: ${missing.map((c) => `${c.file}.bvh`).join(' ')}`);
  process.exit(1);
}
const baked = CLIPS.map(bake);
const values = [];
const header = { version: 1, fps: FPS, bones: BONES, hipUnit: HIP_UNIT, clips: [] };
for (const c of baked) {
  header.clips.push({ name: c.name, frames: c.frames, duration: +c.duration.toFixed(4), loop: c.loop, leftForward: c.leftForward, speed: c.speed, offset: values.length });
  for (let f = 0; f < c.frames; f++) {
    for (const v of c.hip[f]) values.push(Math.round(v * HIP_UNIT));
    for (const qq of c.quats[f]) for (const v of qq) values.push(Math.round(v * 32767));
  }
  console.log(`${c.name.padEnd(18)} ${String(c.frames).padStart(4)} frames ${c.duration.toFixed(2)} s  mismatch ${c.fit.toFixed(2)}${c.speed ? `  speed ${c.speed.toFixed(2)} m/s  left foot ahead at ${c.leftForward.toFixed(2)}` : ''}`);
}
const json = Buffer.from(JSON.stringify(header));
const pad = (4 - ((8 + json.length) % 4)) % 4;
const out = Buffer.alloc(8 + json.length + pad + values.length * 2);
out.write('MOCP', 0, 'ascii');
out.writeUInt32LE(json.length + pad, 4);
json.copy(out, 8);
out.fill(0x20, 8 + json.length, 8 + json.length + pad);
Buffer.from(new Int16Array(values).buffer).copy(out, 8 + json.length + pad);
writeFileSync(OUT, out);
console.log(`${OUT}: ${baked.length} clips, ${(out.length / 1024).toFixed(0)} KB`);
