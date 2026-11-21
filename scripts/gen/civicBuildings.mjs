// 医院、派出所、消防站 (B76).
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, warp, kept, nameOf, outBuildings, ringCentre, R9, intrusion, STREET_TOL, outHouses, frontage,
//   civicSites, addBuilding, nameIndex, pois, civicKeepOut, log, Raster, bounds, waterPolys, waterLines, boxRing, ccw
// Changes (what it changes itself; not what it hands to a function, nor a list's members): R9, civicSites, pois,
//   civicKeepOut, names (by nameIndex), outBuildings (by addBuilding)
// Gives: duty, dutyCars, streetBuildings, streetHouses
import { STYLE } from '../lib/streetscape.mjs';
import { frontOf } from '../lib/roadStandard.mjs';
import { closestOnSegment, pointInRing, r1, unflat } from '../lib/geometry.mjs';

export function civicBuildings(soFar) {
  const { lap, warp, kept, nameOf, outBuildings, ringCentre, R9, intrusion, STREET_TOL, outHouses, frontage,
    civicSites, addBuilding, nameIndex, pois, civicKeepOut, log, Raster, bounds, waterPolys, waterLines, boxRing, ccw } = soFar;
  lap('医院、派出所、消防站');
  // ---------- 医院、派出所、消防站 (ISSUES B76) ----------
  // Their own buildings as the 百度全景 shows them, outside only (the user, 10-18; what goes on inside is phase 7). The
  // compact map's frontages stand on the back of the pavement, so each is put up as the landmarks were (B60): a stretch of
  // the street's frontage at the real place cleared, the building set back behind a forecourt where the duty vehicles
  // park; no shops in it, white. What marks it out is drawn by dutySites.ts along the wall that faces the street (a
  // hospital's name on the roof in red, a red cross and 急诊; a police station's blue band with 公安 POLICE; the fire
  // station's blue canopy over red engine doors). `at`: the real place (full-size map metres), `street` the one it faces;
  // `size`: [along the street, deep, high, forecourt] (half size or so, as the blocks are). Police `look`: 1 the 观前 band
  // with the words, 2 blue bands only (大石头巷: no sign seen from the street).
  const DUTY_SITES = [
    // 十梓街 2020-03: a long white block behind a forecourt, the name in red characters along the roof, a red name wall.
    { k: 0, name: '苏州大学附属第一医院', at: [931, -745], street: '十梓街', size: [40, 16, 16, 11], cars: [0, 0], wall: true },
    // 道前街 2022-09: white and blue glass behind the camphors.
    { k: 0, name: '苏州市立医院', at: [-300, -895], street: '道前街', size: [30, 14, 19, 9], cars: [0] },
    // 白塔西路 2019-04: white with blue glass curtain walls above, railings, rows of e-bikes.
    { k: 0, name: '苏州市立医院东区', at: [186, 975], street: '白塔西路', size: [28, 14, 16, 8], cars: [0] },
    // 景德路 2020-03: low white blocks behind the trees and railings.
    { k: 0, name: '苏州大学附属儿童医院', at: [-1106, 45], street: '景德路', size: [28, 13, 15, 8], cars: [0] },
    // 西二路 2022-01: a tiled gatehouse, white blocks behind.
    { k: 0, name: '苏州市第五人民医院', at: [-368, -2248], street: '西二路', size: [26, 13, 15, 8], cars: [0] },
    // 皮市街 2019-04, by 白塔西路: three storeys of white, a blue band along the top of the ground floor, 公安, the badge, POLICE.
    { k: 1, name: '观前派出所', at: [-18, 872], street: '皮市街', size: [16, 10, 11, 5], cars: [1, 1], look: 1 },
    // 大石头巷 at 三山巷 2014, 2019: three storeys of white with blue bands at the floors (大石头巷21号, the city's list).
    { k: 1, name: '沧浪派出所', at: [-322, -580], street: '大石头巷', size: [14, 9, 10, 4.5], cars: [1], look: 2 },
    // 因果巷 2016-19: a five-storey white block, along its foot a blue canopy with 人民消防为人民 in red and the badge.
    { k: 2, name: '因果巷消防站', at: [-200, 446], street: '因果巷', size: [26, 12, 17, 8], cars: [2, 2] },
  ];
  const duty = [], dutyCars = [];
  {
    const KEEP = new Set([STYLE.PAGODA, STYLE.MUSEUM, STYLE.GARDEN, STYLE.PAVILION, STYLE.STATION]);
    const out = [];
    const rectOf = (o, u, r, u0, u1, w0, w1) => [[u0, w0], [u1, w0], [u1, w1], [u0, w1]].flatMap(([a, b]) => [o[0] + u[0] * a + r[0] * b, o[1] + u[1] * a + r[1] * b]).map(r1);
    for (const site of DUTY_SITES) {
      const [mx, my] = warp(...site.at);
      let st = null;
      for (const r of kept) {
        if (nameOf(r.n) !== site.street || r.k > 2 || r.b) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4), [px, py, d] = closestOnSegment(mx, my, ax, ay, bx, by);
          if (!st || d < st.d) { const L = Math.hypot(bx - ax, by - ay) || 1; st = { x: px, y: py, d, ux: (bx - ax) / L, uy: (by - ay) / L, reach: r.w / 2 + frontOf(r) }; }
        }
      }
      if (!st) { out.push(`${site.name} 找不到${site.street}`); continue; }
      // Frame: u along the street, r away from it toward the site (the street then on the facade's right, looking along u... set below).
      let u = [st.ux, st.uy], r = [-st.uy, st.ux];
      if ((mx - st.x) * r[0] + (my - st.y) * r[1] < 0) r = [-r[0], -r[1]];
      let o = [st.x, st.y];
      let [W, D, H, F] = site.size, placed = null;
      // (Where a 现实表's 楼 row has already put the house the panorama shows on the site's front, the sign goes on that
      // house and no box is put down in front of the table's: 苏州市立医院东区's box, shrunk to 7×8 m, stood in 白塔西路 9's
      // 15 m forecourt before the table's own hospital block, r9.)
      {
        const R0 = unflat(rectOf(o, u, r, -W / 2, W / 2, st.reach + 0.3, st.reach + 0.3 + F + D + 10));
        const tb = outBuildings.filter((q) => !q.gone && q.tr && pointInRing(ringCentre(q.p), R0)).map((q) => [q, Math.hypot(ringCentre(q.p)[0] - mx, ringCentre(q.p)[1] - my)]).sort((p, q) => p[1] - q[1])[0]?.[0];
        if (tb) {
          const UW = unflat(tb.p).map(([x, y]) => [(x - st.x) * u[0] + (y - st.y) * u[1], (x - st.x) * r[0] + (y - st.y) * r[1]]);
          const ua = Math.min(...UW.map((q) => q[0])), ub = Math.max(...UW.map((q) => q[0])), wb = Math.min(...UW.map((q) => q[1]));
          o = [st.x + u[0] * (ua + ub) / 2, st.y + u[1] * (ua + ub) / 2];
          W = ub - ua + 1; F = Math.max(0, wb - st.reach - 0.3); D = Math.max(...UW.map((q) => q[1])) - wb; H = tb.h;
          placed = { plot: null, body: null, wb, w1: wb + D, w0: st.reach + 0.3, onTable: tb.tr };
          R9.dutyYield++;
        }
      }
      // Shrink till it fits, sliding along the street up to 9 m first: the plot off every street, the building clear of
      // what is kept (landmarks, other sites).
      for (let k = 0; k < 8 && !placed; k++) for (const slide of [0, 3, -3, 6, -6, 9, -9]) {
        if (placed) break;
        const w0 = st.reach + 0.3, wb = w0 + F, w1 = wb + D;
        o = [st.x + u[0] * slide, st.y + u[1] * slide];
        const plot = rectOf(o, u, r, -W / 2, W / 2, w0, w1), body = rectOf(o, u, r, -W / 2 + 0.5, W / 2 - 0.5, wb, w1);
        const R = unflat(plot);
        const clash = outBuildings.some((q) => !q.gone && (KEEP.has(q.s) || q.civic) && unflat(q.p).some((pt) => pointInRing(pt, R)));
        if (intrusion(body).d <= STREET_TOL && intrusion(plot).d <= 1.0 && !clash) placed = { plot, body, wb, w1, w0 };
        else if (slide === -9) { W -= 3; D = Math.max(8, D - 1); F = Math.max(site.k === 1 ? 4 : 6, F - 1); }
      }
      if (!placed) { out.push(`${site.name} 放不下`); continue; }
      // Clear the plot: buildings and houses whose centres are in it, the frontage's street walls.
      let cleared = 0;
      if (placed.plot) {
        const R = unflat(placed.plot);
        for (const b of outBuildings) if (!b.gone && !KEEP.has(b.s) && !b.civic && pointInRing(ringCentre(b.p), R)) { b.gone = true; cleared++; }
        for (const h of outHouses) if (!h.gone && pointInRing([h[0], h[1]], R)) { h.gone = true; cleared++; }
        const fw = frontage.walls;
        for (let i = fw.length - 5; i >= 0; i -= 5) if (pointInRing([(fw[i] + fw[i + 2]) / 2, (fw[i + 1] + fw[i + 3]) / 2], R)) fw.splice(i, 5);
        civicSites.push(placed.plot);
        addBuilding({ p: placed.body, h: H, s: STYLE.MODERN, ns: 1, wt: 1, civic: true });
      }
      // The facade: the body's street side, a→b with the street on its right.
      const half = W / 2 - 0.5;
      let a = [o[0] + u[0] * -half + r[0] * placed.wb, o[1] + u[1] * -half + r[1] * placed.wb], c = [o[0] + u[0] * half + r[0] * placed.wb, o[1] + u[1] * half + r[1] * placed.wb];
      // Right of a→b is (dy, -dx): that must point back to the street (-r).
      if ((c[1] - a[1]) * -r[0] + -(c[0] - a[0]) * -r[1] < 0) [a, c] = [c, a];
      const rec = { k: site.k, n: nameIndex(site.name), f: [...a, ...c].map(r1), h: H, d: r1(F + 0.3) };
      if (site.look) rec.l = site.look;
      if (site.wall) rec.w = 1;
      duty.push(rec);
      // The duty vehicles in the forecourt, nose along the street, side by side from the middle.
      const fu = [(c[0] - a[0]) / (2 * half), (c[1] - a[1]) / (2 * half)];
      let parked = 0;
      const slots = site.cars.length === 1 ? [0] : [-4, 4, -11, 11];
      site.cars.forEach((kind, i) => {
        const su = slots[i], hl = kind === 1 ? 2.5 : 3.2;
        if (Math.abs(su) + hl > half) return;
        // (A forecourt under 5 m leaves no room to get in at the door beside the wall: none parked there, 大石头巷.)
        const wc = placed.wb - (kind === 1 ? 2.4 : 2.7);
        if (placed.wb - placed.w0 < 5 || wc - 1.3 < placed.w0) return;
        const cx = o[0] + u[0] * su + r[0] * wc, cy = o[1] + u[1] * su + r[1] * wc;
        dutyCars.push(r1(cx), r1(cy), Math.round(Math.atan2(fu[1], fu[0]) * 1000) / 1000, kind);
        parked++;
      });
      // On the minimap and in the corner's place name when near (not on the T tour).
      pois.push({ n: rec.n, x: r1((a[0] + c[0]) / 2 - r[0] * 2), y: r1((a[1] + c[1]) / 2 - r[1] * 2), k: 'duty' });
      // Nothing of the streetscape's in the forecourt (trees, lamps, parked bikes and cars).
      civicKeepOut.push(rectOf(o, u, r, -W / 2, W / 2, placed.w0 - 0.2, placed.wb));
      out.push(`${site.name} ${placed.onTable ? `挂在现实表的楼 ${placed.onTable} 上、` : ''}${Math.round(W)}×${Math.round(D)} m、${H} m 高、门前 ${r1(F)} m、清掉 ${cleared}、停车 ${parked}/${site.cars.length}`);
    }
    log(`[mini] 医院派出所消防站 (B76): ${out.join('；')}`);
  }
  // No house standing in the water (invariants.mjs 楼压水面, T47): a plain building or an infill house whose footprint is
  // over a quarter in a river, canal, moat or pond goes (the squeeze had pushed filler houses off the moat's and the
  // canals' banks). A house on the bank with its back wall at the edge keeps; a 现实表 house (tr), a named one, a garden
  // pavilion or a block over a lane (lf) is not dropped here: the invariant lists it.
  {
    const wetNow = new Raster(bounds, 0.5);
    for (const w of waterPolys) wetNow.fill([w.p, ...(w.hl ?? [])]);
    // (And the rivers drawn as lines, their width: the moat's south reach and the canals, as terrain.ts's water mask.)
    for (const l of waterLines) for (let i = 0; i + 3 < l.p.length; i += 2) wetNow.scanSeg(...l.p.slice(i, i + 4), l.w / 2, (k) => { wetNow.a[k] = 1; });
    const wetShare = (ring) => { let all = 0, n = 0; wetNow.scanRings([ring], (k) => { all++; if (wetNow.a[k]) n++; }); return { n: n * 0.25, share: all ? n / all : 0 }; };
    const tooWet = (ring) => { const w = wetShare(ring); return w.n >= 4 && w.share > 0.25; };
    let blocks = 0, houses = 0;
    for (const b of outBuildings) if (!b.gone && !b.tr && b.n == null && !b.lf && b.s !== STYLE.PAVILION && tooWet(b.p)) { b.gone = true; blocks++; }
    for (const h of outHouses) if (!h.gone && tooWet(boxRing(h[0], h[1], h[2], h[3], h[4]))) { h.gone = true; houses++; }
    log(`[mini] 压在水面上的楼去掉 ${blocks} 栋、小屋 ${houses} 间`);
  }
  // DICE_DROP=x,y (compact-map metres): drop the plain building nearest there, to see the rest of the town keep its
  // dice (scripts/dice-stable.mjs, ISSUES B134).
  if (process.env.DICE_DROP) {
    const [qx, qy] = process.env.DICE_DROP.split(',').map(Number);
    let best = null;
    for (const b of outBuildings) { if (b.gone || b.n != null || b.civic) continue; const [cx, cy] = ringCentre(b.p); const d = Math.hypot(cx - qx, cy - qy); if (!best || d < best.d) best = { b, d, c: [cx, cy] }; }
    best.b.gone = true; log(`[mini] DICE_DROP 删了 (${best.c.map((v) => v.toFixed(1))}) 序号 ${outBuildings.indexOf(best.b)}/${outBuildings.length}`);
  }
  const streetBuildings = outBuildings.map((b, i) => {
    b.p = ccw(b.p);
    return { id: i + 1, ring: unflat(b.p), holes: (b.hl ?? []).map(unflat), style: b.s, h: b.h, name: nameOf(b.n) || undefined, noShops: b.ns === 1, closed: b.cl === 1, openShops: b.so === 1, ...(b.tr ? { ownStreet: b.tr.slice(0, b.tr.indexOf(':')) } : {}), blank: b.bw === 1, keepStyle: !!b.tr, lifted: !!b.lf, out: b, ...(b.rh === 1 ? { zone: '仁恒仓街' } : {}), ...(b.d2cut ? { late: true } : {}) };
  }).filter((sb) => !sb.out.gone);
  const streetHouses = outHouses.map(([cx, cy, ang, hl, hw, h], i) => ({
    id: 1e6 + i, ring: unflat(boxRing(cx, cy, ang, hl, hw)), holes: [], style: STYLE.TRADITIONAL, h, obb: [cx, cy, ang, hl, hw], gone: outHouses[i].gone, ...(outHouses[i].d2cut ? { late: true } : {}),
  })).filter((sh) => !sh.gone);
  // (仁恒仓街's cleared buildings and houses go now they're numbered.)
  for (const list of [outBuildings, outHouses]) for (let i = list.length - 1; i >= 0; i--) if (list[i].gone) list.splice(i, 1);
  // The real shops (OSM), moved to where their walls went, keep their places as in the full-size
  // map; the other shops are drawn again here from each area's mix (lib/shopAssign.mjs).
  return { duty, dutyCars, streetBuildings, streetHouses };
}
