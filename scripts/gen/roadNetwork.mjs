// The road network: which ways are kept, thinned, renamed and joined (kept), and foldStep.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, R9, log, nameOf, lapHook, core, nameIndex, moatRing, ringSegs, warpFlat, allInPatch, KEY_STREETS, wet,
//   warp, names
// Changes (what it changes itself; not what it hands to a function, nor a list's members): R9, lapHook,
//   names (by nameIndex)
// Gives: kept, addRoad, spliceRoads, setRoad, RUN_SKIPS, FOOT_BRIDGES, midInTown, vkey, MOUTH_YARDS,
//   MOUTH_YARD_FRAME, profiled, roadProfiles
import { divideStreet, separateCarriageways } from '../lib/carriageways.mjs';
import { applyRoadProfiles, carriagewayWidth, locateProfiles, PROFILES, sectionEnd, streetAxis, wayOf } from '../lib/streetProfiles.mjs';
import { driveThroughPaved, fixMappedLanes, LATE_ROAD, walkedLanes } from '../lib/roadStandard.mjs';
import { BoxGrid, closestOnSegment, hash01, pointInRing } from '../lib/geometry.mjs';

export function roadNetwork(soFar) {
  const { lap, R9, log, nameOf, lapHook, core, nameIndex, moatRing, ringSegs, warpFlat, allInPatch, KEY_STREETS, wet,
    warp, names } = soFar;
  lap('roads');
  // ---------- roads ----------
  // Main roads, pedestrian streets, the named historic streets and everything
  // inside a patch stay. Minor lanes would crowd together in the squeezed
  // blocks, so they are thinned: a lane is dropped where it runs alongside a
  // road already kept, or where it would end up in a canal.

  const kept = [];
  /** The parts after roadNetwork add, drop and replace roads only through these (what they change on a road itself, and what lib functions change, is not counted). */
  // (A road added goes before the LATE_ROAD pieces at the end, which stay last: ISSUES R88.)
  const addRoad = (...a) => {
    for (const r of a) {
      if (r[LATE_ROAD]) { kept.push(r); continue; }
      let at = kept.length;
      while (at && kept[at - 1][LATE_ROAD]) at--;
      if (at === kept.length) kept.push(r); else kept.splice(at, 0, r);
    }
  }, spliceRoads = (...a) => kept.splice(...a), setRoad = (i, v) => { kept[i] = v; };
  // 去折返尖角 (red7 批三, ISSUES R84): the eight turn-backs over 135° on 无名30 #3083, 无名39 #3093, 无名34 #2925 and 无名44
  // #2164 that the first 清路线 (cleanRoutes, below) never took — on the compact map's points (folds.mjs's reading, the
  // 11-20 census; the other twelve the census found are left, 待办 ⑤). At the end of every lap (foldStep, from lap) a
  // point within 0.15 m of one of these, inside a way, shared by no other way, turning back by more than 135°, goes: so
  // each goes right after the step that leaves it, before anything is put down along the way it bends. Each once; its
  // 路面表 stretches (sg) moved along with the line. FOLD_DEBUG=1 logs, at every lap, the ways' points within 1 m of
  // each spot. (Not the whole clean late: R73 r10's late 清路线 moved a way out from under a low wall at (472,-141).)
  // (The fourth of them, 无名34's (127,585.1), is the middle of three: gone, the point before it, (127.4,583.4), still turned
  // 113° and the pavement on that hook ran onto the lane's bricks at (132,583), pavements-on-paving, red7 批三 gen 1; it
  // goes once that one has, at its own 100°.)
  // (Points that go whatever they turn (0°), red7 批四 R86 — 前根子巷, OSM's own shape squeezed: its L's bend, 9 m in town,
  // came down to 4.3 m, shorter than the lane is wide, and its east arm (#2061) left the bend's foot at 133° to it, a Y two
  // wheels turned 169° in 3.8 m at (62,-254); (60.7,-252.9) goes and the north arm runs straight to the foot, a T at 99°. And
  // the arm's jog north round a yard, 17 × 13 m in town, came down to 8 × 6 m with nothing in it: cars went north and
  // straight back south, 174° in 8 m at (71,-246); its four points go and the arm runs straight.)
  // (无名13 #2169's tail, red7 批五: past its bend east at (-269.2,-306.5) it went on 5 m, turned back 179° at (-266,-310.6) and
  // on 2.4 m through two more points to its end, a hook 4 m long on a 5 m lane; a car going to the dead end came round it
  // and stopped facing back across the lane, car-turns (-264,-310). The hook's point goes, then — the same lap, each after
  // the one before, whatever it turns (-1) — the three between the bend and the end, and the tail runs straight to it.
  // Not before the tables' houses are up (the fifth item, the lap it waits for): the hook grows in the first two passes
  // over the tables, and gone right after them, its 现实表 row 9 lost the line it stood along — the house (15.8 m, at
  // (-273,-309)) went and left the lane's corner bare, red7 批五 try 1. Cutting the road at the hook's point instead left a
  // 113° turn a car took at 5 rad/s.)
  const FOLD_SPOTS = [[471, -150.1], [504.3, 627.5], [499.6, 627.7], [127, 585.1], [127.4, 583.4, 100, 3], [-67.8, 116.1], [-69.3, 115.9], [-54.2, 131.4], [-55.7, 131.2],
    [60.7, -252.9, 0], [70.8, -250.3, 0], [72.8, -249.8, 0], [72.3, -246.5, 0], [79.3, -244.9, 0],
    [-266, -310.6, 135, -1, '现实表照表清地盖楼'], [-265.2, -309, -1, 14], [-264.4, -308.8, -1, 15], [-264.1, -306.9, -1, 16]];
  const foldGone = new Set();
  // Pieces of a run of fixtures left out by where they come down: [street, what, x, y] (the SWEEP_FINDS runs, red7 批五).
  const RUN_SKIPS = [['西北街', 'balls', -240.1, 737.3]];
  function foldStep(stage) {
    const roads = kept;
    if (!roads.length) return;
    const uses = new Map();
    for (const r of roads) for (let j = 0; j < r.p.length; j += 2) { const k = `${r.p[j]},${r.p[j + 1]}`; uses.set(k, (uses.get(k) ?? 0) + 1); }
    const turn = (p, j) => {
      const ax = p[j] - p[j - 2], ay = p[j + 1] - p[j - 1], bx = p[j + 2] - p[j], by = p[j + 3] - p[j + 1], la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      return la && lb ? (Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / la / lb))) * 180) / Math.PI : 180;
    };
    FOLD_SPOTS.forEach(([fx, fy, over = 135, after = -1, at = null], si) => {
      const near = [];
      for (const r of roads) {
        for (let j = 0; j < r.p.length; j += 2) {
          const d = Math.hypot(r.p[j] - fx, r.p[j + 1] - fy);
          if (d > 1) continue;
          const inside = j > 0 && j + 3 < r.p.length, t = inside ? turn(r.p, j) : 0, shared = uses.get(`${r.p[j]},${r.p[j + 1]}`) > 1;
          near.push(`#${roads.indexOf(r)} 点${j / 2}/${r.p.length / 2} (${r.p[j]},${r.p[j + 1]}) ${inside ? `转${t.toFixed(0)}°` : '端点'}${shared ? ' 共点' : ''}`);
          if (foldGone.has(si) || (after >= 0 && !foldGone.has(after)) || (at && stage !== at) || d > 0.15 || !inside || shared || t <= over) continue;
          const P = []; for (let k = 0; k < r.p.length; k += 2) P.push([r.p[k], r.p[k + 1]]);
          const i = j / 2, Lo = [0]; for (let k = 1; k < P.length; k++) Lo.push(Lo[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]));
          const chord = Math.hypot(P[i + 1][0] - P[i - 1][0], P[i + 1][1] - P[i - 1][1]), cut = Lo[i + 1] - Lo[i - 1] - chord;
          const map = (s) => (s <= Lo[i - 1] ? s : s >= Lo[i + 1] ? s - cut : Lo[i - 1] + ((s - Lo[i - 1]) * chord) / (Lo[i + 1] - Lo[i - 1] || 1));
          if (r.sg) r.sg = r.sg.map((v, k) => (k % 5 < 2 ? Math.round(map(v) * 10) / 10 : v));
          r.p.splice(j, 2);
          foldGone.add(si);
          R9.foldsDropped = (R9.foldsDropped ?? 0) + 1;
          log(`[mini] 去折返尖角：${stage} 之后，${r.sk ?? nameOf?.(r.n) ?? ''} #${roads.indexOf(r)} 点 (${P[i]}) 转 ${t.toFixed(0)}° 去掉`);
          return;
        }
      }
      if (process.env.FOLD_DEBUG && near.length) log(`[mini] 折返尖角盯点 ${si} (${fx},${fy}) ${stage} 之后：${near.join('；')}`);
    });
  }
  lapHook.fold = foldStep;
  const candidates = [];
  // The footbridges over the moat with no name in OSM, named where they are (ISSUES B61): 吴门桥 from 盘门 to the
  // south bank, a single stone arch; 蟠龙桥 between it and 人民桥, three arches (枣市桥's stones moved here in 2003).
  // Each footbridge's stone arches and real width (ar, w): 万年桥 three arches (rebuilt 2004), 吴门桥 one high arch
  // about 5 m wide, 蟠龙桥 three, about 4 m (枣市桥 was).
  // 吴门桥 really stands about 10 m over the water, 66 m long with flights of steps either side (盘门景区, ISSUES R43): its
  // deck's crown height over the street, `bh`.
  // Its one arch is at the south end, about 12 m (16 m really), the north half a solid flight on the water (pm_commons_65,
  // B204): `aw` the arch's width, at the start of the water from the bridge's first point.
  const FOOT_BRIDGES = new Map([['万年桥', { ar: 3 }], ['吴门桥', { ar: 1, w: 5, bh: 8, aw: 12 }], ['蟠龙桥', { ar: 3, w: 4 }]]);
  // The footbridge over the moat north of 阊门 (北码头) has no name anywhere we could find; it is level across the water on
  // stone piers, a straight granite flight with granite balustrades up to it at either end, some 4.5 m (全景 2017-05 from
  // the east bank, 卫星图: a narrow straight deck; ISSUES R43).
  const UNNAMED_FOOT_BRIDGES = [[-1891, 785, { bh: 4.5, bf: 1, w: 3 }]];
  {
    const NAMED = [['吴门桥', -764, -2515], ['蟠龙桥', -468, -2462]];
    for (const r of core.roads) {
      if (!r.b) continue;
      if (r.k === 4 && r.p.length === 4) {
        const mx = (r.p[0] + r.p[2]) / 2, my = (r.p[1] + r.p[3]) / 2;
        const hit = NAMED.find(([, x, y]) => Math.hypot(mx - x, my - y) < 30);
        if (hit) {
          r.n = nameIndex(hit[0]);
        }
        const plain = UNNAMED_FOOT_BRIDGES.find(([x, y]) => Math.hypot(mx - x, my - y) < 20);
        if (plain) Object.assign(r, plain[2]);
      }
      const F = FOOT_BRIDGES.get(nameOf(r.n));
      if (F) Object.assign(r, F);
    }
  }
  log(`[mini] footpaths that are really lanes: ${fixMappedLanes(core.roads, nameOf)}`);
  const midInTown = (r) => { const m = Math.floor(r.p.length / 4) * 2; return pointInRing([r.p[m], r.p[m + 1]], moatRing); };
  log(`[mini] named footpaths in the town walked and ridden as lanes: ${walkedLanes(core.roads, nameOf, midInTown).join(' ')}`);
  log(`[mini] pedestrian stretches of paved car streets driven through: ${driveThroughPaved(core.roads, nameOf)}`);
  // The footpaths of the moat belt (ISSUES B61): most of their length within 90 m of the moat's centre line,
  // either bank, and the footbridges over it. Kept whole, not thinned.
  const ringDist = (x, y) => {
    let d = Infinity;
    for (const s of ringSegs.near(x, y, 120)) d = Math.min(d, closestOnSegment(x, y, s[0], s[1], s[2], s[3])[2]);
    return d;
  };
  const moatPath = (r) => {
    if (r.k !== 4) return false;
    let near = 0;
    for (let i = 0; i < r.p.length; i += 2) if (ringDist(r.p[i], r.p[i + 1]) < 90) near++;
    return near / (r.p.length / 2) >= 0.7;
  };
  // (Added after the other roads are settled, so the streets keep their numbers and what is seeded by them.)
  const moatPaths = [];
  // 东吴桥: a concrete bridge on columns from 苏州大学 over the moat and on east past the old blocks, about 6 m up, a 7 m
  // deck with a dashed yellow line between pale green balustrades with ball-topped posts and black lamps; at the campus
  // end it comes down round a spiral (全景 2017-05 on the deck; ISSUES R43). Cars from the campus use it, the town's
  // traffic doesn't (`nt`, roadStandard.mjs BARRIER_BRIDGES). Kept whole, with the moat paths; Terrain lays it out as a
  // town viaduct (`vd`).
  const DONGWU = { w: 7, vd: 6 };
  const dongwu = [];
  core.roads.forEach((r, i) => {
    if (nameOf(r.n) === '东吴桥') {
      const p = warpFlat(r.p, false, 8);
      if (p.length >= 4) dongwu.push({ ...r, ...DONGWU, p });
      return;
    }
    const inside = allInPatch(r.p);
    if (r.k === 4 && !inside && !moatPath(r)) return;
    if (r.k === 4 && !inside) {
      const p = warpFlat(r.p, false, 8);
      if (p.length >= 4) moatPaths.push({ ...r, p, mp: 1 });
      return;
    }
    const p = warpFlat(r.p, false, 8);
    if (p.length < 4) return;
    const road = { ...r, p };
    if (inside || r.k <= 1 || r.k === 3 || KEY_STREETS.has(nameOf(r.n))) kept.push(road);
    else {
      let len = 0;
      for (let j = 0; j + 3 < p.length; j += 2) len += Math.hypot(p[j + 2] - p[j], p[j + 3] - p[j + 1]);
      candidates.push({ road, len, prio: (r.n >= 0 ? 1000 : 0) + len + hash01(i), town: midInTown(r) });
    }
  });
  const segGrid = new BoxGrid(30);
  const addSegs = (r) => {
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4);
      segGrid.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), { ax, ay, bx, by, half: r.w / 2 });
    }
  };
  kept.forEach(addSegs);
  candidates.sort((a, b) => b.prio - a.prio);
  let droppedCrowded = 0, droppedWet = 0;
  for (const c of candidates) {
    const { road, len } = c;
    const p = road.p;
    let samples = 0, crowded = 0, inWater = 0;
    let along = 0;
    for (let j = 0; j + 3 < p.length; j += 2) {
      const ax = p[j], ay = p[j + 1], bx = p[j + 2], by = p[j + 3];
      const L = Math.hypot(bx - ax, by - ay);
      for (let t = 0; t < L; t += 3) {
        const s = along + t;
        if (s < 10 || s > len - 10) continue;
        const x = ax + ((bx - ax) * t) / L, y = ay + ((by - ay) * t) / L;
        samples++;
        if (!road.b && wet.get(x, y)) inWater++;
        for (const g of segGrid.near(x, y, 30)) {
          if (closestOnSegment(x, y, g.ax, g.ay, g.bx, g.by)[2] < g.half + road.w / 2 + 12) { crowded++; break; }
        }
      }
      along += L;
    }
    // (A lane registered in 无名路.tsv or added from extra-ways (sk, T44) stays whatever the squeeze says: the sweep's
    // tables are kept on it; F3 无名37 and F1 无名43 had gone, frontage-lint 「游戏地图里没有」.)
    if (samples && inWater / samples > 0.1 && !road.sk) { droppedWet++; continue; }
    if (samples && crowded / samples > 0.35) { droppedCrowded++; c.crowded = true; continue; }
    kept.push(road);
    addSegs(road);
  }
  const vkey = (x, y) => `${x},${y}`;
  // A crowded piece that joins the rest of its lane to a street (main or medium class, or a
  // pedestrian or stone street) comes back: without it the lane stops short of the street it really
  // opens onto (官库巷 at 人民路, 瓣莲巷 at 养育巷, 西支家巷 at 道前街, 第一天门 at 宫巷). So does a
  // piece between two kept stretches of the same lane. Lanes meeting other lanes stay thinned.
  /** Mapped as lanes, really part of a pedestrian street: 太监弄's arm up to 观前街 (B12). */
  const WALKED_PIECES = new Set(['太监弄']);
  let rejoined = 0;
  /** Every crowded piece brought back, for the one-way pass below. */
  const restored = [];
  const rejoinedNames = [];
  for (let grew = true; grew; ) {
    grew = false;
    const at = new Map();
    for (const r of kept) for (let j = 0; j < r.p.length; j += 2) {
      const k = vkey(r.p[j], r.p[j + 1]);
      if (!at.has(k)) at.set(k, { names: new Set(), street: false });
      at.get(k).names.add(r.n ?? -1);
      if (r.k <= 1 || r.k === 3) at.get(k).street = true;
    }
    for (const c of candidates) {
      const r = c.road, n = r.p.length;
      if (!c.crowded || r.n == null || r.n < 0 || r.k !== 2) continue;
      const ends = [at.get(vkey(r.p[0], r.p[1])), at.get(vkey(r.p[n - 2], r.p[n - 1]))];
      const own = (s) => s?.names.has(r.n), other = (s) => s?.street && [...s.names].some((m) => m !== r.n);
      // Joins its lane to a street, or fills a gap between two kept stretches of it (碧凤坊).
      if (!((own(ends[0]) && (other(ends[1]) || own(ends[1]))) || (own(ends[1]) && other(ends[0])))) continue;
      c.crowded = false;
      if (WALKED_PIECES.has(nameOf(r.n))) r.k = 3;
      kept.push(r);
      restored.push(r);
      addSegs(r);
      droppedCrowded--;
      rejoined++;
      rejoinedNames.push(nameOf(r.n));
      grew = true;
    }
  }
  // Every named lane inside the moat comes back, crowded or not (用户 10-06: as close to the real
  // network as the squeeze allows, R25). Those narrower than a car (4.5 m) are walked and ridden only.
  let named = 0;
  for (const c of candidates) {
    // (And a lane with tables of its own though no name, 无名3, T44.)
    if (!c.crowded || !c.town || ((c.road.n == null || c.road.n < 0) && !c.road.sk) || c.road.k !== 2) continue;
    c.crowded = false;
    kept.push(c.road);
    restored.push(c.road);
    addSegs(c.road);
    droppedCrowded--;
    named++;
  }
  // Lanes left cut off from the rest of the network (坝上巷 once 园林路 went, 西墙角, 钟楼东路, R25) get back
  // the shortest run of crowded pieces, of any lane, that joins them up again.
  const MAX_REJOIN = 250;
  let reconnected = 0;
  // Cars first (a car road joined up only by a lane too narrow for them is still cut off for them), then everyone.
  const carRoad = (r) => r.k <= 1 || (r.k === 2 && r.w >= 4.5);
  for (const carsOnly of [true, false]) for (let pass = 0; pass < 100; pass++) {
    const par = new Map();
    const find = (a) => { while (par.get(a) !== a) { par.set(a, par.get(par.get(a))); a = par.get(a); } return a; };
    const join = (a, b) => { if (!par.has(a)) par.set(a, a); if (!par.has(b)) par.set(b, b); par.set(find(a), find(b)); };
    for (const r of kept) if (!carsOnly || carRoad(r)) for (let j = 0; j + 3 < r.p.length; j += 2) join(vkey(r.p[j], r.p[j + 1]), vkey(r.p[j + 2], r.p[j + 3]));
    const size = new Map();
    for (const k of par.keys()) size.set(find(k), (size.get(find(k)) ?? 0) + 1);
    let main = null;
    for (const [k, n] of size) if (!main || n > size.get(main)) main = k;
    // The dropped pieces as a graph, vertex to vertex (a lane may meet one partway along: 坝上巷 and 园林路).
    const edges = new Map();
    for (const c of candidates) {
      if (!c.crowded || c.road.k !== 2 || (carsOnly && !carRoad(c.road))) continue;
      const p = c.road.p;
      for (let j = 0; j + 3 < p.length; j += 2) {
        const a = vkey(p[j], p[j + 1]), b = vkey(p[j + 2], p[j + 3]), L = Math.hypot(p[j + 2] - p[j], p[j + 3] - p[j + 1]);
        for (const [u, v] of [[a, b], [b, a]]) { if (!edges.has(u)) edges.set(u, []); edges.get(u).push({ to: v, c, L }); }
      }
    }
    // Shortest run from any island vertex to the main network (Dijkstra over the dropped pieces).
    let best = null;
    const dist = new Map(), via = new Map(), queue = [];
    for (const k of par.keys()) if (find(k) !== main && edges.has(k)) { dist.set(k, 0); queue.push(k); }
    while (queue.length) {
      queue.sort((a, b) => dist.get(a) - dist.get(b));
      const u = queue.shift();
      if (par.has(u) && find(u) === main) { best = u; break; }
      for (const e of edges.get(u) ?? []) {
        const d = dist.get(u) + e.L;
        if (d > MAX_REJOIN || d >= (dist.get(e.to) ?? Infinity)) continue;
        dist.set(e.to, d); via.set(e.to, { from: u, c: e.c });
        if (!queue.includes(e.to)) queue.push(e.to);
      }
    }
    if (!best) break;
    const before = reconnected;
    for (let k = best; via.has(k); k = via.get(k).from) {
      const { c } = via.get(k);
      if (!c.crowded) continue;
      c.crowded = false;
      kept.push(c.road);
      restored.push(c.road);
      addSegs(c.road);
      droppedCrowded--;
      reconnected++;
      rejoinedNames.push(nameOf(c.road.n) || '无名');
    }
    if (reconnected === before) break;
  }
  // A piece brought back between stretches of a one-way lane, mapped two-way, takes the lane's one-way:
  // 碧凤坊's middle is one-way west like the rest (百度全景 2019, R24), and two-way it was a way in that
  // no car could reach (R27). Only where the same lane runs one-way into or out of the piece's end.
  /** Lanes one-way their whole length though the data has a stretch two-way: 碧凤坊 west from 临顿路 to 宫巷 (全景 2019). */
  /** Streets two-way though the data has them one-way: 白塔西路, a yellow line down the middle and traffic both
   * ways at every point from 温家岸 to 长康里 (百度全景 2019, ISSUES R31); 东中市 west of 中街路, a steel railing
   * down the middle and traffic either side of it (全景 2022-01, ISSUES R48; divided below). */
  const TWO_WAY_STREETS = new Set(['白塔西路', '东中市']);
  let twoWay = 0;
  for (const r of kept) if (r.o && TWO_WAY_STREETS.has(nameOf(r.n))) { delete r.o; twoWay++; }
  log(`[mini] made two-way: ${twoWay} ways`);
  const ONE_WAY_LANES = new Set(['碧凤坊']);
  let inherited = 0;
  for (const r of [...restored, ...kept.filter((k) => ONE_WAY_LANES.has(nameOf(k.n)))]) {
    if (r.o || r.k !== 2 || r.n == null || r.n < 0) continue;
    const n = r.p.length, dirs = new Set();
    for (const [x, y, atStart] of [[r.p[0], r.p[1], true], [r.p[n - 2], r.p[n - 1], false]]) {
      for (const o of kept) {
        if (o === r || o.n !== r.n || !o.o) continue;
        const m = o.p.length;
        const oStart = o.p[0] === x && o.p[1] === y, oEnd = o.p[m - 2] === x && o.p[m - 1] === y;
        if (!oStart && !oEnd) continue;
        // Does the neighbour's traffic arrive at the shared point? Then ours leaves it, and the other way round.
        const arrives = (oEnd && o.o > 0) || (oStart && o.o < 0);
        dirs.add(arrives === atStart ? 1 : -1);
      }
    }
    if (dirs.size !== 1) continue;
    r.o = [...dirs][0];
    inherited++;
  }
  log(`[mini] restored lane pieces made one-way like the rest of their lane: ${inherited}`);
  // Bridges and stubs whose connections were dropped would float on their own.
  for (let pass = 0; pass < 4; pass++) {
    const uses = new Map();
    for (const r of kept) for (let j = 0; j < r.p.length; j += 2) { const k = vkey(r.p[j], r.p[j + 1]); uses.set(k, (uses.get(k) ?? 0) + 1); }
    const before = kept.length;
    for (let i = kept.length - 1; i >= 0; i--) {
      const r = kept[i];
      // (The moat belt's footpaths and footbridges stay: they join paths across the open ground.)
      if (r.k <= 1 || r.k === 3 || r.mp || r.sk || allInPatch(r.p)) continue;
      const n = r.p.length;
      const a = uses.get(vkey(r.p[0], r.p[1])) > 1, b = uses.get(vkey(r.p[n - 2], r.p[n - 1])) > 1;
      let len = 0;
      for (let j = 0; j + 3 < n; j += 2) len += Math.hypot(r.p[j + 2] - r.p[j], r.p[j + 3] - r.p[j + 1]);
      if ((r.b && !(a && b)) || (!a && !b && len < 40)) kept.splice(i, 1);
    }
    if (kept.length === before) break;
  }
  kept.push(...moatPaths);
  log(`[mini] moat belt footpaths kept: ${moatPaths.length}`);
  kept.push(...dongwu);
  log(`[mini] 东吴桥 kept: ${dongwu.length} ways, ${dongwu.reduce((n, r) => n + r.p.length / 2, 0)} points`);
  // 扫街补回的无名巷 (D5 spot-check 11-10): lanes without a name the squeeze left out as crowded, which the panoramas walk
  // down and the sweep's points stand in (the game's camera had stood on the next street over): [real point on the lane].
  // The crowded way through each point comes back whole, last, so the other roads keep their numbers.
  // 庆元坊's arm north to 马医科 past the 老年大学 gate (全景 2014-05 庆元坊 #1); the back lane behind 平安坊's east side
  // (全景 2019-04 无名巷 #1).
  /** The 现实表's lane-mouth and junction yards (plazas): not courts the streets stop at. */
  const MOUTH_YARDS = new Set();
  /** Each MOUTH_YARDS yard's row frame (the way its street runs there), B148. */
  const MOUTH_YARD_FRAME = new Map();
  const SWEEP_LANES = [[-451, -49], [-87, 242]];
  {
    const back = [];
    for (const [x, y] of SWEEP_LANES) {
      const [mx, my] = warp(x, y);
      let best = null;
      for (const c of candidates) {
        if (!c.crowded || c.road.k !== 2) continue;
        for (let j = 0; j + 3 < c.road.p.length; j += 2) { const d = closestOnSegment(mx, my, ...c.road.p.slice(j, j + 4))[2]; if (!best || d < best.d) best = { c, d }; }
      }
      if (!best || best.d > 4) { back.push(`(${x},${y}) 没找到`); continue; }
      best.c.crowded = false;
      kept.push(best.c.road);
      addSegs(best.c.road);
      droppedCrowded--;
      back.push(`(${x},${y})`);
    }
    log(`[mini] 扫街补回的无名巷: ${back.join(' ')}`);
  }
  log(`[mini] roads kept ${kept.length} of ${core.roads.length} (lanes dropped: ${droppedCrowded} crowded, ${droppedWet} in water; ${rejoined} crowded pieces kept to join their lanes up, ${named} named lanes in the town, ${reconnected} to join cut-off lanes to the network: ${rejoinedNames.join(' ')})`);
  // 临顿路 is a boulevard of two carriageways with planted belts (百度全景, 2019), mapped as one
  // two-way line: it is divided here, so its profile can lay it out as 人民路's is. 临顿河 runs
  // just behind its west pavement, closer in the squeezed map than the street is wide, so the
  // carriageways move east where the canal comes near (the southbound one keeps its pavement
  // and a bank's width clear of the water).
  // North of the 西北街/东北街 crossing the same boulevard carries straight on as 齐门路 (全景 2019-04, ISSUES
  // R42): the two streets' carriageways meet end to end there, an open crossroads, rather than each closing
  // up to the one point the map has (which left a knot of tapers and pavement in the middle).
  const plainWay = (r) => r.k <= 1 && !r.o && !r.u && r.p.length >= 4;
  const endKeys = (name) => new Set(kept.filter((r) => names[r.n] === name && plainWay(r)).flatMap((r) => [vkey(r.p[0], r.p[1]), vkey(r.p.at(-2), r.p.at(-1))]));
  const qmStart = [...endKeys('临顿路')].find((k) => endKeys('齐门路').has(k));
  const ldSplit = {};
  /** 齐门路 south of this (北园路 and the way back to its line): laid out here, past 苏州博物馆, and left so. */
  let qmLaidBelow = -Infinity;
  {
    const width = carriagewayWidth('临顿路'), apart = width + 0.3, walk = 3.4, bank = 1.2;
    // (Not by its own bridges: the canal crossing under it there isn't one along its bank. The one by 西北街
    // pushed the street's north end 6 m east, off 齐门路's line, R42.)
    const bridges = kept.filter((r) => names[r.n] === '临顿路' && r.b).flatMap((r) => r.p.slice(0, -2).flatMap((_v, i) => (i % 2 ? [] : [r.p.slice(i, i + 4)])));
    const byBridge = (x, y) => bridges.some((q) => closestOnSegment(x, y, q[0], q[1], q[2], q[3])[2] < 12);
    const room = (x, y, nx, ny) => {
      if (byBridge(x, y)) return Infinity;
      for (let d = 1; d < 30; d += 0.5) if (wet.get(x - nx * d, y - ny * d)) return d;
      return Infinity;
    };
    const stats = divideStreet(kept, names, '临顿路', [0, 1], (x, y, nx, ny) => {
      // The least room nearby, so the offset doesn't swing from vertex to vertex.
      let least = Infinity;
      for (const t of [-24, -12, 0, 12, 24]) least = Math.min(least, room(x - ny * t, y + nx * t, nx, ny));
      const left = Math.min(apart / 2, Math.max(0.5, least - width / 2 - walk - bank));
      return [apart - left, left];
    }, {
      through: qmStart ? [qmStart] : [], out: ldSplit, leave: kept.filter((r) => names[r.n] === '齐门路'),
      // Toward 齐门路 the shift for the canal is evened out over no more than the way left, so the street
      // comes back toward its line as the canal turns away, not carrying the canal's shift on into the crossing.
      reach: qmStart ? (x, y) => Math.min(60, Math.max(12, Math.hypot(x - +qmStart.split(',')[0], y - +qmStart.split(',')[1]))) : undefined,
    });
    log(`[mini] 临顿路 divided: ${JSON.stringify(stats)}${qmStart ? `, carries on into 齐门路 at ${qmStart}` : ''}`);
  }
  // 齐门路 from there to 北园路 (全景 2019-04): two lanes each way, a hedge belt with trees either side; outside
  // the west belt a side lane where cars park, outside the east one only the pavement and 苏州博物馆's wall.
  // The squeezed map has the museum's west range 8.5 m from the street's line (13 m really), so the street
  // moves west past it, as far as 平家巷; at the crossing it starts where 临顿路's carriageways end.
  {
    const sec = PROFILES.齐门路.sections[0], wide = (side) => { const s = wayOf(sec, side); return s.motor + s.belt + s.lane; };
    // (A little more than the painted median's 0.3 m between them: the bend past the museum brings them closer.)
    // North of 北园路 one carriageway each way either side of the double yellow line, nothing between them (全景 2019-04;
    // carriagewayWidth is the widest section's, the belted one south of 北园路, which left a 5 m strip down the middle).
    const sec1 = PROFILES.齐门路.sections[1];
    const east = wide('right') / 2 + 0.25, west = wide('left') / 2 + 0.25, north = wayOf(sec1, 'right').motor / 2 + 0.15;
    const crossAt = (cross) => {
      const mine = new Set(kept.filter((r) => names[r.n] === '齐门路').flatMap((r) => r.p.flatMap((v, i) => (i % 2 ? [] : [vkey(v, r.p[i + 1])]))));
      for (const r of kept) if (names[r.n] === cross) for (let i = 0; i < r.p.length; i += 2) if (mine.has(vkey(r.p[i], r.p[i + 1]))) return r.p[i + 1];
      return null;
    };
    const ease = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
    const q = qmStart && ldSplit.split?.get(qmStart);
    const [jx, jy] = qmStart ? qmStart.split(',').map(Number) : [0, -Infinity];
    const r0 = q ? (q.right[0] - jx) * q.nx + (q.right[1] - jy) * q.ny : east, l0 = q ? -((q.left[0] - jx) * q.nx + (q.left[1] - jy) * q.ny) : west;
    const pj = crossAt('平家巷'), by = crossAt('北园路');
    qmLaidBelow = by + 25;
    /** How far west the street moves past the museum, easing back to its line north of 平家巷. */
    const MUSEUM_SHIFT = 4.5;
    const stats = divideStreet(kept, names, '齐门路', [0, 1], (x, y) => {
      // North of 北园路: no belts, the carriageways as far apart as before (R30).
      const s = MUSEUM_SHIFT * (1 - ease((y - pj + 23) / 48));
      // (Closing up over the first few metres past the crossing: a longer taper left a planted nose in the road.)
      const toNorth = ease((y - by) / 8);
      let right = east - s + (north - east + s) * toNorth, left = west + s + (north - west - s) * toNorth;
      // Out of the crossing the median eases over from where 临顿路's ends; the carriageways close up to each
      // other at once (临顿路's are wider), so no strip of ground opens between them.
      const t = ease((y - jy) / 15), mid = (r0 - l0) / 2 + ((right - left) / 2 - (r0 - l0) / 2) * t, half = (right + left) / 2;
      return [half + mid, half - mid];
    }, { fixed: q ? new Map([[qmStart, q]]) : undefined, smooth: false });
    log(`[mini] 齐门路 divided: ${JSON.stringify(stats)}, from 临顿路 [${r0.toFixed(1)}, ${l0.toFixed(1)}]`);
  }
  // Other streets with belts of hedge and trees each side and side lanes outside them (三块板: 养育巷,
  // 中街路, 司前街, 东大街, 景德路; 百度全景 2019-2022, ISSUES R29; 白塔东路 from 临顿路 to 平江路, R43), mapped as
  // one two-way line. No canal close by: the carriageways sit evenly either side of it.
  // (白塔东路 only as far as its bridge over 平江河: east of it a plain two-way road.)
  const btWest = new Set();
  {
    const own = kept.filter((r) => names[r.n] === '白塔东路' && !r.o && !r.u && r.p.length >= 4);
    const ends = (r) => [vkey(r.p[0], r.p[1]), vkey(r.p.at(-2), r.p.at(-1))];
    const reached = new Set(kept.filter((r) => names[r.n] === '临顿路').flatMap((r) => r.p.flatMap((v, i) => (i % 2 ? [] : [vkey(v, r.p[i + 1])]))));
    for (let grew = true; grew; ) {
      grew = false;
      for (const r of own) if (!r.b && !btWest.has(r) && ends(r).some((k) => reached.has(k))) { btWest.add(r); ends(r).forEach((k) => reached.add(k)); grew = true; }
    }
  }
  // Each section sets its carriageways off the line by its own width, so they meet at the yellow line all the way:
  // spaced by the widest section's (the belted one), the narrower sections left a 2-4.5 m strip down the middle that
  // was paved and planted with street trees (景德路 west of 学士街, 中街路 north of 西墙角, 东大街 south of 新市路,
  // 养育巷 by 干将路: ISSUES R48, as 齐门路 in R47). At a section's end, where the ways change width, they are spaced
  // for the narrower section and ease out to the wider one's spacing over SECTION_EASE into it: the wider pair overlaps
  // a little at the yellow line there, rather than the narrower pair leaving a wedge of kerbed ground between them.
  const SECTION_EASE = 5;
  /** Joins a two-way street's ways end to end where they meet at a vertex no other road uses (R48). */
  function joinBreaks(name) {
    const plain = (r) => names[r.n] === name && r.k <= 1 && !r.o && !r.u && !r.b && r.p.length >= 4;
    for (let joined = true; joined; ) {
      joined = false;
      const uses = new Map();
      for (const r of kept) for (let i = 0; i < r.p.length; i += 2) { const k = vkey(r.p[i], r.p[i + 1]); uses.set(k, (uses.get(k) ?? 0) + 1); }
      const own = kept.filter(plain);
      for (const a of own) {
        const ka = vkey(a.p.at(-2), a.p.at(-1));
        if (uses.get(ka) !== 2) continue;
        const b = own.find((o) => o !== a && o.k === a.k && o.w === a.w && (vkey(o.p[0], o.p[1]) === ka || vkey(o.p.at(-2), o.p.at(-1)) === ka));
        if (!b) continue;
        const bp = vkey(b.p[0], b.p[1]) === ka ? b.p : reversed(b.p);
        a.p = a.p.concat(bp.slice(2));
        kept.splice(kept.indexOf(b), 1);
        joined = true;
        break;
      }
    }
  }
  function reversed(p) { const q = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); return q; }
  // (白塔西路: a belt on its north side only, R57.)
  for (const name of ['养育巷', '中街路', '司前街', '东大街', '景德路', '白塔东路', '白塔西路']) {
    if (name !== '白塔东路') joinBreaks(name); // (白塔东路's ways are picked out by object: btWest.)
    const prof = PROFILES[name], axis = streetAxis(kept, names, name, prof.from);
    // (Where the ways' width will step: applyRoadProfiles keeps a way's end at a junction within 25 m of the section's
    // end for the cut (中街路's ways end 6 m short of oblique 西墙角, where a path comes in), else cuts at the junction with
    // the cross street. The cross street's middle near the street, sectionEnd, can be metres off either. Plain breaks in
    // the street, a vertex only its two ways share, are joined up first: joinBreaks.)
    const uses = new Map();
    for (const r of kept) for (let i = 0; i < r.p.length; i += 2) { const k = vkey(r.p[i], r.p[i + 1]); uses.set(k, (uses.get(k) ?? 0) + 1); }
    const wayEnds = axis.own.flatMap((r) => [[r.p[0], r.p[1]], [r.p.at(-2), r.p.at(-1)]]).filter(([x, y]) => uses.get(vkey(x, y)) > 1);
    const ownKeys = new Set(axis.own.flatMap((r) => r.p.flatMap((v, i) => (i % 2 ? [] : [vkey(v, r.p[i + 1])]))));
    const nearest = (e, pts) => { let best = null, d = 25; for (const [x, y] of pts) { const a = axis.along(x, y); if (Math.abs(a - e) < d) { d = Math.abs(a - e); best = a; } } return best; };
    const ends = prof.sections.map((sec) => {
      const e = sectionEnd(axis, sec.until);
      if (!Number.isFinite(e)) return e;
      const cross = typeof sec.until === 'string' ? kept.filter((r) => names[r.n] === sec.until).flatMap((r) => r.p.flatMap((v, i) => (i % 2 === 0 && ownKeys.has(vkey(v, r.p[i + 1])) ? [[v, r.p[i + 1]]] : []))) : [];
      return nearest(e, wayEnds) ?? nearest(e, cross) ?? e;
    });
    const half = (sec, side) => { const w = wayOf(sec, side); return (w.motor + (w.split === 'belt' ? w.belt : 0) + w.lane) / 2 + 0.15; };
    const halves = prof.sections.map((sec) => [half(sec, 'right'), half(sec, 'left')]);
    const ease = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
    const offsets = (x, y) => {
      const at = axis.along(x, y);
      let [r, l] = halves[0];
      for (let i = 0; i + 1 < halves.length; i++) {
        if (!Number.isFinite(ends[i])) continue;
        const narrower = halves[i + 1][0] + halves[i + 1][1] < halves[i][0] + halves[i][1];
        const t = ease((at - ends[i]) / SECTION_EASE + (narrower ? 0 : 1));
        r += (halves[i + 1][0] - r) * t; l += (halves[i + 1][1] - l) * t;
      }
      return [r, l];
    };
    const stats = divideStreet(kept, names, name, [0, 1], offsets, { smooth: false, ...(name === '白塔东路' ? { only: (r) => btWest.has(r) } : {}) });
    log(`[mini] ${name} divided by section: ${JSON.stringify(stats)}`);
  }
  // 东中市 west of 中街路 (全景 2022-01, ISSUES R48): some 13 m, a steel railing down the middle, one lane each way and
  // a non-motor lane by the kerb where cars park; no street trees. The map has a 6.6 m one-way lane there.
  {
    const at = new Set(kept.filter((r) => names[r.n] === '中街路').flatMap((r) => r.p.flatMap((v, i) => (i % 2 ? [] : [vkey(v, r.p[i + 1])]))));
    const xs = kept.filter((r) => names[r.n] === '东中市').flatMap((r) => r.p.flatMap((v, i) => (i % 2 === 0 && at.has(vkey(v, r.p[i + 1])) ? [v] : [])));
    const x0 = xs.length ? Math.min(...xs) : -Infinity;
    const west = (r) => (r.p[0] + r.p.at(-2)) / 2 < x0 - 1;
    const half = 6.5 / 2 + 0.15;
    const stats = divideStreet(kept, names, '东中市', [1, 0], () => [half, half], { only: west });
    let n = 0;
    for (const r of kept) if (names[r.n] === '东中市' && r.o && west(r)) { r.m = 1; r.pt = -1; n++; }
    log(`[mini] 东中市 west of 中街路 divided: ${JSON.stringify(stats)}, ${n} carriageways railed`);
  }
  // Streets laid out section by section as they really are (人民路: lib/streetProfiles.mjs), before
  // the carriageways are pushed apart, since what divides them decides how close they come.
  const profiled = locateProfiles(kept, names, log);
  const roadProfiles = applyRoadProfiles(kept, profiled);
  log(`[mini] street profiles: ${JSON.stringify(roadProfiles.stats)} carriageway ways laid out`);
  // 十梓街 east of 凤凰街 (全景 2022-09; the 2020-21 ones are of the metro works, hoardings down half the road): some
  // 14 m, a green steel railing down the middle, one lane each way and a painted non-motor lane by the kerb where cars
  // park. The map has two 4.8 m one-way ways some 6-8 m apart; left so, a strip of grass with plane trees ran between
  // them (ISSUES R48).
  {
    const fh = kept.filter((r) => names[r.n] === '凤凰街').flatMap((r) => r.p.filter((_v, i) => i % 2 === 0));
    const east = fh.length ? Math.max(...fh) : Infinity;
    let n = 0;
    for (const r of kept) {
      if (names[r.n] !== '十梓街' || !r.o || r.k > 1 || r.b) continue;
      if ((r.p[0] + r.p.at(-2)) / 2 < east - 10) continue;
      r.w = 7; r.f = 3; r.fp = 1; r.m = 1; r.jn = 1;
      n++;
    }
    log(`[mini] 十梓街 east of 凤凰街: ${n} one-way ways railed and drawn together`);
  }
  // 桃花坞大街 west of 中街路 (B3, ISSUES B132, 全景 2020-03, 2022-09 #5–17): one road of some 10 m, a yellow line, a lane
  // each way to the kerb where cars park, no trees and no belt. The map has two 6.6 m one-way ways; left so, a hedge
  // belt ran between them. (Its paved part east of 中街路 is a pedestrian street, `s` 3.)
  {
    let n = 0;
    for (const r of kept) {
      if (names[r.n] !== '桃花坞大街' || !r.o || r.s === 3 || r.b) continue;
      for (const k of ['f', 'fp', 'v', 'vt', 'vs', 'vh']) delete r[k];
      // (B3 re-sweep: white parking bays along each kerb, cars parked in them, 全景 2022-09 #8, #9, #13; markings.ts.)
      // (Second road re-sweep 11-07: 5.9 m each (under 6, so markings.ts paints it as a carriageway drawn together), a lane and the parking strip, so the far kerb's white bays stand where the
      // panorama has them, some eight metres off: at 5 they were under the view's foot, 2022-09 #13 looking 164°, #14 165°.)
      r.w = 5.9; r.m = 2; r.jn = 1; r.pt = -1; r.pk = 1;
      n++;
    }
    log(`[mini] 桃花坞大街 west of 中街路: ${n} one-way ways drawn together, a yellow line between, parking bays at the kerbs`);
  }
  // 桃花桥路 (B3, B132): its trees by section, no street trees north of 韩衙庄 and camphors south of it (全景 2022-09). The
  // profile's `road` has cut its two-way way at the sections; applyRoadProfiles lays out only one-way carriageways.
  {
    const L = profiled.find((l) => l.name === '桃花桥路');
    let n = 0;
    for (const r of L?.axis.own ?? []) {
      if (!kept.includes(r) || r.o || r.p.length < 4) continue;
      // (The middle of its middle segment: a piece of two points is judged by its middle, not an end at the section's end.)
      const i = Math.floor((r.p.length / 2 - 1) / 2) * 2;
      const s = L.sectionAt((r.p[i] + r.p[i + 2]) / 2, (r.p[i + 1] + r.p[i + 3]) / 2);
      if (s.walkTree != null) { r.pt = s.walkTree; n++; }
      // (B3 second re-sweep: white parking bays along the kerbs north of 韩衙庄, 全景 2022-09 #1, #3–6.)
      if (s.pk) r.pk = 1;
    }
    log(`[mini] 桃花桥路 trees by section: ${n} pieces`);
  }
  // 中街路 from 西墙角 to 桃花坞大街 (B3 second re-sweep, 全景 2022-09 #1, #4, 中街路-1巷): one yellow line down the middle,
  // not the profile's double one, and cars parked in white bays along both kerbs before the hoardings; over 桃坞桥 the
  // line only. The profile has laid it out as two one-way carriageways: drawn together as 桃花坞大街's west part is.
  {
    const L = profiled.find((l) => l.name === '中街路');
    let n = 0;
    for (const r of kept) {
      // (Its belted part south of 西墙角 is 9 m a carriageway: not these.)
      if (names[r.n] !== '中街路' || !r.o || r.u || r.p.length < 4 || r.w >= 6) continue;
      const i = Math.floor((r.p.length / 2 - 1) / 2) * 2;
      if (L?.sectionAt((r.p[i] + r.p[i + 2]) / 2, (r.p[i + 1] + r.p[i + 3]) / 2)?.name !== '西墙角—桃花坞大街') continue;
      r.m = 2; r.jn = 1;
      if (!r.b) r.pk = 1;
      n++;
    }
    log(`[mini] 中街路 north of 西墙角: ${n} carriageways drawn together, one yellow line, parking bays`);
  }
  // Junctions the warp squeezes up against a panorama's point, so that the lane opens straight ahead where the panorama has
  // it off to one side (B3 fifth re-sweep): [the street the junction is on, a real point beside the junction (the
  // vertex there of that street nearest its warp is the junction), a real point the way to slide it, metres along the
  // street]. Every road's vertex at the junction goes with it.
  // - 大营弄 at 前新街 (全景 2022-09 大营弄 #3 looking 171°): the mouth is some 12 m west, at the right edge; the warp put it
  //   2.6 m from the point, the lane ahead. 4.5 m west along 大营弄.
  // - 廖家巷 where the lane west (无名巷's way through) leaves it (2017-05 廖家巷 #1 looking 251°): the two-storey white
  //   house at the corner fills the view, the lane opening only at its left edge; the warp put the lane's mouth 7 m from
  //   the point, looking down it. 3.5 m down 廖家巷 to its bend.
  // - 廖家巷 at 桃花坞大街 (B3 现实表 11-07): the table has its mouth at -1159..-1163 and a two-storey row from -1163 to
  //   -1180 west of it; the warp put the lane across that row's east half. 1.5 m east along 桃花坞大街.
  {
    const JUNCTION_MOVES = [
      ['大营弄', [-1088, 1345], [-1120, 1338], 4.5],
      ['廖家巷', [-1155, 1245], [-1160, 1240], 3.5],
      ['桃花坞大街', [-1164, 1126], [-1130, 1131], 1.5],
    ];
    for (const [street, at, toward, dist] of JUNCTION_MOVES) {
      const [ax, ay] = warp(...at), [tx, ty] = warp(...toward);
      // The junction: the vertex of the street shared with another road, nearest the point.
      let best = null;
      for (const r of kept) {
        if (names[r.n] !== street) continue;
        for (let i = 0; i < r.p.length; i += 2) {
          const x = r.p[i], y = r.p[i + 1], d = Math.hypot(x - ax, y - ay);
          if (d > 12 || (best && d >= best.d)) continue;
          const shared = kept.some((q) => q !== r && q.p.some((_, j) => j % 2 === 0 && Math.hypot(q.p[j] - x, q.p[j + 1] - y) < 0.05));
          if (shared) best = { x, y, d, r, i };
        }
      }
      if (!best) { log(`[mini] junction move: none on ${street}`); continue; }
      // Slide along the street's segment from the junction toward `toward`.
      const { r, i } = best, cand = [];
      if (i >= 2) cand.push([r.p[i - 2], r.p[i - 1]]);
      if (i + 3 < r.p.length) cand.push([r.p[i + 2], r.p[i + 3]]);
      // (The neighbour the way of `toward`, by direction: the nearer one can lie the other way.)
      const along = ([qx, qy]) => ((qx - best.x) * (tx - best.x) + (qy - best.y) * (ty - best.y)) / (Math.hypot(qx - best.x, qy - best.y) || 1);
      const [nx, ny] = cand.reduce((a, b) => (along(b) > along(a) ? b : a));
      const L = Math.hypot(nx - best.x, ny - best.y), k = Math.min(dist, L - 0.6) / L;
      const to = [Math.round((best.x + (nx - best.x) * k) * 10) / 10, Math.round((best.y + (ny - best.y) * k) * 10) / 10];
      let moved = 0;
      for (const q of kept) for (let j = 0; j < q.p.length; j += 2) if (Math.hypot(q.p[j] - best.x, q.p[j + 1] - best.y) < 0.05) { q.p[j] = to[0]; q.p[j + 1] = to[1]; moved++; }
      log(`[mini] junction move: ${street} (${best.x.toFixed(1)},${best.y.toFixed(1)}) -> (${to.join(',')}), ${moved} vertices`);
    }
  }
  // Divided roads whose two carriageways overlap (人民路 by 北寺塔, 竹辉路, 新市路...) are pushed apart.
  // (齐门路 up to 北园路 is laid out as it should be already, its bend past 苏州博物馆 and all: R42.)
  const qmLaid = (r) => (names[r.n] === '齐门路' && r.p.every((v, i) => i % 2 === 0 || v <= qmLaidBelow));
  log(`[mini] carriageways separated ${JSON.stringify(separateCarriageways(kept, { keep: qmLaid }))}`);
  // (The profiles' marker for pairs drawn together has done its work.)
  for (const r of kept) delete r.jn;

  return { kept, addRoad, spliceRoads, setRoad, RUN_SKIPS, FOOT_BRIDGES, midInTown, vkey, MOUTH_YARDS,
    MOUTH_YARD_FRAME, profiled, roadProfiles };
}
