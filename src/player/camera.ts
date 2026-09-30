import * as THREE from 'three';
import type { WallCollider } from '../world/collision';

const MIN_PITCH = -0.3;
const MAX_PITCH = 1.35;
/** Seconds without mouse input before the camera swings back behind a moving vehicle. */
const FOLLOW_DELAY = 1.2;

/** Orbiting third-person camera. Click to lock the pointer; wheel to zoom. */
export class ThirdPersonCamera {
  yaw = 0;
  pitch = 0.28;
  distance = 6;
  /** Pull in when walls block the view; off for free aerial shots while debugging. */
  collide = true;
  /** Height above the feet/vehicle base the camera orbits around. */
  targetHeight = 1.6;
  private idle = 0;
  private current = 6;
  private readonly target = new THREE.Vector3();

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

  rotate(dx: number, dy: number): void {
    if (dx || dy) this.idle = 0;
    this.yaw -= dx * 0.0028;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.0028, MIN_PITCH, MAX_PITCH);
  }

  /** Swings the camera behind a moving vehicle once the mouse has been idle for a moment. */
  follow(dt: number, heading: number, speed: number): void {
    this.idle += dt;
    if (this.idle < FOLLOW_DELAY || Math.abs(speed) < 2) return;
    // Behind the nose when going forward, in front when reversing.
    const want = heading + (speed > 0 ? Math.PI : 0);
    const delta = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
    this.yaw += delta * Math.min(1, dt * 2.5);
    this.pitch += (0.22 - this.pitch) * Math.min(1, dt * 1.5);
  }

  update(dt: number, feet: THREE.Vector3): void {
    this.target.set(feet.x, feet.y + this.targetHeight, feet.z);
    const cp = Math.cos(this.pitch);
    const ox = Math.sin(this.yaw) * cp, oy = Math.sin(this.pitch), oz = Math.cos(this.yaw) * cp;

    // Pull in when a wall sits between the player and the camera.
    const far = this.distance;
    const hit = !this.collide ? 1 : this.walls.raycast(
      this.target.x, -this.target.z, this.target.y,
      this.target.x + ox * far, -(this.target.z + oz * far), this.target.y + oy * far,
    );
    const allowed = Math.max(1.2, hit * far - 0.4);
    const wanted = Math.min(far, allowed);
    // Snap in quickly, ease back out slowly.
    const rate = wanted < this.current ? 20 : 3;
    this.current += (wanted - this.current) * Math.min(1, dt * rate);
    this.current = Math.min(this.current, allowed);

    this.camera.position.set(this.target.x + ox * this.current, Math.max(0.4, this.target.y + oy * this.current), this.target.z + oz * this.current);
    this.camera.lookAt(this.target);
  }
}
