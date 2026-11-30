import * as THREE from 'three';
import { BODY } from '../people/body';
import { CHARACTERS } from '../people/characters';
import { STANDING, mocapOf, newReach, walkPose, type FigureBatch, type Look, type Pose } from '../people/figures';
import { newMocapPose } from '../people/mocap';
import { ruiguangModel } from './beisiModel';
import { RUIGUANG_DIM } from './buildings';
import type { Clock } from './clock';
import { FLOOD_FOOT_K } from './lampLight';
import type { Terrain } from './terrain';
import type { WorldData } from './types';

// ----- 瑞光塔的午夜传说 (ISSUES B197; the user asked for it ahead of phase 7) -----
//
// The story: in the years before 瑞光塔 was restored, when all round it was waste ground, someone walking the lane past it
// to 吴门桥 at night: all quiet, then a light comes on inside the pagoda; up on the third storey stands a woman in red, her
// hair let down, a basin in her hands, and she tips it over the railing. What falls is not water but blood. She goes back
// in, the light goes out, as if nothing had happened.
//
// Once a game day as the clock passes one in the morning (and at once with ?legend=<s>, from s seconds in; with
// &legendhold it stops there, for pictures), for about forty real seconds whatever the game's minutes: the floodlights
// fade and the tower goes dark; a dim yellow light flickers on in the third storey's doorways; the woman comes out of the
// west door (toward the lane to 吴门桥), walks a few steps along the platform, leans over the railing and tips the basin;
// the blood falls onto the eaves below, runs off them, splashes on the 副阶's roof, the plinth and the ground and leaves a
// red stain; she goes back in, the light goes out, the floodlights come slowly back and the stains fade. No sound
// (phase 7, and the story is a silent one). Nothing of it is drawn the rest of the time: its meshes are out of the scene.

/**
 * The tower's measurements, as scripts/blender/ruiguang_pagoda.py has them (its 尺寸 section; copy them here when it
 * changes, as buildings.ts RUIGUANG_FLOORS): m, about the tower's middle, heights from 0 (the model is laid at 0).
 */
const RG = {
  /** The storey she comes out on: the third counting the ground floor, the second above the 副阶 (script index i = 1). */
  floor: 15.2,
  /** Its body's apothem (A[1]), the platform's railing (A[1] + BAL) and the railing's top above the platform. */
  body: 4.332, rail: 5.132, railTop: 1.05,
  /** The door (opening(): 1.05 wide, 2.3 high, the arch springing 0.55 below its top), its dark face 0.35 in. */
  doorW: 1.05, doorH: 2.3, doorArch: 0.55, doorIn: 0.35,
  /** The second storey's eave, which the third's platform sits on: in at A[0] 4.6 and 13.88 m, out at 6.8 and 12.45 m (lip_z(0)), sagging 0.18 between. */
  eave2: { rIn: 4.6, hIn: 13.88, rOut: 6.8, hOut: 12.45, sag: 0.18, up: 1.1 },
  /** The 副阶's roof: in at the body (A0 4.9, 6.7 m), out at FA 6.9 and FZ 5.4 m, sagging 0.12. */
  fujie: { rIn: 4.9, hIn: 6.7, rOut: 6.9, hOut: 5.4, sag: 0.12, up: 1.3 },
  /** The plinth: top 1.2 m, apothem 7.2. */
  plinth: 1.2, plinthR: 7.2,
};
const T8 = Math.tan(Math.PI / 8);
/**
 * Which face she comes out on (radians from east, counter-clockwise; the faces are at multiples of π/4): the west one.
 * The lane to 吴门桥 (the 园路 from the tower's ring west to (-314,-1198) and on south-west to the bridge's north end at
 * (-392,-1353)) passes 13–60 m west and south-west of the tower; its nearest stretch is due west.
 */
const FACE = Math.PI;
/** How far along the platform she walks from the door (m, + to the south on the west face): off the steps below. */
const SIDE = 1.25;

/** The sequence (real seconds from the start). */
const T = {
  /** The floodlights fade out. */
  dimFrom: 0, dimTo: 4,
  /** The light inside comes on, flickering. */
  litAt: 4.5,
  /** She starts out of the door. */
  outAt: 6.2,
  /** After she is back inside, the light goes out; then the floodlights come back. */
  offAfter: 0.9, floodAfter: 3.5, floodFor: 8,
  /** The stains fade from so long after the light goes out, over so long. */
  fadeAfter: 6, fadeFor: 70,
};

/** Her walk: top speed (m/s), how quickly she gets up to it and slows (m/s²), turning (rad/s, rad/s²). */
const WALK = { v: 0.55, a: 0.9, w: 1.6, dw: 3.5 };
/** The basin (m): rim radius, depth; what it holds (litres) and how much of it a drop is. */
const BASIN = { r: 0.21, d: 0.11, litres: 5, perDrop: 0.012 };
const G = 9.81;
const STEP = 1 / 120;
const MAX_DROPS = 900;
const MAX_STAINS = 72;

/** Its own random stream (the checks replay Math.random seeded), started afresh each night: ?legend=<s> shows the same frame. */
let seed = 1;
const rnd = (): number => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

const smooth = (x: number, a: number, b: number) => THREE.MathUtils.smoothstep(x, a, b);
const clamp = THREE.MathUtils.clamp;

interface Drop {
  r: number; u: number; h: number;
  vr: number; vu: number; vh: number;
  /** 0 falling, 1 running down a roof (`roof`), 2 a splash droplet (falls, leaves no stain), -1 gone. */
  state: number;
  roof: Eave | null;
  size: number;
  age: number;
}
interface Stain { r: number; u: number; h: number; nr: number; nh: number; size: number; grow: number; surface: number }
interface Eave { rIn: number; hIn: number; rOut: number; hOut: number; sag: number; up: number }

/** A roof's height (and its slope, dh/dr) at r, u: two straight runs meeting in a dip, rising toward the corners. */
function roofAt(e: Eave, r: number, u: number): { h: number; slope: number } {
  const mid = (e.rIn + e.rOut) / 2, hMid = (e.hIn + e.hOut) / 2 - e.sag;
  const t = Math.abs(u) / Math.max(1, r * T8);
  const rise = e.up * t ** 2.2 * clamp((r - e.rIn) / (e.rOut - e.rIn), 0, 1);
  if (r <= mid) {
    const s = (hMid - e.hIn) / (mid - e.rIn);
    return { h: e.hIn + (r - e.rIn) * s + rise, slope: s };
  }
  const s = (e.hOut - hMid) / (e.rOut - mid);
  return { h: hMid + (r - mid) * s + rise, slope: s };
}

/** A soft lumpy blot (white, alpha the shape), for the stains and the light spilling out of the doors. */
function blotTexture(lumpy: boolean): THREE.DataTexture {
  const S = 64, data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (x + 0.5) / S - 0.5, dy = (y + 0.5) / S - 0.5;
      const r = Math.hypot(dx, dy) * 2, a = Math.atan2(dy, dx);
      const edge = lumpy ? 0.78 + 0.12 * Math.sin(a * 3 + 1) + 0.08 * Math.sin(a * 7 + 2) : 1;
      const v = lumpy ? clamp((edge - r) / 0.12, 0, 1) : Math.max(0, 1 - r) ** 2;
      const i = (y * S + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(v * 255);
    }
  }
  const t = new THREE.DataTexture(data, S, S);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** A wooden washbasin: its rim at y 0, a flat bottom BASIN.d below, the inside a little darker. */
function basinGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0, -BASIN.d), new THREE.Vector2(BASIN.r * 0.72, -BASIN.d), new THREE.Vector2(BASIN.r, -0.005),
    new THREE.Vector2(BASIN.r + 0.018, 0), new THREE.Vector2(BASIN.r - 0.012, 0.004), new THREE.Vector2(BASIN.r * 0.7 - 0.012, -BASIN.d + 0.012),
    new THREE.Vector2(0, -BASIN.d + 0.012),
  ];
  const g = new THREE.LatheGeometry(pts, 20);
  const n = g.getAttribute('position').count, col = new Float32Array(n * 3);
  const c = new THREE.Color('#5a3a22');
  for (let i = 0; i < n; i++) {
    const inside = i % pts.length >= 4 ? 0.6 : 1;
    col.set([c.r * inside, c.g * inside, c.b * inside], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

export class RuiguangLegend {
  readonly group = new THREE.Group();
  /** Running: real seconds since it started; -1 not running. */
  t = -1;
  private readonly cx: number;
  private readonly cy: number;
  private readonly look: Look;
  private readonly natural: boolean;
  private readonly hold: number | null;
  private lastDay = -1;
  private lastMinutes = 0;
  private acc = 0;
  // Her.
  private readonly pose: Pose = { ...STANDING, hold: false };
  private readonly mocap = newMocapPose();
  private readonly reach = newReach();
  private readonly feet = new THREE.Matrix4();
  private pos = new THREE.Vector2();
  private vel = new THREE.Vector2();
  private yaw = Math.PI;
  private yawRate = 0;
  private phase = 0;
  private gait = 0;
  private waypoints: { r: number; u: number; yaw: number }[] = [];
  private stage = 0;
  private stageAt = 0;
  private visible = false;
  private inAt = -1;
  /** The basin, in her frame (m: left, up, forward) and tipped forward (rad); what's left in it (0..1). */
  private readonly basinAt = new THREE.Vector3(0, 0.95, 0.3);
  private tip = 0;
  private lean = 0;
  private nod = 0;
  private fill = 1;
  private owed = 0;
  private readonly lip = new THREE.Vector3();
  private readonly lipLast = new THREE.Vector3();
  private lipKnown = false;
  // What's drawn.
  private readonly basin: THREE.Mesh;
  private readonly liquid: THREE.Mesh;
  private readonly gown: THREE.Mesh;
  private readonly glow: THREE.Mesh;
  private readonly spill: THREE.Mesh;
  private readonly drops: Drop[] = [];
  private readonly dropMesh: THREE.InstancedMesh;
  private readonly stains: Stain[] = [];
  private readonly stainMesh: THREE.InstancedMesh;
  private readonly stainMat: THREE.MeshBasicMaterial;
  private readonly glowMat: THREE.MeshBasicMaterial;
  private readonly spillMat: THREE.MeshBasicMaterial;
  private readonly m = new THREE.Matrix4();
  private readonly n = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly glowColor = new THREE.Color('#ffb45c');
  private inScene = false;

  constructor(private readonly scene: THREE.Scene, private readonly terrain: Terrain, cx: number, cy: number, params: URLSearchParams) {
    this.cx = cx;
    this.cy = cy;
    this.group.name = 'ruiguang-legend';
    this.look = { type: Math.max(0, CHARACTERS.findIndex((c) => c.id === 'ruiguangLady')), scale: 1, indoor: true };
    this.natural = !params.has('check');
    this.hold = params.has('legend') && params.has('legendhold') ? Math.max(0, Number(params.get('legend')) || 0) : null;

    this.basin = new THREE.Mesh(basinGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#160c06' }));
    this.liquid = new THREE.Mesh(new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#4a0306' }));
    // Her long red gown, from the waist to the ankles (the avatars' own skirts stop at the knee): flared, a little flat.
    const hip = BODY.hipY;
    const gownG = new THREE.CylinderGeometry(0.17, 0.31, hip + 0.06, 14, 3, true).scale(1, 1, 0.82).translate(0, 0.12 - (hip + 0.06) / 2, 0.01);
    this.gown = new THREE.Mesh(gownG, new THREE.MeshLambertMaterial({ color: '#8e161a', emissive: '#2a0607', side: THREE.DoubleSide }));
    // The light inside: each of the third storey's eight doorways lit, and a little of it out across the platform.
    this.glowMat = new THREE.MeshBasicMaterial({ color: '#000000' });
    this.glow = new THREE.Mesh(this.doorways(), this.glowMat);
    this.spillMat = new THREE.MeshBasicMaterial({ color: '#000000', map: blotTexture(false), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.spill = new THREE.Mesh(this.spills(), this.spillMat);
    // The blood: falling drops as short streaks along their way; the stains it leaves, flat on what it landed on.
    const drop = new THREE.OctahedronGeometry(0.5, 0);
    this.dropMesh = new THREE.InstancedMesh(drop, new THREE.MeshBasicMaterial({ color: '#7a0408' }), MAX_DROPS);
    this.dropMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dropMesh.frustumCulled = false;
    this.stainMat = new THREE.MeshBasicMaterial({ color: '#520306', map: blotTexture(true), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.stainMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.stainMat, MAX_STAINS);
    this.stainMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.stainMesh.frustumCulled = false;
    for (const o of [this.basin, this.liquid, this.gown, this.glow, this.spill, this.dropMesh, this.stainMesh]) {
      o.castShadow = o.receiveShadow = false;
      o.matrixAutoUpdate = false;
      this.group.add(o);
    }
    this.glow.frustumCulled = this.spill.frustumCulled = false;
    this.glow.updateMatrix();
    this.spill.updateMatrix();
    // ?legend=<s>: at once, from s seconds in (after the meshes are made: running it on touches them).
    if (params.has('legend')) this.start(Math.max(0, Number(params.get('legend')) || 0));
  }

  /** Where the legend's tower is in the town (the model's building), or null without it (?pagoda=old, the model not loaded). */
  static at(world: WorldData): [number, number] | null {
    if (!ruiguangModel()) return null;
    const b = world.buildings.find((b) => b.pg?.[4] === 2);
    return b?.pg ? [b.pg[0], b.pg[1]] : null;
  }

  /** For checking (window.__game.ruiguangLegend): how far along it is. */
  get state(): { t: number; stage: number; woman: [number, number] | null; drops: number; stains: number; fill: number; dim: number } {
    return { t: this.t, stage: this.stage, woman: this.visible ? [this.pos.x, this.pos.y] : null, drops: this.drops.length, stains: this.stains.length, fill: this.fill, dim: RUIGUANG_DIM.value };
  }

  /** Starts it, `from` seconds in (run through at once, step by step, so a given moment always looks the same). */
  start(from = 0): void {
    seed = 0x2e1f0;
    this.t = 0;
    this.acc = 0;
    this.pos.set(RG.body - RG.doorIn - 0.55, 0);
    this.vel.set(0, 0);
    this.yaw = 0;
    this.yawRate = 0;
    this.phase = 0;
    this.gait = 0;
    this.stage = 0;
    this.stageAt = 0;
    this.inAt = -1;
    this.visible = false;
    this.tip = this.lean = this.nod = 0;
    this.fill = 1;
    this.owed = 0;
    this.lipKnown = false;
    this.drops.length = 0;
    this.stains.length = 0;
    this.basinAt.set(0, 0.95, 0.3);
    const mid = (RG.body + RG.rail) / 2 - 0.02;
    this.waypoints = [
      { r: mid, u: 0, yaw: Math.PI / 2 },
      { r: mid, u: SIDE, yaw: 0 },
      { r: RG.rail - 0.3, u: SIDE, yaw: 0 },
    ];
    while (this.t < from) this.step(STEP);
  }

  /**
   * Each frame, after figures.begin (she goes first, so a full batch never leaves her out): starts it when the clock
   * passes one in the morning, runs it on by the real time `dt`, and draws her.
   */
  frame(dt: number, clock: Clock, figures: FigureBatch): void {
    // One in the morning passed since the last frame (the clock jumped, or was put on by a ride: still once a day).
    if (this.lastDay >= 0 && this.natural && this.t < 0) {
      const days = (clock.day - this.lastDay + 365) % 365;
      const from = this.lastMinutes, to = days * 1440 + clock.minutes;
      if (to > from && to - from < 2 * 1440 && Math.floor((to - 60) / 1440) > Math.floor((from - 60) / 1440)) this.start(0);
    }
    this.lastDay = clock.day;
    this.lastMinutes = clock.minutes;
    if (this.t < 0) return;
    if (!this.inScene) {
      this.scene.add(this.group);
      this.inScene = true;
    }
    if (this.hold === null || this.t < this.hold) {
      this.acc += dt;
      while (this.acc >= STEP) {
        this.acc -= STEP;
        this.step(STEP);
      }
    }
    if (this.t < 0) return;
    this.draw(figures);
  }

  // ---------- the sequence ----------

  private step(dt: number): void {
    const t = (this.t += dt);
    // The floodlights out, then (once she's in and the light's out) back.
    const offAt = this.inAt >= 0 ? this.inAt + T.offAfter : Infinity;
    const back = smooth(t, offAt + T.floodAfter, offAt + T.floodAfter + T.floodFor);
    const dim = (1 - smooth(t, T.dimFrom, T.dimTo)) + back * smooth(t, T.dimFrom, T.dimTo);
    RUIGUANG_DIM.value = dim;
    FLOOD_FOOT_K.value = 0.3 * dim;
    this.walk(dt, t);
    this.pour(dt, t);
    this.lights(t, offAt);
    this.fall(dt);
    this.spread(dt);
    // The stains fade; when they're gone, it's over.
    const fade = 1 - smooth(t, offAt + T.fadeAfter, offAt + T.fadeAfter + T.fadeFor);
    this.stainMat.opacity = 0.92 * fade;
    if (t > offAt + T.fadeAfter + T.fadeFor && t > offAt + T.floodAfter + T.floodFor) this.stop();
  }

  private stop(): void {
    this.t = -1;
    RUIGUANG_DIM.value = 1;
    FLOOD_FOOT_K.value = 0.3;
    this.drops.length = 0;
    this.stains.length = 0;
    if (this.inScene) this.scene.remove(this.group);
    this.inScene = false;
  }

  /** Her walk out, along and back: toward each waypoint in turn, turning to face the way she goes, never at once. */
  private walk(dt: number, t: number): void {
    if (t < T.outAt) return;
    this.visible = this.inAt < 0;
    const wp = this.waypoints[0];
    if (!wp) return;
    const dx = wp.r - this.pos.x, du = wp.u - this.pos.y, d = Math.hypot(dx, du);
    // Facing the way she's going until she's nearly there, then the waypoint's own way.
    const goal = d > 0.12 ? Math.atan2(du, dx) : wp.yaw;
    let err = goal - this.yaw;
    err = Math.atan2(Math.sin(err), Math.cos(err));
    const wantW = clamp(err * 3, -WALK.w, WALK.w);
    this.yawRate += clamp(wantW - this.yawRate, -WALK.dw * dt, WALK.dw * dt);
    this.yaw += this.yawRate * dt;
    // Only forward, and only once nearly facing the way.
    const face = Math.max(0, Math.cos(err)) ** 4;
    const want = Math.min(WALK.v, Math.sqrt(2 * WALK.a * Math.max(0, d - 0.01))) * (d > 0.12 ? face : 1);
    const ux = d > 1e-4 ? dx / d : 0, uu = d > 1e-4 ? du / d : 0;
    const dvx = want * ux - this.vel.x, dvu = want * uu - this.vel.y, dv = Math.hypot(dvx, dvu), lim = WALK.a * dt;
    if (dv > lim) this.vel.add(new THREE.Vector2(dvx, dvu).multiplyScalar(lim / dv));
    else this.vel.set(want * ux, want * uu);
    this.pos.addScaledVector(this.vel, dt);
    const speed = this.vel.length();
    this.phase += speed * dt * (Math.PI * 2 / 0.85) + Math.abs(this.yawRate) * dt * 1.6;
    this.gait += (clamp(speed / WALK.v + Math.abs(this.yawRate) * 0.3, 0, 1) - this.gait) * Math.min(1, dt * 6);
    if (d < 0.015 && speed < 0.03 && Math.abs(err) < 0.03 && Math.abs(this.yawRate) < 0.05) {
      this.vel.set(0, 0);
      this.waypoints.shift();
      if (!this.waypoints.length) {
        this.stage++;
        this.stageAt = t;
      }
    }
    // Back through the doorway: gone behind its dark face (the light inside goes out after).
    if (this.stage >= 3 && this.inAt < 0 && this.pos.x < RG.body - RG.doorIn - 0.4) {
      this.inAt = t;
      this.visible = false;
    }
  }

  /** At the railing: the basin up over it, leaning out, tipped till it's empty, back, and back in through the door. */
  private pour(dt: number, t: number): void {
    const carry = { y: 0.95, z: 0.3 }, over = { y: 1.3, z: 0.52 };
    if (this.stage === 1) {
      const k = t - this.stageAt;
      const up = smooth(k, 0, 1.6), lean = smooth(k, 0.6, 2.0), tip = smooth(k, 2.0, 3.6) * (1 - smooth(k, 6.4, 7.6)), back = smooth(k, 7.6, 9.0);
      const out = up * (1 - back);
      this.basinAt.set(0, carry.y + (over.y - carry.y) * out, carry.z + (over.z - carry.z) * out);
      this.lean = 0.42 * lean * (1 - back);
      this.nod = 0.35 * lean * (1 - back);
      this.tip = 2.15 * tip;
      if (k > 9.4) {
        // Back to the middle of the platform, along to the door and in.
        const mid = (RG.body + RG.rail) / 2 - 0.02;
        this.waypoints = [
          { r: mid, u: SIDE, yaw: -Math.PI / 2 },
          { r: mid, u: 0, yaw: Math.PI },
          { r: RG.body - RG.doorIn - 0.6, u: 0, yaw: Math.PI },
        ];
        this.stage = 2;
        this.stageAt = t;
      }
    }
    if (this.stage === 2 && !this.waypoints.length) this.stage = 3;
    if (this.stage === 2 && this.waypoints.length === 1) this.stage = 3;
    // What's poured: it spills once the basin's tipped past its brim (the less left, the further), as fast as it's tipped beyond.
    this.lipAt(this.lip);
    if (this.lipKnown && this.tip > 0) {
      const brim = Math.atan((BASIN.d * (1 - this.fill)) / BASIN.r + 0.04);
      const rate = this.fill > 0 ? clamp((this.tip - brim) * 4.5, 0, 3) * (0.35 + this.fill) : 0;
      if (rate > 0) {
        const litres = Math.min(this.fill * BASIN.litres, rate * dt);
        this.fill -= litres / BASIN.litres;
        this.owed += litres / BASIN.perDrop;
        const vr = (this.lip.x - this.lipLast.x) / dt, vu = (this.lip.y - this.lipLast.y) / dt, vh = (this.lip.z - this.lipLast.z) / dt;
        // Out over the lip, the way the basin's tipped toward.
        const f = this.forward();
        const pourV = 0.45 + 0.5 * rate;
        while (this.owed >= 1 && this.drops.length < MAX_DROPS) {
          this.owed -= 1;
          const j = () => (rnd() - 0.5) * 0.12;
          this.drops.push({
            r: this.lip.x + j() * 0.3, u: this.lip.y + j(), h: this.lip.z - rnd() * 0.02,
            vr: vr + f.x * pourV * Math.cos(Math.min(this.tip, 1.4) - 0.6) + j(), vu: vu + f.y * pourV * 0.3 + j(), vh: vh - pourV * 0.3 + j(),
            state: 0, roof: null, size: 0.8 + rnd() * 0.6, age: 0,
          });
        }
      }
    }
    this.lipLast.copy(this.lip);
    this.lipKnown = this.visible;
  }

  /** Her facing in the face's frame (r, u). */
  private forward(): THREE.Vector2 {
    return new THREE.Vector2(Math.cos(this.yaw), Math.sin(this.yaw));
  }

  /** Where the basin's front lip is (x r, y u, z height; the face's frame). */
  private lipAt(out: THREE.Vector3): THREE.Vector3 {
    // In her frame (left, up, forward): the lip at the rim's front, the basin tipped forward about the line through her hands.
    const c = Math.cos(this.tip), s = Math.sin(this.tip);
    const ly = this.basinAt.y - s * BASIN.r, lz = this.basinAt.z + c * BASIN.r;
    return this.toFace(out, 0, ly, lz);
  }

  /** A point in her frame (m: left, up, forward) in the face's frame (x r, y u, z height). */
  private toFace(out: THREE.Vector3, x: number, y: number, z: number): THREE.Vector3 {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return out.set(this.pos.x + z * c - x * s, this.pos.y + z * s + x * c, RG.floor + y);
  }

  /** The light inside: on with a sputter, a slow uneven flicker, out once she's gone in. */
  private lights(t: number, offAt: number): void {
    const on = t < T.litAt ? 0 : t < T.litAt + 0.9 ? (Math.sin((t - T.litAt) * 31) > -0.2 ? 0.55 + 0.45 * smooth(t, T.litAt, T.litAt + 0.9) : 0.05) : 1;
    const off = t < offAt ? 1 : t < offAt + 0.5 ? (Math.sin((t - offAt) * 40) > 0.3 ? 0.4 : 0) : 0;
    const flicker = 0.82 + 0.1 * Math.sin(t * 7.3) * Math.sin(t * 2.9 + 1) + 0.08 * Math.sin(t * 17.1 + Math.sin(t * 3.7));
    const k = on * off * flicker;
    this.glowMat.color.copy(this.glowColor).multiplyScalar(0.85 * k);
    this.spillMat.color.copy(this.glowColor).multiplyScalar(0.5 * k);
    this.glow.visible = this.spill.visible = k > 0.001;
  }

  // ---------- the blood ----------

  /** The drops: falling under gravity; onto a roof they splash and run down it to the edge; onto stone or earth they stain. */
  private fall(dt: number): void {
    const eaves: Eave[] = [RG.eave2, RG.fujie];
    for (const p of this.drops) {
      if (p.state < 0) continue;
      p.age += dt;
      if (p.state === 1 && p.roof) {
        // Running down the tiles (gravity along the slope against their drag), off the edge.
        const e = p.roof, { slope } = roofAt(e, p.r, p.u), sin = -slope / Math.hypot(1, slope);
        const sp = Math.hypot(p.vr, p.vh) + (G * sin - 3.2 * Math.hypot(p.vr, p.vh)) * dt;
        const along = Math.max(0.3, sp) / Math.hypot(1, slope);
        p.r += along * dt;
        p.h = roofAt(e, p.r, p.u).h;
        p.vr = along;
        p.vh = along * slope;
        if (p.r >= e.rOut) p.state = 0;
        continue;
      }
      const r0 = p.r, h0 = p.h;
      p.vh -= G * dt;
      // A little air drag on the small ones.
      const drag = p.state === 2 ? 0.6 : 0.15;
      p.vr -= p.vr * drag * dt;
      p.vu -= p.vu * drag * dt;
      p.r += p.vr * dt;
      p.u += p.vu * dt;
      p.h += p.vh * dt;
      for (const e of eaves) {
        if (p.r < e.rIn || p.r > e.rOut) continue;
        const roof = roofAt(e, p.r, p.u).h;
        if (p.h > roof || h0 < roofAt(e, clamp(r0, e.rIn, e.rOut), p.u).h - 0.3) continue;
        // Onto the tiles: some splashes up, a mark on the tiles now and then, the rest runs down.
        const speed = Math.hypot(p.vr, p.vh, p.vu);
        if (p.state === 2) { p.state = -1; break; }
        this.splash(p, speed, roof, Math.min(2, Math.floor(speed / 4)));
        if (rnd() < 0.18) this.stain(p.r, p.u, roof + 0.035, -roofAt(e, p.r, p.u).slope, 1, 0.5);
        p.h = roof;
        p.vr = Math.max(0.2, p.vr * 0.3);
        p.vh = 0;
        p.vu *= 0.3;
        p.state = 1;
        p.roof = e;
        break;
      }
      if (p.state !== 0 && p.state !== 2) continue;
      // The plinth's side (run down it) and its top; the ground beyond.
      if (p.h < RG.plinth && p.r < RG.plinthR) {
        if (r0 >= RG.plinthR) {
          p.r = RG.plinthR + 0.01;
          p.vr = 0;
          continue;
        }
        this.land(p, RG.plinth, 2);
        continue;
      }
      if (p.r >= RG.plinthR - 0.01) {
        const [x, y] = this.toMap(p.r, p.u);
        const ground = this.terrain.heightAt(x, y);
        if (p.h < ground) this.land(p, ground, 3);
      }
      if (p.age > 8) p.state = -1;
    }
    // Let the gone go (in place, keeping order).
    let k = 0;
    for (const p of this.drops) if (p.state >= 0) this.drops[k++] = p;
    this.drops.length = k;
  }

  /** A drop down on something flat: a splash and a stain (a splash droplet only marks it). */
  private land(p: Drop, h: number, surface: number): void {
    const speed = Math.hypot(p.vr, p.vh, p.vu);
    if (p.state === 0) {
      this.splash(p, speed, h, Math.min(3, Math.floor(speed / 3.5)));
      this.stain(p.r, p.u, h + 0.02, 0, surface, 1);
    } else this.stain(p.r, p.u, h + 0.02, 0, surface, 0.15);
    p.state = -1;
  }

  /** Droplets thrown up off a hit, `n` of them, a fraction of its speed, every way but down. */
  private splash(p: Drop, speed: number, h: number, n: number): void {
    for (let i = 0; i < n && this.drops.length < MAX_DROPS; i++) {
      const a = rnd() * Math.PI * 2, out = (0.15 + 0.2 * rnd()) * speed * 0.35;
      this.drops.push({ r: p.r, u: p.u, h: h + 0.02, vr: Math.cos(a) * out + p.vr * 0.2, vu: Math.sin(a) * out, vh: (0.3 + 0.5 * rnd()) * speed * 0.25, state: 2, roof: null, size: 0.4 + 0.3 * rnd(), age: 0 });
    }
  }

  /** Blood left at (r, u, h) on a surface sloping `slope` (dh/dr, the tiles') : onto a stain near enough, or a new one. */
  private stain(r: number, u: number, h: number, slope: number, surface: number, amount: number): void {
    let best: Stain | null = null, bd = 0.22;
    for (const s of this.stains) {
      if (s.surface !== surface) continue;
      const d = Math.hypot(s.r - r, s.u - u, s.h - h);
      if (d < bd + s.grow * 0.5) { best = s; bd = d; }
    }
    // Each drop's worth spreads over so much (m²); a little runs off a stain's middle, so it creeps toward the drop.
    const area = 0.0045 * amount;
    if (best) {
      const a = Math.PI * best.grow * best.grow;
      best.grow = Math.sqrt((a + area) / Math.PI);
      best.r += (r - best.r) * 0.04;
      best.u += (u - best.u) * 0.04;
      return;
    }
    if (this.stains.length >= MAX_STAINS) return;
    const n = Math.hypot(1, slope);
    this.stains.push({ r, u, h, nr: slope / n, nh: 1 / n, size: 0, grow: Math.max(0.035, Math.sqrt(area / Math.PI)), surface });
  }

  /** The stains spread out to their size over a second or so, as a spill does. */
  private spread(dt: number): void {
    for (const s of this.stains) s.size += (s.grow - s.size) * Math.min(1, dt * 2.5);
  }

  // ---------- drawing ----------

  /** The face's frame (r out from the middle, u along it counter-clockwise) to map metres. */
  private toMap(r: number, u: number): [number, number] {
    const c = Math.cos(FACE), s = Math.sin(FACE);
    return [this.cx + r * c - u * s, this.cy + r * s + u * c];
  }

  /** A point in the face's frame to three.js (x east, y up, z south). */
  private toWorld(out: THREE.Vector3, r: number, u: number, h: number): THREE.Vector3 {
    const [x, y] = this.toMap(r, u);
    return out.set(x, h, -y);
  }

  /** The eight doorways' arches, a little in front of their dark faces (opening() in the script). */
  private doorways(): THREE.BufferGeometry {
    const shape = new THREE.Shape();
    const hw = RG.doorW / 2, spring = RG.doorH - RG.doorArch;
    shape.moveTo(-hw, 0);
    shape.lineTo(hw, 0);
    for (let k = 0; k <= 6; k++) {
      const th = (Math.PI / 2) * (k / 6);
      shape.lineTo(hw * Math.cos(th) ** 1.25, spring + RG.doorArch * Math.sin(th));
    }
    for (let k = 5; k >= 0; k--) {
      const th = (Math.PI / 2) * (k / 6);
      shape.lineTo(-hw * Math.cos(th) ** 1.25, spring + RG.doorArch * Math.sin(th));
    }
    return this.aroundTower(new THREE.ShapeGeometry(shape), (g) => g.rotateY(Math.PI / 2).translate(RG.body - RG.doorIn + 0.015, RG.floor, 0));
  }

  /** The light spilling out of each door across the platform floor. */
  private spills(): THREE.BufferGeometry {
    const depth = RG.rail - RG.body;
    return this.aroundTower(new THREE.PlaneGeometry(depth * 2, 2.6).rotateX(-Math.PI / 2), (g) => g.translate(RG.body, RG.floor + 0.015, 0));
  }

  /**
   * One geometry made in the east face's frame (x out, y up, z = −u: three's axes for the face at angle 0), copied round
   * all eight faces and put at the tower.
   */
  private aroundTower(g: THREE.BufferGeometry, place: (g: THREE.BufferGeometry) => THREE.BufferGeometry): THREE.BufferGeometry {
    place(g);
    const parts: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 8; k++) parts.push(g.clone().rotateY((k * Math.PI) / 4).translate(this.cx, 0, -this.cy));
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const p of parts) {
      const base = pos.length / 3;
      pos.push(...(p.getAttribute('position').array as Float32Array));
      uv.push(...(p.getAttribute('uv').array as Float32Array));
      const ix = p.getIndex();
      if (ix) for (let i = 0; i < ix.count; i++) idx.push(base + ix.getX(i));
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    out.setIndex(idx);
    return out;
  }

  private draw(figures: FigureBatch): void {
    // Her, and what she carries and wears.
    this.basin.visible = this.liquid.visible = this.gown.visible = this.visible;
    if (this.visible) {
      const s = this.look.scale * (CHARACTERS[this.look.type]?.scale ?? 1);
      const [x, y] = this.toMap(this.pos.x, this.pos.y);
      // Her feet: facing `yaw` in the face's frame, which is FACE + yaw on the map; three turns +z to it by that + π/2.
      this.feet.makeRotationY(FACE + this.yaw + Math.PI / 2).setPosition(x, RG.floor, -y);
      const pose = this.pose;
      Object.assign(pose, STANDING, { hold: false });
      walkPose(pose, this.phase, this.gait * 0.55);
      pose.gait = this.gait;
      pose.phase = this.phase;
      pose.head = this.nod;
      mocapOf(pose, this.mocap);
      pose.mocap = this.mocap;
      pose.bend = this.lean;
      // Both hands on the basin's rim, either side: on the line it tips about, so tipping it doesn't move them.
      const k = 1 / s;
      for (const [limb, side] of [[this.reach.handL, 1], [this.reach.handR, -1]] as const) {
        limb.at.set(side * (BASIN.r + 0.03) * k, (this.basinAt.y - 0.02) * k, this.basinAt.z * k);
        limb.pole.set(side * 0.9, -0.6, -0.4);
        limb.w = 1;
      }
      this.reach.footL.w = this.reach.footR.w = 0;
      pose.reach = this.reach;
      figures.add(this.feet, this.look, pose);
      // The gown from her hips (mocapOf: no turn of the hips, raised by the walk's bob).
      this.m.copy(this.feet).multiply(this.n.makeScale(s, s, s)).multiply(this.n.makeTranslation(0, BODY.hipY + pose.bob, 0));
      this.gown.matrix.copy(this.m);
      this.gown.matrixWorldNeedsUpdate = true;
      // The basin, tipped forward about the line through her hands; what's in it, level while it's flat enough.
      this.m.copy(this.feet).multiply(this.n.makeTranslation(0, this.basinAt.y, this.basinAt.z)).multiply(this.n.makeRotationX(this.tip));
      this.basin.matrix.copy(this.m);
      this.basin.matrixWorldNeedsUpdate = true;
      const level = -BASIN.d + 0.012 + (BASIN.d - 0.03) * this.fill, rr = BASIN.r * (0.72 + 0.26 * (level + BASIN.d) / BASIN.d);
      this.liquid.visible = this.fill > 0.02 && this.tip < 0.7;
      this.liquid.matrix.copy(this.m).multiply(this.n.makeTranslation(0, level, 0)).multiply(this.n.makeScale(rr, 1, rr));
      this.liquid.matrixWorldNeedsUpdate = true;
    }
    // The drops, each a short streak along the way it's going.
    let n = 0;
    for (const p of this.drops) {
      if (p.state === 1) continue;
      this.toWorld(this.v, p.r, p.u, p.h);
      const [dx0, dy0] = this.toMap(p.r + p.vr, p.u + p.vu), [mx, my] = this.toMap(p.r, p.u);
      this.w.set(dx0 - mx, p.vh, -(dy0 - my));
      const sp = this.w.length();
      if (sp > 1e-4) this.q.setFromUnitVectors(this.up, this.w.divideScalar(sp));
      else this.q.identity();
      const wdt = 0.022 * p.size;
      this.s.set(wdt, wdt + Math.min(0.5, sp * 0.03), wdt);
      this.dropMesh.setMatrixAt(n++, this.m.compose(this.v, this.q, this.s));
    }
    // (Running down the tiles: thin, along the slope.)
    for (const p of this.drops) {
      if (p.state !== 1) continue;
      this.toWorld(this.v, p.r, p.u, p.h + 0.02);
      this.s.set(0.02, 0.02, 0.02);
      this.q.identity();
      this.dropMesh.setMatrixAt(n++, this.m.compose(this.v, this.q, this.s));
    }
    this.dropMesh.count = n;
    this.dropMesh.visible = n > 0;
    this.dropMesh.instanceMatrix.needsUpdate = true;
    // The stains, flat on what they're on.
    let k = 0;
    const c = Math.cos(FACE), sn = Math.sin(FACE);
    for (const st of this.stains) {
      this.toWorld(this.v, st.r, st.u, st.h);
      // The surface's normal: up, leaning out along the face for the tiles.
      this.w.set(st.nr * c, st.nh, -st.nr * sn).normalize();
      this.q.setFromUnitVectors(this.up, this.w);
      const d = st.size * 2.1;
      this.s.set(d, 1, d * 0.85);
      this.stainMesh.setMatrixAt(k++, this.m.compose(this.v, this.q, this.s));
    }
    this.stainMesh.count = k;
    this.stainMesh.visible = k > 0 && this.stainMat.opacity > 0.005;
    this.stainMesh.instanceMatrix.needsUpdate = true;
  }
}
