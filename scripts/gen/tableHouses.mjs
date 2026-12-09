// 现实表: each row's ground cleared and its houses built.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, FRONTAGE_TABLES, core, done, frontageFixtures, tableFrameAt, warp, frontageRows, log, wetGround,
//   halfBlock, tableDepth, rectRing, outBuildings, outHouses, rowT, clearSite, ours, CIVIC_LOOK, nameOf, shareIn,
//   yieldedNames, ringCentre, station, KEEP, boxRing, R9, TRIM_ROWS, TRIM_OPEN, hullShare, TRIM_FULL, trimStats,
//   TRIM_WALL, estateWalls, lateYardWalls, trimRing, TRIM_KEEP, TRIM_ACROSS, D2_CLEAR, r2, D2_CANDS, trimBox,
//   TRIM_ACROSS_HOUSE, intrusion, STREET_TOL, ringOnBridge, waterPolys, kept, keyOf, addPlaza, MOUTH_YARDS,
//   MOUTH_YARD_FRAME, r3, gardenFronts, shopDoors, forecourts, squeezedOut, boxOf, fronts, onTableBridge,
//   cornerTaken, addBuilding, byRow, forecourtsOn, STEPS_FLOOR, stepsFloored, onCourts, ROOF, fragKept, fragRows,
//   joinAtBend, TRIM_HOUSE_M2, soFar.forecourtYields
// Changes (what it changes itself; not what it hands to a function, nor a list's members): done, frontageFixtures,
//   frontageRows, tableDepth, rowT, ours, yieldedNames, R9, trimStats, D2_CLEAR, D2_CANDS, MOUTH_YARDS,
//   MOUTH_YARD_FRAME, gardenFronts, squeezedOut, cornerTaken, byRow, stepsFloored, onCourts, forecourtYields,
//   fragKept, fragRows, plazas (by addPlaza), outBuildings (by addBuilding)
// Gives: —
import { STYLE } from '../lib/streetscape.mjs';
import { BoxGrid, boxesApart, closestOnSegment, flatBox, hash01, orientedBox, pointInRing, r1, ringBox, ringsOverlap, signedArea, unflat } from '../lib/geometry.mjs';
import { backByWater, cornerHousesOn, rowDepth, roomOver, waterProfile, waterRoom, WATER_MIN_HOUSE, eaveBits, NO_DATA as FRONTAGE_NO_DATA, readFrontageTable, realStreet, SIDES as FRONTAGE_SIDES, rowAlong } from '../lib/frontageTable.mjs';
import { cellBox } from '../lib/sweepCells.mjs';

export function tableHouses(soFar) {
  const { lap, FRONTAGE_TABLES, core, done, frontageFixtures, tableFrameAt, warp, frontageRows, log, wetGround,
    halfBlock, tableDepth, rectRing, outBuildings, outHouses, rowT, clearSite, ours, CIVIC_LOOK, nameOf, shareIn,
    yieldedNames, ringCentre, station, KEEP, boxRing, R9, TRIM_ROWS, TRIM_OPEN, hullShare, TRIM_FULL, trimStats,
    TRIM_WALL, estateWalls, lateYardWalls, trimRing, TRIM_KEEP, TRIM_ACROSS, D2_CLEAR, r2, D2_CANDS, trimBox,
    TRIM_ACROSS_HOUSE, intrusion, STREET_TOL, ringOnBridge, waterPolys, kept, keyOf, addPlaza, MOUTH_YARDS,
    MOUTH_YARD_FRAME, r3, gardenFronts, shopDoors, forecourts, squeezedOut, boxOf, fronts, onTableBridge, cornerTaken,
    addBuilding, byRow, forecourtsOn, STEPS_FLOOR, stepsFloored, onCourts, ROOF, fragKept, fragRows, joinAtBend,
    TRIM_HOUSE_M2 } = soFar;
  lap('现实表照表清地盖楼');
  for (const [cell, road] of FRONTAGE_TABLES) {
    const { rows, fixtures, errors } = readFrontageTable(`docs/sweep/${cell}-${road}.tsv`);
    const real = realStreet(core, road, { box: cellBox(cell) });
    if (errors.length || !real) { done.push(`${cell}-${road} 现实表：${errors.join('；') || '现实地图里没有这条路'}`); continue; }
    for (const r of fixtures) frontageFixtures.push({ r, road, axis: FRONTAGE_SIDES[r.侧][0], side: FRONTAGE_SIDES[r.侧][1], realPoint: real.realPoint });
    const tally = {};
    let cur = null;
    const note = (k) => { tally[k] = (tally[k] ?? 0) + 1; if (cur) cur.why = k; };
    for (const r of rows) {
      cur = null;
      // (无资料: no panorama of today to build from, sweep-plan 第 3 步; the stretch is left as it is.)
      if (r.类 === FRONTAGE_NO_DATA) { note('无资料'); continue; }
      const [axis, side] = FRONTAGE_SIDES[r.侧], t0 = +r.x从, t1 = +r.x到;
      const F = tableFrameAt(road, ...real.realPoint(axis, side, (t0 + t1) / 2), rowAlong(warp, real.realPoint, axis, side, t0, t1));
      if (!F) { note('没有路'); continue; }
      let [u0, u1] = [t0, t1].map((t) => F.uw(...warp(...real.realPoint(axis, side, t)))[0]).sort((p, q) => p - q);
      const back = r.退后m === '' ? null : +r.退后m;
      const row = { r, road, F, u0, u1, back, axis, side, realPoint: real.realPoint };
      frontageRows.push(row);
      cur = row;
      if (r.类 === '政府') continue;
      // Two houses the table has wall to wall meet where the street bends too. Each row lies in its own straight
      // frame, its ends the table's points (14 m off the middle line) dropped onto the frame's kerb line: across a
      // bend the two rows' frames turn, and the one shared point lands apart on the outside of the bend (韩衙庄 南43、
      // 南44 by 16°: 2.3 m between the houses, which frontage-check's 「相接」 found, 11-11) and crossed on the
      // inside. Both ends go to the middle between the two.
      if (r.类 === '楼') for (const t of [t0, t1]) {
        const q = rows.find((x) => x !== r && x.侧 === r.侧 && x.类 === '楼' && [+x.x从, +x.x到].some((v) => Math.abs(v - t) <= 0.5) && Math.abs((+x.退后m || 0) - (back ?? 0)) < 2);
        const Fq = q && tableFrameAt(road, ...real.realPoint(axis, side, (+q.x从 + +q.x到) / 2), rowAlong(warp, real.realPoint, axis, side, +q.x从, +q.x到));
        if (!Fq) continue;
        const P = warp(...real.realPoint(axis, side, t)), ut = F.uw(...P)[0], mine = F.at(ut, F.w0), theirs = Fq.at(Fq.uw(...P)[0], Fq.w0);
        const apart = Math.hypot(mine[0] - theirs[0], mine[1] - theirs[1]);
        if ((process.env.FRONTAGE_DEBUG ?? '').split(',').includes(`${road}:${r.line}`)) log(`[mini] ${road}:${r.line} 接邻栋 t ${t} mine ${mine.map(r1)} theirs ${theirs.map(r1)} apart ${apart.toFixed(2)} u ${u0.toFixed(1)}..${u1.toFixed(1)}`);
        if (apart < 0.5 || apart > 4) continue;
        const um = F.uw((mine[0] + theirs[0]) / 2, (mine[1] + theirs[1]) / 2)[0];
        if (Math.abs(ut - u0) < Math.abs(ut - u1)) u0 = um; else u1 = um;
        note('拐弯处接上邻栋');
      }
      // The first row's ground: a 楼 row's to the back of its house, the others' as far back as frontage-check wants
      // nothing standing (退后m − 1, at least 3 m; 6 m without).
      // (A house set in a wall, its row between two wall rows on its side: the tables give walls no 退后m and SWEEP_FINDS
      // lays them 0.3 m in from the pavement's back, so the house stands in their line, not back behind a gap in them.
      // 桃花桥路 西35, a 瓦顶门头 cafe opening in the cloud wall, had stood 1.7 m behind it and out of sight, B3 spot-check
      // 11-10, ISSUES B141.)
      const mine = rows.filter((q) => q.侧 === r.侧), wi = mine.indexOf(r), WALLS = ['漏窗墙', '矮墙', '月洞门墙'];
      // (Only a house set back 3 m or less, which frontage-check's 退后 still takes at the wall's line (it wants the front
      // no more than 3 m before the table's): 潘儒巷 北7's one storey 6 m back behind its garden wall and 传芳巷 南16's
      // four 12 m back behind the moon-gate wall had stood on the wall line, «挡在前面», B149.)
      const inWall = r.类 === '楼' && back != null && back <= 3 && WALLS.includes(mine[wi - 1]?.类) && WALLS.includes(mine[wi + 1]?.类);
      const storeys = Math.max(1, +r.层数 || 1);
      // (A house keeps to its own street's half of the block, sweep-plan 第 5 步: the compact map's blocks are half the
      // real ones, and the table built first had reached over the middle, so the street behind could put no house.)
      const fullDepth = rowDepth(storeys, r.朝向 === '山墙朝街');
      // (Where the compact map has the water nearer behind than the row's 退后m and its house's depth, both shrink by
      // one ratio and the house stops short of the water: 悬桥巷 南45, 12 m back with the canal 11 m behind the
      // pavement, had stood in it, invariants.mjs 楼压水面; frontage-check reads the same, lib/frontageTable.mjs
      // backByWater, B147.)
      const wetProf = r.类 === '楼' ? waterProfile(F, u0, u1, (x, y) => !!wetGround.get(x, y)) : [];
      const wetRoom = waterRoom(wetProf), wetBest = Math.max(-Infinity, ...wetProf.map((q) => q[1]));
      const backW = backByWater(back, fullDepth, wetRoom);
      const front = F.w0 + Math.max(inWall ? Math.min(backW, 0.3) : backW ?? 0, 0.2);
      // (For «转角楼占了» after the rows are laid out, below at the map's end.)
      Object.assign(row, { cell, front, cu: [u0, u1] });
      const roomLeft = wetRoom - (front - F.w0);
      const hbRoom = halfBlock(F, road, u0, u1, front) - front;
      const depth = Math.min(fullDepth, Math.max(Math.min(3, roomLeft), hbRoom));
      if (r.类 === '楼' && (process.env.FRONTAGE_DEBUG ?? '').split(',').includes(`${road}:${r.line}`)) log(`[mini] ${road}:${r.line} 进深 fullDepth ${fullDepth} halfBlock−front ${hbRoom.toFixed(1)} roomLeft ${roomLeft.toFixed(1)} → depth ${depth.toFixed(1)}（front ${(front - F.w0).toFixed(1)} inWall ${inWall}）`);
      // (The depth the row may have, for frontage-check's 薄片楼 print, B156: not a house in a wall, nor one the water
      // behind holds back, nor a gatehouse, a lean-to, a walk, a pavilion or a house over the lane.)
      if (r.类 === '楼' && !inWall && !(roomLeft < fullDepth + 0.5) && !/门楼|披屋|廊|亭|过街楼/.test(r.说明 ?? '')) tableDepth[`${cell}-${road}:${r.line}`] = r1(depth);
      const reach = r.类 === '楼' ? front + depth + 0.5 : F.w0 + (back == null ? 6 : Math.max(back - 1, 3));
      const site = rectRing(F, u0 - 0.1, u1 + 0.1, F.w0 - 1, reach), S = unflat(site);
      // (A house whose box lies clear of the site's is skipped before its corners are tested, T69.)
      const siteBox = ringBox(S);
      // (丁2 ①, ISSUES B170: what stood here before this row cleared its ground, to trim back what only reaches in.)
      let rt = performance.now();
      const liveB = outBuildings.filter((q) => !q.gone), liveH = outHouses.filter((h) => !h.gone);
      rowT.live += performance.now() - rt; rt = performance.now(); rowT.rows++;
      let cleared = clearSite(site, (q) => ours.has(q));
      rowT.clear += performance.now() - rt;
      const goneFirst = new Set(liveB.filter((q) => q.gone));
      // (A named shop block put down by hand before the street had a table (placeBox: 太湖雪丝绸大厦, 吉买盛) gives way
      // where a 楼 row's ground covers a quarter of it or more, or it stands along half the row's front: the table is the panorama, and the hand-placed box, dark glass
      // or no shop, stood on the rows of three tables at 人民路/闾邱坊巷/祥符寺巷 and the rows could build nothing, D4.
      // Its name goes to the table's house that covers most of it, below.)
      // (So does an OSM public toilet (B64) the map set on the street's edge: where the table has a house there, the
      // panorama shows that house; the toilet had stood on 大新巷 东25 (a one-storey white house) and the row could
      // put nothing, E4.)
      const toilet = (q) => q.civic && !q.tr && (q.lm === CIVIC_LOOK.TOILET || q.lm === CIVIC_LOOK.TOILET_OLD);
      if (r.类 === '楼') for (const q of outBuildings) {
        if (q.gone || ours.has(q) || q.tr) continue;
        // (Any named block put down by hand in the town's own looks, not only a shop block: 金生文化艺术品广场's tiled hall,
        // laid along 牛角浜 before the street had a table, stood on 西7 (a five-storey white block of shops) though the
        // table has it south of the row, E4.)
        if (!toilet(q) && (q.lm || !q.civic || ![STYLE.COMMERCIAL, STYLE.TRADITIONAL, STYLE.MODERN].includes(q.s) || q.n == null)) continue;
        const Q = unflat(q.p);
        if (boxesApart(flatBox(q.p), siteBox)) continue;
        if (!(Q.some((pt) => pointInRing(pt, S)) || S.some((pt) => pointInRing(pt, Q)) || ringsOverlap(Q, S))) continue;
        // (Or it stands along half the row's front at least: the compact map's block there is shallow, and the row's
        // ground only 3 m deep took 18% of 太湖雪's box on 人民路 东13, D4.)
        let on = 0, of = 0;
        for (let u = u0; u <= u1; u += 0.5) { of++; if (pointInRing(F.at(u, front + 0.75), Q)) on++; }
        if ((process.env.FRONTAGE_DEBUG ?? '').split(',').includes(`${road}:${r.line}`)) log(`[mini] ${road}:${r.line} 压着 ${nameOf(q.n)} ${(shareIn(Q, S) * 100).toFixed(0)}%，前脸 ${on}/${of}`);
        if (shareIn(Q, S) < 0.25 && on < of / 2) continue;
        q.gone = true;
        if (q.n != null) yieldedNames.push({ n: q.n, Q });
        else note('公厕让给表里的楼');
        cleared++;
      }
      // (FRONTAGE_DEBUG=<road>:<line>: the ground cleared and every house and shed within 30 m with why it stays or goes:
      // 悬桥巷 58, 中张家巷 13 kept a house and a shed on their river-bank ground and logged no 「清 河岸」, r10 diag C 三.)
      if ((process.env.FRONTAGE_DEBUG ?? '').split(',').includes(`${road}:${r.line}`)) {
        const [scx, scy] = ringCentre(site), hit = (Q) => Q.some((pt) => pointInRing(pt, S)) || S.some((pt) => pointInRing(pt, Q)) || ringsOverlap(Q, S);
        log(`[mini] ${road}:${r.line} 清地 ${r.类} u ${u0.toFixed(1)}..${u1.toFixed(1)} w ${(F.w0 - 1).toFixed(1)}..${reach.toFixed(1)} S ${JSON.stringify(site.map(r1))}`);
        outBuildings.forEach((q, qi) => {
          const [qx, qy] = ringCentre(q.p);
          if (Math.hypot(qx - scx, qy - scy) > 30) return;
          log(`[mini] ${road}:${r.line}   楼 #${qi} (${r1(qx)},${r1(qy)}) gone ${!!q.gone} ours ${ours.has(q)} station ${q === station} keep ${KEEP.has(q.s)} lm ${q.lm ?? ''} n ${q.n ?? ''} tr ${q.tr ?? ''} s ${q.s} 压地 ${hit(unflat(q.p))}`);
        });
        outHouses.forEach((h, hi) => {
          if (Math.hypot(h[0] - scx, h[1] - scy) > 30) return;
          log(`[mini] ${road}:${r.line}   小屋 #${hi} (${r1(h[0])},${r1(h[1])}) gone ${!!h.gone} 压地 ${hit(unflat(boxRing(h[0], h[1], h[2], h[3], h[4])))}`);
        });
      }
      const goneHand = new Set(liveB.filter((q) => q.gone && !goneFirst.has(q)));
      for (const q of outBuildings) {
        if (q.gone || ours.has(q) || q === station || KEEP.has(q.s) || q.lm || q.n != null) continue;
        if (boxesApart(flatBox(q.p), siteBox)) continue;
        // (Crossed like a plus too, no corner of either inside the other: a quarter's 23 m block across 大成坊 西14's
        // 4 m deep site, which then stood in the way of the row's house, E5.)
        const Q = unflat(q.p);
        if (Q.some((pt) => pointInRing(pt, S)) || S.some((pt) => pointInRing(pt, Q)) || ringsOverlap(Q, S)) { q.gone = true; cleared++; }
      }
      for (const h of outHouses) {
        if (h.gone) continue;
        const hr = boxRing(h[0], h[1], h[2], h[3], h[4]);
        if (boxesApart(flatBox(hr), siteBox)) continue;
        const Q = unflat(hr);
        // (Crossed with no corner inside too, as the houses above and as frontage-check's 「不能有楼」 reads it: a shed
        // lying across 悬桥巷 58's and 中张家巷 13's river-bank ground, no corner in it, stayed, r9.)
        if (Q.some((pt) => pointInRing(pt, S)) || S.some((pt) => pointInRing(pt, Q)) || ringsOverlap(Q, S)) { if (!Q.some((pt) => pointInRing(pt, S)) && !S.some((pt) => pointInRing(pt, Q))) R9.shedsCleared++; h.gone = true; cleared++; }
      }
      // 丁2 ① (ISSUES B170): a 楼 row's or a wall row's ground is cleared only to make room for the table's house (or
      // to keep the first 6 m behind the wall free, as frontage-check's 「不能有楼」 reads it). A plain building or
      // infill house that only reaches into that ground is cut back to the ground's back edge (or its end beside the
      // row), keeping at least half of itself and 3 m across; one reaching in deeper still goes whole.
      // What it keeps is a part of what stood, so it comes on nothing new. The open rows (空地, 停车场, 围挡, 绿篱,
      // 巷口, 路口, 桥, 河岸) likewise: their ground stays open, what stands beyond it stays (TRIM_OPEN). (TRIM_ROWS=0: as before.)
      rt = performance.now();
      {
        const trimHere = TRIM_ROWS && (TRIM_OPEN || r.类 === '楼' || WALLS.includes(r.类));
        // (A mouth, a bridge or a bank goes on behind its row: a lane or drive leads in, water lies beyond. Only what
        // stands beside it is kept there, never the part behind, which would shut the mouth: D5 景德路:14's drive, t7.)
        const shutBehind = ['巷口', '路口', '桥', '河岸'].includes(r.类);
        const lo = u0 - 0.1 - 0.05, hi = u1 + 0.1 + 0.05, back = shutBehind ? Infinity : reach + 0.05;
        // (Nor where what is kept stands on a table's house already up, another row's or another street's: the trial
        // left 18 so, 桃花坞大街:67's infill house on its neighbour's, D5 观前街:42's block on its own. One a later
        // row's house comes on stays down when the kept parts come back, below.)
        const onTableHouse = (Q) => outBuildings.some((o) => o.tr && !o.gone && ringsOverlap(Q, unflat(o.p)) && shareIn(Q, unflat(o.p)) > 0);
        // (Nor hollow, nor with an old yard wall piece by it (TRIM_FULL, TRIM_WALL): the walls laid so far, the estates'.)
        const hollow = (Q) => hullShare(Q) < TRIM_FULL && ++trimStats.hollow > 0;
        const byWall = (Q) => {
          const xs = Q.map((p) => p[0]), ys = Q.map((p) => p[1]), x0 = Math.min(...xs) - TRIM_WALL, x1 = Math.max(...xs) + TRIM_WALL, y0 = Math.min(...ys) - TRIM_WALL, y1 = Math.max(...ys) + TRIM_WALL;
          for (const L of [estateWalls, lateYardWalls]) for (let i = 0; i + 3 < L.length; i += 4) {
            const [ax, ay, bx, by] = L.slice(i, i + 4);
            if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(ay, by) < y0 || Math.min(ay, by) > y1) continue;
            if (pointInRing([ax, ay], Q) || Q.some(([x, y]) => closestOnSegment(x, y, ax, ay, bx, by)[2] <= TRIM_WALL)) { trimStats.byWall++; return true; }
            for (let k = 0; k < Q.length; k++) { const [px, py] = Q[k], [qx, qy] = Q[(k + 1) % Q.length]; if (closestOnSegment(ax, ay, px, py, qx, qy)[2] <= TRIM_WALL || closestOnSegment(bx, by, px, py, qx, qy)[2] <= TRIM_WALL) { trimStats.byWall++; return true; } }
          }
          return false;
        };
        // (丁2c, ISSUES B170: what is kept stays down (gone) while the tables' rows are laid out, so every table's house
        // goes up as it did before 丁2 — 2b's kept parts, back up at once, had been stepped round by later rows' houses,
        // which their own later houses then took away again: 仓街:34 54.7 → 21.3 m², 甫桥下塘:25, 凤凰街:12 1 m wide.
        // It comes back after the last row (D2_CANDS, below), where it stands on no house and before no street face of
        // a table's house. A kept part a later row's ground reaches is cut again by that row, as if it stood.)
        const hitsS = (Q) => Q.some((pt) => pointInRing(pt, S)) || S.some((pt) => pointInRing(pt, Q)) || ringsOverlap(Q, S);
        const sx = S.map((p) => p[0]), sy = S.map((p) => p[1]), sb = [Math.min(...sx), Math.min(...sy), Math.max(...sx), Math.max(...sy)];
        const nearS = (xs, ys) => !(Math.max(...xs) < sb[0] || Math.min(...xs) > sb[2] || Math.max(...ys) < sb[1] || Math.min(...ys) > sb[3]);
        const cutB = (q, how) => {
          const P = unflat(q.p), a0 = Math.abs(signedArea(P)), t = trimRing(F, P, lo, hi, back);
          // (Half of what first stood, not of what an earlier row's cut left: one block cut by several rows kept 3%.)
          const ok = t && t.area >= TRIM_KEEP * (q.d2a0 ?? a0) && t.across >= TRIM_ACROSS && !onTableHouse(t.ring) && !hollow(t.ring) && !byWall(t.ring);
          const rec = D2_CLEAR && { k: 'b', cls: r.类, at: `${cell}-${road}:${r.line}`, p: q.p.slice(), area: r1(a0), kept: t ? r1(t.area) : 0, across: t ? r1(t.across) : 0, side: t?.side ?? '', how, s: q.s, h: q.h, site, cut: 0 };
          if (trimHere && ok) {
            q.d2a0 ??= a0;
            q.p = t.ring.flat().map(r2);
            if (q.g) { const o = orientedBox(t.ring); q.g = [r1(o.cx), r1(o.cy), Math.round(o.ang * 1000) / 1000, r2(o.hl), r2(o.hw), ...q.g.slice(5)]; }
            D2_CANDS.b.add(q);
            trimStats.b++;
            if (rec) { rec.cut = 1; rec.np = q.p.slice(); }
          } else {
            D2_CANDS.b.delete(q);
            if (trimHere) trimStats.bGone++;
          }
          if (rec) D2_CLEAR.push(rec);
        };
        const cutH = (h) => {
          const t = trimBox(F, h, lo, hi, back);
          const ok = t && t.keep * h[3] * h[4] >= TRIM_KEEP * (h.d2a0 ?? h[3] * h[4]) && t.across >= TRIM_ACROSS_HOUSE && !onTableHouse(unflat(boxRing(t.cx, t.cy, h[2], t.hl, t.hw)));
          const rec = D2_CLEAR && { k: 'h', cls: r.类, at: `${cell}-${road}:${r.line}`, p: boxRing(h[0], h[1], h[2], h[3], h[4]).map(r2), area: r1(4 * h[3] * h[4]), kept: t ? r1(t.keep * 4 * h[3] * h[4]) : 0, across: t ? r1(t.across) : 0, side: t?.side ?? '', how: '', site, cut: 0 };
          if (trimHere && ok) {
            h.d2a0 ??= h[3] * h[4];
            h[0] = r2(t.cx); h[1] = r2(t.cy); h[3] = r2(t.hl); h[4] = r2(t.hw);
            D2_CANDS.h.add(h);
            trimStats.h++;
            if (rec) { rec.cut = 1; rec.np = boxRing(h[0], h[1], h[2], h[3], h[4]).map(r2); }
          } else {
            D2_CANDS.h.delete(h);
            if (trimHere) trimStats.hGone++;
          }
          if (rec) D2_CLEAR.push(rec);
        };
        // Kept by an earlier row, reached by this one's ground: cut again (or dropped).
        for (const q of [...D2_CANDS.b]) { const xs = [], ys = []; for (let k = 0; k < q.p.length; k += 2) { xs.push(q.p[k]); ys.push(q.p[k + 1]); } if (nearS(xs, ys) && hitsS(unflat(q.p))) { trimStats.again++; cutB(q, '再裁'); } }
        for (const h of [...D2_CANDS.h]) { const Q = unflat(boxRing(h[0], h[1], h[2], h[3], h[4])); if (nearS(Q.map((p) => p[0]), Q.map((p) => p[1])) && hitsS(Q)) { trimStats.again++; cutH(h); } }
        // What this row's clearing took.
        for (const q of liveB) if (q.gone && !goneHand.has(q)) cutB(q, goneFirst.has(q) ? '中心' : '压到');
        for (const h of liveH) if (h.gone) cutH(h);
      }
      rowT.trim += performance.now() - rt;
      if (cleared) note(`清 ${r.类}`);
      // (A row with no house, no 退后m (a wall, a hedge, open ground): nothing stands in its first 6 m. A landmark the
      // map put down from its OSM outline whose front comes inside that ground moves straight back off it, whole, up
      // to 4 m, where it meets no street, bridge, water nor other house: the compact map's block squeezes the yard
      // behind the wall, and 天主堂 stood 3.5 m behind 大新巷's iron fence, E4.)
      if (r.类 !== '楼' && r.类 !== '巷口' && r.类 !== '路口' && back == null) for (const q of outBuildings) {
        if (q.gone || ours.has(q) || q.tr || !(q.civic || q.lm != null) || q === station || KEEP.has(q.s)) continue;
        const Q = unflat(q.p);
        if (!(Q.some((pt) => pointInRing(pt, S)) || S.some((pt) => pointInRing(pt, Q)) || ringsOverlap(Q, S))) continue;
        const UW = Q.map((pt) => F.uw(...pt)), on = UW.filter(([u]) => u > u0 - 0.1 && u < u1 + 0.1);
        // (Only one standing mostly along this row, half its width or more: not a neighbouring row's own house the
        // ground just reaches, 定慧寺's 不二法门 by its wall.)
        const bu0 = Math.min(...UW.map(([u]) => u)), bu1 = Math.max(...UW.map(([u]) => u));
        if (Math.min(bu1, u1) - Math.max(bu0, u0) < 0.5 * (bu1 - bu0)) continue;
        const wMin = Math.min(...(on.length ? on : UW).map(([, w]) => w)), d = r2(reach - wMin + 0.1);
        if (!(d > 0 && d <= 4)) continue;
        const [ox, oy] = F.at(0, 0), [nx, ny] = F.at(0, 1), dx = (nx - ox) * d, dy = (ny - oy) * d;
        const ring = q.p.map((v, i) => r2(v + (i % 2 ? dy : dx))), R = unflat(ring);
        const hit = intrusion(ring).d > STREET_TOL || ringOnBridge(ring) || R.some((pt) => waterPolys.some((w) => pointInRing(pt, unflat(w.p))))
          || outBuildings.some((o) => o !== q && !o.gone && ringsOverlap(R, unflat(o.p)));
        if ((process.env.FRONTAGE_DEBUG ?? '').split(',').includes(`${road}:${r.line}`)) log(`[mini] ${road}:${r.line} 往后挪 ${nameOf(q.n) || q.lm} ${d} m：${hit ? '挪不了' : '挪了'}`);
        if (hit) continue;
        q.p = ring;
        if (q.g) q.g = [r1(q.g[0] + dx), r1(q.g[1] + dy), ...q.g.slice(2)];
        for (const h of outHouses) if (!h.gone && pointInRing([h[0], h[1]], R)) h.gone = true;
        note(`${nameOf(q.n) || '地标'}往后挪`);
      }
      // (B152: a wall row's landmark halls stand behind the wall, as the panorama has them — 狮子林's 门厅 and 云林逸韵
      // behind its 5 m white wall on 园林路, their eaves at the wall's tiles: the part of one reaching nearer the
      // street than 1.1 m behind the pavement's back is cut off, the wall (SWEEP_FINDS' lowwall, 0.6 m in) in front
      // of it. Not a pagoda, nor a church (its front edge is counted, lmf). Too thin left, it goes.)
      if ((r.类 === '矮墙' || r.类 === '漏窗墙') && back == null) {
        const HALLS = [STYLE.TEMPLE, STYLE.GARDEN, STYLE.PAVILION, STYLE.MUSEUM, STYLE.CIVIC], cutW = F.w0 + 1.1;
        for (const q of outBuildings) {
          if (q.gone || ours.has(q) || q.tr || q === station || !HALLS.includes(q.s) || q.pg || q.lmf != null) continue;
          const Q = unflat(q.p);
          if (!(Q.some((pt) => pointInRing(pt, S)) || S.some((pt) => pointInRing(pt, Q)) || ringsOverlap(Q, S))) continue;
          const UW = Q.map((pt) => F.uw(...pt));
          const bu0 = Math.min(...UW.map(([u]) => u)), bu1 = Math.max(...UW.map(([u]) => u));
          if (Math.min(bu1, u1) - Math.max(bu0, u0) < 0.5 || Math.min(...UW.map(([, w]) => w)) >= cutW - 0.05) continue;
          const out = [];
          for (let i = 0; i < UW.length; i++) {
            const [ua, wa] = UW[i], [ub, wb] = UW[(i + 1) % UW.length];
            if (wa >= cutW) out.push(F.at(ua, wa));
            if ((wa >= cutW) !== (wb >= cutW)) { const t = (cutW - wa) / (wb - wa); out.push(F.at(ua + (ub - ua) * t, cutW)); }
          }
          if (out.length < 3 || Math.max(...UW.map(([, w]) => w)) - cutW < 2.5) { q.gone = true; note(`${nameOf(q.n) || '地标'}在墙线上，太薄不留`); continue; }
          q.p = out.flat().map(r2);
          if (q.g) { const o = orientedBox(out); q.g = [r1(o.cx), r1(o.cy), Math.round(o.ang * 1000) / 1000, r2(o.hl), r2(o.hw), ...q.g.slice(5)]; }
          note(`${nameOf(q.n) || '地标'}退到墙后`);
        }
      }
      if ((process.env.FRONTAGE_DEBUG ?? '').split(',').includes(`${road}:${r.line}`)) for (const q of outBuildings) if (!q.gone && ringsOverlap(S, unflat(q.p))) log(`[mini] ${road}:${r.line} 地上还有${JSON.stringify({ c: ringCentre(q.p).map(r1), s: q.s, h: q.h, civic: q.civic, lm: q.lm, n: q.n, tr: q.tr, ours: ours.has(q), keep: KEEP.has(q.s) })}`);
      if (r.类 === '巷口' || r.类 === '路口') {
        // A lane's mouth the compact map has no road for: a yard of its paving (stone or tiles, else concrete).
        // (A 路口 too, asphalt unless the 说明 has it paved: 马医科's lane south to 庆元坊, brick, which the compact map
        // has some metres off, D5.)
        const yard = rectRing(F, u0 + 0.05, u1 - 0.05, F.w0 - 0.2, F.w0 + 8), Y = unflat(yard);
        // (Along each way every half metre: a lane's end that just reaches into a yard a
        // metre deep had slipped between five points along a 12 m segment, 社坛巷 at 青州观前, E5.)
        // (A way or a piece of one whose box lies clear of the yard's is skipped, T69.)
        const yBox = ringBox(Y);
        const crossed = kept.some((q) => keyOf(q) !== road && !q.u && !boxesApart(flatBox(q.p), yBox) && unflat(q.p).some((pt, i, P) => {
          if (i + 1 >= P.length) return false;
          if (boxesApart([Math.min(pt[0], P[i + 1][0]), Math.min(pt[1], P[i + 1][1]), Math.max(pt[0], P[i + 1][0]), Math.max(pt[1], P[i + 1][1])], yBox)) return false;
          const n = Math.max(4, Math.ceil(Math.hypot(P[i + 1][0] - pt[0], P[i + 1][1] - pt[1]) / 0.5));
          for (let k = 0; k <= n; k++) if (pointInRing([pt[0] + ((P[i + 1][0] - pt[0]) * k) / n, pt[1] + ((P[i + 1][1] - pt[1]) * k) / n], Y)) return true;
          return false;
        }));
        // (Nor a sliver of a mouth under a metre and a half that another street's carriageway runs along: 社坛巷's
        // own mouth at 青州观前 came out 0.3 m wide lying along the lane, its middle line just outside, E5.)
        const along = u1 - u0 < 1.5 && kept.some((q) => keyOf(q) !== road && !q.u && q.k <= 3 && Y.some((pt) => { for (let i = 0; i + 3 < q.p.length; i += 2) if (closestOnSegment(...pt, ...q.p.slice(i, i + 4))[2] < q.w / 2) return true; return false; }));
        if (!crossed && !along) {
          const pl = { p: signedArea(Y) > 0 ? yard : Y.reverse().flat(), ...(/石板|地砖|铺砖|石/.test(r.说明) ? { pv: 1 } : r.类 === '路口' ? { as: 1 } : {}) };
          addPlaza(pl);
          MOUTH_YARDS.add(pl);
          MOUTH_YARD_FRAME.set(pl, F);
          note(`${r.类}铺地`);
        }
        continue;
      }
      if (r.类 !== '楼') continue;
      // (A garden's hall whose back wall is the street front, 狮子林's 暗香疏影楼, 五松园, 指柏轩 on 潘儒巷 (全景 2017-05
      // h167, B152): from the street a white house wall under its eaves with small windows, two storeys of wall where the
      // table has two, not the garden's timber lattice; the garden side keeps its lattice.)
      // (Its ridge turned to the row's 朝向 where the hall is near square or the table says so; it then stands in the
      // row's way as a landmark does, civic, and a row it mostly covers builds nothing more.)
      // (Only where the row shows no door to it, 住家 or 围墙: a hall opening on the street, 评弹博物馆's on 中张家巷, is its
      // lattice front, gen 1.)
      const hallRings = [];
      if (/^白/.test(r.墙) && ['住家', '围墙'].includes(r.沿街)) {
        const cover = new Set();
        for (const q of outBuildings) {
          if (q.gone || q.s !== STYLE.GARDEN || q.tr) continue;
          const Q = unflat(q.p);
          let on = 0, of = 0;
          for (let u = u0; u <= u1; u += 0.5) { of++; if ([0.75, 2].some((w) => pointInRing(F.at(u, F.w0 + w), Q))) { on++; cover.add(u); } }
          if (!on || on < Math.min(of / 4, 6)) continue;
          q.wt = 1; q.ww = 1; q.civic = true;
          hallRings.push(Q);
          if (r.墙 === '白旧') q.od = 1; else if (r.墙 === '白新') q.nw = 1;
          if (r.沿街 === '围墙') q.bw = 1;
          const tall = r1(3.6 + 3 * (storeys - 1));
          if (q.h < tall) q.h = tall;
          if (q.g && r.屋顶 === '坡' && r.朝向) {
            const along = Math.abs(Math.cos(q.g[2] - F.ang)) > 0.7, want = r.朝向 === '檐口顺街';
            if (along !== want) q.g = [q.g[0], q.g[1], r3(q.g[2] + Math.PI / 2), q.g[4], q.g[3], ...q.g.slice(5)];
          }
          gardenFronts.push(`${cell}-${road}:${r.line} ${nameOf(q.n) || '园林厅堂'}`);
          note(`${nameOf(q.n) || '园林厅堂'}临街一面照表画白墙`);
        }
        if (cover.size >= (Math.floor((u1 - u0) / 0.5) + 1) * 0.6) { note('园林厅堂就是这行的楼'); continue; }
      }
      // (A row whose wall is a landmark's word, 黄 a temple's, 粉 a church's, 木 a garden hall's: that landmark is the row's
      // house; no plain white house is put up for it, B152.)
      if (['黄', '粉', '木'].includes(r.墙)) { note(`墙${r.墙}的行不另盖楼`); continue; }
      // (No room for a house before the water at all: none, B147.)
      if (r.类 === '楼' && wetBest - (front - F.w0) < WATER_MIN_HOUSE) { note('离水太近，不盖'); done.push(`${cell}-${road} 现实表第 ${r.line} 行离水最多只剩 ${Math.max(0, wetBest).toFixed(1)} m，不盖楼`); continue; }
      // (Squeezed under 1.5 m by the compact map, its house would stand in another table's shop doorway or before a
      // set-back house's front: nothing built. Its sliver had stood 0.2 m before 永定寺弄 东20's and 社坛巷 东11's only
      // shop slots and shut them, r9. frontage-check takes the row as squeezed out, m.squeezedOut.)
      if (u1 - u0 < 1.5) {
        const H = unflat(rectRing(F, u0, u1, front, front + depth)), other = (k) => !k.startsWith(`${cell}:${road}:`);
        const hit = [...shopDoors.filter((d) => other(d.key)), ...forecourts.filter((c) => other(c.key)).map((c) => ({ key: c.key, S: c.S }))].find((d) => ringsOverlap(H, d.S));
        if (hit) { note('挤没了不盖'); squeezedOut.push(`${cell}-${road}:${r.line}`); R9.squeezedSkip++; log(`[mini] ${cell}-${road} 第 ${r.line} 行缩小版只有 ${(u1 - u0).toFixed(1)} m，盖了会挡 ${hit.key} 的门，挤没了不盖`); continue; }
      }
      // The house: style and walls, what its front does, its height.
      // (玻璃: a glass curtain wall over a tiled walk-up's frame, b.gw; 因果巷's corner block, D5 spot-check 11-10.)
      // (石材米/石材灰/石材红, 金属板: a block clad all round, b.sc / b.mp, its storeys a mall's 4 m, B143.)
      const stone = { 石材米: 1, 石材灰: 2, 石材红: 3 }[r.墙], clad = !!stone || r.墙 === '金属板';
      const tiles = r.墙 === '瓷砖' || r.墙 === '玻璃' || clad;
      const extra = tiles ? { s: STYLE.MODERN, ti: 1, ...(r.墙 === '玻璃' ? { gw: 1 } : {}), ...(stone ? { sc: stone } : {}), ...(r.墙 === '金属板' ? { mp: 1 } : {}) } : r.墙 === '清水砖' ? { s: STYLE.TRADITIONAL, bk: 1, ww: 1 } : { s: STYLE.TRADITIONAL, wt: 1, ww: 1 };
      if (r.墙 === '白新') extra.nw = 1;
      // (Grey tiled pent eaves on its street fronts, 现实表 檐: ev, B144.)
      if (r.檐 && eaveBits(r.檐)) extra.ev = eaveBits(r.檐);
      // (说明「一楼白方柱廊」: square white columns along its ground floor under the tiled eave, b.ac, buildings.ts; E5 太监弄
      // 支弄 西/东 143–204, the user 12-08「照表改白方柱」, B244 第三批. Not the faces another street's table gives it, b.fw.)
      if (/一楼白方柱廊/.test(r.说明 ?? '')) extra.ac = 1;
      if (r.墙 === '白旧') extra.od = 1;
      // (Bare cement render, and a street wall without doors or windows: B3 spot-check 11-10.)
      if (r.墙 === '水泥') { delete extra.wt; delete extra.ww; extra.cm = 1; }
      // (围墙 with the house 2 m or more back: the wall stands at the pavement, SWEEP_FINDS' lowwall below, and the house
      // behind shows its windows over it; 乔司空巷's walk-up behind a block wall, D5 spot-check 11-10.)
      if (r.沿街 === '围墙' && !(back >= 2)) extra.bw = 1;
      if (r.沿街 === '店开') { extra.so = 1; if (tiles) extra.op = 1; }
      else if (r.沿街 === '卷帘关') extra.cl = 1;
      else if (r.沿街 === '车库卷帘') { extra.cl = 1; extra.sh = 1; }
      // (空关 boarded up as a derelict old house, b.vc, only with old walls: the tables write 空关 for new 苏式 rows
      // nobody has moved into yet and empty glass shop floors too, 桃花桥路 东25, 大营弄 北10–14, whose windows the
      // bricked-up facade took away, B3 spot-check 11-10 evening. Those keep plain windows and no shop, ns.)
      else if (r.沿街 === '空关' && r.墙 === '白旧') extra.vc = 1;
      if (r.屋顶 === '平' && tiles) extra.fl = 1;
      const h = clad ? r1(4.5 + 4 * (storeys - 1) + hash01(r.line * 13 + t0) * 0.4 - 0.1) : r1(3.6 + 3 * (storeys - 1) + hash01(r.line * 13 + t0) * 0.4 - 0.1);
      // A long row of houses turned gable-on to the street is several houses.
      const len = u1 - u0, gableOn = r.朝向 === '山墙朝街' && r.屋顶 === '坡';
      // (Split by the house's own depth, not what the block leaves it: else a row cut to 3 m came out 2 m wide houses, too
      // narrow for a shop front.)
      // (The row in pieces where a road crosses its front or a house another row built first stands on it: a lane's
      // mouth the compact map has across it, a corner where the street the row runs to begins, sweep-plan 第 5 步. Each
      // free stretch of 2.5 m or more gets its houses.)
      // (Over the house's whole depth: a road can come in from behind, 前新街's end at 廖家巷.)
      const across = [0.5, 1.5, 2.5, depth / 2, depth - 0.5].map((w) => front + w);
      // (Other rows' houses: those whose box reaches the row's ground, once.)
      const ground = unflat(rectRing(F, u0 - 1, u1 + 1, front, front + depth + 1));
      const gx0 = Math.min(...ground.map((q) => q[0])), gx1 = Math.max(...ground.map((q) => q[0])), gy0 = Math.min(...ground.map((q) => q[1])), gy1 = Math.max(...ground.map((q) => q[1]));
      const othersHere = [...ours].filter((q) => { if (!q.tr || q.gone || q.tr === `${road}:${r.line}`) return false; const bb = boxOf(q); return bb[0] <= gx1 && bb[2] >= gx0 && bb[1] <= gy1 && bb[3] >= gy0; }).map((q) => Object.assign(unflat(q.p), { same: q.tc === cell && q.tr.startsWith(`${road}:`) }));
      // (A row of the same table's house reaching only 0.8 m or less in past one of the row's ends, at any depth — its
      // gable slanting in behind, the frames of two rows a few degrees apart: the row's end gives way to it, as before
      // B152, and the house keeps its depth. Cut shallower instead, 桃花坞大街 南49 came out 3.5 m (HEAD 7.1) and six
      // more under 4 m, B156 r8 → r9.)
      for (const Q of othersHere) {
        if (!Q.same) continue;
        let lo = Infinity, hi = -Infinity;
        for (let u = u0 - 1; u <= u1 + 1 + 1e-6; u += 0.1) if (across.some((w) => pointInRing(F.at(u, w), Q))) { lo = Math.min(lo, u); hi = Math.max(hi, u); }
        if (hi > u0 && hi <= u0 + 0.8 && lo < u1) Q.edge = true;
        else if (lo < u1 && lo >= u1 - 0.8 && hi > u0) Q.edge = true;
        if (Q.edge) R9.edgeYields++;
      }
      const blockedAt = (u) => across.some((w) => {
        const [x, y] = F.at(u, w);
        return [...fronts.near(x, y, 0)].some((sg) => nameOf(sg.r.n) !== road && closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.reach);
      }) || across.some((w) => onTableBridge(...F.at(u, w)))
        // (A row of the same table's house only where it stands in the house's first 2.5 m: one deeper behind leaves the
        // row whole and the fit below makes the house shallower, down to 2 m, to keep off it. Where the compact map
        // squeezes 敬文里's corner, 南36's house 7 m behind 西50's front cut 西50 to 45% of its row, B152. Other tables'
        // houses over the whole depth as before: let through, corner houses ran on over the cross street's rows, gen 3.)
        || othersHere.some((Q) => across.some((w) => (!Q.same || Q.edge || w <= front + 2.5) && pointInRing(F.at(u, w), Q)))
        // (And the garden halls standing on the row above: its houses fill the gaps between them, 潘儒巷 31, gen 1.)
        || hallRings.some((Q) => across.some((w) => pointInRing(F.at(u, w), Q)));
      const pieces = [];
      {
        let at = null;
        for (let u = u0; u <= u1 + 1e-6; u += 0.25) {
          const free = u < u1 - 1e-6 && !blockedAt(u);
          if (free && at == null) at = u;
          if (!free && at != null) { if (u - at >= 2.5 || (at <= u0 + 1e-6 && u >= u1 - 1e-6)) pieces.push([at, Math.min(u, u1)]); at = null; }
        }
        // (A free stretch running on to the row's end: the quarter-metre steps can stop short of u1 and never close it.
        // 沙皮巷 北7's 10 m east of 桑叶弄's corner house went unbuilt, D4.)
        if (at != null && (u1 - at >= 2.5 || at <= u0 + 1e-6)) pieces.push([at, u1]);
        if (!pieces.length && !blockedAt((u0 + u1) / 2)) pieces.push([u0, u1]);
      }
      const parts = [];
      for (const [p0, p1] of pieces) {
        const L = p1 - p0, n = gableOn && L > fullDepth * 1.15 ? Math.round(L / (fullDepth * 0.85)) : 1;
        for (let k = 0; k < n; k++) parts.push([p0 + (L * k) / n + 0.02, p0 + (L * (k + 1)) / n - 0.02]);
      }
      // (FRONTAGE_DEBUG=<road>:<line>[,…]: how those rows were cut and laid out.)
      const debugRow = (process.env.FRONTAGE_DEBUG ?? '').split(',').includes(`${road}:${r.line}`);
      // (Nothing free: the whole row anyway, unless another table's corner house stands on it, which frontage-check then
      // takes for the row's house; built over it, the two overlapped and neither kept its shop front, D5 观前街 at
      // 施相公弄, 磨坊里 at 景德路.)
      if (!parts.length) {
        // (A free strip under 2.5 m but 1.8 m or more at an end of the row where the row before or after's own house
        // stands, the rest of the row another table's corner house: the strip is this row's house, between the two —
        // left to the corner house, a 2 m gap stood open between it and the next row's house, 西北街 北34 by 公管弄,
        // B156 r8. Not under 1.8 m: 干将西路 北18's 1.3 m strip was not built and the row lost «转角楼占了», gen 1.)
        const runs = [];
        { let at = null; for (let u = u0; u <= u1 + 1e-6; u += 0.25) { const free = u < u1 - 1e-6 && !blockedAt(u); if (free && at == null) at = u; if (!free && at != null) { runs.push([at, Math.min(u, u1)]); at = null; } } if (at != null) runs.push([at, u1]); }
        const neighbourAt = (u) => [...ours].some((q) => q.tr && q.tr !== `${road}:${r.line}` && q.tr.startsWith(`${road}:`) && q.tc === cell && !q.gone && pointInRing(F.at(u, front + 1), unflat(q.p)));
        const strip = runs.find(([a, b]) => b - a >= 1.8 && ((a <= u0 + 0.3 && neighbourAt(u0 - 0.4)) || (b >= u1 - 0.3 && neighbourAt(u1 + 0.4))));
        if (strip) { parts.push([strip[0] + 0.02, strip[1] - 0.02]); log(`[mini] ${road}:${r.line} 转角楼和邻行的楼之间 ${(strip[1] - strip[0]).toFixed(1)} m 窄条盖这行的楼（B156 r8）`); }
      }
      if (!parts.length) {
        // (Over the row's middle, where frontage-check looks for it — the row's length less 1.5 m or a quarter at each
        // end: a corner house only touching an end of 落瓜桥下塘 西19 was taken for its house, and the check found none, E5.)
        // (And in its first metre and a half: one standing behind left it for the check to find none.)
        // (lib/frontageTable.mjs cornerHousesOn: frontage-check asks the same of a row with no house of its own, B150.)
        if (cornerHousesOn(F, u0, u1, front, [...ours].filter((q) => q.tr && (!q.tr.startsWith(`${road}:`) || q.tc !== cell)).map((q) => q.p)).length) { note('转角楼占了'); cornerTaken.push(`${cell}-${road}:${r.line}`); if (debugRow) log(`[mini] ${road}:${r.line} 别的表的转角楼占了`); continue; }
        parts.push([u0 + 0.02, u1 - 0.02]);
      }
      if (debugRow) for (let u = u0; u <= u1; u += 2) log(`[mini] ${road}:${r.line} u ${u.toFixed(1)} front ${front.toFixed(1)} depth ${depth.toFixed(1)}：${across.map((w) => { const [x, y] = F.at(u, w); const rd = [...fronts.near(x, y, 0)].find((sg) => nameOf(sg.r.n) !== road && closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.reach); return rd ? `路${nameOf(rd.r.n) || '无名'}` : onTableBridge(x, y) ? '桥' : othersHere.some((Q) => pointInRing([x, y], Q)) ? '楼' : '.'; }).join('')}`);
      if (debugRow) log(`[mini] ${road}:${r.line} u ${u0.toFixed(1)}..${u1.toFixed(1)} 段 ${JSON.stringify(pieces.map((q) => q.map((v) => +v.toFixed(1))))} 份 ${parts.length}；挡的：${[...ours].filter((q) => q.tr && q.tr !== `${road}:${r.line}` && across.some((w) => { for (let u = u0; u <= u1; u += 1) if (pointInRing(F.at(u, w), unflat(q.p))) return true; return false; })).map((q) => `${q.tr}${q.gone ? '(gone)' : ''}`).join(' ')}`);
      // (Off the stretches where the water comes so near behind the pavement that no house fits — a canal slanting in
      // over more of the row than the end cuts below take off: 悬桥巷 南60's 6 m, 北仓街 东11's 9 m, B147.)
      const dryNeed = front - F.w0 + Math.min(2, depth);
      const dryParts = !wetProf.some((q) => q[1] < dryNeed) ? parts : parts.flatMap(([a, b]) => {
        const out = [], half = wetProf.length > 1 ? (wetProf[1][0] - wetProf[0][0]) / 2 : 0;
        let start = null;
        for (const [u, room] of wetProf) {
          if (u < a - half || u > b + half) continue;
          if (room >= dryNeed) { if (start == null) start = Math.max(a, u - half); }
          else if (start != null) { out.push([start, Math.min(b, u - half)]); start = null; }
        }
        if (start != null) out.push([start, b]);
        return out.filter(([p, q]) => q - p >= 1.5);
      });
      if (debugRow && dryParts !== parts) log(`[mini] ${road}:${r.line} 离水够的段 ${JSON.stringify(dryParts.map((q) => q.map((v) => +v.toFixed(1))))}`);
      // (A row cut into pieces whose house in one of them comes out under 2.5 m — a road's corner or the tries' end cuts
      // leaving a sliver — while the others already cover more than half the row: the sliver is not built. Too short for
      // a shop front or a door, it stood as a blank box in a row of shops: 干将东路 北11's 1.6 m beside its 4.4 m shop by
      // 临顿路's corner, «没有开着的店», B149. Not at a row end another row's house meets there (frontage-check's 相接).
      // Held back until the row is laid out, and built after all where the rest comes out short.)
      const partLen = dryParts.reduce((s0, [p, q]) => s0 + q - p, 0), frags = [];
      let builtLen = 0;
      const uOf = (t) => F.uw(...warp(...real.realPoint(axis, side, t)))[0];
      const meetsAt = (u) => {
        const t = Math.abs(uOf(t0) - u) < Math.abs(uOf(t1) - u) ? t0 : t1;
        return rows.some((x) => x !== r && x.侧 === r.侧 && x.类 === '楼' && [+x.x从, +x.x到].some((v) => Math.abs(v - t) <= 0.5));
      };
      const putUp = (o) => {
        addBuilding(o);
        ours.add(o);
        if (!byRow.has(`${cell}:${o.tr}`)) byRow.set(`${cell}:${o.tr}`, []);
        byRow.get(`${cell}:${o.tr}`).push(o);
        note('楼');
      };
      for (const [a0, b0] of dryParts) {
        let o = null, oLen = 0, oStep = 0;
        // Off any other street at its ends or back: its back first, then its ends, a little at a time.
        const tries = [];
        // (Down to half its length: 廖家巷 crosses the east end of the row west of its mouth on the compact map.)
        // (One end before both, a little at a time: 观前街's 7 m row the compact map squeezes to 2.8 m had lost 0.3 m at
        // each end for a neighbour's corner and come out under the 2.5 m a shop front wants, D5.)
        // (Each end by its own amount, the least cut in all first: 观前街 南36 had to lose 3 m at its west end for 南35's
        // corner and lost 3 m at the east too, where 1 m did, and a 3 m gap opened between the two, D5 spot-check 11-10
        // evening.)
        const E = [0, 0.1, 0.2, 0.3, 0.6, 1, 1.5, 2, 3, 4, 5];
        const cuts = E.flatMap((ea) => E.map((eb) => [ea, eb])).sort((p, q) => p[0] + p[1] - (q[0] + q[1]) || Math.min(...p) - Math.min(...q));
        // (Down to 2.5 m, a shop front's, where that is 40% of it or more: 碧凤坊 南36's 36 m squeezed to 5.8 m, half of it
        // under 碧凤坊一弄's pavement, E5.)
        const triesFor = (A0, B0) => {
          const keepAt = Math.max(0.3, Math.min(0.5 * (B0 - A0), Math.max(2.5, 0.4 * (B0 - A0))));
          tries.length = 0;
          for (const [ea, eb] of cuts) if (B0 - eb - (A0 + ea) >= keepAt) tries.push([A0 + ea, B0 - eb]);
        };
        triesFor(a0, b0);
        // (Then a metre further back at a time, up to the 4 m frontage-check allows: 廖家巷's west side behind the old lane
        // of its name, sweep-plan 第 5 步.)
        const fit = (preferWide = false, floorOnly = false) => {
          // (Only the civic and landmark houses whose outline's box comes near what the tries can cover, once per
          // fit: tested against all of the town's every try, a row that fits nowhere took minutes, and the shop
          // rows' borrowing below fits again several times.)
          let lo = Infinity, hi = -Infinity;
          for (const [a, b] of tries) { lo = Math.min(lo, a); hi = Math.max(hi, b); }
          const box = unflat(rectRing(F, lo, hi, front, front + 4 + depth));
          const bx0 = Math.min(...box.map((q) => q[0])) - 1, bx1 = Math.max(...box.map((q) => q[0])) + 1, by0 = Math.min(...box.map((q) => q[1])) - 1, by1 = Math.max(...box.map((q) => q[1])) + 1;
          const near = outBuildings.filter((q) => {
            if (q.gone || !(q.civic || q.lm)) return false;
            const bb = boxOf(q);
            return bb[0] <= bx1 && bb[2] >= bx0 && bb[1] <= by1 && bb[3] >= by0;
          }).map((q) => unflat(q.p));
          // (preferWide, a shop row whose first fit came out under a shop front's 2.5 m: the tries leaving 2.6 m first, up
          // to a metre back, then the rest; at the pavement's back cut to 2.4 m it had no shop front, 落瓜桥下塘 西28, E4.)
          const order = [0, 1, 2, 3, 4].flatMap((k) => tries.map(([a, b]) => [a, b, k]));
          const wide = (t) => t[1] - t[0] >= 2.6 && t[2] <= 1;
          if (preferWide) order.sort((p, q) => wide(q) - wide(p));
          // (Other rows' forecourts near, B147: kept off first, then, where nothing fits, as before.)
          const courtsNear = forecourts.filter((c) => c.key !== `${cell}:${road}:${r.line}` && c.box[0] <= bx1 && c.box[2] >= bx0 && c.box[1] <= by1 && c.box[3] >= by0);
          const courts = courtsNear.map((c) => c.Q), steps = courtsNear.filter((c) => c.key.startsWith(`${cell}:${road}:`)).map((c) => c.S);
          // (Off the forecourts and doorsteps; then off the doorsteps only; then as before, B152. Then the floor, B156.)
          const stepMode = (m) => m === true || m === 'steps';
          const lo2 = Math.min(2, depth);
          const modes = courts.length && forecourtsOn ? (steps.length ? [true, 'steps', false] : [true, false]) : [false];
          /** The first try that fits, by mode, then the order, then depth from the deepest: { o, a, b, step, d, mode },
           * or null; nothing recorded (fit runs several times a row). `keep(a, b, step)`: which tries may be used. */
          const search = (list, keep = null) => {
            for (const [offCourts, loD] of list) {
              for (const [a, b, step] of order) {
                if (keep && !keep(a, b, step)) continue;
                for (let d = floorOnly ? lo2 : depth; d >= loD - 1e-9; d -= 0.5) {
                  // (Not stepped back into the water, under this try's own stretch of the row: a canal slanting in at one end keeps
                  // the house off that end, B147.)
                  if (front + step + d > F.w0 + roomOver(wetProf, a, b) + 0.01) continue;
                  const p = rectRing(F, a, b, front + step, front + step + d);
                  if (intrusion(p).d > STREET_TOL || ringOnBridge(p)) continue;
                  const R = unflat(p);
                  // (By edges crossing too: 平安坊's deep corner house lay across 观前街's shallow row like a plus, D5.)
                  if (near.some((Q) => ringsOverlap(R, Q))) continue;
                  if ((offCourts === true || offCourts === 'courts') && courts.some((Q) => ringsOverlap(R, Q))) continue;
                  if (stepMode(offCourts) && steps.some((Q) => ringsOverlap(R, Q))) continue;
                  return { p, a, b, step, d, mode: offCourts };
                }
              }
            }
            return null;
          };
          let got = search(modes.map((m) => [m, lo2]));
          // (The old order first; only where it leaves a house deeper than 4 m by right under min(depth, 4), the floor:
          // off the forecourts (and the doorsteps, or not), no deeper than 4 m, never further back nor longer than the old
          // try — the doorstep of 人民路 西31, the street bending between the two frames, had cut 西32's ten-storey house
          // to a 2.4 m slice and the fire spread over it (fire-spread (-182,25)); 桃花坞大街 19 and 48, 西北街 13 the same.
          // B156's first STEPS_FLOOR had tried the floor before the old order and over 'steps' too, and moved houses
          // the old order had placed well onto other rows' ground (R7); the floor now only deepens in place. STEPS_FLOOR=0
          // turns it off.)
          const want = Math.min(depth, STEPS_FLOOR);
          if (STEPS_FLOOR && got && !floorOnly && depth > STEPS_FLOOR && got.d < want - 1e-6 && courts.length && forecourtsOn) {
            const old = got;
            // (As long as the old one, within half a metre: deepened by giving up its frontage, F6 无名30 北9 came out
            // 4 m square on a 8.7 m row, gen 1 r8.)
            const alt = search([[true, want], ['courts', want]], (a, b, step) => a >= old.a - 1e-6 && b <= old.b + 1e-6 && b - a >= old.b - old.a - 0.5 && step <= old.step + 1e-6);
            if (debugRow) log(`[mini] ${road}:${r.line} 保底：旧 ${old.mode} 深 ${old.d.toFixed(1)} 退 ${old.step} 长 ${(old.b - old.a).toFixed(1)}，保底 ${alt ? `${alt.mode} 深 ${alt.d.toFixed(1)} 退 ${alt.step} 长 ${(alt.b - alt.a).toFixed(1)}` : '没有'}`);
            if (alt) {
              got = alt;
              // (The doorsteps it now stands on: the rows whose steps give way, logged as standing on their forecourt.)
              const R = unflat(alt.p), on = courtsNear.filter((c) => c.key !== `${cell}:${road}:${r.line}` && ringsOverlap(R, c.S)).map((c) => c.key);
              stepsFloored.push(`${cell}-${road}:${r.line}(${old.d.toFixed(1)}→${alt.d.toFixed(1)} m)`);
              if (on.length) onCourts.push(`${cell}:${road}:${r.line}→${on.join('/')}（门前，B156）`);
            }
          }
          if (!got) return;
          const { p, a, b, step, d, mode: offCourts } = got;
          // (tr: which table's row built it, so frontage-check knows a corner house another table put there.)
          o = { p, h, civic: true, ...extra, tr: `${road}:${r.line}`, tc: cell };
          oLen = b - a;
          oStep = step;
          if (!extra.so) o.ns = 1;
          if (r.屋顶 === '坡') {
            const [cx, cy] = F.at((a + b) / 2, front + step + d / 2), hu = (b - a) / 2, hw = d / 2;
            const along = r.朝向 === '檐口顺街' || (r.朝向 !== '山墙朝街' && hu >= hw);
            // (A 仿古 roof on top with its corners swept up, the 说明's 「顶上…翘角 / 起翘」: hip-and-gable with the
            // flicks, which show from the street where a low gable roof on a tall block hides behind its eaves;
            // 景德路's five-storey block, 乔司空巷's corner, D5 spot-check 11-10.)
            // (「四坡」 in the 说明: a hip roof, four slopes and no gable end; 太监弄:8 and six others, B244 batch 5. It wins
            // over 翘: 五芳斋's 「青瓦四坡顶…檐角起尖翘角」 is a hip roof whose corners curl up, drawn over it by taijian.ts,
            // not hip-and-gable, B244 batch 7.)
            // (「屋角起翘」 too: 宫巷 north of 太监弄, KFC's and the east side's two-storey 仿古 rows, street_2016_north_h350,
            // B245; it had read as a plain gable. Also 大儒巷 北34's small gate house in F5.)
            const kind = /四坡/.test(r.说明) ? ROOF.HIP : /顶上[^，；。]*(翘角|起翘)|屋角起翘/.test(r.说明) && r.朝向 !== '山墙朝街' ? ROOF.HIP_GABLE : ROOF.GABLE;
            o.g = along ? [r1(cx), r1(cy), r3(F.ang), r2(hu), r2(hw), kind] : [r1(cx), r1(cy), r3(F.ang + Math.PI / 2), r2(hw), r2(hu), kind];
          }
          if (offCourts !== true && offCourts !== 'courts' && courts.length) {
            soFar.forecourtYields++;
            const R = unflat(o.p), on = forecourts.filter((c) => c.key !== `${cell}:${road}:${r.line}` && ringsOverlap(R, c.Q)).map((c) => c.key);
            if (on.length) onCourts.push(`${cell}:${road}:${r.line}→${on.join('/')}`);
          }
        };
        fit();
        if (extra.so && o && oLen < 2.48) { const had = { o, oLen, oStep }; o = null; fit(true); if (!o || oLen < 2.48) ({ o, oLen, oStep } = had); }
        if (o && oLen < 2.5 && dryParts.length > 1 && partLen - (b0 - a0) >= 0.55 * partLen && !(a0 - u0 < 0.5 && meetsAt(u0)) && !(u1 - b0 < 0.5 && meetsAt(u1))) {
          frags.push(o);
          if (debugRow) log(`[mini] ${road}:${r.line} 碎段 ${a0.toFixed(1)}..${b0.toFixed(1)} 楼长 ${oLen.toFixed(1)}，先不盖`);
          continue;
        }
        // (Another table's house over the end of this row's ground — a long house of the cross street reaching into
        // this street's first row where the compact map squeezes the corner — gives up its end, half a metre at a
        // time up to 4 m and never under 60% of its length, so this row's house fits: 大成坊 西12's one-storey corner
        // shops and 乔司空巷 北 27..-31's walled walk-up behind them, E5.)
        // (And where the house came out under the 2.5 m a shop front wants, in a row the panorama has shops open in:
        // 颜家巷 北8 by 宫巷 西24's corner house, 北22 by 落瓜桥下塘's.)
        const squeezed = () => !o || (extra.so && oLen < 2.5 && b0 - a0 >= 2.5);
        if (squeezed()) {
          const R0 = unflat(rectRing(F, a0, b0, front, front + 2)), had = { o, oLen, oStep };
          for (const q of outBuildings) {
            if (!squeezed() || q.gone || !ours.has(q) || !q.tr || q.tr.startsWith(`${road}:`) || q.p.length !== 8 || !ringsOverlap(R0, unflat(q.p))) continue;
            const P = unflat(q.p), was = { p: q.p, g: q.g };
            const L = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]), ux = (P[1][0] - P[0][0]) / L, uy = (P[1][1] - P[0][1]) / L;
            const [mx, my] = F.at((a0 + b0) / 2, front + 1), atB = (mx - P[0][0]) * ux + (my - P[0][1]) * uy > L / 2;
            // (Its back first, where the end it would give up stands wall to wall with the next house of its own table:
            // 凤凰街 西19 gave up its south end, 2 m, against 西18, where 甫桥下塘 22 wanted only a metre of 19's back,
            // F6, r11 diag B. Never under 4 m deep. q.p is rectRing's order here: 0, 1 the front, 2, 3 the back.)
            const endPts = atB ? [P[1], P[2]] : [P[0], P[3]], street0 = q.tr.split(':')[0];
            const meets = outBuildings.some((o2) => o2 !== q && !o2.gone && o2.tr && o2.tc === q.tc && o2.tr.split(':')[0] === street0
              && unflat(o2.p).some((pt, k, Q) => endPts.some(([ex, ey]) => closestOnSegment(ex, ey, ...pt, ...Q[(k + 1) % Q.length])[2] < 0.5)));
            if (meets) {
              const fx = (P[0][0] + P[1][0]) / 2, fy = (P[0][1] + P[1][1]) / 2, bx = (P[2][0] + P[3][0]) / 2, by = (P[2][1] + P[3][1]) / 2;
              const D = Math.hypot(fx - bx, fy - by), nx = (fx - bx) / D, ny = (fy - by) / D;
              for (const c of [0.5, 1, 1.5, 2, 2.5, 3]) {
                if (D - c < 4) break;
                q.p = P.flatMap(([x, y], k) => (k === 2 || k === 3 ? [r2(x + c * nx), r2(y + c * ny)] : [x, y]));
                if (was.g) {
                  const g = was.g.slice(), al = Math.abs(Math.cos(g[2]) * ux + Math.sin(g[2]) * uy) > 0.7;
                  g[0] = r1(g[0] + (c * nx) / 2); g[1] = r1(g[1] + (c * ny) / 2);
                  if (al) g[4] = r2(g[4] - c / 2); else g[3] = r2(g[3] - c / 2);
                  q.g = g;
                }
                o = null;
                fit();
                if (!squeezed()) { note('别的表的楼让出后身'); log(`[mini] ${road}:${r.line} ${q.tr} 让出后身 ${c} m`); break; }
              }
              if (!squeezed()) continue;
              q.p = was.p; if (was.g) q.g = was.g; else delete q.g; o = had.o; oLen = had.oLen; oStep = had.oStep;
            }
            for (const c of [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]) {
              if (L - c < Math.max(3, 0.6 * L)) break;
              const moves = atB ? [1, 2] : [0, 3], sg = atB ? -1 : 1;
              q.p = P.flatMap(([x, y], k) => (moves.includes(k) ? [r2(x + sg * c * ux), r2(y + sg * c * uy)] : [x, y]));
              if (was.g) {
                const g = was.g.slice(), al = Math.abs(Math.cos(g[2]) * ux + Math.sin(g[2]) * uy) > 0.7;
                g[0] = r1(g[0] + (sg * c * ux) / 2); g[1] = r1(g[1] + (sg * c * uy) / 2);
                if (al) g[3] = r2(g[3] - c / 2); else g[4] = r2(g[4] - c / 2);
                q.g = g;
              }
              o = null;
              fit();
              if (!squeezed()) { note('别的表的楼让出一头'); log(`[mini] ${road}:${r.line} ${q.tr} 让出 ${c} m`); break; }
            }
            if (squeezed()) { q.p = was.p; if (was.g) q.g = was.g; else delete q.g; o = had.o; oLen = had.oLen; oStep = had.oStep; }
          }
        }
        // (A shop row the compact map squeezes whole under the 2.5 m a shop front wants takes what it lacks from the
        // ground of the row wall to wall with it at one end, not built yet and with room to spare there (3 m left,
        // a shop's 2.6), which then builds on what is left: 落瓜桥下塘 西13's 12 m of hair salon and studio came out
        // 1.8 m between 西12 and 西14, the hotel's 20 m closed wall, E5.)
        // (Or its stretch is 2.5 m or a little over and the house comes out under it, its ends kept off its neighbours:
        // 史家巷 南66's 永乐宾馆 had 2.6 m and stood 2.45 m wide, no shop front, E4.)
        if (extra.so && parts.length === 1 && b0 - a0 < 3 && (!o || oLen < 2.5)) {
          const had = { o, oLen, oStep };
          for (const t of [t0, t1]) {
            if (o && oLen >= 2.5) break;
            const q = rows.find((x) => x !== r && x.侧 === r.侧 && x.类 === '楼' && [+x.x从, +x.x到].some((v) => Math.abs(v - t) <= 0.5) && Math.abs((+x.退后m || 0) - (back ?? 0)) < 2);
            if (!q || byRow.has(`${cell}:${road}:${q.line}`)) continue;
            const far = [+q.x从, +q.x到].find((v) => Math.abs(v - t) > 0.5);
            const ut = F.uw(...warp(...real.realPoint(axis, side, t)))[0], uf = F.uw(...warp(...real.realPoint(axis, side, far)))[0];
            const hi = Math.abs(ut - u1) < Math.abs(ut - u0);
            if (Math.sign(uf - ut) !== (hi ? 1 : -1)) continue;
            const spare = Math.abs(uf - ut) - (q.沿街 === '店开' ? 2.6 : 3);
            if (debugRow) log(`[mini] ${road}:${r.line} 借地 第 ${q.line} 行 ut ${ut.toFixed(1)} uf ${uf.toFixed(1)} 余 ${spare.toFixed(1)} 端 ${hi ? 'u1' : 'u0'}`);
            const e0 = Math.max(0.25, 2.6 - (b0 - a0));
            for (let e = e0; e <= Math.min(spare, e0 + 1.5) + 1e-6; e += 0.25) {
              o = null;
              triesFor(hi ? a0 : a0 - e, hi ? b0 + e : b0);
              fit();
              if (debugRow) log(`[mini] ${road}:${r.line} 借 ${e.toFixed(2)}：${o ? `${oLen.toFixed(2)} 退 ${oStep}` : '放不下'} 压路 ${intrusion(rectRing(F, hi ? a0 : a0 - e, hi ? b0 + e : b0, front, front + 2)).d.toFixed(2)}`);
              if (o && oLen >= 2.5) { note('挤小的店往邻栋借地'); if (debugRow) log(`[mini] ${road}:${r.line} 往第 ${q.line} 行借 ${e.toFixed(2)} m`); break; }
            }
          }
          if (!o || oLen < 2.5) ({ o, oLen, oStep } = had);
        }
        // (Half a metre at a time from the depth the block allows never comes to the 2 m floor the dry stretches were cut
        // for, unless that depth is 2 m and a whole number of half metres: 悬桥巷 南50, two storeys 5 m back with the canal
        // 4 m behind the pavement, its setback shrunk to 1.7 m and its depth to 2.3, found no try with 2.3 m before the
        // water and stood nowhere, «楼放不下（压路 0.0 m）», B147 → B149. The floor last, where nothing else, other tables' houses giving up an end included, fitted.)
        if (!o && depth > 2 && Math.abs((depth - 2) / 0.5 - Math.round((depth - 2) / 0.5)) > 1e-6) { o = null; triesFor(a0, b0); fit(false, true); if (o) { note('只盖得下最浅'); if (debugRow) log(`[mini] ${road}:${r.line} 只盖得下 2 m 深`); } }
        if (!o && debugRow) log(`[mini] ${road}:${r.line} 放不下 front ${front.toFixed(1)} depth ${depth.toFixed(1)} 全长 d2 ${JSON.stringify(rectRing(F, a0, b0, front, front + 2))} 压路 ${intrusion(rectRing(F, a0, b0, front, front + 2)).d.toFixed(2)}（${nameOf(intrusion(rectRing(F, a0, b0, front, front + 2)).r?.n)}） 段上 ${[0, 0.25, 0.5, 0.75, 1].map((k) => +blockedAt(a0 + (b0 - a0) * k)).join('')}`);
        if (!o) { const p = rectRing(F, a0, b0, front, front + 3), R = unflat(p); done.push(`${road}现实表第 ${r.line} 行 ${r.x从}..${r.x到} 楼放不下（压路 ${intrusion(p).d.toFixed(1)} m，碰 ${outBuildings.filter((q) => !q.gone && (q.civic || q.lm) && (unflat(q.p).some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, unflat(q.p))))).map((q) => `${ringCentre(q.p).map((v) => v.toFixed(0))}/${q.s}/${q.h}`).join(' ')}）`); note('放不下'); continue; }
        if (debugRow) log(`[mini] ${road}:${r.line} 盖在 ${a0.toFixed(1)}..${b0.toFixed(1)}：${JSON.stringify(o.p)}`);
        // (A row the compact map leaves no free stretch for (no piece of 2.5 m) whose house comes out a sliver under
        // 1.5 m along the street: not built. It told nothing, and stood in the doorway of the corner shop another
        // table built: 宫巷 西12's 1.1 m sliver 3 m back in front of 珍珠弄 南29's 果唯伊, E5. frontage-check has such
        // a row for a person to look at, 除去别的路只剩不到 2.5 m.)
        if (!pieces.length && oLen < 1.5 && oStep >= 1) { note('挤没'); if (debugRow) log(`[mini] ${road}:${r.line} 只剩 ${oLen.toFixed(1)} m，不盖`); continue; }
        putUp(o);
        builtLen += oLen;
      }
      if (frags.length) {
        const len0 = (o) => { const P = unflat(o.p); return Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]); };
        // (Not where the rest covers under 70% of the row and every sliver is 2 m or more: the row then came out short,
        // «占满», and a 2–2.5 m house still has a door. 无名34 西11's 7.6 m of 16.4 by 住院楼's corner, its 2.5 m piece
        // left out, R6, B153. FRAG_KEEP=0 leaves it out.)
        const keepFrags = process.env.FRAG_KEEP !== '0' && builtLen < 0.7 * (u1 - u0) && frags.every((o) => len0(o) >= 2);
        if (keepFrags) { note('碎段照盖（余下不到七成）'); fragKept.push(`${cell}-${road}:${r.line}(${frags.map((o) => len0(o).toFixed(1)).join('/')} m)`); for (const o of frags) putUp(o); }
        else if (builtLen >= 0.55 * partLen) { note('碎段不盖'); fragRows.push(`${cell}-${road}:${r.line}(${frags.map((o) => len0(o).toFixed(1)).join('/')} m)`); }
        else for (const o of frags) putUp(o);
      }
      joinAtBend(row, rows, cell, road, debugRow, note);
    }
    done.push(`${cell}-${road} 现实表 ${rows.length} 行：${Object.entries(tally).map(([k, v]) => `${k} ${v}`).join('，')}`);
  }
  // 丁2c ① (ISSUES B170): the parts the rows' clearing kept (D2_CANDS, above) come back now that every table's house
  // is up, only where one stands on no house (a table's or any other: a landmark the rows moved back) and before no
  // street face of a table's house: 2 m out from any wall of one 2 m or more along with a way roughly along it on its
  // outer side within 32 m (streetscape's reading of a front, MAX_OPEN_GAP). 2b's had stood 0.3–1.6 m before 21
  // faces of table houses, which then lost their doors and shops (景德路:9, 观前街:30). A 填空屋 3 m across and
  // 12 m² at least (TRIM_ACROSS_HOUSE, TRIM_HOUSE_M2). Their own points 0.1 m in from their walls are tried, every
  // quarter metre, so a wall shared with a neighbour isn't a hit.
  {
    const t0 = performance.now(), RV = { b: 0, h: 0, 压楼: 0, 挡表楼临街面: 0, 屋太小: 0, strips: 0 };
    const G = 10, grid = new Map();
    const boxOf2 = (R) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of R) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return [x0, y0, x1, y1]; };
    const put = (R, v) => { const [x0, y0, x1, y1] = boxOf2(R); v.R = R; v.bb = [x0, y0, x1, y1]; for (let gx = Math.floor(x0 / G); gx <= Math.floor(x1 / G); gx++) for (let gy = Math.floor(y0 / G); gy <= Math.floor(y1 / G); gy++) { const k = gx + ',' + gy; (grid.get(k) ?? grid.set(k, []).get(k)).push(v); } };
    for (const o of outBuildings) if (!o.gone) put(unflat(o.p), { what: '压楼' });
    const segs = new BoxGrid(40);
    for (const w of kept) {
      if (w.u) continue;
      for (let j = 0; j + 3 < w.p.length; j += 2) { const [ax, ay, bx, by] = w.p.slice(j, j + 4), pad = w.w / 2 + 32; segs.add(Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad, { ax, ay, bx, by, half: w.w / 2 }); }
    }
    for (const o of outBuildings) {
      if (!o.tr || o.gone) continue;
      const R = unflat(o.p);
      for (let i = 0; i < R.length; i++) {
        const [ax, ay] = R[i], [bx, by] = R[(i + 1) % R.length], len = Math.hypot(bx - ax, by - ay);
        if (len < 2) continue;
        const dx = (bx - ax) / len, dy = (by - ay) / len, mx = (ax + bx) / 2, my = (ay + by) / 2;
        let nx = dy, ny = -dx;
        if (pointInRing([mx + nx * 0.05, my + ny * 0.05], R)) { nx = -nx; ny = -ny; }
        let face = false;
        for (const g of segs.near(mx, my, 0)) {
          const [cx, cy, d] = closestOnSegment(mx, my, g.ax, g.ay, g.bx, g.by);
          if (d - g.half > 32 || (cx - mx) * nx + (cy - my) * ny <= 0.3) continue;
          const sl = Math.hypot(g.bx - g.ax, g.by - g.ay) || 1;
          if (Math.abs(((g.bx - g.ax) * dx + (g.by - g.ay) * dy) / sl) < 0.7) continue;
          face = true;
          break;
        }
        if (!face) continue;
        put([[ax, ay], [bx, by], [bx + 2 * nx, by + 2 * ny], [ax + 2 * nx, ay + 2 * ny]], { what: '挡表楼临街面' });
        RV.strips++;
      }
    }
    const segIn = (x, y, R) => { let d = Infinity; for (let i = 0; i < R.length; i++) d = Math.min(d, closestOnSegment(x, y, ...R[i], ...R[(i + 1) % R.length])[2]); return d; };
    const blocked = (Q) => {
      const [x0, y0, x1, y1] = boxOf2(Q), near = new Set();
      for (let gx = Math.floor(x0 / G); gx <= Math.floor(x1 / G); gx++) for (let gy = Math.floor(y0 / G); gy <= Math.floor(y1 / G); gy++) for (const v of grid.get(gx + ',' + gy) ?? []) if (!(v.bb[2] < x0 || v.bb[0] > x1 || v.bb[3] < y0 || v.bb[1] > y1)) near.add(v);
      if (!near.size) return null;
      for (let x = x0 + 0.125; x < x1; x += 0.25) for (let y = y0 + 0.125; y < y1; y += 0.25) {
        if (!pointInRing([x, y], Q) || segIn(x, y, Q) < 0.1) continue;
        for (const v of near) if (pointInRing([x, y], v.R)) return v.what;
      }
      return null;
    };
    for (const q of D2_CANDS.b) {
      const Q = unflat(q.p), why = blocked(Q);
      if (why) { RV[why]++; continue; }
      delete q.gone;
      q.d2cut = 1;
      put(Q, { what: '压楼' });
      RV.b++;
    }
    // (丁3, from the 丁2c eye7 look, ISSUES B170: a kept 填空屋 under LONE_M2 alone on open ground, nothing standing or
    // to be revived within LONE_GAP of its walls (506.6,635: a 3.2 × 3.8 m hut in the middle of a bare yard), stays down;
    // one taller than SLENDER times its width (103.4,-297.6: 3.5 m across and 10 m up, a shop hung on it) comes back two
    // storeys high. Bigger lone ones stay: dropped, 9 stretches of street front went bare 18–48 m, gen1 of 丁3.)
    const LONE_GAP = 1.2, SLENDER = 2.5, LONE_M2 = 25, STOREYS = [3.6, 6.8];
    const nb = new BoxGrid(20);
    for (const o of outBuildings) if (!o.gone) { const R = unflat(o.p), [x0, y0, x1, y1] = boxOf2(R); nb.add(x0, y0, x1, y1, R); }
    for (const h of outHouses) if (!h.gone) { const R = unflat(boxRing(h[0], h[1], h[2], h[3], h[4])), [x0, y0, x1, y1] = boxOf2(R); nb.add(x0, y0, x1, y1, R); }
    // (The other candidates count as neighbours too, so which comes first does not decide which is alone.)
    for (const h of D2_CANDS.h) if (2 * Math.min(h[3], h[4]) >= TRIM_ACROSS_HOUSE && 4 * h[3] * h[4] >= TRIM_HOUSE_M2) { const R = unflat(boxRing(h[0], h[1], h[2], h[3], h[4])), [x0, y0, x1, y1] = boxOf2(R); R.self = h; nb.add(x0, y0, x1, y1, R); }
    const lone = (h) => {
      const W = unflat(boxRing(h[0], h[1], h[2], h[3] + LONE_GAP, h[4] + LONE_GAP)), [x0, y0, x1, y1] = boxOf2(W);
      for (const R of nb.near((x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, y1 - y0) / 2)) {
        if (R.self === h) continue;
        const [a0, b0, a1, b1] = boxOf2(R);
        if (a1 < x0 || a0 > x1 || b1 < y0 || b0 > y1) continue;
        if (W.some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, W)) || ringsOverlap(W, R)) return false;
      }
      return true;
    };
    for (const h of D2_CANDS.h) {
      if (2 * Math.min(h[3], h[4]) < TRIM_ACROSS_HOUSE || 4 * h[3] * h[4] < TRIM_HOUSE_M2) { RV.屋太小++; continue; }
      const Q = unflat(boxRing(h[0], h[1], h[2], h[3], h[4])), why = blocked(Q);
      if (why) { RV[why]++; continue; }
      if (4 * h[3] * h[4] < LONE_M2 && lone(h)) { RV.孤屋 = (RV.孤屋 ?? 0) + 1; continue; }
      if (h[5] > SLENDER * 2 * Math.min(h[3], h[4])) { h[5] = STOREYS.filter((v) => v <= SLENDER * 2 * Math.min(h[3], h[4])).pop() ?? STOREYS[0]; RV.细高压低 = (RV.细高压低 ?? 0) + 1; }
      delete h.gone;
      h.d2cut = 1;
      { const R = unflat(boxRing(h[0], h[1], h[2], h[3], h[4])), [x0, y0, x1, y1] = boxOf2(R); nb.add(x0, y0, x1, y1, R); }
      RV.h++;
    }
    log(`[mini] 照表清地裁剩的等表楼都盖完再复活 (丁2c, B170)：候选楼 ${D2_CANDS.b.size}、屋 ${D2_CANDS.h.size}，复活 ${JSON.stringify(RV)}，${((performance.now() - t0) / 1000).toFixed(1)} s`);
  }
  done.push(`现实表楼的前院 ${forecourts.length} 处（让开${forecourtsOn ? '开' : '关'}），放不下只好压着别的行前院的楼 ${soFar.forecourtYields} 栋`);
  if (fragRows.length) log(`[mini] 现实表楼行切成几段时不到 2.5 m 的碎段不盖 ${fragRows.length} 行：${fragRows.join('；')}`);
  if (fragKept.length) log(`[mini] 碎段照盖（余下不到行长七成，碎段都有 2 m）${fragKept.length} 行：${fragKept.join('；')}`);
  if (onCourts.length) log(`[mini] 压着别的行前院的楼 ${onCourts.length} 栋（行→被压前院的行）：${onCourts.join('；')}`);
  log(`[mini] 让开同表门前就深不到 ${STEPS_FLOOR} m、原地加深到 ${STEPS_FLOOR} m 以上的楼 (B156) ${new Set(stepsFloored).size} 栋：${[...new Set(stepsFloored)].join('；')}`);
  // (The name of a hand-placed block a table built over: on the table's house covering most of its ground.)
  for (const { n, Q } of yieldedNames) {
    let best = null, most = 0;
    for (const q of ours) {
      if (q.gone || q.n != null || !q.tr) continue;
      const s = shareIn(Q, unflat(q.p));
      if (s > most) { most = s; best = q; }
    }
    if (best) best.n = n;
    done.push(`${nameOf(n)} 照现实表盖${best ? `，名字给 ${best.tr}` : '，没有楼接名字'}`);
  }
  // Asphalt yards where the panorama has a lane's mouth or the asphalt of a wide corner the map has no road for
  // (B3 桃花坞大街 road re-sweep 11-07): the lane north into the estates at -1318 (2022-09 #7 looking 346°, #15 looking
  // 346°), between the low walls. [real ring]
  // (And the wide asphalt of the junctions' corners: 中街路's south-east by the lane's mouth, 2020-03 #4 looking 173°;
  // 桃花桥路's south-east towards 阊门西街, 2022-09 #17 looking 167°.)
  // (Second road re-sweep 11-07: the south-east corner's asphalt reaches the canal's balustrade, no paving between,
  // 2020-03 #4 looking 173°.)
  for (const ring of [[[-1306, 1088], [-1330, 1082], [-1334, 1108], [-1310, 1113]], [[-1104, 1129.5], [-1127, 1127.5], [-1127, 1115], [-1104, 1117]], [[-1362, 1064], [-1398, 1058], [-1398, 1046], [-1362, 1052]],
    [[-1131, 1135.3], [-1119, 1135.6], [-1119, 1147], [-1131, 1147]], [[-1112, 1134], [-1126, 1133.5], [-1126, 1129], [-1112, 1129.5]]]) {
    const R = ring.map((pt) => warp(...pt).map(r1));
    addPlaza({ p: (signedArea(R) > 0 ? R : R.slice().reverse()).flat(), as: 1 });
  }
  // (B3 现实表 11-07: across from 中街路, which ends at 桃花坞大街, a concrete ramp some 5 m wide up into the quarter's
  // site, green hoardings either side, 2022; the table's row -1135..-1141.)
  {
    const R = [[-1135, 1137], [-1141, 1136], [-1141, 1146], [-1135, 1147]].map((pt) => warp(...pt).map(r1));
    addPlaza({ p: (signedArea(R) > 0 ? R : R.slice().reverse()).flat() });
  }
  return { };
}
