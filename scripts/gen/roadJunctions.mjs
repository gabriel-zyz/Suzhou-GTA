// Junctions, and 苏州大学's gate.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, kept, vkey, spliceRoads, inTownNew, wet, addRoad, nameOf, log, warp, nameIndex, core
// Changes (what it changes itself; not what it hands to a function, nor a list's members): names (by nameIndex),
//   kept (by addRoad spliceRoads)
// Gives: SUDA, sudaGate, pois
import { BoxGrid, closestOnSegment, r1 } from '../lib/geometry.mjs';

export function roadJunctions(soFar) {
  const { lap, kept, vkey, spliceRoads, inTownNew, wet, addRoad, nameOf, log, warp, nameIndex, core } = soFar;
  lap('junctions');
  // ---------- junctions: every turn possible ----------
  // Divided roads in the data often lack the short links across the median: a
  // side street meets only the near carriageway, or the link across is one-way,
  // so traffic on the far carriageway can't turn into it (人民路 at 景德路,
  // 凤凰街 between 滚绣坊 and 带城桥下塘). Such links are opened both ways, or
  // added. At 乐桥 this joins the slip roads to both carriageways of 人民路,
  // giving the left turns the real at-grade auxiliary roads (辅道) have.
  // Car-road stubs reached only by footpaths are dropped.
  {
    const drivable = (r) => r.k <= 2 && r.w >= 4.5 && !r.u;
    const lengthOf = (p) => { let s = 0; for (let j = 0; j + 3 < p.length; j += 2) s += Math.hypot(p[j + 2] - p[j], p[j + 3] - p[j + 1]); return s; };
    // Slip roads mapped narrower than a car lane (乐桥's are 4.2 m) get one full lane; so do one-way
    // lanes, which are one-way for the cars that use them (石匠弄, 大石头巷, 望星桥北堍: R27).
    let slips = 0;
    for (const r of kept) if (r.o && r.k <= 2 && r.w < 4.5) { r.w = 4.5; slips++; }
    // A short narrow stretch between two car-wide stretches of the same lane is a little bridge or a
    // pinch the cars squeeze through (百步街's bridge by 十全街: 3.3 m, the 2019 survey car drove over it): one lane.
    let pinches = 0;
    {
      const ends = new Map();
      for (const r of kept) for (const j of [0, r.p.length - 2]) { const k = vkey(r.p[j], r.p[j + 1]); if (!ends.has(k)) ends.set(k, []); ends.get(k).push(r); }
      for (const r of kept) {
        if (r.k !== 2 || r.w >= 4.5 || r.n == null || r.n < 0 || lengthOf(r.p) > 20) continue;
        const n = r.p.length;
        const wide = (k) => (ends.get(k) ?? []).some((o) => o !== r && o.n === r.n && o.k <= 2 && o.w >= 4.5);
        if (wide(vkey(r.p[0], r.p[1])) && wide(vkey(r.p[n - 2], r.p[n - 1]))) { r.w = 4.5; pinches++; }
      }
    }
    // Stubs: car roads whose ends meet nothing but footpaths, and short dead ends going nowhere
    // (a patch of asphalt off 东北街 by 忠王府, left over from a bridge the squeeze dropped).
    const carUses = new Map(), allUses = new Map();
    for (const r of kept) for (let j = 0; j < r.p.length; j += 2) {
      const k = vkey(r.p[j], r.p[j + 1]);
      allUses.set(k, (allUses.get(k) ?? 0) + 1);
      if (r.k <= 3) carUses.set(k, (carUses.get(k) ?? 0) + 1);
    }
    let stubs = 0;
    for (let i = kept.length - 1; i >= 0; i--) {
      const r = kept[i], n = r.p.length, len = lengthOf(r.p);
      if (r.k !== 2 || len >= 40 || r.sk) continue;
      const a = vkey(r.p[0], r.p[1]), b = vkey(r.p[n - 2], r.p[n - 1]);
      const isolated = !(carUses.get(a) > 1) && !(carUses.get(b) > 1);
      const deadEnd = len < 15 && (allUses.get(a) === 1 || allUses.get(b) === 1);
      if (!isolated && !deadEnd) continue;
      spliceRoads(i, 1);
      stubs++;
    }

    // Carriageways of divided roads: one-way main roads with a same-named way running the other way alongside.
    const oneways = kept.filter((r) => r.o && r.k <= 1 && r.n != null && r.n >= 0 && r.p.length >= 4);
    // Segments by index into their way: indexed again whenever a link adds a vertex to a carriageway.
    let segs;
    const indexSegs = () => {
      segs = new BoxGrid(30);
      for (const r of oneways) for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4);
        segs.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), { r, j });
      }
    };
    indexSegs();
    const travel = (r, j) => { const dx = r.p[j + 2] - r.p[j], dy = r.p[j + 3] - r.p[j + 1], L = Math.hypot(dx, dy) || 1; return [(dx / L) * r.o, (dy / L) * r.o]; };
    /** Closest point on a carriageway running against `r` (same name) within `reach` of (x, y): {r, j, x, y, d}. */
    const across = (r, x, y, reach) => {
      let best = null;
      for (const { r: o, j } of segs.near(x, y, reach)) {
        if (o === r || o.n !== r.n) continue;
        const [cx, cy, d] = closestOnSegment(x, y, o.p[j], o.p[j + 1], o.p[j + 2], o.p[j + 3]);
        if (d >= reach || (best && d >= best.d)) continue;
        // Against r's travel near (x, y).
        let jr = 0, bd = Infinity;
        for (let k = 0; k + 3 < r.p.length; k += 2) { const dd = closestOnSegment(x, y, r.p[k], r.p[k + 1], r.p[k + 2], r.p[k + 3])[2]; if (dd < bd) { bd = dd; jr = k; } }
        const [tx, ty] = travel(r, jr), [ox, oy] = travel(o, j);
        if (tx * ox + ty * oy > -0.7) continue;
        best = { r: o, j, x: cx, y: cy, d };
      }
      return best;
    };
    const counterparts = new Set();
    for (const r of oneways) {
      for (let j = 0; j < r.p.length; j += 2) if (across(r, r.p[j], r.p[j + 1], 60)) { counterparts.add(r); break; }
    }
    const owner = () => {
      const m = new Map();
      for (const r of kept) for (let j = 0; j < r.p.length; j += 2) { const k = vkey(r.p[j], r.p[j + 1]); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
      return m;
    };
    // Shortest drivable distance from one vertex to any of `targets` (keys), following one-way rules, up to `max` m.
    const reaches = (from, targets, max, skip = null) => {
      const adj = new Map();
      const link = (a, b, L) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push([b, L]); };
      for (const r of kept) {
        if (!drivable(r) || r === skip) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const a = vkey(r.p[j], r.p[j + 1]), b = vkey(r.p[j + 2], r.p[j + 3]), L = Math.hypot(r.p[j + 2] - r.p[j], r.p[j + 3] - r.p[j + 1]);
          if (r.o !== -1) link(a, b, L);
          if (r.o !== 1) link(b, a, L);
        }
      }
      const dist = new Map([[from, 0]]), queue = [from];
      while (queue.length) {
        queue.sort((a, b) => dist.get(a) - dist.get(b));
        const k = queue.shift();
        if (targets.has(k)) return true;
        for (const [m, L] of adj.get(k) ?? []) {
          const d = dist.get(k) + L;
          if (d <= max && d < (dist.get(m) ?? Infinity)) { dist.set(m, d); queue.push(m); }
        }
      }
      return false;
    };
    const keysOf = (r) => { const s = new Set(); for (let j = 0; j < r.p.length; j += 2) s.add(vkey(r.p[j], r.p[j + 1])); return s; };

    // 1. One-way links between the two carriageways with nothing coming back the other way: open them both ways.
    let opened = 0;
    {
      const own = owner();
      const isLink = (r) => r.o && r.k <= 2 && !counterparts.has(r) && !r.u;
      const done = new Set();
      for (const r of kept) {
        if (!isLink(r) || done.has(r)) continue;
        // Grow a chain of same-named one-way links through vertices nothing else uses.
        const chain = [r];
        const ends = () => {
          const first = chain[0], last = chain[chain.length - 1];
          const s = first.o > 0 ? [first.p[0], first.p[1]] : first.p.slice(-2);
          const e = last.o > 0 ? last.p.slice(-2) : [last.p[0], last.p[1]];
          return [s, e];
        };
        for (let grow = true; grow && chain.length < 6;) {
          grow = false;
          const [s, e] = ends();
          for (const [pt, atEnd] of [[e, true], [s, false]]) {
            const users = own.get(vkey(pt[0], pt[1])) ?? [];
            if (users.length !== 2) continue;
            const next = users.find((u) => !chain.includes(u));
            if (!next || !isLink(next) || next.n !== r.n) continue;
            // It must continue the chain in the same direction of travel.
            const ns = next.o > 0 ? [next.p[0], next.p[1]] : next.p.slice(-2);
            const ne = next.o > 0 ? next.p.slice(-2) : [next.p[0], next.p[1]];
            if (atEnd && ns[0] === pt[0] && ns[1] === pt[1]) { chain.push(next); grow = true; break; }
            if (!atEnd && ne[0] === pt[0] && ne[1] === pt[1]) { chain.unshift(next); grow = true; break; }
          }
        }
        chain.forEach((c) => done.add(c));
        if (chain.reduce((s, c) => s + lengthOf(c.p), 0) > 50) continue;
        const [s, e] = ends();
        const sOn = (own.get(vkey(s[0], s[1])) ?? []).filter((u) => counterparts.has(u));
        const eOn = (own.get(vkey(e[0], e[1])) ?? []).filter((u) => counterparts.has(u));
        const pair = sOn.find((a) => eOn.some((b) => b.n === a.n && b !== a));
        if (!pair) continue;
        const far = eOn.find((b) => b.n === pair.n && b !== pair);
        // A way back from the far carriageway to the near one, close by?
        const back = new Set([vkey(s[0], s[1])]);
        for (let j = 0; j < pair.p.length; j += 2) if (Math.hypot(pair.p[j] - s[0], pair.p[j + 1] - s[1]) < 30) back.add(vkey(pair.p[j], pair.p[j + 1]));
        let found = false;
        for (let j = 0; j < far.p.length && !found; j += 2) {
          if (Math.hypot(far.p[j] - e[0], far.p[j + 1] - e[1]) > 30) continue;
          found = reaches(vkey(far.p[j], far.p[j + 1]), back, 90);
        }
        if (found) continue;
        for (const c of chain) { delete c.o; c.w = Math.max(c.w, 6); }
        opened++;
      }
    }

    // 2. Streets meeting one carriageway only: a link straight across to the other one.
    let added = 0;
    const additions = [];
    {
      const own = owner();
      const candidates = kept.filter((r) => drivable(r) && !counterparts.has(r) && lengthOf(r.p) >= 15);
      for (const x of candidates) {
        const n = x.p.length;
        if (!inTownNew(x.p[0], x.p[1]) && !inTownNew(x.p[n - 2], x.p[n - 1])) continue;
        for (const atStart of [true, false]) {
          const P = atStart ? [x.p[0], x.p[1]] : [x.p[n - 2], x.p[n - 1]];
          const pk = vkey(P[0], P[1]);
          const on = (own.get(pk) ?? []).filter((u) => counterparts.has(u) && u !== x);
          if (!on.length) continue;
          const A = on[0];
          const q = across(A, P[0], P[1], 16);
          if (!q || q.d < 3) continue;
          // Arriving direction, from about 15 m back along the street.
          let bx = P[0], by = P[1];
          { let s = 0; const idx = atStart ? [...Array(n / 2).keys()] : [...Array(n / 2).keys()].reverse();
            for (let t = 1; t < idx.length && s < 15; t++) { const i0 = idx[t - 1], i1 = idx[t]; s += Math.hypot(x.p[i1 * 2] - x.p[i0 * 2], x.p[i1 * 2 + 1] - x.p[i0 * 2 + 1]); bx = x.p[i1 * 2]; by = x.p[i1 * 2 + 1]; } }
          const dx = P[0] - bx, dy = P[1] - by, dl = Math.hypot(dx, dy) || 1;
          const ux = (q.x - P[0]) / q.d, uy = (q.y - P[1]) / q.d;
          if ((dx / dl) * ux + (dy / dl) * uy < -0.2) continue;
          let wetHit = false;
          for (let t = 0.1; t < 1; t += 0.1) if (wet.get(P[0] + (q.x - P[0]) * t, P[1] + (q.y - P[1]) * t)) wetHit = true;
          if (wetHit) continue;
          // Already linked both ways near here?
          const B = q.r;
          const near = new Set();
          for (let j = 0; j < B.p.length; j += 2) if (Math.hypot(B.p[j] - q.x, B.p[j + 1] - q.y) < 25) near.add(vkey(B.p[j], B.p[j + 1]));
          const there = reaches(pk, near, 40);
          let backHome = false;
          for (const k of near) if (!backHome) backHome = reaches(k, new Set([pk]), 40);
          if (there && backHome) continue;
          // Meet the far carriageway at a vertex: an existing one close by, or a new one.
          // (preferably a junction vertex within a few metres, else a new one).
          let Q = null, qd = Infinity;
          for (let j = 0; j < B.p.length; j += 2) {
            const d = Math.hypot(B.p[j] - q.x, B.p[j + 1] - q.y), junction = (own.get(vkey(B.p[j], B.p[j + 1])) ?? []).length > 1;
            if ((d < 1.5 || (junction && d < 4.5)) && d - (junction ? 3 : 0) < qd) { qd = d - (junction ? 3 : 0); Q = [B.p[j], B.p[j + 1]]; }
          }
          if (!Q) {
            Q = [r1(q.x), r1(q.y)];
            B.p.splice(q.j + 2, 0, Q[0], Q[1]);
            indexSegs();
          }
          const linkRoad = { n: x.n, k: x.k, w: Math.max(6, Math.min(x.w, 8)), p: [P[0], P[1], Q[0], Q[1]] };
          addRoad(linkRoad);
          own.set(pk, [...(own.get(pk) ?? []), linkRoad]);
          own.set(vkey(Q[0], Q[1]), [...(own.get(vkey(Q[0], Q[1])) ?? []), linkRoad]);
          additions.push(`${nameOf(x.n) || '(无名)'}×${nameOf(A.n)}@${Math.round(P[0])},${Math.round(P[1])}`);
          added++;
        }
      }
    }
    // Short bits of car lane in the town with no car road to reach them, only footpaths, walked lanes and
    // pedestrian streets (建新巷 at 平江路, 新马路 between its stone stretches): walked lanes like their
    // neighbours, at 4 m, so no car is made there with no way out (R27).
    const narrowed = [];
    {
      const par = new Map();
      const find = (a) => { while (par.get(a) !== a) { par.set(a, par.get(par.get(a))); a = par.get(a); } return a; };
      const join = (a, b) => { if (!par.has(a)) par.set(a, a); if (!par.has(b)) par.set(b, b); par.set(find(a), find(b)); };
      for (const r of kept) if (drivable(r)) for (let j = 0; j + 3 < r.p.length; j += 2) join(vkey(r.p[j], r.p[j + 1]), vkey(r.p[j + 2], r.p[j + 3]));
      const size = new Map();
      for (const k of par.keys()) size.set(find(k), (size.get(find(k)) ?? 0) + 1);
      let main = null;
      for (const [k, n] of size) if (!main || n > size.get(main)) main = k;
      const islands = new Map();
      for (const r of kept) {
        if (!drivable(r)) continue;
        const c = find(vkey(r.p[0], r.p[1]));
        if (c === main) continue;
        if (!islands.has(c)) islands.set(c, []);
        islands.get(c).push(r);
      }
      for (const list of islands.values()) {
        if (list.some((r) => r.k !== 2 || !inTownNew(r.p[0], r.p[1])) || list.reduce((s, r) => s + lengthOf(r.p), 0) >= 60) continue;
        for (const r of list) { r.w = 4; narrowed.push(nameOf(r.n) || '无名'); }
      }
    }
    log(`[mini] car-lane islands in the town narrowed to walked lanes: ${narrowed.join(' ')}`);
    log(`[mini] junctions: ${slips} slip roads widened to a lane, ${pinches} narrow stretches between car stretches widened, ${stubs} stubs dropped, ${opened} one-way median links opened both ways, ${added} links added across the median: ${additions.join(' ')}`);
  }

  lap('苏州大学');
  // ---------- 苏州大学: the north gate on 干将东路 ----------
  // The main campus (天赐庄) opens onto 干将东路 at no. 333, across 干将河, which
  // east of 仓街 runs along the south kerb: a broad bridge (开泰桥) leads from the
  // carriageway to the gate on the far bank. There a long low wall of black
  // granite carries the university's name, the drive has its retractable gate
  // and barrier, a gatehouse stands beside it, and beyond a forecourt rises the
  // white main building with two towers either side of a gateway passage
  // (百度全景, 2017-2022). In the real city the gate's two service roads leave
  // the carriageway at about (1408, 54).
  const SUDA = { name: '苏州大学', bridge: '开泰桥', at: [1408, 54], width: 16, drive: 9, court: 30, building: { hl: 32, hw: 8 } };
  let sudaGate = null;
  {
    const [gx, gy] = warp(...SUDA.at);
    // The carriageway nearby with the river along its kerb side.
    let best = null;
    for (const r of kept) {
      if (nameOf(r.n) !== '干将东路' || !r.o || r.b || r.u || r.k !== 0) continue;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4);
        const q = closestOnSegment(gx, gy, ax, ay, bx, by);
        const L = Math.hypot(bx - ax, by - ay);
        if (q[2] > 25 || L < 1) continue;
        const tx = ((bx - ax) / L) * r.o, ty = ((by - ay) / L) * r.o, nx = ty, ny = -tx;
        // Water within a few metres of the kerb, then the far bank.
        let d0 = -1, d1 = -1;
        for (let d = r.w / 2; d < r.w / 2 + 24; d += 0.25) {
          const w = wet.get(q[0] + nx * d, q[1] + ny * d);
          if (w && d0 < 0) d0 = d;
          if (!w && d0 >= 0) { d1 = d; break; }
        }
        if (d0 < 0 || d1 < 0 || d0 > r.w / 2 + 5) continue;
        if (!best || q[2] < best.d) best = { r, j, x: q[0], y: q[1], d: q[2], tx, ty, nx, ny, bank: d1 };
      }
    }
    if (best) {
      const { r, j, x, y, tx, ty, nx, ny, bank } = best;
      const F = [r1(x), r1(y)];
      r.p.splice(j + 2, 0, ...F);
      const G = [r1(x + nx * (bank + 1.5)), r1(y + ny * (bank + 1.5))];
      // The gate's two one-way service roads, their little bridges and their stretches into the
      // campus, give way to the bridge and the forecourt.
      const reach = SUDA.court + 2 * SUDA.building.hw + bank;
      let dropped = 0;
      for (let i = kept.length - 1; i >= 0; i--) {
        const o = kept[i];
        if (o.k !== 2 || nameOf(o.n)) continue;
        let inside = false;
        for (let k = 0; k < o.p.length && !inside; k += 2) {
          const du = (o.p[k] - x) * tx + (o.p[k + 1] - y) * ty, dw = (o.p[k] - x) * nx + (o.p[k + 1] - y) * ny;
          inside = Math.abs(du) < SUDA.width / 2 + 4 && dw > r.w / 2 - 1 && dw < reach;
        }
        if (inside) { spliceRoads(i, 1); dropped++; }
      }
      let bn = nameIndex(SUDA.bridge);
      addRoad({ k: 2, w: SUDA.width, n: bn, b: 1, p: [...F, ...G] });
      // The gate's frame: along the street (eastward), the street to its left, the campus to its right.
      sudaGate = { x: G[0], y: G[1], ang: Math.round(Math.atan2(ty, tx) * 1000) / 1000 };
      log(`[mini] 苏州大学 north gate at ${G.join(',')}, ${SUDA.bridge} ${(bank + 1.5).toFixed(1)} m from the carriageway's centre, ${dropped} service roads dropped`);
    } else log('[mini] 苏州大学 north gate: no carriageway with the river beside it found');
  }


  const pois = core.pois
    .map((p) => { const [x, y] = warp(p.x, p.y); return { ...p, x: r1(x), y: r1(y) }; })
    .filter((p) => inTownNew(p.x, p.y));

  return { SUDA, sudaGate, pois };
}
