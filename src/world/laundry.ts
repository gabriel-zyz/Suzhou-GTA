import * as THREE from 'three';
import { REAL_LAYERS } from './realLook';
import { WET } from './weather';

/**
 * 晾的衣服（拟真画面，B192 之后一轮）：?rlaundry=0 回到原来的画法（衣服画在立面图集里，facadeAtlas.ts laundry / dryingPoles）。
 * 开着时图集里不画衣服和杆，楼上的晾衣架、竹竿和衣服是近处才生成的小模型（buildings.ts addDryingRack），每个开间按位置摇：
 * 有没有架子、架子上晾没晾、几件、什么、什么颜色。巷子里的落地晾衣架（amenities.ts Amenity.Rack）用同一套衣服和颜色。
 * 照北园路老新村的全景（2019-04，data/cache/pano/strip-la北园路N.jpg）：窗台、防盗窗底、封阳台栏板外挑出的钢架，多数空着，
 * 晾着的多是白、灰、藏青和褪了色的杂色。
 */
export const REAL_LAUNDRY = REAL_LAYERS >= 2 && new URLSearchParams(location.search).get('rlaundry') !== '0';

/** One flat piece of an item: four corners [x along the line from the item's left edge, y down from the line, d off the cloth's plane], m. */
export interface ClothPiece {
  p: [number, number, number][];
  /** Its colour as a share of the item's (the inside of a fold, a waistband). */
  k: number;
  /** Not cloth: the hanger's wire, a peg (its own grey, not the item's colour). */
  wire?: boolean;
}
/** The colour of a hanger's hook and of the pegs. */
export const WIRE = new THREE.Color('#6f7275');
export interface Garment {
  /** Width along the line and drop below it, m. */
  w: number;
  h: number;
  color: THREE.Color;
  pieces: ClothPiece[];
  /** On a hanger (turned any way on the pole) rather than folded over the pole. */
  hanger: boolean;
  /** How far its sleeves reach past its width either side, m. */
  side: number;
}

// What hangs out in the old town: mostly white, grey, navy and washed-out colours; a bright thing now and then.
const CLOTH: [number, string[]][] = [
  [30, ['#dcd9d1', '#d2d0ca', '#e0dacd']],
  [15, ['#9a9b9c', '#77797c', '#b3b1ab']],
  [14, ['#2f3a52', '#3a4763', '#28303f']],
  [9, ['#6f86a3', '#8499b0']],
  [7, ['#2c2c2e', '#3b3a3a']],
  [7, ['#b8a888', '#a39274']],
  [5, ['#c4a5a3', '#b39096']],
  [4, ['#7b8a6a', '#5f7466']],
  [4, ['#aebfcc']],
  [2, ['#90625a']],
  [1, ['#bfa25a']],
  [1, ['#96564f']],
];
const CLOTH_TOTAL = CLOTH.reduce((s, c) => s + c[0], 0);
/** Bed linen: white and the pale ones. */
const LINEN = ['#dcd9d1', '#e0dacd', '#d2d0ca', '#c4a5a3', '#aebfcc', '#d8cfb4'];

function clothColor(r: number, r2: number, linen: boolean): THREE.Color {
  let hex: string;
  if (linen) hex = LINEN[Math.floor(r * LINEN.length) % LINEN.length];
  else {
    let t = r * CLOTH_TOTAL, i = 0;
    while (i < CLOTH.length - 1 && t >= CLOTH[i][0]) t -= CLOTH[i++][0];
    const set = CLOTH[i][1];
    hex = set[Math.floor(r2 * set.length) % set.length];
  }
  // (Each a little lighter or darker than the next of its colour.)
  return new THREE.Color(hex).multiplyScalar(0.9 + r2 * 0.18);
}

/**
 * Cloth hanging between two edges, in `n` strips folded in pleats: `top(u)` and `bottom(u)` give [x, y] along its upper
 * and lower edge for u from 0 to 1; the pleats `fold` deep at the hem and a third of that at the top, `belly(u)` more on
 * the whole (a shirt's front rounding out, a sheet's sag).
 */
function cloth(n: number, top: (u: number) => [number, number], bottom: (u: number) => [number, number], fold: number, k = 1, belly: (u: number) => number = () => 0): ClothPiece[] {
  const out: ClothPiece[] = [];
  const edge = (i: number): [[number, number, number], [number, number, number]] => {
    const u = i / n, d = (i % 2 ? fold : -fold), b = belly(u), [tx, ty] = top(u), [bx, by] = bottom(u);
    return [[tx, ty, d * 0.3 + b * 0.6], [bx, by, d + b]];
  };
  for (let i = 0; i < n; i++) {
    const [ta, ba] = edge(i), [tb, bb] = edge(i + 1);
    out.push({ p: [ta, tb, bb, ba], k: k * (i % 2 ? 0.9 : 1) });
  }
  return out;
}

/**
 * One thing on the line, by the dice `r` (called with 0, 1, 2 …, each a number in 0..1): a shirt or a jacket on a hanger
 * (the hook over the pole, the shoulders sloping from the collar, the hem a little narrower), trousers pegged by the
 * waist with the legs apart and turned, a towel, a sheet or a quilt cover folded over the pole (two flaps, the hems
 * uneven), a small thing on a peg; each in a few pleats, so the light falls differently across it.
 */
export function garment(r: (k: number) => number): Garment {
  const kind = r(0), s = r(1), t = r(2), q = r(5);
  const pieces: ClothPiece[] = [];
  let w: number, h: number, hanger = false, linen = false, side = 0;
  const wig = (i: number) => (laundryDice(Math.floor(q * 1e6), i) - 0.5);
  if (kind < 0.42) {
    // A shirt (short sleeves) or a jacket (long, kind from 0.3) on a hanger.
    const long = kind >= 0.3;
    w = (long ? 0.48 : 0.44) + s * 0.1; h = (long ? 0.66 : 0.58) + t * 0.14; hanger = true; side = 0.13;
    const neck = 0.07, sh = 0.13, x0 = w * 0.1, x1 = w * 0.9, c = w / 2;
    // The hook, and the hanger's two arms showing at the collar.
    pieces.push({ p: [[c - 0.006, 0, 0], [c + 0.006, 0, 0], [c + 0.006, neck + 0.01, 0.012], [c - 0.006, neck + 0.01, 0.012]], k: 1, wire: true });
    const topY = (x: number) => neck + ((sh - neck) * Math.abs(x - c)) / (c - x0);
    pieces.push(...cloth(4, (u) => { const x = x0 + (x1 - x0) * u; return [x, topY(x)]; }, (u) => [w * 0.15 + w * 0.7 * u, sh + h + wig(Math.round(u * 4)) * 0.025], 0.014, 1, (u) => 0.035 * Math.sin(Math.PI * u)));
    // The sleeves hanging off the shoulders.
    const drop = long ? h * 0.82 : h * 0.3, out = long ? 0.07 : 0.09;
    for (const sg of [-1, 1]) {
      const xs = sg < 0 ? x0 : x1;
      pieces.push({ p: [[xs, sh, -0.01], [xs - sg * 0.035, sh + drop * 0.95, -0.012], [xs + sg * out, sh + drop + 0.04, -0.045], [xs + sg * (out + 0.03), sh + drop * 0.25, -0.04]], k: sg < 0 ? 0.86 : 0.8 });
    }
  } else if (kind < 0.6) {
    // Trousers pegged by the waist: the band, the legs hanging apart, each turned a little its own way.
    w = 0.36 + s * 0.08; h = 0.82 + t * 0.2;
    const band = 0.07, spread = 0.03 + wig(1) * 0.03;
    pieces.push({ p: [[0, 0, 0.004], [w, 0, 0.004], [w, band, 0.012], [0, band, 0.012]], k: 0.86 });
    const leg = (xa: number, xb: number, shift: number, len: number, turn: number) => cloth(2, (u) => [xa + (xb - xa) * u, band], (u) => [xa + shift + (xb - xa) * (0.1 + 0.8 * u), len], 0.012, 1, (u) => turn * (u - 0.5));
    pieces.push(...leg(0, w * 0.5, -spread, h, 0.07 + wig(2) * 0.05));
    pieces.push(...leg(w * 0.5, w, spread, h * (0.97 + wig(3) * 0.03), -0.06 + wig(4) * 0.05).map((piece) => ({ ...piece, k: piece.k * 0.95 })));
    for (const x of [w * 0.12, w * 0.88]) pieces.push({ p: [[x - 0.008, -0.03, 0.016], [x + 0.008, -0.03, 0.016], [x + 0.008, 0.035, 0.016], [x - 0.008, 0.035, 0.016]], k: 1, wire: true });
  } else if (kind < 0.88) {
    // A towel (to 0.75) or a sheet or quilt cover folded over the pole: the flap in front and the shorter one behind,
    // hems not level, the pleats opening downwards; a sheet sagging between where it is gathered.
    const sheet = kind >= 0.75;
    if (sheet) { w = 0.9 + s * 0.55; h = 0.75 + t * 0.3; linen = true; } else { w = 0.3 + s * 0.12; h = 0.42 + t * 0.28; }
    const n = sheet ? 4 : 2, fold = sheet ? 0.04 : 0.016, tilt = wig(1) * (sheet ? 0.12 : 0.05), back = h * (0.55 + 0.35 * r(6));
    pieces.push(...cloth(n, (u) => [w * u, 0], (u) => [w * (sheet ? 0.03 + 0.94 * u : u), h + tilt * (u - 0.5) + wig(10 + Math.round(u * n)) * (sheet ? 0.05 : 0.02)], fold, 1, (u) => 0.03 + (sheet ? 0.03 * Math.sin(Math.PI * u) : 0)));
    pieces.push(...cloth(n, (u) => [w * u, 0], (u) => [w * u, back - tilt * (u - 0.5) + wig(20 + Math.round(u * n)) * 0.04], -fold, 0.8, () => -0.045));
  } else {
    // A small thing on a peg: a cloth, shorts, a vest.
    w = 0.2 + s * 0.1; h = 0.2 + t * 0.14;
    pieces.push(...cloth(2, (u) => [w * u, 0.02], (u) => [w * (0.06 + 0.88 * u), 0.02 + h + wig(Math.round(u * 2)) * 0.03], 0.012));
    pieces.push({ p: [[w / 2 - 0.008, -0.02, 0.014], [w / 2 + 0.008, -0.02, 0.014], [w / 2 + 0.008, 0.04, 0.014], [w / 2 - 0.008, 0.04, 0.014]], k: 1, wire: true });
  }
  return { w, h: h + (hanger ? 0.13 : 0), color: clothColor(r(3), r(4), linen), pieces, hanger, side };
}

/** An item as a geometry of its own (amenities.ts): x along the line from its middle, y down from the line at 0, z off its plane. */
export function garmentGeometry(g: Garment): { geometry: THREE.BufferGeometry; color: THREE.Color }[] {
  return g.pieces.map(({ p, k, wire }) => {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [];
    const v = p.map(([x, y, d]) => new THREE.Vector3(x - g.w / 2, -y, d));
    for (const [a, b, c] of [[0, 1, 2], [0, 2, 3]]) {
      const n = new THREE.Vector3().subVectors(v[b], v[a]).cross(new THREE.Vector3().subVectors(v[c], v[a]));
      if (n.lengthSq() < 1e-12) continue;
      n.normalize();
      // (Facing +z, as a PlaneGeometry does.)
      const tri = n.z < 0 ? [a, c, b] : [a, b, c];
      if (n.z < 0) n.negate();
      for (const i of tri) { pos.push(v[i].x, v[i].y, v[i].z); nor.push(n.x, n.y, n.z); uv.push(0.5, 0.5); }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return { geometry, color: wire ? WIRE : g.color.clone().multiplyScalar(k) };
  });
}

/**
 * The washing's own dice, 0..1 by a seed and a key: well mixed, so the keys of neighbouring bays and floors give unrelated
 * numbers (buildings.ts `rand` gives nearly the same number for keys close together).
 */
export function laundryDice(seed: number, key: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(key + 0x7f4a7c15, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Counts of what the detail chunks built so far hold (racks and poles, those with washing on, things hung; a chunk built again counts again), for the checks: `window.__laundry` (`wet`: the town's wetness, weather.ts WET, by which the washing is taken in). */
export const LAUNDRY_STATS = { racks: 0, hung: 0, items: 0, wet: WET };
(globalThis as { __laundry?: typeof LAUNDRY_STATS }).__laundry = LAUNDRY_STATS;
