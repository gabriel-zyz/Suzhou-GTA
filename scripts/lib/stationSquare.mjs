// 苏州站南广场 and the free ferry across the moat to 平门 (ISSUES B74): the compact map's ground north of the moat at
// 平门, laid out as the real square is, at its real size (the rest of the compact map round it is at about half).
//
// The real square (OSM 苏州站, 苏州站南广场, 范仲淹像; Esri and Google satellite; news photos 2013-2026): the station's
// front faces the moat at a bearing of 11.7° north of east, 200 m long; 范仲淹's statue stands on the square's axis
// 60 m out from it and 38 m from the water, 平门 across the moat 107 m away and 10 m west of the axis. The square is
// walled in by the two covered walkways (连廊) running from the station's ends to pavilions on the water, where the
// boats tie up at floating landings. The ferry (快速水上巴士接驳航线, May 2025: 24- or 32-seat electric boats, free,
// about 3 minutes, every half hour) runs from the landing by the east pavilion to one beside 平门's gate platform.
//
// Everything here works in the square's frame: u along the station front (east-north-east), v toward the station,
// the origin at 范仲淹's statue. src/world/stationLayout.ts lays out the square's parts in the same frame from
// what this writes; the numbers shared by both are in STATION_FRAME below and in `station` in the data.

import { pointInRing, r1, signedArea, unflat } from './geometry.mjs';
import { LATE_ROAD } from './roadStandard.mjs';

/** The frame and the ground the square takes (u, v metres from the statue). */
export const STATION_FRAME = {
  /** Bearing of the station front, north of east (OSM outline, satellite). */
  angle: (11.7 * Math.PI) / 180,
  /** The statue is this far east of 平门's middle along the front (real: 10 m). */
  fromGate: 10,
  /** The water's edge in front of the square (real: 38 m south of the statue). */
  quay: -38,
  /** The viewing platform out into the water on the axis: half width, how far out. */
  platform: [13, 16],
  /** Where the quay is made straight: from u0 to u1 along the moat. */
  quayFrom: -130,
  quayTo: 150,
  /** What is cleared for the square, the station and its walkways; then the platforms under their roofs either side: u0, u1, v0, v1. */
  clear: [[-130, 150, -60, 260], [-265, 265, 108, 250]],
};

const rot = (a) => ({ ux: Math.cos(a), uy: Math.sin(a) });

/** A frame: map point of (u, v) and (u, v) of a map point. */
function frameOf(ox, oy, angle) {
  const { ux, uy } = rot(angle);
  return {
    ox, oy, angle, ux, uy,
    at: (u, v) => [ox + ux * u - uy * v, oy + uy * u + ux * v],
    uv: (x, y) => [(x - ox) * ux + (y - oy) * uy, -(x - ox) * uy + (y - oy) * ux],
  };
}

/**
 * Lays the square out on the compact map and clears its ground. `d` holds the map's arrays as they are about to be
 * written (they are changed in place); returns the `station` record for the data, or null when 平门 isn't there.
 */
export function buildStationSquare(d, log) {
  const { names, cityGates, waterPolys } = d;
  const gi = cityGates.findIndex((v, i) => i % 4 === 3 && names[v] === '平门');
  if (gi < 0) { log('[mini] 苏州站南广场: no 平门 on the map'); return null; }
  const [gx, gy, ga] = cityGates.slice(gi - 3, gi);
  const F0 = frameOf(gx, gy, STATION_FRAME.angle);
  const wetPolys = waterPolys.map((w) => ({ w, ring: unflat(w.p), holes: (w.hl ?? []).map(unflat) }));
  const wet = (x, y) => wetPolys.some(({ ring, holes }) => pointInRing([x, y], ring) && !holes.some((h) => pointInRing([x, y], h)));

  // ----- where the water's edge is: the north bank's median distance from 平门 across the square's width -----
  const S = STATION_FRAME;
  const banks = [];
  for (let u = -100; u <= 100; u += 5) {
    const gu = u + S.fromGate;
    if (!wet(...F0.at(gu, 40))) continue;
    let v = 40;
    while (v < 160 && wet(...F0.at(gu, v))) v += 0.5;
    banks.push(v);
  }
  banks.sort((a, b) => a - b);
  const bank = banks[Math.floor(banks.length / 2)];
  const [ox, oy] = F0.at(S.fromGate, bank - S.quay);
  const F = frameOf(r1(ox), r1(oy), S.angle);
  log(`[mini] 苏州站南广场: statue at ${F.ox},${F.oy}, the north bank ${banks[0]}..${banks[banks.length - 1]} m from 平门 (median ${bank})`);

  // ----- the moat's north bank along the square, made a straight stone quay with the viewing platform -----
  const mid = F.at(0, S.quay - 30);
  const moat = wetPolys.find(({ ring }) => pointInRing(mid, ring));
  if (moat) {
    const ring = moat.ring, n = ring.length;
    const inZone = ([x, y]) => { const [u, v] = F.uv(x, y); return u >= S.quayFrom && u <= S.quayTo && v >= S.quay - 35 && v <= S.quay + 60; };
    const zone = ring.map(inZone);
    // The run of the ring in the zone (one, wrapping round its start if need be).
    let start = -1;
    for (let i = 0; i < n; i++) if (zone[i] && !zone[(i - 1 + n) % n]) { start = i; break; }
    let len = 0;
    while (start >= 0 && len < n && zone[(start + len) % n]) len++;
    const runs = zone.reduce((k, z, i) => k + (z && !zone[(i - 1 + n) % n] ? 1 : 0), 0);
    if (start >= 0 && runs === 1) {
      const [ua] = F.uv(...ring[(start - 1 + n) % n]);
      const [pw, po] = S.platform;
      const quay = [[S.quayFrom, S.quay], [-pw, S.quay], [-pw, S.quay - po], [pw, S.quay - po], [pw, S.quay], [S.quayTo, S.quay]].map(([u, v]) => F.at(u, v).map(r1));
      // Same way round as the ring: the run comes in from the west end if the point before it lies west.
      if (ua > 0) quay.reverse();
      const out = [];
      for (let k = 0; k < n - len; k++) out.push(ring[(start + len + k) % n]);
      // `out` runs from just after the zone round to just before it; the quay closes the gap.
      out.push(...quay);
      const flatRing = out.flat();
      moat.w.p = signedArea(out) * signedArea(ring) > 0 ? flatRing : out.slice().reverse().flat();
      log(`[mini] 苏州站南广场: moat bank straightened, ${len} points replaced by the quay`);
    } else log(`[mini] 苏州站南广场: moat bank NOT straightened (runs ${runs})`);
  } else log('[mini] 苏州站南广场: no moat polygon in front of the square');
  // Other water in the cleared ground (ditches by the station) goes.
  const [c0, c1, c2, c3] = S.clear[0];
  const cleared = ([x, y]) => { const [u, v] = F.uv(x, y); return u >= c0 && u <= c1 && v >= Math.max(c2, S.quay) && v <= c3; };
  for (let i = waterPolys.length - 1; i >= 0; i--) {
    if (waterPolys[i] === moat?.w) continue;
    const r = unflat(waterPolys[i].p);
    if (r.every(cleared)) waterPolys.splice(i, 1);
  }

  // ----- clearing: what stood on the square's ground -----
  // Land the quay took (in front of it, now water) is cleared too.
  const gone = ([x, y]) => { const [u, v] = F.uv(x, y); return S.clear.some(([a, b, c, e]) => u >= a && u <= b && v >= c && v <= e); };
  const centre = (p) => { let x = 0, y = 0; for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; } return [(2 * x) / p.length, (2 * y) / p.length]; };
  const counts = {};
  const count = (k, m) => { counts[k] = (counts[k] ?? 0) + m; };
  // Records swapped out with the last (so only the last few change their place in the list: the town's houses,
  // trees and cars keep theirs, and with it how each is drawn).
  const dropRecords = (arr, stride, test, key) => {
    let m = 0;
    for (let i = arr.length - stride; i >= 0; i -= stride) {
      if (!test(arr.slice(i, i + stride))) continue;
      const last = arr.length - stride;
      if (i !== last) for (let k = 0; k < stride; k++) arr[i + k] = arr[last + k];
      arr.length = last;
      m++;
    }
    count(key, m);
  };
  const dropItems = (arr, test, key) => {
    let m = 0;
    for (let i = arr.length - 1; i >= 0; i--) {
      if (!test(arr[i])) continue;
      arr[i] = arr[arr.length - 1];
      arr.pop();
      m++;
    }
    count(key, m);
  };
  dropItems(d.buildings, (b) => gone(centre(b.p)), 'buildings');
  dropRecords(d.infill, 7, (h) => gone(h), 'houses');
  dropRecords(d.trees, 4, (t) => gone(t), 'trees');
  dropRecords(d.lamps, 3, (l) => gone(l), 'lamps');
  dropRecords(d.lanterns, 3, (l) => gone(l), 'lanterns');
  dropRecords(d.vehicles, 5, (v) => gone(v), 'vehicles');
  dropRecords(d.signs, 8, (s) => gone([(s[0] + s[2]) / 2, (s[1] + s[3]) / 2]), 'signs');
  dropRecords(d.amenities, 5, (a) => gone(a), 'fixtures');
  dropRecords(d.poles, 4, (p) => gone(p), 'poles');
  dropRecords(d.sites, 7, (s) => gone([(s[0] + s[2]) / 2, (s[1] + s[3]) / 2]), 'sites');
  dropRecords(d.streetWalls, 5, (w) => gone([(w[0] + w[2]) / 2, (w[1] + w[3]) / 2]), 'street walls');
  dropRecords(d.busStops, 6, (s) => gone(s), 'bus stops');
  dropItems(d.green, (g) => gone(centre(g.p)), 'green');
  dropItems(d.plazas, (g) => gone(centre(g.p)), 'plazas');
  dropItems(d.pois, (p) => gone([p.x, p.y]), 'pois');
  // Courtyard walls are numbered by run (yardCement): left alone unless some stand there.
  for (let i = 0; i + 3 < d.yardWalls.length; i += 4) if (gone([(d.yardWalls[i] + d.yardWalls[i + 2]) / 2, (d.yardWalls[i + 1] + d.yardWalls[i + 3]) / 2])) count('yard walls (kept!)', 1);
  // Roads: cut back to where they leave the cleared ground, pieces under 4 m dropped.
  // (The LATE_ROAD pieces at the end, ISSUES R88, are cleared apart and put back last, so a dropped road's place is
  // taken by the road that took it before they were made.)
  let cut = 0, dropped = 0;
  const lateRoads = d.roads.filter((r) => r[LATE_ROAD]);
  if (lateRoads.length) d.roads.splice(0, d.roads.length, ...d.roads.filter((r) => !r[LATE_ROAD]));
  for (const roads of [d.roads, lateRoads]) for (const box of S.clear) {
    for (let i = roads.length - 1; i >= 0; i--) {
      const r = roads[i];
      const pts = unflat(r.p);
      if (!pts.some(gone) && !pts.some((p, j) => j > 0 && crossesBox(F, pts[j - 1], p, box))) continue;
      const pieces = clipOutside(F, pts, box);
      const keep = pieces.filter((q) => q.length >= 2 && pathLength(q) >= 4);
      if (!keep.length) { roads[i] = roads[roads.length - 1]; roads.pop(); dropped++; continue; }
      if (keep.length === 1 && keep[0].length === pts.length && keep[0].every((q, k) => q[0] === pts[k][0] && q[1] === pts[k][1])) continue;
      r.p = keep[0].flat().map(r1);
      for (const q of keep.slice(1)) roads.push({ ...r, p: q.flat().map(r1) });
      cut++;
    }
  }
  d.roads.push(...lateRoads);
  count('roads cut back', cut);
  count('roads dropped', dropped);
  log(`[mini] 苏州站南广场: cleared ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')}`);

  // ----- the ground either side of the square: lawn under camphors (the satellite: grass and woods east of the east
  // walkway; the bus station west of the west one is left as lawn too) -----
  let planted = 0;
  for (const sd of [1, -1]) {
    // Out to the cleared ground's edge on each side.
    const edge = sd > 0 ? S.clear[0][1] : -S.clear[0][0];
    const LAWN = [[78, -2], [104, -2], [104, -30], [edge, -30], [edge, 108], [142, 108], [142, 62], [110, 62], [110, 12], [78, 12]];
    const ring = LAWN.map(([u, v]) => F.at(sd * u, v).map(r1));
    const r = sd > 0 ? ring : ring.slice().reverse();
    d.green.push({ p: (signedArea(r) > 0 ? r : r.slice().reverse()).flat(), k: 0 });
    const R = unflat(LAWN.map(([u, v]) => [sd * u, v]).flat());
    for (let u = 82; u <= 147; u += 8.5) {
      for (let v = -26; v <= 104; v += 8.5) {
        const ju = (hashish(u * 13 + v) - 0.5) * 3, jv = (hashish(u * 7 + v * 3) - 0.5) * 3;
        const pu = sd * (u + ju), pv = v + jv;
        // Clear of the lawn's edges by 3 m.
        if (!pointInRing([pu, pv], R) || [[3, 0], [-3, 0], [0, 3], [0, -3]].some(([a, b]) => !pointInRing([pu + a, pv + b], R))) continue;
        const [x, y] = F.at(pu, pv);
        d.trees.push(r1(x), r1(y), Math.round((0.9 + hashish(u + v * 5) * 0.25) * 100) / 100, 0);
        planted++;
      }
    }
  }
  count('lawn trees planted', planted);
  log(`[mini] 苏州站南广场: lawns either side, ${planted} camphors`);

  // ----- the landings and the ferry's round -----
  // 南广场码头 (the ferry's) in front of the east pavilion, the other boats' in front of the west one: a pontoon
  // 32 × 4 m out from the quay, reached by a gangway.
  const PONTOON = { len: 32, wid: 4, out: 8 };
  const landing = (u, name) => {
    const v0 = S.quay - PONTOON.out, v1 = v0 - PONTOON.wid;
    const [x, y] = F.at(u, (v0 + v1) / 2);
    const [gx0, gy0] = F.at(u, S.quay + 1), [gx1, gy1] = F.at(u, v0 - 0.5);
    return { n: name, x: r1(x), y: r1(y), a: round3(S.angle), l: PONTOON.len, w: PONTOON.wid, g: [r1(gx0), r1(gy0), r1(gx1), r1(gy1)] };
  };
  const east = landing(92, '南广场码头'), west = landing(-92, '');
  // 平门码头: east of the gate's platform out into the moat (photos 2024-2026: a pontoon of grey steel posts and
  // rails, steps down to it from the platform), along the wall in the gate's own frame.
  const G = frameOf(gx, gy, ga);
  let edge = 0;
  while (edge < 30 && !wet(...G.at(edge, 9))) edge += 0.5;
  const pu0 = edge + 3.5, pu1 = pu0 + 24, pw0 = 7, pw1 = 11;
  const [px, py] = G.at((pu0 + pu1) / 2, (pw0 + pw1) / 2);
  const [qx0, qy0] = G.at(edge - 2, 9), [qx1, qy1] = G.at(pu0 + 0.5, 9);
  const pingmen = { n: '平门码头', x: r1(px), y: r1(py), a: round3(ga), l: pu1 - pu0, w: pw1 - pw0, g: [r1(qx0), r1(qy0), r1(qx1), r1(qy1)] };
  log(`[mini] 平门码头: the gate platform's east edge ${edge} m along the wall, the pontoon ${pu0}..${pu1} m`);

  // The ferry goes round clockwise: from 南广场码头 east and round to come in to 平门码头 from the east, out from there
  // round to the north and east along the near bank back in to 南广场码头. Berths alongside each pontoon's water side.
  const BOAT_HALF_BEAM = 1.7;
  const berthA = F.at(92, S.quay - PONTOON.out - PONTOON.wid - BOAT_HALF_BEAM - 0.25);
  const berthB = G.at((pu0 + pu1) / 2, pw1 + BOAT_HALF_BEAM + 0.25);
  const [bu, bv] = F.uv(...berthB);
  const ctrl = {
    ab: [berthA, F.at(110, -57), F.at(118, -68), F.at(116, -83), F.at(100, bv), F.at(Math.max(bu + 30, 60), bv), berthB],
    ba: [berthB, F.at(bu - 10, bv + 3), F.at(bu - 14, bv + 13), F.at(bu - 8, -70), F.at(bu + 10, -60), F.at(60, S.quay - PONTOON.out - PONTOON.wid - BOAT_HALF_BEAM - 0.25), berthA],
  };
  const routes = Object.values(ctrl).map((c) => smooth(c, 1.5));
  // Every point of the round in the water, clear of the banks by half the boat's beam and more.
  for (const [k, route] of Object.entries(routes)) {
    let worst = Infinity;
    for (const [x, y] of route) {
      if (!wet(x, y)) { worst = -1; break; }
      for (let r = 0.5; r < 8; r += 0.5) {
        let dry = false;
        for (let a = 0; a < 12 && !dry; a++) dry = !wet(x + Math.cos((a * Math.PI) / 6) * r, y + Math.sin((a * Math.PI) / 6) * r);
        if (dry) { worst = Math.min(worst, r); break; }
      }
    }
    log(`[mini] ferry route ${k === '0' ? '南广场→平门' : '平门→南广场'}: ${Math.round(pathLength(route))} m, nearest bank ${worst === -1 ? 'ON LAND' : worst === Infinity ? '8+' : worst} m`);
  }

  d.pois.push({ n: nameIdx(names, '苏州站南广场'), x: F.ox, y: F.oy, k: 'attraction' });
  d.pois.push({ n: nameIdx(names, '南广场码头'), x: east.x, y: east.y, k: 'ferry_terminal' });
  d.pois.push({ n: nameIdx(names, '平门码头'), x: pingmen.x, y: pingmen.y, k: 'ferry_terminal' });

  return {
    o: [F.ox, F.oy],
    a: round3(S.angle),
    quay: S.quay,
    platform: S.platform,
    docks: [east, pingmen, west],
    routes: routes.map((r) => r.flat().map(r1)),
  };
}

const round3 = (v) => Math.round(v * 1000) / 1000;
const hashish = (n) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
const nameIdx = (names, s) => { let i = names.indexOf(s); if (i < 0) { i = names.length; names.push(s); } return i; };
const pathLength = (pts) => { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; };

/** A Catmull-Rom curve through the points (the ends held), resampled every `step` metres. */
function smooth(ctrl, step) {
  const P = [ctrl[0], ...ctrl, ctrl[ctrl.length - 1]];
  const dense = [];
  for (let i = 1; i < P.length - 2; i++) {
    const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    for (let k = 0; k < 20; k++) {
      const t = k / 20, t2 = t * t, t3 = t2 * t;
      dense.push([0, 1].map((j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  dense.push(ctrl[ctrl.length - 1]);
  const out = [dense[0]];
  let acc = 0;
  for (let i = 1; i < dense.length; i++) {
    acc += Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]);
    if (acc >= step || i === dense.length - 1) { out.push(dense[i]); acc = 0; }
  }
  return out;
}

/** Does segment a-b pass through the box [u0, u1, v0, v1] of frame F? */
function crossesBox(F, a, b, box) {
  const [u0, u1, v0, v1] = box;
  const [au, av] = F.uv(...a), [bu, bv] = F.uv(...b);
  let t0 = 0, t1 = 1;
  const du = bu - au, dv = bv - av;
  for (const [p, q] of [[-du, au - u0], [du, u1 - au], [-dv, av - v0], [dv, v1 - av]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
    if (t0 > t1) return false;
  }
  return true;
}

/** The pieces of a polyline outside the box [u0, u1, v0, v1] of frame F. */
function clipOutside(F, pts, box) {
  const [u0, u1, v0, v1] = box;
  const inside = (u, v) => u > u0 && u < u1 && v > v0 && v < v1;
  const pieces = [];
  let cur = [];
  for (let i = 0; i < pts.length; i++) {
    const [u, v] = F.uv(...pts[i]);
    if (i > 0) {
      const [au, av] = F.uv(...pts[i - 1]);
      // Where the segment enters and leaves the box.
      let t0 = 0, t1 = 1, hit = true;
      const du = u - au, dv = v - av;
      for (const [p, q] of [[-du, au - u0], [du, u1 - au], [-dv, av - v0], [dv, v1 - av]]) {
        if (p === 0) { if (q < 0) hit = false; continue; }
        const r = q / p;
        if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
      }
      if (hit && t0 < t1) {
        const P = (t) => [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
        if (t0 > 0) cur.push(P(t0));
        if (cur.length) pieces.push(cur);
        cur = t1 < 1 ? [P(t1)] : [];
      }
    }
    if (!inside(u, v)) cur.push(pts[i]);
  }
  if (cur.length) pieces.push(cur);
  return pieces;
}
