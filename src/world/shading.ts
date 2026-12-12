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
    this.cubeCamera.update(renderer, this.world);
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
  private readonly rig = new THREE.CubeCamera(1, CUBE_LIT ? 2600 : 1600, this.target);
  private face = 0;
  private calls = 0;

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
    this.rig.position.copy(camera.position);
    this.rig.updateMatrixWorld(true);
    // (three.js leaves out the lights a camera's layers don't see, as it does meshes: the cube's cameras see only
    // STREET_LAYER, so the street in it was lit by nothing but the environment map, the ground and walls near black,
    // ISSUES V48. The scene's own lights are let in.)
    if (CUBE_LIT) for (const o of scene.children) if ((o as THREE.Light).isLight) o.layers.enable(STREET_LAYER);
    const auto = renderer.shadowMap.autoUpdate, target = renderer.getRenderTarget();
    // (The sun's shadow map stays as it is: the main pass renders it afresh anyway.)
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target, this.face);
    renderer.clear();
    // (Nothing mirrors the cube while it is being drawn into, ISSUES V48: the facades' shader had it bound all the
    // while, which WebGL refuses (a feedback loop: "GL_INVALID_OPERATION ... Feedback loop formed between Framebuffer
    // and active Texture"), so every wall and roof was dropped from the cube.)
    const map = STREET.map.value, k = STREET.k.value;
    if (CUBE_LIT) { STREET.map.value = null; STREET.k.value = 0; }
    // (The lights without their shadows for this pass: with the sun's two shadow maps in it every face drew a
    // "GL_INVALID_OPERATION: Mismatch between texture format and sampler type" (why was not found); the street in the
    // cube is lit as if all of it were in the sun, which a blurred reflection does not show.)
    const casting: THREE.Object3D[] = [];
    if (CUBE_LIT) for (const o of scene.children) if ((o as THREE.Light).isLight && o.castShadow) { o.castShadow = false; casting.push(o); }
    renderer.render(scene, this.rig.children[this.face] as THREE.Camera);
    for (const o of casting) o.castShadow = true;
    if (CUBE_LIT) { STREET.map.value = map; STREET.k.value = k; }
    renderer.setRenderTarget(target);
    renderer.shadowMap.autoUpdate = auto;
    this.face = (this.face + 1) % 6;
    STREET.k.value = 1;
  }
}
