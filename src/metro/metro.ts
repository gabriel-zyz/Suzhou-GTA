import { LiftRide } from './liftRide';
import { streetSill } from './sites';
import { MetroGuide } from './guide';
import { moveLift } from './lift';
import { headstart, porch } from './porch';
import { escalatorTime } from './escalator';
import * as T from 'three';
import type { Input } from '../player/input';
import type { Rescue } from '../player/rescue';
import type { Player } from '../player/player';
import type { FigureBatch } from '../people/figures';
import { Passengers } from './passengers';
import { flightAt } from './footing';
import type { Minimap } from '../minimap';
import linkExits from './passage-exits.json';
import exits from './exits.json';
import { L, place } from '../lang';
import type { StationLayout } from '../world/stationLayout';
import rail from '../world/railway.json';
import { STATION_Y } from '../world/surfaceLevels';
import { Service, serving, railHub, stationName } from './network';
import { MetroModel, unloadRoom } from './model';
import { concourse } from './hall';
import { StairView, EntranceFloors, matchStair, type Entrance, local, pavilion, pavement, site } from './entrance';
import { streetBelt } from './path';
import {
  railDoors,
  railDoorAt,
  onBelt,
  beltSpeed,
  layouts,
  type Branch,
  walkable,
  exitAt,
  opposite,
  height,
  atDoor,
  threshold,
  entryPoint,
  doorLocal,
  hallFor,
  passageAt,
  passageShift,
  byPassageName,
} from './path';

const P = Math.PI,
  clamp = T.MathUtils.clamp;
export class Metro {
  readonly guide: MetroGuide;
  readonly floors = new EntranceFloors();
  entries: Entrance[] = [];
  readonly barriers: number[] = [];
  readonly obstacles: number[] = [];
  service?: Service;
  private model?: MetroModel;
  private buildings = new Map<Entrance, T.Group>();
  private balustrade?: T.Group;
  private cutting?: Entrance;
  private preview: StairView;
  private halls = new Map<string, T.Group>();
  private hall?: T.Group;
  private panel = document.createElement('div');
  private lift = new LiftRide();
  private car?: T.Object3D;
  private yaw = 0;
  private pitch = -0.21;
  private sensitivity = 0.0028;
  private invert = 1;
  private heading = 0;
  private x = 0;
  private z = 0;
  private clock = 0;
  private pace = 0;

  private branches: Branch[] = [];
  private reverse = false;
  private transfer = false;
  private crowd?: Passengers;
  private exchange = 0;
  private lastPhase: Service['phase'] = 'arrive';
  readonly surface = new T.Vector3();
  private anchor!: Entrance;
  private streetCam = new T.PerspectiveCamera();
  private street = new T.WebGLRenderTarget(1, 1);

  constructor(
    private scene: T.Scene,
    rescue: Rescue,
    map: Minimap,
    inside: (x: number, y: number) => boolean,
    private figures: FigureBatch,
    private player: Player,
    railway: StationLayout | null,
  ) {
    this.preview = new StairView(scene);
    for (const [station, points] of Object.entries({ ...exits, ...linkExits })) {
      for (const [number, [x, y, osm]] of Object.entries(points)) {
        // Search around the surveyed point first. Snapping to a pavement before
        // checking the whole building can shift an entrance twice.
        const origin = { station, number, ...streetSill(station, number, x, y), z: 0, estimated: !osm, angle: 0 };
        let e = site(origin, rescue, inside, this.entries);
        if (!e.curbGap) {
          const spot = rescue.placeNear(x, y, { x, y });
          e = site({ ...origin, ...spot }, rescue, inside, this.entries);
        }
        matchStair(e);
        this.floors.add(e, rescue);
        this.entries.push(e);
        e.architecture = porch(e.station, e.number);
        const lift = e.architecture === 'lift';
        const edges = [
          ...(lift
            ? [
                [-0.852, 4],
                [-0.852, -0.04],
              ]
            : []),
          [-1.51, 0],
          [-1.51, 4],
          [1.51, 4],
          [1.51, 0],
          ...(lift
            ? [
                [0.852, -0.04],
                [0.852, 4],
              ]
            : []),
        ].map(([u, d]) => pavement(e, u, d));
        for (let i = 1; i < edges.length; i++) {
          const a = edges[i - 1],
            b = edges[i];
          this.barriers.push(a.x, a.y, b.x, b.y, e.z + (headstart(e) ? 1.1 : 3.05));
          for (let j = 0; j <= 5; j++) this.obstacles.push(a.x + ((b.x - a.x) * j) / 5, a.y + ((b.y - a.y) * j) / 5, 0.42);
        }
        map.icons.push({ kind: 'metro', x: e.x, y: e.y, name: station + ' ' + number + '口' });
      }
    }
    if (railway)
      for (const door of railDoors) {
        // The same frame as the station building, never the nearest city road.
        const u = 32 - door.z;
        const v = door.side > 0 ? rail.front + rail.thresholdInset : rail.back - rail.thresholdInset;
        const [x, y] = railway.frame.at(u, v);
        const e = {
          station: railHub,
          number: door.number,
          x,
          y,
          z: STATION_Y.plaza,
          angle: railway.data.a + (door.side < 0 ? P : 0),
          estimated: true,
          hub: true,
        };
        this.entries.push(e);
        map.icons.push({
          kind: 'metro',
          x,
          y,
          name: railHub + ' · ' + (door.side > 0 ? '南广场' : '北站房') + ' ' + door.number + '口',
        });
      }
    this.guide = new MetroGuide(map, this.entries);
    this.panel.id = 'metro';
    this.panel.hidden = true;
    document.body.appendChild(this.panel);
    window.addEventListener('mousemove', (e) => {
      if (!this.service || (!document.pointerLockElement && !e.buttons)) return;
      this.yaw -= e.movementX * this.sensitivity;
      this.pitch = clamp(this.pitch - e.movementY * this.sensitivity * this.invert, -0.72, 0.31);
    });
  }
  private streetBuilding(e: Entrance) {
    let g = this.buildings.get(e);
    if (!g) {
      g = pavilion(e);
      this.scene.add(g);
      this.buildings.set(e, g);
    }
    return g;
  }
  private stream(eye: T.Vector3) {
    // Keep collision, route markers and thresholds permanently. Stream
    // only the visible buildings, with hysteresis at the visibility limit.
    for (const e of this.entries) {
      if (e.hub) continue;
      const d = (eye.x - e.x) ** 2 + (eye.z + e.y) ** 2;
      if (d < 235 * 235) this.streetBuilding(e).visible = true;
      else {
        const shell = this.buildings.get(e);
        if (!shell) continue;
        shell.visible = false;
        if (d > 308 * 308) {
          unloadRoom(shell, true);
          this.buildings.delete(e);
        }
      }
    }
  }
  private stationHall(name: string) {
    let layout = this.halls.get(name);
    if (layout) this.halls.delete(name);
    else layout = concourse(name);
    this.halls.set(name, layout);
    if (this.halls.size > 3) {
      const [key, old] = this.halls.entries().next().value!;
      this.preview.release(key);
      unloadRoom(old);
      this.halls.delete(key);
      if (this.hall === old) {
        this.hall = undefined;
        this.car = undefined;
      }
    }
    return layout;
  }
  streetView(renderer: T.WebGLRenderer, eye: T.Vector3, dt = 0) {
    this.clock += dt;
    escalatorTime(this.clock);
    this.stream(eye);
    const feet = this.player.position;
    const e = this.near(feet.x, -feet.z, feet.y, 8) ?? this.near(eye.x, -eye.z, eye.y - 1.94, 14);
    if (!e) {
      this.preview.draw(renderer, eye, undefined);
      return;
    }

    const hall = hallFor(e.station, e.number);
    this.preview.draw(renderer, eye, e, this.stationHall(hall));
  }
  near(x: number, y: number, z: number, dist = 5) {
    let best: Entrance | undefined;
    for (const e of this.entries) {
      const d = Math.hypot(x - e.x, y - e.y);
      if (d < dist && Math.abs(e.z - z) < 2) {
        best = e;
        dist = d;
      }
    }
    return best;
  }
  ceilingAt(x: number, y: number) {
    for (const e of this.entries) {
      if (Math.abs(x - e.x) > 5 || Math.abs(y - e.y) > 5) continue;
      const { u, d } = local(e, x, y);
      if (!headstart(e) && Math.abs(u) < 1.7 && d > -0.34 && d < 4.3) return e.z + 2.46;
    }
    return null;
  }
  framing(x: number, y: number, h: number, yaw: number) {
    const e = this.near(x, y, h, 5.35);
    if (!e) return;
    const { u, d } = local(e, x, y),
      open = headstart(e),
      lift = e.architecture === 'lift';
    if (d < -4 || d > 3.95 || Math.abs(u) > 1.49 || Math.abs(h - e.z) > 0.51) return;
    const facing = Math.cos(yaw - e.angle);
    const amount =
      T.MathUtils.smoothstep(d, open || lift ? -3.61 : -2.19, open || lift ? 0.07 : 1.58) *
      (1 - T.MathUtils.smoothstep(Math.abs(u), lift ? 0.61 : 1.21, 1.49));
    const range = facing > 0 ? (lift ? 1.31 : open ? 3.42 : 2.78) : lift ? 1.8 : 3.42;
    if (amount > 0) return { amount, range };
  }
  approach(e: Entrance, renderer: T.WebGLRenderer, yaw: number, sensitivity = 1, invert = false) {
    const { u, d } = local(e, this.player.position.x, -this.player.position.z);
    const cut = headstart(e),
      lift = porch(e.station, e.number) === 'lift';
    if (
      d <= (cut ? 0.39 : lift ? 1.45 : 2.96) ||
      d > (cut ? 1.47 : lift ? 2.29 : 3.68) ||
      Math.abs(u) > (lift ? 0.61 : 1.25) ||
      Math.abs(this.player.position.y - e.z) > 0.46
    )
      return;
    if (!this.model) {
      this.model = new MetroModel(renderer);
      this.crowd = new Passengers(this.model, this.figures);
    }
    this.anchor = e;
    const hall = hallFor(e.station, e.number);
    this.service = new Service(hall, serving(hall)[0]);
    this.station();
    this.lift.reset(lift);
    const portal = threshold(e.station, e.number, this.reverse, hall);
    const a = Math.atan2(portal.dx, portal.dz) - e.angle;
    const width = e.widthScale ?? 1,
      usable = width * 1.5 - 0.425;
    const point = entryPoint(portal, clamp(u * width, -usable, usable), d + cut);
    this.x = point.x;
    this.z = point.z;
    this.yaw = yaw + a;
    this.heading = this.player.heading + a;
    this.pitch = -0.19;
    this.sensitivity = 0.0028 * sensitivity;
    this.invert = invert ? -1 : 1;
    this.pace = this.player.speed;
    this.panel.hidden = false;
    document.body.classList.add('underground');
  }
  private station() {
    const s = this.service!,
      lines = serving(s.station);
    this.reverse = lines[1] === s.line;
    this.transfer = lines.length > 1;
    this.branches = layouts[s.station];

    this.hall?.removeFromParent();
    this.hall = this.stationHall(s.station);
    this.hall.rotation.y = this.reverse ? P : 0;
    this.hall.position.z = this.reverse ? 64 : 0;
    this.model!.platform.add(this.hall);
    this.car = this.hall.getObjectByName('lift-car');
    this.lift.reset(false);
  }
  private gate() {
    const station = this.service!.station;
    if (station === railHub) {
      const door = railDoorAt(this.x, this.z);
      if (!door) return;
      const e = this.entries.find((e) => e.hub && e.number === door.number)!;
      const portal = threshold(railHub, e.number);
      return { e, portal, ...doorLocal(portal, this.x, this.z), angle: e.angle - Math.atan2(portal.dx, portal.dz) };
    }
    const path = passageAt(this.x, this.z, this.branches, this.reverse);
    const branch = path?.exit ?? this.branches[exitAt(this.x, this.z, this.branches, this.reverse)];
    if (!branch || Math.abs(this.x) < 14) return;
    const owner = path?.exit ? path.c.name : station;
    const e = this.entries.find((e) => e.station === owner && e.number === branch.number)!;
    const portal = threshold(owner, e.number, this.reverse, station);
    return { e, portal, ...doorLocal(portal, this.x, this.z), angle: e.angle - Math.atan2(portal.dx, portal.dz) };
  }
  focusStreet(camera: T.PerspectiveCamera) {
    if (this.figures.group.parent !== this.scene) this.scene.add(this.figures.group);
    const s = this.service!,
      gate = this.gate();
    if (gate) this.anchor = gate.e;
    else if (this.anchor.station !== s.station) this.anchor = this.entries.find((e) => e.station === s.station)!;
    const e = this.anchor;
    this.surface.set(e.x, e.z, -e.y);
    if (s.phase === 'travel' && s.next) {
      const next = this.entries.find((p) => p.station === s.next)!;
      const t = 0.5 - 0.5 * Math.cos((Math.PI * s.time) / 22);
      this.surface.lerp(this.nextAnchor.set(next.x, next.z, -next.y), t);
    }
    this.stream(this.surface);
    camera.position.copy(this.surface);
    camera.position.y += 1.65;
    camera.rotation.set(-0.04, e.angle + Math.PI, 0, 'YXZ');
    camera.updateMatrixWorld(true);
  }
  private nextAnchor = new T.Vector3();
  private allows(x: number, z: number) {
    const s = this.service!;
    if (this.car) {
      const b = this.branches[exitAt(x, z, this.branches, this.reverse)];
      if (b?.lift) {
        const d = 30 + b.run - Math.abs(x);
        if (this.lift.y > 6 && d > 3.76 && d < 5) return false;
        if (this.lift.y < 12 && d < 0.36) return false;
      }
    }
    // Exit 3 admits arriving rail passengers into the metro, never outbound.
    if (s.station === railHub && this.x <= 14 && x > 14 && Math.abs(z - 39.5) < 1.5) return false;
    return walkable(
      x,
      z,
      this.branches,
      this.reverse,
      this.transfer,
      s.aboard,
      s.phase === 'dwell' && (s.aboard || !!s.next),
    );
  }
  render(renderer: T.WebGLRenderer) {
    // Crossing the sill happens during the last street frame. That frame
    // still draws the stair projection, so hide it here before the return
    // view samples the street from inside the station.
    this.preview.hide();
    const m = this.model!,
      s = this.service!,
      cam = m.camera;
    m.update(s);
    if (this.car) moveLift(this.car, this.lift);
    escalatorTime(this.clock);
    const y = height(this.x, this.z, this.branches, this.reverse, this.lift.y),
      sin = Math.sin(this.yaw),
      cos = Math.cos(this.yaw);
    const gate = this.gate();
    let dist = 0,
      cy = y + 1.57;
    const insideLift = this.car && gate?.e.architecture === 'lift' && gate.d <= 4;
    const range = this.z < 1.94 ? 2.05 : insideLift ? 1.83 : 3.42;
    for (let d = 0.06; d <= range; d += 0.06) {
      const x = this.x + d * sin,
        z = this.z + d * cos;
      if (!this.allows(x, z) || (gate && doorLocal(gate.portal, x, z).d < 0.2)) break;
      dist = d;
      cy = height(x, z, this.branches, this.reverse, this.lift.y) + 1.57 + Math.min(0.63, d * 0.19);
    }
    // When backed against a wall, raise the lens over the shoulder instead of entering the head.
    const close = 1 - T.MathUtils.smoothstep(dist, 0.15, 1.4);
    cy += close * (this.z < 2 ? 0.44 : 0.68);
    if (insideLift) cy = Math.min(y + 2.33, cy);
    const delta = cy - y;
    cam.position.set(this.x + sin * dist, cy, this.z + cos * dist);
    cam.rotation.set(
      this.pitch - 0.39 * close - Math.atan2(delta - 1.57 - Math.min(0.63, dist * 0.19), dist + 1.3),
      this.yaw,
      0,
      'YXZ',
    );
    cam.aspect = renderer.domElement.width / renderer.domElement.height;
    cam.fov = 64 + Math.max(0, 2.3 - dist) * 13;
    cam.updateProjectionMatrix();
    m.lightFor(this.x, y, this.z);
    // Keep the balustrade visible above the first treads from inside.
    const cut = gate && headstart(gate.e) && gate.d < 13 ? gate.e : undefined;
    if (cut !== this.cutting) {
      this.balustrade?.removeFromParent();
      this.balustrade?.traverse((o) => {
        if (o instanceof T.InstancedMesh) o.dispose();
      });
      this.cutting = cut;
      this.balustrade = cut ? this.streetBuilding(cut).clone() : undefined;
      this.balustrade?.getObjectByName('surface-only')?.removeFromParent();
      if (this.balustrade) m.scene.add(this.balustrade);
    }
    if (cut && this.balustrade && gate) {
      const edge = entryPoint(gate.portal, 0, headstart(cut)),
        b = this.balustrade;
      b.position.set(edge.x, 12, edge.z);
      b.rotation.y = Math.atan2(gate.portal.dx, gate.portal.dz);
      // Looking out, the surface pass already contains the balustrade.
      // Its retaining wall would otherwise pass between the lens and head.
      b.scale.set(cut.widthScale ?? 1, 1, 1);
      b.visible = doorLocal(gate.portal, cam.position.x, cam.position.z).d < gate.d;
      // The rear parapet folds out of the shot when the follow camera
      // crosses its near face. It remains present in the city and ascent.
      const rear = b.getObjectByName('cut-rear');
      if (rear) rear.visible = gate.d < 6.76;
    }
    const bg = m.scene.background;
    m.optics.opening();
    if (gate && gate.d < (cut ? 13 : 9) && (gate.e.architecture !== 'lift' || this.lift.opening(true) > 0.02)) {
      const c = this.streetCam.copy(cam),
        { u, d } = doorLocal(gate.portal, cam.position.x, cam.position.z);
      const shift = headstart(gate.e);
      const p = pavement(gate.e, u / (gate.e.widthScale ?? 1), Math.min(3.5, d - shift));
      c.position.set(p.x, gate.e.z + clamp(cy - (gate.e.hub ? 18 : 12), 1.45, 2.18), -p.y);
      c.rotation.y += gate.angle;
      // The city's sky dome has a radius of 2500 m. Match its main lens.
      c.near = 0.16;
      c.far = 16000;
      c.updateProjectionMatrix();
      this.street.setSize(renderer.domElement.width, renderer.domElement.height);
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(this.street);
      const streetShell = cut && this.balustrade?.visible ? this.buildings.get(cut) : undefined;
      if (streetShell) streetShell.visible = false;
      try {
        renderer.render(this.scene, c);
      } finally {
        if (streetShell) streetShell.visible = true;
      }
      renderer.setRenderTarget(previous);
      m.scene.background = this.street.texture;
      if (cut) m.optics.opening(this.street.texture, gate.portal, cut.widthScale);
    }
    try {
      this.crowd!.draw(renderer, s, this.reverse, this.clock, this.exchange, {
        x: this.x,
        z: this.z,
        heading: this.heading,
        pace: this.pace,
        look: this.player.look,
        floor: y,
      });
      m.optics.draw(renderer, m.scene, cam);
    } finally {
      this.crowd!.street();
      m.scene.background = bg;
    }
  }
  update(dt: number, input: Input) {
    const s = this.service!,
      prev = s.station;
    this.clock += dt;
    this.lift.tick(dt);
    // Keep both sets of doors open while anyone is standing on the sill.
    if (!(s.phase === 'dwell' && this.z >= 1.08 && this.z < 1.95)) s.tick(dt);
    if (prev !== s.station) this.station();
    if (s.phase === 'dwell') {
      if (this.lastPhase !== 'dwell') this.exchange = 0;
      this.exchange += dt;
      if (s.next && this.exchange < 3.95) s.time = Math.min(s.time, 6.92);
    }
    this.lastPhase = s.phase;
    if (!s.aboard && this.z > 2 && this.z < 9.3 && input.consume('KeyQ') && s.next) s.select(s.line, -s.direction);
    this.yaw += dt * 1.8 * (+input.isDown('ArrowLeft') - +input.isDown('ArrowRight'));
    const dx = +input.isDown('KeyD') - +input.isDown('KeyA'),
      dz = +input.isDown('KeyS') - +input.isDown('KeyW');
    const running = input.isDown('ShiftLeft', 'ShiftRight');
    const stairs = flightAt(this.x, this.z, this.branches, this.reverse, this.clock);
    const speed = this.lift.busy ? 0 : stairs ? (running ? 1.54 : 0.92) : running ? 4.4 : 2.25;
    const step = (dt * speed) / Math.max(1, Math.hypot(dx, dz)),
      n = Math.max(1, Math.ceil(step / 0.065));
    const vx = (step * (dx * Math.cos(this.yaw) + dz * Math.sin(this.yaw))) / n,
      vz = (step * (dz * Math.cos(this.yaw) - dx * Math.sin(this.yaw))) / n;
    if (onBelt(this.x, this.z)) {
      this.z += dt * beltSpeed;
      if (!dx && !dz) this.heading = 0;
    }
    const belt = streetBelt(this.x, this.z, this.branches, this.reverse);
    if (belt) {
      const carried = this.x + dt * belt;
      if (this.allows(carried, this.z)) this.x = carried;
      if (!dx && !dz) this.heading = belt > 0 ? P / 2 : -P / 2;
    }
    const ox = this.x,
      oz = this.z;
    for (let j = 0; j < n; j++) {
      if (this.allows(this.x + vx, this.z)) this.x += vx;
      if (this.allows(this.x, this.z + vz)) this.z += vz;
      if ((s.aboard && this.z >= 1.94) || (!s.aboard && this.z < 1.56)) s.toggle();
    }
    const distance = Math.hypot(this.x - ox, this.z - oz);
    this.pace = distance / Math.max(0.001, dt);

    if (distance > 0.001) {
      const turn = Math.atan2(this.x - ox, this.z - oz) - this.heading;
      this.heading += clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -dt * 10, dt * 10);
    }
    if (this.z > 40 && this.transfer && Math.abs(this.x + 2) < 1.08) {
      // Opposite platforms share the same hall. Rotate the entire reference frame together.
      const p = opposite(this.x, this.z);
      this.x = p.x;
      this.z = p.z;
      this.heading += P;
      this.yaw += P;
      this.service = new Service(s.station, serving(s.station)[this.reverse ? 0 : 1]);
      this.station();
    }
    const next = passageShift(this.x, this.z, this.branches, this.reverse);
    if (next) {
      // Keep the same absolute distance along the gallery as its local origin changes.
      this.x = next.x;
      this.z = next.z;
      this.yaw += next.turn;
      this.heading += next.turn;
      this.service = new Service(next.station, serving(next.station)[0]);
      this.station();
    }
    const gate = this.gate();
    if (gate?.e.architecture === 'lift' && gate.d < 3.75)
      this.lift.approach(gate.d, gate.d - doorLocal(gate.portal, ox, oz).d);
    if (gate && gate.d <= 0.2 + headstart(gate.e)) {
      const { e, angle } = gate;
      const p = pavement(e, gate.u / (e.widthScale ?? 1), gate.d - headstart(e));
      this.scene.add(this.figures.group);
      this.service = undefined;
      this.panel.hidden = true;
      document.body.classList.remove('underground');
      return {
        ...p,
        z: e.z,
        heading: this.heading + angle,
        yaw: this.yaw + angle,
        pace: this.pace,
        pitch: clamp(-this.pitch, -0.3, 0.72),
        station: e.station,
        number: e.number,
        passage: !!byPassageName(e.station),
      };
    }
    this.hud();
  }
  private hud() {
    const s = this.service!,
      lines = serving(s.station),
      gate = this.gate();
    let msg: string;
    const path = passageAt(this.x, this.z, this.branches, this.reverse);
    if (gate?.e.architecture === 'lift' && gate.d <= 5) {
      msg =
        L(
          stationName(s.station) + '  ' + gate.e.number + ' 号口  ·  无障碍电梯',
          place(s.station) + '  ·  Accessible lift',
        ) +
        '\n' +
        (this.lift.busy
          ? this.lift.upward
            ? L('上行至地面', 'Going up to street')
            : L('下行至站厅', 'Going down to concourse')
          : L('走入轿厢中部，开门后向前走', 'Walk into the lift, then through the opposite doors'));
    } else if (path?.clear) {
      const { c, along } = path;
      const info = path.exit
        ? L(path.exit.number + ' 号口  ' + path.exit.landmark, 'Exit ' + path.exit.number)
        : L('步行通道', 'Pedestrian link');
      msg =
        L(c.name, c.north + ' – ' + c.south) +
        '   ' +
        info +
        '\n' +
        L(c.north + '站', place(c.north)) +
        '  ' +
        Math.round(Math.max(0, along)) +
        ' m    ·    ' +
        L(c.south + '站', place(c.south)) +
        '  ' +
        Math.round(Math.max(0, c.length - along)) +
        ' m';
    } else if (s.station === railHub && this.z > 10) {
      const d = Math.abs(this.x),
        south = this.x > 0;
      if (d > 29.65) {
        const label = south ? L('南广场', 'South Square') : L('北站房', 'North Hall');
        msg =
          L('铁路苏州站  ·  到达大厅', 'Suzhou Railway Station  ·  Arrivals') +
          '    ' +
          label +
          '\n' +
          L(
            '上楼  铁路进站' + (south ? ' / 游船码头' : '') + '     下楼  地铁 2 / 4 号线',
            'Up to trains  ·  Down to metro lines 2 / 4',
          );
      } else if (this.z > 42) {
        msg =
          L('苏州火车站   2 号线  ·  站台', 'Suzhou Railway Station  ·  Line 2') +
          '\n' +
          L('两端均在开放区外，乘 4 号线返回古城', 'Both directions outside play area  ·  Take Line 4 to Old Town');
      } else {
        msg =
          L('苏州火车站   4 号线站厅  ·  铁路换乘', 'Suzhou Railway Station  ·  Line 4') +
          '\n' +
          L(
            '4 号口  南广场 / 码头    1a、2a  北站房    3 号口仅进站',
            'Exit 4  South Square / Ferry    1a, 2a  North Hall    3  Entry only',
          );
      }
    } else if (this.z > 10) {
      const other = lines.find((l) => l !== s.line);
      const way = gate
        ? L(gate.e.number + ' 口' + (gate.e.estimated ? '（估位）' : ''), 'Exit ' + gate.e.number)
        : L('站厅', 'Concourse');
      msg =
        L(stationName(s.station) + '   ' + way, place(s.station) + '   ' + way) +
        '\n' +
        L('沿站台指示下楼   ·   黄牌指向出口', 'Follow signs down to platforms  ·  Yellow signs for exits');
      if (other)
        msg += L(
          '   ·   ' + lines.map((l) => l.id).join(' / ') + ' 号线换乘',
          '  ·  Transfer ' + lines.map((l) => l.id).join(' / '),
        );
    } else {
      const open = s.phase === 'dwell',
        door = atDoor(this.x);
      const action = open
        ? s.aboard
          ? !s.next
            ? L('已到开放区最后一站，请下车，列车将等候', 'Last playable stop · Alight here · Train will wait')
            : L('走出车门下车', 'Walk out to alight')
          : s.next
            ? L(door ? '向车内走上车' : '对准黄色箭头，走进车门', 'Walk through the open doors')
            : L('请等候反向列车', 'Wait for the return service')
        : L(
            { arrive: '列车进站', depart: '列车离站', open: '正在开门', close: '正在关门', travel: '行驶中', dwell: '' }[
              s.phase
            ],
            s.phase,
          );
      msg =
        L(
          s.line.id + ' 号线    ' + s.station + '   往' + s.destination,
          'Line ' + s.line.id + '   ' + place(s.station) + ' → ' + place(s.destination),
        ) +
        '\n' +
        action;
      if (s.next) msg += L('  ·  下一站 ' + s.next, '  ·  Next ' + place(s.next));
      if (!s.aboard && s.next && s.line.stops[s.line.stops.indexOf(s.station) - s.direction])
        msg += L('   Q 换方向', '   Q Reverse');
    }
    const guide = this.guide.instruction(s);
    this.panel.textContent = guide ? msg + '\n' + guide : msg;
    this.panel.style.borderColor = s.line.color;
  }
}
