// Inputs of every city station plan (stationPlan.ts, ISSUES B255) from the
// entrances as placed in the game. The node scripts use the same functions on
// the placements the game wrote, so a drawing or test matches the game.
import { lines, railHub } from './network';
import { connections } from './path';
import { porch, uncovered } from './porch';
import { buildPlan, mapHeading, stacking, type ExitSpec, type Plan, type PlanInput } from './stationPlan';

export interface Placed {
  station: string;
  number: string;
  x: number;
  y: number;
  angle: number;
  widthScale?: number;
  belts?: number;
  hub?: boolean;
}
type Point = { x: number; y: number };

/** Map azimuth of face A (trains towards the first terminus): the frame whose
 * -x runs the way its near train leaves. */
export function faceFrame(centre: (s: string) => Point, station: string, line: (typeof lines)[number]) {
  const i = line.stops.indexOf(station);
  const here = centre(station),
    behind = line.stops[i - 1],
    ahead = line.stops[i + 1];
  let vx: number, vy: number;
  if (behind) [vx, vy] = [centre(behind).x - here.x, centre(behind).y - here.y];
  else [vx, vy] = [here.x - centre(ahead).x, here.y - centre(ahead).y];
  return Math.atan2(-vy, -vx);
}
const spec = (e: Placed): ExitSpec => ({
  owner: e.station,
  number: e.number,
  mx: e.x,
  my: e.y,
  angle: e.angle,
  lift: porch(e.station, e.number) === 'lift',
  belts: e.belts ?? 0,
  scale: e.widthScale ?? 1,
  open: uncovered(porch(e.station, e.number)),
});
export function planInput(station: string, entries: Placed[], centre: (s: string) => Point): PlanInput {
  const serving = lines.filter((l) => l.stops.includes(station));
  const frames = Object.fromEntries(serving.map((l) => [l.id, faceFrame(centre, station, l)]));
  const link = connections.find((k) => k.north === station || k.south === station);
  const gallery = link && {
    name: link.name,
    length: link.length,
    north: link.north === station,
    bearing: mapHeading(centre(link.south).x - centre(link.north).x, centre(link.south).y - centre(link.north).y),
    exits: entries
      .filter((e) => e.station === link.name)
      .map((e) => {
        const b = link.branches.find((b) => b.number === e.number)!;
        return { ...spec(e), along: b.along, landmark: b.landmark };
      }),
  };
  return {
    station,
    frames,
    lines: stacking[station] ?? serving.map((l) => ({ id: l.id })),
    centre: centre(station),
    exits: entries.filter((e) => e.station === station).map(spec),
    gallery,
  };
}
export const cityStations = [...new Set(lines.flatMap((l) => l.stops))].filter((s) => s !== railHub);
export function buildPlans(entries: Placed[], centre: (s: string) => Point) {
  const plans = new Map<string, Plan>();
  for (const s of cityStations) plans.set(s, buildPlan(planInput(s, entries, centre)));
  return plans;
}
