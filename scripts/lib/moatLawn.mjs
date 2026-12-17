// 环古城步道两边的光地铺草、种苏州街头常见的绿化 (ISSUES B266, 用户 12-17「除了步道的空地就做草坪或者房子，别地上东一块西一块的」
// 「除了草地也要放一些苏州街景经常看到的绿化」): the bare ground within 30 m of the moat walk (the paths `ws` marks, B61/B62)
// becomes lawn, traced from a 0.5 m mask into rings with holes, so the belt reads as one green rather than patches of bare
// earth between the path, the pavements and the old lawns.
// The lawn runs on under the footpaths and the pavements (drawn over it, SURFACE_Y; its grass stands only where the ground
// is at lawn height, realGreens.ts lawnTufts) and half a metre into the old lawns, so it closes up to them with no seam;
// it keeps off the carriageways, water, lane paving, plazas, buildings and houses (1 m round them), walls, the city wall
// and its gates, temple halls, building sites and bridge decks.
// Planted on the new lawn, off the paths: willows along the water, camphor where there is room, osmanthus and crape myrtle,
// and clipped shrub balls in threes and fives beside the paths — the planting of 苏州's moat parks and street greens.
//
// Check: build log 「步道旁铺草 (B266)」 (m², pieces, trees by kind); invariants (lane paving, junction medians).

import { hash01 } from './geometry.mjs';
import { TREE } from './streetscape.mjs';

const C = 0.5; // cell, m
const walkOf = (r) => (r.s === 0 ? 3.4 : r.s === 1 ? 2.6 : r.s === 2 && r.w >= 5.5 ? 1.2 : 0);

// treeEvery, shrubEvery: the planting's lattices (m); for trying densities (try-step.mjs --variants, T73).
export function moatLawn(world, { log = () => {}, treeEvery = 5, shrubEvery = 8 } = {}) {
  const walk = world.roads.filter((r) => r.ws != null);
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (const r of walk) for (let i = 0; i < r.p.length; i += 2) { bx0 = Math.min(bx0, r.p[i]); bx1 = Math.max(bx1, r.p[i]); by0 = Math.min(by0, r.p[i + 1]); by1 = Math.max(by1, r.p[i + 1]); }
  const X0 = Math.floor(bx0) - 36, Y0 = Math.floor(by0) - 36;
  const W = Math.ceil((bx1 - bx0 + 72) / C), H = Math.ceil((by1 - by0 + 72) / C), N = W * H;
  // occ bits: 1 taken (lawn keeps off), 2 paved (lawn may lie under, nothing planted), 4 old lawn, 8 water, 16 region
  const m = new Uint8Array(N);
  const TAKEN = 1, PAVED = 2, OLD = 4, WATER = 8, REGION = 16;
  const cellOf = (x, y) => { const i = Math.floor((x - X0) / C), j = Math.floor((y - Y0) / C); return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i; };
  const fillRing = (p, bit) => {
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 1; i < p.length; i += 2) { y0 = Math.min(y0, p[i]); y1 = Math.max(y1, p[i]); }
    for (let j = Math.max(0, Math.floor((y0 - Y0) / C)); j <= Math.min(H - 1, Math.ceil((y1 - Y0) / C)); j++) {
      const y = Y0 + (j + 0.5) * C, xs = [];
      for (let i = 0, k = p.length - 2; i < p.length; k = i, i += 2) { const yi = p[i + 1], yk = p[k + 1]; if ((yi > y) !== (yk > y)) xs.push(p[i] + ((y - yi) * (p[k] - p[i])) / (yk - yi)); }
      xs.sort((a, c) => a - c);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil((xs[k] - X0) / C - 0.5)); i <= Math.min(W - 1, Math.floor((xs[k + 1] - X0) / C - 0.5)); i++) m[j * W + i] |= bit;
    }
  };
  // A cell counts as within R of the segment if any of it is (its centre within R + half its diagonal).
  const fillSeg = (ax, ay, bx, by, R, bit, cover = true) => {
    const RR = R + (cover ? C * 0.71 : 0);
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - RR - X0) / C)), i1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx) + RR - X0) / C));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - RR - Y0) / C)), j1 = Math.min(H - 1, Math.ceil((Math.max(ay, by) + RR - Y0) / C));
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = X0 + (i + 0.5) * C, y = Y0 + (j + 0.5) * C, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
      if (Math.hypot(ax + dx * t - x, ay + dy * t - y) <= RR) m[j * W + i] |= bit;
    }
  };
  const fillLine = (p, R, bit, cover) => { for (let k = 0; k + 3 < p.length; k += 2) fillSeg(p[k], p[k + 1], p[k + 2], p[k + 3], R, bit, cover); };
  const fillEdges = (p, R, bit) => { for (let i = 0, k = p.length - 2; i < p.length; k = i, i += 2) fillSeg(p[k], p[k + 1], p[i], p[i + 1], R, bit); };
  const solid = (p, R, bit = TAKEN) => { fillRing(p, bit); fillEdges(p, R, bit); };
  const boxRing = (cx, cy, a, hl, hw) => { const c = Math.cos(a), s = Math.sin(a), p = []; for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) p.push(cx + u * c - v * s, cy + u * s + v * c); return p; };

  // ----- where: 30 m round the moat walk -----
  for (const r of walk) fillLine(r.p, 30, REGION, false);
  // ----- what is there -----
  for (const w of world.water?.polys ?? []) { fillRing(w.p, WATER); solid(w.p, 0.2); }
  for (const w of world.water?.lines ?? []) if (w.p) { fillLine(w.p, (w.w ?? 2) / 2, WATER, false); fillLine(w.p, (w.w ?? 2) / 2 + 0.2, TAKEN); }
  for (const g of world.green ?? []) if (g.p) fillRing(g.p, OLD);
  for (const g of world.plazas ?? []) if (g.p) solid(g.p, 0.2);
  for (const s of world.sites ?? []) if (s.p) solid(s.p, 0.5);
  for (const r of world.roads) {
    if (r.k === 4) { fillLine(r.p, r.w / 2 + 0.6, PAVED); continue; }
    fillLine(r.p, r.w / 2 + 0.3, TAKEN);
    fillLine(r.p, r.w / 2 + walkOf(r) + 0.6, PAVED);
  }
  {
    const la = world.laneAprons ?? [];
    for (let i = 0; i < la.length;) {
      const r = world.roads[la[i]], side = la[i + 1], n = la[i + 2], pts = [];
      for (let k = 0; k < n; k++) pts.push([la[i + 3 + 2 * k], la[i + 4 + 2 * k]]);
      i += 3 + 2 * n;
      if (!r) continue;
      const cum = [0];
      for (let k = 0; k + 3 < r.p.length; k += 2) cum.push(cum[cum.length - 1] + Math.hypot(r.p[k + 2] - r.p[k], r.p[k + 3] - r.p[k + 1]));
      const at = (sv, off) => { let k = 0; while (k < cum.length - 2 && cum[k + 1] < sv) k++; const ax = r.p[2 * k], ay = r.p[2 * k + 1], dx = r.p[2 * k + 2] - ax, dy = r.p[2 * k + 3] - ay, L = Math.hypot(dx, dy) || 1, t = (sv - cum[k]) / L; return [ax + dx * t + (-dy / L) * side * off, ay + dy * t + (dx / L) * side * off]; };
      for (let k = 0; k + 1 < pts.length; k++) { const a = pts[k], c = pts[k + 1]; solid([...at(a[0], 0), ...at(c[0], 0), ...at(c[0], c[1] + 0.3), ...at(a[0], a[1] + 0.3)], 0.3); }
    }
  }
  for (const bd of world.buildings) solid(bd.p, 1);
  const f = world.infill;
  for (let i = 0; i + 6 < f.length; i += 7) solid(boxRing(f[i], f[i + 1], f[i + 2], f[i + 3], f[i + 4]), 1);
  const th = world.templeHalls ?? [];
  for (let i = 0; i + 5 < th.length; i += 6) solid(boxRing(th[i], th[i + 1], th[i + 2], th[i + 3], th[i + 4]), 1);
  for (const w of world.cityWalls ?? []) { const p = Array.isArray(w) ? w : w.p; if (Array.isArray(p) && typeof p[0] === 'number') fillLine(p, 5, TAKEN); }
  for (const g of world.gardenWalls ?? []) fillLine(g, 0.5, TAKEN);
  const YW = world.yardWalls ?? [];
  for (let i = 0; i + 3 < YW.length; i += 4) fillSeg(YW[i], YW[i + 1], YW[i + 2], YW[i + 3], 0.5, TAKEN);
  const SW = world.streetWalls ?? [];
  for (let i = 0; i + 4 < SW.length; i += 5) fillSeg(SW[i], SW[i + 1], SW[i + 2], SW[i + 3], 0.5, TAKEN);
  const BW = world.bridgeWalks ?? [];
  for (let i = 0; i + 4 < BW.length; i += 5) fillSeg(BW[i], BW[i + 1], BW[i + 2], BW[i + 3], BW[i + 4] / 2 + 0.3, TAKEN);
  for (const P of world.cityGates ?? []) if (Array.isArray(P?.p) && typeof P.p[0] === 'number') solid(P.p, 1);

  // ----- the lawn: bare ground and paved ground in the region, off what is taken; into the old lawn one cell deep -----
  const lawn = new Uint8Array(N);
  for (let c = 0; c < N; c++) if ((m[c] & REGION) && !(m[c] & (TAKEN | OLD))) lawn[c] = 1;
  // Only pieces that hold some bare ground (not a strip that is all under a path or a pavement) and ≥ 4 m² of it.
  {
    const seen = new Uint8Array(N);
    for (let s = 0; s < N; s++) {
      if (!lawn[s] || seen[s]) continue;
      const q = [s]; seen[s] = 1;
      let bare = 0;
      for (let h = 0; h < q.length; h++) {
        const c = q[h];
        if (!(m[c] & PAVED)) bare++;
        const i = c % W;
        for (const e of [i + 1 < W ? c + 1 : -1, i > 0 ? c - 1 : -1, c + W < N ? c + W : -1, c - W]) if (e >= 0 && lawn[e] && !seen[e]) { seen[e] = 1; q.push(e); }
      }
      if (bare * C * C < 4) for (const c of q) lawn[c] = 0;
    }
  }
  {
    const grow = [];
    for (let c = W; c < N - W; c++) if ((m[c] & OLD) && !(m[c] & TAKEN) && (m[c] & REGION) && (lawn[c - 1] || lawn[c + 1] || lawn[c - W] || lawn[c + W])) grow.push(c);
    for (const c of grow) lawn[c] = 1;
  }

  // ----- traced into rings: cell edges with the lawn on their left, joined head to tail -----
  const key = (i, j) => j * (W + 1) + i;
  const out = new Map();
  const add = (a, b2) => { const l = out.get(a); if (l) l.push(b2); else out.set(a, [b2]); };
  const L = (i, j) => (i >= 0 && j >= 0 && i < W && j < H ? lawn[j * W + i] : 0);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    if (!lawn[j * W + i]) continue;
    if (!L(i, j - 1)) add(key(i, j), key(i + 1, j));
    if (!L(i + 1, j)) add(key(i + 1, j), key(i + 1, j + 1));
    if (!L(i, j + 1)) add(key(i + 1, j + 1), key(i, j + 1));
    if (!L(i - 1, j)) add(key(i, j + 1), key(i, j));
  }
  const xyK = (k) => [X0 + (k % (W + 1)) * C, Y0 + Math.floor(k / (W + 1)) * C];
  const rings = [];
  while (out.size) {
    const [start] = out.keys();
    const ring = [start];
    let prev = start, cur = out.get(start).pop();
    if (!out.get(start).length) out.delete(start);
    for (let guard = 0; cur !== start && guard < 1e7; guard++) {
      ring.push(cur);
      const nx = out.get(cur);
      if (!nx) break;
      // At a pinch (two lawn cells touching corner to corner) turn left, so the two stay apart.
      let pick = 0;
      if (nx.length > 1) {
        const [px, py] = xyK(prev), [cx, cy] = xyK(cur), dx = cx - px, dy = cy - py;
        pick = nx.findIndex((k) => { const [qx, qy] = xyK(k); return (qx - cx) * -dy + (qy - cy) * dx > 0; });
        if (pick < 0) pick = 0;
      }
      const next = nx.splice(pick, 1)[0];
      if (!nx.length) out.delete(cur);
      prev = cur; cur = next;
    }
    const pts = ring.map(xyK), keep = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length], o = pts[i], c = pts[(i + 1) % pts.length];
      if ((o[0] - a[0]) * (c[1] - o[1]) - (o[1] - a[1]) * (c[0] - o[0]) !== 0) keep.push(o[0], o[1]);
    }
    if (keep.length >= 6) rings.push(keep);
  }
  const area = (p) => { let s = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) s += p[j] * p[i + 1] - p[i] * p[j + 1]; return s / 2; };
  const inRing = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const outers = [], holes = [];
  for (const r of rings) (area(r) > 0 ? outers : holes).push(r);
  const polys = outers.map((p) => ({ p, a: area(p), hl: [] }));
  for (const h of holes) {
    // a point just inside the hole's first edge, on the lawn side (holes run clockwise, the lawn on their left)
    const ex = h[2] - h[0], ey = h[3] - h[1], el = Math.hypot(ex, ey) || 1, px = (h[0] + h[2]) / 2 - (ey / el) * 0.01, py = (h[1] + h[3]) / 2 + (ex / el) * 0.01;
    let best = null;
    for (const P of polys) if ((!best || P.a < best.a) && inRing(px, py, P.p)) best = P;
    if (best) best.hl.push(h);
  }
  for (const P of polys) world.green.push(P.hl.length ? { p: P.p, hl: P.hl, k: 0 } : { p: P.p, k: 0 });
  let lawnCells = 0, bareCells = 0;
  for (let c = 0; c < N; c++) if (lawn[c]) { lawnCells++; if (!(m[c] & (PAVED | OLD))) bareCells++; }

  // ----- the planting, on the new lawn's open ground (not under a path or a pavement) -----
  const INF = 1e6, dist = new Float32Array(N), dwater = new Float32Array(N);
  for (let c = 0; c < N; c++) { dist[c] = lawn[c] && !(m[c] & PAVED) ? INF : 0; dwater[c] = m[c] & WATER ? 0 : INF; }
  const chamfer = (D) => {
    const a = C, d = C * 1.414;
    for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const c = j * W + i; if (D[c]) D[c] = Math.min(D[c], D[c - 1] + a, D[c - W] + a, D[c - W - 1] + d, D[c - W + 1] + d); }
    for (let j = H - 2; j > 0; j--) for (let i = W - 2; i > 0; i--) { const c = j * W + i; if (D[c]) D[c] = Math.min(D[c], D[c + 1] + a, D[c + W] + a, D[c + W + 1] + d, D[c + W - 1] + d); }
  };
  chamfer(dist); chamfer(dwater);
  const T = world.trees, clear = new Uint8Array(N);
  const mark = (x, y, r) => { for (let yy = y - r; yy <= y + r; yy += C) for (let xx = x - r; xx <= x + r; xx += C) { const c = cellOf(xx, yy); if (c >= 0 && Math.hypot(xx - x, yy - y) <= r) clear[c] = 1; } };
  for (let i = 0; i + 3 < T.length; i += 4) { const c = cellOf(T[i], T[i + 1]); if (c >= 0 && (m[c] & REGION)) mark(T[i], T[i + 1], T[i + 3] === TREE.SHRUB ? 1 : 2.5); }
  const kinds = {};
  let seed = 0;
  const rnd = () => hash01(9_266_000 + seed++);
  const free = (x, y, edge) => { const c = cellOf(x, y); return c >= 0 && lawn[c] && !(m[c] & OLD) && dist[c] >= edge && !clear[c]; };
  const plant = (x, y, s, k, room) => {
    T.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(s * 100) / 100, k);
    mark(x, y, room); kinds[k] = (kinds[k] ?? 0) + 1;
  };
  // Willows by the water, about 9 m apart.
  for (let j = 0; j < H; j += 4) for (let i = 0; i < W; i += 4) {
    const c = j * W + i, x = X0 + (i + 0.5) * C, y = Y0 + (j + 0.5) * C;
    if (!lawn[c] || dwater[c] > 4 || dwater[c] < 1.5 || !free(x, y, 1.2) || rnd() > 0.5) continue;
    plant(x, y, 0.95 + rnd() * 0.3, TREE.WILLOW, 4.5);
  }
  // Shade and flowering trees on a jittered 5 m lattice (用户 12-17 在对比页选 C): camphor where there is room, osmanthus and crape myrtle nearer the path.
  for (let y = Y0 + 4; y < Y0 + H * C; y += treeEvery) for (let x = X0 + 4; x < X0 + W * C; x += treeEvery) {
    const px = x + (rnd() - 0.5) * 4, py = y + (rnd() - 0.5) * 4, r = rnd(), c = cellOf(px, py);
    if (c < 0 || !free(px, py, 1.5)) continue;
    if (dist[c] >= 2.5 && r < 0.5) plant(px, py, 0.9 + rnd() * 0.35, TREE.CAMPHOR, 4.5);
    else if (r < 0.8) plant(px, py, 0.85 + rnd() * 0.3, TREE.OSMANTHUS, 2.8);
    else plant(px, py, 0.9 + rnd() * 0.3, TREE.CRAPE_MYRTLE, 2.8);
  }
  // Clipped shrub balls in threes and fives a metre or so off the path or the pavement, every 8 m or so.
  for (let y = Y0 + 7; y < Y0 + H * C; y += shrubEvery) for (let x = X0 + 7; x < X0 + W * C; x += shrubEvery) {
    let best = null;
    for (let dy = -6; dy <= 6; dy += C) for (let dx = -6; dx <= 6; dx += C) {
      const c = cellOf(x + dx, y + dy);
      if (c >= 0 && dist[c] >= 1 && dist[c] <= 1.8 && free(x + dx, y + dy, 1) && (!best || Math.hypot(dx, dy) < best.d)) best = { d: Math.hypot(dx, dy), x: x + dx, y: y + dy };
    }
    if (!best || rnd() < 0.35) continue;
    const n = rnd() < 0.5 ? 3 : 5, a = rnd() * Math.PI * 2;
    for (let k = 0; k < n; k++) {
      const sx = best.x + (k ? Math.cos(a + k * 1.25) * 1.1 : 0), sy = best.y + (k ? Math.sin(a + k * 1.25) * 1.1 : 0), c = cellOf(sx, sy);
      if (c >= 0 && lawn[c] && dist[c] >= 0.6) { T.push(Math.round(sx * 10) / 10, Math.round(sy * 10) / 10, Math.round((0.7 + rnd() * 0.35) * 100) / 100, TREE.SHRUB); kinds[TREE.SHRUB] = (kinds[TREE.SHRUB] ?? 0) + 1; }
    }
    mark(best.x, best.y, 2.5);
  }
  const m2 = Math.round(lawnCells * C * C), bare = Math.round(bareCells * C * C);
  log(`[mini] 步道旁铺草 (B266)：草地 ${m2} m²（原来光地 ${bare} m²），${polys.length} 块，洞 ${holes.length}；种树 ${JSON.stringify(kinds)}`);
  return { m2, bare, polys: polys.length, kinds };
}
