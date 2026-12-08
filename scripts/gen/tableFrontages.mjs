// 现实表 frontages: the tables' rows laid on the streets, the first two passes.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: kept, STREET_TOL, wetGround, keyOf, lap, FRONTAGE_TABLES, core, tableFrameAt, warp, nameOf, boxRing,
//   outBuildings, station, KEEP, outHouses, civicTrees, frontage, fillFronts, done, frontageRows, ringCentre, r2,
//   intrusion, log, rectRing
// Changes (what it changes itself; not what it hands to a function, nor a list's members): civicTrees, frontage, done
// Gives: onTableBridge, ringOnBridge, halfBlock, boxOf, byRow, joinAtBend, forecourts, shopDoors, forecourtsOn,
//   onCourts, fragRows, fragKept, stepsFloored, STEPS_FLOOR,
//   forecourtYields (kept on soFar: the parts after assign it)
import { frontOf } from '../lib/roadStandard.mjs';
import { BoxGrid, closestOnSegment, pointInRing, r1, unflat } from '../lib/geometry.mjs';
import { backByWater, rowDepth, waterProfile, waterRoom, readFrontageTable, realStreet, SIDES as FRONTAGE_SIDES, rowAlong } from '../lib/frontageTable.mjs';
import { cellBox } from '../lib/sweepCells.mjs';

export function tableFrontages(soFar) {
  const { kept, STREET_TOL, wetGround, keyOf, lap, FRONTAGE_TABLES, core, tableFrameAt, warp, nameOf, boxRing,
    outBuildings, station, KEEP, outHouses, civicTrees, frontage, fillFronts, done, frontageRows, ringCentre, r2,
    intrusion, log, rectRing } = soFar;
  // ----- 现实表 frontages (B3 11-07, docs/sweep.md) -----
  // A street's first row both sides as the panorama has it, docs/sweep/<cell>-<road>.tsv, built row by row where
  // frontage-check.mjs looks for it: the row's real ends 14 m off the real street's middle line, warped, along the
  // compact map's street nearest the row's middle (lib/frontageTable.mjs). Each row's ground is cleared out to its
  // first row (the street profiles' walk-ups, the infill houses, the quarters' rows; not the blocks above, nor
  // landmarks); then a 楼 row gets a house over all of it: 层数 its height, 屋顶 and 朝向 its roof and which way the
  // ridge runs, 沿街 shops open (so), shut behind shutters (cl), a garage's shutters (sh), a home's plain front (ns),
  // empty (vc), 墙 white (wt ww; 新 nw, 旧 od), bare brick (bk), white tiles over shops (a walk-up, ti), 退后m how far
  // back from the pavement. A 巷口 the compact map has no road for gets a yard of its paving; 树, 绿篱 and 矮墙 rows get
  // theirs with the street's finds below (frontageRows). The 政府 row is left as it is (sweep.md).
  // The bridges and their pavements, as the last word below (onBridge) clears houses off them: a table's house must
  // keep off them too, or it is built and then dropped (桃花坞大街's west end by 桃花桥, sweep-plan 第 5 步).
  const tableBridges = [];
  for (const q of kept) {
    if (q.k > 3 || !q.b || q.u || q.bx) continue;
    for (let j = 0; j + 3 < q.p.length; j += 2) tableBridges.push({ s: q.p.slice(j, j + 4), reach: q.w / 2 + frontOf(q) - 0.2, r: q });
  }
  // (By a grid of their boxes: every try of every table row's house asked every bridge in the town.)
  const bridgeGrid = new BoxGrid(20);
  for (const B of tableBridges) bridgeGrid.add(Math.min(B.s[0], B.s[2]) - B.reach, Math.min(B.s[1], B.s[3]) - B.reach, Math.max(B.s[0], B.s[2]) + B.reach, Math.max(B.s[1], B.s[3]) + B.reach, B);
  const onTableBridge = (x, y, tol = 0) => { for (const { s, reach } of bridgeGrid.near(x, y, 0)) if (reach - closestOnSegment(x, y, ...s)[2] > tol) return true; return false; };
  const ringOnBridge = (p) => unflat(p).some(([x, y], i, P) => { const [bx, by] = P[(i + 1) % P.length]; for (let k = 0; k < 6; k++) if (onTableBridge(x + ((bx - x) * k) / 6, y + ((by - y) * k) / 6, STREET_TOL)) return true; return false; });
  /** How far out from a street (frame F, its road `road`) its side of the block reaches between u0 and u1: where another
   * road's line is first as near as this one's, less that road's half width and pavement (the least over three points). */
  // (The ways' segments by a grid, built at the first call, after the lanes below have given way: each look had
  // gone through every way in the town.)
  let hbGrid = null, hbReach = 0;
  const halfBlock = (F, road, u0, u1, from) => {
    if (!hbGrid) {
      hbGrid = new BoxGrid(20);
      for (const q of kept) {
        if (q.u) continue;
        hbReach = Math.max(hbReach, q.w / 2 + frontOf(q));
        for (let i = 0; i + 3 < q.p.length; i += 2) hbGrid.add(Math.min(q.p[i], q.p[i + 2]), Math.min(q.p[i + 1], q.p[i + 3]), Math.max(q.p[i], q.p[i + 2]), Math.max(q.p[i + 1], q.p[i + 3]), { q, s: q.p.slice(i, i + 4) });
      }
    }
    let best = Infinity;
    for (const u of [u0 + 0.3, (u0 + u1) / 2, u1 - 0.3]) {
      for (let w = from; w < from + 14 && w < best; w += 0.5) {
        const [x, y] = F.at(u, w);
        // (Nor into the water behind: 悬桥巷's south houses had reached into the canal the squeeze put behind them, and
        // 干将路's halves into the river, invariants.mjs 楼压水面, T47.)
        let hit = !!wetGround.get(x, y);
        for (const { q, s } of hit ? [] : hbGrid.near(x, y, hbReach + Math.max(0, w - F.w0) + 1)) {
          if (keyOf(q) === road) continue;
          if (closestOnSegment(x, y, ...s)[2] - q.w / 2 - frontOf(q) < w - F.w0 + 0.01) { hit = true; break; }
        }
        if (hit) { best = Math.min(best, w); break; }
      }
    }
    return best;
  };
  // An unnamed lane running in a table's first row gives way (sweep-plan 第 5 步, B3 中街路's west side: a 6 m lane some
  // 13 m off its middle line in reality, the houses on the 5 m between; the compact map halves the distance, not the
  // widths, and the lane lay on the pavement's back). Its points by such a row move back far enough for the row at
  // its 退后m and the shallowest house, 3 m; what the lane then runs over is cleared.
  {
    const need = [];
    lap('现实表三遍（前两遍）');
    for (const [cell, road] of FRONTAGE_TABLES) {
      const { rows, errors } = readFrontageTable(`docs/sweep/${cell}-${road}.tsv`);
      const real = realStreet(core, road, { box: cellBox(cell) });
      if (errors.length || !real) continue;
      for (const r of rows) {
        if (r.类 !== '楼') continue;
        const [axis, side] = FRONTAGE_SIDES[r.侧];
        const F = tableFrameAt(road, ...real.realPoint(axis, side, (+r.x从 + +r.x到) / 2), rowAlong(warp, real.realPoint, axis, side, +r.x从, +r.x到));
        if (!F) continue;
        const [u0, u1] = [+r.x从, +r.x到].map((t) => F.uw(...warp(...real.realPoint(axis, side, t)))[0]).sort((p, q) => p - q);
        const front = F.w0 + Math.max(r.退后m === '' ? 0 : +r.退后m, 0.2);
        need.push({ road, F, u0, u1, front, w: front + 3 });
      }
    }
    let moved = 0, cleared = 0;
    /** All of the push along the row, less and less out to 15 m past its ends: no sharp jog where the moved stretch ends. */
    const fade = (u, n) => Math.max(0, Math.min(1, 1 - Math.max(n.u0 - u, u - n.u1, 0) / 15));
    for (const q of kept) {
      // (Or the old lane of the street's own name, a lower class than its main line, which the table has in front of
      // the row's houses: 廖家巷's old lane beside the new road, moved toward the street, in front of them.)
      const own = !!keyOf(q) && need.some((n) => n.road === keyOf(q)) && q.k > Math.min(...kept.filter((o) => keyOf(o) === keyOf(q) && !o.u).map((o) => o.k));
      if (q.u || q.b || (nameOf(q.n) && !own) || q.k < 2) continue;
      // (Every 3 m along it: its points are 15 m apart, and the lines between them had stayed on the row.)
      const P = [];
      unflat(q.p).forEach((pt, i, all) => {
        if (i) { const [ax, ay] = all[i - 1], k = Math.ceil(Math.hypot(pt[0] - ax, pt[1] - ay) / 3); for (let j = 1; j < k; j++) P.push([ax + ((pt[0] - ax) * j) / k, ay + ((pt[1] - ay) * j) / k]); }
        P.push([...pt]);
      });
      // (Pinned where another way runs through it, or where a higher-class way meets it: 胡厢使巷 and 潘儒巷 were pushed
      // off the points they shared with the lanes crossing them and the cars' network fell apart there; the push
      // fades to nothing 12 m from such a point.)
      const S = [0];
      for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
      const pinK = new Set();
      for (const o of kept) if (o !== q && !o.u) for (let j = 0; j < o.p.length; j += 2) if ((j > 0 && j < o.p.length - 2) || o.k < q.k) pinK.add(`${o.p[j]},${o.p[j + 1]}`);
      const pins = [];
      P.forEach((pt, i) => { if (pinK.has(`${pt[0]},${pt[1]}`)) pins.push(S[i]); });
      const held = (i) => (pins.length ? Math.min(1, Math.min(...pins.map((s) => Math.abs(S[i] - s))) / 12) : 1);
      let any = false;
      for (const [pi, pt] of P.entries()) {
        const hold = held(pi);
        if (hold <= 0) continue;
        let push = null;
        for (const n of need) {
          const [u, w] = n.F.uw(...pt);
          // (Points of the lane alongside the row, out to 15 m past its ends, on the row's side and within reach.)
          const reach = q.w / 2 + frontOf(q);
          if (own) {
            if (n.road !== keyOf(q) || u < n.u0 - 15 || u > n.u1 + 15) continue;
            // In front of the row's houses, where the table has it, when there is room there.
            const to = n.front - reach - 0.2;
            if (w > to && w < n.w + reach && to - q.w / 2 > n.F.w0 - 1.5) { const by = (to - w) * fade(u, n); if (!push || by < push.by) push = { by, n }; }
            continue;
          }
          if (u < n.u0 - 15 || u > n.u1 + 15 || w < n.F.w0 - 1 || w > n.w + reach + 6) continue;
          const by = (n.w + reach - w) * fade(u, n);
          if (by > 0 && (!push || by > push.by)) push = { by, n };
        }
        if (!push || Math.abs(push.by) > 8) continue;
        const { F } = push.n, by = push.by * hold, to = [pt[0] - F.uy * by, pt[1] + F.ux * by];
        // (Not onto another row's first row: 宝城桥街's west end, where two tabled streets meet.)
        const reach = q.w / 2 + frontOf(q);
        if (need.some((n) => n !== push.n && (() => { const [u, w] = n.F.uw(...to); return u > n.u0 - 1 && u < n.u1 + 1 && w > n.F.w0 - reach && w < n.w + reach; })())) continue;
        pt[0] = to[0]; pt[1] = to[1];
        any = true;
      }
      if (!any) continue;
      // (Lanes ending where one of its first or last points was carry their ends along.)
      const ends = [[q.p[0], q.p[1], P[0]], [q.p[q.p.length - 2], q.p[q.p.length - 1], P[P.length - 1]]];
      for (const o of kept) {
        if (o === q || o.u) continue;
        for (const k of [0, o.p.length - 2]) for (const [ex, ey, to] of ends) if (Math.hypot(o.p[k] - ex, o.p[k + 1] - ey) < 0.5) { o.p[k] = r1(to[0]); o.p[k + 1] = r1(to[1]); }
      }
      // (And lanes meeting it part way, at a point that moved.)
      const was = unflat(q.p);
      for (const o of kept) {
        if (o === q || o.u) continue;
        for (const k of [0, o.p.length - 2]) {
          const hit = was.findIndex(([x, y]) => Math.hypot(o.p[k] - x, o.p[k + 1] - y) < 0.5);
          if (hit < 0) continue;
          let best = null;
          for (const pt of P) { const d = Math.hypot(pt[0] - was[hit][0], pt[1] - was[hit][1]); if (!best || d < best.d) best = { d, pt }; }
          o.p[k] = r1(best.pt[0]); o.p[k + 1] = r1(best.pt[1]);
        }
      }
      q.p = P.map(([x, y]) => [r1(x), r1(y)]).flat();
      moved++;
      for (let i = 0; i + 1 < P.length; i++) {
        const [ax, ay] = P[i], [bx, by] = P[i + 1], L = Math.hypot(bx - ax, by - ay);
        if (L < 0.1) continue;
        const ring = boxRing((ax + bx) / 2, (ay + by) / 2, Math.atan2(by - ay, bx - ax), L / 2, q.w / 2 + 0.3).map(r1), R = unflat(ring);
        for (const o of outBuildings) {
          if (o.gone || o === station || KEEP.has(o.s) || o.lm || o.n != null) continue;
          const Q = unflat(o.p);
          if (Q.some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, Q))) { o.gone = true; cleared++; }
        }
        for (const h of outHouses) if (!h.gone && pointInRing([h[0], h[1]], R)) { h.gone = true; cleared++; }
        for (let i = civicTrees.length - 4; i >= 0; i -= 4) if (pointInRing([civicTrees[i], civicTrees[i + 1]], R)) { civicTrees.splice(i, 4); cleared++; }
        // (And the frontage walls it now runs over.)
        const onIt = (x0, y0, x1, y1) => [0, 0.5, 1].some((k) => pointInRing([x0 + (x1 - x0) * k, y0 + (y1 - y0) * k], R));
        for (let i = frontage.walls.length - 5; i >= 0; i -= 5) if (onIt(...frontage.walls.slice(i, i + 4))) { frontage.walls.splice(i, 5); cleared++; }
      }
    }
    if (moved) { fillFronts(); done.push(`现实表首排让路的小巷 ${moved} 条，清 ${cleared}`); }
  }
  // Two houses the table has wall to wall that the compact map's bend still leaves apart at the street front, as
  // frontage-check measures it (the later row's front ends in the earlier row's frame, MEET m): the end of one of
  // them follows the turn. Its end moves along its own street front up to 8 m — the whole end (a corner the
  // street turns round: 观巷 西11 runs on to the jog where 西12 begins, E5), or only its front corner or only its
  // back one, a party wall set square to neither street (碧凤坊 北19、20, 2 m apart at the front and touching at the
  // back across a 14° bend, E5) — the least move that closes it, off the streets and the bridges and clear of
  // every other house. A pitched roof only goes with a whole end, or a corner moved under 1.5 m: its box
  // lengthened alike.
  const MEET_AT_BEND = 1;
  /** A house's outline box [x0, y0, x1, y1], kept until its outline changes. */
  const boxes = new WeakMap();
  const boxOf = (q) => {
    let c = boxes.get(q);
    if (!c || c.p !== q.p) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i + 1 < q.p.length; i += 2) { x0 = Math.min(x0, q.p[i]); x1 = Math.max(x1, q.p[i]); y0 = Math.min(y0, q.p[i + 1]); y1 = Math.max(y1, q.p[i + 1]); }
      c = { p: q.p, bb: [x0, y0, x1, y1] };
      boxes.set(q, c);
    }
    return c.bb;
  };
  /** The table rows' houses by cell and row (b.tr has no cell: two cells' tables of one street share it), as they are built. */
  const byRow = new Map();
  const joinAtBend = (row, rows, cell, road, debugRow, note) => {
    const { r } = row;
    if (r.类 !== '楼') return;
    const lo = (x) => Math.min(+x.x从, +x.x到);
    const housesOf = (q) => (byRow.get(`${cell}:${road}:${q.line}`) ?? []).filter((b) => !b.gone);
    const ext = (R, H) => { let a = Infinity, b = -Infinity; for (const h of H) for (const pt of unflat(h.p)) { const u = R.F.uw(...pt)[0]; a = Math.min(a, u); b = Math.max(b, u); } return { a, b }; };
    const slitOf = (A, B) => {
      const ea = ext(A, housesOf(A.r)), eb = ext(B, housesOf(B.r));
      const ub = [B.F.at(eb.a, B.F.w0), B.F.at(eb.b, B.F.w0)].map((pt) => A.F.uw(...pt)[0]);
      return Math.max(Math.min(...ub) - ea.b, ea.a - Math.max(...ub));
    };
    for (const q of rows) {
      if (q === r || q.侧 !== r.侧 || q.类 !== '楼' || Math.abs((+q.退后m || 0) - (+r.退后m || 0)) >= 2) continue;
      if (![+q.x从, +q.x到].some((v) => [+r.x从, +r.x到].some((t) => Math.abs(v - t) <= 0.5))) continue;
      const other = frontageRows.find((x) => x.road === road && x.r === q);
      if (!other || !housesOf(q).length || !housesOf(r).length) continue;
      const [A, B] = lo(q) < lo(r) ? [other, row] : [row, other];
      const was = slitOf(A, B);
      if (was <= 1.5) continue;
      let best = null;
      for (const [R, N] of [[A, B], [B, A]]) {
        // (The house of R at the end facing N, in R's frame.)
        const mid = (() => { const e = ext(R, housesOf(N.r)); return (e.a + e.b) / 2; })();
        const own = ext(R, housesOf(R.r)), sg = mid > (own.a + own.b) / 2 ? 1 : -1;
        const key = (h) => { const e = ext(R, [h]); return sg > 0 ? e.b : -e.a; };
        const H = housesOf(R.r).sort((h1, h2) => key(h2) - key(h1))[0];
        const P = unflat(H.p), UW = P.map((pt) => R.F.uw(...pt)), endU = sg > 0 ? Math.max(...UW.map((x) => x[0])) : Math.min(...UW.map((x) => x[0]));
        const endIdx = UW.map((x, i) => i).filter((i) => Math.abs(UW[i][0] - endU) < 1.2 && UW.length === 4).sort((i, j) => UW[i][1] - UW[j][1]);
        if (endIdx.length !== 2) continue;
        // (The houses near enough to matter, once.)
        const [hx, hy] = ringCentre(H.p);
        const around = outBuildings.filter((o) => o !== H && !o.gone && Math.abs(o.p[0] - hx) < 60 && Math.abs(o.p[1] - hy) < 60).map((o) => unflat(o.p));
        for (const mode of ['whole', 'front', 'back']) {
          const moving = mode === 'whole' ? endIdx : mode === 'front' ? [endIdx[0]] : [endIdx[1]];
          for (let d = 0.25; d <= 8 + 1e-6; d += 0.25) {
            if (H.g && mode !== 'whole' && d > 1.5) break;
            const NP = P.map((pt, i) => (moving.includes(i) ? R.F.at(UW[i][0] + sg * d, UW[i][1]) : pt));
            const ring = NP.flat().map(r2);
            if (intrusion(ring).d > Math.max(STREET_TOL, intrusion(H.p).d + 0.01) || ringOnBridge(ring)) continue;
            // (The ground it gains clear of every other house: points of it pulled a tenth toward its middle.)
            const gained = mode === 'whole' ? [P[endIdx[0]], P[endIdx[1]], NP[endIdx[1]], NP[endIdx[0]]] : [P[moving[0]], NP[moving[0]], P[endIdx[mode === 'front' ? 1 : 0]]];
            const gc = gained.reduce((s, pt) => [s[0] + pt[0] / gained.length, s[1] + pt[1] / gained.length], [0, 0]);
            const probe = [gc, ...gained.map((pt) => [pt[0] + (gc[0] - pt[0]) * 0.1, pt[1] + (gc[1] - pt[1]) * 0.1])];
            for (let k = 0; k < gained.length; k++) { const p0 = probe[k + 1], p1 = probe[((k + 1) % gained.length) + 1]; probe.push([(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2]); }
            if (around.some((Q) => probe.some((pt) => pointInRing(pt, Q)))) break;
            const keep = H.p;
            H.p = ring;
            const now = slitOf(A, B);
            // (Still its own row's house as the check shares houses out: more of it along its row than along N's.)
            const span = (X) => { const e = ext(X, [H]); return Math.min(e.b, X.u1) - Math.max(e.a, X.u0); };
            const mineStill = span(R) > span(N);
            H.p = keep;
            if (!mineStill) break;
            if (now <= MEET_AT_BEND && (!best || d < best.d)) best = { H, ring, d, mode, R, sg, now };
            if (now <= MEET_AT_BEND) break;
          }
          if (best && best.H === H) break;
        }
      }
      if (debugRow || best) log(`[mini] ${road}:${r.line} 拐弯接 ${q.line}：空 ${was.toFixed(2)} → ${best ? `${best.R.r.line} ${best.mode} 挪 ${best.d} m，空 ${best.now.toFixed(2)}` : '接不上'}`);
      if (!best) continue;
      const { H, ring, d, R, sg } = best;
      H.p = ring;
      if (H.g) {
        const g = H.g.slice(), al = Math.abs(Math.cos(g[2]) * R.F.ux + Math.sin(g[2]) * R.F.uy) > 0.7;
        g[0] = r1(g[0] + (sg * d * R.F.ux) / 2); g[1] = r1(g[1] + (sg * d * R.F.uy) / 2);
        if (al) g[3] = r2(g[3] + d / 2); else g[4] = r2(g[4] + d / 2);
        H.g = g;
      }
      // (Infill houses on the ground it gains go.)
      const RR = unflat(ring);
      for (const h of outHouses) if (!h.gone && pointInRing([h[0], h[1]], RR)) h.gone = true;
      note('拐弯处跟着转');
    }
  };
  // Every 楼 row's forecourt, the ground between the pavement's back and its house set back 1.5 m or more: no other
  // row's house stands on it, whichever is built first. Where the compact map squeezes a corner, the cross street's
  // corner house had reached over it and stood right before the set-back house, whose street front then had no door
  // nor shop (人民路 东15 10 m back behind 张果老巷 南13's corner block, 干将西路 北25 behind 新春巷 东27; streetscape's
  // 「挡」, B146 → B147). A house that fits nowhere off them is laid out as before.
  const forecourts = [], shopDoors = [];
  for (const [cell, road] of FRONTAGE_TABLES) {
    const { rows, errors } = readFrontageTable(`docs/sweep/${cell}-${road}.tsv`);
    const real = realStreet(core, road, { box: cellBox(cell) });
    if (errors.length || !real) continue;
    for (const r of rows) {
      if (r.类 !== '楼' || r.退后m === '' || +r.退后m < 1.5) continue;
      const [axis, side] = FRONTAGE_SIDES[r.侧];
      const F = tableFrameAt(road, ...real.realPoint(axis, side, (+r.x从 + +r.x到) / 2), rowAlong(warp, real.realPoint, axis, side, +r.x从, +r.x到));
      if (!F) continue;
      const [u0, u1] = [+r.x从, +r.x到].map((t) => F.uw(...warp(...real.realPoint(axis, side, t)))[0]).sort((p, q) => p - q);
      if (u1 - u0 < 1.5) continue;
      const wr = waterRoom(waterProfile(F, u0, u1, (x, y) => !!wetGround.get(x, y)));
      const b = backByWater(+r.退后m, rowDepth(+r.层数 || 1, r.朝向 === '山墙朝街'), wr);
      if (!(b >= 1.5)) continue;
      const Q = unflat(rectRing(F, u0 + 0.3, u1 - 0.3, F.w0 + 0.3, F.w0 + b - 0.05));
      // (Its doorstep, the last 1.6 m before the house: a house of the same table that fits nowhere off the forecourt
      // still keeps off this, so the set-back house's front shows, streetscape's 「挡」 looking 1.5 m out. 敬文里 西51's
      // corner house, the compact map wrapping its row round the street's own corner, stood against 南36's front, B152.
      // Other tables' houses not: kept off every row's doorstep and the house's first 2 m, 30 houses moved and 9 rows
      // came out short, gen 3.)
      const S = unflat(rectRing(F, u0 + 0.3, u1 - 0.3, F.w0 + Math.max(0.3, b - 1.6), F.w0 + b + 0.5));
      const xs = [...Q, ...S].map((q) => q[0]), ys = [...Q, ...S].map((q) => q[1]);
      forecourts.push({ key: `${cell}:${road}:${r.line}`, Q, S, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
    }
    // (A shop's doorway on the pavement, a 店开 row set back under 1.5 m: a metre out from its front and half a metre
    // in. A row of another table the compact map squeezes under 1.5 m builds nothing over it, below, r9.)
    for (const r of rows) {
      if (r.类 !== '楼' || r.沿街 !== '店开' || (r.退后m !== '' && +r.退后m >= 1.5)) continue;
      const [axis, side] = FRONTAGE_SIDES[r.侧];
      const F = tableFrameAt(road, ...real.realPoint(axis, side, (+r.x从 + +r.x到) / 2), rowAlong(warp, real.realPoint, axis, side, +r.x从, +r.x到));
      if (!F) continue;
      const [u0, u1] = [+r.x从, +r.x到].map((t) => F.uw(...warp(...real.realPoint(axis, side, t)))[0]).sort((p, q) => p - q);
      if (u1 - u0 < 2.5) continue;
      const bk = Math.max(r.退后m === '' ? 0 : +r.退后m, 0.2);
      shopDoors.push({ key: `${cell}:${road}:${r.line}`, S: unflat(rectRing(F, u0 + 0.3, u1 - 0.3, F.w0 + bk - 1, F.w0 + bk + 0.5)) });
    }
  }
  let forecourtYields = 0;
  // (FORECOURTS=0: the forecourts are still gathered but no row keeps off them, to weigh B147's rule row by row
  // against a build with it, B149. The rows whose house then stands on another row's forecourt are logged.)
  const forecourtsOn = process.env.FORECOURTS !== '0';
  const onCourts = [], fragRows = [], fragKept = [], stepsFloored = [];
  // (The floor a house the doorsteps cut thin is deepened back to, in place, B156; STEPS_FLOOR=0 turns it off.)
  const STEPS_FLOOR = +(process.env.STEPS_FLOOR ?? 4);
  return { onTableBridge, ringOnBridge, halfBlock, boxOf, byRow, joinAtBend, forecourts, shopDoors, forecourtsOn,
    onCourts, fragRows, fragKept, stepsFloored, STEPS_FLOOR,
    get forecourtYields() { return forecourtYields; }, set forecourtYields(v) { forecourtYields = v; } };
}
