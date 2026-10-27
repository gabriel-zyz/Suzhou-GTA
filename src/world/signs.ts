import * as THREE from 'three';
import type { SignLook, WorldData } from './types';
import { releaseCanvasAfterUpload } from './meshBuilder';
import { NIGHT } from './night';

// Shop signboards, drawn after the 店面规范 (scripts/lib/shopfronts.mjs, docs/shopfront-standard.html):
// each sign's look gives the board colour, the letters' colour and face, a second line in Chinese or
// English, a logo, and the layout. Every independent shop has a name of its own, so there are far too
// many boards for one texture: near the camera each 48 m cell of the map gets an atlas of its boards
// drawn in full, built as the camera comes close and freed as it leaves; further off every board is
// a plain quad in its colour. The few big names high on buildings (malls, the station) are drawn once
// and always shown.

const FONTS: Record<string, string> = {
  hei: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif',
  song: '"Songti SC", "STSong", "SimSun", "Noto Serif SC", serif',
  kai: '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", "Songti SC", serif',
  brush: '"Xingkai SC", "STXingkai", "Hannotate SC", "Kaiti SC", "STKaiti", "KaiTi", serif',
  round: '"Yuanti SC", "STYuanti", "Hiragino Maru Gothic ProN", "PingFang SC", sans-serif',
  latin: '"Helvetica Neue", Helvetica, Arial, "PingFang SC", sans-serif',
  serif: 'Didot, "Bodoni 72", "Times New Roman", "Songti SC", serif',
};

/** The plain looks 0-9, for data built before signLooks (mirrors LEGACY_LOOKS in scripts/lib/shopAssign.mjs). */
const LEGACY: SignLook[] = [
  { bg: 'lacquer', ink: 'gold', font: 'kai' },
  { bg: 'wood', ink: '#3a2110', font: 'song' },
  { bg: '#b3211d', ink: '#ffe7a3', font: 'hei' },
  { bg: '#f7f5ef', ink: '#c1262c', font: 'hei' },
  { bg: '#1d4f9b', ink: '#ffffff', font: 'hei' },
  { bg: '#1b7a45', ink: '#ffffff', font: 'hei' },
  { bg: '#25282c', ink: '#f4f1ea', font: 'hei' },
  { bg: '#f1c232', ink: '#1c1c1c', font: 'hei' },
  { bg: 'none', ink: 'steel', font: 'hei' },
  { bg: 'none', ink: '#d42a2c', font: 'hei' },
];

const CJK = /[⺀-鿿＀-￯]/;

/** A board's flat colour, for the far quads; null for letters straight on the wall. */
function boardColor(look: SignLook): string | null {
  if (look.bg === 'none') return null;
  if (look.bg === 'lacquer') return '#1a1511';
  if (look.bg === 'wood') return '#bb8d57';
  return look.bg;
}

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1, 7), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

function inkStyle(g: CanvasRenderingContext2D, ink: string, y0: number, y1: number): string | CanvasGradient {
  if (ink === 'gold' || ink === 'steel') {
    const grad = g.createLinearGradient(0, y0, 0, y1);
    if (ink === 'gold') {
      grad.addColorStop(0, '#f6df98');
      grad.addColorStop(1, '#b8892f');
    } else {
      grad.addColorStop(0, '#f4f6f8');
      grad.addColorStop(0.55, '#c3c9cf');
      grad.addColorStop(1, '#8d959d');
    }
    return grad;
  }
  return ink;
}

/**
 * One line of letters centred at (x, y), `size` px high, no wider than maxW: condensed (down to 60%)
 * then shrunk when too long; a short Chinese name spread out across the room, as signwriters do.
 */
function line(g: CanvasRenderingContext2D, str: string, x: number, y: number, size: number, font: string, weight: string, maxW: number, edge: string | null): void {
  g.font = `${weight} ${size}px ${font}`;
  const natural = g.measureText(str).width;
  const write = (s: string, px: number, py: number) => {
    if (edge) g.strokeText(s, px, py);
    g.fillText(s, px, py);
  };
  const chars = [...str];
  if (chars.length > 1 && chars.length <= 6 && chars.every((c) => CJK.test(c)) && natural < maxW * 0.6) {
    const span = Math.min(maxW * 0.8, natural * 1.5);
    const step = span / chars.length;
    chars.forEach((c, i) => write(c, x - span / 2 + step * (i + 0.5), y));
    return;
  }
  let squeeze = Math.min(1, maxW / natural);
  if (squeeze < 0.6) {
    size *= squeeze / 0.6;
    squeeze = 0.6;
    g.font = `${weight} ${size}px ${font}`;
  }
  g.save();
  g.translate(x, y);
  g.scale(squeeze, 1);
  write(str, 0, 0);
  g.restore();
}

export function logo(g: CanvasRenderingContext2D, l: NonNullable<SignLook['logo']>, cx: number, cy: number, s: number, boardFill: string | null): void {
  const [shape, fill, ink, glyph] = l;
  const lw = Math.max(1, s * 0.09);
  // A logo the colour of its board gets an outline in its ink.
  const outline = fill === boardFill;
  const finish = () => {
    g.fillStyle = fill;
    g.fill();
    if (outline) {
      g.strokeStyle = ink;
      g.lineWidth = lw;
      g.stroke();
    }
  };
  const rrect = (x: number, y: number, w: number, h: number, r: number) => {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
  };
  switch (shape) {
    case 'ring':
      g.beginPath();
      g.arc(cx, cy, s, 0, Math.PI * 2);
      finish();
      g.beginPath();
      g.arc(cx, cy, s * 0.8, 0, Math.PI * 2);
      g.strokeStyle = ink;
      g.lineWidth = lw;
      g.stroke();
      break;
    case 'square': rrect(cx - s, cy - s, 2 * s, 2 * s, s * 0.12); finish(); break;
    case 'round': rrect(cx - s * 1.15, cy - s * 0.9, 2.3 * s, 1.8 * s, s * 0.8); finish(); break;
    case 'pill': rrect(cx - s * 1.35, cy - s * 0.75, 2.7 * s, 1.5 * s, s * 0.75); finish(); break;
    case 'diamond':
      g.beginPath();
      g.moveTo(cx, cy - s);
      g.lineTo(cx + s, cy);
      g.lineTo(cx, cy + s);
      g.lineTo(cx - s, cy);
      g.closePath();
      finish();
      break;
    case 'shield':
      g.beginPath();
      g.moveTo(cx - s, cy - s);
      g.lineTo(cx + s, cy - s);
      g.lineTo(cx + s, cy - s * 0.1);
      g.quadraticCurveTo(cx + s, cy + s * 0.65, cx, cy + s);
      g.quadraticCurveTo(cx - s, cy + s * 0.65, cx - s, cy - s * 0.1);
      g.closePath();
      finish();
      break;
    case 'cross':
      rrect(cx - s, cy - s, 2 * s, 2 * s, s * 0.18);
      finish();
      g.fillStyle = ink;
      g.fillRect(cx - s * 0.25, cy - s * 0.72, s * 0.5, s * 1.44);
      g.fillRect(cx - s * 0.72, cy - s * 0.25, s * 1.44, s * 0.5);
      break;
    case 'clam': {
      // An open clam hinged on the left, a pearl inside (醉蛤酒吧).
      const hx = cx - s, hy = cy + s * 0.15, rx = cx + s, ry = cy + s * 0.15, tx = cx + s * 0.7, ty = cy - s * 0.85;
      const shell = (c1x: number, c1y: number, ex: number, ey: number, c2x: number, c2y: number) => {
        g.beginPath();
        g.moveTo(hx, hy);
        g.quadraticCurveTo(c1x, c1y, ex, ey);
        g.quadraticCurveTo(c2x, c2y, hx, hy);
        g.closePath();
        g.fillStyle = fill;
        g.fill();
        g.strokeStyle = ink;
        g.lineWidth = lw;
        g.lineJoin = 'round';
        g.stroke();
        // Ribs fan out from the hinge to just short of the rim.
        g.globalAlpha = 0.7;
        g.lineWidth = lw * 0.65;
        for (const t of [0.35, 0.55, 0.75]) {
          const q = (a: number, b: number, c: number) => (1 - t) * (1 - t) * a + 2 * t * (1 - t) * b + t * t * c;
          const px = q(hx, c1x, ex), py = q(hy, c1y, ey);
          g.beginPath();
          g.moveTo(hx, hy);
          g.lineTo(hx + (px - hx) * 0.88, hy + (py - hy) * 0.88);
          g.stroke();
        }
        g.globalAlpha = 1;
      };
      shell(cx, cy + s * 1.3, rx, ry, cx, cy + s * 0.02);
      shell(cx - s * 0.5, cy - s * 1.05, tx, ty, cx + s * 0.25, cy + s * 0.05);
      g.beginPath();
      g.arc(cx + s * 0.12, cy + s * 0.02, s * 0.22, 0, Math.PI * 2);
      g.fillStyle = '#ffffff';
      g.fill();
      g.lineWidth = lw * 0.65;
      g.stroke();
      return;
    }
    default:
      g.beginPath();
      g.arc(cx, cy, s, 0, Math.PI * 2);
      finish();
  }
  if (glyph) {
    const n = [...glyph].length, cjk = CJK.test(glyph);
    const size = s * (n === 1 ? (cjk ? 1.15 : 1.3) : n === 2 ? (cjk ? 0.78 : 0.95) : 0.62);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `700 ${size}px ${FONTS.hei}`;
    g.fillText(glyph, cx, cy + (shape === 'shield' ? -s * 0.1 : 0) + size * 0.04);
  }
}

/**
 * A board whose lettering runs down it (a lightbox's, a cloth banner's): drawn lying along the
 * atlas row, `w` px from its top to its foot, each character turned a quarter so it stands
 * upright when the board's texture is turned back (Signs.build).
 */
function drawVertical(g: CanvasRenderingContext2D, w: number, h: number, look: SignLook, text: string): void {
  g.fillStyle = boardColor(look) ?? '#d7141f';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(0,0,0,0.25)';
  g.lineWidth = Math.max(1, h * 0.04);
  g.strokeRect(0, 0, w, h);
  const chars = [...text], step = w / Math.max(chars.length, 2.2);
  const size = Math.min(h * 0.78, step * 0.86), start = (w - step * chars.length) / 2;
  g.fillStyle = inkStyle(g, look.ink, 0, h) as string;
  g.font = `700 ${size}px ${FONTS[look.font ?? 'hei'] ?? FONTS.hei}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  chars.forEach((c, i) => {
    g.save();
    g.translate(start + step * (i + 0.5), h / 2);
    g.rotate(-Math.PI / 2);
    g.fillText(c, 0, size * 0.04);
    g.restore();
  });
}

/** Draws one board, w x h px, as the shopfront standard's elevations draw it. */
export function drawBoard(g: CanvasRenderingContext2D, w: number, h: number, look: SignLook, text: string): void {
  if (look.lay === 'vertical') {
    drawVertical(g, w, h, look, text);
    return;
  }
  const flat = boardColor(look);
  if (look.bg === 'wood') {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#d2a56c');
    grad.addColorStop(1, '#a87a45');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(80,45,15,0.2)';
    g.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      g.beginPath();
      g.moveTo(0, (h / 6) * i);
      g.bezierCurveTo(w / 3, (h / 6) * i - 2, (w * 2) / 3, (h / 6) * i + 3, w, (h / 6) * i);
      g.stroke();
    }
  } else if (flat) {
    g.fillStyle = flat;
    g.fillRect(0, 0, w, h);
  }
  if (look.bg === 'wood' || look.bg === 'lacquer') {
    g.strokeStyle = look.bg === 'wood' ? '#6b4424' : '#b8923e';
    g.lineWidth = Math.max(1.5, h * 0.04);
    g.strokeRect(h * 0.07, h * 0.07, w - h * 0.14, h - h * 0.14);
  } else if (flat) {
    g.strokeStyle = 'rgba(0,0,0,0.18)';
    g.lineWidth = Math.max(1, h * 0.03);
    g.strokeRect(0, 0, w, h);
  }
  // A chain's brand stripes along the board's foot; the lettering keeps to the rest.
  if (look.band?.length) {
    const sh = Math.min(0.08, 0.24 / look.band.length) * h;
    look.band.forEach((c, i) => {
      g.fillStyle = c;
      g.fillRect(0, h - sh * (look.band!.length - i), w, sh);
    });
    h -= sh * look.band.length;
  }
  // Neon round the board (bars, KTV, the dance hall).
  if (look.props?.includes('neon')) {
    g.save();
    const c = look.ink[0] === '#' ? look.ink : '#ffd76a';
    g.shadowColor = c;
    g.shadowBlur = h * 0.2;
    g.strokeStyle = c;
    g.lineWidth = Math.max(2, h * 0.045);
    g.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h - h * 0.12);
    g.restore();
  }

  const font = FONTS[look.font ?? 'hei'] ?? FONTS.hei;
  const weight = look.font === 'song' ? '900' : '700';
  const ink = inkStyle(g, look.ink, h * 0.15, h * 0.85);
  const ink2 = look.ink2 ? inkStyle(g, look.ink2, h * 0.6, h) : ink;
  // Letters straight on the wall get an edge, so they read on any facade.
  let edge: string | null = null;
  if (!flat) {
    edge = look.ink === 'steel' ? '#2f3438' : look.ink[0] === '#' && luminance(look.ink) < 0.55 ? '#fbefe0' : '#2f3438';
    g.strokeStyle = edge;
    g.lineWidth = Math.max(2, h * 0.07);
    g.lineJoin = 'round';
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const restoreEdge = () => {
    if (!edge) return;
    g.strokeStyle = edge;
    g.lineWidth = Math.max(2, h * 0.07);
  };
  const cx = w / 2, cy = h / 2;
  const nudge = h * 0.03;

  if (look.lay === 'logo' && look.logo) {
    logo(g, look.logo, cx, cy, h * 0.36, flat);
    return;
  }
  if (look.lay === 'circles') {
    const chars = [...text], r = h * 0.34, step = Math.min(r * 2.5, (w - h * 0.35) / chars.length), x0 = cx - (step * (chars.length - 1)) / 2;
    chars.forEach((c, i) => {
      g.beginPath();
      g.arc(x0 + i * step, cy, r, 0, Math.PI * 2);
      g.fillStyle = '#f4f1ea';
      g.fill();
      g.fillStyle = ink;
      line(g, c, x0 + i * step, cy + nudge, r * 1.15, font, weight, r * 2, null);
    });
    return;
  }
  let left = h * 0.24;
  const right = w - h * 0.24;
  if (look.logo && look.lay !== 'center') {
    const wide = look.logo[0] === 'round' || look.logo[0] === 'pill';
    const s = h * (look.logo[0] === 'clam' ? 0.44 : 0.34);
    logo(g, look.logo, left + s + (wide ? s * 0.35 : 0), cy, s, flat);
    left += s * 2 + (wide ? s * 0.7 : 0) + h * 0.19;
    restoreEdge();
  }
  const tx = (left + right) / 2, tw = right - left;
  g.fillStyle = ink;
  if (look.lay === 'latin' && look.en) {
    line(g, look.en, tx, h * 0.4, h * 0.44, look.font === 'serif' ? FONTS.serif : FONTS.latin, '700', tw, edge);
    g.fillStyle = ink2;
    line(g, text, tx, h * 0.8, h * 0.2, FONTS.hei, '600', tw, edge);
    return;
  }
  if (look.lay === 'center' && look.logo) {
    // The logo between the halves (沙县 ⊙ 小吃); a longer name keeps its last two characters on the right.
    const chars = [...text], half = chars.length >= 4 ? chars.length - 2 : Math.ceil(chars.length / 2), s = h * 0.34, size = h * 0.5, room = w / 2 - s - h * 0.45;
    logo(g, look.logo, cx, cy, s, flat);
    restoreEdge();
    g.fillStyle = ink;
    line(g, chars.slice(0, half).join(''), cx - s - h * 0.19 - Math.min(room, size * half * 0.75), cy + nudge, size, font, weight, room, edge);
    line(g, chars.slice(half).join(''), cx + s + h * 0.19 + Math.min(room, size * (chars.length - half) * 0.75), cy + nudge, size, font, weight, room, edge);
    return;
  }
  const second = look.sub ?? look.en;
  if (second) {
    line(g, text, tx, h * 0.4, h * 0.42, font, weight, tw, edge);
    g.fillStyle = ink2;
    line(g, second, tx, h * 0.8, h * 0.19, look.sub ? FONTS.hei : FONTS.latin, '600', tw * 0.9, edge);
  } else line(g, text, tx, cy + nudge, h * 0.58, font, weight, tw, edge);
}

/** Pixels per board height in the near atlases, and the atlases' width. */
const ROW_H = 64;
const PAD = 3;
const ATLAS_W = 1024;
const MAX_ATLAS_H = 2048;
const CELL = 48;
/** Cells within this distance of the camera (m, to the cell's edge) get their boards drawn; beyond FREE they are freed. */
const NEAR = 110;
const FREE = 150;
/** How long (ms) a frame may spend drawing boards. */
const BUDGET = 5;
/** The near boards sit this much (m) proud of the far quads they cover. */
const LIFT = 0.015;
/** Boards at least this tall (m) are big names on a building, seen from afar: always drawn in full. */
const BIG = 1.5;

interface Cell {
  x0: number;
  y0: number;
  signs: number[];
  mesh: THREE.Mesh | null;
  queued: boolean;
}

/**
 * Where each shop sign's light falls on a wet street at night (ISSUES B82), for the reflections
 * (lampPools.ts SignStreaks): in front of the board's middle, its width, the colour it glows.
 */
export function signGlows(world: WorldData): { x: number; y: number; nx: number; ny: number; w: number; color: THREE.Color }[] {
  const s = world.signs ?? [], looks = world.signLooks?.length ? world.signLooks : LEGACY, out = [];
  for (let i = 0; i + 7 < s.length; i += 8) {
    const [xl, yl, xr, yr, , height, look] = s.slice(i, i + 7);
    const w = Math.hypot(xr - xl, yr - yl);
    if (w < 0.5 || height >= BIG) continue;
    const L = looks[look] ?? LEGACY[0];
    // The board's colour, or the letters' for letters on the wall; gold and steel as their light.
    const c = boardColor(L) ?? (L.ink === 'gold' ? '#e8c46a' : L.ink === 'steel' ? '#dde3e8' : L.ink);
    // Facing it, its left end is on the left: the street is to (dy, -dx).
    out.push({ x: (xl + xr) / 2, y: (yl + yr) / 2, nx: (yr - yl) / w, ny: -(xr - xl) / w, w, color: new THREE.Color(c) });
  }
  return out;
}

export class Signs {
  readonly group = new THREE.Group();
  private readonly s: number[];
  private readonly texts: string[];
  private readonly looks: SignLook[];
  private readonly cells: Cell[] = [];
  private readonly queue: Cell[] = [];
  private readonly nearMaterial: THREE.MeshStandardMaterial;
  private timer = 0;

  constructor(world: WorldData, private readonly anisotropy: number) {
    this.group.name = 'signs';
    this.s = world.signs ?? [];
    this.texts = world.signTexts ?? [];
    this.looks = world.signLooks?.length ? world.signLooks : LEGACY;
    this.nearMaterial = new THREE.MeshStandardMaterial({
      roughness: 0.55, emissive: 0xffffff, emissiveIntensity: 0.28,
      // Free-standing letters: the wall shows between them.
      alphaTest: 0.5,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });

    // Cells, and the far quads in tiles of 8 x 8 cells.
    const cells = new Map<string, Cell>();
    const tiles = new Map<string, { pos: number[]; col: number[] }>();
    const color = new THREE.Color();
    const big: number[] = [];
    for (let i = 0; i + 7 < this.s.length; i += 8) {
      const [xl, yl, xr, yr, bottom, height, look] = this.s.slice(i, i + 7);
      if (Math.hypot(xr - xl, yr - yl) < 0.2) continue;
      if (height >= BIG) {
        big.push(i);
        continue;
      }
      const mx = (xl + xr) / 2, my = (yl + yr) / 2;
      const kx = Math.floor(mx / CELL), ky = Math.floor(my / CELL);
      const key = `${kx},${ky}`;
      let cell = cells.get(key);
      if (!cell) cells.set(key, (cell = { x0: kx * CELL, y0: ky * CELL, signs: [], mesh: null, queued: false }));
      cell.signs.push(i);
      const flat = boardColor(this.looks[look] ?? LEGACY[2]);
      if (!flat) continue;
      const tkey = `${Math.floor(kx / 8)},${Math.floor(ky / 8)}`;
      let tile = tiles.get(tkey);
      if (!tile) tiles.set(tkey, (tile = { pos: [], col: [] }));
      // A touch brighter: the near boards glow a little (emissive), the far ones do not.
      color.set(flat).convertSRGBToLinear().multiplyScalar(1.15);
      const top = bottom + height;
      tile.pos.push(xl, bottom, -yl, xr, bottom, -yr, xr, top, -yr, xl, bottom, -yl, xr, top, -yr, xl, top, -yl);
      for (let k = 0; k < 6; k++) tile.col.push(color.r, color.g, color.b);
    }
    this.cells = [...cells.values()];
    const farMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
    litAtNight(farMaterial, true);
    for (const tile of tiles.values()) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(tile.pos, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(tile.col, 3));
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, farMaterial);
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    if (big.length) this.build({ x0: 0, y0: 0, signs: big, mesh: null, queued: false });
    console.info(`[signs] ${this.s.length / 8} signs (${this.texts.length} names, ${this.looks.length} looks) in ${this.cells.length} cells, ${big.length} big ones always drawn`);
  }

  /** Draws the boards of the cells coming into reach, a few each frame, and frees those left behind. */
  update(dt: number, camera: THREE.Camera): void {
    const x = camera.position.x, y = -camera.position.z;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.25;
      for (const c of this.cells) {
        const dx = Math.max(c.x0 - x, 0, x - c.x0 - CELL), dy = Math.max(c.y0 - y, 0, y - c.y0 - CELL);
        const d = Math.hypot(dx, dy);
        if (d < NEAR && !c.mesh && !c.queued) {
          c.queued = true;
          this.queue.push(c);
        } else if (d > FREE && c.mesh) this.free(c);
      }
      const dist = (c: Cell) => Math.hypot(c.x0 + CELL / 2 - x, c.y0 + CELL / 2 - y);
      this.queue.sort((a, b) => dist(a) - dist(b));
    }
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < BUDGET) {
      const c = this.queue.shift()!;
      c.queued = false;
      const dx = Math.max(c.x0 - x, 0, x - c.x0 - CELL), dy = Math.max(c.y0 - y, 0, y - c.y0 - CELL);
      if (Math.hypot(dx, dy) < FREE) this.build(c);
    }
  }

  private free(c: Cell): void {
    const mesh = c.mesh!;
    this.group.remove(mesh);
    mesh.geometry.dispose();
    const material = mesh.material as THREE.MeshStandardMaterial;
    material.map?.dispose();
    material.dispose();
    c.mesh = null;
  }

  private build(c: Cell): void {
    const s = this.s;
    // Lay the boards out in rows (one per distinct board), then size the atlas to fit.
    const boards = new Map<string, { look: SignLook; text: string; w: number; x: number; y: number }>();
    const of: string[] = [];
    let rowH = ROW_H;
    const layout = () => {
      let cx = PAD, cy = PAD;
      for (const b of boards.values()) {
        b.w = Math.min(ATLAS_W - PAD * 2, Math.max(rowH, Math.round(rowH * b.w)));
        if (cx + b.w + PAD > ATLAS_W) { cx = PAD; cy += rowH + PAD * 2; }
        b.x = cx;
        b.y = cy;
        cx += b.w + PAD * 2;
      }
      return cy + rowH + PAD;
    };
    for (const i of c.signs) {
      const look = this.looks[s[i + 6]] ?? LEGACY[2];
      const text = this.texts[s[i + 7]] ?? '';
      // A board lettered downwards lies along its atlas row.
      const across = Math.hypot(s[i + 2] - s[i], s[i + 3] - s[i + 1]) / s[i + 5];
      const aspect = look.lay === 'vertical' ? 1 / across : across;
      const key = `${s[i + 6]}|${text}|${aspect.toFixed(1)}`;
      if (!boards.has(key)) boards.set(key, { look, text, w: aspect, x: 0, y: 0 });
      of.push(key);
    }
    const aspects = new Map([...boards].map(([k, b]) => [k, b.w]));
    let height = layout();
    while (height > MAX_ATLAS_H && rowH > 24) {
      rowH = Math.round(rowH * 0.8);
      for (const [k, b] of boards) b.w = aspects.get(k)!;
      height = layout();
    }
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_W;
    canvas.height = Math.ceil(height / 4) * 4;
    const g = canvas.getContext('2d')!;
    for (const b of boards.values()) {
      g.save();
      g.translate(b.x, b.y);
      g.beginPath();
      g.rect(0, 0, b.w, rowH);
      g.clip();
      drawBoard(g, b.w, rowH, b.look, b.text);
      g.restore();
    }

    const pos: number[] = [], nor: number[] = [], uv: number[] = [];
    const H = canvas.height;
    c.signs.forEach((i, n) => {
      const b = boards.get(of[n])!;
      const [xl, yl, xr, yr, bottom, height] = s.slice(i, i + 6);
      const width = Math.hypot(xr - xl, yr - yl);
      // Outward normal is to the right of the left-to-right direction.
      const nx = (yr - yl) / width, nz = (xr - xl) / width;
      const lx = nx * LIFT, lz = nz * LIFT;
      const top = bottom + height;
      pos.push(
        xl + lx, bottom, -yl + lz, xr + lx, bottom, -yr + lz, xr + lx, top, -yr + lz,
        xl + lx, bottom, -yl + lz, xr + lx, top, -yr + lz, xl + lx, top, -yl + lz,
      );
      const u0 = b.x / ATLAS_W, u1 = (b.x + b.w) / ATLAS_W, v1 = 1 - b.y / H, v0 = 1 - (b.y + rowH) / H;
      // Corners bottom-left, bottom-right, top-right, bottom-left, top-right, top-left; a lettered-down
      // board's row runs from its top (u0) to its foot (u1), its left side along the row's foot (v0).
      if (b.look.lay === 'vertical') uv.push(u1, v0, u1, v1, u0, v1, u1, v0, u0, v1, u0, v0);
      else uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
      for (let k = 0; k < 6; k++) nor.push(nx, 0, nz);
    });
    const texture = releaseCanvasAfterUpload(new THREE.CanvasTexture(canvas));
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = this.anisotropy;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.computeBoundingSphere();
    const material = this.nearMaterial.clone();
    material.map = texture;
    material.emissiveMap = texture;
    litAtNight(material, false);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    c.mesh = mesh;
  }
}

/**
 * Signboards light up after dark (art-style「昼夜」: 招牌字亮, ISSUES B55): a near board's glow (its own
 * picture) about three times as strong; a far one, a flat colour, glows in that colour.
 */
function litAtNight(material: THREE.MeshStandardMaterial, far: boolean): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = NIGHT;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', far
        ? '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * uNight * 0.8;'
        : '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 1.0 + uNight * 2.2;');
  };
  material.customProgramCacheKey = () => (far ? 'sign-far-night' : 'sign-near-night');
}
