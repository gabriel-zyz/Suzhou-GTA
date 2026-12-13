export const lines = [
  { id: 1, color: '#43ae44', ends: ['木渎', '钟南街'], stops: ['养育巷', '乐桥', '临顿路', '相门'] },
  { id: 4, color: '#0088bd', ends: ['龙道浜', '同里'], stops: ['苏州火车站', '北寺塔', '察院场', '乐桥', '三元坊', '南门'] },
  { id: 5, color: '#d92d77', ends: ['太湖香山', '阳澄湖南'], stops: ['南门', '南园北路'] },
  { id: 6, color: '#02b6e3', ends: ['苏州新区火车站', '华云'], stops: ['拙政园苏博', '悬桥巷', '临顿路', '望星桥苏大'] },
];
// The station is the only permitted destination outside the moat. Line 2 has
// no second playable stop. Keep it off the list of boardable services.
export const railHub = '苏州火车站';
export const hubLine = { id: 2, color: '#de4237', ends: ['骑河', '桑田岛'], stops: [railHub] };
export type Line = (typeof lines)[number];
export const serving = (station: string) => lines.filter((l) => l.stops.includes(station));

export function interchangeAt(station: string, line: Line) {
  return station === railHub ? hubLine : serving(station).find((l) => l !== line);
}
export const stationName = (s: string) => (s.endsWith('站') || s.endsWith('通道') ? s : s + '站');

export interface Leg {
  line: Line;
  from: string;
  to: string;
  direction: number;
  stops: string[];
}
/** Fewest stops, counting a change of platform as two extra stops. Only
 * serviceable edges enter the graph, including the new 4号线 river crossing. */
export function journey(origin: string, target: string): Leg[] {
  const queue: { name: string; cost: number; legs: Leg[] }[] = [{ name: origin, cost: 0, legs: [] }];
  const visited = new Set<string>();
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const current = queue.shift()!;
    const { name, legs } = current;
    if (name === target) return legs;
    if (visited.has(name)) continue;
    visited.add(name);
    for (const line of serving(name)) {
      if (legs.at(-1)?.line === line) continue;
      const start = line.stops.indexOf(name);
      for (const direction of [1, -1]) {
        const stops = [name];
        for (let i = start + direction; i >= 0 && i < line.stops.length; i += direction) {
          const to = line.stops[i];
          stops.push(to);
          if (visited.has(to)) continue;
          const leg = { line, from: name, to, direction, stops: [...stops] };
          queue.push({ name: to, cost: current.cost + Math.abs(i - start) + (legs.length ? 2 : 0), legs: [...legs, leg] });
        }
      }
    }
  }
  return [];
}

/** Platform form per line. Every old-town stop is an island with one track on
 * each side, except the two side platforms of Line 4 at Leqiao (see
 * docs/metro-refs.md). Trains keep right, so an island lies on their left. */
export const sidePlatforms = new Set(['乐桥:4']);
/** Line 1's island at 乐桥 has two stair cores, each rising straight to one
 * of line 4's side platforms (B256): the first to face A (往龙道浜), the
 * second, turned about TWIN_X / 2, to face B (往同里). test-station-plans
 * checks this order against the plan. */
export const twinIslands: Record<string, { line: number; to: number }> = { 乐桥: { line: 1, to: 4 } };
export const platformForm = (station: string, line: Line | typeof hubLine) =>
  sidePlatforms.has(station + ':' + line.id) ? 'side' : 'island';
/** Face A is the track away from the ticket hall. Its trains run towards the
 * first terminus of the line, those of face B towards the second. */
export const faceDirection = (faceB: boolean) => (faceB ? 1 : -1);

/** The trains of one platform face, all running in the same direction. A
 * train may leave the playable area, but nobody can board it to go there. */
export class Service {
  phase: 'arrive' | 'open' | 'dwell' | 'close' | 'travel' | 'depart' = 'arrive';
  time = 0;
  aboard = false;
  station: string;
  line: Line;
  readonly direction: number;
  constructor(station: string, line: Line, direction = -1, lead = 0) {
    this.station = station;
    this.line = line;
    this.direction = direction;
    // Offset the two faces of an island: their trains rarely meet.
    this.time = -lead;
  }
  get next(): string | undefined {
    return this.line.stops[this.line.stops.indexOf(this.station) + this.direction];
  }
  get destination() {
    return this.line.ends[this.direction > 0 ? 1 : 0];
  }
  private start(phase: Service['phase']) {
    this.phase = phase;
    this.time = 0;
  }
  toggle() {
    if (this.phase !== 'dwell' || (!this.aboard && !this.next)) return;
    this.aboard = !this.aboard;
    this.time = this.aboard ? 4 : 5;
  }
  tick(dt: number) {
    this.time += dt;
    switch (this.phase) {
      case 'arrive':
        if (this.time >= 6) this.start('open');
        break;
      case 'open':
        if (this.time >= 1) this.start('dwell');
        break;
      case 'dwell':
        if (this.aboard && !this.next) this.time = 0;
        else if (this.time >= 7) this.start('close');
        break;
      case 'close':
        if (this.time >= 1) this.start(this.aboard ? 'travel' : 'depart');
        break;
      case 'travel':
        if (this.time >= 22) {
          this.station = this.next!;
          this.start('open');
        }
        break;
      case 'depart':
        if (this.time >= 6) {
          this.start('arrive');
          // Headway before the following train enters the station.
          this.time = -8;
        }
    }
  }
}
/** Both faces of the island that serves a line at a station. */
export function faces(station: string, line: Line, lead = 9): [Service, Service] {
  return [new Service(station, line, -1), new Service(station, line, 1, lead)];
}

/** Stops on the band over the screen doors, left to right. Its arrow points
 * left, so the stop the train runs towards must be on the left (B254). */
export const bandOrder = (stops: string[], direction: number) => (direction > 0 ? [...stops].reverse() : [...stops]);
