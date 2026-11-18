import * as THREE from 'three';
import { releaseCanvasAfterUpload } from './meshBuilder';

// Leaves and bark for the trees (docs/art-style.html, step 4): one 1024 px atlas, painted at
// startup like the facades, that every tree, potted plant and hedge fringe samples. Crowns are
// clusters of crossed cards (props.ts) cut out of these leafy sprays by alpha test; trunks are
// low prisms in bark. Leaves are lit from the upper left, so each spray is painted dark leaves
// first, light ones over them. Colours stay those of the old flat-coloured trees and hedges
// (blend-with-surroundings): the sprays average out to about the same green.

type Ctx = CanvasRenderingContext2D;
type Rng = () => number;

const SIZE = 1024;
const CELL = 256;
/** Texels kept clear round each cell's uvs, so mipmaps don't bleed in from the next cell. */
const PAD = 3;

/** Atlas cells (column, row of 256 px cells). */
export const Leaf = {
  Plane: [0, 0],
  Camphor: [1, 0],
  Dense: [2, 0], // 桂花, shrubs, potted evergreens
  Ginkgo: [3, 0],
  Maple: [0, 1],
  Willow: [1, 1],
  Bamboo: [2, 1],
  Fringe: [3, 1], // hedge tops: green in the upper half, red-leaved in the lower
  PlaneBark: [0, 2],
  DarkBark: [1, 2],
  Lime: [2, 2], // 刷白 round the foot of a street tree
  Glaze: [3, 2], // blue glazed pot
  Tub: [0, 3], // 观前街's red planter tub with its pale band
  GinkgoGold: [1, 3], // 道前街's ginkgos in late November
  Litter: [2, 3], // fallen ginkgo leaves lying on the ground (leafLitter.ts)
  White: [3, 3], // plain: the vertex colour shows as it is
} as const satisfies Record<string, readonly [number, number]>;
export type LeafCell = (typeof Leaf)[keyof typeof Leaf];

/** Uv rectangle [u0, v0, u1, v1] of a cell (or its part, fractions fx0..fx1, fy0..fy1 up from its bottom). */
export function cellUv(cell: LeafCell, fx0 = 0, fy0 = 0, fx1 = 1, fy1 = 1): [number, number, number, number] {
  const p = PAD / CELL;
  const lx = (f: number) => (cell[0] + p + f * (1 - 2 * p)) / 4;
  // Canvas rows go down, uvs up (flipY).
  const ly = (f: number) => 1 - (cell[1] + 1 - p - f * (1 - 2 * p)) / 4;
  return [lx(fx0), ly(fy0), lx(fx1), ly(fy1)];
}
/** A uv in the middle of the white cell, for parts that keep their vertex colour. */
export const WHITE_UV: [number, number] = (() => { const r = cellUv(Leaf.White); return [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2]; })();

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
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function leafBlob(g: Ctx, x: number, y: number, w: number, h: number, a: number, color: string): void {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(0, 0, w, h, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/**
 * A spray of leaves in a cell: a few overlapping clumps with twigs to them, jagged at the edge,
 * transparent round it. `shape` draws one leaf.
 */
function spray(g: Ctx, ox: number, oy: number, r: Rng, pal: string[], n: number, clumps: number, shape: 'palm' | 'oval' | 'fan' | 'star' | 'blade'): void {
  const blobs: [number, number, number][] = [];
  for (let i = 0; i < clumps; i++) {
    const a = r() * Math.PI * 2, d = r() * 66;
    blobs.push([128 + Math.cos(a) * d, 124 + Math.sin(a) * d * 0.85, 34 + r() * 30]);
  }
  const inside = (x: number, y: number) => blobs.some(([bx, by, br]) => (x - bx) ** 2 + (y - by) ** 2 < br * br);
  g.strokeStyle = 'rgba(70,58,40,0.9)';
  g.lineWidth = 1.6;
  for (let i = 0; i < 10; i++) {
    const [bx, by] = blobs[i % blobs.length];
    g.beginPath();
    g.moveTo(ox + 128, oy + 210);
    g.quadraticCurveTo(ox + (128 + bx) / 2 + (r() - 0.5) * 30, oy + (210 + by) / 2, ox + bx, oy + by);
    g.stroke();
  }
  const leaves: [number, number, number][] = [];
  for (let guard = 0; leaves.length < n && guard < n * 20; guard++) {
    const x = 10 + r() * (CELL - 20), y = 10 + r() * (CELL - 20);
    if (!inside(x, y)) continue;
    leaves.push([x, y, clamp(0.62 * (1 - y / CELL) + 0.25 * (1 - x / CELL) + (r() - 0.5) * 0.55, 0, 0.999)]);
  }
  leaves.sort((a, b) => a[2] - b[2]);
  for (const [x, y, lit] of leaves) {
    const col = pal[Math.floor(lit * pal.length)], px = ox + x, py = oy + y;
    if (shape === 'palm' || shape === 'star') {
      // 悬铃木 and 鸡爪槭: pointed lobes.
      const s = shape === 'palm' ? 7 + r() * 5 : 5 + r() * 3, a0 = r() * Math.PI * 2, lobes = shape === 'palm' ? 5 : 7;
      g.fillStyle = col;
      g.beginPath();
      for (let k = 0; k < lobes * 2; k++) {
        const a = a0 + (k / (lobes * 2)) * Math.PI * 2, rr = k % 2 ? s * 0.45 : s;
        g.lineTo(px + Math.cos(a) * rr, py + Math.sin(a) * rr);
      }
      g.fill();
    } else if (shape === 'fan') {
      // 银杏: little fans.
      const s = 5 + r() * 3, a = r() * Math.PI * 2;
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(px, py);
      g.arc(px, py, s, a, a + 1.9);
      g.fill();
    } else if (shape === 'blade') {
      // 竹叶: long narrow blades.
      leafBlob(g, px, py, 1.3, 6 + r() * 3, (r() - 0.5) * 2.2, col);
    } else {
      const s = 3.4 + r() * 2;
      leafBlob(g, px, py, s, s * 0.5, r() * Math.PI * 2, col);
      if (lit > 0.7 && r() < 0.4) { g.fillStyle = 'rgba(255,255,230,0.35)'; g.fillRect(px - 1, py - 1, 2, 1); }
    }
  }
}

/**
 * Fallen ginkgo leaves (银杏落叶) strewn on the ground, seen from above: little fans on their
 * stalks, gold with paler and browner ones among them, strewn evenly over a disc that thins to
 * nothing only at its rim, so the cards laid over the paving (leafLitter.ts) blend into
 * each other in drifts instead of showing squares. Each leaf gets a dark rim on its shaded side.
 */
function litter(g: Ctx, ox: number, oy: number, r: Rng): void {
  const pal = ['#c4901c', '#d6a424', '#e3b52e', '#ecc23a', '#f2cf4c', '#f4da70', '#b07c22', '#97702e'];
  for (let i = 0; i < 760; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 118;
    if (r() > 1 - (d / 118) ** 4 * 0.95) continue;
    const px = ox + 128 + Math.cos(a) * d, py = oy + 128 + Math.sin(a) * d;
    const s = 7 + r() * 6, turn = r() * Math.PI * 2, open = 1.7 + r() * 0.6;
    const col = pal[Math.floor(r() * pal.length)];
    g.save();
    g.translate(px, py);
    g.rotate(turn);
    // The stalk, then the fan: shaded rim first, the leaf over it a pixel up and left.
    g.strokeStyle = 'rgba(120,88,30,1)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, s * 0.75);
    g.stroke();
    for (const [dx, dy, c] of [[0.8, 0.8, '#7a5a1c'], [0, 0, col]] as const) {
      g.fillStyle = c;
      g.beginPath();
      g.moveTo(dx, dy);
      g.arc(dx, dy, s, -Math.PI / 2 - open / 2, -Math.PI / 2 + open / 2);
      g.closePath();
      g.fill();
    }
    // The notch in the middle of the fan's edge, and a vein or two.
    g.strokeStyle = 'rgba(150,110,30,0.9)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -s * 0.8);
    g.stroke();
    g.restore();
  }
}

/** 垂柳: strands hanging from the top of the cell, leaves along them. */
function willowStrands(g: Ctx, ox: number, oy: number, r: Rng): void {
  // (ISSUES B167: 46 strands of leaves packed end to end all from the card's top edge read as cloth strips. Now
  // 40 thinner strands from staggered heights, of uneven length, the narrow leaves set alternately left and right
  // down the twig with light between them, thinning to a bare tip.)
  const pal = ['#5d7a32', '#728f3c', '#88a548', '#a2bb5a', '#b4c76a'];
  for (let s = 0; s < 40; s++) {
    const x = 8 + r() * (CELL - 16), y0 = 2 + r() * 40, len = 90 + r() * (CELL - 8 - y0 - 90), sway = (r() - 0.5) * 16;
    g.strokeStyle = 'rgba(90,96,52,0.75)';
    g.lineWidth = 1.0;
    g.beginPath();
    g.moveTo(ox + x, oy + y0);
    g.quadraticCurveTo(ox + x + sway, oy + y0 + len / 2, ox + x + sway * 0.6, oy + y0 + len);
    g.stroke();
    let side = r() < 0.5 ? -1 : 1;
    for (let d = 3; d < len - 4; d += 4 + r() * 4) {
      const t = d / len, px = x + sway * t * (1 - t) + sway * 0.6 * t * t;
      // Some leaves fallen or hidden: gaps along the strand, more toward its tip.
      if (r() < 0.06 + t * 0.2) { side = -side; continue; }
      const lit = clamp(0.8 - t * 0.5 + (r() - 0.5) * 0.4, 0, 0.999), w = 1.5 * (1 - t * 0.35);
      leafBlob(g, ox + px + side * 1.8, oy + y0 + d + 1.5, w, 4.2 + r() * 2.0, side * (0.45 + r() * 0.25), pal[Math.floor(lit * pal.length)]);
      side = -side;
    }
  }
}

/** Hedge top fringe: small bumps of leaves along a strip, denser at the bottom, transparent above. */
function fringe(g: Ctx, ox: number, oy: number, h: number, r: Rng, pal: string[]): void {
  const bumps: [number, number, number][] = [];
  for (let x = 0; x < CELL; x += 10 + r() * 14) bumps.push([x, h * (0.3 + r() * 0.4), 10 + r() * 12]);
  g.save();
  g.beginPath();
  g.rect(ox, oy, CELL, h);
  g.clip();
  for (let i = 0; i < 1600; i++) {
    const [bx, top, rad] = bumps[(r() * bumps.length) | 0];
    const x = bx + (r() - 0.5) * rad * 2, y = h - r() * (h - top + rad * 0.3);
    if (y < top - rad * 0.5) continue;
    const lit = clamp(1 - y / h + r() * 0.3, 0, 0.999);
    const w = 3 + r() * 3, hh = 2 + r() * 1.5, a = r() * Math.PI * 2, col = pal[Math.floor(lit * pal.length)];
    // Wrapped across the cell's sides, so fringe cards end to end meet without a gap.
    for (const dx of [-CELL, 0, CELL]) {
      const px = x + dx;
      if (px > -8 && px < CELL + 8) leafBlob(g, ox + px, oy + y, w, hh, a, col);
    }
  }
  g.restore();
}

function speckle(g: Ctx, ox: number, oy: number, w: number, h: number, r: Rng, n: number, colors: string[], alpha: [number, number]): void {
  for (let i = 0; i < n; i++) {
    g.globalAlpha = alpha[0] + (alpha[1] - alpha[0]) * r();
    g.fillStyle = colors[(r() * colors.length) | 0];
    const s = 1 + r() * 2;
    g.fillRect(ox + r() * w, oy + r() * h, s, s);
  }
  g.globalAlpha = 1;
}
function streak(g: Ctx, x: number, y: number, w: number, len: number, rgb: string, a: number): void {
  const gr = g.createLinearGradient(0, y, 0, y + len);
  gr.addColorStop(0, `rgba(${rgb},${a})`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.fillRect(x, y, w, len);
}

/** 悬铃木 bark: cream, grey-green and fawn patches where the old bark has flaked off. */
function planeBark(g: Ctx, ox: number, oy: number, r: Rng): void {
  g.fillStyle = '#9d9480';
  g.fillRect(ox, oy, CELL, CELL);
  const cols = ['#d6d1bb', '#c4bfa5', '#8b8d6e', '#76785d', '#b3aa86', '#e2ddca', '#9b9a7c'];
  g.save();
  g.beginPath();
  g.rect(ox, oy, CELL, CELL);
  g.clip();
  // Big patches first, then smaller flakes over them, each with a dark edge along its lower right where the old
  // bark's layer stands over the fresh one (ISSUES B102: the trunks read as flaking bark, not as camouflage).
  for (let i = 0; i < 340; i++) {
    const x = r() * CELL, y = r() * CELL, s = i < 120 ? 10 + r() * 24 : 4 + r() * 12;
    const col = cols[(r() * cols.length) | 0];
    const pts: [number, number][] = [];
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + r() * 0.5, rr = s * (0.6 + r() * 0.5);
      pts.push([Math.cos(a) * rr * 0.8, Math.sin(a) * rr * 1.3]);
    }
    for (const dx of [-CELL, 0, CELL]) {
      g.fillStyle = 'rgba(60,56,44,0.45)';
      g.beginPath();
      for (const [px, py] of pts) g.lineTo(ox + x + dx + px + 1.5, oy + y + py + 2);
      g.fill();
      g.fillStyle = col;
      g.beginPath();
      for (const [px, py] of pts) g.lineTo(ox + x + dx + px, oy + y + py);
      g.fill();
    }
  }
  // Fine grain up the trunk, and a few darker seams.
  for (let i = 0; i < 160; i++) streak(g, ox + r() * CELL, oy + r() * CELL, 0.6 + r() * 1.2, 16 + r() * 50, '79,75,60', 0.22);
  for (let i = 0; i < 24; i++) streak(g, ox + r() * CELL, oy + r() * CELL, 1 + r() * 1.5, 40 + r() * 90, '50,46,36', 0.35);
  g.restore();
}

/** 香樟 and the other dark barks: grey-brown, deep furrows up the trunk. */
function darkBark(g: Ctx, ox: number, oy: number, r: Rng): void {
  g.fillStyle = '#4d4033';
  g.fillRect(ox, oy, CELL, CELL);
  for (let i = 0; i < 220; i++) {
    const x = r() * CELL;
    let y = r() * CELL;
    const len = 30 + r() * 90;
    // (More and finer furrows, and the ridges between them lit along one side, B102.)
    g.strokeStyle = r() < 0.5 ? 'rgba(28,24,20,0.7)' : r() < 0.7 ? 'rgba(120,108,92,0.5)' : 'rgba(150,138,118,0.35)';
    g.lineWidth = 0.7 + r() * 2.2;
    g.beginPath();
    g.moveTo(ox + x, oy + y);
    for (let k = 0; k < 6; k++) { y += len / 6; g.lineTo(ox + clamp(x + (r() - 0.5) * 5, 0, CELL), oy + Math.min(CELL, y)); }
    g.stroke();
  }
}

/** Lime wash: chalky white, darker where splashed near the ground, a ragged brushed top edge. */
function lime(g: Ctx, ox: number, oy: number, r: Rng): void {
  g.fillStyle = '#e9e7df';
  g.fillRect(ox, oy, CELL, CELL);
  speckle(g, ox, oy, CELL, CELL, r, 1200, ['#bdbab0', '#cfcdc4'], [0.3, 0.6]);
  const gr = g.createLinearGradient(0, oy + CELL * 0.75, 0, oy + CELL);
  gr.addColorStop(0, 'rgba(90,80,60,0)');
  gr.addColorStop(1, 'rgba(90,80,60,0.35)');
  g.fillStyle = gr;
  g.fillRect(ox, oy + CELL * 0.75, CELL, CELL * 0.25);
  for (let x = 0; x < CELL; x += 3) {
    g.fillStyle = 'rgba(157,148,128,0.9)';
    g.fillRect(ox + x, oy, 3, 3 + r() * 12);
  }
}

/** Glazed pot: cobalt glaze, darker where it pools, a pale rim band at the top. */
function glaze(g: Ctx, ox: number, oy: number, r: Rng): void {
  const gr = g.createLinearGradient(0, oy, 0, oy + CELL);
  gr.addColorStop(0, '#3c5f8e');
  gr.addColorStop(1, '#24406a');
  g.fillStyle = gr;
  g.fillRect(ox, oy, CELL, CELL);
  for (let i = 0; i < 30; i++) streak(g, ox + r() * CELL, oy + 30 + r() * 80, 3 + r() * 8, 80 + r() * 100, '20,36,64', 0.3);
  g.fillStyle = 'rgba(255,255,255,0.16)';
  g.fillRect(ox + CELL * 0.3, oy, CELL * 0.08, CELL);
  speckle(g, ox, oy, CELL, CELL, r, 300, ['#0f1e33', '#9fb4d1'], [0.2, 0.4]);
}

/** 观前街's planter tub: red paint, worn and dirty at the foot. */
function tub(g: Ctx, ox: number, oy: number, r: Rng): void {
  g.fillStyle = '#b8322c';
  g.fillRect(ox, oy, CELL, CELL);
  for (let i = 0; i < 40; i++) streak(g, ox + r() * CELL, oy + r() * CELL * 0.5, 2 + r() * 6, 40 + r() * 80, '60,20,18', 0.18);
  const gr = g.createLinearGradient(0, oy + CELL * 0.7, 0, oy + CELL);
  gr.addColorStop(0, 'rgba(50,40,30,0)');
  gr.addColorStop(1, 'rgba(50,40,30,0.4)');
  g.fillStyle = gr;
  g.fillRect(ox, oy + CELL * 0.7, CELL, CELL * 0.3);
  speckle(g, ox, oy, CELL, CELL, r, 500, ['#5a1a16', '#e8a29a'], [0.15, 0.35]);
}

let atlas: THREE.CanvasTexture | null = null;

export function foliageAtlas(anisotropy: number): THREE.CanvasTexture {
  if (atlas) return atlas;
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d')!;
  const at = (cell: LeafCell) => [cell[0] * CELL, cell[1] * CELL] as const;
  const paint = (cell: LeafCell, seed: number, fn: (g: Ctx, ox: number, oy: number, r: Rng) => void) => {
    const [ox, oy] = at(cell);
    fn(g, ox, oy, mulberry32(seed));
  };
  // Greens round the old trees' colours (props.ts before step 4).
  paint(Leaf.Plane, 37, (g, x, y, r) => spray(g, x, y, r, ['#3f5626', '#526b2f', '#5f7d3a', '#6d8a3e', '#86a246', '#a3b955'], 560, 7, 'palm'));
  paint(Leaf.Camphor, 41, (g, x, y, r) => spray(g, x, y, r, ['#22371a', '#2e4a22', '#3e5e2c', '#4a6b33', '#5a7d3c', '#759a4a'], 1500, 9, 'oval'));
  paint(Leaf.Dense, 43, (g, x, y, r) => spray(g, x, y, r, ['#1d3016', '#2a4420', '#3a5a2a', '#466633', '#57793d', '#6e914a'], 1500, 9, 'oval'));
  paint(Leaf.Ginkgo, 47, (g, x, y, r) => spray(g, x, y, r, ['#46511a', '#5a6a24', '#70822e', '#829538', '#94a542', '#a4b250'], 1700, 8, 'fan'));
  paint(Leaf.Maple, 53, (g, x, y, r) => spray(g, x, y, r, ['#5e1c14', '#7f2618', '#a13626', '#b2412a', '#c4552d', '#d8743a'], 900, 8, 'star'));
  paint(Leaf.Willow, 59, willowStrands);
  paint(Leaf.Bamboo, 61, (g, x, y, r) => spray(g, x, y, r, ['#34521f', '#43682a', '#527a32', '#5f8a3a', '#6e9844', '#82aa52'], 1100, 8, 'blade'));
  paint(Leaf.Fringe, 67, (g, x, y, r) => {
    fringe(g, x, y, CELL / 2, r, ['#2c4a1f', '#355423', '#3f6427', '#47702c', '#5c8436']);
    fringe(g, x, y + CELL / 2, CELL / 2, r, ['#4a2a26', '#5e3634', '#7a3f3a', '#8f4a3e', '#a65a44']);
  });
  paint(Leaf.PlaneBark, 71, planeBark);
  paint(Leaf.DarkBark, 73, darkBark);
  paint(Leaf.Lime, 79, lime);
  paint(Leaf.Glaze, 83, glaze);
  paint(Leaf.Tub, 89, tub);
  paint(Leaf.GinkgoGold, 97, (g, x, y, r) => spray(g, x, y, r, ['#7c5a14', '#9e7516', '#c0921e', '#d8aa26', '#e9c036', '#f4d65a'], 1500, 8, 'fan'));
  paint(Leaf.Litter, 101, litter);
  const [wx, wy] = at(Leaf.White);
  g.fillStyle = '#ffffff';
  g.fillRect(wx, wy, CELL, CELL);
  atlas = releaseCanvasAfterUpload(new THREE.CanvasTexture(c));
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = anisotropy;
  atlas.generateMipmaps = true;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  return atlas;
}
