// Station plans in a station's own frame S (ISSUES B255). S is face A of the
// primary platform: its near track on z = 0, the island towards +z, trains of
// that face running towards -x. Every other part of a station is placed in S
// at its real bearing, so walking from any platform to any street opening
// never turns the map: the hall lies over the platforms (B1, y = 6), deeper
// platforms (B3, y = -6) reach it through a second flight, each exit
// corridor bends towards the azimuth of its street opening, and the
// pedestrian galleries run along the real line between their two stations.
// Pure geometry: no three.js, so node tests can import it.
import { HEAD_OUT, ISLAND, MID, RAMP, SIDE_GAP, SIDE_WALL, TRANSFER_W, TRANSFER_X } from './island';
export { HEAD_OUT };

export const HALL_Y = 6;
export const STREET_Y = 12;
/** A walker is never closer than this to a wall. */
export const MARGIN = 0.42;
const P = Math.PI;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Heading offset `a` turns a direction of the local frame into S. */
export interface Pose {
  x: number;
  z: number;
  a: number;
  y: number;
}
export const toS = (p: Pose, u: number, v: number) => {
  const c = Math.cos(p.a),
    s = Math.sin(p.a);
  return { x: p.x + u * c + v * s, z: p.z - u * s + v * c };
};
export const fromS = (p: Pose, x: number, z: number) => {
  const c = Math.cos(p.a),
    s = Math.sin(p.a),
    dx = x - p.x,
    dz = z - p.z;
  return { x: dx * c - dz * s, z: dx * s + dz * c };
};
/** Face B of an island, as a frame of its own: turned about the island axis. */
/** Face B of a deck: across the island, or across both tracks from a side
 * platform. */
export const faceB = (p: Pose, side = false): Pose => ({ ...toS(p, 0, side ? -SIDE_GAP : ISLAND), a: p.a + P, y: p.y });
/** `inner` expressed in the frame of `outer`, both given in S. */
export const relative = (outer: Pose, inner: Pose): Pose => ({
  ...fromS(outer, inner.x, inner.z),
  a: wrap(inner.a - outer.a),
  y: inner.y - outer.y,
});
export const heading = (dx: number, dz: number) => Math.atan2(dx, dz);
/** Unit vector of a heading. */
export const along = (h: number) => ({ x: Math.sin(h), z: Math.cos(h) });
/** Map heading of a map vector (east, north): three's yaw convention, z = -north. */
export const mapHeading = (vx: number, vy: number) => Math.atan2(vx, -vy);

export type Kind = 'hall' | 'walk' | 'flight' | 'landing' | 'gallery' | 'lift' | 'paid' | 'transfer';
/** A straight strip of floor from a to b, rising linearly from ya to yb. */
export interface Strip {
  kind: Kind;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  w: number;
  ya: number;
  yb: number;
  belts?: number;
  scale?: number;
  door?: Door;
  /** Hall strips keep the margin at their ends as well. */
  closed?: boolean;
}
/** A round floor joining two strips at a bend. */
export interface Disc {
  x: number;
  z: number;
  r: number;
  y: number;
}
export interface Door {
  owner: string;
  number: string;
  /** Threshold and its outward unit vector in S: the same transform drives
   * street entry and exit and both cameras at the opening. */
  x: number;
  z: number;
  dx: number;
  dz: number;
  lift: boolean;
  scale: number;
  belts: number;
  open: boolean;
  landmark?: string;
  /** Foot of the street flight (or the lift lobby) and the bend before it. */
  foot: { x: number; z: number };
  path: { x: number; z: number }[];
}
export interface Deck {
  line: number;
  pose: Pose;
  /** Side platforms: each face has its own stair core (B255). */
  side?: boolean;
  /** 乐桥 line 1 (B256): no stair to the hall. Its island has a second
   * core, `pose`'s core turned about the crossing, and each rises to a door
   * in the back wall of one of the side platforms above. */
  twin?: Pose;
}
/** Every stair core of a deck as drawn: a transfer island has two. */
export const stairCores = (d: Deck) => (d.twin ? [d.pose, d.twin] : cores(d));
/** Line 1's transfer at 乐桥: which side face each of its stair cores reaches. */
export interface Transfer {
  deck: Deck;
  side: Deck;
  /** Face B of the side platforms, per entry of stairCores(deck). */
  faces: boolean[];
}

/** The faces of a deck that have a stair core of their own, as face A poses
 * of the island model: one shared core on an island, one per side platform. */
export const cores = (d: Deck) => (d.side ? [d.pose, faceB(d.pose, true)] : [d.pose]);
export interface Fence {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Gate lanes between posts at these distances from a. */
  posts: number[];
}
export interface GalleryPlace {
  name: string;
  length: number;
  pose: Pose;
  width: number;
  /** This station's end is at along = 0 (north) or along = length (south). */
  north: boolean;
}
export interface Plan {
  station: string;
  /** Map azimuth of S. */
  frame: number;
  decks: Deck[];
  strips: Strip[];
  discs: Disc[];
  /** Openings in the hall floor above each stair core. */
  holes: Strip[];
  fences: Fence[];
  doors: Door[];
  gallery?: GalleryPlace;
  hall: Strip[];
  paid: Strip[];
  /** Exits that could not be laid out, or that collide: empty when sound. */
  conflicts: string[];
  /** Hall points where walkers enter and leave the paid area, outward first. */
  gates: { x: number; z: number; nx: number; nz: number; w: number }[];
  /** Hall columns: two rows along the long hall, clear of openings, fences
   * and doorways. */
  columns: { x: number; z: number }[];
  transfer?: Transfer;
}

// ----- strip geometry -----
export function project(s: Pick<Strip, 'ax' | 'az' | 'bx' | 'bz'>, x: number, z: number) {
  const lx = s.bx - s.ax,
    lz = s.bz - s.az,
    L = Math.hypot(lx, lz) || 1e-9;
  return {
    t: ((x - s.ax) * lx + (z - s.az) * lz) / L,
    q: ((x - s.ax) * lz - (z - s.az) * lx) / L,
    L,
  };
}
export const stripHeight = (s: Strip, t: number, L: number) => s.ya + (s.yb - s.ya) * Math.min(1, Math.max(0, t / L));
function corners(s: { ax: number; az: number; bx: number; bz: number; w: number }, grow = 0) {
  const lx = s.bx - s.ax,
    lz = s.bz - s.az,
    L = Math.hypot(lx, lz) || 1e-9;
  const ux = lx / L,
    uz = lz / L,
    h = s.w / 2 + grow;
  const nx = uz * h,
    nz = -ux * h;
  const ax = s.ax - ux * grow,
    az = s.az - uz * grow,
    bx = s.bx + ux * grow,
    bz = s.bz + uz * grow;
  return [
    [ax + nx, az + nz],
    [bx + nx, bz + nz],
    [bx - nx, bz - nz],
    [ax - nx, az - nz],
  ];
}
/** Separating-axis test of two strips, each grown by `grow` metres. */
export function overlaps(a: Strip | Omit<Strip, 'kind'>, b: Strip | Omit<Strip, 'kind'>, grow = 0) {
  // Bounding circles first: most pairs are far apart.
  const ra = Math.hypot(a.bx - a.ax, a.bz - a.az, a.w) / 2,
    rb = Math.hypot(b.bx - b.ax, b.bz - b.az, b.w) / 2;
  if (Math.hypot((a.ax + a.bx - b.ax - b.bx) / 2, (a.az + a.bz - b.az - b.bz) / 2) > ra + rb + grow) return false;
  const A = corners(a, grow / 2),
    B = corners(b, grow / 2);
  for (const poly of [A, B])
    for (let i = 0; i < 4; i++) {
      const [x0, z0] = poly[i],
        [x1, z1] = poly[(i + 1) % 4];
      const nx = z1 - z0,
        nz = x0 - x1;
      let minA = Infinity,
        maxA = -Infinity,
        minB = Infinity,
        maxB = -Infinity;
      for (const [x, z] of A) {
        const d = x * nx + z * nz;
        minA = Math.min(minA, d);
        maxA = Math.max(maxA, d);
      }
      for (const [x, z] of B) {
        const d = x * nx + z * nz;
        minB = Math.min(minB, d);
        maxB = Math.max(maxB, d);
      }
      if (maxA < minB || maxB < minA) return false;
    }
  return true;
}
export function inside(s: Strip, x: number, z: number, margin = 0) {
  const { t, q, L } = project(s, x, z);
  const end = s.closed ? margin : 0;
  return t >= end && t <= L - end && Math.abs(q) <= s.w / 2 - margin;
}
const box = (x0: number, z0: number, x1: number, z1: number, y: number, kind: Kind): Strip => ({
  kind,
  ax: x0,
  az: (z0 + z1) / 2,
  bx: x1,
  bz: (z0 + z1) / 2,
  w: z1 - z0,
  ya: y,
  yb: y,
  closed: true,
});
const strip = (
  kind: Kind,
  a: { x: number; z: number },
  b: { x: number; z: number },
  w: number,
  ya: number,
  yb = ya,
): Strip => ({ kind, ax: a.x, az: a.z, bx: b.x, bz: b.z, w, ya, yb });

// ----- the platform core in a deck's frame -----
/** Foot and head of the island stair (rise 6 m), deck-local. */
export const CORE_FOOT = RAMP - 0.35;
export const CORE_TOP = 0.92;
/** A B3 platform climbs on through a second 12 m flight to the hall. */
export const SECOND = 12;
export const deep = (d: Deck) => d.pose.y < -0.5;
/** Where a deck's walkers arrive in the hall, deck-local x. */
export const arrival = (d: Deck) => CORE_TOP + (deep(d) ? SECOND : 0);

// ----- inputs -----
export interface ExitSpec {
  owner: string;
  number: string;
  /** Map position (east, north) and azimuth of the opening. */
  mx: number;
  my: number;
  angle: number;
  lift: boolean;
  belts: number;
  scale: number;
  open: boolean;
  landmark?: string;
  /** Gallery exits: metres along the gallery from its north end. */
  along?: number;
}
export interface GallerySpec {
  name: string;
  length: number;
  north: boolean;
  /** Map bearing of the gallery from its north end to its south end. */
  bearing: number;
  exits: ExitSpec[];
}
export interface PlanInput {
  station: string;
  /** Map azimuth of face A of each line serving the station, by line id. */
  frames: Record<number, number>;
  /** Lines in order; the first is the primary platform at B2. */
  lines: Stack[];
  centre: { x: number; y: number };
  exits: ExitSpec[];
  gallery?: GallerySpec;
}

const HALL_W = 22.2;
const SIDE_HALL_W = 2 * (SIDE_GAP / 2 + MID + 1.5) + 6;
/** Unpaid hall beyond each line of gates, and paid hall either side of the
 * stair core. */
const UNPAID = 14,
  PAID_MARGIN = 7.5;
/** Stations with many street exits get longer unpaid ends to spread them. */
const unpaidFor = (exits: number) => UNPAID + 2.5 * Math.max(0, exits - 5);
const FLIGHT = 12,
  LANDING = 4;
const GALLERY_W = 4.8,
  NECK = 26;
/** Street ground kept clear beyond each threshold for its entrance building. */
const APRON = 6;
export interface Stack {
  id: number;
  deep?: boolean;
  /** T-junction: this island crosses under the end of the hall that lies
   * towards this map heading, its stair rising straight into the paid area. */
  end?: number;
  /** Otherwise it lies under the side platforms of the first line and its
   * escalators rise straight onto them (乐桥, B256). */
  transfer?: boolean;
  /** Side platforms instead of an island (the first line only). */
  side?: boolean;
}
/** How the lines of an interchange stack, from the station floor plans
 * (docs/metro-refs.md「站层和换乘」, B255). The first line's island lies
 * under the hall, which runs along it. 南门: line 5 (B3) under the hall, line
 * 4 (B2) across its east end. 临顿路: line 6 (B3) under the long hall along
 * 临顿路, line 1 (B2) across its south end. 乐桥: line 4 (B2) under the hall,
 * line 1 (B3) beneath it; line 4 has side platforms there, each with its
 * own stair to the hall (user 12-13), and line 1's two escalators rise
 * from its island straight onto them, 18 m towards 龙道浜 (floor plan, B256). */
export const stacking: Record<string, Stack[]> = {
  南门: [
    { id: 5, deep: true },
    { id: 4, end: P / 2 },
  ],
  临顿路: [
    { id: 6, deep: true },
    { id: 1, end: 0 },
  ],
  乐桥: [
    { id: 4, side: true },
    { id: 1, deep: true, transfer: true },
  ],
};

/** Corridors leaving a hall or gallery, routed so that the last flight climbs
 * towards the azimuth of its opening and nothing overlaps. */
function route(
  e: ExitSpec,
  dir: { x: number; z: number },
  sides: { x: number; z: number; nx: number; nz: number; tx: number; tz: number; from: number; to: number }[],
  target: { x: number; z: number },
  blocked: Strip[],
  wanted: (s: Strip) => boolean = () => true,
) {
  const w = 3 * e.scale;
  const tv = Math.hypot(target.x, target.z) || 1;
  let best: { cost: number; strips: Strip[]; apron: Strip; discs: Disc[]; door: Door } | undefined;
  for (const side of sides) {
    // The side facing the opening's real position, then its street.
    const face = (side.nx * target.x + side.nz * target.z) / tv;
    const climb = side.nx * dir.x + side.nz * dir.z;
    const base = 12 * (1 - face) + 6 * (1 - climb);
    if (best && base + 4 >= best.cost) continue;
    for (let k = 0; k < 31; k++) {
      const off = (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 2.5;
      if (best && base + 4 + Math.abs(off) * 0.25 >= best.cost) continue;
      const centre = (side.from + side.to) / 2 + off;
      if (centre - w / 2 < side.from || centre + w / 2 > side.to) continue;
      const ax = side.x + side.tx * centre,
        az = side.z + side.tz * centre;
      for (let s = 2.5; s <= 40; s += 1.5) {
        if (best && s + 1.5 + base + Math.abs(off) * 0.25 >= best.cost) break;
        for (const r of e.lift ? [1.5, 4, 10] : [1.5, 4, 8, 14, 20]) {
          const cost = s + r + base + Math.abs(off) * 0.25;
          if (best && cost >= best.cost) continue;
          const A = { x: ax - side.nx * 0.6, z: az - side.nz * 0.6 },
            B0 = { x: ax + side.nx * s, z: az + side.nz * s },
            B = { x: B0.x + dir.x * r, z: B0.z + dir.z * r },
            top = { x: B.x + dir.x * FLIGHT, z: B.z + dir.z * FLIGHT },
            T = { x: top.x + dir.x * LANDING, z: top.z + dir.z * LANDING };
          const strips: Strip[] = [strip('walk', A, B0, w, HALL_Y), strip('walk', B0, B, w, HALL_Y)];
          if (e.lift) strips.push(strip('lift', B, T, w, HALL_Y, HALL_Y));
          else
            strips.push(
              { ...strip('flight', B, top, w, HALL_Y, STREET_Y), belts: e.belts, scale: e.scale },
              strip('landing', top, T, w, STREET_Y),
            );
          const apron = strip('landing', T, { x: T.x + dir.x * APRON, z: T.z + dir.z * APRON }, w + 1.5, STREET_Y);
          const tested = [...strips, apron];
          let ok = true;
          for (let i = 2; i < tested.length && ok; i++) if (overlaps(tested[i], strips[0], 0.4)) ok = false;
          for (let i = 0; i < tested.length && ok; i++)
            for (const other of blocked) {
              // The first stretch starts inside its own hall or gallery.
              if (i === 0 && wanted(other)) continue;
              if (overlaps(tested[i], other, 0.9)) {
                ok = false;
                break;
              }
            }
          if (!ok) continue;
          const door: Door = {
            owner: e.owner,
            number: e.number,
            ...T,
            dx: dir.x,
            dz: dir.z,
            lift: e.lift,
            scale: e.scale,
            belts: e.belts,
            open: e.open,
            landmark: e.landmark,
            foot: B,
            path: [A, B0, B, top, T],
          };
          for (const s of strips) s.door = door;
          best = { cost, strips, apron, discs: [{ ...B0, r: w / 2, y: HALL_Y }], door };
        }
      }
    }
  }
  return best;
}
const rectSides = (x0: number, z0: number, x1: number, z1: number) => [
  { x: x0, z: z0, nx: 0, nz: -1, tx: 1, tz: 0, from: 0, to: x1 - x0 },
  { x: x0, z: z1, nx: 0, nz: 1, tx: 1, tz: 0, from: 0, to: x1 - x0 },
  { x: x0, z: z0, nx: -1, nz: 0, tx: 0, tz: 1, from: 0, to: z1 - z0 },
  { x: x1, z: z0, nx: 1, nz: 0, tx: 0, tz: 1, from: 0, to: z1 - z0 },
];

/** The gallery in its own frame: +x from the north hall to the south hall,
 * with each street exit routed off its sides. The same shape is placed in
 * both stations' frames, so crossing its middle never turns the map. */
export function galleryShape(g: GallerySpec) {
  const frame = g.bearing - P / 2;
  // Its two ends are 2 m necks for 26 m, as built (gallery.ts).
  const body = strip('gallery', { x: NECK, z: 0 }, { x: g.length - NECK, z: 0 }, GALLERY_W, HALL_Y),
    neck = strip('gallery', { x: -0.6, z: 0 }, { x: g.length + 0.6, z: 0 }, 2, HALL_Y);
  const strips: Strip[] = [],
    discs: Disc[] = [],
    doors: Door[] = [];
  const blocked: Strip[] = [body, neck],
    aprons: Strip[] = [],
    failed: string[] = [];
  for (const e of [...g.exits].sort((a, b) => (a.along ?? 0) - (b.along ?? 0))) {
    const dir = along(e.angle - frame);
    const at = e.along ?? g.length / 2;
    const sides = [-1, 1].map((k) => ({
      x: Math.max(NECK, at - 12),
      z: (k * GALLERY_W) / 2,
      nx: 0,
      nz: k,
      tx: 1,
      tz: 0,
      from: 0,
      to: Math.min(g.length - NECK, at + 12) - Math.max(NECK, at - 12),
    }));
    const r = route(e, dir, sides, { x: 0, z: dir.z }, blocked, (s) => s === body || s === neck);
    if (!r) {
      failed.push(`${g.name} ${e.number} 排不下`);
      continue;
    }
    strips.push(...r.strips);
    discs.push(...r.discs);
    doors.push(r.door);
    blocked.push(...r.strips, r.apron);
    aprons.push(r.apron);
  }
  return { frame, body: [body, neck], strips, discs, doors, aprons, failed };
}

const place = (p: Pose, s: Strip): Strip => {
  const a = toS(p, s.ax, s.az),
    b = toS(p, s.bx, s.bz);
  return { ...s, ax: a.x, az: a.z, bx: b.x, bz: b.z, ya: s.ya + p.y, yb: s.yb + p.y };
};
const placeDoor = (p: Pose, d: Door): Door => {
  const v = toS({ ...p, x: 0, z: 0 }, d.dx, d.dz);
  return {
    ...d,
    ...toS(p, d.x, d.z),
    dx: v.x,
    dz: v.z,
    foot: toS(p, d.foot.x, d.foot.z),
    path: d.path.map((q) => toS(p, q.x, q.z)),
  };
};

export function buildPlan(input: PlanInput): Plan {
  const frame = input.frames[input.lines[0].id];
  const decks: Deck[] = input.lines.map((l, i) => ({
    line: l.id,
    pose: { x: 0, z: 0, a: i ? wrap(input.frames[l.id] - frame) : 0, y: l.deep ? -6 : 0 },
    ...(l.side && !i ? { side: true } : {}),
  }));
  // The hall runs along the first deck, centred on its island, or between
  // the tracks of side platforms so that it covers both their stairs.
  const axis = decks[0].side ? -SIDE_GAP / 2 : MID;
  // Side platforms' stairs rise near the long walls: room to walk behind them.
  const width = decks[0].side ? SIDE_HALL_W : HALL_W;
  const z0 = axis - width / 2,
    z1 = axis + width / 2;
  let paid0 = CORE_FOOT - PAID_MARGIN,
    paid1 = arrival(decks[0]) + PAID_MARGIN;
  if (decks[0].side) {
    // Face B's stair runs the other way along the hall.
    paid0 = Math.min(paid0, -arrival(decks[0]) - PAID_MARGIN);
    paid1 = Math.max(paid1, -CORE_FOOT + PAID_MARGIN);
  }
  const hall: Strip[] = [],
    paid: Strip[] = [];
  let transfer: Transfer | undefined;
  const strips: Strip[] = [],
    holes: Strip[] = [],
    discs: Disc[] = [];
  input.lines.forEach((l, i) => {
    const d = decks[i];
    if (!i) return;
    const mid = (CORE_FOOT + CORE_TOP) / 2;
    if (l.end !== undefined) {
      // A T: the island crosses under the hall's end with its stair core
      // straight under the paid area, which grows to take it in.
      const k = Math.sign(along(l.end - frame).x) || 1;
      const half = Math.abs(((CORE_TOP - CORE_FOOT) / 2) * Math.cos(d.pose.a)) + 1.5;
      const c = k > 0 ? paid1 + half + 1 : paid0 - half - 1;
      const at = toS({ x: 0, z: 0, a: d.pose.a, y: 0 }, mid, MID);
      d.pose.x = c - at.x;
      d.pose.z = axis - at.z;
      if (k > 0) paid1 = c + half + PAID_MARGIN - 2;
      else paid0 = c - half - PAID_MARGIN + 2;
      return;
    }
    if (!l.transfer || !decks[0].side) throw new Error(`${input.station} ${l.id}号线：只会 T 形或侧台换乘`);
    // Under the side platforms, square to them. Each core climbs towards
    // the crossing from behind a back wall, so its head lies HEAD_OUT behind
    // the door and nothing cuts the 5.7 m platform above (B256).
    d.pose.a = Math.round(d.pose.a / (P / 2)) * (P / 2);
    const u = toS({ x: 0, z: 0, a: d.pose.a, y: 0 }, 1, 0);
    const north = u.z < 0;
    const wall = north ? SIDE_WALL : -SIDE_GAP - SIDE_WALL;
    const head = { x: -TRANSFER_X, z: wall + (north ? HEAD_OUT : -HEAD_OUT) };
    const at = toS({ x: 0, z: 0, a: d.pose.a, y: 0 }, CORE_TOP, MID);
    d.pose.x = head.x - at.x;
    d.pose.z = head.z - at.z;
    // The second core: the first turned about the island's point under the
    // middle of the three tracks.
    const s = fromS(d.pose, -TRANSFER_X, -SIDE_GAP / 2).x;
    d.twin = { ...toS(d.pose, 2 * s, ISLAND), a: d.pose.a + P, y: d.pose.y };
    transfer = { deck: d, side: decks[0], faces: [!north, north] };
    for (const c of stairCores(d))
      strips.push(strip('transfer', toS(c, CORE_TOP, MID), toS(c, CORE_TOP + HEAD_OUT + 0.5, MID), TRANSFER_W, c.y + 6));
  });
  const unpaid = unpaidFor(input.exits.length);
  hall.push(box(paid0 - unpaid, z0, paid1 + unpaid, z1, HALL_Y, 'hall'));
  paid.push(box(paid0, z0, paid1, z1, HALL_Y, 'paid'));
  for (const d of decks.filter((d) => !d.twin))
    for (const pose of cores(d)) {
      const from = toS(pose, CORE_FOOT, MID),
        top = toS(pose, CORE_TOP, MID);
      if (deep(d)) {
        const head = toS(pose, arrival(d), MID);
        strips.push(strip('flight', top, head, 3, pose.y + 6, HALL_Y));
        holes.push(strip('hall', top, head, 3, HALL_Y));
      } else holes.push(strip('hall', from, top, 3, HALL_Y));
    }
  const hallX0 = paid0 - unpaid,
    hallX1 = paid1 + unpaid;
  const blocked: Strip[] = [...hall, ...holes];
  const sides = rectSides(hallX0, z0, hallX1, z1).flatMap((s) =>
    // Exits leave the unpaid ends of the hall only.
    s.nz
      ? [
          { ...s, from: 0, to: paid0 - hallX0 - 2 },
          { ...s, from: paid1 - hallX0 + 2, to: hallX1 - hallX0 },
        ]
      : [s],
  );
  let gallery: GalleryPlace | undefined;
  const doors: Door[] = [],
    conflicts: string[] = [];
  const toLocal = (mx: number, my: number) => {
    const h = mapHeading(mx - input.centre.x, my - input.centre.y) - frame,
      r = Math.hypot(mx - input.centre.x, my - input.centre.y);
    const v = along(h);
    return { x: v.x * r, z: v.z * r };
  };
  if (input.gallery) {
    const g = galleryShape(input.gallery);
    const a = wrap(g.frame - frame);
    // The gallery leaves the hall towards the other station, from an
    // unpaid stretch of the wall.
    const out = along(P / 2 + a + (input.gallery.north ? 0 : P));
    const cx = (hallX0 + hallX1) / 2;
    const hit = Math.min(
      Math.abs(out.x) > 1e-6 ? (hallX1 - hallX0) / 2 / Math.abs(out.x) : Infinity,
      Math.abs(out.z) > 1e-6 ? width / 2 / Math.abs(out.z) : Infinity,
    );
    let start = { x: cx + out.x * hit, z: axis + out.z * hit };
    if (start.x > paid0 - 3 && start.x < paid1 + 3)
      start = { ...start, x: start.x < (paid0 + paid1) / 2 ? paid0 - 3 : paid1 + 3 };
    start = { x: start.x - out.x * 0.6, z: start.z - out.z * 0.6 };
    const pose: Pose = { ...start, a, y: 0 };
    if (!input.gallery.north) {
      const back = toS({ x: 0, z: 0, a, y: 0 }, input.gallery.length, 0);
      pose.x = start.x - back.x;
      pose.z = start.z - back.z;
    }
    gallery = { name: input.gallery.name, length: input.gallery.length, pose, width: GALLERY_W, north: input.gallery.north };
    for (const b of g.body) {
      strips.push(place(pose, b));
      blocked.push(place(pose, b));
    }
    for (const s of g.strips) {
      const q = place(pose, s);
      q.door = s.door && placeDoor(pose, s.door);
      strips.push(q);
      blocked.push(q);
    }
    for (const c of g.discs) discs.push({ ...c, ...toS(pose, c.x, c.z) });
    for (const d of g.doors) doors.push(placeDoor(pose, d));
    for (const q of g.aprons) blocked.push(place(pose, q));
    conflicts.push(...g.failed);
    // The gallery's own exits must clear this station's hall.
    for (const q of g.strips.map((x) => place(pose, x)))
      if (hall.some((h) => overlaps(q, h, 0.4))) conflicts.push(`${input.gallery.name} ${q.door?.number} 碰站厅`);
    for (const s of strips) if (s.door) s.door = doors.find((d) => d.number === s.door!.number && d.owner === s.door!.owner);
  }
  for (const e of [...input.exits].sort((a, b) => a.number.localeCompare(b.number))) {
    const dir = along(e.angle - frame);
    const target = toLocal(e.mx, e.my);
    const r = route(e, dir, sides, target, blocked, (s) => s === hall[0]);
    if (!r) {
      conflicts.push(`${input.station} ${e.number} 排不下`);
      continue;
    }
    strips.push(...r.strips);
    discs.push(...r.discs);
    doors.push(r.door);
    blocked.push(...r.strips, r.apron);
  }
  const fences = paidEdges(hall, paid);
  const gates = fences.map((f) => {
    const L = Math.hypot(f.bx - f.ax, f.bz - f.az);
    const mx = (f.ax + f.bx) / 2,
      mz = (f.az + f.bz) / 2;
    let nx = (f.bz - f.az) / L,
      nz = -(f.bx - f.ax) / L;
    if (paid.some((p) => inside(p, mx + nx, mz + nz))) [nx, nz] = [-nx, -nz];
    return { x: mx, z: mz, nx, nz, w: f.posts.length ? f.posts.at(-1)! - f.posts[0] : 0 };
  });
  const columns = hallColumns(hall[0], holes, fences, doors, gallery, strips);
  return {
    columns,
    station: input.station,
    frame,
    decks,
    strips: [...hall, ...strips],
    discs,
    holes,
    fences,
    doors,
    gallery,
    hall,
    paid,
    gates,
    conflicts,
    transfer,
  };
}

/** Half the side of a hall column, cladding included. */
export const COLUMN = 0.55;
const SPAN = 8.4;
/** Two rows of columns a quarter of the hall's width in from each wall, one
 * every `SPAN`, as in the three-bay halls of Suzhou's stations. A column
 * gives way to an opening, a fence or gate line, a doorway into a corridor
 * and the gallery's neck. */
function hallColumns(
  main: Strip,
  holes: Strip[],
  fences: Fence[],
  doors: Door[],
  gallery: GalleryPlace | undefined,
  strips: Strip[],
) {
  const out: { x: number; z: number }[] = [];
  const { L } = project(main, main.bx, main.bz);
  const ux = (main.bx - main.ax) / L,
    uz = (main.bz - main.az) / L;
  const count = Math.floor((L - 6) / SPAN);
  const first = (L - count * SPAN) / 2;
  // Doorways: where a corridor's first stretch leaves the hall.
  const mouths = strips.filter((s) => s.kind === 'walk' && s.door && s.door.path[0].x === s.ax && s.door.path[0].z === s.az);
  for (let i = 0; i <= count; i++)
    for (const k of [-1, 1]) {
      const t = first + i * SPAN,
        q = (k * main.w) / 4;
      const x = main.ax + ux * t + uz * q,
        z = main.az + uz * t - ux * q;
      const near = (h: Strip, m: number) => {
        const p = project(h, x, z);
        return p.t > -m && p.t < p.L + m && Math.abs(p.q) < h.w / 2 + m;
      };
      if (holes.some((h) => near(h, 2.4))) continue;
      if (
        fences.some((f) => {
          const p = project(f, x, z);
          return p.t > -1.6 && p.t < p.L + 1.6 && Math.abs(p.q) < 2.2;
        })
      )
        continue;
      if (mouths.some((m) => near(m, 2.2))) continue;
      if (doors.some((d) => Math.hypot(d.path[0].x - x, d.path[0].z - z) < 3.5)) continue;
      if (gallery && strips.some((s) => s.kind === 'gallery' && near(s, 2.5))) continue;
      out.push({ x, z });
    }
  return out;
}

/** Fences run along the edges of the paid area inside the hall. A gate line
 * of 2 m lanes sits in the middle of each. */
function paidEdges(hall: Strip[], paid: Strip[]) {
  const fences: Fence[] = [];
  const inHall = (x: number, z: number) => hall.some((h) => inside(h, x, z, 0.05));
  const inPaid = (x: number, z: number) => paid.some((p) => inside(p, x, z, 0));
  for (const p of paid) {
    const c = corners(p);
    for (let i = 0; i < 4; i++) {
      const [x0, z0] = c[i],
        [x1, z1] = c[(i + 1) % 4];
      const L = Math.hypot(x1 - x0, z1 - z0),
        ux = (x1 - x0) / L,
        uz = (z1 - z0) / L;
      // Sample the edge: a fence where the hall continues outwards and no
      // other part of the paid area does.
      let run: number | undefined;
      const close = (end: number) => {
        if (run === undefined) return;
        const len = end - run;
        if (len > 1) {
          const n = Math.max(0, Math.min(6, Math.floor((len - 2) / 2)));
          const mid = (run + end) / 2;
          const posts = n ? Array.from({ length: n + 1 }, (_, k) => mid - run! + (k - n / 2) * 2) : [];
          fences.push({ ax: x0 + ux * run, az: z0 + uz * run, bx: x0 + ux * end, bz: z0 + uz * end, posts });
        }
        run = undefined;
      };
      for (let t = 0; t <= L; t += 0.25) {
        const x = x0 + ux * t,
          z = z0 + uz * t;
        const ox = x - uz * 0.3,
          oz = z + ux * 0.3,
          ix = x + uz * 0.3,
          iz = z - ux * 0.3;
        const outer = inPaid(ox, oz) ? (inPaid(ix, iz) ? undefined : [ix, iz]) : [ox, oz];
        const fence = !!outer && inHall(outer[0], outer[1]) && inHall(x, z) && !(inPaid(ox, oz) && inPaid(ix, iz));
        if (fence && run === undefined) run = t;
        if (!fence) close(t);
      }
      close(L);
    }
  }
  return fences;
}

// ----- queries in S -----
export interface Surface {
  y: number;
  strip?: Strip;
}
/** The floor under (x, z) closest to the height `y`, if within a step. */
export function floorAt(plan: Plan, x: number, z: number, y: number, margin = MARGIN): Surface | undefined {
  let best: Surface | undefined,
    gap = 0.8;
  for (const s of plan.strips) {
    const { t, q, L } = project(s, x, z);
    // A strip's open ends meet the next strip exactly: allow for rounding.
    const end = s.closed ? margin : -1e-6;
    if (t < end || t > L - end || Math.abs(q) > s.w / 2 - margin) continue;
    const h = stripHeight(s, t, L);
    if (Math.abs(h - y) >= gap) continue;
    if (s.kind === 'hall' && plan.holes.some((o) => grownHole(o, x, z))) continue;
    best = { y: h, strip: s };
    gap = Math.abs(h - y);
  }
  // A flight overrides the flat disc at a bend that reaches over its foot:
  // otherwise a walker stays level a metre up the stair, then snaps 0.4 m (B255).
  if (best?.strip?.kind === 'flight') return best;
  for (const d of plan.discs) {
    if (Math.hypot(x - d.x, z - d.z) > d.r - margin || Math.abs(d.y - y) >= gap) continue;
    best = { y: d.y };
    gap = Math.abs(d.y - y);
  }
  return best;
}
/** A railing surrounds each opening, except where its flight arrives. */
function grownHole(o: Strip, x: number, z: number) {
  const { t, q, L } = project(o, x, z);
  return t > -0.3 && t < L && Math.abs(q) < o.w / 2 + 0.3;
}
export function blockedAt(plan: Plan, x: number, z: number, y: number) {
  if (Math.abs(y - HALL_Y) > 0.5) return false;
  if (plan.columns.some((c) => Math.hypot(x - c.x, z - c.z) < (COLUMN + 0.25) * 1.42)) {
    // Columns stand square to the hall; test in its frame.
    const h = plan.hall[0],
      { t, q } = project(h, x, z);
    for (const c of plan.columns) {
      const p = project(h, c.x, c.z);
      if (Math.abs(t - p.t) < COLUMN + 0.25 && Math.abs(q - p.q) < COLUMN + 0.25) return true;
    }
  }
  for (const f of plan.fences) {
    const { t, q, L } = project(f, x, z);
    if (t < -0.1 || t > L + 0.1) continue;
    if (!f.posts.length || t < f.posts[0] - 0.2 || t > f.posts.at(-1)! + 0.2) {
      if (Math.abs(q) < 0.25) return true;
    } else if (Math.abs(q) < 0.8 && f.posts.some((p) => Math.abs(t - p) < 0.44)) return true;
  }
  return false;
}
/** Escalator lanes of a street flight, as in the stair model: with one belt
 * the fixed stair keeps the left, with two they flank a rail. */
export function beltLane(s: Strip, x: number, z: number) {
  if (s.kind !== 'flight' || !s.belts) return;
  // The stair model's local +x is q here (planHall turns it to the flight).
  const { q } = project(s, x, z);
  const u = q / (s.scale ?? 1);
  return s.belts === 1 ? { gap: u - 0.307, dir: 1 } : { gap: Math.abs(u) - 0.685, dir: Math.sign(u) };
}
export function walkablePlan(plan: Plan, x: number, z: number, y: number) {
  const f = floorAt(plan, x, z, y);
  if (!f || blockedAt(plan, x, z, f.y)) return false;
  const lane = f.strip && beltLane(f.strip, x, z);
  if (lane && Math.abs(lane.gap) < (f.strip!.belts === 2 ? 0.138 : 0.176)) return false;
  return true;
}
export function doorNear(plan: Plan, x: number, z: number, y: number) {
  const f = floorAt(plan, x, z, y, 0);
  return f?.strip?.door;
}
export const doorLocalS = (d: Door, x: number, z: number) => ({
  u: (x - d.x) * d.dz - (z - d.z) * d.dx,
  d: (d.x - x) * d.dx + (d.z - z) * d.dz,
});
/** The deck whose arrival in the hall is nearest, within `range`. */
export function deckNear(plan: Plan, x: number, z: number, range: number) {
  let best: Deck | undefined,
    gap = range;
  for (const d of plan.decks.filter((d) => !d.twin)) {
    const a = toS(d.pose, (CORE_FOOT + arrival(d)) / 2, MID);
    const r = Math.hypot(x - a.x, z - a.z) - (arrival(d) - CORE_FOOT) / 2;
    if (r < gap) {
      gap = r;
      best = d;
    }
  }
  return best;
}
/** Position along the gallery (0 at its north end), if on its body. */
export function galleryAt(plan: Plan, x: number, z: number) {
  const g = plan.gallery;
  if (!g) return;
  const l = fromS(g.pose, x, z);
  if (l.x < -0.5 || l.x > g.length + 0.5 || Math.abs(l.z) > g.width / 2 + 13) return;
  return { along: l.x, side: l.z };
}
