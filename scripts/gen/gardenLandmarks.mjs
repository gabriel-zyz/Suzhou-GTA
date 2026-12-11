// Landmarks (museum, station, halls), garden walls, paths, hills, planting and rockeries.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, green, inTownNew, ringCentre, nameOf, outHouses, spliceHouses, plazas, splicePlazas, pois,
//   outBuildings, r2, STATION, kept, log, Raster, gridBounds, boxRing, frontage, thin, wet, waterPolys, addRoad, spliceRoads
// Changes (what it changes itself; not what it hands to a function, nor a list's members): plazas (by splicePlazas),
//   outHouses (by spliceHouses), kept (by addRoad, spliceRoads: 拙政园's island paths)
// Gives: museumGate, gardenWalls, gardenGates, mounds, gardenTrees, rockeries
import { STYLE, TREE, TREE_STRIDE } from '../lib/streetscape.mjs';
import { frontOf } from '../lib/roadStandard.mjs';
import { BoxGrid, closestOnSegment, hash01, orientedBox, pointInRing, r1, signedArea, unflat } from '../lib/geometry.mjs';
import { MUSEUM_PARTS } from './data/gardenLandmarks.mjs';

export function gardenLandmarks(soFar) {
  const { lap, green, inTownNew, ringCentre, nameOf, outHouses, spliceHouses, plazas, splicePlazas, pois,
    outBuildings, r2, STATION, kept, log, Raster, gridBounds, boxRing, frontage, thin, wet, waterPolys, addRoad, spliceRoads } = soFar;
  lap('landmarks');
  // ---------- landmarks: the museum, the station, garden halls, temple halls ----------

  const polyArea = (p) => Math.abs(signedArea(unflat(p)));
  // The walled gardens: the named classical gardens (OSM leisure=garden) inside the town.
  const gardens = green
    .filter((g) => g.k === 1 && g.n != null && polyArea(g.p) >= 700 && inTownNew(...ringCentre(g.p)))
    .map((g) => ({ name: nameOf(g.n), n: g.n, ring: signedArea(unflat(g.p)) > 0 ? unflat(g.p) : unflat(g.p).reverse() }));
  const gardenAt = (x, y) => gardens.find((G) => pointInRing([x, y], G.ring)) ?? null;
  // Garden grounds are open and green: no generated houses in them, and no paved areas over them.
  for (let i = outHouses.length - 1; i >= 0; i--) if (gardenAt(outHouses[i][0], outHouses[i][1])) spliceHouses(i, 1);
  for (let i = plazas.length - 1; i >= 0; i--) if (gardenAt(...ringCentre(plazas[i].p))) splicePlazas(i, 1);

  const museumPoi = pois.find((p) => nameOf(p.n) === '苏州博物馆');
  let museumBox = null;
  for (const b of outBuildings) {
    if (!museumPoi || !MUSEUM_PARTS.has(nameOf(b.n))) continue;
    const [cx, cy] = ringCentre(b.p);
    if (Math.hypot(cx - museumPoi.x, cy - museumPoi.y) > 90) continue;
    museumBox ??= [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < b.p.length; i += 2) {
      museumBox[0] = Math.min(museumBox[0], b.p[i] - 6); museumBox[1] = Math.min(museumBox[1], b.p[i + 1] - 6);
      museumBox[2] = Math.max(museumBox[2], b.p[i] + 6); museumBox[3] = Math.max(museumBox[3], b.p[i + 1] + 6);
    }
  }
  const roofBox = (b, kind) => {
    // A pitched roof over the oriented box, if the footprint fills most of it.
    const o = orientedBox(unflat(b.p));
    if (polyArea(b.p) / (4 * o.hl * o.hw) < 0.75) return undefined;
    return [r1(o.cx), r1(o.cy), Math.round(o.ang * 1000) / 1000, r2(o.hl), r2(o.hw), kind];
  };
  const landmarkCounts = { museum: 0, station: 0, hall: 0, pavilion: 0, temple: 0 };
  for (const b of outBuildings) {
    const name = nameOf(b.n);
    const [cx, cy] = ringCentre(b.p);
    const G = gardenAt(cx, cy);
    if (museumBox && !G && cx > museumBox[0] && cx < museumBox[2] && cy > museumBox[1] && cy < museumBox[3]) {
      b.s = STYLE.MUSEUM;
      // Low white galleries round the courtyards; the entrance hall rises above them.
      b.h = name === '中央大厅' ? 9 : Math.min(Math.max(b.h, 4.5), 7.5);
      b.g ??= roofBox(b, 1);
      if (b.g) b.g[5] = 1;
      landmarkCounts.museum++;
    } else if (name === STATION) {
      b.s = STYLE.STATION;
      landmarkCounts.station++;
    } else if ((name === '大成殿' && Math.hypot(cx - (pois.find((p) => nameOf(p.n) === '苏州文庙')?.x ?? 1e9), cy - (pois.find((p) => nameOf(p.n) === '苏州文庙')?.y ?? 1e9)) < 90) || name === '三清殿') {
      // The great halls of 文庙 and 玄妙观: double eaves (重檐), hipped on 大成殿, hip-and-gable on 三清殿 (5).
      b.s = STYLE.TEMPLE;
      b.h = Math.max(b.h, 7.5);
      b.g ??= roofBox(b, 2);
      if (b.g) b.g[5] = name === '三清殿' ? 5 : 2;
      landmarkCounts.temple++;
    } else if (G && (b.s === STYLE.MODERN || b.s === STYLE.COMMERCIAL)) {
      // Height data puts a few tall blocks inside the gardens; they are garden halls, two storeys at most.
      b.s = STYLE.GARDEN;
      b.h = Math.min(b.h, 6.8);
      b.g = roofBox(b, 3) ?? b.g;
      if (b.g) b.g[5] = 3;
      landmarkCounts.hall++;
    } else if (G && b.s === STYLE.TRADITIONAL) {
      if (name.endsWith('亭') || (!name && polyArea(b.p) < 20)) {
        b.s = STYLE.PAVILION;
        landmarkCounts.pavilion++;
      } else {
        // Garden halls: lattice doors and hip-and-gable roofs with upswept corners (歇山, 飞檐).
        b.s = STYLE.GARDEN;
        b.g ??= roofBox(b, 3);
        if (b.g) b.g[5] = 3;
        landmarkCounts.hall++;
      }
    } else if (name === '尊经阁') {
      b.s = STYLE.TEMPLE;
      if (b.g) b.g[5] = 3;
    }
  }
  // 沧浪亭 (二级清单「沧浪亭」, ISSUES B247): the halls along the pond's south bank are all one storey (百度全景 沧浪亭街
  // 2019-04, 2022-09: west_2022-09_h200_z50, fulang_2019_h215_z45). The core has these four at 6.8 m (its own height, s 0:
  // the TRADITIONAL → GARDEN branch above keeps it; not the 6.8 cap of the MODERN one): the three west of the gate a row of
  // one-storey halls under plain two-slope roofs, no swept corners (Gable); 面水轩 east of it a one-storey hall with a
  // hip-and-gable roof (HipGable). Only these, picked by place: the north edge of the garden, its pond's south bank.
  {
    const G = gardens.find((g) => g.name === '沧浪亭');
    const hit = [];
    for (const b of G ? outBuildings : []) {
      if (b.gone || b.s !== STYLE.GARDEN || b.h <= 4) continue;
      const [cx, cy] = ringCentre(b.p);
      if (!pointInRing([cx, cy], G.ring) || cy < -872 || cy > -860 || cx < 15 || cx > 75) continue;
      b.h = 3.6;
      if (b.g) b.g[5] = nameOf(b.n) === '面水轩' ? 3 : 0;
      hit.push(`${nameOf(b.n) || '无名'}(${r1(cx)},${r1(cy)})`);
    }
    log(`[mini] 沧浪亭 沿水几栋改单层 ${hit.length} 栋: ${hit.join(' ')}${hit.length === 4 ? '' : ' (应为 4 栋)'} (B247)`);
    // West of the garden to the pond's west end the row of houses on the water is one storey too (westend_2019_h170,
    // street_2019_h100; judges b1 第 7 项: two of them 6.8 m). Outside 沧浪亭's ring, inside 可园's reach as well (B247 第二批).
    const west = [];
    for (const h of G ? outHouses : []) {
      if (h[5] <= 4 || h[0] < -5 || h[0] > 20 || h[1] < -876 || h[1] > -862) continue;
      h[5] = 3.6;
      west.push(`(${r1(h[0])},${r1(h[1])})`);
    }
    log(`[mini] 沧浪亭 西头沿水民居改单层 ${west.length} 栋: ${west.join(' ')} (B247 第二批)`);
    // Their ridges run along the water, eaves to it (westend_2019_h170, street_2019_h100: one long run of tiles and a flat
    // eave from the street, no gable facing the water; judges b2 门西·屋顶). A house's ridge runs along its box's u (the
    // half length hl): those whose u runs more north–south than east–west turn a quarter (u ← v, hl ↔ hw), the same box
    // (their fronts are worked out later, civicBuildings.mjs, from the box as it then stands). B247 第三批.
    const turned = [];
    for (const h of G ? outHouses : []) {
      if (h.gone || h[0] < -5 || h[0] > 20 || h[1] < -876 || h[1] > -862) continue;
      if (Math.abs(Math.sin(h[2])) <= Math.abs(Math.cos(h[2]))) continue;
      h[2] = h[2] + Math.PI / 2 > Math.PI ? h[2] - Math.PI / 2 * 3 : h[2] + Math.PI / 2;
      [h[3], h[4]] = [h[4], h[3]];
      turned.push(`(${r1(h[0])},${r1(h[1])})`);
    }
    log(`[mini] 沧浪亭 西头沿水民居屋脊转成顺水 ${turned.length} 栋: ${turned.join(' ')} (B247 第三批)`);
  }
  // 网师园 (二级清单「网师园」, ISSUES B248): the office west of the north door at 网师巷's south end is a two-storey house
  // of plain whitewash, its gable to the lane, iron-barred windows upstairs, a timber door and a roller shutter below
  // (百度全景 2014-05 north_2014_h270_x915, north_2014_h240_x916, north_2014_h262_z25_office: 苏州市网师园管理处). The core
  // has it as 办公楼 inside the garden, so the MODERN → GARDEN branch above made it a dark timber garden hall. Picked by
  // name inside 网师园's ring: a whitewashed town house (as 桃花坞大街's WHITE, scenicGatesAndCells.mjs), no shopfronts,
  // its ridge along its length (east–west) so its east gable faces the passage to the north door (wangshi.ts).
  {
    const G = gardens.find((g) => g.name === '网师园');
    const hit = [];
    for (const b of G ? outBuildings : []) {
      if (b.gone || nameOf(b.n) !== '办公楼') continue;
      const [cx, cy] = ringCentre(b.p);
      if (!pointInRing([cx, cy], G.ring)) continue;
      b.s = STYLE.TRADITIONAL;
      b.h = 6.8;
      b.wt = 1;
      b.ww = 1;
      b.nw = 1;
      b.ns = 1;
      delete b.od;
      if (b.g) b.g[5] = 0;
      hit.push(`(${r1(cx)},${r1(cy)})`);
    }
    log(`[mini] 网师园 北门西边管理处改两层白粉墙楼 ${hit.length} 栋: ${hit.join(' ')}${hit.length === 1 ? '' : ' (应为 1 栋)'} (B248)`);
  }
  // Churches keep their walls plain: no shopfronts on 圣约翰堂 or 救世堂 (玄妙观's gate hall had them too: ISSUES B12's scan).
  for (const b of outBuildings) if (/教堂|礼拜堂|救世堂|圣.+堂/.test(nameOf(b.n))) b.ns = 1;
  // The museum's main gate (主入口) faces 东北街: its box turned square to the street, the street on its -v side.
  let museumGate = null;
  {
    const b = outBuildings.find((q) => q.s === STYLE.MUSEUM && nameOf(q.n) === '主入口');
    const streetSegs = [];
    for (const r of kept) if (nameOf(r.n) === '东北街') for (let j = 0; j + 3 < r.p.length; j += 2) streetSegs.push([...r.p.slice(j, j + 4), r.w]);
    if (b && streetSegs.length) {
      const [cx, cy] = ringCentre(b.p);
      let best = null;
      for (const sg of streetSegs) { const q = closestOnSegment(cx, cy, sg[0], sg[1], sg[2], sg[3]); if (!best || q[2] < best.q[2]) best = { q, sg }; }
      const [ax, ay, bx, by, w] = best.sg;
      let ang = Math.atan2(by - ay, bx - ax);
      // -v must point at the street.
      const vx = -Math.sin(ang), vy = Math.cos(ang);
      if ((best.q[0] - cx) * vx + (best.q[1] - cy) * vy > 0) ang += Math.PI;
      const o = orientedBox(unflat(b.p));
      const hl = Math.max(5.5, Math.min(7, o.hl > o.hw ? o.hl : o.hw)), hw = 4.5;
      // Front 2.5 m back from the kerb, leaving a strip of paving before the doors.
      const off = w / 2 + 2.5 + hw;
      const gx = r1(best.q[0] - Math.sin(ang) * off), gy = r1(best.q[1] + Math.cos(ang) * off);
      const c = Math.cos(ang), sn = Math.sin(ang);
      const ring = [];
      for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) ring.push(r1(gx + u * c - v * sn), r1(gy + u * sn + v * c));
      b.p = ring;
      delete b.hl;
      b.h = 7.2;
      b.g = [gx, gy, Math.round(ang * 1000) / 1000, hl, hw, 4];
      museumGate = { x: gx, y: gy, ang, hl, hw };
    }
  }
  log(`[mini] landmarks ${JSON.stringify(landmarkCounts)}${museumBox ? `, museum ${museumBox.map(Math.round).join(',')}` : ''}${museumGate ? `, museum gate at ${museumGate.x},${museumGate.y}` : ''}`);

  lap('garden walls');
  // ---------- garden walls ----------
  // Each walled garden gets whitewashed walls along its outline wherever no
  // building stands on it (the halls make up the rest of the enclosure), open
  // only where a street or path crosses the outline. Those openings are gates:
  // people walk through, vehicles can't. The one nearest a street is the main
  // gate, with a gatehouse and the garden's name.
  const bld = new Raster(gridBounds, 0.5);
  for (const b of outBuildings) bld.fill([b.p], 1, 0.3);
  for (const [cx, cy, ang, hl, hw] of outHouses) bld.fill([boxRing(cx, cy, ang, hl, hw)], 1, 0.3);
  const segHit = (ax, ay, bx, by, cx, cy, dx, dy) => {
    const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
    if (Math.abs(d) < 1e-9) return -1;
    const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1;
  };
  const drivable = kept.filter((r) => r.k <= 3);
  // Streets with their pavements (not the gardens' own drives): where a garden's outline runs over one, the
  // wall stands back at the back of the pavement, inside the garden (B28: 拙政园 on 平家巷, 耦园 on 小新桥巷).
  const streetSegs2 = new BoxGrid(20);
  for (const r of drivable) {
    let outside = false;
    for (let j = 0; j < r.p.length && !outside; j += 2) if (!gardenAt(r.p[j], r.p[j + 1])) outside = true;
    if (!outside) continue;
    const reach = r.w / 2 + frontOf(r) + 0.2;
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4);
      streetSegs2.add(Math.min(ax, bx) - reach, Math.min(ay, by) - reach, Math.max(ax, bx) + reach, Math.max(ay, by) + reach, { ax, ay, bx, by, reach });
    }
  }
  /** (x, y) pushed straight out of every street it stands on, to the back of the pavement; null if that takes it more than 12 m. */
  const offStreets = (x, y) => {
    const x0 = x, y0 = y;
    for (let round = 0; round < 4; round++) {
      let moved = false;
      for (const sg of streetSegs2.near(x, y, 0)) {
        const [cx, cy, d] = closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by);
        if (d >= sg.reach) continue;
        // Straight out from the centre line (across it, for a point right on it: off to the garden's side is decided by the caller).
        const L = Math.hypot(sg.bx - sg.ax, sg.by - sg.ay) || 1;
        let ux = (x - cx) / (d || 1), uy = (y - cy) / (d || 1);
        if (d < 1e-6) { ux = -(sg.by - sg.ay) / L; uy = (sg.bx - sg.ax) / L; }
        x = cx + ux * sg.reach; y = cy + uy * sg.reach;
        moved = true;
      }
      if (!moved) break;
    }
    return Math.hypot(x - x0, y - y0) > 12 ? null : [x, y];
  };
  const wallPts = new BoxGrid(10);
  // The profiled streets' walled compounds (苏州中学) come first.
  const gardenWalls = [...frontage.gateWalls];
  const gardenGates = [];
  const WALL_STEP = 0.5;
  for (const G of gardens) {
    const ring = G.ring, n = ring.length;
    const cum = [0];
    for (let i = 0; i < n; i++) cum.push(cum[i] + Math.hypot(ring[(i + 1) % n][0] - ring[i][0], ring[(i + 1) % n][1] - ring[i][1]));
    const perimeter = cum[n];
    const at = (s) => {
      s = ((s % perimeter) + perimeter) % perimeter;
      let i = 0;
      while (i < n - 1 && cum[i + 1] < s) i++;
      const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % n];
      const L = cum[i + 1] - cum[i] || 1, t = (s - cum[i]) / L;
      return [ax + (bx - ax) * t, ay + (by - ay) * t, Math.atan2(by - ay, bx - ax)];
    };
    // Openings where streets and paths cross the outline.
    const gaps = [];
    for (const r of kept) {
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        for (let i = 0; i < n; i++) {
          const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % n];
          const t = segHit(ax, ay, bx, by, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3]);
          if (t < 0) continue;
          const s = cum[i] + t * (cum[i + 1] - cum[i]);
          gaps.push([s - r.w / 2 - 0.5, s + r.w / 2 + 0.5]);
        }
      }
    }
    // Score each opening by how near a street it opens onto; with none, open the outline where it comes nearest a street.
    const streetDist = (x, y) => {
      let d = Infinity;
      for (const r of drivable) for (let j = 0; j + 3 < r.p.length; j += 2) {
        if (Math.abs(r.p[j] - x) > 80 && Math.abs(r.p[j + 2] - x) > 80) continue;
        if (gardenAt((r.p[j] + r.p[j + 2]) / 2, (r.p[j + 1] + r.p[j + 3]) / 2) === G) continue;
        d = Math.min(d, closestOnSegment(x, y, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3])[2]);
      }
      return d;
    };
    if (!gaps.length) {
      let best = 0, bd = Infinity;
      for (let s = 0; s < perimeter; s += 2) {
        const [x, y] = at(s);
        if (bld.get(x, y)) continue;
        const d = streetDist(x, y);
        if (d < bd) { bd = d; best = s; }
      }
      gaps.push([best - 1.3, best + 1.3]);
    }
    gaps.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const g of gaps) {
      const last = merged[merged.length - 1];
      if (last && g[0] <= last[1] + 3) last[1] = Math.max(last[1], g[1]);
      else merged.push(g.slice());
    }
    let main = null, md = Infinity;
    for (const g of merged) {
      const [x, y] = at((g[0] + g[1]) / 2);
      const d = streetDist(x, y);
      if (d < md) { md = d; main = g; }
    }
    if (main && main[1] - main[0] < 2.6) { const m = (main[0] + main[1]) / 2; main[0] = m - 1.3; main[1] = m + 1.3; }
    const inGap = (s) => merged.some((g) => s >= g[0] && s <= g[1]) || merged.some((g) => s + perimeter >= g[0] && s + perimeter <= g[1]) || merged.some((g) => s - perimeter >= g[0] && s - perimeter <= g[1]);
    for (const g of merged) {
      let [x, y, ang] = at((g[0] + g[1]) / 2);
      // Off the street like the wall; a street running on through the garden gets no gate.
      const off = offStreets(x, y);
      if (!off || ((off[0] !== x || off[1] !== y) && !gardenAt(...off))) continue;
      [x, y] = off;
      gardenGates.push(r1(x), r1(y), Math.round(ang * 1000) / 1000, r1(g[1] - g[0]), g === main ? 1 : 0, G.n);
    }
    // The wall itself: runs of samples clear of buildings, water, gates and walls already built.
    let run = [];
    const flush = () => {
      if (run.length >= 4) {
        const pts = run.map((p) => [p[0], p[1]]);
        const keep = pts.map((_, i) => i === 0 || i === pts.length - 1);
        thin(pts, keep, 0, pts.length - 1, 0.05);
        const out = [];
        pts.forEach((p, i) => { if (keep[i]) out.push(r1(p[0]), r1(p[1])); });
        if (out.length >= 4) gardenWalls.push(out);
      }
      run = [];
    };
    // Start at an opening (or anywhere), so a run never wraps past the start.
    const s0 = merged.length ? merged[0][1] : 0;
    for (let k = 0; k <= Math.ceil(perimeter / WALL_STEP); k++) {
      const s = s0 + Math.min(k * WALL_STEP, perimeter);
      let [x, y] = at(s);
      const off = offStreets(x, y);
      // (Moved, it must have moved into the garden, not out across the street.)
      if (!off || ((off[0] !== x || off[1] !== y) && !gardenAt(...off))) { flush(); continue; }
      [x, y] = off;
      let dup = false;
      for (const q of wallPts.near(x, y, 0.8)) if (Math.hypot(q[0] - x, q[1] - y) < 0.8 && q[2] !== G) { dup = true; break; }
      if (inGap(s % perimeter) || bld.get(x, y) || wet.get(x, y) || dup) { flush(); continue; }
      run.push([x, y]);
      wallPts.add(x, y, x, y, [x, y, G]);
    }
    flush();
  }
  log(`[mini] garden walls: ${gardens.length} gardens, ${gardenWalls.length} runs (${Math.round(gardenWalls.reduce((s, p) => { for (let i = 0; i + 3 < p.length; i += 2) s += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); return s; }, 0))} m), ${gardenGates.length / 6} gates`);

  lap('garden paths and hills');
  // ---------- garden paths and hills ----------
  // The paths in the gardens are narrow stone ways (花街小径) under the trees, not lanes: 1.4 m, their bridges as they
  // were (ISSUES G13). And 沧浪亭's earth hill (土山, its pavilion on top, old trees all over it; the satellite, the
  // garden's own plan): a smooth mound inside the ring of paths round the pavilion, clear of the pond to the west and
  // the halls (面水轩 north, 清香馆 and 明道堂 south). [cx, cy, rx, ry, angle, height] each (Terrain.setMounds).
  const GARDEN_PATH = 1.4;
  const mounds = [];
  {
    let narrowed = 0;
    for (const r of kept) {
      if (r.k !== 4 || r.b || r.w <= GARDEN_PATH) continue;
      const mid = Math.floor(r.p.length / 4) * 2;
      if (!gardenAt(r.p[mid], r.p[mid + 1])) continue;
      r.w = GARDEN_PATH;
      narrowed++;
    }
    log(`[mini] garden paths narrowed to ${GARDEN_PATH} m: ${narrowed}`);
    // ---------- 拙政园岛上的路 (ISSUES B223, 用户 12-04) ----------
    // The 中部 islands were lawns ringed by paved loops (盲判第六轮 11 乙: 「像公园」); the real ones are rock-banked
    // and planted, one stone path over each (zz_ylj_01). The loops and spurs go; the way the tour takes stays, and the
    // big island, cut back on its south (waterAndGreen.mjs 拙政园水面), gets its path again further in. And any path of
    // the garden the new water now covers (the loop round 与谁同坐轩's knoll) is cut where it meets the water.
    {
      const LOOPS = [[199.8, 961.9], [195.7, 960.7], [186.2, 945.3], [212.2, 962.7], [218.5, 961.6]];
      const zz = gardens.find((G) => G.name === '拙政园');
      const near = (r, [x, y]) => r.p.some((v, i) => i % 2 === 0 && Math.hypot(v - x, r.p[i + 1] - y) < 0.6);
      let dropped = 0;
      for (let i = kept.length - 1; i >= 0; i--) {
        const r = kept[i];
        if (r.k !== 4 || r.b || !zz || gardenAt(r.p[0], r.p[1]) !== zz || !LOOPS.some((a) => near(r, a))) continue;
        spliceRoads(i, 1);
        dropped++;
      }
      addRoad({ k: 4, w: GARDEN_PATH, n: -1, p: [189.4, 947.9, 190.1, 949.0, 191.6, 952.4, 194.8, 954.2, 196.8, 955.9, 198.2, 957.4] });
      const ponds = waterPolys.map((w) => ({ ring: unflat(w.p), holes: (w.hl ?? []).map(unflat) }));
      const wetAt = (x, y) => ponds.some(({ ring, holes }) => pointInRing([x, y], ring) && !holes.some((h) => pointInRing([x, y], h)));
      let cut = 0;
      for (let i = kept.length - 1; i >= 0; i--) {
        const r = kept[i];
        if (r.k !== 4 || r.b || gardenAt(r.p[0], r.p[1]) !== zz) continue;
        const pts = unflat(r.p), dry = pts.map(([x, y]) => !wetAt(x, y));
        if (dry.every(Boolean)) continue;
        // The dry runs, each stopping a metre short of the water.
        const runs = [];
        let run = [];
        pts.forEach((q, j) => { if (dry[j]) run.push(q); else { if (run.length) runs.push(run); run = []; } });
        if (run.length) runs.push(run);
        const trim = (a) => {
          let len = 0;
          while (a.length > 1 && len < 1) { len += Math.hypot(a[a.length - 1][0] - a[a.length - 2][0], a[a.length - 1][1] - a[a.length - 2][1]); a.pop(); }
          return a;
        };
        const pieces = runs.map((a, j) => {
          if (j > 0 || !dry[0]) a.reverse(), trim(a), a.reverse();
          if (j < runs.length - 1 || !dry[dry.length - 1]) trim(a);
          return a;
        }).filter((a) => a.length >= 2);
        spliceRoads(i, 1, ...pieces.map((a) => ({ ...r, p: a.flat() })));
        cut++;
      }
      // The island's path on to the bridge to 待霜亭: the loop that led there went, and the bridge's west end stood on the
      // lawn 2.7 m off the path with the tour cutting across the bank to it (unstuck 游线碰墙, B223).
      // Laid after the cut: its end is the bridge's foot on the bank's edge, which the cut would take a metre off.
      // (In two, as it was: the bridge's deck runs on along the straightest path off its end for its first metre or so,
      // and one bent path carried the deck round the bend, its parapet folded across the way.)
      addRoad({ k: 4, w: GARDEN_PATH, n: -1, p: [206.4, 959.4, 206.9, 959.0, 207.3, 958.6, 207.6, 958.1, 208.0, 957.2] });
      addRoad({ k: 4, w: GARDEN_PATH, n: -1, p: [208.0, 957.2, 208.7, 957.5] });
      // The loop round 与谁同坐轩's knoll (cut above where the bay now runs round the 轩's front) ended a metre short of
      // the path to the 轩's north side; joined again at their old meeting by the water.
      addRoad({ k: 4, w: GARDEN_PATH, n: -1, p: [146.5, 945.7, 147.1, 945.3, 147.6, 945.0] });
      // The 直廊 by 倚虹亭 (zhuozheng_garden.py 中部的廊) carries the walk from the bridge head (247.8,928.3) north to by
      // 涵青亭: the path under it goes (the south stretch of the one from 梧竹幽居), and so does the court path's spur to
      // where 倚虹亭 stood and its east side under the gallery; the court path's north leg ends at the gallery's west edge.
      const at = (r, x, y) => { for (let j = 0; j < r.p.length; j += 2) if (Math.hypot(r.p[j] - x, r.p[j + 1] - y) < 0.15) return j; return -1; };
      const pathOf = (test, what) => {
        const found = kept.filter((r) => r.k === 4 && !r.b && test(r));
        if (found.length !== 1) throw new Error(`拙政园直廊: ${what} ${found.length} 条`);
        return found[0];
      };
      const along = pathOf((r) => at(r, 243.5, 948.1) >= 0 && at(r, 247.8, 928.3) === r.p.length - 2, '梧竹幽居南去的路');
      along.p = along.p.slice(0, at(along, 243.5, 948.1) + 2);
      const court = pathOf((r) => at(r, 243.1, 946.4) === 0 && Math.hypot(r.p.at(-2) - 244.5, r.p.at(-1) - 939.4) < 0.15, '海棠春坞外的环路');
      court.p = court.p.slice(at(court, 247.6, 925.1));
      log(`[mini] 拙政园岛上的路: ${dropped} loops and spurs dropped, 4 paths laid; ${cut} paths cut at the new water; 2 cut back under the 倚虹亭 gallery`);
    }
    const pavilion = outBuildings.find((b) => b.n != null && nameOf(b.n) === '沧浪亭');
    const G = gardens.find((g) => g.name === '沧浪亭');
    if (pavilion && G) {
      const [px, py] = ringCentre(pavilion.p);
      // Its long axis east-west like the garden's middle; the pavilion on its east shoulder, as it stands.
      mounds.push(r1(px - 4), r1(py + 0.5), 17, 10, 0.12, 4.5);
      log(`[mini] 沧浪亭 hill at ${r1(px - 4)},${r1(py + 0.5)}`);
    } else log('[mini] 沧浪亭 hill: pavilion or garden not found');
  }

  lap('garden planting and rockeries');
  // ---------- garden planting and rockeries ----------
  // The classical gardens are densely planted: bamboo along the white walls,
  // pines, maples and osmanthus between the halls, willows and maples by the
  // ponds, shrubs everywhere under them; and each has rockeries (假山), hills
  // of piled Taihu stone, most of all 狮子林.
  const gardenTrees = [];
  const rockeries = [];
  {
    const taken = new Raster(gridBounds, 0.5);
    for (const b of outBuildings) taken.fill([b.p], 1, 0.6);
    for (const w of waterPolys) taken.fill([w.p, ...(w.hl ?? [])], 1, 0.6);
    for (const w of gardenWalls) taken.strokeLine(w, 1.2);
    for (const r of kept) taken.strokeLine(r.p, r.w / 2 + (r.k === 4 ? 0.4 : 1));
    const nearWet = (x, y, d) => { for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d], [d * 0.7, d * 0.7], [-d * 0.7, d * 0.7], [d * 0.7, -d * 0.7], [-d * 0.7, -d * 0.7]]) if (wet.get(x + dx, y + dy)) return true; return false; };
    const distToRing = (x, y, ring) => {
      let d = Infinity;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) d = Math.min(d, closestOnSegment(x, y, ring[j][0], ring[j][1], ring[i][0], ring[i][1])[2]);
      return d;
    };
    const clearDisc = (x, y, r) => {
      const ring = [];
      for (let k = 0; k < 10; k++) ring.push(x + Math.cos((k / 10) * Math.PI * 2) * r, y + Math.sin((k / 10) * Math.PI * 2) * r);
      return !taken.hits([ring]);
    };
    const pickFrom = (list, u) => list[Math.min(list.length - 1, Math.floor(u * list.length))];
    const WALLSIDE = [TREE.BAMBOO, TREE.BAMBOO, TREE.BAMBOO, TREE.SHRUB, TREE.SHRUB, TREE.OSMANTHUS];
    // (Maples a few only: from above the real gardens are green all over in summer, ISSUES G12.)
    const POND = [TREE.WILLOW, TREE.WILLOW, TREE.MAPLE, TREE.PINE, TREE.OSMANTHUS, TREE.SHRUB, TREE.SHRUB];
    const OPEN = [TREE.PINE, TREE.MAPLE, TREE.OSMANTHUS, TREE.OSMANTHUS, TREE.OSMANTHUS, TREE.SHRUB, TREE.SHRUB, TREE.SHRUB, TREE.SHRUB, TREE.BAMBOO, TREE.BAMBOO];
    // Over them the old trees whose crowns close over the gardens (the satellite: one canopy from wall to wall but for
    // the ponds and the halls' roofs; 香樟, 白皮松, 银杏, 榉树 and 朴树 in the gardens' own lists, ISSUES G12).
    const CANOPY = [TREE.CAMPHOR, TREE.CAMPHOR, TREE.CAMPHOR, TREE.CAMPHOR, TREE.PINE, TREE.PINE, TREE.GINKGO];
    let gi = 0;
    for (const G of gardens) {
      gi++;
      const ring = G.ring;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const [x, y] of ring) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
      const area = polyArea(ring.flat());
      // Rockeries first: open ground near the water, the bigger the garden the more of them.
      const lion = G.name === '狮子林';
      const want = Math.min(lion ? 12 : 7, Math.max(lion ? 6 : 1, Math.round(area / (lion ? 600 : 2200))));
      const cands = [];
      for (let k = 0; k < 1500; k++) {
        const x = minX + hash01(gi * 7919 + k * 3) * (maxX - minX), y = minY + hash01(gi * 7919 + k * 3 + 1) * (maxY - minY);
        if (!pointInRing([x, y], ring)) continue;
        // The compact map's gardens are tight: smaller hills fit between the halls and the ponds.
        const r = (lion ? 1.7 : 2.2) + hash01(gi * 7919 + k * 3 + 2) * (lion ? 3 : 2.6);
        if (distToRing(x, y, ring) < r + 1 || !clearDisc(x, y, r + (lion ? 0.4 : 0.8))) continue;
        const wetBy = nearWet(x, y, r + 3) ? 2 : nearWet(x, y, r + 8) ? 1 : 0;
        cands.push({ x, y, r, score: wetBy + hash01(k + gi) * 0.8 });
      }
      cands.sort((a, b) => b.score - a.score);
      const chosen = [];
      for (const c of cands) {
        if (chosen.length >= want) break;
        // 狮子林's hills crowd together into one maze of stone.
        if (chosen.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < (o.r + c.r) * (lion ? 1.05 : 1.3) + (lion ? 1.2 : 3))) continue;
        chosen.push(c);
      }
      for (const c of chosen) {
        const h = c.r * (0.65 + hash01(c.x * 3 + c.y) * 0.35) + (lion ? 1 : 0);
        rockeries.push(r1(c.x), r1(c.y), r1(c.r), r1(h), Math.floor(hash01(c.x + c.y * 7) * 1000));
        const disc = [];
        for (let k = 0; k < 12; k++) disc.push(c.x + Math.cos((k / 12) * Math.PI * 2) * (c.r + 0.6), c.y + Math.sin((k / 12) * Math.PI * 2) * (c.r + 0.6));
        taken.fill([disc]);
      }
      // The big trees first, on a coarse jittered lattice, clear of the halls, water, walls and paths (their crowns
      // reach over them); the smaller planting keeps off their trunks.
      const STEP_C = 5.5;
      let seed = gi * 100003;
      for (let x = minX + STEP_C / 2; x < maxX; x += STEP_C) {
        for (let y = minY + STEP_C / 2; y < maxY; y += STEP_C) {
          seed++;
          if (hash01(seed) > 0.9) continue;
          const px = x + (hash01(seed + 0.1) - 0.5) * 3.5, py = y + (hash01(seed + 0.2) - 0.5) * 3.5;
          if (!pointInRing([px, py], ring) || distToRing(px, py, ring) < 2.0 || !clearDisc(px, py, 0.5)) continue;
          gardenTrees.push(r1(px), r1(py), Math.round((1.4 + hash01(seed + 0.4) * 0.6) * 100) / 100, pickFrom(CANOPY, hash01(seed + 0.3)));
          const disc = [];
          for (let k = 0; k < 8; k++) disc.push(px + Math.cos((k / 8) * Math.PI * 2) * 1.6, py + Math.sin((k / 8) * Math.PI * 2) * 1.6);
          taken.fill([disc]);
        }
      }
      // Then the planting under them, on a finer jittered lattice.
      const STEP_G = 3.1;
      for (let x = minX + STEP_G / 2; x < maxX; x += STEP_G) {
        for (let y = minY + STEP_G / 2; y < maxY; y += STEP_G) {
          seed++;
          if (hash01(seed) > 0.62) continue;
          const px = x + (hash01(seed + 0.1) - 0.5) * 2.2, py = y + (hash01(seed + 0.2) - 0.5) * 2.2;
          if (!pointInRing([px, py], ring) || taken.get(px, py)) continue;
          const kind = distToRing(px, py, ring) < 2.8 ? pickFrom(WALLSIDE, hash01(seed + 0.3))
            : nearWet(px, py, 3.5) ? pickFrom(POND, hash01(seed + 0.3))
            : pickFrom(OPEN, hash01(seed + 0.3));
          gardenTrees.push(r1(px), r1(py), Math.round((0.75 + hash01(seed + 0.4) * 0.5) * 100) / 100, kind);
        }
      }
    }
    log(`[mini] garden planting: ${gardenTrees.length / TREE_STRIDE} plants, ${rockeries.length / 5} rockeries`);
  }

  return { museumGate, gardenWalls, gardenGates, mounds, gardenTrees, rockeries };
}
