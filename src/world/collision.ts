import { BUS_STOP_STRIDE, ROCKERY_STRIDE, RoadClass, type WorldData } from './types';
import { COMPOUND_GATE, GARDEN_WALL_HEIGHT, MOON_PASS, STREET_WALL_HEIGHT, YARD_WALL_HEIGHT, isMoonGate, museumStreetWalls, museumYardWallsHidden } from './gardenWalls';
import { SegmentGrid } from './segmentGrid';
import { BARRIER, CLEARANCE, CUT_WALL, DECK_SKIN, GIRDER, PIER_SIZE, deckHeight, sampleAt, viaductHeight, type Terrain } from './terrain';
import { WALL_T, toMap, type Shop, type Shops } from './shops';
import { opening, openingSolids } from './shopfronts';
import { landmarkGateColliders } from './landmarkGates';
import { scenicGateColliders } from './scenicGates';
import { estateGateParts, estateGatesOf } from './estateGates';
import { CITY_WALL, STAIR, at, flightsOf } from './ramparts';
import type { MuseumHall } from './museumHall';

function closestOnSegment(px: number, py: number, s: number[], i: number): [number, number, number] {
  const d = nearestOnSegment(px, py, s, i);
  return [NEAREST.x, NEAREST.y, d];
}

/** Where nearestOnSegment found the nearest point. */
const NEAREST = { x: 0, y: 0 };

/** Distance from (px, py) to segment i of s, the nearest point left in NEAREST: nothing made, for the hot paths (ISSUES F16). */
function nearestOnSegment(px: number, py: number, s: number[], i: number): number {
  const ax = s[i], ay = s[i + 1], dx = s[i + 2] - ax, dy = s[i + 3] - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / len2, 0), 1) : 0;
  const cx = ax + dx * t, cy = ay + dy * t, ex = px - cx, ey = py - cy;
  NEAREST.x = cx;
  NEAREST.y = cy;
  return Math.sqrt(ex * ex + ey * ey);
}

/** Height given to canal banks: solid for walking and driving, low enough for the camera to see over. */
const BANK_HEIGHT = 0.8;
/** Body height: a raised wall whose bottom is above the feet by more than this is overhead. */
const BODY = 1.7;
/** Feet this far above a wall's top clear it. */
const CLEAR = 0.2;

/**
 * Building walls, canal banks, bridge parapets and viaduct barriers as solid
 * segments. Walls stand on the ground up to a top height, except raised ones
 * (barriers along the high part of a viaduct), which also have a bottom:
 * callers pass the height of the feet, so people and cars pass under the
 * viaduct, and over the lower walls when up on it.
 */
export class WallCollider {
  private readonly grid = new SegmentGrid(16);
  private readonly raised = new SegmentGrid(16);
  private readonly bottoms: number[] = [];
  /** The edge of the town: stops people and vehicles at any height, but the camera sees across it. */
  private readonly fence = new SegmentGrid(32);
  /** Garden gates: stop vehicles (and traffic routing), let people through. */
  private readonly gates = new SegmentGrid(16);
  /** 苏州博物馆's front glass doors (museumHall.ts): a wall for everyone while `museumShut`, by night. */
  private readonly shutDoors = new SegmentGrid(16);
  museumShut = false;
  /** Hedges: stop people; vehicles plough through them. */
  private readonly hedges = new SegmentGrid(16);

  /**
   * `shops`: their openings let people (not vehicles) into the rooms behind the shopfronts. `hall`: 苏州博物馆's lobby
   * (museumHall.ts, ISSUES B203), its footprint's walls with the doorways cut (open to people only) and its terrace's rail.
   */
  constructor(world: WorldData, terrain: Terrain, shops?: Shops, hall?: MuseumHall | null, openPavilions?: ReadonlySet<number>) {
    if (hall) {
      for (const [x0, y0, x1, y1, h] of hall.walls) this.grid.add(x0, y0, x1, y1, h);
      for (const [x0, y0, x1, y1] of hall.doors) this.gates.add(x0, y0, x1, y1, 3);
      for (const [x0, y0, x1, y1] of hall.frontDoors) this.shutDoors.add(x0, y0, x1, y1, 3);
    }
    world.buildings.forEach((b, bi) => {
      // (A block bridging a lane, b.lf, is open underneath: nothing to walk into but its columns, which are small.)
      if (b.lf || bi === hall?.index || openPavilions?.has(bi)) return;
      [b.p, ...(b.hl ?? [])].forEach((ring, ri) => {
        const n = ring.length / 2;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const list = ri === 0 ? shops?.onWall(bi, i) : undefined;
          if (list) this.addShopfront(ring[i * 2], ring[i * 2 + 1], ring[j * 2], ring[j * 2 + 1], b.h, list);
          else this.grid.add(ring[i * 2], ring[i * 2 + 1], ring[j * 2], ring[j * 2 + 1], b.h);
        }
      });
    });
    // Bus shelters: the back wall and the two ends (the front is open).
    const stops = world.busStops ?? [];
    for (let i = 0; i + BUS_STOP_STRIDE - 1 < stops.length; i += BUS_STOP_STRIDE) {
      const [x, y, face] = stops.slice(i, i + 3);
      const fx = Math.cos(face), fy = Math.sin(face), ax = -fy, ay = fx;
      const corner = (u: number, v: number): [number, number] => [x + ax * u + fx * v, y + ay * u + fy * v];
      const [b0, b1, f0, f1] = [corner(-3.5, -0.75), corner(3.5, -0.75), corner(-3.5, 0.2), corner(3.5, 0.2)];
      this.grid.add(b0[0], b0[1], b1[0], b1[1], 2.6);
      this.grid.add(b0[0], b0[1], f0[0], f0[1], 2.6);
      this.grid.add(b1[0], b1[1], f1[0], f1[1], 2.6);
    }
    // Rockeries: a solid hill of stone.
    const rk = world.rockeries ?? [];
    for (let i = 0; i + ROCKERY_STRIDE - 1 < rk.length; i += ROCKERY_STRIDE) {
      const [x, y, r, h] = rk.slice(i, i + 4);
      for (let k = 0; k < 10; k++) {
        const a0 = (k / 10) * Math.PI * 2, a1 = ((k + 1) / 10) * Math.PI * 2;
        this.grid.add(x + Math.cos(a0) * r * 0.85, y + Math.sin(a0) * r * 0.85, x + Math.cos(a1) * r * 0.85, y + Math.sin(a1) * r * 0.85, h);
      }
    }
    for (const w of world.gardenWalls ?? []) {
      for (let i = 0; i + 3 < w.length; i += 2) this.grid.add(w[i], w[i + 1], w[i + 2], w[i + 3], GARDEN_WALL_HEIGHT);
    }
    const yw = world.yardWalls ?? [];
    // (苏州博物馆's yard walls that only doubled another wall aren't drawn, gardenWalls.ts museumYardWallsHidden, B202.)
    const museumHidden = museumYardWallsHidden(world);
    for (let i = 0; i + 3 < yw.length; i += 4) if (!museumHidden.has(i / 4)) this.grid.add(yw[i], yw[i + 1], yw[i + 2], yw[i + 3], YARD_WALL_HEIGHT);
    const sw = world.streetWalls ?? [];
    // (Nor the museum's free-standing street-wall pieces, gardenWalls.ts museumStreetWalls, B202 齐门路孤立墙片.)
    const museumStreetHidden = museumStreetWalls(world).hidden;
    for (let i = 0; i + 4 < sw.length; i += 5) if (!museumStreetHidden.has(i / 5)) this.grid.add(sw[i], sw[i + 1], sw[i + 2], sw[i + 3], STREET_WALL_HEIGHT);
    // Estate gates (B114): piers, door post, booth and the folding gate as drawn are solid; the rest of the drive stops vehicles.
    for (const g of estateGatesOf(world)) {
      const f = g.f, at = (u: number, w: number): [number, number] => [f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w];
      this.gates.add(...at(-g.width / 2, 0), ...at(g.width / 2, 0), 3);
      for (const [u0, u1, w0, w1, top] of estateGateParts(g)) {
        const a = at(u0, w0), b = at(u1, w0), c = at(u1, w1), d = at(u0, w1);
        for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) this.grid.add(...p, ...q, top);
      }
    }
    // Compound gates (苏州中学): the piers and posts are solid, the drive stops vehicles, the side doors are open.
    const cg = world.compoundGates ?? [];
    for (let i = 0; i + 4 < cg.length; i += 5) {
      const [x, y, ang, width] = cg.slice(i, i + 4);
      const ux = Math.cos(ang), uy = Math.sin(ang), wx = -uy, wy = ux;
      const at = (u: number, w: number): [number, number] => [x + ux * u + wx * w, y + uy * u + wy * w];
      const { pierW, door, post, pier } = COMPOUND_GATE;
      const half = width / 2;
      this.gates.add(...at(-half, 0), ...at(half, 0), 3);
      for (const s of [-1, 1]) {
        for (const [u0, u1, hw] of [[half, half + pierW, pierW / 2], [half + pierW + door, half + pierW + door + post, post / 2]]) {
          const a = at(s * u0, -hw), b = at(s * u1, -hw), c = at(s * u1, hw), d = at(s * u0, hw);
          for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) this.grid.add(...p, ...q, pier);
        }
      }
    }
    // 相门's wall and gate tower (the gateway is open to people), 苏州大学's gate and main building.
    // The scenic spots' gates (ISSUES B126): walls, piers, posts and halls solid; their ways in open to people only.
    const sg = scenicGateColliders(world);
    for (const [x0, y0, x1, y1, h] of sg.walls) this.grid.add(x0, y0, x1, y1, h);
    for (const [x0, y0, x1, y1] of sg.drives) this.gates.add(x0, y0, x1, y1, 3);
    const lg = landmarkGateColliders(world);
    for (const [x0, y0, x1, y1, h] of lg.walls) this.grid.add(x0, y0, x1, y1, h);
    for (const [x0, y0, x1, y1] of lg.drives) this.gates.add(x0, y0, x1, y1, 3);
    for (const [x0, y0, x1, y1, bottom, top] of lg.raised) this.addRaised(x0, y0, x1, y1, bottom, top);
    // The foot of each flight up a city wall: people go up, nothing on wheels (ISSUES B75).
    for (const fl of flightsOf(world)) {
      const w0 = fl.ws * (CITY_WALL.foot - 0.3), w1 = fl.ws * (CITY_WALL.foot + STAIR.width + 0.3), u1 = STAIR.run + 0.3, u0 = STAIR.run - 4;
      const c = [at(fl.f, u0, w1), at(fl.f, u1, w1), at(fl.f, u1, w0)];
      for (let k = 0; k + 1 < c.length; k++) this.gates.add(...c[k], ...c[k + 1], 3);
    }
    const gates = world.gardenGates ?? [];
    for (let i = 0; i + 5 < gates.length; i += 6) {
      const [x, y, ang, width, main] = gates.slice(i, i + 5);
      const ux = (Math.cos(ang) * width) / 2, uy = (Math.sin(ang) * width) / 2;
      this.gates.add(x - ux, y - uy, x + ux, y + uy, 3);
      // A moon gate's wall closes the opening except for the round doorway.
      if (isMoonGate(width, main === 1)) {
        const k = MOON_PASS / (width / 2);
        for (const s of [-1, 1]) this.grid.add(x + s * ux, y + s * uy, x + s * ux * k, y + s * uy * k, GARDEN_WALL_HEIGHT);
      }
    }
    this.addCanalBanks(terrain);
    this.addViaducts(terrain);
    this.addCuts(terrain);
    const r = world.boundary ?? [];
    for (let i = 0, n = r.length / 2; i < n; i++) {
      const j = (i + 1) % n;
      this.fence.add(r[i * 2], r[i * 2 + 1], r[j * 2], r[j * 2 + 1], 0);
    }
  }

  /**
   * A shopfront wall: solid between the openings; each open shop's door
   * stops vehicles only, the rest of its opening (glass, lattice leaves, the
   * wall round a takeaway's window) everyone, with the lintel overhead, the
   * walls of its room behind (as tall as the house, so the camera stays inside
   * too), and whatever its shopfront puts out (an open shop's counter, a
   * stair door's passage: shopfronts.ts).
   */
  private addShopfront(ax: number, ay: number, bx: number, by: number, h: number, list: Shop[]): void {
    const len = Math.hypot(bx - ax, by - ay);
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    const at = (t: number): [number, number] => [ax + ux * t, ay + uy * t];
    const solid = (t0: number, t1: number) => {
      if (t1 - t0 > 0.01) this.grid.add(...at(t0), ...at(t1), h);
    };
    let t = 0;
    for (const s of list) {
      if (s.closed) continue;
      const tc = (s.cx - ax) * ux + (s.cy - ay) * uy, a = tc + s.open0, b = tc + s.open1;
      solid(t, a);
      const o = opening(s);
      let g = a;
      for (const [g0, g1] of o.gaps) {
        solid(g, tc + g0);
        this.gates.add(...at(tc + g0), ...at(tc + g1), 3);
        g = tc + g1;
      }
      solid(g, b);
      this.addRaised(...at(a), ...at(b), s.openTop, h);
      t = b;
      const wall = (x0: number, z0: number, x1: number, z1: number, top = h) => this.grid.add(...toMap(s, x0, z0), ...toMap(s, x1, z1), top);
      const extra = openingSolids(s, o);
      for (let i = 0; i + 4 < extra.length; i += 5) wall(extra[i], extra[i + 1], extra[i + 2], extra[i + 3], Math.min(h, extra[i + 4]));
      // A stair door's passage is walled by its own sides (above).
      if (o.door === 'stairs') continue;
      wall(s.open0, 0, s.open0, WALL_T);
      wall(s.open0, WALL_T, s.room0, WALL_T);
      wall(s.room0, WALL_T, s.room0, s.depth);
      wall(s.room0, s.depth, s.room1, s.depth);
      wall(s.room1, s.depth, s.room1, WALL_T);
      wall(s.room1, WALL_T, s.open1, WALL_T);
      wall(s.open1, WALL_T, s.open1, 0);
    }
    solid(t, len);
  }

  /** Adds solid walls standing on the ground, as [x0, y0, x1, y1, top] each (the planted belts' hedges). */
  addSolid(list: number[]): void {
    for (let i = 0; i + 4 < list.length; i += 5) this.grid.add(list[i], list[i + 1], list[i + 2], list[i + 3], list[i + 4]);
  }

  /**
   * Whether a solid wall (a building's, a fixture's outline: not a hedge, a gate or the town's edge) comes within `r` of
   * map point (x, y), leaving out those `skip` says (laneClutter.ts: the wall a thing stands against).
   */
  solidNear(x: number, y: number, r: number, skip?: (ax: number, ay: number, bx: number, by: number) => boolean): boolean {
    const list = this.grid.within(x - r, y - r, x + r, y + r), s = this.grid.data;
    for (let k = 0; k < list.length; k++) {
      const i = list[k];
      if (nearestOnSegment(x, y, s, i) >= r) continue;
      if (skip?.(s[i], s[i + 1], s[i + 2], s[i + 3])) continue;
      return true;
    }
    return false;
  }

  /** Adds hedge sides, as for addSolid: walls to people, but vehicles drive through. */
  addHedges(list: number[]): void {
    for (let i = 0; i + 4 < list.length; i += 5) this.hedges.add(list[i], list[i + 1], list[i + 2], list[i + 3], list[i + 4]);
  }

  private addRaised(ax: number, ay: number, bx: number, by: number, bottom: number, top: number): void {
    this.raised.add(ax, ay, bx, by, top);
    this.bottoms.push(bottom);
  }

  /**
   * Crash barriers along both sides of each viaduct (open where carriageways
   * merge or split), retaining walls along its solid ramps, a wall across
   * where the ramp leaves room underneath, and the piers.
   */
  private addViaducts(terrain: Terrain): void {
    const p = [0, 0, 0, 0];
    terrain.viaducts.forEach((v, vi) => {
      const L = v.line.length;
      const n = Math.max(1, Math.ceil(L / 2));
      let px = [0, 0], py = [0, 0], ph = 0;
      for (let k = 0; k <= n; k++) {
        const s = (L * k) / n;
        sampleAt(v.line, s, p);
        const h = viaductHeight(v, s);
        const x = [p[0] - p[3] * v.hw, p[0] + p[3] * v.hw], y = [p[1] + p[2] * v.hw, p[1] - p[2] * v.hw];
        if (k > 0) {
          const hm = (h + ph) / 2;
          for (const side of [0, 1]) {
            if (Math.max(h, ph) < 0.35) continue;
            const mx = (x[side] + px[side]) / 2, my = (y[side] + py[side]) / 2;
            if (terrain.barrierOpen(vi, mx, my, hm)) continue;
            if (hm < CLEARANCE) this.grid.add(px[side], py[side], x[side], y[side], hm + BARRIER);
            else this.addRaised(px[side], py[side], x[side], y[side], hm - GIRDER, hm + BARRIER);
          }
          // Across the deck where the ramp rises clear of the ground: the face of the embankment.
          if ((ph < CLEARANCE) !== (h < CLEARANCE)) this.grid.add(x[0], y[0], x[1], y[1], CLEARANCE - GIRDER);
        }
        px = x;
        py = y;
        ph = h;
      }
    });
    for (const q of terrain.piers) {
      const [a, c] = PIER_SIZE;
      const nx = -q.ty, ny = q.tx;
      const corner = (u: number, w: number): [number, number] => [q.x + q.tx * u + nx * w, q.y + q.ty * u + ny * w];
      const pts = [corner(-a, -c), corner(a, -c), corner(a, c), corner(-a, c)];
      for (let i = 0; i < 4; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % 4];
        this.grid.add(ax, ay, bx, by, q.top);
      }
    }
  }

  /**
   * Underpass cuttings: the side walls keep the traffic in, and a railing
   * along the top keeps people at street level from falling in. Under a
   * deck across the cutting the wall stops below the deck.
   */
  private addCuts(terrain: Terrain): void {
    const p = [0, 0, 0, 0];
    for (const v of terrain.cuts) {
      const L = v.line.length;
      const n = Math.max(1, Math.ceil(L / 2));
      const lat = v.hw + CUT_WALL;
      let prev: [number, number, number, number, number] | null = null;
      for (let k = 0; k <= n; k++) {
        const s = (L * k) / n;
        sampleAt(v.line, s, p);
        const h = viaductHeight(v, s);
        const cur: [number, number, number, number, number] = [p[0] - p[3] * lat, p[1] + p[2] * lat, p[0] + p[3] * lat, p[1] - p[2] * lat, h];
        if (prev && Math.min(prev[4], h) < -0.35) {
          for (const side of [0, 2]) {
            const mx = (prev[side] + cur[side]) / 2, my = (prev[side + 1] + cur[side + 1]) / 2;
            this.grid.add(prev[side], prev[side + 1], cur[side], cur[side + 1], terrain.deckAt(mx, my) ? -0.3 : 1.1);
          }
        }
        prev = cur;
      }
    }
  }

  /**
   * Water edges become low walls, open only where a bridge (or culvert) deck
   * crosses them, so the only way over a canal is a bridge. The decks'
   * parapets close off their sides over the water.
   */
  private addCanalBanks(terrain: Terrain): void {
    for (const r of terrain.banks) if (!r.passable) this.grid.add(r.ax, r.ay, r.bx, r.by, BANK_HEIGHT);
    const p = [0, 0, 0, 0];
    for (const d of terrain.decks) {
      d.rails.forEach((spans, side) => {
        const lat = side === 0 ? d.hw : -d.hw;
        for (let i = 0; i < spans.length; i += 2) {
          const from = spans[i], to = spans[i + 1];
          const pieces = Math.max(1, Math.ceil((to - from) / 1.5));
          let lx = 0, ly = 0, lh = 0;
          for (let k = 0; k <= pieces; k++) {
            const s = from + ((to - from) * k) / pieces;
            sampleAt(d.line, s, p);
            const x = p[0] - p[3] * lat, y = p[1] + p[2] * lat;
            // Parapet tops follow the hump, so they stay walls for someone up on the crown.
            const h = deckHeight(d, s) + DECK_SKIN + d.rail;
            // Over an underpass the parapet hangs above the traffic below.
            if (k > 0 && d.overpass) this.addRaised(lx, ly, x, y, deckHeight(d, s) - 0.6, Math.max(h, lh));
            else if (k > 0) this.grid.add(lx, ly, x, y, Math.max(h, lh));
            lx = x;
            ly = y;
            lh = h;
          }
        }
      });
    }
  }

  /** Pushes a circle (map space) out of any wall it overlaps at feet height `y`; `vehicle` meets the garden gates, people the hedges. Mutates pos. */
  resolveCircle(pos: { x: number; y: number }, radius: number, y = 0, vehicle = false): void {
    // (Called for every walker every frame: plain loops over the grids' lists, nothing made; ISSUES F16.)
    for (let pass = 0; pass < 2; pass++) {
      const x0 = pos.x - radius, y0 = pos.y - radius, x1 = pos.x + radius, y1 = pos.y + radius;
      this.pushOut(pos, radius, this.grid, x0, y0, x1, y1, y - CLEAR, null, 0);
      this.pushOut(pos, radius, this.raised, x0, y0, x1, y1, y - CLEAR, this.bottoms, y + BODY);
      this.pushOut(pos, radius, this.fence, x0, y0, x1, y1, -Infinity, null, 0);
      if (this.museumShut) this.pushOut(pos, radius, this.shutDoors, x0, y0, x1, y1, y - CLEAR, null, 0);
      if (vehicle) this.pushOut(pos, radius, this.gates, x0, y0, x1, y1, -Infinity, null, 0);
      else this.pushOut(pos, radius, this.hedges, x0, y0, x1, y1, y - CLEAR, null, 0);
    }
  }

  /** Pushes the circle out of the segments of `grid` in the box whose tops reach `low` (and, with `bottoms`, whose bottoms are below `high`). */
  private pushOut(pos: { x: number; y: number }, radius: number, grid: SegmentGrid, x0: number, y0: number, x1: number, y1: number, low: number, bottoms: number[] | null, high: number): void {
    const list = grid.within(x0, y0, x1, y1), s = grid.data;
    for (let k = 0; k < list.length; k++) {
      const i = list[k];
      if (s[i + 4] < low || (bottoms && bottoms[i / 5] > high)) continue;
      const d = nearestOnSegment(pos.x, pos.y, s, i);
      if (d >= radius || d < 1e-6) continue;
      const f = (radius - d) / d;
      pos.x += (pos.x - NEAREST.x) * f;
      pos.y += (pos.y - NEAREST.y) * f;
    }
  }

  /**
   * The highest top (scene height) of the walls within `radius` of map point `pos` that stand in the
   * way of feet at height `y` (a low wall, a hedge to climb over: ISSUES P43); -Infinity if none.
   * The town's edge never counts: it is not to be climbed.
   */
  topAt(pos: { x: number; y: number }, radius: number, y: number): number {
    let top = -Infinity;
    const x0 = pos.x - radius, y0 = pos.y - radius, x1 = pos.x + radius, y1 = pos.y + radius;
    const near = (i: number, s: number[]) => nearestOnSegment(pos.x, pos.y, s, i) < radius;
    this.grid.forEachNear(x0, y0, x1, y1, (i, s) => {
      if (s[i + 4] >= y - CLEAR && near(i, s)) top = Math.max(top, s[i + 4]);
    });
    this.raised.forEachNear(x0, y0, x1, y1, (i, s) => {
      if (s[i + 4] >= y - CLEAR && this.bottoms[i / 5] <= y + BODY && near(i, s)) top = Math.max(top, s[i + 4]);
    });
    this.hedges.forEachNear(x0, y0, x1, y1, (i, s) => {
      if (s[i + 4] >= y - CLEAR && near(i, s)) top = Math.max(top, s[i + 4]);
    });
    if (this.museumShut) this.shutDoors.forEachNear(x0, y0, x1, y1, (i, s) => {
      if (s[i + 4] >= y - CLEAR && near(i, s)) top = Math.max(top, s[i + 4]);
    });
    this.fence.forEachNear(x0, y0, x1, y1, (i, s) => {
      if (near(i, s)) top = Infinity;
    });
    return top;
  }

  /**
   * Fraction (0..1) along the ray from (ax, ay, ah) to (bx, by, bh) at which
   * it first passes through a wall taller than the ray. Returns 1 if clear.
   * `vehicles`: the garden gates count as walls (for routing traffic).
   */
  raycast(ax: number, ay: number, ah: number, bx: number, by: number, bh: number, vehicles = false): number {
    let best = 1;
    const rx = bx - ax, ry = by - ay;
    const test = (i: number, s: number[], bottom: number) => {
      const sx = s[i + 2] - s[i], sy = s[i + 3] - s[i + 1];
      const denom = rx * sy - ry * sx;
      if (Math.abs(denom) < 1e-9) return;
      const qx = s[i] - ax, qy = s[i + 1] - ay;
      const t = (qx * sy - qy * sx) / denom;
      const u = (qx * ry - qy * rx) / denom;
      if (t < 0 || t >= best || u < 0 || u > 1) return;
      const h = ah + (bh - ah) * t;
      if (h < s[i + 4] && h > bottom) best = t;
    };
    const x0 = Math.min(ax, bx), y0 = Math.min(ay, by), x1 = Math.max(ax, bx), y1 = Math.max(ay, by);
    this.grid.forEachNear(x0, y0, x1, y1, (i, s) => test(i, s, -Infinity));
    this.raised.forEachNear(x0, y0, x1, y1, (i, s) => test(i, s, this.bottoms[i / 5]));
    if (this.museumShut) this.shutDoors.forEachNear(x0, y0, x1, y1, (i, s) => test(i, s, -Infinity));
    if (vehicles) this.gates.forEachNear(x0, y0, x1, y1, (i, s) => test(i, s, -Infinity));
    return best;
  }
}

/** Nearest-road lookups for the street-name HUD and teleport snapping. */
export class RoadIndex {
  private readonly named = new SegmentGrid(40);
  private readonly walkable = new SegmentGrid(40);
  private maxRoadRadius = 0;

  /** `elevated`: roads on viaducts, left out of teleport snapping so the player lands on the street. */
  constructor(world: WorldData, elevated: ReadonlySet<number> = new Set()) {
    world.roads.forEach((r, ri) => {
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const [ax, ay, bx, by] = [r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]];
        if (r.n >= 0) this.named.add(ax, ay, bx, by, r.n);
        if (r.k <= RoadClass.Pedestrian && !elevated.has(ri)) {
          const radius = r.k === RoadClass.Pedestrian ? 0 : r.w / 2;
          this.maxRoadRadius = Math.max(this.maxRoadRadius, radius);
          this.walkable.add(ax, ay, bx, by, radius);
        }
      }
    });
  }

  /** Keep the central 2.6 m of pedestrian streets usable as well as the whole carriageway. */
  verge(x: number, y: number): number {
    const reach = this.maxRoadRadius + 5;
    let gap = 5;
    this.walkable.forEachNear(x-reach, y-reach, x+reach, y+reach, (i, s) => {
      gap = Math.min(gap, nearestOnSegment(x, y, s, i) - (s[i+4] || 1.3));
    });
    return gap;
  }

  /** Name index of the closest named road within maxDist, or -1. */
  nameAt(x: number, y: number, maxDist = 30): number {
    let best = maxDist, name = -1;
    this.named.forEachNear(x - maxDist, y - maxDist, x + maxDist, y + maxDist, (i, s) => {
      const [, , d] = closestOnSegment(x, y, s, i);
      if (d < best) { best = d; name = s[i + 4]; }
    });
    return name;
  }

  /** Closest point on a street (not a footpath) within maxDist, or null. */
  snap(x: number, y: number, maxDist = 250): { x: number; y: number } | null {
    let best = maxDist, point: { x: number; y: number } | null = null;
    this.walkable.forEachNear(x - maxDist, y - maxDist, x + maxDist, y + maxDist, (i, s) => {
      const [cx, cy, d] = closestOnSegment(x, y, s, i);
      if (d < best) { best = d; point = { x: cx, y: cy }; }
    });
    return point;
  }
}
