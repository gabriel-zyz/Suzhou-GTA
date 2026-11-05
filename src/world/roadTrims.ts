import { RoadClass, RoadStandard, isPaved, standardOf, type RoadData } from './types';

// Where a street's asphalt stops short of its ends, shared by ground.ts (which draws it so), Terrain.pavingAt (what is
// under a bike's wheels there, ISSUES V41) and the regression checks (which measure what is drawn).

/**
 * How far the asphalt of a road stops short of each end (m), as `trimAt(road, index of the end's x)`.
 * A street for cars ending on a pedestrian or stone street (or only footpaths) stops at its edge: its
 * ribbon would otherwise run on to the shared centre line, a patch of asphalt over the paving (R4). It
 * stops there too where a lane goes on across the paving (平江路's lane mouths: the slabs run across,
 * R27), and coming in at a slant it stops further back, by the half width over the sine of the angle
 * (观巷 into 观前街). Shared with the regression check, which measures what is drawn.
 */
export function asphaltTrims(roads: RoadData[]): (r: RoadData, i: number) => number {
  const users = new Map<string, RoadData[]>();
  const add = (r: RoadData, i: number) => {
    const k = `${r.p[i]},${r.p[i + 1]}`;
    if (!users.has(k)) users.set(k, []);
    users.get(k)!.push(r);
  };
  for (const r of roads) for (let i = 0; i < r.p.length; i += 2) add(r, i);
  /** Unit direction of `r` at its vertex `i`, from its neighbouring vertices. */
  const dirAt = (r: RoadData, i: number): [number, number] => {
    const a = Math.max(0, i - 2), b = Math.min(r.p.length - 2, i + 2);
    const dx = r.p[b] - r.p[a], dy = r.p[b + 1] - r.p[a + 1], l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  };
  // A lane lying piece for piece along a paved street, each of its pieces one of the street's (the map's
  // 颜家巷 jogging 8 m down 宫巷 to 富仁坊巷): the paving is drawn there, the lane's asphalt not at all (ISSUES R54).
  const vertexOf = (o: RoadData, x: number, y: number) => {
    for (let k = 0; k < o.p.length; k += 2) if (o.p[k] === x && o.p[k + 1] === y) return k;
    return -1;
  };
  const along = new Map<RoadData, boolean>();
  const alongPaved = (r: RoadData) => {
    let a = along.get(r);
    if (a === undefined) {
      a = false;
      if (standardOf(r) === RoadStandard.Lane) {
        a = true;
        for (let i = 0; a && i + 3 < r.p.length; i += 2) {
          a = (users.get(`${r.p[i]},${r.p[i + 1]}`) ?? []).some((o) => {
            if (o === r || !isPaved(standardOf(o))) return false;
            const j = vertexOf(o, r.p[i], r.p[i + 1]), k = vertexOf(o, r.p[i + 2], r.p[i + 3]);
            return j >= 0 && k >= 0 && Math.abs(j - k) === 2;
          });
        }
      }
      along.set(r, a);
    }
    return a;
  };
  return (r, end) => {
    if (r.k > RoadClass.Minor) return 0;
    if (alongPaved(r)) return Infinity;
    // The junction: the end itself, or a vertex up to 2 m in from a loose end the map overshoots by (胡厢使巷 at 平江路).
    const step = end === 0 ? 2 : -2;
    let i = end, past = 0;
    while (!(users.get(`${r.p[i]},${r.p[i + 1]}`) ?? []).some((o) => o !== r)) {
      const j = i + step;
      if (j < 0 || j > r.p.length - 2) return 0;
      past += Math.hypot(r.p[j] - r.p[i], r.p[j + 1] - r.p[i + 1]);
      if (past > 2) return 0;
      i = j;
    }
    const key = `${r.p[i]},${r.p[i + 1]}`;
    const others = (users.get(key) ?? []).filter((o) => o !== r);
    // (For a lane, so do the paved streets cars use: 宫巷 south of 富仁坊巷, 仓街, R38.)
    const lane = standardOf(r) === RoadStandard.Lane;
    const paved = others.filter((o) => o.k === RoadClass.Pedestrian || (lane && isPaved(standardOf(o))));
    // Only footpaths: back to their edge, as before. Another street carrying on and no paving: no trim.
    const against = paved.length ? paved : others.every((o) => o.k > RoadClass.Minor) ? others : [];
    if (!against.length) return 0;
    const [tx, ty] = dirAt(r, i);
    // A street carrying on into another for cars (bending 30° at most), where one paved street ends against it from the side
    // (临顿路 into 齐门路, 东北街 ending there: ISSUES R42): a crossing, not an end; the paving stops at its edge.
    const endsHere = (o: RoadData) => (o.p[0] === r.p[i] && o.p[1] === r.p[i + 1]) || (o.p[o.p.length - 2] === r.p[i] && o.p[o.p.length - 1] === r.p[i + 1]);
    const carriesOn = others.some((o) => {
      if (o.k > RoadClass.Minor || isPaved(standardOf(o)) || !endsHere(o)) return false;
      const j = o.p[0] === r.p[i] && o.p[1] === r.p[i + 1] ? 0 : o.p.length - 2;
      const [ox, oy] = dirAt(o, j);
      return Math.abs(tx * oy - ty * ox) < 0.5;
    });
    // A 大马路 or 小马路 carrying on runs straight across a paved street that crosses it too (平江路 over
    // 干将东路): the higher class goes on through, the paving stops at its kerbs (road-standard「相接」, ISSUES R46).
    if (carriesOn && (!lane || (paved.length === 1 && endsHere(paved[0])))) return past;
    // Another street for cars meeting here: the junction is theirs, in asphalt (a fill under it, junctionFills.ts).
    const cars = others.some((o) => o.k <= RoadClass.Minor && !isPaved(standardOf(o)) && standardOf(o) !== null);
    let trim = 0;
    for (const o of against) {
      const j = o.p.findIndex((_v, k) => k % 2 === 0 && `${o.p[k]},${o.p[k + 1]}` === key);
      const [ox, oy] = dirAt(o, j < 0 ? 0 : j);
      const sin = Math.abs(tx * oy - ty * ox);
      // A paved street carrying on from it (洙泗巷, 第一天门, 肖家巷: asphalt, then paving), straight on or
      // round a bend with nothing else there: they meet end to end (R38).
      const ends = j === 0 || j === o.p.length - 2;
      if ((sin < 0.3 || (others.length === 1 && ends)) && isPaved(standardOf(o))) continue;
      // A paved street ending here too, with other streets for cars: its paving starts at their edges
      // (pavedStreets.ts); only one going on across stops the asphalt at its edge (东脚门 at 观成巷, ISSUES R46).
      const through = !ends || paved.some((q) => q !== o && (q.n === o.n && o.n !== undefined && o.n >= 0));
      if (isPaved(standardOf(o)) && !through && cars) continue;
      trim = Math.max(trim, o.w / 2 / Math.max(sin, 0.4));
    }
    return trim + past;
  };
}

/** The polyline with `a` metres cut off its start and `b` off its end (empty if nothing is left). */
export function trimEnds(p: number[], a: number, b: number): number[] {
  if (a <= 0 && b <= 0) return p;
  let total = 0;
  for (let i = 0; i + 3 < p.length; i += 2) total += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
  if (a + b >= total - 0.3) return [];
  const at = (s: number): [number, number, number] => {
    let acc = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const L = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
      if (acc + L >= s || i + 4 >= p.length) {
        const t = L > 0 ? Math.min(1, Math.max(0, (s - acc) / L)) : 0;
        return [p[i] + (p[i + 2] - p[i]) * t, p[i + 1] + (p[i + 3] - p[i + 1]) * t, i / 2];
      }
      acc += L;
    }
    return [p[p.length - 2], p[p.length - 1], p.length / 2 - 2];
  };
  const [sx, sy, si] = at(Math.max(0, a)), [ex, ey, ei] = at(total - Math.max(0, b));
  const out = [sx, sy];
  for (let k = si + 1; k <= ei; k++) out.push(p[k * 2], p[k * 2 + 1]);
  out.push(ex, ey);
  return out;
}
