import * as THREE from 'three';
import type { WorldData } from './types';
import { MeshBuilder, v3, type Surface } from './meshBuilder';
import { FACADE_LAYOUT, Facade } from './facadeAtlas';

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
const plaster = (u0: number, u1: number, v0: number, v1: number, seed: number): Surface => ({
  kind: Facade.TradSide, seed, uv: [[u0 / WALL_BAY, v0], [u1 / WALL_BAY, v0], [u1 / WALL_BAY, v1], [u0 / WALL_BAY, v1]],
});

/** Rectangle of both wall faces between u0..u1 and v0..v1. */
function faces(b: MeshBuilder, f: Frame, u0: number, u1: number, v0: number, v1: number, seed: number): void {
  for (const s of [1, -1]) {
    const w = (s * THICK) / 2;
    b.quad(P(f, u0, w, v0), P(f, u1, w, v0), P(f, u1, w, v1), P(f, u0, w, v1), WHITE, normal(f, 0, s), plaster(u0, u1, v0, v1, seed));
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
  (world.gardenWalls ?? []).forEach((w, wi) => {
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
/** Height of a courtyard wall's face. */
export const YARD_WALL_HEIGHT = 2.5;
/** Courtyard walls this long or more have a black door in them. */
const YARD_DOOR_RUN = 6;

/**
 * Courtyard walls (院墙) along the lanes: the same whitewash and grey-tiled
 * coping as the garden walls, lower and plain, the longer ones with a black
 * wooden door (and a step) into the yard.
 */
export function addYardWalls(world: WorldData, chunkAt: (x: number, y: number) => MeshBuilder): void {
  const yw = world.yardWalls ?? [];
  const H = YARD_WALL_HEIGHT, t = THICK / 2;
  for (let i = 0; i + 3 < yw.length; i += 4) {
    const [ax, ay, bx, by] = yw.slice(i, i + 4);
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.5) continue;
    const f: Frame = { ox: ax, oy: ay, ux: (bx - ax) / len, uy: (by - ay) / len };
    const b = chunkAt(ax, ay);
    const seed = 11 + (i % 7);
    faces(b, f, 0, len, -0.05, H, seed);
    for (const [u, s] of [[0, -1], [len, 1]] as const) b.quad(P(f, u, -t, -0.05), P(f, u, t, -0.05), P(f, u, t, H), P(f, u, -t, H), WHITE, normal(f, s, 0), plaster(0, THICK, -0.05, H, seed));
    coping(b, f, -0.12, len + 0.12, H);
    if (len >= YARD_DOOR_RUN) {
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
  g.strokeStyle = '#6b6e70';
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
  const latticeMesh = new THREE.Mesh(lattice, new THREE.MeshStandardMaterial({ map: latticeTexture(anisotropy), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }));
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
    group.add(new THREE.Mesh(boards, new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 })));
  }
  return group;
}
