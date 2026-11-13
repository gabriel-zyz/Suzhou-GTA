// Shrinks the map while keeping every road straight and on its real compass
// bearing, and roads and canals at their real width.
//
// The map is a piecewise-linear warp of a triangulated grid, found by least
// squares on the warp's Jacobian J in every triangle:
//   - wherever a road runs, J must not turn its direction (n . J d = 0), so a
//     straight road stays straight and keeps its bearing; it only gets
//     shorter (d . J d = the local scale);
//   - across main roads, pedestrian streets and canals J keeps real size
//     (n . J n = 1), so they keep their width;
//   - a landmark patch is shrunk uniformly by its own factor (J = k I, k
//     near its set value), so it keeps its shape and orientation;
//   - everything else (ordinary blocks) weakly wants a uniform shrink and
//     takes up whatever the rest leaves over.
// There is no rotation anywhere in the targets, so a patch that needs more
// room pushes the streets beside it outward in parallel, all along their
// length, instead of bending them round it. That is also why the patches
// can't all keep their real size: their rows and columns span most of the
// town. The system is linear and is solved coarse to fine with
// preconditioned conjugate gradients; triangles that come out crushed are
// held up by a linearised barrier on det J and, last, pushed apart locally.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { BoxGrid, closestOnSegment } from './geometry.mjs';

const extend = (b, p) => {
  for (let i = 0; i < p.length; i += 2) {
    b[0] = Math.min(b[0], p[i]); b[1] = Math.min(b[1], p[i + 1]);
    b[2] = Math.max(b[2], p[i]); b[3] = Math.max(b[3], p[i + 1]);
  }
};

// Term weights per square metre of the area they act on. Bearings are held
// far more firmly than anything else: a street that must make room goes
// longer, never crooked. (Overridable from the environment for tuning.)
const ENV = typeof process !== 'undefined' ? process.env : {};
const W_FABRIC = +(ENV.W_FABRIC ?? 0.2);
const W_DIR = +(ENV.W_DIR ?? 2000);
const W_ALONG = +(ENV.W_ALONG ?? 2);
const W_ACROSS = +(ENV.W_ACROSS ?? 60);
const W_PATCH = +(ENV.W_PATCH ?? 1000);
// Canal banks are jagged polygons: holding each edge's bearing as firmly as a road's would pin the map at full size.
const W_BANK = +(ENV.W_BANK ?? 0);
const W_WATER = +(ENV.W_WATER ?? 1);
const W_ROADX = +(ENV.W_ROADX ?? 1);
const CORRIDOR_MARGIN = +(ENV.CMARGIN ?? 2);
// Pull of each patch's scale toward its set value, relative to its J = k I term.
const K_PRIOR = +(ENV.K_PRIOR ?? 20);
// A block counts as crushed below this fraction of its target area.
const DET_MIN = +(ENV.DET_MIN ?? 0.3);
const W_BAR = +(ENV.W_BAR ?? 100);

/**
 * @param world    the full-size world data
 * @param opts     { scale, patches: [{ id, name, members?, pad?, rect?, scale? }], patchScale(P) -> k,
 *                   fabricAt(x, y) -> target scale of ordinary land there,
 *                   corridorRoad(road) -> keeps its width, directionRoad(road) -> keeps its bearing (or a weight),
 *                   levels: grid sizes coarse to fine, margin, log }
 */
export function buildWarp(world, opts) {
  const S = opts.scale;
  const H = opts.grid ?? 15;
  const MARGIN = opts.margin ?? 300;
  const log = opts.log ?? (() => {});
  const fabricAt = opts.fabricAt ?? (() => S);

  const ids = new Map();
  world.names.forEach((n, i) => {
    if (!ids.has(n)) ids.set(n, new Set());
    ids.get(n).add(i);
  });
  /** Bounding box and anchor of a named garden, building or POI. */
  function locate(name) {
    const set = ids.get(name) ?? new Set();
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    let point = null;
    for (const g of world.green) if (set.has(g.n)) extend(b, g.p);
    for (const bl of world.buildings) if (set.has(bl.n)) extend(b, bl.p);
    for (const p of world.pois) if (set.has(p.n)) { extend(b, [p.x - 25, p.y - 25, p.x + 25, p.y + 25]); point ??= [p.x, p.y]; }
    if (!Number.isFinite(b[0])) throw new Error(`landmark not found: ${name}`);
    return { bbox: b, point: point ?? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] };
  }

  const minX = world.bounds.minX - MARGIN, minY = world.bounds.minY - MARGIN;
  const maxX = world.bounds.maxX + MARGIN, maxY = world.bounds.maxY + MARGIN;

  // ---- patches ----
  const patches = opts.patches.map((spec) => {
    let rect = spec.rect;
    if (!rect) {
      const b = [Infinity, Infinity, -Infinity, -Infinity];
      for (const m of spec.members) extend(b, locate(m).bbox);
      rect = [b[0] - spec.pad, b[1] - spec.pad, b[2] + spec.pad, b[3] + spec.pad];
    }
    const c = [(rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2];
    const half = [(rect[2] - rect[0]) / 2, (rect[3] - rect[1]) / 2];
    const P = { id: spec.id, name: spec.name, rect, c, half, nc: [S * c[0], S * c[1]], t: [0, 0], round: Math.min(60, 0.35 * Math.min(half[0], half[1])) };
    P.k0 = spec.scale ?? opts.patchScale?.(P) ?? 1;
    return P;
  });
  for (let i = 0; i < patches.length; i++)
    for (let j = i + 1; j < patches.length; j++) {
      const a = patches[i].rect, b = patches[j].rect;
      const gap = Math.max(b[0] - a[2], a[0] - b[2], b[1] - a[3], a[1] - b[3]);
      if (gap < 20) throw new Error(`patches ${patches[i].id} and ${patches[j].id} are only ${gap.toFixed(0)} m apart`);
    }
  // Rounded rectangles, so the squeezed blocks next to a corner don't fold.
  const inPatch = (P, x, y) => {
    const dx = Math.abs(x - P.c[0]) - (P.half[0] - P.round), dy = Math.abs(y - P.c[1]) - (P.half[1] - P.round);
    if (dx > P.round || dy > P.round) return false;
    return dx <= 0 || dy <= 0 || dx * dx + dy * dy <= P.round * P.round;
  };
  const patchAt = (x, y) => patches.find((P) => inPatch(P, x, y));

  // ---- features, sampled once in real space and binned per level ----
  // Each sample: [x, y, kind, ax, ay, weightArea, target] where (ax, ay) is
  // the feature direction. kind 0: keep bearing + along scale, 1: keep width across.
  const samples = [];
  const STEP = 3;
  let roadCount = 0, corridorCount = 0;
  for (const r of world.roads) {
    const dir = opts.directionRoad(r), cor = opts.corridorRoad(r);
    if (!dir && !cor) continue;
    const dw = typeof dir === 'number' ? dir : 1;
    roadCount++;
    if (cor) corridorCount++;
    const half = r.w / 2;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const ax = r.p[i], ay = r.p[i + 1], bx = r.p[i + 2], by = r.p[i + 3];
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 0.01) continue;
      const dx = (bx - ax) / L, dy = (by - ay) / L;
      const n = Math.max(1, Math.round(L / STEP));
      for (let s = 0; s < n; s++) {
        const x = ax + (bx - ax) * (s + 0.5) / n, y = ay + (by - ay) * (s + 0.5) / n;
        if (dir) samples.push([x, y, 0, dx, dy, (L / n) * Math.max(r.w, 4) * dw, 0]);
        if (!cor) continue;
        // Keep the width over the carriageway and a couple of metres either side.
        const reach = half + CORRIDOR_MARGIN;
        const m = Math.max(1, Math.round((2 * reach) / STEP));
        for (let q = 0; q < m; q++) {
          const o = -reach + (2 * reach * (q + 0.5)) / m;
          samples.push([x - dy * o, y + dx * o, 1, -dy, dx, (L / n) * ((2 * reach) / m) * W_ROADX, 1]);
        }
      }
    }
  }
  // Canal banks keep their bearing; the water between them keeps its width.
  const banks = new BoxGrid(40);
  let bankLen = 0;
  for (const w of world.water.polys)
    for (const ring of [w.p, ...(w.hl ?? [])]) {
      const n = ring.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = ring[2 * i], ay = ring[2 * i + 1], bx = ring[2 * j], by = ring[2 * j + 1];
        if (Math.max(ax, bx) < minX || Math.min(ax, bx) > maxX || Math.max(ay, by) < minY || Math.min(ay, by) > maxY) continue;
        const L = Math.hypot(bx - ax, by - ay);
        if (L < 0.01) continue;
        banks.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), [ax, ay, bx, by]);
        bankLen += L;
        const dx = (bx - ax) / L, dy = (by - ay) / L;
        const m = Math.max(1, Math.round(L / STEP));
        for (let s = 0; s < m; s++) samples.push([ax + (bx - ax) * (s + 0.5) / m, ay + (by - ay) * (s + 0.5) / m, 2, dx, dy, (L / m) * 6, 0]);
      }
    }
  const REACH = +(ENV.REACH ?? 40);
  let wetSamples = 0;
  for (const w of world.water.polys) {
    const rings = [w.p, ...(w.hl ?? [])];
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    extend(b, w.p);
    if (b[2] < minX || b[0] > maxX || b[3] < minY || b[1] > maxY) continue;
    const xs = [];
    for (let y = Math.ceil(b[1] / STEP) * STEP; y <= b[3]; y += STEP) {
      xs.length = 0;
      for (const r of rings) {
        const n = r.length / 2;
        for (let i = 0, k = n - 1; i < n; k = i++) {
          const yi = r[2 * i + 1], yk = r[2 * k + 1];
          if (yi > y !== yk > y) xs.push(r[2 * i] + ((y - yi) * (r[2 * k] - r[2 * i])) / (yk - yi));
        }
      }
      xs.sort((p, q) => p - q);
      for (let q = 0; q + 1 < xs.length; q += 2)
        for (let x = Math.ceil(xs[q] / STEP) * STEP; x <= xs[q + 1]; x += STEP) {
          let best = null, bd = REACH;
          for (const s of banks.near(x, y, REACH)) {
            const d = closestOnSegment(x, y, s[0], s[1], s[2], s[3])[2];
            if (d < bd) { bd = d; best = s; }
          }
          if (!best) continue;
          const L = Math.hypot(best[2] - best[0], best[3] - best[1]) || 1;
          samples.push([x, y, 1, -(best[3] - best[1]) / L, (best[2] - best[0]) / L, STEP * STEP * W_WATER, 1]);
          wetSamples++;
        }
    }
  }
  log(`[warp] ${roadCount} roads (${corridorCount} keep their width), ${(bankLen / 1000).toFixed(0)} km of banks, ${wetSamples} water samples, ${samples.length} samples`);

  // ---- one grid level ----
  // Unknowns: the mapped position of every grid vertex, then one uniform
  // scale per patch (J = k I inside it, k pulled toward 1).
  const NP = patches.length;
  function level(h, init, solved = null) {
    const NX = Math.round((maxX - minX) / h) + 1, NY = Math.round((maxY - minY) / h) + 1;
    const NV = NX * NY, NCX = NX - 1, NCY = NY - 1, NT = NCX * NCY * 2;
    const g = 1 / h;
    // Hat-function gradients of the two triangles of a cell.
    // Lower (k, k+1, k+NX+1): phi = 1 - x, x - y, y. Upper (k, k+NX+1, k+NX): phi = 1 - y, x, y - x.
    const GRAD = [
      [[-g, 0], [g, -g], [0, g]],
      [[0, -g], [g, 0], [-g, g]],
    ];
    const TA = (h * h) / 2;
    const triVerts = (t) => {
      const c = t >> 1, i = c % NCX, j = (c - i) / NCX, k = j * NX + i;
      return t & 1 ? [k, k + NX + 1, k + NX] : [k, k + 1, k + NX + 1];
    };
    const triAt = (x, y) => {
      const fx = (x - minX) / h, fy = (y - minY) / h;
      if (fx < 0 || fy < 0 || fx >= NCX || fy >= NCY) return -1;
      const i = Math.floor(fx), j = Math.floor(fy);
      return ((j * NCX + i) << 1) | (fy - j > fx - i ? 1 : 0);
    };
    // Feature terms: per-triangle quadratic form in vec J = [J00, J01, J10, J11].
    const Q = new Float64Array(NT * 16), L = new Float64Array(NT * 4);
    const add = (t, w, m0, m1, m2, m3, target) => {
      const m = [m0, m1, m2, m3], o = t * 16;
      for (let a = 0; a < 4; a++) {
        if (m[a] === 0) continue;
        for (let b = 0; b < 4; b++) Q[o + a * 4 + b] += w * m[a] * m[b];
        L[t * 4 + a] += w * target * m[a];
      }
    };
    // b . J a
    const addBJA = (t, w, bx, by, ax, ay, target) => add(t, w, bx * ax, bx * ay, by * ax, by * ay, target);
    const inP = new Int16Array(NT).fill(-1);
    const fab = new Float64Array(NT), fabW = new Float64Array(NT).fill(1);
    const patchArea = new Float64Array(NP);
    for (let t = 0; t < NT; t++) {
      const v = triVerts(t);
      let cx = 0, cy = 0;
      for (const k of v) { cx += minX + (k % NX) * h; cy += minY + Math.floor(k / NX) * h; }
      cx /= 3; cy /= 3;
      const P = patchAt(cx, cy);
      if (P) { inP[t] = patches.indexOf(P); patchArea[inP[t]] += TA; }
      else fab[t] = fabricAt(cx, cy);
    }
    for (const s of samples) {
      const t = triAt(s[0], s[1]);
      if (t < 0 || inP[t] >= 0) continue;
      const dx = s[3], dy = s[4], nx = -dy, ny = dx;
      if (s[2] === 0) {
        addBJA(t, W_DIR * s[5], nx, ny, dx, dy, 0);
        addBJA(t, W_ALONG * s[5], dx, dy, dx, dy, fab[t]);
      } else if (s[2] === 2) {
        if (W_BANK > 0) addBJA(t, W_BANK * s[5], nx, ny, dx, dy, 0);
      } else {
        // (dx, dy) is the across direction here.
        addBJA(t, W_ACROSS * s[5], dx, dy, dx, dy, s[6]);
      }
    }
    const OFF = [0, 1, -1, NX, -NX, NX + 1, -NX - 1];
    const oi = (d) => (d === 0 ? 0 : d === 1 ? 1 : d === -1 ? 2 : d === NX ? 3 : d === -NX ? 4 : d === NX + 1 ? 5 : 6);
    const N2 = NV * 2, NU = N2 + NP;
    const A = new Float64Array(NV * 7 * 4), B = new Float64Array(NU);
    const KK = new Float64Array(NP);
    const patchTris = [];
    for (let t = 0; t < NT; t++) if (inP[t] >= 0) patchTris.push(t);

    // Adds the 2x2 blocks of Dt^T Q Dt for a triangle with form Q (16 at qo) and linear part L (4 at lo).
    const assembleTri = (t, Qa, qo, La, lo, scale) => {
      const v = triVerts(t), gr = GRAD[t & 1];
      const qq = (a, b) => Qa[qo + a * 4 + b] * scale;
      for (let q = 0; q < 3; q++) {
        const gxq = gr[q][0], gyq = gr[q][1];
        if (La) {
          B[v[q] * 2] += scale * (gxq * La[lo] + gyq * La[lo + 1]);
          B[v[q] * 2 + 1] += scale * (gxq * La[lo + 2] + gyq * La[lo + 3]);
        }
        for (let r = 0; r < 3; r++) {
          const gxr = gr[r][0], gyr = gr[r][1];
          const e = (v[q] * 7 + oi(v[r] - v[q])) * 4;
          // E_q^T Q E_r with E = [[gx,0],[gy,0],[0,gx],[0,gy]]
          A[e] += gxq * gxr * qq(0, 0) + gxq * gyr * qq(0, 1) + gyq * gxr * qq(1, 0) + gyq * gyr * qq(1, 1);
          A[e + 1] += gxq * gxr * qq(0, 2) + gxq * gyr * qq(0, 3) + gyq * gxr * qq(1, 2) + gyq * gyr * qq(1, 3);
          A[e + 2] += gxq * gxr * qq(2, 0) + gxq * gyr * qq(2, 1) + gyq * gxr * qq(3, 0) + gyq * gyr * qq(3, 1);
          A[e + 3] += gxq * gxr * qq(2, 2) + gxq * gyr * qq(2, 3) + gyq * gxr * qq(3, 2) + gyq * gyr * qq(3, 3);
        }
      }
    };
    const I4 = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const fabL = new Float64Array(4);
    const ANCHOR = 1e-4;
    function assemble() {
      A.fill(0); B.fill(0); KK.fill(0);
      for (let t = 0; t < NT; t++) {
        if (inP[t] >= 0) { assembleTri(t, I4, 0, null, 0, W_PATCH * TA); KK[inP[t]] += 2 * W_PATCH * TA; continue; }
        assembleTri(t, Q, t * 16, L, t * 4, 1);
        fabL[0] = fab[t]; fabL[3] = fab[t];
        assembleTri(t, I4, 0, fabL, 0, W_FABRIC * TA * fabW[t]);
      }
      for (let k = 0; k < NV; k++) {
        const x = minX + (k % NX) * h, y = minY + Math.floor(k / NX) * h;
        A[k * 28] += ANCHOR; A[k * 28 + 3] += ANCHOR;
        B[k * 2] += ANCHOR * S * x; B[k * 2 + 1] += ANCHOR * S * y;
      }
      for (let p = 0; p < NP; p++) { const wk = K_PRIOR * W_PATCH * patchArea[p]; KK[p] += wk; B[N2 + p] = wk * patches[p].k0; }
    }

    const X = new Float64Array(NU);
    if (solved) X.set(solved);
    else {
      for (let k = 0; k < NV; k++) {
        const p = init(minX + (k % NX) * h, minY + Math.floor(k / NX) * h);
        X[k * 2] = p[0]; X[k * 2 + 1] = p[1];
      }
      for (let p = 0; p < NP; p++) X[N2 + p] = init.k ? init.k[p] : patches[p].k0;
    }

    const matvec = (x, out) => {
      for (let k = 0; k < NV; k++) {
        let sx = 0, sy = 0;
        const base = k * 28;
        for (let q = 0; q < 7; q++) {
          const n = k + OFF[q];
          if (n < 0 || n >= NV) continue;
          const e = base + q * 4;
          const px = x[n * 2], py = x[n * 2 + 1];
          sx += A[e] * px + A[e + 1] * py;
          sy += A[e + 2] * px + A[e + 3] * py;
        }
        out[k * 2] = sx; out[k * 2 + 1] = sy;
      }
      for (let p = 0; p < NP; p++) out[N2 + p] = KK[p] * x[N2 + p];
      // Coupling of patch scales with the trace of J: -w [gx, gy] per vertex.
      for (const t of patchTris) {
        const p = inP[t], w = W_PATCH * TA, v = triVerts(t), gr = GRAD[t & 1], kp = x[N2 + p];
        let tr = 0;
        for (let q = 0; q < 3; q++) {
          out[v[q] * 2] -= w * gr[q][0] * kp;
          out[v[q] * 2 + 1] -= w * gr[q][1] * kp;
          tr += gr[q][0] * x[v[q] * 2] + gr[q][1] * x[v[q] * 2 + 1];
        }
        out[N2 + p] -= w * tr;
      }
    };
    const Dinv = new Float64Array(NV * 4);
    const precond = (r, z) => {
      for (let k = 0; k < NV; k++) {
        const rx = r[k * 2], ry = r[k * 2 + 1];
        z[k * 2] = Dinv[k * 4] * rx + Dinv[k * 4 + 1] * ry;
        z[k * 2 + 1] = Dinv[k * 4 + 2] * rx + Dinv[k * 4 + 3] * ry;
      }
      for (let p = 0; p < NP; p++) z[N2 + p] = r[N2 + p] / KK[p];
    };
    const R = new Float64Array(NU), Z = new Float64Array(NU), P = new Float64Array(NU), AP = new Float64Array(NU);
    function solve(maxIt) {
      for (let k = 0; k < NV; k++) {
        const e = k * 28, a = A[e], b = A[e + 1], c = A[e + 2], d = A[e + 3];
        const det = a * d - b * c || 1e-12;
        Dinv[k * 4] = d / det; Dinv[k * 4 + 1] = -b / det; Dinv[k * 4 + 2] = -c / det; Dinv[k * 4 + 3] = a / det;
      }
      matvec(X, AP);
      let bb = 0;
      for (let i = 0; i < NU; i++) { R[i] = B[i] - AP[i]; bb += B[i] * B[i]; }
      precond(R, Z);
      P.set(Z);
      let rz = 0;
      for (let i = 0; i < NU; i++) rz += R[i] * Z[i];
      let it = 0, rr = Infinity;
      for (; it < maxIt; it++) {
        matvec(P, AP);
        let pAp = 0;
        for (let i = 0; i < NU; i++) pAp += P[i] * AP[i];
        const alpha = rz / pAp;
        rr = 0;
        for (let i = 0; i < NU; i++) { X[i] += alpha * P[i]; R[i] -= alpha * AP[i]; rr += R[i] * R[i]; }
        if (rr < 1e-16 * bb) break;
        precond(R, Z);
        let rz2 = 0;
        for (let i = 0; i < NU; i++) rz2 += R[i] * Z[i];
        const beta = rz2 / rz;
        rz = rz2;
        for (let i = 0; i < NU; i++) P[i] = Z[i] + beta * P[i];
      }
      return { it, res: Math.sqrt(rr / bb) };
    }
    const jac = (t) => {
      const v = triVerts(t), gr = GRAD[t & 1];
      let j00 = 0, j01 = 0, j10 = 0, j11 = 0;
      for (let q = 0; q < 3; q++) { const k = v[q]; j00 += X[k * 2] * gr[q][0]; j01 += X[k * 2] * gr[q][1]; j10 += X[k * 2 + 1] * gr[q][0]; j11 += X[k * 2 + 1] * gr[q][1]; }
      return [j00, j01, j10, j11];
    };

    // Solve, then hold up the triangles that came out crushed or folded with a
    // linearised barrier on det J (cof(J0) : J >= tau + det J0) and solve again.
    const maxIt = opts.maxIt ?? 6000;
    const barW = new Float64Array(NT);
    for (let round = 0; !solved; round++) {
      assemble();
      if (round) {
        for (let t = 0; t < NT; t++) {
          if (!barW[t]) continue;
          const [a, b, c, d] = jac(t);
          const tau = DET_MIN * fab[t] * fab[t];
          const det = a * d - b * c;
          if (det >= 1.5 * tau && barW[t] < W_BAR * TA * 2) { barW[t] = 0; continue; }
          const m = [d, -c, -b, a];
          const nrm = Math.hypot(d, c, b, a) || 1;
          const target = (Math.max(tau * 1.2, det) + det) / nrm;
          const Qb = new Float64Array(16), Lb = new Float64Array(4);
          for (let i = 0; i < 4; i++) { Lb[i] = target * m[i] / nrm; for (let j = 0; j < 4; j++) Qb[i * 4 + j] = (m[i] * m[j]) / (nrm * nrm); }
          assembleTri(t, Qb, 0, Lb, 0, barW[t]);
        }
      }
      const { it, res } = solve(round ? maxIt / 2 : maxIt);
      const bad = [];
      for (let t = 0; t < NT; t++) {
        if (inP[t] >= 0) continue;
        const [a, b, c, d] = jac(t);
        if (a * d - b * c < DET_MIN * fab[t] * fab[t]) bad.push(t);
      }
      const ks = Array.from(X.subarray(N2), (v) => v.toFixed(2)).join(' ');
      log(`[warp] level ${h} m round ${round}: cg ${it} its (res ${res.toExponential(1)}), ${bad.length} crushed triangles; patch scales ${ks}`);
      if (!bad.length || round >= (opts.rounds ?? 12)) break;
      for (const t of bad) barW[t] = barW[t] ? Math.min(barW[t] * 3, W_BAR * TA * 1e3) : W_BAR * TA;
    }

    // Whatever is still crushed: push its vertices apart until every triangle
    // has a minimum area (patch vertices stay put).
    if (opts.untangle !== false && !solved) {
      const isPatchV = new Uint8Array(NV);
      for (const t of patchTris) for (const v of triVerts(t)) isPatchV[v] = 1;
      const det = (t) => { const [a, b, c, d] = jac(t); return a * d - b * c; };
      for (let round = 0; round < 40; round++) {
        const bad = [];
        for (let t = 0; t < NT; t++) if (inP[t] < 0 && det(t) < 0.5 * DET_MIN * fab[t] * fab[t]) bad.push(t);
        if (!bad.length) { if (round) log(`[warp] level ${h} m: untangled in ${round} rounds`); break; }
        const zone = new Set();
        for (const t of bad) {
          const c = t >> 1, ci = c % NCX, cj = (c - ci) / NCX;
          for (let dj = -3; dj <= 4; dj++) for (let di = -3; di <= 4; di++) {
            const i = ci + di, j = cj + dj;
            if (i > 0 && j > 0 && i < NX - 1 && j < NY - 1 && !isPatchV[j * NX + i]) zone.add(j * NX + i);
          }
        }
        const zv = [...zone];
        const zt = new Set();
        for (const v of zv) {
          const i = v % NX, j = (v - i) / NX;
          for (const [di, dj] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
            const ci = i + di, cj = j + dj;
            if (ci >= 0 && cj >= 0 && ci < NCX && cj < NCY) { zt.add(((cj * NCX + ci) << 1)); zt.add(((cj * NCX + ci) << 1) | 1); }
          }
        }
        const zts = [...zt];
        const gx = new Map(zv.map((v) => [v, 0])), gy = new Map(zv.map((v) => [v, 0]));
        for (let it = 0; it < 2000; it++) {
          for (const v of zv) { gx.set(v, 0); gy.set(v, 0); }
          let E = 0;
          for (const t of zts) {
            if (inP[t] >= 0) continue;
            const eps = DET_MIN * fab[t] * fab[t];
            const [a, b, d] = triVerts(t);
            const ax = X[b * 2] - X[a * 2], ay = X[b * 2 + 1] - X[a * 2 + 1], bx = X[d * 2] - X[a * 2], by = X[d * 2 + 1] - X[a * 2 + 1];
            const dt = (ax * by - ay * bx) / (2 * TA);
            if (dt >= eps) continue;
            const k = eps - dt;
            E += k * k;
            const f = (-2 * k) / (2 * TA);
            const addG = (v, dx, dy) => { if (gx.has(v)) { gx.set(v, gx.get(v) + f * dx); gy.set(v, gy.get(v) + f * dy); } };
            addG(b, by, -bx);
            addG(d, -ay, ax);
            addG(a, -(by - ay), bx - ax);
          }
          if (E === 0) break;
          const stepLen = 0.15 * h * h;
          for (const v of zv) { X[v * 2] -= stepLen * gx.get(v); X[v * 2 + 1] -= stepLen * gy.get(v); }
        }
        if (round === 39) log(`[warp] level ${h} m: ${bad.length} triangles still crushed after untangling`);
      }
    }

    const sample = (x, y) => {
      const fx = Math.min(Math.max((x - minX) / h, 0), NCX - 1e-9), fy = Math.min(Math.max((y - minY) / h, 0), NCY - 1e-9);
      const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, k = j * NX + i;
      let a, b, c, wa, wb, wc;
      if (v <= u) { a = k; b = k + 1; c = k + NX + 1; wa = 1 - u; wb = u - v; wc = v; }
      else { a = k; b = k + NX + 1; c = k + NX; wa = 1 - v; wb = u; wc = v - u; }
      // Outside the grid, continue with the plain shrink.
      const ex = x - (minX + fx * h), ey = y - (minY + fy * h);
      return [wa * X[a * 2] + wb * X[b * 2] + wc * X[c * 2] + S * ex, wa * X[a * 2 + 1] + wb * X[b * 2 + 1] + wc * X[c * 2 + 1] + S * ey];
    };
    sample.k = Array.from(X.subarray(N2));
    return { h, NX, NY, NCX, NCY, NT, X, sample, jac, triAt, triVerts, inP, k: sample.k };
  }

  const t0 = Date.now();
  const levels = opts.levels ?? [60, 30, H];
  let lv = null;
  // A solved warp is cached by a key of everything it depends on (see build-mini).
  const cached = opts.cache && existsSync(opts.cache.file) ? JSON.parse(readFileSync(opts.cache.file, 'utf8')) : null;
  if (cached && cached.key === opts.cache.key) {
    const h = levels[levels.length - 1];
    const X = Float64Array.from(cached.X);
    lv = level(h, (x, y) => [S * x, S * y], X);
    log(`[warp] loaded the solved warp from ${opts.cache.file}`);
  } else {
    for (const h of levels) {
      const prev = lv;
      let init = (x, y) => [S * x, S * y];
      if (prev) { init = (x, y) => prev.sample(x, y); init.k = prev.k; }
      lv = level(h, init);
    }
    // Rounded to the millimetre, so a fresh solve and the cached one give the same map.
    for (let i = 0; i < lv.X.length; i++) lv.X[i] = Math.round(lv.X[i] * 1000) / 1000;
    lv.k.splice(0, lv.k.length, ...lv.X.subarray(lv.X.length - NP));
    if (opts.cache) {
      mkdirSync(dirname(opts.cache.file), { recursive: true });
      // (Written whole and renamed over: a check reading it meanwhile gets the old one or the new, T45.)
      const tmp = `${opts.cache.file}.tmp-${process.pid}`;
      writeFileSync(tmp, JSON.stringify({ key: opts.cache.key, X: Array.from(lv.X) }));
      renameSync(tmp, opts.cache.file);
    }
  }

  // ---- results ----
  for (const [pi, P] of patches.entries()) {
    P.k = lv.k[pi];
    let sx = 0, sy = 0, n = 0;
    for (let k = 0; k < lv.NX * lv.NY; k++) {
      const x = minX + (k % lv.NX) * lv.h, y = minY + Math.floor(k / lv.NX) * lv.h;
      if (!inPatch(P, x, y)) continue;
      sx += lv.X[k * 2] - P.c[0] - P.k * (x - P.c[0]); sy += lv.X[k * 2 + 1] - P.c[1] - P.k * (y - P.c[1]); n++;
    }
    P.nc = [P.c[0] + sx / n, P.c[1] + sy / n];
    P.t = [P.nc[0] - P.c[0], P.nc[1] - P.c[1]];
  }
  let minDet = Infinity, folds = 0, maxRot = 0;
  for (let t = 0; t < lv.NT; t++) {
    const [a, b, c, d] = lv.jac(t);
    const det = a * d - b * c;
    if (det <= 0) folds++;
    minDet = Math.min(minDet, det);
    maxRot = Math.max(maxRot, Math.abs(Math.atan2(c - b, a + d)));
  }
  // Per-patch exact translation inside the patch; the grid elsewhere.
  const cellInPatch = (x, y) => {
    const t = lv.triAt(x, y);
    return t >= 0 && lv.inP[t] >= 0;
  };
  function warp(x, y) {
    const P = patchAt(x, y);
    if (P && cellInPatch(x, y)) return [P.nc[0] + P.k * (x - P.c[0]), P.nc[1] + P.k * (y - P.c[1])];
    return lv.sample(x, y);
  }
  /** The map turns nothing by design; buildings keep their real orientation. */
  const rotation = () => 0;
  function scaleAt(x, y) {
    const t = lv.triAt(x, y);
    if (t < 0) return S;
    const [a, b, c, d] = lv.jac(t);
    return Math.sqrt(Math.max(0, a * d - b * c));
  }
  const stats = { grid: [lv.NX, lv.NY], minDet: Math.round(minDet * 1000) / 1000, folds, maxRotDeg: Math.round((maxRot * 180) / Math.PI * 10) / 10, seconds: Math.round((Date.now() - t0) / 1000) };
  return { warp, rotation, scaleAt, patchAt, inPatch, patches, locate, stats, jac: (x, y) => { const t = lv.triAt(x, y); return t < 0 ? [S, 0, 0, S] : lv.jac(t); } };
}
