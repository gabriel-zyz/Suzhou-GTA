import * as THREE from 'three';
import { PUDDLE, WET } from './weather';

// Grain on the flat street surfaces (docs/art-style.html, step 2): the asphalt and the concrete keep
// the colours ground.ts gives them, and a painted detail texture, laid in world metres from above,
// multiplies them by about 1 on average. Up close the asphalt shows its stones, fine cracks and oil;
// a second, much larger texture mottles it so the 4 m tile doesn't repeat visibly. Far off the
// mipmaps average out to the plain colour, as before. The road lines are worn the same way
// (wornPaint): their paint thins out where the tyres run, and the asphalt shows through.

type Ctx = CanvasRenderingContext2D;
type Rng = () => number;

function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable value noise, 0..1. */
function tileNoise(w: number, h: number, cells: number, r: Rng): Float32Array {
  const gx = Math.max(1, cells), gy = Math.max(1, Math.round((cells * h) / w));
  const lat = new Float32Array(gx * gy);
  for (let i = 0; i < lat.length; i++) lat[i] = r();
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = (y / h) * gy, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
    const r0 = (y0 % gy) * gx, r1 = ((y0 + 1) % gy) * gx;
    for (let x = 0; x < w; x++) {
      const fx = (x / w) * gx, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
      const c0 = x0 % gx, c1 = (x0 + 1) % gx;
      const a = lat[r0 + c0], b = lat[r0 + c1], c = lat[r1 + c0], d = lat[r1 + c1];
      out[y * w + x] = (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
    }
  }
  return out;
}

function fbm(w: number, h: number, r: Rng, base: number, octaves: number): Float32Array {
  const out = new Float32Array(w * h);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = tileNoise(w, h, base << o, r);
    for (let i = 0; i < out.length; i++) out[i] += n[i] * amp;
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function speckle(g: Ctx, S: number, r: Rng, n: number, colors: string[], size: [number, number], alpha: [number, number]): void {
  for (let i = 0; i < n; i++) {
    g.globalAlpha = alpha[0] + (alpha[1] - alpha[0]) * r();
    g.fillStyle = colors[(r() * colors.length) | 0];
    const s = size[0] + (size[1] - size[0]) * r();
    g.fillRect(r() * S, r() * S, s, s);
  }
  g.globalAlpha = 1;
}

/** Soft round stains; those over an edge are drawn again on the far side, so the texture still tiles. */
function blotch(g: Ctx, S: number, r: Rng, n: number, rgb: string, rad: [number, number], alpha: [number, number], stretch = 1): void {
  for (let i = 0; i < n; i++) {
    const x = r() * S, y = r() * S, R = rad[0] + (rad[1] - rad[0]) * r(), a = alpha[0] + (alpha[1] - alpha[0]) * r();
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        const cx = x + ox, cy = y + oy;
        if (cx + R * stretch < 0 || cx - R * stretch > S || cy + R < 0 || cy - R > S) continue;
        g.save();
        g.translate(cx, cy);
        g.scale(stretch, 1);
        const gr = g.createRadialGradient(0, 0, 0, 0, 0, R);
        gr.addColorStop(0, `rgba(${rgb},${a})`);
        gr.addColorStop(1, `rgba(${rgb},0)`);
        g.fillStyle = gr;
        g.fillRect(-R, -R, 2 * R, 2 * R);
        g.restore();
      }
    }
  }
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

/**
 * Turns a canvas painted over a flat `base` colour into a detail texture: each texel holds half its
 * linear brightness relative to the base (so 0.5 leaves the surface as it is), with `grain` per-pixel
 * noise on top. The base is the darkest road colour, so lighter surfaces get the same relative marks.
 */
function toDetail(g: Ctx, S: number, base: string, r: Rng, grain: number): THREE.DataTexture {
  const n = parseInt(base.slice(1), 16);
  const b = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => toLinear(c / 255));
  const src = g.getImageData(0, 0, S, S).data;
  const ratio = new Float32Array(S * S * 3), mean = [0, 0, 0];
  for (let p = 0; p < S * S; p++) {
    const k = 1 + (r() - 0.5) * 2 * grain;
    for (let c = 0; c < 3; c++) {
      const v = Math.min(2, (toLinear(src[p * 4 + c] / 255) / b[c]) * k);
      ratio[p * 3 + c] = v;
      mean[c] += v / (S * S);
    }
  }
  // Scaled so the average is exactly the base colour: from a distance the surface looks as it did.
  const data = new Uint8Array(S * S * 4);
  for (let p = 0; p < S * S; p++) {
    for (let c = 0; c < 3; c++) data[p * 4 + c] = Math.min(255, Math.round((ratio[p * 3 + c] / mean[c]) * 127.5));
    data[p * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

function canvas(S: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

const ASPHALT_BASE = '#3d3f43';

/** Asphalt, 4 m a tile: the stones in it, dark pores, a few hairline cracks and oil spots. */
function asphaltTexture(): THREE.DataTexture {
  const S = 256, [, g] = canvas(S), r = mulberry32(31);
  g.fillStyle = ASPHALT_BASE;
  g.fillRect(0, 0, S, S);
  const id = g.getImageData(0, 0, S, S), d = id.data, f = fbm(S, S, r, 3, 3);
  for (let p = 0, i = 0; p < f.length; p++, i += 4) {
    const k = 1 + (f[p] - 0.5) * 0.18;
    d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
  }
  g.putImageData(id, 0, 0);
  speckle(g, S, r, 2400, ['#a3a19b', '#8c8a85', '#b8b5ad'], [1, 1.7], [0.2, 0.55]);
  speckle(g, S, r, 1600, ['#1c1d1f', '#2a2b2e'], [1, 2], [0.3, 0.6]);
  g.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    let x = 20 + r() * (S - 40), y = 20 + r() * (S - 40), a = r() * Math.PI * 2;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 9; k++) {
      a += (r() - 0.5) * 1.3;
      x = Math.min(S - 2, Math.max(2, x + Math.cos(a) * 7));
      y = Math.min(S - 2, Math.max(2, y + Math.sin(a) * 7));
      g.lineTo(x, y);
    }
    g.strokeStyle = 'rgba(12,12,12,0.45)';
    g.lineWidth = 1;
    g.stroke();
  }
  blotch(g, S, r, 3, '5,5,5', [5, 12], [0.04, 0.08], 1.6);
  return toDetail(g, S, ASPHALT_BASE, r, 0.08);
}

/**
 * The large mottling over the asphalt, 61 m a tile (an odd size, so it never lines up with the
 * 4 m grain): resurfaced stretches a shade darker, sun-faded ones lighter, oil drips.
 */
function mottleTexture(): THREE.DataTexture {
  const S = 128, [, g] = canvas(S), r = mulberry32(37);
  g.fillStyle = ASPHALT_BASE;
  g.fillRect(0, 0, S, S);
  const id = g.getImageData(0, 0, S, S), d = id.data, f = fbm(S, S, r, 2, 3);
  for (let p = 0, i = 0; p < f.length; p++, i += 4) {
    const k = 1 + (f[p] - 0.5) * 0.22;
    d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
  }
  g.putImageData(id, 0, 0);
  blotch(g, S, r, 6, '20,20,22', [8, 20], [0.12, 0.2], 1.8);
  blotch(g, S, r, 4, '150,148,140', [10, 24], [0.05, 0.09], 1.4);
  blotch(g, S, r, 30, '5,5,5', [0.6, 1.6], [0.25, 0.45]);
  return toDetail(g, S, ASPHALT_BASE, r, 0);
}

/** Concrete and stone-flagged ground (footways, squares, bridge decks), 2 m a tile: fine grit and faint stains. */
function concreteTexture(): THREE.DataTexture {
  const S = 128, [, g] = canvas(S), r = mulberry32(41);
  const base = '#a59d8e';
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  const id = g.getImageData(0, 0, S, S), d = id.data, f = fbm(S, S, r, 3, 3);
  for (let p = 0, i = 0; p < f.length; p++, i += 4) {
    const k = 1 + (f[p] - 0.5) * 0.12;
    d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
  }
  g.putImageData(id, 0, 0);
  speckle(g, S, r, 900, ['#6e685e', '#5a554c'], [1, 1.5], [0.2, 0.45]);
  speckle(g, S, r, 500, ['#d4cfc4'], [1, 1.5], [0.2, 0.4]);
  blotch(g, S, r, 4, '70,64,54', [6, 16], [0.06, 0.1]);
  return toDetail(g, S, base, r, 0.05);
}

/** Road paint, 1 m a tile: alpha thins to almost nothing in worn patches. */
function paintTexture(): THREE.DataTexture {
  const S = 128, r = mulberry32(7), f = fbm(S, S, r, 4, 3);
  const data = new Uint8Array(S * S * 4);
  for (let p = 0, i = 0; p < f.length; p++, i += 4) {
    const a = Math.min(1, Math.max(0.1, 0.95 + (f[p] - 0.55) * 1.8 - (r() < 0.06 ? 0.5 : 0)));
    const k = Math.round((0.92 + r() * 0.08) * 255);
    data[i] = data[i + 1] = data[i + 2] = k;
    data[i + 3] = Math.round(a * 255);
  }
  const t = new THREE.DataTexture(data, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

let textures: { asphalt: THREE.DataTexture; mottle: THREE.DataTexture; concrete: THREE.DataTexture; paint: THREE.DataTexture } | null = null;
function shared(anisotropy: number) {
  if (!textures) {
    textures = { asphalt: asphaltTexture(), mottle: mottleTexture(), concrete: concreteTexture(), paint: paintTexture() };
    for (const t of Object.values(textures)) t.anisotropy = anisotropy;
  }
  return textures;
}

/** Passes the world-space ground position (x, z) to the fragment shader. */
function withGroundXZ(shader: THREE.WebGLProgramParametersWithUniforms, uniforms: string): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vGroundXZ;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vGroundXZ;\n${uniforms}`);
}

/** Asphalt grain and mottling (kind 'asphalt') or concrete grit ('concrete') on a flat ground material. */
export function groundDetail<T extends THREE.MeshLambertMaterial>(material: T, kind: 'asphalt' | 'concrete', anisotropy: number): T {
  const t = shared(anisotropy);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDetail = { value: kind === 'asphalt' ? t.asphalt : t.concrete };
    shader.uniforms.uMottle = { value: t.mottle };
    shader.uniforms.uWet = WET;
    shader.uniforms.uPuddle = PUDDLE;
    withGroundXZ(shader, `uniform sampler2D uDetail;
uniform sampler2D uMottle;
uniform float uWet;
uniform vec3 uPuddle;
float puddleHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float puddleNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(puddleHash(i), puddleHash(i + vec2(1.0, 0.0)), u.x), mix(puddleHash(i + vec2(0.0, 1.0)), puddleHash(i + vec2(1.0, 1.0)), u.x), u.y);
}`);
    const tile = kind === 'asphalt' ? '4.0' : '2.0';
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      diffuseColor.rgb *= texture2D(uDetail, vGroundXZ / ${tile}).rgb * 2.0;
      ${kind === 'asphalt' ? 'diffuseColor.rgb *= texture2D(uMottle, vGroundXZ / 61.0).rgb * 2.0;' : ''}
      // Wet (world/weather.ts, art-style「下雨」): three tenths darker; on the asphalt, standing water in the
      // low patches, a flat of the sky's colour (no highlight).
      float puddle = ${kind === 'asphalt' ? 'uWet * smoothstep(0.72, 0.78, puddleNoise(vGroundXZ / 5.0) * 0.65 + puddleNoise(vGroundXZ / 1.7 + 9.1) * 0.35)' : '0.0'};
      diffuseColor.rgb *= (1.0 - 0.3 * uWet) * (1.0 - 0.8 * puddle);`,
    ).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uPuddle * puddle * 0.55;')
      // (PBR tiers, ISSUES B94.) Dry asphalt matte; wet it shines, the standing water a mirror.
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.9, 0.35, uWet) * (1.0 - 0.75 * puddle);');
  };
  material.customProgramCacheKey = () => `ground-detail-${kind}`;
  return material;
}

/** Road lines worn thin in patches, the asphalt showing through (the material becomes transparent). */
export function wornPaint<T extends THREE.MeshLambertMaterial>(material: T, anisotropy: number): T {
  const t = shared(anisotropy);
  material.transparent = true;
  material.depthWrite = false;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPaint = { value: t.paint };
    shader.uniforms.uWet = WET;
    withGroundXZ(shader, 'uniform sampler2D uPaint;\nuniform float uWet;');
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      vec4 paintWear = texture2D(uPaint, vGroundXZ);
      diffuseColor.rgb *= paintWear.rgb;
      diffuseColor.rgb *= 1.0 - 0.2 * uWet;
      diffuseColor.a *= paintWear.a;`,
    ).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.7, 0.3, uWet);');
  };
  material.customProgramCacheKey = () => 'worn-paint';
  return material;
}
