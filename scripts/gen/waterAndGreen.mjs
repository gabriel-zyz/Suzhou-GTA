// 干将路's canal between its carriageways, then water, green and plazas.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, core, nameOf, warpFlat, warp, ringCentre, log, Raster, bounds
// Changes (what it changes itself; not what it hands to a function, nor a list's members): —
// Gives: GANJIANG, waterPolys, waterLines, green, addGreen, setGreen, plazas, addPlaza, splicePlazas, wet, wetGround
import { readFileSync } from 'node:fs';
import { closestOnSegment, pointInRing, signedArea, unflat } from '../lib/geometry.mjs';

export function waterAndGreen(soFar) {
  const { lap, core, nameOf, warpFlat, warp, ringCentre, log, Raster, bounds } = soFar;
  lap('干将路');
  // ---------- 干将路: two carriageways with the river between ----------
  // 干将路 is a divided road with 干将河 down its middle (两路夹一河); the
  // banks between the river and the carriageways are lawns and trees, and
  // houses line only the outer sides. River banks don't keep their bearing in
  // the warp, so in places the river drifts out from between the carriageways.
  // Water and green near the road are placed again relative to the median
  // line of the warped carriageways, at their real distance from the full-size
  // median; the land between the carriageways is kept free of buildings.

  const GANJIANG = new Set(['干将东路', '干将西路']);
  /** Median of a divided road running roughly east-west: samples {x, y, nx, ny, sep} sorted by x. */
  function medianOf(lines) {
    const segs = [];
    for (const { p, o } of lines) {
      for (let j = 0; j + 3 < p.length; j += 2) {
        const [ax, ay, bx, by] = p.slice(j, j + 4);
        const L = Math.hypot(bx - ax, by - ay);
        if (L > 0.5) segs.push({ ax, ay, bx, by, L, east: (bx - ax) * o > 0 });
      }
    }
    const out = [];
    for (const a of segs) {
      for (let t = 2; t < a.L; t += 4) {
        const x = a.ax + ((a.bx - a.ax) * t) / a.L, y = a.ay + ((a.by - a.ay) * t) / a.L;
        let best = null, bd = 70;
        for (const b of segs) {
          if (b.east === a.east) continue;
          const [qx, qy, d] = closestOnSegment(x, y, b.ax, b.ay, b.bx, b.by);
          if (d < bd) { bd = d; best = [qx, qy]; }
        }
        if (best) out.push({ x: (x + best[0]) / 2, y: (y + best[1]) / 2, sep: bd });
      }
    }
    out.sort((p, q) => p.x - q.x);
    // Thin to one sample per 3 m of x, averaging, then derive normals (left of eastward).
    const thinned = [];
    for (const q of out) {
      const last = thinned[thinned.length - 1];
      if (last && q.x - last.x0 < 3) { last.n++; last.x += (q.x - last.x) / last.n; last.y += (q.y - last.y) / last.n; last.sep += (q.sep - last.sep) / last.n; }
      else thinned.push({ x0: q.x, x: q.x, y: q.y, sep: q.sep, n: 1 });
    }
    for (let i = 0; i < thinned.length; i++) {
      const a = thinned[Math.max(0, i - 2)], b = thinned[Math.min(thinned.length - 1, i + 2)];
      const tx = b.x - a.x || 1, ty = b.y - a.y, L = Math.hypot(tx, ty);
      thinned[i].nx = -ty / L;
      thinned[i].ny = tx / L;
    }
    return thinned;
  }
  /** Median sample interpolated at x, or null outside the samples or across a gap. */
  function medianAt(M, x) {
    if (!M.length || x < M[0].x || x > M[M.length - 1].x) return null;
    let lo = 0, hi = M.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (M[mid].x <= x) lo = mid; else hi = mid; }
    const a = M[lo], b = M[hi];
    if (b.x - a.x > 30) return null;
    const f = b.x > a.x ? (x - a.x) / (b.x - a.x) : 0;
    const lerp = (k) => a[k] + (b[k] - a[k]) * f;
    return { x, y: lerp('y'), nx: lerp('nx'), ny: lerp('ny'), sep: lerp('sep') };
  }
  const gjCore = core.roads.filter((r) => GANJIANG.has(nameOf(r.n)) && r.o && r.k === 0);
  const fullMedian = medianOf(gjCore);
  const miniMedian = medianOf(gjCore.map((r) => ({ p: warpFlat(r.p, false, 8), o: r.o })));
  // Where the full-size river runs between the carriageways.
  const coreWater = core.water.polys.map((w) => {
    const ring = unflat(w.p);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of ring) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
    return { ring, minX, minY, maxX, maxY };
  });
  const coreWet = (x, y) => coreWater.some((w) => x >= w.minX && x <= w.maxX && y >= w.minY && y <= w.maxY && pointInRing([x, y], w.ring));
  const riverRuns = [];
  for (const m of fullMedian) {
    const between = [-3, 0, 3].some((o) => coreWet(m.x + m.nx * o, m.y + m.ny * o));
    const last = riverRuns[riverRuns.length - 1];
    if (between && last && m.x - last[1] < 25) last[1] = m.x;
    else if (between) riverRuns.push([m.x, m.x]);
  }
  const runEdge = (x) => {
    for (const [a, b] of riverRuns) if (x >= a && x <= b) return Math.min(x - a, b - x);
    return -1;
  };
  /** Lateral reach (full-size metres) of the realigned band on either side of the median. */
  const GJ_BAND = 30;
  const smooth01 = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
  const gjStats = { moved: 0, maxShift: 0 };
  /** warp(), except near 干将路, where water and green keep their place across the road. */
  const corridorWarp = (x, y) => {
    const w0 = warp(x, y);
    const mf = medianAt(fullMedian, x);
    if (!mf) return w0;
    const lat = (x - mf.x) * mf.nx + (y - mf.y) * mf.ny;
    if (Math.abs(lat) > GJ_BAND) return w0;
    const foot = medianAt(fullMedian, x - lat * mf.nx) ?? mf;
    const edge = runEdge(foot.x);
    if (edge < 0) return w0;
    const [wx] = warp(foot.x, foot.y);
    const mm = medianAt(miniMedian, wx);
    if (!mm) return w0;
    const k = smooth01((GJ_BAND - Math.abs(lat)) / 8) * smooth01(edge / 40);
    const tx = mm.x + mm.nx * lat, ty = mm.y + mm.ny * lat;
    const out = [w0[0] + (tx - w0[0]) * k, w0[1] + (ty - w0[1]) * k];
    const shift = Math.hypot(out[0] - w0[0], out[1] - w0[1]);
    if (shift > 0.5) { gjStats.moved++; gjStats.maxShift = Math.max(gjStats.maxShift, shift); }
    return out;
  };

  lap('water, green, plazas');
  // ---------- water, green, plazas ----------

  const warpPoly = (poly, step) => {
    const o = { p: warpFlat(poly.p, true, step, 0.3, corridorWarp) };
    const hl = (poly.hl ?? []).map((h) => warpFlat(h, true, step, 0.3, corridorWarp)).filter((h) => h.length >= 6);
    if (hl.length) o.hl = hl;
    return o;
  };
  const waterPolys = core.water.polys.map((w) => warpPoly(w, 4)).filter((w) => w.p.length >= 6);
  const waterLines = core.water.lines.map((l) => ({ ...l, p: warpFlat(l.p, false, 6) })).filter((l) => l.p.length >= 4);
  /**
   * Green the map draws over a block of houses (ISSUES B119): an unnamed lawn with a third of its area under the full
   * map's buildings (因果巷's north side between 人民路 and the car park, 全景 2019-04: an office block, walk-ups and a
   * courtyard; the lane lining refuses a lawn, so the block stood empty), and gardens that are really houses: 詹氏花园 on
   * 祥符寺巷 (卫星图: a block of old houses round small yards to the street, 全景 2017-05: old two-storey shops).
   */
  const NOT_GREEN = new Set(['詹氏花园']);
  const builtOver = (g) => {
    if (g.k !== 0 || g.n != null) return false;
    const R = unflat(g.p), A = Math.abs(signedArea(R));
    if (A < 300) return false;
    const [x0, y0, x1, y1] = [Math.min(...g.p.filter((_, i) => i % 2 === 0)), Math.min(...g.p.filter((_, i) => i % 2)), Math.max(...g.p.filter((_, i) => i % 2 === 0)), Math.max(...g.p.filter((_, i) => i % 2))];
    let under = 0;
    for (const b of core.buildings) { const [cx, cy] = ringCentre(b.p); if (cx > x0 && cx < x1 && cy > y0 && cy < y1 && pointInRing([cx, cy], R)) under += Math.abs(signedArea(unflat(b.p))); }
    for (let i = 0; i + 6 < core.infill.length; i += 7) { const [cx, cy, , hl, hw] = core.infill.slice(i, i + 5); if (cx > x0 && cx < x1 && cy > y0 && cy < y1 && pointInRing([cx, cy], R)) under += 4 * hl * hw; }
    return under / A > 0.3;
  };
  const notGreen = core.green.filter((g) => NOT_GREEN.has(core.names[g.n]) || builtOver(g));
  log(`[mini] green left out (built over, B119): ${notGreen.map((g) => core.names[g.n] ?? `(${ringCentre(g.p).map(Math.round)})`).join(' ')}`);
  const green = core.green.filter((g) => !notGreen.includes(g)).map((g) => ({ ...warpPoly(g, 6), k: g.k, ...(g.n !== undefined ? { n: g.n } : {}) })).filter((g) => g.p.length >= 6);
  /** The parts after add to green only through these. */
  const addGreen = (...a) => green.push(...a), setGreen = (i, v) => { green[i] = v; };
  const plazas = core.plazas.map((p) => warpPoly(p, 6)).filter((p) => p.p.length >= 6);
  /** The parts after add to and drop from plazas only through these. */
  const addPlaza = (...a) => plazas.push(...a), splicePlazas = (...a) => plazas.splice(...a);
  // The green belt along both banks of the moat (环古城风貌带, ISSUES B61), as scripts/moat-band.mjs measured it on
  // the satellite: every 10 m round the moat, from the water's edge out to where the trees and lawns stop at a
  // street, a building or other water. Runs of 3 m and more become lawns (trees planted like any park's), so no
  // house is put down on them; stretches an OSM park already covers are left to it.
  const moatBelts = [];
  {
    const MB = JSON.parse(readFileSync('data/moat-band.json', 'utf8'));
    const parks = core.green.filter((g) => g.k === 0).map((g) => unflat(g.p));
    const inPark = (x, y) => parks.some((r) => pointInRing([x, y], r));
    const n = MB.stations.length;
    for (const bank of ['inner', 'outer']) {
      const at = (i, f) => {
        const [x, y, tx, ty, inSide] = MB.stations[i], side = bank === 'inner' ? inSide : -inSide;
        const [d, w] = MB[bank][i], o = d + w * f;
        return [x - ty * side * o, y + tx * side * o];
      };
      const open = (i) => MB[bank][i][1] >= 3 && !inPark(...at(i, 0.5));
      // Start the walk round where a run ends, so no run is cut in two at the ring's seam.
      let start = 0;
      while (start < n && open(start)) start++;
      let run = [];
      const flush = () => {
        if (run.length >= 3) {
          const ring = [...run.map((i) => at(i, 0)), ...run.slice().reverse().map((i) => at(i, 1))];
          moatBelts.push({ p: warpFlat(ring.flat(), true, 6, 0.3, corridorWarp), bank });
        }
        run = [];
      };
      for (let k = 1; k <= n; k++) {
        const i = (start + k) % n;
        if (open(i)) run.push(i);
        else flush();
      }
      flush();
    }
    for (const b of moatBelts) if (b.p.length >= 6) green.push({ p: signedArea(unflat(b.p)) > 0 ? b.p : unflat(b.p).reverse().flat(), k: 0 });
    log(`[mini] moat belts: ${moatBelts.filter((b) => b.bank === 'inner').length} inner, ${moatBelts.filter((b) => b.bank === 'outer').length} outer`);
  }
  const wet = new Raster(bounds, 1);
  for (const w of waterPolys) wet.fill([w.p, ...(w.hl ?? [])]);
  /** The water as it stands here, under a name no block below shadows (halfBlock: a 现实表 house stops at the water). */
  const wetGround = wet;
  log(`[mini] water ${waterPolys.length} polys, ${waterLines.length} lines; green ${green.length}; plazas ${plazas.length}`);
  log(`[mini] 干将河 realigned between the carriageways: runs ${JSON.stringify(riverRuns.map((r) => r.map(Math.round)))}, ${gjStats.moved} points moved (max ${gjStats.maxShift.toFixed(1)} m)`);

  return { GANJIANG, waterPolys, waterLines, green, addGreen, setGreen, plazas, addPlaza, splicePlazas, wet, wetGround };
}
