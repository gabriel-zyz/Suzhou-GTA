// The asphalt under junctions as src/world/junctionFills.ts lays it (ISSUES R46), for the build: a fixture the 现实表
// puts at a corner keeps off it, as the signal masts do (R67), or invariants.mjs reads it 压路口补底 (R68: 西北街's
// 人民路 corner, an unnamed lane's cabinet). Same rule, plain JS: under every vertex two streets use where one ends, the
// convex hull of each street's width out to the junction's reach (the widest street's half width and pavement, 14 m at
// most). Keep in step with junctionFills.ts.

import { APRON, STD, walkOf } from './roadStandard.mjs';

const MAX_REACH = 14;
const PEDESTRIAN_CLASS = 3;
const paved = (s) => s === STD.PEDESTRIAN || s === STD.STONE || s === STD.OLD_LANE;

/** Flat rings, one per junction filled. `skip(r)`: ways drawn raised (bridges), left out as the game leaves them. */
export function junctionFillRings(roads, skip = () => false) {
  const users = new Map(), nodes = new Map();
  const use = (r) => !skip(r) && r.k <= PEDESTRIAN_CLASS && r.p.length >= 4 && r.s != null;
  for (const r of roads) if (use(r)) for (let j = 0; j < r.p.length; j += 2) { const k = `${r.p[j]},${r.p[j + 1]}`; users.set(k, (users.get(k) ?? 0) + 1); }
  for (const r of roads) {
    if (!use(r)) continue;
    const hw = r.w / 2 + (paved(r.s) || r.hb || (r.s === STD.LANE && (r.w < 5.5 || r.nw)) ? APRON : 0), out = hw + walkOf(r);
    for (let j = 0; j < r.p.length; j += 2) {
      const k = `${r.p[j]},${r.p[j + 1]}`;
      if ((users.get(k) ?? 0) < 2) continue;
      let n = nodes.get(k);
      if (!n) nodes.set(k, (n = { x: r.p[j], y: r.p[j + 1], arms: [], ends: 0 }));
      if (j === 0 || j === r.p.length - 2) n.ends++;
      if (j > 0) { const back = []; for (let q = j; q >= 0; q -= 2) back.push(r.p[q], r.p[q + 1]); n.arms.push({ r, pts: back, hw, out }); }
      if (j < r.p.length - 2) n.arms.push({ r, pts: r.p.slice(j), hw, out });
    }
  }
  const rings = [];
  for (const n of nodes.values()) {
    if (!n.ends || n.arms.length < 2) continue;
    const asphalt = n.arms.filter((a) => !paved(a.r.s) && !a.r.hb);
    if (!asphalt.length) continue;
    const pv = n.arms.filter((a) => paved(a.r.s));
    const across = pv.some((a) => pv.some((b) => b !== a && (b.r === a.r || (a.r.n !== undefined && a.r.n >= 0 && b.r.n === a.r.n))));
    if (across && asphalt.every((a) => a.r.s === STD.LANE)) continue;
    if (n.arms.length === 2) { const [a, b] = n.arms.map((m) => dirOf(m.pts)); if (a[0] * b[0] + a[1] * b[1] < -0.99999) continue; }
    const reach = Math.min(MAX_REACH, Math.max(...n.arms.map((a) => a.out)));
    const pts = [];
    for (const a of n.arms) {
      const [px, py, tx, ty] = along(a.pts, reach);
      pts.push([px - ty * a.hw, py + tx * a.hw], [px + ty * a.hw, py - tx * a.hw]);
      const [dx, dy] = dirOf(a.pts);
      pts.push([n.x - dy * a.hw, n.y + dx * a.hw], [n.x + dy * a.hw, n.y - dx * a.hw]);
    }
    const ring = hull(pts);
    if (ring.length >= 6) rings.push(ring);
  }
  return rings;
}

function dirOf(p) {
  const [x, y] = along(p, 3), dx = x - p[0], dy = y - p[1], l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
}

function along(p, d) {
  let left = d;
  for (let j = 0; j + 3 < p.length; j += 2) {
    const dx = p[j + 2] - p[j], dy = p[j + 3] - p[j + 1], L = Math.hypot(dx, dy);
    if (L < 1e-6) continue;
    if (left <= L || j + 4 >= p.length) { const t = Math.min(1, left / L); return [p[j] + dx * t, p[j + 1] + dy * t, dx / L, dy / L]; }
    left -= L;
  }
  return [p[p.length - 2], p[p.length - 1], 1, 0];
}

function hull(pts) {
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const half = (ps) => { const h = []; for (const p of ps) { while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  return [...half(pts), ...half(pts.slice().reverse())].flat();
}
