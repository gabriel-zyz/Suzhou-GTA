import * as THREE from 'three';
import { RoofKind, type WorldData } from './types';
import { MeshBuilder, v3, type Surface } from './meshBuilder';
import { FACADE_LAYOUT, Facade } from './facadeAtlas';
import { addPitchedRoof } from './buildings';

// Archways round 观前街, as street view shows them (百度全景 2016, 2019):
//
// - The stone memorial archways (牌坊) in the mouth of 大成坊 and across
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
// - 宫巷牌坊 (靈星門) in the mouth of 宫巷: six posts, its own section below (二级清单宫巷, B245).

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

interface ArchwayData { f: Frame; span: number; kind: number; gx: boolean }

/** Whether (x, y) is within `tol` m of the middle line of a road named `name`. */
function onRoadNamed(world: WorldData, name: string, x: number, y: number, tol: number): boolean {
  const n = world.names.indexOf(name);
  if (n < 0) return false;
  return world.roads.some((r) => {
    if (r.n !== n) return false;
    for (let k = 0; k + 3 < r.p.length; k += 2) {
      const ax = r.p[k], ay = r.p[k + 1], dx = r.p[k + 2] - ax, dy = r.p[k + 3] - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1);
      if (Math.hypot(x - ax - dx * t, y - ay - dy * t) < tol) return true;
    }
    return false;
  });
}

function archwaysOf(world: WorldData): ArchwayData[] {
  const a = world.archways ?? [];
  const out: ArchwayData[] = [];
  for (let i = 0; i + 4 < a.length; i += 5) {
    const [x, y, ang, span, kind] = a.slice(i, i + 5);
    // (宫巷牌坊: the stone one on 宫巷's middle line, its mouth at 观前街; B245.)
    const gx = kind === Archway.Stone && onRoadNamed(world, '宫巷', x, y, 1.5);
    out.push({ f: { ox: x, oy: y, ux: Math.cos(ang), uy: Math.sin(ang) }, span, kind, gx });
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

// ---------- 宫巷牌坊 (靈星門; 二级清单宫巷 12-09, ISSUES B245) ----------
//
// 百度全景 2016-03 (data/cache/landmarks/gx/pano/paifang_2016_*): three gates of two posts each in a row across the
// lane's mouth — the middle one tallest and widest, a lower one either side — and between the middle gate and each side
// gate a stretch of solid stone wall (no way through), its top a small eave of grey tiles, a round carving in its middle.
// No roof over the gates: the square posts run up well past the lintels and end in rounded caps; at the upper lintel's
// height a cloud-carved stone ear stands out from each post either side. In the middle gate two carved lintels hold the
// board, 「靈星門」 in gilt on both faces (buildArchwayPlaques); the side gates the same, plain. Drum stones before and
// behind every post's foot. Old granite, pale grey going yellow; the walls' panels a darker grey.

/** Post centres from the middle (± each), as shares of the span: the middle gate's, the side gates' inner and outer
 *  posts (_S_h350_z50: about 2.2, 4.2 and 6.5 m on 13.6). Heights: the posts, the gates' lintels, the walls. */
const GX = {
  mid: 0.162, sideIn: 0.31, half: 0.24,
  // (B245 第二批: the posts run on well past the upper lintel in a round shaft, paifang_2016_N_h172_z22, real_ear.)
  midTop: 7.2, sideTop: 5.9,
  // The middle gate's lower lintel, board and upper lintel (bottom, top each), the side gates' the same.
  midBay: [3.75, 4.15, 4.95, 5.4], sideBay: [3.0, 3.3, 3.9, 4.25],
  wallTop: 3.05, wallThick: 0.17,
  roundel: { v: 1.75, r: 0.42 },
};
const GX_STONE = new THREE.Color('#c9bea6');
const GX_CARVED = new THREE.Color('#bdb198');
const GX_WALL = new THREE.Color('#a9a497');
const GX_TILE = new THREE.Color('#55585b');

/** 宫巷牌坊's six post centres along its span. */
export function gongxiangPosts(span: number): number[] {
  const o = span / 2 - 0.3, i = span * GX.sideIn, m = span * GX.mid;
  return [-o, -i, -m, m, i, o];
}

/** The solid stretches between the middle gate and the side gates: [u0, u1] each, wall to post face. */
export function gongxiangWalls(span: number): [number, number][] {
  const [, i0, m0, m1, i1] = gongxiangPosts(span), h = GX.half;
  return [[i0 + h, m0 - h], [m1 + h, i1 - h]];
}

/** 宫巷牌坊's solid pieces in plan (six posts, two walls), each a ring [x, y]×4; every gate drawn so (normally one).
 *  Pure, for geoChecks gx-clear. */
export function gongxiangPieces(world: WorldData): number[][] {
  const out: number[][] = [];
  for (const { f, span, gx } of archwaysOf(world)) {
    if (!gx) continue;
    const sq = (u0: number, u1: number, w0: number, w1: number) => [P(f, u0, w0, 0), P(f, u1, w0, 0), P(f, u1, w1, 0), P(f, u0, w1, 0)].flatMap((v) => [v.x, -v.z]);
    for (const u of gongxiangPosts(span)) out.push(sq(u - GX.half, u + GX.half, -GX.half, GX.half));
    for (const [a, c] of gongxiangWalls(span)) out.push(sq(a, c, -GX.wallThick, GX.wallThick));
    // The drums before and behind each post (B245 第二批), the middle gate's the bigger.
    for (const [w0, w1] of gongxiangDrums(span)) for (const u of gongxiangPosts(span)) out.push(sq(u - GX_DRUM.half, u + GX_DRUM.half, w0, w1));
  }
  return out;
}

/** The drums' reach across the gate, before and behind (w0..w1 each), the bigger middle ones' for all: from the posts'
 *  faces out GX_DRUM.out × GX_DRUM_MID. */
export function gongxiangDrums(_span: number): [number, number][] {
  const r = GX.half + GX_DRUM.out * GX_DRUM_MID;
  return [[GX.half, r], [-r, -GX.half]];
}

/** How many archways are drawn as 宫巷牌坊 (gx-clear: one, no other changed). */
export const gongxiangGateCount = (world: WorldData): number => archwaysOf(world).filter((a) => a.gx).length;

/** The posts' round tops (B245 第二批, real_ear / paifang_2016_N_h172_z22): square to a block a little over the upper lintel
 *  (where the ears stand out), then a round shaft of `r`, a domed cap. */
const GX_ROUND = { over: 0.5, r: 0.2, cap: 0.22 };

/** A post: a plinth, the square shaft to a little over its gate's upper lintel (`lintelTop`), a round shaft above, a dome. */
function gxPost(b: MeshBuilder, f: Frame, u: number, top: number, lintelTop: number): void {
  const h = GX.half, sq = lintelTop + GX_ROUND.over, R = GX_ROUND.r, capFoot = top - GX_ROUND.cap;
  box(b, f, u - h - 0.06, u + h + 0.06, -h - 0.06, h + 0.06, -0.05, 0.3, GX_CARVED);
  box(b, f, u - h, u + h, -h, h, 0.3, sq, GX_STONE);
  // A thin collar where the square shaft ends.
  box(b, f, u - h - 0.03, u + h + 0.03, -h - 0.03, h + 0.03, sq - 0.08, sq, GX_CARVED);
  const N = 14, ring = (r: number, v: number) => Array.from({ length: N }, (_, k) => { const a = (k / N) * Math.PI * 2; return P(f, u + Math.cos(a) * r, Math.sin(a) * r, v); });
  const out = (k: number) => { const a = ((k + 0.5) / N) * Math.PI * 2; return dir(f, Math.cos(a), Math.sin(a)); };
  // The round shaft (wound outward: the map's y is the scene's -z).
  const r0 = ring(R, sq), r1 = ring(R, capFoot);
  for (let k = 0; k < N; k++) { const j = (k + 1) % N; b.quad(r0[j], r0[k], r1[k], r1[j], GX_STONE, out(k)); }
  // The dome: rings closing in to the top.
  let prev = r1;
  for (let s = 1; s <= 4; s++) {
    const t = (s / 4) * (Math.PI / 2), next = ring(R * Math.cos(t) + 0.001, capFoot + GX_ROUND.cap * Math.sin(t));
    for (let k = 0; k < N; k++) { const j = (k + 1) % N; b.quad(prev[j], prev[k], next[k], next[j], GX_STONE, out(k).clone().setY(Math.sin(t)).normalize()); }
    prev = next;
  }
}

/** A prism across the gate (w0..w1) of a 2D strip in (along `u`, up `v`): `lo` and `hi` its lower and upper edges, the
 *  same number of points each, point by point. */
function gxStrip(b: MeshBuilder, f: Frame, lo: [number, number][], hi: [number, number][], w0: number, w1: number, color: THREE.Color): void {
  for (let i = 0; i + 1 < lo.length; i++) {
    const q = [lo[i], lo[i + 1], hi[i + 1], hi[i]];
    for (const [w, s] of [[w0, -1], [w1, 1]] as [number, number][]) b.quad(P(f, q[0][0], w, q[0][1]), P(f, q[1][0], w, q[1][1]), P(f, q[2][0], w, q[2][1]), P(f, q[3][0], w, q[3][1]), color, dir(f, 0, s));
  }
  // Its rim, each piece facing away from the strip's middle: the lower edge, the upper edge, the first end.
  const all = [...lo, ...hi], mu = all.reduce((t, p) => t + p[0], 0) / all.length, mv = all.reduce((t, p) => t + p[1], 0) / all.length;
  const rim = (p: [number, number], q: [number, number]) => {
    let nu = -(q[1] - p[1]), nv = q[0] - p[0];
    if (nu * ((p[0] + q[0]) / 2 - mu) + nv * ((p[1] + q[1]) / 2 - mv) < 0) { nu = -nu; nv = -nv; }
    if (Math.hypot(nu, nv) < 1e-6) return;
    b.quad(P(f, p[0], w0, p[1]), P(f, q[0], w0, q[1]), P(f, q[0], w1, q[1]), P(f, p[0], w1, p[1]), color, dir(f, nu, 0).multiplyScalar(Math.abs(nu) / Math.hypot(nu, nv)).setY(nv / Math.hypot(nu, nv)));
  };
  for (let i = 0; i + 1 < lo.length; i++) { rim(lo[i], lo[i + 1]); rim(hi[i], hi[i + 1]); }
  rim(lo[0], hi[0]);
  rim(lo[lo.length - 1], hi[hi.length - 1]);
}

/** A cloud-carved ear standing out from a post's side (sd ±1 along the span) on its gate's upper lintel's top (v): a wing
 *  of stone sweeping out and up to a point (real_ear: one either side of every post, the middle posts' inner sides too). */
function gxEar(b: MeshBuilder, f: Frame, u: number, sd: number, v: number): void {
  const h = GX.half, x = (s: number) => u + sd * (h + s);
  // (A thick block, as real_ear's, its outer end rolled up in a knob: not a thin horn, B245 第二批 first proof.)
  const lo: [number, number][] = [[x(-0.02), v], [x(0.2), v], [x(0.36), v + 0.04], [x(0.48), v + 0.13], [x(0.55), v + 0.25], [x(0.56), v + 0.36]];
  const hi: [number, number][] = [[x(-0.02), v + 0.34], [x(0.2), v + 0.33], [x(0.32), v + 0.36], [x(0.4), v + 0.44], [x(0.48), v + 0.47], [x(0.56), v + 0.36]];
  gxStrip(b, f, lo, hi, -0.1, 0.1, GX_STONE);
}

/** 抱鼓石: before and behind a post's foot a tall stone bracket of stacked scrolls leaning on it (paifang_2016_N_h152_z35
 *  _westhalf: up to a man's chest, its front in three bulges going in toward the top). `k` scales it (the middle gate's). */
export const GX_DRUM = { out: 0.8, half: 0.14, tall: 1.5 };
/** The middle gate's drums a size up. */
const GX_DRUM_MID = 1.12;
function gxDrums(b: MeshBuilder, f: Frame, u: number, k: number): void {
  const h = GX.half;
  // The front's profile up from the ground: [out from the post's face, height].
  // A plinth, then three rounded scrolls one over another going in toward the top (drum_crop), then rounded off.
  const front: [number, number][] = [[0.8, 0], [0.8, 0.12]];
  const scrolls: [number, number, number, number][] = [[0.12, 0.62, 0.42, 0.8], [0.62, 1.0, 0.3, 0.62], [1.0, 1.32, 0.2, 0.46]];
  for (const [v0, v1, inner, peak] of scrolls) for (let k2 = 1; k2 <= 8; k2++) { const v = v0 + ((v1 - v0) * k2) / 8, q = (v - v0) / (v1 - v0) * 2 - 1; front.push([inner + (peak - inner) * Math.sqrt(Math.max(0, 1 - q * q)), v]); }
  for (let k2 = 1; k2 <= 5; k2++) { const a = (k2 / 5) * (Math.PI / 2); front.push([0.02 + 0.2 * Math.cos(a), 1.32 + 0.18 * Math.sin(a)]); }
  for (const s of [1, -1]) {
    const lo: [number, number][] = [], hi: [number, number][] = [];
    // (Drawn in a frame turned a quarter: its u out from the post's face across the gate (w), its w along the span.)
    const o = P(f, u, s * h, 0), g: Frame = { ox: o.x, oy: -o.z, ux: -f.uy * s, uy: f.ux * s };
    // Row by row up: the post's face (lo) and the front (hi).
    for (const [w, v] of front) { lo.push([0, v * k]); hi.push([w * k, v * k]); }
    gxStrip(b, g, lo, hi, -GX_DRUM.half, GX_DRUM.half, GX_CARVED);
  }
}

/** Two lintels and the board between across one gate, a..c along the span. */
function gxBay(b: MeshBuilder, f: Frame, a: number, c: number, [l0, l1, u0, u1]: number[]): void {
  const t = 0.17;
  box(b, f, a, c, -t, t, l0, l1, GX_CARVED);
  box(b, f, a + 0.06, c - 0.06, -t + 0.05, t - 0.05, l1, u0, GX_STONE);
  box(b, f, a, c, -t, t, u0, u1, GX_CARVED);
  // A thin moulding along each lintel's foot (the carving reads as a line from the street).
  for (const v of [l0, u0]) box(b, f, a, c, -t - 0.02, t + 0.02, v, v + 0.06, GX_STONE);
}

/** A disc of `r` on a face (side ±1 across) at (u, v), standing `out` proud of w = side·w0. */
function gxRoundel(b: MeshBuilder, f: Frame, u: number, v: number, r: number, side: number, w0: number): void {
  const n = dir(f, 0, side);
  for (const [rr, d, col] of [[r + 0.06, 0.015, GX_STONE], [r, 0.04, GX_CARVED]] as [number, number, THREE.Color][]) {
    const pt = (a: number) => P(f, u + Math.cos(a) * rr, side * (w0 + d), v + Math.sin(a) * rr);
    const c = P(f, u, side * (w0 + d), v);
    for (let k = 0; k < 20; k++) {
      const a0 = (k / 20) * Math.PI * 2, a1 = ((k + 1) / 20) * Math.PI * 2;
      // (Wound to face out either way: the map's y is the scene's -z.)
      if (side > 0) b.tri(c, pt(a1), pt(a0), col, n); else b.tri(c, pt(a0), pt(a1), col, n);
    }
  }
}

function addGongxiangGate(b: MeshBuilder, f: Frame, span: number): void {
  const ps = gongxiangPosts(span), [o0, i0, m0, m1, i1, o1] = ps, h = GX.half;
  const mid = (u: number) => u === m0 || u === m1;
  for (const u of ps) gxPost(b, f, u, mid(u) ? GX.midTop : GX.sideTop, mid(u) ? GX.midBay[3] : GX.sideBay[3]);
  for (const u of ps) gxDrums(b, f, u, mid(u) ? GX_DRUM_MID : 1);
  // The gates: the middle one's lintels high, the side ones' lower; the ears at the upper lintel.
  gxBay(b, f, m0 + h, m1 - h, GX.midBay);
  gxBay(b, f, o0 + h, i0 - h, GX.sideBay);
  gxBay(b, f, i1 + h, o1 - h, GX.sideBay);
  // (The ears on the upper lintel's top, either side of every post: real_ear. B245 第一批 had them under it, half buried.)
  for (const u of [m0, m1]) for (const sd of [-1, 1]) gxEar(b, f, u, sd, GX.midBay[3]);
  for (const u of [o0, i0, i1, o1]) for (const sd of [-1, 1]) gxEar(b, f, u, sd, GX.sideBay[3]);
  // The walls: a plinth, the darker panel in a frame, a cornice, a small eave of tiles; the round carving both faces.
  const t = GX.wallThick;
  for (const [a, c] of gongxiangWalls(span)) {
    box(b, f, a, c, -t - 0.04, t + 0.04, -0.05, 0.35, GX_CARVED);
    box(b, f, a, c, -t, t, 0.35, GX.wallTop - 0.25, GX_WALL);
    for (const [v0, v1] of [[0.35, 0.5], [GX.wallTop - 0.5, GX.wallTop - 0.25]]) box(b, f, a, c, -t - 0.03, t + 0.03, v0, v1, GX_STONE);
    for (const e of [a, c - 0.12]) box(b, f, e, e + 0.12, -t - 0.03, t + 0.03, 0.5, GX.wallTop - 0.5, GX_STONE);
    box(b, f, a, c, -t - 0.06, t + 0.06, GX.wallTop - 0.25, GX.wallTop, GX_STONE);
    // The eave: a slab of tiles out past both faces, the ridge on it.
    box(b, f, a, c, -t - 0.22, t + 0.22, GX.wallTop, GX.wallTop + 0.1, GX_TILE);
    box(b, f, a, c, -t - 0.08, t + 0.08, GX.wallTop + 0.1, GX.wallTop + 0.28, GX_TILE);
    box(b, f, a - 0.02, c + 0.02, -0.06, 0.06, GX.wallTop + 0.28, GX.wallTop + 0.4, GX_TILE);
    for (const side of [1, -1]) gxRoundel(b, f, (a + c) / 2, GX.roundel.v, GX.roundel.r, side, t);
  }
}

/** Adds the archways' geometry to the chunk builders. */
export function addArchways(world: WorldData, chunkAt: (x: number, y: number) => MeshBuilder): void {
  const list = archwaysOf(world);
  list.forEach(({ f, span, kind, gx }, i) => {
    const b = chunkAt(f.ox, f.oy);
    if (gx) addGongxiangGate(b, f, span);
    else if (kind === Archway.TempleGate) addTempleGate(b, f, span, 3 + i);
    else if (kind === Archway.StoneSingle) addStoneSingle(b, f, span);
    else if (kind === Archway.StonePost) addStonePost(b, f, span);
    else addStone(b, f, span);
  });
  if (list.length) console.info(`[archways] ${list.filter((a) => a.kind !== Archway.TempleGate).length} stone archways, ${list.filter((a) => a.kind === Archway.TempleGate).length} temple gates`);
}

/**
 * 观前街's own gate (ISSUES B225; 照片 gq_commons_09 2024-10, _07 2025, _08 2015): the stone archway standing across the
 * street at its east end carries the street's name carved in the upper panel of its middle opening, 「觀前街」 read right
 * to left, gilt, on both faces; the west mouth's gate the same. 宫巷牌坊's middle gate carries 「靈星門」 the same way on
 * both faces (paifang_2016_N_h172_z22, _S_h350_z25_lintel; B245). The other stone archways (大成坊, 凤凰街) are drawn without a name.
 */
export function buildArchwayPlaques(world: WorldData, anisotropy: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'archwayPlaques';
  // (Both gates across the street: the east one's 牌坊, and the west mouth's gate of one opening, its gilt characters on
  // the lintel in the 2022-09 panorama too small to read, taken to be the street's name as at the east end.)
  const all = archwaysOf(world);
  const gates = all.filter((a) => !a.gx && (a.kind === Archway.Stone || a.kind === Archway.StoneSingle) && onRoadNamed(world, '观前街', a.f.ox, a.f.oy, 1));
  const gx = all.filter((a) => a.gx);
  const plaque = (chars: string[], list: { f: Frame; v0: number; v1: number }[]) => {
    if (!list.length) return;
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 160;
    const g = c.getContext('2d')!;
    g.fillStyle = '#c9a85a';
    g.font = 'bold 128px "Songti SC", "STSong", "Noto Serif CJK SC", serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // (Left to right on the canvas, read right to left on the stone.)
    chars.forEach((ch, k) => g.fillText(ch, 90 + k * 166, 84));
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = anisotropy;
    const pos: number[] = [], uv: number[] = [], nor: number[] = [];
    for (const { f, v0, v1 } of list) {
      const half = (v1 - v0) * 1.6, face = list === gxList ? 0.135 : 0.145;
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
  };
  // The middle opening's panel (stoneBay): between the lintels (the 牌坊's from its middle posts' top - 1.53 to - 0.45,
  // the single gate's, addStoneSingle, from - 1.18 to - 0.45).
  const gqList = gates.map(({ f, kind }) => {
    const single = kind === Archway.StoneSingle, top = single ? POST.outer + 0.8 : POST.mid;
    return { f, v0: top - (single ? 1.13 : 1.43), v1: top - (single ? 0.5 : 0.55) };
  });
  // 宫巷牌坊's board between its middle gate's lintels (gxBay: GX.midBay[1]..[2]), a hand's breadth in from each.
  const gxList = gx.map(({ f }) => ({ f, v0: GX.midBay[1] + 0.08, v1: GX.midBay[2] - 0.08 }));
  plaque(['街', '前', '觀'], gqList);
  plaque(['門', '星', '靈'], gxList);
  if (gx.length) group.add(gxCarvings(gx, anisotropy));
  return group;
}

/**
 * 宫巷牌坊's lintels carved all over (paifang_2016_N_h172_z22, _S_h350_z25_lintel; B245 第二批): each face of each lintel,
 * the middle gate's two and the side gates', three framed panels of scrolling cloud, cut in light and shadow over the
 * stone (a see-through picture laid on the lintel's face, so the stone's own colour and light show through).
 */
function gxCarvings(gates: ArchwayData[], anisotropy: number): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const g = c.getContext('2d')!;
  const line = (draw: () => void, dx: number, dy: number, colour: string, w: number) => { g.save(); g.translate(dx, dy); g.strokeStyle = colour; g.lineWidth = w; g.beginPath(); draw(); g.stroke(); g.restore(); };
  const cut = (draw: () => void, w = 4) => { line(draw, 2, 2, 'rgba(255,248,230,0.55)', w); line(draw, 0, 0, 'rgba(60,50,35,0.62)', w); };
  // The border round the lintel and the three panels' frames.
  cut(() => g.rect(8, 10, 1008, 108), 5);
  for (let k = 0; k < 3; k++) {
    const x0 = 26 + k * 330, x1 = x0 + 312;
    cut(() => g.rect(x0, 24, x1 - x0, 80), 3);
    // Scrolling cloud: a wave along the panel, a curl in each crest and trough, small curls between.
    cut(() => { g.moveTo(x0 + 14, 64); for (let x = x0 + 14; x <= x1 - 14; x += 4) g.lineTo(x, 64 + Math.sin(((x - x0) / 52) * Math.PI) * 18); }, 4);
    for (let j = 0; j < 6; j++) {
      const cx = x0 + 40 + j * 47, up = j % 2 ? -1 : 1, cy = 64 - up * 18;
      cut(() => { for (let t = 0; t <= Math.PI * 3.2; t += 0.2) { const r = 15 - t * 1.3; const px = cx + Math.cos(t * up) * r, py = cy + Math.sin(t * up) * r; if (t === 0) g.moveTo(px, py); else g.lineTo(px, py); } }, 3);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  const pos: number[] = [], uv: number[] = [], nor: number[] = [];
  const t = 0.17 + 0.006;
  for (const { f, span } of gates) {
    const [o0, i0, m0, m1, i1, o1] = gongxiangPosts(span), h = GX.half;
    const lintels: [number, number, number, number][] = [];
    for (const [a, b] of [[m0 + h, m1 - h]]) lintels.push([a, b, GX.midBay[0] + 0.07, GX.midBay[1] - 0.01], [a, b, GX.midBay[2] + 0.07, GX.midBay[3] - 0.01]);
    for (const [a, b] of [[o0 + h, i0 - h], [i1 + h, o1 - h]]) lintels.push([a, b, GX.sideBay[0] + 0.07, GX.sideBay[1] - 0.01], [a, b, GX.sideBay[2] + 0.07, GX.sideBay[3] - 0.01]);
    for (const [a, b, v0, v1] of lintels) for (const side of [1, -1]) {
      const w = side * t, n = dir(f, 0, side), u0 = side > 0 ? b : a, u1 = side > 0 ? a : b;
      const pts = [P(f, u0, w, v0), P(f, u1, w, v0), P(f, u1, w, v1), P(f, u0, w, v1)], uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
      for (const k of [0, 2, 1, 0, 3, 2]) { pos.push(pts[k].x, pts[k].y, pts[k].z); nor.push(n.x, n.y, n.z); uv.push(uvs[k][0], uvs[k][1]); }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeBoundingSphere();
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.name = 'gongxiang-lintel-carving';
  return m;
}

/** The posts and piers as solid walls for the collider: [x0, y0, x1, y1, top] each, four per post. */
export function archwayColliders(world: WorldData): number[] {
  const out: number[] = [];
  const square = (f: Frame, u0: number, u1: number, w0: number, w1: number, top: number) => {
    const c = [P(f, u0, w0, 0), P(f, u1, w0, 0), P(f, u1, w1, 0), P(f, u0, w1, 0)];
    for (let k = 0; k < 4; k++) { const a = c[k], b = c[(k + 1) % 4]; out.push(a.x, -a.z, b.x, -b.z, top); }
  };
  for (const { f, span, kind, gx } of archwaysOf(world)) {
    if (kind === Archway.TempleGate) {
      const half = span / 2, door = half - 0.7, t = GATE.thick / 2;
      square(f, -half, -door, -t, t, GATE.top);
      square(f, door, half, -t, t, GATE.top);
    } else if (gx) {
      // (宫巷牌坊: its six posts, and the two walls, solid like them; B245.)
      for (const u of gongxiangPosts(span)) square(f, u - GX.half, u + GX.half, -GX.half, GX.half, GX.midTop);
      for (const [a, c] of gongxiangWalls(span)) square(f, a, c, -GX.wallThick, GX.wallThick, GX.wallTop);
      for (const [w0, w1] of gongxiangDrums(span)) for (const u of gongxiangPosts(span)) square(f, u - GX_DRUM.half, u + GX_DRUM.half, w0, w1, GX_DRUM.tall);
    } else for (const u of posts(span, kind)) square(f, u - POST.half, u + POST.half, -POST.half, POST.half, POST.mid);
  }
  return out;
}
