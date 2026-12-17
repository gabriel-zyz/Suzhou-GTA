// Last passes on the map as written: lane walls, the tables' faces, the kerb band, trees out of houses, the lanes paved to the walls.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: frontageRows, raw, fromLonLat, W, boundaryOut, world, lap, log, scenicGates, nameOf, buildingsOut, infill,
//   waterPolys, kept, core, midInTown, cornerTaken, FRONTAGE_TABLES, rowT, trimStats, TRIM_ROWS, D2_CLEAR,
//   soFar.hedgeBack, soFar.warp
// Changes (what it changes itself; not what it hands to a function, nor a list's members): world, cornerTaken
// Gives: —
import { TREE, TREE_STRIDE } from '../lib/streetscape.mjs';
import { closestOnSegment, pointInRing, r1, unflat } from '../lib/geometry.mjs';
import { cornerHousesOn } from '../lib/frontageTable.mjs';
import { core as PANO_CORE } from '../lib/baiduPano.mjs';
import { writeAtomic } from '../lib/buildStamp.mjs';
import { laneAprons, laneWalls, openGroundRings, writeLaneWalls } from '../lib/laneWalls.mjs';
import { landmarkAt } from '../lib/landmarks.mjs';
import { cutWalkStretches } from '../lib/roadStandard.mjs';

export async function finishMap(soFar) {
  const { frontageRows, raw, fromLonLat, W, boundaryOut, world, lap, log, scenicGates, nameOf, buildingsOut, infill,
    waterPolys, kept, core, midInTown, cornerTaken, FRONTAGE_TABLES, rowT, trimStats, TRIM_ROWS, D2_CLEAR } = soFar;
  /** The ground the lanes are not paved over to the walls (丙3, lib/laneWalls.mjs laneAprons). */
  const paveOff = [];
  // 丁1c (ISSUES B170, 用户 11-19): along the lanes and streets the gaps between one house and the next closed with a
  // white yard wall and, on the longer ones, a yard door (lib/laneWalls.mjs), last of all on the map as written and only
  // adding: the walls go on the end of yardWalls from yardLaneFrom on, their doors into yardGates. Kept off: the
  // 现实表's rows that are not houses (空地, 停车场, 围挡, 巷口, 路口, walls, banks) to their depth and its houses set back
  // 1.5 m or more to their line, OSM's open ground and compounds, the landmark patches and ranges, the town's edge.
  // LANE_SIDE=1 writes what is kept off to data/cache/lane-side.json (offline tries).
  {
    const TABLE_OPEN = { 河岸: 8, 桥: 8, 矮墙: 0, 漏窗墙: 0 };
    const rect = (q, d) => [q.F.at(q.u0 - 2, q.F.w0 - 1), q.F.at(q.u1 + 2, q.F.w0 - 1), q.F.at(q.u1 + 2, q.F.w0 + d), q.F.at(q.u0 - 2, q.F.w0 + d)].flat().map(r1);
    const keepOff = [];
    // (丙3: what the lanes aren't paved over, paveOff: of the 现实表's rows only the open ones, 空地, 停车场, 围挡, the
    // green and the government's; a house set back, a low wall, a lane's mouth is paved before as the lane is.)
    const PAVE_OPEN = new Set(['空地', '停车场', '围挡', '绿篱', '树', '政府']);
    for (const q of frontageRows) {
      if (q.u1 - q.u0 <= 0.3) continue;
      if (q.r.类 !== '楼') keepOff.push(rect(q, (TABLE_OPEN[q.r.类] ?? 15) || (q.back == null ? 6 : Math.max(q.back - 1, 3))));
      else if (q.back != null && q.back >= 1.5) keepOff.push(rect(q, q.back - 0.3));
      if (PAVE_OPEN.has(q.r.类)) paveOff.push(keepOff.at(-1));
    }
    for (const p of openGroundRings(raw.elements, fromLonLat)) { keepOff.push(p); paveOff.push(p); }
    for (const P of W.patches) {
      const ring = [], hx = (P.half[0] - P.round) * P.k, hy = (P.half[1] - P.round) * P.k, rd = P.round * P.k;
      for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]]) for (let a = a0; a <= a0 + 90; a += 15) { const t = (a * Math.PI) / 180; ring.push(r1(P.nc[0] + sx * hx + Math.cos(t) * rd), r1(P.nc[1] + sy * hy + Math.sin(t) * rd)); }
      keepOff.push(ring);
      paveOff.push(ring);
    }
    // (LANE_SIDE: the map as it stands here too, data/cache/lane-world.json, with the town's edge, to try laneWalls and
    // laneAprons offline.)
    if (process.env.LANE_SIDE) {
      writeAtomic('data/cache/lane-side.json', JSON.stringify({ keepOff, paveOff, ringT: unflat(boundaryOut) }));
      writeAtomic('data/cache/lane-world.json', JSON.stringify(world));
    }
    const ringT = unflat(boundaryOut);
    // 填沿街空地 (B263, lib/fillFrontage.mjs): rows of houses on the empty frontage where the real town has houses,
    // kept off the same ground as the lane walls; before them, so they close only what is left.
    {
      const { fillFrontage } = await import('../lib/fillFrontage.mjs');
      lap('fillFrontage 沿街空地补楼');
      fillFrontage(world, { keepOff, landmarkAt: landmarkAt(world), inTown: (x, y) => pointInRing([x, y], ringT), core, warp: soFar.warp, log });
    }
    lap('laneWalls 巷边院墙和角墙');
    const lw = laneWalls(world, { landmarkAt: landmarkAt(world), keepOff, inTown: (x, y) => pointInRing([x, y], ringT) });
    // 丁2 ③ (丁1d's corner walls without its paving): where two fronts don't line up, an L after the walls above.
    const { corner, ...st1c } = lw.stats;
    world.yardLaneFrom = writeLaneWalls(world, [...lw.walls, ...lw.corners], r1);
    log(`[mini] 巷边院墙 (丁1c, B170)：${JSON.stringify(st1c)}；院墙段 ${world.yardLaneFrom} → ${world.yardWalls.length / 4}，院门 ${world.yardGates.length / 4}`);
    log(`[mini] 接不上的角墙 (丁2 ③, B170)：${JSON.stringify(corner)}`);
  }
  // The tour's landings (B126) must be on open ground: not in a house, a block or the water.
  {
    const bad = [];
    for (let i = 0; i + 6 < scenicGates.length; i += 7) {
      const [sx, sy] = [scenicGates[i + 5], scenicGates[i + 6]], name = nameOf(scenicGates[i + 4]);
      const inBlock = buildingsOut.some((b) => pointInRing([sx, sy], unflat(b.p)));
      let inHouse = false;
      for (let k = 0; k + 6 < infill.length; k += 7) {
        const [cx, cy, ang, hl, hw] = infill.slice(k, k + 5);
        if (Math.abs(cx - sx) > 20 || Math.abs(cy - sy) > 20) continue;
        const dx = sx - cx, dy = sy - cy, u = dx * Math.cos(ang) + dy * Math.sin(ang), v = -dx * Math.sin(ang) + dy * Math.cos(ang);
        if (Math.abs(u) < hl && Math.abs(v) < hw) inHouse = true;
      }
      const wet = waterPolys.some((q) => pointInRing([sx, sy], unflat(q.p)));
      if (inBlock || inHouse || wet) bad.push(`${name}${inBlock ? '在楼里' : inHouse ? '在房子里' : '在水里'}`);
      // Nor the gate itself on the water or on a bridge (沧浪亭's had stood halfway along its bridge, 11-05).
      if (scenicGates[i + 3] !== 0) {
        const [gx, gy, ang] = scenicGates.slice(i, i + 3), ux = Math.cos(ang), uy = Math.sin(ang);
        let over = 0;
        for (let u = -3; u <= 3; u += 0.5) for (const w of [0.2, 1, 2]) {
          const x = gx + ux * u - uy * w, y = gy + uy * u + ux * w;
          // (On the bridge's deck, not just by its end where it comes ashore at the gate.)
          const onDeck = (r) => r.b && unflat(r.p).some((_, j, P) => {
            if (j + 1 >= P.length) return false;
            const [[ax, ay], [bx, by]] = [P[j], P[j + 1]], L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1, t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2;
            return t > 0.02 && t < 0.98 && closestOnSegment(x, y, ax, ay, bx, by)[2] < r.w / 2;
          });
          if (waterPolys.some((q) => pointInRing([x, y], unflat(q.p))) || kept.some(onDeck)) over++;
        }
        if (over) bad.push(`${name}的门压在水上或桥上（${over} 点）`);
      }
    }
    log(`[mini] 景区大门 (B126): ${scenicGates.length / 7} 处落点${bad.length ? `，不对：${bad.join('、')}` : '，都在空地上'}`);
  }
  // (Every lane registered with a key of its own (sk: 无名路.tsv, extra-ways, T44) is in the map: a table is kept on it.)
  {
    const have = new Set(world.roads.map((r) => r.sk).filter(Boolean));
    const lost = [...new Set(core.roads.filter((r) => r.sk && !have.has(r.sk) && midInTown(r)).map((r) => r.sk))];
    log(`[mini] 登记的无名路：缩小版里 ${have.size} 条${lost.length ? `，丢了 ${lost.length} 条：${lost.join('、')}` : '，一条没丢'}`);
  }
  // «转角楼占了» for every 楼 row that comes out of the build with no house of its own, whatever the way (碎段不盖, 挤没, its
  // house taken off by a later pass, …), where another table's house stands over its middle: the same cornerHousesOn test
  // frontage-check asks of a row without a house, on the final map. Only the «nothing free» exit had recorded it, and
  // the check reported 10 rows «build-mini 没记「转角楼占了」» whose corner house build-mini's own test found (R6, B153).
  // A row whose own house stands anywhere is left alone: the check judges that house. CORNER_LATE=0 leaves it out.
  if (process.env.CORNER_LATE !== '0') {
    const had = new Set(cornerTaken), own = new Set(buildingsOut.filter((b) => b.tr && b.tc).map((b) => `${b.tc}-${b.tr}`)), late = [];
    for (const row of frontageRows) {
      if (row.r.类 !== '楼' || row.front == null) continue;
      const key = `${row.cell}-${row.road}:${row.r.line}`;
      if (had.has(key) || own.has(key)) continue;
      const theirs = buildingsOut.filter((b) => b.tr && !(b.tc === row.cell && b.tr.startsWith(`${row.road}:`))).map((b) => b.p);
      if (!cornerHousesOn(row.F, row.cu[0], row.cu[1], row.front, theirs).length) continue;
      cornerTaken.push(key);
      late.push(`${key}（${row.why ?? '没盖'}）`);
    }
    log(`[mini] 没盖自己楼、转角楼站在中段的行记「转角楼占了」(B153)：${late.length} 行${late.length ? `：${late.join('、')}` : ''}`);
    log(`[mini] 绿篱灌木退离车行道 (B153)：${soFar.hedgeBack} 棵`);
  }
  // 按面分墙和檐 (B151): a house another street's 现实表 row built (b.tr) stands in this street's rows too — a corner house,
  // a house through the block — and each of its walls is as the table of the street it faces has it: the walls facing a
  // row of another street's table get that row's 墙 and 檐 (b.fw [edge, wall code (FACE_WALLS, 0 its own), eave bits (-1
  // its own)] …), on the frames frontage-check finds the rows by (lib/frontageCheck.mjs tableRowFrames), which then judges
  // the row's 墙 and 檐 on the wall facing it. Not the walls that face the row that built it more squarely, nor a row of
  // the same street's table of the next cell (one wall, the conflict list's). Every row whose band the house stands in,
  // first row or not: more than the check reads, never less.
  if (FRONTAGE_TABLES.length) {
    const { giveFaces, settleFaces } = await import('../lib/frontageCheck.mjs');
    lap('giveFaces settleFaces');
    const f = giveFaces(world, PANO_CORE, FRONTAGE_TABLES);
    const st = settleFaces(world, PANO_CORE, FRONTAGE_TABLES);
    log(`[mini] 按面分墙和檐 (B151)：${f.houses} 栋楼 ${f.walls} 面照所临街的现实表行${f.clash ? `；同一面两行记得不一样 ${f.clash} 处（照先到的）` : ''}${f.lostMain.length ? `；朝这条街最正的那面更朝盖楼那条街，没给 ${f.lostMain.length} 处：${f.lostMain.slice(0, 12).join('、')}` : ''}`);
    log(`[mini] 按面分墙和檐，照核对改 (B151)：核对查的 ${st.judged} 面里改了 ${st.set} 面${st.clashes.length ? `；两行记得不一样 ${st.clashes.length} 面（进转角冲突）：${st.clashes.slice(0, 12).join('、')}` : ''}`);
  }
  // 修C (ISSUES R95): the water off the streets before the street's edge is laid: the canals' stubs (a line shorter than
  // it is wide) out, the water's edge standing on a pavement or a carriageway moved out past it; not at the bridges.
  {
    const { waterOffStreets } = await import('../lib/waterOffStreets.mjs');
    lap('waterOffStreets 水让路');
    const wo = waterOffStreets(world);
    log(`[mini] 水让路 (修C, R95)：${JSON.stringify(wo.counts)}`);
    for (const line of wo.log) log(`[mini]   ${line}`);
  }
  // The street's edge last (R77 r12, lib/kerbBand.mjs): cars standing out in the lanes or leaving under 2.5 m, the low kerb
  // railing's gaps at the trees, the street trees out of the walking band and off the fixtures, on the game's geometry.
  {
    const { kerbBand } = await import('../lib/kerbBand.mjs');
    lap('kerbBand 路缘带');
    const kb = kerbBand(world);
    log(`[mini] 路缘带排位 (R77)：${JSON.stringify(kb.counts)}`);
    for (const line of kb.log) log(`[mini]   ${line}`);
  }
  // 修B (ISSUES R94): nothing standing on a narrow lane's asphalt as the game draws it (w/2 + 0.8, surfaceLevels.ts
  // asphaltHalf): the poles, lamps, fixtures and trees put just past its width moved off it, up to the wall, or out.
  {
    const { laneAsphalt } = await import('../lib/laneAsphalt.mjs');
    lap('laneAsphalt 巷子沥青');
    const la = laneAsphalt(world);
    log(`[mini] 巷子沥青上的东西挪开 (修B, R94)：${JSON.stringify(la.counts)}`);
    for (const line of la.log) log(`[mini]   ${line}`);
  }
  // 修C (ISSUES V47): no parked car, e-bike or bike through a tree's trunk, a pole, a lamp or a fixture: slid along the
  // kerb (the e-bikes kept within 0.7 m of it, the cars against it) or, with no spot, taken out.
  {
    const { parkedClear } = await import('../lib/parkedClear.mjs');
    lap('parkedClear 停车让树杆');
    const pc = parkedClear(world);
    log(`[mini] 停着的车让开树杆 (修C, V47)：${JSON.stringify(pc.counts)}`);
    for (const line of pc.log) log(`[mini]   ${line}`);
  }
  // 纸片楼往后加深 (ISSUES B262, 用户 12-16): the thin houses grow back into the free ground behind them, everything else
  // placed (lib/deepenThin.mjs); before the trees leave the houses and the lanes are paved to the walls.
  {
    const { deepenThin } = await import('../lib/deepenThin.mjs');
    lap('deepenThin 纸片楼加深');
    deepenThin(world, { log });
  }
  // 阊门一带补空地 (ISSUES B265, 用户 12-17): the gate's bare ground and the west bank, from a site list drawn on the
  // satellite and panoramas (lib/changmenFill.mjs); before the trees leave the houses.
  {
    const { changmenFill } = await import('../lib/changmenFill.mjs');
    lap('changmenFill 阊门一带补空地');
    changmenFill(world, { log });
  }
  // 环古城步道两边的光地铺草、种绿化 (ISSUES B266, 用户 12-17): after the 阊门 fill, so its houses keep their ground.
  {
    const { moatLawn } = await import('../lib/moatLawn.mjs');
    lap('moatLawn 步道旁铺草');
    moatLawn(world, { log });
  }
  // 丁2 (ISSUES B170): no tree or shrub stands in a building or 填空屋 as the map ends (invariants.mjs 树在楼里, check 5):
  // the estates' hedge shrubs (civicTrees, planted along their yard walls) had been put down before the 现实表's houses
  // came on them, and a few street and yard trees under blocks laid after them; 147 in all. Same reading as the check:
  // the middle inside the footprint, not in a courtyard's hole nor under an arcade (lf), more than 0.3 m in from the walls.
  {
    const G = 10, grid = new Map(), put = (x0, y0, x1, y1, v) => { for (let gx = Math.floor(x0 / G); gx <= Math.floor(x1 / G); gx++) for (let gy = Math.floor(y0 / G); gy <= Math.floor(y1 / G); gy++) { const k = gx + ',' + gy; (grid.get(k) ?? grid.set(k, []).get(k)).push(v); } };
    const segD = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0; return Math.hypot(x - ax - u * dx, y - ay - u * dy); };
    for (const b of world.buildings) {
      if (b.lf) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < b.p.length; k += 2) { x0 = Math.min(x0, b.p[k]); x1 = Math.max(x1, b.p[k]); y0 = Math.min(y0, b.p[k + 1]); y1 = Math.max(y1, b.p[k + 1]); }
      put(x0, y0, x1, y1, { b });
    }
    for (let k = 0; k + 6 < world.infill.length; k += 7) { const h = world.infill.slice(k, k + 5), r = h[3] + h[4]; put(h[0] - r, h[1] - r, h[0] + r, h[1] + r, { h }); }
    const inside = (x, y) => (grid.get(Math.floor(x / G) + ',' + Math.floor(y / G)) ?? []).some(({ b, h }) => {
      if (h) { const [cx, cy, a, hl, hw] = h, c = Math.cos(a), s = Math.sin(a), dx = x - cx, dy = y - cy; return Math.abs(dx * c + dy * s) < hl - 0.3 && Math.abs(-dx * s + dy * c) < hw - 0.3; }
      const P = unflat(b.p);
      if (!pointInRing([x, y], P) || (b.hl ?? []).some((q) => pointInRing([x, y], unflat(q)))) return false;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (segD(x, y, P[j][0], P[j][1], P[i][0], P[i][1]) <= 0.3) return false;
      return true;
    });
    const T = world.trees, keptT = [];
    let shrubs = 0, others = 0;
    for (let i = 0; i + TREE_STRIDE - 1 < T.length; i += TREE_STRIDE) {
      if (inside(T[i], T[i + 1])) { if (T[i + 3] === TREE.SHRUB) shrubs++; else others++; continue; }
      for (let k = 0; k < TREE_STRIDE; k++) keptT.push(T[i + k]);
    }
    T.length = keptT.length;
    for (let i = 0; i < keptT.length; i++) T[i] = keptT[i];
    log(`[mini] 树让楼 (丁2, B170)：楼和填空屋里的灌木去 ${shrubs} 棵、树去 ${others} 棵`);
  }
  log(`[mini] 耗时 现实表行内 (丁2b，秒)：${JSON.stringify(Object.fromEntries(Object.entries(rowT).map(([k, v]) => [k, k === 'rows' ? v : +(v / 1000).toFixed(1)])))}`);
  log(`[mini] 照表清地裁短 (丁2 ①, B170)：${JSON.stringify(trimStats)}${TRIM_ROWS ? '' : '（TRIM_ROWS=0，没裁）'}`);
  if (D2_CLEAR) writeAtomic(process.env.D2_DUMP, JSON.stringify(D2_CLEAR));
  // Stretches of a lane that are walks (阔家头巷 west of 网师园's tablet wall, B249): cut out by place, k 3 步行街, the new
  // pieces on the end of the roads. Here, last but the paving to the walls, not with the road standards: cut there, the
  // roads after it moved one place and every street's shop names and signs, poles and parked cars moved with them
  // (the town's lists are dealt by road number); here the lane's walls, trees and cars stand as they did.
  log(`[mini] 步行段: ${cutWalkStretches(world.roads, (n) => world.names[n], soFar.warp).join('；')}`);
  // 丙3 (ISSUES R91, 用户 11-24): the lanes without pavements paved on to their houses and walls, the very last thing on
  // the map (its walls, houses and trees all there): world.laneAprons, a new key at the end, nothing else changed.
  {
    const ringT = unflat(boundaryOut);
    const la = laneAprons(world, { landmarkAt: landmarkAt(world), keepOff: paveOff, inTown: (x, y) => pointInRing([x, y], ringT) });
    world.laneAprons = la.aprons;
    log(`[mini] 巷子铺到墙根 (丙3, R91)：${JSON.stringify(la.stats)}`);
  }
  return { };
}
