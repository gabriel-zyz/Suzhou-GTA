// Shrinks the map while keeping landmarks, roads and canals at their real size.
//
// Landmark patches keep their real size and move rigidly to their scaled
// position (pushed apart where they would touch). Everything else is mapped
// by a smooth warp: an as-rigid-as-possible deformation of a triangulated
// grid in which every triangle tries to be a rotated copy of itself at a
// target shape. Fabric (ordinary blocks) targets a uniform shrink, whatever
// area the patches and corridors leave over; cells on a main road or a canal
// keep their real size across the corridor and shrink only along it, so
// roads and canals keep their width. The patches grow from the plain scale to
// real size over several steps so nothing folds on the way, and a final pass
// untangles any triangle that still came out inverted or crushed.

import { BoxGrid, closestOnSegment } from './geometry.mjs';

const extend = (b, p) => {
  for (let i = 0; i < p.length; i += 2) {
    b[0] = Math.min(b[0], p[i]); b[1] = Math.min(b[1], p[i + 1]);
    b[2] = Math.max(b[2], p[i]); b[3] = Math.max(b[3], p[i + 1]);
  }
};

/**
 * @param world    the full-size world data
 * @param opts     { scale, patches: [{ id, name, members?, pad?, rect? }], corridorRoad(road) -> bool,
 *                   grid, margin, gap, falloff, steps, log }
 */
export function buildWarp(world, opts) {
  const S = opts.scale;
  const H = opts.grid ?? 15;
  const MARGIN = opts.margin ?? 300;
  const GAP = opts.gap ?? 60;
  const FALLOFF = opts.falloff ?? 250;
  const STEPS = opts.steps ?? 12;
  const log = opts.log ?? (() => {});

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
  const snapLo = (v, o) => o + Math.floor((v - o) / H) * H;
  const snapHi = (v, o) => o + Math.ceil((v - o) / H) * H;
  const patches = opts.patches.map((spec) => {
    let rect = spec.rect;
    if (!rect) {
      const b = [Infinity, Infinity, -Infinity, -Infinity];
      for (const m of spec.members) extend(b, locate(m).bbox);
      rect = [b[0] - spec.pad, b[1] - spec.pad, b[2] + spec.pad, b[3] + spec.pad];
    }
    rect = [snapLo(rect[0], minX), snapLo(rect[1], minY), snapHi(rect[2], minX), snapHi(rect[3], minY)];
    const c = [(rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2];
    const half = [(rect[2] - rect[0]) / 2, (rect[3] - rect[1]) / 2];
    return { id: spec.id, name: spec.name, rect, c, half, target: [S * c[0], S * c[1]], nc: [S * c[0], S * c[1]], t: [0, 0], round: Math.min(80, 0.45 * Math.min(half[0], half[1])) };
  });
  for (let i = 0; i < patches.length; i++)
    for (let j = i + 1; j < patches.length; j++) {
      const a = patches[i].rect, b = patches[j].rect;
      const gap = Math.max(b[0] - a[2], a[0] - b[2], b[1] - a[3], a[1] - b[3]);
      if (gap < 3 * H) throw new Error(`patches ${patches[i].id} and ${patches[j].id} are only ${gap} m apart`);
    }
  // Push patches apart along the axis of least overlap until GAP separates them.
  for (let it = 0; it < 2000; it++) {
    let moved = false;
    for (let i = 0; i < patches.length; i++)
      for (let j = i + 1; j < patches.length; j++) {
        const A = patches[i], B = patches[j];
        const dx = B.nc[0] - A.nc[0], dy = B.nc[1] - A.nc[1];
        const ox = A.half[0] + B.half[0] + GAP - Math.abs(dx);
        const oy = A.half[1] + B.half[1] + GAP - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        if (ox < oy) { const s = Math.sign(dx) || 1; A.nc[0] -= s * (ox / 2 + 0.01); B.nc[0] += s * (ox / 2 + 0.01); }
        else { const s = Math.sign(dy) || 1; A.nc[1] -= s * (oy / 2 + 0.01); B.nc[1] += s * (oy / 2 + 0.01); }
      }
    if (!moved) break;
  }
  for (const P of patches) P.t = [P.nc[0] - P.c[0], P.nc[1] - P.c[1]];
  // Rounded rectangles: square corners make the squeezed fabric fold around them.
  const inPatch = (P, x, y) => {
    const dx = Math.abs(x - P.c[0]) - (P.half[0] - P.round), dy = Math.abs(y - P.c[1]) - (P.half[1] - P.round);
    if (dx > P.round || dy > P.round) return false;
    return dx <= 0 || dy <= 0 || dx * dx + dy * dy <= P.round * P.round;
  };
  const patchAt = (x, y) => patches.find((P) => inPatch(P, x, y));

  // ---- grid ----
  const NX = Math.round((maxX - minX) / H) + 1, NY = Math.round((maxY - minY) / H) + 1;
  const NV = NX * NY, NCX = NX - 1, NCY = NY - 1;
  const WX = new Float64Array(NV), WY = new Float64Array(NV);
  const pinned = new Int16Array(NV).fill(-2); // -2 free, -1 frame, else patch index
  for (let j = 0; j < NY; j++)
    for (let i = 0; i < NX; i++) {
      const k = j * NX + i, x = minX + i * H, y = minY + j * H;
      WX[k] = S * x; WY[k] = S * y;
      const P = patchAt(x, y);
      if (P) pinned[k] = patches.indexOf(P);
      else if (i === 0 || j === 0 || i === NX - 1 || j === NY - 1) pinned[k] = -1;
    }
  const RX = (k) => minX + (k % NX) * H;
  const RY = (k) => minY + Math.floor(k / NX) * H;
  const cellFullyInPatch = new Uint8Array(NCX * NCY);
  for (let j = 0; j < NCY; j++)
    for (let i = 0; i < NCX; i++) {
      const k = j * NX + i;
      cellFullyInPatch[j * NCX + i] = pinned[k] >= 0 && pinned[k] === pinned[k + 1] && pinned[k] === pinned[k + NX] && pinned[k] === pinned[k + NX + 1] ? 1 : 0;
    }

  // Hat-function gradients (per metre) of the two triangles of every cell.
  // Lower (k, k+1, k+NX+1): phi = 1 - x, x - y, y. Upper (k, k+NX+1, k+NX): phi = 1 - y, x, y - x.
  const g = 1 / H;
  const GRAD = [
    [[-g, 0], [g, -g], [0, g]],
    [[0, -g], [g, 0], [-g, g]],
  ];
  const TA = (H * H) / 2;
  const triVerts = (cell, up) => {
    const i = cell % NCX, j = Math.floor(cell / NCX), k = j * NX + i;
    return up ? [k, k + NX + 1, k + NX] : [k, k + 1, k + NX + 1];
  };

  // ---- targets: corridors and falloff ----
  // Structure tensors of corridor directions per cell (normals of roads and canal banks).
  const RT = new Float64Array(NCX * NCY * 3), WT = new Float64Array(NCX * NCY * 3);
  const addTensor = (T, cell, nx, ny, w) => { T[cell * 3] += w * nx * nx; T[cell * 3 + 1] += w * nx * ny; T[cell * 3 + 2] += w * ny * ny; };
  let corridorRoads = 0;
  for (const r of world.roads) {
    if (!opts.corridorRoad(r)) continue;
    corridorRoads++;
    const rad = r.w / 2 + 1;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const ax = r.p[i], ay = r.p[i + 1], bx = r.p[i + 2], by = r.p[i + 3];
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 0.01) continue;
      const nx = -(by - ay) / L, ny = (bx - ax) / L;
      const n = Math.ceil(L / 2);
      for (let s = 0; s <= n; s++) {
        const x = ax + ((bx - ax) * s) / n, y = ay + ((by - ay) * s) / n;
        const i0 = Math.floor((x - rad - minX) / H), i1 = Math.floor((x + rad - minX) / H);
        const j0 = Math.floor((y - rad - minY) / H), j1 = Math.floor((y + rad - minY) / H);
        for (let cj = Math.max(0, j0); cj <= Math.min(NCY - 1, j1); cj++)
          for (let ci = Math.max(0, i0); ci <= Math.min(NCX - 1, i1); ci++) addTensor(RT, cj * NCX + ci, nx, ny, 1);
      }
    }
  }
  // Canal banks: water lies to the left of every ring edge (CCW outers, CW holes).
  const banks = new BoxGrid(40);
  for (const w of world.water.polys)
    for (const ring of [w.p, ...(w.hl ?? [])]) {
      const n = ring.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = ring[2 * i], ay = ring[2 * i + 1], bx = ring[2 * j], by = ring[2 * j + 1];
        if (Math.max(ax, bx) < minX || Math.min(ax, bx) > maxX || Math.max(ay, by) < minY || Math.min(ay, by) > maxY) continue;
        banks.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), [ax, ay, bx, by]);
      }
    }
  const REACH = 70;
  let waterCells = 0;
  for (let cj = 0; cj < NCY; cj++)
    for (let ci = 0; ci < NCX; ci++) {
      const x = minX + (ci + 0.5) * H, y = minY + (cj + 0.5) * H;
      let best = null, bd = REACH;
      for (const s of banks.near(x, y, REACH)) {
        const d = closestOnSegment(x, y, s[0], s[1], s[2], s[3])[2];
        if (d < bd) { bd = d; best = s; }
      }
      if (!best) continue;
      const [ax, ay, bx, by] = best;
      const wet = (bx - ax) * (y - ay) - (by - ay) * (x - ax) > 0;
      if (!wet && bd > H * 0.75) continue;
      const L = Math.hypot(bx - ax, by - ay) || 1;
      addTensor(WT, cj * NCX + ci, -(by - ay) / L, (bx - ax) / L, 1);
      waterCells++;
    }
  // Per cell: 0 fabric, 1 corridor (keep across e1), 2 crossing (keep both); e1 angle.
  const kind = new Uint8Array(NCX * NCY), axis = new Float64Array(NCX * NCY), fall = new Float64Array(NCX * NCY);
  const counts = [0, 0, 0];
  for (let c = 0; c < NCX * NCY; c++) {
    if (cellFullyInPatch[c]) continue;
    let xx = 0, xy = 0, yy = 0;
    for (const T of [RT, WT]) {
      const tr = T[c * 3] + T[c * 3 + 2];
      if (tr > 0) { xx += T[c * 3] / tr; xy += T[c * 3 + 1] / tr; yy += T[c * 3 + 2] / tr; }
    }
    const x = minX + ((c % NCX) + 0.5) * H, y = minY + (Math.floor(c / NCX) + 0.5) * H;
    let d = Infinity;
    for (const P of patches) d = Math.min(d, Math.hypot(Math.max(0, Math.abs(x - P.c[0]) - P.half[0]), Math.max(0, Math.abs(y - P.c[1]) - P.half[1])));
    const f = Math.max(0, 1 - d / FALLOFF);
    fall[c] = f * f;
    const tr = xx + yy;
    if (tr === 0) { counts[0]++; continue; }
    const mid = tr / 2, rad = Math.hypot((xx - yy) / 2, xy);
    const l1 = mid + rad, l2 = mid - rad;
    axis[c] = 0.5 * Math.atan2(2 * xy, xx - yy);
    kind[c] = l2 > 0.4 * l1 ? 2 : 1;
    counts[kind[c]]++;
  }

  // ---- ARAP ----
  const areaDomain = (maxX - minX) * (maxY - minY);
  let areaPatch = 0;
  for (let c = 0; c < NCX * NCY; c++) if (cellFullyInPatch[c]) areaPatch += H * H;
  let SIG = S, KF = S;
  // Target of a cell: [a11, a12, a22] of the symmetric shape matrix.
  const target = (c, out) => {
    const kt = KF + (SIG - KF) * fall[c];
    if (kind[c] === 0) { out[0] = kt; out[1] = 0; out[2] = kt; return; }
    if (kind[c] === 2) { out[0] = SIG; out[1] = 0; out[2] = SIG; return; }
    const co = Math.cos(axis[c]), si = Math.sin(axis[c]);
    // SIG across the corridor (along e1), kt along it.
    out[0] = SIG * co * co + kt * si * si;
    out[1] = (SIG - kt) * co * si;
    out[2] = SIG * si * si + kt * co * co;
  };
  function solveKf() {
    const R = S * S * areaDomain - SIG * SIG * areaPatch;
    const area = (kf) => {
      let a = 0;
      for (let c = 0; c < NCX * NCY; c++) {
        if (cellFullyInPatch[c]) continue;
        const kt = kf + (SIG - kf) * fall[c];
        a += kind[c] === 0 ? kt * kt : kind[c] === 1 ? SIG * kt : SIG * SIG;
      }
      return a * H * H;
    };
    let lo = 0.02, hi = 1;
    for (let it = 0; it < 50; it++) { const mid = (lo + hi) / 2; if (area(mid) > R) hi = mid; else lo = mid; }
    return (lo + hi) / 2;
  }

  const FREE = [];
  for (let v = 0; v < NV; v++) if (pinned[v] === -2) FREE.push(v);
  const freeArr = Int32Array.from(FREE);
  const isFree = new Uint8Array(NV);
  for (const v of FREE) isFree[v] = 1;
  const BX = new Float64Array(NV), BY = new Float64Array(NV);
  const cR = new Float64Array(NV), cP = new Float64Array(NV), cAP = new Float64Array(NV), cRhs = new Float64Array(NV);
  // Stiffness of this grid is the 5-point Laplacian (the diagonals get zero cotangent weight).
  const matvec = (x, out) => {
    for (let q = 0; q < freeArr.length; q++) {
      const v = freeArr[q];
      let s = 4 * x[v];
      if (isFree[v - 1]) s -= x[v - 1];
      if (isFree[v + 1]) s -= x[v + 1];
      if (isFree[v - NX]) s -= x[v - NX];
      if (isFree[v + NX]) s -= x[v + NX];
      out[v] = s;
    }
  };
  function cg(X, B, maxIt, tol) {
    for (let q = 0; q < freeArr.length; q++) {
      const v = freeArr[q];
      let s = B[v];
      for (const u of [v - 1, v + 1, v - NX, v + NX]) if (!isFree[u]) s += X[u];
      cRhs[v] = s;
    }
    matvec(X, cAP);
    let rr = 0, bb = 0;
    for (let q = 0; q < freeArr.length; q++) { const v = freeArr[q]; cR[v] = cRhs[v] - cAP[v]; cP[v] = cR[v]; rr += cR[v] * cR[v]; bb += cRhs[v] * cRhs[v]; }
    let it = 0;
    for (; it < maxIt && rr > tol * tol * bb; it++) {
      matvec(cP, cAP);
      let pAp = 0;
      for (let q = 0; q < freeArr.length; q++) { const v = freeArr[q]; pAp += cP[v] * cAP[v]; }
      const alpha = rr / pAp;
      let rr2 = 0;
      for (let q = 0; q < freeArr.length; q++) { const v = freeArr[q]; X[v] += alpha * cP[v]; cR[v] -= alpha * cAP[v]; rr2 += cR[v] * cR[v]; }
      const beta = rr2 / rr;
      rr = rr2;
      for (let q = 0; q < freeArr.length; q++) { const v = freeArr[q]; cP[v] = cR[v] + beta * cP[v]; }
    }
    return it;
  }
  const A = [0, 0, 0];
  function arapStep(maxIt) {
    BX.fill(0); BY.fill(0);
    for (let c = 0; c < NCX * NCY; c++) {
      if (cellFullyInPatch[c]) continue;
      target(c, A);
      for (let up = 0; up < 2; up++) {
        const tv = triVerts(c, up), gr = GRAD[up];
        let j00 = 0, j01 = 0, j10 = 0, j11 = 0;
        for (let q = 0; q < 3; q++) { const v = tv[q]; j00 += WX[v] * gr[q][0]; j01 += WX[v] * gr[q][1]; j10 += WY[v] * gr[q][0]; j11 += WY[v] * gr[q][1]; }
        // Best rotation for J against the target shape: polar factor of J A.
        const m00 = j00 * A[0] + j01 * A[1], m01 = j00 * A[1] + j01 * A[2], m10 = j10 * A[0] + j11 * A[1], m11 = j10 * A[1] + j11 * A[2];
        const th = Math.atan2(m10 - m01, m00 + m11), co = Math.cos(th), si = Math.sin(th);
        // T = R A
        const t00 = co * A[0] - si * A[1], t01 = co * A[1] - si * A[2], t10 = si * A[0] + co * A[1], t11 = si * A[1] + co * A[2];
        for (let q = 0; q < 3; q++) {
          const v = tv[q];
          BX[v] += TA * (gr[q][0] * t00 + gr[q][1] * t01);
          BY[v] += TA * (gr[q][0] * t10 + gr[q][1] * t11);
        }
      }
    }
    return cg(WX, BX, maxIt, 1e-7) + cg(WY, BY, maxIt, 1e-7);
  }
  const triDet = (c, up) => {
    const [a, b, d] = triVerts(c, up);
    return ((WX[b] - WX[a]) * (WY[d] - WY[a]) - (WY[b] - WY[a]) * (WX[d] - WX[a])) / (2 * TA);
  };
  function foldStats() {
    let m = Infinity, folds = 0;
    for (let c = 0; c < NCX * NCY; c++) for (let up = 0; up < 2; up++) { const d = triDet(c, up); if (d <= 0) folds++; m = Math.min(m, d); }
    return { m, folds };
  }

  log(`[warp] grid ${NX}x${NY} (${H} m), corridor roads ${corridorRoads}, cells fabric/corridor/crossing ${counts.join('/')}, water cells ${waterCells}`);
  const t0 = Date.now();
  for (let st = 1; st <= STEPS; st++) {
    const lam = st / STEPS;
    SIG = S + lam * (1 - S);
    for (let v = 0; v < NV; v++) {
      const pi = pinned[v];
      if (pi < 0) continue;
      const P = patches[pi];
      WX[v] = (1 - lam) * S * RX(v) + lam * (RX(v) + P.t[0]);
      WY[v] = (1 - lam) * S * RY(v) + lam * (RY(v) + P.t[1]);
    }
    KF = solveKf();
    let its = 0;
    for (let it = 0; it < (st === STEPS ? 40 : 8); it++) its += arapStep(500);
    const fs = foldStats();
    log(`[warp] step ${st}/${STEPS} patch scale ${SIG.toFixed(2)} fabric ${KF.toFixed(3)} min area ${fs.m.toFixed(3)} folds ${fs.folds} (cg ${its}, ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }

  // ---- untangle: push thin or inverted triangles back to a minimum area ----
  const EPS = 0.06;
  const cellsOf = (v) => {
    const i = v % NX, j = Math.floor(v / NX), out = [];
    for (const [di, dj] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
      const ci = i + di, cj = j + dj;
      if (ci >= 0 && cj >= 0 && ci < NCX && cj < NCY) out.push(cj * NCX + ci);
    }
    return out;
  };
  for (let round = 0; round < 60; round++) {
    const bad = [];
    for (let c = 0; c < NCX * NCY; c++) for (let up = 0; up < 2; up++) if (triDet(c, up) < EPS / 2) bad.push(c);
    if (!bad.length) { log(`[warp] untangled after ${round} rounds`); break; }
    const zone = new Set();
    for (const c of bad) {
      const i0 = c % NCX, j0 = Math.floor(c / NCX);
      for (let dj = -4; dj <= 5; dj++) for (let di = -4; di <= 5; di++) {
        const i = i0 + di, j = j0 + dj;
        if (i > 0 && j > 0 && i < NX - 1 && j < NY - 1 && pinned[j * NX + i] === -2) zone.add(j * NX + i);
      }
    }
    const zv = [...zone];
    const zc = new Set();
    for (const v of zv) for (const c of cellsOf(v)) zc.add(c);
    const zcs = [...zc];
    const gx = new Map(zv.map((v) => [v, 0])), gy = new Map(zv.map((v) => [v, 0]));
    for (let it = 0; it < 3000; it++) {
      for (const v of zv) { gx.set(v, 0); gy.set(v, 0); }
      let E = 0;
      for (const c of zcs)
        for (let up = 0; up < 2; up++) {
          const det = triDet(c, up);
          if (det >= EPS) continue;
          const k = EPS - det;
          E += k * k;
          const [a, b, d] = triVerts(c, up);
          const ax = WX[b] - WX[a], ay = WY[b] - WY[a], bx = WX[d] - WX[a], by = WY[d] - WY[a];
          const f = (-2 * k) / (2 * TA);
          const add = (v, dx, dy) => { if (gx.has(v)) { gx.set(v, gx.get(v) + f * dx); gy.set(v, gy.get(v) + f * dy); } };
          add(b, by, -bx);
          add(d, -ay, ax);
          add(a, -(by - ay), bx - ax);
        }
      if (E === 0) break;
      for (const v of zv) { WX[v] -= 40 * gx.get(v); WY[v] -= 40 * gy.get(v); }
    }
    if (round === 59) log(`[warp] untangle left ${bad.length} thin triangles`);
  }
  const final = foldStats();

  // Per-triangle rotation, for turning moved buildings to match their street.
  const ROT = new Float64Array(NCX * NCY * 2);
  for (let c = 0; c < NCX * NCY; c++)
    for (let up = 0; up < 2; up++) {
      const tv = triVerts(c, up), gr = GRAD[up];
      let j00 = 0, j01 = 0, j10 = 0, j11 = 0;
      for (let q = 0; q < 3; q++) { const v = tv[q]; j00 += WX[v] * gr[q][0]; j01 += WX[v] * gr[q][1]; j10 += WY[v] * gr[q][0]; j11 += WY[v] * gr[q][1]; }
      ROT[c * 2 + up] = Math.atan2(j10 - j01, j00 + j11);
    }

  const locateTri = (x, y) => {
    const fx = (x - minX) / H, fy = (y - minY) / H;
    if (fx < 0 || fy < 0 || fx >= NCX || fy >= NCY) return null;
    const i = Math.floor(fx), j = Math.floor(fy);
    const u = fx - i, v = fy - j;
    return { c: j * NCX + i, up: v > u ? 1 : 0, u, v, k: j * NX + i };
  };
  function warp(x, y) {
    const P = patchAt(x, y);
    if (P) {
      const L = locateTri(x, y);
      if (!L || cellFullyInPatch[L.c]) return [x + P.t[0], y + P.t[1]];
    }
    const L = locateTri(x, y);
    if (!L) return [S * x, S * y];
    const { u, v, k } = L;
    if (!L.up) return [(1 - u) * WX[k] + (u - v) * WX[k + 1] + v * WX[k + NX + 1], (1 - u) * WY[k] + (u - v) * WY[k + 1] + v * WY[k + NX + 1]];
    return [(1 - v) * WX[k] + (v - u) * WX[k + NX] + u * WX[k + NX + 1], (1 - v) * WY[k] + (v - u) * WY[k + NX] + u * WY[k + NX + 1]];
  }
  function rotation(x, y) {
    if (patchAt(x, y)) return 0;
    const L = locateTri(x, y);
    return L ? ROT[L.c * 2 + L.up] : 0;
  }
  /** Linear scale at a point (square root of the area ratio). */
  function scaleAt(x, y) {
    const L = locateTri(x, y);
    if (!L) return S;
    return Math.sqrt(Math.max(0, triDet(L.c, L.up)));
  }

  return {
    warp, rotation, scaleAt, patchAt, inPatch, patches, locate,
    stats: { grid: [NX, NY], cells: counts, fabricScale: KF, minArea: final.m, folds: final.folds, seconds: Math.round((Date.now() - t0) / 1000) },
  };
}
