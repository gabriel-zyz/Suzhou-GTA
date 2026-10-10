import * as THREE from 'three';
import type { WallCollider } from '../world/collision';

const MIN_PITCH = -0.3;
const MAX_PITCH = 1.35;
/** Radians per pixel of mouse movement. */
const LOOK = 0.0028;
/** On foot: seconds without mouse input before the camera starts drifting round behind someone on the move. */
const FOOT_FOLLOW_DELAY = 1.3;
/** Driving: seconds without mouse input before a look round eases back to straight behind. */
const DRIVE_RECENTRE_DELAY = 1.1;
/** Driving: the camera's own tilt down onto the road, before the player looks up or down. */
const DRIVE_PITCH = 0.2;
/** On foot the camera sits this far right of the walker (m), so they stand a little left of the middle. */
const SHOULDER = 0.25;
/** A change of velocity this big in one frame (m/s) is a crash, not braking: it shakes the camera. */
const JOLT = 2;

/** How far an exponential follow at `rate` (1/s) closes in `dt` seconds, whatever the frame rate. */
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Orbiting third-person camera, eased like a camera operator's rather than bolted to the player:
 * the point it orbits trails the walker or vehicle a little (sideways quicker than up and down), it
 * bobs a little with the walker's hips, widens and pulls back with speed, looks ahead of a moving
 * vehicle, drifts round behind when the mouse is left alone, and shakes in a crash.
 * Click to lock the pointer; wheel to zoom.
 */
export class ThirdPersonCamera {
  pitch = 0.28;
  distance = 6;
  /** Pull in when walls block the view; off for free aerial shots while debugging. */
  collide = true;
  /** Height above the feet/vehicle base the camera orbits around. */
  targetHeight = 1.6;
  /** Ceiling height over a map point when it is indoors (a shop), else null: the camera stays under it. */
  roof: ((x: number, y: number) => number | null) | null = null;
  /** Ground height at a map point near height `ref`: the camera never dips into it. */
  ground: ((x: number, y: number, ref: number) => number) | null = null;
  /** Base field of view (degrees). */
  fov = 60;

  private mode: 'foot' | 'vehicle' = 'foot';
  /** The mode asked for this frame (onFoot or follow), applied in update. */
  private wanted: 'foot' | 'vehicle' = 'foot';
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
  private shoulder = SHOULDER;
  private shownFov = 60;
  /** Shake left from a crash (0..1; the shake goes with its square) and the time, for the wobble. */
  private trauma = 0;
  private time = 0;
  private readonly raw = new THREE.Vector3();
  private readonly look = new THREE.Vector3();

  constructor(readonly camera: THREE.PerspectiveCamera, dom: HTMLElement, private readonly walls: WallCollider) {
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

  /** Which way the camera looks from (radians; the walker's heading plus π is straight behind them). */
  get yaw(): number {
    return this.mode === 'vehicle' ? wrap(this.chase + this.userYaw) : this.footYaw;
  }

  set yaw(v: number) {
    this.footYaw = this.chase = v;
    this.userYaw = 0;
  }

  rotate(dx: number, dy: number): void {
    if (!dx && !dy) return;
    this.sinceLook = 0;
    if (this.mode === 'vehicle') {
      this.userYaw = wrap(this.userYaw - dx * LOOK);
      this.userPitch = THREE.MathUtils.clamp(this.userPitch + dy * LOOK, MIN_PITCH - DRIVE_PITCH, 0.9);
    } else {
      this.footYaw -= dx * LOOK;
      this.pitch = THREE.MathUtils.clamp(this.pitch + dy * LOOK, MIN_PITCH, MAX_PITCH);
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

  /** On foot this frame: the walker's heading and speed (m/s), how far their hips are up from standing (m), and how far into a sprint (0..1). */
  onFoot(heading: number, speed: number, bob = 0, sprint = 0): void {
    this.wanted = 'foot';
    this.heading = heading;
    this.speed = speed;
    this.bob = bob;
    this.sprint = sprint;
  }

  /** In or on a vehicle this frame (or riding a bus): the camera chases round behind it. */
  follow(_dt: number, heading: number, speed: number): void {
    this.wanted = 'vehicle';
    this.heading = heading;
    this.speed = speed;
    this.bob = 0;
    this.sprint = 0;
  }

  update(dt: number, feet: THREE.Vector3): void {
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
      // A look round eases back once the mouse is left alone, on the move.
      if (this.sinceLook > DRIVE_RECENTRE_DELAY && Math.abs(this.speed) > 1) {
        this.userYaw *= 1 - ease(2.2, dt);
        this.userPitch *= 1 - ease(2.2, dt);
      }
      yaw = this.chase + this.userYaw;
      pitch = THREE.MathUtils.clamp(DRIVE_PITCH + this.userPitch - Math.min(0.06, flat * 0.0025), MIN_PITCH, MAX_PITCH);
      distance = this.distance + Math.min(1.2, flat * 0.03);
      fov = this.fov + Math.min(9, flat * 0.26);
    } else {
      // Walking off with the mouse left alone, the camera drifts round behind (only when roughly behind already).
      if (this.speed > 1.2 && this.sinceLook > FOOT_FOLLOW_DELAY) {
        const off = wrap(this.heading + Math.PI - this.footYaw), c = Math.cos(off);
        if (c > 0.5) this.footYaw += off * ease(1.1 * (c - 0.5) * 2 * Math.min(1, this.speed / 5), dt);
        this.pitch += (0.24 - this.pitch) * ease(0.7, dt);
      }
      yaw = this.footYaw;
      pitch = this.pitch;
      distance = this.distance;
      fov = this.fov + 6 * this.sprint;
    }

    // The pivot trails the target: sideways briskly (quicker the faster a vehicle goes), up and down more gently.
    const tx = feet.x, ty = feet.y + this.targetHeight + this.bob * 0.55, tz = feet.z;
    if (this.snap) {
      this.pivot.set(tx, ty, tz);
      this.current = distance;
      this.shownFov = fov;
    } else {
      const across = ease(driving ? 22 + Math.min(flat, 70) * 0.9 : 15, dt), up = ease(driving ? 12 : 8, dt);
      this.pivot.x += (tx - this.pivot.x) * across;
      this.pivot.z += (tz - this.pivot.z) * across;
      this.pivot.y += (ty - this.pivot.y) * up;
      this.shownFov += (fov - this.shownFov) * ease(3, dt);
    }

    const cp = Math.cos(pitch);
    const ox = Math.sin(yaw) * cp, oy = Math.sin(pitch), oz = Math.cos(yaw) * cp;
    // Over the shoulder on foot, closer in when a wall is beside it.
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    let side = driving ? 0 : SHOULDER;
    if (side > 0 && this.collide) {
      const hit = this.walls.raycast(this.pivot.x, -this.pivot.z, this.pivot.y, this.pivot.x + rx * (side + 0.3), -(this.pivot.z + rz * (side + 0.3)), this.pivot.y);
      side = Math.max(0, Math.min(side, hit * (side + 0.3) - 0.3));
    }
    this.shoulder += (side - this.shoulder) * (this.snap ? 1 : ease(8, dt));
    const sx = this.pivot.x + rx * this.shoulder, sy = this.pivot.y, sz = this.pivot.z + rz * this.shoulder;

    // Pull in when a wall sits between the pivot and the camera.
    const hit = !this.collide ? 1 : this.walls.raycast(sx, -sz, sy, sx + ox * distance, -(sz + oz * distance), sy + oy * distance);
    // Indoors, no further than the ray can go before it meets the ceiling.
    const ceiling = this.roof?.(sx, -sz) ?? null;
    const under = ceiling !== null && oy > 0.01 ? (ceiling - 0.2 - sy) / oy : Infinity;
    const allowed = Math.max(1.2, Math.min(hit * distance - 0.4, under));
    const wanted = Math.min(distance, allowed);
    // Snap in quickly, ease back out slowly.
    if (this.snap) this.current = wanted;
    else this.current += (wanted - this.current) * ease(wanted < this.current ? 20 : 3, dt);
    this.current = Math.min(this.current, allowed);

    const cx = sx + ox * this.current, cz = sz + oz * this.current;
    let cy = Math.max(0.4, sy + oy * this.current);
    const floor = this.ground?.(cx, -cz, sy) ?? null;
    if (floor !== null) cy = Math.max(cy, floor + 0.3);
    const over = this.roof?.(cx, -cz) ?? null;
    if (over !== null) cy = Math.min(cy, over - 0.15);
    this.camera.position.set(cx, cy, cz);

    // Driving, the camera looks a little ahead of the vehicle, more the faster it goes.
    if (driving) {
      const ahead = Math.min(3.5, Math.max(0, this.speed) * 0.12);
      this.look.set(sx + Math.sin(this.heading) * ahead, sy + 0.2, sz + Math.cos(this.heading) * ahead);
    } else this.look.set(sx, sy, sz);
    this.camera.lookAt(this.look);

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
