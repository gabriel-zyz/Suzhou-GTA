import * as THREE from 'three';
import { REAL_LAYERS } from './realLook';

// Scanned surfaces under ?real=1 (layer 2; ISSUES B192, the user 11-26: CC0 scans may be downloaded). The pictures in
// public/textures/scans/ (README.md there: where each is from) are not colours but detail, coded as surfaceDetail.ts
// toDetail codes its painted grain: each texel half its linear brightness relative to the scan's own mean, so 0.5
// leaves the surface as it is. A surface keeps the colour the game gives it and takes the scan's grain, cracks and
// patches; far off the mipmaps average to 0.5 and the surface is the plain colour it was.
// Nothing here is asked for without ?real=1: a picture is fetched the first time a material takes its uniform.

/** (`?rscans=0` with `?rwall=0`: without the scans, for measuring what they cost.) */
export const SCANS = REAL_LAYERS >= 2 && new URLSearchParams(location.search).get('rscans') !== '0';

/** The scans and how many metres one picture covers (the asset's own size where its source gives one). */
export const SCAN = {
  /**
   * Three scans' brightness in one picture's R, G and B (lossless: the facade shader is at the 16 texture units a
   * fragment shader may use, so this takes the place of its painted wall grain, surfaceDetail.ts wallDetailTexture);
   * each channel's own size is FACADE_SCAN's.
   */
  facade: { file: 'facade-pack.webp', m: 1.0 },
  /**
   * Three scans of old walls in R, G and B (lossless), each coded as how much of the clean plaster's brightness is
   * left (1 = clean, darker = dirt; not the 0.5-is-no-change of the others): R Poly Haven worn_mossy_plasterwall
   * (mould, moss and the runs of water), G concrete_wall_003 (mould in blotches), B white_rough_plaster (whitewash
   * come off the render). The second layer of the facades' array, facadeScans() below; laid by realWalls.ts.
   */
  walls: { file: 'wall-pack.webp', m: 3.4 },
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

/** The layers of facadeScans(): SCAN.facade's three channels, SCAN.walls' three. */
export const FACADE_LAYER = { facade: 0, walls: 1 } as const;
const PACK = 1024;
let facadeHolder: { value: THREE.DataArrayTexture } | null = null;
/**
 * The facade shader's scans as one array texture (it has one texture unit for them, ISSUES B192): layer 0 SCAN.facade,
 * layer 1 SCAN.walls. The neutral values first (0.5; the walls' layer 1 = clean), each picture copied in as it loads.
 * Only to be called when SCANS.
 */
export function facadeScans(anisotropy = 8): { value: THREE.DataArrayTexture } {
  if (facadeHolder) return facadeHolder;
  const flat = (w: number) => {
    const d = new Uint8Array(w * w * 4 * 2);
    d.fill(127, 0, w * w * 4);
    d.fill(255, w * w * 4);
    return d;
  };
  const make = (data: Uint8Array, w: number, mips: boolean) => {
    const t = new THREE.DataArrayTexture(data, w, w, 2);
    t.format = THREE.RGBAFormat;
    t.type = THREE.UnsignedByteType;
    t.colorSpace = THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = mips;
    t.anisotropy = mips ? anisotropy : 1;
    t.needsUpdate = true;
    // (8 MB of pixels the page has no more use for once they are on the card.)
    if (mips) t.onUpdate = () => { (t.image as { data: Uint8Array | null }).data = null; };
    return t;
  };
  const holder = { value: make(flat(1), 1, false) };
  facadeHolder = holder;
  if (!SCANS) return holder;
  (globalThis as { __scans?: Record<string, string> }).__scans = state;
  const data = flat(PACK);
  let left = 2;
  (['facade', 'walls'] as const).forEach((name, layer) => {
    state[name] = 'loading';
    new THREE.ImageLoader().load(`${import.meta.env.BASE_URL}textures/scans/${SCAN[name].file}`, (img) => {
      const c = document.createElement('canvas');
      c.width = c.height = PACK;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      // (Upside down, as a texture loaded from a picture is: v runs up the picture.)
      g.translate(0, PACK);
      g.scale(1, -1);
      g.drawImage(img, 0, 0, PACK, PACK);
      data.set(g.getImageData(0, 0, PACK, PACK).data, layer * PACK * PACK * 4);
      state[name] = 'ok';
      if (--left > 0) return;
      const old = holder.value;
      holder.value = make(data, PACK, true);
      old.dispose();
    }, undefined, () => {
      state[name] = 'failed';
      console.warn(`[realScans] ${SCAN[name].file} 没载到，这种面照旧画`);
      if (--left > 0) return;
      const old = holder.value;
      holder.value = make(data, PACK, true);
      old.dispose();
    });
  });
  return holder;
}

/** GLSL: SCAN_GLSL's scanGrain for a layer of an array texture (with SCAN_NOISE_GLSL). */
export const SCAN_ARRAY_GLSL = `
${SCAN_NOISE_GLSL}
vec2 scanRot(float k, vec2 v) { return k < 1.0 ? v : k < 2.0 ? vec2(-v.y, v.x) : k < 3.0 ? -v : vec2(v.y, -v.x); }
vec3 scanTileA(sampler2DArray tex, float layer, vec2 q, vec2 cell, vec2 dx, vec2 dy) {
  float k = floor(scanHash(cell + 0.5) * 4.0);
  vec2 f = q - cell;
  f = k < 1.0 ? f : k < 2.0 ? vec2(1.0 - f.y, f.x) : k < 3.0 ? vec2(1.0 - f.x, 1.0 - f.y) : vec2(f.y, 1.0 - f.x);
  f += vec2(scanHash(cell + 3.1), scanHash(cell + 7.3));
  return textureGrad(tex, vec3(f, layer), scanRot(k, dx), scanRot(k, dy)).rgb;
}
vec3 scanGrainA(sampler2DArray tex, float layer, vec2 q) {
  vec2 cell = floor(q), f = q - cell, dx = dFdx(q), dy = dFdy(q);
  vec2 d = min(f, 1.0 - f), nb = vec2(f.x < 0.5 ? -1.0 : 1.0, f.y < 0.5 ? -1.0 : 1.0);
  vec3 c = scanTileA(tex, layer, q, cell, dx, dy);
  float wx = 1.0 - smoothstep(0.0, 0.15, d.x), wy = 1.0 - smoothstep(0.0, 0.15, d.y);
  if (wx > 0.0) c = mix(c, scanTileA(tex, layer, q, cell + vec2(nb.x, 0.0), dx, dy), wx * 0.5);
  if (wy > 0.0) c = mix(c, scanTileA(tex, layer, q, cell + vec2(0.0, nb.y), dx, dy), wy * 0.5);
  return c;
}`;
