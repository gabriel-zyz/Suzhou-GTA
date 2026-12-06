// 苏州站南广场 and the ferry, the 路面表 stretches, the map object (world).
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, names, cityGates, waterPolys, buildingsOut, infill, kept, street, estateFix, poles, sites, frontage,
//   busStops, green, plazas, pois, yardWalls, log, roadTableStretches, paintMarks, yellowBoxes, ROAD_TABLE_LIST,
//   Raster, gridBounds, outBuildings, outHouses, boxRing, keyOf, tableLampAt, R9, nameOf, infillLate, bounds,
//   waterLines, core, SCALE, warpKey, coreHash, BUILD_CODE, spawn, boundaryOut, cornerTaken, squeezedOut, tableDepth,
//   gardenWalls, gardenGates, yardCement, kitTexts, finds, estateGates, bridgeWalks, rowBoats, rockeries, mounds,
//   plantedBeds, cityWalls, cityWallStairs, civic, duty, dutyCars, scenicGates, sudaGate, SUDA, nameIndex,
//   moatBridges, archways, templeHalls, soFar.lanterns, soFar.onFillAt
// Changes (what it changes itself; not what it hands to a function, nor a list's members): infill, street, estateFix,
//   poles, paintMarks, yellowBoxes, tableLampAt, R9, names (by nameIndex)
// Gives: world
import { cleanRoutes } from '../lib/routeClean.mjs';
import { TREE, TREE_STRIDE } from '../lib/streetscape.mjs';
import { frontOf } from '../lib/roadStandard.mjs';
import { BoxGrid, closestOnSegment, pointInRing, r1, unflat } from '../lib/geometry.mjs';
import { buildStationSquare } from '../lib/stationSquare.mjs';
import { arcAt as roadArcAt, checkRoadTable as checkRoadTableNow, roadAt as roadTableAt, roadTableParts, rowRoadAt as rowRoadAtNow, TREE_SLACK } from '../lib/roadCheck.mjs';
import { core as PANO_CORE } from '../lib/baiduPano.mjs';
import { tableHashes } from '../lib/buildStamp.mjs';

export async function stationSquareAndRoadTables(soFar) {
  const { lap, names, cityGates, waterPolys, buildingsOut, infill, kept, street, estateFix, poles, sites, frontage,
    busStops, green, plazas, pois, yardWalls, log, roadTableStretches, paintMarks, yellowBoxes, ROAD_TABLE_LIST,
    Raster, gridBounds, outBuildings, outHouses, boxRing, keyOf, tableLampAt, R9, nameOf, infillLate, bounds,
    waterLines, core, SCALE, warpKey, coreHash, BUILD_CODE, spawn, boundaryOut, cornerTaken, squeezedOut, tableDepth,
    gardenWalls, gardenGates, yardCement, kitTexts, finds, estateGates, bridgeWalks, rowBoats, rockeries, mounds,
    plantedBeds, cityWalls, cityWallStairs, civic, duty, dutyCars, scenicGates, sudaGate, SUDA, nameIndex,
    moatBridges, archways, templeHalls } = soFar;
  lap('苏州站南广场 and the ferry to 平门');
  // ---------- 苏州站南广场 and the ferry to 平门 (ISSUES B74) ----------
  // Last of all, so the town's houses, shops, trees and cars stay as they were: the square's ground is cleared, the
  // moat's bank along it made a straight quay, the landings and the ferry's round laid out (scripts/lib/stationSquare.mjs).
  const stationSquare = buildStationSquare({
    names, cityGates, waterPolys, buildings: buildingsOut, infill, roads: kept, trees: street.trees, lamps: street.lamps, lanterns: soFar.lanterns,
    vehicles: street.vehicles, signs: street.signs, amenities: estateFix, poles, sites, streetWalls: frontage.walls, busStops, green, plazas, pois, yardWalls,
  }, log);
  for (const r of kept) { delete r.mp; delete r.lu; delete r.vb; }
  // 路面表 能盖 (sweep-plan 第 9 步第三项, ISSUES R64): each table's 段 rows on its street's ways as stretches, RoadData.sg
  // [from, to, 中线, 边线, 路缘] (lib/roadTable.mjs), which markings.ts paints in place of the way's own rule; then its point
  // rows the check finds nothing for (公交港湾线, 黄网格, 斑马线, 导向箭头, 减速带) put in the paint the check looks for, as
  // the 现实表's fixture rows go into SWEEP_FINDS. (Rows something hand-placed already answers stay as they are.)
  {
    const tabled = roadTableStretches(kept);
    let n = 0;
    for (const r of kept) delete r.sg;
    for (const [way, list] of tabled) { way.sg = list.flatMap((q) => [r1(q.from), r1(q.to), ...q.codes]); n += list.length; }
    const R3 = (v) => Math.round(v * 1000) / 1000;
    const m = { roads: kept, names, paintMarks, yellowBoxes, poles, trees: street.trees, lamps: street.lamps, lanterns: soFar.lanterns, amenities: estateFix };
    const made = [];
    for (const [cell, road] of ROAD_TABLE_LIST) {
      const rep = checkRoadTableNow(m, PANO_CORE, cell, road);
      if (rep.error) continue;
      const T = roadTableParts(PANO_CORE, road, `docs/sweep/${cell}-${road}-路面.tsv`);
      if (T.error) continue;
      // (Each axis's rows along their own leg: an L-shaped lane's, T46.)
      for (const { axis, rows, points, mixed } of T.parts) {
      const G = roadTableAt(m, PANO_CORE, road, axis, { along: mixed, cell });
      if (G.error) continue;
      const ends = rows.flatMap((r) => [+r.x从, +r.x到]), lo = Math.min(...ends), hi = Math.max(...ends);
      const [plusSide] = axis === 'x' ? ['北'] : ['东'];
      for (const x of rep.results) {
        if (!points.some((p) => p.line === x.line)) continue;
        if (x.ok || x.类 === '段' || x.类 === '电线杆' || x.problems.some((p) => p.项 !== '有无')) continue;
        const pr = points.find((p) => p.line === x.line), t = (x.x从 + x.x到) / 2, L = G.look(t);
        if (!pr || !L) continue;
        // The side the row is on: N's way (+1) for 北/东; s 1 for the left of the way's a→b. (On a dual carriageway, the
        // half on that side.)
        const sideN = pr.侧 ? (pr.侧 === plusSide ? 1 : -1) : 0;
        const w0 = (sideN && L.W.find((w) => Math.sign(w.off) === sideN)) || L.W[0], way = w0.r, at = roadArcAt(way.p, w0.px, w0.py), ang = Math.atan2(at.dy, at.dx);
        const left = Math.sign(-at.dy * L.N[0] + at.dx * L.N[1]) || 1;
        const kerbOff = (wid) => sideN * left * (way.w / 2 - 0.3 - wid / 2);
        const at2 = (o) => [w0.px - at.dy * o, w0.py + at.dx * o];
        if (x.类 === '黄网格') {
          const wid = sideN ? 2.2 : way.w - 0.6, [bx, by] = at2(sideN ? kerbOff(wid) : 0);
          yellowBoxes.push(r1(bx), r1(by), R3(ang), 6, r1(wid));
        } else if (x.类 === '公交港湾线') {
          const s = sideN * left || 1, [bx, by] = at2(s * (way.w / 2 - 0.3 - 1.1));
          // (Turned so the kerb is on its left, +w in markings.ts.)
          paintMarks.push(2, r1(bx), r1(by), R3(s > 0 ? ang : ang + Math.PI), 18, 2.2);
        } else if (x.类 === '斑马线') {
          // (Never in a cross street's carriageway: the nearest point of the street's own ways, within 12 m, where the
          // stripes lie clear of every other street's carriageway. 平江路's mouth at 干将东路, 「干将东路北侧人行道上横过平江路口」,
          // had come out inside 干将东路's north carriageway, running along its lane: 盲看 b236 B4, B237.)
          const segDist = (p, px, py) => {
            let d = Infinity;
            for (let i = 0; i + 3 < p.length; i += 2) {
              const ax = p[i], ay = p[i + 1], dx = p[i + 2] - ax, dy = p[i + 3] - ay, l2 = dx * dx + dy * dy;
              const u = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
              d = Math.min(d, Math.hypot(px - ax - u * dx, py - ay - u * dy));
            }
            return d;
          };
          // (Only one standing inside another street's carriageway moves, and only 平江路's (一级地标): the same test moves 42
          // other tables' zebras by 1–6 m round the town, unlooked-at, B237 待办 ⑤.)
          const inOther = (px, py, m) => kept.some((o) => o.n !== way.n && o.k <= 2 && segDist(o.p, px, py) < o.w / 2 + m);
          let zx = w0.px, zy = w0.py, za = ang, zw = way.w;
          if (names[way.n] === '平江路' && inOther(zx, zy, 0)) {
            let best = null;
            for (const o of kept) {
              if (o.n !== way.n || o.b) continue;
              for (let i = 0; i + 3 < o.p.length; i += 2) {
                const ax = o.p[i], ay = o.p[i + 1], dx = o.p[i + 2] - ax, dy = o.p[i + 3] - ay, l = Math.hypot(dx, dy);
                for (let u = 0; u <= l; u += 0.5) {
                  const px = ax + (dx * u) / (l || 1), py = ay + (dy * u) / (l || 1), d = Math.hypot(px - w0.px, py - w0.py);
                  if (d > 12 || (best && d >= best.d) || inOther(px, py, 2.2)) continue;
                  best = { d, px, py, a: Math.atan2(dy, dx), w: o.w };
                }
              }
            }
            if (best) ({ px: zx, py: zy, a: za, w: zw } = best);
          }
          paintMarks.push(0, r1(zx), r1(zy), R3(za), 4, r1(zw - 0.6));
        } else if (x.类 === '减速带') {
          paintMarks.push(8, r1(w0.px), r1(w0.py), R3(ang), 0.4, r1(way.w - 0.6));
        } else if (x.类 === '导向箭头') {
          // In the lane toward the nearer end of the table (where the street meets the junction it is painted for).
          const toward = t - lo < hi - t ? lo : hi, Q = G.look(toward + (toward === lo ? 3 : -3));
          if (!Q) continue;
          let tx = at.dx, ty = at.dy;
          if (tx * (Q.P[0] - L.P[0]) + ty * (Q.P[1] - L.P[1]) < 0) { tx = -tx; ty = -ty; }
          const strip = way.sg || way.pk ? 2.2 : 0, lane = (way.w / 2 - strip) / 2;
          paintMarks.push(7, r1(w0.px + ty * lane), r1(w0.py - tx * lane), R3(Math.atan2(ty, tx)), 4.5, 2);
        } else continue;
        made.push(`${road}${x.类}${pr.侧 ?? ''}@${t}`);
      }
      }
    }
    log(`[mini] 路面表照表盖：${tabled.size} 条路 ${n} 段按段画${made.length ? `；点状补 ${made.join('、')}` : ''}`);

    // 行道树 by row (R65): a side the table has 无 loses the street trees standing along it (out to the back of its
    // pavement, as the check looks); a side with a kind, where none of that kind stands near, has its trees made that kind,
    // or, with none at all, a row of it planted every 8 m at the back of its kerb, clear of buildings and carriageways.
    {
      const { parseTrees, AXIS_SIDES: SIDES2 } = await import('../lib/roadTable.mjs');
      const KIND = { 法桐: TREE.PLANE_STREET, 香樟: TREE.CAMPHOR_STREET, 银杏: TREE.GINKGO_GOLD_STREET, 杂树: TREE.MAPLE };
      const NAME = { [TREE.PLANE]: '法桐', [TREE.PLANE_STREET]: '法桐', [TREE.CAMPHOR]: '香樟', [TREE.CAMPHOR_STREET]: '香樟', [TREE.GINKGO]: '银杏', [TREE.GINKGO_GOLD]: '银杏', [TREE.GINKGO_GOLD_STREET]: '银杏' };
      const nameOfTree = (k) => NAME[k] ?? '杂树';
      const solidT = new Raster(gridBounds, 0.5);
      const wetT = new Raster(gridBounds, 0.5);
      for (const w of waterPolys) wetT.fill([w.p, ...(w.hl ?? [])]);
      for (const b of outBuildings) solidT.fill([b.p], 1, 0.6);
      for (const [cx, cy, ang, hl, hw] of outHouses) solidT.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.6);
      const solidP = new Raster(gridBounds, 0.5);
      for (const b of outBuildings) solidP.fill([b.p], 1, 0.05);
      for (const [cx, cy, ang, hl, hw] of outHouses) solidP.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.05);
      const carriageT = new Raster(gridBounds, 0.5);
      for (const r of kept) if (r.k <= 3 && !r.u) carriageT.strokeLine(r.p, r.w / 2 + 0.4);
      const carriageTight = new Raster(gridBounds, 0.25);
      for (const r of kept) if (r.k <= 3 && !r.u) carriageTight.strokeLine(r.p, r.w / 2 + 0.15);
      const drop = new Set(), rekind = new Map(), planted = [], held = new Set();
      // (Clear of the benches, boards and lamps put so far, 0.9 m round each, R77.)
      const AMEN_T = new Raster(gridBounds, 0.25);
      for (let i = 0; i + 4 < estateFix.length; i += 5) AMEN_T.strokeLine([estateFix[i], estateFix[i + 1], estateFix[i], estateFix[i + 1]], 0.9);
      let poleRun = 0, polesPut = 0;
      const lampsFixed = [];
      for (let i = 3; i < poles.length; i += 4) poleRun = Math.max(poleRun, poles[i]);
      const key = (q) => `${q[0]},${q[1]}`;
      // (Two passes: the first plants trees, takes the lamps out of every table's 无 rows and puts poles; the second, with
      // every table's lamps taken out, lights the rows wanting one. One table at a time, 人民路's row 12 found 无名20's lamp
      // standing and wanted none; 无名20's 无 row, after it, took that lamp out: D3-人民路-路面 12 went dark, r10 diag C 1a.)
      for (const lampPass of [0, 1]) for (const [cell, road] of ROAD_TABLE_LIST) {
        const T = roadTableParts(PANO_CORE, road, `docs/sweep/${cell}-${road}-路面.tsv`);
        if (T.error) continue;
        // (Each axis's rows along their own leg: an L-shaped lane's, T46.)
        for (const { axis, rows, points, mixed } of T.parts) {
        const Gof = rowRoadAtNow(m, PANO_CORE, road, { axis, mixed }, cell);
        if (Gof({}).error) continue;
        const [plus, minus] = SIDES2[axis];
        // 电线杆 rows the map doesn't answer: poles put along the row (one per 50 m, as the check counts), on its side,
        // just off the kerb, clear of buildings and carriageways; a run of them strung together (a run number of their own).
        for (const r of lampPass ? [] : rows) {
          const G = Gof(r);
          if (G.error) continue;
          const tv = parseTrees(r.行道树);
          if (!tv) continue;
          const a = Math.min(+r.x从, +r.x到), b = Math.max(+r.x从, +r.x到);
          const inside = G.sideThings(G.trees, a, b, TREE_SLACK), near = G.sideThings(G.trees, a - 6, b + 6, TREE_SLACK);
          for (const side of [plus, minus]) {
            const want = tv.both ?? tv[side];
            if (want == null) continue;
            if (want === '无') continue;
            // (A tree a row's kind rests on is held to it: the next row along, wanting another kind, rekinds the rest of its
            // own and leaves that one — 干将东路 -46～-30 杂树 next to -30～0 香樟, r3.)
            const holds = near[side].filter((q) => (rekind.has(key(q)) ? rekind.get(key(q)) === KIND[want] : nameOfTree(q[3]) === want));
            if (holds.length) { for (const q of holds) held.add(key(q)); continue; }
            // (Only trees the check counts, near as well as inside: where the warp shears the frame, a tree inside by one look
            // is past the row's end by another — 干将东路 -46～-30's maple at (-22,-205), r3 — and rekinding it did nothing.)
            const free = inside[side].filter((q) => !held.has(key(q)) && near[side].includes(q));
            if (free.length) { for (const q of free) rekind.set(key(q), KIND[want]); continue; }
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
        // 路灯 by row, as the check reads it (after the lamps by stretch above, which go by distances on the compact map:
        // a short row squeezed by the warp could be lit from 14 m off and still have none within the check's 15 real m,
        // 宫巷's mouth on 观前街, 青州观前's east end, E5): a row wanting 宫灯 or 普通 with none of that kind within 15 m
        // past its ends gets one at its middle (either side, at the pavement's back, a little along if the spot is taken);
        // a row of 无 loses the lamps standing in it.
        for (const r of rows) {
          const G = Gof(r);
          if (G.error) continue;
          const want = r.路灯;
          if (!want) continue;
          const a = Math.min(+r.x从, +r.x到), b = Math.max(+r.x从, +r.x到);
          if (want === '无') {
            if (lampPass) continue;
            const inside = G.sideThings(G.lamps, Math.min(a + 2, (a + b) / 2), Math.max(b - 2, (a + b) / 2), 0, 0.3);
            for (const q of [...inside[plus], ...inside[minus]]) {
              // (One on a corner it shares with a cross street may be that street's: the check lets it be, R68.)
              if (G.atCorner(q)) continue;
              for (const arr of [street.lamps, soFar.lanterns]) for (let i = 0; i + 2 < arr.length; i += 3) if (arr[i] === q[0] && arr[i + 1] === q[1]) { arr.splice(i, 3); lampsFixed.push(`${road}第${r.line}行去掉一盏`); break; }
              // (The tall and slim lamps the check also counts — amenities 14, 27, and 26 the hanging lanterns — go too: 调丰巷's
              // two kind-27 lamps in its 无 row, E6. One the 现实表 put there is the tables disagreeing: kept, logged.)
              for (let i = 0; i + 4 < estateFix.length; i += 5) {
                if (estateFix[i] !== q[0] || estateFix[i + 1] !== q[1] || ![14, 26, 27].includes(estateFix[i + 3])) continue;
                if (tableLampAt.has(`${q[0]},${q[1]}`)) {
                  // (A 现实表 lamp — a courtyard lamp before a house, 无名16 — steps back behind the pavement, out of the
                  // street's reach, where the ground is free; where it is not, the two tables disagree: kept, logged.)
                  let best = null;
                  for (let t = a - 2; t <= b + 2; t += 1) { const L = G.look(t); if (L) { const d = Math.hypot(q[0] - L.P[0], q[1] - L.P[1]); if (!best || d < best.d) best = { d, L }; } }
                  let moved = false;
                  if (best) {
                    const L = best.L, w = L.lat(q[0], q[1]) - L.mid, side = w >= 0 ? plus : minus, sg = Math.sign(w) || 1;
                    for (const back of [0.6, 1.2, 2]) {
                      const dw = sg * (L.reach[side] + back) - w, x = r1(q[0] + L.N[0] * dw), y = r1(q[1] + L.N[1] * dw);
                      if (solidP.get(x, y) || carriageT.get(x, y) || [[0, 0], [0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]].some(([dx, dy]) => soFar.onFillAt(x + dx, y + dy))) continue;
                      estateFix[i] = x; estateFix[i + 1] = y; tableLampAt.add(`${x},${y}`);
                      lampsFixed.push(`${road}第${r.line}行现实表路灯退到人行道后`); moved = true; break;
                    }
                  }
                  if (!moved) log(`[mini] 路面表路灯 ${cell}-${road} 第 ${r.line} 行写无，现实表在 (${q[0]},${q[1]}) 有路灯（本街的，或横街转角的），退不到人行道后：两表对不上或转角灯算给了这条街`);
                  break;
                }
                estateFix.splice(i, 5); lampsFixed.push(`${road}第${r.line}行去掉一盏`); break;
              }
            }
            continue;
          }
          if (want !== '宫灯' && want !== '普通' || !lampPass) continue;
          const near = G.sideThings(G.lamps, a - 15, b + 15);
          if ([...near[plus], ...near[minus]].some((q) => q[2] === want)) continue;
          const arr = want === '宫灯' ? soFar.lanterns : street.lamps;
          let ok = false;
          // (Out to 14 m past the row's ends, inside the check's 15: 临顿路 636..654 squeezed into 菉葭巷's crossing, every
          // spot within 10 m of its middle on 菉葭巷's carriageway or corners, E4.)
          for (const dt of [0, 3, -3, 6, -6, 10, -10, (b - a) / 2 + 6, -(b - a) / 2 - 6, (b - a) / 2 + 10, -(b - a) / 2 - 10, (b - a) / 2 + 14, -(b - a) / 2 - 14]) {
            const t = (a + b) / 2 + dt;
            if (t < a - 14 || t > b + 14) continue;
            const L = G.look(t);
            if (!L) continue;
            for (const sg of [1, -1]) {
              let edgeAt = 0;
              for (const w of L.W) edgeAt = Math.max(edgeAt, sg * w.off + w.r.w / 2);
              // (Further back too, 1.2–2 m: 青州观前 8's and 社坛巷 6's lamps found every spot within 0.8 m taken, r9.)
              for (const o of [Math.max(0.25, frontOf(L.r) - 0.35), 0.4, 0.8]) {
                const x = L.P[0] + L.N[0] * sg * (edgeAt + o), y = L.P[1] + L.N[1] * sg * (edgeAt + o);
                if (solidP.get(x, y) || carriageT.get(x, y)) continue;
                // (Not a cross street's: no other named street's kerb as near, as the check reads it.)
                if (kept.some((q) => keyOf(q) && keyOf(q) !== road && !q.u && q.k <= 3 && Math.abs(q.p[0] - x) < 600 && roadArcAt(q.p, x, y).d - q.w / 2 < o + 0.5)) continue;
                arr.push(r1(x), r1(y), Math.round(Math.atan2(-L.N[1] * sg, -L.N[0] * sg) * 1000) / 1000);
                lampsFixed.push(`${road}第${r.line}行补一盏${want}`);
                ok = true;
                break;
              }
              if (ok) break;
            }
            if (ok) break;
          }
          if (!ok) log(`[mini] 路面表路灯 ${cell}-${road} 第 ${r.line} 行 ${want} 立不下`);
        }
        for (const pr of lampPass ? [] : points) {
          if (pr.类 !== '电线杆') continue;
          const G = Gof(pr);
          if (G.error) continue;
          const a = Math.min(+pr.x从, +pr.x到), b = Math.max(+pr.x从, +pr.x到);
          const want = b - a > 0.5 ? Math.max(1, Math.round((b - a) / 50)) : 1;
          // (The check's window, poleWindow: a point row's 6 m either side made up to 3 m on the compact map, R65 复发.)
          const [wa, wb] = G.poleWindow(a, b);
          const near = G.sideThings(G.poles, wa, wb), sides = pr.侧 ? [pr.侧] : [plus, minus];
          const have = sides.reduce((n, sd) => n + near[sd].length, 0);
          if (have >= want) continue;
          const run = ++poleRun;
          let added = 0;
          for (let i = 0; i < want && have + added < want; i++) {
            const t = b - a > 0.5 ? a + ((b - a) * (i + 0.5)) / want : a;
            // (Up to half the spacing either way, not just 12 m: a slot falling on a cross lane's mouth that the compact map
            // squeezes 30 m of the real street into, 落瓜桥下塘 550..790's second pole in 菉葭巷's mouth, E4.)
            const reachT = Math.max(12, b - a > 0.5 ? (b - a) / want / 2 : 12), dts = [0];
            for (let d = 3; d <= reachT + 1e-6; d += 3) dts.push(d, -d);
            for (const dt of dts) {
              if (t + dt < wa || t + dt > wb) continue;
              const L = G.look(t + dt);
              if (!L) continue;
              let put = false;
              for (const sd of sides) {
                const sg = sd === plus ? 1 : -1;
                let edgeAt = 0;
                for (const w of L.W) edgeAt = Math.max(edgeAt, sg * w.off + w.r.w / 2);
                let x = 0, y = 0, ok = false;
                for (const out of [edgeAt + 0.65, edgeAt + 1.0, edgeAt + 0.45, edgeAt + 1.6, edgeAt + 2.3]) {
                  x = L.P[0] + L.N[0] * sg * out; y = L.P[1] + L.N[1] * sg * out;
                  // (Where the check counts it: within the row and 6 m past, on that side. On a bend the look's square to
                  // the real street isn't the compact map's, and a pole put at the row's own point fell just past its window,
                  // 蔡汇河头 南340, E5.)
                  if (!solidP.get(x, y) && !carriageT.get(x, y) && !soFar.onFillAt(x, y) && G.sideThings([[x, y]], wa, wb)[sd].length) { ok = true; break; }
                }
                if (!ok) continue;
                poles.push(r1(x), r1(y), Math.round(Math.atan2(L.T[1], L.T[0]) * 1000) / 1000, run);
                polesPut++; added++; put = true;
                break;
              }
              if (put) break;
            }
          }
          // (Still short, a slot or two falling in cross lanes' mouths: anywhere along the row on its side, 3 m apart from
          // this run's others, 落瓜桥下塘 550..790's fifth pole by 菉葭巷, E4.)
          for (let t = a; have + added < want && t <= b + 1e-6; t += 1.5) {
            const L = G.look(t);
            if (!L) continue;
            for (const sd of sides) {
              const sg = sd === plus ? 1 : -1;
              let edgeAt = 0;
              for (const w of L.W) edgeAt = Math.max(edgeAt, sg * w.off + w.r.w / 2);
              const spot = [edgeAt + 0.65, edgeAt + 1.0, edgeAt + 0.45].map((o) => [L.P[0] + L.N[0] * sg * o, L.P[1] + L.N[1] * sg * o])
                .find(([x, y]) => !solidP.get(x, y) && !carriageT.get(x, y) && G.sideThings([[x, y]], wa, wb)[sd].length && !poles.some((v, k) => k % 4 === 0 && poles[k + 3] === run && Math.hypot(v - x, poles[k + 1] - y) < 3));
              if (!spot) continue;
              poles.push(r1(spot[0]), r1(spot[1]), Math.round(Math.atan2(L.T[1], L.T[0]) * 1000) / 1000, run);
              polesPut++; added++;
              break;
            }
          }
          if (have + added < want) log(`[mini] 路面表电线杆 ${cell}-${road} 第 ${pr.line} 行 ${pr.x从} 立不下（${sides.join('')}侧，原有 ${have}、补 ${added}、要 ${want}）`);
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
      log(`[mini] 路面表行道树：改种 ${rekind.size} 棵，补种 ${planted.length / TREE_STRIDE} 棵；电线杆补 ${polesPut} 根；路灯照行 ${lampsFixed.join('、') || '不用改'}`);
    }
  }

  // (Once more, step 3 alone, after the last cuts: two ways meeting end to end only after the 路面表's cuts and the squares,
  // 无名路 #3037 into the s5 lane #1968 at (489,641), car-road-into-paved r8.)
  {
    // (Repeated points and half-metre pieces first: the passes since the first clean bring some back, and roadGraph cuts a
    // way at a point it repeats, 无名33 (87,560) cars could not get through, R73 r10. Step 1 alone, not the whole clean.)
    R9.routeDupesLate = cleanRoutes(kept, { log, dupesOnly: true }).dupes;
    const st = cleanRoutes(kept, { log, joinsOnly: true });
    R9.routeJoinsLate = st.joins;
  }
  // A short two-way stub whose one end meets only a one-way way of its own street, the other end a junction: only logged,
  // not made one-way (r13). The one found, 公园路 #917 by its bridge (9 m two-way between the one-way bridge and the
  // 干将东路 crossing), lies partly in the 路面表 row E6 公园路 -230..-210, which the panoramas give one lane each way
  // (two-way up to the crossing): made one-way it puts that row's 车道数 wrong (2 of 6 samples). Which to follow — the
  // row as written, a cut at the table's -210, or the stub one-way — waits on the coordinator (ISSUES 待办 ②, T57).
  {
    const key = (x, y) => `${x},${y}`, uses = new Map();
    kept.forEach((r, i) => { for (let j = 0; j < r.p.length; j += 2) { const k = key(r.p[j], r.p[j + 1]); if (!uses.has(k)) uses.set(k, []); uses.get(k).push(i); } });
    const len = (p) => { let L = 0; for (let j = 2; j < p.length; j += 2) L += Math.hypot(p[j] - p[j - 2], p[j + 1] - p[j - 1]); return L; };
    const made = [];
    kept.forEach((r, i) => {
      if (r.o || r.k > 2 || r.u || r.b || len(r.p) > 30) return;
      const n = r.p.length, ends = [[r.p[0], r.p[1], true], [r.p[n - 2], r.p[n - 1], false]];
      const others = ends.map(([x, y]) => uses.get(key(x, y)).filter((q) => q !== i));
      let dir = 0, via = -1;
      for (let e = 0; e < 2; e++) {
        const [x, y, atStart] = ends[e], far = others[1 - e];
        if (others[e].length !== 1 || far.length < 2) continue;
        const o = kept[others[e][0]], m2 = o.p.length;
        if (!o.o || nameOf(o.n) !== nameOf(r.n)) continue;
        const oStart = o.p[0] === x && o.p[1] === y, oEnd = o.p[m2 - 2] === x && o.p[m2 - 1] === y;
        if (!oStart && !oEnd) continue;
        // (Arriving here off the one-way way: the stub runs on away from this end.)
        const arrives = (oEnd && o.o > 0) || (oStart && o.o < 0);
        dir = arrives === atStart ? 1 : -1;
        via = others[e][0];
      }
      if (!dir) return;
      made.push(`#${i} ${nameOf(r.n) ?? '无名'} (${r.p[0]},${r.p[1]})→(${r.p[n - 2]},${r.p[n - 1]}) o=${dir}（接 #${via}）`);
    });
    log(`[mini] 单行短接头（只记，没改单行）：${made.length} 条 ${made.join('；')}`);
  }
  // 丁1a (ISSUES B170): infill houses standing in the water or on a building go. Last of all, on the houses as written,
  // so that nothing else moves: the 公厕 and 岗亭 sites, the yard walls, trees, cars and the other houses' fronts were all
  // laid out with these houses there (a pass before the streetscape moved signs, trees and walls town-wide, 丁1a gen 1).
  // None is moved or added; a sign on a house that goes goes with it.
  //  · Water: 1 m² or more of the footprint in a river, canal, moat or pond (waterPolys, and waterLines at their width:
  //    the rivers drawn as lines never went into occ). A house with its back wall on the bank stays (枕河人家); a bank kept
  //    open (2 m) would take some 1700 canal-side houses, 丁1a gen 1, left to the 主线.
  //  · Buildings: 1 m² of the house's inside (0.3 m off its walls) 0.3 m or more inside a building (not in a courtyard's
  //    hole, not an arcade over a lane, lf); of two houses so, the smaller goes. plausibility.mjs 填空屋压楼 measures the same.
  {
    const H = [];
    for (let i = 0; i + 6 < infill.length; i += 7) H.push({ h: infill.slice(i, i + 7), why: null });
    // (丁2c: a house the 现实表's clearing kept (late) with no door on any wall — no front, its low 8 bits 0 — goes too:
    // 2b kept 344, 227 of them doorless (66%, the town 50%). First, so it stands in no other house's way below.)
    for (const q of H) if (infillLate.has(`${q.h[0]},${q.h[1]}`) && !(q.h[6] & 255)) q.why = '新留没门';
    // 苏州博物馆 (ISSUES B202, 用户 12-01): the forecourt between the main gate and the central hall is an open paved
    // court (sb_commons_81, _66); no infill house in it. In the gate's frame (u along 东北街, w in), |u| < 14 and
    // 1 < w < 16 (the hall's front at w ≈ 16.5). Only this landmark.
    for (let i = 0; i + 6 < scenicGates.length; i += 7) {
      if (nameOf(scenicGates[i + 4]) !== '苏州博物馆' || scenicGates[i + 3] === 0) continue;
      const [gx, gy, ang] = scenicGates.slice(i, i + 3), c = Math.cos(ang), s = Math.sin(ang);
      for (const q of H) {
        const dx = q.h[0] - gx, dy = q.h[1] - gy, u = dx * c + dy * s, w = -dx * s + dy * c;
        if (!q.why && Math.abs(u) < 14 && w > 1 && w < 16) q.why = '苏博门前广场';
      }
    }
    const wetNow = new Raster(bounds, 0.5);
    for (const w of waterPolys) wetNow.fill([w.p, ...(w.hl ?? [])]);
    for (const l of waterLines) wetNow.strokeLine(l.p, l.w / 2);
    for (const q of H) {
      let n = 0;
      wetNow.scanRings([boxRing(...q.h.slice(0, 5))], (k) => { if (wetNow.a[k]) n++; });
      if (n * 0.25 >= 1) q.why = '压水';
    }
    const bg = new BoxGrid(40);
    for (const b of buildingsOut) {
      if (b.lf) continue;
      const R = unflat(b.p), xs = R.map((p) => p[0]), ys = R.map((p) => p[1]);
      bg.add(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), { R, holes: (b.hl ?? []).map(unflat) });
    }
    const insidePts = ([cx, cy, a, hl, hw]) => {
      const c = Math.cos(a), s = Math.sin(a), out = [];
      for (let u = -hl + 0.3 + 0.25; u < hl - 0.3; u += 0.5) for (let v = -hw + 0.3 + 0.25; v < hw - 0.3; v += 0.5) out.push([cx + u * c - v * s, cy + u * s + v * c]);
      return out;
    };
    const edgeD = (pt, R) => { let d = Infinity; for (let i = 0; i < R.length; i++) d = Math.min(d, closestOnSegment(pt[0], pt[1], ...R[i], ...R[(i + 1) % R.length])[2]); return d; };
    const inHouse = (pt, [cx, cy, a, hl, hw]) => { const c = Math.cos(a), s = Math.sin(a), dx = pt[0] - cx, dy = pt[1] - cy; return Math.abs(dx * c + dy * s) <= hl - 0.3 && Math.abs(-dx * s + dy * c) <= hw - 0.3; };
    for (const q of H) {
      if (q.why) continue;
      const P = insidePts(q.h);
      for (const { R, holes } of bg.near(q.h[0], q.h[1], Math.hypot(q.h[3], q.h[4]))) {
        if (P.filter((pt) => pointInRing(pt, R) && !holes.some((o) => pointInRing(pt, o)) && edgeD(pt, R) >= 0.3).length * 0.25 >= 1) { q.why = '压楼'; break; }
      }
    }
    const hg = new BoxGrid(20);
    for (const q of H) if (!q.why) hg.add(q.h[0] - q.h[3] - q.h[4], q.h[1] - q.h[3] - q.h[4], q.h[0] + q.h[3] + q.h[4], q.h[1] + q.h[3] + q.h[4], q);
    // (The smaller of the two goes; equal ones by where they stand, never by their place in the list, B134.)
    const before = (a, b) => a[3] * a[4] - b[3] * b[4] || a[0] - b[0] || a[1] - b[1];
    for (const q of H) {
      if (q.why) continue;
      const P = insidePts(q.h);
      for (const o of hg.near(q.h[0], q.h[1], q.h[3] + q.h[4])) {
        if (o === q || o.why || before(q.h, o.h) > 0 || P.filter((pt) => inHouse(pt, o.h)).length * 0.25 < 1) continue;
        q.why = '压填空屋'; break;
      }
    }
    const gone = H.filter((q) => q.why);
    // Signs on a house that goes (on its walls, 0.8 m, and no standing house or building nearer).
    const boxD = (x, y, [cx, cy, a, hl, hw]) => { const c = Math.cos(a), s = Math.sin(a), dx = x - cx, dy = y - cy, u = Math.abs(dx * c + dy * s) - hl, v = Math.abs(-dx * s + dy * c) - hw; return u <= 0 && v <= 0 ? -Math.min(-u, -v) : Math.hypot(Math.max(u, 0), Math.max(v, 0)); };
    const kept1a = new BoxGrid(20);
    for (const q of H) if (!q.why) kept1a.add(q.h[0] - 10, q.h[1] - 10, q.h[0] + 10, q.h[1] + 10, q);
    const gg = new BoxGrid(20);
    for (const q of gone) gg.add(q.h[0] - 10, q.h[1] - 10, q.h[0] + 10, q.h[1] + 10, q);
    let signsGone = 0;
    const S = street.signs;
    for (let i = S.length - 8; i >= 0; i -= 8) {
      const x = (S[i] + S[i + 2]) / 2, y = (S[i + 1] + S[i + 3]) / 2;
      let dGone = Infinity;
      for (const q of gg.near(x, y, 0)) dGone = Math.min(dGone, Math.abs(boxD(x, y, q.h)));
      if (dGone > 0.8) continue;
      let dKept = Infinity;
      for (const q of kept1a.near(x, y, 0)) dKept = Math.min(dKept, Math.abs(boxD(x, y, q.h)));
      for (const { R } of bg.near(x, y, 3)) dKept = Math.min(dKept, edgeD([x, y], R));
      if (dKept <= dGone) continue;
      S.splice(i, 8); signsGone++;
    }
    infill.length = 0;
    for (const q of H) if (!q.why) infill.push(...q.h);
    const by = {};
    for (const q of gone) by[q.why] = (by[q.why] ?? 0) + 1;
    log(`[mini] 填空屋让水和楼 (丁1a, B170)：拿掉 ${gone.length} 间 ${JSON.stringify(by)}，招牌跟着去 ${signsGone} 块`);
    log(`[mini] 丁1a 拿掉的填空屋：${gone.map((q) => `(${q.h[0]},${q.h[1]})${q.why}`).join(' ')}`);
  }

  const world = {
    meta: {
      ...core.meta,
      region: 'suzhou-mini',
      name: { zh: '苏州古城（缩小版）', en: 'Suzhou Old Town (compact)' },
      scale: SCALE,
      derivedFrom: core.meta.region,
      // (Which warp and core this map is of: the checks refuse a map, warp file and core file of different runs, T45.)
      // (And which generator code, and the tables as they were: miniWarp.mjs codeMismatch, tablesChanged, R9 T52.)
      build: { warpKey, coreHash, code: BUILD_CODE, tables: tableHashes(process.cwd()) },
    },
    bounds,
    spawn,
    boundary: boundaryOut,
    names,
    buildings: buildingsOut,
    cornerTaken,
    squeezedOut,
    tableDepth,
    infill,
    roads: kept,
    plazas,
    water: { polys: waterPolys, lines: waterLines },
    green,
    pois,
    signs: street.signs,
    signTexts: street.signTexts,
    signLooks: street.signLooks,
    trees: street.trees,
    lamps: street.lamps,
    vehicles: street.vehicles,
    busStops,
    gardenWalls,
    gardenGates,
    yardWalls,
    yardCement,
    amenities: estateFix,
    kitTexts,
    poles,
    sites,
    finds,
    streetWalls: frontage.walls,
    compoundGates: frontage.gates,
    estateGates,
    yellowBoxes,
    paintMarks,
    bridgeWalks,
    rowBoats,
    rockeries,
    mounds,
    lanterns: soFar.lanterns,
    plantedBeds,
    cityWalls,
    cityWallStairs,
    cityGates,
    civic,
    duty,
    dutyCars,
    scenicGates,
    campusGates: sudaGate ? [sudaGate.x, sudaGate.y, sudaGate.ang, SUDA.drive, SUDA.court, SUDA.building.hl, SUDA.building.hw, nameIndex(SUDA.name)] : [],
    moatBridges,
    archways,
    templeHalls,
    ...(stationSquare ? { station: stationSquare } : {}),
  };
  return { world };
}
