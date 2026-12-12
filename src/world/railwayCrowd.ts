// Travellers wait on the curved bench banks, other travellers cross the hall.
// The open approaches and staircases use the normal street pedestrian graph.
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CHARACTERS } from '../people/characters';
import { BODY } from '../people/body';
import { DRIVING_CAB, type FigureBatch, type Look, type Pose, LONERS, randomLook } from '../people/figures';
import { FootShadows, StationGait } from '../metro/footing';
import { RollerBags } from '../people/cases';
import { reflectInRail } from './railwayLight';
import { STATION_Y } from './surfaceLevels';
import type { StationLayout } from './stationLayout';
import fixtures from './railway-parts.json';
import plan from './railway.json';

type Seat = { u: number; v: number; a: number; look: Look; scale: number; phase: number };
type Traveller = {
  u: number;
  v: number;
  phase: number;
  look: Look;
  gait: StationGait;
  bag: number;
  heading: number;
  ground: number;
};
const warm = STATION_Y.plaza + plan.rise;
const PI = Math.PI;
export class RailwayCrowd {
  private seats: Seat[] = [];
  private lanes: (Traveller & { length: number; speed: number; cross: boolean })[] = [];
  private lines: Traveller[] = [];
  private moving = new RollerBags(86);
  private sight = new T.Vector3();
  private body = new T.Matrix4();
  private pose: Pose = { ...DRIVING_CAB, armL: -0.23, elbowL: -0.86 };
  private cases = new T.Group();
  private shadows: FootShadows;

  constructor(
    private station: StationLayout,
    scene: T.Scene,
  ) {
    this.shadows = new FootShadows(scene);
    let seed = 31995;
    const rng = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const dressed = (seated: boolean) => {
      let look = randomLook(rng);
      for (let i = 0; i < 28; i++) {
        const ch = CHARACTERS[look.type];
        if (!ch.gait && !ch.dog && !LONERS.has(ch.id) && !ch.hat && !ch.hold && ch.scale > 0.89) break;
        look = randomLook(rng);
      }
      return { ...look, phone: seated && rng() < 0.29, indoor: true };
    };
    const baggage: { u: number; v: number; height: number; color: number }[] = [];
    for (const [x, y, d] of fixtures.benches) {
      if (rng() > 0.62) continue;
      const col = Math.floor(5 * rng());
      for (const seat of [col, (col + 1) % 5]) {
        const look = dressed(true);
        const u = x + 0.675 * (seat - 2),
          scale = look.scale * CHARACTERS[look.type].scale;
        this.seats.push({ u, v: y + d * 0.043, a: d > 0 ? PI : 0, scale, look, phase: 24 * rng() });
        if (rng() < 0.62) break;
      }
      if (rng() < 0.54)
        baggage.push({
          u: x + (col < 2 ? -1.93 : 1.93),
          v: y,
          height: 0.43 + rng() * 0.26,
          color: [0x393738, 0xd3cacc, 0x344759, 0x955e58, 0x937048, 0xb4b8c3][Math.floor(rng() * 6)],
        });
    }
    for (let i = 0; i < 62; i++) {
      const u =
        (i % 2 ? 1 : -1) * ([1.27, 2.79, 8.18, 9.55, 11.01, 17.04, 23.04, 30.08][Math.floor(i / 2) % 8] + rng() * 0.24);
      // Mid-aisle passenger information desks project into the floor.
      this.lanes.push({
        u,
        v: 108.6,
        length: 82.8,
        phase: rng() * 175,
        speed: 1.03 + 0.42 * rng(),
        look: dressed(false),
        gait: new StationGait(i),
        cross: false,
        bag: i % 3 === 1 ? i : 0,
        heading: NaN,
        ground: warm,
      });
    }
    for (let i = 0; i < 18; i++) {
      this.lanes.push({
        u: -22,
        v: (i % 2 ? 76 : 224) + ((i % 3) - 1) * 0.83,
        length: 44,
        phase: rng() * 88,
        speed: 1.11 + rng() * 0.27,
        look: dressed(false),
        gait: new StationGait(i * 0.47),
        cross: true,
        bag: i % 2 && i % 3 ? i : 0,
        heading: NaN,
        ground: STATION_Y.plaza,
      });
    }
    function traveller(u: number, v: number, ground: number, a: number): Traveller {
      const bag = rng() < 0.36 ? Math.floor(rng() * 90) + 1 : 0;
      return {
        u,
        v,
        ground,
        heading: a,
        look: dressed(!bag),
        bag,
        phase: 175 * rng(),
        gait: new StationGait(rng() * PI * 2),
      };
    }
    // Clusters facing each check-in bank. Leave circulation space by the
    // forked columns and keep the centre aisle clear through to the north.
    for (const k of [-1, 1]) {
      for (let i = 1; i <= 5; i++) {
        const v = 114 + i * 12;
        for (let row = 0; row < 6; row++) {
          const n = Math.floor(rng() * 4) + (i === 2 || i === 4 ? 2 : 1);
          for (let j = 0; j < n; j++) {
            const p = 36.12 - 0.959 * j + (rng() - 0.5) * 0.161;
            const q = v + (row - 2.5) * 1.272 + (rng() - 0.5) * 0.19;
            if (Math.abs(p - 34) < 1.48 && [128, 150, 172].some((z) => Math.abs(z - q) < 1.54)) continue;
            this.lines.push(traveller(k * p, q, warm, (k * PI) / 2 + (rng() - 0.5) * 0.27));
          }
        }
      }
      for (const end of [1, -1]) {
        const f = end > 0 ? plan.front : plan.back;
        for (const x of [15.45, 16.764, 18.078]) {
          if (rng() < 0.23) continue;
          this.lines.push(traveller(x * k, f + 1.96 * end, STATION_Y.plaza, end > 0 ? PI : 0));
        }
        for (let i = 0; i < 5; i++) {
          const y = f + end * (7.17 + i * 1.896);
          this.lines.push(traveller(k * 23.1, y, STATION_Y.plaza, k * PI * 0.5));
          if (rng() < 0.57) this.lines.push(traveller(k * 22.14, y + 0.163, STATION_Y.plaza, k * PI * 0.5));
        }
      }
    }
    reflectInRail(this.moving.group);
    scene.add(this.moving.group);
    this.cases.position.set(station.frame.ox, warm, -station.frame.oy);
    this.cases.rotation.y = station.data.a;
    this.cases.name = 'railway luggage';
    // Each shell has moulded corners, vertical ribs, casters and a telescopic grip.
    const part = (w: number, h: number, l: number, y: number, r: number, color: number, offsets = [0], shell = false) => {
      const geo = r ? new RoundedBoxGeometry(w, h, l, 1, r) : new T.BoxGeometry(w, h, l);
      const material = new T.MeshStandardMaterial({ color, metalness: r ? 0.22 : 0.57, roughness: r ? 0.39 : 0.36 });
      const mesh = new T.InstancedMesh(geo, material, baggage.length * offsets.length);
      let j = 0;
      for (const bag of baggage)
        for (const du of offsets) {
          this.body.makeScale(1, shell ? bag.height / 0.55 : 1, 1);
          this.body.setPosition(bag.u + du, shell ? bag.height * 0.5 + 0.09 : y + (y > 0.1 ? bag.height : 0), -bag.v);
          mesh.setMatrixAt(j, this.body);
          if (shell) mesh.setColorAt(j, new T.Color(bag.color));
          j++;
        }
      mesh.castShadow = mesh.receiveShadow = true;
      this.cases.add(mesh);
    };
    part(0.398, 0.55, 0.26, 0, 0.048, 0xffffff, [0], true);
    part(0.026, 0.55, 0.272, 0, 0.012, 0xdddddd, [-0.114, -0.038, 0.038, 0.114], true);
    part(0.065, 0.096, 0.186, 0.052, 0.023, 0x121417, [-0.152, 0.152]);
    part(0.021, 0.23, 0.024, 0.196, 0, 0xc7cacf, [-0.082, 0.082]);
    part(0.222, 0.046, 0.06, 0.312, 0.012, 0x23232a);
    reflectInRail(this.cases);
    scene.add(this.cases);
  }
  begin(focus: T.Vector3, ground: number | undefined, underground: boolean) {
    this.shadows.begin();
    if (!underground && ground !== undefined && this.station.inHall(focus.x, -focus.z))
      return this.shadows.at(focus.x, ground, focus.z);
  }
  update(batch: FigureBatch, focus: T.Vector3, dt: number, time: number, underground: boolean, camera: T.Camera) {
    const f = this.station.frame;
    const [u, v] = f.uv(focus.x, -focus.z);
    this.cases.visible = !underground && Math.abs(u) < 55 && v > 73 && v < 230;
    this.moving.begin();
    if (underground || Math.abs(u) > 65 || v < 36 || v > 260) return;
    camera.getWorldDirection(this.sight);
    const front = this.sight.x * f.ux - this.sight.z * f.uy,
      ahead = -this.sight.x * f.uy - this.sight.z * f.ux;
    const seen = (x: number, z: number, range: number) => {
      const a = x - u,
        b = z - v,
        rr = a * a + b * b;
      return rr < range * range && (rr < 86 || a * front + b * ahead > Math.sqrt(rr) * 0.35 - 5.77);
    };
    const add = (actor: Traveller, x: number, z: number, yaw: number, speed: number) => {
      const { ground, look, gait, phase, bag } = actor;
      const [px, py] = f.at(x, z);
      const scale = look.scale * CHARACTERS[look.type].scale;
      const pose = gait.sample(dt, time + phase, speed, yaw, scale, ground);
      this.body.makeRotationY(yaw).setPosition(px, ground, -py);
      if (bag) this.moving.carry(this.body, scale, pose, bag, speed);
      batch.add(this.body, look, pose, ground, 1, this.shadows.at(px, ground, -py));
    };
    for (const walker of this.lanes) {
      const { cross, length, phase, speed } = walker;
      const t = (time * speed + phase) % (2 * length);
      const d = length - Math.abs(length - t),
        k = t > length ? -1 : 1;
      const x0 = walker.u + (cross ? d : 0),
        z0 = walker.v + (cross ? 0 : d);
      const clear = T.MathUtils.smoothstep(Math.hypot(x0 - u, z0 - v), 0.13, 1.7);
      // Offset opposing streams in each aisle. Near the player, shoulder
      // towards the wider side of the aisle before returning to the lane.
      const gap = cross ? z0 - v : x0 - u;
      const side = 0.186 * k + (gap < 0 ? -1 : 1) * (1 - clear) * 0.535;
      const x = x0 + (cross ? 0 : side),
        z = z0 + (cross ? side : 0);
      if (!seen(x, z, 54)) {
        walker.heading = NaN;
        continue;
      }
      const yaw = this.station.data.a + (cross ? (k * PI) / 2 : k > 0 ? PI : 0);
      const turn = yaw - walker.heading;
      walker.heading = Number.isNaN(turn)
        ? yaw
        : walker.heading + T.MathUtils.clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -dt * 5, dt * 5);
      add(walker, x, z, walker.heading, speed * T.MathUtils.smoothstep(Math.min(d, length - d), 0.004, 0.87));
    }
    for (const p of this.lines) {
      if (!seen(p.u, p.v, 42.6)) continue;
      const z = p.v - v,
        gap = Math.hypot(p.u - u, z);
      const aside = (z > 0 ? 1 : -1) * (1 - T.MathUtils.smoothstep(gap, 0.18, 0.94)) * 0.49;
      const shift = 0.045 * Math.sin(time * 0.871 + p.phase);
      add(p, p.u + shift, p.v + aside, this.station.data.a + p.heading + shift * 1.74, 0);
    }
    this.moving.end();
    if (!this.cases.visible) {
      this.shadows.end();
      return;
    }
    for (const { u: x, v: y, look, scale, a, phase } of this.seats) {
      if (!seen(x, y, 36.3)) continue;
      const [px, py] = f.at(x, y),
        pose = this.pose;
      const rock = Math.sin(0.75 * time + phase);
      pose.head = (look.phone ? 0.38 : 0.025) + rock * 0.053;
      pose.armR = look.phone ? -0.51 : -0.19;
      pose.elbowR = look.phone ? -1.72 - 0.085 * rock : -0.87;
      pose.legL = -1.54 + 0.049 * Math.cos(phase);
      pose.legR = -1.6 + 0.07 * Math.sin(phase);
      pose.kneeR = 1.56 + 0.13 * Math.cos(phase);
      pose.kneeL = 1.57 - 0.1 * Math.sin(phase);
      pose.tilt = 0.04 + (look.phone ? 0.16 : 0) + rock * 0.018;
      batch.add(
        this.body.makeRotationY(this.station.data.a + a).setPosition(px, warm + 0.492 - BODY.hipY * scale, -py),
        look,
        pose,
        warm,
        1,
        this.shadows.at(px, warm, -py),
      );
    }
    this.shadows.end();
  }
}
