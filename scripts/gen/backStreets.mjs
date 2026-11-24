// 商业背街 (B103): the shopping quarters' back streets, the estates' gates.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: warp, kaimingPark, outBuildings, waterPolys, green, plazas, kept, nameOf, streetFrameAt, clearSite,
//   rectRing, addPlaza, civicKeepOut, estateGates, r3, nameIndex, segsCross, yellowBoxes, paintMarks, bridgeWalks
// Changes (what it changes itself; not what it hands to a function, nor a list's members): civicKeepOut, estateGates,
//   yellowBoxes, paintMarks, bridgeWalks, names (by nameIndex), plazas (by addPlaza)
// Gives: STYLE_OF, sidesOf, zoned, zoneAt, sideKey, quarterKeepOut, estateGateGround, lateWalls, estateWalls,
//   QUARTERS, keepReal, bboxOf, overlaps, lanesOf, done
import { STYLE } from '../lib/streetscape.mjs';
import { frontOf } from '../lib/roadStandard.mjs';
import { closestOnSegment, pointInRing, r1, signedArea, unflat } from '../lib/geometry.mjs';
import { QUARTERS, ESTATE_GATES, YELLOW_BOXES, PAINT_MARKS } from './data/backStreets.mjs';

export function backStreets(soFar) {
  const { warp, kaimingPark, outBuildings, waterPolys, green, plazas, kept, nameOf, streetFrameAt, clearSite,
    rectRing, addPlaza, civicKeepOut, estateGates, r3, nameIndex, segsCross, yellowBoxes, paintMarks, bridgeWalks } = soFar;
  // ----- 商业背街 (ISSUES B103; the grid sweep's D5 cell, 2026-11-03) -----
  // The lanes of the 观前 shopping quarter west of 北局 are not old lanes but the malls' back streets (百度全景 2016-19):
  // four- to seven-storey blocks in stone and tile cladding and glass, roller-shuttered shops and parking entrances
  // below, big posters above; 第一百货's annex is carried over 九胜巷 on columns, a two-storey arch spans 泗通桥弄, and
  // a railed pocket park of camphors faces 平安坊. 乔司空巷 is lined with six-storey flats and older walk-ups; 马医科
  // west of 人民路 with grey walk-ups. Each quarter is cleared of its small houses (the real commercial blocks stay),
  // then its lanes are lined both sides with blocks of the frontage kinds (streetProfiles.mjs FRONTAGE), as 人民路's
  // and the 小马路's frontages are, kept off the streets, the junctions and one another.
  const STYLE_OF = { commercial: STYLE.COMMERCIAL, modern: STYLE.MODERN, traditional: STYLE.TRADITIONAL };
  /** [quarter name, clearing ring (real metres; null: a strip along each lane), { lane: kinds }] */
  /** A lane's kinds given by side ({ north, south, east, west }), or null when they go both sides. */
  const sidesOf = (kinds) => (!Array.isArray(kinds) && kinds && typeof kinds === 'object' ? kinds : null);
  /** Whether a lane's kinds go by zone ([[real anchor, kinds], ...]), on either side. */
  const zoned = (kinds) => (sidesOf(kinds) ? Object.values(kinds) : [kinds]).some((k) => Array.isArray(k) && Array.isArray(k[0]));
  /** The kinds of the zone nearest (x, y): [] a zone cleared and left empty, null one left as it is (B117). */
  const zoneAt = (theKinds, x, y) => (Array.isArray(theKinds[0]) ? theKinds.map(([a, k]) => [Math.hypot(...warp(...a).map((v, i) => v - [x, y][i])), k]).sort((a, b) => a[0] - b[0])[0][1] : theKinds);
  /** The side a normal (nx, ny) faces: north or south where it is more north–south, else east or west. */
  const sideName = (nx, ny) => (Math.abs(ny) >= Math.abs(nx) ? (ny > 0 ? 'north' : 'south') : nx > 0 ? 'east' : 'west');
  /**
   * The side of `own` a normal faces: its sideName, or where the lane gives no kinds for that (it names the sides on the
   * other axis), the named side the normal is nearest, within 60°. (B132: 韩衙庄 runs north-east, given north and south;
   * where a piece of it ran steeper than 45° its sides counted as east and west and it was neither cleared nor lined,
   * its old shops left standing; so on bends of 官库巷, 河沿街 and 元和路.)
   */
  const DIRS = { north: [0, 1], south: [0, -1], east: [1, 0], west: [-1, 0] };
  const sideKey = (own, nx, ny) => {
    const k = sideName(nx, ny);
    if (k in own) return k;
    let best = null, dot = 0.5;
    for (const key of Object.keys(own)) { const d = DIRS[key]; if (d && d[0] * nx + d[1] * ny > dot) { dot = d[0] * nx + d[1] * ny; best = key; } }
    return best;
  };
  /** Ground the lane-lining blocks keep off (城隍庙's wall, B109). */
  const quarterKeepOut = [];
  /** The estate gates' ground (B114): no block, and no yard wall across it. */
  const estateGateGround = [];
  /** Street walls laid after the quarters (城隍庙's, B109). */
  const lateWalls = [];
  /** Estate yard walls (B109), handed to the yard walls (2.5 m) once they are laid out. */
  const estateWalls = [];
  const keepReal = (b) => Array.isArray(b) ? false : b.n != null || b.civic || ((b.s === STYLE.COMMERCIAL || b.s === STYLE.MODERN) && b.h >= 11);
  const bboxOf = (p) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); } return [x0, y0, x1, y1]; };
  const overlaps = (ring) => {
    const [x0, y0, x1, y1] = bboxOf(ring), R = unflat(ring);
    for (const k of [...quarterKeepOut, ...estateGateGround, ...kaimingPark]) { const K = unflat(k); if (R.some((pt) => pointInRing(pt, K)) || K.some((pt) => pointInRing(pt, R))) return true; }
    for (const q of outBuildings) {
      if (q.gone) continue;
      const [qx0, qy0, qx1, qy1] = bboxOf(q.p);
      if (qx1 < x0 || qx0 > x1 || qy1 < y0 || qy0 > y1) continue;
      const Q = unflat(q.p);
      if (Q.some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, Q))) return true;
    }
    // Nor on water, a lawn or a square.
    for (const list of [waterPolys, green, plazas]) for (const g of list) { const [gx0, gy0, gx1, gy1] = bboxOf(g.p); if (gx1 < x0 || gx0 > x1 || gy1 < y0 || gy0 > y1) continue; const G = unflat(g.p); if (R.some((pt) => pointInRing(pt, G))) return true; }
    return false;
  };
  const lanesOf = (names) => kept.filter((r) => names.has(nameOf(r.n)) && !r.u && !r.b);
  const done = [];
  for (const [name, street, [rx, ry], width, drawn] of ESTATE_GATES) {
    const F = streetFrameAt(street, rx, ry);
    if (!F) { done.push(`${name}大门：没有${street}`); continue; }
    const half = width / 2, w0 = F.w0;
    // The gate and its booth's ground, and a drive in: cleared, paved, kept clear of trees and parked cars.
    const cleared = clearSite(rectRing(F, -half - 2.6, half + 2.8, w0 - 0.2, w0 + 4), keepReal) + clearSite(rectRing(F, -half, half, w0, w0 + 14), keepReal);
    const drive = rectRing(F, -half, half, w0, w0 + 14);
    addPlaza({ p: signedArea(unflat(drive)) > 0 ? drive : unflat(drive).reverse().flat() });
    civicKeepOut.push(rectRing(F, -half - 2.6, half + 2.8, w0 - 0.5, w0 + 14));
    estateGateGround.push(rectRing(F, -half - 2.8, half + 3.0, w0 - 0.5, w0 + 14));
    // (Blocks reaching onto it go too, whatever their middle: the shops' rows stood against the piers.)
    const G = unflat(rectRing(F, -half - 2.6, half + 2.8, w0, w0 + 6));
    for (const b of outBuildings) if (!b.gone && !b.civic && b.n == null && (unflat(b.p).some((pt) => pointInRing(pt, G)) || G.some((pt) => pointInRing(pt, unflat(b.p))))) b.gone = true;
    const [gx, gy] = F.at(0, w0);
    estateGates.push(r1(gx), r1(gy), r3(F.ang), width, nameIndex(name), drawn);
    // (The drive through the gate and the lanes behind it are the estate's: gated, no town traffic, as the panorama's
    // 禁止驶入 board has it. 无名41 ran through 政园小区's gate: the cars stuck at the folding gate, 汽车不连通, and the
    // gate stood on its carriageway. Flooded over the car lanes sharing points behind it, not past a street of a
    // higher class nor beyond 600 m: then only the drive itself.)
    const line = [...F.at(-half, w0 + 0.5), ...F.at(half, w0 + 0.5)];
    const isLane = (r) => !r.u && !r.b && r.k === 2 && !r.nt;
    const through = kept.filter((r) => isLane(r) && r.w >= 3 && segsCross(r.p, line));
    if (through.length) {
      // (Points behind the gate line only: lanes meeting the drive out on the street stay open.)
      const vk = (r) => { const s = new Set(); for (let i = 0; i < r.p.length; i += 2) if (F.uw(r.p[i], r.p[i + 1])[1] > w0 + 0.5) s.add(`${r.p[i]},${r.p[i + 1]}`); return s; };
      const inside = new Set(through), todo = [...through];
      let len = 0;
      while (todo.length && len <= 600) {
        const r = todo.pop(), V = vk(r);
        for (let i = 0; i + 3 < r.p.length; i += 2) len += Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
        for (const o of kept) if (!inside.has(o) && isLane(o) && !nameOf(o.n) && [...vk(o)].some((k) => V.has(k))) { inside.add(o); todo.push(o); }
      }
      const gated = len <= 600 ? [...inside] : through;
      for (const r of gated) r.nt = 1;
      done.push(`${name}大门 门里 ${gated.length} 段${len > 600 ? '（超 600 m，只封门口那段）' : ''}`);
    }
    done.push(`${name}大门 清 ${cleared}`);
  }
  for (const [where, street, [rx, ry], len, wid, kerb] of YELLOW_BOXES) {
    const [mx, my] = warp(rx, ry);
    const near = [];
    for (const r of kept) {
      if (nameOf(r.n) !== street || r.u || r.b) continue;
      let best = null;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), [px, py, d] = closestOnSegment(mx, my, ax, ay, bx, by);
        if (!best || d < best.d) best = { d, x: px, y: py, ang: Math.atan2(by - ay, bx - ax), w: r.w };
      }
      if (best && best.d < 14) near.push(best);
    }
    near.sort((a, b) => a.d - b.d);
    const boxes = kerb ? near.slice(0, 1) : near.filter((q, i) => i === 0 || (Math.abs(Math.cos(q.ang - near[0].ang)) > 0.9 && Math.hypot(q.x - near[0].x, q.y - near[0].y) > 3)).slice(0, 2);
    for (const q of boxes) {
      // (Against the kerb: moved out from the carriageway's line to the side the real point is on.)
      const ux = Math.cos(q.ang), uy = Math.sin(q.ang), side = Math.sign((mx - q.x) * -uy + (my - q.y) * ux) || 1, o = kerb ? side * (q.w / 2 - 0.3 - wid / 2 + (typeof kerb === 'number' ? kerb : 0)) : 0;
      yellowBoxes.push(r1(q.x - uy * o), r1(q.y + ux * o), r3(q.ang), len, r1(wid ?? q.w - 0.6));
    }
    done.push(boxes.length ? `${where}网状线${boxes.length > 1 ? ' ×2' : ''}` : `${where}网状线：没有${street}`);
  }
  for (const [kind, street, p0, p1, wid] of PAINT_MARKS) {
    const near = (mx, my) => {
      let best = null;
      for (const r of kept) {
        if (nameOf(r.n) !== street || r.u || r.b) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4), [px, py, d] = closestOnSegment(mx, my, ax, ay, bx, by);
          if (!best || d < best.d) best = { d, x: px, y: py, ang: Math.atan2(by - ay, bx - ax), w: r.w };
        }
      }
      return best && best.d < 14 ? best : null;
    };
    if (kind === 3) {
      // Along every piece of the street between the two points' feet.
      const a = warp(...p0), b = warp(...p1), D = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / D, dy = (b[1] - a[1]) / D;
      let n = 0;
      for (const r of kept) {
        if (nameOf(r.n) !== street || r.u || r.b) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4), ta = (ax - a[0]) * dx + (ay - a[1]) * dy, tb = (bx - a[0]) * dx + (by - a[1]) * dy;
          const lo = Math.max(0, Math.min(ta, tb)), hi = Math.min(D, Math.max(ta, tb));
          if (hi - lo < 1 || closestOnSegment((ax + bx) / 2, (ay + by) / 2, a[0], a[1], b[0], b[1])[2] > 14) continue;
          const f0 = (lo - ta) / (tb - ta), f1 = (hi - ta) / (tb - ta), mx = ax + (bx - ax) * (f0 + f1) / 2, my = ay + (by - ay) * (f0 + f1) / 2;
          paintMarks.push(3, r1(mx), r1(my), r3(Math.atan2(by - ay, bx - ax)), r1(Math.abs(f1 - f0) * Math.hypot(bx - ax, by - ay)), 0);
          n++;
        }
      }
      done.push(`${street}中心虚线 ${n} 段`);
      continue;
    }
    if (kind === 7) {
      // In the lane of travel from p0 toward p1: the middle of the motor lane right of the centre line (the parking
      // strip, where there is one, left out).
      const a = warp(...p0), b = warp(...p1), q = near(...a);
      if (!q) { done.push(`${street}导向箭头：没有路`); continue; }
      let tx = Math.cos(q.ang), ty = Math.sin(q.ang);
      if (tx * (b[0] - a[0]) + ty * (b[1] - a[1]) < 0) { tx = -tx; ty = -ty; }
      const pkRoad = kept.find((r) => nameOf(r.n) === street && r.pk), lane = (q.w / 2 - (pkRoad ? 2.2 : 0)) / 2;
      paintMarks.push(7, r1(q.x + ty * lane), r1(q.y - tx * lane), r3(Math.atan2(ty, tx)), 4.5, wid);
      done.push(`${street}导向箭头`);
      continue;
    }
    if (kind === 4) {
      const q = near(...warp(...p0));
      if (q) paintMarks.push(4, r1(q.x - Math.sin(q.ang) * p1), r1(q.y + Math.cos(q.ang) * p1), r3(q.ang), 3, wid);
      done.push(q ? `${street}菱形预告` : `${street}菱形预告：没有路`);
      continue;
    }
    if (kind === 0) {
      const q = near(...warp(...p0));
      if (q) paintMarks.push(0, r1(q.x), r1(q.y), r3(q.ang), p1, r1(q.w - 0.6));
      done.push(q ? `${street}斑马线` : `${street}斑马线：没有路`);
      continue;
    }
    const a = warp(...p0), b = warp(...p1), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], q = near(...m);
    if (!q) { done.push(`${street}路面黄线：没有路`); continue; }
    const ux = Math.cos(q.ang), uy = Math.sin(q.ang), side = Math.sign((m[0] - q.x) * -uy + (m[1] - q.y) * ux) || 1;
    const len = Math.abs((b[0] - a[0]) * ux + (b[1] - a[1]) * uy), o = side * (q.w / 2 - 0.3 - wid / 2);
    // (Turned so the kerb is on its left, +w in markings.ts.)
    paintMarks.push(kind, r1(q.x - uy * o), r1(q.y + ux * o), r3(side > 0 ? q.ang : q.ang + Math.PI), r1(len), wid);
    done.push(`${street}${kind === 1 ? '非机动车停车框' : '公交站折线'}`);
  }
  // A bridge's wide paved terraces either side beyond its pavements, a granite balustrade along their outer edge, the
  // water out of sight behind it (B3 fifth re-sweep; terrain.ts makes them decks level with the pavements): [street,
  // terrace width (m)]. 中街路's 桃坞桥 (全景 2022-09 中街路 #3 looking 76° and 256°, 桃花坞大街 #18 looking 160°): brick
  // paving some 7 m out on either side, bins, e-bikes and a lamp on it, the balustrade at its edge.
  for (const [street, real, width] of [['中街路', [-1128, 1104], 6]]) {
    const [qx, qy] = warp(...real);
    const decks = kept.filter((r) => nameOf(r.n) === street && r.b && !r.u && r.p.length >= 4 && unflat(r.p).some(([x, y]) => Math.hypot(x - qx, y - qy) < 25));
    let n = 0;
    for (const r of decks) {
      const [ax, ay] = r.p.slice(0, 2), [bx, by] = r.p.slice(-2), L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
      const reach = r.w / 2 + frontOf(r), hw = width / 2;
      for (const side of [1, -1]) {
        // (Left of a→b is side 1.) Not toward the street's other carriageway beside it.
        const nx = -uy * side, ny = ux * side;
        if (decks.some((q) => q !== r && closestOnSegment((ax + bx) / 2 + nx * 4, (ay + by) / 2 + ny * 4, ...q.p.slice(0, 2), ...q.p.slice(-2))[2] < 4)) continue;
        const o = reach + hw, ext = 3;
        const p0 = [ax - ux * ext + nx * o, ay - uy * ext + ny * o], p1 = [bx + ux * ext + nx * o, by + uy * ext + ny * o];
        // (Its outer edge on the left: the balustrade side.)
        const [s0, s1] = side > 0 ? [p0, p1] : [p1, p0];
        bridgeWalks.push(...[...s0, ...s1].map(r1), hw);
        n++;
      }
    }
    done.push(`${street}桥两侧砖铺平台 ${n}`);
  }
  // Parking bays painted on a lot off the street (B3 fifth re-sweep; markings.ts paintMarks kind 5): any lot, given as
  // a ring of real points; the bays stand in rows along its first edge (a→b), the first row against it, then a 6 m
  // aisle and two rows back to back, and so on while they fit inside the ring. Each bay at its real size, [where, real
  // ring, { w across, d deep, look 0 yellow-filled with white lines between, 1 white outline only }].
  const LOT_BAYS = [
    // 桃花坞大街's north-east corner at 中街路 (全景 2020-03 #4 looking 353°): a little lot between the corner and the old
    // white block, four or five bays painted yellow with white lines between them and a white word in each, nose-in
    // from the street with a strip of paving before them, a notice board and trees behind.
    ['桃花坞大街中街路口停车场', [[-1130, 1135.5], [-1120, 1135.8], [-1120, 1146], [-1130, 1146]], { w: 2.5, d: 5, look: 1 }],
    // Across 廖家巷's mouth west of it (2022-09 #11 looking 350°, 中街路 #2 looking 345°): the brick forecourt before the
    // old white houses, bays marked out in yellow lines, nose-in from the street.
    ['廖家巷口停车场', [[-1158, 1133.5], [-1146, 1135], [-1146, 1141], [-1158, 1140]], { w: 2.5, d: 5, look: 1 }],
  ];
  for (const [where, ring, { w = 2.5, d = 5, look = 0 } = {}] of LOT_BAYS) {
    const R = ring.map(([x, y]) => warp(x, y));
    const [a, b] = R, L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    // Inward: toward the ring's middle.
    const cx = R.reduce((t, p) => t + p[0], 0) / R.length, cy = R.reduce((t, p) => t + p[1], 0) / R.length;
    const sgn = ((cx - a[0]) * -uy + (cy - a[1]) * ux) > 0 ? 1 : -1, nx = -uy * sgn, ny = ux * sgn;
    const inside = (x, y) => pointInRing([x, y], R);
    let n = 0;
    // Row lines: 0, then pairs after each 6 m aisle.
    for (let row = 0; row < 12; row++) {
      const off = row === 0 ? 0 : d + 6 + (row - 1) * d + Math.floor((row - 1) / 2) * 6;
      let put = 0;
      for (let u = 0; u + w <= L + 0.01; u += w) {
        const corners = [[u, off], [u + w, off], [u + w, off + d], [u, off + d]].map(([p, q]) => [a[0] + ux * p + nx * q, a[1] + uy * p + ny * q]);
        if (!corners.every(([x, y]) => inside(x, y) || closestOnSegment(x, y, a[0], a[1], b[0], b[1])[2] < 0.05)) continue;
        const mx = a[0] + ux * (u + w / 2) + nx * (off + d / 2), my = a[1] + uy * (u + w / 2) + ny * (off + d / 2);
        // (Kind 5 a yellow bay, 6 a white-outlined one: along the row its width, across it its depth.)
        paintMarks.push(look ? 6 : 5, r1(mx), r1(my), r3(Math.atan2(uy, ux)), w, d);
        put++; n++;
      }
      if (!put && row > 0) break;
    }
    done.push(`${where}车位 ${n}`);
  }
  return { STYLE_OF, sidesOf, zoned, zoneAt, sideKey, quarterKeepOut, estateGateGround, lateWalls, estateWalls,
    QUARTERS, keepReal, bboxOf, overlaps, lanesOf, done };
}
