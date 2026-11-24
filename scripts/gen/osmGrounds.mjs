// 丁3 (ISSUES B189): OSM pitches, tracks and car parks on bare ground made into a pitch, a court or a car park.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, raw, fromLonLat, outBuildings, outHouses, boxRing, kept, waterPolys, green, plazas, addPlaza, civic,
//   civicKeepOut, paintMarks, done
// Changes (what it changes itself; not what it hands to a function, nor a list's members): civic, civicKeepOut,
//   paintMarks, done, plazas (by addPlaza)
// Gives: lotCars
import { closestOnSegment, hash01, pointInRing, positionSeed, r1, unflat } from '../lib/geometry.mjs';
import { walkWidth } from '../lib/laneWalls.mjs';
import { VEHICLE } from '../lib/streetscape.mjs';
import { OSM_GROUNDS } from './data/osmGrounds.mjs';

/** Clearance (m) of the rectangle from a building, a street's pavement edge, water or a lawn; a car park's from a
 * building, room to walk past the cars' noses to its door (丁3 blind look: cars nosed into a kiosk's front). */
const CLEAR = 0.8, LOT_CLEAR = 2;
/** A bay, its aisle between rows, the least room before a single row to drive in (m); the share of bays with a car in. */
const BAY_W = 2.5, BAY_D = 5, AISLE = 6, MIN_AISLE = 4, FULL = 0.6;

export function osmGrounds(soFar) {
  const { lap, raw, fromLonLat, outBuildings, outHouses, boxRing, kept, waterPolys, green, addPlaza, civic,
    civicKeepOut, paintMarks, done } = soFar;
  lap('丁3 球场、停车场');
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const lotCars = [];
  const ways = new Map(raw.elements.filter((e) => e.type === 'way').map((e) => [`w${e.id}`, e]));
  for (const [id, what, note] of OSM_GROUNDS) {
    const el = ways.get(id);
    if (!el?.geometry?.length) { done.push(`丁3 ${note}：OSM 里没有`); continue; }
    const R = el.geometry.map((q) => fromLonLat(q.lon, q.lat));
    const cx = R.reduce((s, p) => s + p[0], 0) / R.length, cy = R.reduce((s, p) => s + p[1], 0) / R.length;
    // The ring's frame: along its longest edge.
    let best = 0, ang = 0;
    for (let i = 0; i < R.length; i++) {
      const a = R[i], b = R[(i + 1) % R.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l > best) { best = l; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); }
    }
    const c = Math.cos(ang), s = Math.sin(ang), toW = (u, v) => [cx + u * c - v * s, cy + u * s + v * c];
    const us = R.map(([x, y]) => (x - cx) * c + (y - cy) * s), vs = R.map(([x, y]) => -(x - cx) * s + (y - cy) * c);
    const u0 = Math.floor(Math.min(...us)), v0 = Math.floor(Math.min(...vs));
    const W = Math.ceil(Math.max(...us)) - u0, H = Math.ceil(Math.max(...vs)) - v0;
    // What is in the way near it: buildings and houses, water, lawns (rings); streets with their pavements.
    const near = (x, y, d = 150) => Math.abs(x - cx) < d && Math.abs(y - cy) < d;
    const rings = [];
    for (const b of outBuildings) if (!b.gone && near(b.p[0], b.p[1])) rings.push(unflat(b.p));
    for (const h of outHouses) if (!h.gone && near(h[0], h[1])) rings.push(unflat(boxRing(h[0], h[1], h[2], h[3], h[4])));
    const roads = kept.filter((r) => { for (let i = 0; i < r.p.length; i += 2) if (near(r.p[i], r.p[i + 1], 250)) return true; return false; });
    const houses = rings.length;
    for (const w of waterPolys) { const P = unflat(w.p); if (P.some(([x, y]) => near(x, y))) rings.push(P); }
    for (const g of green) { const P = unflat(g.p); if (P.some(([x, y]) => near(x, y))) rings.push(P); }
    const blocked = ([x, y]) => {
      if (rings.some((P) => pointInRing([x, y], P))) return true;
      for (const r of roads) {
        const half = r.w / 2 + walkWidth(r) + CLEAR;
        for (let k = 0; k + 3 < r.p.length; k += 2) if (closestOnSegment(x, y, r.p[k], r.p[k + 1], r.p[k + 2], r.p[k + 3])[2] < half) return true;
      }
      return false;
    };
    // Free 1 m cells: inside the ring, and the cell's middle and corners clear (the corners out by CLEAR).
    const free = new Uint8Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const u = u0 + i + 0.5, v = v0 + j + 0.5;
      if (!pointInRing(toW(u, v), R)) continue;
      const e = 0.5 + CLEAR;
      if ([[0, 0], [-e, -e], [e, -e], [e, e], [-e, e]].some(([du, dv]) => blocked(toW(u + du, v + dv)))) continue;
      if (what === 'parking') {
        const L = 0.5 + LOT_CLEAR, B = rings.slice(0, houses);
        if ([[-L, 0], [L, 0], [0, -L], [0, L], [-L, -L], [L, -L], [L, L], [-L, L]].some(([du, dv]) => B.some((P) => pointInRing(toW(u + du, v + dv), P)))) continue;
      }
      free[j * W + i] = 1;
    }
    // The largest rectangle of free cells (row by row, the histogram of free runs above).
    const hgt = new Int32Array(W);
    let bestA = 0, box = null;
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) hgt[i] = free[j * W + i] ? hgt[i] + 1 : 0;
      const st = [];
      for (let i = 0; i <= W; i++) {
        const h = i < W ? hgt[i] : 0;
        let start = i;
        while (st.length && st[st.length - 1][1] >= h) {
          const [k, hh] = st.pop();
          if (hh * (i - k) > bestA) { bestA = hh * (i - k); box = [u0 + k, u0 + i, v0 + j - hh + 1, v0 + j + 1]; }
          start = k;
        }
        st.push([start, h]);
      }
    }
    if (!box) { done.push(`丁3 ${note}：没有空处`); continue; }
    // Its own frame: u along the long side.
    let [a0, a1, b0, b1] = box, A = ang;
    const mc = toW((a0 + a1) / 2, (b0 + b1) / 2);
    let hl = (a1 - a0) / 2, hw = (b1 - b0) / 2;
    if (hw > hl) { [hl, hw] = [hw, hl]; A += Math.PI / 2; }
    // (The rows from the long edge away from the nearest street, the aisle on the street's side to drive in from.)
    const edgeD = (v) => {
      const x = mc[0] - v * Math.sin(A), y = mc[1] + v * Math.cos(A);
      let d = Infinity;
      for (const r of roads) if (r.k < 4) for (let k = 0; k + 3 < r.p.length; k += 2) d = Math.min(d, closestOnSegment(x, y, r.p[k], r.p[k + 1], r.p[k + 2], r.p[k + 3])[2] - r.w / 2);
      return d;
    };
    if (edgeD(-hw) < edgeD(hw)) A += Math.PI;
    const ca = Math.cos(A), sa = Math.sin(A), at = (u, v) => [mc[0] + u * ca - v * sa, mc[1] + u * sa + v * ca];
    const rect = (L, Wd) => [at(-L, -Wd), at(L, -Wd), at(L, Wd), at(-L, Wd)].flat().map(r1);
    const size = `${Math.round(hl * 2)}×${Math.round(hw * 2)} m`;
    if (what === 'pitch' || what === 'court') {
      // A pitch to 40×24 m, a court to 28×15 m, on its own paving.
      const [mL, mW, minL, minW] = what === 'pitch' ? [20, 12, 12, 7] : [14, 7.5, 7, 4];
      const L = Math.min(hl, mL), Wd = Math.min(hw, mW);
      if (L < minL || Wd < minW) { done.push(`丁3 ${note}：只空出 ${size}，放不下`); continue; }
      addPlaza({ p: rect(L, Wd) });
      civic.courts.push(r1(mc[0]), r1(mc[1]), r3(A), r1(L), r1(Wd), what === 'pitch' ? 1 : 0);
      civicKeepOut.push(rect(L + 0.3, Wd + 0.3));
      done.push(`丁3 ${note}：${what === 'pitch' ? '足球场' : '球场'} ${Math.round(L * 2)}×${Math.round(Wd * 2)} m`);
      continue;
    }
    // A car park: asphalt over the rectangle; rows of bays along the long side, the first against one long edge, then
    // a 6 m aisle and two rows back to back, and so on while they fit (a lot under 11 m deep: the one row, the rest
    // its aisle).
    if (hw * 2 < BAY_D + MIN_AISLE) { done.push(`丁3 ${note}：只空出 ${size}，放不下车位`); continue; }
    addPlaza({ p: rect(hl, hw), as: 1 });
    civicKeepOut.push(rect(hl + 0.3, hw + 0.3));
    const n = Math.floor((hl * 2) / BAY_W), uStart = -(n * BAY_W) / 2;
    let bays = 0, cars = 0;
    for (let row = 0; row < 12; row++) {
      const off = row === 0 ? 0 : BAY_D + AISLE + (row - 1) * BAY_D + Math.floor((row - 1) / 2) * AISLE;
      if (off + BAY_D > hw * 2 + 0.01) break;
      // A row's bays face its aisle: the first row and the second of each back-to-back pair face +v, the others −v.
      const faceIn = row === 0 || row % 2 === 0;
      for (let k = 0; k < n; k++) {
        const u = uStart + (k + 0.5) * BAY_W, v = -hw + off + BAY_D / 2, [x, y] = at(u, v);
        paintMarks.push(6, r1(x), r1(y), r3(A), BAY_W, BAY_D);
        bays++;
        const seed = positionSeed([x, y]);
        if (hash01(seed) >= FULL) continue;
        // Nose in: the car's heading across the row, toward the back of the bay.
        const head = A + (faceIn ? -Math.PI / 2 : Math.PI / 2);
        lotCars.push(r1(x), r1(y), r3(head), VEHICLE.CAR, Math.floor(hash01(seed + 7) * 8));
        cars++;
      }
    }
    done.push(`丁3 ${note}：停车场 ${size}、车位 ${bays}、停车 ${cars}`);
  }
  return { lotCars };
}
