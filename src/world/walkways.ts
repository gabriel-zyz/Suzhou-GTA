import { AMENITY_STRIDE, RoadClass, RoadStandard, type WorldData } from './types';
import { Amenity } from './amenities';
import { walkWidth, type Pavements } from './pavements';
import type { RoadGraph } from './roadGraph';
import type { Terrain } from './terrain';

// Street furniture put down by rule along the pavements (G14, G15: sorting bins, name boxes, hydrants, cabinets, the
// railings) stood where the pavement as drawn is narrower than the rule thought: on a bridge's approach, at a corner
// against a wall, under a house standing forward. It left nobody room to get by (the fixtures-block-pavements check,
// ISSUES B118, T28). Before they are built each is measured as the check measures it, across the pavement it is on,
// and one leaving under 0.6 m beside it, or reaching off the pavement onto a carriageway or a junction's asphalt
// corner (a name box at a corner whose pavement isn't drawn), is slid along the kerb up to 4 m to where it is clear, or
// left out.

/** Half its length along the kerb and half its depth across (m), as its solid is drawn (amenities.ts `solid`). */
const SIZE: Partial<Record<number, [number, number]>> = {
  [Amenity.Bins]: [0.6, 0.23], [Amenity.WoodBin]: [0.33, 0.27], [Amenity.Hydrant]: [0.17, 0.17], [Amenity.Cabinet]: [0.53, 0.24],
  [Amenity.NameSign]: [0.43, 0.15], [Amenity.Guide]: [0.18, 0.18], [Amenity.Round]: [0.06, 0.06],
};
/** Those a car knocks over (amenities.ts BREAKABLE): their footprint is a row of circles down the long side. */
const KNOCKED = new Set<number>([Amenity.Bins, Amenity.WoodBin, Amenity.Hydrant, Amenity.NameSign, Amenity.Round]);
/** Railing panels: half their length is n / 20 (n the panel's length in decimetres). */
const RAILS = new Set<number>([Amenity.Lattice, Amenity.BlueRail, Amenity.WhiteBox, Amenity.WoodBox, Amenity.Trough, Amenity.KerbRail, Amenity.WhiteRail, Amenity.GreenRail]);
const ROOM = 0.6;

export function keepWalkwaysClear(world: WorldData, pavements: Pavements, graph: RoadGraph, terrain: Terrain): { moved: number; dropped: number } {
  const data = world.amenities ?? [];
  const S = AMENITY_STRIDE, out: number[] = [];
  const p4 = [0, 0, 0, 0];
  let moved = 0, dropped = 0;
  /** The pavement of a 大马路 or 小马路 the point is on, as a frame (tangent t, normal n), or null. */
  const pavementAt = (x: number, y: number) => {
    let best: { tx: number; ty: number } | null = null, miss = 1e9;
    graph.forEachNear(x, y, 20, (e, s, d) => {
      const walk = walkWidth(e), m = Math.abs(d - e.w / 2 - walk / 2);
      if (e.elevated || !walk || m >= walk / 2 + 0.5 || m >= miss || !(e.s === RoadStandard.Main || e.s === RoadStandard.Street)) return;
      graph.point({ edge: e, dir: 1 }, s, 0, p4);
      best = { tx: p4[2], ty: p4[3] };
      miss = m;
    });
    return best as { tx: number; ty: number } | null;
  };
  /**
   * Room left to walk past a footprint (outline points) across the pavement, frame (tx, ty): metre by metre along it
   * the better side, the narrowest of those (an end over a lane's mouth, where the pavement breaks off, leaves none).
   */
  const room = (pts: number[], tx: number, ty: number) => {
    const nx = -ty, ny = tx;
    let cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i += 2) { cx += pts[i]; cy += pts[i + 1]; }
    cx /= pts.length / 2; cy /= pts.length / 2;
    const chunks = new Map<number, [number, number]>();
    for (let i = 0; i < pts.length; i += 2) {
      const u = (pts[i] - cx) * tx + (pts[i + 1] - cy) * ty, v = (pts[i] - cx) * nx + (pts[i + 1] - cy) * ny, k = Math.round(u);
      const c = chunks.get(k) ?? [1e9, -1e9];
      chunks.set(k, [Math.min(c[0], v), Math.max(c[1], v)]);
    }
    let free = 1e9;
    for (const [k, [lo, hi]] of chunks) {
      const bx = cx + tx * k, by = cy + ty * k;
      const walk = (from: number, dir: number) => { let t = from; while (Math.abs(t - from) < 4 && pavements.contains(bx + nx * (t + dir * 0.1), by + ny * (t + dir * 0.1))) t += dir * 0.1; return Math.abs(t - from); };
      free = Math.min(free, Math.max(walk(lo, -1), walk(hi, 1)));
    }
    return free;
  };
  /**
   * The footprint's outline as the game has it: a box's corners and edge midpoints, or for what a car knocks over its
   * row of circles (amenities.ts `solid`), eight points round each.
   */
  const outline = (x: number, y: number, face: number, ha: number, hc: number, knocked: boolean) => {
    const fx = Math.cos(face), fy = Math.sin(face), pts: number[] = [];
    const P = (a: number, c: number) => pts.push(x + a * -fy + c * fx, y + a * fx + c * fy);
    if (!knocked) {
      for (const [a, c] of [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]) P(a * ha, c * hc);
      return pts;
    }
    const long = 2 * Math.max(ha, hc), short = 2 * Math.min(ha, hc), n = Math.max(1, Math.round(long / Math.max(short, 0.3)));
    const r = Math.max(short / 2, Math.min(long / (2 * n), 0.35)) * 1.05;
    for (let k = 0; k < n; k++) {
      const t = -long / 2 + (long * (k + 0.5)) / n, [a0, c0] = ha >= hc ? [t, 0] : [0, t];
      for (let q = 0; q < 8; q++) P(a0 + Math.cos((q * Math.PI) / 4) * r, c0 + Math.sin((q * Math.PI) / 4) * r);
    }
    return pts;
  };
  /** On a carriageway cars drive on, or the asphalt filling a junction's corner off the pavement (R52, B118). */
  const onRoad = (pts: number[]) => {
    for (let i = 0; i < pts.length; i += 2) {
      const x = pts[i], y = pts[i + 1];
      if (pavements.contains(x, y)) continue;
      let hit = terrain.junctionFillAt(x, y);
      graph.forEachNear(x, y, 16, (e, _s, d) => { if (!hit && !e.elevated && e.k <= RoadClass.Minor && d < e.w / 2) hit = true; });
      if (hit) return true;
    }
    return false;
  };
  for (let i = 0; i + S - 1 < data.length; i += S) {
    const rec = data.slice(i, i + S), [x, y, face, kind, n] = rec;
    const size = RAILS.has(kind) ? [n / 20, 0.05] : SIZE[kind];
    if (!size) { out.push(...rec); continue; }
    const knocked = KNOCKED.has(kind), pts = outline(x, y, face, size[0], size[1], knocked);
    if (!pts.some((_, k) => k % 2 === 0 && pavements.contains(pts[k], pts[k + 1]))) { out.push(...rec); continue; }
    const F = pavementAt(x, y);
    if (!F || (room(pts, F.tx, F.ty) >= ROOM && !onRoad(pts))) { out.push(...rec); continue; }
    let put: [number, number] | null = null;
    for (let s = 0.5; s <= 4 && !put; s += 0.5) {
      for (const sg of [s, -s]) {
        const qx = x + F.tx * sg, qy = y + F.ty * sg, q = outline(qx, qy, face, size[0], size[1], knocked);
        if (q.every((_, k) => k % 2 || pavements.contains(q[k], q[k + 1])) && !onRoad(q) && room(q, F.tx, F.ty) >= ROOM) { put = [qx, qy]; break; }
      }
    }
    if (put) { out.push(put[0], put[1], face, kind, n); moved++; } else dropped++;
  }
  world.amenities = out;
  return { moved, dropped };
}
