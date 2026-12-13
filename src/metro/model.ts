import { exhibition } from './lightboxes';
import { coat, finishMaps, irradiance } from './finish';
import { cab } from './cab';
import { releaseBoard, stationBoards, stickers } from './markings';
import { section } from './profiles';
import { Optics } from './optics';
import * as T from 'three';

import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { lineDiagram, stationPanel, theme } from './signage';
import type { Service } from './network';
import { ISLAND, MID, RAMP, RUN, SHORT_HALF, benches, hasColumn } from './path';
import { TRANSFER_W, TRANSFER_X, TWIN_X, byTwin, nearTransfer } from './island';
import { SIDE_GAP, SIDE_WALL } from './island';
import { paintBoard } from './wayfinding';

const rounded = new RoundedBoxGeometry(1, 1, 1, 2, 0.13);
// Fittings a few centimetres across show no rounding: a plain box, or one bevel step, saves the
// station passes a million triangles over four trains (B256).
const chamfered = new RoundedBoxGeometry(1, 1, 1, 1, 0.13);
const lod = (geo: T.BufferGeometry, w: number, h: number, d: number) => {
  if (geo !== rounded) return geo;
  const size = Math.max(w, h, d);
  return size < 0.08 ? cube : size < 0.5 ? chamfered : rounded;
};
const cube = new T.BoxGeometry();
const up = new T.PlaneGeometry().rotateX(-Math.PI / 2);
const wheel = new T.CylinderGeometry(0.387, 0.387, 0.152, 24).rotateX(Math.PI / 2);
const east = new T.PlaneGeometry().rotateY(Math.PI / 2),
  west = new T.PlaneGeometry().rotateY(-Math.PI / 2);
const front = new T.PlaneGeometry(),
  back = new T.PlaneGeometry().rotateY(Math.PI);
const rod = new T.CylinderGeometry(0.5, 0.5, 1, 12);
const matrix = new T.Matrix4();
export function placard(text: string, _color: string, width: number, height: number) {
  // Every hanging board in halls, galleries and the interchange follows the
  // real Suzhou style (wayfinding.ts, B254). The old colour strip is gone.
  const c = document.createElement('canvas');
  c.width = width / height > 7 ? 2048 : 1024;
  c.height = Math.round((c.width * height) / width);
  paintBoard(c.getContext('2d')!, text, c.width, c.height);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const mesh = new T.Mesh(new T.PlaneGeometry(width, height), new T.MeshBasicMaterial({ map, side: T.DoubleSide }));
  mesh.userData.roomSign = true;
  return mesh;
}

// Release the instance buffers and per-location artwork. The scan set,
// vehicle materials and standard geometries are shared across the network.
export function unloadRoom(group: T.Group, exterior = false) {
  group.removeFromParent();
  const materials = new Set<T.Material>();
  group.traverse((obj) => {
    if (obj instanceof T.InstancedMesh) obj.dispose();
    if (!(obj instanceof T.Mesh) || Array.isArray(obj.material)) return;
    const m = obj.material;
    if (m.userData.roomOwned) materials.add(m);
    if (obj.userData.roomSign || (exterior && m.map instanceof T.CanvasTexture)) {
      obj.geometry.dispose();
      if (!materials.has(m)) m.map?.dispose();
      materials.add(m);
    }
  });
  for (const m of materials) m.dispose();
}

// Batch repeated fittings by material, geometry and moving parent.
export class Parts {
  batches = new Map<T.Material, Map<T.BufferGeometry, T.Matrix4[]>>();
  add(m: T.Material, x: number, y: number, z: number, w: number, h: number, d: number, a = 0, geo: T.BufferGeometry = cube) {
    geo = lod(geo, w, h, d);
    if (!this.batches.has(m)) this.batches.set(m, new Map());
    const batch = this.batches.get(m)!;
    if (!batch.has(geo)) batch.set(geo, []);
    batch.get(geo)!.push(
      matrix
        .makeRotationX(a)
        .scale(new T.Vector3(w, h, d))
        .setPosition(x, y, z)
        .clone(),
    );
  }
  /** A box turned `yaw` about the vertical: its local +x runs along (cos yaw, -sin yaw). */
  turned(
    m: T.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw: number,
    geo: T.BufferGeometry = cube,
  ) {
    geo = lod(geo, w, h, d);
    if (!this.batches.has(m)) this.batches.set(m, new Map());
    const batch = this.batches.get(m)!;
    if (!batch.has(geo)) batch.set(geo, []);
    batch.get(geo)!.push(
      matrix
        .makeRotationY(yaw)
        .scale(new T.Vector3(w, h, d))
        .setPosition(x, y, z)
        .clone(),
    );
  }
  /** `inside`: fittings wholly within a car's shell (seats, poles, straps) go there instead (B256). */
  finish(parent: T.Group, swap?: Map<T.Material, T.Material>, inside?: T.Group) {
    const box = new T.Box3();
    const within = (geometry: T.BufferGeometry, t: T.Matrix4) => {
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      box.copy(geometry.boundingBox!).applyMatrix4(t);
      return box.min.z > -1.3 && box.max.z < 1.3 && box.min.y > 0.02 && box.max.y < 2.3;
    };
    for (const [original, geometries] of this.batches)
      for (const [geometry, transforms] of geometries) {
        const material = swap?.get(original) ?? original;
        const groups = inside
          ? ([
              [parent, transforms.filter((t) => !within(geometry, t))],
              [inside, transforms.filter((t) => within(geometry, t))],
            ] as const)
          : ([[parent, transforms]] as const);
        for (const [host, list] of groups) {
          if (!list.length) continue;
          const mesh = new T.InstancedMesh(geometry, material, list.length);
          list.forEach((t, i) => mesh.setMatrixAt(i, t));
          mesh.receiveShadow = material instanceof T.MeshStandardMaterial;
          host.add(mesh);
        }
      }
  }
}
const standard = (color: string, metalness = 0, roughness = 0.5) =>
  new T.MeshStandardMaterial({ color, metalness, roughness });
const steel = standard('#c8c7c5', 0.94, 0.165),
  white = standard('#eeeee9', 0.16, 0.31);
const dark = standard('#172129', 0.35),
  rubber = standard('#23282b'),
  yellow = standard('#ffc338');
const glass = new T.MeshStandardMaterial({
  color: '#2f434a',
  transparent: true,
  opacity: 0.32,
  depthWrite: false,
  metalness: 0.35,
  roughness: 0.083,
});
const light = new T.MeshBasicMaterial({ color: new T.Color(5.7, 5.62, 5.44) });
const red = standard('#b22038', 0.08, 0.45),
  enamel = standard('#b1ada8', 0.53, 0.245);
const cool = new T.MeshBasicMaterial({ color: new T.Color(3.3, 3.62, 4.24) });
const charcoal = standard('#15191d', 0.48, 0.26);
const dim = standard('#41464b', 0.25, 0.38);
const loader = new T.TextureLoader();
const scans = new Map<string, T.Texture>();
export function scan(id: string, normal: number, roughness: number, tint: number) {
  const [map, normalMap, roughnessMap] = ['diff', 'nor_gl', 'rough'].map((channel) => {
    const key = id + '_' + channel;
    if (scans.has(key)) return scans.get(key)!;
    const tex = loader.load(import.meta.env.BASE_URL + 'textures/metro/' + key + '.jpg');
    scans.set(key, tex);
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.anisotropy = 8;
    return tex;
  });
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new T.Vector2(normal, normal),
    roughnessMap,
    roughness,
    color: new T.Color().setScalar(tint),
  });
}
const granite = scan('granite_tile', 0.12, 0.48, 2.7);
granite.onBeforeCompile = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <map_fragment>',
    `
    vec3 tileColor=texture2D(map,vMapUv).rgb;
    diffuseColor.rgb*=mix(tileColor,vec3(dot(tileColor,vec3(.3,.59,.11))),.90);`,
  );
};
const concrete = new T.TextureLoader().load('/textures/scans/concrete.jpg');
concrete.colorSpace = T.SRGBColorSpace;
concrete.wrapS = concrete.wrapT = T.RepeatWrapping;
concrete.anisotropy = 8;
const vinyl = new T.MeshStandardMaterial({
  color: '#727473',
  roughness: 0.62,
  metalness: 0.06,
  bumpMap: concrete,
  bumpScale: 0.013,
});
const lining = scan('concrete_wall_004', 0.82, 1, 0.35);

// One set of cars with its sliding leaves and the cab ends of each livery.
interface Rolling {
  group: T.Group;
  /** Seats, poles and straps: left out of the mirror passes (B256). */
  inside: T.Group;
  doors: [T.Group, T.Group];
  cabs: ReturnType<typeof cab>[];
}
const rolling = (): Rolling => {
  const group = new T.Group(),
    inside = new T.Group();
  group.add(inside);
  return { group, inside, doors: [new T.Group(), new T.Group()], cabs: [] };
};
// Stair core on the island's axis, open to the concourse above.
const coreFrom = RAMP + 1.3,
  coreTo = 3.5;
const overCore = (x: number) => x > coreFrom && x < coreTo;
/** 乐桥 line 1's second core, turned about TWIN_X / 2 (B256): over it and
 * round it the island has no ceiling strip, column or bench. */
const overTwin = (x: number) => x > TWIN_X - coreTo && x < TWIN_X - coreFrom;

export class MetroModel {
  optics = new Optics();
  private keyLight = new T.DirectionalLight(0xfff6ea, 1.11);
  private seat = standard('#b5b8ba', 0.51, 0.28);
  private backrest = standard('#b5b8ba', 0.23, 0.31);
  private wall = white.clone();
  private exhibits = exhibition();
  decals = stickers();
  scene = new T.Scene();
  static readonly near = 0.035;
  camera = new T.PerspectiveCamera(67, 1, MetroModel.near, 185);
  private short = rolling();
  private long = rolling();
  private farShort = rolling();
  private farLong = rolling();
  train = this.short.group;
  platform = new T.Group();
  // The other face of the island: the same fittings turned half a circle.
  private farFace = new T.Group();
  private farScreens = [new T.Group(), new T.Group()];
  // Leaves beyond a 4-car train (|x| >= 40) stay shut on Line 1 (B254).
  private outerScreens = [new T.Group(), new T.Group()];
  private farOuterScreens = [new T.Group(), new T.Group()];
  private farIndicator = new T.MeshBasicMaterial({ color: 0xa5292b });
  private farSigns = new T.Group();
  private signSets = new Map<string, T.Group>();
  private pendingBoards: T.Texture[] = [];
  uploadBoard(renderer: T.WebGLRenderer) {
    const map = this.pendingBoards.pop();
    if (map) renderer.initTexture(map);
  }
  private trackLevel = new T.Group();
  tunnel = new T.Group();
  doors = this.long.doors;
  screens = [new T.Group(), new T.Group()];
  accent = standard('#ffffff', 0.2, 0.31);
  trim = standard('#fff');
  flash = new T.PointLight(0xffedcd, 0, 6);
  headlight = new T.SpotLight(0xf8faff, 0, 18, 0.54, 0.67);
  indicator = new T.MeshBasicMaterial({ color: 0xa5292b });
  signs = new T.Group();
  private fins = standard('#43474b', 0.23, 0.37);
  private ceiling = standard('#e0dfdc', 0.22, 0.3);
  private panels = new T.Group();
  private farPanels = new T.Group();
  // Island or side platforms (B255): what only one of them has.
  private islandOnly = new T.Group();
  /** Island fittings where 乐桥 line 1's second core stands (B256). */
  private twinFree = new T.Group();
  /** Per side platform (occupied, across): wall filling each transfer
   * doorway at -TRANSFER_X and +TRANSFER_X, and its open doorway (B256). */
  private doorways: { fill: T.Group; open: T.Group }[][] = [];
  private sideOnly = [new T.Group(), new T.Group()];
  private trackWalls = [new T.Group(), new T.Group()];
  private lamps: T.PointLight[] = [];
  private rails: T.Mesh[] = [];
  private side = false;
  private key = '';
  private longTrain = this.long.group;
  get activeTrain() {
    return this.train.visible ? this.train : this.longTrain;
  }
  private shortDoors = this.short.doors;
  private diagrams = new T.Group();
  private diagramKey = '';

  constructor(renderer: T.WebGLRenderer) {
    const detail = finishMaps();
    this.optics.windows.uniforms.wear = { value: detail };
    for (const m of [steel, enamel, white, vinyl, dim, charcoal]) coat(m, detail, m === vinyl ? 2.4 : 1);
    coat(this.wall, detail, 1);
    irradiance(this.wall, 'car-wall');
    irradiance(vinyl, 'car-floor');
    irradiance(granite, 'platform-floor');
    this.scene.environmentIntensity = 0.74;
    this.scene.background = new T.Color(0x090e14);
    this.scene.fog = new T.FogExp2(0x131820, 0.016);
    this.scene.add(this.platform, this.longTrain, this.tunnel, this.flash, new T.HemisphereLight(0xfffcf2, 0x8393a1, 0.4));
    this.farFace.rotation.y = Math.PI;
    this.farFace.position.z = ISLAND;
    this.farFace.add(...this.farScreens, ...this.farOuterScreens, this.farSigns, this.farLong.group, this.farShort.group);
    this.platform.add(...this.screens, ...this.outerScreens, this.signs, this.panels, this.farFace);
    this.scene.add(this.headlight, this.headlight.target);
    // Three lamps a car set, not seven: every point light is paid for at every pixel of every pass (B256).
    for (const stock of [this.long, this.short])
      for (const x of [-12, 0, 12]) {
        const lamp = new T.PointLight(0xfffcf7, 3.9, 13);
        lamp.position.set(x, 2.2, 0);
        stock.group.add(lamp);
      }
    for (let i = -3; i <= 3; i++) {
      const lamp = new T.PointLight(0xfffaf3, 21, 12);
      lamp.position.set(i * 7, 3.4, MID);
      this.platform.add(lamp);
      this.lamps.push(lamp);
    }
    this.buildPlatform();
    this.buildTunnel();
    this.buildTrain(6, this.long);
    this.scene.add(this.train, this.diagrams);
    this.buildTrain(4, this.short);
    // The opposite trains are only seen from outside: no lamps of their own.
    this.buildTrain(6, this.farLong);
    this.buildTrain(4, this.farShort);
    this.captureInterior(renderer);
    // Nothing at track level is visible from a street flight. Group the
    // hidden geometry *and its lights* so the landing uses a small shader.
    for (const child of this.scene.children.slice()) {
      if (!(child instanceof T.HemisphereLight)) this.trackLevel.add(child);
    }
    this.scene.add(this.trackLevel);
    this.optics.below = this.trackLevel;
    this.optics.nearTrains = [this.long.group, this.short.group];
    this.optics.insides = [this.long, this.short, this.farLong, this.farShort].map((stock) => stock.inside);
    const key = this.keyLight;
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, {
      left: -8,
      right: 8,
      top: 8,
      bottom: -8,
      near: 0.2,
      far: 19,
    });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.normalBias = 0.022;
    key.shadow.bias = -0.00037;
    key.shadow.radius = 4;
    key.shadow.intensity = 0.78;
    this.scene.add(key, key.target);
    this.lightFor(0, 0, 0);
  }

  /** Island, or side platforms facing across both tracks (B255). */
  layout(side: boolean, mirrored = false, twin = false, door?: number) {
    // Face B of an island sees the island turned about its axis (B256).
    this.islandOnly.rotation.y = mirrored ? Math.PI : 0;
    this.islandOnly.position.z = mirrored ? ISLAND : 0;
    this.twinFree.visible = !twin;
    // Each side platform's own door is at `door` in the occupied frame and
    // at -door in its own frame across the tracks.
    this.doorways.forEach((pair, i) =>
      pair.forEach((d, k) => {
        const open = door !== undefined && (k ? 1 : -1) * TRANSFER_X === (i ? -door : door);
        d.open.visible = open;
        d.fill.visible = !open;
      }),
    );
    if (this.side === side && this.rails.length) return;
    this.side = side;
    const far = side ? -SIDE_GAP : ISLAND;
    this.farFace.position.z = this.farPanels.position.z = far;
    this.islandOnly.visible = !side;
    for (const g of this.trackWalls) g.visible = !side;
    for (const g of this.sideOnly) g.visible = side;
    // Lamps alternate between the two platforms.
    this.lamps.forEach((lamp, i) => (lamp.position.z = side && i % 2 ? far - MID : MID));
    this.rails.forEach((rail, i) => {
      if (i < 4) rail.position.z = i < 2 ? (i ? 0.72 : -0.72) : far + (i === 2 ? -0.72 : 0.72);
      else rail.visible = side;
    });
  }

  aboveTracks(_x: number, y: number, z: number) {
    return y >= 6 && z > ISLAND + 4;
  }

  hideTracks(hall: T.Group, active: boolean) {
    const host = active ? this.scene : this.platform;
    if (hall.parent !== host) host.add(hall);
    this.trackLevel.visible = !active;
  }

  // compile traverses hidden meshes too. Exclude the trains entirely
  // when preparing the upstairs program set, just as in hideTracks.
  compileRoom(renderer: T.WebGLRenderer, upper: boolean) {
    if (upper) this.trackLevel.removeFromParent();
    try {
      renderer.compile(this.scene, this.camera);
    } finally {
      if (upper) this.scene.add(this.trackLevel);
    }
  }

  // A stable light in the room frame: orbiting the camera cannot rotate a person's shadow.
  lightFor(x: number, y: number, z: number) {
    const key = this.keyLight;
    const px = Math.round(x * 64) / 64,
      pz = Math.round(z * 64) / 64;
    key.target.position.set(px, y, pz);
    key.position.set(px + 1.88, y + 8, pz + 1.04);
  }

  // Bake the bright ceiling strips and curved body panels into specular probes once.
  // Capturing a neutral car keeps a line's livery out of the other three rolling stocks.
  private captureInterior(renderer: T.WebGLRenderer) {
    const target = new T.WebGLCubeRenderTarget(256, { type: T.HalfFloatType });
    const probe = new T.CubeCamera(0.06, 32, target);
    const generator = new T.PMREMGenerator(renderer);
    this.longTrain.visible = false;
    this.tunnel.visible = false;
    this.optics.windows.visible = false;
    probe.position.set(1.77, 1.39, 0.04);
    try {
      probe.update(renderer, this.scene);
      this.scene.environment = generator.fromCubemap(target.texture).texture;
    } finally {
      target.dispose();
      generator.dispose();
      this.optics.windows.visible = true;
      this.longTrain.visible = true;
    }
  }

  private buildPlatform() {
    // `h` holds the fittings of one face: track wall, screen doors, edge
    // markings and the ceiling above its aisle. It is drawn twice, the second
    // time turned about the island's axis. `p` holds what the faces share.
    const h = new Parts(),
      p = new Parts(),
      leaves = this.screens.map(() => new Parts()),
      outer = this.screens.map(() => new Parts());
    // `w`: the track wall and the ceiling over the track, island only.
    // `side`: a side platform's own floor, back wall, benches and ends.
    const w = new Parts(),
      side = new Parts();
    // What both kinds of platform have on the axis of the island model.
    const both = {
      add: (...a: Parameters<Parts['add']>) => {
        p.add(...a);
        side.add(...a);
      },
    };
    const sideW = SIDE_WALL - 1.55,
      sideZ = (SIDE_WALL + 1.55) / 2;
    p.add(dark, 0, -0.61, MID, 120, 1.16, ISLAND - 3.1);
    side.add(dark, 0, -0.61, sideZ, 120, 1.16, sideW);
    w.add(dark, 0, 4.14, 0.725, 120, 0.3, 7.75);
    // Over both tracks, meeting the other side's half between them.
    side.add(dark, 0, 4.14, (4.6 - SIDE_GAP / 2) / 2, 120, 0.3, 4.6 + SIDE_GAP / 2);
    // The back wall, with a skirting and a ceiling cove, and a doorway
    // either side onto 乐桥 line 1's transfer escalators (B256).
    const gap = TRANSFER_X - TRANSFER_W / 2,
      jamb = TRANSFER_X + TRANSFER_W / 2;
    const backWall = (q: { add: Parts['add'] }, a: number, b: number) => {
      q.add(white, (a + b) / 2, 1.98, SIDE_WALL + 0.08, b - a, 3.96, 0.16);
      q.add(charcoal, (a + b) / 2, 0.09, SIDE_WALL - 0.01, b - a, 0.18, 0.03);
      q.add(charcoal, (a + b) / 2, 3.86, SIDE_WALL - 0.03, b - a, 0.12, 0.08);
    };
    for (const [a, b] of [
      [-60, -jamb],
      [-gap, gap],
      [jamb, 60],
    ])
      backWall(side, a, b);
    const doorParts: { fill: Parts; open: Parts }[] = [-1, 1].map((k) => {
      const fill = new Parts(),
        open = new Parts(),
        x = k * TRANSFER_X;
      backWall(fill, x - TRANSFER_W / 2, x + TRANSFER_W / 2);
      open.add(white, x, 3.33, SIDE_WALL + 0.08, TRANSFER_W, 1.26, 0.16);
      open.add(charcoal, x, 3.86, SIDE_WALL - 0.03, TRANSFER_W, 0.12, 0.08);
      for (const j of [-1, 1]) open.add(steel, x + (j * TRANSFER_W) / 2, 1.35, SIDE_WALL + 0.08, 0.08, 2.7, 0.2);
      open.add(steel, x, 2.72, SIDE_WALL + 0.08, TRANSFER_W + 0.08, 0.06, 0.2);
      return { fill, open };
    });
    this.doorways = [0, 1].map((i) =>
      doorParts.map((d) => {
        const fill = new T.Group(),
          open = new T.Group();
        d.fill.finish(fill);
        d.open.finish(open);
        this.sideOnly[i].add(fill, open);
        return { fill, open };
      }),
    );
    const free = new Parts();
    // The island's own share of `both` near 乐桥 line 1's second core.
    const island = (x: number, near: (x: number) => boolean) => (near(x) ? free : p);
    for (const [a, b] of [
      [-60, coreFrom],
      [coreTo, TWIN_X - coreTo],
      [TWIN_X - coreFrom, 60],
    ])
      both.add(dark, (a + b) / 2, 4.14, MID, b - a, 0.3, 3);
    free.add(dark, TWIN_X - (coreFrom + coreTo) / 2, 4.14, MID, coreTo - coreFrom, 0.3, 3);
    for (let i = -5; i <= 5; i++) {
      const x = i * 10 + 2;
      // Illuminated display behind the track. A station mural replaces two.
      const behind = this.exhibits[(i + 7) % 3];
      w.add(charcoal, x, 1.57, -2.636, 5.8, 1.56, 0.09);
      if (Math.abs(i) !== 3) w.add(behind, x, 1.57, -2.586, 5.64, 1.41, 1, 0, front);
      for (const y of [0.823, 2.318]) w.add(steel, x, y, -2.575, 5.74, 0.045, 0.036);
      // A side platform's lightboxes hang on its back wall, clear of the stair.
      if ((x > RAMP - 3.5 && x < 6.5) || nearTransfer(x, 2.9)) continue;
      side.add(charcoal, x, 1.57, SIDE_WALL - 0.045, 5.8, 1.56, 0.09);
      if (Math.abs(i) !== 3) side.add(behind, x, 1.57, SIDE_WALL - 0.095, 5.64, 1.41, 1, 0, back);
      for (const y of [0.823, 2.318]) side.add(steel, x, y, SIDE_WALL - 0.106, 5.74, 0.045, 0.036);
    }
    // Benches back to back along the axis, clear of the columns and the stair.
    for (const x of benches)
      for (const k of [-1, 1]) {
        // Side platforms: one bench facing the track, none by a transfer door.
        const own = island(x, byTwin);
        const q =
          k < 0 && !nearTransfer(x, 1.5)
            ? { add: (...a: Parameters<Parts['add']>) => (own.add(...a), side.add(...a)) }
            : own;
        for (const dx of [-1.27, 0, 1.27]) {
          q.add(dim, x + dx, 0.222, MID + k * 0.3, 0.124, 0.441, 0.424);
          q.add(steel, x + dx, 0.033, MID + k * 0.3, 0.28, 0.062, 0.496);
        }
        for (let j = 0; j < 8; j++) {
          q.add(steel, x, 0.453, MID + k * (0.52 - j * 0.054), 3.23, 0.042, 0.047, 0, rounded);
          q.add(steel, x, 0.513 + j * 0.048, MID + k * (0.06 - j * 0.006), 3.23, 0.042, 0.047, 0, rounded);
        }
      }
    for (let i = -3; i <= 3; i++) {
      const x = i * 15 + 1.7;
      h.add(charcoal, x, 2.81, 3.13, 0.189, 0.744, 1.4);
      for (const side of [-1, 1]) h.add(steel, x, 3.33, 3.13 + side * 0.52, 0.044, 0.394, 0.045, 0, rod);
    }
    for (const k of [-1, 1]) {
      p.add(dim, k * 59.85, 1.98, MID, 0.18, 4, ISLAND - 3.1);
      side.add(dim, k * 59.85, 1.98, sideZ, 0.18, 4, sideW);
      both.add(rubber, k * 59.7, 1.19, MID, 0.19, 2.36, 1.98);
      both.add(steel, k * 59.57, 1.19, MID, 0.14, 2.26, 1.84);
      both.add(light, k * 59.43, 2.65, MID, 0.11, 0.16, 0.6);
    }
    for (let i = -15; i < 15; i++) {
      w.add(lining, i * 4 + 2, 1.5, -2.9, 4, 5.4, 0.25);
      for (const y of [0.33, 2.68, 2.83]) w.add(charcoal, i * 4 + 2, y, -2.69, 4, 0.07, 0.087);
      w.add(dark, i * 4, 1.4, -2.7, 0.114, 4, 0.084);
    }
    for (let i = -4; i <= 4; i++) {
      const x = 12 * i + 3;
      h.add(charcoal, x, 2.94, 3.1, 0.11, 0.54, 2.82);
      for (const side of [-1, 1]) h.add(steel, x, 3.515, 3.1 + side, 0.026, 0.62, 0.026, 0, rod);
    }
    for (let i = -20; i < 20; i++)
      for (let j = 0; j < 3; j++) (j < 2 ? both : p).add(granite, i * 3 + 1.5, -0.025, 3.1 + j * 3, 3, 0.048, 3);
    const panelParts = new Parts();
    for (let i = -24; i < 24; i++) {
      panelParts.add(white, i * 2.5 + 1.25, 3.56, 3.17, 2.417, 0.12, 2.38);
      panelParts.add(cool, i * 2.5 + 1.25, 3.445, 3.15, 1.82, 0.054, 1.47);
    }
    const farPanels = this.farPanels;
    farPanels.rotation.y = Math.PI;
    farPanels.position.z = ISLAND;
    panelParts.finish(this.panels);
    panelParts.finish(farPanels);
    this.panels.add(farPanels);
    for (let j = 0; j < 13; j++) {
      const z = 1.8 + j * 0.216;
      h.add(this.fins, 0, 3.55, z, 120, 0.25, 0.07);
      h.add(this.fins, 0, 3.418, z, 120, 0.016, 0.071);
    }
    for (let x = -59.5; x < 60; x++) {
      h.add(yellow, x, 0.002, 1.92, 1, 0.006, 0.105);
      h.add(dark, x, 0.001, 1.725, 1, 0.008, 0.246);
      if (!overCore(x)) {
        island(x, overTwin).add(this.ceiling, x, 3.88, MID, 0.993, 0.12, 3);
        island(x, overTwin).add(steel, x, 3.79, MID, 0.014, 0.13, 3);
        side.add(this.ceiling, x, 3.88, MID, 0.993, 0.12, 3);
        side.add(steel, x, 3.79, MID, 0.014, 0.13, 3);
      }
      if ((x - 0.5) % 5 === 0) {
        h.add(dark, x, 3.71, 3.15, 0.09, 0.06, 2.9);
        h.add(dark, x, 3.73, 2.8, 0.27, 0.09, 1.8);
      }
      // Columns stand between two doors, on the axis of the island.
      if (hasColumn(x)) {
        const own = island(x, byTwin);
        const both = nearTransfer(x, 1) ? own : { add: (...a: Parameters<Parts['add']>) => (own.add(...a), side.add(...a)) };
        both.add(white, x, 1.92, MID, 0.89, 3.84, 0.86);
        both.add(charcoal, x, 0.084, MID, 0.902, 0.174, 0.88);
        for (const y of [0.94, 2.32, 3.57]) both.add(dim, x, y, MID, 0.896, 0.009, 0.868);
        for (const k of [-1, 1]) {
          both.add(steel, x + k * 0.442, 1.92, MID, 0.025, 3.84, 0.89);
          both.add(white, x + k * 0.456, 1.92, MID, 0.005, 3.84, 0.825);
        }
        if ((x - 2.5) % 10 === 0) {
          both.add(this.decals.access, x, 2.675, MID - 0.441, 0.29, 0.29, 1, 0, back);
          both.add(charcoal, x, 2.675, MID - 0.435, 0.312, 0.312, 0.005);
        } else {
          both.add(this.decals.access, x, 2.675, MID + 0.441, 0.29, 0.29, 1, 0, front);
          both.add(charcoal, x, 2.675, MID + 0.435, 0.312, 0.312, 0.005);
        }
      }
    }
    h.add(charcoal, 0, 3.88, 3.09, 120, 0.11, 3.02);
    for (const z of [2.12, 3.2, 4.4]) h.add(light, 0, 3.435, z, 120, 0.06, 0.137);
    for (const y of [0.072, 2.355]) h.add(charcoal, 0, y, 1.62, 120, 0.142, 0.106);
    h.add(white, 0, 2.914, 1.6, 120, 0.962, 0.18);
    h.add(this.accent, 0, 2.47, 1.698, 120, 0.062, 0.026);
    h.add(steel, 0, 3.39, 1.69, 120, 0.025, 0.035);
    h.add(light, 0, 3.353, 1.74, 120, 0.036, 0.04);
    for (let i = -12; i < 12; i++) {
      const x = i * 5;
      h.add(this.optics.windows, x + 2.5, 1.2, 1.6, 3.4, 2.25, 0.04);
      for (const dx of [0.82, 2.5, 4.18]) {
        h.add(charcoal, x + dx, 1.18, 1.63, 0.092, 2.37, 0.114);
        h.add(steel, x + dx, 1.18, 1.69, 0.024, 2.37, 0.014);
      }
      h.add(red, x + 2.5, 1.108, 1.68, 3.35, 0.084, 0.01);
      for (const dx of [1.65, 3.35]) {
        h.add(this.decals.safety, x + dx, 1.108, 1.689, 0.458, 0.084, 1, 0, front);
        h.add(dark, x + dx, 2.168, 1.638, 0.228, 0.136, 0.01);
        h.add(yellow, x + dx, 2.168, 1.647, 0.093, 0.078, 0.01);
      }
      h.add(steel, x, 2.362, 1.709, 0.365, 0.073, 0.05);
      h.add(this.indicator, x, 2.362, 1.742, 0.323, 0.05, 0.017);
      for (const k of [-1, 1]) {
        h.add(yellow, x + k * 0.92, 0.006, 2.44, 0.05, 0.006, 0.98);
        h.add(yellow, x + k * 1.31, 0.006, 2.91, 0.8, 0.006, 0.054);
      }
      h.add(steel, x, 0.009, 1.63, 1.61, 0.024, 0.25);
      h.add(this.decals.warning, x, 0.011, 1.917, 0.763, 1, 0.092, 0, up);
      for (const side of [-1, 1]) {
        h.add(steel, x + side * 0.963, 2.384, 1.687, 0.047, 0.041, 0.053, 0, rod);
        h.add(steel, x + side * 1.14, 2.384, 1.687, 0.047, 0.041, 0.053, 0, rod);
      }
      for (let k = 0; k < 5; k++) h.add(charcoal, x, 0.024, 1.54 + k * 0.034, 1.61, 0.007, 0.012);
      for (const s of [-1, 1]) {
        const q = (Math.abs(x) >= SHORT_HALF ? outer : leaves)[(s + 1) / 2];
        q.add(this.optics.windows, x + s * 0.4, 1.24, 1.56, 0.8, 2.46, 0.03);
        q.add(dark, x + s * 0.04, 1.24, 1.56, 0.068, 2.46, 0.055);
        q.add(red, x + s * 0.4, 1.108, 1.59, 0.78, 0.084, 0.015);
      }
    }
    p.finish(this.islandOnly);
    free.finish(this.twinFree);
    this.islandOnly.add(this.twinFree);
    w.finish(this.trackWalls[0]);
    w.finish(this.trackWalls[1]);
    side.finish(this.sideOnly[0]);
    side.finish(this.sideOnly[1]);
    this.platform.add(this.islandOnly, this.trackWalls[0], this.sideOnly[0]);
    this.farFace.add(this.trackWalls[1], this.sideOnly[1]);
    this.layout(false);
    h.finish(this.platform);
    h.finish(this.farFace, new Map<T.Material, T.Material>([[this.indicator, this.farIndicator]]));
    leaves.forEach((p, i) => {
      p.finish(this.screens[i]);
      p.finish(this.farScreens[i]);
    });
    outer.forEach((p, i) => {
      p.finish(this.outerScreens[i]);
      p.finish(this.farOuterScreens[i]);
    });
  }

  private buildTrain(cars: number, stock: Rolling) {
    const doors = stock.doors;
    stock.group.add(...doors);
    const p = new Parts(),
      leaves = doors.map(() => new Parts());
    const end = cars * 10;
    for (let i = -2 * cars; i < 2 * cars; i++) {
      const x = i * 5;
      p.add(rubber, x + 2.5, -0.26, 0, 5, 0.43, 2.72);
      if (Math.abs(i % 2) === 1) {
        p.add(dim, x + 2.5, -0.59, 0, 3.02, 0.44, 2.09);
        for (const dx of [1.53, 3.47])
          for (const side of [-1, 1]) {
            p.add(steel, x + dx, -0.62, side * 0.72, 1, 1, 1, 0, wheel);
            p.add(rubber, x + dx, -0.628, side * 0.93, 0.43, 0.247, 0.32);
            for (let h = 0; h < 5; h++) p.add(charcoal, x + dx, -0.59 + h * 0.043, side * 1.13, 0.215, 0.037, 0.215, 0, rod);
          }
      } else {
        p.add(dim, x + 2.5, -0.567, 0, 4.2, 0.418, 2.17);
        for (let j = 0; j < 20; j++)
          for (const side of [-1, 1]) p.add(charcoal, x + 0.81 + j * 0.14, -0.561, side * 1.09, 0.057, 0.253, 0.02);
      }
      p.add(vinyl, x + 2.5, -0.04, 0, 5, 0.07, 2.84);
      p.add(enamel, x + 2.5, 2.46, 0, 4.994, 0.218, 1.17);
      for (const seam of [0.43, 2.52, 4.57]) p.add(dim, x + seam, 2.349, 0, 0.008, 0.007, 0.88);
      for (const offset of [-1, 1]) {
        p.add(steel, x + 0.58, 2.345, offset * 0.281, 0.117, 0.014, 0.117, 0, rod);
        p.add(white, x + 0.58, 2.335, offset * 0.281, 0.089, 0.014, 0.089, 0, rod);
      }
      if (i % 2 === 0) {
        p.add(white, x + 2.32, 2.321, 0.212, 0.152, 0.063, 0.152, 0, rod);
        p.add(charcoal, x + 2.32, 2.289, 0.212, 0.115, 0.086, 0.115, 0, rounded);
      }
      p.add(steel, x + 2.5, 2.119, 0, 1, 1, 1, 0, section.longitudinal);
      p.add(steel, x + 2.5, 2.296, 0, 0.038, 0.18, 0.038, 0, rod);
      for (const s of [-1, 1]) {
        const sign = (s + 1) / 2,
          z = s * 1.41;
        p.add(white, x + 2.5, 0, 0, 1, 1, 1, 0, section.cove[sign]);
        for (const dx of [0.838, 2.5, 4.162]) {
          p.add(white, x + dx, 2.285, s * 0.878, 0.026, 0.058, 0.384, s * 0.342);
          p.add(dim, x + dx, 2.275, s * 0.878, 0.004, 0.055, 0.384, s * 0.342);
        }
        p.add(steel, x + 2.5, 2.026, s * 1.271, 4.985, 0.033, 0.042);
        p.add(dim, x + 2.5, 0.071, s * 1.292, 3.12, 0.142, 0.086);
        for (const dx of [0.87, 4.13]) {
          p.add(steel, x + dx, 1.857, s * 1.341, 0.088, 0.014, 0.033);
          p.add(steel, x + dx, 0.755, s * 1.341, 0.088, 0.014, 0.033);
        }
        p.add(light, x + 2.5, 2.295, s * 0.878, 4.97, 0.044, 0.36, s * 0.342);
        p.add(steel, x + 2.5, 2.357, s * 0.677, 4.99, 0.055, 0.035, s * 0.342);
        p.add(steel, x + 2.5, 2.223, s * 1.071, 4.99, 0.055, 0.035, s * 0.342);
        p.add(charcoal, x + 2.5, 2.358, s * 0.552, 4.965, 0.024, 0.214);
        for (let j = 0; j < 9; j++) p.add(dim, x + 2.5, 2.34, s * (0.468 + j * 0.022), 4.874, 0.024, 0.012);
        p.add(this.wall, x + 2.5, 0.463, z, 3.45, 0.93, 0.09);
        p.add(this.accent, x + 2.5, 0.68, z + s * 0.052, 3.45, 0.16, 0.02);
        p.add(this.wall, x + 2.5, 1.996, z, 3.45, 0.158, 0.101);
        p.add(this.optics.windows, x + 2.5, 1.419, z, 2.29, 0.993, 0.032);
        for (const dx of [1.06, 3.94]) {
          for (const y of [0.82, 1.71, 1.961]) {
            p.add(dim, x + dx, y, s * 1.331, 0.026, 0.026, 0.015, 0, rounded);
            p.add(steel, x + dx, y, s * 1.32, 0.019, 0.019, 0.015, 0, rounded);
          }
          p.add(this.wall, x + dx, 1.43, z, 0.579, 1.103, 0.104);
          p.add(steel, x + dx, 1.2, s * 1.343, 0.015, 1.55, 0.018);
          p.add(white, x + dx, 1.35, s * 1.315, 0.202, 0.45, 0.025, 0, rounded);
          p.add(
            dx < 2 ? this.decals.call : this.decals.notice,
            x + dx,
            1.35,
            s * 1.299,
            0.182,
            0.42,
            1,
            0,
            s > 0 ? back : front,
          );
          p.add(this.decals.edge, x + (dx < 2 ? 0.8 : 4.2), 1.45, s * 1.35, 0.048, 1.11, 1, 0, s > 0 ? back : front);
        }
        p.add(rubber, x + 2.5, 1.424, s * 1.352, 1, 1, 1, 0, section.side);
        p.add(charcoal, x + 2.5, 1.424, s * 1.468, 1, 1, 1, 0, section.side);
        p.add(steel, x + 2.5, 0.305, s * 1.195, 3.072, 0.15, 0.32);
        p.add(dim, x + 2.5, 0.212, s * 1.32, 3.04, 0.426, 0.082);
        p.add(this.seat, x + 2.5, 0, 0, 1, 1, 1, 0, section.seat[sign]);
        if (i % 4 === 0) {
          p.add(this.decals.priority, x + 1.61, 0.872, s * 1.342, 0.349, 0.078, 1, 0, s > 0 ? back : front);
        }
        p.add(this.backrest, x + 2.5, 0, 0, 1, 1, 1, 0, section.insert[sign]);
        for (const dx of [0.976, 4.024]) {
          p.add(steel, x + dx, 0, 0, 1, 1, 1, 0, section.rail[sign]);
          p.add(steel, x + dx, 0, 0, 1, 1, 1, 0, section.guard[sign]);
          p.add(steel, x + dx, 0.041, s * 0.823, 0.09, 0.082, 0.09, 0, rod);
          p.add(steel, x + dx, 2.31, s * 0.37, 0.074, 0.107, 0.074, 0, rod);
          p.add(glass, x + dx, 1.12, s * 1.11, 0.02, 0.738, 0.423);
        }
        p.add(steel, x + 2.5, 2.061, s * 0.519, 1, 1, 1, 0, section.longitudinal);
        for (const dx of [0.976, 2.5, 4.024]) {
          p.add(steel, x + dx, 2.061, s * 0.519, 0.09, 0.053, 0.053, 0, rounded);
          p.add(dim, x + dx, 2.061, s * 0.519, 0.011, 0.056, 0.056);
        }
        p.add(steel, x + 2.5, 2.093, s * 0.16, 0.024, 0.092, 0.024, 0, rod);
        if (s > 0) p.add(steel, x + 2.5, 2.061, 0, 1, 1, 1, 0, section.cross);
        p.add(dark, x, 2.142, s * 1.23, 1.65, 0.295, 0.08);
        for (let j = 0; j < 4; j++) {
          const ax = x + 1.36 + j * 0.756;
          p.add(this.accent, ax, 2.009, s * 0.519, 0.063, 0.155, 0.038, 0, rounded);
          p.add(white, ax, 0, s * 0.519, 1, 1, 1, 0, section.grab);
          p.add(steel, ax, 1.939, s * 0.519, 0.112, 0.04, 0.04, 0, rounded);
          p.add(this.decals.ride, ax, 1.878, s * 0.519 - s * 0.017, 0.156, 0.071, 1, 0, s > 0 ? back : front);
          p.add(white, ax, 1.878, s * 0.519, 0.159, 0.075, 0.025, 0, rounded);
        }
        for (const k of [-1, 1]) {
          const q = s > 0 ? leaves[(k + 1) / 2] : p,
            dx = x + k * 0.387;
          q.add(this.wall, dx, 0.5, z, 0.761, 1, 0.061);
          q.add(this.accent, dx, 0.68, z + s * 0.034, 0.761, 0.16, 0.01);
          q.add(this.wall, dx, 1.96, z, 0.761, 0.22, 0.06);
          q.add(this.optics.windows, dx, 1.42, z, 0.57, 0.85, 0.031);
          for (const side of [-1, 1]) q.add(rubber, dx, 1.425, z + side * 0.033, 1, 1, 1, 0, section.door);
          for (const side of [-1, 1]) q.add(rubber, dx + side * 0.28, 1.426, z, 0.036, 0.87, 0.068);
          q.add(this.decals.caution, dx, 0.936, z - s * 0.035, 0.46, 0.046, 1, 0, s > 0 ? back : front);
          for (const side of [-1, 1]) q.add(this.wall, dx + side * 0.33, 1.43, z, 0.1, 0.86, 0.064);
          for (const edge of [-1, 1])
            for (const h of [0.03, 0.22]) q.add(dim, dx + edge * 0.33, h, z - s * 0.046, 0.015, 0.015, 0.01, 0, rounded);
          q.add(steel, dx, 0.128, z - s * 0.032, 0.736, 0.252, 0.018);
          q.add(rubber, x + k * 0.013, 1.03, z, 0.026, 2.06, 0.08);
        }
      }
    }
    for (const side of [-1, 1]) {
      for (const line of cars === 4 ? [1] : [4, 5, 6]) {
        const assembly = cab(this.accent, white, side > 0, line);
        const nose = assembly.group;
        stock.cabs.push(assembly);
        nose.visible = line === 5;
        nose.position.x = side * end;
        if (side < 0) nose.rotation.y = Math.PI;
        stock.group.add(nose);
      }
    }
    for (let x = -end + 7.5; x < end; x += 20) {
      for (const s of [-1, 1]) {
        p.add(white, x, 1.078, s * 1.024, 0.62, 2.156, 0.782);
        p.add(rubber, x, 1.126, s * 0.631, 0.61, 2.25, 0.07);
        for (let k = -3; k <= 3; k++) p.add(dim, x + k * 0.082, 1.049, s * 0.59, 0.045, 2.098, 0.059);
        for (const k of [-1, 1]) {
          p.add(steel, x + k * 0.307, 1.056, s * 0.635, 0.047, 2.112, 0.119);
          p.add(this.decals.notice, x + k * 0.32, 1.435, s * 0.978, 1, 0.496, 0.357, 0, k > 0 ? east : west);
        }
      }
      p.add(rubber, x, 2.159, 0, 0.597, 0.219, 1.54);
      p.add(steel, x, 0.003, 0, 0.605, 0.024, 1.185);
      for (let k = -3; k <= 3; k++) p.add(dim, x + k * 0.082, 0.022, 0, 0.027, 0.02, 1.178);
      p.add(rubber, x, 2.25, 0, 0.28, 0.34, 2.8);
    }
    p.finish(stock.group, undefined, stock.inside);
    leaves.forEach((p, i) => p.finish(doors[i]));
  }

  private buildTunnel() {
    const p = new Parts();
    for (let i = -30; i < 30; i++) {
      const x = i * 4 + 2;
      for (let j = 0; j < 20; j++) {
        const a = (j * Math.PI) / 10;
        p.add(lining, x, 1 - 3 * Math.sin(a), 3 * Math.cos(a), 3.97, 0.96, 0.16, a);
        p.add(dark, x - 1.97, 1 - 2.94 * Math.sin(a), 2.94 * Math.cos(a), 0.07, 0.96, 0.1, a);
      }
      for (const s of [-1, 1]) {
        for (let j = 0; j < 5; j++) p.add(rubber, x, 0.28 + j * 0.082, s * 2.75, 4, 0.055, 0.07);
        p.add(steel, x, 0.48, s * 2.69, 0.076, 0.68, 0.08);
        for (const dx of [-1, 1]) {
          p.add(steel, x + dx, 1.106, s * 2.78, 0.048, 0.752, 0.154);
          for (const h of [0.825, 1.044, 1.258]) {
            p.add(dim, x + dx, h, s * 2.641, 0.041, 0.038, 0.546);
            p.add(rubber, x + dx, h + 0.05, s * 2.52, 2, 0.096, 0.091);
          }
          for (const h of [1.81, 1.994]) p.add(dim, x + dx, h, s * 2.68, 0.061, 0.063, 0.078, 0, rod);
        }
        p.add(dim, x, 1.958, s * 2.63, 4, 0.058, 0.054);
        if (i % 3 === 0) {
          p.add(rubber, x, 1.67, s * 2.771, 1.34, 0.166, 0.112);
          p.add(light, x, 1.67, s * 2.695, 1.22, 0.068, 0.073);
          p.add(dim, x + 1.19, 1.73, s * 2.69, 0.442, 0.569, 0.167);
          p.add(yellow, x + 1.19, 1.73, s * 2.597, 0.189, 0.143, 0.024);
        }
        if (i % 6 === 0) {
          p.add(dim, x, 1.094, s * 2.36, 1.147, 0.462, 0.1);
          p.add(this.trim, x, 1.094, s * 2.29, 1.09, 0.396, 0.046);
        }
      }
      for (let j = 0; j < 6; j++) p.add(lining, x + j * 0.66, -1.21, 0, 0.24, 0.14, 2.3);
    }
    p.finish(this.tunnel);
    // The last pair is 乐桥's middle siding, shown with side platforms only.
    for (const z of [-0.72, 0.72, ISLAND - 0.72, ISLAND + 0.72, -SIDE_GAP / 2 - 0.72, -SIDE_GAP / 2 + 0.72]) {
      const rail = new T.Mesh(cube, steel);
      rail.scale.set(400, 0.15, 0.085);
      rail.position.set(0, -1.08, z);
      this.scene.add(rail);
      this.rails.push(rail);
    }
  }

  private boards(station: string, s: Service) {
    const key = station + s.line.id + s.direction;
    let set = this.signSets.get(key);
    if (!set) {
      set = new T.Group();
      set.add(...stationBoards(station, s).children.slice());
      const mural = stationPanel(station);
      for (const i of [-3, 3]) {
        const panel = mural.clone();
        panel.position.set(i * 10 + 2, 1.57, -2.58);
        set.add(panel);
      }
      const maps = new Set<T.Texture>();
      for (const child of set.children) {
        if (child instanceof T.Mesh && child.material.map) maps.add(child.material.map);
      }
      this.pendingBoards.push(...maps);
      this.signSets.set(key, set);
    }
    return set;
  }
  // Position of a train along its own track: it enters from +x and leaves
  // towards -x, keeping the island on its left.
  private static along(s: Service) {
    const t = s.time;
    return -RUN * (s.phase === 'arrive' ? 140 * (1 - t / 6) ** 2 : s.phase === 'depart' ? -140 * (t / 6) ** 2 : 0);
  }
  private static gap(s: Service) {
    const t = s.time;
    const open = s.phase === 'open' ? t : s.phase === 'dwell' ? 1 : s.phase === 'close' ? 1 - t : 0;
    return T.MathUtils.smoothstep(open, 0, 1) * 0.79;
  }
  private static signal(s: Service, indicator: T.MeshBasicMaterial) {
    const blink = s.phase === 'close' || s.phase === 'open' ? Math.floor(s.time * 5) % 2 : 0;
    indicator.color.setRGB(s.phase === 'dwell' ? 0.015 : 0.32 + blink * 2, s.phase === 'dwell' ? 1.35 : 0.045, 0.02);
  }

  /** `s` runs on the occupied face, `far` on the other face of the island. */
  update(s: Service, far?: Service) {
    const t = s.time,
      phase = s.phase;
    const progress = phase === 'travel' ? t / 22 : 0;
    const distance = 360 * (0.5 - 0.5 * Math.cos(Math.PI * progress));
    this.optics.speed = RUN * ((180 * Math.PI) / 22) * Math.sin(Math.PI * progress);
    const station = progress > 0.5 ? s.next! : s.station;
    const diagramKey = s.station + s.line.id + s.direction;
    if (diagramKey !== this.diagramKey) {
      this.diagramKey = diagramKey;
      disposeBoards(this.diagrams);
      const diagram = lineDiagram(s);
      for (let i = -5; i <= 5; i++)
        for (const side of [-1, 1]) {
          const panel = diagram.clone();
          panel.position.set(i * 5, 2.142, side * 1.18);
          panel.rotation.y = side > 0 ? Math.PI : 0;
          this.diagrams.add(panel);
        }
    }
    const short = s.line.id === 1;
    const key = station + s.line.id + s.direction + (far ? far.station + far.direction : '');
    if (key !== this.key) {
      this.key = key;
      this.pendingBoards.length = 0;
      this.accent.color.set(s.line.color);
      for (const [stock, service] of [
        [this.long, s],
        [this.short, s],
        [this.farLong, far],
        [this.farShort, far],
      ] as const)
        for (const c of stock.cabs) {
          c.group.visible = c.line === s.line.id;
          if (c.group.visible && service) c.destination(service.destination);
        }
      const seatColor = s.line.id === 4 ? '#ed9519' : s.line.id === 6 ? '#88c8d7' : '#b5b8ba';
      this.seat.color.set(seatColor);
      this.seat.metalness = s.line.id === 4 || s.line.id === 6 ? 0.09 : 0.54;
      this.backrest.color.set(s.line.id === 5 ? s.line.color : seatColor);
      const museum = station === '拙政园苏博',
        classic = s.line.id === 1;
      this.panels.visible = s.line.id === 6;
      this.fins.color.set(classic ? '#272729' : museum ? '#b59875' : s.line.id === 6 ? '#937862' : '#55595c');
      this.ceiling.color.set(classic ? '#625f59' : museum ? '#fffaf1' : '#e0dfdc');
      for (const child of this.platform.children)
        if (child instanceof T.PointLight) {
          child.intensity = classic ? 10 : museum ? 36 : 21;
          child.color.set(museum ? '#f6fcff' : classic ? '#f4f1e6' : '#fffaf3');
        }
      this.trim.color.set(theme(station)[0]);
      // Each face keeps its own direction boards. Crossing the island only
      // exchanges the two sets: nothing is repainted.
      const near = this.boards(station, s),
        other = far && this.boards(far.station, far);
      this.signs.clear();
      this.farSigns.clear();
      this.signs.add(near);
      if (other && other !== near) this.farSigns.add(other);
      for (const [name, set] of this.signSets)
        if (set !== near && set !== other) {
          disposeBoards(set);
          this.signSets.delete(name);
        }
    }
    this.train.visible = short;
    const stationExposure = s.line.id === 1 ? 0.49 : s.line.id === 6 ? 0.92 : 0.74;
    this.scene.environmentIntensity =
      0.61 + (stationExposure - 0.61) * Math.max(0, 1 - Math.min(distance, 360 - distance) / 75);
    this.longTrain.visible = !short;
    const gap = MetroModel.gap(s);
    this.doors.forEach((g, i) => (g.position.x = this.screens[i].position.x = (i ? 1 : -1) * gap));
    this.outerScreens.forEach((g, i) => (g.position.x = short ? 0 : (i ? 1 : -1) * gap));
    this.shortDoors.forEach((g, i) => (g.position.x = this.doors[i].position.x));
    const x = MetroModel.along(s);
    this.diagrams.position.x = this.longTrain.position.x = this.train.position.x = x;
    const noseX = x + RUN * (short ? 42 : 62);
    this.headlight.position.set(noseX + RUN * 0.3, 0.7, 0);
    this.headlight.target.position.set(noseX + RUN * 8, -0.7, 0.6);
    this.headlight.intensity = phase === 'arrive' && t > 0 ? 135 : 0;
    MetroModel.signal(s, this.indicator);
    this.platform.position.x = -RUN * (distance - (progress > 0.5 ? 360 : 0));
    this.tunnel.visible = progress > 0;
    this.tunnel.position.x = -RUN * (distance - 180);
    this.flash.position.set(-RUN * (((distance + 4) % 12) - 6), 1.65, -2.21);
    this.flash.intensity = distance > 60 && distance < 300 ? 7 : 0;
    // The train of the other face, in that face's own frame.
    const stock = short ? this.farShort : this.farLong;
    (short ? this.farLong : this.farShort).group.visible = false;
    stock.group.visible = !!far && far.phase !== 'travel';
    if (far) {
      stock.group.position.x = MetroModel.along(far);
      const farGap = MetroModel.gap(far);
      stock.doors.forEach((g, i) => (g.position.x = this.farScreens[i].position.x = (i ? 1 : -1) * farGap));
      this.farOuterScreens.forEach((g, i) => (g.position.x = short ? 0 : (i ? 1 : -1) * farGap));
      MetroModel.signal(far, this.farIndicator);
    }
  }
}

function disposeBoards(group: T.Group) {
  type Board = T.MeshBasicMaterial | T.MeshStandardMaterial;
  const materials = new Set<Board>(),
    shapes = new Set<T.BufferGeometry>();
  for (const board of group.children as T.Mesh<T.BufferGeometry, Board>[]) {
    materials.add(board.material);
    shapes.add(board.geometry);
  }
  for (const material of materials) releaseBoard(material);
  for (const shape of shapes) shape.dispose();
  group.clear();
}
