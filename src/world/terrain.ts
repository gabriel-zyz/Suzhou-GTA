import { RoadClass, type WorldData } from './types';
import { SegmentGrid } from './segmentGrid';
import { ribbonEdges } from './meshBuilder';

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

const CELL = 16;
/** Steepest deck slope allowed, so cars can still drive over. */
const MAX_SLOPE = 0.42;
/** Longest water crossing that still gets a stone arch bridge. */
const MAX_ARCH_SPAN = 130;
/** Longest untagged crossing treated as a culvert rather than a road that is simply wet. */
const MAX_CULVERT = 30;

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
 */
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
        const lo = Math.max(0, Math.ceil((Math.min(ay, by) - this.y0) / CELL - 0.5));
        const hi = Math.min(this.rows - 1, Math.floor((Math.max(ay, by) - this.y0) / CELL - 0.5));
        for (let r = lo; r <= hi; r++) rowEdges[r].push(e);
      }
    }
    // Sweep each row of cell centres from the east: an upward edge adds one
    // to the winding of every point west of it, a downward edge subtracts one.
    const xs: number[] = [], dirs: number[] = [], order: number[] = [];
    for (let r = 0; r < this.rows; r++) {
      const yc = this.y0 + (r + 0.5) * CELL;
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
        const xc = this.x0 + (c + 0.5) * CELL;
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
      const cx = this.x0 + (c + 0.5) * CELL, cy = this.y0 + (r + 0.5) * CELL;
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
export interface Deck {
  line: Polyline;
  /** Half width of the walkable surface (the road's half width). */
  hw: number;
  /** Extent of the water under the deck. */
  s0: number;
  s1: number;
  arched: boolean;
  /** Crown height above the street; the hump peaks over the middle of the water. */
  rise: number;
  crest: number;
  arches: Arch[];
  /** Parapet height above the deck (0 = none). */
  rail: number;
  /** Stretches with a parapet on the left (0) and right (1) side, as [from, to] pairs. */
  rails: [number[], number[]];
  k: RoadClass;
}

/** Walking height on a deck at distance s. */
export function deckHeight(d: Deck, s: number): number {
  if (!d.arched) return DECK_BASE;
  const L = d.line.length;
  const f = s <= d.crest ? s / d.crest : (L - s) / (L - d.crest);
  return DECK_BASE + (d.rise * (1 - Math.cos(Math.PI * Math.min(Math.max(f, 0), 1)))) / 2;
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

export class Terrain {
  readonly decks: Deck[] = [];
  readonly banks: BankRun[] = [];
  /** Water areas as rings with the water on their left (polygon outers, holes, canal ribbons). */
  readonly waterRings: number[][] = [];
  private readonly mask: WaterMask;
  private readonly deckGrid = new SegmentGrid(32);
  private maxHw = 0;
  private readonly tmp = [0, 0, 0, 0];
  private readonly nearDecks = new Map<number, [number, number]>();

  constructor(world: WorldData) {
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
    this.buildDecks(world);
    this.buildBanks();
  }

  /** True inside a canal, river or pond (bridges don't count: see heightAt). */
  inWater(x: number, y: number): boolean {
    return this.mask.contains(x, y);
  }

  /** Height of whatever one stands on at a map point: street, bridge deck, or the water surface. */
  heightAt(x: number, y: number): number {
    const h = this.deckHeightAt(x, y);
    if (h !== null) return h;
    return this.mask.contains(x, y) ? WATER_LEVEL : 0;
  }

  /** True where an entity would drop into the water (no deck over it). */
  isOpenWater(x: number, y: number): boolean {
    return this.deckHeightAt(x, y) === null && this.mask.contains(x, y);
  }

  private deckHeightAt(x: number, y: number): number | null {
    let best: number | null = null;
    for (const [deck, [along, dist]] of this.closestOnDecks(x, y, this.maxHw)) {
      const d = this.decks[deck];
      if (along < 0 || along > d.line.length || dist > d.hw + 0.05) continue;
      const h = deckHeight(d, along);
      if (best === null || h > best) best = h;
    }
    return best;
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

  private buildDecks(world: WorldData): void {
    const roads = world.roads;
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

    // Bridges: chain up consecutive bridge ways, then reach a few metres into
    // the streets at each end so the hump can ramp up on land.
    const EXTEND = 6;
    const used = new Set<number>();
    roads.forEach((r, i) => {
      if (!r.b || used.has(i) || r.p.length < 4) return;
      used.add(i);
      let pts = r.p.slice();
      const isBridge = (j: number) => roads[j].b === 1 && roads[j].k === r.k;
      for (let pass = 0; pass < 2; pass++) {
        for (let next = continuation(pts, used, isBridge, 0.7); next; next = continuation(pts, used, isBridge, 0.7)) {
          used.add(next.i);
          pts = pts.concat(next.pts.slice(2));
        }
        const street = continuation(pts, used, (j) => !roads[j].b, 0.5);
        if (street) pts = pts.concat(head(street.pts, EXTEND).slice(2));
        pts = reversed(pts);
      }
      this.addCrossings(polyline(pts), r.w / 2, r.k, true);
    });
    // Untagged roads across water: flat culverts at street level.
    roads.forEach((r) => {
      if (r.b || r.p.length < 4) return;
      this.addCrossings(polyline(r.p), r.w / 2, r.k, false);
    });
  }

  /** Finds where a road centreline crosses water and adds a deck for each crossing. */
  private addCrossings(line: Polyline, hw: number, k: RoadClass, bridge: boolean): void {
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
      let arched = false;
      if (bridge && crossing && span <= MAX_ARCH_SPAN) {
        arched = k <= RoadClass.Pedestrian || (span <= 16 && this.straight(line, s0, s1));
      }
      if (!arched && !bridge && span > (k === RoadClass.Footway ? 20 : MAX_CULVERT)) continue;
      this.addDeck(line, s0, s1, hw, k, arched);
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

  private addDeck(line: Polyline, s0: number, s1: number, hw: number, k: RoadClass, arched: boolean): void {
    const span = s1 - s0;
    let rise = 0, ramp = 0.5;
    if (arched) {
      rise = archRise(k, span);
      ramp = Math.min(Math.max(rise * 1.4, 1.5), 4);
    }
    const a = Math.max(0, s0 - ramp), b = Math.min(line.length, s1 + ramp);
    const sub = subPolyline(line, a, b);
    if (sub.length < 0.5) return;
    const d: Deck = {
      line: sub, hw, s0: s0 - a, s1: s1 - a, arched, rise, crest: (s0 + s1) / 2 - a, arches: [],
      rail: arched ? 0.85 : k === RoadClass.Footway ? 0.45 : 0.7, rails: [[], []], k,
    };
    if (arched) {
      // Keep the approach ramps drivable.
      const shortest = Math.min(d.crest, sub.length - d.crest);
      d.rise = Math.min(d.rise, (MAX_SLOPE * 2 * shortest) / Math.PI);
      this.addArches(d);
      d.rails[0].push(Math.max(0, d.s0 - 0.5), Math.min(sub.length, d.s1 + 0.5));
      d.rails[1].push(Math.max(0, d.s0 - 0.5), Math.min(sub.length, d.s1 + 0.5));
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
    const n = span <= 18 ? 1 : 2 * Math.round((span / 14 - 1) / 2) + 1;
    const pier = n > 1 ? 1.4 : 0;
    const width = (span - pier * (n - 1)) / n;
    for (let i = 0; i < n; i++) {
      const m = d.s0 + width / 2 + i * (width + pier);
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
        const pieces = Math.max(1, Math.ceil(len / (near ? 0.25 : 2)));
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
          const s = wl && !wr ? 1 : wr && !wl ? -1 : 0;
          let u = false, ps = false;
          if (s && near) {
            const e = this.deckEdgeDistance(mx, my);
            u = e < 0.35;
            ps = e < -0.05;
          }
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
