// 丁1c (ISSUES B170, 用户 11-19): along the lanes and streets, the gaps between one house and the next closed with a
// whitewashed yard wall and, on the longer ones, a yard door, so that walking down a lane one sees walls, doors and
// houses, not the bare ground behind. Last of all, on the map as written (build-mini, after `const world`), and only
// adding: the walls go on the end of yardWalls (the old runs keep their numbers, so their doors, cement and graffiti
// stay as they were), their doors into yardGates; nothing else is moved.
//
// How (per lane side, every 0.5 m a ray from the pavement's back out to BAND m):
//   · each ray stops on a building, a 填空屋 or a wall (an anchor), or finds nothing (open), or crosses another
//     street, the water or ground that is not to be walled (blocked);
//   · a run of open rays with an anchor ray on both sides is a gap; its ends are found to a few cm (bisection);
//   · the wall runs on the deeper of the two front lines, from that house's corner along the lane until it meets the
//     other house's side (or a wall): both its ends rest on something by construction, or it is not put up;
//   · it is not put up where it would stand on a street or pavement, a path people walk, the water, a landmark's or
//     garden's or park's or campus's ground, a 现实表 row that is not a house, by a gate, in front of a door or shop,
//     across a tree, lamp, pole, fixture or parked car, along another wall, or where a car is parked behind it;
//   · last, the ground it closes off is flooded from the streets: a closed yard holding a shop front, a parked vehicle,
//     a fixture, a bus stop or a path gets its walls taken down again (a house door facing into it is fine: the wall
//     gets a door there).
// Doors: a wall over YARD_DOOR m gets one (two over 16 m), where a house behind faces the lane, else by the dice of
// where it stands (B134); some with a small tiled gate roof (门楼). The walls are cut into pieces under 6 m so that the
// game's own door (gardenWalls.ts addYardWalls, by run number) is not drawn on them.

import { BoxGrid, closestOnSegment, hash01, pointInRing, positionSeed } from './geometry.mjs';

/** How far past the pavement's back a lane's houses' fronts are looked for (m). */
export const BAND = 6;
/** Shortest gap walled (m): below it the houses count as touching. Longest: past it it's open ground, not a gap. */
export const MIN_GAP = 1, MAX_GAP = 30;
/** A wall this long or more gets a door; two from DOOR2. */
export const YARD_DOOR = 6, DOOR2 = 16;
/** Corner walls (丁1d): the fronts at least CORNER_MIN m apart in depth; the leg along the lane CORNER_SET m behind the shallower front. */
const CORNER_MIN = 0.5, CORNER_SET = 0.2;
/** world.finds kinds that are walls (streetFinds.ts): 围挡 0 1, 栏墙 5, 石栏 7, 矮墙 14, 铁丝网 17. */
const FIND_WALLS = new Set([0, 1, 5, 7, 14, 17]);
/** The game's own yard wall door (gardenWalls.ts YARD_DOOR_RUN): pieces are kept under it. */
const PIECE = 5.5;
/** Clearance from a tree, lamp, pole, fixture (m) and a parked car or two-wheeler's middle. */
const CLEAR = 0.5;
/** walkWidth (src/world/pavements.ts), copied: the pavement each side of a street. */
export function walkWidth(r) {
  if (r.nw) return 0;
  const s = r.s ?? (r.k === 4 ? null : r.k === 3 ? 4 : r.k);
  if (s === 0) return 3.4;
  if (s === 1) return 2.6;
  if (s === 2 && r.w >= 5.5) return 1.2;
  return 0;
}
/** A street's corridor half width: carriageway and pavements (a path: its own width). */
const corridor = (r) => r.w / 2 + walkWidth(r);
/** The lanes and streets walled: 小马路, 小巷, 老巷 (大马路 frontage is the tables' row houses; 步行街 and 石板路 are landmarks). */
const walled = (r) => r.k <= 2 && (r.s === 1 || r.s === 2 || r.s === 5) && !r.b && !r.bx && !r.u && !r.lf;

/** OSM's open ground and compounds (schools, hospitals, parks, pitches, car parks, squares, sites, temples, sights) as
 * flat rings on the compact map: closed ways and relations' outer rings (as 丁1b's infillRows had it). */
export function openGroundRings(elements, project) {
  const KIND = (t) => ['school', 'university', 'college', 'kindergarten', 'hospital', 'parking', 'place_of_worship'].includes(t.amenity)
    || ['pitch', 'stadium', 'sports_centre', 'track', 'playground', 'park', 'garden'].includes(t.leisure)
    || ['construction', 'brownfield', 'religious'].includes(t.landuse) || t.place === 'square'
    || (t.highway === 'pedestrian' && t.area === 'yes') || !!t.historic || t.tourism === 'attraction';
  const out = [];
  for (const el of elements) {
    // (A street, wall or river tagged as a sight is a line: filled as a ring it would blank a wedge.)
    if (!el.tags || !KIND(el.tags) || (el.tags.highway && el.tags.area !== 'yes') || el.tags.barrier || el.tags.waterway) continue;
    const rings = el.type === 'way' && el.geometry?.length > 3 ? [el.geometry] : el.type === 'relation' ? (el.members ?? []).filter((m) => m.role === 'outer' && m.geometry?.length > 3).map((m) => m.geometry) : [];
    for (const g of rings) {
      const a = g[0], z = g[g.length - 1];
      if (a.lat !== z.lat || a.lon !== z.lon) continue;
      out.push(g.flatMap((q) => project(q.lon, q.lat)).map((v) => Math.round(v * 10) / 10));
    }
  }
  return out;
}

/** Front codes of a building's edges (b.fr: [edge, code, ...]) and of a 填空屋's (2 bits an edge). */
const frontsOf = (b) => { const f = []; for (let i = 0; i + 1 < (b.fr ?? []).length; i += 2) f[b.fr[i]] = b.fr[i + 1]; return f; };
const boxRing = (cx, cy, a, hl, hw) => { const c = Math.cos(a), s = Math.sin(a), p = []; for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) p.push(cx + u * c - v * s, cy + u * s + v * c); return p; };

class Raster {
  constructor(b, cell) { this.x0 = b.minX - 5; this.y0 = b.minY - 5; this.c = cell; this.nx = Math.ceil((b.maxX - b.minX + 10) / cell); this.ny = Math.ceil((b.maxY - b.minY + 10) / cell); this.a = new Uint8Array(this.nx * this.ny); }
  idx(x, y) { const i = Math.floor((x - this.x0) / this.c), j = Math.floor((y - this.y0) / this.c); return i < 0 || j < 0 || i >= this.nx || j >= this.ny ? -1 : j * this.nx + i; }
  get(x, y) { const k = this.idx(x, y); return k < 0 ? 0 : this.a[k]; }
  /** Fill a flat ring (and holes) with v, the cells whose middle is inside, grown by `grow` m. */
  fill(p, v = 1, grow = 0, holes = []) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
    const c = this.c, rings = [p, ...holes];
    // (Scan lines, even-odd over the ring and its holes: the cells whose middle is inside.)
    for (let j = Math.max(0, Math.floor((y0 - this.y0) / c)); j <= Math.min(this.ny - 1, Math.floor((y1 - this.y0) / c)); j++) {
      const y = this.y0 + (j + 0.5) * c, xs = [];
      for (const q of rings) for (let i = 0, k = q.length - 2; i < q.length; k = i, i += 2) if ((q[i + 1] > y) !== (q[k + 1] > y)) xs.push(q[i] + ((q[k] - q[i]) * (y - q[i + 1])) / (q[k + 1] - q[i + 1]));
      xs.sort((a, b) => a - b);
      for (let m = 0; m + 1 < xs.length; m += 2) {
        const i0 = Math.max(0, Math.ceil((xs[m] - this.x0) / c - 0.5)), i1 = Math.min(this.nx - 1, Math.floor((xs[m + 1] - this.x0) / c - 0.5));
        for (let i = i0; i <= i1; i++) this.a[j * this.nx + i] = v;
      }
    }
    // (Grown: the outline stroked, a ring closed.)
    if (grow > 0) this.stroke([...p, p[0], p[1]], grow, v);
  }
  /** Stroke a flat polyline with half width r. */
  stroke(p, r, v = 1) {
    const c = this.c;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const [ax, ay, bx, by] = [p[k], p[k + 1], p[k + 2], p[k + 3]];
      for (let j = Math.max(0, Math.floor((Math.min(ay, by) - r - this.y0) / c)); j <= Math.min(this.ny - 1, Math.floor((Math.max(ay, by) + r - this.y0) / c)); j++) {
        const y = this.y0 + (j + 0.5) * c;
        for (let i = Math.max(0, Math.floor((Math.min(ax, bx) - r - this.x0) / c)); i <= Math.min(this.nx - 1, Math.floor((Math.max(ax, bx) + r - this.x0) / c)); i++) {
          const x = this.x0 + (i + 0.5) * c;
          if (closestOnSegment(x, y, ax, ay, bx, by)[2] <= r) this.a[j * this.nx + i] = v;
        }
      }
    }
  }
}
function inFlat(x, y, p) { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; }
function ringDist(x, y, p) { let d = Infinity; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) d = Math.min(d, closestOnSegment(x, y, p[j], p[j + 1], p[i], p[i + 1])[2]); return d; }

/**
 * The walls for `W` (the world object as written: roads, buildings, infill, water, walls, everything standing).
 * ctx: { landmarkAt?: (x, y) => any, keepOff?: flat rings not to be walled (the 现实表's open rows, OSM's parks, squares,
 * campuses, the landmark patches), inTown: (x, y) => bool }.
 * Returns { walls: [[ax, ay, bx, by, cement]...] (each a whole wall), gates: [x, y, ang, kind]..., stats }.
 */
export function laneWalls(W, ctx) {
  const stats = { gaps: 0, walls: 0, metres: 0, doors: 0, gateRoofs: 0, why: {} };
  let here = null;
  const no = (k) => { stats.why[k] = (stats.why[k] ?? 0) + 1; if (ctx.trace && here) ctx.trace.push([...here, k]); return null; };
  const inTown = ctx.inTown ?? (() => true);

  // ---- solids: every edge a ray may stop on, with its owner ----
  const edges = new BoxGrid(8);
  const owners = [];
  const addEdge = (ax, ay, bx, by, o, code = 0) => edges.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), { ax, ay, bx, by, o, code });
  /** Owners: { kind: 'b' | 'h' | 'w', ring?, fronts?, big? } */
  const solids = new BoxGrid(16);
  for (const b of W.buildings) {
    if (b.lf) continue;
    const o = { kind: 'b', ring: b.p, holes: b.hl ?? [], fronts: frontsOf(b), big: b.h >= 12 || b.s === 8 };
    owners.push(o);
    const n = b.p.length / 2;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; addEdge(b.p[i * 2], b.p[i * 2 + 1], b.p[j * 2], b.p[j * 2 + 1], o, o.fronts[i] ?? 0); }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < b.p.length; i += 2) { x0 = Math.min(x0, b.p[i]); x1 = Math.max(x1, b.p[i]); y0 = Math.min(y0, b.p[i + 1]); y1 = Math.max(y1, b.p[i + 1]); }
    solids.add(x0, y0, x1, y1, o);
  }
  const F = W.infill;
  for (let i = 0; i + 6 < F.length; i += 7) {
    const [cx, cy, a, hl, hw, , bits] = F.slice(i, i + 7);
    const p = boxRing(cx, cy, a, hl, hw), fr = [];
    for (let e = 0; e < 4; e++) fr[e] = (bits >> (e * 2)) & 3;
    const o = { kind: 'h', ring: p, holes: [], fronts: fr, big: false };
    owners.push(o);
    for (let e = 0; e < 4; e++) addEdge(p[e * 2], p[e * 2 + 1], p[((e + 1) % 4) * 2], p[((e + 1) % 4) * 2 + 1], o, fr[e]);
    solids.add(cx - hl - hw, cy - hl - hw, cx + hl + hw, cy + hl + hw, o);
  }
  const wallSegs = new BoxGrid(8);
  const addWall = (ax, ay, bx, by, kind) => { const o = { kind: 'w', wall: kind }; addEdge(ax, ay, bx, by, o); wallSegs.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), { ax, ay, bx, by, kind }); return o; };
  const Y = W.yardWalls ?? [];
  for (let i = 0; i + 3 < Y.length; i += 4) addWall(Y[i], Y[i + 1], Y[i + 2], Y[i + 3], 'yard');
  for (const g of W.gardenWalls ?? []) for (let i = 2; i < g.length; i += 2) addWall(g[i - 2], g[i - 1], g[i], g[i + 1], 'garden');
  const SW = W.streetWalls ?? [];
  for (let i = 0; i + 4 < SW.length; i += 5) addWall(SW[i], SW[i + 1], SW[i + 2], SW[i + 3], 'street');
  const CW = W.cityWalls ?? [];
  for (const w of CW) { const p = Array.isArray(w) ? w : w.p; if (Array.isArray(p)) for (let i = 2; i < p.length; i += 2) addWall(p[i - 2], p[i - 1], p[i], p[i + 1], 'city'); }

  /** The nearest edge a ray (ox, oy) + t (dx, dy), 0 < t <= maxT, meets. */
  const ray = (ox, oy, dx, dy, maxT) => {
    let best = null;
    const mx = ox + dx * maxT / 2, my = oy + dy * maxT / 2;
    for (const e of edges.near(mx, my, maxT / 2 + 0.1)) {
      // (A wall the flood took down again is not there: only the corner walls' pass, after it, meets such.)
      if (e.o.gone) continue;
      const ex = e.bx - e.ax, ey = e.by - e.ay, den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-9) continue;
      const wx = e.ax - ox, wy = e.ay - oy, t = (wx * ey - wy * ex) / den, s = (wx * dy - wy * dx) / den;
      if (t > 1e-6 && t <= maxT && s >= -1e-6 && s <= 1 + 1e-6 && (!best || t < best.t)) best = { t, o: e.o, x: ox + dx * t, y: oy + dy * t, e };
    }
    return best;
  };
  /** Inside a building or 填空屋 by `inset` m or more. */
  const inSolid = (x, y, inset) => {
    for (const o of solids.near(x, y, 0)) if (inFlat(x, y, o.ring) && !o.holes.some((h) => inFlat(x, y, h)) && ringDist(x, y, o.ring) >= inset) return o;
    return null;
  };

  // ---- streets and paths: corridors ----
  const roadSegs = new BoxGrid(16);
  W.roads.forEach((r, ri) => {
    const half = r.k === 4 ? r.w / 2 + 0.3 : corridor(r);
    for (let i = 2; i < r.p.length; i += 2) { const s = { ax: r.p[i - 2], ay: r.p[i - 1], bx: r.p[i], by: r.p[i + 1], half, ri, foot: r.k >= 3 }; roadSegs.add(Math.min(s.ax, s.bx) - half, Math.min(s.ay, s.by) - half, Math.max(s.ax, s.bx) + half, Math.max(s.ay, s.by) + half, s); }
  });
  /** Another street's (not `ri`'s) corridor at (x, y), by `pad` m; or any's when ri is -1. */
  const onRoad = (x, y, ri, pad = 0) => { for (const s of roadSegs.near(x, y, 0)) if (s.ri !== ri && closestOnSegment(x, y, s.ax, s.ay, s.bx, s.by)[2] < s.half + pad) return s; return null; };
  const crossesRoad = (ax, ay, bx, by) => {
    for (const s of roadSegs.near((ax + bx) / 2, (ay + by) / 2, Math.hypot(bx - ax, by - ay) / 2 + 1)) {
      const d = segSegDist(ax, ay, bx, by, s.ax, s.ay, s.bx, s.by);
      if (d < s.half + 0.2) return s;
    }
    return null;
  };

  // ---- ground not to be walled, 1 m raster ----
  const off = new Raster(W.bounds, 1);
  for (const w of W.water?.polys ?? []) off.fill(w.p, 1, 1.5, w.hl ?? []);
  for (const l of W.water?.lines ?? []) off.stroke(l.p, l.w / 2 + 1.5);
  for (const g of W.green ?? []) off.fill(g.p, 2, 0.5, g.hl ?? []);
  for (const p of W.plazas ?? []) off.fill(p.p, 2, 0.5);
  for (const g of W.gardenWalls ?? []) if (g.length >= 8 && g[0] === g.at(-2) && g[1] === g.at(-1)) off.fill(g, 2, 1);
  for (const w of CW) { const p = Array.isArray(w) ? w : w.p; if (Array.isArray(p)) off.stroke(p, 8, 2); }
  for (const r of ctx.keepOff ?? []) off.fill(r, 2, 0.5);
  // (The landmarks' ranges and the town's edge are slow to ask: asked once a metre cell, 0 not yet, 1 open, 2 not.)
  const lm = ctx.landmarkAt, memo = new Raster(W.bounds, 1);
  const offAt = (x, y) => {
    const o = off.get(x, y);
    if (o) return o;
    const k = memo.idx(x, y);
    if (k < 0) return 4;
    if (!memo.a[k]) { const cx = memo.x0 + (k % memo.nx + 0.5), cy = memo.y0 + (Math.floor(k / memo.nx) + 0.5); memo.a[k] = (lm && lm(cx, cy)) || !inTown(cx, cy) ? 2 : 1; }
    return memo.a[k] === 2 ? 3 : 0;
  };

  // ---- things standing: a wall keeps CLEAR off them ----
  const things = new BoxGrid(8);
  const thing = (x, y, r, what) => things.add(x - r, y - r, x + r, y + r, { x, y, r, what });
  const T = W.trees ?? [];
  for (let i = 0; i + 3 < T.length; i += 4) thing(T[i], T[i + 1], 0.35, '树');
  const LA = W.lamps ?? [];
  for (let i = 0; i + 2 < LA.length; i += 3) thing(LA[i], LA[i + 1], 0.3, '路灯');
  const LN = W.lanterns ?? [];
  for (let i = 0; i + 2 < LN.length; i += 3) thing(LN[i], LN[i + 1], 0.3, '灯');
  const PO = W.poles ?? [];
  for (let i = 0; i + 3 < PO.length; i += 4) thing(PO[i], PO[i + 1], 0.3, '电线杆');
  const A = W.amenities ?? [];
  for (let i = 0; i + 4 < A.length; i += 5) thing(A[i], A[i + 1], A[i + 3] >= 29 && A[i + 3] <= 30 ? A[i + 4] / 20 : 0.7, '设施');
  const V = W.vehicles ?? [];
  for (let i = 0; i + 4 < V.length; i += 5) thing(V[i], V[i + 1], V[i + 3] === 1 || V[i + 3] === 3 ? 0.9 : 2.4, V[i + 3] === 1 || V[i + 3] === 3 ? '两轮车' : '车');
  const BS = W.busStops ?? [];
  for (let i = 0; i + 5 < BS.length; i += 6) thing(BS[i], BS[i + 1], 3, '站牌');
  const EG = W.estateGates ?? [];
  for (let i = 0; i + 5 < EG.length; i += 6) thing(EG[i], EG[i + 1], EG[i + 3] / 2 + 3, '小区大门');
  const CG = W.compoundGates ?? [];
  for (let i = 0; i + 4 < CG.length; i += 5) thing(CG[i], CG[i + 1], CG[i + 3] / 2 + 4, '大门');
  const SG = W.scenicGates ?? [];
  for (let i = 0; i + 6 < SG.length; i += 7) thing(SG[i], SG[i + 1], 6, '景点门');
  const AR = W.archways ?? [];
  for (let i = 0; i + 4 < AR.length; i += 5) thing(AR[i], AR[i + 1], AR[i + 3] / 2 + 2, '牌坊');
  const DC = W.dutyCars ?? [];
  for (let i = 0; i + 3 < DC.length; i += 4) thing(DC[i], DC[i + 1], 3, '执勤车');
  for (const p of W.pois ?? []) thing(p.x, p.y, 2, '地点');
  for (const d of W.duty ?? []) if (d.f) thing((d.f[0] + d.f[2]) / 2, (d.f[1] + d.f[3]) / 2, Math.hypot(d.f[2] - d.f[0], d.f[3] - d.f[1]) / 2 + 6, '医院派出所');
  const segThings = (list, stride, label) => { for (let i = 0; i + stride - 1 < list.length; i += stride) { const [ax, ay, bx, by] = list.slice(i, i + 4); const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5)); for (let k = 0; k <= n; k++) thing(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, 0.3, label); } };
  segThings(W.finds ?? [], 7, '扫街补的');
  segThings(W.sites ?? [], 7, '工地');
  const thingOn = (ax, ay, bx, by) => {
    for (const t of things.near((ax + bx) / 2, (ay + by) / 2, Math.hypot(bx - ax, by - ay) / 2 + 4)) if (closestOnSegment(t.x, t.y, ax, ay, bx, by)[2] < t.r + CLEAR) return t;
    return null;
  };

  // ---- the walls, lane side by lane side ----
  const walls = [];
  const newWall = (ax, ay, bx, by) => addWall(ax, ay, bx, by, 'new');
  /** The gaps the wall from the deeper corner couldn't close (接不上): the corner walls' pass takes them up (丁1d). */
  const stuck = [];
  const order = W.roads.map((r, ri) => ri).filter((ri) => walled(W.roads[ri]));
  for (const ri of order) {
    const r = W.roads[ri], p = r.p, e0 = corridor(r) + 0.1;
    for (const side of [1, -1]) {
      // Stations: every 0.5 m, with the way's direction and the side's normal.
      const st = [];
      for (let i = 2; i < p.length; i += 2) {
        const ax = p[i - 2], ay = p[i - 1], bx = p[i], by = p[i + 1], L = Math.hypot(bx - ax, by - ay);
        if (L < 0.05) continue;
        const tx = (bx - ax) / L, ty = (by - ay) / L, nx = -ty * side, ny = tx * side;
        if (st.length && i > 2) {
          // (A bend over 30°: the rays fan out or cross; break the run there.)
          const q = st.at(-1);
          if (q.tx * tx + q.ty * ty < Math.cos(Math.PI / 6)) st.push({ brk: true });
        }
        for (let s = 0.25; s < L; s += 0.5) st.push({ x: ax + tx * s, y: ay + ty * s, tx, ty, nx, ny });
      }
      const look = (q) => {
        if (q.brk) return { c: 'block' };
        const ox = q.x + q.nx * e0, oy = q.y + q.ny * e0;
        if (!inTown(ox, oy)) return { c: 'block' };
        const h = ray(q.x + q.nx * (e0 - 0.6), q.y + q.ny * (e0 - 0.6), q.nx, q.ny, BAND + 0.6);
        const reach = h ? h.t : BAND + 0.6;
        // (What lies between the pavement's back and the house: another street, water, ground not to be walled.)
        for (let t = 0.6; t <= reach; t += 0.5) {
          const x = q.x + q.nx * (e0 - 0.6 + t), y = q.y + q.ny * (e0 - 0.6 + t);
          if (onRoad(x, y, ri, 0)) return { c: 'block' };
          if (offAt(x, y)) return { c: 'block' };
        }
        if (!h) return { c: 'open' };
        if (h.o.kind === 'w' && h.o.wall === 'city') return { c: 'block' };
        return { c: 'hit', h, d: h.t - 0.6 };
      };
      for (const q of st) q.l = look(q);
      // Gaps: open runs with a hit on both sides.
      for (let i = 1; i < st.length - 1; i++) {
        if (st[i].l.c !== 'open' || st[i - 1].l.c !== 'hit') continue;
        let j = i;
        while (j < st.length && st[j].l.c === 'open') j++;
        if (j >= st.length || st[j].l.c !== 'hit') { i = j; continue; }
        stats.gaps++;
        const w = gapWall(st[i - 1], st[i], st[j - 1], st[j], r, ri);
        i = j - 1;
        if (!w) continue;
        walls.push(w);
        w.o = newWall(w.ax, w.ay, w.bx, w.by);
      }
    }
  }

  /** The end of a gap between a hit station h and the open one o next to it, to a few cm: { x, y, d, o, q }. */
  function gapEnd(h, o) {
    let lo = 0, hi = 1, best = { ...h.l.h, d: h.l.d };
    for (let k = 0; k < 7; k++) {
      const f = (lo + hi) / 2, x = h.x + (o.x - h.x) * f, y = h.y + (o.y - h.y) * f;
      const nx = h.nx, ny = h.ny, e0 = 0;
      const hit = ray(x + nx * (h.e0 - 0.6), y + ny * (h.e0 - 0.6), nx, ny, BAND + 0.6);
      if (hit && hit.o === h.l.h.o) { lo = f; best = { ...hit, d: hit.t - 0.6 }; } else hi = f;
      void e0;
    }
    return best;
  }

  function gapWall(hA, oA, oB, hB, r, ri) {
    const e0 = corridor(r) + 0.1;
    hA.e0 = e0; hB.e0 = e0;
    const A = gapEnd(hA, oA), B = gapEnd(hB, oB);
    here = [(A.x + B.x) / 2, (A.y + B.y) / 2];
    const span = Math.hypot(B.x - A.x, B.y - A.y);
    if (span < MIN_GAP) return no('挨着');
    if (span > MAX_GAP) return no('太长');
    // (A big building set back from the lane has its forecourt there, not a yard: user 10-08, 1b's 27 rows.)
    if ((A.o.big && A.d > 3) || (B.o.big && B.d > 3)) return no('退后大楼旁');
    // The deeper front: the wall starts at its corner and runs along the lane to the other's side.
    const [D, S] = A.d >= B.d ? [A, B] : [B, A];
    let ux = hB.x - hA.x, uy = hB.y - hA.y;
    const uL = Math.hypot(ux, uy);
    ux /= uL; uy /= uL;
    if (D === B) { ux = -ux; uy = -uy; }
    const back = ray(D.x + ux * 0.02, D.y + uy * 0.02, ux, uy, span + 3);
    // (丁1d: kept for the corner walls' pass, after this one and its flood, so these walls come out as they did.)
    if (!back || (back.o.kind === 'w' && back.o.wall === 'city')) { stuck.push({ hA, hB, D, S, ux, uy, span, r, ri }); return no('接不上'); }
    const ax = D.x, ay = D.y, bx = back.x, by = back.y, L = Math.hypot(bx - ax, by - ay);
    if (L < MIN_GAP) return no('挨着');
    const why = lineWhy(ax, ay, bx, by, L, back);
    if (why) return no(why);
    const nx = hA.nx, ny = hA.ny;
    const bh = behindWhy(ax, ay, bx, by, L, nx, ny);
    if (bh.why) return no(bh.why);
    return finish(ax, ay, bx, by, L, bh.facing, nx, ny, r, ri, stats);
  }

  /**
   * What keeps a wall from standing on the line a→b (L long), in the order gapWall has always asked it; null if nothing.
   * `back`: the edge its far end rests on (a door or shop in that side: 贴门), or null.
   */
  function lineWhy(ax, ay, bx, by, L, back) {
    // (Not onto a side with a door or a shop in it, 0.3 m in from its corners: the wall would stand at the door, 1b's 贴门.)
    if (back && back.e.code) { const e = back.e, eL = Math.hypot(e.bx - e.ax, e.by - e.ay), s = ((bx - e.ax) * (e.bx - e.ax) + (by - e.ay) * (e.by - e.ay)) / eL; if (s > 0.3 && s < eL - 0.3) return '贴门'; }
    // Checks along it, its ends 0.15 m left out.
    const n = Math.max(2, Math.ceil(L / 0.25));
    for (let k = 0; k <= n; k++) {
      const f = k / n, x = ax + (bx - ax) * f, y = ay + (by - ay) * f, end = Math.min(f, 1 - f) * L < 0.15;
      if (!end && inSolid(x, y, 0.05)) return '穿楼';
      if (offAt(x, y)) return '不封的地';
    }
    if (crossesRoad(ax, ay, bx, by)) return '压路';
    // Not within 1.2 m in front of a door or shop front (as invariants.mjs 院墙挡门 measures it).
    for (let k = 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n;
      for (const e of edges.near(x, y, 1.3)) {
        if (!e.code) continue;
        const eL = Math.hypot(e.bx - e.ax, e.by - e.ay);
        if (eL < 0.8) continue;
        const ex = (e.bx - e.ax) / eL, ey = (e.by - e.ay) / eL, u = (x - e.ax) * ex + (y - e.ay) * ey, v = (x - e.ax) * ey - (y - e.ay) * ex;
        if (u > 0.2 && u < eL - 0.2 && v > -0.15 && v <= 1.3) return '挡门';
      }
    }
    // Along or across another wall (as invariants.mjs 院墙叠墙: parallel within 0.3 m over 0.3 m, or crossing it).
    {
      const ux = (bx - ax) / L, uy = (by - ay) / L;
      for (const o of wallSegs.near((ax + bx) / 2, (ay + by) / 2, L / 2 + 1)) {
        const oL = Math.hypot(o.bx - o.ax, o.by - o.ay);
        if (oL < 0.05) continue;
        const ox = (o.bx - o.ax) / oL, oy = (o.by - o.ay) / oL;
        const s0 = (o.ax - ax) * ux + (o.ay - ay) * uy, s1 = (o.bx - ax) * ux + (o.by - ay) * uy;
        const lap = Math.min(L, Math.max(s0, s1)) - Math.max(0, Math.min(s0, s1));
        const across = Math.max(Math.abs((o.ax - ax) * uy - (o.ay - ay) * ux), Math.abs((o.bx - ax) * uy - (o.by - ay) * ux));
        if (Math.abs(ox * ux + oy * uy) > 0.9 && across < 0.5 && lap > 0.1) return '叠墙';
        const sd = (x, y, px, py, dx, dy) => (x - px) * dy - (y - py) * dx;
        const a1 = sd(o.ax, o.ay, ax, ay, ux, uy), a2 = sd(o.bx, o.by, ax, ay, ux, uy), b1 = sd(ax, ay, o.ax, o.ay, ox, oy), b2 = sd(bx, by, o.ax, o.ay, ox, oy);
        if (a1 * a2 < 0 && b1 * b2 < 0 && Math.min(Math.abs(a1), Math.abs(a2), Math.abs(b1), Math.abs(b2)) > 0.05) return '叠墙';
      }
    }
    const t = thingOn(ax, ay, bx, by);
    if (t) return `挡${t.what}`;
    return null;
  }

  /**
   * Behind the wall a→b (to 8 m, away from the lane, n): the water, a parked car (a drive), a shop facing the lane: { why };
   * else { facing: where house doors behind face the lane (along it), to put the yard door in front of }.
   */
  function behindWhy(ax, ay, bx, by, L, nx, ny) {
    const facing = [];
    for (const o of solids.near((ax + bx) / 2 + nx * 4, (ay + by) / 2 + ny * 4, L / 2 + 5)) {
      const R = o.ring, m = R.length / 2;
      for (let i = 0; i < m; i++) {
        const code = o.fronts[i];
        if (!code) continue;
        const px = R[i * 2], py = R[i * 2 + 1], qx = R[((i + 1) % m) * 2], qy = R[((i + 1) % m) * 2 + 1], eL = Math.hypot(qx - px, qy - py);
        if (eL < 0.5) continue;
        // (Its outward normal toward the lane: the ring is counter-clockwise, outward is to the right of p→q.)
        const onx = (qy - py) / eL, ony = -(qx - px) / eL;
        if (onx * nx + ony * ny > -0.7) continue;
        const mx = (px + qx) / 2, my = (py + qy) / 2;
        const along = ((mx - ax) * (bx - ax) + (my - ay) * (by - ay)) / L;
        const depth = (mx - ax) * nx + (my - ay) * ny;
        if (along < -0.3 || along > L + 0.3 || depth < 0.2 || depth > 8) continue;
        if (code === 2) return { why: '挡店面' };
        facing.push(Math.max(1.2, Math.min(L - 1.2, along)));
      }
    }
    for (let d = 1; d <= 8; d += 1) for (let f = 0.1; f < 1; f += 0.2) {
      const x = ax + (bx - ax) * f + nx * d, y = ay + (by - ay) * f + ny * d;
      if (off.get(x, y) === 1) return { why: '河边' };
    }
    for (const tt of things.near((ax + bx) / 2 + nx * 5, (ay + by) / 2 + ny * 5, L / 2 + 6)) {
      if (tt.what !== '车') continue;
      const along = ((tt.x - ax) * (bx - ax) + (tt.y - ay) * (by - ay)) / L, depth = (tt.x - ax) * nx + (tt.y - ay) * ny;
      if (along > -1 && along < L + 1 && depth > 0 && depth < 10) return { why: '后面停车' };
    }
    return { facing };
  }

  /** A wall that stands: its doors (where a house behind faces the lane, else by the dice of where it stands, B134), roofs and render. */
  function finish(ax, ay, bx, by, L, facing, nx, ny, r, ri, st) {
    const seed = positionSeed([ax, ay, bx, by]);
    const doors = [];
    if (L >= YARD_DOOR) {
      const want = L >= DOOR2 ? 2 : 1;
      for (const u of facing.sort((a, b) => a - b)) if (doors.length < want && doors.every((v) => Math.abs(v - u) > 3)) doors.push(u);
      for (let k = 0; doors.length < want && k < 4; k++) {
        const u = want === 1 ? L * (0.3 + 0.4 * hash01(seed * 7 + k)) : L * ((doors.length ? 0.62 : 0.15) + 0.23 * hash01(seed * 7 + k));
        if (doors.every((v) => Math.abs(v - u) > 3)) doors.push(u);
      }
    } else if (facing.length && L >= 2.4) doors.push(Math.max(1.2, Math.min(L - 1.2, facing[0])));
    st.walls++;
    st.metres += L;
    const roof = doors.map((u, k) => hash01(seed * 13 + k + 1) < 0.3);
    st.doors += doors.length;
    st.gateRoofs += roof.filter(Boolean).length;
    // (Cement render, not whitewash, as the old yard walls have it: one in five on the lanes, one in fifteen on the streets.)
    const bare = (r.s === 2 || r.s === 5 ? 0.2 : 0.07) > hash01(seed * 3 + 5);
    return { ax, ay, bx, by, L, doors, roof, bare, nx, ny, ri, at: [ax, ay, bx, by] };
  }

  // ---- the ground they close: flooded from the streets before and after ----
  const R = new Raster(W.bounds, 0.5);
  const paintBase = (ras) => {
    for (const o of owners) ras.fill(o.ring, 1, 0.2, o.holes);
    for (let i = 0; i + 3 < Y.length; i += 4) ras.stroke([Y[i], Y[i + 1], Y[i + 2], Y[i + 3]], 0.35);
    for (const g of W.gardenWalls ?? []) ras.stroke(g, 0.35);
    for (let i = 0; i + 4 < SW.length; i += 5) ras.stroke([SW[i], SW[i + 1], SW[i + 2], SW[i + 3]], 0.35);
    for (const w of CW) { const p = Array.isArray(w) ? w : w.p; if (Array.isArray(p)) ras.stroke(p, 1); }
  };
  paintBase(R);
  const seeds = [];
  for (const r of W.roads) for (let i = 0; i < r.p.length; i += 2) { const k = R.idx(r.p[i], r.p[i + 1]); if (k >= 0) seeds.push(k); }
  const flood = (blocked) => {
    const seen = new Uint8Array(blocked.length), q = new Int32Array(blocked.length);
    let h = 0, t = 0;
    for (const k of seeds) if (!blocked[k] && !seen[k]) { seen[k] = 1; q[t++] = k; }
    const nx = R.nx;
    while (h < t) {
      const k = q[h++], i = k % nx;
      for (const m of [k - 1, k + 1, k - nx, k + nx]) {
        if (m < 0 || m >= blocked.length || seen[m] || blocked[m]) continue;
        if ((m === k - 1 && i === 0) || (m === k + 1 && i === nx - 1)) continue;
        seen[m] = 1; q[t++] = m;
      }
    }
    return seen;
  };
  const before = flood(R.a);
  // What must stay reachable: shop fronts (0.6 m out), parked vehicles, fixtures, bus stops, places, paths.
  const needs = [];
  for (const o of owners) {
    const P = o.ring, m = P.length / 2;
    for (let i = 0; i < m; i++) {
      if (o.fronts[i] !== 2) continue;
      const px = P[i * 2], py = P[i * 2 + 1], qx = P[((i + 1) % m) * 2], qy = P[((i + 1) % m) * 2 + 1], eL = Math.hypot(qx - px, qy - py);
      if (eL < 0.5) continue;
      needs.push([(px + qx) / 2 + ((qy - py) / eL) * 0.6, (py + qy) / 2 - ((qx - px) / eL) * 0.6, '店面']);
    }
  }
  for (let i = 0; i + 4 < V.length; i += 5) needs.push([V[i], V[i + 1], '停着的车']);
  for (let i = 0; i + 4 < A.length; i += 5) needs.push([A[i], A[i + 1], '设施']);
  for (let i = 0; i + 5 < BS.length; i += 6) needs.push([BS[i], BS[i + 1], '站牌']);
  for (const p of W.pois ?? []) needs.push([p.x, p.y, '地点']);
  for (const r of W.roads) if (r.k >= 3) for (let i = 0; i < r.p.length; i += 2) needs.push([r.p[i], r.p[i + 1], '步道']);
  const needAt = needs.map(([x, y, w]) => ({ k: R.idx(x, y), w })).filter((q) => q.k >= 0 && before[q.k]);
  let dropped = 0;
  for (let round = 0; round < 6; round++) {
    const S = new Raster(W.bounds, 0.5);
    S.a.set(R.a);
    for (const w of walls) if (!w.gone) S.stroke(w.at, 0.35);
    const after = flood(S.a);
    const bad = needAt.filter((q) => !after[q.k] && !S.a[q.k]);
    if (!bad.length) break;
    // The closed pieces with something in them: the new walls along their edge come down.
    const comp = new Int32Array(S.a.length).fill(-1);
    const nx = S.nx;
    let gone = 0;
    for (const q of bad) {
      if (comp[q.k] >= 0) continue;
      const stack = [q.k];
      comp[q.k] = q.k;
      const cells = [];
      while (stack.length) {
        const k = stack.pop();
        cells.push(k);
        for (const m of [k - 1, k + 1, k - nx, k + nx]) if (m >= 0 && m < S.a.length && comp[m] < 0 && !S.a[m] && !after[m]) { comp[m] = q.k; stack.push(m); }
      }
      const set = new Set(cells);
      for (const w of walls) {
        if (w.gone) continue;
        const n = Math.max(2, Math.ceil(w.L / 0.5));
        let near = false;
        for (let k = 0; k <= n && !near; k++) {
          const x = w.ax + ((w.bx - w.ax) * k) / n, y = w.ay + ((w.by - w.ay) * k) / n;
          for (const [dx, dy] of [[0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]]) if (set.has(S.idx(x + dx, y + dy))) { near = true; break; }
        }
        if (near) { w.gone = q.w; gone++; }
      }
    }
    dropped += gone;
    if (!gone) break;
  }
  const kept = walls.filter((w) => !w.gone);
  for (const w of walls) if (w.gone) no(`围住${w.gone}`);
  stats.walls = kept.length;
  stats.metres = Math.round(kept.reduce((s, w) => s + w.L, 0));
  stats.doors = kept.reduce((s, w) => s + w.doors.length, 0);
  stats.gateRoofs = kept.reduce((s, w) => s + w.roof.filter(Boolean).length, 0);
  stats.dropped = dropped;

  // ---- 丁1d: corner walls (L) where the two fronts don't line up, after the walls above are settled ----
  // The wall from the deeper house's corner along the lane met nothing (接不上: the shallower house ends before the deeper
  // front line). An L instead: along the lane on the shallower front line (CORNER_SET behind it), from the shallower house's
  // side to the point before the deeper house's corner, then back from there to that corner. Both ends rest on the houses,
  // the bend on itself; the same checks as any wall, each leg; a closed yard holding something takes the L down again.
  const cs = { gaps: stuck.length, finds: 0, walls: 0, metres: 0, doors: 0, gateRoofs: 0, dropped: 0, why: {} };
  for (const w of walls) if (w.gone && w.o) w.o.gone = true;
  // (丁2 ③: the sweep's walls on the streets, 矮墙、院墙、园墙、围挡 among world.finds, are walls the corners mustn't
  // double or cross either. Only now, so the walls above come out as 丁1c had them.)
  const FD = W.finds ?? [];
  for (let i = 0; i + 6 < FD.length; i += 7) if (FIND_WALLS.has(FD[i + 4])) { addWall(FD[i], FD[i + 1], FD[i + 2], FD[i + 3], 'find'); cs.finds++; }
  const no2 = (k) => { cs.why[k] = (cs.why[k] ?? 0) + 1; if (ctx.trace && here) ctx.trace.push([...here, `拐角${k}`]); return null; };
  const corners = [];
  for (const g of stuck) {
    const { hA, D, S, ux, uy, span, r, ri } = g, nx = hA.nx, ny = hA.ny;
    here = [(D.x + S.x) / 2, (D.y + S.y) / 2];
    const dd = D.d - S.d;
    if (dd < CORNER_MIN) { no2('太浅'); continue; }
    if (D.o.big && D.d > 3) { no2('退后大楼旁'); continue; }
    // P: before the deeper corner, on the shallower front line (CORNER_SET behind it).
    const px = D.x - nx * (dd - CORNER_SET), py = D.y - ny * (dd - CORNER_SET);
    const back = ray(px + ux * 0.02, py + uy * 0.02, ux, uy, span + 3);
    if (!back || (back.o.kind === 'w' && back.o.wall === 'city')) { no2('接不上'); continue; }
    const L1 = Math.hypot(back.x - px, back.y - py), L2 = dd - CORNER_SET;
    if (L1 < MIN_GAP) { no2('挨着'); continue; }
    const w1 = lineWhy(px, py, back.x, back.y, L1, back) ?? lineWhy(D.x, D.y, px, py, L2, null);
    if (w1) { no2(w1); continue; }
    const bh = behindWhy(px, py, back.x, back.y, L1, nx, ny);
    if (bh.why) { no2(bh.why); continue; }
    const along = finish(px, py, back.x, back.y, L1, bh.facing, nx, ny, r, ri, cs);
    // (The leg back to the corner: no door, rendered as the wall it turns from.)
    const leg = { ax: D.x, ay: D.y, bx: px, by: py, L: L2, doors: [], roof: [], bare: along.bare, nx, ny, ri, at: [D.x, D.y, px, py] };
    cs.metres += L2;
    along.leg = leg;
    along.o = newWall(along.ax, along.ay, along.bx, along.by);
    leg.o = newWall(leg.ax, leg.ay, leg.bx, leg.by);
    corners.push(along);
  }
  // Flooded as before, the walls above standing: an L closing off something comes down, both legs.
  {
    const S = new Raster(W.bounds, 0.5);
    for (let round = 0; round < 6; round++) {
      S.a.set(R.a);
      for (const w of kept) S.stroke(w.at, 0.35);
      for (const w of corners) if (!w.gone) { S.stroke(w.at, 0.35); S.stroke(w.leg.at, 0.35); }
      const after = flood(S.a);
      const bad = needAt.filter((q) => !after[q.k] && !S.a[q.k]);
      if (!bad.length) break;
      const comp = new Uint8Array(S.a.length), nx = S.nx;
      for (const q of bad) {
        if (comp[q.k]) continue;
        const stack = [q.k];
        comp[q.k] = 1;
        while (stack.length) { const k = stack.pop(); for (const m of [k - 1, k + 1, k - nx, k + nx]) if (m >= 0 && m < S.a.length && !comp[m] && !S.a[m] && !after[m]) { comp[m] = 1; stack.push(m); } }
      }
      let gone = 0;
      for (const w of corners) {
        if (w.gone) continue;
        let near = false;
        for (const seg of [w, w.leg]) {
          const n = Math.max(2, Math.ceil(seg.L / 0.5));
          for (let k = 0; k <= n && !near; k++) {
            const x = seg.ax + ((seg.bx - seg.ax) * k) / n, y = seg.ay + ((seg.by - seg.ay) * k) / n;
            for (const [dx, dy] of [[0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]]) { const m = S.idx(x + dx, y + dy); if (m >= 0 && comp[m]) { near = true; break; } }
          }
        }
        if (near) { w.gone = true; gone++; no2('围住东西'); }
      }
      cs.dropped += gone;
      if (!gone) break;
    }
  }
  const keptCorners = corners.filter((w) => !w.gone);
  for (const w of corners) if (w.gone) { w.o.gone = true; w.leg.o.gone = true; }
  cs.walls = keptCorners.length;
  cs.metres = Math.round(keptCorners.reduce((s, w) => s + w.L + w.leg.L, 0));
  cs.doors = keptCorners.reduce((s, w) => s + w.doors.length, 0);
  cs.gateRoofs = keptCorners.reduce((s, w) => s + w.roof.filter(Boolean).length, 0);
  stats.corner = cs;
  return { walls: kept, corners: keptCorners.flatMap((w) => [w, w.leg]), stats };
}

/**
 * The walls written out: each cut into pieces under the game's own door length, onto the end of yardWalls (and
 * yardCement for the cement ones); the doors into yardGates, [x, y, angle along the wall, kind (0 a door, 1 with a
 * gate roof)] each. Returns the first new run's number.
 */
export function writeLaneWalls(W, walls, r1 = (v) => Math.round(v * 10) / 10) {
  W.yardWalls ??= [];
  W.yardCement ??= [];
  W.yardGates ??= [];
  const from = W.yardWalls.length / 4;
  for (const w of walls) {
    const k = Math.max(1, Math.ceil(w.L / PIECE));
    for (let i = 0; i < k; i++) {
      if (w.bare) W.yardCement.push(W.yardWalls.length / 4);
      W.yardWalls.push(r1(w.ax + ((w.bx - w.ax) * i) / k), r1(w.ay + ((w.by - w.ay) * i) / k), r1(w.ax + ((w.bx - w.ax) * (i + 1)) / k), r1(w.ay + ((w.by - w.ay) * (i + 1)) / k));
    }
    const ang = Math.atan2(w.by - w.ay, w.bx - w.ax);
    w.doors.forEach((u, i) => W.yardGates.push(r1(w.ax + ((w.bx - w.ax) * u) / w.L), r1(w.ay + ((w.by - w.ay) * u) / w.L), Math.round(ang * 1000) / 1000, w.roof[i] ? 1 : 0));
  }
  return from;
}

function segSegDist(ax, ay, bx, by, cx, cy, dx, dy) {
  // (0 when they cross.)
  const o = (px, py, qx, qy, rx, ry) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  if (o(ax, ay, bx, by, cx, cy) * o(ax, ay, bx, by, dx, dy) < 0 && o(cx, cy, dx, dy, ax, ay) * o(cx, cy, dx, dy, bx, by) < 0) return 0;
  return Math.min(closestOnSegment(ax, ay, cx, cy, dx, dy)[2], closestOnSegment(bx, by, cx, cy, dx, dy)[2], closestOnSegment(cx, cy, ax, ay, bx, by)[2], closestOnSegment(dx, dy, ax, ay, bx, by)[2]);
}

export { inFlat, segSegDist };
void pointInRing;

// ---- 丙3 (ISSUES R91, 用户 11-24): the lanes paved on to the walls ----
// A lane too narrow for pavements (小巷 < 5.5 m or not walked beside) and an old lane (老巷) are drawn APRON past their
// edge, where the standard has the houses (docs/road-standard.md: 墙到墙); the compact map's houses and walls often stand
// further back, bare ground between. Each side of each such lane gets a strip from where the lane's own surface ends
// (apronInner) out to the house fronts and walls as they stand: an asphalt lane's asphalt keeps its width and a concrete
// band runs on from its edge to the walls; a brick lane's bricks and an old lane's setts run on to the walls (丁1d's look,
// which the blind look found right). Not the 0.5 m cells of 丁1d: per piece of the lane's line (between two of its
// vertices) one strip, its outer edge the actual distance to the wall every 0.25 m, a house corner found to 3 cm and
// stepped square there on the deeper side, then joined in straight lines no further out than the walls (simplified
// inward only). What a ray stops on: the houses and 填空屋, the yard, garden and temple walls and the street finds that
// stand as walls (FIND_WALLS: 围挡, 栏墙, 石栏, 矮墙, 铁丝网; 丁1d had left them out and paved behind them, 114 places);
// a wall on the lane's apron (from its edge to apronInner) is the lane already at the wall: not paved (本来到墙). Each
// strip is tested as written (rounded) the way invariants.mjs 巷边铺面压别的面 tests it, from the lane's edge to 0.25 m
// short of its reach; a piece crossed by a wall or a house, or lying on another street, path, water, green, square, ground
// not to be paved or another strip, is cut out.
// laneAprons: [road, side (1 left, -1 right of the line's direction), n, s1, r1, ..., sn, rn] each: n points of the
// outer edge, s m along the road's line (all within one piece of it), r m out from its middle (in the mitred ribbon's
// measure, as ground.ts offsets it). src/world/laneAprons.ts reads them.

/** src/world/surfaceLevels.ts APRON and ground.ts EDGE_BAND, copied. */
const APRON = 1.1, EDGE_BAND = 0.3;
/** Paved on to a house or wall no further than this past the lane's edge (m). */
export const PAVE_REACH = 6;
/** Kept clear beside a street with pavements past them (m): the pavement's corner into the lane. */
const PAVE_CORNER = 2.5;
/** The lanes paved to the walls: 小巷 too narrow for pavements (or with none) and 老巷, as walled above. */
export const paveTarget = (r) => walled(r) && (r.s === 5 || (r.s === 2 && (r.w < 5.5 || !!r.nw)));
/** Where a lane's own surface ends and the strip starts: a brick lane's bricks before its concrete band (the strip's
 * bricks run on over it to a band at the walls); an asphalt lane's concrete band and an old lane's setts at APRON. */
export const apronInner = (r) => r.w / 2 + (r.hb || r.hs ? APRON - EDGE_BAND : APRON);
/** Not paved where the wall is closer than this past the lane's edge (m): the lane is at the wall already. */
const AT_WALL = APRON + 0.2;
/** Station spacing along the lane (m). */
const STEP = 0.25;

/** Per-vertex offset vectors of a flat polyline, mitered as meshBuilder.ts ribbonEdges has them (l > 0 to the left). */
export function miters(p) {
  const n = p.length / 2, out = [];
  for (let i = 0; i < n; i++) {
    const x = p[i * 2], z = p[i * 2 + 1], pi = Math.max(i - 1, 0), ni = Math.min(i + 1, n - 1);
    let tx0 = x - p[pi * 2], tz0 = z - p[pi * 2 + 1], tx1 = p[ni * 2] - x, tz1 = p[ni * 2 + 1] - z;
    const l0 = Math.hypot(tx0, tz0) || 1, l1 = Math.hypot(tx1, tz1) || 1;
    tx0 /= l0; tz0 /= l0; tx1 /= l1; tz1 /= l1;
    if (i === 0) { tx0 = tx1; tz0 = tz1; }
    if (i === n - 1) { tx1 = tx0; tz1 = tz0; }
    let mx = tx0 + tx1, mz = tz0 + tz1;
    const ml = Math.hypot(mx, mz) || 1;
    mx /= ml; mz /= ml;
    const px = -mz, pz = mx, sc = 1 / Math.max(px * -tz1 + pz * tx1, 0.35);
    out.push(px * sc, pz * sc);
  }
  return out;
}

/** The point `l` (signed, + left) off segment i of p at fraction f along it, the offsets lerped between the vertices' miters. */
export function offsetAt(p, m, i, f, l) {
  const x = p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * f, y = p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * f;
  const mx = m[i * 2] + (m[i * 2 + 2] - m[i * 2]) * f, my = m[i * 2 + 1] + (m[i * 2 + 3] - m[i * 2 + 1]) * f;
  return [x + mx * l, y + my * l, mx, my];
}

/** A strip as written, decoded as src/world/laneAprons.ts decodes it: its segment and, per point, [f, r]. */
export function stripOf(W, a, mCache) {
  const r = W.roads[a.road], p = r.p;
  const cs = [0];
  for (let k = 0; k + 3 < p.length; k += 2) cs.push(cs.at(-1) + Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]));
  const mid = (a.pts[0] + a.pts.at(-2)) / 2;
  let seg = 0;
  while (seg + 2 < cs.length && mid > cs[seg + 1]) seg++;
  const L = cs[seg + 1] - cs[seg] || 1e-6;
  const m = mCache?.get(a.road) ?? miters(p);
  mCache?.set(a.road, m);
  const pts = [];
  for (let k = 0; k < a.pts.length; k += 2) pts.push([Math.min(Math.max((a.pts[k] - cs[seg]) / L, 0), 1), a.pts[k + 1]]);
  return { p, m, seg, L, pts, inner: apronInner(r), half: r.w / 2 };
}

/** The strip's ring from l0(f, r) to l1(f, r) out (functions of each point): inner points along, outer points back. */
export function stripRing(st, side, l0, l1) {
  const inner = [], outer = [];
  for (const [f, r] of st.pts) {
    const a = offsetAt(st.p, st.m, st.seg, f, side * l0(f, r)), b = offsetAt(st.p, st.m, st.seg, f, side * l1(f, r));
    inner.push(a[0], a[1]);
    outer.push(b[0], b[1]);
  }
  for (let k = outer.length - 2; k >= 0; k -= 2) inner.push(outer[k], outer[k + 1]);
  return inner;
}

/**
 * The strips for `W` (the map as written, the yard walls in it). ctx as laneWalls' (keepOff: the ground not paved;
 * debug: an array the strips dropped whole for running through a wall are pushed to, for trying it offline).
 * Returns { aprons: flat as above, strips: [{ road, side, pts }], stats }.
 */
export function laneAprons(W, ctx) {
  const inTown = ctx.inTown ?? (() => true);
  const stats = { lanes: 0, strips: 0, points: 0, area: 0, metres: 0, why: {}, cut: {}, on: {} };
  let lastNo = null;
  const no = (k) => { stats.why[k] = (stats.why[k] ?? 0) + 1; lastNo = k; return null; };
  const cutFor = (k) => { stats.cut[k] = (stats.cut[k] ?? 0) + 1; };
  // What a ray from the lane stops on: a building or 填空屋 ('b'), a wall ('w'), a city wall ('c').
  const edges = new BoxGrid(8);
  const addEdge = (ax, ay, bx, by, kind) => edges.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), { ax, ay, bx, by, kind });
  for (const b of W.buildings) {
    if (b.lf) continue;
    const n = b.p.length / 2;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; addEdge(b.p[i * 2], b.p[i * 2 + 1], b.p[j * 2], b.p[j * 2 + 1], 'b'); }
  }
  const F = W.infill;
  for (let i = 0; i + 6 < F.length; i += 7) {
    const p = boxRing(F[i], F[i + 1], F[i + 2], F[i + 3], F[i + 4]);
    for (let e = 0; e < 4; e++) addEdge(p[e * 2], p[e * 2 + 1], p[((e + 1) % 4) * 2], p[((e + 1) % 4) * 2 + 1], 'b');
  }
  const Y = W.yardWalls ?? [];
  for (let i = 0; i + 3 < Y.length; i += 4) addEdge(Y[i], Y[i + 1], Y[i + 2], Y[i + 3], 'w');
  for (const g of W.gardenWalls ?? []) for (let i = 2; i < g.length; i += 2) addEdge(g[i - 2], g[i - 1], g[i], g[i + 1], 'w');
  const SW = W.streetWalls ?? [];
  for (let i = 0; i + 4 < SW.length; i += 5) addEdge(SW[i], SW[i + 1], SW[i + 2], SW[i + 3], 'w');
  const FD = W.finds ?? [];
  for (let i = 0; i + 6 < FD.length; i += 7) if (FIND_WALLS.has(FD[i + 4])) addEdge(FD[i], FD[i + 1], FD[i + 2], FD[i + 3], 'w');
  const CW = W.cityWalls ?? [];
  for (const w of CW) { const p = Array.isArray(w) ? w : w.p; if (Array.isArray(p)) for (let i = 2; i < p.length; i += 2) addEdge(p[i - 2], p[i - 1], p[i], p[i + 1], 'c'); }
  const ray = (ox, oy, dx, dy, maxT) => {
    let best = null;
    for (const e of edges.near(ox + dx * maxT / 2, oy + dy * maxT / 2, maxT / 2 + 0.1)) {
      const ex = e.bx - e.ax, ey = e.by - e.ay, den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-9) continue;
      const wx = e.ax - ox, wy = e.ay - oy, t = (wx * ey - wy * ex) / den, s = (wx * dy - wy * dx) / den;
      if (t > 1e-6 && t <= maxT && s >= -1e-6 && s <= 1 + 1e-6 && (!best || t < best.t)) best = { t, kind: e.kind };
    }
    return best;
  };
  /** A ring crossed by a house's outline or a wall: an end inside it, or crossing one of its sides. */
  const crossed = (ring) => {
    const [x0, y0, x1, y1] = boxOf(ring), n = ring.length;
    for (const e of edges.near((x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0) / 2 + 0.1)) {
      if (inFlat(e.ax, e.ay, ring) || inFlat(e.bx, e.by, ring)) return true;
      for (let i = 0; i < n; i += 2) { const j = (i + 2) % n; if (segsCross(e.ax, e.ay, e.bx, e.by, ring[i], ring[i + 1], ring[j], ring[j + 1])) return true; }
    }
    return false;
  };
  // Other streets and paths: their corridor (a lane without pavements: its apron and a little more), only beside them,
  // not past their ends (a lane carried on by the next way of it, end to end). Beside a street with pavements
  // PAVE_CORNER more: its pavement turns the corner into a lane's mouth (叶家弄 off 十梓街).
  const roadSegs = new BoxGrid(16);
  W.roads.forEach((r, ri) => {
    const own = r.k === 4 ? r.w / 2 + 0.3 : corridor(r) + 0.3, half = r.k === 4 ? own : corridor(r) + (walkWidth(r) === 0 ? APRON + 0.1 : PAVE_CORNER), n = r.p.length / 2;
    for (let i = 1; i < n; i++) {
      const s = { ax: r.p[i * 2 - 2], ay: r.p[i * 2 - 1], bx: r.p[i * 2], by: r.p[i * 2 + 1], half, own, cw: r.w / 2 + 0.1, ri, seg: i - 1, first: i === 1, last: i === n - 1 };
      roadSegs.add(Math.min(s.ax, s.bx) - half, Math.min(s.ay, s.by) - half, Math.max(s.ax, s.bx) + half, Math.max(s.ay, s.by) + half, s);
    }
  });
  const onRoad = (x, y, ri, seg = -1) => {
    for (const s of roadSegs.near(x, y, 0)) {
      if (s.ri === ri && s.seg === seg) continue;
      const dx = s.bx - s.ax, dy = s.by - s.ay, L2 = dx * dx + dy * dy, t = L2 ? ((x - s.ax) * dx + (y - s.ay) * dy) / L2 : 0;
      const u = Math.max(0, Math.min(1, t)), d = Math.hypot(x - s.ax - dx * u, y - s.ay - dy * u);
      if (s.ri === ri) { if (d < s.cw) return true; continue; }
      if (d < ((s.first && t < 0) || (s.last && t > 1) ? s.own : s.half)) return true;
    }
    return false;
  };
  // Ground not to be paved, 1 m raster; the landmarks and the town's edge asked once a cell.
  const off = new Raster(W.bounds, 1);
  for (const w of W.water?.polys ?? []) off.fill(w.p, 1, 1.5, w.hl ?? []);
  for (const l of W.water?.lines ?? []) off.stroke(l.p, l.w / 2 + 1.5);
  for (const g of W.green ?? []) off.fill(g.p, 2, 0.5, g.hl ?? []);
  for (const p of W.plazas ?? []) off.fill(p.p, 2, 0.5);
  for (const g of W.gardenWalls ?? []) if (g.length >= 8 && g[0] === g.at(-2) && g[1] === g.at(-1)) off.fill(g, 2, 1);
  for (const w of CW) { const p = Array.isArray(w) ? w : w.p; if (Array.isArray(p)) off.stroke(p, 8, 2); }
  for (const r of ctx.keepOff ?? []) off.fill(r, 2, 0.5);
  const lm = ctx.landmarkAt, memo = new Raster(W.bounds, 1);
  const offAt = (x, y) => {
    if (off.get(x, y)) return true;
    const k = memo.idx(x, y);
    if (k < 0) return true;
    if (!memo.a[k]) { const cx = memo.x0 + (k % memo.nx + 0.5), cy = memo.y0 + (Math.floor(k / memo.nx) + 0.5); memo.a[k] = (lm && lm(cx, cy)) || !inTown(cx, cy) ? 2 : 1; }
    return memo.a[k] === 2;
  };
  // The quads placed so far (each strip's, convex): a new one may touch them, not lie over them.
  const quadGrid = new BoxGrid(8);
  const overlaps = (ring) => {
    const [x0, y0, x1, y1] = boxOf(ring);
    for (const o of quadGrid.near((x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0) / 2)) if (convexOverlap(ring, o, 1e-4)) return true;
    return false;
  };
  const r2 = (v) => Math.round(v * 100) / 100, up2 = (v) => Math.ceil(v * 100 - 1e-6) / 100;

  const out = [], strips = [], mCache = new Map();
  W.roads.forEach((r, ri) => {
    if (!paveTarget(r)) return;
    const p = r.p, n = p.length / 2, m = miters(p), half = r.w / 2, I = apronInner(r);
    mCache.set(ri, m);
    let had = false, cum = 0;
    for (let i = 0; i + 1 < n; cum += Math.hypot(p[i * 2 + 2] - p[i * 2], p[i * 2 + 3] - p[i * 2 + 1]), i++) {
      const L = Math.hypot(p[i * 2 + 2] - p[i * 2], p[i * 2 + 3] - p[i * 2 + 1]);
      if (L < 0.3) continue;
      for (const side of [1, -1]) {
        /** The reach at fraction f: out to the house or wall met (under a house's front by 12 cm, a wall's middle by 3), or null. */
        const reach = (f) => {
          const [ox, oy, mx, my] = offsetAt(p, m, i, f, 0), mL = Math.hypot(mx, my), dx = (side * mx) / mL, dy = (side * my) / mL;
          // (From inside the lane's edge: a wall standing on its apron is met there.)
          const t0 = (half - 0.3) * mL, h = ray(ox + dx * t0, oy + dy * t0, dx, dy, (half + PAVE_REACH + 0.5) * mL - t0);
          if (!h) return no('没房子');
          if (h.kind === 'c') return no('城墙');
          const l = (t0 + h.t) / mL;
          if (l - half > PAVE_REACH) return no('太远');
          if (l < half + AT_WALL) return no('本来到墙');
          for (let q = I; q < l; q += 0.25) {
            const x = ox + dx * q * mL, y = oy + dy * q * mL;
            if (onRoad(x, y, ri, i)) return no('隔着路');
            if (offAt(x, y)) return no('不铺的地');
          }
          return l + (h.kind === 'b' ? 0.12 : 0.03);
        };
        // Stations every STEP, then the steps between them found (a house corner to 3 cm, stepped on the deeper side).
        const k = Math.max(1, Math.ceil(L / STEP)), st = [];
        for (let j = 0; j <= k; j++) st.push([j / k, reach(j / k)]);
        const runs = [];
        let cur = null;
        const refine = (fa, ra, fb, rb, outPts, depth) => {
          if (Math.abs(ra - rb) < 0.06) return true;
          if ((fb - fa) * L < 0.03 || depth > 8) {
            // A step: square, on the deeper side.
            if (rb > ra) outPts.push([fb, ra]); else outPts.push([fa, rb]);
            return true;
          }
          const fm = (fa + fb) / 2, rm = reach(fm);
          if (rm == null) return false;
          if (Math.abs(rm - (ra + rb) / 2) < 0.03 && (fb - fa) * L < STEP * 0.6) return true;
          if (!refine(fa, ra, fm, rm, outPts, depth + 1)) return false;
          outPts.push([fm, rm]);
          return refine(fm, rm, fb, rb, outPts, depth + 1);
        };
        // Where a run stops (a ray finding nothing to pave to) its end is found to the cm, not left at the last station: a
        // house corner the rays graze for a few cm cut the strips a station short of it, bare ground showing in the gap
        // (前庙巷, blind look).
        const edge = (fg, rg, fb) => {
          for (let t = 0; t < 6; t++) { const fm = (fg + fb) / 2, rm = reach(fm); if (rm == null) fb = fm; else { fg = fm; rg = rm; } }
          return [fg, rg];
        };
        const close = (run, fb) => {
          const [fa, ra] = run.at(-1), [fe, re] = edge(fa, ra, fb), mid = [];
          if (Math.abs(fe - fa) * L < 0.01 || !refine(fa, ra, fe, re, mid, 0)) return;
          for (const q of mid) run.push(q);
          run.push([fe, re]);
        };
        const open = (fb, f, R) => {
          const [fe, re] = edge(f, R, fb), mid = [];
          if (Math.abs(f - fe) * L < 0.01 || !refine(fe, re, f, R, mid, 0)) return [[f, R]];
          return [[fe, re], ...mid, [f, R]];
        };
        for (let j = 0; j <= k; j++) {
          const [f, R] = st[j];
          if (R == null) { if (cur) { close(cur, f); runs.push(cur); } cur = null; continue; }
          if (!cur) { cur = j ? open(st[j - 1][0], f, R) : [[f, R]]; continue; }
          const [fa, ra] = cur.at(-1), mid = [];
          if (!refine(fa, ra, f, R, mid, 0)) {
            // (Nothing to pave to somewhere between: the first and last such found every 5 cm, the runs taken up to them.)
            const n5 = Math.max(2, Math.ceil(((f - fa) * L) / 0.05)), bad = [];
            for (let q = 1; q < n5; q++) if (reach(fa + ((f - fa) * q) / n5) == null) bad.push(fa + ((f - fa) * q) / n5);
            if (bad.length) { close(cur, bad[0]); runs.push(cur); cur = open(bad.at(-1), f, R); } else { runs.push(cur); cur = [[f, R]]; }
            continue;
          }
          // (The steps sorted in: a step on the deeper side is a point at the same fraction as its neighbour.)
          for (const q of mid) cur.push(q);
          cur.push([f, R]);
        }
        if (cur) runs.push(cur);
        // A slot between two houses under 0.4 m wide, open behind (nothing met within reach), paved across at the
        // shallower of the two: else bare ground shows in it from the lane, square to the corners (前庙巷, blind look).
        for (let q = runs.length - 1; q > 0; q--) {
          const A = runs[q - 1], B = runs[q], fa = A.at(-1)[0], fb = B[0][0], gap = (fb - fa) * L;
          if (gap <= 0 || gap > 0.4) continue;
          let open = true;
          for (let u = 1, nu = Math.max(2, Math.ceil(gap / 0.05)); open && u < nu; u++) open = reach(fa + ((fb - fa) * u) / nu) == null && (lastNo === '太远' || lastNo === '没房子');
          if (!open) continue;
          while (A.length > 1 && A.at(-1)[0] === A.at(-2)[0]) A.pop();
          while (B.length > 1 && B[0][0] === B[1][0]) B.shift();
          const ra = A.at(-1)[1], rb = B[0][1], rr = Math.min(ra, rb);
          if (ra > rr) A.push([fa, rr]);
          A.push([fb, rr]);
          if (rb > rr) A.push(...B); else A.push(...B.slice(1));
          runs.splice(q, 1);
        }
        for (const run of runs) {
          if (run.length < 2 || (run.at(-1)[0] - run[0][0]) * L < 0.3) { no('太短'); continue; }
          // (A run of points at one fraction, a step found twice: only its first and last.)
          for (let q = run.length - 2; q > 0; q--) if (Math.abs(run[q][0] - run[q - 1][0]) < 1e-9 && Math.abs(run[q][0] - run[q + 1][0]) < 1e-9) run.splice(q, 1);
          // Simplified inward only: from each kept point the furthest one the straight line to which stays within 4 cm
          // inside the points between and never outside them.
          const keep = [run[0]];
          let a = 0;
          while (a < run.length - 1) {
            let b = a + 1;
            for (let c = a + 2; c < run.length; c++) {
              const [fa, ra] = run[a], [fc, rc] = run[c];
              let ok = fc > fa + 1e-9;
              for (let q = a + 1; ok && q < c; q++) {
                const [fq, rq] = run[q], rl = ra + ((rc - ra) * (fq - fa)) / (fc - fa);
                if (rl > rq + 0.01 || rl < rq - 0.04) ok = false;
              }
              if (!ok) break;
              b = c;
            }
            keep.push(run[b]);
            a = b;
          }
          // As written: s to the cm, r up to the cm; then each quad between two points tested, the bad ones cut out.
          const pts = keep.map(([f, R]) => [r2(cum + f * L), up2(R)]);
          let piece = [];
          const flush = () => {
            if (piece.length >= 2 && piece.at(-1)[0] - piece[0][0] >= 0.3) emit(piece);
            else if (piece.length) no('太短');
            piece = [];
          };
          const emit = (P) => {
            const a = { road: ri, side, pts: P.flat() };
            // Whole strip: the invariant's frame (from the lane's edge to 25 cm short, 10 cm in at its ends) crossed by nothing.
            const sd = stripOf(W, a, mCache);
            const len = (sd.pts.at(-1)[0] - sd.pts[0][0]) * sd.L, d = Math.min(0.1 / Math.max(len, 0.1), 0.25);
            const f0 = sd.pts[0][0], f1 = sd.pts.at(-1)[0];
            const sh = { ...sd, pts: clipPts(sd.pts, f0 + d * (f1 - f0), f1 - d * (f1 - f0)) };
            if (crossed(stripRing(sh, side, () => half + 0.05, (f, R) => R - 0.25))) { cutFor('整条穿墙穿楼'); ctx.debug?.push({ road: ri, side, pts: a.pts }); return; }
            strips.push(a);
            out.push(ri, side, P.length, ...a.pts);
            stats.strips++;
            stats.points += P.length;
            stats.metres += P.at(-1)[0] - P[0][0];
            for (let q = 0; q + 1 < sd.pts.length; q++) {
              const ring = stripRing({ ...sd, pts: [sd.pts[q], sd.pts[q + 1]] }, side, () => sd.inner, (f, R) => R);
              stats.area += Math.abs(ringArea(ring));
              if (Math.abs(ringArea(ring)) > 1e-4) { const [x0, y0, x1, y1] = boxOf(ring); quadGrid.add(x0, y0, x1, y1, ring); }
            }
            had = true;
          };
          for (let q = 0; q < pts.length; q++) {
            if (!piece.length) { piece.push(pts[q]); continue; }
            const A = piece.at(-1), B = pts[q];
            const sd = stripOf(W, { road: ri, side, pts: [A[0], A[1], B[0], B[1]] }, mCache);
            const ring = stripRing(sd, side, () => sd.inner, (f, R) => R);
            let bad = null;
            if (B[0] - A[0] < 1e-9) bad = null; // (a step: no area of its own)
            else if (!convex4(ring)) bad = '弯里';
            else {
              const fa = sd.pts[0][0], fb = sd.pts[1][0];
              for (const u of [0.02, 0.25, 0.5, 0.75, 0.98]) {
                const f = fa + (fb - fa) * u, R = sd.pts[0][1] + (sd.pts[1][1] - sd.pts[0][1]) * u;
                for (let l = sd.inner + 0.05; l < R - 0.02 && !bad; l += 0.25) {
                  const [x, y] = offsetAt(p, m, i, f, side * l);
                  if (onRoad(x, y, ri, i)) bad = '压路';
                  else if (offAt(x, y)) bad = '压不铺的地';
                }
                if (bad) break;
              }
              if (!bad && overlaps(ring)) bad = '压别的铺面';
              if (!bad) {
                const frame = stripRing(sd, side, () => half + 0.05, (f, R) => R - 0.25);
                if (crossed(frame)) bad = '穿墙穿楼';
              }
            }
            if (bad) { cutFor(bad); flush(); piece.push(B); continue; }
            piece.push(B);
          }
          flush();
        }
      }
    }
    if (had) stats.lanes++;
  });
  stats.area = Math.round(stats.area);
  stats.metres = Math.round(stats.metres);
  return { aprons: out, strips, stats };
}

/**
 * An edge's points [f, r] cut to f0..f1, the ends where it is cut put on the edge between its points (not the end
 * point's r slid along: a slanted end would stick out past the wall it slants along).
 */
export function clipPts(pts, f0, f1) {
  const out = [];
  for (let k = 0; k < pts.length; k++) {
    const [fa, ra] = pts[k];
    if (fa >= f0 && fa <= f1) out.push([fa, ra]);
    if (k + 1 === pts.length) break;
    const [fb, rb] = pts[k + 1];
    for (const c of [f0, f1]) if (fa < c && c < fb) out.push([c, ra + ((rb - ra) * (c - fa)) / (fb - fa)]);
  }
  return out;
}

/** Segments a–b and c–d cross (properly: touching at an end is not). */
function segsCross(ax, ay, bx, by, cx, cy, dx, dy) {
  const o = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const d1 = o(cx, cy, dx, dy, ax, ay), d2 = o(cx, cy, dx, dy, bx, by), d3 = o(ax, ay, bx, by, cx, cy), d4 = o(ax, ay, bx, by, dx, dy);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
function boxOf(r) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); y0 = Math.min(y0, r[i + 1]); y1 = Math.max(y1, r[i + 1]); } return [x0, y0, x1, y1]; }
/** Two convex rings overlap by more than `tol` m (separating axes; touching or within tol is not). */
function convexOverlap(a, b, tol) {
  for (const P of [a, b]) {
    const n = P.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ex = P[j * 2] - P[i * 2], ey = P[j * 2 + 1] - P[i * 2 + 1], L = Math.hypot(ex, ey);
      if (L < 1e-9) continue;
      const nx = -ey / L, ny = ex / L;
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (let k = 0; k < a.length; k += 2) { const d = a[k] * nx + a[k + 1] * ny; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
      for (let k = 0; k < b.length; k += 2) { const d = b[k] * nx + b[k + 1] * ny; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
      if (Math.min(a1, b1) - Math.max(a0, b0) <= tol) return false;
    }
  }
  return true;
}
function convex4(ring) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = i * 2, b = ((i + 1) % 4) * 2, c = ((i + 2) % 4) * 2;
    const cr = (ring[b] - ring[a]) * (ring[c + 1] - ring[b + 1]) - (ring[b + 1] - ring[a + 1]) * (ring[c] - ring[b]);
    if (Math.abs(cr) < 1e-6) continue;
    if (sign && Math.sign(cr) !== sign) return false;
    sign = Math.sign(cr);
  }
  return Math.abs(ringArea(ring)) > 0.01;
}
function ringArea(r) { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return a / 2; }
