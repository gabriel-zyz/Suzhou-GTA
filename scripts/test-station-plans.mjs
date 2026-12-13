// Station plans (ISSUES B255): every street door is reachable from every
// platform through the gates, nothing outside the gates reaches a platform,
// and the interchanges keep their real arrangement. Runs on the entrances the
// game last placed (node scripts/metro-smoke.mjs --audit writes them).
//   node scripts/test-station-plans.mjs [station…]
import assert from 'node:assert/strict';
import { plan as P, loadEntries, centres, inputFor, cityStations } from './lib/metroPlans.mjs';
const { PlanRoutes, outboundOn: outbound, inboundOn: inbound } = await import('../src/metro/planFlows.ts');

const entries = loadEntries(),
  c = centres(entries);
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : cityStations;
const STEP = 0.3;
const compass = (p, a, b) => {
  const h = P.heading(b.x - a.x, b.z - a.z) + p.frame;
  return (((((Math.PI - h) * 180) / Math.PI) % 360) + 360) % 360;
};
let failures = 0;
const check = (ok, message) => {
  if (!ok) {
    failures++;
    console.log('  ✗ ' + message);
  }
};

/** Flood the walkable floor from `starts`; `closed` shuts every gate lane. */
function flood(p, starts, closed) {
  const seen = new Map();
  const key = (i, j, y) => `${i},${j},${Math.round(y * 4)}`;
  const queue = [];
  const nearFence = (x, z) =>
    p.fences.some((f) => {
      const { t, q, L } = P.project(f, x, z);
      return t > -0.3 && t < L + 0.3 && Math.abs(q) < 0.5;
    });
  const ok = (x, z, y) => P.walkablePlan(p, x, z, y) && !(closed && Math.abs(y - P.HALL_Y) < 0.5 && nearFence(x, z));
  for (const s of starts) {
    const i = Math.round(s.x / STEP),
      j = Math.round(s.z / STEP);
    const f = P.floorAt(p, i * STEP, j * STEP, s.y);
    if (!f) throw new Error(`${p.station}: start ${s.x.toFixed(1)},${s.z.toFixed(1)} y${s.y} has no floor`);
    queue.push([i, j, f.y]);
    seen.set(key(i, j, f.y), f.y);
  }
  while (queue.length) {
    const [i, j, y] = queue.pop();
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const x = (i + di) * STEP,
        z = (j + dj) * STEP;
      const f = P.floorAt(p, x, z, y);
      if (!f || Math.abs(f.y - y) > 0.4 || !ok(x, z, f.y)) continue;
      const k = key(i + di, j + dj, f.y);
      if (seen.has(k)) continue;
      seen.set(k, f.y);
      queue.push([i + di, j + dj, f.y]);
    }
  }
  flood.size = seen.size;
  return (x, z, y, r = 0.9) => {
    for (const [k, h] of seen) {
      if (Math.abs(h - y) > 0.5) continue;
      const [i, j] = k.split(',').map(Number);
      if (Math.hypot(i * STEP - x, j * STEP - z) < r) return true;
    }
    return false;
  };
}

for (const station of wanted) {
  const p = P.buildPlan(inputFor(station, entries, c));
  console.log(station);
  check(!p.conflicts.length, `布局冲突：${p.conflicts.join('；')}`);
  const expected = entries.filter((e) => e.station === station).length;
  check(p.doors.filter((d) => d.owner === station).length === expected, `站口数 ${p.doors.length} ≠ ${expected}`);
  // Where each platform's walkers arrive in the hall, and the foot of a deep
  // platform's second flight.
  // 乐桥 line 1 reaches the hall only through line 4's platforms (B256).
  const halled = p.decks.filter((d) => !d.twin);
  const arrivals = halled.map((d) => ({ ...P.toS(d.pose, P.arrival(d) + 0.8, 6.1), y: P.HALL_Y, deck: d }));
  const reach = flood(p, arrivals, false);
  console.log('  可走格', flood.size);
  for (const d of p.doors)
    check(reach(d.x - d.dx * 0.6, d.z - d.dz * 0.6, d.lift ? P.HALL_Y : P.STREET_Y), `${d.owner}${d.number} 从站台走不到`);
  for (const d of halled.filter(P.deep)) {
    const foot = { ...P.toS(d.pose, P.CORE_TOP + 0.4, 6.1), y: d.pose.y + 6 };
    check(flood(p, [foot], false)(arrivals[0].x, arrivals[0].z, P.HALL_Y), `${d.line}号线二段楼梯走不上站厅`);
  }
  // Each of line 1's escalators at 乐桥 leads along its passage to the door
  // of a different side platform, the platform floor just past it.
  const t = p.transfer;
  check(!!t === p.decks.some((d) => d.twin), '换乘扶梯和侧台对不上');
  if (t) {
    // The platform boards (markings.ts) and the escalator signs assume the
    // first core reaches face A (往龙道浜) and the second face B (twinIslands).
    check(t.faces[0] === false && t.faces[1] === true, `换乘扶梯两组该依次上 A、B 两侧站台：${t.faces}`);
    P.stairCores(t.deck).forEach((c, i) => {
      const head = { ...P.toS(c, P.CORE_TOP + 0.4, 6.1), y: c.y + 6 };
      const side = P.cores(t.side)[t.faces[i] ? 1 : 0];
      const door = P.toS(side, t.faces[i] ? 18 : -18, 7.66 - 0.35);
      check(P.walkablePlan(p, head.x, head.z, head.y), `换乘扶梯${i}梯顶走不上`);
      check(flood(p, [head], false)(door.x, door.z, 0, 0.5), `换乘扶梯${i}走不到侧台门口`);
      check(!flood(p, [head], false)(arrivals[0].x, arrivals[0].z, P.HALL_Y), `换乘扶梯${i}不该直通站厅`);
    });
  }
  const outside = flood(
    p,
    p.doors.map((d) => ({ x: d.x - d.dx * 0.6, z: d.z - d.dz * 0.6, y: d.lift ? P.HALL_Y : P.STREET_Y })),
    true,
  );
  for (const a of arrivals) check(!outside(a.x, a.z, a.y), `${a.deck.line}号线不过闸也能进`);
  // Passenger routes: from every platform through every gate line to every
  // street door, along walkable floor.
  // Recreate the worker boundary. No breadth-first searches should be
  // needed for live passenger trips after transferring the prepared walks.
  const original = new PlanRoutes(p);
  const data = new PlanRoutes(p).prepare();
  const routes = new PlanRoutes(p, structuredClone(data, { transfer: [data.open.buffer] }));
  for (const deck of halled)
    for (const start of P.cores(deck))
      for (const door of p.doors)
        for (const lane of [0, 1, 2]) {
          const face = { ...deck, pose: start };
          assert.deepEqual(routes.exitWalk(face, door, lane), original.exitWalk(face, door, lane));
        }
  assert.equal(routes.fields.size, 0, station + ' 客流仍在主线程寻路');
  let count = 0;
  for (const deck of halled)
    for (const j of [0, 1, 2])
      for (const door of p.doors.filter((d) => !d.lift)) {
        const path = routes.exitWalk(deck, door, j);
        check(!!path, `${deck.line}号线经闸道${j}到${door.owner}${door.number} 无路`);
        if (!path) continue;
        count++;
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1],
            b = path[i];
          const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.3);
          for (let k = 0; k <= n; k++) {
            const x = a.x + ((b.x - a.x) * k) / n,
              z = a.z + ((b.z - a.z) * k) / n;
            if (!P.floorAt(p, x, z, P.HALL_Y, 0)) {
              check(false, `${deck.line}号线到${door.owner}${door.number} 的人流穿墙 ${x.toFixed(1)},${z.toFixed(1)}`);
              k = n;
              i = path.length;
            }
          }
        }
      }
  console.log('  人流路线', count);
  // Whole passenger trips, train door to street and street to platform,
  // against walkablePlan at and above the hall: columns, fences and gate
  // posts included, not just floor.
  let trips = 0;
  for (const deck of halled)
    for (const door of p.doors.filter((d) => !d.lift))
      for (const face of [0, 1])
        for (const j of [0, 2]) {
          for (const route of [
            outbound(routes, deck, face, face ? 18 : -18, door, j, 1.2),
            inbound(routes, deck, door, j, face, face ? -6 : 6, 1.2),
          ]) {
            if (!route) continue;
            trips++;
            let bad;
            for (let i = 1; i < route.length && !bad; i++) {
              const a = route[i - 1],
                b = route[i];
              const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25);
              for (let k = 0; k <= n && !bad; k++) {
                const u = k / n,
                  y = a.y + (b.y - a.y) * u + deck.pose.y;
                // Below the hall is the island model's; above the landing, the street.
                if (y < P.HALL_Y - 0.05 || y > P.STREET_Y - 0.05) continue;
                const lx = a.x + (b.x - a.x) * u,
                  lz = a.z + (b.z - a.z) * u;
                // The head of this deck's own stair core, walked by the island rules.
                // Side platforms: face B's core lies across the tracks, at -9.6 - z.
                const v = deck.side && lz < -4.8 ? -9.6 - lz : lz > 6.1 + 3 ? 12.2 - lz : lz;
                if (Math.abs(v - 6.1) < 1.7 && Math.abs(lx) < 2) continue;
                const q = P.toS(deck.pose, lx, lz);
                // Passengers keep 0.25 m off walls (the player 0.42); the
                // floor is looked up near the route's height, which is only
                // interpolated between points.
                const f = P.floorAt(p, q.x, q.z, y, 0.2);
                const lane = f?.strip && P.beltLane(f.strip, q.x, q.z);
                const why = !f
                  ? '无地面'
                  : P.blockedAt(p, q.x, q.z, f.y)
                    ? '柱子或栏杆'
                    : lane && Math.abs(lane.gap) < 0.1
                      ? '扶梯扶手'
                      : '';
                if (why) bad = `${why} ${q.x.toFixed(1)},${q.z.toFixed(1)} y${y.toFixed(1)}`;
              }
            }
            check(!bad, `${deck.line}号线 ${door.owner}${door.number} 面${face} 道${j} 行人路线 ${bad}`);
          }
        }
  console.log('  整程行人', trips);
  // Up and down the centre line of every flight from the floor before it:
  // the height follows the stair with no step (a disc at the bend once held
  // walkers level a metre up, then snapped them 0.43 m, B255).
  // In-station flights start from the island model's stair, not a hall floor.
  for (const f of p.strips.filter((k) => k.kind === 'flight' && k.door)) {
    const L = Math.hypot(f.bx - f.ax, f.bz - f.az),
      ux = (f.bx - f.ax) / L,
      uz = (f.bz - f.az) / L;
    for (const dir of [1, -1]) {
      let y = dir > 0 ? f.ya : f.yb,
        bad;
      for (let k = 0; k <= Math.ceil((L + 1.6) / 0.1) && !bad; k++) {
        const t = dir > 0 ? -0.8 + k * 0.1 : L + 0.8 - k * 0.1;
        const g = P.floorAt(p, f.ax + ux * t, f.az + uz * t, y, 0);
        if (!g) bad = `无地面 t${t.toFixed(1)}`;
        else if (Math.abs(g.y - y) > 0.1) bad = `高度跳 ${(g.y - y).toFixed(2)} m t${t.toFixed(1)}`;
        else y = g.y;
      }
      check(!bad, `${f.door.owner}${f.door.number} 口楼梯${dir > 0 ? '上' : '下'}行 ${bad}`);
    }
  }
  const rule = { 南门: [5, 4, 90], 临顿路: [6, 1, 180] }[station];
  if (rule) {
    const [from, to, bearing] = rule;
    const d0 = p.decks.find((d) => d.line === from),
      d1 = p.decks.find((d) => d.line === to);
    const b = compass(p, P.toS(d0.pose, 0, 6.1), P.toS(d1.pose, 0, 6.1));
    check(
      Math.abs(((b - bearing + 540) % 360) - 180) < 45,
      `${to}号线在${from}号线的方位 ${b.toFixed(0)}°，应近 ${bearing}°`,
    );
    check(P.deep(d0) && !P.deep(d1), `${from}号线应在负三层、${to}号线在负二层`);
  }
}
assert.equal(failures, 0, `${failures} 项不过`);
console.log('station plans ok');
