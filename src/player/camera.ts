import * as THREE from 'three';
import type { WallCollider } from '../world/collision';
import { L } from '../lang';

const MIN_PITCH = -0.3;
const MAX_PITCH = 1.35;
/** Radians per pixel of mouse movement, at a sensitivity of 1. */
const LOOK = 0.0028;
/** The sensitivities the player can step through ([ and ]), and the default. */
const SENSITIVITY = { min: 0.35, max: 3, step: 1.15 };
/** On foot: seconds without mouse input before the camera starts drifting round behind someone on the move. */
const FOOT_FOLLOW_DELAY = 1.3;
/** On foot, standing: seconds without mouse input before the camera swings slowly round behind them. */
const FOOT_IDLE_DELAY = 4;
/** Driving: seconds without mouse input before a look round eases back to straight behind (on the move, and stopped). */
const DRIVE_RECENTRE_DELAY = 2;
const DRIVE_IDLE_DELAY = 3.5;
/** Driving: the camera's own tilt down onto the road, before the player looks up or down. */
const DRIVE_PITCH = 0.2;
/** On foot the camera sits this far right of the walker (m), so they stand a little left of the middle. */
const SHOULDER = 0.25;
/** The closer, lower follow of GTA and Taipei Rush, behind ?cam=near until the user picks (ISSUES B95): the walker a third of the frame tall, the horizon near the middle. */
export const NEAR_FOLLOW = { pitch: 0.17, walkPitch: 0.14, distance: 4.8, fov: 54, shoulderWidth: 0.4, targetHeight: 1.45 };
/** A change of velocity this big in one frame (m/s) is a crash, not braking: it shakes the camera. */
const JOLT = 2;
/** The views V steps through: how far out, as a share of the base distance (on foot, and in or on a vehicle; the last there is the bonnet). */
const FOOT_VIEWS = [{ name: ['近', 'Near'], scale: 0.62 }, { name: ['中', 'Mid'], scale: 1 }, { name: ['远', 'Far'], scale: 1.55 }];
const DRIVE_VIEWS = [{ name: ['近', 'Near'], scale: 0.72 }, { name: ['中', 'Mid'], scale: 1 }, { name: ['远', 'Far'], scale: 1.45 }, { name: ['车头', 'Bonnet'], scale: 1 }];
/** A view's name in the chosen language (lang.ts). */
const viewName = (v: { name: string[] }) => L(v.name[0], v.name[1]);
const HOOD = 3;
/** Keep the camera this far (m) from a wall or a ceiling it is pulled in by, and never nearer the pivot than MIN_DISTANCE. */
const WALL_GAP = 0.4;
const MIN_DISTANCE = 1.2;
/**
 * When something blocks the view (ISSUES P46): the tilts tried, from the one asked for (lower under a deck or
 * through a gateway, higher between a lane's walls).
 */
const TILTS = [-0.18, -0.36, -0.55, 0.2, 0.42];
/** Hemmed in (less than this share of the distance clear), the camera swings round behind someone on the move sooner and faster, to look along the lane. */
const CRAMPED = 0.6;
/** A turn or tilt is taken only when it buys this much more of the distance (a share), so the camera doesn't hunt. */
const BETTER = 0.12;
const STORE = 'suzhou-gta.camera';

/** How far an exponential follow at `rate` (1/s) closes in `dt` seconds, whatever the frame rate. */
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Something spanning overhead the camera keeps out of (world/overhead.ts): bridges, gateways, viaducts. */
export interface OverheadSolids {
  near(x: number, y: number, r: number): boolean;
  solid(x: number, y: number, h: number): boolean;
}

/** Indoors the floor can be on a flight of steps and the walls are in the room's local frame. */
export interface RoomOrbit {
  range: number;
  floor: (x: number, z: number) => number;
  ceiling: (x: number, z: number, floor: number) => number;
}

interface EntranceOrbit {
  amount: number;
  range: number;
  pitch: number;
  cap?: (x: number, z: number) => number;
}

/**
 * Orbiting third-person camera, eased like a camera operator's rather than bolted to the player:
 * the point it orbits trails the walker or vehicle a little (sideways quicker than up and down), it
 * bobs a little with the walker's hips, widens and pulls back with speed, looks ahead of a moving
 * vehicle, drifts round behind when the mouse is left alone, and shakes in a crash. Walls and what
 * spans overhead don't come between it and the player: it dips under a bridge, rises and turns along a
 * lane (ISSUES P46). V steps through near, middle and far (and the bonnet, driving); C looks back.
 * Click to lock the pointer; wheel to zoom.
 */
export class ThirdPersonCamera {
  /**
   * How much of a ray (map x, y, height; from, to) is clear of the vehicles about (0..1), those it starts inside not
   * counting (main.ts; ISSUES P49): the camera keeps out of a bus or car beside the player as it does out of walls.
   */
  vehicles: ((x0: number, y0: number, h0: number, x1: number, y1: number, h1: number) => number) | null = null;
  pitch = 0.28;
  /** The tilt the camera eases back to while walking or standing a while. */
  walkPitch = 0.24;
  distance = 6;
  /** Pull in when walls block the view; off for free aerial shots while debugging. */
  collide = true;
  /** Height above the feet/vehicle base the camera orbits around. */
  targetHeight = 1.6;
  /** Ceiling height over a map point when it is indoors (a shop), else null: the camera stays under it. */
  roof: ((x: number, y: number) => number | null) | null = null;
  /** Match the lens while a walker passes between the street and a stairwell. */
  foyer: ((x: number, north: number, h: number, yaw: number) => EntranceOrbit | undefined) | null = null;
  /** Ground height at a map point near height `ref`: the camera never dips into it. */
  ground: ((x: number, y: number, ref: number) => number) | null = null;
  /** Bridges, gateways and viaducts overhead: the camera keeps under and out of them. */
  overhead: OverheadSolids | null = null;
  /** Driving: where the bonnet view sits, ahead of the vehicle's middle and up from its base (m); null when not at the wheel. */
  hood: { fwd: number; up: number } | null = null;
  /** Tilting round what blocks the view and swinging behind in a lane (ISSUES P46); off to compare with the camera before. */
  assist = true;
  /** Held (C): looking back past the player. */
  lookBack = false;
  /** Base field of view (degrees). */
  fov = 60;
  /** Mouse sensitivity, a multiple of LOOK. */
  sensitivity = 1;
  /** Mouse up looks up rather than down (the pause menu's settings, ISSUES P48). */
  invertY = false;

  private mode: 'foot' | 'vehicle' = 'foot';
  /** The mode asked for this frame (onFoot or follow), applied in update. */
  private wanted: 'foot' | 'vehicle' = 'foot';
  /** The view picked with V, on foot and driving. */
  private footView = 1;
  private driveView = 1;
  /** On foot: where the camera looks from. Driving: the chase angle behind the vehicle and the player's look round from it. */
  private footYaw = 0;
  private chase = 0;
  private userYaw = 0;
  private userPitch = 0;
  /** The walker's or vehicle's heading and speed (m/s) this frame, and on foot the hips' bob (m) and a sprint (0..1). */
  private heading = 0;
  private speed = 0;
  private bob = 0;
  private sprint = 0;
  /** Seconds since the mouse last moved the view. */
  private sinceLook = 10;
  /** The point orbited, eased after the target; its velocity (m/s), smoothed; the target last frame. */
  private readonly pivot = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();
  private readonly lastFeet = new THREE.Vector3();
  private readonly lastRaw = new THREE.Vector3();
  private snap = true;
  /** Distance after walls pulled it in, the sideways offset after walls nearby, and the eased field of view. */
  private current = 6;
  /** How far right of the walker the camera sits (m) when nothing is beside it. */
  shoulderWidth = SHOULDER;
  private shoulder = SHOULDER;
  private shownFov = 60;
  /** The tilt taken to see round something in the way, and how far the pivot is lowered under a low roof (eased). */
  private tilt = 0;
  private tiltWanted = 0;
  private dip = 0;
  /** How much of the distance was clear last frame (0..1). */
  private cramped = 1;
  /** The bonnet view's eased heading and climb. */
  private hoodYaw = 0;
  /** How far the vehicle is leaned over (rad, about its nose; a two-wheeler in a bend): the hood view leans with it (ISSUES P46). */
  private roll = 0;
  private hoodClimb = 0;
  private wasBack = false;
  /** Shake left from a crash (0..1; the shake goes with its square) and the time, for the wobble. */
  private trauma = 0;
  private time = 0;
  private readonly raw = new THREE.Vector3();
  private readonly look = new THREE.Vector3();

  constructor(readonly camera: THREE.PerspectiveCamera, dom: HTMLElement, private readonly walls: WallCollider) {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}');
      if (typeof saved.sensitivity === 'number') this.sensitivity = THREE.MathUtils.clamp(saved.sensitivity, SENSITIVITY.min, SENSITIVITY.max);
      if (FOOT_VIEWS[saved.foot]) this.footView = saved.foot;
      if (DRIVE_VIEWS[saved.drive]) this.driveView = saved.drive;
      this.invertY = saved.invertY === true;
    } catch { /* no storage: the defaults */ }
    dom.addEventListener('click', () => {
      if (document.pointerLockElement !== dom) dom.requestPointerLock?.();
    });
    let dragging = false;
    dom.addEventListener('mousedown', () => (dragging = true));
    window.addEventListener('mouseup', () => (dragging = false));
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === dom || dragging) this.rotate(e.movementX, e.movementY);
    });
    dom.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.distance = THREE.MathUtils.clamp(this.distance * (1 + e.deltaY * 0.001), 2.5, 40);
      },
      { passive: false },
    );
  }

  private save(): void {
    try {
      localStorage.setItem(STORE, JSON.stringify({ sensitivity: this.sensitivity, foot: this.footView, drive: this.driveView, invertY: this.invertY }));
    } catch { /* not kept */ }
  }

  /** Which way the camera looks from (radians; the walker's heading plus π is straight behind them). */
  get yaw(): number {
    return this.mode === 'vehicle' ? wrap(this.chase + this.userYaw) : this.footYaw;
  }

  set yaw(v: number) {
    this.footYaw = this.chase = v;
    this.userYaw = 0;
  }

  /** In the bonnet view (driving, V). */
  get inHood(): boolean {
    return this.mode === 'vehicle' && this.driveView === HOOD && this.hood !== null && !this.lookBack;
  }

  /** The next view (V): near, middle, far (and the bonnet at the wheel); returns its name. */
  cycleView(): string {
    const driving = this.wanted === 'vehicle';
    if (driving) {
      const n = this.hood ? DRIVE_VIEWS.length : HOOD;
      this.driveView = (this.driveView + 1) % n;
    } else this.footView = (this.footView + 1) % FOOT_VIEWS.length;
    this.save();
    return viewName(driving ? DRIVE_VIEWS[this.driveView] : FOOT_VIEWS[this.footView]);
  }

  /** Steps the mouse sensitivity up or down ([ and ]); returns it as a percentage. */
  nudgeSensitivity(up: boolean): number {
    const s = this.sensitivity * (up ? SENSITIVITY.step : 1 / SENSITIVITY.step);
    this.sensitivity = THREE.MathUtils.clamp(Math.abs(s - 1) < 0.04 ? 1 : s, SENSITIVITY.min, SENSITIVITY.max);
    this.save();
    return Math.round(this.sensitivity * 100);
  }

  /** The views to choose from on foot and driving (the pause menu's settings), and which is chosen. */
  get views(): { foot: string[]; drive: string[]; footView: number; driveView: number } {
    return { foot: FOOT_VIEWS.map(viewName), drive: DRIVE_VIEWS.map(viewName), footView: this.footView, driveView: this.driveView };
  }

  /** The pause menu's settings (ISSUES P48): sensitivity as a percentage, up and down the other way round, the views; kept on this machine. */
  configure(o: { sensitivity?: number; invertY?: boolean; footView?: number; driveView?: number }): void {
    if (o.sensitivity !== undefined) this.sensitivity = THREE.MathUtils.clamp(o.sensitivity / 100, SENSITIVITY.min, SENSITIVITY.max);
    if (o.invertY !== undefined) this.invertY = o.invertY;
    if (o.footView !== undefined && FOOT_VIEWS[o.footView]) this.footView = o.footView;
    if (o.driveView !== undefined && DRIVE_VIEWS[o.driveView]) this.driveView = o.driveView;
    this.save();
  }

  /** The sensitivity range, as percentages. */
  static readonly SENSITIVITY_RANGE = { min: Math.round(SENSITIVITY.min * 100), max: Math.round(SENSITIVITY.max * 100) };

  rotate(dx: number, dy: number): void {
    if (!dx && !dy) return;
    if (this.invertY) dy = -dy;
    this.sinceLook = 0;
    const k = LOOK * this.sensitivity;
    if (this.mode === 'vehicle') {
      this.userYaw = wrap(this.userYaw - dx * k);
      this.userPitch = THREE.MathUtils.clamp(this.userPitch + dy * k, MIN_PITCH - DRIVE_PITCH, 0.9);
    } else {
      this.footYaw -= dx * k;
      this.pitch = THREE.MathUtils.clamp(this.pitch + dy * k, MIN_PITCH, MAX_PITCH);
    }
  }

  /** A jolt (0..1, adding up): a crash, a hard landing. */
  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + Math.max(0, amount));
  }

  /** Puts the camera straight where it should be next frame, without easing (after a teleport). */
  cut(): void {
    this.snap = true;
  }

  /** Use the selected on-foot zoom in rooms, subject to their shorter sight lines. */
  get indoorRange(): number {
    return THREE.MathUtils.clamp(this.distance * FOOT_VIEWS[this.footView].scale * 0.57, 1.5, 5.3);
  }

  /** Move the orbit and its smoothing history through a doorway together with the walker. */
  rebase(from: THREE.Vector3, to: THREE.Vector3, turn: number): void {
    const rotate = new THREE.Matrix4().makeRotationY(turn);
    for (const p of [this.pivot, this.lastFeet]) p.sub(from).applyMatrix4(rotate).add(to);
    for (const v of [this.velocity, this.lastRaw]) v.applyMatrix4(rotate);
    this.yaw += turn;
  }

  /** On foot this frame: the walker's heading and speed (m/s), how far their hips are up from standing (m), and how far into a sprint (0..1). */
  onFoot(heading: number, speed: number, bob = 0, sprint = 0): void {
    this.wanted = 'foot';
    this.heading = heading;
    this.speed = speed;
    this.bob = bob;
    this.sprint = sprint;
  }

  /** In or on a vehicle this frame (or riding a bus): the camera chases round behind it. */
  follow(_dt: number, heading: number, speed: number, roll = 0): void {
    this.wanted = 'vehicle';
    this.heading = heading;
    this.speed = speed;
    this.roll = roll;
    this.bob = 0;
    this.sprint = 0;
  }

  /**
   * How much of the way from (sx, sy, sz) out to `distance` along (yaw, pitch) is clear (0..1): of
   * walls, and of what spans overhead (marched every half metre, only where something is near).
   */
  private clearance(sx: number, sy: number, sz: number, yaw: number, pitch: number, distance: number, overhead: boolean): number {
    if (!this.collide) return 1;
    const cp = Math.cos(pitch), ox = Math.sin(yaw) * cp, oy = Math.sin(pitch), oz = Math.cos(yaw) * cp;
    let clear = this.walls.raycast(sx, -sz, sy, sx + ox * distance, -(sz + oz * distance), sy + oy * distance);
    // Nor into a bus or a car standing by (getting on a bus at its door, ISSUES P49).
    if (this.vehicles) clear = Math.min(clear, this.vehicles(sx, -sz, sy, sx + ox * distance, -(sz + oz * distance), sy + oy * distance));
    if (overhead && this.overhead) {
      const n = Math.min(30, Math.ceil(distance / 0.5));
      for (let k = 1; k <= n && k / n < clear; k++) {
        const t = (k / n) * distance;
        if (this.overhead.solid(sx + ox * t, -(sz + oz * t), sy + oy * t)) {
          clear = (k - 1) / n;
          break;
        }
      }
    }
    return clear;
  }

  update(dt: number, feet: THREE.Vector3, room?: RoomOrbit): void {
    this.time += dt;
    this.sinceLook += dt;
    if (this.wanted !== this.mode) {
      // Getting in carries on from where the camera is looking and swings round behind; getting out keeps the view.
      const yaw = this.yaw;
      if (this.wanted === 'vehicle') {
        this.chase = yaw;
        this.userYaw = 0;
        this.userPitch = 0;
      } else {
        this.footYaw = yaw;
        this.pitch = THREE.MathUtils.clamp(DRIVE_PITCH + this.userPitch, MIN_PITCH, MAX_PITCH);
      }
      this.mode = this.wanted;
      // The jump from the walker to the vehicle's middle is no crash.
      this.lastFeet.copy(feet);
      this.lastRaw.set(0, 0, 0);
    }
    const driving = this.mode === 'vehicle';
    // Looking back, or out of it: straight there, no swinging round.
    const cutBack = this.lookBack !== this.wasBack;
    this.wasBack = this.lookBack;

    // How fast the target is going (from where it was), and whether it jumped (a teleport): then no easing.
    if (this.snap || feet.distanceToSquared(this.lastFeet) > 400) {
      this.snap = true;
      this.velocity.set(0, 0, 0);
      this.lastRaw.set(0, 0, 0);
    } else if (dt > 0) {
      this.raw.subVectors(feet, this.lastFeet).divideScalar(dt);
      // A crash: the velocity changes more in a frame than any brakes could.
      if (driving) {
        const jolt = this.raw.distanceTo(this.lastRaw);
        if (jolt > JOLT) this.shake(Math.min(0.7, (jolt - JOLT) * 0.06));
      }
      this.lastRaw.copy(this.raw);
      this.velocity.lerp(this.raw, ease(8, dt));
    }
    this.lastFeet.copy(feet);
    const flat = Math.hypot(this.velocity.x, this.velocity.z);

    let yaw: number, pitch: number, distance: number, fov: number;
    if (driving) {
      // Chase round behind the nose, a little towards where it is actually going if it slides.
      let want = this.heading + Math.PI;
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      if (flat > 3 && this.velocity.x * fx + this.velocity.z * fz > 1) {
        const going = Math.atan2(this.velocity.x, this.velocity.z) + Math.PI;
        want += THREE.MathUtils.clamp(wrap(going - want), -0.9, 0.9) * 0.55;
      }
      this.chase = this.snap ? want : this.chase + wrap(want - this.chase) * ease(2.6 + Math.min(flat, 30) * 0.07, dt);
      // A look round eases back once the mouse is left alone: soon on the move, a while later stopped.
      const moving = Math.abs(this.speed) > 1;
      if (this.sinceLook > (moving ? DRIVE_RECENTRE_DELAY : DRIVE_IDLE_DELAY)) {
        const k = 1 - ease(moving ? 2.2 : 0.9, dt);
        this.userYaw *= k;
        this.userPitch *= k;
      }
      yaw = this.chase + this.userYaw + (this.lookBack ? Math.PI : 0);
      pitch = THREE.MathUtils.clamp(DRIVE_PITCH + this.userPitch - Math.min(0.06, flat * 0.0025), MIN_PITCH, MAX_PITCH);
      distance = this.distance * DRIVE_VIEWS[this.driveView === HOOD ? 1 : this.driveView].scale + Math.min(1.2, flat * 0.03);
      fov = this.fov + Math.min(9, flat * 0.26);
    } else {
      if (!this.lookBack && this.sinceLook > (this.cramped < CRAMPED ? 0.6 : FOOT_FOLLOW_DELAY)) {
        const off = wrap(this.heading + Math.PI - this.footYaw), c = Math.cos(off);
        if (this.speed > 1.2 && this.assist && this.cramped < CRAMPED) {
          // Hemmed in by a lane's walls: round behind them briskly, so it looks along the lane (from anywhere but in front).
          if (c > -0.3) this.footYaw += off * ease(2.4, dt);
          this.pitch += (this.walkPitch - this.pitch) * ease(0.7, dt);
        } else if (this.speed > 1.2) {
          // Walking off with the mouse left alone, the camera drifts round behind (only when roughly behind already).
          if (c > 0.5) this.footYaw += off * ease(1.1 * (c - 0.5) * 2 * Math.min(1, this.speed / 5), dt);
          this.pitch += (this.walkPitch - this.pitch) * ease(0.7, dt);
        } else if (this.speed < 0.3 && this.sinceLook > FOOT_IDLE_DELAY) {
          // Standing a while: slowly round behind them, from wherever it is, and level again.
          this.footYaw += off * ease(0.35, dt);
          this.pitch += (this.walkPitch - this.pitch) * ease(0.35, dt);
        }
      }
      // Looking back: from in front of them, past them, the way they came.
      yaw = this.footYaw + (this.lookBack ? Math.PI : 0);
      pitch = this.pitch;
      distance = this.distance * FOOT_VIEWS[this.footView].scale;
      fov = this.fov + 6 * this.sprint;
    }

    // The pivot trails the target: sideways briskly (quicker the faster a vehicle goes), up and down more gently.
    const foyer = driving || room ? undefined : this.foyer?.(feet.x, -feet.z, feet.y, yaw);
    const amount = room ? 1 : foyer?.amount ?? 0;
    const orbit = room ?? foyer;
    if (orbit) {
      const reach = Math.min(orbit.range, this.indoorRange);
      // The street clearance test below subtracts WALL_GAP. The room's
      // own clearance has already been measured up to the usable limit.
      distance = room ? reach : THREE.MathUtils.lerp(distance, reach + WALL_GAP, amount);
      fov = THREE.MathUtils.lerp(fov, 64 + Math.max(0, 2.3 - reach) * 13, amount);
      if (foyer) pitch = THREE.MathUtils.lerp(pitch, foyer.pitch, amount);
    }
    const tx = feet.x, ty = feet.y + THREE.MathUtils.lerp(this.targetHeight + this.bob * 0.55, 1.57, amount), tz = feet.z;
    if (this.snap) {
      this.pivot.set(tx, ty, tz);
      this.current = distance;
      this.shownFov = fov;
    } else {
      const across = ease(driving ? 22 + Math.min(flat, 70) * 0.9 : 15 + 26 * amount, dt);
      const up = ease(driving ? 12 : 8 + 17 * amount, dt);
      this.pivot.x += (tx - this.pivot.x) * across;
      this.pivot.z += (tz - this.pivot.z) * across;
      this.pivot.y += (ty - this.pivot.y) * up;
      this.shownFov += (fov - this.shownFov) * ease(3 + 12 * amount, dt);
    }

    if (room) {
      // Keep the same spring, FOV, mouse and shoulder as on the street. The
      // vertical offset follows the slope under the lens, including landings.
      this.current += (distance - this.current) * (this.snap || cutBack ? 1 : ease(5, dt));
      this.current = Math.min(this.current, room.range);
      this.shoulder *= 1 - ease(8, dt);
      this.tilt *= 1 - ease(3.5, dt);
      this.tiltWanted = this.dip = 0;
      this.cramped = 1;
      const close = 1 - THREE.MathUtils.smoothstep(this.current, 0.15, 1.4);
      const angle = THREE.MathUtils.clamp(pitch + this.tilt, MIN_PITCH, 0.85);
      const back = this.current * Math.cos(angle);
      const x = this.pivot.x + Math.sin(yaw) * back + Math.cos(yaw) * this.shoulder;
      const z = this.pivot.z + Math.cos(yaw) * back - Math.sin(yaw) * this.shoulder;
      const floor = room.floor(x, z);
      const rise = this.current * Math.sin(angle) + close * 0.64;
      const y = Math.min(room.ceiling(x, z, floor), Math.max(floor + 0.34, floor + 1.57 + rise));
      this.camera.position.set(x, y, z);
      this.camera.rotation.set(-angle - close * 0.39 - Math.atan2(y - this.pivot.y - rise, back + 0.95), yaw, 0, 'YXZ');
      this.finish(dt);
      return;
    }

    if (this.inHood && this.hood) {
      this.placeHood(dt, feet);
      this.finish(dt);
      return;
    }

    // Over the shoulder on foot, closer in when a wall is beside it.
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    let side = driving ? 0 : this.shoulderWidth * (1 - amount);
    if (side > 0 && this.collide) {
      const hit = this.walls.raycast(this.pivot.x, -this.pivot.z, this.pivot.y, this.pivot.x + rx * (side + 0.3), -(this.pivot.z + rz * (side + 0.3)), this.pivot.y);
      side = Math.max(0, Math.min(side, hit * (side + 0.3) - 0.3));
    }
    this.shoulder += (side - this.shoulder) * (this.snap ? 1 : ease(8, dt));
    const sx = this.pivot.x + rx * this.shoulder, sz = this.pivot.z + rz * this.shoulder;

    // Under a low roof (a gateway, a bridge over the water), the pivot comes down below it, not lower than the shoulders.
    const nearOverhead = this.collide && !!this.overhead?.near(sx, -sz, distance + 2);
    let dipWanted = 0;
    if (nearOverhead && this.overhead) {
      for (let d = 0; d <= 1.2 && this.overhead.solid(sx, -sz, this.pivot.y - d + 0.25); d += 0.2) dipWanted = d + 0.2;
      dipWanted = Math.min(dipWanted, Math.max(0, this.targetHeight - 1));
    }
    this.dip += (dipWanted - this.dip) * (this.snap || dipWanted > this.dip ? 1 : ease(3, dt));
    const sy = this.pivot.y - this.dip;

    // Something in the way: tilt lower (under a deck, through a gateway) or higher (between a lane's walls),
    // whichever buys back the most distance.
    const base = this.clearance(sx, sy, sz, yaw, pitch + this.tiltWanted, distance, nearOverhead);
    if (!this.assist) this.tiltWanted = 0;
    else if (base < 0.9) {
      let best = this.tiltWanted, bestClear = base + BETTER;
      const flatClear = this.tiltWanted ? this.clearance(sx, sy, sz, yaw, pitch, distance, nearOverhead) : base;
      if (flatClear >= bestClear - BETTER * 0.5) { best = 0; bestClear = flatClear + BETTER; }
      for (const t of TILTS) {
        const p = THREE.MathUtils.clamp(pitch + t, MIN_PITCH, MAX_PITCH);
        if (Math.abs(p - pitch - this.tiltWanted) < 0.02) continue;
        const c = this.clearance(sx, sy, sz, yaw, p, distance, nearOverhead) - Math.abs(t) * 0.15;
        if (c > bestClear) { best = p - pitch; bestClear = c; }
      }
      this.tiltWanted = best;
    } else if (this.tiltWanted && this.clearance(sx, sy, sz, yaw, pitch, distance, nearOverhead) >= 0.9) this.tiltWanted = 0;
    this.tilt += (this.tiltWanted - this.tilt) * (this.snap || cutBack ? 1 : ease(3.5, dt));
    pitch = THREE.MathUtils.clamp(pitch + this.tilt, MIN_PITCH, MAX_PITCH);

    const cp = Math.cos(pitch);
    const ox = Math.sin(yaw) * cp, oy = Math.sin(pitch), oz = Math.cos(yaw) * cp;
    // Pull in when a wall, or something overhead, sits between the pivot and the camera.
    const hit = this.clearance(sx, sy, sz, yaw, pitch, distance, nearOverhead);
    this.cramped = hit;
    // Indoors, no further than the ray can go before it meets the ceiling.
    const ceiling = this.roof?.(sx, -sz) ?? null;
    const under = ceiling !== null && oy > 0.01 ? (ceiling - 0.2 - sy) / oy : Infinity;
    const allowed = Math.max(MIN_DISTANCE, Math.min(hit * distance - WALL_GAP, under));
    const wanted = Math.min(distance, allowed);
    // Snap in quickly, ease back out slowly.
    if (this.snap || cutBack) this.current = wanted;
    else this.current += (wanted - this.current) * ease(wanted < this.current ? 20 : 3, dt);
    this.current = Math.min(this.current, allowed);

    const cx = sx + ox * this.current, cz = sz + oz * this.current;
    // Never into the ground: what is under the camera near the pivot's height (down in the 乐桥 cutting its
    // floor, 5 m below the street, not the street: ISSUES P46).
    let cy = sy + oy * this.current;
    const floor = this.ground?.(cx, -cz, sy) ?? null;
    cy = floor !== null ? Math.max(cy, floor + 0.3) : Math.max(cy, 0.4);
    const over = this.roof?.(cx, -cz) ?? null;
    if (over !== null) cy = Math.min(cy, over - 0.15);
    // Under a vault or a deck, far enough below it that the near plane doesn't cut into it (not into the ground, though).
    if (nearOverhead && this.overhead) {
      const low = floor !== null ? floor + 0.3 : -Infinity;
      // (Tested over the camera and 0.4 m on towards the player, where the near plane is.)
      const nx = cx - ox * 0.4, nz = cz - oz * 0.4;
      for (let k = 0; k < 20 && cy > low && (this.overhead.solid(cx, -cz, cy + 0.35) || this.overhead.solid(nx, -nz, cy + 0.35)); k++) cy = Math.max(low, cy - 0.1);
    }
    // On an open flight the follow camera can still be looking up from
    // between the rails when the walker's feet have reached the street.
    const lower = Math.max(0, cy - (foyer?.cap?.(cx, cz) ?? Infinity));
    this.camera.position.set(cx, cy - lower, cz);

    // Driving, the camera looks a little ahead of the vehicle, more the faster it goes (not looking back).
    if (driving && !this.lookBack) {
      const ahead = Math.min(3.5, Math.max(0, this.speed) * 0.12);
      this.look.set(sx + Math.sin(this.heading) * ahead, sy + 0.2, sz + Math.cos(this.heading) * ahead);
    } else this.look.set(sx, sy, sz);
    this.camera.lookAt(this.look);
    if (lower > 0) this.camera.rotation.set(-pitch + Math.atan2(lower, this.current * cp + 0.95), yaw, 0, 'YXZ');
    this.hoodYaw = this.heading;
    this.finish(dt);
  }

  /** The bonnet view: ahead of the seat, looking down the road (tilting with its climb), the mouse looking round. */
  private placeHood(dt: number, feet: THREE.Vector3): void {
    const { fwd, up } = this.hood!;
    this.hoodYaw = this.snap ? this.heading : this.hoodYaw + wrap(this.heading - this.hoodYaw) * ease(14, dt);
    const fx = Math.sin(this.hoodYaw), fz = Math.cos(this.hoodYaw);
    // (Leaned over with a two-wheeler, the rider's head swung out over the inside of the bend, P46.)
    const side = -Math.sin(this.roll) * up, rx = Math.cos(this.hoodYaw), rz = -Math.sin(this.hoodYaw);
    const x = feet.x + fx * fwd + rx * side, z = feet.z + fz * fwd + rz * side, y = feet.y + up * Math.cos(this.roll);
    // How steeply the road climbs ahead (a bridge's hump), from the ground a few metres either side.
    if (this.ground) {
      const a = this.ground(x + fx * 3, -(z + fz * 3), feet.y), b = this.ground(x - fx * 3, -(z - fz * 3), feet.y);
      const climb = Math.atan2(a - b, 6);
      this.hoodClimb += (climb - this.hoodClimb) * (this.snap ? 1 : ease(6, dt));
    }
    this.camera.position.set(x, y, z);
    const yaw = this.hoodYaw + this.userYaw, pitch = this.hoodClimb - 0.05 - this.userPitch * 0.8, cp = Math.cos(pitch);
    this.look.set(x + Math.sin(yaw) * cp * 10, y + Math.sin(pitch) * 10, z + Math.cos(yaw) * cp * 10);
    this.camera.lookAt(this.look);
    // The horizon tilted as the rider sees it, a little less than the bike (the head keeps itself a little upright).
    if (this.roll) this.camera.rotateZ(-this.roll * 0.8);
  }

  /** The shake and field of view, after the camera is placed. */
  private finish(dt: number): void {
    // Shake: a wobble that dies away, the size of the jolt left squared.
    this.trauma = Math.max(0, this.trauma - dt * 1.4);
    if (this.trauma > 0) {
      const s = this.trauma * this.trauma, t = this.time;
      this.camera.rotateY(s * 0.045 * (Math.sin(t * 31) * 0.6 + Math.sin(t * 47 + 1.3) * 0.4));
      this.camera.rotateX(s * 0.035 * (Math.sin(t * 37 + 2.1) * 0.6 + Math.sin(t * 53 + 0.4) * 0.4));
      this.camera.rotateZ(s * 0.03 * Math.sin(t * 29 + 4.2));
    }
    if (Math.abs(this.camera.fov - this.shownFov) > 0.01) {
      this.camera.fov = this.shownFov;
      this.camera.updateProjectionMatrix();
    }
    this.snap = false;
  }
}
