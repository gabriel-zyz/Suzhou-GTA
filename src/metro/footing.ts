import * as T from 'three';
import { BODY } from '../people/body';
import { BONE, gaitPose, newMocapPose, stepPhase, mocapClip } from '../people/mocap';
import { newReach, STANDING, walkPose, type Pose } from '../people/figures';
import {
  layouts,
  railDoorAt,
  streetBelt,
  beltSpeed,
  exitAt,
  passageAt,
  onBelt,
  otherFace,
  MID,
  RAMP,
  type Branch,
} from './path';

const { clamp, smoothstep, lerp } = T.MathUtils;
const pitch = 1 / 3;

export interface Flight {
  // Unit vector in the direction of ascent, distance from the first riser.
  dx: number;
  dz: number;
  distance: number;
  base: number;
  offset: number;
  belt: boolean;
}
export function flightAt(
  x: number,
  z: number,
  branches: Branch[],
  reverse: boolean,
  clock: number,
  faceB = false,
): Flight | undefined {
  if (faceB) ({ x, z } = otherFace(x, z));
  const path = passageAt(x, z, branches, reverse);
  if (path?.exit) {
    const distance = Math.abs(z - 32) - 2.4;
    if (distance >= -0.35 && distance <= 12.35)
      return { dx: 0, dz: Math.sign(z - 32), base: 6, distance, offset: 0, belt: false };
    return;
  }
  if (x > RAMP - 0.35 && x < RAMP + 12.35 && Math.abs(z - MID) < 1.5) {
    const belt = onBelt(x, z);
    return {
      dx: faceB ? -1 : 1,
      dz: 0,
      distance: x - RAMP,
      base: 0,
      offset: belt ? (clock * beltSpeed) % pitch : 0,
      belt,
    };
  }
  if (branches === layouts.苏州火车站) {
    if (railDoorAt(x, z)) {
      const distance = Math.abs(x) - 66;
      if (distance <= 12.35) return { dx: Math.sign(x), dz: 0, distance, base: 12, offset: 0, belt: false };
    }
    if (z > 41.65) return;
  }
  if (Math.abs(x) < 13.65 || z < 22 || z > 42) return;
  const branch = branches[exitAt(x, z, branches, reverse)];
  if (!branch || branch.lift) return;
  const distance = Math.abs(x) - 14 - branch.run;
  if (distance < -0.35 || distance > 12.35) return;
  const rate = streetBelt(x, z, branches, reverse) * Math.sign(x);
  return {
    dx: Math.sign(x),
    dz: 0,
    distance,
    base: 6,
    offset: rate ? (((clock * rate) % pitch) + pitch) % pitch : 0,
    belt: !!rate,
  };
}
function tread(f: Flight, index: number) {
  return f.base + clamp((index + 1) / 6 + f.offset * 0.5, 0, 6);
}
function contactHeight(f: Flight, d: number) {
  return tread(f, Math.floor((d - f.offset) / pitch));
}

// Keep a stance foot at the centre of a tread. The other foot rises before it
// swings forward and lands after crossing the next riser. Reverse for descent.
function step(f: Flight, left: boolean) {
  const phase = (f.distance - f.offset) / pitch - 0.5;
  const index = Math.floor((phase + (left ? 0 : 1) + 0.5) / 2) * 2 - (left ? 0 : 1);
  const move = clamp(phase - index - 0.5, 0, 1);
  const t = smoothstep(move, 0.12, 0.88);
  const d = (index + 0.5 + 2 * t) * pitch + f.offset;
  const y = lerp(tread(f, index), tread(f, index + 2), smoothstep(move, 0, 0.82)) + 0.108 * Math.sin(move * Math.PI);
  return { d, y, move };
}

export class StationGait {
  pose: Pose = { ...STANDING };
  private motion = newMocapPose();
  private relaxed = newMocapPose();
  private reach = newReach();
  phase: number;
  private speed = 0;
  private resumed = false;
  constructor(seed: number) {
    this.phase = seed;
  }
  resume(phase: number, speed: number) {
    this.phase = phase;
    this.speed = speed;
    this.resumed = true;
  }
  sample(dt: number, time: number, speed: number, heading: number, scale: number, ground: number, flight?: Flight) {
    // On the crossing frame, surface movement already advanced these feet.
    if (this.resumed) dt = 0;
    this.resumed = false;
    this.speed = dt > 0 && dt < 0.2 ? T.MathUtils.damp(this.speed, speed, 14, dt) : speed;
    const walk = this.speed / scale;
    const stairBlend = flight ? smoothstep(flight.distance, -0.32, 0.19) * (1 - smoothstep(flight.distance, 11.81, 12.32)) : 0;
    if (flight && stairBlend > 0.05 && this.speed > 0.08) {
      // Sync arm/hip/chest gait phase to the actual stair tread cadence so upper body & legs move in natural counter-phase!
      const stairPhase = ((flight.distance - flight.offset) / pitch) * Math.PI;
      // (Towards the nearest turn of it: the walk's phase runs on without wrapping, and a plain lerp to the stair's
      // spun the arms through dozens of cycles over the first and last half metre of a flight, ISSUES P68.)
      const free = stepPhase(this.phase, walk, dt), turn = Math.PI * 2;
      const gap = ((((stairPhase - free) % turn) + turn + Math.PI) % turn) - Math.PI;
      this.phase = free + gap * stairBlend;
    } else {
      this.phase = stepPhase(this.phase, walk, dt);
    }
    const pose = walkPose(this.pose, this.phase, Math.min(1, walk / 1.4), clamp((walk - 2) / 2, 0, 1));
    pose.reach = undefined;
    pose.bend = undefined;
    if (!gaitPose(this.motion, walk, this.phase, time)) {
      pose.mocap = undefined;
      return pose;
    }
    pose.mocap = this.motion;
    const q = this.motion.q;
    // The CMU standing clip has both hands tucked behind the hips. Relax the
    // shoulders and bring each wrist towards the forearm on this shorter rig.
    const idle = mocapClip('Idle_Loop');
    const still = 1 - smoothstep(walk, 0, 0.98);
    if (idle && still > 0) {
      const relaxed = idle.sample(time, this.relaxed);
      for (const b of [BONE.upperL, BONE.foreL, BONE.handL, BONE.upperR, BONE.foreR, BONE.handR])
        q[b].slerp(relaxed.q[b], 0.81 * still);
      q[BONE.head].slerp(relaxed.q[BONE.head], 0.54 * still);
    }
    for (const [hand, fore] of [
      [BONE.handL, BONE.foreL],
      [BONE.handR, BONE.foreR],
    ]) {
      const angle = q[hand].angleTo(q[fore]);
      if (angle > 0.36) q[hand].slerp(q[fore], 1 - 0.36 / angle);
    }
    pose.fist = [0.14, 0.14];
    if (!flight) return pose;
    const f = flight,
      sn = Math.sin(heading),
      cs = Math.cos(heading),
      axis = f.dx * sn + f.dz * cs,
      lateral = f.dx * cs - f.dz * sn;
    const blend = stairBlend;
    const moving = smoothstep(this.speed, 0.08, 0.58) * smoothstep(Math.abs(axis), 0.55, 0.89);
    // Natural stair posture: lean forward climbing up, stay upright/slightly back descending while glancing down at steps
    pose.bend = blend * (axis > 0 ? 0.20 : -0.04) * moving;
    pose.head = blend * (axis > 0 ? -0.05 : 0.16);
    let hip = 0;
    for (const left of [true, false]) {
      const ik = left ? this.reach.footL : this.reach.footR;
      const foot = this.motion.q[left ? BONE.footL : BONE.footR];
      const x = left ? 0.1 : -0.1;
      const target = step(f, left);
      const standing = f.distance + lateral * scale * x;
      const height = lerp(contactHeight(f, standing), target.y, moving);
      const forward = ((target.d - f.distance) * axis) / scale - 0.045;
      const dy = (height - ground) / scale;
      ik.at.set(x, BODY.footH + dy + 0.007, lerp(-0.03, forward, moving));
      ik.pole.set(x * 0.85, 0.25, 1);
      ik.w = blend;
      // Natural stair ankle articulation: toes lift slightly clearing a riser going up, reach gently down descending
      const swing = Math.sin(target.move * Math.PI) * moving;
      const anklePitch = axis > 0 ? -0.22 * swing : 0.24 * swing;
      stairFootQ.setFromAxisAngle(X_AXIS, anklePitch);
      foot.slerp(stairFootQ, blend);
      // Do not let the downhill leg reach past its full extension.
      hip = Math.min(hip, dy - Math.pow(ik.at.z, 2) * 0.66);
    }
    this.motion.hip.y = lerp(this.motion.hip.y, hip - 0.022 + 0.010 * Math.cos(this.phase * 2), blend);
    pose.reach = this.reach;
    return pose;
  }
}
const X_AXIS = new T.Vector3(1, 0, 0);
const stairFootQ = new T.Quaternion();

// Soft, short-range occlusion at each shoe, in addition to the longer, dynamic
// projected shadow. The centre follows the animated ankle including on escalators.
export class FootShadows {
  private matrix = new T.Matrix4();
  private size = new T.Vector3();
  private color = new T.Color();
  private flight: Flight | undefined;
  private x = 0;
  private z = 0;
  private y = 0;
  private surface = new T.InstancedMesh(
    new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new T.ShaderMaterial({
      depthWrite: false,
      transparent: true,
      vertexShader: `varying vec2 vUv;varying float strength;
      void main(){
        vUv=uv*2.-1.;
        strength=instanceColor.r;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
      fragmentShader: `varying vec2 vUv;varying float strength;
      void main(){
        float d=dot(vUv,vUv);
        gl_FragColor=vec4(.003,.002,.001,strength*(1.-smoothstep(.04,1.,d))*(.44+.29*exp(-d*8.)));
      }`,
    }),
    672,
  );
  constructor(scene: T.Scene) {
    this.surface.frustumCulled = false;
    this.surface.instanceMatrix.setUsage(T.DynamicDrawUsage);
    // The street batch starts outside the station. Allocate the colour
    // buffer before Three compiles a shader for an empty first frame.
    this.surface.setColorAt(0, this.color.setScalar(0));
    this.surface.instanceColor!.setUsage(T.DynamicDrawUsage);
    this.surface.visible = false;
    this.surface.count = 0;
    scene.add(this.surface);
  }
  begin() {
    this.surface.count = 0;
    this.surface.visible = false;
  }
  at(x: number, y: number, z: number, f?: Flight) {
    this.x = x;
    this.z = z;
    this.y = y;
    this.flight = f;
    return this.foot;
  }
  private foot = (ankle: T.Matrix4) => {
    const v = ankle.elements;
    const f = this.flight;
    const x = v[12] + v[8] * 0.056,
      z = v[14] + v[10] * 0.056;
    const ground = f ? contactHeight(f, f.distance + (x - this.x) * f.dx + (z - this.z) * f.dz) : this.y;
    const lift = clamp((v[13] - ground - 0.085) / 0.18, 0, 1);
    if (lift >= 1 || this.surface.count >= this.surface.instanceMatrix.count) return;
    const i = this.surface.count++;
    this.matrix.makeRotationY(Math.atan2(v[8], v[10])).scale(this.size.set(0.238 + lift * 0.13, 1, f ? 0.32 : 0.46));
    this.surface.setMatrixAt(i, this.matrix.setPosition(x, ground + 0.008, z));
    this.surface.setColorAt(i, this.color.setScalar(1 - lift));
  };
  end() {
    this.surface.visible = this.surface.count > 0;
    this.surface.instanceMatrix.needsUpdate = true;
    if (this.surface.instanceColor) this.surface.instanceColor.needsUpdate = true;
  }
}
