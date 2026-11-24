// The bridges over the moat.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, boundary, wet, kept, nameOf, segsCross, nameIndex, addWalkways, pois, log, spliceRoads, vkey, addRoad,
//   waterPolys, green, addGreen, R9
// Changes (what it changes itself; not what it hands to a function, nor a list's members): pois,
//   names (by nameIndex), kept (by addRoad spliceRoads), green (by addGreen)
// Gives: moatBridges, moatLamps, moatLanterns, onMoatDeck
import { cleanRoutes } from '../lib/routeClean.mjs';
import { FAR_BANK, frontOf, LATE_ROAD, walkOf } from '../lib/roadStandard.mjs';
import { BoxGrid, closestOnSegment, pointInRing, r1, signedArea, unflat } from '../lib/geometry.mjs';
import { MOAT_BRIDGES } from './data/moatCrossings.mjs';

/** Where two polylines (flat [x, y, ...]) cross: [[x, y], ...]. */
function crossPoints(p, q) {
  const out = [];
  for (let i = 0; i + 3 < p.length; i += 2) for (let j = 0; j + 3 < q.length; j += 2) {
    const ax = p[i], ay = p[i + 1], dx = p[i + 2] - ax, dy = p[i + 3] - ay, cx = q[j], cy = q[j + 1], ex = q[j + 2] - cx, ey = q[j + 3] - cy;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((cx - ax) * ey - (cy - ay) * ex) / den, u = ((cx - ax) * dy - (cy - ay) * dx) / den;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) out.push([ax + dx * t, ay + dy * t]);
  }
  return out;
}

/** The crossings of two polylines at no point of both. */
function missedCrossings(p, q) {
  const has = (l, [x, y]) => { for (let j = 0; j < l.length; j += 2) if (Math.abs(l[j] - x) < 1e-6 && Math.abs(l[j + 1] - y) < 1e-6) return true; return false; };
  return crossPoints(p, q).filter((X) => !(has(p, X) && has(q, X)));
}

/** Puts point P into the polyline p (flat) on its nearest piece, unless it is one of p's points already. */
function putPoint(p, [x, y]) {
  let best = null;
  for (let j = 0; j + 3 < p.length; j += 2) {
    if ((p[j] === x && p[j + 1] === y) || (p[j + 2] === x && p[j + 3] === y)) return;
    const d = closestOnSegment(x, y, p[j], p[j + 1], p[j + 2], p[j + 3])[2];
    if (!best || d < best.d) best = { d, j };
  }
  p.splice(best.j + 2, 0, x, y);
}

export function moatCrossings(soFar) {
  const { lap, boundary, wet, kept, nameOf, segsCross, nameIndex, addWalkways, pois, log, spliceRoads, vkey, addRoad,
    waterPolys, green, addGreen, R9 } = soFar;
  lap('the moat bridges');
  /** Width of a moat bridge's railed-off non-motor lane; lamps along its parapets, about this far apart. */
  const MOAT_FENCE = 2.5, MOAT_LAMP_SPACING = 24;
  const moatBridges = [], moatLamps = [], moatLanterns = [];
  {
    const ring = [...boundary, boundary[0], boundary[1]];
    const meanY = (r) => r.p.filter((_, i) => i % 2 === 1).reduce((a, b) => a + b, 0) / (r.p.length / 2);
    const wetAt = (x, y) => wet.get(x, y);
    const done = [], missing = [];
    for (const B of MOAT_BRIDGES) {
      const ways = kept.filter((r) => r.b && !r.cv && nameOf(r.n) === B.road && segsCross(r.p, ring) && (B.north === undefined || meanY(r) > 0 === B.north));
      if (!ways.length) { missing.push(B.road); continue; }
      const pair = ways.length === 2 && ways.every((r) => r.o);
      for (const r of ways) {
        r.bx = 1;
        if (pair && B.median) r.m = B.median === 'rail' ? 1 : 3;
        if (B.fence && r.o) { r.f = MOAT_FENCE; delete r.fp; delete r.v; }
      }
      // The deck's centre line: down the middle of the carriageways, a little past the bridge ways at either end.
      const A = ways[0];
      let c = unflat(A.p), half = A.w / 2;
      if (pair) {
        // (How far apart the carriageways run over the water: their ends may splay apart on land.)
        const other = ways[1], apart = [], wetApart = [];
        c = c.map(([x, y]) => {
          let best = null;
          for (let j = 0; j + 3 < other.p.length; j += 2) {
            const q = closestOnSegment(x, y, other.p[j], other.p[j + 1], other.p[j + 2], other.p[j + 3]);
            if (!best || q[2] < best[2]) best = q;
          }
          apart.push(best[2]);
          if (wetAt((x + best[0]) / 2, (y + best[1]) / 2)) wetApart.push(best[2]);
          return [(x + best[0]) / 2, (y + best[1]) / 2];
        });
        half = Math.max(...(wetApart.length ? wetApart : [Math.min(...apart)])) / 2 + Math.max(A.w, other.w) / 2;
      }
      const stretch = (p, q) => { const L = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; return [p[0] + ((p[0] - q[0]) / L) * 10, p[1] + ((p[1] - q[1]) / L) * 10]; };
      c = [stretch(c[0], c[1]), ...c, stretch(c[c.length - 1], c[c.length - 2])];
      const walk = B.corridor ? 0 : walkOf(A);
      // The car streets the bridge ways cross on land (莫邪路 at 娄门桥 and 相门桥, 广济路, 东汇路, 南门路: ISSUES 丙1 R88):
      // the deck stops short of their pavements, and below the ways are cut there and meet them in an ordinary junction.
      // (Out of town, on dry land, where the two have no point in common: in town OSM's ways share their crossings.)
      const crossers = kept.filter((o) => !o.bx && o.k <= 2 && !o.u && !o.ar && !ways.includes(o) && ways.some((r) => missedCrossings(r.p, o.p).some(([x, y]) => !wetAt(x, y) && !pointInRing([x, y], unflat(boundary)))));
      // Only over the moat: where the carriageways themselves are over water, around where they cross the
      // town's edge (between 干将路's carriageways the line runs down 干将河 into the town).
      {
        const cum = [0];
        for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]));
        const total = cum[cum.length - 1];
        const at = (t) => {
          let i = 0;
          while (i < c.length - 2 && cum[i + 1] < t) i++;
          const L = cum[i + 1] - cum[i] || 1, f = Math.min(1, Math.max(0, (t - cum[i]) / L));
          return [c[i][0] + (c[i + 1][0] - c[i][0]) * f, c[i][1] + (c[i + 1][1] - c[i][1]) * f, (c[i + 1][0] - c[i][0]) / L, (c[i + 1][1] - c[i][1]) / L];
        };
        const side = pair ? half - Math.max(A.w, ways[1].w) / 2 : 0;
        const wetHere = (t) => { const [x, y, tx, ty] = at(t); return side ? wetAt(x + ty * side, y - tx * side) || wetAt(x - ty * side, y + tx * side) : wetAt(x, y); };
        let edge = -1;
        for (let i = 0; i + 1 < c.length && edge < 0; i++) if (segsCross([...c[i], ...c[i + 1]], ring)) edge = (cum[i] + cum[i + 1]) / 2;
        if (edge >= 0) {
          // Out from the edge to the last water under the bridge ways themselves (not the 10 m run on past their ends),
          // dry stretches and all: 新市桥 crosses the moat and, past 45 m of bank, the 9 m stream on its east, OSM's one
          // bridge way (全景 2016-02 and 2022-09: the white balustrades run on over it to the junction). The deck stopped
          // on the bank and left the stream across the road (ISSUES R44).
          const lastWet = (dir) => {
            let last = edge;
            for (let t = edge; t >= 10 && t <= total - 10; t += dir) if (wetHere(t)) last = t;
            return last;
          };
          // On land, only as far as the carriageways stay within the deck (齐门大桥's part on the bank: R46).
          const fits = (t) => {
            const [x, y] = at(t);
            return ways.every((r) => {
              let d = Infinity;
              for (let j = 0; j + 3 < r.p.length; j += 2) d = Math.min(d, closestOnSegment(x, y, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3])[2]);
              return d + r.w / 2 <= half + 0.6;
            });
          };
          // Nor onto a street it crosses: the deck's end, all across, outside that street's carriageway and pavements.
          const clear = (t) => {
            if (!crossers.length) return true;
            const [x, y, tx, ty] = at(t);
            for (let k = -4; k <= 4; k++) {
              const px = x + ty * (half + walk) * (k / 4), py = y - tx * (half + walk) * (k / 4);
              for (const o of crossers) for (let j = 0; j + 3 < o.p.length; j += 2) if (closestOnSegment(px, py, o.p[j], o.p[j + 1], o.p[j + 2], o.p[j + 3])[2] < o.w / 2 + walkOf(o)) return false;
            }
            return true;
          };
          const past = (t0, dir) => {
            let t = t0;
            while (Math.abs(t - t0) < 11 && t + dir >= 0 && t + dir <= total && fits(t + dir) && clear(t + dir)) t += dir;
            return t;
          };
          const from = Math.max(0, past(lastWet(-1), -1)), to = Math.min(total, past(lastWet(1), 1));
          // Where the deck comes down on the town's side: the bridge ways are cut there below, and on from it they are
          // the street, with its pavements and lines (ISSUES R46).
          const deckEnds = [at(from), at(to)], townEnd = deckEnds.find(([x, y]) => pointInRing([x, y], unflat(boundary)));
          if (townEnd) for (const r of ways) r.deckEnd = townEnd.slice(0, 2);
          // And where it comes down on the far bank: on from there they are the street too (丙1).
          const farEnd = townEnd && deckEnds.find((e) => e !== townEnd);
          if (farEnd) for (const r of ways) r.deckOut = farEnd.slice(0, 2);
          if (crossers.length) {
            for (const r of ways) r.meets = crossers;
            log(`[mini] moat bridge ${B.bridge ?? B.road} meets on the far bank ${crossers.map((o) => nameOf(o.n) || '无名').join(' ')}${!clear(from) || !clear(to) ? '; its deck over the water reaches one of them' : ''}`);
          }
          const clipped = [at(from).slice(0, 2)];
          for (let i = 1; i < c.length - 1; i++) if (cum[i] > from && cum[i] < to) clipped.push(c[i]);
          clipped.push(at(to).slice(0, 2));
          c = clipped;
        }
      }
      const w = 2 * (half + walk);
      // The carriageways across it, right of its line positive: offset, width, direction along the line
      // (0 both ways), and the non-motor lane railed off or painted off.
      const cw = [];
      for (const r of ways) {
        const mid = Math.floor((r.p.length - 2) / 4) * 2;
        const x = (r.p[mid] + r.p[mid + 2]) / 2, y = (r.p[mid + 1] + r.p[mid + 3]) / 2;
        let best = null;
        for (let i = 0; i + 1 < c.length; i++) {
          const q = closestOnSegment(x, y, c[i][0], c[i][1], c[i + 1][0], c[i + 1][1]);
          if (!best || q[2] < best.q[2]) best = { q, i };
        }
        const [ax, ay] = c[best.i], [bx, by] = c[best.i + 1], L = Math.hypot(bx - ax, by - ay) || 1, tx = (bx - ax) / L, ty = (by - ay) / L;
        const dir = r.o ? Math.sign(((r.p[mid + 2] - r.p[mid]) * tx + (r.p[mid + 3] - r.p[mid + 1]) * ty) * r.o) : 0;
        cw.push(r1((x - best.q[0]) * ty - (y - best.q[1]) * tx), r.w, dir, r.f && !r.fp && !r.v ? r.f : 0, r.f && r.fp ? r.f : 0);
      }
      const deck = { p: c.flat().map(r1), w: r1(w), walk, k: A.k, s: A.s, pa: B.parapet === 'lattice' ? 1 : 0, cw };
      if (pair) deck.m = B.median === 'rail' ? 1 : B.median === 'planters' ? 3 : 2;
      if (B.arch) deck.ta = r1(half + 0.3);
      moatBridges.push(deck);
      // Lamps along both parapets over the water, their arms out over the road.
      if (B.lamps) {
        const cum = [0];
        for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]));
        const total = cum[cum.length - 1];
        const at = (t) => {
          let i = 0;
          while (i < c.length - 2 && cum[i + 1] < t) i++;
          const L = cum[i + 1] - cum[i] || 1, f = Math.min(1, Math.max(0, (t - cum[i]) / L));
          return [c[i][0] + (c[i + 1][0] - c[i][0]) * f, c[i][1] + (c[i + 1][1] - c[i][1]) * f, (c[i + 1][0] - c[i][0]) / L, (c[i + 1][1] - c[i][1]) / L];
        };
        let s0 = Infinity, s1 = -Infinity;
        for (let t = 0; t <= total; t += 1) if (wetAt(at(t)[0], at(t)[1])) { s0 = Math.min(s0, t); s1 = Math.max(s1, t); }
        if (s1 > s0) {
          const n = Math.max(1, Math.round((s1 - s0) / MOAT_LAMP_SPACING));
          const out = B.lamps === 'lantern' ? moatLanterns : moatLamps;
          for (let k = 0; k < n; k++) {
            const [x, y, tx, ty] = at(s0 + ((s1 - s0) * (k + 0.5)) / n), off = w / 2 - 0.45;
            // Right of the line, then left; each arm points back toward the road (as the streetscape's do).
            out.push(r1(x + ty * off), r1(y - tx * off), Math.round(Math.atan2(-tx, ty) * 1000) / 1000);
            out.push(r1(x - ty * off), r1(y + tx * off), Math.round(Math.atan2(tx, -ty) * 1000) / 1000);
          }
        }
      }
      // Covered walkways beside the carriageways.
      if (B.corridor) {
        let n = nameIndex(B.bridge);
        for (const r of ways) addWalkways(r, n, wetAt, !pair);
      }
      if (B.poi) {
        const d = moatBridges.at(-1).p, mid = Math.floor(d.length / 4) * 2;
        let n = nameIndex(B.bridge);
        pois.push({ n, x: r1((d[mid - 2 >= 0 ? mid - 2 : 0] + d[mid]) / 2), y: r1((d[mid - 1 >= 0 ? mid - 1 : 1] + d[mid + 1]) / 2), k: 'attraction' });
      }
      done.push(`${B.bridge ?? B.road} ${ways.length}×${B.road} ${r1(w)} m`);
    }
    log(`[mini] moat bridges: ${done.join(', ')}; ${moatLamps.length / 3} lamps, ${moatLanterns.length / 3} lanterns${missing.length ? `; not found: ${missing.join(' ')}` : ''}`);
  {
    // A footpath of the belt mapped as a bridge alongside a street bridge (the pavement over 阊门's 吊桥) would be a
    // second deck beside it: the street bridge's own walkway is the one.
    const alongside = (r) => {
      const m = Math.floor(r.p.length / 4) * 2, mx = r.p[m], my = r.p[m + 1];
      return kept.some((q) => q.bx && unflat(q.p).some((a, j, qs) => j + 1 < qs.length && closestOnSegment(mx, my, ...a, ...qs[j + 1])[2] < q.w / 2 + 6));
    };
    for (let i = kept.length - 1; i >= 0; i--) if (kept[i].mp && kept[i].b && alongside(kept[i])) { log(`[mini] belt footbridge beside a street bridge dropped at ${kept[i].p.slice(0, 2)}`); spliceRoads(i, 1); }
  }
  // A moat bridge's way runs on past the water in OSM, and the game's road network leaves bridge ways out (their
  // deck carries them): a street meeting one on land met nothing, and its pavements ran on into the bridge
  // street (南新路 at 景德路, ISSUES R40). Such ways are cut at every point another road ends on; the pieces
  // that don't cross the town's edge are ordinary street again. (New pieces go last: the others keep their numbers.)
  {
    const ring = [...boundary, boundary[0], boundary[1]];
    const endsAt = new Set();
    for (const r of kept) if (!r.bx) for (const j of [0, r.p.length - 2]) endsAt.add(vkey(r.p[j], r.p[j + 1]));
    let cut = 0;
    const pieces = [], where = [];
    let decked = 0, deckedOut = 0;
    const met = [], fresh = new Set(), late = [];
    for (const r of kept) {
      if (!r.bx) continue;
      // Also where its deck comes down on the town's side, more than 3 m short of its end (R46), and on the far bank (丙1):
      // a point put in there.
      const inner = pointInRing([r.p[0], r.p[1]], unflat(boundary)) ? 0 : 1;
      for (const [end, side] of [[r.deckEnd, inner], [r.deckOut, 1 - inner]]) {
        if (!end) continue;
        const [ex, ey] = end;
        let best = null;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const q = closestOnSegment(ex, ey, r.p[j], r.p[j + 1], r.p[j + 2], r.p[j + 3]);
          if (!best || q[2] < best.q[2]) best = { q, j };
        }
        const [qx, qy] = best.q.map(r1);
        const ends = [[r.p[0], r.p[1]], [r.p[r.p.length - 2], r.p[r.p.length - 1]]];
        if (best.q[2] < 8 && Math.hypot(qx - ends[side][0], qy - ends[side][1]) > 3 && !(qx === r.p[best.j] && qy === r.p[best.j + 1]) && !(qx === r.p[best.j + 2] && qy === r.p[best.j + 3])) {
          r.p.splice(best.j + 2, 0, qx, qy);
          if (side === inner) decked++;
          else { deckedOut++; if (!endsAt.has(vkey(qx, qy))) fresh.add(vkey(qx, qy)); }
          endsAt.add(vkey(qx, qy));
        }
      }
      delete r.deckEnd;
      delete r.deckOut;
      // Where it crosses a car street on land (丙1): one point, the same in both, so the graph makes a junction there
      // (an existing point of either within 0.5 m is taken, so the route clean doesn't move it).
      for (const o of r.meets ?? []) {
        for (const [x, y] of missedCrossings(r.p, o.p)) {
          if (wetAt(x, y) || pointInRing([x, y], unflat(boundary))) continue;
          const near = (p) => { for (let j = 0; j < p.length; j += 2) if (Math.hypot(p[j] - x, p[j + 1] - y) < 0.5) return [p[j], p[j + 1]]; return null; };
          const P = near(r.p) ?? near(o.p) ?? [r1(x), r1(y)];
          putPoint(r.p, P);
          putPoint(o.p, P);
          if (!endsAt.has(vkey(P[0], P[1]))) fresh.add(vkey(P[0], P[1]));
          endsAt.add(vkey(P[0], P[1]));
          met.push(`${nameOf(r.n)}×${nameOf(o.n) || '无名'} (${P})`);
        }
      }
      delete r.meets;
      const at = [];
      for (let j = 2; j + 2 < r.p.length; j += 2) if (endsAt.has(vkey(r.p[j], r.p[j + 1]))) at.push(j);
      if (!at.length) continue;
      // Cut first where the way was cut before 丙1 (the points not in fresh), as then: those pieces keep their order
      // and numbers; then each at the 丙1 points, one part staying where it was and the rest LATE_ROAD, new numbers
      // at the end of the list (ISSUES R88).
      const isFresh = (p, k) => fresh.has(vkey(p[k], p[k + 1]));
      const splitAt = (p, js) => { const out = []; let s = 0; for (const k of js) { out.push(p.slice(s, k + 2)); s = k; } out.push(p.slice(s)); return out; };
      const inner2 = (p) => { const out = []; for (let k = 2; k + 2 < p.length; k += 2) if (isFresh(p, k)) out.push(k); return out; };
      const old = splitAt(r.p, at.filter((k) => !isFresh(r.p, k)));
      const own = old.findIndex((p) => segsCross(p, ring));
      if (own < 0) continue;
      const farBank = (p) => {
        const m = Math.floor(p.length / 4) * 2;
        return (isFresh(p, 0) || isFresh(p, p.length - 2)) && !pointInRing([p[m], p[m + 1]], unflat(boundary));
      };
      const mine = [];
      const piece = (p, isLate) => {
        const q = { ...r, p };
        mine.push(q);
        delete q.bx;
        delete q.b;
        // (A far-bank piece the 丙1 points cut off: still the bridge's for the lane count, FAR_BANK.)
        if (farBank(p)) q[FAR_BANK] = 1;
        if (isLate) q[LATE_ROAD] = 1;
        return q;
      };
      const rest = [];
      old.forEach((p, k) => {
        const subs = splitAt(p, inner2(p));
        if (k === own) {
          const stay = subs.findIndex((q) => segsCross(q, ring));
          subs.forEach((q, i) => { if (i !== stay) rest.push(piece(q, true)); });
          r.p = subs[stay];
          return;
        }
        // (The part that was one piece before 丙1 keeps that piece's number: its sub-part on this side, not the far bank.)
        let main = subs.findIndex((q) => !farBank(q));
        if (main < 0) main = 0;
        subs.forEach((q, i) => (i === main ? pieces : rest).push(piece(q, i !== main)));
      });
      // A short piece between the deck's end and the street the 丙1 points meet: bhd, so the bridge-head probes
      // (src/dev/checks.ts car-turns) watch a car come to the bridge at that street, as before the cut (R90).
      const deckEnds = new Set([vkey(r.p[0], r.p[1]), vkey(r.p[r.p.length - 2], r.p[r.p.length - 1])]);
      const lengthOf = (p) => { let L = 0; for (let k = 0; k + 3 < p.length; k += 2) L += Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]); return L; };
      for (const q of mine) if (lengthOf(q.p) < 20 && (deckEnds.has(vkey(q.p[0], q.p[1])) || deckEnds.has(vkey(q.p[q.p.length - 2], q.p[q.p.length - 1])))) q.bhd = 1;
      late.push(...rest);
      cut += at.length;
      where.push(...at.map(() => nameOf(r.n)));
    }
    addRoad(...pieces);
    addRoad(...late);
    log(`[mini] moat bridge ways cut where streets meet them on land: ${cut} (${where.join(' ')}); ${decked} where their decks come down in town, ${deckedOut} on the far bank; junctions with the streets they cross: ${met.join(', ') || 'none'}`);
  }
  }
  /** On a moat bridge's deck (for the street lamps the streetscape put there). */
  const onMoatDeck = (x, y) => moatBridges.some((m) => {
    for (let j = 0; j + 3 < m.p.length; j += 2) if (closestOnSegment(x, y, m.p[j], m.p[j + 1], m.p[j + 2], m.p[j + 3])[2] < m.w / 2 + 0.6) return true;
    return false;
  });

  // Streets running along a canal keep their carriageway dry: where the shrink brings the bank into a
  // car street's width (河西巷, 4.5 m along the river, had the water 0.8 m from its centre line, and the
  // bank's railing standing in its lane), the bank is pushed back to the carriageway's edge and half a
  // metre more. The bank is cut into 2 m pieces first, so it bends round the street; by a bridge it is
  // left as it is (the street crosses there). ISSUES R39.
  {
    const NEED = 0.5;
    const streets = new BoxGrid(30), decks = new BoxGrid(30);
    for (const r of kept) {
      // (Paved streets too: 平江路 runs along its river with the water at the edge of the paving, not in it; R43.)
      if (r.u || r.k > 3) continue;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4);
        (r.b ? decks : streets).add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), [ax, ay, bx, by, r]);
      }
    }
    const moved = new Map();
    for (const w of waterPolys) {
      const ring = unflat(w.p);
      // Pieces of 2 m or less.
      const dense = [];
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
        for (let k = 0; k < n; k++) dense.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
      });
      let changed = false;
      for (const v of dense) {
        if ([...decks.near(v[0], v[1], 10)].some((s) => closestOnSegment(v[0], v[1], s[0], s[1], s[2], s[3])[2] < 10)) continue;
        for (const s of streets.near(v[0], v[1], 8)) {
          const r = s[4], [qx, qy, d] = closestOnSegment(v[0], v[1], s[0], s[1], s[2], s[3]), need = r.w / 2 + NEED;
          // (The street's centre in the water: it crosses here, not along.)
          if (d >= need || d < 0.05 || pointInRing([qx, qy], ring)) continue;
          v[0] = qx + ((v[0] - qx) / d) * need;
          v[1] = qy + ((v[1] - qy) / d) * need;
          changed = true;
          const name = nameOf(r.n) || '无名';
          if (need - d > (moved.get(name)?.[0] ?? 0)) moved.set(name, [need - d, Math.round(qx), Math.round(qy)]);
        }
      }
      if (changed) w.p = dense.flat().map(r1);
    }
    log(`[mini] banks pushed off streets: ${[...moved].map(([n, [m, x, y]]) => `${n} ${m.toFixed(1)} m (${x},${y})`).join(', ') || 'none'}`);
  }

  // A car street doesn't run through a garden: where the data's outline reaches over one (朴园's east
  // edge over 河西巷, a few metres in the real map and more once shrunk), the garden is cut along the
  // street and keeps its bigger side. Otherwise the street ran between two garden gates, which cars
  // can't pass, with the garden wall on the river side (ISSUES R39). Lanes and paths through a garden
  // stay its paths.
  {
    const split = [];
    for (const g of green) {
      if (g.k !== 1 || g.n == null) continue;
      for (const r of kept) {
        if (r.u || r.b || r.k > 2) continue;
        const ring = unflat(g.p), n = ring.length, P = unflat(r.p);
        // Where the street's line crosses the outline: [position along the street, ring edge, t, x, y].
        const hits = [];
        for (let j = 0; j + 1 < P.length; j++) for (let i = 0; i < n; i++) {
          const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % n], [cx, cy] = P[j], [dx, dy] = P[j + 1];
          const den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
          if (Math.abs(den) < 1e-9) continue;
          const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den;
          if (t < 0 || t >= 1 || u < 0 || u > 1) continue;
          hits.push([j + u, i, t, ax + (bx - ax) * t, ay + (by - ay) * t]);
        }
        if (hits.length !== 2) continue;
        hits.sort((a, b) => a[0] - b[0]);
        const [h1, h2] = hits;
        const inner = P.slice(Math.floor(h1[0]) + 1, Math.floor(h2[0]) + 1);
        // The outline from one crossing on to the other.
        const arc = (from, to) => {
          const out = [[from[3], from[4]]];
          if (!(from[1] === to[1] && from[2] < to[2])) for (let i = (from[1] + 1) % n; ; i = (i + 1) % n) { out.push(ring[i]); if (i === to[1]) break; }
          out.push([to[3], to[4]]);
          return out;
        };
        const A = [...arc(h1, h2), ...inner.slice().reverse()], B = [...arc(h2, h1), ...inner];
        const a = Math.abs(signedArea(A)), b = Math.abs(signedArea(B));
        const keepA = a >= b;
        // The cut runs along the street's line; the garden's edge goes back behind its pavement, so the
        // wall and gates stand off the street (offStreets below).
        const back = r.w / 2 + frontOf(r) + 0.3;
        const path = [[h1[3], h1[4]], ...inner, [h2[3], h2[4]]];
        const seg = (k) => P[Math.min(Math.max(k, 0), P.length - 2)];
        const shifted = path.map((q, k) => {
          const j = k === 0 ? Math.floor(h1[0]) : k === path.length - 1 ? Math.floor(h2[0]) : Math.floor(h1[0]) + k;
          const [ax, ay] = seg(j), [bx, by] = P[Math.min(j + 1, P.length - 1)];
          const L = Math.hypot(bx - ax, by - ay) || 1;
          return [q[0], q[1], -(by - ay) / L, (bx - ax) / L];
        });
        // Which way is the kept side: half a metre off the middle of the cut's first piece (not off a
        // vertex, which lies on both pieces' outlines).
        const [p0, p1] = path, L0 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
        const test = [(p0[0] + p1[0]) / 2 - ((p1[1] - p0[1]) / L0) * 0.5, (p0[1] + p1[1]) / 2 + ((p1[0] - p0[0]) / L0) * 0.5];
        const left = pointInRing(test, keepA ? A : B);
        // (Each point's normal has the same sense as the first piece's: the street's left.)
        const sgn = left ? 1 : -1;
        const off = shifted.map(([x, y, nx, ny]) => [x + nx * sgn * back, y + ny * sgn * back]);
        const keep = keepA ? [...arc(h1, h2).slice(1, -1), ...off.slice().reverse()] : [...arc(h2, h1).slice(1, -1), ...off];
        split.push(`${nameOf(g.n)}/${nameOf(r.n) || '无名'} −${Math.round(Math.min(a, b))} m²`);
        g.p = keep.flat().map(r1);
      }
    }
    log(`[mini] gardens cut along car streets: ${split.join(', ') || 'none'}`);
  }

  // 东吴桥 comes down at 苏州大学 round a spiral with a lawn, shrubs and pines in its middle (全景 2017-05, ISSUES R43):
  // the ground inside the turn is green, so no house is put down there. (The turn: its first points, a few metres apart,
  // up to where the way runs on straight in long steps.)
  {
    const r = kept.find((q) => q.vd);
    if (r) {
      const P = unflat(r.p), loop = [P[0]];
      for (let i = 1; i < P.length && Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]) < 9; i++) loop.push(P[i]);
      const cx = loop.reduce((t, q) => t + q[0], 0) / loop.length, cy = loop.reduce((t, q) => t + q[1], 0) / loop.length;
      const rad = loop.reduce((t, q) => t + Math.hypot(q[0] - cx, q[1] - cy), 0) / loop.length - r.w / 2 - 1;
      if (rad > 3) {
        const ring = [];
        for (let k = 0; k < 20; k++) ring.push(r1(cx + Math.cos((k / 20) * 2 * Math.PI) * rad), r1(cy + Math.sin((k / 20) * 2 * Math.PI) * rad));
        addGreen({ p: ring, k: 0 });
        log(`[mini] 东吴桥's spiral: a lawn of radius ${rad.toFixed(1)} m in the middle at (${cx.toFixed(0)},${cy.toFixed(0)})`);
      }
    }
  }

  // 清路线 (R9, ISSUES R73): repeated points, pieces under 0.5 m, turn-backs over 135° and short car stubs in paving, out of
  // every way before anything is put down along it (lib/routeClean.mjs).
  {
    const st = cleanRoutes(kept, { log });
    Object.assign(R9, { routeDupes: st.dupes, routeSpikes: st.spikes, routeJoins: st.joins, stubs: st.stubs });
    log(`[mini] 清路线: ${JSON.stringify(st)}`);
  }

  return { moatBridges, moatLamps, moatLanterns, onMoatDeck };
}
