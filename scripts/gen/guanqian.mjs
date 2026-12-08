// 观前街: 玄妙观, 人民商场, 开明大戏院, the archways.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, kept, nameOf, outBuildings, ringCentre, occFill, outHouses, boxRing, W, occStroke, inPatchMap,
//   spliceBuildings, nameIndex, addPlaza, addBuilding, warp, kaimingPark, kaimingQuad, plazas, log, names, profiled,
//   waterPolys, green, Raster, gridBounds, occ, inTownNew, pois, fabric, rotation, moveFlat, rigid, place, intrusion,
//   STREET_TOL, addHouse, vkey, KEY_STREETS, LEVEL_HEIGHT, bounds
// Changes (what it changes itself; not what it hands to a function, nor a list's members): kaimingPark, kaimingQuad,
//   profiled, fabric, names (by nameIndex), plazas (by addPlaza), outBuildings (by addBuilding spliceBuildings),
//   outHouses (by addHouse), occ (by occFill occStroke)
// Gives: archways, gqNames, templeHalls, gqCourt, gqTrees, frontage, estateGates, yellowBoxes, bridgeWalks,
//   paintMarks, earlyFinds, rowBoats, pingjiangTrees, scenicGates, lateYardWalls, vertexUse
import { SIGN, STYLE, TREE } from '../lib/streetscape.mjs';
import { layFrontages, locateProfiles } from '../lib/streetProfiles.mjs';
import { APRON, frontOf } from '../lib/roadStandard.mjs';
import { BoxGrid, closestOnSegment, hash01, r1, signedArea, unflat } from '../lib/geometry.mjs';

export function guanqian(soFar) {
  const { lap, kept, nameOf, outBuildings, ringCentre, occFill, outHouses, boxRing, W, occStroke, inPatchMap,
    spliceBuildings, nameIndex, addPlaza, addBuilding, warp, kaimingPark, kaimingQuad, plazas, log, names, profiled,
    waterPolys, green, Raster, gridBounds, occ, inTownNew, pois, fabric, rotation, moveFlat, rigid, place, intrusion,
    STREET_TOL, addHouse, vkey, KEY_STREETS, LEVEL_HEIGHT, bounds } = soFar;
  lap('观前街');
  // ---------- 观前街: 玄妙观's forecourt, 人民商场, 开明大戏院, the archways ----------
  // As street view shows them (百度全景 2016-2019). 玄妙观's gate hall (山门), yellow walls under
  // double eaves swept up at the corners, stands back from 观前街 behind a paved forecourt reaching
  // from 西脚门 to the Samsung shop's glass box; yellow walls carry on either side of it, and 西脚门 and
  // 东脚门 go in through yellow gates in line with them. 三清殿 is the great hall at the head of the
  // court behind (the map's name sits on the building north of it, a white two-storey block on
  // 观成巷). The lanes either side of the court are lined with old halls, not glass blocks. South of
  // 观前街, 人民商场 fills the block between 邵磨针巷, 太监弄 and 北局, facing 北局's little square;
  // 开明大戏院's entrance hall faces north onto 第一天门 (its original foyer, 现代快报 2025-01-08).
  // Stone archways (牌坊) stand in the mouths of 宫巷 and 大成坊, and across 观前街 by 醋坊桥.
  /** Archways: [x, y, angle of the span, span, kind] each; kind 0 a stone 牌坊, 1 a yellow temple gate, 2 a stone one of two posts (B120), 3 a lone carved post with a cross-piece, `span` long (观前街's west mouth, B225). */
  const archways = [];
  /** 玄妙观's yellow walls, as frontage walls: [x0, y0, x1, y1, colour] each. */
  const gqWalls = [];
  /** Names in big letters on the landmarks here: { a, b, n, name, style, bottom } (a, b the face's ends, left to right seen from outside, n its outward normal). */
  const gqNames = [];
  /** 玄妙观's gate hall, drawn by landmarkGates.ts: [x, y, angle along the front, hl, hw, name] (the street on the right). */
  const templeHalls = [];
  /** The forecourt, kept clear of street trees; trees planted in the court behind ([x, y, scale, kind] each). */
  const gqCourt = [];
  const gqTrees = [];
  {
    const GATE = { hl: 10.5, hw: 5.0, front: 15 };
    const segsOf = (name, keep = () => true) => {
      const out = [];
      for (const r of kept) if (nameOf(r.n) === name && keep(r)) for (let j = 0; j + 3 < r.p.length; j += 2) out.push([...r.p.slice(j, j + 4), r.w, r]);
      return out;
    };
    const nearest = (segs, x, y) => {
      let best = null;
      for (const s of segs) {
        const q = closestOnSegment(x, y, s[0], s[1], s[2], s[3]);
        if (best && q[2] >= best.d) continue;
        const L = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1;
        best = { x: q[0], y: q[1], d: q[2], tx: (s[2] - s[0]) / L, ty: (s[3] - s[1]) / L, w: s[4], r: s[5] };
      }
      return best;
    };
    // The lines either side of a road at `off` from its centre, as [x, y, ux, uy] near a point, and where two meet.
    const edgeLine = (segs, x, y, off) => {
      const q = nearest(segs, x, y);
      const nx = -q.ty, ny = q.tx, side = Math.sign((x - q.x) * nx + (y - q.y) * ny) || 1;
      return [q.x + nx * side * off, q.y + ny * side * off, q.tx, q.ty];
    };
    const meet = (A, B) => {
      const d = A[2] * B[3] - A[3] * B[2];
      const t = ((B[0] - A[0]) * B[3] - (B[1] - A[1]) * B[2]) / d;
      return [r1(A[0] + A[2] * t), r1(A[1] + A[3] * t)];
    };
    const refill = (x, y, reach) => {
      for (const b of outBuildings) { const c = ringCentre(b.p); if (Math.hypot(c[0] - x, c[1] - y) < reach) occFill([b.p], 1, 0.8); }
      for (const [cx, cy, ang, hl, hw] of outHouses) if (Math.hypot(cx - x, cy - y) < reach) occFill([boxRing(cx, cy, ang, hl, hw)], 1, 0.8);
    };
    const quad = (pts) => pts.flat();
    const gq = segsOf('观前街', (r) => r.k === 3);
    const GQ = W.patches.find((P) => P.id === 'gq');
    const stats = [];
    if (gq.length && GQ) {
      // The patch keeps its ground for its own buildings, but along 观前街 the shops stand right at the
      // street, as everywhere on it: a strip 10 m deep is opened for the street's frontage (roads, and
      // the buildings already there, stay taken).
      {
        const inGQ = (x, y) => Math.abs(x - GQ.nc[0]) < GQ.half[0] * GQ.k && Math.abs(y - GQ.nc[1]) < GQ.half[1] * GQ.k;
        let opened = 0;
        for (const s of gq) {
          const mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2;
          const L = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1, nx = -(s[3] - s[1]) / L, ny = (s[2] - s[0]) / L;
          const side = (GQ.nc[0] - mx) * nx + (GQ.nc[1] - my) * ny > 0 ? 1 : -1, h = s[4] / 2;
          const P = (t, o) => [s[0] + (s[2] - s[0]) * t + nx * side * o, s[1] + (s[3] - s[1]) * t + ny * side * o];
          // (The patch begins just past the street's edge.)
          if (!inGQ(...P(0.5, h + 6))) continue;
          occFill([[...P(0, h + 0.3), ...P(1, h + 0.3), ...P(1, h + 10), ...P(0, h + 10)]], 0);
          opened += L;
        }
        for (const r of kept) {
          let near = false;
          for (let j = 0; j < r.p.length && !near; j += 2) near = Math.abs(r.p[j] - GQ.nc[0]) < GQ.half[0] * GQ.k + 30 && Math.abs(r.p[j + 1] - GQ.nc[1]) < GQ.half[1] * GQ.k + 30;
          if (near) occStroke(r.p, r.w / 2 + (r.k === 4 ? 0.3 : frontOf(r) - 0.2));
        }
        refill(GQ.nc[0], GQ.nc[1], Math.max(GQ.half[0], GQ.half[1]) * GQ.k + 20);
        stats.push(`${Math.round(opened)} m of frontage opened`);
      }
      // A frame at the gate hall: u along 观前街 eastward, v from its centre line into 玄妙观.
      const target = inPatchMap(GQ, 157, 241);
      let gate = null, gd = 8;
      for (const b of outBuildings) { const c = ringCentre(b.p), d = Math.hypot(c[0] - target[0], c[1] - target[1]); if (d < gd) { gd = d; gate = b; } }
      const q = nearest(gq, target[0], target[1]);
      let ux = q.tx, uy = q.ty;
      if (ux < 0) { ux = -ux; uy = -uy; }
      const vx = -uy, vy = ux;
      const F = (u, v) => [q.x + ux * u + vx * v, q.y + uy * u + vy * v];
      const toUV = (x, y) => [(x - q.x) * ux + (y - q.y) * uy, (x - q.x) * vx + (y - q.y) * vy];
      // Where a lane is at depth v, and its paving's edge on the court's side.
      const laneU = (name, v) => {
        for (const s of segsOf(name)) {
          const [ua, va] = toUV(s[0], s[1]), [ub, vb] = toUV(s[2], s[3]);
          if ((va - v) * (vb - v) <= 0 && va !== vb) return { u: ua + ((ub - ua) * (v - va)) / (vb - va), w: s[4] };
        }
        return null;
      };
      const half = q.w / 2;
      if (gate) {
        const [uc] = toUV(...ringCentre(gate.p));
        const { hl, hw, front } = GATE;
        // The map's footprint gives way to the hall drawn as it is (a passage through it, two storeys, 重檐).
        occFill([gate.p], 0, 0.8);
        spliceBuildings(outBuildings.indexOf(gate), 1);
        const [cx, cy] = F(uc, front + hw), ang = Math.atan2(uy, ux);
        templeHalls.push(r1(cx), r1(cy), Math.round(ang * 1000) / 1000, hl, hw, nameIndex('玄妙观'));
        refill(cx, cy, 40);
        occFill([boxRing(cx, cy, ang, hl + 0.5, hw + 0.6)], 1, 0.8);
        // The forecourt: from 西脚门's paving to the Samsung shop, from 观前街's paving to the gate hall.
        const west = laneU('西脚门', front), east = laneU('东脚门', half + 4);
        if (west && east) {
          const u0 = west.u + west.w / 2 + APRON, shop0 = uc + hl + 4, shop1 = east.u - east.w / 2 - 0.3;
          const court = quad([F(u0, half + APRON), F(shop0, half + APRON), F(shop0, front + 0.3), F(u0, front + 0.3)]);
          addPlaza({ p: court.map(r1), pv: 1 });
          occFill([court], 1, 0.3);
          gqCourt.push(court);
          // The Samsung shop: one storey of glass at the corner of 东脚门.
          if (shop1 - shop0 > 6) {
            const sv0 = half + 0.3, sv1 = half + 0.3 + 8;
            const ring = quad([F(shop0, sv0), F(shop1, sv0), F(shop1, sv1), F(shop0, sv1)]).map(r1);
            addBuilding({ p: ring, h: 4.6, s: STYLE.COMMERCIAL });
            occFill([ring], 1, 0.3);
          }
          // Yellow walls in line with the hall's front, and the gates through them into the lanes.
          gqWalls.push(...F(u0 - APRON + 0.3, front + 0.3), ...F(uc - hl, front + 0.3), 1);
          gqWalls.push(...F(uc + hl, front + 0.3), ...F(shop0, front + 0.3), 1);
          for (const [name, lane] of [['西脚门', west], ['东脚门', laneU('东脚门', front + 0.3)]]) {
            if (!lane) continue;
            const [x, y] = F(lane.u, front + 0.3);
            archways.push(r1(x), r1(y), Math.round(ang * 1000) / 1000, r1(lane.w + 1.4), 1);
            stats.push(name);
          }
        }
      }
      // 三清殿 by its real place; the building that carries its name in the map is the white block behind.
      const hallAt = inPatchMap(GQ, 143, 334);
      let hall = null, hd = 12;
      for (const b of outBuildings) {
        const c = ringCentre(b.p), d = Math.hypot(c[0] - hallAt[0], c[1] - hallAt[1]);
        if (d < hd && Math.abs(signedArea(unflat(b.p))) > 300) { hd = d; hall = b; }
      }
      if (hall) {
        const n = nameIndex('三清殿');
        for (const b of outBuildings) {
          if (b === hall || b.n !== n) continue;
          delete b.n;
          delete b.g;
          b.s = STYLE.TRADITIONAL;
          b.h = 7.0;
          b.ns = 1;
        }
        hall.n = n;
        // The court between the gate hall and 三清殿, paved, its trees standing in it.
        if (gate) {
          let v1 = Infinity;
          for (let i = 0; i < hall.p.length; i += 2) v1 = Math.min(v1, toUV(hall.p[i], hall.p[i + 1])[1]);
          const v0 = GATE.front + 2 * GATE.hw + 0.3;
          const lane = (name, v, s) => { const l = laneU(name, v); return l ? l.u + s * (l.w / 2 + APRON) : null; };
          const corners = [lane('西脚门', v0, 1), lane('东脚门', v0, -1), lane('东脚门', v1, -1), lane('西脚门', v1, 1)];
          if (corners.every((c) => c != null)) {
            const court = quad([F(corners[0], v0), F(corners[1], v0), F(corners[2], v1), F(corners[3], v1)]);
            addPlaza({ p: court.map(r1), pv: 1 });
            // Its trees (B243; 卫星图 xmg_sat_z19, Commons sq_commons_03 _08 2013): a dozen and a half old camphors, their
            // trunks limed, in clumps either side of the way up the middle and a row along the gate hall's back; two young
            // ginkgos before 三清殿's terrace. Placed as the real court's (u across from its axis, v north from the gate
            // hall's back, metres), shrunk to this court (0.7 across, 0.81 deep); none on the way up the middle (|u| < 4),
            // none within 3 m of the lanes' paving or of the terrace (16.45 m south of the hall's middle, sanqing.glb).
            const axis = templeHalls.length ? (toUV(...ringCentre(hall.p))[0] + toUV(templeHalls[0], templeHalls[1])[0]) / 2 : toUV(...ringCentre(hall.p))[0];
            const terrace = (hall.g ? toUV(hall.g[0], hall.g[1])[1] : toUV(...ringCentre(hall.p))[1]) - 16.45;
            const OLD = [[-27, 36], [-17, 23], [-29, 20], [-14, 38], [-7.5, 47], [-7.5, 26], [19, 46], [24, 33], [17, 28], [29, 41], [-32, 8], [-17, 8], [9, 13], [22, 13]];
            const YOUNG = [[-22, 61], [18, 65]];
            let k = 0;
            for (const [ur, vr, young] of [...OLD.map((t) => [...t, false]), ...YOUNG.map((t) => [...t, true])]) {
              const u = axis + ur * 0.7, v = v0 + vr * 0.81;
              const uw = lane('西脚门', v, 1), ue = lane('东脚门', v, -1);
              if (uw == null || ue == null || u < uw + 3 || u > ue - 3 || v > terrace - 3 || Math.abs(u - axis) < 4) continue;
              const [x, y] = F(u, v), h = hash01(++k * 17 + 4);
              gqTrees.push(r1(x), r1(y), young ? Math.round((0.9 + h * 0.15) * 100) / 100 : Math.round((1.55 + h * 0.3) * 100) / 100, young ? TREE.GINKGO : TREE.CAMPHOR_STREET);
            }
          }
        }
      }
      // The old halls along the lanes beside the court: the map's height data has some of them as glass blocks.
      let halls = 0;
      for (const b of outBuildings) {
        if (b.s !== STYLE.MODERN && b.s !== STYLE.COMMERCIAL) continue;
        const [x, y] = ringCentre(b.p);
        if (Math.abs(x - GQ.nc[0]) > GQ.half[0] * GQ.k || Math.abs(y - GQ.nc[1]) > GQ.half[1] * GQ.k || toUV(x, y)[1] < half + 9) continue;
        b.s = STYLE.TRADITIONAL;
        b.h = Math.min(b.h, 7.2);
        delete b.g;
        halls++;
      }
      stats.push(`${halls} halls`);
    }

    // 北局: 人民商场 between its four streets, 开明大戏院 south of 第一天门.
    const tj = segsOf('太监弄'), bj = segsOf('北局'), smz = segsOf('邵磨针巷'), bj1 = segsOf('北局一弄'), dy = segsOf('第一天门'), frf = segsOf('富仁坊巷');
    // The passage from 太监弄 down to 北局 along 人民商场's east side: an unnamed pedestrian way between the two.
    const pass = kept.filter((r) => r.k === 3 && !nameOf(r.n) && nearest(tj, r.p[0], r.p[1])?.d < 2 && nearest(bj, r.p[r.p.length - 2], r.p[r.p.length - 1])?.d < 2)
      .flatMap((r) => { const out = []; for (let j = 0; j + 3 < r.p.length; j += 2) out.push([...r.p.slice(j, j + 4), r.w, r]); return out; });
    // A street's building line on the side of (x, y): the back of its pavement, or just off its paving.
    const lineOff = (segs, x, y) => { const q = nearest(segs, x, y); return edgeLine(segs, x, y, q.w / 2 + frontOf(q.r)); };
    if (tj.length && bj.length && smz.length && pass.length) {
      const mid = (s) => [(s[0][0] + s[0][2]) / 2, (s[0][1] + s[0][3]) / 2];
      const [px, py] = mid(pass), [sx, sy] = nearest(smz, px, py) ? [nearest(smz, px, py).x, nearest(smz, px, py).y] : [px - 30, py];
      const cx = (px + sx) / 2, cy = (py + sy) / 2;
      const N = lineOff(tj, cx, cy), S = lineOff(bj, cx, cy), Wl = lineOff(smz, cx, cy), E = lineOff(pass, cx, cy);
      const ring = [meet(S, Wl), meet(S, E), meet(N, E), meet(N, Wl)];
      const area = Math.abs(signedArea(ring));
      if (area > 300 && area < 3000) {
        const p = ring.flat();
        addBuilding({ p, h: 21.6, s: STYLE.COMMERCIAL });
        occFill([p], 1, 0.3);
        // No name on it: the user had the department stores' names taken out (B72). (Only room held: the tables' rows clear
        // it; fillGaps.mjs builds the block, rows and core, ISSUES B244.)
        stats.push(`人民商场 ${Math.round(area)} m²`);
      }
    }
    // 第一天门's end on 北局一弄, and its way east.
    const dyStart = dy.length && bj1.length ? dy.flatMap((s) => [[s[0], s[1], s[2], s[3]], [s[2], s[3], s[0], s[1]]]).find((e) => nearest(bj1, e[0], e[1]).d < 1.5) : null;
    if (dyStart && frf.length) {
      const [x0, y0] = dyStart;
      let ex = dyStart[2] - x0, ey = dyStart[3] - y0;
      const el = Math.hypot(ex, ey); ex /= el; ey /= el;
      // A point inside the block: halfway from 第一天门 to 富仁坊巷, 15 m along.
      const probe = [x0 + ex * 15, y0 + ey * 15], back = nearest(frf, ...probe);
      const inside = [(probe[0] + back.x) / 2, (probe[1] + back.y) / 2];
      const N = lineOff(dy, ...inside), Sf = lineOff(frf, ...inside), Wl = lineOff(bj1, ...inside);
      // About half its real 76 m along 第一天门.
      const Ewall = [x0 + ex * 38, y0 + ey * 38, -ey, ex];
      // The theatre covers only the north half of the block (全景 2019-04, B152): its south wall is the core's south edge
      // (real y ≈ -28, warped), parallel to 第一天门; 观前公园 fills the rest down to 富仁坊巷's building line.
      const [sa, sb] = [warp(33.6, -28.1), warp(68.4, -28.4)];
      const Sm = [(sa[0] + sb[0]) / 2, (sa[1] + sb[1]) / 2];
      const dN = (pt) => (pt[0] - N[0]) * -N[3] + (pt[1] - N[1]) * N[2];
      const between = Math.sign(dN(Sm)) === Math.sign(dN(inside)) && Math.abs(dN(Sm)) > 12 && Math.abs(dN(Sm)) < Math.abs(dN([Sf[0], Sf[1]])) - 8;
      const S = between ? [Sm[0], Sm[1], N[2], N[3]] : Sf;
      if (between) {
        const park = [meet(S, Wl), meet(Sf, Wl), meet(Sf, Ewall), meet(S, Ewall)];
        kaimingPark.push((signedArea(park) > 0 ? park : park.slice().reverse()).flat());
        kaimingQuad.push(...park);
        occFill([kaimingPark[0]], 1, 0.3);
      } else stats.push('开明大戏院：核心南沿没落在两条街之间，照旧到富仁坊巷');
      const ring = [meet(N, Wl), meet(S, Wl), meet(S, Ewall), meet(N, Ewall)];
      const area = Math.abs(signedArea(ring));
      if (area > 300 && area < 2500) {
        const p = ring.flat();
        addBuilding({ p, h: 16.6, s: STYLE.COMMERCIAL, n: nameIndex('开明大戏院') });
        occFill([p], 1, 0.3);
        const ccwRing = signedArea(ring) > 0 ? ring : ring.slice().reverse();
        for (let i = 0; i < 4; i++) {
          const a = ccwRing[i], b = ccwRing[(i + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const n = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
          if (nearest(dy, (a[0] + b[0]) / 2 + n[0] * 4, (a[1] + b[1]) / 2 + n[1] * 4).d < 4) gqNames.push({ a, b, n, name: '开明大戏院', style: SIGN.RED_LETTERS, bottom: 16.6 - 3.6 });
        }
        stats.push(`开明大戏院 ${Math.round(area)} m²`);
      }
    }
    // 北局's square: paved like the streets round it.
    if (pass.length && bj1.length) for (const pl of plazas) {
      const [x, y] = ringCentre(pl.p);
      if (nearest(pass, x, y).d < 25 && nearest(bj1, x, y).d < 25 && nearest(tj, x, y).d < 30) { pl.pv = 1; stats.push('北局 square'); }
    }

    // Stone archways: in the mouths of 宫巷 and 大成坊, a little way in from 观前街, and across 观前街 west of 醋坊桥.
    const into = (name, d) => {
      const segs = segsOf(name);
      if (!segs.length || !gq.length) return null;
      // The lane's end on 观前街, and the way into it.
      let best = null;
      for (const s of segs) for (const [i, j] of [[0, 2], [2, 0]]) {
        const q = nearest(gq, s[i], s[i + 1]);
        if (!best || q.d < best.d) best = { d: q.d, x: s[i], y: s[i + 1], tx: s[j] - s[i], ty: s[j + 1] - s[i + 1], w: s[4], r: s[5] };
      }
      if (best.d > 2) return null;
      // The road table may have cut the lane where its paving stops and cars begin (大成坊 R65): the archway
      // stands on the paved end, its middle posts 3.5 m short of the carriageway beyond.
      if (best.r.k >= 3 || (best.r.s ?? 0) >= 3) {
        let len = 0;
        for (let j = 0; j + 3 < best.r.p.length; j += 2) len += Math.hypot(best.r.p[j + 2] - best.r.p[j], best.r.p[j + 3] - best.r.p[j + 1]);
        const onward = kept.some((o) => o !== best.r && nameOf(o.n) === name && !(o.k >= 3 || (o.s ?? 0) >= 3));
        if (onward && len < d + 3.5) d = Math.max(len - 3.5, 2);
      }
      const l = Math.hypot(best.tx, best.ty);
      return { x: best.x + (best.tx / l) * d, y: best.y + (best.ty / l) * d, ang: Math.atan2(best.tx, -best.ty), w: best.w };
    };
    for (const [name, d] of [['宫巷', 9], ['大成坊', 13]]) {
      const a = into(name, d);
      if (!a) continue;
      archways.push(r1(a.x), r1(a.y), Math.round(a.ang * 1000) / 1000, r1(a.w + 1.6), 0);
      stats.push(`牌坊 ${name}`);
    }
    const bridge = kept.find((r) => nameOf(r.n) === '观前街' && r.b);
    if (bridge) {
      // The bridge's west end, and 12 m on along 观前街 away from it.
      const ends = [[bridge.p[0], bridge.p[1]], [bridge.p[bridge.p.length - 2], bridge.p[bridge.p.length - 1]]].sort((a, b) => a[0] - b[0]);
      const q = nearest(gq.filter((s) => !(Math.min(s[0], s[2]) >= ends[0][0] - 0.1 && Math.max(s[0], s[2]) <= ends[1][0] + 0.1)), ends[0][0] - 12, ends[0][1]);
      if (q) {
        archways.push(r1(q.x), r1(q.y), Math.round(Math.atan2(q.tx, -q.ty) * 1000) / 1000, r1(q.w + 0.4), 0);
        stats.push('牌坊 醋坊桥');
      }
    }
    // 观前街's west mouth on 人民路 (百度全景 2022-09, 0900290012220908124935114AP h120; ISSUES B225): a 牌坊 taken apart, in
    // front of 美罗: in the middle a stone gate of two posts and one opening, gilt characters on its lintel, and either
    // side of it two lone carved posts, each with a short cross-piece, standing loose; a few metres in behind the balls.
    {
      const rm = segsOf('人民路', (r) => r.k <= 1);
      const west = gq.reduce((a, s) => (Math.min(s[0], s[2]) < Math.min(a[0], a[2]) ? s : a), gq[0]);
      if (west && rm.length) {
        const [ax, ay, bx, by] = west[0] <= west[2] ? west.slice(0, 4) : [west[2], west[3], west[0], west[1]];
        const L = Math.hypot(bx - ax, by - ay), tx = (bx - ax) / L, ty = (by - ay) / L;
        // Clear of 人民路's carriageway and pavement, the threshold and the balls (pavedStreets.ts: 0.5 m and 1.2 m in), and 4 m more.
        for (let d = 0; d < L; d += 0.5) {
          const x = ax + tx * d, y = ay + ty * d, q = nearest(rm, x, y);
          if (q.d < q.w / 2 + frontOf(q.r) + 1.7 + 4) continue;
          const ang = Math.round(Math.atan2(tx, -ty) * 1000) / 1000, half = west[4] / 2;
          archways.push(r1(x), r1(y), ang, 5.4, 2);
          // The lone posts (kind 3, `span` the cross-piece's length): two either side between the gate and the walls, about
          // 1.5 m apart and a metre apart along the street, the outer one 1.1 m short of the street's edge, room to walk by.
          const ux = Math.cos(ang), uy = Math.sin(ang);
          for (const [u, a] of [[-half + 1.1, -1], [-half + 2.5, 1], [half - 2.5, 1], [half - 1.1, -1]]) {
            archways.push(r1(x + ux * u + tx * a), r1(y + uy * u + ty * a), ang, 1.6, 3);
          }
          stats.push('牌坊 观前街西口（门和四根散柱）');
          break;
        }
      }
    }
    log(`[mini] 观前街: ${templeHalls.length ? '玄妙观 gate hall set back, ' : ''}${stats.join(', ')}; ${archways.length / 5} archways, ${gqTrees.length / 4} trees in the court`);
  }

  // A landmark patch keeps its ground for its own buildings, but where a profiled street runs through
  // one, the strip beside the street is opened for the street's frontage, as along 观前街 above:
  // 北寺塔's patch reaches over 人民路 to the silk museum, and the 仿古 rows opposite the temple
  // (百度全景 2022), which the data doesn't have, were left a bare 60 m (ISSUES B29). What the patch
  // has there (its buildings, gardens, water, roads) stays taken.
  // The pedestrian streets are found again now the roads have their standards (`s`): 桃花坞大街 is a
  // street in the data, a pedestrian street by the standard (ISSUES B33).
  {
    const again = new Map(locateProfiles(kept, names).filter((L) => L.prof.walk).map((L) => [L.name, L]));
    for (let i = 0; i < profiled.length; i++) if (again.has(profiled[i].name)) profiled[i] = again.get(profiled[i].name);
    for (const [name, L] of again) if (!profiled.some((P) => P.name === name)) profiled.push(L);
  }
  const patchStrips = [];
  {
    const inside = (P, x, y) => Math.abs(x - P.nc[0]) < P.half[0] * P.k && Math.abs(y - P.nc[1]) < P.half[1] * P.k;
    const opened = new Map();
    for (const L of profiled) {
      if (L.prof.frontage === false || L.prof.walk) continue;
      for (const r of L.axis.own) {
        if (r.b || r.u) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4);
          const len = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / len, ny = (bx - ax) / len, h = r.w / 2;
          for (const side of [1, -1]) {
            const P = W.patches.find((Q) => inside(Q, (ax + bx) / 2 + nx * side * (h + 8), (ay + by) / 2 + ny * side * (h + 8)));
            if (!P) continue;
            const at = (t, o) => [ax + (bx - ax) * t + nx * side * o, ay + (by - ay) * t + ny * side * o];
            const strip = [...at(0, h + 0.3), ...at(1, h + 0.3), ...at(1, h + 20), ...at(0, h + 20)];
            occFill([strip], 0);
            patchStrips.push(strip);
            opened.set(P, (opened.get(P) ?? 0) + len);
          }
        }
      }
    }
    for (const P of opened.keys()) {
      const reach = Math.max(P.half[0], P.half[1]) * P.k + 30;
      const near = (p) => { for (let j = 0; j < p.length; j += 2) if (Math.hypot(p[j] - P.nc[0], p[j + 1] - P.nc[1]) < reach) return true; return false; };
      for (const r of kept) if (near(r.p)) occStroke(r.p, r.w / 2 + (r.k === 4 ? 0.3 : frontOf(r) - 0.2));
      for (const w of waterPolys) if (near(w.p)) occFill([w.p, ...(w.hl ?? [])], 1, 1.2);
      for (const g of green) if (near(g.p)) occFill([g.p, ...(g.hl ?? [])], 1, 0.8);
      for (const p of plazas) if (near(p.p)) occFill([p.p, ...(p.hl ?? [])], 1, 0.8);
      for (const b of outBuildings) if (near(b.p)) occFill([b.p], 1, 0.8);
      for (const [cx, cy, ang, hl, hw] of outHouses) if (Math.hypot(cx - P.nc[0], cy - P.nc[1]) < reach) occFill([boxRing(cx, cy, ang, hl, hw)], 1, 0.8);
    }
    log(`[mini] patches opened for profiled frontages: ${[...opened].map(([P, m]) => `${P.name} ${Math.round(m)} m`).join(', ') || 'none'}`);
  }

  // The profiled streets (人民路) get the frontages they really have, section by
  // section: malls, office blocks, white walk-ups, 仿古 rows, temple walls. They go
  // in before the real buildings and houses, which fill in round them.
  let frontage;
  /** The old estates' gates (B114), WorldData.estateGates. */
  const estateGates = [];
  /** Yellow box markings (R62), WorldData.yellowBoxes: x, y, angle, length, width each. */
  const yellowBoxes = [];
  /** A bridge's paved terraces beside its pavements (B3 fifth re-sweep), WorldData.bridgeWalks: x0, y0, x1, y1, half width each. */
  const bridgeWalks = [];
  /** Other road paint the panoramas show (B3 second re-sweep), WorldData.paintMarks: kind, x, y, angle, length, width each. */
  const paintMarks = [];
  /** Street finds laid down with the buildings (B3 fifth re-sweep: a block's lattice panels, a timber window, a stair), before `finds` exists. */
  const earlyFinds = [];
  /** 平江河's rowed tourist boats (B129), WorldData.rowBoats: { p: their way, pier: the landing }. */
  const rowBoats = [];
  /** The trees along 平江路's river side (B129), in its paving: added to the street trees as they are. */
  const pingjiangTrees = [];
  /** The scenic spots' main gates and the tour's landing spots (B126), WorldData.scenicGates. */
  const scenicGates = [];
  /** Yard walls laid before the courtyard walls are (the estates' walls along their lanes, B109). */
  const lateYardWalls = [];
  {
    const bodies = new Raster(gridBounds, 0.5);
    for (const b of outBuildings) bodies.fill([b.p], 1, 0.2);
    for (const [cx, cy, ang, hl, hw] of outHouses) bodies.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.2);
    for (const r of kept) bodies.strokeLine(r.p, r.w / 2 + 0.5);
    frontage = layFrontages(profiled, kept, names, {
      occ, boxRing, hash01, inTown: inTownNew, STYLE,
      poi: (name) => pois.find((p) => nameOf(p.n) === name) ?? null,
      wallClear: (ring) => !bodies.hits([ring]),
    });
    for (const b of frontage.buildings) addBuilding(b);
    frontage.walls.push(...gqWalls);
    // The strips go back to their patches: the shophouse rows and the houses that fill in later stay out
    // (behind 北寺塔's and 文庙's walls).
    for (const strip of patchStrips) occFill([strip]);
    log(`[mini] profiled frontages: ${frontage.buildings.length} buildings, ${frontage.walls.length / 5} wall pieces (m: ${JSON.stringify(frontage.stats)}), malls ${frontage.malls.map((m) => m.name).join(' ')}`);
  }


  fabric.sort((a, b) => b.prio - a.prio);
  const GAP = 0.8;
  let keptOsm = 0, keptHouses = 0;
  for (const f of fabric) {
    if (f.kind === 'osm') {
      const { b, c } = f;
      const cn = warp(c[0], c[1]);
      const th = rotation(c[0], c[1]);
      const p = moveFlat(b.p, c, cn, th);
      const hl = b.hl?.map((h) => moveFlat(h, c, cn, th));
      if (occ.hits([p], GAP)) continue;
      const o = {};
      if (b.g) { const [gx, gy] = rigid(b.g[0], b.g[1], c, cn, th); o.g = [r1(gx), r1(gy), Math.round((b.g[2] + th) * 1000) / 1000, ...b.g.slice(3)]; }
      if (b.pg) { const [gx, gy] = rigid(b.pg[0], b.pg[1], c, cn, th); o.pg = [r1(gx), r1(gy), ...b.pg.slice(2)]; }
      place(b, p, hl, o);
      occFill([p], 1, GAP);
      keptOsm++;
    } else {
      const [cx, cy, ang, hl, hw, h] = f.box;
      const [nx, ny] = warp(cx, cy);
      const na = Math.round((ang + rotation(cx, cy)) * 1000) / 1000;
      const ring = boxRing(nx, ny, na, hl, hw);
      if (occ.hits([ring], GAP)) continue;
      // (Measured on the streets too: the 1 m raster lets a corner onto a pavement, ISSUES R41.)
      if (intrusion(ring).d > STREET_TOL) continue;
      addHouse([r1(nx), r1(ny), na, hl, hw, h]);
      occFill([ring], 1, GAP);
      keptHouses++;
    }
  }
  log(`[mini] fabric buildings kept: ${keptOsm} OSM, ${keptHouses} houses (of ${fabric.length} candidates)`);

  // Shophouse rows: along the main roads, pedestrian streets and the named old
  // streets, the gaps between the real buildings that survived are filled with
  // houses standing right at the back of the pavement, side by side, so the
  // shopping streets read as continuous rows of shopfronts.
  // (Old lanes that are homes, not shops, in the panoramas (2015-2019, ISSUES B36): no rows along them.)
  const QUIET_LANES = new Set(['悬桥巷', '中张家巷', '醋库巷']);
  const vertexUse = new Map();
  for (const r of kept) for (let j = 0; j < r.p.length; j += 2) { const k = vkey(r.p[j], r.p[j + 1]); vertexUse.set(k, (vertexUse.get(k) ?? 0) + 1); }
  let rowHouses = 0;
  for (const r of kept) {
    if (r.u || r.b || r.m || !(r.k <= 1 || r.k === 3 || KEY_STREETS.has(nameOf(r.n))) || QUIET_LANES.has(nameOf(r.n))) continue;
    // The shopfronts stand at the back of the pavement (or at the edge of a street paved to the walls).
    const setback = frontOf(r);
    for (const side of [1, -1]) {
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4);
        const L = Math.hypot(bx - ax, by - ay);
        if (L < 8) continue;
        const dx = (bx - ax) / L, dy = (by - ay) / L;
        const nx = -dy * side, ny = dx * side;
        const ang = Math.round(Math.atan2(dy, dx) * 1000) / 1000;
        const t1 = L - ((vertexUse.get(vkey(bx, by)) ?? 0) > 1 ? 5 : 0.5);
        let t = (vertexUse.get(vkey(ax, ay)) ?? 0) > 1 ? 5 : 0.5;
        while (t < t1 - 3.5) {
          // Seeded by where the try stands (to the metre), not by a running count, so a change on one
          // street doesn't reshuffle the rows on every street after it (ISSUES B28).
          const rowSeed = (Math.imul(Math.round(ax + dx * t), 73856093) ^ Math.imul(Math.round(ay + dy * t), 19349663) ^ side) >>> 12;
          const w = Math.min(5 + hash01(rowSeed * 5 + 1) * 3.5, t1 - t);
          let placed = false;
          for (const depth of [9 + hash01(rowSeed * 5 + 2) * 4, 7, 5]) {
            const off = r.w / 2 + setback + depth / 2;
            const cx = ax + dx * (t + w / 2) + nx * off, cy = ay + dy * (t + w / 2) + ny * off;
            const ring = boxRing(cx, cy, ang, w / 2 - 0.1, depth / 2);
            if (occ.hits([ring], 0.1)) continue;
            // (Nor onto another street's pavement at a bend or a corner: the raster misses half a metre, ISSUES R41.)
            if (intrusion(ring).d > STREET_TOL) continue;
            const levels = hash01(rowSeed * 5 + 3) < 0.55 ? 2 : 3;
            addHouse([r1(cx), r1(cy), ang, r1(w / 2 - 0.1), r1(depth / 2), r1(levels * LEVEL_HEIGHT + 0.4)]);
            occFill([ring], 1, 0.25);
            rowHouses++;
            placed = true;
            break;
          }
          t += placed ? w : 1.5;
        }
      }
    }
  }
  log(`[mini] shophouse rows: ${rowHouses} houses along the shopping streets`);

  // Fill what is still open land near a street with small traditional houses:
  // first a lattice of full-size houses a little apart, then a finer one of
  // smaller houses and annexes packed closer, as the old town's houses stand
  // nearly wall to wall. Lanes (footways) count as streets to face.
  const streetSegs = new BoxGrid(40);
  for (const r of kept) {
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4);
      streetSegs.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), { ax, ay, bx, by, lane: r.k === 4 });
    }
  }
  // A lattice of tries; each house faces its nearest street and shrinks
  // a little if the full size doesn't fit.
  let infilled = 0, seed = 0;
  const infillPass = ({ spacing, gap, reach, sizes, length, width, onlyInTown }) => {
    for (let gx = bounds.minX + spacing / 2; gx < bounds.maxX; gx += spacing)
      for (let gy = bounds.minY + spacing / 2; gy < bounds.maxY; gy += spacing) {
        seed++;
        const rA = hash01(seed * 3 + 11), rB = hash01(seed * 3 + 12), rC = hash01(seed * 3 + 13);
        const cx = gx + (rA - 0.5) * spacing * 0.4, cy = gy + (rB - 0.5) * spacing * 0.4;
        if (occ.get(cx, cy)) continue;
        if (onlyInTown && !inTownNew(cx, cy)) continue;
        let best = null, bd = reach;
        for (const sg of streetSegs.near(cx, cy, reach)) {
          const d = closestOnSegment(cx, cy, sg.ax, sg.ay, sg.bx, sg.by)[2] + (sg.lane ? 4 : 0);
          if (d < bd) { bd = d; best = sg; }
        }
        if (!best) continue;
        const ang = Math.round(Math.atan2(best.by - best.ay, best.bx - best.ax) * 1000) / 1000;
        for (const k of sizes) {
          const hl = r1(((length[0] + rC * length[1]) / 2) * k), hw = r1(((width[0] + rA * width[1]) / 2) * k);
          if (hw < 1.6) break;
          const ring = boxRing(cx, cy, ang, hl, hw);
          if (occ.hits([ring], gap)) continue;
          // (The 1 m raster lets a corner slip half a metre onto a pavement: measured on the streets themselves, ISSUES R41.)
          if (intrusion(ring).d > STREET_TOL) continue;
          const levels = rB < 0.25 || k < 0.7 ? 1 : rB < 0.85 ? 2 : 3;
          addHouse([r1(cx), r1(cy), ang, hl, hw, r1(levels * LEVEL_HEIGHT + 0.4)]);
          occFill([ring], 1, gap);
          infilled++;
          break;
        }
      }
  };
  infillPass({ spacing: 7.5, gap: GAP, reach: 40, sizes: [1, 0.78, 0.6], length: [7, 4], width: [5.5, 2.5] });
  const firstPass = infilled;
  infillPass({ spacing: 4.5, gap: 0.4, reach: 60, sizes: [0.85, 0.66, 0.52], length: [6, 4], width: [5, 2.5], onlyInTown: true });
  log(`[mini] infill houses ${infilled} (${firstPass} in the first pass, ${infilled - firstPass} packed in closer)`);

  return { archways, gqNames, templeHalls, gqCourt, gqTrees, frontage, estateGates, yellowBoxes, bridgeWalks,
    paintMarks, earlyFinds, rowBoats, pingjiangTrees, scenicGates, lateYardWalls, vertexUse };
}
