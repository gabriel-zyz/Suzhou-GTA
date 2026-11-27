import * as THREE from 'three';
import { NIGHT } from '../world/night';

// The dark under a vehicle where the sky can't reach (ISSUES V21): a soft patch on the road under
// each car, scooter and bike near the camera, darkest under the middle and fading out past the body,
// so it sits on the road rather than over it (the sun's own shadow falls as before). One mesh of
// flat quads, a few hundred at most.

const MAX = 400;

let texture: THREE.DataTexture | null = null;

/** A soft rounded rectangle, dark in the middle, fading to nothing at the edges (alpha). */
function shadowTexture(): THREE.DataTexture {
  if (texture) return texture;
  const S = 64, data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      // A squircle: 1 at the middle, 0 at the edge.
      const u = Math.abs((x + 0.5) / S - 0.5) * 2, v = Math.abs((y + 0.5) / S - 0.5) * 2;
      const r = Math.pow(Math.pow(u, 4) + Math.pow(v, 4), 0.25);
      // (Still a fifth as dark under the body's edge, where it used to be all but gone: seen from in front the nose
      // and the shadow on the road were apart and the car looked to float, ISSUES V49.)
      const a = 1 - THREE.MathUtils.smoothstep(r, 0.6, 1);
      const i = (y * S + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 0;
      data[i + 3] = Math.round(Math.pow(a, 1.5) * 255);
    }
  }
  texture = new THREE.DataTexture(data, S, S);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export class Undershadows {
  readonly mesh: THREE.InstancedMesh;
  private count = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly material: THREE.MeshBasicMaterial;

  constructor() {
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.material = new THREE.MeshBasicMaterial({ color: '#000000', alphaMap: shadowTexture(), transparent: true, opacity: 0.68, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.mesh = new THREE.InstancedMesh(g, this.material, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0;
    this.mesh.name = 'undershadows';
  }

  begin(): void {
    this.count = 0;
    // Fainter at night (no sky to block), the street lamps' own pools are elsewhere.
    this.material.opacity = 0.68 - 0.3 * NIGHT.value;
  }

  /** One under a body at map (x, y), the road at height h, facing `heading` (scene), half width and length. */
  add(x: number, y: number, h: number, heading: number, hw: number, hl: number): void {
    if (this.count >= MAX) return;
    this.m.compose(this.p.set(x, h + 0.015, -y), this.q.setFromAxisAngle(this.up, heading), this.s.set(hw * 2 + 0.35, 1, hl * 2 + 0.45));
    this.mesh.setMatrixAt(this.count++, this.m);
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
