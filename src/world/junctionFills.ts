import { RoadClass, RoadStandard, isPaved, standardOf, type RoadData } from './types';
import { walkWidth } from './pavements';
import { APRON, roadLevel } from './surfaceLevels';

/**
 * The asphalt under a junction where a street ends (ISSUES R46). Each street's ribbon ends square at the
 * junction's centre, and stops short of a paved street; where the streets meet at a slant or bend round
 * a corner, or a paved street begins behind the kerbs of streets that end there too (东北街, 百家巷 and
 * 平江路; 观成巷 at 东脚门), that left bare ground between them. Under every such junction: the convex
 * hull of each street's width out to the junction's reach (the widest street's half width and pavement),
 * a hair below the lowest surface there, so it only shows where nothing else is drawn. Drawn by ground.ts,
 * stood on through Terrain.heightAt.
 */
export interface JunctionFill {
  /** Flat ring, counter-clockwise. */
  ring: number[];
  /** Drawn height. */
  y: number;
  /** Road standard of its asphalt (the highest of the streets there). */
  s: RoadStandard;
}

/** Furthest a junction's fill reaches along a street from its centre (m). */
const MAX_REACH = 14;

export function junctionFills(roads: RoadData[], elevated: ReadonlySet<number> = new Set()): JunctionFill[] {
  interface Arm { r: RoadData; pts: number[]; hw: number; out: number }
  interface Node { x: number; y: number; arms: Arm[]; ends: number }
  const nodes = new Map<string, Node>();
  const at = (x: number, y: number) => {
    const k = `${x},${y}`;
    let n = nodes.get(k);
    if (!n) nodes.set(k, (n = { x, y, arms: [], ends: 0 }));
    return n;
  };
  // Each street through or ending at a vertex another street uses: one arm for each way it leaves.
  const users = new Map<string, number>();
  roads.forEach((r, i) => {
    if (elevated.has(i) || r.k > RoadClass.Pedestrian || r.p.length < 4) return;
    for (let j = 0; j < r.p.length; j += 2) users.set(`${r.p[j]},${r.p[j + 1]}`, (users.get(`${r.p[j]},${r.p[j + 1]}`) ?? 0) + 1);
  });
  roads.forEach((r, i) => {
    if (elevated.has(i) || r.k > RoadClass.Pedestrian || r.p.length < 4) return;
    const s = standardOf(r);
    if (s === null) return;
    const paved = isPaved(s) || !!r.hb;
    const hw = r.w / 2 + (paved || (s === RoadStandard.Lane && (r.w < 5.5 || r.nw)) ? APRON : 0);
    const out = hw + walkWidth(r);
    for (let j = 0; j < r.p.length; j += 2) {
      if ((users.get(`${r.p[j]},${r.p[j + 1]}`) ?? 0) < 2) continue;
      const n = at(r.p[j], r.p[j + 1]);
      const end = j === 0 || j === r.p.length - 2;
      if (end) n.ends++;
      // The polyline leaving the vertex each way.
      if (j > 0) { const back: number[] = []; for (let q = j; q >= 0; q -= 2) back.push(r.p[q], r.p[q + 1]); n.arms.push({ r, pts: back, hw, out }); }
      if (j < r.p.length - 2) n.arms.push({ r, pts: r.p.slice(j), hw, out });
    }
  });
  const fills: JunctionFill[] = [];
  const hullPts = new Map<Node, [number, number][]>();
  for (const n of nodes.values()) {
    // Only where a street ends, and a street for traffic is among them.
    if (!n.ends || n.arms.length < 2) continue;
    const asphalt = n.arms.filter((a) => { const s = standardOf(a.r)!; return !isPaved(s) && !a.r.hb; });
    if (!asphalt.length) continue;
    // A street's own short piece on into a car street, closed to cars as the street is (平江路's #3049 across 干将东路's
    // pavement, its paving's end and the piece's asphalt meeting near square): no fill. Its hull took in the paving's head,
    // over which it showed (盲看 b237 南口「沥青压在石板头上」), and the balls' row there stopped short on it (ball-gaps;
    // ISSUES B239).
    if (n.arms.length === 2 && n.arms[0].r.n === n.arms[1].r.n && (n.arms[0].r.n ?? -1) >= 0 && n.arms.every((a) => a.r.k === RoadClass.Pedestrian)) continue;
    // Lanes into a paved street that carries on across (观前街 at 邵磨针巷, 平江路, 宫巷: RoadGraph.pavedAcross):
    // the paving covers the mouth and the lanes stop at its edge. A fill there would show over the paving,
    // the asphalt's polygon offset outweighing its few millimetres below (ISSUES R54).
    const paved = n.arms.filter((a) => isPaved(standardOf(a.r)));
    const across = paved.some((a) => paved.some((b) => b !== a && (b.r === a.r || (a.r.n !== undefined && a.r.n >= 0 && b.r.n === a.r.n))));
    if (across && asphalt.every((a) => { const s = standardOf(a.r); return s === null || s === RoadStandard.Lane; })) continue;
    // Two pieces of one street carrying dead straight on: nothing to fill (a bend of even a degree or two
    // leaves a sliver across a wide road between their square ends).
    if (n.arms.length === 2) {
      const [a, b] = n.arms.map((m) => dirOf(m.pts));
      if (a[0] * b[0] + a[1] * b[1] < -0.99999) continue;
    }
    const reach = Math.min(MAX_REACH, Math.max(...n.arms.map((a) => a.out)));
    const pts: [number, number][] = [];
    for (const a of n.arms) {
      const [px, py, tx, ty] = along(a.pts, reach);
      // Across the street there, and at the centre.
      pts.push([px - ty * a.hw, py + tx * a.hw], [px + ty * a.hw, py - tx * a.hw]);
      const [dx, dy] = dirOf(a.pts);
      pts.push([n.x - dy * a.hw, n.y + dx * a.hw], [n.x + dy * a.hw, n.y - dx * a.hw]);
    }
    const ring = hull(pts);
    if (ring.length < 6) continue;
    const y = Math.min(...n.arms.map((a) => (isPaved(standardOf(a.r)) || a.r.hb ? roadLevel(RoadStandard.Pedestrian, RoadClass.Pedestrian) : roadLevel(a.r.s, a.r.k)))) - 0.005;
    const s = Math.min(...asphalt.map((a) => Math.min(standardOf(a.r)!, RoadStandard.Lane))) as RoadStandard;
    fills.push({ ring, y, s });
    hullPts.set(n, pts);
  }
  // At a moat bridge's head where two divided streets cross (相门桥: 干将东路 over 莫邪路's two halves, 丙1, ISSUES R88), the
  // fills of the four corners leave the middle, between the medians, bare: one more fill over the whole box, its corners
  // joined by the short one-way links inside it. (Only there: elsewhere such boxes are as they were, ISSUES 待办 ⑤.)
  const heads: [number, number][] = [];
  roads.forEach((r) => { if (r.bx && r.p.length >= 4) heads.push([r.p[0], r.p[1]], [r.p[r.p.length - 2], r.p[r.p.length - 1]]); });
  const parent = new Map<Node, Node>();
  const root = (n: Node): Node => { let r = n; while (parent.get(r) !== r) r = parent.get(r)!; return r; };
  for (const n of hullPts.keys()) parent.set(n, n);
  roads.forEach((r, i) => {
    if (elevated.has(i) || !r.o || r.k > RoadClass.Minor || r.p.length < 4) return;
    // Each stretch between two corners along the street, its own way or a stretch of a longer one.
    let prev: Node | undefined, L = 0;
    for (let j = 0; j < r.p.length; j += 2) {
      if (j) L += Math.hypot(r.p[j] - r.p[j - 2], r.p[j + 1] - r.p[j - 1]);
      const n = nodes.get(`${r.p[j]},${r.p[j + 1]}`);
      if (!n || !hullPts.has(n)) continue;
      if (prev && L < BOX_LINK && heads.some(([x, y]) => Math.min(Math.hypot(x - n.x, y - n.y), Math.hypot(x - prev!.x, y - prev!.y)) < BOX_HEAD)) parent.set(root(prev), root(n));
      prev = n;
      L = 0;
    }
  });
  const groups = new Map<Node, Node[]>();
  for (const n of hullPts.keys()) { const r = root(n); (groups.get(r) ?? groups.set(r, []).get(r)!).push(n); }
  for (const list of groups.values()) {
    if (list.length < 3) continue;
    const ring = hull(list.flatMap((n) => hullPts.get(n)!));
    const ys = list.flatMap((n) => n.arms.map((a) => (isPaved(standardOf(a.r)) || a.r.hb ? roadLevel(RoadStandard.Pedestrian, RoadClass.Pedestrian) : roadLevel(a.r.s, a.r.k))));
    const ss = list.flatMap((n) => n.arms.map((a) => standardOf(a.r)).filter((s): s is RoadStandard => s !== null && !isPaved(s)));
    if (ring.length >= 6 && ss.length) fills.push({ ring, y: Math.min(...ys) - 0.006, s: Math.min(...ss.map((s) => Math.min(s, RoadStandard.Lane))) as RoadStandard });
  }
  return fills;
}

/** Longest one-way link joining the corners of a junction box at a moat bridge's head (m). */
const BOX_LINK = 20;
/** How near a moat bridge's deck end a junction box's corner is (m). */
const BOX_HEAD = 40;

/** Unit direction of a polyline leaving its first point (over its first 3 m, past a short first piece). */
function dirOf(p: number[]): [number, number] {
  const [x, y] = along(p, 3);
  const dx = x - p[0], dy = y - p[1], l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
}

/** The point `d` metres along a polyline (its end if shorter), and the unit direction there. */
function along(p: number[], d: number): [number, number, number, number] {
  let left = d;
  for (let j = 0; j + 3 < p.length; j += 2) {
    const dx = p[j + 2] - p[j], dy = p[j + 3] - p[j + 1], L = Math.hypot(dx, dy);
    if (L < 1e-6) continue;
    if (left <= L || j + 4 >= p.length) {
      const t = Math.min(1, left / L);
      return [p[j] + dx * t, p[j + 1] + dy * t, dx / L, dy / L];
    }
    left -= L;
  }
  return [p[p.length - 2], p[p.length - 1], 1, 0];
}

/** Convex hull, counter-clockwise, as a flat ring. */
function hull(pts: [number, number][]): number[] {
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o: number[], p: number[], q: number[]) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const half = (ps: [number, number][]) => {
    const h: [number, number][] = [];
    for (const p of ps) { while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); }
    h.pop();
    return h;
  };
  return [...half(pts), ...half(pts.slice().reverse())].flat();
}

/** Whether (x, y) is inside a flat ring. */
export function inRing(x: number, y: number, p: number[]): boolean {
  let hit = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) hit = !hit;
  }
  return hit;
}
