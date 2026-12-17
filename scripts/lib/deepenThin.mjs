// 纸片楼往后加深 (ISSUES B262, 用户 12-16「先修纸片楼」): a four-cornered house only a few metres deep for its height
// (B261: 1204 in town; most are 现实表 houses tableHouses.mjs holds to half the compact map's block, 2–3 m deep, eight
// storeys high) grows back from its street into the free ground behind it, toward a depth that suits its height, and
// stops short of whatever stands there: another house, a wall, a tree, a lamp, a pole, a fixture, the water, a green, a
// square, or another street with its pavement and a 3 m gap (1 m let a house grow into 大新巷 西33's 6 m forecourt, 现实表 退后 hard). Its front, its length, its height and its fronts stay; its
// back wall moves out. Run on the finished map (finishMap.mjs, before the trees leave the houses and the lanes are paved
// to the walls), so everything placed is there to stop it. Not in the tier 1–2 landmarks' range (their checklists
// passed as they are), not a landmark's own house.
//
// (B262 二, 用户 12-16「并进背后的矮楼」: a house behind 3 m or more lower, square to the back wall and lying along it,
// gives way: its near side is cut back to the new wall, keeping 4 m of it (5 m from two storeys up); a 填空屋 that
// would keep under 5 m goes whole when no shop board hangs on it.)
//
// Check: node scripts/thin-empty/thin-scan.mjs && node scripts/thin-empty/thin-exposed.mjs (外露 down), invariants.

import { landmarkAt } from './landmarks.mjs';

/** Depth to grow toward, by height (m): a one-storey shop 5, two or three storeys 7, a walk-up 9, higher 11. */
export const targetDepth = (h) => (h < 5 ? 0 : h < 7.5 ? 5 : h < 12 ? 7 : h < 20 ? 9 : 11);
/** Thin: a rectangle under 3 m deep, or one 9 m high or more at three times its depth. */
const isThin = (w, h) => w < 3 || (h >= 9 && h / w >= 3);
const CELL = 0.5, STEP = 0.25, CLEAR = 0.3, END_INSET = 0.6, MIN_GAIN = 1;
const walkOf = (r) => (r.s === 0 ? 3.4 : r.s === 1 ? 2.6 : r.s === 2 && r.w >= 5.5 ? 1.2 : 0);

export function deepenThin(world, { log = () => {} } = {}) {
  const b0 = world.bounds, X0 = b0.minX - 20, Y0 = b0.minY - 20;
  const W = Math.ceil((b0.maxX - b0.minX + 40) / CELL), H = Math.ceil((b0.maxY - b0.minY + 40) / CELL);
  const occ = new Uint8Array(W * H);
  // (Houses apart, by whose they are: buildings by index, 填空屋 nB + their number; -1 none. B262 二: a lower house
  // behind a thin one may give way to it.)
  const nB = world.buildings.length, own = new Int32Array(W * H).fill(-1);
  const cellOf = (x, y) => { const i = Math.floor((x - X0) / CELL), j = Math.floor((y - Y0) / CELL); return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i; };
  const fillRing = (p, v = -2) => {
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 1; i < p.length; i += 2) { y0 = Math.min(y0, p[i]); y1 = Math.max(y1, p[i]); }
    for (let j = Math.max(0, Math.floor((y0 - Y0) / CELL)); j <= Math.min(H - 1, Math.ceil((y1 - Y0) / CELL)); j++) {
      const y = Y0 + (j + 0.5) * CELL, xs = [];
      for (let i = 0, k = p.length - 2; i < p.length; k = i, i += 2) { const yi = p[i + 1], yk = p[k + 1]; if ((yi > y) !== (yk > y)) xs.push(p[i] + ((y - yi) * (p[k] - p[i])) / (yk - yi)); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil((xs[k] - X0) / CELL - 0.5)); i <= Math.min(W - 1, Math.floor((xs[k + 1] - X0) / CELL - 0.5)); i++) { if (v === -2) occ[j * W + i] = 1; else own[j * W + i] = v; }
    }
  };
  const fillSeg = (ax, ay, bx, by, R) => {
    const x0 = Math.floor((Math.min(ax, bx) - R - X0) / CELL), x1 = Math.ceil((Math.max(ax, bx) + R - X0) / CELL);
    const y0 = Math.floor((Math.min(ay, by) - R - Y0) / CELL), y1 = Math.ceil((Math.max(ay, by) + R - Y0) / CELL);
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
    for (let j = Math.max(0, y0); j <= Math.min(H - 1, y1); j++) for (let i = Math.max(0, x0); i <= Math.min(W - 1, x1); i++) {
      const x = X0 + (i + 0.5) * CELL, y = Y0 + (j + 0.5) * CELL, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
      if (Math.hypot(ax + dx * t - x, ay + dy * t - y) <= R) occ[j * W + i] = 1;
    }
  };
  const fillLine = (p, R) => { for (let k = 0; k + 3 < p.length; k += 2) fillSeg(p[k], p[k + 1], p[k + 2], p[k + 3], R); };
  const boxRing = (cx, cy, a, hl, hw) => { const c = Math.cos(a), s = Math.sin(a), p = []; for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) p.push(cx + u * c - v * s, cy + u * s + v * c); return p; };

  // ----- what stops a back wall -----
  world.buildings.forEach((b, i) => fillRing(b.p, i));
  const f = world.infill ?? [];
  for (let i = 0; i + 6 < f.length; i += 7) fillRing(boxRing(f[i], f[i + 1], f[i + 2], f[i + 3], f[i + 4]), nB + i / 7);
  for (const r of world.roads) { if (r.u) continue; fillLine(r.p, r.w / 2 + walkOf(r) + 3); }
  for (const w of world.water?.polys ?? []) { fillRing(w.p); fillLine([...w.p, w.p[0], w.p[1]], 1); }
  for (const w of world.water?.lines ?? []) if (w.p) fillLine(w.p, (w.w ?? 2) / 2 + 1);
  for (const g of world.green ?? []) fillRing(g.p);
  for (const g of world.plazas ?? []) fillRing(g.p);
  for (const g of world.gardenWalls ?? []) fillLine(g, 0.6);
  for (const w of world.cityWalls ?? []) { const p = Array.isArray(w) ? w : w.p; if (Array.isArray(p)) fillLine(p, 4); }
  const segs = (arr, stride, R) => { for (let i = 0; i + 3 < (arr ?? []).length; i += stride) fillSeg(arr[i], arr[i + 1], arr[i + 2], arr[i + 3], R); };
  segs(world.yardWalls, 4, 0.6);
  segs(world.streetWalls, 5, 0.6);
  segs(world.finds, 7, 0.8);
  segs(world.sites, 7, 1);
  const dots = (arr, stride, R) => { for (let i = 0; i + 1 < (arr ?? []).length; i += stride) fillSeg(arr[i], arr[i + 1], arr[i], arr[i + 1], R); };
  dots(world.trees, 4, 1.5);
  dots(world.lamps, 3, 0.6);
  dots(world.poles, 4, 0.6);
  dots(world.amenities, 5, 0.8);
  const th = world.templeHalls ?? [];
  for (let i = 0; i + 5 < th.length; i += 6) fillRing(boxRing(th[i], th[i + 1], th[i + 2], th[i + 3], th[i + 4]));
  const ct = world.civic?.courts ?? [];
  for (let i = 0; i + 5 < ct.length; i += 6) fillRing(boxRing(ct[i], ct[i + 1], ct[i + 2], ct[i + 3] + 1, ct[i + 4] + 1));
  for (let i = 0; i + 5 < (world.mounds ?? []).length; i += 6) fillSeg(world.mounds[i], world.mounds[i + 1], world.mounds[i], world.mounds[i + 1], world.mounds[i + 2]);

  // ----- the thin houses, highest first -----
  const lm = landmarkAt(world), sg = world.signs ?? [];
  const landmarkOwn = (b) => b.lm != null || b.pg || b.rm || b.mr || b.gw || b.lf || b.rh || b.g13 || b.arcade;
  const cands = [];
  for (const b of world.buildings) {
    if (b.p.length !== 8 || landmarkOwn(b) || (b.hl && b.hl.length)) continue;
    const P = [0, 1, 2, 3].map((i) => [b.p[2 * i], b.p[2 * i + 1]]);
    const len = (i) => Math.hypot(P[(i + 1) % 4][0] - P[i][0], P[(i + 1) % 4][1] - P[i][1]);
    // (A rectangle: opposite sides within 5 % and a right angle.)
    if (Math.abs(len(0) - len(2)) > 0.05 * Math.max(len(0), len(2)) + 0.05 || Math.abs(len(1) - len(3)) > 0.05 * Math.max(len(1), len(3)) + 0.05) continue;
    const e0 = [P[1][0] - P[0][0], P[1][1] - P[0][1]], e1 = [P[2][0] - P[1][0], P[2][1] - P[1][1]];
    if (Math.abs(e0[0] * e1[0] + e0[1] * e1[1]) > 0.05 * len(0) * len(1)) continue;
    const depth = Math.min(len(0), len(1)), T = targetDepth(b.h);
    if (!isThin(depth, b.h) || T - depth < MIN_GAIN) continue;
    const cx = (P[0][0] + P[2][0]) / 2, cy = (P[0][1] + P[2][1]) / 2, L = lm(cx, cy);
    if (L && L.tier <= 2) continue;
    cands.push({ b, bi: world.buildings.indexOf(b), P, depth, T, longA: len(0) >= len(1) ? 0 : 1 });
  }
  cands.sort((a, b) => b.b.h - a.b.h);

  const free = (x, y) => { const c = cellOf(x, y); return c >= 0 && !occ[c]; };
  const roadNear = (x, y) => {
    let best = Infinity;
    for (const r of world.roads) { if (r.u) continue; for (let k = 0; k + 3 < r.p.length; k += 2) { const ax = r.p[k], ay = r.p[k + 1], dx = r.p[k + 2] - ax, dy = r.p[k + 3] - ay, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)); best = Math.min(best, Math.hypot(ax + dx * t - x, ay + dy * t - y) - r.w / 2); } }
    return best;
  };
  const gone = new Set(), mergedAt = [];
  const stats = { 候选: cands.length, 加深: 0, 背后没地: 0, 两面临街: 0, 加深米数: 0 }, grown = [];
  for (const c of cands) {
    const { b, P } = c;
    // The two long sides: edges longA and longA + 2. The front is the one with its shop fronts (fr code 2), else the
    // one with a street wall (code 1), else the one nearer a street; a house with the same front on both is left.
    const code = [0, 0, 0, 0];
    for (let i = 0; i + 1 < (b.fr ?? []).length; i += 2) code[b.fr[i]] = Math.max(code[b.fr[i]], b.fr[i + 1]);
    const sides = [c.longA, c.longA + 2], [k0, k1] = sides.map((e) => code[e]);
    let back;
    if (k0 !== k1) back = k0 > k1 ? sides[1] : sides[0];
    else if (k0 === 2) { stats.两面临街++; continue; }
    else {
      const mid = (e) => [(P[e][0] + P[(e + 1) % 4][0]) / 2, (P[e][1] + P[(e + 1) % 4][1]) / 2];
      const d0 = roadNear(...mid(sides[0])), d1 = roadNear(...mid(sides[1]));
      if (k0 === 1 && Math.abs(d0 - d1) < 1) { stats.两面临街++; continue; }
      back = d0 <= d1 ? sides[1] : sides[0];
    }
    const A = P[back], B = P[(back + 1) % 4], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy);
    const ux = dx / L, uy = dy / L;
    // Outward: away from the house's middle.
    const mx = (P[0][0] + P[2][0]) / 2, my = (P[0][1] + P[2][1]) / 2;
    let nx = -uy, ny = ux;
    if ((A[0] - mx) * nx + (A[1] - my) * ny < 0) { nx = -nx; ny = -ny; }
    const want = c.T - c.depth;
    // A house behind that may give way: lower by 3 m or more, not a landmark's nor in a tier 1–2 landmark's range, a
    // rectangle (a 填空屋's box) square to this back wall and lying along it (not reaching more than a metre past either
    // end), so that cutting its near part off leaves it a rectangle with the same walls. Measured once per house: its
    // span across (t0..t1, metres out from the back wall) and whether its box turns with it.
    const giveCache = new Map();
    const tOf = (x, y) => (x - A[0]) * nx + (y - A[1]) * ny, sOf = (x, y) => (x - A[0]) * ux + (y - A[1]) * uy;
    const giving = (o) => {
      if (giveCache.has(o)) return giveCache.get(o);
      let res = null;
      if (o < nB) {
        const q = world.buildings[o];
        if (q !== b && q.p.length === 8 && !landmarkOwn(q) && !(q.hl && q.hl.length) && q.h <= b.h - 3) {
          const Q = [0, 1, 2, 3].map((i) => [q.p[2 * i], q.p[2 * i + 1]]);
          // (Square to the back wall: one pair of its sides runs along it.)
          const along = [0, 1].find((e) => { const ex = Q[e + 1][0] - Q[e][0], ey = Q[e + 1][1] - Q[e][1], l = Math.hypot(ex, ey) || 1; return Math.abs(ex * ux + ey * uy) / l > 0.995; });
          const ss = Q.map(([x, y]) => sOf(x, y)), ts = Q.map(([x, y]) => tOf(x, y));
          const LL = lm((Q[0][0] + Q[2][0]) / 2, (Q[0][1] + Q[2][1]) / 2);
          if (along != null && Math.min(...ss) >= -1 && Math.max(...ss) <= L + 1 && !(LL && LL.tier <= 2)) res = { o, t0: Math.min(...ts), t1: Math.max(...ts), table: !!q.tr };
        }
      } else {
        const k = (o - nB) * 7, [cx, cy, a, hl, hw, hh] = f.slice(k, k + 6);
        const ca = Math.abs(Math.cos(a) * nx + Math.sin(a) * ny), cb = Math.abs(-Math.sin(a) * nx + Math.cos(a) * ny);
        const r = boxRing(cx, cy, a, hl, hw), ss = [], ts = [];
        for (let i = 0; i < 8; i += 2) { ss.push(sOf(r[i], r[i + 1])); ts.push(tOf(r[i], r[i + 1])); }
        if (hh <= b.h - 3 && Math.max(ca, cb) > 0.995 && Math.min(...ss) >= -1 && Math.max(...ss) <= L + 1) res = { o, t0: Math.min(...ts), t1: Math.max(...ts), infill: true, alongA: ca > 0.995 };
      }
      giveCache.set(o, res);
      return res;
    };
    let ext = 0;
    const met = new Map();
    for (let d = STEP; d <= want + 1e-6; d += STEP) {
      let ok = true;
      const here = [];
      for (let s = END_INSET; s <= L - END_INSET + 1e-6 && ok; s += CELL) {
        const q = cellOf(A[0] + ux * s + nx * (d + CLEAR), A[1] + uy * s + ny * (d + CLEAR));
        if (q < 0 || occ[q]) { ok = false; break; }
        const o = own[q];
        if (o < 0 || o === c.bi) continue;
        const g = giving(o);
        if (!g) { ok = false; break; }
        here.push(g);
      }
      if (!ok) break;
      for (const g of here) met.set(g.o, g);
      ext = d;
    }
    // What is left of a house behind keeps 4 m (a building) or 3 m (a 填空屋), or a 填空屋 goes whole: the back stops
    // short of the cut that would leave a sliver (B262 二).
    // (A 填空屋 with a shop board on it doesn't go whole: the board would hang on nothing.)
    const boardOn = (g) => { const k = (g.o - nB) * 7, r = boxRing(...f.slice(k, k + 5)); for (let i = 0; i + 7 < sg.length; i += 8) { const x = (sg[i] + sg[i + 2]) / 2, y = (sg[i + 1] + sg[i + 3]) / 2; for (let e = 0; e < 8; e += 2) { const ax = r[e], ay = r[e + 1], bx = r[(e + 2) % 8], by = r[(e + 3) % 8], ddx = bx - ax, ddy = by - ay, l2 = ddx * ddx + ddy * ddy || 1, t = Math.max(0, Math.min(1, ((x - ax) * ddx + (y - ay) * ddy) / l2)); if (Math.hypot(ax + ddx * t - x, ay + ddy * t - y) < 1) return true; } } return false; };
    // (What is left must not be a new sliver: a 填空屋 left under 5 m goes whole, unless a board hangs on it; a building
    // keeps 4 m, 5 m from two storeys up. First cut, 宫巷 by 珍珠弄 南31: a 6.8 m 填空屋 left 3.1 m deep, its roof a
    // strip of tiles against the wall, B262 二 blind review.)
    for (let pass = 0; pass < 3; pass++) for (const g of met.values()) {
      if (g.t0 >= ext) continue;
      const left = g.t1 - ext;
      if (g.infill && left < 5 && !boardOn(g)) { g.whole = true; continue; }
      const keep = g.infill ? 5 : world.buildings[g.o].h < 5 ? 4 : 5;
      if (left < keep) { g.whole = false; ext = Math.min(ext, g.t1 - keep); }
    }
    ext = Math.floor(ext / STEP) * STEP;
    if (ext < MIN_GAIN) { stats.背后没地++; continue; }
    // The houses behind cut back to the new wall (their near side moves; a 填空屋 left under 0.5 m goes).
    let merged = 0;
    for (const g of met.values()) {
      if (g.t0 >= ext - 0.05) continue;
      const cut = ext - g.t0;
      if (!g.infill) {
        const q = world.buildings[g.o];
        for (let i = 0; i < 8; i += 2) if (tOf(q.p[i], q.p[i + 1]) < ext) { const m = ext - tOf(q.p[i], q.p[i + 1]); q.p[i] = +(q.p[i] + nx * m).toFixed(2); q.p[i + 1] = +(q.p[i + 1] + ny * m).toFixed(2); }
        if (q.g) {
          const [gx, gy, ga] = q.g;
          q.g[0] = +(gx + (nx * cut) / 2).toFixed(2); q.g[1] = +(gy + (ny * cut) / 2).toFixed(2);
          if (Math.abs(Math.cos(ga) * ux + Math.sin(ga) * uy) > 0.7) q.g[4] = +(q.g[4] - cut / 2).toFixed(2); else q.g[3] = +(q.g[3] - cut / 2).toFixed(2);
        }
        stats.背后矮楼削 = (stats.背后矮楼削 ?? 0) + 1;
      } else {
        const k = (g.o - nB) * 7;
        if (g.whole) { gone.add(k); stats.背后填空屋并掉 = (stats.背后填空屋并掉 ?? 0) + 1; }
        else {
          f[k] = +(f[k] + (nx * cut) / 2).toFixed(2); f[k + 1] = +(f[k + 1] + (ny * cut) / 2).toFixed(2);
          if (g.alongA) f[k + 3] = +(f[k + 3] - cut / 2).toFixed(2); else f[k + 4] = +(f[k + 4] - cut / 2).toFixed(2);
          stats.背后填空屋削 = (stats.背后填空屋削 ?? 0) + 1;
        }
      }
      merged++;
    }
    const i0 = back, i1 = (back + 1) % 4;
    b.p[2 * i0] = +(b.p[2 * i0] + nx * ext).toFixed(2); b.p[2 * i0 + 1] = +(b.p[2 * i0 + 1] + ny * ext).toFixed(2);
    b.p[2 * i1] = +(b.p[2 * i1] + nx * ext).toFixed(2); b.p[2 * i1 + 1] = +(b.p[2 * i1 + 1] + ny * ext).toFixed(2);
    if (b.g) {
      const [gx, gy, ga] = b.g;
      b.g[0] = +(gx + (nx * ext) / 2).toFixed(2); b.g[1] = +(gy + (ny * ext) / 2).toFixed(2);
      // (Its depth is the half extent across its angle when the back runs along the angle, else along it.)
      if (Math.abs(Math.cos(ga) * ux + Math.sin(ga) * uy) > 0.7) b.g[4] = +(b.g[4] + ext / 2).toFixed(2); else b.g[3] = +(b.g[3] + ext / 2).toFixed(2);
    }
    fillRing(b.p, c.bi);
    if (merged) { stats.并进矮楼的 = (stats.并进矮楼的 ?? 0) + 1; mergedAt.push(`(${mx.toFixed(0)},${my.toFixed(0)})`); }
    stats.加深++; stats.加深米数 += ext;
    grown.push(`${b.tr ?? '无表'} (${mx.toFixed(0)},${my.toFixed(0)}) ${b.h} m 高 ${c.depth.toFixed(1)}→${(c.depth + ext).toFixed(1)} m`);
  }
  // ----- 三、压层数 (B262 三, 用户 12-16「压层数」): a house still thin after growing back (a street or lane 3 m behind it,
  // a tree, a square) comes down to the storeys its depth carries: under 4 m two (not one: the shop boards over its ground floor stand at
  // 3–4 m, and 119 went with a one-storey cap), under 5.5 m three,
  // under 7 m four (the 现实表's 层数 is soft, rowGrade.mjs). Not a house whose long side another house at least as high
  // covers (back to back, the two read as one block), not in any landmark's range. Shop boards above the new roof go.
  const maxH = (d) => (d < 4 ? 6.8 : d < 5.5 ? 9.9 : d < 7 ? 12.9 : Infinity);
  const heightAt = (x, y) => { const q = cellOf(x, y); if (q < 0 || own[q] < 0) return 0; const o = own[q]; return o < nB ? world.buildings[o].h : f[(o - nB) * 7 + 5] ?? 0; };
  const lowered = [], dropSigns = new Set();
  for (const c of cands) {
    const { b } = c;
    const P = [0, 1, 2, 3].map((i) => [b.p[2 * i], b.p[2 * i + 1]]);
    const len = (i) => Math.hypot(P[(i + 1) % 4][0] - P[i][0], P[(i + 1) % 4][1] - P[i][1]);
    const depth = Math.min(len(0), len(1)), H = maxH(depth);
    if (!isThin(depth, b.h) || b.h <= H + 0.3) continue;
    const mx = (P[0][0] + P[2][0]) / 2, my = (P[0][1] + P[2][1]) / 2;
    // (Any corner in a landmark's range: there a 现实表's 层数 is hard, rowGrade.mjs; 大新巷 西33 by 杨家桥天主堂 had its
    // middle just outside.)
    // (The range runs along a landmark's streets and the 现实表 judges a row by its own stretch: so anything of a landmark
    // within 20 m. 邵磨针巷 南29 by 北局 and 干将东路 41, 42 by 平江路 had come down to two storeys with tables saying 4 and 7.)
    const nearLm = lm(mx, my) || P.some(([x, y]) => lm(x, y)) || [0, 1, 2, 3, 4, 5, 6, 7].some((k) => lm(mx + 20 * Math.cos((k * Math.PI) / 4), my + 20 * Math.sin((k * Math.PI) / 4)) || lm(mx + 10 * Math.cos((k * Math.PI) / 4), my + 10 * Math.sin((k * Math.PI) / 4)));
    if (nearLm) { stats.压层数地标里不动 = (stats.压层数地标里不动 ?? 0) + 1; continue; }
    // (Back to back: half or more of a long side against a house within 1.5 m of its height.)
    let backed = false;
    for (const e of [c.longA, c.longA + 2]) {
      const A = P[e], B = P[(e + 1) % 4], ex = B[0] - A[0], ey = B[1] - A[1], L = Math.hypot(ex, ey);
      let nx = -ey / L, ny = ex / L;
      if ((A[0] - mx) * nx + (A[1] - my) * ny < 0) { nx = -nx; ny = -ny; }
      let n = 0, hit = 0;
      for (let s = 0.5; s < L - 0.5; s += 0.5) { n++; if (heightAt(A[0] + (ex / L) * s + nx * 0.6, A[1] + (ey / L) * s + ny * 0.6) >= b.h - 1.5) hit++; }
      if (n && hit / n >= 0.5) backed = true;
    }
    if (backed) { stats.压层数背靠同高不动 = (stats.压层数背靠同高不动 ?? 0) + 1; continue; }
    // (The boards on its walls higher than the new roof.)
    for (let i = 0; i + 7 < sg.length; i += 8) {
      if (sg[i + 4] + sg[i + 5] <= H + 0.05) continue;
      const x = (sg[i] + sg[i + 2]) / 2, y = (sg[i + 1] + sg[i + 3]) / 2;
      for (let e = 0; e < 4; e++) { const A = P[e], B = P[(e + 1) % 4], ex = B[0] - A[0], ey = B[1] - A[1], l2 = ex * ex + ey * ey || 1, t = Math.max(0, Math.min(1, ((x - A[0]) * ex + (y - A[1]) * ey) / l2)); if (Math.hypot(A[0] + ex * t - x, A[1] + ey * t - y) < 0.8) { dropSigns.add(i); break; } }
    }
    lowered.push(`${b.tr ?? '无表'} (${mx.toFixed(0)},${my.toFixed(0)}) ${depth.toFixed(1)} m 深 ${b.h}→${H} m`);
    b.h = H;
    stats.压层数 = (stats.压层数 ?? 0) + 1;
  }
  // ----- 四、不在现实表里的细高楼 (B264, 用户 12-16「修不在现实表里的薄楼」; B261 ③): OSM's walk-ups on footprints the
  // compact map halved, 6–8 m across and 15–24 m high, five or six corners (so not a rectangle above), come down to what
  // their narrowest width carries: maxH above, and no higher than 2.8 times it, in whole storeys (on under 60 m², four). Not a 现实表 house
  // (b.tr), not a landmark's or within 20 m of one, not one that a third or more of its outline has a house at least
  // as high against (it reads as part of a block, thin-exposed.mjs's measure), not one already done above.
  const bd = world.boundary ?? [], inBd = (x, y) => { let c = false; for (let i = 0, j = bd.length - 2; i < bd.length; j = i, i += 2) { const xi = bd[i], yi = bd[i + 1], xj = bd[j], yj = bd[j + 1]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const done = new Set(cands.map((c) => c.b)), STOREYS = [6.8, 9.9, 12.9, 15.9, 18.9, 21.9];
  for (const b of world.buildings) {
    if (done.has(b) || b.tr || landmarkOwn(b) || (b.hl && b.hl.length) || ![0, 1, 4].includes(b.s)) continue;
    const n = b.p.length / 2, P = [...Array(n)].map((_, i) => [b.p[2 * i], b.p[2 * i + 1]]);
    // (Narrowest width: over every edge's direction, the outline's spread across it.)
    let w = Infinity;
    for (let e = 0; e < n; e++) {
      const A = P[e], B = P[(e + 1) % n], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      if (L < 0.5) continue;
      const nx = -(B[1] - A[1]) / L, ny = (B[0] - A[0]) / L;
      let lo = Infinity, hi = -Infinity; for (const [x, y] of P) { const d = x * nx + y * ny; lo = Math.min(lo, d); hi = Math.max(hi, d); }
      w = Math.min(w, hi - lo);
    }
    let A2 = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; A2 += P[i][0] * P[j][1] - P[j][0] * P[i][1]; }
    const area = Math.abs(A2) / 2;
    // (Slender as B261 counted it: also 15 m or more high on under 60 m², four storeys at most there.)
    const small = b.h >= 15 && area < 60;
    if (!(w > 0) || !(isThin(w, b.h) || small)) continue;
    const cap = Math.min(maxH(w), 2.8 * w, small ? 12.9 : Infinity), H = [...STOREYS].reverse().find((s) => s <= cap) ?? 6.8;
    if (b.h <= H + 0.3) continue;
    let mx = 0, my = 0; for (const [x, y] of P) { mx += x / n; my += y / n; }
    // (In the old town only: the moat's ring, world.boundary.)
    if (bd.length && !inBd(mx, my)) continue;
    const nearLm = lm(mx, my) || P.some(([x, y]) => lm(x, y)) || [0, 1, 2, 3, 4, 5, 6, 7].some((k) => lm(mx + 20 * Math.cos((k * Math.PI) / 4), my + 20 * Math.sin((k * Math.PI) / 4)) || lm(mx + 10 * Math.cos((k * Math.PI) / 4), my + 10 * Math.sin((k * Math.PI) / 4)));
    if (nearLm) { stats.细高楼地标旁不动 = (stats.细高楼地标旁不动 ?? 0) + 1; (stats.细高跳过 ??= []).push(`地标${mx.toFixed(0)},${my.toFixed(0)}`); continue; }
    let sA = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; sA += P[i][0] * P[j][1] - P[j][0] * P[i][1]; }
    const sgn = sA > 0 ? 1 : -1;
    let tot = 0, hit = 0;
    for (let e = 0; e < n; e++) {
      const A = P[e], B = P[(e + 1) % n], ex = B[0] - A[0], ey = B[1] - A[1], L = Math.hypot(ex, ey);
      if (L < 0.2) continue;
      const nx = (sgn * ey) / L, ny = (-sgn * ex) / L;
      for (let s = 0.25; s < L; s += 0.5) { tot++; if (heightAt(A[0] + (ex / L) * s + nx * 0.6, A[1] + (ey / L) * s + ny * 0.6) >= b.h - 1.5) hit++; }
    }
    if (tot && hit / tot >= 0.35) { stats.细高楼贴同高不动 = (stats.细高楼贴同高不动 ?? 0) + 1; (stats.细高跳过 ??= []).push(`贴${mx.toFixed(0)},${my.toFixed(0)}:${(hit / tot).toFixed(2)}`); continue; }
    for (let i = 0; i + 7 < sg.length; i += 8) {
      if (sg[i + 4] + sg[i + 5] <= H + 0.05) continue;
      const x = (sg[i] + sg[i + 2]) / 2, y = (sg[i + 1] + sg[i + 3]) / 2;
      for (let e = 0; e < n; e++) { const A = P[e], B = P[(e + 1) % n], ex = B[0] - A[0], ey = B[1] - A[1], l2 = ex * ex + ey * ey || 1, t = Math.max(0, Math.min(1, ((x - A[0]) * ex + (y - A[1]) * ey) / l2)); if (Math.hypot(A[0] + ex * t - x, A[1] + ey * t - y) < 0.8) { dropSigns.add(i); break; } }
    }
    lowered.push(`细高 (${mx.toFixed(0)},${my.toFixed(0)}) ${w.toFixed(1)} m 宽 ${b.h}→${H} m`);
    b.h = H;
    stats.细高楼压层数 = (stats.细高楼压层数 ?? 0) + 1;
  }
  if (dropSigns.size) { let w = 0; for (let i = 0; i + 7 < sg.length; i += 8) if (!dropSigns.has(i)) { for (let j = 0; j < 8; j++) sg[w + j] = sg[i + j]; w += 8; } sg.length = w; stats.压层数去招牌 = dropSigns.size; }
  log(`[mini] 纸片楼压层数 (B262 三)：${lowered.length} 栋：${lowered.join('；')}`);
  stats.加深米数 = Math.round(stats.加深米数);
  // (The 填空屋 merged whole, out of the list.)
  if (gone.size) { let w = 0; for (let k = 0; k + 6 < f.length; k += 7) if (!gone.has(k)) { for (let j = 0; j < 7; j++) f[w + j] = f[k + j]; w += 7; } f.length = w; }
  log(`[mini] 纸片楼往后加深 (B262)：${JSON.stringify(stats)}；前 12 栋：${grown.slice(0, 12).join('；')}`);
  log(`[mini] 纸片楼并进背后矮楼 (B262 二)：${mergedAt.join(' ')}`);
  return stats;
}
