import * as THREE from 'three';
import ROOF_RULES from './roofRules.json';
import { CivicLook, FIND_STRIDE, type WorldData } from './types';
import { BoxGrid } from './boxGrid';

// 宫巷 (二级地标「宫巷（乐群社会堂、宫巷牌坊）」, landmarks.md「二级清单：宫巷」12-09, ISSUES B245). The 牌坊 itself is drawn
// with the other archways (archways.ts, its own section); here:
//
// - 乐群社会堂 (宫巷基督教堂; 百度全景 2019-04, data/cache/landmarks/gx/pano/church_2019_*): the generator lays its hall and the
//   two square towers standing forward of the gable (lateLandmarks.mjs). Here the gable's face between the towers — its
//   pink render under a white coping, one tall round-headed window two storeys high with a red cross hung on it — the
//   little porch standing out before it under its own pointed gable, its round-arched doorway, steps down to the railing;
//   and a round-arched door in each tower's foot. The railing itself is streetFinds.ts's (LowWall n 3), open at churchGate.
// - 宫巷 north of 太监弄 (street_2016_north_h350; E5 宫巷 西 172–202 KFC, 东 150–196): two-storey 仿古 rows with a wooden
//   lattice gallery round the upper floor under the eaves, white posts up to them. Picked by their 现实表 rows (b.tr).

const PINK = '#e6b597';
const WHITE = '#f3eee4';
const GLASS = '#2b3035';
const RED = '#c62a2a';
const DOOR = '#3a2a22';
const STONE = '#c9c3b8';
const ROOF = '#4a4c50';
const WOOD = '#4a2f22';
const POST = '#ecebe6';

/** The porch: half its width, its walls' height, its gable's rise; the steps (each tread and rise); the gap kept before the railing. */
const PORCH = { half: 1.5, wall: 3.9, rise: 1.4, floor: 0.6, tread: 0.32, steps: 4, gap: 0.25 };
/** How far the hall's roof runs out past its gable (buildings.ts addPitchedRoof, a gable roof's 0.5 m), and the white coping
 *  over it: how far it reaches down past the roof's top and up over it. */
const ROOF_OUT = 0.5, COPING = { down: 0.34, up: 0.12 };
/** The red characters on the porch's face over its door, the church's name (church_2019_front_h79: six characters left to
 *  right, red, at the foot of the porch's gable; the second batch read them as 宫巷基督教堂). Their height, foot. */
export const PORCH_NAME = { text: '宫巷基督教堂', h: 0.36, foot: 3.42, width: 2.5 };
/** The tall window in the gable, over the porch's roof: half its width, the foot, the springing of its round head. */
const WIN = { half: 1.4, foot: 5.6, spring: 9.1, rim: 0.22 };
/** The gallery round the upper floor: its floor (its slab's foot over the wall signs, 3.5–4.22 m), depth, the balustrade, the posts' spacing. */
export const GALLERY = { floor: 4.45, depth: 0.85, rail: 0.95, post: 2.2, clearSign: 0.35 };
/** The 现实表 rows built as the 仿古 rows with the gallery (E5 宫巷 20 KFC, 33 the east side). */
const GALLERY_ROWS = new Set(['宫巷:20', '宫巷:33']);

type V3 = [number, number, number];

// ---- Shared with buildings.ts (B245 第二批) ----

/** 乐群社会堂's towers above their four storeys (data h, frontage-check's storeys): a band of small square windows, one
 *  each face, under a thin cornice of the wall's own colour, a flat top (church_2019_front_h79, _front_h79_up). */
export const TOWER_TOP = { band: 2.0, win: 0.8, cornice: 0.16, out: 0.07 };
/** The orange flesh-pink render (the gable's face, the porch), and the tint that turns the plain plaster wall
 *  (Facade.WallPlain's #f1eee7) and a table house's whitewash to it. */
export const CHURCH_PINK = '#e6b597';
export const PINK_TINT = '#f4c3a6';

/** The pink two-storey shop against the church's north side (E6 宫巷:18, 光明印刷 and the 糖粥 shop; church_2019_northshop
 *  _h79): the church's pink. (Its table row says 白一般: the table's word 粉 is the church's, and a row written 粉 puts up
 *  no house of its own, tableHouses.mjs; B245 第二批.) */
export const isChurchShop = (b: { tc?: string; tr?: string }): boolean => b.tc === 'E6' && b.tr === '宫巷:18';

/** 宫巷 北段's two 仿古 rows (E5 宫巷:20 KFC, :33 the east side): their hip-and-gable roofs' eaves curl up to the free
 *  corners (street_2016_north_h350), no separate horn, a plain ridge (buildings.ts leaves those out; buildGongxiang draws
 *  the curl). B245 第二批 盲看 p06, p10. */
export const isNorthRow = (b: { tc?: string; tr?: string }): boolean => b.tc === 'E5' && GALLERY_ROWS.has(b.tr ?? '');

/** The church's hall as drawn: its two sides along the towers stepped in SIDE_IN, so the towers' outer faces and the hall's
 *  side walls (the same planes in the data: the towers stand on the hall's corners, lateLandmarks.mjs) don't fight (盲看
 *  p21: the hall's window rims showing through the tower). Its front edge `lmf`; a 4-corner ring only, else as it is. */
export const SIDE_IN = 0.08;
export function churchHallRing(b: { p: number[]; lmf?: number }): number[] {
  const p = b.p;
  if (p.length !== 8) return p;
  const e = b.lmf ?? 0, at = (k: number) => [p[2 * ((e + k) % 4)], p[2 * ((e + k) % 4) + 1]];
  const [a, c, d, f] = [at(0), at(1), at(2), at(3)];
  const step = (from: number[], to: number[]) => { const l = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1; return [from[0] + ((to[0] - from[0]) / l) * SIDE_IN, from[1] + ((to[1] - from[1]) / l) * SIDE_IN]; };
  const q = [step(a, c), step(c, a), step(d, f), step(f, d)];
  const out: number[] = new Array(8);
  q.forEach((v, k) => { out[2 * ((e + k) % 4)] = v[0]; out[2 * ((e + k) % 4) + 1] = v[1]; });
  return out;
}

export interface ChurchFront {
  /** The front edge's start, along it (u), out of it (n, toward 宫巷). */
  ax: number; ay: number; ux: number; uy: number; nx: number; ny: number;
  /** The gable between the towers (u from gA to gB), its middle; the walls' height, the gable's rise and half-width. */
  gA: number; gB: number; uc: number; h: number; rise: number; hw: number;
  /** Each tower: its u range, how far out of the gable's wall it stands and how far back into the hall it reaches. */
  towers: { u0: number; u1: number; n1: number; back: number }[];
  /** How far out the porch's front stands, and the steps' foot. */
  porch: number; foot: number;
  body: WorldData['buildings'][number];
}

const fronts = new WeakMap<WorldData, ChurchFront | null>();

/** The rise buildings.ts gives 乐群社会堂's gable (addCivic: at least 5 m). */
const gableRise = (hw: number) => Math.max(Math.min(hw * 0.95, 3.8), 5.0);

/** The church's front as the generator laid it: null when the hall or its towers are missing. Pure; cached. */
export function churchFront(world: WorldData): ChurchFront | null {
  if (fronts.has(world)) return fronts.get(world)!;
  let out: ChurchFront | null = null;
  const body = world.buildings.find((b) => b.lm === CivicLook.ChurchPink && b.g);
  const towers = world.buildings.filter((b) => b.lm === CivicLook.Tower && b.lmf === 1);
  if (body && towers.length === 2) {
    const p = body.p, n = p.length / 2, e = body.lmf ?? 0;
    const ax = p[2 * e], ay = p[2 * e + 1], bx = p[(2 * e + 2) % p.length], by = p[(2 * e + 3) % p.length];
    const L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) { cx += p[2 * i] / n; cy += p[2 * i + 1] / n; }
    let nx = uy, ny = -ux;
    if ((cx - ax) * nx + (cy - ay) * ny > 0) { nx = -nx; ny = -ny; }
    const uw = (x: number, y: number) => [(x - ax) * ux + (y - ay) * uy, (x - ax) * nx + (y - ay) * ny];
    const ts = towers.map((t) => {
      const q: number[][] = [];
      for (let i = 0; i < t.p.length; i += 2) q.push(uw(t.p[i], t.p[i + 1]));
      return { u0: Math.min(...q.map((v) => v[0])), u1: Math.max(...q.map((v) => v[0])), n1: Math.max(...q.map((v) => v[1])), back: -Math.min(...q.map((v) => v[1])) };
    }).sort((a, b) => a.u0 - b.u0);
    const gA = ts[0].u1, gB = ts[1].u0;
    if (gB - gA > 2 * PORCH.half + 0.6) {
      const hw = body.g![4];
      // The railing before it (world.finds LowWall n 3): its line's distance out at the gable's middle, else 4.5 m.
      const uc = (gA + gB) / 2, F = world.finds ?? [];
      let rail = 4.5;
      for (let i = 0; i + FIND_STRIDE - 1 < F.length; i += FIND_STRIDE) {
        if (F[i + 4] !== 14 || F[i + 5] !== 3) continue;
        const [a0, a1] = uw(F[i], F[i + 1]), [b0, b1] = uw(F[i + 2], F[i + 3]);
        if ((a0 - uc) * (b0 - uc) > 0 || Math.abs(b0 - a0) < 0.1) continue;
        const k = (uc - a0) / (b0 - a0), d = a1 + (b1 - a1) * k;
        if (d > 1 && d < 9) rail = d;
      }
      const foot = rail - PORCH.gap - 0.25, porch = foot - PORCH.steps * PORCH.tread;
      out = { ax, ay, ux, uy, nx, ny, gA, gB, uc, h: body.h, rise: gableRise(hw), hw, towers: ts, porch, foot, body };
    }
  }
  fronts.set(world, out);
  return out;
}

/** Where the railing opens for the porch's steps (streetFinds.ts LowWall n 3): its middle on the railing's line, half the opening. */
export function churchGate(world: WorldData): { x: number; y: number; half: number } | null {
  const c = churchFront(world);
  if (!c) return null;
  const n = c.foot + PORCH.gap + 0.25;
  return { x: c.ax + c.ux * c.uc + c.nx * n, y: c.ay + c.uy * c.uc + c.ny * n, half: PORCH.half + 0.15 };
}

/** The porch and its steps as one solid block (people walk round it): [x0, y0, x1, y1, top] each side. */
export function gongxiangColliders(world: WorldData): number[] {
  const c = churchFront(world);
  if (!c) return [];
  const P = (u: number, n: number) => [c.ax + c.ux * u + c.nx * n, c.ay + c.uy * u + c.ny * n];
  const r = [P(c.uc - PORCH.half - 0.1, 0), P(c.uc + PORCH.half + 0.1, 0), P(c.uc + PORCH.half + 0.1, c.foot), P(c.uc - PORCH.half - 0.1, c.foot)];
  const out: number[] = [];
  for (let k = 0; k < 4; k++) out.push(...r[k], ...r[(k + 1) % 4], PORCH.wall);
  // And the 单行线 sign's pole at 干将路's mouth (B245 第二批).
  out.push(...signCollider(world));
  return out;
}

/** The porch's footprint with its steps (map ring [x, y]…), for the checks. */
export function porchRing(world: WorldData): number[] | null {
  const c = churchFront(world);
  if (!c) return null;
  const P = (u: number, n: number) => [c.ax + c.ux * u + c.nx * n, c.ay + c.uy * u + c.ny * n];
  return [...P(c.uc - PORCH.half, 0), ...P(c.uc + PORCH.half, 0), ...P(c.uc + PORCH.half, c.foot), ...P(c.uc - PORCH.half, c.foot)];
}

export interface GalleryRun {
  /** The wall's start and directions (along u, out n), the run along it t0..t1, the floor's height (ground included). */
  ax: number; ay: number; ux: number; uy: number; nx: number; ny: number; t0: number; t1: number; z: number; bi: number;
}

/** The galleries on 宫巷 north of 太监弄: on each shop front of the two rows' houses, cut round any sign hung out from the
 *  wall at the gallery's height (the blade signs, 2.9–4.5 m). Pure: drawn by buildGongxiang, measured by geoChecks gx-clear. */
export function galleryRuns(world: WorldData, heightAt: (x: number, y: number) => number = () => 0): GalleryRun[] {
  const out: GalleryRun[] = [];
  const S = world.signs ?? [];
  world.buildings.forEach((b, bi) => {
    if (b.tc !== 'E5' || !b.tr || !GALLERY_ROWS.has(b.tr)) return;
    const p = b.p, fr = b.fr ?? [];
    let cx = 0, cy = 0;
    for (let i = 0; i < p.length; i += 2) { cx += (2 * p[i]) / p.length; cy += (2 * p[i + 1]) / p.length; }
    for (let k = 0; k + 1 < fr.length; k += 2) {
      if (fr[k + 1] !== 2) continue;
      const e = fr[k], ax = p[2 * e], ay = p[2 * e + 1], bx = p[(2 * e + 2) % p.length], by = p[(2 * e + 3) % p.length];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 1.5) continue;
      const ux = (bx - ax) / len, uy = (by - ay) / len;
      let nx = uy, ny = -ux;
      if ((cx - ax) * nx + (cy - ay) * ny > 0) { nx = -nx; ny = -ny; }
      // The signs standing out of this wall at the gallery's height: cut the run round each.
      const cuts: [number, number][] = [];
      for (let i = 0; i + 7 < S.length; i += 8) {
        const z0 = S[i + 4], z1 = z0 + S[i + 5];
        if (z1 < GALLERY.floor - 0.2 || z0 > GALLERY.floor + GALLERY.rail) continue;
        for (const [x, y] of [[S[i], S[i + 1]], [S[i + 2], S[i + 3]]]) {
          const t = (x - ax) * ux + (y - ay) * uy, d = (x - ax) * nx + (y - ay) * ny;
          if (t > -0.5 && t < len + 0.5 && d > 0.05 && d < GALLERY.depth + 0.3) cuts.push([t - GALLERY.clearSign, t + GALLERY.clearSign]);
        }
      }
      // Round a pole, lamp or street fixture standing against the wall (a pole by 宫巷:33's 碧凤坊 corner).
      for (const [list, st] of [[world.poles ?? [], 4], [world.lamps ?? [], 3], [world.lanterns ?? [], 3], [world.amenities ?? [], 5]] as [number[], number][]) {
        for (let i = 0; i + 1 < list.length; i += st) {
          const t = (list[i] - ax) * ux + (list[i + 1] - ay) * uy, d = (list[i] - ax) * nx + (list[i + 1] - ay) * ny;
          if (t > -0.5 && t < len + 0.5 && d > -0.2 && d < GALLERY.depth + 0.4) cuts.push([t - 0.45, t + 0.45]);
        }
      }
      // And where another house stands against this wall's end (宫巷:19's four storeys by KFC): no gallery into it.
      const near = (x: number, y: number) => houseBoxes(world).near(x, y, 0.75).some((oi) => oi !== bi && ringGap(world.buildings[oi].p, x, y) < 0.25);
      for (let t0 = 0; t0 < len; t0 += 0.1) {
        const P = (n: number) => [ax + ux * t0 + nx * n, ay + uy * t0 + ny * n];
        if ([0.1, GALLERY.depth / 2, GALLERY.depth + 0.1].some((n) => near(...(P(n) as [number, number])))) cuts.push([t0 - 0.2, t0 + 0.2]);
      }
      cuts.sort((a, c) => a[0] - c[0]);
      let t = 0.05;
      const z = heightAt(ax + ux * len / 2, ay + uy * len / 2) + GALLERY.floor;
      for (const [c0, c1] of [...cuts, [len - 0.05, Infinity] as [number, number]]) {
        if (c0 - t > 0.8) out.push({ ax, ay, ux, uy, nx, ny, t0: t, t1: Math.min(c0, len - 0.05), z, bi });
        t = Math.max(t, c1);
      }
    }
  });
  return out;
}

/** Distance (m, in plan) from a point to a ring's outline, 0 inside it. */
/**
 * The houses' boxes in a grid, by their place in world.buildings (ISSUES F25): "does another house stand within a hand
 * of this point" measured against the few houses there, not every ring in town at every step along a wall (2.7 s of
 * the loading). The boxes 3 m wide of the footprints (canglang.ts draws a few houses' corners back by up to 2 m).
 */
const houseBoxCache = new WeakMap<WorldData, BoxGrid>();
function houseBoxes(world: WorldData): BoxGrid {
  let grid = houseBoxCache.get(world);
  if (!grid || grid.count !== world.buildings.length) {
    grid = new BoxGrid(24);
    for (const b of world.buildings) grid.addRing(b.p, 3);
    houseBoxCache.set(world, grid);
  }
  return grid;
}
function ringGap(p: number[], x: number, y: number): number {
  let ins = false, d = Infinity;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
    const dx = xi - xj, dy = yi - yj, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - xj) * dx + (y - yj) * dy) / l2));
    d = Math.min(d, Math.hypot(x - xj - dx * t, y - yj - dy * t));
  }
  return ins ? 0 : d;
}

/** Map metres (x east, y north, z up) to the scene's (x, height, -north), two triangles a b c, a c d. */
function quad(out: number[], a: V3, b: V3, c: V3, d: V3): void {
  for (const p of [a, b, c, a, c, d]) out.push(p[0], p[2], -p[1]);
}
function tri(out: number[], a: V3, b: V3, c: V3): void {
  for (const p of [a, b, c]) out.push(p[0], p[2], -p[1]);
}
/** A box in a frame: origin (ox, oy), along (ux, uy), out (nx, ny); u0..u1 along, n0..n1 out, z0..z1 up. */
function box(out: number[], ox: number, oy: number, ux: number, uy: number, nx: number, ny: number, u0: number, u1: number, n0: number, n1: number, z0: number, z1: number): void {
  const P = (u: number, n: number, z: number): V3 => [ox + ux * u + nx * n, oy + uy * u + ny * n, z];
  const c: [number, number][] = [[u0, n0], [u1, n0], [u1, n1], [u0, n1]];
  for (let k = 0; k < 4; k++) { const [a, b] = [c[k], c[(k + 1) % 4]]; quad(out, P(a[0], a[1], z0), P(b[0], b[1], z0), P(b[0], b[1], z1), P(a[0], a[1], z1)); }
  quad(out, P(u0, n0, z1), P(u1, n0, z1), P(u1, n1, z1), P(u0, n1, z1));
  quad(out, P(u0, n0, z0), P(u0, n1, z0), P(u1, n1, z0), P(u1, n0, z0));
}
function mesh(pos: number[], colour: string): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: new THREE.Color(colour), side: THREE.DoubleSide }));
}

/** A round-headed opening on a face (u along, z up) at depth n: a flat plate of colour into `out` from foot to the top of
 *  its arch, half-width `half`, its head springing at `spring`. */
function arch(out: number[], P: (u: number, n: number, z: number) => V3, uc: number, half: number, foot: number, spring: number, n: number): void {
  quad(out, P(uc - half, n, foot), P(uc + half, n, foot), P(uc + half, n, spring), P(uc - half, n, spring));
  const N = 14;
  for (let k = 0; k < N; k++) {
    const a0 = (k / N) * Math.PI, a1 = ((k + 1) / N) * Math.PI;
    tri(out, P(uc, n, spring), P(uc + Math.cos(a0) * half, n, spring + Math.sin(a0) * half), P(uc + Math.cos(a1) * half, n, spring + Math.sin(a1) * half));
  }
}

function buildChurch(world: WorldData, heightAt: (x: number, y: number) => number, g: THREE.Group): void {
  const c = churchFront(world);
  if (!c) { console.warn('[gongxiang] 乐群社会堂的正面没找到（教堂或两座塔不在数据里），门廊和大窗没画'); return; }
  const z0 = heightAt(c.ax + c.ux * c.uc + c.nx * 1, c.ay + c.uy * c.uc + c.ny * 1);
  const P = (u: number, n: number, z: number): V3 => [c.ax + c.ux * u + c.nx * n, c.ay + c.uy * u + c.ny * n, z0 + z];
  const pink: number[] = [], white: number[] = [], glass: number[] = [], red: number[] = [], door: number[] = [], stone: number[] = [], roof: number[] = [];
  // The gable's face between the towers, up under the roof's top (buildings.ts addPitchedRoof's gable roof: eaves 0.5 m out
  // past the walls, the rise over hw + 0.5, the eaves dropped to meet the wall top), a hand proud.
  const RW = c.hw + ROOF_OUT, eave = c.h - (c.rise / RW) * ROOF_OUT, roofTop = (u: number) => eave + c.rise * (1 - Math.abs(u - c.uc) / RW);
  const roofAt = (u: number) => roofTop(u) - 0.06;
  const F = 0.04;
  const N = 12;
  for (let k = 0; k < N; k++) {
    const u0 = c.gA + ((c.gB - c.gA) * k) / N, u1 = c.gA + ((c.gB - c.gA) * (k + 1)) / N;
    quad(pink, P(u0, F, 0), P(u1, F, 0), P(u1, F, roofAt(u1)), P(u0, F, roofAt(u0)));
  }
  // The white coping along the gable's two edges, standing out over the roof's end (its 0.5 m past the wall) and closing it
  // under, so from the street the gable's edge is a white band, not the roof's dark verge (church_2019_front_h79_up; B245
  // 第二批 判官 chfront_gable).
  for (const [ua, ub] of [[c.gA, c.uc], [c.uc, c.gB]]) {
    const za = roofTop(ua), zb = roofTop(ub), o = ROOF_OUT + 0.06, lo = COPING.down, hi = COPING.up;
    quad(white, P(ua, o, za - lo), P(ub, o, zb - lo), P(ub, o, zb + hi), P(ua, o, za + hi));
    quad(white, P(ua, F, za + hi), P(ub, F, zb + hi), P(ub, o, zb + hi), P(ua, o, za + hi));
    quad(white, P(ua, F, za - lo), P(ub, F, zb - lo), P(ub, o, zb - lo), P(ua, o, za - lo));
  }
  // A plinth of small grey tiles along its foot.
  box(stone, c.ax, c.ay, c.ux, c.uy, c.nx, c.ny, c.gA, c.gB, 0, F + 0.06, z0 - 0.05, z0 + 0.55);
  // The tall window: its white rim, the dark glass, the glazing bars, the red cross hung on it.
  arch(white, P, c.uc, WIN.half + WIN.rim, WIN.foot - WIN.rim, WIN.spring, F + 0.02);
  arch(glass, P, c.uc, WIN.half, WIN.foot, WIN.spring, F + 0.04);
  const bars = (u0: number, u1: number, za: number, zb: number) => box(white, c.ax, c.ay, c.ux, c.uy, c.nx, c.ny, u0, u1, F + 0.04, F + 0.07, z0 + za, z0 + zb);
  for (const du of [-WIN.half / 3, WIN.half / 3]) bars(c.uc + du - 0.04, c.uc + du + 0.04, WIN.foot, WIN.spring + Math.sqrt(WIN.half ** 2 - du * du) - 0.02);
  for (const z of [WIN.foot + 1.2, WIN.foot + 2.4, WIN.spring]) bars(c.uc - WIN.half, c.uc + WIN.half, z - 0.04, z + 0.04);
  box(red, c.ax, c.ay, c.ux, c.uy, c.nx, c.ny, c.uc - 0.07, c.uc + 0.07, F + 0.07, F + 0.13, z0 + 6.6, z0 + 8.2);
  box(red, c.ax, c.ay, c.ux, c.uy, c.nx, c.ny, c.uc - 0.45, c.uc + 0.45, F + 0.07, F + 0.13, z0 + 7.6, z0 + 7.77);
  // The porch: pink walls, its own pointed gable to the street under a tiled roof, the round-arched doorway, a pale tablet.
  const ph = PORCH.half, pw = PORCH.wall, pn = c.porch;
  box(pink, c.ax, c.ay, c.ux, c.uy, c.nx, c.ny, c.uc - ph, c.uc + ph, 0, pn, z0, z0 + pw);
  box(stone, c.ax, c.ay, c.ux, c.uy, c.nx, c.ny, c.uc - ph - 0.03, c.uc + ph + 0.03, 0, pn + 0.03, z0 - 0.05, z0 + PORCH.floor);
  const top = pw + PORCH.rise;
  tri(pink, P(c.uc - ph, pn, pw), P(c.uc + ph, pn, pw), P(c.uc, pn, top));
  for (const s of [-1, 1]) {
    // The roof's slopes from the gable's face back to the hall's wall, no further out than the walls; over each edge a white
    // coping a hand out past the face and the wall, which ends square at the eave (B245 第一批's slopes ran 0.25 m past it
    // and hung as two black triangles, 盲看 p04).
    const e = ph + 0.12;
    quad(roof, P(c.uc + s * e, pn, pw - 0.02), P(c.uc, pn, top + 0.02), P(c.uc, 0, top + 0.02), P(c.uc + s * e, 0, pw - 0.02));
    const cA = P(c.uc + s * e, pn + 0.06, pw - 0.1), cB = P(c.uc, pn + 0.06, top - 0.06), cC = P(c.uc, pn + 0.06, top + 0.16), cD = P(c.uc + s * e, pn + 0.06, pw + 0.12);
    quad(white, cA, cB, cC, cD);
    quad(white, cD, cC, P(c.uc, pn - 0.2, top + 0.16), P(c.uc + s * e, pn - 0.2, pw + 0.12));
    quad(white, cA, cD, P(c.uc + s * e, pn - 0.2, pw + 0.12), P(c.uc + s * e, pn - 0.2, pw - 0.1));
  }
  arch(white, P, c.uc, 0.78, PORCH.floor, 2.55, pn + 0.02);
  arch(door, P, c.uc, 0.6, PORCH.floor, 2.55, pn + 0.04);
  // The steps from the porch's floor down to the railing's opening.
  for (let k = 0; k < PORCH.steps; k++) {
    const n0 = pn + k * PORCH.tread, zt = PORCH.floor - (k + 1) * (PORCH.floor / (PORCH.steps + 1));
    box(stone, c.ax, c.ay, c.ux, c.uy, c.nx, c.ny, c.uc - ph + 0.1, c.uc + ph - 0.1, n0, n0 + PORCH.tread, z0 - 0.05, z0 + zt);
  }
  // A round-arched door in each tower's foot, on its street face.
  for (const t of c.towers) {
    const um = (t.u0 + t.u1) / 2;
    arch(white, P, um, 0.72, 0, 2.45, t.n1 + 0.02);
    arch(door, P, um, 0.55, 0, 2.45, t.n1 + 0.04);
  }
  // 莲目巷's side (plain flat pink render, buildings.ts): big square windows of dark wooden lattice over white sills, two storeys (church_2019_SE_h330; B245 第二批,
  // not the front's round-headed ones), behind the tower.
  const wood: number[] = [];
  for (const w of sideWindows(world)) {
    const bx = (list: number[], t0: number, t1: number, d0: number, d1: number, za: number, zb: number) => box(list, w.ox, w.oy, w.ux, w.uy, w.nx, w.ny, t0, t1, d0, d1, z0 + za, z0 + zb);
    const { t, half, za, zb } = w;
    bx(glass, t - half, t + half, 0, 0.03, za, zb);
    for (const [a, b] of [[t - half - 0.07, t - half], [t + half, t + half + 0.07]]) bx(wood, a, b, 0, 0.08, za - 0.07, zb + 0.07);
    for (const [a, b] of [[za - 0.07, za], [zb, zb + 0.07]]) bx(wood, t - half - 0.07, t + half + 0.07, 0, 0.08, a, b);
    for (const k of [1, 2, 3]) { const x = t - half + ((2 * half) * k) / 4; bx(wood, x - 0.025, x + 0.025, 0, 0.06, za, zb); }
    const rows = Math.max(2, Math.round((zb - za) / 0.42));
    for (let k = 1; k < rows; k++) { const z = za + ((zb - za) * k) / rows; bx(wood, t - half, t + half, 0, 0.06, z - 0.025, z + 0.025); }
    bx(white, t - half - 0.14, t + half + 0.14, 0, 0.14, za - 0.19, za - 0.07);
  }
  for (const [list, colour] of [[pink, PINK], [white, WHITE], [glass, GLASS], [red, RED], [door, DOOR], [stone, STONE], [roof, ROOF], [wood, DOOR]] as [number[], string][]) if (list.length) g.add(mesh(list, colour));
  g.add(porchName(c, P));
}

/** The church's name in red on the porch's face (PORCH_NAME), left to right, raised a finger off the render. */
function porchName(c: ChurchFront, P: (u: number, n: number, z: number) => V3): THREE.Mesh {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 160;
  const g = cv.getContext('2d')!;
  g.font = 'bold 132px "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const n = PORCH_NAME.text.length, step = 1024 / n;
  // A darker edge under each character (raised letters in the light), the red over it.
  for (const [dx, dy, col] of [[3, 4, '#6e1414'], [0, 0, '#c4221c']] as [number, number, string][]) {
    g.fillStyle = col;
    [...PORCH_NAME.text].forEach((ch, k) => g.fillText(ch, step * (k + 0.5) + dx, 84 + dy));
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const hw = PORCH_NAME.width / 2, n0 = c.porch + 0.04, z0 = PORCH_NAME.foot, z1 = z0 + PORCH_NAME.h * 1.18;
  // (Left to right as seen from the street: B245 第二批's first proof had them mirrored, so the picture runs from b to a.)
  const a = P(c.uc + hw, n0, z0), b = P(c.uc - hw, n0, z0), cc = P(c.uc - hw, n0, z1), d = P(c.uc + hw, n0, z1);
  const pos: number[] = [], uv: number[] = [];
  const pts = [a, b, cc, d].map((p) => [p[0], p[2], -p[1]]), uvs = [[1, 0], [0, 0], [0, 1], [1, 1]];
  for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...pts[k]); uv.push(...uvs[k]); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.name = 'gongxiang-porch-name';
  return m;
}

export interface SideWindow { ox: number; oy: number; ux: number; uy: number; nx: number; ny: number; t: number; half: number; za: number; zb: number; list: string }

/** The square windows on the hall's side along 莲目巷 (the drawn wall, churchHallRing): each its middle t along the wall from
 *  its front corner, half its width, foot and head over the ground; the wall's frame (along it into the block, out of it).
 *  Behind the tower, from 0.7 m past its back to 0.7 m short of the hall's back corner. Pure, for the check. */
export function sideWindows(world: WorldData): SideWindow[] {
  const c = churchFront(world);
  if (!c) return [];
  const ring = churchHallRing(c.body), e = c.body.lmf ?? 0, n = ring.length / 2;
  if (n !== 4) return [];
  // The side at the front edge's far end (u = its length: 莲目巷's, south) — edge e + 1, from the front corner back.
  const ax = ring[2 * ((e + 1) % 4)], ay = ring[2 * ((e + 1) % 4) + 1], bx = ring[2 * ((e + 2) % 4)], by = ring[2 * ((e + 2) % 4) + 1];
  const L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
  // Out of the wall: along the front edge, away from the hall.
  const ox = c.ux, oy = c.uy;
  const back = Math.max(...c.towers.map((t) => t.back)) + 0.7, end = L - 0.7;
  const out: SideWindow[] = [];
  const count = Math.max(1, Math.floor((end - back) / 2.6));
  for (let k = 0; k < count; k++) {
    const t = back + ((end - back) * (k + 0.5)) / count;
    out.push({ ox: ax, oy: ay, ux, uy, nx: ox, ny: oy, t, half: 0.62, za: 0.95, zb: 2.75, list: 'wood' });
    out.push({ ox: ax, oy: ay, ux, uy, nx: ox, ny: oy, t, half: 0.62, za: 4.15, zb: 5.65, list: 'wood' });
  }
  return out;
}

/** 宫巷 北段's curled eaves: how much the eave rises at a free corner, over how far back along it, the drip-tile lip's
 *  half-thickness, how far the corner's tip reaches out past it; within JOIN of another house's walls a corner runs into
 *  its roof and stays flat (B244 第六批). */
const CURL = { h: 0.36, reach: 2.4, lip: 0.05, tip: 0.1, join: 1.3 };

export interface CurlRoof {
  bi: number;
  /** The curled eave runs: [x, y, z of the curled edge, x, y, z of the roof 0.45 m in] each point. */
  runs: number[][][];
  /** The free corners' tips: [x, y, z], and the two eave points they spring from. */
  tips: { tip: number[]; a: number[]; b: number[] }[];
}

/** The two rows' hip-and-gable roofs, laid out as buildings.ts addPitchedRoof lays one (0.9 m eaves, the rise at least
 *  ROOF_RULES.minRise over two storeys), their eaves curling up toward each corner not run into another house. Pure. */
export function northCurls(world: WorldData): CurlRoof[] {
  const out: CurlRoof[] = [];
  world.buildings.forEach((b, bi) => {
    if (!isNorthRow(b) || !b.g || b.g[5] !== 3) return;
    const [cx, cy, ang, hl, hw] = b.g, L = hl + 0.9, W = hw + 0.9;
    const rise = Math.max(Math.min(hw * 0.62, 7), b.h >= ROOF_RULES.tallFrom ? ROOF_RULES.minRise : 0), slope = rise / W, eaveY = b.h - slope * 0.9;
    const c = Math.cos(ang), s = Math.sin(ang), P = (u: number, v: number) => [cx + u * c - v * s, cy + u * s + v * c];
    const joined = (u: number, v: number) => { const [x, y] = P(u, v); return houseBoxes(world).near(x, y, CURL.join + 0.5).some((oi) => { const o = world.buildings[oi]; return oi !== bi && o.h >= eaveY - 1 && ringGap(o.p, x, y) < CURL.join; }); };
    const corners: [number, number][] = [];
    for (const su of [1, -1]) for (const sv of [1, -1]) if (!joined(su * L, sv * W)) corners.push([su * L, sv * W]);
    const reach = Math.min(CURL.reach, W * 0.8);
    const lift = (u: number, v: number) => { let m = 0; for (const [cu, cv] of corners) { const d = Math.hypot(u - cu, v - cv); if (d < reach) m = Math.max(m, (1 - d / reach) ** 2); } return CURL.h * m; };
    const runs: number[][][] = [];
    const sides: [number, number, number, number][] = [[-L, W, L, W], [-L, -W, L, -W], [L, -W, L, W], [-L, -W, -L, W]];
    for (const [u0, v0, u1, v1] of sides) {
      const n = Math.max(2, Math.round(Math.hypot(u1 - u0, v1 - v0) / 0.2)), inU = u0 === u1 ? -Math.sign(u0) : 0, inV = v0 === v1 ? -Math.sign(v0) : 0;
      let run: number[][] = [];
      for (let k = 0; k <= n; k++) {
        const u = u0 + ((u1 - u0) * k) / n, v = v0 + ((v1 - v0) * k) / n, l = lift(u, v);
        if (l < 0.01) { if (run.length > 1) runs.push(run); run = []; continue; }
        const [x, y] = P(u, v), [ix, iy] = P(u + inU * 0.45, v + inV * 0.45);
        run.push([x, y, eaveY + l, ix, iy, eaveY + 0.45 * slope + 0.02]);
      }
      if (run.length > 1) runs.push(run);
    }
    const tips = corners.map(([u, v]) => {
      const su = Math.sign(u), sv = Math.sign(v), [tx, ty] = P(u + su * CURL.tip * 0.7, v + sv * CURL.tip * 0.7);
      const [ax, ay] = P(u - su * 0.35, v), [bx, by] = P(u, v - sv * 0.35);
      return { tip: [tx, ty, eaveY + CURL.h + 0.04], a: [ax, ay, eaveY + lift(u - su * 0.35, v)], b: [bx, by, eaveY + lift(u, v - sv * 0.35)] };
    });
    out.push({ bi, runs, tips });
  });
  return out;
}

function buildCurls(world: WorldData, g: THREE.Group): number {
  const tiles: number[] = [], dark: number[] = [];
  const all = northCurls(world);
  for (const r of all) {
    for (const run of r.runs) {
      for (let i = 0; i + 1 < run.length; i++) {
        const a = run[i], b = run[i + 1];
        quad(tiles, [a[3], a[4], a[5]], [b[3], b[4], b[5]], [b[0], b[1], b[2]], [a[0], a[1], a[2]]);
        // The drip-tile lip along the curled edge: a thin dark face under it.
        quad(dark, [a[0], a[1], a[2] - CURL.lip * 2], [b[0], b[1], b[2] - CURL.lip * 2], [b[0], b[1], b[2] + 0.01], [a[0], a[1], a[2] + 0.01]);
      }
    }
    // (The corner closed by a small tile piece only: B245 第二批's first proof had a dark tip on it, which read as the thin
    // spike the brief rules out.)
    for (const t of r.tips) tri(tiles, t.a as V3, t.b as V3, t.tip as V3);
  }
  if (tiles.length) g.add(mesh(tiles, '#55585b'));
  if (dark.length) g.add(mesh(dark, '#2b2d30'));
  return all.reduce((n, r) => n + r.tips.length, 0);
}

function buildGalleries(world: WorldData, heightAt: (x: number, y: number) => number, g: THREE.Group): number {
  const wood: number[] = [], post: number[] = [];
  const runs = galleryRuns(world, heightAt);
  for (const r of runs) {
    const { ax, ay, ux, uy, nx, ny, t0, t1, z } = r, D = GALLERY.depth, H = world.buildings[r.bi].h;
    // The floor, its dark edge; the balustrade's rails and its close slats; the white posts up under the eaves.
    box(wood, ax, ay, ux, uy, nx, ny, t0, t1, 0, D, z - 0.16, z);
    box(wood, ax, ay, ux, uy, nx, ny, t0, t1, D - 0.07, D, z + GALLERY.rail - 0.07, z + GALLERY.rail);
    box(wood, ax, ay, ux, uy, nx, ny, t0, t1, D - 0.06, D - 0.01, z + 0.12, z + 0.17);
    for (let t = t0 + 0.1; t < t1 - 0.05; t += 0.14) box(wood, ax, ay, ux, uy, nx, ny, t - 0.025, t + 0.025, D - 0.06, D - 0.02, z, z + GALLERY.rail - 0.07);
    const top = heightAt(ax, ay) + H - 0.55, n = Math.max(1, Math.round((t1 - t0) / GALLERY.post));
    for (let k = 0; k <= n; k++) {
      const t = Math.min(Math.max(t0 + ((t1 - t0) * k) / n, t0 + 0.08), t1 - 0.08);
      box(post, ax, ay, ux, uy, nx, ny, t - 0.08, t + 0.08, D - 0.2, D - 0.04, z, top);
    }
  }
  if (wood.length) g.add(mesh(wood, WOOD));
  if (post.length) g.add(mesh(post, POST));
  return runs.length;
}

// ---- 宫巷南段's mouth on 干将路 (B245 第二批, street_2019_south_h349) ----

/** The stone panel let into the slabs at the mouth: pale, framed in darker slabs, a dark grey diamond in it. Along the
 *  road (along) and across (across), its middle `at` m in from the mouth. The 单行线 sign on the right (east) kerb: how far
 *  in, how far out from the road's middle line, the pole's height, the board. */
export const MOUTH = { at: 9.5, along: 2.6, across: 3.6, frame: 0.3, diamond: [1.7, 1.15] as const };
export const ONE_WAY_SIGN = { at: 4.2, out: 6.35, pole: 2.3, board: [0.5, 0.62] as const, r: 0.04 };

export interface Mouth { x: number; y: number; ux: number; uy: number; nx: number; ny: number; half: number }

/** 宫巷's southern end, where it leaves 干将路 going north: the start of its carriageway's road and its direction in, with
 *  its right (east) side's normal. The southernmost start of a 宫巷 road of the 小巷-and-up kinds (not the stub inside
 *  干将路's own ribbon). Pure. */
export function gongxiangMouth(world: WorldData): Mouth | null {
  const n = world.names.indexOf('宫巷');
  if (n < 0) return null;
  let best: Mouth | null = null;
  for (const r of world.roads) {
    if (r.n !== n || r.p.length < 4 || (r.s ?? r.k) !== 3) continue;
    const [x, y, x1, y1] = r.p, l = Math.hypot(x1 - x, y1 - y) || 1, ux = (x1 - x) / l, uy = (y1 - y) / l;
    if (uy <= 0.5 || (best && y >= best.y)) continue;
    best = { x, y, ux, uy, nx: uy, ny: -ux, half: r.w / 2 };
  }
  return best;
}

/** The panel's four corners: [x, y] each. Pure, for the checks. */
export function mouthPanel(world: WorldData): [number, number][] {
  const m = gongxiangMouth(world);
  if (!m) return [];
  const cx = m.x + m.ux * MOUTH.at, cy = m.y + m.uy * MOUTH.at, a = MOUTH.along / 2, c = MOUTH.across / 2;
  return [[-a, -c], [-a, c], [a, c], [a, -c]].map(([p, q]) => [cx + m.ux * p + m.nx * q, cy + m.uy * p + m.ny * q]);
}

/** The 单行线 sign's pole: [x, y]. Pure, for the checks. */
export function oneWaySignAt(world: WorldData): [number, number] | null {
  const m = gongxiangMouth(world);
  if (!m) return null;
  return [m.x + m.ux * ONE_WAY_SIGN.at + m.nx * ONE_WAY_SIGN.out, m.y + m.uy * ONE_WAY_SIGN.at + m.ny * ONE_WAY_SIGN.out];
}

/** The pole as a thin solid (people and cars stop at it): walls [x0, y0, x1, y1, top]. */
function signCollider(world: WorldData): number[] {
  const at = oneWaySignAt(world);
  if (!at) return [];
  const r = 0.08, [x, y] = at, c = [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]], out: number[] = [];
  for (let k = 0; k < 4; k++) out.push(...c[k], ...c[(k + 1) % 4], ONE_WAY_SIGN.pole + 0.7);
  return out;
}

function buildMouth(world: WorldData, heightAt: (x: number, y: number) => number, g: THREE.Group): void {
  const m = gongxiangMouth(world);
  if (!m) return;
  // The panel, on the slabs a finger up: frame, pale field, diamond.
  const cx = m.x + m.ux * MOUTH.at, cy = m.y + m.uy * MOUTH.at, z = heightAt(cx, cy) + 0.012;
  const P = (a: number, c: number, dz = 0): V3 => [cx + m.ux * a + m.nx * c, cy + m.uy * a + m.ny * c, z + dz];
  const rect = (out: number[], a: number, c: number, dz: number) => quad(out, P(-a, -c, dz), P(-a, c, dz), P(a, c, dz), P(a, -c, dz));
  const frame: number[] = [], field: number[] = [], dia: number[] = [];
  rect(frame, MOUTH.along / 2, MOUTH.across / 2, 0);
  rect(field, MOUTH.along / 2 - MOUTH.frame, MOUTH.across / 2 - MOUTH.frame, 0.003);
  const [dc, da] = [MOUTH.diamond[0] / 2, MOUTH.diamond[1] / 2];
  quad(dia, P(-da, 0, 0.006), P(0, dc, 0.006), P(da, 0, 0.006), P(0, -dc, 0.006));
  const flat = (pos: number[], colour: string) => {
    const mm = mesh(pos, colour);
    const mat = mm.material as THREE.MeshLambertMaterial;
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -3;
    mm.name = 'gongxiang-mouth-panel';
    g.add(mm);
  };
  flat(frame, '#8e8579');
  flat(field, '#d2bfae');
  flat(dia, '#6d6a66');
  // The 单行线 sign: a grey pole, a blue board facing the traffic coming in, white arrow up and the words.
  const at = oneWaySignAt(world)!, z0 = heightAt(at[0], at[1]);
  const pole: number[] = [], back: number[] = [];
  const r = ONE_WAY_SIGN.r, [bw, bh] = ONE_WAY_SIGN.board;
  box(pole, at[0], at[1], m.nx, m.ny, m.ux, m.uy, -r, r, -r, r, z0, z0 + ONE_WAY_SIGN.pole + bh);
  box(back, at[0], at[1], m.nx, m.ny, m.ux, m.uy, -bw / 2, bw / 2, -0.06, -0.04, z0 + ONE_WAY_SIGN.pole, z0 + ONE_WAY_SIGN.pole + bh);
  g.add(mesh(pole, '#8d9196'));
  g.add(mesh(back, '#9aa0a6'));
  const cv = document.createElement('canvas');
  cv.width = 160;
  cv.height = 200;
  const c2 = cv.getContext('2d')!;
  c2.fillStyle = '#1f5fbf';
  c2.fillRect(0, 0, 160, 200);
  c2.strokeStyle = '#ffffff';
  c2.lineWidth = 6;
  c2.strokeRect(6, 6, 148, 188);
  c2.fillStyle = '#ffffff';
  c2.beginPath();
  c2.moveTo(80, 22); c2.lineTo(124, 78); c2.lineTo(96, 78); c2.lineTo(96, 140); c2.lineTo(64, 140); c2.lineTo(64, 78); c2.lineTo(36, 78);
  c2.closePath();
  c2.fill();
  c2.font = 'bold 34px "PingFang SC", "Hiragino Sans GB", sans-serif';
  c2.textAlign = 'center';
  c2.textBaseline = 'middle';
  c2.fillText('单行线', 80, 172);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  // Facing back down the road (−u), so a driver coming in from 干将路 reads it; left to right across −n … +n.
  const Q = (c: number, zz: number): number[] => { const x = at[0] + m.nx * c - m.ux * 0.065, y = at[1] + m.ny * c - m.uy * 0.065; return [x, zz, -y]; };
  const zb = z0 + ONE_WAY_SIGN.pole, zt = zb + bh, pts = [Q(-bw / 2, zb), Q(bw / 2, zb), Q(bw / 2, zt), Q(-bw / 2, zt)], uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const pos: number[] = [], uv: number[] = [];
  for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...pts[k]); uv.push(...uvs[k]); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  const face = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
  face.name = 'gongxiang-one-way-sign';
  g.add(face);
}

/** 宫巷's own pieces: 乐群社会堂's front, the north stretch's galleries. */
export function buildGongxiang(world: WorldData, heightAt: (x: number, y: number) => number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'gongxiang';
  buildChurch(world, heightAt, g);
  const n = buildGalleries(world, heightAt, g);
  const curls = buildCurls(world, g);
  buildMouth(world, heightAt, g);
  console.info(`[gongxiang] church front ${churchFront(world) ? 'yes' : 'no'}, galleries ${n}, curled corners ${curls}`);
  return g;
}
