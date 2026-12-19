// 沿街不留裸地 (用户 12-19「路边的这种空地……要么造房子，要么做绿化，要么就建公共设施」): the bare ground behind the raised
// pavements — between a pavement's back edge and the house, wall or river bank behind it, where no step paved or planted
// anything and the ground plane showed through (#9d9788), the pavement standing up out of it as a lone kerbed strip — is
// covered, level with the pavement, so the pavement no longer stands proud:
//   - shallow (local depth ≤ paveMax, 4.5 m; or ≤ forecourt, 9 m, in front of a house): paved as the pavement is, its
//     top a few mm under the pavement's (PAVEMENT_TOP), right up to the wall or the bank;
//   - deeper (set-back yards, open lots, corners, bridge heads, wide river strips): a kerbed lawn a little below the
//     paving (LAWN_TOP), planted as B266's moat belt is — willows by the water, camphor where there is room, osmanthus and
//     crape myrtle, clipped shrub balls; a metre and a half paved along every house front (its doors), paved round the
//     gates and the parked cars; only shrubs within 10 m of a junction (sight lines);
//   - lawns of 150 m² or more get a small paved pad by the pavement with street furniture on it, chosen by place
//     (benches, fitness machines, a notice board, a stone table, a bike dock, bins).
// Where: bare ground reached from a pavement's back edge within `reach` m, through openings at least 5 m wide (not into
// a yard through its gate); not on water, carriageways, lanes' paving, plazas, lawns, building sites, bridges, the city
// wall; not in a landmark's range (each landmark does its own in its own section), not outside the town.
// Written as world.verges, a new key at the end: [{ p, hl?, k, e, he? }], k 0 paving, 1 lawn; e (he) per edge of the
// ring (holes): 0 no face (under the pavement, into a wall, under the paving), 1 a face down to the lawn, 2 a face down
// to the ground. pavements.ts draws the paving and the faces and leaves out its own back face beside them, ground.ts the
// lawn, terrain.ts stands people on them (Terrain.addPads, by Pavements.setVerges). Trees go on world.trees, the furniture
// on world.amenities.
//
// The mask is 0.5 m; the rings traced on it, simplified to 0.3 m, run on one cell under the pavement and into the walls
// (hidden there) so no seam shows.

import { hash01, pointInRing } from './geometry.mjs';
import { TREE } from './streetscape.mjs';
import { landmarkAt as landmarksOf } from './landmarks.mjs';
import { paveFootprint } from './paveFootprint.mjs';

const C = 0.5;
const APRON = 1.1;
/** How far past its edge a road's surface runs to the walls (junctionFillRings.mjs, surfaceLevels.ts asphaltHalf): paved streets, old lanes, narrow lanes. */
const apronOf = (r) => (r.s === 3 || r.s === 4 || r.s === 5 || r.hb || (r.s === 2 && (r.w < 5.5 || r.nw)) ? APRON : 0);
const walkOf = (r) => (r.nw ? 0 : r.s === 0 ? 3.4 : r.s === 1 ? 2.6 : r.s === 2 && r.w >= 5.5 ? 1.2 : 0);
const AM = { Bins: 16, Bench: 3, Twister: 5, LegBars: 6, Walker: 7, Notice: 54, StoneTable: 58, Dock: 25, Stall: 13, Canopy: 44, ABoard: 45, Umbrella: 46, Kiosk: 51, FoodCart: 59 };

export function vergeFill(world, { log = () => {}, paveMax = 4.5, forecourt = 9, reach = 18, treeEvery = 5, shrubEvery = 8, amenityArea = 150, landmarkAt = landmarksOf(world), plant = true, lanes = true, treeGap = 6, probe = null, footprint = true, simplifyTol = 0.8, openHalf = 2.0 } = {}) {
  const { minX, minY, maxX, maxY } = world.bounds;
  const X0 = Math.floor(minX) - 2, Y0 = Math.floor(minY) - 2;
  const W = Math.ceil((maxX - minX + 4) / C), H = Math.ceil((maxY - minY + 4) / C), N = W * H;
  const TAKEN = 1, BARRIER = 2, WATER = 4, PAVE = 8, OUT = 16, BLD = 32, FORCE = 64, JUNC = 128, SITE = 256, SEAT = 512, RAMP = 1024, BRG = 2048;
  let m = new Uint16Array(N);
  /** The lanes, the paved streets and the paths, their paving to the walls with them (laneAprons): the ground beside them is lowered to theirs. */
  const lane = new Uint8Array(N);
  const cellOf = (x, y) => { const i = Math.floor((x - X0) / C), j = Math.floor((y - Y0) / C); return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i; };
  const cx = (c) => X0 + ((c % W) + 0.5) * C, cy = (c) => Y0 + (Math.floor(c / W) + 0.5) * C;
  const fillRing = (p, bit) => {
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 1; i < p.length; i += 2) { y0 = Math.min(y0, p[i]); y1 = Math.max(y1, p[i]); }
    for (let j = Math.max(0, Math.floor((y0 - Y0) / C)); j <= Math.min(H - 1, Math.ceil((y1 - Y0) / C)); j++) {
      const y = Y0 + (j + 0.5) * C, xs = [];
      for (let i = 0, k = p.length - 2; i < p.length; k = i, i += 2) { const yi = p[i + 1], yk = p[k + 1]; if ((yi > y) !== (yk > y)) xs.push(p[i] + ((y - yi) * (p[k] - p[i])) / (yk - yi)); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil((xs[k] - X0) / C - 0.5)); i <= Math.min(W - 1, Math.floor((xs[k + 1] - X0) / C - 0.5)); i++) m[j * W + i] |= bit;
    }
  };
  const fillSeg = (ax, ay, bx, by, R, bit, cover = true, clear = 0) => {
    const RR = R + (cover ? C * 0.71 : 0);
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - RR - X0) / C)), i1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx) + RR - X0) / C));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - RR - Y0) / C)), j1 = Math.min(H - 1, Math.ceil((Math.max(ay, by) + RR - Y0) / C));
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = X0 + (i + 0.5) * C, y = Y0 + (j + 0.5) * C, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
      if (Math.hypot(ax + dx * t - x, ay + dy * t - y) <= RR) { m[j * W + i] |= bit; if (clear) m[j * W + i] &= ~clear; }
    }
  };
  const fillLine = (p, R, bit, cover, clear) => { for (let k = 0; k + 3 < p.length; k += 2) fillSeg(p[k], p[k + 1], p[k + 2], p[k + 3], R, bit, cover, clear); };
  const fillEdges = (p, R, bit) => { for (let i = 0, k = p.length - 2; i < p.length; k = i, i += 2) fillSeg(p[k], p[k + 1], p[i], p[i + 1], R, bit); };
  const boxRing = (x, y, a, hl, hw) => { const c = Math.cos(a), s = Math.sin(a), p = []; for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) p.push(x + u * c - v * s, y + u * s + v * c); return p; };
  const disc = (x, y, r, bit) => fillSeg(x, y, x, y, r, bit, false);

  // ----- what is there -----
  // The pavements first (the carriageways and the rest written over them): where the game draws them (paveFootprint.mjs:
  // its own pieces and corners, stopping short at the lane mouths and corners, none on 干将路's river side), or without it
  // (footprint: false) the roads' bands at full length.
  const fp = footprint ? paveFootprint(world, { X0, Y0, W, H, C }) : null;
  if (fp) { for (let c = 0; c < N; c++) if (fp.at[c]) m[c] |= PAVE; }
  else for (const r of world.roads) { const wk = walkOf(r); if (wk && r.k !== 4) fillLine(r.p, r.w / 2 + wk, PAVE, true); }
  /** The asphalt lanes' surfaces (not brick, setts or the paved streets): a lane mouth's corner is laid in their asphalt. */
  const laneAs = new Uint8Array(N);
  for (const r of world.roads) {
    if (r.k === 4) { fillLine(r.p, r.w / 2 + 0.3, TAKEN, true); continue; }
    const wk = walkOf(r);
    // (A carriageway's own cells by their middles: the cells across its kerb stay the pavement's.)
    if (wk) fillLine(r.p, r.w / 2, TAKEN, false, PAVE);
    else fillLine(r.p, r.w / 2 + apronOf(r) + 0.1, TAKEN, true, PAVE);
  }
  {
    const main = m;
    m = lane;
    for (const r of world.roads) if (r.k !== 4 && !walkOf(r)) fillLine(r.p, r.w / 2 + apronOf(r) + 0.1, 1, true);
    // (And the streets' carriageways: where their pavements stop short — a corner with no kerbed corner, past a ramp — the
    // ground beside the carriageway is at its level, not raised to a slab standing over the road.)
    for (const r of world.roads) if (r.k !== 4 && walkOf(r)) fillLine(r.p, r.w / 2, 1, false);
    m = laneAs;
    for (const r of world.roads) if (r.k !== 4 && r.s === 2 && !r.hb && !r.hs) fillLine(r.p, r.w / 2 + apronOf(r) + 0.1, 1, true);
    m = main;
  }
  for (const w of world.water?.polys ?? []) { fillRing(w.p, WATER | TAKEN); fillEdges(w.p, 0.05, WATER | TAKEN); }
  for (const w of world.water?.lines ?? []) if (w.p) fillLine(w.p, (w.w ?? 2) / 2 + 0.05, WATER | TAKEN, true);
  for (const g of world.green ?? []) if (g.p) fillRing(g.p, TAKEN);
  for (const g of world.plazas ?? []) if (g.p) fillRing(g.p, TAKEN);
  const S = world.sites ?? [];
  for (let i = 0; i + 6 < S.length; i += 7) {
    const [ax, ay, bx, by, , d] = S.slice(i, i + 7), L = Math.hypot(bx - ax, by - ay) || 1, nx = (by - ay) / L, ny = -(bx - ax) / L, o = (d || 1) + 0.5;
    fillRing([ax, ay, bx, by, bx + nx * o, by + ny * o, ax + nx * o, ay + ny * o], TAKEN | SITE);
  }
  {
    const la = world.laneAprons ?? [];
    for (let i = 0; i < la.length;) {
      const r = world.roads[la[i]], side = la[i + 1], n = la[i + 2], pts = [];
      for (let k = 0; k < n; k++) pts.push([la[i + 3 + 2 * k], la[i + 4 + 2 * k]]);
      i += 3 + 2 * n;
      if (!r) continue;
      const cum = [0];
      for (let k = 0; k + 3 < r.p.length; k += 2) cum.push(cum[cum.length - 1] + Math.hypot(r.p[k + 2] - r.p[k], r.p[k + 3] - r.p[k + 1]));
      const at = (sv, off) => { let k = 0; while (k < cum.length - 2 && cum[k + 1] < sv) k++; const ax = r.p[2 * k], ay = r.p[2 * k + 1], dx = r.p[2 * k + 2] - ax, dy = r.p[2 * k + 3] - ay, L = Math.hypot(dx, dy) || 1, t = (sv - cum[k]) / L; return [ax + dx * t + (-dy / L) * side * off, ay + dy * t + (dx / L) * side * off]; };
      for (let k = 0; k + 1 < pts.length; k++) {
        const a = pts[k], c = pts[k + 1]; const q = [...at(a[0], 0), ...at(c[0], 0), ...at(c[0], c[1] + 0.2), ...at(a[0], a[1] + 0.2)];
        fillRing(q, TAKEN); fillEdges(q, 0.1, TAKEN);
        const main = m; m = lane; fillRing(q, 1); fillEdges(q, 0.1, 1); m = main;
      }
    }
  }
  const BW = world.bridgeWalks ?? [];
  for (let i = 0; i + 4 < BW.length; i += 5) fillSeg(BW[i], BW[i + 1], BW[i + 2], BW[i + 3], BW[i + 4] / 2 + 0.5, TAKEN | BRG);
  // The moat bridges, decks and walks, and the bridges in the streets with their pavements (no paving onto a bridge).
  for (const b of world.moatBridges ?? []) fillLine(b.p, b.w / 2 + (b.walk ?? 0) + 0.5, TAKEN | BRG, true);
  for (const r of world.roads) if (r.b) fillLine(r.p, r.w / 2 + (r.walk ?? walkOf(r)) + 0.5, TAKEN | BRG, true);
  for (const w of world.cityWalls ?? []) { const p = Array.isArray(w) ? w : w.p; if (Array.isArray(p) && typeof p[0] === 'number') fillLine(p, 6, TAKEN, true); }
  const CG = world.cityGates ?? [];
  for (let i = 0; i + 3 < CG.length; i += 4) disc(CG[i], CG[i + 1], 14, TAKEN);
  // Houses and walls: the ground may run one cell in under them (hidden in them), never across.
  for (const b of world.buildings) { fillRing(b.p, BARRIER | BLD); fillEdges(b.p, 0.05, BARRIER | BLD); }
  const F = world.infill;
  for (let i = 0; i + 6 < F.length; i += 7) { const p = boxRing(F[i], F[i + 1], F[i + 2], F[i + 3], F[i + 4]); fillRing(p, BARRIER | BLD); fillEdges(p, 0.05, BARRIER | BLD); }
  const TH = world.templeHalls ?? [];
  for (let i = 0; i + 5 < TH.length; i += 6) { const p = boxRing(TH[i], TH[i + 1], TH[i + 2], TH[i + 3], TH[i + 4]); fillRing(p, BARRIER | BLD); fillEdges(p, 0.05, BARRIER | BLD); }
  for (const g of world.gardenWalls ?? []) fillLine(g, 0.2, BARRIER, true);
  const YW = world.yardWalls ?? [];
  for (let i = 0; i + 3 < YW.length; i += 4) fillSeg(YW[i], YW[i + 1], YW[i + 2], YW[i + 3], 0.15, BARRIER);
  const SW = world.streetWalls ?? [];
  for (let i = 0; i + 4 < SW.length; i += 5) fillSeg(SW[i], SW[i + 1], SW[i + 2], SW[i + 3], 0.2, BARRIER);
  const FD = world.finds ?? [];
  for (let i = 0; i + 6 < FD.length; i += 7) fillSeg(FD[i], FD[i + 1], FD[i + 2], FD[i + 3], 0.3, TAKEN);
  // Paved, never planted: before the gates and drives, round the parked cars.
  const gateList = [];
  for (const [key, st, wAt] of [['estateGates', 6, 3], ['compoundGates', 5, 3], ['gardenGates', 6, 3], ['yardGates', 4, -1]]) {
    const G = world[key] ?? [];
    for (let i = 0; i + st - 1 < G.length; i += st) { const wd = wAt >= 0 ? G[i + wAt] : 1.2; gateList.push([G[i], G[i + 1]]); disc(G[i], G[i + 1], Math.max(2.5, wd / 2 + 1.5), FORCE); }
  }
  // Pitches, courts, the track and the parking bays (invariants 9: nothing standing on them), with a metre round.
  {
    const box = (x, y, a, hl, hw) => { const c = Math.cos(a), sn = Math.sin(a), q = []; for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) q.push(x + u * c - v * sn, y + u * sn + v * c); fillRing(q, TAKEN); fillEdges(q, 1, TAKEN); };
    const CV = world.civic ?? {}, st = CV.stadium ?? [], co = CV.courts ?? [], pm = world.paintMarks ?? [];
    for (let i = 0; i + 6 < st.length; i += 7) box(st[i], st[i + 1], st[i + 2], st[i + 3], st[i + 4]);
    for (let i = 0; i + 5 < co.length; i += 6) box(co[i], co[i + 1], co[i + 2], co[i + 3], co[i + 4]);
    for (let i = 0; i + 5 < pm.length; i += 6) if (pm[i] === 5 || pm[i] === 6) box(pm[i + 1], pm[i + 2], pm[i + 3], pm[i + 4] / 2, pm[i + 5] / 2);
  }
  // What is in use before a door or a shop (stalls, café umbrellas, A-boards, food carts, canopies, kiosks, stone tables):
  // paved round, never grassed (the umbrellas by the city wall museum stood in a lawn, first trial).
  {
    const A0 = world.amenities ?? [], SEATED = new Set([AM.Stall, AM.Umbrella, AM.ABoard, AM.FoodCart, AM.Canopy, AM.Kiosk, AM.StoneTable]);
    for (let i = 0; i + 4 < A0.length; i += 5) if (SEATED.has(A0[i + 3])) disc(A0[i], A0[i + 1], 3.5, FORCE | SEAT);
  }
  const V = world.vehicles ?? [];
  for (let i = 0; i + 4 < V.length; i += 5) disc(V[i], V[i + 1], 3, FORCE);

  // The pavements' ramped ends (Pavements.ramps, 第二轮): the ramp itself, and the ground behind it out to the wall, which
  // slopes down with it (a verge k 4) — the raised paving behind the pavement stops at the ramp's top, the ground ahead
  // of its foot (the lane mouth's corner) is the lane's, at the ground.
  const rampVerges = [];
  for (const r of fp?.ramps ?? []) {
    fillRing([r.k[0], r.k[1], r.o[0], r.o[1], r.ot[0], r.ot[1], r.kt[0], r.kt[1]], RAMP);
    const wd = Math.hypot(r.o[0] - r.k[0], r.o[1] - r.k[1]) || 1, nx = (r.o[0] - r.k[0]) / wd, ny = (r.o[1] - r.k[1]) / wd;
    const mx = (r.o[0] + r.ot[0]) / 2, my = (r.o[1] + r.ot[1]) / 2;
    let d = 0, wall = false;
    for (let t = 0.25; t <= paveMax; t += 0.25) {
      const c = cellOf(mx + nx * t, my + ny * t);
      if (c < 0) break;
      if (m[c] & (BARRIER | BLD)) { wall = true; break; }
      if (m[c] & (TAKEN | WATER | PAVE | OUT) || lane[c]) break;
      d = t;
    }
    // (Short of a tree or shrub standing behind: the slope ran under a shrub by a ramp, (97,1085) 第三轮.)
    { const T0 = world.trees ?? [], lx = r.ot[0] - r.o[0], ly = r.ot[1] - r.o[1], ll = Math.hypot(lx, ly) || 1;
      for (let i = 0; i + 3 < T0.length; i += 4) { const ex = T0[i] - r.o[0], ey = T0[i + 1] - r.o[1], a = (ex * lx + ey * ly) / ll, b = ex * nx + ey * ny; if (a > -0.8 && a < ll + 0.8 && b > 0 && b < d + 1) { d = Math.min(d, b - (T0[i + 3] === TREE.SHRUB ? 0.8 : 1.2)); wall = false; } } }
    if (d < 0.4) continue;
    const D = d + (wall ? 0.4 : 0);
    const q = [r.o[0], r.o[1], r.ot[0], r.ot[1], r.ot[0] + nx * D, r.ot[1] + ny * D, r.o[0] + nx * D, r.o[1] + ny * D];
    fillRing(q, RAMP | TAKEN);
    rampVerges.push({ q, s: [mx + (r.ot[0] - r.o[0]) / 2 + nx * d / 2, my + (r.ot[1] - r.o[1]) / 2 + ny * d / 2, mx - (r.ot[0] - r.o[0]) / 2 + nx * d / 2, my - (r.ot[1] - r.o[1]) / 2 + ny * d / 2], foot: [(r.k[0] + r.o[0]) / 2, (r.k[1] + r.o[1]) / 2], ahead: [(r.k[0] - r.kt[0]), (r.k[1] - r.kt[1])] });
  }

  // Junctions: where three or more road ends meet, or two roads' ends with a turn (only shrubs within 10 m).
  {
    const ends = new Map();
    world.roads.forEach((r, ri) => {
      if (r.k === 4) return;
      for (const k of [0, r.p.length - 2]) { const key = `${Math.round(r.p[k])},${Math.round(r.p[k + 1])}`; (ends.get(key) ?? ends.set(key, []).get(key)).push([ri, r.p[k], r.p[k + 1]]); }
    });
    for (const list of ends.values()) if (list.length >= 3) disc(list[0][1], list[0][2], 10, JUNC);
    // (A road ending on another's side: a T.)
    for (const list of ends.values()) if (list.length === 1) {
      const [ri, x, y] = list[0];
      for (const r of world.roads) if (r !== world.roads[ri] && r.k !== 4) { let near = false; for (let k = 0; k + 3 < r.p.length && !near; k += 2) { const ax = r.p[k], ay = r.p[k + 1], dx = r.p[k + 2] - ax, dy = r.p[k + 3] - ay, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)); near = Math.hypot(ax + dx * t - x, ay + dy * t - y) < r.w / 2 + 1; } if (near) { disc(x, y, 10, JUNC); break; } }
    }
  }

  // ----- where: bare ground from the pavements' backs (label 1: raised to them) and from the lanes' paving, the paved
  // streets' and the paths' edges (label 2: at the ground, as the lanes are), in the town, off the landmarks -----
  const ring = [];
  for (let i = 0; i + 1 < (world.boundary ?? []).length; i += 2) ring.push([world.boundary[i], world.boundary[i + 1]]);
  const lmMemo = new Map();
  const outAt = (c) => {
    const x = cx(c), y = cy(c), key = `${Math.floor(x / 2)},${Math.floor(y / 2)}`;
    let v = lmMemo.get(key);
    if (v === undefined) { const px = Math.floor(x / 2) * 2 + 1, py = Math.floor(y / 2) * 2 + 1; v = !!landmarkAt(px, py) || (ring.length > 2 && !pointInRing([px, py], ring)); lmMemo.set(key, v); }
    return v;
  };
  const bare = (c) => !(m[c] & (TAKEN | BARRIER | WATER | PAVE | OUT));
  // (A landmark's or the town edge's ground is never covered, but the reach goes on through it for its first 3 m from
  // the street: a sliver of a landmark's range along a lane kept the bare ground behind it bare, 西百花巷, 香樟大道.)
  const passOut = 6;
  const walkable = (c) => !(m[c] & (TAKEN | BARRIER | WATER | PAVE));
  const INF = 1e9;
  // dS: distance (m) from the pavements' backs over bare ground (chamfer, a few sweeps: round corners into yards too).
  const dS = new Float32Array(N).fill(INF);
  const ring8 = [[1, 0, C], [-1, 0, C], [0, 1, C], [0, -1, C], [1, 1, C * 1.4142], [-1, 1, C * 1.4142], [1, -1, C * 1.4142], [-1, -1, C * 1.4142]];
  // Seeds by BFS order: bare cells next to a pavement cell, out to reach, asking the landmarks only there.
  let queue = [], stats0Hidden = 0;
  const hiddenAt = probe ? new Uint8Array(N) : null;
  const lab = new Uint8Array(N);
  for (let c = W; c < N - W; c++) {
    if (!(m[c] & PAVE) || (m[c] & (TAKEN | RAMP))) continue;
    for (const e of [c + 1, c - 1, c + W, c - W]) if (walkable(e) && dS[e] === INF) { if (outAt(e)) m[e] |= OUT; dS[e] = C / 2; lab[e] = 1; queue.push(e); }
  }
  if (lanes) for (let c = W; c < N - W; c++) {
    if (!lane[c]) continue;
    for (const e of [c + 1, c - 1, c + W, c - W]) if (walkable(e) && dS[e] === INF) { if (outAt(e)) m[e] |= OUT; dS[e] = C / 2; lab[e] = 2; queue.push(e); }
  }
  // Dijkstra-lite: bucketed by 0.25 m.
  {
    const buckets = new Map();
    const push = (c, d) => { const k = Math.floor(d / 0.25); (buckets.get(k) ?? buckets.set(k, []).get(k)).push(c); };
    for (const c of queue) push(c, dS[c]);
    for (let k = 0; k <= Math.ceil(reach / 0.25) + 8; k++) {
      const list = buckets.get(k);
      if (!list) continue;
      for (let q = 0; q < list.length; q++) {
        const c = list[q], d = dS[c];
        if (Math.floor(d / 0.25) !== k) continue;
        if (m[c] & OUT && d > passOut) continue;
        const i = c % W;
        for (const [di, dj, w] of ring8) {
          if ((di > 0 && i === W - 1) || (di < 0 && i === 0)) continue;
          const e = c + di + dj * W;
          if (e < 0 || e >= N || !walkable(e)) continue;
          const nd = d + w;
          if (nd >= dS[e] || nd > reach) continue;
          // (Diagonal steps not across a corner of something.)
          if (di && dj && (!walkable(c + di) || !walkable(c + dj * W))) continue;
          if (dS[e] === INF && outAt(e)) m[e] |= OUT;
          dS[e] = nd; lab[e] = lab[c]; push(e, nd);
        }
      }
      buckets.delete(k);
    }
  }
  // Seen from the street: what the geodesic reaches no longer than the straight line from the nearest street edge
  // (not round a wall's corner or behind a house), a metre's slack. (The first trial covered yards no one sees from the
  // street: the walled-off samples of the scan fell 7134 → 781.)
  {
    const dE = new Float32Array(N).fill(INF);
    for (const c of queue) dE[c] = C / 2;
    // (chamfer over everything, walls and all: the straight line)
    const D = new Float32Array(N);
    for (let c = 0; c < N; c++) D[c] = dE[c] === INF ? INF : 0;
    { const a = C, d = C * 1.4142;
      for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const c = j * W + i; if (!D[c]) continue; D[c] = Math.min(D[c], D[c - 1] + a, D[c - W] + a, D[c - W - 1] + d, D[c - W + 1] + d); }
      for (let j = H - 2; j > 0; j--) for (let i = W - 2; i > 0; i--) { const c = j * W + i; if (!D[c]) continue; D[c] = Math.min(D[c], D[c + 1] + a, D[c + W] + a, D[c + W + 1] + d, D[c + W - 1] + d); } }
    let hidden = 0;
    for (let c = 0; c < N; c++) if (dS[c] < INF && dS[c] > D[c] * 1.05 + 1.0 + C / 2) { dS[c] = INF; hidden++; if (probe) hiddenAt[c] = 1; }
    stats0Hidden = hidden;
  }
  queue = null;
  // dO: distance to what stands (houses, walls, water, carriageways, anything not bare and not a pavement), and its kind.
  const dO = new Float32Array(N), kindO = new Uint8Array(N); // 1 house, 2 water, 3 other
  for (let c = 0; c < N; c++) {
    const v = m[c];
    if (bare(c) || ((v & PAVE) && !(v & TAKEN))) { dO[c] = INF; continue; }
    dO[c] = 0; kindO[c] = v & BLD ? 1 : v & WATER ? 2 : 3;
  }
  const chamferK = (D, K) => {
    const a = C, d = C * 1.4142;
    for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const c = j * W + i; if (!D[c]) continue; for (const e of [c - 1, c - W, c - W - 1, c - W + 1]) { const nd = D[e] + (e === c - 1 || e === c - W ? a : d); if (nd < D[c]) { D[c] = nd; if (K) K[c] = K[e]; } } }
    for (let j = H - 2; j > 0; j--) for (let i = W - 2; i > 0; i--) { const c = j * W + i; if (!D[c]) continue; for (const e of [c + 1, c + W, c + W + 1, c + W - 1]) { const nd = D[e] + (e === c + 1 || e === c + W ? a : d); if (nd < D[c]) { D[c] = nd; if (K) K[c] = K[e]; } } }
  };
  chamferK(dO, kindO);
  // The region: the front strip (5 m in), and wider ground reached through openings 2·openHalf wide or more (4 m; 5 m
  // left a yard off 石幢弄 bare behind a 4.5 m opening, 第三轮).
  const R = new Uint8Array(N), stats0 = {};
  for (let c = 0; c < N; c++) if (dS[c] <= reach && !(m[c] & OUT)) R[c] = dS[c] <= 5 ? 1 : 2;
  {
    const wide = new Uint8Array(N), q = [];
    for (let c = 0; c < N; c++) if (R[c] === 1 && dO[c] >= openHalf) { wide[c] = 1; q.push(c); }
    for (let h = 0; h < q.length; h++) { const c = q[h]; for (const e of [c + 1, c - 1, c + W, c - W]) if (e >= 0 && e < N && R[e] && !wide[e] && dO[e] >= openHalf) { wide[e] = 1; q.push(e); } }
    // Grown back out by 2.5 m inside the region (the opening's own edges).
    const dw = new Float32Array(N);
    for (let c = 0; c < N; c++) dw[c] = wide[c] ? 0 : INF;
    chamferK(dw);
    for (let c = 0; c < N; c++) if (R[c] === 2 && dw[c] > openHalf + 0.1) R[c] = 0;
  }
  // One level for each connected piece of the ground being covered: raised to the pavements if it meets them more than
  // the lanes, else at the ground with the lanes. (Cell by cell, by which is nearer, the step between the two fell in
  // the middle of open ground: 河沿街, 马大箓巷 in the trial shots. This way it falls on a lane's or a pavement's edge.)
  if (lanes) {
    const seen = new Uint8Array(N);
    let raised = 0, lowered = 0;
    for (let s0 = 0; s0 < N; s0++) {
      if (!R[s0] || !lab[s0] || seen[s0]) continue;
      const q = [s0]; seen[s0] = 1;
      let pv = 0, ln = 0;
      for (let h = 0; h < q.length; h++) {
        const c = q[h];
        for (const e of [c + 1, c - 1, c + W, c - W]) {
          if (e < 0 || e >= N) continue;
          if (R[e] && lab[e]) { if (!seen[e]) { seen[e] = 1; q.push(e); } continue; }
          if (m[e] & PAVE && !(m[e] & TAKEN)) pv++;
          else if (lane[e]) ln++;
        }
      }
      const L = pv >= ln && pv > 0 ? 1 : 2;
      for (const c of q) lab[c] = L;
      if (L === 1) raised++; else lowered++;
    }
    stats0.raised = raised; stats0.lowered = lowered;
    // No raised slab standing alone: a raised piece whose faces drop for 2 m or more to what lies at the ground in sight
    // (the lanes, plazas, lawns, the ground-level fill, a landmark's ground) goes down whole if it is small (under 80 m²)
    // or a quarter or more of its rim drops so (马大箓巷's slab under the banner, 2nd trial). A long straight step from a
    // big raised strip to a lane stays: a kerb. (Its rim on bare ground no one sees from the street does not count.)
    const okBy = (e) => (R[e] && lab[e] === 1) || (m[e] & PAVE && !(m[e] & TAKEN)) || m[e] & (BARRIER | BLD | SITE | WATER | RAMP);
    const seen2 = new Uint8Array(N);
    let sunk = 0;
    for (let s0 = 0; s0 < N; s0++) {
      if (!R[s0] || lab[s0] !== 1 || seen2[s0]) continue;
      const q = [s0]; seen2[s0] = 1;
      let open = 0, rim = 0;
      for (let h = 0; h < q.length; h++) {
        const c = q[h];
        for (const e of [c + 1, c - 1, c + W, c - W]) {
          if (e < 0 || e >= N) continue;
          if (R[e] && lab[e] === 1) { if (!seen2[e]) { seen2[e] = 1; q.push(e); } continue; }
          rim++;
          if (okBy(e) || (!R[e] && !(m[e] & (TAKEN | OUT)) && !lane[e])) continue;
          open++;
        }
      }
      if (open >= 4 && (q.length * C * C < 80 || open >= rim / 4)) { for (const c of q) lab[c] = 2; sunk++; }
    }
    stats0.sunk = sunk;
    // What the raised pieces' faces still drop to, by length (m), and where (10 m cells) for the report.
    const rimBy = {}, spots = new Map();
    for (let c = W; c < N - W; c++) {
      if (!R[c] || lab[c] !== 1) continue;
      for (const e of [c + 1, c - 1, c + W, c - W]) {
        if ((R[e] && lab[e] === 1) || okBy(e)) continue;
        const t = R[e] ? '地面填充' : m[e] & OUT ? '地标或城外' : lane[e] ? '巷面' : m[e] & TAKEN ? '广场绿地等' : '街上看不见的光地';
        rimBy[t] = (rimBy[t] ?? 0) + C;
        if (t !== '街上看不见的光地') { const k = `${Math.round(cx(c) / 10) * 10},${Math.round(cy(c) / 10) * 10}`; spots.set(k, (spots.get(k) ?? 0) + C); }
      }
    }
    stats0.rimBy = Object.fromEntries(Object.entries(rimBy).map(([k, v]) => [k, Math.round(v)]));
    stats0.rimSpots = [...spots].sort((a, b) => b[1] - a[1]);
  }
  // ----- paving or lawn -----
  const PV = 1, LW = 2;
  const cls = new Uint8Array(N);
  for (let c = 0; c < N; c++) {
    if (!R[c]) continue;
    const width = dS[c] + dO[c];
    cls[c] = m[c] & FORCE || width <= paveMax || (kindO[c] === 1 && width <= forecourt) || (kindO[c] === 1 && dO[c] <= 1.5) ? PV : LW;
  }
  // Smoothed twice (3×3 majority among the region), then small lawns paved and small paved islands in a lawn planted.
  for (let pass = 0; pass < 2; pass++) {
    const next = cls.slice();
    for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
      const c = j * W + i;
      if (!cls[c] || m[c] & FORCE) continue;
      let lw = 0, n = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const v = cls[c + di + dj * W]; if (v) { n++; if (v === LW) lw++; } }
      next[c] = lw * 2 > n ? LW : lw * 2 < n ? PV : cls[c];
    }
    cls.set(next);
  }
  const comps = (want, fn) => {
    const seen = new Uint8Array(N);
    for (let s = 0; s < N; s++) {
      if (cls[s] !== want || seen[s]) continue;
      const q = [s]; seen[s] = 1;
      for (let h = 0; h < q.length; h++) { const c = q[h], i = c % W; for (const e of [i + 1 < W ? c + 1 : -1, i > 0 ? c - 1 : -1, c + W < N ? c + W : -1, c - W]) if (e >= 0 && cls[e] === want && !seen[e]) { seen[e] = 1; q.push(e); } }
      fn(q);
    }
  };
  comps(LW, (q) => { if (q.length * C * C < 10) for (const c of q) cls[c] = PV; });
  comps(PV, (q) => {
    if (q.length * C * C >= 4) return;
    for (const c of q) { if (m[c] & FORCE) return; for (const e of [c + 1, c - 1, c + W, c - W]) if (e >= 0 && e < N && cls[e] !== LW && cls[e] !== PV) return; }
    for (const c of q) cls[c] = LW;
  });

  // The narrow gaps between the raised cover and a wall or a house, 1.5 m across or less, paved too (else the cover stood
  // up out of it with a face down to a strip of bare ground along the wall: 桃花桥路 (-757,720), 第三轮). Only straight
  // across (the four ways): from the gap, a wall within 3 cells one way and the raised cover within 3 the other, every
  // cell between open ground (not water, a pavement, a lane, anything taken, a landmark's or the town edge's).
  {
    // (Not within 1.5 m of a tree or shrub already standing: paved round, a shrub stood in the middle of a narrow paved
    // way, (97,1085).)
    const nearTree = new Uint8Array(N);
    { const T0 = world.trees ?? []; for (let i = 0; i + 3 < T0.length; i += 4) for (let dy = -1.5; dy <= 1.5; dy += C) for (let dx = -1.5; dx <= 1.5; dx += C) { if (dx * dx + dy * dy > 2.25) continue; const c = cellOf(T0[i] + dx, T0[i + 1] + dy); if (c >= 0) nearTree[c] = 1; } }
    const gapOk = (c) => c >= W && c < N - W && !cls[c] && !nearTree[c] && !(m[c] & (TAKEN | WATER | PAVE | OUT | BARRIER | BLD | RAMP | BRG)) && !lane[c];
    const wallAt = (c) => m[c] & (BARRIER | BLD) && !(m[c] & WATER);
    const coverAt = (c) => cls[c] && lab[c] === 1;
    // (The raised cover's faces down to open ground, every kind, by 10 m cells: before and after, for the report.)
    const rims = () => { const sp = new Map(); for (let c = W; c < N - W; c++) { if (!coverAt(c)) continue; for (const e of [c + 1, c - 1, c + W, c - W]) { if (coverAt(e) || (m[e] & PAVE && !(m[e] & TAKEN)) || m[e] & (BARRIER | BLD | SITE | WATER | RAMP) || lane[e]) continue; const k = `${Math.round(cx(c) / 10) * 10},${Math.round(cy(c) / 10) * 10}`; sp.set(k, (sp.get(k) ?? 0) + C); } } return [...sp.values()].filter((v) => v >= 2).length; };
    stats0.rims2Before = rims();
    const add = [];
    for (let c = W; c < N - W; c++) {
      if (!gapOk(c)) continue;
      const i = c % W;
      let hit = false;
      for (const d of [1, W]) {
        for (const sg of [1, -1]) {
          const st = d * sg;
          if ((d === 1) && ((sg > 0 && i > W - 5) || (sg < 0 && i < 4))) continue;
          let a = 1, b = 1, wa = false, cb = false;
          for (; a <= 3; a++) { const e = c + st * a; if (wallAt(e)) { wa = true; break; } if (!gapOk(e)) break; }
          if (!wa) continue;
          for (; b <= 3; b++) { const e = c - st * b; if (coverAt(e)) { cb = true; break; } if (!gapOk(e)) break; }
          if (cb && a + b - 1 <= 3) { hit = true; break; }
        }
        if (hit) break;
      }
      if (hit) add.push(c);
    }
    for (const c of add) { cls[c] = PV; lab[c] = 1; R[c] = R[c] || 1; }
    stats0.gaps = Math.round(add.length * C * C);
    stats0.rims2After = rims();
  }

  // The trees already standing in what is covered keep a planted patch round them (1.5 m, a shrub 1 m), not paving up to
  // their trunks: 456 of them stood in the middle of the new paving, 2nd trial's check.
  const pit = new Uint8Array(N);
  {
    const T0 = world.trees ?? [];
    for (let i = 0; i + 3 < T0.length; i += 4) {
      const r = T0[i + 3] === TREE.SHRUB ? 1 : 1.5;
      for (let dy = -r; dy <= r; dy += C) for (let dx = -r; dx <= r; dx += C) { if (dx * dx + dy * dy > r * r) continue; const c = cellOf(T0[i] + dx, T0[i + 1] + dy); if (c >= 0 && cls[c]) { cls[c] = LW; pit[c] = 1; } }
    }
  }

  // ----- the furniture: a paved pad by the pavement on each lawn of amenityArea m² or more -----
  const am = world.amenities ?? (world.amenities = []);
  const rndAt = (x, y, salt) => hash01(((Math.round(x * 2) * 73856093) ^ (Math.round(y * 2) * 19349663) ^ (salt * 83492791)) >>> 0);
  const stats = { pads: 0, kinds: {} };
  const padSpots = [];
  if (plant) comps(LW, (q) => {
    if (q.length * C * C < amenityArea) return;
    let sx = 0, sy = 0;
    for (const c of q) { sx += cx(c); sy += cy(c); }
    sx /= q.length; sy /= q.length;
    let best = -1, bd = Infinity;
    for (const c of q) { if (dS[c] < 1.8 || dS[c] > 2.8 || m[c] & JUNC) continue; const d = Math.hypot(cx(c) - sx, cy(c) - sy); if (d < bd) { bd = d; best = c; } }
    if (best < 0) return;
    const x = cx(best), y = cy(best);
    // Facing the pavement: down the slope of dS.
    let gx = 0, gy = 0;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const e = best + di + dj * W, v = dS[e]; if (v < INF) { gx -= di * (v - dS[best]); gy -= dj * (v - dS[best]); } }
    const face = Math.atan2(gy, gx) || 0, ux = Math.cos(face), uy = Math.sin(face), vx = -uy, vy = ux;
    // The pad: 4.5 m along the street, 3 m deep, from the pavement in.
    for (let a = -2.25; a <= 2.25; a += C / 2) for (let b = -2.5; b <= 0.75; b += C / 2) { const c = cellOf(x + vx * a - ux * b, y + vy * a - uy * b); if (c >= 0 && R[c] && !pit[c]) cls[c] = PV; }
    const pick = rndAt(x, y, 1), put = (k, along, back, n = 0, turn = 0) => { am.push(Math.round((x + vx * along - ux * back) * 10) / 10, Math.round((y + vy * along - uy * back) * 10) / 10, Math.round((face + turn) * 1000) / 1000, k, n); stats.kinds[k] = (stats.kinds[k] ?? 0) + 1; };
    if (pick < 0.34) { put(AM.Bench, -1.1, 0.9); put(AM.Bench, 1.1, 0.9); if (rndAt(x, y, 2) < 0.6) put(AM.Bins, 2.0, 0.6); }
    else if (pick < 0.56) { put(AM.Twister, -1.2, 0.8); put(AM.LegBars, 0.9, 1.0); if (rndAt(x, y, 2) < 0.5) put(AM.Walker, 0.9, -0.4 + 1.8); }
    else if (pick < 0.7) { put(AM.StoneTable, 0, 1.0); }
    else if (pick < 0.84) { put(AM.Notice, 0, 1.4); put(AM.Bench, 1.6, 0.8); }
    else if (lab[best] === 1) { put(AM.Dock, 0, 0.9, 6, Math.PI / 2); }
    else { put(AM.Bench, -1.1, 0.9); put(AM.Bench, 1.1, 0.9); }
    padSpots.push([x, y]);
    stats.pads++;
  });

  // ----- trees on the lawns -----
  const kinds = {};
  const T = world.trees;
  if (plant) {
    const dL = new Float32Array(N), dB = new Float32Array(N), dW = new Float32Array(N);
    for (let c = 0; c < N; c++) { dL[c] = cls[c] === LW ? INF : 0; dB[c] = m[c] & BARRIER ? 0 : INF; dW[c] = m[c] & WATER ? 0 : INF; }
    chamferK(dL); chamferK(dB); chamferK(dW);
    const clear = new Uint8Array(N);
    const mark = (x, y, r) => { for (let yy = y - r; yy <= y + r; yy += C) for (let xx = x - r; xx <= x + r; xx += C) { const c = cellOf(xx, yy); if (c >= 0 && Math.hypot(xx - x, yy - y) <= r) clear[c] = 1; } };
    for (let i = 0; i + 3 < T.length; i += 4) { const c = cellOf(T[i], T[i + 1]); if (c >= 0 && R[c]) mark(T[i], T[i + 1], T[i + 3] === TREE.SHRUB ? 1 : treeGap); }
    for (const L of [world.lamps ?? [], world.poles ?? []]) { const st = L === world.lamps ? 3 : 4; for (let i = 0; i + st - 1 < L.length; i += st) mark(L[i], L[i + 1], 1.5); }
    for (const [x, y] of padSpots) mark(x, y, 3);
    for (let i = 0; i + 4 < am.length; i += 5) mark(am[i], am[i + 1], 1.5);
    const free = (c, edge) => c >= 0 && cls[c] === LW && dL[c] >= edge && !clear[c];
    const put = (x, y, s, k, room) => { T.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(s * 100) / 100, k); mark(x, y, room); kinds[k] = (kinds[k] ?? 0) + 1; };
    // Willows by the water, about 8 m apart.
    for (let j = 0; j < H; j += 4) for (let i = 0; i < W; i += 4) {
      const c = j * W + i, x = cx(c), y = cy(c);
      if (cls[c] !== LW || m[c] & JUNC || dW[c] > 4.5 || dW[c] < 1.5 || dB[c] < 3 || !free(c, 1.2) || rndAt(x, y, 3) > 0.5) continue;
      put(x, y, 0.95 + rndAt(x, y, 4) * 0.3, TREE.WILLOW, 4.5);
    }
    // Camphor where there is room, osmanthus and crape myrtle nearer the paving, on a jittered lattice.
    for (let y = Y0 + 2; y < Y0 + H * C; y += treeEvery) for (let x = X0 + 2; x < X0 + W * C; x += treeEvery) {
      const px = x + (rndAt(x, y, 5) - 0.5) * 4, py = y + (rndAt(x, y, 6) - 0.5) * 4, r = rndAt(x, y, 7), c = cellOf(px, py);
      if (c < 0 || m[c] & JUNC || !free(c, 1.5) || dB[c] < 1.8) continue;
      if (dL[c] >= 2.5 && dB[c] >= 3.5 && r < 0.45) put(px, py, 0.9 + rndAt(x, y, 8) * 0.35, TREE.CAMPHOR, 4.5);
      else if (r < 0.8) put(px, py, 0.85 + rndAt(x, y, 8) * 0.3, TREE.OSMANTHUS, 2.8);
      else put(px, py, 0.9 + rndAt(x, y, 8) * 0.3, TREE.CRAPE_MYRTLE, 2.8);
    }
    // Clipped shrub balls in threes a metre or so in from the paving.
    for (let y = Y0 + 4; y < Y0 + H * C; y += shrubEvery) for (let x = X0 + 4; x < X0 + W * C; x += shrubEvery) {
      let best = null;
      for (let dy = -4; dy <= 4; dy += C) for (let dx = -4; dx <= 4; dx += C) {
        const c = cellOf(x + dx, y + dy);
        if (c >= 0 && dL[c] >= 0.9 && dL[c] <= 1.8 && free(c, 0.9) && dB[c] >= 1.8 && (!best || Math.hypot(dx, dy) < best.d)) best = { d: Math.hypot(dx, dy), x: x + dx, y: y + dy };
      }
      // (Every other station, threes: fives and two in three of them came to 5000 balls, 0.4 M triangles, 第三轮.)
      if (!best || rndAt(x, y, 9) < 0.5) continue;
      const n = 3, a = rndAt(x, y, 11) * Math.PI * 2;
      for (let k = 0; k < n; k++) {
        const sx = best.x + (k ? Math.cos(a + k * 1.25) * 1.0 : 0), sy = best.y + (k ? Math.sin(a + k * 1.25) * 1.0 : 0), c = cellOf(sx, sy);
        if (c >= 0 && cls[c] === LW && dL[c] >= 0.6 && dB[c] >= 1.6) { T.push(Math.round(sx * 10) / 10, Math.round(sy * 10) / 10, Math.round((0.7 + rndAt(sx, sy, 12) * 0.35) * 100) / 100, TREE.SHRUB); kinds[TREE.SHRUB] = (kinds[TREE.SHRUB] ?? 0) + 1; }
      }
      mark(best.x, best.y, 2.5);
    }
  }

  // ----- traced: each kind's cells, one cell on under the pavements and into the houses and walls -----
  // (Not on a ramp nor the ground sloping behind it: anything run under them would stand up through the slope.)
  const under = (c) => !(m[c] & RAMP) && ((m[c] & PAVE && !(m[c] & TAKEN)) || (m[c] & (BARRIER | BLD) && !(m[c] & (TAKEN | WATER))));
  // (Label 2's ground runs on one cell under the lanes' paving too, drawn over it.)
  const underOf = (c, L) => under(c) || (L === 2 && lane[c] && !(m[c] & (WATER | BARRIER)));
  const maskOf = (want, alsoPaving, L) => {
    const k = new Uint8Array(N), is = (e, w) => cls[e] === w && lab[e] === L;
    for (let c = 0; c < N; c++) if (is(c, want)) k[c] = 1;
    // Two cells on (a metre): the outline is simplified by up to simplifyTol, and must stay in under the walls, the
    // pavements and (a lawn) the paving, not leave a seam of bare ground at them.
    for (let pass = 0; pass < 2; pass++) {
      const grow = [];
      for (let c = W; c < N - W; c++) {
        if (k[c]) continue;
        const nb = [c + 1, c - 1, c + W, c - W];
        // (Onto a lane's surface only the first cell: the cover is drawn over it, and the lane would look narrower.)
        // (The second only into the walls and houses: under a pavement a second cell would lie 6 mm under its top.)
        if (((pass ? m[c] & (BARRIER | BLD) && !(m[c] & (TAKEN | WATER | RAMP)) : underOf(c, L)) && !cls[c] && nb.some((e) => k[e])) || (alsoPaving && is(c, PV) && nb.some((e) => k[e]))) grow.push(c);
      }
      for (const c of grow) k[c] = 1;
    }
    return k;
  };
  // Where a simplified outline may cut across: its own cells, and the bare cells and walls next to them (the notches of a
  // staircase, cut off straight); never water, a bridge, a ramp, nor any further under a pavement, a lane's or a street's
  // surface, a square or a lawn than the traced mask already runs (there the steps stay, hidden under it).
  const isPave = (c) => m[c] & PAVE && !(m[c] & TAKEN), isTaken = (c) => m[c] & TAKEN && !(m[c] & (BARRIER | BLD));
  // (Paving at the ground not cut across its lawn either: the lane mouth's asphalt over the grass beside it, (863,-862)
  // 第三轮; the lawn runs under the paving's edge, so the paving's own outline is what shows.)
  const okFor = (K, avoidLawn = false) => (x, y) => {
    const c = cellOf(x, y);
    if (c < W || c >= N - W) return false;
    if (K[c]) return !(m[c] & (WATER | BRG));
    if (avoidLawn && cls[c] === LW && lab[c] === 2) return false;
    if (m[c] & (WATER | BRG | RAMP) || isPave(c) || lane[c] || isTaken(c)) return false;
    return !!(K[c + 1] || K[c - 1] || K[c + W] || K[c - W] || m[c] & (BARRIER | BLD));
  };
  // (Nor cut in so far that the cover no longer reaches under the pavement, the wall or the lane beside it: a point on
  // the chord in the open with, half a metre toward the part cut off, a cell of the mask under one of them.)
  const hid = (c) => (m[c] & PAVE && !(m[c] & TAKEN)) || m[c] & (BARRIER | BLD) || lane[c];
  const seamFor = (K) => (px, py, qx, qy) => { const cp = cellOf(px, py), cq = cellOf(qx, qy); return cp >= 0 && cq >= 0 && !hid(cp) && K[cq] && hid(cq); };
  // (An edge of an outline that shows: what lies 0.3 m out from its middle is open ground, not a pavement, a lane, a
  // street, a square, a wall or a house it runs under.)
  const shows = (ax, ay, bx, by) => { const L = Math.hypot(bx - ax, by - ay) || 1, c = cellOf((ax + bx) / 2 + ((by - ay) / L) * 0.3, (ay + by) / 2 - ((bx - ax) / L) * 0.3); return c >= 0 && !(m[c] & (PAVE | TAKEN | BARRIER | BLD | WATER | RAMP)) && !lane[c]; };
  const trace = (K, avoidLawn = false) => {
    const ok = okFor(K, avoidLawn), seam = seamFor(K);
    const key = (i, j) => j * (W + 1) + i, out = new Map();
    const add = (a, b) => { const l = out.get(a); if (l) l.push(b); else out.set(a, [b]); };
    const Lm = (i, j) => (i >= 0 && j >= 0 && i < W && j < H ? K[j * W + i] : 0);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      if (!K[j * W + i]) continue;
      if (!Lm(i, j - 1)) add(key(i, j), key(i + 1, j));
      if (!Lm(i + 1, j)) add(key(i + 1, j), key(i + 1, j + 1));
      if (!Lm(i, j + 1)) add(key(i + 1, j + 1), key(i, j + 1));
      if (!Lm(i - 1, j)) add(key(i, j + 1), key(i, j));
    }
    const xyK = (k) => [X0 + (k % (W + 1)) * C, Y0 + Math.floor(k / (W + 1)) * C];
    const rings = [];
    while (out.size) {
      const [start] = out.keys(), rg = [start];
      let prev = start, cur = out.get(start).pop();
      if (!out.get(start).length) out.delete(start);
      for (let guard = 0; cur !== start && guard < 1e7; guard++) {
        rg.push(cur);
        const nx = out.get(cur);
        if (!nx) break;
        let pick = 0;
        if (nx.length > 1) {
          const [px, py] = xyK(prev), [qx, qy] = xyK(cur), dx = qx - px, dy = qy - py;
          pick = nx.findIndex((k) => { const [rx, ry] = xyK(k); return (rx - qx) * -dy + (ry - qy) * dx > 0; });
          if (pick < 0) pick = 0;
        }
        const next = nx.splice(pick, 1)[0];
        if (!nx.length) out.delete(cur);
        prev = cur; cur = next;
      }
      // (A simplified ring that crosses itself is drawn with holes in it, triangulated wrong: 3 of them in the 2nd trial,
      // (34,-244) shown as bare ground. Then a finer tolerance, else the cells' own steps.)
      const raw = rg.map(xyK);
      let sr = simplify(raw, simplifyTol, ok, seam);
      if (selfCrosses(sr)) sr = simplify(raw, simplifyTol / 4, ok, seam);
      if (selfCrosses(sr)) sr = simplify(raw, 0.01);
      // (The staircase's steps the simplification had to keep, 1 m or less between a square turn each way: cut off
      // straight where the chord past them stays on allowed ground, else across the step's middle, a short slant. 第三轮:
      // 250 showed in the 2nd trial.)
      // (Not where it eats a small ring away: a shrub's 1 m pit in the paving, its round steps cut off, closed up and the
      // shrub stood in the paving, (97,1085) 第三轮.)
      const dj = dejog(sr, ok);
      rings.push(selfCrosses(dj) || dj.length < 8 || Math.abs(area(dj)) < Math.abs(area(sr)) * 0.85 ? sr : dj);
    }
    return rings.filter((p) => p.length >= 6 && Math.abs(area(p)) >= 0.5);
  };
  const classAt = (x, y) => { const c = cellOf(x, y); if (c < 0) return 'open'; if (m[c] & RAMP) return 'under'; if (cls[c] === PV && lab[c] === 1) return 'pv'; if (cls[c] === LW && lab[c] === 1) return 'lw'; if (under(c)) return 'under'; return 'open'; };
  const codes = (p, k) => {
    const e = [];
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length, ax = p[i], ay = p[i + 1], bx = p[j], by = p[j + 1], L = Math.hypot(bx - ax, by - ay) || 1, nx = (by - ay) / L, ny = -(bx - ax) / L;
      const tally = [0, 0, 0];
      for (const t of [0.2, 0.5, 0.8]) {
        const s = classAt(ax + (bx - ax) * t + nx * 0.4, ay + (by - ay) * t + ny * 0.4);
        tally[s === 'open' ? 2 : k === 0 && s === 'lw' ? 1 : 0]++;
      }
      e.push(tally[2] >= 2 ? 2 : tally[1] >= 2 ? 1 : tally[2] && tally[1] ? 2 : 0);
    }
    return e.join('');
  };
  const verges = [];
  const pieces = { 0: 0, 1: 0 };
  const ground = { lawn: 0, paving: 0 };
  for (const [L, k, K] of [[1, 1, maskOf(LW, true, 1)], [1, 0, maskOf(PV, false, 1)], [2, 1, maskOf(LW, true, 2)], [2, 0, maskOf(PV, false, 2)]]) {
    const rings = trace(K, L === 2 && k === 0), outers = [], holes = [];
    for (const r of rings) (area(r) > 0 ? outers : holes).push(r);
    const polys = outers.map((p) => ({ p, a: area(p), hl: [] }));
    for (const h of holes) {
      const ex = h[2] - h[0], ey = h[3] - h[1], el = Math.hypot(ex, ey) || 1, px = (h[0] + h[2]) / 2 - (ey / el) * 0.01, py = (h[1] + h[3]) / 2 + (ex / el) * 0.01;
      let best = null;
      for (const P of polys) if ((!best || P.a < best.a) && inFlat(px, py, P.p)) best = P;
      if (best) best.hl.push(h);
    }
    for (const P of polys) {
      if (L === 2) {
        // Beside the lanes: lawn and paved ground at the ground, as the lanes are (ground.ts draws them; k 2 lawn, 3 paving).
        const v = { k: k === 1 ? 2 : 3, q: pack(P.p) };
        if (P.hl.length) v.h = P.hl.map(pack);
        // (A lane mouth's corner, ahead of a ramp's foot beside an asphalt lane: in the lane's asphalt.)
        if (k === 0 && rampVerges.some((rv) => { const al = Math.hypot(rv.ahead[0], rv.ahead[1]) || 1, x = rv.foot[0] + (rv.ahead[0] / al) * 0.7, y = rv.foot[1] + (rv.ahead[1] / al) * 0.7; if (!inFlat(x, y, P.p)) return false; for (let dy = -3; dy <= 3; dy += C) for (let dx = -3; dx <= 3; dx += C) { const c = cellOf(x + dx, y + dy); if (c >= 0 && laneAs[c]) return true; } return false; })) { v.a = 1; ground.asphalt = (ground.asphalt ?? 0) + 1; }
        verges.push(v);
        if (k === 1) ground.lawn++; else ground.paving++;
        continue;
      }
      const v = { k, q: pack(P.p), e: codes(P.p, k) };
      if (P.hl.length) { v.h = P.hl.map(pack); v.he = P.hl.map((h) => codes(h, k)); }
      verges.push(v);
      pieces[k]++;
    }
  }
  for (const rv of rampVerges) verges.push({ k: 4, q: pack(rv.q), s: rv.s.map((n) => Math.round(n * 10)) });
  // (The outlines' little right-angle jogs that show: an edge of 1 m or less between a square turn one way and one the
  // other, the edges either side of it open to view; a staircase off the grid. Those under a pavement, a lane or a wall
  // are left: nothing shows there.)
  let jogs = 0;
  for (const v of verges) for (const q of [v.q, ...(v.h ?? [])]) {
    const p = unpackDm(q), n = p.length / 2;
    if (n < 4) continue;
    const at = (i) => [p[((i % n) + n) % n * 2], p[((i % n) + n) % n * 2 + 1]];
    // (Square turns one way then the other, the staircase's shape; a rectangle's short side is not one.)
    const turn = (i) => { const a = at(i - 1), o = at(i), b = at(i + 1), ux = o[0] - a[0], uy = o[1] - a[1], vx = b[0] - o[0], vy = b[1] - o[1]; return Math.abs(ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1) < 0.2 ? Math.sign(ux * vy - uy * vx) : 0; };
    for (let i = 0; i < n; i++) { const a = at(i), b = at(i + 1), t0 = turn(i), t1 = turn(i + 1); if (Math.hypot(b[0] - a[0], b[1] - a[1]) <= 1 && t0 && t1 && t0 !== t1 && shows(...at(i - 1), ...a) && shows(...b, ...at(i + 2))) jogs++; }
  }
  const cells = { 1: [0, 0, 0], 2: [0, 0, 0] };
  for (let c = 0; c < N; c++) if (cls[c] && lab[c]) cells[lab[c]][cls[c]]++;
  world.verges = verges;
  const a = (n) => Math.round(n * C * C);
  const res = { raised: { paving: a(cells[1][PV]), lawn: a(cells[1][LW]), pieces }, ground: { paving: a(cells[2][PV]), lawn: a(cells[2][LW]), pieces: ground }, kinds, furniture: stats };
  log(`[mini] 沿街不留裸地 (vergeFill)：人行道后 铺面 ${res.raised.paving} m²、草地 ${res.raised.lawn} m²（${pieces[0]} + ${pieces[1]} 块）；巷边 铺地 ${res.ground.paving} m²、草地 ${res.ground.lawn} m²（${ground.paving} + ${ground.lawn} 块）；种树 ${JSON.stringify(kinds)}；设施 ${stats.pads} 处 ${JSON.stringify(stats.kinds)}；连片 ${stats0.raised ?? 0} 片抬到人行道、${stats0.lowered ?? 0} 片落在地面、${stats0.sunk ?? 0} 片因有台边降下，台边剩 ${JSON.stringify(stats0.rimBy)} m（≥2 m 的 ${stats0.rimSpots.filter((v) => v[1] >= 2).length} 处）；街上看不见不铺 ${Math.round(stats0Hidden * C * C)} m²；墙边窄缝补铺 ${stats0.gaps ?? 0} m²，抬高铺面落到光地的台边（≥2 m 的 10 m 格）${stats0.rims2Before} → ${stats0.rims2After}`);
  res.rimSpots = stats0.rimSpots;
  res.jogs = jogs; res.ramps = { pavement: fp?.ramps.length ?? 0, verge: rampVerges.length, asphaltCorners: ground.asphalt ?? 0 };
  log(`[mini] 沿街不留裸地：人行道端头坡道 ${res.ramps.pavement} 处（后面跟着斜下的铺面 ${res.ramps.verge} 处，巷口铺巷子沥青 ${res.ramps.asphaltCorners} 块）；轮廓里 ≤1 m 的直角小折 ${jogs} 处`);
  // (For the report: what the ground is within 4 m of each point asked about, by cells.)
  // (An ascii map 24 m round each point asked about, a character a metre: f fill, o out, h hidden, w water, # wall or
  // house, s site, p pavement, l lane, t taken, r reached not kept, . bare unreached.)
  const charOf = (c) => { const v = m[c]; return cls[c] ? (lab[c] === 1 ? 'F' : 'f') : v & OUT ? 'o' : hiddenAt?.[c] ? 'h' : v & WATER ? 'w' : v & (BARRIER | BLD) ? '#' : v & SITE ? 's' : v & PAVE && !(v & TAKEN) ? 'p' : lane[c] ? 'l' : v & TAKEN ? 't' : dS[c] < INF ? 'r' : '.'; };
  if (probe) res.ascii = probe.map(([x, y]) => { const rows = []; for (let yy = y + 12; yy >= y - 12; yy -= 1) { let row = ''; for (let xx = x - 12; xx <= x + 12; xx += 1) { const c = cellOf(xx, yy); row += c < 0 ? ' ' : charOf(c); } rows.push(row); } return rows.join('\n'); });
  if (probe) res.probe = probe.map(([x, y]) => {
    const t = {};
    for (let dy = -4; dy <= 4; dy += C) for (let dx = -4; dx <= 4; dx += C) {
      if (dx * dx + dy * dy > 16) continue;
      const c = cellOf(x + dx, y + dy); if (c < 0) continue;
      const v = m[c];
      const k = cls[c] ? 'fill' : v & OUT ? 'out' : hiddenAt[c] ? 'hidden' : v & WATER ? 'water' : v & (BARRIER | BLD) ? 'wall' : v & SITE ? 'site' : v & PAVE && !(v & TAKEN) ? 'pave' : lane[c] ? 'lane' : v & TAKEN ? 'taken' : dS[c] < INF ? 'reached-not-kept' : 'bare-unreached';
      t[k] = (t[k] ?? 0) + 1;
    }
    return t;
  });
  return res;
}

/** A ring as written (types.ts VergeRaw): its first point in decimetres, then each next one's step from the last, in decimetres. */
function pack(p) {
  const out = [];
  let px = 0, py = 0;
  for (let i = 0; i < p.length; i += 2) { const x = Math.round(p[i] * 10), y = Math.round(p[i + 1] * 10); out.push(x - px, y - py); px = x; py = y; }
  return out;
}
function unpackDm(q) { const o = []; let x = 0, y = 0; for (let i = 0; i < q.length; i += 2) { x += q[i]; y += q[i + 1]; o.push(x / 10, y / 10); } return o; }
function area(p) { let s = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) s += p[j] * p[i + 1] - p[i] * p[j + 1]; return s / 2; }
function inFlat(x, y, p) { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; }

/** A closed ring, flat, with its square S-steps of 1 m or less taken out (see trace). */
function dejog(flat, ok) {
  let p = [];
  for (let i = 0; i + 1 < flat.length; i += 2) p.push([flat[i], flat[i + 1]]);
  const turn = (a, o, b) => { const ux = o[0] - a[0], uy = o[1] - a[1], vx = b[0] - o[0], vy = b[1] - o[1]; return Math.abs(ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1) < 0.2 ? Math.sign(ux * vy - uy * vx) : 0; };
  const clear = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 0.25)); for (let k = 1; k < n; k++) if (!ok(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)) return false; return true; };
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (let i = 0; p.length >= 6 && i < p.length; i++) {
      const n = p.length, at = (k) => p[((k % n) + n) % n];
      const a = at(i), b = at(i + 1), t0 = turn(at(i - 1), a, b), t1 = turn(a, b, at(i + 2));
      if (!(Math.hypot(b[0] - a[0], b[1] - a[1]) <= 1.01 && t0 && t1 && t0 !== t1)) continue;
      const ia = ((i % n) + n) % n, ib = (ia + 1) % n;
      if (clear(at(i - 1), at(i + 2))) { const rm = [ia, ib].sort((x, y) => y - x); for (const r of rm) p.splice(r, 1); }
      else { const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; p[ia] = m; p.splice(ib, 1); }
      changed = true;
    }
    if (!changed) break;
  }
  return p.flat();
}

/** Whether a closed ring, flat [x, y, …], crosses itself. */
function selfCrosses(flat) {
  const pts = [];
  for (let i = 0; i + 1 < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
  const n = pts.length;
  if (n < 4) return false;
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  // (A grid of 4 m boxes over the segments, so a long ring is not n².)
  const box = new Map();
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    for (let gx = Math.floor(Math.min(a[0], b[0]) / 4); gx <= Math.floor(Math.max(a[0], b[0]) / 4); gx++) for (let gy = Math.floor(Math.min(a[1], b[1]) / 4); gy <= Math.floor(Math.max(a[1], b[1]) / 4); gy++) { const k = gx + ',' + gy; if (!box.has(k)) box.set(k, []); box.get(k).push(i); }
  }
  for (const list of box.values()) for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
    const i = list[x], j = list[y];
    if (Math.abs(i - j) < 2 || Math.abs(i - j) === n - 1) continue;
    const a = pts[i], b = pts[(i + 1) % n], c = pts[j], d = pts[(j + 1) % n];
    if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return true;
  }
  return false;
}

/** A closed ring of [x, y] points simplified (Douglas–Peucker, tol m), flat. Corner points of the staircase kept where they turn the outline. */
function simplify(pts, tol, ok = null, seam = null) {
  // Drop collinear points first.
  const q = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[(i - 1 + pts.length) % pts.length], o = pts[i], c = pts[(i + 1) % pts.length];
    if ((o[0] - a[0]) * (c[1] - o[1]) - (o[1] - a[1]) * (c[0] - o[0]) !== 0) q.push(o);
  }
  if (q.length < 4) return q.flat();
  // Split at the point furthest from the first, simplify both halves.
  let far = 0, fd = -1;
  for (let i = 1; i < q.length; i++) { const d = Math.hypot(q[i][0] - q[0][0], q[i][1] - q[0][1]); if (d > fd) { fd = d; far = i; } }
  const dp = (a, b, keep) => {
    let best = -1, bd = tol;
    const [ax, ay] = q[a], [bx, by] = q[b % q.length], L = Math.hypot(bx - ax, by - ay) || 1;
    let far2 = -1, fd2 = -1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((bx - ax) * (ay - q[i][1]) - (ax - q[i][0]) * (by - ay)) / L; if (d > bd) { bd = d; best = i; } if (d > fd2) { fd2 = d; far2 = i; } }
    // (A chord within tol that would cut across what it may not — water, a bridge, deep into a pavement or a road —
    // splits all the same, at its furthest point.)
    if (best < 0 && ok && far2 >= 0) {
      // (Which side the points cut off lie: half a metre that way from the chord, the seam test.)
      let side = 0;
      for (let i = a + 1; i < b; i++) side += (bx - ax) * (q[i][1] - ay) - (by - ay) * (q[i][0] - ax);
      const sx = side ? (-(by - ay) / L) * Math.sign(side) * 0.5 : 0, sy = side ? ((bx - ax) / L) * Math.sign(side) * 0.5 : 0;
      for (let t = 0.125; t < L; t += 0.25) {
        const x = ax + ((bx - ax) * t) / L, y = ay + ((by - ay) * t) / L;
        if (!ok(x, y) || (seam && side && seam(x, y, x + sx, y + sy))) { best = far2; break; }
      }
    }
    if (best < 0) return;
    dp(a, best, keep); keep.push(best); dp(best, b, keep);
  };
  const keep = [0];
  dp(0, far, keep); keep.push(far); dp(far, q.length, keep);
  keep.sort((a, b) => a - b);
  return keep.flatMap((i) => q[i]);
}
