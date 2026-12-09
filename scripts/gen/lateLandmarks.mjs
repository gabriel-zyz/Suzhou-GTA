// 补做的地标 (B60, B78): the landmarks the compact map had left as plain houses, and the public toilets.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, kept, keyOf, r2, outBuildings, station, ringCentre, outHouses, frontage, intrusion, STREET_TOL,
//   addBuilding, log, nameOf, nameIndex, waterPolys, addGreen, warp, warpFlat, addPlaza, rockeries, green, archways,
//   plazas, core, moatRing, boxRing, renhengAt, pois, raw, lon0, M_LON, lat0, M_LAT, FRONTAGE_TABLES
// Changes (what it changes itself; not what it hands to a function, nor a list's members): frontage, waterPolys,
//   rockeries, archways, pois, names (by nameIndex), green (by addGreen), plazas (by addPlaza),
//   outBuildings (by addBuilding)
// Gives: CIVIC_LOOK, ROOF, civic, civicTrees, civicKeepOut, templeLateWalls, civicSites, r3, nearestOn, frame,
//   rectRing, KEEP, clearSite, placeBox, tree, lawn, tableFrameAt, streetFrameAt, stats
import { readFileSync } from 'node:fs';
import { STYLE, TREE } from '../lib/streetscape.mjs';
import { WALL_COLOR } from '../lib/streetProfiles.mjs';
import { frontOf } from '../lib/roadStandard.mjs';
import { awayFromOtherHalf, closestOnSegment, hash01, orientedBox, pointInRing, r1, ringsOverlap, signedArea, unflat, wayDirAt } from '../lib/geometry.mjs';
import { arcAt as roadArcAt } from '../lib/roadCheck.mjs';

export function lateLandmarks(soFar) {
  const { lap, kept, keyOf, r2, outBuildings, station, ringCentre, outHouses, frontage, intrusion, STREET_TOL,
    addBuilding, log, nameOf, nameIndex, waterPolys, addGreen, warp, warpFlat, addPlaza, rockeries, green, archways,
    plazas, core, moatRing, boxRing, renhengAt, pois, raw, lon0, M_LON, lat0, M_LAT, FRONTAGE_TABLES } = soFar;
  lap('补做的地标');
  // ---------- 补做的地标 (ISSUES B60) ----------
  // The landmarks the compact map had left as generic houses (ISSUES B59; the user, 10-08: 苏州图书馆, 苏州市体育场,
  // 甲辰巷砖塔, 苏州大学's old campus (东吴大学旧址), 织造署旧址 (十中), 苏州公园, 定慧寺, 吴宫泛太平洋), made as
  // 仁恒仓街 was: each site cleared where it stands (marked, taken out once numbered, so the rest of the town keeps its
  // shops and parked cars), the landmark laid out in a frame set on the streets round it. The compact map's blocks are
  // about half size, and so are these, but for their heights, steps and doors.
  const CIVIC_LOOK = { STONE: 1, WHITE: 2, COLONIAL: 3, CLOCK: 4, STAND: 5, ASHLAR: 6, TOILET: 7, TOILET_OLD: 8, SUBSTATION: 9 };
  /** Roof kinds (src/world/types.ts RoofKind). */
  const ROOF = { GABLE: 0, HIP: 1, HIP_GABLE: 3, DOUBLE_HIP_GABLE: 5 };
  const civic = { stadium: [], courts: [], fences: [], gates: [], peaks: [], steps: [] };
  /** Trees the landmarks bring ([x, y, scale, kind] each, planted after the streetscape), and the rings the streetscape's trees, lamps and parked cars keep out of. */
  const civicTrees = [];
  const civicKeepOut = [];
  /** Walls laid once the 现实表 rows stand (城隍庙's west wall, B152): functions, run after the quarters' lateWalls. */
  const templeLateWalls = [];
  /** The cleared sites themselves: no courtyard walls or yard trees go up in them afterwards. */
  const civicSites = [];
  const r3 = (v) => Math.round(v * 1000) / 1000;
  /** The point on a named road (any carriageway) nearest (x, y): where, its direction, and its reach (half width and pavement). */
  const nearestOn = (name, x, y, filter = () => true) => {
    let best = null;
    for (const r of kept) {
      if (keyOf(r) !== name || !filter(r)) continue;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4);
        const [px, py, d] = closestOnSegment(x, y, ax, ay, bx, by);
        if (best && d >= best.d) continue;
        const L = Math.hypot(bx - ax, by - ay) || 1;
        best = { x: px, y: py, d, ux: (bx - ax) / L, uy: (by - ay) / L, reach: r.w / 2 + frontOf(r), p: r.p, j, r };
      }
    }
    return best;
  };
  /** A frame: origin, unit u, and w to its left; `at` gives map points. Turned so +w points at (tx, ty). */
  const frame = (ox, oy, ux, uy, tx, ty) => {
    if (tx !== undefined && (tx - ox) * -uy + (ty - oy) * ux < 0) { ux = -ux; uy = -uy; }
    return { ox, oy, ux, uy, ang: Math.atan2(uy, ux), at: (u, w) => [ox + ux * u - uy * w, oy + uy * u + ux * w], uw: (x, y) => [(x - ox) * ux + (y - oy) * uy, -(x - ox) * uy + (y - oy) * ux] };
  };
  const rectRing = (F, u0, u1, w0, w1) => [F.at(u0, w0), F.at(u1, w0), F.at(u1, w1), F.at(u0, w1)].flat().map(r1);
  const roofOf = (F, u0, u1, w0, w1, kind) => {
    const [cx, cy] = F.at((u0 + u1) / 2, (w0 + w1) / 2), hl = (u1 - u0) / 2, hw = (w1 - w0) / 2;
    return hl >= hw ? [r1(cx), r1(cy), r3(F.ang), r2(hl), r2(hw), kind] : [r1(cx), r1(cy), r3(F.ang + Math.PI / 2), r2(hw), r2(hl), kind];
  };
  /** A road's near edge (its reach in) across frame F at u: the w of its polyline there, toward the frame's origin side. */
  const edgeW = (F, name, u, side = -1) => {
    const pts = kept.filter((r) => keyOf(r) === name).flatMap((r) => unflat(r.p).map(([x, y]) => [...F.uw(x, y), r.w / 2 + frontOf(r)]));
    let best = null;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ua, wa, ra] = pts[i], [ub, wb] = pts[i + 1];
      if ((ua - u) * (ub - u) > 0 || ua === ub) continue;
      const w = wa + ((wb - wa) * (u - ua)) / (ub - ua) + side * ra;
      if (!best || Math.abs(w) < Math.abs(best)) best = w;
    }
    return best;
  };
  const KEEP = new Set([STYLE.PAGODA, STYLE.MUSEUM, STYLE.GARDEN, STYLE.PAVILION, STYLE.STATION]);
  /** Clears a site (a compact-map ring): the buildings and houses whose centres are in it, the street walls along it. */
  const clearSite = (ring, keep = () => false) => {
    civicSites.push(ring);
    const R = unflat(ring);
    let n = 0;
    for (const b of outBuildings) {
      if (b === station || b.gone || b.civic || KEEP.has(b.s) || keep(b)) continue;
      if (pointInRing(ringCentre(b.p), R)) { b.gone = true; n++; }
    }
    for (const h of outHouses) if (!h.gone && !keep(h) && pointInRing([h[0], h[1]], R)) { h.gone = true; n++; }
    const w = frontage.walls;
    for (let i = w.length - 5; i >= 0; i -= 5) if (pointInRing([(w[i] + w[i + 2]) / 2, (w[i + 1] + w[i + 3]) / 2], R)) { w.splice(i, 5); n++; }
    return n;
  };
  /**
   * Puts down a building in frame F (u0..u1 × w0..w1), shrinking it a metre all round at a time while it reaches onto
   * a street; `roof`: a pitched roof of that kind over it. Returns the record (null if it never fitted).
   */
  const placeBox = (F, [u0, u1, w0, w1], h, extra, roof, quiet = false, slide = 0) => {
    let why = '';
    // Where the real place is taken by a street: slid up to `slide` metres, nearest first; then shrunk.
    const shifts = [[0, 0]];
    for (let r = 1.5; r <= slide; r += 1.5) for (let k = 0; k < 8; k++) shifts.push([Math.round(Math.cos((k * Math.PI) / 4) * r * 10) / 10, Math.round(Math.sin((k * Math.PI) / 4) * r * 10) / 10]);
    for (let k = 0; k < 6; k++) {
      for (const [su, sw] of k ? [[0, 0]] : shifts) {
        const a = u0 + k + su, b = u1 - k + su, c = w0 + k + sw, d = w1 - k + sw;
        if (b - a < 2 || d - c < 2) break;
        const p = rectRing(F, a, b, c, d);
        const hit = intrusion(p);
        if (hit.d > STREET_TOL) { why = `压路 ${hit.d.toFixed(1)} m`; continue; }
        const R = unflat(p);
        // (A clock tower stands in its hall.)
        // (A 现实表 row's house crossed like a plus, no corner of either inside the other, too: a hand-placed block laid
        // after the tables had stood across 牛角浜 西7's 3 m deep house and the check took it for the row's, E4.)
        if (extra.lm !== CIVIC_LOOK.CLOCK && outBuildings.some((q) => q.civic && !q.gone && (unflat(q.p).some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, unflat(q.p))) || (q.tr && ringsOverlap(unflat(q.p), R))))) { why = '和别的楼重叠'; continue; }
        const o = { p, h, ns: 1, civic: true, ...extra };
        if (roof !== undefined) o.g = roofOf(F, a, b, c, d, roof);
        addBuilding(o);
        return o;
      }
    }
    if (!quiet) log(`[mini] 补做的地标: ${extra.n != null ? nameOf(extra.n) : '一栋'} 放不下（${why || '太小'}，${u0.toFixed(1)}..${u1.toFixed(1)} × ${w0.toFixed(1)}..${w1.toFixed(1)}）`);
    return null;
  };
  const civicBox = (F, box, h, lm, name, roof, extra = {}, quiet = false, slide = 0) => placeBox(F, box, h, { s: STYLE.CIVIC, lm, ...(name ? { n: nameIndex(name) } : {}), ...extra }, roof, quiet, slide);
  /** Street wall pieces (2 m, as along 竹辉路, B37) from (u0, w) to (u1, w) in F, colour as WALL_COLOR (1 yellow, 2 white). */
  const wallAlong = (F, u0, u1, w, color, gaps = []) => {
    for (let u = u0; u < u1 - 0.3; u += 2) {
      const e = Math.min(u + 2, u1);
      if (gaps.some(([g0, g1]) => e > g0 && u < g1)) continue;
      const [ax, ay] = F.at(u, w), [bx, by] = F.at(e, w);
      frontage.walls.push(r1(ax), r1(ay), r1(bx), r1(by), color);
    }
  };
  const tree = (F, u, w, scale, kind) => { const [x, y] = F.at(u, w); civicTrees.push(r1(x), r1(y), r2(scale), kind); };
  const pond = (F, u0, u1, w0, w1, n = 12) => {
    // An irregular oval pond.
    const p = [], cu = (u0 + u1) / 2, cw = (w0 + w1) / 2, ru = (u1 - u0) / 2, rw = (w1 - w0) / 2;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2, j = 0.85 + hash01(k * 7 + u0 * 3 + w0) * 0.25;
      p.push(...F.at(cu + Math.cos(a) * ru * j, cw + Math.sin(a) * rw * j));
    }
    const ring = p.map(r1);
    waterPolys.push({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat() });
    return ring;
  };
  const lawn = (ring, k = 0, name) => addGreen({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat(), k, ...(name ? { n: nameIndex(name) } : {}) });
  const fromReal = (x, y) => warp(x, y);
  /** A frame on the named street nearest the real point, +w toward it; F.w0 is the pavement's back there (as B78's streetFrame). */
  /** streetFrameAt on the street's main line (its lowest class k) where lines of different classes share its name, as
   * frontage-check frames a 现实表 row: 廖家巷's old lane 10 m from the new road (sweep-plan 第 5 步). */
  /** Whether the point is beside the way (its nearest point on it not one of the way's two ends). */
  const alongside = (p, x, y) => {
    let best = null;
    for (let j = 0; j + 3 < p.length; j += 2) { const q = closestOnSegment(x, y, ...p.slice(j, j + 4)); if (!best || q[2] < best[2]) best = q; }
    const n = p.length;
    return !(Math.hypot(best[0] - p[0], best[1] - p[1]) < 0.01 || Math.hypot(best[0] - p[n - 2], best[1] - p[n - 1]) < 0.01);
  };
  const tableFrameAt = (street, realX, realY, along = null) => {
    const [mx, my] = warp(realX, realY);
    const any = nearestOn(street, mx, my);
    if (!any) return null;
    let k = Infinity;
    // (Not a way of the name the point is only off the end of — 观巷's lane round the car park, which ends 25 m north
    // of the footway the rows stand on, E5: frontage-check's frameAt the same.)
    // (`along`, the row's own direction on the compact map: only the pieces running its way, within 50°, choose the
    // class, where any does — 太监弄's 支弄, a k 2 lane square across the k 3 main stretch 25 m off, took the north side's
    // 64 m row 北 105–169 onto itself, 11 m of it, and the rest stood empty, B244 第二批; frontage-check's frameAt the same.)
    const runs = (ax, ay, bx, by) => !along || Math.abs((bx - ax) * along[0] + (by - ay) * along[1]) >= 0.64 * Math.hypot(bx - ax, by - ay);
    const pick = (strict) => { for (const r of kept) if (keyOf(r) === street && !r.u && r.k < k && alongside(r.p, mx, my)) for (let j = 0; j + 3 < r.p.length; j += 2) if ((!strict || runs(...r.p.slice(j, j + 4))) && closestOnSegment(mx, my, ...r.p.slice(j, j + 4))[2] < any.d + 25) { k = r.k; break; } };
    pick(true);
    if (!Number.isFinite(k)) pick(false);
    const R = nearestOn(street, mx, my, (r) => r.k === k && !r.u) ?? any;
    // (Square to the way over 3 m either side where the nearest piece is a short jog: wayDirAt; frontage-check the same.)
    const [dux, duy] = wayDirAt(R.p, R.j, R.x, R.y);
    const F0 = frame(R.x, R.y, dux, duy, mx, my);
    // (Away from the street's other half where it has two: the river between 干将路's halves got the houses, T47;
    // frontage-check's frameAt the same.)
    const F = frame(R.x, R.y, ...awayFromOtherHalf(kept.filter((q) => keyOf(q) === street), R.r, R.x, R.y, F0.ux, F0.uy));
    F.w0 = R.reach + 0.4;
    return F;
  };
  const streetFrameAt = (street, realX, realY) => {
    const [mx, my] = warp(realX, realY);
    const R = nearestOn(street, mx, my);
    if (!R) return null;
    const F = frame(R.x, R.y, R.ux, R.uy, mx, my);
    F.w0 = R.reach + 0.4;
    return F;
  };
  const stats = [];

  // ----- 苏州图书馆 (人民路 858 号, 2001): Commons 2015, 百度全景 人民路 2022-09, satellite. -----
  // North: the main building, light stone, four storeys and a set-back top under thin grey slabs, its glass entrance
  // up wide granite steps from a forecourt on 人民路. In the middle 天香小筑, a garden of halls and a pond. Along
  // 人民路 there, a white wall with grey coping. South: the paved 知识广场, a white wing on its east side (lecture
  // hall, children's library) and one along its south edge. Trees round the square.
  {
    const SITE = [[-129, -934], [-103, -1128], [-19, -1124], [-27, -933]];
    const site = warpFlat(SITE.flat(), true, 3);
    const [cx, cy] = ringCentre(site);
    const R = nearestOn('人民路', cx, cy);
    const F = frame(R.x, R.y, R.ux, R.uy, cx, cy);
    let uMin = Infinity, uMax = -Infinity;
    for (let i = 0; i < site.length; i += 2) { const [u] = F.uw(site[i], site[i + 1]); uMin = Math.min(uMin, u); uMax = Math.max(uMax, u); }
    // u runs along 人民路; which end is north?
    const northSign = F.at(1, 0)[1] > F.oy ? 1 : -1;
    const uN = northSign > 0 ? uMax - 1 : uMin + 1, uS = northSign > 0 ? uMin + 1 : uMax - 1, du = -northSign;
    const along = (a, b) => [uN + du * a, uN + du * b].sort((p, q) => p - q);
    const w0 = R.reach + 0.4;
    const far = (a, b) => Math.min(...[a, (a + b) / 2, b].map((t) => (edgeW(F, '张思良巷', uN + du * t, -1) ?? w0 + 44) - 0.8));
    const len = Math.abs(uS - uN);
    const cleared = clearSite(rectRing(F, Math.min(uN, uS) - 1, Math.max(uN, uS) + 1, w0 - 1, far(0, len) + 1));
    // The main building and its steps.
    const mainB = [0, Math.min(30, len * 0.32)], wm0 = w0 + 8, wm1 = Math.min(far(...mainB) - 1, wm0 + 34);
    const main = civicBox(F, [...along(...mainB), wm0, wm1], 16, CIVIC_LOOK.STONE, '苏州图书馆');
    if (main) {
      const [sx, sy] = F.at(uN + du * (mainB[0] + mainB[1]) / 2, wm0 - 0.05);
      civic.steps.push(r1(sx), r1(sy), r3(F.ang - Math.PI / 2), 6.5, 4.5, 1.35);
      addPlaza({ p: rectRing(F, ...along(...mainB), w0, wm0), pv: 1 });
      civicKeepOut.push(rectRing(F, ...along(...mainB), w0 - 0.2, wm0));
    }
    // 天香小筑.
    const g0 = mainB[1] + 3, g1 = Math.min(g0 + 18, len * 0.55);
    const gw0 = w0 + 9, gw1 = far(g0, g1) - 1;
    lawn(rectRing(F, ...along(g0, g1), w0 + 2, gw1), 1, '天香小筑');
    pond(F, ...along(g0 + 6, g1 - 3), gw0 + 4, gw0 + 14);
    placeBox(F, [...along(g0 + 1, g0 + 6.5), gw1 - 13, gw1 - 2], 4.6, { s: STYLE.GARDEN, n: nameIndex('天香小筑') }, 3);
    placeBox(F, [...along(g1 - 4.5, g1 - 1.5), gw1 - 6, gw1 - 3], 3.6, { s: STYLE.PAVILION });
    { const [rx, ry] = F.at(uN + du * (g0 + 4), gw0 + 1); rockeries.push(r1(rx), r1(ry), 2, 2.4, 511); }
    for (const [t, w, k] of [[g0 + 2, gw0 - 4, TREE.OSMANTHUS], [g1 - 2, gw0 - 4, TREE.CAMPHOR], [g0 + 9, gw1 - 3, TREE.MAPLE], [g1 - 1, gw0 + 18, TREE.OSMANTHUS], [g0 + 1, gw1 - 16, TREE.PINE]]) tree(F, uN + du * t, w, 0.75, k);
    wallAlong(F, ...along(g0 - 1, g1 + 1), w0 + 0.8, 2);
    // The square, its wings, its trees.
    const s0 = g1 + 2, s1 = len;
    const eastW = Math.max(w0 + 26, far(s0, s1) - 16);
    addPlaza({ p: rectRing(F, ...along(s0, s1 - 9), w0, eastW - 2), pv: 1 });
    civicKeepOut.push(rectRing(F, ...along(s0, s1 - 9), w0 - 0.2, eastW - 2));
    civicBox(F, [...along(s0, s1 - 1), eastW, far(s0, s1) - 0.5], 10, CIVIC_LOOK.WHITE, null, ROOF.HIP);
    civicBox(F, [...along(s1 - 8.5, s1 - 0.5), w0 + 3, eastW - 3], 8, CIVIC_LOOK.WHITE, null, ROOF.GABLE);
    for (let t = s0 + 3; t < s1 - 11; t += 7) tree(F, uN + du * t, eastW - 4, 0.8, TREE.CAMPHOR);
    for (let w = w0 + 4; w < eastW - 6; w += 7) tree(F, uN + du * (s1 - 11), w, 0.8, TREE.CAMPHOR);
    stats.push(`图书馆 ${cleared} 栋清掉`);
  }

  // ----- 苏州市体育场 (五卅路, inside 环体路): satellite, 百度全景 环体路 2019-04, 五卅路 2022-11. -----
  // The ring road's inside, less the shops along 五卅路 (the east stand's back): the main stand on the west, its
  // offices and shops to the street, blue seats under a steel roof to the field; a red track round the pitch.
  {
    const ring = kept.filter((r) => nameOf(r.n) === '环体路').flatMap((r) => unflat(r.p));
    if (ring.length) {
      const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
      const yN = Math.max(...ys), yS = Math.min(...ys), xW = Math.min(...xs);
      const ym = (yN + yS) / 2;
      const W5 = nearestOn('五卅路', xW + 60, ym);
      // North along 五卅路, +w west.
      const F = frame(W5.x, W5.y, W5.uy > 0 ? W5.ux : -W5.ux, W5.uy > 0 ? W5.uy : -W5.uy, xW, ym);
      const reach = 3 + 1.2;
      const [, wWest] = F.uw(xW + reach, ym), [uNorth] = F.uw(W5.x, yN - reach), [uSouth] = F.uw(W5.x, yS + reach);
      const wEast = W5.reach + 13;
      const cleared = clearSite(rectRing(F, uSouth, uNorth, wEast, wWest), (b) => !Array.isArray(b) && (b.n != null));
      const standD = 8.5, gap = 1.2, hw = Math.min(19, (wWest - wEast - standD - gap) / 2), hl = (uNorth - uSouth) / 2 - 0.8;
      const cu = (uNorth + uSouth) / 2, cw = wEast + hw;
      const [scx, scy] = F.at(cu, cw);
      civic.stadium.push(r1(scx), r1(scy), r3(F.ang), r2(hl), r2(hw), 4.9, 0);
      civicKeepOut.push(rectRing(F, cu - hl - 1, cu + hl + 1, cw - hw - 1, cw + hw + 1));
      // The main stand on the west, along the straight, as long as the ring road's corners let it be; its field
      // edge is the first (east) side.
      let st = null;
      for (let sl = Math.min(hl - hw + 6, hl - 3); sl >= 14 && !st; sl -= 2) st = civicBox(F, [cu - sl, cu + sl, cw + hw + gap, cw + hw + gap + standD], 9, CIVIC_LOOK.STAND, '苏州市体育场', undefined, {}, sl > 15);
      if (st) st.lmf = 0;
      stats.push(`体育场 ${cleared} 栋清掉，跑道 ${Math.round(2 * hl)}×${Math.round(2 * hw)} m`);
    }
  }

  // ----- 甲辰巷砖塔 (国保, Commons 2012 and 2023): a little octagonal brick pagoda, five storeys, 6.8 m, 1.2 m across, in
  // its own paved yard behind an iron railing among the houses off 甲辰巷. -----
  {
    let [x, y] = fromReal(1344, -117);
    const L = nearestOn('甲辰巷', x, y);
    // (Its yard, 4.5 m either way, clear of the lane and its pavement: 8 m off the middle had the railing's corner in
    // the lane, invariants.mjs T34.)
    const off = L ? Math.max(8, L.reach + 5) : 8;
    if (L && L.d < off) {
      const nx = L.d > 0.5 ? (x - L.x) / L.d : -L.uy, ny = L.d > 0.5 ? (y - L.y) / L.d : L.ux;
      x = L.x + nx * off; y = L.y + ny * off;
    }
    let F = frame(x, y, L ? L.ux : 1, L ? L.uy : 0);
    // (Where the lane bends a corner of the yard still reached it: push the yard off each corner too near, T34.)
    for (let k = 0; k < 6 && L; k++) {
      let worst = null;
      for (const [u, w] of [[-4.5, -4.5], [4.5, -4.5], [4.5, 4.5], [-4.5, 4.5]]) {
        const [cx, cy] = F.at(u, w), C = nearestOn('甲辰巷', cx, cy);
        if (C && C.d < C.reach + 0.5 && (!worst || C.d - C.reach < worst.gap)) worst = { gap: C.d - C.reach, C, cx, cy };
      }
      if (!worst) break;
      const { C, cx, cy } = worst, need = C.reach + 0.6 - C.d, d = Math.max(C.d, 0.01);
      x += ((cx - C.x) / d) * need; y += ((cy - C.y) / d) * need;
      F = frame(x, y, L.ux, L.uy);
    }
    const yard = rectRing(F, -4.5, 4.5, -4.5, 4.5);
    const cleared = clearSite(rectRing(F, -5.5, 5.5, -5.5, 5.5));
    addPlaza({ p: yard, pv: 1 });
    civicKeepOut.push(yard);
    const oct = [];
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + Math.PI / 8; oct.push(r1(x + Math.cos(a) * 0.85), r1(y + Math.sin(a) * 0.85)); }
    addBuilding({ p: oct, h: 6.8, s: STYLE.PAGODA, pg: [r1(x), r1(y), 0.6, 5, 4], n: nameIndex('甲辰巷砖塔'), civic: true });
    // The railing round the yard, the gate on the lane's side left open.
    const side = L ? F.uw(L.x, L.y)[1] : -10;
    for (const [a, b] of [[[-4.5, -4.5], [4.5, -4.5]], [[4.5, -4.5], [4.5, 4.5]], [[4.5, 4.5], [-4.5, 4.5]], [[-4.5, 4.5], [-4.5, -4.5]]]) {
      const mid = (a[1] + b[1]) / 2;
      if ((side < 0 && mid < -4) || (side > 0 && mid > 4)) {
        // Two short runs either side of a 2 m gate.
        for (const [p, q] of [[a, [(a[0] + b[0]) / 2 - 1, (a[1] + b[1]) / 2]], [[(a[0] + b[0]) / 2 + 1, (a[1] + b[1]) / 2], b]]) civic.fences.push(...F.at(...p).map(r1), ...F.at(...q).map(r1));
      } else civic.fences.push(...F.at(...a).map(r1), ...F.at(...b).map(r1));
    }
    for (const [u, w] of [[-3.2, 3.2], [3.2, 3.2]]) tree(F, u, w, 0.45, TREE.OSMANTHUS);
    stats.push(`甲辰巷砖塔 ${cleared} 栋清掉`);
  }

  // ----- 东吴大学旧址 (苏州大学天赐庄校区): Commons (林堂), 百度全景 十梓街 2016, satellite. -----
  // 林堂 (1903, the clock tower) on the north side of the big lawn, between 钟楼西路 and 钟楼东路: three storeys of
  // grey brick with red-brick arcades, the square tower in the middle of the lawn front; tall conifers either side.
  // The old halls round the lawn as the satellite has them: 精蕴楼 and 维格堂 on the west, 维正楼, 子实堂 and 精正楼 on the east.
  {
    const [tx, ty] = fromReal(1575, -790);
    const Wr = nearestOn('钟楼西路', tx, ty), Er = nearestOn('钟楼东路', tx, ty);
    if (Wr && Er) {
      // u east along the line between the two lanes, w north.
      const ex = Er.x - Wr.x, ey = Er.y - Wr.y, L = Math.hypot(ex, ey);
      const F = frame(Wr.x, Wr.y, ex / L, ey / L, Wr.x, Wr.y + 10);
      const [, wT] = F.uw(tx, ty);
      const u0 = Wr.reach + 0.6, u1 = L - Er.reach - 0.6;
      const lawnGreen = green.find((g) => g.k === 0 && pointInRing(F.at((u0 + u1) / 2, wT - 25), unflat(g.p)));
      let lawnTop = wT - 14;
      if (lawnGreen) for (let i = 0; i < lawnGreen.p.length; i += 2) lawnTop = Math.max(lawnTop, Math.min(wT - 6, F.uw(lawnGreen.p[i], lawnGreen.p[i + 1])[1]));
      const front = lawnTop + 4, depth = 12;
      const cleared = clearSite(rectRing(F, u0 - 0.5, u1 + 0.5, lawnTop + 0.5, (edgeW(F, '东吴路', (u0 + u1) / 2, -1) ?? front + 34) - 0.5));
      const mid = (u0 + u1) / 2, half = Math.min(15, (u1 - u0) / 2 - 0.5);
      civicBox(F, [mid - half, mid + half, front, front + depth], 13, CIVIC_LOOK.COLONIAL, '林堂', ROOF.HIP);
      civicBox(F, [mid - 2.6, mid + 2.6, front - 1.2, front + 4], 23, CIVIC_LOOK.CLOCK, '钟楼');
      lawn(rectRing(F, u0, u1, lawnTop - 1, front - 0.5), 0);
      // The lawn stays open (Commons: 大草坪), but for the conifers before 林堂.
      civicKeepOut.push(rectRing(F, u0, u1, lawnTop - 1, front - 0.5));
      if (lawnGreen) civicKeepOut.push(lawnGreen.p);
      addPlaza({ p: rectRing(F, mid - 4, mid + 4, lawnTop - 0.6, front - 1.2) });
      for (const s of [-1, 1]) {
        tree(F, mid + s * 6.5, front - 2.5, 1.25, TREE.PINE);
        tree(F, mid + s * (half - 1.5), front - 2.5, 1.1, TREE.PINE);
      }
      for (let w = front + depth + 4; w < front + depth + 20; w += 7) for (const u of [u0 + 3, mid - 6, mid + 6, u1 - 3]) tree(F, u, w, 0.95, TREE.CAMPHOR);
      // The halls round the lawn, each at its own place in the real town, turned square with 林堂.
      const halls = [['精蕴楼', 1494, -790, 16, 13, 12], ['维格堂', 1530, -881, 14, 10, 10], ['维正楼', 1638, -820, 17, 11, 13], ['子实堂', 1640, -858, 15, 10, 10], ['精正楼', 1675, -846, 10, 10, 10]];
      let n = 0;
      for (const [name, rx, ry, a, b, h] of halls) {
        const [hx, hy] = fromReal(rx, ry), [hu, hw] = F.uw(hx, hy);
        const box = [hu - a / 2, hu + a / 2, hw - b / 2, hw + b / 2];
        n += clearSite(rectRing(F, box[0] - 2, box[1] + 2, box[2] - 2, box[3] + 2), (q) => !Array.isArray(q) && q.civic);
        if (civicBox(F, box, h, CIVIC_LOOK.COLONIAL, name, ROOF.HIP, {}, false, 6)) {
          for (const s of [-1, 1]) tree(F, hu + s * (a / 2 + 2.5), hw - b / 2 - 2, 0.9, TREE.CAMPHOR);
          lawn(rectRing(F, box[0] - 2, box[1] + 2, box[2] - 2, box[3] + 2), 0);
        }
      }
      // 东吴大学's old gate (老校门, Commons): a granite gateway of three openings on the axis at the lawn's south end,
      // where the old drive came in from 十梓街 (ISSUES B78).
      { const [gx, gy] = F.at(mid, lawnTop - 2.5); archways.push(r1(gx), r1(gy), Math.round(F.ang * 1000) / 1000, 9, 0); }
      stats.push(`东吴大学 ${cleared + n} 栋清掉`);
    }
  }

  // ----- 织造署旧址 (苏州十中, 带城桥下塘 18 号): OSM's outline of the school, satellite; 瑞云峰 from Commons. -----
  // In the west, the old palace garden (西花园): trees close round a pond with 瑞云峰, 5 m of Taihu stone, on its
  // bank, a rockery, a pavilion. 振华堂 of the 振华 girls' school, a long dark-roofed hall east of the garden, and a
  // red-roofed one beyond; a white teaching block on 孔付司巷; in the east part the sports ground, a blue track round
  // the pitch, a blue court south of it.
  {
    const CAMPUS = [[809, -1019], [821, -1123], [956, -1118], [948, -1064], [1003, -1053], [1009, -1046], [1006, -1027], [1051, -1018], [1056, -1057], [1099, -1052], [1103, -1093], [1142, -1089], [1136, -1023], [1196, -1018], [1191, -931], [1073, -941], [986, -967], [928, -962], [817, -984]];
    const site = warpFlat(CAMPUS.flat(), true, 3);
    // A frame square with 孔付司巷 (u east, w north), set at the warped corner of the garden.
    const [ax, ay] = fromReal(830, -1000), [bx, by] = fromReal(900, -1000);
    const L = Math.hypot(bx - ax, by - ay);
    const F = frame(ax, ay, (bx - ax) / L, (by - ay) / L, ax, ay + 10);
    const cleared = clearSite(site);
    const at = (x, y) => F.uw(...fromReal(x, y));
    // The garden: real 822-900 × -985..-1062.
    const [gu0, gw1] = at(822, -985), [gu1, gw0] = at(900, -1062);
    lawn(rectRing(F, gu0, gu1, gw0, gw1), 1, '织造署旧址');
    // The rest of the campus grassed between its buildings and courts (the garden's ground cut out of it).
    addGreen({ p: signedArea(unflat(site)) > 0 ? site : unflat(site).reverse().flat(), k: 0, hl: [(() => { const h = rectRing(F, gu0, gu1, gw0, gw1); return signedArea(unflat(h)) > 0 ? unflat(h).reverse().flat() : h; })()] });
    const pu0 = gu0 + (gu1 - gu0) * 0.18, pu1 = gu0 + (gu1 - gu0) * 0.7, pw0 = gw0 + (gw1 - gw0) * 0.3, pw1 = gw0 + (gw1 - gw0) * 0.62;
    pond(F, pu0, pu1, pw0, pw1, 14);
    const [px, py] = F.at(pu0 + (pu1 - pu0) * 0.35, pw1 + 1.6);
    civic.peaks.push(r1(px), r1(py), 5.1, r3(F.ang + 0.3));
    // (Nothing planted right round the stone: it is seen across the pond.)
    { const ring = []; for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; ring.push(r1(px + Math.cos(a) * 4.5), r1(py + Math.sin(a) * 4.5)); } civicKeepOut.push(ring); }
    { const [rx, ry] = F.at(gu1 - 5, gw1 - 6); rockeries.push(r1(rx), r1(ry), 2.6, 2.8, 733); }
    placeBox(F, [pu1 + 1, pu1 + 4.5, pw0 - 1, pw0 + 2.5], 3.6, { s: STYLE.PAVILION });
    for (let u = gu0 + 2; u < gu1 - 1; u += 5.5) for (let w = gw0 + 2; w < gw1 - 1; w += 5.5) {
      const j = hash01(Math.round(u * 31 + w * 17));
      if (u > pu0 - 2.5 && u < pu1 + 5 && w > pw0 - 2.5 && w < pw1 + 3.5) continue;
      tree(F, u + (j - 0.5) * 2, w + (hash01(j * 1e4) - 0.5) * 2, 0.8 + j * 0.3, j < 0.4 ? TREE.CAMPHOR : j < 0.6 ? TREE.PINE : j < 0.8 ? TREE.OSMANTHUS : TREE.MAPLE);
    }
    // 振华堂 and the red-roofed hall (real 900-920 × -1030..-1055, 965-1020 × -1000..-1015), the teaching block on 孔付司巷.
    const hall = (x0, y0, x1, y1, h, look, name, roof) => { const [a0, c0] = at(x0, y1), [a1, c1] = at(x1, y0); return civicBox(F, [Math.min(a0, a1), Math.max(a0, a1), Math.min(c0, c1), Math.max(c0, c1)], h, look, name, roof, {}, false, 9); };
    const zhen = hall(900, -1056, 921, -1028, 9, CIVIC_LOOK.COLONIAL, '振华堂', ROOF.HIP);
    // The lane through the school (a service road in the data, a street in the compact map): from 孔付司巷 south,
    // west, then south again to 带城桥下塘. The other buildings go where it leaves room, as near their real places as that.
    const laneR = kept.find((r) => nameOf(r.n) === '' && r.k === 2 && unflat(r.p).some(([x, y]) => Math.hypot(...[x - fromReal(1004, -1040)[0], y - fromReal(1004, -1040)[1]]) < 12));
    if (laneR) {
      const lp = unflat(laneR.p).map(([x, y]) => F.uw(x, y)), lr = laneR.w / 2 + frontOf(laneR) + 0.6;
      // The north-south run's u (its first two points), the bend's w, the south stub's u.
      const uLaneN = Math.min(lp[0][0], lp[1][0]) - lr, wBend = Math.max(lp[1][1], lp[2][1]) + lr, uStub = Math.min(lp[2][0], lp[3]?.[0] ?? lp[2][0]) - lr;
      const [, wKong] = F.uw(...fromReal(950, -968));
      const zu1 = zhen ? Math.max(...unflat(zhen.p).map(([x, y]) => F.uw(x, y)[0])) + 3 : gu1 + 14;
      civicBox(F, [zu1, uLaneN, wKong - 13, wKong - 3], 14, CIVIC_LOOK.WHITE, '苏州市第十中学', ROOF.HIP, {}, false, 4);
      civicBox(F, [uLaneN + 2 * lr + 1.5, uLaneN + 2 * lr + 24, wKong - 22, wKong - 6], 9, CIVIC_LOOK.COLONIAL, null, ROOF.HIP, {}, false, 4);
      const [, wDai] = F.uw(...fromReal(900, -1112));
      civicBox(F, [gu0 + 2, uStub, wDai + 1, Math.min(wDai + 10, wBend - 2 * lr - 6)], 11, CIVIC_LOOK.WHITE, null, ROOF.GABLE, {}, false, 4);
    }
    // The sports ground (real: the pitch 1085-1192 × -952..-1004, a blue court 1100-1135 × -1030..-1070).
    {
      const [cx, cy] = fromReal(1138, -978), [ex] = F.uw(...fromReal(1192, -978)), [wx] = F.uw(...fromReal(1085, -978));
      const [, nw] = F.uw(...fromReal(1138, -951)), [, sw] = F.uw(...fromReal(1138, -1005));
      const hl = Math.abs(ex - wx) / 2, hw = Math.min(Math.abs(nw - sw) / 2, hl - 2);
      civic.stadium.push(r1(cx), r1(cy), r3(F.ang), r2(hl), r2(hw), 3.6, 1);
      const [cu, cw] = F.uw(cx, cy);
      civicKeepOut.push(rectRing(F, cu - hl - 1, cu + hl + 1, cw - hw - 1, cw + hw + 1));
      const [kx, ky] = fromReal(1117, -1050), [k0] = F.uw(...fromReal(1100, -1050)), [k1] = F.uw(...fromReal(1135, -1050)), [, kn] = F.uw(...fromReal(1117, -1030)), [, ks] = F.uw(...fromReal(1117, -1070));
      civic.courts.push(r1(kx), r1(ky), r3(F.ang), r2(Math.abs(k1 - k0) / 2), r2(Math.abs(kn - ks) / 2), 0);
    }
    stats.push(`十中 ${cleared} 栋清掉`);
  }

  // ----- 苏州公园 (大公园, 1927): satellite, 百度全景 公园路 2019-22. -----
  // Big plane trees and camphors close together over the whole park, a pond in its south half, a round flowerbed
  // in a paved circle south of it; the gate on 公园路 between granite piers with a long granite name wall, black iron
  // railings on a granite plinth along the rest of 公园路; a tea house by the pond, a pavilion.
  {
    const parkG = green.find((g) => nameOf(g.n) === '苏州公园');
    if (parkG) {
      const PR = unflat(parkG.p), inPark = (x, y) => pointInRing([x, y], PR);
      // The gate, on 公园路 where the real one is.
      const [gx, gy] = fromReal(391, -450);
      const G = nearestOn('公园路', gx, gy);
      const [pcx, pcy] = ringCentre(parkG.p);
      const F = frame(G.x, G.y, G.ux, G.uy, pcx, pcy);
      const wG = G.reach + 0.6;
      const [gax, gay] = F.at(0, wG);
      civic.gates.push(r1(gax), r1(gay), r3(F.ang), 3.2, nameIndex('苏州公园'));
      // Railings along 公园路 where it runs past the park, clear of the gate and its wall.
      let uA = Infinity, uB = -Infinity;
      for (const [x, y] of PR) { const [u, w] = F.uw(x, y); if (w < wG + 25) { uA = Math.min(uA, u); uB = Math.max(uB, u); } }
      for (const [a, b] of [[uA + 2, -4.8], [3.2 + 10.2, uB - 2]]) {
        for (let u = a; u < b - 0.5; u += 6) {
          const e = Math.min(u + 6, b);
          const p = F.at(u, wG), q = F.at(e, wG);
          if (inPark(...F.at((u + e) / 2, wG + 6))) civic.fences.push(r1(p[0]), r1(p[1]), r1(q[0]), r1(q[1]));
        }
      }
      // The pond and the circle, where the real ones are.
      const [qx, qy] = fromReal(320, -505), [cx2, cy2] = fromReal(293, -538);
      const Q = frame(qx, qy, F.ux, F.uy);
      pond(Q, -11, 11, -6, 6, 16);
      const circle = [];
      for (let k = 0; k < 20; k++) { const a = (k / 20) * Math.PI * 2; circle.push(r1(cx2 + Math.cos(a) * 9), r1(cy2 + Math.sin(a) * 9)); }
      addPlaza({ p: circle, pv: 1 });
      const bed = [];
      for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; bed.push(r1(cx2 + Math.cos(a) * 3.5), r1(cy2 + Math.sin(a) * 3.5)); }
      lawn(bed, 1, '苏州公园');
      civicKeepOut.push(circle);
      // A path from the gate to the circle.
      {
        const [ex, ey] = [cx2, cy2], [sx, sy] = F.at(0, wG + 1);
        const L = Math.hypot(ex - sx, ey - sy), nx = -(ey - sy) / L * 1.6, ny = (ex - sx) / L * 1.6;
        addPlaza({ p: [sx + nx, sy + ny, sx - nx, sy - ny, ex - nx, ey - ny, ex + nx, ey + ny].map(r1) });
      }
      // The tea house by the pond and a pavilion.
      placeBox(Q, [-6, 4, 8, 15], 4.6, { s: STYLE.GARDEN, n: nameIndex('苏州公园') }, 3);
      placeBox(Q, [12.5, 15.5, -1.5, 1.5], 3.6, { s: STYLE.PAVILION });
      // Trees over the whole park, close set: planes and camphors, off the pond, the circle, the paths and the buildings.
      const wet = (x, y) => waterPolys.slice(-6).some((w) => pointInRing([x, y], unflat(w.p)));
      const onPaving = (x, y) => plazas.slice(-4).some((p) => pointInRing([x, y], unflat(p.p)));
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of PR) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      let n = 0;
      for (let x = x0 + 3; x < x1; x += 6.5) for (let y = y0 + 3; y < y1; y += 6.5) {
        const j = hash01(Math.round(x * 13 + y * 7)), px = x + (j - 0.5) * 3, py = y + (hash01(j * 1e5) - 0.5) * 3;
        if (!inPark(px, py) || wet(px, py) || onPaving(px, py)) continue;
        if (outBuildings.some((b) => !b.gone && Math.abs(b.p[0] - px) < 30 && pointInRing([px, py], unflat(b.p)))) continue;
        civicTrees.push(r1(px), r1(py), r2(0.85 + j * 0.35), j < 0.55 ? TREE.PLANE : TREE.CAMPHOR);
        n++;
      }
      stats.push(`苏州公园 ${n} 棵树`);
    }
  }

  // ----- 定慧寺 (定慧寺巷, 百度全景 苏公弄 2019-04, Commons 2024): yellow walls under grey tile copings, the gate
  // hall 不二法门 on 定慧寺巷, 天王殿 and the great hall behind it, ginkgos in the courtyards. In the real town it
  // stands west of 苏公弄; in the compact map 凤凰街 leaves only 10 m there, so it stands on the lane's east side,
  // on the open ground of 双塔's patch short of the towers' lawn (ISSUES B60). -----
  {
    const [rx, ry] = fromReal(778, -290);
    const Sg = nearestOn('苏公弄', rx + 15, ry + 20);
    if (!Sg) log('[mini] 定慧寺: 没找到苏公弄');
    if (Sg) {
      // u south along 苏公弄, w east of it (to the left of south).
      const ux = Sg.uy < 0 ? Sg.ux : -Sg.ux, uy = Sg.uy < 0 ? Sg.uy : -Sg.uy;
      const F0 = frame(Sg.x, Sg.y, ux, uy);
      const wW = Sg.reach + 0.4;
      // 定慧寺巷's north edge: going south, the first place the lane's ground starts a little east of 苏公弄.
      let uLane = null;
      for (let t = -30; t < 160 && uLane === null; t += 0.5) { const [x, y] = F0.at(t, wW + 8); const q = nearestOn('定慧寺巷', x, y); if (q && q.d < q.reach + 0.6) uLane = t; }
      if (uLane === null) log(`[mini] 定慧寺: 没找到定慧寺巷 (苏公弄 ${Sg.x.toFixed(1)},${Sg.y.toFixed(1)})`);
      if (uLane !== null) {
        // From the lane's edge the temple runs north (negative u), clear of 双塔's towers to the east.
        const F = frame(...F0.at(uLane - 0.6, 0), ux, uy);
        let wE = wW + 40;
        for (const b of outBuildings) if (b.s === STYLE.PAGODA && /双塔/.test(nameOf(b.n))) wE = Math.min(wE, F.uw(...ringCentre(b.p))[1] - 9);
        const L = 78, midW = (wW + wE) / 2, hw = (wE - wW) / 2;
        const cleared = clearSite(rectRing(F, -L, 0, wW, wE));
        for (const [name, a, b, h, kind, half] of [['不二法门', -10, -3, 6.5, 3, 7], ['天王殿', -34, -25, 7.5, 3, Math.min(10, hw - 3)], ['大雄宝殿', -66, -51, 10, 5, Math.min(12, hw - 2)]]) {
          placeBox(F, [a, b, midW - half, midW + half], h, { s: STYLE.TEMPLE, n: nameIndex(name) }, kind);
        }
        // Its yellow walls, the gate's opening left in the south one; the courtyards paved; ginkgos.
        wallAlong(F, -L, 0, wW + 0.3, 1);
        wallAlong(F, -L, 0, wE - 0.3, 1);
        const crossWall = (u, gap) => {
          for (let w = wW + 0.3; w < wE - 0.3; w += 2) {
            const e = Math.min(w + 2, wE - 0.3);
            if (gap && e > midW - 2.5 && w < midW + 2.5) continue;
            const [ax2, ay2] = F.at(u, w), [bx2, by2] = F.at(u, e);
            frontage.walls.push(r1(ax2), r1(ay2), r1(bx2), r1(by2), 1);
          }
        };
        crossWall(-0.3, true);
        crossWall(-L + 0.3, false);
        addPlaza({ p: rectRing(F, -50.5, -10.5, wW + 1.5, wE - 1.5), pv: 1 });
        civicKeepOut.push(rectRing(F, -L, 0, wW, wE));
        for (const [u, w] of [[-18, midW - hw + 4], [-18, midW + hw - 4], [-44, midW - hw + 4], [-44, midW + hw - 4]]) tree(F, u, w, 0.9, TREE.GINKGO);
        stats.push(`定慧寺 ${cleared} 栋清掉`);
      }
    }
  }

  // ----- 苏州吴宫泛太平洋酒店 (新市路, 百度全景 2017-05): along 新市路 a long podium of rough granite blocks with deep
  // barred windows, a gate tower with double eaves at its west end; over it the hotel's white blocks under grey
  // tiled roofs. -----
  {
    const [ax, ay] = fromReal(-850, -2063), [bx, by] = fromReal(-645, -2045);
    const N = nearestOn('新市路', (ax + bx) / 2, (ay + by) / 2 - 20);
    if (N) {
      const F = frame(N.x, N.y, N.ux, N.uy, N.x, N.y - 10);
      const [ua] = F.uw(ax, ay), [ub] = F.uw(bx, by);
      const u0 = Math.min(ua, ub), u1 = Math.max(ua, ub), w0 = N.reach + 0.5;
      const cleared = clearSite(rectRing(F, u0, u1, w0, w0 + 40));
      civicBox(F, [u0 + 1, u1 - 1, w0, w0 + 4], 6.5, CIVIC_LOOK.ASHLAR, '苏州吴宫泛太平洋酒店');
      // The gate tower at the west end, its roof over the podium.
      const west = F.at(u0, 0)[0] < F.at(u1, 0)[0] ? u0 : u1, sgn = west === u0 ? 1 : -1;
      placeBox(F, [...[west + sgn * 4, west + sgn * 12].sort((p, q) => p - q), w0 + 4.5, w0 + 11], 12.5, { s: STYLE.GARDEN, n: nameIndex('吴宫') }, 5);
      // The hotel's blocks, a row behind the podium, a second row behind that.
      const span = u1 - u0;
      for (const [a, b, c, d, h] of [[0.12, 0.4, 12.5, 24, 14], [0.44, 0.7, 12.5, 24, 17], [0.74, 0.97, 12.5, 24, 14], [0.2, 0.5, 27, 38, 11], [0.56, 0.88, 27, 38, 11]]) {
        civicBox(F, [u0 + span * a, u0 + span * b, w0 + c, w0 + d], h, CIVIC_LOOK.WHITE, null, d - c > (b - a) * span ? ROOF.GABLE : ROOF.HIP);
      }
      for (let u = u0 + 6; u < u1 - 4; u += 9) tree(F, u, w0 + 5.2, 0.6, TREE.OSMANTHUS);
      stats.push(`吴宫 ${cleared} 栋清掉`);
    }
  }
  // ----- 公厕 (ISSUES B64): the public toilets OSM has in the old town (data/amenities.json), each looked at on 百度全景. -----
  // Two looks: the new 苏式 ones (2017-20; 学士街, 百步街, 十全街: white walls, grey plinth, small tiled hoods over the
  // door and windows, a brown plaque, a tiled gable roof, art-style.html publicToilet) and the older whitewashed huts
  // on the lanes (曹胡徐巷, 悬桥巷, 大新巷, 东北街: peeling whitewash, a cement plinth, two doorways, a low tiled roof).
  // Each stands at the nearest street to where it really is, its door to it; slid along up to 18 m to where it
  // clears the fewest houses (never a named one, a temple, a garden). Not in the gardens or the parks (they're
  // inside), nor more than 20 m off a street in reality (in a courtyard).
  {
    const OLD = new Set(['n6417883351', 'n6419194162', 'n11736761301', 'n4655276789', 'n13721155274', 'n6419193607', 'n9107464708', 'n9107484025']);
    // 观前街's is the ground floor of a two-storey house with a moon gate, 钮家巷's a block in a grey brick screen,
    // 洙泗巷's in a row of houses: not these two looks (B64).
    const SKIP = new Set(['n6780271314', 'n6419194366', 'n11736761302']);
    const SIZE = { new: { hl: 3.2, hw: 1.9, h: 3.2, lm: CIVIC_LOOK.TOILET }, old: { hl: 2.5, hw: 1.7, h: 2.9, lm: CIVIC_LOOK.TOILET_OLD } };
    const phi = (core.meta.origin.lat * Math.PI) / 180;
    const mLat = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi), mLon = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
    const gardens = core.green.filter((g) => g.n != null).map((g) => unflat(g.p));
    const realStreets = core.roads.filter((r) => r.k <= 3);
    const offStreet = (x, y) => {
      let d = Infinity;
      for (const r of realStreets) for (let j = 0; j + 3 < r.p.length; j += 2) d = Math.min(d, closestOnSegment(x, y, ...r.p.slice(j, j + 4))[2] - r.w / 2);
      return d;
    };
    const segsCross = (a, b, c, d) => {
      const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
      return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
    };
    const touch = (A, B) => A.some((p) => pointInRing(p, B)) || B.some((p) => pointInRing(p, A)) || A.some((p, i) => B.some((q, j) => segsCross(p, A[(i + 1) % A.length], q, B[(j + 1) % B.length])));
    const placed = [];
    let skipped = 0;
    const amenities = JSON.parse(readFileSync('data/amenities.json', 'utf8')).items.filter((e) => e.kind === 'toilets');
    // The ones the grid sweep found that OSM hasn't, by real point (B120): 石匠弄's by the 官太尉桥 bridge, white under a
    // tiled gable with a hood over the door (全景 2019-04 石匠弄 #3).
    const SWEEP_TOILETS = [{ id: 'sweep-石匠弄', rx: 975, ry: -186 }];
    for (const e of [...amenities, ...SWEEP_TOILETS]) {
      const rx = e.rx ?? (e.lon - core.meta.origin.lon) * mLon, ry = e.ry ?? (e.lat - core.meta.origin.lat) * mLat;
      if (SKIP.has(e.id) || gardens.some((R) => pointInRing([rx, ry], R)) || offStreet(rx, ry) > 20) { skipped++; continue; }
      const [x, y] = fromReal(rx, ry);
      if (!pointInRing([rx, ry], moatRing) || placed.some((q) => Math.hypot(q.rx - rx, q.ry - ry) < 30)) { skipped++; continue; }
      // The nearest street's edge (any carriageway, not a bridge or the cutting under 人民路).
      let N = null;
      for (const r of kept) {
        if (r.k > 3 || r.b || r.u) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4);
          const [px, py, d] = closestOnSegment(x, y, ax, ay, bx, by);
          const reach = r.w / 2 + frontOf(r);
          if (N && d - reach >= N.gap) continue;
          const L = Math.hypot(bx - ax, by - ay) || 1;
          N = { x: px, y: py, gap: d - reach, ux: (bx - ax) / L, uy: (by - ay) / L, reach, name: nameOf(r.n) };
        }
      }
      if (!N) { skipped++; continue; }
      const S = OLD.has(e.id) ? SIZE.old : SIZE.new;
      // +w from the street toward where the toilet really is; where that side is all water or garden, across the street.
      const toward = frame(N.x, N.y, N.ux, N.uy, x + (x === N.x && y === N.y ? -N.uy : 0), y + (x === N.x && y === N.y ? N.ux : 0));
      const w0 = N.reach + 0.4;
      let best = null;
      for (let k = 0; k <= 49; k++) {
        if (k === 25 && best) break;
        const F = k < 25 ? toward : frame(N.x, N.y, -toward.ux, -toward.uy);
        const su = (k % 2 ? 1 : -1) * Math.ceil((k % 25) / 2) * 1.5;
        const p = rectRing(F, su - S.hl, su + S.hl, w0, w0 + 2 * S.hw);
        const R = unflat(p);
        const why = (t) => { if (process.env.WC_DEBUG === e.id) log(`  ${e.id} su ${su}: ${t}`); };
        if (intrusion(p).d > STREET_TOL) { why('street'); continue; }
        if (waterPolys.some((wp) => touch(R, unflat(wp.p)))) { why('water'); continue; }
        if (civicSites.some((c) => touch(R, unflat(c)))) { why('site'); continue; }
        const w = frontage.walls;
        let wall = false;
        for (let i = 0; i + 4 < w.length && !wall; i += 5) wall = R.some((q, j) => segsCross([w[i], w[i + 1]], [w[i + 2], w[i + 3]], q, R[(j + 1) % 4]));
        if (wall) { why('wall'); continue; }
        let cost = Math.abs(su) * 2, ok = true;
        const hits = [];
        for (const b of outBuildings) {
          if (b.gone || !touch(R, unflat(b.p))) continue;
          if (b === station || b.civic || b.n != null || KEEP.has(b.s) || b.s === STYLE.TEMPLE) { why(`building ${nameOf(b.n)} ${b.s}`); ok = false; break; }
          cost += Math.abs(signedArea(unflat(b.p)));
          hits.push(b);
        }
        if (!ok) continue;
        for (const hs of outHouses) {
          if (hs.gone || !touch(R, unflat(boxRing(hs[0], hs[1], hs[2], hs[3], hs[4])))) continue;
          cost += 4 * hs[3] * hs[4];
          hits.push(hs);
        }
        if (!best || cost < best.cost) best = { cost, p, su, hits, F };
      }
      if (!best) { log(`[mini] 公厕 ${e.id} 在 ${N.name || '无名路'} 边放不下`); skipped++; continue; }
      for (const b of best.hits) b.gone = true;
      const F = best.F;
      addBuilding({ p: best.p, h: S.h, ns: 1, civic: true, s: STYLE.CIVIC, lm: S.lm, lmf: 0, g: roofOf(F, best.su - S.hl, best.su + S.hl, w0, w0 + 2 * S.hw, ROOF.GABLE) });
      civicSites.push(best.p);
      // A metre clear in front of the door, and round it.
      civicKeepOut.push(rectRing(F, best.su - S.hl - 0.8, best.su + S.hl + 0.8, w0 - 1.2, w0 + 2 * S.hw + 0.8));
      placed.push({ rx, ry, id: e.id, street: N.name, cleared: best.hits.length, old: S === SIZE.old });
    }
    stats.push(`公厕 ${placed.length} 座（老式 ${placed.filter((q) => q.old).length}，清掉 ${placed.reduce((n, q) => n + q.cleared, 0)} 栋；${skipped} 处不放）`);
  }
  // 仁恒仓街's two old buildings, kept through the rebuilding (ISSUES R43; 网易 2023-10: 民国时期的故居花园和晚清的凤凰厅):
  // 故居花园, the 民国 house at 仓街 1号 by 干将路, a gallery now, two storeys of grey brick with red-brick arches under
  // a hipped roof among a few trees, in the square's corner on 仓街; 凤凰厅, the late-Qing carved hall, on the north side
  // past 码头广场 where the walk goes on toward 耦园 (效果图解读, 知乎): whitewashed under a 歇山 roof. Their real places
  // weren't found on the satellite; the frame is the quarter's own (renhengAt), shrunk as the map is.
  if (renhengAt) {
    const o = renhengAt(0, 0), e = renhengAt(10, 0), k = Math.hypot(e[0] - o[0], e[1] - o[1]) / 10;
    const F = frame(o[0], o[1], (e[0] - o[0]) / (10 * k), (e[1] - o[1]) / (10 * k));
    const box = (u0, u1, v0, v1) => [u0 * k, u1 * k, v0 * k, v1 * k];
    const villa = civicBox(F, box(21, 37, -1, 13), 9, CIVIC_LOOK.COLONIAL, '故居花园', ROOF.HIP, {}, false, 3);
    if (villa) {
      civicKeepOut.push(rectRing(F, ...box(19, 39, -3, 15)));
      for (const [u, v] of [[19, 16], [39, 15], [40, -2]]) tree(F, u * k, v * k, 0.8, TREE.OSMANTHUS);
    }
    const v0 = renhengAt.laneV('塔巷', 193) + 6, v1 = renhengAt.laneV(null, 193) - 6;
    const hall = civicBox(F, box(187, 199, v0, Math.min(v1, v0 + 12)), 8, CIVIC_LOOK.WHITE, '凤凰厅', ROOF.HIP_GABLE, {}, false, 3);
    if (hall) civicKeepOut.push(rectRing(F, ...box(186, 200, v0 - 1, Math.min(v1, v0 + 12) + 1)));
    stats.push(`仁恒仓街老房子: 故居花园${villa ? '' : '放不下'}、凤凰厅${hall ? '' : '放不下'}`);
  }
  // ----- 补做的地标（二）(ISSUES B78; the user, 10-18: all the rest of B59's list) -----
  // Churches, 城隍庙, 全晋会馆 and 评弹博物馆, 巡抚衙门, 苏州中学, the museums on 人民路 and 西北街. Where OSM has the real
  // buildings' outlines (the churches, 全晋会馆's halls, 苏州中学) they are carried over through the warp, each cleared
  // round, shrunk about its middle while it reaches onto a street; where it has only a point or a site, the place is
  // laid out from the street it fronts, as 百度全景 shows it (2014-22).
  {
    /** wallAlong, without the pieces that would stand on a street or its pavement (a site's edge can run across one). */
    const wallSafe = (...args) => {
      const before = frontage.walls.length;
      wallAlong(...args);
      const w = frontage.walls;
      for (let i = w.length - 5; i >= before; i -= 5) if (intrusion([w[i], w[i + 1], w[i + 2], w[i + 3]]).d > STREET_TOL) w.splice(i, 5);
    };
    const L2 = { CHURCH_GREY: 10, CHURCH_PINK: 11, CHURCH_RED: 12, TOWER: 13, SILK: 14, RED_BRICK: 15 };
    const coreB = (name) => core.buildings.find((b) => core.names[b.n] === name);
    const scaleRing = (ring, k) => { const [cx, cy] = ringCentre(ring); return ring.map((v, i) => r1(i % 2 ? cy + (v - cy) * k : cx + (v - cx) * k)); };
    const rectOfBox = (o, grow = 0) => { const c = Math.cos(o.ang), s = Math.sin(o.ang), hl = o.hl + grow, hw = o.hw + grow; return [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].flatMap(([u, v]) => [o.cx + u * c - v * s, o.cy + u * s + v * c]).map(r1); };
    const touchesCivic = (ring, group) => { const R = unflat(ring); return outBuildings.some((q) => q.civic && !q.gone && (!group || q.grp !== group) && (unflat(q.p).some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, unflat(q.p))))); };
    /**
     * A compound's real buildings ([name, extra, roof, h] each) carried over together at one scale about their middle,
     * keeping their real layout (the warp crushes small ones unevenly): moved off the streets as a whole as little as
     * will do — within 3 m, else 6, else 12 — and within that the largest of SCALES at which none reaches onto a street
     * or another landmark. Cleared round. (B152: the scale had been tried first and the offset after, so a group went
     * 12 m off its place sooner than a size smaller: 全晋会馆 stood 10 m west, on 中张家巷's houses.)
     * `anchor`: the member the group is laid about (its gate on the street) in place of the middle, so it keeps its place
     * best; `optional`: members dropped where they alone keep the group from fitting (a back office on a cross lane).
     */
    const SCALES = [0.62, 0.56, 0.5, 0.45, 0.4, 0.35];
    const OFFSET_TIERS = [3, 6, 12];
    const fromCoreGroup = (list, grp, { anchor = null, optional = [] } = {}) => {
      const items = list.map(([name, extra, roof, h]) => ({ name, extra, roof, h, b: coreB(name), opt: optional.includes(name) })).filter((it) => it.b);
      if (!items.length) return 0;
      const cs = items.map((it) => ringCentre(it.b.p));
      const ai = anchor ? items.findIndex((it) => it.name === anchor) : -1;
      const cx = ai >= 0 ? cs[ai][0] : cs.reduce((a, c) => a + c[0], 0) / cs.length, cy = ai >= 0 ? cs[ai][1] : cs.reduce((a, c) => a + c[1], 0) / cs.length;
      const [mx, my] = warp(cx, cy);
      const boxes0 = items.map((it) => orientedBox(unflat(it.b.p)));
      // Offsets tried nearest first: a grid out to 12 m.
      const offsets = [];
      for (let ix = -8; ix <= 8; ix++) for (let iy = -8; iy <= 8; iy++) offsets.push([ix * 1.5, iy * 1.5]);
      offsets.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
      const bad = ({ ring }) => intrusion(ring).d > STREET_TOL || touchesCivic(ring, grp);
      let lo = -1;
      for (const tier of OFFSET_TIERS) {
        const mine = offsets.filter((o) => Math.hypot(...o) > lo + 1e-6 && Math.hypot(...o) <= tier + 1e-6);
        lo = tier;
        for (const k of SCALES) for (const [dx, dy] of mine) {
          const os = boxes0.map((o) => ({ ...o, cx: mx + dx + (o.cx - cx) * k, cy: my + dy + (o.cy - cy) * k, hl: o.hl * k, hw: o.hw * k }));
          const rings = os.map((o, i) => ({ o, ring: rectOfBox(o), it: items[i] }));
          if (rings.some((r) => !r.it.opt && bad(r))) continue;
          const placed = rings.filter((r) => !r.it.opt || !bad(r));
          placed.forEach(({ o, ring, it }) => {
            clearSite(rectOfBox(o, 0.8));
            const rec = { p: ring, h: it.h ?? it.b.h, ns: 1, civic: true, n: nameIndex(it.name), grp, ...it.extra };
            if (it.roof !== undefined) rec.g = [r1(o.cx), r1(o.cy), Math.round(o.ang * 1000) / 1000, r2(o.hl), r2(o.hw), it.roof];
            addBuilding(rec);
          });
          const dropped = rings.filter((r) => !placed.includes(r)).map((r) => r.it.name);
          if (dropped.length) stats.push(`${grp} 放下时去掉 ${dropped.join('、')}`);
          stats.push(`${grp}：缩到 ${k}，挪 ${Math.hypot(dx, dy).toFixed(1)} m`);
          return { n: placed.length, k, recs: outBuildings.slice(-placed.length), boxes: placed.map((r) => r.o) };
        }
      }
      stats.push(`${grp} 放不下`);
      return 0;
    };
    const NEAR_OFFSETS = [];
    for (let ix = -6; ix <= 6; ix++) for (let iy = -6; iy <= 6; iy++) NEAR_OFFSETS.push([ix * 1.5, iy * 1.5]);
    NEAR_OFFSETS.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
    /** A box (u0..u1 × w0..w1 in F) put down at the nearest offset, then smaller, where it keeps off streets and landmarks. */
    const fitBlock = (F, [u0, u1, w0, w1], h, extra, roof) => {
      const [bcx, bcy] = F.at((u0 + u1) / 2, (w0 + w1) / 2);
      for (const k of [1, 0.85, 0.7, 0.55]) {
        for (const [dx, dy] of NEAR_OFFSETS) {
          const o = { cx: bcx + dx, cy: bcy + dy, ang: F.ang, hl: ((u1 - u0) / 2) * k, hw: ((w1 - w0) / 2) * k };
          const ring = rectOfBox(o);
          if (intrusion(ring).d > STREET_TOL || touchesCivic(ring)) continue;
          const rec = { p: ring, h, ns: 1, civic: true, ...extra };
          if (roof !== undefined) rec.g = o.hl >= o.hw ? [r1(o.cx), r1(o.cy), Math.round(o.ang * 1000) / 1000, r2(o.hl), r2(o.hw), roof] : [r1(o.cx), r1(o.cy), Math.round((o.ang + Math.PI / 2) * 1000) / 1000, r2(o.hw), r2(o.hl), roof];
          addBuilding(rec);
          return rec;
        }
      }
      return null;
    };
    /** A frame on the street nearest a real point: u along the street, w away from it toward the place; w0 its reach. */
    const streetFrame = (street, realX, realY) => {
      const [mx, my] = warp(realX, realY);
      const R = nearestOn(street, mx, my);
      if (!R) return null;
      const F = frame(R.x, R.y, R.ux, R.uy, mx, my);
      F.w0 = R.reach + 0.4;
      return F;
    };
    /** The edge of a ring nearest a point (index), for a church's front. */
    const edgeNear = (ring, x, y) => { let best = 0, bd = Infinity; const n = ring.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n, d = Math.hypot((ring[2 * i] + ring[2 * j]) / 2 - x, (ring[2 * i + 1] + ring[2 * j + 1]) / 2 - y); if (d < bd) { bd = d; best = i; } } return best; };
    const lookToward = (street, b) => { const [cx, cy] = ringCentre(b.p); const R = nearestOn(street, cx, cy); return R ? edgeNear(b.p, R.x, R.y) : 0; };
    /** A bell tower at the corner of a church nearest its street: `side` m square, `h` high, walls `wall` (0 grey, 1 pink, 2 red). */
    const towerAt = (church, street, side, h, wall) => {
      const { o } = church, c = Math.cos(o.ang), s = Math.sin(o.ang);
      const R = nearestOn(street, o.cx, o.cy);
      let best = null;
      for (const [su, sv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const u = su * (o.hl - side / 2), v = sv * (o.hw - side / 2), x = o.cx + u * c - v * s, y = o.cy + u * s + v * c;
        const d = R ? Math.hypot(x - R.x, y - R.y) : 0;
        if (!best || d < best.d) best = { x, y, d };
      }
      const t = { cx: best.x, cy: best.y, ang: o.ang, hl: side / 2, hw: side / 2 };
      addBuilding({ p: rectOfBox(t), h, ns: 1, civic: true, s: STYLE.CIVIC, lm: L2.TOWER, lmf: wall });
    };
    const done = [];

    // Churches (OSM outlines; 百度全景): 乐群社会堂 on 宫巷 (2019-04) pink-buff render, pointed windows, a square bell
    // tower on the corner with a red cross; 圣约翰堂 on 十梓街 (2019-04) grey brick with red-brick trim, a corner tower;
    // 使徒堂 on 养育巷 (2022-09) grey brick behind the camphors; 救世堂 off 养育巷 (2017-05) red brick, a gabled front;
    // 天主堂 off 大新巷 (2014-05) behind its iron gate, grey brick, a front tower.
    // (Each its own wall height, B152: 救世堂's eaves some 7 m up, two storeys of red brick, 百度全景 2020-03.)
    for (const [name, look, street, tower, h] of [
      ['苏州圣约翰堂', L2.CHURCH_GREY, '十梓街', [4.6, 18, 0], 9],
      ['使徒堂', L2.CHURCH_GREY, '养育巷', null, 9], ['救世堂', L2.CHURCH_RED, '养育巷', null, 7], ['天主堂', L2.CHURCH_GREY, '大新巷', [4.2, 16, 0], 9],
    ]) {
      const g = fromCoreGroup([[name, { s: STYLE.CIVIC, lm: look }, ROOF.GABLE, h]], name);
      if (!g) continue;
      const ch = { rec: g.recs[0], o: g.boxes[0] };
      ch.rec.lmf = lookToward(street, ch.rec);
      if (tower && Math.min(ch.o.hl, ch.o.hw) > tower[0]) towerAt(ch, street, ...tower);
      done.push(name);
    }
    // 乐群社会堂 (宫巷基督教堂, 宫巷 × 莲目巷; 百度全景 2019-04, E6 宫巷 17, 莲目巷 8; B152): set back some 5 m behind a fence
    // of pink brick piers and iron railings with shrubs; pink render, two tall storeys, its gable to 宫巷 with a big arched
    // window and a red cross, its eaves along 莲目巷; a square tower of four levels either side of the front, flat-topped,
    // no spire. North of it a two-storey pink shop (宫巷 18), which the table builds: OSM's outline reached over it, and the
    // spired tower the map put on its corner stood there.
    {
      const [gx, gy] = warp(225, -95), R = nearestOn('宫巷', gx, gy);
      if (R) {
        const G = frame(R.x, R.y, R.ux, R.uy, R.x + 30, R.y), W0 = R.reach;
        // 莲目巷's pavement back, along 宫巷 (u runs south): the church's south side.
        let uS = null;
        for (let u = -20; u < 25 && uS == null; u += 0.25) { const [x, y] = G.at(u, W0 + 7), J = nearestOn('莲目巷', x, y); if (J && J.d < J.reach + 0.3) uS = u - 0.3; }
        // (二级清单宫巷 12-09, B245; church_2019_front_h79_up, _SW_h50: the two towers stand forward of the gable and
        // above it, the gable between them. The front takes the row up to the pink shop's south wall (宫巷 18, which
        // the real one stands against), 12.9 m; the towers 3.3 m square stand 1.2 m before the gable's wall (past the
        // 0.5 m its roof's end reaches out), 13.5 m (four storeys, frontage-check's 3.4 + 3 m); the roof's ridge runs
        // back from 宫巷 whatever the box's sides (山墙朝街 on 宫巷, 檐口顺街 on 莲目巷), its eaves inside the towers.)
        if (uS != null) {
          const UN = uS - 12.9, TW = 3.3, FT = W0 + 4.2, FB = W0 + 5.4, BK = W0 + 16;
          clearSite(rectRing(G, UN - 0.2, uS, W0 + 0.2, BK + 0.4));
          const body = placeBox(G, [UN, uS, FB, BK], 7.5, { s: STYLE.CIVIC, lm: L2.CHURCH_PINK, n: nameIndex('宫巷基督教堂') }, ROOF.GABLE, false);
          if (body) {
            const [gx0, gy0] = G.at((UN + uS) / 2, (FB + BK) / 2);
            body.g = [r1(gx0), r1(gy0), r3(G.ang + Math.PI / 2), r2((BK - FB) / 2), r2((uS - UN) / 2), ROOF.GABLE];
            body.lmf = lookToward('宫巷', body);
            for (const [u0, u1] of [[UN, UN + TW], [uS - TW, uS]]) {
              const t = { cx: 0, cy: 0, ang: G.ang, hl: (u1 - u0) / 2, hw: TW / 2 };
              [t.cx, t.cy] = G.at((u0 + u1) / 2, FT + TW / 2);
              addBuilding({ p: rectOfBox(t), h: 13.5, ns: 1, civic: true, s: STYLE.CIVIC, lm: L2.TOWER, lmf: 1, tf: 1 });
            }
            civicKeepOut.push(rectRing(G, UN, uS, W0 + 0.2, FT - 0.2));
            done.push('宫巷基督教堂');
          }
        }
      }
    }

    // 全晋会馆 (中国昆曲博物馆, 中张家巷 14 号; OSM halls, Commons): the gate (头门) on the lane with its two drum towers, the
    // inner gate (仪门), the stage (戏台) facing the great hall (灵鹫寺大殿) across the court, galleries down both sides,
    // 楠木厅 and 桂花厅 to the west, the museum's office behind.
    {
      const g = fromCoreGroup([
        ['头门', { s: STYLE.GARDEN }, ROOF.HIP_GABLE, 7], ['西鼓吹楼', { s: STYLE.GARDEN }, ROOF.HIP_GABLE, 6.5], ['东鼓吹楼', { s: STYLE.GARDEN }, ROOF.HIP_GABLE, 6.5],
        ['仪门', { s: STYLE.GARDEN }, ROOF.HIP_GABLE, 6.5], ['全晋会馆戏台', { s: STYLE.PAVILION }, ROOF.DOUBLE_HIP_GABLE, 7.5], ['原灵鹫寺大殿', { s: STYLE.TEMPLE }, ROOF.DOUBLE_HIP_GABLE, 10],
        ['西庑廊', { s: STYLE.GARDEN }, ROOF.GABLE, 4], ['东庑廊', { s: STYLE.GARDEN }, ROOF.GABLE, 4], ['楠木厅', { s: STYLE.GARDEN }, ROOF.HIP_GABLE, 7],
        ['桂花厅', { s: STYLE.GARDEN }, ROOF.HIP_GABLE, 6.5], ['苏州戏曲博物馆办公楼', { s: STYLE.GARDEN }, ROOF.GABLE, 7],
      ], 'qj', { anchor: '头门', optional: ['苏州戏曲博物馆办公楼'] });
      if (g) done.push(`全晋会馆 ${g.n} 座（缩到 ${g.k}）`);
    }

    // 苏州中学 (人民路 699 号, 书院巷 2016-02; OSM): the two 红楼 (1930s, red brick under hipped roofs), the two white
    // 紫阳楼 behind them, the gate 智德之门.
    {
      const g = fromCoreGroup([['西红楼', { s: STYLE.CIVIC, lm: L2.RED_BRICK }, ROOF.HIP, 8], ['东红楼', { s: STYLE.CIVIC, lm: L2.RED_BRICK }, ROOF.HIP, 8], ['西紫阳楼', { s: STYLE.CIVIC, lm: CIVIC_LOOK.WHITE }, ROOF.HIP, 14], ['东紫阳楼', { s: STYLE.CIVIC, lm: CIVIC_LOOK.WHITE }, ROOF.HIP, 14], ['智德之门', { s: STYLE.CIVIC, lm: CIVIC_LOOK.WHITE }, ROOF.HIP_GABLE, 6]], 'szzx');
      if (g) done.push(`苏州中学 ${g.n} 座（缩到 ${g.k}）`);
    }

    // Laid out from the street. `bx(F, u0, u1, d0, d1)`: a box u0..u1 along the street, d0..d1 back from its reach.
    const bx = (F, u0, u1, d0, d1) => [u0, u1, F.w0 + d0, F.w0 + d1];
    const site = (F, u0, u1, d0, d1) => clearSite(rectRing(F, u0, u1, F.w0 - 0.2, F.w0 + d1));

    // 城隍庙 (景德路 94 号; 百度全景 2022-01 at the gate, 2017-05 on 无名5, Commons; B152). The compact map squeezes the
    // block 43 m wide into 11 and stretches it north, and the temple goes with it: narrow and deep, its east side along
    // 无名5 behind the lane's yellow wall (the 现实表's 矮墙 rows, SWEEP_FINDS' lowwall in temple yellow), the halls'
    // eaves at the wall's tiles but none on the lane. The gate (头门) on 景德路: two storeys under double eaves, its yellow
    // front a dark doorway between two lattice windows (C5 景德路 27, 9 m); a court with two ginkgos; the 工字殿; a
    // narrower court; the rear hall (寝宫); a yellow wall down the west side, laid once 河沿下塘's houses are up. The old
    // frame on 景德路 is still cleared as it was (its ground is the temple's and 河沿下塘's back yards).
    {
      const F = streetFrame('景德路', -537, 200);
      if (F) site(F, -15, 15, 0, 58);
      const [lx, ly] = warp(-524, 200), R = nearestOn('无名5', lx, ly);
      if (R) {
        // u north along the lane, w west away from it; W0 the lane's pavement back.
        const north = R.uy >= 0 ? 1 : -1, G = frame(R.x, R.y, R.ux * north, R.uy * north, R.x - 20, R.y), W0 = R.reach;
        // 景德路's pavement back, along the lane: the gate's front.
        let uF = null;
        // (From the lane's middle south till 景德路's pavement: from the far end it found the street's other side, gen 1.)
        for (let u = 0; u > -60 && uF == null; u -= 0.25) { const [x, y] = G.at(u, W0 + 6), J = nearestOn('景德路', x, y); if (J && J.d <= J.reach + 0.2) uF = u + 0.25 + 0.3; }
        if (uF != null) {
          clearSite(rectRing(G, uF - 0.5, uF + 92, W0 + 1, W0 + 13.5));
          const T = (u0, u1, w0, w1) => [uF + u0, uF + u1, W0 + w0, W0 + w1];
          // (Each 1.7 m or more behind the lane's pavement: the wall row's ground keeps a landmark only that far back.)
          const gate = placeBox(G, T(0, 6, 1.9, 10.9), 7.5, { s: STYLE.TEMPLE, n: nameIndex('城隍庙') }, ROOF.DOUBLE_HIP_GABLE);
          // (Its front: the edge facing 景德路, buildings.ts addTempleGateFront.)
          if (gate) gate.tg = 1 + edgeNear(gate.p, ...G.at(uF - 3, W0 + 6.4));
          const hall = placeBox(G, T(19, 33, 1.8, 12.4), 10.5, { s: STYLE.TEMPLE, n: nameIndex('工字殿') }, ROOF.DOUBLE_HIP_GABLE, false, 1.5);
          placeBox(G, T(7.5, 17.5, 9.8, 12.3), 4.8, { s: STYLE.TEMPLE }, ROOF.GABLE, true);
          placeBox(G, T(7.5, 17.5, 1.8, 3.9), 4.8, { s: STYLE.TEMPLE, n: nameIndex('东庑') }, ROOF.GABLE, true);
          const rear = placeBox(G, T(39, 49, 1.8, 11), 8.5, { s: STYLE.TEMPLE, n: nameIndex('寝宫') }, ROOF.HIP_GABLE, true, 1.5);
          for (const w of [4.6, 8.4]) tree(G, uF + 12.5, W0 + w, 1.2, TREE.GINKGO);
          tree(G, uF + 60, W0 + 5, 1.1, TREE.GINKGO);
          civicKeepOut.push(rectRing(G, uF + 6, uF + 19, W0 + 1, W0 + 12.5), rectRing(G, uF + 33, uF + 39, W0 + 1, W0 + 11.5), rectRing(G, uF + 49, uF + 92, W0 + 1, W0 + 9));
          // The west wall, once the lane-side houses of 河沿下塘 stand: each 2 m piece where no house is.
          templeLateWalls.push(() => {
            for (let u = uF + 6; u < uF + 90; u += 2) {
              for (const w of [W0 + 13, W0 + 11.5, W0 + 10, W0 + 9.4]) {
                const a = G.at(u, w), b = G.at(u + 2, w), m = G.at(u + 1, w);
                if ([a, b, m].some((pt) => outBuildings.some((q) => !q.gone && pointInRing(pt, unflat(q.p)))) || intrusion([...a, ...b, ...b, ...a]).d > STREET_TOL) continue;
                frontage.walls.push(...a.map(r1), ...b.map(r1), WALL_COLOR.yellow);
                break;
              }
            }
          });
          done.push(`城隍庙${gate && hall && rear ? '' : '（部分）'}`);
        } else done.push('城隍庙：找不到景德路的人行道');
      } else done.push('城隍庙：没有无名5');
    }

    // 江苏巡抚衙门旧址 (书院巷 north side; 百度全景 2022-09): a dark timber gate hall under a grey roof on the lane, its
    // lattice front behind columns, white walls either side; the great hall (大堂) behind a court.
    {
      const F = streetFrame('书院巷', -263, -1290);
      if (F) {
        site(F, -12, 12, 0, 30);
        wallSafe(F, -12, 12, F.w0 + 0.2, WALL_COLOR.white, [[-7.5, 7.5]]);
        const gate = placeBox(F, bx(F, -7, 7, 0.3, 7), 6.5, { s: STYLE.GARDEN, n: nameIndex('江苏巡抚衙门旧址') }, ROOF.HIP_GABLE, false, 3);
        placeBox(F, bx(F, -10, 10, 15, 26), 8, { s: STYLE.GARDEN, n: nameIndex('大堂') }, ROOF.HIP_GABLE, true, 3);
        civicKeepOut.push(rectRing(F, -8, 8, F.w0 + 7.5, F.w0 + 14.5));
        done.push(`巡抚衙门${gate ? '' : '（门放不下）'}`);
      }
    }

    // 评弹博物馆 (中张家巷, next door to 全晋会馆): a small 苏式 house, a gate on the lane, a hall behind. (One storey under
    // its tiles, red lattice doors behind columns, 百度全景 2016-03, F5 中张家巷 10: 4.4 m, B152.)
    {
      const F = streetFrame('中张家巷', 960, 372);
      if (F) {
        site(F, -8, 8, 0, 20);
        wallSafe(F, -8, 8, F.w0 + 0.2, WALL_COLOR.white, [[-3, 3]]);
        placeBox(F, bx(F, -3.5, 3.5, 0.3, 5), 4.4, { s: STYLE.GARDEN, n: nameIndex('评弹博物馆') }, ROOF.HIP_GABLE, true, 2);
        placeBox(F, bx(F, -7, 7, 9, 18), 7, { s: STYLE.GARDEN }, ROOF.HIP_GABLE, true, 2);
        done.push('评弹博物馆');
      }
    }

    // 苏州市工人文化宫 (人民路 east side north of 南门, reopened 2025; 百度全景 2022-09): white 苏式 blocks of two and three
    // storeys under grey hipped roofs, glass entrances, set back behind a paved forecourt.
    {
      const F = streetFrame('人民路', 25, -1815);
      if (F) {
        site(F, -22, 22, 0, 30);
        const main = fitBlock(F, bx(F, -12, 10, 9, 23), 13, { s: STYLE.CIVIC, lm: CIVIC_LOOK.WHITE, n: nameIndex('苏州市工人文化宫') }, ROOF.HIP_GABLE);
        fitBlock(F, bx(F, 12, 21, 5, 19), 9, { s: STYLE.CIVIC, lm: CIVIC_LOOK.WHITE }, ROOF.HIP);
        const court = rectRing(F, -12, 10, F.w0 + 0.2, F.w0 + 8.5);
        addPlaza({ p: court, pv: 1 });
        civicKeepOut.push(court);
        if (main && !pois.some((q) => nameOf(q.n) === '苏州市工人文化宫')) { const [px, py] = ringCentre(main.p); pois.push({ n: nameIndex('苏州市工人文化宫'), x: r1(px), y: r1(py), k: 'attraction' }); }
        done.push(`工人文化宫${main ? '' : '（放不下）'}`);
      }
    }

    // The museums from their OSM sites. 苏州公共文化中心 (美术馆, 校场桥路 2019-04): long white walls and white blocks of
    // two and three storeys under dark grey roofs, narrow dark window bands. 苏州丝绸博物馆 (人民路 2022-09): pale banded
    // stone, angular, two storeys and three. 苏州工艺美术博物馆 (西北街): an old house of white walls and grey roofs.
    const osmSite = (name) => {
      const e = raw.elements.find((q) => q.type === 'way' && q.tags?.name === name && q.geometry);
      return e ? warpFlat(e.geometry.flatMap((q) => [(q.lon - lon0) * M_LON, (q.lat - lat0) * M_LAT]), true, 3) : null;
    };
    for (const [name, street, blocks] of [
      ['苏州公共文化中心', '校场桥路', [[0.08, 0.92, 0.08, 0.3, 11, CIVIC_LOOK.WHITE, ROOF.GABLE], [0.08, 0.45, 0.42, 0.9, 14, CIVIC_LOOK.WHITE, ROOF.GABLE], [0.55, 0.92, 0.42, 0.9, 9, CIVIC_LOOK.WHITE, ROOF.HIP_GABLE]]],
      ['苏州丝绸博物馆', '人民路', [[0.1, 0.55, 0.12, 0.85, 12, L2.SILK], [0.6, 0.9, 0.2, 0.75, 8, L2.SILK]]],
      ['苏州工艺美术博物馆', '西北街', [[0.15, 0.85, 0.1, 0.3, 6, CIVIC_LOOK.WHITE, ROOF.HIP_GABLE], [0.1, 0.9, 0.45, 0.68, 7.5, CIVIC_LOOK.WHITE, ROOF.HIP_GABLE], [0.15, 0.85, 0.78, 0.95, 7, CIVIC_LOOK.WHITE, ROOF.HIP_GABLE]]],
    ]) {
      const ring = osmSite(name);
      if (!ring) { stats.push(`${name} 没有地块`); continue; }
      const [cx, cy] = ringCentre(ring);
      const R = nearestOn(street, cx, cy);
      if (!R) continue;
      const F = frame(R.x, R.y, R.ux, R.uy, cx, cy);
      let u0 = Infinity, u1 = -Infinity, w0 = Infinity, w1 = -Infinity;
      for (let i = 0; i < ring.length; i += 2) { const [u, w] = F.uw(ring[i], ring[i + 1]); u0 = Math.min(u0, u); u1 = Math.max(u1, u); w0 = Math.min(w0, w); w1 = Math.max(w1, w); }
      w0 = Math.max(w0, R.reach + 0.4);
      // (An end of the site along a cross street with a 现实表 is that table's first row, as the panorama has it: the site
      // steps back 12 m from it, the row's house and its depth — 苏州工艺美术博物馆's first block stood 0.8 m off 公管弄 on
      // 东 1426–1450's ground and the row's one-storey house could not go down, D3-公管弄 13, r9.)
      const cuts = [];
      for (const end of [0, 1]) {
        const ue = end ? u1 : u0, mids = [0.25, 0.5, 0.75].map((f) => F.at(ue, w0 + (w1 - w0) * f));
        const q = kept.find((q) => q.k <= 3 && !q.u && nameOf(q.n) && nameOf(q.n) !== street && FRONTAGE_TABLES.some(([, rd]) => rd === nameOf(q.n)) && mids.every(([x, y]) => roadArcAt(q.p, x, y).d < q.w / 2 + frontOf(q) + 4));
        if (q) { if (end) u1 -= 12; else u0 += 12; cuts.push(nameOf(q.n)); }
      }
      if (cuts.length) stats.push(`${name} 让出 ${cuts.join('、')} 的第一排 12 m`);
      if (w1 - w0 < 8 || u1 - u0 < 10) { stats.push(`${name} 地块太小`); continue; }
      clearSite(rectRing(F, u0, u1, w0 - 0.2, w1));
      let n = 0;
      blocks.forEach(([a, b, c, d, h, look, roof], i) => {
        // Each block as an oriented box, moved off and shrunk away from the lanes through the site.
        const pu0 = u0 + (u1 - u0) * a, pu1 = u0 + (u1 - u0) * b, pw0 = w0 + (w1 - w0) * c, pw1 = w0 + (w1 - w0) * d;
        const [bcx, bcy] = F.at((pu0 + pu1) / 2, (pw0 + pw1) / 2);
        const o0 = { cx: bcx, cy: bcy, ang: F.ang, hl: (pu1 - pu0) / 2, hw: (pw1 - pw0) / 2 };
        for (const k of [1, 0.85, 0.7, 0.55, 0.45]) {
          const o = { ...o0, hl: o0.hl * k, hw: o0.hw * k };
          let ring = rectOfBox(o);
          // Nearest offset (out to 9 m) where it keeps off the lanes through the site and the other blocks.
          for (const [dx, dy] of NEAR_OFFSETS) {
            const q = { ...o, cx: o0.cx + dx, cy: o0.cy + dy }, rq = rectOfBox(q);
            if (intrusion(rq).d <= STREET_TOL && !touchesCivic(rq)) { o.cx = q.cx; o.cy = q.cy; ring = rq; break; }
          }
          if (intrusion(ring).d > STREET_TOL || touchesCivic(ring)) { if (process.env.DBG === name) log(`[dbg] ${name} ${i} k${k} 压路 ${intrusion(ring).d.toFixed(1)} 碰 ${touchesCivic(ring)} at ${o.cx.toFixed(0)},${o.cy.toFixed(0)} ${o.hl.toFixed(0)}x${o.hw.toFixed(0)}`); continue; }
          const rec = { p: ring, h, ns: 1, civic: true, s: STYLE.CIVIC, lm: look, ...(i === 0 ? { n: nameIndex(name) } : {}) };
          if (roof !== undefined) rec.g = [r1(o.cx), r1(o.cy), Math.round(o.ang * 1000) / 1000, r2(Math.max(o.hl, o.hw)), r2(Math.min(o.hl, o.hw)), roof];
          if (o.hw > o.hl && rec.g) rec.g[2] = Math.round((o.ang + Math.PI / 2) * 1000) / 1000;
          addBuilding(rec);
          n++;
          break;
        }
      });
      wallSafe(F, u0 + 1, u1 - 1, w0 + 0.2, WALL_COLOR.white, [[(u0 + u1) / 2 - 4, (u0 + u1) / 2 + 4]]);
      done.push(`${name} ${n}/${blocks.length}`);
    }
    stats.push(`B78：${done.join('、')}`);
  }
  return { CIVIC_LOOK, ROOF, civic, civicTrees, civicKeepOut, templeLateWalls, civicSites, r3, nearestOn, frame,
    rectRing, KEEP, clearSite, placeBox, tree, lawn, tableFrameAt, streetFrameAt, stats };
}
