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
  private readonly rig = new THREE.CubeCamera(1, 1600, this.target);
  private face = 0;

  constructor() {
    for (const c of this.rig.children) (c as THREE.Camera).layers.set(STREET_LAYER);
    STREET.map.value = this.target.texture;
  }

  /** Lets these objects (and everything under them) show in the reflection. */
  include(...roots: THREE.Object3D[]): void {
    for (const r of roots) r.traverse((o) => o.layers.enable(STREET_LAYER));
  }

  /** Renders the next face from where `camera` stands; the map is whole again every six frames. */
  step(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    this.rig.position.copy(camera.position);
    this.rig.updateMatrixWorld(true);
    const auto = renderer.shadowMap.autoUpdate, target = renderer.getRenderTarget();
    // (The sun's shadow map stays as it is: the main pass renders it afresh anyway.)
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target, this.face);
    renderer.clear();
    renderer.render(scene, this.rig.children[this.face] as THREE.Camera);
    renderer.setRenderTarget(target);
    renderer.shadowMap.autoUpdate = auto;
    this.face = (this.face + 1) % 6;
    STREET.k.value = 1;
  }
}
