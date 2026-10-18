// The city walls as OpenStreetMap draws them (barrier=city_wall: outlines of the wall's whole footprint), turned
// into centre lines in the full-size map's metres (ISSUES B75).

/** The outline of one OSM way, as a member of a relation too (盘门's wall is part of the 盘门 relation). */
function geometryOf(raw, id) {
  const e = raw.elements.find((e) => e.id === id);
  if (e?.geometry) return e.geometry;
  for (const r of raw.elements) for (const m of r.members ?? []) if (m.ref === id && m.geometry) return m.geometry;
  return null;
}

/**
 * Centre line of a long thin outline: its two farthest-apart corners are the wall's ends, the outline's two sides
 * between them are walked together at the same fraction of their length, and the middle of each pair is a point of
 * the line (every few metres). Returns the points [[x, y], ...] and the footprint's median width, or null.
 */
export function wallCentre(raw, id, project, step = 4) {
  const g = geometryOf(raw, id);
  if (!g) return null;
  let ring = g.map(project);
  const [fx, fy] = ring[0], [lx, ly] = ring.at(-1);
  if (ring.length > 2 && Math.hypot(fx - lx, fy - ly) < 0.01) ring = ring.slice(0, -1);
  let a = 0, b = 0, far = 0;
  for (let i = 0; i < ring.length; i++) for (let j = i + 1; j < ring.length; j++) {
    const d = Math.hypot(ring[i][0] - ring[j][0], ring[i][1] - ring[j][1]);
    if (d > far) { far = d; a = i; b = j; }
  }
  const chain = (dir) => {
    const c = [];
    for (let i = a; ; i = (i + dir + ring.length) % ring.length) { c.push(ring[i]); if (i === b) break; }
    return c;
  };
  const cum = (c) => c.reduce((s, p, i) => (s.push(i ? s[i - 1] + Math.hypot(p[0] - c[i - 1][0], p[1] - c[i - 1][1]) : 0), s), []);
  const at = (c, s, t) => {
    const L = s.at(-1) * t;
    let i = 1;
    while (i < c.length - 1 && s[i] < L) i++;
    const u = (L - s[i - 1]) / (s[i] - s[i - 1] || 1);
    return [c[i - 1][0] + (c[i][0] - c[i - 1][0]) * u, c[i - 1][1] + (c[i][1] - c[i - 1][1]) * u];
  };
  const c1 = chain(1), c2 = chain(-1), s1 = cum(c1), s2 = cum(c2);
  const n = Math.max(2, Math.ceil(Math.max(s1.at(-1), s2.at(-1)) / step));
  const line = [], widths = [];
  for (let k = 0; k <= n; k++) {
    const p = at(c1, s1, k / n), q = at(c2, s2, k / n);
    line.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
    if (k > 0 && k < n) widths.push(Math.hypot(p[0] - q[0], p[1] - q[1]));
  }
  // The ends run off to the outline's corners: carried on straight from the points next to them instead.
  for (const [e, a, b] of [[0, 1, 2], [line.length - 1, line.length - 2, line.length - 3]]) {
    if (b < 0 || b >= line.length) continue;
    const L = Math.hypot(line[e][0] - line[a][0], line[e][1] - line[a][1]), dx = line[a][0] - line[b][0], dy = line[a][1] - line[b][1], l = Math.hypot(dx, dy) || 1;
    line[e] = [line[a][0] + (dx / l) * L, line[a][1] + (dy / l) * L];
  }
  widths.sort((x, y) => x - y);
  return { line, width: widths[Math.floor(widths.length / 2)] ?? 0 };
}

/** Several ways' centre lines joined end to end, each turned to follow on from the one before. */
export function joinedCentre(raw, ids, project) {
  let out = null;
  for (const id of ids) {
    const c = wallCentre(raw, id, project);
    if (!c) continue;
    if (!out) { out = c.line; continue; }
    // Either way round, and the line so far turned too if that joins them better.
    const opts = [[out, c.line], [out, [...c.line].reverse()], [[...out].reverse(), c.line], [[...out].reverse(), [...c.line].reverse()]];
    let best = null;
    for (const [A, B] of opts) {
      const gap = Math.hypot(A.at(-1)[0] - B[0][0], A.at(-1)[1] - B[0][1]);
      if (!best || gap < best.gap) best = { A, B, gap };
    }
    out = [...best.A, ...best.B];
  }
  return out;
}
