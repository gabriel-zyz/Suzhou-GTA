// What must hold of the street edges' cover (沿街不留裸地, scripts/lib/vergeFill.mjs, WorldData.verges), checked on the
// map's own data in a 0.5 m raster (not on vergeFill's own mask, so it doesn't just agree with itself). scripts/invariants.mjs
// calls it inside its existing rules:
//   - 路面在水里: no verge on a river, canal, moat or pond;
//   - 车行道上有东西: no verge on a carriageway (0.6 m in from its edge: the cover runs one cell under the street on purpose);
//   - 巷边铺面压别的面: no verge on a bridge, a pavement or a lane's own surface (0.6 m in);
//   - 行道树挡人行道: no tree in the middle of a paved verge (1.2 m or more from its edge), where people walk across it;
//   - 人行道后沿、巷面外沿露底板 (bareFloor, print only, --bare-floor): ground drawn by nothing just outside a pavement's back
//     or a lane's edge — before the whole map is made with vergeFill it finds two thousand and more; the main thread turns
//     it into a rule then (docs: ISSUES 沿街不留裸地).
// A map without verges: vergeIssues finds nothing.
import { landmarkAt as landmarksOf } from './landmarks.mjs';
import { pointInRing } from './geometry.mjs';

const C = 0.5, APRON = 1.1;
const walkOf = (r) => (r.nw ? 0 : r.s === 0 ? 3.4 : r.s === 1 ? 2.6 : r.s === 2 && r.w >= 5.5 ? 1.2 : 0);
const apronOf = (r) => (r.s === 3 || r.s === 4 || r.s === 5 || r.hb || (r.s === 2 && (r.w < 5.5 || r.nw)) ? APRON : 0);
const unpack = (q) => { const o = []; let x = 0, y = 0; for (let i = 0; i < q.length; i += 2) { x += q[i]; y += q[i + 1]; o.push(x / 10, y / 10); } return o; };

/** A raster over the map's bounds: fill rings and thick lines with bits. */
function raster(world) {
  const { minX, minY, maxX, maxY } = world.bounds;
  const X0 = Math.floor(minX) - 2, Y0 = Math.floor(minY) - 2, W = Math.ceil((maxX - minX + 4) / C), H = Math.ceil((maxY - minY + 4) / C);
  const m = new Uint16Array(W * H);
  const cellOf = (x, y) => { const i = Math.floor((x - X0) / C), j = Math.floor((y - Y0) / C); return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i; };
  const cx = (c) => X0 + ((c % W) + 0.5) * C, cy = (c) => Y0 + (Math.floor(c / W) + 0.5) * C;
  const ring = (p, bit, holes) => {
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 1; i < p.length; i += 2) { y0 = Math.min(y0, p[i]); y1 = Math.max(y1, p[i]); }
    for (let j = Math.max(0, Math.floor((y0 - Y0) / C)); j <= Math.min(H - 1, Math.ceil((y1 - Y0) / C)); j++) {
      const y = Y0 + (j + 0.5) * C, xs = [];
      for (const q of [p, ...(holes ?? [])]) for (let i = 0, k = q.length - 2; i < q.length; k = i, i += 2) { const yi = q[i + 1], yk = q[k + 1]; if ((yi > y) !== (yk > y)) xs.push(q[i] + ((y - yi) * (q[k] - q[i])) / (yk - yi)); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil((xs[k] - X0) / C - 0.5)); i <= Math.min(W - 1, Math.floor((xs[k + 1] - X0) / C - 0.5)); i++) m[j * W + i] |= bit;
    }
  };
  const seg = (ax, ay, bx, by, R, bit, R0 = -1) => {
    if (R <= 0) return;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - R - X0) / C)), i1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx) + R - X0) / C));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - R - Y0) / C)), j1 = Math.min(H - 1, Math.ceil((Math.max(ay, by) + R - Y0) / C));
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = X0 + (i + 0.5) * C, y = Y0 + (j + 0.5) * C, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
      const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
      if (d <= R && d > R0) m[j * W + i] |= bit;
    }
  };
  const line = (p, R, bit, R0) => { for (let k = 0; k + 3 < p.length; k += 2) seg(p[k], p[k + 1], p[k + 2], p[k + 3], R, bit, R0); };
  return { m, W, H, N: W * H, cellOf, cx, cy, ring, line, seg };
}

/** The places the verges break a rule, as { cat, x, y, what } (one per 10 m cell and kind). */
export function vergeIssues(world, { paveAt = null } = {}) {
  if (!world.verges?.length) return [];
  const R = raster(world), { m, W, N, cx, cy } = R;
  // (Those at the ground, k 2 and 3, are drawn under a lane's or a street's surface where they meet it, and run a cell
  // and the outline's simplification (0.8 m) in under it: for them a carriageway or a lane's surface counts from 1.2 m
  // in. The raised ones, and anything on water or a bridge, from 0.6 m as before.)
  const DEEP = 2048;
  const V0 = 1, V1 = 2, V2 = 4, V3 = 8, WATER = 16, CARRIAGE = 32, BRIDGE = 64, WALK = 128, LANE = 256, IN = 512;
  const VK = [V0, V1, V2, V3, V0];
  for (const v of world.verges) R.ring(unpack(v.q), VK[v.k], (v.h ?? []).map(unpack));
  for (const w of world.water?.polys ?? []) R.ring(w.p, WATER);
  for (const w of world.water?.lines ?? []) if (w.p) R.line(w.p, (w.w ?? 2) / 2 - 0.3, WATER);
  for (const r of world.roads) {
    if (r.k === 4) continue;
    if (r.b) { R.line(r.p, r.w / 2 + walkOf(r), BRIDGE); continue; }
    const walk = walkOf(r);
    if (walk) { R.line(r.p, r.w / 2 - 0.6, CARRIAGE); R.line(r.p, r.w / 2 - 1.2, DEEP); if (!paveAt) R.line(r.p, r.w / 2 + walk - 0.6, WALK, r.w / 2 + 0.6); }
    else { R.line(r.p, r.w / 2 + apronOf(r) - 0.6, r.k <= 2 && r.s !== 3 && r.s !== 4 ? CARRIAGE : LANE); R.line(r.p, r.w / 2 + apronOf(r) - 1.2, DEEP); }
  }
  for (const b of world.moatBridges ?? []) R.line(b.p, b.w / 2 + (b.walk ?? 0), BRIDGE);
  const bw = world.bridgeWalks ?? [];
  for (let i = 0; i + 4 < bw.length; i += 5) R.seg(bw[i], bw[i + 1], bw[i + 2], bw[i + 3], bw[i + 4] / 2, BRIDGE);
  // A paved verge's way through: 1.2 m or more from its edge, but not 2.5 m from it all round (a strip under 5 m wide,
  // where a trunk in the middle stands in people's way; a tree in a wide paved square, in its pit, is fine).
  const paved = (c) => m[c] & (V0 | V3);
  const clear = (c, r) => { for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) if (di * di + dj * dj <= r * r && !paved(c + di + dj * W)) return false; return true; };
  for (let c = W * 6; c < N - W * 6; c++) if (paved(c) && clear(c, 2) && !clear(c, 5)) m[c] |= IN;
  const out = new Map();
  const put = (cat, c, what) => { const key = `${cat}|${what}|${Math.round(cx(c) / 10)},${Math.round(cy(c) / 10)}`; const o = out.get(key); if (o) o.n++; else out.set(key, { cat, x: cx(c), y: cy(c), what, n: 1 }); };
  for (let c = 0; c < N; c++) {
    const v = m[c];
    if (!(v & (V0 | V1 | V2 | V3))) continue;
    const raised = v & (V0 | V1), road = raised || v & DEEP;
    // (On the game's own pavements, given: 0.6 m in from every side of the drawn piece.)
    const onWalk = paveAt ? (() => { const x = cx(c), y = cy(c); return paveAt(x, y) && paveAt(x + 0.6, y) && paveAt(x - 0.6, y) && paveAt(x, y + 0.6) && paveAt(x, y - 0.6); })() : v & WALK;
    if (v & WATER) put('路面在水里', c, '沿街铺地或草地压水面');
    if (v & CARRIAGE && road) put('车行道上有东西', c, '沿街铺地或草地压车行道');
    if (v & BRIDGE) put('巷边铺面压别的面', c, '沿街铺地或草地压桥面');
    if (onWalk && !(v & BRIDGE) && (raised || paveAt)) put('巷边铺面压别的面', c, '沿街铺地或草地压人行道');
    if (v & LANE && road) put('巷边铺面压别的面', c, '沿街铺地或草地压巷面');
  }
  // (A few cells at a corner don't make a place: from 2 m² on. Each tree is one.)
  const found = [...out.values()].filter((o) => o.n >= 8).map(({ cat, x, y, what, n }) => ({ cat, x, y, what: `${what}（${(n * C * C).toFixed(0)} m²）` }));
  const T = world.trees ?? [];
  for (let i = 0; i + 3 < T.length; i += 4) { const c = R.cellOf(T[i], T[i + 1]); if (c >= 0 && m[c] & IN) found.push({ cat: '行道树挡人行道', x: T[i], y: T[i + 1], what: '树立在沿街铺地的通道正中' }); }
  return found;
}

/**
 * The bare floor just outside the streets: points 0.3–0.8 m past a pavement's back or a lane's edge (its apron, the
 * lane aprons to the walls) that nothing covers (a house, a wall, water, a lawn, a square, a verge, another street,
 * a bridge, a pitch), in the town and off the landmarks; one per 10 m cell, with its length along the street (m).
 * With `paveAt` (the game's own pavements, Pavements.contains: invariants.mjs), a street's pavement band counts only
 * where a pavement is drawn, and the band looked at runs from its kerb out: the lane mouths and street corners where the
 * runs stop short, bare, count too (第二轮, 用户 12-19 清荫路巷口).
 */
export function bareFloor(world, { landmarkAt = landmarksOf(world), paveAt = null } = {}) {
  const R = raster(world), { m, N, cx, cy } = R;
  const COVER = 1, EDGE = 2;
  // (A house's front within 0.9 m of the band: its steps and shopfront stand there, not floor; the seam doesn't count.)
  for (const b of world.buildings ?? []) if (b.p) { R.ring(b.p, COVER); R.line([...b.p, b.p[0], b.p[1]], 0.9, COVER); }
  // (The 填空屋 and temple halls as boxes [x, y, angle, half length, half width, …]; the walls as vergeFill.mjs reads them.)
  const box = (x, y, a, hl, hw) => { const c = Math.cos(a), s = Math.sin(a), p = []; for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) p.push(x + u * c - v * s, y + u * s + v * c); return p; };
  const F = world.infill ?? [];
  for (let i = 0; i + 6 < F.length; i += 7) R.ring(box(F[i], F[i + 1], F[i + 2], F[i + 3] + 0.9, F[i + 4] + 0.9), COVER);
  const TH = world.templeHalls ?? [];
  for (let i = 0; i + 5 < TH.length; i += 6) R.ring(box(TH[i], TH[i + 1], TH[i + 2], TH[i + 3] + 0.3, TH[i + 4] + 0.3), COVER);
  for (const g of world.green ?? []) if (g.p) R.ring(g.p, COVER, g.hl);
  for (const g of world.plazas ?? []) if (g.p) R.ring(g.p, COVER, g.hl);
  // (The water with its bank's edge, half a metre: the bank's coping stands there.)
  for (const w of world.water?.polys ?? []) { R.ring(w.p, COVER); R.line([...w.p, w.p[0], w.p[1]], 0.5, COVER); }
  for (const w of world.water?.lines ?? []) if (w.p) R.line(w.p, (w.w ?? 2) / 2 + 0.5, COVER);
  for (const v of world.verges ?? []) R.ring(unpack(v.q), COVER, (v.h ?? []).map(unpack));
  // (The city wall and its gates, the pitches, courts and parking bays, the street finds: as vergeFill.mjs keeps off them.)
  for (const w of world.cityWalls ?? []) { const p = Array.isArray(w) ? w : w.p; if (Array.isArray(p) && typeof p[0] === 'number') R.line(p, 6, COVER); }
  const CG = world.cityGates ?? [];
  for (let i = 0; i + 3 < CG.length; i += 4) R.seg(CG[i], CG[i + 1], CG[i], CG[i + 1], 14, COVER);
  { const CV = world.civic ?? {}, st = CV.stadium ?? [], co = CV.courts ?? [], pm = world.paintMarks ?? [];
    for (let i = 0; i + 6 < st.length; i += 7) R.ring(box(st[i], st[i + 1], st[i + 2], st[i + 3] + 1, st[i + 4] + 1), COVER);
    for (let i = 0; i + 5 < co.length; i += 6) R.ring(box(co[i], co[i + 1], co[i + 2], co[i + 3] + 1, co[i + 4] + 1), COVER);
    for (let i = 0; i + 5 < pm.length; i += 6) if (pm[i] === 5 || pm[i] === 6) R.ring(box(pm[i + 1], pm[i + 2], pm[i + 3], pm[i + 4] / 2 + 1, pm[i + 5] / 2 + 1), COVER); }
  const FD = world.finds ?? [];
  for (let i = 0; i + 6 < FD.length; i += 7) R.seg(FD[i], FD[i + 1], FD[i + 2], FD[i + 3], 0.5, COVER);
  for (const g of world.gardenWalls ?? []) if (Array.isArray(g) && typeof g[0] === 'number') R.line(g, 0.5, COVER);
  const YW = world.yardWalls ?? [];
  for (let i = 0; i + 3 < YW.length; i += 4) R.seg(YW[i], YW[i + 1], YW[i + 2], YW[i + 3], 0.5, COVER);
  const SW = world.streetWalls ?? [];
  for (let i = 0; i + 4 < SW.length; i += 5) R.seg(SW[i], SW[i + 1], SW[i + 2], SW[i + 3], 0.5, COVER);
  const S = world.sites ?? [];
  for (let i = 0; i + 6 < S.length; i += 7) { const [ax, ay, bx, by, , d] = S.slice(i, i + 7), L = Math.hypot(bx - ax, by - ay) || 1, nx = (by - ay) / L, ny = -(bx - ax) / L, o = (d || 1) + 0.3; R.ring([ax, ay, bx, by, bx + nx * o, by + ny * o, ax + nx * o, ay + ny * o], COVER); }
  for (const b of world.moatBridges ?? []) R.line(b.p, b.w / 2 + (b.walk ?? 0) + 0.5, COVER);
  const bw = world.bridgeWalks ?? [];
  for (let i = 0; i + 4 < bw.length; i += 5) R.seg(bw[i], bw[i + 1], bw[i + 2], bw[i + 3], bw[i + 4] / 2 + 0.5, COVER);
  // The lanes' aprons to the walls (laneAprons: [road, side, n, s0, r0, …], r m out from the middle at s m along).
  const la = world.laneAprons ?? [];
  for (let i = 0; i < la.length;) {
    const r = world.roads[la[i]], side = la[i + 1] > 0 ? 1 : -1, n = la[i + 2], pts = [];
    for (let k = 0; k < n; k++) pts.push([la[i + 3 + 2 * k], la[i + 4 + 2 * k]]);
    i += 3 + 2 * n;
    if (!r) continue;
    const cum = [0];
    for (let k = 0; k + 3 < r.p.length; k += 2) cum.push(cum[cum.length - 1] + Math.hypot(r.p[k + 2] - r.p[k], r.p[k + 3] - r.p[k + 1]));
    const at = (sv, off) => { let k = 0; while (k < cum.length - 2 && cum[k + 1] < sv) k++; const ax = r.p[2 * k], ay = r.p[2 * k + 1], dx = r.p[2 * k + 2] - ax, dy = r.p[2 * k + 3] - ay, L = Math.hypot(dx, dy) || 1, t = (sv - cum[k]) / L; return [ax + dx * t + (-dy / L) * side * off, ay + dy * t + (dx / L) * side * off]; };
    for (let k = 0; k + 1 < pts.length; k++) { const a = pts[k], c = pts[k + 1]; R.ring([...at(a[0], 0), ...at(c[0], 0), ...at(c[0], Math.max(a[1], c[1]) + 0.3), ...at(a[0], Math.max(a[1], c[1]) + 0.3)], COVER); }
  }
  // Every street's own surface covers; the band just past it is where bare floor shows.
  for (const r of world.roads) {
    const out = r.w / 2 + (r.k === 4 ? 0 : walkOf(r) || apronOf(r)), walk = paveAt && r.k !== 4 && walkOf(r) > 0;
    R.line(r.p, (walk ? r.w / 2 : out) + 0.05, COVER);
    if (r.k !== 4 && !r.b) R.line(r.p, out + 0.8, EDGE, walk ? r.w / 2 + 0.3 : out + 0.3);
  }
  const ring = [];
  for (let i = 0; i + 1 < (world.boundary ?? []).length; i += 2) ring.push([world.boundary[i], world.boundary[i + 1]]);
  const out = new Map();
  for (let c = 0; c < N; c++) {
    if ((m[c] & (EDGE | COVER)) !== EDGE) continue;
    const x = cx(c), y = cy(c);
    if (paveAt && paveAt(x, y)) continue;
    const key = `${Math.round(x / 10)},${Math.round(y / 10)}`;
    let o = out.get(key);
    if (!o) {
      if (landmarkAt(Math.round(x / 10) * 10, Math.round(y / 10) * 10) || (ring.length > 2 && !pointInRing([x, y], ring))) { out.set(key, null); continue; }
      out.set(key, (o = { x, y, n: 0 }));
    }
    if (o) o.n++;
  }
  // (Cells in the band are 0.5 m across it: n cells ≈ n/1 × 0.5 m along, the band being one cell wide either side... counted as length ≈ n × 0.5.)
  return [...out.values()].filter((o) => o && o.n >= 4).map((o) => ({ x: o.x, y: o.y, len: Math.round(o.n * C) }));
}
