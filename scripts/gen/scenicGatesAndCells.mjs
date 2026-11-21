// The scenic spots' main gates, the sweep cells F3 and G3, 平江路中段.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: gardenWalls, thin, gardenGates, scenicGates, r3, streetFrameAt, done, nameIndex, warp, outBuildings, nameOf,
//   ringCentre, frame, clearSite, rectRing, keepReal, civicKeepOut, estateGateGround, gateRaster, scenicGround,
//   station, addPlaza, waterPolys, kept, templeHalls, cityGates, nearestOn, placeBox, ROOF, tree, lateWalls,
//   quarterKeepOut, warpFlat, archways, lawn, boxRing, civicTrees, CIVIC_LOOK, rockeries, intrusion, cornerPavilion,
//   bboxOf, pingjiang, pingjiangTrees, r2, rowBoats, frontage, outHouses, LEVEL_HEIGHT, QUARTERS, lanesOf, sidesOf,
//   zoned, sideKey, zoneAt, vertexUse, vkey, inTownNew, overlaps, STYLE_OF, addBuilding, estateWalls, addGreen,
//   earlyFinds
// Changes (what it changes itself; not what it hands to a function, nor a list's members): gardenWalls, gardenGates,
//   scenicGates, done, civicKeepOut, estateGateGround, gateRaster, scenicGround, lateWalls, quarterKeepOut, archways,
//   civicTrees, rockeries, cornerPavilion, pingjiangTrees, rowBoats, frontage, estateWalls, earlyFinds,
//   names (by nameIndex), green (by addGreen), plazas (by addPlaza), outBuildings (by addBuilding)
// Gives: ours, yieldedNames, shareIn
import { STYLE, TREE } from '../lib/streetscape.mjs';
import { FRONTAGE, WALL_COLOR } from '../lib/streetProfiles.mjs';
import { frontOf } from '../lib/roadStandard.mjs';
import { closestOnSegment, hash01, pointInRing, r1, signedArea, unflat } from '../lib/geometry.mjs';

export function scenicGatesAndCells(soFar) {
  const { gardenWalls, thin, gardenGates, scenicGates, r3, streetFrameAt, done, nameIndex, warp, outBuildings, nameOf,
    ringCentre, frame, clearSite, rectRing, keepReal, civicKeepOut, estateGateGround, gateRaster, scenicGround,
    station, addPlaza, waterPolys, kept, templeHalls, cityGates, nearestOn, placeBox, ROOF, tree, lateWalls,
    quarterKeepOut, warpFlat, archways, lawn, boxRing, civicTrees, CIVIC_LOOK, rockeries, intrusion, cornerPavilion,
    bboxOf, pingjiang, pingjiangTrees, r2, rowBoats, frontage, outHouses, LEVEL_HEIGHT, QUARTERS, lanesOf, sidesOf,
    zoned, sideKey, zoneAt, vertexUse, vkey, inTownNew, overlaps, STYLE_OF, addBuilding, estateWalls, addGreen,
    earlyFinds } = soFar;
  // ---------- The scenic spots' main gates, where the T-key tour lands (ISSUES B126, src/world/scenicGates.ts) ----------
  // The tour used to land on whatever road was nearest the middle of each place: behind 拙政园, on 狮子林's far side,
  // 盘门's back street. Each gate is built from the panoramas (the kinds' looks are in scenicGates.ts) at its real
  // point, and the tour lands on the pavement or forecourt in front of it, facing it. Records: x, y (the middle of
  // the gate's front), the angle along its front (the place on the left, +w), kind, name, the landing spot x, y.
  // Mirrors SCENIC in scenicGates.ts.
  {
    const SCENIC = { SPOT: 0, ZHUOZHENG: 1, MUSEUM: 2, SHIZILIN: 3, BEISITA: 4, SHUANGTA: 5, CANGLANG: 6, WANGSHI: 7, YIYUAN: 8, WENMIAO: 9, PANMEN: 10, ARCH: 11, TING: 12 };
    // [place, street, real point of the gate's front middle, kind, set back (true: where the real point is, behind a
    //  forecourt; false: its front at the back of the pavement), the ground it takes [u0, u1, depth] (u to the right
    //  seen from the street), the core no building may reach into [u0, u1, depth], how far out the tour lands (m)]
    const SCENIC_GATES = [
      // 东北街 north side facing 园林路's mouth (全景 2017-05 (434,1501)): a gatehouse faced in grey square tiles
      // set diagonally (砖细), 拙政园 in gold on a dark board, black doors in a stone frame, a little tiled roof; east
      // a long board of the garden's picture on the wall, then the two-storey dark timber 西售票处; west a white wall
      // with a moon gate.
      ['拙政园', '东北街', [431, 1509], SCENIC.ZHUOZHENG, false, [-15, 27, 10], [-4, 26, 8], 6],
      // 东北街 north side (全景 2017-05 (305,1472)): 贝聿铭's gate, an opening framed in dark grey stone under a steel
      // truss canopy with a timber ceiling, white walls edged in grey; the name on a white panel to the east; a long
      // grey canvas awning along the west wall over the queue.
      ['苏州博物馆', '东北街', [303, 1482], SCENIC.MUSEUM, false, [-28, 17, 8], [-6.5, 6.5, 5], 7],
      // 园林路 west side (全景 2019-04 (490,1268)): a round-headed opening in a high white wall under a dark tiled
      // coping, black iron gates folded back, the name board over it, a poster frame beside.
      ['狮子林', '园林路', [482, 1266], SCENIC.SHIZILIN, false, [-12, 12, 3], [-2.5, 2.5, 2], 5],
      // The north edge of the forecourt at 人民路 and 西北街 (全景 2022-09 人民路, 2019-04 西北街, satellite): a gate of
      // three bays under three sweeping roofs, the middle one higher, on dark red posts, facing the square.
      ['北寺塔', '西北街', [-468, 1352], SCENIC.BEISITA, true, [-7, 7, 6], [-6.5, 6.5, 5], 9],
      // 定慧寺巷 north side on the 双塔 court's axis (全景 2017-05, 2019-04 (866,-339)): a three-bay gate hall open behind
      // red timber railings, red lanterns, a white gable wall on its west, a stone lion at its east corner.
      ['双塔', '定慧寺巷', [880, -332], SCENIC.SHUANGTA, false, [-6.5, 7.5, 7], [-5.5, 6, 5.5], 4],
      // 阔家头巷 north side (全景 2014-08 (936,-1285)): a gate house with a black door between grey stone piers and drum
      // stones, red lanterns and couplets, the heritage plates on the wall to its west. (On 轿厅's axis, below.)
      ['网师园', '阔家头巷', [931, -1279], SCENIC.WANGSHI, false, [-6, 9, 7], [-5, 8, 6.5], 3.5],
      // 人民路 west side (全景 2022-11 (-252,-162)): a white gate block a little higher than the wall of lattice windows
      // on its south, a stone-framed door with 怡园 over it, a big blue-framed picture of the garden beside.
      ['怡园', '人民路', [-270, -166], SCENIC.YIYUAN, false, [-5.5, 5.5, 5], [-4.6, 4.6, 4], 3],
      // 人民路 west side (全景 2022-01 (-67,-1501)): a plain opening in the long red wall, one dark red leaf open, black
      // plates either side, the blue number plate 人民路 613.
      ['苏州文庙', '人民路', [-79, -1503], SCENIC.WENMIAO, false, [-8, 8, 2], [-2, 2, 1], 3],
      // West of 东大街 at 西二路's mouth (全景 2022-01 (-495,-2227), satellite): across a big car park, a memorial gate of
      // three bays on granite posts with drum stones, red-lacquered beams, the middle roof high and sweeping, the
      // ticket hall behind it, 瑞光塔 beyond on the axis. The way in to both 盘门 and 瑞光塔 from the town.
      ['盘门景区', '东大街', [-540, -2238], SCENIC.PANMEN, true, [-9, 9, 16], [-8, 8, 14], 10],
      // F3 (B128): not a scenic spot but 狮林苑's gate on 狮子林巷's south side, built with the same kit (scenicGates.ts
      // estateArch; no tour stop): a round-headed opening in the estate's white wall, the middle raised under its own
      // tiled roof, black iron gates folded back, 狮林苑 on a stone tablet over it (全景 2019-04 狮子林巷 #4 looking
      // 132–171°, 传芳巷 #1 looking 172°).
      ['狮林苑', '狮子林巷', [621, 1226], SCENIC.ARCH, false, [-6, 6, 4], [-1.8, 1.8, 2], 3],
      // 平江路's stele pavilion at its south mouth, on the river side facing the street, under big camphors (全景
      // 2017-05 (966,-25) looking 270–300°; scenicGates.ts stelePavilion; ISSUES B129). No tour stop (the 平江路
      // landing is up the street).
      ['平江路碑亭', '平江路', [960, -21], SCENIC.TING, false, [-3.6, 3.6, 4.2], [-2.2, 2.2, 3.6], 3],
    ];
    /** Cuts the garden walls where they run inside the ring (a compact-map ring), piece by half metre. */
    const cutGardenWalls = (ring) => {
      const R = unflat(ring);
      let cut = 0;
      for (let i = gardenWalls.length - 1; i >= 0; i--) {
        const w = gardenWalls[i], pts = [];
        for (let k = 0; k + 3 < w.length; k += 2) {
          const [ax, ay, bx, by] = w.slice(k, k + 4), L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L / 0.5));
          for (let j = k ? 1 : 0; j <= n; j++) pts.push([ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n]);
        }
        if (!pts.some((p) => pointInRing(p, R))) continue;
        const runs = [];
        let run = [];
        for (const p of pts) {
          if (pointInRing(p, R)) { if (run.length >= 2) runs.push(run); run = []; cut++; } else run.push(p);
        }
        if (run.length >= 2) runs.push(run);
        gardenWalls.splice(i, 1, ...runs.filter((r) => Math.hypot(r[r.length - 1][0] - r[0][0], r[r.length - 1][1] - r[0][1]) > 0.6).map((r) => {
          const keep = r.map((_, j) => j === 0 || j === r.length - 1);
          thin(r, keep, 0, r.length - 1, 0.05);
          return r.filter((_, j) => keep[j]).flat().map(r1);
        }));
      }
      return cut;
    };
    /** The garden's own gate records (gardenGates, 6 numbers each) near the scenic gate go; others are side ways in. */
    const settleGardenGates = (n, gx, gy, near) => {
      for (let i = gardenGates.length - 6; i >= 0; i -= 6) {
        if (gardenGates[i + 5] !== n) continue;
        if (Math.hypot(gardenGates[i] - gx, gardenGates[i + 1] - gy) < near) gardenGates.splice(i, 6);
        else gardenGates[i + 4] = 0;
      }
    };
    const pushGate = (F, u, w, kind, n, spot) => {
      const [gx, gy] = F.at(u, w);
      scenicGates.push(r1(gx), r1(gy), r3(F.ang), kind, n, r1(spot[0]), r1(spot[1]));
    };
    for (const [place, street, [rx, ry], kind, setBack, [s0, s1, sd], [c0, c1, cd], out] of SCENIC_GATES) {
      const F = streetFrameAt(street, rx, ry);
      if (!F) { done.push(`${place}大门：没有${street}`); continue; }
      const n = nameIndex(place);
      let u = 0, w = F.w0;
      if (setBack) [u, w] = F.uw(...warp(rx, ry));
      // 网师园's gate stands on its 轿厅's axis (the residence runs north from it: 轿厅, 万卷堂, 撷秀楼).
      if (kind === SCENIC.WANGSHI) {
        const [mx, my] = warp(rx, ry);
        const halls = outBuildings.filter((b) => !b.gone && b.n != null && nameOf(b.n) === '轿厅').map((b) => [b, Math.hypot(ringCentre(b.p)[0] - mx, ringCentre(b.p)[1] - my)]).sort((a, c) => a[1] - c[1]);
        if (halls.length && halls[0][1] < 40) u = F.uw(...ringCentre(halls[0][0].p))[0];
      }
      const G = frame(...F.at(u, w), F.ux, F.uy);
      let cleared = clearSite(rectRing(G, s0, s1, -1.5, sd), keepReal);
      civicKeepOut.push(rectRing(G, s0, s1, -2.6, sd));
      estateGateGround.push(rectRing(G, s0, s1, -0.5, sd));
      // No shop board or shopfront in the gate's ground (the museum's name board had hung under its canopy).
      gateRaster.fill([rectRing(G, s0, s1, -0.5, sd)], 1, 0.3);
      scenicGround.fill([rectRing(G, s0, s1, -1.5, sd)], 1, 0.3);
      // Set back behind a forecourt: the forecourt is open to the street (北寺塔's had an old block on its edge).
      if (setBack && w - F.w0 > 2) {
        const yard = rectRing(F, u + c0, u + c1, F.w0, w);
        cleared += clearSite(yard, (b) => !Array.isArray(b) && b.n != null);
        const Y = unflat(yard);
        for (const b of outBuildings) if (!b.gone && b.n == null && b !== station && b.s !== STYLE.PAGODA && (unflat(b.p).some((pt) => pointInRing(pt, Y)) || Y.some((pt) => pointInRing(pt, unflat(b.p))))) { b.gone = true; cleared++; }
        civicKeepOut.push(yard);
        estateGateGround.push(yard);
      }
      // Nothing (the museum's entrance block on the map, a house) stands in the gate's own ground.
      const core = unflat(rectRing(G, c0, c1, 0, cd));
      let gone = 0;
      for (const b of outBuildings) {
        if (b.gone || b === station || b.s === STYLE.PAGODA) continue;
        const B = unflat(b.p);
        if (B.some((pt) => pointInRing(pt, core)) || core.some((pt) => pointInRing(pt, B))) { b.gone = true; gone++; }
      }
      const cut = cutGardenWalls(rectRing(G, s0 - 0.3, s1 + 0.3, -1.2, 2.2));
      settleGardenGates(n, ...G.at(0, 0), 30);
      // 盘门景区: the car park between 东大街 and the gate (OSM still had a block on it).
      if (kind === SCENIC.PANMEN) {
        const lot = rectRing(F, u - 16, u + 16, F.w0, w + 0.5);
        clearSite(lot, (b) => !Array.isArray(b) && b.n != null);
        for (const b of outBuildings) if (!b.gone && b.n == null && pointInRing(ringCentre(b.p), unflat(lot))) b.gone = true;
        addPlaza({ p: signedArea(unflat(lot)) > 0 ? lot : unflat(lot).reverse().flat() });
        civicKeepOut.push(lot);
      }
      // (The stele pavilion stands on the strip of cobbles between the street and the river: its front pulled 1.1 m
      // in from the paving's edge, or its back hangs over the water.)
      pushGate(G, 0, kind === SCENIC.TING ? -1.1 : 0, kind, n, G.at(0, -out));
      done.push(`${place}大门 清 ${cleared + gone}、园墙 ${cut}`);
    }
    // 沧浪亭 (全景 沧浪亭街 2019-04 (65,-1577)): from 沧浪亭街 a slab bridge over the pond to a door in the white wall on
    // the south bank under a little tiled hood, the gate hall behind. The garden's outline runs out over the pond, so
    // the wall's own gate had stood halfway along the bridge (the user, 11-05: 门怎么开在桥中间): the gate goes where
    // the bridge comes ashore on the garden's side, square to it, the hall behind it in place of the map's block there;
    // the landing at the bridge's other end on 沧浪亭街.
    {
      const n = nameIndex('沧浪亭');
      let at = -1;
      for (let i = 0; i + 5 < gardenGates.length; i += 6) if (gardenGates[i + 5] === n && gardenGates[i + 4] === 1) at = i;
      if (at < 0) done.push('沧浪亭大门：没有园门');
      else {
        const [gx, gy, ang] = gardenGates.slice(at, at + 3);
        gardenGates.splice(at, 6);
        const W0 = frame(gx, gy, Math.cos(ang), Math.sin(ang));
        const wet = (x, y) => waterPolys.some((q) => pointInRing([x, y], unflat(q.p)));
        // The bridge through the old gate, and its end on the garden's side (+w), the way it runs there.
        let end = null;
        for (const r of kept) {
          if (!r.b) continue;
          let near = Infinity;
          for (let j = 0; j + 3 < r.p.length; j += 2) near = Math.min(near, closestOnSegment(gx, gy, ...r.p.slice(j, j + 4))[2]);
          if (near > 3 || (end && near >= end.near)) continue;
          const k = r.p.length - 2, pick = W0.uw(r.p[k], r.p[k + 1])[1] > W0.uw(r.p[0], r.p[1])[1];
          const [ex, ey, fx, fy] = pick ? [r.p[k], r.p[k + 1], r.p[k - 2], r.p[k - 1]] : [r.p[0], r.p[1], r.p[2], r.p[3]];
          const L = Math.hypot(ex - fx, ey - fy) || 1;
          end = { near, x: ex, y: ey, dx: (ex - fx) / L, dy: (ey - fy) / L, road: r };
        }
        // The bridge itself is a low flat run of granite slabs between short posts (全景 2019-04, 2022-01), not a hump.
        if (end?.road) end.road.fb = 1;
        // (No bridge: from the old gate inward to dry ground.)
        if (!end) { let s = 0; while (s < 15 && wet(...W0.at(0, s))) s += 0.25; const [x, y] = W0.at(0, s); end = { x, y, dx: -W0.uy, dy: W0.ux }; }
        const B = frame(end.x, end.y, end.dy, -end.dx);
        let ashore = 0;
        while (ashore < 3 && wet(...B.at(0, ashore))) ashore += 0.25;
        const G = frame(...B.at(0, ashore), B.ux, B.uy);
        cutGardenWalls(rectRing(G, -5.3, 5.3, -1.2, 1.2));
        let cleared = clearSite(rectRing(G, -5.5, 5.5, 0, 6.5), keepReal);
        const core = unflat(rectRing(G, -5.2, 5.2, 0.3, 6.2));
        for (const b of outBuildings) {
          if (b.gone || b === station || b.s === STYLE.PAGODA) continue;
          const R = unflat(b.p);
          if (R.some((pt) => pointInRing(pt, core)) || core.some((pt) => pointInRing(pt, R))) { b.gone = true; cleared++; }
        }
        civicKeepOut.push(rectRing(G, -5.5, 5.5, -1, 6.5));
        gateRaster.fill([rectRing(G, -5.5, 5.5, -0.5, 6.5)], 1, 0.3);
        // Back over the water to the far bank, and a couple of metres on.
        let d = 0.5, seenWater = false;
        for (; d < 40; d += 0.5) { const p = G.at(0, -d); if (wet(...p)) seenWater = true; else if (seenWater) break; }
        pushGate(G, 0, 0, SCENIC.CANGLANG, n, G.at(0, -(d + 2.5)));
        done.push(`沧浪亭大门 挪到桥南头 ${Math.hypot(G.ox - gx, G.oy - gy).toFixed(1)} m、桥长 ${d.toFixed(1)}、清 ${cleared}`);
      }
    }
    // Landing spots with no gate of their own: 观前街 before 玄妙观's 山门 (its front faces the street, on the right of
    // its angle); 平江路 at its south mouth on 干将东路, looking up it (no gate or archway there, 全景 2017-05, 2022-11);
    // 阊门 on 西中市 inside the gate, facing it.
    if (templeHalls.length >= 6) {
      const [hx, hy, ang, , hw] = templeHalls;
      const G = frame(hx, hy, Math.cos(ang), Math.sin(ang));
      pushGate(G, 0, 0, SCENIC.SPOT, nameIndex('观前街'), G.at(0, -(hw + 9)));
    }
    {
      let end = null;
      for (const r of kept) {
        if (nameOf(r.n) !== '平江路') continue;
        for (const k of [0, r.p.length - 2]) if (!end || r.p[k + 1] < end.y) {
          const j = k ? k - 2 : 2, L = Math.hypot(r.p[j] - r.p[k], r.p[j + 1] - r.p[k + 1]) || 1;
          end = { x: r.p[k], y: r.p[k + 1], ux: (r.p[j] - r.p[k]) / L, uy: (r.p[j + 1] - r.p[k + 1]) / L };
        }
      }
      if (end) {
        // On the street's own line up from its mouth, over 苑桥 (the mouth is the bridge over 干将河) onto the street
        // proper (it bends along 平江河; straight on is the water).
        const along = (d) => {
          let best = null;
          for (const r of kept) {
            if (nameOf(r.n) !== '平江路') continue;
            for (let j = 0; j + 3 < r.p.length; j += 2) {
              const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
              for (let t = 0; t <= L; t += 0.5) {
                const x = ax + ((bx - ax) * t) / (L || 1), y = ay + ((by - ay) * t) / (L || 1), e = Math.abs(Math.hypot(x - end.x, y - end.y) - d);
                if (e < 0.6 && (!best || y > best[1])) best = [x, y];
              }
            }
          }
          return best;
        };
        const at = along(36), look = along(60);
        if (at && look) scenicGates.push(r1(look[0]), r1(look[1]), 0, SCENIC.SPOT, nameIndex('平江路'), r1(at[0]), r1(at[1]));
        else done.push('平江路南口：找不到落点');
      } else done.push('平江路南口：没有平江路');
    }
    {
      const n = nameIndex('阊门');
      let at = -1;
      for (let i = 0; i + 3 < cityGates.length; i += 4) if (cityGates[i + 3] === n) at = i;
      if (at >= 0) {
        const [gx, gy, ang] = cityGates.slice(at, at + 3);
        const G = frame(gx, gy, Math.cos(ang), Math.sin(ang));
        const [ix, iy] = G.at(0, 18), R = nearestOn('西中市', ix, iy);
        const spot = R && R.d < 12 ? [R.x, R.y] : [ix, iy];
        const T = frame(gx, gy, -Math.cos(ang), -Math.sin(ang));
        pushGate(T, 0, 0, SCENIC.SPOT, n, spot);
      } else done.push('阊门：没有城门');
    }
  }
  // 太湖雪丝绸大厦 (dark glass, 19.6 m, OSM) on 人民路 at 闾邱坊巷's corner, which the compact map had dropped (B106):
  // placed before the lanes are lined, so 闾邱坊巷's blocks keep off it (B107).
  {
    const F = streetFrameAt('人民路', -355, 687);
    if (F) {
      clearSite(rectRing(F, -13, 13, F.w0 - 0.2, F.w0 + 20), keepReal);
      const b = placeBox(F, [-12, 12, F.w0, F.w0 + 18], 19.6, { s: STYLE.COMMERCIAL, ns: 0, gw: 1, n: nameIndex('太湖雪丝绸大厦') }, undefined, false, 6);
      done.push(b ? '太湖雪' : '太湖雪 放不下');
    }
  }
  // E6 (B115): 苏州温德姆花园酒店 on 干将东路's north side by 宫巷 (全景 2022-09 #21: eight storeys in cream render under a
  // grey hipped roof, a green glass entrance tower, set back behind a forecourt of parked cars, windmill palms and
  // shrubs); OSM has it, the compact map had dropped it for shops.
  {
    // (East of it an unnamed path runs up from 干将路 at real x ≈ 150: the block keeps west of it.)
    const F = streetFrameAt('干将东路', 116, -178);
    if (F) {
      clearSite(rectRing(F, -14, 14, F.w0 - 0.2, F.w0 + 18), keepReal);
      // (Its back is short of 富仁坊巷's carriageway at the compact map's half scale: a shallower block.)
      const b = placeBox(F, [-12, 12, F.w0 + 6, F.w0 + 17], 27, { s: STYLE.COMMERCIAL, ns: 0, n: nameIndex('苏州温德姆花园酒店') }, ROOF.HIP, false, 6);
      addPlaza({ p: rectRing(F, -12, 12, F.w0, F.w0 + 5.5) });
      civicKeepOut.push(rectRing(F, -13, 13, F.w0 - 0.2, F.w0 + 18));
      for (const [u, w] of [[-11, 1.0], [-5, 1.0], [5, 1.0], [11, 1.0], [-11, 4.5], [11, 4.5]]) tree(F, u, F.w0 + w, 0.9, TREE.PALM);
      done.push(b ? '温德姆' : '温德姆 放不下');
    } else done.push('温德姆：没有干将东路');
  }
  // C5 (B109): 城隍庙's whitewashed wall along 王天井巷's east side north of 范庄前, under a wave of dark tiles with
  // lattice windows (全景 2019-04, 2022-09 #15–16); the shops the compact map had there go.
  {
    // (Along the east way, 百度's 河沿下塘 since B146: the name it is found and lined by.)
    const F = streetFrameAt('河沿下塘', -640, 385);
    if (F) {
      const cleared = clearSite(rectRing(F, -36, 36, F.w0 - 0.2, F.w0 + 14), keepReal);
      // (Laid once the lanes are lined: clearing their strips takes street walls with it.)
      // Each 2 m piece set off the lane where it runs there (the lane bends; a straight run reached onto it).
      const [sx, sy] = F.at(0, 1), [ox, oy] = F.at(0, 0), side = [sx - ox, sy - oy];
      const edge = (u) => { const [x, y] = F.at(u, 0), R = nearestOn('河沿下塘', x, y), nx = -R.uy, ny = R.ux, k = nx * side[0] + ny * side[1] > 0 ? 1 : -1; return [R.x + nx * k * (R.reach + 0.7), R.y + ny * k * (R.reach + 0.7)]; };
      // (Clear of the lanes that meet it, 范庄前 at its south end: the wall stands north of it.)
      const others = kept.filter((r) => nameOf(r.n) !== '河沿下塘' && !r.u && !r.b);
      const onOther = (x, y) => others.some((r) => { for (let j = 0; j + 3 < r.p.length; j += 2) if (closestOnSegment(x, y, ...r.p.slice(j, j + 4))[2] < r.w / 2 + frontOf(r) + 2) return true; return false; });
      // (B115: a garden wall, so it has the lattice windows of the panoramas; one run between the lanes that cross it.)
      lateWalls.push(() => {
        let run = [];
        const flush = () => { if (run.length >= 4) gardenWalls.push(run.map(r1)); run = []; };
        for (let u = -35; u < 35; u += 2) {
          const a = edge(u), b = edge(Math.min(35, u + 2));
          if (onOther(a[0], a[1]) || onOther(b[0], b[1])) { flush(); continue; }
          if (!run.length) run.push(...a);
          run.push(...b);
        }
        flush();
      });
      civicKeepOut.push(rectRing(F, -36, 36, F.w0, F.w0 + 3));
      // (The lanes lined next, 范庄前's corner blocks, keep behind it: the temple's ground.)
      quarterKeepOut.push(rectRing(F, -36, 36, F.w0 - 0.2, F.w0 + 14));
      done.push(`城隍庙墙 清 ${cleared}`);
    } else done.push('城隍庙墙：没有河沿下塘');
  }
  // 吉买盛 on the south side of 马大篡巷 by 人民路 (全景 2019-04 马大篡巷 #1: a four-storey box in grey stone cladding over a
  // glass ground floor, motorbikes parked along it), B107. The compact map had small houses there.
  {
    const F = streetFrameAt('马大篡巷', -452, 498);
    if (F) {
      clearSite(rectRing(F, -16, 16, F.w0 - 0.2, F.w0 + 22), keepReal);
      const b = placeBox(F, [-15, 15, F.w0, F.w0 + 20], 17.5, { s: STYLE.COMMERCIAL, ns: 0, n: nameIndex('吉买盛') }, undefined, false, 6);
      done.push(b ? '吉买盛' : '吉买盛 放不下');
    } else done.push('吉买盛：没有马大篡巷');
  }
  // F6 (B120): the whole block between 干将东路, 凤凰街 and the two arms of 鹅颈湾 is a building site (中亿丰建设,
  // 全景 2019-04 to 2022-11; satellite: bare earth, piling, a makeshift car park, site cabins): hoardings round it
  // (laid with the sweep's finds), nothing standing inside but a row of two-storey white cabins behind the south
  // hoarding (鹅颈湾 #4). The map had 仿古 shops and walk-ups there.
  {
    const site = warpFlat([[586, -152], [694, -150], [697, -282], [588, -284]].flat(), true, 3);
    const cleared = clearSite(site, (b) => !Array.isArray(b) && b.n != null);
    quarterKeepOut.push(site);
    const F = streetFrameAt('鹅颈湾', 655, -270);
    const cabin = F && placeBox(F, [-11, 11, F.w0 + 1.5, F.w0 + 7.5], 5.8, { s: STYLE.MODERN, ns: 1, wt: 1, civic: true }, undefined, true, 4);
    done.push(`鹅颈湾工地 清 ${cleared}${cabin ? '、板房' : '、板房放不下'}`);
  }
  // E3 (B123): 苏州市立医院东区 fills the block between 白塔西路, 谢衙前 and 临顿河 (全景 2017-05 无名巷 #1–8): five- to
  // seven-storey white ward blocks, 住院部 with green glass over a canopied entrance, a footbridge between two of them,
  // car parks and gardens; the map had walk-ups and old houses there and no lanes to line. Its street fronts are lined
  // as the streets are (白塔西路's `ward`, 谢衙前's QUARTERS); inside, the small houses go and three blocks stand.
  {
    const ring = warpFlat([[135, 990], [290, 990], [290, 1140], [135, 1112]].flat(), true, 3);
    const cleared = clearSite(ring, keepReal);
    const F = streetFrameAt('白塔西路', 205, 962);
    const wards = F ? [[[-26, -2, 26, 38], 22], [[4, 28, 26, 38], 19], [[-18, 12, 44, 55], 19]].map(([[a, b, c, d], h]) => placeBox(F, [a, b, F.w0 + c, F.w0 + d], h, { s: STYLE.MODERN, ns: 1, wt: 1, civic: true }, undefined, true, 4)).filter(Boolean).length : 0;
    done.push(`市立医院东区 清 ${cleared}、病房楼 ${wards}/3`);
  }
  // 定慧寺巷's mouth on 凤凰街: a granite 牌坊 of two posts and a lintel a few metres in from the kerb (全景 2017-05
  // 定慧寺巷 #8, 2019-04 凤凰街 #17; B120).
  {
    const segs = kept.filter((r) => nameOf(r.n) === '定慧寺巷' && !r.u && !r.b);
    const [fx, fy] = warp(704, -359);
    let best = null;
    for (const r of segs) for (const [i, j] of [[0, 2], [r.p.length - 2, r.p.length - 4]]) {
      const d = Math.hypot(r.p[i] - fx, r.p[i + 1] - fy);
      if (!best || d < best.d) best = { d, x: r.p[i], y: r.p[i + 1], tx: r.p[j] - r.p[i], ty: r.p[j + 1] - r.p[i + 1], w: r.w };
    }
    const Fh = best && nearestOn('凤凰街', best.x, best.y);
    if (best && Fh) {
      const l = Math.hypot(best.tx, best.ty) || 1, ux = best.tx / l, uy = best.ty / l;
      // In from 凤凰街's kerb by 3 m (its pavement): 苏公弄 comes in only 17 m on, the compact map's squeeze (B120).
      const half = Math.max(...kept.filter((r) => nameOf(r.n) === '凤凰街').map((r) => r.w / 2));
      let s = 0;
      while (s < 40 && (nearestOn('凤凰街', best.x + ux * s, best.y + uy * s)?.d ?? 99) < half + 3) s += 0.5;
      // (Two posts and one opening, kind 2, the posts clear of the carriageway.)
      archways.push(r1(best.x + ux * s), r1(best.y + uy * s), Math.round(Math.atan2(ux, -uy) * 1000) / 1000, r1(best.w + 2), 2);
      done.push('定慧寺巷牌坊');
    } else done.push('定慧寺巷牌坊：没有路');
  }
  // 定慧寺巷's little garden on the south side by 八宝街: a hexagonal 仿古 pavilion under grey tiles among shrubs, stone
  // benches (全景 2019-04 定慧寺巷 #4; B120).
  {
    const F = streetFrameAt('定慧寺巷', 878, -352);
    const pav = F && placeBox(F, [-1.7, 1.7, F.w0 + 3, F.w0 + 6.4], 3.6, { s: STYLE.PAVILION }, undefined, true, 6);
    done.push(pav ? '定慧寺巷小亭' : '定慧寺巷小亭放不下');
  }
  // ---------- F3 (ISSUES B128; 全景 2014-05, 2017-05, 2019-04, satellite) ----------
  {
    /** A real rectangle [x0, x1, y0, y1] as a box in frame F: centre and length from the warp, `depth` metres deep. */
    const realBox = (F, [x0, x1, y0, y1], depth) => {
      const c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => F.uw(...warp(x, y)));
      const u0 = Math.min(...c.map((p) => p[0])), u1 = Math.max(...c.map((p) => p[0])), wm = c.reduce((s, p) => s + p[1], 0) / 4;
      return [u0, u1, wm - depth / 2, wm + depth / 2];
    };
    const WALKUP = { s: STYLE.MODERN, ns: 1, wt: 1, od: 1 };
    // The height data has the 1980s walk-ups between 狮子林巷, 平江河, 潘儒巷 and 园林路 as seven- and eight-storey
    // blocks (20–24 m); the panoramas show five storeys under a roof south of 坝上巷 (狮子林巷 #2–3, 坝上巷 #1–2, #4,
    // 后芳弄 #1) and four between 坝上巷 and 潘儒巷 (satellite: rows of white gables).
    let capped = 0;
    for (const [ring, top] of [
      [[[495, 1232], [712, 1246], [712, 1322], [495, 1302]], 15.5],
      [[[495, 1302], [712, 1322], [712, 1380], [495, 1392]], 12.5],
    ]) {
      const R = unflat(warpFlat(ring.flat(), true, 3));
      for (const b of outBuildings) if (!b.gone && b.n == null && b.h > top && b.s !== STYLE.PAGODA && pointInRing(ringCentre(b.p), R)) { b.h = top; capped++; }
    }
    // 狮林苑 (the name on its arch gate, 狮子林巷 #4): the estate filling the block between 白塔东路's walk-ups, 园林路's
    // shops, 狮子林巷 and 平江河, rows of five-storey white walk-ups running east–west round a green (satellite; 全景
    // 2019-04 狮子林巷 #2–4, 传芳巷 #1–2). The compact map had three blocks and a few houses on bare ground there. Its
    // rows here are every other one of the real ones (the map is half the size); the lanes round it line the edges.
    const estate = warpFlat([[552, 1062], [693, 1066], [697, 1196], [548, 1192]].flat(), true, 3);
    const estCleared = clearSite(estate);
    const FE = streetFrameAt('白塔东路', 620, 1100);
    let rows = 0;
    // (Placed in the compact map's own metres, between the estate's two lanes there: the old lane round its west and
    // south, the lane in from 园林路 across its middle. Placed by the real rows first, three of six pressed on them.)
    if (FE) for (const [mx, my, hl] of [[338, 606, 11], [370, 608, 12], [334, 632, 13], [368, 628, 12]]) {
      const b = placeBox(frame(mx, my, FE.ux, FE.uy), [-hl, hl, -5, 5], 15, WALKUP, ROOF.HIP, false, 4);
      if (b) { rows++; quarterKeepOut.push(b.p); }
    }
    // The green in the middle: grass and a few big trees.
    const [gx, gy] = warp(605, 1150);
    lawn(boxRing(gx, gy, FE?.ang ?? 0, 6, 4).map(r1));
    for (const [x, y, k] of [[598, 1146, TREE.CAMPHOR], [612, 1156, TREE.PLANE], [606, 1140, TREE.OSMANTHUS]]) { const [tx, ty] = warp(x, y); civicTrees.push(r1(tx), r1(ty), 0.9, k); }
    done.push(`狮林苑 清 ${estCleared}、楼 ${rows}/4、限高 ${capped}`);
    // 书香府邸·平江府 (our reading: the name isn't legible in the panoramas): the hotel filling the block east of 平江路
    // between 白塔东路 and 传芳巷, white three-storey 苏式 blocks under grey roofs, a dark timber gallery, a car park by
    // 平江路, a garden of rocks and a pavilion inside; on 白塔东路 a timber porch, a high white wall and a yellow box
    // before the drive (白塔东路 #5–6, 无名巷 #1–2, #4, #6–9, 传芳巷 #3). The compact map had 仿古 shops through it.
    const hotel = warpFlat([[792, 1104], [930, 1124], [958, 1150], [952, 1244], [792, 1244]].flat(), true, 3);
    const hotCleared = clearSite(hotel);
    quarterKeepOut.push(hotel);
    const FH = streetFrameAt('白塔东路', 870, 1150);
    let halls = 0;
    if (FH) {
      for (const [r, h, roof] of [[[800, 860, 1150, 1158], 10.5, ROOF.HIP_GABLE], [[870, 950, 1180, 1188], 10.5, ROOF.HIP_GABLE], [[830, 930, 1226, 1234], 10.5, ROOF.GABLE], [[880, 935, 1130, 1138], 7.5, ROOF.HIP_GABLE]]) {
        // 第 4 座殿东头收到 x 935：原来到 950，缩小版里顶到 无名38 西侧表楼第一排（F3-无名38 6，R9 诊断 D）
        if (placeBox(FH, realBox(FH, r, 11), h, { s: STYLE.CIVIC, lm: CIVIC_LOOK.WHITE }, roof, true, 4)) halls++;
      }
      const [px, py] = warp(800, 1126);
      const lot = boxRing(px, py, FH.ang, 7, 5).map(r1);
      addPlaza({ p: signedArea(unflat(lot)) > 0 ? lot : unflat(lot).reverse().flat() });
      // 亭放在第 2、4 座殿之间的院子里：原来 (842,1200) 落在 无名36 18 的前院里（R9 诊断 D），挪到 (842,1188) 又挡了
      // 无名37 北侧表楼 6 的店门（R9 第二次生成），院子当中离两条巷的表楼都 25 m 以上
      const [qx, qy] = warp(910, 1158);
      const pav = placeBox(frame(qx, qy, FH.ux, FH.uy), [-1.7, 1.7, -1.7, 1.7], 3.6, { s: STYLE.PAVILION }, undefined, true, 3);
      rockeries.push(r1(qx + 3), r1(qy - 2.5), 2.2, 1.6, 31);
      for (const [x, y] of [[828, 1190], [858, 1212], [888, 1166], [930, 1210]]) { const [tx, ty] = warp(x, y); civicTrees.push(r1(tx), r1(ty), 0.85, TREE.CAMPHOR); }
      done.push(`书香府邸 清 ${hotCleared}、楼 ${halls}/4${pav ? '、亭' : ''}`);
    }
    // 白塔东路 and 园林路's north-east corner: a four-storey white 苏式 block whose corner rises as an octagonal tower
    // of balconied storeys under swept eaves, 全家 on its ground floor (全景 2019-04 白塔东路 #12–13, 园林路 #1).
    // (Its corner where the compact map leaves room: from the real spot in toward the block, up to 7 m.)
    const R8 = 3.6, [c0x, c0y] = warp(557, 1036), [inx, iny] = warp(575, 1060);
    const il = Math.hypot(inx - c0x, iny - c0y) || 1;
    let oct = null, cx = c0x, cy = c0y;
    for (let d = 0; d <= 7 && !oct; d += 0.5) {
      cx = c0x + ((inx - c0x) / il) * d; cy = c0y + ((iny - c0y) / il) * d;
      const o = [];
      for (let k = 0; k < 8; k++) { const a = (k + 0.5) * Math.PI / 4; o.push(r1(cx + Math.cos(a) * R8), r1(cy + Math.sin(a) * R8)); }
      if (intrusion(o).d <= 0) oct = o;
    }
    // (B152: the five-storey pagoda here was made up, B128. The panorama shows a three-storey corner block with a small
    // octagonal pavilion on its roof corner: the F3 tables' 园林路 8 / 白塔东路 11 build the block, the pavilion is put
    // on it as the buildings are written out; the quarters stay off the corner.)
    if (oct) {
      quarterKeepOut.push(oct);
      cornerPavilion.push(r1(c0x), r1(c0y));
      done.push('园林路口楼顶八角亭');
    } else done.push('园林路口楼顶八角亭放不下');
    // 狮子林巷 #4: a little railed garden of shrubs and trees on the north side (left empty by the lining).
    const [sx, sy] = warp(612, 1244);
    lawn(boxRing(sx, sy, FE?.ang ?? 0, 4, 3).map(r1));
    for (const [x, y] of [[607, 1244], [616, 1247]]) { const [tx, ty] = warp(x, y); civicTrees.push(r1(tx), r1(ty), 0.75, TREE.CAMPHOR); }
    // 坝上巷 #3: a small car park under big trees on the south side, a 仿古 pavilion among them.
    const FB = streetFrameAt('坝上巷', 585, 1300);
    const bp = FB && placeBox(FB, [-1.6, 1.6, FB.w0 + 6, FB.w0 + 9.2], 3.6, { s: STYLE.PAVILION }, undefined, true, 4);
    if (FB) {
      const yard = rectRing(FB, -6, 6, FB.w0 + 0.2, FB.w0 + 5);
      addPlaza({ p: signedArea(unflat(yard)) > 0 ? yard : unflat(yard).reverse().flat() });
      for (const u of [-5, 5]) tree(FB, u, FB.w0 + 8, 1.0, TREE.CAMPHOR);
    }
    done.push(bp ? '坝上巷小亭' : '坝上巷小亭放不下');
  }
  // ---------- G3 (ISSUES B131; 全景 2014-05, 2019-04, satellite) ----------
  // South of 白塔东路 from about 40 m east of 仓街 to 北仓街's corner by 东园's lake: a big asphalt car park packed with
  // cars, plane trees along its edges, the toll booth and P sign on 白塔东路 (全景 #2–3 looking south, satellite). The
  // compact map had shops there.
  {
    const lot = warpFlat([1152, 1092, 1224, 1092, 1226, 1146, 1150, 1142], true, 3);
    const cleared = clearSite(lot, (b) => !Array.isArray(b) && (b.n != null || b.civic));
    addPlaza({ p: signedArea(unflat(lot)) > 0 ? lot : unflat(lot).reverse().flat() });
    civicKeepOut.push(lot);
    quarterKeepOut.push(lot);
    for (const [x, y] of [[1158, 1098], [1182, 1096], [1206, 1096], [1220, 1112], [1220, 1130]]) { const [tx, ty] = warp(x, y); civicTrees.push(r1(tx), r1(ty), 1.0, TREE.PLANE); }
    done.push(`白塔东路停车场 清 ${cleared}`);
  }
  // ---------- 平江路中段 (用户 11-06, ISSUES B129) ----------
  // Trees along the river side of the street, in the cobbles between the slabs and the water: camphors, smooth grey
  // deciduous trees and now and then a willow leaning out (全景 2015-07 新桥, 2017-05 干将路口, 2019-04 大儒巷 #10).
  // And the rowed tourist boats' way (摇橹船, from the landing in the basin behind the visitor centre by 白塔东路,
  // satellite: a dozen boats moored there): down 平江河's middle to 干将路 and back, WorldData.rowBoats (boats.ts).
  {
    const polys = waterPolys.filter((w) => { const [x0, y0, x1, y1] = bboxOf(w.p); return x1 > 330 && x0 < 620 && y1 > -90 && y0 < 640; }).map((w) => unflat(w.p));
    const wet = (x, y) => polys.some((P) => pointInRing([x, y], P));
    const samples = [];
    for (const r of pingjiang.mid) {
      if (r.b) continue;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
        for (let t = 0; t < L; t += 2) samples.push({ x: ax + ((bx - ax) * t) / L, y: ay + ((by - ay) * t) / L, nx: -(by - ay) / L, ny: (bx - ax) / L, half: r.w / 2 });
      }
    }
    samples.sort((a, b) => b.y - a.y);
    // The river beside each sample: the first stretch of water out either side, its middle.
    const carRoads = kept.filter((r) => r.k <= 2 && !r.u && nameOf(r.n) !== '平江路').flatMap((r) => { const o = []; for (let i = 0; i + 3 < r.p.length; i += 2) if (pingjiang.dist(r.p[i], r.p[i + 1]) < 30) o.push([...r.p.slice(i, i + 4), r.w / 2 + frontOf(r) + 1.0]); return o; });
    const river = [], banks = [];
    let lastMid = null, lastY = Infinity, trees = 0, k = 0, nextTree = Infinity;
    for (const s of samples) {
      // (After a stretch with no water found beside the street, its bridges over the side canals, take up again.)
      if (lastY - s.y > 12) lastMid = null;
      if (s.y < pingjiang.yMin + 6 || s.y > pingjiang.yMax - 4) continue;
      let best = null;
      for (const side of [1, -1]) {
        let a = null, b = null;
        for (let d = s.half; d <= 30; d += 0.5) {
          const x = s.x + s.nx * side * d, y = s.y + s.ny * side * d;
          if (wet(x, y)) { if (a === null) a = d; b = d; } else if (a !== null) break;
        }
        if (a === null || b - a < 3) continue;
        const m = (a + b) / 2, mx = s.x + s.nx * side * m, my = s.y + s.ny * side * m;
        if (lastMid && Math.hypot(mx - lastMid[0], my - lastMid[1]) > 9) continue;
        if (!best || a < best.a) best = { a, b, side, mx, my };
      }
      if (!best) continue;
      river.push([best.mx, best.my]);
      banks.push({ x: s.x + s.nx * best.side * best.a, y: s.y + s.ny * best.side * best.a, rx: s.nx * best.side, ry: s.ny * best.side, s, a: best.a, b: best.b });
      lastMid = [best.mx, best.my];
      lastY = s.y;
      // A tree every 5–7 m on that side (their crowns meet over the water's edge), in the river side's cobbles 0.8 m short of the water (the street is paved to
      // the water's edge; the slabs down its middle keep 1.6 m clear).
      if (s.y > nextTree) continue;
      const off = Math.min(best.a - 0.8, s.half + 0.6), tx = s.x + s.nx * best.side * off, ty = s.y + s.ny * best.side * off;
      if (off < 1.6 || wet(tx, ty)) continue;
      // (Not where the street it meets carries cars: 白塔东路 and 干将东路 at its two ends.)
      if (carRoads.some(([ax, ay, bx, by, reach]) => closestOnSegment(tx, ty, ax, ay, bx, by)[2] < reach)) continue;
      const h = hash01(++k * 13 + 7), kind = h < 0.45 ? TREE.CAMPHOR : h < 0.8 ? TREE.PLANE : TREE.WILLOW;
      // (Their own list: they stand within the street's paving, which the civic trees are kept off.)
      pingjiangTrees.push(r1(tx), r1(ty), r2(0.9 + hash01(k * 13 + 8) * 0.25), kind);
      trees++;
      nextTree = s.y - (4.5 + hash01(k * 13 + 9) * 2.5);
    }
    // Thinned and smoothed, from the landing down; turning back short of 干将路's bridge (苑桥).
    const route = [];
    const [, southEnd] = warp(955, -18);
    for (let i = 0; i < river.length; i += 2) {
      if (river[i][1] < southEnd) break;
      const a = river[Math.max(0, i - 2)], b = river[i], c = river[Math.min(river.length - 1, i + 2)];
      route.push([(a[0] + b[0] * 2 + c[0]) / 4, (a[1] + b[1] * 2 + c[1]) / 4]);
    }
    // From the landing: what the river samples found north of it (up to 白塔东路's bridge) is left out.
    const pier = warp(735, 1012);
    if (wet(...pier)) {
      let near = 0;
      route.forEach((p, i) => { if (Math.hypot(p[0] - pier[0], p[1] - pier[1]) < Math.hypot(route[near][0] - pier[0], route[near][1] - pier[1])) near = i; });
      route.splice(0, near, pier);
    }
    // Where they take their passengers on: river steps (河埠头) down from 平江路's own bank a little south of 白塔东路
    // (satellite: boats tied along that bank too), a ticket booth and the boats' board on the bank above
    // (scenicGates.ts tourPier, kind 13, no tour stop).
    const [lx, ly] = warp(756, 1028);
    let landing = null;
    for (const b of banks) if (!landing || Math.hypot(b.x - lx, b.y - ly) < Math.hypot(landing.x - lx, landing.y - ly)) landing = b;
    if (route.length >= 4) rowBoats.push({ p: route.flat().map(r1), pier: pier.map(r1), ...(landing ? { landing: [r1(landing.x), r1(landing.y)] } : {}) });
    if (landing) {
      // At its north end the street stands well back from the water (the mouth by 白塔东路's bridge): the ground
      // between is paved in the same cobbles (a stone-ball row on 白塔东路, 全景 2019-04 白塔东路 #7).
      const wide = banks.filter((b) => Math.abs(b.s.y - landing.s.y) < 14 && b.a - b.s.half > 1.5);
      if (wide.length >= 3) {
        const edge = wide.map((b) => [b.s.x + b.rx * (b.s.half + 0.6), b.s.y + b.ry * (b.s.half + 0.6)]);
        const water = wide.map((b) => [b.x - b.rx * 0.25, b.y - b.ry * 0.25]).reverse();
        const ring = [...edge, ...water].flat().map(r1);
        addPlaza({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat(), pv: 2 });
      }
      // The booth 2 m back from the water's edge, its back to the river, its front to the street; the steps beside it.
      const kx = landing.x - landing.rx * 2.0 - landing.ry * 3.2, ky = landing.y - landing.ry * 2.0 + landing.rx * 3.2;
      scenicGates.push(r1(kx), r1(ky), r3(Math.atan2(-landing.rx, landing.ry)), 13, nameIndex('平江路游船码头'), r1(kx - landing.rx * 3), r1(ky - landing.ry * 3));
    }
    // Across the water the houses stand on the bank, their white back walls and garden walls under grey tiles straight
    // up from the stone (全景 2015-07 新桥 looking 265°, 2017-05 干将路口 looking 270°; lattice windows here and there):
    // a white wall along the far bank, 0.35 m back from the water, but not at the bridges' ends or across a lane.
    let farWalls = 0;
    const bridgeEnds = kept.filter((r) => r.b && !r.u).flatMap((r) => unflat(r.p));
    for (let i = 0; i + 1 < banks.length; i++) {
      const A = banks[i], B = banks[i + 1];
      const ax = A.s.x + A.rx * (A.b + 0.85), ay = A.s.y + A.ry * (A.b + 0.85), bx = B.s.x + B.rx * (B.b + 0.85), by = B.s.y + B.ry * (B.b + 0.85);
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 0.5 || L > 6) continue;
      const ring = boxRing((ax + bx) / 2, (ay + by) / 2, Math.atan2(by - ay, bx - ax), L / 2, 0.3).map(r1);
      if (wet((ax + bx) / 2, (ay + by) / 2) || intrusion(ring).d > 0 || bridgeEnds.some(([x, y]) => Math.hypot(x - (ax + bx) / 2, y - (ay + by) / 2) < 7)) continue;
      frontage.walls.push(r1(ax), r1(ay), r1(bx), r1(by), WALL_COLOR.white);
      farWalls++;
    }
    // The houses along it are of one and two storeys (全景 2015-07, 2017-05; the satellite's small roofs), not three.
    let lowered = 0;
    for (const h of outHouses) if (!h.gone && h[5] > 7.6 && pingjiang.dist(h[0], h[1]) < 12) { h[5] = r1(2 * LEVEL_HEIGHT + 0.4); lowered++; }
    done.push(`平江路沿河树 ${trees}、游船航线 ${route.length} 点${wet(...pier) ? '' : '（码头不在水里）'}${landing ? '、码头' : ''}、矮房 ${lowered}、对岸白墙 ${farWalls} 段`);
  }
  // 前新街's east corner at 大营弄 (B3 fourth re-sweep, 2017-05 #1 looking east and north): the red-brick works stands
  // by the lane with the five-storey white block (大营弄 2022-09 #1, #2, the retouch below) behind it to the east; the
  // compact map had the block hard on the lane, where the works should be. Moved 13 m east and a little south, into
  // the empty middle of the block, before the quarters line the lane.
  {
    const [px, py] = warp(-1075, 1328);
    const old = outBuildings.find((b) => !b.gone && b.n == null && b.h >= 9 && Math.hypot(...ringCentre(b.p).map((v, i) => v - [px, py][i])) < 10);
    if (old) {
      const [ox, oy] = ringCentre(old.p);
      old.gone = true;
      const moved = placeBox(frame(ox + 13, oy - 6.5, 1, 0), [-7.5, 7.5, -6, 6], old.h, { s: STYLE.MODERN, wt: 1, od: 1, fl: 1 }, undefined, true, 3);
      done.push(`前新街大营弄口五层楼${moved ? '挪到东边' : '挪不动'}`);
    } else done.push('前新街大营弄口没有五层楼');
  }
  for (const [qname, realRing, lanes] of QUARTERS) {
    const names = new Set(Object.keys(lanes));
    // '*': the unnamed lanes with a point inside the quarter's ring (B120, 附一院's campus).
    const ringW = lanes['*'] && realRing ? unflat(warpFlat(realRing.flat(), true, 3)) : null;
    const roads = lanesOf(names).concat(ringW ? kept.filter((r) => !r.u && !r.b && r.k >= 1 && r.k <= 3 && !nameOf(r.n) && unflat(r.p).some((pt) => pointInRing(pt, ringW))) : []);
    const kindsOf = (r) => lanes[nameOf(r.n)] ?? lanes['*'];
    if (!roads.length) { done.push(`${qname} 没有路`); continue; }
    // Clear: the quarter's ring, or a strip either side of each lane as deep as its deepest kind of block and 3 m
    // more (at most 22 m). (B117: a flat 22 m left the old houses behind a row of 9 m 老房子 cleared to bare ground,
    // 新春巷 and the lanes off it a wide open yard.)
    let cleared = 0;
    const rings = [], hardRings = [];
    const kindsIn = (v) => (typeof v === 'string' ? (FRONTAGE[v] ? [v] : []) : Array.isArray(v) ? v.flatMap(kindsIn) : v && typeof v === 'object' ? Object.values(v).flatMap(kindsIn) : []);
    const stripOf = (lane) => Math.min(22, Math.max(8, ...kindsIn(lanes[lane]).map((k) => FRONTAGE[k].depth[1] + (FRONTAGE[k].back ?? 0))) + 3);
    if (realRing) rings.push(warpFlat(realRing.flat(), true, 3));
    else for (const r of roads) for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4); const L = Math.hypot(bx - ax, by - ay); if (L < 4) continue;
      const own = sidesOf(kindsOf(r)), D = stripOf(nameOf(r.n));
      if (!own && !zoned(kindsOf(r))) { rings.push(boxRing((ax + bx) / 2, (ay + by) / 2, Math.atan2(by - ay, bx - ax), L / 2 + 2, r.w / 2 + frontOf(r) + D).map(r1)); continue; }
      // One side only (B114, 北园路's north): a strip on that side, the other side's walls left standing. (By zone, B117:
      // only where the zone at the piece's middle is not null.)
      const nx = -(by - ay) / L, ny = (bx - ax) / L, reach = r.w / 2 + frontOf(r);
      for (const side of [1, -1]) {
        const key = own ? sideKey(own, nx * side, ny * side) : null;
        const theKinds = own ? own[key] : kindsOf(r);
        if (!theKinds) continue;
        // (A piece whose ends lie in different zones is cleared bit by bit, each by the zone at its middle: B3 re-sweep,
        // 桃花坞大街's 60 m piece across 单家桥's latitude was cleared to its far end by the zone at its middle, the part
        // the street profile lines left bare.)
        const k = Array.isArray(theKinds[0]) && zoneAt(theKinds, ax, ay) !== zoneAt(theKinds, bx, by) ? Math.ceil(L / 4) : 1;
        for (let q = 0; q < k; q++) {
          const f0 = q / k, f1 = (q + 1) / k, cx = ax + (bx - ax) * (f0 + f1) / 2, cy = ay + (by - ay) * (f0 + f1) / 2;
          const z = zoneAt(theKinds, cx, cy);
          if (!z) continue;
          // (A zone led by '!' clears the real blocks too, all but the named and the civic: B3 re-sweep, the compact map
          // drew 桃花坞大街's estates and a four-storey block hard on the street where the panorama has low walls, trees,
          // old houses and a garage.)
          if (z[0] === '!') hardRings.push(boxRing(cx + nx * side * (reach + D / 2), cy + ny * side * (reach + D / 2), Math.atan2(by - ay, bx - ax), (L * (f1 - f0)) / 2 + (k > 1 ? 0.2 : 2), D / 2 + 0.1).map(r1));
          rings.push(boxRing(cx + nx * side * (reach + D / 2), cy + ny * side * (reach + D / 2), Math.atan2(by - ay, bx - ax), (L * (f1 - f0)) / 2 + (k > 1 ? 0.2 : 2), D / 2 + 0.1).map(r1));
        }
      }
    }
    for (const ring of hardRings) cleared += clearSite(ring, (b) => !Array.isArray(b) && (b.n != null || b.civic));
    for (const ring of rings) cleared += clearSite(ring, keepReal);
    const inside = (x, y) => rings.some((ring) => pointInRing([x, y], unflat(ring)));
    let n = 0;
    for (const r of roads) {
      const kinds = kindsOf(r);
      const off = r.w / 2 + frontOf(r) + 0.2;
      // The lane as one line: cumulative distance along its polyline, a point and tangent at any distance.
      const pts = unflat(r.p), cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const total = cum[cum.length - 1];
      if (total < 8) continue;
      const at = (d) => { let i = 0; while (i < pts.length - 2 && cum[i + 1] < d) i++; const f = (d - cum[i]) / (cum[i + 1] - cum[i] || 1); const [ax, ay] = pts[i], [bx, by] = pts[i + 1]; const L = Math.hypot(bx - ax, by - ay) || 1; return [ax + (bx - ax) * f, ay + (by - ay) * f, (bx - ax) / L, (by - ay) / L]; };
      // Junctions kept clear as far as the other street's own ground and a metre (B119: a flat 6 m either side of every
      // shared vertex left 12 m gaps where a 3 m alley came in, and where the lane's own next piece of OSM way began).
      const clear = [];
      pts.forEach(([x, y], i) => {
        if ((vertexUse.get(vkey(x, y)) ?? 0) < 2) return;
        let c = 0;
        for (const q of kept) {
          if (q === r || q.u || nameOf(q.n) === nameOf(r.n)) continue;
          for (let j = 0; j < q.p.length; j += 2) if (Math.abs(q.p[j] - x) < 0.01 && Math.abs(q.p[j + 1] - y) < 0.01) { c = Math.max(c, q.w / 2 + (q.k === 4 ? 0.3 : frontOf(q)) + 1); break; }
        }
        if (c) clear.push([cum[i] - c, cum[i] + c]);
      });
      const blocked = (a, b) => clear.some(([c0, c1]) => b > c0 && a < c1);
      // (Not on the side where the street's other carriageway runs, across its yellow line or belt: B3 re-sweep, 桃花坞大街
      // west of 中街路 is two one-way ways drawn together, and the south one's north side put the north side's estates
      // and shops a few metres behind the north one's kerb.)
      const ownOthers = roads.filter((q) => q !== r && nameOf(q.n) === nameOf(r.n) && q.o && r.o);
      const across = (px, py, nx, ny) => ownOthers.some((q) => {
        for (let d = r.w / 2 + 1; d <= r.w / 2 + 9; d += 2) for (let j = 0; j + 3 < q.p.length; j += 2) if (closestOnSegment(px + nx * d, py + ny * d, q.p[j], q.p[j + 1], q.p[j + 2], q.p[j + 3])[2] < q.w / 2 + 0.5) return true;
        return false;
      });
      for (const side of [1, -1]) {
        let t = 0.5;
        while (t < total - 5) {
          const [px, py, dx, dy] = at(t);
          const nx = -dy * side, ny = dx * side, ang = Math.atan2(dy, dx);
          if (ownOthers.length && across(px, py, nx, ny)) { t += 2; continue; }
          const seed = (Math.imul(Math.round(px), 73856093) ^ Math.imul(Math.round(py), 19349663) ^ side) >>> 12;
          // Kinds for the whole lane, or by zone: [[real anchor, kinds], ...], the zone whose anchor is nearest; or by
          // side, { north: …, south: … } (east, west), either of those for the side this block faces from (B114).
          const sided = sidesOf(kinds);
          if (sided && !sided[sideKey(sided, nx, ny)]) { t += 2; continue; }
          const theKinds = sided ? sided[sideKey(sided, nx, ny)] : kinds;
          const pool = zoneAt(theKinds, px, py)?.filter((k) => k !== '!');
          if (!pool?.length) { t += 2; continue; }
          const kind = pool[Math.floor(hash01(seed * 7 + 1) * pool.length)], K = FRONTAGE[kind];
          let w = Math.min(K.width[0] + hash01(seed * 7 + 2) * (K.width[1] - K.width[0]), total - 0.5 - t);
          // Inside a junction's clearance: skip to its end; a block reaching into the next one is cut short at it.
          const inside0 = clear.find(([c0, c1]) => t >= c0 && t < c1);
          if (inside0) { t = inside0[1] + 0.3; continue; }
          for (const [c0] of clear) if (c0 > t) w = Math.min(w, c0 - t - 0.3);
          if (w < 4) { t += 1.5; continue; }
          void blocked;
          const storeys = Math.round(K.storeys[0] + hash01(seed * 7 + 3) * (K.storeys[1] - K.storeys[0]));
          const h = r1(storeys * K.level + (K.roof ? 0 : 0.6));
          let placed = null;
          // (Narrower if it doesn't fit, down to six tenths of the kind's narrowest and 6 m, before moving on: B119, a
          // block too wide for the room left the whole stretch to the next junction empty.)
          const minW = Math.max(6, K.width[0] * 0.6);
          for (const ww of [w, Math.max(minW, w * 0.6), minW].filter((v, i, a) => v <= w && a.indexOf(v) === i)) {
            // The block's centre line follows the lane: its middle at t + ww/2, turned to the tangent there.
            const [mx, my, mdx, mdy] = at(t + ww / 2);
            const mnx = -mdy * side, mny = mdx * side, mang = Math.atan2(mdy, mdx);
            for (const depth of [K.depth[0] + hash01(seed * 7 + 4) * (K.depth[1] - K.depth[0]), 9, 6.5, 5]) {
              const back = off + (K.back ?? 0);
              const cx = mx + mnx * (back + depth / 2), cy = my + mny * (back + depth / 2);
              if (!inside(cx, cy) || !inTownNew(cx, cy)) break;
              const hl = ww / 2 - 0.15, hw = depth / 2;
              const p = boxRing(cx, cy, mang, hl, hw).map(r1);
              // (Not even the tolerance onto a street: at a bend a corner within it stood in a car's way, 范庄前 B109.)
              if (intrusion(p).d > 0 || overlaps(p)) continue;
              placed = { p, h, s: STYLE_OF[K.style], civic: true };
              if (K.white) placed.wt = 1;
              if (K.old) placed.od = 1;
              if (K.noShops) placed.ns = 1;
              if (K.shutters) placed.sh = 1;
              if (K.brick) placed.bk = K.brick === 'red' ? 2 : 1;
              if (K.tar) placed.dk = 1;
              if (K.fresh) placed.nw = 1;
              if (K.flat) placed.fl = 1;
              if (K.timber) placed.tm = 1;
              // (B3 fifth re-sweep) Shops shut behind their roller shutters, none let; a railing round a flat roof.
              if (K.closed) placed.cl = 1;
              if (K.roofRail) placed.rr = 1;
              if (K.roof) placed.g = hl >= hw ? [r1(cx), r1(cy), r3(mang), r2(hl), r2(hw), K.hip ? ROOF.HIP : ROOF.GABLE] : [r1(cx), r1(cy), r3(mang + Math.PI / 2), r2(hw), r2(hl), K.hip ? ROOF.HIP : ROOF.GABLE];
              addBuilding(placed);
              n++;
              // An estate's block stands back behind a whitewashed wall under grey tiles along the lane, a clipped
              // hedge between (B109).
              if (K.yardWall) {
                // (A gate's gap of 3 m at its far end, into the estate.)
                for (let u = t; u < t + ww - 3; u += 2) {
                  const [ax, ay, adx, ady] = at(u), [bx, by] = at(Math.min(t + ww - 3, u + 2));
                  const anx = -ady * side, any = adx * side;
                  const mx0 = (ax + bx) / 2 + anx * (off + 0.3), my0 = (ay + by) / 2 + any * (off + 0.3);
                  if (estateGateGround.some((g) => pointInRing([mx0, my0], unflat(g)))) continue;
                  const [wx0, wy0, wx1, wy1] = [ax + anx * (off + 0.3), ay + any * (off + 0.3), bx + anx * (off + 0.3), by + any * (off + 0.3)];
                  // (Not where a sharp bend swings the piece onto the lane's own next stretch: 附一院, B120.)
                  if (intrusion(boxRing((wx0 + wx1) / 2, (wy0 + wy1) / 2, Math.atan2(wy1 - wy0, wx1 - wx0), Math.hypot(wx1 - wx0, wy1 - wy0) / 2, 0.1)).d > 0) continue;
                  estateWalls.push(r1(wx0), r1(wy0), r1(wx1), r1(wy1));
                }
                for (let u = t + 1.5; u < t + ww - 1; u += 2.5) {
                  const [ax, ay, adx, ady] = at(u), sx = ax - ady * side * (off + 1.6), sy = ay + adx * side * (off + 1.6);
                  // (Not on an estate gate's drive.)
                  if (estateGateGround.some((g) => pointInRing([sx, sy], unflat(g)))) continue;
                  civicTrees.push(r1(sx), r1(sy), 0.7, TREE.SHRUB);
                }
              }
              break;
            }
            if (placed) { w = ww; break; }
          }
          void nx; void ny; void ang;
          t += placed ? w + 0.3 : 2;
        }
      }
    }
    done.push(`${qname} 清 ${cleared}、盖 ${n}`);
  }
  // 前新街's little garden in the bend (B3 fourth re-sweep, 2017-05 #2 looking 312° and 42°): a lawn, a 苏式 pavilion
  // under swept eaves, a lake rock before it and a big tree over it, the one-storey white house beside it the quarter's.
  {
    // (Set off from where the compact map has #2, north-west of it as the panorama's garden is: the warp squeezes the
    // real ten metres to the lane's edge.)
    const [qx, qy] = warp(-1093, 1263), [px, py] = [qx - 7, qy + 6.5], [tx, ty] = [qx - 3.5, qy + 10], [rx, ry] = [qx - 4.5, qy + 4];
    const lawn = boxRing(qx - 6, qy + 6, 0, 4.5, 4).map(r1);
    addGreen({ p: signedArea(unflat(lawn)) > 0 ? lawn : unflat(lawn).reverse().flat(), k: 0 });
    const pav = placeBox(frame(px, py, 1, 0), [-1.6, 1.6, -1.6, 1.6], 3.6, { s: STYLE.PAVILION }, undefined, true, 3);
    rockeries.push(r1(rx), r1(ry), 1.2, 1.8, 517);
    civicTrees.push(r1(tx), r1(ty), 1.25, TREE.CAMPHOR);
    done.push(`前新街小园：草地${pav ? '、亭' : '（亭放不下）'}、湖石、大树`);
  }
  // Blocks standing back from a lane made over to the panorama where the map's height and roof were wrong: every block
  // of 9 m or more whose middle is inside the real ring, [real ring, storeys of 3 m, flat roof]. (B3 third re-sweep:
  // behind 大营弄's fan-painted wall a five-storey white block, flat-roofed with a steel stair up its outside, 2022-09
  // #1, #2; the map had a four-storey estate block under a hip roof and a seven-storey tower there.)
  // (And south of the wall by 前新街 a seven-storey tower the map has where the panoramas show old two- and three-storey
  // houses, 前新街 2017-05 #1, #2, seen over the wall from 大营弄 #3: three storeys. [.., the least height it takes].)
  for (const [ring, storeys, flat, minH = 9] of [[[[-985, 1352], [-1078, 1338], [-1078, 1300], [-985, 1300]], 5, true], [[[-1060, 1290], [-1125, 1290], [-1125, 1200], [-1060, 1200]], 3, true, 18]]) {
    const R = ring.map((pt) => warp(...pt));
    let k = 0;
    for (const b of outBuildings) {
      if (b.gone || b.n != null || b.h < minH || !pointInRing(ringCentre(b.p), R)) continue;
      b.h = storeys * 3 + (flat ? 0.6 : 0);
      if (flat) { delete b.g; b.fl = 1; }
      b.wt = 1;
      b.od = 1;
      b.ns = 1;
      k++;
    }
    done.push(`改样子：(${ring[0]}) ${k} 栋 ${storeys} 层`);
  }
  // (B3 fifth re-sweep, 大营弄 #1 全景 2022-09 looking 166° and 76°) The five-storey block behind the fan wall has a steel
  // stair zigzagging up the outside of its north face by its west end: an outer stair find on that face.
  {
    const R = [[-985, 1352], [-1078, 1338], [-1078, 1300], [-985, 1300]].map((pt) => warp(...pt)), [wx, wy] = warp(-1078, 1330);
    const b = outBuildings.find((q) => !q.gone && q.h >= 14 && pointInRing(ringCentre(q.p), R));
    if (b) {
      const P = signedArea(unflat(b.p)) > 0 ? unflat(b.p) : unflat(b.p).reverse();
      // The face looking most nearly north (a CCW ring's outside is to the right of each edge).
      let face = null;
      for (let k = 0; k < P.length; k++) {
        const [ax, ay] = P[k], [bx, by] = P[(k + 1) % P.length], L = Math.hypot(bx - ax, by - ay), out = -(bx - ax) / L;
        if (L > 6 && (!face || out > face.out)) face = { ax, ay, bx, by, L, out };
      }
      // Along it from its west end, 4.2 m.
      const { ax, ay, bx, by, L } = face, ux = (bx - ax) / L, uy = (by - ay) / L;
      const fromA = Math.hypot(ax - wx, ay - wy) < Math.hypot(bx - wx, by - wy);
      const s0 = fromA ? 0.6 : L - 4.8;
      earlyFinds.push(...[ax + ux * s0, ay + uy * s0, ax + ux * (s0 + 4.2), ay + uy * (s0 + 4.2)].map(r1), 26, 0, r1(b.h - 3.6));
      done.push('大营弄五层楼外挂铁楼梯');
    } else done.push('大营弄五层楼外挂铁楼梯：没有楼');
  }
  // Blocks laid out one by one where a quarter's rows can't give the panorama's (B3 fifth re-sweep): [what, street, real
  // point on the frontage (the frame's middle), the block's u extent along the street (compact-map metres from that
  // point's foot, or { from: [mini x, y], len } from a lane's mouth), w from the pavement's back [w0, w1], height, extra
  // fields, roof]. Each clears its ground first.
  // 桃花坞大街 house by house (B3 road re-sweep 11-07, 全景 2020-03 #1–4, #9, #12, 2022-09 #5–18): [what, side (1 north,
  // -1 south), real x from, to, w from the pavement's back [w0, w1], height (0: only cleared), extra fields, roof]. The
  // street's real middle line, for points beside it (the frame takes the carriageway on that side).
  const twY = (x) => {
    const T = [[-940, 1163], [-999, 1151.5], [-1040, 1142], [-1082, 1136], [-1122, 1132], [-1140, 1129], [-1156, 1126], [-1194, 1117], [-1205, 1114], [-1231, 1106], [-1241, 1103], [-1271, 1094.5], [-1309, 1084.5], [-1321, 1081], [-1346, 1076], [-1357, 1074], [-1387, 1069], [-1415, 1066]];
    for (let i = 0; i + 1 < T.length; i++) if (x <= T[i][0] && x >= T[i + 1][0]) return T[i][1] + ((T[i + 1][1] - T[i][1]) * (x - T[i][0])) / (T[i + 1][0] - T[i][0]);
    return x > -940 ? 1163 : 1066;
  };
  const TW = (what, side, x0, x1, w, h, extra, roof) => [what, '桃花坞大街', [(x0 + x1) / 2, twY((x0 + x1) / 2) + side * 14], { real: [[x0, twY(x0) + side * 14], [x1, twY(x1) + side * 14]], trim: 0.2 }, w, h, extra, roof];
  // (ww: whitewashed all round; nw: freshly whitewashed, 桃花坞大街's houses were done up, 2022-09; cl: shopfronts shut
  // with no shop let, their boards SWEEP_FINDS' own. Houses one by one, heights and roofs as the panorama has them:
  // a block deeper than it is long turns its gable to the street, one shallower its eaves.)
  const WHITE = { s: STYLE.TRADITIONAL, wt: 1, ww: 1, nw: 1 }, G = ROOF.GABLE;
  const MOD = { s: STYLE.MODERN, wt: 1, nw: 1 };
  // (B3 现实表 11-07: the first row both sides is built from docs/sweep/B3-桃花坞大街.tsv below, house by house, after
  // these. What stays here: the corners and the ground behind the first row cleared, the blocks standing behind it, and
  // the police station's block (the table's 政府 row, left as it is).)
  const TAOHUAWU = [
    TW('桃花坞大街北中街路口让开', 1, -1100, -1134, [0.2, 26], 0),
    // (The one-storey house behind the car park and the white one behind the forecourt went 11-08: they stood on
    // 廖家巷's first row, its table's now, sweep-plan 第 5 步.)
    TW('桃花坞大街北四层楼', 1, -1104, -1118, [6.6, 15], 12.2, { ...MOD, od: 1 }, G),
    TW('桃花坞大街北公房东', 1, -1312, -1330, [18, 28], 12, { ...MOD, od: 1 }, ROOF.HIP),
    TW('桃花坞大街西北角让开', 1, -1380, -1408, [0.2, 12], 0),
    TW('桃花坞大街北侧巷口让开', 1, -1300, -1331, [0.2, 22], 0),
    TW('桃花坞大街北树后让开', 1, -1353, -1380, [0.2, 40], 0),
    TW('桃花坞大街东南角让开', -1, -1107, -1132, [0.2, 16], 0),
  ];
  const SWEEP_BLOCKS = [
    // (B3 现实表 11-08, sweep-plan 第 5 步: 桃花桥路, 前新街 and the other streets of B3 have their tables now; the
    // houses laid out here by hand before (桃花桥路's long new block, the white house and the flat-roofed block
    // opposite 韩衙庄, 前新街's hall, B132) went, the tables build the first row.)
    ...TAOHUAWU,
    // D5 spot-check 11-10: the unnamed lanes the sweep's points stand in, the frontage the panoramas have where the
    // squeeze had left one-storey infill houses ('' the nearest lane without a name to the point).
    // 宜多宾巷 (全景 2019-04 #1): north, the grey stone wall of the four- to five-storey mall (looking 347°); south, the
    // 苏州装饰 block, five storeys and more of stone over shops, 电信 and steps (looking 167°, 77°).
    ['宜多宾巷北商场', '', [-317, -38], { real: [[-347, -52.5], [-298, -44.8]], trim: 0.2 }, [0.2, 10], 17, { s: STYLE.COMMERCIAL, ns: 1 }],
    ['宜多宾巷南苏州装饰', '', [-317, -58], { real: [[-338, -51], [-298, -44.8]], trim: 0.2 }, [0.2, 10], 20, { s: STYLE.COMMERCIAL, ns: 0, so: 1 }],
    // 泗通桥弄 (全景 2019-04 #1): west, a paved yard with young trees before four- and five-storey shops in red brick and
    // white (looking 263°); east, a six-storey white block of homes over shops by a red-brick one (looking 83°).
    ['泗通桥弄西前场', '', [-118, 412], { real: [[-108.5, 424], [-107.5, 402]], trim: 0.2 }, [0.2, 7], 0],
    ['泗通桥弄西店楼', '', [-118, 412], { real: [[-108.5, 424], [-107.5, 402]], trim: 0.2 }, [7, 16], 15, { s: STYLE.COMMERCIAL, ns: 0, so: 1 }],
    ['泗通桥弄东住宅', '', [-98, 412], { real: [[-108.5, 428], [-107.5, 405]], trim: 0.2 }, [0.2, 10], 18, { s: STYLE.MODERN, wt: 1, fl: 1, od: 1 }],
    // 庆元坊's arm north to 马医科 (全景 2014-05 庆元坊 #1): east, a high white wall under grey tile coping the length of the
    // lane (looking 79°; the wall itself SWEEP_FINDS'), a two-storey white house behind it.
    ['庆元坊东墙前让开', '', [-445, -45], { real: [[-452.5, -61], [-457, -30]], trim: 0.2 }, [0.2, 3], 0],
    ['庆元坊东墙后白屋', '', [-445, -45], { real: [[-452.5, -61], [-457, -30]], trim: 0.2 }, [3, 10], 6.6, { s: STYLE.TRADITIONAL, wt: 1, ww: 1, ns: 1 }, ROOF.GABLE],
    // B3 spot-check 11-10 evening (韩衙庄 #6 looking 250° and 340°, 全景 2014-05; the table's 北16–21 说明 「后面露两层房」
    // 「后面两层白房（红窗框）」): close behind the north side's yard walls, small tiled house and one-storey house, the
    // second row of old two-storey white houses. The squeeze had left open ground there out to the infill 10–15 m back,
    // seen over the walls and down the lane's mouth (北20, kept open between the two). At 6.3 m, past the 6 m the
    // walls' rows keep clear (frontage-check FIRST_ROW). Real points 14 m north of the middle line, as the table's rows have them.
    ['韩衙庄北院墙后两层屋', '韩衙庄', [-1291.5, 1305], { real: [[-1305, 1299.8], [-1278, 1310.1]], trim: 0.2 }, [6.3, 11.5], 6.6, { s: STYLE.TRADITIONAL, wt: 1, ww: 1, od: 1, ns: 1 }, ROOF.GABLE],
    ['韩衙庄北21后两层屋', '韩衙庄', [-1265.5, 1314.8], { real: [[-1273, 1312], [-1258, 1317.7]], trim: 0.2 }, [7, 12], 6.6, { s: STYLE.TRADITIONAL, wt: 1, ww: 1, od: 1, ns: 1 }, ROOF.GABLE],
  ];
  const ours = new Set();
  /** Named hand-placed blocks a 现实表 row built over: their names, for the row's house (below). */
  const yieldedNames = [];
  /** How much of ring Q lies inside ring S (by a 1 m grid over Q's box). */
  const shareIn = (Q, S) => {
    const xs = Q.map((p) => p[0]), ys = Q.map((p) => p[1]);
    let n = 0, k = 0;
    for (let x = Math.min(...xs) + 0.5; x < Math.max(...xs); x += 1) for (let y = Math.min(...ys) + 0.5; y < Math.max(...ys); y += 1) {
      if (!pointInRing([x, y], Q)) continue;
      n++;
      if (pointInRing([x, y], S)) k++;
    }
    return n ? k / n : 0;
  };
  for (const [what, street, real, span, [w0r, w1r], h, extra, roof] of SWEEP_BLOCKS) {
    const F = streetFrameAt(street, ...real);
    if (!F) { done.push(`${what}：没有${street}`); continue; }
    // Which way along u is north (for the lane's mouth).
    const north = F.at(1, 0)[1] > F.oy ? 1 : -1;
    let u0, u1;
    if (span.lane) {
      const ul = F.uw(...span.lane)[0], dir = -north;
      [u0, u1] = [ul + dir * span.gap, ul + dir * (span.gap + span.len)].sort((p, q) => p - q);
    } else if (span.real) {
      [u0, u1] = span.real.map((pt) => F.uw(...warp(...pt))[0]).sort((p, q) => p - q);
      if (span.trim) { u0 += span.trim; u1 -= span.trim; }
    } else {
      const uc = F.uw(...warp(...real))[0] + north * span.at;
      [u0, u1] = [uc - span.half, uc + span.half];
    }
    const w0 = F.w0 + w0r, w1 = F.w0 + w1r;
    const site = rectRing(F, u0 - 0.5, u1 + 0.5, w0 - 0.3, w1 + 0.5), S = unflat(site);
    let cleared = clearSite(site);
    // (And the lane-lining quarters' own houses reaching onto it: they are civic, which clearSite keeps.)
    for (const q of outBuildings) {
      if (q.gone || !q.civic || q.lm || q.n != null || q.s === STYLE.PAVILION || ours.has(q)) continue;
      const Q = unflat(q.p);
      if (Q.some((pt) => pointInRing(pt, S)) || S.some((pt) => pointInRing(pt, Q))) { q.gone = true; cleared++; }
    }
    // (Height 0: only cleared, B3 桃花坞大街's open corners.)
    if (!h) { done.push(`${what}（清 ${cleared}）`); continue; }
    const o = placeBox(F, [u0, u1, w0, w1], h, extra, roof, true, 0);
    if (o && extra.ns === 0) delete o.ns;
    if (o) ours.add(o);
    const B = unflat(rectRing(F, u0, u1, w0, w1)), by = outBuildings.filter((q) => !q.gone && q.civic && q !== o && (unflat(q.p).some((pt) => pointInRing(pt, B)) || B.some((pt) => pointInRing(pt, unflat(q.p)))));
    done.push(`${what}${o ? '' : `放不下（压路 ${intrusion(rectRing(F, u0, u1, w0, w1)).d.toFixed(1)} m，碰 ${by.map((q) => `${ringCentre(q.p).map((v) => v.toFixed(0))}/${q.s}/${q.h}`).join(' ')}）`}（清 ${cleared}）`);
  }
  return { ours, yieldedNames, shareIn };
}
