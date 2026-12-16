// 填沿街空地 (ISSUES B263, 用户 12-16「填沿街空地」; B261 ④): a stretch of street 15 m or more with no house within
// 12 m behind its pavement (emptyFrontage.mjs emptyRuns, the same runs plausibility's frontage-empty counts) where the
// real town has houses (CMAB/core, taken back through the warp: a house within 12 m of the real kerb) gets a row of
// houses, wall to wall, 4–9 m long each, fronting the street just behind the pavement. Like the houses at the stretch's
// two ends: their style (a traditional one goes in as a 填空屋 with a gable, a modern one as a building) and their
// height, brought down to what the house's depth carries (deepenThin.mjs, B262 三), so no new paper-thin house.
// Only where nothing stands: no house, wall, tree, lamp, pole, fixture, water, green, square; not on what the 现实表
// keeps open (its rows that are not houses, its houses set back) nor OSM's open ground and the landmark patches
// (finishMap's keepOff for 丁1c), not within 20 m of any landmark's range (B261 ⑤: their courts are theirs), not out
// of town. Run before 丁1c's lane walls, so those close only what is left.
//
// Check: plausibility frontage-empty down; invariants; 现实表 hard rows; node scripts/thin-empty/thin-exposed.mjs.

import { emptyRuns } from './emptyFrontage.mjs';
import { targetDepth } from './deepenThin.mjs';

const CELL = 0.5, CLEAR = 0.3;
const walkOf = (r) => (r.s === 0 ? 3.4 : r.s === 1 ? 2.6 : r.s === 2 && r.w >= 5.5 ? 1.2 : 0);
const frontOf = (r) => { const w = walkOf(r); return w ? w + 0.1 : 0.3; };
/** The height a depth carries (deepenThin.mjs 压层数): under 4 m two storeys, under 5.5 m three, under 7 m four. */
const maxH = (d) => (d < 4 ? 6.8 : d < 5.5 ? 9.9 : d < 7 ? 12.9 : Infinity);
const inRing = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const MIN_DEPTH = 4, MIN_LEN = 3.5, HOUSE_LEN = 7;
const TRAD = 0;

export function fillFrontage(world, { keepOff = [], landmarkAt, inTown = () => true, core, warp, log = () => {} } = {}) {
  const b0 = world.bounds, X0 = b0.minX - 20, Y0 = b0.minY - 20;
  const W = Math.ceil((b0.maxX - b0.minX + 40) / CELL), H = Math.ceil((b0.maxY - b0.minY + 40) / CELL);
  const occ = new Uint8Array(W * H);
  let tag = 1;
  // (Houses by whose: building index, or nB + 填空屋 number; -1 none: the neighbours' style and height.)
  const nB0 = world.buildings.length, own = new Int32Array(W * H).fill(-1);
  const cellOf = (x, y) => { const i = Math.floor((x - X0) / CELL), j = Math.floor((y - Y0) / CELL); return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i; };
  const fillRing = (p, v = -2) => {
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 1; i < p.length; i += 2) { y0 = Math.min(y0, p[i]); y1 = Math.max(y1, p[i]); }
    for (let j = Math.max(0, Math.floor((y0 - Y0) / CELL)); j <= Math.min(H - 1, Math.ceil((y1 - Y0) / CELL)); j++) {
      const y = Y0 + (j + 0.5) * CELL, xs = [];
      for (let i = 0, k = p.length - 2; i < p.length; k = i, i += 2) { const yi = p[i + 1], yk = p[k + 1]; if ((yi > y) !== (yk > y)) xs.push(p[i] + ((y - yi) * (p[k] - p[i])) / (yk - yi)); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil((xs[k] - X0) / CELL - 0.5)); i <= Math.min(W - 1, Math.floor((xs[k + 1] - X0) / CELL - 0.5)); i++) { occ[j * W + i] = tag; if (v >= 0) own[j * W + i] = v; }
    }
  };
  const fillSeg = (ax, ay, bx, by, R) => {
    const x0 = Math.floor((Math.min(ax, bx) - R - X0) / CELL), x1 = Math.ceil((Math.max(ax, bx) + R - X0) / CELL);
    const y0 = Math.floor((Math.min(ay, by) - R - Y0) / CELL), y1 = Math.ceil((Math.max(ay, by) + R - Y0) / CELL);
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
    for (let j = Math.max(0, y0); j <= Math.min(H - 1, y1); j++) for (let i = Math.max(0, x0); i <= Math.min(W - 1, x1); i++) {
      const x = X0 + (i + 0.5) * CELL, y = Y0 + (j + 0.5) * CELL, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
      if (Math.hypot(ax + dx * t - x, ay + dy * t - y) <= R) occ[j * W + i] = tag;
    }
  };
  const fillLine = (p, R) => { for (let k = 0; k + 3 < p.length; k += 2) fillSeg(p[k], p[k + 1], p[k + 2], p[k + 3], R); };
  const boxRing = (cx, cy, a, hl, hw) => { const c = Math.cos(a), s = Math.sin(a), p = []; for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) p.push(cx + u * c - v * s, cy + u * s + v * c); return p; };

  // ----- what a house may not stand on -----
  world.buildings.forEach((b, i) => fillRing(b.p, i));
  const f = world.infill ?? [];
  for (let i = 0; i + 6 < f.length; i += 7) fillRing(boxRing(f[i], f[i + 1], f[i + 2], f[i + 3], f[i + 4]), nB0 + i / 7);
  // (The streets with their pavements: a house fronts the pavement's back. 0.2 m short of where a front stands.)
  tag = 2;
  for (const r of world.roads) { if (r.u) continue; fillLine(r.p, r.w / 2 + walkOf(r) + 0.1); }
  tag = 3;
  // (10 m off the water, any way round: its coping, railing and the quay along it. B263 盲看: at 1 m four houses stood
  // over them, g5–g8; at 3 m one went up on a wide quay beside a river running past the end of its lane, h10.)
  for (const w of world.water?.polys ?? []) { fillRing(w.p); fillLine([...w.p, w.p[0], w.p[1]], 10); }
  for (const w of world.water?.lines ?? []) if (w.p) fillLine(w.p, (w.w ?? 2) / 2 + 10);
  tag = 4;
  for (const g of world.green ?? []) fillRing(g.p);
  tag = 5;
  for (const g of world.plazas ?? []) fillRing(g.p);
  tag = 6;
  for (const g of keepOff) { tag = g.length === 8 ? 6 : g.length === 56 ? 13 : 14; fillRing(g); }
  tag = 7;
  for (const g of world.gardenWalls ?? []) fillLine(g, 0.6);
  for (const w of world.cityWalls ?? []) { const p = Array.isArray(w) ? w : w.p; if (Array.isArray(p)) fillLine(p, 4); }
  const segs = (arr, stride, R) => { for (let i = 0; i + 3 < (arr ?? []).length; i += stride) fillSeg(arr[i], arr[i + 1], arr[i + 2], arr[i + 3], R); };
  tag = 8;
  segs(world.yardWalls, 4, 0.6);
  segs(world.streetWalls, 5, 0.6);
  tag = 9;
  segs(world.finds, 7, 0.8);
  segs(world.sites, 7, 1);
  const dots = (arr, stride, R) => { for (let i = 0; i + 1 < (arr ?? []).length; i += stride) fillSeg(arr[i], arr[i + 1], arr[i], arr[i + 1], R); };
  tag = 10;
  // (Not the trees: the ones on the pavement are under the street's band, and 丁2 takes a tree out of a house after.)
  tag = 11;
  dots(world.lamps, 3, 0.6);
  // (A pole's arm and wires reach over: 1.5 m. B263 盲看 g6, one through a new roof at 1.1 m.)
  dots(world.poles, 4, 1.5);
  dots(world.amenities, 5, 0.8);
  tag = 12;
  const th = world.templeHalls ?? [];
  for (let i = 0; i + 5 < th.length; i += 6) fillRing(boxRing(th[i], th[i + 1], th[i + 2], th[i + 3], th[i + 4]));
  const ct = world.civic?.courts ?? [];
  for (let i = 0; i + 5 < ct.length; i += 6) fillRing(boxRing(ct[i], ct[i + 1], ct[i + 2], ct[i + 3] + 1, ct[i + 4] + 1));
  for (let i = 0; i + 5 < (world.mounds ?? []).length; i += 6) fillSeg(world.mounds[i], world.mounds[i + 1], world.mounds[i], world.mounds[i + 1], world.mounds[i + 2]);

  // (Before a house's own street or shop front, 6 m out: its forecourt, not a lot. B263 盲看 f10: a corner house went up
  // before a timber shop set back on the other street, its eaves into the shop's.)
  tag = 15;
  const frontBand = (p, e) => { const n2 = p.length / 2, j = (e + 1) % n2, ax = p[2 * e], ay = p[2 * e + 1], bx = p[2 * j], by = p[2 * j + 1], L = Math.hypot(bx - ax, by - ay) || 1; let nx = (by - ay) / L, ny = -(bx - ax) / L; let cx = 0, cy = 0; for (let i = 0; i < p.length; i += 2) { cx += p[i]; cy += p[i + 1]; } cx /= n2; cy /= n2; if ((ax - cx) * nx + (ay - cy) * ny < 0) { nx = -nx; ny = -ny; } fillRing([ax, ay, bx, by, bx + nx * 6, by + ny * 6, ax + nx * 6, ay + ny * 6]); };
  for (const b of world.buildings) for (let i = 0; i + 1 < (b.fr ?? []).length; i += 2) if (b.fr[i + 1] >= 1) frontBand(b.p, b.fr[i]);
  for (let i = 0; i + 6 < f.length; i += 7) { const bits = f[i + 6], q = boxRing(f[i], f[i + 1], f[i + 2], f[i + 3], f[i + 4]); for (let e = 0; e < 4; e++) if ((bits >> (e * 2)) & 3) frontBand(q, e); }
  tag = 1;
  const TAGS = ['', '房', '路', '水', '绿', '广场', 'keepOff', '园墙', '院墙', '扫街件', '树', '灯杆设施', '殿', '地标块', 'OSM空地', '门前'];
  const blockAt = (x, y) => TAGS[occ[cellOf(x, y)]] ?? '';
  // ----- the real town's houses, by the warp taken back (plausibility.mjs frontage-empty, the same way) -----
  const flat = (p) => (Array.isArray(p[0]) ? p.flat() : p);
  const CB = core.bounds, tab = new Map(), BK = 40;
  for (let x = CB.minX; x <= CB.maxX; x += 20) for (let y = CB.minY; y <= CB.maxY; y += 20) { const [a, b] = warp(x, y), k = Math.floor(a / BK) * 100000 + Math.floor(b / BK); (tab.get(k) ?? tab.set(k, []).get(k)).push([a, b, x, y]); }
  const unwarp = (mx, my) => {
    let best = null, bd = 1e9;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const t of tab.get((Math.floor(mx / BK) + di) * 100000 + Math.floor(my / BK) + dj) ?? []) { const d = Math.hypot(t[0] - mx, t[1] - my); if (d < bd) { bd = d; best = t; } }
    let x = best ? best[2] : mx * 2, y = best ? best[3] : my * 2;
    for (let it = 0; it < 30; it++) {
      const [wx, wy] = warp(x, y), [ax, ay] = warp(x + 1, y), [bx, by] = warp(x, y + 1);
      const j11 = ax - wx, j21 = ay - wy, j12 = bx - wx, j22 = by - wy, det = j11 * j22 - j12 * j21, ex = mx - wx, ey = my - wy;
      if (Math.hypot(ex, ey) < 0.05) break;
      x += (j22 * ex - j12 * ey) / det; y += (-j21 * ex + j11 * ey) / det;
    }
    return [x, y];
  };
  const cg = new Map(), ck = (i, j) => i * 100000 + j;
  const addG = (x0, y0, x1, y1, it) => { for (let i = Math.floor(x0 / 10); i <= Math.floor(x1 / 10); i++) for (let j = Math.floor(y0 / 10); j <= Math.floor(y1 / 10); j++) (cg.get(ck(i, j)) ?? cg.set(ck(i, j), []).get(ck(i, j))).push(it); };
  for (const b of core.buildings) { const p = flat(b.p); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); } addG(x0, y0, x1, y1, { poly: p }); }
  const ci = core.infill ?? []; for (let i = 0; i + 6 < ci.length; i += 7) { const [cx, cy, a, hl, hw] = ci.slice(i, i + 5), r = Math.hypot(hl, hw); addG(cx - r, cy - r, cx + r, cy + r, { box: [cx, cy, a, hl, hw] }); }
  const coreBldg = (x, y) => { for (const it of cg.get(ck(Math.floor(x / 10), Math.floor(y / 10))) ?? []) { if (it.poly && inRing(x, y, it.poly)) return true; if (it.box) { const [cx, cy, a, hl, hw] = it.box, dx = x - cx, dy = y - cy, c = Math.cos(a), s = Math.sin(a); if (Math.abs(dx * c + dy * s) <= hl && Math.abs(-dx * s + dy * c) <= hw) return true; } } return false; };
  /** A real house within 12 m behind the real kerb at this sample. */
  const realHouse = (x, y, nx, ny, o0) => {
    const [cx0, cy0] = unwarp(x, y), [cx1, cy1] = unwarp(x + nx * 3, y + ny * 3), nl = Math.hypot(cx1 - cx0, cy1 - cy0) || 1, rnx = (cx1 - cx0) / nl, rny = (cy1 - cy0) / nl;
    for (let o = o0 + 0.5; o <= o0 + 12; o += 1.5) if (coreBldg(cx0 + rnx * o, cy0 + rny * o)) return true;
    return false;
  };

  // ----- the rows -----
  const lm = landmarkAt;
  const nearLm = (x, y) => lm(x, y) || [0, 1, 2, 3, 4, 5, 6, 7].some((k) => lm(x + 20 * Math.cos((k * Math.PI) / 4), y + 20 * Math.sin((k * Math.PI) / 4)) || lm(x + 10 * Math.cos((k * Math.PI) / 4), y + 10 * Math.sin((k * Math.PI) / 4)));
  /** The house at a point: { h, s } of a building or a 填空屋 (style traditional). */
  const houseAt = (x, y) => { const c = cellOf(x, y); if (c < 0 || own[c] < 0) return null; const o = own[c]; if (o < nB0) { const b = world.buildings[o]; return b.lm != null || b.pg ? null : { h: b.h, s: b.s }; } if (o >= nB0 + f.length / 7) return null; return { h: f[(o - nB0) * 7 + 5], s: TRAD }; };
  // (A rectangle free: every half metre over it, CLEAR in from its sides.)
  let lastBlock = '';
  // (Behind a new house 2 m kept from any other house: not up against its door. B263 盲看 f00, a new house before an
  // old one's door.)
  const backClear = (ox, oy, ux, uy, nx, ny, u0, u1, d1) => {
    for (let u = u0 + CLEAR; u <= u1 - CLEAR + 1e-6; u += CELL) for (let d = d1; d <= d1 + 2; d += CELL) { const c = cellOf(ox + ux * u + nx * d, oy + uy * u + ny * d); if (c >= 0 && own[c] >= 0) { lastBlock = '1'; return false; } }
    return true;
  };
  const freeRect = (ox, oy, ux, uy, nx, ny, u0, u1, d0, d1) => {
    for (let u = u0 + CLEAR; u <= u1 - CLEAR + 1e-6; u += CELL) for (let d = d0 + CLEAR; d <= d1 - CLEAR + 1e-6; d += CELL) { const c = cellOf(ox + ux * u + nx * d, oy + uy * u + ny * d); if (c < 0 || occ[c]) { lastBlock = c < 0 ? 'out' : String(occ[c]); return false; } }
    // (And its far corners and edges' middles, a half cell in.)
    return true;
  };
  const stats = { 空段: 0, 现实没楼: 0, 地标旁: 0, 城外: 0, 补了段: 0, 补楼: 0, 填空屋: 0, 楼: 0, 太浅: 0 }, placed = [], failed = [], failedWhy = [];
  const runs = emptyRuns(world).filter((run) => run.len >= 15);
  for (const run of runs) {
    stats.空段++;
    const r = run.r, S = run.samples, mid = S[Math.floor(S.length / 2)], o0 = r.w / 2 + frontOf(r) + 0.5;
    if (!inTown(mid[0], mid[1])) { stats.城外++; continue; }
    // (Not along a 步行街 or 石板路: landmark streets, their squares open. B263 盲看 g4: a block went up on 相门's square.)
    if (r.s === 3 || r.s === 4) { stats.步行街石板路 = (stats.步行街石板路 ?? 0) + 1; continue; }
    if (S.some(([x, y, nx, ny]) => nearLm(x + nx * (o0 + 4), y + ny * (o0 + 4)))) { stats.地标旁++; continue; }
    const real = S.map(([x, y, nx, ny]) => realHouse(x, y, nx, ny, o0));
    if (real.filter(Boolean).length / S.length < 0.3) { stats.现实没楼++; continue; }
    // The neighbours: houses fronting the same side within 20 m past either end, 1–6 m behind the pavement.
    const nb = [];
    for (const [k, dir] of [[0, -1], [S.length - 1, 1]]) {
      const [x, y, nx, ny] = S[k], j = k === 0 ? 1 : S.length - 2, ux0 = (S[k][0] - S[Math.max(0, Math.min(S.length - 1, j))][0]) || 0, uy0 = (S[k][1] - S[Math.max(0, Math.min(S.length - 1, j))][1]) || 0, ul = Math.hypot(ux0, uy0) || 1;
      for (let t = 1; t <= 20; t += 1) for (const d of [1, 3, 6]) { const hh = houseAt(x + (ux0 / ul) * t + nx * (o0 + d), y + (uy0 / ul) * t + ny * (o0 + d)); if (hh) { nb.push(hh); break; } }
      void dir;
    }
    const hs = nb.map((q) => q.h).sort((a, b) => a - b), hN = hs.length ? hs[Math.floor(hs.length / 2)] : 6.8;
    const trad = nb.length ? nb.filter((q) => q.s === TRAD).length * 2 >= nb.length : r.s >= 3;
    // Pieces along the run, where the samples go straight (a run follows its way round a bend), each a stretch of
    // samples with a real house: wall to wall, HOUSE_LEN or so each.
    let k = 0, any = false;
    while (k < S.length) {
      if (!real[k]) { k++; continue; }
      let e = k;
      while (e + 1 < S.length && real[e + 1] && S[e + 1][2] * S[k][2] + S[e + 1][3] * S[k][3] > 0.985) e++;
      const [x0, y0, nx, ny] = S[k], ux = ny * (run.side > 0 ? -1 : 1) * -1, uy = -nx * (run.side > 0 ? -1 : 1) * -1;
      // (u along the samples' order.)
      let dirx = S[e][0] - x0, diry = S[e][1] - y0; const dl = Math.hypot(dirx, diry);
      const [Ux, Uy] = dl > 0.5 ? [dirx / dl, diry / dl] : [ux, uy];
      const len = dl + 2, n = Math.max(1, Math.round(len / HOUSE_LEN)), piece = len / n;
      for (let q = 0; q < n; q++) {
        let u0 = -1 + q * piece, u1 = u0 + piece;
        // (Not between a street and the water: water within 20 m behind the pavement there is a bank with its walk and
        // railing, B263 盲看 g5–g8; 12 m let one onto a wide quay, 盲看 h10. Water is tag 3 in occ.)
        { const um = (u0 + u1) / 2; let wet = false; for (let d = o0; d <= o0 + 20 && !wet; d += CELL) { const c = cellOf(x0 + Ux * um + nx * d, y0 + Uy * um + ny * d); if (c >= 0 && occ[c] === 3) wet = true; } if (wet) { stats.临水 = (stats.临水 ?? 0) + 1; continue; } }
        // (The end ones shrink to fit; a middle one that doesn't fit is left.)
        let D = Math.min(10, Math.max(6, targetDepth(hN) + 1)), ok = false;
        for (let tries = 0; tries < 12 && !ok; tries++) {
          const Dmax = Math.min(10, Math.max(6, targetDepth(hN) + 1), trad ? Math.max(MIN_DEPTH, u1 - u0) : 10);
          for (D = Dmax; D >= MIN_DEPTH; D -= 0.5) if (freeRect(x0, y0, Ux, Uy, nx, ny, u0, u1, o0 - 0.5 + 0.1, o0 - 0.5 + 0.1 + D) && backClear(x0, y0, Ux, Uy, nx, ny, u0, u1, o0 - 0.5 + 0.1 + D)) { ok = true; break; }
          if (!ok) { if (u1 - u0 <= MIN_LEN + 0.5) break; if (tries % 2 ? q === n - 1 || q !== 0 : q !== 0 && q !== n - 1 ? false : q === 0) u0 += 0.5; else u1 -= 0.5; }
        }
        if (!ok || u1 - u0 < MIN_LEN) { stats.太浅++; failedWhy.push(lastBlock); failed.push([x0 + Ux * ((u0 + u1) / 2) + nx * (o0 + 1), y0 + Uy * ((u0 + u1) / 2) + ny * (o0 + 1), x0 + Ux * ((u0 + u1) / 2) + nx * (o0 + 4), y0 + Uy * ((u0 + u1) / 2) + ny * (o0 + 4)]); continue; }
        const dF = o0 - 0.5 + 0.1, h = Math.min(hN, maxH(D), trad ? (u1 - u0 < 5 ? 6.8 : 9.9) : 21);
        // (A 填空屋's ridge runs along its length, hl: the gable to the street on a deep narrow one, B263 盲看 f10.)
        if (trad && D > u1 - u0) D = Math.max(MIN_DEPTH, u1 - u0);
        const cx = x0 + Ux * ((u0 + u1) / 2) + nx * (dF + D / 2), cy = y0 + Uy * ((u0 + u1) / 2) + ny * (dF + D / 2);
        const hl = (u1 - u0) / 2, hw = D / 2;
        // (Local v = left of u; the front, at -v, faces the street: so n, into the lot, is +v.)
        let ang = Math.atan2(Uy, Ux);
        if (-Math.sin(ang) * nx + Math.cos(ang) * ny < 0) ang += Math.PI;
        const ring = boxRing(cx, cy, ang, hl, hw);
        if (trad) {
          world.infill.push(+cx.toFixed(2), +cy.toFixed(2), +ang.toFixed(4), +hl.toFixed(2), +hw.toFixed(2), +h.toFixed(1), 1);
          stats.填空屋++;
        } else {
          // (Edge 0, corners 0→1, is the front; counter-clockwise as the outer rings are.)
          let p = ring.map((v) => +v.toFixed(2)), fe = 0;
          let A = 0; for (let i = 0, j2 = p.length - 2; i < p.length; j2 = i, i += 2) A += p[j2] * p[i + 1] - p[i] * p[j2 + 1];
          if (A < 0) { p = [p[2], p[3], p[0], p[1], p[6], p[7], p[4], p[5]]; fe = 0; }
          world.buildings.push({ p, h: +h.toFixed(1), s: 1, fr: [fe, 1] });
          stats.楼++;
        }
        fillRing(ring);
        stats.补楼++; any = true;
        placed.push(`(${cx.toFixed(0)},${cy.toFixed(0)}) ${h.toFixed(1)}m`);
      }
      k = e + 1;
    }
    if (any) stats.补了段++;
  }
  log(`[mini] 沿街空地补楼 (B263)：${JSON.stringify(stats)}；${placed.slice(0, 30).join(' ')}`);
  return { stats, why: failedWhy.map((t) => TAGS[+t] ?? t), failed: failed.map(([a, b, c, d]) => [blockAt(a, b), blockAt(c, d)].join('/')) };
}
