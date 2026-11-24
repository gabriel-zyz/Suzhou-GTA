// Courtyard walls and trees.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, frontageRows, lateYardWalls, civicTrees, log, kaimingFix, kept, earlyFinds, Raster, gridBounds,
//   outBuildings, outHouses, boxRing, streetBuildings, streetHouses, waterPolys, green, plazas, stopList,
//   gardenWalls, civicSites, inTownNew, frontage, street, soFar.lanterns
// Changes (what it changes itself; not what it hands to a function, nor a list's members): civicTrees, street,
//   lanterns
// Gives: yardWalls, yardCement, estateFix, fillTest, tableLampAt, kitTexts, fixRings, poles, sites, finds,
//   FIND_STRIDE, solid, openFront, blocked, wallLine, onFillAt (kept on soFar: the parts after assign it),
//   yardTrees (kept on soFar: the parts after assign it)
import { STYLE, TREE, TREE_STRIDE } from '../lib/streetscape.mjs';
import { APRON, STD, frontOf, walkOf } from '../lib/roadStandard.mjs';
import { closestOnSegment, farFromBox, farFromSeg, flatBox, hash01, pointInRing, r1, SKIP_PAD, unflat } from '../lib/geometry.mjs';
import { junctionFillRings } from '../lib/junctionFillRings.mjs';

export function yardWallsAndTrees(soFar) {
  const { lap, frontageRows, lateYardWalls, civicTrees, log, kaimingFix, kept, earlyFinds, Raster, gridBounds,
    outBuildings, outHouses, boxRing, streetBuildings, streetHouses, waterPolys, green, plazas, stopList, gardenWalls,
    civicSites, inTownNew, frontage, street } = soFar;
  lap('courtyard walls and trees');
  // ---------- courtyard walls and trees ----------
  // In the old town the houses stand along the lanes wall to wall, and where a
  // yard comes out to the lane it is closed by a whitewashed wall under grey
  // tiles (院墙): nowhere does open ground run up to a lane. Each lane, side
  // street and pedestrian street gets such walls along its frontage wherever no
  // house stands there but a house stands behind. Whatever open ground is left
  // inside the blocks is yards and gardens, so it gets trees.
  // (Not across a 现实表's lane mouth or junction: the estates' walls along their lanes (B109) are laid before the
  // tables are read, and ran on across 敬文里 北20, 皇宫后 8/12, 坝上巷 14 and five more mouths, frontage-check's
  // 「口子被院墙封住」. Each piece is cut where it passes through a 巷口/路口 row, from 2 m before the pavement's back to
  // 6 m behind it, as the check looks; B148.)
  const yardWalls = [];
  {
    const mouths = frontageRows.filter((q) => (q.r.类 === '巷口' || q.r.类 === '路口') && q.u1 - q.u0 > 0.5);
    let cut = 0;
    for (let i = 0; i + 3 < lateYardWalls.length; i += 4) {
      const [ax, ay, bx, by] = lateYardWalls.slice(i, i + 4), L = Math.hypot(bx - ax, by - ay);
      const near = mouths.filter((q) => [[ax, ay], [bx, by], [(ax + bx) / 2, (ay + by) / 2]].some(([x, y]) => { const [u, w] = q.F.uw(x, y); return u > q.u0 - L && u < q.u1 + L && w > q.F.w0 - 4 && w < q.F.w0 + 8; }));
      if (!near.length) { yardWalls.push(ax, ay, bx, by); continue; }
      const k = Math.max(1, Math.ceil(L / 0.25)), inMouth = (f) => { const x = ax + (bx - ax) * f, y = ay + (by - ay) * f; return near.some((q) => { const [u, w] = q.F.uw(x, y); return u >= q.u0 && u <= q.u1 && w >= q.F.w0 - 2 && w <= q.F.w0 + 6; }); };
      let start = null;
      for (let j = 0; j <= k; j++) {
        const f = j / k, open = !inMouth(f);
        if (open && start === null) start = f;
        if ((!open || j === k) && start !== null) {
          const end = open ? f : (j - 1) / k;
          if ((end - start) * L >= 0.5) yardWalls.push(...[ax + (bx - ax) * start, ay + (by - ay) * start, ax + (bx - ax) * end, ay + (by - ay) * end].map(r1));
          start = null;
        }
      }
      cut++;
    }
    // (And the clipped hedge the estates plant behind those walls, B109: it would stand across the opened mouth.)
    const inMouth = (x, y) => mouths.some((q) => { const [u, w] = q.F.uw(x, y); return u >= q.u0 && u <= q.u1 && w >= q.F.w0 - 2 && w <= q.F.w0 + 6; });
    let shrubs = 0;
    for (let i = civicTrees.length - 4; i >= 0; i -= 4) if (civicTrees[i + 3] === TREE.SHRUB && inMouth(civicTrees[i], civicTrees[i + 1])) { civicTrees.splice(i, 4); shrubs++; }
    log(`[mini] 小区院墙让开现实表巷口/路口：碰到 ${cut} 段，绿篱去 ${shrubs} 棵`);
  }
  const yardCement = [];
  /** The estates' fixtures (B65): [x, y, face, kind, n] each; and their footprints. */
  const estateFix = [...kaimingFix];
  /** The asphalt under the junctions as the game lays it (lib/junctionFillRings.mjs) and whether (x, y) shows it, as `kept`
   * stands now: the street kit and the 现实表's fixtures keep off it (R68, R70). */
  // (strict, B156 r8: also where the pavement as the game draws it stops short, which the band reading took for covered —
  // past a way's end, where its band's round cap counted, and within its half width and pavement of the vertex where it
  // ends at a junction, a corner piece's ground, not the band's; and the bare mouth against every way met there, not only
  // the lanes without pavements. 西北街's guide sign at (-216,732) by the service road's start and 潘儒巷's cabinet at
  // (152,740) stood on the fill so, invariants.mjs 压路口补底. For the 现实表's single fixtures, which move off it.)
  function fillTest(verges = false, strict = false) {
    const fillRings = junctionFillRings(kept, (r) => !!r.u).map((ring) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < ring.length; i += 2) { x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); y0 = Math.min(y0, ring[i + 1]); y1 = Math.max(y1, ring[i + 1]); } return { ring: unflat(ring), x0, y0, x1, y1 }; });
    // (Where a lane with no pavement of its own comes into a street, the street's pavement stops short of its mouth —
    // pavements.ts, roadGraph.ts clearance: as far as the pavement's band runs inside the lane's carriageway, and 1 m —
    // and no corner piece rounds it, the lane having none: the fill shows there, B151. 潘儒巷 at the 无名 lanes' mouths.)
    const users = new Map();
    kept.forEach((q, i) => { if (q.u) return; for (let j = 0; j < q.p.length; j += 2) { const k = `${q.p[j]},${q.p[j + 1]}`; if (!users.has(k)) users.set(k, []); users.get(k).push(i); } });
    const dirAt = (r, v, dir) => { const w = v + 2 * dir, dx = r.p[w] - r.p[v], dy = r.p[w + 1] - r.p[v + 1], L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; };
    const clearance = (d, od, W, fs) => {
      const rx = d[1], ry = -d[0], A = od[0] * d[1] - od[1] * d[0], C = od[0] * d[0] + od[1] * d[1];
      let reach = -1;
      for (const off of fs) {
        const B = off * (od[0] * ry - od[1] * rx), D = off * (od[0] * rx + od[1] * ry);
        let lo = 0, hi = 20;
        if (Math.abs(A) < 1e-6) { if (Math.abs(B) >= W) continue; } else { const t1 = (-W - B) / A, t2 = (W - B) / A; lo = Math.max(lo, Math.min(t1, t2)); hi = Math.min(hi, Math.max(t1, t2)); }
        if (Math.abs(C) < 1e-6) { if (D < 0) continue; } else if (C > 0) lo = Math.max(lo, -D / C); else hi = Math.min(hi, -D / C);
        if (hi > lo) reach = Math.max(reach, hi);
      }
      return reach >= 0 ? reach + 1 : 0;
    };
    const atBareMouth = (q, qi, x, y) => {
      const walk = walkOf(q), half = q.w / 2;
      for (let v = 0; v < q.p.length; v += 2) {
        const at = users.get(`${q.p[v]},${q.p[v + 1]}`) ?? [];
        if (at.length < 2) continue;
        for (const dir of [1, -1]) {
          if ((dir > 0 && v + 2 >= q.p.length) || (dir < 0 && v === 0)) continue;
          const d = dirAt(q, v, dir), px = x - q.p[v], py = y - q.p[v + 1], t = px * d[0] + py * d[1], side = px * d[1] - py * d[0] > 0 ? 1 : -1;
          if (t < 0 || t > 21 || t > Math.hypot(q.p[v + 2 * dir] - q.p[v], q.p[v + 2 * dir + 1] - q.p[v + 1])) continue;
          for (const oi of at) {
            const o = kept[oi];
            if (oi === qi || (!strict && (o.k > 2 || walkOf(o)))) continue;
            let ov = -1;
            for (let w = 0; w < o.p.length; w += 2) if (o.p[w] === q.p[v] && o.p[w + 1] === q.p[v + 1]) { ov = w; break; }
            for (const odir of [1, -1]) {
              if (ov < 0 || (odir > 0 && ov + 2 >= o.p.length) || (odir < 0 && ov === 0)) continue;
              if (t < clearance(d, dirAt(o, ov, odir), o.w / 2, [half + 0.05, half + walk / 2, half + walk].map((f) => side * f))) return true;
            }
          }
        }
      }
      return false;
    };
    const along = (ax, ay, bx, by, x, y) => ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (Math.hypot(bx - ax, by - ay) || 1);
    const beforeStart = (q, x, y) => along(q.p[0], q.p[1], q.p[2], q.p[3], x, y) < 0;
    const pastEnd = (q, x, y) => { const n = q.p.length; return along(q.p[n - 4], q.p[n - 3], q.p[n - 2], q.p[n - 1], x, y) > Math.hypot(q.p[n - 2] - q.p[n - 4], q.p[n - 1] - q.p[n - 3]); };
    const nearEndJoint = (q, x, y, band) => { for (const v of [0, q.p.length - 2]) { if ((users.get(`${q.p[v]},${q.p[v + 1]}`) ?? []).length < 2) continue; if (Math.hypot(x - q.p[v], y - q.p[v + 1]) < q.w / 2 + band) return true; } return false; };
    const onFill = (x, y, rings = fillRings) => {
      if (!rings.some((f) => x >= f.x0 && x <= f.x1 && y >= f.y0 && y <= f.y1 && pointInRing([x, y], f.ring))) return false;
      // (Covered: on a pavement, or within a narrow lane's apron by its walls.)
      // (A way, or a piece of one, further off than its pavement or apron reaches is skipped by its box, T69: neither its
      // ends nor any piece can answer there.)
      const res = !kept.some((q, qi) => { if (q.u || q.k > 3) return false; const walk = walkOf(q), apron = q.s === STD.LANE && (q.w < 5.5 || q.nw) ? APRON : 0; if (!walk && !apron) return false; const p = q.p, R = q.w / 2 + Math.max(walk, apron) + SKIP_PAD; if (farFromBox(x, y, flatBox(p), R)) return false; if (strict && nearEndJoint(q, x, y, Math.max(walk, apron))) return false; for (let j = 0; j + 3 < p.length; j += 2) { if (strict && ((j === 0 && beforeStart(q, x, y)) || (j + 4 >= p.length && pastEnd(q, x, y)))) continue; if (farFromSeg(x, y, p[j], p[j + 1], p[j + 2], p[j + 3], R)) continue; const d = closestOnSegment(x, y, p[j], p[j + 1], p[j + 2], p[j + 3])[2]; if (d >= q.w / 2 - 0.05 && d <= q.w / 2 + Math.max(walk, apron) && !(verges && q.g && q.o && ((q.p[j + 2] - q.p[j]) * (y - q.p[j + 1]) - (q.p[j + 3] - q.p[j + 1]) * (x - q.p[j])) * q.o < 0)) return !(walk && d > q.w / 2 + apron && atBareMouth(q, qi, x, y)); } return false; });
      return res;
      // (verges: not the green verge's side of a one-way carriageway either (g, left of travel: pavements.ts gives it only a
      // kerb), for the street kit: the ground part of 干将东路 the 乐桥 cutting comes up before, by 锦帆路, R70. The
      // 现实表's fixtures keep the old reading until a generation can check what it moves.)
    };
    return { fillRings, onFill };
  }
  /** Where the 现实表's own 路灯 rows put a lamp (amenity kind 27): a 路面表 row of 无 over one is the two tables disagreeing,
   * left standing and logged for the recorder, not taken away (F6-无名16, F6-鹅颈湾). */
  const tableLampAt = new Set();
  /** Whether (x, y) shows the junctions' fill (set where the fixtures are placed, R68), for what moves a fixture later. */
  let onFillAt = () => false;
  /** Texts of the street signs (G14): kinds 20-24 in estateFix point here. */
  const kitTexts = [];
  const fixRings = [];
  /** Concrete utility poles (B67): [x, y, angle along the street, run] each. */
  const poles = [];
  /** Building sites (B69): [ax, ay, bx, by, height, hoarding distance, look] each. */
  const sites = [];
  /** What the grid sweep found on the streets (B115, src/world/streetFinds.ts): [ax, ay, bx, by, kind, n, h] each. */
  const finds = [...earlyFinds];
  const FIND_STRIDE = 7;
  let yardTrees = 0;
  const solid = new Raster(gridBounds, 0.5);
  for (const b of outBuildings) solid.fill([b.p], 1, 0.2);
  for (const [cx, cy, ang, hl, hw] of outHouses) solid.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.2);
  // What never gets a yard wall in front (user 10-08: short walls standing in front of shops; 长春巷, 百度全景 2017):
  // a walk-up or block set back from the lane has open ground before it (bikes, planters, a vegetable bed), and a
  // shopfront faces the street with nothing in front. Whole modern and commercial buildings, and the shopfront walls.
  const openFront = new Raster(gridBounds, 0.5);
  for (const b of [...streetBuildings, ...streetHouses]) {
    if (b.style === STYLE.MODERN || b.style === STYLE.COMMERCIAL) { openFront.fill([b.ring.flat()], 1, 0.7); continue; }
    b.fronts?.forEach((f, e) => {
      if (f !== 2) return;
      const p = b.ring[e], q = b.ring[(e + 1) % b.ring.length];
      openFront.strokeLine([p[0], p[1], q[0], q[1]], 0.7);
    });
  }
  const blocked = new Raster(gridBounds, 0.5);
  for (const r of kept) blocked.strokeLine(r.p, r.w / 2 + 0.35);
  for (const w of waterPolys) blocked.fill([w.p, ...(w.hl ?? [])], 1, 0.6);
  for (const g of green) blocked.fill([g.p, ...(g.hl ?? [])], 1, 0.3);
  for (const pz of plazas) blocked.fill([pz.p, ...(pz.hl ?? [])], 1, 0.3);
  for (const st of stopList) blocked.fill([st.ring], 1, 0.5);
  for (const w of gardenWalls) blocked.strokeLine(w, 1.5);
  // (The landmarks made again keep their own planting and walls, B60.)
  for (const ring of civicSites) blocked.fill([ring], 1, 0.5);
  // (Nor across a 现实表's lane mouth or junction, where the compact map has a road through it or not: 敬文里 东32,
  // 皇宫后 8, 坝上巷 14 had a yard wall closing the mouth, frontage-check's 「口子被院墙封住」, B147.)
  for (const q of frontageRows) if ((q.r.类 === '巷口' || q.r.类 === '路口') && q.u1 - q.u0 > 0.5) blocked.fill([[q.F.at(q.u0, q.F.w0 - 2), q.F.at(q.u1, q.F.w0 - 2), q.F.at(q.u1, q.F.w0 + 6), q.F.at(q.u0, q.F.w0 + 6)].flat()], 1, 0);
  const walled = new Raster(gridBounds, 0.5);
  for (const r of kept) {
    if (r.k === 0 || r.b || r.u) continue;
    if (!inTownNew(r.p[0], r.p[1]) && !inTownNew(r.p[r.p.length - 2], r.p[r.p.length - 1])) continue;
    // At the back of the pavement, or where a street paved to the walls ends.
    const off = r.w / 2 + (r.k === 4 ? 0.55 : Math.max(frontOf(r), APRON));
    for (const side of [1, -1]) {
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4);
        const L = Math.hypot(bx - ax, by - ay);
        if (L < 4) continue;
        const ux = (bx - ax) / L, uy = (by - ay) / L, nx = -uy * side, ny = ux * side;
        const at = (t, d) => [ax + ux * t + nx * (off + d), ay + uy * t + ny * (off + d)];
        const open = [];
        for (let t = 0.5; t < L; t += 1) {
          const [x, y] = at(t, 0);
          let ok = inTownNew(x, y) && !blocked.get(x, y) && !solid.get(x, y) && !walled.get(x, y);
          // Nothing at the frontage, nor a street just behind (a corner)...
          for (let d = 0.5; ok && d <= 3; d += 0.5) { const [px, py] = at(t, d); if (solid.get(px, py) || blocked.get(px, py)) ok = false; }
          // ...but a house further back, whose yard this is.
          if (ok) {
            let behind = false, front = false;
            for (let d = 3.5; d <= 14 && !behind; d += 0.5) { const [px, py] = at(t, d); behind = !!solid.get(px, py); front = behind && !!openFront.get(px, py); }
            ok = behind && !front;
          }
          open.push(ok);
        }
        for (let i = 0; i < open.length;) {
          if (!open[i]) { i++; continue; }
          let k = i;
          while (k < open.length && open[k]) k++;
          // A yard wall closes a gap between houses: each end against a house or another wall (or running on into
          // the next stretch of the street). A short piece standing free at both ends, or a long one at one end, isn't
          // one (user 10-08, 长春巷: a stub of wall alone in the open ground before a set-back house).
          const anchored = (t0, dir) => {
            for (let s = 0.5; s <= 2; s += 0.5) {
              const t = t0 + dir * s;
              if (t < 0 || t > L) return true;
              for (let d = -0.5; d <= 1.5; d += 0.5) { const [px, py] = at(t, d); if (solid.get(px, py) || walled.get(px, py)) return true; }
            }
            return false;
          };
          const ends = (anchored(i + 0.5, -1) ? 1 : 0) + (anchored(k - 0.5, 1) ? 1 : 0);
          if (k - i >= 2.5 && (ends === 2 || (ends === 1 && k - i >= 8))) {
            const p0 = at(i, 0), p1 = at(Math.min(L, k), 0);
            // Some are a compound's bare cement render, its whitewash long gone (平家巷, 百度全景 2016; ISSUES B50):
            // about one run in five along the lanes, one in fifteen on the side streets, none on the renovated paved streets.
            const bare = r.s === STD.LANE || r.s === STD.OLD_LANE ? 0.2 : r.s === STD.STREET ? 0.07 : 0;
            if (hash01(Math.round(p0[0] * 7) * 7919 + Math.round(p0[1] * 7)) < bare) yardCement.push(yardWalls.length / 4);
            yardWalls.push(r1(p0[0]), r1(p0[1]), r1(p1[0]), r1(p1[1]));
            walled.strokeLine([...p0, ...p1], 1.2);
          }
          i = k;
        }
      }
    }
  }
  // Street furniture standing in a new wall moves out of the way (is dropped).
  const wallLine = new Raster(gridBounds, 0.5);
  for (let i = 0; i + 3 < yardWalls.length; i += 4) wallLine.strokeLine(yardWalls.slice(i, i + 4), 0.45);
  for (let i = 0; i + 4 < frontage.walls.length; i += 5) wallLine.strokeLine(frontage.walls.slice(i, i + 4), 0.5);
  const clear = (arr, stride) => { const out = []; for (let i = 0; i + stride - 1 < arr.length; i += stride) if (!wallLine.get(arr[i], arr[i + 1])) out.push(...arr.slice(i, i + stride)); return out; };
  street.trees = clear(street.trees, TREE_STRIDE);
  street.vehicles = clear(street.vehicles, 5);
  street.lamps = clear(street.lamps, 3);
  soFar.lanterns = clear(soFar.lanterns, 3);

  return { yardWalls, yardCement, estateFix, fillTest, tableLampAt, kitTexts, fixRings, poles, sites, finds,
    FIND_STRIDE, solid, openFront, blocked, wallLine,
    get onFillAt() { return onFillAt; }, set onFillAt(v) { onFillAt = v; },
    get yardTrees() { return yardTrees; }, set yardTrees(v) { yardTrees = v; } };
}
