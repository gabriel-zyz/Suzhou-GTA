import type { WorldData } from './types';

/**
 * The cantilever direction signs' texts (amenities.ts Amenity.Guide, kind 21), `left|ahead|right`. The 现实表's 指路牌
 * rows are put down by scripts/gen/sweepFinds.mjs (FIX.guide) with text 0, which is a road-name plate's text
 * (`name|PINYIN|ns`), so 89 of the town's 96 signs read 「带城桥路 / DAICHENGQIAO LU / ns」 (B245 第二批 盲看 gx-ch-SW).
 * Such a sign gets its own: at the named junction nearest it (within 40 m), the named road running off to its left, on
 * ahead and to its right as one travels past it (the board faces the traffic: it travels −(cos a, sin a)); none found,
 * the road it stands on straight ahead. A sign whose text is already a direction text keeps it. Pure (no DOM), for the
 * checks too: index of the amenity record (its first number's index / 5) → text.
 */
const GUIDE = 21, STRIDE = 5;
const isPlate = (t: string | undefined): boolean => { const p = (t ?? '').split('|'); return p.length !== 3 || /^(ns|ew)$/.test(p[2]); };

export function guideTexts(world: WorldData): Map<number, string> {
  const A = world.amenities ?? [], T = world.kitTexts ?? [], out = new Map<number, string>();
  const wanted: number[] = [];
  for (let i = 0; i + STRIDE - 1 < A.length; i += STRIDE) if (A[i + 3] === GUIDE && isPlate(T[A[i + 4]])) wanted.push(i);
  if (!wanted.length) return out;
  const nameOf = (n: number) => { const s = world.names[n]; return s && s !== '无名' && !/^无名\d*$/.test(s) ? s : null; };
  const named = world.roads.filter((r) => r.k <= 3 && !r.u && r.n >= 0 && nameOf(r.n));
  const junctions: [number, number][] = [];
  {
    const pts: [number, number, number][] = [];
    for (const r of named) for (let k = 0; k + 1 < r.p.length; k += 2) pts.push([r.p[k], r.p[k + 1], r.n]);
    // (A grid of 3 m cells, so the town's ~20k points don't meet each other all round.)
    const cell = new Map<string, [number, number, number][]>(), key = (x: number, y: number) => `${Math.floor(x / 3)},${Math.floor(y / 3)}`;
    for (const p of pts) { const k = key(p[0], p[1]); (cell.get(k) ?? cell.set(k, []).get(k)!).push(p); }
    for (const p of pts) {
      const ns = new Set<number>();
      const cx = Math.floor(p[0] / 3), cy = Math.floor(p[1] / 3);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const q of cell.get(`${cx + dx},${cy + dy}`) ?? []) if (Math.abs(q[0] - p[0]) < 1.5 && Math.abs(q[1] - p[1]) < 1.5) ns.add(q[2]);
      if (ns.size >= 2) junctions.push([p[0], p[1]]);
    }
  }
  const towards = (jx: number, jy: number, ux: number, uy: number): string | null => {
    let best: string | null = null, bestDot = 0.75;
    // (Each road's best-aimed point 20–70 m off, not its farthest: a road running through the junction goes both ways, and
    // its farthest point only showed one of them.)
    for (const r of named) {
      let near = false, dot = -Infinity;
      for (let k = 0; k + 1 < r.p.length; k += 2) {
        const d = Math.hypot(r.p[k] - jx, r.p[k + 1] - jy);
        if (d < 20) near = true;
        if (d > 20 && d < 70) dot = Math.max(dot, ((r.p[k] - jx) * ux + (r.p[k + 1] - jy) * uy) / d);
      }
      if (!near) continue;
      if (dot > bestDot) { bestDot = dot; best = nameOf(r.n); }
    }
    return best;
  };
  const nearestRoad = (x: number, y: number): string => {
    let best = '', bd = Infinity;
    for (const r of named) for (let k = 0; k + 3 < r.p.length; k += 2) {
      const ax = r.p[k], ay = r.p[k + 1], dx = r.p[k + 2] - ax, dy = r.p[k + 3] - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)), d = Math.hypot(x - ax - dx * t, y - ay - dy * t);
      if (d < bd) { bd = d; best = nameOf(r.n) ?? ''; }
    }
    return best;
  };
  for (const i of wanted) {
    const x = A[i], y = A[i + 1], a = A[i + 2], ux = -Math.cos(a), uy = -Math.sin(a);
    let J: [number, number] | null = null, bd = 40;
    for (const j of junctions) { const d = Math.hypot(j[0] - x, j[1] - y); if (d < bd) { bd = d; J = j; } }
    let left = '', ahead = '', right = '';
    if (J) { left = towards(J[0], J[1], -uy, ux) ?? ''; ahead = towards(J[0], J[1], ux, uy) ?? ''; right = towards(J[0], J[1], uy, -ux) ?? ''; }
    if (!left && !ahead && !right) ahead = nearestRoad(x, y);
    out.set(i / STRIDE, `${left}|${ahead}|${right}`);
  }
  return out;
}
