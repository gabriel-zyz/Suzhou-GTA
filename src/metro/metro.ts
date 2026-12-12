import { LiftRide } from './liftRide';
import { streetSill } from './sites';
import { MetroGuide } from './guide';
import { moveLift } from './lift';
import { headstart, porch } from './porch';
import { escalatorTime } from './escalator';
import * as T from 'three';
import type { Input } from '../player/input';
import type { ThirdPersonCamera } from '../player/camera';
import type { Hud } from '../hud';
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
import type { StreetCube } from '../world/shading';
import { prepareRailway } from '../world/railwayLight';
import rail from '../world/railway.json';
import { STATION_Y } from '../world/surfaceLevels';
import { Service, faces, serving, railHub, stationName } from './network';
import { MetroModel, unloadRoom } from './model';
import { concourse } from './hall';
import type { ColourGrade } from '../grade';
import type { Opening } from './opening';
import { EntranceFloors, landingHeight, matchStair, type Entrance, local, pavilion, pavement, site } from './entrance';
import { carReach, streetBelt } from './path';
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
  otherFace,
  level,
  ISLAND,
  MID,
  RAMP,
} from './path';

const P = Math.PI,
  clamp = T.MathUtils.clamp;

// The rear of an open cut is a low beam across the flight. Duck the
// lens under it, using the same clear height from either side of the sill.
function lensCap(e: Entrance, d: number, facing: number) {
  // A wall opposite a narrow entrance may have raised the orbit above
  // head height. The ceiling starts at the lens, not at the walker's feet.
  if (d < 0) return (e.architecture === 'lift' ? 2.28 : 2.43) + 3 * T.MathUtils.smoothstep(-d, 0, 2.6);
  if (e.architecture === 'lift') return 2.28;
  if (headstart(e)) {
    const floor = -0.5 * clamp(d - 0.55, 0, 12);
    const up = 1 - T.MathUtils.smoothstep(facing, -0.8, 0.3);
    const low = T.MathUtils.smoothstep(d, up * 1.92, 1.65 + up * 2.65) * (1 - T.MathUtils.smoothstep(d, 4.1, 6.9));
    return floor + 2.43 - 1.31 * low;
  }
  return 2.43 - 0.48 * T.MathUtils.smoothstep(d, 1.55, 3.75) * (1 - T.MathUtils.smoothstep(d, 4.05, 5.4));
}

function approachRange(e: Entrance, facing: number) {
  const up = 1 - T.MathUtils.smoothstep(facing, -0.75, 0.75);
  if (e.architecture === 'lift') return T.MathUtils.lerp(1.31, 1.8, up);
  if (headstart(e)) return T.MathUtils.lerp(3.42, 2.72, up);
  return T.MathUtils.lerp(2.78, 3.42, up);
}
export class Metro {
  readonly guide: MetroGuide;
  readonly floors = new EntranceFloors();
  entries: Entrance[] = [];
  readonly barriers: number[] = [];
  readonly obstacles: number[] = [];
  service?: Service;
  private model!: MetroModel;
  private buildings = new Map<Entrance, T.Group>();
  private opening?: Opening;
  private preview?: Service;
  // The other face of the island, and the one that will be waiting at the
  // next stop while the occupied train is between stations.
  private far?: Service;
  private farNext?: Service;
  private previewFar?: Service;
  private faceB = false;
  private upper = false;
  private cover?: T.Object3D;
  get cityVisible() {
    return !this.service || !!this.opening;
  }
  get streetReflections() {
    if (!this.opening) return !this.service;
    const e = this.opening.e,
      eye = this.view.camera.position;
    // Below the parapet there is no line of sight to a canal. A cube
    // captured here would project the underside of the pavement onto cars.
    return eye.y > e.z + 1.55 && (!!headstart(e) || local(e, eye.x, -eye.z).d < 0);
  }
  get visible() {
    return !!this.service || !!this.opening;
  }
  private halls = new Map<string, T.Group>();
  private nextSurvey = 0;
  private pendingSigns: T.CanvasTexture[] = [];
  private hall?: T.Group;
  private lift = new LiftRide();
  private car?: T.Object3D;
  private get yaw() {
    return this.view.yaw;
  }
  private set yaw(yaw: number) {
    this.view.yaw = yaw;
  }
  private frameAngle = 0;
  private hubAxis?: number;
  get mapYaw() {
    return this.yaw + this.frameAngle;
  }
  get mapHeading() {
    return this.heading + this.frameAngle;
  }
  get speed() {
    return this.pace;
  }
  private feet = new T.Vector3();
  private heading = 0;
  private x = 0;
  private z = 0;
  private clock = 0;
  private pace = 0;

  private branches: Branch[] = [];
  private reverse = false;
  private transfer = false;
  private crowd!: Passengers;
  private exchange = 0;
  private lastPhase: Service['phase'] = 'arrive';
  readonly surface = new T.Vector3();
  private anchor!: Entrance;
  constructor(
    private scene: T.Scene,
    rescue: Rescue,
    map: Minimap,
    inside: (x: number, y: number) => boolean,
    private figures: FigureBatch,
    private player: Player,
    railway: StationLayout | null,
    private view: ThirdPersonCamera,
    private sun: T.DirectionalLight,
    private sky: T.HemisphereLight,
  ) {
    for (const [station, points] of Object.entries({
      ...exits,
      ...linkExits,
    })) {
      for (const [number, [x, y, osm]] of Object.entries(points)) {
        // Search around the surveyed point first. Snapping to a pavement before
        // checking the whole building can shift an entrance twice.
        const origin = {
          station,
          number,
          ...streetSill(station, number, x, y),
          z: 0,
          estimated: !osm,
          angle: 0,
        };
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
        map.icons.push({
          kind: 'metro',
          x: e.x,
          y: e.y,
          name: station + ' ' + number + '口',
        });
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
    // A rail door at +x faces the south front: face A of the hub is the
    // building's own frame, turned a quarter.
    if (railway) this.hubAxis = railway.data.a - P / 2;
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
      unloadRoom(old);
      this.halls.delete(key);
      if (this.hall === old) {
        this.hall = undefined;
        this.car = undefined;
      }
    }
    return layout;
  }
  /** Build both rolling stocks, the light probe and the shared skin and
   * reflection programs behind the existing loading screen. Never allocate
   * a train, a passenger rig or an HDR pipeline on a collision callback. */
  prepare(renderer: T.WebGLRenderer, cube: StreetCube | null, samples: number, details: T.Object3D[], railway?: T.Group) {
    const m = (this.model = new MetroModel(renderer));
    const crowd = (this.crowd = new Passengers(m, this.figures));
    const p = this.player.position,
      e = this.near(p.x, -p.z, p.y, 40);
    const name = e ? hallFor(e.station, e.number) : '南门';
    const [s, far] = faces(name, serving(name)[0]);
    this.mount(name, false);
    // An arriving train starts 140 m away, outside the loader's view.
    // Include the open cars and their window reflections at the platform.
    s.phase = far.phase = 'dwell';
    far.time = 0;
    m.update(s, far);
    const out = renderer.getRenderTarget();
    // The graphics driver also builds pipelines per attachment format and
    // sample count. Match the real street target, including its stencil.
    const buffer = new T.WebGLRenderTarget(32, 32, {
      type: T.HalfFloatType,
      stencilBuffer: true,
      samples,
      depthTexture: new T.DepthTexture(32, 32, T.UnsignedInt248Type),
    });
    buffer.depthTexture!.format = T.DepthStencilFormat;
    const cam = m.camera;
    cam.aspect = this.view.camera.aspect;
    cam.updateProjectionMatrix();
    try {
      m.optics.street.prepare(renderer, samples);
      renderer.setRenderTarget(buffer);
      this.stream(p);
      this.prepareStreet(renderer, cube, details, e);
      if (railway) prepareRailway(renderer, this.scene, railway, this.figures.group);
      // Glass, the polished concourse floor and the street landing use
      // different clipping planes and lights. Prime each real view.
      let preparedUpper: boolean | undefined;
      for (const [x, y, z, yaw, upper, landing] of [
        [0, 0, 5, 0, false, false],
        [0, 0, 0, -P / 2, false, false],
        [2, 6, 25, 0, false, false],
        [0, 6, 33, 1.45, true, false],
        [0, 6, 33, 1.45, true, true],
      ] as const) {
        cam.position.set(x, y + 1.8, z);
        cam.rotation.set(-0.18, yaw, 0, 'YXZ');
        m.hideTracks(this.hall!, upper);
        m.lightFor(x, y, z);
        crowd.draw(renderer, s, false, 0, 0, {
          x,
          z,
          heading: P,
          pace: 0,
          look: this.player.look,
          landing: upper,
        });
        if (preparedUpper !== upper) {
          renderer.compile(this.figures.group, cam, m.scene);
          preparedUpper = upper;
        }
        this.warmShadows(() => m.optics.draw(renderer, m.scene, cam, cam, landing));
      }
    } finally {
      crowd.street();
      this.scene.add(this.figures.group);
      this.figures.begin(p, 0);
      this.figures.end();
      renderer.setRenderTarget(out);
      buffer.dispose();
    }
  }
  // Shadow variants depend on which pieces of clothing are visible. Prime
  // the ordinary one- and two-sided casters even with no one wearing them.
  private warmShadows(draw: () => void) {
    const hidden = new Map<T.Material, { part: T.InstancedMesh; before: T.Object3D['onBeforeShadow'] }>();
    this.figures.group.traverse((part) => {
      if (
        part instanceof T.InstancedMesh &&
        part.castShadow &&
        !part.visible &&
        !part.count &&
        !part.customDepthMaterial &&
        !hidden.has(part.material)
      ) {
        const before = part.onBeforeShadow;
        hidden.set(part.material, { part, before });
        part.visible = true;
        // THREE reuses one depth material across ordinary casters. Force
        // the loader to request both sides even when two coloured instance
        // batches are adjacent. Otherwise a change of draw order on the
        // stairs can be the first use of the double-sided program.
        part.onBeforeShadow = function (renderer, scene, eye, shadow, geometry, depth, group) {
          before.call(this, renderer, scene, eye, shadow, geometry, depth, group);
          depth.needsUpdate = true;
        };
      }
    });
    try {
      draw();
    } finally {
      for (const { part, before } of hidden.values()) {
        part.onBeforeShadow = before;
        part.visible = false;
      }
    }
  }
  private prepareStreet(renderer: T.WebGLRenderer, cube: StreetCube | null, details: T.Object3D[], e?: Entrance) {
    this.scene.updateMatrixWorld();
    const outwards = this.view.camera.clone();
    if (e) {
      const walk = pavement(e, 0, 3.45);
      outwards.position.set(walk.x, e.z + 1.15, -walk.y);
      outwards.rotation.set(0.09, e.angle + P, 0, 'YXZ');
    } else {
      outwards.position.copy(this.player.position);
      outwards.position.y += 1.75;
      outwards.rotation.set(-0.12, this.view.yaw + P, 0, 'YXZ');
    }
    outwards.fov = 100;
    outwards.updateProjectionMatrix();
    const culled: T.Mesh[] = [];
    const distant: T.Object3D[] = [];
    try {
      for (const group of details) {
        if (!group.visible) {
          distant.push(group);
          group.visible = true;
        }
        group.traverse((part) => {
          if (part instanceof T.Mesh && part.frustumCulled) {
            culled.push(part);
            part.frustumCulled = false;
          }
        });
      }
      // Prime the projected and reflected views, which differ in lighting
      // and shadow variants. Only the small loader target is drawn here.
      this.warmShadows(() => {
        if (cube) for (let i = 0; i < 6; i++) cube.step(renderer, this.scene, outwards, true);
        for (let i = 0; i < 2; i++) {
          renderer.shadowMap.needsUpdate = true;
          renderer.render(this.scene, outwards);
          outwards.rotation.y += P;
        }
      });
    } finally {
      for (const part of culled) part.frustumCulled = true;
      for (const group of distant) group.visible = false;
    }
  }
  private setOpening(through?: Opening) {
    this.opening = through;
    const cover =
      through && headstart(through.e) ? this.streetBuilding(through.e).getObjectByName('surface-only') : undefined;
    if (this.cover !== cover) {
      if (this.cover) this.cover.visible = true;
      if (cover) cover.visible = false;
      this.cover = cover;
    }
  }
  // A game normally starts blocks from the first station. Build the next
  // hall on approach, then upload its signs a few at a time. Keep the same
  // three-hall limit when walking between neighbouring entrances.
  private prefetch(renderer: T.WebGLRenderer, feet: T.Vector3) {
    if (this.clock >= this.nextSurvey) {
      this.nextSurvey = this.clock + 0.4;
      const e = this.near(feet.x, -feet.z, feet.y, 44);
      if (e) {
        const name = hallFor(e.station, e.number);
        if (!this.halls.has(name)) {
          const hall = this.stationHall(name);
          this.pendingSigns.length = 0;
          hall.traverse((obj) => {
            if (obj instanceof T.Mesh && obj.userData.roomSign && obj.material.map instanceof T.CanvasTexture)
              this.pendingSigns.push(obj.material.map);
          });
          return;
        }
        if (!this.opening && this.preview?.station !== name) {
          this.scout(name);
          this.model.update(this.preview!, this.previewFar);
        }
      }
    }
    for (let i = 0; i < 2 && this.pendingSigns.length; i++) renderer.initTexture(this.pendingSigns.pop()!);
  }
  streetView(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera, dt: number) {
    this.clock += dt;
    escalatorTime(this.clock);
    const eye = camera.position;
    this.stream(eye);
    const feet = this.player.position;
    if (!this.service) this.prefetch(renderer, feet);
    const e = this.service
      ? this.anchor
      : (this.near(feet.x, -feet.z, feet.y, 8) ?? this.near(eye.x, -eye.z, eye.y - 1.94, 14));
    if (!e) {
      this.setOpening();
      return;
    }
    const { u, d } = local(e, eye.x, -eye.z);
    if (!this.service && !this.model.optics.street.inView(camera, e, u, d)) {
      this.setOpening();
      return;
    }
    const name = hallFor(e.station, e.number);
    if (!this.service) {
      this.scout(name);
      this.mount(name, false);
      this.lift.reset(e.architecture === 'lift');
    }
    const portal = threshold(e.station, e.number, false, name);
    const shift = headstart(e);
    const width = e.widthScale ?? 1;
    const point = entryPoint(portal, u * width, d + shift);
    const cam = this.model.camera;
    cam.position.set(point.x, (e.hub ? 18 : 12) + eye.y - e.z, point.z);
    cam.quaternion.copy(camera.quaternion);
    cam.rotation.order = 'YXZ';
    cam.rotation.y += Math.atan2(portal.dx, portal.dz) - e.angle;
    cam.near = MetroModel.near;
    cam.fov = camera.fov;
    cam.aspect = camera.aspect;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    if (!this.service) {
      const player = local(e, feet.x, -feet.z);
      const hero = entryPoint(portal, player.u * width, player.d + shift);
      this.feet.set(hero.x, (e.hub ? 18 : 12) + feet.y - e.z, hero.z);
    }
    this.setOpening({ e, portal });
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
      if (!headstart(e) && Math.abs(u) < 1.7 && d > -0.34 && d < 4.3) return e.z + (e.architecture === 'lift' ? 2.46 : 2.73);
    }
    return null;
  }
  framing(x: number, y: number, h: number, yaw: number) {
    const e = this.near(x, y, h, 5.35);
    if (!e) return;
    const { u, d } = local(e, x, y),
      lift = e.architecture === 'lift';
    if (d < -4 || d > 3.95 || Math.abs(u) > 1.49 || Math.abs(h - e.z) > 0.51) return;
    const facing = Math.cos(yaw - e.angle);
    const amount =
      T.MathUtils.smoothstep(d, -3.61, 0.07) * (1 - T.MathUtils.smoothstep(Math.abs(u), lift ? 0.61 : 1.21, 1.49));
    const range = approachRange(e, facing);
    if (amount > 0)
      return {
        amount,
        range,
        pitch: clamp(this.view.pitch, -0.3, 0.85),
        cap: (x: number, z: number) => {
          const eye = local(e, x, -z);
          if (Math.abs(eye.u) > 1.51) return Infinity;
          return e.z + lensCap(e, eye.d, facing);
        },
      };
  }
  approach(e: Entrance) {
    const { u, d } = local(e, this.player.position.x, -this.player.position.z);
    const cut = headstart(e),
      lift = porch(e.station, e.number) === 'lift';
    if (
      d <= (cut ? 0.39 : lift ? 0.27 : 2.96) ||
      d > (cut ? 1.47 : lift ? 2.29 : 3.68) ||
      Math.abs(u) > (lift ? 0.61 : 1.25) ||
      Math.abs(this.player.position.y - e.z) > 0.46
    )
      return;
    this.anchor = e;
    this.pendingSigns.length = 0;
    this.surface.copy(this.player.position);
    const hall = hallFor(e.station, e.number);
    this.scout(hall);
    this.service = this.preview;
    this.far = this.previewFar;
    this.faceB = false;
    this.upper = true;
    this.station();
    this.lift.reset(lift);
    const portal = threshold(e.station, e.number, this.reverse, hall);
    const a = Math.atan2(portal.dx, portal.dz) - e.angle;
    const width = e.widthScale ?? 1,
      usable = width * 1.5 - 0.425;
    const point = entryPoint(portal, clamp(u * width, -usable, usable), d + cut);
    this.x = point.x;
    this.z = point.z;
    this.frameAngle = -a;
    this.view.rebase(this.player.position, this.feet.set(this.x, this.floor(this.x, this.z), this.z), a);
    this.heading = this.player.heading + a;
    this.pace = this.player.speed;
    this.crowd.hero.resume(this.player.walkPhase, this.pace);
  }
  private scout(name: string) {
    if (this.preview?.station !== name) [this.preview, this.previewFar] = faces(name, serving(name)[0]);
  }
  private board(station: string, line = serving(station)[0]) {
    [this.service, this.far] = faces(station, line);
    this.farNext = undefined;
    this.faceB = false;
  }
  private station() {
    const s = this.service!,
      lines = serving(s.station);
    this.reverse = lines[1] === s.line;
    this.transfer = lines.length > 1;
    this.branches = layouts[s.station];

    this.mount(s.station, this.reverse, this.faceB);
    this.preview = this.previewFar = undefined;
    this.lift.reset(false);
  }
  private mount(name: string, reverse: boolean, faceB = false) {
    // The hall is modelled around the first line's face A. The second line
    // sees it turned about the middle of the hall, face B about the island.
    const turn = reverse !== faceB ? P : 0,
      shift = reverse ? (faceB ? ISLAND - 64 : 64) : faceB ? ISLAND : 0;
    if (this.hall && this.hall === this.halls.get(name)) {
      this.hall.rotation.y = turn;
      this.hall.position.z = shift;
      return;
    }
    const hall = this.stationHall(name);
    this.hall?.removeFromParent();
    this.hall = hall;
    hall.rotation.y = turn;
    hall.position.z = shift;
    this.model.platform.add(hall);
    this.car = hall.getObjectByName('lift-car');
  }
  private gate() {
    const station = this.service!.station;
    if (station === railHub) {
      const door = railDoorAt(this.x, this.z);
      if (!door) return;
      const e = this.entries.find((e) => e.hub && e.number === door.number)!;
      const portal = threshold(railHub, e.number);
      return {
        e,
        portal,
        ...doorLocal(portal, this.x, this.z),
        angle: e.angle - Math.atan2(portal.dx, portal.dz),
      };
    }
    const path = passageAt(this.x, this.z, this.branches, this.reverse);
    const branch = path?.exit ?? this.branches[exitAt(this.x, this.z, this.branches, this.reverse)];
    if (!branch || Math.abs(this.x) < 14) return;
    const owner = path?.exit ? path.c.name : station;
    const e = this.entries.find((e) => e.station === owner && e.number === branch.number)!;
    const portal = threshold(owner, e.number, this.reverse, station);
    return {
      e,
      portal,
      ...doorLocal(portal, this.x, this.z),
      angle: e.angle - Math.atan2(portal.dx, portal.dz),
    };
  }
  /** Map azimuth of the occupied frame: its -x runs the way the near train
   * leaves, towards the next stop of the line in that direction. Inside a
   * gallery +x runs north to south. The railway hub keeps the frame of the
   * station building. */
  private axisAngle(): number | undefined {
    const s = this.service!;
    const path = passageAt(this.x, this.z, this.branches, this.reverse);
    let vx: number, vy: number;
    if (path?.clear) {
      const n = this.guide.centre(path.c.north),
        so = this.guide.centre(path.c.south);
      vx = path.sign * (n.x - so.x);
      vy = path.sign * (n.y - so.y);
    } else {
      if (s.station === railHub) return this.hubAxis === undefined ? undefined : this.hubAxis - (this.faceB ? P : 0);
      const stops = s.line.stops,
        i = stops.indexOf(s.station),
        here = this.guide.centre(s.station);
      const ahead = stops[i + s.direction],
        behind = stops[i - s.direction];
      const p = ahead ? this.guide.centre(ahead) : behind ? this.guide.centre(behind) : undefined;
      if (!p) return;
      const k = ahead ? 1 : -1;
      vx = k * (p.x - here.x);
      vy = k * (p.y - here.y);
    }
    return Math.atan2(-vy, -vx);
  }
  private floor = (x: number, z: number) => {
    const h = height(x, z, this.branches, this.reverse, this.lift.y, this.upper, this.faceB);
    return this.branches === layouts[railHub] ? h : h + landingHeight * T.MathUtils.smoothstep(h, 11.82, 12);
  };
  /** Advance the same third-person camera in station coordinates. Its street
   * counterpart is the rigid transform through this specific opening. */
  focusStreet(camera: T.PerspectiveCamera, dt: number) {
    const s = this.service!,
      gate = this.gate();
    // On the platform, aboard and in the hall the frame follows the real
    // bearing of the line (or gallery). Only the last stretch of an exit
    // corridor turns it towards the azimuth of that street opening, which it
    // must match exactly at the threshold (ISSUES B254).
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    const axis = this.axisAngle() ?? this.frameAngle;
    let desired = axis;
    if (gate) {
      this.anchor = gate.e;
      desired = axis + wrap(gate.angle - axis) * (1 - T.MathUtils.smoothstep(gate.d, 13, 19));
    } else if (this.anchor.station !== s.station) this.anchor = this.entries.find((e) => e.station === s.station)!;
    this.frameAngle += wrap(desired - this.frameAngle) * (gate && gate.d <= 4 ? 1 : 1 - Math.exp(-dt * 3));
    const e = this.anchor;
    const yaw = this.yaw + (this.view.lookBack ? P : 0);
    const lift = gate?.e.architecture === 'lift' && gate.d <= 4;
    const depth = gate ? gate.d - headstart(e) : Infinity;
    const facing = Math.cos(yaw + (gate?.angle ?? this.frameAngle) - e.angle);
    const edgeRange = approachRange(e, facing);
    const range =
      this.z < 1.94
        ? 2.05
        : T.MathUtils.lerp(edgeRange, lift ? 1.83 : this.view.indoorRange, T.MathUtils.smoothstep(depth, 3, 6));
    let reach = range;
    for (let d = 0.06; d <= range; d += 0.06) {
      const x = this.x + d * Math.sin(yaw),
        z = this.z + d * Math.cos(yaw);
      if (gate && gate.d < 7) {
        const at = doorLocal(gate.portal, x, z);
        if (at.d < 3.99 && (!lift || this.lift.opening(true) > 0.86)) {
          // The lens can still be on the pavement behind a walker on the stairs.
          if (at.d < headstart(e) || Math.abs(at.u) < (lift ? 0.66 : (e.widthScale ?? 1) * 1.35)) continue;
        }
      }
      if (!this.allows(x, z)) {
        reach = Math.max(0, d - 0.06);
        break;
      }
    }
    this.feet.set(this.x, this.floor(this.x, this.z), this.z);
    this.view.onFoot(this.heading, this.pace);
    this.view.update(dt, this.feet, {
      range: reach,
      floor: this.floor,
      ceiling: (x, z, floor) => {
        const roof = floor + (lift ? 2.33 : this.z < 1.94 ? 2.14 : 2.42);
        if (!gate) return roof;
        const d = doorLocal(gate.portal, x, z).d - headstart(e);
        const cap = (e.hub ? 18 : 12) + lensCap(e, d, facing);
        return d < 0 ? cap : Math.min(cap, roof);
      },
    });
    const cam = this.model.camera;
    cam.position.copy(camera.position);
    cam.quaternion.copy(camera.quaternion);
    // A grab pole can be at the lens when following a walker along the aisle.
    cam.near = this.z < 1.94 ? 0.3 : MetroModel.near;
    cam.fov = camera.fov;
    cam.aspect = camera.aspect;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    // Track the actual exit at street level, both ends of a pedestrian
    // link and the stop centres on the route while aboard. The origin of
    // a different exit (sometimes a block away) must not jump onto the map.
    const path = passageAt(this.x, this.z, this.branches, this.reverse);
    const link = path?.clear ? path : undefined;
    const here = this.guide.centre(link ? link.c.north : s.station);
    this.surface.set(here.x, e.z, -here.y);
    const destination = link?.c.south ?? (s.phase === 'travel' ? s.next : undefined);
    if (destination) {
      const next = this.guide.centre(destination);
      const t = link ? clamp(link.along / link.c.length, 0, 1) : 0.5 - 0.5 * Math.cos((Math.PI * s.time) / 22);
      this.surface.lerp(this.nextAnchor.set(next.x, e.z, -next.y), t);
    }
    if (gate && gate.d < 16) {
      const p = pavement(e, gate.u / (e.widthScale ?? 1), depth);
      this.surface.lerp(this.nextAnchor.set(p.x, e.z, -p.y), 1 - T.MathUtils.smoothstep(gate.d, 4, 16));
    }
    if (gate && gate.d < 13) {
      const eye = doorLocal(gate.portal, cam.position.x, cam.position.z);
      const street = pavement(e, eye.u / (e.widthScale ?? 1), eye.d - headstart(e));
      camera.position.set(street.x, e.z + cam.position.y - (e.hub ? 18 : 12), -street.y);
      camera.rotation.y += gate.angle;
    } else {
      camera.position.copy(this.surface);
      camera.position.y += 1.65;
      camera.rotation.set(-0.04, this.mapYaw, 0, 'YXZ');
    }
    this.stream(gate && gate.d < 13 ? camera.position : this.surface);
    const eye = gate && doorLocal(gate.portal, cam.position.x, cam.position.z);
    const behind = eye && eye.d > (headstart(e) ? 7.6 : 4.28) && facing > 0.78;
    // At the lower lift doors the street remains hidden, including when
    // standing just outside the cabin in the underground corridor.
    const exterior = gate && gate.d < 13 && !behind && (e.architecture !== 'lift' || this.lift.opening(true) > 0.02);
    this.setOpening(exterior ? gate : undefined);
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
      this.upper,
      this.faceB,
      carReach(s.line.id),
    );
  }
  render(renderer: T.WebGLRenderer, streetCamera: T.PerspectiveCamera, grade: ColourGrade | null) {
    const m = this.model,
      s = this.service ?? this.preview!;
    const cam = m.camera,
      street = m.optics.street;
    const far = this.service
      ? s.phase === 'travel' && s.time > 11
        ? this.farNext
        : this.far
      : this.previewFar;
    m.update(s, far);
    if (this.car) moveLift(this.car, this.lift);
    escalatorTime(this.clock);
    const { x, y, z } = this.feet;
    const gate = this.service && this.gate();
    const closedLift = gate?.e.architecture === 'lift' && gate.d <= 4.1 && this.lift.opening(false) < 0.02;
    const landing = !!this.opening || (y > 7 && !!gate) || closedLift;
    // Through the concourse floor only the stair by the paid gates can
    // see the platform. Retain the floor mirror throughout the hall, but
    // omit the train and its lights until approaching those gates.
    const upper = landing || m.aboveTracks(x, y, z);
    m.hideTracks(this.hall!, upper);
    m.lightFor(x, y, z);
    street.clear();
    const lens = this.opening ? streetCamera : cam;
    // Match the street's Lambert light through the landing, then let the
    // overhead strips take over during the first metres of the descent.
    const light = this.crowd.daylight;
    light.doorPlane.value.w = 0;
    if (this.opening) {
      const {
        e,
        portal: { x, z, dx, dz },
      } = this.opening;
      const lift = e.architecture === 'lift';
      const start = lift ? 0.39 : headstart(e) ? 4 : 3.12;
      light.doorPlane.value.set(dx, dz, x * dx + z * dz - start, lift ? 1.5 : 3.5);
      light.streetDirection.value
        .subVectors(this.sun.position, this.sun.target.position)
        .transformDirection(streetCamera.matrixWorldInverse);
      light.streetSun.value.copy(this.sun.color).multiplyScalar(this.sun.intensity);
      light.streetSky.value.copy(this.sky.color).multiplyScalar(this.sky.intensity);
      light.streetGround.value.copy(this.sky.groundColor).multiplyScalar(this.sky.intensity);
    }
    grade?.begin(renderer, lens);
    if (this.opening) street.capture(renderer, this.scene, streetCamera, this.opening, grade?.target.samples ?? 0);
    else if (gate && (this.lift.busy || this.pace > 0.01 || streetBelt(x, z, this.branches, this.reverse))) {
      street.prime(renderer, this.scene, streetCamera, gate.e, this.clock);
    }
    try {
      this.crowd.draw(
        renderer,
        s,
        this.service ? this.reverse : false,
        this.clock,
        this.exchange,
        {
          x,
          z,
          heading: this.heading,
          pace: this.pace,
          look: this.player.look,
          floor: y,
          outside: !this.service,
          landing: upper,
          upper: this.upper,
          faceB: !!this.service && this.faceB,
        },
        this.service ? this.far : this.previewFar,
      );
      m.optics.draw(renderer, m.scene, cam, lens, landing);
      grade?.present(renderer);
    } finally {
      this.crowd.street();
      this.scene.add(this.figures.group);
    }
  }
  update(dt: number, input: Input) {
    const s = this.service!,
      prev = s.station;
    this.clock += dt;
    this.lift.tick(dt);
    // Keep both sets of doors open while anyone is standing on the sill.
    const before = s.phase;
    if (!(s.phase === 'dwell' && this.z >= 1.08 && this.z < 1.95)) s.tick(dt);
    this.far?.tick(dt);
    this.farNext?.tick(dt);
    // A train of the opposite direction is already on its way to the next stop.
    if (s.phase === 'travel' && before !== 'travel')
      this.farNext = new Service(s.next!, s.line, -s.direction, 2 + ((this.clock * 7.3) % 9));
    if (prev !== s.station) {
      this.far = this.farNext ?? new Service(s.station, s.line, -s.direction, 5);
      this.farNext = undefined;
      this.station();
    }
    if (s.phase === 'dwell') {
      if (this.lastPhase !== 'dwell') this.exchange = 0;
      this.exchange += dt;
      if (s.next && this.exchange < 3.95) s.time = Math.min(s.time, 6.92);
    }
    this.lastPhase = s.phase;
    const dx = +input.isDown('KeyD', 'ArrowRight') - +input.isDown('KeyA', 'ArrowLeft'),
      dz = +input.isDown('KeyS', 'ArrowDown') - +input.isDown('KeyW', 'ArrowUp');
    const running = input.isDown('ShiftLeft', 'ShiftRight');
    const stairs = flightAt(this.x, this.z, this.branches, this.reverse, this.clock, this.faceB);
    const entry = this.gate();
    const atLanding = entry && entry.e.architecture !== 'lift' && entry.d < 4;
    const speed = this.lift.busy
      ? 0
      : stairs
        ? running
          ? 1.54
          : 0.92
        : atLanding
          ? running
            ? 4.2
            : 1.4
          : running
            ? 4.4
            : 2.25;
    const step = (dt * speed) / Math.max(1, Math.hypot(dx, dz)),
      n = Math.max(1, Math.ceil(step / 0.065));
    const vx = (step * (dx * Math.cos(this.yaw) + dz * Math.sin(this.yaw))) / n,
      vz = (step * (dz * Math.cos(this.yaw) - dx * Math.sin(this.yaw))) / n;
    if (!this.faceB && onBelt(this.x, this.z)) {
      this.x += dt * beltSpeed;
      if (!dx && !dz) this.heading = P / 2;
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
      if (!this.faceB) this.upper = level(this.x, this.z, this.upper);
    }
    if (!s.aboard && !this.upper) {
      // Walking past the axis of the island makes the other face the occupied
      // one. The stair core is only modelled from face A.
      const c = this.faceB ? otherFace(this.x, this.z) : { x: this.x, z: this.z };
      const core = c.x >= RAMP - 0.12 && c.x < 0.92 && Math.abs(c.z - MID) < 1.5;
      if (core ? this.faceB : this.z > MID + 0.3) this.cross();
    }
    const distance = Math.hypot(this.x - ox, this.z - oz);
    this.pace = distance / Math.max(0.001, dt);
    this.player.indoorStep(dt, this.pace);

    if (distance > 0.001) {
      const turn = Math.atan2(this.x - ox, this.z - oz) - this.heading;
      this.heading += clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -dt * 10, dt * 10);
    }
    if (this.z > 40 && this.transfer && Math.abs(this.x + 2) < 1.08) {
      // Opposite platforms share the same hall. Rotate the entire reference frame together.
      const p = opposite(this.x, this.z);
      this.turnFrame(p.x, p.z, P);
      this.board(s.station, serving(s.station)[this.reverse ? 0 : 1]);
      this.station();
    }
    const next = passageShift(this.x, this.z, this.branches, this.reverse);
    if (next) {
      // Keep the same absolute distance along the gallery as its local origin changes.
      this.turnFrame(next.x, next.z, next.turn);
      this.board(next.station);
      this.station();
    }
    const gate = this.gate();
    if (gate?.e.architecture === 'lift' && gate.d < 3.75)
      this.lift.approach(gate.d, gate.d - doorLocal(gate.portal, ox, oz).d);
    if (gate && gate.d <= 0.2 + headstart(gate.e)) {
      const { e, angle } = gate;
      const p = pavement(e, gate.u / (e.widthScale ?? 1), gate.d - headstart(e));
      this.scene.add(this.figures.group);
      const surface = e.hub ? e.z : (this.floors.at(p.x, p.y) ?? e.z);
      this.view.rebase(
        this.feet.set(this.x, this.floor(this.x, this.z), this.z),
        this.nextAnchor.set(p.x, surface, -p.y),
        angle,
      );
      this.frameAngle = 0;
      this.service = undefined;
      return {
        ...p,
        z: e.z,
        heading: this.heading + angle,
        yaw: this.yaw,
        pace: this.pace,
        phase: this.crowd.hero.phase,
        pitch: this.view.pitch,
        station: e.station,
        number: e.number,
        passage: !!byPassageName(e.station),
      };
    }
  }
  private cross() {
    const p = otherFace(this.x, this.z);
    this.turnFrame(p.x, p.z, P);
    [this.service, this.far] = [this.far, this.service];
    this.faceB = !this.faceB;
    const s = this.service!;
    this.lastPhase = s.phase;
    this.exchange = s.phase === 'dwell' ? s.time : 0;
    this.mount(s.station, this.reverse, this.faceB);
  }
  private turnFrame(x: number, z: number, turn: number) {
    this.view.rebase(this.feet.set(this.x, 0, this.z), this.nextAnchor.set(x, 0, z), turn);
    this.x = x;
    this.z = z;
    this.heading += turn;
    this.frameAngle -= turn;
  }
  entrancePrompt(e: Entrance) {
    const inward = Math.cos(this.mapYaw - e.angle) >= 0;
    return L(
      stationName(e.station) + ' ' + e.number + '口' + (inward ? ' · 步行进站' : ' · 出站'),
      place(e.station) + (inward ? ' · Entrance ' + e.number + ' · Walk inside' : ' · Exit ' + e.number),
    );
  }
  /** Keep the existing street label until the first tread is behind the walker. */
  updateHud(hud: Hud) {
    const s = this.service!,
      lines = serving(s.station),
      gate = this.gate();
    if (gate && gate.d < (gate.e.architecture === 'lift' ? 1.68 : 4.25)) {
      hud.setPrompt(this.entrancePrompt(gate.e));
      return false;
    }
    let name = L(stationName(s.station), place(s.station)),
      detail: string,
      action: string;
    const path = passageAt(this.x, this.z, this.branches, this.reverse);
    if (gate?.e.architecture === 'lift' && gate.d <= 5) {
      detail = L(gate.e.number + ' 号口 · 无障碍电梯', 'Exit ' + gate.e.number + ' · Accessible lift');
      action = this.lift.busy
        ? this.lift.upward
          ? L('上行至地面', 'Going up to street')
          : L('下行至站厅', 'Going down to concourse')
        : L('走入轿厢中部，开门后向前走', 'Walk into the lift, then through the opposite doors');
    } else if (path?.clear) {
      const { c, along } = path;
      name = L(c.name, place(c.north) + ' – ' + place(c.south));
      detail = path.exit
        ? L(path.exit.number + ' 号口 · ' + path.exit.landmark, 'Exit ' + path.exit.number)
        : L('步行通道', 'Pedestrian link');
      action =
        L(c.north + '站', place(c.north)) +
        ' ' +
        Math.round(Math.max(0, along)) +
        ' m · ' +
        L(c.south + '站', place(c.south)) +
        ' ' +
        Math.round(Math.max(0, c.length - along)) +
        ' m';
    } else if (s.station === railHub && this.upper) {
      if (Math.abs(this.x) > 29.65) {
        const south = this.x > 0;
        detail = south ? L('到达大厅 · 南广场', 'Arrivals · South Square') : L('到达大厅 · 北站房', 'Arrivals · North Hall');
        action = L(
          '上楼前往铁路进站口' + (south ? '和游船码头' : '') + ' · 下楼乘地铁 2 / 4 号线',
          'Up to trains' + (south ? ' and ferry' : '') + ' · Down to metro lines 2 / 4',
        );
      } else if (this.z > 42) {
        detail = L('2 号线 · 站台', 'Line 2 · Platform');
        action = L('两端均在开放区外，乘 4 号线返回古城', 'Both directions outside play area · Take Line 4 to Old Town');
      } else {
        detail = L('4 号线站厅 · 铁路换乘', 'Line 4 · Railway interchange');
        action = L(
          '4 号口 南广场 / 码头 · 1a、2a 北站房 · 3 号口仅进站',
          'Exit 4 South Square / Ferry · 1a, 2a North Hall · 3 Entry only',
        );
      }
    } else if (this.upper) {
      detail = gate
        ? L(gate.e.number + ' 号口' + (gate.e.estimated ? '（估位）' : ''), 'Exit ' + gate.e.number)
        : L('站厅', 'Concourse');
      if (lines.length > 1) {
        const route = lines.map((l) => l.id).join(' / ');
        detail += L(' · ' + route + ' 号线换乘', ' · Transfer ' + route);
      }
      action = L('沿站台指示下楼 · 黄牌指向出口', 'Follow signs down to platforms · Yellow signs for exits');
    } else {
      const open = s.phase === 'dwell',
        door = atDoor(this.x);
      action = open
        ? s.aboard
          ? !s.next
            ? L('已到开放区最后一站，请下车，列车将等候', 'Last playable stop · Alight here · Train will wait')
            : L('走出车门下车', 'Walk out to alight')
          : s.next
            ? L(door ? '向车内走上车' : '对准黄色箭头，走进车门', 'Walk through the open doors')
            : L('本方向开往城外，未开放 · 请到对面站台', 'This train leaves the play area · Use the opposite platform')
        : L(
            {
              arrive: '列车进站',
              depart: '列车离站',
              open: '正在开门',
              close: '正在关门',
              travel: '行驶中',
              dwell: '',
            }[s.phase],
            s.phase,
          );
      detail = L(s.line.id + ' 号线 · 往' + s.destination, 'Line ' + s.line.id + ' → ' + place(s.destination));
      if (s.next) action += L(' · 下一站 ' + s.next, ' · Next ' + place(s.next));
      if (!s.aboard && this.far)
        action += L(' · 对面站台往' + this.far.destination, ' · Opposite platform → ' + place(this.far.destination));
    }
    const guide = this.guide.instruction(s);
    hud.setLocation(name, detail, L('苏州轨道交通 · SUZHOU RAIL TRANSIT', 'SUZHOU RAIL TRANSIT'));
    hud.setPrompt(guide ? action + '\n' + guide : action);
    return true;
  }
}
