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

export const Amenity = { Waste: 0, Shed: 1, Locker: 2, Bench: 3, Twister: 5, LegBars: 6, Walker: 7, NameBox: 8, PosterBox: 9, Cats: 10, Vase: 11, Magpies: 12, Stall: 13, SlimLamp: 14, GardenLamp: 15 } as const;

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

/** The fixtures, merged in tiles; `colliders` gives their solid sides ([x0, y0, x1, y1, top] each) for walls.addSolid. */
export function buildAmenities(world: WorldData, terrain: Terrain, anisotropy: number): { group: THREE.Group; colliders: number[] } {
  const group = new THREE.Group();
  group.name = 'amenities';
  const data = world.amenities ?? [];
  const colliders: number[] = [];
  if (!data.length) return { group, colliders };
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
  /** A solid local rectangle x0..x1 × z0..z1 for the colliders: all four sides, or just those named. */
  const solid = (x0: number, x1: number, z0: number, z1: number, top: number, sides = 'nesw') => {
    const lx = -fy, ly = fx;
    const P = (a: number, b: number) => [ox + lx * a + fx * b, oy + ly * a + fy * b];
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
  const lit = new Merger(), gold = new Merger(), glow = new Merger();
  const litFaces = data.some((_, i) => i % S === 3 && (data[i] === Amenity.NameBox || data[i] === Amenity.PosterBox)) ? litAtlas(world, heads, anisotropy) : null;
  for (let i = 0; i + S - 1 < data.length; i += S) {
    const [x, y, face, kind, n] = data.slice(i, i + S);
    const key = `${Math.floor(x / TILE)},${Math.floor(y / TILE)}`;
    merger = tiles.get(key) ?? new Merger();
    tiles.set(key, merger);
    const z = terrain.heightAt(x, y, 0);
    base.makeRotationAxis(up, Math.PI / 2 + face).setPosition(x, z, -y);
    fx = Math.cos(face); fy = Math.sin(face); ox = x; oy = y;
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
    }
  }
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, map: paintAtlas(anisotropy), side: THREE.DoubleSide });
  for (const mg of tiles.values()) {
    if (mg.empty) continue;
    const mesh = new THREE.Mesh(mg.build(), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  if (!gold.empty) group.add(new THREE.Mesh(gold.build(), new THREE.MeshLambertMaterial({ map: piercedGold(anisotropy), alphaTest: 0.5, side: THREE.DoubleSide })));
  if (!glow.empty) {
    const glowMat = new THREE.MeshLambertMaterial({ color: '#f4efe2', emissive: new THREE.Color('#ffe2a8'), emissiveIntensity: 0.1 });
    onNight((night) => { glowMat.emissiveIntensity = 0.1 + 0.9 * night; });
    group.add(new THREE.Mesh(glow.build(), glowMat));
  }
  if (litFaces && !lit.empty) {
    const map = litFaces.texture;
    const litMat = new THREE.MeshLambertMaterial({ map, emissiveMap: map, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.35 });
    // Lit up properly after dark (ISSUES B55).
    onNight((night) => { litMat.emissiveIntensity = 0.35 + 0.55 * night; });
    group.add(new THREE.Mesh(lit.build(), litMat));
  }
  console.info(`[amenities] ${data.length / S} fixtures in ${tiles.size} tiles`);
  return { group, colliders };
}
