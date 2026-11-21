// No building on a street, houses by the water, the walls.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, kept, STREET_TOL, outBuildings, station, intrusion, spliceBuildings, outHouses, boxRing, spliceHouses,
//   log, Raster, gridBounds, waterPolys, green, plazas, r2, wallGround
// Changes (what it changes itself; not what it hands to a function, nor a list's members): outBuildings (by spliceBuildings),
//   outHouses (by spliceHouses)
// Gives: —
import { STYLE } from '../lib/streetscape.mjs';
import { frontOf } from '../lib/roadStandard.mjs';
import { BoxGrid, closestOnSegment, r1, signedArea, unflat } from '../lib/geometry.mjs';

export function buildingsOffStreets(soFar) {
  const { lap, kept, STREET_TOL, outBuildings, station, intrusion, spliceBuildings, outHouses, boxRing, spliceHouses,
    log, Raster, gridBounds, waterPolys, green, plazas, r2, wallGround } = soFar;
  lap('楼不压路收尾、枕河、城墙');
  // Last word: no unnamed building or house stands on a street or its pavement, whichever step put it
  // there (苏州中学's gate hall on the school's drive, B28). The named ones were moved back above.
  // The bridges over the canals count here too, their pavements carried across (五龙堂, 中街路: ISSUES R41).
  const bridgeFronts = new BoxGrid(20);
  for (const r of kept) {
    if (r.k > 3 || !r.b || r.u || r.bx) continue;
    const reach = r.w / 2 + frontOf(r) - 0.2;
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4);
      bridgeFronts.add(Math.min(ax, bx) - reach, Math.min(ay, by) - reach, Math.max(ax, bx) + reach, Math.max(ay, by) + reach, { ax, ay, bx, by, reach });
    }
  }
  const onBridge = (p) => {
    const n = p.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, L = Math.hypot(p[2 * j] - p[2 * i], p[2 * j + 1] - p[2 * i + 1]), steps = Math.max(1, Math.ceil(L / 0.5));
      for (let k = 0; k < steps; k++) {
        const x = p[2 * i] + ((p[2 * j] - p[2 * i]) * k) / steps, y = p[2 * i + 1] + ((p[2 * j + 1] - p[2 * i + 1]) * k) / steps;
        for (const sg of bridgeFronts.near(x, y, 0)) if (sg.reach - closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] > STREET_TOL) return true;
      }
    }
    return false;
  };
  {
    let dropped = 0;
    for (let i = outBuildings.length - 1; i >= 0; i--) {
      const b = outBuildings[i];
      // (A block bridging a lane, b.lf, stands over the street on purpose: ISSUES B103.)
      if (b === station || b.n != null || b.s === STYLE.PAGODA || b.s === STYLE.TEMPLE || b.lf) continue;
      if (intrusion(b.p).d > STREET_TOL || onBridge(b.p)) { spliceBuildings(i, 1); dropped++; }
    }
    for (let i = outHouses.length - 1; i >= 0; i--) {
      const [cx, cy, ang, hl, hw] = outHouses[i];
      const ring = boxRing(cx, cy, ang, hl, hw);
      if (intrusion(ring).d > STREET_TOL || onBridge(ring)) { spliceHouses(i, 1); dropped++; }
    }
    log(`[mini] buildings still on a street or its pavement dropped: ${dropped}`);
  }
  // Houses that back on to a canal stand on its bank, their walls going straight down into the water (平江河, 中张家巷河:
  // 卫星图 and 全景; ISSUES G11 R43). The squeezed map leaves most of them 2-8 m off the water with a strip of ground
  // behind. Where nothing comes between (no street, footpath or other house), the back wall is moved out to the water,
  // a hand's breadth short of it; its pitched roof grows with it. The street fronts stay where they are, so do the shops.
  {
    const water = new Raster(gridBounds, 0.5), ways = new Raster(gridBounds, 0.5), built = new Raster(gridBounds, 0.5);
    for (const w of waterPolys) water.fill([w.p, ...(w.hl ?? [])]);
    // (A street's pavement too, as far as the houses keep back from it: frontOf.)
    for (const r of kept) ways.strokeLine(r.p, r.w / 2 + (r.k === 4 ? 0.6 : frontOf(r) + 0.3));
    // (Nor across a garden, a park, the moat belt or a square to a pond or the moat.)
    for (const g of green) ways.fill([g.p]);
    for (const q of plazas) ways.fill([q.p]);
    for (const b of outBuildings) if (!b.gone) built.fill([b.p]);
    for (const h of outHouses) if (!h.gone) built.fill([boxRing(h[0], h[1], h[2], h[3], h[4])]);
    const REACH = 8, GAP = 0.3;
    /** How far out from (x, y) along (nx, ny) the water starts; null when a way or another house comes first, or none near. */
    const toWater = (x, y, nx, ny) => {
      for (let d = 0.4; d <= REACH; d += 0.25) {
        const px = x + nx * d, py = y + ny * d;
        if (water.get(px, py)) return d;
        if (ways.get(px, py) || (d > 0.9 && built.get(px, py))) return null;
      }
      return null;
    };
    /** How far an edge (a to b, outward normal n) can move out to the water: the least of three probes along it, or 0. */
    const reach = (ax, ay, bx, by, nx, ny) => {
      let least = Infinity;
      for (const t of [0.15, 0.5, 0.85]) {
        const d = toWater(ax + (bx - ax) * t, ay + (by - ay) * t, nx, ny);
        if (d === null) return 0;
        least = Math.min(least, d);
      }
      return least - GAP >= 0.5 ? least - GAP : 0;
    };
    let walls = 0, houses = 0, metres = 0, held = 0;
    for (const b of outBuildings) {
      if (b.gone || b.n != null || b.civic || b.rh || (b.s !== STYLE.TRADITIONAL && b.s !== STYLE.MODERN)) continue;
      const P = unflat(b.p), sgn = signedArea(P) > 0 ? 1 : -1, n = P.length;
      for (let i = 0; i < n; i++) {
        const [ax, ay] = P[i], [bx, by] = P[(i + 1) % n], L = Math.hypot(bx - ax, by - ay);
        if (L < 2) continue;
        // Outward normal: right of the edge for a counter-clockwise ring.
        const nx = ((by - ay) / L) * sgn, ny = (-(bx - ax) / L) * sgn;
        const d = reach(ax, ay, bx, by, nx, ny);
        if (!d) continue;
        P[i] = [ax + nx * d, ay + ny * d];
        P[(i + 1) % n] = [bx + nx * d, by + ny * d];
        // (The probes look straight out from the wall; its corners, carried along, can still cut into a street or a bridge
        // beside it: 白塔东路 over 平江河 at (404,560). Then the wall stays.)
        if (intrusion(P.flat()).d > STREET_TOL || onBridge(P.flat())) {
          held++;
          P[i] = [ax, ay];
          P[(i + 1) % n] = [bx, by];
          continue;
        }
        // The roof's box, where the wall is one of its ends or sides.
        if (b.g) {
          const [cx, cy, ang, hl, hw, kind] = b.g, ux = Math.cos(ang), uy = Math.sin(ang), along = nx * ux + ny * uy;
          if (Math.abs(along) > 0.9) b.g = [r1(cx + nx * d / 2), r1(cy + ny * d / 2), ang, r2(hl + d / 2), hw, kind];
          else if (Math.abs(along) < 0.45) b.g = [r1(cx + nx * d / 2), r1(cy + ny * d / 2), ang, hl, r2(hw + d / 2), kind];
        }
        walls++;
        metres += d;
      }
      b.p = P.flat().map(r1);
    }
    for (const h of outHouses) {
      if (h.gone) continue;
      const [cx, cy, ang, hl, hw] = h, ux = Math.cos(ang), uy = Math.sin(ang);
      // Its four sides: (normal, half extent across it).
      for (const [nx, ny, key] of [[ux, uy, 3], [-ux, -uy, 3], [-uy, ux, 4], [uy, -ux, 4]]) {
        const half = key === 3 ? h[3] : h[4], along = key === 3 ? h[4] : h[3], px = h[0] + nx * half, py = h[1] + ny * half;
        const tx = -ny, ty = nx;
        const d = reach(px - tx * along, py - ty * along, px + tx * along, py + ty * along, nx, ny);
        if (!d) continue;
        const grown = key === 3 ? [h[0] + nx * d / 2, h[1] + ny * d / 2, ang, h[3] + d / 2, h[4]] : [h[0] + nx * d / 2, h[1] + ny * d / 2, ang, h[3], h[4] + d / 2];
        if (intrusion(boxRing(...grown)).d > STREET_TOL || onBridge(boxRing(...grown))) { held++; continue; }
        h[key] = r2(h[key] + d / 2);
        h[0] = r1(h[0] + nx * d / 2);
        h[1] = r1(h[1] + ny * d / 2);
        houses++;
        metres += d;
      }
    }
    log(`[mini] walls moved out to the canal they back on to: ${walls} on buildings, ${houses} on houses, ${metres.toFixed(0)} m in all; ${held} kept where a corner would cut into a street`);
  }
  // Nothing on the city walls, their gates and stairs, whatever was moved since (the walls to the canals above).
  {
    let n = 0;
    for (const b of outBuildings) if (!b.gone && b.n == null && wallGround.hits([b.p])) { b.gone = true; n++; }
    for (const h of outHouses) if (!h.gone && wallGround.hits([boxRing(h[0], h[1], h[2], h[3], h[4])])) { h.gone = true; n++; }
    log(`[mini] city walls: ${n} buildings and houses on them taken away`);
  }
  return { };
}
