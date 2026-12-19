import { Parapet, RoadClass, RoadStandard, isPaved, standardOf, type WorldData } from './types';
import { SegmentGrid } from './segmentGrid';
import { ribbonEdges } from './meshBuilder';
import { walkWidth } from './pavements';
import { APRON, DECK_LIP, PLANTER_GAP, Paving, SURFACE_Y, VIADUCT_SKIN, roadLevel } from './surfaceLevels';
import { inRing, junctionFills, type JunctionFill } from './junctionFills';
import { asphaltTrims, trimEnds } from './roadTrims';
import { apronOuter, apronRing, laneAprons } from './laneAprons';
import { StationLayout, platformHeight, type Platform } from './stationLayout';
import type { RampartIndex } from './ramparts';

// Street level is y = 0. Canals sit in stone-walled channels below it, and
// bridges hump over them; everything that stands on the ground asks
// Terrain.heightAt for its y.

/** Water surface height relative to the street (m). */
export const WATER_LEVEL = -1.5;
/** Top of the embankment coping stones. */
export const BANK_TOP = 0.18;
/** Paving drawn above a deck's walking height, like feet sinking into road ribbons. */
export const DECK_SKIN = 0.14;
/** Walking height at a deck's ends, just above the road ribbons. */
export const DECK_BASE = 0.04;
/** Arches spring from footings just under the water. */
export const ARCH_SPRING = WATER_LEVEL - 0.3;
/** Walking height of an expressway viaduct (高架) above the street. */
export const VIADUCT_HEIGHT = 9;
/** Depth of a viaduct's box girder below its road surface. */
export const GIRDER = 1.6;
/** Viaduct stretches at least this high leave room underneath; lower ramps are solid embankments. */
export const CLEARANCE = 4.5;
/** Highest a surface can be above someone's feet and still be stepped (or driven) onto. */
export const STEP = 0.6;
/** Height of a viaduct's concrete crash barriers above its road. */
export const BARRIER = 1.1;
/** Low ends of arched decks slope down to the street over this width at their sides. */
export const SKIRT = 0.9;
/** Arched decks get parapets wherever they stand higher than this above the street. */
const RAIL_FROM = 0.3;
/** Street to full height along a viaduct ramp (m). */
const RAMP_LENGTH = 170;
/** How far along a town bridge on piers (东吴桥) its deck takes to come down to the street: its spiral at 苏州大学. */
const TOWN_BRIDGE_RAMP = 55;
/** Spacing of the piers under a viaduct (m). */
const PIER_SPACING = 30;
/** Street to full depth along an underpass (下穿) ramp (m). */
const UNDERPASS_RAMP = 55;
/** An underpass's side walls stand this far outside its carriageway. */
export const CUT_WALL = 0.35;

const CELL = 16;
/** Steepest deck slope allowed, so cars can still drive over. */
const MAX_SLOPE = 0.42;
/** Longest water crossing that still gets a stone arch bridge. */
const MAX_ARCH_SPAN = 130;
/** Longest untagged crossing treated as a culvert rather than a road that is simply wet. */
const MAX_CULVERT = 30;
/** Narrowest minor road cars drive on (as in traffic.ts). */
const CAR_ROAD_WIDTH = 4.5;

/** Spans [from, to, from, to, ...] with [a, b] taken out. */
function subtractSpan(list: number[], a: number, b: number): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < list.length; i += 2) {
    const f = list[i], t = list[i + 1];
    if (t <= a || f >= b) { out.push(f, t); continue; }
    if (f < a) out.push(f, a);
    if (t > b) out.push(b, t);
  }
  return out;
}

export function inFlatRing(x: number, y: number, p: number[]): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A polyline with cumulative lengths, for walking along it by distance. */
export interface Polyline {
  pts: number[];
  cum: number[];
  length: number;
}

export function polyline(pts: number[]): Polyline {
  const cum = [0];
  for (let i = 2; i < pts.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
  return { pts, cum, length: cum[cum.length - 1] };
}

/** Index of the segment containing distance s (clamped to the ends). */
export function segmentAt(p: Polyline, s: number): number {
  let lo = 0, hi = p.cum.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (p.cum[mid] <= s) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Point and unit tangent at distance s: writes [x, y, tx, ty] into out. */
export function sampleAt(p: Polyline, s: number, out: number[]): number[] {
  const i = segmentAt(p, s);
  const ax = p.pts[i * 2], ay = p.pts[i * 2 + 1], bx = p.pts[i * 2 + 2], by = p.pts[i * 2 + 3];
  const len = p.cum[i + 1] - p.cum[i] || 1;
  const t = Math.min(Math.max((s - p.cum[i]) / len, 0), 1);
  out[0] = ax + (bx - ax) * t;
  out[1] = ay + (by - ay) * t;
  out[2] = (bx - ax) / len;
  out[3] = (by - ay) / len;
  return out;
}

/** The part of a polyline between distances a and b. */
function subPolyline(p: Polyline, a: number, b: number): Polyline {
  const tmp = [0, 0, 0, 0];
  sampleAt(p, a, tmp);
  const pts = [tmp[0], tmp[1]];
  for (let i = 1; i < p.cum.length - 1; i++) if (p.cum[i] > a + 0.01 && p.cum[i] < b - 0.01) pts.push(p.pts[i * 2], p.pts[i * 2 + 1]);
  sampleAt(p, b, tmp);
  pts.push(tmp[0], tmp[1]);
  return polyline(pts);
}

function signedArea(ring: number[]): number {
  let s = 0;
  const n = ring.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) s += ring[j * 2] * ring[i * 2 + 1] - ring[i * 2] * ring[j * 2 + 1];
  return s / 2;
}

function oriented(ring: number[], ccw: boolean): number[] {
  if (signedArea(ring) > 0 === ccw) return ring;
  const out: number[] = [];
  for (let i = ring.length - 2; i >= 0; i -= 2) out.push(ring[i], ring[i + 1]);
  return out;
}

const cross = (ax: number, ay: number, bx: number, by: number, px: number, py: number) => (bx - ax) * (py - ay) - (by - ay) * (px - ax);

/**
 * Point-in-water test over the union of all water areas. Rings are oriented
 * with the water on their left, so the winding number counts how many water
 * areas cover a point. Winding numbers are precomputed at grid cell centres;
 * a query only counts the edge crossings between its cell centre and itself.
 * (The "centre" is nudged off the round grid by REF_X, REF_Y: a ring vertex at a
 * round centre made the sweep and the query count the same edge differently, so a
 * whole cell of bank by (515,983) read as water, ISSUES R81.)
 */
const REF_X = 0.0137, REF_Y = 0.0191;
class WaterMask {
  private readonly edges = new SegmentGrid(CELL);
  private readonly x0: number;
  private readonly y0: number;
  private readonly cols: number;
  private readonly rows: number;
  private readonly winding: Int16Array;
  private readonly hasEdges: Uint8Array;

  constructor(rings: number[][], bounds: WorldData['bounds']) {
    const margin = 200;
    this.x0 = Math.floor((bounds.minX - margin) / CELL) * CELL;
    this.y0 = Math.floor((bounds.minY - margin) / CELL) * CELL;
    this.cols = Math.ceil((bounds.maxX + margin - this.x0) / CELL);
    this.rows = Math.ceil((bounds.maxY + margin - this.y0) / CELL);
    this.winding = new Int16Array(this.cols * this.rows);
    this.hasEdges = new Uint8Array(this.cols * this.rows);
    const rowEdges: number[][] = Array.from({ length: this.rows }, () => []);
    const flat: number[] = [];
    for (const ring of rings) {
      const n = ring.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = ring[i * 2], ay = ring[i * 2 + 1], bx = ring[j * 2], by = ring[j * 2 + 1];
        if (ax === bx && ay === by) continue;
        this.edges.add(ax, ay, bx, by, 0);
        const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - this.x0) / CELL)), c1 = Math.min(this.cols - 1, Math.floor((Math.max(ax, bx) - this.x0) / CELL));
        const r0 = Math.max(0, Math.floor((Math.min(ay, by) - this.y0) / CELL)), r1 = Math.min(this.rows - 1, Math.floor((Math.max(ay, by) - this.y0) / CELL));
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) this.hasEdges[r * this.cols + c] = 1;
        // Rows whose centre line this edge may cross.
        const e = flat.length;
        flat.push(ax, ay, bx, by);
        const lo = Math.max(0, Math.ceil((Math.min(ay, by) - this.y0 - REF_Y) / CELL - 0.5));
        const hi = Math.min(this.rows - 1, Math.floor((Math.max(ay, by) - this.y0 - REF_Y) / CELL - 0.5));
        for (let r = lo; r <= hi; r++) rowEdges[r].push(e);
      }
    }
    // Sweep each row of cell centres from the east: an upward edge adds one
    // to the winding of every point west of it, a downward edge subtracts one.
    const xs: number[] = [], dirs: number[] = [], order: number[] = [];
    for (let r = 0; r < this.rows; r++) {
      const yc = this.y0 + (r + 0.5) * CELL + REF_Y;
      xs.length = dirs.length = order.length = 0;
      for (const e of rowEdges[r]) {
        const ax = flat[e], ay = flat[e + 1], bx = flat[e + 2], by = flat[e + 3];
        if (ay <= yc === by <= yc) continue;
        xs.push(ax + ((yc - ay) * (bx - ax)) / (by - ay));
        dirs.push(by > ay ? 1 : -1);
        order.push(order.length);
      }
      order.sort((a, b) => xs[b] - xs[a]);
      let w = 0, k = 0;
      for (let c = this.cols - 1; c >= 0; c--) {
        const xc = this.x0 + (c + 0.5) * CELL + REF_X;
        while (k < order.length && xs[order[k]] > xc) w += dirs[order[k++]];
        this.winding[r * this.cols + c] = w;
      }
    }
  }

  contains(x: number, y: number): boolean {
    const c = Math.floor((x - this.x0) / CELL), r = Math.floor((y - this.y0) / CELL);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return false;
    const idx = r * this.cols + c;
    let w = this.winding[idx];
    if (this.hasEdges[idx]) {
      const cx = this.x0 + (c + 0.5) * CELL + REF_X, cy = this.y0 + (r + 0.5) * CELL + REF_Y;
      this.edges.forEachNear(Math.min(cx, x), Math.min(cy, y), Math.max(cx, x), Math.max(cy, y), (i, s) => {
        const ax = s[i], ay = s[i + 1], bx = s[i + 2], by = s[i + 3];
        const d1 = cross(ax, ay, bx, by, cx, cy), d2 = cross(ax, ay, bx, by, x, y);
        if (d1 > 0 === d2 > 0) return;
        const d3 = cross(cx, cy, x, y, ax, ay), d4 = cross(cx, cy, x, y, bx, by);
        if (d3 > 0 === d4 > 0) return;
        // Water is on the left of each edge: leaving the left side exits one area.
        w += d1 > 0 ? -1 : 1;
      });
    }
    return w > 0;
  }

  /** False only when the box certainly holds no water (cheap early-out for scans). */
  mayTouch(minX: number, minY: number, maxX: number, maxY: number): boolean {
    const c0 = Math.max(0, Math.floor((minX - this.x0) / CELL)), c1 = Math.min(this.cols - 1, Math.floor((maxX - this.x0) / CELL));
    const r0 = Math.max(0, Math.floor((minY - this.y0) / CELL)), r1 = Math.min(this.rows - 1, Math.floor((maxY - this.y0) / CELL));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const idx = r * this.cols + c;
        if (this.hasEdges[idx] || this.winding[idx] > 0) return true;
      }
    }
    return false;
  }
}

/** One arch opening of a bridge: centre and half span along the deck, and the intrados crown height. */
export interface Arch {
  m: number;
  half: number;
  crown: number;
}

/**
 * Where a road crosses water: a stone arch bridge (arched) or a flat slab
 * (untagged culverts, long garden footbridges). Distances s run along the
 * deck's centreline from one end to the other.
 */
/** The asphalt a road's flat decks are surfaced in, by its standard. */
const toneOf = (r: { k: RoadClass; s?: RoadStandard }): number => Math.min(standardOf(r) ?? RoadStandard.Lane, RoadStandard.Lane);

export interface Deck {
  /** 平江路's own slab bridges over its side canals' mouths and 干将河 at its south end (its fb roads, B237): the 0.45 m granite slab parapet, no posts. */
  pjSlab?: boolean;
  line: Polyline;
  /** Half width of the walkable surface (the road's half width). */
  hw: number;
  /** Extent of the water under the deck. */
  s0: number;
  s1: number;
  arched: boolean;
  /** Crown height above the street; the hump peaks over the middle of the water (a moat bridge's slab rises a little too). */
  rise: number;
  crest: number;
  arches: Arch[];
  /** How many arches, when the bridge says (RoadData.ar). */
  archCount?: number;
  /** Level at `rise` all across the water, the approaches on land rising to it (RoadData.bf: 阊门 north). */
  plateau?: boolean;
  /**
   * A plateau's level top run on this far past the water at its start and end before its flight down (m): 沧浪亭's slab
   * bridge, level on over the raised landing and through the gate before its steps down inside (CANGLANG_BRIDGE, B247).
   */
  level?: [number, number];
  /**
   * A tall footbridge with one arch at the start of the water (RoadData.aw, 吴门桥 B204): the arch's width; the crown
   * over it, and straight flights of steps (canals.ts draws them square) up to a level top this long either side of it.
   */
  archWidth?: number;
  flights?: number;
  /** Parapet height above the deck (0 = none). */
  rail: number;
  /** Stretches with a parapet on the left (0) and right (1) side, as [from, to] pairs. */
  rails: [number[], number[]];
  k: RoadClass;
  /** Over an underpass cutting rather than water: a thin slab without piers. */
  overpass?: boolean;
  /** Width of the pavement carried along each side, within hw (人民路 over 乐桥); the carriageway is the rest. */
  walk?: number;
  /** Asphalt of a flat deck, by the road's standard: 0 大马路, 1 小马路, 2 小巷 (ground.ts ASPHALT). */
  tone?: number;
  /** On a street paved in stone (老巷): stone slabs on top though cars cross, no tarmac. */
  paved?: boolean;
  /** A moat bridge's parapet (canals.ts draws it): granite posts with carved panels or with iron lattice between. */
  parapet?: Parapet;
  /** Steel tied arches this far either side of the centre line (齐门大桥). */
  tied?: number;
  /** A moat bridge's carriageways and what divides them (MoatBridgeData cw and m), for canals.ts to paint and fence. */
  lanes?: number[];
  median?: number;
  /** Raised this far all over (a bridge's terrace level with its pavements, WorldData.bridgeWalks). */
  lift?: number;
  /**
   * A level deck's walking height at its two ends, where the street it lands on is a little lower or higher than the
   * deck (Terrain.rampDeckEnds): the deck slopes to it over DECK_RAMP, so no kerb of stone stands across the road (修A, R93).
   */
  ends?: [number, number];
}

/** How far in from each end a level deck slopes from the street's height to its own (m; Deck.ends). */
export const DECK_RAMP = 1.2;


/** Narrowest road (m) that cars use, so its bridge is a road bridge (as in traffic.ts). */
const CAR_ROAD = 4.5;

/** A bridge paved in stone slabs, not tarmac (canals.ts draws it so): an arch, an old lane's, a footbridge, a narrow one,
 *  平江河's half-metre slab bridges however wide (积庆桥, 众安桥 7–8 m: B237). */
export const stoneDeck = (d: Deck): boolean => d.arched || !!d.paved || d.k > RoadClass.Minor || d.hw * 2 < CAR_ROAD || (!!d.plateau && d.rise < 1);

/** Depth of a flat deck's slab under its tarmac over the water, and of a moat bridge's girder (canals.ts draws them). */
export const DECK_SLAB = 0.45;
export const MOAT_SLAB = 0.95;

/** A moat bridge's pavements stand this far above its tarmac (as KERB_HEIGHT in pavements.ts). */
export const MOAT_KERB = 0.15;

/** Height of a moat bridge's parapet above its deck (to the rail; the posts stand a little higher). */
export const MOAT_PARAPET = 1.1;

/** Walking height on a deck at distance s. */
export function deckHeight(d: Deck, s: number): number {
  if (!d.arched && !d.rise) {
    const base = DECK_BASE + (d.lift ?? 0);
    if (!d.ends) return base;
    // Sloped to the street at each end, in a straight line (canals.ts draws a vertex at each slope's top).
    const L = d.line.length, R = deckRamp(d);
    let h = base;
    if (s < R) h += (d.ends[0] - base) * (1 - Math.max(s, 0) / R);
    if (L - s < R) h += (d.ends[1] - base) * (1 - Math.max(L - s, 0) / R);
    return h;
  }
  const L = d.line.length;
  if (d.flights !== undefined) {
    // Straight flights up to the level top (吴门桥).
    const a = d.crest - d.flights, b = d.crest + d.flights;
    const g = s <= a ? s / Math.max(a, 0.01) : s >= b ? (L - s) / Math.max(L - b, 0.01) : 1;
    return DECK_BASE + d.rise * Math.min(Math.max(g, 0), 1);
  }
  if (d.plateau) {
    // (平江河's half-metre slab bridges: a straight flight of even steps up to the level slab, B238 — the eased curve
    // gave treads of every depth, read as a wedge of a ramp, 判官 12-07 第 7 项.)
    if (d.rise < 1) {
      const a = d.s0 - (d.level?.[0] ?? 0), b = d.s1 + (d.level?.[1] ?? 0);
      const run = pjFlight(d.rise), g = s < a ? 1 - (a - s) / run : s > b ? 1 - (s - b) / run : 1;
      return DECK_BASE + d.rise * Math.min(Math.max(g, 0), 1);
    }
    const g = s < d.s0 ? s / Math.max(d.s0, 0.01) : s > d.s1 ? (L - s) / Math.max(L - d.s1, 0.01) : 1;
    return DECK_BASE + (d.rise * (1 - Math.cos(Math.PI * Math.min(Math.max(g, 0), 1)))) / 2;
  }
  const f = s <= d.crest ? s / d.crest : (L - s) / (L - d.crest);
  return DECK_BASE + (d.rise * (1 - Math.cos(Math.PI * Math.min(Math.max(f, 0), 1)))) / 2;
}

/**
 * 平江河's half-metre slab bridges (B238): three even risers at each end, a tread of PJ_TREAD each (pj_commons_19 建新巷,
 * granite steps up to the slab); the flight's length for a deck `rise` high.
 */
export const PJ_RISERS = 3, PJ_TREAD = 0.34;

// ---------- 沧浪亭 (二级清单「沧浪亭」, ISSUES B247) ----------
/**
 * 沧浪亭's slab bridge from 沧浪亭街 to the gate: its level over the street (three steps of PJ_TREAD up from the street at
 * the north end), how far its level top runs on past the water at the gate's end (over the landing, through the door:
 * scenicGates.ts CL_GATE face + thick + a step), its parapet's height (square stone posts carrying one thick rail,
 * bridge_2022-01_h200_p-20).
 */
export const CANGLANG_BRIDGE = { rise: 0.45, level: 2.1, rail: 0.62 } as const;
/** The scenic gate kind of 沧浪亭 (scenicGates.ts SCENIC.CANGLANG; not imported: that file imports this one's users). */
const CANGLANG_KIND = 6;
/** Where 沧浪亭's gate is, if this road is its bridge (a flagged slab bridge, `fb`, ending at the gate). */
export function canglangBridge(world: WorldData, r: { fb?: number; b?: number; p: number[] }): { x: number; y: number; ang: number } | null {
  if (r.fb !== 1 || !r.b) return null;
  const g = world.scenicGates ?? [];
  for (let i = 0; i + 6 < g.length; i += 7) {
    if (g[i + 3] !== CANGLANG_KIND) continue;
    const n = r.p.length;
    if (Math.min(Math.hypot(r.p[0] - g[i], r.p[1] - g[i + 1]), Math.hypot(r.p[n - 2] - g[i], r.p[n - 1] - g[i + 1])) < 1.5) return { x: g[i], y: g[i + 1], ang: g[i + 2] };
  }
  return null;
}
export const pjFlight = (rise: number): number => (rise > 0 ? PJ_RISERS * PJ_TREAD : 0);

/** Length of a level deck's slope at each end (Deck.ends): DECK_RAMP, or half a short deck. */
export function deckRamp(d: Deck): number {
  return Math.min(DECK_RAMP, d.line.length / 2);
}

/** Height of an arch's underside at s, or null outside the opening. */
export function archUnderside(a: Arch, s: number): number | null {
  const u = (s - a.m) / a.half;
  if (u <= -1 || u >= 1) return null;
  return ARCH_SPRING + (a.crown - ARCH_SPRING) * Math.sqrt(1 - u * u);
}

function archRise(k: RoadClass, span: number): number {
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
  switch (k) {
    case RoadClass.Major: return clamp(0.4 + span * 0.012, 0.5, 1.2);
    case RoadClass.Medium: return clamp(0.6 + span * 0.03, 0.8, 1.8);
    case RoadClass.Minor: return clamp(0.8 + span * 0.09, 1.2, 2.6);
    default: return clamp(0.9 + span * 0.12, 1.4, 3.0);
  }
}

/**
 * One OSM way of an elevated expressway. Heights ramp from the street where
 * it meets ordinary roads up to VIADUCT_HEIGHT; below CLEARANCE the ramp is a
 * solid embankment between retaining walls, above it there is room underneath.
 */
export interface Viaduct {
  road: number;
  line: Polyline;
  /** Walking height at each vertex of the line. */
  h: number[];
  hw: number;
  k: RoadClass;
  /** A town bridge on piers (东吴桥, RoadData.vd), not an expressway: a balustrade and lamps, a yellow centre line. */
  town?: boolean;
  /** A cutting's road: its direction (RoadData.o), its 路面表 stretches (RoadData.sg, metres along `line`) and a floor of poured concrete (hb 5). */
  oneway?: 1 | -1;
  sg?: number[];
  cement?: boolean;
}

/** Walking height on a viaduct at distance s along it. */
export function viaductHeight(v: Viaduct, s: number): number {
  const i = segmentAt(v.line, s);
  const len = v.line.cum[i + 1] - v.line.cum[i] || 1;
  const t = Math.min(Math.max((s - v.line.cum[i]) / len, 0), 1);
  return v.h[i] + (v.h[i + 1] - v.h[i]) * t;
}

/** A column under a viaduct, with a cap beam across the deck. */
export interface Pier {
  x: number;
  y: number;
  /** Unit direction of the deck above. */
  tx: number;
  ty: number;
  /** Underside of the girder it carries. */
  top: number;
  /** Half length of the cap beam, across the deck. */
  half: number;
  /** Stands in a canal: the column goes down below the water. */
  wet: boolean;
}

/** Pier column footprint: half extents along and across the deck. */
export const PIER_SIZE = [0.8, 1.0] as const;

const smoothstep = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/** Tiny binary min-heap of [id, priority] for Dijkstra. */
class Heap {
  private ids: number[] = [];
  private keys: number[] = [];
  get size(): number {
    return this.ids.length;
  }
  push(id: number, k: number): void {
    const ids = this.ids, keys = this.keys;
    let i = ids.length;
    ids.push(id);
    keys.push(k);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= k) break;
      ids[i] = ids[p];
      keys[i] = keys[p];
      i = p;
    }
    ids[i] = id;
    keys[i] = k;
  }
  /** Removes the smallest entry; returns its id (its priority is left in `lastKey`). */
  pop(): number {
    const ids = this.ids, keys = this.keys;
    const top = ids[0];
    this.lastKey = keys[0];
    const id = ids.pop()!, k = keys.pop()!;
    const n = ids.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= n) break;
        if (c + 1 < n && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= k) break;
        ids[i] = ids[c];
        keys[i] = keys[c];
        i = c;
      }
      ids[i] = id;
      keys[i] = k;
    }
    return top;
  }
  lastKey = 0;
}

/** A stretch of canal edge with water on one side. */
export interface BankRun {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Unit normal pointing into the water. */
  nx: number;
  ny: number;
  /** Under a deck: no coping stones drawn on top. */
  underDeck: boolean;
  /** Inside a deck's walkway, so it isn't a wall: the only way across a canal is a bridge. */
  passable: boolean;
}

const key = (x: number, y: number) => `${x},${y}`;

/**
 * Height of the garden hills (WorldData.mounds, [cx, cy, rx, ry, angle, height] each) at a point: a smooth dome,
 * level with the ground at its foot (ISSUES G13). Shared by Terrain (where feet stand) and ground.ts (what is drawn).
 */
export function moundHeight(mounds: readonly number[], x: number, y: number): number {
  let h = 0;
  for (let i = 0; i + 5 < mounds.length; i += 6) {
    const cx = mounds[i], cy = mounds[i + 1], rx = mounds[i + 2], ry = mounds[i + 3], a = mounds[i + 4], top = mounds[i + 5];
    const dx = x - cx, dy = y - cy, c = Math.cos(a), s = Math.sin(a);
    const u = (dx * c + dy * s) / rx, v = (-dx * s + dy * c) / ry, d2 = u * u + v * v;
    if (d2 < 1) h = Math.max(h, top * (1 - d2) * (1 - d2));
  }
  return h;
}

/** Something standing on the ground, and where followGround last asked for its height. */
export interface Grounded {
  x: number;
  y: number;
  z: number;
  gx?: number;
  gy?: number;
  gz?: number;
}

/** The lanes' strips out to the walls by cell of this many metres (Terrain.apronAt). */
const APRON_CELL = 4;
const apronKey = (gx: number, gy: number): number => (gx + 32768) * 65536 + (gy + 32768);

export class Terrain {
  readonly decks: Deck[] = [];
  readonly banks: BankRun[] = [];
  readonly viaducts: Viaduct[] = [];
  /** Underpass carriageways: like viaducts, with heights below the street. */
  readonly cuts: Viaduct[] = [];
  readonly piers: Pier[] = [];
  /** Indices of the roads carried by viaducts. */
  readonly elevated = new Set<number>();
  /** Water areas as rings with the water on their left (polygon outers, holes, canal ribbons). */
  readonly waterRings: number[][] = [];
  /** 苏州站南广场 (ISSUES B74): its layout, and the landings' pontoons and gangways people stand on over the water. */
  readonly station: StationLayout | null;
  readonly platforms: Platform[];
  private readonly mask: WaterMask;
  private readonly deckGrid = new SegmentGrid(32);
  private maxHw = 0;
  private readonly tmp = [0, 0, 0, 0];
  private readonly nearDecks = new Map<number, [number, number]>();
  private readonly viaductGrid = new SegmentGrid(32);
  private viaductHw = 0;
  private readonly cutGrid = new SegmentGrid(32);
  private cutHw = 0;
  /** Street-level road ribbons as drawn (ground.ts, pavedStreets.ts): payload = road index. */
  private readonly roadGrid = new SegmentGrid(16);
  private readonly roadHw = new Map<number, number>();
  private readonly roadY = new Map<number, number>();
  /** The roads not paved in asphalt (ISSUES V41): their paving, and the half width of asphalt down the middle (殿基巷's, `hs`; 0 none). */
  private readonly roadPaving = new Map<number, [Paving, number]>();
  /** The road ribbons as their surfaces are drawn (a street's asphalt stopping short where it ends on paving): payload = road index. */
  private readonly paveGrid = new SegmentGrid(16);
  private maxRoadHw = 0;
  /** The asphalt under junctions (junctionFills.ts): rings and heights, by their boxes in fillGrid. */
  private readonly fills: JunctionFill[] = [];
  private readonly fillGrid = new SegmentGrid(16);
  /**
   * The lanes' strips out to the walls (丙3, ISSUES R91, laneAprons.ts): rings, their lane's height and paving, by 4 m
   * cell. Asked only off every street's own surface (bare ground), so the people and cars on the streets pay nothing.
   */
  private readonly aprons: { ring: number[]; y: number; paving: Paving }[] = [];
  private readonly apronCells = new Map<number, number[]>();

  /** The old town's edge (the moat), when the map has one. */
  private townRing: number[] | null = null;
  private pavements: { contains(x: number, y: number): boolean } | null = null;
  private kerb = 0;

  private floors: ((x: number, y: number) => number | null) | null = null;
  /** Garden hills (WorldData.mounds): [cx, cy, rx, ry, angle, height] each. */
  private mounds: number[] = [];

  /** Up on the city walls (ISSUES B75): their walkways, the gates' bases and the stairs. */
  private ramparts: RampartIndex | null = null;

  /** The city walls' walkable tops and stairs (ramparts.ts): someone stands on them once up there. */
  setRamparts(index: RampartIndex): void {
    this.ramparts = index;
  }

  /** Garden hills: the ground rises over them (ISSUES G13). */
  setMounds(mounds: number[]): void {
    this.mounds = mounds;
  }

  /** How far a garden hill lifts the ground here (0 off every hill). */
  moundAt(x: number, y: number): number {
    return moundHeight(this.mounds, x, y);
  }

  /** Paving laid over the bare ground (苏州博物馆's forecourt, ISSUES B202): inside a ring, at least its y. */
  private pads: { ring: number[]; y: number; hl?: number[][]; sl?: number[] }[] = [];
  private padGrid = new SegmentGrid(18);
  setPads(pads: { ring: number[]; y: number }[]): void {
    this.pads = pads;
    this.padGrid = new SegmentGrid(18);
    pads.forEach(({ ring }, i) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < ring.length; k += 2) {
        x0 = Math.min(x0, ring[k]); y0 = Math.min(y0, ring[k + 1]);
        x1 = Math.max(x1, ring[k]); y1 = Math.max(y1, ring[k + 1]);
      }
      this.padGrid.add(x0, y0, x1, y1, i);
    });
  }

  /**
   * More pads after setPads, holes left out of them (a hole's point stands on whatever is there): the paving and the lawns
   * behind the pavements (WorldData.verges, Pavements.setVerges; 沿街不留裸地). A sloped one (`sl` [ax, ay, bx, by, ya, yb]:
   * ya at a, yb at b, in between along a→b) is what one stands on inside it, above or below what is there: the ramps
   * down from the pavements' ends at the lane mouths (Pavements, 沿街不留裸地 第二轮).
   */
  addPads(pads: { ring: number[]; y: number; hl?: number[][]; sl?: number[] }[]): void {
    for (const pad of pads) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < pad.ring.length; k += 2) {
        x0 = Math.min(x0, pad.ring[k]); y0 = Math.min(y0, pad.ring[k + 1]);
        x1 = Math.max(x1, pad.ring[k]); y1 = Math.max(y1, pad.ring[k + 1]);
      }
      this.pads.push(pad);
      this.padGrid.add(x0, y0, x1, y1, this.pads.length - 1);
    }
  }

  /** Shop floors: inside a shop's room (see shops.ts) the ground is its floor. */
  setFloors(floors: (x: number, y: number) => number | null): void {
    this.floors = floors;
  }

  /** On a raised pavement (or a green belt's kerb, a dock's pad: what setPavements was given). */
  onPavement(x: number, y: number): boolean {
    return !!this.pavements?.contains(x, y);
  }

  /** Raised pavements: people and vehicles on them stand at `kerb` (their drawn top, PAVEMENT_TOP). */
  setPavements(pavements: { contains(x: number, y: number): boolean }, kerb: number): void {
    this.pavements = pavements;
    this.kerb = kerb;
    // A deck that runs into a pavement, not onto the street, keeps its level end (rampDeckEnds).
    const t = [0, 0, 0, 0];
    for (const d of this.decks) {
      if (!d.ends) continue;
      for (const k of [0, 1]) {
        sampleAt(d.line, k ? d.line.length : 0, t);
        const dir = k ? 1 : -1;
        if (pavements.contains(t[0] + t[2] * dir * 0.6, t[1] + t[3] * dir * 0.6)) d.ends[k] = DECK_BASE;
      }
      if (d.ends[0] === DECK_BASE && d.ends[1] === DECK_BASE) d.ends = undefined;
    }
  }

  /** `landings`: more platforms over the water than the station's (苏州博物馆's terrace behind 中央大厅, museumHall.ts, ISSUES B203). */
  constructor(world: WorldData, landings: Platform[] = []) {
    for (const w of world.water.polys) {
      this.waterRings.push(oriented(w.p, true));
      for (const h of w.hl ?? []) this.waterRings.push(oriented(h, false));
    }
    for (const l of world.water.lines) {
      if (l.p.length < 4) continue;
      const { left, right } = ribbonEdges(l.p, l.w);
      const ring = left.slice();
      for (let i = right.length - 2; i >= 0; i -= 2) ring.push(right[i], right[i + 1]);
      this.waterRings.push(oriented(ring, true));
    }
    this.mask = new WaterMask(this.waterRings, world.bounds);
    this.buildViaducts(world);
    this.buildCuts(world);
    this.buildDecks(world);
    this.station = StationLayout.of(world);
    this.platforms = [...(this.station?.platforms ?? []), ...landings];
    this.buildBanks();
    this.buildPiers(world);
    this.buildRoadSurfaces(world);
    this.rampDeckEnds();
  }

  /**
   * A level deck lies a slab's skin up (DECK_BASE + DECK_SKIN, 0.18 m), the streets it lands on 0.07–0.13 m: a step
   * of 5–11 cm across the road at each end, its face drawn in stone, as if a kerb ran across (sample look s109, 修A
   * R93). Each end that lands on a street (not on another deck, not in the water) slopes to that street's height
   * over DECK_RAMP. Not a bridge's terraces (lift: level with the pavements), nor a hump; an end running into a
   * pavement is put back level by setPavements (the pavements come later).
   */
  private rampDeckEnds(): void {
    const t = [0, 0, 0, 0];
    for (const d of this.decks) {
      if (d.arched || d.rise || d.lift) continue;
      const L = d.line.length, base = DECK_BASE;
      const ends: [number, number] = [base, base];
      for (const k of [0, 1]) {
        sampleAt(d.line, k ? L : 0, t);
        const dir = k ? 1 : -1, ox = t[0] + t[2] * dir * 0.6, oy = t[1] + t[3] * dir * 0.6;
        if (this.deckHeightAt(ox, oy) !== null || this.mask.contains(ox, oy)) continue;
        const road = this.roadSurfaceAt(ox, oy);
        if (road <= 0) continue;
        ends[k] = road + DECK_LIP - DECK_SKIN;
      }
      if (ends[0] !== base || ends[1] !== base) d.ends = ends;
    }
  }

  /**
   * The road ribbons people and vehicles stand on, at the heights ground.ts draws them: each road
   * class a little higher than the one below, the paved streets and their aprons, lanes run on to
   * the walls. (Elevated and sunk roads have their own decks: viaducts.)
   */
  private buildRoadSurfaces(world: WorldData): void {
    const trim = asphaltTrims(world.roads);
    world.roads.forEach((r, i) => {
      if (this.elevated.has(i) || r.p.length < 4) return;
      const s = standardOf(r);
      let hw = r.w / 2, y = roadLevel(r.s, r.k);
      if (isPaved(s)) { hw += APRON; y = SURFACE_Y.road[RoadClass.Pedestrian]; }
      else if (s === RoadStandard.Lane && (r.w < 5.5 || r.nw)) hw += APRON;
      else if (s !== null && r.m) hw += r.m === 3 ? PLANTER_GAP / 2 + 0.05 : 0.2;
      this.roadHw.set(i, hw);
      this.roadY.set(i, y);
      // (Brick lanes' pavers by their bond, R61; asphalt down the middle the lane's width less SIDE_IN either side, as ground.ts draws it.)
      const paving = s === RoadStandard.Stone ? Paving.Slabs : s === RoadStandard.OldLane ? Paving.Setts : s === RoadStandard.Pedestrian ? Paving.Tiles
        : r.hb === 4 ? Paving.OldPavers : r.hb || r.hs ? Paving.Pavers : Paving.Asphalt;
      if (paving !== Paving.Asphalt) this.roadPaving.set(i, [paving, r.hs ? r.w / 2 - 0.8 : 0]);
      // (A street's asphalt as ground.ts draws it: stopping short where it ends on paving, the paving carried across.)
      const drawn = isPaved(s) || r.hb ? r.p : trimEnds(r.p, trim(r, 0), trim(r, r.p.length - 2));
      for (let j = 0; j + 3 < drawn.length; j += 2) this.paveGrid.add(drawn[j], drawn[j + 1], drawn[j + 2], drawn[j + 3], i);
      this.maxRoadHw = Math.max(this.maxRoadHw, hw);
      for (let j = 0; j + 3 < r.p.length; j += 2) this.roadGrid.add(r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3], i);
    });
    for (const a of laneAprons(world)) {
      if (this.elevated.has(a.road)) continue;
      const ring = apronRing(world, a, undefined, apronOuter(world, a)), y = this.roadY.get(a.road), paving = this.roadPaving.get(a.road)?.[0] ?? Paving.Asphalt;
      if (y === undefined) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < ring.length; i += 2) { x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); y0 = Math.min(y0, ring[i + 1]); y1 = Math.max(y1, ring[i + 1]); }
      for (let gx = Math.floor(x0 / APRON_CELL); gx <= Math.floor(x1 / APRON_CELL); gx++) {
        for (let gy = Math.floor(y0 / APRON_CELL); gy <= Math.floor(y1 / APRON_CELL); gy++) {
          const k = apronKey(gx, gy), list = this.apronCells.get(k);
          if (list) list.push(this.aprons.length); else this.apronCells.set(k, [this.aprons.length]);
        }
      }
      // (An asphalt lane's strip is its concrete band out to the walls: a bike rolls on it as on the band, asphalt.)
      this.aprons.push({ ring, y, paving });
    }
    for (const f of junctionFills(world.roads, this.elevated)) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < f.ring.length; i += 2) { x0 = Math.min(x0, f.ring[i]); x1 = Math.max(x1, f.ring[i]); y0 = Math.min(y0, f.ring[i + 1]); y1 = Math.max(y1, f.ring[i + 1]); }
      this.fillGrid.add(x0, y0, x1, y1, this.fills.length);
      this.fills.push(f);
    }
  }

  /** Drawn height of the street surface at a point: the top road ribbon over it, or 0 on bare ground. */
  roadSurfaceAt(x: number, y: number): number {
    let top = 0;
    const r = this.maxRoadHw;
    this.roadGrid.forEachNear(x - r, y - r, x + r, y + r, (i, s) => {
      const road = s[i + 4], h = this.roadY.get(road)!;
      if (h <= top) return;
      const ax = s[i], ay = s[i + 1], dx = s[i + 2] - ax, dy = s[i + 3] - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / len2, 0), 1) : 0;
      if (Math.hypot(x - ax - dx * t, y - ay - dy * t) <= this.roadHw.get(road)!) top = h;
    });
    this.fillGrid.forEachNear(x, y, x, y, (i, s) => {
      const f = this.fills[s[i + 4]];
      if (f.y > top && x >= Math.min(s[i], s[i + 2]) && x <= Math.max(s[i], s[i + 2]) && y >= Math.min(s[i + 1], s[i + 3]) && y <= Math.max(s[i + 1], s[i + 3]) && inRing(x, y, f.ring)) top = f.y;
    });
    // (Off every street's own surface: a lane's strip out to the walls, 丙3.)
    if (top === 0 && this.aprons.length) {
      const a = this.apronAt(x, y);
      if (a) top = a.y;
    }
    return top;
  }

  /** The lane's strip out to the walls at a point (丙3, laneAprons.ts), or null. */
  private apronAt(x: number, y: number): { ring: number[]; y: number; paving: Paving } | null {
    const list = this.apronCells.get(apronKey(Math.floor(x / APRON_CELL), Math.floor(y / APRON_CELL)));
    if (list) for (const i of list) if (inRing(x, y, this.aprons[i].ring)) return this.aprons[i];
    return null;
  }

  /** Whether a lane's strip out to the walls (丙3) covers the point: the regression checks. */
  onLaneApron(x: number, y: number): boolean {
    return this.apronAt(x, y) !== null;
  }

  /**
   * What the ground is paved with at a point, for how it shakes a bike or scooter rolling over it (vehicles/rattle.ts,
   * ISSUES V41): a bridge's (stone, or a road bridge's tarmac and pavements), a raised pavement's tiles, or the top
   * street's as drawn there (setts, slabs, tiles, a brick lane's pavers; asphalt over a junction); else asphalt.
   */
  pavingAt(x: number, y: number): Paving {
    for (const [deck, [along, dist]] of this.closestOnDecks(x, y, this.maxHw)) {
      const d = this.decks[deck];
      if (along < 0 || along > d.line.length || dist > d.hw + 0.05) continue;
      if (stoneDeck(d)) return Paving.Slabs;
      return d.walk && dist > d.hw - d.walk ? Paving.Sidewalk : Paving.Asphalt;
    }
    if (this.pavements?.contains(x, y)) return Paving.Sidewalk;
    // The top street's surface over the point; of two at one level, asphalt (a brick lane's bricks start at the
    // edge of the streets it meets, R61).
    let top = -1, paving: Paving = Paving.Asphalt;
    const r = this.maxRoadHw;
    this.paveGrid.forEachNear(x - r, y - r, x + r, y + r, (i, s) => {
      const id = s[i + 4], h = this.roadY.get(id)!;
      if (h < top) return;
      const ax = s[i], ay = s[i + 1], dx = s[i + 2] - ax, dy = s[i + 3] - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / len2, 0), 1) : 0;
      const d = Math.hypot(x - ax - dx * t, y - ay - dy * t);
      if (d > this.roadHw.get(id)!) return;
      const p = this.roadPaving.get(id), here = p && d >= p[1] ? p[0] : Paving.Asphalt;
      if (h > top || here === Paving.Asphalt) paving = here;
      top = h;
    });
    // (Off every street: a lane's strip out to the walls, 丙3.)
    if (top < 0) return this.aprons.length ? this.apronAt(x, y)?.paving ?? Paving.Asphalt : Paving.Asphalt;
    if (paving === Paving.Asphalt) return paving;
    // Under a junction's asphalt drawn over it.
    let fill = false;
    this.fillGrid.forEachNear(x, y, x, y, (i, s) => { if (!fill && this.fills[s[i + 4]].y > top && inRing(x, y, this.fills[s[i + 4]].ring)) fill = true; });
    return fill ? Paving.Asphalt : paving;
  }

  /** On the asphalt under a junction (junctionFills.ts), drawn where no street's own surface is. */
  junctionFillAt(x: number, y: number): boolean {
    let hit = false;
    this.fillGrid.forEachNear(x, y, x, y, (i, s) => { if (!hit && inRing(x, y, this.fills[s[i + 4]].ring)) hit = true; });
    return hit;
  }

  /** True inside a canal, river or pond (bridges don't count: see heightAt). */
  inWater(x: number, y: number): boolean {
    return this.mask.contains(x, y);
  }

  /**
   * Height of whatever one stands on at a map point: street, bridge deck,
   * viaduct or the water surface. Where a viaduct passes overhead, `ref` (the
   * height of the feet a moment ago) decides between the deck and the street
   * below it: a surface counts if it is no more than STEP above `ref`.
   */
  heightAt(x: number, y: number, ref = 0): number {
    // Every surface is drawn a skin above its walking line (so coplanar layers don't z-fight); feet
    // and tyres stand on what is drawn, not on the line under it, or they sink in (ISSUES R18).
    const deck = this.deckHeightAt(x, y);
    const landing = deck === null ? this.platformAt(x, y) : null;
    let h: number;
    if (deck !== null) {
      h = deck + DECK_SKIN;
      // A pavement carried across on the deck (人民路 over 乐桥): a kerb above its tarmac.
      if (this.pavements?.contains(x, y) && this.walkwayAt(x, y)) h += this.kerb - SURFACE_Y.road[0];
    } else if (landing !== null) h = landing;
    else if (this.mask.contains(x, y)) h = WATER_LEVEL;
    else {
      // Shop floors, raised pavements, road ribbons.
      const floor = this.floors?.(x, y) ?? null;
      // A shop pushed out over a pavement (小蒋房产 on 仓街, 阊门的面店) has the paving drawn inside it,
      // above its floor: stand on the paving there (ISSUES R28).
      if (floor !== null) h = floor < this.kerb && this.pavements?.contains(x, y) ? this.kerb : floor;
      else if (this.pavements?.contains(x, y)) h = this.kerb;
      else h = this.roadSurfaceAt(x, y);
      for (const i of this.padGrid.within(x, y, x, y)) {
        const p = this.pads[this.padGrid.data[i + 4]];
        if (p.sl) {
          if (!inRing(x, y, p.ring)) continue;
          const [ax, ay, bx, by, ya, yb] = p.sl, dx = bx - ax, dy = by - ay;
          h = ya + (yb - ya) * Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
          break;
        }
        if (h < p.y && inRing(x, y, p.ring) && !p.hl?.some((q) => inRing(x, y, q))) h = p.y;
      }
      if (this.mounds.length) h += this.moundAt(x, y);
    }
    if (this.cuts.length) {
      // Over an underpass the street is gone: down in the cutting, unless up on a deck across it.
      const cut = this.cutHeightAt(x, y);
      if (cut !== null) h = deck !== null && ref >= deck - STEP - 0.5 ? h : cut + VIADUCT_SKIN;
    }
    if (this.viaducts.length) h = Math.max(h, this.viaductHeightAt(x, y, ref) + VIADUCT_SKIN);
    // Up on a city wall, or on its stairs: what is under the feet, not the ground below.
    if (this.ramparts) h = Math.max(h, this.ramparts.heightAt(x, y, ref, STEP));
    return h;
  }

  /**
   * Sets o.z by heightAt, unless o has moved less than `within` m each way since it last did and
   * nothing else has set its z since: for the people and vehicles out of sight or far off, who
   * needn't ask every frame (ISSUES F16). `within` 0 asks every time.
   */
  followGround(o: Grounded, within: number): void {
    if (within > 0 && o.gz === o.z && Math.abs(o.x - o.gx!) < within && Math.abs(o.y - o.gy!) < within) return;
    o.z = this.heightAt(o.x, o.y, o.z);
    o.gx = o.x;
    o.gy = o.y;
    o.gz = o.z;
  }

  /** True where an entity at height `ref` would drop into the water (no deck under it). */
  isOpenWater(x: number, y: number, ref = 0): boolean {
    return this.deckHeightAt(x, y) === null && this.mask.contains(x, y) && this.platformAt(x, y) === null && this.viaductHeightAt(x, y, ref) === -Infinity && this.cutHeightAt(x, y) === null
      && !(this.ramparts && this.ramparts.heightAt(x, y, ref, STEP) > -Infinity);
  }

  /** Floor height of the underpass cutting under a point (walls included), or null outside every cutting. */
  cutHeightAt(x: number, y: number): number | null {
    if (!this.cuts.length) return null;
    let best: number | null = null, bestD = Infinity;
    const r = this.cutHw;
    this.cutGrid.forEachNear(x - r, y - r, x + r, y + r, (i, s) => {
      const id = s[i + 4];
      const ci = Math.floor(id / 4096), seg = id % 4096;
      const v = this.cuts[ci];
      const ax = s[i], ay = s[i + 1], dx = s[i + 2] - ax, dy = s[i + 3] - ay;
      const len2 = dx * dx + dy * dy;
      if (!len2) return;
      let t = ((x - ax) * dx + (y - ay) * dy) / len2;
      if ((t < 0 && seg === 0) || (t > 1 && seg === v.line.cum.length - 2)) return;
      t = Math.min(Math.max(t, 0), 1);
      const d = Math.hypot(x - ax - dx * t, y - ay - dy * t);
      if (d > v.hw + CUT_WALL || d >= bestD) return;
      bestD = d;
      best = v.h[seg] + (v.h[seg + 1] - v.h[seg]) * t;
    });
    return best;
  }

  /** Deck height of a landing's pontoon or gangway at a point (ISSUES B74), or null off them. */
  platformAt(x: number, y: number, pad = 0): number | null {
    let best: number | null = null;
    for (const p of this.platforms) {
      const h = platformHeight(p, x, y, pad);
      if (h !== null && (best === null || h > best)) best = h;
    }
    return best;
  }

  /** Top of the bridge deck over a point as drawn (its walking height plus the skin), or null off the decks. */
  deckTopAt(x: number, y: number): number | null {
    const h = this.deckHeightAt(x, y);
    return h === null ? null : h + DECK_SKIN;
  }

  /** True where a bridge deck covers the point. */
  deckAt(x: number, y: number): boolean {
    return this.deckHeightAt(x, y) !== null;
  }

  /**
   * True within `pad` m out past an arch bridge's walkable half width (canals.ts draws its sides `hw` + 0.26 out, the
   * arch ring under them): 平江河's benches stop clear of the arch's face, not under its ring (B242).
   */
  archNear(x: number, y: number, pad: number): boolean {
    for (const [deck, [along, dist]] of this.closestOnDecks(x, y, this.maxHw + pad)) {
      const d = this.decks[deck];
      if (d.arched && along >= 0 && along <= d.line.length && dist <= d.hw + pad) return true;
    }
    return false;
  }

  /** True where a level deck (no hump, no crown) covers the point: its tarmac lies a slab's thickness up (DECK_BASE + DECK_SKIN). */
  flatDeckAt(x: number, y: number): boolean {
    for (const [deck, [along, dist]] of this.closestOnDecks(x, y, this.maxHw)) {
      const d = this.decks[deck];
      if (!d.arched && !d.rise && along >= 0 && along <= d.line.length && dist <= d.hw + 0.05) return true;
    }
    return false;
  }

  /** True where a deck carrying a pavement across covers the point (人民路 over 乐桥). */
  walkwayAt(x: number, y: number): boolean {
    for (const [deck, [along, dist]] of this.closestOnDecks(x, y, this.maxHw)) {
      const d = this.decks[deck];
      if (d.walk && along >= 0 && along <= d.line.length && dist <= d.hw + 0.05) return true;
    }
    return false;
  }

  /** Reference height for placing something on an off-street road at a point: down in a cutting, else up on the viaduct. */
  offStreetRef(x: number, y: number): number {
    const cut = this.cutHeightAt(x, y);
    return cut !== null && cut < -0.3 ? -Infinity : Infinity;
  }

  /** Calls fn with each viaduct whose walkway (widened by `pad`) covers the point, and its height there. */
  private viaductsAt(x: number, y: number, pad: number, fn: (vi: number, h: number) => void): void {
    const r = this.viaductHw + pad;
    this.viaductGrid.forEachNear(x - r, y - r, x + r, y + r, (i, s) => {
      const id = s[i + 4];
      const vi = Math.floor(id / 4096), seg = id % 4096;
      const v = this.viaducts[vi];
      const ax = s[i], ay = s[i + 1], dx = s[i + 2] - ax, dy = s[i + 3] - ay;
      const len2 = dx * dx + dy * dy;
      if (!len2) return;
      let t = ((x - ax) * dx + (y - ay) * dy) / len2;
      // Past the very ends there is no deck.
      if ((t < 0 && seg === 0) || (t > 1 && seg === v.line.cum.length - 2)) return;
      t = Math.min(Math.max(t, 0), 1);
      if (Math.hypot(x - ax - dx * t, y - ay - dy * t) > v.hw + pad) return;
      fn(vi, v.h[seg] + (v.h[seg + 1] - v.h[seg]) * t);
    });
  }

  /** Highest viaduct surface at a point that someone at height `ref` stands on (solid ramps always count), or -Infinity. */
  private viaductHeightAt(x: number, y: number, ref: number): number {
    let best = -Infinity;
    this.viaductsAt(x, y, 0.05, (_vi, h) => {
      if (h >= CLEARANCE && h > ref + STEP) return;
      if (h > best) best = h;
    });
    return best;
  }

  /**
   * True where viaduct `vi` meets another at about the same height (a merge,
   * a split, carriageways side by side): no crash barrier there.
   */
  barrierOpen(vi: number, x: number, y: number, h: number): boolean {
    let open = false;
    this.viaductsAt(x, y, -0.3, (vj, hj) => {
      if (vj !== vi && Math.abs(hj - h) < 1.5) open = true;
    });
    return open;
  }

  private deckHeightAt(x: number, y: number): number | null {
    let best: number | null = null;
    for (const [deck, [along, dist]] of this.closestOnDecks(x, y, this.maxHw + SKIRT)) {
      const d = this.decks[deck];
      if (along < 0 || along > d.line.length) continue;
      let h = deckHeight(d, along);
      // Up on a moat bridge's pavement.
      if (d.parapet !== undefined && d.walk && dist > d.hw - d.walk && dist <= d.hw + 0.05) h += MOAT_KERB;
      if (dist > d.hw + 0.05) {
        // The low ends of a hump slope down to the street at the sides; higher up, parapets keep people off.
        if (!d.arched || dist > d.hw + SKIRT || h > RAIL_FROM + 0.02) continue;
        h *= 1 - (dist - d.hw) / SKIRT;
      }
      if (best === null || h > best) best = h;
    }
    return best;
  }

  /**
   * What spans over a point, as canals.ts and viaducts.ts draw it: fn(under, top) for each bridge deck
   * and viaduct covering it, from its underside (an arch's intrados, a slab's or girder's soffit; down
   * at the street where it is solid, an abutment or a ramp's embankment) to its top.
   */
  spansAt(x: number, y: number, fn: (under: number, top: number) => void): void {
    for (const [deck, [along, dist]] of this.closestOnDecks(x, y, this.maxHw + 0.3)) {
      const d = this.decks[deck];
      if (along < 0 || along > d.line.length || dist > d.hw + 0.26) continue;
      const top = deckHeight(d, along) + DECK_SKIN;
      let under: number;
      if (along <= d.s0 || along >= d.s1) under = -0.3;
      else if (d.arched) {
        const arch = d.arches.find((a) => Math.abs(along - a.m) < a.half);
        under = arch ? archUnderside(arch, along) ?? ARCH_SPRING : ARCH_SPRING;
      } else under = top - (d.parapet !== undefined ? MOAT_SLAB : DECK_SLAB);
      fn(under, top);
    }
    if (this.viaducts.length) this.viaductsAt(x, y, 0.05, (_vi, h) => fn(h < CLEARANCE ? -0.3 : h - GIRDER, h + VIADUCT_SKIN));
  }

  /**
   * For each deck near (x, y): [distance along it, distance from its
   * centreline], matching how the deck is drawn: a point belongs to a segment
   * whose perpendicular it lies on, or to the outside wedge of a bend.
   * Distances along run below 0 or past the end beyond the deck's ends.
   */
  private closestOnDecks(x: number, y: number, r: number): Map<number, [number, number]> {
    const near = this.nearDecks;
    near.clear();
    const rawAt = (pts: number[], seg: number) => {
      const ax = pts[seg * 2], ay = pts[seg * 2 + 1], dx = pts[seg * 2 + 2] - ax, dy = pts[seg * 2 + 3] - ay;
      const len2 = dx * dx + dy * dy;
      return len2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / len2 : 0;
    };
    this.deckGrid.forEachNear(x - r, y - r, x + r, y + r, (i, s) => {
      const id = s[i + 4];
      const deck = id >> 12, seg = id & 4095;
      const d = this.decks[deck];
      const last = d.line.cum.length - 2;
      const ax = s[i], ay = s[i + 1], dx = s[i + 2] - ax, dy = s[i + 3] - ay;
      const len = Math.hypot(dx, dy);
      const raw = rawAt(d.line.pts, seg);
      let along: number;
      if (raw < 0) {
        if (seg === 0) along = raw * len;
        // Before an inner vertex: only the outside of a bend counts, not the start of the next leg.
        else if (rawAt(d.line.pts, seg - 1) > 1) along = d.line.cum[seg];
        else return;
      } else if (raw > 1) {
        if (seg === last) along = d.line.cum[seg] + raw * len;
        else if (rawAt(d.line.pts, seg + 1) < 0) along = d.line.cum[seg + 1];
        else return;
      } else {
        along = d.line.cum[seg] + raw * len;
      }
      const t = Math.min(Math.max(raw, 0), 1);
      const dist = Math.hypot(x - ax - dx * t, y - ay - dy * t);
      const prev = near.get(deck);
      if (!prev || dist < prev[1]) near.set(deck, [along, dist]);
    });
    return near;
  }

  /** Signed distance from a point to the nearest deck's walkway edge (negative inside), or Infinity. */
  private deckEdgeDistance(x: number, y: number): number {
    let best = Infinity;
    for (const [deck, [along, dist]] of this.closestOnDecks(x, y, this.maxHw + 1)) {
      const d = this.decks[deck];
      if (along < 0 || along > d.line.length) continue;
      best = Math.min(best, dist - d.hw);
    }
    return best;
  }

  /** Stretches [from, to] along a polyline, offset sideways by `lateral` (left positive), that lie in water. */
  private wetIntervals(line: Polyline, lateral: number, step: number, from = 0, to = line.length): number[] {
    const out: number[] = [];
    const p = this.tmp;
    let start = -1, last = -1;
    const pad = Math.abs(lateral) + 1;
    for (let i = 0; i < line.cum.length - 1; i++) {
      const a = Math.max(line.cum[i], from), b = Math.min(line.cum[i + 1], to);
      if (b <= a) continue;
      const ax = line.pts[i * 2], ay = line.pts[i * 2 + 1], bx = line.pts[i * 2 + 2], by = line.pts[i * 2 + 3];
      if (!this.mask.mayTouch(Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad)) continue;
      const n = Math.max(1, Math.ceil((b - a) / step));
      for (let k = 0; k < n; k++) {
        const s = a + ((k + 0.5) * (b - a)) / n;
        sampleAt(line, s, p);
        const wet = this.mask.contains(p[0] - p[3] * lateral, p[1] + p[2] * lateral);
        if (wet) {
          if (start < 0 || s - last > step * 1.5) {
            if (start >= 0) out.push(start, last);
            start = s;
          }
          last = s;
        }
      }
    }
    if (start >= 0) out.push(start, last);
    // Widen each sample back to the stretch it stands for.
    for (let i = 0; i < out.length; i += 2) {
      out[i] = Math.max(from, out[i] - step / 2);
      out[i + 1] = Math.min(to, out[i + 1] + step / 2);
    }
    return out;
  }

  /**
   * Expressways on viaducts: connected bridge ways on main roads that run far
   * longer than any canal crossing (东环快速路, 北环快速路 and their ramps).
   */
  private buildViaducts(world: WorldData): void {
    const roads = world.roads;
    const uses = new Map<string, number[]>();
    roads.forEach((r, i) => {
      for (let j = 0; j < r.p.length; j += 2) {
        const k = key(r.p[j], r.p[j + 1]);
        let list = uses.get(k);
        if (!list) uses.set(k, (list = []));
        if (list[list.length - 1] !== i) list.push(i);
      }
    });
    const bridge = (i: number) => roads[i].b === 1 && (roads[i].k <= RoadClass.Medium || !!roads[i].vd) && roads[i].p.length >= 4;
    const parent = new Map<number, number>();
    const find = (i: number): number => {
      while (parent.get(i) !== i) i = parent.get(i)!;
      return i;
    };
    roads.forEach((_r, i) => bridge(i) && parent.set(i, i));
    for (const list of uses.values()) {
      const b = list.filter(bridge);
      for (let j = 1; j < b.length; j++) parent.set(find(b[j]), find(b[0]));
    }
    const comps = new Map<number, number[]>();
    for (const i of parent.keys()) {
      const c = find(i);
      let list = comps.get(c);
      if (!list) comps.set(c, (list = []));
      list.push(i);
    }
    for (const comp of comps.values()) {
      let length = 0, major = false, named = false, town = 0;
      for (const i of comp) {
        length += polyline(roads[i].p).length;
        major ||= roads[i].k === RoadClass.Major;
        named ||= /快速|高架/.test(world.names[roads[i].n] ?? '');
        town = Math.max(town, roads[i].vd ?? 0);
      }
      // (A town bridge on piers, 东吴桥: its own height, ramping down over its spiral or its long approach.)
      if (town) this.addViaducts(world, comp, uses, { height: town, ramp: TOWN_BRIDGE_RAMP, town: true });
      else if (major && length >= (named ? 150 : 400) * (world.meta.scale ?? 1)) this.addViaducts(world, comp, uses);
    }
  }

  /**
   * Underpasses (下穿): carriageways marked with a depth (RoadData.u) drop
   * into a walled cutting below the street, ramping down from wherever they
   * meet ordinary drivable roads (乐桥, where 干将路 dives under 人民路).
   */
  private buildCuts(world: WorldData): void {
    const roads = world.roads;
    const sunk = (i: number) => (roads[i].u ?? 0) > 0 && roads[i].p.length >= 4;
    const uses = new Map<string, number[]>();
    roads.forEach((r, i) => {
      for (let j = 0; j < r.p.length; j += 2) {
        const k = key(r.p[j], r.p[j + 1]);
        let list = uses.get(k);
        if (!list) uses.set(k, (list = []));
        if (list[list.length - 1] !== i) list.push(i);
      }
    });
    const parent = new Map<number, number>();
    const find = (i: number): number => {
      while (parent.get(i) !== i) i = parent.get(i)!;
      return i;
    };
    roads.forEach((_r, i) => sunk(i) && parent.set(i, i));
    for (const list of uses.values()) {
      const b = list.filter(sunk);
      for (let j = 1; j < b.length; j++) parent.set(find(b[j]), find(b[0]));
    }
    const comps = new Map<number, number[]>();
    for (const i of parent.keys()) {
      const c = find(i);
      let list = comps.get(c);
      if (!list) comps.set(c, (list = []));
      list.push(i);
    }
    for (const comp of comps.values()) {
      const depth = Math.max(...comp.map((i) => roads[i].u ?? 0));
      this.addViaducts(world, comp, uses, { height: -depth, ramp: UNDERPASS_RAMP, cut: true });
    }
  }

  /** Heights along one connected viaduct system: ramps up from wherever it meets the street. */
  private addViaducts(world: WorldData, comp: number[], uses: Map<string, number[]>, opts?: { height: number; ramp: number; cut?: true; town?: true }): void {
    const roads = world.roads;
    const inComp = new Set(comp);
    const { minX, minY, maxX, maxY } = world.bounds;
    const xs: number[] = [], ys: number[] = [];
    const adj: number[][] = [];
    const node = (x: number, y: number) => {
      xs.push(x);
      ys.push(y);
      adj.push([]);
      return adj.length - 1;
    };
    const link = (a: number, b: number) => {
      adj[a].push(b);
      adj[b].push(a);
    };
    const shared = new Map<string, number>();
    const anchors: number[] = [];
    const lines: { road: number; ids: number[]; pts: number[] }[] = [];
    for (const i of comp) {
      const p = roads[i].p;
      const ids: number[] = [], pts: number[] = [];
      for (let j = 0; j < p.length; j += 2) {
        const x = p[j], y = p[j + 1];
        if (j > 0) {
          // Points every few metres, so heights can ramp within long straight segments.
          const px = p[j - 2], py = p[j - 1];
          const n = Math.ceil(Math.hypot(x - px, y - py) / 8);
          for (let k = 1; k < n; k++) {
            const id = node(px + ((x - px) * k) / n, py + ((y - py) * k) / n);
            link(ids[ids.length - 1], id);
            ids.push(id);
            pts.push(xs[id], ys[id]);
          }
        }
        const k = key(x, y);
        let id = shared.get(k);
        if (id === undefined) {
          shared.set(k, (id = node(x, y)));
          const users = uses.get(k) ?? [];
          // Where the viaduct meets an ordinary road it comes down to the street; loose ends
          // inside the map do too, while those leaving it stay up.
          // (An underpass only comes up where it meets a drivable road at street level.)
          const street = users.some((u) => !inComp.has(u) && (!opts || (roads[u].k <= RoadClass.Minor && !roads[u].b)));
          const loose = (j === 0 || j === p.length - 2) && users.length === 1 && x > minX && x < maxX && y > minY && y < maxY;
          if (street || loose) anchors.push(id);
        }
        if (ids.length && ids[ids.length - 1] !== id) link(ids[ids.length - 1], id);
        if (ids[ids.length - 1] !== id) {
          ids.push(id);
          pts.push(x, y);
        }
      }
      if (ids.length >= 2) lines.push({ road: i, ids, pts });
    }
    // Ramps are shorter on a shrunken map, whose viaducts are shorter too.
    const ramp = opts?.ramp ?? RAMP_LENGTH * Math.max(world.meta.scale ?? 1, 0.5);
    const target = opts?.height ?? VIADUCT_HEIGHT;
    // Distance along the viaducts to the nearest street connection.
    const dist = new Float64Array(adj.length).fill(Infinity);
    const heap = new Heap();
    for (const a of anchors) {
      dist[a] = 0;
      heap.push(a, 0);
    }
    while (heap.size) {
      const u = heap.pop();
      if (heap.lastKey > dist[u]) continue;
      for (const v of adj[u]) {
        const d = dist[u] + Math.hypot(xs[v] - xs[u], ys[v] - ys[u]);
        if (d < dist[v]) {
          dist[v] = d;
          heap.push(v, d);
        }
      }
    }
    for (const { road, ids, pts } of lines) {
      const r = roads[road];
      const v: Viaduct = {
        road, line: polyline(pts), h: ids.map((id) => target * smoothstep(dist[id] / ramp)), hw: Math.max(r.w / 2, 2), k: r.k,
        ...(opts?.town ? { town: true } : {}),
        ...(opts?.cut ? { ...(r.o ? { oneway: r.o } : {}), ...(r.sg ? { sg: r.sg } : {}), ...(r.hb === 5 ? { cement: true } : {}) } : {}),
      };
      this.elevated.add(road);
      if (opts?.cut) {
        const ci = this.cuts.length;
        this.cuts.push(v);
        this.cutHw = Math.max(this.cutHw, v.hw + CUT_WALL + 0.1);
        for (let s = 0; s + 1 < v.line.cum.length && s < 4096; s++) this.cutGrid.add(pts[s * 2], pts[s * 2 + 1], pts[s * 2 + 2], pts[s * 2 + 3], ci * 4096 + s);
        continue;
      }
      const vi = this.viaducts.length;
      this.viaducts.push(v);
      this.viaductHw = Math.max(this.viaductHw, v.hw + 0.1);
      for (let s = 0; s + 1 < v.line.cum.length && s < 4096; s++) {
        this.viaductGrid.add(pts[s * 2], pts[s * 2 + 1], pts[s * 2 + 2], pts[s * 2 + 3], vi * 4096 + s);
      }
    }
  }

  /** Columns every PIER_SPACING metres under the high parts of each viaduct, clear of the streets below. */
  private buildPiers(world: WorldData): void {
    if (!this.viaducts.length) return;
    const streets = new SegmentGrid(32);
    world.roads.forEach((r, i) => {
      if (this.elevated.has(i) || r.k > RoadClass.Pedestrian) return;
      for (let j = 0; j + 3 < r.p.length; j += 2) streets.add(r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3], i);
    });
    const onStreet = (x: number, y: number) => {
      let hit = false;
      streets.forEachNear(x - 12, y - 12, x + 12, y + 12, (i, s) => {
        const ax = s[i], ay = s[i + 1], dx = s[i + 2] - ax, dy = s[i + 3] - ay;
        const len2 = dx * dx + dy * dy;
        const t = len2 ? Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / len2, 0), 1) : 0;
        if (Math.hypot(x - ax - dx * t, y - ay - dy * t) < world.roads[s[i + 4]].w / 2 + PIER_SIZE[1] + 0.8) hit = true;
      });
      return hit;
    };
    const p = this.tmp;
    for (const v of this.viaducts) {
      const L = v.line.length;
      for (let s = PIER_SPACING / 2; s < L; s += PIER_SPACING) {
        // Shift along a little to find a spot between the streets below.
        for (const ds of [0, 4, -4, 8, -8, 12, -12]) {
          const q = s + ds;
          if (q < 1 || q > L - 1 || viaductHeight(v, q) < CLEARANCE + 0.3) continue;
          sampleAt(v.line, q, p);
          if (onStreet(p[0], p[1])) continue;
          this.piers.push({ x: p[0], y: p[1], tx: p[2], ty: p[3], top: viaductHeight(v, q) - GIRDER, half: v.hw * 0.8, wet: this.mask.contains(p[0], p[1]) });
          break;
        }
      }
    }
  }

  private buildDecks(world: WorldData): void {
    const roads = world.roads;
    this.townRing = world.boundary ?? null;
    // Which roads start or end at each vertex.
    const ends = new Map<string, number[]>();
    roads.forEach((r, i) => {
      for (const at of [0, r.p.length - 2]) {
        const k = key(r.p[at], r.p[at + 1]);
        let list = ends.get(k);
        if (!list) ends.set(k, (list = []));
        list.push(i);
      }
    });
    // Points of road i leaving vertex (x, y), or null if it doesn't end there.
    const leaving = (i: number, x: number, y: number): number[] | null => {
      const p = roads[i].p;
      if (p[0] === x && p[1] === y) return p;
      if (p[p.length - 2] === x && p[p.length - 1] === y) {
        const out: number[] = [];
        for (let j = p.length - 2; j >= 0; j -= 2) out.push(p[j], p[j + 1]);
        return out;
      }
      return null;
    };
    // The straightest road continuing from the end of `pts` (which runs toward its last point).
    const continuation = (pts: number[], used: Set<number>, accept: (i: number) => boolean, minCos: number): { i: number; pts: number[] } | null => {
      const n = pts.length;
      const x = pts[n - 2], y = pts[n - 1];
      const dx = x - pts[n - 4], dy = y - pts[n - 3];
      const dl = Math.hypot(dx, dy) || 1;
      let best: { i: number; pts: number[] } | null = null, bestCos = minCos;
      for (const i of ends.get(key(x, y)) ?? []) {
        if (used.has(i) || !accept(i)) continue;
        const q = leaving(i, x, y);
        if (!q || q.length < 4) continue;
        const ex = q[2] - q[0], ey = q[3] - q[1];
        const c = (dx * ex + dy * ey) / (dl * (Math.hypot(ex, ey) || 1));
        if (c > bestCos) { bestCos = c; best = { i, pts: q }; }
      }
      return best;
    };
    const reversed = (p: number[]) => {
      const out: number[] = [];
      for (let j = p.length - 2; j >= 0; j -= 2) out.push(p[j], p[j + 1]);
      return out;
    };
    // Up to `length` metres of a polyline from its start.
    const head = (p: number[], length: number) => {
      const out = [p[0], p[1]];
      let left = length;
      for (let j = 2; j < p.length && left > 0; j += 2) {
        const seg = Math.hypot(p[j] - p[j - 2], p[j + 1] - p[j - 1]);
        const t = Math.min(1, left / (seg || 1));
        out.push(p[j - 2] + (p[j] - p[j - 2]) * t, p[j - 1] + (p[j + 1] - p[j - 1]) * t);
        left -= seg;
      }
      return out;
    };

    // The moat bridges: one flat deck each, over every carriageway crossing there (their roads make none), the
    // length of its line (build-mini cut it to 11 m past the water at each end): over the moat, a stream beyond
    // it and the bank between (新市桥), on to where the street begins, its lines and pavements with it (ISSUES
    // R44, R46). Its parapets stand only where it overhangs water.
    for (const m of world.moatBridges ?? []) {
      const first = this.decks.length;
      const line = polyline(m.p);
      if (this.wetIntervals(line, 0, 0.5).length) this.addDeck(line, 0.5, line.length - 0.5, Math.max(m.w / 2, 1.2), m.k, false);
      for (let d = first; d < this.decks.length; d++) {
        const deck = this.decks[d];
        deck.tone = toneOf(m);
        if (m.walk) deck.walk = m.walk;
        deck.parapet = m.pa;
        deck.rail = MOAT_PARAPET;
        if (m.ta) deck.tied = m.ta;
        deck.lanes = m.cw;
        if (m.m) deck.median = m.m;
        // A modern bridge's deck still rises a little over the water (百度全景); not under 平门桥's and 阊门's
        // walkways, whose slabs run level beside it.
        if (m.walk) deck.rise = Math.min(1.2, (deck.s1 - deck.s0) * 0.025);
      }
    }

    // Bridges: chain up consecutive bridge ways, then reach a few metres into
    // the streets at each end so the hump can ramp up on land.
    const EXTEND = 6;
    const used = new Set<number>();
    roads.forEach((r, i) => {
      if (!r.b || r.bx || used.has(i) || r.p.length < 4 || this.elevated.has(i)) return;
      used.add(i);
      let pts = r.p.slice();
      const isBridge = (j: number) => roads[j].b === 1 && !roads[j].bx && roads[j].k === r.k && !this.elevated.has(j);
      // (A tall footbridge's flights run on further over land: 吴门桥, R43.)
      const extend = r.bh ? Math.max(EXTEND, r.bh * 2.2 + 2) : EXTEND;
      for (let pass = 0; pass < 2; pass++) {
        for (let next = continuation(pts, used, isBridge, 0.7); next; next = continuation(pts, used, isBridge, 0.7)) {
          used.add(next.i);
          pts = pts.concat(next.pts.slice(2));
        }
        const street = continuation(pts, used, (j) => !roads[j].b, 0.5);
        if (street) pts = pts.concat(head(street.pts, extend).slice(2));
        pts = reversed(pts);
      }
      // A bridge over the 乐桥 cutting carries the street's pavements across, over the river
      // between the cuttings too, as 人民路 does.
      // 沧浪亭's slab bridge (二级清单「沧浪亭」, ISSUES B247; bridge_2022-01_h200_p-20, overview_2022-01_h191): three or four
      // stone steps up from 沧浪亭街 at its north end, level across the water and on over the raised landing before the gate
      // and through the door, the steps down to the garden's ground inside the gate hall, out of sight.
      const cl = canglangBridge(world, r);
      if (cl) {
        // Cut at the gate (the way may run on into the garden's paths and turn there) and on straight through the door
        // into the gate hall, as far as the level, the flight and a little more (the gate's frame: +w into the garden).
        let k = 0;
        for (let i = 2; i < pts.length; i += 2) if (Math.hypot(pts[i] - cl.x, pts[i + 1] - cl.y) < Math.hypot(pts[k] - cl.x, pts[k + 1] - cl.y)) k = i;
        const want = CANGLANG_BRIDGE.level + pjFlight(CANGLANG_BRIDGE.rise) + 0.6, ux = Math.cos(cl.ang), uy = Math.sin(cl.ang);
        const ex = cl.x - uy * want, ey = cl.y + ux * want;
        // (The street's end first, the gate's last: s0 at the street.)
        const fromStreet: number[] = [];
        if (k > 0) fromStreet.push(...pts.slice(0, k));
        else for (let i = pts.length - 2; i >= 2; i -= 2) fromStreet.push(pts[i], pts[i + 1]);
        // (Straight from the street to the gate, square to the gate's wall, as long as the way it came: the road's line
        // kinked 8° half a metre from the street, inside the flight, so the bottom step stood askew and the ramp slab on
        // the steps ran off them at its foot, blind looks b2 第 1 条; bridge_2022-01_h200_p-20. B247 第三批.)
        let run = 0;
        for (let i = 0; i + 1 < fromStreet.length; i += 2) {
          const nx = i + 3 < fromStreet.length ? fromStreet[i + 2] : cl.x, ny = i + 3 < fromStreet.length ? fromStreet[i + 3] : cl.y;
          run += Math.hypot(nx - fromStreet[i], ny - fromStreet[i + 1]);
        }
        pts = run > 0.5 ? [cl.x + uy * run, cl.y - ux * run, cl.x, cl.y, ex, ey] : [...fromStreet, cl.x, cl.y, ex, ey];
      }
      const line = polyline(pts), first = this.decks.length;
      const walk = this.cuts.length && this.crossesCut(line) ? walkWidth(r) : 0;
      this.addCrossings(line, r.w / 2 + walk, r.k, true, r.fb === 1, r.ar ?? 0, cl ? CANGLANG_BRIDGE.rise : r.bh, cl ? true : r.bf === 1, r.aw, cl ?? undefined);
      // (Its parapet from the water's edge, not a step out over the street: the lane runs wall to the water there, B247.)
      if (cl) for (let d = first; d < this.decks.length; d++) {
        const dk = this.decks[d];
        dk.rail = CANGLANG_BRIDGE.rail;
        dk.rails = [[dk.s0 + 0.05, dk.s1 + 0.3], [dk.s0 + 0.05, dk.s1 + 0.3]];
      }
      if (this.cuts.length) this.addOverpasses(line, r.w / 2 + walk, r.k);
      for (let d = first; d < this.decks.length; d++) {
        this.decks[d].tone = toneOf(r);
        if (r.fb === 1 && world.names[r.n] === '平江路') { this.decks[d].pjSlab = true; this.decks[d].rail = 0.45; }
        if (walk) this.decks[d].walk = walk;
        if (isPaved(standardOf(r))) this.decks[d].paved = true;
      }
    });
    // (B3 fifth re-sweep) A bridge's paved terraces either side, level with its pavements, a granite balustrade along the
    // outer edge only (中街路's 桃坞桥: the water out of sight behind it, 全景 2022-09 #3).
    const walks = world.bridgeWalks ?? [];
    for (let i = 0; i + 4 < walks.length; i += 5) {
      const first = this.decks.length;
      this.addCrossings(polyline(walks.slice(i, i + 4)), walks[i + 4], RoadClass.Footway, true, true);
      for (let d = first; d < this.decks.length; d++) {
        const deck = this.decks[d];
        deck.lift = MOAT_KERB;
        deck.paved = true;
        deck.parapet = Parapet.Stone;
        deck.rails[1] = [];
      }
    }
    // Untagged roads across water: flat culverts at street level.
    roads.forEach((r) => {
      if (r.b || r.p.length < 4) return;
      const first = this.decks.length;
      this.addCrossings(polyline(r.p), r.w / 2, r.k, false);
      for (let d = first; d < this.decks.length; d++) {
        this.decks[d].tone = toneOf(r);
        if (isPaved(standardOf(r))) this.decks[d].paved = true;
      }
    });
    this.openJoins();
    this.clearRoadways(roads);
    this.pjSlabRails();
  }

  /**
   * 平江路's own slab bridges over its side canals' mouths (pjSlab, 一级清单第 8 项; pj_pano_新桥_大新桥巷 260°): the low
   * slab parapet on each side wherever that side's edge is over water, whatever lane meets the street there (a lane's
   * width drawn over the water had opened the whole east parapet of 新桥 over 大新桥巷's canal, a step off the street
   * into it, 判官 12-07 第 8 项, B240); nowhere over land.
   */
  private pjSlabRails(): void {
    const p = [0, 0, 0, 0];
    for (const d of this.decks) {
      if (!d.pjSlab || d.plateau) continue;
      d.rails.forEach((_, side) => {
        const lat = (side === 0 ? 1 : -1) * (d.hw + 0.35), out: number[] = [];
        let a = -1;
        const L = d.line.length;
        for (let s = 0; s <= L + 1e-6; s += 0.2) {
          sampleAt(d.line, Math.min(s, L), p);
          const x = p[0] - p[3] * lat, y = p[1] + p[2] * lat;
          const wet = this.inWater(x, y) && !this.deckAt(x, y);
          if (wet && a < 0) a = s;
          if ((!wet || s + 0.2 > L + 1e-6) && a >= 0) { out.push(Math.max(0, a - 0.3), Math.min(L, (wet ? s : s - 0.2) + 0.3)); a = -1; }
        }
        d.rails[side] = out.filter((_, i, all) => all[i | 1] - all[i & ~1] >= 0.6);
      });
    }
  }

  /**
   * A parapet never stands in another roadway. Where a dual carriageway's
   * two decks run close side by side, or the carriageways overlap at a jog
   * (人民路 over the creek by 南门), each deck's inner parapet would block
   * the other carriageway: it opens wherever it comes within a road's width
   * of another street at the same level.
   */
  private clearRoadways(roads: WorldData['roads']): void {
    const grid = new SegmentGrid(20);
    roads.forEach((r, i) => {
      // Not the viaducts above or the underpass cuttings below: their parapets keep people from falling.
      if (this.elevated.has(i) || r.u || r.k > RoadClass.Minor) return;
      for (let j = 0; j + 3 < r.p.length; j += 2) grid.add(r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3], i);
    });
    const p = [0, 0, 0, 0];
    const own = new Set<number>(), into = new Set<number>();
    const dist = (x: number, y: number, s: number[], i: number) => {
      const ax = s[i], ay = s[i + 1], dx = s[i + 2] - ax, dy = s[i + 3] - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1) : 0;
      return Math.hypot(x - ax - dx * t, y - ay - dy * t);
    };
    // Past a road's own end (the round end of its width, beyond the centre of the junction it ends in) is not its
    // roadway: a lane ending in 平江路 doesn't open the riverside parapet across the street from it (ISSUES B57).
    const pastEnd = (x: number, y: number, s: number[], i: number, r: WorldData['roads'][number]) => {
      const ax = s[i], ay = s[i + 1], bx = s[i + 2], by = s[i + 3], t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1);
      const n = r.p.length;
      return (t < 0 && ax === r.p[0] && ay === r.p[1]) || (t > 1 && bx === r.p[n - 2] && by === r.p[n - 1]);
    };
    // The deck's own street runs under its centre and along it: a lane meeting it at the bridge's foot crosses it.
    const along = (s: number[], i: number, tx: number, ty: number) => {
      const dx = s[i + 2] - s[i], dy = s[i + 3] - s[i + 1], l = Math.hypot(dx, dy) || 1;
      return Math.abs((dx * tx + dy * ty) / l) > 0.7;
    };
    for (const d of this.decks) {
      // (平江河's slab bridges' parapets stand over the water only, out of any street: B236.)
      if (d.plateau && d.rise < 1) continue;
      d.rails.forEach((spans, side) => {
        if (!spans.length) return;
        const lat = side === 0 ? d.hw : -d.hw;
        const blocked: number[] = [];
        const STEP_S = 0.4;
        for (let s = 0; s <= d.line.length; s += STEP_S) {
          sampleAt(d.line, s, p);
          const cx = p[0], cy = p[1];
          const x = cx - p[3] * lat, y = cy + p[2] * lat;
          own.clear();
          into.clear();
          grid.forEachNear(x - 8, y - 8, x + 8, y + 8, (i, seg) => {
            const ri = seg[i + 4], r = roads[ri];
            if (dist(cx, cy, seg, i) < Math.min(1, r.w / 2) && along(seg, i, p[2], p[3])) own.add(ri);
            if (dist(x, y, seg, i) < r.w / 2 + 0.25 && !pastEnd(x, y, seg, i, r)) into.add(ri);
          });
          let hit = false;
          for (const ri of into) if (!own.has(ri)) hit = true;
          if (!hit) continue;
          const a = s - STEP_S / 2, b = s + STEP_S / 2;
          if (blocked.length && a - blocked[blocked.length - 1] < 0.01) blocked[blocked.length - 1] = b;
          else blocked.push(a, b);
        }
        let out = spans;
        for (let i = 0; i < blocked.length; i += 2) out = subtractSpan(out, blocked[i] - 0.3, blocked[i + 1] + 0.3);
        // Leftover stubs a step long only get in the way.
        d.rails[side] = out.filter((_, i, all) => all[i | 1] - all[i & ~1] >= 1.2);
      });
    }
  }

  /**
   * Where one deck runs into the side of another (a link bridge over 干将河
   * leaving a carriageway that is on a bridge itself), neither parapet may
   * stand across the other's roadway: the joining deck's rails start only
   * once it is clear of the other deck, and the other deck's rail opens where
   * it joins.
   */
  private openJoins(): void {
    const p = [0, 0, 0, 0];
    /** Distance along d of the point nearest (x, y), its lateral offset (left positive), and whether it falls within d's length. */
    const project = (d: Deck, x: number, y: number) => {
      let best = { s: 0, lat: Infinity, inside: false };
      const pts = d.line.pts;
      for (let i = 0; i + 1 < d.line.cum.length; i++) {
        const ax = pts[i * 2], ay = pts[i * 2 + 1], bx = pts[i * 2 + 2], by = pts[i * 2 + 3];
        const L = d.line.cum[i + 1] - d.line.cum[i] || 1;
        const tx = (bx - ax) / L, ty = (by - ay) / L;
        const u = (x - ax) * tx + (y - ay) * ty;
        const t = Math.min(Math.max(u, 0), L);
        const lat = -(x - ax) * ty + (y - ay) * tx;
        const dist = Math.hypot(x - ax - tx * t, y - ay - ty * t);
        if (dist < Math.abs(best.lat)) {
          const s = d.line.cum[i] + t;
          const inside = (i > 0 || u >= -0.3) && (i + 2 < d.line.cum.length || u <= L + 0.3);
          best = { s, lat: Math.sign(lat || 1) * dist, inside };
        }
      }
      return best;
    };
    const subtract = subtractSpan;
    this.decks.forEach((b, bi) => {
      for (const atStart of [true, false]) {
        const sb = (s: number) => (atStart ? s : b.line.length - s);
        sampleAt(b.line, sb(0), p);
        const ex = p[0], ey = p[1];
        this.decks.forEach((a, ai) => {
          if (ai === bi) return;
          const at = project(a, ex, ey);
          if (!at.inside || Math.abs(at.lat) > a.hw + 0.5) return;
          // How far b runs before it is clear of a's roadway.
          let clear = 0;
          for (let s = 0; s <= b.line.length; s += 0.25) {
            sampleAt(b.line, sb(s), p);
            const q = project(a, p[0], p[1]);
            clear = s;
            if (!q.inside || Math.abs(q.lat) > a.hw + 0.2) break;
          }
          // Only side joins, not one deck carrying straight on from the other.
          sampleAt(b.line, sb(Math.min(b.line.length, clear + 1.5)), p);
          const ox = p[0] - ex, oy = p[1] - ey, ol = Math.hypot(ox, oy) || 1;
          const away = project(a, p[0], p[1]);
          sampleAt(a.line, at.s, p);
          const sin = Math.abs(p[2] * oy - p[3] * ox) / ol;
          if (sin < 0.3) return;
          const cut = clear + b.hw * 0.6 + 0.3;
          for (const side of [0, 1]) b.rails[side] = atStart ? subtract(b.rails[side], -1, cut) : subtract(b.rails[side], b.line.length - cut, b.line.length + 1);
          const side = away.lat > 0 ? 0 : 1;
          const half = Math.min(b.hw / Math.max(sin, 0.35), b.hw * 3) + 0.6;
          a.rails[side] = subtract(a.rails[side], at.s - half, at.s + half);
        });
      }
    });
  }

  /** Whether a line runs over the floor of an underpass cutting somewhere. */
  private crossesCut(line: Polyline): boolean {
    const p = this.tmp;
    for (let s = 0; s <= line.length; s += 0.5) {
      sampleAt(line, s, p);
      const c = this.cutHeightAt(p[0], p[1]);
      if (c !== null && c < -0.3) return true;
    }
    return false;
  }

  /** Flat slabs where a bridge way passes over an underpass cutting. */
  private addOverpasses(line: Polyline, hw: number, k: RoadClass): void {
    const p = this.tmp;
    const deep = (s: number) => {
      for (const lat of [0, hw, -hw]) {
        sampleAt(line, s, p);
        const c = this.cutHeightAt(p[0] - p[3] * lat, p[1] + p[2] * lat);
        if (c !== null && c < -0.3) return true;
      }
      return false;
    };
    let start = -1;
    const STEP_S = 0.5;
    for (let s = 0; s <= line.length + STEP_S; s += STEP_S) {
      const inside = s <= line.length && deep(s);
      if (inside && start < 0) start = s;
      if (!inside && start >= 0) {
        const a = Math.max(0, start - 1), b = Math.min(line.length, s + 0.5);
        const sub = subPolyline(line, a, b);
        const d: Deck = {
          line: sub, hw, s0: start - a, s1: s - a, arched: false, rise: 0, crest: sub.length / 2, arches: [],
          rail: 0.9, rails: [[0, sub.length], [0, sub.length]], k, overpass: true,
        };
        const id = this.decks.length;
        this.decks.push(d);
        this.maxHw = Math.max(this.maxHw, hw + 0.1);
        for (let i = 0; i < sub.cum.length - 1; i++) this.deckGrid.add(sub.pts[i * 2], sub.pts[i * 2 + 1], sub.pts[i * 2 + 2], sub.pts[i * 2 + 3], id * 4096 + i);
        start = -1;
      }
    }
  }

  /**
   * Finds where a road centreline crosses water and adds a deck for each crossing (`flat`: never a stone hump;
   * `arches`: always one, on that many arches).
   */
  private addCrossings(line: Polyline, hw: number, k: RoadClass, bridge: boolean, flat = false, arches = 0, height?: number, plateau = false, archWidth = 0, levelAt?: { x: number; y: number }): void {
    hw = Math.max(hw, 1.2);
    const center = this.wetIntervals(line, 0, 0.5);
    if (!center.length) return;
    // Merge crossings separated by only a sliver of land (islands, piers).
    const merged: number[] = [];
    for (let i = 0; i < center.length; i += 2) {
      if (merged.length && center[i] - merged[merged.length - 1] < 4) merged[merged.length - 1] = center[i + 1];
      else merged.push(center[i], center[i + 1]);
    }
    const reach = hw * 2 + 1;
    const sides = [...this.wetIntervals(line, hw, 0.25), ...this.wetIntervals(line, -hw, 0.25)];
    const p = this.tmp;
    for (let i = 0; i < merged.length; i += 2) {
      let s0 = merged[i], s1 = merged[i + 1];
      // A skewed crossing reaches the water sooner along one edge than along the centreline.
      for (let j = 0; j < sides.length; j += 2) {
        if (sides[j + 1] < s0 - reach || sides[j] > s1 + reach) continue;
        s0 = Math.min(s0, Math.max(sides[j], s0 - reach));
        s1 = Math.max(s1, Math.min(sides[j + 1], s1 + reach));
      }
      const span = s1 - s0;
      if (span < 0.6) continue;
      // Skip if an earlier deck (a tagged bridge) already covers this crossing.
      sampleAt(line, (s0 + s1) / 2, p);
      if (this.deckEdgeDistance(p[0], p[1]) < 0) continue;
      // A true crossing has water on both sides at mid-span; otherwise the road just clips a bank.
      const probe = hw + 2.5;
      const crossing = this.mask.contains(p[0] - p[3] * probe, p[1] + p[2] * probe) && this.mask.contains(p[0] + p[3] * probe, p[1] - p[2] * probe);
      // Inside the old town, streets that carry cars cross the canals on flat road bridges, as
      // 干将路 and 人民路 do; the stone humps are for lanes only people and e-bikes use (平江路),
      // and for the bridges out of town over the moat.
      let arched = false;
      if (arches) arched = crossing && span <= MAX_ARCH_SPAN;
      else if (bridge && crossing && span <= MAX_ARCH_SPAN && !flat) {
        const drivable = k <= RoadClass.Minor && hw * 2 >= CAR_ROAD_WIDTH;
        const ends = [sampleAt(line, Math.max(0, s0 - 3), [0, 0, 0, 0]), sampleAt(line, Math.min(line.length, s1 + 3), [0, 0, 0, 0])];
        const inTown = !this.townRing || ends.every((e) => inFlatRing(e[0], e[1], this.townRing!));
        arched = drivable ? !inTown : k <= RoadClass.Pedestrian || (span <= 16 && this.straight(line, s0, s1));
      }
      if (!arched && !bridge && span > (k === RoadClass.Footway ? 20 : MAX_CULVERT)) continue;
      if (plateau) arched = false;
      this.addDeck(line, s0, s1, hw, k, arched, arches, height, plateau, archWidth, levelAt);
    }
  }

  private straight(line: Polyline, s0: number, s1: number): boolean {
    const a = sampleAt(line, s0, [0, 0, 0, 0]), b = sampleAt(line, s1, [0, 0, 0, 0]);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    for (let s = s0; s <= s1; s += 1) {
      const p = sampleAt(line, s, this.tmp);
      if (Math.abs(cross(a[0], a[1], b[0], b[1], p[0], p[1])) / len > 0.6) return false;
    }
    return true;
  }

  private addDeck(line: Polyline, s0: number, s1: number, hw: number, k: RoadClass, arched: boolean, arches = 0, height?: number, plateau = false, archWidth = 0, levelAt?: { x: number; y: number }): void {
    const span = s1 - s0;
    let rise = 0, ramp = 0.5;
    if (arched) {
      // The moat's footbridges stand higher than a canal hump: boats pass under (吴门桥, 万年桥).
      rise = height ?? (arches ? Math.min(Math.max(span * 0.12, 2.5), 5) : archRise(k, span));
      // (A footbridge as tall as it really is comes down in long flights of steps, 吴门桥's about twice its height: R43.)
      ramp = height ? height * 2 : Math.min(Math.max(rise * 1.4, 1.5), 4);
    } else if (plateau && height) {
      // Level across the water on piers, a straight flight up at either end (阊门 north, R43).
      rise = height;
      // (平江河's half-metre slab bridges: three even steps, B236; a straight flight of them, B238.)
      ramp = height < 1 ? pjFlight(height) : height * 2;
    }
    // (沧浪亭's bridge: level on past the water at the gate's end, Deck.level.)
    let level: [number, number] | undefined;
    if (levelAt) {
      const p0 = sampleAt(line, 0, [0, 0, 0, 0]), p1 = sampleAt(line, line.length, [0, 0, 0, 0]);
      level = Math.hypot(p0[0] - levelAt.x, p0[1] - levelAt.y) < Math.hypot(p1[0] - levelAt.x, p1[1] - levelAt.y) ? [CANGLANG_BRIDGE.level, 0] : [0, CANGLANG_BRIDGE.level];
    }
    const a = Math.max(0, s0 - ramp - (level?.[0] ?? 0)), b = Math.min(line.length, s1 + ramp + (level?.[1] ?? 0));
    const sub = subPolyline(line, a, b);
    if (sub.length < 0.5) return;
    const d: Deck = {
      line: sub, hw, s0: s0 - a, s1: s1 - a, arched, rise, crest: (s0 + s1) / 2 - a, arches: [],
      // (A low level footbridge, 平江河's lanes' slab bridges: a low parapet one can sit on, B234 pj_commons_18.)
      // (B236: a long thin granite slab some 0.45 m up, not a wall.)
      rail: plateau && rise && rise < 1 ? 0.45 : arched || (plateau && rise) ? 0.85 : k === RoadClass.Footway ? 0.45 : 0.7, rails: [[], []], k,
      ...(arches ? { archCount: arches } : {}),
      ...(plateau && rise ? { plateau: true } : {}),
      ...(level ? { level } : {}),
    };
    if (arched && archWidth && height) {
      // 吴门桥 (B204, pm_commons_65): the arch a metre in from the bank at the start, the crown over it, a short level top,
      // a lower solid parapet (canals.ts: no posts).
      d.archWidth = Math.min(archWidth, span - 1);
      d.crest = s0 - a + Math.min(1, span - d.archWidth) + d.archWidth / 2;
      d.flights = 1.5;
      d.rail = 0.6;
      if (height < 3) {
        // 苏军桥 and 潘家桥 (平江河, B236): the arch across the water's middle, its springs in the water at both edges of
        // the deck, not a metre of solid masonry at one end and the other spring on the bank (盲看 b235: cobbles under
        // the arch, a straight wall at the west end).
        const mid = (s0 + s1) / 2, q = [0, 0, 0, 0];
        const wetAt = (s: number) => [hw, -hw].every((l) => { sampleAt(line, s, q); return this.mask.contains(q[0] - q[3] * l, q[1] + q[2] * l); });
        let w = span - 0.4;
        while (w > 2.4 && !(wetAt(mid - w / 2 + 0.2) && wetAt(mid + w / 2 - 0.2))) w -= 0.2;
        d.archWidth = w;
        d.crest = mid - a;
      }
    }
    if (arched || d.plateau) {
      // Keep the approach ramps drivable (a footbridge given its height is climbed on steps).
      const shortest = Math.min(d.crest, sub.length - d.crest);
      if (!height) d.rise = Math.min(d.rise, (MAX_SLOPE * 2 * shortest) / Math.PI);
      if (arched) this.addArches(d);
      // Parapets run down the ramps too, as far as the deck stands a step above the street,
      // so the hump can only be walked onto from its ends.
      let from = d.s0 - 0.5, to = d.s1 + 0.5;
      for (let s = 0; s < from; s += 0.05) if (deckHeight(d, s) > RAIL_FROM) { from = s; break; }
      for (let s = sub.length; s > to; s -= 0.05) if (deckHeight(d, s) > RAIL_FROM) { to = s; break; }
      from = Math.max(0, from);
      to = Math.min(sub.length, to);
      if (d.plateau && rise < 1) {
        // (平江河's slab bridges, B236: the slab parapet over the water only; the steps at either end open at the sides.)
        from = Math.max(from, d.s0 - 0.3);
        to = Math.min(to, d.s1 + 0.3);
      } else if (arched && archWidth && height && height < 3) {
        // (Its two arches: the parapet stops a few steps up, the bottom of each flight standing clear of it.)
        while (from < d.crest && deckHeight(d, from) < 0.6) from += 0.05;
        while (to > d.crest && deckHeight(d, to) < 0.6) to -= 0.05;
      }
      d.rails[0].push(from, to);
      d.rails[1].push(from, to);
    } else {
      // Flat decks only get a parapet on sides that actually overhang water.
      for (const side of [0, 1]) {
        const wet = this.wetIntervals(sub, side === 0 ? hw : -hw, 0.25, Math.max(0, d.s0 - 1.5), Math.min(sub.length, d.s1 + 1.5));
        for (let i = 0; i < wet.length; i += 2) {
          const list = d.rails[side];
          const from = Math.max(0, wet[i] - 0.4), to = Math.min(sub.length, wet[i + 1] + 0.4);
          if (list.length && from - list[list.length - 1] < 1) list[list.length - 1] = to;
          else list.push(from, to);
        }
      }
    }
    const id = this.decks.length;
    this.decks.push(d);
    this.maxHw = Math.max(this.maxHw, hw + 0.1);
    for (let i = 0; i < sub.cum.length - 1; i++) {
      this.deckGrid.add(sub.pts[i * 2], sub.pts[i * 2 + 1], sub.pts[i * 2 + 2], sub.pts[i * 2 + 3], id * 4096 + i);
    }
  }

  /** One arch for a canal, an odd number of arches on piers for wide water; each as tall as the deck allows. */
  private addArches(d: Deck): void {
    const span = d.s1 - d.s0;
    const n = d.archWidth ? 1 : d.archCount ?? (span <= 18 ? 1 : 2 * Math.round((span / 14 - 1) / 2) + 1);
    const pier = n > 1 ? 1.4 : 0;
    const width = d.archWidth ?? (span - pier * (n - 1)) / n;
    for (let i = 0; i < n; i++) {
      // (吴门桥's one arch under the crown, B204.)
      const m = d.archWidth ? d.crest : d.s0 + width / 2 + i * (width + pier);
      const half = width / 2;
      let crown = deckHeight(d, m) - 0.55;
      // The underside must stay 0.35 m below the deck across the whole opening.
      for (let u = -0.95; u <= 0.951; u += 0.1) {
        const q = Math.sqrt(1 - u * u);
        crown = Math.min(crown, ARCH_SPRING + (deckHeight(d, m + u * half) - 0.35 - ARCH_SPRING) / q);
      }
      d.arches.push({ m, half, crown: Math.max(crown, WATER_LEVEL + 0.5) });
    }
  }

  /** Splits every water edge into runs that face land, noting which lie under decks. */
  private buildBanks(): void {
    const decksNear = (minX: number, minY: number, maxX: number, maxY: number) => {
      let near = false;
      const r = this.maxHw + 1;
      this.deckGrid.forEachNear(minX - r, minY - r, maxX + r, maxY + r, () => (near = true));
      return near;
    };
    for (const ring of this.waterRings) {
      const n = ring.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = ring[i * 2], ay = ring[i * 2 + 1], bx = ring[j * 2], by = ring[j * 2 + 1];
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 0.01) continue;
        const ux = (bx - ax) / len, uy = (by - ay) / len;
        const near = decksNear(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by));
        const landing = this.platforms.some((p) => Math.abs((ax + bx) / 2 - p.cx) < p.hl + len / 2 + 2 && Math.abs((ay + by) / 2 - p.cy) < p.hl + len / 2 + 2);
        const pieces = Math.max(1, Math.ceil(len / (near || landing ? 0.25 : 2)));
        let side = 0, under = false, pass = false, t0 = 0;
        const emit = (t1: number) => {
          if (!side) return;
          this.banks.push({
            ax: ax + (bx - ax) * t0, ay: ay + (by - ay) * t0, bx: ax + (bx - ax) * t1, by: ay + (by - ay) * t1,
            nx: -uy * side, ny: ux * side, underDeck: under, passable: pass,
          });
        };
        for (let p = 0; p < pieces; p++) {
          const tm = (p + 0.5) / pieces;
          const mx = ax + (bx - ax) * tm, my = ay + (by - ay) * tm;
          const wl = this.mask.contains(mx - uy * 0.2, my + ux * 0.2);
          const wr = this.mask.contains(mx + uy * 0.2, my - ux * 0.2);
          // Where the river runs up against an underpass cutting (乐桥), the cutting's wall is its bank.
          const s = this.cutHeightAt(mx, my) !== null ? 0 : wl && !wr ? 1 : wr && !wl ? -1 : 0;
          let u = false, ps = false;
          if (s && near) {
            const e = this.deckEdgeDistance(mx, my);
            u = e < 0.35;
            ps = e < -0.05;
          }
          // Under a landing's gangway: walked across, no coping on top (ISSUES B74).
          if (s && this.platforms.length && this.platformAt(mx, my, -0.05) !== null) u = ps = true;
          if (p === 0) { side = s; under = u; pass = ps; continue; }
          if (s !== side || u !== under || ps !== pass) {
            emit(p / pieces);
            side = s; under = u; pass = ps; t0 = p / pieces;
          }
        }
        emit(1);
      }
    }
  }
}
