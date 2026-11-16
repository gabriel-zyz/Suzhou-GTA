// 清路线 (R9, ISSUES R73): the compact map's ways carry bad points after warping and rounding to 0.1 m — a point repeated,
// pieces under half a metre (roadGraph drops those, and a way can come apart there: 无名33 at (87,560)), and points where
// the way doubles back on itself (a turn of more than 135°: the ribbon's mitre throws asphalt metres out to the side,
// surface-diff (471,-156), (512,628); a pavement is thrown onto its own paving, 无名34 (127,585)). build-mini runs this on
// every way before the buildings go down, so all that follows stands on the clean lines.
//
// What it does, in order, never moving a point another way shares (a junction) or a way's ends:
//  1. drops a point repeated or under 0.5 m from the one before it;
//  2. drops a point where the way turns back by more than 135°, again until there are none;
//  3. where two ways meet end to end (only the two of them) and turn back there by more than 135° (无名路 #3037 runs on up
//     into the s5 lane #1968's first leg, (489,641)), the shorter of the two legs goes and the meeting moves to its far end;
//  4. a car way's piece under 4 m lying wholly in a paved street's paving (钮家巷's 2 m stub in 平江路, (526,90)) takes the
//     paving of the paved piece it runs on into (s, hb, nt), so no asphalt is drawn inside the paving.
// A 路面表's stretches on a way (RoadData.sg, metres along it) are moved with the points. `joinsOnly` runs step 3 alone,
// for the ways' last cuts: build-mini runs it again at the end (#3037 meets #1968 only after the 路面表's cuts).
// `dupesOnly` runs step 1 alone: build-mini runs it at the end too, before the late joins, for the repeated points and
// half-metre pieces the passes after the first clean bring back (无名33 (87,560) apart again, R73 r10). Not the whole
// clean there: its turn-backs moved a way out from under a low wall already laid, (472,-141) on the carriageway.

const keyOf = (x, y) => `${x},${y}`;
const turnOf = (a, b, c) => {
  const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
  const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
  if (!lu || !lv) return 180;
  return (Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / lu / lv))) * 180) / Math.PI;
};
const pts = (p) => { const P = []; for (let i = 0; i < p.length; i += 2) P.push([p[i], p[i + 1]]); return P; };
const lengths = (P) => { const L = [0]; for (let i = 1; i < P.length; i++) L.push(L[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); return L; };

/** Moves a way's 路面表 stretches from its old points to the kept ones (old index → where along the new line). */
function remapSg(r, oldP, keep) {
  if (!r.sg) return;
  const Lo = lengths(oldP), newP = keep.map((i) => oldP[i]), Ln = lengths(newP);
  // Each old point's place along the new line: kept ones exactly, dropped ones between their kept neighbours by old length.
  const at = new Array(oldP.length);
  keep.forEach((i, k) => { at[i] = Ln[k]; });
  for (let i = 0; i < oldP.length; i++) if (at[i] == null) {
    let a = i - 1; while (at[a] == null) a--;
    let b = i + 1; while (at[b] == null) b++;
    at[i] = at[a] + ((at[b] - at[a]) * (Lo[i] - Lo[a])) / (Lo[b] - Lo[a] || 1);
  }
  const map = (s) => {
    if (s <= 0) return s;
    for (let i = 1; i < Lo.length; i++) if (s <= Lo[i] + 1e-9) return at[i - 1] + ((at[i] - at[i - 1]) * (s - Lo[i - 1])) / (Lo[i] - Lo[i - 1] || 1);
    return at[at.length - 1] + (s - Lo[Lo.length - 1]);
  };
  r.sg = r.sg.map((v, k) => (k % 5 < 2 ? Math.round(map(v) * 10) / 10 : v));
}

/**
 * Cleans the ways in place. `paved(r)`: whether a way is a paved street (s ≥ 3). `log(msg)` gets one line per change.
 * Returns counts: dupes (points dropped as repeated or < 0.5 m), spikes (turn-backs dropped inside a way), joins
 * (turn-backs moved at a meeting of two ways), stubs (short car pieces given the paving they lie in).
 */
export function cleanRoutes(roads, { paved = (r) => r.s >= 3, log = () => {}, joinsOnly = false, dupesOnly = false, spikes = !dupesOnly } = {}) {
  const stats = { dupes: 0, spikes: 0, joins: 0, stubs: 0 };
  const uses = new Map();
  const count = () => {
    uses.clear();
    for (const r of roads) {
      const seen = new Set();
      for (let i = 0; i < r.p.length; i += 2) { const k = keyOf(r.p[i], r.p[i + 1]); if (!seen.has(k)) { seen.add(k); uses.set(k, (uses.get(k) ?? 0) + 1); } }
    }
  };
  count();
  const shared = (q) => (uses.get(keyOf(q[0], q[1])) ?? 0) > 1;

  // (Step 1 again over every way until it takes nothing: a point two ways share is only free to go once the other way
  // has dropped its copy, which the counts above see only after a whole pass — 无名33 (88,559)'s 0.45 m piece, R73 r11.)
  for (let pass = 0, changed = !joinsOnly; changed && pass < 10; pass++) {
  changed = false;
  if (pass) count();
  for (const r of joinsOnly ? [] : roads) {
    const P = pts(r.p);
    if (P.length < 3) continue;
    let keep = P.map((_, i) => i);
    // 1. Repeated points and pieces under 0.5 m: the one that is neither an end nor shared goes.
    for (let k = 1; k < keep.length; k++) {
      const a = P[keep[k - 1]], b = P[keep[k]];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= 0.5 || keep.length <= 2) continue;
      // (Not, in the late pass that leaves turn-backs alone, a piece (not a repeated point) next to one: the corner is drawn from the points either
      // side, and taking the piece away changed it — 无名路 (443.6,1134.8) beside the turn-back at (445.6,1134.5) threw
      // 2 m² of asphalt out at (439,1135), surface-diff r10.)
      if (!spikes && (a[0] !== b[0] || a[1] !== b[1]) && [k - 1, k, k + 1].some((j) => j > 0 && j < keep.length - 1 && turnOf(P[keep[j - 1]], P[keep[j]], P[keep[j + 1]]) > 135)) continue;
      const bFree = k < keep.length - 1 && (!shared(b) || (a[0] === b[0] && a[1] === b[1]));
      const aFree = k - 1 > 0 && !shared(a);
      if (bFree) { keep.splice(k, 1); k--; stats.dupes++; }
      else if (aFree) { keep.splice(k - 1, 1); k--; stats.dupes++; }
    }
    // 2. Turn-backs inside the way.
    for (let again = spikes; again && keep.length > 2;) {
      again = false;
      for (let k = 1; k < keep.length - 1; k++) {
        const q = P[keep[k]];
        if (shared(q)) continue;
        const t = turnOf(P[keep[k - 1]], q, P[keep[k + 1]]);
        if (t > 135) { log(`[mini] 清路线：${r.n ?? ''} 折返点 (${q[0]},${q[1]}) 转 ${t.toFixed(0)}° 去掉`); keep.splice(k, 1); stats.spikes++; again = true; break; }
      }
    }
    if (keep.length < P.length) {
      remapSg(r, P, keep);
      r.p = keep.flatMap((i) => P[i]);
      changed = true;
    }
  }
  }
  count();
  if (dupesOnly) return stats;

  // 3. Two ways meeting end to end and turning back there.
  const ends = new Map();
  roads.forEach((r, i) => {
    const n = r.p.length;
    for (const [end, x, y] of [[0, r.p[0], r.p[1]], [1, r.p[n - 2], r.p[n - 1]]]) {
      const k = keyOf(x, y);
      if (!ends.has(k)) ends.set(k, []);
      ends.get(k).push([i, end]);
    }
  });
  for (const [k, list] of ends) {
    if (list.length !== 2 || uses.get(k) !== 2 || list[0][0] === list[1][0]) continue;
    const [[ia, ea], [ib, eb]] = list, A = roads[ia], B = roads[ib];
    // Each as running into the meeting: its far neighbour, the meeting.
    const leg = (r, end) => { const P = pts(r.p); return end ? [P[P.length - 2], P[P.length - 1], P.length] : [P[1], P[0], P.length]; };
    const [a, m] = leg(A, ea), [b, , nb] = leg(B, eb), [, , na] = leg(A, ea);
    if (turnOf(a, m, b) <= 135) continue;
    const la = Math.hypot(a[0] - m[0], a[1] - m[1]), lb = Math.hypot(b[0] - m[0], b[1] - m[1]);
    // The shorter leg goes, if its way keeps two points and the leg's far point is no one else's; the other way's end
    // moves onto that far point.
    const [S, es, ns, far, O, eo] = lb <= la ? [B, eb, nb, b, A, ea] : [A, ea, na, a, B, eb];
    // (The way that keeps its leg may carry a 路面表's stretches when its far end is what moves: they are cut to its new
    // length. A move of its start would shift them all, so not then.)
    if (ns < 3 || (uses.get(keyOf(far[0], far[1])) ?? 0) > 1 || S.sg || (O.sg && !eo)) continue;
    if (es) S.p = S.p.slice(0, -2); else S.p = S.p.slice(2);
    if (eo) { O.p[O.p.length - 2] = far[0]; O.p[O.p.length - 1] = far[1]; } else { O.p[0] = far[0]; O.p[1] = far[1]; }
    if (O.sg) { const L = Math.round(lengths(pts(O.p)).at(-1) * 10) / 10; O.sg = O.sg.map((v, k) => (k % 5 < 2 ? Math.min(v, L) : v)); }
    log(`[mini] 清路线：${A.n ?? ''}/${B.n ?? ''} 接头 (${m[0]},${m[1]}) 折返 ${turnOf(a, m, b).toFixed(0)}°，接头挪到 (${far[0]},${far[1]})`);
    stats.joins++;
  }
  count();

  // 4. Short car pieces lying in a paved street's paving.
  const distTo = (x, y, r) => {
    let best = Infinity;
    for (let i = 2; i < r.p.length; i += 2) {
      const ax = r.p[i - 2], ay = r.p[i - 1], dx = r.p[i] - ax, dy = r.p[i + 1] - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
      best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
    }
    return best;
  };
  // (A stub with an end on a car way's point — s set and under 3, not paved, any point of it, not only its ends — is the
  // car way's own last metres into the paving, or a piece between two car pieces: it stays a car way. 大儒巷 (496.3,229.3),
  // 胡厢使巷 (442.8,493.5): paved, they lost their barrier gate and stood alone as two directions cars could not leave.)
  const carPts = new Map();
  for (const q of joinsOnly ? [] : roads) {
    if (q.s == null || q.s >= 3 || paved(q)) continue;
    const seen = new Set();
    for (let i = 0; i < q.p.length; i += 2) { const k = keyOf(q.p[i], q.p[i + 1]); if (!seen.has(k)) { seen.add(k); carPts.set(k, (carPts.get(k) ?? 0) + 1); } }
  }
  for (const r of joinsOnly ? [] : roads) {
    if (r.s == null || r.s >= 3 || paved(r) || r.p.length < 4) continue;
    // (The stub counts once at each of its own ends: a car way there besides it makes 2.)
    if ([keyOf(r.p[0], r.p[1]), keyOf(r.p.at(-2), r.p.at(-1))].some((k) => (carPts.get(k) ?? 0) > 1)) continue;
    const P = pts(r.p), L = lengths(P).at(-1);
    if (L >= 4) continue;
    const host = roads.find((q) => q !== r && paved(q) && P.every(([x, y]) => distTo(x, y, q) < q.w / 2));
    if (!host) continue;
    // The paved piece it runs on into (sharing an end), its own street's first; else the street it lies in.
    const endKeys = [keyOf(...P[0]), keyOf(...P.at(-1))];
    const next = roads.filter((q) => q !== r && paved(q) && [keyOf(q.p[0], q.p[1]), keyOf(q.p.at(-2), q.p.at(-1))].some((k) => endKeys.includes(k)));
    const from = next.find((q) => q.n === r.n) ?? next[0] ?? host;
    r.s = from.s;
    if (from.hb != null) r.hb = from.hb; else delete r.hb;
    // (Its own barrier gate stays: k and w stay as they were, so without it cars could drive the stub.)
    if (from.nt || r.nt) r.nt = 1; else delete r.nt;
    log(`[mini] 清路线：${r.n ?? ''} (${P[0]})→(${P.at(-1)}) ${L.toFixed(1)} m 落在铺装路里，照 ${from.n ?? ''} 铺成 s${from.s}`);
    stats.stubs++;
  }
  return stats;
}
