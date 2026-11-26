import * as THREE from 'three';
import type { Terrain } from './terrain';
import { BANK_TOP } from './terrain';
import { releaseCanvasAfterUpload } from './meshBuilder';
import { NIGHT, onNight } from './night';
import { STATION_Y } from './surfaceLevels';
import { TreeKind, type WorldData } from './types';
import { REAL_GREENS, REAL_HEDGE, hedgeRun } from './realGreens';
import { GATE_PAVING, GATE_PLATFORM, SQUARE, corridorPieces, groveBoxes, pavilionBoxes, plazaRing, regionRing, type Box, type StationLayout } from './stationLayout';
import { buildStatues } from './statues';

// 苏州站 and its south square (ISSUES B74), as photos, OSM and the satellite show them (2013-2026):
//
// - The station: one long hall under a flat roof slab that runs out 16 m over the square as a deep eave, its edge a
//   band of pale grey diamond lattice (菱形花格) with 苏州站 in gold in the middle; under the eave the soffit's timber
//   grid and a row of red-brown raking struts, then the glass front. Either side behind it the platforms' white
//   lattice roofs, low white blocks at its ends.
// - The square: pale granite slabs, the axis paved lighter from the doors to the water, black lamp posts down both
//   sides of it each forking into two diamond lanterns; 范仲淹 in the middle; trees in square beds nearer the station
//   and in raised beds at the front corners; steps all along the front down to the walk by the water, white marble
//   balustrades along the quay and round the viewing platform out on the axis.
// - The covered walkways (连廊) down both sides: grey standing-seam roofs on branching steel posts, open to the square,
//   a white wall with lattice windows and black tablets behind; at the front corners the pavilions (回字形, hipped
//   grey roofs, white walls, timber posts) by the landings; 游船售票处 in the east one.

type V = [number, number, number];

/** Flat-shaded triangles for one material (scene coordinates), with colours and uvs. */
export class Geo {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly uv: number[] = [];
  tri(a: V, b: V, c: V, color: THREE.Color, uv?: [number, number][]): void {
    this.pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.col.push(color.r, color.g, color.b);
    if (uv) this.uv.push(...uv[0], ...uv[1], ...uv[2]);
    else this.uv.push(0, 0, 0, 0, 0, 0);
  }
  quad(a: V, b: V, c: V, d: V, color: THREE.Color, uv?: [number, number][]): void {
    this.tri(a, b, c, color, uv && [uv[0], uv[1], uv[2]]);
    this.tri(a, c, d, color, uv && [uv[0], uv[2], uv[3]]);
  }
  mesh(material: THREE.Material, name: string): THREE.Mesh | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.name = name;
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }
}

const C = (hex: string) => new THREE.Color(hex);
const COLOR = {
  white: C('#e8e5dc'),
  stone: C('#c9c4b8'),
  marble: C('#e9e6dd'),
  granite: C('#8e8a82'),
  darkStone: C('#3a3a3c'),
  steel: C('#3c3f43'),
  roof: C('#4b5258'),
  slab: C('#55595e'),
  timber: C('#6b3f2a'),
  strut: C('#8a3a26'),
  hedge: C('#3f5a34'),
  soil: C('#5d5242'),
  gold: C('#c9a04a'),
  lamp: C('#202224'),
  glassLamp: C('#f2ecd0'),
  ironFence: C('#25272a'),
  court: C('#6f7a5a'),
  tile: C('#ffffff'),
};

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

/** Grain over a painted canvas: art-style's speckle on every surface. */
function grain(g: CanvasRenderingContext2D, w: number, h: number, amount: number, seed: number): void {
  const r = rng(seed), img = g.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * amount;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
}

function texture(c: HTMLCanvasElement, anisotropy: number, repeat = true): THREE.CanvasTexture {
  const t = releaseCanvasAfterUpload(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Pale granite slabs, 0.8 m square (512 px = 4 m), each a little different, fine joints. */
function pavingTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, g] = canvas(512, 512), r = rng(11), S = 512 / 5;
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 5; j++) {
      const v = 186 + Math.floor((r() - 0.5) * 18);
      g.fillStyle = `rgb(${v},${v - 3},${v - 9})`;
      g.fillRect(i * S, j * S, S, S);
    }
  }
  for (let k = 0; k < 9000; k++) {
    const v = r() < 0.5 ? 120 : 230;
    g.fillStyle = `rgba(${v},${v},${v - 6},0.35)`;
    g.fillRect(r() * 512, r() * 512, 1.5, 1.5);
  }
  g.fillStyle = 'rgba(70,66,60,0.55)';
  for (let i = 0; i <= 5; i++) { g.fillRect(i * S - 1, 0, 2, 512); g.fillRect(0, i * S - 1, 512, 2); }
  // Darker where people walk, the odd stain.
  for (let k = 0; k < 14; k++) {
    const x = r() * 512, y = r() * 512, rad = 20 + r() * 60;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, 'rgba(80,74,64,0.12)');
    grd.addColorStop(1, 'rgba(80,74,64,0)');
    g.fillStyle = grd;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  grain(g, 512, 512, 14, 12);
  return texture(c, anisotropy);
}

/** The glass front: 6 m × 15 m of dark panes between mullions, the sky's light on the upper panes, doors at the foot. */
function glassTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, g] = canvas(256, 640);
  const grd = g.createLinearGradient(0, 0, 0, 640);
  grd.addColorStop(0, '#7c8b98');
  grd.addColorStop(0.45, '#46525d');
  grd.addColorStop(1, '#2a3036');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 640);
  // Inside: lights and the concourse showing through low down.
  g.fillStyle = 'rgba(200,190,160,0.18)';
  g.fillRect(0, 470, 256, 120);
  g.fillStyle = '#1d2024';
  for (let x = 0; x <= 256; x += 64) g.fillRect(x - 3, 0, 6, 640);
  for (let y = 0; y <= 640; y += 128) g.fillRect(0, y - 3, 256, 6);
  g.fillRect(0, 512 - 3, 256, 5);
  grain(g, 256, 640, 10, 13);
  return texture(c, anisotropy);
}

/** The eave's edge: pale grey diamond lattice (8 m × 4.5 m). */
function latticeTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, g] = canvas(512, 288);
  g.fillStyle = '#8f9396';
  g.fillRect(0, 0, 512, 288);
  g.strokeStyle = '#dcdedc';
  g.lineWidth = 7;
  const D = 64;
  for (let x = -288; x < 512 + 288; x += D) {
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 288, 288); g.stroke();
    g.beginPath(); g.moveTo(x, 288); g.lineTo(x + 288, 0); g.stroke();
  }
  g.fillStyle = '#e4e5e2';
  g.fillRect(0, 0, 512, 16);
  g.fillRect(0, 272, 512, 16);
  grain(g, 512, 288, 12, 14);
  return texture(c, anisotropy);
}

/** Under the eave: warm timber in a diagonal grid of beams (16 m square). */
function soffitTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, g] = canvas(512, 512);
  g.fillStyle = '#7a5236';
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = '#4a2f1e';
  g.lineWidth = 10;
  for (let x = -512; x < 1024; x += 128) {
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 512, 512); g.stroke();
    g.beginPath(); g.moveTo(x, 512); g.lineTo(x + 512, 0); g.stroke();
  }
  grain(g, 512, 512, 18, 15);
  return texture(c, anisotropy);
}

/** Blue-grey standing-seam metal (4 m square), streaked: the walkways' and pavilions' roofs (aerial photos 2021, 2026). */
function metalTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256), r = rng(16);
  g.fillStyle = '#5f7486';
  g.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 32) {
    g.fillStyle = '#4b5d6c';
    g.fillRect(x, 0, 5, 256);
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.fillRect(x + 5, 0, 3, 256);
  }
  for (let k = 0; k < 40; k++) {
    g.fillStyle = 'rgba(40,40,40,0.08)';
    g.fillRect(r() * 256, r() * 256, 2, 30 + r() * 80);
  }
  grain(g, 256, 256, 10, 17);
  return texture(c, anisotropy);
}

/** The walkways' back wall (12 m × 3.2 m): white plaster over a grey stone plinth, lattice windows, black tablets. */
function wallTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, g] = canvas(512, 136), r = rng(18);
  g.fillStyle = '#e6e2d8';
  g.fillRect(0, 0, 512, 136);
  g.fillStyle = '#8d8a83';
  g.fillRect(0, 112, 512, 24);
  // A lattice window, a tablet, a lattice window...
  const window = (x: number) => {
    g.fillStyle = '#3a342e';
    g.fillRect(x, 34, 84, 56);
    g.strokeStyle = '#b9b2a3';
    g.lineWidth = 3;
    for (let k = 0; k < 7; k++) { g.beginPath(); g.moveTo(x + k * 14, 34); g.lineTo(x + k * 14, 90); g.stroke(); }
    for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(x, 34 + k * 14); g.lineTo(x + 84, 34 + k * 14); g.stroke(); }
    g.strokeStyle = '#2a2420';
    g.lineWidth = 5;
    g.strokeRect(x, 34, 84, 56);
  };
  window(40);
  g.fillStyle = '#1a1b1d';
  g.fillRect(212, 30, 88, 66);
  g.fillStyle = 'rgba(214,178,94,0.6)';
  for (let k = 0; k < 6; k++) for (let j = 0; j < 8; j++) g.fillRect(222 + j * 10, 38 + k * 9, 6, 4);
  window(388);
  // Damp at the foot, dirt under the eaves.
  for (let k = 0; k < 30; k++) { g.fillStyle = 'rgba(90,86,70,0.06)'; g.fillRect(r() * 512, 92 + r() * 20, 40, 20); }
  const grd = g.createLinearGradient(0, 0, 0, 20);
  grd.addColorStop(0, 'rgba(60,60,60,0.25)');
  grd.addColorStop(1, 'rgba(60,60,60,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 512, 20);
  grain(g, 512, 136, 12, 19);
  return texture(c, anisotropy);
}

/** The platforms' white lattice roofs (20 m square). */
function canopyTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#d9dcdc';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#a9aeb1';
  g.lineWidth = 4;
  for (let x = -256; x < 512; x += 64) {
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 256, 256); g.stroke();
    g.beginPath(); g.moveTo(x, 256); g.lineTo(x + 256, 0); g.stroke();
  }
  grain(g, 256, 256, 10, 20);
  return texture(c, anisotropy);
}

/** The signs: 苏州站 in gold, the landing's name boards, the ticket office, the ferry's timetable. */
export const SIGNS = {
  station: { text: '苏州站', w: 14, h: 3.6 },
  south: { text: '南广场码头', w: 7, h: 1.4 },
  ticket: { text: '游船售票处', w: 5.5, h: 1.1 },
  pingmen: { text: '平门码头', w: 3.2, h: 0.8 },
  timetable: { text: '', w: 1.2, h: 1.7 },
};
export type SignKind = keyof typeof SIGNS;
function signAtlas(anisotropy: number): { texture: THREE.CanvasTexture; rect: Record<SignKind, [number, number, number, number]> } {
  const [c, g] = canvas(1024, 1024);
  const HEI = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';
  const KAI = '"Kaiti SC", "STKaiti", "KaiTi", "Songti SC", serif';
  const rects = {} as Record<SignKind, [number, number, number, number]>;
  const put = (k: SignKind, x: number, y: number, w: number, h: number, draw: () => void) => {
    g.save();
    g.translate(x, y);
    draw();
    g.restore();
    rects[k] = [x / 1024, 1 - (y + h) / 1024, w / 1024, h / 1024];
  };
  // 苏州站: a gold board, the characters dark brown (photos: 平门 looking through to the station).
  put('station', 0, 0, 1024, 264, () => {
    g.fillStyle = '#d4a845';
    g.fillRect(0, 0, 1024, 264);
    g.strokeStyle = '#7a4a22';
    g.lineWidth = 14;
    g.strokeRect(10, 10, 1004, 244);
    g.fillStyle = '#4a2c16';
    g.font = `700 190px ${KAI}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('苏 州 站', 512, 140);
  });
  // The landing's name: dark timber, gold.
  put('south', 0, 280, 1024, 205, () => {
    g.fillStyle = '#3b2a1e';
    g.fillRect(0, 0, 1024, 205);
    g.strokeStyle = '#b08a4a';
    g.lineWidth = 8;
    g.strokeRect(8, 8, 1008, 189);
    g.fillStyle = '#d9b468';
    g.font = `700 130px ${KAI}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('南广场码头', 512, 108);
  });
  // 游船售票处 (photo 2024): white, red letters, a blue boat badge.
  put('ticket', 0, 500, 1024, 205, () => {
    g.fillStyle = '#f4f4f0';
    g.fillRect(0, 0, 1024, 205);
    g.fillStyle = '#2b6cb0';
    g.fillRect(60, 50, 105, 105);
    g.fillStyle = '#ffffff';
    g.beginPath(); g.moveTo(80, 120); g.lineTo(145, 120); g.lineTo(132, 140); g.lineTo(93, 140); g.closePath(); g.fill();
    g.fillRect(108, 70, 6, 50);
    g.fillStyle = '#c8261e';
    g.font = `700 120px ${HEI}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('游船售票处', 590, 108);
  });
  put('pingmen', 0, 720, 512, 128, () => {
    g.fillStyle = '#3b2a1e';
    g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#d9b468';
    g.font = `700 82px ${KAI}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('平门码头', 256, 68);
  });
  // The timetable (报道 2025-05): free, 3 minutes, every half hour.
  put('timetable', 560, 700, 220, 312, () => {
    g.fillStyle = '#20406a';
    g.fillRect(0, 0, 220, 312);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.font = `700 24px ${HEI}`;
    g.fillText('快速水上巴士', 110, 40);
    g.font = `600 20px ${HEI}`;
    g.fillText('南广场码头 ⇄ 平门码头', 110, 76);
    g.font = `16px ${HEI}`;
    g.fillText('南广场 → 平门', 110, 120);
    g.fillText('9:00—17:00', 110, 144);
    g.fillText('平门 → 南广场', 110, 180);
    g.fillText('9:30—17:30', 110, 204);
    g.fillText('每30分钟一班', 110, 240);
    g.fillStyle = '#ffd34a';
    g.font = `700 22px ${HEI}`;
    g.fillText('免费乘坐 约3分钟', 110, 285);
  });
  grain(g, 1024, 1024, 6, 21);
  return { texture: texture(c, anisotropy, false), rect: rects };
}

/** One white marble balustrade post every 2 m along a line, with top and bottom rails and a panel between. */
function balustrade(geo: Geo, a: [number, number], b: [number, number], y0: number, P: (x: number, y: number, h: number) => V): void {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (L < 0.3) return;
  const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, nx = -uy, ny = ux;
  const box = (x: number, y: number, hl: number, hw: number, h0: number, h1: number, ax = ux, ay = uy) => {
    const bx = -ay, by = ax;
    const c = (s: number, t: number, h: number) => P(x + ax * s * hl + bx * t * hw, y + ay * s * hl + by * t * hw, h);
    const q = (p: V[]) => geo.quad(p[0], p[1], p[2], p[3], COLOR.marble);
    q([c(-1, -1, h0), c(1, -1, h0), c(1, -1, h1), c(-1, -1, h1)]);
    q([c(1, 1, h0), c(-1, 1, h0), c(-1, 1, h1), c(1, 1, h1)]);
    q([c(-1, 1, h0), c(-1, -1, h0), c(-1, -1, h1), c(-1, 1, h1)]);
    q([c(1, -1, h0), c(1, 1, h0), c(1, 1, h1), c(1, -1, h1)]);
    q([c(-1, -1, h1), c(1, -1, h1), c(1, 1, h1), c(-1, 1, h1)]);
  };
  const n = Math.max(1, Math.round(L / 2));
  for (let k = 0; k <= n; k++) {
    const x = a[0] + (b[0] - a[0]) * (k / n), y = a[1] + (b[1] - a[1]) * (k / n);
    box(x, y, 0.13, 0.13, y0, y0 + 1.05);
    box(x, y, 0.1, 0.1, y0 + 1.05, y0 + 1.2);
  }
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  box(mx, my, L / 2, 0.09, y0 + 0.86, y0 + 0.98);
  box(mx, my, L / 2, 0.11, y0, y0 + 0.16);
  box(mx, my, L / 2, 0.04, y0 + 0.16, y0 + 0.82);
  void nx; void ny;
}

export interface StationSquareParts {
  group: THREE.Group;
  /** Walls for the collider ([x0, y0, x1, y1, top] each). */
  colliders: number[];
  /** The square's trees, for world.trees ([x, y, scale, kind] each). */
  trees: number[];
  /** Footways over the square for the walkers (RoadGraph.addPaths): polylines with a width. */
  paths: { p: number[]; w: number }[];
}

/** Builds the station and its square (and 平门码头's platform balustrade). */
export function buildStationSquare(layout: StationLayout, terrain: Terrain, world: WorldData, anisotropy: number): StationSquareParts {
  const f = layout.frame;
  const group = new THREE.Group();
  group.name = 'station';
  const base = STATION_Y.plaza, walkY = STATION_Y.walk;
  /** Scene point of (u, v) at height h. */
  const S = (u: number, v: number, h: number): V => { const [x, y] = f.at(u, v); return [x, h, -y]; };
  const M = (x: number, y: number, h: number): V => [x, h, -y];
  const colliders: number[] = [];
  const wall = (u0: number, v0: number, u1: number, v1: number, top: number) => colliders.push(...f.at(u0, v0), ...f.at(u1, v1), top);
  const rectWalls = (b: Box, top: number) => { wall(b[0], b[2], b[1], b[2], top); wall(b[1], b[2], b[1], b[3], top); wall(b[1], b[3], b[0], b[3], top); wall(b[0], b[3], b[0], b[2], top); };

  const plain = new Geo(), paving = new Geo(), glass = new Geo(), lattice = new Geo(), soffit = new Geo(), metal = new Geo(), plaster = new Geo(), canopy = new Geo(), signs = new Geo(), lamps = new Geo(), lampGlass = new Geo();
  /** A box in the frame, sides and top. */
  const box = (geo: Geo, b: Box, h0: number, h1: number, color: THREE.Color, top = true) => {
    const [u0, u1, v0, v1] = b;
    geo.quad(S(u0, v0, h0), S(u1, v0, h0), S(u1, v0, h1), S(u0, v0, h1), color);
    geo.quad(S(u1, v1, h0), S(u0, v1, h0), S(u0, v1, h1), S(u1, v1, h1), color);
    geo.quad(S(u0, v1, h0), S(u0, v0, h0), S(u0, v0, h1), S(u0, v1, h1), color);
    geo.quad(S(u1, v0, h0), S(u1, v1, h0), S(u1, v1, h1), S(u1, v0, h1), color);
    if (top) geo.quad(S(u0, v0, h1), S(u1, v0, h1), S(u1, v1, h1), S(u0, v1, h1), color);
  };
  /** A flat polygon (u, v ring) at height h, paved in metres. */
  const flat = (geo: Geo, ring: [number, number][], h: number, color: THREE.Color, scale = 4) => {
    const tris = THREE.ShapeUtils.triangulateShape(ring.map(([u, v]) => new THREE.Vector2(u, v)), []);
    for (const [i, j, k] of tris) {
      const p = [ring[i], ring[j], ring[k]];
      const uv = p.map(([u, v]) => [u / scale, v / scale] as [number, number]);
      geo.tri(S(p[0][0], p[0][1], h), S(p[1][0], p[1][1], h), S(p[2][0], p[2][1], h), color, uv);
    }
  };

  // ---------- the station ----------
  const H = SQUARE.hall, hb = base;
  // The glass front, in 6 m bays.
  glass.quad(S(-H.half, H.front, hb), S(H.half, H.front, hb), S(H.half, H.front, hb + H.glass), S(-H.half, H.front, hb + H.glass), COLOR.tile,
    [[0, 0], [(2 * H.half) / 6, 0], [(2 * H.half) / 6, 1], [0, 1]]);
  // Above it, up to the soffit: a dark band, the red-brown raking struts in front of it.
  plain.quad(S(-H.half, H.front, hb + H.glass), S(H.half, H.front, hb + H.glass), S(H.half, H.front, hb + H.soffit), S(-H.half, H.front, hb + H.soffit), C('#2c2a28'));
  for (let u = -H.half + 6; u <= H.half - 6; u += 12) {
    for (const sd of [-1, 1]) {
      const a = S(u, H.front - 1.2, hb + H.glass), b = S(u + sd * 5.5, H.front - 6, hb + H.soffit);
      const a2 = S(u + sd * 0.5, H.front - 1.2, hb + H.glass), b2 = S(u + sd * 6, H.front - 6, hb + H.soffit);
      plain.quad(a, a2, b2, b, COLOR.strut);
    }
    box(plain, [u - 0.35, u + 0.35, H.front - 1.55, H.front - 0.85], hb, hb + H.glass, COLOR.strut);
  }
  // The soffit, the lattice edge round the eave, the slab's top.
  const ev = H.eave, ew = H.half + 2;
  soffit.quad(S(-ew, ev, hb + H.soffit), S(ew, ev, hb + H.soffit), S(ew, H.back, hb + H.soffit), S(-ew, H.back, hb + H.soffit), COLOR.tile,
    [[-ew / 16, ev / 16], [ew / 16, ev / 16], [ew / 16, H.back / 16], [-ew / 16, H.back / 16]]);
  const latH = H.fascia - H.soffit;
  lattice.quad(S(-ew, ev, hb + H.soffit), S(ew, ev, hb + H.soffit), S(ew, ev, hb + H.fascia), S(-ew, ev, hb + H.fascia), COLOR.tile, [[0, 0], [(2 * ew) / 8, 0], [(2 * ew) / 8, 1], [0, 1]]);
  for (const sd of [-1, 1]) {
    lattice.quad(S(sd * ew, ev, hb + H.soffit), S(sd * ew, H.back, hb + H.soffit), S(sd * ew, H.back, hb + H.fascia), S(sd * ew, ev, hb + H.fascia), COLOR.tile, [[0, 0], [(H.back - ev) / 8, 0], [(H.back - ev) / 8, 1], [0, 1]]);
  }
  void latH;
  box(plain, [-ew, ew, ev, H.back], hb + H.fascia, hb + H.top, COLOR.slab);
  // A pale strip of skylights down the roof's middle (aerial photos).
  box(plain, [-6, 6, ev + 4, H.back - 2], hb + H.top, hb + H.top + 0.6, C('#d9d6c8'));
  // The roof's long hips in rows, as the satellite shows them.
  for (let v = ev + 6; v + 14 <= H.back; v += 16) {
    const v0 = v, v1 = v + 14, vm = (v0 + v1) / 2, r = hb + H.top, ridge = r + 3;
    // Either side of the skylights.
    for (const [a0, a1] of [[-ew + 3, -8], [8, ew - 3]]) {
      plain.quad(S(a0, v0, r), S(a1, v0, r), S(a1 - 7, vm, ridge), S(a0 + 7, vm, ridge), COLOR.roof);
      plain.quad(S(a1, v1, r), S(a0, v1, r), S(a0 + 7, vm, ridge), S(a1 - 7, vm, ridge), COLOR.roof);
      plain.tri(S(a0, v1, r), S(a0, v0, r), S(a0 + 7, vm, ridge), COLOR.roof);
      plain.tri(S(a1, v0, r), S(a1, v1, r), S(a1 - 7, vm, ridge), COLOR.roof);
    }
  }
  // 苏州站 in gold on the eave's edge.
  const sr = stationSigns(anisotropy);
  const sign = (kind: SignKind, pts: [V, V, V, V]) => {
    const [u0, v0, du, dv] = sr.rect[kind];
    signs.quad(pts[0], pts[1], pts[2], pts[3], COLOR.tile, [[u0, v0], [u0 + du, v0], [u0 + du, v0 + dv], [u0, v0 + dv]]);
  };
  {
    const { w, h } = SIGNS.station, y0 = hb + H.soffit + (H.fascia - H.soffit - h) / 2;
    sign('station', [S(-w / 2, ev - 0.15, y0), S(w / 2, ev - 0.15, y0), S(w / 2, ev - 0.15, y0 + h), S(-w / 2, ev - 0.15, y0 + h)]);
  }
  // The station's ends past the walkways, the platforms' roofs behind.
  for (const sd of [-1, 1]) {
    const A = SQUARE.annex, Cn = SQUARE.canopy;
    const ab: Box = sd > 0 ? [A.u0, A.u1, A.v0, A.v1] : [-A.u1, -A.u0, A.v0, A.v1];
    // White, a band of dark windows, a grey plinth.
    box(plain, ab, 0, A.h, COLOR.white);
    box(plain, [ab[0] - 0.05, ab[1] + 0.05, ab[2] - 0.05, ab[3] + 0.05], 3.6, 6.2, C('#3d444a'), false);
    box(plain, [ab[0] - 0.06, ab[1] + 0.06, ab[2] - 0.06, ab[3] + 0.06], 0, 0.9, COLOR.granite, false);
    const cb: Box = sd > 0 ? [Cn.u0, Cn.u1, Cn.v0, Cn.v1] : [-Cn.u1, -Cn.u0, Cn.v0, Cn.v1];
    box(plain, cb, Cn.h - 1.2, Cn.h, COLOR.stone, false);
    canopy.quad(S(cb[0], cb[2], Cn.h), S(cb[1], cb[2], Cn.h), S(cb[1], cb[3], Cn.h), S(cb[0], cb[3], Cn.h), COLOR.tile,
      [[cb[0] / 20, cb[2] / 20], [cb[1] / 20, cb[2] / 20], [cb[1] / 20, cb[3] / 20], [cb[0] / 20, cb[3] / 20]]);
    // Columns under the platform roofs' front edge.
    for (let u = cb[0] + 6; u < cb[1]; u += 15) box(plain, [u - 0.4, u + 0.4, cb[2] + 1, cb[2] + 1.8], 0, Cn.h - 1.2, COLOR.stone);
    // The hall's side wall.
    plain.quad(S(sd * H.half, H.front, 0), S(sd * H.half, H.back, 0), S(sd * H.half, H.back, hb + H.soffit), S(sd * H.half, H.front, hb + H.soffit), C('#b9b6ae'));
  }
  wall(-H.half, H.front, H.half, H.front, hb + 18);

  // ---------- the square ----------
  const sq = plazaRing();
  flat(paving, sq, base, COLOR.tile);
  // The lighter axis, from the doors to the steps.
  flat(paving, [[-10, SQUARE.middle[2]], [10, SQUARE.middle[2]], [10, H.front], [-10, H.front]], base + 0.012, C('#f4f1ea'), 6);
  // Its edge down to the ground where the walkways don't stand on it.
  for (let i = 0; i < sq.length; i++) {
    const a = sq[i], b = sq[(i + 1) % sq.length];
    plain.quad(S(a[0], a[1], 0), S(b[0], b[1], 0), S(b[0], b[1], base), S(a[0], a[1], base), COLOR.granite);
  }
  // Steps down to the walk along the whole front.
  const st = SQUARE.steps;
  for (let k = 0; k < st.n; k++) {
    const v0 = st.v0 + ((st.v1 - st.v0) * k) / st.n, v1 = st.v0 + ((st.v1 - st.v0) * (k + 1)) / st.n;
    const h = walkY + ((k + 1) * (base - walkY)) / st.n, hp = walkY + (k * (base - walkY)) / st.n;
    paving.quad(S(-st.u, v0, h), S(st.u, v0, h), S(st.u, v1, h), S(-st.u, v1, h), C('#e6e2da'), [[-st.u / 4, v0 / 4], [st.u / 4, v0 / 4], [st.u / 4, v1 / 4], [-st.u / 4, v1 / 4]]);
    plain.quad(S(-st.u, v0, hp), S(st.u, v0, hp), S(st.u, v0, h), S(-st.u, v0, h), COLOR.stone);
  }
  for (const sd of [-1, 1]) plain.quad(S(sd * st.u, st.v0, 0), S(sd * st.u, st.v1, 0), S(sd * st.u, st.v1, base), S(sd * st.u, st.v0, base), COLOR.granite);
  // The walk along the water and the viewing platform.
  const W = SQUARE.walk, [pw, po] = layout.data.platform, q = layout.data.quay;
  flat(paving, [[W.u0, q], [-pw, q], [-pw, q - po], [pw, q - po], [pw, q], [W.u1, q], [W.u1, W.v1], [W.u0, W.v1]], walkY, C('#d8d4cb'));
  // The platform's dark stone middle.
  flat(plain, [[-pw + 3, q - 3], [pw - 3, q - 3], [pw - 3, q - po + 3], [-pw + 3, q - po + 3]], walkY + 0.015, C('#5f5d58'));

  // ---------- balustrades ----------
  const marble = new Geo();
  const MP = (x: number, y: number, h: number): V => [x, h, -y];
  const quayIn = q + 0.35;
  const gaps = layout.data.docks.filter((d) => d.n !== '平门码头').map((d) => f.uv(d.g[0], d.g[1])[0]);
  const run = (u0: number, u1: number, v: number) => {
    // Broken for the gangways.
    let a = u0;
    for (const g of gaps.filter((x) => x > u0 && x < u1).sort((x, y) => x - y)) {
      balustrade(marble, f.at(a, v), f.at(g - 1.5, v), BANK_TOP, MP);
      wall(a, v, g - 1.5, v, 1.3);
      a = g + 1.5;
    }
    balustrade(marble, f.at(a, v), f.at(u1, v), BANK_TOP, MP);
    wall(a, v, u1, v, 1.3);
  };
  run(W.u0, -pw - 0.35, quayIn);
  run(pw + 0.35, W.u1, quayIn);
  for (const [a, b] of [[[-pw + 0.35, q], [-pw + 0.35, q - po + 0.35]], [[-pw + 0.35, q - po + 0.35], [pw - 0.35, q - po + 0.35]], [[pw - 0.35, q - po + 0.35], [pw - 0.35, q]]] as [[number, number], [number, number]][]) {
    balustrade(marble, f.at(a[0], a[1]), f.at(b[0], b[1]), BANK_TOP, MP);
    wall(a[0], a[1], b[0], b[1], 1.3);
  }
  // 平门码头: the gate's platform out in the moat, balustraded along its water edges but for the steps down.
  const pm = layout.data.docks.find((d) => d.n === '平门码头');
  const pmGate = pm ? gateFrame(world) : null;
  if (pm && pmGate) {
    // Its stone paving (photos 2024-2026: granite flags from the arches to the balustrade), where the ground is dry.
    const cellDry = (u: number, w: number) => [[u, w], [u + 1, w], [u, w + 1], [u + 1, w + 1]].every(([a, b]) => !terrain.inWater(...pmGate.at(a, b)));
    const [g0, g1, g2, g3] = GATE_PLATFORM;
    for (let u = g0; u < g1; u++) {
      for (let w = g2; w < g3; w++) {
        if (!cellDry(u, w)) continue;
        const c = [pmGate.at(u, w), pmGate.at(u + 1, w), pmGate.at(u + 1, w + 1), pmGate.at(u, w + 1)].map(([x, y]) => M(x, y, GATE_PAVING));
        paving.quad(c[0], c[1], c[2], c[3], C('#d2cec4'), [[u / 4, w / 4], [(u + 1) / 4, w / 4], [(u + 1) / 4, (w + 1) / 4], [u / 4, (w + 1) / 4]]);
      }
    }
    for (const r of terrain.banks) {
      if (r.passable || r.underDeck) continue;
      const mx = (r.ax + r.bx) / 2, my = (r.ay + r.by) / 2;
      const [gu, gw] = pmGate.uv(mx, my);
      if (gu < -17 || gu > 22 || gw < 5.5 || gw > 20) continue;
      const ax = r.ax - r.nx * 0.3, ay = r.ay - r.ny * 0.3, bx = r.bx - r.nx * 0.3, by = r.by - r.ny * 0.3;
      balustrade(marble, [ax, ay], [bx, by], BANK_TOP, MP);
      colliders.push(ax, ay, bx, by, 1.3);
    }
  }

  // ---------- the covered walkways ----------
  for (const { box: b, open, back } of corridorPieces()) {
    const [u0, u1, v0, v1] = b;
    const alongU = u1 - u0 > v1 - v0;
    const eave = base + SQUARE.corridorEave, ridge = base + SQUARE.corridorRidge, o = 0.7;
    // Roof: a shallow gable along the piece, out over both sides.
    if (alongU) {
      const vm = (v0 + v1) / 2;
      metal.quad(S(u0 - o, v0 - o, eave), S(u1 + o, v0 - o, eave), S(u1 + o, vm, ridge), S(u0 - o, vm, ridge), COLOR.tile, [[u0 / 4, 0], [u1 / 4, 0], [u1 / 4, 1], [u0 / 4, 1]]);
      metal.quad(S(u1 + o, v1 + o, eave), S(u0 - o, v1 + o, eave), S(u0 - o, vm, ridge), S(u1 + o, vm, ridge), COLOR.tile, [[u1 / 4, 0], [u0 / 4, 0], [u0 / 4, 1], [u1 / 4, 1]]);
      for (const u of [u0 - o, u1 + o]) plain.tri(S(u, v0 - o, eave), S(u, v1 + o, eave), S(u, vm, ridge), COLOR.steel);
    } else {
      const um = (u0 + u1) / 2;
      metal.quad(S(u0 - o, v0 - o, eave), S(u0 - o, v1 + o, eave), S(um, v1 + o, ridge), S(um, v0 - o, ridge), COLOR.tile, [[v0 / 4, 0], [v1 / 4, 0], [v1 / 4, 1], [v0 / 4, 1]]);
      metal.quad(S(u1 + o, v1 + o, eave), S(u1 + o, v0 - o, eave), S(um, v0 - o, ridge), S(um, v1 + o, ridge), COLOR.tile, [[v1 / 4, 0], [v0 / 4, 0], [v0 / 4, 1], [v1 / 4, 1]]);
      for (const v of [v0 - o, v1 + o]) plain.tri(S(u0 - o, v, eave), S(u1 + o, v, eave), S(um, v, ridge), COLOR.steel);
    }
    // The back wall on the side away from the square (lattice windows, tablets on its inner face), from the ground;
    // its foot below the square's paving, outside, in the granite of the square's edge.
    const wallTop = base + 3.2;
    {
      const [a0, b0, a1, b1] = back, L = Math.hypot(a1 - a0, b1 - b0);
      plaster.quad(S(a0, b0, base), S(a1, b1, base), S(a1, b1, wallTop), S(a0, b0, wallTop), COLOR.tile, [[0, 0], [L / 12, 0], [L / 12, 1], [0, 1]]);
      plain.quad(S(a0, b0, 0), S(a1, b1, 0), S(a1, b1, base), S(a0, b0, base), COLOR.granite);
      wall(a0, b0, a1, b1, wallTop);
    }
    // Branching steel posts along the open side, every 6 m.
    const n = Math.max(1, Math.round((alongU ? u1 - u0 : v1 - v0) / 6));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const [pu, pv] = open === 'u+' ? [u1 - 0.3, v0 + (v1 - v0) * t] : open === 'u-' ? [u0 + 0.3, v0 + (v1 - v0) * t] : [u0 + (u1 - u0) * t, v1 - 0.3];
      box(plain, [pu - 0.13, pu + 0.13, pv - 0.13, pv + 0.13], base, eave - 1.2, COLOR.steel);
      for (const [du, dv] of [[1.4, 0], [-1.4, 0], [0, 1.4], [0, -1.4]]) {
        const top = S(pu + du, pv + dv, eave - 0.05), foot = S(pu, pv, eave - 1.2), side = S(pu + du * 0.1 + 0.08, pv + dv * 0.1 + 0.08, eave - 1.2);
        plain.tri(foot, side, top, COLOR.steel);
      }
      colliders.push(...f.at(pu - 0.15, pv), ...f.at(pu + 0.15, pv), eave);
      colliders.push(...f.at(pu, pv - 0.15), ...f.at(pu, pv + 0.15), eave);
    }
  }

  // ---------- the pavilions ----------
  for (const b of pavilionBoxes()) {
    const P = SQUARE.pavilion, [u0, u1, v0, v1] = b, o = 1.2;
    const eave = base + P.eave, ridge = base + P.ridge;
    // White walls one tall storey high (the wall's pattern stretched to it: lattice windows, tablets), on a granite
    // plinth up to the square's level (the water side stands on the walk).
    const wallFace = (a: [number, number], b: [number, number], foot: number) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      plain.quad(S(a[0], a[1], foot), S(b[0], b[1], foot), S(b[0], b[1], base), S(a[0], a[1], base), COLOR.granite);
      plaster.quad(S(a[0], a[1], base), S(b[0], b[1], base), S(b[0], b[1], eave), S(a[0], a[1], eave), COLOR.tile, [[0, 0], [L / 12, 0], [L / 12, 1], [0, 1]]);
    };
    wallFace([u0, v0], [u1, v0], walkY);
    wallFace([u1, v1], [u0, v1], base);
    wallFace([u0, v1], [u0, v0], walkY);
    wallFace([u1, v0], [u1, v1], walkY);
    // Timber posts at the corners and along the faces.
    for (const [pu, pv] of [[u0, v0], [u1, v0], [u0, v1], [u1, v1], [(u0 + u1) / 2, v0], [(u0 + u1) / 2, v1], [u0, (v0 + v1) / 2], [u1, (v0 + v1) / 2]]) {
      box(plain, [pu - 0.25, pu + 0.25, pv - 0.25, pv + 0.25], walkY, eave, COLOR.timber);
    }
    // A ring of hipped roof round the courtyard: up from the outer eave to the ridge, down to the court's eave.
    const c = P.court / 2, um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
    const out: [number, number][] = [[u0 - o, v0 - o], [u1 + o, v0 - o], [u1 + o, v1 + o], [u0 - o, v1 + o]];
    const inner: [number, number][] = [[um - c, vm - c], [um + c, vm - c], [um + c, vm + c], [um - c, vm + c]];
    const rid: [number, number][] = out.map(([u, v], k) => [(u + inner[k][0]) / 2, (v + inner[k][1]) / 2]);
    for (let k = 0; k < 4; k++) {
      const j = (k + 1) % 4;
      metal.quad(S(...out[k], eave), S(...out[j], eave), S(...rid[j], ridge), S(...rid[k], ridge), COLOR.tile, [[0, 0], [8, 0], [8, 2], [0, 2]]);
      metal.quad(S(...rid[k], ridge), S(...rid[j], ridge), S(...inner[j], eave), S(...inner[k], eave), COLOR.tile, [[0, 0], [5, 0], [5, 2], [0, 2]]);
    }
    flat(plain, inner, base + 0.02, COLOR.court);
    rectWalls(b, eave);
  }
  // Their signs: 南广场码头 over the east pavilion's water front, 游船售票处 on its side to the square.
  {
    const [u0, u1, v0] = pavilionBoxes()[1], P = SQUARE.pavilion, mid = (u0 + u1) / 2;
    const { w, h } = SIGNS.south, y0 = base + P.eave - h - 0.4;
    sign('south', [S(mid - w / 2, v0 - 0.08, y0), S(mid + w / 2, v0 - 0.08, y0), S(mid + w / 2, v0 - 0.08, y0 + h), S(mid - w / 2, v0 - 0.08, y0 + h)]);
    const t = SIGNS.ticket, tv = -16, ty = base + 2.6;
    sign('ticket', [S(u0 - 0.08, tv + t.w / 2, ty), S(u0 - 0.08, tv - t.w / 2, ty), S(u0 - 0.08, tv - t.w / 2, ty + t.h), S(u0 - 0.08, tv + t.w / 2, ty + t.h)]);
  }

  // ---------- lamps ----------
  for (const sd of [-1, 1]) {
    for (const v of SQUARE.lamps.v) {
      const u = sd * SQUARE.lamps.u;
      box(lamps, [u - 0.11, u + 0.11, v - 0.11, v + 0.11], base, base + 7.6, COLOR.lamp);
      for (const arm of [-1, 1]) {
        // The fork: each arm out and up to a diamond lantern (photos 2021, 2026).
        const tu = u + arm * 0.95, tv = v, th = base + 9.1;
        lamps.quad(S(u - 0.06, v, base + 7.5), S(u + 0.06, v, base + 7.5), S(tu + 0.05, tv, th - 0.4), S(tu - 0.05, tv, th - 0.4), COLOR.lamp);
        const top = S(tu, tv, th + 0.45), bot = S(tu, tv, th - 0.4);
        const ring = [S(tu + 0.32, tv, th), S(tu, tv + 0.32, th), S(tu - 0.32, tv, th), S(tu, tv - 0.32, th)];
        for (let k = 0; k < 4; k++) {
          lampGlass.tri(ring[k], ring[(k + 1) % 4], top, COLOR.glassLamp);
          lampGlass.tri(ring[(k + 1) % 4], ring[k], bot, COLOR.glassLamp);
        }
      }
      const [x0, y0] = f.at(u - 0.2, v), [x1, y1] = f.at(u + 0.2, v);
      colliders.push(x0, y0, x1, y1, base + 7);
    }
  }

  // ---------- planting ----------
  /** A clipped hedge on a rectangle of the square: a plain box; under ?real=1 round-shouldered and in leaves, as the town's (world/realGreens.ts). */
  const hedge = (b: Box, h0: number, h1: number, foot = h0) => {
    if (!REAL_GREENS) { box(plain, b, h0, h1, COLOR.hedge); return; }
    const [u0, u1, v0, v1] = b, long = u1 - u0 >= v1 - v0;
    const [a0, a1, c0, c1] = long ? [f.at(u0, v0), f.at(u1, v0), f.at(u0, v1), f.at(u1, v1)] : [f.at(u0, v0), f.at(u0, v1), f.at(u1, v0), f.at(u1, v1)];
    const tone = new THREE.Color();
    // (`foot`: where the leaves start, a bed's hedge standing inside its kerb.)
    hedgeRun(a0, a1, c0, c1, foot, h1, { thick: 1.8 }, (pts, _facing, top, foot) => plain.quad(M(pts[0][0], pts[0][1], pts[0][2]), M(pts[1][0], pts[1][1], pts[1][2]), M(pts[2][0], pts[2][1], pts[2][2]), M(pts[3][0], pts[3][1], pts[3][2]),
      // (A plain colour, no leaves painted on it: darker, the shade between the leaves laid over it.)
      tone.copy(REAL_HEDGE.hedge).lerp(REAL_HEDGE.hedgeTop, top).multiplyScalar(foot ? 0.4 : 0.7)));
  };
  const trees: number[] = [];
  const plant = (u: number, v: number, scale: number, kind: number) => { const [x, y] = f.at(u, v); trees.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10, scale, kind); };
  for (const g of groveBoxes()) {
    // A granite kerb round a bed of low hedge, a tree at each corner.
    const [u0, u1, v0, v1] = g;
    box(plain, [u0, u1, v0, v0 + 0.4], base, base + 0.45, COLOR.stone);
    box(plain, [u0, u1, v1 - 0.4, v1], base, base + 0.45, COLOR.stone);
    box(plain, [u0, u0 + 0.4, v0, v1], base, base + 0.45, COLOR.stone);
    box(plain, [u1 - 0.4, u1, v0, v1], base, base + 0.45, COLOR.stone);
    hedge([u0 + 0.4, u1 - 0.4, v0 + 0.4, v1 - 0.4], base, base + 0.75, base + 0.4);
    rectWalls(g, base + 0.8);
    for (const [a, b] of [[u0 + 3, v0 + 3], [u1 - 3, v0 + 3], [u0 + 3, v1 - 3], [u1 - 3, v1 - 3]]) plant(a, b, 0.95, TreeKind.Camphor);
  }
  SQUARE.beds.forEach((b, i) => {
    const [u0, u1, v0, v1] = b;
    box(plain, [u0, u1, v0, v1], base, base + 0.55, COLOR.stone);
    flat(plain, [[u0 + 0.35, v0 + 0.35], [u1 - 0.35, v0 + 0.35], [u1 - 0.35, v1 - 0.35], [u0 + 0.35, v1 - 0.35]], base + 0.56, COLOR.soil);
    rectWalls(b, base + 0.6);
    let k = 0;
    for (let u = u0 + 4; u < u1 - 2; u += 7) for (let v = v0 + 2.5; v < v1 - 1; v += 5) plant(u, v, 0.85 + ((k * 7 + i) % 3) * 0.08, (k++ + i) % 3 === 0 ? TreeKind.Maple : TreeKind.Osmanthus);
  });

  // ---------- the walk's ends: closed iron gates, a hedge behind the pavilions ----------
  for (const u of [W.u0, W.u1]) {
    const a = f.at(u, q + 0.3), b = f.at(u, W.v1);
    for (let k = 0; k <= 8; k++) {
      const t = k / 8, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      plain.quad(M(x - 0.03, y, walkY), M(x + 0.03, y, walkY), M(x + 0.03, y, walkY + 1.6), M(x - 0.03, y, walkY + 1.6), COLOR.ironFence);
    }
    plain.quad(M(a[0], a[1], walkY + 1.45), M(b[0], b[1], walkY + 1.45), M(b[0], b[1], walkY + 1.55), M(a[0], a[1], walkY + 1.55), COLOR.ironFence);
    plain.quad(M(a[0], a[1], walkY + 0.15), M(b[0], b[1], walkY + 0.15), M(b[0], b[1], walkY + 0.25), M(a[0], a[1], walkY + 0.25), COLOR.ironFence);
    colliders.push(...a, ...b, 2.2);
  }
  for (const [u0, u1] of [[W.u0, pavilionBoxes()[0][0]], [pavilionBoxes()[1][1], W.u1]]) {
    hedge([u0, u1, W.v1, W.v1 + 1.2], walkY, walkY + 1.1);
    wall(u0, W.v1, u1, W.v1, 2);
  }

  // ---------- materials ----------
  const lambert = (map?: THREE.Texture) => new THREE.MeshLambertMaterial({ vertexColors: true, map: map ?? null, side: THREE.DoubleSide });
  /** After dark the station's glass front and its gold name glow warm (photos at night, 苏报 2021). */
  const lit = (map: THREE.Texture, strength: number) => {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, map, side: THREE.DoubleSide, emissive: new THREE.Color('#ffe0b0'), emissiveMap: map, emissiveIntensity: 0 });
    onNight((n) => { m.emissiveIntensity = n * strength; });
    return m;
  };
  const glow = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: new THREE.Color('#ffe2a0'), emissiveIntensity: 0 });
  onNight((n) => { glow.emissiveIntensity = n * 1.6; });
  void NIGHT;
  const meshes = [
    plain.mesh(lambert(), 'station-plain'),
    paving.mesh(lambert(pavingTexture(anisotropy)), 'station-paving'),
    glass.mesh(lit(glassTexture(anisotropy), 1.4), 'station-glass'),
    lattice.mesh(lambert(latticeTexture(anisotropy)), 'station-lattice'),
    soffit.mesh(lambert(soffitTexture(anisotropy)), 'station-soffit'),
    metal.mesh(lambert(metalTexture(anisotropy)), 'station-roofs'),
    plaster.mesh(lambert(wallTexture(anisotropy)), 'station-walls'),
    canopy.mesh(lambert(canopyTexture(anisotropy)), 'station-canopies'),
    signs.mesh(lit(sr.texture, 0.9), 'station-signs'),
    marble.mesh(lambert(), 'station-balustrades'),
    lamps.mesh(lambert(), 'station-lamps'),
    lampGlass.mesh(glow, 'station-lanterns'),
  ];
  for (const m of meshes) if (m) group.add(m);
  // The paving shouldn't throw shadows on itself.
  for (const m of group.children as THREE.Mesh[]) if (m.name === 'station-paving') m.castShadow = false;

  const statues = buildStatues(f, base, anisotropy);
  group.add(statues.group);
  colliders.push(...statues.colliders);

  return { group, colliders, trees, paths: walkPaths(layout) };
}

/** Shared between builds in a session (the atlas is the same each time). */
let signAtlasCache: ReturnType<typeof signAtlas> | null = null;

/** The signs' atlas (the station's, the landings'), painted once. */
export function stationSigns(anisotropy: number): ReturnType<typeof signAtlas> {
  return (signAtlasCache ??= signAtlas(anisotropy));
}

/** 平门's frame on the wall (u along it, w toward the moat), from the map's gate towers. */
export function gateFrame(world: WorldData): { at(u: number, w: number): [number, number]; uv(x: number, y: number): [number, number] } | null {
  const g = world.cityGates ?? [];
  for (let i = 0; i + 3 < g.length; i += 4) {
    if (world.names[g[i + 3]] !== '平门') continue;
    const ox = g[i], oy = g[i + 1], ux = Math.cos(g[i + 2]), uy = Math.sin(g[i + 2]);
    return {
      at: (u, w) => [ox + ux * u - uy * w, oy + uy * u + ux * w],
      uv: (x, y) => [(x - ox) * ux + (y - oy) * uy, -(x - ox) * uy + (y - oy) * ux],
    };
  }
  return null;
}

/**
 * Where the walkers go on the square (crowd.ts, through RoadGraph.addPaths): the station's doors, round the statue,
 * between the planted squares, down the steps, along the water and out onto the landings, through the walkways.
 */
function walkPaths(layout: StationLayout): { p: number[]; w: number }[] {
  const f = layout.frame;
  const N: Record<string, [number, number]> = {
    A0: [0, 58], A1: [0, 40], A2: [0, 14], HW: [-72, 58], HE: [72, 58],
    NW2: [-107, 40], NW1: [-72, 40], NW0: [-40, 40], NE0: [40, 40], NE1: [72, 40], NE2: [107, 40],
    MW1: [-69, 8], MW0: [-30, 8], MCW: [-8, 8], MCE: [8, 8], ME0: [30, 8], ME1: [69, 8],
    FW1: [-69, -10], FW0: [-20, -10], FCW: [-8, -10], FCE: [8, -10], FE0: [20, -10], FE1: [69, -10],
    W0: [-120, -34], W1: [-92, -34], W2: [-69, -34], W3: [-20, -34], W4: [0, -34], W5: [20, -34], W6: [69, -34], W7: [92, -34], W8: [136, -34],
    P: [0, -46],
    CW0: [-107, 58], CW1: [-107, 15], CW2: [-75, 15], CW3: [-75, 8], CE0: [107, 58], CE1: [107, 15], CE2: [75, 15], CE3: [75, 8],
  };
  // The landings: from the walk down the gangway to the pontoon's middle, along it either way.
  const out: { p: number[]; w: number }[] = [];
  const edge = (a: [number, number] | string, b: [number, number] | string, w: number) => {
    const A = typeof a === 'string' ? N[a] : a, B = typeof b === 'string' ? N[b] : b;
    const pa = f.at(A[0], A[1]), pb = f.at(B[0], B[1]);
    out.push({ p: [pa, pb].flat().map((v) => Math.round(v * 10) / 10), w });
  };
  const E: [string, string, number][] = [
    ['A0', 'A1', 12], ['A1', 'A2', 12], ['A2', 'MCW', 6], ['A2', 'MCE', 6], ['HW', 'A0', 6], ['A0', 'HE', 6], ['HW', 'NW1', 5], ['HE', 'NE1', 5],
    ['NW2', 'NW1', 5], ['NW1', 'NW0', 6], ['NW0', 'A1', 6], ['A1', 'NE0', 6], ['NE0', 'NE1', 6], ['NE1', 'NE2', 5],
    ['NW1', 'MW1', 5], ['NW0', 'MW0', 6], ['NE0', 'ME0', 6], ['NE1', 'ME1', 5],
    ['MW1', 'MW0', 6], ['MW0', 'MCW', 6], ['MCE', 'ME0', 6], ['ME0', 'ME1', 6],
    ['MW1', 'FW1', 5], ['MW0', 'FW0', 6], ['MCW', 'FCW', 6], ['MCE', 'FCE', 6], ['ME0', 'FE0', 6], ['ME1', 'FE1', 5],
    ['FW1', 'FW0', 6], ['FW0', 'FCW', 6], ['FCW', 'FCE', 6], ['FCE', 'FE0', 6], ['FE0', 'FE1', 6],
    ['FW1', 'W2', 4], ['FW0', 'W3', 6], ['FCW', 'W4', 6], ['FCE', 'W4', 6], ['FE0', 'W5', 6], ['FE1', 'W6', 4],
    ['W0', 'W1', 5], ['W1', 'W2', 5], ['W2', 'W3', 5], ['W3', 'W4', 5], ['W4', 'W5', 5], ['W5', 'W6', 5], ['W6', 'W7', 5], ['W7', 'W8', 5], ['W4', 'P', 6],
    ['CW0', 'NW2', 3], ['NW2', 'CW1', 3], ['CW1', 'CW2', 3], ['CW2', 'CW3', 3], ['CW3', 'MW1', 3], ['HW', 'CW0', 4],
    ['CE0', 'NE2', 3], ['NE2', 'CE1', 3], ['CE1', 'CE2', 3], ['CE2', 'CE3', 3], ['CE3', 'ME1', 3], ['HE', 'CE0', 4],
  ];
  for (const [a, b, w] of E) edge(a, b, w);
  for (const d of layout.data.docks) {
    if (d.n === '平门码头') continue;
    const [du] = f.uv(d.x, d.y), [, dv] = f.uv(d.x, d.y);
    const top: [number, number] = [du, -34];
    const mid: [number, number] = [du, dv];
    edge(top, mid, 2);
    edge(mid, [du - d.l / 2 + 2, dv], 2.2);
    edge(mid, [du + d.l / 2 - 2, dv], 2.2);
  }
  return out;
}

/**
 * Banks the square and 平门码头 dress themselves (white marble, not the canal's low stone rail), and where the moat's
 * moored boats keep off: the square's quay and the gate platform's edges, the landings.
 */
export function ownBanks(world: WorldData, layout: StationLayout): { railed: (x: number, y: number) => boolean; mooring: (x: number, y: number) => boolean } {
  const gate = gateFrame(world);
  const atGate = (x: number, y: number) => {
    if (!gate) return false;
    const [u, w] = gate.uv(x, y);
    return u > -17 && u < 22 && w > 5.5 && w < 20;
  };
  return {
    railed: (x, y) => !layout.ownQuay(x, y) && !atGate(x, y),
    mooring: (x, y) => layout.ownQuay(x, y, 12) || atGate(x, y) || layout.dockAt(x, y, 25) >= 0,
  };
}

/** The square, its buildings and the ferry's round for the minimap (map coordinates, flat rings). */
export function stationMap(layout: StationLayout): { plazas: number[][]; buildings: number[][]; routes: number[][] } {
  const f = layout.frame;
  const ring = (pts: [number, number][]) => pts.flatMap(([u, v]) => f.at(u, v));
  const rect = (b: Box) => ring([[b[0], b[2]], [b[1], b[2]], [b[1], b[3]], [b[0], b[3]]]);
  const H = SQUARE.hall, A = SQUARE.annex;
  return {
    plazas: [ring(regionRing(layout.data))],
    buildings: [
      rect([-H.half, H.half, H.front, H.back]), rect([A.u0, A.u1, A.v0, A.v1]), rect([-A.u1, -A.u0, A.v0, A.v1]),
      ...pavilionBoxes().map(rect), ...corridorPieces().map((c) => rect(c.box)),
    ],
    routes: [...layout.data.routes],
  };
}

