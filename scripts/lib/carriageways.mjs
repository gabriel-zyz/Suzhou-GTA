// Dual carriageways drawn too close together. OSM maps a divided road as two
// one-way ways, but its centre lines are often only 5-8 m apart while the
// widths we give each way (from the lane count) add up to more, so the two
// ribbons overlap and traffic in opposite directions ends up sharing a lane.
// The compact map's warp squeezes some pairs closer still. This pushes each
// such pair apart, to the right of its own direction of travel (China drives
// on the right), until the carriageways meet with a narrow median between
// them. Vertices are moved by their coordinates, so streets that join a
// carriageway at a shared vertex come along and the network stays connected;
// the shift tapers off toward the points where the pair merges into one way.

import { BoxGrid, r1 } from './geometry.mjs';

/** Gap left between two carriageways of a divided road (a kerbed median). */
const MEDIAN = 0.8;
/** Gap between carriageways divided by a railing on the centre line or by paint alone. */
const NARROW_MEDIAN = 0.3;
/** Distance along a carriageway over which a shift fades in and out. */
const TAPER = 25;
/** Long segments get extra vertices this far apart, so a shift can vary along them. */
const STEP = 8;
/** Largest shift (m) applied to one carriageway. */
const MAX_SHIFT = 6;

const vkey = (x, y) => `${x},${y}`;

/**
 * Moves the carriageways of `roads` (in place) so no two one-way ways of the
 * same road running in opposite directions overlap. Returns stats.
 */
export function separateCarriageways(roads, { maxClass = 1, passes = 3 } = {}) {
  const ways = roads.filter((r) => r.o && r.k <= maxClass && r.p.length >= 4);
  // Extra vertices let the shift vary along long segments; the original ones are remembered.
  const original = new Map();
  for (const r of ways) {
    const { p, orig } = densify(r.p);
    r.p = p;
    original.set(r, orig);
  }
  const total = { vertices: 0, maxShift: 0 };
  for (let pass = 0; pass < passes; pass++) {
    const { vertices, maxShift } = separateOnce(roads, ways);
    total.vertices = Math.max(total.vertices, vertices);
    total.maxShift += maxShift;
    if (!vertices) break;
  }
  // Drop the added vertices again wherever they still lie on a straight line (the shifted stretches),
  // so streets keep long straight segments for whatever is laid out along them later.
  for (const r of ways) r.p = simplify(r.p, original.get(r));
  total.maxShift = Math.round(total.maxShift * 10) / 10;
  return total;
}

/** Over this distance from a divided street's ends its two carriageways close up into the one way the map has there. */
const DIVIDE_TAPER = 30;
/** A divided street's carriageways shift sideways (for a canal close by) evened out over this distance along it. */
const DIVIDE_SMOOTH = 60;

/**
 * Splits a street mapped as one two-way way into the two one-way carriageways
 * it really has (临顿路: OSM draws one line down a boulevard with planted
 * belts). `axis` [x, y] is the street's direction; the carriageway running
 * along it keeps to the right of the old centre line (China drives on the
 * right), the other to the left. `offsets(x, y, nx, ny)` gives how far each
 * lies from the line at a vertex, [right, left], (nx, ny) being the right-hand
 * normal; the offsets close to nothing toward the street's ends, where it
 * meets the network at one point. A street that met the centre line at a
 * vertex now meets both carriageways: that vertex becomes two, the near
 * carriageway's and the far one's. Changes `roads` in place; returns stats.
 */
export function divideStreet(roads, names, name, axis, offsets) {
  const own = roads.filter((r) => names[r.n] === name && r.k <= 1 && !r.o && !r.u && r.p.length >= 4);
  if (!own.length) return null;
  for (const r of own) r.p = densify(r.p).p;
  // The street as a graph of its vertices: neighbours, and how far each vertex is from an end.
  const nbrs = new Map(), at = new Map();
  for (const r of own) for (let j = 0; j < r.p.length; j += 2) {
    const k = vkey(r.p[j], r.p[j + 1]);
    at.set(k, [r.p[j], r.p[j + 1]]);
    if (!nbrs.has(k)) nbrs.set(k, new Set());
    if (j > 0) nbrs.get(k).add(vkey(r.p[j - 2], r.p[j - 1]));
    if (j + 2 < r.p.length) nbrs.get(k).add(vkey(r.p[j + 2], r.p[j + 3]));
  }
  const fromEnd = new Map();
  const queue = [...nbrs.keys()].filter((k) => nbrs.get(k).size === 1);
  for (const k of queue) fromEnd.set(k, 0);
  while (queue.length) {
    queue.sort((a, b) => fromEnd.get(a) - fromEnd.get(b));
    const k = queue.shift();
    const [x, y] = at.get(k);
    for (const m of nbrs.get(k)) {
      const [mx, my] = at.get(m);
      const d = fromEnd.get(k) + Math.hypot(mx - x, my - y);
      if (d < (fromEnd.get(m) ?? Infinity)) { fromEnd.set(m, d); queue.push(m); }
    }
  }
  // Each vertex's right-hand normal (of the street's direction), and how far each carriageway lies from it.
  const [ax, ay] = axis;
  const raw = [];
  for (const [k, list] of nbrs) {
    const [x, y] = at.get(k);
    let tx = 0, ty = 0;
    for (const m of list) {
      const [mx, my] = at.get(m);
      let dx = mx - x, dy = my - y;
      const L = Math.hypot(dx, dy) || 1;
      if (dx * ax + dy * ay < 0) { dx = -dx; dy = -dy; }
      tx += dx / L; ty += dy / L;
    }
    const tl = Math.hypot(tx, ty) || 1;
    const [dr, dl] = offsets(x, y, ty / tl, -tx / tl);
    raw.push({ k, x, y, nx: ty / tl, ny: -tx / tl, along: x * ax + y * ay, apart: dr + dl, shift: (dr - dl) / 2 });
  }
  // The sideways shift varies smoothly along the street: the most needed nearby, then averaged,
  // so the carriageways bend gently rather than kink from one vertex to the next.
  const near = (v, reach) => raw.filter((u) => Math.abs(u.along - v.along) <= reach);
  const most = raw.map((v) => Math.max(...near(v, DIVIDE_SMOOTH).map((u) => u.shift)));
  const split = new Map();
  raw.forEach((v, i) => {
    const around = near(v, DIVIDE_SMOOTH / 2).map((u) => most[raw.indexOf(u)]);
    const shift = around.reduce((a, b) => a + b, 0) / around.length || most[i];
    const t = Math.min(1, (fromEnd.get(v.k) ?? 0) / DIVIDE_TAPER), fade = t * t * (3 - 2 * t);
    if (fade <= 0) return;
    const dr = (v.apart / 2 + shift) * fade, dl = (v.apart / 2 - shift) * fade;
    split.set(v.k, { nx: v.nx, ny: v.ny, right: [r1(v.x + v.nx * dr), r1(v.y + v.ny * dr)], left: [r1(v.x - v.nx * dl), r1(v.y - v.ny * dl)] });
  });
  // The two carriageways of each way.
  const pairs = [];
  for (const r of own) {
    const along = (r.p[r.p.length - 2] - r.p[0]) * ax + (r.p[r.p.length - 1] - r.p[1]) * ay > 0 ? 1 : -1;
    const side = (which) => r.p.flatMap((v, j) => {
      if (j % 2) return [];
      const q = split.get(vkey(v, r.p[j + 1]));
      return q ? q[which] : [v, r.p[j + 1]];
    });
    const base = { ...r };
    delete base.s;
    pairs.push({ ...base, p: side('right'), o: along }, { ...base, p: side('left'), o: -along });
  }
  // Streets that met the centre line: each such vertex becomes the near carriageway's point and the far one's.
  let rewired = 0, folded = 0;
  const ownSet = new Set(own);
  // Streets ending at a vertex reach on across to the far carriageway, so traffic can turn both ways
  // and go straight over; one link per junction (a street through it, or the first to end there).
  const linked = new Set();
  for (const x of roads) {
    if (ownSet.has(x)) continue;
    for (let j = 2; j + 2 < x.p.length; j += 2) {
      const k = vkey(x.p[j], x.p[j + 1]), q = split.get(k);
      if (!q) continue;
      const side = (i) => (x.p[i] - x.p[j]) * q.nx + (x.p[i + 1] - x.p[j + 1]) * q.ny;
      if (side(j - 2) * side(j + 2) < 0) linked.add(k);
    }
  }
  for (const x of roads) {
    if (ownSet.has(x)) continue;
    for (let j = 0; j < x.p.length; j += 2) {
      const key = vkey(x.p[j], x.p[j + 1]), q = split.get(key);
      if (!q) continue;
      const sideOf = (i) => ((x.p[i] - x.p[j]) * q.nx + (x.p[i + 1] - x.p[j + 1]) * q.ny >= 0 ? 'right' : 'left');
      const other = (s) => (s === 'right' ? 'left' : 'right');
      const prev = j > 0 ? sideOf(j - 2) : null, next = j + 2 < x.p.length ? sideOf(j + 2) : null;
      const across = !(prev && next) && !linked.has(key);
      if (across) linked.add(key);
      const order = prev && next ? (prev === next ? [prev] : [prev, next]) : prev ? (across ? [prev, other(prev)] : [prev]) : across ? [other(next), next] : [next];
      const vx = x.p[j], vy = x.p[j + 1];
      const pts = order.flatMap((s) => q[s]);
      x.p.splice(j, 2, ...pts);
      // A neighbour that now lies within the carriageway it leads to (no closer to the old line than its
      // point) would fold the street back on itself: it goes, unless another street joins there.
      const inside = (i, s) => {
        const sg = s === 'right' ? 1 : -1;
        return ((x.p[i] - vx) * q.nx + (x.p[i + 1] - vy) * q.ny) * sg <= ((q[s][0] - vx) * q.nx + (q[s][1] - vy) * q.ny) * sg + 0.5;
      };
      const shared = (i) => roads.some((o) => o !== x && o.p.some((v, k) => k % 2 === 0 && v === x.p[i] && o.p[k + 1] === x.p[i + 1]));
      const added = pts.length;
      if (next && j + added + 1 < x.p.length - 2 && inside(j + added, next) && !shared(j + added)) { x.p.splice(j + added, 2); folded++; }
      if (prev && j >= 4 && inside(j - 2, prev) && !shared(j - 2)) { x.p.splice(j - 2, 2); j -= 2; folded++; }
      j += added - 2;
      rewired++;
    }
  }
  roads.splice(0, roads.length, ...roads.filter((r) => !ownSet.has(r)), ...pairs);
  // The added vertices go again wherever the carriageway runs straight; junctions stay.
  const used = new Set();
  for (const r of roads) if (!pairs.includes(r)) for (let j = 0; j < r.p.length; j += 2) used.add(vkey(r.p[j], r.p[j + 1]));
  for (const r of pairs) {
    const n = r.p.length / 2;
    r.p = simplify(r.p, Array.from({ length: n }, (_, i) => i === 0 || i === n - 1 || used.has(vkey(r.p[i * 2], r.p[i * 2 + 1]))));
  }
  return { ways: own.length, carriageways: pairs.length, rewired, folded };
}

function densify(p) {
  const out = [p[0], p[1]], orig = [true];
  for (let j = 0; j + 3 < p.length; j += 2) {
    const [ax, ay, bx, by] = p.slice(j, j + 4);
    const n = Math.floor(Math.hypot(bx - ax, by - ay) / STEP);
    for (let k = 1; k < n; k++) { out.push(r1(ax + ((bx - ax) * k) / n), r1(ay + ((by - ay) * k) / n)); orig.push(false); }
    out.push(bx, by);
    orig.push(true);
  }
  return { p: out, orig };
}

/** Douglas-Peucker over the added vertices only (tolerance 0.15 m); original vertices always stay. */
function simplify(p, orig) {
  const n = p.length / 2;
  const keep = orig.slice();
  const dist = (i, a, b) => {
    const ax = p[a * 2], ay = p[a * 2 + 1], dx = p[b * 2] - ax, dy = p[b * 2 + 1] - ay;
    const L = Math.hypot(dx, dy) || 1;
    return Math.abs((p[i * 2] - ax) * dy - (p[i * 2 + 1] - ay) * dx) / L;
  };
  const rec = (a, b) => {
    let worst = -1, wd = 0.15;
    for (let i = a + 1; i < b; i++) { const d = dist(i, a, b); if (d > wd) { wd = d; worst = i; } }
    if (worst < 0) return;
    keep[worst] = true;
    rec(a, worst);
    rec(worst, b);
  };
  let a = 0;
  for (let i = 1; i < n; i++) if (orig[i]) { rec(a, i); a = i; }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[i * 2], p[i * 2 + 1]);
  return out;
}

function separateOnce(roads, ways) {
  // Direction of travel of a way's segment j (unit), and its right-hand normal.
  const travel = (r, j) => {
    const dx = r.p[j + 2] - r.p[j], dy = r.p[j + 3] - r.p[j + 1];
    const L = Math.hypot(dx, dy) || 1;
    return [(dx / L) * r.o, (dy / L) * r.o];
  };
  const grid = new BoxGrid(30);
  ways.forEach((r) => {
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4);
      grid.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), { r, j });
    }
  });
  // Vertices shared by two ways of a pair: where the carriageways split or merge. Those stay put.
  const owners = new Map();
  for (const r of ways) for (let j = 0; j < r.p.length; j += 2) {
    const k = vkey(r.p[j], r.p[j + 1]);
    if (!owners.has(k)) owners.set(k, []);
    owners.get(k).push(r);
  }
  const counterpart = (a, b) => a !== b && a.n === b.n && a.n >= 0;
  const merges = new Set();
  for (const [k, list] of owners) if (list.some((a) => list.some((b) => counterpart(a, b)))) merges.add(k);

  // Required shift at each vertex of each way: [dx, dy] along its right normal.
  const need = new Map();
  for (const r of ways) {
    const n = r.p.length / 2;
    const shifts = [];
    for (let i = 0; i < n; i++) {
      const x = r.p[i * 2], y = r.p[i * 2 + 1];
      if (merges.has(vkey(x, y))) { shifts.push(0); continue; }
      // Travel direction at the vertex: the mean of the segments either side.
      const t0 = travel(r, Math.max(0, i - 1) * 2), t1 = travel(r, Math.min(n - 2, i) * 2);
      let tx = t0[0] + t1[0], ty = t0[1] + t1[1];
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl; ty /= tl;
      const nx = ty, ny = -tx;
      let push = 0;
      for (const { r: o, j } of grid.near(x, y, 16)) {
        if (!counterpart(r, o)) continue;
        const [ox, oy] = travel(o, j);
        if (ox * tx + oy * ty > -0.85) continue;
        // Only where the vertex lies square across from the other way's segment.
        const sx = o.p[j + 2] - o.p[j], sy = o.p[j + 3] - o.p[j + 1];
        const len2 = sx * sx + sy * sy;
        const u = len2 ? ((x - o.p[j]) * sx + (y - o.p[j + 1]) * sy) / len2 : -1;
        if (u < 0 || u > 1) continue;
        const cx = o.p[j] + sx * u, cy = o.p[j + 1] + sy * u;
        // Carriageways divided only by a railing or a painted line (m) meet almost edge to edge.
        const want = (r.w + o.w) / 2 + (r.m && o.m ? NARROW_MEDIAN : MEDIAN);
        if (Math.hypot(x - cx, y - cy) >= want) continue;
        const lat = (x - cx) * nx + (y - cy) * ny;
        push = Math.max(push, Math.min(MAX_SHIFT, (want - lat) / 2));
      }
      shifts.push(push);
    }
    need.set(r, shifts);
  }

  // Spread each shift along the way so it fades in and out, and fade it out toward merge points.
  const moves = new Map();
  let moved = 0, maxShift = 0;
  for (const r of ways) {
    const shifts = need.get(r);
    if (!shifts.some((s) => s > 0.05)) continue;
    const n = r.p.length / 2;
    const cum = [0];
    for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(r.p[i * 2] - r.p[i * 2 - 2], r.p[i * 2 + 1] - r.p[i * 2 - 1]));
    const mergeAt = [];
    for (let i = 0; i < n; i++) if (merges.has(vkey(r.p[i * 2], r.p[i * 2 + 1]))) mergeAt.push(cum[i]);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = 0; k < n; k++) if (shifts[k] > 0) s = Math.max(s, shifts[k] * Math.max(0, 1 - Math.abs(cum[k] - cum[i]) / TAPER));
      for (const m of mergeAt) s *= Math.min(1, Math.abs(cum[i] - m) / TAPER);
      if (s < 0.05) continue;
      const t0 = travel(r, Math.max(0, i - 1) * 2), t1 = travel(r, Math.min(n - 2, i) * 2);
      let tx = t0[0] + t1[0], ty = t0[1] + t1[1];
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl; ty /= tl;
      const k = vkey(r.p[i * 2], r.p[i * 2 + 1]);
      const prev = moves.get(k);
      if (!prev || s > prev.s) moves.set(k, { s, dx: ty * s, dy: -tx * s });
    }
  }
  // Apply by coordinate to every road, so joining streets stay attached.
  for (const r of roads) {
    for (let j = 0; j < r.p.length; j += 2) {
      const m = moves.get(vkey(r.p[j], r.p[j + 1]));
      if (!m) continue;
      r.p[j] = r1(r.p[j] + m.dx);
      r.p[j + 1] = r1(r.p[j + 1] + m.dy);
    }
  }
  for (const m of moves.values()) { moved++; maxShift = Math.max(maxShift, m.s); }
  return { vertices: moved, maxShift };
}
