// 扫街补的街头元素 (B115): SWEEP_FINDS and the tables' fixture rows.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: kept, keyOf, warp, wet, street, frontage, yardWalls, yardCement, MOUTH_YARDS, frontageRows, onCarriageway,
//   solid, outBuildings, outHouses, boxRing, fillTest, crossesWalls, frontageFixtures, finds, FIND_STRIDE, sites,
//   gardenWalls, gardenGates, lap, log, R9, poles, ringCentre, fronts, nameOf, scenicGround, estateFix, tableLampAt,
//   RUN_SKIPS, MOUTH_YARD_FRAME, addGreen, rockeries, dutyCars, Raster, gridBounds, fixRings, waterPolys, green,
//   plazas, civicSites, bounds, inTownNew, estateGround, soFar.onFillAt, soFar.hedgeBack, soFar.yardTrees
// Changes (what it changes itself; not what it hands to a function, nor a list's members): street, frontage,
//   yardWalls, yardCement, onFillAt, finds, sites, gardenWalls, gardenGates, R9, poles, hedgeBack, estateFix,
//   tableLampAt, rockeries, dutyCars, yardTrees, green (by addGreen)
// Gives: —
import { TREE, TREE_STRIDE, VEHICLE } from '../lib/streetscape.mjs';
import { WALL_COLOR } from '../lib/streetProfiles.mjs';
import { frontOf } from '../lib/roadStandard.mjs';
import { awayFromOtherHalf, boxesApart, closestOnSegment, farFromSeg, flatBox, hash01, pointInRing, r1, ringBox, ringsOverlap, signedArea, SKIP_PAD, unflat } from '../lib/geometry.mjs';
import { FIXTURE_FINDS as FRONTAGE_FIXTURE_FINDS, rowCover } from '../lib/frontageTable.mjs';
import { KERB_RAIL_OFF, SWEEP_FINDS as LISTED_FINDS } from './data/sweepFinds.mjs';

export function sweepFinds(soFar) {
  const { kept, keyOf, warp, wet, street, frontage, yardWalls, yardCement, MOUTH_YARDS, frontageRows, onCarriageway,
    solid, outBuildings, outHouses, boxRing, fillTest, crossesWalls, frontageFixtures, finds, FIND_STRIDE, sites,
    gardenWalls, gardenGates, lap, log, R9, poles, ringCentre, fronts, nameOf, scenicGround, estateFix, tableLampAt,
    RUN_SKIPS, MOUTH_YARD_FRAME, addGreen, rockeries, dutyCars, Raster, gridBounds, fixRings, waterPolys, green,
    plazas, civicSites, bounds, inTownNew, estateGround } = soFar;
  // (The listed finds, scripts/gen/data/sweepFinds.mjs, and the 现实表's fixture rows added below.)
  const SWEEP_FINDS = [...LISTED_FINDS];
  // (The garden walls laid before the finds: the gardens' outlines, the scenic gates' walls. A 现实表 row's wall drops
  // what of them it stands on, B246.)
  const outlineWalls = gardenWalls.length;
  // (ground: a 现实表 fixture row's, where its street's nearest way at the point is a sunken one (乐桥's cutting, u) the
  // nearest way on the ground of any street, as frontage-check's fixture rows read it: 干将东路 28's booth, by 人民路,
  // went to 干将东路's ground piece 48 m off and the check, on the cutting, found none, r9.)
  const sunkenNearest = (name, x, y) => {
    let b = null;
    for (const r of kept) { if (keyOf(r) !== name) continue; for (let j = 0; j + 3 < r.p.length; j += 2) { const d = closestOnSegment(x, y, ...r.p.slice(j, j + 4))[2]; if (!b || d < b.d) b = { d, r }; } }
    return !!b?.r.u;
  };
  const nearOn = (name, x, y, ground = false) => {
    let best = null;
    const any = ground && sunkenNearest(name, x, y);
    for (const r of kept) {
      if (any ? r.u || r.k > 3 || r.b || r.mp : keyOf(r) !== name || r.u) continue;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4);
        const [px, py, d] = closestOnSegment(x, y, ax, ay, bx, by);
        if (best && d >= best.d) continue;
        const L = Math.hypot(bx - ax, by - ay) || 1;
        best = { x: px, y: py, d, ux: (bx - ax) / L, uy: (by - ay) / L, half: r.w / 2, reach: r.w / 2 + frontOf(r), r };
      }
    }
    return best;
  };
  /**
   * The line from real p0 to p1 set on its street at `at`, the street to the right of a→b; or null. `outer`: a 现实表
   * row's, on its half's outer side where the street has two (geometry.mjs awayFromOtherHalf, as tableFrameAt and
   * frontage-check's frameAt): the row's point, 14 m off the real middle line in 干将河, lands on its own half's
   * centre line on the compact map, and the side it fell on was a toss; 干将西路's signal masts and guide posts stood
   * by the river and frontage-check, looking on the outer side, found none (T47).
   */
  const lineOn = (street, p0, p1, at, off, len, outer = false) => {
    const [x0, y0] = warp(...p0), [x1, y1] = p1 ? warp(...p1) : [x0, y0];
    const M = nearOn(street, (x0 + x1) / 2, (y0 + y1) / 2, outer);
    if (!M) return null;
    let side = Math.sign(((x0 + x1) / 2 - M.x) * -M.uy + ((y0 + y1) / 2 - M.y) * M.ux) || 1;
    if (outer && keyOf(M.r) === street) { const [fx, fy] = awayFromOtherHalf(kept.filter((q) => keyOf(q) === street), M.r, M.x, M.y, M.ux * side, M.uy * side); if ((fx * M.ux + fy * M.uy) * side < 0) side = -side; }
    const put = (x, y) => {
      if (at === 'free') return [x, y];
      const R = nearOn(street, x, y, outer), nx = -R.uy * side, ny = R.ux * side;
      // (kerb: far enough in that a 0.35 m footprint keeps off the carriageway's 0.15 m margin, B116.)
      let o = at === 'kerb' ? R.half + 0.75 : at === 'road' ? R.half - 1.4 : R.reach + 0.3;
      if (at === 'water') { o = R.half + 0.5; while (o < 45 && !wet.get(R.x + nx * o, R.y + ny * o)) o += 0.25; }
      o += off;
      return [R.x + nx * o, R.y + ny * o];
    };
    let a = put(x0, y0), b = put(x1, y1);
    if (len) {
      const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / d, uy = (b[1] - a[1]) / d;
      a = [cx - ux * len / 2, cy - uy * len / 2]; b = [cx + ux * len / 2, cy + uy * len / 2];
    }
    if (p1 && ((M.x - a[0]) * (b[1] - a[1]) - (M.y - a[1]) * (b[0] - a[0])) < 0) [a, b] = [b, a];
    return { a, b, M };
  };
  /** Takes out what stands within `pad` of the segment: parked vehicles, and street walls (a hoarding or wall replaces them). */
  const clearAlong = (a, b, pad, walls) => {
    const near = (x, y) => closestOnSegment(x, y, a[0], a[1], b[0], b[1])[2] < pad;
    const keep = [];
    for (let i = 0; i + 4 < street.vehicles.length; i += 5) if (!near(street.vehicles[i], street.vehicles[i + 1])) keep.push(...street.vehicles.slice(i, i + 5));
    street.vehicles = keep;
    if (walls) {
      const out = [];
      for (let i = 0; i + 4 < frontage.walls.length; i += 5) {
        const w = frontage.walls.slice(i, i + 5);
        if (!near((w[0] + w[2]) / 2, (w[1] + w[3]) / 2)) out.push(...w);
      }
      frontage.walls = out;
      // (And an estate's low yard wall on the same line, B117: 西美巷's lattice-windowed wall replaces it.)
      // (The bare cement runs are listed by run number: the ones after a run taken out move down one. B3 fourth
      // re-sweep: they pointed at the wrong runs once a later find cleared an earlier wall.)
      for (let i = yardWalls.length - 4; i >= 0; i -= 4) {
        if (!near((yardWalls[i] + yardWalls[i + 2]) / 2, (yardWalls[i + 1] + yardWalls[i + 3]) / 2)) continue;
        yardWalls.splice(i, 4);
        const run = i / 4;
        for (let k = yardCement.length - 1; k >= 0; k--) { if (yardCement[k] === run) yardCement.splice(k, 1); else if (yardCement[k] > run) yardCement[k]--; }
      }
    }
  };
  /** The pieces of a→b clear of the other roads that cross it (a lane into the lot behind a hoarding keeps its mouth). */
  // (wide: off the other streets' pavements too, not only 1 m past their carriageways — a 现实表 row's hoarding had
  // reached a junction's rounded fill at 桃花坞大街 by 廖家巷, B3 11-10.)
  const mouthRings = [...MOUTH_YARDS].map((pl) => unflat(pl.p));
  // (A 现实表 row's own table's lane mouths and junctions on its side: its wall stops at them, though not at the next
  // table's yard (mouths, below). Each row lies in its own frame, and where the compact map squeezes a mouth to 3 m
  // the frame of the wall row before it carried the wall 2 m into it: 无名34 东15's side gate onto 临顿路, B147.)
  const rowMouths = (street, row) => frontageRows.filter((q) => q !== row && q.road === street && q.r.侧 === row.r.侧 && (q.r.类 === '巷口' || q.r.类 === '路口') && q.u1 - q.u0 > 1)
    .map((q) => [q.F.at(q.u0 + 0.3, q.F.w0 - 3), q.F.at(q.u1 - 0.3, q.F.w0 - 3), q.F.at(q.u1 - 0.3, q.F.w0 + 6), q.F.at(q.u0 + 0.3, q.F.w0 + 6)]);
  const openings = (street, a, b, wide = false, mouths = false, tight = false, own = null) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), out = [];
    // (A 现实表 row's wall kept 1.5 m off another street's pavement (wide) and left under half its length — a short row
    // the compact map squeezes against a lane's mouth — keeps clear of that pavement only, as frontage-check reads the
    // row: 颜家巷 北19's lattice wall by 碧凤坊一弄, E5.)
    if (wide && !tight) {
      const runs = openings(street, a, b, true, mouths, 'probe', own), kept = runs.reduce((n, [p, q]) => n + Math.hypot(q[0] - p[0], q[1] - p[1]), 0);
      if (kept < 0.5 * len) { const t = openings(street, a, b, true, mouths, true, own), kt = t.reduce((n, [p, q]) => n + Math.hypot(q[0] - p[0], q[1] - p[1]), 0); return kt > kept ? t : runs; }
      return runs;
    }
    if (len < 0.5) return out;
    const others = kept.filter((r) => keyOf(r) !== street && !r.u && !r.b && r.k <= 3);
    // (And off every carriageway, its own street's too where the street bends away from the line: 元和路's railed
    // wall cut across its corner, B118.)
    // (A garden wall, mouths: nor across a 现实表 lane mouth's or junction's yard, MOUTH_YARDS: 韩衙庄 北14's drive into
    // the estate had the garden walls either side meet in the middle of it, B3 spot-check 11-10 evening. Not the low
    // walls and hoardings: the next table's yard at a corner overlaps their rows' ends and took whole rows away.)
    const blocked = (x, y) => onCarriageway([x - 0.15, y - 0.15, x + 0.15, y - 0.15, x + 0.15, y + 0.15, x - 0.15, y + 0.15])
      || (mouths && (Array.isArray(mouths) ? mouths : mouthRings).some((R) => pointInRing([x, y], R)))
      || (own && own.some((R) => pointInRing([x, y], R)))
      || others.some((r) => { const pad = tight === true ? Math.max(0.3, frontOf(r) - 0.1) : wide ? frontOf(r) + 1.5 : 1; for (let j = 0; j + 3 < r.p.length; j += 2) if (closestOnSegment(x, y, ...r.p.slice(j, j + 4))[2] < r.w / 2 + pad) return true; return false; });
    let from = null;
    // (Tight, every quarter metre and down to half a metre: the stub left by a cross street's mouth carries on the
    // wall that turns the corner along that street, 颜家巷 北19's 0.7 m after 碧凤坊一弄's pavement, E5.)
    const step = tight === true ? 0.25 : 0.5, least = tight === true ? 0.5 : 1.5;
    for (let t = 0; t <= len + 1e-6; t += step) {
      const f = Math.min(t, len) / len, x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
      if (blocked(x, y)) { if (from && t - step - from.t > least) out.push([from.p, [a[0] + (b[0] - a[0]) * (t - step) / len, a[1] + (b[1] - a[1]) * (t - step) / len]]); from = null; }
      else if (!from) from = { t, p: [x, y] };
    }
    if (from && len - from.t > least) out.push([from.p, b]);
    return out;
  };
  /** How far to move the line a→b (street to its right) away from the street onto the nearest house front behind it, or null. */
  const toWall = (a, b, ux, uy) => {
    const nx = -uy, ny = ux, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    const hit = (d) => solid.get(mx + nx * d, my + ny * d);
    let shift = null;
    // (The raster is padded 0.2 m and 0.5 m a cell: refine to 5 cm on the house's own outline.)
    if (hit(0)) { for (let d = 0; d > -6; d -= 0.25) if (!hit(d)) { shift = d; break; } }
    else for (let d = 0.25; d < 12; d += 0.25) if (hit(d)) { shift = d - 0.5; break; }
    if (shift === null) return null;
    const inside = (d) => outBuildings.some((q) => !q.gone && pointInRing([mx + nx * d, my + ny * d], unflat(q.p)));
    let d = shift;
    while (d < shift + 1.5 && !inside(d + 0.05)) d += 0.05;
    return d - 0.03;
  };
  /**
   * The fixtures' footprints, [x0, x1, z0, z1] in their own frame (+z the way they face, x across it): each kind's
   * `solid` in amenities.ts. (B118: only the spot itself was tested, 0.35 m about it, so 因果巷's row of public
   * bikes, eight bikes and a kiosk 8 m long, stood on the pavement by its middle and reached across the lane.)
   */
  const FOOT = {
    9: [-0.1, 0.1, -0.53, 0.53], 19: [-0.53, 0.53, -0.24, 0.24], 23: [-0.06, 0.06, -0.06, 0.06], 35: [-0.15, 0.15, -0.15, 0.15],
    36: [-0.06, 0.06, -0.06, 0.06], 37: [-0.24, 0.24, -0.24, 0.24], 38: [-0.07, 0.07, -0.07, 0.07], 39: [-0.05, 0.05, -0.05, 0.05],
    40: [-0.45, 1.55, -0.45, 0.45], 41: [-0.05, 0.05, -0.05, 0.05], 42: [-0.75, 0.75, -0.21, 0.21], 43: [-1.0, 1.0, -0.05, 0.05],
    44: [-1.48, 1.48, -1.48, 1.48], 45: [-0.26, 0.26, -0.2, 0.2], 46: [-0.23, 0.23, -0.23, 0.23], 47: [-1.3, 1.3, -0.1, 0.1],
    48: [-0.4, 0.4, -0.4, 0.4], 49: [-0.1, 0.1, -0.1, 0.1], 50: [-0.6, 0.6, -0.05, 0.05], 51: [-0.92, 0.92, -0.72, 0.72],
    52: [-0.42, 0.42, -0.42, 0.42], 53: [-2.28, 2.0, -0.15, 0.15], 54: [-0.95, 0.95, -0.06, 0.06], 55: [-0.3, 0.3, -0.2, 0.2],
    56: [-0.95, 0.95, -0.3, 0.3], 57: [-1.0, 1.95, -0.36, 0.36], 58: [-0.5, 0.5, -0.5, 0.5], 59: [-0.78, 0.78, -0.42, 0.42],
    60: [-0.05, 0.05, -0.05, 0.05], 32: [-0.62, 0.62, -0.62, 0.62], 61: [-1.0, 1.0, -0.04, 0.04],
    62: [-1.0, 1.0, -0.05, 0.05], 63: [-1.0, 1.0, -0.05, 0.05], 15: [-0.11, 0.11, -0.11, 0.11],
    18: [-0.15, 0.15, -0.15, 0.15], 21: [-0.45, 0.45, -0.08, 0.08], 27: [-0.15, 0.15, -0.15, 0.15],
  };
  /** Whether a ring overlaps a building or a house, by their outlines (the 0.5 m raster, padded, shut 因果巷's dock out of a 3 m forecourt, B119). */
  const onBuilding = (ring) => {
    const bboxOf = (p) => [Math.min(...p.filter((_, i) => i % 2 === 0)), Math.min(...p.filter((_, i) => i % 2)), Math.max(...p.filter((_, i) => i % 2 === 0)), Math.max(...p.filter((_, i) => i % 2))];
    const R = unflat(ring), [x0, y0, x1, y1] = bboxOf(ring);
    const meets = (Q) => Q.some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, Q));
    for (const b of outBuildings) { if (b.gone) continue; const [bx0, by0, bx1, by1] = bboxOf(b.p); if (bx1 >= x0 && bx0 <= x1 && by1 >= y0 && by0 <= y1 && meets(unflat(b.p))) return true; }
    for (const [cx, cy, ang, hl, hw] of outHouses) if (Math.abs(cx - (x0 + x1) / 2) < 30 && Math.abs(cy - (y0 + y1) / 2) < 30 && meets(unflat(boxRing(cx, cy, ang, hl, hw)))) return true;
    return false;
  };
  /** A dock of n bikes: the rail along local z, the bikes across it to +x, the kiosk past its +z end. */
  const dockFoot = (n) => [-0.65, 1.2, -n * 0.4 - 0.1, n * 0.4 + 0.95];
  /** The docks put so far (r9: none on another): street, the row's point, spot, footprint ring, locks, index in estateFix. */
  const docksPut = [];
  /** The footprint [x0, x1, z0, z1] of a fixture at (x, y) facing `face`, as a map ring. */
  const ringOf = (x, y, face, [x0, x1, z0, z1]) => {
    const fx = Math.cos(face), fy = Math.sin(face);
    return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].flatMap(([p, q]) => [x - fy * p + fx * q, y + fx * p + fy * q]);
  };
  /** Whether a footprint is off the carriageways and out of the mouths of the other streets, all round (R52's rule, B116, B118). */
  // The asphalt under the junctions (junctionFills.ts, as lib/junctionFillRings.mjs lays it): a fixture keeps off
  // where it shows — not under a pavement nor by a narrow lane's walls, where something else is drawn on top — as the
  // signal masts do (R67); 西北街's 人民路 corner and an unnamed lane's cabinet stood on it, invariants.mjs 压路口补底, R68.
  const { fillRings, onFill } = fillTest();
  // (The 现实表's single fixtures, fitStrict: off the fill as the game draws it, fillTest's strict reading with the green
  // verges; one with nowhere strict within reach as before, logged, so no row loses its thing. B156 r8.)
  const strictOnFill = fillTest(true, true).onFill, onFillLoose = onFill;
  let fitStrict = false, strictFallbacks = [];
  /** The pieces of a run [a, b] off the junctions' fill (0.25 m steps; pieces under 0.5 m dropped). */
  const offFill = (a, b) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 0.25)), out = [];
    let start = null;
    for (let i = 0; i <= n; i++) {
      const p = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n], ok = !onFill(p[0], p[1]);
      if (ok && !start) start = p;
      if (start && (!ok || i === n)) { const end = ok ? p : [a[0] + ((b[0] - a[0]) * (i - 1)) / n, a[1] + ((b[1] - a[1]) * (i - 1)) / n]; if (Math.hypot(end[0] - start[0], end[1] - start[1]) >= 0.5) out.push([start, end]); start = null; }
    }
    return out;
  };
  /** Points round a rectangular ring grown `pad` m each way, every 0.1 m, and its middle. */
  const outline = (ring, pad) => {
    const u = [ring[2] - ring[0], ring[3] - ring[1]], v = [ring[6] - ring[0], ring[7] - ring[1]], lu = Math.hypot(...u) || 1, lv = Math.hypot(...v) || 1;
    const du = [(u[0] / lu) * pad, (u[1] / lu) * pad], dv = [(v[0] / lv) * pad, (v[1] / lv) * pad];
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b], i) => [ring[2 * i] + a * du[0] + b * dv[0], ring[2 * i + 1] + a * du[1] + b * dv[1]]);
    const pts = [[(ring[0] + ring[4]) / 2, (ring[1] + ring[5]) / 2]];
    for (let i = 0; i < 4; i++) { const p = c[i], q = c[(i + 1) % 4], k = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.1)); for (let t = 0; t < k; t++) pts.push([p[0] + ((q[0] - p[0]) * t) / k, p[1] + ((q[1] - p[1]) * t) / k]); }
    return pts;
  };
  soFar.onFillAt = strictOnFill;
  const fits = (ring, street) => {
    const onFill = fitStrict ? strictOnFill : onFillLoose;
    if (onCarriageway(ring)) return false;
    // (Its whole outline 0.1 m out, every 0.1 m, and its middle: the fill's edge cuts a corner off between two of the
    // footprint's corners, as invariants.mjs samples the collider — 大成坊's tall lamp by 观前街 and an unnamed lane's
    // cabinet stood on it with all four corners clear, R68.)
    {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < ring.length; i += 2) { x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); y0 = Math.min(y0, ring[i + 1]); y1 = Math.max(y1, ring[i + 1]); }
      const near = fillRings.filter((f) => f.x1 >= x0 - 0.2 && f.x0 <= x1 + 0.2 && f.y1 >= y0 - 0.2 && f.y0 <= y1 + 0.2);
      if (near.length && outline(ring, 0.1).some(([x, y]) => onFill(x, y, near))) return false;
    }
    const pts = [];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, L = Math.hypot(ring[2 * j] - ring[2 * i], ring[2 * j + 1] - ring[2 * i + 1]), k = Math.max(1, Math.ceil(L / 0.5));
      for (let t = 0; t < k; t++) pts.push([ring[2 * i] + ((ring[2 * j] - ring[2 * i]) * t) / k, ring[2 * i + 1] + ((ring[2 * j + 1] - ring[2 * i + 1]) * t) / k]);
    }
    // (A way, or a piece of one, further off than the test reaches is skipped by its box, T69.)
    const pb = ringBox(pts);
    const res = !kept.some((q) => keyOf(q) !== street && q.k <= 3 && !q.u && !q.b && (() => {
      const p = q.p, R = q.w / 2 + 0.6 + SKIP_PAD;
      if (boxesApart(flatBox(p), pb, R)) return false;
      return pts.some(([x, y]) => { for (let j = 0; j + 3 < p.length; j += 2) { if (farFromSeg(x, y, p[j], p[j + 1], p[j + 2], p[j + 3], R)) continue; if (closestOnSegment(x, y, p[j], p[j + 1], p[j + 2], p[j + 3])[2] < q.w / 2 + 0.6) return true; } return false; });
    })());
    return res;
  };
  /**
   * The nearest spot to (x, y) where the footprint fits: back from the street (out, up to `push` m, clear of the houses)
   * and along it (ux, uy, up to `slide` m either way, by half metres); or null. `behind`: off the pavement, clear of
   * the houses and walls wherever it is.
   */
  // (room, a 现实表 fixture row's street at the spot, M of lineOn: first where it leaves 0.6 m of pavement on its house
  // side or its kerb side, toward the kerb too (d down to -1 m); else as before, logged. 园林路's and an unnamed lane's
  // tall lamps stood mid-pavement with 0.5 m either side, fixtures-block-pavements, B156 r8.)
  const ROOM_BESIDE = 0.6;
  let roomFallbacks = 0;
  const leavesRoom = (ring, out, M) => {
    const lat = [0, 2, 4, 6].map((k) => (ring[k] - M.x) * out[0] + (ring[k + 1] - M.y) * out[1]), inner = Math.min(...lat), outer = Math.max(...lat);
    if (inner - M.half >= ROOM_BESIDE - 1e-6) return true;
    if (M.reach - outer < ROOM_BESIDE - 1e-6) return false;
    const shifted = ring.map((v, k) => v + out[k % 2] * ROOM_BESIDE);
    return !solid.hits([shifted], 0) && !onBuilding(shifted);
  };
  const placeFree = (x, y, face, foot, out, ux, uy, street, push = 1.5, slide = 6, behind = false, room = null) => {
    if (room && !behind) {
      // (Within 3 m along: 落瓜桥下塘 西36's cabinet went 5.5 m for its room and the check found none, gen 1.)
      for (let s = 0; s <= Math.min(slide, 3) + 1e-6; s += 0.5) {
        for (const sg of s ? [s, -s] : [0]) {
          for (let d = -1; d <= push + 1e-6; d += 0.1) {
            const px = x + ux * sg + out[0] * d, py = y + uy * sg + out[1] * d, ring = ringOf(px, py, face, foot);
            if (fits(ring, street) && (Math.abs(d) < 1e-6 || !solid.hits([ring], 0)) && leavesRoom(ring, out, room)) return [px, py];
          }
        }
      }
      roomFallbacks++;
    }
    for (let s = 0; s <= slide + 1e-6; s += 0.5) {
      for (const sg of s ? [s, -s] : [0]) {
        for (let d = 0; d <= push + 1e-6; d += 0.1) {
          const px = x + ux * sg + out[0] * d, py = y + uy * sg + out[1] * d, ring = ringOf(px, py, face, foot);
          if (fits(ring, street) && (behind ? !onBuilding(ring) && !crossesWalls(ring) : d === 0 || !solid.hits([ring], 0))) return [px, py];
        }
      }
    }
    return null;
  };
  const KIND = { art: 0, hoard: 1, ad: 2, stall: 3, banner: 4, railwall: 5, archway: 6, balustrade: 7, wallart: 8, cases: 9, gantry: 10, pennants: 11, corridor: 12, signArm: 13, lowwall: 14, booth: 15, mesh: 17, loader: 18, ivy: 19, doorHood: 20,
    // (B3 fifth re-sweep) tall lamps, a shed's asbestos roof, rubble, a tarped table, what hangs on a house front.
    mastLamp: 21, sheetRoof: 22, rubble: 23, tarpTable: 24, wallBits: 25, poleKit: 27 };
  // [amenity kind, spacing (0: one)]
  const FIX = {
    cones: [35, 1.4], posts: [36, 1.2], balls: [37, 1.6], bollards: [38, 1.5], water: [42, 1.6], crowd: [43, 2.1],
    mirror: [39, 0], mast: [40, 0], psign: [41, 0], canopy: [44, 0], poster: [9, 0], cabinet: [19, 0],
    // (B116) the first ten cells again.
    aboard: [45, 0], umbrella: [46, 0], umbrellas: [46, 3.2], flags: [47, 0], tubs: [48, 6], polePoster: [49, 0], chevron: [50, 0],
    kiosk: [51, 0], barrel: [52, 0], boom: [53, 0], notice: [54, 0], blocks: [55, 4], rack: [56, 0], blueBins: [57, 0],
    stoneTable: [58, 0], foodCart: [59, 0], triangle: [60, 0], sign: [23, 0], dock: [25, 0],
    // (Sweep-plan 第 7 步: the 现实表's 消防栓, 指路牌 and 路灯 rows.)
    hydrant: [18, 0], guide: [21, 0], tallLamp: [27, 0],
    // (B127) brown timber planter boxes (G15's 带城桥路 kind) one after another, a shrub in each: 桃花坞大街.
    woodBoxes: [32, 3.0],
    // (B118: the red-and-white and black-and-white posts, n 1 and 2, had no entry here and were never put down.)
    posts2: [38, 1.5],
    // (B128) the low kerb railing, 2 m panels with a metre's gap between for people and bikes (r12 全景 2019-04): 园林路.
    kerbRail: [61, 3.0],
    // (B132) the white pedestrian railing along a kerb (大营弄) and the dark green steel one (桃花桥路), 2 m panels.
    whiteRail: [62, 2.1], greenRail: [63, 2.1],
    // (B3 third re-sweep) the black 仿古 lamp with a square lantern, the moat walk's garden lamp (B71): 廖家巷 by the
    // compound's grass (全景 2017-05 #3, 2019-04 #4).
    gardenLamp: [15, 0],
  };
  const CAR = { truck: 3, van: 4, container: 5, lorry: 6, crane: 7 };
  const tally = {}, scape = street, gaveWay = [];
  // The 现实表 rows' trees, hedges and low walls (B3 11-07): one in each 树, 绿篱 or 矮墙 row that has none of its own by
  // then (opts.row), as frontage-check looks for them: a camphor 2.5 m in from the pavement's back at the row's middle,
  // a hedge or a low wall along the row just behind it.
  for (const row of frontageRows) {
    const { r, road, axis, side, realPoint } = row, t0 = +r.x从, t1 = +r.x到, tm = (t0 + t1) / 2;
    if (r.类 === '树') SWEEP_FINDS.push(['tree', road, realPoint(axis, side, tm), null, { at: 'back', off: 2.5, n: 14, row }]);
    if (r.类 === '绿篱') SWEEP_FINDS.push(['hedge', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: 0.3, row }]);
    // (A row the compact map squeezes under 1.8 m gets a wall that long, the shortest run a wall is put down in.)
    // (Its colour and height as the 说明 has them, B152: a temple's yellow wall (城隍庙 on 无名5, 报恩寺 on 人民路) in
    // the temple yellow, 狮子林's 5 m white wall 5 m high; else white, 1.3 m.)
    if (r.类 === '矮墙') {
      const hm = /约\s*(\d+(?:\.\d+)?)\s*m\s*高|高约\s*(\d+(?:\.\d+)?)\s*m/.exec(r.说明), hv = hm ? +(hm[1] ?? hm[2]) : 0;
      const yellow = /黄(粉)?墙|黄色.{0,2}墙/.test(r.说明);
      SWEEP_FINDS.push(['lowwall', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: row.u1 - row.u0 < 1.8 ? 0 : 0.6, row, ...(row.u1 - row.u0 < 1.8 ? { len: 1.8 } : {}), ...(hv >= 1.5 && hv <= 5.5 ? { h: hv } : {}), ...(yellow ? { n: 1 } : {}) }]);
    }
    // (A 楼 row walled at the pavement with its house 2 m or more behind: the wall, as high as the 说明 has it, else
    // 2.2 m; frontage-check looks for it. 乔司空巷's block wall, D5 spot-check 11-10.)
    if (r.类 === '楼' && r.沿街 === '围墙' && row.back >= 2) {
      const hm = /(\d+(?:\.\d+)?)\s*m高/.exec(r.说明);
      // (n 3: pink brick piers and black iron railings over a grey brick base, shrubs behind, as 乐群社会堂's on 宫巷
      // (E6 宫巷 17「粉色砖柱铁栏杆围墙」, church_2019_front_h79, B245): drawn by gongxiang.ts, its gate at the porch.)
      const pinkRail = /粉色砖柱[^，；。]*铁栏杆/.test(r.说明);
      SWEEP_FINDS.push(['lowwall', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: 0.3, row: { ...row, back: row.back - 0.5 }, h: pinkRail ? 1.9 : hm ? Math.min(3.5, +hm[1]) : 2.2, ...(pinkRail ? { n: 3 } : {}) }]);
    }
    // (B3 现实表 11-08, sweep-plan 第 5 步: a white wall with lattice windows, a plain hoarding (blue where the 说明 says
    // so, else green), along the row at the pavement's back.)
    if (r.类 === '漏窗墙') SWEEP_FINDS.push(['wall', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: 0.3, row }]);
    // (A garden wall with a moon gate in its middle, as frontage-check looks for one: 骆驼桥浜 14, 狮林寺巷 22 and 传芳巷 15
    // had no way from the table into the game, B148.)
    if (r.类 === '月洞门墙') SWEEP_FINDS.push(['moon', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: 0.3, row }]);
    if (r.类 === '围挡') SWEEP_FINDS.push(['hoard', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: 0.3, n: /蓝/.test(r.说明) && !/绿/.test(r.说明) ? 1 : 0, row }]);
  }
  // The tables' fixture rows (sweep-plan 第 7 步): each its thing at the kerb on its side, as a hand-written find would
  // be (FIXTURE_FINDS); a bus stop the game lays out itself (frontage-check looks for it).
  for (const { r, road, axis, side, realPoint } of frontageFixtures) {
    const spec = FRONTAGE_FIXTURE_FINDS[r.类];
    if (!spec) continue;
    const [what, o] = spec, t = (+r.x从 + +r.x到) / 2;
    const p1 = o.len ? realPoint(axis, side, t + o.len) : null;
    SWEEP_FINDS.push([what, road, realPoint(axis, side, t), p1, { at: 'kerb', fixture: r.line, ...o }]);
  }
  /** Whether a 现实表 row has its tree, hedge or low wall already (frontage-check's look-up). */
  const rowHas = (row, what) => {
    const { F, u0, u1 } = row, w1 = (row.back ?? 6) + 6, TOL = 1.5;
    const inBand = (x, y) => { const [u, w] = F.uw(x, y); return u >= u0 - TOL && u <= u1 + TOL && w - F.w0 >= -3 && w - F.w0 <= w1; };
    const segHits = (x0, y0, x1, y1) => [0, 0.25, 0.5, 0.75, 1].some((k) => inBand(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k));
    // (Along half the row at least, as frontage-check wants: rowCover. B3 spot-check 11-10.)
    const enough = (segs) => u1 - u0 < 2 ? segs.some((g) => segHits(...g)) : rowCover(F, u0 - TOL, u1 + TOL, segs, w1) * (u1 - u0 + 2 * TOL) >= 0.5 * (u1 - u0);
    if (what === 'lowwall' || what === 'hoard') {
      const kinds = what === 'lowwall' ? [KIND.lowwall] : [KIND.hoard, KIND.art, KIND.mesh];
      const segs = [];
      for (let i = 0; i + 6 < finds.length; i += FIND_STRIDE) if (kinds.includes(finds[i + 4])) segs.push(finds.slice(i, i + 4));
      // (A building site's fence counts as hoarding too.)
      if (what === 'hoard') for (let i = 0; i + 6 < (sites?.length ?? 0); i += 7) segs.push(sites.slice(i, i + 4));
      return enough(segs);
    }
    if (what === 'wall') return enough(gardenWalls.flatMap((q) => { const out = []; for (let i = 0; i + 3 < q.length; i += 2) out.push(q.slice(i, i + 4)); return out; }));
    if (what === 'moon') { for (let i = 0; i + 5 < gardenGates.length; i += 6) if (gardenGates[i + 3] < 3.2 && inBand(gardenGates[i], gardenGates[i + 1])) return true; return false; }
    let n = 0;
    for (let i = 0; i + 3 < scape.trees.length; i += TREE_STRIDE) {
      const k = scape.trees[i + 3], shrub = k === TREE.SHRUB;
      // (Not a willow: 桃花坞大街's go after the finds, below.)
      if (what === 'hedge' ? !shrub : shrub || k === TREE.POT || k === TREE.PLANTER || k === TREE.WILLOW) continue;
      if (inBand(scape.trees[i], scape.trees[i + 1])) n++;
    }
    return what === 'hedge' ? n >= 3 : n > 0;
  };
  lap('SWEEP_FINDS 扫街补件');
  for (const [what, street, p0, p1, opts = {}] of SWEEP_FINDS) {
    if (opts.row && rowHas(opts.row, what)) { tally[`${what} 表里那行已有`] = (tally[`${what} 表里那行已有`] ?? 0) + 1; if (process.env.FRONTAGE_DEBUG?.split(',').includes(`${street}:${opts.row.r.line}`)) log(`[mini] ${street}:${opts.row.r.line} ${what} 已有`); continue; }
    const at = opts.at ?? (what in CAR ? 'road' : 'back');
    const L0 = lineOn(street, p0, p1, at, opts.off ?? 0, opts.len, opts.fixture != null || !!opts.row);
    if (!L0) { log(`[mini] 扫街补的街头元素：没有${street}`); continue; }
    // (A 现实表 row's wall, hedge or hoarding along the row's own frame, its street's main line: lineOn takes the nearest
    // line of the name, 廖家巷's old lane by the new road, sweep-plan 第 5 步.)
    if (opts.row && p1 && opts.row.F.w0) {
      const { F, u0: ru0, u1: ru1 } = opts.row, back = F.w0 - 0.4 + (opts.off ?? 0);
      const [c0, c1] = opts.len ? [(ru0 + ru1) / 2 - opts.len / 2, (ru0 + ru1) / 2 + opts.len / 2] : [ru0, ru1];
      L0.a = F.at(c0, back); L0.b = F.at(c1, back);
    }
    // (A 现实表 fixture row whose place the compact map squeezes onto a crossing street's carriageway, which keeps its
    // full width while the block shrinks: along this street, half a metre at a time either way up to 20 m, to the
    // nearest spot clear of it, as frontage-check measures it. 东花桥巷 南365's cabinet and 菉葭巷 南416's booth, a few
    // metres off 临顿路, had stood on 临顿路's lanes and were left out, E4.)
    if (opts.fixture != null) {
      // (And a piece of its own street wider than the piece it stands by: where the street steps out at a joint — the
      // ends of 西北街's main road and service road, r3 — the junction's fill fills the step, as far as the wider piece's
      // kerb and 0.3 m more.)
      const dTo = (q, x, y) => { let d = Infinity; for (let j = 0; j + 3 < q.p.length; j += 2) d = Math.min(d, closestOnSegment(x, y, ...q.p.slice(j, j + 4))[2]); return d; };
      const own = kept.filter((q) => !q.u && q.k <= 3 && keyOf(q) === street).map((q) => [q, dTo(q, ...L0.a)]).sort((p, q) => p[1] - q[1])[0]?.[0];
      const steps = own ? kept.filter((q) => q !== own && !q.u && !q.b && q.k <= 3 && keyOf(q) === street && q.w > own.w + 0.5) : [];
      const onCross = (x, y, pad = 0.6) => kept.some((q) => !q.u && q.k <= 3 && keyOf(q) !== street && unflat(q.p).some((pt, i, P) => i + 1 < P.length && closestOnSegment(x, y, ...pt, ...P[i + 1])[2] < q.w / 2 + pad))
        || steps.some((q) => dTo(q, x, y) < q.w / 2 + 0.3);
      // (Only one right out on the other street's carriageway: one by a lane's mouth the placing below sees to.)
      if (onCross(...L0.a, 0) || onCross(...L0.b, 0)) for (let d = 0.5; d <= 20; d += 0.5) {
        const sg = [1, -1].find((s) => [L0.a, L0.b].every(([x, y]) => !onCross(x + L0.M.ux * d * s, y + L0.M.uy * d * s)));
        if (sg) { L0.alt = { a: [L0.a[0] + L0.M.ux * d * sg, L0.a[1] + L0.M.uy * d * sg], b: [L0.b[0] + L0.M.ux * d * sg, L0.b[1] + L0.M.uy * d * sg] }; break; }
      }
    }
    // (A 现实表 booth whose two ends the compact map puts on one point — its place past the end of its street on the
    // compact map, both ends taken to the street's end: 无名34 东21 at (136,574) out on the 无名 lane, 干将东路 北28 at
    // (-46.7,-202.7) on 人民路's corner — came out 0 m long, neither built nor slid nor logged: rebuilt along its street
    // at its length, its whole 1.6 m-deep footprint off every carriageway and the junctions' fill (fits), half a metre
    // at a time up to 6 m either way, frontage-check's reach, and up to 2 m further back; else left out and logged, B157.)
    if (opts.fixture != null && what === 'booth' && opts.len && Math.hypot(L0.b[0] - L0.a[0], L0.b[1] - L0.a[1]) < 0.5 * opts.len) {
      const M = L0.M, len = opts.len, c0 = L0.a, sd = ((c0[0] - M.x) * -M.uy + (c0[1] - M.y) * M.ux) < 0 ? -1 : 1, out = [-M.uy * sd, M.ux * sd];
      let got = null;
      for (let d = 0; d <= 6 + 1e-6 && !got; d += 0.5) for (const sg of d ? [1, -1] : [1]) for (const o of [0, 0.5, 1, 1.5, 2]) {
        if (got) break;
        const cx = c0[0] + M.ux * d * sg + out[0] * o, cy = c0[1] + M.uy * d * sg + out[1] * o;
        const a2 = [cx - (M.ux * len) / 2, cy - (M.uy * len) / 2], b2 = [cx + (M.ux * len) / 2, cy + (M.uy * len) / 2];
        if (fits([...a2, ...b2, b2[0] + out[0] * 1.6, b2[1] + out[1] * 1.6, a2[0] + out[0] * 1.6, a2[1] + out[1] * 1.6], street)) got = { a2, b2, d: d * sg, o };
      }
      if (got) {
        let { a2, b2 } = got;
        if (((M.x - a2[0]) * (b2[1] - a2[1]) - (M.y - a2[1]) * (b2[0] - a2[0])) < 0) [a2, b2] = [b2, a2];
        L0.a = a2; L0.b = b2; L0.alt = null;
        tally['现实表岗亭两头落一点、顺街重摆'] = (tally['现实表岗亭两头落一点、顺街重摆'] ?? 0) + 1;
        log(`[mini] 现实表 ${street} 第 ${opts.fixture} 行 booth 两头落在一点 ${c0.map(r1)}，顺街挪 ${got.d} m、往里 ${got.o} m 摆成 ${len} m (B157)`);
      } else {
        log(`[mini] 现实表 ${street} 第 ${opts.fixture} 行 booth 两头落在一点 ${c0.map(r1)}，前后 6 m、往里 2 m 都放不下，不放 (B157)`);
        continue;
      }
    }
    // (Taken where it can't be put at its own place: a one-off by placeFree's 6 m slide, a run by what openings leaves.)
    const useAlt = () => { if (!L0.alt) return false; for (const k of ['a', 'b']) { L0[k][0] = L0.alt[k][0]; L0[k][1] = L0.alt[k][1]; } L0.alt = null; tally['现实表设施挪出横街'] = (tally['现实表设施挪出横街'] ?? 0) + 1; return true; };
    const { a, b, M } = L0, len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / (len || 1), uy = (b[1] - a[1]) / (len || 1);
    if (what === 'signArm') {
      // (B3 re-sweep) A direction sign on an arm: its pole on the kerb of the side the point is on, the arm reaching
      // opts.n metres out across the street (square to it), 5.6 m up.
      // (opts.at 'free': its pole where given, off the kerb on a corner's open ground, B3 桃花坞大街 second road re-sweep.)
      let K = lineOn(street, p0, null, opts.at ?? 'kerb', 0, undefined, opts.fixture != null);
      // (On a pavement too narrow to leave 0.6 m behind its 0.5 m foot at the usual 0.75 m in, nearer the kerb, down to
      // 0.5 m in (a table's row comes with at 'kerb', so not only the hand-placed ones): 临顿路 东548's signal mast at 悬桥巷's corner left 0.5 m, R52's fixtures-block-pavements, E4.)
      if ((opts.at ?? 'kerb') === 'kerb' && K.M.reach - K.M.half - 1.0 < 0.6) K = lineOn(street, p0, null, 'kerb', Math.max(-0.25, K.M.reach - K.M.half - 1.6), undefined, opts.fixture != null);
      // (A signal mast at a corner: out of the corner's curve, where the pavement narrows to a strip along the kerb,
      // along its street half a metre at a time up to 6 m, to where a crossing street's carriageway is a pavement's
      // width and a metre off; 临顿路 东548 at 悬桥巷's mouth stood on a 1.5 m strip and left 0.5 m, R52's
      // fixtures-block-pavements, E4.)
      if (opts.fixture != null && opts.at === 'kerb' && opts.n === 1) {
        const pw = Math.max(1.5, K.M.reach - K.M.half), [kx, ky] = K.a;
        const cross = kept.filter((q) => !q.u && q.k <= 3 && keyOf(q) !== street && (() => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i + 1 < q.p.length; i += 2) { x0 = Math.min(x0, q.p[i]); x1 = Math.max(x1, q.p[i]); y0 = Math.min(y0, q.p[i + 1]); y1 = Math.max(y1, q.p[i + 1]); } return kx > x0 - 30 && kx < x1 + 30 && ky > y0 - 30 && ky < y1 + 30; })());
        // (Off the cross street's centre by the wider of the two half widths, as junctionFills.ts reaches along each arm
        // the widest street's half width and pavement: 干将东路's masts at 五卅路, 公园路 and 官太尉桥 had moved only 4.5 m
        // past their kerbs, by 五卅路's 3 m half width, and stood on the fill, R67.)
        const inCorner = (x, y) => cross.some((q) => unflat(q.p).some((pt, i, P) => i + 1 < P.length && closestOnSegment(x, y, ...pt, ...P[i + 1])[2] < Math.max(q.w / 2, K.M.half) + pw + 1));
        let movedOut = !inCorner(kx, ky);
        if (!movedOut) for (let d = 0.5; d <= 6; d += 0.5) {
          const sg = [1, -1].find((s) => !inCorner(kx + K.M.ux * d * s, ky + K.M.uy * d * s));
          if (!sg) continue;
          const sx = K.M.ux * d * sg, sy = K.M.uy * d * sg;
          K = { ...K, a: [kx + sx, ky + sy], M: { ...K.M, x: K.M.x + sx, y: K.M.y + sy } };
          tally['信号灯挪出路口转角'] = (tally['信号灯挪出路口转角'] ?? 0) + 1;
          movedOut = true;
          break;
        }
        // (No spot clear of every corner within 6 m — a street crossing both halves of a dual carriageway, the corners of
        // the two junctions meeting on the bridge between — and within 3 m of a crossing kerb: up to 12 m either way, to
        // where it stands furthest from the crossing carriageways' edges, off both junctions' fills, R67.)
        if (!movedOut) {
          const clear = (x, y) => Math.min(...cross.map((q) => { let d = Infinity; for (let i = 0; i + 3 < q.p.length; i += 2) d = Math.min(d, closestOnSegment(x, y, ...q.p.slice(i, i + 4))[2]); return d - q.w / 2; }));
          let best = { d: 0, c: clear(kx, ky) };
          // (Only one within 3 m of a crossing kerb, where a fill reaches; the rest stay as they were.)
          if (best.c < 3) for (let d = 0.5; d <= 12; d += 0.5) for (const sg of [1, -1]) { const c = clear(kx + K.M.ux * d * sg, ky + K.M.uy * d * sg); if (c > best.c + 0.25) best = { d: d * sg, c }; }
          if (best.d) {
            const sx = K.M.ux * best.d, sy = K.M.uy * best.d;
            K = { ...K, a: [kx + sx, ky + sy], M: { ...K.M, x: K.M.x + sx, y: K.M.y + sy } };
            tally['信号灯挪到两个路口转角之间'] = (tally['信号灯挪到两个路口转角之间'] ?? 0) + 1;
          }
        }
      }
      // (opts.n 1: a signal mast, its reach opts.reach: B3 桃花坞大街 road re-sweep.)
      const dx = K.M.x - K.a[0], dy = K.M.y - K.a[1], dl = Math.hypot(dx, dy) || 1, reach = opts.n === 1 ? opts.reach ?? 4 : opts.n === 3 ? 2.6 : opts.n ?? 6;
      const tip = [K.a[0] + (dx / dl) * reach, K.a[1] + (dy / dl) * reach];
      const spot = placeFree(K.a[0], K.a[1], 0, [-0.25, 0.25, -0.25, 0.25], [-dx / dl, -dy / dl], K.M.ux, K.M.uy, street);
      if (!spot) { tally['signArm 让路'] = (tally['signArm 让路'] ?? 0) + 1; gaveWay.push(`${street}signArm`); continue; }
      const shift = [spot[0] - K.a[0], spot[1] - K.a[1]];
      finds.push(r1(spot[0]), r1(spot[1]), r1(tip[0] + shift[0]), r1(tip[1] + shift[1]), KIND.signArm, opts.n === 1 || opts.n === 3 ? opts.n : 0, opts.h ?? 5.6);
    } else if (what === 'pole') {
      // (B3 桃花坞大街 road re-sweep 11-07) A concrete utility pole (B67's) where the panorama has one, at the kerb (or
      // opts.at) on the point's side; the overhead lines run between the poles of one opts.run in list order; opts.n what
      // it carries (FindKind.PoleKit: 1 an orange and white reflective sleeve, 2 a transformer).
      const K = lineOn(street, p0, null, opts.at ?? 'kerb', opts.off ?? 0, undefined, opts.fixture != null);
      // (Off another road's carriageway where the compact map puts a lane's mouth at its kerb: along the kerb a half
      // metre at a time either way, up to 6 m; 马医科's poles by 庆元坊's arm, D5 spot-check 11-10.)
      // (Its own street's wider piece at a step counts too, as for the fixtures above: E3 西北街 49's pole stood in the
      // round end of the main road's widened joint by the belt head, r3.)
      const dToK = (q, x, y) => { let d = Infinity; for (let j = 0; j + 3 < q.p.length; j += 2) d = Math.min(d, closestOnSegment(x, y, ...q.p.slice(j, j + 4))[2]); return d; };
      const ownK = kept.filter((q) => !q.u && q.k <= 3 && keyOf(q) === street).map((q) => [q, dToK(q, ...K.a)]).sort((p, q) => p[1] - q[1])[0]?.[0];
      const stepsK = ownK ? kept.filter((q) => q !== ownK && !q.u && !q.b && q.k <= 3 && keyOf(q) === street && q.w > ownK.w + 0.5) : [];
      const onCarriage = (x, y) => kept.some((q) => !q.u && q.k <= 3 && keyOf(q) !== street && unflat(q.p).some((pt, i, P) => i + 1 < P.length && closestOnSegment(x, y, ...pt, ...P[i + 1])[2] < q.w / 2 + 0.6))
        || stepsK.some((q) => dToK(q, x, y) < q.w / 2 + 0.3);
      // (And off every carriageway and the junctions' fill as the game draws it: 潘儒巷 北300's pole stood on a w6 lane's
      // T fill (153,739), 悬桥巷's on the fill where #83 became a lane (462,324), 新春巷 东-71's in 永定寺弄's carriageway the
      // compact map squeezed 3.9 m off (-342,-53), r9. First along the kerb, then back toward the houses too; with nowhere,
      // left out and logged, for the check to report.)
      const offAll = (x, y) => !onCarriage(x, y) && !soFar.onFillAt(x, y) && !onCarriageway([x - 0.15, y - 0.15, x + 0.15, y - 0.15, x + 0.15, y + 0.15, x - 0.15, y + 0.15]);
      if (!offAll(...K.a)) {
        const bx = K.a[0] - K.M.x, by = K.a[1] - K.M.y, bl = Math.hypot(bx, by) || 1, ox = bx / bl, oy = by / bl;
        let sp = null;
        for (const back of [0, 0.5, 1, 1.5]) {
          for (let d = 0; d <= 6 && !sp; d += 0.5) sp = [1, -1].map((sg) => [K.a[0] + K.M.ux * d * sg + ox * back, K.a[1] + K.M.uy * d * sg + oy * back]).find((pt) => offAll(...pt) && (!back || !solid.hits([[pt[0] - 0.15, pt[1] - 0.15, pt[0] + 0.15, pt[1] - 0.15, pt[0] + 0.15, pt[1] + 0.15, pt[0] - 0.15, pt[1] + 0.15]], 0))) ?? null;
          if (sp) break;
        }
        // (Nowhere within 6 m: the nearest spot further along, up to 12 m, rather than none — the pole is in the panorama.
        // The compact map squeezes 新春巷's kerb at 永定寺弄 to 0.06–0.26 m for 12 real metres; the pole stands at the first
        // spot past it, outside the check's window (C6-新春巷 57, C6-新春巷-路面 8 in known-spots), r10 diag C 1b.)
        for (const back of [0, 0.5, 1, 1.5]) {
          if (sp) break;
          for (let d = 6.5; d <= 12 && !sp; d += 0.5) sp = [1, -1].map((sg) => [K.a[0] + K.M.ux * d * sg + ox * back, K.a[1] + K.M.uy * d * sg + oy * back]).find((pt) => offAll(...pt) && (!back || !solid.hits([[pt[0] - 0.15, pt[1] - 0.15, pt[0] + 0.15, pt[1] - 0.15, pt[0] + 0.15, pt[1] + 0.15, pt[0] - 0.15, pt[1] + 0.15]], 0))) ?? null;
          if (sp) { R9.polesFar = (R9.polesFar ?? 0) + 1; log(`[mini] 电线杆 ${street}${opts.fixture != null ? ` 第 ${opts.fixture} 行` : ''} 6 m 内放不下，挪到最近处：${K.a.map(r1)} → ${sp.map(r1)}`); }
        }
        if (!sp) { R9.polesOff++; log(`[mini] 电线杆 ${street}${opts.fixture != null ? ` 第 ${opts.fixture} 行` : ''} 压车行道或路口补底、挪不开，不放：${K.a.map(r1)}`); tally['pole 让路'] = (tally['pole 让路'] ?? 0) + 1; continue; }
        if (Math.hypot(sp[0] - K.a[0], sp[1] - K.a[1]) > 0.01) R9.polesMoved = (R9.polesMoved ?? 0) + 1;
        K.a = sp;
      }
      poles.push(r1(K.a[0]), r1(K.a[1]), Math.round(Math.atan2(K.M.uy, K.M.ux) * 1000) / 1000, opts.run ?? 900);
      if (opts.n) finds.push(r1(K.a[0]), r1(K.a[1]), r1(K.a[0] + K.M.ux * 0.5), r1(K.a[1] + K.M.uy * 0.5), KIND.poleKit, opts.n, 0);
      tally.pole = (tally.pole ?? 0) + 1;
    } else if (what === 'bikes') {
      // A bicycle or two leant at a door, square to the line (B3 桃花坞大街 #2 looking 78°).
      const fs = (M.x - a[0]) * -uy + (M.y - a[1]) * ux < 0 ? -1 : 1, face = Math.atan2(-ux * fs, uy * fs);
      scape.vehicles.push(r1(a[0]), r1(a[1]), Math.round(face * 1000) / 1000, VEHICLE.BIKE, 2);
    } else if (what === 'mastLamp') {
      // (B3 fifth re-sweep) A tall lamp at the point (kerb by default), its heads turned to the street: a→b along it with
      // the street on the right, 1 m.
      const K = lineOn(street, p0, null, opts.at ?? 'kerb', opts.off ?? 0);
      const tx = K.M.x - K.a[0], ty = K.M.y - K.a[1], tl = Math.hypot(tx, ty) || 1, dx = -ty / tl, dy = tx / tl;
      const spot = placeFree(K.a[0], K.a[1], 0, [-0.45, 0.45, -0.45, 0.45], [-tx / tl, -ty / tl], K.M.ux, K.M.uy, street);
      if (!spot) { tally['mastLamp 让路'] = (tally['mastLamp 让路'] ?? 0) + 1; gaveWay.push(`${street}mastLamp`); continue; }
      finds.push(r1(spot[0]), r1(spot[1]), r1(spot[0] + dx), r1(spot[1] + dy), KIND.mastLamp, opts.n ?? 0, opts.h ?? 0);
    } else if (what === 'sheetRoof') {
      // (B3 fifth re-sweep) A corrugated asbestos roof over the shed nearest the point (a bare-brick one first): over its
      // whole footprint from its wall nearest the street, at its height.
      const [px, py] = warp(...p0);
      let best = null;
      for (const q of outBuildings) {
        if (q.gone || q.h > 4) continue;
        const [cx, cy] = ringCentre(q.p), d = Math.hypot(cx - px, cy - py) - (q.bk ? 3 : 0);
        if (d < 10 && (!best || d < best.d)) best = { q, d };
      }
      if (!best) { tally['sheetRoof 没有棚'] = (tally['sheetRoof 没有棚'] ?? 0) + 1; continue; }
      const P = signedArea(unflat(best.q.p)) > 0 ? unflat(best.q.p) : unflat(best.q.p).reverse();
      let edge = null;
      for (let k = 0; k < P.length; k++) {
        const [ax, ay] = P[k], [bx, by] = P[(k + 1) % P.length], d = Math.hypot((ax + bx) / 2 - M.x, (ay + by) / 2 - M.y);
        if (Math.hypot(bx - ax, by - ay) > 1.5 && (!edge || d < edge.d)) edge = { ax, ay, bx, by, d };
      }
      const L = Math.hypot(edge.bx - edge.ax, edge.by - edge.ay), nx = (edge.by - edge.ay) / L, ny = -(edge.bx - edge.ax) / L;
      const depth = Math.max(...P.map(([x, y]) => -((x - edge.ax) * nx + (y - edge.ay) * ny)));
      // (Its flat roof's parapet would stand through it: none, b.sr.)
      best.q.fl = 1;
      best.q.sr = 1;
      finds.push(...[edge.ax, edge.ay, edge.bx, edge.by].map(r1), KIND.sheetRoof, Math.round(depth * 10), r1(best.q.h + 0.05));
    } else if (what === 'moon') {
      // (B3 re-sweep) A garden's whitewashed wall with a moon gate (月洞门) in its middle: the two runs either side of a
      // 2.6 m opening, and the gate (gardenWalls.ts draws an opening this narrow as a moon gate).
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, half = 1.3;
      for (const [pa, pb] of openings(street, a, [mx - ux * half, my - uy * half])) gardenWalls.push([...pa, ...pb].map(r1));
      for (const [pa, pb] of openings(street, [mx + ux * half, my + uy * half], b)) gardenWalls.push([...pa, ...pb].map(r1));
      gardenGates.push(r1(mx), r1(my), Math.round(Math.atan2(uy, ux) * 1000) / 1000, 2.6, 0, 0);
      clearAlong(a, b, 1.5, true);
    } else if (what === 'hedge') {
      // (B3 re-sweep) A clipped hedge along the line: shrubs close together.
      // (Three at least, as frontage-check wants of a 绿篱 row, where the compact map squeezes it to a metre: 大井巷, D5.
      // None on a carriageway: a row squeezed into a junction reached across the lane there, 乔司空巷 and 大成坊.)
      const n = Math.max(2, Math.round(len / 0.9));
      for (let k = 0; k <= n; k++) {
        let x = a[0] + ux * len * k / n, y = a[1] + uy * len * k / n;
        const onRoad = (px, py) => [...fronts.near(px, py, 0)].some((sg) => closestOnSegment(px, py, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.r.w / 2 + 0.3);
        // (A shrub on a carriageway steps off it, straight away from the road's line to 0.5 m past its edge, before it
        // is left out: 无名34 北8's 2.4 m at the bend where the lane turns north kept none, B152.)
        if (onRoad(x, y)) {
          const sg = [...fronts.near(x, y, 0)].find((g) => closestOnSegment(x, y, g.ax, g.ay, g.bx, g.by)[2] < g.r.w / 2 + 0.3);
          const [cx, cy, d] = closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by);
          const sl = Math.hypot(sg.bx - sg.ax, sg.by - sg.ay) || 1;
          const [dx, dy] = d > 0.05 ? [(x - cx) / d, (y - cy) / d] : [(sg.by - sg.ay) / sl, -(sg.bx - sg.ax) / sl];
          for (const side of d > 0.05 ? [1] : [1, -1]) {
            const q = [cx + side * dx * (sg.r.w / 2 + 0.8), cy + side * dy * (sg.r.w / 2 + 0.8)];
            if (!onRoad(...q)) { [x, y] = q; break; }
          }
        }
        // (Still on a carriageway — stepped off one road onto the other at a bend, 无名34 北8 where the lane turns north
        // (all four shrubs, R6) — it goes back from the street along the row's frame, half a metre at a time up to 4 m.)
        if (onRoad(x, y) && opts.row?.F) {
          const F = opts.row.F, [x0, y0] = F.at(0, 0), [x1, y1] = F.at(0, 1), ix = x1 - x0, iy = y1 - y0;
          for (let d = 0.5; d <= 4 + 1e-6; d += 0.5) if (!onRoad(x + ix * d, y + iy * d)) { x += ix * d; y += iy * d; soFar.hedgeBack++; break; }
        }
        if (process.env.FRONTAGE_DEBUG?.split(',').includes(`${street}:${opts.row?.r.line}`)) log(`[mini] ${street}:${opts.row.r.line} 绿篱 ${[x, y].map(r1)}${onRoad(x, y) ? ' 在车行道上，不种' : ''}`);
        if (onRoad(x, y)) continue;
        scape.trees.push(r1(x), r1(y), 0.75, TREE.SHRUB);
      }
    } else if (what === 'clearWillows') {
      // (B3 桃花坞大街 road re-sweep) No weeping willow within opts.n metres of the line: the canal's willows the map lines
      // its banks with show along 桃花坞大街, whose panoramas have none.
      const pad = opts.n ?? 20;
      for (let i = scape.trees.length - TREE_STRIDE; i >= 0; i -= TREE_STRIDE) if (scape.trees[i + 3] === TREE.WILLOW && closestOnSegment(scape.trees[i], scape.trees[i + 1], a[0], a[1], b[0], b[1])[2] < pad) scape.trees.splice(i, TREE_STRIDE);
    } else if (what === 'clearTrees') {
      // (B3 second re-sweep) No tree within opts.n metres of the line a→b: 桃坞桥's banks have camphors on granite, not
      // the willows the canal banks get.
      const pad = opts.n ?? 10;
      for (let i = scape.trees.length - 4; i >= 0; i -= 4) if (closestOnSegment(scape.trees[i], scape.trees[i + 1], a[0], a[1], b[0], b[1])[2] < pad) scape.trees.splice(i, 4);
    } else if (what === 'tree') {
      // (B3 re-sweep) A big camphor where it stands; opts.n its size in tenths.
      // (B3 third re-sweep) opts.sp another kind: 'ginkgo', 'meta' a dawn redwood (水杉).
      // (Not on a carriageway: a lane moved off a 现实表's first row may run where one stood, sweep-plan 第 5 步.)
      const onRoad = (x, y) => [...fronts.near(x, y, 0)].some((sg) => closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.r.w / 2 + 0.6);
      let spot = onRoad(a[0], a[1]) ? null : a;
      // (A 现实表 row's tree: elsewhere along its row, or further back, before giving way — 北局's south corner, where its
      // middle falls on 邵磨针巷 once that street's pavement trees went by its 路面表, R65.)
      if (!spot && opts.row?.F?.w0) {
        const { F, u0: ru0, u1: ru1 } = opts.row;
        for (const f of [0.25, 0.75, 0.1, 0.9]) for (const dw of [0, 1.5, 3]) { const q = F.at(ru0 + (ru1 - ru0) * f, F.w0 - 0.4 + (opts.off ?? 0) + dw); if (!spot && !onRoad(q[0], q[1])) spot = q; }
      }
      if (!spot) { tally['tree 让路'] = (tally['tree 让路'] ?? 0) + 1; gaveWay.push(`${street}tree`); continue; }
      scape.trees.push(r1(spot[0]), r1(spot[1]), (opts.n ?? 12) / 10, { ginkgo: TREE.GINKGO, meta: TREE.METASEQUOIA }[opts.sp] ?? TREE.CAMPHOR);
    } else if (what === 'parked') {
      // (B3 桃花坞大街 road re-sweep) Cars parked nose to tail along the kerb in the bays, 5.4 m apart (2022-09 #8, #12).
      const n = Math.max(1, Math.floor(len / 5.4) + 1);
      for (let k = 0; k < n; k++) {
        const hsh = hash01(Math.round(a[0] * 7 + k * 13));
        scape.vehicles.push(r1(a[0] + ux * 5.4 * k), r1(a[1] + uy * 5.4 * k), Math.round((Math.atan2(uy, ux) + (hsh < 0.5 ? Math.PI : 0)) * 1000) / 1000, VEHICLE.CAR, Math.floor(hsh * 8));
      }
    } else if (what === 'ebikes' || what === 'cars') {
      // (B3 re-sweep) Parked side by side square to the line, noses away from the street: e-bikes 0.8 m apart, cars 2.6.
      const step = what === 'cars' ? 2.6 : 0.8, n = Math.max(1, Math.floor(len / step) + 1);
      const fs = (M.x - a[0]) * -uy + (M.y - a[1]) * ux < 0 ? -1 : 1, face = Math.atan2(-ux * fs, uy * fs);
      for (let k = 0; k < n; k++) {
        const hsh = hash01(Math.round(a[0] * 7 + k * 13));
        scape.vehicles.push(r1(a[0] + ux * step * k), r1(a[1] + uy * step * k), Math.round((face + (hsh - 0.5) * 0.12) * 1000) / 1000, what === 'cars' ? VEHICLE.CAR : VEHICLE.EBIKE, Math.floor(hsh * 8));
      }
    } else if (what in KIND) {
      if (what === 'stall') {
        // Stalls of 2.6 m with a metre between, each built out toward the street from the line (its trestles 1.1 m,
        // the stool 0.6 more, the crates 0.9 m past its end), set back from the line as far as 1.5 m to keep it
        // whole off the carriageway, or left out (B118: 新春巷's reached into the 4 m lane).
        const sx = uy, sy = -ux;
        for (let s = 0; s + 2.6 <= len + 0.01; s += 3.6) {
          let put = null;
          for (let d = 0; d <= 1.5 + 1e-6 && !put; d += 0.1) {
            const p0 = [a[0] + ux * s - sx * d, a[1] + uy * s - sy * d], p1 = [p0[0] + ux * 2.6, p0[1] + uy * 2.6];
            const ring = [p0[0] - ux * 0.2, p0[1] - uy * 0.2, p1[0] + ux * 0.9, p1[1] + uy * 0.9, p1[0] + ux * 0.9 + sx * 1.7, p1[1] + uy * 0.9 + sy * 1.7, p0[0] - ux * 0.2 + sx * 1.7, p0[1] - uy * 0.2 + sy * 1.7];
            if (fits(ring, street)) put = [p0, p1];
          }
          if (!put) { tally['stall 让路'] = (tally['stall 让路'] ?? 0) + 1; gaveWay.push(`${street}stall`); continue; }
          finds.push(...[...put[0], ...put[1]].map(r1), KIND.stall, finds.length / FIND_STRIDE % 8, 0);
        }
        clearAlong(a, b, 2.5, false);
      } else if (what === 'ad' || what === 'banner' || what === 'archway' || what === 'wallart' || what === 'cases' || what === 'gantry' || what === 'wallBits') {
        // What hangs on a wall goes onto the nearest house front behind the line, a few cm proud of it (B116: at the
        // pavement's back they stood inside the houses or out in the open).
        let [pa, pb] = [a, b];
        if (what !== 'archway' && what !== 'gantry') {
          const shift = toWall(a, b, ux, uy), nx = -uy, ny = ux;
          if (shift !== null) { pa = [a[0] + nx * shift, a[1] + ny * shift]; pb = [b[0] + nx * shift, b[1] + ny * shift]; }
          // No wall behind it: an advert or a banner stands on posts of its own (a negative h), a painting or a case is left out.
          else if (what === 'wallart' || what === 'cases' || what === 'wallBits') { tally[`${what} 没有墙`] = (tally[`${what} 没有墙`] ?? 0) + 1; continue; }
        }
        const standing = what !== 'archway' && what !== 'gantry' && pa === a;
        finds.push(...[...pa, ...pb].map(r1), KIND[what], opts.n ?? 0, standing ? -(opts.h || 2) : opts.h ?? 0);
        if (what === 'archway') clearAlong(a, b, 3, true);
      } else {
        // (Runs on the ground open where another road crosses: 察院场北's lot lane off 人民路, B115.)
        // (opts.across: right across a road shut behind it, not cut where it crosses: 阊门西街's mouth, B3 桃花坞大街 second
        // road re-sweep.)
        // (A run put down by hand before the street had a 现实表 gives way at the table's lane mouths and junctions,
        // MOUTH_YARDS: 桃花桥路's two low walls of the first sweep ran across 西40's and 西50's mouths, which
        // frontage-check's 「口子被墙封住」 found, 11-11. Not a table row's own: see openings.)
        const own = opts.row ? rowMouths(street, opts.row) : null;
        let runs = opts.across ? [[a, b]] : openings(street, a, b, !!opts.row, !opts.row && (what === 'lowwall' || what === 'hoard'), false, own);
        if (!runs.length && useAlt()) runs = openings(street, a, b, !!opts.row, false, false, own);
        // (A table row's low wall on the kerb line where its own street's carriageway, bending, takes every sample — 包衙前
        // 北8, 1.87 m set 2.53 m off the middle line of a 4.5 m lane at its bend, r11 diag B: stepped back from the street
        // a quarter metre at a time, up to 1 m, clear of houses.)
        let wa = a, wb = b;
        if (!runs.length && opts.row && what === 'lowwall' && !opts.across) {
          const toStreet = (M.x - a[0]) * -uy + (M.y - a[1]) * ux, sx = toStreet < 0 ? -uy : uy, sy = toStreet < 0 ? ux : -ux;
          for (let d = 0.25; d <= 1 + 1e-6 && !runs.length; d += 0.25) {
            const a2 = [a[0] + sx * d, a[1] + sy * d], b2 = [b[0] + sx * d, b[1] + sy * d];
            const got = openings(street, a2, b2, true, false, false, own);
            if (got.length && !onBuilding([...a2, ...b2, b2[0] + sx * 0.3, b2[1] + sy * 0.3, a2[0] + sx * 0.3, a2[1] + sy * 0.3])) { runs = got; wa = a2; wb = b2; tally['矮墙 往里挪'] = (tally['矮墙 往里挪'] ?? 0) + 1; log(`[mini] 现实表 ${street} 第 ${opts.row.r.line} 行矮墙往里挪 ${d} m`); }
          }
        }
        // (Off the junctions' fill, R68: a run reaching onto it is cut back to where it shows no asphalt.)
        let pieces = runs.flatMap(([pa0, pb0]) => opts.across ? [[pa0, pb0]] : offFill(pa0, pb0));
        // (A 现实表 fixture row's booth with nothing left of it at its place — a corner's kerb within a metre of the cross
        // street, or on the junction's fill — slides along its street up to 4 m, whole, frontage-check looking 6 m either
        // way: the 交警 booths at 人民路 × 干将路 and the gate booths at lane mouths were never put down, B148.)
        if (!pieces.length && opts.fixture != null && len >= 0.5) {
          for (let d = 0.5; d <= 4 + 1e-6 && !pieces.length; d += 0.5) for (const sg of [1, -1]) {
            const a2 = [a[0] + ux * d * sg, a[1] + uy * d * sg], b2 = [b[0] + ux * d * sg, b[1] + uy * d * sg];
            const got = openings(street, a2, b2).flatMap(([p, q]) => offFill(p, q)).filter(([p, q]) => Math.hypot(q[0] - p[0], q[1] - p[1]) >= 0.8 * len);
            if (got.length) { pieces = got; tally[`${what} 顺街挪开`] = (tally[`${what} 顺街挪开`] ?? 0) + 1; break; }
          }
          if (!pieces.length) {
            const why = [];
            for (let t = 0; t <= len + 1e-6; t += 0.5) { const x = a[0] + ux * Math.min(t, len), y = a[1] + uy * Math.min(t, len); why.push(onCarriageway([x - 0.15, y - 0.15, x + 0.15, y - 0.15, x + 0.15, y + 0.15, x - 0.15, y + 0.15]) ? 'c' : onFill(x, y) ? 'f' : (kept.find((q) => keyOf(q) !== street && !q.u && !q.b && q.k <= 3 && unflat(q.p).some((pt, i, P) => i + 1 < P.length && closestOnSegment(x, y, ...pt, ...P[i + 1])[2] < q.w / 2 + 1)) ? nameOf(kept.find((q) => keyOf(q) !== street && !q.u && !q.b && q.k <= 3 && unflat(q.p).some((pt, i, P) => i + 1 < P.length && closestOnSegment(x, y, ...pt, ...P[i + 1])[2] < q.w / 2 + 1)).n) || '无名' : '.')); }
            log(`[mini] 现实表 ${street} 第 ${opts.fixture} 行 ${what} 放不下：${JSON.stringify([a, b].map((q) => q.map(r1)))} ${why.join(' ')}`);
          }
        }
        // (A table row's low wall stops at a scenic gate's ground: 狮子林's gate wall on 园林路 is the gate's own, the
        // row's 5 m wall carries it on either side, B152. The stretch the gate's wall stands in is kept as a record the
        // game does not draw (n 2), the row's wall there being the gate's.)
        const gateOwn = [];
        if (what === 'lowwall' && opts.row) pieces = pieces.flatMap(([pa, pb]) => {
          const L = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), n = Math.max(1, Math.ceil(L / 0.25)), out = [];
          const at = (t) => [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t];
          let s = 0, was = !scenicGround.get(...at(0));
          for (let k = 1; k <= n + 1; k++) {
            const free = k <= n ? !scenicGround.get(...at(k / n)) : !was;
            if (free === was) continue;
            const e = Math.min(1, k / n);
            if ((e - s) * L >= 0.3) (was ? out : gateOwn).push([at(s), at(e)]);
            s = e; was = free;
          }
          return out;
        });
        // (Table walls too, by their row: 包衙前 8's low wall went in openings, r10 diag C 三.)
        if ((opts.fixture ?? opts.row?.r.line) != null && process.env.FRONTAGE_DEBUG?.split(',').includes(`${street}:${opts.fixture ?? opts.row?.r.line}`)) log(`[mini] ${street}:${opts.fixture ?? opts.row?.r.line} ${what} a ${wa.map(r1)} b ${wb.map(r1)} runs ${JSON.stringify(runs.map((q) => q.flat().map(r1)))} pieces ${JSON.stringify(pieces.map((q) => q.flat().map(r1)))}`);
        for (const [pa, pb] of gateOwn) finds.push(...[...pa, ...pb].map(r1), KIND[what], 2, opts.h ?? 0);
        for (const [pa, pb] of pieces) finds.push(...[...pa, ...pb].map(r1), KIND[what], opts.n ?? 0, opts.h ?? 0);
        // (A door hood goes on the yard wall it is listed with, and a parked loader stands before one: neither takes
        // the walls away, B3 fourth re-sweep.)
        clearAlong(wa, wb, 1.5, what !== 'doorHood' && what !== 'loader' && what !== 'rubble' && what !== 'tarpTable');
      }
    } else if (what in FIX) {
      const [kind, step] = FIX[what];
      // Away from the street, on the side the line is on.
      const side = (a[0] - M.x) * -M.uy + (a[1] - M.y) * M.ux < 0 ? -1 : 1, out = [-M.uy * side, M.ux * side];
      if (!step || len < 0.1) {
        // One, facing the street (or, `face: 'along'`, along it: a chevron on a median's nose). A bike
        // dock runs along the kerb (found with its frame's +x away from the street, then turned round below).
        const face = what === 'dock' ? Math.atan2(-out[0], out[1])
          : opts.face === 'along' ? Math.atan2(M.uy, M.ux) + (opts.flip ? Math.PI : 0) : Math.atan2(M.y - a[1], M.x - a[0]);
        const foot = kind === 25 ? dockFoot(opts.n ?? 0) : FOOT[kind];
        // (A dock on a pavement too narrow to leave 0.6 m beside it, as on 因果巷's 1.2 m, goes just behind the
        // pavement where nothing stands there, the pavement kept clear: B118.)
        const room = M.reach - M.half - 0.1 - 0.3 - (foot[1] - foot[0]);
        const back = kind === 25 && room < 0.6 ? M.reach - M.half - 0.05 : null;
        const pick = () => (back !== null ? placeFree(a[0] + out[0] * back, a[1] + out[1] * back, face, foot, out, M.ux, M.uy, street, 0.6, 12, true) : null)
          ?? placeFree(a[0], a[1], face, foot, out, M.ux, M.uy, street, 1.5, 6, false, opts.fixture != null ? M : null)
          ?? (useAlt() ? placeFree(a[0], a[1], face, foot, out, M.ux, M.uy, street) : null);
        fitStrict = opts.fixture != null;
        let spot = pick();
        if (!spot && fitStrict) { fitStrict = false; spot = pick(); if (spot) strictFallbacks.push(`${street}:${opts.fixture}${what}(${spot.map(r1)})`); }
        fitStrict = false;
        if (!spot) { tally[`${what} 让路`] = (tally[`${what} 让路`] ?? 0) + 1; gaveWay.push(`${street}${what}`); if (opts.fixture != null) log(`[mini] 现实表 ${street} 第 ${opts.fixture} 行 ${what} 放不下：${a.map(r1)}`); continue; }
        if (opts.fixture != null && Math.hypot(spot[0] - a[0], spot[1] - a[1]) > 3) log(`[mini] 现实表 ${street} 第 ${opts.fixture} 行 ${what} 挪了 ${r1(Math.hypot(spot[0] - a[0], spot[1] - a[1]))} m：${a.map(r1)} → ${spot.map(r1)}（路中 ${r1(M.x)},${r1(M.y)}）`);
        // (Two docks never one on another: a dock whose spot overlaps one already put on its street joins it, one dock with
        // both rows' locks, moved to between the rows' points where it fits there — 景德路 北-955 and 北-938's stood
        // 0.3 m apart, the second shifted 10 m onto the first, and the check found none for row 51, r9. Only when the
        // joined dock stands within 6.5 m along the street of every row it holds (the check looks 8 m): 因果巷 北26 joined
        // a dock 9.4 m off and the check lost it, r9 gen 2; a limit of 2 m between the rows' points kept 景德路's two
        // apart, r9 gen 3. r10 diag C 二.)
        if (kind === 25) {
          const ring = ringOf(spot[0], spot[1], face, foot);
          let hit = docksPut.find((d) => d.street === street && ringsOverlap(unflat(d.ring), unflat(ring)));
          if (hit) {
            const a0s = [...hit.a0s, [...a]], n2 = hit.n + (opts.n ?? 0), foot2 = dockFoot(n2);
            const mid = [a0s.reduce((t, q) => t + q[0], 0) / a0s.length, a0s.reduce((t, q) => t + q[1], 0) / a0s.length];
            const sp2 = placeFree(mid[0], mid[1], face, foot2, out, M.ux, M.uy, street, 1.5, 6, false) ?? hit.spot;
            const along = (q) => Math.abs((sp2[0] - q[0]) * M.ux + (sp2[1] - q[1]) * M.uy);
            if (a0s.some((q) => along(q) > 6.5)) {
              log(`[mini] 自行车桩 ${street}${opts.fixture != null ? ` 第 ${opts.fixture} 行` : ''} 和同街已放的叠着，并了离某一行原点超过 6.5 m：不并，各放各的`);
              hit = null;
            } else {
              const turned = face + Math.PI, i = hit.at;
              estateFix[i] = r1(sp2[0] + out[0] * 0.55); estateFix[i + 1] = r1(sp2[1] + out[1] * 0.55);
              estateFix[i + 2] = Math.round(Math.atan2(Math.sin(turned), Math.cos(turned)) * 1000) / 1000; estateFix[i + 4] = n2;
              Object.assign(hit, { n: n2, spot: sp2, ring: ringOf(sp2[0], sp2[1], face, foot2), a0s });
              R9.docksMerged++;
              log(`[mini] 自行车桩 ${street}${opts.fixture != null ? ` 第 ${opts.fixture} 行` : ''} 和同街已放的叠在一起，并成一座：(${sp2.map(r1)}) n ${n2}`);
              continue;
            }
          }
          docksPut.push({ street, a0s: [[...a]], spot, ring, n: opts.n ?? 0, at: estateFix.length });
        }
        a[0] = spot[0]; a[1] = spot[1];
        // A dock the other way about over the same ground: the rail and kiosk at the back, the bikes' front wheels
        // in the locks and their backs to the street (因果巷 2019, B118).
        if (kind === 25) { a[0] += out[0] * 0.55; a[1] += out[1] * 0.55; }
        const turned = kind === 25 ? face + Math.PI : face;
        estateFix.push(r1(a[0]), r1(a[1]), Math.round(Math.atan2(Math.sin(turned), Math.cos(turned)) * 1000) / 1000, kind, kind === 9 ? (Math.round(a[0] + a[1]) & 7) : opts.n ?? 0);
        if (what === 'tallLamp') tableLampAt.add(`${r1(a[0])},${r1(a[1])}`);
        clearAlong(a, [a[0] + 0.01, a[1]], kind === 25 ? 4.5 : 1.5, false);
      } else {
        const n = Math.max(1, Math.floor(len / step) + 1);
        // (All face the street, so the barriers' panels run along the line: B118, turned along it they stood across
        // the pavement, 公园路's crowd barriers out into the road; each kept whole off the carriageway, a little
        // further back if it must, else left out.)
        // (Square to their own line, toward the street: on a short bent lane the nearest point of it can be off to the side.)
        const fs = (M.x - a[0]) * -uy + (M.y - a[1]) * ux < 0 ? -1 : 1, face = Math.atan2(ux * fs, -uy * fs);
        // (A run's pieces by the strict reading of the junctions' fill too, as the single fixtures: 西北街's stone balls at
        // its 无名21 corner stood on the fill with the loose one, which takes a way's joint for pavement, (-240,737) r9; one
        // with no strict spot is left out, logged — unless none of the run has one: then the whole run as before, so no
        // row loses its thing; the strict reading takes a mouth's whole corner for fill, and 49 pieces of 16 runs went
        // with it in the first r9 generation, 人民路's eight posts across a mouth among them.)
        const at = (k) => [a[0] + ux * step * k, a[1] + uy * step * k];
        fitStrict = true;
        let spots = Array.from({ length: n }, (_, k) => placeFree(...at(k), face, FOOT[kind], out, ux, uy, street, 1.0, Math.min(1, step / 2)));
        fitStrict = false;
        if (!spots.some(Boolean)) { R9.runsLoose++; spots = Array.from({ length: n }, (_, k) => placeFree(...at(k), face, FOOT[kind], out, ux, uy, street, 1.0, Math.min(1, step / 2))); }
        // (Pieces left out by where they come down, RUN_SKIPS: 西北街's last stone ball at (-240.1,737.3), red7 批五. The strict
        // reading has pavement there, but pavements.ts takes that station of #5's north pavement away — it falls in the
        // round start of #1207, the same street wider — and the ball stood on the junction's fill. Two near readings of the
        // runtime's in the strict one moved 56 and 21 fixtures over the town, so this one ball only; the corner is fill.)
        const skipped = new Set();
        for (let k = 0; k < n; k++) {
          const sp = spots[k];
          if (sp && RUN_SKIPS.some(([s, w, x, y]) => s === street && w === what && Math.hypot(r1(sp[0]) - x, r1(sp[1]) - y) < 0.3)) {
            skipped.add(k); R9.runSkips = (R9.runSkips ?? 0) + 1;
            log(`[mini] 成排 ${street} ${what} 第 ${k + 1} 个按坐标不放（RUN_SKIPS）：${sp.map(r1)}`);
          }
        }
        for (let k = 0; k < n; k++) {
          if (skipped.has(k)) continue;
          const spot = spots[k];
          if (!spot && spots.some(Boolean)) { R9.ballsDropped++; log(`[mini] 成排 ${street} ${what} 第 ${k + 1} 个压路口补底或车行道，不放：${at(k).map(r1)}`); }
          if (spot) {
            estateFix.push(r1(spot[0]), r1(spot[1]), Math.round(face * 1000) / 1000, kind, opts.n ?? k);
            // (A timber planter box holds a clipped shrub standing well out of its 0.8 m sides, B127: at 0.9 it hid inside.)
            if (what === 'woodBoxes') scape.trees.push(r1(spot[0]), r1(spot[1]), 1.4, TREE.SHRUB);
          } else { tally[`${what} 让路`] = (tally[`${what} 让路`] ?? 0) + 1; gaveWay.push(`${street}${what}#${k}`); }
        }
        fitStrict = false;
      }
    } else if (what === 'wall') {
      // (A 现实表 row's garden wall keeps off the yards of mouths along its own line only — those whose street runs
      // within 30° of it, as frontage-check's 「口子被墙封住」 counts a wall only along the mouth: a cross lane's junction
      // yard at its end lay over 马医科 南25's whole row and left it no wall, B148.)
      const yards = opts.row ? [...MOUTH_YARDS].filter((pl) => { const F = MOUTH_YARD_FRAME.get(pl); if (!F) return true; const p0 = F.at(0, F.w0), p1 = F.at(1, F.w0), fx = p1[0] - p0[0], fy = p1[1] - p0[1]; return Math.abs(fx * uy - fy * ux) / (Math.hypot(fx, fy) || 1) < Math.sin(Math.PI / 6); }).map((pl) => unflat(pl.p)) : true;
      const runs = openings(street, a, b, !!opts.row, yards);
      if (opts.row && !runs.length) {
        // (What is in the way, every half metre: c the carriageway, y a lane mouth's yard, or the street whose pavement.)
        const why = [];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let t = 0; t <= len + 1e-6; t += 0.5) {
          const f = Math.min(t, len) / (len || 1), x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
          if (onCarriageway([x - 0.15, y - 0.15, x + 0.15, y - 0.15, x + 0.15, y + 0.15, x - 0.15, y + 0.15])) { why.push('c'); continue; }
          if ((Array.isArray(yards) ? yards : mouthRings).some((R) => pointInRing([x, y], R))) { why.push('y'); continue; }
          const o = kept.find((r) => keyOf(r) !== street && !r.u && !r.b && r.k <= 3 && (() => { for (let j = 0; j + 3 < r.p.length; j += 2) if (closestOnSegment(x, y, ...r.p.slice(j, j + 4))[2] < r.w / 2 + Math.max(0.3, frontOf(r) - 0.1)) return true; return false; })());
          why.push(o ? nameOf(o.n) || '无名' : '.');
        }
        log(`[mini] 现实表 ${street} 第 ${opts.row.r.line} 行漏窗墙放不下：${JSON.stringify([a, b].map((q) => q.map(r1)))} ${why.join(' ')}`);
      }
      // (B246) A table row's garden wall stops at a scenic gate's ground, as the low walls do (B152): the gate block there
      // is the gate's own. 怡园's long wall (D6 人民路 39) ran on to the middle of the gate house, over half the board 怡園
      // and where the black stele stands (gate_2022-11_h270_z35).
      const rowRuns = opts.row ? runs.flatMap(([pa, pb]) => {
        const L = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), n = Math.max(1, Math.ceil(L / 0.25)), out = [];
        const at = (t) => [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t];
        // (A run clear of every gate's ground stays as it was, however short.)
        if (!Array.from({ length: n + 1 }, (_, k) => scenicGround.get(...at(k / n))).some(Boolean)) return [[pa, pb]];
        let s = null;
        for (let k = 0; k <= n; k++) {
          const free = !scenicGround.get(...at(k / n));
          if (free && s == null) s = k / n;
          if ((!free || k === n) && s != null) { const e = free ? 1 : (k - 1) / n; if ((e - s) * L >= 0.6) out.push([at(s), at(e)]); s = null; }
        }
        return out;
      }) : runs;
      for (const [pa, pb] of rowRuns) gardenWalls.push([...pa, ...pb].map(r1));
      // (B246) And the older wall it stands on goes: 怡园's outline ran 7 m along the same line a few cm off it, two walls
      // one over the other (yy-wall-windows: a seam and a step in the face). Each older run loses what of it lies within
      // 0.45 m of the row's wall and along it; it keeps its place in the list (the walls' lattices are dealt by it, gardenWalls.ts), the
      // first piece left in it, any more at the end, none an empty run.
      if (opts.row && rowRuns.length) {
        // (Near it and along it: a wall meeting it end on, 怡园's inner wall at y −106, keeps its end.)
        const near = (x, y, ux, uy) => rowRuns.some(([pa, pb]) => {
          const L = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) || 1;
          return closestOnSegment(x, y, pa[0], pa[1], pb[0], pb[1])[2] < 0.45 && Math.abs((ux * (pb[0] - pa[0]) + uy * (pb[1] - pa[1])) / L) > 0.9;
        });
        let dropped = 0;
        for (let i = 0; i < outlineWalls; i++) {
          const w = gardenWalls[i];
          if (w.length < 4) continue;
          const pts = [];
          for (let k = 0; k + 3 < w.length; k += 2) {
            const [ax, ay, bx, by] = w.slice(k, k + 4), L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L / 0.25));
            for (let j = k ? 1 : 0; j <= n; j++) pts.push({ x: ax + ((bx - ax) * j) / n, y: ay + ((by - ay) * j) / n, corner: j === 0 || j === n, ux: (bx - ax) / (L || 1), uy: (by - ay) / (L || 1) });
          }
          if (!pts.some((p) => near(p.x, p.y, p.ux, p.uy))) continue;
          const pieces = [];
          let run = [];
          const flush = () => {
            if (run.length >= 2 && Math.hypot(run.at(-1).x - run[0].x, run.at(-1).y - run[0].y) >= 0.6) pieces.push(run.filter((p, j) => j === 0 || j === run.length - 1 || p.corner).flatMap((p) => [p.x, p.y]).map(r1));
            run = [];
          };
          for (const p of pts) { if (near(p.x, p.y, p.ux, p.uy)) { flush(); dropped++; } else run.push(p); }
          flush();
          gardenWalls[i] = pieces[0] ?? [];
          gardenWalls.push(...pieces.slice(1));
        }
        if (dropped) log(`[mini] 现实表 ${street} 第 ${opts.row.r.line} 行漏窗墙压着旧园墙，旧墙去掉 ${(dropped * 0.25).toFixed(1)} m (B246)`);
      }
      clearAlong(a, b, 1.5, true);
    } else if (what === 'yardwall') {
      // (B3 third re-sweep) A whitewashed wall 2.5 m high under grey tiles with no lattice windows, in pieces under 6 m
      // so none has a door (大营弄's south side, 全景 2022-09 #1–3); opts.n 1 bare grey cement; opts.fans: fans painted
      // along its street face, opts.fans - 1 the first picture, opts.h their foot.
      clearAlong(a, b, 1.5, true);
      for (const [pa, pb] of openings(street, a, b)) {
        const L1 = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), k = Math.max(1, Math.ceil(L1 / 5.5));
        for (let i = 0; i < k; i++) {
          if (opts.n === 1) yardCement.push(yardWalls.length / 4);
          yardWalls.push(...[pa[0] + (pb[0] - pa[0]) * i / k, pa[1] + (pb[1] - pa[1]) * i / k, pa[0] + (pb[0] - pa[0]) * (i + 1) / k, pa[1] + (pb[1] - pa[1]) * (i + 1) / k].map(r1));
        }
        if (opts.fans) finds.push(...[...pa, ...pb].map(r1), 16, opts.fans - 1, opts.h ?? 0);
        // (B3 fourth re-sweep) opts.hoods: a door under a little tiled hood (门罩) in the middle of each run of 2.4 m or
        // more, on the wall's own line, every other one red (前新街 2017-05 #2).
        if (opts.hoods && L1 >= 2.4) {
          const mx = (pa[0] + pb[0]) / 2, my = (pa[1] + pb[1]) / 2, dx = (pb[0] - pa[0]) / L1, dy = (pb[1] - pa[1]) / L1;
          finds.push(...[mx - dx * 0.9, my - dy * 0.9, mx + dx * 0.9, my + dy * 0.9].map(r1), KIND.doorHood, (tally.doorHood = (tally.doorHood ?? 0) + 1) % 2, 0);
        }
      }
    } else if (what === 'grass') {
      // (B3 third re-sweep) A strip of grass along the line, opts.n metres deep away from the street (韩衙庄's north side
      // before its wall, 2014-05 #2; 廖家巷's lawn behind the mesh fence, 2022-01 #2).
      const d = opts.n ?? 2, ax2 = -uy * d, ay2 = ux * d;
      const ring = [a[0], a[1], b[0], b[1], b[0] + ax2, b[1] + ay2, a[0] + ax2, a[1] + ay2].map(r1);
      addGreen({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat(), k: 0 });
    } else if (what === 'ywall' || what === 'wwall' || what === 'gwall') {
      // A temple's yellow wall under dark tiles (城隍庙's back lanes, C5, B116), or a 3.8 m whitewashed one round a
      // cleared lot (新春巷, C6, B117): street wall pieces in WALL_COLOR.
      for (const [pa, pb] of openings(street, a, b)) {
        const L1 = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), k = Math.max(1, Math.round(L1 / 2));
        for (let i = 0; i < k; i++) frontage.walls.push(...[pa[0] + (pb[0] - pa[0]) * i / k, pa[1] + (pb[1] - pa[1]) * i / k, pa[0] + (pb[0] - pa[0]) * (i + 1) / k, pa[1] + (pb[1] - pa[1]) * (i + 1) / k].map(r1), what === 'wwall' ? WALL_COLOR.white : what === 'gwall' ? WALL_COLOR.grey : WALL_COLOR.yellow);
      }
      clearAlong(a, b, 1.2, false);
    } else if (what === 'site') {
      // Scaffolding and a green net up a walk-up's front being done up (白塔西路 2019, B69's kind): the wall a→b, street to the right.
      // (On the house front behind the line, the hoarding out over the pavement short of the kerb.)
      const shift = toWall(a, b, ux, uy);
      if (shift === null) { tally['site 没有墙'] = (tally['site 没有墙'] ?? 0) + 1; continue; }
      const nx = -uy, ny = ux, room = (M.reach - M.half) + shift - 0.4;
      if (room < 0.9) { tally['site 太窄'] = (tally['site 太窄'] ?? 0) + 1; continue; }
      sites.push(...[a[0] + nx * shift, a[1] + ny * shift, b[0] + nx * shift, b[1] + ny * shift].map(r1), opts.h ?? 15, Math.round(Math.min(2.2, room) * 10) / 10, 0);
    } else if (what === 'pot') {
      scape.trees.push(r1(a[0]), r1(a[1]), 1, TREE.POT);
    } else if (what === 'rock') {
      rockeries.push(r1(a[0]), r1(a[1]), 1.5, 2.6, 733);
    } else if (what in CAR) {
      // Nose with the traffic on its side of the street (the kerb on its right): along the street, turned to suit.
      const side = Math.sign((a[0] - M.x) * -M.uy + (a[1] - M.y) * M.ux) || 1;
      const ang = Math.atan2(M.uy * -side, M.ux * -side);
      dutyCars.push(r1(a[0]), r1(a[1]), Math.round(ang * 1000) / 1000, CAR[what]);
      clearAlong(a, [a[0] + 0.01, a[1]], what === 'truck' || what === 'van' ? 4 : 7, false);
    }
    tally[what] = (tally[what] ?? 0) + 1;
  }
  log(`[mini] 扫街补的街头元素 (B115): ${Object.entries(tally).map(([k, v]) => `${k} ${v}`).join('，')}`);
  log(`[mini] 扫街补的街头元素让路的 (B118): ${gaveWay.join(' ')}`);
  log(`[mini] 现实表设施找不到两边留 0.6 m 的地方、照旧摆的 (B156 r8): ${roomFallbacks}`);
  log(`[mini] 现实表设施照严的路口补底读法放不下、照旧读法摆的 (B156 r8): ${strictFallbacks.length} ${strictFallbacks.join(' ')}`);

  // Trees in the yards: open ground well clear of houses, walls, streets and water.
  const busy = new Raster(gridBounds, 1);
  for (const ring of fixRings) busy.fill([ring], 1, 1);
  for (const b of outBuildings) busy.fill([b.p], 1, 1.2);
  for (const [cx, cy, ang, hl, hw] of outHouses) busy.fill([boxRing(cx, cy, ang, hl, hw)], 1, 1.2);
  for (const r of kept) busy.strokeLine(r.p, r.w / 2 + 1.5);
  for (const w of waterPolys) busy.fill([w.p, ...(w.hl ?? [])], 1, 1.5);
  for (const g of green) busy.fill([g.p, ...(g.hl ?? [])], 1, 0.5);
  for (const pz of plazas) busy.fill([pz.p, ...(pz.hl ?? [])], 1, 0.5);
  // (B268) No wall drawn twice: a later wall loses what of it lies within 0.45 m of an earlier one and along it (pieces
  // under 0.6 m go; the first piece keeps its place in the list, the walls' lattices are dealt by it, any more at the
  // end). 花街巷's north wall stood twice for 10 m, a few cm apart: a seam and a step in the face (yy-ref-huajie).
  {
    let cut = 0;
    const segOf = (w) => { const o = []; for (let k = 0; k + 3 < w.length; k += 2) o.push(w.slice(k, k + 4)); return o; };
    const box = (q) => [Math.min(q[0], q[2]) - 0.5, Math.min(q[1], q[3]) - 0.5, Math.max(q[0], q[2]) + 0.5, Math.max(q[1], q[3]) + 0.5];
    const earlier = [];
    const n0 = gardenWalls.length;
    for (let i = 0; i < n0; i++) {
      const w = gardenWalls[i];
      if (w.length < 4) continue;
      const mine = segOf(w);
      // (A closed ring stays whole: laneWalls.mjs fills it as a yard.)
      const closed = w.length >= 8 && w[0] === w.at(-2) && w[1] === w.at(-1);
      const near = earlier.filter(([sb]) => mine.some((q) => { const b = box(q); return !(sb[2] < b[0] || sb[0] > b[2] || sb[3] < b[1] || sb[1] > b[3]); }));
      if (near.length && !closed) {
        const pts = [];
        for (const [k, [ax, ay, bx, by]] of mine.entries()) {
          const L = Math.hypot(bx - ax, by - ay), m = Math.max(1, Math.ceil(L / 0.1)), ux = (bx - ax) / (L || 1), uy = (by - ay) / (L || 1);
          for (let j = k ? 1 : 0; j <= m; j++) {
            const x = ax + ((bx - ax) * j) / m, y = ay + ((by - ay) * j) / m;
            // (Alongside the earlier wall, not just past its end: a slit was left where the two met.)
            const on = near.some(([, [cx, cy, dx, dy]]) => {
              const l = Math.hypot(dx - cx, dy - cy) || 1, t = ((x - cx) * (dx - cx) + (y - cy) * (dy - cy)) / (l * l);
              return t > 0 && t < 1 && closestOnSegment(x, y, cx, cy, dx, dy)[2] < 0.45 && Math.abs((ux * (dx - cx) + uy * (dy - cy)) / l) > 0.9;
            });
            pts.push({ x, y, on, corner: j === 0 || j === m });
          }
        }
        if (pts.some((p) => p.on)) {
          const pieces = [];
          let run = [];
          const flush = () => {
            if (run.length >= 2 && Math.hypot(run.at(-1).x - run[0].x, run.at(-1).y - run[0].y) >= 0.6) pieces.push(run.filter((p, j) => j === 0 || j === run.length - 1 || p.corner).flatMap((p) => [p.x, p.y]).map(r1));
            run = [];
          };
          for (const p of pts) { if (p.on) { flush(); cut++; } else run.push(p); }
          flush();
          gardenWalls[i] = pieces[0] ?? [];
          gardenWalls.push(...pieces.slice(1));
        }
      }
      for (const q of segOf(gardenWalls[i])) earlier.push([box(q), q]);
    }
    for (let i = n0; i < gardenWalls.length; i++) for (const q of segOf(gardenWalls[i])) earlier.push([box(q), q]);
    log(`[mini] 叠着的园墙去掉 ${(cut * 0.1).toFixed(1)} m (B268)`);
  }
  for (const w of gardenWalls) busy.strokeLine(w, 2);
  for (let i = 0; i + 3 < yardWalls.length; i += 4) busy.strokeLine(yardWalls.slice(i, i + 4), 1.2);
  for (let i = 0; i + 3 < street.trees.length; i += TREE_STRIDE) { const [x, y] = [street.trees[i], street.trees[i + 1]]; busy.strokeLine([x, y, x, y], 2.5); }
  for (const ring of civicSites) busy.fill([ring], 1, 0.5);
  const YARD_TREES = [TREE.CAMPHOR, TREE.OSMANTHUS, TREE.OSMANTHUS, TREE.CAMPHOR, TREE.GINKGO, TREE.MAPLE, TREE.PLANE];
  const ESTATE_TREES = [TREE.OSMANTHUS, TREE.OSMANTHUS, TREE.OSMANTHUS, TREE.CAMPHOR, TREE.GINKGO, TREE.OSMANTHUS, TREE.CAMPHOR];
  let tseed = 0;
  for (let gx = bounds.minX + 3; gx < bounds.maxX; gx += 6)
    for (let gy = bounds.minY + 3; gy < bounds.maxY; gy += 6) {
      tseed++;
      const x = gx + (hash01(tseed * 7 + 1) - 0.5) * 3, y = gy + (hash01(tseed * 7 + 2) - 0.5) * 3;
      if (hash01(tseed * 7 + 3) > 0.6 || !inTownNew(x, y)) continue;
      let free = true;
      for (const [dx, dy] of [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) if (busy.get(x + dx, y + dy)) { free = false; break; }
      if (!free) continue;
      // In the estates (老新村) mostly osmanthus, the town's flower, as in any 小区 (art-style「银杏、桂花」, G7).
      const pool = estateGround.get(x, y) ? ESTATE_TREES : YARD_TREES;
      const kind = pool[Math.floor(hash01(tseed * 7 + 4) * pool.length)];
      street.trees.push(r1(x), r1(y), Math.round((0.6 + hash01(tseed * 7 + 5) * 0.35) * 100) / 100, kind);
      busy.strokeLine([x, y, x, y], 3);
      soFar.yardTrees++;
    }
  log(`[mini] courtyard walls: ${yardWalls.length / 4} runs (${Math.round((() => { let s = 0; for (let i = 0; i + 3 < yardWalls.length; i += 4) s += Math.hypot(yardWalls[i + 2] - yardWalls[i], yardWalls[i + 3] - yardWalls[i + 1]); return s; })())} m); ${soFar.yardTrees} trees in the yards`);

  // ---------- 观前街's lamps (ISSUES B228) ----------
  // The 现实表's 路灯 rows on 观前街 (百度全景 2016: its 宫灯 lamps) came down as the town's 10 m grey kind-27 lamps
  // against the shopfronts, 0.1–0.2 m off the walls, 54 of them beside the street's own 29 box lamps (照片 2024-10,
  // the 路面表's lanterns at 5.3 m off the middle line): two kinds of lamp down one street, the grey ones never there
  // since the 2020 renovation, judges b227. Each such row's lamp joins the street's own: onto the nearest box lamp of
  // its side within 7 m (the check looks 8 m from the row's point), else a new box lamp on the lamp line at the row,
  // the kind-27 entry kept at the same spot for the check (amenities.ts draws a tall lamp standing on a lantern lamp
  // as that lamp only).
  {
    const gqWays = kept.filter((r) => nameOf(r.n) === '观前街' && r.k === 3 && !r.b);
    const frame = (x, y) => {
      let best = null;
      for (const r of gqWays) for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), [px, py, d] = closestOnSegment(x, y, ax, ay, bx, by);
        if (best && d >= best.d) continue;
        const L = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / L, uy = (by - ay) / L;
        best = { px, py, d, ux, uy, half: r.w / 2, side: Math.sign((x - px) * -uy + (y - py) * ux) || 1 };
      }
      return best;
    };
    const lan = soFar.lanterns, own = [];
    for (let i = 0; i + 2 < lan.length; i += 3) { const F = frame(lan[i], lan[i + 1]); if (F && F.d < F.half + 1) own.push({ i, side: F.side }); }
    const posts = [];
    for (let i = 0; i + 4 < (soFar.archways ?? []).length; i += 5) {
      const [x, y, a, span, kind] = soFar.archways.slice(i, i + 5);
      if (kind === 3) posts.push([x, y]); else for (const s of [-1, 1]) posts.push([x + Math.cos(a) * s * span / 2, y + Math.sin(a) * s * span / 2]);
    }
    let joined = 0, added = 0, left = 0;
    for (let i = 0; i + 4 < estateFix.length; i += 5) {
      if (estateFix[i + 3] !== 27 || !tableLampAt.has(`${estateFix[i]},${estateFix[i + 1]}`)) continue;
      const x = estateFix[i], y = estateFix[i + 1], F = frame(x, y);
      if (!F || F.d > F.half + 2) continue;
      let to = null, bd = 7;
      for (const o of own) {
        if (o.side !== F.side) continue;
        const d = Math.hypot(lan[o.i] - x, lan[o.i + 1] - y);
        if (d < bd) { bd = d; to = [lan[o.i], lan[o.i + 1]]; }
      }
      if (!to) {
        // (On the lamp line at the row, or 1.5 m, 3 m either way along it: the row by 大成坊's mouth fell on its 牌坊's post.)
        const off = (F.half - 1.2) * F.side;
        let nx = 0, ny = 0, ok = false;
        for (const t of [0, 1.5, -1.5, 3, -3]) {
          nx = r1(F.px - F.uy * off + F.ux * t); ny = r1(F.py + F.ux * off + F.uy * t);
          if (!wet.get(nx, ny) && !posts.some(([px, py]) => Math.hypot(nx - px, ny - py) < 1.5)) { ok = true; break; }
        }
        if (!ok) { left++; log(`[mini] 观前街现实表路灯 (${x},${y}) 灯线上放不下，照旧`); continue; }
        // (Turned as the nearest of its side's own lamps.)
        let ang = 0, ad = Infinity;
        for (const o of own) if (o.side === F.side) { const d = Math.hypot(lan[o.i] - nx, lan[o.i + 1] - ny); if (d < ad) { ad = d; ang = lan[o.i + 2]; } }
        lan.push(nx, ny, ang);
        own.push({ i: lan.length - 3, side: F.side });
        to = [nx, ny]; added++;
      } else joined++;
      tableLampAt.delete(`${x},${y}`);
      estateFix[i] = to[0]; estateFix[i + 1] = to[1];
      tableLampAt.add(`${to[0]},${to[1]}`);
    }
    log(`[mini] 观前街现实表路灯：${joined} 盏并到本街灯上，${added} 盏新立本街灯，${left} 盏照旧`);
  }

  return { };
}
