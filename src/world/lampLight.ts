import * as THREE from 'three';
import type { LampHead } from './lampPools';
import { LAMPS } from './night';

const LAMPS_UNIFORM = LAMPS;

// The street lamps' light on what stands round them after dark (art-style「昼夜」: 路灯照亮路面和墙脚; ISSUES B124):
// the pools on the ground are quads (lampPools.ts), and the walls, the trees and the people near a lamp take its
// warm light from a map of the whole town seen from above, baked once from the lamps: how much light reaches
// each 2 m square, the walls reading it a little in front of themselves and less the higher up they are. No real
// lights (each would cost every material a pass). A knocked-down lamp's light goes from the map too.

/** Metres a texel. */
const RES = 2;
/** How far a lamp's light reaches along the ground and the walls (m), past its pool's radius. */
const SPREAD = 1.7, LEAST = 7;

/** The map and where it lies: x0, y0 (map metres) and 1 / its width and height in metres. Shared by the materials. */
export const LAMP_LIGHT = {
  map: { value: null as THREE.DataTexture | null },
  rect: { value: new THREE.Vector4(0, 0, 0, 0) },
};

/** The shader's part, for a material that has `lampW` (world position) and `lampN` (world normal): the light (0-1). */
export const LAMP_LIGHT_GLSL = `
uniform sampler2D uLampMap;
uniform vec4 uLampRect;
float lampLightAt(vec3 lampW, vec3 lampN) {
  // A little in front of the surface (a wall reads the street's light, not the inside of the house).
  vec2 p = vec2(lampW.x + lampN.x * 0.9, -(lampW.z + lampN.z * 0.9));
  vec2 uv = vec2((p.x - uLampRect.x) * uLampRect.z, (p.y - uLampRect.y) * uLampRect.w);
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
  // Strongest from the ground to about the lamp's head, gone by the third storey.
  return texture2D(uLampMap, uv).r * (1.0 - smoothstep(5.0, 11.0, lampW.y));
}`;

/** The warm light of the lamps (the pools' colour). */
export const LAMP_TINT = new THREE.Color('#ffc988');

export class LampLight {
  private readonly heads: LampHead[];
  private readonly out = new Set<string>();
  private readonly data: Uint8Array;
  private readonly w: number;
  private readonly h: number;
  private readonly x0: number;
  private readonly y0: number;
  private readonly texture: THREE.DataTexture;

  constructor(heads: LampHead[]) {
    this.heads = heads;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const h of heads) {
      const r = this.reach(h);
      x0 = Math.min(x0, h.x - r); x1 = Math.max(x1, h.x + r);
      y0 = Math.min(y0, h.y - r); y1 = Math.max(y1, h.y + r);
    }
    if (!heads.length) x0 = y0 = 0, x1 = y1 = RES;
    this.x0 = x0; this.y0 = y0;
    this.w = Math.ceil((x1 - x0) / RES) + 1;
    this.h = Math.ceil((y1 - y0) / RES) + 1;
    this.data = new Uint8Array(this.w * this.h);
    this.paint(0, 0, this.w, this.h);
    this.texture = new THREE.DataTexture(this.data, this.w, this.h, THREE.RedFormat, THREE.UnsignedByteType);
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
    LAMP_LIGHT.map.value = this.texture;
    LAMP_LIGHT.rect.value.set(x0, y0, 1 / (this.w * RES), 1 / (this.h * RES));
  }

  /** The whole map's size in bytes (one per texel). */
  get bytes(): number {
    return this.data.length;
  }

  /** How much light the map has at a map point (0-1), for the checks. */
  at(x: number, y: number): number {
    const i = Math.round((x - this.x0) / RES), j = Math.round((y - this.y0) / RES);
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? 0 : this.data[j * this.w + i] / 255;
  }

  /** A lamp knocked down (its light gone from the map) or stood up again (lampPools.ts setDown). */
  setDown(kind: 'lamp' | 'lantern', start: number, down: boolean): void {
    const key = `${kind}:${start}`;
    if (down === this.out.has(key)) return;
    if (down) this.out.add(key);
    else this.out.delete(key);
    const h = this.heads.find((o) => o.key === key);
    if (!h) return;
    const r = this.reach(h);
    this.paint(Math.floor((h.x - r - this.x0) / RES), Math.floor((h.y - r - this.y0) / RES), Math.ceil((h.x + r - this.x0) / RES) + 1, Math.ceil((h.y + r - this.y0) / RES) + 1);
    this.texture.needsUpdate = true;
  }

  private reach(h: LampHead): number {
    return Math.max(LEAST, h.r * SPREAD);
  }

  /** Paints the texels in [i0, i1) × [j0, j1) from the lamps that are up. */
  private paint(i0: number, j0: number, i1: number, j1: number): void {
    i0 = Math.max(0, i0); j0 = Math.max(0, j0); i1 = Math.min(this.w, i1); j1 = Math.min(this.h, j1);
    const acc = new Float32Array((i1 - i0) * (j1 - j0));
    const W = i1 - i0;
    for (const h of this.heads) {
      if (this.out.has(h.key)) continue;
      const r = this.reach(h);
      const a0 = Math.max(i0, Math.floor((h.x - r - this.x0) / RES)), a1 = Math.min(i1 - 1, Math.ceil((h.x + r - this.x0) / RES));
      const b0 = Math.max(j0, Math.floor((h.y - r - this.y0) / RES)), b1 = Math.min(j1 - 1, Math.ceil((h.y + r - this.y0) / RES));
      for (let j = b0; j <= b1; j++) {
        for (let i = a0; i <= a1; i++) {
          const d = Math.hypot(this.x0 + i * RES - h.x, this.y0 + j * RES - h.y);
          if (d >= r) continue;
          const v = (1 - d / r) ** 1.6;
          acc[(j - j0) * W + (i - i0)] += v;
        }
      }
    }
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) this.data[j * this.w + i] = Math.round(255 * Math.min(1, acc[(j - j0) * W + (i - i0)]));
  }
}

/**
 * Adds the lamps' light to a Lambert material's shader (inside its onBeforeCompile), from the fragment's position
 * got back from view space: the people, the trees (ISSUES B124). `k` how strongly at full strength.
 */
export function withLampLight(shader: THREE.WebGLProgramParametersWithUniforms, k: number): void {
  Object.assign(shader.uniforms, { uLamps: LAMPS_UNIFORM, uLampMap: LAMP_LIGHT.map, uLampRect: LAMP_LIGHT.rect, uLampTint: { value: LAMP_TINT } });
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nuniform float uLamps;\nuniform vec3 uLampTint;\n${LAMP_LIGHT_GLSL}`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      if (uLamps > 0.01) {
        // World position from view space (the view matrix's rotation is orthonormal: its transpose undoes it).
        vec3 lampW = cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz;
        totalEmissiveRadiance += diffuseColor.rgb * uLampTint * lampLightAt(lampW, vec3(0.0)) * uLamps * ${k.toFixed(2)};
      }`);
}
