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
import { Passengers, freeSeat, type Ground } from './passengers';
import { PlanRoutes, type PreparedRoutes, inboundOn as planIn, outboundOn as planOut } from './planFlows';
import { flightAt } from './footing';
import { transferDoor } from './island';
import type { Minimap } from '../minimap';
import linkExits from './passage-exits.json';
import exits from './exits.json';
import { L, place } from '../lang';
import type { StationLayout } from '../world/stationLayout';
import type { StreetCube } from '../world/shading';
import { prepareRailway } from '../world/railwayLight';
import { releaseStandIns, standIns } from './warmStreet';
import rail from '../world/railway.json';
import { STATION_Y } from '../world/surfaceLevels';
import { Service, faces, serving, railHub, stationName } from './network';
import { MetroModel, unloadRoom } from './model';
import { concourse } from './hall';
import type { ColourGrade } from '../grade';
import type { Opening } from './opening';
import { EntranceFloors, landingHeight, matchStair, type Entrance, local, pavilion, pavement, site } from './entrance';
import { carReach, streetBelt } from './path';
import { StationFrame, CABIN } from './stationFrame';
import { buildPlans } from './plans';
import { planHall } from './planHall';
import { arrival, faceB, toS } from './stationPlan';
import { SIDE_GAP, acrossTracks } from './island';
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
const flapAt = new T.Vector3(),
  flapDir = new T.Vector3();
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
  /** The train's pull on a standing walker (B259): the platform's last x, its
   * speed and acceleration in the car's frame, and the lean (rad) with its rate. */
  private carPull = { x: NaN, v: 0, a: 0, lean: 0, rate: 0 };
  /** On a car bench (B259): the place (x from the train's middle, which side), where from, how far down 0..1, and which way. */
  private sitting?: { x: number; side: number; fromX: number; fromZ: number; k: number; dir: number };
  private farNext?: Service;
  private previewFar?: Service;
  private faceB = false;
  private upper = false;
  /** City stations by name, each with its plan (ISSUES B255); the railway
   * hub keeps its own hall. `sf` is the occupied one, `y` the walker's floor. */
  private plans = new Map<string, StationFrame>();
  private sf?: StationFrame;
  private y = 0;
  private routes = new Map<string, PlanRoutes>();
  private cover?: T.Object3D;
  get cityVisible() {
    return !this.service || !!this.opening;
  }
  // The street can also be drawn offscreen to prime an upcoming exit.
  get needsStreet() {
    return this.cityVisible || !!this.gate();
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
  /** The hall's gate flap leaves (B256) and when they last moved. */
  private flaps: T.Object3D[] = [];
  private hallLights: T.PointLight[] = [];
  private hallEye = new T.Vector3();
  private flapClock = 0;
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
    for (const [name, plan] of buildPlans(
      this.entries.filter((e) => !e.hub),
      (s) => this.guide.centre(s),
    ))
      this.plans.set(name, new StationFrame(plan));
    this.prepareRoutes();
  }

  // Start while the city is loading. A gallery can put over 130,000 cells
  // into one station's grid. Never build those on first sight of the stairs.
  private prepareRoutes() {
    let worker: Worker | undefined;
    try {
      worker = new Worker(new URL('./routeWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<{ station: string; routes: PreparedRoutes }>) => {
        const sf = this.plans.get(data.station)!;
        this.routes.set(data.station, new PlanRoutes(sf.plan, data.routes));
        if (this.routes.size === this.plans.size) worker?.terminate();
      };
      worker.onerror = () => worker?.terminate();
      for (const sf of this.plans.values()) worker.postMessage(sf.plan);
    } catch {
      // A browser that blocks workers can still use the synchronous path.
      worker?.terminate();
    }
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
    let budget = this.service?.aboard ? 1 : Infinity;
    // Keep collision, route markers and thresholds permanently. Stream
    // only the visible buildings, with hysteresis at the visibility limit.
    for (const e of this.entries) {
      if (e.hub) continue;
      const d = (eye.x - e.x) ** 2 + (eye.z + e.y) ** 2;
      if (d < 235 * 235) {
        if (!this.buildings.has(e) && budget-- <= 0) continue;
        this.streetBuilding(e).visible = true;
      } else {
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
    else layout = this.plans.has(name) ? planHall(this.plans.get(name)!.plan) : concourse(name);
    this.halls.set(name, layout);
    if (this.halls.size > 3) {
      // While prefetching on a train the current hall is still mounted.
      const [key, old] = [...this.halls].find(([, room]) => room !== this.hall)!;
      unloadRoom(old);
      this.halls.delete(key);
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
    this.mount(name, false, false, s.line.id);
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
        [0, 0, 0, P, false, false],
        [0, 0, 0, -P / 2, false, false],
        [2, 6, 25, 0, false, false],
        [1, 6, 6.7, P / 2, false, false],
        [1, 6, 6.7, P / 2, true, false],
        [0, 6, 33, 1.45, true, false],
        [0, 6, 33, 1.45, true, true],
      ] as const) {
        cam.position.set(x, y + 1.8, z);
        cam.rotation.set(-0.18, yaw, 0, 'YXZ');
        m.hideTracks(this.hall!, upper);
        this.lightHall();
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
          // Include every outfit in the clipped mirrors too. A particular
          // accessory may first come into view halfway down the stairs.
          const planes = renderer.clippingPlanes;
          try {
            for (const clip of [[], [new T.Plane()]]) {
              renderer.clippingPlanes = clip;
              m.compileRoom(renderer, upper);
            }
          } finally {
            renderer.clippingPlanes = planes;
          }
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
    const clock = performance.now();
    const stand = standIns(this.scene, [this.figures.group, ...details]);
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
      // The stand-ins go through every pass: the street reflection cube keeps
      // updating in play and needs its own pipelines (one pass left the stair
      // frames at 41–56 ms instead of 35–39).
      this.scene.add(stand);
      this.warmShadows(() => {
        if (cube) for (let i = 0; i < 6; i++) cube.step(renderer, this.scene, outwards, true);
        for (let i = 0; i < 2; i++) {
          renderer.shadowMap.needsUpdate = true;
          renderer.render(this.scene, outwards);
          outwards.rotation.y += P;
        }
      });
    } finally {
      // Read by metro-smoke --transitions: how many and how long the loader spent.
      (globalThis as { __standIns?: unknown }).__standIns = {
        count: stand.children.length,
        ms: Math.round(performance.now() - clock),
      };
      releaseStandIns(stand);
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
  private queueHall(name: string) {
    const hall = this.stationHall(name);
    this.pendingSigns.length = 0;
    hall.traverse((obj) => {
      if (obj instanceof T.Mesh && obj.userData.roomSign && obj.material.map instanceof T.CanvasTexture)
        this.pendingSigns.push(obj.material.map);
    });
  }

  private uploadSigns(renderer: T.WebGLRenderer) {
    for (let i = 0; i < 2 && this.pendingSigns.length; i++) renderer.initTexture(this.pendingSigns.pop()!);
  }

  private prefetch(renderer: T.WebGLRenderer, feet: T.Vector3) {
    if (this.clock >= this.nextSurvey) {
      this.nextSurvey = this.clock + 0.4;
      const e = this.near(feet.x, -feet.z, feet.y, 44);
      if (e) {
        const name = hallFor(e.station, e.number);
        if (!this.halls.has(name)) {
          this.queueHall(name);
          return;
        }
        if (!this.opening && this.preview?.station !== name) {
          this.scout(name);
          this.model.update(this.preview!, this.previewFar);
        }
      }
    }
    this.uploadSigns(renderer);
    this.model.uploadBoard(renderer);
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
      this.mount(name, false, false, this.preview!.line.id);
      this.lift.reset(e.architecture === 'lift');
    }
    const portal = this.portalOf(e.station, e.number, name);
    const shift = headstart(e);
    const width = e.widthScale ?? 1;
    const point = entryPoint(portal, u * width, d + shift);
    const cam = this.model.camera;
    cam.position.set(point.x, this.streetLevel(e) + eye.y - e.z, point.z);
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
      this.feet.set(hero.x, this.streetLevel(e) + feet.y - e.z, hero.z);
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
    this.y = this.streetLevel(e);
    this.lift.reset(lift);
    const portal = this.portalOf(e.station, e.number, hall);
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
    if (this.preview?.station === name) return;
    // 乐桥's line 1 reaches the hall only through line 4's platforms (B256):
    // a walker coming in from the street belongs to a line that has a stair.
    const decks = this.plans.get(name)?.plan.decks ?? [];
    const line = serving(name).find((l) => !decks.find((d) => d.line === l.id)?.twin) ?? serving(name)[0];
    [this.preview, this.previewFar] = faces(name, line);
  }
  private board(station: string, line = serving(station)[0]) {
    [this.service, this.far] = faces(station, line);
    this.farNext = undefined;
    this.faceB = false;
  }
  private station() {
    const s = this.service!,
      lines = serving(s.station),
      plan = this.plans.has(s.station);
    // In a planned station every line keeps the station's own frame.
    this.reverse = !plan && lines[1] === s.line;
    this.transfer = !plan && lines.length > 1;
    this.branches = layouts[s.station];

    this.mount(s.station, this.reverse, this.faceB, s.line.id);
    this.preview = this.previewFar = undefined;
    this.lift.reset(false);
  }
  private mount(name: string, reverse: boolean, faceB = false, line?: number) {
    // A city station's hall is drawn in its own frame S and placed in the
    // occupied face's frame (B255). The hub's is modelled around the first
    // line's face A; the second line sees it turned about the middle of the
    // hall, face B about the island.
    const sf = (this.sf = this.plans.get(name));
    let turn = reverse !== faceB ? P : 0,
      shift = { x: 0, y: 0, z: reverse ? (faceB ? ISLAND - 64 : 64) : faceB ? ISLAND : 0 };
    if (sf) {
      if (line !== undefined) sf.deck = sf.plan.decks.find((d) => d.line === line) ?? sf.plan.decks[0];
      sf.faceB = faceB;
      const pose = sf.pose,
        back = toS({ x: 0, z: 0, a: -pose.a, y: 0 }, pose.x, pose.z);
      turn = -pose.a;
      shift = { x: -back.x, y: -pose.y, z: -back.z };
    }
    if (!this.hall || this.hall !== this.halls.get(name)) {
      const hall = this.stationHall(name);
      this.hall?.removeFromParent();
      this.hall = hall;
      this.model.platform.add(hall);
      this.car = hall.getObjectByName('lift-car');
      this.flaps = [];
      this.hallLights = [];
      hall.traverse((o) => {
        if (o.name === 'flap') this.flaps.push(o);
        if (o instanceof T.PointLight) this.hallLights.push(o);
      });
    }
    this.hall.rotation.y = turn;
    this.hall.position.set(shift.x, shift.y, shift.z);
    const twin = !!sf?.deck.twin;
    // 乐桥: each side of the transfer door shows the other as a stand-in (B256).
    for (const child of this.hall.children) {
      if (child.name === 'standin-platform') child.visible = twin;
      if (child.name === 'standin-island') child.visible = !twin;
    }
    this.model.layout(
      !!sf?.deck.side,
      sf ? sf.mirrored : faceB,
      twin,
      sf?.plan.transfer && sf.deck.side ? transferDoor(sf.faceB) : undefined,
    );
  }
  // Three compiles a full set of programs per light count. A hall has
  // 3–6 lamps, 16 m apart with a 15 m range. The nearest three cover the
  // walker and both neighbours without changing programs at every stop.
  private lightHall() {
    const lights = this.hallLights;
    if (lights.length <= 3) return;
    const eye = this.hall!.worldToLocal(this.hallEye.copy(this.model.camera.position));
    lights.sort((a, b) => a.position.distanceToSquared(eye) - b.position.distanceToSquared(eye));
    for (let i = 0; i < lights.length; i++) lights[i].visible = i < 3;
  }
  /** Threshold of an entrance in the occupied frame. */
  private portalOf(owner: string, number: string, station: string) {
    const sf = this.plans.get(station);
    if (!sf) return threshold(owner, number, this.reverse, station);
    const door = sf.plan.doors.find((d) => d.owner === owner && d.number === number)!;
    return sf.portal(door);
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
    if (this.sf) {
      const at = this.sf.door(this.x, this.z, this.y, this.upper);
      if (!at) return;
      const e = this.entries.find((e) => e.station === at.door.owner && e.number === at.door.number)!;
      return {
        e,
        portal: at.portal,
        ...doorLocal(at.portal, this.x, this.z),
        angle: e.angle - Math.atan2(at.portal.dx, at.portal.dz),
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
    if (this.sf) return this.sf.frameAngle;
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
  /** Floor height in the occupied frame, before the street landing's lip. */
  private ground(x: number, z: number) {
    if (!this.sf) return height(x, z, this.branches, this.reverse, this.lift.y, this.upper, this.faceB);
    const at = this.sf.door(x, z, this.y, this.upper);
    // The cabin runs between S heights 6 and 12; the walker's floor is in the occupied frame.
    if (at?.door.lift && doorLocal(at.portal, x, z).d < CABIN) return this.lift.y - this.sf.pose.y;
    return this.sf.floor(x, z, this.y, this.upper);
  }
  private floor = (x: number, z: number) => {
    const h = this.ground(x, z);
    if (this.branches === layouts[railHub]) return h;
    const street = this.sf ? 12 - this.sf.pose.y : 12;
    return h + landingHeight * T.MathUtils.smoothstep(h, street - 0.18, street);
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
    if (this.sitting && this.sitting.k > 0.3) {
      // Seated, the car wall (curving in over the bench) is a hand behind the
      // shoulders, and the next sitters are at the elbows: the lens stays out
      // over the aisle, in front of the walker, within 60° of facing them (B259).
      const side = this.sitting.side;
      if (Math.cos(this.yaw) * side > -0.5) this.yaw = Math.atan2((Math.sin(this.yaw) < 0 ? -1 : 1) * 0.866, -0.5 * side);
    }
    const yaw = this.yaw + (this.view.lookBack ? P : 0);
    const lift = gate?.e.architecture === 'lift' && gate.d <= 4;
    const depth = gate ? gate.d - headstart(e) : Infinity;
    const facing = Math.cos(yaw + (gate?.angle ?? this.frameAngle) - e.angle);
    const edgeRange = approachRange(e, facing);
    const range =
      this.trackside < 1.94
        ? 2.05
        : T.MathUtils.lerp(edgeRange, lift ? 1.83 : this.view.indoorRange, T.MathUtils.smoothstep(depth, 3, 6));
    let reach = range;
    // Aboard, the lens has the whole car above the seats: walking rules (and
    // the platform's) turned every point there down, so it sat on the
    // walker's head (B259).
    const car = s.aboard && this.trackside < 1.94;
    for (let d = 0.06; d <= range; d += 0.06) {
      const x = this.x + d * Math.sin(yaw),
        z = this.z + d * Math.cos(yaw);
      if (car) {
        if (Math.abs(z) > 1.18 || Math.abs(x) > 19.5) {
          reach = Math.max(0, d - 0.06);
          break;
        }
        continue;
      }
      if (gate && gate.d < 7) {
        const at = doorLocal(gate.portal, x, z);
        if (at.d < 3.99 && (!lift || this.lift.opening(true) > 0.86)) {
          // The lens can still be on the pavement behind a walker on the stairs.
          if (at.d < headstart(e) || Math.abs(at.u) < (lift ? 0.66 : (e.widthScale ?? 1) * 1.35)) continue;
        }
      }
      // The lens may hang over a flight below the walker's feet (B255).
      if (!(this.sf ? this.sf.lensRoom(x, z, this.y, this.upper) : this.allows(x, z))) {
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
        const roof = floor + (lift ? 2.33 : this.trackside < 1.94 ? 2.14 : 2.42);
        if (!gate) return roof;
        const d = doorLocal(gate.portal, x, z).d - headstart(e);
        const cap = this.streetLevel(e) + lensCap(e, d, facing);
        return d < 0 ? cap : Math.min(cap, roof);
      },
    });
    const cam = this.model.camera;
    cam.position.copy(camera.position);
    cam.quaternion.copy(camera.quaternion);
    // A grab pole can be at the lens when following a walker along the aisle.
    cam.near = this.trackside < 1.94 ? 0.3 : MetroModel.near;
    cam.fov = camera.fov;
    cam.aspect = camera.aspect;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    // Track the actual exit at street level, both ends of a pedestrian
    // link and the stop centres on the route while aboard. The origin of
    // a different exit (sometimes a block away) must not jump onto the map.
    const path = this.passage();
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
      camera.position.set(street.x, e.z + cam.position.y - this.streetLevel(e), -street.y);
      camera.rotation.y += gate.angle;
    } else {
      camera.position.copy(this.surface);
      camera.position.y += 1.65;
      camera.rotation.set(-0.04, this.mapYaw, 0, 'YXZ');
    }
    // Only entrance corridors can look out. Streaming pavilions under a
    // moving train builds and discards entire blocks that are never seen.
    if (!s.aboard || s.phase !== 'travel' || s.time > 17)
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
  /** The gallery under the walker, if any: its distance from the north end
   * and the street exit whose corridor they are in. */
  private passage() {
    if (!this.sf) return passageAt(this.x, this.z, this.branches, this.reverse);
    const g = this.sf.plan.gallery;
    const at = g && this.upper && this.sf.galleryAlong(this.x, this.z);
    if (!g || !at) return;
    const c = byPassageName(g.name)!,
      gate = this.gate();
    const exit = gate?.e.station === c.name ? c.branches.find((b) => b.number === gate.e.number) : undefined;
    if (!exit && Math.abs(at.side) > 2.5) return;
    return { c, along: at.along, exit, clear: true, sign: 1 };
  }
  /** Distance in from the near track: the car, its doors and the platform
   * edge. Up in a planned hall the track is far below. */
  private get trackside() {
    return this.sf && this.upper ? Infinity : this.z;
  }
  /** Street level in the occupied frame: 12 above a B2 platform, 18 above
   * B3 or the railway hub's metro. */
  private streetLevel(e: Entrance) {
    if (e.hub) return 18;
    return this.sf ? 12 - this.sf.pose.y : 12;
  }
  /** Test hook (metro-smoke --plan): a passenger's walk on the occupied deck
   * from a street door down to a spot on face A, or from a train door on face
   * A up and out of it, as points in face A of that deck. */
  debugWalk(owner: string, number: string, out: boolean) {
    const g = this.walkers();
    const door = g?.plan.doors.find((d) => d.owner === owner && d.number === number);
    if (!g || !door) return;
    // On a side platform's face B, its own stair (B255).
    const face = g.side && this.faceB ? 1 : 0;
    const r = out ? planOut(g.routes, g.deck, face, 0, door, 1, 1.2) : planIn(g.routes, g.deck, door, 1, face, 0, 1.2);
    return r?.map((p) => ({ x: p.x, z: p.z, y: p.y }));
  }
  /** Test hook: a hall walk in the occupied frame from the walker to the
   * head of `line`'s stair, then down it to the near aisle of its face A. */
  debugTransfer(line: number, across = false) {
    const g = this.walkers(),
      sf = this.sf;
    const deck = sf?.plan.decks.find((d) => d.line === line);
    if (!g || !sf || !deck) return;
    // `across`: the stair of the side platform across the tracks.
    const pose = across ? faceB(deck.pose, true) : deck.pose;
    const head = toS(pose, arrival(deck) + 1.5, MID + 0.6);
    const hall = g.routes.hallWalk(sf.s(this.x, this.z), head);
    // Face A of the occupied deck, like debugWalk.
    return hall?.map((q) => {
      const o = sf.o(q.x, q.z);
      return { ...(this.faceB ? (sf.deck.side ? acrossTracks : otherFace)(o.x, o.z) : o), y: 6 - sf.pose.y };
    });
  }
  /** Test hooks give points in face A of the occupied deck, like debugWalk. */
  private faceA(q: { x: number; z: number }) {
    const sf = this.sf!,
      o = sf.o(q.x, q.z);
    return this.faceB ? (sf.deck.side ? acrossTracks : otherFace)(o.x, o.z) : o;
  }
  /** Test hook: a hall walk from the walker to a street door's corridor, the
   * corridor itself and the threshold; its flight's centre line and escalator
   * landings, or its lift cabin. */
  debugDoor(owner: string, number: string) {
    const g = this.walkers(),
      sf = this.sf;
    const door = sf?.plan.doors.find((d) => d.owner === owner && d.number === number);
    if (!g || !sf || !door) return;
    const s = sf.plan.strips.find((k) => k.kind === 'flight' && k.door === door);
    let flight;
    if (s) {
      const L = Math.hypot(s.bx - s.ax, s.bz - s.az),
        ux = (s.bx - s.ax) / L,
        uz = (s.bz - s.az) / L;
      // +q of beltLane, scaled like the stair model.
      const at = (t: number, q: number) =>
        this.faceA({ x: s.ax + ux * t + uz * q * (s.scale ?? 1), z: s.az + uz * t - ux * q * (s.scale ?? 1) });
      flight = {
        foot: at(-1.2, 0),
        mid: at(L / 2, 0),
        top: at(L + 1.2, 0),
        // A step onto each belt from its own landing.
        up: { entry: at(-1.5, 1), from: at(1.2, 1) },
        down: { entry: at(L + 1.5, -1), from: at(L - 1.2, -1) },
      };
    }
    // From the head of the occupied stair if the walker is still on it.
    const head = toS(sf.deck.side ? sf.pose : sf.deck.pose, arrival(sf.deck) + 1.5, MID + 0.6);
    const walk = g.routes.hallWalk(sf.s(this.x, this.z), door.path[0]) ?? [
      head,
      ...(g.routes.hallWalk(head, door.path[0]) ?? []),
    ];
    return {
      walk: walk.map((q) => this.faceA(q)),
      // The corridor from the hall mouth to the foot of the flight (or the lift lobby).
      path: door.path
        .slice(0, door.path.findIndex((q) => q.x === door.foot.x && q.z === door.foot.z) + 1 || undefined)
        .map((q) => this.faceA(q)),
      door: this.faceA({ x: door.x - door.dx * 0.6, z: door.z - door.dz * 0.6 }),
      cabin: door.lift ? this.faceA({ x: door.x - door.dx * 1.2, z: door.z - door.dz * 1.2 }) : undefined,
      flight,
    };
  }
  /** Test hook: a hall walk to the gallery's centre line `along` metres from
   * its north end. */
  debugGallery(along: number) {
    const g = this.walkers(),
      sf = this.sf,
      gal = sf?.plan.gallery;
    if (!g || !sf || !gal) return;
    const to = toS(gal.pose, along, 0);
    const walk = g.routes.hallWalk(sf.s(this.x, this.z), to) ?? [to];
    return walk.map((q) => this.faceA(q));
  }
  /** Test hook: stand on the platform of `line` at the current planned
   * station, on face B (across the island or the tracks) if asked. */
  debugBoard(line: number, onB = false) {
    const sf = this.sf,
      s = this.service;
    const deck = sf?.plan.decks.find((d) => d.line === line);
    if (!sf || !s || !deck) return false;
    sf.deck = deck;
    this.board(
      s.station,
      serving(s.station).find((l) => l.id === line)!,
    );
    if (onB) [this.service, this.far] = [this.far, this.service];
    this.faceB = onB;
    this.station();
    this.upper = false;
    this.x = 0;
    this.z = 4;
    this.y = 0;
    return true;
  }
  /** What the passengers of a planned station walk on. */
  private walkers(): Ground | undefined {
    const sf = this.sf;
    if (!sf) return;
    let routes = this.routes.get(sf.plan.station);
    if (!routes) {
      routes = new PlanRoutes(sf.plan);
      this.routes.set(sf.plan.station, routes);
    }
    // Below the hall, the side platform across the tracks is a face A of
    // its own: look it up there, its flight turned back (B255).
    const far = (z: number, y: number) => !!sf.deck.side && y < 5.9 && z < -SIDE_GAP / 2;
    const flight = (x: number, z: number, y: number) =>
      sf.flight(x, z, y, y > 3, this.clock, 1 / 3) ??
      (y < 6.5 ? flightAt(x, z, [], false, this.clock, sf.mirrored) : undefined);
    return {
      plan: sf.plan,
      routes,
      deck: sf.deck,
      side: !!sf.deck.side,
      flight: (x, z, y) => {
        if (!far(z, y)) return flight(x, z, y);
        const c = acrossTracks(x, z),
          f = flight(c.x, c.z, y);
        return f && { ...f, dx: -f.dx, dz: -f.dz };
      },
      walkable: (x, z, y) => {
        const c = far(z, y) ? acrossTracks(x, z) : { x, z };
        return sf.walkable(c.x, c.z, y, y > 3, false, false, 17.2);
      },
      height: (x, z, y) => {
        const c = far(z, y) ? acrossTracks(x, z) : { x, z };
        return sf.floor(c.x, c.z, y, y > 3);
      },
      toO: (x, z, y, heading) => {
        const pose = sf.pose,
          o = sf.o(x, z);
        return { ...o, y: y - pose.y, heading: heading - pose.a };
      },
    };
  }
  private flightHere(x: number, z: number) {
    return (
      this.sf?.flight(x, z, this.y, this.upper, this.clock, 1 / 3) ??
      flightAt(x, z, this.sf ? [] : this.branches, this.reverse, this.clock, this.mirrored)
    );
  }
  private allows(x: number, z: number) {
    const s = this.service!;
    if (this.sf) {
      const at = this.sf.door(x, z, this.y, this.upper);
      if (at?.door.lift) {
        const { u, d } = doorLocal(at.portal, x, z);
        if (this.lift.y > 6 && d > 3.76 && d < 5) return false;
        if (this.lift.y < 12 && d < 0.36) return false;
        if (d < CABIN && (Math.abs(u) > 0.608 || d < -0.45)) return false;
        if (d < CABIN) return true;
      }
      return this.sf.walkable(
        x,
        z,
        this.y,
        this.upper,
        s.aboard,
        s.phase === 'dwell' && (s.aboard || !!s.next),
        carReach(s.line.id),
      );
    }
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
  /** Gate flaps stay shut across their lanes and fold away as the walker or
   * a passenger in the hall comes within reach (B256). */
  private swingFlaps() {
    const now = performance.now(),
      dt = Math.min(0.1, (now - this.flapClock) / 1000);
    this.flapClock = now;
    if (!this.hall || !this.flaps.length) return;
    // In the platform frame, where the walker and the passengers are drawn.
    const people: number[] = [];
    if (this.service && this.upper) people.push(this.x, this.z);
    const a = this.crowd.drawn;
    for (let i = 0; i < a.length; i += 6) if (a[i + 4] === 0) people.push(a[i], a[i + 1]);
    const hinge = flapAt,
      dir = flapDir;
    for (const leaf of this.flaps) {
      const w = leaf.userData.width as number;
      leaf.getWorldPosition(hinge);
      leaf.getWorldDirection(dir);
      // getWorldDirection is the leaf's +z; across its lane is +x: (z, -x) turned a quarter.
      const mx = hinge.x + dir.z * (w + 0.02),
        mz = hinge.z - dir.x * (w + 0.02);
      let near = false;
      for (let i = 0; i < people.length && !near; i += 2) near = Math.hypot(people[i] - mx, people[i + 1] - mz) < 1.25;
      const was = leaf.userData.open ?? 0,
        open = was + ((near ? 1 : 0) - was) * Math.min(1, dt * 7);
      leaf.userData.open = open;
      leaf.scale.x = w * Math.max(0.03, 1 - open);
    }
  }
  render(renderer: T.WebGLRenderer, streetCamera: T.PerspectiveCamera, grade: ColourGrade | null) {
    const m = this.model,
      s = this.service ?? this.preview!;
    const cam = m.camera,
      street = m.optics.street;
    const far = this.service ? (s.phase === 'travel' && s.time > 11 ? this.farNext : this.far) : this.previewFar;
    // Use the tunnel journey to build the next hall and upload its signs
    // incrementally, before opening the doors. Keep the current hall mounted.
    if (s.phase === 'travel' && s.next && s.time > 2) {
      if (!this.halls.has(s.next)) this.queueHall(s.next);
      else this.uploadSigns(renderer);
    }
    m.update(s, far);
    m.uploadBoard(renderer);
    if (this.car) moveLift(this.car, this.lift);
    this.swingFlaps();
    escalatorTime(this.clock);
    const { x, y, z } = this.feet;
    const gate = this.service && this.gate();
    const closedLift = gate?.e.architecture === 'lift' && gate.d <= 4.1 && this.lift.opening(false) < 0.02;
    const landing = !!this.opening || (y > 7 && !!gate) || closedLift;
    // Through the concourse floor only the stair by the paid gates can
    // see the platform. Retain the floor mirror throughout the hall, but
    // omit the train and its lights until approaching those gates.
    const upper = landing || (this.sf && this.service ? this.sf.overTracks(x, z, y) : m.aboveTracks(x, y, z));
    m.hideTracks(this.hall!, upper);
    this.lightHall();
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
    else if (
      gate &&
      (this.lift.busy ||
        this.pace > 0.01 ||
        (this.sf ? this.sf.belt(x, z, this.y, this.upper) : streetBelt(x, z, this.branches, this.reverse)))
    ) {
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
          sit: this.sitting?.k,
          lean: this.carPull.lean,
        },
        this.service ? this.far : this.previewFar,
        this.walkers(),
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
    // A walker in the doorway holds the doors; one sitting on the bench beside them does not (B259).
    if (!(s.phase === 'dwell' && this.trackside >= 1.08 && this.trackside < 1.95 && !this.sitting)) s.tick(dt);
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
    // Pulling away and braking push a standing walker back and forth: the
    // platform's acceleration in the car's frame, felt as a lean over the
    // ankles on a damped spring, about 0.08 rad for 1 m/s². Seated, none.
    const pull = this.carPull,
      px = this.model.platform.position.x;
    if (s.aboard && dt > 0 && Math.abs(px - pull.x) < 5) {
      const v = (px - pull.x) / dt;
      pull.a += (clamp((v - pull.v) / dt, -3, 3) - pull.a) * (1 - Math.exp(-dt * 5));
      pull.v = v;
    } else if (!s.aboard) [pull.v, pull.a] = [0, 0];
    // (Mid-tunnel the platform jumps a whole loop ahead: speed carried over.)
    pull.x = px;
    const push = s.aboard && !this.sitting ? pull.a : 0;
    pull.rate += (2 * push - 25 * pull.lean - 6 * pull.rate) * Math.min(dt, 0.05);
    pull.lean = clamp(pull.lean + pull.rate * Math.min(dt, 0.05), -0.16, 0.16);
    // F sits down on the nearest free bench place, and F again stands up (B259).
    const train = this.model.activeTrain.position.x;
    if (!s.aboard) this.sitting = undefined;
    else if (input.consume('KeyF')) {
      const st = this.sitting;
      if (st) {
        if (st.dir > 0) Object.assign(st, { dir: -1, fromX: st.x, fromZ: st.side * 0.42 });
      } else {
        const seat = freeSeat(this.x - train, this.z);
        if (seat) this.sitting = { ...seat, fromX: this.x - train, fromZ: this.z, k: 0, dir: 1 };
      }
    }
    const still = !!this.sitting;
    const dx = still ? 0 : +input.isDown('KeyD', 'ArrowRight') - +input.isDown('KeyA', 'ArrowLeft'),
      dz = still ? 0 : +input.isDown('KeyS', 'ArrowDown') - +input.isDown('KeyW', 'ArrowUp');
    const running = input.isDown('ShiftLeft', 'ShiftRight');
    const stairs = this.flightHere(this.x, this.z);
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
    if (!this.mirrored && onBelt(this.x, this.z)) {
      this.x += dt * beltSpeed;
      if (!dx && !dz) this.heading = P / 2;
    }
    if (this.sf) {
      const v = this.sf.belt(this.x, this.z, this.y, this.upper);
      if (v) {
        const cx = this.x + dt * v.x,
          cz = this.z + dt * v.z;
        if (this.allows(cx, cz)) [this.x, this.z] = [cx, cz];
        if (!dx && !dz) this.heading = Math.atan2(v.x, v.z);
      }
    } else {
      const belt = streetBelt(this.x, this.z, this.branches, this.reverse);
      if (belt) {
        const carried = this.x + dt * belt;
        if (this.allows(carried, this.z)) this.x = carried;
        if (!dx && !dz) this.heading = belt > 0 ? P / 2 : -P / 2;
      }
    }
    const ox = this.x,
      oz = this.z;
    for (let j = 0; j < n; j++) {
      if (this.allows(this.x + vx, this.z)) this.x += vx;
      if (this.allows(this.x, this.z + vz)) this.z += vz;
      if ((s.aboard && this.trackside >= 1.94) || (!s.aboard && this.trackside < 1.56)) s.toggle();
      if (this.sf) {
        this.upper = this.sf.level(this.x, this.z, this.upper);
        this.y = this.ground(this.x, this.z);
      } else if (!this.faceB) this.upper = level(this.x, this.z, this.upper);
    }
    if (!s.aboard && !this.upper && !this.sf?.deck.side) {
      // Walking past the axis of the island makes the other face the occupied
      // one. The stair core is only modelled from face A.
      const c = this.faceB ? otherFace(this.x, this.z) : { x: this.x, z: this.z };
      const core = c.x >= RAMP - 0.12 && c.x < 0.92 && Math.abs(c.z - MID) < 1.5;
      // 乐桥 line 1's second core is answered from either face (B256).
      const twin = this.sf?.twin(this.x, this.z);
      if (!twin && (core ? this.faceB : this.z > MID + 0.3)) this.cross();
    }
    const distance = Math.hypot(this.x - ox, this.z - oz);
    this.pace = distance / Math.max(0.001, dt);
    this.player.indoorStep(dt, this.pace);

    if (distance > 0.001) {
      const turn = Math.atan2(this.x - ox, this.z - oz) - this.heading;
      this.heading += clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -dt * 10, dt * 10);
    }
    if (this.sitting) {
      // A step over to the place, a turn to face the aisle, then down onto
      // the bench; standing, up first and a step back into the aisle.
      const st = this.sitting;
      st.k = clamp(st.k + (st.dir * dt) / 0.8, 0, 1);
      const over = st.dir > 0 ? T.MathUtils.smootherstep(st.k, 0, 0.5) : T.MathUtils.smootherstep(st.k, 0, 0.45);
      this.x = train + st.fromX + (st.x - st.fromX) * over;
      this.z = st.fromZ + (st.side * 1.09 - st.fromZ) * over;
      if (st.dir > 0) {
        const turn = (st.side > 0 ? P : 0) - this.heading;
        this.heading += clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -dt * 7, dt * 7);
      }
      this.pace = 0;
      if (st.dir < 0 && st.k === 0) this.sitting = undefined;
    }
    const change = this.sf?.deckChange(this.x, this.z, this.y, this.upper);
    if (change) {
      // Another line's stair, or the other side platform's, is nearer: take
      // on that face, keeping the station's frame on the map (B255).
      const r = this.sf!.rebase(this.x, this.z, change.deck, this.sf, change.faceB);
      this.turnFrame(r.x, r.z, r.turn, r.dy);
      if (change.deck.line !== s.line.id)
        this.board(
          s.station,
          serving(s.station).find((l) => l.id === change.deck.line)!,
        );
      if (change.faceB !== this.faceB) [this.service, this.far] = [this.far, this.service];
      this.faceB = change.faceB;
      this.station();
    }
    const hand = this.sf?.handoff(this.x, this.z, this.y, this.upper);
    if (hand) {
      // 乐桥: line 1's transfer passage meets a side platform at its back
      // door. Take on the other deck, and the other level (B256).
      const r = this.sf!.rebase(this.x, this.z, hand.deck, this.sf, hand.faceB);
      this.turnFrame(r.x, r.z, r.turn, r.dy);
      this.upper = hand.upper;
      this.board(
        s.station,
        serving(s.station).find((l) => l.id === hand.deck.line)!,
      );
      if (hand.faceB) [this.service, this.far] = [this.far, this.service];
      this.faceB = hand.faceB;
      this.station();
    }
    const across = this.sf?.galleryEnd(this.x, this.z, this.upper);
    if (across) {
      const link = this.sf!.plan.gallery!,
        c = byPassageName(link.name)!,
        other = this.plans.get(link.north ? c.south : c.north)!;
      const r = this.sf!.rebase(this.x, this.z, other.plan.decks[0], other);
      this.turnFrame(r.x, r.z, r.turn, r.dy);
      this.board(
        other.plan.station,
        serving(other.plan.station).find((l) => l.id === other.plan.decks[0].line)!,
      );
      this.station();
    }
    if (this.z > 40 && this.transfer && Math.abs(this.x + 2) < 1.08) {
      // Opposite platforms share the same hall. Rotate the entire reference frame together.
      const p = opposite(this.x, this.z);
      this.turnFrame(p.x, p.z, P);
      this.board(s.station, serving(s.station)[this.reverse ? 0 : 1]);
      this.station();
    }
    const next = !this.sf && passageShift(this.x, this.z, this.branches, this.reverse);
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
  /** On face B of an island (not of a side platform, which is a face A of its own). */
  private get mirrored() {
    return this.faceB && !this.sf?.deck.side;
  }
  private turnFrame(x: number, z: number, turn: number, dy = 0) {
    this.view.rebase(this.feet.set(this.x, 0, this.z), this.nextAnchor.set(x, dy, z), turn);
    this.y += dy;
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
    const path = this.passage();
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
    } else if (this.upper && this.sf?.deck.twin) {
      // 乐桥: line 1's escalators rise to line 4's side platforms (B256).
      const to = this.sf.plan.transfer!;
      const four = lines.find((l) => l.id === to.side.line)!;
      detail = L('换乘通道 · ' + four.id + ' 号线站台', 'Transfer · Line ' + four.id + ' platform');
      action = L(
        '往前过门上 ' + four.id + ' 号线 · 下扶梯回 ' + s.line.id + ' 号线',
        'Ahead to Line ' + four.id + ' · Escalator down to Line ' + s.line.id,
      );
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
      if (this.sitting) action += L(' · 按 F 起身', ' · F to stand up');
      else if (s.aboard && freeSeat(this.x - this.model.activeTrain.position.x, this.z)) action += L(' · 按 F 坐下', ' · F to sit');
      if (!s.aboard && this.far)
        action += L(' · 对面站台往' + this.far.destination, ' · Opposite platform → ' + place(this.far.destination));
    }
    const guide = this.guide.instruction(s);
    hud.setLocation(name, detail, L('苏州轨道交通 · SUZHOU RAIL TRANSIT', 'SUZHOU RAIL TRANSIT'));
    hud.setPrompt(guide ? action + '\n' + guide : action);
    return true;
  }
}
