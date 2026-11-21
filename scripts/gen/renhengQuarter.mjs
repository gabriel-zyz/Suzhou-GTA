// 仁恒仓街.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: lap, core, warpFlat, warp, outBuildings, station, ringCentre, outHouses, intrusion, STREET_TOL, addBuilding,
//   addPlaza, log
// Changes (what it changes itself; not what it hands to a function, nor a list's members): plazas (by addPlaza),
//   outBuildings (by addBuilding)
// Gives: ccw, renhengSquare, renhengGrove, renhengSite, renhengAt
import { STYLE } from '../lib/streetscape.mjs';
import { pointInRing, unflat } from '../lib/geometry.mjs';

export function renhengQuarter(soFar) {
  const { lap, core, warpFlat, warp, outBuildings, station, ringCentre, outHouses, intrusion, STREET_TOL, addBuilding,
    addPlaza, log } = soFar;
  lap('streetscape');
  // ---------- streetscape ----------

  const ccw = (p) => {
    let s = 0;
    const n = p.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) s += (p[2 * j] - p[2 * i]) * (p[2 * j + 1] + p[2 * i + 1]);
    return s > 0 ? p : unflat(p).reverse().flat();
  };
  lap('仁恒仓街');
  // ---------- 仁恒仓街 ----------
  // The shopping quarter built 2019-23 on the 狮子口 prison site between 仓街, 干将东路 and the moat (ISSUES B52). OSM
  // still has the prison-era blocks in its south half and only some of the new ones; the infill filled the rest with
  // small houses. As the satellite (Esri, traced on a 10 m grid) and the opening photos have it: two-storey blocks laid
  // square to its lanes (狮子口, 戴家弄, 三官弄, 塔巷, turned some 11° from east), 30-60 m long, a 6 m passage between
  // two rows; a courtyard ringed by four wings between 戴家弄 and 三官弄 (叠翠庭院); in the south-west corner on 仓街
  // a square with a grove and 狮子口遗址馆's curving glass-brick pavilion. The houses along 仓街 itself stay.
  // Blocks in a local frame of real metres: u along the lanes from (1300, 75), v across; each band's v limits follow
  // its lanes where the block stands.
  let renhengSquare = null, renhengGrove = null;
  /** 仁恒仓街's site (compact map), and its local frame (real metres along and across its lanes) to the compact map, for its fixtures (B70). */
  let renhengSite = null, renhengAt = null;
  const RENHENG = {
    origin: [1300, 75], ang: (11 * Math.PI) / 180, h: 10, margin: 6, passage: 6,
    // [south lane, north lane, rows: [[u0, u1], ...] for one row, or { south: [...], north: [...] } for two]
    bands: [
      ['狮子口', '戴家弄', { south: [[74, 104], [108, 166], [170, 196]], north: [[74, 104], [132, 160], [164, 196]] }],
      ['戴家弄', '三官弄', { whole: [[40, 66]], south: [[70, 116]], north: [[70, 116]], court: [121, 196] }],
      ['三官弄', '塔巷', { south: [[40, 66], [70, 100], [104, 140], [144, 192]], north: [[40, 66], [70, 100], [104, 140], [144, 192]] }],
      ['塔巷', null, { whole: [[40, 70], [74, 110], [114, 150], [154, 185]] }],
    ],
    // The footway along the north side (unnamed in OSM); 狮子口遗址馆 (u, v, radii); the square. West of u 34 the
    // houses along 仓街 and the lane behind them stay (the satellite: a row of old roofs, then a passage).
    northRoad: [[1275, 395], [1423, 427]], museum: [57, 21, 12, 11], square: [18, 72, -12, 62], clear: { u0: 34, u1: 200, v0: -15 },
  };
  {
    const R = RENHENG, c = Math.cos(R.ang), sn = Math.sin(R.ang), [ox, oy] = R.origin;
    const toWorld = (u, v) => [ox + u * c - v * sn, oy + u * sn + v * c];
    const toLocal = (x, y) => [(x - ox) * c + (y - oy) * sn, -(x - ox) * sn + (y - oy) * c];
    // A lane's v where it passes u (its real polyline, in the local frame).
    const laneV = (name, u) => {
      const pts = (name ? core.roads.filter((r) => core.names[r.n] === name).flatMap((r) => unflat(r.p)) : R.northRoad).map(([x, y]) => toLocal(x, y)).sort((a, b) => a[0] - b[0]);
      if (u <= pts[0][0]) return pts[0][1];
      for (let i = 0; i + 1 < pts.length; i++) if (u <= pts[i + 1][0]) return pts[i][1] + ((pts[i + 1][1] - pts[i][1]) * (u - pts[i][0])) / (pts[i + 1][0] - pts[i][0] || 1);
      return pts[pts.length - 1][1];
    };
    const quad = (u0, u1, v0s, v0e, v1s, v1e) => [toWorld(u0, v0s), toWorld(u1, v0e), toWorld(u1, v1e), toWorld(u0, v1s)];
    const blocks = [];
    for (const [south, north, rows] of R.bands) {
      // v limits of the band at u: inside the lanes by the margin; the two rows split by the passage.
      const lo = (u) => laneV(south, u) + R.margin, hi = (u) => laneV(north, u) - R.margin;
      const mid = (u) => (lo(u) + hi(u)) / 2;
      for (const [u0, u1] of rows.whole ?? []) blocks.push(quad(u0, u1, lo(u0), lo(u1), hi(u0), hi(u1)));
      for (const [u0, u1] of rows.south ?? []) blocks.push(quad(u0, u1, lo(u0), lo(u1), mid(u0) - R.passage / 2, mid(u1) - R.passage / 2));
      for (const [u0, u1] of rows.north ?? []) blocks.push(quad(u0, u1, mid(u0) + R.passage / 2, mid(u1) + R.passage / 2, hi(u0), hi(u1)));
      if (rows.court) {
        // Four wings 12 m deep round an open court.
        const [u0, u1] = rows.court, d = 12;
        blocks.push(quad(u0, u1, lo(u0), lo(u1), lo(u0) + d, lo(u1) + d));
        blocks.push(quad(u0, u1, hi(u0) - d, hi(u1) - d, hi(u0), hi(u1)));
        blocks.push(quad(u0, u0 + d, lo(u0) + d + 0.5, lo(u0 + d) + d + 0.5, hi(u0) - d - 0.5, hi(u0 + d) - d - 0.5));
        blocks.push(quad(u1 - d, u1, lo(u1 - d) + d + 0.5, lo(u1) + d + 0.5, hi(u1 - d) - d - 0.5, hi(u1) - d - 0.5));
      }
    }
    // Clear the site: everything whose centre is inside it (from 26 m east of 仓街's line, the square's corner from 18 m),
    // the site drawn round in real metres and warped.
    const { u0: cu0, u1: cu1, v0: cv0 } = R.clear, [sq0, , , sq3] = R.square;
    const outline = [[sq0, cv0], [cu1, cv0], [cu1, laneV(null, cu1)], [cu0, laneV(null, cu0)], [cu0, sq3], [sq0, sq3]].map(([u, v]) => toWorld(u, v));
    const site = unflat(warpFlat(outline.flat(), true, 3));
    const inSite = ([x, y]) => pointInRing([x, y], site);
    // (Its fixtures' reach: to the lane along the inner canal, past the cleared site.)
    renhengSite = unflat(warpFlat([[sq0, cv0 - 4], [cu1 + 18, cv0 - 4], [cu1 + 18, laneV(null, cu1) + 4], [cu0, laneV(null, cu0) + 4], [cu0, sq3], [sq0, sq3]].map(([u, v]) => toWorld(u, v)).flat(), true, 3));
    renhengAt = (u, v) => warp(...toWorld(u, v));
    renhengAt.laneV = laneV;
    // (Marked, not taken out yet: the streetscape seeds each building's shops by its place in the list, so the rest of
    // the town keeps its shops and parked cars only if every other building keeps its place. Taken out once numbered.)
    let cleared = 0;
    for (const b of outBuildings) {
      if (b.n != null || b === station) continue;
      if (inSite(ringCentre(b.p))) { b.gone = true; cleared++; }
    }
    for (const h of outHouses) if (inSite([h[0], h[1]])) { h.gone = true; cleared++; }
    // The new blocks, warped; a block reaching onto a lane after the warp is trimmed back a metre at a time.
    let placed = 0, trimmed = 0, dropped = 0;
    for (const q of blocks) {
      let ring = q, ok = false;
      for (let k = 0; k < 6 && !ok; k++) {
        const p = warpFlat(ring.flat(), true, 4);
        if (intrusion(p).d <= STREET_TOL) { addBuilding({ p, h: R.h, s: STYLE.COMMERCIAL, rh: 1 }); ok = true; if (k) trimmed++; break; }
        // Shrink 1 m towards the centre all round.
        const cx = ring.reduce((a, p2) => a + p2[0], 0) / 4, cy = ring.reduce((a, p2) => a + p2[1], 0) / 4;
        ring = ring.map(([x, y]) => { const L = Math.hypot(x - cx, y - cy); return [x - ((x - cx) / L) * 1.4, y - ((y - cy) / L) * 1.4]; });
      }
      if (ok) placed++; else dropped++;
    }
    // 狮子口遗址馆: an oval pavilion of glass brick, 8 m.
    const [mu, mv, ra, rb] = R.museum, oval = [];
    for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; oval.push(toWorld(mu + Math.cos(a) * ra, mv + Math.sin(a) * rb)); }
    addBuilding({ p: warpFlat(oval.flat(), true, 4), h: 8, s: STYLE.COMMERCIAL, rh: 2, ns: 1 });
    // The square on 仓街: paved, a grove in it (planted after the streetscape).
    const [su0, su1, sv0, sv1] = R.square;
    renhengSquare = warpFlat([toWorld(su0, sv0), toWorld(su1, sv0), toWorld(su1, sv1), toWorld(su0, sv1)].flat(), true, 4);
    addPlaza({ p: renhengSquare, pv: 1 });
    renhengGrove = { at: warp(...toWorld(42, 32)), r: 13 };
    log(`[mini] 仁恒仓街: ${cleared} old buildings and houses cleared, ${placed} blocks (${trimmed} trimmed off the lanes, ${dropped} dropped), 狮子口遗址馆, a square`);
  }
  return { ccw, renhengSquare, renhengGrove, renhengSite, renhengAt };
}
