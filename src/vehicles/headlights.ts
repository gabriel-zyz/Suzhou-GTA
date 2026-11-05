import * as THREE from 'three';
import { NIGHT } from '../world/night';
import { WET } from '../world/weather';

// Headlamps lighting the road after dark (ISSUES V11): a pool of light on the ground ahead of every
// vehicle with its lamps on, the way San Andreas paints them: a flat quad over the road, the two
// beams painted in a texture, added onto what's under it. No real lights (each would cost every
// material a pass); the pools only light the road, not the people and walls in them.
// Behind, the tail lamps throw a faint red glow on the road (redder as the brakes go on), and on a wet road at
// night every lamp, head and tail, has its streak drawn out on the water toward the camera, as the street lamps'
// and the signs' (world/lampPools.ts; art-style「下雨」; ISSUES B124).

/** How many pools at most, and how far from the camera they are drawn (fading out before). */
const MAX = 96;
const REACH = 110;
/** The pool's size on the road: across, and how far ahead of the nose. */
const WIDE = 4.2;
const LONG = 15;
/** The red glow behind: across (a car's), how far back (m). */
const TAIL_WIDE = 2.6, TAIL_LONG = 3.2;
/** A lamp's streak on a wet road: how long toward the camera, how wide (m). */
const STREAK_L = 7, STREAK_W = 0.5;
const TAIL_RED = new THREE.Color('#ff2a12');
const HEAD_WHITE = new THREE.Color('#ffe9c8');

/** A soft blob, brightest at the near edge (the lamps) and fading out behind: the tail lamps' glow on the road. */
function tailTexture(): THREE.DataTexture {
  const W = 32, H = 32, data = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const x = Math.abs((i + 0.5) / W - 0.5) * 2, t = (j + 0.5) / H;
      const v = Math.round(255 * (1 - THREE.MathUtils.smoothstep(x, 0.35, 1)) * THREE.MathUtils.smoothstep(t, 0, 0.12) * (1 - t) ** 1.6);
      data.set([v, v, v, 255], (j * W + i) * 4);
    }
  }
  const t = new THREE.DataTexture(data, W, H);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** A streak: soft either side, brightest near the lamp, fading toward the eye. */
function streakTexture(): THREE.DataTexture {
  const W = 16, H = 64, data = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const x = Math.abs((i + 0.5) / W - 0.5) * 2, t = (j + 0.5) / H;
      const v = Math.round(255 * (1 - THREE.MathUtils.smoothstep(x, 0.2, 1)) * THREE.MathUtils.smoothstep(t, 0, 0.1) * (1 - t) ** 1.4);
      data.set([v, v, v, 255], (j * W + i) * 4);
    }
  }
  const t = new THREE.DataTexture(data, W, H);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** An instanced flat quad on the ground, added onto what is under it, `long` m from z 0 forward, its texture's rows outward. */
function groundGlow(wide: number, long: number, map: THREE.Texture, max: number, name: string): THREE.InstancedMesh {
  const geometry = new THREE.PlaneGeometry(wide, long).rotateX(-Math.PI / 2).translate(0, 0, long / 2);
  const uv = geometry.getAttribute('uv'), pos = geometry.getAttribute('position');
  for (let i = 0; i < uv.count; i++) uv.setY(i, pos.getZ(i) / long);
  const material = new THREE.MeshBasicMaterial({
    map, transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, max);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color());
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.name = name;
  mesh.visible = false;
  return mesh;
}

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
  /** The tail lamps' red on the road behind (B124). */
  readonly tails = groundGlow(TAIL_WIDE, TAIL_LONG, tailTexture(), MAX, 'tail-glows');
  /** Every lamp's streak on a wet road toward the camera (B124). */
  readonly streaks = groundGlow(STREAK_W, STREAK_L, streakTexture(), MAX * 4, 'lamp-reflections');
  private count = 0;
  private tailCount = 0;
  private streakCount = 0;
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly sc = new THREE.Vector3();
  private readonly lamp = new THREE.Vector3();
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
    this.count = this.tailCount = this.streakCount = 0;
    this.eye.copy(eye);
  }

  /** A streak on the wet road under a lamp at `x, z` in the frame (scene units), drawn toward the eye. */
  private streak(frame: THREE.Matrix4, x: number, z: number, color: THREE.Color, k: number): void {
    if (this.streakCount >= MAX * 4) return;
    this.lamp.set(x, 0.06, z).applyMatrix4(frame);
    this.q.setFromAxisAngle(this.up, Math.atan2(this.eye.x - this.lamp.x, this.eye.z - this.lamp.z));
    this.m.compose(this.lamp, this.q, this.sc.set(1, 1, 1));
    this.streaks.setMatrixAt(this.streakCount, this.m);
    this.streaks.setColorAt(this.streakCount++, this.c.copy(color).multiplyScalar(k));
  }

  /**
   * The tail lamps of a vehicle (ground frame as `add`), `tail` m behind the frame's origin, `width` (1 a
   * car's): a faint red glow on the road behind after dark, brighter braking (`brake` 0-1); their streaks wet.
   */
  addTail(frame: THREE.Matrix4, tail: number, width = 1, brake = 0): void {
    if (this.tailCount >= MAX || NIGHT.value < 0.05) return;
    this.at.setFromMatrixPosition(frame);
    const d = this.at.distanceTo(this.eye);
    if (d > REACH * 0.7) return;
    const fade = NIGHT.value * (1 - THREE.MathUtils.smoothstep(d, REACH * 0.45, REACH * 0.7));
    // Backward: the quad's +z turned round.
    this.local.makeRotationY(Math.PI).scale(this.sc.set(width, 1, 1)).setPosition(0, 0.05, -tail + 0.1);
    this.tails.setMatrixAt(this.tailCount, this.m.multiplyMatrices(frame, this.local));
    this.tails.setColorAt(this.tailCount++, this.c.copy(TAIL_RED).multiplyScalar((0.07 + 0.16 * brake) * fade));
    const wet = WET.value * fade;
    if (wet > 0.03) for (const s of [-1, 1]) this.streak(frame, s * 0.62 * width, -tail, TAIL_RED, (0.16 + 0.3 * brake) * wet);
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
    const wet = WET.value * k / 0.24;
    if (wet > 0.03) for (const s of width < 0.6 ? [0] : [-1, 1]) this.streak(frame, s * 0.62 * width, nose, HEAD_WHITE, 0.35 * wet);
  }

  end(): void {
    for (const [mesh, n] of [[this.mesh, this.count], [this.tails, this.tailCount], [this.streaks, this.streakCount]] as const) {
      mesh.count = n;
      mesh.visible = n > 0;
      if (!n) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}
