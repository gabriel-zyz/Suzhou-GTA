// What build-mini's invariant run has new and has lost against the run before (R68): by category and place, a spot
// within 1.5 m of one of the same category before counting as the same (the metre rounding moves a fixture a metre
// between runs, 456,742 → 456,741), each old spot matched once.

const at = (s) => s.at.match(/-?\d+(\.\d+)?/g).map(Number);

/** { added, gone } between two lists of { cat, at: '(x,y)', what }. */
export function invariantDiff(before, after, near = 1.5) {
  const left = before.map((s) => ({ s, p: at(s), used: false }));
  const added = [];
  for (const s of after) {
    const p = at(s);
    const hit = left.find((o) => !o.used && o.s.cat === s.cat && Math.hypot(o.p[0] - p[0], o.p[1] - p[1]) <= near);
    if (hit) hit.used = true;
    else added.push(s);
  }
  return { added, gone: left.filter((o) => !o.used).map((o) => o.s) };
}
