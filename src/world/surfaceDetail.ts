import * as THREE from 'three';
import { PUDDLE, RAIN, WET } from './weather';
import { PBR, STREET } from './shading';
import { FX, FX_TIME, RAIN_RIPPLE_GLSL, WATER_KNOB } from './waterFx';
import { LAMP_GROUND_HEAD, lampGroundLine, lampGroundUniforms } from './lampLight';
import { BUILD_FX, BUILD_KNOB } from './buildLook';
import { SCAN, SCANS, SCAN_GLSL, scan } from './realScans';
import { LAWN_GLSL, REAL_GREENS } from './realGreens';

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

const ASPHALT_BASE = '#55585c';

/**
 * Asphalt, 4 m a tile at 128 px/m (ISSUES B95; was 256 px with 2400 pale stones that read as salt up
 * close): the stones in it faint and fine, dark pores, two hairline cracks and oil spots. The tile
 * is laid stochastically (groundDetail), so the cracks don't repeat every 4 m down the road.
 */
function asphaltTexture(): THREE.DataTexture {
  const S = 512, [, g] = canvas(S), r = mulberry32(31);
  g.fillStyle = ASPHALT_BASE;
  g.fillRect(0, 0, S, S);
  const id = g.getImageData(0, 0, S, S), d = id.data, f = fbm(S, S, r, 3, 3);
  for (let p = 0, i = 0; p < f.length; p++, i += 4) {
    const k = 1 + (f[p] - 0.5) * 0.18;
    d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
  }
  g.putImageData(id, 0, 0);
  speckle(g, S, r, 6000, ['#7a7975', '#8c8a85', '#6e6d69'], [1, 1.4], [0.08, 0.25]);
  speckle(g, S, r, 4000, ['#2a2b2e', '#3a3b3e'], [1, 2], [0.15, 0.35]);
  g.lineCap = 'round';
  for (let i = 0; i < 2; i++) {
    let x = 20 + r() * (S - 40), y = 20 + r() * (S - 40), a = r() * Math.PI * 2;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 9; k++) {
      a += (r() - 0.5) * 1.3;
      x = Math.min(S - 2, Math.max(2, x + Math.cos(a) * 14));
      y = Math.min(S - 2, Math.max(2, y + Math.sin(a) * 14));
      g.lineTo(x, y);
    }
    g.strokeStyle = 'rgba(12,12,12,0.2)';
    g.lineWidth = 1;
    g.stroke();
  }
  blotch(g, S, r, 3, '5,5,5', [10, 24], [0.04, 0.08], 1.6);
  return toDetail(g, S, ASPHALT_BASE, r, 0.05);
}

/**
 * The large mottling over the asphalt, 61 m a tile (an odd size, so it never lines up with the
 * 4 m grain): resurfaced stretches a shade darker, sun-faded ones lighter, oil drips.
 */
function mottleTexture(): THREE.DataTexture {
  // (512 px over 61 m, 8 px/m: enough for the patches' sealed edges to read as lines; ISSUES B102.)
  const S = 512, [, g] = canvas(S), r = mulberry32(37);
  g.fillStyle = ASPHALT_BASE;
  g.fillRect(0, 0, S, S);
  const id = g.getImageData(0, 0, S, S), d = id.data, f = fbm(S, S, r, 2, 3);
  for (let p = 0, i = 0; p < f.length; p++, i += 4) {
    const k = 1 + (f[p] - 0.5) * 0.22;
    d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
  }
  g.putImageData(id, 0, 0);
  blotch(g, S, r, 6, '20,20,22', [32, 80], [0.12, 0.2], 1.8);
  blotch(g, S, r, 4, '150,148,140', [40, 96], [0.05, 0.09], 1.4);
  blotch(g, S, r, 30, '5,5,5', [2.4, 6.4], [0.25, 0.45]);
  // Resurfaced patches (art-style「路面上的小东西」补丁和灌缝; ISSUES B102): a few irregular pieces of fresh, darker asphalt
  // 2-5 m across, a dark line of sealant round each; and a few sealed cracks wandering on their own.
  for (let i = 0; i < 4; i++) {
    const cx = 40 + r() * (S - 80), cy = 40 + r() * (S - 80), rx = 9 + r() * 14, ry = 7 + r() * 12, a0 = r() * Math.PI;
    // (Saw-cut, as the road gangs cut them: a rectangle rx × ry turned a0, its corners a little off square. The rounded
    // blobs before (B165, which in turn were black octagons, R80 ①) read as an oval decal stuck on 人民路 at 观前街's
    // west mouth, judges b227, and 专诸巷's「椭圆暗影」. The 8 draws of r each as before, so the rest of the tile is as it was.)
    const q: number[] = [];
    for (let k = 0; k < 8; k++) q.push(0.8 + r() * 0.4);
    const corner = (sx: number, sy: number, k: number): [number, number] => {
      const px = sx * rx * (0.95 + (q[k] - 1) * 0.15), py = sy * ry * (0.95 + (q[k + 1] - 1) * 0.15);
      return [cx + px * Math.cos(a0) - py * Math.sin(a0), cy + px * Math.sin(a0) + py * Math.cos(a0)];
    };
    const pts = [corner(-1, -1, 0), corner(1, -1, 2), corner(1, 1, 4), corner(-1, 1, 6)];
    g.beginPath();
    g.moveTo(...pts[0]);
    for (let k = 1; k < 4; k++) g.lineTo(...pts[k]);
    g.closePath();
    // (Fill and edge fainter than the blobs': the rectangle at 0.3, then 0.16, still read as a dark slab at 观前街's west mouth, blind look b228.)
    g.fillStyle = 'rgba(40,41,43,0.09)';
    g.fill();
    g.strokeStyle = 'rgba(14,14,14,0.22)';
    g.lineWidth = 1.6;
    g.lineJoin = 'miter';
    g.stroke();
  }
  g.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    let x = 20 + r() * (S - 40), y = 20 + r() * (S - 40), a = r() * Math.PI * 2;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 10; k++) {
      a += (r() - 0.5) * 1.1;
      x = Math.min(S - 4, Math.max(4, x + Math.cos(a) * 11));
      y = Math.min(S - 4, Math.max(4, y + Math.sin(a) * 11));
      g.lineTo(x, y);
    }
    g.strokeStyle = 'rgba(8,8,8,0.45)';
    g.lineWidth = 1.8;
    g.stroke();
  }
  return toDetail(g, S, ASPHALT_BASE, r, 0);
}

/**
 * Render and brick up close, 1 m a tile (ISSUES B100): a trowelled grain and fine pits, nothing with a grid of its own
 * (the atlas draws the joints), the average 1 so the wall's colour holds from afar. Sampled by the metre on the
 * wall (buildings.ts applyFacadeShader), finer or coarser by the kind of wall.
 */
let wallDetail: THREE.DataTexture | null = null;
export function wallDetailTexture(anisotropy: number): THREE.DataTexture {
  if (wallDetail) return wallDetail;
  const S = 256, [, g] = canvas(S), r = mulberry32(61);
  const base = '#a0a0a0';
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  const id = g.getImageData(0, 0, S, S), d = id.data, f = fbm(S, S, r, 4, 3);
  for (let p = 0, i = 0; p < f.length; p++, i += 4) {
    const k = 1 + (f[p] - 0.5) * 0.3;
    d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
  }
  g.putImageData(id, 0, 0);
  speckle(g, S, r, 2600, ['#7a7a7a', '#8a8a8a'], [1, 2], [0.15, 0.4]);
  speckle(g, S, r, 1400, ['#c4c4c4'], [1, 1.5], [0.12, 0.3]);
  blotch(g, S, r, 6, '110,110,110', [10, 28], [0.05, 0.1], 1.3);
  wallDetail = toDetail(g, S, base, r, 0.06);
  wallDetail.anisotropy = anisotropy;
  return wallDetail;
}

/**
 * Lawn, 2 m a tile (ISSUES B100): the blades 2-6 cm, in three greens, and 30-60 cm patches of mown or worn grass a
 * little lighter or darker; the average the lawn's own colour (ground.ts COLORS.park), so from afar it is as it was.
 */
function grassTexture(): THREE.DataTexture {
  const S = 256, [, g] = canvas(S), r = mulberry32(53);
  const base = '#7c9763';
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  const id = g.getImageData(0, 0, S, S), d = id.data, f = fbm(S, S, r, 3, 2);
  for (let p = 0, i = 0; p < f.length; p++, i += 4) {
    const k = 1 + (f[p] - 0.5) * 0.24;
    d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
  }
  g.putImageData(id, 0, 0);
  g.lineCap = 'round';
  for (const [color, n] of [['#5f7a48', 2200], ['#93ad72', 1800], ['#6f8b58', 2000]] as const) {
    g.strokeStyle = color;
    for (let i = 0; i < n; i++) {
      const x = r() * S, y = r() * S, len = 3 + r() * 5, a = -Math.PI / 2 + (r() - 0.5) * 1.2;
      g.globalAlpha = 0.35 + r() * 0.4;
      g.lineWidth = 1 + r() * 0.6;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      g.stroke();
    }
  }
  g.globalAlpha = 1;
  blotch(g, S, r, 5, '70,90,50', [14, 30], [0.08, 0.14], 1.5);
  return toDetail(g, S, base, r, 0.05);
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

const LOT_BASE = '#9d9788';

/**
 * Bare ground (the plane under everything, ground.ts COLORS.ground; ISSUES B168): a yard of old compacted sand and
 * gravel, 3.7 m a tile at 69 px/m, laid stochastically as the asphalt is. Small stones dark and pale with a lit top and
 * a shadow under, a few hairline cracks, darker earth and paler dust in patches, a little grime; on average the
 * ground's own colour.
 */
function lotTexture(): THREE.DataTexture {
  const S = 256, [, g] = canvas(S), r = mulberry32(71);
  g.fillStyle = LOT_BASE;
  g.fillRect(0, 0, S, S);
  const id = g.getImageData(0, 0, S, S), d = id.data, f = fbm(S, S, r, 3, 3);
  for (let p = 0, i = 0; p < f.length; p++, i += 4) {
    const k = 1 + (f[p] - 0.5) * 0.16;
    d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
  }
  g.putImageData(id, 0, 0);
  blotch(g, S, r, 5, '96,86,70', [14, 36], [0.08, 0.14], 1.3);
  blotch(g, S, r, 4, '204,198,184', [16, 40], [0.06, 0.1]);
  speckle(g, S, r, 2600, ['#6a655b', '#5b564d', '#77716a'], [1, 2.2], [0.25, 0.55]);
  speckle(g, S, r, 1600, ['#c8c2b4', '#d6d0c2', '#b5ae9f'], [1, 2.4], [0.25, 0.5]);
  // Bigger stones, 3-6 cm: a shadow under each (south, the sun's side being up the tile), the stone, its lit top.
  for (let i = 0; i < 90; i++) {
    const x = 3 + r() * (S - 6), y = 3 + r() * (S - 6), w = 1.2 + r() * 1.8, h = w * (0.6 + r() * 0.4), a = r() * Math.PI;
    const tone = r() < 0.5 ? ['#a49c8c', '#bdb6a6'] : ['#7c766b', '#938c80'];
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.fillStyle = 'rgba(60,55,47,0.35)';
    g.beginPath(); g.ellipse(0.6, 0.9, w, h, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = tone[0];
    g.beginPath(); g.ellipse(0, 0, w, h, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = tone[1];
    g.beginPath(); g.ellipse(-w * 0.25, -h * 0.3, w * 0.5, h * 0.45, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  g.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    let x = 20 + r() * (S - 40), y = 20 + r() * (S - 40), a = r() * Math.PI * 2;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 8; k++) {
      a += (r() - 0.5) * 1.4;
      x = Math.min(S - 2, Math.max(2, x + Math.cos(a) * 9));
      y = Math.min(S - 2, Math.max(2, y + Math.sin(a) * 9));
      g.lineTo(x, y);
    }
    g.strokeStyle = 'rgba(48,44,38,0.28)';
    g.lineWidth = 1;
    g.stroke();
  }
  blotch(g, S, r, 3, '32,30,27', [4, 9], [0.1, 0.18]);
  return toDetail(g, S, LOT_BASE, r, 0.05);
}

/** The bare ground's large patches, 37 m a tile: trodden earth a shade darker and browner, dust paler, faint ruts. */
function lotMottleTexture(): THREE.DataTexture {
  const S = 256, [, g] = canvas(S), r = mulberry32(73);
  g.fillStyle = LOT_BASE;
  g.fillRect(0, 0, S, S);
  const id = g.getImageData(0, 0, S, S), d = id.data, f = fbm(S, S, r, 2, 4);
  for (let p = 0, i = 0; p < f.length; p++, i += 4) {
    const k = 1 + (f[p] - 0.5) * 0.2;
    d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
  }
  g.putImageData(id, 0, 0);
  blotch(g, S, r, 6, '112,100,80', [20, 50], [0.08, 0.15], 1.5);
  blotch(g, S, r, 5, '192,186,172', [24, 60], [0.06, 0.1], 1.3);
  blotch(g, S, r, 3, '82,76,66', [5, 9], [0.06, 0.1], 5);
  return toDetail(g, S, LOT_BASE, r, 0);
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

let textures: { asphalt: THREE.DataTexture; mottle: THREE.DataTexture; concrete: THREE.DataTexture; grass: THREE.DataTexture; paint: THREE.DataTexture; lot: THREE.DataTexture; lotMottle: THREE.DataTexture } | null = null;
function shared(anisotropy: number) {
  if (!textures) {
    textures = { asphalt: asphaltTexture(), mottle: mottleTexture(), concrete: concreteTexture(), grass: grassTexture(), paint: paintTexture(), lot: lotTexture(), lotMottle: lotMottleTexture() };
    for (const t of Object.values(textures)) t.anisotropy = anisotropy;
  }
  return textures;
}

/** Passes the world-space ground position (x, z) to the fragment shader; with `lanes`, the ribbon's lane coordinates too (meshBuilder addRibbon). */
function withGroundXZ(shader: THREE.WebGLProgramParametersWithUniforms, uniforms: string, lanes = false): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nvarying vec2 vGroundXZ;${lanes ? '\nattribute vec2 aFUV;\nvarying vec2 vLane;' : ''}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\nvGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;${lanes ? '\nvLane = aFUV;' : ''}`);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vGroundXZ;${lanes ? '\nvarying vec2 vLane;' : ''}\n${uniforms}`);
}

/**
 * Asphalt grain and mottling (kind 'asphalt'), concrete grit ('concrete'), lawn ('grass') or the bare ground's sand and
 * gravel ('lot', ISSUES B168) on a flat ground material.
 */
export function groundDetail<T extends THREE.MeshLambertMaterial>(material: T, kind: 'asphalt' | 'concrete' | 'grass' | 'lot', anisotropy: number): T {
  const t = shared(anisotropy);
  // ?real=1 (world/realScans.ts, ISSUES B192): the lawns, the bare ground and the concrete take a scanned grain in
  // place of the painted one (scanned grass, sandy gravel, worn concrete), laid turned and shifted tile by tile; the
  // surface's colour stays its own. The lawns are also a little yellower or bluer in patches some metres across,
  // mown and worn as a lawn is, not one green.
  const scanned = SCANS && kind !== 'asphalt' ? (kind === 'grass' ? 'grass' : kind === 'lot' ? 'sand' : 'concrete') : null;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDetail = scanned ? scan(scanned, anisotropy) : { value: kind === 'asphalt' ? t.asphalt : kind === 'grass' ? t.grass : kind === 'lot' ? t.lot : t.concrete };
    shader.uniforms.uMottle = { value: kind === 'lot' ? t.lotMottle : t.mottle };
    shader.uniforms.uWet = WET;
    shader.uniforms.uPuddle = PUDDLE;
    Object.assign(shader.uniforms, lampGroundUniforms());
    Object.assign(shader.uniforms, { uStreet: STREET.map, uStreetK: STREET.k, uFxPuddle: FX.puddle, uFxWet: FX.wetcube, uFxRings: FX.rings, uRain: RAIN, uFxTime: FX_TIME, uBuildFx: BUILD_FX });
    withGroundXZ(shader, `${LAMP_GROUND_HEAD}
uniform sampler2D uDetail;
uniform sampler2D uMottle;
uniform float uWet;
uniform vec3 uPuddle;
uniform samplerCube uStreet;
uniform float uStreetK, uFxPuddle, uFxWet, uFxRings, uRain, uFxTime, uBuildFx;
${RAIN_RIPPLE_GLSL}${scanned ? SCAN_GLSL : ''}${scanned === 'grass' && REAL_GREENS ? LAWN_GLSL : ''}
float puddleHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// The grain tile laid with a random turn and shift in every cell, the cells blended across a band
// either side of their edges (ISSUES B95): the cracks and stones no longer repeat every tile.
// (The screen-space derivatives are turned with the cell, or the anisotropic filter smears along the wrong
// axis and the road shows a moiré of horizontal lines.)
vec2 grainRot(float k, vec2 v) { return k < 1.0 ? v : k < 2.0 ? vec2(-v.y, v.x) : k < 3.0 ? -v : vec2(v.y, -v.x); }
vec3 grainSample(sampler2D tex, vec2 q, vec2 cell, vec2 dx, vec2 dy) {
  float k = floor(puddleHash(cell + 0.5) * 4.0);
  vec2 f = q - cell;
  f = k < 1.0 ? f : k < 2.0 ? vec2(1.0 - f.y, f.x) : k < 3.0 ? vec2(1.0 - f.x, 1.0 - f.y) : vec2(f.y, 1.0 - f.x);
  f += vec2(puddleHash(cell + 3.1), puddleHash(cell + 7.3));
  return textureGrad(tex, f, grainRot(k, dx), grainRot(k, dy)).rgb;
}
vec3 grainAt(sampler2D tex, vec2 q) {
  vec2 cell = floor(q), f = q - cell, dx = dFdx(q), dy = dFdy(q);
  vec2 d = min(f, 1.0 - f), nb = vec2(f.x < 0.5 ? -1.0 : 1.0, f.y < 0.5 ? -1.0 : 1.0);
  vec3 c = grainSample(tex, q, cell, dx, dy);
  float wx = 1.0 - smoothstep(0.0, 0.2, d.x), wy = 1.0 - smoothstep(0.0, 0.2, d.y);
  if (wx > 0.0) c = mix(c, grainSample(tex, q, cell + vec2(nb.x, 0.0), dx, dy), wx * 0.5);
  if (wy > 0.0) c = mix(c, grainSample(tex, q, cell + vec2(0.0, nb.y), dx, dy), wy * 0.5);
  return c;
}
float puddleNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(puddleHash(i), puddleHash(i + vec2(1.0, 0.0)), u.x), mix(puddleHash(i + vec2(0.0, 1.0)), puddleHash(i + vec2(1.0, 1.0)), u.x), u.y);
}`, kind === 'asphalt');
    const tile = kind === 'asphalt' ? '4.0' : '2.0';
    // The bare ground's grain and patches fade to its plain colour where a pixel covers 15-45 cm, and its patches beyond
    // 200-260 m from the eye (ISSUES B168): far off and from straight above (the top-down check's 25 cm pixels from
    // 300 m up, surfaceDiff.mjs drawnKind) it is the colour it always was.
    const lotFade = `
      float lotNear = 1.0 - smoothstep(0.15, 0.45, fwidth(vGroundXZ.x) + fwidth(vGroundXZ.y));
      float lotFar = 1.0 - smoothstep(200.0, 260.0, length(vViewPosition));
      grainRgb = mix(vec3(1.0), grainRgb, lotNear);`;
    // Wheel tracks (ISSUES B101): on a road with marked lanes (vLane: how far across, the lane width; a negative width
    // for one lane each way inside the non-motor lanes) the two tyre paths 0.8 m either side of each lane's middle,
    // worn a shade darker and a little smoother, patchily along the road (the mottle); darker still wet.
    const tracks = `
      float trackK = 0.0;
      float laneW = abs(vLane.y);
      if (laneW > 2.4) {
        float ax = abs(vLane.x);
        float lx = vLane.y < 0.0 ? ax : mod(ax, laneW);
        float c = laneW * 0.5;
        float t = min(abs(lx - (c - 0.8)), abs(lx - (c + 0.8)));
        trackK = exp(-t * t / 0.07) * (vLane.y < 0.0 && ax > laneW ? 0.0 : 1.0);
        trackK *= clamp(texture2D(uMottle, vGroundXZ / 23.0 + 0.37).g * 2.0 - 0.2, 0.3, 1.2);
        // (0.11 until B272: the tyre paths hardly showed; ?rroadwear=0 as before.)
        diffuseColor.rgb *= 1.0 - ${(0.11 * (1 + 0.8 * Math.min(BUILD_KNOB.roadWear, 1.5))).toFixed(3)} * trackK * (1.0 + 0.6 * uWet);
      }`;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      vec3 grainRgb = ${scanned ? `scanGrain(uDetail, vGroundXZ / ${SCAN[scanned].m.toFixed(2)})` : kind === 'asphalt' ? 'grainAt(uDetail, vGroundXZ / 4.0)' : kind === 'lot' ? 'grainAt(uDetail, vGroundXZ / 3.7)' : `texture2D(uDetail, vGroundXZ / ${tile}).rgb`} * 2.0;
      ${scanned === 'grass' ? (REAL_GREENS ? `{
        // (Layer 3, world/realGreens.ts: the scan's grain strong underfoot and fading with distance, not the same
        // speckle near and far; the patches a lawn has, mown, dry and trodden, which the grass standing on it shares.)
        float lawnFar = smoothstep(3.0, 30.0, length(vViewPosition));
        grainRgb = mix(vec3(1.0), grainRgb, 0.75 - 0.5 * lawnFar);
        // (Where the standing grass has thinned out and gone, the lawn keeps a mottle of its tufts' size and
        // contrast, light tips and dark roots, so it doesn't go to flat paint at forty metres.)
        grainRgb *= 1.0 + lawnFar * (0.34 * (scanNoise(vGroundXZ / 0.33 + 3.0) - 0.5) + 0.22 * (scanNoise(vGroundXZ / 0.11 + 9.0) - 0.5));
        float lawnBare;
        grainRgb *= lawnPatch(vGroundXZ, lawnBare);
      }` : `{
        float lawnA = scanNoise(vGroundXZ / 5.3 + 11.0) * 0.6 + scanNoise(vGroundXZ / 1.9 + 4.0) * 0.4;
        float lawnB = scanNoise(vGroundXZ / 13.0 + 2.0);
        // (About 1 on average, as the grain is: the lawn's colour from afar stays its own.)
        grainRgb *= mix(vec3(1.12, 1.03, 0.84), vec3(0.88, 0.97, 1.16), smoothstep(0.25, 0.75, lawnA)) * (0.76 + 0.48 * lawnB);
      }`) : ''}
      ${kind === 'lot' ? lotFade : ''}
      // The grain's own relief (ISSUES B102): the pale stones stand up out of the binder, the grass blades out of the
      // thatch; its brightness is the height, which the normal is tilted by below (normal_fragment_maps), near the camera.
      float groundH = dot(grainRgb, vec3(0.333)) * ${scanned === 'grass' ? '0.004' : kind === 'grass' ? '0.012' : '0.006'};
      float groundBump = 1.0 - smoothstep(0.02, 0.09, fwidth(vGroundXZ.x) + fwidth(vGroundXZ.y));
      diffuseColor.rgb *= grainRgb;
      ${(kind === 'asphalt' || kind === 'concrete') && BUILD_KNOB.roadWear > 0 ? roadWearGlsl(kind) : ''}
      ${kind === 'asphalt' ? 'diffuseColor.rgb *= texture2D(uMottle, vGroundXZ / 61.0).rgb * 2.0;' + tracks : ''}
      ${kind === 'lot' ? 'diffuseColor.rgb *= mix(vec3(1.0), texture2D(uMottle, vGroundXZ / 37.0).rgb * 2.0, lotFar);' : ''}
      ${scanned === 'sand' ? `{
        // (Trodden and damp patches a few metres across, darker and browner, and paler dust between: seen from across
        // the yard too, where the scan's own grain has averaged away.)
        float yardA = scanNoise(vGroundXZ / 6.1 + 5.0) * 0.6 + scanNoise(vGroundXZ / 2.1 + 9.0) * 0.4;
        float yardB = scanNoise(vGroundXZ / 0.7 + 2.0);
        // (Four fifths of the yard the paler; about 1 on average, so the town's bare ground is no darker for it.)
        diffuseColor.rgb *= mix(vec3(0.80, 0.77, 0.72), vec3(1.06, 1.06, 1.05), smoothstep(0.2, 0.55, yardA)) * (1.0 + 0.10 * (yardB - 0.5) * lotNear);
      }` : ''}
      // Wet (world/weather.ts, art-style「下雨」): three tenths darker; on the asphalt, standing water in the
      // low patches, a flat of the sky's colour (no highlight).
      float puddle = ${kind === 'asphalt' ? 'uWet * smoothstep(0.72, 0.78, puddleNoise(vGroundXZ / 5.0) * 0.65 + puddleNoise(vGroundXZ / 1.7 + 9.1) * 0.35)' : kind === 'lot' ? 'uWet * lotFar * smoothstep(0.7, 0.86, puddleNoise(vGroundXZ / 2.6) * 0.65 + puddleNoise(vGroundXZ / 0.9 + 5.7) * 0.35)' : '0.0'};
      ${kind === 'asphalt' ? `// (B271 ⑦: smaller pools in the dips with broken, softer edges, and a darker wet ring round each, as standing
      // water has; one even patch ten metres across with a 0.06 edge read as a pale sheet laid on the road.)
      float puddleHalo = 0.0;
      if (uFxPuddle > 0.5) {
        // (B276 ⑤, B271 复发: far off the pools came back as pale flat sheets with hard edges, rain-moat, rain-river1. The
        // finest octave (0.42 m) and the 0.1-wide edge went below a pixel there and aliased into hard shapes, and every
        // pool showed the bright haze on the horizon at full Fresnel. Now the finest octave fades out as a pixel grows past
        // a few centimetres, the edge widens with the noise's own change across a pixel, and from some 25 m off a pool is
        // a darker, glossier patch of the wet road (wetMirrorGlsl caps its mirror) rather than a sheet of sky.)
        float pfar = smoothstep(0.03, 0.12, fwidth(vGroundXZ.x) + fwidth(vGroundXZ.y));
        float pn = puddleNoise(vGroundXZ / 3.6) * 0.5 + puddleNoise(vGroundXZ / 1.3 + 9.1) * 0.32 + mix(puddleNoise(vGroundXZ / 0.42 + 3.3), 0.5, pfar) * 0.18;
        float pfw = fwidth(pn);
        puddle = uWet * smoothstep(0.65 - pfw, 0.77 + pfw, pn) * (1.0 - 0.45 * pfar);
        puddleHalo = uWet * smoothstep(0.55 - pfw, 0.68 + pfw, pn) * (1.0 - puddle);
      }
      diffuseColor.rgb *= 1.0 - 0.25 * puddleHalo;` : ''}
      // (On the light bare lot the puddles are small and muddy, darker than the ground and only a little of the sky:
      // a full flat of sky there read as pale ice bands, ISSUES B168; their edges fade out over the ground, and the
      // sky in them is a touch, not a pale blue sheet, B169.)
      diffuseColor.rgb *= (1.0 - 0.3 * uWet) * (1.0 - ${kind === 'lot' ? '0.45' : '0.8'} * puddle);
      ${kind === 'asphalt' ? `// (B271 复修: under standing water the ground's own shade is all but gone, one dark body whatever the tarmac under
      // it: scaled, not replaced, the step between two roads' greys (a 大马路 ribbon over a 小马路's at a junction) ran on
      // through the middle of a puddle as a hard edge, rain-sq.)
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.032, 0.031, 0.029), uFxPuddle * smoothstep(0.25, 0.9, puddle));` : ''}`,
    ).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n// (A puddle shows the sky most where it is seen at a slant and little straight down, as water does: flat at 0.55 it read as pale paint on the road, ISSUES B183.)\nfloat puddleSlant = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0);\ntotalEmissiveRadiance += uPuddle * puddle * ${kind === 'lot' ? '0.06' : '0.55'} * (0.2 + 0.8 * puddleSlant) * ${WET_MIRROR ? '(1.0 - uFxPuddle * step(0.001, uStreetK))' : '1.0'};\n${lampGroundLine(kind === 'grass' ? 0.3 : undefined, kind === 'asphalt')}`)
      // (The height's screen derivatives tilt the normal, as three's bump maps do, without tangents; off under water.)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      ${kind === 'asphalt' || kind === 'lot' ? `// (B271 ⑩: the rings where the drops land in the standing water, as on the canals.)
      if (uFxRings > 0.5 && puddle > 0.05 && uRain > 0.01) {
        vec2 rp = vGroundXZ;
        float rc = ${WATER_KNOB.ringCell.toFixed(3)}, rm = ${WATER_KNOB.ringMax.toFixed(3)};
        // (Three layers of cells offset from one another; faded out where a pixel covers more than a ring is wide, far
        // off, so they don't shimmer into a grey sheen.)
        float ringFar = 1.0 - smoothstep(0.02, 0.08, fwidth(rp.x) + fwidth(rp.y));
        vec2 rr = (dropRing(rp, uFxTime, rc, rm) + dropRing(rp + rc * vec2(0.37, 0.61), uFxTime + 0.41, rc, rm) + dropRing(rp * 1.17 + 2.1, uFxTime * 1.07 + 0.2, rc, rm)) * uRain * puddle * ringFar;
        normal = normalize(normal + (viewMatrix * vec4(rr.x * 0.18, 0.0, rr.y * 0.18, 0.0)).xyz);
        // (The ring's crest catching the sky, faintly: under an even grey sky the tilt alone hardly shows.)
        totalEmissiveRadiance += uPuddle * 0.1 * min(1.0, length(rr));
      }` : ''}
      {
        vec2 dH = vec2(dFdx(groundH), dFdy(groundH)) * groundBump * (1.0 - puddle) * (1.0 - 0.5 * uWet);
        vec3 sp = -vViewPosition;
        vec3 sx = normalize(dFdx(sp)), sy = normalize(dFdy(sp));
        vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
        float det = dot(sx, r1) * faceDirection;
        vec3 grad = sign(det) * (dH.x * r1 + dH.y * r2) / max(length(dFdx(sp)), 1e-5);
        normal = normalize(abs(det) * normal - grad);
      }`)
      // (PBR tiers, ISSUES B94.) Dry asphalt matte; wet it shines, the standing water a mirror.
      // Dry it has the faint sheen of worn asphalt (0.78; ISSUES B95), wet it shines.
      .replace('#include <lights_fragment_end>', WET_MIRROR && kind !== 'grass' ? `#include <lights_fragment_end>
      ${wetMirrorGlsl(kind === 'lot' ? '0.35' : '1.0')}` : '#include <lights_fragment_end>')
      .replace('#include <roughnessmap_fragment>', kind === 'grass' ? 'float roughnessFactor = 0.95;' : kind === 'lot' ? 'float roughnessFactor = mix(0.95, 0.45, uWet) * (1.0 - 0.35 * puddle);' : kind === 'asphalt' ? 'float roughnessFactor = mix(0.78, 0.35, uWet) * (1.0 - 0.75 * puddle) * (1.0 - 0.12 * trackK);' : 'float roughnessFactor = mix(0.78, 0.35, uWet) * (1.0 - 0.75 * puddle);');
  };
  material.customProgramCacheKey = () => `ground-detail-${kind}${scanned ? '-scan' : ''}${scanned === 'grass' && REAL_GREENS ? '-greens' : ''}`;
  return material;
}

/**
 * B272 ⑥ (materials 1.5, overall 4.5): the asphalt and the lanes' concrete one even colour, its standard deviation 3 of
 * 255 across a road. By world position, no texture: saw-cut patches of newer surface 1.5–5 m across in about one 9 m
 * square in six (asphalt) or one 7 m square in five (concrete), squared to the old town's grid give or take, each with
 * its dark sealed edge; hairline cracks in some stretches; broad stains; on a laned road drips of oil down the lanes'
 * middles. All gone where a pixel covers more than a few centimetres (no shimmer), the stains kept. BUILD_KNOB.roadWear
 * scales the lot (0: none, as before). GLSL, with `vGroundXZ`, puddleHash and puddleNoise in scope.
 */
const roadWearGlsl = (kind: 'asphalt' | 'concrete'): string => {
  const k = BUILD_KNOB.roadWear.toFixed(3), asphalt = kind === 'asphalt';
  return `if (uBuildFx > 0.5) {
        vec2 wp = vGroundXZ;
        float wfw = fwidth(wp.x) + fwidth(wp.y);
        float wnear = 1.0 - smoothstep(0.04, 0.14, wfw);
        float cellM = ${asphalt ? '9.0' : '7.0'};
        vec2 wc = floor(wp / cellM);
        float wh = puddleHash(wc + 17.3);
        float wm = 1.0;
        if (wh < ${asphalt ? '0.17' : '0.2'} * min(${k}, 2.0)) {
          vec2 ctr = (wc + 0.3 + 0.4 * vec2(puddleHash(wc + 3.7), puddleHash(wc + 9.1))) * cellM;
          float wa = (puddleHash(wc + 5.5) < 0.5 ? 0.0 : 1.5708) + (puddleHash(wc + 6.6) - 0.5) * 0.12;
          vec2 hs = vec2(0.8 + 1.7 * puddleHash(wc + 7.7), 0.6 + 1.0 * puddleHash(wc + 8.8));
          vec2 d = wp - ctr;
          d = vec2(d.x * cos(wa) + d.y * sin(wa), -d.x * sin(wa) + d.y * cos(wa));
          vec2 e = hs - abs(d);
          float inside = min(e.x, e.y);
          float aa = max(wfw, 0.01);
          float pin = smoothstep(-aa, aa, inside);
          float seal = (1.0 - smoothstep(0.02, 0.02 + aa * 1.5, abs(inside))) * wnear;
          // (Newer surface darker on asphalt, paler cement on concrete; its own grain smoother.)
          wm *= mix(1.0, ${asphalt ? '0.8' : '1.12'} + 0.06 * puddleHash(wc + 2.2), pin) * (1.0 - 0.42 * seal);
        }
        // Hairline cracks wandering through some stretches.
        // (The line where a warped noise crosses its middle, long and wandering; faded in and out along it by a broad
        // zone so the cracks come and go in stretches, not as short dashes.)
        vec2 cq = wp / 3.3 + 0.35 * vec2(puddleNoise(wp * 0.9 + 2.0), puddleNoise(wp * 0.9 + 5.0));
        // (B276 ③: fewer stretches (0.45–0.72 until then), each crack broken into runs of half a metre to a metre and a
        // half, a fifth darker than the road at most (0.45 until then) and gone by some 15–25 m off (a pixel of 1.2–3.5 cm;
        // 4–14 cm until then): a long black snake across the whole road read as paint, day-river1, day-bridge.)
        float cz = smoothstep(0.55, 0.78, puddleNoise(wp / 17.0 + 4.1)) * smoothstep(0.38, 0.56, puddleNoise(wp * 1.3 + 11.0));
        float cnear = 1.0 - smoothstep(0.012, 0.035, wfw);
        // (The distance to that line in metres, not in the noise's value: |n − 0.5| over the noise's own gradient per
        // metre. Thresholding the value, the line widened to half a metre where the noise was flat, a soft black band
        // across 人民路, B272 评审. Now 6 mm either side, smoothed over one pixel, its darkness scaled by how much of the
        // pixel it covers, so far off it fades out instead of growing.)
        float cn = puddleNoise(cq + 7.0);
        float cpx = max(wfw * 0.5, 1e-4);
        float cg = max(fwidth(cn) / cpx, 1e-3);
        float cdm = abs(cn - 0.5) / cg;
        float chw = 0.004;
        float crack = (1.0 - smoothstep(chw, chw + cpx, cdm)) * min(1.0, 2.0 * chw / cpx) * cz * cnear;
        wm *= 1.0 - 0.2 * crack * min(${k}, 1.5);
        ${asphalt ? `// (B276 ③: on a laned road the commonest crack, the longitudinal joint between two lanes' passes of the paver,
        // a hand's breadth beside the painted line, in stretches sealed with a band of darker binder a couple of centimetres
        // wide, wandering a little.)
        if (abs(vLane.y) > 2.4) {
          float jw = abs(vLane.y), jx = vLane.y < 0.0 ? abs(vLane.x) : mod(abs(vLane.x), jw);
          float jd = jx - 0.32 + 0.06 * (puddleNoise(wp * 0.6 + 3.0) - 0.5);
          float jseal = (1.0 - smoothstep(0.011, 0.011 + cpx, abs(jd))) * min(1.0, 0.022 / cpx);
          jseal *= smoothstep(0.48, 0.6, puddleNoise(wp / 11.0 + 1.3)) * (1.0 - smoothstep(0.02, 0.06, wfw));
          wm *= 1.0 - 0.13 * jseal * min(${k}, 1.5);
        }` : ''}
        // Broad stains, a few metres across: some darker, some sun-bleached.
        float ws = puddleNoise(wp / 6.3 + 2.7) * 0.65 + puddleNoise(wp / 2.2 + 8.1) * 0.35;
        wm *= 1.0 + ${asphalt ? '0.16' : '0.2'} * (ws - 0.5) * min(${k}, 1.5);
        ${asphalt ? `// Oil dripped down the lanes' middles where cars wait and park.
        if (abs(vLane.y) > 2.4) {
          float olx = vLane.y < 0.0 ? abs(vLane.x) : mod(abs(vLane.x), abs(vLane.y));
          float omid = exp(-pow(olx - abs(vLane.y) * 0.5, 2.0) / 0.18);
          float oil = smoothstep(0.6, 0.82, puddleNoise(wp * 0.8 + 3.3) * 0.7 + puddleNoise(wp * 2.6 + 1.1) * 0.3) * omid;
          wm *= 1.0 - 0.22 * oil * min(${k}, 1.5);
        }` : ''}
        diffuseColor.rgb *= wm;
      }`;
};

/** The wet ground mirroring the street (B271 ⑥ ⑦), on the PBR tiers where the street cube is drawn (shading.ts StreetCube). */
const WET_MIRROR = PBR;
/**
 * GLSL after lights_fragment_end, with `puddle` (0–1) and `uWet` in scope: the wet ground's mirror image of the
 * street, sampled from the street cube along the reflected ray and blurred (lod 3.5 on wet paving, a sharper
 * WATER_KNOB.puddleLod in standing water) in place of the environment map's empty sky, by Schlick's Fresnel. The cube
 * is drawn from the camera, so the image is a little off in place near the eye: blurred, the bright and dark of it
 * (a lit shop, the dark under a tree, the open sky) still land where they should. `puddleK`: how much of a mirror
 * this ground's standing water is (the bare lot's muddy pools less).
 */
const wetMirrorGlsl = (puddleK: string) => `
      {
        float wetOn = uWet * step(0.001, uStreetK);
        float wetK = wetOn * uFxWet * ${WATER_KNOB.wet.toFixed(3)} * (1.0 - puddle);
        float poolK = wetOn * uFxPuddle * min(1.0, puddle * 1.6) * ${puddleK};
        if (wetK + poolK > 0.002) {
          vec3 Nw = inverseTransformDirection(normal, viewMatrix);
          vec3 Vw = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
          vec3 Rw = reflect(-Vw, Nw);
          // (The cube is drawn from the eye, some way above this point: what the ray meets some 15 m off is seen from
          // up there lower down than from here; turned up by that much, a puddle shows the walls and sky over the
          // street, not the street itself blurred into them.)
          float eyeUp = -(vec4(-vViewPosition, 0.0) * viewMatrix).y;
          Rw = normalize(vec3(Rw.x, abs(Rw.y) + max(eyeUp, 0.0) * ${WATER_KNOB.eyeUp.toFixed(4)}, Rw.z));
          float cosV = clamp(dot(Vw, Nw), 0.0, 1.0);
          float F = 0.03 + 0.97 * pow(1.0 - cosV, 5.0);
          // (B276 ⑤: a pool's mirror at a grazing look capped near half: the rain's rings break its surface, and at full
          // Fresnel every far pool was a sheet of the horizon's haze, brighter than anything on the street round it.)
          F = mix(F, min(F, ${WATER_KNOB.poolF.toFixed(3)}), poolK / max(wetK + poolK, 1e-3));
          vec3 st = textureLod(uStreet, Rw, mix(3.5, ${WATER_KNOB.puddleLod.toFixed(2)}, poolK / max(wetK + poolK, 1e-3))).rgb;
          // (B271 复修: never darker than a share of the sky's light. Overhead canopy and unlit faces come out near black in
          // the cube (rain-river2, a plane-tree street's kerb lane at (3,4,3)); a puddle under trees still shows their
          // leaves lit by the overcast, some tenth or two of the sky, and the sky between them.)
          st = max(st, uPuddle * ${WATER_KNOB.mirrorFloor.toFixed(3)});
          // (Wet paving: a share of the street over the environment's sky; standing water: the street in full by Fresnel,
          // over a body that shows next to nothing of the ground under it.)
          reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, st * F, clamp(wetK + poolK, 0.0, 1.0));
          reflectedLight.directDiffuse *= 1.0 - 0.6 * poolK;
          reflectedLight.indirectDiffuse *= 1.0 - 0.6 * poolK;
        }
      }`;

/** The asphalt's standing water as groundDetail lays it (B271 ⑦), for the paint on it (wornPaint). */
const PUDDLE_MASK_GLSL = `
float pmHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float pmNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(pmHash(i), pmHash(i + vec2(1.0, 0.0)), u.x), mix(pmHash(i + vec2(0.0, 1.0)), pmHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float puddleMask(vec2 xz) {
  // (As groundDetail lays the pools, B276 ⑤.)
  float pfar = smoothstep(0.03, 0.12, fwidth(xz.x) + fwidth(xz.y));
  float pn = pmNoise(xz / 3.6) * 0.5 + pmNoise(xz / 1.3 + 9.1) * 0.32 + mix(pmNoise(xz / 0.42 + 3.3), 0.5, pfar) * 0.18;
  float pfw = fwidth(pn);
  return smoothstep(0.65 - pfw, 0.77 + pfw, pn) * (1.0 - 0.45 * pfar);
}`;

/** Road lines worn thin in patches, the asphalt showing through (the material becomes transparent). */
export function wornPaint<T extends THREE.MeshLambertMaterial>(material: T, anisotropy: number): T {
  const t = shared(anisotropy);
  material.transparent = true;
  material.depthWrite = false;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPaint = { value: t.paint };
    shader.uniforms.uWet = WET;
    Object.assign(shader.uniforms, lampGroundUniforms());
    shader.uniforms.uFxPuddle = FX.puddle;
    withGroundXZ(shader, `${LAMP_GROUND_HEAD}\nuniform sampler2D uPaint;\nuniform float uWet;\nuniform float uFxPuddle;\n${PUDDLE_MASK_GLSL}`);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      vec4 paintWear = texture2D(uPaint, vGroundXZ);
      diffuseColor.rgb *= paintWear.rgb;
      diffuseColor.rgb *= 1.0 - 0.2 * uWet;
      diffuseColor.a *= paintWear.a;
      // (B271 复修: a line under a puddle seen through the water, dim, the puddle's mirror over it, not white paint lying
      // on top of the water, rain-road.)
      if (uFxPuddle > 0.5 && uWet > 0.01) {
        float pd = uWet * puddleMask(vGroundXZ);
        diffuseColor.rgb *= 1.0 - 0.55 * pd;
        diffuseColor.a *= 1.0 - 0.6 * pd;
      }`,
    ).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${lampGroundLine(undefined, true)}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.7, 0.3, uWet);');
  };
  material.customProgramCacheKey = () => 'worn-paint';
  return material;
}
