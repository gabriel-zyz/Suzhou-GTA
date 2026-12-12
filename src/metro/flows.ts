// Passenger routes through a station (ISSUES B254). Each is one way, from
// where a person appears to where they leave sight: a train door, an exit
// stair up to the street, or a rail-station door at the hub. Coordinates are
// face A of the occupied line (the frame of path.ts); exit corridors follow
// that line's hall, turned for the second line of an interchange.
import { ISLAND, MID, RAMP, beltSpeed, lane, layouts, side, type Branch } from './path';

export interface Point {
  x: number;
  z: number;
  /** Drawn on the hall's floor model (stairs, corridor, concourse). */
  hall: boolean;
  /** Speed on the segment that ends at this point. */
  speed: number;
}
export type Face = 0 | 1;
export const AISLE = [2.7, ISLAND - 2.7] as const;
export const SPOT = [2.95, ISLAND - 2.95] as const;
const RIDE = RAMP + 12.17;
// Gate lanes between the posts at x = 3 + 2j on z = 26.
export const GATES = [0, 2, 4];

/** Exits a walker can use: no lifts, and not the inbound-only rail door 3. */
export function exitsOf(station: string) {
  return layouts[station].filter((b) => !b.lift && !(station === '苏州火车站' && b.number === '3'));
}

function corridor(station: string, b: Branch, reverse: boolean, outbound: boolean) {
  const sign = reverse ? -1 : 1,
    k = sign * side(b.bay),
    dir = outbound ? 1 : -1;
  // Keep to the side of the lane the existing passers-by use, clear of belts.
  const u =
    b.belts === 2 ? -0.268 * dir * (b.scale ?? 1) : b.belts === 1 ? (-0.6 - 0.362 * dir) * (b.scale ?? 1) : -0.52 * dir;
  const z = 32 + sign * (lane(b.bay) - 32) - k * u;
  const pts: [number, number][] = [
    [k * 11.5, z],
    [k * 13.6, z],
    [k * (29.6 + b.run), z],
  ];
  // At the railway hub the corridor opens into the arrival hall; leave by
  // the hall door on the same side.
  if (station === '苏州火车站') {
    const door = z < 32 ? 16 : 48;
    pts.push([k * 40, z], [k * 60, door], [k * 65.4, door]);
  }
  return { k, z, pts };
}

/** Off a train at `door` on face `face`, up the escalator, out of an exit. */
export function outbound(
  station: string,
  reverse: boolean,
  face: Face,
  door: number,
  exit: Branch,
  gate: number,
  v: number,
) {
  const p: Point[] = [];
  const add = (x: number, z: number, hall: boolean, speed = v) => p.push({ x, z, hall, speed });
  const edge = face ? ISLAND - 0.6 : 0.6;
  add(door, edge, false, 0);
  add(door, AISLE[face], false);
  add(RAMP - 2.2, AISLE[face], false);
  add(RAMP - 1.5, MID - 0.8, false);
  add(RAMP - 0.09, MID - 0.8, false, v * 0.7);
  add(RIDE, MID - 0.8, true, beltSpeed);
  add(2.6, MID + 0.6, true);
  add(2.6, 22.17, true);
  add(2.4, 23.4, true);
  add(gate, 24.8, true);
  add(gate, 27.4, true, v * 0.8);
  const c = corridor(station, exit, reverse, true);
  add(c.k * 11.5, 30, true);
  for (const [x, z] of c.pts) add(x, z, true);
  return p;
}

/** In from an exit, through the gates, down the fixed stair to a spot beside a door. */
export function inbound(
  station: string,
  reverse: boolean,
  exit: Branch,
  gate: number,
  face: Face,
  spot: number,
  v: number,
) {
  const p: Point[] = [];
  const add = (x: number, z: number, hall: boolean, speed = v) => p.push({ x, z, hall, speed });
  const c = corridor(station, exit, reverse, false);
  const pts = [...c.pts].reverse();
  add(pts[0][0], pts[0][1], true, 0);
  for (const [x, z] of pts.slice(1)) add(x, z, true);
  add(c.k * 11.5, 30.6, true);
  add(gate, 27.4, true);
  add(gate, 24.8, true, v * 0.8);
  add(1.6, 23.4, true);
  add(1.45, 22, true);
  add(1.45, MID + 0.75, true);
  add(0.9, MID + 0.6, true);
  add(RAMP, MID + 0.6, true, v * 0.75);
  add(RAMP - 1.5, MID + 0.6, false);
  add(RAMP - 2.4, SPOT[face], false);
  add(spot, SPOT[face], false);
  return p;
}

/** From the spot into the car through the door beside it. */
export function boarding(face: Face, spot: number, door: number, v: number): Point[] {
  return [
    { x: spot, z: SPOT[face], hall: false, speed: 0 },
    { x: door, z: face ? ISLAND - 1.6 : 1.6, hall: false, speed: v },
    { x: door, z: face ? ISLAND + 0.3 : -0.3, hall: false, speed: v },
  ];
}

/** Length of each segment and the time it takes. */
export function timing(p: Point[]) {
  const t = [0];
  for (let i = 1; i < p.length; i++)
    t.push(t[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z) / p[i].speed);
  return t;
}
/** Position and heading at time `s` along a route with precomputed timing. */
export function sample(p: Point[], t: number[], s: number) {
  let i = 1;
  while (i < p.length - 1 && t[i] < s) i++;
  const a = p[i - 1],
    b = p[i],
    u = Math.min(1, Math.max(0, (s - t[i - 1]) / Math.max(1e-6, t[i] - t[i - 1])));
  return {
    x: a.x + (b.x - a.x) * u,
    z: a.z + (b.z - a.z) * u,
    hall: b.hall,
    heading: Math.atan2(b.x - a.x, b.z - a.z),
    pace: b.speed,
    belt: b.speed === beltSpeed,
  };
}

/** A walk between two street stairs of a gallery, in gallery coordinates:
 * `along` from its north end, `w` across (stairs at ±18). Each walker picks a
 * new pair of stairs every trip, from a fixed sequence. */
export function galleryTrip(doors: { along: number; side: number }[], j: number, v: number, t: number) {
  const pairs = doors.flatMap((a, i) => doors.filter((_, k) => k !== i).map((b) => [a, b] as const));
  const leg = (a: { along: number; side: number }, b: { along: number; side: number }) =>
    [
      [a.along, a.side * 18],
      [a.along, a.side * 1.6],
      [a.along, b.along > a.along ? -0.75 : 0.75],
      [b.along, b.along > a.along ? -0.75 : 0.75],
      [b.along, b.side * 1.6],
      [b.along, b.side * 18],
    ] as const;
  const length = (p: ReturnType<typeof leg>) =>
    p.slice(1).reduce((n, q, i) => n + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
  // Trips follow each other with a pause up on the street between them.
  let clock = t * v + j * 41.7,
    n = Math.floor(j * 2.3);
  let period = 0;
  for (let m = 0; m < pairs.length; m++) {
    const [a, b] = pairs[((n + m) * 7 + j) % pairs.length];
    period += length(leg(a, b)) + 9;
  }
  clock %= period;
  for (let guard = 0; guard <= pairs.length; guard++) {
    const [a, b] = pairs[(n * 7 + j) % pairs.length];
    const p = leg(a, b),
      span = length(p) + 9;
    if (clock < span) {
      let d = clock;
      for (let i = 1; i < p.length; i++) {
        const s = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
        if (d <= s) {
          const u = d / s;
          return {
            along: p[i - 1][0] + (p[i][0] - p[i - 1][0]) * u,
            w: p[i - 1][1] + (p[i][1] - p[i - 1][1]) * u,
            heading: Math.atan2(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]),
            pace: v,
          };
        }
        d -= s;
      }
      return undefined;
    }
    clock -= span;
    n++;
  }
  return undefined;
}
