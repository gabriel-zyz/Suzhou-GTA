import * as THREE from 'three';
import { Tile } from './interiorAtlas';
import { WALL_T, stairPassage, type Shop } from './shops';
import type { ShopKind } from './shopKinds';
import { BuildingStyle } from './types';
import { CHARACTERS, isMinor } from '../people/characters';
import type { Look } from '../people/figures';

// Shop interiors: the room shell (floor, walls, ceiling, the reveals of the
// opening) and the fittings, staff and customers of each kind of shop.
// Everything is boxes and a few cylinders in the shop's local frame (x along
// the wall, left to right seen from the street; y up; z in from the facade
// line), textured from the interior atlas.

// ---------- geometry kit ----------

const colorCache = new Map<number, THREE.Color>();
function col(hex: number): THREE.Color {
  let c = colorCache.get(hex);
  if (!c) colorCache.set(hex, (c = new THREE.Color(hex)));
  return c;
}

/** A tile, optionally repeated [tile, timesAcross, timesUp]. */
export type TileSpec = number | [number, number, number];
export interface Faces {
  /** Toward local -z (the street, unrotated). */
  front?: TileSpec;
  back?: TileSpec;
  left?: TileSpec;
  right?: TileSpec;
  top?: TileSpec;
  bottom?: boolean;
}

type V = [number, number, number];

/** Added to the tile row of an unlit kit's triangles (interiors.ts reads it). */
export const UNLIT = 16;

/** A growable Float32Array. */
class Grow {
  append(o: Grow): void {
    while (this.n + o.n > this.a.length) this.grow();
    this.a.set(o.a.subarray(0, o.n), this.n);
    this.n += o.n;
  }
  a = new Float32Array(4096);
  n = 0;
  push3(x: number, y: number, z: number): void {
    if (this.n + 3 > this.a.length) this.grow();
    this.a[this.n++] = x; this.a[this.n++] = y; this.a[this.n++] = z;
  }
  push1(x: number): void {
    if (this.n + 1 > this.a.length) this.grow();
    this.a[this.n++] = x;
  }
  push2(x: number, y: number): void {
    if (this.n + 2 > this.a.length) this.grow();
    this.a[this.n++] = x; this.a[this.n++] = y;
  }
  private grow(): void {
    const b = new Float32Array(this.a.length * 2);
    b.set(this.a);
    this.a = b;
  }
  get array(): Float32Array {
    return this.a.slice(0, this.n);
  }
}

/**
 * Accumulates textured, vertex-coloured triangles in a shop's local frame. An `unlit` kit's
 * triangles (the shopfronts outside) don't glow as the lit rooms do: their tile row is
 * marked (+16) for the interior material's shader.
 */
/** The kinds open into the small hours (art-style「昼夜」: after ten the shops close one by one, but not these). */
const OPEN_LATE = new Set<ShopKind>(['convenience', 'pharmacy', 'clinic', 'hotpot', 'bbq', 'bar', 'ktv', 'netcafe', 'hotel', 'massage', 'mahjong']);

/**
 * How late a shop keeps open, 0-1: it is open while night.ts's SHOPS_OPEN is above this. The late kinds
 * are 0 (always open); the rest close one by one between ten and half past eleven at night.
 */
export function lateness(s: Shop): number {
  return OPEN_LATE.has(s.kind) ? 0 : 0.16 + 0.84 * hash(s.seed * 7 + 11);
}

export class Kit {
  constructor(private readonly unlit = false) {}

  private readonly pos = new Grow();
  private readonly nor = new Grow();
  private readonly col = new Grow();
  private readonly uv = new Grow();
  private readonly tile = new Grow();
  private readonly late = new Grow();
  /** How far into the room each vertex is (and whether it is overhead): by day the daylight falls off there (interiors.ts aDepth, ISSUES B101). */
  private readonly depth = new Grow();
  /** How late the shop being built keeps open (`lateness`). */
  private lt = 0;
  private ox = 0;
  private oy = 0;
  private ux = 1;
  private uy = 0;
  private nx = 0;
  private ny = -1;
  private fy = 0;

  /**
   * Marks what is added next as a shop's night shutter (ISSUES B124): drawn only once that shop has shut for the
   * night, its lateness carried as -1 - lateness (interiors.ts reads it back).
   */
  nightOnly(s: Shop): void {
    this.lt = -1 - lateness(s);
  }

  /** Local frame: origin (map), along-wall unit, outward normal, floor height. */
  frame(s: Shop, floor: number): void {
    this.ox = s.cx; this.oy = s.cy; this.ux = s.ux; this.uy = s.uy; this.nx = s.nx; this.ny = s.ny; this.fy = floor;
    this.lt = lateness(s);
  }

  get triangles(): number {
    return this.pos.n / 9;
  }

  private P(p: V): V {
    const mx = this.ox + this.ux * p[0] - this.nx * p[2], my = this.oy + this.uy * p[0] - this.ny * p[2];
    return [mx, this.fy + p[1], -my];
  }

  private N(n: V): V {
    const mx = this.ux * n[0] - this.nx * n[2], my = this.uy * n[0] - this.ny * n[2];
    const l = Math.hypot(mx, n[1], my) || 1;
    return [mx / l, n[1] / l, -my / l];
  }

  private vert(p: V, n: V, c: THREE.Color, u: number, v: number, t: number): void {
    this.pos.push3(p[0], p[1], p[2]);
    this.nor.push3(n[0], n[1], n[2]);
    this.col.push3(c.r, c.g, c.b);
    this.uv.push2(u, v);
    this.tile.push2(t % 8, Math.floor(t / 8) + (this.unlit ? UNLIT : 0));
    this.late.push1(this.lt);
    // Into the room from the opening over 4.5 m, and the ceilings (facing down) a third darker from the start.
    this.depth.push1(this.unlit ? 0 : Math.min(1, Math.max(0, (p[2] - 0.3) / 4.5)) + (n[1] < -0.5 ? 0.35 : 0));
  }

  /** Empties the kit for reuse. */
  clear(): void {
    this.pos.n = this.nor.n = this.col.n = this.uv.n = this.tile.n = this.late.n = this.depth.n = 0;
  }

  /** Adds another kit's triangles (built in their own frames) to this one's. */
  append(o: Kit): void {
    this.pos.append(o.pos);
    this.nor.append(o.nor);
    this.col.append(o.col);
    this.uv.append(o.uv);
    this.tile.append(o.tile);
    this.late.append(o.late);
    this.depth.append(o.depth);
  }

  /** Quad a-b-c-d (local) facing n; uv (u0,v0) at a, (u1,v1) at c. */
  quad(a: V, b: V, c: V, d: V, n: V, color: number, spec: TileSpec = Tile.White, u0 = 0, v0 = 0): void {
    const [t, ru, rv] = typeof spec === 'number' ? [spec, 1, 1] : spec;
    const u1 = u0 + ru, v1 = v0 + rv;
    const A = this.P(a), B = this.P(b), C = this.P(c), D = this.P(d), Nn = this.N(n), k = col(color);
    const e1x = B[0] - A[0], e1y = B[1] - A[1], e1z = B[2] - A[2], e2x = C[0] - A[0], e2y = C[1] - A[1], e2z = C[2] - A[2];
    const cx = e1y * e2z - e1z * e2y, cy = e1z * e2x - e1x * e2z, cz = e1x * e2y - e1y * e2x;
    const flip = cx * Nn[0] + cy * Nn[1] + cz * Nn[2] < 0;
    const va = (): void => this.vert(A, Nn, k, u0, v0, t), vb = (): void => this.vert(B, Nn, k, u1, v0, t);
    const vc = (): void => this.vert(C, Nn, k, u1, v1, t), vd = (): void => this.vert(D, Nn, k, u0, v1, t);
    if (flip) { va(); vc(); vb(); va(); vd(); vc(); } else { va(); vb(); vc(); va(); vc(); vd(); }
  }

  /**
   * Box centred on (x, z) of width w (local x) and depth d (local z) before
   * turning by `ry` about the vertical (0: front faces the street).
   */
  box(x: number, z: number, w: number, d: number, y0: number, y1: number, color: number, faces: Faces = {}, ry = 0): void {
    const c = Math.cos(ry), s = Math.sin(ry), hw = w / 2, hd = d / 2;
    const p = (a: number, y: number, b: number): V => [x + a * c + b * s, y, z - a * s + b * c];
    const n = (a: number, y: number, b: number): V => [a * c + b * s, y, -a * s + b * c];
    const f = (spec?: TileSpec): TileSpec => spec ?? Tile.White;
    // A face showing a picture shows it in its own colours; the box's colour is for its plain faces.
    const tint = (spec?: TileSpec): number => (spec === undefined || spec === Tile.White ? color : 0xffffff);
    this.quad(p(-hw, y0, -hd), p(hw, y0, -hd), p(hw, y1, -hd), p(-hw, y1, -hd), n(0, 0, -1), tint(faces.front), f(faces.front));
    this.quad(p(hw, y0, hd), p(-hw, y0, hd), p(-hw, y1, hd), p(hw, y1, hd), n(0, 0, 1), tint(faces.back), f(faces.back));
    this.quad(p(-hw, y0, hd), p(-hw, y0, -hd), p(-hw, y1, -hd), p(-hw, y1, hd), n(-1, 0, 0), tint(faces.left), f(faces.left));
    this.quad(p(hw, y0, -hd), p(hw, y0, hd), p(hw, y1, hd), p(hw, y1, -hd), n(1, 0, 0), tint(faces.right), f(faces.right));
    this.quad(p(-hw, y1, -hd), p(hw, y1, -hd), p(hw, y1, hd), p(-hw, y1, hd), [0, 1, 0], tint(faces.top), f(faces.top));
    if (faces.bottom) this.quad(p(-hw, y0, hd), p(hw, y0, hd), p(hw, y0, -hd), p(-hw, y0, -hd), [0, -1, 0], color);
  }

  /** Upright cylinder (n sides), with a top cap. */
  cyl(x: number, z: number, r: number, y0: number, y1: number, color: number, n = 8, top: TileSpec = Tile.White, r1 = r): void {
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2;
      this.quad([x + Math.sin(a0) * r, y0, z + Math.cos(a0) * r], [x + Math.sin(a1) * r, y0, z + Math.cos(a1) * r],
        [x + Math.sin(a1) * r1, y1, z + Math.cos(a1) * r1], [x + Math.sin(a0) * r1, y1, z + Math.cos(a0) * r1], [Math.sin(am), 0, Math.cos(am)], color);
    }
    const t = typeof top === 'number' ? top : top[0];
    for (let i = 0; i < n; i += 2) {
      // Fan in quads (two wedges each), mapped onto the tile as a disc.
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2, a2 = ((i + 2) / n) * Math.PI * 2;
      const q = (a: number): V => [x + Math.sin(a) * r1, y1, z + Math.cos(a) * r1];
      const uvOf = (a: number): [number, number] => [0.5 + Math.sin(a) * 0.5, 0.5 + Math.cos(a) * 0.5];
      this.quadUV([x, y1, z], q(a0), q(a1), q(a2), [0, 1, 0], t === Tile.White ? color : 0xffffff, t, [[0.5, 0.5], uvOf(a0), uvOf(a1), uvOf(a2)]);
    }
  }

  /** Quad with explicit uvs per corner. */
  quadUV(a: V, b: V, c: V, d: V, n: V, color: number, t: number, uvs: [number, number][]): void {
    const A = this.P(a), B = this.P(b), C = this.P(c), D = this.P(d), Nn = this.N(n), k = col(color);
    const e1x = B[0] - A[0], e1y = B[1] - A[1], e1z = B[2] - A[2], e2x = C[0] - A[0], e2y = C[1] - A[1], e2z = C[2] - A[2];
    const flip = (e1y * e2z - e1z * e2y) * Nn[0] + (e1z * e2x - e1x * e2z) * Nn[1] + (e1x * e2y - e1y * e2x) * Nn[2] < 0;
    const P = [A, B, C, D], order = flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
    for (const i of order) this.vert(P[i], Nn, k, uvs[i][0], uvs[i][1], t);
  }

  /** A flat panel on a wall: across [a0, a1] and up [y0, y1], at depth `at` on the given wall. */
  panel(wall: 'back' | 'left' | 'right', a0: number, a1: number, y0: number, y1: number, at: number, color: number, spec: TileSpec): void {
    if (wall === 'back') this.quad([a0, y0, at], [a1, y0, at], [a1, y1, at], [a0, y1, at], [0, 0, -1], color, spec);
    // Side walls: a0..a1 run in z.
    else if (wall === 'left') this.quad([at, y0, a0], [at, y0, a1], [at, y1, a1], [at, y1, a0], [1, 0, 0], color, spec);
    else this.quad([at, y0, a1], [at, y0, a0], [at, y1, a0], [at, y1, a1], [-1, 0, 0], color, spec);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.array, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.array, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.array, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.array, 2));
    g.setAttribute('aTile', new THREE.BufferAttribute(this.tile.array, 2));
    g.setAttribute('aLate', new THREE.BufferAttribute(this.late.array, 1));
    g.setAttribute('aDepth', new THREE.BufferAttribute(this.depth.array, 1));
    g.computeBoundingSphere();
    return g;
  }
}

// ---------- the room ----------

interface Finish {
  floor: number;
  wall: number;
  ceiling: number;
  floorTint: number;
  wallTint: number;
}

/** Floor, walls and ceiling by kind; old houses get timber and stone where the trade is an old one. */
function finish(s: Shop): Finish {
  const f = tradeFinish(s);
  // A chain with a room colour of its own paints its plain walls in it (chainFaces.mjs tone, ISSUES B54).
  const tone = s.look?.face?.o;
  if (tone && (f.wall === Tile.WallPlaster || f.wall === Tile.WallPaper)) f.wallTint = mixTint(parseInt(tone.slice(1, 7), 16), 0xffffff, 0.55);
  return f;
}

/** a mixed with b, k of a. */
function mixTint(a: number, b: number, k: number): number {
  const m = (sh: number) => Math.round(((a >> sh) & 255) * k + ((b >> sh) & 255) * (1 - k));
  return (m(16) << 16) | (m(8) << 8) | m(0);
}

function tradeFinish(s: Shop): Finish {
  const trad = s.style === BuildingStyle.Traditional;
  const r = hash(s.seed * 3 + 1);
  const base: Finish = { floor: Tile.FloorTile, wall: Tile.WallPlaster, ceiling: Tile.Ceiling, floorTint: 0xffffff, wallTint: 0xffffff };
  const old = { ...base, floor: Tile.FloorStone, wall: Tile.WallWood, ceiling: Tile.CeilingWood };
  switch (s.kind) {
    case 'teahouse': case 'teashop': case 'art': case 'silk': case 'fans': case 'wine': case 'fortune':
      return trad ? old : { ...base, floor: Tile.FloorWood, wall: Tile.WallPaper };
    case 'restaurant':
      return trad ? { ...old, floor: r < 0.5 ? Tile.FloorStone : Tile.FloorRed } : { ...base, floor: Tile.FloorRed, wall: Tile.WallPaper };
    case 'hotel':
      return trad ? { ...old, floor: Tile.FloorWood } : { ...base, floor: Tile.FloorTerrazzo, wall: Tile.WallPaper };
    case 'noodle': case 'deli': case 'bbq':
      return { ...base, floor: trad && r < 0.5 ? Tile.FloorStone : Tile.FloorTerrazzo, wall: r < 0.6 ? Tile.WallKitchen : Tile.WallPlaster };
    case 'bakery':
      return trad && r < 0.4 ? old : { ...base, floor: Tile.FloorWood, wallTint: 0xfff3e2 };
    case 'cafe': case 'bar':
      return { ...base, floor: Tile.FloorWood, wall: Tile.WallBrick, ceiling: s.kind === 'bar' ? Tile.CeilingWood : Tile.Ceiling, wallTint: s.kind === 'bar' ? 0xa08a7a : 0xffffff, floorTint: s.kind === 'bar' ? 0x8a7a6a : 0xffffff };
    case 'hotpot':
      return { ...base, floor: Tile.FloorTerrazzo, wall: Tile.WallRed, wallTint: 0xffd8c8 };
    case 'jewelry':
      return { ...base, floor: Tile.FloorTerrazzo, wall: Tile.WallRed };
    case 'salon':
      return { ...base, floor: r < 0.5 ? Tile.FloorCheck : Tile.FloorTile };
    case 'massage': case 'ktv': case 'mahjong':
      return { ...base, floor: Tile.FloorWood, wall: Tile.WallPaper, wallTint: s.kind === 'ktv' ? 0x9a7ab8 : s.kind === 'massage' ? 0xf0d8c0 : 0xffffff, floorTint: s.kind === 'ktv' ? 0x7a6a8a : 0xffffff };
    case 'netcafe':
      return { ...base, floor: Tile.FloorTerrazzo, wall: Tile.WallPlaster, wallTint: 0x6a6a8a, floorTint: 0x8a8a9a };
    case 'clothing': case 'shoes': case 'optician': case 'electronics':
      return { ...base, floor: r < 0.5 ? Tile.FloorWood : Tile.FloorTile };
    case 'gym':
      return { ...base, floor: Tile.FloorCheck, floorTint: 0x5a5a5a, wallTint: 0xd8d8d8 };
    case 'books':
      return { ...base, floor: Tile.FloorWood, wall: trad ? Tile.WallWood : Tile.WallPlaster };
    case 'market': case 'hardware': case 'parcel':
      return { ...base, floor: Tile.FloorTerrazzo, floorTint: 0xd8d4cc, wallTint: 0xe8e4dc };
    default:
      return trad && r < 0.3 ? { ...base, floor: Tile.FloorStone } : base;
  }
}

/** Rooms lit low or warm, without tube lights on the ceiling. */
const DIM_ROOMS = new Set<ShopKind>(['bar', 'ktv', 'netcafe', 'cafe', 'massage', 'hotel', 'jewelry']);

/** A tint darkened by k (0..1 of the colour kept). */
function shadeTint(c: number, k: number): number {
  return (Math.round(((c >> 16) & 255) * k) << 16) | (Math.round(((c >> 8) & 255) * k) << 8) | Math.round((c & 255) * k);
}

const WOOD = 0x8a5a36, DARK_WOOD = 0x5a3826, LIGHT_WOOD = 0xc49a6a, WHITE = 0xf2f0ea, STEEL = 0xb8bec2, BLACK = 0x2a2a2a, RED = 0xb3211d;
const TIMBER = 0x6a4430;

/**
 * The room behind an opening: floor, ceiling, back and side walls, the inner
 * face of the front wall either side of and above the opening, and the
 * reveals (jambs and head) through the wall's thickness.
 */
export function shell(k: Kit, s: Shop, floor: number): void {
  k.frame(s, floor);
  if (s.look?.door === 'stairs') {
    // Only the foot of the stairs: their passage is drawn with the door (shopfronts.ts); 精气旺座舞厅's all of it (danceHall.ts).
    if (s.look.hall) return;
    const [p0, p1] = stairPassage(s.open0, s.open1);
    k.quad([p0, 0.005, 0], [p1, 0.005, 0], [p1, 0.005, s.depth], [p0, 0.005, s.depth], [0, 1, 0], 0x8a7a72, [Tile.FloorTerrazzo, 1, 1]);
    return;
  }
  const f = finish(s);
  const x0 = s.room0, x1 = s.room1, z0 = WALL_T, z1 = s.depth, h = s.ceiling - floor, top = s.openTop - floor;
  const o0 = s.open0, o1 = s.open1, w = x1 - x0, d = z1 - z0;
  const FT = 2.4;
  const fy = (s.lift ?? 0) + 0.005;
  // The floor; inside the door a band trodden darker (art-style「店里面」: 门口一片磨亮发暗).
  const worn = Math.min(1.4, z1 * 0.4);
  k.quad([x0, fy, 0], [x1, fy, 0], [x1, fy, worn], [x0, fy, worn], [0, 1, 0], shadeTint(f.floorTint, 0.86), [f.floor, w / FT, worn / FT]);
  k.quad([x0, fy, worn], [x1, fy, worn], [x1, fy, z1], [x0, fy, z1], [0, 1, 0], f.floorTint, [f.floor, w / FT, (z1 - worn) / FT], 0, worn / FT);
  k.quad([x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0], [0, -1, 0], 0xffffff, [f.ceiling, w / FT, d / FT]);
  // 吸顶日光灯管 every 2 m in two rows, lit (not in the dim rooms: bars, KTV, net cafés, cafés, massage, hotels, jewellers' spotlights).
  if (!DIM_ROOMS.has(s.kind) && d > 1.6) {
    for (let x = x0 + Math.min(1.2, w / 2); x < x1 - 0.5; x += 2) {
      for (const z of d > 3.2 ? [z0 + d / 4, z0 + (d * 3) / 4] : [z0 + d / 2]) {
        const a = x - 0.6, b = Math.min(x1 - 0.1, x + 0.6), y = h - 0.06;
        k.quad([a, y, z + 0.08], [b, y, z + 0.08], [b, y, z - 0.08], [a, y, z - 0.08], [0, -1, 0], 0xffffff, Tile.Tube);
        k.quad([a, y, z - 0.08], [b, y, z - 0.08], [b, h, z - 0.08], [a, h, z - 0.08], [0, 0, -1], 0xffffff, Tile.Tube);
        k.quad([b, y, z + 0.08], [a, y, z + 0.08], [a, h, z + 0.08], [b, h, z + 0.08], [0, 0, 1], 0xffffff, Tile.Tube);
      }
    }
  }
  const across = Math.max(1, Math.round(w / 2.6)), deep = Math.max(1, Math.round(d / 2.6));
  k.quad([x0, 0, z1], [x1, 0, z1], [x1, h, z1], [x0, h, z1], [0, 0, -1], f.wallTint, [f.wall, across, 1]);
  k.quad([x0, 0, z0], [x0, 0, z1], [x0, h, z1], [x0, h, z0], [1, 0, 0], f.wallTint, [f.wall, deep, 1]);
  k.quad([x1, 0, z1], [x1, 0, z0], [x1, h, z0], [x1, h, z1], [-1, 0, 0], f.wallTint, [f.wall, deep, 1]);
  // Inside of the front wall.
  const plain = f.wall === Tile.WallKitchen || f.wall === Tile.WallBrick || f.wall === Tile.WallRed ? f.wall : Tile.WallPlaster;
  if (o0 > x0) k.quad([o0, 0, z0], [x0, 0, z0], [x0, h, z0], [o0, h, z0], [0, 0, 1], f.wallTint, [plain, 0.4, 1]);
  if (x1 > o1) k.quad([x1, 0, z0], [o1, 0, z0], [o1, h, z0], [x1, h, z0], [0, 0, 1], f.wallTint, [plain, 0.4, 1]);
  if (h > top) k.quad([o1, top, z0], [o0, top, z0], [o0, h, z0], [o1, h, z0], [0, 0, 1], f.wallTint, Tile.White);
  // Reveals: timber in the old houses, stone or render in the new.
  const frame = s.style === BuildingStyle.Traditional ? TIMBER : s.style === BuildingStyle.Commercial ? 0x3b3f45 : 0xa7a39b;
  k.quad([o0, 0, 0], [o0, 0, z0], [o0, top, z0], [o0, top, 0], [1, 0, 0], frame);
  k.quad([o1, 0, z0], [o1, 0, 0], [o1, top, 0], [o1, top, z0], [-1, 0, 0], frame);
  k.quad([o0, top, 0], [o0, top, z0], [o1, top, z0], [o1, top, 0], [0, -1, 0], frame);
}

/** The roller shutter (卷帘门) pulled down over a shut shop's opening, or a dark glimpse of a room seen from afar. */
export function shutter(k: Kit, s: Shop, floor: number, far: boolean): void {
  k.frame(s, floor);
  const top = s.openTop - floor;
  // (仁恒仓街's empty units stand lit and bare behind the glass, as the far glimpse of a room; no shutter. So does a
  // named shop whose house is too shallow for a room: a lit window rather than a daytime shutter, ISSUES B96.)
  if (far || s.mall || (s.shallow && s.name)) {
    k.quad([s.open0, 0, WALL_T + 0.02], [s.open1, 0, WALL_T + 0.02], [s.open1, top, WALL_T + 0.02], [s.open0, top, WALL_T + 0.02], [0, 0, -1], plugTint(s.kind), Tile.Plug);
    return;
  }
  const rent = hash(s.seed * 5 + 3) < 0.35 && !s.name;
  const across = Math.max(1, Math.round((s.open1 - s.open0) / 2.5));
  k.quad([s.open0, 0, 0.06], [s.open1, 0, 0.06], [s.open1, top, 0.06], [s.open0, top, 0.06], [0, 0, -1], 0xffffff, [rent ? Tile.ShutterRent : Tile.Shutter, across, 1]);
}

/**
 * The roller shutter an open shop pulls down when it shuts for the night (art-style「昼夜」: after ten the shops
 * close one by one; ISSUES B124): the daytime shutter's, just outside the opening, shown by interiors.ts only
 * once the clock is past the shop's closing (`nightOnly`). Not on the shops open late, nor the mall units
 * (behind the mall's own doors). Into an unlit kit: a shutter doesn't glow.
 */
export function nightShutter(k: Kit, s: Shop, floor: number): void {
  if (s.closed || s.mall || OPEN_LATE.has(s.kind)) return;
  k.frame(s, floor);
  k.nightOnly(s);
  const top = s.openTop - floor, z = -0.03;
  const across = Math.max(1, Math.round((s.open1 - s.open0) / 2.5));
  k.quad([s.open0, 0, z], [s.open1, 0, z], [s.open1, top, z], [s.open0, top, z], [0, 0, -1], 0xffffff, [Tile.Shutter, across, 1]);
}

/** Whether a shop has shut for the night by the clock (`open`: night.ts SHOPS_OPEN, `night`: NIGHT). */
export function shutNow(s: Shop, open: number, night: number): boolean {
  return night > 0.5 && !s.closed && open <= lateness(s);
}

function plugTint(kind: ShopKind): number {
  switch (kind) {
    case 'jewelry': case 'hotpot': return 0xffb8a8;
    case 'netcafe': case 'ktv': case 'bar': return 0x9a8ab8;
    case 'pharmacy': case 'clinic': case 'convenience': return 0xf4fbff;
    default: return 0xffffff;
  }
}

// ---------- who is in there ----------

/** What a person in a shop is doing (posed and animated in interiors.ts). */
export type Act =
  | 'stand' | 'counter' | 'browse' | 'sit' | 'eat' | 'drink' | 'cook' | 'cut' | 'type' | 'recline' | 'lie' | 'massage'
  | 'perform' | 'lift' | 'run' | 'mahjong' | 'game' | 'teach' | 'study' | 'sleep' | 'walk' | 'paint' | 'pose' | 'photo' | 'watch' | 'sew' | 'knead';

export interface Occupant {
  x: number;
  z: number;
  /** Facing (local): toward (sin rot, cos rot) in (x, z); 0 faces the back wall. */
  rot: number;
  act: Act;
  look: Look;
  /** Seat height for sitting acts, bed height for lying ones. */
  seat: number;
  /** For walkers: back and forth between (x, z) and this point. */
  to?: [number, number];
  phase: number;
}

/** Something solid to walk round: a box in the shop's local frame. */
export interface Block {
  x: number;
  z: number;
  w: number;
  d: number;
  ry: number;
}

const ids = new Map(CHARACTERS.map((c, i) => [c.id, i]));
function lookOf(id: string, scale = 1): Look {
  return { type: ids.get(id) ?? 1, scale, indoor: true };
}

/** People who'd be odd sitting in a shop (a dancing rider, dog walkers, people at work in the street). */
const NOT_CUSTOMERS = new Set(['hero', 'riderY', 'riderB', 'dancer', 'dogAuntie', 'dogGuy', 'backwards', 'chef', 'guard', 'warden', 'sweeper', 'boatman', 'boatwoman', 'courier', 'pingtan', 'worker', 'barista', 'shopGirl', 'nurse', 'doctor', 'deliveryWalker', 'fisher', 'taichi', 'flowerGranny', 'monk', 'ruiguangLady']);
// No children or teenagers anywhere in the town (minors are left out of every pool).
const CUSTOMERS = CHARACTERS.map((c, i) => [c, i] as const).filter(([c]) => !NOT_CUSTOMERS.has(c.id) && !isMinor(c)).map(([, i]) => i);

export type Rng = () => number;

export function hash(n: number): number {
  return (((Math.imul(n | 0, 2654435761) ^ 0x5bd1e995) >>> 0) % 1000003) / 1000003;
}

export function mulberry(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- fitting out ----------

/** The room as the layouts see it. */
class Room {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  readonly o0: number;
  readonly o1: number;
  readonly h: number;
  readonly w: number;
  readonly d: number;
  readonly trad: boolean;
  readonly people: Occupant[] = [];
  readonly blocks: Block[] = [];
  /** The doors' openings ([x0, x1], shop-local): the way in from each is kept clear (R43). */
  doors: [number, number][] = [];
  /** Busier streets, busier shops: a 0..1 draw per shop. */
  readonly busy: number;

  constructor(readonly s: Shop, readonly k: Kit, readonly r: Rng, floor: number) {
    this.x0 = s.room0; this.x1 = s.room1; this.z0 = WALL_T; this.z1 = s.depth;
    this.o0 = s.open0; this.o1 = s.open1; this.h = s.ceiling - floor;
    this.w = this.x1 - this.x0; this.d = this.z1 - this.z0;
    this.trad = s.style === BuildingStyle.Traditional;
    this.busy = r();
  }

  chance(p: number): boolean {
    return this.r() < p;
  }

  /** True where a box of half sizes (hx, hz) at (x, z) would stand in the way in from a door (ISSUES R43). */
  inDoorway(x: number, z: number, hx: number, hz: number): boolean {
    for (const [g0, g1] of this.doors) {
      const c = (g0 + g1) / 2;
      if (x + hx > c - DOOR_LANE.half && x - hx < c + DOOR_LANE.half && z - hz < WALL_T + DOOR_LANE.deep) return true;
    }
    return false;
  }

  between(a: number, b: number): number {
    return a + (b - a) * this.r();
  }

  add(x: number, z: number, rot: number, act: Act, look: Look, seat = 0, to?: [number, number]): void {
    this.people.push({ x, z, rot, act, look, seat, to, phase: this.r() * 100 });
  }

  staff(...list: string[]): Look {
    return lookOf(list[Math.floor(this.r() * list.length)], 0.97 + this.r() * 0.06);
  }

  customer(): Look {
    return { type: CUSTOMERS[Math.floor(this.r() * CUSTOMERS.length)], scale: 0.96 + this.r() * 0.08 };
  }

  /** How many customers: between lo and hi, more on a busy day. */
  count(lo: number, hi: number): number {
    return Math.round(lo + (hi - lo) * (this.busy * 0.7 + this.r() * 0.3));
  }

  solid(x: number, z: number, w: number, d: number, ry = 0): void {
    this.blocks.push({ x, z, w, d, ry });
  }

  // ----- fittings -----

  /** A free-standing or wall-backed box that also blocks the way. */
  item(x: number, z: number, w: number, d: number, y0: number, y1: number, color: number, faces: Faces = {}, ry = 0, solid = true): void {
    this.k.box(x, z, w, d, y0, y1, color, faces, ry);
    if (solid && y0 < 1) this.solid(x, z, w, d, ry);
  }

  /** Shelving along a wall, its front stocked with `tile` (one repeat per ~1.1 m). */
  wallShelf(wall: 'back' | 'left' | 'right', a0: number, a1: number, depth: number, height: number, tile: number, color = WHITE): void {
    const len = a1 - a0;
    if (len < 0.6) return;
    const reps = Math.max(1, Math.round(len / 1.1));
    const faces: Faces = { front: [tile, reps, 1] };
    if (wall === 'back') this.item((a0 + a1) / 2, this.z1 - depth / 2, len, depth, 0, height, color, faces, 0);
    else if (wall === 'left') this.item(this.x0 + depth / 2, (a0 + a1) / 2, len, depth, 0, height, color, faces, -Math.PI / 2);
    else this.item(this.x1 - depth / 2, (a0 + a1) / 2, len, depth, 0, height, color, faces, Math.PI / 2);
  }

  /** Double-sided shelf run in from the street (along z). */
  gondola(x: number, za: number, zb: number, tile: number, height = 1.45): void {
    const len = zb - za;
    if (len < 1) return;
    const reps = Math.max(1, Math.round(len / 1.1));
    // Its ends carry stock too (end caps), and a price board on top.
    this.item(x, (za + zb) / 2, len, 0.62, 0, height, WHITE, { front: [tile, reps, 1], back: [tile, reps, 1], left: [tile, 0.5, 1], right: [tile, 0.5, 1] }, Math.PI / 2);
    this.k.box(x, (za + zb) / 2, len + 0.04, 0.66, height, height + 0.04, 0xd8d4cc, {}, Math.PI / 2);
  }

  counter(x: number, z: number, w: number, d: number, ry: number, front: TileSpec = Tile.CounterWood, top = DARK_WOOD, h = 1.0): void {
    this.item(x, z, w, d, 0, h - 0.04, WHITE, { front, left: Tile.CounterWood, right: Tile.CounterWood, back: Tile.CounterWood }, ry);
    this.k.box(x, z, w + 0.06, d + 0.06, h - 0.04, h, top, {}, ry);
  }

  register(x: number, y: number, z: number, ry: number): void {
    this.k.box(x, z, 0.36, 0.3, y, y + 0.12, BLACK, {}, ry);
    this.k.box(x, z + 0.05, 0.3, 0.04, y + 0.12, y + 0.32, 0x3a4048, { front: Tile.Screen }, ry);
    // 扫码牌 beside it, toward the customers.
    this.k.box(x + Math.cos(ry) * 0.32, z - Math.sin(ry) * 0.32, 0.16, 0.02, y, y + 0.22, 0xffffff, { back: Tile.QrStand, front: Tile.QrStand }, ry);
  }

  table(x: number, z: number, w: number, d: number, color = WOOD, top: TileSpec = Tile.White, h = 0.76, ry = 0): void {
    this.k.box(x, z, w, d, h - 0.04, h, color, { top }, ry);
    const lx = w / 2 - 0.05, lz = d / 2 - 0.05, c = Math.cos(ry), s = Math.sin(ry);
    for (const [a, b] of [[-lx, -lz], [lx, -lz], [lx, lz], [-lx, lz]]) this.k.box(x + a * c + b * s, z - a * s + b * c, 0.05, 0.05, 0, h - 0.04, color);
    this.solid(x, z, w, d, ry);
  }

  roundTable(x: number, z: number, r: number, cloth: number, top: TileSpec = Tile.White): void {
    this.k.cyl(x, z, r, 0.7, 0.76, cloth, 12, top);
    this.k.cyl(x, z, r * 1.02, 0.5, 0.7, cloth, 12);
    this.k.cyl(x, z, 0.06, 0, 0.5, BLACK, 6);
    this.solid(x, z, r * 1.8, r * 1.8);
  }

  /** A chair whose sitter faces `rot`. */
  chair(x: number, z: number, rot: number, color = WOOD, seat = 0.46): void {
    const fx = Math.sin(rot), fz = Math.cos(rot);
    this.k.box(x, z, 0.42, 0.42, seat - 0.05, seat, color, {}, rot);
    this.k.box(x - fx * 0.19, z - fz * 0.19, 0.42, 0.05, seat, seat + 0.45, color, {}, rot);
    for (const side of [-1, 1]) this.k.box(x + fz * side * 0.18, z - fx * side * 0.18, 0.04, 0.4, 0, seat - 0.05, color, {}, rot);
  }

  stool(x: number, z: number, color = RED, seat = 0.46): void {
    // (Seat and stem a little stouter: a sitter's thighs hid the seat and a 3 cm grey stem vanished, she looked to
    // hover over the base, 照相馆 b240 pj-m3, B241.)
    this.k.cyl(x, z, 0.18, seat - 0.04, seat, color, 8);
    this.k.cyl(x, z, 0.05, 0, seat - 0.04, STEEL, 6);
    this.k.box(x, z, 0.3, 0.3, 0, 0.02, STEEL);
  }

  sofa(x: number, z: number, w: number, rot: number, color: number): void {
    const fx = Math.sin(rot), fz = Math.cos(rot);
    this.item(x, z, w, 0.75, 0, 0.42, color, {}, rot);
    this.k.box(x - fx * 0.3, z - fz * 0.3, w, 0.18, 0.42, 0.85, color, {}, rot);
    for (const side of [-1, 1]) this.k.box(x + fz * side * (w / 2 - 0.08), z - fx * side * (w / 2 - 0.08), 0.16, 0.75, 0.42, 0.62, color, {}, rot);
  }

  plant(x: number, z: number, s = 1): void {
    this.k.cyl(x, z, 0.18 * s, 0, 0.36 * s, 0x8a5a3a, 8, Tile.White, 0.22 * s);
    this.k.box(x, z, 0.42 * s, 0.42 * s, 0.36 * s, 1.0 * s, 0x3f7a3a, {}, 0.4);
    this.k.box(x, z, 0.34 * s, 0.34 * s, 0.7 * s, 1.35 * s, 0x4f8a42, {}, 1.2);
    this.solid(x, z, 0.4 * s, 0.4 * s);
  }

  lantern(x: number, z: number): void {
    const y = this.h - 0.55;
    this.k.cyl(x, z, 0.22, y - 0.18, y + 0.18, 0xd8261e, 8, Tile.White, 0.2);
    this.k.cyl(x, z, 0.12, y + 0.18, y + 0.24, 0xd6aa4a, 6);
    this.k.cyl(x, z, 0.015, y + 0.24, this.h, BLACK, 4);
  }

  /** Chairs (or stools) round a table, facing it; each seat may get a diner. */
  seatsRound(cx: number, cz: number, dist: number, n: number, start: number, chairs: 'chair' | 'stool', color: number, act: Act, fill: number): void {
    for (let i = 0; i < n; i++) {
      const a = start + (i / n) * Math.PI * 2;
      const x = cx + Math.sin(a) * dist, z = cz + Math.cos(a) * dist;
      if (x < this.x0 + 0.25 || x > this.x1 - 0.25 || z < this.z0 + 0.25 || z > this.z1 - 0.25) continue;
      const rot = a + Math.PI;
      if (chairs === 'chair') this.chair(x, z, rot, color);
      else this.stool(x, z, color);
      if (this.chance(fill)) this.add(x, z, rot, act, this.customer(), 0.46);
    }
  }

  rack(x: number, za: number, zb: number): void {
    const len = zb - za;
    if (len < 0.8) return;
    for (const z of [za, zb]) this.k.box(x, z, 0.04, 0.04, 0, 1.6, STEEL);
    this.k.box(x, (za + zb) / 2, 0.03, len, 1.56, 1.6, STEEL);
    const n = Math.floor(len / 0.14);
    for (let i = 0; i < n; i++) {
      const z = za + 0.08 + i * 0.14, c = [0x2b3a5a, 0xe9e6dc, 0x8a2b2b, 0x5a6a3a, 0xd8a9b0, 0x3a3a3a, 0xc9a46a, 0x6a8ab0][Math.floor(this.r() * 8)];
      this.k.box(x, z, 0.5, 0.06, 0.75 + this.r() * 0.2, 1.52, c);
    }
    this.solid(x, (za + zb) / 2, 0.55, len);
  }

  /** A dress form wearing the shop's colours: flared skirt, fitted bodice, a neck stub, on a stand. */
  mannequin(x: number, z: number, _rot: number, color: number): void {
    this.k.cyl(x, z, 0.18, 0, 0.03, BLACK, 8);
    this.k.cyl(x, z, 0.018, 0.03, 0.55, STEEL, 4);
    this.k.cyl(x, z, 0.3, 0.55, 1.02, color, 10, Tile.White, 0.15);
    this.k.cyl(x, z, 0.15, 1.02, 1.22, color, 10, Tile.White, 0.13);
    this.k.cyl(x, z, 0.13, 1.22, 1.4, color, 10, Tile.White, 0.17);
    this.k.cyl(x, z, 0.17, 1.4, 1.46, 0xe8e2d8, 10, Tile.White, 0.06);
    this.k.cyl(x, z, 0.045, 1.46, 1.56, 0xe8e2d8, 6);
    this.solid(x, z, 0.5, 0.5);
  }

  monitor(x: number, y: number, z: number, rot: number): void {
    this.k.box(x, z, 0.56, 0.05, y + 0.12, y + 0.48, 0x1a1a1a, { front: Tile.Screen }, rot);
    this.k.box(x, z, 0.06, 0.06, y, y + 0.12, 0x1a1a1a, {}, rot);
  }

  /** Glass-fronted counter showing `top` through its lid. */
  showcase(x: number, z: number, w: number, d: number, ry: number, top: number, h = 0.95): void {
    this.item(x, z, w, d, 0, h, WHITE, { front: [Tile.GlassCase, Math.max(1, Math.round(w / 1.2)), 1], top: [top, Math.max(1, Math.round(w / 1.2)), 1] }, ry);
  }
}

// ---------- layouts by kind ----------

type Layout = (m: Room) => void;

/** Shelves round the walls, gondolas down the middle, a till by the door. */
function retail(m: Room, o: { wall: number; back?: number; fridges?: boolean; middle?: number | 'crates' | 'bins' | 'buckets' | 'table'; staff: string[]; till?: 'front' | 'back'; shelfH?: number; act?: Act }): void {
  const { x0, x1, z0, z1 } = m;
  const tillBack = o.till === 'back' || m.d < 3.2;
  const shelfH = o.shelfH ?? 1.95;
  // The till: by the door on the right, or across the back.
  let sideStart = z0 + 0.3;
  if (!tillBack) {
    const cz = z0 + 1.0;
    m.counter(x1 - 0.95, cz, 1.3, 0.55, Math.PI / 2);
    m.register(x1 - 0.95, 1.0, cz + 0.2, -Math.PI / 2);
    m.add(x1 - 0.42, cz, -Math.PI / 2, o.act ?? 'counter', m.staff(...o.staff));
    sideStart = z0 + 1.9;
  }
  const backDepth = o.fridges ? 0.65 : 0.42;
  const backTile = o.fridges ? Tile.Fridge : o.back ?? o.wall;
  let backZ = z1;
  if (tillBack) {
    // Counter across the back with the keeper behind it.
    const cz = z1 - 1.35;
    m.wallShelf('back', x0 + 0.1, x1 - 0.1, 0.42, shelfH, backTile);
    m.counter((x0 + x1) / 2 - 0.4, cz, Math.min(m.w - 1.2, 3.2), 0.55, 0, Tile.CounterWood);
    m.register((x0 + x1) / 2 - 0.4, 1.0, cz, Math.PI);
    m.add((x0 + x1) / 2 - 0.4 + m.between(-0.6, 0.6), z1 - 0.75, Math.PI, o.act ?? 'counter', m.staff(...o.staff));
    backZ = cz - 0.5;
  } else {
    m.wallShelf('back', x0 + 0.1, x1 - 0.1, backDepth, shelfH, backTile, o.fridges ? 0xe4e8ea : WHITE);
    backZ = z1 - backDepth;
  }
  m.wallShelf('left', sideStart, backZ - 0.05, 0.42, shelfH, o.wall);
  m.wallShelf('right', sideStart, backZ - 0.05, 0.42, shelfH, o.wall);
  // Down the middle.
  const za = z0 + 1.5, zb = backZ - 1.0;
  const cols = m.w >= 6.4 ? [x0 + m.w * 0.36, x0 + m.w * 0.64] : m.w >= 4.4 ? [(x0 + x1) / 2] : [];
  if (zb - za > 1 && o.middle !== undefined) {
    for (const x of cols) {
      if (typeof o.middle === 'number') m.gondola(x, za, zb, o.middle);
      else if (o.middle === 'crates') {
        const len = zb - za;
        m.item(x, (za + zb) / 2, len, 1.1, 0, 0.55, LIGHT_WOOD, {}, Math.PI / 2);
        // Sloping trays of fruit either side.
        for (const side of [-1, 1]) {
          const reps = Math.max(1, Math.round(len / 1.2));
          m.k.quad([x + side * 0.55, 0.55, za], [x + side * 0.55, 0.55, zb], [x + side * 0.05, 0.95, zb], [x + side * 0.05, 0.95, za], [side, 1.2, 0], 0xffffff, [Tile.Fruit, reps, 1]);
        }
      } else if (o.middle === 'bins') {
        const n = Math.max(1, Math.floor((zb - za) / 0.7));
        for (let i = 0; i < n; i++) m.item(x, za + 0.35 + i * 0.7, 0.62, 0.62, 0, 0.8, LIGHT_WOOD, { top: Tile.Fruit });
      } else if (o.middle === 'buckets') {
        for (let z = za; z < zb; z += 0.55) for (const dx of [-0.3, 0.3]) m.k.cyl(x + dx, z, 0.2, 0, 0.55, 0x5a6a7a, 8, Tile.Flowers);
        m.solid(x, (za + zb) / 2, 1.0, zb - za);
      } else if (o.middle === 'table') {
        m.table(x, (za + zb) / 2, Math.min(1.2, zb - za), 0.9, WOOD, Tile.ShelfBooks, 0.8);
      }
    }
  }
  // Customers looking along the shelves.
  const n = m.count(0, Math.min(3, Math.floor(m.w * m.d / 7)));
  for (let i = 0; i < n; i++) {
    const side = m.chance(0.5) ? -1 : 1;
    const x = side < 0 ? x0 + 0.85 : x1 - 0.85, z = m.between(sideStart + 0.3, Math.max(sideStart + 0.4, backZ - 0.4));
    if (!tillBack && side > 0 && z < z0 + 2.2) continue;
    m.add(x, z, side < 0 ? -Math.PI / 2 : Math.PI / 2, 'browse', m.customer());
  }
  if (!tillBack && m.chance(0.5)) m.add(x1 - 1.55, z0 + 1.0, Math.PI / 2, 'stand', m.customer());
}

/** Glass cases across the room with the staff behind; the wall behind stocked with `back`. */
function cases(m: Room, o: { back: number; top: number; staff: string[]; at?: 'front' | 'back'; act?: Act; ducks?: boolean }): void {
  const { x0, x1, z0, z1 } = m;
  const front = o.at === 'front';
  const cz = front ? z0 + 0.75 : z1 - 1.45;
  const w = m.w - 1.0;
  m.wallShelf('back', x0 + 0.1, x1 - 0.1, 0.42, 1.95, o.back);
  m.showcase(x0 + 0.1 + w / 2, cz, w, 0.6, 0, o.top);
  if (o.ducks) {
    // Roast ducks and pork on a rail over the counter.
    const y = Math.min(m.h - 0.3, 2.1);
    m.k.box(x0 + 0.1 + w / 2, cz - 0.1, w, 0.03, y, y + 0.03, STEEL);
    for (let x = x0 + 0.4; x < x0 + w - 0.1; x += 0.32) {
      m.k.box(x, cz - 0.1, 0.16, 0.12, y - 0.5, y - 0.1, m.chance(0.5) ? 0x7a3418 : 0x9a4a1e);
      m.k.box(x, cz - 0.1, 0.01, 0.01, y - 0.1, y, STEEL);
    }
  }
  const staffN = m.w > 5 ? 2 : 1;
  for (let i = 0; i < staffN; i++) m.add(x0 + 0.6 + (w - 0.4) * (staffN === 1 ? 0.5 : i), front ? cz + 0.6 : z1 - 0.75, Math.PI, o.act ?? 'counter', m.staff(...o.staff));
  const n = m.count(front ? 0 : 1, 3);
  for (let i = 0; i < n; i++) {
    if (front) m.add(m.between(m.o0 + 0.4, m.o1 - 0.4), z0 - 0.25 + m.r() * 0.2, 0, 'stand', m.customer());
    else m.add(m.between(x0 + 0.6, x1 - 0.6), cz - 0.65, 0, 'browse', m.customer());
  }
  if (front && m.d > 3.6) {
    // Behind the counter: the chopping block, a fridge, someone at work.
    m.item((x0 + x1) / 2, z1 - 0.9, Math.min(1.8, m.w - 1.2), 0.7, 0, 0.88, STEEL, {});
    m.k.cyl((x0 + x1) / 2 + 0.3, z1 - 0.9, 0.22, 0.88, 1.0, 0x8a5a3a, 10);
    m.item(x1 - 0.45, z1 - 1.0, 0.75, 0.7, 0, 1.9, 0xe4e8ea, { front: Tile.Fridge }, Math.PI / 2);
    m.add((x0 + x1) / 2 + 0.3, z1 - 0.35, Math.PI, 'cook', m.staff('chef', 'bellyUncle'));
  }
  if (!front && m.d > 4) {
    if (m.chance(0.5)) m.plant(x0 + 0.4, z0 + 0.5);
    if (m.chance(0.5)) {
      m.table(x1 - 0.8, z0 + 1.2, 0.7, 0.7, LIGHT_WOOD);
      m.chair(x1 - 0.8, z0 + 0.65, 0, LIGHT_WOOD);
    }
  }
}

/** Tables in the front of the room, a kitchen or counter at the back. */
function eatery(m: Room, o: {
  tables: 'square' | 'round' | 'hotpot' | 'small' | 'low' | 'tea'; back: 'kitchen' | 'counter' | 'stage' | 'none'; menu?: number;
  staff: string[]; cook?: string[]; seat?: 'chair' | 'stool'; color?: number; cloth?: number; lanterns?: boolean; tank?: boolean; act?: Act;
  condiments?: boolean;
}): void {
  const { x0, x1, z0, z1 } = m;
  let backZ = z1;
  if (o.back === 'kitchen' && m.d > 3.6) {
    const cz = z1 - 1.25;
    m.k.panel('back', x0, x1, 0, m.h, z1 - 0.02, 0xffffff, [Tile.Kitchen, Math.max(1, Math.round(m.w / 2.5)), 1]);
    m.counter((x0 + x1) / 2 - 0.45, cz, m.w - 1.1, 0.6, 0, [Tile.WallKitchen, 2, 1], STEEL, 1.05);
    // Pots on the stove behind.
    for (let x = x0 + 0.5; x < x1 - 0.5; x += 0.8) m.k.cyl(x, z1 - 0.35, 0.2, 0.9, 1.2, STEEL, 8);
    m.item((x0 + x1) / 2, z1 - 0.35, m.w - 0.2, 0.5, 0, 0.9, STEEL, {}, 0);
    if (o.menu !== undefined && m.h > 2.4) m.k.panel('back', x0 + 0.4, Math.min(x1 - 0.4, x0 + 2.6), 1.65, Math.min(m.h - 0.1, 2.6), z1 - 0.03, 0xffffff, o.menu);
    m.add(m.between(x0 + 0.6, x1 - 0.6), z1 - 0.8, Math.PI, 'cook', m.staff(...(o.cook ?? ['chef'])));
    backZ = cz - 0.45;
  } else if (o.back === 'counter') {
    const cz = z1 - 1.4;
    if (o.menu !== undefined && m.h > 2.2) m.k.panel('back', x0 + 0.3, x1 - 0.3, 1.6, Math.min(m.h - 0.12, 2.5), z1 - 0.02, 0xffffff, [o.menu, Math.max(1, Math.round((m.w - 0.6) / 2.2)), 1]);
    m.wallShelf('back', x0 + 0.1, x1 - 0.1, 0.5, 0.95, Tile.CounterWood, STEEL);
    m.counter((x0 + x1) / 2 - 0.45, cz, m.w - 1.1, 0.6, 0);
    m.register((x0 + x1) / 2 - 0.45 + (m.w - 1.1) / 3, 1.0, cz, Math.PI);
    m.add(m.between(x0 + 0.6, x1 - 1.2), z1 - 0.8, Math.PI, 'counter', m.staff(...o.staff));
    if (m.w > 4.5) m.add(m.between(x0 + 0.6, x1 - 1.2), z1 - 0.65, 0, 'cook', m.staff(...o.staff));
    if (m.chance(0.6)) m.add(m.between(x0 + 0.8, x1 - 1.5), cz - 0.6, 0, 'stand', m.customer());
    backZ = cz - 0.5;
  } else if (o.back === 'stage' && m.d > 4) {
    // 评弹: two performers on a low stage under a red backdrop.
    m.k.panel('back', x0 + 0.4, x1 - 0.4, 0.3, m.h - 0.1, z1 - 0.02, 0xffffff, [Tile.StageScreen, Math.max(1, Math.round((m.w - 0.8) / 2.4)), 1]);
    m.item((x0 + x1) / 2, z1 - 0.65, m.w - 0.4, 1.2, 0, 0.3, DARK_WOOD, {});
    const mid = (x0 + x1) / 2;
    m.k.box(mid, z1 - 0.7, 0.6, 0.45, 0.3, 1.05, RED);
    // 书场: black lacquer, gilt letters, over the backdrop.
    if (m.h > 2.4) m.k.panel('back', mid - 0.8, mid + 0.8, m.h - 0.72, m.h - 0.12, z1 - 0.04, 0xffffff, Tile.Shuchang);
    for (const side of [-1, 1]) {
      m.chair(mid + side * 0.75, z1 - 0.7, Math.PI, DARK_WOOD, 0.76);
      m.add(mid + side * 0.75, z1 - 0.7, Math.PI, 'perform', side < 0 ? lookOf('pingtan') : m.staff('hanfuBoy', 'qipaoLady'), 0.76);
    }
    backZ = z1 - 1.5;
  }
  // Tables.
  const big = o.tables === 'round';
  const pitchX = big ? 2.3 : o.tables === 'small' ? 1.3 : 1.7, pitchZ = big ? 2.3 : o.tables === 'small' ? 1.4 : 1.7;
  const za = z0 + (big ? 1.4 : 1.0), zb = backZ - (big ? 1.1 : 0.8);
  const cols = Math.max(1, Math.floor((m.w - 0.4) / pitchX));
  const rows = Math.max(0, Math.floor((zb - za) / pitchZ) + 1);
  const xs = Array.from({ length: cols }, (_, i) => x0 + (m.w / cols) * (i + 0.5));
  const color = o.color ?? WOOD;
  const fill = 0.3 + m.busy * 0.55;
  for (let rI = 0; rI < rows; rI++) {
    const z = za + rI * pitchZ;
    if (z > zb + 0.01) break;
    for (const x of xs) {
      // Keep a way in from the door down the middle of narrow rooms, and in from the door wherever it is (R43).
      if (cols === 1 && m.w < 3.6) continue;
      const tx = cols === 1 ? (m.chance(0.5) ? x0 + 0.85 : x1 - 0.85) : x;
      if (m.inDoorway(tx, z, pitchX / 2 - 0.1, 0.85)) continue;
      switch (o.tables) {
        case 'round':
          m.roundTable(tx, z, 0.72, o.cloth ?? 0xf4f1ea, Tile.White);
          m.k.cyl(tx, z, 0.32, 0.76, 0.79, 0xd8d0c0, 10);
          m.seatsRound(tx, z, 1.0, 6, m.r(), 'chair', color, o.act ?? 'eat', fill);
          break;
        case 'hotpot':
          m.table(tx, z, 0.9, 0.9, color);
          m.k.cyl(tx, z, 0.24, 0.76, 0.92, STEEL, 10);
          m.k.cyl(tx, z, 0.22, 0.92, 0.93, 0xc8281a, 10);
          m.seatsRound(tx, z, 0.72, 4, Math.PI / 4 + (m.chance(0.5) ? Math.PI / 4 : 0), 'chair', color, 'eat', fill);
          break;
        case 'small':
          m.table(tx, z, 0.65, 0.65, color, Tile.White, 0.74);
          m.seatsRound(tx, z, 0.55, 2, Math.PI / 2, 'chair', color, o.act ?? 'drink', fill * 0.8);
          break;
        case 'low':
          m.table(tx, z, 0.8, 0.6, 0x5a6a7a, Tile.White, 0.6);
          for (let k = 0; k < 3; k++) m.k.cyl(tx - 0.2 + k * 0.15, z, 0.035, 0.6, 0.9, 0x2e6a2a, 6);
          m.seatsRound(tx, z, 0.6, 4, Math.PI / 4, 'stool', 0x3a7ad8, 'eat', fill);
          break;
        case 'tea':
          m.table(tx, z, 0.85, 0.85, DARK_WOOD);
          m.k.cyl(tx, z, 0.07, 0.76, 0.86, 0xe8e4d8, 8);
          m.seatsRound(tx, z, 0.68, 4, Math.PI / 4, 'chair', DARK_WOOD, 'drink', fill);
          break;
        default:
          m.table(tx, z, 0.78, 0.78, color);
          m.seatsRound(tx, z, 0.62, 4, 0, o.seat ?? 'stool', o.seat === 'chair' ? color : RED, o.act ?? 'eat', fill);
          if (o.condiments) {
            // A noodle shop's table: a chopstick pot, a bottle of vinegar, a bowl or two (art-style noodleTable).
            m.k.cyl(tx + 0.26, z + 0.26, 0.04, 0.76, 0.9, 0xc9a26a, 8);
            m.k.cyl(tx + 0.17, z + 0.29, 0.03, 0.76, 0.94, 0x3a2418, 8);
            for (const bz of m.chance(0.6) ? [-0.2, 0.2] : [0.2]) {
              m.k.cyl(tx - 0.05, z + bz, 0.06, 0.76, 0.84, 0xf2f0ea, 10, Tile.White, 0.11);
              m.k.cyl(tx - 0.05, z + bz, 0.1, 0.84, 0.845, 0x8a5a2a, 10);
            }
          }
      }
    }
  }
  if (o.tank && m.w > 3.4 && m.d > 3.2) {
    // Live fish waiting to become 松鼠桂鱼.
    m.item(x1 - 0.35, z0 + 0.9, 1.1, 0.5, 0, 0.7, DARK_WOOD, {}, Math.PI / 2);
    m.k.box(x1 - 0.35, z0 + 0.9, 1.1, 0.5, 0.7, 1.45, 0xffffff, { front: Tile.FishTank, back: Tile.FishTank, left: Tile.FishTank, right: Tile.FishTank }, Math.PI / 2);
  }
  if (o.lanterns) for (let x = x0 + 1; x < x1 - 0.6; x += 1.8) for (let z = z0 + 1; z < backZ; z += 2.2) m.lantern(x, z);
  // A waiter going to and fro.
  const aisle = cols >= 2 ? x0 + m.w / cols : (x0 + x1) / 2;
  if (m.d > 3.6 && m.chance(0.7)) m.add(aisle, z0 + 0.6, 0, 'walk', m.staff(...o.staff), 0, [aisle, Math.max(z0 + 1.2, backZ - 0.3)]);
}

const LAYOUTS: Record<ShopKind, Layout> = {
  convenience: (m) => retail(m, { wall: Tile.ShelfSnacks, fridges: true, middle: Tile.ShelfSnacks, staff: ['shopGirl', 'collegeBoy', 'youngMan'] }),
  idle: (m) => retail(m, { wall: Tile.ShelfSnacks, fridges: true, middle: Tile.ShelfSnacks, staff: ['pajamaUncle', 'bellyUncle'], act: 'sleep' }),
  snacks: (m) => retail(m, { wall: Tile.ShelfSnacks, back: Tile.Jars, middle: 'bins', staff: ['shopGirl', 'auntie'] }),
  pharmacy: (m) => retail(m, { wall: Tile.ShelfMedicine, middle: Tile.ShelfMedicine, staff: ['doctor', 'nurse'], till: 'back' }),
  wine: (m) => {
    retail(m, { wall: Tile.Jars, staff: ['boss', 'teaUncle'], till: 'back', shelfH: 1.7 });
    for (let i = 0; i < 3; i++) m.k.cyl(m.x0 + 0.9 + i * 0.75, m.z0 + 1.2, 0.3, 0, 0.8, 0x5a321a, 10, Tile.White, 0.22);
    m.solid(m.x0 + 1.65, m.z0 + 1.2, 2.3, 0.7);
  },
  teashop: (m) => {
    retail(m, { wall: Tile.ShelfTea, staff: ['qipaoLady', 'teaUncle'], till: 'back', shelfH: 1.8 });
    if (m.w > 3.8 && m.d > 3.6) {
      // A tasting table: the owner pours, a customer sips.
      const x = (m.x0 + m.x1) / 2, z = m.z0 + 1.6;
      m.table(x, z, 1.3, 0.75, DARK_WOOD, Tile.White, 0.72);
      m.k.cyl(x, z, 0.08, 0.72, 0.82, 0x6a3a1a, 8);
      m.chair(x - 0.95, z, Math.PI / 2, DARK_WOOD);
      m.chair(x + 0.95, z, -Math.PI / 2, DARK_WOOD);
      m.add(x + 0.95, z, -Math.PI / 2, 'drink', m.staff('qipaoLady', 'teaUncle'), 0.46);
      if (m.chance(0.7)) m.add(x - 0.95, z, Math.PI / 2, 'drink', m.customer(), 0.46);
    }
  },
  books: (m) => retail(m, { wall: Tile.ShelfBooks, back: Tile.ShelfBooks, middle: 'table', staff: ['middleMan', 'collegeGirl', 'artStudent'], till: 'back', shelfH: 2.1, act: 'counter' }),
  hardware: (m) => {
    retail(m, { wall: Tile.Pegboard, back: Tile.ShelfParcels, staff: ['grandpa', 'boss', 'bellyUncle'], till: 'back', act: 'sit' });
    for (let i = 0; i < 4; i++) m.item(m.between(m.x0 + 0.7, m.x1 - 0.7), m.between(m.z0 + 0.8, m.z1 - 2), 0.5, 0.4, 0, 0.35 + m.r() * 0.3, 0xb48a5a);
  },
  parcel: (m) => retail(m, { wall: Tile.ShelfParcels, middle: Tile.ShelfParcels, staff: ['courier'], shelfH: 1.9 }),
  adult: (m) => retail(m, { wall: Tile.ShelfSnacks, back: Tile.ShelfMedicine, middle: Tile.ShelfSnacks, staff: ['middleMan', 'pajamaUncle'], act: 'sleep' }),
  market: (m) => retail(m, { wall: Tile.Fruit, back: Tile.Fruit, middle: 'crates', staff: ['auntie', 'boss', 'bellyUncle'], shelfH: 1.0 }),
  florist: (m) => retail(m, { wall: Tile.Flowers, back: Tile.Flowers, middle: 'buckets', staff: ['collegeGirl', 'flowerGranny', 'artStudent'], till: 'back', shelfH: 0.9 }),

  bakery: (m) => {
    cases(m, { back: Tile.ShelfBread, top: Tile.ShelfBread, staff: ['shopGirl', 'barista', 'auntie'] });
    // A table of loose cakes by the door, and gift boxes (礼盒) stacked for visitors.
    if (m.d > 4.2 && m.w > 3.8) {
      const x = (m.x0 + m.x1) / 2 - 0.5, z = m.z0 + 1.3;
      m.table(x, z, 1.4, 0.8, LIGHT_WOOD, [Tile.ShelfBread, 1, 0.5], 0.8);
      for (let i = 0; i < 4; i++) m.k.box(m.x0 + 0.45, m.z0 + 0.6 + i * 0.45, 0.5, 0.36, 0, 0.3 + (i % 3) * 0.18, i % 2 ? 0xc8281a : 0xd6aa4a);
      if (m.chance(0.6)) m.add(x + 0.95, z, -Math.PI / 2, 'browse', m.customer());
    }
  },
  deli: (m) => cases(m, { back: Tile.Deli, top: Tile.Deli, staff: ['auntie', 'chef', 'bellyUncle'], at: 'front', act: 'cook', ducks: true }),
  jewelry: (m) => {
    const { x0, x1, z0, z1 } = m;
    m.k.panel('back', x0 + 0.3, x1 - 0.3, 0.2, Math.min(m.h - 0.1, 2.6), z1 - 0.02, 0xffffff, [Tile.GoldWall, Math.max(1, Math.round((m.w - 0.6) / 2.2)), 1]);
    // A U of cases: down both sides and across the back.
    const len = m.d - 1.6;
    if (len > 0.8) {
      m.showcase(x0 + 0.95, z0 + 0.8 + len / 2, len, 0.6, -Math.PI / 2, Tile.GoldCase);
      m.showcase(x1 - 0.95, z0 + 0.8 + len / 2, len, 0.6, Math.PI / 2, Tile.GoldCase);
      m.add(x0 + 0.4, z0 + 0.8 + len / 2, Math.PI / 2, 'counter', m.staff('shopGirl', 'qipaoLady'));
      m.add(x1 - 0.4, z0 + 0.8 + len * 0.3, -Math.PI / 2, 'counter', m.staff('shopGirl', 'careerWoman'));
      const n = m.count(1, 3);
      for (let i = 0; i < n; i++) {
        const side = i % 2 ? 1 : -1;
        m.add(side < 0 ? x0 + 1.6 : x1 - 1.6, z0 + 1 + m.r() * len * 0.8, side < 0 ? -Math.PI / 2 : Math.PI / 2, 'browse', m.customer());
      }
    }
    m.add((x0 + x1) / 2 + (m.chance(0.5) ? -1 : 1) * Math.min(1.2, m.w / 2 - 0.6), z0 + 0.45, Math.PI, 'stand', lookOf('guard'));
  },
  electronics: (m) => {
    const { x0, x1, z0, z1 } = m;
    for (const wall of ['left', 'right'] as const) m.k.panel(wall, z0 + 0.4, z1 - 0.4, 0.3, Math.min(m.h - 0.1, 2.4), wall === 'left' ? x0 + 0.02 : x1 - 0.02, 0xffffff, [Tile.PhonePoster, Math.max(1, Math.round((m.d - 0.8) / 2)), 1]);
    m.counter((x0 + x1) / 2, z1 - 1.0, Math.min(2.4, m.w - 1.2), 0.55, 0, Tile.CounterWood, WHITE);
    m.add((x0 + x1) / 2, z1 - 0.5, Math.PI, 'counter', m.staff('youngMan', 'coder', 'shopGirl'));
    const tables = m.d > 4.2 && m.w > 3.6 ? (m.w > 6 ? 2 : 1) : 0;
    for (let i = 0; i < tables; i++) {
      const x = tables === 1 ? (x0 + x1) / 2 : x0 + m.w * (0.3 + i * 0.4), z = z0 + 1.6;
      m.table(x, z, 1.0, 1.4, LIGHT_WOOD, Tile.PhoneCase, 0.9);
      if (m.chance(0.7)) m.add(x + 0.85, z + m.between(-0.4, 0.4), -Math.PI / 2, 'browse', m.customer());
    }
    if (m.chance(0.5)) m.add((x0 + x1) / 2 + 0.3, z1 - 1.65, 0, 'stand', m.customer());
  },
  optician: (m) => {
    const { x0, x1, z0, z1 } = m;
    for (const wall of ['left', 'right'] as const) m.wallShelf(wall, z0 + 0.4, z1 - 0.2, 0.2, 2.0, Tile.Glasses, 0xe8dcc6);
    m.showcase((x0 + x1) / 2, z0 + 1.4, Math.min(1.6, m.w - 1.6), 0.55, 0, Tile.Glasses);
    m.chair((x0 + x1) / 2, z1 - 0.7, Math.PI, 0x2a4a6a);
    m.k.box((x0 + x1) / 2 + 0.6, z1 - 0.7, 0.3, 0.3, 0, 1.35, BLACK);
    m.add((x0 + x1) / 2, z1 - 0.7, Math.PI, 'sit', m.customer(), 0.46);
    m.add((x0 + x1) / 2 + 0.75, z1 - 1.25, -Math.PI / 4, 'stand', lookOf('doctor'));
    if (m.chance(0.6)) m.add((x0 + x1) / 2 - 0.4, z0 + 0.8, 0, 'browse', m.customer());
  },

  noodle: (m) => eatery(m, { tables: 'square', back: 'kitchen', menu: Tile.MenuNoodle, staff: ['auntie', 'shopGirl'], cook: ['chef', 'chef', 'bellyUncle'], condiments: true }),
  restaurant: (m) => eatery(m, { tables: m.w > 4.6 && m.d > 4.6 ? 'round' : 'square', seat: 'chair', back: m.d > 6 ? 'kitchen' : 'none', menu: Tile.MenuRed, staff: ['qipaoLady', 'shopGirl'], color: DARK_WOOD, cloth: m.chance(0.5) ? 0xf4f1ea : 0xb8231c, lanterns: m.trad, tank: true }),
  hotpot: (m) => eatery(m, { tables: 'hotpot', back: 'none', staff: ['shopGirl', 'youngMan'], color: 0x3a2a24 }),
  bbq: (m) => {
    const { o0, z0 } = m;
    // The grill out front, smoking at the street.
    const len = Math.min(1.8, m.o1 - o0 - 1.2);
    if (len > 0.8) {
      m.item(o0 + 0.25 + len / 2, z0 + 0.45, len, 0.5, 0, 0.88, 0x3a3a3a);
      m.k.box(o0 + 0.25 + len / 2, z0 + 0.45, len - 0.1, 0.4, 0.88, 0.9, 0xff5a1a);
      for (let x = o0 + 0.4; x < o0 + 0.15 + len; x += 0.12) m.k.box(x, z0 + 0.45, 0.02, 0.42, 0.9, 0.93, 0x8a5a2a);
      m.add(o0 + 0.25 + len / 2, z0 + 1.05, Math.PI, 'cook', m.staff('bellyUncle', 'boss', 'chef'));
    }
    eatery(m, { tables: 'low', back: 'none', staff: ['youngMan', 'auntie'] });
  },
  fastfood: (m) => eatery(m, { tables: 'small', back: 'counter', menu: Tile.MenuFast, staff: ['shopGirl', 'collegeBoy', 'collegeGirl'], seat: 'chair', color: 0xd8322b, act: 'eat' }),
  cafe: (m) => {
    eatery(m, { tables: 'small', back: 'counter', menu: Tile.MenuCafe, staff: ['barista'], seat: 'chair', color: LIGHT_WOOD, act: m.chance(0.5) ? 'type' : 'drink' });
    // An espresso machine on the counter.
    m.k.box(m.x0 + 0.9, m.z1 - 1.4, 0.55, 0.4, 1.0, 1.42, STEEL);
    if (m.chance(0.6)) m.plant(m.x1 - 0.35, m.z0 + 0.45, 0.9);
  },
  teadrink: (m) => {
    const { x0, x1, z0, z1 } = m;
    // Ordered over a counter at the front of the shop, made at the back.
    if (m.h > 2.2) m.k.panel('back', x0 + 0.3, x1 - 0.3, 1.5, Math.min(m.h - 0.1, 2.5), z1 - 0.02, 0xffffff, [Tile.MenuTea, Math.max(1, Math.round((m.w - 0.6) / 2.2)), 1]);
    m.wallShelf('back', x0 + 0.1, x1 - 0.1, 0.55, 0.95, Tile.CounterWood, STEEL);
    for (let x = x0 + 0.4; x < x1 - 0.4; x += 0.6) m.k.box(x, z1 - 0.3, 0.3, 0.3, 0.95, 1.3, m.chance(0.5) ? STEEL : WHITE);
    const cz = Math.min(z0 + 0.8, z1 - 1.6);
    // The counter across the front, but for the way in from a door: then on the wider side of it (R43).
    let ca = x0 + 0.9, cb = x1 - 0.1;
    for (const [g0, g1] of m.doors) {
      const l0 = (g0 + g1) / 2 - DOOR_LANE.half - 0.1, l1 = (g0 + g1) / 2 + DOOR_LANE.half + 0.1;
      if (cb <= l0 || ca >= l1) continue;
      if (l0 - ca >= cb - l1) cb = l0; else ca = l1;
    }
    if (cb - ca >= 0.9) {
      m.counter((ca + cb) / 2, cz, cb - ca, 0.55, 0, Tile.MenuTea, WHITE);
      m.register(Math.max(ca + 0.3, cb - 0.9), 1.0, cz, Math.PI);
      m.add(Math.max(ca + 0.3, cb - 0.9), cz + 0.6, Math.PI, 'counter', m.staff('barista', 'shopGirl', 'collegeGirl'));
    }
    if (m.w > 3.6) m.add(m.between(x0 + 0.5, x1 - 1.6), z1 - 0.75, 0, 'cook', m.staff('barista', 'shopGirl', 'collegeBoy'));
    const n = m.count(1, 4);
    for (let i = 0; i < n; i++) m.add(m.between(x0 + 0.4, x1 - 0.4), cz - 0.6 - (i % 2) * 0.55 - m.r() * 0.2, 0, i === 0 ? 'stand' : 'browse', m.customer());
  },
  bar: (m) => {
    const { x0, x1, z0, z1 } = m;
    // Bar along the left wall, bottles behind it.
    m.k.panel('left', z0 + 0.6, z1 - 0.2, 0.9, Math.min(m.h - 0.1, 2.4), x0 + 0.02, 0xffffff, [Tile.Bottles, Math.max(1, Math.round((m.d - 0.8) / 1.6)), 1]);
    const len = m.d - 1.4;
    m.counter(x0 + 1.0, z0 + 0.9 + len / 2, len, 0.55, -Math.PI / 2, Tile.CounterWood, DARK_WOOD, 1.08);
    m.add(x0 + 0.45, z0 + 1 + len * m.r(), Math.PI / 2, 'counter', m.staff('youngMan', 'singer', 'influencer'));
    for (let z = z0 + 1.1; z < z0 + 0.9 + len; z += 0.7) {
      m.stool(x0 + 1.6, z, BLACK, 0.74);
      if (m.chance(0.25 + m.busy * 0.4)) m.add(x0 + 1.6, z, -Math.PI / 2, 'drink', m.customer(), 0.74);
    }
    if (m.w > 4.2) {
      for (let z = z0 + 1.2; z < z1 - 0.8; z += 1.7) {
        m.table(x1 - 0.8, z, 0.6, 0.6, DARK_WOOD, Tile.White, 1.05);
        for (const s of [-1, 1]) {
          m.stool(x1 - 0.8 + s * 0.5, z, BLACK, 0.74);
          if (m.chance(0.4)) m.add(x1 - 0.8 + s * 0.5, z, s < 0 ? Math.PI / 2 : -Math.PI / 2, 'drink', m.customer(), 0.74);
        }
      }
    }
  },
  teahouse: (m) => eatery(m, { tables: 'tea', back: 'stage', staff: ['auntie', 'teaUncle'], lanterns: m.trad }),

  clothing: (m) => {
    const { x0, x1, z0, z1 } = m;
    const reps = (len: number) => Math.max(1, Math.round(len / 2.2));
    m.k.panel('back', x0, x1, 0, m.h, z1 - 0.02, 0xffffff, [Tile.Clothes, reps(m.w), 1]);
    for (const wall of ['left', 'right'] as const) m.k.panel(wall, z0 + 0.3, z1, 0, m.h, wall === 'left' ? x0 + 0.02 : x1 - 0.02, 0xffffff, [Tile.Clothes, reps(m.d), 1]);
    if (m.w > 3.6) for (let x = x0 + m.w / 3; x < x1 - 0.8; x += m.w / 3) m.rack(x, z0 + 1.5, z1 - 1.0);
    const mc = [0x2b3a5a, 0xc9a46a, 0x8a2b2b, 0xe9e6dc];
    m.mannequin(m.o0 + 0.5, z0 + 0.6, Math.PI, mc[Math.floor(m.r() * 4)]);
    if (m.o1 - m.o0 > 3) m.mannequin(m.o1 - 0.5, z0 + 0.6, Math.PI, mc[Math.floor(m.r() * 4)]);
    // Fitting room in the back corner.
    if (m.d > 3.6) m.item(x1 - 0.6, z1 - 0.6, 1.0, 1.0, 0, 2.0, 0x8a6a8a, {});
    m.add(x0 + 0.7, z1 - 0.9, Math.PI * 0.8, 'stand', m.staff('shopGirl', 'influencer'));
    const n = m.count(1, 3);
    for (let i = 0; i < n; i++) m.add(m.between(x0 + 0.6, x1 - 0.6), m.between(z0 + 1.2, z1 - 1.2), m.r() * Math.PI * 2, 'browse', m.customer());
  },
  shoes: (m) => {
    const { x0, x1, z0, z1 } = m;
    m.wallShelf('back', x0 + 0.1, x1 - 0.1, 0.35, 2.1, Tile.Shoes);
    m.wallShelf('left', z0 + 0.4, z1 - 0.4, 0.35, 2.1, Tile.Shoes);
    m.wallShelf('right', z0 + 0.4, z1 - 0.4, 0.35, 2.1, Tile.Shoes);
    if (m.w > 3.4 && m.d > 3.4) {
      const x = (x0 + x1) / 2, z = (z0 + z1) / 2;
      m.item(x, z, 1.6, 0.5, 0, 0.42, 0x3a3a3a, {});
      if (m.chance(0.7)) m.add(x - 0.4, z - 0.15, Math.PI, 'sit', m.customer(), 0.42);
      if (m.chance(0.5)) m.add(x + 0.45, z + 0.15, 0, 'sit', m.customer(), 0.42);
    }
    m.add(x1 - 0.9, z1 - 0.9, Math.PI, 'stand', m.staff('youngMan', 'shopGirl'));
    if (m.chance(0.6)) m.add(x0 + 0.8, m.between(z0 + 1, z1 - 1), -Math.PI / 2, 'browse', m.customer());
  },
  silk: (m) => {
    const { x0, x1, z0, z1 } = m;
    m.wallShelf('left', z0 + 0.4, z1 - 0.2, 0.42, 2.0, Tile.Silk, DARK_WOOD);
    m.wallShelf('back', x0 + 0.5, x1 - 0.1, 0.42, 2.0, Tile.Silk, DARK_WOOD);
    // Embroidery frames (绣绷), a woman stitching at each.
    const n = m.d > 4 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const x = x1 - 1.1, z = z0 + 1.3 + i * 1.6;
      if (z > z1 - 0.8) break;
      m.table(x, z, 1.1, 0.7, LIGHT_WOOD, Tile.Silk, 0.75);
      m.stool(x, z + 0.6, DARK_WOOD);
      m.add(x, z + 0.6, Math.PI, 'sew', m.staff('boatwoman', 'qipaoLady', 'auntie'), 0.46);
    }
    m.mannequin(x0 + 1.2, z0 + 0.7, Math.PI, 0xb8231c);
    if (m.chance(0.6)) m.add(x0 + 1.0, m.between(z0 + 1.5, z1 - 1), -Math.PI / 2, 'browse', m.customer());
  },
  fans: (m) => {
    const { x0, x1, z0, z1 } = m;
    for (const wall of ['left', 'right'] as const) m.k.panel(wall, z0 + 0.4, z1, 0.4, Math.min(m.h - 0.1, 2.5), wall === 'left' ? x0 + 0.02 : x1 - 0.02, 0xffffff, [Tile.Fans, Math.max(1, Math.round(m.d / 2)), 1]);
    m.k.panel('back', x0, x1, 0.4, Math.min(m.h - 0.1, 2.5), z1 - 0.02, 0xffffff, [Tile.Fans, Math.max(1, Math.round(m.w / 2)), 1]);
    const x = (x0 + x1) / 2, z = z1 - 1.0;
    m.table(x, z, 1.4, 0.7, DARK_WOOD, Tile.Fans, 0.78);
    m.chair(x, z + 0.55, Math.PI, DARK_WOOD);
    m.add(x, z + 0.55, Math.PI, 'paint', m.staff('grandpa', 'artStudent', 'cadre'), 0.46);
    if (m.chance(0.7)) m.add(m.between(x0 + 0.6, x1 - 0.6), z0 + 1.2, m.chance(0.5) ? -Math.PI / 2 : Math.PI / 2, 'browse', m.customer());
  },
  art: (m) => {
    const { x0, x1, z0, z1 } = m;
    for (const wall of ['left', 'right'] as const) m.k.panel(wall, z0 + 0.4, z1, 0.3, Math.min(m.h - 0.1, 2.6), wall === 'left' ? x0 + 0.02 : x1 - 0.02, 0xffffff, [Tile.Scrolls, Math.max(1, Math.round(m.d / 2)), 1]);
    m.k.panel('back', x0, x1, 0.3, Math.min(m.h - 0.1, 2.6), z1 - 0.02, 0xffffff, [Tile.Scrolls, Math.max(1, Math.round(m.w / 2)), 1]);
    // The big painting table (画案) and the master at it.
    const x = (x0 + x1) / 2, z = z1 - 1.1;
    m.table(x, z, Math.min(2.0, m.w - 1.4), 0.85, DARK_WOOD, Tile.WallPaper, 0.8);
    m.k.cyl(x + 0.7, z, 0.06, 0.8, 0.98, 0x3a3a3a, 6);
    m.chair(x, z + 0.65, Math.PI, DARK_WOOD);
    m.add(x, z + 0.65, Math.PI, 'paint', m.staff('cadre', 'grandpa', 'artStudent'), 0.46);
    // Vases and carvings on stands.
    for (let i = 0; i < 2; i++) {
      const vx = i ? x1 - 0.5 : x0 + 0.5, vz = z0 + 0.9;
      m.item(vx, vz, 0.4, 0.4, 0, 0.8, DARK_WOOD);
      m.k.cyl(vx, vz, 0.14, 0.8, 1.2, i ? 0x2a5aa8 : 0xe8e2d0, 8, Tile.White, 0.08);
    }
    if (m.chance(0.7)) m.add(m.between(x0 + 0.8, x1 - 0.8), m.between(z0 + 1.2, z1 - 2), m.chance(0.5) ? -Math.PI / 2 : Math.PI / 2, 'browse', m.customer());
  },
  laundry: (m) => {
    const { x0, x1, z0, z1 } = m;
    m.rack(x0 + 0.5, z0 + 0.5, z1 - 0.3);
    m.counter((x0 + x1) / 2 + 0.4, z0 + 1.4, Math.min(2, m.w - 1.6), 0.55, 0);
    m.add((x0 + x1) / 2 + 0.4, z0 + 2.0, Math.PI, 'counter', m.staff('auntie'));
    for (let x = x1 - 0.5; x > x0 + 1.4; x -= 0.75) m.item(x, z1 - 0.4, 0.65, 0.65, 0, 0.9, WHITE, { front: Tile.GlassCase });
    if (m.chance(0.5)) m.add((x0 + x1) / 2 + 0.4, z0 + 0.8, 0, 'stand', m.customer());
  },

  salon: (m) => {
    const { x0, x1, z0, z1 } = m;
    // Mirrors and chairs down the left wall, a sofa for those waiting on the right.
    const n = Math.max(1, Math.floor((m.d - 1.2) / 1.25));
    for (let i = 0; i < n; i++) {
      const z = z0 + 1.0 + i * 1.25;
      m.k.panel('left', z - 0.55, z + 0.55, 0, Math.min(m.h - 0.1, 2.3), x0 + 0.02, 0xffffff, Tile.Mirror);
      m.k.box(x0 + 0.18, z, 0.3, 0.9, 0.75, 0.8, WHITE, {}, 0);
      m.k.box(x0 + 0.95, z, 0.5, 0.55, 0.3, 0.5, BLACK, {}, 0);
      m.k.box(x0 + 1.2, z, 0.1, 0.55, 0.5, 1.15, BLACK, {}, 0);
      m.k.cyl(x0 + 0.95, z, 0.05, 0, 0.3, STEEL, 6);
      m.solid(x0 + 0.95, z, 0.6, 0.6);
      if (m.chance(0.45 + m.busy * 0.4)) {
        m.add(x0 + 0.95, z, -Math.PI / 2, 'sit', m.customer(), 0.5);
        m.add(x0 + 1.55, z + 0.1, -Math.PI / 2, 'cut', m.staff('collegeBoy', 'youngMan', 'influencer'));
      }
    }
    if (m.w > 3.6) {
      m.sofa(x1 - 0.45, z0 + 1.3, 1.6, -Math.PI / 2, 0x2a2a2a);
      if (m.chance(0.6)) m.add(x1 - 0.5, z0 + 1.1, -Math.PI / 2, 'sit', m.customer(), 0.42);
      // Products for sale, and the till at the back.
      if (m.d > 3.6) m.wallShelf('right', z0 + 2.3, z1 - 1.2, 0.3, 1.7, Tile.ShelfMedicine);
      m.counter(x1 - 0.75, z1 - 0.55, 1.1, 0.5, 0, Tile.CounterWood, WHITE);
      m.plant(x0 + 1.6, z1 - 0.4, 0.9);
    }
  },
  nails: (m) => {
    const { x0, x1, z0, z1 } = m;
    m.wallShelf('back', x0 + 0.1, x1 - 0.1, 0.25, 1.8, Tile.ShelfMedicine, 0xf8e0e8);
    for (let z = z0 + 1.0; z < z1 - 0.8; z += 1.6) {
      const x = (x0 + x1) / 2;
      m.table(x, z, 1.1, 0.45, WHITE, Tile.White, 0.72);
      m.chair(x, z - 0.55, 0, 0xe8a0b8);
      m.chair(x, z + 0.55, Math.PI, WHITE);
      m.add(x, z + 0.55, Math.PI, 'type', m.staff('shopGirl', 'influencer'), 0.46);
      if (m.chance(0.6)) m.add(x, z - 0.55, 0, 'type', m.customer(), 0.46);
    }
  },
  massage: (m) => {
    const { x0, x1, z0, z1 } = m;
    // Beds for 推拿 (the blind masseurs' shops, the health-care ones); reclining chairs for foot massage.
    const beds = m.s.look?.trade === '盲人按摩' || m.s.look?.trade === '养生·理疗' || /推拿|按摩/.test(m.s.name ?? '');
    // Down the left wall, and the right too when the room is wide enough (the till by the door then).
    const sides = m.w > 4.6 ? [1, -1] : [1];
    for (const side of sides) {
      const wx = side > 0 ? x0 : x1, rot = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      const start = side > 0 ? z0 + 0.9 : z0 + 2.0;
      for (let z = start; z < z1 - 0.6; z += 1.3) {
        if (beds) {
          m.item(wx + side * 1.1, z, 1.9, 0.7, 0, 0.62, 0xe8e2d8, {}, 0);
          m.k.box(wx + side * 0.35, z, 0.3, 0.5, 0.62, 0.7, WHITE);
          if (m.chance(0.5 + m.busy * 0.3)) {
            m.add(wx + side * 1.95, z, rot, 'lie', m.customer(), 0.62);
            m.add(wx + side * 1.0, z + 0.62, Math.PI, 'knead', m.staff('auntie', 'gymGuy', 'bellyUncle'));
          }
        } else {
          // Foot spa recliners in a row, a basin and a stool before each.
          m.sofa(wx + side * 0.5, z, 0.9, rot, 0x7a3a2a);
          m.k.cyl(wx + side * 1.35, z, 0.2, 0, 0.3, 0x8a5a3a, 8);
          m.stool(wx + side * 1.75, z, 0x5a3a2a, 0.38);
          if (m.chance(0.5 + m.busy * 0.3)) {
            m.add(wx + side * 0.5, z, rot, 'recline', m.customer(), 0.42);
            m.add(wx + side * 1.75, z, -rot, 'massage', m.staff('auntie', 'worker'), 0.38);
          }
        }
      }
    }
    m.counter(x1 - 0.7, z0 + 1.0, 1.0, 0.5, Math.PI / 2);
    m.add(x1 - 0.3, z0 + 1.0, -Math.PI / 2, 'counter', m.staff('fashionAuntie', 'crossdresser', 'shopGirl'));
  },
  clinic: (m) => {
    const { x0, x1, z0, z1 } = m;
    m.k.panel('back', x0 + 0.4, x1 - 0.4, 0.3, Math.min(m.h - 0.1, 2.4), z1 - 0.02, 0xffffff, [Tile.ClinicWall, Math.max(1, Math.round((m.w - 0.8) / 2.2)), 1]);
    const z = z1 - 1.5;
    // (Out of the way in from the door: R43.)
    const x = [(x0 + x1) / 2, x0 + 0.9, x1 - 1.4].find((cx) => !m.inDoorway(cx, z, 0.45, 0.95)) ?? (x0 + x1) / 2;
    // The dental chair, the patient laid back in it.
    m.item(x, z, 0.65, 1.7, 0.3, 0.62, 0x5ab0d8, {});
    m.k.cyl(x, z, 0.12, 0, 0.3, WHITE, 8);
    m.k.box(x + 0.55, z - 0.6, 0.08, 0.08, 0, 1.9, WHITE);
    m.add(x, z - 0.8, Math.PI, 'lie', m.customer(), 0.62);
    m.add(x + 0.65, z + 0.1, -Math.PI / 2, 'cut', lookOf('doctor'));
    if (m.w > 3.4) m.add(x - 0.75, z - 0.2, Math.PI / 2, 'stand', lookOf('nurse'));
    m.item(x0 + 0.35, z1 - 0.8, 0.6, 0.5, 0, 0.9, WHITE, { front: Tile.ShelfMedicine }, -Math.PI / 2);
    for (let i = 0; i < 3; i++) m.chair(x1 - 0.4, z0 + 0.7 + i * 0.5, -Math.PI / 2, 0x5ab0d8);
    if (m.chance(0.5)) m.add(x1 - 0.4, z0 + 0.7, -Math.PI / 2, 'sit', m.customer(), 0.46);
  },
  bank: (m) => {
    const { x0, x1, z0, z1 } = m;
    const cz = z1 - 1.5;
    m.k.panel('back', x0 + 0.3, x1 - 0.3, 1.4, Math.min(m.h - 0.1, 2.6), z1 - 0.02, 0xffffff, [Tile.BankWall, Math.max(1, Math.round((m.w - 0.6) / 2.4)), 1]);
    m.counter((x0 + x1) / 2, cz, m.w - 0.3, 0.6, 0, Tile.CounterWood, 0xd8d4cc, 1.05);
    // Glass partitions over the counter, a teller at each window.
    const windows = Math.max(1, Math.floor((m.w - 0.3) / 1.4));
    for (let i = 0; i <= windows; i++) m.k.box(x0 + 0.15 + ((m.w - 0.3) / windows) * i, cz, 0.04, 0.05, 1.05, Math.min(m.h - 0.2, 2.2), STEEL);
    m.k.box((x0 + x1) / 2, cz, m.w - 0.3, 0.05, Math.min(m.h - 0.25, 2.15), Math.min(m.h - 0.2, 2.2), STEEL);
    for (let i = 0; i < windows; i++) {
      const x = x0 + 0.15 + ((m.w - 0.3) / windows) * (i + 0.5);
      m.chair(x, cz + 0.65, Math.PI, BLACK);
      m.add(x, cz + 0.65, Math.PI, 'type', m.staff('careerWoman', 'officeMan', 'officeWoman'), 0.46);
      if (m.chance(0.5)) m.add(x, cz - 0.55, 0, 'stand', m.customer());
    }
    // Waiting seats, an ATM by the door, the guard.
    if (m.d > 4.2) for (let x = x0 + 0.6; x < x1 - 0.6; x += 0.55) {
      m.chair(x, cz - 1.6, 0, 0x2a5a9a);
      if (m.chance(0.2 + m.busy * 0.3)) m.add(x, cz - 1.6, 0, 'sit', m.customer(), 0.46);
    }
    m.item(x0 + 0.35, z0 + 0.6, 0.7, 0.55, 0, 1.6, 0x9aa4a8, { front: [Tile.Screen, 1, 1] }, -Math.PI / 2);
    m.add(x1 - 0.5, z0 + 0.5, -Math.PI * 0.75, 'stand', lookOf('guard'));
  },
  office: (m) => {
    const { x0, x1, z0, z1 } = m;
    const pawn = m.s.look?.trade === '典当·回收' || /典当/.test(m.s.name ?? '');
    const estate = m.s.look?.trade === '房产中介' || /地产/.test(m.s.name ?? '');
    for (const wall of ['left', 'right'] as const) m.k.panel(wall, z0 + 0.4, z1 - 0.4, 0.9, Math.min(m.h - 0.1, 2.3), wall === 'left' ? x0 + 0.02 : x1 - 0.02, 0xffffff, [pawn ? Tile.WallRed : estate ? Tile.Listings : Tile.Scrolls, Math.max(1, Math.round((m.d - 0.8) / 2)), 1]);
    if (pawn) {
      // A high counter behind bars.
      m.counter((x0 + x1) / 2, z1 - 1.3, m.w - 0.6, 0.6, 0, Tile.CounterWood, DARK_WOOD, 1.3);
      for (let x = x0 + 0.4; x < x1 - 0.3; x += 0.15) m.k.box(x, z1 - 1.3, 0.02, 0.02, 1.3, 2.1, 0x8a7a4a);
      m.add((x0 + x1) / 2, z1 - 0.7, Math.PI, 'counter', m.staff('boss', 'middleMan'));
      if (m.chance(0.6)) m.add((x0 + x1) / 2 + 0.3, z1 - 1.95, 0, 'stand', m.customer());
      return;
    }
    const desks = Math.max(1, Math.min(3, Math.floor((m.d - 1) / 1.6)));
    for (let i = 0; i < desks; i++) {
      const z = z0 + 1.2 + i * 1.6, x = (x0 + x1) / 2 + (i % 2 ? 0.6 : -0.6) * (m.w > 4 ? 1 : 0);
      m.table(x, z, 1.3, 0.7, WHITE, Tile.White, 0.75);
      m.monitor(x - 0.3, 0.75, z + 0.15, Math.PI);
      m.chair(x, z + 0.6, Math.PI, BLACK);
      m.add(x, z + 0.6, Math.PI, 'type', m.staff('suitMan', 'officeWoman', 'careerWoman', 'officeMan'), 0.46);
      m.chair(x, z - 0.6, 0, 0x6a6a6a);
      if (m.chance(0.5)) m.add(x, z - 0.6, 0, 'sit', m.customer(), 0.46);
    }
  },
  classroom: (m) => {
    const { x0, x1, z0, z1 } = m;
    m.k.panel('back', x0 + 0.4, x1 - 0.4, 0.8, Math.min(m.h - 0.15, 2.3), z1 - 0.02, 0xffffff, [Tile.Whiteboard, Math.max(1, Math.round((m.w - 0.8) / 2.2)), 1]);
    m.add((x0 + x1) / 2 + m.between(-0.8, 0.8), z1 - 0.6, Math.PI, 'teach', m.staff('careerWoman', 'officeMan', 'middleMan'));
    // Grown-up learners (考研、考证): no children in the town.
    const learners = ['collegeBoy', 'collegeGirl', 'coder', 'youngMan', 'officeWoman', 'careerWoman'];
    for (let z = z1 - 1.8; z > z0 + 0.6; z -= 1.2) {
      for (let x = x0 + 0.8; x < x1 - 0.5; x += 1.1) {
        m.table(x, z, 0.9, 0.5, LIGHT_WOOD, Tile.White, 0.72);
        m.chair(x, z - 0.45, 0, 0x2a5a9a);
        if (m.chance(0.75)) m.add(x, z - 0.45, 0, 'study', lookOf(learners[Math.floor(m.r() * learners.length)]), 0.46);
      }
    }
  },
  netcafe: (m) => {
    const { x0, x1, z0, z1 } = m;
    m.k.panel('back', x0, x1, 0.3, m.h - 0.05, z1 - 0.02, 0xffffff, [Tile.Neon, Math.max(1, Math.round(m.w / 2.4)), 1]);
    m.counter(x1 - 0.8, z0 + 0.9, 1.1, 0.5, Math.PI / 2, Tile.Neon);
    m.add(x1 - 0.35, z0 + 0.9, -Math.PI / 2, 'game', m.staff('youngMan', 'coder'));
    for (const side of [-1, 1]) {
      const x = side < 0 ? x0 + 0.35 : x1 - 0.35;
      for (let z = z0 + (side < 0 ? 0.9 : 2.0); z < z1 - 0.5; z += 0.85) {
        m.item(x, z, 0.8, 0.6, 0.72, 0.76, BLACK, {}, side < 0 ? -Math.PI / 2 : Math.PI / 2);
        m.monitor(x - side * 0.1, 0.76, z, side < 0 ? -Math.PI / 2 : Math.PI / 2);
        m.chair(x - side * 0.65, z, side < 0 ? -Math.PI / 2 : Math.PI / 2, 0xc8281a);
        if (m.chance(0.45 + m.busy * 0.4)) m.add(x - side * 0.65, z, side < 0 ? -Math.PI / 2 : Math.PI / 2, 'game', m.customer(), 0.46);
      }
    }
  },
  ktv: (m) => {
    const { x0, x1, z0, z1 } = m;
    for (const wall of ['left', 'right'] as const) m.k.panel(wall, z0 + 0.3, z1, 0.2, m.h - 0.05, wall === 'left' ? x0 + 0.02 : x1 - 0.02, 0xffffff, [Tile.Neon, Math.max(1, Math.round(m.d / 2.4)), 1]);
    m.counter((x0 + x1) / 2, z1 - 1.0, Math.min(2.4, m.w - 1.2), 0.55, 0, Tile.Neon, BLACK);
    m.add((x0 + x1) / 2, z1 - 0.5, Math.PI, 'counter', m.staff('youngMan', 'influencer'));
    m.sofa(x0 + 0.45, (z0 + z1) / 2 - 0.4, Math.min(2.2, m.d - 1.8), Math.PI / 2, 0x5a2a7a);
    const n = m.count(0, 3);
    for (let i = 0; i < n; i++) m.add(x0 + 0.5, (z0 + z1) / 2 - 0.9 + i * 0.6, Math.PI / 2, 'sit', m.customer(), 0.42);
  },
  mahjong: (m) => {
    const { x0, x1, z0, z1 } = m;
    m.k.panel('back', x0 + 0.5, x1 - 0.5, 1.0, Math.min(m.h - 0.1, 2.4), z1 - 0.02, 0xffffff, Tile.Scrolls);
    const old = ['auntie', 'grandpa', 'danceAuntie', 'pajamaUncle', 'teaUncle', 'granny', 'cadre', 'fashionAuntie', 'bellyUncle', 'elderCouple'];
    const tables = m.w > 5.4 ? 2 : 1;
    for (let t = 0; t < tables; t++) {
      const x = tables === 1 ? (x0 + x1) / 2 : x0 + m.w * (0.27 + t * 0.46), z = Math.min((z0 + z1) / 2, z0 + 2.2);
      m.table(x, z, 0.95, 0.95, 0x3a3a3a, Tile.Mahjong, 0.78);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2, cx = x + Math.sin(a) * 0.78, cz = z + Math.cos(a) * 0.78;
        m.chair(cx, cz, a + Math.PI, WOOD);
        m.add(cx, cz, a + Math.PI, 'mahjong', lookOf(old[Math.floor(m.r() * old.length)]), 0.46);
      }
    }
  },
  gym: (m) => {
    const { x0, x1, z0, z1 } = m;
    m.k.panel('back', x0, x1, 0, m.h, z1 - 0.02, 0xffffff, [Tile.GymWall, Math.max(1, Math.round(m.w / 2.4)), 1]);
    // Treadmills facing the street, runners on them.
    for (let x = x0 + 0.6; x < x1 - 0.5; x += 1.1) {
      const z = z0 + 1.2;
      m.item(x, z, 0.75, 1.6, 0, 0.18, BLACK, {});
      // Two uprights and the console at the front end.
      for (const side of [-1, 1]) m.k.box(x + side * 0.33, z - 0.72, 0.05, 0.06, 0.18, 1.2, 0x3a3a3a);
      m.k.box(x, z - 0.74, 0.7, 0.14, 1.12, 1.32, 0x2a2a2a, { back: Tile.Screen });
      if (m.chance(0.6)) m.add(x, z + 0.1, Math.PI, 'run', lookOf(m.chance(0.5) ? 'runner' : 'gymGuy'), 0.18);
    }
    if (m.d > 4) {
      m.item((x0 + x1) / 2, z1 - 1.0, 1.4, 0.4, 0, 0.45, BLACK, {});
      m.add((x0 + x1) / 2 + 0.3, z1 - 1.6, 0, 'lift', lookOf('gymGuy'));
    }
  },
  photo: (m) => {
    const { x0, x1, z0, z1 } = m;
    m.k.panel('back', x0 + 0.4, x1 - 0.4, 0, m.h - 0.1, z1 - 0.02, 0xffffff, m.chance(0.5) ? Tile.StageScreen : Tile.Neon);
    const x = (x0 + x1) / 2;
    m.add(x, z1 - 0.8, Math.PI, 'pose', lookOf(m.chance(0.6) ? 'hanfuGirl' : 'influencer'));
    if (m.d > 3) {
      m.k.box(x, z0 + 1.0, 0.25, 0.2, 1.3, 1.5, BLACK);
      for (const a of [0, 2.1, 4.2]) m.k.box(x + Math.sin(a) * 0.2, z0 + 1.0 + Math.cos(a) * 0.2, 0.03, 0.03, 0, 1.3, BLACK);
      m.add(x + 0.35, z0 + 1.3, 0, 'photo', lookOf('photographer'));
    }
    for (const side of [-1, 1]) {
      const lx = x + side * Math.min(1.6, m.w / 2 - 0.4), lz = z1 - 1.6;
      m.k.box(lx, lz, 0.03, 0.03, 0, 1.9, BLACK);
      m.k.box(lx, lz, 0.5, 0.5, 1.6, 2.1, WHITE);
    }
  },
  hotel: (m) => {
    const { x0, x1, z0, z1 } = m;
    m.k.panel('back', x0 + 0.3, x1 - 0.3, 0.9, Math.min(m.h - 0.1, 2.6), z1 - 0.02, 0xffffff, [Tile.HotelWall, Math.max(1, Math.round((m.w - 0.6) / 2.6)), 1]);
    m.counter((x0 + x1) / 2, z1 - 1.1, Math.min(2.6, m.w - 1.2), 0.6, 0, Tile.CounterWood, 0x3b2a1a, 1.05);
    m.add((x0 + x1) / 2 + m.between(-0.5, 0.5), z1 - 0.55, Math.PI, 'counter', m.staff('careerWoman', 'shopGirl', 'qipaoLady'));
    if (m.w > 3.8) {
      m.sofa(x0 + 0.45, z0 + 1.4, 1.6, Math.PI / 2, m.trad ? DARK_WOOD : 0x8a6a4a);
      m.table(x0 + 1.25, z0 + 1.4, 0.5, 0.8, DARK_WOOD, Tile.White, 0.42);
    }
    m.plant(x1 - 0.4, z0 + 0.5);
    if (m.chance(0.6)) {
      m.add((x0 + x1) / 2 + 0.2, z1 - 1.75, 0, 'stand', lookOf(m.chance(0.5) ? 'touristMan' : m.chance(0.5) ? 'foreigner' : 'touristWoman'));
      m.k.box((x0 + x1) / 2 + 0.65, z1 - 1.75, 0.35, 0.22, 0, 0.6, m.chance(0.5) ? 0x2a5a9a : 0xc8281a);
    }
  },
  lottery: (m) => {
    const { x0, x1, z0, z1 } = m;
    for (const wall of ['left', 'right'] as const) m.k.panel(wall, z0 + 0.4, z1 - 0.3, 1.0, Math.min(m.h - 0.1, 2.3), wall === 'left' ? x0 + 0.02 : x1 - 0.02, 0xffffff, [Tile.Lottery, Math.max(1, Math.round((m.d - 0.7) / 1.6)), 1]);
    m.counter((x0 + x1) / 2, z1 - 0.9, m.w - 1.0, 0.5, 0, Tile.CounterWood, WHITE);
    m.register((x0 + x1) / 2, 1.0, z1 - 0.9, Math.PI);
    m.add((x0 + x1) / 2, z1 - 0.45, Math.PI, 'counter', m.staff('bellyUncle', 'auntie'));
    const n = m.count(1, 3);
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      m.add(side < 0 ? x0 + 1.0 : x1 - 1.0, m.between(z0 + 0.8, z1 - 1.6), side < 0 ? -Math.PI / 2 : Math.PI / 2, 'watch', m.customer());
    }
  },
  fortune: (m) => {
    const { x0, x1, z0, z1 } = m;
    m.k.panel('back', x0 + 0.6, x1 - 0.6, 0.5, Math.min(m.h - 0.1, 2.3), z1 - 0.02, 0xffffff, Tile.Bagua);
    const x = (x0 + x1) / 2, z = Math.min(z1 - 1.2, z0 + 1.8);
    m.table(x, z, 0.9, 0.6, 0xe8c23a, Tile.Bagua, 0.76);
    m.chair(x, z + 0.55, Math.PI, DARK_WOOD);
    m.add(x, z + 0.55, Math.PI, 'sit', lookOf(m.chance(0.5) ? 'taichi' : 'grandpa'), 0.46);
    m.stool(x, z - 0.5, 0x5a6a7a);
    if (m.chance(0.7)) m.add(x, z - 0.5, 0, 'sit', m.customer(), 0.46);
  },
  pet: (m) => {
    const { x0, x1, z0, z1 } = m;
    for (const wall of ['left', 'back'] as const) {
      if (wall === 'left') m.k.panel('left', z0 + 0.4, z1, 0.2, Math.min(m.h - 0.1, 2.2), x0 + 0.02, 0xffffff, [Tile.PetWall, Math.max(1, Math.round(m.d / 1.8)), 1]);
      else m.k.panel('back', x0, x1, 0.2, Math.min(m.h - 0.1, 2.2), z1 - 0.02, 0xffffff, [Tile.PetWall, Math.max(1, Math.round(m.w / 1.8)), 1]);
    }
    m.wallShelf('right', z0 + 1.6, z1 - 0.3, 0.4, 1.8, Tile.ShelfSnacks);
    m.table((x0 + x1) / 2, z1 - 1.3, 1.2, 0.6, STEEL, Tile.White, 0.85);
    m.add((x0 + x1) / 2, z1 - 0.8, Math.PI, 'counter', m.staff('collegeGirl', 'shopGirl'));
    if (m.chance(0.7)) m.add(x0 + 1.0, m.between(z0 + 1, z1 - 1.5), -Math.PI / 2, 'browse', m.customer());
  },
};

/** A Kit that draws nothing: a layout tried out first, to see where its fittings and people stand. */
class DryKit extends Kit {
  override box(): void {}
  override cyl(): void {}
  override quad(): void {}
  override quadUV(): void {}
  override panel(): void {}
}
const DRY = new DryKit();
/** The way in from each door, kept clear of fittings and people: this far either side of the door's middle, this deep (ISSUES R43). */
const DOOR_LANE = { half: 0.42, deep: 1.3 };
/** Tries at a layout that leaves the doors' ways in clear. */
const LAYOUT_TRIES = 6;

/** True where a fitting or a person stands in the way in from a door (`doors`: [x0, x1] of each, shop-local). */
function blocksDoor(m: Room, doors: [number, number][]): boolean {
  for (const [g0, g1] of doors) {
    const c = (g0 + g1) / 2, x0 = c - DOOR_LANE.half, x1 = c + DOOR_LANE.half, z1 = WALL_T + DOOR_LANE.deep;
    for (const b of m.blocks) {
      const ca = Math.abs(Math.cos(b.ry)), sa = Math.abs(Math.sin(b.ry));
      const hx = (b.w * ca + b.d * sa) / 2, hz = (b.w * sa + b.d * ca) / 2;
      if (b.x + hx > x0 && b.x - hx < x1 && b.z - hz < z1) return true;
    }
    for (const o of m.people) if (o.x > x0 - 0.3 && o.x < x1 + 0.3 && o.z < z1 + 0.3) return true;
  }
  return false;
}

/**
 * Fits out one shop: furniture into `k`; returns who is in it and what's solid. With its doors given, a layout that
 * puts a counter, a shelf or a customer in the way in is drawn again with another throw of the dice (48 shops in
 * town couldn't be walked into: ISSUES R41 R43).
 */
export function furnish(k: Kit, s: Shop, floor: number, doors: [number, number][] = []): { people: Occupant[]; blocks: Block[] } {
  k.frame(s, floor);
  // Up the stairs (an old dance hall): nothing at street level but the stairs (shopfronts.ts).
  if (s.look?.door === 'stairs') return { people: [], blocks: [] };
  let seed = s.seed * 7 + 11;
  if (doors.length) {
    for (let t = 0; t < LAYOUT_TRIES; t++) {
      const trial = s.seed * 7 + 11 + t * 7919;
      const dry = new Room(s, DRY, mulberry(trial), floor);
      dry.doors = doors;
      LAYOUTS[s.kind](dry);
      if (!blocksDoor(dry, doors)) { seed = trial; break; }
    }
  }
  const m = new Room(s, k, mulberry(seed), floor);
  m.doors = doors;
  LAYOUTS[s.kind](m);
  return { people: m.people, blocks: m.blocks };
}
