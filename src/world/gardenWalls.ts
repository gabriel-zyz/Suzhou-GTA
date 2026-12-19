import * as THREE from 'three';
import { BuildingStyle, type WorldData } from './types';
import { MeshBuilder, v3, type Surface } from './meshBuilder';
import { yiyuanTrim, yiyuanWallRuns } from './yiyuan';
import { FACADE_LAYOUT, Facade } from './facadeAtlas';
import { NO_DIRT, WALL_TOP, wallTopCode } from './realWalls';
import { SCENIC, scenicGatesOf } from './scenicGates';
import { BoxGrid } from './boxGrid';

// The classical gardens' enclosing walls (园墙): whitewashed, under a coping of
// small grey tiles, pierced every few metres by lattice windows (漏窗) you can
// see through. Where a path crosses the wall there is an opening: a moon gate
// (月洞门) for a footpath, a plain opening with stone posts for anything wider,
// and at the entrance nearest the street a gatehouse (门楼) with the garden's
// name over black doors. Vehicles can't get through any of them (see
// WallCollider); people can.

/** Height of the wall's whitewashed face; the coping rises above it. */
export const GARDEN_WALL_HEIGHT = 3.0;
const THICK = 0.32;
const COPING_OUT = 0.2;
const COPING_RISE = 0.34;
/** Lattice windows: size, sill height, spacing along a wall, margin from its ends. */
const WIN = 1.1, WIN_SILL = 1.25, WIN_STEP = 6.5, WIN_MARGIN = 1.6;
/** Openings this narrow or less become moon gates. */
const MOON_MAX = 3.2;
/** Half the walkable width through a moon gate (the collider leaves this open). */
export const MOON_PASS = 0.75;

const WHITE = new THREE.Color('#ffffff');
const REVEAL = new THREE.Color('#d9d6cd');
const TILE = new THREE.Color('#ffffff');
const RIDGE = new THREE.Color('#2e3135');
const STONE = new THREE.Color('#9d998f');
const DOOR = new THREE.Color('#1d1a18');
const KAI = '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", "Songti SC", "SimSun", serif';

const UP = new THREE.Vector3(0, 1, 0);
const WALL_BAY = FACADE_LAYOUT[Facade.TradSide].bay;
const ROOF_BAY = FACADE_LAYOUT[Facade.Roof].bay;

/** A local frame on the map: origin, unit vector along (u), and its left normal (w); heights are v. */
interface Frame { ox: number; oy: number; ux: number; uy: number }
const P = (f: Frame, u: number, w: number, v: number) => v3(f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w, v);
const normal = (f: Frame, du: number, dw: number) => v3(f.ux * du - f.uy * dw, f.uy * du + f.ux * dw).normalize();
const wallPlaster = (u0: number, u1: number, v0: number, v1: number, seed: number): Surface => ({
  kind: Facade.WallPlain, seed, uv: [[u0 / WALL_BAY, v0], [u1 / WALL_BAY, v0], [u1 / WALL_BAY, v1], [u0 / WALL_BAY, v1]],
  // (?real=1, world/realWalls.ts: the piece's top under the tile coping, so the rain's runs and the mould hang from it.)
  ...(WALL_TOP && v1 > 1.2 ? { top: wallTopCode(v1, true) } : {}),
});

const CEMENT_BAY = FACADE_LAYOUT[Facade.WallCement].bay;
/** Bare cement render, a joint every 3 m (ISSUES B50). */
const plaster = wallPlaster;
const cementRender = (u0: number, u1: number, v0: number, v1: number, seed: number): Surface => ({
  kind: Facade.WallCement, seed, uv: [[u0 / CEMENT_BAY, v0], [u1 / CEMENT_BAY, v0], [u1 / CEMENT_BAY, v1], [u0 / CEMENT_BAY, v1]],
});

/** Rectangle of both wall faces between u0..u1 and v0..v1. */
function faces(b: MeshBuilder, f: Frame, u0: number, u1: number, v0: number, v1: number, seed: number, cement = false): void {
  for (const s of [1, -1]) {
    const w = (s * THICK) / 2;
    b.quad(P(f, u0, w, v0), P(f, u1, w, v0), P(f, u1, w, v1), P(f, u0, w, v1), WHITE, normal(f, 0, s), cement ? cementRender(u0, u1, v0, v1, seed) : plaster(u0, u1, v0, v1, seed));
  }
}

/** The tiled coping along u0..u1: two slopes, a dark ridge, and closed ends. */
function coping(b: MeshBuilder, f: Frame, u0: number, u1: number, top: number): void {
  const out = THICK / 2 + COPING_OUT, eave = top - 0.04, ridge = top + COPING_RISE;
  const slant = Math.hypot(out, COPING_RISE);
  const roof = (s: number): Surface => ({ kind: Facade.Roof, seed: 3, uv: [[u0 / ROOF_BAY, 0], [u1 / ROOF_BAY, 0], [u1 / ROOF_BAY, slant], [u0 / ROOF_BAY, slant]].map((p) => [p[0] * s, p[1]] as [number, number]) });
  for (const s of [1, -1]) {
    b.quad(P(f, u0, s * out, eave), P(f, u1, s * out, eave), P(f, u1, 0, ridge), P(f, u0, 0, ridge), TILE, normal(f, 0, s).add(UP), roof(1));
    // Underside of the overhang.
    b.quad(P(f, u0, s * out, eave), P(f, u1, s * out, eave), P(f, u1, (s * THICK) / 2, eave), P(f, u0, (s * THICK) / 2, eave), REVEAL, UP.clone().negate());
  }
  const rw = 0.09, rh = 0.12;
  for (const s of [1, -1]) b.quad(P(f, u0, s * rw, ridge - 0.02), P(f, u1, s * rw, ridge - 0.02), P(f, u1, s * rw, ridge + rh), P(f, u0, s * rw, ridge + rh), RIDGE, normal(f, 0, s));
  b.quad(P(f, u0, -rw, ridge + rh), P(f, u1, -rw, ridge + rh), P(f, u1, rw, ridge + rh), P(f, u0, rw, ridge + rh), RIDGE, UP);
  for (const [u, s] of [[u0, -1], [u1, 1]] as const) b.tri(P(f, u, out, eave), P(f, u, -out, eave), P(f, u, 0, ridge + rh), RIDGE, normal(f, s, 0));
}

/** Where the lattice windows go along a straight piece of wall of length `len`. */
function windowSpots(len: number): number[] {
  if (len < WIN + 2 * WIN_MARGIN) return [];
  const n = Math.max(1, Math.floor((len - 2 * WIN_MARGIN) / WIN_STEP) + 1);
  const span = (n - 1) * WIN_STEP;
  return Array.from({ length: n }, (_, i) => len / 2 - span / 2 + i * WIN_STEP);
}

/** Calls fn for each straight piece of each wall, as a frame and a length. */
function forEachPiece(world: WorldData, fn: (f: Frame, len: number, seed: number, first: boolean, last: boolean) => void): void {
  // (怡园's long wall is drawn by yiyuan.ts: clean whitewash, its own lattices and coping, B246.)
  const own = yiyuanWallRuns(world);
  (world.gardenWalls ?? []).forEach((w0, wi) => {
    if (own.has(wi)) return;
    // (A wall butting on it from the garden side stops at its garden face, B246 第二批.)
    const w = own.size ? yiyuanTrim(world, w0) : w0;
    const n = w.length / 2;
    for (let i = 0; i + 1 < n; i++) {
      const ax = w[i * 2], ay = w[i * 2 + 1], bx = w[i * 2 + 2], by = w[i * 2 + 3];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 0.05) continue;
      fn({ ox: ax, oy: ay, ux: (bx - ax) / len, uy: (by - ay) / len }, len, wi * 31 + i, i === 0, i === n - 2);
    }
  });
}

interface Gate { f: Frame; width: number; main: boolean; name: string; outward: number }

function gatesOf(world: WorldData): Gate[] {
  const g = world.gardenGates ?? [];
  const out: Gate[] = [];
  for (let i = 0; i + 5 < g.length; i += 6) {
    const [x, y, ang, width, main, n] = g.slice(i, i + 6);
    // Garden outlines run counter-clockwise, so outside is to the right of the wall's direction (w < 0).
    out.push({ f: { ox: x, oy: y, ux: Math.cos(ang), uy: Math.sin(ang) }, width, main: main === 1, name: world.names[n] ?? '', outward: -1 });
  }
  return out;
}

/** A slab in the wall plane with the outline (u, v) given, extruded across the wall's thickness. */
function slab(b: MeshBuilder, f: Frame, outline: [number, number][], seed: number): void {
  const pts = outline.map(([u, v]) => new THREE.Vector2(u, v));
  const tris = THREE.ShapeUtils.triangulateShape(pts, []);
  for (const s of [1, -1]) {
    const w = (s * THICK) / 2;
    for (const [i, j, k] of tris) {
      const uv = [outline[i], outline[j], outline[k]].map(([u, v]) => [u / WALL_BAY, v] as [number, number]);
      b.tri(P(f, outline[i][0], w, outline[i][1]), P(f, outline[j][0], w, outline[j][1]), P(f, outline[k][0], w, outline[k][1]), WHITE, normal(f, 0, s), { kind: Facade.TradSide, seed, uv });
    }
  }
  for (let i = 0; i < outline.length; i++) {
    const [u0, v0] = outline[i], [u1, v1] = outline[(i + 1) % outline.length];
    if (v0 <= 0.001 && v1 <= 0.001) continue;
    // Across the thickness; facing away from the outline's inside.
    const du = u1 - u0, dv = v1 - v0;
    const out = new THREE.Vector3(f.ux * dv, -du, -f.uy * dv);
    b.quad(P(f, u0, THICK / 2, v0), P(f, u1, THICK / 2, v1), P(f, u1, -THICK / 2, v1), P(f, u0, -THICK / 2, v0), REVEAL, out.lengthSq() > 0 ? out : undefined);
  }
}

function box(b: MeshBuilder, f: Frame, u0: number, u1: number, w0: number, w1: number, v0: number, v1: number, color: THREE.Color, surface?: (u0: number, u1: number, v0: number, v1: number) => Surface): void {
  const c = (u: number, w: number, v: number) => P(f, u, w, v);
  b.quad(c(u0, w1, v0), c(u1, w1, v0), c(u1, w1, v1), c(u0, w1, v1), color, normal(f, 0, 1), surface?.(u0, u1, v0, v1));
  b.quad(c(u0, w0, v0), c(u1, w0, v0), c(u1, w0, v1), c(u0, w0, v1), color, normal(f, 0, -1), surface?.(u0, u1, v0, v1));
  b.quad(c(u0, w0, v0), c(u0, w1, v0), c(u0, w1, v1), c(u0, w0, v1), color, normal(f, -1, 0), surface?.(w0, w1, v0, v1));
  b.quad(c(u1, w0, v0), c(u1, w1, v0), c(u1, w1, v1), c(u1, w0, v1), color, normal(f, 1, 0), surface?.(w0, w1, v0, v1));
  b.quad(c(u0, w0, v1), c(u1, w0, v1), c(u1, w1, v1), c(u0, w1, v1), color, UP);
}

/** Moon gate outline: the wall across the opening with a round doorway cut down to the ground. */
function moonOutline(width: number): { outline: [number, number][]; r: number; c: number } {
  const half = width / 2 + 0.05;
  const r = Math.min(1.25, width / 2 - 0.08);
  const c = r * 0.75;
  const a = Math.asin(c / r);
  const outline: [number, number][] = [[-half, 0], [-Math.sqrt(r * r - c * c), 0]];
  for (let k = 1; k < 24; k++) {
    const t = Math.PI + a - ((Math.PI + 2 * a) * k) / 24;
    outline.push([Math.cos(t) * r, c + Math.sin(t) * r]);
  }
  outline.push([Math.sqrt(r * r - c * c), 0], [half, 0], [half, GARDEN_WALL_HEIGHT], [-half, GARDEN_WALL_HEIGHT]);
  return { outline, r, c };
}

/** Whether a gate of this width and kind is a moon gate (WallCollider leaves only its middle open). */
export function isMoonGate(width: number, main: boolean): boolean {
  return !main && width <= MOON_MAX;
}

/**
 * The walls and gate structures, into the building chunks (they share the
 * facade atlas, so they cost no extra draw calls).
 */
// ── 苏州博物馆新馆 (ISSUES B202 盲判第一轮后改) ──
// The low walls round the museum's corner on 临顿路 are the museum's own: clean white render under a grey stone cap
// on a grey stone plinth (贝聿铭's granite copings), never the lanes' black-tiled coping. A wall piece is the
// museum's when its middle is within 5 m of a museum footprint and more than 8 m from any other building.
const MUSEUM_WALL_WHITE = new THREE.Color('#ecebe6');
const MUSEUM_WALL_STONE = new THREE.Color('#656c73');
const museumWallTests = new WeakMap<WorldData, { n: number; test: (ax: number, ay: number, bx: number, by: number) => boolean }>();
function museumWallTest(world: WorldData): (ax: number, ay: number, bx: number, by: number) => boolean {
  // (Made again if houses were added since: the metro's entrances add a few while loading, metro/sites.ts.)
  const made = museumWallTests.get(world);
  if (made && made.n === world.buildings.length) return made.test;
  // The houses' rings in two grids, the museum's and the rest (ISSUES F25): only those whose box comes within r of
  // the point are measured, by the sum every house in town used to be put through for every piece of wall (3.4 s of
  // the loading). (The boxes 3 m wide of the footprints: canglangWestEnd draws a few houses' corners back from the
  // water by up to 2 m, whichever of the two is made first; the rings themselves are the live ones.)
  const grids = [new BoxGrid(32), new BoxGrid(32)], rings: number[][][] = [[], []];
  for (const bd of world.buildings) {
    const k = bd.s === BuildingStyle.Museum ? 1 : 0;
    grids[k].addRing(bd.p, 3);
    rings[k].push(bd.p);
  }
  const near = (x: number, y: number, museum: boolean, r: number) => {
    const k = museum ? 1 : 0;
    for (const id of grids[k].near(x, y, r + 0.5)) {
      const q = rings[k][id];
      for (let i = 0; i < q.length; i += 2) {
        const x0 = q[i], y0 = q[i + 1], x1 = q[(i + 2) % q.length], y1 = q[(i + 3) % q.length];
        const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1;
        const tt = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / L2));
        if (Math.hypot(x - x0 - dx * tt, y - y0 - dy * tt) < r) return true;
      }
    }
    return false;
  };
  const test = (ax: number, ay: number, bx: number, by: number) => {
    const x = (ax + bx) / 2, y = (ay + by) / 2;
    return near(x, y, true, 5) && !near(x, y, false, 8);
  };
  museumWallTests.set(world, { n: world.buildings.length, test });
  return test;
}
/**
 * The museum's yard-wall pieces that only double another wall (盲判第二轮): a piece every point of which (ends and middle)
 * is within 2.2 m of a museum footprint's edge or of one of the museum's street walls. 临顿路's corner had two walls
 * 1.3–1.8 m apart, one behind the other (yardWalls 1754, 1755 behind streetWalls 172–175), and on 东北街 a 3 m stub of
 * wall 1–2 m in front of a hall's wall (667, its coping a little eave with no door under it). Not drawn, not solid,
 * no posters (collision.ts, streetMarks.ts). Indices into world.yardWalls / 4.
 * Also the yard walls straight across 东北街 from the main gate (用户 12-01: the tour landed against one, 668, a whitewashed
 * wall with a door 1.8 m behind the landing, and the camera stood behind it): the panorama there (东北街 2017-05,
 * at_303_1482 looking 190°) has an open paved square under willows, the houses 20 m back. Any yard wall whose middle is
 * within 15 m along the gate and up to 16 m out across the street from it.
 */
const museumHiddenCache = new WeakMap<WorldData, Set<number>>();
export function museumYardWallsHidden(world: WorldData): Set<number> {
  let out = museumHiddenCache.get(world);
  if (out) return out;
  out = new Set();
  const isMuseum = museumWallTest(world);
  const rings = world.buildings.filter((bd) => bd.s === BuildingStyle.Museum).map((bd) => bd.p);
  const sw = world.streetWalls ?? [], segs: number[][] = [];
  for (const q of rings) for (let k = 0; k < q.length; k += 2) segs.push([q[k], q[k + 1], q[(k + 2) % q.length], q[(k + 3) % q.length]]);
  for (let i = 0; i + 4 < sw.length; i += 5) if (isMuseum(sw[i], sw[i + 1], sw[i + 2], sw[i + 3])) segs.push(sw.slice(i, i + 4));
  const dist = (x: number, y: number) => Math.min(...segs.map(([x0, y0, x1, y1]) => {
    const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / L2));
    return Math.hypot(x - x0 - dx * t, y - y0 - dy * t);
  }));
  const yw = world.yardWalls ?? [];
  for (let i = 0; i + 3 < yw.length; i += 4) {
    const [ax, ay, bx, by] = yw.slice(i, i + 4);
    if (!isMuseum(ax, ay, bx, by)) continue;
    if ([0, 0.5, 1].every((t) => dist(ax + (bx - ax) * t, ay + (by - ay) * t) < 2.2)) out.add(i / 4);
  }
  const gate = scenicGatesOf(world).find((g) => g.kind === SCENIC.MUSEUM);
  if (gate) {
    const { ox, oy, ux, uy } = gate.f;
    for (let i = 0; i + 3 < yw.length; i += 4) {
      const mx = (yw[i] + yw[i + 2]) / 2 - ox, my = (yw[i + 1] + yw[i + 3]) / 2 - oy;
      const u = mx * ux + my * uy, w = -mx * uy + my * ux;
      if (Math.abs(u) < 15 && w < 0 && w > -16) out.add(i / 4);
    }
  }
  museumHiddenCache.set(world, out);
  return out;
}
/**
 * The museum's street-wall pieces, by run (pieces one after another in world.streetWalls, each starting within 1 m of the
 * last one's end). `hidden`: a run all of whose pieces are the museum's and whose two ends join no other wall, standing
 * free (齐门路 at 东北街, streetWalls 172–175: two screens 1–4 m off a hall's corner, joined to nothing; the panorama,
 * sb_strip_齐门路 2019-04 (243,1460), has the hall's own wall there and stone balls and a railing, no wall in front).
 * Not drawn, not solid, no posters (collision.ts, streetMarks.ts). `museum`: the pieces drawn as the museum's, only in
 * a run that is the museum's whole (176, the first 2 m of a neighbour's black-tiled compound wall 176–179 north of the
 * museum, drew as the museum's alone). Indices into world.streetWalls / 5. (ISSUES B202 齐门路孤立墙片.)
 */
const museumStreetCache = new WeakMap<WorldData, { hidden: Set<number>; museum: Set<number> }>();
export function museumStreetWalls(world: WorldData): { hidden: Set<number>; museum: Set<number> } {
  let out = museumStreetCache.get(world);
  if (out) return out;
  out = { hidden: new Set(), museum: new Set() };
  const sw = world.streetWalls ?? [], n = Math.floor(sw.length / 5);
  const isMuseum = museumWallTest(world), yardHidden = museumYardWallsHidden(world);
  const segd = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => {
    const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / L2));
    return Math.hypot(x - x0 - dx * t, y - y0 - dy * t);
  };
  // Every other wall a run's end could join: street walls outside the run, yard walls drawn, garden walls.
  const others = (from: number, to: number): number[][] => {
    const o: number[][] = [];
    for (let j = 0; j < n; j++) if (j < from || j > to) o.push(sw.slice(j * 5, j * 5 + 4));
    const yw = world.yardWalls ?? [];
    for (let i = 0; i + 3 < yw.length; i += 4) if (!yardHidden.has(i / 4)) o.push(yw.slice(i, i + 4));
    for (const w of world.gardenWalls ?? []) for (let i = 0; i + 3 < w.length; i += 2) o.push(w.slice(i, i + 4));
    return o;
  };
  for (let from = 0; from < n; ) {
    let to = from;
    while (to + 1 < n && Math.hypot(sw[(to + 1) * 5] - sw[to * 5 + 2], sw[(to + 1) * 5 + 1] - sw[to * 5 + 3]) < 1) to++;
    const run: number[] = [];
    for (let j = from; j <= to; j++) run.push(j);
    const mus = run.filter((j) => isMuseum(sw[j * 5], sw[j * 5 + 1], sw[j * 5 + 2], sw[j * 5 + 3]));
    if (mus.length && mus.length === run.length) {
      const ends = [[sw[from * 5], sw[from * 5 + 1]], [sw[to * 5 + 2], sw[to * 5 + 3]]];
      const o = others(from, to);
      const joined = ends.some(([x, y]) => o.some(([x0, y0, x1, y1]) => segd(x, y, x0, y0, x1, y1) < 1));
      for (const j of run) (joined ? out.museum : out.hidden).add(j);
    }
    from = to + 1;
  }
  museumStreetCache.set(world, out);
  return out;
}
/**
 * A museum wall piece, drawn as the museum's street walls by the gate are (scenicGates.ts museumWall): white faces and
 * ends, a grey stone plinth and flat cap a little proud, under the cap a row of small white panels between short grey
 * posts over a grey band, a grey pilaster every five or six metres. (盲判第三轮: the plain piece on 临顿路's corner read
 * as a flat grey board beside the walls with the panel row.)
 */
function museumWallPiece(b: MeshBuilder, f: Frame, len: number, H: number): void {
  const t = THICK / 2, S = MUSEUM_WALL_STONE;
  box(b, f, 0, len, -t, t, 0.45, H - 0.32, MUSEUM_WALL_WHITE);
  box(b, f, -0.02, len + 0.02, -t - 0.06, t + 0.06, -0.05, 0.45, S);
  box(b, f, -0.06, len + 0.06, -t - 0.06, t + 0.06, H - 0.32, H + 0.06, S);
  box(b, f, 0, len, -t - 0.04, t + 0.04, H - 0.98, H - 0.84, S);
  const n = Math.max(1, Math.round(len / 1.3));
  for (let i = 1; i < n; i++) {
    const u = (len * i) / n;
    box(b, f, u - 0.07, u + 0.07, -t - 0.04, t + 0.04, H - 0.84, H - 0.32, S);
  }
  const m = Math.max(1, Math.round(len / 5.8));
  for (let i = 0; i <= m; i++) {
    const u = Math.min(len - 0.18, Math.max(0.18, (len * i) / m));
    box(b, f, u - 0.18, u + 0.18, -t - 0.05, t + 0.05, 0.45, H - 0.32, S);
  }
}

/** Height of a courtyard wall's face. */
export const YARD_WALL_HEIGHT = 2.5;
/** Courtyard walls this long or more have a black door in them. */
const YARD_DOOR_RUN = 6;

/**
 * Courtyard walls (院墙) along the lanes: the same whitewash and grey-tiled
 * coping as the garden walls, lower and plain, the longer ones with a black
 * wooden door (and a step) into the yard. Some are a compound's bare cement
 * render (world.yardCement, ISSUES B50).
 */
export function addYardWalls(world: WorldData, chunkAt: (x: number, y: number) => MeshBuilder): void {
  const yw = world.yardWalls ?? [];
  const cement = new Set(world.yardCement ?? []);
  const H = YARD_WALL_HEIGHT, t = THICK / 2;
  const lane = world.yardLaneFrom ?? yw.length / 4;
  const isMuseum = museumWallTest(world), hidden = museumYardWallsHidden(world);
  for (let i = 0; i + 3 < yw.length; i += 4) {
    const [ax, ay, bx, by] = yw.slice(i, i + 4);
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.5) continue;
    const f: Frame = { ox: ax, oy: ay, ux: (bx - ax) / len, uy: (by - ay) / len };
    const b = chunkAt(ax, ay);
    if (hidden.has(i / 4)) continue;
    if (isMuseum(ax, ay, bx, by)) { museumWallPiece(b, f, len, H); continue; }
    const seed = 11 + (i % 7);
    const bare = cement.has(i / 4);
    faces(b, f, 0, len, -0.05, H, seed, bare);
    for (const [u, s] of [[0, -1], [len, 1]] as const) b.quad(P(f, u, -t, -0.05), P(f, u, t, -0.05), P(f, u, t, H), P(f, u, -t, H), WHITE, normal(f, s, 0), (bare ? cementRender : plaster)(0, THICK, -0.05, H, seed));
    coping(b, f, -0.12, len + 0.12, H);
    // (The lane walls, 丁1c: their doors are in world.yardGates, drawn below; their pieces are all under YARD_DOOR_RUN.)
    if (len >= YARD_DOOR_RUN && i / 4 < lane) {
      // A door a little off centre, on both faces, in a grey stone frame.
      const c = len * (0.35 + ((i * 7919) % 30) / 100), dw = 0.55;
      for (const s of [1, -1]) {
        const w = s * (t + 0.012);
        b.quad(P(f, c - dw - 0.12, w, 0), P(f, c + dw + 0.12, w, 0), P(f, c + dw + 0.12, w, 2.25), P(f, c - dw - 0.12, w, 2.25), STONE, normal(f, 0, s));
        const w2 = s * (t + 0.02);
        b.quad(P(f, c - dw, w2, 0), P(f, c + dw, w2, 0), P(f, c + dw, w2, 2.1), P(f, c - dw, w2, 2.1), DOOR, normal(f, 0, s));
      }
    }
  }
  // The lane walls' yard doors (丁1c, ISSUES B170): the same black door in a grey stone frame, on both faces; kind 1 under
  // a small gate roof (门楼) on two whitewashed piers, the garden gates' roof made small.
  const yg = world.yardGates ?? [];
  for (let i = 0; i + 3 < yg.length; i += 4) {
    const [gx, gy, ang, kind] = yg.slice(i, i + 4);
    // (Onto the wall piece it stands in: the pieces' ends are rounded to 0.1 m, so the wall's line can be a few cm off
    // the door's, which buried one face's door in the plaster. A little prouder than the old doors: a piece's kink.)
    let f: Frame = { ox: gx, oy: gy, ux: Math.cos(ang), uy: Math.sin(ang) }, best = 0.5;
    for (let k = lane * 4; k + 3 < yw.length; k += 4) {
      const ax = yw[k], ay = yw[k + 1], bx = yw[k + 2], by = yw[k + 3], L = Math.hypot(bx - ax, by - ay);
      if (L < 0.5 || Math.abs(gx - ax) > L + 1 || Math.abs(gy - ay) > L + 1) continue;
      const ux = (bx - ax) / L, uy = (by - ay) / L, u = (gx - ax) * ux + (gy - ay) * uy, d = Math.abs((gx - ax) * uy - (gy - ay) * ux);
      if (u < -0.05 || u > L + 0.05 || d >= best) continue;
      best = d;
      f = { ox: ax + ux * u, oy: ay + uy * u, ux, uy };
    }
    const x = f.ox, y = f.oy, b = chunkAt(x, y), dw = 0.55;
    for (const s of [1, -1]) {
      const w = s * (t + 0.03);
      b.quad(P(f, -dw - 0.12, w, 0), P(f, dw + 0.12, w, 0), P(f, dw + 0.12, w, 2.25), P(f, -dw - 0.12, w, 2.25), STONE, normal(f, 0, s));
      const w2 = s * (t + 0.04);
      b.quad(P(f, -dw, w2, 0), P(f, dw, w2, 0), P(f, dw, w2, 2.1), P(f, -dw, w2, 2.1), DOOR, normal(f, 0, s));
    }
    if (kind === 1) {
      const surf = (a0: number, a1: number, v0: number, v1: number) => plaster(a0, a1, v0, v1, 7);
      for (const s of [-1, 1]) box(b, f, s > 0 ? dw + 0.12 : -dw - 0.42, s > 0 ? dw + 0.42 : -dw - 0.12, -t - 0.1, t + 0.1, -0.05, H + 0.2, WHITE, surf);
      gateRoof(b, f, dw + 0.6, t + 0.45, H + 0.2);
    }
  }
}

/** Height of a temple wall (and a compound's white wall) along a street. */
export const STREET_WALL_HEIGHT = 3.8;
/** Street wall colours, by WorldData.streetWalls' color: 文庙's ochre red, a temple's yellow, a compound's whitewash (ISSUES B37), grey stone facing. */
// (B3 third re-sweep) 3: grey stone facing, a compound's wall on 廖家巷 and 大营弄 (全景 2017-05 #3, 2022-09 #4).
const TEMPLE_WALL = [new THREE.Color('#c27a5a'), new THREE.Color('#e3b54e'), WHITE, new THREE.Color('#a5a49f')];
const PLINTH = new THREE.Color('#6d6a64');

/**
 * Temple walls along the street fronts (文庙's ochre red, 报恩寺's yellow):
 * taller than a yard wall, on a grey stone plinth, under the same grey-tiled coping.
 */
export function addStreetWalls(world: WorldData, chunkAt: (x: number, y: number) => MeshBuilder): void {
  const sw = world.streetWalls ?? [];
  const H = STREET_WALL_HEIGHT, t = THICK / 2, base = 0.55;
  const museum = museumStreetWalls(world);
  for (let i = 0; i + 4 < sw.length; i += 5) {
    const [ax, ay, bx, by, color] = sw.slice(i, i + 5);
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.3) continue;
    const f: Frame = { ox: ax, oy: ay, ux: (bx - ax) / len, uy: (by - ay) / len };
    const b = chunkAt(ax, ay);
    if (museum.hidden.has(i / 5)) continue;
    if (museum.museum.has(i / 5)) { museumWallPiece(b, f, len, H); continue; }
    const tint = TEMPLE_WALL[color] ?? TEMPLE_WALL[0];
    const seed = 5 + (i % 7);
    // (文庙's red and the temples' yellow are their landmarks' own walls: clear of ?real=1's scanned dirt, realWalls.ts.)
    const own = color === 0 || color === 1;
    const plaster = (u0: number, u1: number, v0: number, v1: number, sd: number): Surface => {
      const p = wallPlaster(u0, u1, v0, v1, sd);
      return own && p.top ? { ...p, top: p.top + NO_DIRT } : p;
    };
    for (const s of [1, -1]) {
      const w = s * (t + 0.01);
      b.quad(P(f, 0, w, base), P(f, len, w, base), P(f, len, w, H), P(f, 0, w, H), tint, normal(f, 0, s), plaster(0, len, base, H, seed));
      b.quad(P(f, 0, w + s * 0.04, -0.05), P(f, len, w + s * 0.04, -0.05), P(f, len, w + s * 0.04, base), P(f, 0, w + s * 0.04, base), PLINTH, normal(f, 0, s));
    }
    // Ends (hidden where the next piece carries on).
    for (const [u, s] of [[0, -1], [len, 1]] as const) b.quad(P(f, u, -t, -0.05), P(f, u, t, -0.05), P(f, u, t, H), P(f, u, -t, H), tint, normal(f, s, 0), plaster(0, THICK, -0.05, H, seed));
    coping(b, f, -0.02, len + 0.02, H);
  }
}

/** A compound gate: the main piers' height and width, the side doors' width and their outer posts' width. */
export const COMPOUND_GATE = { pier: 3.3, pierW: 0.9, door: 1.4, post: 0.5 };
const IRON = new THREE.Color('#25272a');

function compoundGatesOf(world: WorldData): { f: Frame; width: number; name: string }[] {
  const g = world.compoundGates ?? [];
  const out: { f: Frame; width: number; name: string }[] = [];
  for (let i = 0; i + 4 < g.length; i += 5) {
    const [x, y, ang, width, n] = g.slice(i, i + 5);
    out.push({ f: { ox: x, oy: y, ux: Math.cos(ang), uy: Math.sin(ang) }, width, name: world.names[n] ?? '' });
  }
  return out;
}

/** A low hipped cap of tiles on a pier (centred on u, half size `half`), its corners turned up. */
function capRoof(b: MeshBuilder, f: Frame, u: number, half: number, eave: number): void {
  const hd = half + 0.22, rise = 0.42, top = eave + rise;
  for (const s of [1, -1]) {
    b.tri(P(f, u - hd, s * hd, eave), P(f, u + hd, s * hd, eave), P(f, u, 0, top), TILE, normal(f, 0, s).add(UP), { kind: Facade.Roof, seed: 5, uv: [[0, 0], [(2 * hd) / ROOF_BAY, 0], [hd / ROOF_BAY, 0.6]] });
    b.tri(P(f, u + s * hd, s * hd, eave), P(f, u + s * hd, -s * hd, eave), P(f, u, 0, top), TILE, normal(f, s, 0).add(UP), { kind: Facade.Roof, seed: 5, uv: [[0, 0], [(2 * hd) / ROOF_BAY, 0], [hd / ROOF_BAY, 0.6]] });
    for (const t of [1, -1]) b.tri(P(f, u + s * hd, t * hd, eave), P(f, u + s * (hd + 0.2), t * (hd + 0.2), eave + 0.22), P(f, u + s * (hd - 0.25), t * hd, eave + 0.03), RIDGE, UP);
  }
  box(b, f, u - 0.06, u + 0.06, -0.06, 0.06, top - 0.05, top + 0.14, RIDGE);
}

/**
 * Gates of the walled compounds on the street fronts (苏州中学): two
 * whitewashed piers under little tiled caps either side of the drive, a
 * door for people beside each with an outer post, and a sliding iron gate
 * half drawn across. The walls are garden walls; the plaque is added by
 * buildGardenDetails.
 */
export function addCompoundGates(world: WorldData, chunkAt: (x: number, y: number) => MeshBuilder): void {
  const { pier, pierW, door, post } = COMPOUND_GATE;
  for (const g of compoundGatesOf(world)) {
    const b = chunkAt(g.f.ox, g.f.oy), f = g.f, half = g.width / 2;
    const surf = (a0: number, a1: number, v0: number, v1: number) => plaster(a0, a1, v0, v1, 11);
    for (const s of [-1, 1]) {
      const p0 = s * half, p1 = s * (half + pierW);
      box(b, f, Math.min(p0, p1), Math.max(p0, p1), -pierW / 2, pierW / 2, -0.05, pier, WHITE, surf);
      box(b, f, Math.min(p0, p1) - 0.06, Math.max(p0, p1) + 0.06, -pierW / 2 - 0.06, pierW / 2 + 0.06, -0.05, 0.35, STONE);
      capRoof(b, f, s * (half + pierW / 2), pierW / 2, pier);
      const q0 = s * (half + pierW + door), q1 = s * (half + pierW + door + post);
      box(b, f, Math.min(q0, q1), Math.max(q0, q1), -post / 2, post / 2, -0.05, pier - 0.5, WHITE, surf);
      capRoof(b, f, s * (half + pierW + door + post / 2), post / 2, pier - 0.5);
      // A plain lintel over each side door.
      const d0 = s * (half + pierW), d1 = s * (half + pierW + door);
      box(b, f, Math.min(d0, d1), Math.max(d0, d1), -0.2, 0.2, pier - 0.95, pier - 0.65, WHITE, surf);
    }
    // The sliding gate, drawn half across from one side: rails and close-set bars.
    const g0 = -half, g1 = -half + g.width * 0.48;
    for (const v of [0.12, 1.45]) box(b, f, g0, g1, -0.04, 0.04, v, v + 0.07, IRON);
    for (let u = g0 + 0.08; u < g1; u += 0.16) box(b, f, u - 0.015, u + 0.015, -0.025, 0.025, 0.12, 1.62, IRON);
    // A small guard post (门卫) window is left to the imagination; a stone sill across the drive.
    box(b, f, -half, half, -0.3, 0.3, -0.05, 0.05, STONE);
  }
}

export function addGardenWalls(world: WorldData, chunkAt: (x: number, y: number) => MeshBuilder): void {
  const H = GARDEN_WALL_HEIGHT;
  forEachPiece(world, (f, len, seed, first, last) => {
    const b = chunkAt(f.ox, f.oy);
    // Faces round the window openings, and the openings' reveals.
    let u = 0;
    for (const c of windowSpots(len)) {
      const u0 = c - WIN / 2, u1 = c + WIN / 2;
      faces(b, f, u, u0, -0.05, H, seed);
      faces(b, f, u0, u1, -0.05, WIN_SILL, seed);
      faces(b, f, u0, u1, WIN_SILL + WIN, H, seed);
      const v0 = WIN_SILL, v1 = WIN_SILL + WIN, t = THICK / 2;
      b.quad(P(f, u0, t, v0), P(f, u1, t, v0), P(f, u1, -t, v0), P(f, u0, -t, v0), REVEAL, UP);
      b.quad(P(f, u0, t, v1), P(f, u1, t, v1), P(f, u1, -t, v1), P(f, u0, -t, v1), REVEAL, UP.clone().negate());
      b.quad(P(f, u0, t, v0), P(f, u0, -t, v0), P(f, u0, -t, v1), P(f, u0, t, v1), REVEAL, normal(f, 1, 0));
      b.quad(P(f, u1, t, v0), P(f, u1, -t, v0), P(f, u1, -t, v1), P(f, u1, t, v1), REVEAL, normal(f, -1, 0));
      u = u1;
    }
    faces(b, f, u, len, -0.05, H, seed);
    // Corners: a square post fills the wedge where two pieces meet; ends get a cap.
    const t = THICK / 2;
    if (!first) box(b, f, -t, t, -t, t, -0.05, H, WHITE, (a0, a1, v0, v1) => plaster(a0, a1, v0, v1, seed));
    if (first) b.quad(P(f, 0, -t, -0.05), P(f, 0, t, -0.05), P(f, 0, t, H), P(f, 0, -t, H), WHITE, normal(f, -1, 0), plaster(0, THICK, -0.05, H, seed));
    if (last) b.quad(P(f, len, -t, -0.05), P(f, len, t, -0.05), P(f, len, t, H), P(f, len, -t, H), WHITE, normal(f, 1, 0), plaster(0, THICK, -0.05, H, seed));
    coping(b, f, first ? -0.15 : -t - 0.05, last ? len + 0.15 : len + t + 0.05, H);
  });

  for (const g of gatesOf(world)) {
    const b = chunkAt(g.f.ox, g.f.oy);
    const f = g.f, half = g.width / 2;
    const surf = (a0: number, a1: number, v0: number, v1: number) => plaster(a0, a1, v0, v1, 7);
    if (g.main) {
      // 门楼: two piers, a lintel, a small upswept roof; the doors stand open.
      const pw = 0.9;
      for (const s of [-1, 1]) {
        const a = s * half, z = s * (half + pw);
        box(b, f, Math.min(a, z), Math.max(a, z), -0.45, 0.45, -0.05, H + 0.55, WHITE, surf);
        // Stone drums (抱鼓石) outside, by the opening.
        box(b, f, s * half - (s > 0 ? 0 : 0.35) , s * half + (s > 0 ? 0.35 : 0), g.outward * 0.45, g.outward * 1.15, 0, 0.75, STONE);
        // Open leaf doors against the reveals.
        const du = Math.min(1.2, half - 0.1);
        box(b, f, s > 0 ? half - 0.12 : -half, s > 0 ? half : -half + 0.12, -0.45 - du, -0.45, 0, 2.6, DOOR);
      }
      box(b, f, -half - pw, half + pw, -0.4, 0.4, H - 0.2, H + 0.55, WHITE, surf);
      box(b, f, -half, half, -0.45, 0.45, -0.05, 0.12, STONE);
      gateRoof(b, f, half + pw + 0.5, 1.25, H + 0.55);
    } else if (isMoonGate(g.width, g.main)) {
      const { outline } = moonOutline(g.width);
      slab(b, f, outline, 9);
      coping(b, f, -half - 0.1, half + 0.1, H);
    } else {
      // A wide opening: plain piers, and stone posts across it to keep vehicles out.
      for (const s of [-1, 1]) box(b, f, s > 0 ? half : -half - 0.5, s > 0 ? half + 0.5 : -half, -0.3, 0.3, -0.05, H + 0.2, WHITE, surf);
      const n = Math.max(2, Math.round(g.width / 1.3));
      for (let k = 0; k < n; k++) {
        const u = -half + ((k + 0.5) * g.width) / n;
        box(b, f, u - 0.14, u + 0.14, g.outward * 0.6 - 0.14, g.outward * 0.6 + 0.14, 0, 0.6, STONE);
      }
    }
  }
}

/** Small hip-and-gable gate roof (half length hl, half depth hd) with its corners swept up. */
function gateRoof(b: MeshBuilder, f: Frame, hl: number, hd: number, eave: number): void {
  const rise = 0.9, ridgeY = eave + rise;
  const r = hl - hd * 0.6;
  const slant = Math.hypot(hd, rise);
  const roof = (len: number): Surface => ({ kind: Facade.Roof, seed: 5, uv: [[-len / ROOF_BAY, 0], [len / ROOF_BAY, 0], [len / ROOF_BAY, slant], [-len / ROOF_BAY, slant]] });
  for (const s of [1, -1]) {
    b.quad(P(f, -hl, s * hd, eave), P(f, hl, s * hd, eave), P(f, r, 0, ridgeY), P(f, -r, 0, ridgeY), TILE, normal(f, 0, s).add(UP), roof(hl));
    b.tri(P(f, s * hl, -hd, eave), P(f, s * hl, hd, eave), P(f, s * r, 0, ridgeY), TILE, normal(f, s, 0).add(UP), { kind: Facade.Roof, seed: 5, uv: [[-hd / ROOF_BAY, 0], [hd / ROOF_BAY, 0], [0, slant]] });
    // Swept-up corners (飞檐).
    for (const t of [1, -1]) b.tri(P(f, s * hl, t * hd, eave), P(f, s * (hl + 0.45), t * (hd + 0.35), eave + 0.45), P(f, s * (hl - 0.5), t * hd, eave + 0.05), RIDGE, UP);
  }
  box(b, f, -r - 0.1, r + 0.1, -0.1, 0.1, ridgeY - 0.05, ridgeY + 0.16, RIDGE);
  for (const s of [1, -1]) b.tri(P(f, s * r, 0, ridgeY), P(f, s * (r + 0.4), 0, ridgeY + 0.6), P(f, s * (r - 0.3), 0, ridgeY + 0.16), RIDGE, normal(f, 0, 1));
}

/** One lattice pattern per quadrant of a 512² canvas, grey on transparent. */
function latticeTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;
  // (B3 third re-sweep: the lattices are grey brick and tile, light against the whitewash in the panoramas, 韩衙庄
  // 2014-05 #3–4; the darker grey read as black iron in the game.)
  g.strokeStyle = '#a9a69e';
  g.lineCap = 'round';
  const cell = (x: number, y: number, draw: () => void) => {
    g.save();
    g.beginPath();
    g.rect(x, y, 256, 256);
    g.clip();
    g.translate(x, y);
    draw();
    g.restore();
    g.lineWidth = 14;
    g.strokeRect(x + 7, y + 7, 242, 242);
  };
  // 菱花: diamond lattice.
  cell(0, 0, () => {
    g.lineWidth = 9;
    for (let k = -256; k <= 512; k += 44) {
      g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 256, 256); g.stroke();
      g.beginPath(); g.moveTo(k + 256, 0); g.lineTo(k, 256); g.stroke();
    }
  });
  // 冰裂纹: cracked ice.
  cell(256, 0, () => {
    g.lineWidth = 8;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pts: [number, number][] = [];
    for (let i = 0; i < 22; i++) pts.push([rnd() * 256, rnd() * 256]);
    for (const [x, y] of pts) {
      const near = pts.map((p) => [Math.hypot(p[0] - x, p[1] - y), p] as const).sort((a, b) => a[0] - b[0]).slice(1, 4);
      for (const [, p] of near) { g.beginPath(); g.moveTo(x, y); g.lineTo(p[0], p[1]); g.stroke(); }
    }
  });
  // 套方: nested squares turned on their corners.
  cell(0, 256, () => {
    g.lineWidth = 9;
    for (let r = 30; r < 190; r += 38) {
      g.beginPath(); g.moveTo(128, 128 - r); g.lineTo(128 + r, 128); g.lineTo(128, 128 + r); g.lineTo(128 - r, 128); g.closePath(); g.stroke();
    }
    g.beginPath(); g.moveTo(0, 128); g.lineTo(256, 128); g.moveTo(128, 0); g.lineTo(128, 256); g.stroke();
  });
  // 海棠: interlocking circles.
  cell(256, 256, () => {
    g.lineWidth = 8;
    for (let y = 0; y <= 256; y += 64) for (let x = 0; x <= 256; x += 64) { g.beginPath(); g.arc(x, y, 45, 0, Math.PI * 2); g.stroke(); }
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

/** The see-through lattices in the windows and the gatehouse name boards. */
export function buildGardenDetails(world: WorldData, anisotropy: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'gardenWalls';
  const pos: number[] = [], uv: number[] = [], nor: number[] = [];
  const quad = (pts: THREE.Vector3[], n: THREE.Vector3, rect: [number, number, number, number]) => {
    const [u0, v0, u1, v1] = rect;
    const uvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      pos.push(pts[k].x, pts[k].y, pts[k].z);
      nor.push(n.x, n.y, n.z);
      uv.push(uvs[k][0], uvs[k][1]);
    }
  };
  forEachPiece(world, (f, len, seed) => {
    windowSpots(len).forEach((c, k) => {
      const q = ((seed + k) * 2654435761) >>> 0;
      const cell = q % 4, rect: [number, number, number, number] = [(cell % 2) * 0.5, 0.5 - Math.floor(cell / 2) * 0.5, (cell % 2) * 0.5 + 0.5, 1 - Math.floor(cell / 2) * 0.5];
      const u0 = c - WIN / 2, u1 = c + WIN / 2, v0 = WIN_SILL, v1 = WIN_SILL + WIN;
      quad([P(f, u0, 0, v0), P(f, u1, 0, v0), P(f, u1, 0, v1), P(f, u0, 0, v1)], normal(f, 0, 1), rect);
    });
  });
  const lattice = new THREE.BufferGeometry();
  lattice.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  lattice.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  lattice.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  lattice.computeBoundingSphere();
  const latticeMesh = new THREE.Mesh(lattice, new THREE.MeshLambertMaterial({ map: latticeTexture(anisotropy), alphaTest: 0.5, side: THREE.DoubleSide }));
  latticeMesh.castShadow = true;
  group.add(latticeMesh);

  // Name boards over the main gates, on both faces.
  const mains = gatesOf(world).filter((g) => g.main && g.name);
  if (mains.length) {
    const CW = 512, RH = 128;
    const c = document.createElement('canvas');
    c.width = CW;
    c.height = THREE.MathUtils.ceilPowerOfTwo(RH * mains.length);
    const g = c.getContext('2d')!;
    mains.forEach((m, i) => {
      const y = i * RH;
      g.fillStyle = '#1f1915';
      g.fillRect(0, y, CW, RH);
      g.strokeStyle = '#9c7a3a';
      g.lineWidth = 8;
      g.strokeRect(6, y + 6, CW - 12, RH - 12);
      const grad = g.createLinearGradient(0, y, 0, y + RH);
      grad.addColorStop(0, '#f1d58a');
      grad.addColorStop(1, '#b0832d');
      g.fillStyle = grad;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      let size = 80;
      g.font = `700 ${size}px ${KAI}`;
      while (size > 36 && g.measureText(m.name).width > CW - 60) g.font = `700 ${(size -= 4)}px ${KAI}`;
      g.fillText(m.name, CW / 2, y + RH / 2 + 4);
    });
    pos.length = uv.length = nor.length = 0;
    mains.forEach((m, i) => {
      const f = m.f, half = Math.min(1.5, m.width / 2 + 0.6), v0 = GARDEN_WALL_HEIGHT - 0.12, v1 = v0 + 0.62;
      const rect: [number, number, number, number] = [0, 1 - ((i + 1) * RH) / c.height, 1, 1 - (i * RH) / c.height];
      for (const s of [1, -1]) {
        const w = s * 0.42;
        // Left to right as seen from that side.
        const [a, bb] = s > 0 ? [half, -half] : [-half, half];
        quad([P(f, a, w, v0), P(f, bb, w, v0), P(f, bb, w, v1), P(f, a, w, v1)], normal(f, 0, s), rect);
      }
    });
    const boards = new THREE.BufferGeometry();
    boards.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    boards.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    boards.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    boards.computeBoundingSphere();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = anisotropy;
    group.add(new THREE.Mesh(boards, new THREE.MeshLambertMaterial({ map: t })));
  }
  // The compounds' name plaques: white boards on the piers, the name written down them.
  const plaques = compoundGatesOf(world).filter((g) => g.name);
  if (plaques.length) {
    const CW = 128, CH = 512;
    const c = document.createElement('canvas');
    c.width = THREE.MathUtils.ceilPowerOfTwo(CW * plaques.length);
    c.height = CH;
    const g = c.getContext('2d')!;
    plaques.forEach((p, i) => {
      const x = i * CW;
      g.fillStyle = '#f6f4ee';
      g.fillRect(x, 0, CW, CH);
      g.strokeStyle = '#cfc9bb';
      g.lineWidth = 6;
      g.strokeRect(x + 5, 5, CW - 10, CH - 10);
      const chars = [...p.name];
      const step = (CH - 40) / chars.length, size = Math.min(CW * 0.72, step * 0.9);
      g.fillStyle = '#16130f';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `700 ${size}px ${KAI}`;
      chars.forEach((ch, k) => g.fillText(ch, x + CW / 2, 20 + step * (k + 0.5)));
    });
    pos.length = uv.length = nor.length = 0;
    const { pier, pierW } = COMPOUND_GATE;
    plaques.forEach((p, i) => {
      // On the street face of the pier to the left as one faces the gate from the street.
      const f = p.f, u = p.width / 2 + pierW / 2, w = pierW / 2 + 0.02, v0 = 0.65, v1 = pier - 0.35;
      const rect: [number, number, number, number] = [(i * CW) / c.width, 0, ((i + 1) * CW) / c.width, 1];
      quad([P(f, u + 0.27, w, v0), P(f, u - 0.27, w, v0), P(f, u - 0.27, w, v1), P(f, u + 0.27, w, v1)], normal(f, 0, 1), rect);
    });
    const boards = new THREE.BufferGeometry();
    boards.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    boards.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    boards.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    boards.computeBoundingSphere();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = anisotropy;
    group.add(new THREE.Mesh(boards, new THREE.MeshLambertMaterial({ map: t })));
  }
  return group;
}
