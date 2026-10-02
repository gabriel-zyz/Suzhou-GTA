import * as THREE from 'three';
import type { WorldData } from './types';
import { releaseCanvasAfterUpload } from './meshBuilder';

/** Signboard styles, mirrored in scripts/lib/streetscape.mjs. */
const SignStyle = { Lacquer: 0, Wood: 1, Red: 2, White: 3, Blue: 4, Green: 5, Dark: 6, Yellow: 7, Steel: 8, RedLetters: 9 } as const;

const KAI = '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", "Songti SC", "SimSun", serif';
const SONG = '"Songti SC", "STSong", "SimSun", "Noto Serif SC", serif';
const HEI = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';

interface Look {
  /** Board colour, or null for letters standing free on the wall (a mall's name). */
  bg: string | ((g: CanvasRenderingContext2D, w: number, h: number) => void) | null;
  ink: string | ((g: CanvasRenderingContext2D, h: number) => CanvasGradient);
  font: string;
  weight: string;
  border?: string;
  /** Edge round free-standing letters, so they read on any facade. */
  edge?: string;
}

const LOOKS: Record<number, Look> = {
  [SignStyle.Lacquer]: {
    bg: '#1a1511',
    ink: (g, h) => {
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#f3d98b');
      grad.addColorStop(1, '#b8892f');
      return grad;
    },
    font: KAI,
    weight: '700',
    border: '#b8923e',
  },
  [SignStyle.Wood]: {
    bg: (g, w, h) => {
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#d2a56c');
      grad.addColorStop(1, '#a87a45');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(80,45,15,0.18)';
      for (let i = 0; i < 10; i++) {
        g.beginPath();
        g.moveTo(0, (h / 10) * i + 2);
        g.bezierCurveTo(w / 3, (h / 10) * i - 2, (w * 2) / 3, (h / 10) * i + 5, w, (h / 10) * i);
        g.stroke();
      }
    },
    ink: '#3a2110',
    font: SONG,
    weight: '800',
    border: '#6b4424',
  },
  [SignStyle.Red]: { bg: '#b3211d', ink: '#ffe7a3', font: HEI, weight: '700' },
  [SignStyle.White]: { bg: '#f7f5ef', ink: '#c1262c', font: HEI, weight: '800', border: '#d8d4ca' },
  [SignStyle.Blue]: { bg: '#1d4f9b', ink: '#ffffff', font: HEI, weight: '700' },
  [SignStyle.Green]: { bg: '#1b7a45', ink: '#ffffff', font: HEI, weight: '700' },
  [SignStyle.Dark]: { bg: '#25282c', ink: '#f4f1ea', font: HEI, weight: '500', border: '#c9a45a' },
  [SignStyle.Yellow]: { bg: '#f1c232', ink: '#1c1c1c', font: HEI, weight: '800' },
  // Brushed steel letters, and red ones, fixed straight to the facade.
  [SignStyle.Steel]: {
    bg: null,
    ink: (g, h) => {
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#f4f6f8');
      grad.addColorStop(0.55, '#c3c9cf');
      grad.addColorStop(1, '#8d959d');
      return grad;
    },
    font: HEI,
    weight: '800',
    edge: '#2f3438',
  },
  [SignStyle.RedLetters]: { bg: null, ink: '#d42a2c', font: HEI, weight: '800', edge: '#fbefe0' },
};

const PAGE = 2048;
const ROW_H = 64;
const PAD = 4;

interface Entry {
  page: number;
  x: number;
  y: number;
  w: number;
}

function drawSign(g: CanvasRenderingContext2D, w: number, h: number, text: string, style: number): void {
  const look = LOOKS[style] ?? LOOKS[SignStyle.Red];
  if (typeof look.bg === 'function') look.bg(g, w, h);
  else if (look.bg) {
    g.fillStyle = look.bg;
    g.fillRect(0, 0, w, h);
  }
  // Free-standing letters fill the height; an edge round each.
  const write = (c: string, x: number, y: number) => {
    if (look.edge) g.strokeText(c, x, y);
    g.fillText(c, x, y);
  };
  if (look.edge) {
    g.strokeStyle = look.edge;
    g.lineWidth = Math.max(2, h * 0.07);
    g.lineJoin = 'round';
  }
  if (look.border) {
    g.strokeStyle = look.border;
    g.lineWidth = Math.max(2, h * 0.05);
    const inset = h * 0.09;
    g.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
  }
  g.fillStyle = typeof look.ink === 'function' ? look.ink(g, h) : look.ink;
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  const chars = [...text];
  let size = h * (look.bg ? 0.62 : 0.84);
  g.font = `${look.weight} ${size}px ${look.font}`;
  const room = w * 0.84;
  const cjkOnly = chars.every((c) => /[⺀-鿿]/.test(c));
  const natural = g.measureText(text).width;
  if (cjkOnly && chars.length <= 6 && natural < room * 0.7) {
    // Short Chinese names are spread evenly across the board, as signwriters do.
    const step = Math.min(room / chars.length, size * 1.6);
    const start = w / 2 - (step * (chars.length - 1)) / 2;
    chars.forEach((c, i) => write(c, start + i * step, h / 2 + h * 0.02));
    return;
  }
  // Otherwise condense horizontally (down to 60%), then shrink.
  let squeeze = Math.min(1, room / natural);
  if (squeeze < 0.6) {
    size *= squeeze / 0.6;
    squeeze = 0.6;
    g.font = `${look.weight} ${size}px ${look.font}`;
  }
  g.save();
  g.translate(w / 2, h / 2 + h * 0.02);
  g.scale(squeeze, 1);
  write(text, 0, 0);
  g.restore();
}

/** Builds signboard meshes (one per atlas page) for every sign in the world. */
export function buildSigns(world: WorldData, anisotropy: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'signs';
  const s = world.signs ?? [];
  const pages: HTMLCanvasElement[] = [];
  const entries = new Map<string, Entry>();
  let page = -1, cx = PAGE, cy = 0;

  const newPage = () => {
    const c = document.createElement('canvas');
    c.width = c.height = PAGE;
    pages.push(c);
    page++;
    cx = 0;
    cy = 0;
  };

  const entryFor = (text: string, style: number, aspect: number): Entry => {
    const key = `${style}|${text}`;
    let e = entries.get(key);
    if (e) return e;
    const w = Math.min(PAGE - PAD * 2, Math.max(ROW_H, Math.round(ROW_H * aspect)));
    if (page < 0) newPage();
    if (cx + w + PAD > PAGE) { cx = 0; cy += ROW_H + PAD; }
    if (cy + ROW_H > PAGE) newPage();
    e = { page, x: cx + PAD, y: cy + PAD, w };
    cx += w + PAD * 2;
    const g = pages[page].getContext('2d')!;
    g.save();
    g.translate(e.x, e.y);
    g.beginPath();
    g.rect(0, 0, w, ROW_H);
    g.clip();
    drawSign(g, w, ROW_H, text, style);
    g.restore();
    entries.set(key, e);
    return e;
  };

  // Geometry buffers per page.
  const buffers: { pos: number[]; nor: number[]; uv: number[] }[] = [];
  for (let i = 0; i + 7 < s.length; i += 8) {
    const [xl, yl, xr, yr, bottom, height, style, textIdx] = s.slice(i, i + 8);
    const width = Math.hypot(xr - xl, yr - yl);
    if (width < 0.2) continue;
    const e = entryFor(world.signTexts[textIdx], style, width / height);
    while (buffers.length <= e.page) buffers.push({ pos: [], nor: [], uv: [] });
    const b = buffers[e.page];
    const top = bottom + height;
    // Scene space: north maps to -z.
    const corners = [
      [xl, bottom, -yl], [xr, bottom, -yr], [xr, top, -yr],
      [xl, bottom, -yl], [xr, top, -yr], [xl, top, -yl],
    ];
    const u0 = e.x / PAGE, u1 = (e.x + e.w) / PAGE;
    const v1 = 1 - e.y / PAGE, v0 = 1 - (e.y + ROW_H) / PAGE;
    const uvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v0], [u1, v1], [u0, v1]];
    // Outward normal is to the right of the left-to-right direction.
    const nx = (yr - yl) / width, nz = (xr - xl) / width;
    for (let k = 0; k < 6; k++) {
      b.pos.push(...corners[k]);
      b.nor.push(nx, 0, nz);
      b.uv.push(...uvs[k]);
    }
  }

  buffers.forEach((b, i) => {
    const texture = releaseCanvasAfterUpload(new THREE.CanvasTexture(pages[i]));
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = anisotropy;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    geometry.computeBoundingSphere();
    const material = new THREE.MeshStandardMaterial({
      map: texture,
      emissive: 0xffffff,
      emissiveMap: texture,
      emissiveIntensity: 0.28,
      roughness: 0.55,
      // Free-standing letters: the wall shows between them.
      alphaTest: 0.5,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  });
  console.info(`[signs] ${s.length / 8} signs, ${entries.size} unique boards on ${pages.length} atlas pages`);
  return group;
}
