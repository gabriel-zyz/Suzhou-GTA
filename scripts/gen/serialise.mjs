// Serialise: the buildings and houses as written, lanes each way, paved squares and the streets.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, kept, gardenFronts, log, cornerPavilion, streetBuildings, ringCentre, nameOf, streetHouses, core,
//   street, onMoatDeck, moatLamps, moatLanterns, boundary, FOOT_BRIDGES, inTownNew, wet, Raster, gridBounds,
//   waterPolys, boxRing, GANJIANG, addGreen, inLeqiao, plazas, MOUTH_YARDS, addRoad, soFar.lanterns
// Changes (what it changes itself; not what it hands to a function, nor a list's members): street, lanterns,
//   kept (by addRoad), green (by addGreen)
// Gives: buildingsOut, infill, infillLate, spawn, boundaryOut
import { STYLE, TREE, TREE_STRIDE } from '../lib/streetscape.mjs';
import { PROFILES } from '../lib/streetProfiles.mjs';
import { STD, frontOf, laneCounts } from '../lib/roadStandard.mjs';
import { BoxGrid, closestOnSegment, hash01, pointInRing, r1, signedArea, unflat } from '../lib/geometry.mjs';

export function serialise(soFar) {
  const { lap, kept, gardenFronts, log, cornerPavilion, streetBuildings, ringCentre, nameOf, streetHouses, core,
    street, onMoatDeck, moatLamps, moatLanterns, boundary, FOOT_BRIDGES, inTownNew, wet, Raster, gridBounds,
    waterPolys, boxRing, GANJIANG, addGreen, inLeqiao, plazas, MOUTH_YARDS, addRoad } = soFar;
  lap('serialise');
  // ---------- serialise ----------

  const FRONT_NONE = 0;
  /** Pagoda looks (src/world/buildings.ts addPagoda): 0 plain (light walls, dark eaves), 1 red with timber galleries. */
  // RED 北寺塔 (B38); RUIGUANG 瑞光塔, dark red-brown with red galleries; WHITE 方塔 (文星阁), whitewashed, narrow eaves (B56).
  const PAGODA_LOOK = { PLAIN: 0, RED: 1, RUIGUANG: 2, WHITE: 3 };
  const PAGODA_LOOKS = { 北寺塔: PAGODA_LOOK.RED, 瑞光塔: PAGODA_LOOK.RUIGUANG, 方塔: PAGODA_LOOK.WHITE };
  // Wear grade (art-style「街头和破旧」, ISSUES B44): houses whose nearest street is a lane or an old lane are the
  // old grade, their plain walls peeling down to the brick, cracked, with the grey blocks where small ads were
  // painted out. Not the renovated stone and pedestrian streets (平江路, 观前街), which are the new grade.
  const OLD_GRADE = new Set([STD.LANE, STD.OLD_LANE]);
  const gradeRoads = new BoxGrid(40);
  for (const r of kept) {
    if (r.b || r.u || r.k === 4) continue;
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4);
      gradeRoads.add(Math.min(ax, bx) - 25, Math.min(ay, by) - 25, Math.max(ax, bx) + 25, Math.max(ay, by) + 25, { ax, ay, bx, by, half: r.w / 2, s: r.s, n: r.n ?? -1 });
    }
  }
  /** The lane an old-grade house stands on (its nearest street, a lane or old lane within 20 m), or null. */
  const gradeLane = (x, y) => {
    let best = null;
    for (const q of gradeRoads.near(x, y, 0)) {
      const g = closestOnSegment(x, y, q.ax, q.ay, q.bx, q.by)[2] - q.half;
      if (!best || g < best.g) best = { g, s: q.s, n: q.n };
    }
    return best && best.g < 20 && OLD_GRADE.has(best.s) ? best : null;
  };
  const oldGrade = (x, y) => !!gradeLane(x, y);
  let oldWalls = 0;
  if (gardenFronts.length) log(`[mini] 园林厅堂临街照表画白墙 ${gardenFronts.length}：${gardenFronts.join('；')}`);
  // The octagonal pavilion on the roof corner of the F3 corner block (B152): on the table-built house nearest the corner,
  // 2.4 m in from its nearest corner.
  if (cornerPavilion.length) {
    const [px, py] = cornerPavilion;
    let best = null;
    for (const sb of streetBuildings) {
      const o = sb.out;
      if (!o.tr || !/^(园林路:8|白塔东路:11)$/.test(o.tr) || (o.tc && o.tc !== 'F3')) continue;
      const ring = unflat(o.p);
      for (const v of ring) { const d = Math.hypot(v[0] - px, v[1] - py); if (!best || d < best.d) best = { d, o, v, c: ringCentre(o.p) }; }
    }
    if (best && best.d < 12) {
      const { o, v, c } = best, l = Math.hypot(c[0] - v[0], c[1] - v[1]) || 1, k = Math.min(2.4, l * 0.4);
      o.rp = [r1(v[0] + ((c[0] - v[0]) / l) * k), r1(v[1] + ((c[1] - v[1]) / l) * k), 1.8, 4.5];
      log(`[mini] 园林路口楼顶八角亭：${o.tr} 楼角 ${v.map(r1)}，离路口 ${r1(best.d)} m`);
    } else log('[mini] 园林路口楼顶八角亭：没找到 F3 园林路 8 / 白塔东路 11 盖的楼');
  }
  // A house left under 0.8 m thick after the cutting back (roads, yards, lots) is a sliver, never a house: D4-无名4 11's
  // parking lot had a 0.3 m × 6 m two-storey strip on it at (-95,328) (B158). Only off-table, unnamed four-cornered houses.
  const SLIVER = process.env.SLIVER === '0' ? 0 : 0.8, slivers = [];
  const sliverOK = ({ out }) => {
    const p = out.p;
    if (!SLIVER || out.tr || out.n != null || out.lm || p.length !== 8) return true;
    const d = (a) => Math.hypot(p[(a + 2) % 8] - p[a], p[(a + 3) % 8] - p[a + 1]);
    if (Math.min(d(0), d(2)) >= SLIVER) return true;
    slivers.push(`(${r1(p[0])},${r1(p[1])}) ${r1(Math.min(d(0), d(2)))}×${r1(Math.max(d(0), d(2)))} m`);
    return false;
  };
  const buildingsOut = streetBuildings.filter(sliverOK).map(({ out, style, fronts }) => {
    const o = { p: out.p, h: out.h, s: style };
    if (out.hl?.length) o.hl = out.hl;
    if (out.n != null) o.n = out.n;
    if (out.g) o.g = out.g;
    // 北寺塔 is red: ochre-red walls and a red timber gallery round every storey (百度全景 2022-09, ISSUES B38).
    if (out.pg) o.pg = PAGODA_LOOKS[nameOf(out.n)] ? [...out.pg.slice(0, 4), PAGODA_LOOKS[nameOf(out.n)]] : out.pg;
    if (out.wt) o.wt = 1;
    // 开元寺无梁殿 (百度全景 2017-05, ISSUES B40): two storeys of bare grey brick, some 19 m to the ridge, under a
    // grey hip-and-gable roof with turned-up corners; not a yellow temple hall.
    if (nameOf(out.n) === '开元寺无梁殿') { o.bk = 1; o.h = 12; if (o.g) o.g = [...o.g.slice(0, 5), 3]; }
    if (out.tm) o.tm = 1;
    if (out.op) o.op = 1;
    if (out.rh) o.rh = out.rh;
    if (out.lm) { o.lm = out.lm; if (out.lmf != null) o.lmf = out.lmf; }
    // (A temple gate's front, a roof pavilion, a tower with no spire: B152.)
    if (out.tg) o.tg = out.tg;
    if (out.rp) o.rp = out.rp;
    if (out.tf) o.tf = 1;
    if (out.lf) o.lf = out.lf;
    if (out.gw) o.gw = 1;
    // (美罗's glass drum on the corner of 人民路 and 观前街, fillGaps.mjs; meiluo.ts draws its fins, bands and name.)
    if (out.mr) o.mr = 1;
    // (人民商场's block, fillGaps.mjs: 1 on its rows' houses, the block's outline on its core; beiju.ts draws on it.)
    if (out.rm) o.rm = out.rm;
    // (观前街's white shop with the tiled pent eave, fillGaps.mjs; guanqianTileShop.ts draws its front and top.)
    if (out.g13) o.g13 = 1;
    // (Stone or aluminium cladding from a 现实表 row, B143.)
    if (out.sc) o.sc = out.sc;
    if (out.mp) o.mp = 1;
    if (out.ev) o.ev = out.ev;
    // (A 现实表 row's 「一楼白方柱廊」, tableHouses.mjs: white square columns along its own street fronts, buildings.ts.)
    if (out.ac) o.ac = 1;
    // (B3 third re-sweep: the lane-lining kinds' roller doors, bare brick and flat roofs never reached the map; the
    // garage block on 桃花坞大街 had its doors only by chance.)
    if (out.sh) o.sh = 1;
    if (out.bk) o.bk = out.bk;
    // (B3 桃花坞大街 road re-sweep) Whitewashed all round, no bare brick side walls by chance.
    if (out.ww) o.ww = 1;
    if (out.nw) o.nw = 1;
    // (B3 现实表) White ceramic tiles over shops, not an estate's walk-up.
    if (out.ti) o.ti = 1;
    // (B3 现实表) An empty old house the table has (空关), not left to the dice below.
    if (out.vc) o.vc = 1;
    // (B3 fourth re-sweep) Walls tarred black a metre up from the ground (无名巷 2014-05 #1).
    if (out.dk) o.dk = 1;
    if (out.fl) o.fl = 1;
    if (out.cl) o.cl = 1;
    // (现实表 店开: every unit of its shop fronts open, none shut by the dice; 九胜巷's 美罗 east block, D5 spot-check 11-10.)
    if (out.so) o.so = 1;
    if (out.rr) o.rr = 1;
    if (out.sr) o.sr = 1;
    if (out.bw) o.bw = 1;
    if (out.cm) o.cm = 1;
    // (现实表: which table's row built it, '<road>:<line>', for frontage-check's corner houses, and for landmark code that finds its house by it: daoxiang.ts.)
    if (out.tr) o.tr = out.tr;
    // (And its table's cell: two cells' tables of one street both have the stretch at the cell edge, B147.)
    if (out.tc) o.tc = out.tc;
    if (out.od || ((style === STYLE.TRADITIONAL || style === STYLE.MODERN) && out.n == null && !out.wt && oldGrade(...ringCentre(out.p)))) { o.od = 1; oldWalls++; }
    const fr = [];
    fronts?.forEach((f, i) => { if (f !== FRONT_NONE) fr.push(i, f); });
    if (fr.length) o.fr = fr;
    return o;
  });
  log(`[mini] 削剩不到 ${SLIVER} m 厚的细条楼去掉 (B158) ${slivers.length} 栋：${slivers.join('；')}`);
  // The houses filling in along the streets are whitewashed, as the panoramas have them (ISSUES B42): a house
  // within reach of a 大马路 or 小马路 gets the white bit (256), so it is never drawn in brown timber and its
  // shops are white 仿古 fronts. Not on the old tourist streets lined with dark timber shopfronts (B32).
  const TIMBER_STREETS = new Set(['东北街', '园林路']);
  const whiteStreets = new BoxGrid(40);
  for (const r of kept) {
    if (!(r.s === STD.MAIN || r.s === STD.STREET) || r.b || r.u || TIMBER_STREETS.has(nameOf(r.n))) continue;
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4), pad = r.w / 2 + frontOf(r) + 12;
      whiteStreets.add(Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad, { ax, ay, bx, by, reach: r.w / 2 + frontOf(r) + 2 });
    }
  }
  // 观前街 (ISSUES B228): freshly whitewashed down its length since the 2020 renovation (照片 2024-10; 现实表 E5 北
  // 296–425, from 洙泗巷's mouth:「北侧一排三四层米白、白墙店面」). Its houses came out in the white walls' streaks and
  // grime, the infill in its 无资料 stretch in the old grade's, 山门巷's corner house a stained wall seen all down the
  // street, judges b227. Each house within its reach is fresh (nw) and white all round (ww); an infill house by bit 2048.
  // (Not a 现实表 house, o.tr: its row's 墙 says how worn it is, and the check holds it to that — 2016's 白一般 — 47 rows
  // came out wrong when they were freshened too.)
  const gqWays = kept.filter((r) => nameOf(r.n) === '观前街' && !r.b);
  const onGq = (p, pad) => gqWays.some((r) => {
    const reach = r.w / 2 + frontOf(r) + 2 + pad;
    for (let j = 0; j + 3 < r.p.length; j += 2) for (let k = 0; k + 1 < p.length; k += 2) if (closestOnSegment(p[k], p[k + 1], r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3])[2] < reach) return true;
    return false;
  });
  let gqFresh = 0;
  for (const o of buildingsOut) if (o.s === STYLE.TRADITIONAL || o.s === STYLE.MODERN) { if (!o.lm && !o.mr && !o.tr && onGq(o.p, 0)) { o.nw = 1; o.ww = 1; delete o.od; gqFresh++; } }
  const GQ_FRESH = 2048;
  const WHITE_BIT = 256;
  let whiteHouses = 0;
  const infill = [];
  /** The houses of `infill` that are parts the 现实表's clearing kept (丁2 ①, late), by centre, for 丁1a's last pass
   * below (丁2c). By centre, not by index: 苏州站南广场 drops houses from `infill` in between (stationSquare dropRecords). */
  const infillLate = new Set();
  for (const hsh of streetHouses) {
    let bits = 0;
    hsh.fronts.forEach((f, i) => { bits |= f << (i * 2); });
    const [cx, cy, , hl, hw] = hsh.obb;
    if (bits && onGq([cx, cy], Math.max(hl, hw))) { bits |= WHITE_BIT | GQ_FRESH; whiteHouses++; gqFresh++; }
    else if (bits && [...whiteStreets.near(cx, cy, 0)].some((q) => closestOnSegment(cx, cy, q.ax, q.ay, q.bx, q.by)[2] < q.reach + Math.max(hl, hw))) { bits |= WHITE_BIT; whiteHouses++; }
    // (512: the old wear grade, B44.)
    else if (oldGrade(cx, cy)) { bits |= 512; oldWalls++; }
    infill.push(...hsh.obb, hsh.h, bits);
    if (hsh.late) infillLate.add(`${hsh.obb[0]},${hsh.obb[1]}`);
  }
  // Empty old houses (空关老宅, art-style「街头和破旧」, ISSUES B50): on the old grade's lanes a few houses stand empty,
  // windows and side doors bricked up, a rusty sheet nailed over the door, a 危房 sign. Old houses facing the lane with
  // no shop in them; three lanes in five have one to three, by length (the design: a few stretches in each old lane).
  {
    const FRONT_STREET = 1, FRONT_SHOP = 2, VACANT_BIT = 1024;
    const byLane = new Map();
    const add = (lane, x, y, mark) => { if (!byLane.has(lane)) byLane.set(lane, []); byLane.get(lane).push({ x, y, mark }); };
    buildingsOut.forEach((o) => {
      // (Not a 现实表 house, o.tr: its row says whether it stands empty, 空关; 乔司空巷's walk-up behind its wall came out
      // boarded up, B3/D5 spot-check 11-10 evening.)
      if (!o.od || o.s !== STYLE.TRADITIONAL || !o.fr || o.tr) return;
      const codes = o.fr.filter((_, i) => i % 2);
      if (!codes.includes(FRONT_STREET) || codes.includes(FRONT_SHOP)) return;
      const [x, y] = ringCentre(o.p), lane = gradeLane(x, y);
      if (lane && lane.n >= 0) add(lane.n, x, y, () => { o.vc = 1; });
    });
    for (let i = 0; i + 6 < infill.length; i += 7) {
      const bits = infill[i + 6];
      if (!(bits & 512)) continue;
      const codes = [0, 1, 2, 3].map((e) => (bits >> (e * 2)) & 3);
      if (!codes.includes(FRONT_STREET) || codes.includes(FRONT_SHOP)) continue;
      const lane = gradeLane(infill[i], infill[i + 1]);
      if (lane && lane.n >= 0) add(lane.n, infill[i], infill[i + 1], () => { infill[i + 6] |= VACANT_BIT; });
    }
    let vacant = 0, lanes = 0;
    for (const [n, list] of byLane) {
      const h = hash01(n * 31 + 7);
      if (h < 0.4) continue;
      list.sort((a, b) => hash01(Math.round(a.x * 10) * 131 + Math.round(a.y * 10)) - hash01(Math.round(b.x * 10) * 131 + Math.round(b.y * 10)));
      const k = Math.min(list.length, 1 + Math.floor(((h - 0.4) / 0.6) * 3 * Math.min(1, list.length / 12)));
      for (let j = 0; j < k; j++) list[j].mark();
      vacant += k;
      lanes++;
    }
    log(`[mini] empty old houses: ${vacant} on ${lanes} lanes (of ${byLane.size} old-grade lanes with houses facing them)`);
  }
  log(`[mini] infill houses along the streets whitewashed: ${whiteHouses}`);
  log(`[mini] 观前街刷新白墙 ${gqFresh} 栋（楼和补空小屋）`);
  log(`[mini] old wear grade (lanes): ${oldWalls} buildings and houses`);

  let spawn = core.spawn;
  const spawnRoad = kept.filter((r) => nameOf(r.n) === '观前街').sort((a, b) => b.p.length - a.p.length)[0];
  if (spawnRoad) {
    const n = spawnRoad.p.length / 2;
    const i = Math.max(0, Math.floor(n / 2) - 1);
    const [ax, ay, bx, by] = spawnRoad.p.slice(i * 2, i * 2 + 4);
    spawn = { x: r1((ax + bx) / 2), y: r1((ay + by) / 2), heading: Math.round(Math.atan2(by - ay, bx - ax) * 1000) / 1000 };
  }

  // The moat bridges' own lamps, in place of any the streetscape set on their decks.
  street.lamps = street.lamps.filter((_, i, arr) => !onMoatDeck(arr[i - (i % 3)], arr[i - (i % 3) + 1])).concat(moatLamps);
  soFar.lanterns = soFar.lanterns.filter((_, i, arr) => !onMoatDeck(arr[i - (i % 3)], arr[i - (i % 3) + 1])).concat(moatLanterns);
  // The footbridges over the moat (万年桥, 吴门桥 ...) are walked all the way across (ISSUES B61): the edge of the
  // town runs out along each one to just past its far end, so the barrier stands at the far bridgehead, not
  // on the hump in the middle. The player still can't step off onto the far bank.
  const boundaryOut = [...boundary];
  {
    const notches = [];
    const ring = unflat(boundary), n = ring.length;
    for (const r of kept) {
      // (Not the covered walkways along 人民桥, 平门桥 and 阊门吊桥: they go with their streets, barred at the middle.)
      if (!r.b) continue;
      const name = nameOf(r.n);
      if (!((r.k === 4 && !name) || FOOT_BRIDGES.has(name) || r.vd)) continue;
      const pts = unflat(r.p);
      for (let j = 0; j + 1 < pts.length; j++) {
        const [ax, ay] = pts[j], [bx, by] = pts[j + 1];
        for (let i = 0; i < n; i++) {
          const [cx, cy] = ring[i], [dx, dy] = ring[(i + 1) % n];
          const den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
          if (!den) continue;
          const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den;
          if (t < 0 || t > 1 || u < 0 || u > 1) continue;
          // Outward along the bridge: from the crossing toward whichever end is outside the town.
          const X = ax + (bx - ax) * t, Y = ay + (by - ay) * t;
          const outward = inTownNew(ax, ay) ? 1 : -1;
          const L = Math.hypot(bx - ax, by - ay) || 1, ux = ((bx - ax) / L) * outward, uy = ((by - ay) / L) * outward;
          let reach = 0;
          for (let s = 1, dry = 0; s < 120 && dry < 2; s++) { dry = wet.get(X + ux * s, Y + uy * s) ? 0 : dry + 1; reach = s; }
          reach += 2;
          // 吴门桥's south steps run inland beyond the water's edge. Leave room to step off the last stair.
          if (name === '吴门桥') {
            const [ex, ey] = outward > 0 ? pts.at(-1) : pts[0];
            reach = Math.max(reach, (ex - X) * ux + (ey - Y) * uy + 2);
          }
          const hw = r.w / 2 + 0.6, nx = -uy, ny = ux;
          // The notch's first side is the one toward the edge's start, so the ring doesn't cross itself.
          const sd = (nx * (dx - cx) + ny * (dy - cy)) > 0 ? -1 : 1;
          notches.push({ i, u, pts: [
            [X + nx * hw * sd, Y + ny * hw * sd], [X + ux * reach + nx * hw * sd, Y + uy * reach + ny * hw * sd],
            [X + ux * reach - nx * hw * sd, Y + uy * reach - ny * hw * sd], [X - nx * hw * sd, Y - ny * hw * sd],
          ], name: name || '(无名)', reach, X, Y, hw });
        }
      }
    }
    notches.sort((a, b) => b.i - a.i || b.u - a.u);
    // (A bend of the centre line inside a notch's mouth would cross it: those points go.)
    const mouth = (x, y) => notches.some((c) => Math.hypot(x - c.X, y - c.Y) < c.hw + 0.5);
    const out = ring.map((q) => (mouth(q[0], q[1]) ? null : q));
    for (const c of notches) out.splice(c.i + 1, 0, ...c.pts);
    for (let k = out.length - 1; k >= 0; k--) if (!out[k]) out.splice(k, 1);
    boundaryOut.length = 0;
    for (const [x, y] of out) boundaryOut.push(r1(x), r1(y));
    log(`[mini] footbridges walked across: ${notches.map((c) => `${c.name} ${c.reach.toFixed(0)} m`).join(', ')}`);
  }
  // The moat belt's footpath (环古城河健身步道) is tarmac (步道 全景 2017, north side; ISSUES R43), but for the 盘门 stretch
  // from 新市桥 round to 蟠龙桥, relaid in porous concrete (透水混凝土: 江苏网络电视台 2015-10), which keeps the pale
  // footway colour. Its bridges keep their stone.
  {
    let tar = 0, concrete = 0;
    for (const r of kept) {
      if (!r.mp || r.b) continue;
      const xs = r.p.filter((_, i) => i % 2 === 0), ys = r.p.filter((_, i) => i % 2 === 1);
      const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
      const panmen = mx > -700 && mx < -195 && my < -1080;
      r.ws = panmen ? 2 : 1;
      if (panmen) concrete++; else tar++;
    }
    log(`[mini] moat belt footpaths: ${tar} tarmac, ${concrete} porous concrete (盘门)`);
  }
  // 干将河's banks once more, at the very end (ISSUES R46): lawn from the kerb on each carriageway's river side (no
  // pavement there, `g`) out to the water, or to the other carriageway where the two run side by side with the river
  // beyond both (仓街 at 干将东路). The strips above drop a stretch where the far bank is out of their reach, and leave
  // slivers between segments; bare ground showed between the kerb and the lawn. Drawn only: nothing after this looks
  // at them, so no house, tree or wall elsewhere moves for them.
  {
    const water = new Raster(gridBounds, 0.5), cars = new Raster(gridBounds, 0.5), built = new Raster(gridBounds, 0.5);
    for (const w of waterPolys) water.fill([w.p, ...(w.hl ?? [])]);
    for (const r of kept) if (r.k <= 2 && !r.u) cars.strokeLine(r.p, r.w / 2);
    for (const b of buildingsOut) built.fill([b.p]);
    for (let i = 0; i + 6 < infill.length; i += 7) built.fill([boxRing(infill[i], infill[i + 1], infill[i + 2], infill[i + 3], infill[i + 4])]);
    let lawns = 0;
    // (Not on a stretch lying inside one junction, both ends on a cross street's carriageway: 干将东路 between 莫邪路's
    // halves at 相门桥, open once the bridge was cut there, 丙1, ISSUES R88; it is all crossing, no lawn.)
    const onOther = (r, x, y) => kept.some((o) => o !== r && o.n !== r.n && o.k <= 2 && !o.u && o.p.some((_, i) => i % 2 === 0 && i + 3 < o.p.length && (() => { const c = closestOnSegment(x, y, o.p[i], o.p[i + 1], o.p[i + 2], o.p[i + 3]); return Math.hypot(c[0] - x, c[1] - y) < o.w / 2 + 0.5; })()));
    const lengthOf = (p) => { let L = 0; for (let i = 0; i + 3 < p.length; i += 2) L += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); return L; };
    for (const r of kept) {
      if (!GANJIANG.has(nameOf(r.n)) || r.k !== 0 || r.u || r.g !== 1 || !r.o) continue;
      if (lengthOf(r.p) < 20 && onOther(r, r.p[0], r.p[1]) && onOther(r, r.p[r.p.length - 2], r.p[r.p.length - 1])) continue;
      const near = r.w / 2 + 0.3;
      let run = [];
      const flush = () => {
        if (run.length >= 2) {
          const ring = [...run.map((q) => [r1(q.x + q.nx * near), r1(q.y + q.ny * near)]), ...run.slice().reverse().map((q) => [r1(q.x + q.nx * q.far), r1(q.y + q.ny * q.far)])];
          addGreen({ p: (signedArea(ring) > 0 ? ring : ring.reverse()).flat(), k: 0 });
          lawns++;
        }
        run = [];
      };
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
        if (L < 0.5) continue;
        // The river side: left of travel.
        const nx = (-(by - ay) / L) * r.o, ny = ((bx - ax) / L) * r.o;
        const step = L / Math.max(1, Math.ceil(L / 2));
        for (let t = 0; t <= L + 1e-6; t += step) {
          const x = ax + ((bx - ax) * t) / L, y = ay + ((by - ay) * t) / L;
          let far = null;
          if (!inLeqiao(x, y)) {
            for (let d = near + 0.5; d <= 45; d += 0.5) {
              const px = x + nx * d, py = y + ny * d;
              if (water.get(px, py)) { far = d; break; }
              if (cars.get(px, py) || built.get(px, py)) { far = d - 0.4; break; }
            }
          }
          if (far === null || far - near < 0.6) { flush(); continue; }
          run.push({ x, y, nx, ny, far });
        }
      }
      flush();
    }
    log(`[mini] 干将河 bank lawns down to the kerb: ${lawns}`);
  }
  lap('lanes each way');
  // ---------- lanes each way (ISSUES R55) ----------
  // Once every street has its final width: one lane count along each named street, by its kind and the panorama.
  {
    // (The streets streetProfiles.mjs lays out, carriageways and all: widths from the panorama.)
    const measured = new Set(Object.entries(PROFILES).filter(([, p]) => (!p.fronts || p.road) && p.layout !== false).map(([n]) => n));
    log(`[mini] lanes each way (R55): ${JSON.stringify(laneCounts(kept, nameOf, measured, inTownNew))}`);
    for (const r of kept) delete r.lt;
  }
  // 桃花坞大街 between 中街路 and 桃花桥路 has no weeping willows in sight (全景 2022-09 #5–17; B3 road re-sweep): the
  // canal banks' willows behind its houses, planted after the sweep's finds, go within 25 m of it.
  {
    const tw = kept.filter((r) => nameOf(r.n) === '桃花坞大街' && r.o && !r.b);
    let n = 0;
    for (let i = street.trees.length - TREE_STRIDE; i >= 0; i -= TREE_STRIDE) {
      if (street.trees[i + 3] !== TREE.WILLOW) continue;
      const x = street.trees[i], y = street.trees[i + 1];
      if (tw.some((r) => { for (let j = 0; j + 3 < r.p.length; j += 2) if (closestOnSegment(x, y, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3])[2] < 25) return true; return false; })) { street.trees.splice(i, TREE_STRIDE); n++; }
    }
    log(`[mini] 桃花坞大街两边的垂柳拿掉 ${n} 棵`);
    // 阊门西街 is shut behind the works' hoarding across its mouth (2022-09 桃花坞大街 #5 looking 167°): the town's traffic
    // keeps out of it (nt, as behind a barrier gate).
    let g = 0;
    for (const r of kept) if (nameOf(r.n) === '阊门西街' && !r.nt) { r.nt = 1; g++; }
    log(`[mini] 阊门西街封路 ${g} 段`);
  }
  lap('paved squares and the streets');
  // ---------- paved squares and the streets (invariants.mjs 3, ISSUES T34) ----------
  // A square paved like the pedestrian streets (pv) is drawn at their level, over the lanes. Where the squeeze ran a lane
  // or a pedestrian street through a landmark's paved court (玄妙观's between the gate hall and 三清殿, 苏州图书馆's
  // forecourt), the street stops at the court's edge: the part inside goes (a piece wholly inside becomes a footway).
  // Then a square still reaching into a carriageway beside it (相门广场 into 干将东路, 北寺塔's forecourt into 人民路,
  // 玄妙观's court by 碧凤坊) is cut back to 0.3 m off its edge, on the square's side of each segment it reaches.
  {
    const isCar = (r) => r.k <= 2 && ((r.s ?? r.k) <= 2 || (r.k < 2 && r.s === 3));
    // (Not a 现实表's lane-mouth yards: paved, one laid over the junction of 廖家巷, 大营弄 and 韩衙庄 had 廖家巷 stopped
    // 11 m short of it and the ring drive stuck there, B3 11-10.)
    const SQ = plazas.filter((pl) => pl.pv && pl.p.length >= 6 && !MOUTH_YARDS.has(pl)).map((pl) => unflat(pl.p));
    const inSq = (x, y) => SQ.some((R) => pointInRing([x, y], R));
    const ended = [], stopped = new Set();
    for (const r of [...kept]) {
      if (!isCar(r) || (r.s ?? r.k) <= 1) continue;
      const pts = [];
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
        for (let k = j === 0 ? 0 : 1; k <= n; k++) {
          const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n;
          pts.push({ x: r1(x), y: r1(y), out: !inSq(x, y), v: k === 0 || k === n });
        }
      }
      if (pts.every((q) => q.out)) continue;
      // Each run of points outside keeps its ends and the road's own vertices between.
      const runs = [];
      for (let i = 0; i < pts.length; i++) {
        const q = pts[i];
        if (!q.out) continue;
        const first = i === 0 || !pts[i - 1].out, last = i === pts.length - 1 || !pts[i + 1].out;
        if (first) runs.push([]);
        if (first || last || q.v) runs[runs.length - 1].push(q.x, q.y);
      }
      const len = (p) => { let L = 0; for (let i = 0; i + 3 < p.length; i += 2) L += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); return L; };
      const keep = runs.filter((p) => p.length >= 4 && len(p) >= 4);
      // (A square only clipping a through road — a few metres inside with the road going on at both ends — leaves it
      // whole: 无名21 cut 6 m short by plaza #721 split the cars' network, 汽车不连通.)
      const inside = pts.filter((q) => !q.out).length * 0.5;
      if (keep.length >= 2 && inside <= Math.max(10, 2 * r.w)) continue;
      stopped.add(r);
      if (!keep.length) { r.k = 4; ended.push(`${nameOf(r.n) || '无名路'}（整段在里面，改步行道）`); continue; }
      r.p = keep[0];
      for (const p of keep.slice(1)) { const o = { ...r, p }; addRoad(o); stopped.add(o); }
      ended.push(nameOf(r.n) || '无名路');
    }
    const clipHalf = (ring, px, py, nx, ny) => {
      const out = [], n = ring.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, ax = ring[i * 2], ay = ring[i * 2 + 1], bx = ring[j * 2], by = ring[j * 2 + 1];
        const da = (ax - px) * nx + (ay - py) * ny, db = (bx - px) * nx + (by - py) * ny;
        if (da >= 0) out.push(ax, ay);
        if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push(ax + (bx - ax) * t, ay + (by - ay) * t); }
      }
      return out;
    };
    const cut = [];
    for (const pl of plazas) {
      if (!pl.pv) continue;
      for (const r of kept) {
        if (!isCar(r) || stopped.has(r)) continue;
        const reach = (r.s === 3 && r.o ? Math.min(r.w / 2, 3) : r.w / 2) + 0.3;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
          if (L < 1 || pl.p.length < 6) continue;
          const ux = (bx - ax) / L, uy = (by - ay) / L, R = unflat(pl.p);
          let hit = false;
          for (let t = 0; t <= L && !hit; t += 0.5) for (const o of [-reach + 0.3, 0, reach - 0.3]) if (pointInRing([ax + ux * t - uy * o, ay + uy * t + ux * o], R)) hit = true;
          if (!hit) continue;
          let cx = 0, cy = 0;
          for (let k = 0; k < pl.p.length; k += 2) { cx += pl.p[k]; cy += pl.p[k + 1]; }
          cx /= pl.p.length / 2; cy /= pl.p.length / 2;
          const sg = Math.sign((cx - ax) * -uy + (cy - ay) * ux) || 1, nx = -uy * sg, ny = ux * sg;
          pl.p = clipHalf(pl.p, ax + nx * reach, ay + ny * reach, nx, ny).map(r1);
          cut.push(nameOf(r.n) || '无名路');
        }
      }
    }
    log(`[mini] streets stopped at paved courts: ${ended.length ? ended.join('、') : '0'}; squares cut back off the streets: ${cut.length}${cut.length ? ` (${[...new Set(cut)].join('、')})` : ''}`);
  }
  return { buildingsOut, infill, infillLate, spawn, boundaryOut };
}
