import * as THREE from 'three';
import { WATER_LEVEL } from './terrain';
import { STATION_Y } from './surfaceLevels';
import { Geo, SIGNS, stationSigns, type SignKind } from './station';
import type { StationData } from './types';
import { DRIVING_CAB, HERO_LOOK, randomLook, type FigureBatch, type Look, type Pose } from '../people/figures';
import { BODY } from '../people/body';

// The free ferry between 南广场码头 and 平门码头 (快速水上巴士接驳航线, ISSUES B74): since May 2025 the 名城集团's boats
// cross the moat from the station's square to the old town's north gate, about 3 minutes, every half hour, free (扬子晚报
// 2026-07, 名城苏州 2025-05: 24- or 32-seat electric boats or painted pleasure boats). Two boats go round: out of
// 南广场码头 east and round to come alongside 平门码头 from the east, out of there round to the north and back along
// the near bank (scripts/lib/stationSquare.mjs lays the round). The only way between the square and the town.
//
// The boats are the moat's painted boats (photos 2024-2026): a hull lacquered red-brown, a cabin of red posts and
// lattice with windows all round under a curved grey roof, the fleet's name board at its front, an open deck at the bow
// with the gate in its rail. They have mass: they gather way and lose it slowly, can't turn on the spot, slide a
// little through a turn and heel out of it, and come alongside at a crawl.
//
// The timetable keeps the game's clock (a second a minute, ROADMAP phase 0): half an hour at the landing, then off.

/** The boat: overall length and beam, hull depth, deck height above the keel, how deep it sits. */
const BOAT = { l: 12.4, b: 3.3, depth: 1.15, deck: 1.0, draft: 0.45 };
/** Where the gate in the bow rail is (m forward of the middle, port side), and the captain's seat. */
const GATE = 4.6;
/** Under way: top speed (m/s, about 8 km/h), how quickly it gathers way and loses it, the sideways pull it can take in a turn. */
const V_MAX = 2.3, ACCEL = 0.22, DECEL = 0.3, A_LAT = 0.22;
/** The last half metre in to the berth, at a crawl, the fenders taking the rest. */
const CREEP = 0.2;
/** Half an hour at the landing on the game's clock (1 s a minute). */
const DWELL = 30;
/** The first and last crossings (minutes since midnight, game time; ISSUES B74). */
const FIRST = 9 * 60, LAST = 17 * 60 + 30;
const SEATED: Pose = { ...DRIVING_CAB, armL: -0.35, armR: -0.35, elbowL: -1.2, elbowR: -1.2, head: 0.1 };

interface Route { pts: number[]; cum: number[]; length: number }

function routeOf(flat: number[]): Route {
  const cum = [0];
  for (let i = 2; i < flat.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(flat[i] - flat[i - 2], flat[i + 1] - flat[i - 1]));
  return { pts: flat, cum, length: cum[cum.length - 1] };
}

/** Point and unit tangent at distance s along the route. */
function sample(r: Route, s: number, out: number[]): number[] {
  s = Math.min(Math.max(s, 0), r.length);
  let i = 0;
  while (i < r.cum.length - 2 && r.cum[i + 1] < s) i++;
  const L = r.cum[i + 1] - r.cum[i] || 1, t = (s - r.cum[i]) / L;
  const ax = r.pts[i * 2], ay = r.pts[i * 2 + 1], bx = r.pts[i * 2 + 2], by = r.pts[i * 2 + 3];
  out[0] = ax + (bx - ax) * t;
  out[1] = ay + (by - ay) * t;
  out[2] = (bx - ax) / L;
  out[3] = (by - ay) / L;
  return out;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Signed curvature at s (1/m, + turning left), over a few metres either side. */
function curvature(r: Route, s: number, tmp: number[]): number {
  const d = 2.5;
  sample(r, s - d, tmp);
  const a0 = Math.atan2(tmp[3], tmp[2]);
  sample(r, s + d, tmp);
  const a1 = Math.atan2(tmp[3], tmp[2]);
  return wrap(a1 - a0) / (2 * d);
}

export interface FerryBoat {
  /** Index of the route it is on (under way) or takes next (alongside): 0 南广场→平门, 1 平门→南广场. */
  route: 0 | 1;
  docked: boolean;
  /** Seconds left alongside before it casts off. */
  wait: number;
  s: number;
  speed: number;
  x: number;
  y: number;
  /** Map angle of the bow (from east, anticlockwise). */
  angle: number;
  roll: number;
  pitch: number;
  bob: number;
  /** Who sits where (seat index), for this crossing. */
  aboard: { seat: number; look: Look }[];
  captain: Look;
  no: number;
}

const DOCK_NAMES = ['南广场码头', '平门码头'] as const;

/** Seats in rows of four either side of the aisle, the cabin's local (x across, z forward), facing forward. */
const SEATS: [number, number][] = [];
for (let z = -3.9; z <= 2.4; z += 0.9) for (const x of [-1.05, -0.55, 0.55, 1.05]) SEATS.push([x, z]);

export class Ferry {
  readonly group = new THREE.Group();
  readonly boats: FerryBoat[] = [];
  private readonly routes: [Route, Route];
  private readonly meshes: THREE.Group[] = [];
  /** Walls of the landings' rails ([x0, y0, x1, y1, top] each). */
  readonly colliders: number[] = [];
  /** Where each landing's gate is (where the boat's gate comes), and its berth: map points. */
  readonly gates: { x: number; y: number; inX: number; inY: number }[] = [];
  private readonly tmp = [0, 0, 0, 0];
  private readonly m = new THREE.Matrix4();
  private readonly seat = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly p = new THREE.Vector3();
  private time = 0;
  /** The boat the player sits in (index), or -1. */
  riding = -1;
  /** The game's clock (minutes since midnight, world/clock.ts): the boats run 9:00-17:30 by it. */
  clock: (() => number) | null = null;
  /** Rowed boats under way (world/boats.ts), given way to. */
  others: (() => { x: number; y: number }[]) | null = null;

  constructor(private readonly data: StationData, private readonly figures: FigureBatch, anisotropy: number) {
    this.group.name = 'ferry';
    this.routes = [routeOf(data.routes[0]), routeOf(data.routes[1])];
    const docks = this.group;
    docks.add(this.buildLandings(anisotropy));
    // Two boats: one alongside 南广场码头, one at 平门码头, going round the same way.
    const look = (seed: number) => { let a = seed; return () => ((a = (a * 16807) % 2147483647) / 2147483647); };
    for (let k = 0; k < 2; k++) {
      const r = look(91 + k * 17);
      const route = k === 0 ? 0 : 1;
      // Alongside where the other route ends.
      const prev = this.routes[route === 0 ? 1 : 0];
      sample(prev, prev.length, this.tmp);
      const boat: FerryBoat = {
        route, docked: true, wait: k === 0 ? 12 : 26, s: 0, speed: 0, x: this.tmp[0], y: this.tmp[1], angle: Math.atan2(this.tmp[3], this.tmp[2]),
        roll: 0, pitch: 0, bob: k * 2.1, aboard: [], captain: randomLook(r, 'rower'), no: k === 0 ? 76 : 81,
      };
      this.fill(boat, r);
      this.boats.push(boat);
      const mesh = this.buildBoat(boat.no, anisotropy);
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
  }

  /** Who is aboard for the next crossing: a dozen or so of the town's people, never the seat the player takes. */
  private fill(b: FerryBoat, r: () => number = Math.random): void {
    b.aboard = [];
    const n = 6 + Math.floor(r() * 10);
    const free = SEATS.map((_, i) => i).filter((i) => i !== PLAYER_SEAT);
    for (let k = 0; k < n && free.length; k++) {
      const j = Math.floor(r() * free.length);
      b.aboard.push({ seat: free[j], look: randomLook(r) });
      free.splice(j, 1);
    }
  }

  /** Name of the landing a route starts from / goes to. */
  static from(route: 0 | 1): string { return DOCK_NAMES[route]; }
  static to(route: 0 | 1): string { return DOCK_NAMES[1 - route]; }

  /** Minutes till the first crossing of the morning (`late` minutes after nine) if the boats aren't running now, else 0. */
  offHours(late = 0): number {
    const now = this.clock?.();
    if (now === undefined) return 0;
    const first = FIRST + late;
    if (now >= first && now < LAST) return 0;
    return (first - now + 1440) % 1440;
  }

  /**
   * The boat the player sits in, waiting out the night at its landing: put on to a few seconds before it
   * goes (ISSUES P49's skipping, for the first crossing). The minutes skipped, for the clock; 0 if it isn't.
   */
  hurry(): number {
    const b = this.boats[this.riding];
    if (!b?.docked || b.wait < 20) return 0;
    const skipped = b.wait - 3;
    for (const o of this.boats) if (o.docked) o.wait = Math.max(3, o.wait - skipped);
    return skipped;
  }

  /** Index of the landing (0 南广场, 1 平门) a docked boat lies at. */
  private dockOf(b: FerryBoat): 0 | 1 { return b.route; }

  update(dt: number, eye: THREE.Vector3): void {
    this.time += dt;
    const others = this.others?.() ?? [];
    this.boats.forEach((b, i) => {
      b.bob += dt;
      if (b.docked) {
        b.wait -= dt;
        b.speed = 0;
        b.roll *= Math.exp(-dt);
        b.pitch *= Math.exp(-dt);
        if (b.wait <= 0) {
          // Out of hours (ISSUES B74: 9:00-17:30) it lies alongside till the morning's first crossing,
          // the other boat a quarter of an hour after; a game minute is a second.
          const off = this.offHours(b.route === 0 ? 0 : 15);
          if (off > 0) b.wait = off;
          else { b.docked = false; b.s = 0; }
        }
      } else {
        const r = this.routes[b.route];
        const left = r.length - b.s;
        // Slow enough to stop at the berth (creeping the last of it in to the fenders), and for the bends ahead;
        // give way to a rowed boat in the way.
        let want = Math.max(Math.min(V_MAX, Math.sqrt(2 * DECEL * left)), left > 0.05 ? CREEP : 0);
        for (let a = 0; a <= 18; a += 3) {
          const k = Math.abs(curvature(r, b.s + a, this.tmp));
          if (k > 1e-3) want = Math.min(want, Math.sqrt(A_LAT / k) + a * 0.05);
        }
        const fx = Math.cos(b.angle), fy = Math.sin(b.angle);
        for (const o of others) {
          const dx = o.x - b.x, dy = o.y - b.y, ahead = dx * fx + dy * fy, side = Math.abs(-dx * fy + dy * fx);
          if (ahead > 0 && ahead < 14 && side < 4) want = Math.min(want, Math.max(0, (ahead - 7) * 0.3));
        }
        // The other boat, if it is ahead on the round.
        const o = this.boats[1 - i];
        {
          const dx = o.x - b.x, dy = o.y - b.y, ahead = dx * fx + dy * fy, side = Math.abs(-dx * fy + dy * fx);
          if (ahead > 0 && ahead < 25 && side < 5) want = Math.min(want, Math.max(0, (ahead - 15) * 0.3));
        }
        const before = b.speed;
        b.speed += THREE.MathUtils.clamp(want - b.speed, -DECEL * dt, ACCEL * dt);
        b.s = Math.min(r.length, b.s + b.speed * dt);
        const accel = dt > 0 ? (b.speed - before) / dt : 0;
        sample(r, b.s, this.tmp);
        b.x = this.tmp[0];
        b.y = this.tmp[1];
        const k = curvature(r, b.s, this.tmp.slice());
        // The bow points a little into the turn as the stern slides out; it heels out of it; it squats as it gathers way.
        const target = Math.atan2(this.tmp[3], this.tmp[2]) + THREE.MathUtils.clamp(b.speed * k * 1.1, -0.14, 0.14);
        b.angle += wrap(target - b.angle) * Math.min(1, dt * 2.2);
        b.roll += (THREE.MathUtils.clamp(-b.speed * b.speed * k * 0.35, -0.06, 0.06) - b.roll) * Math.min(1, dt * 1.5);
        b.pitch += (THREE.MathUtils.clamp(-accel * 0.08, -0.02, 0.02) - b.pitch) * Math.min(1, dt * 2);
        if (r.length - b.s < 0.05) {
          // Alongside: tied up for the dwell, the passengers off and the next lot on.
          b.docked = true;
          b.wait = DWELL;
          b.route = b.route === 0 ? 1 : 0;
          b.speed = 0;
          this.fill(b);
        }
      }
      this.place(i, eye);
    });
  }

  /** The boat's matrix (map x, y; heights) into the mesh, and its people into the figures. */
  private place(i: number, eye: THREE.Vector3): void {
    const b = this.boats[i], mesh = this.meshes[i];
    const z = WATER_LEVEL - BOAT.draft + Math.sin(b.bob * 1.4) * 0.025;
    this.e.set(b.pitch + Math.sin(b.bob * 0.9) * 0.006, b.angle + Math.PI / 2, b.roll + Math.sin(b.bob * 1.1) * 0.01);
    mesh.position.set(b.x, z, -b.y);
    mesh.quaternion.setFromEuler(this.e);
    mesh.updateMatrix();
    mesh.updateMatrixWorld(true);
    if (eye.distanceToSquared(this.p.set(b.x, z, -b.y)) > 160 * 160) return;
    this.m.compose(this.p, this.q.setFromEuler(this.e), this.one);
    const sit = (x: number, zz: number, look: Look, pose: Pose) => {
      this.seat.makeTranslation(x, BOAT.deck + 0.45 - BODY.hipY + 0.02, zz);
      this.figures.add(this.seat.premultiply(this.m), look, pose);
    };
    sit(-1.0, 3.15, b.captain, DRIVING_CAB);
    for (const a of b.aboard) sit(SEATS[a.seat][0], SEATS[a.seat][1], a.look, SEATED);
    if (this.riding === i) sit(SEATS[PLAYER_SEAT][0], SEATS[PLAYER_SEAT][1], HERO_LOOK, SEATED);
  }

  /** A boat alongside the landing the player stands at, its gate within reach: which, and how long till it goes. */
  boardable(x: number, y: number, z: number, reach = 3.2): { boat: number; wait: number; to: string } | null {
    if (z > STATION_Y.pontoon + 0.6) return null;
    for (let i = 0; i < this.boats.length; i++) {
      const b = this.boats[i];
      if (!b.docked || b.wait < 1.5) continue;
      const g = this.gates[this.dockOf(b)];
      if (Math.hypot(g.inX - x, g.inY - y) < reach) return { boat: i, wait: b.wait, to: Ferry.to(b.route) };
    }
    return null;
  }

  /** The next boat to leave a landing (0 南广场, 1 平门) and how long till then, if one lies there. */
  waitingAt(dock: 0 | 1): FerryBoat | null {
    return this.boats.find((b) => b.docked && b.route === dock) ?? null;
  }

  board(i: number): void {
    this.riding = i;
  }

  /** The player steps off: onto the landing by the gate, facing the land. Null if the boat isn't alongside. */
  alight(): { x: number; y: number; z: number; heading: number } | null {
    const b = this.boats[this.riding];
    if (!b?.docked) return null;
    const g = this.gates[this.dockOf(b)];
    this.riding = -1;
    // Map angle toward the land (from the gate in toward the pontoon's middle) as the player's scene heading.
    return { x: g.inX, y: g.inY, z: STATION_Y.pontoon, heading: Math.atan2(g.inX - g.x, -(g.inY - g.y)) };
  }

  /** Whether the boat the player is on could be put straight across (ISSUES P49): under way, with the other boat not lying at the landing it's going to. */
  canSkip(): boolean {
    const b = this.boats[this.riding];
    if (!b || b.docked) return false;
    const o = this.boats[1 - this.riding];
    return !(o.docked && this.dockOf(o) === 1 - b.route);
  }

  /**
   * Straight across to the other side (the crossing skipped, ISSUES P49): both boats run on together
   * till this one is alongside, so they keep taking turns as they did (putting just this one there would
   * have it back out early on the same way as the other, catching it up).
   */
  /** Runs the crossing on to the far side; how long that took (s), 0 if it couldn't (the clock goes on as much, ISSUES B124). */
  skip(): number {
    if (!this.canSkip()) return 0;
    const b = this.boats[this.riding];
    // (Seen from nowhere: no one drawn while it runs on.)
    const away = new THREE.Vector3(1e7, 0, 1e7);
    let k = 0;
    for (; k < 6000 && !b.docked; k++) this.update(0.1, away);
    return b.docked ? Math.max(0.1, k * 0.1) : 0;
  }

  /** The boat the player rides: where, which way (scene heading) and how fast; where it goes and how long till it does. */
  ride(): { x: number; y: number; z: number; heading: number; speed: number; docked: boolean; at: string; to: string; wait: number; left: number } | null {
    const b = this.boats[this.riding];
    if (!b) return null;
    const r = this.routes[b.route];
    return {
      x: b.x, y: b.y, z: WATER_LEVEL - BOAT.draft + BOAT.deck, heading: b.angle + Math.PI / 2, speed: b.speed, docked: b.docked,
      at: b.docked ? Ferry.from(b.route) : '', to: Ferry.to(b.route), wait: b.wait, left: b.docked ? r.length : r.length - b.s,
    };
  }

  // ---------- the landings ----------

  private buildLandings(anisotropy: number): THREE.Group {
    const g = new THREE.Group();
    g.name = 'landings';
    const steel = new Geo(), deck = new Geo(), red = new Geo(), sign = new Geo();
    const atlas = stationSigns(anisotropy);
    const V = (x: number, y: number, h: number): [number, number, number] => [x, h, -y];
    const C = (hex: string) => new THREE.Color(hex);
    const grey = C('#8e959b'), dark = C('#3e4246'), deckC = C('#5f6468'), edge = C('#c8b25a'), white = C('#eeeeea'), rope = C('#b0372c');
    const top = STATION_Y.pontoon, bottom = WATER_LEVEL - 0.15;
    const quad = (geo: Geo, a: number[], b: number[], c: number[], d: number[], color: THREE.Color, uv?: [number, number][]) =>
      geo.quad(a as [number, number, number], b as [number, number, number], c as [number, number, number], d as [number, number, number], color, uv);
    const post = (x: number, y: number, h0: number, h1: number, r = 0.05, color = grey) => {
      for (const [dx, dy, ex, ey] of [[-r, -r, r, -r], [r, -r, r, r], [r, r, -r, r], [-r, r, -r, -r]]) quad(steel, V(x + dx, y + dy, h0), V(x + ex, y + ey, h0), V(x + ex, y + ey, h1), V(x + dx, y + dy, h1), color);
    };
    const rail = (a: [number, number], b: [number, number], h0: number, h1: number, top: number) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 0.2) return;
      const n = Math.max(1, Math.round(L / 1.6));
      for (let k = 0; k <= n; k++) post(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, h0 + ((h1 - h0) * k) / n, h0 + ((h1 - h0) * k) / n + 1.1);
      for (const hh of [1.05, 0.55]) {
        quad(steel, V(a[0], a[1], h0 + hh), V(b[0], b[1], h1 + hh), V(b[0], b[1], h1 + hh + 0.06), V(a[0], a[1], h0 + hh + 0.06), grey);
      }
      this.colliders.push(a[0], a[1], b[0], b[1], top);
    };
    this.data.docks.forEach((d, di) => {
      const ux = Math.cos(d.a), uy = Math.sin(d.a), nx = -uy, ny = ux;
      const P = (a: number, w: number): [number, number] => [d.x + ux * a + nx * w, d.y + uy * a + ny * w];
      const hl = d.l / 2, hw = d.w / 2;
      // The steel pontoon on its floats.
      const c = [P(-hl, -hw), P(hl, -hw), P(hl, hw), P(-hl, hw)];
      quad(deck, V(...c[0], top), V(...c[1], top), V(...c[2], top), V(...c[3], top), deckC, [[0, 0], [d.l / 2, 0], [d.l / 2, d.w / 2], [0, d.w / 2]]);
      for (let k = 0; k < 4; k++) quad(steel, V(...c[k], bottom), V(...c[(k + 1) % 4], bottom), V(...c[(k + 1) % 4], top), V(...c[k], top), dark);
      // A yellow line round its edge.
      for (let k = 0; k < 4; k++) {
        const a = c[k], b = c[(k + 1) % 4], ix = (d.x - a[0]) * 0.02, iy = (d.y - a[1]) * 0.02, jx = (d.x - b[0]) * 0.02, jy = (d.y - b[1]) * 0.02;
        quad(deck, V(a[0], a[1], top + 0.01), V(b[0], b[1], top + 0.01), V(b[0] + jx, b[1] + jy, top + 0.01), V(a[0] + ix, a[1] + iy, top + 0.01), edge);
      }
      // Which side the boats lie: where the ferry comes alongside (its berth at the end of the run in), else away
      // from the gangway (the other boats' landing).
      const [gx0, gy0, gx1, gy1] = d.g;
      const route = di === 0 ? this.routes[1] : di === 1 ? this.routes[0] : null;
      let waterSide = -(Math.sign((gx0 - d.x) * nx + (gy0 - d.y) * ny) || 1);
      if (route) {
        sample(route, route.length, this.tmp);
        waterSide = Math.sign((this.tmp[0] - d.x) * nx + (this.tmp[1] - d.y) * ny) || 1;
      }
      const waterW = waterSide * hw, landSide = -waterSide;
      // The gate in the rail where a boat's gate comes: from the boat lying there at the end of its run in.
      let gateA = 0;
      if (route) {
        const bx = this.tmp[0] + this.tmp[2] * GATE, by = this.tmp[1] + this.tmp[3] * GATE;
        gateA = THREE.MathUtils.clamp((bx - d.x) * ux + (by - d.y) * uy, -hl + 2, hl - 2);
        const [gx, gy] = P(gateA, waterW), [ix, iy] = P(gateA, waterW * 0.4);
        this.gates[di] = { x: gx, y: gy, inX: ix, inY: iy };
      }
      // Where the gangway comes onto the pontoon: on a long side (along it, a) or at an end (across it, w).
      const ga = (gx1 - d.x) * ux + (gy1 - d.y) * uy, gw = (gx1 - d.x) * nx + (gy1 - d.y) * ny;
      const atEnd = Math.abs(ga) > hl - 1.5;
      // Rails all round but for the gangway and the gate.
      const along = (w: number, gaps: number[]) => {
        let a = -hl;
        for (const gp of gaps.sort((p, q) => p - q)) { rail(P(a, w), P(gp - 1.6, w), top, top, top + 1.1); a = gp + 1.6; }
        rail(P(a, w), P(hl, w), top, top, top + 1.1);
      };
      const across = (a: number, gaps: number[]) => {
        let w = -hw;
        for (const gp of gaps.sort((p, q) => p - q)) { if (gp - 1.4 > w) rail(P(a, w), P(a, gp - 1.4), top, top, top + 1.1); w = gp + 1.4; }
        if (hw > w) rail(P(a, w), P(a, hw), top, top, top + 1.1);
      };
      along(landSide * hw, atEnd ? [] : [ga]);
      along(waterW, route ? [gateA] : []);
      across(-hl, atEnd && ga < 0 ? [gw] : []);
      across(hl, atEnd && ga > 0 ? [gw] : []);
      // Bollards along the water side, life rings on the rails.
      for (const a of [-hl + 1.2, hl - 1.2]) { const [x, y] = P(a, waterW * 0.85); post(x, y, top, top + 0.45, 0.13, dark); }
      for (const a of [-hl * 0.5, hl * 0.5]) {
        const [x, y] = P(a, landSide * (hw + 0.04));
        // A red and white ring hung on the rail's outside.
        for (let k = 0; k < 8; k++) {
          const t0 = (k / 8) * Math.PI * 2, t1 = ((k + 1) / 8) * Math.PI * 2;
          const p0 = [x + ux * Math.cos(t0) * 0.33, y + uy * Math.cos(t0) * 0.33, top + 0.75 + Math.sin(t0) * 0.33];
          const p1 = [x + ux * Math.cos(t1) * 0.33, y + uy * Math.cos(t1) * 0.33, top + 0.75 + Math.sin(t1) * 0.33];
          const q0 = [x + ux * Math.cos(t0) * 0.22, y + uy * Math.cos(t0) * 0.22, top + 0.75 + Math.sin(t0) * 0.22];
          const q1 = [x + ux * Math.cos(t1) * 0.22, y + uy * Math.cos(t1) * 0.22, top + 0.75 + Math.sin(t1) * 0.22];
          quad(red, V(p0[0], p0[1], p0[2]), V(p1[0], p1[1], p1[2]), V(q1[0], q1[1], q1[2]), V(q0[0], q0[1], q0[2]), k % 2 ? white : rope);
        }
      }
      // The gangway: a steel ramp down from the walk, rails both sides.
      const L = Math.hypot(gx1 - gx0, gy1 - gy0), ax = (gx1 - gx0) / L, ay = (gy1 - gy0) / L, bx = -ay * 1.1, by = ax * 1.1;
      quad(deck, V(gx0 + bx, gy0 + by, STATION_Y.walk + 0.02), V(gx0 - bx, gy0 - by, STATION_Y.walk + 0.02), V(gx1 - bx, gy1 - by, top + 0.02), V(gx1 + bx, gy1 + by, top + 0.02), deckC, [[0, 0], [1, 0], [1, L / 2], [0, L / 2]]);
      for (const sd of [1, -1]) rail([gx0 + bx * sd * 1.05, gy0 + by * sd * 1.05], [gx1 + bx * sd * 1.05, gy1 + by * sd * 1.05], STATION_Y.walk, top, STATION_Y.walk + 1.1);
      // At the top of the gangway: the timetable on a post; 平门's name board over its steps.
      if (d.n) {
        const tx = gx0 - ax * 0.6 + bx * 1.7, ty = gy0 - ay * 0.6 + by * 1.7;
        post(tx, ty, 0, 1.0, 0.05, dark);
        const T = SIGNS.timetable, [u0, v0, du, dv] = atlas.rect.timetable;
        const fx = -ay, fy = ax;
        sign.quad(V(tx - fx * T.w / 2, ty - fy * T.w / 2, 1.0), V(tx + fx * T.w / 2, ty + fy * T.w / 2, 1.0), V(tx + fx * T.w / 2, ty + fy * T.w / 2, 1.0 + T.h), V(tx - fx * T.w / 2, ty - fy * T.w / 2, 1.0 + T.h),
          white, [[u0, v0], [u0 + du, v0], [u0 + du, v0 + dv], [u0, v0 + dv]]);
        this.colliders.push(tx - 0.1, ty, tx + 0.1, ty, 2.7);
      }
      if (d.n === '平门码头') {
        const k: SignKind = 'pingmen', T = SIGNS[k], [u0, v0, du, dv] = atlas.rect[k];
        const mx = (gx0 + gx1) / 2, my = (gy0 + gy1) / 2, fx = -ay, fy = ax;
        for (const sd of [1, -1]) post(mx + bx * sd * 1.15, my + by * sd * 1.15, -0.4, 2.8, 0.06, dark);
        // Lettered both ways: to the water and to the gate.
        for (const sd of [1, -1]) {
          const ox = ax * 0.04 * sd, oy = ay * 0.04 * sd, ex = fx * sd, ey = fy * sd;
          sign.quad(V(mx + ox - ex * T.w / 2, my + oy - ey * T.w / 2, 2.4), V(mx + ox + ex * T.w / 2, my + oy + ey * T.w / 2, 2.4), V(mx + ox + ex * T.w / 2, my + oy + ey * T.w / 2, 2.4 + T.h), V(mx + ox - ex * T.w / 2, my + oy - ey * T.w / 2, 2.4 + T.h),
            white, [[u0, v0], [u0 + du, v0], [u0 + du, v0 + dv], [u0, v0 + dv]]);
        }
      }
    });
    const mat = (map?: THREE.Texture) => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, map: map ?? null });
    for (const [geo, name, map] of [[steel, 'landing-steel'], [deck, 'landing-deck'], [red, 'landing-rings'], [sign, 'landing-signs', atlas.texture]] as [Geo, string, THREE.Texture?][]) {
      const m = geo.mesh(mat(map), name);
      if (m) g.add(m);
    }
    return g;
  }

  // ---------- the boat ----------

  private buildBoat(no: number, anisotropy: number): THREE.Group {
    const g = new THREE.Group();
    g.name = 'ferry-boat';
    g.matrixAutoUpdate = false;
    const hull = new Geo(), wood = new Geo(), glass = new Geo(), roof = new Geo(), board = new Geo();
    const C = (hex: string) => new THREE.Color(hex);
    const lacquer = C('#6e2a1f'), red = C('#8f2c20'), black = C('#1c1b1a'), gold = C('#c39a45'), timber = C('#7a4a2c'), seatC = C('#8a5a34'),
      glassC = C('#7d939c'), roofC = C('#3d4146'), deckC = C('#6d5640'), white = C('#e9e4d8');
    // Local: x across (+x to port, the left looking forward), y up from the keel, z forward. Scene vectors as they are.
    const V = (x: number, y: number, z: number): [number, number, number] => [x, y, z];
    // ----- hull: stations along it, half beam and sheer -----
    const L2 = BOAT.l / 2;
    const st: [number, number, number][] = [[-L2, 0.82, 1.15], [-L2 + 0.6, 0.98, 1.12], [-3, 1.0, 1.1], [0, 1.0, 1.1], [3, 0.98, 1.13], [4.6, 0.86, 1.2], [5.5, 0.6, 1.28], [6.0, 0.3, 1.34], [L2, 0.04, 1.38]];
    const hb = BOAT.b / 2;
    for (let k = 0; k + 1 < st.length; k++) {
      const [z0, w0, t0] = st[k], [z1, w1, t1] = st[k + 1];
      for (const sd of [-1, 1]) {
        // Topsides above the black boot-top, the bottom below.
        hull.quad(V(sd * hb * w0, 0.55, z0), V(sd * hb * w1, 0.55, z1), V(sd * hb * w1, t1, z1), V(sd * hb * w0, t0, z0), lacquer);
        hull.quad(V(sd * hb * w0 * 0.92, 0.12, z0), V(sd * hb * w1 * 0.92, 0.12, z1), V(sd * hb * w1, 0.55, z1), V(sd * hb * w0, 0.55, z0), black);
        hull.quad(V(0, 0, z0), V(0, 0, z1), V(sd * hb * w1 * 0.92, 0.12, z1), V(sd * hb * w0 * 0.92, 0.12, z0), black);
        // The gilt line under the gunwale.
        hull.quad(V(sd * hb * w0 * 1.005, t0 - 0.12, z0), V(sd * hb * w1 * 1.005, t1 - 0.12, z1), V(sd * hb * w1 * 1.005, t1 - 0.06, z1), V(sd * hb * w0 * 1.005, t0 - 0.06, z0), gold);
      }
      // The deck.
      wood.quad(V(-hb * w0, BOAT.deck, z0), V(hb * w0, BOAT.deck, z0), V(hb * w1, BOAT.deck, z1), V(-hb * w1, BOAT.deck, z1), deckC);
    }
    // Transom.
    hull.quad(V(-hb * st[0][1], 0.12, -L2), V(hb * st[0][1], 0.12, -L2), V(hb * st[0][1], st[0][2], -L2), V(-hb * st[0][1], st[0][2], -L2), lacquer);
    // ----- cabin: red posts, lattice panels below, windows, a lattice frieze, from z -4.6 to 3.5 -----
    const c0 = -4.6, c1 = 3.5, cw = hb * 0.94, low = BOAT.deck + 0.82, winTop = BOAT.deck + 1.72, eave = BOAT.deck + 2.05;
    const box = (geo: Geo, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: THREE.Color) => {
      geo.quad(V(x0, y0, z1), V(x1, y0, z1), V(x1, y1, z1), V(x0, y1, z1), color);
      geo.quad(V(x1, y0, z0), V(x0, y0, z0), V(x0, y1, z0), V(x1, y1, z0), color);
      geo.quad(V(x0, y0, z0), V(x0, y0, z1), V(x0, y1, z1), V(x0, y1, z0), color);
      geo.quad(V(x1, y0, z1), V(x1, y0, z0), V(x1, y1, z0), V(x1, y1, z1), color);
      geo.quad(V(x0, y1, z1), V(x1, y1, z1), V(x1, y1, z0), V(x0, y1, z0), color);
    };
    for (const sd of [-1, 1]) {
      const x = sd * cw;
      wood.quad(V(x, BOAT.deck, c0), V(x, BOAT.deck, c1), V(x, low, c1), V(x, low, c0), red);
      glass.quad(V(x, low, c0), V(x, low, c1), V(x, winTop, c1), V(x, winTop, c0), glassC);
      wood.quad(V(x, winTop, c0), V(x, winTop, c1), V(x, eave, c1), V(x, eave, c0), red);
      for (let z = c0; z <= c1 + 0.01; z += (c1 - c0) / 7) box(wood, x - 0.07, x + 0.07, BOAT.deck, eave, z - 0.07, z + 0.07, red);
      // Lattice in the frieze, gilt.
      for (let z = c0 + 0.3; z < c1; z += 0.45) wood.quad(V(x * 1.003, winTop + 0.08, z - 0.12), V(x * 1.003, winTop + 0.08, z + 0.12), V(x * 1.003, eave - 0.08, z + 0.12), V(x * 1.003, eave - 0.08, z - 0.12), gold);
    }
    // Front and back: windows either side of a door at the front, all glass at the back.
    for (const [z, door] of [[c1, true], [c0, false]] as [number, boolean][]) {
      wood.quad(V(-cw, BOAT.deck, z), V(cw, BOAT.deck, z), V(cw, low, z), V(-cw, low, z), red);
      glass.quad(V(-cw, low, z), V(door ? -0.5 : cw, low, z), V(door ? -0.5 : cw, winTop, z), V(-cw, winTop, z), glassC);
      if (door) glass.quad(V(0.5, low, z), V(cw, low, z), V(cw, winTop, z), V(0.5, winTop, z), glassC);
      wood.quad(V(-cw, winTop, z), V(cw, winTop, z), V(cw, eave, z), V(-cw, eave, z), red);
    }
    // Seats in rows, the helm at the front right.
    for (const [x, z] of SEATS) {
      box(wood, x - 0.22, x + 0.22, BOAT.deck, BOAT.deck + 0.45, z - 0.2, z + 0.2, seatC);
      box(wood, x - 0.22, x + 0.22, BOAT.deck + 0.45, BOAT.deck + 0.95, z - 0.26, z - 0.2, seatC);
    }
    box(wood, -1.35, -0.7, BOAT.deck, BOAT.deck + 0.95, 3.3, 3.45, timber);
    box(wood, -1.15, -0.85, BOAT.deck + 0.45, BOAT.deck + 0.5, 3.0, 3.3, seatC);
    // ----- roof: a shallow arch across, the ends swept up -----
    const r0 = c0 - 0.5, r1 = c1 + 0.35, rw = hb + 0.15, rise = 0.42, N = 6;
    for (let k = 0; k < N; k++) {
      const a0 = -1 + (2 * k) / N, a1 = -1 + (2 * (k + 1)) / N;
      const y0 = eave + rise * (1 - a0 * a0), y1 = eave + rise * (1 - a1 * a1);
      const sweep = (a: number) => 0.18 * a * a;
      roof.quad(V(rw * a0, y0 + sweep(a0), r0), V(rw * a1, y1 + sweep(a1), r0), V(rw * a1, y1 + sweep(a1), r1), V(rw * a0, y0 + sweep(a0), r1), roofC);
      roof.quad(V(rw * a0, y0 + sweep(a0), r1), V(rw * a1, y1 + sweep(a1), r1), V(rw * a1, eave, r1), V(rw * a0, eave, r1), red);
      roof.quad(V(rw * a1, y1 + sweep(a1), r0), V(rw * a0, y0 + sweep(a0), r0), V(rw * a0, eave, r0), V(rw * a1, eave, r0), red);
    }
    // ----- bow deck: a low lattice rail, the gate in it on the port side -----
    for (const sd of [-1, 1]) {
      const z0 = c1, z1 = 6.0, x0 = sd * hb * 0.97, x1 = sd * hb * 0.55;
      // (Port: the side the landings are on.)
      const gap = sd > 0;
      const seg = (za: number, zb: number) => {
        const xa = x0 + (x1 - x0) * ((za - z0) / (z1 - z0)), xb = x0 + (x1 - x0) * ((zb - z0) / (z1 - z0));
        wood.quad(V(xa, BOAT.deck, za), V(xb, BOAT.deck, zb), V(xb, BOAT.deck + 0.75, zb), V(xa, BOAT.deck + 0.75, za), red);
      };
      if (gap) { seg(z0, GATE - 0.6); seg(GATE + 0.6, z1); } else seg(z0, z1);
    }
    // ----- the fleet's name board at the roof's front -----
    const [cv, ctx] = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 64; return [c, c.getContext('2d')!] as const; })();
    ctx.fillStyle = '#151515';
    ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = '#c39a45';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 248, 56);
    ctx.fillStyle = '#e2c271';
    ctx.font = '600 34px "Kaiti SC", "STKaiti", "KaiTi", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`东方水城${no}号`, 128, 34);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = anisotropy;
    board.quad(V(-0.75, eave + rise - 0.05, r1 + 0.02), V(0.75, eave + rise - 0.05, r1 + 0.02), V(0.75, eave + rise + 0.33, r1 + 0.02), V(-0.75, eave + rise + 0.33, r1 + 0.02), white, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    const mat = (map?: THREE.Texture) => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, map: map ?? null });
    for (const [geo, name, map] of [[hull, 'hull'], [wood, 'cabin'], [glass, 'glass'], [roof, 'roof'], [board, 'board', tex]] as [Geo, string, THREE.Texture?][]) {
      const m = geo.mesh(mat(map), name);
      if (m) { m.matrixAutoUpdate = false; g.add(m); }
    }
    return g;
  }
}

/** The seat the player takes: on the port side (the landings'), a few rows back, by the window. */
const PLAYER_SEAT = SEATS.findIndex(([x, z]) => x > 1 && z > 0.5);
