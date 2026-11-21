// The moat ring, the warp from the real map to the compact one, the new bounds and the Raster class.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, core, nameOf, PATCHES, SCALE, FABRIC, log, RAW
// Changes (what it changes itself; not what it hands to a function, nor a list's members): —
// Gives: moatRing, ringSegs, warpKey, W, warp, rotation, patchAt, raw, lat0, lon0, M_LAT, M_LON, fromLonLat,
//   warpFlat, thin, allInPatch, ringCentre, bounds, inPatchMap, gridBounds, Raster
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildWarp } from '../lib/warp.mjs';
import { BoxGrid, closestOnSegment, pointInRing, r1, unflat } from '../lib/geometry.mjs';

export function warpTown(soFar) {
  const { lap, core, nameOf, PATCHES, SCALE, FABRIC, log, RAW } = soFar;
  lap('moat ring');
  // ---------- moat ring: the edge of the playable town ----------

  function joinLines(lines) {
    const left = lines.map((l) => unflat(l.p));
    let ring = left.shift();
    const same = (a, b) => a[0] === b[0] && a[1] === b[1];
    for (let guard = 0; left.length && guard < 100; guard++) {
      const end = ring[ring.length - 1];
      const i = left.findIndex((l) => same(l[0], end) || same(l[l.length - 1], end));
      if (i < 0) break;
      let l = left.splice(i, 1)[0];
      if (!same(l[0], end)) l = l.slice().reverse();
      ring = ring.concat(l.slice(1));
    }
    if (same(ring[0], ring[ring.length - 1])) ring.pop();
    return ring;
  }
  const moatRing = joinLines(core.water.lines.filter((l) => nameOf(l.n) === '外城河'));
  const ringSegs = new BoxGrid(80);
  moatRing.forEach((a, i) => {
    const b = moatRing[(i + 1) % moatRing.length];
    ringSegs.add(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), [a[0], a[1], b[0], b[1]]);
  });
  const nearTown = (x, y, reach) => {
    if (pointInRing([x, y], moatRing)) return true;
    for (const s of ringSegs.near(x, y, reach)) if (closestOnSegment(x, y, s[0], s[1], s[2], s[3])[2] < reach) return true;
    return false;
  };

  lap('warp');
  // ---------- warp ----------

  const distOutside = (x, y) => {
    if (pointInRing([x, y], moatRing)) return 0;
    let d = Infinity;
    for (const s of ringSegs.near(x, y, 600)) d = Math.min(d, closestOnSegment(x, y, s[0], s[1], s[2], s[3])[2]);
    return d;
  };
  const LEVELS = [60, 30, 20];
  // The lanes data/extra-ways.json adds (ex) and the vertices they put into other roads to meet them (exv) stay out of
  // the warp: the solve is town-wide, every road's bearing in it, and one lane put in by 观前街 had moved B3's rows (T44).
  const warpWorld = { ...core, roads: core.roads.filter((r) => !r.ex).map((r) => {
    if (!r.exv) return r;
    const drop = new Set(); for (let i = 0; i + 1 < r.exv.length; i += 2) drop.add(`${r.exv[i]},${r.exv[i + 1]}`);
    const p = []; for (let i = 0; i + 1 < r.p.length; i += 2) if (!drop.has(`${r.p[i]},${r.p[i + 1]}`)) p.push(r.p[i], r.p[i + 1]);
    return { ...r, p };
  }) };
  // The solve takes a few minutes; it is cached under a key of everything it depends on.
  const warpKey = createHash('sha1')
    .update(readFileSync(new URL('../lib/warp.mjs', import.meta.url)))
    .update(JSON.stringify({ PATCHES, SCALE, FABRIC, LEVELS, data: core.meta.retrievedAt, roads: warpWorld.roads.length }))
    .digest('hex');
  const W = buildWarp(warpWorld, {
    scale: SCALE,
    patches: PATCHES,
    levels: LEVELS,
    cache: { file: 'data/cache/warp-mini.json', key: warpKey },
    // Small landmarks keep their real size; the big clusters shrink to about two thirds.
    patchScale: (P) => Math.min(1, Math.max(0.65, Math.sqrt(170 / (2 * Math.max(P.half[0], P.half[1]))))),
    // Ordinary blocks shrink most inside the town; outside it everything is just scenery at SCALE.
    fabricAt: (x, y) => {
      const t = Math.min(1, Math.max(0, (distOutside(x, y) - 100) / 400));
      return FABRIC + (SCALE - FABRIC) * t;
    },
    // Main roads and pedestrian streets keep their width in and around the town.
    corridorRoad: (r) => {
      if (r.k > 1 && r.k !== 3) return false;
      for (let i = 0; i < r.p.length; i += 2) if (nearTown(r.p[i], r.p[i + 1], 150)) return true;
      return false;
    },
    // Every street keeps its bearing; footpaths don't matter.
    directionRoad: (r) => r.k <= 3,
    log,
  });
  log(`[mini] warp ${JSON.stringify(W.stats)}`);
  for (const r of core.roads) { delete r.ex; delete r.exv; }
  const { warp, rotation, patchAt } = W;
  // Places given by longitude and latitude go through the full-size map's projection (build-world.mjs), then the warp.
  const raw = JSON.parse(readFileSync(RAW, 'utf8'));
  const { lat: lat0, lon: lon0 } = core.meta.origin;
  const phi0 = (lat0 * Math.PI) / 180;
  const M_LAT = 111132.92 - 559.82 * Math.cos(2 * phi0) + 1.175 * Math.cos(4 * phi0);
  const M_LON = 111412.84 * Math.cos(phi0) - 93.5 * Math.cos(3 * phi0);
  const fromLonLat = (lon, lat) => warp((lon - lon0) * M_LON, (lat - lat0) * M_LAT);

  /**
   * Warps a polyline or ring: points every `step` metres are mapped, then the
   * added points are thinned again, always keeping the original vertices (roads
   * meet at shared vertices, which must land on the same spot).
   */
  function warpFlat(p, closed, step, tol = 0.3, map = warp) {
    const n = p.length / 2;
    const pts = [], orig = [];
    const m = closed ? n : n - 1;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % n;
      const ax = p[2 * i], ay = p[2 * i + 1], bx = p[2 * j], by = p[2 * j + 1];
      const seg = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
      for (let s = 0; s < seg; s++) { pts.push(map(ax + ((bx - ax) * s) / seg, ay + ((by - ay) * s) / seg)); orig.push(s === 0); }
    }
    if (!closed) { pts.push(map(p[p.length - 2], p[p.length - 1])); orig.push(true); }
    const keep = orig.slice();
    let a = 0;
    for (let b = 1; b < pts.length; b++) {
      if (!orig[b] && b !== pts.length - 1) continue;
      thin(pts, keep, a, b, tol);
      a = b;
    }
    if (closed && a < pts.length - 1) thin(pts, keep, a, pts.length - 1, tol);
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      if (!keep[i]) continue;
      const x = r1(pts[i][0]), y = r1(pts[i][1]);
      if (out.length && out[out.length - 2] === x && out[out.length - 1] === y) continue;
      out.push(x, y);
    }
    if (closed && out.length >= 4 && out[0] === out[out.length - 2] && out[1] === out[out.length - 1]) out.length -= 2;
    return out;
  }
  function thin(pts, keep, a, b, tol) {
    if (b - a < 2) return;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const L = Math.hypot(bx - ax, by - ay) || 1e-9;
    let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol) { keep[mi] = true; thin(pts, keep, a, mi, tol); thin(pts, keep, mi, b, tol); }
  }
  const allInPatch = (p) => { for (let i = 0; i < p.length; i += 2) if (!patchAt(p[i], p[i + 1])) return false; return true; };
  const ringCentre = (p) => {
    let x = 0, y = 0;
    for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; }
    return [(x * 2) / p.length, (y * 2) / p.length];
  };

  lap('new bounds and a 1 m occupancy raster');
  // ---------- new bounds and a 1 m occupancy raster ----------

  const bounds = { minX: SCALE * core.bounds.minX, minY: SCALE * core.bounds.minY, maxX: SCALE * core.bounds.maxX, maxY: SCALE * core.bounds.maxY };
  for (const P of W.patches) {
    const hx = P.half[0] * P.k, hy = P.half[1] * P.k;
    bounds.minX = Math.min(bounds.minX, P.nc[0] - hx - 40); bounds.maxX = Math.max(bounds.maxX, P.nc[0] + hx + 40);
    bounds.minY = Math.min(bounds.minY, P.nc[1] - hy - 40); bounds.maxY = Math.max(bounds.maxY, P.nc[1] + hy + 40);
  }
  // A patch shrinks uniformly about its centre: positions and footprints alike.
  const inPatchMap = (P, x, y) => [P.nc[0] + P.k * (x - P.c[0]), P.nc[1] + P.k * (y - P.c[1])];
  for (const k of Object.keys(bounds)) bounds[k] = r1(bounds[k]);
  // The rasters cover everything the warp puts down, not just `bounds` (where the player may go): the
  // warp carries the outer roads well past it (y to 1770 m), and a raster reads empty outside itself,
  // so houses there were put down on the roads and in the water (ISSUES B28).
  const gridBounds = { ...bounds };
  for (const r of core.roads)
    for (let i = 0; i < r.p.length; i += 2) {
      const [x, y] = warp(r.p[i], r.p[i + 1]);
      gridBounds.minX = Math.min(gridBounds.minX, x - 60); gridBounds.maxX = Math.max(gridBounds.maxX, x + 60);
      gridBounds.minY = Math.min(gridBounds.minY, y - 60); gridBounds.maxY = Math.max(gridBounds.maxY, y + 60);
    }
  // Grown by whole metres, so the cells line up with what they were over `bounds` and nothing inside moves.
  gridBounds.minX = bounds.minX - Math.ceil(bounds.minX - gridBounds.minX);
  gridBounds.minY = bounds.minY - Math.ceil(bounds.minY - gridBounds.minY);

  class Raster {
    constructor(b, res) {
      this.x0 = b.minX; this.y0 = b.minY; this.res = res;
      this.nx = Math.ceil((b.maxX - b.minX) / res); this.ny = Math.ceil((b.maxY - b.minY) / res);
      this.a = new Uint8Array(this.nx * this.ny);
    }
    get(x, y) {
      const i = Math.floor((x - this.x0) / this.res), j = Math.floor((y - this.y0) / this.res);
      return i >= 0 && j >= 0 && i < this.nx && j < this.ny ? this.a[j * this.nx + i] : 0;
    }
    /** Visits the cells whose centres lie inside the rings (even-odd). Stops when fn returns true. */
    scanRings(rings, fn) {
      let minY = Infinity, maxY = -Infinity;
      for (const r of rings) for (let i = 1; i < r.length; i += 2) { minY = Math.min(minY, r[i]); maxY = Math.max(maxY, r[i]); }
      const j0 = Math.max(0, Math.floor((minY - this.y0) / this.res)), j1 = Math.min(this.ny - 1, Math.floor((maxY - this.y0) / this.res));
      const xs = [];
      for (let j = j0; j <= j1; j++) {
        const y = this.y0 + (j + 0.5) * this.res;
        xs.length = 0;
        for (const r of rings) {
          const n = r.length / 2;
          for (let i = 0, k = n - 1; i < n; k = i++) {
            const yi = r[2 * i + 1], yk = r[2 * k + 1];
            if (yi > y !== yk > y) xs.push(r[2 * i] + ((y - yi) * (r[2 * k] - r[2 * i])) / (yk - yi));
          }
        }
        xs.sort((a, b) => a - b);
        for (let q = 0; q + 1 < xs.length; q += 2) {
          const i0 = Math.max(0, Math.ceil((xs[q] - this.x0) / this.res - 0.5)), i1 = Math.min(this.nx - 1, Math.floor((xs[q + 1] - this.x0) / this.res - 0.5));
          for (let i = i0; i <= i1; i++) if (fn(j * this.nx + i)) return true;
        }
      }
      return false;
    }
    /** Visits the cells within `rad` of a segment. */
    scanSeg(ax, ay, bx, by, rad, fn) {
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - rad - this.x0) / this.res)), i1 = Math.min(this.nx - 1, Math.floor((Math.max(ax, bx) + rad - this.x0) / this.res));
      const j0 = Math.max(0, Math.floor((Math.min(ay, by) - rad - this.y0) / this.res)), j1 = Math.min(this.ny - 1, Math.floor((Math.max(ay, by) + rad - this.y0) / this.res));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const x = this.x0 + (i + 0.5) * this.res, y = this.y0 + (j + 0.5) * this.res;
          if (closestOnSegment(x, y, ax, ay, bx, by)[2] <= rad && fn(j * this.nx + i)) return true;
        }
      return false;
    }
    fill(rings, v = 1, pad = 0) {
      this.scanRings(rings, (k) => { this.a[k] = v; });
      if (pad > 0) this.strokeRings(rings, pad, v);
    }
    strokeRings(rings, rad, v = 1) {
      for (const r of rings) {
        const n = r.length / 2;
        for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.scanSeg(r[2 * i], r[2 * i + 1], r[2 * j], r[2 * j + 1], rad, (k) => { this.a[k] = v; }); }
      }
    }
    strokeLine(p, rad, v = 1) {
      for (let i = 0; i + 3 < p.length; i += 2) this.scanSeg(p[i], p[i + 1], p[i + 2], p[i + 3], rad, (k) => { this.a[k] = v; });
    }
    /** True if any cell inside the rings, or within `pad` of their edges, is set. */
    hits(rings, pad = 0) {
      if (this.scanRings(rings, (k) => this.a[k] !== 0)) return true;
      if (pad <= 0) return false;
      for (const r of rings) {
        const n = r.length / 2;
        for (let i = 0; i < n; i++) { const j = (i + 1) % n; if (this.scanSeg(r[2 * i], r[2 * i + 1], r[2 * j], r[2 * j + 1], pad, (k) => this.a[k] !== 0)) return true; }
      }
      return false;
    }
  }

  return { moatRing, ringSegs, warpKey, W, warp, rotation, patchAt, raw, lat0, lon0, M_LAT, M_LON, fromLonLat,
    warpFlat, thin, allInPatch, ringCentre, bounds, inPatchMap, gridBounds, Raster };
}
