// The five road kinds, the 路面表 cuts, service roads, and 平江路中段.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, log, kept, nameOf, warp, core, vkey, spliceRoads, names, keyOf, roadTableStretches, R9, PASSED_CELLS,
//   CUT_SNAP, OPEN_ONLY_DRAWN, setRoad, addRoad, inTownNew
// Changes (what it changes itself; not what it hands to a function, nor a list's members): R9,
//   kept (by addRoad spliceRoads setRoad)
// Gives: pingjiang
import { TREE } from '../lib/streetscape.mjs';
import { divideStreet } from '../lib/carriageways.mjs';
import { STD, classifyRoads, walkOf } from '../lib/roadStandard.mjs';
import { cutAt as cutWayAt, paveLanes } from '../lib/lanePaving.mjs';
import { closestOnSegment, r1, unflat } from '../lib/geometry.mjs';
import { realStreet } from '../lib/frontageTable.mjs';
import { parseTrees as parseRowTrees } from '../lib/roadTable.mjs';

export function roadStandards(soFar) {
  const { lap, log, kept, nameOf, warp, core, vkey, spliceRoads, names, keyOf, roadTableStretches, R9, PASSED_CELLS,
    CUT_SNAP, OPEN_ONLY_DRAWN, setRoad, addRoad, inTownNew } = soFar;
  lap('road standards');
  // ---------- road standards ----------
  // Every street is one of five kinds, each with one look (lib/roadStandard.mjs, docs/road-standard.md).
  // The kind decides how far back the buildings stand: behind the pavement, or right at the edge of a
  // lane, pedestrian or stone street, whose paving runs on to the walls.
  log(`[mini] road standards: ${JSON.stringify(classifyRoads(kept, nameOf))}`);
  // Lanes paved in brick, as the panoramas show (lib/lanePaving.mjs, ISSUES R61): cut where the paving changes.
  log(`[mini] lane paving: ${JSON.stringify(paveLanes(kept, nameOf, warp))}`);
  // 路面表 by stretch (sweep-plan 第 9 步, ISSUES R65): what a way holds whole — its motor lanes each way (ln) and its surface
  // (s, hb) — set from the table's rows, the way cut where they change (as the lane paving cuts; the first piece keeps the
  // way's place in the list, the rest go on the end). 路面: 沥青 or 砖 on a paved street makes it a lane shut to the town's
  // traffic (nt) without pavements (nw; 太监弄, 北局), 石板 a paved street, 弹石 an old lane's setts, 水泥 poured concrete
  // (hb 5). A dual carriageway's half also takes its middle (m) and a railing for its non-motor lane's belt. 车道数: ln on a street, a dual carriageway's half, or a lane with a centre line (0 leaves the way's own).
  log(`[mini] 路面表切路: ${JSON.stringify(cutByRoadTables(kept))}`);
  lap('service roads');
  // ---------- service roads (辅路) beside a two-way main road, behind a planted belt ----------
  // 西北街 (全景 2019-04, two runs: one down the main road, one down the service road; S r3 西北街断面): from 人民路 east the
  // street is a two-way main road some 7 m wide, one lane each way and a yellow dashed centre line, no edge lines; along its
  // south kerb a belt of clipped red-leaved shrubs (红叶石楠) with whitewashed plane trees and lamps, no railing; beyond it a
  // one-way service road east, 5.5–6 m, a lane and white parking bays along its south kerb; then the pavement and the shops.
  // The belt runs from about x -424 to 186, open at -232..-222 (a lane's mouth) and 138..147 (a works' gate, where the
  // service road's traffic rejoins the main road), the service road running into the 皮市街 / 庭园路 crossing (-150..-125)
  // and on east of it; at 186 the belt ends and the service road joins the main road before 跨塘桥. The map has the street
  // as one way: here it is divided (lib/carriageways.mjs divideStreet), the left of the two copies the main road, the right
  // the service road with the belt along its left (RoadData.vl, greenBelts.ts), centred on the map's line. The lanes that
  // ended on the street keep to their own side of the belt but at the openings and the crossing; the map's own unnamed
  // service way alongside (OSM's, 6–14 m off) goes, the lanes that met it joined to the service road instead.
  // [street, side ('right' of its eastward/northward run), real from, real to, main road width, belt, service road width,
  //  openings (real from..to: the belt open, links across kept), crossings run through (the same), 汀步 (real t: a row of
  //  stepping slabs across the hedge, RoadData.vw; 西北街 -61 just east of a pole, 09002900121904111448549515R h180 2019-04)]
  const SERVICE_ROADS = [['西北街', 'right', -428, 186, 7.0, 1.5, 5.5, [[-232, -222], [138, 147]], [[-150, -125]], [-61]]];
  const SERVICE_TAPER = 15;
  for (const [street, , from, to, mainW, beltW, serviceW, openings, through, stones = []] of SERVICE_ROADS) {
    const real = realStreet(core, street);
    if (!real) { log(`[mini] 辅路 ${street}：现实图里没有这条路`); continue; }
    const at = (t) => warp(t, real.realMid('x', t));
    const [gx0] = at(from), [gx1] = at(to);
    const inRange = (r) => { const mx = (r.p[0] + r.p[r.p.length - 2]) / 2; return mx > Math.min(gx0, gx1) - 0.5 && mx < Math.max(gx0, gx1) + 0.5; };
    const own = kept.filter((r) => nameOf(r.n) === street && r.k <= 1 && !r.o && !r.u && !r.b && r.p.length >= 4 && inRange(r));
    if (!own.length) { log(`[mini] 辅路 ${street}：x ${from}..${to} 没有双向的路段`); continue; }
    const windows = [...openings, ...through].map(([a, b]) => [at(a)[0], at(b)[0]].sort((p, q) => p - q));
    const inWindow = (x) => windows.some(([a, b]) => x >= a - 1 && x <= b + 1);
    // The map's own service way alongside: an unnamed lane (no 无名 key) running parallel within 12 m on the service side.
    const segs = own.flatMap((r) => { const o = []; for (let j = 0; j + 3 < r.p.length; j += 2) o.push(r.p.slice(j, j + 4)); return o; });
    const sideOf = (x, y) => {
      let best = null;
      for (const s of segs) { const c = closestOnSegment(x, y, ...s); if (!best || c[2] < best.d) best = { d: c[2], s, c }; }
      const [ax, ay, bx, by] = best.s, dirX = bx - ax >= 0 ? 1 : -1;
      // (Right of the street's eastward run: south.)
      const cross = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) * dirX;
      return { d: best.d, right: cross < 0, par: Math.abs((bx - ax) / (Math.hypot(bx - ax, by - ay) || 1)) };
    };
    const oldV = new Set();
    let dropped = 0;
    for (let i = kept.length - 1; i >= 0; i--) {
      const q = kept[i];
      if (nameOf(q.n) || q.sk || q.k !== 2 || q.u || q.b || q.p.length < 4) continue;
      let on = 0, all = 0;
      for (let j = 0; j + 3 < q.p.length; j += 2) {
        const [ax, ay, bx, by] = q.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
        for (let s = 0; s < L; s += 2) {
          const x = ax + ((bx - ax) * s) / L, y = ay + ((by - ay) * s) / L, w = sideOf(x, y);
          all++;
          if (w.right && w.d > 2 && w.d < 12 && x > Math.min(gx0, gx1) && x < Math.max(gx0, gx1) && Math.abs((bx - ax) / L) > 0.8) on++;
        }
      }
      if (all < 10 || on < all * 0.5) continue;
      for (let j = 0; j < q.p.length; j += 2) oldV.add(vkey(q.p[j], q.p[j + 1]));
      spliceRoads(i, 1);
      dropped++;
    }
    // Divided: the copies at [right, left] of the line; right the service road, left the main road, the cross section
    // centred on the map's line.
    const total = mainW + beltW + serviceW, dl = total / 2 - mainW / 2, dr = total / 2 - (beltW + serviceW) / 2;
    const before = new Set(kept);
    const s0 = new Map(own.map((r) => [r, r.s]));
    const stats = divideStreet(kept, names, street, [1, 0], () => [dr, dl], { only: (r) => own.includes(r), smooth: false, taper: SERVICE_TAPER });
    const pairs = kept.filter((r) => !before.has(r));
    // (divideStreet puts each way's copies [right, left] on the end, in the order of its ways.)
    const ownOrder = own.filter((r) => !kept.includes(r));
    const mainV = new Set(), serviceV = new Set(), services = [], mains = [];
    pairs.forEach((r, i) => {
      const orig = ownOrder[Math.floor(i / 2)];
      if (orig && s0.get(orig) != null) r.s = s0.get(orig);
      const service = i % 2 === 0;
      for (const k of ['f', 'v', 'vt', 'vs', 'vh', 'vb', 'fo', 'fp', 'pk', 'm', 'kp', 'g']) delete r[k];
      r.ln = 1; r.lt = 1;
      if (service) {
        r.w = r1(beltW + serviceW); r.v = beltW; r.vl = 1; r.vh = 1; r.vt = TREE.PLANE; r.vs = 0.9; r.pk = 2;
        // (Open only over the openings and crossings, cut below.)
        services.push(r);
        for (let j = 0; j < r.p.length; j += 2) serviceV.add(vkey(r.p[j], r.p[j + 1]));
      } else {
        delete r.o;
        r.w = mainW;
        // (The main road's stretches: its centre line and edges as the rows have them; nothing along its south kerb, the
        // belt's and the bays' the service road's.)
        if (r.sg) r.sg = r.sg.map((v, k) => (k % 5 === 4 && v >= 0 ? v & 16 : v));
        mains.push(r);
        for (let j = 0; j < r.p.length; j += 2) mainV.add(vkey(r.p[j], r.p[j + 1]));
      }
    });
    // The lanes that ended on the street reach across the belt only at the openings and the crossings: else each keeps to
    // the carriageway on its own side.
    let unlinked = 0;
    for (const x of kept) {
      if (pairs.includes(x) || x.p.length < 6) continue;
      for (const end of [0, x.p.length - 2]) {
        const nb = end === 0 ? 2 : end - 2, a = vkey(x.p[end], x.p[end + 1]), b = vkey(x.p[nb], x.p[nb + 1]);
        if (!((mainV.has(a) && serviceV.has(b)) || (serviceV.has(a) && mainV.has(b)))) continue;
        if (inWindow((x.p[end] + x.p[nb]) / 2)) continue;
        x.p.splice(end, 2);
        unlinked++;
        break;
      }
    }
    // The lanes that met the map's old service way: on to the service road.
    const nearestService = (x, y) => {
      let best = null;
      for (const r of services) for (let j = 0; j + 3 < r.p.length; j += 2) { const c = closestOnSegment(x, y, ...r.p.slice(j, j + 4)); if (!best || c[2] < best.d) best = { d: c[2], r, j, x: r1(c[0]), y: r1(c[1]) }; }
      return best;
    };
    let rejoined = 0;
    for (const x of kept) {
      if (pairs.includes(x)) continue;
      for (const end of [0, x.p.length - 2]) {
        if (!oldV.has(vkey(x.p[end], x.p[end + 1])) || x.p.length < 4) continue;
        const nb = end === 0 ? 2 : end - 2;
        // (Its next point already on the service road or the main road: the old end was a stub beyond it.)
        if (x.p.length >= 6 && (serviceV.has(vkey(x.p[nb], x.p[nb + 1])) || mainV.has(vkey(x.p[nb], x.p[nb + 1])))) { x.p.splice(end, 2); rejoined++; continue; }
        const best = nearestService(x.p[end], x.p[end + 1]);
        if (!best || best.d > 15) continue;
        const { r, j } = best;
        let v = [[r.p[j], r.p[j + 1]], [r.p[j + 2], r.p[j + 3]]].find(([vx, vy]) => Math.hypot(vx - best.x, vy - best.y) < 1);
        if (!v) { r.p.splice(j + 2, 0, best.x, best.y); v = [best.x, best.y]; serviceV.add(vkey(...v)); }
        if (end === 0) x.p.unshift(...v); else x.p.push(...v);
        rejoined++;
      }
    }
    // The belt open (fo) exactly over the openings and the crossings run through, and nowhere else: each window's ends cut
    // into whichever service pieces they fall in, a window spanning two pieces cutting both — not where the map's own
    // pieces happened to part (E3 138～147 drawn at 143～151, r3).
    // (Each window's ends where the street's line at them falls square onto the service road, not at the line's own x: the
    // service road runs 3.4 m off a slanting street, and the line's x put the opening's east end 0.8 m short of where the
    // road table looks, D3-西北街-路面 12, B156 r8. An opening — the lane across the belt — at least 6 m of game road: the
    // map squeezes 西北街's 10 m there into 2.8 m, too narrow to turn through.)
    const OPENING_MIN = 6;
    const cutWindows = [...openings.map((w) => [w, true]), ...through.map((w) => [w, false])].map(([[ta, tb], isOpening]) => {
      const feet = [ta, tb].map((t) => { const [x, y] = at(t), f = nearestService(x, y); return f ? f.x : x; }).sort((p, q) => p - q);
      if (isOpening && feet[1] - feet[0] < OPENING_MIN) { const c = (feet[0] + feet[1]) / 2; return [c - OPENING_MIN / 2, c + OPENING_MIN / 2]; }
      return feet;
    });
    let opened = 0;
    for (const [a, b] of cutWindows) {
      for (const r of [...services]) {
        const cum = [0];
        for (let j = 2; j < r.p.length; j += 2) cum.push(cum[cum.length - 1] + Math.hypot(r.p[j] - r.p[j - 2], r.p[j + 1] - r.p[j - 1]));
        const L = cum[cum.length - 1];
        const cutAtX = (gx) => { for (let j = 0; j + 3 < r.p.length; j += 2) { const xa = r.p[j], xb = r.p[j + 2]; if ((xa - gx) * (xb - gx) <= 0 && xa !== xb) return cum[j / 2] + ((gx - xa) / (xb - xa)) * (cum[j / 2 + 1] - cum[j / 2]); } return null; };
        const cuts = [cutAtX(a), cutAtX(b)].filter((c) => c != null && c > 0.5 && c < L - 0.5).sort((u, v) => u - v);
        const parts = cuts.length ? cutWayAt(r.p, cuts) : [r.p];
        const midX = (p) => (p[0] + p[p.length - 2]) / 2;
        if (!parts.some((p) => midX(p) > a && midX(p) < b)) continue;
        const made = parts.map((p) => ({ ...r, p, ...(midX(p) > a && midX(p) < b ? { fo: 1 } : {}) }));
        spliceRoads(kept.indexOf(r), 1, ...made);
        services.splice(services.indexOf(r), 1, ...made);
        opened++;
      }
    }
    // (汀步: on the service piece the point falls square onto, for greenBelts.ts to open the hedge there.)
    for (const t of stones) { const f = nearestService(...at(t)); if (f) f.r.vw = [...(f.r.vw ?? []), f.x, f.y]; }
    // The service road's stretches: no centre line nor edge lines, bays along its kerb (right of travel).
    for (const r of services) {
      let L = 0;
      for (let j = 2; j < r.p.length; j += 2) L += Math.hypot(r.p[j] - r.p[j - 2], r.p[j + 1] - r.p[j - 1]);
      r.sg = [0, r1(L + 1), 0, 0, r.fo ? 0 : r.o > 0 ? 2 : 4];
      // (No bays in an opening, past the stretches too: the table's stretches cut later cover only part of a short piece
      // and leave the rest to the way's own pk, E3 138～147, r3.)
      if (r.fo) delete r.pk;
    }
    log(`[mini] 辅路 ${street}: ${JSON.stringify(stats)}, 主路 ${mains.length} 段, 辅路 ${services.length} 段, 隔开绿化带外的路口 ${unlinked}, 原有的辅路 ${dropped} 条去掉、接过去的巷 ${rejoined}, 开口 ${opened}`);
  }
  // Stubs past a 路面表's end that run on into the cross street's carriageway at the way's end, by name and where the stub
  // begins (the table's end): they go with the table's last piece (cutByRoadTables). Only these: 113 such short pieces are
  // in town, 4 of them a table's tail (河沿下塘, 三茅观巷, 无名31 left, 待办 ⑤), red7 批四 R86.
  function cutByRoadTables(roads) {
    const STUB_JOINS = [['官太尉桥', 511.8, -108.7]];
    const stats = { ways: 0, cut: 0, ln: 0, surface: 0, cement: 0 };
    const BOND = { 人字纹: 1, 横排错缝: 2, 顺排: 3, 老砖: 4 };
    // (two: a row of one lane or more each way on a way the map has one-way, o without m, and no other way of the street
    // alongside it running the other way (a pair of one-way ways, 王天井巷's, is the street's two halves): the table says
    // the street runs both ways, as 车道数 0 is a one-way street's, B146. Only a row with a line or nothing down its middle:
    // a 绿化带 or 护栏 there is a dual carriageway's half, 干将路's, its other half across the river up to 40 m off.)
    // (lone: a one-way row on a dual carriageway's half (o and m) with no other half of its street alongside — the map
    // has the street as one way there, drawn as a half against a yellow line: 临顿路 south of 建新巷 and 凤凰街 north of
    // 鹅颈湾, one road one way all across, F5/F6. The row makes it the whole road: m goes, o by the row's direction.)
    // (bt: a 绿化带 row's 行道树 on the side a half's belt is (its right, vl its left) is the belt's trees, vt: 无 takes them
    // out and keeps the hedge, a kind of another name plants that kind — 临顿路 E5 200..410, whose east belt is 红叶石楠 only
    // and the game planted camphors in it; its 杂树 rows, and 人民路's, read camphors and planes. Read by roadCheck since
    // r11; before, the belt's right-side trees went uncounted and build-mini's 行道树 pass planted the row's kind on the
    // pavement beside them, a second row in the walkers' way, r11 diag A, ISSUES R77.)
    const BELT_KIND = { 法桐: TREE.PLANE, 香樟: TREE.CAMPHOR, 银杏: TREE.GINKGO_GOLD_STREET, 杂树: TREE.MAPLE };
    const beltName = (vt) => (vt == null ? '无' : vt === TREE.PLANE || vt === TREE.PLANE_STREET ? '法桐' : vt === TREE.CAMPHOR || vt === TREE.CAMPHOR_STREET ? '香樟' : vt === TREE.GINKGO || vt === TREE.GINKGO_GOLD || vt === TREE.GINKGO_GOLD_STREET ? '银杏' : '杂树');
    const beltTree = (way, r) => {
      if (!way.o || !way.v || r.机非分隔 !== '绿化带') return null;
      const tv = parseRowTrees(r.行道树);
      if (!tv) return null;
      if (tv.both) return tv.both;
      const n = way.p.length, j = Math.min((n >> 2) << 1, n - 4);
      const dx = (way.p[j + 2] - way.p[j]) * way.o, dy = (way.p[j + 3] - way.p[j + 1]) * way.o;
      // (The belt's side: right of travel, (dy, -dx); a service road's on its left.)
      const [bx, by] = way.vl ? [-dy, dx] : [dy, -dx];
      let side = null, best = -Infinity;
      for (const k of Object.keys(tv)) { const [cx, cy] = COMPASS[k]; if (cx * bx + cy * by > best) { best = cx * bx + cy * by; side = k; } }
      return tv[side];
    };
    const want = (r, codes, oneway, two = false, lone = false, way = null) => ({ kerb: codes?.[2] ?? -1, ln: +r.车道数 || 0, surface: r.路面, hb: r.路面 === '砖' ? BOND[r.铺法] ?? 2 : r.路面 === '水泥' ? 5 : 0, centre: r.中线, split: r.机非分隔, ...(oneway ? { oneway } : {}), ...(oneway && lone ? { lone: 1 } : {}), ...(two && +r.车道数 >= 1 && !oneway && PAINTED.has(r.中线) ? { two: 1 } : {}), ...(way && beltTree(way, r) ? { bt: beltTree(way, r) } : {}) });
    // (单行: the way's direction of travel, o 1 along its points or -1 against, by its ends against the compass; +y north.)
    const COMPASS = { 东: [1, 0], 西: [-1, 0], 南: [0, -1], 北: [0, 1] };
    const PAINTED = new Set(['单黄虚', '单黄实', '双黄实', '黄虚实', '白虚', '无']);
    /** What a row makes of a way (in place); 'cement' when it can't be drawn. */
    const apply = (r, w) => {
      if (w.surface === '沥青' || w.surface === '砖' || w.surface === '水泥') {
        if (r.s === STD.PEDESTRIAN || r.s === STD.STONE || r.s === STD.OLD_LANE) { if (r.s === STD.PEDESTRIAN) { r.nt = 1; r.nw = 1; if (r.k > 2) r.k = 2; } r.s = STD.LANE; }
        if (w.hb !== (r.hb ?? 0)) { if (w.hb) r.hb = w.hb; else delete r.hb; delete r.hs; }
      } else if (w.surface === '石板' && r.s !== STD.PEDESTRIAN && r.s !== STD.STONE) { r.s = STD.PEDESTRIAN; delete r.hb; delete r.hs; }
      else if (w.surface === '弹石' && r.s !== STD.OLD_LANE) { r.s = STD.OLD_LANE; delete r.hb; delete r.hs; }
      // (Made two-way, its non-motor lane and belt still read by the row as the one-way way had them: 西北街's 无 at
      // its junctions, D3 E3.)
      const wasOneWay = !!r.o;
      if (w.two && r.o && !r.m) delete r.o;
      const lane = r.s >= STD.LANE;
      if (w.lone && !lane && r.o && r.m) {
        const [dx, dy] = COMPASS[w.oneway], n = r.p.length;
        delete r.m;
        r.o = (r.p[n - 2] - r.p[0]) * dx + (r.p[n - 1] - r.p[1]) * dy >= 0 ? 1 : -1;
      }
      // (A lane's one-way row too, where cars drive (k ≤ 2): 花街巷 C6, 大儒巷's west mouth E5; not a street closed to
      // them, 宫巷 north of 富仁坊巷 (k 3, R37: its 8:00–23:00 no-motor sign, the one-way list marks it), one-ways r7 批三.)
      if (w.oneway && r.k <= 2 && !r.o && !r.m) {
        const [dx, dy] = COMPASS[w.oneway], n = r.p.length;
        r.o = (r.p[n - 2] - r.p[0]) * dx + (r.p[n - 1] - r.p[1]) * dy >= 0 ? 1 : -1;
        delete r.ln;
      }
      if (w.ln && !lane) { r.ln = w.ln; r.lt = 1; }
      // (A two-way lane: the table's count, 0 a lane not split by direction, 1 one each way — its centre line painted or,
      // at a junction's mouth, the approach's.)
      if (lane && (!r.o || r.m)) { if (w.ln) r.ln = w.ln; else delete r.ln; }
      // A dual carriageway's half: what is down the middle (m: 1 a railing, 2 drawn together across a painted line, 3
      // flower boxes; a belt is its own geometry and stays), and a railing in place of its non-motor lane's belt.
      if (r.o && r.m) {
        if (PAINTED.has(w.centre)) r.m = 2;
        else if (w.centre === '护栏') r.m = 1;
        else if (w.centre === '花箱护栏') r.m = 3;
      }
      if (wasOneWay && r.f && w.split === '护栏') { delete r.v; delete r.fp; }
      // (绿化带 on a bridge whose profile folded its belt into a painted non-motor lane (vb): the belt planted again out of
      // that lane, the motor lanes where they were — 乐桥's pink flower bed and 临顿路's belt over its culvert by 西北街,
      // 全景 908124704864AP, 4080928570035R; R70.)
      if (wasOneWay && r.f && w.split === '绿化带' && r.vb && !r.v && r.f - r.vb >= 1.5) { r.v = r.vb; r.f = r1(r.f - r.vb); delete r.fp; }
      // (划线: only painted off, no belt nor railing: 人民路 758..846 north of 沙皮巷, D4.)
      if (wasOneWay && r.f && w.split === '划线') { delete r.v; r.fp = 1; }
      // (无: the belt and the non-motor lane open, as at a junction or a crossing through the belt, 人民路 2022. Over a short
      // stretch (open, ≤ 30 m) they open only as drawn, fo: the lanes keep their place, as through a junction — with f and
      // v gone the motor lanes had stepped out by the belt's and the lane's width and back, an S in 人民路 at (-142,-56) and
      // bus shelter 843 left on the carriageway, R70.)
      if (wasOneWay && r.f && w.split === '无') { if (w.open) r.fo = 1; else { delete r.f; delete r.v; delete r.fp; delete r.fo; } }
      else if (w.split && w.split !== '无') delete r.fo;
      if (w.bt && r.v && w.bt !== beltName(r.vt)) {
        if (w.bt === '无') { delete r.vt; delete r.vs; } else { r.vt = BELT_KIND[w.bt]; delete r.vs; }
      }
      // (A dual carriageway's half railed along its kerb, kp, where the table has no railing: 干将路 at its junctions and
      // crossings, where the panorama's railing stops, T47; roadCheck reads kp 护栏.)
      if (r.o && r.kp && (!r.f || r.fo) && w.split === '无') delete r.kp;
      // Bays along the kerb (pk), which traffic keeps clear of (turnLanes.ts carLanes): a half's on its kerb (right of
      // travel), a two-way street's both sides or none (one side only can't be said: its own). lt holds it through laneCounts.
      if (w.kerb >= 0 && r.s <= STD.STREET) {
        const bits = w.kerb & 6;
        if (r.o) { if (bits & (r.o > 0 ? 2 : 4)) r.pk = 1; else delete r.pk; }
        else if (bits === 6) r.pk = 1;
        else if (!bits) delete r.pk;
        r.lt = 1;
      }
      return null;
    };
    // (A street's count is held through laneCounts by lt, so a row setting it on a street always counts as a change.)
    const changes = (way, w) => { const c = { ...way }; delete c.lt; apply(c, w); const held = c.lt === 1; delete c.lt; const o = { ...way }; delete o.lt; return JSON.stringify(c) !== JSON.stringify(o) || (held && way.s <= STD.STREET); };
    // Vertices ways of two streets use (or an unnamed way and another): the junctions; a street's own pieces meeting end
    // to end aren't one.
    const users = new Map();
    roads.forEach((r, i) => {
      for (let j = 0; j + 1 < r.p.length; j += 2) {
        const k = `${r.p[j]},${r.p[j + 1]}`;
        if (!users.has(k)) users.set(k, new Set());
        users.get(k).add(nameOf(r.n) || `#${i}`);
      }
    });
    const junctions = [...users].filter(([, n]) => n.size >= 2).map(([k]) => k.split(',').map(Number));
    const junctionAt = (x, y, R) => junctions.some(([jx, jy]) => Math.abs(jx - x) < R && Math.abs(jy - y) < R && Math.hypot(jx - x, jy - y) < R);
    const pointAlongWay = (p, s) => {
      let t = 0;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const L = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
        if (t + L >= s) { const f = L ? (s - t) / L : 0; return [p[i] + (p[i + 2] - p[i]) * f, p[i + 1] + (p[i + 3] - p[i + 1]) * f]; }
        t += L;
      }
      return [p[p.length - 2], p[p.length - 1]];
    };
    // (A one-way way's other half: another way of its street within 60 m alongside it, one-way the other way — 干将路's
    // halves are up to 40 m apart either side of 干将河.)
    // (any: a half of a dual carriageway too, m set: whether its other half is there at all.)
    const pairedOneWay = (way, any = false) => {
      if (!way.o || (way.m && !any)) return false;
      const n = way.p.length, mid = (n >> 2) << 1, j = Math.min(mid, n - 4);
      const [ax, ay, bx, by] = way.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay) || 1, ux = ((bx - ax) / L) * way.o, uy = ((by - ay) / L) * way.o;
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      return roads.some((q) => {
        if (q === way || !q.o || keyOf(q) !== keyOf(way) || Math.abs(q.p[0] - mx) > 2000) return false;
        for (let i = 0; i + 3 < q.p.length; i += 2) {
          const [px, py, d] = closestOnSegment(mx, my, ...q.p.slice(i, i + 4));
          if (d > 60 || d < 0.5) continue;
          // (Abeam, for a half: not a piece of the other half ending 30 m on, past the junction where the street goes one
          // way only — 临顿路's northbound half stops at 建新巷.)
          if (any && Math.abs((px - mx) * ux + (py - my) * uy) > d * 0.5) continue;
          const ql = Math.hypot(q.p[i + 2] - q.p[i], q.p[i + 3] - q.p[i + 1]) || 1;
          if ((((q.p[i + 2] - q.p[i]) * ux + (q.p[i + 3] - q.p[i + 1]) * uy) / ql) * q.o < -0.8) return true;
        }
        return false;
      });
    };
    for (const [way, list] of roadTableStretches(roads)) {
      stats.ways++;
      // (Not a cutting's service road, gn: it runs one way beside its half, 乐桥, R70.)
      const two = !!way.o && !way.m && way.gn == null && !pairedOneWay(way), lone = !!way.o && !!way.m && !pairedOneWay(way, true);
      // Runs of rows that make the same of the way; a run that changes nothing is the way's own (null).
      const runs = [];
      for (const q of list) {
        const w = want(q.r, q.codes, q.oneway, two, lone, way), eff = changes(way, w) ? w : null, key = JSON.stringify(eff && [eff.ln, eff.surface, eff.hb, eff.centre, eff.split, eff.kerb, eff.oneway, eff.two, eff.bt]), last = runs[runs.length - 1];
        if (last && last.key === key && q.from - last.to < 3) { last.to = q.to; last.cells.add(q.cell); }
        else runs.push({ key, w: eff, from: q.from, to: q.to, cells: new Set([q.cell]) });
      }
      if (runs.every((x) => !x.w)) continue;
      let L = 0;
      for (let i = 2; i < way.p.length; i += 2) L += Math.hypot(way.p[i] - way.p[i - 2], way.p[i + 1] - way.p[i - 1]);
      // Pieces along the way: [from, what]; before the first run, between runs and after the last the way's own.
      const pieces = [];
      // (rows: a piece the table has rows for; a null piece without is beyond the table's ends or in a 无资料 stretch.)
      // (gap: where a row-less stretch at the end of a piece begins.)
      const add = (from, w, rows = false, cells = []) => {
        const last = pieces[pieces.length - 1];
        if (last && last.key === JSON.stringify(w)) { last.rows ||= rows; for (const c of cells) last.cells.add(c); if (rows) delete last.gap; else last.gap ??= from; return; }
        pieces.push({ from, w, key: JSON.stringify(w), rows, cells: new Set(cells), ...(rows ? {} : { gap: from }) });
      };
      add(0, null);
      let at = 0;
      for (const run of runs) {
        const a = Math.max(0, run.from), b = Math.min(L, run.to);
        if (a - at > 2) add(at, null);
        add(pieces.length === 1 && !pieces[0].w && a <= 2 ? 0 : a, run.w, true, run.cells);
        at = b;
      }
      if (L - at > 2) add(at, null);
      if (pieces[1] && pieces[1].from === 0) pieces.shift();
      // (No piece under 3 m: it goes with the piece before it.)
      const kept = [];
      for (const p of pieces) {
        // (A row's last metres at the way's end, after a stretch the tables leave as the way's own: 3 m of it all the
        // same, taken from that stretch, so the row reads what it says there: 颜家巷 420..437's asphalt on the last 2.4 m of
        // the brick way at 碧凤坊一弄, after 无资料 300..420, E5.)
        if (kept.length && L - p.from < 3 && p.w && !kept[kept.length - 1].w && kept[kept.length - 1].gap != null && L - kept[kept.length - 1].gap >= 6) { kept.push({ ...p, from: L - 3, gap: undefined }); continue; }
        // (The stub past a table's end to the junction at the way's end, all of it inside the cross street's carriageway, goes
        // with the table's last piece — only where listed, STUB_JOINS: 官太尉桥's -91 「到干将东路口」 fell 3.7 m short of
        // 干将东路's centre line (half 5.85 m), past the 3 m that moves a cut; the junction's cut capped at 0.45 of 3.7 m began
        // the bikes' right turn inside the carriageway, beyond their lane, and they turned back 161° (513,-106), red7 批四 R86.)
        if (kept.length && !p.w && !p.rows && kept[kept.length - 1].rows && L - p.from <= 6 && STUB_JOINS.some(([n, x, y]) => nameOf(way.n) === n && Math.hypot(pointAlongWay(way.p, p.from)[0] - x, pointAlongWay(way.p, p.from)[1] - y) < 1.5)) {
          R9.stubJoins = (R9.stubJoins ?? 0) + 1;
          log(`[mini] 路口短头并进表尾：${nameOf(way.n)} (${pointAlongWay(way.p, p.from).map(r1)}) 到路口 ${(L - p.from).toFixed(1)} m`);
          continue;
        }
        // (A piece under 3 m before this one takes this one's when this one has the table's rows: 大王家巷's first 2.8 m of
        // asphalt at a lane's mouth had swallowed the 82 m of brick after it, D3, B146. Past the table's end or in a 无资料
        // stretch the short row keeps its own: 前同仁街 -742..-734's brick.)
        if (kept.length && (p.from - kept[kept.length - 1].from < 3 || L - p.from < 3)) { if (L - p.from < 3) continue; const q = kept[kept.length - 1]; if (p.rows) q.w = p.w; else q.w = q.w ?? p.w; q.rows ||= p.rows; q.cells = new Set([...q.cells, ...p.cells]); continue; }
        kept.push({ ...p, cells: new Set(p.cells) });
      }
      kept[0].from = 0;
      // (No cut within 8 m of a junction on a street with pavements — a short piece by a junction trims its pavement's
      // corner — nor 3 m on one without: a way ending at a junction's vertex makes the junction's fill under it,
      // junctionFills.ts, reach out over what stands at the corner. Such a cut moves along to the nearest place clear of
      // it, between its neighbours and 3 m from each; with no room, it goes and the two pieces run on as the longer.)
      // (A 大马路's half of a dual carriageway changing only what is down its middle (a railing, a painted line) keeps its kerb and
      // pavement either side of the cut: 3 m, as a street without pavements. 人民路's railing by 马大篡巷 began 4 m into
      // the painted stretch south of it, and ran 14 m on past an unnamed lane's mouth north of it, D4.)
      const sameButMiddle = (a, b) => a && b && a.ln === b.ln && a.surface === b.surface && a.hb === b.hb && a.split === b.split && a.kerb === b.kerb;
      // (Nor a one-way half with a non-motor lane changing only what parts the bikes off — a belt, a painted line, none —
      // the kerb and the bays the same: 3 m. 景德路's south belt and 白塔西路's by a hospital's gate had run on as no split,
      // 8 m of an unnamed lane's mouth leaving no room, C5 19, E3 11.)
      const onlySplit = (a, b) => a && b && a.ln === b.ln && a.surface === b.surface && a.hb === b.hb && a.centre === b.centre && ((a.kerb ?? 0) & 6) === ((b.kerb ?? 0) & 6);
      for (let i = kept.length - 1; i > 0; i--) {
        const at = kept[i].from, lo = kept[i - 1].from + 3, hi = (kept[i + 1]?.from ?? L) - 3;
        const clear = walkOf(way) && !(way.o && way.m && way.s === STD.MAIN && sameButMiddle(kept[i - 1].w, kept[i].w)) && !(way.o && way.f && onlySplit(kept[i - 1].w, kept[i].w)) ? 8 : 3;
        if (!junctionAt(...pointAlongWay(way.p, at), clear)) continue;
        let moved = null;
        // (Into a stretch the tables have no rows for first — 无资料, or past the table's end — so the table's
        // row next to it keeps what it says: 颜家巷 420..437's asphalt by 碧凤坊一弄's mouth after its 无资料 stretch, E5.)
        let order = !kept[i - 1].w && !kept[i - 1].rows && kept[i].w ? [-1, 1] : [1, -1];
        // (A passed cell's piece against another cell's table: the cut moves into the other's only, and with no room
        // the two run on as the passed one. D4's new 人民路 table had moved D5's cut by 马大篡巷 into D5's last rows, T45.)
        const passed = (q) => [...q.cells].some((c) => PASSED_CELLS.has(c));
        const pinPrev = passed(kept[i - 1]) && kept[i].rows && !passed(kept[i]), pinNext = passed(kept[i]) && kept[i - 1].rows && !passed(kept[i - 1]);
        if (pinPrev) order = [1];
        else if (pinNext) order = [-1];
        for (let d = 1; d <= 15 && moved == null; d++) for (const c of order.map((sg) => at + sg * d)) if (c > lo && c < hi && !junctionAt(...pointAlongWay(way.p, c), clear)) { moved = c; break; }
        // (Else at the junction's own vertex, where the way already meets the cross street: the change of stretch at a
        // lane's mouth, 人民路 at 九胜巷 R65.)
        if (moved == null) {
          let t = 0, best = null;
          for (let j = 2; j < way.p.length - 2; j += 2) {
            t += Math.hypot(way.p[j] - way.p[j - 2], way.p[j + 1] - way.p[j - 1]);
            if (t > lo && t < hi && Math.abs(t - at) <= 15 && !(pinPrev && t < at) && !(pinNext && t > at) && junctionAt(way.p[j], way.p[j + 1], 0.01) && (best == null || Math.abs(t - at) < Math.abs(best - at))) best = t;
          }
          moved = best;
          if (best != null) stats.atJunction = (stats.atJunction ?? 0) + 1;
        }
        // (Moved into a row of the table's while the stretch on the other side is the way's own and short — the stub
        // between the table's end and the junction — the row's piece takes the stub instead: 邵磨针巷 166..141's slabs up to
        // 观前街, D5.)
        const nullBefore = !kept[i - 1].w && !kept[i - 1].rows && kept[i].w, nullAfter = kept[i - 1].w && !kept[i].w && !kept[i].rows;
        const stub = nullBefore ? at - kept[i - 1].from : nullAfter ? (kept[i + 1]?.from ?? L) - at : Infinity;
        const mergeCells = () => { for (const c of kept[i].cells) kept[i - 1].cells.add(c); };
        if (moved != null && stub <= 15 && ((nullBefore && moved > at) || (nullAfter && moved < at))) {
          if (nullBefore) kept[i - 1].w = kept[i].w;
          mergeCells();
          kept.splice(i, 1);
          stats.stubs = (stats.stubs ?? 0) + 1;
        } else if (moved != null) kept[i].from = moved;
        else {
          // (The two pieces run together as the longer of them; a passed cell's against a neighbour's, as the passed one.)
          if (pinNext || (!pinPrev && (kept[i + 1]?.from ?? L) - at > at - kept[i - 1].from)) kept[i - 1].w = kept[i].w;
          if (pinPrev || pinNext) stats.pinned = (stats.pinned ?? 0) + 1;
          mergeCells();
          kept.splice(i, 1);
        }
      }
      // (A short stretch (≤ 30 m) the tables have no rows for — a junction's mouth, the stub to the way's end — beside a
      // piece of rows runs on with that piece's lane count, and two-way if it is made two-way: else the lanes jumped at the
      // cut, cars cut across the belt (养育巷 at 干将西路), and 王天井巷's two-way stretch ran into 5 m of one-way between
      // 景德路's halves, its northbound lane cut off (R70).)
      for (let i = 0; i < kept.length; i++) {
        const p = kept[i];
        if (p.w || p.rows || (kept[i + 1]?.from ?? L) - p.from > 30) continue;
        const n = [kept[i - 1], kept[i + 1]].find((q) => q?.w && q.rows && (q.w.ln || q.w.two));
        if (!n) continue;
        const w = { kerb: -1, ln: n.w.ln, ...(n.w.two ? { two: 1 } : {}) };
        if (changes(way, w)) { p.w = w; stats.inherited = (stats.inherited ?? 0) + 1; }
      }
      if (process.env.CUT_DEBUG && process.env.CUT_DEBUG.split(',').includes(nameOf(way.n))) log(`[mini] 切路 ${nameOf(way.n)} ${JSON.stringify(way.p.slice(0, 4))} L ${L.toFixed(1)} runs ${JSON.stringify(runs.map((x) => [+x.from.toFixed(1), +x.to.toFixed(1), x.w?.ln, x.w?.centre, x.w?.split, x.w?.kerb]))} pieces ${JSON.stringify(pieces.map((x) => [x.from, x.w?.surface]))} kept ${JSON.stringify(kept.map((x) => [+x.from.toFixed(1), x.w?.surface, x.w?.ln, x.w?.centre, x.w?.split, x.w?.kerb]))} o ${way.o} m ${way.m}`);
      // (Snapped to a vertex within CUT_SNAP: no stub of a few centimetres at a cut, whose rounded end turns the lane
      // a few degrees and back, an S-bend: 0.5 m left 乐桥's slip road a 0.54 m stub at (-116,-258), R70.)
      const parts = kept.length > 1 ? cutWayAt(way.p, kept.slice(1).map((p) => p.from), CUT_SNAP) : [way.p];
      const k = roads.indexOf(way);
      const made = parts.map((p) => ({ ...way, p }));
      roads[k] = made[0];
      roads.push(...made.slice(1));
      stats.cut += made.length - 1;
      // (Each part takes the piece it starts in, not the piece of its index: cutWayAt drops a cut that falls on a vertex
      // of the way (a cut moved onto a junction's vertex), and every piece after it had gone one part along: 人民路's
      // southbound half by 马大篡巷 drew the railing of 512..548 over 450..512 and a single yellow line in its place, D4.)
      let startAt = 0;
      const starts = parts.map((q) => { const a = startAt; for (let j = 2; j < q.length; j += 2) startAt += Math.hypot(q[j] - q[j - 2], q[j + 1] - q[j - 1]); return a; });
      made.forEach((r, i) => {
        let piece = kept[0], pi = 0;
        kept.forEach((q, j) => { if (q.from <= starts[i] + CUT_SNAP + 0.1) { piece = q; pi = j; } });
        const w = piece?.w;
        if (!w) return;
        const before = JSON.stringify([r.s, r.hb, r.ln, r.m, r.v, r.pk, r.o]);
        // (A short piece's 无 opens the belt only as drawn, R70.)
        const short = (kept[pi + 1]?.from ?? L) - piece.from <= OPEN_ONLY_DRAWN;
        apply(r, short && w.split === '无' ? { ...w, open: 1 } : w);
        if (r.fo) stats.openDrawn = (stats.openDrawn ?? 0) + 1;
        if (w.hb === 5) stats.cement++;
        if (r.o && !way.o) stats.oneway = (stats.oneway ?? 0) + 1;
        if (way.m && !r.m && w.lone) { stats.wholeOneWay = (stats.wholeOneWay ?? 0) + 1; (stats.wholeOneWayOn ??= new Set()).add(keyOf(way)); }
        if (!r.o && way.o) { stats.twoWay = (stats.twoWay ?? 0) + 1; (stats.twoWayOn ??= new Set()).add(keyOf(way)); }
        if (JSON.stringify([r.s, r.hb, r.ln, r.m, r.v, r.pk, r.o]) !== before) stats.surface++;
      });
    }
    if (stats.twoWayOn) stats.twoWayOn = [...stats.twoWayOn].join('、');
    if (stats.wholeOneWayOn) stats.wholeOneWayOn = [...stats.wholeOneWayOn].join('、');
    return stats;
  }

  lap('平江路中段');
  // ---------- 平江路中段: no cars on it, few in its lanes; bridges boats pass under (用户 11-06, ISSUES B129) ----------
  // The town's cars came down the lanes to 平江路, found it closed to them and turned round on its slabs. The lanes
  // that meet it from 干将路 to 白塔东路 now stop the town's traffic short of it: the last stretch of each and the bridges
  // over 平江河 are behind a "gate" (nt, as 苏州大学's roads; the player may still drive in), and cars come down the
  // quarter's lanes only now and then (fc). Its rowed tourist boats pass under the lanes' bridges, so those stand a
  // flight of steps up on stone piers, level across the water (bf, as 阊门's north footbridge; 全景 2014-08 东潘儒巷 #4:
  // granite steps up to a slab bridge), not flat at the street.
  const pingjiang = (() => {
    const own = kept.filter((r) => nameOf(r.n) === '平江路');
    const [, yMin] = warp(960, -45), [, yMax] = warp(760, 1070);
    const mid = own.filter((r) => unflat(r.p).some(([, y]) => y > yMin - 5 && y < yMax + 5));
    const segs = mid.flatMap((r) => { const s = []; for (let i = 0; i + 3 < r.p.length; i += 2) s.push(r.p.slice(i, i + 4)); return s; });
    const dist = (x, y) => Math.min(...segs.map(([ax, ay, bx, by]) => closestOnSegment(x, y, ax, ay, bx, by)[2]));
    const verts = new Set(mid.flatMap((r) => unflat(r.p).map(([x, y]) => `${x},${y}`)));
    return { own, mid, segs, dist, verts, yMin, yMax };
  })();
  {
    const stats = { gated: 0, cut: 0, bridges: 0, quiet: 0, split: 0 };
    const LAST = 10;
    // A lane that crosses 平江路 (shares a vertex with it partway along: 胡厢使巷 by its canal) is cut in two there first,
    // so each half ends on it.
    for (let i = 0; i < kept.length; i++) {
      const r = kept[i];
      if (r.k > 2 || r.u || nameOf(r.n) === '平江路') continue;
      const pts = unflat(r.p);
      const at = pts.findIndex(([x, y], j) => j > 0 && j < pts.length - 1 && pingjiang.verts.has(`${x},${y}`));
      if (at < 0) continue;
      setRoad(i, { ...r, p: pts.slice(0, at + 1).flat() });
      addRoad({ ...r, p: pts.slice(at).flat() });
      stats.split++;
      i--;
    }
    for (let i = 0; i < kept.length; i++) {
      const r = kept[i];
      if (r.k > 2 || r.u || nameOf(r.n) === '平江路' || nameOf(r.n) === '干将东路' || nameOf(r.n) === '白塔东路') continue;
      const pts = unflat(r.p), first = pingjiang.verts.has(`${pts[0][0]},${pts[0][1]}`), last = pingjiang.verts.has(`${pts[pts.length - 1][0]},${pts[pts.length - 1][1]}`);
      // A bridge over 平江河 into 平江路 (its piece ends within a few metres of it).
      const near = Math.min(pingjiang.dist(...pts[0]), pingjiang.dist(...pts[pts.length - 1]));
      if (r.b && near < 12) {
        // (Half a metre up: two or three steps at each end, not a flight across the street; the awning of a tour
        // boat, 1.4 m over the water, still clears the slab. pj_commons_18, pj_pano_钮家巷口, B235.)
        // (A slab bridge some 3.5 m across, not the lane's full width: 积庆桥 had come out 8 m wide in 大儒巷's tarmac,
        // a square of road over the river; pj_commons_18 _19, 盲看 b235, B236. 积庆桥 (大儒巷) and 众安桥 (悬桥巷) are wide
        // and level in the sources, 7–8 m: they keep their lane's width, a parapet narrower than the lane end it meets
        // standing in that lane's roadway (bridge-rails); B237, landmarks.md 平江路 桥名对照.)
        r.nt = 1; r.bf = 1; r.bh = 0.5; if (!['大儒巷', '悬桥巷'].includes(nameOf(r.n))) r.w = Math.min(r.w, 3.6);
        stats.bridges++;
        continue;
      }
      if (!first && !last) continue;
      // The stretch next to 平江路, LAST metres or the whole piece if it's short, behind the "gate".
      let L = 0;
      for (let j = 1; j < pts.length; j++) L += Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]);
      if (L <= LAST + 4) { r.nt = 1; stats.gated++; continue; }
      const seq = first ? pts.slice().reverse() : pts;
      // Cut LAST metres back from 平江路's end.
      let acc = 0, k = seq.length - 1;
      while (k > 0 && acc + Math.hypot(seq[k][0] - seq[k - 1][0], seq[k][1] - seq[k - 1][1]) < LAST) { acc += Math.hypot(seq[k][0] - seq[k - 1][0], seq[k][1] - seq[k - 1][1]); k--; }
      const [ax, ay] = seq[k - 1], [bx, by] = seq[k], seg = Math.hypot(bx - ax, by - ay) || 1, f = (LAST - acc) / seg;
      const cx = r1(bx + (ax - bx) * f), cy = r1(by + (ay - by) * f);
      const head = [...seq.slice(0, k), [cx, cy]], tail = [[cx, cy], ...seq.slice(k)];
      const keepDir = (q) => (first ? q.slice().reverse() : q);
      setRoad(i, { ...r, p: keepDir(head).flat() });
      addRoad({ ...r, p: keepDir(tail).flat(), nt: 1 });
      stats.cut++;
    }
    // 平江路's own crossings of the side canals' mouths: low slab bridges level with the street (新桥, 全景 2015-07: the
    // street runs on over it with a low parapet), not stone humps; no boat goes up the side canals. All along it, not
    // only from 干将路 to 白塔东路: north of 白塔东路 its two crossings (传芳巷's canal mouth, and the canal before 东北街
    // at its north mouth) had stayed humps with a flight up and down across the street's whole width (判官 12-07 第 14
    // 项「北口一段整幅宽高台阶」; pj_pano_东北街口_2019: the street runs flat into 东北街; B238).
    for (const r of pingjiang.own) if (r.b) { r.fb = 1; stats.flat = (stats.flat ?? 0) + 1; }
    // 苏军桥 (南显子巷) and 潘家桥 (东潘儒巷, north of 白塔东路): single stone arches, a flight of steps up either side
    // (平江路一级清单第 7 项, ISSUES B234; pj_commons_14 _20, 市志 2018《平江河上的老桥》), not the level slab bridges of the
    // others. 1.7 m up at the crown: its flights (twice that each) come down on the cobbles short of 平江路 (5 m of land
    // east of the water at both); the arch a metre in from the bank (aw, as 吴门桥's: terrain.ts takes the span less 1 m).
    const ownSegs = pingjiang.own.flatMap((r) => { const s = []; for (let i = 0; i + 3 < r.p.length; i += 2) s.push(r.p.slice(i, i + 4)); return s; });
    const nearOwn = (x, y) => Math.min(...ownSegs.map(([ax, ay, bx, by]) => closestOnSegment(x, y, ax, ay, bx, by)[2]));
    for (const r of kept) {
      if (!r.b || r.u || !['南显子巷', '东潘儒巷'].includes(nameOf(r.n))) continue;
      const pts = unflat(r.p);
      if (Math.min(nearOwn(...pts[0]), nearOwn(...pts[pts.length - 1])) > 15) continue;
      delete r.bf;
      r.ar = 1; r.bh = 1.7; r.aw = 20; r.nt = 1;
      stats.arches = (stats.arches ?? 0) + 1;
    }
    // The quarter's lanes: within 120 m of 平江路's middle stretch, the lanes and minor streets.
    for (const r of kept) {
      if (r.k < 1 || r.k > 2 || r.u || nameOf(r.n) === '平江路') continue;
      if (unflat(r.p).some(([x, y]) => pingjiang.dist(x, y) < 120)) { r.fc = 1; stats.quiet++; }
    }
    log(`[mini] 平江路中段 (B129): ${JSON.stringify(stats)}`);
  }

  // Lanes (小巷) inside the moat: most have no trees of their own, houses and compound walls to the road edge, poles,
  // shops (百度全景 2014-22, ISSUES G9); the streetscape put a camphor or an osmanthus at the kerb of every wide one.
  // None, but in the lanes below: a row of one kind, or MIXED, the old odd tree (a strip of shrubs and young trees
  // along one side).
  {
    const MIXED = null;
    const LANE_TREES = {
      菉葭巷: TREE.PLANE, 普福寺路: TREE.PLANE, 大儒巷: TREE.PLANE, 旧学前: TREE.PLANE, 百家巷: TREE.PLANE, 因果巷: TREE.PLANE, 东小桥弄: TREE.PLANE,
      邵磨针巷: TREE.CAMPHOR, 定慧寺巷: TREE.CAMPHOR, 胥门路: TREE.CAMPHOR, 甫桥下塘: TREE.CAMPHOR, 平家巷: TREE.CAMPHOR,
      乔司空巷: TREE.GINKGO,
      晴岚路: MIXED, 曹家巷: MIXED, 金狮河沿: MIXED, 温家岸: MIXED,
    };
    let none = 0, row = 0;
    for (const r of kept) {
      if (r.s !== STD.LANE || r.pt != null || r.b || r.u) continue;
      const mid = Math.floor(r.p.length / 4) * 2;
      if (!inTownNew(r.p[mid], r.p[mid + 1])) continue;
      const kind = LANE_TREES[nameOf(r.n)];
      if (kind === MIXED) continue;
      if (kind === undefined) { r.pt = -1; none++; } else { r.pt = kind; row++; }
    }
    log(`[mini] lane trees: ${row} ways with a row, ${none} with none`);
  }

  return { pingjiang };
}
