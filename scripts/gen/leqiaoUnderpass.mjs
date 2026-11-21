// 乐桥 (干将路 under 人民路) and 人民桥.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, kept, nameOf, LEQIAO_DEPTH, log, addRoad, waterPolys, nameIndex, GANJIANG, wet, ROAD_TABLE_LIST, core,
//   warp, warpFlat, moatRing, vkey
// Changes (what it changes itself; not what it hands to a function, nor a list's members): names (by nameIndex),
//   kept (by addRoad)
// Gives: segsCross, addWalkways, LEQIAO_REACH, leqiaoSegs, inLeqiao, leqiaoSlips, boundary, inTownNew, inE6Ganjiang,
//   inF6Ganjiang, willowsF6, inC6Ganjiang, PAVED_CAR_LANE
import { TREE } from '../lib/streetscape.mjs';
import { cutAt as cutWayAt } from '../lib/lanePaving.mjs';
import { BoxGrid, closestOnSegment, pointInRing, r1, unflat } from '../lib/geometry.mjs';
import { realStreet } from '../lib/frontageTable.mjs';
import { readRoadTable } from '../lib/roadTable.mjs';
import { cellBox } from '../lib/sweepCells.mjs';

export function leqiaoUnderpass(soFar) {
  const { lap, kept, nameOf, LEQIAO_DEPTH, log, addRoad, waterPolys, nameIndex, GANJIANG, wet, ROAD_TABLE_LIST, core,
    warp, warpFlat, moatRing, vkey } = soFar;
  lap('乐桥');
  // ---------- 乐桥: 干将路's carriageways dive under 人民路 ----------
  // In the data 人民路 crosses 干将路 and its canal on bridge ways, with slip
  // roads at the corners for turning traffic; the through carriageways pass
  // underneath in a cutting (see Terrain.buildCuts).
  const segsCross = (p, q) => {
    for (let i = 0; i + 3 < p.length; i += 2)
      for (let j = 0; j + 3 < q.length; j += 2) {
        const [ax, ay, bx, by] = p.slice(i, i + 4), [cx, cy, dx, dy] = q.slice(j, j + 4);
        const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
        if (Math.abs(d) < 1e-9) continue;
        const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
        if (t > 0 && t < 1 && u > 0 && u < 1) return true;
      }
    return false;
  };
  const renminBridges = kept.filter((r) => r.b && nameOf(r.n) === '人民路');
  let sunk = 0;
  for (const r of kept) {
    if (r.k > 1 || r.b || !nameOf(r.n).startsWith('干将')) continue;
    if (renminBridges.some((b) => segsCross(r.p, b.p))) { r.u = LEQIAO_DEPTH; sunk++; }
  }
  log(`[mini] 乐桥: ${sunk} 干将路 carriageway ways sunk under 人民路`);

  lap('人民桥');
  // ---------- 人民桥: a slab bridge with covered walkways (廊桥) ----------
  // Where 人民路 crosses the moat at 南门 it is a modern flat bridge, not a stone
  // hump, and along each side, past the non-motor lane, runs a covered walkway:
  // red pillars under a grey-tiled roof, with pavilions along it (see
  // src/world/corridors.ts). Each walkway is a footway on its own slab beside
  // the carriageway's (fb: flat bridge, cv: covered). 平门桥 and 阊门's bridge
  // have them too (see the moat bridges below).
  const CORRIDOR = 4.2, CORRIDOR_GAP = 0.45, CORRIDOR_EXTEND = 7;
  /**
   * Walkways along carriageway r over the water (`wetAt`), to the right of travel, and to the left
   * as well when `both` (a lone carriageway). Named n; returns how many were added.
   */
  function addWalkways(r, n, wetAt, both = false) {
    const pts = unflat(r.p);
    if (r.o < 0) pts.reverse();
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = cum[cum.length - 1];
    const at = (t) => {
      let i = 0;
      while (i < pts.length - 2 && cum[i + 1] < t) i++;
      const f = Math.min(1, Math.max(0, (t - cum[i]) / (cum[i + 1] - cum[i] || 1)));
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
    };
    let s0 = Infinity, s1 = -Infinity;
    for (let t = 0; t <= total; t += 1) if (wetAt(...at(t))) { s0 = Math.min(s0, t); s1 = Math.max(s1, t); }
    if (s1 - s0 < 10) return 0;
    const from = Math.max(0, s0 - CORRIDOR_EXTEND), to = Math.min(total, s1 + CORRIDOR_EXTEND);
    let added = 0;
    for (const side of both ? [1, -1] : [1]) {
      // The walkway's line: the crossing and a little more, off to the side (the outside).
      const off = (r.w / 2 + CORRIDOR_GAP + CORRIDOR / 2) * side;
      const line = [];
      for (let t = from; t <= to + 0.01; t += Math.min(6, to - from)) {
        const [x0, y0] = at(t - 0.5), [x1, y1] = at(t + 0.5), [x, y] = at(t);
        const l = Math.hypot(x1 - x0, y1 - y0) || 1;
        line.push(r1(x + ((y1 - y0) / l) * off), r1(y - ((x1 - x0) / l) * off));
      }
      addRoad({ k: 4, w: CORRIDOR, p: line, n, b: 1, cv: 1 });
      added++;
    }
    return added;
  }
  {
    const near = waterPolys.filter((w) => w.p.some((v, i) => i % 2 === 1 && v < -1100)).map((w) => ({ p: unflat(w.p), hl: (w.hl ?? []).map(unflat) }));
    const southWet = (x, y) => near.some((w) => pointInRing([x, y], w.p) && !w.hl.some((h) => pointInRing([x, y], h)));
    // Each carriageway's crossing of the moat, and where along it the water is.
    const crossings = [];
    for (const r of kept) {
      if (!r.b || !r.o || nameOf(r.n) !== '人民路') continue;
      let y0 = Infinity, y1 = -Infinity;
      for (let i = 1; i < r.p.length; i += 2) if (southWet(r.p[i - 1], r.p[i])) { y0 = Math.min(y0, r.p[i]); y1 = Math.max(y1, r.p[i]); }
      let wetLen = 0;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
        for (let t = 0.5; t < L; t += 1) if (southWet(ax + ((bx - ax) * t) / L, ay + ((by - ay) * t) / L)) wetLen++;
      }
      if (wetLen >= 30) crossings.push({ r, y: r.p.filter((_, i) => i % 2 === 1).reduce((a, b) => a + b, 0) / (r.p.length / 2) });
    }
    // The southern moat: the crossing furthest south, both carriageways.
    const south = Math.min(...crossings.map((c) => c.y));
    let n = nameIndex('人民桥');
    let walkways = 0;
    for (const c of crossings) {
      if (c.y > south + 30) continue;
      c.r.fb = 1;
      walkways += addWalkways(c.r, n, southWet);
    }
    log(`[mini] 人民桥: ${walkways} covered walkways beside ${crossings.filter((c) => c.r.fb).length} carriageway slabs`);
  }
  // 干将路 has no pavement on the river side, only the green belt down to the
  // water; that width goes to one more motor lane each way. The river's
  // position is real and close by, so the carriageways widen outward, toward
  // the houses (g: no pavement left of travel). Junction vertices other roads
  // share move with them; where the two carriageways meet, their pushes cancel.
  // Down in the 乐桥 cutting there are only two lanes (the third stays up as the
  // slip road beside it), so the sunk ways keep their width; their inner edge
  // lines up with the widened ways' either way.
  const EXTRA_LANE = 3.3;
  {
    const pushes = new Map();
    let widened = 0, verges = 0;
    for (const r of kept) {
      if (!GANJIANG.has(nameOf(r.n)) || r.k !== 0 || !r.o || r.w >= 12) continue;
      const n = r.p.length / 2;
      for (let i = 0; i < n && !r.u; i++) {
        // Right of travel at the vertex: the average of its segments' right normals.
        let rx = 0, ry = 0;
        for (const [a, b] of [[i - 1, i], [i, i + 1]]) {
          if (a < 0 || b >= n) continue;
          const dx = r.p[b * 2] - r.p[a * 2], dy = r.p[b * 2 + 1] - r.p[a * 2 + 1], L = Math.hypot(dx, dy) || 1;
          rx += (dy / L) * r.o;
          ry += (-dx / L) * r.o;
        }
        const rl = Math.hypot(rx, ry) || 1;
        const k = `${r.p[i * 2]},${r.p[i * 2 + 1]}`;
        const q = pushes.get(k) ?? { x: 0, y: 0, n: 0 };
        q.x += (rx / rl) * EXTRA_LANE / 2;
        q.y += (ry / rl) * EXTRA_LANE / 2;
        q.n++;
        pushes.set(k, q);
      }
      // Only where the river runs along the left (the median side) does the pavement give way to lawn.
      let samples = 0, river = 0;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const [ax, ay, bx, by] = r.p.slice(i, i + 4);
        const L = Math.hypot(bx - ax, by - ay);
        if (L < 1) continue;
        const lx = (-(by - ay) / L) * r.o, ly = ((bx - ax) / L) * r.o;
        for (let t = 2; t < L; t += 6) {
          samples++;
          for (let d = r.w / 2 + 0.5; d < r.w / 2 + 25; d += 1) {
            if (wet.get(ax + ((bx - ax) * t) / L + lx * d, ay + ((by - ay) * t) / L + ly * d)) { river++; break; }
          }
        }
      }
      if (samples && river >= samples * 0.5) { r.g = 1; verges++; }
      if (r.u) continue;
      r.w = r1(r.w + EXTRA_LANE);
      widened++;
    }
    for (const r of kept) {
      for (let i = 0; i < r.p.length; i += 2) {
        const q = pushes.get(`${r.p[i]},${r.p[i + 1]}`);
        if (!q) continue;
        r.p[i] = r1(r.p[i] + q.x / q.n);
        r.p[i + 1] = r1(r.p[i + 1] + q.y / q.n);
      }
    }
    log(`[mini] 干将路: ${widened} carriageway ways widened by a lane, ${verges} with lawn instead of pavement on the river side`);
  }

  // 乐桥: where a slip road forks off a sunk carriageway's end (or joins it), the two leave one point
  // at a narrow angle, and a cutting that dropped from that point would stand its wall and flower
  // boxes across the slip road's first twenty metres. On the street the carriageway stays up beside
  // the slip road until they are far enough apart, as 干将东路 does at the south-east corner, where
  // the cutting comes up short of 锦帆路 and the slip road runs on beside it (ISSUES R45). Its first
  // stretch becomes an ordinary carriageway; the cutting begins where the slip road clears the
  // cutting's wall at once and, a few metres on where it is deep enough for them, the flower boxes.
  /**
   * Those first stretches (`lu`, dropped before the data is written), still the cutting's as far as the
   * slip roads beside it go; the slip roads lay the frontage there (streetProfiles.mjs).
   */
  const liftedWays = [];
  {
    /** CUT_WALL (terrain.ts), the flower boxes along the top (PLANTER.to in viaducts.ts) and a kerb's room. */
    const WALL = 0.35, BOXES = 2.1, ROOM = 0.3;
    /** How far down the ramp the balustrade and boxes start (where it is 0.35 m deep, viaducts.ts `railed`). */
    const RAILED = 3.5;
    /** A junction vertex this little further on takes the cutting's start instead: no stub of a ramp between. */
    const SNAP = 15;
    const uses = new Map();
    for (const r of kept) for (let i = 0; i < r.p.length; i += 2) {
      const k = `${r.p[i]},${r.p[i + 1]}`;
      if (!uses.has(k)) uses.set(k, new Set());
      uses.get(k).add(r);
    }
    let lifted = 0;
    for (const r of [...kept]) {
      if (!r.u) continue;
      for (const atStart of [true, false]) {
        const pts = unflat(r.p);
        if (!atStart) pts.reverse();
        const [nx, ny] = pts[0];
        const slip = [...uses.get(`${nx},${ny}`)].find((o) => o !== r && !o.u && !o.b && o.o && !nameOf(o.n) && o.k <= 1 && o.p.length >= 4
          && ((o.p[0] === nx && o.p[1] === ny) || (o.p[o.p.length - 2] === nx && o.p[o.p.length - 1] === ny)));
        if (!slip) continue;
        const cum = [0];
        for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
        const L = cum[cum.length - 1];
        const at = (s) => {
          let i = 0;
          while (i + 2 < pts.length && cum[i + 1] < s) i++;
          const f = Math.min(1, Math.max(0, (s - cum[i]) / (cum[i + 1] - cum[i] || 1)));
          return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
        };
        const apart = (s) => {
          const [x, y] = at(s);
          let d = Infinity;
          for (let j = 0; j + 3 < slip.p.length; j += 2) d = Math.min(d, closestOnSegment(x, y, slip.p[j], slip.p[j + 1], slip.p[j + 2], slip.p[j + 3])[2]);
          return d;
        };
        const wall = r.w / 2 + WALL + slip.w / 2 + ROOM, boxes = wall + BOXES;
        let s = 0;
        while (s < Math.min(L - 20, 60) && !(apart(s) >= wall && apart(s + RAILED) >= boxes)) s += 0.5;
        if (s < 1 || s >= Math.min(L - 20, 60)) continue;
        // The cutting starts at the vertex there, or at a junction a little further on.
        let cut = pts.findIndex((_, i) => cum[i] >= s && cum[i] <= s + SNAP && i > 0 && i < pts.length - 1
          && [...(uses.get(`${pts[i][0]},${pts[i][1]}`) ?? [])].some((o) => o !== r && !o.u));
        const up0 = cut < 0 ? s : cum[cut];
        if (cut < 0) {
          const i = cum.findIndex((c) => c > s);
          pts.splice(i, 0, at(s).map(r1));
          cut = i;
        }
        // Up on the street a kink of the cutting's line would be an S in the lanes: the stretch runs straight
        // from junction to junction.
        const up = pts.slice(0, cut + 1).filter((q, i) => i === 0 || i === cut || [...(uses.get(`${q[0]},${q[1]}`) ?? [])].some((o) => o !== r));
        const down = pts.slice(cut);
        const street = { ...r, p: (atStart ? up : up.reverse()).flat(), lu: 1 };
        delete street.u;
        addRoad(street);
        liftedWays.push(street);
        r.p = (atStart ? down : down.reverse()).flat();
        lifted++;
        log(`[mini] 乐桥: ${nameOf(r.n)} at (${Math.round(nx)},${Math.round(ny)}) stays up for ${Math.round(up0)} m beside its slip road`);
      }
    }
    log(`[mini] 乐桥: ${lifted} cutting ends moved clear of the slip roads forking off them`);
  }

  // 乐桥: the cutting runs only as far as the 路面表s' 下穿 rows say (R69/R70): 干将西路 -345..-228 and 干将东路 -220..-88
  // (全景 2022-09: down from 三山街's mouth, up again short of 锦帆路's). The OSM ways sunk whole had run on under both
  // mouths. A sunk way keeps u between the warped ends of those rows (their spans along the street, joined across a gap
  // under 15 m: under 人民路 where one table ends and the next begins); beyond, it is an ordinary carriageway on the
  // ground, and the cutting ramps up from the cut (Terrain.buildCuts). The ground stretches count as the cutting's where
  // the slip roads lay their frontage (lu, liftedWays), as the stretches lifted above.
  {
    const ends = [];
    for (const [cell, road] of ROAD_TABLE_LIST) {
      const t = readRoadTable(`docs/sweep/${cell}-${road}-路面.tsv`), real = realStreet(core, road, { box: cellBox(cell) });
      if (t.errors.length || !real) continue;
      for (const r of t.rows) if (r.层 === '下穿') {
        const at = (x) => warp(...(t.axis === 'y' ? [real.realMid('y', x), x] : [x, real.realMid('x', x)]));
        ends.push({ road, a: at(+r.x从), b: at(+r.x到) });
      }
    }
    let trimmed = 0;
    for (const r of [...kept]) {
      if (!r.u || !ends.length) continue;
      const name = nameOf(r.n);
      const cum = [0];
      for (let i = 2; i < r.p.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(r.p[i] - r.p[i - 2], r.p[i + 1] - r.p[i - 1]));
      const L = cum[cum.length - 1];
      const sAt = ([x, y]) => {
        let best = null;
        for (let i = 0; i + 3 < r.p.length; i += 2) {
          const [px, py, d] = closestOnSegment(x, y, ...r.p.slice(i, i + 4));
          if (!best || d < best.d) best = { d, s: cum[i / 2] + Math.hypot(px - r.p[i], py - r.p[i + 1]) };
        }
        return best;
      };
      // (Spans of the 下穿 rows of any table that lie alongside this way: a way of 干将西路 runs on under 人民路 into
      // 干将东路's table.)
      const spans = ends.map((e) => [sAt(e.a), sAt(e.b)]).filter(([p, q]) => p.d < 40 || q.d < 40).map(([p, q]) => [Math.min(p.s, q.s), Math.max(p.s, q.s)]).sort((p, q) => p[0] - q[0]);
      if (!spans.length) continue;
      const joined = [spans[0].slice()];
      for (const sp of spans.slice(1)) { const last = joined[joined.length - 1]; if (sp[0] - last[1] < 15) last[1] = Math.max(last[1], sp[1]); else joined.push(sp.slice()); }
      const lo = Math.min(...joined.map((j) => j[0])), hi = Math.max(...joined.map((j) => j[1]));
      const cuts = [lo >= 3 ? lo : null, L - hi >= 3 ? hi : null].filter((c) => c != null);
      if (!cuts.length) continue;
      const parts = cutWayAt(r.p, cuts, 0.5);
      let at = 0;
      const made = parts.map((p) => { const a = at; for (let j = 2; j < p.length; j += 2) at += Math.hypot(p[j] - p[j - 2], p[j + 1] - p[j - 1]); return { p, a, b: at }; });
      const inside = made.find((q) => q.a >= lo - 1 && q.b <= hi + 1);
      if (!inside) continue;
      for (const q of made) {
        if (q === inside) continue;
        const street = { ...r, p: q.p, lu: 1 };
        delete street.u;
        addRoad(street);
        liftedWays.push(street);
        trimmed++;
      }
      r.p = inside.p;
      log(`[mini] 乐桥: ${name} sunk only ${Math.round(inside.b - inside.a)} m of ${Math.round(L)} m, as the 路面表's 下穿 rows`);
    }
    log(`[mini] 乐桥: ${trimmed} stretches of the cutting's ways back up on the ground past the 下穿 rows`);
  }

  lap('乐桥');
  // ---------- 乐桥: along the cutting ----------
  // The length of the cutting is all stone: granite walls under balustrades
  // lined with flower boxes, the narrow river between the two cuttings, the
  // slip roads outside them. No lawns and no trees, only the lantern lamps
  // (百度全景, 2022). `inLeqiao`: within reach of a sunk carriageway's edge,
  // which takes in its walls, the river beside it and the slip road and
  // pavement beyond.
  const LEQIAO_REACH = 14;
  const leqiaoSegs = new BoxGrid(30);
  for (const r of kept) {
    if (!r.u) continue;
    for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4);
      leqiaoSegs.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), [ax, ay, bx, by, r.w / 2 + LEQIAO_REACH]);
    }
  }
  const inLeqiao = (x, y) => {
    for (const s of leqiaoSegs.near(x, y, 25)) if (closestOnSegment(x, y, s[0], s[1], s[2], s[3])[2] < s[4]) return true;
    return false;
  };
  // The slip roads beside the cutting have no pavement on the cutting side (the balustrade's flower
  // boxes come down to their kerb) and a planter railing along the other kerb, as 干将路 has.
  const leqiaoSlips = [];
  {
    let slips = 0;
    for (const r of kept) {
      if (nameOf(r.n) || !r.o || r.k > 1 || r.b || r.u || r.p.length < 4) continue;
      let total = 0, hit = 0;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), L = Math.hypot(bx - ax, by - ay);
        for (let t = 0.5; t < L; t += 1) {
          total++;
          const x = ax + ((bx - ax) * t) / L, y = ay + ((by - ay) * t) / L;
          const near = (q) => closestOnSegment(x, y, q[0], q[1], q[2], q[3])[2] < 16;
          // Beside the cutting, or beside the stretch of it that stays up where they fork (liftedWays).
          if ([...leqiaoSegs.near(x, y, 20)].some(near) || liftedWays.some((o) => o.p.some((_, k) => k % 2 === 0 && k + 3 < o.p.length && near(o.p.slice(k, k + 4))))) hit++;
        }
      }
      if (total < 20 || hit < total * 0.55) continue;
      r.g = 1;
      r.kp = 1;
      // (The street it serves, gn: the nearest of the cutting's ways at its middle. The 路面表 writes its 地面 rows of these
      // service roads, which roadCheck finds by it; the way keeps no name of its own, for the shops and signs, R70.)
      {
        const mid = Math.floor(r.p.length / 4) * 2, mx = r.p[mid], my = r.p[mid + 1];
        let best = null;
        for (const o of [...kept.filter((q) => q.u), ...liftedWays]) for (let j = 0; j + 3 < o.p.length; j += 2) { const d = closestOnSegment(mx, my, ...o.p.slice(j, j + 4))[2]; if (!best || d < best.d) best = { d, n: o.n }; }
        if (best && best.n >= 0) r.gn = best.n;
      }
      leqiaoSlips.push(r);
      slips++;
    }
    log(`[mini] 乐桥: ${slips} slip roads beside the cutting`);
  }

  const boundary = warpFlat(moatRing.flat(), true, 5, 0.5);
  const boundaryRing = unflat(boundary);
  const inTownNew = (x, y) => pointInRing([x, y], boundaryRing);

  /** Whether a compact-map x on 干将路 lies within grid cell E6 (real x 0..500), the stretch swept on 11-04 (B115). */
  // (B116: from 乐桥 east too, D6 全景 2022-09 #5 shows the crape myrtles in flower there.)
  const inE6Ganjiang = (x) => x > warp(-70, -270)[0] && x < warp(500, -175)[0];
  /** Grid cell F6 on 干将东路 (real x 500..1000), swept on 11-04 (B120): whitewashed camphors, poster light boxes. */
  const inF6Ganjiang = (x) => x >= warp(500, -175)[0] && x < warp(1000, -50)[0];
  /** Where F6's river belt still has its weeping willows (real x 690..860, 全景 2022-09/11 #11–13, #19–21); either side of
   * it crape myrtles, cloud-pruned pines and young trees on stakes, as in E6 (#1, #4, #8, #22). */
  const willowsF6 = (x) => x > warp(690, -135)[0] && x < warp(860, -105)[0];
  /** Whether a compact-map x on 干将西路 lies in grid cell C6 (real x -1000..-400), swept on 11-04 (B117): no willows by the
   * water (全景 2022-09: camphors, cherries, a cloud-pruned pine over a red-flowering hedge west of 养育巷; 2021-04 east of
   * it the belt dug over and replanted with young trees on stakes). */
  const inC6Ganjiang = (x) => x > warp(-1000, -470)[0] && x < warp(-400, -370)[0];
  /** East of 养育巷 to just short of 乐桥 (real x -770..-400) 干将西路's kerbs had plain grey railings (全景 2021-04, the
   * newest there), not the flower-box ones of 2022 either side (B117). */
  const greyRailGanjiangW = (x) => x > warp(-770, -440)[0] && x < warp(-400, -370)[0];
  // 干将路 has no railed-off non-motor lane: its three lanes run to the kerb, and along the kerb
  // stands a railing: west of 乐桥 a black steel one with flower boxes (花箱护栏) between its panels,
  // east of it a plain grey steel one (百度全景 2019-22, ISSUES B58). Big camphors in the pavements.
  // (Inside the moat: beyond it the road is another.)
  {
    let planterRails = 0;
    for (const r of kept) {
      if (!GANJIANG.has(nameOf(r.n)) || !r.o || r.b || r.u || r.k > 0) continue;
      const mid = Math.floor(r.p.length / 4) * 2;
      if (!inTownNew(r.p[mid], r.p[mid + 1])) continue;
      r.kp = nameOf(r.n) === '干将东路' || greyRailGanjiangW(r.p[mid]) ? 2 : 1;
      // (Whitewashed in E6, 宫巷口 to 公园路, 全景 2021-22; the grid sweep, B115. And in F6 to 官太尉桥, 2021-22, B120.)
      r.pt = inE6Ganjiang(r.p[mid]) || inF6Ganjiang(r.p[mid]) ? TREE.CAMPHOR_STREET : TREE.CAMPHOR;
      planterRails++;
    }
    log(`[mini] 干将路: railings along the kerb of ${planterRails} carriageway ways`);
  }

  /** The lane cars drive down a paved street that takes them one way (宫巷 south of 碧凤坊; m, R43). */
  const PAVED_CAR_LANE = 6;

  // The trees in the pavements of the streets (小马路) inside the moat, as the 百度全景 shows them (2019-22, ISSUES G8),
  // where the kind the streetscape picks from the name is wrong; NO_TREES where the pavements have none (compound walls,
  // shops to the kerb, poles and stone balls). Streets laid out in streetProfiles.mjs keep their `walkTree`.
  {
    const NO_TREES = -1;
    const STREET_TREES = {
      十梓街: TREE.PLANE, 平齐路: TREE.PLANE, 白塔东路: TREE.PLANE, 西北街: TREE.PLANE, 北仓街: TREE.PLANE, 民治路: TREE.PLANE,
      // (B116, the first ten cells again: whitewashed planes, 全景 2019-04.)
      皮市街: TREE.PLANE_STREET, 旧学前: TREE.PLANE_STREET, 因果巷: TREE.PLANE_STREET, 大新巷: TREE.PLANE_STREET,
      // (E6 sweep, B115: their planes whitewashed round the foot, 全景 2019-04, 2022-11.)
      公园路: TREE.PLANE_STREET, 五卅路: TREE.PLANE_STREET, 环体路: TREE.PLANE_STREET,
      学士街: TREE.CAMPHOR, 吉庆街: TREE.CAMPHOR, 平桥直街: TREE.CAMPHOR,
      东中市: TREE.GINKGO,
      北园路: NO_TREES, 西中市: NO_TREES, 廖家巷: NO_TREES, 南新路: NO_TREES, 星桥巷: NO_TREES, 东二路: NO_TREES, 东一路: NO_TREES,
      庭园路: NO_TREES, 校场桥路: NO_TREES, 庆元坊: NO_TREES, 丁家巷: NO_TREES, 三山街: NO_TREES,
      // (D6 sweep, B113: 锦帆路, 富仁坊巷 and 嘉馀坊 have poles and parked cars and motorbikes along their kerbs, no trees,
      // 全景 2019-04, 2020-03; made 小马路 they would take the street trees.)
      锦帆路: NO_TREES, 富仁坊巷: NO_TREES, 嘉馀坊: NO_TREES, 普福寺路: NO_TREES,
      // (ISSUES G10) 宫巷 a pedestrian street under big whitewashed camphors; 桃花坞大街's and 建新巷's street stretches have none.
      宫巷: TREE.CAMPHOR_STREET, 桃花坞大街: NO_TREES, 建新巷: NO_TREES,
    };
    let set = 0;
    for (const r of kept) {
      const kind = STREET_TREES[nameOf(r.n)];
      if (kind === undefined || r.pt != null || r.b || r.u) continue;
      const mid = Math.floor(r.p.length / 4) * 2;
      if (!inTownNew(r.p[mid], r.p[mid + 1])) continue;
      r.pt = kind;
      set++;
    }
    log(`[mini] street trees as in the panoramas: ${set} ways`);
  }
  // Plain grey steel railings along both kerbs (ISSUES B77, G8): 东中市 (全景 2022-01) and 三山街 (2020-03).
  {
    let n = 0;
    for (const r of kept) {
      if (!['东中市', '三山街'].includes(nameOf(r.n)) || r.b || r.u || r.k > 1) continue;
      const mid = Math.floor(r.p.length / 4) * 2;
      if (!inTownNew(r.p[mid], r.p[mid + 1])) continue;
      r.kp = 2;
      n++;
    }
    log(`[mini] kerb railings on 东中市, 三山街: ${n} ways`);
  }


  // Streets that really end at another but run on across it in OSM (ISSUES R40): 南新路 comes down the moat's
  // east bank to 景德路 by 景德桥 and stops (百度全景 景德桥 2022, 卫星图: the moat belt south of it); OSM carries
  // it on across both carriageways into the bank. Cut where it first meets the street (a point they share, or
  // else where it crosses, which goes into the street too), keeping the longer side: a T junction, which the
  // next step links across the median.
  {
    const ENDS = [['南新路', '景德路']];
    const lengthOf = (p) => { let s = 0; for (let k = 0; k + 3 < p.length; k += 2) s += Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]); return s; };
    for (const [aName, bName] of ENDS) {
      const bs = kept.filter((r) => nameOf(r.n) === bName);
      const shared = new Set(bs.flatMap((b) => b.p.flatMap((v, k) => (k % 2 ? [] : [vkey(v, b.p[k + 1])]))));
      for (const a of kept.filter((r) => nameOf(r.n) === aName)) {
        let at = -1;
        for (let i = 2; i + 2 < a.p.length && at < 0; i += 2) if (shared.has(vkey(a.p[i], a.p[i + 1]))) at = i;
        if (at < 0) {
          for (let i = 0; i + 3 < a.p.length && at < 0; i += 2) {
            let best = null;
            for (const b of bs) for (let j = 0; j + 3 < b.p.length; j += 2) {
              const [ax, ay, bx, by] = a.p.slice(i, i + 4), [cx, cy, dx, dy] = b.p.slice(j, j + 4);
              const den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
              if (!den) continue;
              const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den;
              if (t <= 0 || t >= 1 || u <= 0 || u >= 1) continue;
              if (!best || t < best.t) best = { t, b, j, x: r1(ax + (bx - ax) * t), y: r1(ay + (by - ay) * t) };
            }
            if (!best) continue;
            a.p.splice(i + 2, 0, best.x, best.y);
            best.b.p.splice(best.j + 2, 0, best.x, best.y);
            at = i + 2;
          }
        }
        if (at < 0) continue;
        const before = a.p.slice(0, at + 2), after = a.p.slice(at);
        a.p = lengthOf(before) >= lengthOf(after) ? before : after;
        log(`[mini] ${aName} ends at ${bName} (${a.p[at] ?? a.p[0]}, ${a.p[at + 1] ?? a.p[1]})`);
      }
    }
  }
  return { segsCross, addWalkways, LEQIAO_REACH, leqiaoSegs, inLeqiao, leqiaoSlips, boundary, inTownNew, inE6Ganjiang,
    inF6Ganjiang, willowsF6, inC6Ganjiang, PAVED_CAR_LANE };
}
