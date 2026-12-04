// A camera with a building wall within WALL_NEAR m along its line of sight shoots a wall (丁3 blind look: 6 of 26
// shots were all wall, ISSUES T68). shot.mjs says it before shooting; sample-look.mjs draws such a spot again.
import { readFileSync } from 'node:fs';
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

/**
 * solidTester(m) → (eye [x,y,h]) → what solid of the two gardens' Blender models the camera stands in, or null (ISSUES B218):
 * a closed ring of their exported collision walls (a rock's collider, a post, a pier) taller than the eye. Before this the
 * 狮子林 szl-yanyu camera stood inside a cave-wall stone and its shots showed a stone's inside faces (B216, szl q14).
 * (A ring is a run of wall segments end to end back to its start; only small ones count, under SOLID_AREA m²: a hall's
 * walls are never closed all round, and a camera inside a room is wanted.)
 */
export const SOLID_AREA = 20;
export function solidTester(m) {
  const read = (f) => JSON.parse(readFileSync(new URL(`../../src/world/${f}`, import.meta.url), 'utf8'));
  const gates = m.scenicGates ?? [];
  const frames = {};
  for (let i = 0; i + 6 < gates.length; i += 7) frames[gates[i + 3]] ??= { ox: gates[i], oy: gates[i + 1], ux: Math.cos(gates[i + 2]), uy: Math.sin(gates[i + 2]) };
  const rings = [];
  const add = (f, walls, label) => {
    if (!f) return;
    const at = (u, w) => [f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w];
    // Chain the segments into rings: each one's end the next one's start.
    let run = [];
    const close = () => {
      if (run.length >= 3) {
        const [a, b] = [run[0], run.at(-1)];
        if (Math.hypot(a[0] - b[2], a[1] - b[3]) < 1e-3) {
          const ring = run.map(([x, y]) => at(x, y));
          let area = 0;
          for (let k = 0; k < ring.length; k++) { const [p, q] = [ring[k], ring[(k + 1) % ring.length]]; area += p[0] * q[1] - q[0] * p[1]; }
          if (Math.abs(area / 2) < SOLID_AREA) rings.push(Object.assign(ring, { h: Math.min(...run.map((s) => s[4])), label }));
        }
      }
      run = [];
    };
    for (const s of walls) {
      const last = run.at(-1);
      if (last && Math.hypot(last[2] - s[0], last[3] - s[1]) > 1e-3) close();
      run.push(s);
    }
    close();
  };
  add(frames[3], read('shizilinSurfaces.json').walls, '狮子林假山');
  add(frames[3], read('shizilinGardenSurfaces.json').walls, '狮子林园内');
  for (const [name, spec] of Object.entries(read('zhuozhengStructures.json'))) add(frames[1], spec.walls, `拙政园${name}`);
  return (eye) => {
    const [x, y, h] = eye;
    const hit = rings.find((r) => r.h > h && Math.abs(r[0][0] - x) < 30 && Math.abs(r[0][1] - y) < 30 && pointInRing([x, y], r));
    return hit ? hit.label : null;
  };
}

/**
 * crownTester(m) → (eye [x,y,h], at [x,y,h]) → the tree whose crown the camera stands in or under, within CROWN_NEAR m of
 * its edge and in the view, or null (ISSUES B221). day-zz-hanqing2's "dark strips in the sky, a board by the post, curled
 * pieces over the ridge", called out three rounds running and put down to the 涵青亭 model, were a willow's hanging shoots
 * 0.9 m from the lens (its trunk 3.2 m off, its curtain 2.9 m round) and the boughs of a camphor behind: the model checks
 * (gardenModels.mjs) never see trees, and the eye test above only knew the models' solids.
 * Crowns: [reach out from the trunk, lowest leaves, top] in m at size 1 (gardenTrees.ts CROWNS, the willow's reach measured
 * on the game's tree by raycast, 2.9 m at size 1.04; its shoots hang to 1.5 m).
 */
export const CROWN_NEAR = 1.0;
const CROWNS = { 0: [2.6, 2.3, 6.1], 11: [2.6, 2.3, 6.1], 1: [3.1, 4.6, 8.0], 10: [3.1, 4.6, 8.0], 2: [3.0, 1.5, 5.2], 3: [1.7, 0.8, 3.5],
  4: [3.0, 2.0, 5.3], 18: [3.2, 2.0, 5.5], 6: [1.7, 1.4, 3.4], 7: [1.9, 2.5, 9.1], 13: [2.0, 3.1, 9.5], 14: [2.0, 3.1, 9.5],
  15: [1.7, 2.0, 4.0], 16: [1.2, 2.9, 4.7], 17: [1.5, 2.8, 12.4] };
export function crownTester(m) {
  const t = m.trees;
  return (eye, at) => {
    const [x, y, h] = eye, view = Math.atan2(at[1] - y, at[0] - x);
    for (let i = 0; i + 3 < t.length; i += 4) {
      const c = CROWNS[t[i + 3]];
      if (!c || Math.abs(t[i] - x) > 12 || Math.abs(t[i + 1] - y) > 12) continue;
      const s = t[i + 2], R = c[0] * s, D = Math.hypot(t[i] - x, t[i + 1] - y);
      if (D > R + CROWN_NEAR || h < c[1] * s - 0.6 || h > c[2] * s) continue;
      // In the view: the crown's circle as seen from the eye reaches within 45° of the line of sight.
      let off = Math.abs(Math.atan2(t[i + 1] - y, t[i] - x) - view);
      if (off > Math.PI) off = 2 * Math.PI - off;
      const half = D > R ? Math.asin(R / D) : Math.PI;
      if (off - half < Math.PI / 4) return `${['樟', '法桐', '柳', '桂', '松', '竹', '枫', '银杏'][t[i + 3]] ?? `树${t[i + 3]}`} (${t[i]},${t[i + 1]}) 离眼 ${D.toFixed(1)} m`;
    }
    return null;
  };
}
