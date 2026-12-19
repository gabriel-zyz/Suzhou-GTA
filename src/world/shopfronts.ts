import { signToneHex } from './signWear';
import { LANTERN_SWAY } from './frontKit';
import { Tile } from './interiorAtlas';
import { walkWidth } from './pavements';
import type { RoadGraph } from './roadGraph';
import { Kit } from './shopLayouts';
import { WALL_T, stairPassage, toLocal, toMap, type Shop, type Shops } from './shops';
import { HALL_LANDING, hallLeaves } from './danceHall';
import { BUS_STOP_STRIDE, BuildingStyle, RoadClass, TREE_STRIDE, TreeKind, type SignLook, type WorldData } from './types';
import type { WallCollider } from './collision';

// The shopfronts of the 店面规范 (scripts/lib/shopfronts.mjs, docs/shopfront-standard.html):
// what closes each opening (glass doors, folding doors, a rolled-up shutter, timber lattice
// doors, a takeaway window, an open counter, a stair door) and what stands outside (lanterns,
// a lightbox, a menu board, stools and tables, a grill, steamers, a fridge, crates of fruit,
// a fish tank, e-bikes for sale, a barber's pole, a green cross...). Doors and props are drawn
// near the camera with the rooms (interiors.ts); the walls that close part of an opening (a
// takeaway window's, a stair door's) at every distance. People walk only through the doors
// (collision.ts), and round what stands outside, which keeps clear of where they walk.

export type Door = 'glass' | 'fold' | 'shutter' | 'lattice' | 'plank' | 'window' | 'open' | 'stairs' | 'wall' | 'none';

/** How a shop's opening is closed: where the door is (local x), a takeaway's window, an open shop's counter. */
export interface Opening {
  door: Door;
  /** Stretches of the opening (local x) people walk through. */
  gaps: [number, number][];
  /** The door (local x). */
  d0: number;
  d1: number;
  /** A takeaway's window, or an open shop's counter (local x). */
  w0?: number;
  w1?: number;
  /** Lattice doors: leaves across the opening. */
  leaves?: number;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function doorOf(s: Shop): Door {
  return (s.look?.door as Door | undefined) ?? 'none';
}

/** How the shop's opening is closed (positions only; heights come with the floor). */
export function opening(s: Shop): Opening {
  const door = doorOf(s);
  const o0 = s.open0, o1 = s.open1, W = o1 - o0, c = (o0 + o1) / 2;
  const all = (): Opening => ({ door, gaps: [[o0, o1]], d0: o0, d1: o1 });
  switch (door) {
    case 'glass': {
      // Glass either side of a sliding double door, standing open; a narrow shop is all door.
      if (W < 1.8) return all();
      const dw = clamp(W * 0.4, 1.2, 2.0);
      return { door, gaps: [[c - dw / 2, c + dw / 2]], d0: c - dw / 2, d1: c + dw / 2 };
    }
    case 'fold': {
      // Folded back into a stack at either jamb.
      const e = Math.min(0.36, W * 0.1);
      return { door, gaps: [[o0 + e, o1 - e]], d0: o0 + e, d1: o1 - e };
    }
    case 'lattice': case 'plank': {
      // Six leaves (four in a narrow shop), the middle two taken down; on some of 平江路's, all but the two at the jambs
      // (B236).
      const n = W >= 3 ? 6 : 4, pw = W / n, wide = door === 'plank' && n === 6 && pjDice(s, 3) < 0.35;
      const d0 = wide ? o0 + pw : o0 + pw * (n / 2 - 1), d1 = wide ? o1 - pw : o0 + pw * (n / 2 + 1);
      return { door, gaps: [[d0, d1]], d0, d1, leaves: n };
    }
    case 'window': {
      // A wall with the serving window on the left and a narrow door on the right.
      // (As the standard draws it: the window across about half the front, from a fifth of the way in.)
      const dw = clamp(W * 0.2, 0.85, 1.1), d1 = o1 - Math.max(0.05, W * 0.04), d0 = d1 - dw;
      const w0 = o0 + Math.max(0.25, W * 0.18), w1 = Math.min(o0 + W * 0.7, d0 - 0.3);
      return { door, gaps: [[d0, d1]], d0, d1, ...(w1 - w0 >= 0.8 ? { w0, w1 } : {}) };
    }
    case 'open': {
      // Open front with a counter across it, a way in at the right end.
      if (W < 2.2) return all();
      return { door, gaps: [[o1 - 0.95, o1]], d0: o1 - 0.95, d1: o1, w0: o0 + 0.05, w1: o1 - 0.95 };
    }
    case 'wall': {
      // 实墙小门 (a chain's jeweller, KTV, cinema: chainFaces.mjs): a clad wall, one door to the right,
      // a lit display window to the left of it.
      const dw = clamp(W * 0.22, 0.95, 1.2), d1 = o1 - Math.max(0.3, W * 0.08), d0 = d1 - dw;
      const w0 = o0 + Math.max(0.4, W * 0.12), w1 = Math.min(d0 - 0.5, w0 + 2.4);
      return { door, gaps: [[d0, d1]], d0, d1, ...(w1 - w0 >= 0.8 ? { w0, w1 } : {}) };
    }
    case 'stairs': {
      // A narrow doorway in a wall, stairs going straight up behind it.
      const [d0, d1] = stairPassage(o0, o1, !!s.look?.hall);
      return { door, gaps: [[d0, d1]], d0, d1 };
    }
    default:
      return all();
  }
}

/** Pushes the four sides of a box (local x0..x1, z0..z1) as walls [x0, z0, x1, z1, top]. */
function boxWalls(out: number[], x0: number, z0: number, x1: number, z1: number, top: number): void {
  out.push(x0, z0, x1, z0, top, x1, z0, x1, z1, top, x1, z1, x0, z1, top, x0, z1, x0, z0, top);
}

/**
 * Solid walls the shopfront adds round its opening, local [x0, z0, x1, z1, top] each: an open
 * shop's counter and a takeaway's ledge where they stand out over the pavement, the sides of a
 * stair door's passage and its first step, the inner side of folded doors.
 */
export function openingSolids(s: Shop, o: Opening): number[] {
  const out: number[] = [];
  switch (o.door) {
    case 'open':
      if (o.w0 !== undefined) boxWalls(out, o.w0, -0.35, o.w1!, 0.02, 0.95);
      break;
    case 'window':
      if (o.w0 !== undefined) boxWalls(out, o.w0 - 0.05, -0.34, o.w1! + 0.05, 0.02, 0.95);
      break;
    case 'stairs': {
      // (精气旺座舞厅: in over its landing to the foot of the flight, ISSUES B121.)
      const end = Math.max(WALL_T + 0.6, s.depth - 0.1), foot = s.look?.hall ? HALL_LANDING : WALL_T + 0.3;
      out.push(o.d0, 0, o.d0, end, 9, o.d1, 0, o.d1, end, 9, o.d0, foot, o.d1, foot, 9);
      if (s.look?.hall) out.push(...hallLeaves(o.d0, o.d1));
      break;
    }
    case 'fold':
      out.push(o.d0, 0, o.d0, 0.5, 3, o.d1, 0, o.d1, 0.5, 3);
      break;
  }
  return out;
}

// ---------- colours ----------

function hex(c: string | undefined, fallback: number): number {
  // (The shop's own colours, toned down with its board under the real look, signWear.ts; not the fallbacks, timber and such.)
  return c && c[0] === '#' ? signToneHex(parseInt(c.slice(1, 7), 16)) : fallback;
}

function shade(c: number, k: number): number {
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)));
  return (f(c >> 16) << 16) | (f((c >> 8) & 255) << 8) | f(c & 255);
}

const STEEL = 0x8d9399, TIMBER = 0x5a3520, DARK_TIMBER = 0x3a2010, RED = 0xd0312d, BLUE = 0x3a6ea5, BLACK = 0x2a2a2a;
const GOLD = 0xd6a72b;

/**
 * 平江路's timber fronts, not one front all the way along (一级清单第 9 项, B236; pj_commons_05 _26 _28): a die by the shop's
 * place on the map (not its index, B134), k picking which.
 */
export function pjDice(s: Shop, k: number): number {
  const x = Math.sin(Math.round(s.cx * 2) * 12.9898 + Math.round(s.cy * 2) * 78.233 + k * 37.719) * 43758.5453;
  return x - Math.floor(x);
}
/** Its frames' browns, old dark to fresh honey; the door leaves' tints over the atlas's light brown. */
const PJ_FRAMES = [0x8f6844, 0x5e3f28, 0x6e4a2e, 0xa07650];
const PJ_LEAVES = [0xffffff, 0xd2b597, 0xb08a68, 0xe9d9c4];
/** 平江路's glazed leaves' timber: honey, chestnut, light oak (B240). */
const PJ_GLAZED = [0xa9784a, 0x8a5a36, 0xc09a6c];

function frameColor(s: Shop): number {
  if (s.look?.pj) return PJ_FRAMES[Math.floor(pjDice(s, 0) * PJ_FRAMES.length)];
  return hex(s.look?.frame, s.style === BuildingStyle.Traditional ? TIMBER : 0x3a3a3a);
}

/** The wall a takeaway window or a stair door is set in: the shop's own front, a shade darker. */
function infillColor(s: Shop, o: Opening): number {
  return shade(hex(s.look?.wall, 0xd9d4cb), o.door === 'window' ? -0.12 : o.door === 'wall' ? 0 : -0.05);
}

/** One step up from the street into every shop (观前街, 平江路: a granite threshold slab; ISSUES B101): the floor is this much above the ground outside (main.ts). */
export const STEP = 0.1;
/** How far into the opening a glass or lattice front stands back from the wall's face (the reveals carried on to it). */
const RECESS = 0.28;

const SILL = 0.95;
/** The window's head: low enough to leave a band of lit menus above it under the lintel. */
const windowTop = (top: number) => (top >= 2.6 ? Math.min(top - 0.6, 2.0) : Math.max(SILL + 0.55, top - 0.5));
/** A wall front's display window: from knee height to a little under the lintel. */
const SHOW_SILL = 0.6;
const showTop = (top: number) => Math.min(top - 0.3, 2.1);
const doorHead = (top: number) => Math.min(top, 2.15);

/**
 * The wall closing part of the opening (a takeaway's round its window and door, a stair door's),
 * through the wall's thickness: drawn at every distance, in front of the room's far glimpse.
 */
export function buildInfill(k: Kit, s: Shop, floor: number): void {
  const o = opening(s);
  if (o.door !== 'window' && o.door !== 'stairs' && o.door !== 'wall') return;
  k.frame(s, floor);
  const top = s.openTop - floor, color = infillColor(s, o), inner = 0xe8e4dc;
  const piece = (x0: number, x1: number, y0: number, y1: number) => {
    if (x1 - x0 < 0.01 || y1 - y0 < 0.01) return;
    k.quad([x0, y0, 0.02], [x1, y0, 0.02], [x1, y1, 0.02], [x0, y1, 0.02], [0, 0, -1], color);
    k.quad([x1, y0, WALL_T - 0.02], [x0, y0, WALL_T - 0.02], [x0, y1, WALL_T - 0.02], [x1, y1, WALL_T - 0.02], [0, 0, 1], inner);
  };
  piece(o.d0, o.d1, s.look?.hall ? top : doorHead(top), top);
  piece(o.d1, s.open1, 0, top);
  if (o.door !== 'stairs' && o.w0 !== undefined) {
    const wall = o.door === 'wall', wtop = wall ? showTop(top) : windowTop(top);
    piece(s.open0, o.w0, 0, top);
    piece(o.w0, o.w1!, 0, wall ? SHOW_SILL : SILL);
    piece(o.w0, o.w1!, wtop, top);
    piece(o.w1!, o.d0, 0, top);
  } else piece(s.open0, o.d0, 0, top);
}

/** The menu over a takeaway's window, by what it sells. */
function menuTile(s: Shop): number {
  switch (s.kind) {
    case 'teadrink': case 'cafe': return Tile.MenuTea;
    case 'deli': case 'bbq': case 'snacks': return Tile.MenuFast;
    case 'noodle': case 'restaurant': return Tile.MenuNoodle;
    default: return Tile.MenuRed;
  }
}

/** What an open shop shows on its counter. */
function goodsTile(s: Shop): number {
  switch (s.kind) {
    case 'market': return Tile.Fruit;
    case 'deli': case 'noodle': case 'bakery': case 'snacks': return Tile.Deli;
    default: return Tile.White;
  }
}

/**
 * The door in the opening, near the camera. `k` takes what is lit (a takeaway's menu, a stair
 * door's lights), `ext` the rest, `glass` the panes.
 */
function buildDoor(k: Kit, ext: Kit, glass: Kit, s: Shop, floor: number): void {
  const o = opening(s);
  const top = s.openTop - floor, F = frameColor(s);
  const o0 = s.open0, o1 = s.open1, W = o1 - o0, c = (o0 + o1) / 2;
  // A glass or lattice front stands back in the opening (RECESS, ISSUES B101; gap 26): the frame's plane.
  const DZ = o.door === 'glass' || o.door === 'lattice' || o.door === 'plank' ? RECESS : 0.1;
  const pane = (x0: number, x1: number, y0: number, y1: number, z = DZ) => {
    if (x1 - x0 > 0.05 && y1 - y0 > 0.05) glass.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [0, 0, -1], 0xffffff);
  };
  const bar = (x: number, y0: number, y1: number, color = F, z = DZ) => ext.box(x, z, 0.06, 0.07, y0, y1, color);
  const rail = (x0: number, x1: number, y0: number, y1: number, color = F, z = DZ) => {
    if (x1 - x0 > 0.02) ext.box((x0 + x1) / 2, z, x1 - x0, 0.07, y0, y1, color);
  };
  switch (o.door) {
    case 'glass': {
      const head = top > 2.6 ? 2.2 : top;
      // A chain's windows on a low sill in its own colour (chainFaces.mjs `sill`), else down to the floor.
      const sill = s.look?.face?.s, foot = sill ? 0.6 : 0.1;
      bar(o0 + 0.03, 0, top);
      bar(o1 - 0.03, 0, top);
      rail(o0, o1, top - 0.06, top);
      if (o.d0 > o0 + 0.1) {
        for (const [a, b] of [[o0 + 0.06, o.d0], [o.d1, o1 - 0.06]]) {
          if (sill) ext.box((a + b) / 2, 0.06, b - a, 0.14, 0, foot, hex(sill, 0xd9d4cb));
          else rail(a, b, 0, 0.1);
          bar(a === o0 + 0.06 ? b : a, 0, top);
          // Wide panes get a mullion.
          if (b - a > 1.6) bar((a + b) / 2, foot, head);
          pane(a, b, foot, head - 0.03);
        }
        dressGlass(k, ext, s, [[o0 + 0.06, o.d0], [o.d1, o1 - 0.06]], foot, head, DZ - 0.1);
      }
      if (head < top - 0.15) {
        rail(o0, o1, head - 0.06, head);
        pane(o0 + 0.06, o1 - 0.06, head, top - 0.06);
      }
      break;
    }
    case 'fold': {
      rail(o0, o1, top - 0.06, top, F, 0.06);
      const pw = Math.min(0.45, W / 8);
      for (const side of [1, -1]) {
        const jamb = side > 0 ? o0 : o1;
        for (let i = 0; i < 4; i++) {
          const x = jamb + side * (0.05 + i * 0.065), ry = (i % 2 ? 0.22 : -0.22) * side;
          ext.box(x, 0.04 + pw / 2, 0.035, pw, 0, top * 0.36, F, {}, ry);
          ext.box(x, 0.04 + pw / 2, 0.03, pw - 0.04, top * 0.36, top - 0.08, 0xb9d3df, {}, ry);
          ext.box(x, 0.04 + pw / 2, 0.036, pw, top - 0.1, top - 0.06, F, {}, ry);
        }
      }
      break;
    }
    case 'shutter': {
      for (const x of [o0 + 0.04, o1 - 0.04]) ext.box(x, 0.06, 0.07, 0.08, 0, top, STEEL);
      ext.box(c, 0.06, W, 0.06, top - 0.1, top, 0x9aa0a6);
      // The shutter's box over the opening (the newer houses have one over every shop: buildings.ts).
      if (s.style !== BuildingStyle.Modern) ext.box(c, -0.08, W + 0.1, 0.16, top, top + 0.3, 0xb8bcc0);
      break;
    }
    case 'lattice': {
      const n = o.leaves ?? 6, pw = W / n;
      for (let i = 0; i < n; i++) {
        if (i === n / 2 - 1 || i === n / 2) continue;
        ext.box(o0 + pw * (i + 0.5), DZ, pw - 0.015, 0.05, 0, top - 0.02, TIMBER, { front: Tile.Lattice, back: Tile.Lattice });
        // 满洲窗: coloured panes over the lattice's upper half (陶陶居, 点都德).
        if (s.look?.face?.g === 'stained') {
          const a = o0 + pw * i + 0.06, b = o0 + pw * (i + 1) - 0.06, y0 = top * 0.4, y1 = top * 0.92;
          ext.quad([a, y0, DZ - 0.03], [b, y0, DZ - 0.03], [b, y1, DZ - 0.03], [a, y1, DZ - 0.03], [0, 0, -1], 0xffffff, Tile.Stained);
        }
      }
      for (const x of [o.d0, o.d1]) ext.box(x, DZ, 0.08, 0.1, 0, top, DARK_TIMBER);
      break;
    }
    case 'plank': {
      // 平江路 (ISSUES B234; pj_commons_05 _26 _28): timber lattice doors (木格门) in a light to mid brown, or the shop's
      // boards (排门板) standing in the opening either side, the middle two taken down; a lattice transom over the door.
      // (Boards or lattice, and the leaves' brown, by the shop's place: B236.)
      // (B240, 判官 12-07 第 9 项: the east side read all dark square lattice. A third of them glazed leaves instead, a
      // light timber frame round a glass pane over a boarded foot, pj_commons_26 _28.)
      const n = o.leaves ?? 6, pw = W / n, kind = pjDice(s, 1), boards = kind < 0.3, glazed = kind >= 0.3 && kind < 0.62, tint = PJ_LEAVES[Math.floor(pjDice(s, 2) * PJ_LEAVES.length)];
      const head = Math.min(top - 0.05, 2.35);
      for (let i = 0; i < n; i++) {
        const m = o0 + pw * (i + 0.5);
        if (m > o.d0 && m < o.d1) continue;
        if (glazed) {
          const wood = PJ_GLAZED[Math.floor(pjDice(s, 2) * PJ_GLAZED.length)], a = m - pw / 2 + 0.006, b = m + pw / 2 - 0.006;
          ext.box(m, DZ, pw - 0.012, 0.05, 0, 0.75, wood);
          ext.box(m, DZ, pw - 0.012, 0.05, head - 0.1, head, wood);
          for (const x of [a + 0.035, b - 0.035]) ext.box(x, DZ, 0.07, 0.05, 0.75, head - 0.1, wood);
          ext.box(m, DZ, pw - 0.012, 0.05, 1.55, 1.6, wood);
          pane(a + 0.07, b - 0.07, 0.75, head - 0.1, DZ - 0.01);
          continue;
        }
        ext.box(m, DZ, pw - 0.012, 0.05, 0, head, tint, { front: boards ? Tile.PjBoards : Tile.PjLattice, back: boards ? Tile.PjBoards : Tile.PjLattice });
      }
      if (head < top - 0.1) {
        ext.box(c, DZ, W, 0.05, head, head + 0.06, F);
        for (let i = 0; i < n; i++) ext.quad([o0 + pw * i + 0.02, head + 0.06, DZ - 0.03], [o0 + pw * (i + 1) - 0.02, head + 0.06, DZ - 0.03], [o0 + pw * (i + 1) - 0.02, top - 0.02, DZ - 0.03], [o0 + pw * i + 0.02, top - 0.02, DZ - 0.03], [0, 0, -1], 0xffffff, Tile.PjLattice);
      }
      for (const x of [o.d0, o.d1]) ext.box(x, DZ, 0.08, 0.1, 0, head, F);
      break;
    }
    case 'window': {
      const head = doorHead(top);
      bar(o.d0, 0, head);
      bar(o.d1, 0, head);
      rail(o.d0, o.d1, head - 0.06, head);
      if (o.w0 !== undefined) {
        const w0 = o.w0, w1 = o.w1!, wtop = windowTop(top), wm = (w0 + w1) / 2;
        rail(w0 - 0.03, w1 + 0.03, wtop - 0.06, wtop, F, 0.08);
        bar(w0, SILL, wtop, F, 0.08);
        bar(w1, SILL, wtop, F, 0.08);
        bar(wm, SILL, wtop, F, 0.08);
        // Half the window glazed, the other half the serving hatch.
        pane(w0 + 0.03, wm - 0.03, SILL, wtop - 0.06, 0.08);
        // The ledge outside, where the drinks are handed over.
        ext.box(wm, -0.15, w1 - w0 + 0.1, 0.38, SILL - 0.06, SILL, F);
        ext.box(wm, -0.02, w1 - w0, 0.04, SILL - 0.4, SILL - 0.06, shade(F, 0.15));
        // Lit menus over the window.
        const m0 = wtop + 0.08, m1 = Math.min(top - 0.04, wtop + 0.55);
        if (m1 - m0 > 0.25) {
          const n = Math.max(1, Math.round((w1 - w0) / 0.9)), step = (w1 - w0) / n;
          for (let i = 0; i < n; i++) {
            const a = w0 + i * step + 0.03, b = w0 + (i + 1) * step - 0.03;
            k.quad([a, m0, -0.005], [b, m0, -0.005], [b, m1, -0.005], [a, m1, -0.005], [0, 0, -1], 0xffffff, menuTile(s));
          }
        }
      }
      break;
    }
    case 'open': {
      if (o.w0 === undefined) break;
      const w0 = o.w0, w1 = o.w1!, body = hex(s.look?.bg, 0x7a5236);
      ext.box((w0 + w1) / 2, -0.08, w1 - w0, 0.54, 0, 0.9, shade(body, -0.15), { front: [Tile.CounterWood, Math.max(1, Math.round((w1 - w0) / 1.2)), 1] });
      ext.box((w0 + w1) / 2, -0.08, w1 - w0 + 0.04, 0.58, 0.9, 0.95, 0xd9d4cb, { top: [goodsTile(s), Math.max(1, Math.round((w1 - w0) / 1.0)), 1] });
      break;
    }
    case 'wall': {
      // The door standing open in its frame; the display window lit from inside (gold, a KTV's neon, posters).
      const head = doorHead(top);
      bar(o.d0, 0, head);
      bar(o.d1, 0, head);
      rail(o.d0, o.d1, head - 0.06, head);
      if (o.w0 !== undefined) {
        const w0 = o.w0, w1 = o.w1!, wtop = showTop(top);
        rail(w0 - 0.03, w1 + 0.03, wtop - 0.06, wtop);
        rail(w0 - 0.03, w1 + 0.03, SHOW_SILL, SHOW_SILL + 0.06);
        bar(w0, SHOW_SILL, wtop);
        bar(w1, SHOW_SILL, wtop);
        pane(w0 + 0.03, w1 - 0.03, SHOW_SILL + 0.06, wtop - 0.06);
        const tile = s.kind === 'jewelry' ? Tile.GoldCase : s.look?.kind === 'ktv' || s.look?.kind === 'netcafe' ? Tile.Neon : Tile.Posters;
        k.quad([w0 + 0.03, SHOW_SILL + 0.06, 0.3], [w1 - 0.03, SHOW_SILL + 0.06, 0.3], [w1 - 0.03, wtop - 0.06, 0.3], [w0 + 0.03, wtop - 0.06, 0.3], [0, 0, -1], 0xffffff, [tile, Math.max(1, Math.round((w1 - w0) / 1.2)), 1]);
      }
      break;
    }
    case 'stairs': {
      // 精气旺座舞厅's doors, passage and stairs are its own (danceHall.ts).
      if (s.look?.hall) break;
      const h = s.ceiling - floor, head = doorHead(top), end = Math.max(WALL_T + 0.6, s.depth - 0.1);
      // The passage: dark walls and ceiling, steps going up into the dark.
      ext.quad([o.d0, 0, 0], [o.d0, 0, end], [o.d0, h, end], [o.d0, h, 0], [1, 0, 0], 0x3a3030);
      ext.quad([o.d1, 0, end], [o.d1, 0, 0], [o.d1, h, 0], [o.d1, h, end], [-1, 0, 0], 0x3a3030);
      ext.quad([o.d0, h - 0.01, end], [o.d1, h - 0.01, end], [o.d1, h - 0.01, 0], [o.d0, h - 0.01, 0], [0, -1, 0], 0x2a2424);
      ext.quad([o.d0, 0, end], [o.d1, 0, end], [o.d1, h, end], [o.d0, h, end], [0, 0, -1], 0x1d1717);
      const rise = 0.17, run = 0.27;
      for (let i = 0, z = WALL_T + 0.3; i * rise < h && z < end; i++, z += run) ext.box((o.d0 + o.d1) / 2, (z + end) / 2, o.d1 - o.d0, end - z, i * rise, (i + 1) * rise, i % 2 ? 0x6a5656 : 0x5e4c4c);
      bar(o.d0, 0, head);
      bar(o.d1, 0, head);
      rail(o.d0 - 0.04, o.d1 + 0.04, head - 0.06, head + 0.02);
      // Coloured bulbs along the lintel.
      for (let i = 0; i < 9; i++) {
        const x = o.d0 - 0.02 + ((o.d1 - o.d0 + 0.04) / 8) * i;
        k.box(x, -0.03, 0.05, 0.04, head + 0.04, head + 0.09, [0xff5a8a, 0xffd84a, 0x5ad1ff][i % 3]);
      }
      // Posters either side of the door.
      for (const [a, b] of [[o0, o.d0], [o.d1, o1]]) {
        const w = Math.min(0.9, b - a - 0.3);
        if (w < 0.4 || top < 2.1) continue;
        const m = (a + b) / 2;
        ext.quad([m - w / 2, 0.9, 0.0], [m + w / 2, 0.9, 0.0], [m + w / 2, 2.0, 0.0], [m - w / 2, 2.0, 0.0], [0, 0, -1], 0xffffff, Tile.PosterPink);
      }
      break;
    }
  }
  if (DZ > WALL_T) {
    // The front set back past the wall's inner face (ISSUES B101; gap 26): the reveals and the soffit carried on from
    // the wall to the frame, in the shell's reveal colour (shopLayouts.ts shell).
    const reveal = s.style === BuildingStyle.Traditional ? TIMBER : s.style === BuildingStyle.Commercial ? 0x3b3f45 : 0xa7a39b, z1 = DZ + 0.02;
    ext.quad([o0, 0, WALL_T], [o0, 0, z1], [o0, top, z1], [o0, top, WALL_T], [1, 0, 0], reveal);
    ext.quad([o1, 0, z1], [o1, 0, WALL_T], [o1, top, WALL_T], [o1, top, z1], [-1, 0, 0], reveal);
    ext.quad([o0, top, WALL_T], [o0, top, z1], [o1, top, z1], [o1, top, WALL_T], [0, -1, 0], reveal);
  }
  // The granite threshold slab the opening's width, one step up from the ground outside (STEP): its top the floor.
  if (o.door !== 'none') ext.box(c, -0.17, W + 0.08, 0.34, -STEP, 0, 0x8f8b82);
}

/**
 * What a chain has on its side windows (chainFaces.mjs `glass`, art-style「连锁店门面」): new-product
 * posters, a frosted band, sheets of flats for sale, lit menus high up inside, mannequins, coloured panes, arched heads.
 * `spans` are the panes (local x) either side of the door, from `foot` up to `head`.
 */
function dressGlass(k: Kit, ext: Kit, s: Shop, spans: number[][], foot: number, head: number, dz = 0): void {
  const g = s.look?.face?.g;
  if (!g) return;
  // (`dz`: how far the glass stands back from where it used to, RECESS; everything on it goes with it.)
  const sheet = (a: number, b: number, y0: number, y1: number, z: number, tile: number, kit = ext, rep = 1) => {
    z += dz;
    if (b - a > 0.1 && y1 - y0 > 0.1) kit.quad([a, y0, z], [b, y0, z], [b, y1, z], [a, y1, z], [0, 0, -1], 0xffffff, [tile, rep, 1]);
  };
  for (const [a, b] of spans) {
    const w = b - a, m = (a + b) / 2;
    if (w < 0.5) continue;
    switch (g) {
      case 'poster': {
        // Two big posters a pane, stuck on the inside of the glass.
        const pw = Math.min(1.0, w - 0.2);
        sheet(m - pw / 2, m + pw / 2, Math.max(foot + 0.1, 0.5), Math.min(head - 0.15, 0.5 + pw * 1.0 + 0.4), 0.12, Tile.FoodPoster);
        break;
      }
      case 'listings':
        // 房源: rows of sheets across the glass.
        sheet(a + 0.08, b - 0.08, 0.8, Math.min(head - 0.1, 2.0), 0.12, Tile.Listings, ext, Math.max(1, Math.round((w - 0.16) / 0.7)));
        break;
      case 'film':
        // A frosted band at eye height, the brand's name too small to read.
        ext.quad([a, 0.95, 0.09 + dz], [b, 0.95, 0.09 + dz], [b, 1.65, 0.09 + dz], [a, 1.65, 0.09 + dz], [0, 0, -1], 0xdfe5e6);
        ext.quad([a, 1.22, 0.088 + dz], [b, 1.22, 0.088 + dz], [b, 1.3, 0.088 + dz], [a, 1.3, 0.088 + dz], [0, 0, -1], hex(s.look?.bg, 0x3a3a3a));
        break;
      case 'menu':
        // Lit menu boxes hung high inside, over the counter.
        if (head > 1.9) sheet(a + 0.1, b - 0.1, head - 0.62, head - 0.12, 0.45, s.kind === 'teadrink' || s.kind === 'cafe' ? Tile.MenuTea : Tile.MenuFast, k, Math.max(1, Math.round((w - 0.2) / 0.8)));
        break;
      case 'dress': {
        // Mannequins in the window: a stand, legs, a coloured top, a head.
        const n = w > 1.7 ? 2 : 1;
        for (let i = 0; i < n; i++) {
          const x = a + (w * (i + 0.5)) / n, z = 0.55 + dz, c = [0x2a2a2a, 0xc8b89a, 0x3a5a8a, 0x8a2a2a, 0xe8e4dc][(s.seed + i) % 5];
          ext.cyl(x, z, 0.16, 0, 0.03, 0x666666, 8);
          ext.cyl(x, z, 0.02, 0.03, 0.75, 0x666666, 4);
          ext.box(x, z, 0.3, 0.16, 0.75, 1.0, 0x3a3a40);
          ext.box(x, z, 0.38, 0.22, 1.0, 1.48, c);
          ext.cyl(x, z, 0.05, 1.48, 1.56, 0xe9e2d6, 6);
          ext.cyl(x, z, 0.1, 1.56, 1.76, 0xe9e2d6, 8);
        }
        break;
      }
      case 'stained':
        sheet(a, b, head - Math.min(0.7, head * 0.3), head - 0.03, 0.095, Tile.Stained, ext, Math.max(1, Math.round(w / 0.7)));
        break;
      case 'arches': {
        // 拱形窗头 (西西弗): the pane's top corners filled in the front's colour down to a round arch.
        const r = w / 2, spring = head - r, clad = hex(s.look?.wall, 0x3a1015);
        if (spring < foot + 0.4) break;
        const n = 10;
        for (let k = 0; k < n; k++) {
          const a0 = Math.PI - (k / n) * Math.PI, a1 = Math.PI - ((k + 1) / n) * Math.PI;
          const x0 = m + r * Math.cos(a0), x1 = m + r * Math.cos(a1), y0 = spring + r * Math.sin(a0), y1 = spring + r * Math.sin(a1);
          ext.quad([x0, y0, 0.085 + dz], [x1, y1, 0.085 + dz], [x1, head, 0.085 + dz], [x0, head, 0.085 + dz], [0, 0, -1], clad);
        }
        break;
      }
    }
  }
}

// ---------- what stands outside ----------

/** One thing outside a shop, in its local frame (z < 0 is outside). */
interface Placed {
  type: string;
  x: number;
  z: number;
  w: number;
  d: number;
  /** For lanterns: their top; for the cross: its bottom. */
  y?: number;
}

/** Room each standing prop takes: along the wall (w), out from it (d), and its height (h). */
const STAND: Record<string, { w: number; d: number; h: number }> = {
  fridge: { w: 0.62, d: 0.6, h: 1.8 },
  steamer: { w: 0.62, d: 0.62, h: 1.2 },
  tank: { w: 0.9, d: 0.55, h: 0.95 },
  grill: { w: 1.0, d: 0.42, h: 0.9 },
  lightbox: { w: 0.32, d: 0.56, h: 1.3 },
  menu: { w: 0.56, d: 0.46, h: 0.95 },
  stools: { w: 1.25, d: 1.1, h: 0.75 },
  tables: { w: 1.3, d: 1.1, h: 0.8 },
  umbrella: { w: 2.0, d: 2.0, h: 2.3 },
  queue: { w: 2.0, d: 0.45, h: 1.0 },
  carts: { w: 1.3, d: 0.6, h: 1.0 },
  statue: { w: 0.7, d: 0.7, h: 1.7 },
};
/** In the order they get the room in front of a shop (the biggest first). */
const ORDER = ['umbrella', 'stools', 'tables', 'queue', 'tank', 'fridge', 'steamer', 'grill', 'carts', 'statue', 'lightbox', 'menu'];

/** Something in the way of a prop: point and radius (m). */
interface Obstacle {
  x: number;
  y: number;
  r: number;
}

const CELL = 8;
/** Kept clear (m) between what a shop puts out and the line people walk along the pavement (ISSUES P57). */
const WALK_CLEAR = 0.85;
/** Kept clear (m) round a street tree's trunk by what shops put out: room to walk between (ISSUES P57). */
const TREE_CLEAR = 1.15;
/** Kept clear (m) at the end of a shopfront that turns a street corner. */
const CORNER_GAP = 1.2;

export class ShopFronts {
  /** Walls round what stands outside, as WallCollider.addSolid takes them. */
  readonly colliders: number[] = [];
  private readonly placed = new Map<number, Placed[]>();
  /** The red lanterns' globes, (map x, y, height of the middle) each, for their glow after dark (frontKit buildLanternGlow, B238). */
  readonly lanterns: number[] = [];
  /** The steamers' and grills' tops out front: [x, y, height, 0 steamer / 1 grill] each (steam.ts). */
  readonly steamers: number[] = [];
  private readonly obstacles = new Map<string, Obstacle[]>();
  readonly stats = { shops: 0, props: 0, dropped: 0, bikes: 0, signs: 0 };

  /**
   * Plans what stands outside every open shop, keeping clear of the doors, of where people
   * walk on the pavement, of trees, parked vehicles, lamps and bus stops; adds the e-bikes for
   * sale to the parked vehicles and the lightboxes' lettering to the signs.
   */
  constructor(private readonly world: WorldData, shops: Shops, private readonly graph: RoadGraph, private readonly walls: WallCollider) {
    this.gatherObstacles();
    const looks = (world.signLooks ??= []);
    const lookIds = new Map<string, number>();
    const lookFor = (l: SignLook) => {
      const key = JSON.stringify(l);
      if (!lookIds.has(key)) { lookIds.set(key, looks.length); looks.push(l); }
      return lookIds.get(key)!;
    };
    for (const s of shops.list) {
      if (s.closed || !s.look?.props?.length) continue;
      this.stats.shops++;
      const list = this.plan(s);
      this.placed.set(s.id, list);
      for (const p of list) {
        this.stats.props++;
        const st = STAND[p.type];
        if (st) {
          const out: number[] = [];
          boxWalls(out, p.x - p.w / 2, p.z - p.d / 2, p.x + p.w / 2, p.z + p.d / 2, st.h);
          this.addWalls(s, out);
        }
        if (p.type === 'lightbox') this.lightboxSigns(s, p, lookFor);
        if (p.type === 'lantern') {
          // (drawProp 'lantern': the globe from top − 0.4 to top − 0.06, drawn from the ground a step under the floor.)
          const [x, y] = toMap(s, p.x, p.z);
          this.lanterns.push(x, y, s.floor - STEP + p.y! - 0.23);
        }
        if (p.type === 'steamer' || p.type === 'grill') {
          // (Where the steam and the smoke come off: steam.ts, B273. x, y, the height of the top, 0 a steamer, 1 a grill.)
          const [x, y] = toMap(s, p.x, p.z);
          this.steamers.push(x, y, s.floor - STEP + (p.type === 'steamer' ? 1.2 : 0.88), p.type === 'steamer' ? 0 : 1);
        }
        if (p.type === 'bike') {
          const [x, y] = toMap(s, p.x, p.z);
          world.vehicles.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.atan2(-s.ny, -s.nx), 1, Math.floor(hash01(s.seed + p.x) * 8));
          this.stats.bikes++;
        }
        if (p.type === 'balloons') {
          const out: number[] = [];
          for (const x of [p.x - p.w / 2, p.x + p.w / 2]) boxWalls(out, x - 0.12, p.z - 0.12, x + 0.12, p.z + 0.12, 2.2);
          this.addWalls(s, out);
        }
      }
    }
    console.info(`[shopfronts] ${this.stats.props} things outside ${this.stats.shops} shops (${this.stats.dropped} left out for want of room), ${this.stats.bikes} e-bikes for sale, ${this.stats.signs} lightbox faces`);
  }

  /** Map-space walls from local ones. */
  private addWalls(s: Shop, local: number[]): void {
    for (let i = 0; i + 4 < local.length; i += 5) {
      const [ax, ay] = toMap(s, local[i], local[i + 1]), [bx, by] = toMap(s, local[i + 2], local[i + 3]);
      this.colliders.push(ax, ay, bx, by, local[i + 4]);
    }
  }

  private gatherObstacles(): void {
    const w = this.world;
    const add = (x: number, y: number, r: number) => {
      const key = `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
      let list = this.obstacles.get(key);
      if (!list) this.obstacles.set(key, (list = []));
      list.push({ x, y, r });
    };
    // (A street tree's trunk a person's width and more from anything put out, or else touching it: a board 0.7 m
    // from a trunk on 十全街 left a gap the walkers squeezed through and brushed, ISSUES P57.)
    for (let i = 0; i + TREE_STRIDE - 1 < w.trees.length; i += TREE_STRIDE) add(w.trees[i], w.trees[i + 1], w.trees[i + 3] === TreeKind.Pot ? 0.35 : TREE_CLEAR);
    for (let i = 0; i + 4 < w.vehicles.length; i += 5) add(w.vehicles[i], w.vehicles[i + 1], w.vehicles[i + 3] === 1 ? 0.95 : 2.4);
    for (let i = 0; i + 2 < w.lamps.length; i += 3) add(w.lamps[i], w.lamps[i + 1], 0.35);
    const stops = w.busStops ?? [];
    for (let i = 0; i + BUS_STOP_STRIDE - 1 < stops.length; i += BUS_STOP_STRIDE) add(stops[i], stops[i + 1], 4.2);
  }

  /** Whether a box outside the shop (local) is clear of trees, vehicles, lamps, bus stops and walls. */
  private clear(s: Shop, x: number, z: number, w: number, d: number): boolean {
    const [mx, my] = toMap(s, x, z);
    const reach = Math.hypot(w, d) / 2 + 4.5;
    for (let cx = Math.floor((mx - reach) / CELL); cx <= Math.floor((mx + reach) / CELL); cx++) {
      for (let cy = Math.floor((my - reach) / CELL); cy <= Math.floor((my + reach) / CELL); cy++) {
        for (const o of this.obstacles.get(`${cx},${cy}`) ?? []) {
          const [lx, lz] = toLocal(s, o.x, o.y);
          const dx = Math.max(Math.abs(lx - x) - w / 2, 0), dz = Math.max(Math.abs(lz - z) - d / 2, 0);
          if (Math.hypot(dx, dz) < o.r) return false;
        }
      }
    }
    // Nor in the last CORNER_GAP of a front that ends at a street corner (nothing built on past its
    // end): people turn the corner there, and a box in it wedges them against the wall (ISSUES P36).
    for (const side of [-1, 1]) {
      if (side * x + w / 2 <= s.half - CORNER_GAP) continue;
      const [ax, ay] = toMap(s, side * (s.half + 0.5), -0.6), [bx, by] = toMap(s, side * (s.half + 0.5), 2.5);
      if (this.walls.raycast(ax, ay, 1, bx, by, 1) >= 1 && this.crossStreetBy(s, bx, by)) return false;
    }
    const p = { x: 0, y: 0 };
    // Walls (a garden wall, a bus shelter, the next house standing forward): circles along the box.
    const r = Math.min(w, d) / 2, n = Math.max(1, Math.ceil(Math.max(w, d) / Math.max(0.2, Math.min(w, d))));
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0 : i / (n - 1) - 0.5;
      const [px, py] = w >= d ? toMap(s, x + t * (w - 2 * r), z) : toMap(s, x, z + t * (d - 2 * r));
      p.x = px;
      p.y = py;
      this.walls.resolveCircle(p, r * 0.95);
      if (Math.hypot(p.x - px, p.y - py) > 0.02) return false;
    }
    return true;
  }

  /** A street running across the shop's front (not along it) passes by (x, y): its kerb or edge within 5 m. */
  private crossStreetBy(s: Shop, x: number, y: number): boolean {
    let found = false;
    const P = [0, 0], Q = [0, 0];
    this.graph.forEachNear(x, y, 14, (e, along, d) => {
      if (found || e.elevated || d > e.w / 2 + 5) return;
      const leg = { edge: e, dir: 1 as const };
      this.graph.point(leg, Math.min(e.line.length, along + 1), 0, P);
      this.graph.point(leg, Math.max(0, along - 1), 0, Q);
      const tx = P[0] - Q[0], ty = P[1] - Q[1], tl = Math.hypot(tx, ty) || 1;
      if (Math.abs((tx * s.ux + ty * s.uy) / tl) < 0.7) found = true;
    });
    return found;
  }

  /**
   * How far out from the shopfront things may stand: up to where people walk on the pavement
   * in front, less room for them to pass; 0 on a lane walked along the house fronts.
   */
  private room(s: Shop): number {
    let best = Infinity, walkAt = 0;
    const P = [0, 0], Q = [0, 0], R = [0, 0];
    this.graph.forEachNear(s.cx + s.nx * 4, s.cy + s.ny * 4, 14, (e, along) => {
      if (e.elevated || e.k > RoadClass.Pedestrian) return;
      const leg = { edge: e, dir: 1 as const };
      this.graph.point(leg, along, 0, P);
      const vx = P[0] - s.cx, vy = P[1] - s.cy;
      const front = vx * s.nx + vy * s.ny;
      if (front <= 0.5 || Math.abs(vx * s.ux + vy * s.uy) > s.half + 3) return;
      this.graph.point(leg, Math.min(e.line.length, along + 1), 0, Q);
      this.graph.point(leg, Math.max(0, along - 1), 0, R);
      const tx = Q[0] - R[0], ty = Q[1] - R[1], tl = Math.hypot(tx, ty) || 1;
      if (Math.abs((tx * s.ux + ty * s.uy) / tl) < 0.8) return;
      const space = front - e.w / 2;
      if (space >= best) return;
      best = space;
      // Pedestrian streets are walked to within 0.9 m of their edges; pavements 1.1 m in from the
      // kerb (less on a narrow one); lanes along the house fronts (crowd.ts, sidewalk()).
      const walk = walkWidth(e);
      walkAt = e.k === RoadClass.Pedestrian ? space + 0.9 : walk ? space - Math.min(1.1, walk * 0.6) : 0;
    });
    // (What stands out keeps WALK_CLEAR off that line: 0.65 m had the walkers brushing the stools and queue rails on
    // 察院场's narrow pavement whenever they stepped aside for someone, ISSUES P57.)
    return Number.isFinite(best) ? Math.max(0, walkAt - WALK_CLEAR) : 0;
  }

  private plan(s: Shop): Placed[] {
    const props = new Set(s.look!.props);
    const o = opening(s);
    const out: Placed[] = [];
    const floorTop = s.openTop - (s.floor - STEP);
    const traditional = s.style === BuildingStyle.Traditional;
    // ----- on the wall, over people's heads -----
    if (props.has('lanterns')) {
      // A row under the pent roof of a two-storey old house (its board is above the roof); elsewhere
      // a pair on brackets either side of the board, clear of the canopy or tiled eave below it.
      if (traditional && s.openTop >= 2.7) {
        const a = s.open0 + 0.35, b = s.open1 - 0.35, n = Math.max(2, Math.min(4, Math.round((b - a) / 1.5) + 1));
        for (let i = 0; i < n; i++) out.push({ type: 'lantern', x: a + ((b - a) * i) / (n - 1), z: -0.55, w: 0.4, d: 0.4, y: 2.88 - (s.floor - STEP) });
      } else {
        const topY = traditional ? s.band - 0.12 : s.style === BuildingStyle.Commercial ? 4.3 : 3.1;
        for (const side of [-1, 1]) out.push({ type: 'lantern', x: side * (s.half - 0.18), z: -0.38, w: 0.4, d: 0.4, y: topY - (s.floor - STEP) });
      }
    }
    // Out from the corner pier, above the opening; under the pent roof on a two-storey old house.
    if (props.has('cross')) out.push({ type: 'cross', x: s.half - 0.12, z: -0.38, w: 0.1, d: 0.62, y: traditional && s.openTop >= 2.7 ? 2.12 - (s.floor - STEP) : floorTop + 0.15 });
    if (props.has('pole')) out.push({ type: 'pole', x: Math.min(s.half - 0.1, s.open1 + 0.12), z: -0.1, w: 0.16, d: 0.16 });
    // (No 布幌子: a shop with its board over the door hangs no second, upright sign from the wall, in either picture
    // (the user, 11-28; the blade signs went the same way, signs.ts `hidden`). The `flag` prop in the data is passed
    // over; nothing else took its place or its dice, so the other things stand where they stood.)
    // (A chain's own posters are on its glass already: dressGlass.)
    if (props.has('posters') && !s.look?.face?.g && o.door === 'glass' && o.d0 > s.open0 + 0.75) {
      for (const [a, b] of [[s.open0 + 0.06, o.d0], [o.d1, s.open1 - 0.06]]) {
        const w = Math.min(0.6, b - a - 0.15);
        out.push({ type: 'poster', x: (a + b) / 2, z: 0.06, w, d: 0 });
      }
    }
    // A chain's: neon tubes round the board; an ATM through the wall beside a bank's door; menu screens
    // hung inside over the counter; 太二's comics drawn over the front (chainFaces.mjs).
    if (props.has('neon') && s.board) out.push({ type: 'neon', x: 0, z: -0.15, w: s.board.half * 2 + 0.16, d: 0, y: s.board.bottom - (s.floor - STEP) });
    if (props.has('atm') && o.door === 'glass' && s.open1 - 0.06 - o.d1 >= 0.85) out.push({ type: 'atm', x: (o.d1 + s.open1 - 0.06) / 2, z: 0.05, w: Math.min(0.9, s.open1 - 0.06 - o.d1), d: 0 });
    if (props.has('screens') && s.depth > 2.5 && floorTop > 2.0) out.push({ type: 'screens', x: 0, z: Math.min(1.6, s.depth - 0.6), w: Math.min(3.2, s.room1 - s.room0 - 0.6), d: 0 });
    if (s.look?.face?.g === 'comic') out.push({ type: 'comic', x: 0, z: -0.012, w: s.half * 2, d: 0 });
    if (props.has('balloons') && o.d1 - o.d0 >= 0.9) out.push({ type: 'balloons', x: (o.d0 + o.d1) / 2, z: -0.25, w: o.d1 - o.d0 + 0.5, d: 0.3 });
    // ----- standing out on the pavement -----
    const room = this.room(s);
    // Clear of the doors, along the shop's own frontage.
    const keep = o.gaps.map(([a, b]) => [a - 0.45, b + 0.45]);
    const lo = -s.half + 0.2, hi = s.half - 0.2;
    let spans: [number, number][] = [[lo, hi]];
    for (const [a, b] of keep) spans = spans.flatMap(([x0, x1]): [number, number][] => (b <= x0 || a >= x1 ? [[x0, x1]] : [[x0, Math.min(x1, a)], [Math.max(x0, b), x1]].filter(([p, q]) => q - p > 0.05) as [number, number][]));
    // In front of an open shop's counter or a takeaway's ledge, which stand out over the pavement.
    const base = o.w0 !== undefined && (o.door === 'open' || o.door === 'window') ? 0.47 : 0.12;
    const take = (w: number, d: number, type: string, right = false): boolean => {
      if (d + base > room) return false;
      const order = right ? spans.slice().reverse() : spans;
      for (const span of order) {
        if (span[1] - span[0] < w) continue;
        // At the outer end of the span (by the piers), leaving the door's side clear.
        const x = right ? span[1] - w / 2 : span[0] + w / 2, z = -base - d / 2;
        if (!this.clear(s, x, z, w, d)) continue;
        out.push({ type, x, z, w, d });
        if (right) span[1] -= w + 0.1;
        else span[0] += w + 0.1;
        return true;
      }
      return false;
    };
    for (const type of ORDER) {
      if (!props.has(type)) continue;
      const st = STAND[type];
      const sets = type === 'stools' || type === 'tables' ? 2 : 1;
      let placedAny = false;
      for (let i = 0; i < sets; i++) if (take(st.w, st.d, type, type === 'grill' || type === 'lightbox' || i === 1)) placedAny = true;
      if (!placedAny) this.stats.dropped++;
    }
    if (props.has('plants')) {
      for (const right of [false, true]) if (!take(0.45, 0.45, 'plant', right)) this.stats.dropped++;
    }
    if (props.has('crates')) {
      // Crates of fruit along the frontage either side of the way in.
      let any = false;
      for (const span of spans.slice()) {
        const w = Math.min(2.4, span[1] - span[0]);
        if (w < 0.6 || 0.62 + base > room) continue;
        const x = (span[0] + span[1]) / 2, z = -base - 0.31;
        if (!this.clear(s, x, z, w, 0.62)) continue;
        out.push({ type: 'crates', x, z, w, d: 0.62 });
        any = true;
      }
      if (!any) this.stats.dropped++;
    }
    if (props.has('bikes')) {
      // E-bikes for sale, nose to the shop: real parked ones (Fleet), so they can be ridden off.
      let n = 0;
      for (const span of spans) {
        for (let x = span[0] + 0.35; x <= span[1] - 0.35 && n < 4; x += 0.75) {
          const z = -base - 0.9;
          if (1.8 + base > room || !this.clear(s, x, z, 0.5, 1.75)) continue;
          out.push({ type: 'bike', x, z, w: 0.5, d: 1.75 });
          n++;
        }
      }
      if (!n) this.stats.dropped++;
    }
    return out;
  }

  private lightboxSigns(s: Shop, p: Placed, lookFor: (l: SignLook) => number): void {
    const look = s.look!;
    // The whole name when it fits down the box (up to seven characters, drawn smaller the more there are: signPaint.ts
    // drawVertical); a longer one is never cut short (「超大盘大」 of 超大盘大盘鸡 read as nonsense): the box then says what
    // the shop sells, the first two to four characters of its trade, or stays plain in the shop's colour.
    const chars = [...(s.name ?? '')].filter((ch) => /[⺀-鿿]/.test(ch));
    const trade = (look.trade ?? '').split(/[·、\s]/).find((t) => /^[⺀-鿿]{2,4}$/.test(t));
    const text = chars.length && chars.length <= 7 ? chars.join('') : trade ?? '';
    if (!text) return;
    const bg = look.bg[0] === '#' ? look.bg : look.bg === 'none' ? '#d7141f' : '#1a1511';
    const ink = look.ink === 'gold' || look.bg === 'lacquer' || look.bg === 'wood' ? '#f3d98b' : look.bg === 'none' ? '#ffffff' : look.ink;
    const id = lookFor({ bg, ink, font: 'hei', lay: 'vertical' });
    this.addVerticalSigns(s, p.x, p.z, p.w / 2 + 0.008, p.d - 0.08, s.floor - STEP + 0.22, 1.0, id, text);
  }

  /** Lettering on both broad faces of something standing out from the wall (faces along the street). */
  private addVerticalSigns(s: Shop, x: number, z: number, half: number, length: number, bottom: number, height: number, look: number, text: string): void {
    const w = this.world;
    let t = w.signTexts.indexOf(text);
    if (t < 0) { t = w.signTexts.length; w.signTexts.push(text); }
    const r = (v: number) => Math.round(v * 100) / 100;
    for (const side of [1, -1]) {
      // Seen from along the street (+x side), left to right runs from the outer end in to the wall; the other side the reverse.
      const [ax, ay] = toMap(s, x + side * half, side > 0 ? z - length / 2 : z + length / 2);
      const [bx, by] = toMap(s, x + side * half, side > 0 ? z + length / 2 : z - length / 2);
      w.signs.push(r(ax), r(ay), r(bx), r(by), r(bottom), r(height), look, t);
      this.stats.signs++;
    }
  }

  /** Draws the door and what stands outside one shop: lit things into `k`, the rest into `ext`, panes into `glass`. */
  build(k: Kit, ext: Kit, glass: Kit, s: Shop, floor: number): void {
    k.frame(s, floor);
    ext.frame(s, floor);
    glass.frame(s, floor);
    buildDoor(k, ext, glass, s, floor);
    // What stands outside stands on the ground, a step below the floor (STEP, ISSUES B101).
    k.frame(s, floor - STEP);
    ext.frame(s, floor - STEP);
    for (const p of this.placed.get(s.id) ?? []) drawProp(k, ext, s, p);
  }
}

function hash01(n: number): number {
  return (((Math.imul(Math.floor(n * 1000) | 0, 2654435761) ^ 0x5bd1e995) >>> 0) % 1000003) / 1000003;
}

/** Draws one thing outside a shop (local frame already set). */
function drawProp(k: Kit, ext: Kit, s: Shop, p: Placed): void {
  const look = s.look!;
  const { x, z, w, d } = p;
  switch (p.type) {
    case 'lantern': {
      // 红灯笼: a red globe between gilt caps, a tassel below, on a cord.
      const top = p.y!, y1 = top - 0.06, y0 = y1 - 0.34;
      // Hung from the eave above, or from a bracket out of the wall.
      if (z > -0.5) ext.box(x, z / 2, 0.03, -z, top + 0.22, top + 0.26, BLACK);
      // (Swinging in the wind, B273: the lantern and its cord are frontKit's buildLanternCaps and the glow; only the bracket here.)
      if (LANTERN_SWAY) break;
      k.cyl(x, z, 0.012, top - 0.02, top + 0.25, BLACK, 4);
      k.cyl(x, z, 0.1, y1, top, GOLD, 8);
      k.cyl(x, z, 0.16, (y0 + y1) / 2, y1, 0xd12a1e, 10, Tile.White, 0.1);
      k.cyl(x, z, 0.1, y0, (y0 + y1) / 2, 0xd12a1e, 10, Tile.White, 0.16);
      k.cyl(x, z, 0.09, y0 - 0.05, y0, GOLD, 8);
      k.cyl(x, z, 0.02, y0 - 0.22, y0 - 0.05, GOLD, 4);
      break;
    }
    case 'cross': {
      // 绿十字: a green box on a bracket, white crosses on both faces.
      const y0 = p.y!, y1 = y0 + 0.6, ym = (y0 + y1) / 2;
      ext.box(x, -0.03, 0.06, 0.08, ym - 0.03, ym + 0.03, STEEL);
      k.box(x, z, w, d, y0, y1, 0x1f8a3a);
      for (const side of [1, -1]) {
        k.box(x + side * (w / 2 + 0.005), z, 0.01, d * 0.18, y0 + 0.08, y1 - 0.08, 0xffffff);
        k.box(x + side * (w / 2 + 0.005), z, 0.01, d * 0.7, ym - 0.05, ym + 0.05, 0xffffff);
      }
      break;
    }
    case 'pole': {
      // 理发店三色灯柱: red, white and blue bands under a glass dome.
      const y0 = 1.3, band = 0.1;
      ext.box(x, z + 0.05, 0.1, 0.04, y0 - 0.05, y0 + 0.75, STEEL);
      for (let i = 0; i < 7; i++) k.cyl(x, z, 0.07, y0 + i * band, y0 + (i + 1) * band, [0xd7141f, 0xffffff, 0x1f4fa0][i % 3], 8);
      ext.cyl(x, z, 0.08, y0 + 0.7, y0 + 0.76, STEEL, 8);
      ext.cyl(x, z, 0.08, y0 - 0.06, y0, STEEL, 8);
      break;
    }
    case 'poster':
      ext.quad([x - w / 2, 0.95, z - 0.04], [x + w / 2, 0.95, z - 0.04], [x + w / 2, 1.75, z - 0.04], [x - w / 2, 1.75, z - 0.04], [0, 0, -1], 0xffffff, Tile.Posters);
      break;
    case 'balloons': {
      // An opening day's arch of balloons over the door, its top (2.03 m) under an awning or a pent eave (2.32 m at the
      // wall, lower out from it): 2.0 m high it went up through OPPA's awning, balloons on the canvas and floating over it
      // (B244 第四批 bj-wmouth).
      const half = w / 2;
      for (let i = 0; i <= 12; i++) {
        const a = Math.PI * (i / 12), bx = x - Math.cos(a) * half, by = 0.25 + Math.sin(a) * 1.65;
        ext.cyl(bx, z, 0.13, by - 0.13, by + 0.13, [0xe74c3c, 0xf1c40f, 0x3498db, 0x2ecc71][i % 4], 8, Tile.White, 0.13);
      }
      break;
    }
    case 'lightbox': {
      // 立式灯箱: a lit box in the shop's colours, the name down both faces (signs).
      const c = hex(look.bg, 0xd7141f);
      ext.box(x, z, w + 0.04, d + 0.04, 0, 0.18, BLACK);
      k.box(x, z, w, d, 0.18, 1.3, look.bg === 'lacquer' ? 0x1a1511 : look.bg === 'wood' ? 0xa87a45 : c);
      break;
    }
    case 'menu': {
      // 菜单水牌: an A-frame board.
      const h = 0.95, tilt = 0.18;
      ext.quad([x - w / 2, 0, z - d / 2 + 0.02], [x + w / 2, 0, z - d / 2 + 0.02], [x + w / 2, h, z - tilt / 2 + 0.02], [x - w / 2, h, z - tilt / 2 + 0.02], [0, 0.2, -1], 0xffffff, menuTile(s));
      ext.quad([x + w / 2, 0, z + d / 2 - 0.02], [x - w / 2, 0, z + d / 2 - 0.02], [x - w / 2, h, z + tilt / 2 - 0.02], [x + w / 2, h, z + tilt / 2 - 0.02], [0, 0.2, 1], 0x5a4030);
      ext.box(x, z, w + 0.04, 0.05, h - 0.03, h + 0.02, 0x6b4f3a);
      break;
    }
    case 'plant': {
      ext.cyl(x, z, 0.17, 0, 0.36, 0x8a5a3a, 8, Tile.White, 0.21);
      ext.box(x, z, 0.4, 0.4, 0.36, 0.95, 0x3f7a3a, {}, 0.4);
      ext.box(x, z, 0.32, 0.32, 0.7, 1.3, 0x4f8a42, {}, 1.2);
      break;
    }
    case 'fridge': {
      // A drinks fridge out front, the brand's red along its top.
      ext.box(x, z, w, d, 0, 1.68, 0xf4f4f4, { front: Tile.Fridge });
      k.box(x, z, w, d, 1.68, 1.8, 0xd7141f);
      break;
    }
    case 'steamer': {
      // 蒸笼 stacked on a stove.
      ext.box(x, z, w, d, 0, 0.7, 0x7d6b55);
      for (let i = 0; i < 4; i++) ext.cyl(x, z, 0.27, 0.7 + i * 0.12, 0.7 + (i + 1) * 0.12 - 0.01, i % 2 ? 0xd9b77a : 0xcaa56a, 12, Tile.White);
      ext.cyl(x, z, 0.27, 1.18, 1.2, 0xb8945a, 12, Tile.White, 0.12);
      break;
    }
    case 'grill': {
      // 炭烤炉: a long trough on legs, glowing coals on top.
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) ext.box(x + a * (w / 2 - 0.05), z + b * (d / 2 - 0.05), 0.04, 0.04, 0, 0.62, 0x444444);
      ext.box(x, z, w, d, 0.62, 0.84, 0x555555);
      k.box(x, z, w - 0.08, d - 0.08, 0.84, 0.88, 0xe8632b);
      break;
    }
    case 'tank': {
      // 海鲜水箱: fish and crabs in a lit tank.
      ext.box(x, z, w, d, 0, 0.35, 0x6a7a80);
      k.box(x, z, w, d, 0.35, 0.95, 0xffffff, { front: Tile.FishTank, left: Tile.FishTank, right: Tile.FishTank, top: Tile.White });
      break;
    }
    case 'stools': case 'tables': {
      // 塑料凳 round a folding table (烧烤, 大排档); a café's chairs round a small table.
      const café = p.type === 'tables';
      ext.box(x, z, 0.62, 0.62, café ? 0.72 : 0.5, café ? 0.75 : 0.53, café ? 0xc8c2b5 : BLUE);
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) ext.box(x + a * 0.27, z + b * 0.27, 0.03, 0.03, 0, café ? 0.72 : 0.5, café ? 0x999999 : BLUE);
      for (const [a, b] of [[-0.55, 0], [0.55, 0], [0, -0.45]]) {
        const sx = x + a, sz = z + b, c = café ? 0x6b4f3a : RED, seat = café ? 0.45 : 0.3;
        ext.box(sx, sz, 0.3, 0.3, seat - 0.03, seat, c);
        for (const [e, f] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) ext.box(sx + e * 0.12, sz + f * 0.12, 0.025, 0.025, 0, seat - 0.03, c);
        if (café) ext.box(sx + Math.sign(a) * 0.14, sz + (a ? 0 : -0.14), a ? 0.03 : 0.3, a ? 0.3 : 0.03, seat, seat + 0.35, c);
      }
      break;
    }
    case 'umbrella': {
      // 遮阳伞外摆: a parasol over a small table and chairs.
      ext.cyl(x, z, 0.03, 0, 2.2, 0x555555, 4);
      ext.cyl(x, z, 1.0, 2.0, 2.3, 0xefe6d2, 10, Tile.White, 0.05);
      ext.cyl(x, z, 0.35, 0.72, 0.75, 0x6b4f3a, 10);
      for (const a of [-0.6, 0.6]) {
        ext.box(x + a, z, 0.36, 0.36, 0.42, 0.45, 0x6b4f3a);
        for (const [e, f] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) ext.box(x + a + e * 0.15, z + f * 0.15, 0.025, 0.025, 0, 0.42, 0x6b4f3a);
      }
      break;
    }
    case 'neon': {
      // 霓虹: a lit tube round the board, a hand's breadth out from it.
      const c = [0xff3a8a, 0x3ad8ff, 0xff4a3a, 0xffd04a][s.seed % 4], y0 = p.y! - 0.08, y1 = p.y! + (s.board!.top - s.board!.bottom) + 0.08, t = 0.035;
      k.box(x, z, w, t, y0, y0 + t, c);
      k.box(x, z, w, t, y1 - t, y1, c);
      k.box(x - w / 2, z, t, t, y0, y1, c);
      k.box(x + w / 2, z, t, t, y0, y1, c);
      break;
    }
    case 'atm': {
      // 自助取款机 through the wall: a steel panel over the pane, the machine's face lit, a little hood over it.
      const top = Math.min(s.openTop - (s.floor - STEP), 2.2);
      ext.quad([x - w / 2, 0, z], [x + w / 2, 0, z], [x + w / 2, top - 0.06, z], [x - w / 2, top - 0.06, z], [0, 0, -1], 0x9ea3a8);
      k.quad([x - 0.32, 0.85, z - 0.01], [x + 0.32, 0.85, z - 0.01], [x + 0.32, 1.75, z - 0.01], [x - 0.32, 1.75, z - 0.01], [0, 0, -1], 0xffffff, Tile.Atm);
      ext.box(x, z - 0.1, 0.72, 0.2, 1.75, 1.82, 0x6a6e72);
      break;
    }
    case 'screens': {
      // 点餐屏: a row of lit menu screens on a bar from the ceiling.
      const ceil = s.ceiling - (s.floor - STEP), n = Math.max(2, Math.min(4, Math.round(w / 0.9))), sw = w / n;
      ext.box(x, z, w, 0.04, ceil - 0.2, ceil - 0.16, BLACK);
      for (let i = 0; i < n; i++) {
        const a = x - w / 2 + i * sw + 0.04, b = a + sw - 0.08;
        ext.box((a + b) / 2, z + 0.03, b - a + 0.04, 0.04, ceil - 0.7, ceil - 0.18, BLACK);
        k.quad([a, ceil - 0.68, z], [b, ceil - 0.68, z], [b, ceil - 0.2, z], [a, ceil - 0.2, z], [0, 0, -1], 0xffffff, menuTile(s));
      }
      break;
    }
    case 'comic': {
      // 太二: the front round the opening drawn over in black on white, behind the board.
      const band = s.band - (s.floor - STEP), top = s.openTop - (s.floor - STEP), h = s.half;
      for (const [a, b, y0, y1] of [[-h, s.open0, 0, band], [s.open1, h, 0, band], [s.open0, s.open1, top, band]]) {
        if (b - a > 0.05 && y1 - y0 > 0.05) ext.quad([a, y0, z], [b, y0, z], [b, y1, z], [a, y1, z], [0, 0, -1], 0xffffff, [Tile.Comic, Math.max(1, Math.round((b - a) / 1.2)), Math.max(1, Math.round((y1 - y0) / 1.2))]);
      }
      break;
    }
    case 'queue': {
      // 排队栏杆: steel posts with a belt between them, along the front.
      for (const px of [x - w / 2 + 0.1, x, x + w / 2 - 0.1]) {
        ext.cyl(px, z, 0.13, 0, 0.03, 0x555555, 8);
        ext.cyl(px, z, 0.025, 0.03, 0.95, 0xb8bcc0, 6);
      }
      ext.box(x, z, w - 0.2, 0.01, 0.82, 0.9, 0xb3211d);
      break;
    }
    case 'carts': {
      // 购物车: a row nested together, wire baskets on castors, red handles.
      const n = 3;
      for (let i = 0; i < n; i++) {
        const cx = x - w / 2 + 0.3 + i * 0.35;
        ext.box(cx, z, 0.5, 0.5, 0.45, 0.9, 0xa8adb2, { front: Tile.Pegboard, left: Tile.Pegboard, right: Tile.Pegboard });
        ext.box(cx, z, 0.48, 0.48, 0.1, 0.14, 0x8a8e92);
        ext.box(cx - 0.27, z, 0.04, 0.5, 0.95, 1.0, 0xd7141f);
        for (const dz of [-0.2, 0.2]) ext.cyl(cx + 0.2, z + dz, 0.04, 0, 0.1, BLACK, 6);
      }
      break;
    }
    case 'statue': {
      // A fat white figure by the door with a red crown (our own, not the real chain's mascot).
      ext.cyl(x, z, 0.3, 0, 0.12, 0x9a9a9a, 10);
      ext.cyl(x, z, 0.32, 0.12, 0.95, 0xffffff, 10, Tile.White, 0.26);
      ext.cyl(x, z, 0.26, 0.95, 1.4, 0xffffff, 10, Tile.White, 0.18);
      ext.cyl(x, z, 0.14, 1.4, 1.62, 0xd7141f, 6, Tile.White, 0.1);
      ext.box(x, z - 0.24, 0.16, 0.04, 1.12, 1.18, BLACK);
      break;
    }
    case 'crates': {
      // 货箱摆摊: fruit heaped in crates on a low stand.
      ext.box(x, z, w, d, 0, 0.42, 0x8a5a34);
      ext.box(x, z, w - 0.04, d - 0.04, 0.42, 0.56, 0xb0784a, { top: [Tile.Fruit, Math.max(1, Math.round(w / 0.8)), 1] });
      break;
    }
  }
}

