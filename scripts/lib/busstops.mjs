// Bus stops along the main roads: roughly every `spacing` metres along a
// street on each side buses stop (only the kerb side of a one-way
// carriageway), set back on the pavement, clear of junctions, bridges and
// water. Each stop is named after the nearest landmark, else the nearest
// cross street, as Suzhou's stops mostly are.
import { BoxGrid, closestOnSegment } from './geometry.mjs';

/** Shelter size: length along the kerb, depth, and the gap from the kerb to its front. */
export const SHELTER = { length: 7.2, depth: 1.7, kerbGap: 0.45 };

/**
 * @param roads   kept roads ({ k, w, p, n, b?, o? })
 * @param opts    { names, pois, spacing, inTown(x, y), isClear(ring) }
 * @returns       [{ x, y, face, name, ring }] — face is the map angle the shelter looks toward (the road)
 */
export function placeBusStops(roads, opts) {
  const { names, pois, spacing = 280, inTown, isClear } = opts;
  const nameOf = (n) => (n != null && n >= 0 ? names[n] : '');
  // Junctions: vertices shared by two or more drivable roads.
  const uses = new Map();
  for (const r of roads) {
    if (r.k > 2) continue;
    for (let i = 0; i < r.p.length; i += 2) {
      const key = `${r.p[i]},${r.p[i + 1]}`;
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }
  const junctions = new BoxGrid(40);
  for (const [key, n] of uses) {
    if (n < 2) continue;
    const [x, y] = key.split(',').map(Number);
    junctions.add(x, y, x, y, [x, y]);
  }
  const nearJunction = (x, y, r) => {
    for (const [jx, jy] of junctions.near(x, y, r)) if (Math.hypot(jx - x, jy - y) < r) return true;
    return false;
  };
  // Named streets nearby, for naming stops after the cross street.
  const named = new BoxGrid(60);
  for (const r of roads) {
    if (r.n < 0 || r.k > 2) continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const [ax, ay, bx, by] = r.p.slice(i, i + 4);
      named.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), { ax, ay, bx, by, n: r.n });
    }
  }
  const stopName = (x, y, own) => {
    let best = null, bd = 160;
    for (const p of pois) {
      // Short Chinese landmark names only: stop names fit on one board.
      const nm = nameOf(p.n);
      if (!/^[\u4e00-\u9fff]{2,5}$/.test(nm)) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) { bd = d; best = nm; }
    }
    if (best) return best;
    bd = 110;
    for (const s of named.near(x, y, 110)) {
      const nm = nameOf(s.n);
      if (!nm || nm === own || nm.startsWith(own.slice(0, 2))) continue;
      const d = closestOnSegment(x, y, s.ax, s.ay, s.bx, s.by)[2];
      if (d < bd) { bd = d; best = nm; }
    }
    return best ?? own;
  };

  const placed = [];
  const { length: L, depth: D, kerbGap } = SHELTER;
  for (const r of roads) {
    if (r.k > 1 || r.b || r.n < 0) continue;
    const own = nameOf(r.n);
    const sides = r.o ? [r.o] : [1, -1];
    for (const side of sides) {
      let along = 0;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const ax = r.p[i], ay = r.p[i + 1], bx = r.p[i + 2], by = r.p[i + 3];
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 1) continue;
        // Direction of travel on this side; the stop stands on its right.
        const dx = ((bx - ax) / len) * side, dy = ((by - ay) / len) * side;
        const rx = dy, ry = -dx;
        for (let t = 20; t < len - 10; t += 15) {
          const cx = ax + ((bx - ax) * t) / len, cy = ay + ((by - ay) * t) / len;
          const off = r.w / 2 + kerbGap + D / 2;
          const x = cx + rx * off, y = cy + ry * off;
          if (!inTown(x, y) || nearJunction(cx, cy, 35)) continue;
          if (placed.some((s) => s.street === own && s.dx * dx + s.dy * dy > 0.5 && Math.hypot(s.x - x, s.y - y) < spacing)) continue;
          if (placed.some((s) => Math.hypot(s.x - x, s.y - y) < 40)) continue;
          const ring = [];
          for (const [u, v] of [[-L / 2 - 0.4, -D / 2 - 0.3], [L / 2 + 0.4, -D / 2 - 0.3], [L / 2 + 0.4, D / 2 + 0.2], [-L / 2 - 0.4, D / 2 + 0.2]]) {
            // u along travel, v outward from the road.
            ring.push(x + dx * u + rx * v, y + dy * u + ry * v);
          }
          if (!isClear(ring)) continue;
          placed.push({ x, y, dx, dy, street: own, face: Math.atan2(-ry, -rx), name: stopName(x, y, own), ring });
        }
        along += len;
      }
      void along;
    }
  }
  return placed;
}
