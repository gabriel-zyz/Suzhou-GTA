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
