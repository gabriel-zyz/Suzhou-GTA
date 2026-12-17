// 阊门一带补空地 (ISSUES B265, 用户 12-17「阊门外那一片空地」「两处都补」): the bare ground by 阊门, inside the moat and on
// the west bank, filled as the satellite and the panoramas show it (data/cache/pano at_-1852_635, at_-1816_549,
// at_-2241_525, at_-2403_670; data/cache/compare/sat-阊门内.png, sat-阊门外.png). A landmark's own section (CLAUDE.md:
// landmark ranges may have their own code, kept in a section named for them).
//   - Inside the moat: the gate's square and the ground along 南新路 are shade trees over lawn (2022 西中市: big camphors,
//     benches, fenced lawns; 2021 南新路: hedged green east of the road); 南新路's west side a row of two-storey white
//     shophouses; north of 阊门横街 by the wall, small houses.
//   - The west bank (west of x = −1166 the player cannot go: scenery from the wall, the bridge and 上塘街): old houses wall
//     to wall north of 上塘河; 石路's mid-rise south of 上塘街; four-storey blocks west of 广济路; the school by 广济路 and
//     山塘街's front left as they are.
// Every site is a coarse polygon; what may be built in it is read off a 0.5 m raster of the finished map (roads with their
// pavements, water and 2 m of bank, buildings, houses, walls, green, plazas, trees), so the polygons need not follow kerbs.
//
// Check: build log 「阊门一带补空地 (B265)」; invariants; the map outside the sites unchanged (same buildings and houses).

import { hash01 } from './geometry.mjs';
import { TREE } from './streetscape.mjs';

const CELL = 0.5;
const walkOf = (r) => (r.s === 0 ? 3.4 : r.s === 1 ? 2.6 : r.s === 2 && r.w >= 5.5 ? 1.2 : 0);
const box = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1];
const inRing = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };

/** The sites: kind, polygon (compact-map metres), and what keeps out of it. */
export const CHANGMEN_SITES = [
  // 城内
  // (The row first: the lawn after it takes what is left, not the road's frontage.)
  { name: '南新路西沿街', kind: 'row', road: '南新路', side: 'west', y0: 250, y1: 336 },
  { name: '阊门内西中市南', kind: 'trees', ring: box(-1085, 240, -993, 346) },
  { name: '阊门内西中市北', kind: 'trees', ring: box(-1080, 318, -996, 380) },
  { name: '南新路东', kind: 'trees', ring: box(-990, 230, -952, 334) },
  { name: '阊门横街北', kind: 'trad', ring: box(-992, 382, -958, 462), sparse: true },
  // 城外（玩家到不了的景）
  { name: '上塘河北', kind: 'trad', ring: box(-1300, 288, -1170, 560), not: [box(-1318, 336, -1236, 414)] },
  { name: '上塘街南石路', kind: 'modern', ring: box(-1465, 140, -1170, 262), levels: [5, 6, 6, 7] },
  { name: '广济路西', kind: 'modern', ring: box(-1465, 262, -1332, 560), levels: [4, 4, 5] },
];

/** The outskirts' main-road bands as skyline.ts lays them (same seed, same order of draws): [x0, y0, x1, y1] each. */
export function outskirtsStreets({ minX, minY, maxX, maxY }) {
  let a = 20261030 >>> 0;
  const rand = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const O = 1500, C = 5, B = 20, x0 = Math.floor((minX - O) / B) * B, y0 = Math.floor((minY - O) / B) * B;
  const cols = Math.ceil((maxX + O - x0) / C), rows = Math.ceil((maxY + O - y0) / C);
  const cuts = (n) => { const o = []; for (let c = Math.floor(rand() * 8); c < n; c += 15 + Math.floor(rand() * 9)) o.push(c); o.push(n); return o; };
  const xc = cuts(Math.ceil(cols / 4)), yc = cuts(Math.ceil(rows / 4));
  return [...xc.map((c) => [x0 + c * B, y0, x0 + c * B + B, y0 + rows * C]), ...yc.map((c) => [x0, y0 + c * B, x0 + cols * C, y0 + c * B + B])];
}

export function changmenFill(world, { log = () => {} } = {}) {
  const X0 = -1480, Y0 = 120, W = Math.ceil(560 / CELL), H = Math.ceil(500 / CELL);
  const BLOCK = 1, WATER = 2, BUILT = 3, GREEN = 4, TRUNK = 5;
  const occ = new Uint8Array(W * H), street = new Uint8Array(W * H);
  let tag = BLOCK;
  const cellOf = (x, y) => { const i = Math.floor((x - X0) / CELL), j = Math.floor((y - Y0) / CELL); return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i; };
  const fillRing = (p, arr = occ, v = tag) => {
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 1; i < p.length; i += 2) { y0 = Math.min(y0, p[i]); y1 = Math.max(y1, p[i]); }
    for (let j = Math.max(0, Math.floor((y0 - Y0) / CELL)); j <= Math.min(H - 1, Math.ceil((y1 - Y0) / CELL)); j++) {
      const y = Y0 + (j + 0.5) * CELL, xs = [];
      for (let i = 0, k = p.length - 2; i < p.length; k = i, i += 2) { const yi = p[i + 1], yk = p[k + 1]; if ((yi > y) !== (yk > y)) xs.push(p[i] + ((y - yi) * (p[k] - p[i])) / (yk - yi)); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil((xs[k] - X0) / CELL - 0.5)); i <= Math.min(W - 1, Math.floor((xs[k + 1] - X0) / CELL - 0.5)); i++) arr[j * W + i] = v;
    }
  };
  const fillSeg = (ax, ay, bx, by, R, arr = occ, v = tag) => {
    const x0 = Math.floor((Math.min(ax, bx) - R - X0) / CELL), x1 = Math.ceil((Math.max(ax, bx) + R - X0) / CELL);
    const y0 = Math.floor((Math.min(ay, by) - R - Y0) / CELL), y1 = Math.ceil((Math.max(ay, by) + R - Y0) / CELL);
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
    for (let j = Math.max(0, y0); j <= Math.min(H - 1, y1); j++) for (let i = Math.max(0, x0); i <= Math.min(W - 1, x1); i++) {
      const x = X0 + (i + 0.5) * CELL, y = Y0 + (j + 0.5) * CELL, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
      if (Math.hypot(ax + dx * t - x, ay + dy * t - y) <= R) arr[j * W + i] = v;
    }
  };
  const fillLine = (p, R, arr, v) => { for (let k = 0; k + 3 < p.length; k += 2) fillSeg(p[k], p[k + 1], p[k + 2], p[k + 3], R, arr, v); };
  const boxRing = (cx, cy, a, hl, hw) => { const c = Math.cos(a), s = Math.sin(a), p = []; for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) p.push(cx + u * c - v * s, cy + u * s + v * c); return p; };

  // ----- the ground as the map has it -----
  tag = WATER;
  for (const w of world.water?.polys ?? []) { fillRing(w.p); fillLine([...w.p, w.p[0], w.p[1]], 2); }
  for (const w of world.water?.lines ?? []) if (w.p) fillLine(w.p, (w.w ?? 2) / 2 + 2);
  tag = GREEN;
  for (const g of world.green ?? []) if (g.p) fillRing(g.p);
  tag = BLOCK;
  for (const g of world.plazas ?? []) if (g.p) fillRing(g.p);
  for (const s of world.sites ?? []) if (s.p) fillRing(s.p);
  for (const r of world.roads) { fillLine(r.p, r.w / 2 + walkOf(r) + 0.3); fillLine(r.p, r.w / 2 + walkOf(r) + 0.3, street, 1); }
  for (const w of world.cityWalls ?? []) { const p = Array.isArray(w) ? w : w.p; if (Array.isArray(p)) fillLine(p, 5); }
  for (const g of world.gardenWalls ?? []) fillLine(g, 0.6);
  const YW = world.yardWalls ?? [];
  for (let i = 0; i + 3 < YW.length; i += 4) fillSeg(YW[i], YW[i + 1], YW[i + 2], YW[i + 3], 0.6);
  const SW = world.streetWalls ?? [];
  for (let i = 0; i + 4 < SW.length; i += 5) fillSeg(SW[i], SW[i + 1], SW[i + 2], SW[i + 3], 0.6);
  // The outskirts' main roads (src/world/skyline.ts outskirts: 20 m bands of asphalt on its own grid, drawn where the map
  // has nothing, 4 m round what it has): kept clear on the west bank, or they end under the new houses (B265 盲看 blind11
  // img19, the band at x −1380).
  for (const [bx0, by0, bx1, by1] of outskirtsStreets(world.bounds)) if (bx0 < -1095) fillRing(box(Math.max(bx0 - 5, X0), Math.max(by0 - 5, Y0), Math.min(bx1 + 5, -1095), Math.min(by1 + 5, Y0 + H * CELL)));
  const th = world.templeHalls ?? [];
  for (let i = 0; i + 5 < th.length; i += 6) fillRing(boxRing(th[i], th[i + 1], th[i + 2], th[i + 3] + 1, th[i + 4] + 1));
  tag = BUILT;
  for (const b of world.buildings) fillRing(b.p);
  const f = world.infill;
  for (let i = 0; i + 6 < f.length; i += 7) fillRing(boxRing(f[i], f[i + 1], f[i + 2], f[i + 3], f[i + 4]));
  tag = TRUNK;
  const T = world.trees;
  for (let i = 0; i + 3 < T.length; i += 4) if (T[i] > X0 && T[i] < X0 + W * CELL && T[i + 1] > Y0 && T[i + 1] < Y0 + H * CELL) fillSeg(T[i], T[i + 1], T[i], T[i + 1], 0.9);

  // Distance (m) from anything taken, for clearances.
  const INF = 1e6, dist = new Float32Array(W * H);
  for (let c = 0; c < W * H; c++) dist[c] = occ[c] ? 0 : INF;
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const c = j * W + i; if (dist[c]) dist[c] = Math.min(dist[c], dist[c - 1] + CELL, dist[c - W] + CELL, dist[c - W - 1] + CELL * Math.SQRT2, dist[c - W + 1] + CELL * Math.SQRT2); }
  for (let j = H - 2; j > 0; j--) for (let i = W - 2; i > 0; i--) { const c = j * W + i; if (dist[c]) dist[c] = Math.min(dist[c], dist[c + 1] + CELL, dist[c + W] + CELL, dist[c + W + 1] + CELL * Math.SQRT2, dist[c + W - 1] + CELL * Math.SQRT2); }
  const sdist = new Float32Array(W * H);
  for (let c = 0; c < W * H; c++) sdist[c] = street[c] ? 0 : INF;
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const c = j * W + i; if (sdist[c]) sdist[c] = Math.min(sdist[c], sdist[c - 1] + CELL, sdist[c - W] + CELL, sdist[c - W - 1] + CELL * Math.SQRT2, sdist[c - W + 1] + CELL * Math.SQRT2); }
  for (let j = H - 2; j > 0; j--) for (let i = W - 2; i > 0; i--) { const c = j * W + i; if (sdist[c]) sdist[c] = Math.min(sdist[c], sdist[c + 1] + CELL, sdist[c + W] + CELL, sdist[c + W + 1] + CELL * Math.SQRT2, sdist[c + W - 1] + CELL * Math.SQRT2); }

  const inSite = (S, x, y) => inRing(x, y, S.ring) && !(S.not ?? []).some((q) => inRing(x, y, q));
  /** Does the box fit on free ground in the site, `gap` metres clear of anything? Its cells are taken if so. */
  const fits = (S, ring, gap) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < ring.length; k += 2) { x0 = Math.min(x0, ring[k]); x1 = Math.max(x1, ring[k]); y0 = Math.min(y0, ring[k + 1]); y1 = Math.max(y1, ring[k + 1]); }
    for (let y = y0 + CELL / 2; y < y1; y += CELL) for (let x = x0 + CELL / 2; x < x1; x += CELL) {
      if (!inRing(x, y, ring)) continue;
      const c = cellOf(x, y);
      if (c < 0 || dist[c] < gap || !inSite(S, x, y)) return false;
    }
    return true;
  };
  const take = (ring, gap) => {
    tag = BUILT; fillRing(ring);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < ring.length; k += 2) { x0 = Math.min(x0, ring[k]); x1 = Math.max(x1, ring[k]); y0 = Math.min(y0, ring[k + 1]); y1 = Math.max(y1, ring[k + 1]); }
    for (let y = y0 - gap - 1; y < y1 + gap + 1; y += CELL) for (let x = x0 - gap - 1; x < x1 + gap + 1; x += CELL) {
      const c = cellOf(x, y); if (c < 0) continue;
      let d = Infinity; for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) { const ax = ring[j], ay = ring[j + 1], dx = ring[i] - ax, dy = ring[i + 1] - ay, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)); d = Math.min(d, Math.hypot(ax + dx * t - x, ay + dy * t - y)); }
      if (inRing(x, y, ring)) d = 0;
      dist[c] = Math.min(dist[c], d);
    }
  };
  /** The nearest street segment within reach: [ax, ay, bx, by, d]. */
  const nearRoad = (x, y, reach, only) => {
    let best = null;
    for (const r of world.roads) {
      if (r.u || (only && !only(r))) continue;
      for (let k = 0; k + 3 < r.p.length; k += 2) {
        const ax = r.p[k], ay = r.p[k + 1], bx = r.p[k + 2], by = r.p[k + 3];
        if (Math.min(ax, bx) > x + reach || Math.max(ax, bx) < x - reach || Math.min(ay, by) > y + reach || Math.max(ay, by) < y - reach) continue;
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
        const d = Math.hypot(ax + dx * t - x, ay + dy * t - y) - r.w / 2;
        if (d < reach && (!best || d < best[4])) best = [ax, ay, bx, by, d, r];
      }
    }
    return best;
  };
  const r1 = (v) => Math.round(v * 10) / 10;
  const stats = {};
  const bump = (k, n = 1) => { stats[k] = (stats[k] ?? 0) + n; };
  let seed = 0;
  const rnd = () => hash01(9_265_000 + seed++);
  /** A 填空屋 at (cx, cy) along (ux, uy), its front (door) on the side nearer (fx, fy). */
  const addHouse = (cx, cy, ang, hl, hw, h, fx, fy) => {
    const vx = -Math.sin(ang), vy = Math.cos(ang), front = (fx - cx) * vx + (fy - cy) * vy > 0 ? 1 << 4 : 1;
    world.infill.push(r1(cx), r1(cy), Math.round(ang * 1000) / 1000, r1(hl), r1(hw), h, front);
  };

  for (const S of CHANGMEN_SITES) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < (S.ring ?? []).length; k += 2) { x0 = Math.min(x0, S.ring[k]); x1 = Math.max(x1, S.ring[k]); y0 = Math.min(y0, S.ring[k + 1]); y1 = Math.max(y1, S.ring[k + 1]); }
    if (S.kind === 'row') {
      // Two-storey shophouses shoulder to shoulder along the road's side, their fronts at the back of the pavement.
      const r = world.roads.find((q) => world.names[q.n] === S.road && q.p.some((v, i) => i % 2 === 1 && v > S.y0 && v < S.y1));
      if (!r) { bump(`${S.name} 找不到路`); continue; }
      const reach = r.w / 2 + walkOf(r) + 0.4;
      S.ring = box(-1e4, S.y0, 1e4, S.y1);
      for (let k = 0; k + 3 < r.p.length; k += 2) {
        const ax = r.p[k], ay = r.p[k + 1], bx = r.p[k + 2], by = r.p[k + 3], L = Math.hypot(bx - ax, by - ay);
        if (L < 4) continue;
        const ux = (bx - ax) / L, uy = (by - ay) / L;
        let nx = -uy, ny = ux; // left of the road's direction
        if ((S.side === 'west' && nx > 0) || (S.side === 'east' && nx < 0)) { nx = -nx; ny = -ny; }
        const ang = Math.atan2(uy, ux);
        for (let s = 0.5; s < L - 0.5;) {
          const len = 5 + Math.floor(rnd() * 3), hl = len / 2;
          let placed = false;
          for (const D of [7, 6, 5]) {
            const mx = ax + ux * (s + hl), my = ay + uy * (s + hl), cx = mx + nx * (reach + D / 2), cy = my + ny * (reach + D / 2);
            if (cy < S.y0 || cy > S.y1) break;
            const ring = boxRing(cx, cy, ang, hl, D / 2);
            if (!fits(S, ring, 0.1)) continue;
            take(ring, 0);
            addHouse(cx, cy, ang, hl, D / 2, 6.8, mx, my); bump(`${S.name} 屋`); placed = true;
            break;
          }
          s += placed ? len : 1;
        }
      }
      continue;
    }
    if (S.kind === 'trad') {
      // Two lattices as the town's own infill (gen/guanqian.mjs infillPass): full-size houses, then smaller ones packed in.
      const passes = S.sparse ? [{ sp: 7.5, gap: 1.2, sizes: [1, 0.78, 0.6], len: [7, 4], wid: [5.5, 2.5] }]
        : [{ sp: 7.5, gap: 1.2, sizes: [1, 0.78, 0.6], len: [7, 4], wid: [5.5, 2.5] }, { sp: 4.5, gap: 0.5, sizes: [0.85, 0.66, 0.52], len: [6, 4], wid: [5, 2.5] }];
      for (const P of passes) for (let gx = x0 + P.sp / 2; gx < x1; gx += P.sp) for (let gy = y0 + P.sp / 2; gy < y1; gy += P.sp) {
        const rA = rnd(), rB = rnd(), rC = rnd();
        const cx = gx + (rA - 0.5) * P.sp * 0.4, cy = gy + (rB - 0.5) * P.sp * 0.4, c = cellOf(cx, cy);
        if (c < 0 || dist[c] < 2 || !inSite(S, cx, cy)) continue;
        const rd = nearRoad(cx, cy, 60);
        if (!rd) continue;
        const ang = Math.atan2(rd[3] - rd[1], rd[2] - rd[0]);
        for (const k of P.sizes) {
          const hl = ((P.len[0] + rC * P.len[1]) / 2) * k, hw = ((P.wid[0] + rA * P.wid[1]) / 2) * k;
          if (hw < 1.6) break;
          const ring = boxRing(cx, cy, ang, hl, hw);
          if (!fits(S, ring, P.gap)) continue;
          take(ring, P.gap);
          const h = rB < 0.2 || k < 0.7 ? 3.6 : rB < 0.8 ? 6.8 : 10;
          const t = Math.max(0, Math.min(1, ((cx - rd[0]) * (rd[2] - rd[0]) + (cy - rd[1]) * (rd[3] - rd[1])) / ((rd[2] - rd[0]) ** 2 + (rd[3] - rd[1]) ** 2 || 1)));
          addHouse(cx, cy, ang, hl, hw, h, rd[0] + (rd[2] - rd[0]) * t, rd[1] + (rd[3] - rd[1]) * t); bump(`${S.name} 屋`);
          break;
        }
      }
      continue;
    }
    if (S.kind === 'modern') {
      // Slab blocks 12–14 m deep, 20–36 m long, square to the nearest main street, 5 m apart.
      for (let gx = x0 + 9; gx < x1; gx += 18) for (let gy = y0 + 9; gy < y1; gy += 18) {
        const rA = rnd(), rB = rnd(), rC = rnd();
        const cx = gx + (rA - 0.5) * 6, cy = gy + (rB - 0.5) * 6, c = cellOf(cx, cy);
        if (c < 0 || dist[c] < 5 || !inSite(S, cx, cy)) continue;
        const rd = nearRoad(cx, cy, 120, (r) => r.s === 0 || r.s === 1) ?? nearRoad(cx, cy, 120);
        const ang = rd ? Math.atan2(rd[3] - rd[1], rd[2] - rd[0]) : 0;
        for (const [L, D] of [[28 + rC * 8, 14], [22, 13], [16, 12], [12, 10]]) {
          const ring = boxRing(cx, cy, ang, L / 2, D / 2);
          if (!fits(S, ring, 4)) continue;
          take(ring, 4);
          const lv = S.levels[Math.floor(rC * S.levels.length)];
          world.buildings.push({ p: ring.map(r1), h: r1(lv * 3.1 + 0.6), s: 1 }); bump(`${S.name} 楼`);
          break;
        }
      }
      continue;
    }
    if (S.kind === 'trees') {
      // Lawn on the free ground 3 m or more from a street (a paved margin left along it), in strips a metre high merged
      // where they line up; shade trees over it every 7 m or so.
      const lawnOK = (c) => c >= 0 && (!occ[c] || occ[c] === TRUNK) && sdist[c] >= 3;
      const step = 1, rows = [];
      for (let y = Math.ceil(y0); y < y1; y += step) {
        const runs = []; let a = null;
        for (let x = Math.ceil(x0); x <= x1; x += 0.5) {
          const ok = x < x1 && inSite(S, x + 0.25, y + 0.5) && [[0.25, 0.25], [0.25, 0.75]].every(([dx, dy]) => lawnOK(cellOf(x + dx, y + dy)));
          if (ok && a === null) a = x; else if (!ok && a !== null) { if (x - a >= 2) runs.push([a, x]); a = null; }
        }
        rows.push({ y, runs });
      }
      // Merge runs straight above one another into rectangles.
      const open = new Map();
      const out = [];
      for (const { y, runs } of rows) {
        const next = new Map();
        for (const [a, b] of runs) { const k = `${a},${b}`; const o = open.get(k); if (o) { o.y1 = y + step; next.set(k, o); open.delete(k); } else next.set(k, { a, b, y0: y, y1: y + step }); }
        for (const o of open.values()) out.push(o);
        open.clear(); for (const [k, o] of next) open.set(k, o);
      }
      for (const o of open.values()) out.push(o);
      let area = 0;
      for (const o of out) { if ((o.b - o.a) * (o.y1 - o.y0) < 4) continue; world.green.push({ p: box(o.a, o.y0, o.b, o.y1) }); area += (o.b - o.a) * (o.y1 - o.y0); }
      bump(`${S.name} 草地m2`, Math.round(area));
      const kinds = [TREE.CAMPHOR, TREE.CAMPHOR, TREE.PLANE, TREE.OSMANTHUS, TREE.CAMPHOR];
      for (let gx = x0 + 3.5; gx < x1; gx += 7) for (let gy = y0 + 3.5; gy < y1; gy += 7) {
        const cx = gx + (rnd() - 0.5) * 3, cy = gy + (rnd() - 0.5) * 3, c = cellOf(cx, cy);
        if (c < 0 || dist[c] < 2.2 || !inSite(S, cx, cy)) continue;
        if (occ[c] === BLOCK) continue;
        world.trees.push(r1(cx), r1(cy), Math.round((0.95 + rnd() * 0.35) * 100) / 100, kinds[Math.floor(rnd() * kinds.length)]);
        tag = TRUNK; fillSeg(cx, cy, cx, cy, 0.9);
        for (let y = cy - 2.5; y < cy + 2.5; y += CELL) for (let x = cx - 2.5; x < cx + 2.5; x += CELL) { const e = cellOf(x, y); if (e >= 0) dist[e] = Math.min(dist[e], Math.max(0, Math.hypot(x - cx, y - cy) - 0.9)); }
        bump(`${S.name} 树`);
      }
    }
  }
  log(`[mini] 阊门一带补空地 (B265)：${JSON.stringify(stats)}`);
  return stats;
}
