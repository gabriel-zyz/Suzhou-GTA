// A camera with a building wall within WALL_NEAR m along its line of sight shoots a wall (丁3 blind look: 6 of 26
// shots were all wall, ISSUES T68). shot.mjs says it before shooting; sample-look.mjs draws such a spot again.
import { closestOnSegment, pointInRing, unflat } from './geometry.mjs';

export const WALL_NEAR = 4;

/** wallAhead(eye [x,y,h], at [x,y,h]) → the distance (m) along the line of sight where a wall is, or null. */
export function wallTester(m) {
  // Buildings and 填空屋 as rings; yard, street and garden walls as segments.
  // (Each with its height: a camera above it looks over it, so it is no wall to that camera.)
  // (Not a block over a lane, lf: open underneath, 九胜巷.)
  const rings = m.buildings.filter((b) => !b.lf).map((b) => Object.assign(unflat(b.p), { h: b.h }));
  for (let i = 0; i + 6 < m.infill.length; i += 7) {
    const [cx, cy, a, hl, hw] = m.infill.slice(i, i + 5), c = Math.cos(a), s = Math.sin(a);
    rings.push(Object.assign([[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([u, v]) => [cx + u * c - v * s, cy + u * s + v * c]), { h: m.infill[i + 5] }));
  }
  const segs = [];
  for (let i = 0; i + 3 < m.yardWalls.length; i += 4) segs.push(m.yardWalls.slice(i, i + 4));
  for (let i = 0; i + 4 < m.streetWalls.length; i += 5) segs.push(m.streetWalls.slice(i, i + 4));
  for (const w of m.gardenWalls) for (let i = 0; i + 3 < w.length; i += 2) segs.push(w.slice(i, i + 4));
  return (eye, at) => {
    const [x, y] = eye, L = Math.hypot(at[0] - x, at[1] - y) || 1, ux = (at[0] - x) / L, uy = (at[1] - y) / L;
    const close = (q) => Math.abs(q[0] - x) < 60 && Math.abs(q[1] - y) < 60;
    // Yard, street and garden walls are under 3.5 m high.
    const R = rings.filter((r) => close(r[0]) && r.h > eye[2]), G = eye[2] < 3.5 ? segs.filter((g) => close(g)) : [];
    for (let d = 0; d <= WALL_NEAR; d += 0.25) {
      const px = x + ux * d, py = y + uy * d;
      if (R.some((r) => pointInRing([px, py], r)) || G.some((g) => closestOnSegment(px, py, ...g)[2] < 0.4)) return d;
    }
    return null;
  };
}
