// Merges CMAB rooftops (real footprints from satellite imagery, with a
// traditional/modern style label from street-view images) with OSM.
//
// - OSM buildings stay (they are finer), but CMAB corrects their style and
//   modern heights.
// - Where OSM has nothing, modern CMAB footprints are extruded as-is.
// - Traditional CMAB footprints are merged roof clusters (a whole run of
//   courtyard houses as one blob), so we lay rows of gabled houses inside
//   them, with occasional courtyards (天井) between rows.
//
// CMAB heights are model estimates and run high in the old town (median
// ~18 m even for traditional roofs), so traditional houses keep 1-2 storeys
// and modern heights are capped by the 24 m old-town limit.
import { BoxGrid, boxed, closestOnSegment, hash01, orient, orientedBox, pointInRing, r1, signedArea } from './geometry.mjs';
import { STYLE } from './streetscape.mjs';

const LEVEL_HEIGHT = 3.2;
const HEIGHT_CAP = 24;
const MIN_MODERN = 9;
/** Skip a CMAB footprint when OSM buildings already cover this share of it. */
const OSM_COVERED = 0.4;

const clampModern = (h) => r1(Math.min(HEIGHT_CAP, Math.max(MIN_MODERN, h ?? 15)));

/** Groups a footprint's rings into [{ outer, holes }] by containment (robust to ring orientation). */
function toPolygons(rings) {
  const sorted = rings.map((r) => ({ r, a: Math.abs(signedArea(r)) })).sort((x, y) => y.a - x.a);
  const polys = [];
  for (const { r, a } of sorted) {
    if (a < 4) continue;
    const host = polys.find((p) => pointInRing(r[0], p.outer));
    if (host) host.holes.push(orient(r, false));
    else polys.push({ outer: orient(r, true), holes: [] });
  }
  return polys;
}

const insidePoly = (x, y, { outer, holes }) => pointInRing([x, y], outer) && !holes.some((h) => pointInRing([x, y], h));

/**
 * @param cmab       parsed data/cmab/<region>.json
 * @param ctx        { projectLonLat, buildings (OSM, mutated), roads }
 * @returns          { houses, modern, stats }
 */
export function integrateCmab(cmab, { projectLonLat, buildings, roads }) {
  const osmGrid = new BoxGrid(40);
  for (const b of buildings) {
    const bx = boxed(b.ring, { b });
    osmGrid.add(bx.minX, bx.minY, bx.maxX, bx.maxY, bx);
  }
  const inOsm = (x, y, margin = 0) => {
    for (const bx of osmGrid.near(x, y, margin)) {
      if (x < bx.minX - margin || x > bx.maxX + margin || y < bx.minY - margin || y > bx.maxY + margin) continue;
      if (pointInRing([x, y], bx.ring)) return true;
      if (margin > 0) {
        const r = bx.ring;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (closestOnSegment(x, y, r[j][0], r[j][1], r[i][0], r[i][1])[2] < margin) return true;
      }
    }
    return false;
  };

  const roadGrid = new BoxGrid(40);
  for (const r of roads) {
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const [ax, ay, bx, by] = r.p.slice(i, i + 4);
      const pad = r.w / 2 + 60;
      roadGrid.add(Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad, { ax, ay, bx, by, half: r.w / 2, k: r.k });
    }
  }
  const onRoad = (x, y) => {
    for (const s of roadGrid.near(x, y, 0)) if (closestOnSegment(x, y, s.ax, s.ay, s.bx, s.by)[2] < s.half + 0.4) return true;
    return false;
  };
  const nearestRoad = (x, y, maxDist) => {
    let best = null, bestD = maxDist;
    for (const s of roadGrid.near(x, y, 0)) {
      if (s.k === 4) continue; // footpaths don't set the grain of a block
      const d = closestOnSegment(x, y, s.ax, s.ay, s.bx, s.by)[2] - s.half;
      if (d < bestD) { bestD = d; best = s; }
    }
    return best ? { seg: best, dist: bestD } : null;
  };

  // Project every CMAB footprint.
  const cm = [];
  cmab.buildings.forEach((b, idx) => {
    for (const poly of toPolygons(b.r.map((ring) => ring.map(projectLonLat)))) {
      const bx = boxed(poly.outer);
      cm.push({ ...poly, ...bx, h: b.h, s: b.s, f: b.f, idx });
    }
  });
  const cmGrid = new BoxGrid(40);
  for (const c of cm) cmGrid.add(c.minX, c.minY, c.maxX, c.maxY, c);
  const cmAt = (x, y) => {
    for (const c of cmGrid.near(x, y, 0)) if (x >= c.minX && x <= c.maxX && y >= c.minY && y <= c.maxY && insidePoly(x, y, c)) return c;
    return null;
  };

  // ----- 1. correct OSM buildings with CMAB labels -----
  let restyled = 0, reheighted = 0;
  for (const b of buildings) {
    if (b.explicitHeight || ![STYLE.TRADITIONAL, STYLE.MODERN].includes(b.style)) continue;
    const [cx, cy] = b.center;
    const c = cmAt(cx, cy);
    if (!c) continue;
    if (c.s === 'T' && b.style === STYLE.MODERN) {
      b.style = STYLE.TRADITIONAL;
      b.h = r1(Math.min(b.h, 2 * LEVEL_HEIGHT + 0.4));
      restyled++;
    } else if (c.s === 'M' && b.area > 150) {
      if (b.style === STYLE.TRADITIONAL) restyled++;
      b.style = c.f === 'Business' ? STYLE.COMMERCIAL : STYLE.MODERN;
      b.h = clampModern(c.h);
      reheighted++;
    }
  }

  // ----- 2. footprints OSM doesn't have -----
  const houses = [];
  const modern = [];
  let skippedCovered = 0, tiled = 0, extruded = 0, freeArea = 0, houseArea = 0;
  for (const c of cm) {
    // Share of this footprint already covered by OSM buildings, sampled on a 2.5 m grid.
    let inside = 0, covered = 0;
    for (let x = c.minX + 1.25; x < c.maxX; x += 2.5) {
      for (let y = c.minY + 1.25; y < c.maxY; y += 2.5) {
        if (!insidePoly(x, y, c)) continue;
        inside++;
        if (inOsm(x, y)) covered++;
      }
    }
    if (inside < 3) continue;
    const traditional = c.s === 'T' || (c.s === null && inside * 6.25 < 600);
    // Traditional clusters are always tiled: the row layout already steers
    // around OSM buildings, so partly mapped blocks get their gaps filled.
    if (!traditional && covered / inside > OSM_COVERED) { skippedCovered++; continue; }
    if (traditional && covered / inside > 0.85) { skippedCovered++; continue; }

    if (!traditional) {
      modern.push({
        id: 2e9 + c.idx, ring: c.outer, holes: c.holes, h: clampModern(c.h),
        style: c.f === 'Business' ? STYLE.COMMERCIAL : STYLE.MODERN, source: 'cmab',
      });
      extruded++;
      continue;
    }

    // Rows of gabled houses inside the roof cluster, parallel to the nearest street.
    const cx0 = (c.minX + c.maxX) / 2, cy0 = (c.minY + c.maxY) / 2;
    const near = nearestRoad(cx0, cy0, 60);
    const ang = near ? Math.atan2(near.seg.by - near.seg.ay, near.seg.bx - near.seg.ax) : orientedBox(c.outer).ang;
    const cs = Math.cos(ang), sn = Math.sin(ang);
    const toWorld = (u, v) => [cx0 + u * cs - v * sn, cy0 + u * sn + v * cs];
    let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
    for (const [x, y] of c.outer) {
      const u = (x - cx0) * cs + (y - cy0) * sn, v = -(x - cx0) * sn + (y - cy0) * cs;
      umin = Math.min(umin, u); umax = Math.max(umax, u); vmin = Math.min(vmin, v); vmax = Math.max(vmax, v);
    }
    const free = (u, v) => {
      const [x, y] = toWorld(u, v);
      return insidePoly(x, y, c) && !inOsm(x, y, 0.8) && !onRoad(x, y);
    };
    let seed = c.idx * 97 + 11;
    const rnd = () => hash01(seed++);
    // Stretches along a row (at depth v0..v1) that fit inside the footprint.
    const runsAt = (v0, v1) => {
      const vm = (v0 + v1) / 2, runs = [];
      let start = null;
      for (let u = umin; u <= umax + 1; u += 1) {
        const ok = u <= umax && free(u, v0 + 0.3) && free(u, vm) && free(u, v1 - 0.3);
        if (ok && start === null) start = u;
        if (!ok && start !== null) { if (u - 1 - start >= 3.5) runs.push([start, u - 1]); start = null; }
      }
      return runs;
    };
    const total = (runs) => runs.reduce((n, [a, b]) => n + b - a, 0);
    let v0 = vmin + 0.3;
    while (v0 < vmax - 3.5) {
      // Prefer a full-depth row; drop to a shallow one where the footprint is narrow.
      const deep = Math.min(6.5 + rnd() * 3, vmax - v0);
      let depth = deep, runs = deep >= 3.5 ? runsAt(v0, v0 + deep) : [];
      if (deep > 5) {
        const shallowRuns = runsAt(v0, v0 + 4.8);
        if (total(runs) < total(shallowRuns) * 0.7) { depth = 4.8; runs = shallowRuns; }
      }
      if (!runs.length) { v0 += 1.5; continue; }
      const v1 = v0 + depth, vm = (v0 + v1) / 2;
      for (const [ru0, ru1] of runs) {
        // Split long runs into attached houses of 8-16 m.
        let u = ru0;
        while (u < ru1 - 3) {
          let len = 8 + rnd() * 8;
          if (ru1 - (u + len) < 4) len = ru1 - u;
          const u1 = Math.min(u + len, ru1);
          const [hx, hy] = toWorld((u + u1) / 2, vm);
          let hAng = ang, hl = (u1 - u) / 2, hw = depth / 2;
          if (hw > hl) { [hl, hw] = [hw, hl]; hAng += Math.PI / 2; }
          hAng = Math.round(hAng * 1000) / 1000;
          hl = r1(hl); hw = r1(hw);
          const ca = Math.cos(hAng), sa = Math.sin(hAng);
          const at = (a, b) => [hx + a * ca - b * sa, hy + a * sa + b * ca];
          const street = near && near.dist < 12;
          const storeys = street ? (rnd() < 0.75 ? 2 : 1) : rnd() < 0.5 ? 1 : 2;
          houses.push({
            id: 3e9 + houses.length, ring: [at(-hl, -hw), at(hl, -hw), at(hl, hw), at(-hl, hw)], holes: [],
            h: r1(storeys * LEVEL_HEIGHT + 0.4), style: STYLE.TRADITIONAL, source: 'cmab',
            obb: [r1(hx), r1(hy), hAng, hl, hw],
          });
          houseArea += hl * hw * 4;
          u = u1 + (rnd() < 0.15 ? 1.2 : 0); // mostly attached, sometimes a narrow gap (弄)
        }
      }
      // Next row: mostly back-to-back. CMAB roofs already exclude courtyards,
      // so only an occasional narrow gap is added.
      v0 = v1 + (rnd() < 0.8 ? 0 : 1.2 + rnd());
    }
    freeArea += (inside - covered) * 6.25;
    tiled++;
  }

  return {
    houses, modern,
    stats: {
      cmabPolygons: cm.length, restyled, reheighted, skippedCovered, tiled, extruded, houses: houses.length,
      // Share of traditional roof area (not already mapped in OSM) that the house rows fill.
      traditionalFill: Math.round((houseArea / Math.max(freeArea, 1)) * 100) / 100,
    },
  };
}
