import * as T from 'three';
import { CHARACTERS } from '../people/characters';
import { BODY } from '../people/body';
import {
  LONERS,
  DRIVING_CAB,
  type FigureBatch,
  type Look,
  type Pose,
  randomLook,
  uploadSkinRows,
  figureRoomMaterials,
  FigureDaylight,
} from '../people/figures';
import { StationGait, FootShadows, flightAt } from './footing';
import { passageFor, height, layouts, lane, side, walkable, beltSpeed, otherFace, ISLAND, MID, RAMP } from './path';
import type { Service } from './network';
import type { MetroModel } from './model';

const P = Math.PI;
const { clamp, smoothstep } = T.MathUtils;
export interface Walker {
  x: number;
  z: number;
  heading: number;
  pace: number;
  look: Look;
  floor?: number;
  outside?: boolean;
  landing?: boolean;
  upper?: boolean;
  faceB?: boolean;
}
function commuter(rng: () => number, i: number): Look {
  let look = randomLook(rng);
  for (let j = 0; j < 40; j++) {
    const c = CHARACTERS[look.type];
    if (!LONERS.has(c.id) && !c.gait && !c.dog && !c.hat && !c.hold && c.scale > 0.89) break;
    look = randomLook(rng);
  }
  return { ...look, indoor: true, phone: i >= 32 && i < 56 && i % 3 !== 0 };
}
function turnTo(old: number, next: number, k: number) {
  return old + clamp(Math.atan2(Math.sin(next - old), Math.cos(next - old)), -k, k);
}
// A continuous circuit in face A coordinates: up the escalator, along the
// corridor above the far track into the hall, back and down the fixed stair.
const route = [
  [RAMP - 0.09, MID - 0.8, beltSpeed],
  [RAMP + 12.17, MID - 0.8, 1.02],
  [2.6, MID + 0.6, 1.1],
  [2.6, 22.17, 1.09],
  [3.98, 24.1, 1.12],
  [4, 29.05, 1.13],
  [2, 29.72, 1.12],
  [2, 24.2, 0.95],
  [1.45, 22, 1.02],
  [1.45, MID + 0.75, 0.9],
  [0.9, MID + 0.6, 0.81],
  [RAMP, MID + 0.6, 0.98],
  [RAMP - 1.5, MID + 0.6, 0.96],
  [RAMP - 1.5, MID - 0.8, 1.04],
];
const legs = route.map(([x, z, speed], i) => {
  const [endX, endZ] = route[(i + 1) % route.length],
    dx = endX - x,
    dz = endZ - z;
  return { x, z, dx, dz, speed: i ? speed : 0, duration: Math.hypot(dx, dz) / speed };
});
const cycle = legs.reduce((n, l) => n + l.duration, 0);
function loop(t: number, half: number) {
  const d = t % (2 * half),
    dir = d < half ? 1 : -1;
  const z = half - Math.abs(half - d);
  return { z, dir, speed: smoothstep(Math.min(z, half - z), 0, 0.65) };
}
export class Passengers {
  private occupants;
  private feet = new T.Matrix4();
  readonly hero = new StationGait(0);
  readonly daylight = new FigureDaylight();
  private shadows: FootShadows;
  private suit;
  private previous = 0;
  private lastDirection = false;
  private lastFace = false;
  private lastStation = '';
  private seated: Pose = { ...DRIVING_CAB, armL: -0.15, elbowL: -0.82 };
  constructor(
    private model: MetroModel,
    private figures: FigureBatch,
    rng: () => number = Math.random,
  ) {
    this.occupants = Array.from({ length: 144 }, (_, i) => ({
      look: commuter(rng, i),
      gait: new StationGait(i * 2.34),
      heading: 0,
      sideX: 0,
      sideZ: 0,
      active: false,
    }));
    this.shadows = new FootShadows(model.scene);
    this.suit = figureRoomMaterials(figures.group, this.daylight);
  }
  draw(renderer: T.WebGLRenderer, s: Service, reverse: boolean, t: number, exchange: number, hero: Walker) {
    const f = this.figures,
      m = this.model,
      branches = layouts[s.station];
    const dt = Math.max(0, t - this.previous);
    this.previous = t;
    if (f.group.parent !== m.scene) m.scene.add(f.group);
    this.suit(true);
    f.begin(m.camera.position, t);
    this.shadows.begin();
    const faceB = !!hero.faceB;
    const changed = reverse !== this.lastDirection || this.lastStation !== s.station || faceB !== this.lastFace;
    this.lastFace = faceB;
    this.lastDirection = reverse;
    this.lastStation = s.station;
    const travel = m.platform.position.x,
      train = m.activeTrain.position.x;
    const person = (
      i: number,
      x: number,
      z: number,
      a: number,
      pace = 0,
      place: 'hall' | 'platform' | 'car' | 'door' = 'hall',
    ) => {
      if (hero.landing && i >= 0 && (z < ISLAND || (x - hero.x) ** 2 + (z - hero.z) ** 2 > 30 * 30)) return;
      const actor = this.occupants[i];
      const look = actor?.look ?? hero.look;
      const scale = look.scale * CHARACTERS[look.type].scale;
      const offsetX = i >= 0 && (place === 'platform' || place === 'hall') ? travel : 0;
      const localX = x - offsetX;
      const isNear = Math.abs(hero.x - x) < 2.5 && Math.abs(hero.z - z) < 2.5;
      const zone = place === 'hall' || (place === 'platform' && z > 22);
      const upstairs = i === -1 ? !!hero.upper : zone;
      if (actor) {
        // A passer-by sidesteps the player in their own lane, rather than disappearing
        // as soon as they approach the camera. Reject offsets through a wall or gate.
        const reset = changed || !actor.active || dt > 0.2;
        actor.active = true;
        actor.heading = reset ? a : turnTo(actor.heading, a, dt * 4.85);
        a = actor.heading;
        let dx = 0,
          dz = 0;
        if (isNear) {
          const dist = Math.hypot(x - hero.x, z - hero.z);
          const push = 1 - smoothstep(dist, 0.24, 1.44);
          if (place === 'car') {
            dz = (hero.z > z ? -1 : 1) * push * 0.69;
            dz = clamp(z + dz, -0.42, 0.42) - z;
          } else if (place === 'door') {
            dx = (hero.x > x ? -1 : 1) * push * 0.37;
          } else if (pace > 0.02) {
            const sn = Math.sin(a),
              cs = Math.cos(a);
            const offset = (x - hero.x) * cs - (z - hero.z) * sn;
            const sign = Math.abs(offset) < 0.09 ? (i % 2 ? 1 : -1) : Math.sign(offset);
            const shift = push * sign * Math.max(0, 0.85 - Math.abs(offset));
            dx = cs * shift;
            dz = -sn * shift;
          } else {
            dx = ((x - hero.x) / (dist || 1)) * push * 0.78;
            dz = ((z - hero.z) / (dist || 1)) * push * 0.78;
          }
        }
        const ease = reset ? 1 : 1 - Math.exp(-dt * 10);
        actor.sideX += (dx - actor.sideX) * ease;
        actor.sideZ += (dz - actor.sideZ) * ease;
        if (
          place === 'car' ||
          place === 'door' ||
          walkable(localX + actor.sideX, z + actor.sideZ, branches, reverse, false, false, false, upstairs, faceB)
        ) {
          x += actor.sideX;
          z += actor.sideZ;
        }
      }
      const y =
        i === -1 && hero.floor !== undefined
          ? hero.floor
          : zone
            ? height(x - offsetX, z, branches, reverse, 12, true, faceB)
            : 0;
      const flight = zone ? flightAt(x - offsetX, z, branches, reverse, t, faceB) : undefined;
      const pose = (actor?.gait ?? this.hero).sample(dt, t + (i + 1) * 1.77, pace, a, scale, y, flight);
      if (actor) pose.head += 0.08 * Math.sin(t * 0.77 + i * 1.13);
      f.add(this.feet.makeRotationY(a).setPosition(x, y, z), look, pose, y, 1, this.shadows.at(x, y, z, flight));
    };
    // Face A coordinates of the occupied line, seen from either face.
    const hall = (i: number, x: number, z: number, a: number, pace = 0) => {
      if (faceB) ({ x, z } = otherFace(x, z));
      person(i, travel + x, z, faceB ? a + P : a, pace);
    };
    if (!hero.outside) {
      const c = faceB ? otherFace(hero.x, hero.z) : hero;
      const stair = c.x > RAMP - 0.4 && c.x < 0.92 && Math.abs(c.z - MID) < 1.5;
      person(
        -1,
        hero.x,
        hero.z,
        hero.heading,
        hero.pace,
        s.aboard ? 'car' : hero.upper || stair || hero.z > ISLAND ? 'hall' : 'platform',
      );
    }
    const sign = reverse ? -1 : 1;
    // In the middle of a trip the whole platform and its occupants are out of sight.
    if (Math.abs(travel) < 94) {
      for (let i = 0; i < 10 && !faceB; i++) {
        const v = 0.99 + (i % 5) * 0.079;
        const d = loop(t * v + i * 7.51, 22);
        const x = d.z - 11,
          z = 29.12 + (i % 5) * 1.44;
        person(i, travel + sign * x, 32 + sign * (z - 32), (d.dir * P) / 2 + (reverse ? P : 0), v * d.speed, 'platform');
      }
      for (let i = 0; i < 12; i++) {
        const v = 1.12 + (i % 4) * 0.087;
        const d = loop(t * v + i * 11.1, 31);
        const x = i < 6 ? d.z - 15.5 : (i - 8.5) * 5 + 1.27,
          z = i < 6 ? 2.45 + i * 0.25 : 2.85,
          a = i < 6 ? (d.dir * P) / 2 : P + 0.23 * Math.sin(i),
          pace = i < 6 ? v * d.speed : 0;
        person(10 + i, travel + x, z, a, pace, 'platform');
        // The same number wait and stroll along the other face.
        const e = loop(t * v + i * 17.3, 31);
        person(
          132 + i,
          travel - (i < 6 ? e.z - 15.5 : (i - 8.5) * 5 + 2.2),
          ISLAND - z,
          i < 6 ? -(e.dir * P) / 2 : 0.23 * Math.sin(i),
          i < 6 ? v * e.speed : 0,
          'platform',
        );
      }
      // Down the fixed stair, up the escalator. Each return crosses a gate lane.
      for (let i = 0; i < 4; i++) {
        let clock = (t + (i * cycle) / 4) % cycle;
        for (const leg of legs) {
          if (clock < leg.duration) {
            const u = clock / leg.duration;
            hall(62 + i, leg.x + u * leg.dx, leg.z + u * leg.dz, Math.atan2(leg.dx, leg.dz), leg.speed);
            break;
          }
          clock -= leg.duration;
        }
      }
      // Keep along-distance and actor identity when the end of a passage
      // becomes the next active station. The throat admits two narrow lanes.
      const gallery = passageFor(s.station);
      if (gallery && !faceB) {
        const base = gallery.north === s.station ? 14 : -14 - gallery.length;
        for (let j = 0; j < 16; j++) {
          const v = 0.98 + (j % 4) * 0.093;
          const trip = loop(v * t + j * 27.63, gallery.length + 4.4);
          const along = trip.z - 2.2;
          const x = travel + sign * (base + along);
          if (Math.abs(x - hero.x) > 64) continue;
          const flare = smoothstep(Math.min(along, gallery.length - along), 26.6, 35.6);
          const z = 32 + sign * trip.dir * (0.39 + flare * (0.31 + (j % 3) * 0.36));
          person(80 + j, x, z, (sign * trip.dir * P) / 2, trip.speed * v);
        }
      }
      if (s.station === '苏州火车站' && !faceB) {
        for (let j = 0; j < 9; j++) {
          const trip = loop(t * (1 + 0.086 * (j % 4)) + j * 10.3, 51);
          person(
            80 + j,
            travel + trip.z - 25.5,
            j % 2 ? 48.58 : 52.67,
            (trip.dir * P) / 2,
            trip.speed * (1 + 0.086 * (j % 4)),
          );
        }
        for (const k of [-1, 1]) {
          if (k * (hero.x - travel) < -11) continue;
          for (let j = 0; j < 17; j++) {
            const v = 1.07 + (j % 4) * 0.104,
              trip = loop(v * t + j * 7.31, 30);
            const x = k * (33 + trip.z) + travel,
              z = 32 + ((j % 6) - 2.5) * 1.82;
            person(90 + (k < 0 ? 17 : 0) + j, x, z, (k * trip.dir * P) / 2, trip.speed * v);
          }
          for (let j = 0; j < 4; j++) {
            const trip = loop(0.81 * t + 9.2 * j, 19.2);
            person(
              124 + (k < 0 ? 4 : 0) + j,
              travel + k * (60.05 + trip.z),
              j % 2 ? 16.42 : 47.58,
              (k * trip.dir * P) / 2,
              0.81 * trip.speed,
            );
          }
        }
      }
      // Passers-by on the approach to the hall use their own entrance's flight.
      for (let i = 0; i < (faceB ? 0 : branches.length); i++) {
        const b = branches[i],
          k = sign * side(b.bay);
        if (b.lift || (s.station === '苏州火车站' && b.number === '3')) continue;
        const walk = loop(t * 0.88 + i * 7.37, 14 + b.run);
        const x = k * (12.77 + walk.z);
        const u =
          b.belts === 2
            ? -0.268 * walk.dir * (b.scale ?? 1)
            : b.belts === 1
              ? (-0.6 - 0.362 * walk.dir) * (b.scale ?? 1)
              : -0.52 * walk.dir;
        const z = 32 + sign * (lane(b.bay) - 32) - k * u;
        person(66 + i, x + travel, z, (k * walk.dir * P) / 2, 0.88 * walk.speed);
      }
    }
    // Sitters keep their seat and clothing as the train passes between stations.
    if (!hero.landing && Math.abs(train) < 108) {
      for (let i = 0; i < 24; i++) {
        const j = Math.floor(i / 2),
          k = i % 2 === 0 ? 1 : -1;
        const x = train + (Math.floor(j / 2) - 3) * 5 + (j % 2 ? 3.34 : 1.63);
        const look = this.occupants[32 + i].look,
          pose = this.seated;
        const gentle = Math.sin(t * 0.65 + i * 1.18);
        pose.head = (look.phone ? 0.39 : 0.07) + 0.058 * gentle;
        pose.armR = look.phone ? -0.45 : -0.17;
        pose.elbowR = look.phone ? -1.75 + 0.064 * gentle : -0.71;
        pose.tilt = (look.phone ? 0.125 : -0.065) + 0.019 * gentle;
        pose.legL = -1.58 + 0.025 * Math.cos(i);
        pose.legR = -1.59 - 0.025 * Math.cos(i);
        pose.kneeL = 1.53 + (i % 4) * 0.052;
        pose.kneeR = 1.65 - (i % 5) * 0.036;
        const y = 0.517 - BODY.hipY * look.scale * CHARACTERS[look.type].scale;
        f.add(
          this.feet.makeRotationY(k > 0 ? P : 0).setPosition(x, y, k * 1.09),
          look,
          pose,
          undefined,
          1,
          this.shadows.at(x, 0, k * 1.09),
        );
      }
      for (let i = 0; i < 6; i++) {
        const x = train + [-16.7, -11.4, -6.55, 6.72, 11.4, 16.28][i];
        person(22 + i, x, i % 2 ? 0.28 : -0.32, i % 2 ? P - 0.36 : 0.12, 0, 'car');
      }
    }
    const flow = s.phase === 'arrive' || s.phase === 'open' ? 0 : s.phase === 'dwell' ? exchange : 5;
    for (const k of [-1, 1]) {
      const leaving = smoothstep(flow, 0, 1.88);
      const joining = s.next ? smoothstep(flow, 1.9, 3.91) : 0;
      const moving = (v: number) => (v > 0 && v < 1 ? 1.46 : 0);
      person(29 + k, 10 * k + (leaving === 1 ? travel : train), 0.28 + 3.58 * leaving, 0, moving(leaving), 'door');
      person(
        57 + k,
        10 * k + (joining === 1 ? train : travel) + k * (1 - smoothstep(flow, 1.4, 2.37)) * 0.97,
        2.97 - 3.14 * joining,
        P,
        moving(joining),
        'door',
      );
    }
    f.end();
    this.shadows.end();
    uploadSkinRows(renderer);
  }
  street() {
    this.suit(false);
  }
}
