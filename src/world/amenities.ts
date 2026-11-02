import * as THREE from 'three';
import { AMENITY_STRIDE, type WorldData } from './types';
import type { Terrain } from './terrain';
import { releaseAfterUpload, releaseCanvasAfterUpload } from './meshBuilder';
import { paintAd } from './adPaint';
import { boxesInTown, chainLooks } from './billboards';
import { onNight } from './night';

// The estates' fixtures (ISSUES B65; art-style.html「公厕和小区里的设施」, B62), from world.amenities
// ([x, y, face, kind, n] each, scripts/build-mini.mjs): the waste point (投放点, 大王家巷 2017 on 百度全景: a dark
// steel shed against a wall, a blue board, the four bins on a concrete step, a sink beside), the covered bike shed
// with its row of pay-to-charge boxes (the e-bikes in it are parked vehicles), the parcel locker, benches, and the
// fitness machines (南浩街 2017: wood-grain twister and leg bars; the estates' yellow walkers). Low polygons, the
// boards and fronts painted on one canvas, everything else flat colours (the canvas's white cell); Lambert.

export const Amenity = {
  Waste: 0, Shed: 1, Locker: 2, Bench: 3, Twister: 5, LegBars: 6, Walker: 7, NameBox: 8, PosterBox: 9, Cats: 10, Vase: 11, Magpies: 12, Stall: 13, SlimLamp: 14, GardenLamp: 15,
  // Street furniture (ISSUES G14): n is an index into world.kitTexts for the signs, a sign kind for Round, docks for Dock.
  Bins: 16, WoodBin: 17, Hydrant: 18, Cabinet: 19, NameSign: 20, Guide: 21, Brown: 22, Round: 23, Park: 24, Dock: 25, HangLamp: 26, TallLamp: 27, Flag: 28,
  // Railings and planters (art-style.html「护栏和花箱」): n is a railing panel's length in dm, or 1 for a trough joined to the next.
  Lattice: 29, BlueRail: 30, WhiteBox: 31, WoodBox: 32, Trough: 33,
  /** The tourist map boards of the 观前街 streets (ISSUES B101): n indexes kitTexts, `street|x|y` (the map drawn round x, y). */
  Board: 34,
} as const;

/** Pinyin under a road's name on its light box (only 十全街 has them). */
const PINYIN: Record<string, string> = { 十全街: 'SHIQUAN ST.' };

const HEI = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';
/** Fixtures are merged per tile this big, so the frustum culls the far ones. */
const TILE = 300;

type Rect = [number, number, number, number];

/** The painted parts, on one 1024 x 512 canvas: each cell's pixel rectangle. */
const CELLS = {
  board: [0, 0, 512, 208],
  locker: [512, 0, 320, 256],
  sign: [0, 208, 256, 56],
  charge: [256, 208, 64, 96],
  ext: [320, 208, 48, 96],
  roof: [368, 208, 64, 64],
  bin0: [0, 320, 64, 96],
  bin1: [64, 320, 64, 96],
  bin2: [128, 320, 64, 96],
  bin3: [192, 320, 64, 96],
  white: [992, 480, 32, 32],
} satisfies Record<string, Rect>;
type Cell = keyof typeof CELLS;
const W = 1024, H = 512;
const uvOf = (c: Cell): Rect => { const [x, y, w, h] = CELLS[c]; return [x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H]; };

const BINS: [string, string][] = [['厨余垃圾', '#2f7d43'], ['其他垃圾', '#52575c'], ['可回收物', '#1f5fa0'], ['有害垃圾', '#c0392b']];

function fit(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, size: number, color: string, weight = 700): void {
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let s = size;
  g.font = `${weight} ${s}px ${HEI}`;
  while (s > 8 && g.measureText(text).width > maxW) g.font = `${weight} ${(s -= 1)}px ${HEI}`;
  g.fillText(text, x, y);
}

/** Dirt along the bottom and a fine grain, as the art style's painted fixtures. */
function grime(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number): void {
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const grad = g.createLinearGradient(0, y + h * 0.7, 0, y + h);
  grad.addColorStop(0, 'rgba(70,60,40,0)');
  grad.addColorStop(1, 'rgba(70,60,40,0.28)');
  g.fillStyle = grad;
  g.fillRect(x, y + h * 0.7, w, h * 0.3);
  for (let i = 0; i < (w * h) / 60; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${r() * 0.08})` : `rgba(255,255,255,${r() * 0.06})`;
    g.fillRect(x + r() * w, y + r() * h, 1 + r() * 2, 1 + r() * 2);
  }
}

function paintAtlas(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, W, H);
  // The waste point's board: 生活垃圾分类投放点, the four kinds, the hours.
  {
    const [x, y] = CELLS.board;
    g.fillStyle = '#2f6fb3';
    g.fillRect(x, y, 512, 208);
    g.fillStyle = '#f4f6f8';
    g.fillRect(x + 8, y + 44, 496, 128);
    fit(g, '生活垃圾分类投放点', x + 256, y + 24, 400, 30, '#ffffff');
    BINS.forEach(([t, col], i) => {
      const bx = x + 16 + i * 124;
      g.fillStyle = col;
      g.fillRect(bx, y + 52, 112, 24);
      fit(g, t, bx + 56, y + 64, 100, 18, '#ffffff');
      g.fillRect(bx + 26, y + 82, 60, 8);
      g.globalAlpha = 0.55;
      g.fillRect(bx + 30, y + 90, 52, 58);
      g.globalAlpha = 1;
      g.fillStyle = 'rgba(40,40,40,0.55)';
      for (let k = 0; k < 2; k++) g.fillRect(bx + 8, y + 154 + k * 7, 96 - k * 20, 2);
    });
    fit(g, '投放时间 7:00–9:00　18:00–20:00', x + 256, y + 190, 440, 22, '#ffffff');
    grime(g, x, y, 512, 208, 301);
  }
  // The parcel locker's front: four columns of doors, the screen and scanner in the second, a green top strip.
  {
    const [x, y] = CELLS.locker;
    g.fillStyle = '#e6e9eb';
    g.fillRect(x, y, 320, 256);
    g.fillStyle = '#1f8a70';
    g.fillRect(x, y, 320, 22);
    fit(g, '智能快递柜　24 小时取件', x + 160, y + 11, 280, 15, '#ffffff');
    const rows = [6, 0, 4, 7];
    for (let col = 0; col < 4; col++) {
      const x0 = x + col * 80 + 3;
      g.strokeStyle = '#9ea4a8';
      g.lineWidth = 2;
      if (col === 1) {
        g.fillStyle = '#1d2226';
        g.fillRect(x0 + 10, y + 40, 56, 44);
        g.fillStyle = '#3e8fd0';
        g.fillRect(x0 + 13, y + 43, 50, 38);
        fit(g, '取件', x0 + 38, y + 62, 40, 14, '#ffffff');
        g.fillStyle = '#2a2d30';
        g.fillRect(x0 + 28, y + 92, 20, 14);
        for (let k = 0; k < 4; k++) g.strokeRect(x0 + 2, y + 118 + k * 34, 72, 34);
      } else {
        const n = rows[col], h = 230 / n;
        for (let k = 0; k < n; k++) {
          g.strokeRect(x0 + 2, y + 24 + k * h, 72, h);
          g.fillStyle = '#7e8488';
          g.fillRect(x0 + 62, y + 24 + k * h + h / 2 - 4, 6, 8);
        }
      }
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(x0 + 76, y + 22, 2, 234);
    }
    // Pickup slips stuck on.
    g.fillStyle = '#f4f0dc';
    for (const [sx, sy] of [[40, 150], [210, 200], [260, 132], [96, 230]]) g.fillRect(x + sx, y + sy, 10, 8);
    grime(g, x, y, 320, 256, 307);
  }
  // The bike shed's sign, the charge boxes, the extinguisher box.
  {
    const [x, y] = CELLS.sign;
    g.fillStyle = '#1f5fa0';
    g.fillRect(x, y, 256, 56);
    fit(g, '非机动车停放充电区', x + 128, y + 22, 230, 26, '#ffffff');
    fit(g, '禁止私拉电线　禁止电瓶上楼', x + 128, y + 45, 216, 14, '#f2d27a', 500);
  }
  {
    const [x, y] = CELLS.charge;
    g.fillStyle = '#e4e6e6';
    g.fillRect(x, y, 64, 96);
    g.fillStyle = '#1f8a5a';
    g.fillRect(x, y, 64, 16);
    fit(g, '扫码充电', x + 32, y + 8, 58, 12, '#ffffff');
    g.fillStyle = '#111';
    g.fillRect(x + 14, y + 22, 36, 36);
    g.fillStyle = '#fff';
    for (let k = 0; k < 40; k++) g.fillRect(x + 16 + ((k * 7) % 32), y + 24 + ((k * 13) % 32), 3, 3);
    for (const sx of [20, 44]) {
      g.fillStyle = '#3a3c3e';
      g.beginPath();
      g.arc(x + sx, y + 74, 8, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#56e07a';
    g.fillRect(x + 28, y + 88, 8, 4);
  }
  {
    const [x, y] = CELLS.ext;
    g.fillStyle = '#c0281f';
    g.fillRect(x, y, 48, 96);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.fillRect(x + 6, y + 10, 36, 18);
    fit(g, '灭火器', x + 24, y + 19, 32, 14, '#c0281f');
  }
  // Blue profiled steel sheet (彩钢瓦), the ribs down the slope.
  {
    const [x, y] = CELLS.roof;
    for (let k = 0; k < 64; k += 8) {
      const gr = g.createLinearGradient(x + k, 0, x + k + 8, 0);
      gr.addColorStop(0, '#2c5a90');
      gr.addColorStop(0.5, '#5a8ac2');
      gr.addColorStop(1, '#2c5a90');
      g.fillStyle = gr;
      g.fillRect(x + k, y, 8, 64);
    }
    grime(g, x, y, 64, 64, 303);
  }
  // The bins' fronts: the body colour, a white label with the kind.
  BINS.forEach(([t, col], i) => {
    const [x, y] = CELLS[`bin${i}` as Cell];
    g.fillStyle = col;
    g.fillRect(x, y, 64, 96);
    g.fillStyle = '#f4f4ee';
    g.fillRect(x + 8, y + 26, 48, 22);
    fit(g, t, x + 32, y + 37, 42, 13, col);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    for (const sy of [14, 58, 74]) g.fillRect(x + 4, y + sy, 56, 2);
    grime(g, x, y, 64, 96, 311 + i);
  });
  const t = releaseCanvasAfterUpload(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

/**
 * The light boxes' faces, lit: the ten adverts of AD_BOXES (5 x 2, 192 x 280 each, as the bus shelters'), and under
 * them the road-name heads (128 x 40), dark blue, the name in white and its pinyin.
 */
const AD_W = 192, AD_H = 280, HEAD_W = 128, HEAD_H = 40, LIT_W = 1024, LIT_H = 640;
function litAtlas(world: WorldData, names: string[], anisotropy: number): { texture: THREE.CanvasTexture; ad: (i: number) => Rect; head: (i: number) => Rect } {
  const c = document.createElement('canvas');
  c.width = LIT_W;
  c.height = LIT_H;
  const g = c.getContext('2d')!;
  const one = document.createElement('canvas');
  one.width = AD_W;
  one.height = AD_H;
  const og = one.getContext('2d', { willReadFrequently: true })!;
  const looks = chainLooks(world);
  boxesInTown(world).slice(0, 10).forEach((ad, i) => {
    paintAd(og, AD_W, AD_H, ad, 'box', ad.n ? looks.get(ad.n) : undefined);
    g.drawImage(one, (i % 5) * AD_W, Math.floor(i / 5) * AD_H);
  });
  names.forEach((name, i) => {
    const x = (i % 8) * HEAD_W, y = 2 * AD_H + Math.floor(i / 8) * HEAD_H;
    g.fillStyle = '#1d3557';
    g.fillRect(x, y, HEAD_W, HEAD_H);
    fit(g, name, x + HEAD_W / 2, y + 16, 100, 22, '#ffffff');
    fit(g, PINYIN[name] ?? '', x + HEAD_W / 2, y + 33, 80, 9, '#cfe0f5', 500);
  });
  const t = releaseCanvasAfterUpload(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  const rect = (x: number, y: number, w: number, h: number): Rect => [x / LIT_W, 1 - (y + h) / LIT_H, (x + w) / LIT_W, 1 - y / LIT_H];
  return {
    texture: t,
    ad: (i) => rect((i % 5) * AD_W, Math.floor((i % 10) / 5) * AD_H, AD_W, AD_H),
    head: (i) => rect((i % 8) * HEAD_W, 2 * AD_H + Math.floor(i / 8) * HEAD_H, HEAD_W, HEAD_H),
  };
}

/** 「重力与恩宠」's skin (ISSUES B70): gold metal pierced through with the town's roofs, bridges, pagodas and trees. */
function piercedGold(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  let s = 501;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#f0cf6a');
  grad.addColorStop(1, '#b8892c');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  g.globalCompositeOperation = 'destination-out';
  // Bands of roofs (gables, ridges), arched bridges, a pagoda here and there, round trees.
  for (let row = 0; row < 5; row++) {
    const y = 20 + row * 50;
    for (let x = -10; x < 256; x += 18 + r() * 14) {
      const k = r();
      g.beginPath();
      if (k < 0.45) { g.moveTo(x, y + 12); g.lineTo(x + 8, y); g.lineTo(x + 16, y + 12); g.lineTo(x + 16, y + 26); g.lineTo(x, y + 26); }
      else if (k < 0.7) { g.arc(x + 10, y + 26, 10, Math.PI, 0); g.lineTo(x + 20, y + 30); g.lineTo(x, y + 30); }
      else if (k < 0.85) { g.ellipse(x + 8, y + 12, 7, 9, 0, 0, Math.PI * 2); }
      else { g.rect(x + 5, y - 6, 6, 32); }
      g.closePath();
      g.fill();
    }
  }
  g.globalCompositeOperation = 'source-over';
  const t = releaseCanvasAfterUpload(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  return t;
}

/**
 * The street signs' faces (ISSUES G14), on one 2048 x 2048 canvas: road names (256 x 64, top 512 px: 8 x 8), the blue
 * direction signs with the 回纹 border (512 x 192, next 768 px: 4 x 4), and 256 x 96 cells under them (8 x 8) for
 * the brown signs, the parking screens, the round signs, the banner, the cabinet's front, the bins' labels.
 */
function kitAtlas(world: WorldData, used: Map<number, number>, anisotropy: number): { texture: THREE.CanvasTexture; cell: (kind: number, n: number) => Rect; small: (key: string) => Rect } {
  const texts = world.kitTexts ?? [];
  const SZ = 2048;
  const c = document.createElement('canvas');
  c.width = c.height = SZ;
  const g = c.getContext('2d')!;
  const rect = (x: number, y: number, w: number, h: number): Rect => [x / SZ, 1 - (y + h) / SZ, (x + w) / SZ, 1 - y / SZ];
  const slots = new Map<string, Rect>();
  let nName = 0, nGuide = 0, nSmall = 0, nBoard = 0;
  /**
   * The streets round (cx, cy) on a map board (ISSUES B101), 1.5 m a pixel: the canals in blue, the streets white over
   * a grey edge (the pedestrian ones buff, the bigger ones wider), the names of a few of the bigger streets along
   * them, a red dot where the board stands, north up.
   */
  const drawMap = (x: number, y: number, w: number, h: number, cx: number, cy: number) => {
    const S = 1.5;
    const px = (mx: number) => x + w / 2 + (mx - cx) / S, py = (my: number) => y + h / 2 - (my - cy) / S;
    g.save();
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.fillStyle = '#ebe3cf'; g.fillRect(x, y, w, h);
    const inView = (p: number[]) => {
      for (let i = 0; i + 1 < p.length; i += 2) if (Math.abs(p[i] - cx) < (w * S) / 2 + 40 && Math.abs(p[i + 1] - cy) < (h * S) / 2 + 40) return true;
      return false;
    };
    const path = (p: number[]) => { g.beginPath(); for (let i = 0; i + 1 < p.length; i += 2) { if (i) g.lineTo(px(p[i]), py(p[i + 1])); else g.moveTo(px(p[i]), py(p[i + 1])); } };
    g.fillStyle = '#a9cbe2'; g.strokeStyle = '#a9cbe2'; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const wp of world.water.polys) if (inView(wp.p)) { path(wp.p); g.closePath(); g.fill(); }
    for (const l of world.water.lines) if (inView(l.p)) { g.lineWidth = Math.max(2, l.w / S); path(l.p); g.stroke(); }
    const roads = world.roads.filter((r) => r.k <= 4 && !r.b && inView(r.p)).sort((a, b) => b.k - a.k);
    for (const pass of [0, 1]) {
      for (const r of roads) {
        const wd = r.k <= 1 ? 7 : r.k <= 3 ? 5 : 2;
        g.lineWidth = pass ? wd : wd + 2;
        g.strokeStyle = pass ? (r.k === 3 ? '#e9d49a' : '#ffffff') : '#8e8a80';
        path(r.p); g.stroke();
      }
    }
    g.fillStyle = '#3a3630'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const named = new Set<number>();
    let labels = 0;
    for (const r of roads.filter((q) => q.k <= 3 && q.n >= 0).sort((a, b) => a.k - b.k)) {
      if (labels >= 7 || named.has(r.n)) continue;
      // Along the longest piece of it in view.
      let bi = -1, bl = 0;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const l = Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]), mx = (r.p[i] + r.p[i + 2]) / 2, my = (r.p[i + 1] + r.p[i + 3]) / 2;
        if (l > bl && Math.abs(mx - cx) < (w * S) / 2 - 24 && Math.abs(my - cy) < (h * S) / 2 - 12) { bl = l; bi = i; }
      }
      const name = world.names[r.n];
      if (bi < 0 || bl < 36 || !name) continue;
      let ang = Math.atan2(-(r.p[bi + 3] - r.p[bi + 1]), r.p[bi + 2] - r.p[bi]);
      if (ang > Math.PI / 2 || ang < -Math.PI / 2) ang += Math.PI;
      g.save();
      g.translate(px((r.p[bi] + r.p[bi + 2]) / 2), py((r.p[bi + 1] + r.p[bi + 3]) / 2));
      g.rotate(ang);
      g.font = `600 ${r.k <= 1 ? 12 : 10}px ${HEI}`;
      g.fillText(name, 0, 0);
      g.restore();
      named.add(r.n);
      labels++;
    }
    g.fillStyle = '#d0281e'; g.beginPath(); g.arc(px(cx), py(cy), 5, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#ffffff'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#3a3630';
    g.beginPath(); g.moveTo(x + w - 16, y + 6); g.lineTo(x + w - 22, y + 24); g.lineTo(x + w - 16, y + 19); g.lineTo(x + w - 10, y + 24); g.closePath(); g.fill();
    g.font = `700 10px ${HEI}`; g.fillText('北', x + w - 16, y + 32);
    g.restore();
  };
  const smallCell = (): [number, number] => { const k = nSmall++; return [(k % 8) * 256, 1280 + Math.floor(k / 8) * 96]; };
  const border = (x: number, y: number, w: number, h: number, color: string, inset: number) => { g.strokeStyle = color; g.lineWidth = 3; g.strokeRect(x + inset, y + inset, w - 2 * inset, h - 2 * inset); };
  const fret = (x: number, y: number, w: number, h: number) => {
    // The 回纹 (fret) border of the old town's direction signs: a silver band of hooked squares.
    g.fillStyle = '#c9ccce'; g.fillRect(x, y, w, h);
    g.fillStyle = '#1f4f8f'; g.fillRect(x + 12, y + 12, w - 24, h - 24);
    g.strokeStyle = '#7d8286'; g.lineWidth = 2;
    for (const [sx, sy, len, horiz] of [[x, y + 1, w, true], [x, y + h - 11, w, true], [x + 1, y, h, false], [x + w - 11, y, h, false]] as [number, number, number, boolean][]) {
      for (let t = 0; t + 10 <= len; t += 12) {
        const px = horiz ? sx + t : sx, py = horiz ? sy : sy + t;
        g.beginPath(); g.moveTo(px + 1, py + 9); g.lineTo(px + 1, py + 1); g.lineTo(px + 9, py + 1); g.lineTo(px + 9, py + 6); g.lineTo(px + 5, py + 6); g.stroke();
      }
    }
  };
  const smudge = (x: number, y: number, w: number, h: number, seed: number) => {
    let q = seed * 7919 + 13;
    const r = () => ((q = (q * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(40,40,30,${0.03 + r() * 0.05})`; g.fillRect(x + r() * w, y + r() * h, 2 + r() * 8, 1 + r() * 3); }
    const grad = g.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(50,45,35,0.18)');
    g.fillStyle = grad; g.fillRect(x, y, w, h);
  };
  for (const [kind, n] of [...used.entries()].map(([key]) => [Math.floor(key / 100000), key % 100000])) {
    const t = (texts[n] ?? '').split('|');
    const key = `${kind}:${n}`;
    if (kind === Amenity.NameSign && nName < 64) {
      // The name strip on top of the corner light box: blue for a road running east-west, green north-south
      // (GB 17733, which Suzhou follows; 十梓街 blue, 凤凰街 green in the 2022 panoramas).
      const x = (nName % 8) * 256, y = Math.floor(nName / 8) * 64; nName++;
      g.fillStyle = t[2] === 'ew' ? '#1f4f8f' : '#1d6b4f'; g.fillRect(x, y, 256, 64);
      border(x, y, 256, 64, '#eef2ee', 4);
      fit(g, t[0], x + 128, y + 26, 220, 30, '#ffffff');
      fit(g, t[1] ?? '', x + 128, y + 51, 220, 14, '#e8efe9', 600);
      smudge(x, y, 256, 64, n);
      slots.set(key, rect(x, y, 256, 64));
    } else if (kind === Amenity.Guide && nGuide < 16) {
      const x = (nGuide % 4) * 512, y = 512 + Math.floor(nGuide / 4) * 192; nGuide++;
      fret(x, y, 512, 192);
      const [left, ahead, right] = t;
      // Straight on at the top with an up arrow; the cross road left and right under it.
      g.fillStyle = '#ffffff';
      g.fillRect(x + 250, y + 70, 12, 70);
      g.beginPath(); g.moveTo(x + 256, y + 40); g.lineTo(x + 236, y + 72); g.lineTo(x + 276, y + 72); g.fill();
      g.fillRect(x + 60, y + 128, 392, 12);
      g.beginPath(); g.moveTo(x + 36, y + 134); g.lineTo(x + 66, y + 116); g.lineTo(x + 66, y + 152); g.fill();
      g.beginPath(); g.moveTo(x + 476, y + 134); g.lineTo(x + 446, y + 116); g.lineTo(x + 446, y + 152); g.fill();
      fit(g, ahead, x + 256, y + 30, 200, 26, '#ffffff');
      fit(g, left, x + 130, y + 104, 170, 28, '#ffffff');
      fit(g, right, x + 382, y + 104, 170, 28, '#ffffff');
      smudge(x, y, 512, 192, n + 50);
      slots.set(key, rect(x, y, 512, 192));
    } else if (kind === Amenity.Board && nBoard < 8) {
      // The map board's face (观前街 2016; ISSUES B101): a dark green frame, the area's name, the map, 您在此.
      const x = (nBoard % 8) * 256, y = 1760; nBoard++;
      const [street, bx, by] = t;
      g.fillStyle = '#2d4a3b'; g.fillRect(x, y, 256, 288);
      fit(g, `${street}街区导览图`, x + 128, y + 20, 236, 22, '#f2ead8');
      fit(g, 'TOURIST MAP', x + 128, y + 40, 200, 11, '#c9d6c6', 600);
      drawMap(x + 10, y + 52, 236, 212, +bx, +by);
      fit(g, '● 您在此  YOU ARE HERE', x + 128, y + 276, 220, 12, '#f2ead8', 600);
      slots.set(key, rect(x, y, 256, 288));
    } else if (kind === Amenity.Brown || kind === Amenity.Park) {
      const [x, y] = smallCell();
      if (kind === Amenity.Brown) {
        const [name, en, arrow, dist] = t;
        g.fillStyle = '#6b3d1f'; g.fillRect(x, y, 256, 96);
        border(x, y, 256, 96, '#f1e6d6', 4);
        fit(g, name, x + 112, y + 32, 180, 30, '#ffffff');
        fit(g, en, x + 112, y + 60, 190, 13, '#f1e6d6', 600);
        fit(g, dist, x + 112, y + 80, 120, 15, '#ffffff', 600);
        fit(g, arrow, x + 226, y + 48, 40, 44, '#ffffff');
      } else {
        const [name, spaces] = t;
        g.fillStyle = '#18478a'; g.fillRect(x, y, 256, 96);
        g.fillStyle = '#ffffff'; g.fillRect(x + 10, y + 14, 56, 56);
        fit(g, 'P', x + 38, y + 43, 48, 46, '#18478a', 800);
        fit(g, name, x + 160, y + 30, 170, 22, '#ffffff');
        g.fillStyle = '#0b1220'; g.fillRect(x + 100, y + 50, 120, 32);
        fit(g, `空位 ${spaces}`, x + 160, y + 67, 112, 22, '#4cff7a', 700);
      }
      smudge(x, y, 256, 96, n + 99);
      slots.set(key, rect(x, y, 256, 96));
    }
  }
  // Fixed small cells: the round signs, the banner, the cabinet's front, the bins' labels.
  const small = (key: string, paint: (x: number, y: number) => void) => { const [x, y] = smallCell(); paint(x, y); slots.set(key, rect(x, y, 256, 96)); };
  const disc = (x: number, y: number, inner: (cx: number, cy: number) => void) => {
    g.fillStyle = '#ffffff'; g.fillRect(x, y, 96, 96);
    g.beginPath(); g.arc(x + 48, y + 48, 46, 0, Math.PI * 2); g.fillStyle = '#c8281e'; g.fill();
    g.beginPath(); g.arc(x + 48, y + 48, 36, 0, Math.PI * 2); g.fillStyle = '#ffffff'; g.fill();
    inner(x + 48, y + 48);
  };
  small('round0', (x, y) => disc(x, y, (cx, cy) => fit(g, '30', cx, cy + 2, 56, 40, '#111111', 800)));
  small('round1', (x, y) => disc(x, y, (cx, cy) => fit(g, '40', cx, cy + 2, 56, 40, '#111111', 800)));
  small('round2', (x, y) => disc(x, y, (cx, cy) => {
    // No lorries: a lorry in black, struck through.
    g.fillStyle = '#111111'; g.fillRect(cx - 24, cy - 12, 30, 20); g.fillRect(cx + 6, cy - 4, 16, 12);
    g.beginPath(); g.arc(cx - 14, cy + 12, 5, 0, Math.PI * 2); g.arc(cx + 14, cy + 12, 5, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#c8281e'; g.lineWidth = 8; g.beginPath(); g.moveTo(cx - 26, cy - 26); g.lineTo(cx + 26, cy + 26); g.stroke();
  }));
  small('banner', (x, y) => {
    // The 姑苏 banner (十全街 2022): blue, a little bridge over water and a roof, the name down it.
    g.fillStyle = '#2a5a9a'; g.fillRect(x, y, 96, 96);
    g.fillStyle = '#e9eef5'; g.beginPath(); g.arc(x + 48, y + 78, 22, Math.PI, 0); g.lineWidth = 4; g.strokeStyle = '#e9eef5'; g.stroke();
    g.fillRect(x + 20, y + 84, 56, 3);
    fit(g, '姑苏', x + 48, y + 34, 80, 30, '#ffffff', 800);
  });
  small('cabinet', (x, y) => {
    g.fillStyle = '#9ea3a6'; g.fillRect(x, y, 256, 96);
    g.fillStyle = 'rgba(40,44,48,0.35)';
    for (let k = 0; k < 6; k++) g.fillRect(x + 20, y + 14 + k * 5, 70, 2);
    for (let k = 0; k < 6; k++) g.fillRect(x + 166, y + 14 + k * 5, 70, 2);
    g.fillStyle = '#e6c21f'; g.beginPath(); g.moveTo(x + 128, y + 30); g.lineTo(x + 112, y + 58); g.lineTo(x + 144, y + 58); g.fill();
    g.strokeStyle = '#111'; g.lineWidth = 2; g.beginPath(); g.moveTo(x + 130, y + 37); g.lineTo(x + 124, y + 47); g.lineTo(x + 132, y + 47); g.lineTo(x + 126, y + 56); g.stroke();
    g.fillStyle = '#5a5f63'; g.fillRect(x + 127, y + 6, 2, 84);
    // Sprayed small ads and a strip of paper, as on every cabinet.
    g.fillStyle = 'rgba(30,30,30,0.7)'; g.font = `600 9px ${HEI}`; g.textAlign = 'left'; g.fillText('疏通下水道 138****', x + 24, y + 78);
    g.fillStyle = '#f2efe6'; g.fillRect(x + 176, y + 62, 40, 22);
    smudge(x, y, 256, 96, 7);
  });
  small('binBlue', (x, y) => { g.fillStyle = '#1f5fa0'; g.fillRect(x, y, 256, 96); fit(g, '可回收物', x + 128, y + 48, 230, 52, '#ffffff', 800); });
  small('binGrey', (x, y) => { g.fillStyle = '#52575c'; g.fillRect(x, y, 256, 96); fit(g, '其他垃圾', x + 128, y + 48, 230, 52, '#ffffff', 800); });
  const texture = releaseCanvasAfterUpload(new THREE.CanvasTexture(c));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return { texture, cell: (kind, n) => slots.get(`${kind}:${n}`) ?? slots.get('cabinet')!, small: (k) => slots.get(k)! };
}

/** Transformed copies of template geometries, merged; each with a colour and the atlas cell its uvs go to. */
class Merger {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private readonly v = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly nm = new THREE.Matrix3();

  /** `cell`: a cell of the fixtures' canvas, or a rectangle of uvs (0..1) on another texture. */
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.Color, cell: Cell | Rect = 'white'): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.getAttribute('position'), nr = g.getAttribute('normal'), t = g.getAttribute('uv');
    const own = typeof cell !== 'string';
    const [u0, v0, u1, v1] = own ? cell : uvOf(cell);
    this.nm.getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      this.v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.n.fromBufferAttribute(nr, i).applyMatrix3(this.nm).normalize();
      this.pos.push(this.v.x, this.v.y, this.v.z);
      this.nor.push(this.n.x, this.n.y, this.n.z);
      // (Inset half a pixel so mipmaps don't bleed the neighbours in.)
      const u = t ? Math.min(1, Math.max(0, t.getX(i))) : 0.5, w = t ? Math.min(1, Math.max(0, t.getY(i))) : 0.5;
      if (own) this.uv.push(u0 + u * (u1 - u0), v0 + w * (v1 - v0));
      else this.uv.push(u0 + 0.5 / W + u * (u1 - u0 - 1 / W), v0 + 0.5 / H + w * (v1 - v0 - 1 / H));
      this.col.push(color.r, color.g, color.b);
    }
  }

  get empty(): boolean { return this.pos.length === 0; }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return releaseAfterUpload(g);
  }
}

const C = (hex: string) => new THREE.Color(hex);
const COLOR = {
  white: C('#ffffff'),
  steel: C('#3c3f42'),
  roofSteel: C('#3f4446'),
  concrete: C('#a8a49b'),
  blue: C('#2f6fb3'),
  stainless: C('#b9bdc0'),
  shedSteel: C('#5a5f63'),
  box: C('#cfd2d2'),
  red: C('#a8221b'),
  lockerSide: C('#d6d9db'),
  lockerBase: C('#6a6e70'),
  canopy: C('#4a4e52'),
  iron: C('#34373a'),
  wood: C('#8a5a36'),
  fitWood: C('#7a4e2e'),
  disc: C('#8d9196'),
  yellow: C('#e8b82a'),
  legBlue: C('#2a64b8'),
  granite: C('#b9b5ac'),
  catMetal: C('#1d1e20'),
  plinthDark: C('#4a4c4f'),
  steel2: C('#9ea4aa'),
  post: C('#8a8c8e'),
  tent: C('#f2f2ee'),
  counter: C('#b8a588'),
  lampGrey: C('#3a3d40'),
  tread: C('#2a2c2e'),
  lid: (col: string) => C(col).multiplyScalar(0.7),
};

const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
const plane = (x: number, y: number) => new THREE.PlaneGeometry(x, y);
const cyl = (r: number, h: number, seg = 8) => new THREE.CylinderGeometry(r, r, h, seg);

/**
 * What a car can knock down along the street (ISSUES V14): bins, hydrants, sign posts, the small
 * lamps and banners. They aren't walls but posts (world/posts.ts), which snap off when hit hard.
 */
const BREAKABLE = new Set<number>([Amenity.Bins, Amenity.WoodBin, Amenity.Hydrant, Amenity.NameSign, Amenity.Brown, Amenity.Round, Amenity.SlimLamp, Amenity.GardenLamp]);
/** How hard a hit (impulse, a car's mass × m/s) snaps each off: a hydrant is cast iron bolted down, a bin just goes over. */
const STRENGTH: Partial<Record<number, number>> = {
  [Amenity.Bins]: 0.15, [Amenity.WoodBin]: 0.2, [Amenity.Hydrant]: 2.2, [Amenity.NameSign]: 1.8, [Amenity.Brown]: 1.3, [Amenity.Round]: 1.0,
  [Amenity.SlimLamp]: 1.6, [Amenity.GardenLamp]: 0.9,
};
/** How far each reaches out from its foot (m): the plate of a sign is wider than its post. */
const REACH: Partial<Record<number, number>> = {
  [Amenity.Bins]: 0.72, [Amenity.WoodBin]: 0.45, [Amenity.Hydrant]: 0.3, [Amenity.NameSign]: 0.66, [Amenity.Brown]: 0.7, [Amenity.Round]: 0.36,
  [Amenity.SlimLamp]: 0.2, [Amenity.GardenLamp]: 0.36,
};

/** A fixture that can be knocked down: where it stands, which way it faces, its round footprint, height and strength. */
export interface Breakable {
  /** Its start in world.amenities. */
  start: number;
  x: number;
  y: number;
  z: number;
  face: number;
  /** Circles in the map: [x, y, r] each. */
  circles: number[];
  top: number;
  strength: number;
  /** Its bounding radius about (x, y), for hiding it where it stood. */
  reach: number;
}

/** Fixtures hidden at once where they stood (knocked down): the rest stand up again. */
export const MAX_HIDDEN = 16;

export interface Amenities {
  group: THREE.Group;
  /** The solid sides of the fixtures that can't be knocked down ([x0, y0, x1, y1, top] each), for walls.addSolid. */
  colliders: number[];
  breakables: Breakable[];
  /** A fixture built on its own about its foot (local frame: the scene's, turned to face it), to fall over. */
  debris(b: Breakable): THREE.Group;
  /** Hides whatever stands within `r` of map point (x, y) below height `top`, in slot k (0..MAX_HIDDEN-1); r = 0 shows it again. */
  hide(k: number, x: number, y: number, r: number, top: number): void;
}

/** The fixtures, merged in tiles; `colliders` gives their solid sides ([x0, y0, x1, y1, top] each) for walls.addSolid. */
export function buildAmenities(world: WorldData, terrain: Terrain, anisotropy: number): Amenities {
  const group = new THREE.Group();
  group.name = 'amenities';
  const data = world.amenities ?? [];
  const colliders: number[] = [];
  const breakables: Breakable[] = [];
  const hidden = { value: Array.from({ length: MAX_HIDDEN }, () => new THREE.Vector4()) };
  const hiddenN = { value: 0 };
  const hide = (k: number, x: number, y: number, r: number, top: number) => {
    hidden.value[k].set(x, -y, r, top);
    let n = 0;
    hidden.value.forEach((h, i) => { if (h.z > 0) n = i + 1; });
    hiddenN.value = n;
  };
  if (!data.length) return { group, colliders, breakables, debris: () => new THREE.Group(), hide };
  const tiles = new Map<string, Merger>();
  const base = new THREE.Matrix4(), m = new THREE.Matrix4(), t = new THREE.Matrix4(), r = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);
  let merger!: Merger;
  /** Local frame: +z out of the front (face), x across it, y up. Map y is scene -z. */
  const at = (x: number, y: number, z: number, rx = 0, rz = 0) => {
    m.copy(base).multiply(t.makeTranslation(x, y, z));
    if (rx) m.multiply(r.makeRotationX(rx));
    if (rz) m.multiply(r.makeRotationZ(rz));
    return m;
  };
  const add = (g: THREE.BufferGeometry, mat: THREE.Matrix4, color: THREE.Color, cell: Cell = 'white') => merger.add(g, mat, color, cell);
  let fx = 0, fy = 0, ox = 0, oy = 0;
  /** The fixture being built if it can be knocked down (its footprint goes there as circles), or null; `local`: built on its own (debris). */
  let breakable: Breakable | null = null, local = false;
  /** A solid local rectangle x0..x1 × z0..z1 for the colliders: all four sides, or just those named. */
  const solid = (x0: number, x1: number, z0: number, z1: number, top: number, sides = 'nesw') => {
    const lx = -fy, ly = fx;
    const P = (a: number, b: number) => [ox + lx * a + fx * b, oy + ly * a + fy * b];
    if (local) return;
    if (breakable) {
      // A row of circles down its long side.
      const w = x1 - x0, d = z1 - z0, long = Math.max(w, d), short = Math.min(w, d), n = Math.max(1, Math.round(long / Math.max(short, 0.3)));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const [cx, cy] = w >= d ? P(x0 + w * t, (z0 + z1) / 2) : P((x0 + x1) / 2, z0 + d * t);
        const r = Math.max(short / 2, Math.min(long / (2 * n), 0.35)) * 1.05;
        breakable.circles.push(cx, cy, r);
        breakable.reach = Math.max(breakable.reach, Math.hypot(cx - ox, cy - oy) + r + 0.1);
      }
      breakable.top = Math.max(breakable.top, top);
      return;
    }
    const [a, b, c, d] = [P(x0, z1), P(x1, z1), P(x1, z0), P(x0, z0)];
    if (sides.includes('n')) colliders.push(...a, ...b, top);
    if (sides.includes('e')) colliders.push(...b, ...c, top);
    if (sides.includes('s')) colliders.push(...c, ...d, top);
    if (sides.includes('w')) colliders.push(...d, ...a, top);
  };

  const S = AMENITY_STRIDE;
  // The light boxes' road names, each once.
  const heads: string[] = [];
  for (let i = 0; i + S - 1 < data.length; i += S) if (data[i + 3] === Amenity.NameBox && !heads.includes(world.names[data[i + 4]])) heads.push(world.names[data[i + 4]]);
  let lit = new Merger(), gold = new Merger(), glow = new Merger();
  const litFaces = data.some((_, i) => i % S === 3 && (data[i] === Amenity.NameBox || data[i] === Amenity.PosterBox || data[i] === Amenity.NameSign)) ? litAtlas(world, heads, anisotropy) : null;
  // The street signs' faces (G14), each text once.
  const kitUsed = new Map<number, number>();
  for (let i = 0; i + S - 1 < data.length; i += S) {
    const k = data[i + 3];
    if (k === Amenity.NameSign || k === Amenity.Guide || k === Amenity.Brown || k === Amenity.Park || k === Amenity.Board) kitUsed.set(k * 100000 + data[i + 4], 1);
  }
  const hasKit = data.some((_, i) => i % S === 3 && data[i] >= Amenity.Bins);
  const kitFaces = hasKit ? kitAtlas(world, kitUsed, anisotropy) : null;
  let kit = new Merger();
  /** Little flowers over a planter's top: `count` four-sided heads within hx × hz, at about height y. */
  const blooms = (hx: number, hz: number, y: number, seed: number, colours: string[], count = 8) => {
    let s = (seed * 2654435761) >>> 0;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let k = 0; k < count; k++) add(new THREE.OctahedronGeometry(0.07), at((rnd() * 2 - 1) * hx, y + rnd() * 0.08, (rnd() * 2 - 1) * hz), C(colours[k % colours.length]));
  };
  /** Street furniture (ISSUES G14; art-style.html「街道设施」): local +z is `face`, x across it, y up. */
  const addKit = (kind: number, n: number, i: number) => {
    const K = kitFaces!;
    const face2 = (w: number, h: number, y0: number, z: number, cell: Rect, back: Rect | null = cell) => {
      kit.add(plane(w, h), at(0, y0, z), COLOR.white, cell);
      if (back) kit.add(plane(w, h).rotateY(Math.PI), at(0, y0, -z), COLOR.white, back);
    };
    if (kind === Amenity.Bins) {
      // A pair of sorting bins: dark grey frames, brown slatted sides, a slot under the sloping top, the labels.
      for (const [bx, label] of [[-0.3, 'binBlue'], [0.3, 'binGrey']] as [number, string][]) {
        add(box(0.52, 0.85, 0.42), at(bx, 0.45, 0), COLOR.wood);
        for (const cx of [-0.25, 0.25]) for (const cz of [-0.2, 0.2]) add(box(0.04, 0.95, 0.04), at(bx + cx, 0.475, cz), COLOR.steel);
        add(box(0.56, 0.06, 0.46), at(bx, 0.94, 0, 0.12), COLOR.steel);
        add(box(0.3, 0.03, 0.02), at(bx, 0.8, 0.215), COLOR.iron);
        kit.add(plane(0.4, 0.14), at(bx, 0.66, 0.215), COLOR.white, K.small(label));
      }
      solid(-0.6, 0.6, -0.23, 0.23, 1.0);
    } else if (kind === Amenity.WoodBin) {
      // 观前街's wooden box bin with a lid on four short legs.
      add(box(0.6, 0.72, 0.48), at(0, 0.5, 0), COLOR.wood);
      add(box(0.66, 0.06, 0.54), at(0, 0.89, 0), C('#5e3b22'));
      for (const cx of [-0.26, 0.26]) for (const cz of [-0.2, 0.2]) add(box(0.06, 0.16, 0.06), at(cx, 0.08, cz), C('#3b2616'));
      add(box(0.3, 0.06, 0.02), at(0, 0.72, 0.245), C('#2a1a10'));
      solid(-0.33, 0.33, -0.27, 0.27, 0.92);
    } else if (kind === Amenity.Hydrant) {
      const red = C('#b3241c');
      add(cyl(0.11, 0.62, 10), at(0, 0.31, 0), red);
      add(cyl(0.16, 0.08, 10), at(0, 0.04, 0), C('#7d1c16'));
      add(new THREE.SphereGeometry(0.12, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), at(0, 0.62, 0), red);
      for (const sx of [-1, 1]) add(cyl(0.05, 0.12, 8).rotateZ(Math.PI / 2), at(sx * 0.15, 0.42, 0), red);
      add(cyl(0.06, 0.1, 8).rotateX(Math.PI / 2), at(0, 0.36, 0.14), red);
      solid(-0.17, 0.17, -0.17, 0.17, 0.75);
    } else if (kind === Amenity.Cabinet) {
      add(box(1.0, 1.35, 0.42), at(0, 0.775, 0), C('#9ea3a6'));
      add(box(1.06, 0.1, 0.48), at(0, 0.05, 0), COLOR.concrete);
      add(box(1.08, 0.05, 0.5), at(0, 1.475, 0), C('#8a8f92'));
      kit.add(plane(0.96, 1.25), at(0, 0.775, 0.215), COLOR.white, K.small('cabinet'));
      solid(-0.53, 0.53, -0.24, 0.24, 1.5);
    } else if (kind === Amenity.NameSign) {
      // Suzhou's corner road-name light box (凤凰街 at 十全街, 十梓街 at 五卅路, 2022 panoramas): a charcoal box on a
      // low plinth, a lit advert in each face, the name strip across the top; it stands along the road it names
      // (local x along the kerb), both faces read from the carriageway and the shops. No pole.
      const frame = C('#3a3d40'), cell = K.cell(kind, n);
      add(box(0.86, 0.12, 0.3), at(0, 0.06, 0), C('#2c2e30'));
      add(box(0.8, 1.72, 0.24), at(0, 0.98, 0), frame);
      add(box(0.94, 0.32, 0.1), at(0, 2.0, 0), frame);
      face2(0.92, 0.3, 2.0, 0.052, cell);
      if (litFaces) {
        const ad = litFaces.ad(i / S + 3);
        for (const sz of [1, -1]) lit.add(plane(0.66, 1.46).rotateY(sz > 0 ? 0 : Math.PI), at(0, 1.0, sz * 0.122), COLOR.white, ad);
      }
      solid(-0.43, 0.43, -0.15, 0.15, 2.15);
    } else if (kind === Amenity.Guide) {
      // The cantilever direction sign: an octagonal grey pole at the kerb, the arm out over the lanes (local -x), the
      // fret-bordered blue board hanging from it facing the traffic.
      const grey = C('#7f8589');
      add(new THREE.CylinderGeometry(0.13, 0.17, 6.6, 8), at(0, 3.3, 0), grey);
      add(box(4.6, 0.16, 0.16), at(-2.2, 6.3, 0), grey);
      add(box(3.4, 0.08, 0.08).rotateZ(0.32), at(-1.2, 5.75, 0), grey);
      add(box(3.36, 1.3, 0.08), at(-3.0, 5.35, -0.05), C('#c9ccce'));
      kit.add(plane(3.3, 1.24), at(-3.0, 5.35, 0.0), COLOR.white, K.cell(kind, n));
      add(cyl(0.3, 0.3, 8), at(0, 0.15, 0), grey);
      solid(-0.18, 0.18, -0.18, 0.18, 6.6);
    } else if (kind === Amenity.Board) {
      // The tourist map board (观前街 2016; ISSUES B101): two dark green posts, the framed map between them toward the
      // walkway (+z), a cap over it.
      const frame = C('#2d4a3b');
      for (const sx of [-0.62, 0.62]) add(box(0.08, 2.3, 0.08), at(sx, 1.15, 0), frame);
      add(box(1.36, 1.5, 0.06), at(0, 1.65, 0), frame);
      add(box(1.44, 0.06, 0.14), at(0, 2.43, 0), frame);
      kit.add(plane(1.2, 1.35), at(0, 1.62, 0.031), COLOR.white, K.cell(kind, n));
      solid(-0.7, 0.7, -0.08, 0.08, 2.45);
    } else if (kind === Amenity.Brown) {
      // The plate clamped on the front of its post, not run through by it.
      add(cyl(0.045, 3.0, 8), at(0, 1.5, 0), C('#5d4a3a'));
      add(box(1.24, 0.48, 0.04), at(0, 2.65, 0.07), C('#6b3d1f'));
      face2(1.2, 0.45, 2.65, 0.092, K.cell(kind, n), null);
      solid(-0.06, 0.06, -0.06, 0.06, 3.0);
    } else if (kind === Amenity.Round) {
      const key = `round${Math.min(2, Math.max(0, n))}`;
      add(cyl(0.04, 2.6, 8), at(0, 1.3, 0), C('#e8e8e4'));
      // The disc clamped on the front of its post, not run through by it.
      add(cyl(0.31, 0.03, 16).rotateX(Math.PI / 2), at(0, 2.35, 0.06), C('#9a9ea1'));
      const [u0, v0, u1, v1] = K.small(key);
      // (Only the left 96 px of the 256-wide cell hold the disc.)
      kit.add(new THREE.CircleGeometry(0.3, 16), at(0, 2.35, 0.077), COLOR.white, [u0, v0, u0 + (u1 - u0) * (96 / 256), v1]);
      solid(-0.06, 0.06, -0.06, 0.06, 2.6);
    } else if (kind === Amenity.Park) {
      // The car-park guidance screen on two legs: blue, a white P, the car park, the free spaces in green.
      for (const sx of [-0.7, 0.7]) add(box(0.1, 2.6, 0.1), at(sx, 1.3, 0), C('#5a5f63'));
      add(box(1.7, 1.05, 0.12), at(0, 2.05, 0), C('#18478a'));
      face2(1.62, 0.98, 2.05, 0.065, K.cell(kind, n), null);
      solid(-0.8, 0.8, -0.1, 0.1, 2.6);
    } else if (kind === Amenity.Dock) {
      // A row of public bike docks along the street (local z), the yellow-green bikes in them across it, the light
      // green service kiosk at one end (东北街 2019, 景德路 2020).
      const len = n * 0.8;
      add(box(0.12, 0.12, len + 0.4), at(-0.55, 0.06, 0), C('#8a8f92'));
      for (let k = 0; k < n; k++) {
        const z = -len / 2 + 0.4 + k * 0.8;
        add(box(0.16, 0.7, 0.16), at(-0.55, 0.35, z), C('#9aa0a4'));
        // The bike: two wheels, a frame, a basket.
        for (const wx of [-0.15, 0.85]) add(new THREE.TorusGeometry(0.3, 0.025, 4, 12).rotateY(Math.PI / 2), at(wx, 0.32, z), C('#222426'));
        add(box(0.9, 0.06, 0.06), at(0.35, 0.55, z, 0, 0.25), C('#c8d23a'));
        add(box(0.06, 0.5, 0.06), at(0.55, 0.6, z), C('#c8d23a'));
        add(box(0.28, 0.2, 0.3), at(-0.2, 0.8, z), C('#c8d23a'));
      }
      add(box(0.7, 2.0, 0.6), at(-0.4, 1.0, len / 2 + 0.6), C('#9fd3a8'));
      add(box(0.75, 0.08, 0.65), at(-0.4, 2.04, len / 2 + 0.6), C('#5a5f63'));
      solid(-0.65, 1.2, -len / 2 - 0.1, len / 2 + 0.95, 1.0);
    } else if (kind === Amenity.HangLamp) {
      // Black post with a scrolled arm out toward the road (local +z), a lantern hanging from it (景德路 2020, 带城桥路 2022).
      const black = C('#232527');
      add(new THREE.CylinderGeometry(0.06, 0.09, 4.7, 8), at(0, 2.35, 0), black);
      add(box(0.06, 0.06, 1.2), at(0, 4.55, 0.55), black);
      add(new THREE.TorusGeometry(0.22, 0.025, 4, 10, Math.PI * 1.5).rotateY(Math.PI / 2), at(0, 4.28, 0.35), black);
      add(cyl(0.015, 0.25, 4), at(0, 4.4, 1.1), black);
      add(new THREE.ConeGeometry(0.26, 0.18, 6), at(0, 4.2, 1.1), black);
      glow.add(new THREE.CylinderGeometry(0.2, 0.17, 0.42, 6), at(0, 3.9, 1.1), COLOR.white);
      add(new THREE.CylinderGeometry(0.12, 0.18, 0.08, 6), at(0, 3.65, 1.1), black);
      solid(-0.08, 0.08, -0.08, 0.08, 4.7);
    } else if (kind === Amenity.TallLamp) {
      // 10 m grey pole, two raking arms either way (over the road, local +z, and back over the pavement), flat LED heads.
      const grey = C('#7f8589');
      add(new THREE.CylinderGeometry(0.08, 0.14, 10, 8), at(0, 5, 0), grey);
      for (const sz of [1, -1]) {
        add(box(0.07, 0.07, 1.9), at(0, 9.65, sz * 0.9, sz * -0.25), grey);
        add(box(0.34, 0.08, 0.7), at(0, 9.85, sz * 1.95), grey);
        glow.add(box(0.28, 0.02, 0.6), at(0, 9.8, sz * 1.95), COLOR.white);
      }
      solid(-0.15, 0.15, -0.15, 0.15, 10);
    } else if (kind === Amenity.Lattice) {
      // One panel of the brown lattice railing (干将东路 2021): a post with a pointed cap, top and bottom rails, and the
      // classical lattice between them, a framed cell with a cross in it every 0.4 m.
      const L = n / 10, brown = C('#4b3326');
      add(box(0.08, 1.05, 0.08), at(-L / 2, 0.525, 0), brown);
      add(new THREE.ConeGeometry(0.07, 0.12, 4), at(-L / 2, 1.11, 0), brown);
      for (const [y, t] of [[1.0, 0.06], [0.14, 0.05], [0.9, 0.03], [0.24, 0.03]]) add(box(L, t, 0.04), at(0, y, 0), brown);
      const cells = Math.max(1, Math.round(L / 0.4)), cw = L / cells;
      for (let k = 0; k < cells; k++) {
        const cx = -L / 2 + cw * (k + 0.5);
        add(box(0.025, 0.66, 0.03), at(cx - cw / 2 + 0.02, 0.57, 0), brown);
        for (const y of [0.4, 0.74]) add(box(cw * 0.6, 0.022, 0.03), at(cx, y, 0), brown);
        for (const sx of [-1, 1]) add(box(0.022, 0.34, 0.03), at(cx + sx * cw * 0.3, 0.57, 0), brown);
        add(box(0.022, 0.34, 0.03), at(cx, 0.57, 0), brown);
        add(box(cw * 0.6, 0.022, 0.03), at(cx, 0.57, 0), brown);
      }
      solid(-L / 2, L / 2, -0.05, 0.05, 1.1);
    } else if (kind === Amenity.BlueRail) {
      // One panel of 景德路's railing (2020): a light blue post with a ball on top on a white concrete foot, light blue
      // top and bottom rails, close white bars.
      const L = n / 10, blue = C('#9db7cc'), white = C('#e4ebf0');
      add(cyl(0.05, 1.0, 8), at(-L / 2, 0.55, 0), blue);
      add(new THREE.SphereGeometry(0.06, 6, 4), at(-L / 2, 1.08, 0), blue);
      add(box(0.22, 0.14, 0.4), at(-L / 2, 0.07, 0), C('#e6e3dc'));
      for (const y of [1.0, 0.2]) add(box(L, 0.05, 0.04), at(0, y, 0), blue);
      for (let x = -L / 2 + 0.125; x < L / 2 - 0.05; x += 0.125) add(box(0.025, 0.78, 0.025), at(x, 0.6, 0), white);
      solid(-L / 2, L / 2, -0.05, 0.05, 1.05);
    } else if (kind === Amenity.WhiteBox) {
      // A white square planter (相门 2021): the box, a pale rim, soil; the green clump is a shrub among the trees,
      // and flowers stand in it (red and purple, as the row by 相门 had).
      add(box(0.7, 0.5, 0.7), at(0, 0.25, 0), C('#ecebe5'));
      add(box(0.76, 0.05, 0.76), at(0, 0.52, 0), C('#d9d7d0'));
      add(box(0.62, 0.02, 0.62), at(0, 0.53, 0), C('#4a3c2c'));
      blooms(0.24, 0.62, 0.86, n + Math.round(ox * 7 + oy * 3), ['#c8324a', '#8a4fa8', '#e05a7a']);
      solid(-0.38, 0.38, -0.38, 0.38, 0.55);
    } else if (kind === Amenity.WoodBox) {
      // A red-brown planter of wooden slats, 1.2 m square (带城桥路 2022); its young tree is among the trees.
      const wood = C('#8b4a33'), seam = C('#5e3022');
      add(box(1.2, 0.8, 1.2), at(0, 0.4, 0), wood);
      add(box(1.1, 0.02, 1.1), at(0, 0.79, 0), C('#4a3c2c'));
      for (let k = -2; k <= 2; k++) {
        const d = k * 0.22;
        for (const s of [-1, 1]) {
          add(box(0.02, 0.78, 0.01), at(d, 0.4, s * 0.605), seam);
          add(box(0.01, 0.78, 0.02), at(s * 0.605, 0.4, d), seam);
        }
      }
      add(box(1.24, 0.05, 1.24), at(0, 0.025, 0), C('#4e2a1d'));
      solid(-0.62, 0.62, -0.62, 0.62, 0.8);
    } else if (kind === Amenity.Trough) {
      // A low dark brown trough of red and yellow flowers (十全街 2022), a short iron rail on to the next one.
      add(box(1.1, 0.45, 0.48), at(0, 0.225, 0), C('#3f2c22'));
      add(box(1.14, 0.04, 0.52), at(0, 0.46, 0), C('#2e2019'));
      add(box(1.0, 0.1, 0.4), at(0, 0.5, 0), C('#3f6a2c'));
      blooms(0.45, 0.17, 0.6, Math.round(ox * 7 + oy * 3), ['#d8322c', '#f2c230', '#e0402c'], 12);
      if (n) {
        const iron = C('#2b2c2e');
        for (const y of [0.22, 0.4]) add(box(0.6, 0.025, 0.025), at(0.85, y, 0), iron);
        add(box(0.04, 0.44, 0.04), at(0.85, 0.22, 0), iron);
      }
      solid(-0.57, n ? 1.15 : 0.57, -0.26, 0.26, 0.5);
    } else if (kind === Amenity.Flag) {
      // The 姑苏 banners either side of a lamp post on 十全街 (the post is the plain lamp's).
      for (const sx of [-1, 1]) {
        add(box(0.03, 0.03, 0.62), at(sx * 0.0, 4.55, sx * 0.34), C('#3d4145'));
        add(box(0.03, 0.03, 0.62), at(sx * 0.0, 3.05, sx * 0.34), C('#3d4145'));
        kit.add(plane(0.55, 1.45).rotateY(Math.PI / 2), at(0.0, 3.8, sx * 0.36), COLOR.white, K.small('banner'));
        kit.add(plane(0.55, 1.45).rotateY(-Math.PI / 2), at(-0.005, 3.8, sx * 0.36), COLOR.white, K.small('banner'));
      }
    }
  };
  /** Builds fixture i into the mergers: in its tile, or (debris) on its own about its foot. */
  const one = (i: number) => {
    const [x, y, face, kind, n] = data.slice(i, i + S);
    if (!local) {
      const key = `${Math.floor(x / TILE)},${Math.floor(y / TILE)}`;
      merger = tiles.get(key) ?? new Merger();
      tiles.set(key, merger);
    }
    const z = terrain.heightAt(x, y, 0);
    base.makeRotationAxis(up, Math.PI / 2 + face);
    if (!local) base.setPosition(x, z, -y);
    fx = Math.cos(face); fy = Math.sin(face); ox = x; oy = y;
    breakable = !local && BREAKABLE.has(kind) ? { start: i, x, y, z, face, circles: [], top: 0, strength: STRENGTH[kind] ?? 1, reach: REACH[kind] ?? 0 } : null;
    if (kind === Amenity.Waste) {
      // The shed (3.4 x 1.3 m) to the left, the sink to the right.
      const L = 3.4, D = 1.3, Hs = 2.35, sx = -0.45;
      add(box(L + 0.2, 0.15, D + 0.2), at(sx, 0.075, 0), COLOR.concrete);
      for (const px of [sx - L / 2, sx + L / 2]) for (const pz of [-D / 2 + 0.05, D / 2]) add(box(0.08, Hs, 0.08), at(px, Hs / 2, pz), COLOR.steel);
      add(box(L + 0.4, 0.07, D + 0.5), at(sx, Hs + 0.04, 0.05, -0.08), COLOR.roofSteel);
      add(box(L + 0.1, 0.14, 0.06), at(sx, Hs - 0.08, D / 2), COLOR.steel);
      add(box(L, 1.4, 0.04), at(sx, 1.55, -D / 2 + 0.03), COLOR.steel);
      add(plane(L, 1.4), at(sx, 1.55, -D / 2 + 0.06), COLOR.white, 'board');
      add(box(L, 0.7, 0.03), at(sx, 0.5, -D / 2 + 0.05), COLOR.blue);
      BINS.forEach(([, col], k) => {
        const bx = sx - 1.2 + k * 0.8;
        add(box(0.58, 0.92, 0.7), at(bx, 0.15 + 0.46, 0.05), C(col));
        add(plane(0.58, 0.92), at(bx, 0.15 + 0.46, 0.41), COLOR.white, `bin${k}` as Cell);
        // The kitchen-waste bin stands open, its lid flipped back.
        if (k === 0) add(box(0.62, 0.06, 0.76), at(bx, 1.35, -0.38, -1.35), COLOR.lid(col));
        else add(box(0.62, 0.06, 0.78), at(bx, 1.1, 0.03), COLOR.lid(col));
        for (const s of [-1, 1]) add(cyl(0.1, 0.06, 8).rotateZ(Math.PI / 2), at(bx + s * 0.27, 0.25, -0.25), COLOR.iron);
      });
      add(box(0.5, 0.8, 0.42), at(sx + L / 2 + 0.55, 0.4, 0.1), COLOR.stainless);
      add(box(0.06, 0.25, 0.06), at(sx + L / 2 + 0.55, 0.92, -0.05), COLOR.stainless);
      solid(sx - L / 2 - 0.1, sx + L / 2 + 0.1, -D / 2 - 0.1, D / 2 + 0.1, 2.4);
      solid(sx + L / 2 + 0.3, sx + L / 2 + 0.8, -0.11, 0.31, 0.85);
    } else if (kind === Amenity.Shed) {
      const L = n * 1.1 + 0.4, D = 2.6, H0 = 2.5, H1 = 2.2, posts = Math.ceil(n / 2);
      for (let k = 0; k <= posts; k++) {
        const px = -L / 2 + 0.1 + k * ((L - 0.2) / posts);
        add(box(0.1, H0, 0.1), at(px, H0 / 2, -D / 2), COLOR.shedSteel);
        add(box(0.1, H1, 0.1), at(px, H1 / 2, D / 2), COLOR.shedSteel);
      }
      add(box(L, 0.1, 0.12), at(0, H1 - 0.05, D / 2), COLOR.shedSteel);
      add(box(L, 0.1, 0.12), at(0, H0 - 0.05, -D / 2), COLOR.shedSteel);
      add(box(L, 0.06, 0.06), at(0, 1.1, -D / 2), COLOR.shedSteel);
      // The roof falls toward the front; the profiled sheet both sides.
      const ang = Math.atan2(H0 - H1, D), slope = Math.hypot(D, H0 - H1) + 0.5;
      for (const side of [1, -1]) add(plane(L + 0.3, slope).rotateX(side > 0 ? -Math.PI / 2 : Math.PI / 2), at(0, (H0 + H1) / 2 + 0.08 - (side > 0 ? 0 : 0.03), 0, ang), COLOR.white, 'roof');
      // Pay-to-charge boxes on the back beam, one for two bays; the sign on the front beam; the extinguisher.
      for (let k = 0; k < n; k += 2) {
        const bx = -L / 2 + 1.3 + k * 1.1;
        add(box(0.3, 0.45, 0.14), at(bx, 1.35, -D / 2 + 0.1), COLOR.box);
        add(plane(0.3, 0.45), at(bx, 1.35, -D / 2 + 0.175), COLOR.white, 'charge');
      }
      add(plane(1.8, 0.4), at(0, H1 - 0.32, D / 2 + 0.07), COLOR.white, 'sign');
      add(box(0.3, 0.6, 0.18), at(-L / 2 + 0.1, 1.05, D / 2 + 0.15), COLOR.red);
      add(plane(0.3, 0.6), at(-L / 2 + 0.1, 1.05, D / 2 + 0.245), COLOR.white, 'ext');
      // Solid at the back and the ends (the bikes go in at the front).
      solid(-L / 2, L / 2, -D / 2 - 0.05, D / 2, 2.4, 'esw');
    } else if (kind === Amenity.Locker) {
      const Wl = 2.4, Hl = 1.9, Dl = 0.5;
      add(box(Wl, 0.1, Dl), at(0, 0.05, 0), COLOR.lockerBase);
      add(box(Wl, Hl, Dl), at(0, 0.1 + Hl / 2, 0), COLOR.lockerSide);
      add(plane(Wl, Hl), at(0, 0.1 + Hl / 2, Dl / 2 + 0.005), COLOR.white, 'locker');
      add(box(Wl + 0.3, 0.06, Dl + 0.5), at(0, Hl + 0.32, 0.15, 0.08), COLOR.canopy);
      for (const s of [-1, 1]) add(box(0.05, 0.3, 0.05), at(s * (Wl / 2 + 0.05), Hl + 0.17, -0.15), COLOR.canopy);
      solid(-Wl / 2, Wl / 2, -Dl / 2, Dl / 2, 2.0);
    } else if (kind === Amenity.Bench) {
      for (const s of [-1, 1]) {
        add(box(0.06, 0.44, 0.06), at(s * 0.8, 0.22, 0.2), COLOR.iron);
        add(box(0.06, 0.82, 0.06), at(s * 0.8, 0.41, -0.22, 0.12), COLOR.iron);
        add(box(0.06, 0.06, 0.52), at(s * 0.8, 0.42, 0), COLOR.iron);
        add(box(0.06, 0.05, 0.42), at(s * 0.8, 0.66, 0.05), COLOR.iron);
      }
      for (let k = 0; k < 4; k++) add(box(1.8, 0.035, 0.09), at(0, 0.455, 0.2 - k * 0.12), COLOR.wood);
      for (let k = 0; k < 3; k++) add(box(1.8, 0.09, 0.03), at(0, 0.58 + k * 0.12, -0.25 - k * 0.015, 0.12), COLOR.wood);
      solid(-0.9, 0.9, -0.3, 0.3, 0.5);
    } else if (kind === Amenity.Twister) {
      add(cyl(0.085, 1.25), at(0, 0.625, 0), COLOR.fitWood);
      // The handle ring and its spokes.
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        add(box(0.22, 0.05, 0.05).rotateY(-a - Math.PI / 2), at(Math.cos(a) * 0.34, 1.22, Math.sin(a) * 0.34), COLOR.fitWood);
      }
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        add(box(0.34, 0.04, 0.04).rotateY(-a), at(Math.cos(a) * 0.17, 1.22, Math.sin(a) * 0.17), COLOR.fitWood);
        add(cyl(0.22, 0.05, 12), at(Math.cos(a + 0.5) * 0.55, 0.12, Math.sin(a + 0.5) * 0.55), COLOR.disc);
        add(cyl(0.06, 0.1, 6), at(Math.cos(a + 0.5) * 0.55, 0.05, Math.sin(a + 0.5) * 0.55), COLOR.fitWood);
      }
      solid(-0.12, 0.12, -0.12, 0.12, 1.3);
    } else if (kind === Amenity.LegBars) {
      for (const [px, h] of [[-0.9, 1.0], [0, 1.25], [0.9, 1.5]]) add(cyl(0.075, h), at(px, h / 2, 0), COLOR.fitWood);
      for (const [px, py] of [[-0.45, 0.75], [0.45, 1.05]]) add(cyl(0.04, 0.9).rotateZ(Math.PI / 2), at(px, py, 0), COLOR.fitWood);
      solid(-1.0, 1.0, -0.1, 0.1, 1.5);
    } else if (kind === Amenity.NameBox && litFaces) {
      // 十全街's: a dark blue frame, the road's name on top, two lit adverts back to back (both faces along the street).
      const frame = C('#1d3557'), head = litFaces.head(heads.indexOf(world.names[n])), ad = litFaces.ad(i / S);
      add(box(0.34, 0.4, 1.25), at(0, 2.55, 0), frame);
      add(box(0.3, 2.0, 1.25), at(0, 1.33, 0), frame);
      add(box(0.38, 0.3, 1.3), at(0, 0.15, 0), frame);
      for (const sd of [1, -1]) {
        lit.add(plane(1.2, 0.36).rotateY(sd > 0 ? Math.PI / 2 : -Math.PI / 2), at(sd * 0.175, 2.55, 0), COLOR.white, head);
        lit.add(plane(1.15, 1.9).rotateY(sd > 0 ? Math.PI / 2 : -Math.PI / 2), at(sd * 0.155, 1.33, 0), COLOR.white, ad);
      }
      solid(-0.2, 0.2, -0.65, 0.65, 2.8);
    } else if (kind === Amenity.PosterBox && litFaces) {
      // 景德路's and 凤凰街's: a tall red box on two short legs, the advert lit on both faces.
      const frame = C('#9e2a26'), ad = litFaces.ad(n);
      add(box(0.18, 1.7, 1.05), at(0, 1.2, 0), frame);
      for (const sz of [-1, 1]) add(box(0.06, 0.36, 0.06), at(0, 0.18, sz * 0.4), frame);
      for (const sd of [1, -1]) lit.add(plane(0.97, 1.6).rotateY(sd > 0 ? Math.PI / 2 : -Math.PI / 2), at(sd * 0.095, 1.2, 0), COLOR.white, ad);
      solid(-0.1, 0.1, -0.53, 0.53, 2.1);
    } else if (kind === Amenity.Cats) {
      // 叠翠庭院: three wide granite steps down into the court, and on them 李尚秀's cats, outlines bent in black metal.
      for (let k = 0; k < 3; k++) add(box(6, 0.15, 0.45), at(0, 0.075 + k * 0.15, -k * 0.45), COLOR.granite);
      add(box(6, 0.45, 0.4), at(0, 0.225, -1.55), COLOR.granite);
      const cat = (cx: number, cy: number, cz: number, turn: number, sz: number) => {
        // The body's outline (an egg), the head's (a circle on top), two ears, the tail curling up.
        const loop = (ox: number, oy: number, rx: number, ry: number, n: number) => {
          for (let k = 0; k < n; k++) {
            const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
            const x0 = ox + Math.cos(a0) * rx, y0 = oy + Math.sin(a0) * ry, x1 = ox + Math.cos(a1) * rx, y1 = oy + Math.sin(a1) * ry;
            const len = Math.hypot(x1 - x0, y1 - y0);
            add(box(len, 0.025, 0.025).rotateZ(Math.atan2(y1 - y0, x1 - x0)).rotateY(turn).translate(cx + ((x0 + x1) / 2) * Math.cos(turn), cy + (y0 + y1) / 2, cz - ((x0 + x1) / 2) * Math.sin(turn)), at(0, 0, 0), COLOR.catMetal);
          }
        };
        loop(0, 0.2 * sz, 0.2 * sz, 0.2 * sz, 10);
        loop(0.05 * sz, 0.5 * sz, 0.12 * sz, 0.11 * sz, 8);
        for (const ex of [-0.07, 0.15]) add(box(0.025, 0.09 * sz, 0.025).rotateZ(ex < 0 ? 0.4 : -0.4).rotateY(turn).translate(cx + ex * sz * Math.cos(turn), cy + 0.63 * sz, cz - ex * sz * Math.sin(turn)), at(0, 0, 0), COLOR.catMetal);
        add(box(0.025, 0.3 * sz, 0.025).rotateZ(-0.5).rotateY(turn).translate(cx - 0.22 * sz * Math.cos(turn), cy + 0.25 * sz, cz + 0.22 * sz * Math.sin(turn)), at(0, 0, 0), COLOR.catMetal);
      };
      cat(-1.8, 0.45, -0.9, 0.3, 1.0);
      cat(-0.4, 0.3, -0.45, -0.5, 0.8);
      cat(1.1, 0.45, -0.9, 1.2, 1.2);
      cat(2.2, 0.15, 0, -1.0, 0.9);
      solid(-3, 3, -1.8, 0.25, 0.5);
    } else if (kind === Amenity.Vase) {
      // 枕河广场:「重力与恩宠」, a 7 m vase of pierced gold metal on a low dark plinth.
      const prof = [[0, 0], [0.9, 0.2], [1.6, 1.4], [1.9, 2.8], [1.7, 4.0], [1.0, 5.0], [0.6, 5.8], [0.75, 6.6], [1.0, 7.0]].map(([px, py]) => new THREE.Vector2(px, py));
      gold.add(new THREE.LatheGeometry(prof, 18), at(0, 0.3, 0), COLOR.white, [0, 0, 3, 2]);
      add(cyl(1.4, 0.3, 16), at(0, 0.15, 0), COLOR.plinthDark);
      solid(-1.5, 1.5, -1.5, 1.5, 7);
    } else if (kind === Amenity.Magpies) {
      // 仓街广场:「喜上眉梢」, two stainless magpies a man's height and more, one stooping, one looking up.
      for (const [mx, sc, tilt] of [[-0.9, 1.0, 0.25], [0.9, 1.15, -0.35]]) {
        const b = (gg: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0) => add(gg, at(mx + x * sc, y * sc, z * sc, rx), COLOR.steel2);
        b(new THREE.SphereGeometry(0.55, 10, 8).scale(0.8, 0.75, 1.3), 0, 1.3, 0, tilt);
        b(new THREE.SphereGeometry(0.32, 10, 8), 0, 1.95, 0.55 + tilt * 0.4);
        b(new THREE.ConeGeometry(0.08, 0.35, 6).rotateX(Math.PI / 2), 0, 1.95, 0.95 + tilt * 0.4);
        b(box(0.3, 0.1, 1.6), 0, 1.35, -1.3, -0.45 + tilt);
        for (const wx of [-1, 1]) b(box(0.08, 0.55, 0.9), wx * 0.42, 1.35, -0.1, tilt);
        for (const lx of [-0.15, 0.15]) b(box(0.05, 0.75, 0.05), lx, 0.4, 0);
      }
      add(box(3.4, 0.25, 1.6), at(0, 0.125, 0), COLOR.plinthDark);
      solid(-1.7, 1.7, -0.8, 0.8, 2.6);
    } else if (kind === Amenity.Stall) {
      // A small stall down the canal: a white tent roof on four posts over a counter.
      for (const px of [-1.3, 1.3]) for (const pz of [-1.2, 1.2]) add(box(0.06, 2.3, 0.06), at(px, 1.15, pz), COLOR.post);
      for (const sd of [1, -1]) add(box(2.9, 0.04, 1.45).rotateX(sd * 0.32).translate(0, 0, sd * 0.67), at(0, 2.5, 0), COLOR.tent);
      add(box(2.4, 0.9, 0.5), at(0, 0.45, 0.9), COLOR.counter);
      solid(-1.2, 1.2, 0.65, 1.15, 0.9);
    } else if (kind === Amenity.SlimLamp) {
      // 仁恒仓街's slim modern lamp: a 5 m dark grey pole, a small round lantern head that lights at night.
      add(cyl(0.06, 5, 6), at(0, 2.5, 0), COLOR.lampGrey);
      add(cyl(0.16, 0.06, 10), at(0, 5.05, 0), COLOR.lampGrey);
      glow.add(cyl(0.13, 0.4, 10), at(0, 4.82, 0), COLOR.white);
      solid(-0.08, 0.08, -0.08, 0.08, 5);
    } else if (kind === Amenity.GardenLamp) {
      // The moat walk's garden lamp (B71): a 3 m dark grey post, a square 仿古 lantern with white panels under a little cap.
      add(box(0.1, 2.6, 0.1), at(0, 1.3, 0), COLOR.lampGrey);
      add(box(0.22, 0.12, 0.22), at(0, 0.06, 0), COLOR.lampGrey);
      glow.add(box(0.28, 0.4, 0.28), at(0, 2.82, 0), COLOR.white);
      for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) add(box(0.03, 0.44, 0.03), at(cx * 0.15, 2.82, cz * 0.15), COLOR.lampGrey);
      add(new THREE.ConeGeometry(0.3, 0.18, 4).rotateY(Math.PI / 4), at(0, 3.11, 0), COLOR.lampGrey);
      solid(-0.07, 0.07, -0.07, 0.07, 3);
    } else if (kind === Amenity.Walker) {
      // The yellow A-frames either side, the bar across the top, the handrail; two blue legs on their treads.
      for (const s of [-1, 1]) {
        for (const sz of [1, -1]) add(box(0.09, 1.56, 0.09), at(s * 0.45, 0.72, sz * 0.27, sz * -0.36), COLOR.yellow);
      }
      add(cyl(0.05, 1.0).rotateZ(Math.PI / 2), at(0, 1.45, 0), COLOR.yellow);
      add(box(0.9, 0.05, 0.05), at(0, 1.15, 0.35), COLOR.yellow);
      for (const [px, a] of [[-0.15, 0.25], [0.15, -0.2]]) {
        add(box(0.05, 1.15, 0.05), at(px, 1.4 - 0.58 * Math.cos(a), 0.58 * Math.sin(a), a), COLOR.legBlue);
        add(box(0.16, 0.03, 0.3), at(px, 1.4 - 1.17 * Math.cos(a), 1.17 * Math.sin(a) + 0.06, a), COLOR.tread);
      }
      solid(-0.5, 0.5, -0.6, 0.6, 1.5);
    } else if (kind >= Amenity.Bins && kitFaces) {
      addKit(kind, n, i);
    }
    if (breakable?.circles.length) breakables.push(breakable);
  };
  for (let i = 0; i + S - 1 < data.length; i += S) one(i);
  /**
   * Knocked-down fixtures are hidden where they stood (and stood up again) in the vertex shader:
   * whatever is within a hidden circle collapses to its foot. Nothing more is kept per fixture.
   */
  const hiding = (m: THREE.Material) => {
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uHidden = hidden;
      shader.uniforms.uHiddenN = hiddenN;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nuniform vec4 uHidden[${MAX_HIDDEN}];\nuniform int uHiddenN;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          {
            // (In a BatchedMesh, meshBuilder.ts batchStatic, the tile's own matrix comes first, ISSUES F21.)
            #ifdef USE_BATCHING
              vec3 wp = (modelMatrix * batchingMatrix * vec4(transformed, 1.0)).xyz;
            #else
              vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz;
            #endif
            for (int i = 0; i < ${MAX_HIDDEN}; i++) {
              if (i >= uHiddenN) break;
              vec4 h = uHidden[i];
              if (h.z > 0.0 && distance(wp.xz, h.xy) < h.z && wp.y < h.w) transformed = vec3(h.x, -50.0, h.y);
            }
          }`);
    };
    const key = m.customProgramCacheKey.bind(m);
    m.customProgramCacheKey = () => `${key()}|hidden`;
    return m;
  };
  // The materials: one set for the town (hiding what is knocked down), one for the pieces knocked
  // down, both on the same textures (a second paint atlas was some 15 MB, ISSUES F12).
  const paintMap = paintAtlas(anisotropy), goldMap = piercedGold(anisotropy);
  const materials = () => {
    const glowMat = new THREE.MeshLambertMaterial({ color: '#f4efe2', emissive: new THREE.Color('#ffe2a8'), emissiveIntensity: 0.1 });
    onNight((night) => { glowMat.emissiveIntensity = 0.1 + 0.9 * night; });
    const map = litFaces?.texture;
    const litMat = new THREE.MeshLambertMaterial({ map, emissiveMap: map, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.35 });
    // Lit up properly after dark (ISSUES B55).
    onNight((night) => { litMat.emissiveIntensity = 0.35 + 0.55 * night; });
    return {
      paint: new THREE.MeshLambertMaterial({ vertexColors: true, map: paintMap, side: THREE.DoubleSide }),
      gold: new THREE.MeshLambertMaterial({ map: goldMap, alphaTest: 0.5, side: THREE.DoubleSide }),
      glow: glowMat,
      lit: litMat,
      kit: new THREE.MeshLambertMaterial({ map: kitFaces?.texture, side: THREE.DoubleSide }),
    };
  };
  type Mats = ReturnType<typeof materials>;
  const town = materials();
  for (const m of Object.values(town)) hiding(m);
  let loose: Mats | null = null;
  /** The meshes of what's in the mergers, into `into`. */
  const meshes = (into: THREE.Group, tileMergers: Iterable<Merger>, mats: Mats) => {
    for (const mg of tileMergers) {
      if (mg.empty) continue;
      const mesh = new THREE.Mesh(mg.build(), mats.paint);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      into.add(mesh);
    }
    if (!gold.empty) into.add(new THREE.Mesh(gold.build(), mats.gold));
    if (!glow.empty) into.add(new THREE.Mesh(glow.build(), mats.glow));
    if (litFaces && !lit.empty) into.add(new THREE.Mesh(lit.build(), mats.lit));
    if (kitFaces && !kit.empty) {
      const kitMesh = new THREE.Mesh(kit.build(), mats.kit);
      kitMesh.castShadow = true;
      kitMesh.receiveShadow = true;
      into.add(kitMesh);
    }
  };
  meshes(group, tiles.values(), town);
  // Built: let go of the vertices gathered for it (a knocked-down fixture is built again on its own).
  const tileCount = tiles.size;
  tiles.clear();
  merger = gold = glow = lit = kit = new Merger();
  const debris = (b: Breakable): THREE.Group => {
    const piece = new THREE.Group();
    loose ??= materials();
    const keep = [merger, gold, glow, lit, kit] as const;
    merger = new Merger();
    gold = new Merger();
    glow = new Merger();
    lit = new Merger();
    kit = new Merger();
    local = true;
    try {
      one(b.start);
      meshes(piece, [merger], loose);
    } finally {
      local = false;
      [merger, gold, glow, lit, kit] = keep;
    }
    return piece;
  };
  console.info(`[amenities] ${data.length / S} fixtures in ${tileCount} tiles, ${breakables.length} can be knocked down`);
  return { group, colliders, breakables, debris, hide };
}
