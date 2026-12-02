// 相门, 阊门 and the rest of the city walls.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, Raster, gridBounds, warp, thin, boxRing, occStroke, occFill, nameIndex, outBuildings, spliceBuildings,
//   outHouses, spliceHouses, log, nameOf, core, ringCentre, kept, lon0, M_LON, lat0, M_LAT, names, fronts,
//   waterPolys, waterLines, vkey, raw, spliceRoads, inTownNew, green, setGreen, addPlaza, bounds, addRoad, sudaGate,
//   SUDA, occ
// Changes (what it changes itself; not what it hands to a function, nor a list's members): names (by nameIndex),
//   kept (by addRoad spliceRoads), green (by setGreen), plazas (by addPlaza), outBuildings (by spliceBuildings),
//   outHouses (by spliceHouses), occ (by occFill occStroke)
// Gives: cityWalls, cityGates, CITY_WALL_FOOT, gateGround, gateRaster, scenicGround, kaimingPark, kaimingQuad,
//   kaimingFix, cornerPavilion, gardenFronts, WALL_STAIR, wallGround, cityWallStairs, wallStairLines,
//   XIANGMEN_SQUARE, xiangmenSquare
import { closestOnSegment, pointInRing, r1, signedArea, unflat } from '../lib/geometry.mjs';
import { joinedCentre } from '../lib/cityWalls.mjs';
import { OSM_WALLS } from './data/cityWallsAndGates.mjs';

export function cityWallsAndGates(soFar) {
  const { lap, Raster, gridBounds, warp, thin, boxRing, occStroke, occFill, nameIndex, outBuildings, spliceBuildings,
    outHouses, spliceHouses, log, nameOf, core, ringCentre, kept, lon0, M_LON, lat0, M_LAT, names, fronts, waterPolys,
    waterLines, vkey, raw, spliceRoads, inTownNew, green, setGreen, addPlaza, bounds, addRoad, sudaGate, SUDA, occ } = soFar;
  lap('相门');
  // ---------- 相门: the city wall and its gate tower ----------
  // North of 干将东路 the city wall stands again along the moat (rebuilt in
  // 2012): grey brick, crenellated, about 8 m high, and near its south end
  // the gate tower of 相门, two storeys under double eaves, over an arched
  // gateway through the wall. Its centre line in the real city runs from the
  // wall museum by 干将东路 past the tower to where OSM's wall ends; the moat
  // lies to the right of it (east).
  const XIANGMEN = { name: '相门', line: [[1529, 192], [1520, 234], [1466, 486]], tower: [1520, 234], half: 5.5, base: [15, 8] };
  const cityWalls = [], cityGates = [];
  /** How far a city wall's foot reaches from its line (as CITY_WALL.foot in src/world/landmarkGates.ts). */
  const CITY_WALL_FOOT = 5.4;
  /** Ground kept clear for 相门's wall and tower and for 苏州大学's gate and forecourt. */
  const gateGround = new Raster(gridBounds, 0.5);
  /** (The same, by a name the blocks that keep their own gateGround list can reach: the scenic gates', B126.) */
  const gateRaster = gateGround;
  /** The scenic gates' own ground (SCENIC_GATES), where a 现实表 row's low wall stops (B152). */
  const scenicGround = new Raster(gridBounds, 0.5);
  // 观前公园 south of 开明大戏院 (B152): set by the 北局 block, planted with the landmarks, kept clear of the quarters.
  const kaimingPark = [], kaimingQuad = [], kaimingFix = [];
  // 园林路 / 白塔东路 corner (B152): where the roof pavilion goes, set by the 狮林 block.
  const cornerPavilion = [];
  /** Garden halls whose back wall is a 现实表 楼 row's street front (B152), for the log. */
  const gardenFronts = [];
  {
    const pts = [];
    const L0 = XIANGMEN.line;
    for (let i = 0; i + 1 < L0.length; i++) {
      const [ax, ay] = L0[i], [bx, by] = L0[i + 1], L = Math.hypot(bx - ax, by - ay), n = Math.ceil(L / 6);
      for (let k = 0; k < n; k++) pts.push(warp(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n));
    }
    pts.push(warp(...L0[L0.length - 1]));
    const keep = pts.map((_, i) => i === 0 || i === pts.length - 1);
    thin(pts, keep, 0, pts.length - 1, 0.3);
    const line = [];
    pts.forEach((q, i) => { if (keep[i]) line.push(r1(q[0]), r1(q[1])); });
    // The tower: where the line passes the real tower, turned along the wall.
    const [tx0, ty0] = warp(...XIANGMEN.tower);
    let bt = null;
    for (let j = 0; j + 3 < line.length; j += 2) {
      const q = closestOnSegment(tx0, ty0, line[j], line[j + 1], line[j + 2], line[j + 3]);
      if (!bt || q[2] < bt.d) bt = { x: q[0], y: q[1], d: q[2], ang: Math.atan2(line[j + 3] - line[j + 1], line[j + 2] - line[j]) };
    }
    cityWalls.push(line);
    gateGround.strokeLine(line, XIANGMEN.half + 0.5);
    const [bl, bw] = XIANGMEN.base;
    const towerRing = boxRing(bt.x, bt.y, bt.ang, bl, bw);
    gateGround.fill([towerRing], 1, 0.5);
    occStroke(line, XIANGMEN.half + 0.5);
    occFill([towerRing], 1, 0.5);
    let n = nameIndex(XIANGMEN.name);
    cityGates.push(r1(bt.x), r1(bt.y), Math.round(bt.ang * 1000) / 1000, n);
    // Whatever the patch put where the wall stands (the gate's old footprint among them) gives way.
    let cleared = 0;
    for (let i = outBuildings.length - 1; i >= 0; i--) {
      const b = outBuildings[i];
      if (b.n != null || !gateGround.hits([b.p])) continue;
      spliceBuildings(i, 1);
      cleared++;
    }
    for (let i = outHouses.length - 1; i >= 0; i--) {
      const [cx, cy, ang, hl, hw] = outHouses[i];
      if (gateGround.hits([boxRing(cx, cy, ang, hl, hw)])) { spliceHouses(i, 1); cleared++; }
    }
    log(`[mini] 相门: ${Math.round(line.reduce((s, _, i) => (i % 2 === 0 && i + 3 < line.length ? s + Math.hypot(line[i + 2] - line[i], line[i + 3] - line[i + 1]) : s), 0))} m of wall, gate tower at ${r1(bt.x)},${r1(bt.y)} (${bt.d.toFixed(1)} m off the line), ${cleared} buildings cleared`);
  }

  lap('阊门');
  // ---------- 阊门: the gate across 西中市 ----------
  // Rebuilt in 2006 (百度全景 2022, ISSUES B28): a base of grey brick on granite courses with three arched
  // gateways, the middle one for 西中市's traffic, the side ones for people and bikes, and on it a gate tower
  // like 相门's. North of it the wall runs on a little way along the moat, under ivy. OSM has the tower's
  // footprint as a building standing across the street; the gate takes its place, its middle gateway on
  // the street's centre line and its outer face (the frame's -w) to the moat.
  // 金门 (1931, 百度全景 2022-09, ISSUES B39) the same way across 金门路: a big arch for the street, a small one either
  // side for people, grey stone under ivy, no tower; the wall runs on a little way beside it.
  const STREET_GATES = [
    // (阊门's wall north along the moat comes from OSM with the others, below.)
    { name: '阊门', street: '西中市', half: 17, depth: 7, wall: 0 },
    { name: '金门', street: '金门路', half: 13, depth: 5, wall: 15 },
  ];
  for (const CHANGMEN of STREET_GATES) {
    const bi = outBuildings.findIndex((b) => nameOf(b.n) === CHANGMEN.name);
    // (金门's footprint stood across the street and was dropped with the other buildings on streets: the real one, carried over.)
    const real = bi < 0 && core.buildings.find((b) => core.names[b.n] === CHANGMEN.name);
    if (bi >= 0 || real) {
      const [cx, cy] = bi >= 0 ? ringCentre(outBuildings[bi].p) : warp(...ringCentre(real.p));
      // The street's nearest point and its heading there, into the town (away from the moat, east).
      let best = null;
      for (const r of kept) {
        if (nameOf(r.n) !== CHANGMEN.street) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const q = closestOnSegment(cx, cy, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3]);
          if (!best || q[2] < best.d) best = { x: q[0], y: q[1], d: q[2], tx: r.p[j + 2] - r.p[j], ty: r.p[j + 3] - r.p[j + 1] };
        }
      }
      const tl = Math.hypot(best.tx, best.ty), sgn = best.tx >= 0 ? 1 : -1;
      let wx = (sgn * best.tx) / tl, wy = (sgn * best.ty) / tl;
      // A side street meeting 西中市 just inside the gate (阊门横街, a few metres in from the base in reality):
      // the gate steps out along the street until its inner face clears it by a metre.
      for (const r of kept) {
        if (nameOf(r.n) === CHANGMEN.street || r.k > 3) continue;
        for (const j of [0, r.p.length - 2]) {
          const along = (r.p[j] - best.x) * wx + (r.p[j + 1] - best.y) * wy;
          if (Math.hypot(r.p[j] - best.x, r.p[j + 1] - best.y) > 15 || along < 0) continue;
          const step = Math.min(0, along - r.w / 2 - 1 - CHANGMEN.depth);
          best.x += wx * step; best.y += wy * step;
        }
      }
      // Square to the street as it runs through the base (it bends a little there): w from where the street
      // is at the outer face to where it is at the inner one, the gate centred between them.
      const onStreet = (x, y) => {
        let q = null;
        for (const r of kept) {
          if (nameOf(r.n) !== CHANGMEN.street) continue;
          for (let j = 0; j + 3 < r.p.length; j += 2) {
            const c = closestOnSegment(x, y, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3]);
            if (!q || c[2] < q[2]) q = c;
          }
        }
        return q;
      };
      const pa = onStreet(best.x - wx * CHANGMEN.depth, best.y - wy * CHANGMEN.depth);
      const pb = onStreet(best.x + wx * CHANGMEN.depth, best.y + wy * CHANGMEN.depth);
      const dl = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
      wx = (pb[0] - pa[0]) / dl; wy = (pb[1] - pa[1]) / dl;
      best.x = (pa[0] + pb[0]) / 2; best.y = (pa[1] + pb[1]) / 2;
      // Along the gate (u) is w turned clockwise, so w, its left, points into the town.
      const ux = wy, uy = -wx, ang = Math.atan2(uy, ux);
      if (bi >= 0) spliceBuildings(bi, 1);
      const base = boxRing(best.x, best.y, ang, CHANGMEN.half, CHANGMEN.depth);
      gateGround.fill([base], 1, 0.5);
      occFill([base], 1, 0.5);
      let n = nameIndex(CHANGMEN.name);
      cityGates.push(r1(best.x), r1(best.y), Math.round(ang * 1000) / 1000, n);
      // The wall north of the gate, drawn along +u (the walls keep the moat on their right, -w).
      const nu = uy >= 0 ? 1 : -1;
      // (Starting a little inside the base, so the wall's end face hides in it.)
      const end = [best.x + ux * nu * (CHANGMEN.half - 0.3), best.y + uy * nu * (CHANGMEN.half - 0.3)];
      const far = [end[0] + ux * nu * CHANGMEN.wall, end[1] + uy * nu * CHANGMEN.wall];
      const line = nu > 0 ? [...end, ...far] : [...far, ...end];
      if (CHANGMEN.wall) {
        cityWalls.push(line.map(r1));
        gateGround.strokeLine(line, XIANGMEN.half + 0.5);
        occStroke(line, XIANGMEN.half + 0.5);
      }
      let cleared = 0;
      for (let i = outBuildings.length - 1; i >= 0; i--) {
        if (outBuildings[i].n != null || !gateGround.hits([outBuildings[i].p])) continue;
        spliceBuildings(i, 1);
        cleared++;
      }
      for (let i = outHouses.length - 1; i >= 0; i--) {
        const [hx, hy, ha, hl, hw] = outHouses[i];
        if (gateGround.hits([boxRing(hx, hy, ha, hl, hw)])) { spliceHouses(i, 1); cleared++; }
      }
      log(`[mini] ${CHANGMEN.name}: gate across ${CHANGMEN.street} at ${r1(best.x)},${r1(best.y)} (${best.d.toFixed(1)} m from the old footprint's centre), ${CHANGMEN.wall} m of wall north (from OSM if 0), ${cleared} buildings cleared`);
    } else log(`[mini] ${CHANGMEN.name}: no building of that name`);
  }

  // 平门 (rebuilt 2012) and 胥门 (Ming, the old wall either side) stand on the wall's line beside the streets, not
  // across them (百度全景 2017-2020, ISSUES B39): 平门 three arches under a two-storey tower like 相门's, a long stretch
  // of wall along 平四路; 胥门 one arch through a stretch of old wall, no tower. Each from OSM's footprint in the
  // real town, turned along its long side; whatever the patch or the infill put there gives way.
  // Their walls either side come from OSM with the others (below); `wall` here is just the base's ground.
  const WALL_GATES = [
    { name: '平门', wall: [15, 15] },
    { name: '胥门', wall: [7, 7] },
  ];
  for (const G of WALL_GATES) {
    const real = core.buildings.find((b) => core.names[b.n] === G.name);
    if (!real) { log(`[mini] ${G.name}: no building of that name`); continue; }
    // The footprint's long axis, through the warp.
    let la = 0, ll = 0;
    for (let k = 0; k + 3 < real.p.length; k += 2) {
      const l = Math.hypot(real.p[k + 2] - real.p[k], real.p[k + 3] - real.p[k + 1]);
      if (l > ll) { ll = l; la = Math.atan2(real.p[k + 3] - real.p[k + 1], real.p[k + 2] - real.p[k]); }
    }
    const [rx, ry] = ringCentre(real.p);
    const [cx, cy] = warp(rx, ry), [ex, ey] = warp(rx + Math.cos(la) * 20, ry + Math.sin(la) * 20);
    const ang = Math.atan2(ey - cy, ex - cx), ux = Math.cos(ang), uy = Math.sin(ang);
    const line = [cx - ux * G.wall[0], cy - uy * G.wall[0], cx + ux * G.wall[1], cy + uy * G.wall[1]].map(r1);
    gateGround.strokeLine(line, XIANGMEN.half + 0.5);
    occStroke(line, XIANGMEN.half + 0.5);
    let n = nameIndex(G.name);
    cityGates.push(r1(cx), r1(cy), Math.round(ang * 1000) / 1000, n);
    let cleared = 0;
    for (let i = outBuildings.length - 1; i >= 0; i--) {
      const b = outBuildings[i];
      if (!(nameOf(b.n) === G.name || (b.n == null && gateGround.hits([b.p])))) continue;
      spliceBuildings(i, 1);
      cleared++;
    }
    for (let i = outHouses.length - 1; i >= 0; i--) {
      const [hx, hy, ha, hl, hw] = outHouses[i];
      if (gateGround.hits([boxRing(hx, hy, ha, hl, hw)])) { spliceHouses(i, 1); cleared++; }
    }
    log(`[mini] ${G.name}: gate on the wall at ${r1(cx)},${r1(cy)}, ${cleared} buildings cleared`);
  }

  // 盘门 (ISSUES B56; layout redone B204, the user 12-01: 甲): no panorama inside the scenic area; the satellite
  // (pm_sat_panmen_close), OSM's wall outlines and zh.wikipedia: a square barbican (瓮城) with the tower's base on its
  // west wall over the inner land gate (the big brick arch, 4.2 × 5.3 m, 13 m deep), the small outer land gate in its
  // east wall towards the north end (2.6 × 2.7 m, granite), the long wall going on east in line with its north wall;
  // the water gate south of it, two gates across the canal 4.6 m apart (the inner deep and low-crowned, the outer
  // thin, at the east end). The courtyard about 18 m square (the real one 180 m round is shrunk with the map). Pieces
  // placed from the real gate building's spot through the warp; each a wall base (src/world/ramparts.ts PAN_BASES)
  // [name, dx, dy, angle] from it. (The east wall keeps the slot the old west wall had, so the names' numbering stays.)
  const PANMEN = [
    ['盘门', -23.4, 6.6, -Math.PI / 2],
    ['盘门瓮城北', -7.9, 18.1, Math.PI],
    ['盘门瓮城东', 3.6, 6.6, Math.PI / 2],
    ['盘门瓮城南', -7.9, -4.9, 0],
    ['盘门水门外', -9.4, -15.4, Math.PI / 2],
    ['盘门水门内', -19.9, -15.4, Math.PI / 2],
  ];
  /** 城墙 7's stairs by the barbican: the middle of the top of the flight as it stood before B204 (old wall 7, s 171, outside, south). */
  const PANMEN_STAIR = [-385.2, -1316.3];
  /** Each piece's half length and half depth (ramparts.ts PAN_BASES), for clearing the ground. */
  const PANMEN_SIZE = { 盘门: [14, 6.5], 盘门瓮城北: [9, 2.5], 盘门瓮城东: [14, 2.5], 盘门瓮城南: [9, 2.5], 盘门水门外: [8, 1.5], 盘门水门内: [8, 4] };
  /**
   * The paths through it, set to the new gates (B204): [from, to] ends of each (as the old layout left them, to find
   * the path by) and its new points. Moved in place, not added or dropped: a road's number is its place in the list
   * (renumbering moves every parked car, B52). The courtyard's middle west of the tower's gate, the gate's middle,
   * the way out west of it; the outer gate's middle east.
   */
  const PANMEN_PATHS = (ax, ay) => {
    const C = [ax - 11.9, ay + 4], T = [ax - 23.4, ay + 4], Wo = [ax - 32.4, ay + 4];
    return [
      { ends: [[-436.4, -1323.8], [-429.5, -1324.5]], p: [C, T] },
      { ends: [[-429.5, -1324.5], [-422.7, -1325.1]], p: [T, Wo] },
      { ends: [[-422.7, -1325.1], [-409.1, -1316.7]], p: [C, [ax - 2.9, ay + 8], [ax + 3.6, ay + 8], [ax + 11.1, ay + 8], [-409.1, -1316.7]] },
      { ends: [[-436.4, -1323.8], [-411.7, -1300.9]], p: [Wo, [ax - 32.4, -1300.9], [-411.7, -1300.9]] },
    ];
  };
  {
    const real = core.buildings.find((b) => core.names[b.n] === '盘门');
    if (!real) log('[mini] 盘门: no building of that name');
    else {
      const [ax, ay] = warp(...ringCentre(real.p));
      const ground = new Raster(gridBounds, 0.5);
      for (const [name, dx, dy, ang] of PANMEN) {
        const [hl, hw] = PANMEN_SIZE[name], x = ax + dx, y = ay + dy;
        ground.fill([boxRing(x, y, ang, hl + 0.5, hw + 0.5)], 1, 0.5);
        // (The street trees and lamps keep off it, as off the other gates.)
        gateGround.fill([boxRing(x, y, ang, hl + 0.5, hw + 0.5)], 1, 0.5);
        occFill([boxRing(x, y, ang, hl, hw)], 1, 0.5);
        let n = nameIndex(name);
        cityGates.push(r1(x), r1(y), Math.round(ang * 1000) / 1000, n);
      }
      // The barbican's courtyard is bare paving (pm_commons_05, _58): no trees in it either; nor in front of the two
      // land gates, where the paths come in.
      for (const [x, y, hl, hw] of [[ax - 7.9, ay + 6.6, 9.5, 9.5], [ax + 11.1, ay + 8, 5, 3], [ax - 33.9, ay + 4, 4, 3.5]]) {
        gateGround.fill([boxRing(x, y, 0, hl, hw)], 1, 0.5);
        ground.fill([boxRing(x, y, 0, hl, hw)], 1, 0.5);
      }
      // (B204 盲判第二轮后) Nor a house hard by the tower's base at its north-west corner: the filled-in two-storey one
      // there read as built into the base from above.
      ground.fill([boxRing(ax - 33, ay + 28, 0, 6, 6)], 1, 0.5);
      // (Marked, and taken out once everything is numbered, as 仁恒仓街's: taking them out of the middle of the
      // lists now would renumber the town after them and move every parked car, B52.)
      let cleared = 0;
      for (const b of outBuildings) if (nameOf(b.n) === '盘门' || (b.n == null && ground.hits([b.p]))) { b.gone = true; cleared++; }
      for (const h of outHouses) if (ground.hits([boxRing(h[0], h[1], h[2], h[3], h[4])])) { h.gone = true; cleared++; }
      // The paths moved to the gates, found by their old ends (0.6 m).
      let moved = 0;
      const near = (x, y, [px, py]) => Math.hypot(x - px, y - py) < 0.6;
      // (All found before any is moved: two of them share an old end.)
      // (Here a path may still run on past its old end, where a later part cuts it: what lies past it is kept.)
      const past = (q, e1) => {
        for (let j = 2; j + 1 < q.p.length; j += 2) {
          if (near(q.p[j], q.p[j + 1], e1)) return q.p.slice(j + 2);
          const [x0, y0, x1, y1] = q.p.slice(j - 2, j + 2), L = Math.hypot(x1 - x0, y1 - y0);
          if (L < 0.01) continue;
          const t = ((e1[0] - x0) * (x1 - x0) + (e1[1] - y0) * (y1 - y0)) / L ** 2;
          if (t > 0 && t < 1 && Math.abs((e1[0] - x0) * (y1 - y0) - (e1[1] - y0) * (x1 - x0)) / L < 0.6) return q.p.slice(j);
        }
        return null;
      };
      const found = PANMEN_PATHS(ax, ay).map(({ ends: [e0, e1], p }) => {
        const r = kept.find((q) => !q.b && near(q.p[0], q.p[1], e0) && past(q, e1));
        if (!r) log(`[mini] 盘门: no path from ${e0} to ${e1}`);
        return [r, p, r && past(r, e1)];
      });
      for (const [r, p, tail] of found) {
        if (!r) continue;
        const head = p.flatMap(([x, y]) => [r1(x), r1(y)]);
        // What ran on past the old end stays a path of its own from there, as the old wall's cut left it: the town's
        // paths keep their count and numbers (B52); without the wall in the way the two now meet.
        if (tail.length >= 2) spliceRoads(kept.indexOf(r), 1, { ...r, p: head }, { ...r, p: [...head.slice(-2), ...tail] });
        else r.p = head;
        moved++;
      }
      log(`[mini] 盘门: barbican and water gates round ${r1(ax)},${r1(ay)}, ${cleared} buildings cleared, ${moved} paths moved`);
    }
  }

  lap('the rest of the city walls, from OSM');
  /** Half lengths of the gate bases the walls run through (as in src/world/ramparts.ts BASES; 娄门 like 相门). */
  const GATE_HALF = { 阊门: 17, 金门: 13, 平门: 15, 胥门: 7, 娄门: 15, 相门: 15 };
  /** The stairs up: a landing level with the walkway, a flight down along the wall, its width out from the wall's foot. */
  const WALL_STAIR = { landing: 2.4, run: 15, width: 2.6 };
  /** All the city walls' feet, the gates' bases and the stairs: no building stands on them (checked again at the end). */
  const wallGround = new Raster(gridBounds, 0.5);
  const cityWallStairs = [];
  /** The stairs' centre lines, which shop doors keep clear of as of the walls. */
  const wallStairLines = [];
  {
    const projectLonLat = ({ lat, lon }) => [(lon - lon0) * M_LON, (lat - lat0) * M_LAT];
    const gateOf = (name) => {
      for (let i = 0; i + 3 < cityGates.length; i += 4) if (names[cityGates[i + 3]] === name) return { x: cityGates[i], y: cityGates[i + 1], ang: cityGates[i + 2] };
      return null;
    };
    const lineLength = (pts) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
    // Where the wall must not stand: a street's ground (carriageway and pavement), as the houses keep off it.
    const onStreet = (x, y, pad) => {
      for (const sg of fronts.near(x, y, pad)) if (closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.reach + pad) return sg.r;
      return null;
    };
    const wet = new Raster(gridBounds, 1);
    for (const w of waterPolys) wet.fill([w.p, ...(w.hl ?? [])], 1, 0);
    for (const l of waterLines) wet.strokeLine(l.p, l.w / 2);
    /** The line carried through a gate's base: the points inside it dropped, the base's ends put in instead. */
    const throughGate = (pts, g, half) => {
      const ux = Math.cos(g.ang), uy = Math.sin(g.ang);
      const u = (p) => (p[0] - g.x) * ux + (p[1] - g.y) * uy, w = (p) => -(p[0] - g.x) * uy + (p[1] - g.y) * ux;
      let k = 0;
      pts.forEach((p, i) => { if (Math.hypot(p[0] - g.x, p[1] - g.y) < Math.hypot(pts[k][0] - g.x, pts[k][1] - g.y)) k = i; });
      const off = (p) => Math.abs(u(p)) > half + 3 || Math.abs(w(p)) > 18;
      const pre = pts.slice(0, k + 1).filter(off), post = pts.slice(k).filter(off);
      const end = (p, inset = 0) => { const sg = Math.sign(u(p)) || 1; return [g.x + ux * sg * (half - inset), g.y + uy * sg * (half - inset)]; };
      if (pre.length && post.length) return [...pre, end(pre.at(-1)), end(post[0]), ...post];
      // At one end of the wall: it starts just inside the base, its end face hidden in it.
      if (post.length) return [end(post[0], 0.3), ...post];
      if (pre.length) return [...pre, end(pre.at(-1), 0.3)];
      return [];
    };
    // Where streets end: a lane whose end is near the wall gets shortened rather than the wall cut.
    const degree = new Map();
    for (const r of kept) for (const j of [0, r.p.length - 2]) { const key = vkey(r.p[j], r.p[j + 1]); degree.set(key, (degree.get(key) ?? 0) + 1); }
    const deadEnds = (r) => [0, r.p.length - 2].filter((j) => degree.get(vkey(r.p[j], r.p[j + 1])) === 1);
    const deadEndNear = (r, x, y) => r.k >= 2 && deadEnds(r).some((j) => Math.hypot(r.p[j] - x, r.p[j + 1] - y) < r.w / 2 + CITY_WALL_FOOT + 25);
    const trims = new Set();
    const trimToWall = (r, line, name) => {
      const clear = (x, y) => {
        let d = Infinity;
        for (let i = 0; i + 1 < line.length; i++) d = Math.min(d, closestOnSegment(x, y, line[i][0], line[i][1], line[i + 1][0], line[i + 1][1])[2]);
        return d >= r.w / 2 + CITY_WALL_FOOT + 2;
      };
      const before = lineLength(unflat(r.p));
      for (const j of deadEnds(r)) {
        // Walk in from that end to the first point clear of the wall, and end the lane there.
        let pts = unflat(r.p);
        if (j) pts.reverse();
        let cutAt = null;
        for (let i = 0; i + 1 < pts.length && !cutAt; i++) {
          const [ax, ay] = pts[i], [bx, by] = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
          for (let k = 0; k <= n; k++) {
            const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n;
            if (clear(x, y)) { cutAt = { i, x: r1(x), y: r1(y) }; break; }
          }
        }
        if (!cutAt) continue;
        pts = [[cutAt.x, cutAt.y], ...pts.slice(cutAt.i + 1)];
        if (j) pts.reverse();
        r.p = pts.flat();
      }
      log(`[mini] city wall ${name}: ${nameOf(r.n) || '无名'} stops short of it, ${(before - lineLength(unflat(r.p))).toFixed(1)} m off its end`);
    };
    /** No points closer than 2 m (the easing off streets leaves some), and no short hook at either end. */
    const tidyWall = (run) => {
      const out = [];
      run.forEach((p, i) => {
        if (out.length && i < run.length - 1 && Math.hypot(p[0] - out.at(-1)[0], p[1] - out.at(-1)[1]) < 2) return;
        if (out.length > 1 && i === run.length - 1 && Math.hypot(p[0] - out.at(-1)[0], p[1] - out.at(-1)[1]) < 2) out.pop();
        out.push(p);
      });
      const turn = (a, b, c) => {
        const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
        return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1))));
      };
      const hook = (a, b, c) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), k = turn(a, b, c); return (l < 3 && k > 0.15) || (l < 8 && k > 0.35); };
      while (out.length > 2 && hook(out[0], out[1], out[2])) out.shift();
      while (out.length > 2 && hook(out.at(-1), out.at(-2), out.at(-3))) out.pop();
      return out;
    };
    const pieces = [];
    for (const Wl of OSM_WALLS) {
      const full = joinedCentre(raw, Wl.ways, projectLonLat);
      if (!full) { log(`[mini] city wall ${Wl.name}: not in the OSM data`); continue; }
      let pts = full.map(([x, y]) => warp(x, y));
      {
        // Straightened: the outline's bastions and the warp's ripples would set the centre line wobbling.
        const keep = pts.map((_, i) => i === 0 || i === pts.length - 1);
        thin(pts, keep, 0, pts.length - 1, 1.2);
        pts = pts.filter((_, i) => keep[i]);
        // A short hook at an end, where the outline's tip pulled the line off sideways, goes.
        const turn = (a, b, c) => {
          const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
          return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1))));
        };
        while (pts.length > 2 && Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) < 8 && turn(pts[0], pts[1], pts[2]) > 0.6) pts.shift();
        while (pts.length > 2 && Math.hypot(pts.at(-1)[0] - pts.at(-2)[0], pts.at(-1)[1] - pts.at(-2)[1]) < 8 && turn(pts.at(-3), pts.at(-2), pts.at(-1)) > 0.6) pts.pop();
      }
      let g = Wl.gate ? gateOf(Wl.gate) : null;
      if (Wl.newGate) {
        // A gate tower over the wall's end (娄门): its base along the line, from the end.
        if (pts[0][1] > pts.at(-1)[1]) pts.reverse();
        let s = 0, i = 1;
        while (i < pts.length - 1 && s + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) < Wl.newGate) { s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); i++; }
        const [ax, ay] = pts[i - 1], [bx, by] = pts[i], t = (Wl.newGate - s) / (Math.hypot(bx - ax, by - ay) || 1);
        const ang = Math.atan2(by - ay, bx - ax);
        g = { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, ang };
        cityGates.push(r1(g.x), r1(g.y), Math.round(ang * 1000) / 1000, nameIndex(Wl.gate));
        const base = boxRing(g.x, g.y, ang, GATE_HALF[Wl.gate], CITY_WALL_FOOT + 3);
        gateGround.fill([base], 1, 0.5);
        occFill([base], 1, 0.5);
      }
      if (g) pts = throughGate(pts, g, GATE_HALF[Wl.gate]);
      if (Wl.barbican) {
        // 盘门: the wall leaves the barbican's east wall (盘门瓮城东 in PANMEN) going east, in line with its north wall
        // (pm_sat_panmen_close, B204), clear of the outer land gate south of it and of the path along the inner canal
        // north of it; the outline's own corner pieces round the barbican are left to PANMEN's.
        const pg = gateOf('盘门瓮城东');
        if (pg) {
          if (pts[0][0] < pts.at(-1)[0]) pts.reverse();
          pts = pts.filter((p) => p[0] > pg.x + 45);
          // (Its end inside the east wall's base, where the barbican's north wall meets it.)
          pts.push([pg.x + 0.5, pg.y + 9]);
        }
      }
      // Cut where it would stand on a street (not inside a gate's base, which the street goes through).
      const inBase = (x, y) => {
        for (let i = 0; i + 3 < cityGates.length; i += 4) {
          const h = GATE_HALF[names[cityGates[i + 3]]];
          if (!h) continue;
          const a = cityGates[i + 2], dx = x - cityGates[i], dy = y - cityGates[i + 1];
          if (Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) < h && Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) < 12) return true;
        }
        return false;
      };
      const runs = [];
      let cur = [];
      const cuts = [];
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1], L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L));
        for (let k = i ? 1 : 0; k <= n; k++) {
          let x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n;
          if (!inBase(x, y)) {
            // Squeezed by the warp against a street running alongside (齐门西): eased off it, a few metres at most.
            for (let it = 0; it < 3; it++) {
              let worst = null;
              for (const sg of fronts.near(x, y, CITY_WALL_FOOT + 0.3)) {
                const [cx, cy, d] = closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by), over = sg.reach + CITY_WALL_FOOT + 0.3 - d;
                if (over > 0 && (!worst || over > worst.over)) worst = { over, ux: (x - cx) / (d || 1), uy: (y - cy) / (d || 1) };
              }
              if (!worst || worst.over > 3.5) break;
              x += worst.ux * (worst.over + 0.1); y += worst.uy * (worst.over + 0.1);
            }
          }
          const st = !inBase(x, y) && onStreet(x, y, CITY_WALL_FOOT + 0.3);
          // A lane that just runs up to the wall stops short of it instead (the wall goes on, as it does).
          if (st && deadEndNear(st, x, y)) { trims.add(st); if (k === 0 || k === n || k % 4 === 0) cur.push([x, y]); continue; }
          if (st) { if (cur.length) { runs.push(cur); cuts.push(`${nameOf(st.n) || '无名'} k${st.k} (${r1(x)},${r1(y)})`); } cur = []; continue; }
          // (Keeping the line's own corners, and a point every few metres between them.)
          if (k === 0 || k === n || k % 4 === 0) cur.push([x, y]);
        }
      }
      if (cur.length) runs.push(cur);
      for (const r of trims) trimToWall(r, pts, Wl.name);
      trims.clear();
      for (let run of runs) {
        run = tidyWall(run);
        const L = lineLength(run);
        if (L < 12) { if (L > 0) log(`[mini] city wall ${Wl.name}: ${L.toFixed(0)} m left between streets, dropped`); continue; }
        const flat = [];
        run.forEach(([x, y], i) => {
          if (i && i < run.length - 1) {
            // Thin out points in a straight line.
            const [px, py] = run[i - 1], [nx, ny] = run[i + 1];
            if (Math.abs((nx - px) * (py - y) - (px - x) * (ny - py)) / (Math.hypot(nx - px, ny - py) || 1) < 0.15 && Math.hypot(x - px, y - py) < 8) return;
          }
          flat.push(r1(x), r1(y));
        });
        pieces.push({ name: Wl.name, line: flat, length: L });
      }
      log(`[mini] city wall ${Wl.name}: ${lineLength(pts).toFixed(0)} m from OSM, ${runs.length} piece(s)${cuts.length ? `, cut at ${cuts.join(', ')}` : ''}`);
    }

    // Clear their ground: the buildings and houses on it go (named ones are reported), the footpaths on it end at it.
    const ground = new Raster(gridBounds, 0.5);
    for (const pc of pieces) {
      ground.strokeLine(pc.line, CITY_WALL_FOOT + 0.3);
      gateGround.strokeLine(pc.line, XIANGMEN.half + 0.5);
      occStroke(pc.line, XIANGMEN.half + 0.5);
    }
    let cleared = 0;
    const named = [];
    for (const b of outBuildings) if (!b.gone && ground.hits([b.p])) { b.gone = true; cleared++; if (b.n != null) named.push(nameOf(b.n)); }
    for (const h of outHouses) if (!h.gone && ground.hits([boxRing(h[0], h[1], h[2], h[3], h[4])])) { h.gone = true; cleared++; }
    let paths = 0;
    for (let ri = kept.length - 1; ri >= 0; ri--) {
      const r = kept[ri];
      if (r.k < 4 || r.b) continue;
      const parts = [];
      let cur = [], last = null, cut = false;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
        for (let k = j ? 1 : 0; k <= n; k++) {
          const x = r1(ax + ((bx - ax) * k) / n), y = r1(ay + ((by - ay) * k) / n);
          if (ground.get(x, y)) {
            // The path stops at the wall's foot.
            cut = true;
            if (last && cur.length && (cur.at(-2) !== last[0] || cur.at(-1) !== last[1])) cur.push(...last);
            if (cur.length >= 4) parts.push(cur);
            cur = [];
            last = null;
            continue;
          }
          if (!cur.length || k === n) cur.push(x, y);
          last = [x, y];
        }
      }
      if (cur.length >= 4) parts.push(cur);
      if (!cut) continue;
      paths++;
      const keepParts = parts.filter((p) => lineLength(unflat(p)) >= 3);
      spliceRoads(ri, 1, ...keepParts.map((p) => ({ ...r, p })));
    }
    log(`[mini] city walls from OSM: ${pieces.length} pieces, ${pieces.reduce((s, p) => s + p.length, 0).toFixed(0)} m; ${cleared} buildings and houses cleared${named.length ? ` (named: ${named.join(' ')})` : ''}, ${paths} footpaths cut`);

    // The stairs: against the town side (away from the water) where the ground is free, near each end of a piece
    // (one on a short piece), the flight going down towards the middle.
    const all = [...cityWalls, ...pieces.map((p) => p.line)];
    const others = new Raster(gridBounds, 0.5);
    for (const l of all) others.strokeLine(l, CITY_WALL_FOOT);
    for (let i = 0; i + 3 < cityGates.length; i += 4) {
      const h = GATE_HALF[names[cityGates[i + 3]]] ?? 11;
      others.fill([boxRing(cityGates[i], cityGates[i + 1], cityGates[i + 2], h + 0.5, 9)], 1, 0);
    }
    const roadNear = (x, y, pad) => kept.some((r) => {
      for (let j = 0; j + 3 < r.p.length; j += 2) if (closestOnSegment(x, y, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3])[2] < r.w / 2 + pad) return true;
      return false;
    });
    const { landing, run, width } = WALL_STAIR;
    let placed = 0;
    // (相门's wall, made above, gets its stairs here too.)
    [{ name: '相门', line: cityWalls[0], length: lineLength(unflat(cityWalls[0])), index: 0 }, ...pieces].forEach((pc) => {
      const wi = pc.index ?? cityWalls.length;
      let pts = unflat(pc.line), cum;
      const measure = () => {
        cum = [0];
        for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      };
      measure();
      let L = cum.at(-1);
      const sample = (s) => {
        let i = 1;
        while (i < pts.length - 1 && cum[i] < s) i++;
        const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1), [ax, ay] = pts[i - 1], [bx, by] = pts[i], l = cum[i] - cum[i - 1] || 1;
        return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, tx: (bx - ax) / l, ty: (by - ay) / l };
      };
      // The water side: whichever side has water nearer.
      const waterSide = (() => {
        let left = 0, right = 0;
        for (let s = 0; s <= L; s += 5) {
          const p = sample(s);
          for (let d = CITY_WALL_FOOT; d < 40; d += 1) { if (wet.get(p.x - p.ty * d, p.y + p.tx * d)) { left += 40 - d; break; } }
          for (let d = CITY_WALL_FOOT; d < 40; d += 1) { if (wet.get(p.x + p.ty * d, p.y - p.tx * d)) { right += 40 - d; break; } }
        }
        return left > right ? 1 : -1;
      })();
      // Drawn with the water on the right, as the others (the crenellated parapet faces it).
      if (pc.index == null) {
        if (waterSide > 0) { pts.reverse(); measure(); L = cum.at(-1); pc.line = pts.flat(); }
        cityWalls.push(pc.line);
      }
      const fits = (sTop, dir, side) => {
        const s0 = sTop - dir * landing, s1 = sTop + dir * run;
        if (Math.min(s0, s1) < 0.5 || Math.max(s0, s1) > L - 0.5) return null;
        const o = sample(sTop), ux = o.tx * dir, uy = o.ty * dir, nx = -o.ty * side, ny = o.tx * side;
        // Straight enough here for a straight flight.
        for (let s = Math.min(s0, s1); s <= Math.max(s0, s1); s += 1) {
          const p = sample(s);
          if (Math.abs((p.x - o.x) * nx + (p.y - o.y) * ny) > 0.6) return null;
        }
        const at = (u, w) => [o.x + ux * u + nx * w, o.y + uy * u + ny * w];
        for (let u = -landing; u <= run + 3; u += 1) for (let w = CITY_WALL_FOOT + 0.6; w <= CITY_WALL_FOOT + width + 0.6; w += 0.6) {
          const [x, y] = at(u, w);
          const why = wet.get(x, y) ? 'water' : others.get(x, y) ? 'wall' : !inTownNew(x, y) ? 'out' : onStreet(x, y, 0.3) ? 'street' : roadNear(x, y, 0.4) ? 'path' : null;
          if (why) { fails[why] = (fails[why] ?? 0) + 1; return null; }
        }
        // How far from the stairs' foot to a way people walk.
        const [fx, fy] = at(run + 2, CITY_WALL_FOOT + width / 2);
        let reach = 40;
        for (const r of kept) for (let j = 0; j + 3 < r.p.length; j += 2) reach = Math.min(reach, closestOnSegment(fx, fy, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3])[2] - r.w / 2);
        return { sTop, dir, side, reach, at };
      };
      const found = [], fails = {};
      // 盘门 (B204 盲判第二轮后): 城墙 7's stairs by the barbican stay where they stood before the barbican was redone
      // (landmarks.md 盘门景区: the wall's two stairs don't move), outside the wall at the old top, the flight going down
      // east: the search from that end starts there. (Searched from the wall's end as the others, the new barbican's
      // 2 m longer wall found room on the town side 10 m nearer it first.)
      // (On the side it stood, the nearest spot clear of the paths: the barbican's new path along the wall's foot to
      // 吴门桥 now ends where the old landing was.)
      let pin = null, pinSide = 1;
      for (let s = 0, best = CITY_WALL_FOOT + width; s <= L; s += 0.1) {
        const q = sample(s), d = Math.hypot(q.x - PANMEN_STAIR[0], q.y - PANMEN_STAIR[1]);
        if (d < best) { best = d; pin = s; pinSide = Math.sign(-q.ty * (PANMEN_STAIR[0] - q.x) + q.tx * (PANMEN_STAIR[1] - q.y)) || 1; }
      }
      for (const dir of [1, -1]) {
        let best = null;
        const pinned = pin != null && (dir > 0) === (pin < L / 2);
        const from = pinned ? pin : dir > 0 ? 1 + landing : L - 1 - landing;
        for (let k = 0; k * 2 < L / 2 && !best; k++) {
          const sTop = from + dir * k * 2;
          for (const side of pinned && k < 10 ? [pinSide] : [1, -1]) {
            const f = fits(sTop, dir, side);
            if (f && f.reach < 35) { best = f; break; }
          }
        }
        if (best) found.push(best);
      }
      // A short piece gets one flight, the one nearer a path; long ones one at each end.
      if (found.length === 2 && (L < 90 || Math.abs(found[0].sTop - found[1].sTop) < Math.max(run * 2, L / 2))) found.splice(found[0].reach <= found[1].reach ? 1 : 0, 1);
      for (const f of found) {
        cityWallStairs.push(wi, r1(f.sTop), f.dir, f.side);
        const ring = [f.at(-landing, CITY_WALL_FOOT - 0.5), f.at(run + 1, CITY_WALL_FOOT - 0.5), f.at(run + 1, CITY_WALL_FOOT + width + 0.3), f.at(-landing, CITY_WALL_FOOT + width + 0.3)].flat();
        gateGround.fill([ring], 1, 0.5);
        occFill([ring], 1, 0.5);
        const st = new Raster(gridBounds, 0.5);
        st.fill([ring], 1, 0.3);
        wallGround.fill([ring], 1, 0.3);
        for (const b of outBuildings) if (!b.gone && st.hits([b.p])) b.gone = true;
        for (const h of outHouses) if (!h.gone && st.hits([boxRing(h[0], h[1], h[2], h[3], h[4])])) h.gone = true;
        wallStairLines.push([...f.at(0, CITY_WALL_FOOT + width / 2), ...f.at(run, CITY_WALL_FOOT + width / 2)].map(r1));
        placed++;
      }
      log(`[mini] city wall ${pc.name} (${pc.length.toFixed(0)} m): ${found.length ? found.map((f) => `stairs at ${f.sTop.toFixed(0)} m going ${f.dir > 0 ? 'on' : 'back'}, ${f.reach.toFixed(0)} m from a path`).join('; ') : `no room for stairs ${JSON.stringify(fails)}`}`);
    });
    log(`[mini] city wall stairs: ${placed}`);
    for (const l of cityWalls) wallGround.strokeLine(l, CITY_WALL_FOOT + 0.3);
    for (let i = 0; i + 3 < cityGates.length; i += 4) {
      const h = GATE_HALF[names[cityGates[i + 3]]];
      if (h) wallGround.fill([boxRing(cityGates[i], cityGates[i + 1], cityGates[i + 2], h, CITY_WALL_FOOT + 1.5)], 1, 0.3);
    }
  }

  // 相门广场 (仁恒仓街, opened 2023-09; aerial photos at the opening, ISSUES R36): between 干将东路 and the
  // south end of 相门's wall, from 仁恒仓街's lanes to the moat, the riverside lawn is a square of light granite
  // with young trees in planters in rows. The lawn's south end, cut square to the wall where it starts, is paved.
  const XIANGMEN_SQUARE = { gap: 8, inset: 3 };
  let xiangmenSquare = null;
  {
    // The part of a ring on one side of the line through (px, py) along (dx, dy): right of it, or left.
    const clip = (ring, px, py, dx, dy, keepLeft) => {
      const side = (x, y) => ((x - px) * dy - (y - py) * dx) * (keepLeft ? -1 : 1);
      const out = [];
      for (let i = 0; i < ring.length; i++) {
        const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length], sa = side(ax, ay), sb = side(bx, by);
        if (sa >= 0) out.push([ax, ay]);
        if ((sa >= 0) !== (sb >= 0)) { const t = sa / (sa - sb); out.push([ax + (bx - ax) * t, ay + (by - ay) * t]); }
      }
      return out;
    };
    const wall = cityWalls[0], [wx, wy] = [wall[0], wall[1]], wl = Math.hypot(wall[2] - wx, wall[3] - wy);
    // The cut runs across the wall's line at its south end.
    const [dx, dy] = [-(wall[3] - wy) / wl, (wall[2] - wx) / wl];
    const i = green.findIndex((g) => !g.hl && pointInRing([wx, wy - 20], unflat(g.p)));
    if (i >= 0) {
      const ring = unflat(green[i].p);
      const south = clip(ring, wx, wy, dx, dy, true), north = clip(ring, wx, wy, dx, dy, false);
      if (south.length >= 3 && north.length >= 3) {
        setGreen(i, { ...green[i], p: north.flat().map(r1) });
        xiangmenSquare = south.flat().map(r1);
        addPlaza({ p: xiangmenSquare, pv: 1, tp: 1 });
        log(`[mini] 相门广场: ${Math.round(Math.abs(signedArea(south)))} m² paved off the riverside lawn`);
      }
    }
    if (!xiangmenSquare) log('[mini] 相门广场: no lawn found at the wall\'s south end');
  }

  // The walk along the moat below 相门's wall (aerial photos 2023): from the square north, a few metres in from
  // the water's edge, as far as the lawn goes. A footway, for people and bikes.
  {
    const wet = new Raster(bounds, 1);
    for (const w of waterPolys) wet.fill([w.p, ...(w.hl ?? [])], 1, 0);
    const wall = cityWalls[0], walk = [];
    for (let j = 0; j + 3 < wall.length; j += 2) {
      const [ax, ay, bx, by] = wall.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
      // Right of the wall's line (it runs north from 干将东路) is the moat.
      const nx = (by - ay) / L, ny = -(bx - ax) / L;
      for (let t = j ? 6 : 0; t <= L; t += 6) {
        const x = ax + ((bx - ax) * t) / L, y = ay + ((by - ay) * t) / L;
        let d = XIANGMEN.half + 3;
        while (d < 60 && !wet.get(x + nx * d, y + ny * d)) d += 0.5;
        if (d >= 60 || d - 2.5 < XIANGMEN.half + 2.5) { if (walk.length) break; continue; }
        walk.push(r1(x + nx * (d - 2.5)), r1(y + ny * (d - 2.5)));
      }
    }
    if (walk.length >= 4) {
      addRoad({ k: 4, w: 3, p: walk });
      log(`[mini] 相门 moat walk: ${walk.length / 2} points`);
    }
  }

  // Room for 苏州大学's gate, its forecourt and the main building behind it; real buildings and houses fill in round.
  if (sudaGate) {
    const { x, y, ang } = sudaGate;
    const c = Math.cos(ang), sn = Math.sin(ang);
    const depth = SUDA.court + 2 * SUDA.building.hw;
    // Into the campus: right of the street's direction.
    const ring = boxRing(x + (sn * depth) / 2, y - (c * depth) / 2, ang, SUDA.building.hl + 3, depth / 2 + 1);
    occFill([ring], 1, 0.5);
    gateGround.fill([ring]);
    for (let i = outHouses.length - 1; i >= 0; i--) {
      const [cx, cy, a, hl, hw] = outHouses[i];
      if (occ.hits([boxRing(cx, cy, a, hl, hw)]) && gateGround.hits([boxRing(cx, cy, a, hl, hw)])) spliceHouses(i, 1);
    }
  }

  return { cityWalls, cityGates, CITY_WALL_FOOT, gateGround, gateRaster, scenicGround, kaimingPark, kaimingQuad,
    kaimingFix, cornerPavilion, gardenFronts, WALL_STAIR, wallGround, cityWallStairs, wallStairLines, XIANGMEN_SQUARE,
    xiangmenSquare };
}
