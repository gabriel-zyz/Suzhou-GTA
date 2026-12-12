import { exhibition } from './lightboxes';
import { coat, finishMaps, irradiance } from './finish';
import { cab } from './cab';
import { stationBoards, stickers } from './markings';
import { section } from './profiles';
import { Optics } from './optics';
import * as T from 'three';

import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { lineDiagram, stationPanel, theme } from './signage';
import type { Service } from './network';

const rounded = new RoundedBoxGeometry(1, 1, 1, 2, 0.13);
const cube = new T.BoxGeometry();
const up = new T.PlaneGeometry().rotateX(-Math.PI / 2);
const wheel = new T.CylinderGeometry(0.387, 0.387, 0.152, 24).rotateX(Math.PI / 2);
const east = new T.PlaneGeometry().rotateY(Math.PI / 2),
  west = new T.PlaneGeometry().rotateY(-Math.PI / 2);
const front = new T.PlaneGeometry(),
  back = new T.PlaneGeometry().rotateY(Math.PI);
const rod = new T.CylinderGeometry(0.5, 0.5, 1, 12);
const matrix = new T.Matrix4();
export function placard(text: string, color: string, width: number, height: number) {
  const c = document.createElement('canvas');
  c.width = width > 3.84 || text.length > 19 ? 1024 : 640;
  c.height = Math.round((c.width * height) / width);
  const g = c.getContext('2d')!;
  g.fillStyle = '#152332';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = color;
  g.fillRect(0, c.height * 0.87, c.width, c.height * 0.13);
  g.fillStyle = 'white';
  g.font = 'bold ' + Math.round(c.height * 0.56) + 'px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height * 0.46, c.width * 0.928);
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
  finish(parent: T.Group) {
    for (const [material, geometries] of this.batches)
      for (const [geometry, transforms] of geometries) {
        const mesh = new T.InstancedMesh(geometry, material, transforms.length);
        transforms.forEach((t, i) => mesh.setMatrixAt(i, t));
        mesh.receiveShadow = material instanceof T.MeshStandardMaterial;
        parent.add(mesh);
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
const stone = new T.MeshStandardMaterial({
  map: concrete,
  bumpMap: concrete,
  bumpScale: 0.016,
  roughness: 0.28,
  color: 0xf4f3eb,
});
const vinyl = new T.MeshStandardMaterial({
  color: '#727473',
  roughness: 0.62,
  metalness: 0.06,
  bumpMap: concrete,
  bumpScale: 0.013,
});
const lining = scan('concrete_wall_004', 0.82, 1, 0.35);

export class MetroModel {
  optics = new Optics();
  private keyLight = new T.DirectionalLight(0xfff6ea, 1.11);
  private cabs: ReturnType<typeof cab>[] = [];
  private seat = standard('#b5b8ba', 0.51, 0.28);
  private backrest = standard('#b5b8ba', 0.23, 0.31);
  private wall = white.clone();
  private exhibits = exhibition();
  decals = stickers();
  scene = new T.Scene();
  static readonly near = 0.035;
  camera = new T.PerspectiveCamera(67, 1, MetroModel.near, 185);
  train = new T.Group();
  platform = new T.Group();
  private trackLevel = new T.Group();
  tunnel = new T.Group();
  doors = [new T.Group(), new T.Group()];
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
  private key = '';
  private longTrain: T.Group;
  get activeTrain() {
    return this.train.visible ? this.train : this.longTrain;
  }
  private shortDoors = [new T.Group(), new T.Group()];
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
    this.scene.add(this.platform, this.train, this.tunnel, this.flash, new T.HemisphereLight(0xfffcf2, 0x8393a1, 0.4));
    this.platform.add(...this.screens, this.signs, this.panels);
    this.scene.add(this.headlight, this.headlight.target);
    this.train.add(...this.doors);
    for (const x of [-15, -10, -5, 0, 5, 10, 15]) {
      const lamp = new T.PointLight(0xfffcf7, 2.45, 9);
      lamp.position.set(x, 2.2, 0);
      this.train.add(lamp);
    }
    for (let i = -3; i <= 3; i++) {
      const lamp = new T.PointLight(0xfffaf3, 21, 12);
      lamp.position.set(i * 7, 3.4, 4.5);
      this.platform.add(lamp);
    }
    this.buildPlatform();
    this.buildTunnel();
    this.buildTrain(6);
    this.longTrain = this.train;
    this.train = new T.Group();
    this.scene.add(this.train, this.diagrams);
    this.buildTrain(4);
    const lights = this.longTrain.children.filter((c) => c instanceof T.PointLight);
    for (const lamp of lights) this.train.add(lamp.clone());
    this.captureInterior(renderer);
    // Nothing at track level is visible from a street flight. Group the
    // hidden geometry *and its lights* so the landing uses a small shader.
    for (const child of this.scene.children.slice()) {
      if (!(child instanceof T.HemisphereLight)) this.trackLevel.add(child);
    }
    this.scene.add(this.trackLevel);
    const key = this.keyLight;
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 0.2, far: 19 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.normalBias = 0.022;
    key.shadow.bias = -0.00037;
    key.shadow.radius = 4;
    key.shadow.intensity = 0.78;
    this.scene.add(key, key.target);
    this.lightFor(0, 0, 0);
  }

  aboveTracks(x: number, y: number, z: number) {
    return y >= 6 && (z > 27 || Math.abs(x - 2) > 6);
  }

  hideTracks(hall: T.Group, active: boolean) {
    const host = active ? this.scene : this.platform;
    if (hall.parent !== host) host.add(hall);
    this.trackLevel.visible = !active;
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
    const p = new Parts(),
      leaves = this.screens.map(() => new Parts());
    p.add(dark, 0, -0.61, 5.6, 120, 1.16, 8.1);
    p.add(dark, 0, 4.14, 3.6, 120, 0.3, 13.5);
    for (let i = -5; i <= 5; i++) {
      const x = i * 10 + 2;
      // Recessed frame around the illuminated wall display.
      if (i % 3 !== 0) {
        const exhibit = this.exhibits[(i + 6) % 3];
        p.add(exhibit, x, 1.67, 9.535, 5.92, 0.985, 1, 0, back);
      }
      const behind = this.exhibits[(i + 7) % 3];
      p.add(charcoal, x, 1.57, -2.636, 5.8, 1.56, 0.09);
      p.add(behind, x, 1.57, -2.586, 5.64, 1.41, 1, 0, front);
      for (const h of [0.823, 2.318]) p.add(steel, x, h, -2.575, 5.74, 0.045, 0.036);

      if (i === 0) continue; // Stair opening behind the central bay.
      p.add(charcoal, x, 1.67, 9.556, 6.04, 1.12, 0.024);
      for (const h of [1.134, 2.206]) p.add(steel, x, h, 9.524, 6.03, 0.036, 0.04);
      if (i % 2 === 0) {
        for (const dx of [-1.27, 0, 1.27]) {
          p.add(dim, x + dx, 0.222, 8.712, 0.124, 0.441, 0.424);
          p.add(steel, x + dx, 0.033, 8.712, 0.28, 0.062, 0.496);
          p.add(steel, x + dx, 0.583, 8.712, 0.032, 0.294, 0.54, 0, rounded);
        }
        for (let j = 0; j < 10; j++) {
          p.add(steel, x, 0.453, 8.463 + j * 0.054, 3.23, 0.042, 0.047, 0, rounded);
          p.add(steel, x, 0.513 + j * 0.048, 8.991 + j * 0.012, 3.23, 0.042, 0.047, 0, rounded);
        }
      } else {
        for (let k = 0; k < 2; k++) {
          const bx = x + 4.04 + k * 0.769;
          p.add(dim, bx, 1.134, 9.512, 0.764, 2.268, 0.093);
          p.add(steel, bx, 1.153, 9.449, 0.742, 2.172, 0.056);
          p.add(rubber, bx + (k ? -0.276 : 0.276), 1.13, 9.401, 0.051, 0.256, 0.041);
          for (let j = 0; j < 9; j++) p.add(charcoal, bx, 0.228 + j * 0.03, 9.413, 0.532, 0.012, 0.012);
        }
      }
    }
    for (let i = -30; i < 30; i++) {
      if (i === 1) continue;
      if (i === 0 || i === 2) {
        p.add(stone, i === 0 ? -0.25 : 4.25, 1.95, 9.65, 1.5, 4, 0.15);
        continue;
      }
      p.add(stone, i * 2, 1.95, 9.65, 1.997, 4, 0.15);
      p.add(charcoal, i * 2, 0.089, 9.55, 2, 0.18, 0.12);
      p.add(steel, i * 2, 3.25, 9.55, 2, 0.09, 0.09);
    }
    for (let i = -3; i <= 3; i++) {
      const x = i * 15 + 1.7;
      p.add(charcoal, x, 2.81, 3.13, 0.189, 0.744, 1.4);
      for (const side of [-1, 1]) p.add(steel, x, 3.33, 3.13 + side * 0.52, 0.044, 0.394, 0.045, 0, rod);
    }
    for (const side of [-1, 1]) {
      p.add(dim, side * 59.85, 1.98, 5.67, 0.18, 4, 8.17);
      p.add(rubber, side * 59.7, 1.19, 4.64, 0.19, 2.36, 1.98);
      p.add(steel, side * 59.57, 1.19, 4.64, 0.14, 2.26, 1.84);
      p.add(light, side * 59.43, 2.65, 4.64, 0.11, 0.16, 0.6);
    }
    for (let i = -15; i < 15; i++) {
      p.add(lining, i * 4 + 2, 1.5, -2.9, 4, 5.4, 0.25);
      for (const h of [0.33, 2.68, 2.83]) p.add(charcoal, i * 4 + 2, h, -2.69, 4, 0.07, 0.087);
      p.add(dark, i * 4, 1.4, -2.7, 0.114, 4, 0.084);
    }
    for (let i = -4; i <= 4; i++) {
      const x = 12 * i + 3;
      p.add(charcoal, x, 2.94, 5.24, 0.11, 0.54, 2.82);
      for (const side of [-1, 1]) {
        p.add(steel, x, 3.515, 5.24 + side, 0.026, 0.62, 0.026, 0, rod);
      }
    }
    for (let i = -20; i < 20; i++) for (let j = 0; j < 3; j++) p.add(granite, i * 3 + 1.5, -0.025, 3.1 + j * 3, 3, 0.048, 3);
    for (let k = -5; k <= 5; k++) {
      const x = k * 10 + 0.5;
      p.add(this.decals.access, x, 2.675, 6.359, 0.29, 0.29, 1, 0, back);
      p.add(charcoal, x, 2.675, 6.365, 0.312, 0.312, 0.005);
    }
    const panelParts = new Parts();
    for (let i = -24; i < 24; i++) {
      panelParts.add(white, i * 2.5 + 1.25, 3.56, 3.17, 2.417, 0.12, 2.38);
      panelParts.add(cool, i * 2.5 + 1.25, 3.445, 3.15, 1.82, 0.054, 1.47);
    }
    panelParts.finish(this.panels);
    for (let j = 0; j < 14; j++) {
      const z = 1.8 + j * 0.216;
      p.add(this.fins, 0, 3.55, z, 120, 0.25, 0.07);
      p.add(this.fins, 0, 3.418, z, 120, 0.016, 0.071);
    }
    for (let x = -59.5; x < 60; x++) {
      p.add(yellow, x, 0.002, 1.92, 1, 0.006, 0.105);
      p.add(dark, x, 0.001, 1.725, 1, 0.008, 0.246);
      p.add(this.ceiling, x, 3.88, 7.17, 0.993, 0.12, 4.9);
      p.add(steel, x, 3.79, 7.17, 0.014, 0.13, 4.9);
      if ((x - 0.5) % 5 === 0) {
        p.add(dark, x, 3.71, 3.15, 0.09, 0.06, 3.1);
        p.add(dark, x, 3.73, 2.8, 0.27, 0.09, 1.8);
        p.add(white, x, 3.709, 6.23, 0.17, 0.032, 0.17, 0, rod);
        p.add(light, x, 3.69, 6.23, 0.137, 0.016, 0.137, 0, rod);
        p.add(white, x, 1.92, 6.8, 0.89, 3.84, 0.86);
        p.add(charcoal, x, 0.084, 6.8, 0.902, 0.174, 0.88);
        for (const y of [0.94, 2.32, 3.57]) p.add(dim, x, y, 6.8, 0.896, 0.009, 0.868);
        for (const k of [-1, 1]) {
          p.add(steel, x + k * 0.442, 1.92, 6.8, 0.025, 3.84, 0.89);
          p.add(white, x + k * 0.456, 1.92, 6.8, 0.005, 3.84, 0.825);
        }
      }
    }
    p.add(charcoal, 0, 3.88, 3.15, 120, 0.11, 3.14);
    for (const z of [2.12, 3.2, 4.51]) p.add(light, 0, 3.435, z, 120, 0.06, 0.137);
    for (const z of [5.18, 8.75]) p.add(cool, 0, 3.764, z, 120, 0.06, 0.09);
    for (const y of [0.072, 2.355]) p.add(charcoal, 0, y, 1.62, 120, 0.142, 0.106);
    p.add(white, 0, 2.914, 1.6, 120, 0.962, 0.18);
    p.add(this.accent, 0, 2.47, 1.698, 120, 0.062, 0.026);
    p.add(steel, 0, 3.39, 1.69, 120, 0.025, 0.035);
    p.add(light, 0, 3.353, 1.74, 120, 0.036, 0.04);
    for (let i = -12; i < 12; i++) {
      const x = i * 5;
      p.add(this.optics.windows, x + 2.5, 1.2, 1.6, 3.4, 2.25, 0.04);
      for (const dx of [0.82, 2.5, 4.18]) {
        p.add(charcoal, x + dx, 1.18, 1.63, 0.092, 2.37, 0.114);
        p.add(steel, x + dx, 1.18, 1.69, 0.024, 2.37, 0.014);
      }
      p.add(red, x + 2.5, 1.108, 1.68, 3.35, 0.084, 0.01);
      for (const dx of [1.65, 3.35]) {
        p.add(this.decals.safety, x + dx, 1.108, 1.689, 0.458, 0.084, 1, 0, front);
        p.add(dark, x + dx, 2.168, 1.638, 0.228, 0.136, 0.01);
        p.add(yellow, x + dx, 2.168, 1.647, 0.093, 0.078, 0.01);
      }
      p.add(steel, x, 2.362, 1.709, 0.365, 0.073, 0.05);
      p.add(this.indicator, x, 2.362, 1.742, 0.323, 0.05, 0.017);
      for (const k of [-1, 1]) {
        p.add(yellow, x + k * 0.92, 0.006, 2.44, 0.05, 0.006, 0.98);
        p.add(yellow, x + k * 1.31, 0.006, 2.91, 0.8, 0.006, 0.054);
      }
      p.add(steel, x, 0.009, 1.63, 1.61, 0.024, 0.25);
      p.add(this.decals.warning, x, 0.011, 1.917, 0.763, 1, 0.092, 0, up);
      for (const side of [-1, 1]) {
        p.add(steel, x + side * 0.963, 2.384, 1.687, 0.047, 0.041, 0.053, 0, rod);
        p.add(steel, x + side * 1.14, 2.384, 1.687, 0.047, 0.041, 0.053, 0, rod);
      }
      for (let k = 0; k < 5; k++) p.add(charcoal, x, 0.024, 1.54 + k * 0.034, 1.61, 0.007, 0.012);
      for (const s of [-1, 1]) {
        const q = leaves[(s + 1) / 2];
        q.add(this.optics.windows, x + s * 0.4, 1.24, 1.56, 0.8, 2.46, 0.03);
        q.add(dark, x + s * 0.04, 1.24, 1.56, 0.068, 2.46, 0.055);
        q.add(red, x + s * 0.4, 1.108, 1.59, 0.78, 0.084, 0.015);
      }
    }
    p.finish(this.platform);
    leaves.forEach((p, i) => p.finish(this.screens[i]));
  }

  private buildTrain(cars: number) {
    const doors = cars === 6 ? this.doors : this.shortDoors;
    this.train.add(...doors);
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
        this.cabs.push(assembly);
        nose.visible = line === 5;
        nose.position.x = side * end;
        if (side < 0) nose.rotation.y = Math.PI;
        this.train.add(nose);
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
    p.finish(this.train);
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
    for (const z of [-0.72, 0.72]) {
      const rail = new T.Mesh(cube, steel);
      rail.scale.set(400, 0.15, 0.085);
      rail.position.set(0, -1.08, z);
      this.scene.add(rail);
    }
  }

  update(s: Service) {
    const t = s.time,
      phase = s.phase;
    const progress = phase === 'travel' ? t / 22 : 0;
    const distance = 360 * (0.5 - 0.5 * Math.cos(Math.PI * progress));
    this.optics.speed = ((180 * Math.PI) / 22) * Math.sin(Math.PI * progress);
    const station = progress > 0.5 ? s.next : s.station;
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
    const key = station + s.line.id + s.direction;
    if (key !== this.key) {
      this.key = key;
      this.accent.color.set(s.line.color);
      for (const c of this.cabs) {
        c.group.visible = c.line === s.line.id;
        if (c.group.visible) c.destination(s.destination);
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
      disposeBoards(this.signs);
      const mural = stationPanel(station);
      const boards = stationBoards(station, s);
      this.signs.add(...boards.children.slice());
      for (let i = -3; i <= 3; i += 3) {
        if (i === 0) continue;
        const panel = mural.clone();
        panel.position.set(i * 10 + 2, 1.67, 9.535);
        panel.rotation.y = Math.PI;
        this.signs.add(panel);
      }
    }
    this.train.visible = s.line.id === 1;
    const stationExposure = s.line.id === 1 ? 0.49 : s.line.id === 6 ? 0.92 : 0.74;
    this.scene.environmentIntensity =
      0.61 + (stationExposure - 0.61) * Math.max(0, 1 - Math.min(distance, 360 - distance) / 75);
    this.longTrain.visible = !this.train.visible;
    const open = phase === 'open' ? t : phase === 'dwell' ? 1 : phase === 'close' ? 1 - t : 0;
    this.doors.forEach(
      (g, i) => (g.position.x = this.screens[i].position.x = (i ? 1 : -1) * T.MathUtils.smoothstep(open, 0, 1) * 0.79),
    );
    this.shortDoors.forEach((g, i) => (g.position.x = this.doors[i].position.x));
    this.diagrams.position.x =
      this.longTrain.position.x =
      this.train.position.x =
        phase === 'arrive' ? -140 * (1 - t / 6) ** 2 : phase === 'depart' ? 140 * (t / 6) ** 2 : 0;
    const noseX = this.train.position.x + (this.train.visible ? 42 : 62);
    this.headlight.position.set(noseX + 0.3, 0.7, 0);
    this.headlight.target.position.set(noseX + 8, -0.7, 0.6);
    this.headlight.intensity = phase === 'arrive' ? 135 : 0;
    const signal = phase === 'close' || phase === 'open' ? Math.floor(t * 5) % 2 : 0;
    this.indicator.color.setRGB(phase === 'dwell' ? 0.015 : 0.32 + signal * 2, phase === 'dwell' ? 1.35 : 0.045, 0.02);
    this.platform.position.x = (progress > 0.5 ? 360 : 0) - distance;
    this.tunnel.visible = progress > 0;
    this.tunnel.position.x = 180 - distance;
    this.flash.position.set(6 - ((distance + 4) % 12), 1.65, -2.21);
    this.flash.intensity = distance > 60 && distance < 300 ? 7 : 0;
  }
}

function disposeBoards(group: T.Group) {
  const materials = new Set<T.MeshBasicMaterial>(),
    shapes = new Set<T.BufferGeometry>();
  for (const board of group.children as T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>[]) {
    materials.add(board.material);
    shapes.add(board.geometry);
  }
  for (const material of materials) {
    material.map?.dispose();
    material.dispose();
  }
  for (const shape of shapes) shape.dispose();
  group.clear();
}
