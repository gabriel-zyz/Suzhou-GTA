import * as THREE from 'three';
import { NIGHT } from '../world/night';

// Headlamps lighting the road after dark (ISSUES V11): a pool of light on the ground ahead of every
// vehicle with its lamps on, the way San Andreas paints them: a flat quad over the road, the two
// beams painted in a texture, added onto what's under it. No real lights (each would cost every
// material a pass); the pools only light the road, not the people and walls in them.

/** How many pools at most, and how far from the camera they are drawn (fading out before). */
const MAX = 96;
const REACH = 110;
/** The pool's size on the road: across, and how far ahead of the nose. */
const WIDE = 4.2;
const LONG = 15;

/** The two beams of a car's low beam from above: brightest a few metres out, spreading and fading. */
function beamTexture(): THREE.DataTexture {
  const W = 64, H = 128, data = new Uint8Array(W * H * 4);
  let peak = 0;
  const raw = new Float32Array(W * H);
  for (let j = 0; j < H; j++) {
    const d = ((j + 0.5) / H) * LONG;
    for (let i = 0; i < W; i++) {
      const x = ((i + 0.5) / W - 0.5) * WIDE;
      const sigma = 0.3 + d * 0.14;
      let lobes = 0;
      for (const c of [-0.62, 0.62]) lobes += Math.exp(-((x - c * (1 + d * 0.02)) ** 2) / (2 * sigma * sigma));
      // Dark right under the nose (the lamps aim down the road), brightest 2–6 m out, falling off
      // with the distance (the light spreads over more road), gone by the end.
      const along = THREE.MathUtils.smoothstep(d, 0.3, 2.4) * (1 - THREE.MathUtils.smoothstep(d, 4, LONG)) / (1 + d * 0.12);
      // The beam's soft edge either side.
      const edge = 1 - THREE.MathUtils.smoothstep(Math.abs(x), 0.5 + d * 0.06, 1.2 + d * 0.11);
      const v = lobes * along * edge;
      raw[j * W + i] = v;
      peak = Math.max(peak, v);
    }
  }
  for (let k = 0; k < W * H; k++) {
    const v = Math.round(Math.min(1, raw[k] / peak) * 255);
    data[k * 4] = data[k * 4 + 1] = data[k * 4 + 2] = v;
    data[k * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, W, H);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export class Headlights {
  readonly mesh: THREE.InstancedMesh;
  private count = 0;
  private readonly local = new THREE.Matrix4();
  private readonly m = new THREE.Matrix4();
  private readonly c = new THREE.Color();
  private readonly eye = new THREE.Vector3();
  private readonly at = new THREE.Vector3();

  constructor() {
    // Flat on the ground, x across, from the nose (z 0) forward to z LONG.
    const geometry = new THREE.PlaneGeometry(WIDE, LONG).rotateX(-Math.PI / 2).translate(0, 0, LONG / 2);
    // The texture's rows run from the nose outwards.
    const uv = geometry.getAttribute('uv'), pos = geometry.getAttribute('position');
    for (let i = 0; i < uv.count; i++) uv.setY(i, pos.getZ(i) / LONG);
    const material = new THREE.MeshBasicMaterial({
      map: beamTexture(), color: '#ffe6bd', transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, this.c);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'headlight-pools';
    this.mesh.visible = false;
  }

  /** Starts a frame's pools, seen from `eye` (none by day). */
  begin(eye: THREE.Vector3): void {
    this.count = 0;
    this.eye.copy(eye);
  }

  /**
   * A pool ahead of a vehicle whose ground frame (nose along +z) is `frame`: its nose `nose` m
   * ahead of the frame's origin, `width` its beams' spread (1 a car's), `power` how bright.
   */
  add(frame: THREE.Matrix4, nose: number, width = 1, power = 1): void {
    if (this.count >= MAX || NIGHT.value < 0.05) return;
    this.at.setFromMatrixPosition(frame);
    const d = this.at.distanceTo(this.eye);
    if (d > REACH) return;
    this.local.makeScale(width, 1, 1).setPosition(0, 0.05, nose - 0.1);
    this.mesh.setMatrixAt(this.count, this.m.multiplyMatrices(frame, this.local));
    const k = power * 0.24 * NIGHT.value * (1 - THREE.MathUtils.smoothstep(d, REACH * 0.7, REACH));
    this.mesh.setColorAt(this.count++, this.c.setScalar(k));
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
