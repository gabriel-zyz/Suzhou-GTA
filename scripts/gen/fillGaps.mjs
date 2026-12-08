// 补空当 (B119) and what follows, to the end of the back streets.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, bboxOf, outHouses, boxRing, frontage, frontageRows, rectRing, gardenWalls, lateYardWalls, estateWalls,
//   warp, kept, nameOf, inTownNew, intrusion, overlaps, STYLE_OF, r3, r2, ROOF, addBuilding, done, lateWalls,
//   templeLateWalls, nearestOn, frame, STREET_TOL, clearSite, keepReal, streetFrameAt, lawn, civicKeepOut, tree,
//   civic, kaimingQuad, kaimingPark, civicTrees, rockeries, kaimingFix, warpFlat, addPlaza, ringCentre, placeBox,
//   nameIndex, outBuildings, log, pois, green, fronts, stats
// Changes (what it changes itself; not what it hands to a function, nor a list's members): lateYardWalls, done,
//   civicKeepOut, civic, civicTrees, rockeries, kaimingFix, pois, stats, names (by nameIndex), plazas (by addPlaza),
//   outBuildings (by addBuilding)
// Gives: —
import { STYLE, TREE } from '../lib/streetscape.mjs';
import { FRONTAGE } from '../lib/streetProfiles.mjs';
import { frontOf } from '../lib/roadStandard.mjs';
import { closestOnSegment, hash01, pointInRing, r1, signedArea, unflat } from '../lib/geometry.mjs';
import { GAP_FILLS } from './data/fillGaps.mjs';

export function fillGaps(soFar) {
  const { lap, bboxOf, outHouses, boxRing, frontage, frontageRows, rectRing, gardenWalls, lateYardWalls, estateWalls,
    warp, kept, nameOf, inTownNew, intrusion, overlaps, STYLE_OF, r3, r2, ROOF, addBuilding, done, lateWalls,
    templeLateWalls, nearestOn, frame, STREET_TOL, clearSite, keepReal, streetFrameAt, lawn, civicKeepOut, tree,
    civic, kaimingQuad, kaimingPark, civicTrees, rockeries, kaimingFix, warpFlat, addPlaza, ringCentre, placeBox,
    nameIndex, outBuildings, log, pois, green, fronts, stats } = soFar;
  lap('补空当及以后到商业背街收尾');
  {
    const segHits = (ax, ay, bx, by, R) => {
      const side = (px, py, qx, qy, x, y) => Math.sign((qx - px) * (y - py) - (qy - py) * (x - px));
      if (pointInRing([ax, ay], R) || pointInRing([bx, by], R)) return true;
      return R.some(([cx, cy], i) => { const [dx, dy] = R[(i + 1) % R.length]; return side(ax, ay, bx, by, cx, cy) !== side(ax, ay, bx, by, dx, dy) && side(cx, cy, dx, dy, ax, ay) !== side(cx, cy, dx, dy, bx, by); });
    };
    // (eat: an array, and the small infill houses in the way don't block but go into it, to be cleared; see below.)
    const blocked = (ring, eat = null) => {
      const R = unflat(ring), [x0, y0, x1, y1] = bboxOf(ring), near = (...v) => v.some((x, i) => (i % 2 ? x > y0 - 30 && x < y1 + 30 : x > x0 - 30 && x < x1 + 30)) && true;
      for (const h of outHouses) {
        const [cx, cy, ang, hl, hw] = h;
        if ((eat && h.gone) || Math.abs(cx - (x0 + x1) / 2) > 40 || Math.abs(cy - (y0 + y1) / 2) > 40) continue;
        const Q = unflat(boxRing(cx, cy, ang, hl, hw));
        if (Q.some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, Q))) { if (eat) { eat.push(h); continue; } return true; }
      }
      for (let i = 0; i + 4 < frontage.walls.length; i += 5) { const w = frontage.walls.slice(i, i + 4); if (near(...w) && segHits(...w, R)) return true; }
      // (Nor on a 现实表 row's open ground, a 树, 停车场, 路口… row as far back as nothing may stand: sweep-plan 第 5 步.)
      // (Nor on a 楼 row's first row, out to the back of its shallowest house, 3 m: 大井巷's vivo fill stood over the
      // table's five-storey block, D5. By edges crossing too: a deep fill and a long shallow row cross like a plus.)
      for (const row of frontageRows) {
        if (row.r.类 === '政府') continue;
        const reach = row.F.w0 + (row.r.类 === '楼' ? Math.max(row.back ?? 0, 0.2) + 3 : row.back == null ? 6 : Math.max(row.back - 1, 3));
        const G = unflat(rectRing(row.F, row.u0, row.u1, row.F.w0 - 1, reach));
        if (G.some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, G)) || R.some(([ax, ay], i) => segHits(ax, ay, ...R[(i + 1) % R.length], G))) return true;
      }
      for (const w of gardenWalls) for (let j = 0; j + 3 < w.length; j += 2) if (segHits(...w.slice(j, j + 4), R)) return true;
      for (const list of [lateYardWalls, estateWalls]) for (let i = 0; i + 3 < list.length; i += 4) if (segHits(...list.slice(i, i + 4), R)) return true;
      return false;
    };
    let filled = 0;
    const missed = [];
    for (const [street, pt, kinds, opt] of GAP_FILLS) {
      const [gx, gy] = warp(...pt);
      // Every piece of the street (OSM splits a lane into several ways) passing within 30 m of the point; unnamed, the nearest.
      const pieces = [];
      for (const r of kept) {
        if (r.u || r.b || r.k > 3 || (street ? nameOf(r.n) !== street : false)) continue;
        let best = null;
        for (let j = 0; j + 3 < r.p.length; j += 2) { const [px, py, d] = closestOnSegment(gx, gy, ...r.p.slice(j, j + 4)); if (!best || d < best.d) best = { r, j, px, py, d }; }
        if (best && best.d < 30) pieces.push(best);
      }
      if (!street) pieces.sort((a, b) => a.d - b.d).splice(1);
      if (!pieces.length) { missed.push(`${street ?? '无名'}（没有这条路）`); continue; }
      let n = 0;
      // Nothing fitted: a second go, the infill's small houses set back off the lane giving way to the frontage the
      // panorama shows (B3 lanes 11-10: one-storey infill sheds 2–4 m across a few metres back left the lane's edge bare
      // and no room behind it). Only where the first go placed nothing, so fills that fitted stay as they were; fills
      // marked { eat: true } go that way from the start (their first go fitted off to one side of the bare stretch).
      for (const eatInfill of opt?.eat ? [true] : [false, true]) { if (eatInfill && n) break;
      for (const best of pieces) {
        const { r } = best, pts = unflat(r.p), cum = [0];
        for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
        const total = cum[cum.length - 1], seg = best.j / 2;
        const at = (d) => { let i = 0; while (i < pts.length - 2 && cum[i + 1] < d) i++; const f = (d - cum[i]) / (cum[i + 1] - cum[i] || 1); const [ax, ay] = pts[i], [bx, by] = pts[i + 1]; const L = Math.hypot(bx - ax, by - ay) || 1; return [ax + (bx - ax) * f, ay + (by - ay) * f, (bx - ax) / L, (by - ay) / L]; };
        const tc = cum[seg] + Math.hypot(best.px - pts[seg][0], best.py - pts[seg][1]);
        const [, , tdx, tdy] = at(tc), side = (gx - best.px) * -tdy + (gy - best.py) * tdx > 0 ? 1 : -1;
        const off = r.w / 2 + frontOf(r) + 0.2;
        for (let t = Math.max(0.5, tc - 25); t < Math.min(total - 4, tc + 25);) {
          const seed = (Math.imul(Math.round(t * 10), 73856093) ^ Math.imul(Math.round(gx), 19349663) ^ side) >>> 12;
          const kind = kinds[Math.floor(hash01(seed * 7 + 1) * kinds.length)], K = FRONTAGE[kind];
          const w0 = Math.min(K.width[0] + hash01(seed * 7 + 2) * (K.width[1] - K.width[0]), total - 0.5 - t);
          let placed = null, w = w0;
          const minW = Math.max(6, K.width[0] * 0.6);
          for (const ww of [w0, Math.max(minW, w0 * 0.6), minW].filter((v, i, a) => v <= w0 && a.indexOf(v) === i)) {
            const [mx, my, mdx, mdy] = at(t + ww / 2), mnx = -mdy * side, mny = mdx * side, mang = Math.atan2(mdy, mdx);
            // (Behind a street wall along the pavement, a step back from it: 王天井巷's white wall with the block behind.)
            for (const [depth, behindWall] of [K.depth[0] + hash01(seed * 7 + 4) * (K.depth[1] - K.depth[0]), 9, 6.5, 5].flatMap((d) => [[d, 0], [d, 1.2]])) {
              const back = off + (K.back ?? 0) + behindWall, cx = mx + mnx * (back + depth / 2), cy = my + mny * (back + depth / 2);
              if (!inTownNew(cx, cy) || Math.hypot(cx - gx, cy - gy) > 25) break;
              const hl = ww / 2 - 0.15, hw = depth / 2, p = boxRing(cx, cy, mang, hl, hw).map(r1);
              const eat = eatInfill ? [] : null;
              if (intrusion(p).d > 0 || overlaps(p) || blocked(p, eat)) continue;
              for (const h of eat ?? []) h.gone = true;
              const storeys = Math.round(K.storeys[0] + hash01(seed * 7 + 3) * (K.storeys[1] - K.storeys[0]));
              placed = { p, h: r1(storeys * K.level + (K.roof ? 0 : 0.6)), s: STYLE_OF[K.style], civic: true };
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
              break;
            }
            if (placed) { w = ww; break; }
          }
          t += placed ? w + 0.3 : 1.5;
        }
      }
      }
      filled += n;
      if (!n) missed.push(`${street ?? '无名'} (${pt})`);
    }
    done.push(`补空当 ${filled} 栋${missed.length ? `（没补上：${missed.join(' ')}）` : ''}`);
  }
  // (因果巷's forecourt before a walk-up set 3 m back by the bike dock, B119, went: D5's 现实表 builds that side from the
  // panoramas, an old two-storey white house on the pavement there and a one-storey shop; the dock stays at the kerb.)
  for (const lay of lateWalls) lay();
  for (const lay of templeLateWalls) lay();
  /**
   * A block bridging a lane (过街楼): between two real points on the lane, as wide as the lane and its pavements plus
   * `extra` m each side, walls from `lf` up to `h`. Its ring runs along the lane (edges 0→1 and 2→3 the long sides,
   * buildings.ts addBridgeBlock puts the columns along them).
   */
  const bridgeOver = (lane, a, b, lf, h, style, extra = 0.4) => {
    const [ax, ay] = warp(...a), [bx, by] = warp(...b);
    const R = nearestOn(lane, (ax + bx) / 2, (ay + by) / 2);
    if (!R) { done.push(`${lane} 过街楼：没有这条路`); return null; }
    const F = frame(R.x, R.y, R.ux, R.uy);
    const [ua] = F.uw(ax, ay), [ub] = F.uw(bx, by);
    let u0 = Math.min(ua, ub), u1 = Math.max(ua, ub);
    const W = R.reach + extra;
    // Its ends keep off every other street's ground (人民路's carriageway at 九胜巷's west end): drawn in a metre at a
    // time while an end edge reaches onto one.
    const others = kept.filter((r) => nameOf(r.n) !== lane && !r.u);
    const onOther = (u) => { const [x0, y0] = F.at(u, -W), [x1, y1] = F.at(u, W); for (const r of others) { const reach = r.w / 2 + frontOf(r); for (let j = 0; j + 3 < r.p.length; j += 2) for (const [x, y] of [[x0, y0], [x1, y1], [(x0 + x1) / 2, (y0 + y1) / 2]]) if (closestOnSegment(x, y, ...r.p.slice(j, j + 4))[2] < reach - STREET_TOL) return true; } return false; };
    for (let k = 0; k < 25 && u1 - u0 > 6 && onOther(u0); k++) u0 += 1;
    for (let k = 0; k < 25 && u1 - u0 > 6 && onOther(u1); k++) u1 -= 1;
    const p = [...F.at(u0, -W), ...F.at(u1, -W), ...F.at(u1, W), ...F.at(u0, W)].map(r1);
    // Counter-clockwise, as every ring is (the columns go a metre inward from each long side).
    const ring = signedArea(unflat(p)) > 0 ? p : [...p.slice(6, 8), ...p.slice(4, 6), ...p.slice(2, 4), ...p.slice(0, 2)];
    // Whatever small houses stand in its footprint go; the blocks either side stay as its legs.
    clearSite(ring, keepReal);
    const rec = { p: ring, h, s: style, lf, ns: 1, civic: true };
    addBuilding(rec);
    done.push(`${lane} 过街楼 ${Math.round(u1 - u0)} m`);
    return rec;
  };
  // 第一百货's annex over 九胜巷 (全景 2019-04: a car passage under pink-clad columns, 美罗's side), and the two-storey
  // stone-clad arch over 泗通桥弄 by 乔司空巷 (全景 2019-04).
  bridgeOver('九胜巷', [-280, 73], [-205, 84], 4.6, 16.5, STYLE.COMMERCIAL);
  // (D5 spot-check 11-10: 泗通桥弄 is in the map, without its name: the arch over it ten metres south of 全景 2019-04 #1,
  // grey stone piers, 英煌足道 along the beam, a railed deck on top. 宜多宾巷's blocks are SWEEP_BLOCKS'.)
  bridgeOver('', [-107.4, 403], [-107, 397], 4.6, 7.4, STYLE.COMMERCIAL);
  // The pocket park west of 平安坊 (全景 2019-04: camphors and planes over lawn behind a low iron railing).
  {
    const F = streetFrameAt('平安坊', -165, 278);
    if (F) {
      const w0 = F.w0;
      const ring = rectRing(F, -20, 20, w0, w0 + 24);
      clearSite(rectRing(F, -21, 21, w0 - 0.2, w0 + 25), keepReal);
      lawn(ring, 0);
      civicKeepOut.push(ring);
      for (const [u, w, sc, kind] of [[-15, 6, 1.1, TREE.CAMPHOR], [-6, 9, 1.2, TREE.PLANE], [4, 5, 1.0, TREE.CAMPHOR], [13, 10, 1.15, TREE.PLANE], [-10, 17, 1.05, TREE.CAMPHOR], [2, 19, 1.1, TREE.PLANE], [14, 20, 0.95, TREE.CAMPHOR], [-16, 21, 1.0, TREE.CAMPHOR]]) tree(F, u, w0 + w, sc, kind);
      for (let u = -20; u < 20; u += 4) civic.fences.push(...F.at(u, w0 + 0.3).map(r1), ...F.at(Math.min(20, u + 4), w0 + 0.3).map(r1));
      done.push('平安坊小园');
    } else done.push('平安坊小园：没有这条路');
  }
  // 观前公园 south of 开明大戏院 (E6 富仁坊巷 rows 6, 8; 全景 2019-04 h344): a low black iron railing along 富仁坊巷,
  // grass slopes, rocks, red maples and big trees behind it (B152). The ring is set by the 北局 block.
  if (kaimingQuad.length === 4) {
    const [SW, FW, FE, SE] = kaimingQuad;
    // a: west → east, b: theatre wall → 富仁坊巷 building line.
    const at = (a, b) => { const n = [SW[0] + (FW[0] - SW[0]) * b, SW[1] + (FW[1] - SW[1]) * b], e = [SE[0] + (FE[0] - SE[0]) * b, SE[1] + (FE[1] - SE[1]) * b]; return [n[0] + (e[0] - n[0]) * a, n[1] + (e[1] - n[1]) * a]; };
    const ring = kaimingPark[0];
    clearSite(ring, keepReal);
    civicKeepOut.push(ring);
    const depth = Math.hypot(FW[0] - SW[0], FW[1] - SW[1]);
    for (const [a, b, sc, kind] of [[0.08, 0.35, 1.15, TREE.CAMPHOR], [0.3, 0.3, 1.2, TREE.CAMPHOR], [0.55, 0.32, 1.1, TREE.PLANE], [0.85, 0.35, 1.15, TREE.CAMPHOR],
      [0.18, 0.7, 0.75, TREE.MAPLE], [0.45, 0.68, 0.8, TREE.MAPLE], [0.68, 0.72, 0.7, TREE.MAPLE], [0.93, 0.72, 0.7, TREE.OSMANTHUS]]) {
      const [x, y] = at(a, b); civicTrees.push(r1(x), r1(y), r2(sc), kind);
    }
    for (let a = 0.04; a < 0.97; a += 0.07) { const [x, y] = at(a, Math.max(0.6, 1 - 1.4 / depth)); civicTrees.push(r1(x), r1(y), 0.65, TREE.SHRUB); }
    for (const [a, b, r, h, seed] of [[0.24, 0.55, 1.4, 1.3, 351], [0.6, 0.5, 1.1, 1.0, 353], [0.78, 0.55, 1.6, 1.5, 357]]) { const [x, y] = at(a, b); rockeries.push(r1(x), r1(y), r, h, seed); }
    // The railing just inside the building line, open for a path in the middle.
    const bF = 1 - 0.3 / depth;
    for (const [a0, a1] of [[0, 0.47], [0.53, 1]]) for (let a = a0; a < a1 - 1e-6; a += 0.08) civic.fences.push(...at(a, bF).map(r1), ...at(Math.min(a1, a + 0.08), bF).map(r1));
    // A small kiosk by the path and two notice boards behind the railing, facing the street (estateFix kinds 51, 54).
    const face = Math.round(Math.atan2(FW[1] - SW[1], FW[0] - SW[0]) * 1000) / 1000;
    for (const [a, b, kind] of [[0.58, 0.78, 51], [0.38, 1 - 0.9 / depth, 54], [0.72, 1 - 0.9 / depth, 54]]) kaimingFix.push(...at(a, b).map(r1), face, kind, 0);
    done.push(`观前公园 ${Math.round(Math.abs(signedArea(unflat(ring))))} m²`);
  }
  // The 观前 car park between 观巷 and 珍珠弄 (OSM amenity=parking, 全景 2019-04: an asphalt lot ringed with a clipped
  // hedge and bollards, 仿古 shops round it), ISSUES B104.
  // (Its edges as the 2019-04 panoramas have them, B153: the east one the west kerb of 无名3, the lane the lot's bays
  // are drawn up to (站点 (320,132), (324,106)), 3 m in from where it was — it had swallowed 无名3's road and 东7/东8's
  // houses; the west one the bollards at x 272–274 east of 观巷 (站点 (269,132)), off the lane; the north-east
  // corner back to y 160 off 碧凤坊 (站点 (303,165)).)
  {
    const ring = warpFlat([273, 157, 275, 91, 323, 94, 319, 129, 315, 160], true, 3);
    const cleared = clearSite(ring, keepReal);
    addPlaza({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat(), pv: 1 });
    civicKeepOut.push(ring);
    // A hedge just inside the edge, a shrub every 2.5 m.
    const R = unflat(ring);
    for (let i = 0; i < R.length; i++) {
      const [ax, ay] = R[i], [bx, by] = R[(i + 1) % R.length], L = Math.hypot(bx - ax, by - ay);
      for (let t = 1.5; t < L - 1; t += 2.5) { const x = ax + ((bx - ax) * t) / L, y = ay + ((by - ay) * t) / L; const [cx, cy] = ringCentre(ring); const d = Math.hypot(cx - x, cy - y) || 1; civicTrees.push(r1(x + ((cx - x) / d) * 0.8), r1(y + ((cy - y) / d) * 0.8), 0.7, TREE.SHRUB); }
    }
    done.push(`观前停车场 清 ${cleared}`);
  }
  // Behind 玄妙观 (ISSUES B105; 全景 观成巷 2019-04): the ground north of 观成巷 is the 观前 culture square's asphalt car park,
  // not a lawn; the two-storey 仿古 shops along the lane stand between it and the lane.
  {
    // (B108: only the ground just behind 观成巷's shops; east of 牛角浜 and along 旧学前 stand 大鸿运酒楼, the
    // 金生文化艺术品广场 market hall and walk-ups, 全景 牛角浜 2019-04, 旧学前 #7–9.)
    const ring = warpFlat([70, 432, 150, 432, 150, 462, 70, 462], true, 3);
    const cleared = clearSite(ring, keepReal);
    addPlaza({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat(), pv: 1 });
    civicKeepOut.push(ring);
    done.push(`玄妙观后停车场 清 ${cleared}`);
    // 牛角浜 (B108; not in the OSM roads): 大鸿运酒楼, three storeys behind a dark timber front under big red letters,
    // and across the lane the long one-storey 仿古 hall of 金生文化艺术品广场 under grey tiles.
    const F = streetFrameAt('旧学前', 190, 455);
    if (F) {
      clearSite(rectRing(F, -15, 17, F.w0 + 12.5, F.w0 + 25), keepReal);
      const a = placeBox(F, [-14, -3, F.w0 + 13, F.w0 + 24], 11.5, { s: STYLE.TRADITIONAL, tm: 1, n: nameIndex('大鸿运酒楼') }, ROOF.GABLE, false, 4);
      const b = placeBox(F, [7, 21, F.w0 + 13, F.w0 + 22], 5.5, { s: STYLE.TRADITIONAL, n: nameIndex('金生文化艺术品广场') }, ROOF.GABLE, false, 8);
      done.push(`牛角浜 ${a ? '大鸿运' : '大鸿运放不下'}、${b ? '金生' : '金生放不下'}`);
    } else done.push('牛角浜：没有旧学前');
  }
  // D4 (ISSUES B106): the cleared lot west of 人民路 between 因果巷 and 闾邱坊巷 (全景 2017-05: a gravel car park full of
  // cars, 2022-09: a hoarding along 人民路), as a plain hard lot.
  {
    // (B107: it runs south to 因果巷's walk-ups east of the lane at x −160, 全景 2017-05 无名巷 #1; nothing but named and
    // placed buildings stays on it, not even the tall old blocks.)
    const ring = warpFlat([-335, 535, -160, 535, -160, 492, -75, 492, -75, 605, -335, 605], true, 3);
    const cleared = clearSite(ring, (b) => !Array.isArray(b) && (b.n != null || b.civic));
    addPlaza({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat() });
    civicKeepOut.push(ring);
    done.push(`察院场北空地 清 ${cleared}`);
  }
  // D3 (ISSUES B122): the north-east corner of 人民路 and 西北街 is 北寺塔's forecourt, not houses (全景 2017-05 无名巷 #5, #8,
  // 2021-04 人民路 #1 #21, satellite): a square of light paving with a bed of red shrubs and young trees at the corner,
  // granite balls along 西北街, the temple's yellow wall only some 45 m north of the corner; east of it an asphalt car
  // park packed with cars and e-bikes. Across 西北街 the south-east corner is a garden of camphors and red shrubs before
  // the 仿古 rows (2021-04 人民路 #12 #21).
  {
    const open = (b) => !Array.isArray(b) && (b.n != null || b.civic);
    const square = warpFlat([-483, 1306, -444, 1306, -444, 1343, -483, 1343], true, 3);
    const carPark = warpFlat([-442, 1306, -405, 1306, -405, 1345, -442, 1345], true, 3);
    const garden = warpFlat([-466, 1252, -428, 1252, -428, 1290, -466, 1290], true, 3);
    let cleared = 0;
    for (const [ring, pv] of [[square, 1], [carPark, 0]]) {
      cleared += clearSite(ring, open);
      addPlaza({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat(), ...(pv ? { pv: 1 } : {}) });
      civicKeepOut.push(ring);
    }
    cleared += clearSite(garden, open);
    lawn(garden, 0);
    civicKeepOut.push(garden);
    // The corner bed on the square and the garden's trees, by real point.
    const bed = warpFlat([-478, 1309, -452, 1309, -452, 1320, -478, 1320], true, 3);
    lawn(bed, 0);
    for (const [x, y, sc, kind] of [[-474, 1315, 0.7, TREE.PLANE], [-462, 1316, 0.7, TREE.PLANE], [-456, 1312, 0.65, TREE.PLANE],
      [-460, 1260, 1.1, TREE.CAMPHOR], [-448, 1272, 1.15, TREE.CAMPHOR], [-436, 1258, 1.0, TREE.CAMPHOR], [-456, 1282, 1.05, TREE.CAMPHOR], [-438, 1284, 0.95, TREE.CAMPHOR]]) {
      const [tx, ty] = warp(x, y);
      civicTrees.push(r1(tx), r1(ty), sc, kind);
    }
    for (const [x, y] of [[-470, 1312], [-452, 1310], [-458, 1268], [-444, 1262], [-450, 1284]]) { const [tx, ty] = warp(x, y); civicTrees.push(r1(tx), r1(ty), 0.8, TREE.SHRUB); }
    done.push(`北寺塔前广场、停车场、西北街口小园 清 ${cleared}`);
  }
  // 美罗商城's corner on 人民路 and 观前街 (ISSUES B226; Esri 卫星 z19: the block's north-west corner a round drum facing the
  // square at 观前街's mouth; 百度全景 2022-09 0900290012220908124934067AP h80, …35114AP h120; 照片 gq_commons_14 2018):
  // a drum of dark glass from the street to the roof, green glass fins standing up it, a white band over the ground
  // floor with the name and a white crown round the top. 观前街's row 29 (玻璃) house is that corner: its corner on 人民路 is
  // rounded off, the house deepened behind (to clear of 人民路's row 15 house), and marked `mr` for the renderer (meiluo.ts).
  // (Replaces B105's 2015 paragraph here, which marked two blocks at the north-east corner `gw` and had found none since the
  // tables built the corner.)
  {
    const g = outBuildings.find((b) => !b.gone && b.tr === '观前街:29' && b.p.length === 8);
    const rm = outBuildings.find((b) => !b.gone && b.tr === '人民路:15');
    if (g) {
      const P = unflat(g.p), road = (x, y) => nearestOn('观前街', x, y);
      // The front edge: the one whose middle is nearest 观前街; its end nearer 人民路 is the corner.
      let fi = 0, fd = Infinity;
      for (let i = 0; i < 4; i++) { const [a, b] = [P[i], P[(i + 1) % 4]], d = road((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)?.d ?? Infinity; if (d < fd) { fd = d; fi = i; } }
      let [A, B] = [P[fi], P[(fi + 1) % 4]];
      const nearRm = (q) => (rm ? Math.min(...unflat(rm.p).map(([x, y]) => Math.hypot(x - q[0], y - q[1]))) : q[0]);
      const swap = nearRm(B) < nearRm(A) || (!rm && B[0] < A[0]);
      const C = swap ? B : A, E = swap ? A : B;
      const L = Math.hypot(E[0] - C[0], E[1] - C[1]), ux = (E[0] - C[0]) / L, uy = (E[1] - C[1]) / L;
      // Into the block: square to the front, away from the street.
      const mid = [(C[0] + E[0]) / 2, (C[1] + E[1]) / 2], cen = ringCentre(g.p);
      let vx = -uy, vy = ux;
      if ((cen[0] - mid[0]) * vx + (cen[1] - mid[1]) * vy < 0) { vx = -vx; vy = -vy; }
      // As deep as it goes before the houses behind (人民路's row 15, 九胜巷's; 0.4 m clear), at most 9 m.
      const others = [...outBuildings.filter((q) => q !== g && !q.gone).map((q) => unflat(q.p)), ...outHouses.filter((h) => !h.gone).map((h) => unflat(boxRing(...h.slice(0, 5))))]
        .filter((R) => R.some(([x, y]) => Math.hypot(x - cen[0], y - cen[1]) < 40));
      let D = 9;
      for (let d = 3; d <= 9; d += 0.25) {
        const e = d + 0.4, grow = [C, E, [E[0] + vx * e, E[1] + vy * e], [C[0] + vx * e, C[1] + vy * e]];
        if (others.some((R) => R.some((q) => pointInRing(q, grow)) || grow.some((q) => pointInRing(q, R)))) { D = d - 0.25; break; }
      }
      const Rr = Math.min(7, D - 0.6, L / 2), O = [C[0] + ux * Rr + vx * Rr, C[1] + uy * Rr + vy * Rr];
      const ring = [[E[0], E[1]], [C[0] + ux * Rr, C[1] + uy * Rr]];
      const a0 = Math.atan2(-vy, -vx), a1 = Math.atan2(-uy, -ux);
      let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      for (let k = 1; k < 8; k++) { const a = a0 + (da * k) / 8; ring.push([O[0] + Math.cos(a) * Rr, O[1] + Math.sin(a) * Rr]); }
      ring.push([C[0] + vx * Rr, C[1] + vy * Rr], [C[0] + vx * D, C[1] + vy * D], [E[0] + vx * D, E[1] + vy * D]);
      // Turned the old house's way round if need be, and then always begun so that its first eleven points are the street
      // side (人民路's short straight, the drum's ten, 观前街's straight) and the drum points 1–9: meiluo.ts reads it so.
      let pts = ring;
      if (Math.sign(signedArea(pts.flat())) !== Math.sign(signedArea(g.p))) { pts = [...pts].reverse(); pts = [...pts.slice(1), pts[0]]; }
      g.p = pts.flatMap(([x, y]) => [r2(x), r2(y)]);
      g.gw = 1;
      g.mr = 1;
      done.push(`美罗转角玻璃圆楼（半径 ${Rr.toFixed(1)} m、进深 ${D.toFixed(1)} m，身后 ${others.length} 栋${rm ? '，有人民路 15 行' : '，没找到人民路 15 行'}）`);
    } else done.push('美罗转角：没找到观前街 29 行的楼');
  }
  // 人民商场 (二级地标, landmarks.md「二级清单：太监弄和北局」; ISSUES B244): one six-storey block of cream dry-hung stone
  // filling the whole block between 太监弄, 邵磨针巷, 北局 and the walk east of it, four sides on the streets, its 太监弄 /
  // 邵磨针巷 corner rounded (百度全景 2019-04 at_-102_95 h120/h150, at_-94_46; Commons tj_commons_01 _02). The tables
  // build its street fronts as five shallow rows (太监弄 11, 邵磨针巷 12–14, 北局 6), which cleared guanqian.mjs's plain
  // block, and a gap fill (data/fillGaps.mjs, D5 #8) had put a four-storey glass store in the hole. Here: the store goes,
  // 太监弄 11's house takes the rounded corner (radius RM_R, as deep as it, 邵磨针巷 12's house shortened to meet it), a
  // core house fills the rest of the block behind the rows out to 太监弄 and 北局 east of them and to the walk, and all
  // six stand one height. Marked `rm` (the core: the block's outline, the arc first, for beiju.ts, which draws the blue
  // glass round the corner, the black canopy band, the name and the two glass lift towers on 北局).
  {
    const RM_R = 4.5;
    const H = (tr) => outBuildings.find((b) => !b.gone && b.tc === 'D5' && b.tr === tr && b.p.length === 8);
    const T = H('太监弄:11'), W12 = H('邵磨针巷:12'), W13 = H('邵磨针巷:13'), W14 = H('邵磨针巷:14'), S6 = H('北局:6');
    const walk = (() => {
      // The walk on its east side: an unnamed way from 太监弄 down to 北局 (as guanqian.mjs finds it).
      if (!T || !S6) return null;
      const [tx, ty] = ringCentre(T.p), [sx, sy] = ringCentre(S6.p);
      let best = null;
      for (const r of kept) {
        if (r.u || r.b || r.k > 3 || nameOf(r.n)) continue;
        const ends = [[r.p[0], r.p[1]], [r.p[r.p.length - 2], r.p[r.p.length - 1]]];
        const nearT = ends.some(([x, y]) => (nearestOn('太监弄', x, y)?.d ?? 99) < 2), nearS = ends.some(([x, y]) => (nearestOn('北局', x, y)?.d ?? 99) < 2);
        if (!nearT || !nearS) continue;
        const d = Math.min(...ends.map(([x, y]) => Math.hypot(x - (tx + sx) / 2, y - (ty + sy) / 2)));
        if (d < 60 && (!best || d < best.d)) best = { r, d };
      }
      return best?.r ?? null;
    })();
    if (T && W12 && W13 && W14 && S6 && walk) {
      const P = (b) => unflat(b.p);
      const centre = ringCentre([T, W12, W13, W14, S6].flatMap((b) => b.p));
      // A house's front: the edge whose middle is nearest the street; as a line (point, unit direction, inward normal).
      const front = (b, street) => {
        const Q = P(b);
        let fi = 0, fd = Infinity;
        for (let i = 0; i < 4; i++) { const [a, c] = [Q[i], Q[(i + 1) % 4]], d = nearestOn(street, (a[0] + c[0]) / 2, (a[1] + c[1]) / 2)?.d ?? Infinity; if (d < fd) { fd = d; fi = i; } }
        return lineOf(Q[fi], Q[(fi + 1) % 4]);
      };
      const lineOf = (a, c) => {
        const L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, ux = (c[0] - a[0]) / L, uy = (c[1] - a[1]) / L;
        let nx = -uy, ny = ux;
        if ((centre[0] - a[0]) * nx + (centre[1] - a[1]) * ny < 0) { nx = -nx; ny = -ny; }
        return { x: a[0], y: a[1], ux, uy, nx, ny, a, c };
      };
      const shift = (l, d) => ({ ...l, x: l.x + l.nx * d, y: l.y + l.ny * d });
      const meet = (l, m) => {
        const den = l.ux * m.uy - l.uy * m.ux;
        const t = ((m.x - l.x) * m.uy - (m.y - l.y) * m.ux) / den;
        return [l.x + l.ux * t, l.y + l.uy * t];
      };
      const depthOf = (b, l) => Math.max(...P(b).map(([x, y]) => (x - l.x) * l.nx + (y - l.y) * l.ny));
      const N = front(T, '太监弄'), Wl = front(W12, '邵磨针巷'), Sl = front(S6, '北局');
      // East of the rows, the fronts along the streets themselves (北局 bends a little at its old lane's end).
      const along = (street, l) => {
        // (The row's front end away from the corner, and on from it the street's own line: 北局 bends a little there.)
        const e = l.c, q = nearestOn(street, e[0] - l.nx * 4, e[1] - l.ny * 4);
        return { line: q ? lineOf(e, [e[0] + q.ux, e[1] + q.uy]) : l, end: e };
      };
      // Each front runs away from the corner: 太监弄's eastward, 北局's eastward, 邵磨针巷's southward.
      const away = (l, from) => (Math.hypot(l.a[0] - from[0], l.a[1] - from[1]) <= Math.hypot(l.c[0] - from[0], l.c[1] - from[1]) ? l : lineOf(l.c, l.a));
      const C = meet(N, Wl);
      const Nn = away(N, C), Wn = away(Wl, C), Sw = meet(Sl, Wl);
      const Sn = away(Sl, Sw);
      const nE = along('太监弄', Nn), sE = along('北局', Sn);
      let q = null;
      for (let j = 0; j + 3 < walk.p.length; j += 2) { const c = closestOnSegment(centre[0], centre[1], ...walk.p.slice(j, j + 4)); if (!q || c[2] < q[2]) q = [...c, ...walk.p.slice(j, j + 4)]; }
      const El = shift(lineOf([q[3], q[4]], [q[5], q[6]]), walk.w / 2 + frontOf(walk));
      // The rounded corner: centre O as far as RM_R from both fronts, the arc from 太监弄's front (A1) to 邵磨针巷's (A2).
      const O = meet(shift(Nn, RM_R), shift(Wn, RM_R));
      const foot = (l, p) => { const t = (p[0] - l.x) * l.ux + (p[1] - l.y) * l.uy; return [l.x + l.ux * t, l.y + l.uy * t]; };
      const A1 = foot(Nn, O), A2 = foot(Wn, O);
      let a0 = Math.atan2(A1[1] - O[1], A1[0] - O[0]), a1 = Math.atan2(A2[1] - O[1], A2[0] - O[0]), da = a1 - a0;
      while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      const arc = Array.from({ length: 9 }, (_, k) => [O[0] + Math.cos(a0 + (da * k) / 8) * RM_R, O[1] + Math.sin(a0 + (da * k) / 8) * RM_R]);
      // 太监弄 11's house: from its east end along the front to A1, round the arc to A2, in to O, back east at RM_R deep.
      const Te = nE.end, TeBack = [Te[0] + Nn.nx * RM_R, Te[1] + Nn.ny * RM_R];
      const ccw = (pts) => (signedArea(pts) > 0 ? pts : [...pts].reverse());
      T.p = ccw([Te, ...arc, O, TeBack]).flat().map(r2);
      // 邵磨针巷 12's house: its end toward the corner brought back to the arc's end.
      {
        const Q = P(W12), s = (p) => (p[0] - Wn.x) * Wn.ux + (p[1] - Wn.y) * Wn.uy, sA2 = s(A2);
        const near = Q.map((p, i) => [s(p), i]).sort((a, b) => a[0] - b[0]).slice(0, 2).map(([, i]) => i);
        for (const i of near) { const d = sA2 - s(Q[i]); Q[i] = [Q[i][0] + Wn.ux * d, Q[i][1] + Wn.uy * d]; }
        W12.p = Q.flat().map(r2);
      }
      // The core: behind the rows, out to the streets east of them and to the walk. On 邵磨针巷 half a metre clear of the
      // deepest row's back (the rows stand a little in and out): frontage-check takes a house less than 2 m behind a row's
      // own for that row's, and the core has no shop on 邵磨针巷 (try 1: 邵磨针巷 14 「没有开着的店」). The slit is under
      // beiju.ts's roof.
      const lap = 0.15, dW = Math.max(...[W12, W13, W14].map((b) => depthOf(b, Wn))) + 0.5, dS = depthOf(S6, Sn) - lap;
      const Wi = shift(Wn, dW), Ni = shift(Nn, RM_R - lap), Si = shift(Sn, dS);
      const endLine = (l, e) => ({ ...lineOf([e[0] - l.ux * lap, e[1] - l.uy * lap], [e[0] - l.ux * lap + l.nx, e[1] - l.uy * lap + l.ny]) });
      const Tend = endLine(Nn, Te), Send = endLine(Sn, sE.end);
      const NE = meet(nE.line, El), SE = meet(sE.line, El);
      const core = ccw([meet(Wi, Ni), meet(Ni, Tend), meet(nE.line, Tend), NE, SE, meet(sE.line, Send), meet(Si, Send), meet(Wi, Si)]);
      // What stood there (the gap fill's store, any infill house) goes; not the rows, nor anything off the block.
      let gone = 0;
      const CR = core;
      for (const b of outBuildings) {
        if (b.gone || b.tr || b.lm || b.n != null) continue;
        const Q = P(b);
        if (Q.some((p) => pointInRing(p, CR)) || CR.some((p) => pointInRing(p, Q))) { b.gone = true; gone++; }
      }
      for (const h of outHouses) {
        if (h.gone) continue;
        const Q = unflat(boxRing(...h.slice(0, 5)));
        if (Q.some((p) => pointInRing(p, CR)) || CR.some((p) => pointInRing(p, Q))) { h.gone = true; gone++; }
      }
      const look = { s: T.s, sc: 1, fl: 1, op: 1, so: 1, ...(T.ti ? { ti: 1 } : {}), ...(T.od ? { od: 1 } : {}) };
      const h = 24.6;
      const outline = [...arc, Sw, SE, NE];
      addBuilding({ p: CR.flat().map(r2), h, ...look, rm: outline.flat().map(r2) });
      for (const b of [T, W12, W13, W14, S6]) { b.h = h; b.rm = 1; }
      done.push(`人民商场一整块（转角半径 ${RM_R} m，核心 ${Math.round(Math.abs(signedArea(CR)))} m²，清掉 ${gone} 栋）`);
    } else done.push(`人民商场：缺${[['太监弄 11', T], ['邵磨针巷 12', W12], ['邵磨针巷 13', W13], ['邵磨针巷 14', W14], ['北局 6', S6], ['东边步行道', walk]].filter(([, x]) => !x).map(([n]) => n).join('、')}`);
  }
  // 观前街's white shop with the tiled pent eave (ISSUES B233; 一级清单第 5 项; 照片 gq_commons_13 2024-10, next east of
  // 古吴轩书店 in _12 taken 14 s later; 古吴轩 OSM node 12052491228 lands just west of 山门巷 in the compact map). The table's
  // row 25 (x 296–425) is 无资料: the compact map squeezes those 129 m into some 24 m, so where in it is approximate — on the
  // north side between row 24's house and 山门巷. A two-storey body (glass shop floor, a band of cream stone, four big
  // windows) with a tiled pent eave and a set-back third storey under its own eave: guanqianTileShop.ts draws the front
  // and the top, the house is `g13`, no generated shop fronts (the renderer's own).
  {
    const q = nearestOn('观前街', 209, 118);
    if (q) {
      let ux = q.ux, uy = q.uy;
      if (ux < 0) { ux = -ux; uy = -uy; }
      // North side: w to the left of an eastward u.
      const wx = -uy, wy = ux, front = q.reach + 0.2;
      const at = (u, w) => [q.x + ux * u + wx * w, q.y + uy * u + wy * w];
      const others = outBuildings.filter((b) => !b.gone).map((b) => unflat(b.p)).filter((R) => R.some(([x, y]) => Math.hypot(x - q.x, y - q.y) < 40));
      const lane = nearestOn('山门巷', 216, 125);
      const clearOfLane = (R) => !lane || R.every(([x, y]) => (nearestOn('山门巷', x, y)?.d ?? 99) > 2.6);
      let got = null;
      for (const [u0, u1, D] of [[-6, 4.5, 9], [-5.5, 4, 9], [-5.5, 3.5, 8], [-5, 3, 8], [-4.5, 2.5, 7]]) {
        const R = [at(u0, front), at(u1, front), at(u1, front + D), at(u0, front + D)];
        if (others.some((O) => O.some((p) => pointInRing(p, R)) || R.some((p) => pointInRing(p, O))) || !clearOfLane(R)) continue;
        got = { R, u0, u1, D };
        break;
      }
      if (got) {
        let ring = got.R;
        if (signedArea(ring.flat()) < 0) ring = [...ring].reverse();
        const eaten = outHouses.filter((h) => !h.gone && Math.hypot(h[0] - q.x, h[1] - q.y) < 30).filter((h) => {
          const Q = unflat(boxRing(...h.slice(0, 5)));
          return Q.some((p) => pointInRing(p, ring)) || ring.some((p) => pointInRing(p, Q));
        });
        for (const h of eaten) h.gone = true;
        addBuilding({ p: ring.flat().map(r2), h: 8.4, s: STYLE.MODERN, civic: true, ns: 1, wt: 1, nw: 1, ww: 1, fl: 1, g13: 1 });
        done.push(`观前街白墙披檐店（${(got.u1 - got.u0).toFixed(1)} × ${got.D} m，离街中线 ${front.toFixed(1)} m，让掉补空小屋 ${eaten.length} 间）`);
      } else done.push('观前街白墙披檐店：摆不下');
    } else done.push('观前街白墙披檐店：没找到观前街');
  }
  log(`[mini] 商业背街 (B103): ${done.join('；')}`);
  lateYardWalls.push(...estateWalls);
  // Their names on the map and in the corner as one walks by (as the other landmarks' points of interest).
  for (const [name, k, at] of [['苏州图书馆', 'library', '苏州图书馆'], ['苏州市体育场', 'stadium', '苏州市体育场'], ['东吴大学旧址', 'monument', '林堂'], ['织造署旧址', 'monument', '振华堂'], ['苏州公园', 'park', null], ['定慧寺', 'attraction', '天王殿'], ['苏州吴宫泛太平洋酒店', 'hotel', '苏州吴宫泛太平洋酒店']]) {
    if (pois.some((q) => nameOf(q.n) === name)) continue;
    const b = at ? outBuildings.find((q) => q.civic && nameOf(q.n) === at) : null;
    const g = !at ? green.find((q) => nameOf(q.n) === name && q.k === 0) : null;
    const c = b ? ringCentre(b.p) : g ? ringCentre(g.p) : null;
    if (c) pois.push({ n: nameIndex(name), x: r1(c[0]), y: r1(c[1]), k });
  }
  // None of the trees on a street or its pavement.
  {
    const kept2 = [];
    for (let i = 0; i + 3 < civicTrees.length; i += 4) {
      const [x, y] = [civicTrees[i], civicTrees[i + 1]];
      let onStreet = false;
      for (const sg of fronts.near(x, y, 0)) if (closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.reach + 0.5) { onStreet = true; break; }
      if (!onStreet) kept2.push(...civicTrees.slice(i, i + 4));
    }
    stats.push(`树 ${kept2.length / 4} 棵（${(civicTrees.length - kept2.length) / 4} 棵在路上去掉）`);
    civicTrees.length = 0;
    civicTrees.push(...kept2);
  }
  log(`[mini] 补做的地标 (B60): ${stats.join('，')}`);
  return { };
}
