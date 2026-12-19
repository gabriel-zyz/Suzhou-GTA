import * as THREE from 'three';
import { quality } from '../quality';

// How surfaces are shaded, by picture tier (ISSUES B94, after Taipei Rush's tiers): on the low tier Lambert,
// flat and cheap; on the middle and high tiers physically based (MeshStandardMaterial), so glass, wet
// roads, car paint and metal mirror the sky from `Environment`'s map. Decided when the game loads from
// the tier kept in the browser (a change of tier takes effect from the next visit, as the texture
// size does), so every material is made once.

/** Physically based shading this visit. */
export const PBR = quality.tier !== 'low';

/** The look of a surface under physically based shading: how rough (0 mirror .. 1 matte), how metallic. */
export interface Look {
  roughness: number;
  metalness?: number;
  /** How much of the environment it reflects (1 as lit). */
  env?: number;
}

/** What the materials made here are typed as: the Lambert surface the rest of the game was written against. */
export type Surface = THREE.MeshLambertMaterial;

/** A surface material for the tier: Standard with `look` on the PBR tiers, Lambert otherwise. */
export function surface(params: THREE.MeshLambertMaterialParameters, look: Look): Surface {
  if (!PBR) return new THREE.MeshLambertMaterial(params);
  const m = new THREE.MeshStandardMaterial({ ...(params as THREE.MeshStandardMaterialParameters), roughness: look.roughness, metalness: look.metalness ?? 0 });
  if (look.env !== undefined) m.envMapIntensity = look.env;
  return m as unknown as Surface;
}

/**
 * Street furniture as painted metal (ISSUES B274; the user 12-19: earlier rulings no longer bind): lamp posts and heads,
 * bus shelters' frames, the poles' fittings and the lane signs' steel were Lambert, a flat matte like clay (art-style
 * 全局参数「设施仍是 Lambert」, B86), and caught no highlight or sky. Now Standard with the paint's roughness on the PBR
 * tiers; `?rkit=0` as before. KIT_SWAP keeps each one's Lambert twin, so a page can switch them for timing (swapKit).
 */
export const KIT_NEW = PBR && (typeof location === 'undefined' || new URLSearchParams(location.search).get('rkit') !== '0');
export const KIT_SWAP: { now: THREE.Material; old: THREE.Material }[] = [];
export function kitSurface(params: THREE.MeshLambertMaterialParameters, look: Look, setup?: (m: THREE.Material) => void): Surface {
  const old = new THREE.MeshLambertMaterial(params);
  setup?.(old);
  if (!KIT_NEW) return old;
  const now = surface(params, look);
  setup?.(now);
  KIT_SWAP.push({ now, old });
  return now;
}
/** Every street-furniture material in `root` to its new (true) or old (false) make, for timing one against the other in a page. */
export function swapKit(root: THREE.Object3D, toNew: boolean): void {
  const map = new Map<THREE.Material, THREE.Material>(KIT_SWAP.map((p) => (toNew ? [p.old, p.now] : [p.now, p.old])));
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.material && !Array.isArray(m.material) && map.has(m.material)) m.material = map.get(m.material)!; });
}

/**
 * What the sky dome (main.ts createSky) leaves out while it is drawn for a reflection (ISSUES B270): 0 nothing, 1 the
 * sun's disc and glow (the street cube: no glint on every window), 2 those and the clear day's small clouds (the
 * environment map: the shade's light as it was, and no rebake as the clouds drift).
 */
export const SKY_BAKE = { value: 0 };

/**
 * The environment the PBR surfaces reflect: the sky dome over a plain ground, rendered into a small
 * cube map and prefiltered (PMREM) whenever the sky's colours or the weather change by more than a shade.
 */
export class Environment {
  private readonly cubeTarget = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType });
  private readonly cubeCamera = new THREE.CubeCamera(1, 6000, this.cubeTarget);
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly world = new THREE.Scene();
  private readonly ground: THREE.MeshBasicMaterial;
  private current: THREE.WebGLRenderTarget | null = null;
  private key = '';

  constructor(renderer: THREE.WebGLRenderer, sky: THREE.Mesh) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileCubemapShader();
    // The same sky dome (its geometry and shader shared), and a ground that fills the lower half.
    const dome = new THREE.Mesh(sky.geometry, sky.material);
    dome.frustumCulled = false;
    this.ground = new THREE.MeshBasicMaterial({ color: '#6d6a62' });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), this.ground);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.6;
    this.world.add(dome, floor);
  }

  /**
   * Bakes afresh when `key` (the sky's colours, quantised) changes; `ground` the colour the lower half
   * of the map takes (the haze's, a little darker). Sets scene.environment.
   */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, key: string, ground: THREE.Color, intensity: number): void {
    scene.environmentIntensity = intensity;
    if (key === this.key) return;
    this.key = key;
    this.ground.color.copy(ground).multiplyScalar(0.75);
    const target = renderer.getRenderTarget();
    const fog = scene.fog;
    SKY_BAKE.value = 2;
    this.cubeCamera.update(renderer, this.world);
    SKY_BAKE.value = 0;
    renderer.setRenderTarget(target);
    const next = this.pmrem.fromCubemap(this.cubeTarget.texture);
    scene.environment = next.texture;
    scene.fog = fog;
    this.current?.dispose();
    this.current = next;
  }
}

/** The street cube with the sky and the lights in it (ISSUES V48); `?vfine=0`: as it was, for before-and-after pictures. */
const CUBE_LIT = new URLSearchParams(location.search).get('vfine') !== '0';

/**
 * ?sharepipes, a trial (ISSUES F26; no gain measured yet, so not the default): the street cube drawn with the same
 * pipelines as the main view, the sun's
 * shadows left on (its map as the main pass last drew it, as the canals' mirror image has it), each face drawn into
 * a flat buffer of the picture pass's own make and copied into the cube. Chrome on a Mac keeps one Metal pipeline
 * for each program and target format, some 96 in all: with the shadows switched off for the cube, and a cube target of
 * another make, its 22 programs were 22 pipelines more, the shadow pass after it compiled its depth programs a second
 * time (three.js keys them by the lights' state, which the cube had just changed: 10 more), and switching the
 * shadows back made the next main pass set every material's lights again (2.9 ms, ISSUES F24).
 */
/** B271 复修: the street cube's six cameras turned to their own faces (?rcubefix=0: all looking north, as before). */
const CUBE_FACES = typeof location === 'undefined' || new URLSearchParams(location.search).get('rcubefix') !== '0';
const CUBE_SHARE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sharepipes');
/** The street's reflection (StreetCube) for the shaders that mirror it: the cube map and how much of it to show (0 = none). */
export const STREET = { map: { value: null as THREE.Texture | null }, k: { value: 0 } };
/** The layer the street cube's cameras see: the town's walls and roofs, the ground, the sky, the far trees. */
export const STREET_LAYER = 5;

/**
 * The street mirrored in the glass (ISSUES B102, after GTA5's reflection probes): the town round the camera
 * rendered into a small cube map, one face a frame, from the main camera's place, with only the big static things
 * in it (the walls and roofs, the ground, the sky dome, the far trees' stand-ins: a dozen draws a face) and no
 * fresh shadow pass. The facades' glass and the shop windows mix it in where they reflect (buildings.ts,
 * interiors.ts). PBR tiers only.
 */
export class StreetCube {
  private readonly target = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  // (To 2600 m, ISSUES V48: at 1600 the sky dome, 2500 m in radius round the camera, was cut away, and the cube had no sky in it at all.)
  readonly rig = new THREE.CubeCamera(1, CUBE_LIT ? 2600 : 1600, this.target);
  private face = 0;
  private calls = 0;
  /** The flat buffer a face is drawn into (CUBE_SHARE), made as the picture pass's is. */
  private flat: THREE.WebGLRenderTarget | null = null;
  /** Off: the old way, for timing one against the other in one page (ISSUES F26). */
  shared = CUBE_SHARE;

  /** The picture pass's multisampling (main.ts applyQuality), for the flat buffer. */
  setSamples(samples: number): void {
    if (!CUBE_LIT || this.flat?.samples === samples) return;
    this.flat?.dispose();
    this.flat = new THREE.WebGLRenderTarget(this.target.width, this.target.height, { type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: true, samples, resolveDepthBuffer: false });
    this.flat.texture.generateMipmaps = false;
  }

  constructor() {
    for (const c of this.rig.children) (c as THREE.Camera).layers.set(STREET_LAYER);
    STREET.map.value = this.target.texture;
  }

  /** Lets these objects (and everything under them) show in the reflection. */
  include(...roots: THREE.Object3D[]): void {
    for (const r of roots) r.traverse((o) => o.layers.enable(STREET_LAYER));
  }

  /** Renders the next face from where `camera` stands; the map is whole again every six frames. */
  step(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, prime = false): void {
    // (Every other call, ISSUES V48: with the walls and roofs really drawn into it a face costs some 3 ms on the frames
    // that draw one; half as often the whole cube is new again within a second and a bit, which blurred reflections
    // don't show.)
    if (!prime && CUBE_LIT && STREET.k.value > 0 && (this.calls++ & 1)) return;
    // (B271 复修: the six cameras are turned to their faces only by CubeCamera.update(), which this never calls; left
    // as made, all six looked north (-z), and every face of the cube held the same northward view, so a puddle, a
    // pane or a car's paint mirrored whatever lay north, a black blot where that was a dark roof or a tree. ?rcubefix=0
    // the old way.)
    if (CUBE_FACES && this.rig.coordinateSystem !== renderer.coordinateSystem) {
      this.rig.coordinateSystem = renderer.coordinateSystem;
      this.rig.updateCoordinateSystem();
    }
    this.rig.position.copy(camera.position);
    this.rig.updateMatrixWorld(true);
    // (three.js leaves out the lights a camera's layers don't see, as it does meshes: the cube's cameras see only
    // STREET_LAYER, so the street in it was lit by nothing but the environment map, the ground and walls near black,
    // ISSUES V48. The scene's own lights are let in.)
    if (CUBE_LIT) for (const o of scene.children) if ((o as THREE.Light).isLight) o.layers.enable(STREET_LAYER);
    const auto = renderer.shadowMap.autoUpdate, target = renderer.getRenderTarget();
    // (The sun's shadow map stays as it is: the main pass renders it afresh anyway.)
    renderer.shadowMap.autoUpdate = false;
    const flat = this.shared ? this.flat : null;
    if (flat) {
      renderer.initRenderTarget(this.target);
      renderer.setRenderTarget(flat);
    } else renderer.setRenderTarget(this.target, this.face);
    renderer.clear();
    // (Nothing mirrors the cube while it is being drawn into, ISSUES V48: the facades' shader had it bound all the
    // while, which WebGL refuses (a feedback loop: "GL_INVALID_OPERATION ... Feedback loop formed between Framebuffer
    // and active Texture"), so every wall and roof was dropped from the cube.)
    const map = STREET.map.value, k = STREET.k.value;
    if (CUBE_LIT) { STREET.map.value = null; STREET.k.value = 0; }
    // (The lights without their shadows for this pass: with the sun's two shadow maps in it every face drew a
    // "GL_INVALID_OPERATION: Mismatch between texture format and sampler type" (why was not found); the street in the
    // cube is lit as if all of it were in the sun, which a blurred reflection does not show.)
    // (Left on when the cube shares the main view's pipelines, CUBE_SHARE above: no such error was drawn then, and
    // the street in the cube has its shadows.)
    const casting: THREE.Object3D[] = [];
    if (CUBE_LIT && !flat) for (const o of scene.children) if ((o as THREE.Light).isLight && o.castShadow) { o.castShadow = false; casting.push(o); }
    SKY_BAKE.value = 1;
    renderer.render(scene, this.rig.children[this.face] as THREE.Camera);
    SKY_BAKE.value = 0;
    for (const o of casting) o.castShadow = true;
    if (CUBE_LIT) { STREET.map.value = map; STREET.k.value = k; }
    renderer.setRenderTarget(target);
    if (flat) {
      // The face copied out of the flat buffer (resolved when its render ended) into the cube, and the cube's smaller levels made again.
      const gl = renderer.getContext() as WebGL2RenderingContext, p = renderer.properties;
      const from = (p.get(flat) as { __webglFramebuffer: WebGLFramebuffer }).__webglFramebuffer;
      const cube = (p.get(this.target.texture) as { __webglTexture: WebGLTexture }).__webglTexture;
      renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
      renderer.state.bindTexture(gl.TEXTURE_CUBE_MAP, cube);
      gl.copyTexSubImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + this.face, 0, 0, 0, 0, 0, flat.width, flat.height);
      gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
      renderer.state.unbindTexture();
      renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    }
    renderer.shadowMap.autoUpdate = auto;
    this.face = (this.face + 1) % 6;
    STREET.k.value = 1;
  }
}
