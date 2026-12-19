import * as THREE from 'three';
import type { WorldData } from './types';
import { LAMPS } from './night';
import { buildLanternCaps, buildLanternGlow, LANTERN_SWAY } from './frontKit';
import ROOF_RULES from './roofRules.json';

// 太监弄's old-name restaurant signs (二级地标「太监弄、北局」, landmarks.md「二级清单：太监弄和北局」, ISSUES B244): tall
// boards hung out from the upper floors on iron arms, read from up and down the lane (照片 gq_commons_32 约 2007:
// a red board with gilt letters and a gilt cloud on top, a stack of red discs a letter each, a yellow board with red
// letters between red cloud caps; tj_commons_04: a blue neon board; 百度全景 2014-05 宫巷口 at_173_145_tj_e: red boards
// still up). One to a restaurant along the lane, its name the one already on its board over the door (so it is the
// shop rules' pun, never the real name, B226). The user, 12-08: these restaurants keep both the board and the
// hanging sign; elsewhere a shop with a board still has no hanging sign (signs.ts `hidden`, the user 11-27).

/** The lane's centre line (map metres), west to east. */
const LANE: [number, number][] = [[-60.9, 28.7], [-28.3, 33.2], [95, 56.1]];
/** Trades that get one: eating places. */
const EATING = new Set(['restaurant', 'noodle', 'bakery']);
/** Across (m) and out from the wall to the sign's near edge. */
const W = 1.15, OFF = 0.45, POST_CLEAR = 1.8;
/** No closer than this (m) to the last one along the lane. */
const SPACING = 6;

type Style = 'red' | 'discs' | 'yellow' | 'blue';
const STYLES: Style[] = ['red', 'discs', 'yellow', 'blue'];

export interface Spot { x: number; y: number; nx: number; ny: number; z0: number; z1: number; name: string; style: Style }

export function buildTaijianSigns(world: WorldData, heightAt: (x: number, y: number) => number, shopLanterns: readonly number[] = []): THREE.Group {
  const group = new THREE.Group();
  group.name = 'taijian-signs';
  group.add(buildEastFronts(world, heightAt, shopLanterns));
  group.add(buildCornerRoofs(world));
  const spots = taijianSignSpots(world, heightAt);
  for (const sp of spots) group.add(sign(sp));
  if (!spots.length) console.warn('[taijian] no restaurant boards found along 太监弄');
  return group;
}

/** Where the hanging signs go (pure: buildTaijianSigns draws them, geoChecks tj-bj-clear measures them). */
export function taijianSignSpots(world: WorldData, heightAt: (x: number, y: number) => number): Spot[] {
  const S = world.signs, T = world.signTexts, L = world.signLooks ?? [];
  const spots: Spot[] = [];
  const seen = new Set<string>();
  const cand: { s: number; x: number; y: number; ax: number; ay: number; bx: number; by: number; bottom: number; h: number; name: string }[] = [];
  for (let i = 0; i < S.length; i += 8) {
    const look = L[S[i + 6]];
    if (!look || look.blade || look.up || !EATING.has(look.kind ?? '') || /西餐|甜品|咖啡/.test(T[S[i + 7]] ?? '')) continue;
    const [ax, ay, bx, by] = [S[i], S[i + 1], S[i + 2], S[i + 3]];
    const mx = (ax + bx) / 2, my = (ay + by) / 2, q = onLane(mx, my);
    if (q.d > 8 || q.x < -50) continue;
    cand.push({ s: q.s, x: mx, y: my, ax, ay, bx, by, bottom: S[i + 4], h: S[i + 5], name: T[S[i + 7]] });
  }
  cand.sort((a, b) => a.s - b.s);
  let lastS = -1e9;
  const posts: [number, number][] = [];
  for (const list of [world.lamps, world.lanterns]) for (let i = 0; list && i + 1 < list.length; i += 3) posts.push([list[i], list[i + 1]]);
  // (And the tall lamps' heads, over the lane at 9.8 m: B244 第四批 tj-ehigh, an arm reached for 华记菜馆's sign.)
  posts.push(...eastTallHeads(world));
  for (const c of cand) {
    if (seen.has(c.name) || c.s - lastS < SPACING) continue;
    const name = c.name.replace(/[A-Za-z\s]/g, '');
    if (name.length < 2 || name.length > 6) continue;
    // Outward: from the board toward the lane.
    const q = onLane(c.x, c.y);
    let nx = q.px - c.x, ny = q.py - c.y;
    const tl = Math.hypot(c.bx - c.ax, c.by - c.ay) || 1;
    // The facade's own normal, turned to face the lane.
    let fx = -(c.by - c.ay) / tl, fy = (c.bx - c.ax) / tl;
    if (fx * nx + fy * ny < 0) { fx = -fx; fy = -fy; }
    nx = fx; ny = fy;
    // Along the board, the first place whose sign is clear of the lane's lamp and lantern posts and their heads
    // (B244 blind look; the ones it saw were 6 m or more off the lamps, stacked only by a view down the lane).
    const tx = c.bx - c.ax, ty = c.by - c.ay;
    let px = NaN, py = NaN;
    for (const end of [0.18, 0.82, 0.5, 0.32, 0.68]) {
      const x = c.ax + tx * end, y = c.ay + ty * end, sx = x + nx * (OFF + W / 2), sy = y + ny * (OFF + W / 2);
      if (posts.every(([lx, ly]) => Math.hypot(lx - sx, ly - sy) > POST_CLEAR)) { px = x; py = y; break; }
    }
    if (Number.isNaN(px)) continue;
    const house = houseAt(world, px - nx * 1.2, py - ny * 1.2);
    // (None on 人民商场: its stone carries no hanging sign in the panoramas, at_-102_95; 宣记饭店's hung on its west corner,
    // B244 第四批 判官.)
    if (!house || house.rm) continue;
    const ground = heightAt(px, py);
    const z0 = ground + c.bottom + c.h + 0.9, top = ground + house.h - 0.8;
    if (top - z0 < 3.2) continue;
    const style = STYLES[spots.length % STYLES.length];
    const want = style === 'discs' ? Math.min(name.length, 4) * 1.45 + 0.9 : name.length * 0.95 + 1.5;
    const z1 = Math.min(top, z0 + Math.max(3.6, want));
    spots.push({ x: px, y: py, nx, ny, z0, z1, name: style === 'discs' && name.length > 4 ? name.slice(0, 4) : name, style });
    seen.add(c.name);
    lastS = c.s;
  }
  return spots;
}

// ---- 太监弄东段 (宫巷口 west to the 支弄's mouth, 2014; B244 第二批): what the old restaurants' fronts carry over the
// ground floor (tj_commons_03 王四酒家, _04 老正兴, 百度全景 2014-05 at_173_145_tj_e h240/h270; E5 太监弄 现实表 北 105–169,
// 南 95–169 「一楼顶上一圈青瓦廊檐挂红灯笼」): a band of dark timber lattice along the first floor's foot, just over the
// tiled pent eave (the 现实表's 檐 底层, buildings.ts), and red lanterns hung under that eave. ----

/** The east stretch, by x of the lane point: from the 支弄's mouth to 宫巷. */
const EAST_X0 = 46, EAST_X1 = 96;
/** The lattice band: from, to (m above the pavement), how far proud of the wall. */
const LATTICE = { z0: 3.5, z1: 4.25, out: 0.16 };
/** Lanterns under the pent eave: spacing along the wall, how far out, the cord's top (m above the pavement). */
const LANTERN = { step: 3.0, out: 0.55, top: 2.88 };
// (As the shops' own lanterns hang under a pent eave, shopfronts.ts plan 'lanterns': clear of the eave's soffit.)

/** A wall facing the lane in the east stretch: its ends, outward normal, length, the house. */
interface LaneWall { ax: number; ay: number; ux: number; uy: number; nx: number; ny: number; len: number; h: number; ev: number; seed: number }

function eastWalls(world: WorldData): LaneWall[] {
  const out: LaneWall[] = [];
  world.buildings.forEach((b, bi) => {
    if (b.rm || b.h < 6) return;
    const p = b.p, n = p.length / 2;
    for (let i = 0; i < n; i++) {
      const ax = p[2 * i], ay = p[2 * i + 1], bx = p[(2 * i + 2) % p.length], by = p[(2 * i + 3) % p.length];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 2.5) continue;
      const mx = (ax + bx) / 2, my = (ay + by) / 2, q = onLane(mx, my);
      if (q.d > 7.5 || q.x < EAST_X0 || q.x > EAST_X1) continue;
      const ux = (bx - ax) / len, uy = (by - ay) / len;
      let nx = -uy, ny = ux;
      if (nx * (q.px - mx) + ny * (q.py - my) < 0) { nx = -nx; ny = -ny; }
      // (Square to the lane only: not a gable end or a side wall into a lane's mouth.)
      if (Math.abs(nx * (q.px - mx) + ny * (q.py - my)) < 0.8 * q.d) continue;
      out.push({ ax, ay, ux, uy, nx, ny, len, h: b.h, ev: b.ev ?? 0, seed: bi });
    }
  });
  return out;
}

function buildEastFronts(world: WorldData, heightAt: (x: number, y: number) => number, shopLanterns: readonly number[]): THREE.Group {
  const g = new THREE.Group();
  g.name = 'taijian-east';
  const walls = eastWalls(world);
  const pos: [number[], number[]] = [[], []], uv: [number[], number[]] = [[], []], frame: number[] = [];
  const spots: number[] = [];
  for (const w of walls) {
    const at = (t: number, d: number, z: number) => [w.ax + w.ux * t + w.nx * d, w.ay + w.uy * t + w.ny * d, z];
    const a = 0.2, b = w.len - 0.2, ground = heightAt(w.ax + w.ux * w.len / 2, w.ay + w.uy * w.len / 2);
    const z0 = ground + LATTICE.z0, z1 = ground + LATTICE.z1, o = LATTICE.out;
    // Two lattices by the house (王四酒家's black with gilt cartouches, 老正兴's brown key pattern).
    const k = w.seed % 2;
    quad(pos[k], at(a, o, z0), at(b, o, z0), at(b, o, z1), at(a, o, z1));
    uv[k].push(a / 1.2, 0, b / 1.2, 0, b / 1.2, 1, a / 1.2, 0, b / 1.2, 1, a / 1.2, 1);
    // Its top rail and underside back to the wall, and the ends.
    quad(frame, at(a, 0, z1 + 0.05), at(b, 0, z1 + 0.05), at(b, o + 0.04, z1 + 0.05), at(a, o + 0.04, z1 + 0.05));
    quad(frame, at(a, o + 0.04, z1), at(b, o + 0.04, z1), at(b, o + 0.04, z1 + 0.05), at(a, o + 0.04, z1 + 0.05));
    quad(frame, at(a, 0, z0), at(b, 0, z0), at(b, o, z0), at(a, o, z0));
    for (const t of [a, b]) quad(frame, at(t, 0, z0), at(t, o, z0), at(t, o, z1 + 0.05), at(t, 0, z1 + 0.05));
  }
  spots.push(...eastLanternSpots(world, heightAt, shopLanterns, walls));
  const lattice = [latticeTexture(0), latticeTexture(1)];
  for (const k of [0, 1]) if (pos[k].length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos[k], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv[k], 2));
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: lattice[k], side: THREE.DoubleSide })));
  }
  if (frame.length) g.add(mesh(frame, '#2a1f19'));
  if (spots.length) {
    // The globes (lit after dark as the shops' are), and their gilt caps and cords.
    g.add(buildLanternGlow(spots));
    // (Swinging in the wind, B273: caps and cord swing with the globe.)
    if (LANTERN_SWAY) g.add(buildLanternCaps(spots));
    else {
    const caps: number[] = [];
    for (let i = 0; i + 2 < spots.length; i += 3) {
      const [x, y, zm] = [spots[i], spots[i + 1], spots[i + 2]];
      for (const [zz0, zz1, r] of [[zm + 0.17, zm + 0.23, 0.1], [zm - 0.23, zm - 0.17, 0.09], [zm + 0.23, zm + 0.5, 0.012], [zm - 0.45, zm - 0.23, 0.02]] as const) box(caps, x, y, r, zz0, zz1);
    }
    g.add(mesh(caps, '#c9a043'));
    }
  }
  return g;
}

// ---- 宫巷口's 五芳斋 (太监弄:12 and 宫巷:17, one three-storey corner house in an L): its roof as the panorama has it (百度全景
// 2014-05 at_173_145_tj_e h240 left half; E5 太监弄 现实表 南 155–169「顶上青瓦四坡顶，檐口整圈往上翘成弧线，露在外面的檐角
// 起尖翘角」): a hipped roof (the 现实表's 四坡 → RoofKind.Hip, buildings.ts) whose eaves curve up all round toward the
// corners, a tall thin dark horn at each corner showing, several round its rounded street corner. Not where the roof
// runs into the other wing or the row houses either side. The four-storey 顺记轩 across 宫巷 (宫巷:19) has a plain flat
// eave, no horns (h240 right half, h270, h300; B244 第七批 判官: the second batch had the horns on it and not here). ----

/** The horns (m): how far up over the eave and out past the corner the tip goes, its half-thickness at the foot and tip,
 *  how far up the roof its foot starts. Thin and taller than out, as the panorama's (about a third of a storey). */
const HORN = { up: 1.3, out: 0.55, r0: 0.13, r1: 0.025, back: 0.6 };
/** The eaves' curve: how much higher they are at a horn than along the middle, over how far (m) either side. */
const EAVE_LIFT = { h: 0.42, reach: 3.2, base: 0.06, lip: 0.07 };
/** Its rounded street corner: horns this far (m) back along both eaves from the corner, as well as at it. */
const FACET = 1.6;
/** A corner or eave within this (m, in plan) of another house's walls runs into its roof: no curl, no horn there. */
const JOIN_CLEAR = 0.9 + 0.4;

/** 五芳斋's two wings: the hipped roofs south of the lane at 宫巷口, laid out as buildings.ts addPitchedRoof lays a
 *  hip roof (0.9 m eaves, the rise), from the common base (the higher wing's walls, so the two eaves meet level). */
export function cornerRoofs(world: WorldData): { cx: number; cy: number; ang: number; L: number; W: number; eaveY: number; ridgeY: number; base: number; bi: number }[] {
  const picked = world.buildings.map((b, bi) => ({ b, bi })).filter(({ b }) => b.g && b.g[5] === 1 && !b.rm && b.g[0] > 74 && b.g[0] < EAST_X1 + 4 && b.g[1] > 38 && b.g[1] < 52);
  const base = Math.max(0, ...picked.map(({ b }) => b.h));
  return picked.map(({ b, bi }) => {
    const [cx, cy, ang, hl, hw] = b.g!, L = hl + 0.9, W = hw + 0.9;
    const rise = Math.max(Math.min(hw * 0.62, 7), base >= ROOF_RULES.tallFrom ? ROOF_RULES.minRise : 0);
    const eaveY = base - (rise / W) * 0.9;
    return { cx, cy, ang, L, W, eaveY, ridgeY: eaveY + rise, base, bi };
  });
}

/** For buildings.ts: the east stretch's hipped roofs with a plain ridge, no swept ends standing up like horns (五芳斋's as
 *  on the real one; 太监弄:8's 「顶上四坡青瓦」, B244 第七批 horn-east), and 五芳斋's two wings from one base. */
export function cornerRoofStyle(world: WorldData): Map<WorldData['buildings'][number], { base?: number }> {
  const out = new Map<WorldData['buildings'][number], { base?: number }>();
  for (const b of world.buildings) if (b.g && b.g[5] === 1 && !b.rm && b.g[0] > EAST_X0 && b.g[0] < EAST_X1 + 4 && b.g[1] > 38 && b.g[1] < 72) out.set(b, {});
  for (const r of cornerRoofs(world)) out.set(world.buildings[r.bi], { base: r.base });
  return out;
}

/** Distance (m, in plan) from a point to a ring's outline, 0 inside it. */
function ringDist(p: number[], x: number, y: number): number {
  let ins = false, d = Infinity;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
    const dx = xi - xj, dy = yi - yj, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - xj) * dx + (y - yj) * dy) / l2));
    d = Math.min(d, Math.hypot(x - xj - dx * t, y - yj - dy * t));
  }
  return ins ? 0 : d;
}

/** Whether a point of house bi's roof at height z runs into another house's roof (within JOIN_CLEAR of its walls, and
 *  those walls up to this roof's eaves less a metre: a lower neighbour leaves the corner over it free). */
function roofJoined(world: WorldData, bi: number, x: number, y: number, z: number): boolean {
  return world.buildings.some((o, oi) => oi !== bi && o.h >= z - 1 && ringDist(o.p, x, y) < JOIN_CLEAR);
}

/**
 * 五芳斋's roof ornaments (map metres, z up). `horns`: each horn's foot on the eave, its tip, the point up the roof it
 * rises from. `eaves`: the free runs of eave, each a list of [x, y, z of the curled edge, inward x, y, z on the roof].
 * Pure: drawn by buildCornerRoofs, measured by geoChecks tj-bj-clear.
 */
export function cornerHorns(world: WorldData): { bi: number; foot: number[]; tip: number[]; up: number[] }[] & { eaves: number[][][] } {
  const horns: { bi: number; foot: number[]; tip: number[]; up: number[] }[] = [], eaves: number[][][] = [];
  for (const r of cornerRoofs(world)) {
    const c = Math.cos(r.ang), s = Math.sin(r.ang), slope = (r.ridgeY - r.eaveY) / r.W;
    const P = (u: number, v: number) => [r.cx + u * c - v * s, r.cy + u * s + v * c];
    const free = (u: number, v: number) => { const [x, y] = P(u, v); return !roofJoined(world, r.bi, x, y, r.eaveY); };
    // The horns' places (u, v, and which way out): every free corner, and FACET back along each free eave from it.
    const spots: [number, number, number, number][] = [];
    for (const su of [1, -1]) for (const sv of [1, -1]) {
      if (!free(su * r.L, sv * r.W)) continue;
      spots.push([su * r.L, sv * r.W, su, sv]);
      if (free(su * (r.L - FACET), sv * r.W)) spots.push([su * (r.L - FACET), sv * r.W, su * 0.35, sv]);
      if (free(su * r.L, sv * (r.W - FACET))) spots.push([su * r.L, sv * (r.W - FACET), su, sv * 0.35]);
    }
    const lift = (u: number, v: number) => {
      let m = 0;
      for (const [hu, hv] of spots) { const d = Math.hypot(u - hu, v - hv); if (d < EAVE_LIFT.reach) m = Math.max(m, (1 - d / EAVE_LIFT.reach) ** 2); }
      return EAVE_LIFT.base + EAVE_LIFT.h * m;
    };
    for (const [u, v, ou, ov] of spots) {
      const [x, y] = P(u, v), z = r.eaveY + lift(u, v);
      const ol = Math.hypot(ou, ov), [tx, ty] = P(u + (ou / ol) * HORN.out, v + (ov / ol) * HORN.out);
      const [bx, by] = P(u - (ou / ol) * HORN.back, v - (ov / ol) * HORN.back);
      horns.push({ bi: r.bi, foot: [x, y, z], tip: [tx, ty, z + HORN.up], up: [bx, by, r.eaveY + HORN.back * slope + 0.05] });
    }
    // The eaves, each side in free runs (0.25 m steps), curled up toward the horns.
    const sides: [number, number, number, number][] = [[-r.L, r.W, r.L, r.W], [-r.L, -r.W, r.L, -r.W], [r.L, -r.W, r.L, r.W], [-r.L, -r.W, -r.L, r.W]];
    for (const [u0, v0, u1, v1] of sides) {
      const n = Math.max(2, Math.round(Math.hypot(u1 - u0, v1 - v0) / 0.25)), inU = u0 === u1 ? -Math.sign(u0) : 0, inV = v0 === v1 ? -Math.sign(v0) : 0;
      let run: number[][] = [];
      for (let k = 0; k <= n; k++) {
        const u = u0 + ((u1 - u0) * k) / n, v = v0 + ((v1 - v0) * k) / n;
        if (!free(u, v)) { if (run.length > 1) eaves.push(run); run = []; continue; }
        const [x, y] = P(u, v), [ix, iy] = P(u + inU * 0.45, v + inV * 0.45);
        run.push([x, y, r.eaveY + lift(u, v), ix, iy, r.eaveY + 0.45 * slope + 0.03]);
      }
      if (run.length > 1) eaves.push(run);
    }
  }
  return Object.assign(horns, { eaves });
}

function buildCornerRoofs(world: WorldData): THREE.Group {
  const g = new THREE.Group();
  g.name = 'taijian-roofs';
  const dark: number[] = [], tiles: number[] = [];
  const all = cornerHorns(world);
  for (const h of all) tube(dark, bezier(h.up, [h.foot[0], h.foot[1], h.foot[2] + 0.05], h.tip, 9), HORN.r0, HORN.r1);
  for (const run of all.eaves) {
    // The curled edge: tiles from the roof up to it, and the dark drip-tile lip along it.
    for (let i = 0; i + 1 < run.length; i++) {
      const a = run[i], b = run[i + 1];
      quad(tiles, [a[3], a[4], a[5]], [b[3], b[4], b[5]], [b[0], b[1], b[2]], [a[0], a[1], a[2]]);
    }
    tube(dark, run.map((p) => [p[0], p[1], p[2]]), EAVE_LIFT.lip, EAVE_LIFT.lip);
  }
  if (tiles.length) g.add(mesh(tiles, '#55585b'));
  if (dark.length) g.add(mesh(dark, '#2b2d30'));
  return g;
}

/** Points along a quadratic Bézier a → b → c. */
function bezier(a: number[], b: number[], c: number[], n: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, p = (1 - t) * (1 - t), q = 2 * (1 - t) * t, r = t * t;
    out.push([a[0] * p + b[0] * q + c[0] * r, a[1] * p + b[1] * q + c[1] * r, a[2] * p + b[2] * q + c[2] * r]);
  }
  return out;
}

/** A square tube along the points (map metres, z up), its half-width r0 at the start tapering to r1, the tip closed. */
function tube(out: number[], pts: number[][], r0: number, r1: number): void {
  const rings: number[][][] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2];
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;
    // A side vector square to the tangent and level where it can be, and the one square to both.
    let sx = -ty, sy = tx, sz = 0;
    const sl = Math.hypot(sx, sy) || 1;
    if (sl < 0.2) { sx = 1; sy = 0; } else { sx /= sl; sy /= sl; }
    const ux = ty * sz - tz * sy, uy = tz * sx - tx * sz, uz = tx * sy - ty * sx;
    const r = r0 + (r1 - r0) * (i / (pts.length - 1));
    const p = pts[i];
    rings.push([[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a1, b1]) => [p[0] + (sx * a1 + ux * b1) * r, p[1] + (sy * a1 + uy * b1) * r, p[2] + (sz * a1 + uz * b1) * r]));
  }
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < 4; k++) quad(out, rings[i][k], rings[i][(k + 1) % 4], rings[i + 1][(k + 1) % 4], rings[i + 1][k]);
  const e = rings[rings.length - 1];
  quad(out, e[0], e[1], e[2], e[3]);
}

/** A tall lamp (Amenity.TallLamp) stands this far (m) out from a wall with the tiled eave over its ground floor: past the
 *  eave (0.9 m) and the shops' awnings (1.7 m, and 0.3 m to spare), as the lane's lantern lamps stand (about 2.1 m). */
const LAMP_OFF_EAVE = 2.1;

/**
 * Before the fixtures are built (main.ts, nodeWorld.ts, with makeRoomForTowers): the east stretch's tall lamps that stood
 * against a wall (0.16 m off 太监弄:8, 0.09 m off 宫巷:17) went up through the tiled pent eave over its shops (B244 第三批
 * tj-ecorner, tj-blue); stood out past the eave and the awnings instead, square off the wall. Returns how many moved.
 */
export function clearEastEaves(world: WorldData): number {
  const A = world.amenities;
  if (!A) return 0;
  // (Every wall with the eave, not only those square to the lane: 宫巷:17's lamp stands on its 宫巷 side at the corner.)
  const eaved = world.buildings.filter((b) => b.ev && b.ev & 1 && !b.rm);
  let moved = 0;
  for (let i = 0; i + 4 < A.length; i += 5) {
    if (A[i + 3] !== 27 || A[i] < EAST_X0 || A[i] > EAST_X1 || A[i + 1] < 40 || A[i + 1] > 66) continue;
    let best: { d: number; x: number; y: number; nx: number; ny: number } | null = null;
    for (const b of eaved) {
      const p = b.p;
      for (let k = 0; k < p.length; k += 2) {
        const ax = p[k], ay = p[k + 1], bx = p[(k + 2) % p.length], by = p[(k + 3) % p.length], len = Math.hypot(bx - ax, by - ay);
        if (len < 0.5) continue;
        const ux = (bx - ax) / len, uy = (by - ay) / len, t = (A[i] - ax) * ux + (A[i + 1] - ay) * uy;
        if (t < -0.3 || t > len + 0.3) continue;
        const w = (A[i] - ax) * -uy + (A[i + 1] - ay) * ux, d = Math.abs(w), s = w >= 0 ? 1 : -1;
        if (d < LAMP_OFF_EAVE - 0.05 && (!best || d < best.d)) best = { d, x: ax + ux * t, y: ay + uy * t, nx: -uy * s, ny: ux * s };
      }
    }
    if (!best) continue;
    A[i] = Math.round((best.x + best.nx * LAMP_OFF_EAVE) * 100) / 100;
    A[i + 1] = Math.round((best.y + best.ny * LAMP_OFF_EAVE) * 100) / 100;
    // Its two arms along the wall, up and down the lane, not one out over the street and one back over the roof (the heads
    // reach 2.3 m either way, amenities.ts: B244 第四批 tj-ehigh, one over 华记菜馆's roof, one at its hanging sign).
    A[i + 2] = Math.round(Math.atan2(best.nx, -best.ny) * 1000) / 1000;
    moved++;
  }
  return moved;
}

/** A tall lamp's two heads (amenities.ts Amenity.TallLamp): along its facing either way, this far out (m), so long. */
export const TALL_HEAD = { at: 1.95, half: 0.35, z: 9.8 };

/** The east stretch's tall lamps' heads ([x, y] of each head's middle), for the hanging signs to keep off and the checks. */
export function eastTallHeads(world: WorldData): [number, number][] {
  const A = world.amenities ?? [], out: [number, number][] = [];
  for (let i = 0; i + 4 < A.length; i += 5) {
    if (A[i + 3] !== 27 || A[i] < EAST_X0 - 6 || A[i] > EAST_X1 + 6 || A[i + 1] < 34 || A[i + 1] > 72) continue;
    const fx = Math.cos(A[i + 2]), fy = Math.sin(A[i + 2]);
    for (const sg of [1, -1]) out.push([A[i] + fx * sg * TALL_HEAD.at, A[i + 1] + fy * sg * TALL_HEAD.at]);
  }
  return out;
}

/** How far (m, in plan) a lantern hangs off a pole, a lamp or lantern lamp's post, a fixture, a hanging sign or another lantern. */
const LANTERN_CLEAR = { post: 1.0, sign: 1.0, lantern: 1.6 };

/**
 * The red lanterns under the east stretch's pent eave ([x, y, z of the globe's middle] each): every LANTERN.step along a wall
 * with the 檐 over its ground floor, where the shops have hung none of their own; each slid along the wall (up to 1.2 m) clear
 * of the lane's concrete poles, lamp and lantern posts, fixtures and hanging signs, or left out (B244 第三批 tj-east: one hung
 * round a concrete pole). Pure, for the checks too (geoChecks tj-bj-clear).
 */
export function eastLanternSpots(world: WorldData, heightAt: (x: number, y: number) => number, shopLanterns: readonly number[], walls = eastWalls(world)): number[] {
  const posts: [number, number][] = [];
  for (const [list, st] of [[world.poles ?? [], 4], [world.lamps, 3], [world.lanterns ?? [], 3], [world.amenities ?? [], 5]] as const) for (let i = 0; i + 1 < list.length; i += st) posts.push([list[i], list[i + 1]]);
  const signs = taijianSignSpots(world, heightAt).map((sp) => [sp.x + sp.nx * (OFF + W / 2), sp.y + sp.ny * (OFF + W / 2)] as const);
  const spots: number[] = [];
  const clear = (x: number, y: number) =>
    posts.every(([px, py]) => Math.hypot(px - x, py - y) >= LANTERN_CLEAR.post)
    && signs.every(([px, py]) => Math.hypot(px - x, py - y) >= LANTERN_CLEAR.sign)
    && (() => { for (let j = 0; j + 2 < shopLanterns.length; j += 3) if (Math.hypot(shopLanterns[j] - x, shopLanterns[j + 1] - y) < LANTERN_CLEAR.lantern) return false; return true; })()
    && (() => { for (let j = 0; j + 2 < spots.length; j += 3) if (Math.hypot(spots[j] - x, spots[j + 1] - y) < LANTERN_CLEAR.lantern) return false; return true; })();
  for (const w of walls) {
    if (!(w.ev & 1)) continue;
    const ground = heightAt(w.ax + w.ux * w.len / 2, w.ay + w.uy * w.len / 2);
    const n = Math.max(1, Math.round((w.len - 1.2) / LANTERN.step));
    for (let i = 0; i <= n; i++) {
      const t0 = 0.6 + ((w.len - 1.2) * i) / Math.max(1, n);
      for (const d of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2]) {
        const t = t0 + d;
        if (t < 0.4 || t > w.len - 0.4) continue;
        const x = w.ax + w.ux * t + w.nx * LANTERN.out, y = w.ay + w.uy * t + w.ny * LANTERN.out;
        if (!clear(x, y)) continue;
        spots.push(x, y, ground + LANTERN.top - 0.06 - 0.17);
        break;
      }
    }
  }
  return spots;
}

/** A square post from z0 to z1, half-width r, round (x, y). */
function box(out: number[], x: number, y: number, r: number, z0: number, z1: number): void {
  const c = [[-r, -r], [r, -r], [r, r], [-r, r]];
  for (let k = 0; k < 4; k++) {
    const [p, q] = [c[k], c[(k + 1) % 4]];
    quad(out, [x + p[0], y + p[1], z0], [x + q[0], y + q[1], z0], [x + q[0], y + q[1], z1], [x + p[0], y + p[1], z1]);
  }
  quad(out, [x - r, y - r, z1], [x + r, y - r, z1], [x + r, y + r, z1], [x - r, y + r, z1]);
}

/** The first floor's lattice, 1.2 m to a repeat: 0 black with a rail of gilt-edged cartouches, 1 brown key pattern. */
function latticeTexture(kind: number): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 80;
  const g = cv.getContext('2d')!;
  const [bg, bar] = kind === 0 ? ['#1d1a18', '#3b322b'] : ['#3a271b', '#6a4a32'];
  g.fillStyle = bg; g.fillRect(0, 0, 128, 80);
  g.strokeStyle = bar; g.lineWidth = 3;
  // Key-pattern lattice in the lower part.
  const y0 = kind === 0 ? 34 : 8, y1 = 74;
  for (let x = 4; x < 128; x += 20) {
    g.strokeRect(x, y0, 16, y1 - y0);
    g.beginPath(); g.moveTo(x + 4, y0 + 4); g.lineTo(x + 12, y0 + 4); g.lineTo(x + 12, y1 - 10); g.lineTo(x + 4, y1 - 10); g.lineTo(x + 4, (y0 + y1) / 2); g.lineTo(x + 8, (y0 + y1) / 2); g.stroke();
  }
  g.fillStyle = bar; g.fillRect(0, y1, 128, 6); g.fillRect(0, 0, 128, 4);
  if (kind === 0) {
    // The rail of rounded gilt-edged panels (王四酒家).
    g.strokeStyle = '#d9b04a'; g.lineWidth = 3;
    for (let x = 6; x < 128; x += 32) { g.beginPath(); g.roundRect(x, 9, 26, 18, 7); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** The nearest point of the lane: arc length s from its west end, the point, how far, and x of the point. */
function onLane(x: number, y: number): { s: number; d: number; px: number; py: number; x: number } {
  let best = { s: 0, d: 1e9, px: 0, py: 0, x: 0 }, acc = 0;
  for (let i = 0; i + 1 < LANE.length; i++) {
    const [ax, ay] = LANE[i], [bx, by] = LANE[i + 1], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, l = Math.sqrt(l2);
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)), px = ax + dx * t, py = ay + dy * t, d = Math.hypot(px - x, py - y);
    if (d < best.d) best = { s: acc + t * l, d, px, py, x: px };
    acc += l;
  }
  return best;
}

function houseAt(world: WorldData, x: number, y: number): { h: number; rm: boolean } | null {
  for (const b of world.buildings) {
    const p = b.p;
    let inside = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) return { h: b.h, rm: !!b.rm };
  }
  return null;
}

/** One sign: a slab the board's colour, a painted face each side (neither mirrored), two iron arms to the wall. */
function sign(sp: Spot): THREE.Group {
  const g = new THREE.Group();
  const H = sp.z1 - sp.z0;
  const { canvas, body, colour } = paint(sp.name, sp.style, H);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  // The sign's own frame: u across (out from the wall), up, and w along the facade (its thickness).
  const ux = sp.nx, uy = sp.ny, wx = -sp.ny, wy = sp.nx, half = 0.09;
  const at = (u: number, z: number, w: number) => [sp.x + ux * (OFF + u) + wx * w, sp.y + uy * (OFF + u) + wy * w, z];
  const face = (side: number) => {
    const pos: number[] = [], uv: number[] = [];
    const w = side * (half + 0.006);
    const a = at(0, sp.z0, w), b = at(W, sp.z0, w), c = at(W, sp.z1, w), d = at(0, sp.z1, w);
    quad(pos, a, b, c, d);
    // Seen from this side, the wall is on the left for one face and on the right for the other: flip so it reads.
    const [u0, u1] = side > 0 ? [1, 0] : [0, 1];
    uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    return geo;
  };
  const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: 0.45, side: THREE.DoubleSide, emissive: new THREE.Color('#ffffff'), emissiveMap: tex });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLamps = LAMPS;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uLamps;')
      .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * uLamps * 0.75;');
  };
  mat.customProgramCacheKey = () => 'taijian-sign';
  g.add(new THREE.Mesh(face(1), mat), new THREE.Mesh(face(-1), mat));
  // The slab between the faces, over the body only (the cloud caps and discs are cut-outs).
  const slab: number[] = [];
  const zb0 = sp.z0 + body[0] * H, zb1 = sp.z0 + body[1] * H, ua = body[2] * W, ub = body[3] * W;
  for (const [p, q] of [[[ua, zb0], [ub, zb0]], [[ub, zb0], [ub, zb1]], [[ub, zb1], [ua, zb1]], [[ua, zb1], [ua, zb0]]] as [number, number][][]) {
    quad(slab, at(p[0], p[1], -half), at(q[0], q[1], -half), at(q[0], q[1], half), at(p[0], p[1], half));
  }
  g.add(mesh(slab, colour));
  // Iron arms from the wall to the sign, near its top and bottom of the body, and a strut.
  const iron: number[] = [];
  const bar = (u0: number, z0: number, u1: number, z1: number, t = 0.035) => {
    const A = at(u0 - OFF, z0, -t), B = at(u1 - OFF, z1, -t), C = at(u1 - OFF, z1, t), D = at(u0 - OFF, z0, t);
    quad(iron, A, B, C, D);
    quad(iron, [A[0], A[1], A[2] + t * 1.4], [B[0], B[1], B[2] + t * 1.4], [B[0], B[1], B[2] - t * 0.4], [A[0], A[1], A[2] - t * 0.4]);
  };
  const za = Math.min(zb1 - 0.15, sp.z1 - 0.3), zc = Math.max(zb0 + 0.15, sp.z0 + 0.3);
  bar(0, za, OFF + 0.08, za);
  bar(0, zc, OFF + 0.08, zc);
  bar(0, za - 0.9, OFF + 0.08, za - 0.05);
  g.add(mesh(iron, '#2b2a28'));
  return g;
}

/** The face: canvas, the body's [bottom, top, near, far] as shares of height and width, and the slab's colour. */
function paint(name: string, style: Style, H: number): { canvas: HTMLCanvasElement; body: [number, number, number, number]; colour: string } {
  const PX = 150; // pixels a metre
  const cw = Math.round(W * PX), chh = Math.round(H * PX);
  const cv = document.createElement('canvas');
  cv.width = cw; cv.height = chh;
  const g = cv.getContext('2d')!;
  const chars = [...name];
  const gold = '#e9c25a', red = '#a8231c';
  const font = (px: number) => `700 ${px}px "Kaiti SC", "STKaiti", "KaiTi", "Songti SC", serif`;
  const cloud = (cx: number, cy: number, w: number, h: number, fill: string, edge: string) => {
    // A ruyi cloud: three lobes and two curls, a flat foot.
    g.save();
    g.fillStyle = fill; g.strokeStyle = edge; g.lineWidth = Math.max(2, w * 0.03);
    g.beginPath();
    g.moveTo(cx - w * 0.5, cy + h * 0.5);
    g.bezierCurveTo(cx - w * 0.62, cy + h * 0.05, cx - w * 0.42, cy - h * 0.35, cx - w * 0.22, cy - h * 0.1);
    g.bezierCurveTo(cx - w * 0.22, cy - h * 0.6, cx + w * 0.22, cy - h * 0.6, cx + w * 0.22, cy - h * 0.1);
    g.bezierCurveTo(cx + w * 0.42, cy - h * 0.35, cx + w * 0.62, cy + h * 0.05, cx + w * 0.5, cy + h * 0.5);
    g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.arc(cx - w * 0.3, cy + h * 0.12, h * 0.14, 0, Math.PI * 2); g.arc(cx + w * 0.3, cy + h * 0.12, h * 0.14, 0, Math.PI * 2); g.stroke();
    g.restore();
  };
  const letters = (x: number, y0: number, y1: number, size: number, fill: string, edge: string) => {
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = font(size);
    const step = (y1 - y0) / chars.length;
    chars.forEach((ch, k) => {
      const y = y0 + step * (k + 0.5);
      g.lineWidth = size * 0.08; g.strokeStyle = edge; g.strokeText(ch, x, y);
      g.fillStyle = fill; g.fillText(ch, x, y);
    });
  };
  const cap = 0.75 * PX; // cloud cap height
  if (style === 'red' || style === 'yellow') {
    const [bg, ink, capFill, capEdge] = style === 'red' ? [red, gold, gold, '#8a6a1e'] : ['#e3b630', '#b8261b', '#c0281e', gold];
    const top = cap * 0.85, bot = chh - cap * 0.6;
    g.fillStyle = bg; g.fillRect(cw * 0.06, top, cw * 0.88, bot - top);
    g.strokeStyle = style === 'red' ? gold : '#c0281e'; g.lineWidth = cw * 0.035; g.strokeRect(cw * 0.11, top + cw * 0.05, cw * 0.78, bot - top - cw * 0.1);
    // Fine ribs across, the neon tubes of the old boards (gq_commons_32).
    g.globalAlpha = 0.18; g.strokeStyle = '#ffffff'; g.lineWidth = 1;
    for (let y = top + 6; y < bot; y += 9) { g.beginPath(); g.moveTo(cw * 0.12, y); g.lineTo(cw * 0.88, y); g.stroke(); }
    g.globalAlpha = 1;
    cloud(cw / 2, cap * 0.5, cw * 0.98, cap * 0.85, capFill, capEdge);
    if (style === 'yellow') cloud(cw / 2, chh - cap * 0.32, cw * 0.98, cap * 0.6, capFill, capEdge);
    else { g.fillStyle = gold; g.fillRect(cw * 0.3, bot, cw * 0.4, cap * 0.25); }
    letters(cw / 2, top + cw * 0.12, bot - cw * 0.12, Math.min(cw * 0.62, ((bot - top) / chars.length) * 0.82), ink, style === 'red' ? '#5a1410' : '#7a5410');
    return { canvas: cv, body: [1 - bot / chh, 1 - top / chh, 0.06, 0.94], colour: bg };
  }
  if (style === 'discs') {
    const top = cap * 0.85, n = chars.length, step = (chh - top) / n, r = Math.min(cw * 0.47, step * 0.45);
    // The spine behind: a lattice strip, red with a gilt key pattern.
    g.fillStyle = red; g.fillRect(cw * 0.38, top, cw * 0.24, chh - top);
    g.strokeStyle = gold; g.lineWidth = 3; g.strokeRect(cw * 0.4, top, cw * 0.2, chh - top - 2);
    chars.forEach((ch, k) => {
      const cy = top + step * (k + 0.5);
      g.fillStyle = red; g.beginPath(); g.arc(cw / 2, cy, r, 0, Math.PI * 2); g.fill();
      g.strokeStyle = gold; g.lineWidth = r * 0.07; g.beginPath(); g.arc(cw / 2, cy, r * 0.9, 0, Math.PI * 2); g.stroke();
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = font(r * 1.15);
      g.lineWidth = r * 0.1; g.strokeStyle = '#5a1410'; g.strokeText(ch, cw / 2, cy + r * 0.04);
      g.fillStyle = gold; g.fillText(ch, cw / 2, cy + r * 0.04);
    });
    cloud(cw / 2, cap * 0.5, cw * 0.9, cap * 0.8, gold, '#8a6a1e');
    return { canvas: cv, body: [0, 1 - top / chh, 0.38, 0.62], colour: red };
  }
  // Blue neon: a blue board, a paler blue border of bulbs, gilt letters edged red, a crest of red and gold on top.
  const blue = '#1f4fae', top = cap * 0.8;
  g.fillStyle = blue; g.fillRect(cw * 0.06, top, cw * 0.88, chh - top - cw * 0.06);
  g.strokeStyle = '#7fb2ff'; g.lineWidth = cw * 0.05; g.strokeRect(cw * 0.1, top + cw * 0.04, cw * 0.8, chh - top - cw * 0.14);
  g.fillStyle = '#f4f0dc';
  for (let y = top + cw * 0.04; y < chh - cw * 0.1; y += cw * 0.09) for (const x of [cw * 0.1, cw * 0.9]) { g.beginPath(); g.arc(x, y, cw * 0.017, 0, Math.PI * 2); g.fill(); }
  cloud(cw / 2, cap * 0.5, cw * 0.95, cap * 0.8, '#c0281e', gold);
  letters(cw / 2, top + cw * 0.12, chh - cw * 0.18, Math.min(cw * 0.6, ((chh - top - cw * 0.3) / chars.length) * 0.82), gold, '#a01a14');
  return { canvas: cv, body: [cw * 0.06 / chh, 1 - top / chh, 0.06, 0.94], colour: blue };
}

function mesh(pos: number[], colour: string): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: new THREE.Color(colour), side: THREE.DoubleSide }));
}

/** Two triangles a b c, a c d, in map metres (x east, y north, z up) to the scene's (x, height, -north). */
function quad(out: number[], a: number[], b: number[], c: number[], d: number[]): void {
  for (const p of [a, b, c, a, c, d]) out.push(p[0], p[2], -p[1]);
}
