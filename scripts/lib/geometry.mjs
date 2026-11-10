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
