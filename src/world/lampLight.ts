import * as THREE from 'three';
import type { LampHead } from './lampPools';
import { LAMPS, NIGHT, SHOPS_OPEN } from './night';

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
/**
 * The ground's own, wider spread (the map's second channel, ISSUES B125): real street lighting overlaps from lamp to
 * lamp (the dimmest point between two at least a third of the average), so the road 15 m from the nearest head
 * still takes some of it; the walls keep the tighter first channel.
 */
const GROUND_SPREAD = 2.9, GROUND_LEAST = 14;

/**
 * The ground's light where several lamps' spreads add up: as summed up to GROUND_KNEE, then eased toward GROUND_FULL
 * and never past it. Summed and cut off at 1, a street with a lantern every ten metres (观前街: nine heads within
 * 40 m) read 1.00 from end to end and looked like day; eased, a lone lamp's spread between two heads is as it was.
 * (0.65 at first, B172: under a row of lamps the asphalt of 道前街 and 十全街 still came out paler than by day, the
 * night's exposure on top of it; 0.42 since B174.)
 */
const GROUND_KNEE = 0.3, GROUND_FULL = 0.42;
export const groundShare = (sum: number): number =>
  sum <= GROUND_KNEE ? sum : GROUND_KNEE + (GROUND_FULL - GROUND_KNEE) * (1 - Math.exp(-(sum - GROUND_KNEE) / (GROUND_FULL - GROUND_KNEE)));

/** The map and where it lies: x0, y0 (map metres) and 1 / its width and height in metres. Shared by the materials. */
export const LAMP_LIGHT = {
  map: { value: null as THREE.DataTexture | null },
  rect: { value: new THREE.Vector4(0, 0, 0, 0) },
};

/**
 * The lit shopfronts' light on the ground before them (art-style「昼夜」: 店面整片亮; ISSUES B173): a second map of the
 * town from above, baked once from the shop signs (signs.ts signGlows: one a shopfront, with the way it faces). A
 * street with shops and no lamp near (平江路: none within 40 m) had nothing on its paving but the sky's light.
 */
export const SHOP_LIGHT = {
  map: { value: null as THREE.DataTexture | null },
  rect: { value: new THREE.Vector4(0, 0, 0, 0) },
};
/** The shops' light: a warm white, paler than the lamps'. */
export const SHOP_TINT = new THREE.Color('#ffe6c4');
/** How far out from the wall a shopfront's light reaches on the ground and past its ends (m), and its share at the wall. */
const SHOP_REACH = 7, SHOP_SIDE = 2.5, SHOP_PEAK = 0.9;
/** Several shopfronts' light added up eases toward this and never past it (as the lamps' GROUND_FULL). */
const SHOP_FULL = 0.75;
/** How strongly the ground takes the shops' light at full strength. */
export const SHOP_GROUND = 0.9;

/**
 * A floodlit landmark's foot (瑞光塔, ISSUES B196 第三轮): the ground and the paving within a few metres of its plinth
 * take a faint glow from the floodlights by night: x, z (world) of the middle, where it starts to fade and where it is
 * gone (m); w 0, none. Read in lampGroundAt, so every ground material has it with no pass of its own.
 */
export const FLOOD_FOOT = { value: new THREE.Vector4(0, 0, 0, 0) };
/**
 * How strongly at the plinth (as the lamps' ground channel: a lone lamp's pool is about 0.3); a uniform so 瑞光塔's
 * midnight legend (ISSUES B197, ruiguangLegend.ts) can dim it with the floodlights.
 */
export const FLOOD_FOOT_K = { value: 0.3 };

/** The shader's part, for a material that has `lampW` (world position) and `lampN` (world normal): the light (0-1). */
export const LAMP_LIGHT_GLSL = `
// What reaches the ground, the crowns and the people even far from a lamp: the shopfronts, the windows, the
// headlamps going by, the glow off the clouds (ISSUES B125).
const float LAMP_SCATTER = 0.12;
uniform sampler2D uLampMap;
uniform vec4 uLampRect;
float lampLightAt(vec3 lampW, vec3 lampN) {
  // A little in front of the surface (a wall reads the street's light, not the inside of the house).
  vec2 p = vec2(lampW.x + lampN.x * 0.9, -(lampW.z + lampN.z * 0.9));
  vec2 uv = vec2((p.x - uLampRect.x) * uLampRect.z, (p.y - uLampRect.y) * uLampRect.w);
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
  // Strongest from the ground to about the lamp's head, gone by the third storey.
  return texture2D(uLampMap, uv).r * (1.0 - smoothstep(5.0, 11.0, lampW.y));
}
uniform vec4 uFloodFoot;
uniform float uFloodFootK;
float lampGroundAt(vec2 xz) {
  // A floodlit landmark's foot (FLOOD_FOOT): the light off its plinth on the ground a few metres round, fading out.
  float foot = uFloodFoot.w > 0.0 ? uFloodFootK * (1.0 - smoothstep(uFloodFoot.z, uFloodFoot.w, distance(xz, uFloodFoot.xy))) : 0.0;
  vec2 uv = vec2((xz.x - uLampRect.x) * uLampRect.z, (-xz.y - uLampRect.y) * uLampRect.w);
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return foot;
  return texture2D(uLampMap, uv).g + foot;
}
// The lit shopfronts' light on the ground before them (SHOP_LIGHT), by how dark it is and the share of shops open.
uniform sampler2D uShopMap;
uniform vec4 uShopRect;
uniform vec3 uShopTint;
uniform float uSpillNight;
uniform float uSpillOpen;
float shopGroundAt(vec2 xz) {
  float k = uSpillNight * uSpillOpen;
  if (k < 0.01) return 0.0;
  vec2 uv = vec2((xz.x - uShopRect.x) * uShopRect.z, (-xz.y - uShopRect.y) * uShopRect.w);
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
  return texture2D(uShopMap, uv).r * k;
}`;

/** The uniforms `shopGroundAt` and the floodlit foot read, for every material that has LAMP_LIGHT_GLSL in its shader. */
export function shopLightUniforms(): Record<string, { value: unknown }> {
  return { uShopMap: SHOP_LIGHT.map, uShopRect: SHOP_LIGHT.rect, uShopTint: { value: SHOP_TINT }, uSpillNight: NIGHT, uSpillOpen: SHOPS_OPEN, uFloodFoot: FLOOD_FOOT, uFloodFootK: FLOOD_FOOT_K };
}

/** A shopfront for the shops' map: the middle of its sign on the wall, the way it faces (unit), its width (m). */
export interface ShopFront { x: number; y: number; nx: number; ny: number; w: number }

export class ShopLight {
  private readonly data: Uint8Array;
  private readonly w: number;
  private readonly h: number;
  private readonly x0: number;
  private readonly y0: number;

  constructor(fronts: ShopFront[]) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const f of fronts) {
      const r = f.w / 2 + SHOP_SIDE + SHOP_REACH;
      x0 = Math.min(x0, f.x - r); x1 = Math.max(x1, f.x + r);
      y0 = Math.min(y0, f.y - r); y1 = Math.max(y1, f.y + r);
    }
    if (!fronts.length) x0 = y0 = 0, x1 = y1 = RES;
    this.x0 = x0; this.y0 = y0;
    this.w = Math.ceil((x1 - x0) / RES) + 1;
    this.h = Math.ceil((y1 - y0) / RES) + 1;
    const acc = new Float32Array(this.w * this.h);
    for (const f of fronts) {
      const half = f.w / 2, r = half + SHOP_SIDE + SHOP_REACH;
      const a0 = Math.max(0, Math.floor((f.x - r - x0) / RES)), a1 = Math.min(this.w - 1, Math.ceil((f.x + r - x0) / RES));
      const b0 = Math.max(0, Math.floor((f.y - r - y0) / RES)), b1 = Math.min(this.h - 1, Math.ceil((f.y + r - y0) / RES));
      for (let j = b0; j <= b1; j++) {
        for (let i = a0; i <= a1; i++) {
          const dx = x0 + i * RES - f.x, dy = y0 + j * RES - f.y;
          // Out from the wall (a texel's width behind it still counts: the map is 2 m a texel) and along it.
          const out = dx * f.nx + dy * f.ny, along = Math.abs(dx * f.ny - dy * f.nx);
          if (out < -RES / 2 || out >= SHOP_REACH || along >= half + SHOP_SIDE) continue;
          const side = along <= half ? 1 : 1 - (along - half) / SHOP_SIDE;
          acc[j * this.w + i] += SHOP_PEAK * (1 - Math.max(0, out) / SHOP_REACH) ** 1.5 * side;
        }
      }
    }
    this.data = new Uint8Array(acc.length);
    for (let i = 0; i < acc.length; i++) this.data[i] = Math.round(255 * SHOP_FULL * (1 - Math.exp(-acc[i] / SHOP_FULL)));
    const texture = new THREE.DataTexture(this.data, this.w, this.h, THREE.RedFormat, THREE.UnsignedByteType);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    SHOP_LIGHT.map.value = texture;
    SHOP_LIGHT.rect.value.set(x0, y0, 1 / (this.w * RES), 1 / (this.h * RES));
  }

  /** The map's size in bytes (one per texel). */
  get bytes(): number {
    return this.data.length;
  }

  /** How much of the shops' light the map has at a map point (0-1), for the checks. */
  at(x: number, y: number): number {
    const i = Math.round((x - this.x0) / RES), j = Math.round((y - this.y0) / RES);
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? 0 : this.data[j * this.w + i] / 255;
  }
}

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
      const r = this.groundReach(h);
      x0 = Math.min(x0, h.x - r); x1 = Math.max(x1, h.x + r);
      y0 = Math.min(y0, h.y - r); y1 = Math.max(y1, h.y + r);
    }
    if (!heads.length) x0 = y0 = 0, x1 = y1 = RES;
    this.x0 = x0; this.y0 = y0;
    this.w = Math.ceil((x1 - x0) / RES) + 1;
    this.h = Math.ceil((y1 - y0) / RES) + 1;
    this.data = new Uint8Array(this.w * this.h * 2);
    this.paint(0, 0, this.w, this.h);
    this.texture = new THREE.DataTexture(this.data, this.w, this.h, THREE.RGFormat, THREE.UnsignedByteType);
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
    LAMP_LIGHT.map.value = this.texture;
    LAMP_LIGHT.rect.value.set(x0, y0, 1 / (this.w * RES), 1 / (this.h * RES));
  }

  /** The whole map's size in bytes (two per texel). */
  get bytes(): number {
    return this.data.length;
  }

  /** How much light the map has at a map point (0-1), for the checks. */
  at(x: number, y: number): number {
    const i = Math.round((x - this.x0) / RES), j = Math.round((y - this.y0) / RES);
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? 0 : this.data[(j * this.w + i) * 2] / 255;
  }

  /** The ground's wider light at a map point (0-1), for the checks. */
  groundAt(x: number, y: number): number {
    const i = Math.round((x - this.x0) / RES), j = Math.round((y - this.y0) / RES);
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? 0 : this.data[(j * this.w + i) * 2 + 1] / 255;
  }

  /** A lamp knocked down (its light gone from the map) or stood up again (lampPools.ts setDown). */
  setDown(kind: 'lamp' | 'lantern', start: number, down: boolean): void {
    const key = `${kind}:${start}`;
    if (down === this.out.has(key)) return;
    if (down) this.out.add(key);
    else this.out.delete(key);
    const h = this.heads.find((o) => o.key === key);
    if (!h) return;
    const r = this.groundReach(h);
    this.paint(Math.floor((h.x - r - this.x0) / RES), Math.floor((h.y - r - this.y0) / RES), Math.ceil((h.x + r - this.x0) / RES) + 1, Math.ceil((h.y + r - this.y0) / RES) + 1);
    this.texture.needsUpdate = true;
  }

  private reach(h: LampHead): number {
    return Math.max(LEAST, h.r * SPREAD);
  }

  private groundReach(h: LampHead): number {
    return Math.max(GROUND_LEAST, h.r * GROUND_SPREAD);
  }

  /** Paints the texels in [i0, i1) × [j0, j1) from the lamps that are up. */
  private paint(i0: number, j0: number, i1: number, j1: number): void {
    i0 = Math.max(0, i0); j0 = Math.max(0, j0); i1 = Math.min(this.w, i1); j1 = Math.min(this.h, j1);
    const acc = new Float32Array((i1 - i0) * (j1 - j0)), wide = new Float32Array(acc.length);
    const W = i1 - i0;
    for (const h of this.heads) {
      if (this.out.has(h.key)) continue;
      const r = this.reach(h), R = this.groundReach(h);
      const a0 = Math.max(i0, Math.floor((h.x - R - this.x0) / RES)), a1 = Math.min(i1 - 1, Math.ceil((h.x + R - this.x0) / RES));
      const b0 = Math.max(j0, Math.floor((h.y - R - this.y0) / RES)), b1 = Math.min(j1 - 1, Math.ceil((h.y + R - this.y0) / RES));
      for (let j = b0; j <= b1; j++) {
        for (let i = a0; i <= a1; i++) {
          const d = Math.hypot(this.x0 + i * RES - h.x, this.y0 + j * RES - h.y);
          if (d >= R) continue;
          const at = (j - j0) * W + (i - i0);
          if (d < r) acc[at] += (1 - d / r) ** 1.6;
          // Brightest under the head, falling off gently: about 0.15 left 15 m out from a street lamp.
          wide[at] += 0.75 * (1 - d / R) ** 1.4;
        }
      }
    }
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i < i1; i++) {
        const at = (j - j0) * W + (i - i0), o = (j * this.w + i) * 2;
        this.data[o] = Math.round(255 * Math.min(1, acc[at]));
        this.data[o + 1] = Math.round(255 * groundShare(wide[at]));
      }
    }
  }
}

/**
 * Adds the lamps' light to a Lambert material's shader (inside its onBeforeCompile), from the fragment's position
 * got back from view space: the people, the trees (ISSUES B124). `k` how strongly at full strength; `lit` the share
 * of a lamp's own light taken on top of the town's scattered light (the crowns: half, B174).
 */
export function withLampLight(shader: THREE.WebGLProgramParametersWithUniforms, k: number, lit = 1): void {
  Object.assign(shader.uniforms, { uLamps: LAMPS_UNIFORM, uLampMap: LAMP_LIGHT.map, uLampRect: LAMP_LIGHT.rect, uLampTint: { value: LAMP_TINT } }, shopLightUniforms());
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nuniform float uLamps;\nuniform vec3 uLampTint;\n${LAMP_LIGHT_GLSL}`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      if (uLamps > 0.01) {
        // World position from view space (the view matrix's rotation is orthonormal: its transpose undoes it).
        vec3 lampW = cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz;
        // (With the town's scattered light everywhere, ISSUES B125: crowns and people away from any lamp were black.)
        totalEmissiveRadiance += diffuseColor.rgb * uLampTint * (LAMP_SCATTER + lampLightAt(lampW, vec3(0.0)) * ${lit.toFixed(2)}) * uLamps * ${k.toFixed(2)};
      }`);
}

/**
 * The lamps' light on the ground itself (ISSUES B125), for a flat ground material that has `vGroundXZ` (world x, z):
 * the uniforms to add and the line for after `emissivemap_fragment`. Between the pools (lampPools.ts) the road
 * still takes the lamps' spread light, as a real street does, not only the bright disc under each head.
 */
export const LAMP_GROUND = 0.9;
export function lampGroundUniforms(): Record<string, { value: unknown }> {
  return { uLamps: LAMPS_UNIFORM, uLampMap: LAMP_LIGHT.map, uLampRect: LAMP_LIGHT.rect, uLampTint: { value: LAMP_TINT }, ...shopLightUniforms() };
}
export const LAMP_GROUND_HEAD = `uniform float uLamps;\nuniform vec3 uLampTint;\n${LAMP_LIGHT_GLSL}`;
export const lampGroundLine = (k = LAMP_GROUND) =>
  `if (uLamps > 0.01) totalEmissiveRadiance += diffuseColor.rgb * uLampTint * (LAMP_SCATTER + lampGroundAt(vGroundXZ)) * uLamps * ${k.toFixed(2)};
  totalEmissiveRadiance += diffuseColor.rgb * uShopTint * shopGroundAt(vGroundXZ) * ${(SHOP_GROUND * k / LAMP_GROUND).toFixed(2)};`;
