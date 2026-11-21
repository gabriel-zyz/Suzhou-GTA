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

export function fillGaps(soFar) {
  const { lap, bboxOf, outHouses, boxRing, frontage, frontageRows, rectRing, gardenWalls, lateYardWalls, estateWalls,
    warp, kept, nameOf, inTownNew, intrusion, overlaps, STYLE_OF, r3, r2, ROOF, addBuilding, done, lateWalls,
    templeLateWalls, nearestOn, frame, STREET_TOL, clearSite, keepReal, streetFrameAt, lawn, civicKeepOut, tree,
    civic, kaimingQuad, kaimingPark, civicTrees, rockeries, kaimingFix, warpFlat, addPlaza, ringCentre, placeBox,
    nameIndex, outBuildings, log, pois, green, fronts, stats } = soFar;
  lap('补空当及以后到商业背街收尾');
  // ----- 补空当 (ISSUES B119) -----
  // Frontage the panoramas and the satellite show built up to the pavement that came out empty in the cells swept so
  // far (no house fitted there, or a block was left out): [street (null: the nearest), real point on the empty
  // frontage, kinds]. Blocks along that side of the street, 25 m either way of the point, wherever one fits clear of
  // the streets, the houses, the walls and the lawns (scripts: the empty-frontage scan, ISSUES B119).
  const GAP_FILLS = [
    // C4: 曹家巷 old two-storey houses (#8), 东中市's south side shops and a walk-up (#3), 王天井巷 a white three-storey
    // block by the school's wall (#11).
    ['曹家巷', [-952, 636], ['oldrow']],
    ['东中市', [-923, 775], ['oldrow', 'walkup']],
    ['河沿下塘', [-658, 465], ['walkup', 'oldrow']],
    // C5: 西百花巷 old houses and a walk-up behind a lattice-windowed wall (#3), 斑竹巷's corner shop (#2), 景德路 a
    // four-storey block (#3).
    ['西百花巷', [-1052, 230], ['oldrow', 'walkup']],
    ['斑竹巷', [-640, 106], ['oldrow']],
    ['景德路', [-896, 88], ['walkup', 'store']],
    // C6: 养育巷's west side, a row of two-storey shops behind the parking strip (#4).
    ['养育巷', [-841, -167], ['shop']],
    // D4: 皮市街 four-storey shops (圆通, #7), 人民路's low shops under the trees (#8), 白塔西路's south side (#7).
    ['皮市街', [-15, 663], ['walkup', 'store']],
    ['人民路', [-408, 670], ['shop']],
    ['白塔西路', [-243, 911], ['oldrow']],
    // D6: the lane by 庆元坊, a four-storey block with garages (庆元坊 #3).
    [null, [-386, -258], ['walkup']],
    // E4: 雅园里 walk-ups (史家巷 #12), the lane off 旧学前 (#5), 临顿路's two-storey 仿古 shops (#4).
    ['雅园里', [157, 722], ['walkup']],
    [null, [237, 486], ['walkup', 'shop']],
    ['临顿路', [382, 822], ['arcade']],
    // E5: 珍珠弄 old four-storey blocks (#3), 第一天门's mall building (#1).
    ['珍珠弄', [237, 106], ['walkup', 'oldrow']],
    ['第一天门', [126, 5], ['store']],
    // E6: 前根子巷 at 五卅路 (五卅路 #1). F5: 临顿路's three-storey 仿古 shops (#3).
    ['前根子巷', [126, -334], ['walkup', 'shop']],
    ['临顿路', [530, 128], ['fanggu']],
    // Left after the first pass (the scan again): 王天井巷's two-storey shops (#4, 2022-09); 皮市街's four-storey shops
    // (#6); 祥符寺巷 where 詹氏花园's lawn was (#2); 大井巷's vivo block (#1); 调丰巷 (宫巷 #4); 临顿路's two-storey
    // 仿古 row (#7) and a three-storey block (#11), where its profiled row came out shifted; 嘉馀坊's south side, dark
    // timber 仿古 shops between the street and 怡园 all the way (#3, 2020-03).
    ['王天井巷', [-687, 695], ['oldrow', 'shop']],
    ['皮市街', [-26, 765], ['walkup', 'store']],
    ['祥符寺巷', [-32, 782], ['oldrow']],
    ['大井巷', [-220, -64], ['store', 'shop']],
    ['调丰巷', [141, -113], ['walkup']],
    ['调丰巷', [175, -108], ['walkup']],
    ['临顿路', [402, 705], ['arcade']],
    ['临顿路', [450, 529], ['walkup']],
    ['嘉馀坊', [-312, -149], ['loft']],
    ['嘉馀坊', [-349, -154], ['loft']],
    ['嘉馀坊', [-385, -159], ['loft']],
    // F6 (B120): 定慧寺巷's south side west of the garden, two-storey white 仿古 houses with lattice balconies over shops
    // (#5). (凤凰街's west side opposite it, shops under the camphors, #7, has no room: 甫桥下塘 runs 20 m behind.)
    ['定慧寺巷', [825, -356], ['arcade']],
    // E3 (B123): 谢衙前 #5, a shabby two-storey shop row on the south (福恒便利店) and one-storey whitewashed houses on the
    // north; 前庙巷 #3, one-storey shops under tiles by the walk-ups.
    ['谢衙前', [42, 1097], ['oldrow']],
    ['谢衙前', [46, 1118], ['oldhouse']],
    [null, [-22, 1256], ['oldrow']],
    // F3 (B128, the empty-frontage scan): the alley north from 东潘儒巷, white walls and one-storey houses with round
    // windows both sides (无名巷 #12); the alley by 后芳弄, a four-storey walk-up on the west and old walls on the east
    // (无名巷 #10); 狮林苑's south lane behind 白塔东路's walk-ups; 后芳弄's south side (#1); 白塔东路's south side by
    // 金刀桥巷 (#11) and across from the hotel (#5, one-storey old shops).
    [null, [603, 1450], ['oldhouse']],
    [null, [614, 1450], ['oldhouse']],
    [null, [654, 1379], ['oldrow']],
    [null, [666, 1379], ['oldhouse']],
    [null, [590, 1068], ['oldrow']],
    ['后芳弄', [640, 1336], ['oldrow']],
    ['白塔东路', [600, 1023], ['oldrow']],
    ['白塔东路', [850, 1076], ['oldrow']],
    // B3 (B132): 廖家巷's west side by 中街路, old white houses (2022-09 桃花坞大街 #10); 桃花桥路's east side by 韩衙庄, the
    // three-storey new 苏式 block of shops (#7); 桃花坞大街's south corner at 中街路, a two-storey white house with lattice
    // windows (#10). (B3 third re-sweep: the 廖家巷 ones one-storey and whitewashed, low behind the hoarding at the
    // corner, 桃花坞大街 2022-09 #11, not the dark timber house it was; the one south of 大营弄 is QUARTERS' now.)
    // (B3 fifth re-sweep, 桃花坞大街 2022-09 #11 looking 350°: behind the forecourt two-storey houses of clean white
    // under grey tiles, not dark timber nor one-storey.)
    // (桃花坞大街 second road re-sweep 11-07: the forecourt's one-storey houses and the two-storey ones behind are laid out
    // house by house now, SWEEP_BLOCKS' 桃花坞大街北前场后一层屋 and 北前场后白屋; this fill had put a two-storey house on the
    // forecourt itself, 2022-09 #11 looking 350°.)
    // (B3 现实表 11-08: 桃花桥路's fill by 韩衙庄 went, its table builds that side, sweep-plan 第 5 步.)
    // (B3 road re-sweep 11-07: 桃花坞大街's corner house is SWEEP_BLOCKS' now, a flat-roofed one with a lattice band.)      // B3 第四轮 (sweep-plan 第 5 步, 11-10): the unnamed lanes' empty frontage the panoramas show built up (empty-frontage
    // #8, #15, #20, #21, #25: two-storey whitewashed houses on the lane; 石幢弄 #17: one-storey houses with railed
    // yards). The two by 中街路 behind its hoardings stay empty (B132), and #6 (seen only from 桃花桥路) waits for a
    // nearer panorama.
    [null, [-1369, 1210], ['oldwhite2']],
    [null, [-1208, 1236], ['oldwhite2'], { eat: true }],
    [null, [-1420, 1299], ['oldwhite2'], { eat: true }],
    [null, [-1172, 1257], ['oldwhite2']],
    [null, [-1127, 988], ['oldwhite2']],
    ['石幢弄', [-1489, 1087], ['oldwhite1']],
    // D5 现实表重做 (sweep-plan 第 8 步, 11-10): empty-frontage #8 the block over the car-park ramp by 邵磨针巷, #21 a big
    // block's wall by 宜多宾巷, #10 富仁坊巷's shops under a block (罗莱家纺), #15 a row of open shops on 景德路's side
    // road. (#20, the mall's corner on 太监弄, the table's 无资料 stretch: no fill fits there, eat or not.)
    [null, [-16, 85], ['store']],
    [null, [-309, -35], ['store']],
    ['富仁坊巷', [-164, -116], ['walkup', 'store']],
    [null, [-527, 177], ['shop']],
    // D5 spot-check 11-10 (马医科 #1巷 looking 261°, 全景 2017-05): west of the lane north to 景德路 马医科 goes on between
    // two- and three-storey white houses, cars parked before them; the squeeze had left it open ground and sheds.
    ['马医科', [-525, 13], ['oldrow23'], { eat: true }],
    ['马医科', [-525, -3], ['oldrow23'], { eat: true }],
  ];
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
  // 美罗商城 at the north-east corner of 人民路 and 观前街 (全景 2015-07): a dark glass curtain wall all round, B105
  // (the user, 11-03: earlier "leave the malls" decisions no longer hold). The two commercial blocks nearest the real corner.
  {
    const [mx, my] = warp(-265, 200);
    const near = outBuildings.filter((b) => !b.gone && b.s === STYLE.COMMERCIAL && b.h >= 15 && Math.hypot(ringCentre(b.p)[0] - mx, ringCentre(b.p)[1] - my) < 45).sort((a, b) => Math.hypot(ringCentre(a.p)[0] - mx, ringCentre(a.p)[1] - my) - Math.hypot(ringCentre(b.p)[0] - mx, ringCentre(b.p)[1] - my)).slice(0, 2);
    for (const b of near) b.gw = 1;
    done.push(`美罗玻璃幕墙 ${near.length} 栋`);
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
