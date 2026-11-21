// The 1 m occupancy raster (occ), 道前街's riverside strip, and the real buildings kept (outBuildings, outHouses).
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, Raster, gridBounds, kept, waterPolys, green, plazas, GANJIANG, nameOf, inLeqiao, wet, addGreen,
//   inC6Ganjiang, inE6Ganjiang, inF6Ganjiang, willowsF6, log, leqiaoSlips, leqiaoSegs, LEQIAO_REACH, W, bounds, core,
//   ringCentre, patchAt, inPatchMap, FRONTAGE_TABLES, warp, keyOf, names, pois, inTownNew, nameIndex, STATION,
//   warpFlat
// Changes (what it changes itself; not what it hands to a function, nor a list's members): names (by nameIndex),
//   green (by addGreen)
// Gives: occ, occFill, occStroke, bankStrips, bankTrees, bankPlants, bankLanterns, riverTrees, riverLanterns,
//   plantedBeds, stopList, busStops, rigid, moveFlat, outBuildings, addBuilding, spliceBuildings, outHouses,
//   addHouse, spliceHouses, place, fabric, station, r2, boxRing, fronts, fillFronts, intrusion, STREET_TOL
import { STYLE, TREE } from '../lib/streetscape.mjs';
import { placeBusStops } from '../lib/busstops.mjs';
import { frontOf, walkOf } from '../lib/roadStandard.mjs';
import { awayFromOtherHalf, BoxGrid, closestOnSegment, hash01, r1, ringsOverlap, signedArea, unflat, wayDirAt } from '../lib/geometry.mjs';
import { readFrontageTable, realStreet, SIDES as FRONTAGE_SIDES } from '../lib/frontageTable.mjs';
import { cellBox } from '../lib/sweepCells.mjs';

export function keptBuildings(soFar) {
  const { lap, Raster, gridBounds, kept, waterPolys, green, plazas, GANJIANG, nameOf, inLeqiao, wet, addGreen,
    inC6Ganjiang, inE6Ganjiang, inF6Ganjiang, willowsF6, log, leqiaoSlips, leqiaoSegs, LEQIAO_REACH, W, bounds, core,
    ringCentre, patchAt, inPatchMap, FRONTAGE_TABLES, warp, keyOf, names, pois, inTownNew, nameIndex, STATION,
    warpFlat } = soFar;
  lap('buildings');
  // ---------- buildings ----------

  const occ = new Raster(gridBounds, 1);
  /** The parts after mark ground taken on the occupancy raster only through these. */
  const occFill = (...a) => occ.fill(...a), occStroke = (...a) => occ.strokeLine(...a);
  // (A little short of the front, so the shophouse rows below still fit right at it.)
  for (const r of kept) occ.strokeLine(r.p, r.w / 2 + (r.k === 4 ? 0.3 : frontOf(r) - 0.2));
  for (const w of waterPolys) occ.fill([w.p, ...(w.hl ?? [])], 1, 1.2);
  for (const g of green) occ.fill([g.p, ...(g.hl ?? [])], 1, 0.8);
  for (const p of plazas) occ.fill([p.p, ...(p.hl ?? [])], 1, 0.8);
  // 干将河's banks: the land between each carriageway and the river, and a strip
  // along the river's far bank, is lawn and trees, never houses.
  const bankStrips = [];
  const bankTrees = [];
  /** Shrubs and young trees on the banks, and lantern lamps ([x, y, angle] each) at their kerbs. */
  const bankPlants = [];
  const bankLanterns = [];
  {
    const strips = [];
    for (const r of kept) {
      if (!GANJIANG.has(nameOf(r.n)) || r.k !== 0 || r.u) continue;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4);
        const L = Math.hypot(bx - ax, by - ay);
        if (L < 1) continue;
        const ux = (bx - ax) / L, uy = (by - ay) / L;
        for (const side of [1, -1]) {
          const nx = -uy * side, ny = ux * side;
          let run = [];
          const flush = () => {
            if (run.length >= 2) strips.push(run);
            run = [];
          };
          for (let t = 0; t <= L; t += Math.min(3, L)) {
            const cx = ax + ux * t, cy = ay + uy * t;
            if (inLeqiao(cx, cy)) { flush(); continue; }
            let d0 = -1, d1 = -1;
            for (let d = r.w / 2 + 0.5; d < 45; d += 0.5) {
              const w = wet.get(cx + nx * d, cy + ny * d);
              if (w && d0 < 0) d0 = d;
              if (!w && d0 >= 0) { d1 = d; break; }
            }
            if (d0 < 0 || d1 < 0) { flush(); continue; }
            run.push({ cx, cy, nx, ny, near: r.w / 2 + 0.3, water: d0, far: d1, end: Math.min(d1 + 8, 45) });
          }
          flush();
        }
      }
    }
    for (const run of strips) {
      // Near bank: kerb to the water's edge; far bank: the water's far edge plus 8 m.
      for (const [a, b] of [['near', 'water'], ['far', 'end']]) {
        const ring = [];
        for (const q of run) ring.push(r1(q.cx + q.nx * q[a]), r1(q.cy + q.ny * q[a]));
        for (let i = run.length - 1; i >= 0; i--) { const q = run[i]; ring.push(r1(q.cx + q.nx * q[b]), r1(q.cy + q.ny * q[b])); }
        occ.fill([ring], 1, 0.5);
        bankStrips.push(ring);
        addGreen({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat(), k: 0 });
      }
      // Weeping willows, one every 9 m or so along the water's edge, staggered from bank to bank, and
      // between them and the kerb the replanting of 2021-22: low shrubs, and young ginkgos and osmanthus
      // on stakes, small enough that the lawns still read as open (百度全景). Lantern lamps stand at the
      // kerb every 33 m.
      for (let i = 0; i < run.length; i++) {
        const q = run[i];
        const seed = Math.round(q.cx * 7 + q.cy * 13);
        const scale = () => Math.round((0.8 + hash01(seed + i) * 0.22) * 100) / 100;
        const at = (o) => [r1(q.cx + q.nx * o), r1(q.cy + q.ny * o)];
        // (In E6 no willows: crape myrtles in flower, cloud-pruned pines and camphors, 全景 2021-22, the grid sweep, B115.)
        // (Nor in C6, 干将西路 west of 乐桥: camphors, osmanthus, a pine now and then, B117.)
        // (F6 likewise, but for 凤凰街 to 濂溪坊 where the willows still stand, B120.)
        const bankTree = () => inC6Ganjiang(q.cx) ? [TREE.CAMPHOR, TREE.OSMANTHUS, TREE.CAMPHOR, TREE.PINE, TREE.OSMANTHUS][Math.floor(hash01(seed + i * 3) * 5)]
          : !inE6Ganjiang(q.cx) && !(inF6Ganjiang(q.cx) && !willowsF6(q.cx)) ? TREE.WILLOW : [TREE.CRAPE_MYRTLE, TREE.CRAPE_MYRTLE, TREE.PINE, TREE.CRAPE_MYRTLE, TREE.CAMPHOR][Math.floor(hash01(seed + i * 3) * 5)];
        if (q.water - q.near > 2.4 && i % 3 === 0) bankTrees.push(...at(q.water - 1.2), scale(), bankTree());
        if (q.end - q.far > 2.4 && i % 3 === 1) bankTrees.push(...at(q.far + 1.2), scale(), bankTree());
        const bank = q.water - q.near;
        if (bank > 3 && i % 2 === 0) bankPlants.push(...at(q.near + 1.1 + hash01(seed + 3) * 0.8), Math.round((0.75 + hash01(seed + 4) * 0.4) * 100) / 100, TREE.SHRUB);
        if (bank > 4.6 && i % 4 === 2) bankPlants.push(...at(q.near + bank * 0.5), Math.round((0.5 + hash01(seed + 5) * 0.16) * 100) / 100, hash01(seed + 6) < 0.6 ? TREE.GINKGO : TREE.OSMANTHUS);
        if (bank > 2 && i % 11 === 5) {
          const [x, y] = at(q.near + 0.8);
          bankLanterns.push(x, y, Math.round(Math.atan2(q.ny, q.nx) * 1000) / 1000);
        }
      }
    }
    // The strips scanned from the two carriageways overlap over the river: one willow per spot.
    const spaced = [];
    for (let i = 0; i + 3 < bankTrees.length; i += 4) {
      let close = false;
      for (let j = 0; j + 3 < spaced.length && !close; j += 4) close = Math.abs(spaced[j] - bankTrees[i]) < 5 && Math.hypot(spaced[j] - bankTrees[i], spaced[j + 1] - bankTrees[i + 1]) < 5;
      if (!close) spaced.push(...bankTrees.slice(i, i + 4));
    }
    bankTrees.length = 0;
    bankTrees.push(...spaced);
    log(`[mini] 干将河 banks: ${bankStrips.length} lawn strips, ${bankTrees.length / 4} willows, ${bankPlants.length / 4} shrubs and young trees, ${bankLanterns.length / 3} lamps`);
  }
  lap('道前街');
  // ---------- 道前街: the riverside strip ----------
  // A river runs along the south side of 道前街, 15-20 m off the road. Between the back of the south
  // pavement and the water nothing is built: a strip of lawn with shrubs, the old ginkgos standing in
  // a row along the back of the pavement, whitewashed, a few more out on the lawn, and where no belt
  // carries the lamps (饮马桥) lantern lamps on the pavement (百度全景 2022-09). Carriageways flagged rv
  // (lib/streetProfiles.mjs) get it on their kerb side; it stops short of the lanes crossing to the
  // river's bridges. The strips join bankStrips, so the streetscape's trees and lamps give way.
  /** Ginkgos and lanterns along the strips; they go in after the pavement trees are cleared (they'd go with them). */
  const riverTrees = [], riverLanterns = [];
  {
    const streets = new BoxGrid(30);
    for (const o of kept) {
      if (o.u || o.k > 2 || o.rv) continue;
      const reach = o.w / 2 + walkOf(o) + 0.3;
      for (let j = 0; j + 3 < o.p.length; j += 2) {
        const [ax, ay, bx, by] = o.p.slice(j, j + 4);
        streets.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), [ax, ay, bx, by, reach, o]);
      }
    }
    const onStreet = (x, y, own) => {
      for (const q of streets.near(x, y, 16)) if (q[5] !== own && nameOf(q[5].n) !== nameOf(own.n) && closestOnSegment(x, y, q[0], q[1], q[2], q[3])[2] < q[4]) return true;
      return false;
    };
    const STEP = 2;
    let strips = 0, area = 0;
    for (const r of kept) {
      if (!r.rv || r.b || r.u || !r.o) continue;
      const pts = unflat(r.p);
      if (r.o < 0) pts.reverse();
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const L = cum[cum.length - 1];
      const at = (s) => {
        s = Math.min(Math.max(s, 0), L);
        let i = 0;
        while (i + 2 < pts.length && cum[i + 1] < s) i++;
        const f = (s - cum[i]) / (cum[i + 1] - cum[i] || 1);
        return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
      };
      const near = r.w / 2 + walkOf(r);
      let run = [];
      const flush = () => {
        if (run.length >= 4) {
          const ring = [];
          for (const q of run) ring.push(r1(q.x + q.nx * near), r1(q.y + q.ny * near));
          for (let i = run.length - 1; i >= 0; i--) { const q = run[i]; ring.push(r1(q.x + q.nx * q.far), r1(q.y + q.ny * q.far)); }
          occ.fill([ring], 1, 0.5);
          bankStrips.push(ring);
          addGreen({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat(), k: 0 });
          strips++;
          for (let i = 0; i < run.length; i++) {
            const q = run[i], seed = Math.round(q.x * 7 + q.y * 13);
            const P = (o) => [r1(q.x + q.nx * o), r1(q.y + q.ny * o)];
            const width = q.far - near;
            area += width * STEP;
            // The old ginkgos, 7 m apart in pits along the back of the pavement.
            if (i % 4 === 1) riverTrees.push(...P(near - 0.8), Math.round((1.0 + hash01(seed + 1) * 0.3) * 100) / 100, TREE.GINKGO_GOLD_STREET);
            // Clipped shrubs and the odd osmanthus on the lawn; where it is wide, a younger ginkgo out on it.
            if (width > 2.2 && i % 3 === 0) riverTrees.push(...P(near + 0.9 + hash01(seed + 2) * Math.min(1.5, width - 2)), Math.round((0.7 + hash01(seed + 3) * 0.4) * 100) / 100, hash01(seed + 4) < 0.85 ? TREE.SHRUB : TREE.OSMANTHUS);
            if (width > 5 && i % 6 === 4) riverTrees.push(...P(near + width * (0.45 + hash01(seed + 5) * 0.2)), Math.round((0.75 + hash01(seed + 6) * 0.2) * 100) / 100, TREE.GINKGO_GOLD);
            // No belt to carry the lamps: lantern lamps on the pavement, between the ginkgos.
            if (!r.v && i % 15 === 7) riverLanterns.push(...P(near - 0.5), Math.round(Math.atan2(q.ny, q.nx) * 1000) / 1000);
          }
        }
        run = [];
      };
      for (let s = 1; s <= L - 1; s += STEP) {
        const [x, y] = at(s), [xa, ya] = at(s - 1), [xb, yb] = at(s + 1);
        const tl = Math.hypot(xb - xa, yb - ya) || 1, nx = (yb - ya) / tl, ny = -(xb - xa) / tl;
        // Out to the water's edge (within 25 m), short of any street crossing on the way.
        let far = -1;
        for (let d = near; d < near + 25; d += 0.5) {
          const px = x + nx * d, py = y + ny * d;
          if (wet.get(px, py)) { far = d - 0.3; break; }
          if (onStreet(px, py, r)) break;
        }
        if (far - near < 1) { flush(); continue; }
        run.push({ x, y, nx, ny, far });
      }
      flush();
    }
    log(`[mini] 道前街 riverside: ${strips} strips, ${Math.round(area)} m² of lawn, ${riverTrees.length / 4} trees and shrubs, ${riverLanterns.length / 3} lanterns`);
  }
  // 乐桥: between each slip road and the cutting beside it lie planted beds, never houses (the
  // cutting's own flower boxes take the first 2.1 m beyond its wall). They are kerbed and planted
  // like the belts along 人民路, a clipped hedge along the slip road with lawn behind it (GreenBelts
  // draws them). Each bed is a strip of stations from end to end, [kerbX, kerbY, farX, farY] at
  // each: the kerb side just behind the slip road's own kerbstones (the verge's, 0.26 m), the far
  // side against the flower boxes.
  const plantedBeds = [];
  {
    const STEP = 1.5, VERGE_KERB = 0.26;
    const r2 = (v) => Math.round(v * 100) / 100;
    // Other streets and their pavements (as wide as pavements.ts lays them), which no bed reaches into:
    // where a slip road leaves 人民路 its bed would otherwise run on across 人民路 and its bridge.
    const streets = new BoxGrid(30);
    for (const o of kept) {
      if (o.u || o.k > 2) continue;
      const reach = o.w / 2 + (o.k === 0 ? 3.4 : o.k === 1 ? 2.6 : o.w >= 5.5 ? 1.6 : 0) + 0.3;
      for (let j = 0; j + 3 < o.p.length; j += 2) {
        const [ax, ay, bx, by] = o.p.slice(j, j + 4);
        streets.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), [ax, ay, bx, by, reach, o]);
      }
    }
    const onStreet = (x, y, own) => {
      for (const q of streets.near(x, y, 16)) if (q[5] !== own && closestOnSegment(x, y, q[0], q[1], q[2], q[3])[2] < q[4]) return true;
      return false;
    };
    let width = 0, stations = 0;
    for (const r of leqiaoSlips) {
      const pts = unflat(r.p);
      if (r.o < 0) pts.reverse();
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const L = cum[cum.length - 1];
      const at = (s) => {
        s = Math.min(Math.max(s, 0), L);
        let i = 0;
        while (i + 2 < pts.length && cum[i + 1] < s) i++;
        const f = (s - cum[i]) / (cum[i + 1] - cum[i] || 1);
        return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
      };
      let strip = [];
      const flush = () => {
        if (strip.length >= 8) {
          plantedBeds.push(strip);
          const near = [], far = [];
          for (let k = 0; k < strip.length; k += 4) { near.push([strip[k], strip[k + 1]]); far.push([strip[k + 2], strip[k + 3]]); }
          occ.fill([[...near, ...far.reverse()].flat()], 1, 0.3);
        }
        strip = [];
      };
      for (let s = 0; s <= L + 0.01; s += STEP) {
        // Tangent from a metre either side, so the kerb runs on smoothly round the bends.
        const [x, y] = at(s), [xa, ya] = at(s - 1), [xb, yb] = at(s + 1);
        const tl = Math.hypot(xb - xa, yb - ya) || 1, lx = -(yb - ya) / tl, ly = (xb - xa) / tl;
        const kx = x + lx * (r.w / 2 + VERGE_KERB), ky = y + ly * (r.w / 2 + VERGE_KERB);
        // The nearest sunk carriageway on this side, and its flower boxes' outer edge.
        let best = null;
        for (const q of leqiaoSegs.near(kx, ky, 25)) {
          const c = closestOnSegment(kx, ky, q[0], q[1], q[2], q[3]);
          if ((c[0] - kx) * lx + (c[1] - ky) * ly <= 0) continue;
          if (!best || c[2] < best.d) best = { x: c[0], y: c[1], d: c[2], half: q[4] - LEQIAO_REACH };
        }
        let edge = best ? best.d - (best.half + 0.35 + 2.1) : -1;
        if (!best || edge < 0.5 || best.d > 24) { flush(); continue; }
        const ux = (best.x - kx) / best.d, uy = (best.y - ky) / best.d;
        for (let t = 0; t <= edge; t += 0.25) if (onStreet(kx + ux * t, ky + uy * t, r)) { edge = t - 0.25; break; }
        if (edge < 0.5) { flush(); continue; }
        strip.push(r2(kx), r2(ky), r2(kx + ux * edge), r2(ky + uy * edge));
        width += edge;
        stations++;
      }
      flush();
    }
    log(`[mini] 乐桥: ${plantedBeds.length} planted beds between the slip roads and the cutting, ${(width / Math.max(1, stations)).toFixed(1)} m wide on average`);
  }
  // Patch areas belong to the patch's own buildings.
  for (const P of W.patches) {
    const ring = [];
    const hx = (P.half[0] - P.round) * P.k, hy = (P.half[1] - P.round) * P.k, rd = P.round * P.k;
    for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]])
      for (let a = a0; a <= a0 + 90; a += 15) {
        const t = (a * Math.PI) / 180;
        ring.push(P.nc[0] + sx * hx + Math.cos(t) * rd, P.nc[1] + sy * hy + Math.sin(t) * rd);
      }
    occ.fill([ring]);
  }

  // Bus stops go in before the buildings, so the pavement is kept clear for them.
  // A shelter stands on the pavement right by the kerb: it may not touch any
  // carriageway, canal, garden or landmark building, but it may stand closer to the road than a house.
  const hard = new Raster(bounds, 1);
  for (const r of kept) hard.strokeLine(r.p, r.w / 2 + 0.25);
  for (const w of waterPolys) hard.fill([w.p, ...(w.hl ?? [])], 1, 0.8);
  for (const g of green) if (g.k === 1) hard.fill([g.p, ...(g.hl ?? [])], 1, 0.5);
  // (The same without the real map's houses: a 现实表 stop's last resort, busstops.mjs.)
  const streetsOnly = new Raster(bounds, 1);
  for (const r of kept) streetsOnly.strokeLine(r.p, r.w / 2 + 0.25);
  for (const w of waterPolys) streetsOnly.fill([w.p, ...(w.hl ?? [])], 1, 0.8);
  for (const g of green) if (g.k === 1) streetsOnly.fill([g.p, ...(g.hl ?? [])], 1, 0.5);
  for (const b of core.buildings) {
    const c = ringCentre(b.p), P = patchAt(c[0], c[1]);
    if (!P) continue;
    const ring = [];
    for (let k = 0; k < b.p.length; k += 2) ring.push(...inPatchMap(P, b.p[k], b.p[k + 1]));
    hard.fill([ring], 1, 0.5);
  }
  for (let i = 0; i + 6 < core.infill.length; i += 7) {
    const [cx, cy, ang, hl, hw] = core.infill.slice(i, i + 5), P = patchAt(cx, cy);
    if (!P) continue;
    const [x, y] = inPatchMap(P, cx, cy), c = Math.cos(ang), s = Math.sin(ang);
    hard.fill([[[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].flatMap(([u, v]) => [x + (u * c - v * s) * P.k, y + (u * s + v * c) * P.k])], 1, 0.5);
  }
  // The 现实表's bus stops (sweep-plan 第 7 步): each on its row's side, where the panorama has it.
  const tableStops = [];
  for (const [cell, road] of FRONTAGE_TABLES) {
    const { fixtures, errors } = readFrontageTable(`docs/sweep/${cell}-${road}.tsv`);
    const real = realStreet(core, road, { box: cellBox(cell) });
    if (errors.length || !real) continue;
    for (const f of fixtures) {
      if (f.类 !== '公交站') continue;
      const [axis, side] = FRONTAGE_SIDES[f.侧], [x, y] = warp(...real.realPoint(axis, side, (+f.x从 + +f.x到) / 2));
      // (Which side: out from the street's nearest way toward the point, and on a street with two halves away from the
      // other (geometry.mjs awayFromOtherHalf, as frontage-check looks): the point, 14 m off the real middle line in
      // 干将河, lands on its own half's centre line, and 干将西路 北-695 and 南-652 had found no shelter on the side it
      // fell on, T47.)
      const own = kept.filter((q) => keyOf(q) === road);
      let near = null;
      for (const q of own) for (let j = 0; j + 3 < q.p.length; j += 2) { const c = closestOnSegment(x, y, ...q.p.slice(j, j + 4)); if (!near || c[2] < near.d) near = { d: c[2], px: c[0], py: c[1], q, j }; }
      let out = null;
      if (near) {
        let [ux, uy] = wayDirAt(near.q.p, near.j, near.px, near.py);
        if ((x - near.px) * -uy + (y - near.py) * ux < 0) { ux = -ux; uy = -uy; }
        [ux, uy] = awayFromOtherHalf(own, near.q, near.px, near.py, ux, uy);
        out = [-uy, ux];
      }
      tableStops.push({ street: road, x, y, ...(out ? { nx: out[0], ny: out[1] } : {}) });
    }
  }
  const stopList = placeBusStops(kept.filter((r) => !r.u), {
    names, pois, spacing: 260, inTown: inTownNew, allRoads: kept, tableStops,
    isClear: (ring) => !hard.hits([ring]),
    isClearOfStreets: (ring) => !streetsOnly.hits([ring]),

  });
  if (stopList.missing.length) log(`[mini] real bus stops not placed: ${stopList.missing.join(' ')}`);
  // Stops the panoramas show elsewhere than the rule put them (B3 fifth re-sweep): [name, street, real point of the
  // shelter]. The shelter on that side of the street goes there, facing the street; the other direction's, which the
  // panoramas don't show, goes. (桃花桥路韩衙庄: one shelter on the east side just north of 韩衙庄, the yellow zigzag before
  // it, 全景 2022-09 #7 looking 81° and 351°; none on the west side from #6 to #10, the rule had both by 桃花坞大街.)
  {
    const STOP_FIXES = [['桃花桥路韩衙庄', '桃花桥路', [-1425, 1232]]];
    for (const [name, street, real] of STOP_FIXES) {
      const list = stopList.filter((st) => st.name === name);
      if (!list.length) { log(`[mini] stop fix: no ${name}`); continue; }
      const [mx, my] = warp(...real);
      let R = null;
      for (const r of kept) {
        if (names[r.n] !== street || r.u || r.b) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4), [px, py, d] = closestOnSegment(mx, my, ax, ay, bx, by);
          if (!R || d < R.d) { const L = Math.hypot(bx - ax, by - ay) || 1; R = { x: px, y: py, d, ux: (bx - ax) / L, uy: (by - ay) / L, w: r.w }; }
        }
      }
      if (!R) continue;
      // The side the real point is on: travel there keeps the shelter on its right.
      const side = Math.sign((mx - R.x) * -R.uy + (my - R.y) * R.ux) || 1, nx = -R.uy * side, ny = R.ux * side;
      const st = list[0], off = Math.hypot(st.x - st.cx, st.y - st.cy) || R.w / 2 + 1.2;
      const dx = -ny, dy = nx, rx = dy, ry = -dx;
      // (The old ring in its own frame, u along travel, v out from the road, set down again in the new one.)
      const ring = [];
      for (let k = 0; k < st.ring.length; k += 2) {
        const ox = st.ring[k] - st.x, oy = st.ring[k + 1] - st.y, u = ox * st.dx + oy * st.dy, v = ox * st.dy - oy * st.dx;
        ring.push(R.x + nx * off + dx * u + rx * v, R.y + ny * off + dy * u + ry * v);
      }
      Object.assign(st, { x: R.x + nx * off, y: R.y + ny * off, cx: R.x, cy: R.y, dx, dy, face: Math.atan2(-ry, -rx), ring });
      for (const other of list.slice(1)) stopList.splice(stopList.indexOf(other), 1);
      log(`[mini] stop fix: ${name} to (${st.x.toFixed(1)},${st.y.toFixed(1)}), ${list.length - 1} taken out`);
    }
  }
  // (And a way along the pavement behind each shelter, so no house is built against its back wall and the shop doors
  // behind it stay open: 公交候车亭 stand at the kerb with the pavement going on behind, R43.)
  for (const st of stopList) {
    occ.fill([st.ring], 1, 0.5);
    if (st.island) continue;
    const rx = st.dy, ry = -st.dx, L = 7.2 / 2 + 0.6, D = 1.7 / 2;
    const back = [[-L, D], [L, D], [L, D + 1.6], [-L, D + 1.6]].flatMap(([u, v]) => [st.x + st.dx * u + rx * v, st.y + st.dy * u + ry * v]);
    occ.fill([back], 1, 0.3);
  }
  const busStops = stopList.flatMap((st) => [
    r1(st.x), r1(st.y), Math.round(st.face * 1000) / 1000, nameIndex(st.name), st.sub ? nameIndex(st.sub) : -1, st.routes.length ? nameIndex(st.routes.join(' ')) : -1,
  ]);
  log(`[mini] bus stops ${stopList.length} (${stopList.filter((st) => st.real).length} real): ${stopList.map((st) => st.name + (st.real ? '*' : '')).join(' ')}`);

  const rigid = (x, y, c, cn, th) => {
    const co = Math.cos(th), si = Math.sin(th), dx = x - c[0], dy = y - c[1];
    return [cn[0] + dx * co - dy * si, cn[1] + dx * si + dy * co];
  };
  const moveFlat = (p, c, cn, th) => {
    const out = [];
    for (let i = 0; i < p.length; i += 2) { const [x, y] = rigid(p[i], p[i + 1], c, cn, th); out.push(r1(x), r1(y)); }
    return out;
  };

  /** Kept OSM buildings as output records, plus rings for the streetscape. */
  const outBuildings = [];
  /** The parts after keptBuildings add and drop buildings only through these (a building marked gone, cut or raised in place is not counted). */
  const addBuilding = (...a) => outBuildings.push(...a), spliceBuildings = (...a) => outBuildings.splice(...a);
  /** Houses as oriented boxes: [cx, cy, ang, hl, hw, h]. */
  const outHouses = [];
  /** The parts after add and drop houses only through these. */
  const addHouse = (...a) => outHouses.push(...a), spliceHouses = (...a) => outHouses.splice(...a);
  const place = (b, p, hl, extra) => outBuildings.push({ ...b, p, ...(hl ? { hl } : {}), ...extra });

  // Patch buildings shrink with their patch, the station follows the warp, the rest wait their turn.
  const fabric = [];
  let station = null;
  const r2 = (v) => Math.round(v * 100) / 100;
  core.buildings.forEach((b, i) => {
    const c = ringCentre(b.p);
    const P = patchAt(c[0], c[1]);
    if (P) {
      const mv = (p) => {
        const out = [];
        for (let k = 0; k < p.length; k += 2) { const [x, y] = inPatchMap(P, p[k], p[k + 1]); out.push(r1(x), r1(y)); }
        return out;
      };
      const o = {};
      if (b.g) { const [gx, gy] = inPatchMap(P, b.g[0], b.g[1]); o.g = [r1(gx), r1(gy), b.g[2], r2(b.g[3] * P.k), r2(b.g[4] * P.k), b.g[5]]; }
      if (b.pg) { const [gx, gy] = inPatchMap(P, b.pg[0], b.pg[1]); o.pg = [r1(gx), r1(gy), r2(b.pg[2] * P.k), b.pg[3]]; }
      place(b, mv(b.p), b.hl?.map(mv), o);
      return;
    }
    if (nameOf(b.n) === STATION) {
      const p = warpFlat(b.p, true, 10, 0.5);
      station = { ...b, p };
      delete station.hl;
      outBuildings.push(station);
      occ.fill([p], 1, 3);
      return;
    }
    fabric.push({ kind: 'osm', b, c, prio: (b.n != null ? 2 : 0) + (b.s === STYLE.TEMPLE || b.s === STYLE.PAGODA ? 1 : 0) + hash01(i) });
  });
  for (let i = 0; i + 6 < core.infill.length; i += 7) {
    const [cx, cy, ang, hl, hw, h] = core.infill.slice(i, i + 6);
    const P = patchAt(cx, cy);
    if (P) { const [x, y] = inPatchMap(P, cx, cy); outHouses.push([r1(x), r1(y), ang, r2(hl * P.k), r2(hw * P.k), h]); continue; }
    fabric.push({ kind: 'house', box: [cx, cy, ang, hl, hw, h], prio: hash01(i + 7777777) });
  }
  const boxRing = (cx, cy, ang, hl, hw) => {
    const c = Math.cos(ang), s = Math.sin(ang), out = [];
    for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) out.push(cx + u * c - v * s, cy + u * s + v * c);
    return out;
  };
  // The ground of the streets (carriageway, pavement) where no building may stand, as segments with how far
  // they reach from the centre line (ISSUES B28).
  const fronts = new BoxGrid(20);
  /** (Again after a lane is moved: the 现实表's first rows, sweep-plan 第 5 步.) */
  const fillFronts = () => {
    fronts.cells.clear();
    for (const r of kept) {
      if (r.k > 3 || r.b || r.u) continue;
      const reach = r.w / 2 + frontOf(r) - 0.2;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4);
        fronts.add(Math.min(ax, bx) - reach, Math.min(ay, by) - reach, Math.max(ax, bx) + reach, Math.max(ay, by) + reach, { ax, ay, bx, by, reach, r });
      }
    }
  };
  fillFronts();
  /** How far the ring reaches into a street's ground at most, and the way out of it there (a unit vector). */
  const intrusion = (p) => {
    let worst = { d: 0, ux: 0, uy: 0 };
    const n = p.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, L = Math.hypot(p[2 * j] - p[2 * i], p[2 * j + 1] - p[2 * i + 1]), steps = Math.max(1, Math.ceil(L / 0.5));
      for (let k = 0; k < steps; k++) {
        const x = p[2 * i] + ((p[2 * j] - p[2 * i]) * k) / steps, y = p[2 * i + 1] + ((p[2 * j + 1] - p[2 * i + 1]) * k) / steps;
        for (const sg of fronts.near(x, y, 0)) {
          const [cx, cy, d] = closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by);
          if (sg.reach - d > worst.d) worst = { d: sg.reach - d, ux: (x - cx) / (d || 1), uy: (y - cy) / (d || 1), r: sg.r };
        }
      }
    }
    return worst;
  };
  const STREET_TOL = 0.3;
  // Patch buildings were placed without checks, and the patch shrinks while the streets through it don't:
  // the unnamed ones standing on a street or its pavement are dropped; the named halls and gates are
  // moved straight back off it, to the back of the pavement (B28: 狮子林 on 潘儒巷, 文庙 on 人民路).
  {
    const TOL = STREET_TOL, MAX_MOVE = 4.5;
    let dropped = 0, moved = 0;
    const stuck = [];
    for (let i = outBuildings.length - 1; i >= 0; i--) {
      const b = outBuildings[i];
      if (b === station) continue;
      let hit = intrusion(b.p);
      if (hit.d <= TOL) continue;
      // (A museum's wings step back too, as one with its named halls: 苏州博物馆's corner on 齐门路, ISSUES R42.)
      const wing = b.s === STYLE.MUSEUM;
      if (b.n == null && !wing && b.s !== STYLE.PAGODA && b.s !== STYLE.TEMPLE) { outBuildings.splice(i, 1); dropped++; continue; }
      // A named one steps back, a few times over (a corner can stand on two streets).
      let tx = 0, ty = 0;
      for (let round = 0; round < 4 && hit.d > 0.05; round++) {
        tx += hit.ux * (hit.d + 0.05); ty += hit.uy * (hit.d + 0.05);
        hit = intrusion(b.p.map((v, k) => v + (k % 2 ? ty : tx)));
      }
      if ((Math.hypot(tx, ty) > MAX_MOVE || hit.d > TOL) && b.n == null && wing) { outBuildings.splice(i, 1); dropped++; continue; }
      if (Math.hypot(tx, ty) > MAX_MOVE || hit.d > TOL) { stuck.push(`${nameOf(b.n) || '塔寺'} ${hit.d.toFixed(1)} m`); continue; }
      b.p = b.p.map((v, k) => r1(v + (k % 2 ? ty : tx)));
      if (b.hl) b.hl = b.hl.map((h) => h.map((v, k) => r1(v + (k % 2 ? ty : tx))));
      if (b.g) b.g = [r1(b.g[0] + tx), r1(b.g[1] + ty), ...b.g.slice(2)];
      if (b.pg) b.pg = [r1(b.pg[0] + tx), r1(b.pg[1] + ty), ...b.pg.slice(2)];
      moved++;
    }
    for (let i = outHouses.length - 1; i >= 0; i--) {
      const [cx, cy, ang, hl, hw] = outHouses[i];
      if (intrusion(boxRing(cx, cy, ang, hl, hw)).d > TOL) { outHouses.splice(i, 1); dropped++; }
    }
    log(`[mini] patch buildings on a street or its pavement: ${dropped} dropped, ${moved} named ones moved back${stuck.length ? `, left where they were: ${stuck.join('、')}` : ''}`);
  }
  // 北寺塔 (B152): the patch shrinks the temple about 0.67 while 人民路 keeps its width, and the pagoda had come within
  // 3.7 m of the pavement's back (real 12 m, 百度全景 2022-09: the yellow wall on the pavement, the pagoda far behind it
  // among the trees). It moves on its own straight away from 人民路 until 6.6 m clear, by 4 m at most, nothing else in its way.
  {
    const pb = outBuildings.find((b) => b.s === STYLE.PAGODA && nameOf(b.n) === '北寺塔');
    const segs = kept.filter((r) => nameOf(r.n) === '人民路' && !r.b && !r.u && r.k <= 3).flatMap((r) => {
      const out = [], reach = r.w / 2 + frontOf(r);
      for (let j = 0; j + 3 < r.p.length; j += 2) out.push([...r.p.slice(j, j + 4), reach]);
      return out;
    });
    const gap = (p) => {
      let best = { g: Infinity, ux: 0, uy: 0 };
      for (let i = 0; i + 1 < p.length; i += 2) for (const [ax, ay, bx, by, reach] of segs) {
        const [cx, cy, d] = closestOnSegment(p[i], p[i + 1], ax, ay, bx, by);
        if (d - reach < best.g) best = { g: d - reach, ux: (p[i] - cx) / (d || 1), uy: (p[i + 1] - cy) / (d || 1) };
      }
      return best;
    };
    if (pb && segs.length) {
      const g0 = gap(pb.p), want = 6.6;
      let moved = 0;
      if (g0.g < want) for (let d = Math.min(4, want - g0.g + 0.05); d >= 2; d -= 0.5) {
        const tx = g0.ux * d, ty = g0.uy * d, ring = pb.p.map((v, k) => r1(v + (k % 2 ? ty : tx))), R = unflat(ring);
        if (intrusion(ring).d > STREET_TOL || outBuildings.some((o) => o !== pb && ringsOverlap(R, unflat(o.p)))) continue;
        pb.p = ring;
        if (pb.hl) pb.hl = pb.hl.map((h) => h.map((v, k) => r1(v + (k % 2 ? ty : tx))));
        if (pb.g) pb.g = [r1(pb.g[0] + tx), r1(pb.g[1] + ty), ...pb.g.slice(2)];
        if (pb.pg) pb.pg = [r1(pb.pg[0] + tx), r1(pb.pg[1] + ty), ...pb.pg.slice(2)];
        for (let i = outHouses.length - 1; i >= 0; i--) if (ringsOverlap(R, unflat(boxRing(...outHouses[i].slice(0, 5))))) outHouses.splice(i, 1);
        moved = d;
        break;
      }
      log(`[mini] 北寺塔离人民路人行道后沿 ${g0.g.toFixed(1)} m${moved ? `，往后挪 ${moved.toFixed(1)} m 到 ${gap(pb.p).g.toFixed(1)} m` : g0.g < want ? '，挪不动' : ''}`);
    }
  }
  // Mark the rest so nothing overlaps them.
  for (const b of outBuildings) occ.fill([b.p], 1, 0.8);
  for (const [cx, cy, ang, hl, hw] of outHouses) occ.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.8);

  return { occ, occFill, occStroke, bankStrips, bankTrees, bankPlants, bankLanterns, riverTrees, riverLanterns,
    plantedBeds, stopList, busStops, rigid, moveFlat, outBuildings, addBuilding, spliceBuildings, outHouses, addHouse,
    spliceHouses, place, fabric, station, r2, boxRing, fronts, fillFronts, intrusion, STREET_TOL };
}
