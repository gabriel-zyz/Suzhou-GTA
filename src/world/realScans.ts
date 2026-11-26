import * as THREE from 'three';
import { REAL_LAYERS } from './realLook';

// Scanned surfaces under ?real=1 (layer 2; ISSUES B192, the user 11-26: CC0 scans may be downloaded). The pictures in
// public/textures/scans/ (README.md there: where each is from) are not colours but detail, coded as surfaceDetail.ts
// toDetail codes its painted grain: each texel half its linear brightness relative to the scan's own mean, so 0.5
// leaves the surface as it is. A surface keeps the colour the game gives it and takes the scan's grain, cracks and
// patches; far off the mipmaps average to 0.5 and the surface is the plain colour it was.
// Nothing here is asked for without ?real=1: a picture is fetched the first time a material takes its uniform.

export const SCANS = REAL_LAYERS >= 2;

/** The scans and how many metres one picture covers (the asset's own size where its source gives one). */
export const SCAN = {
  /**
   * Three scans' brightness in one picture's R, G and B (lossless: the facade shader is at the 16 texture units a
   * fragment shader may use, so this takes the place of its painted wall grain, surfaceDetail.ts wallDetailTexture);
   * each channel's own size is FACADE_SCAN's.
   */
  facade: { file: 'facade-pack.webp', m: 1.0 },
  /** Poly Haven bark_platanus, 1.5 m. */
  barkPlane: { file: 'bark-plane.jpg', m: 1.5 },
  /** Poly Haven japanese_camphor_bark, 1.8 m. */
  barkCamphor: { file: 'bark-camphor.jpg', m: 1.8 },
  /** ambientCG Grass004, 1.4 m. */
  grass: { file: 'grass.jpg', m: 1.4 },
  /** Poly Haven sandy_gravel, 2.1 m. */
  sand: { file: 'sand.jpg', m: 2.1 },
  /** Poly Haven concrete_floor_worn_001, 3 m. */
  concrete: { file: 'concrete.jpg', m: 3.0 },
} as const;
export type ScanName = keyof typeof SCAN;
/** Metres a picture of each channel of SCAN.facade covers. */
export const FACADE_SCAN = {
  /** R: Poly Haven concrete_floor_worn_001, 3 m; the grain of render and brick walls (where the painted grain was). */
  render: 3.0,
  /** G: ambientCG Granite001B (flamed granite; no size given: laid at 1.6 m so its grain still shows a few metres off). */
  granite: 1.6,
  /** B: Poly Haven worn_brick_wall, 2 m and 23 courses; laid at 2.4 m, its courses the 城砖's 10.5 cm. */
  brick: 2.4,
} as const;

type Holder = { value: THREE.Texture };
const holders = new Map<ScanName, Holder>();
/** What became of each picture asked for ('loading', 'ok', 'failed'): window.__scans, for the shots' EVAL. */
const state: Record<string, string> = {};

let neutral: THREE.DataTexture | null = null;
function placeholder(): THREE.DataTexture {
  if (!neutral) {
    // (Mid grey, 0.5: until the picture is in, the surface is as it would be without it; unloaded it would sample black.)
    neutral = new THREE.DataTexture(new Uint8Array([127, 127, 127, 255]), 1, 1);
    neutral.wrapS = neutral.wrapT = THREE.RepeatWrapping;
    neutral.needsUpdate = true;
  }
  return neutral;
}

/**
 * The uniform of a scan, shared by every material that takes it (hand the object itself to shader.uniforms): the
 * neutral grey first, the picture once it has loaded. Only to be called when SCANS.
 */
export function scan(name: ScanName, anisotropy = 8): Holder {
  let h = holders.get(name);
  if (h) return h;
  h = { value: placeholder() };
  holders.set(name, h);
  if (!SCANS) return h;
  state[name] = 'loading';
  (globalThis as { __scans?: Record<string, string> }).__scans = state;
  const holder = h;
  new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/scans/${SCAN[name].file}`, (t) => {
    // (Data, not colour: no sRGB decode.)
    t.colorSpace = THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = anisotropy;
    t.needsUpdate = true;
    holder.value = t;
    state[name] = 'ok';
  }, undefined, () => {
    state[name] = 'failed';
    console.warn(`[realScans] ${SCAN[name].file} 没载到，这种面照旧画`);
  });
  return h;
}

/** GLSL: the hash and the smooth noise the scans' shaders share (no derivatives: a vertex shader may take it too). */
export const SCAN_NOISE_GLSL = `
float scanHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float scanNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(scanHash(i), scanHash(i + vec2(1.0, 0.0)), u.x), mix(scanHash(i + vec2(0.0, 1.0)), scanHash(i + vec2(1.0, 1.0)), u.x), u.y);
}`;

/**
 * GLSL: a scan laid with a quarter turn and a shift of its own in every tile, the tiles blended across a band at
 * their edges (as surfaceDetail.ts grainAt lays the asphalt's grain), so nothing in it repeats tile after tile.
 * For grain with no direction (stone, grass, sand); a brick wall's courses must not be turned. Returns the scan's
 * value (0.5 = no change). `q`: the point in tiles.
 */
export const SCAN_GLSL = `
${SCAN_NOISE_GLSL}
vec2 scanRot(float k, vec2 v) { return k < 1.0 ? v : k < 2.0 ? vec2(-v.y, v.x) : k < 3.0 ? -v : vec2(v.y, -v.x); }
vec3 scanTile(sampler2D tex, vec2 q, vec2 cell, vec2 dx, vec2 dy) {
  float k = floor(scanHash(cell + 0.5) * 4.0);
  vec2 f = q - cell;
  f = k < 1.0 ? f : k < 2.0 ? vec2(1.0 - f.y, f.x) : k < 3.0 ? vec2(1.0 - f.x, 1.0 - f.y) : vec2(f.y, 1.0 - f.x);
  f += vec2(scanHash(cell + 3.1), scanHash(cell + 7.3));
  return textureGrad(tex, f, scanRot(k, dx), scanRot(k, dy)).rgb;
}
vec3 scanGrain(sampler2D tex, vec2 q) {
  vec2 cell = floor(q), f = q - cell, dx = dFdx(q), dy = dFdy(q);
  vec2 d = min(f, 1.0 - f), nb = vec2(f.x < 0.5 ? -1.0 : 1.0, f.y < 0.5 ? -1.0 : 1.0);
  vec3 c = scanTile(tex, q, cell, dx, dy);
  float wx = 1.0 - smoothstep(0.0, 0.15, d.x), wy = 1.0 - smoothstep(0.0, 0.15, d.y);
  if (wx > 0.0) c = mix(c, scanTile(tex, q, cell + vec2(nb.x, 0.0), dx, dy), wx * 0.5);
  if (wy > 0.0) c = mix(c, scanTile(tex, q, cell + vec2(0.0, nb.y), dx, dy), wy * 0.5);
  return c;
}`;
