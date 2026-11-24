// 2D helpers for the data pipeline. Points are [x, y] in local meters.

export const r1 = (v) => Math.round(v * 10) / 10;

export function cleanRing(points) {
  const out = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  if (out.length > 1) {
    const [a, b] = [out[0], out[out.length - 1]];
    if (a[0] === b[0] && a[1] === b[1]) out.pop();
  }
  return out.length >= 3 ? out : null;
}

export function signedArea(ring) {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    s += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  }
  return s / 2;
}

export function orient(ring, ccw) {
  const isCcw = signedArea(ring) > 0;
  return isCcw === ccw ? ring : ring.slice().reverse();
}

export function pointInRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * pointInRing against one ring many times (ISSUES T69): (x, y) -> the same answer as pointInRing([x, y], ring). A big
 * ring's edges are put in bands by y, and only the edges of the band y falls in are tested, each by pointInRing's own
 * expression: an edge outside the band can't straddle y, and the crossings' parity doesn't hang on their order. The
 * ring must not change while the tester is in use.
 */
export function ringTester(ring, small = 24) {
  const n = ring.length;
  if (n < small) return (x, y) => pointInRing([x, y], ring);
  let y0 = Infinity, y1 = -Infinity;
  for (const pt of ring) { if (pt[1] < y0) y0 = pt[1]; if (pt[1] > y1) y1 = pt[1]; }
  const nb = Math.max(1, Math.min(4096, Math.ceil(n / 4))), h = (y1 - y0) / nb || 1;
  const band = (y) => Math.min(nb - 1, Math.max(0, Math.floor((y - y0) / h)));
  const lists = Array.from({ length: nb }, () => []);
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const yi = ring[i][1], yj = ring[j][1];
    for (let b = band(Math.min(yi, yj)), e = band(Math.max(yi, yj)); b <= e; b++) lists[b].push(ring[i][0], yi, ring[j][0], yj);
  }
  const bands = lists.map((l) => Float64Array.from(l));
  return (x, y) => {
    if (!(y >= y0 && y < y1)) return false;
    const E = bands[band(y)];
    let inside = false;
    for (let k = 0; k < E.length; k += 4) {
      const xi = E[k], yi = E[k + 1], xj = E[k + 2], yj = E[k + 3];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
}

/**
 * Whether two rings ([[x, y], …]) overlap: a corner of one inside the other, or two edges crossing (two boxes laid
 * across each other like a plus have neither).
 */
export function ringsOverlap(A, B) {
  if (A.some((pt) => pointInRing(pt, B)) || B.some((pt) => pointInRing(pt, A))) return true;
  const side = (ax, ay, bx, by, x, y) => Math.sign((bx - ax) * (y - ay) - (by - ay) * (x - ax));
  for (let i = 0; i < A.length; i++) {
    const [ax, ay] = A[i], [bx, by] = A[(i + 1) % A.length];
    for (let j = 0; j < B.length; j++) {
      const [cx, cy] = B[j], [dx, dy] = B[(j + 1) % B.length];
      const s1 = side(ax, ay, bx, by, cx, cy), s2 = side(ax, ay, bx, by, dx, dy), s3 = side(cx, cy, dx, dy, ax, ay), s4 = side(cx, cy, dx, dy, bx, by);
      if (s1 * s2 < 0 && s3 * s4 < 0) return true;
    }
  }
  return false;
}

export function centroid(ring) {
  let x = 0, y = 0;
  for (const p of ring) { x += p[0]; y += p[1]; }
  return [r1(x / ring.length), r1(y / ring.length)];
}

/** Minimum-area oriented bounding box, tried against every edge direction. */
export function orientedBox(ring) {
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(-ang), s = Math.sin(-ang);
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const [x, y] of ring) {
      const u = x * c - y * s;
      const v = x * s + y * c;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u);
      minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (!best || area < best.area) best = { area, ang, minU, maxU, minV, maxV };
  }
  let { ang } = best;
  const { minU, maxU, minV, maxV } = best;
  const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
  const c = Math.cos(ang), s = Math.sin(ang);
  let hl = (maxU - minU) / 2, hw = (maxV - minV) / 2;
  if (hw > hl) { [hl, hw] = [hw, hl]; ang += Math.PI / 2; }
  return { cx: cu * c - cv * s, cy: cu * s + cv * c, ang, hl, hw, area: best.area };
}

export const flat = (ring) => ring.flat();

export const unflat = (f) => {
  const r = [];
  for (let i = 0; i < f.length; i += 2) r.push([f[i], f[i + 1]]);
  return r;
};

/** [closestX, closestY, distance] from point to segment. */
export function closestOnSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / len2, 0), 1) : 0;
  const cx = ax + dx * t, cy = ay + dy * t;
  return [cx, cy, Math.hypot(px - cx, py - cy)];
}

export const distToSegment = (px, py, ax, ay, bx, by) => closestOnSegment(px, py, ax, ay, bx, by)[2];

/** How far beyond a test's reach a box test skips (T69): far over the rounding of a few metres' arithmetic. */
export const SKIP_PAD = 1e-6;
/** [minX, minY, maxX, maxY] of flat points [x0, y0, x1, y1, …]. */
export function flatBox(p) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i + 1 < p.length; i += 2) { const x = p[i], y = p[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
}
/** [minX, minY, maxX, maxY] of a ring of [x, y]. */
export function ringBox(R) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const pt of R) { const x = pt[0], y = pt[1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
}
/** Whether (x, y) lies more than R outside the box b ([minX, minY, maxX, maxY]) along x or y. */
export const farFromBox = (x, y, b, R) => x < b[0] - R || x > b[2] + R || y < b[1] - R || y > b[3] + R;
/** Whether two boxes ([minX, minY, maxX, maxY]) lie more than `pad` apart along x or y. */
export const boxesApart = (a, b, pad = SKIP_PAD) => a[2] < b[0] - pad || b[2] < a[0] - pad || a[3] < b[1] - pad || b[3] < a[1] - pad;
/**
 * Whether (px, py) lies more than R m outside the box of the segment a–b along x or y (ISSUES T69): then its distance to
 * the segment (closestOnSegment, Math.hypot of a point on the segment) is surely over R - SKIP_PAD, so a test `d < R`
 * or `d <= R` there is false and the segment can be skipped without changing any result. A NaN R never skips.
 */
export function farFromSeg(px, py, ax, ay, bx, by, R) {
  return (ax < bx ? px < ax - R || px > bx + R : px < bx - R || px > ax + R) || (ay < by ? py < ay - R || py > by + R : py < by - R || py > ay + R);
}

/** Deterministic pseudo-random in [0, 1) from an integer-ish seed. */
/** src/world/buildings.ts positionSeed(): a building's dice seed from its corners' mean to 0.5 m (ISSUES B134). */
export function positionSeed(p) {
  let x = 0, y = 0;
  const n = p.length / 2;
  for (let i = 0; i < n; i++) { x += p[i * 2]; y += p[i * 2 + 1]; }
  const h = Math.imul(Math.round((x / n) * 2), 73856093) ^ Math.imul(Math.round((y / n) * 2), 19349663);
  return (h >>> 0) & 0x1fffff;
}

export function hash01(id) {
  let h = (Number(id) * 2654435761) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export const num = (v) => {
  if (v == null) return null;
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/** Buckets items by the grid cells their bounding box touches. */
export class BoxGrid {
  constructor(cell) {
    this.cell = cell;
    this.cells = new Map();
  }

  add(minX, minY, maxX, maxY, item) {
    const c = this.cell;
    for (let x = Math.floor(minX / c); x <= Math.floor(maxX / c); x++) {
      for (let y = Math.floor(minY / c); y <= Math.floor(maxY / c); y++) {
        const k = `${x},${y}`;
        if (!this.cells.has(k)) this.cells.set(k, []);
        this.cells.get(k).push(item);
      }
    }
  }

  near(x, y, r) {
    const out = new Set();
    const c = this.cell;
    for (let cx = Math.floor((x - r) / c); cx <= Math.floor((x + r) / c); cx++) {
      for (let cy = Math.floor((y - r) / c); cy <= Math.floor((y + r) / c); cy++) {
        for (const item of this.cells.get(`${cx},${cy}`) ?? []) out.add(item);
      }
    }
    return out;
  }
}

/** Polygon (ring of [x, y]) wrapped with its bounding box for BoxGrid queries. */
export function boxed(ring, extra = {}) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of ring) {
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  return { ring, minX, minY, maxX, maxY, ...extra };
}

/**
 * The way's direction at its point (px, py) on segment j (flat points p, j its first x): the segment's own, or where it
 * is a short kink (under `short` m), the chord from `span` m back to `span` m on along the way. A 现实表 row's frame on
 * 落瓜桥下塘's 1.5 m jog at 菉葭巷 lay at 45° and spread the row's ends 3.5 m along it where the street gives them a
 * metre, E4 (build-mini tableFrameAt, frontageCheck frameAt).
 */
export function wayDirAt(p, j, px, py, short = 3, span = 3) {
  const ax = p[j], ay = p[j + 1], bx = p[j + 2], by = p[j + 3], L = Math.hypot(bx - ax, by - ay) || 1;
  if (L >= short) return [(bx - ax) / L, (by - ay) / L];
  const seg = [];
  let s0 = 0, total = 0;
  for (let i = 0; i + 3 < p.length; i += 2) { const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); if (i === j) s0 = total + Math.hypot(px - p[i], py - p[i + 1]); seg.push(l); total += l; }
  const at = (s) => {
    s = Math.max(0, Math.min(total, s));
    let t = 0;
    for (let k = 0; k < seg.length; k++) { if (t + seg[k] >= s || k === seg.length - 1) { const f = seg[k] ? (s - t) / seg[k] : 0; return [p[2 * k] + (p[2 * k + 2] - p[2 * k]) * f, p[2 * k + 1] + (p[2 * k + 3] - p[2 * k + 1]) * f]; } t += seg[k]; }
    return [p[p.length - 2], p[p.length - 1]];
  };
  const [x0, y0] = at(s0 - span), [x1, y1] = at(s0 + span), D = Math.hypot(x1 - x0, y1 - y0);
  return D > 0.5 ? [(x1 - x0) / D, (y1 - y0) / D] : [(bx - ax) / L, (by - ay) / L];
}

/** How far apart a street's two halves may run (干将路 with the river between, 33 m on the compact map), m. */
export const HALVES = 50;
/**
 * A street frame's +w (ux, uy: the way's direction at (px, py) on way r, +w to its left) turned away from the street's
 * other half where it has two. Where the halves run more than twice OFF (14 m) apart, 干将路 with the river between, or
 * the compact map moves a two-halved street off its single real line, 临顿路 in E3, a 现实表 row's point 14 m off the
 * real middle line lands on the inner side of its own half, and +w turned toward the other half: a 南 row's houses were
 * built in the river and looked at the north side's, T47. The other half: a way of `ways` (the street's, r among them)
 * of r's class, sunk or not (u is the 乐桥 cutting's depth, RoadData.u: its halves are the street's too), running within 30°, that the line square to r from (px, py) meets past r's
 * carriageway and within HALVES m; turned when it meets one on +w nearer than any on -w.
 * Shared by build-mini tableFrameAt and frontageCheck frameAt.
 */
export function awayFromOtherHalf(ways, r, px, py, ux, uy) {
  const nx = -uy, ny = ux;
  let toward = Infinity, away = Infinity;
  for (const q of ways) {
    if (q === r || q.k !== r.k) continue;
    for (let i = 0; i + 3 < q.p.length; i += 2) {
      const ax = q.p[i], ay = q.p[i + 1], ex = q.p[i + 2] - ax, ey = q.p[i + 3] - ay, L = Math.hypot(ex, ey);
      if (L < 1e-6 || Math.abs(ex * ny - ey * nx) / L < Math.cos(Math.PI / 6)) continue;
      // (px, py) + t n = a + v e, v in 0..1.
      const den = nx * ey - ny * ex, qx = ax - px, qy = ay - py, t = (qx * ey - qy * ex) / den, v = (qx * ny - qy * nx) / den;
      if (v < 0 || v > 1 || Math.abs(t) <= r.w || Math.abs(t) > HALVES) continue;
      if (t > 0) toward = Math.min(toward, t); else away = Math.min(away, -t);
    }
  }
  return toward < away ? [-ux, -uy] : [ux, uy];
}
