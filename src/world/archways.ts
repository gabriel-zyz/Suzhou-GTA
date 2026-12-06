import * as THREE from 'three';
import { RoofKind, type WorldData } from './types';
import { MeshBuilder, v3, type Surface } from './meshBuilder';
import { FACADE_LAYOUT, Facade } from './facadeAtlas';
import { addPitchedRoof } from './buildings';

// Archways round 观前街, as street view shows them (百度全景 2016, 2019):
//
// - The stone memorial archways (牌坊) in the mouths of 宫巷 and 大成坊 and across
//   观前街 by 醋坊桥: four square granite posts, three openings, the middle one
//   wider and taller; two lintels in each opening with a panel between, a flat
//   capstone over each, and drum stones (抱鼓石) braced against the middle posts.
// - The plainer one of two posts and one opening that cars drive through, in the
//   mouth of 定慧寺巷 on 凤凰街 (全景 2017-05, 2019-04; ISSUES B120). 观前街's west mouth has one too, its name
//   on the lintel, with four lone carved posts loose about it, each with a short cross-piece near the top
//   (a 牌坊 taken apart; 全景 2022-09, ISSUES B225).
// - 玄妙观's gates into 西脚门 and 东脚门: a thick yellow wall across the lane
//   with a square opening the lane's width, under a small hip-and-gable roof of
//   grey tiles with its corners turned up.

/** Archway kinds in WorldData.archways. */
export const Archway = { Stone: 0, TempleGate: 1, StoneSingle: 2, StonePost: 3 } as const;

/** Stone posts: section, heights of the middle and outer pairs; the middle opening's share of the span. */
const POST = { half: 0.28, mid: 6.6, outer: 5.0, middleShare: 0.42 };
/** The temple gate: wall thickness, opening height, wall top, roof overhang. */
const GATE = { thick: 1.3, door: 3.7, top: 5.0 };

/** Weathered pale granite (the stone balls' colour, pavedStreets.ts), the panels a shade darker. */
const GRANITE = new THREE.Color('#d2cdc0');
const PANEL = new THREE.Color('#b9b3a5');
const YELLOW = new THREE.Color('#e3b54e');
const ROOF = new THREE.Color('#f0f0f0');
const UP = new THREE.Vector3(0, 1, 0);

/** A local frame: origin, unit vector along the span (u); w across it; heights are v. */
interface Frame { ox: number; oy: number; ux: number; uy: number }
const P = (f: Frame, u: number, w: number, v: number) => v3(f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w, v);
const dir = (f: Frame, du: number, dw: number) => v3(f.ux * du - f.uy * dw, f.uy * du + f.ux * dw, 0).normalize();

const surf = (kind: number, u0: number, u1: number, v0: number, v1: number, seed: number): Surface => {
  const bay = FACADE_LAYOUT[kind]?.bay ?? 3.6;
  const lift = kind === Facade.Stone ? 1 : 0;
  return { kind, seed, uv: [[u0 / bay, v0 + lift], [u1 / bay, v0 + lift], [u1 / bay, v1 + lift], [u0 / bay, v1 + lift]] };
};

/** An upright box: u0..u1 along, w0..w1 across, v0..v1 high; sides with facade `kind` (or plain), and a top. */
function box(b: MeshBuilder, f: Frame, u0: number, u1: number, w0: number, w1: number, v0: number, v1: number, color: THREE.Color, kind = 0, seed = 0): void {
  const s = (a0: number, a1: number) => (kind ? surf(kind, a0, a1, v0, v1, seed) : undefined);
  b.quad(P(f, u0, w0, v0), P(f, u1, w0, v0), P(f, u1, w0, v1), P(f, u0, w0, v1), color, dir(f, 0, -1), s(u0, u1));
  b.quad(P(f, u1, w1, v0), P(f, u0, w1, v0), P(f, u0, w1, v1), P(f, u1, w1, v1), color, dir(f, 0, 1), s(-u1, -u0));
  b.quad(P(f, u1, w0, v0), P(f, u1, w1, v0), P(f, u1, w1, v1), P(f, u1, w0, v1), color, dir(f, 1, 0), s(w0, w1));
  b.quad(P(f, u0, w1, v0), P(f, u0, w0, v0), P(f, u0, w0, v1), P(f, u0, w1, v1), color, dir(f, -1, 0), s(-w1, -w0));
  b.quad(P(f, u0, w0, v1), P(f, u1, w0, v1), P(f, u1, w1, v1), P(f, u0, w1, v1), color, UP);
}

interface ArchwayData { f: Frame; span: number; kind: number }

function archwaysOf(world: WorldData): ArchwayData[] {
  const a = world.archways ?? [];
  const out: ArchwayData[] = [];
  for (let i = 0; i + 4 < a.length; i += 5) {
    const [x, y, ang, span, kind] = a.slice(i, i + 5);
    out.push({ f: { ox: x, oy: y, ux: Math.cos(ang), uy: Math.sin(ang) }, span, kind });
  }
  return out;
}

/** Where the posts of a stone archway stand along its span. */
function posts(span: number, kind: number = Archway.Stone): number[] {
  const outer = span / 2 - POST.half, inner = (span * POST.middleShare) / 2 + POST.half;
  if (kind === Archway.StonePost) return [0];
  return kind === Archway.StoneSingle ? [-outer, outer] : [-outer, -inner, inner, outer];
}

/** Lintels and the panel between them across one opening, a..c along the span, from `low` up to `top`. */
function stoneBay(b: MeshBuilder, f: Frame, a: number, c: number, low: number, top: number): void {
  const t = 0.18;
  box(b, f, a, c, -t, t, low, low + 0.42, GRANITE);
  box(b, f, a + 0.1, c - 0.1, -t + 0.04, t - 0.04, low + 0.42, top - 0.4, PANEL);
  box(b, f, a, c, -t, t, top - 0.4, top, GRANITE);
  box(b, f, a - 0.35, c + 0.35, -t - 0.12, t + 0.12, top, top + 0.16, GRANITE);
}

/** A post on its plinth under a small capstone. */
function stonePost(b: MeshBuilder, f: Frame, u: number, tall: number): void {
  const h = POST.half;
  box(b, f, u - h - 0.08, u + h + 0.08, -h - 0.08, h + 0.08, -0.05, 0.35, PANEL);
  box(b, f, u - h, u + h, -h, h, 0.35, tall, GRANITE);
  box(b, f, u - h - 0.06, u + h + 0.06, -h - 0.06, h + 0.06, tall, tall + 0.18, GRANITE);
}

/** Drum stones braced against a post, front and back. */
function drumStones(b: MeshBuilder, f: Frame, u: number): void {
  const h = POST.half;
  for (const s of [1, -1]) {
    const w0 = s > 0 ? h : -h - 0.8, w1 = s > 0 ? h + 0.8 : -h;
    box(b, f, u - 0.16, u + 0.16, w0, w1, 0.35, 0.75, GRANITE);
    box(b, f, u - 0.14, u + 0.14, s > 0 ? h : -h - 0.55, s > 0 ? h + 0.55 : -h, 0.75, 1.35, GRANITE);
  }
}

function addStone(b: MeshBuilder, f: Frame, span: number): void {
  const [o0, i0, i1, o1] = posts(span), h = POST.half;
  for (const u of [o0, i0, i1, o1]) stonePost(b, f, u, u === i0 || u === i1 ? POST.mid : POST.outer);
  // Drum stones braced against the middle posts.
  for (const u of [i0, i1]) drumStones(b, f, u);
  // The middle opening's lintels high, the side openings' lower.
  stoneBay(b, f, i0 + h, i1 - h, POST.mid - 1.95, POST.mid - 0.05);
  stoneBay(b, f, o0 + h, i0 - h, POST.outer - 1.35, POST.outer - 0.05);
  stoneBay(b, f, i1 + h, o1 - h, POST.outer - 1.35, POST.outer - 0.05);
}

/** Two posts and one opening, the lintels high enough for a lorry. */
function addStoneSingle(b: MeshBuilder, f: Frame, span: number): void {
  const [o0, o1] = posts(span, Archway.StoneSingle), h = POST.half, tall = POST.outer + 0.8;
  for (const u of [o0, o1]) { stonePost(b, f, u, tall); drumStones(b, f, u); }
  stoneBay(b, f, o0 + h, o1 - h, tall - 1.6, tall - 0.05);
}

/** A lone carved post with a short cross-piece through it near the top, under a cloud-carved cap. */
function addStonePost(b: MeshBuilder, f: Frame, span: number): void {
  const tall = POST.outer + 0.4;
  stonePost(b, f, 0, tall);
  box(b, f, -span / 2, span / 2, -0.15, 0.15, tall - 1.3, tall - 0.95, GRANITE);
  box(b, f, -span / 2 + 0.15, span / 2 - 0.15, -0.12, 0.12, tall - 0.95, tall - 0.75, PANEL);
  box(b, f, -0.2, 0.2, -0.2, 0.2, tall + 0.18, tall + 0.6, GRANITE);
}

function addTempleGate(b: MeshBuilder, f: Frame, span: number, seed: number): void {
  const half = span / 2, door = half - 0.7, t = GATE.thick / 2;
  // Piers either side of the opening, and the wall over it.
  // (Whitewash tinted the yellow of the temple walls, as gardenWalls.ts's street walls are.)
  for (const [u0, u1] of [[-half, -door], [door, half]]) box(b, f, u0, u1, -t, t, -0.05, GATE.top, YELLOW, Facade.TradSide, seed);
  box(b, f, -door, door, -t, t, GATE.door, GATE.top, YELLOW, Facade.TradSide, seed);
  // The opening's head, a dark beam under the wall.
  box(b, f, -door, door, -t + 0.05, t - 0.05, GATE.door - 0.22, GATE.door, new THREE.Color('#5b2a1e'));
  const ang = Math.atan2(f.uy, f.ux);
  addPitchedRoof(b, [f.ox, f.oy, ang, half + 0.2, t + 0.15, RoofKind.HipGable], GATE.top, YELLOW, Facade.TradSide, ROOF, seed);
}

/** Adds the archways' geometry to the chunk builders. */
export function addArchways(world: WorldData, chunkAt: (x: number, y: number) => MeshBuilder): void {
  const list = archwaysOf(world);
  list.forEach(({ f, span, kind }, i) => {
    const b = chunkAt(f.ox, f.oy);
    if (kind === Archway.TempleGate) addTempleGate(b, f, span, 3 + i);
    else if (kind === Archway.StoneSingle) addStoneSingle(b, f, span);
    else if (kind === Archway.StonePost) addStonePost(b, f, span);
    else addStone(b, f, span);
  });
  if (list.length) console.info(`[archways] ${list.filter((a) => a.kind !== Archway.TempleGate).length} stone archways, ${list.filter((a) => a.kind === Archway.TempleGate).length} temple gates`);
}

/**
 * 观前街's own gate (ISSUES B225; 照片 gq_commons_09 2024-10, _07 2025, _08 2015): the stone archway standing across the
 * street at its east end carries the street's name carved in the upper panel of its middle opening, 「觀前街」 read right
 * to left, gilt, on both faces; the west mouth's gate the same. The other stone archways (宫巷, 大成坊, 凤凰街) are drawn without a name.
 */
export function buildArchwayPlaques(world: WorldData, anisotropy: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'archwayPlaques';
  const gq = world.names.indexOf('观前街');
  const onGuanqian = (x: number, y: number) => world.roads.some((r) => {
    if (r.n !== gq || gq < 0) return false;
    for (let k = 0; k + 3 < r.p.length; k += 2) {
      const ax = r.p[k], ay = r.p[k + 1], dx = r.p[k + 2] - ax, dy = r.p[k + 3] - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1);
      if (Math.hypot(x - ax - dx * t, y - ay - dy * t) < 1) return true;
    }
    return false;
  });
  // (Both gates across the street: the east one's 牌坊, and the west mouth's gate of one opening, its gilt characters on
  // the lintel in the 2022-09 panorama too small to read, taken to be the street's name as at the east end.)
  const gates = archwaysOf(world).filter((a) => (a.kind === Archway.Stone || a.kind === Archway.StoneSingle) && onGuanqian(a.f.ox, a.f.oy));
  if (!gates.length) return group;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c9a85a';
  g.font = 'bold 128px "Songti SC", "STSong", "Noto Serif CJK SC", serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  ['街', '前', '觀'].forEach((ch, k) => g.fillText(ch, 90 + k * 166, 84));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  const pos: number[] = [], uv: number[] = [], nor: number[] = [];
  // The middle opening's panel (stoneBay): between the lintels (the 牌坊's from its middle posts' top - 1.53 to - 0.45,
  // the single gate's, addStoneSingle, from - 1.18 to - 0.45).
  const face = 0.145;
  for (const { f, kind } of gates) {
    const single = kind === Archway.StoneSingle, top = single ? POST.outer + 0.8 : POST.mid;
    const v0 = top - (single ? 1.13 : 1.43), v1 = top - (single ? 0.5 : 0.55), half = (v1 - v0) * 1.6;
    for (const side of [1, -1]) {
      // The canvas's left at the viewer's left from either side (the map's y is the scene's -z: a and b run right to left).
      const w = side * face, a = -side * half, b = side * half, n = dir(f, 0, side);
      const pts = [P(f, a, w, v0), P(f, b, w, v0), P(f, b, w, v1), P(f, a, w, v1)];
      const uvs = [[1, 0], [0, 0], [0, 1], [1, 1]];
      // (Wound to face out: the map's y is the scene's -z, which turns the winding round.)
      for (const k of [0, 2, 1, 0, 3, 2]) { pos.push(pts[k].x, pts[k].y, pts[k].z); nor.push(n.x, n.y, n.z); uv.push(uvs[k][0], uvs[k][1]); }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeBoundingSphere();
  group.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })));
  return group;
}

/** The posts and piers as solid walls for the collider: [x0, y0, x1, y1, top] each, four per post. */
export function archwayColliders(world: WorldData): number[] {
  const out: number[] = [];
  const square = (f: Frame, u0: number, u1: number, w0: number, w1: number, top: number) => {
    const c = [P(f, u0, w0, 0), P(f, u1, w0, 0), P(f, u1, w1, 0), P(f, u0, w1, 0)];
    for (let k = 0; k < 4; k++) { const a = c[k], b = c[(k + 1) % 4]; out.push(a.x, -a.z, b.x, -b.z, top); }
  };
  for (const { f, span, kind } of archwaysOf(world)) {
    if (kind === Archway.TempleGate) {
      const half = span / 2, door = half - 0.7, t = GATE.thick / 2;
      square(f, -half, -door, -t, t, GATE.top);
      square(f, door, half, -t, t, GATE.top);
    } else for (const u of posts(span, kind)) square(f, u - POST.half, u + POST.half, -POST.half, POST.half, POST.mid);
  }
  return out;
}
