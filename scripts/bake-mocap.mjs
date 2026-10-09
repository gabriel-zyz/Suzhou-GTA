// Bakes motion-captured clips onto the figures' joints (src/people/mocap.ts reads the result).
//
//   node scripts/bake-mocap.mjs <UAL1_Standard.glb> <UAL2_Standard.glb>
//
// The clips are Quaternius' Universal Animation Library 1 and 2, free (Standard) editions, CC0:
//   https://quaternius.itch.io/universal-animation-library   (UAL1, "Unreal-Godot/UAL1_Standard.glb")
//   https://opengameart.org/sites/default/files/universal_animation_library_2standard.zip   (UAL2)
// They aren't kept in the repo (8 MB each); only the baked public/data/mocap.bin is (ISSUES P11).
//
// Each of a figure's 15 parts takes the turn of the matching bone in the clip, while the figure
// keeps its own bone lengths (the clips' legs are 0.828 m, the figures' 0.83 m). Turns are in the
// figure's frame (y up, facing +z, its left at +x), as the clips are. The clips were recorded
// against a T-pose and the figures stand with their arms down, so each arm bone is first swung from
// hanging down to where it points in that T-pose; the other joints take their turn from the T-pose
// as it is. Locomotion clips walk on the spot: how fast the planted foot slides back gives the speed
// they were recorded at, so the game can step in time with how fast a figure really moves.
//
// File: "MOCP", a uint32 header length, the header (JSON), padding to 4 bytes, then int16 frames:
// per frame the hips' offset from standing (x, y, z, in 1/10000 m) and per joint a quaternion
// (x, y, z, w, times 32767).

import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const OUT = 'public/data/mocap.bin';
const FPS = 24;
const HIP_UNIT = 10000;

/** The figure's joints, in the order the frames keep them (mocap.ts MOCAP_BONES). */
const BONES = ['hips', 'chest', 'head', 'upperL', 'foreL', 'handL', 'upperR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
/** The clip's bone for each joint. The torso is one rigid piece, so it turns with the middle of the spine. */
const SOURCE = {
  hips: 'pelvis', chest: 'spine_02', head: 'Head',
  upperL: 'upperarm_l', foreL: 'lowerarm_l', handL: 'hand_l',
  upperR: 'upperarm_r', foreR: 'lowerarm_r', handR: 'hand_r',
  thighL: 'thigh_l', shinL: 'calf_l', footL: 'foot_l',
  thighR: 'thigh_r', shinR: 'calf_r', footR: 'foot_r',
};
/** What each arm bone points at, to find which way it points in the T-pose. */
const TIP = {
  upperL: 'lowerarm_l', foreL: 'hand_l', handL: 'middle_01_l',
  upperR: 'lowerarm_r', foreR: 'hand_r', handR: 'middle_01_r',
};

/** The clips the game uses, by source file (0: UAL1, 1: UAL2). Loops are those named _Loop. */
const CLIPS = [
  [0, 'Idle_Loop'], [0, 'Idle_Talking_Loop'], [1, 'Idle_FoldArms_Loop'], [1, 'Idle_TalkingPhone_Loop'],
  [0, 'Walk_Loop'], [1, 'Walk_Carry_Loop'], [0, 'Jog_Fwd_Loop'], [0, 'Sprint_Loop'],
  [0, 'Jump_Start'], [0, 'Jump_Loop'], [0, 'Jump_Land'], [1, 'LayToIdle'],
];

const files = process.argv.slice(2);
if (files.length < 2) {
  console.error('usage: node scripts/bake-mocap.mjs <UAL1_Standard.glb> <UAL2_Standard.glb>');
  process.exit(1);
}

async function load(path) {
  const buf = readFileSync(path);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((resolve, reject) => new GLTFLoader().parse(ab, '', resolve, reject));
}

function bake(gltf, name) {
  const scene = gltf.scene;
  const clip = gltf.animations.find((a) => a.name === name);
  if (!clip) throw new Error(`no clip ${name}`);
  const bone = (n) => {
    const o = scene.getObjectByName(n);
    if (!o) throw new Error(`no bone ${n}`);
    return o;
  };
  // Back to the T-pose the clips were recorded against.
  for (const [o, [p, q, s]] of gltf.rest) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); }
  scene.updateMatrixWorld(true);
  const pos = (o, v = new THREE.Vector3()) => o.getWorldPosition(v);
  const src = BONES.map((b) => bone(SOURCE[b]));
  const thighs = [bone('thigh_l'), bone('thigh_r')];
  const feet = [bone('foot_l'), bone('foot_r')];
  const balls = [bone('ball_l'), bone('ball_r')];
  const down = new THREE.Vector3(0, -1, 0);
  const offset = BONES.map((b, i) => {
    const q = src[i].getWorldQuaternion(new THREE.Quaternion()).invert();
    if (TIP[b]) q.multiply(new THREE.Quaternion().setFromUnitVectors(down, pos(bone(TIP[b])).sub(pos(src[i])).normalize()));
    return q;
  });
  const hip0 = pos(thighs[0]).add(pos(thighs[1])).multiplyScalar(0.5);

  const loop = name.endsWith('_Loop');
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(clip).play();
  // A loop's last key repeats its first; a one-off keeps its end.
  const steps = Math.max(2, Math.round(clip.duration * FPS));
  const frames = loop ? steps : steps + 1;
  const hip = [], quats = [], foot = [[], []], ball = [[], []];
  const q = new THREE.Quaternion(), a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let f = 0; f < frames; f++) {
    mixer.setTime((f / steps) * clip.duration);
    scene.updateMatrixWorld(true);
    hip.push(pos(thighs[0], a).add(pos(thighs[1], b)).multiplyScalar(0.5).sub(hip0).toArray());
    quats.push(src.map((s, i) => s.getWorldQuaternion(q).multiply(offset[i]).toArray()));
    feet.forEach((o, k) => foot[k].push(pos(o).toArray()));
    balls.forEach((o, k) => ball[k].push(pos(o).toArray()));
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);

  let leftForward = 0, speed = 0;
  if (loop) {
    // On the spot, but the hips drift a little: keep their sway and bounce about where they started.
    for (const k of [0, 2]) {
      const mean = hip.reduce((s, h) => s + h[k], 0) / frames;
      for (const h of hip) h[k] -= mean;
    }
    // Where in the cycle the left foot is furthest ahead of the right.
    let best = -Infinity;
    for (let f = 0; f < frames; f++) {
      const ahead = foot[0][f][2] - foot[1][f][2];
      if (ahead > best) { best = ahead; leftForward = f / frames; }
    }
    // How fast the ball of a foot on the ground slides back: the speed the steps were made for
    // (m/s), the median over the frames where it is down (the ankle lifts with the heel, so not it).
    const v = [];
    for (const track of ball) {
      const low = Math.min(...track.map((p) => p[1]));
      const down = (f) => track[f % frames][1] < low + 0.02;
      for (let f = 0; f < frames; f++) {
        if (down(f) && down(f + 1)) v.push(-(track[(f + 1) % frames][2] - track[f][2]) / (clip.duration / steps));
      }
    }
    v.sort((x, y) => x - y);
    speed = v.length ? v[v.length >> 1] : 0;
  }
  return { name, frames, duration: clip.duration, loop, leftForward: +leftForward.toFixed(4), speed: +speed.toFixed(3), hip, quats };
}

const sources = [];
for (const f of files) {
  const gltf = await load(f);
  gltf.rest = [];
  gltf.scene.traverse((o) => gltf.rest.push([o, [o.position.clone(), o.quaternion.clone(), o.scale.clone()]]));
  sources.push(gltf);
}

const baked = CLIPS.map(([s, name]) => bake(sources[s], name));
const values = [];
const header = { version: 1, fps: FPS, bones: BONES, hipUnit: HIP_UNIT, clips: [] };
for (const c of baked) {
  header.clips.push({ name: c.name, frames: c.frames, duration: +c.duration.toFixed(4), loop: c.loop, leftForward: c.leftForward, speed: c.speed, offset: values.length });
  for (let f = 0; f < c.frames; f++) {
    for (const v of c.hip[f]) values.push(Math.round(v * HIP_UNIT));
    for (const qq of c.quats[f]) for (const v of qq) values.push(Math.round(v * 32767));
  }
  console.log(`${c.name.padEnd(24)} ${String(c.frames).padStart(4)} frames ${c.duration.toFixed(2)} s${c.loop ? `  speed ${c.speed.toFixed(2)} m/s  left foot ahead at ${c.leftForward.toFixed(2)}` : ''}`);
}
const json = Buffer.from(JSON.stringify(header));
const pad = (4 - ((8 + json.length) % 4)) % 4;
const out = Buffer.alloc(8 + json.length + pad + values.length * 2);
out.write('MOCP', 0, 'ascii');
out.writeUInt32LE(json.length + pad, 4);
json.copy(out, 8);
out.fill(0x20, 8 + json.length, 8 + json.length + pad);
const ints = new Int16Array(values);
Buffer.from(ints.buffer).copy(out, 8 + json.length + pad);
writeFileSync(OUT, out);
console.log(`${OUT}: ${baked.length} clips, ${(out.length / 1024).toFixed(0)} KB`);
