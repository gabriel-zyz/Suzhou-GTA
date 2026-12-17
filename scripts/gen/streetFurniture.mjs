// The estates' facilities, poles, light boxes, street furniture, building sites, 仁恒仓街's and the moat belt's fixtures.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: Raster, gridBounds, street, solid, blocked, wallLine, inTownNew, intrusion, estateFix, fixRings,
//   outBuildings, ringCentre, CIVIC_LOOK, addBuilding, streetBuildings, core, warp, fronts, log, kept, frontage,
//   yardWalls, gardenWalls, nameOf, poles, stopList, inE6Ganjiang, inF6Ganjiang, nameIndex, kitTexts, vkey, fillTest,
//   openFront, pois, boundary, segsCross, wet, sites, renhengSite, renhengAt, soFar.lanterns
// Changes (what it changes itself; not what it hands to a function, nor a list's members): street, solid, estateFix,
//   fixRings, streetBuildings, poles, kitTexts, lanterns, sites, names (by nameIndex), outBuildings (by addBuilding)
// Gives: estateGround, onCarriageway, crossesWalls
import { readFileSync } from 'node:fs';
import { STYLE, TREE, TREE_STRIDE, VEHICLE } from '../lib/streetscape.mjs';
import { STD, frontOf } from '../lib/roadStandard.mjs';
import { BoxGrid, closestOnSegment, hash01, orientedBox, pointInRing, positionSeed, r1, signedArea, unflat } from '../lib/geometry.mjs';
import { pinyin } from 'pinyin-pro';
import { POLE_STREETS, LIGHTBOXES, GUANQIAN } from './data/streetFurniture.mjs';

export function streetFurniture(soFar) {
  const { Raster, gridBounds, street, solid, blocked, wallLine, inTownNew, intrusion, estateFix, fixRings,
    outBuildings, ringCentre, CIVIC_LOOK, addBuilding, streetBuildings, core, warp, fronts, log, kept, frontage,
    yardWalls, gardenWalls, nameOf, poles, stopList, inE6Ganjiang, inF6Ganjiang, nameIndex, kitTexts, vkey, fillTest,
    openFront, pois, boundary, segsCross, wet, sites, renhengSite, renhengAt } = soFar;
  // ----- 小区里的设施 (ISSUES B65; art-style.html「公厕和小区里的设施」, B62) -----
  // The old estates (老新村: walk-ups of four to six storeys, three or more together) get, in the open ground between
  // the blocks: a covered bike shed along a block's long side with e-bikes on charge in it (about one for two
  // blocks), a waste point (投放点) against a gable end, a parcel locker against another, and, in the bigger ones,
  // a few fitness machines and a bench. The benches OSM has (sz 文庙 square, 南园) stand where they are. Each keeps
  // to free ground with a way in front of it. Records: [x, y, face, kind, n], face the map angle its front looks
  // to; kind as src/world/amenities.ts (0 waste point, 1 bike shed of n bays, 2 parcel locker, 3 bench,
  // 5 waist twister, 6 leg-stretch bars, 7 walker).
  // (The estates' ground, where the yard trees are mostly osmanthus, G7.)
  const estateGround = new Raster(gridBounds, 1);
  {
    const FIX = { WASTE: 0, SHED: 1, LOCKER: 2, BENCH: 3, TWISTER: 5, LEGBARS: 6, WALKER: 7 };
    const things = new Raster(gridBounds, 0.5);
    for (let i = 0; i + 3 < street.trees.length; i += TREE_STRIDE) things.strokeLine([street.trees[i], street.trees[i + 1], street.trees[i], street.trees[i + 1]], 0.9);
    for (let i = 0; i + 4 < street.vehicles.length; i += 5) things.strokeLine([street.vehicles[i], street.vehicles[i + 1], street.vehicles[i], street.vehicles[i + 1]], 1.2);
    for (let i = 0; i + 2 < street.lamps.length; i += 3) things.strokeLine([street.lamps[i], street.lamps[i + 1], street.lamps[i], street.lamps[i + 1]], 0.6);
    // (Nor in front of a shop's door: a waste point or a bike shed stood in the way of some, R43.)
    for (let i = 0; i + 7 < street.signs.length; i += 8) things.strokeLine(street.signs.slice(i, i + 4), 1.8);
    const taken = new Raster(gridBounds, 0.5);
    /** A fixture's footprint: local x across its front (to the left of the way it faces), z out of its front. */
    const ringAt = (x, y, face, x0, x1, z0, z1) => {
      const fx = Math.cos(face), fy = Math.sin(face), lx = -fy, ly = fx;
      return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].flatMap(([a, b]) => [x + lx * a + fx * b, y + ly * a + fy * b]);
    };
    const free = (ring, pad) => !solid.hits([ring], pad) && !blocked.hits([ring], pad) && !wallLine.hits([ring], pad) && !things.hits([ring], 0) && !taken.hits([ring], 0.4) && unflat(ring).every(([x, y]) => inTownNew(x, y)) && intrusion(ring).d <= 0;
    const put = (x, y, face, kind, n, ring) => {
      estateFix.push(r1(x), r1(y), Math.round(face * 1000) / 1000, kind, n);
      taken.fill([ring], 1, 0.3);
      fixRings.push(ring);
    };
    // A fixture against a block: its back `gap` from the wall at (u, side) of the block's box, facing out; slid along
    // up to 4 m; with `aisle` metres free in front. Returns whether it went down.
    const against = (o, onGable, side, size, gap, aisle, kind, n, extra) => {
      const c = Math.cos(o.ang), s = Math.sin(o.ang);
      const face = o.ang + (onGable ? (side > 0 ? 0 : Math.PI) : side * Math.PI / 2);
      const reach = onGable ? o.hl : o.hw, room = onGable ? o.hw : o.hl;
      for (const slide of [0, 1.5, -1.5, 3, -3, 4.5, -4.5]) {
        if (Math.abs(slide) + size.half > room + 1) continue;
        const d = reach + gap + size.depth / 2, u = onGable ? side * d : slide, w = onGable ? slide : side * d;
        const x = o.cx + u * c - w * s, y = o.cy + u * s + w * c;
        const ring = ringAt(x, y, face, -size.half, size.half, -size.depth / 2, size.depth / 2);
        const front = ringAt(x, y, face, -size.half, size.half, size.depth / 2, size.depth / 2 + aisle);
        if (!free(ring, 0.25) || !free(front, 0)) continue;
        put(x, y, face, kind, n, ring);
        extra?.(x, y, face);
        return true;
      }
      return false;
    };
    // (Not a part kept by the 现实表's clearing (丁2 ①, d2cut): the estates were counted in order and diced by it (now by where each is, `es` below), and
    // a kept walk-up joining one had moved six transformer rooms 10–60 m and the sheds and bins of every estate after it.)
    const walkUps = outBuildings.filter((b) => b.s === STYLE.MODERN && b.h >= 10 && b.h <= 21 && !b.civic && b.n == null && !b.d2cut && inTownNew(...ringCentre(b.p)));
    const centres = walkUps.map((b) => ringCentre(b.p));
    const parent = walkUps.map((_, i) => i), root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
    for (let i = 0; i < walkUps.length; i++) for (let j = i + 1; j < walkUps.length; j++) if (Math.hypot(centres[i][0] - centres[j][0], centres[i][1] - centres[j][1]) < 30) parent[root(i)] = root(j);
    const groups = new Map();
    walkUps.forEach((_, i) => { const r = root(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); });
    const estates = [...groups.values()].filter((g) => g.length >= 3);
    for (const g of estates) estateGround.fill(g.map((i) => walkUps[i].p), 1, 12);
    const tally = { estates: estates.length, sheds: 0, ebikes: 0, waste: 0, lockers: 0, fitness: 0, benches: 0, substations: 0 };
    estates.forEach((g) => {
      const boxes = g.map((i) => orientedBox(unflat(walkUps[i].p)));
      // (Each estate's dice by where it is, the least of its walk-ups' positionSeeds, not its place in the list: by `ei`
      // a walk-up more or less in one estate re-rolled the sheds, e-bikes and bins of every estate after it, 80 m and
      // more away, 丁2 比对; ISSUES B134, 丁3.)
      const es = Math.min(...g.map((i) => positionSeed(walkUps[i].p))) % 30011;
      const h = (k) => hash01(es * 131 + k * 17 + 5);
      // Bike sheds: along the long sides, about one for two blocks.
      let sheds = 0;
      boxes.forEach((o, bi) => {
        if (sheds >= Math.ceil(g.length / 2) || h(bi) > 0.75) return;
        const n = Math.max(3, Math.min(7, Math.floor((2 * o.hl - 2) / 1.1)));
        const L = n * 1.1 + 0.4;
        for (const side of h(bi + 50) < 0.5 ? [1, -1] : [-1, 1]) {
          if (against(o, false, side, { half: L / 2, depth: 2.6 }, 1.0, 1.6, FIX.SHED, n, (x, y, face) => {
            // E-bikes in it on charge, noses to the back; a bay or two empty.
            const fx = Math.cos(face), fy = Math.sin(face), lx = -fy, ly = fx;
            for (let k = 0; k < n; k++) {
              if (h(bi * 7 + k + 100) < 0.25) continue;
              const a = -L / 2 + 0.75 + k * 1.1;
              street.vehicles.push(r1(x + lx * a + fx * 0.15), r1(y + ly * a + fy * 0.15), Math.round((face + Math.PI + (h(k + bi) - 0.5) * 0.1) * 1000) / 1000, VEHICLE.EBIKE, Math.floor(h(bi * 3 + k + 200) * 8));
              tally.ebikes++;
            }
          })) { sheds++; break; }
        }
      });
      tally.sheds += sheds;
      // A waste point and a parcel locker against gable ends (a second waste point in a big estate).
      const ends = boxes.flatMap((o, bi) => [[o, 1, bi], [o, -1, bi]]).sort((p, q) => h(p[2] * 2 + (p[1] > 0 ? 1 : 0) + 300) - h(q[2] * 2 + (q[1] > 0 ? 1 : 0) + 300));
      let waste = 0, lockers = 0;
      for (const [o, side] of ends) {
        if (waste < (g.length >= 10 ? 2 : 1) && against(o, true, side, { half: 2.5, depth: 1.6 }, 0.4, 1.5, FIX.WASTE, 0)) { waste++; continue; }
        if (lockers < (g.length >= 4 ? 1 : 0) && against(o, true, side, { half: 1.4, depth: 1.0 }, 0.3, 1.5, FIX.LOCKER, 0)) lockers++;
      }
      // A transformer room (配电房, B67) in an estate of five blocks or more: a small brick building of its own
      // against a gable end, its door facing out.
      if (g.length >= 5) {
        for (const [o, side] of ends.slice().reverse()) {
          if (against(o, true, side, { half: 1.8, depth: 2.8 }, 1.2, 1.5, -1, 0, (x, y, face) => {
            estateFix.length -= 5;
            // Counter-clockwise (as the serialiser keeps it); the door on the edge facing out.
            let ring = ringAt(x, y, face, -1.8, 1.8, -1.4, 1.4).map(r1);
            if (signedArea(unflat(ring)) < 0) ring = unflat(ring).reverse().flat();
            let lmf = 0, far = -Infinity;
            for (let e = 0; e < 4; e++) {
              const mx = (ring[e * 2] + ring[((e + 1) % 4) * 2]) / 2 - x, my = (ring[e * 2 + 1] + ring[((e + 1) % 4) * 2 + 1]) / 2 - y;
              if (mx * Math.cos(face) + my * Math.sin(face) > far) { far = mx * Math.cos(face) + my * Math.sin(face); lmf = e; }
            }
            const sub = { p: ring, h: 3.0, ns: 1, civic: true, s: STYLE.CIVIC, lm: CIVIC_LOOK.SUBSTATION, lmf };
            // (The streetscape is laid out already: written out with the street buildings.)
            addBuilding(sub);
            streetBuildings.push({ id: 2e6 + tally.substations, ring: unflat(ring), holes: [], style: STYLE.CIVIC, h: 3.0, out: sub });
            solid.fill([ring], 1, 0.2);
            tally.substations++;
          })) break;
        }
      }
      // Waste points also go against a long side where no gable end has room.
      for (const [o, side] of ends) if (!waste && against(o, false, side, { half: 2.5, depth: 1.6 }, 0.4, 1.5, FIX.WASTE, 0)) waste++;
      tally.waste += waste;
      tally.lockers += lockers;
      // Fitness machines and a bench in the open ground near the estate's middle.
      if (g.length >= 6) {
        const cx = g.reduce((t, i) => t + centres[i][0], 0) / g.length, cy = g.reduce((t, i) => t + centres[i][1], 0) / g.length;
        const face = boxes[0].ang + Math.PI / 2;
        let spot = null;
        for (let r = 0; r <= 40 && !spot; r += 2) {
          for (let k = 0; k < Math.max(1, r * 2); k++) {
            const a = (k / Math.max(1, r * 2)) * Math.PI * 2, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
            const ring = ringAt(x, y, face, -3.6, 3.6, -1.8, 1.4);
            if (free(ring, 0.6)) { spot = [x, y, ring]; break; }
          }
        }
        if (spot) {
          const [x, y, ring] = spot, fx = Math.cos(face), fy = Math.sin(face), lx = -fy, ly = fx;
          const at = (a, b) => [x + lx * a + fx * b, y + ly * a + fy * b];
          for (const [a, b, kind] of [[-2.4, 0.3, FIX.WALKER], [0.2, 0.3, FIX.TWISTER], [2.4, 0.3, FIX.LEGBARS]]) estateFix.push(...at(a, b).map(r1), Math.round(face * 1000) / 1000, kind, 0);
          estateFix.push(...at(0, -1.3).map(r1), Math.round(face * 1000) / 1000, FIX.BENCH, 0);
          taken.fill([ring], 1, 0.3);
          fixRings.push(ring);
          tally.fitness++;
        }
      }
    });
    // The benches OSM has, facing the nearest street (warped; where there's room).
    const phi = (core.meta.origin.lat * Math.PI) / 180;
    const mLat = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi), mLon = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
    for (const e of JSON.parse(readFileSync('data/amenities.json', 'utf8')).items) {
      if (e.kind !== 'bench') continue;
      const [x, y] = warp((e.lon - core.meta.origin.lon) * mLon, (e.lat - core.meta.origin.lat) * mLat);
      let best = null;
      for (const sg of fronts.near(x, y, 30)) {
        const [px, py, d] = closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by);
        if (!best || d < best.d) best = { d, face: Math.atan2(py - y, px - x) };
      }
      const face = best ? best.face : 0, ring = ringAt(x, y, face, -1.0, 1.0, -0.45, 0.45);
      if (!free(ring, 0.2)) continue;
      put(x, y, face, FIX.BENCH, 0, ring);
      tally.benches++;
    }
    log(`[mini] 小区设施 (B65): ${JSON.stringify(tally)}`);
  }

  // Whether a footprint reaches onto a carriageway (a street for cars, bridges and all), for the poles and street furniture below.
  // Measured from the lines themselves along the footprint's edges: a 0.5 m raster sampled at cell centres missed
  // footprints thinner than a cell (the road-name light box's is 0.4 m), which then stood anywhere, in the middle of
  // junctions and on the cross streets' lanes too (ISSUES R52).
  const carLines = new BoxGrid(20);
  for (const r of kept) {
    if (r.k > 3 || r.u || ((r.s === STD.PEDESTRIAN || r.s === STD.STONE || r.s === STD.OLD_LANE) && !r.o)) continue;
    const hw = r.w / 2 + 0.15;
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4);
      carLines.add(Math.min(ax, bx) - hw, Math.min(ay, by) - hw, Math.max(ax, bx) + hw, Math.max(ay, by) + hw, { ax, ay, bx, by, hw });
    }
  }
  const onCarriageway = (ring) => {
    const n = ring.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, L = Math.hypot(ring[2 * j] - ring[2 * i], ring[2 * j + 1] - ring[2 * i + 1]), steps = Math.max(1, Math.ceil(L / 0.25));
      for (let k = 0; k < steps; k++) {
        const x = ring[2 * i] + ((ring[2 * j] - ring[2 * i]) * k) / steps, y = ring[2 * i + 1] + ((ring[2 * j + 1] - ring[2 * i + 1]) * k) / steps;
        for (const sg of carLines.near(x, y, 0)) if (closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.hw) return true;
      }
    }
    return false;
  };
  /** Whether a ring is crossed by a street wall, a garden wall or a yard wall (what stands behind a pavement besides the houses, B118). */
  const crossesWalls = (ring) => {
    const pts = unflat(ring), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const side = (ax, ay, bx, by, px, py) => Math.sign((bx - ax) * (py - ay) - (by - ay) * (px - ax));
    const cuts = (ax, ay, bx, by) => {
      if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(ay, by) < y0 || Math.min(ay, by) > y1) return false;
      if (pointInRing([ax, ay], pts) || pointInRing([bx, by], pts)) return true;
      return pts.some(([cx, cy], i) => {
        const [dx, dy] = pts[(i + 1) % pts.length];
        return side(ax, ay, bx, by, cx, cy) !== side(ax, ay, bx, by, dx, dy) && side(cx, cy, dx, dy, ax, ay) !== side(cx, cy, dx, dy, bx, by);
      });
    };
    for (let i = 0; i + 4 < frontage.walls.length; i += 5) if (cuts(...frontage.walls.slice(i, i + 4))) return true;
    for (let i = 0; i + 3 < yardWalls.length; i += 4) if (cuts(...yardWalls.slice(i, i + 4))) return true;
    for (const w of gardenWalls) for (let j = 0; j + 3 < w.length; j += 2) if (cuts(...w.slice(j, j + 4))) return true;
    return false;
  };

  // ----- 水泥电线杆 (ISSUES B67; art-style.html「水泥电线杆和架空线」) -----
  // The streets whose panorama (百度全景 2014-22, one mid-street view each, 10-09) shows concrete poles and
  // overhead lines: most of the lanes that haven't been done up, a few side streets. The renovated old lanes, the
  // shopping lanes and most side streets have their lines underground. Down one side, every 24 m or so, on the
  // pavement by the kerb (or at a lane's edge by the walls); not in a junction, a wall, a house. Records
  // [x, y, angle along the street, run]: a run's poles in order, the lines strung pole to pole.
  {
    const SPACING = 24;
    const others = kept.filter((r) => r.k <= 3 && !r.b && !r.u);
    const inJunction = (x, y, self) => {
      for (const sg of fronts.near(x, y, 4)) {
        if (sg.r === self) continue;
        if (closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.reach + 2.5) return true;
      }
      return false;
    };
    // Not before a shop: walkers going round a pole along the house fronts would be pushed in at its door.
    const shopFront = new Raster(gridBounds, 0.5);
    for (let i = 0; i + 7 < street.signs.length; i += 8) shopFront.strokeLine(street.signs.slice(i, i + 4), 3);
    let run = 0;
    const streets = new Set();
    for (const r of others) {
      const name = nameOf(r.n);
      if (!POLE_STREETS.has(name) || !inTownNew(r.p[0], r.p[1])) continue;
      const side = hash01(r.n * 977 + 3) < 0.5 ? 1 : -1;
      // (Off the carriageway: cars get by. Real ones often stand a little into the lane.)
      const off = r.w / 2 + 0.3;
      let next = SPACING * 0.4, last = null;
      run++;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4);
        const L = Math.hypot(bx - ax, by - ay);
        if (L < 1e-3) continue;
        const ux = (bx - ax) / L, uy = (by - ay) / L, nx = -uy * side, ny = ux * side;
        for (; next < L; next += 3) {
          const x = ax + ux * next + nx * off, y = ay + uy * next + ny * off;
          const ring = [x - 0.25, y - 0.25, x + 0.25, y - 0.25, x + 0.25, y + 0.25, x - 0.25, y + 0.25];
          if (solid.hits([ring], 0.05) || wallLine.hits([ring], 0.1) || shopFront.get(x, y) || inJunction(x, y, r) || !inTownNew(x, y)) continue;
          // (Nor on the lane's own asphalt on the inside of a bend, where inJunction doesn't look: R52.)
          if (onCarriageway([x - 0.1, y - 0.1, x + 0.1, y - 0.1, x + 0.1, y + 0.1, x - 0.1, y + 0.1])) continue;
          // A long gap (a junction, a wall in the way) starts a new run: no line strung across it.
          if (last && Math.hypot(x - last[0], y - last[1]) > SPACING * 1.8) run++;
          poles.push(r1(x), r1(y), Math.round(Math.atan2(uy, ux) * 1000) / 1000, run);
          last = [x, y];
          streets.add(name);
          next += SPACING - 3;
        }
        next -= L;
      }
    }
    // Nothing parked, planted or lit where a pole stands.
    const at = new Raster(gridBounds, 0.5);
    for (let i = 0; i + 3 < poles.length; i += 4) at.strokeLine([poles[i], poles[i + 1], poles[i], poles[i + 1]], 1.0);
    const keep = (arr, stride, pad) => { const out = []; for (let i = 0; i + stride - 1 < arr.length; i += stride) if (!at.hits([[arr[i] - pad, arr[i + 1] - pad, arr[i] + pad, arr[i + 1] - pad, arr[i] + pad, arr[i + 1] + pad, arr[i] - pad, arr[i + 1] + pad]])) out.push(...arr.slice(i, i + stride)); return out; };
    street.vehicles = keep(street.vehicles, 5, 0.9);
    street.trees = keep(street.trees, TREE_STRIDE, 0.3);
    street.lamps = keep(street.lamps, 3, 0.3);
    log(`[mini] 电线杆 (B67): ${poles.length / 4} 根，${streets.size} 条街（名单 ${POLE_STREETS.size} 条）；没有的：${[...POLE_STREETS].filter((n) => !streets.has(n)).join(' ')}`);
  }

  // ----- 路名灯箱、立式海报灯箱 (ISSUES B68; art-style.html「广告」, B49) -----
  // On the pavement by the kerb, faces along the street: the road-name light boxes of 十全街 (百度全景 2022: dark
  // blue, the name and pinyin on top, two lit adverts under it), the tall red poster boxes on two short legs of
  // 景德路 (2020) and 凤凰街 (2022). Clear of junctions, bus stops, trees, lamps, poles. Records in `amenities`:
  // kind 8 a road-name box (n: the name's index), 9 a poster box (n: which advert).
  {
    const obst = new Raster(gridBounds, 0.5);
    for (let i = 0; i + 3 < street.trees.length; i += TREE_STRIDE) obst.strokeLine([street.trees[i], street.trees[i + 1], street.trees[i], street.trees[i + 1]], 1.2);
    for (let i = 0; i + 2 < street.lamps.length; i += 3) obst.strokeLine([street.lamps[i], street.lamps[i + 1], street.lamps[i], street.lamps[i + 1]], 1.0);
    for (let i = 0; i + 3 < poles.length; i += 4) obst.strokeLine([poles[i], poles[i + 1], poles[i], poles[i + 1]], 1.0);
    for (const st of stopList) obst.fill([st.ring], 1, 3);
    for (const ring of fixRings) obst.fill([ring], 1, 0.5);
    let n = 0, ad = 0;
    for (const [name, kind, spacing] of LIGHTBOXES) {
      for (const r of kept) {
        if (nameOf(r.n) !== name || r.k > 3 || r.b || r.u || frontOf(r) < 1.5) continue;
        let side = 1, next = spacing * 0.5;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
          if (L < 1e-3) continue;
          const ux = (bx - ax) / L, uy = (by - ay) / L;
          for (; next < L; next += 4) {
            const nx = -uy * side, ny = ux * side, off = r.w / 2 + 0.7;
            const x = ax + ux * next + nx * off, y = ay + uy * next + ny * off;
            const ring = [x - ux * 0.8 - nx * 0.3, y - uy * 0.8 - ny * 0.3, x + ux * 0.8 - nx * 0.3, y + uy * 0.8 - ny * 0.3, x + ux * 0.8 + nx * 0.3, y + uy * 0.8 + ny * 0.3, x - ux * 0.8 + nx * 0.3, y - uy * 0.8 + ny * 0.3];
            let junction = false;
            // (6 m clear of the other street's ground: at 4 one stood on the asphalt rounding 干将东路's corner into 官太尉桥, B120.)
            for (const sg of fronts.near(x, y, 6)) if (sg.r !== r && closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.reach + 6) junction = true;
            if (junction || obst.hits([ring]) || solid.hits([ring], 0.3) || onCarriageway(ring) || !inTownNew(x, y)) continue;
            // (干将东路's only where the sweep saw them, E6: B115; F6, 全景 2019-22 #7, #9, #22: B120.)
            if (name === '干将东路' && !inE6Ganjiang(x) && !inF6Ganjiang(x)) continue;
            // Faces along the street (local +z along it).
            estateFix.push(r1(x), r1(y), Math.round(Math.atan2(uy, ux) * 1000) / 1000, kind, kind === 8 ? nameIndex(name) : ad++ % 10);
            obst.fill([ring], 1, 0.5);
            fixRings.push(ring);
            n++;
            side = -side;
            next += spacing - 4;
          }
          next -= L;
        }
      }
    }
    log(`[mini] 灯箱 (B68): ${n} 个`);
  }

  // ----- 街道设施 (ISSUES G14; art-style.html「街道设施」, B23) -----
  // What stands on the streets' pavements besides trees, lamps and the light boxes, by the design's cards (each from
  // the 百度全景 it names) and the rules the city keeps: pairs of sorting bins (十全街 2022, 临顿路 2019) and the
  // wooden ones of 观前街 (2016); fire hydrants (one every 120 m at most, the fire code); grey switch cabinets (十全街,
  // 东北街) at the back of the pavement; a green road-name sign before each junction (临顿路 2019); the blue cantilever
  // direction signs with the 回纹 border on the approaches where two main roads cross (东北街 2019); brown signs to the
  // sights near them (耦园 870m); speed limits (40 on the main roads, 30 on the streets: 干将东路 2021, 凤凰街 2022) and
  // no lorries where a road comes in over the moat; car-park guidance screens (凤凰街 2022); two public bike docks
  // (东北街 2019, 景德路 2020: fewer since 2022). The plain lamps of 景德路 west of 学士街 and 带城桥路 become hanging
  // lanterns on a scrolled arm (2020, 2022), 干将路's tall twin LED lamps (2021); 十全街's lamp posts carry the 姑苏
  // banners (2022). Records in `amenities` (kinds 16-28, amenities.ts); texts in `kitTexts`.
  {
    const KIT = { BINS: 16, WOODBIN: 17, HYDRANT: 18, CABINET: 19, NAME: 20, GUIDE: 21, BROWN: 22, ROUND: 23, PARK: 24, DOCK: 25, HANG: 26, TALL: 27, FLAG: 28, BOARD: 34 };
    const ROUND = { LIMIT30: 0, LIMIT40: 1, NO_LORRY: 2 };
    const text = (t) => { let i = kitTexts.indexOf(t); if (i < 0) { i = kitTexts.length; kitTexts.push(t); } return i; };
    const py = (name) => {
      // Road signs' pinyin: the proper part run together, the generic word apart (临顿路 LINDUN LU, 干将东路 GANJIANG DONGLU).
      const syl = pinyin(name, { toneType: 'none', type: 'array' }).map((s) => s.toUpperCase());
      const generic = /[路街巷弄坊桥]$/.test(name) ? 1 + (/[东西南北中][路街]$/.test(name) ? 1 : 0) : 0;
      return generic ? `${syl.slice(0, syl.length - generic).join('')} ${syl.slice(syl.length - generic).join('')}` : syl.join('');
    };
    /** Whether the named road as a whole runs more east-west than north-south (its name strip blue, else green). */
    const runsEastWest = (name) => {
      let ew = 0, ns = 0;
      for (const r of kept) {
        if (nameOf(r.n) !== name) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) { ew += Math.abs(r.p[j + 2] - r.p[j]); ns += Math.abs(r.p[j + 3] - r.p[j + 1]); }
      }
      return ew > ns;
    };
    const obst = new Raster(gridBounds, 0.5);
    for (let i = 0; i + 3 < street.trees.length; i += TREE_STRIDE) obst.strokeLine([street.trees[i], street.trees[i + 1], street.trees[i], street.trees[i + 1]], 1.0);
    for (let i = 0; i + 2 < street.lamps.length; i += 3) obst.strokeLine([street.lamps[i], street.lamps[i + 1], street.lamps[i], street.lamps[i + 1]], 0.8);
    for (let i = 0; i + 2 < soFar.lanterns.length; i += 3) obst.strokeLine([soFar.lanterns[i], soFar.lanterns[i + 1], soFar.lanterns[i], soFar.lanterns[i + 1]], 0.8);
    for (let i = 0; i + 3 < poles.length; i += 4) obst.strokeLine([poles[i], poles[i + 1], poles[i], poles[i + 1]], 1.0);
    for (let i = 0; i + 4 < street.vehicles.length; i += 5) obst.strokeLine([street.vehicles[i], street.vehicles[i + 1], street.vehicles[i], street.vehicles[i + 1]], 1.2);
    for (const st of stopList) obst.fill([st.ring], 1, 3);
    for (const ring of fixRings) obst.fill([ring], 1, 0.5);
    // The mouths of the paved streets cars don't use, where the stone balls stand across (pavedStreets.ts): 12 m clear,
    // so nothing solid stands in the gap between the row's end and the next wall (the ball-gaps check, R19).
    {
      const uses = new Map();
      for (const r of kept) for (let j = 0; j < r.p.length; j += 2) { const k = vkey(r.p[j], r.p[j + 1]); uses.set(k, (uses.get(k) ?? 0) + 1); }
      for (const r of kept) {
        if (!((r.s === STD.PEDESTRIAN || r.s === STD.STONE || r.s === STD.OLD_LANE) && !r.o)) continue;
        for (const j of [0, r.p.length - 2]) if ((uses.get(vkey(r.p[j], r.p[j + 1])) ?? 0) > 1) obst.strokeLine([r.p[j], r.p[j + 1], r.p[j], r.p[j + 1]], 12);
      }
    }
    const nearJunction = (x, y, r, d) => {
      for (const sg of fronts.near(x, y, d)) if (sg.r !== r && nameOf(sg.r.n) !== nameOf(r.n) && closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.reach + d) return true;
      return false;
    };
    const counts = {};
    const put = (x, y, face, kind, n, ring) => {
      estateFix.push(r1(x), r1(y), Math.round(face * 1000) / 1000, kind, n);
      obst.fill([ring], 1, 0.6);
      fixRings.push(ring);
      counts[kind] = (counts[kind] ?? 0) + 1;
    };
    /** A footprint ha along the street × hc across it, centred `off` m out from the line. */
    const footprint = (x, y, ux, uy, nx, ny, ha, hc) => [x - ux * ha - nx * hc, y - uy * ha - ny * hc, x + ux * ha - nx * hc, y + uy * ha - ny * hc, x + ux * ha + nx * hc, y + uy * ha + ny * hc, x - ux * ha + nx * hc, y - uy * ha + ny * hc];
    // Off every carriageway (a sign 9 m short of a corner can reach into the cross street, a slip road or the other
    // half of a divided road), and off the paved streets' walking lines (onCarriageway, R52).
    // (Nor on the junctions' fill, as the 现实表's fixtures keep off it (R68): 干将东路's name box 9 m short of 锦帆路
    // stood on it where the 乐桥 cutting now comes up before the corner, R70. Its outline every 0.1 m and its middle.)
    const { onFill: kitOnFill } = fillTest(true);
    const onKitFill = (ring) => { for (let i = 0; i < ring.length; i += 2) { const j = (i + 2) % ring.length, L = Math.hypot(ring[j] - ring[i], ring[j + 1] - ring[i + 1]), k = Math.max(1, Math.ceil(L / 0.1)); for (let t = 0; t < k; t++) if (kitOnFill(ring[i] + ((ring[j] - ring[i]) * t) / k, ring[i + 1] + ((ring[j + 1] - ring[i + 1]) * t) / k)) return true; } let cx = 0, cy = 0; for (let i = 0; i < ring.length; i += 2) { cx += ring[i]; cy += ring[i + 1]; } return kitOnFill((cx * 2) / ring.length, (cy * 2) / ring.length); };
    const free = (ring, x, y) => !obst.hits([ring]) && !solid.hits([ring], 0.3) && !onCarriageway(ring) && inTownNew(x, y) && !onKitFill(ring);
    const { onFill: strictKitFill } = fillTest(true, true);
    const onStrictFill = (ring) => { let cx = 0, cy = 0; for (let i = 0; i < ring.length; i += 2) { cx += ring[i]; cy += ring[i + 1]; if (strictKitFill(ring[i], ring[i + 1])) return true; } return strictKitFill((cx * 2) / ring.length, (cy * 2) / ring.length); };
    /**
     * Walks a street's carriageways at `spacing`, trying spots `off(r)` m out from the line (both sides of a two-way
     * road in turn; the kerb side of a one-way one), and calls place(x, y, ux, uy, nx, ny, r) until it says yes.
     */
    const along = (filter, spacing, off, place, start = 0.5) => {
      for (const r of kept) {
        if (r.k > 3 || r.b || r.u || !filter(r)) continue;
        let side = r.o ? -r.o : 1, next = spacing * start;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
          if (L < 1e-3) continue;
          const ux = (bx - ax) / L, uy = (by - ay) / L;
          for (; next < L; next += 3) {
            const nx = -uy * side, ny = ux * side, o = off(r);
            const x = ax + ux * next + nx * o, y = ay + uy * next + ny * o;
            if (!place(x, y, ux, uy, nx, ny, r)) continue;
            if (!r.o) side = -side;
            next += spacing - 3;
          }
          next -= L;
        }
      }
    };
    const streetWay = (r) => (r.s === STD.MAIN || r.s === STD.STREET) && frontOf(r) >= 2 && !!nameOf(r.n) && nameOf(r.n) !== '无名';

    // Sorting bins, a pair every 40 m (was 80; 十全街 2022 has one about every block: ISSUES B96), at the kerb (the
    // furniture strip), alternating sides.
    along(streetWay, 40, (r) => r.w / 2 + 0.75, (x, y, ux, uy, nx, ny, r) => {
      const ring = footprint(x, y, ux, uy, nx, ny, 0.75, 0.35);
      if (nearJunction(x, y, r, 6) || !free(ring, x, y)) return false;
      put(x, y, Math.atan2(-ny, -nx), KIT.BINS, 0, ring);
      return true;
    });
    for (const r of kept) {
      if (r.s !== STD.PEDESTRIAN || r.b || !GUANQIAN.has(nameOf(r.n)) || r.w < 8) continue;
      let next = 22, side = -1;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
        if (L < 1e-3) continue;
        const ux = (bx - ax) / L, uy = (by - ay) / L;
        for (; next < L; next += 3) {
          // On the line of the planters, 2.6 m in from the shopfronts (观前街 since the 2020 renovation has no middle band,
          // 照片 2024-10, ISSUES B225), out of the walking lines along the shops and down the middle, facing the shops.
          const nx = -uy * side, ny = ux * side, o = r.w / 2 - 2.6;
          const x = ax + ux * next + nx * o, y = ay + uy * next + ny * o, ring = footprint(x, y, ux, uy, nx, ny, 1.0, 0.45);
          if (nearJunction(x, y, r, 3) || !free(ring, x, y)) continue;
          put(x, y, Math.atan2(ny, nx), 3, 0, ring);
          side = -side;
          next += 30 - 3;
        }
        next -= L;
      }
    }
    for (const r of kept) {
      if (r.s !== STD.PEDESTRIAN || r.b || !GUANQIAN.has(nameOf(r.n)) || r.w < 5) continue;
      let next = 18, side = 1;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
        if (L < 1e-3) continue;
        const ux = (bx - ax) / L, uy = (by - ay) / L;
        for (; next < L; next += 3) {
          const nx = -uy * side, ny = ux * side, o = r.w / 2 - 1.0;
          const x = ax + ux * next + nx * o, y = ay + uy * next + ny * o, ring = footprint(x, y, ux, uy, nx, ny, 0.4, 0.35);
          if (!free(ring, x, y)) continue;
          put(x, y, Math.atan2(-ny, -nx), KIT.WOODBIN, 0, ring);
          side = -side;
          next += 50 - 3;
        }
        next -= L;
      }
    }
    // Fire hydrants, one every 120 m, half a metre in from the kerb.
    along((r) => streetWay(r) || (r.s === STD.LANE && r.w >= 5.5), 120, (r) => r.w / 2 + (frontOf(r) >= 1 ? 0.45 : 0.5), (x, y, ux, uy, nx, ny, r) => {
      const ring = footprint(x, y, ux, uy, nx, ny, 0.25, 0.25);
      if (nearJunction(x, y, r, 3) || !free(ring, x, y)) return false;
      put(x, y, Math.atan2(-ny, -nx), KIT.HYDRANT, 0, ring);
      return true;
    }, 0.3);
    // Switch cabinets at the back of the pavement, against a wall or a fence, every 250 m.
    along(streetWay, 250, (r) => r.w / 2 + frontOf(r) - 0.45, (x, y, ux, uy, nx, ny, r) => {
      const ring = footprint(x, y, ux, uy, nx, ny, 0.6, 0.3);
      if (nearJunction(x, y, r, 4) || !free(ring, x, y) || openFront.get(x + nx * 0.6, y + ny * 0.6)) return false;
      put(x, y, Math.atan2(-ny, -nx), KIT.CABINET, 0, ring);
      return true;
    }, 0.7);

    // Junctions of named car roads: where a way's vertex is shared with a way of another name.
    const ends = new Map();
    for (const r of kept) {
      // (Car roads only: a paved street cars don't use is closed off with stone balls, not signed.)
      if (r.k > 3 || r.u || nameOf(r.n) === '无名' || ((r.s === STD.PEDESTRIAN || r.s === STD.STONE || r.s === STD.OLD_LANE) && !r.o)) continue;
      for (let j = 0; j < r.p.length; j += 2) {
        const k = vkey(r.p[j], r.p[j + 1]);
        if (!ends.has(k)) ends.set(k, []);
        ends.get(k).push({ r, j });
      }
    }
    /** From vertex j of r, d metres along it in steps of dir (±2): the point and the unit direction of the walk, or null past its end. */
    const walk = (r, j, dir, d) => {
      let left = d, k = j;
      while (k + dir >= 0 && k + dir + 1 < r.p.length) {
        const ax = r.p[k], ay = r.p[k + 1], bx = r.p[k + dir], by = r.p[k + dir + 1], L = Math.hypot(bx - ax, by - ay);
        if (L >= left && L > 1e-3) return { x: ax + ((bx - ax) * left) / L, y: ay + ((by - ay) * left) / L, ux: (bx - ax) / L, uy: (by - ay) / L };
        left -= L;
        k += dir;
      }
      return null;
    };
    /**
     * The named car road that heads off from a junction (jx, jy) most nearly in direction (ux, uy): of the ways with a
     * vertex within 20 m of it, the one whose run 20-70 m out lies that way (a divided road's two carriageways leave
     * from different points). `prefer`: the road arrived on, for straight on.
     */
    const towards = (jx, jy, ux, uy, prefer) => {
      let best = null, bestDot = 0.75;
      for (const r of kept) {
        if (r.k > 3 || r.u || !nameOf(r.n) || nameOf(r.n) === '无名') continue;
        let near = false, far = null;
        for (let k = 0; k < r.p.length; k += 2) {
          const d = Math.hypot(r.p[k] - jx, r.p[k + 1] - jy);
          if (d < 20) near = true;
          if (d > 20 && d < 70 && (!far || d > far.d)) far = { d, x: r.p[k], y: r.p[k + 1] };
        }
        if (!near || !far) continue;
        const dot = ((far.x - jx) * ux + (far.y - jy) * uy) / far.d + (nameOf(r.n) === prefer ? 0.05 : 0);
        if (dot > bestDot) { bestDot = dot; best = nameOf(r.n); }
      }
      return best;
    };
    const signed = [];
    const tooClose = (x, y, name, d) => signed.some((s) => s.name === name && Math.hypot(s.x - x, s.y - y) < d);
    /** The way leaving a junction vertex in direction (ux, uy) most nearly, and its unit vector. */
    const leaving = (list, ux, uy) => {
      let best = null, bestDot = 0.7;
      for (const { r, j } of list) {
        for (const dj of [2, -2]) {
          const k = j + dj;
          if (k < 0 || k + 1 >= r.p.length) continue;
          if (r.o && (dj > 0 ? r.o < 0 : r.o > 0)) continue;
          const vx = r.p[k] - r.p[j], vy = r.p[k + 1] - r.p[j + 1], L = Math.hypot(vx, vy) || 1;
          const dot = (vx * ux + vy * uy) / L;
          if (dot > bestDot) { bestDot = dot; best = { r, ux: vx / L, uy: vy / L }; }
        }
      }
      return best;
    };
    for (const list of ends.values()) {
      const named = new Set(list.map(({ r }) => nameOf(r.n)));
      if (named.size < 2) continue;
      for (const { r, j } of list) {
        if (!streetWay(r) || r.b) continue;
        // Arriving along r from the side of dj (one-way: only in its direction of travel); the kerb on the right.
        for (const dj of [-2, 2]) {
          if (r.o && (dj < 0 ? r.o < 0 : r.o > 0)) continue;
          const name = nameOf(r.n);
          const sign = (back, o, ha, hc) => {
            const w = walk(r, j, dj, back);
            if (!w) return null;
            // w.ux, w.uy point away from the junction: travel is the other way.
            const ux = -w.ux, uy = -w.uy, nx = uy, ny = -ux, x = w.x + nx * o, y = w.y + ny * o;
            return { x, y, ux, uy, ring: footprint(x, y, ux, uy, nx, ny, ha, hc) };
          };
          // The road-name light box, 9 m short of the junction on the right-hand corner, standing along the road it
          // names (its faces to the carriageway and the shops, as Suzhou's are); blue strip east-west, green north-south.
          const s9 = sign(9, r.w / 2 + 0.6, 0.5, 0.2);
          // (And off the fill by the strict reading, as the 现实表's fixtures: 临顿路's box by 建新巷 came on it at
          // (285,-26) when the ways were cleaned, invariants r9 gen 2. No 现实表 row records these boxes.)
          if (s9 && !tooClose(s9.x, s9.y, name, 25) && free(s9.ring, s9.x, s9.y) && !onStrictFill(s9.ring)) {
            put(s9.x, s9.y, Math.atan2(s9.ux, -s9.uy), KIT.NAME, text(`${name}|${py(name)}|${runsEastWest(name) ? 'ew' : 'ns'}`), s9.ring);
            signed.push({ x: s9.x, y: s9.y, name });
          }
          // Where two main roads cross: the direction sign 35 m before, over the right-hand lanes.
          const cross = list.find((o) => o.r !== r && o.r.s === STD.MAIN && nameOf(o.r.n) !== name);
          if (r.s !== STD.MAIN || !cross) continue;
          const s35 = sign(35, r.w / 2 + 0.7, 0.35, 0.35);
          if (!s35) continue;
          const { ux, uy } = s35;
          const jx = r.p[j], jy = r.p[j + 1];
          const left = towards(jx, jy, -uy, ux), right = towards(jx, jy, uy, -ux), ahead = towards(jx, jy, ux, uy, name);
          if (left && right && free(s35.ring, s35.x, s35.y) && !tooClose(s35.x, s35.y, '指路' + name, 60)) {
            put(s35.x, s35.y, Math.atan2(-uy, -ux), KIT.GUIDE, text(`${left}|${ahead || name}|${right}`), s35.ring);
            signed.push({ x: s35.x, y: s35.y, name: '指路' + name });
          }
        }
      }
    }
    // Brown signs to the sights, at junctions within 700 m of them: name, arrow (which way, as the traffic sees it),
    // distance in tens of metres. One per sight per 250 m.
    const SIGHTS = { 拙政园: 'Humble Administrator\'s Garden', 狮子林: 'Lion Grove Garden', 网师园: 'Master of Nets Garden', 沧浪亭: 'Canglang Pavilion', 耦园: 'Couple\'s Garden', 北寺塔: 'North Temple Pagoda', 苏州博物馆: 'Suzhou Museum', 观前街: 'Guanqian Street', 盘门景区: 'Panmen Scenic Area', 双塔: 'Twin Pagodas', 怡园: 'Garden of Pleasance', 苏州文庙: 'Confucian Temple', 玄妙观: 'Xuanmiao Temple', 平江路: 'Pingjiang Road' };
    const brown = [];
    for (const list of ends.values()) {
      if (new Set(list.map(({ r }) => nameOf(r.n))).size < 2) continue;
      for (const { r, j } of list) {
        if (!streetWay(r) || r.b || r.o) continue;
        const k = j >= 2 ? j - 2 : j + 2;
        const jx = r.p[j], jy = r.p[j + 1], L = Math.hypot(r.p[k] - jx, r.p[k + 1] - jy);
        if (L < 30) continue;
        const ux = (jx - r.p[k]) / L, uy = (jy - r.p[k + 1]) / L, nx = uy, ny = -ux;
        for (const p of pois) {
          const sight = nameOf(p.n);
          if (!SIGHTS[sight]) continue;
          const d = Math.hypot(p.x - jx, p.y - jy);
          if (d < 120 || d > 700 || brown.some((b) => b.sight === sight && Math.hypot(b.x - jx, b.y - jy) < 250)) continue;
          const o = r.w / 2 + 0.6, x = jx - ux * 16 + nx * o, y = jy - uy * 16 + ny * o, ring = footprint(x, y, ux, uy, nx, ny, 0.45, 0.3);
          if (!free(ring, x, y)) continue;
          const vx = (p.x - jx) / d, vy = (p.y - jy) / d, fwd = vx * ux + vy * uy, lat = vx * nx + vy * ny;
          const arrow = fwd > 0.7 ? '↑' : lat > 0 ? '→' : '←';
          put(x, y, Math.atan2(-uy, -ux), KIT.BROWN, text(`${sight}|${SIGHTS[sight]}|${arrow}|${Math.round(d / 10) * 10}m`), ring);
          brown.push({ sight, x: jx, y: jy });
          break;
        }
      }
    }
    // On the pedestrian streets too (观前街 2016: brown fingerposts to 玄妙观 and the gardens at the corners), 8 m short
    // of the corner by the shops' side, one per sight per 150 m (ISSUES B101). (`ends` leaves the pedestrian streets
    // out: their corners are gathered here, with whatever meets them.)
    const pedEnds = new Map();
    for (const r of kept) {
      if (r.k > 3 || r.u || !nameOf(r.n) || nameOf(r.n) === '无名') continue;
      for (let j = 0; j < r.p.length; j += 2) {
        const k = vkey(r.p[j], r.p[j + 1]);
        if (!pedEnds.has(k)) pedEnds.set(k, []);
        pedEnds.get(k).push({ r, j });
      }
    }
    for (const list of pedEnds.values()) {
      if (new Set(list.map(({ r }) => nameOf(r.n))).size < 2) continue;
      for (const { r, j } of list) {
        // (Not on a paved street cars drive down, 仓街: a post there stands in their lane; those get the drivers' signs.)
        if (r.s !== STD.PEDESTRIAN || r.b || r.w < 5 || r.k < 2) continue;
        const k = j >= 2 ? j - 2 : j + 2;
        const jx = r.p[j], jy = r.p[j + 1], L = Math.hypot(r.p[k] - jx, r.p[k + 1] - jy);
        if (L < 20) continue;
        const ux = (jx - r.p[k]) / L, uy = (jy - r.p[k + 1]) / L, nx = uy, ny = -ux;
        for (const p of pois) {
          const sight = nameOf(p.n);
          if (!SIGHTS[sight] || sight === nameOf(r.n)) continue;
          const d = Math.hypot(p.x - jx, p.y - jy);
          // (Further than the drivers' signs: on foot a garden a kilometre off is still the way to go.)
          if (d < 60 || d > 1000 || brown.some((b) => b.sight === sight && Math.hypot(b.x - jx, b.y - jy) < 150)) continue;
          // A spot clear of the lanterns, planters and bins along the sides, back past the junction's asphalt (the paving
          // stops at the cross street's edge, and a post there stood on the junction fill: the furniture check), a little
          // further in or back if need be.
          const reach = Math.max(...list.map(({ r: q }) => q.w / 2)) + 5;
          let spot = null;
          for (const back of [reach, reach + 4, reach + 8]) {
            for (const o of [r.w / 2 - 1.0, r.w / 2 - 1.9, r.w / 2 - 2.8]) {
              const x = jx - ux * back + nx * o, y = jy - uy * back + ny * o, ring = footprint(x, y, ux, uy, nx, ny, 0.45, 0.3);
              if (free(ring, x, y)) { spot = { x, y, ring }; break; }
            }
            if (spot) break;
          }
          if (!spot) continue;
          const vx = (p.x - jx) / d, vy = (p.y - jy) / d, fwd = vx * ux + vy * uy, lat = vx * nx + vy * ny;
          const arrow = fwd > 0.7 ? '↑' : lat > 0 ? '→' : '←';
          put(spot.x, spot.y, Math.atan2(-uy, -ux), KIT.BROWN, text(`${sight}|${SIGHTS[sight]}|${arrow}|${Math.round(d / 10) * 10}m`), spot.ring);
          brown.push({ sight, x: jx, y: jy });
          break;
        }
      }
    }
    // The tourist map boards of the 观前街 streets (观前街 2016: a framed map of the streets round 玄妙观 on two posts at
    // the middle band's edge every hundred metres or so), each showing the streets round where it stands (amenities.ts
    // draws the map from the data; eight at most, the atlas's room). ISSUES B101.
    {
      let boards = 0;
      for (const r of kept) {
        if (boards >= 8 || r.s !== STD.PEDESTRIAN || r.b || !GUANQIAN.has(nameOf(r.n)) || r.w < 8) continue;
        let next = 60, side = 1;
        for (let j = 0; j + 3 < r.p.length && boards < 8; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
          if (L < 1e-3) continue;
          const ux = (bx - ax) / L, uy = (by - ay) / L;
          for (; next < L && boards < 8; next += 3) {
            const nx = -uy * side, ny = ux * side, o = r.w / 2 - 3.9;
            const x = ax + ux * next + nx * o, y = ay + uy * next + ny * o, ring = footprint(x, y, ux, uy, nx, ny, 0.75, 0.3);
            if (nearJunction(x, y, r, 6) || !free(ring, x, y)) continue;
            put(x, y, Math.atan2(ny, nx), KIT.BOARD, text(`${nameOf(r.n)}|${r1(x)}|${r1(y)}`), ring);
            boards++;
            side = -side;
            next += 120 - 3;
          }
          next -= L;
        }
      }
    }
    // Speed limits, 40 m past a junction where the way runs on: 40 on the main roads, 30 on the streets; 150 m apart.
    const limits = [];
    for (const list of ends.values()) {
      if (new Set(list.map(({ r }) => nameOf(r.n))).size < 2) continue;
      for (const { r, j } of list) {
        if (!streetWay(r) || r.b) continue;
        for (const dj of [2, -2]) {
          if (r.o && (dj > 0 ? r.o < 0 : r.o > 0)) continue;
          if (!walk(r, j, dj, 120)) continue;
          const w = walk(r, j, dj, 40);
          const ux = w.ux, uy = w.uy, nx = uy, ny = -ux, o = r.w / 2 + 0.6, x = w.x + nx * o, y = w.y + ny * o;
          const ring = footprint(x, y, ux, uy, nx, ny, 0.3, 0.3);
          if (limits.some((l) => Math.hypot(l[0] - x, l[1] - y) < 150) || nearJunction(x, y, r, 4) || !free(ring, x, y)) continue;
          put(x, y, Math.atan2(-uy, -ux), KIT.ROUND, r.s === STD.MAIN ? ROUND.LIMIT40 : ROUND.LIMIT30, ring);
          limits.push([x, y]);
        }
      }
    }
    // No lorries where a car road comes in over the moat: 25 m inside the town line, on the right of the way in.
    const townLine = [...boundary, boundary[0], boundary[1]];
    for (const r of kept) {
      if (r.k > 3 || r.u) continue;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const seg = r.p.slice(j, j + 4);
        if (!segsCross(seg, townLine)) continue;
        const [ax, ay, bx, by] = seg, L = Math.hypot(bx - ax, by - ay) || 1;
        // Inward: toward the end of the segment that lies in town.
        const inward = inTownNew(bx, by) ? 1 : -1;
        if (r.o && r.o !== inward) continue;
        const ux = ((bx - ax) / L) * inward, uy = ((by - ay) / L) * inward, nx = uy, ny = -ux;
        const [sx, sy] = inward > 0 ? [ax, ay] : [bx, by];
        for (const d of [30, 38, 46, 54]) {
          const o = r.w / 2 + 0.6, x = sx + ux * d + nx * o, y = sy + uy * d + ny * o, ring = footprint(x, y, ux, uy, nx, ny, 0.3, 0.3);
          if (!free(ring, x, y) || wet.get(x, y)) continue;
          put(x, y, Math.atan2(-uy, -ux), KIT.ROUND, ROUND.NO_LORRY, ring);
          break;
        }
      }
    }
    // Car-park guidance screens: one on each of these main roads, 30-150 m before its junction with the cross street
    // the car park is named after (凤凰街 2022: the screen before 西大街's car parks).
    for (const [road, crossRoad, label] of [['凤凰街', '十全街', '十全街停车场'], ['人民路', '景德路', '察院场停车场'], ['干将东路', '临顿路', '临顿路停车场'], ['临顿路', '干将东路', '观前街停车场'], ['竹辉路', '凤凰街', '竹辉路停车场']]) {
      let target = null;
      for (const list of ends.values()) {
        const names = new Set(list.map(({ r }) => nameOf(r.n)));
        if (names.has(road) && names.has(crossRoad)) { const { r, j } = list[0]; target = [r.p[j], r.p[j + 1]]; break; }
      }
      if (!target) { log(`[mini] 停车诱导屏: ${road} 和 ${crossRoad} 不相交`); continue; }
      let best = null;
      along((r) => nameOf(r.n) === road && r.s === STD.MAIN, 12, (r) => r.w / 2 + 1.15, (x, y, ux, uy, nx, ny, r) => {
        const d = Math.hypot(x - target[0], y - target[1]);
        if (d < 30 || d > 150) return false;
        // (The board faces the traffic, so its 1.7 m runs across the pavement: B118, it reached 0.1 m into the road.)
        const ring = footprint(x, y, ux, uy, nx, ny, 0.15, 0.85);
        if (nearJunction(x, y, r, 10) || !free(ring, x, y)) return false;
        // Facing the traffic that comes on toward the junction.
        const toward = (target[0] - x) * ux + (target[1] - y) * uy > 0 ? 1 : -1;
        if (!best || d < best.d) best = { d, x, y, face: Math.atan2(-uy * toward, -ux * toward), ring };
        return false;
      }, 0.2);
      if (best) put(best.x, best.y, best.face, KIT.PARK, text(`${label}|${20 + Math.floor(hash01(best.x * 7 + best.y) * 180)}`), best.ring);
    }
    // Public bike docks: one row of eight on each street the panoramas still show them on, 1.85 m deep, 3.3 / 4.15 m
    // along with the kiosk (B118: on the far side of the street the bikes and the kiosk reached 0.1 m into it). A
    // street's 2.6 m pavement would keep 0.45 m beside it, so first just behind the pavement where nothing stands,
    // then by the kerb.
    for (const road of ['东北街', '景德路']) {
      let done = false;
      for (const behind of [true, false]) {
        along((r) => nameOf(r.n) === road && frontOf(r) >= 2.4, 60, (r) => (behind ? r.w / 2 + frontOf(r) + 0.6 : r.w / 2 + 0.95), (x, y, ux, uy, nx, ny, r) => {
          if (done) return false;
          const face = Math.atan2(-nx, ny), fx = Math.cos(face), fy = Math.sin(face);
          const ring = [[-0.65, -3.3], [1.2, -3.3], [1.2, 4.15], [-0.65, 4.15]].flatMap(([p, q]) => [x - fy * p + fx * q, y + fx * p + fy * q]);
          if (nearJunction(x, y, r, 8) || !free(ring, x, y) || (behind && crossesWalls(ring))) return false;
          // (Turned round over the same ground: the rail and kiosk at the back, the bikes' backs to the street.)
          put(x + nx * 0.55, y + ny * 0.55, Math.atan2(-Math.sin(face), -Math.cos(face)), KIT.DOCK, 8, ring);
          done = true;
          return true;
        });
      }
    }
    // Railings and planters (art-style.html「护栏和花箱」), only where 百度全景 shows them, each a stretch of a named
    // street round a real spot (suzhou-core metres, warped here), on one side (a compass direction):
    //  - the brown lattice railing between the non-motor lane and the pavement, in front of the shops of 干将东路's
    //    north side by 唐家巷 and 百润家 (2021; none by 仓街, 苏公弄, 官太尉桥). The game has no non-motor lane there,
    //    so it stands at the kerb, panels of 1.6 m, unbroken past the trees behind it; the grey kerb railing gives way
    //    to it there (the way's kx, laneFences.ts): one railing, as the panoramas have, not two (r12 had both, R80).
    //  - the light blue and white railing at 景德路's kerb, short runs where the kerb hedges stop (学士街, 养育巷, 2020).
    //  - white square planters in a row along the kerb of 干将东路's south side inside 相门 (2021, 2022).
    //  - red-brown wooden planters with a young tree, along the west pavement of 带城桥路 north of 竹辉路 (2020, 2022).
    //  - dark brown flower troughs joined by low iron rails, in front of the shops at 十全街's west end (2022).
    // Kinds 29-33 (amenities.ts); a railing panel's n is its length in dm, a trough's n is 1 when a rail joins it to the
    // next. The planters' greenery is a tree record (a shrub in the white box, a young osmanthus in the wooden one).
    {
      const RAIL = { LATTICE: 29, BLUE: 30, WHITE: 31, WOOD: 32, TROUGH: 33 };
      const N = [0, 1], S = [0, -1], W = [-1, 0];
      // [street, real x, real y, half length (m), side, kind, spacing (m), offset from the kerb (m), half depth across]
      const RUNS = [
        // (r12 全景: 干将东路's lattice at the kerb of the bike lane, 0.2–0.4 m in, one run unbroken past the trees behind it,
        // 1135 h330, 1147 h320, 2021-04, and no other railing there; the compact map has no bike lane, so 0.3 m in from
        // its kerb, where the grey kerb railing (laneFences.ts, 0.35 m in) stood, which gives way to it (R80: r12 put it
        // 0.6 m in, behind the grey one). The trees behind it at the pavement's back.
        // 景德路's blue rail stands between the motor lanes and the bike lane, 2022-09 b h170 c h180: no bike lane on the
        // compact map's 景德路 either, so at the kerb too, the trees behind it.)
        ['干将东路', 728, -97, 32, N, RAIL.LATTICE, 1.6, 0.3, 0.06],
        ['干将东路', 1136, 17, 32, N, RAIL.LATTICE, 1.6, 0.3, 0.06],
        ['景德路', -1335, 20, 8, S, RAIL.BLUE, 2.0, 0.3, 0.12],
        ['景德路', -1145, 58, 8, N, RAIL.BLUE, 2.0, 0.3, 0.12],
        ['景德路', -1040, 72, 8, S, RAIL.BLUE, 2.0, 0.3, 0.12],
        ['景德路', -858, 108, 6, N, RAIL.BLUE, 2.0, 0.3, 0.12],
        ['干将东路', 1506, 90, 24, S, RAIL.WHITE, 3.0, 0.6, 0.38],
        ['带城桥路', 757, -1640, 6, W, RAIL.WOOD, 5.0, 1.3, 0.62],
        ['带城桥路', 760, -1555, 40, W, RAIL.WOOD, 5.5, 1.3, 0.62],
        ['带城桥路', 762, -1422, 22, W, RAIL.WOOD, 5.5, 1.3, 0.62],
        ['十全街', 30, -1205, 7, N, RAIL.TROUGH, 1.7, 0.55, 0.26],
      ];
      // Narrow keep-outs: the railing may pass a street tree's trunk or a lamp at arm's length, not go through it.
      // (Not the trees for the lattice and the blue rail at the kerb, which run on past them, the trees moved in behind by
      // kerbBand.mjs: r12 全景.)
      const hard = new Raster(gridBounds, 0.25), treesHard = new Raster(gridBounds, 0.25);
      for (let i = 0; i + 3 < street.trees.length; i += TREE_STRIDE) treesHard.strokeLine([street.trees[i], street.trees[i + 1], street.trees[i], street.trees[i + 1]], 0.35);
      for (let i = 0; i + 2 < street.lamps.length; i += 3) hard.strokeLine([street.lamps[i], street.lamps[i + 1], street.lamps[i], street.lamps[i + 1]], 0.3);
      for (let i = 0; i + 2 < soFar.lanterns.length; i += 3) hard.strokeLine([soFar.lanterns[i], soFar.lanterns[i + 1], soFar.lanterns[i], soFar.lanterns[i + 1]], 0.3);
      for (let i = 0; i + 3 < poles.length; i += 4) hard.strokeLine([poles[i], poles[i + 1], poles[i], poles[i + 1]], 0.3);
      for (const st of stopList) hard.fill([st.ring], 1, 1);
      for (const ring of fixRings) hard.fill([ring], 1, 0.2);
      // (The kerb railings stand just up on the pavement: off the carriageways, with no half metre to spare.)
      const kerbs = new Raster(gridBounds, 0.25);
      for (const r of kept) if (r.k <= 3 && !r.u && !((r.s === STD.PEDESTRIAN || r.s === STD.STONE || r.s === STD.OLD_LANE) && !r.o)) kerbs.strokeLine(r.p, r.w / 2 + 0.05);
      const missing = [];
      for (const [name, rx, ry, half, [dx, dy], kind, step, off, depth] of RUNS) {
        const [cx, cy] = warp(rx, ry);
        const placed = [], why = { near: 0, side: 0, junction: 0, hard: 0, solid: 0, road: 0, town: 0 };
        const kerbRail = kind === RAIL.LATTICE || kind === RAIL.BLUE;
        let best = 1e9;
        for (const r of kept) {
          if (nameOf(r.n) !== name || r.k > 3 || r.b || r.u) continue;
          for (const side of r.o ? [-r.o] : [1, -1]) {
            let next = 0;
            for (let j = 0; j + 3 < r.p.length; j += 2) {
              const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
              if (L < 1e-3) continue;
              const ux = (bx - ax) / L, uy = (by - ay) / L, nx = -uy * side, ny = ux * side;
              if (nx * dx + ny * dy < 0.5) { why.side++; next = 0; continue; }
              // (A spot that's taken moves on half a metre; a placed one a full step.)
              for (; next < L; next += 0.5) {
                const px = ax + ux * next, py = ay + uy * next;
                best = Math.min(best, Math.hypot(px - cx, py - cy));
                if (Math.hypot(px - cx, py - cy) > half) continue;
                why.near++;
                const x = px + nx * (r.w / 2 + off), y = py + ny * (r.w / 2 + off);
                const ring = footprint(x, y, ux, uy, nx, ny, step / 2 - 0.05, depth);
                if (nearJunction(x, y, r, 3)) { why.junction++; continue; }
                if (hard.hits([ring]) || (kind !== RAIL.LATTICE && kind !== RAIL.BLUE && treesHard.hits([ring]))) { why.hard++; continue; }
                // (A kerb railing passes a bin or a cabinet standing behind it on the pavement: ISSUES B268.)
                if (solid.hits([ring], kerbRail ? 0.02 : 0.2)) { why.solid++; continue; }
                if (kerbRail && placed.some((q) => Math.hypot(q[0] - x, q[1] - y) < step - 0.2)) continue;
                if (kerbs.hits([ring])) { why.road++; continue; }
                if (!inTownNew(x, y)) { why.town++; continue; }
                next += step - 0.5;
                placed.push([x, y, Math.atan2(-ny, -nx), kind, kind === RAIL.LATTICE || kind === RAIL.BLUE ? Math.round(step * 10) : 0, ring, r, ux, uy]);
              }
              next -= L;
            }
          }
        }
        if (!placed.length) { missing.push(`${name}(${rx},${ry})→(${cx.toFixed(0)},${cy.toFixed(0)}) 最近 ${best.toFixed(0)} m ${JSON.stringify(why)}`); continue; }
        // (B268) The kerb railings run on unbroken (全景 r12): a gap a lamp, a pole or a bus stop left, under 8 m and not
        // at a junction, takes shorter panels up to the thing in the way (n is a panel's length in dm, 6 at least).
        if (kerbRail) {
          const extra = [];
          for (const r of new Set(placed.map((p) => p[6]))) {
            const ps = placed.filter((p) => p[6] === r), [, , , , , , , ux0, uy0] = ps[0];
            ps.sort((p, q) => (p[0] - q[0]) * ux0 + (p[1] - q[1]) * uy0);
            for (let i = 0; i + 1 < ps.length; i++) {
              const p = ps[i], q = ps[i + 1], hp = p[4] / 20, hq = q[4] / 20;
              const ex = p[0] + p[7] * hp, ey = p[1] + p[8] * hp, sx = q[0] - q[7] * hq, sy = q[1] - q[8] * hq;
              const d = Math.hypot(sx - ex, sy - ey);
              if (d < 0.6 || d > 8) continue;
              const ux = (sx - ex) / d, uy = (sy - ey) / d;
              const fnx = -Math.cos(p[2]), fny = -Math.sin(p[2]);
              const okAt = (t) => {
                const x = ex + ux * t, y = ey + uy * t, ring = footprint(x, y, ux, uy, fnx, fny, 0.06, depth);
                return !nearJunction(x, y, r, 3) && !hard.hits([ring]) && !solid.hits([ring], 0.02) && !kerbs.hits([ring]) && inTownNew(x, y);
              };
              let t0 = null;
              const flushRun = (t1) => {
                const len = t1 - t0;
                if (len >= 0.6) {
                  const k = Math.ceil(len / step - 1e-6), pl = len / k;
                  for (let m = 0; m < k; m++) {
                    const c = t0 + pl * (m + 0.5), x = ex + ux * c, y = ey + uy * c;
                    extra.push([x, y, p[2], kind, Math.round(pl * 10), footprint(x, y, ux, uy, fnx, fny, pl / 2 - 0.05, depth), r, ux, uy]);
                  }
                }
                t0 = null;
              };
              for (let t = 0.05; t <= d - 0.05 + 1e-9; t += 0.1) {
                if (okAt(t)) { if (t0 === null) t0 = t - 0.05; } else if (t0 !== null) flushRun(t - 0.1);
              }
              if (t0 !== null) flushRun(d);
            }
          }
          placed.push(...extra);
          if (extra.length) log(`[mini] ${name} 护栏补缝 ${extra.length} 块 (B268)`);
        }
        // A trough joins the next one along when it stands a step away.
        if (kind === RAIL.TROUGH) for (const p of placed) p[4] = placed.some((q) => q !== p && Math.abs(Math.hypot(q[0] - p[0], q[1] - p[1]) - step) < 0.2 && (q[0] - p[0]) * Math.cos(p[2] + Math.PI / 2) + (q[1] - p[1]) * Math.sin(p[2] + Math.PI / 2) > 0) ? 1 : 0;
        // Where the lattice stands, the way's grey kerb railing gives way (kx: its first panel's end to its last's, per way).
        if (kind === RAIL.LATTICE) {
          const byWay = new Map();
          for (const p of placed) byWay.set(p[6], [...(byWay.get(p[6]) ?? []), p]);
          for (const [r, ps] of byWay) {
            if (!r.kp) continue;
            const [, , , , , , , ux, uy] = ps[0], along = (p) => p[0] * ux + p[1] * uy;
            ps.sort((p, q) => along(p) - along(q));
            const a = ps[0], b = ps[ps.length - 1], h = step / 2;
            r.kx = [...(r.kx ?? []), r1(a[0] - ux * h), r1(a[1] - uy * h), r1(b[0] + ux * h), r1(b[1] + uy * h)];
          }
        }
        for (const [x, y, face, k, n, ring] of placed) {
          put(x, y, face, k, n, ring);
          if (k === RAIL.WHITE) street.trees.push(r1(x), r1(y), 0.8, TREE.SHRUB);
          if (k === RAIL.WOOD) street.trees.push(r1(x), r1(y), Math.round((0.75 + hash01(Math.round(x * 13 + y * 7)) * 0.1) * 100) / 100, TREE.OSMANTHUS);
        }
      }
      if (missing.length) log(`[mini] 护栏和花箱：这些地方没放上 ${missing.join(' ')}`);
      Object.assign(KIT, { LATTICE: 29, BLUE: 30, WHITE: 31, WOOD: 32, TROUGH: 33 });
    }
    // Lamps by the street: hanging lanterns on 景德路 west of 学士街 and 带城桥路; tall twin LED lamps on 干将路.
    const HANG = new Set(['景德路', '带城桥路']), TALL = new Set(['干将东路', '干将西路']);
    // (养育巷 red, 全景 2020-03 C6 #2, B117.)
    const FLAG_STREETS = new Map([['临顿路', 0], ['北园路', 1], ['王天井巷', 1], ['河沿下塘', 1], ['中街路', 1], ['养育巷', 1]]);
    const lampWay = new Map();
    for (const r of kept) {
      const n = nameOf(r.n);
      if (HANG.has(n) || TALL.has(n) || n === '十全街' || FLAG_STREETS.has(n)) for (let j = 0; j + 3 < r.p.length; j += 2) lampWay.set(r, n);
    }
    const nearestWay = (x, y) => {
      let best = null, bd = 12;
      for (const sg of fronts.near(x, y, 6)) {
        const d = closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2];
        if (d < bd) { bd = d; best = sg.r; }
      }
      return best;
    };
    const plain = [];
    let flags = 0;
    for (let i = 0; i + 2 < street.lamps.length; i += 3) {
      const [x, y, a] = street.lamps.slice(i, i + 3);
      const r = nearestWay(x, y), n = r ? nameOf(r.n) : '';
      // (景德路: only the stretch without belts, west of 学士街; the belts carry the 宫灯.)
      if (HANG.has(n) && !(n === '景德路' && r.v)) { estateFix.push(x, y, a, KIT.HANG, 0); counts[KIT.HANG] = (counts[KIT.HANG] ?? 0) + 1; continue; }
      if (TALL.has(n) && inTownNew(x, y)) { estateFix.push(x, y, a, KIT.TALL, 0); counts[KIT.TALL] = (counts[KIT.TALL] ?? 0) + 1; continue; }
      if (n === '十全街' && flags++ % 2 === 0) { estateFix.push(x, y, a, KIT.FLAG, 0); counts[KIT.FLAG] = (counts[KIT.FLAG] ?? 0) + 1; }
      // (B116: banners on the lamps of 临顿路 (blue 姑苏) and 北园路, 王天井巷, 中街路 (red 文明苏州), 全景 2019-20.)
      else if (FLAG_STREETS.has(n) && inTownNew(x, y) && flags++ % 2 === 0) { estateFix.push(x, y, a, KIT.FLAG, FLAG_STREETS.get(n)); counts[KIT.FLAG] = (counts[KIT.FLAG] ?? 0) + 1; }
      plain.push(x, y, a);
    }
    street.lamps = plain;
    const label = { 3: 'BENCH', ...Object.fromEntries(Object.entries(KIT).map(([k, v]) => [v, k])) };
    log(`[mini] 街道设施 (G14): ${Object.entries(counts).map(([k, n]) => `${label[k]} ${n}`).join('，')}`);
  }

  // ----- 工地：外墙出新 (ISSUES B69; art-style.html「工地：外墙出新」, B27) -----
  // Four walk-ups (4-6 storeys, on a street or in an estate) having their walls done up at once, far apart: steel
  // tube scaffolding up a long side (the street front if it has room) under green safety netting, a hoarding round the ground before it (dark
  // green panels with a white top band over a yellow-and-black striped foot, 西大营门 2022; or blue profiled sheet,
  // 东二路 2020), a gap in it for the gate, the blue 工程概况牌 by the gate, sand, bricks, cement and rubble in bags
  // (东一路 2020), mud trodden out. Only where the building stands back from the street enough for all that to be off
  // the pavement. Records [ax, ay, bx, by, height, hoarding distance, look]: the front a→b (outside to the right).
  {
    const SITES = 4, GAP = 320, OUT = 3.2;
    const fixed = new Raster(gridBounds, 0.5);
    for (const ring of fixRings) fixed.fill([ring], 1, 0.5);
    const cands = [];
    for (const b of streetBuildings) {
      if (b.style !== STYLE.MODERN || b.h < 10 || b.h > 21 || b.out?.civic) continue;
      const R = b.ring;
      R.forEach((_, e) => {
        // (A street front first; else a long side on the estate's open ground.)
        const front = b.fronts?.[e] === 1;
        const [ax, ay] = R[e], [bx, by] = R[(e + 1) % R.length], L = Math.hypot(bx - ax, by - ay);
        if (L < 12 || L > 34) return;
        const ux = (bx - ax) / L, uy = (by - ay) / L, nx = uy, ny = -ux;
        // The ground before it, to the hoarding and a metre past: clear of streets, houses, walls, trees.
        const yard = [ax - ux * 0.8 + nx * 0.2, ay - uy * 0.8 + ny * 0.2, bx + ux * 0.8 + nx * 0.2, by + uy * 0.8 + ny * 0.2, bx + ux * 0.8 + nx * (OUT + 1), by + uy * 0.8 + ny * (OUT + 1), ax - ux * 0.8 + nx * (OUT + 1), ay - uy * 0.8 + ny * (OUT + 1)];
        if (intrusion(yard).d > 0 || blocked.hits([yard]) || wallLine.hits([yard]) || fixed.hits([yard]) || !inTownNew(ax, ay)) return;
        // And open ground past the hoarding (not a slot between two blocks): no house within 3 m of it.
        const beyond = [ax + nx * (OUT + 1), ay + ny * (OUT + 1), bx + nx * (OUT + 1), by + ny * (OUT + 1), bx + nx * (OUT + 4), by + ny * (OUT + 4), ax + nx * (OUT + 4), ay + ny * (OUT + 4)];
        if (solid.hits([beyond])) return;
        let clear = true;
        for (const q of streetBuildings) if (q !== b && Math.hypot(q.ring[0][0] - ax, q.ring[0][1] - ay) < 60 && pointInRing(q.ring[0], unflat(yard))) clear = false;
        if (clear && !solid.hits([[ax + ux * 0.5 + nx * 0.6, ay + uy * 0.5 + ny * 0.6, bx - ux * 0.5 + nx * 0.6, by - uy * 0.5 + ny * 0.6, bx - ux * 0.5 + nx * OUT, by - uy * 0.5 + ny * OUT, ax + ux * 0.5 + nx * OUT, ay + uy * 0.5 + ny * OUT]])) cands.push({ ax, ay, bx, by, h: b.h, yard, score: hash01(Math.round(ax * 13) + Math.round(ay * 7)) - (front ? 1 : 0) });
      });
    }
    cands.sort((p, q) => p.score - q.score);
    const picked = [];
    for (const c of cands) {
      if (picked.length >= SITES || picked.some((p) => Math.hypot(p.ax - c.ax, p.ay - c.ay) < GAP)) continue;
      picked.push(c);
      sites.push(r1(c.ax), r1(c.ay), r1(c.bx), r1(c.by), c.h, OUT, picked.length % 2);
      fixRings.push(c.yard);
    }
    // Nothing of the street's in the yard.
    const yards = picked.map((c) => unflat(c.yard)), inYard = (x, y) => yards.some((R) => pointInRing([x, y], R));
    street.trees = street.trees.filter((_, i, a) => !inYard(a[i - (i % TREE_STRIDE)], a[i - (i % TREE_STRIDE) + 1]));
    street.vehicles = street.vehicles.filter((_, i, a) => !inYard(a[i - (i % 5)], a[i - (i % 5) + 1]));
    log(`[mini] 工地 (B69): ${picked.length} 处（候选 ${cands.length}）：${picked.map((c) => `(${Math.round(c.ax)},${Math.round(c.ay)})`).join(' ')}`);
  }

  // ----- 仁恒仓街的设施 (ISSUES B70; B52's leftovers) -----
  // No panorama inside; the opening reports (腾讯新闻、搜狐 2023-24) and the satellite: in 叠翠庭院 李尚秀's cats,
  // abstract line drawings in metal sitting on the steps; on 枕河广场 by the inner canal 大卷伸嗣's「重力与恩宠」, a
  // 7 m vase of pierced gold metal; on the square at 仓街 Florentijn Hofman's two stainless magpies「喜上眉梢」; down
  // the canal a row of small white-roofed stalls (the satellite); slim modern lamps in place of the pedestrian
  // streets' palace lanterns. Records in `amenities`: 10 the cats on their steps, 11 the vase, 12 the magpies,
  // 13 a white stall, 14 a slim lamp.
  if (renhengSite) {
    const inSite = (x, y) => pointInRing([x, y], renhengSite);
    let lamps = 0;
    const kept2 = [];
    for (let i = 0; i + 2 < soFar.lanterns.length; i += 3) {
      if (inSite(soFar.lanterns[i], soFar.lanterns[i + 1])) { estateFix.push(soFar.lanterns[i], soFar.lanterns[i + 1], soFar.lanterns[i + 2], 14, 0); lamps++; } else kept2.push(...soFar.lanterns.slice(i, i + 3));
    }
    soFar.lanterns = kept2;
    const at = renhengAt, lv = at.laneV, ang = (u, v) => { const [x0, y0] = at(u, v), [x1, y1] = at(u + 1, v); return Math.atan2(y1 - y0, x1 - x0); };
    const room = (x, y, r) => { const ring = [x - r, y - r, x + r, y - r, x + r, y + r, x - r, y + r]; return !solid.hits([ring], 0.2) && intrusion(ring).d <= 0; };
    const put = (u, v, kind, r, faceOff = 0) => {
      const [x, y] = at(u, v);
      if (!room(x, y, r)) return false;
      estateFix.push(r1(x), r1(y), Math.round((ang(u, v) + faceOff) * 1000) / 1000, kind, 0);
      fixRings.push([x - r, y - r, x + r, y - r, x + r, y + r, x - r, y + r]);
      return true;
    };
    const court = (lv('戴家弄', 158) + lv('三官弄', 158)) / 2;
    const done = { cats: put(158, court, 10, 3, Math.PI / 2), vase: put(201, (lv('戴家弄', 201) + lv('三官弄', 201)) / 2, 11, 2) };
    // The magpies on the square by 仓街 (wherever on it there's room, nearest the corner first).
    done.magpies = [[26, 6], [30, 14], [24, 20], [34, 8], [30, 50], [24, 44]].some(([u, v]) => put(u, v, 12, 2.5, Math.PI / 2));
    // The stalls between the blocks and the lane by the canal: at each step along, the first place across with room.
    let stalls = 0;
    for (let v = lv('狮子口', 200) + 6; v < lv('塔巷', 200) - 4; v += 7) if ([190, 193, 196, 199, 202].some((u) => put(u, v, 13, 1.8, -Math.PI / 2))) stalls++;
    log(`[mini] 仁恒仓街设施 (B70): 现代路灯 ${lamps}，小猫 ${done.cats ? 1 : 0}，宝瓶 ${done.vase ? 1 : 0}，喜鹊 ${done.magpies ? 1 : 0}，白棚 ${stalls}`);
  }

  // ----- 环古城风貌带的灯和坐凳 (ISSUES B71; B61's leftovers) -----
  // Along the moat walk (the footpaths kept in the belts, `mp`): a small 仿古 garden lamp every 30 m on the land side,
  // a bench every 60 m on the water side looking out over the moat. Where there's room (the belts' trees, walls).
  // Records in `amenities`: 15 a garden lamp, 3 a bench.
  {
    const near = new Raster(gridBounds, 0.5);
    for (let i = 0; i + 3 < street.trees.length; i += TREE_STRIDE) near.strokeLine([street.trees[i], street.trees[i + 1], street.trees[i], street.trees[i + 1]], 0.9);
    for (const ring of fixRings) near.fill([ring], 1, 0.5);
    let lamps = 0, benches = 0;
    for (const r of kept) {
      if (!r.mp || r.b) continue;
      let next = 10;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
        if (L < 1e-3) continue;
        const ux = (bx - ax) / L, uy = (by - ay) / L;
        for (; next < L; next += 30) {
          const cx = ax + ux * next, cy = ay + uy * next;
          // Which side the water is: the one wet a few metres out.
          let water = 0;
          for (const sd of [1, -1]) for (let d = 2; d <= 12 && !water; d += 1) if (wet.get(cx - uy * sd * d, cy + ux * sd * d)) water = sd;
          const land = water ? -water : 1;
          const off = r.w / 2 + 0.5;
          const lx = cx - uy * land * off, ly = cy + ux * land * off;
          const ok = (x, y, rad) => { const ring = [x - rad, y - rad, x + rad, y - rad, x + rad, y + rad, x - rad, y + rad]; return !solid.hits([ring], 0.1) && !wallLine.hits([ring], 0.1) && !near.hits([ring]) && !wet.get(x, y) && intrusion(ring).d <= 0 && !onCarriageway(ring); };
          if (ok(lx, ly, 0.3)) { estateFix.push(r1(lx), r1(ly), Math.round(Math.atan2(uy, ux) * 1000) / 1000, 15, 0); near.strokeLine([lx, ly, lx, ly], 0.6); lamps++; }
          if (water && Math.round(next / 30) % 2 === 0) {
            const bx2 = cx - uy * water * (r.w / 2 + 0.8), by2 = cy + ux * water * (r.w / 2 + 0.8);
            // Facing the water: its back to the path.
            const face = Math.atan2(ux * water, -uy * water);
            if (ok(bx2, by2, 0.9)) { estateFix.push(r1(bx2), r1(by2), Math.round(face * 1000) / 1000, 3, 0); near.strokeLine([bx2, by2, bx2, by2], 1.2); benches++; }
          }
        }
        next -= L;
      }
    }
    log(`[mini] 风貌带灯和坐凳 (B71): 庭院灯 ${lamps}，长椅 ${benches}`);
  }

  return { estateGround, onCarriageway, crossesWalls };
}
