// 沿街空地的量法 (ISSUES B119, T57): on the compact map, a way's side sampled every 2 m; from 0.5 m behind the pavement
// out 12 m, no building or house (infill) — not water, not another street just there — for 15 m or more in a row is a run
// of empty frontage. scripts/empty-frontage.mjs prints the runs of swept cells; the 现实表 grading (rowGrade.mjs) takes
// a 楼 row's 有楼 / 占满 / 相接 as hard only where such a run lies in it (新口径 11-16: 有房子不能是空地).
// Check-only (buildStamp.mjs CHECK_ONLY): the generator doesn't read it.

/** Minimum run, m (compact map), and how far behind the pavement a building is looked for. */
export const EMPTY_RUN = 15, LOOK_BACK = 12, STEP = 2;

const walk = (r) => (r.s === 0 ? 3.4 : r.s === 1 ? 2.6 : r.s === 2 && r.w >= 5.5 ? 1.2 : 0);
const front = (r) => { const w = walk(r); return w ? w + 0.1 : 0.3; };
const inPoly = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const segDist = (x, y, qx, qy, rx, ry) => { const dx = rx - qx, dy = ry - qy, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - qx) * dx + (y - qy) * dy) / l2)); return Math.hypot(qx + dx * t - x, qy + dy * t - y); };

const cache = new WeakMap();
/** The map's buildings, houses, ground and other streets by grid, once per map. */
function indexOf(m) {
  if (cache.has(m)) return cache.get(m);
  const G = 10, grid = new Map(), roadGrid = new Map();
  const key = (i, j) => i * 100000 + j;
  const add = (g, x0, y0, x1, y1, item) => { for (let i = Math.floor(x0 / G); i <= Math.floor(x1 / G); i++) for (let j = Math.floor(y0 / G); j <= Math.floor(y1 / G); j++) { const k = key(i, j); if (!g.has(k)) g.set(k, []); g.get(k).push(item); } };
  for (const b of m.buildings) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < b.p.length; i += 2) { x0 = Math.min(x0, b.p[i]); x1 = Math.max(x1, b.p[i]); y0 = Math.min(y0, b.p[i + 1]); y1 = Math.max(y1, b.p[i + 1]); } add(grid, x0, y0, x1, y1, { poly: b.p }); }
  for (let i = 0; i + 6 < m.infill.length; i += 7) { const [cx, cy, a, hl, hw] = m.infill.slice(i, i + 5), r = Math.hypot(hl, hw); add(grid, cx - r, cy - r, cx + r, cy + r, { box: [cx, cy, a, hl, hw] }); }
  // (The other streets by segment, each where it reaches w/2 + 2 m: the same answer as trying every road, faster.)
  for (const q of m.roads) {
    if (q.u || q.k > 4) continue;
    const R = q.w / 2 + 2;
    for (let k = 0; k + 3 < q.p.length; k += 2) { const [qx, qy, rx, ry] = q.p.slice(k, k + 4); add(roadGrid, Math.min(qx, rx) - R, Math.min(qy, ry) - R, Math.max(qx, rx) + R, Math.max(qy, ry) + R, { q, s: [qx, qy, rx, ry] }); }
  }
  const built = (x, y) => {
    for (const it of grid.get(key(Math.floor(x / G), Math.floor(y / G))) ?? []) {
      if (it.poly && inPoly(x, y, it.poly)) return true;
      if (it.box) { const [cx, cy, a, hl, hw] = it.box, dx = x - cx, dy = y - cy, c = Math.cos(a), s = Math.sin(a); if (Math.abs(dx * c + dy * s) <= hl + 0.3 && Math.abs(-dx * s + dy * c) <= hw + 0.3) return true; }
    }
    return false;
  };
  const polys = (arr) => (arr ?? []).map((g) => g.p ?? g).filter(Array.isArray);
  const greens = (m.green ?? []).map((g) => ({ p: g.p, named: g.n != null }));
  const plazas = polys(m.plazas), waters = polys(m.water?.polys ?? m.water);
  const whatAt = (x, y) => {
    if (waters.some((p) => inPoly(x, y, p))) return 'water';
    const g = greens.find((q) => inPoly(x, y, q.p));
    if (g) return g.named ? 'park' : 'grass';
    return plazas.some((p) => inPoly(x, y, p)) ? 'plaza' : 'ground';
  };
  const nearStreet = (r, x, y) => (roadGrid.get(key(Math.floor(x / G), Math.floor(y / G))) ?? []).some(({ q, s }) => q !== r && segDist(x, y, ...s) < q.w / 2 + 2);
  const out = { built, whatAt, nearStreet };
  cache.set(m, out);
  return out;
}

/**
 * The runs of empty frontage along the ways `roads` (default every way with k <= 3 not a bridge or underpass):
 * [{ r, side (+1 left of the way's direction), from, to, len, whats: { ground|grass|park|plaza: samples }, samples:
 * [[x, y, nx, ny]...] (the way's point and the side's normal) }]. Only runs of EMPTY_RUN m or more.
 */
export function emptyRuns(m, roads = null) {
  const { built, whatAt, nearStreet } = indexOf(m), out = [];
  for (const r of roads ?? m.roads) {
    if (r.u || r.b || r.k > 3) continue;
    for (const side of [1, -1]) {
      let cur = null;
      const flush = () => { if (cur && cur.len >= EMPTY_RUN) out.push(cur); cur = null; };
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
        if (L < 0.5) continue;
        const ux = (bx - ax) / L, uy = (by - ay) / L, nx = -uy * side, ny = ux * side;
        for (let s = 0; s < L; s += STEP) {
          const x = ax + ux * s, y = ay + uy * s, o0 = r.w / 2 + front(r) + 0.5;
          let hit = false;
          for (let o = o0; o <= o0 + LOOK_BACK && !hit; o += 1) if (built(x + nx * o, y + ny * o)) hit = true;
          const what = hit ? null : whatAt(x + nx * (o0 + 5), y + ny * (o0 + 5));
          // (Another street just there, a junction or a lane alongside, isn't frontage; nor is the water.)
          if (hit || what === 'water' || nearStreet(r, x + nx * (o0 + 3), y + ny * (o0 + 3))) { flush(); continue; }
          cur ??= { r, side, from: [x, y], to: [x, y], len: 0, whats: {}, samples: [] };
          cur.to = [x, y]; cur.len += STEP; cur.whats[what] = (cur.whats[what] ?? 0) + 1; cur.samples.push([x, y, nx, ny]);
        }
      }
      flush();
    }
  }
  return out;
}
