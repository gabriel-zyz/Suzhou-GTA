// Bus stops along the main roads. The real stops we know of (busstop-names.mjs)
// go in first, each on its own street near its landmark or junction, one per
// direction of travel. The gaps are then filled roughly every `spacing`
// metres along each street on each side buses stop (only the kerb side of a
// one-way carriageway); those take the name of the nearest landmark or cross
// street, the way Suzhou's stops are named ("道前街养育巷"). Shelters stand
// on the pavement, clear of junctions, bridges and water, or on an island in
// the planted belt of a three-panel road.
import { BoxGrid, closestOnSegment } from './geometry.mjs';
import { REAL_STOPS } from './busstop-names.mjs';

/** Shelter size: length along the kerb, depth, and the gap from the kerb to its front. */
export const SHELTER = { length: 7.2, depth: 1.7, kerbGap: 0.45 };

/** POI kinds a stop may be named after. */
const LANDMARK_KINDS = new Set(['attraction', 'city_gate', 'viewpoint']);

/**
 * @param roads   roads a shelter may stand beside ({ k, w, p, n, b?, o? })
 * @param opts    { names, pois, spacing, inTown(x, y), isClear(ring), allRoads }
 *                allRoads: every road, for junctions, cross streets and anchors (default `roads`)
 * @returns       [{ x, y, face, name, sub?, routes, real, ring }] — face is the map angle the shelter looks toward (the road)
 */
export function placeBusStops(roads, opts) {
  const { names, pois, spacing = 280, inTown, isClear } = opts;
  const allRoads = opts.allRoads ?? roads;
  const nameOf = (n) => (n != null && n >= 0 ? names[n] : '');
  // Junctions: vertices where three or more drivable road arms meet (a way
  // passing through counts twice, one ending once), not where a way merely
  // continues as the next one.
  const uses = new Map();
  for (const r of allRoads) {
    if (r.k > 2) continue;
    for (let i = 0; i < r.p.length; i += 2) {
      const key = `${r.p[i]},${r.p[i + 1]}`;
      uses.set(key, (uses.get(key) ?? 0) + (i === 0 || i === r.p.length - 2 ? 1 : 2));
    }
  }
  const junctions = new BoxGrid(40);
  for (const [key, n] of uses) {
    if (n < 3) continue;
    const [x, y] = key.split(',').map(Number);
    junctions.add(x, y, x, y, [x, y]);
  }
  const nearJunction = (x, y, r) => {
    for (const [jx, jy] of junctions.near(x, y, r)) if (Math.hypot(jx - x, jy - y) < r) return true;
    return false;
  };
  const segsOf = (rs) => rs.flatMap((r) => {
    const out = [];
    for (let i = 0; i + 3 < r.p.length; i += 2) out.push([r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]]);
    return out;
  });
  // Named streets nearby, for naming stops after the cross street.
  const named = new BoxGrid(60);
  for (const r of allRoads) {
    if (r.n < 0 || r.k > 2) continue;
    for (const [ax, ay, bx, by] of segsOf([r])) named.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), { ax, ay, bx, by, n: r.n });
  }

  // Every other street (paved streets too): an island stop stands in its own road's belt, which stops
  // short of where a street crosses, the corners filled with asphalt (R53: 醋坊桥观前街东 stood in the
  // gap 观前街 crosses 临顿路 by, 察院场观前街西 on the corner fill at 景德路).
  const BELT_END = 6;
  const carriageways = new BoxGrid(30);
  for (const r of allRoads) {
    if (r.k > 3) continue;
    for (const [ax, ay, bx, by] of segsOf([r])) carriageways.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), { ax, ay, bx, by, r });
  }
  const crossesStreet = (ring, own) => {
    const pts = [];
    for (let k = 0; k < ring.length; k += 2) {
      const j = (k + 2) % ring.length;
      pts.push([ring[k], ring[k + 1]], [(ring[k] + ring[j]) / 2, (ring[k + 1] + ring[j + 1]) / 2]);
    }
    return pts.some(([x, y]) => [...carriageways.near(x, y, 30)].some((q) => q.r !== own && (q.r.n < 0 || q.r.n !== own.n) && closestOnSegment(x, y, q.ax, q.ay, q.bx, q.by)[2] < q.r.w / 2 + BELT_END));
  };

  const placed = [];
  const why = { town: 0, junction: 0, other: 0, clear: 0 };
  const { length: L, depth: D, kerbGap } = SHELTER;
  /** Shelter beside road r at distance t along its segment i, on `side`; null if it can't stand there. */
  const shelterAt = (r, side, i, t, clearOfJunction = 30) => {
    const ax = r.p[i], ay = r.p[i + 1], bx = r.p[i + 2], by = r.p[i + 3];
    const len = Math.hypot(bx - ax, by - ay);
    // Direction of travel on this side; the stop stands on its right.
    const dx = ((bx - ax) / len) * side, dy = ((by - ay) / len) * side;
    const rx = dy, ry = -dx;
    const cx = ax + ((bx - ax) * t) / len, cy = ay + ((by - ay) * t) / len;
    // On a three-panel road the stop is an island in the planted belt (r.v) between the
    // motor lanes and the non-motor lane, as on 人民路; elsewhere it stands on the pavement.
    const island = !!r.v;
    const off = island ? r.w / 2 - (r.f ?? 0) - r.v / 2 : r.w / 2 + kerbGap + D / 2;
    const x = cx + rx * off, y = cy + ry * off;
    if (!inTown(x, y)) { why.town++; return null; }
    if (nearJunction(cx, cy, clearOfJunction)) { why.junction++; return null; }
    // Not on top of another shelter, nor close behind one for the same direction.
    if (placed.some((s) => Math.hypot(s.x - x, s.y - y) < (s.dx * dx + s.dy * dy > 0.5 ? 40 : 12))) { why.other++; return null; }
    const ring = [];
    for (const [u, v] of [[-L / 2 - 0.4, -D / 2 - 0.3], [L / 2 + 0.4, -D / 2 - 0.3], [L / 2 + 0.4, D / 2 + 0.2], [-L / 2 - 0.4, D / 2 + 0.2]]) {
      // u along travel, v outward from the road.
      ring.push(x + dx * u + rx * v, y + dy * u + ry * v);
    }
    // (The belt is clear by definition: it belongs to the road, but not where another street crosses it.)
    if (island ? crossesStreet(ring, r) : !isClear(ring)) { why.clear++; return null; }
    return { x, y, cx, cy, dx, dy, face: Math.atan2(-ry, -rx), ring, street: nameOf(r.n), island };
  };

  // ----- the real stops -----
  const project = (segs, x, y) => {
    let best = null, bd = Infinity;
    for (const [ax, ay, bx, by] of segs) {
      const [px, py, d] = closestOnSegment(x, y, ax, ay, bx, by);
      if (d < bd) { bd = d; best = [px, py, d]; }
    }
    return best;
  };
  const byName = (name) => allRoads.filter((r) => nameOf(r.n) === name);
  const anchor = (street, segs, at) => {
    if (at.poi) {
      const p = pois.find((q) => nameOf(q.n) === at.poi);
      return p ? project(segs, p.x, p.y) : null;
    }
    if (at.cross) {
      // Where the cross street comes nearest (they meet at a shared vertex, or nearly).
      let best = null;
      for (const r of byName(at.cross)) {
        for (let i = 0; i < r.p.length; i += 2) {
          const q = project(segs, r.p[i], r.p[i + 1]);
          if (q && (!best || q[2] < best[2])) best = q;
        }
      }
      return best && best[2] < 30 ? best : null;
    }
    if (at.end) {
      const pts = [];
      for (const [ax, ay] of segs) if (inTown(ax, ay)) pts.push([ax, ay]);
      if (!pts.length) return null;
      const key = { N: (p) => p[1], S: (p) => -p[1], E: (p) => p[0], W: (p) => -p[0] }[at.end];
      const end = pts.reduce((a, b) => (key(b) > key(a) ? b : a));
      const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length, my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      const l = Math.hypot(mx - end[0], my - end[1]) || 1, k = Math.min(at.inset ?? 0, l);
      return project(segs, end[0] + ((mx - end[0]) / l) * k, end[1] + ((my - end[1]) / l) * k);
    }
    if (at.from && at.to) {
      const a = anchor(street, segs, at.from), b = anchor(street, segs, at.to);
      return a && b ? project(segs, a[0] + (b[0] - a[0]) * at.t, a[1] + (b[1] - a[1]) * at.t) : null;
    }
    return null;
  };
  const missing = [];
  for (const def of REAL_STOPS) {
    const segs = segsOf(byName(def.street));
    const a = segs.length ? anchor(def.street, segs, def.at) : null;
    if (!a) { missing.push(def.name); if (process.env.DEBUG_STOPS) console.log(`[stops] ${def.name}: no anchor (${segs.length} segs)`); continue; }
    const reach = def.reach ?? 90;
    // The street's direction at the anchor tells the two directions of travel apart.
    let ref = null, rd = Infinity;
    for (const [ax, ay, bx, by] of segs) {
      const d = closestOnSegment(a[0], a[1], ax, ay, bx, by)[2];
      const l = Math.hypot(bx - ax, by - ay);
      if (d < rd && l > 1) { rd = d; ref = [(bx - ax) / l, (by - ay) / l]; }
    }
    let count = 0;
    for (const k of Object.keys(why)) why[k] = 0;
    for (const dir of [1, -1]) {
      let best = null, bestD = reach;
      for (const r of roads) {
        if (r.k > 1 || r.b || nameOf(r.n) !== def.street) continue;
        for (const side of r.o ? [r.o] : [1, -1]) {
          for (let i = 0; i + 3 < r.p.length; i += 2) {
            // (Curving streets come in short segments: try those too.)
            const len = Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
            if (len < 5) continue;
            const sdx = ((r.p[i + 2] - r.p[i]) / len) * side, sdy = ((r.p[i + 3] - r.p[i + 1]) / len) * side;
            if ((sdx * ref[0] + sdy * ref[1]) * dir < 0.5) continue;
            for (let t = 2.5; t < len - 2.4; t += 2.5) {
              const cx = r.p[i] + (r.p[i + 2] - r.p[i]) * (t / len), cy = r.p[i + 1] + (r.p[i + 3] - r.p[i + 1]) * (t / len);
              const d = Math.hypot(cx - a[0], cy - a[1]);
              if (d >= bestD) continue;
              // Real stops often stand just past a junction.
              const s = shelterAt(r, side, i, t, def.clear ?? 12);
              if (s) { best = s; bestD = d; }
            }
          }
        }
      }
      if (best) { placed.push({ ...best, name: def.name, sub: def.sub, routes: def.routes, real: true }); count++; }
    }
    if (!count) missing.push(def.name);
    if (process.env.DEBUG_STOPS) console.log(`[stops] ${def.name}: anchor ${a.map((v) => v.toFixed(0)).join(',')} placed ${count} ${JSON.stringify(why)}`);
  }

  // ----- the rest: named after a landmark or the cross street -----
  const landmarks = pois.filter((p) => {
    const nm = nameOf(p.n);
    return /^[一-鿿]{2,6}$/.test(nm) && (LANDMARK_KINDS.has(p.k) || nm.endsWith('博物馆'));
  });
  const fallbackName = (x, y, own) => {
    let best = null, bd = 100;
    for (const p of landmarks) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) { bd = d; best = nameOf(p.n); }
    }
    if (best) return best;
    bd = 110;
    for (const s of named.near(x, y, 110)) {
      const nm = nameOf(s.n);
      if (!nm || nm === own || nm.startsWith(own.slice(0, 2))) continue;
      const d = closestOnSegment(x, y, s.ax, s.ay, s.bx, s.by)[2];
      if (d < bd) { bd = d; best = nm; }
    }
    return best ? `${own}${best}` : own;
  };
  // ----- the 现实表's stops (opts.tableStops: { street, x, y } on the compact map, the row's side of the street) -----
  // A shelter on that side within 15 m of the point, unless one stands there already: the panoramas' stops, lanes too
  // (因果巷, D5).
  for (const ts of opts.tableStops ?? []) {
    let best = null;
    for (const r of roads) {
      if (r.b || nameOf(r.n) !== ts.street) continue;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const len = Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
        if (len < 3) continue;
        for (let t = 1; t < len - 1; t += 0.5) {
          const cx = r.p[i] + (r.p[i + 2] - r.p[i]) * (t / len), cy = r.p[i + 1] + (r.p[i + 3] - r.p[i + 1]) * (t / len);
          const d = Math.hypot(cx - ts.x, cy - ts.y);
          if (d > 30 || (best && d >= best.d)) continue;
          for (const side of r.o ? [r.o] : [1, -1]) {
            const s = shelterAt(r, side, i, t, 0);
            // (On the point's side, and no farther than 15 m along the street from it.)
            if (!s || (s.x - cx) * (ts.x - cx) + (s.y - cy) * (ts.y - cy) <= 0) continue;
            if (Math.abs((ts.x - s.x) * s.dx + (ts.y - s.y) * s.dy) > 12) continue;
            best = { s, d };
          }
        }
      }
    }
    if (!best) { if (!placed.some((q) => Math.hypot(q.x - ts.x, q.y - ts.y) < 20)) missing.push(`${ts.street}现实表公交站`); continue; }
    let routes = [], rd = 700;
    for (const q of placed) if (q.real && q.street === ts.street) { const d = Math.hypot(q.x - best.s.x, q.y - best.s.y); if (d < rd) { rd = d; routes = q.routes; } }
    placed.push({ ...best.s, name: fallbackName(best.s.x, best.s.y, ts.street), routes, real: false });
  }
  for (const r of roads) {
    // Not on lanes (road standard 2 and up), however the data classes them.
    if (r.k > 1 || r.b || r.n < 0 || r.s > 1) continue;
    const own = nameOf(r.n);
    for (const side of r.o ? [r.o] : [1, -1]) {
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const len = Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
        if (len < 1) continue;
        const dx = ((r.p[i + 2] - r.p[i]) / len) * side, dy = ((r.p[i + 3] - r.p[i + 1]) / len) * side;
        for (let t = 20; t < len - 10; t += 15) {
          const cx = r.p[i] + (r.p[i + 2] - r.p[i]) * (t / len), cy = r.p[i + 1] + (r.p[i + 3] - r.p[i + 1]) * (t / len);
          if (placed.some((s) => s.street === own && s.dx * dx + s.dy * dy > 0.5 && Math.hypot(s.cx - cx, s.cy - cy) < spacing)) continue;
          const s = shelterAt(r, side, i, t);
          if (!s) continue;
          // Routes as at the nearest real stop along the same street.
          let routes = [], rd = 700;
          for (const q of placed) {
            if (!q.real || q.street !== own) continue;
            const d = Math.hypot(q.x - s.x, q.y - s.y);
            if (d < rd) { rd = d; routes = q.routes; }
          }
          placed.push({ ...s, name: fallbackName(s.x, s.y, own), routes, real: false });
        }
      }
    }
  }
  placed.missing = missing;
  return placed;
}
