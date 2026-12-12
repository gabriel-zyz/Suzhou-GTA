import { L, place } from '../lang';
import type { Minimap, MetroMap } from '../minimap';
import { journey, lines, railHub, stationName, type Service, type Leg } from './network';
import type { Entrance } from './entrance';

type Point = { x: number; y: number };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const label = (s: string) => L(stationName(s), place(s));
const cityStops = new Set(lines.flatMap((l) => l.stops));
const term = (l: Leg) => l.line.ends[l.direction > 0 ? 1 : 0];
const board = (l: Leg) => L(l.line.id + ' 号线往' + term(l), 'Line ' + l.line.id + ' towards ' + place(term(l)));

/** The overview shows one point per station. Zooming in reveals each
 * accessible entrance, including independent exits along the two galleries. */
export class MetroGuide {
  private diagram: MetroMap = { stops: new Map(), links: lines };
  private stops: Entrance[];
  private trip?: { from: Entrance; to: Entrance; waypoint: Point };
  constructor(
    private map: Minimap,
    entries: Entrance[],
  ) {
    this.stops = entries.filter((e) => cityStops.has(e.station));
    for (const name of cityStops) {
      const at = this.stops.filter((e) => e.station === name);
      if (!at.length) continue;
      const centre = { x: 0, y: 0 };
      for (const e of at) {
        centre.x += e.x / at.length;
        centre.y += e.y / at.length;
      }
      const origin =
        name === railHub
          ? at.find((e) => e.number === '4')!
          : at.reduce((a, b) => (distance(a, centre) < distance(b, centre) ? a : b));
      const icon = map.icons.find((i) => i.kind === 'metro' && i.x === origin.x && i.y === origin.y)!;
      this.diagram.stops.set(name, { ...centre, icon });
    }
    map.metro = this.diagram;
  }

  /** Same station coordinates for the route, the train and the walking marker. */
  centre(name: string): Point {
    return this.diagram.stops.get(name)!;
  }

  private nearest(p: Point, hub: boolean, entry: boolean) {
    let best = Infinity,
      selected: Entrance | undefined;
    for (const e of this.stops) {
      if ((e.station === railHub) !== hub) continue;
      // The outlet to arrivals at 3 is inbound only. Route to the other
      // south stairs when leaving, even when the pin was placed on 3.
      if (hub && !entry && e.number === '3') continue;
      const d = distance(e, p);
      if (d < best) {
        selected = e;
        best = d;
      }
    }
    return selected;
  }
  clear() {
    this.trip = undefined;
    this.map.routeHint = '';
  }
  plan(a: Point, b: Point, fromStation: boolean, toStation: boolean, active?: Service) {
    this.clear();
    const from = active ? this.stops.find((e) => e.station === active.station) : this.nearest(a, fromStation, true);
    const to = this.nearest(b, toStation, false);
    if (!from || !to) return;
    const legs = journey(from.station, to.station);
    if (!legs.length && from.station !== to.station) return;
    this.trip = { from, to, waypoint: b };
    const line = [from.station, ...legs.flatMap((l) => l.stops.slice(1))];
    const path = line.flatMap((name) => {
      const p = this.diagram.stops.get(name)!;
      return [p.x, p.y];
    });
    const steps = [label(from.station)];
    for (const leg of legs) {
      steps.push(L(leg.line.id + ' 号线', 'Line ' + leg.line.id), label(leg.to));
    }
    this.map.routeHint = steps.join(' → ') + L(' ' + to.number + ' 口', ' Exit ' + to.number);
    return { from, to, path };
  }
  instruction(s: Service) {
    if (!this.trip || this.map.target !== this.trip.waypoint) return '';
    const { to } = this.trip;
    if (s.station === to.station) {
      if (s.aboard && s.phase === 'travel') return '';
      return L(
        '目的地  ' + label(to.station) + '  ' + to.number + ' 口',
        'Destination   ' + label(to.station) + '   Exit ' + to.number,
      );
    }
    const next = journey(s.station, to.station)[0];
    if (!next) return '';
    if (s.aboard) {
      if (next.line !== s.line || next.direction !== s.direction)
        return L('下一站下车换乘', 'Change trains at the next stop');
      return label(next.to) + L('下车', '  ·  Alight here');
    }
    return board(next) + '  →  ' + label(next.to);
  }
}
