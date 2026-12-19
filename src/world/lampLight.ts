import * as THREE from 'three';
import type { LampHead } from './lampPools';
import { LAMPS, NIGHT, SHOPS_OPEN } from './night';

const LAMPS_UNIFORM = LAMPS;

/**
 * The lamps' light on the ground, since 12-18 (ISSUES B270): a street of close-set lamps (观前街: 14 heads within 40 m)
 * sat at the ceiling from end to end, brighter than by day in the shade and with no pool to be seen under any one
 * head. Now a low even floor from all the lamps round (`base`), a pool under each head on top of it (`peak`, the
 * nearest head's alone, not the sum), and from sunset the ground takes the lamps' light only as the sky goes dark
 * (`dusk`: the share at NIGHT 0). `?rlamp=0`: as it was. Each also by its own parameter.
 */
const lampParams = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const LAMP_NEW = lampParams.get('rlamp') !== '0';
/** `?rnight=0`: the night before B274. */
const LAMP_NIGHT_OLD = lampParams.get('rnight') === '0';
/** `?rroadlamp=0`: the carriageways lit as in B274 (no channel of their own, street-lamp pools 0.75 and at most 9 m; B275). */
const ROAD_OLD = lampParams.get('rroadlamp') === '0';
const lampNum = (name: string, now: number, old: number) => (lampParams.has(name) ? Number(lampParams.get(name)) : LAMP_NEW ? now : old);
export const LAMP_KNOB = {
  /** The whole of the lamps' light on the ground, a multiplier (?rlampg). */
  g: lampNum('rlampg', 1, 1),
  /** The even floor where several lamps' spreads add up (?rlampbase; 0.42 as it was), the pool under a head on top (?rlamppeak; 0 as it was). */
  base: lampNum('rlampbase', LAMP_NIGHT_OLD ? 0.22 : 0.07, 0.42), peak: lampNum('rlamppeak', LAMP_NIGHT_OLD ? 0.25 : 0.5, 0),
  /**
   * The same two for a road's tall street lamp (B275): a main road is lit evenly from lamp to lamp (uniformity ≥ 0.4),
   * a lantern street is not. With the lanterns' 0.07 / 0.5 the carriageways of 景德路 and 十全街 came out darker than an
   * unlit lane. `?rlampbases`, `?rlamppeaks`; `?rnight=0` the lanterns' values, as before.
   */
  baseTall: lampParams.has('rlampbases') ? Number(lampParams.get('rlampbases')) : LAMP_NIGHT_OLD || !LAMP_NEW || ROAD_OLD ? NaN : 0.35,
  peakTall: lampParams.has('rlamppeaks') ? Number(lampParams.get('rlamppeaks')) : LAMP_NIGHT_OLD || !LAMP_NEW || ROAD_OLD ? NaN : 1.5,
  /**
   * How strongly the ground takes the map's light, in the shaders (?rlampgs; 1 as it was). Not in the map itself: the
   * map's floor between two lamps 24–36 m apart (≥ 0.1, check day-night) keeps its shape, the picture is dimmer.
   */
  // (0.45 with base 0.15 at first, B270 第一轮: the two cuts together took 人民路's asphalt under its double lamps from
  // 70 down to 42, darker than an unlit lane's paving; the floor alone is 0.22 now and the ground takes it whole.)
  gs: lampNum('rlampgs', 1, 1),
  /** The pool's radius under a head, as a share of the head's own pool radius (?rlampr), and never under 2.5 m or over 5 m. */
  r: lampNum('rlampr', LAMP_NIGHT_OLD ? 0.5 : 0.35, 0.5),
  /**
   * The same for a road's tall street lamp and a lantern by a main carriageway (?rlamprs; at most 14 m. B274 0.75 and at
   * most 9 m; B275 1.0: at 0.75 the pool of a lamp on the kerb stopped short of the middle of 十全街. 0.5 and at most
   * 5 m as it was with ?rnight=0).
   */
  rs: lampNum('rlamprs', LAMP_NIGHT_OLD ? 0.5 : ROAD_OLD ? 0.75 : 1.0, 0.5),
  /** The shopfronts' light on the ground, a multiplier (?rshopg). */
  shop: lampNum('rshopg', LAMP_NIGHT_OLD ? 0.4 : 0.3, 1),
  /** The share of the lamps' light the ground takes while the sky is still light (?rlampdusk; 1 as it was). */
  dusk: lampNum('rlampdusk', 0.3, 1),
  /** The painted pools' strength (lampPools.ts), a multiplier (?rpool). */
  pool: lampNum('rpool', LAMP_NIGHT_OLD ? 1 : 0.4, 1),
  /** The painted pools' damping where heads crowd together (lampPools.ts LampPools.crowd; ?rlampcrowd, 0 none). */
  crowd: lampNum('rlampcrowd', 1, 0),
  /** The lamps' light on walls and fronts, a multiplier (?rlampwall; B274). */
  wall: lampNum('rlampwall', LAMP_NIGHT_OLD ? 1 : 0.35, 1),
  /**
   * What reaches every surface by night even far from a lamp (LAMP_SCATTER: shopfronts, windows, headlamps, the clouds'
   * glow; ISSUES B125 0.12). `?rscatter`; `?rnight=0` and `?rlamp=0` as it was (B274).
   */
  scatter: lampNum('rscatter', LAMP_NIGHT_OLD ? 0.12 : 0.05, 0.12),
};

// The street lamps' light on what stands round them after dark (art-style「昼夜」: 路灯照亮路面和墙脚; ISSUES B124):
// the pools on the ground are quads (lampPools.ts), and the walls, the trees and the people near a lamp take its
// warm light from a map of the whole town seen from above, baked once from the lamps: how much light reaches
// each 2 m square, the walls reading it a little in front of themselves and less the higher up they are. No real
// lights (each would cost every material a pass). A knocked-down lamp's light goes from the map too.

/** Metres a texel. */
const RES = 2;
/**
 * The ground channel is kept at 1/GROUND_SCALE in the map and scaled back in `lampGroundAt` (B275): a tall street lamp's
 * pool on a main road's dark asphalt needs more than the lanterns' ceiling of 1. Values up to 1 come out as before.
 */
const GROUND_SCALE = 2;
/** How far a lamp's light reaches along the ground and the walls (m), past its pool's radius. */
const SPREAD = 1.7, LEAST = 7;
/**
 * The ground's own, wider spread (the map's second channel, ISSUES B125): real street lighting overlaps from lamp to
 * lamp (the dimmest point between two at least a third of the average), so the road 15 m from the nearest head
 * still takes some of it; the walls keep the tighter first channel.
 */
const GROUND_SPREAD = 2.9, GROUND_LEAST = 14;
/**
 * A street lamp's own (B275; with its floor and pool apart, TALL_APART): 10 m up, its light reaches farther along the
 * road and falls off more slowly, so two lamps 60 m apart (景德路's) still meet between them.
 */
const TALL_SPREAD = 3.4;

/**
 * The ground's light where several lamps' spreads add up: as summed up to GROUND_KNEE, then eased toward GROUND_FULL
 * and never past it. Summed and cut off at 1, a street with a lantern every ten metres (观前街: nine heads within
 * 40 m) read 1.00 from end to end and looked like day; eased, a lone lamp's spread between two heads is as it was.
 * (0.65 at first, B172: under a row of lamps the asphalt of 道前街 and 十全街 still came out paler than by day, the
 * night's exposure on top of it; 0.42 since B174.)
 */
const easeTo = (full: number) => {
  const knee = full * (0.3 / 0.42);
  return (sum: number): number => (sum <= knee ? sum : knee + (full - knee) * (1 - Math.exp(-(sum - knee) / (full - knee))));
};
export const groundShare = easeTo(LAMP_KNOB.base);
/** The tall street lamps' own floor and pool (B275; NaN: as the lanterns'). */
const TALL_BASE = Number.isNaN(LAMP_KNOB.baseTall) ? LAMP_KNOB.base : LAMP_KNOB.baseTall;
const TALL_PEAK = Number.isNaN(LAMP_KNOB.peakTall) ? LAMP_KNOB.peak : LAMP_KNOB.peakTall;
const groundShareTall = easeTo(TALL_BASE);
/** Kept apart only when either is set: `?rnight=0` and `?rlamp=0` sum both kinds together exactly as before. */
const TALL_APART = !Number.isNaN(LAMP_KNOB.baseTall) || !Number.isNaN(LAMP_KNOB.peakTall);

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
export const SHOP_GROUND = 0.9 * LAMP_KNOB.shop;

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
const float LAMP_SCATTER = ${LAMP_KNOB.scatter.toFixed(3)};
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
  return texture2D(uLampMap, uv).g * ${GROUND_SCALE.toFixed(1)} + foot;
}
// A carriageway's light (B275: the map's blue, the street lamps of a main road lighting its asphalt evenly).
float lampRoadAt(vec2 xz) {
  float foot = uFloodFoot.w > 0.0 ? uFloodFootK * (1.0 - smoothstep(uFloodFoot.z, uFloodFoot.w, distance(xz, uFloodFoot.xy))) : 0.0;
  vec2 uv = vec2((xz.x - uLampRect.x) * uLampRect.z, (-xz.y - uLampRect.y) * uLampRect.w);
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return foot;
  return texture2D(uLampMap, uv).b * ${GROUND_SCALE.toFixed(1)} + foot;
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
    this.data = new Uint8Array(this.w * this.h * 4);
    this.paint(0, 0, this.w, this.h);
    this.texture = new THREE.DataTexture(this.data, this.w, this.h, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
    LAMP_LIGHT.map.value = this.texture;
    LAMP_LIGHT.rect.value.set(x0, y0, 1 / (this.w * RES), 1 / (this.h * RES));
  }

  /** The whole map's size in bytes (four per texel: walls, ground, carriageway, unused). */
  get bytes(): number {
    return this.data.length;
  }

  /** How much light the map has at a map point (0-1), for the checks. */
  at(x: number, y: number): number {
    const i = Math.round((x - this.x0) / RES), j = Math.round((y - this.y0) / RES);
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? 0 : this.data[(j * this.w + i) * 4] / 255;
  }

  /** The ground's wider light at a map point (0-1), for the checks. */
  groundAt(x: number, y: number): number {
    const i = Math.round((x - this.x0) / RES), j = Math.round((y - this.y0) / RES);
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? 0 : (this.data[(j * this.w + i) * 4 + 1] / 255) * GROUND_SCALE;
  }

  /** A carriageway's light at a map point (B275; the map's third channel), for the checks. */
  roadAt(x: number, y: number): number {
    const i = Math.round((x - this.x0) / RES), j = Math.round((y - this.y0) / RES);
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? 0 : (this.data[(j * this.w + i) * 4 + 2] / 255) * GROUND_SCALE;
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
    return Math.max(GROUND_LEAST, h.r * (TALL_APART && (h.road || h.key.startsWith('lamp:')) ? TALL_SPREAD : GROUND_SPREAD));
  }

  /**
   * Paints the texels in [i0, i1) × [j0, j1) from the lamps that are up. Red: the walls' light. Green: the ground's, every
   * head as a lantern (one floor `base` for the sum, the nearest head's pool at `peak`). Blue (B275): a carriageway's, the
   * road's street lamps and the lanterns by a 大马路 with a floor and pool of their own, `baseTall`, `peakTall`, reaching
   * farther (TALL_SPREAD). Kept apart so the pale paving of 观前街 by 临顿路's lamps and the pavements take the lanterns'
   * light while the dark asphalt beside them is lit as a real main road is: with blue in green, the floor from the street
   * lamps' wide spread lit 观前街 at the spawn brighter than by day (105 against 100).
   */
  private paint(i0: number, j0: number, i1: number, j1: number): void {
    i0 = Math.max(0, i0); j0 = Math.max(0, j0); i1 = Math.min(this.w, i1); j1 = Math.min(this.h, j1);
    const n = (i1 - i0) * (j1 - j0);
    const acc = new Float32Array(n), wide = new Float32Array(n), peak = new Float32Array(n);
    const wideL = new Float32Array(n), peakL = new Float32Array(n), wideT = new Float32Array(n), peakT = new Float32Array(n);
    const W = i1 - i0;
    for (const h of this.heads) {
      if (this.out.has(h.key)) continue;
      const tall = h.key.startsWith('lamp:'), apart = (tall || !!h.road) && TALL_APART;
      // (B274: a road's tall lamp lights a wide pool, 8 m and more; the lanterns' 5 m stays. At 5 m for both, 人民路's
      // asphalt between its lamps came out darker than an unlit lane once the night's floor was taken down.)
      const r = this.reach(h), Rg = Math.max(GROUND_LEAST, h.r * GROUND_SPREAD), R = this.groundReach(h);
      const pr = tall || apart ? THREE.MathUtils.clamp(h.r * LAMP_KNOB.rs, 2.5, LAMP_NIGHT_OLD || !LAMP_NEW ? 5 : ROAD_OLD ? 9 : 14) : THREE.MathUtils.clamp(h.r * LAMP_KNOB.r, 2.5, 5);
      const a0 = Math.max(i0, Math.floor((h.x - R - this.x0) / RES)), a1 = Math.min(i1 - 1, Math.ceil((h.x + R - this.x0) / RES));
      const b0 = Math.max(j0, Math.floor((h.y - R - this.y0) / RES)), b1 = Math.min(j1 - 1, Math.ceil((h.y + R - this.y0) / RES));
      for (let j = b0; j <= b1; j++) {
        for (let i = a0; i <= a1; i++) {
          const d = Math.hypot(this.x0 + i * RES - h.x, this.y0 + j * RES - h.y);
          if (d >= R) continue;
          const at = (j - j0) * W + (i - i0);
          if (d < r) acc[at] += (1 - d / r) ** 1.6;
          // (The pool under the nearest head alone, and tighter than the walls' reach: summed, or as wide as `r`, a row
          // of lanterns ten metres apart was one bright band again, 观前街 12-18.)
          if (d < pr) {
            const near = (1 - d / pr) ** 2;
            if (near > peak[at]) peak[at] = near;
            const pk = apart ? peakT : peakL;
            if (near > pk[at]) pk[at] = near;
          }
          // Brightest under the head, falling off gently: about 0.15 left 15 m out from a street lamp.
          if (d < Rg) {
            const v = 0.75 * (1 - d / Rg) ** 1.4;
            wide[at] += v;
            if (!apart) wideL[at] += v;
          }
          if (apart) wideT[at] += 0.75 * (1 - d / R) ** 1.1;
        }
      }
    }
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i < i1; i++) {
        const at = (j - j0) * W + (i - i0), o = (j * this.w + i) * 4;
        this.data[o] = Math.round(255 * Math.min(1, acc[at]));
        const ground = Math.min(1, (groundShare(wide[at]) + LAMP_KNOB.peak * peak[at]) * LAMP_KNOB.g);
        this.data[o + 1] = Math.round((255 / GROUND_SCALE) * ground);
        const road = TALL_APART
          ? Math.min(GROUND_SCALE, (Math.max(groundShare(wideL[at]), groundShareTall(wideT[at])) + Math.max(LAMP_KNOB.peak * peakL[at], TALL_PEAK * peakT[at])) * LAMP_KNOB.g)
          : ground;
        this.data[o + 2] = Math.round((255 / GROUND_SCALE) * road);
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
/** The ground's share of the map's light by how dark the sky is (LAMP_KNOB.dusk; exactly LAMP_KNOB.gs at full night). GLSL, with `uSpillNight`. */
export const LAMP_DUSK_GLSL = `(${(LAMP_KNOB.gs * LAMP_KNOB.dusk).toFixed(3)} + ${(LAMP_KNOB.gs * (1 - LAMP_KNOB.dusk)).toFixed(3)} * uSpillNight)`;
/** The same in script (the painted pools). */
export const lampDusk = (): number => LAMP_KNOB.dusk + (1 - LAMP_KNOB.dusk) * NIGHT.value;
export function lampGroundUniforms(): Record<string, { value: unknown }> {
  return { uLamps: LAMPS_UNIFORM, uLampMap: LAMP_LIGHT.map, uLampRect: LAMP_LIGHT.rect, uLampTint: { value: LAMP_TINT }, ...shopLightUniforms() };
}
export const LAMP_GROUND_HEAD = `uniform float uLamps;\nuniform vec3 uLampTint;\n${LAMP_LIGHT_GLSL}`;
/** `road`: a carriageway (asphalt and the paint on it) takes the map's carriageway channel (B275, lampRoadAt). */
export const lampGroundLine = (k = LAMP_GROUND, road = false) =>
  `if (uLamps > 0.01) totalEmissiveRadiance += diffuseColor.rgb * uLampTint * (LAMP_SCATTER + ${road ? 'lampRoadAt' : 'lampGroundAt'}(vGroundXZ) * ${LAMP_DUSK_GLSL}) * uLamps * ${k.toFixed(3)};
  totalEmissiveRadiance += diffuseColor.rgb * uShopTint * shopGroundAt(vGroundXZ) * ${(SHOP_GROUND * k / LAMP_GROUND).toFixed(3)};`;
