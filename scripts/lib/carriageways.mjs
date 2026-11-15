// Dual carriageways, laid out straight and side by side. OSM maps a divided
// road as two one-way ways, but its centre lines are often only 5-8 m apart
// while the widths we give each way (from the lane count, or a street profile)
// add up to more, so the two ribbons overlap and traffic in opposite directions
// ends up sharing a lane; elsewhere the pair is a little too far apart, and
// both lines carry small kinks from the map and from the compact map's warp.
// So each pair is rebuilt about the middle of its median: that line is evened
// out along the road (kinks and wiggles ironed flat, real bends kept), and each
// carriageway is set off it to the right of its own direction of travel (China
// drives on the right) by half its width and half the median, so the two meet
// edge to edge with the median between; a pair already further apart than
// that stays as far apart, only straightened, and one well apart (a river, a
// verge or a slip road between) keeps its place. Vertices are moved by their
// coordinates, so streets that join a carriageway at a shared vertex come along
// and the network stays connected. Toward a point where the pair merges into
// one way it closes up on easy curves; past the end of a pair the move fades out.

import { BoxGrid, r1 } from './geometry.mjs';

/** Gap left between two carriageways of a divided road (a kerbed median). */
const MEDIAN = 0.8;
/** Gap between carriageways divided by a railing on the centre line or by paint alone. */
const NARROW_MEDIAN = 0.3;
/** Gap between carriageways divided by flower boxes on the centre line (道前街): a box is 0.7 m deep. Mirrored in src/world/surfaceLevels.ts PLANTER_GAP. */
const PLANTER_MEDIAN = 1.0;
/** Long segments get extra vertices this far apart, so a move can vary along them. */
const STEP = 8;
/** Farthest apart (centre to centre) two carriageways are looked at as a pair. */
const SEARCH = 40;
/** Half the stretch over which a pair's middle line is evened out: kinks and wiggles shorter than about this go, longer bends stay. */
const REACH = 60;
/** Half the stretch over which the share of the move a vertex makes is evened out, where a pair starts keeping its place. */
const CONTROL_REACH = 15;
/** Half the stretch over which the room between two carriageways is evened out, where it is wider than their median. */
const OPEN_REACH = 30;
/** A pair further apart than it needs to be by more than SLACK keeps its place; the straightening fades out over the next SLACK_FADE. */
const SLACK = 2.5, SLACK_FADE = 2;
/** Distance along a carriageway over which the move fades out past the end of a pair. */
const TAPER = 30;
/** Distance over which a pair closes up toward a merge, where it becomes one way at a junction. */
const MERGE_TAPER = 30;
/** Largest move (m) of any vertex. */
const MAX_MOVE = 8;

const vkey = (x, y) => `${x},${y}`;
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Room (edge to edge) left between two carriageways by what divides them (`m`). */
const medianOf = (a, b) => (a.m === 3 || b.m === 3 ? PLANTER_MEDIAN : a.m && b.m ? NARROW_MEDIAN : MEDIAN);

/**
 * Lays out the divided roads of `roads` (in place): each pair of same-named
 * one-way ways running side by side in opposite directions ends up straight
 * and parallel, its carriageways edge to edge with their median between.
 * `keep(r)`: ways already laid out as they should be (齐门路's bend past the museum), left alone.
 * Returns stats.
 */
export function separateCarriageways(roads, { maxClass = 1, keep = () => false } = {}) {
  const ways = roads.filter((r) => r.o && r.k <= maxClass && r.n >= 0 && r.p.length >= 4 && !keep(r));
  // Extra vertices let the move vary along long segments; the original ones are remembered.
  const original = new Map();
  for (const r of ways) {
    const { p, orig } = densify(r.p);
    r.p = p;
    original.set(r, orig);
  }
  const chains = chainsOf(ways);
  const samples = pairUp(ways, chains);
  evenOut(samples);
  const moves = movesAlong(chains, samples);
  // Apply by coordinate to every road, so joining streets stay attached.
  let maxMove = 0;
  for (const m of moves.values()) maxMove = Math.max(maxMove, Math.hypot(m[0], m[1]));
  for (const r of roads) {
    for (let j = 0; j < r.p.length; j += 2) {
      const m = moves.get(vkey(r.p[j], r.p[j + 1]));
      if (!m) continue;
      r.p[j] = r1(r.p[j] + m[0]);
      r.p[j + 1] = r1(r.p[j + 1] + m[1]);
    }
  }
  // Drop the added vertices again wherever they lie on a straight line,
  // so streets keep long straight segments for whatever is laid out along them later.
  for (const r of ways) r.p = simplify(r.p, original.get(r));
  return { paired: samples.length, moved: moves.size, maxMove: Math.round(maxMove * 10) / 10 };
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
 *
 * `opts.through`: vertices (keys) where the street carries straight on into another divided street
 * (临顿路 into 齐门路): no taper there, the carriageways run on at full width. `opts.fixed`: a Map from
 * such a vertex to where the carriageways cross it (the other street's split there, `opts.out.split`
 * of its own division), so the two streets' carriageways meet end to end. `opts.smooth: false` takes
 * the offsets as they are, for a caller that eases them itself; `opts.reach(x, y)` how far along
 * the shift is evened out there (default DIVIDE_SMOOTH). `opts.leave`: ways not to rewire (the street
 * it carries on into, divided next). `opts.taper`: over how many metres from an end the carriageways part (default
 * DIVIDE_TAPER).
 */
export function divideStreet(roads, names, name, axis, offsets, opts = {}) {
  const fixed = opts.fixed ?? new Map(), through = new Set([...(opts.through ?? []), ...fixed.keys()]);
  const leave = new Set(opts.leave ?? []);
  const own = roads.filter((r) => names[r.n] === name && r.k <= 1 && !r.o && !r.u && r.p.length >= 4 && (!opts.only || opts.only(r)));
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
  const queue = [...nbrs.keys()].filter((k) => nbrs.get(k).size === 1 && !through.has(k));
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
    if (fixed.has(k)) continue;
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
  const reach = (v) => (opts.reach ? opts.reach(v.x, v.y) : DIVIDE_SMOOTH);
  const most = raw.map((v) => Math.max(...near(v, reach(v)).map((u) => u.shift)));
  const split = new Map();
  raw.forEach((v, i) => {
    const around = near(v, reach(v) / 2).map((u) => most[raw.indexOf(u)]);
    const shift = opts.smooth === false ? v.shift : around.reduce((a, b) => a + b, 0) / around.length || most[i];
    const t = Math.min(1, (fromEnd.get(v.k) ?? 0) / (opts.taper ?? DIVIDE_TAPER)), fade = t * t * (3 - 2 * t);
    if (fade <= 0) return;
    const dr = (v.apart / 2 + shift) * fade, dl = (v.apart / 2 - shift) * fade;
    split.set(v.k, { nx: v.nx, ny: v.ny, right: [r1(v.x + v.nx * dr), r1(v.y + v.ny * dr)], left: [r1(v.x - v.nx * dl), r1(v.y - v.ny * dl)] });
  });
  for (const [k, q] of fixed) if (at.has(k)) split.set(k, q);
  if (opts.out) opts.out.split = split;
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
  // and go straight over; one link per junction (a street through it, or the first to end there, streets for
  // cars before footways and paved streets: 东北街 ends where 西北街 crosses 临顿路, ISSUES R42).
  const linked = new Set();
  for (const x of roads) {
    if (ownSet.has(x) || leave.has(x)) continue;
    for (let j = 2; j + 2 < x.p.length; j += 2) {
      const k = vkey(x.p[j], x.p[j + 1]), q = split.get(k);
      if (!q) continue;
      const side = (i) => (x.p[i] - x.p[j]) * q.nx + (x.p[i + 1] - x.p[j + 1]) * q.ny;
      if (side(j - 2) * side(j + 2) < 0) linked.add(k);
    }
  }
  for (const x of [...roads].sort((a, b) => (a.k > 2) - (b.k > 2))) {
    if (ownSet.has(x) || leave.has(x)) continue;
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

/**
 * The one-way ways linked into chains in travel order: each way runs on into the way of the
 * same street that starts where it ends, the straightest one. A chain is a list of vertices
 * { x, y, at: [[way, j]], t, merge } (j: index into way.p; a junction between two ways is one
 * vertex; t: direction of travel there; merge: where the pair closes up into one way).
 */
function chainsOf(ways) {
  const travel = (r) => {
    const out = [];
    for (let j = 0; j < r.p.length; j += 2) out.push(r.o > 0 ? j : r.p.length - 2 - j);
    return out;
  };
  const order = new Map(ways.map((r) => [r, travel(r)]));
  const starts = new Map();
  for (const r of ways) {
    const j = order.get(r)[0], k = `${r.n}|${vkey(r.p[j], r.p[j + 1])}`;
    if (!starts.has(k)) starts.set(k, []);
    starts.get(k).push(r);
  }
  const heading = (r, a, b) => Math.atan2(r.p[b + 1] - r.p[a + 1], r.p[b] - r.p[a]);
  const links = [];
  for (const r of ways) {
    const js = order.get(r), last = js[js.length - 1];
    for (const c of starts.get(`${r.n}|${vkey(r.p[last], r.p[last + 1])}`) ?? []) {
      if (c === r) continue;
      const cs = order.get(c);
      let turn = Math.abs(heading(c, cs[0], cs[1]) - heading(r, js[js.length - 2], last));
      if (turn > Math.PI) turn = 2 * Math.PI - turn;
      if (turn < Math.PI / 4) links.push([turn, r, c]);
    }
  }
  links.sort((a, b) => a[0] - b[0]);
  const next = new Map(), prev = new Map();
  for (const [, r, c] of links) if (!next.has(r) && !prev.has(c)) { next.set(r, c); prev.set(c, r); }
  const chains = [], seen = new Set();
  const walk = (first) => {
    const verts = [];
    for (let r = first; r && !seen.has(r); r = next.get(r)) {
      seen.add(r);
      order.get(r).forEach((j, i) => {
        if (i === 0 && verts.length) verts[verts.length - 1].at.push([r, j]);
        else verts.push({ x: r.p[j], y: r.p[j + 1], at: [[r, j]] });
      });
    }
    if (verts.length >= 2) chains.push(verts);
  };
  for (const r of ways) if (!prev.has(r)) walk(r);
  for (const r of ways) if (!seen.has(r)) walk(r);
  // Each vertex's direction of travel (unit), from its neighbours along the chain.
  for (const verts of chains) {
    verts.forEach((v, i) => {
      let tx = 0, ty = 0;
      for (const u of [verts[i - 1], verts[i + 1]]) {
        if (!u) continue;
        const sg = u === verts[i - 1] ? -1 : 1, dx = (u.x - v.x) * sg, dy = (u.y - v.y) * sg, L = Math.hypot(dx, dy);
        if (L > 1e-6) { tx += dx / L; ty += dy / L; }
      }
      const L = Math.hypot(tx, ty) || 1;
      v.t = [tx / L, ty / L];
    });
  }
  // Where a pair merges into one way: a vertex where the street's two directions of travel meet.
  // It stays put, and the pair closes up toward it.
  const at = new Map();
  for (const verts of chains) for (const v of verts) {
    const k = `${v.at[0][0].n}|${vkey(v.x, v.y)}`;
    if (!at.has(k)) at.set(k, []);
    at.get(k).push(v);
  }
  for (const list of at.values()) {
    const merge = list.some((a) => list.some((b) => a.t[0] * b.t[0] + a.t[1] * b.t[1] < -0.5));
    for (const v of list) v.merge = merge;
  }
  return chains;
}

/**
 * Finds, for every chain vertex, the opposite carriageway of the same street alongside to its
 * left, and the vertex's place on the middle line of their median. Returns the samples
 * { v, pair (the two chains), d (centre to centre), want (the least d can be), w (the
 * carriageway's width), gap (the median it needs), open (the room between the two now, edge
 * to edge), mx, my (the point on the middle line) }.
 */
function pairUp(ways, chains) {
  const grid = new BoxGrid(30);
  for (const r of ways) for (let j = 0; j + 3 < r.p.length; j += 2) {
    const [ax, ay, bx, by] = r.p.slice(j, j + 4);
    grid.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), { r, j });
  }
  const chainOf = new Map();
  chains.forEach((verts, c) => { for (const v of verts) for (const [r] of v.at) chainOf.set(r, c); });
  // The nearest stretch of the street's other ways running the opposite way, abreast of (x, y) and
  // to the left of travel (t); `mine` are the ways (x, y) is on.
  const opposite = (x, y, tx, ty, n, mine) => {
    const lx = -ty, ly = tx;
    let best = null;
    for (const { r: o, j } of grid.near(x, y, SEARCH)) {
      if (o.n !== n || mine.has(o)) continue;
      let sx = o.p[j + 2] - o.p[j], sy = o.p[j + 3] - o.p[j + 1];
      const L = Math.hypot(sx, sy);
      if (L < 1e-6) continue;
      sx /= L; sy /= L;
      if ((sx * tx + sy * ty) * o.o > -0.85) continue;
      // The nearest point of the segment, a little past its ends at most (vertices at junctions fall between two).
      const a = (x - o.p[j]) * sx + (y - o.p[j + 1]) * sy;
      if (a < -2 || a > L + 2) continue;
      const c = Math.min(L, Math.max(0, a)), qx = o.p[j] + sx * c, qy = o.p[j + 1] + sy * c;
      const along = (qx - x) * tx + (qy - y) * ty, lat = (qx - x) * lx + (qy - y) * ly;
      const dist = Math.hypot(qx - x, qy - y);
      if (Math.abs(along) > 3 || lat < -4 || dist > SEARCH) continue;
      if (!best || dist < best.dist) best = { o, dist, lat, qx, qy, tx: sx * o.o, ty: sy * o.o };
    }
    return best;
  };
  const crosses = (ax, ay, bx, by, cx, cy, dx, dy) => {
    const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
    if (Math.abs(d) < 1e-9) return false;
    const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
    return t > 1e-6 && t < 1 - 1e-6 && u > 1e-6 && u < 1 - 1e-6;
  };
  const samples = [];
  for (const verts of chains) for (const v of verts) {
    const mine = new Set(v.at.map(([r]) => r)), r = v.at[0][0];
    const best = opposite(v.x, v.y, v.t[0], v.t[1], r.n, mine);
    if (!best) continue;
    // Only a pair that takes each other for the opposite carriageway (not a slip road of an
    // interchange beside the main line), with no other way of the street running between.
    const back = opposite(best.qx, best.qy, best.tx, best.ty, r.n, new Set([best.o]));
    if (!back || chainOf.get(back.o) !== chainOf.get(r)) continue;
    let between = false;
    for (const { r: o, j } of grid.near((v.x + best.qx) / 2, (v.y + best.qy) / 2, best.dist / 2 + 1)) {
      if (o.n !== r.n || mine.has(o) || o === best.o) continue;
      if (crosses(v.x, v.y, best.qx, best.qy, o.p[j], o.p[j + 1], o.p[j + 2], o.p[j + 3])) { between = true; break; }
    }
    if (between) continue;
    // A junction between a wide stretch and a narrow one is halfway between.
    const w = v.at.reduce((t, [u]) => t + u.w, 0) / v.at.length, gap = medianOf(r, best.o);
    // The middle of the median: halfway between the two carriageways' inner edges.
    const lx = -v.t[1], ly = v.t[0], e = best.lat / 2 + (w - best.o.w) / 4;
    const a = chainOf.get(r), b = chainOf.get(best.o);
    // (jn: the street's profile draws the pair together over whatever lies between: 新市路, R29.)
    const join = !!(r.jn || best.o.jn);
    samples.push({ v, pair: a < b ? `${a}|${b}` : `${b}|${a}`, d: best.lat, want: (w + best.o.w) / 2 + gap, w, gap, join, open: join ? gap : best.lat - (w + best.o.w) / 2, mx: v.x + lx * e, my: v.y + ly * e });
  }
  return samples;
}

/**
 * Evens out each pair along the road: fits the middle line of its median through the samples
 * nearby (a weighted local quadratic, so bends stay and short kinks go), and sets each
 * carriageway off it by half its own width and half the median (or half the room there is
 * between them, when that is more). Its inner edge, where the yellow line is painted, runs
 * straight on where the carriageway changes width; the outer one steps. Sets on every sample
 * the move `mv` [x, y] that puts its vertex in place.
 */
function evenOut(samples) {
  const grid = new BoxGrid(40);
  for (const s of samples) grid.add(s.mx, s.my, s.mx, s.my, s);
  for (const s of samples) {
    const ex = s.d - s.want;
    s.c0 = s.join ? 1 : 1 - smooth((ex - SLACK) / SLACK_FADE);
  }
  // The samples of the same pair of carriageways within `reach` along it, with their place in s's frame.
  const around = (s, reach) => {
    const [tx, ty] = s.v.t, out = [];
    for (const u of grid.near(s.mx, s.my, reach)) {
      if (u.pair !== s.pair) continue;
      if (Math.abs(u.v.t[0] * tx + u.v.t[1] * ty) < 0.85) continue;
      const a = (u.mx - s.mx) * tx + (u.my - s.my) * ty, b = -(u.mx - s.mx) * ty + (u.my - s.my) * tx;
      if (Math.abs(a) > reach || Math.abs(b) > 2 + (a * a) / 200) continue;
      out.push({ u, a, b });
    }
    return out;
  };
  // How much of the move each vertex makes, evened out along the road; and the room between
  // the carriageways, evened out too: where it is wider than the median needs (trees or lamps
  // stand in it) the pair stays that far apart, only straightened, never drawn together.
  for (const s of samples) {
    const near = around(s, CONTROL_REACH);
    s.c = near.reduce((t, { u }) => t + u.c0, 0) / near.length;
    let wt = 0, open = 0;
    for (const { u, a } of around(s, OPEN_REACH)) {
      const k = (1 - Math.abs(a / OPEN_REACH) ** 3) ** 3;
      wt += k;
      open += k * u.open;
    }
    s.off = (s.w + Math.max(s.gap, open / wt)) / 2;
  }
  for (const s of samples) {
    const near = around(s, REACH);
    // Weighted least squares b = c0 + c1 a (+ c2 a²); quadratic only where there are samples on both sides.
    let wl = 0, wr = 0;
    for (const n of near) {
      n.w = (1 - Math.abs(n.a / REACH) ** 3) ** 3;
      if (n.a < 0) wl += n.w; else wr += n.w;
    }
    const quad = Math.min(wl, wr) > 0.25 * (wl + wr);
    const [c0, c1] = fit(near, quad ? 3 : 2);
    // The point on the middle line and its direction, and the vertex set off it to the right.
    const [tx, ty] = s.v.t;
    const cx = s.mx - ty * c0, cy = s.my + tx * c0;
    let ux = tx - ty * c1, uy = ty + tx * c1;
    const L = Math.hypot(ux, uy);
    ux /= L; uy /= L;
    s.mid = [cx, cy];
    s.right = [uy, -ux];
    s.mv = placeAt(s, s.off);
  }
}

/** The move that sets a sample's vertex `off` to the right of the middle line. */
function placeAt(s, off) {
  const px = s.mid[0] + s.right[0] * off, py = s.mid[1] + s.right[1] * off;
  return [(px - s.v.x) * s.c, (py - s.v.y) * s.c];
}

/**
 * Toward a merge, where the pair closes up: `share` of the sample's offset, or as far as its
 * vertex is now if that is more (a pair that opens out quicker keeps its shape).
 */
function closingAt(s, share) {
  const now = (s.v.x - s.mid[0]) * s.right[0] + (s.v.y - s.mid[1]) * s.right[1];
  return placeAt(s, Math.min(s.off, Math.max(s.off * share, now)));
}

/** Weighted least squares of b on powers of a (n terms) over points { a, b, w }; [c0, c1] (zeros if it can't be fitted). */
function fit(pts, n) {
  const A = Array.from({ length: n }, () => new Array(n).fill(0)), y = new Array(n).fill(0);
  for (const { a, b, w } of pts) {
    const pw = [1, a, a * a];
    for (let i = 0; i < n; i++) {
      y[i] += w * pw[i] * b;
      for (let k = 0; k < n; k++) A[i][k] += w * pw[i] * pw[k];
    }
  }
  // Gaussian elimination with partial pivoting.
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let k = i + 1; k < n; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k;
    if (Math.abs(A[p][i]) < 1e-9) return n > 2 ? fit(pts, n - 1) : n > 1 ? [fit(pts, 1)[0], 0] : [0, 0];
    [A[i], A[p]] = [A[p], A[i]];
    [y[i], y[p]] = [y[p], y[i]];
    for (let k = i + 1; k < n; k++) {
      const f = A[k][i] / A[i][i];
      for (let m = i; m < n; m++) A[k][m] -= f * A[i][m];
      y[k] -= f * y[i];
    }
  }
  const c = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= A[i][k] * c[k];
    c[i] = s / A[i][i];
  }
  return [c[0], c[1] ?? 0];
}

/**
 * The move of every vertex, by coordinate: the paired vertices' own, carried on past the
 * ends of a pair and faded out over TAPER; toward a merge the pair's offset from its middle
 * line closes to nothing over MERGE_TAPER, unless it is already closing quicker. A vertex two
 * streets share (a junction of two divided roads) moves so as to suit both, each across its
 * own way.
 */
function movesAlong(chains, samples) {
  const own = new Map(samples.map((s) => [s.v, s]));
  const asks = new Map();
  for (const verts of chains) {
    const n = verts.length, cum = [0];
    for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(verts[i].x - verts[i - 1].x, verts[i].y - verts[i - 1].y));
    const merges = [];
    verts.forEach((v, i) => { if (v.merge) merges.push(cum[i]); });
    // The nearest paired vertex either way along the chain, short of a merge.
    const back = new Array(n).fill(-1), fwd = new Array(n).fill(-1);
    const source = (i) => own.has(verts[i]) && !verts[i].merge;
    for (let i = 0, last = -1; i < n; i++) { if (verts[i].merge) last = -1; else if (source(i)) last = i; back[i] = last; }
    for (let i = n - 1, last = -1; i >= 0; i--) { if (verts[i].merge) last = -1; else if (source(i)) last = i; fwd[i] = last; }
    verts.forEach((v, i) => {
      // Toward a merge the pair closes up: its carriageways draw in to the middle line on easy curves
      // (never closer than they are).
      let g = 1;
      for (const m of merges) g = Math.min(g, smooth(Math.abs(cum[i] - m) / MERGE_TAPER));
      let mv;
      if (v.merge) mv = [0, 0];
      else if (own.has(v)) mv = g < 1 ? closingAt(own.get(v), g) : own.get(v).mv;
      else {
        const j = [back[i], fwd[i]].filter((k) => k >= 0).sort((a, b) => Math.abs(cum[a] - cum[i]) - Math.abs(cum[b] - cum[i]))[0];
        if (j === undefined) return;
        const f = (1 - smooth(Math.abs(cum[j] - cum[i]) / TAPER)) * g, held = own.get(verts[j]).mv;
        mv = [held[0] * f, held[1] * f];
      }
      const k = vkey(v.x, v.y);
      if (!asks.has(k)) asks.set(k, []);
      asks.get(k).push({ t: v.t, mv });
    });
  }
  const moves = new Map();
  for (const [k, list] of asks) {
    let mx, my;
    // One street (or one direction of it, met twice at a junction of its ways): its own move.
    const t0 = list[0].t;
    if (list.every((q) => Math.abs(q.t[0] * t0[0] + q.t[1] * t0[1]) > 0.97)) {
      mx = list.reduce((s, q) => s + q.mv[0], 0) / list.length;
      my = list.reduce((s, q) => s + q.mv[1], 0) / list.length;
    } else {
      // Streets crossing: least squares of each one's move across its own way.
      let a = 1e-3, b = 0, c = 1e-3, rx = 0, ry = 0;
      for (const { t, mv } of list) {
        const nx = t[1], ny = -t[0], f = mv[0] * nx + mv[1] * ny;
        a += nx * nx; b += nx * ny; c += ny * ny; rx += f * nx; ry += f * ny;
      }
      const det = a * c - b * b;
      mx = (c * rx - b * ry) / det;
      my = (a * ry - b * rx) / det;
    }
    const L = Math.hypot(mx, my);
    if (L < 0.05) continue;
    if (L > MAX_MOVE) { mx *= MAX_MOVE / L; my *= MAX_MOVE / L; }
    moves.set(k, [mx, my]);
  }
  return moves;
}
