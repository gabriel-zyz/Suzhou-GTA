import type { WorldData } from './types';
import { polyline, sampleAt, type Polyline, type Terrain } from './terrain';
import { pingjiangArchRoute } from './pingjiang';

/**
 * Where 平江河's own tour boats lie still (一级清单第 12 项; B238, B239, B240): a row at the landing (the tours' first
 * point), two along 平江路's bank by the landing's steps, and up to BAY_BOATS alongside the basin's banks south of
 * 白塔东路 nose to tail, a second alongside the first where there is room. Each placed by the boat's whole outline as
 * drawn (boats.ts pingjiangBoatGeometry: the tyres hung over the sides are its widest, the hull's blunt ends its
 * longest), clear of the banks' walls, the decks, the flights of steps, the tours' way and every other boat; where one
 * doesn't fit, it is left out (b239 pj-pier, pj-bay: awnings over the bank's wall, a bow into the jetty, five side by
 * side closer than a boat's width). Shared by the game (boats.ts) and the check (invariants.mjs 停船压岸或叠船).
 */
export interface Hull { x: number; y: number; ux: number; uy: number }

/** The boat's outline: half its length (hull ends) and half its width over the tyres (m). */
export const PJ_HULL = { hl: 3.55, hb: 1.2 };
/** Room kept from a bank's line (its wall's face and coping stand a little out over the water) and between boats (m). */
export const PJ_MOOR_CLEAR = { bank: 0.25, boat: 0.15 };
const AT_LANDING = 5, BAY_BOATS = 10;

/** The outline's points (corners and every half metre round it), grown by `grow`. */
export function hullOutline(h: Hull, grow = 0): number[][] {
  const HL = PJ_HULL.hl + grow, HB = PJ_HULL.hb + grow, out: number[][] = [];
  const nL = Math.ceil((2 * HL) / 0.5), nB = Math.ceil((2 * HB) / 0.5);
  const at = (a: number, l: number) => out.push([h.x + h.ux * a - h.uy * l, h.y + h.uy * a + h.ux * l]);
  for (let i = 0; i <= nL; i++) { const a = -HL + (2 * HL * i) / nL; at(a, -HB); at(a, HB); }
  for (let i = 1; i < nB; i++) { const l = -HB + (2 * HB * i) / nB; at(-HL, l); at(HL, l); }
  return out;
}

/** Two boats' outlines overlapping, with `gap` between them at least (separating axes of the two rectangles). */
export function hullsClash(a: Hull, b: Hull, gap: number): boolean {
  for (const [ax, ay] of [[a.ux, a.uy], [-a.uy, a.ux], [b.ux, b.uy], [-b.uy, b.ux]]) {
    const ext = (h: Hull) => Math.abs(h.ux * ax + h.uy * ay) * PJ_HULL.hl + Math.abs(-h.uy * ax + h.ux * ay) * PJ_HULL.hb;
    if (Math.abs((b.x - a.x) * ax + (b.y - a.y) * ay) >= ext(a) + ext(b) + gap) return false;
  }
  return true;
}

const segD = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
  return Math.hypot(ax + dx * t - x, ay + dy * t - y);
};

/** Whether the boat's whole outline is on open water: in it, under no deck, and clear of every bank's line. */
export function hullAfloat(h: Hull, terrain: Terrain): boolean {
  const pts = hullOutline(h);
  if (!pts.every(([x, y]) => terrain.inWater(x, y) && !terrain.deckAt(x, y))) return false;
  const r = Math.hypot(PJ_HULL.hl, PJ_HULL.hb) + 1;
  for (const b of terrain.banks) {
    if (Math.abs((b.ax + b.bx) / 2 - h.x) > r + 3 || Math.abs((b.ay + b.by) / 2 - h.y) > r + 3) continue;
    if (pts.some(([x, y]) => segD(x, y, b.ax, b.ay, b.bx, b.by) < PJ_MOOR_CLEAR.bank)) return false;
  }
  return true;
}

/** 平江河's boats lying still, in the order laid (landing row, by the steps, the basin); `bay` counts the basin's. */
export function pjMooredHulls(world: WorldData, terrain: Terrain, steps: { x: number; y: number; r: number }[], rng: () => number): { hulls: Hull[]; bay: number } {
  const hulls: Hull[] = [];
  let bay = 0;
  const tmp = [0, 0, 0, 0];
  const clear = (h: Hull) => !hulls.some((o) => hullsClash(o, h, PJ_MOOR_CLEAR.boat));
  for (const t of world.rowBoats ?? []) {
    const route = polyline(pingjiangArchRoute(t.p, terrain));
    if (route.length < 20) continue;
    // The landing: side by side along its edge, out from the route's first point, a boat's width and a hand apart.
    sampleAt(route, 0, tmp);
    const [px, py] = t.pier, ux = tmp[2], uy = tmp[3], step = 2 * PJ_HULL.hb + PJ_MOOR_CLEAR.boat + 0.1;
    for (let i = 0; i < AT_LANDING; i++) {
      const o = (i - (AT_LANDING - 1) / 2) * step, h = { x: px - uy * o, y: py + ux * o, ux, uy };
      if (hullAfloat(h, terrain) && clear(h)) hulls.push(h);
    }
    // Two more along 平江路's bank either side of the landing's steps, waiting for passengers.
    if (t.landing) {
      const [lx, ly] = t.landing;
      let best = 0, bd = Infinity;
      for (let i = 0; i + 3 < t.p.length; i += 2) { const d = Math.hypot(t.p[i] - lx, t.p[i + 1] - ly); if (d < bd) { bd = d; best = i; } }
      const dx = t.p[best + 2] - t.p[best], dy = t.p[best + 3] - t.p[best + 1], dl = Math.hypot(dx, dy) || 1, bx = dx / dl, by = dy / dl;
      const ox = t.p[best] - lx, oy = t.p[best + 1] - ly, ol = Math.hypot(ox, oy) || 1;
      for (const along of [-5.5, 5.5]) for (const off of [0.45, 0.7, 0.95]) {
        const h = { x: lx + bx * along + (ox / ol) * (PJ_HULL.hb + off), y: ly + by * along + (oy / ol) * (PJ_HULL.hb + off), ux: bx, uy: by };
        if (hullAfloat(h, terrain) && clear(h)) { hulls.push(h); break; }
      }
    }
    bay += mooredInBay(t.pier, route, terrain, rng, steps, hulls, clear);
  }
  return { hulls, bay };
}

/**
 * The basin south of 白塔东路 (pj_commons_36 _37, 资料报告: some ten boats lying there): alongside its banks nose to
 * tail, a second alongside the first where the tours' way leaves room, clear of the flights of steps. The basin is the
 * map's own water (锁住的数据); none is added.
 */
function mooredInBay(pier: number[], route: Polyline, terrain: Terrain, rng: () => number, steps: { x: number; y: number; r: number }[], hulls: Hull[], clear: (h: Hull) => boolean): number {
  const [px, py] = pier;
  const tmp = [0, 0, 0, 0];
  const lane: number[][] = [];
  for (let s = 0; s <= Math.min(route.length, 90); s += 0.5) { sampleAt(route, s, tmp); lane.push([tmp[0], tmp[1]]); }
  // A tour boat (as wide) passes along the lane with a hand's breadth to spare either side.
  const offLane = (h: Hull) => hullOutline(h).every(([qx, qy]) => lane.every(([lx, ly]) => Math.hypot(lx - qx, ly - qy) > PJ_HULL.hb + 0.35));
  const fits = (h: Hull) => hullAfloat(h, terrain) && offLane(h) && !steps.some((p) => Math.hypot(p.x - h.x, p.y - h.y) < p.r + PJ_HULL.hl) && clear(h);
  const inner: (Hull & { nx: number; ny: number })[] = [];
  let added = 0;
  const runs = terrain.banks.filter((r) => !r.underDeck && !r.passable && Math.hypot((r.ax + r.bx) / 2 - px, (r.ay + r.by) / 2 - py) < 22);
  for (const r of runs) {
    const len = Math.hypot(r.bx - r.ax, r.by - r.ay);
    if (len < 0.3) continue;
    const tx = (r.bx - r.ax) / len, ty = (r.by - r.ay) / len, flip = rng() < 0.5 ? 1 : -1;
    for (let a = 0; a <= len && added < BAY_BOATS; a += 0.5) {
      const off = PJ_HULL.hb + PJ_MOOR_CLEAR.bank + 0.05;
      const h = { x: r.ax + tx * a + r.nx * off, y: r.ay + ty * a + r.ny * off, ux: tx * flip, uy: ty * flip };
      if (!fits(h)) continue;
      hulls.push(h);
      added++;
      inner.push({ ...h, nx: r.nx, ny: r.ny });
    }
  }
  for (const h of inner) {
    if (added >= BAY_BOATS) break;
    const o = { x: h.x + h.nx * (2 * PJ_HULL.hb + PJ_MOOR_CLEAR.boat + 0.05), y: h.y + h.ny * (2 * PJ_HULL.hb + PJ_MOOR_CLEAR.boat + 0.05), ux: h.ux, uy: h.uy };
    if (fits(o)) { hulls.push(o); added++; }
  }
  return added;
}
