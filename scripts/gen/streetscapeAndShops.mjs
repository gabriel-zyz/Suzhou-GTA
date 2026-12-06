// buildStreetscape: shopfronts and shop names, signs, trees, lamps, parked vehicles.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, streetBuildings, streetHouses, kept, waterPolys, waterLines, green, raw, fromLonLat, nameOf, keyOf,
//   inTownNew, frontage, cityWalls, CITY_WALL_FOOT, wallStairLines, WALL_STAIR, gardenWalls, gateGround, stopList,
//   Raster, gridBounds, bankStrips, inLeqiao, bankTrees, bankPlants, gardenTrees, PAVED_CAR_LANE, onMoatDeck,
//   bankLanterns, wet, gqCourt, log, gqTrees, xiangmenSquare, XIANGMEN_SQUARE, renhengSquare, renhengGrove,
//   civicKeepOut, civicTrees, pingjiangTrees, sudaGate, SUDA, rockeries, roadTableStretches, outBuildings, outHouses, lotCars,
//   boxRing, names, ROAD_TABLE_LIST, roadProfiles, riverTrees, riverLanterns, museumGate, scenicGates, gqNames,
//   station, STATION, archways
// Changes (what it changes itself; not what it hands to a function, nor a list's members): —
// Gives: street, lanterns (kept on soFar: the parts after assign it)
import { SIGN, STYLE, TREE, TREE_STRIDE, buildStreetscape } from '../lib/streetscape.mjs';
import { STD, frontOf } from '../lib/roadStandard.mjs';
import { closestOnSegment, hash01, pointInRing, r1, unflat } from '../lib/geometry.mjs';
import { arcAt as roadArcAt, roadTableParts, rowRoadAt as rowRoadAtNow, TREE_SLACK } from '../lib/roadCheck.mjs';
import { core as PANO_CORE } from '../lib/baiduPano.mjs';

export async function streetscapeAndShops(soFar) {
  const { lap, streetBuildings, streetHouses, kept, waterPolys, waterLines, green, raw, fromLonLat, nameOf, keyOf,
    inTownNew, frontage, cityWalls, CITY_WALL_FOOT, wallStairLines, WALL_STAIR, gardenWalls, gateGround, stopList,
    Raster, gridBounds, bankStrips, inLeqiao, bankTrees, bankPlants, gardenTrees, PAVED_CAR_LANE, onMoatDeck,
    bankLanterns, wet, gqCourt, log, gqTrees, xiangmenSquare, XIANGMEN_SQUARE, renhengSquare, renhengGrove,
    civicKeepOut, civicTrees, pingjiangTrees, sudaGate, SUDA, rockeries, roadTableStretches, outBuildings, outHouses, lotCars,
    boxRing, names, ROAD_TABLE_LIST, roadProfiles, riverTrees, riverLanterns, museumGate, scenicGates, gqNames,
    station, STATION, archways } = soFar;
  lap('buildStreetscape 及店名');
  const street = buildStreetscape([...streetBuildings, ...streetHouses], {
    roads: kept,
    waterPolys: waterPolys.map((w) => ({ ring: unflat(w.p) })),
    waterLines,
    green: green.map((g) => ({ ring: unflat(g.p), k: g.k })),
    rawElements: raw.elements,
    project: (el) => fromLonLat(el.lon, el.lat),
    // Which shop goes where goes by street name and by real places (lib/shopAssign.mjs); distances shrink with the blocks.
    streetName: (r) => nameOf(r.n) || null,
    // (And by the 现实表's key, an unnamed lane's sk too: whose own street a table's house faces, B146.)
    tableKey: (r) => keyOf(r) || null,
    locate: ([lon, lat]) => fromLonLat(lon, lat),
    playable: inTownNew,
    // (The street walls along the fronts, 2 m pieces: no shop opens behind one, R43.)
    streetWalls: frontage.walls,
    // (And the city walls, 阊门's and 相门's: half as thick as CITY_WALL.foot in landmarkGates.ts, and a stride; the gates'
    // bases and towers (gateGround); the garden walls.)
    cityWalls: [...cityWalls.map((l) => ({ p: l, reach: CITY_WALL_FOOT + 0.35 })), ...wallStairLines.map((l) => ({ p: l, reach: WALL_STAIR.width / 2 + 0.35 })), ...gardenWalls.map((l) => ({ p: l, reach: 0.5 }))],
    blockedAt: (x, y) => gateGround.get(x, y) !== 0,
    scale: 0.6,
    laneMouth: 30,
    // Lanes lined with shops all the way (百度全景 2014-2022, ISSUES B36): round 观前街, 人民路 and 十全街.
    shopLanes: new Set(['邵磨针巷', '富仁坊巷', '吴趋坊', '定慧寺巷', '八宝街', '碧凤坊', '乔司空巷', '旧学前', '嘉馀坊', '珍珠弄',
      '施相公弄', '平安坊', '闾巷', '憩桥巷', '吉由巷', '诗巷', '塔倪巷', '大井巷', '观巷', '九胜巷', '蔡汇河头']),
    // Nearly every street-facing ground floor is a shop. Not in the lanes: they are white walls and houses, the
    // odd shop near where they open onto a street (百度全景 2014-2022, ISSUES B36).
    shopChance: {
      [STYLE.TRADITIONAL]: [0.95, 0.95, 0.15, 1, 0],
      [STYLE.MODERN]: [0.9, 0.9, 0.15, 1, 0],
      [STYLE.COMMERCIAL]: [1, 1, 1, 1, 0],
    },
  });
  /** Lantern lamps ([x, y, armAngle] each): 干将河's banks and the 乐桥 cutting. */
  let lanterns = [];
  // Nothing stands inside a bus shelter.
  {
    const clearOfStops = (x, y) => !stopList.some((st) => Math.abs(st.x - x) < 6 && Math.abs(st.y - y) < 6 && Math.hypot(st.x - x, st.y - y) < 5.5);
    const filter = (arr, stride) => {
      const out = [];
      for (let i = 0; i + stride - 1 < arr.length; i += stride) if (clearOfStops(arr[i], arr[i + 1])) out.push(...arr.slice(i, i + stride));
      return out;
    };
    // The street and canal trees the streetscape put on 干将河's banks give way to the willows and
    // the replanting; none grow along the 乐桥 cutting. The street lamps on the banks and along the
    // cutting give way to the lantern lamps.
    const banks = new Raster(gridBounds, 0.5);
    for (const ring of bankStrips) banks.fill([ring], 1, 1);
    const offBanks = [];
    for (let i = 0; i + TREE_STRIDE - 1 < street.trees.length; i += TREE_STRIDE) {
      const x = street.trees[i], y = street.trees[i + 1];
      if (!banks.get(x, y) && !inLeqiao(x, y)) offBanks.push(...street.trees.slice(i, i + TREE_STRIDE));
    }
    street.trees = filter([...offBanks, ...bankTrees, ...bankPlants, ...gardenTrees], TREE_STRIDE);
    // No tree stands on a carriageway, and none on a bridge (whose deck is wider than its road). A pedestrian street
    // with a row of its own (宫巷, STREET_TREES) keeps it where no cars go: the trees stand in its paving (ISSUES G10).
    // South of 碧凤坊 cars drive one way down 宫巷, in a lane about 6 m wide in the middle of the paving with cars parked
    // either side (全景 2016-19): only that lane is kept clear (PAVED_CAR_LANE, as src/dev/checks.ts; R43).
    const decks = new Raster(gridBounds, 0.5);
    for (const r of kept) {
      const paved = r.s === STD.PEDESTRIAN && r.pt >= 0 && !r.b;
      if (paved && r.o) decks.strokeLine(r.p, Math.min(r.w / 2, PAVED_CAR_LANE / 2) + 0.2);
      else if (!paved) decks.strokeLine(r.p, r.w / 2 + (r.b ? 1.6 : 0.2));
    }
    street.trees = street.trees.filter((_, i, arr) => !decks.get(arr[i - (i % TREE_STRIDE)], arr[i - (i % TREE_STRIDE) + 1]) && !onMoatDeck(arr[i - (i % TREE_STRIDE)], arr[i - (i % TREE_STRIDE) + 1]));
    street.lamps = filter(street.lamps, 3).filter((_, i, arr) => !inLeqiao(arr[i - (i % 3)], arr[i - (i % 3) + 1]) && !banks.get(arr[i - (i % 3)], arr[i - (i % 3) + 1]));
    // Lantern lamps along the top of the 乐桥 cutting's outer walls, between the balustrade and the slip road.
    const cutLanterns = [];
    for (const r of kept) {
      if (!r.u) continue;
      const pts = unflat(r.p);
      if (r.o < 0) pts.reverse();
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1], L = Math.hypot(bx - ax, by - ay);
        if (L < 1) continue;
        const tx = (bx - ax) / L, ty = (by - ay) / L, off = r.w / 2 + 0.35 + 1.45;
        for (let t = L / 2 % 22; t < L; t += 22) {
          const x = ax + tx * t + ty * off, y = ay + ty * t - tx * off;
          if (decks.get(x, y) || cutLanterns.some((_, k) => k % 3 === 0 && Math.hypot(cutLanterns[k] - x, cutLanterns[k + 1] - y) < 12)) continue;
          cutLanterns.push(r1(x), r1(y), Math.round(Math.atan2(-tx, ty) * 1000) / 1000);
        }
      }
    }
    lanterns = filter([...bankLanterns, ...cutLanterns], 3).filter((_, i, arr) => !decks.get(arr[i - (i % 3)], arr[i - (i % 3) + 1]));
    // Lantern lamps down both sides of the pedestrian streets, 1.2 m in from the shopfronts, every 20 m
    // and staggered side to side; none where a street for traffic crosses, and none out in another paved
    // street a side street runs into (步行街 and 洙泗巷 into 观前街: their line goes on to its centre, R38).
    const traffic = new Raster(gridBounds, 0.5);
    for (const r of kept) if (r.k <= 2) traffic.strokeLine(r.p, r.w / 2 + 2.5);
    const pavedRoads = kept.filter((r) => (r.s === STD.PEDESTRIAN || r.s === STD.STONE || r.s === STD.OLD_LANE) && !r.b);
    const inOtherPaved = (x, y, r) => pavedRoads.some((o) => {
      if (o === r || (o.n != null && o.n >= 0 && o.n === r.n)) return false;
      for (let i = 0; i + 3 < o.p.length; i += 2) if (closestOnSegment(x, y, o.p[i], o.p[i + 1], o.p[i + 2], o.p[i + 3])[2] < o.w / 2 - 0.6) return true;
      return false;
    });
    const pedLanterns = [];
    for (const r of kept) {
      if (r.s !== STD.PEDESTRIAN || r.b || r.w < 6) continue;
      const pts = unflat(r.p), off = r.w / 2 - 1.2;
      for (const side of [1, -1]) {
        let carry = side > 0 ? 6 : 16;
        for (let i = 0; i + 1 < pts.length; i++) {
          const [ax, ay] = pts[i], [bx, by] = pts[i + 1], L = Math.hypot(bx - ax, by - ay);
          if (L < 0.5) continue;
          const tx = (bx - ax) / L, ty = (by - ay) / L;
          for (let t = carry; t < L; t += 20) {
            const x = ax + tx * t - ty * off * side, y = ay + ty * t + tx * off * side;
            if (!traffic.get(x, y) && !wet.get(x, y) && !inOtherPaved(x, y, r)) pedLanterns.push(r1(x), r1(y), Math.round(Math.atan2(tx * side, -ty * side) * 1000) / 1000);
          }
          carry = (((carry - L) % 20) + 20) % 20;
        }
      }
    }
    lanterns.push(...filter(pedLanterns, 3));
    // 观前街's big round planters (each a young tree in a red or green tub), down both sides 2.6 m in from
    // the shopfronts, every 24 m, between the lanterns; none on its bridge or where traffic crosses.
    // 玄妙观's forecourt is open paving: nothing of the streetscape's stands on it.
    const inCourt = (x, y) => gqCourt.some((ring) => pointInRing([x, y], unflat(ring)));
    const offCourt = (arr, stride) => arr.filter((_, i) => !inCourt(arr[i - (i % stride)], arr[i - (i % stride) + 1]));
    street.trees = offCourt(street.trees, TREE_STRIDE);
    street.lamps = offCourt(street.lamps, 3);
    street.vehicles = offCourt(street.vehicles, 5);
    lanterns = offCourt(lanterns, 3);
    // 桃花坞大街 west of 中街路 is lit by 宫灯 lamps, two square lanterns on a short cross-arm along the kerb (全景 2022-09
    // #7, #9, #13, #16; B3 road re-sweep): its street lamps become lantern lamps, the arm turned along the street.
    {
      const tw = kept.filter((r) => nameOf(r.n) === '桃花坞大街' && r.o && r.s !== 3 && !r.b);
      const keepL = [];
      let n = 0;
      for (let i = 0; i + 2 < street.lamps.length; i += 3) {
        const [x, y, a] = street.lamps.slice(i, i + 3);
        const near = tw.some((r) => { for (let j = 0; j + 3 < r.p.length; j += 2) if (closestOnSegment(x, y, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3])[2] < r.w / 2 + 4.5) return true; return false; });
        if (near) { lanterns.push(x, y, Math.round((a + Math.PI / 2) * 1000) / 1000); n++; } else keepL.push(x, y, a);
      }
      street.lamps = keepL;
      log(`[mini] 桃花坞大街宫灯路灯 ${n} 盏`);
    }
    let planters = 0;
    // The gates' posts on 观前街 (guanqian.mjs: a lone post's middle, a gate's two end posts) keep the planters 1.5 m off:
    // the west mouth's inner posts stand on the planters' line (ISSUES B225).
    const gatePosts = [];
    // (And off the way through a gate, its width 8 m either side: one stood 5 m before the middle of 宫巷's 牌坊, in the lane's line, judges b229.)
    const gateSpans = [];
    for (let i = 0; i + 4 < (archways ?? []).length; i += 5) {
      const [x, y, a, span, kind] = archways.slice(i, i + 5);
      if (kind === 3) { gatePosts.push([x, y]); continue; }
      for (const s of [-1, 1]) gatePosts.push([x + Math.cos(a) * s * span / 2, y + Math.sin(a) * s * span / 2]);
      gateSpans.push([x, y, a, span]);
    }
    for (const r of kept) {
      if (nameOf(r.n) !== '观前街' || r.b || r.k !== 3) continue;
      const pts = unflat(r.p), off = r.w / 2 - 2.6;
      for (const side of [1, -1]) {
        let carry = side > 0 ? 16 : 4;
        for (let i = 0; i + 1 < pts.length; i++) {
          const [ax, ay] = pts[i], [bx, by] = pts[i + 1], L = Math.hypot(bx - ax, by - ay);
          if (L < 0.5) continue;
          const tx = (bx - ax) / L, ty = (by - ay) / L;
          for (let t = carry; t < L; t += 24) {
            const x = ax + tx * t - ty * off * side, y = ay + ty * t + tx * off * side;
            if (traffic.get(x, y) || wet.get(x, y) || inCourt(x, y) || gatePosts.some(([px, py]) => Math.hypot(x - px, y - py) < 1.5) || gateSpans.some(([gx, gy, a, span]) => { const dx = x - gx, dy = y - gy; return Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) < span / 2 + 0.5 && Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) < 8; })) continue;
            street.trees.push(r1(x), r1(y), Math.round((0.9 + hash01(Math.round(x * 13 + y * 7)) * 0.25) * 100) / 100, TREE.PLANTER);
            planters++;
          }
          carry = (((carry - L) % 24) + 24) % 24;
        }
      }
    }
    street.trees.push(...gqTrees);
    log(`[mini] 观前街: ${planters} planters`);
    // 相门广场: the lawn's trees go; young camphors stand in rows across the paving, each in a low square
    // granite planter (pavedStreets.ts draws them).
    if (xiangmenSquare) {
      const sq = unflat(xiangmenSquare), inSq = (x, y) => pointInRing([x, y], sq);
      street.trees = street.trees.filter((_, i, arr) => !inSq(arr[i - (i % TREE_STRIDE)], arr[i - (i % TREE_STRIDE) + 1]));
      street.lamps = street.lamps.filter((_, i, arr) => !inSq(arr[i - (i % 3)], arr[i - (i % 3) + 1]));
      const { gap, inset } = XIANGMEN_SQUARE;
      // In rows square to 干将东路 (the square's longest edge).
      let ang = 0, longest = 0;
      for (let i = 0; i < sq.length; i++) {
        const [ax, ay] = sq[i], [bx, by] = sq[(i + 1) % sq.length], L = Math.hypot(bx - ax, by - ay);
        if (L > longest) { longest = L; ang = Math.atan2(by - ay, bx - ax); }
      }
      const c = Math.cos(ang), sn = Math.sin(ang), [ox, oy] = sq[0];
      const edgeDist = (x, y) => Math.min(...sq.map((p, i) => closestOnSegment(x, y, p[0], p[1], sq[(i + 1) % sq.length][0], sq[(i + 1) % sq.length][1])[2]));
      let n = 0;
      for (let u = -200; u <= 200; u += gap) for (let v = -200; v <= 200; v += gap) {
        const x = ox + u * c - v * sn, y = oy + u * sn + v * c;
        if (!inSq(x, y) || edgeDist(x, y) < inset || wet.get(x, y) || traffic.get(x, y) || gateGround.get(x, y)) continue;
        street.trees.push(r1(x), r1(y), Math.round((0.55 + hash01(Math.round(x * 13 + y * 7)) * 0.15) * 100) / 100, TREE.CAMPHOR);
        n++;
      }
      log(`[mini] 相门广场: ${n} trees in planters`);
    }
    // 仁恒仓街's square: its grove of camphors, close set (the satellite); nothing else of the streetscape's on it.
    if (renhengSquare) {
      const sq = unflat(renhengSquare), inSq = (x, y) => pointInRing([x, y], sq);
      street.trees = street.trees.filter((_, i, arr) => !inSq(arr[i - (i % TREE_STRIDE)], arr[i - (i % TREE_STRIDE) + 1]));
      street.lamps = street.lamps.filter((_, i, arr) => !inSq(arr[i - (i % 3)], arr[i - (i % 3) + 1]));
      street.vehicles = street.vehicles.filter((_, i, arr) => !inSq(arr[i - (i % 5)], arr[i - (i % 5) + 1]));
      const { at: [gx, gy], r } = renhengGrove;
      let n = 0;
      for (let dx = -r; dx <= r; dx += 4) for (let dy = -r; dy <= r; dy += 4) {
        const j = hash01(Math.round((gx + dx) * 7) * 131 + Math.round((gy + dy) * 7));
        const x = gx + dx + (j - 0.5) * 1.6, y = gy + dy + (hash01(j * 1e6) - 0.5) * 1.6;
        if (Math.hypot(x - gx, y - gy) > r || !inSq(x, y) || traffic.get(x, y)) continue;
        street.trees.push(r1(x), r1(y), Math.round((0.75 + j * 0.25) * 100) / 100, TREE.CAMPHOR);
        n++;
      }
      log(`[mini] 仁恒仓街 square: ${n} trees in the grove`);
    }
    // The landmarks made again (B60): nothing of the streetscape's on their squares, tracks and courtyards; their own trees.
    if (civicKeepOut.length) {
      const rings = civicKeepOut.map(unflat), inside = (x, y) => rings.some((R) => pointInRing([x, y], R));
      street.trees = street.trees.filter((_, i, arr) => !inside(arr[i - (i % TREE_STRIDE)], arr[i - (i % TREE_STRIDE) + 1]));
      street.lamps = street.lamps.filter((_, i, arr) => !inside(arr[i - (i % 3)], arr[i - (i % 3) + 1]));
      street.vehicles = street.vehicles.filter((_, i, arr) => !inside(arr[i - (i % 5)], arr[i - (i % 5) + 1]));
    }
    // (平江路's river trees with their trunks whitewashed a metre and more up, the painted kinds: ISSUES B234, 一级清单第
    // 5 项, pj_commons_23 _24, pj_pano_南段_2017a. The willows are left as they are.)
    const PAINTED = new Map([[TREE.CAMPHOR, TREE.CAMPHOR_STREET], [TREE.PLANE, TREE.PLANE_STREET]]);
    for (let i = 3; i < pingjiangTrees.length; i += TREE_STRIDE) pingjiangTrees[i] = PAINTED.get(pingjiangTrees[i]) ?? pingjiangTrees[i];
    street.trees.push(...civicTrees, ...pingjiangTrees);
    // 平江路's lamps (ISSUES B234; 一级清单第 11 项; pj_pano_南段_2017a, pj_pano_钮家巷口): black iron posts with a square
    // lantern on top, in the line of the river trees, about every 17 m: halfway between two neighbouring trees, off the
    // slabs and the doors (props.ts draws the lanterns standing on 平江路 in this shape).
    {
      // (Not in front of a bridge's flight or across a lane's mouth: 3.5 m clear of the lanes, the bridges among them.)
      const laneSegs = kept.filter((r) => r.k >= 1 && r.k <= 2 && !r.u && nameOf(r.n) !== '平江路').flatMap((r) => { const o = []; for (let i = 0; i + 3 < r.p.length; i += 2) o.push([...r.p.slice(i, i + 4), r.w / 2 + 3.5]); return o; });
      let since = 12, n = 0;
      for (let i = 0; i + 2 * TREE_STRIDE - 1 < pingjiangTrees.length; i += TREE_STRIDE) {
        const [ax, ay] = pingjiangTrees.slice(i, i + 2), [bx, by] = pingjiangTrees.slice(i + TREE_STRIDE, i + TREE_STRIDE + 2);
        const gap = Math.hypot(bx - ax, by - ay);
        if (gap > 9) { since = 12; continue; }
        since += gap;
        if (since < 16 || gap < 3) continue;
        const mx = (ax + bx) / 2, my = (ay + by) / 2;
        if (laneSegs.some(([px, py, qx, qy, reach]) => closestOnSegment(mx, my, px, py, qx, qy)[2] < reach)) continue;
        lanterns.push(r1((ax + bx) / 2), r1((ay + by) / 2), Math.round(Math.atan2(by - ay, bx - ax) * 1000) / 1000);
        since = 0; n++;
      }
      log(`[mini] 平江路路灯 ${n} 盏 (B234)`);
    }
    // 丁3's car parks' cars (osmGrounds.mjs), after the keep-out above that clears their lots.
    street.vehicles.push(...lotCars);
    // Nothing stands on 相门's wall or in 苏州大学's forecourt, but the old ginkgo by the gatehouse.
    const offGates = (arr, stride) => arr.filter((_, i) => !gateGround.get(arr[i - (i % stride)], arr[i - (i % stride) + 1]));
    street.trees = offGates(street.trees, TREE_STRIDE);
    street.lamps = offGates(street.lamps, 3);
    street.vehicles = offGates(street.vehicles, 5);
    lanterns = offGates(lanterns, 3);
    if (sudaGate) {
      const { x, y, ang } = sudaGate, c = Math.cos(ang), sn = Math.sin(ang), u = -(SUDA.drive / 2 + 10), w = -2;
      street.trees.push(r1(x + c * u - sn * w), r1(y + sn * u + c * w), 1.15, TREE.GINKGO);
    }
    log(`[mini] lantern lamps: ${bankLanterns.length / 3} on 干将河's banks, ${cutLanterns.length / 3} along the 乐桥 cutting, ${pedLanterns.length / 3} down the pedestrian streets`);
    street.vehicles = filter(street.vehicles, 5);
    // Nor in a garden wall.
    const walls = new Raster(gridBounds, 0.5);
    for (const w of gardenWalls) walls.strokeLine(w, 1);
    const offWalls = (arr, stride) => {
      const out = [];
      for (let i = 0; i + stride - 1 < arr.length; i += stride) if (!walls.get(arr[i], arr[i + 1])) out.push(...arr.slice(i, i + stride));
      return out;
    };
    street.trees = offWalls(street.trees, TREE_STRIDE);
    // Nor in a rockery (the garden planting already keeps clear of them; the parks' doesn't).
    const onRock = (x, y) => { for (let i = 0; i + 4 < rockeries.length; i += 5) if (Math.hypot(rockeries[i] - x, rockeries[i + 1] - y) < rockeries[i + 2] + 0.5) return true; return false; };
    street.trees = street.trees.filter((_, i, arr) => !onRock(arr[i - (i % TREE_STRIDE)], arr[i - (i % TREE_STRIDE) + 1]));
    street.lamps = offWalls(street.lamps, 3);
    street.vehicles = offWalls(street.vehicles, 5);
    // Along the planted belts the trees and lamps stand in the belt (planted by the game, greenBelts.ts),
    // not on the pavement; some stretches have none at all.
    // The streets whose kerb lamps are lantern lamps (kl: 人民路, 道前街, 百度全景 2021-22; ISSUES B58) have
    // them in place of the plain lamps, bare pavements notwithstanding (where there are belts, the lamps are in them).
    const kerbLamps = new Raster(gridBounds, 0.5);
    for (const r of kept) if (r.kl && !r.v) kerbLamps.strokeLine(r.p, r.w / 2 + 1.2);
    // (第 9 步能盖: a 路面表's 路灯 by stretch, over the way's kl: a lamp by a stretch of 宫灯 is a lantern lamp, by one of
    // 普通 a plain lamp, by one of 无 none. A lamp goes by the nearest way's stretch, within its pavement.)
    const tabled = roadTableStretches(kept);
    const tableLamp = (x, y) => {
      let best = null;
      for (const [way, list] of tabled) {
        // (Not the cutting's ways, down below the street (R70): its lamps are up on the street's.)
        if (way.u) continue;
        const at = roadArcAt(way.p, x, y), reach = way.w / 2 + frontOf(way) + 1.5;
        if (at.d > reach || (best && at.d - way.w / 2 >= best.edge)) continue;
        const st = list.find((q) => at.s >= q.from - 0.5 && at.s <= q.to + 0.5);
        best = { edge: at.d - way.w / 2, lamp: st?.lamp ?? null };
      }
      if (!best?.lamp) return null;
      // (Not a cross street's lamp: no other way nearer.)
      for (const r of kept) {
        if (tabled.has(r) || r.u || Math.abs(r.p[0] - x) > 400 || Math.abs(r.p[1] - y) > 400) continue;
        if (roadArcAt(r.p, x, y).d - r.w / 2 < best.edge - 0.5) return null;
      }
      return best.lamp;
    };
    const plainLamps = [];
    let kerbLanterns = 0, byTable = 0, dropped = 0;
    for (let i = 0; i + 2 < street.lamps.length; i += 3) {
      const lamp = street.lamps.slice(i, i + 3), want = tabled.size ? tableLamp(lamp[0], lamp[1]) : null;
      if (want) byTable++;
      if (want === '无') { dropped++; continue; }
      if (want === '宫灯' || (!want && kerbLamps.get(lamp[0], lamp[1]))) { lanterns.push(...lamp); kerbLanterns++; } else plainLamps.push(...lamp);
    }
    street.lamps = plainLamps;
    // (A stretch of 宫灯 or 普通 with no lamp along it — a lane's, which the streetscape never lit: lamps every 25 m down
    // it, at the back of its pavement or against its walls, the side kept clear of buildings and other carriageways.)
    let tableLit = 0;
    {
      const solidL = new Raster(gridBounds, 0.5);
      for (const b of outBuildings) solidL.fill([b.p], 1, 0.1);
      for (const [cx, cy, ang, hl, hw] of outHouses) solidL.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.1);
      const carriage = new Raster(gridBounds, 0.5);
      for (const r of kept) if (r.k <= 3 && !r.u) carriage.strokeLine(r.p, r.w / 2 + 0.15);
      // (Only a lamp of the kind the stretch wants counts: a cross street's of the other kind doesn't light it.)
      // (Nor a cross street's lamp: one nearer another named street's kerb than this way's, as the check reads it.)
      const named = kept.filter((o) => nameOf(o.n) && !o.u && o.k <= 3);
      const ownLamp = (way, lx, ly) => {
        const own = roadArcAt(way.p, lx, ly).d - way.w / 2;
        return !named.some((o) => nameOf(o.n) !== nameOf(way.n) && Math.abs(o.p[0] - lx) < 800 && roadArcAt(o.p, lx, ly).d - o.w / 2 < own + 0.5);
      };
      const lit = (x, y, R, arr, way) => {
        for (let i = 0; i + 2 < arr.length; i += 3) if (Math.abs(arr[i] - x) < R && Math.abs(arr[i + 1] - y) < R && Math.hypot(arr[i] - x, arr[i + 1] - y) < R && ownLamp(way, arr[i], arr[i + 1])) return true;
        return false;
      };
      const pointAt = (p, s) => {
        let t = 0;
        for (let i = 0; i + 3 < p.length; i += 2) {
          const L = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
          if (t + L >= s || i + 4 >= p.length) { const f = L ? Math.min(1, Math.max(0, (s - t) / L)) : 0; return [p[i] + (p[i + 2] - p[i]) * f, p[i + 1] + (p[i + 3] - p[i + 1]) * f, (p[i + 2] - p[i]) / (L || 1), (p[i + 3] - p[i + 1]) / (L || 1)]; }
          t += L;
        }
        return [p[0], p[1], 1, 0];
      };
      for (const [way, list] of tabled) {
        if (way.u) continue;
        for (const q of list) {
          if (q.lamp !== '宫灯' && q.lamp !== '普通') continue;
          const len = q.to - q.from, n = Math.max(1, Math.round(len / 25)), arr = q.lamp === '宫灯' ? lanterns : street.lamps;
          for (let k = 0; k < n; k++) {
            const s0 = q.from + (len * (k + 0.5)) / n;
            if (lit(...pointAt(way.p, s0).slice(0, 2), 14, arr, way)) continue;
            // (The middle of its share first, then nearer its ends; either side; a short stretch at a junction mouth has
            // the cross street's carriageway over most of it.)
            let done = false;
            for (const f of [0, 0.25, -0.25, 0.45, -0.45]) {
              const [px, py, tx, ty] = pointAt(way.p, s0 + (f * len) / n);
              const back = way.w / 2 + Math.max(0.25, frontOf(way) - 0.35);
              for (const side of k % 2 ? [-1, 1] : [1, -1]) {
                const x = px - ty * back * side, y = py + tx * back * side;
                if (carriage.get(x, y) || solidL.get(x, y) || !ownLamp(way, x, y)) continue;
                const ang = Math.round(Math.atan2(-tx * side, ty * side) * 1000) / 1000;
                arr.push(r1(x), r1(y), ang);
                tableLit++;
                done = true;
                break;
              }
              if (done) break;
            }
          }
        }
      }
    }
    // 观前街 (照片 2024-10, ISSUES B225): lit only by its own lamps down both sides; a cross lane's plain lamp at its mouth
    // (the streetscape's, or one a lane's 路面表 put up just above) stood out on the street's paving, where since the 2020 renovation there is none.
    {
      const gq = kept.filter((r) => nameOf(r.n) === '观前街' && r.s === STD.PEDESTRIAN);
      const onGq = (x, y) => gq.some((r) => { for (let i = 0; i + 3 < r.p.length; i += 2) if (closestOnSegment(x, y, r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3])[2] < r.w / 2 + 0.5) return true; return false; });
      street.lamps = street.lamps.filter((_, i, arr) => !onGq(arr[i - (i % 3)], arr[i - (i % 3) + 1]));
    }
    log(`[mini] ${kerbLanterns} lantern lamps at the kerbs (路面表 ${byTable} lamps by their stretch, ${dropped} left out, ${tableLit} put up where a stretch had none)`);
    // 行道树 by row (R65): a side the table has 无 loses the street trees standing along it (on its pavement or at its
    // back, as the check looks); a side with a kind, where none of that kind stands near, has its trees made that kind,
    // or, with none at all, a row of it planted every 8 m at the back of its kerb, clear of buildings, carriageways and
    // other streets' corners. Before the 现实表's 树 rows are answered (SWEEP_FINDS), so a corner tree a 现实表 wants
    // and a 路面表 takes off a pavement is put back where it stands.
    {
      const { parseTrees, AXIS_SIDES: SIDES2, readRoadTable } = await import('../lib/roadTable.mjs');
      const { streetAxis: axisOf } = await import('../lib/roadCheck.mjs');
      const KIND = { 法桐: TREE.PLANE_STREET, 香樟: TREE.CAMPHOR_STREET, 银杏: TREE.GINKGO_GOLD_STREET, 杂树: TREE.MAPLE };
      const NAME = { [TREE.PLANE]: '法桐', [TREE.PLANE_STREET]: '法桐', [TREE.CAMPHOR]: '香樟', [TREE.CAMPHOR_STREET]: '香樟', [TREE.GINKGO]: '银杏', [TREE.GINKGO_GOLD]: '银杏', [TREE.GINKGO_GOLD_STREET]: '银杏' };
      const nameOfTree = (k) => NAME[k] ?? '杂树';
      const solidT = new Raster(gridBounds, 0.5);
      const wetT = new Raster(gridBounds, 0.5);
      for (const w of waterPolys) wetT.fill([w.p, ...(w.hl ?? [])]);
      for (const b of outBuildings) solidT.fill([b.p], 1, 0.6);
      for (const [cx, cy, ang, hl, hw] of outHouses) solidT.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.6);
      const carriageT = new Raster(gridBounds, 0.5);
      for (const r of kept) if (r.k <= 3 && !r.u) carriageT.strokeLine(r.p, r.w / 2 + 0.4);
      const carriageTight = new Raster(gridBounds, 0.25);
      for (const r of kept) if (r.k <= 3 && !r.u) carriageTight.strokeLine(r.p, r.w / 2 + 0.15);
      const m = { roads: kept, names, trees: street.trees, lamps: street.lamps, lanterns, amenities: [] };
      const drop = new Set(), rekind = new Map(), planted = [], EARLY = true, AMEN_T = null;
      const key = (q) => `${q[0]},${q[1]}`;
      for (const [cell, road] of ROAD_TABLE_LIST) {
        const T = roadTableParts(PANO_CORE, road, `docs/sweep/${cell}-${road}-路面.tsv`);
        if (T.error) continue;
        // (Each axis's rows along their own leg: an L-shaped lane's, T46.)
        for (const { axis, rows, mixed } of T.parts) {
        const Gof = rowRoadAtNow(m, PANO_CORE, road, { axis, mixed }, cell);
        if (Gof({}).error) continue;
        const [plus, minus] = SIDES2[axis];
        for (const r of rows) {
          const G = Gof(r);
          if (G.error) continue;
          const tv = parseTrees(r.行道树);
          if (!tv) continue;
          const a = Math.min(+r.x从, +r.x到), b = Math.max(+r.x从, +r.x到);
          const inside = G.sideThings(G.trees, a, b, TREE_SLACK), near = G.sideThings(G.trees, a - 6, b + 6, TREE_SLACK);
          for (const side of [plus, minus]) {
            const want = tv.both ?? tv[side];
            if (want == null) continue;
            if (want === '无') { for (const q of inside[side]) drop.add(key(q)); continue; }
            if (EARLY) continue;
            if (near[side].some((q) => nameOfTree(q[3]) === want && !rekind.has(key(q))) || [...near[side]].some((q) => rekind.get(key(q)) === KIND[want])) continue;
            if (inside[side].length) { for (const q of inside[side]) rekind.set(key(q), KIND[want]); continue; }
            const sg = side === plus ? 1 : -1;
            // (Where the spot is taken — a corner, a house, another carriageway, the water — a little way along, as far
            // as the check looks past the row's ends (6 m), and nearer the kerb or further back: 临顿路's row by 碧凤坊's
            // mouth, E5.)
            const why = {}, miss = (k) => { why[k] = (why[k] ?? 0) + 1; };
            let put = 0;
            const mine = [], first = a + Math.min(4, (b - a) / 2), steps = [];
            // (Tried every 2 table metres, planted 6.5 m from the row's last one on the compact map: every 8 table metres
            // the warp had them under 2 m apart, 人民路 by (-80,-304), R77. Where none went in, the old search, every 8 m a little either way:
            // a row shorter than 6.5 m keeps one.)
            for (let t0 = first; t0 <= Math.max(b - 2, first); t0 += 2) steps.push(t0);
            for (let pass = 0; pass < 2 && !(pass && put); pass++) for (const t0 of pass ? steps.filter((_, i) => i % 4 === 0) : steps) {
              let ok = false;
              for (const dt of pass ? [0, 2, -2, 4, -4, 6, -6] : [0]) {
                const t = t0 + dt;
                if (t < a - 5 || t > b + 5) continue;
                const L = G.look(t);
                if (!L) { miss('look'); continue; }
                let edgeAt = 0;
                for (const w of L.W) edgeAt = Math.max(edgeAt, sg * w.off + w.r.w / 2);
                // (Within the pavement's back and 0.2 m, where the check looks: a lane with no pavement to speak of has
                // them at its edge, 落瓜桥下塘's riverside camphors, E5.)
                // (0.7 m off the kerb where the pavement is 2.5 m or more, the pit at the kerb and the walk behind it free (no
                // further than 0.8, a trunk and a body clear of the 1.45 m line on a 小马路, invariants 7); on a narrow one a
                // third of it; or at the pavement's back, R77.)
                const fo = frontOf(L.r), base = fo >= 2.5 ? 0.7 : Math.max(0.3, Math.min(0.5, fo / 3));
                for (const o of fo >= 0.6 ? [base, base - 0.2, base + 0.1, Math.max(base, fo - 0.4)].filter((v) => v > 0.25 && v <= fo + 0.2) : [Math.max(0.3, fo + 0.1)]) {
                  const x = L.P[0] + L.N[0] * sg * (edgeAt + o), y = L.P[1] + L.N[1] * sg * (edgeAt + o);
                  if (mine.some((q) => Math.hypot(q[0] - x, q[1] - y) < 6.5)) { miss('spacing'); continue; }
                  if (AMEN_T?.get(x, y)) { miss('amenity'); continue; }
                  if (solidT.get(x, y)) { miss('house'); continue; }
                  if ((o < 0.6 ? carriageTight : carriageT).get(x, y)) { miss('road'); continue; }
                  if (wetT.get(x, y)) { miss('water'); continue; }
                  // (Not at a corner, by another street's kerb: that street's ground.)
                  if (kept.some((q) => keyOf(q) && keyOf(q) !== road && !q.u && q.k <= 3 && Math.abs(q.p[0] - x) < 600 && roadArcAt(q.p, x, y).d - q.w / 2 < 1.5)) { miss('corner'); continue; }
                  // (Where the check finds it, on the row: off square to the street where the warp shears it (干将东路 by
                  // 锦帆路) a tree put out from the look at the row's start stood nearer the look before it, past the row's
                  // end, and the row still read 没有, D6 东 14, R70.)
                  if (!G.sideThings([[x, y]], a - 6, b + 6, TREE_SLACK)[side].length || !G.ownThing([x, y])) { miss('unseen'); continue; }
                  planted.push(r1(x), r1(y), 0.9, KIND[want]);
                  mine.push([x, y]);
                  ok = true;
                  put++;
                  break;
                }
                if (ok) break;
              }
            }
            if (!put) log(`[mini] 路面表行道树 ${cell}-${road} 第 ${r.line} 行${side}侧种不下：${JSON.stringify(why)}`);
          }
        }
        }
      }
      const before = street.trees.length / TREE_STRIDE, kept2 = [];
      for (let i = 0; i + TREE_STRIDE - 1 < street.trees.length; i += TREE_STRIDE) {
        const q = street.trees.slice(i, i + TREE_STRIDE), k = key(q);
        if (drop.has(k)) continue;
        if (rekind.has(k)) q[3] = rekind.get(k);
        for (const v of q) kept2.push(v);
      }
      street.trees.length = 0;
      for (const v of kept2) street.trees.push(v);
      for (const v of planted) street.trees.push(v);
      m.trees = street.trees;
      log(`[mini] 路面表行道树：去掉 ${before - kept2.length / TREE_STRIDE} 棵`);
    }

    // Nothing parked in a kerb hedge (kh: 新市路), where the shared bikes' rows would stand on other streets.
    const hedgeStrip = new Raster(gridBounds, 0.5), hedgeStreet = new Raster(gridBounds, 0.5);
    for (const r of kept) if (r.kh) { hedgeStrip.strokeLine(r.p, r.w / 2 + 1.8); hedgeStreet.strokeLine(r.p, r.w / 2); }
    street.vehicles = street.vehicles.filter((_, i, arr) => {
      const j = i - (i % 5), x = arr[j], y = arr[j + 1];
      return !hedgeStrip.get(x, y) || hedgeStreet.get(x, y);
    });
    // A car parked along the kerb is the old town's way (the user 11-08); one standing out in the lanes isn't: every corner
    // within 2.2 m of a carriageway's edge (KERB_PARKING in scripts/invariants.mjs, its invariant 1), or the car goes.
    {
      const deep = new Raster(gridBounds, 0.25);
      const STD = { Lane: 2, Pedestrian: 3, Stone: 4, OldLane: 5 };
      for (const r of kept) {
        const sd = r.s ?? (r.k === 3 ? STD.Stone : r.k);
        const car = r.k <= 2 && (sd <= STD.Lane || (r.k < 2 && sd === STD.Pedestrian));
        const half = sd === STD.Pedestrian && r.o ? Math.min(r.w / 2, 3) : r.w / 2;
        if (car && half - 2.2 > 0) deep.strokeLine(r.p, half - 2.2);
      }
      let dropped = 0;
      const out = [];
      for (let i = 0; i + 4 < street.vehicles.length; i += 5) {
        const [x, y, h, type] = street.vehicles.slice(i, i + 4);
        const c = Math.cos(h), sn = Math.sin(h), hl = type === 2 ? 5 : type === 0 ? 2.1 : 0.9, hw = type === 2 ? 1.25 : type === 0 ? 0.85 : 0.3;
        const inLane = [[0, 0], [hl, hw], [-hl, hw], [-hl, -hw], [hl, -hw]].some(([u, v]) => deep.get(x + u * c - v * sn, y + u * sn + v * c));
        if (inLane) dropped++;
        else out.push(...street.vehicles.slice(i, i + 5));
      }
      street.vehicles = out;
      log(`[mini] parked: ${dropped} standing out in the lanes left out`);
    }
    const pave = new Raster(gridBounds, 0.5), carriage = new Raster(gridBounds, 0.5);
    for (const r of roadProfiles.bare) { pave.strokeLine(r.p, r.w / 2 + 4.5); carriage.strokeLine(r.p, r.w / 2 - 0.3); }
    // (Potted plants by the shop doors stay.)
    const offPavement = (arr, stride) => {
      const out = [];
      for (let i = 0; i + stride - 1 < arr.length; i += stride) {
        if (!pave.get(arr[i], arr[i + 1]) || carriage.get(arr[i], arr[i + 1]) || (stride === TREE_STRIDE && arr[i + 3] === TREE.POT)) out.push(...arr.slice(i, i + stride));
      }
      return out;
    };
    street.trees = offPavement(street.trees, TREE_STRIDE);
    street.lamps = offPavement(street.lamps, 3);
    // 道前街's ginkgos stand at the back of a bare pavement, so they go in only now.
    street.trees.push(...offWalls(filter(riverTrees, TREE_STRIDE), TREE_STRIDE));
    lanterns.push(...offWalls(filter(riverLanterns, 3), 3));
  }
  log(`[mini] streetscape ${JSON.stringify(street.stats)}`);
  // (现实表 houses the panorama has shops open in that got none, and why by wall: B146.)
  if (street.blindHouses.length) log(`[mini] 现实表的楼朝自己那条街没有门窗 ${street.blindHouses.length} 栋：${street.blindHouses.join('；')}`);
  if (street.ownOverLane?.length) log(`[mini] 现实表的楼朝自己的街、旁边的巷不算背街 ${street.ownOverLane.length} 面墙：${street.ownOverLane.join('；')}`);
  if (street.shutShops.length) log(`[mini] 现实表店开的楼没开出店 ${street.shutShops.length} 栋：${street.shutShops.join('；')}`);

  // The museum's name over its gate, and the forecourt kept clear of trees and parked bikes. (Since B126 the gate is
  // 贝聿铭's as the panorama shows it, scenicGates.ts, the name on the white panel east of it: no board over the gate.)
  if (museumGate) {
    const { x, y, ang, hl, hw } = museumGate;
    const c = Math.cos(ang), sn = Math.sin(ang);
    const NAME = '苏州博物馆';
    const height = 0.8, width = NAME.length * height * 0.78 + height * 0.9;
    // Front face at v = -hw - 0.25 (on the granite band); left to right as seen from the street is +u.
    const fx = x + sn * (hw + 0.25), fy = y - c * (hw + 0.25);
    let t = street.signTexts.indexOf(NAME);
    if (t < 0) { t = street.signTexts.length; street.signTexts.push(NAME); }
    if (!scenicGates.some((v, i) => i % 7 === 3 && v === 2)) street.signs.push(r1(fx - (c * width) / 2), r1(fy - (sn * width) / 2), r1(fx + (c * width) / 2), r1(fy + (sn * width) / 2), 5.0, height, 6, t);
    const inFront = (px, py) => {
      const du = (px - x) * c + (py - y) * sn, dv = -(px - x) * sn + (py - y) * c;
      return Math.abs(du) < hl + 2 && dv < 0 && dv > -hw - 9;
    };
    const keep = (list, stride) => { const out = []; for (let i = 0; i < list.length; i += stride) if (!inFront(list[i], list[i + 1])) out.push(...list.slice(i, i + stride)); return out; };
    street.trees = keep(street.trees, TREE_STRIDE);
    street.vehicles = keep(street.vehicles, 5);
    street.lamps = keep(street.lamps, 3);
    log(`[mini] museum gate sign and forecourt`);
  }

  // The big name on 开明大戏院: red letters high on the sides facing the square and 第一天门.
  // (玄妙观's plaque is landmarkGates.ts's.)
  {
    const sign = (a, b, n, name, bottom, height, style) => {
      let t = street.signTexts.indexOf(name);
      if (t < 0) { t = street.signTexts.length; street.signTexts.push(name); }
      street.signs.push(r1(a[0] + n[0] * 0.3), r1(a[1] + n[1] * 0.3), r1(b[0] + n[0] * 0.3), r1(b[1] + n[1] * 0.3), r1(bottom), height, style, t);
    };
    for (const { a, b, n, name, style, bottom } of gqNames) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const height = Math.min(3.4, (len - 2) / (name.length * 1.05)), width = Math.min(len - 2, name.length * height * 1.05);
      if (width < 4 || height < 1.4) continue;
      const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      sign([mx - (ux * width) / 2, my - (uy * width) / 2], [mx + (ux * width) / 2, my + (uy * width) / 2], n, name, bottom + 3.4 - height, r1(height), style);
    }
  }

  // The station's name in big letters on the side facing the town.
  if (station) {
    const p = station.p, n = p.length / 2;
    let best = null;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = p[2 * i], ay = p[2 * i + 1], bx = p[2 * j], by = p[2 * j + 1];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 30) continue;
      const ny = -(bx - ax) / len; // outward normal of a CCW ring: (dy, -dx)
      const score = -ny * len;
      if (ny < -0.5 && (!best || score > best.score)) best = { ax, ay, bx, by, len, score };
    }
    if (best) {
      const { ax, ay, bx, by, len } = best;
      const ux = (bx - ax) / len, uy = (by - ay) / len, nx = uy, ny = -ux;
      const height = 9, width = 3 * height * 0.78 + height * 0.9;
      const cx = (ax + bx) / 2 + nx * 0.3, cy = (ay + by) / 2 + ny * 0.3;
      let t = street.signTexts.indexOf(STATION);
      if (t < 0) { t = street.signTexts.length; street.signTexts.push(STATION); }
      street.signs.push(r1(cx - (ux * width) / 2), r1(cy - (uy * width) / 2), r1(cx + (ux * width) / 2), r1(cy + (uy * width) / 2), Math.min(station.h - height - 2, 12), height, 3, t);
      log(`[mini] station sign on a ${len.toFixed(0)} m wall`);
    }
  }

  // The malls' names in big letters high on the side facing the street, as the
  // real ones have them (太滑商城's in steel, the next in red, and so on).
  {
    const MALL_SIGN = [SIGN.STEEL, SIGN.RED_LETTERS, SIGN.STEEL, SIGN.RED];
    frontage.malls.forEach(({ building: b, name, slot }) => {
      // boxRing's third edge, from (hl, hw) to (-hl, hw), faces the street.
      const [ax, ay, bx, by] = [b.p[4], b.p[5], b.p[6], b.p[7]];
      const len = Math.hypot(bx - ax, by - ay);
      const ux = (bx - ax) / len, uy = (by - ay) / len, nx = uy, ny = -ux;
      const height = Math.min(4.2, (len - 2) / (name.length * 1.05)), width = Math.min(len - 2, name.length * height * 1.05);
      if (width < 4 || height < 1.6) return;
      const cx = (ax + bx) / 2 + nx * 0.3, cy = (ay + by) / 2 + ny * 0.3;
      let t = street.signTexts.indexOf(name);
      if (t < 0) { t = street.signTexts.length; street.signTexts.push(name); }
      street.signs.push(r1(cx - (ux * width) / 2), r1(cy - (uy * width) / 2), r1(cx + (ux * width) / 2), r1(cy + (uy * width) / 2), r1(b.h - height - 1.2), height, MALL_SIGN[slot % MALL_SIGN.length], t);
    });
  }

  return { street, get lanterns() { return lanterns; }, set lanterns(v) { lanterns = v; } };
}
