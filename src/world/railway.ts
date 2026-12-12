import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { gltfLoader } from './beisiModel';
import { STATION_Y } from './surfaceLevels';
import { mountRailSigns, railMinute } from './railwaySigns';
import { railSurface, reflectInRail, placeRailLighting } from './railwayLight';
import { onNight } from './night';
import type { StationLayout } from './stationLayout';
import { coat, finishMaps } from '../metro/finish';
import fixtures from './railway-parts.json';
import plan from './railway.json';

const main = new T.Group(),
  arrivals = new T.Group();
// At eye height the upper slab hides the other pair of escalators.
const treadCount = (plan.steps + 1) * 2;
const templates: { mesh: T.InstancedMesh; base: T.Matrix4 }[] = [];
const rotation = new T.Matrix4();
const automatic: T.Group[] = [];
const seating: { near: T.Group; far: T.InstancedMesh; x: number; y: number }[] = [];
const zones = new Map<string, T.Group>();
let hold = 0,
  opening = 0;
function entryDoors(building: T.Group) {
  const rim = new T.MeshStandardMaterial({ color: 0x92979a, metalness: 0.78, roughness: 0.23 });
  const rubber = new T.MeshStandardMaterial({ color: 0x22282c, roughness: 0.55 });
  const glass = new T.MeshPhysicalMaterial({
    color: 0xbbd3d4,
    roughness: 0.086,
    metalness: 0.3,
    transparent: true,
    opacity: 0.31,
    depthWrite: false,
  });
  const blue = new T.MeshStandardMaterial({ color: 0x254678, roughness: 0.39 });
  const cube = new T.BoxGeometry();
  for (const k of [-1, 1]) {
    const leaf = new T.Group();
    leaf.name = '南进站口玻璃门' + k;
    leaf.position.set(k * 0.969, 0, -plan.front + 0.172);
    const part = (m: T.Material, x: number, y: number, w: number, h: number, depth: number) => {
      const body = new T.Mesh(cube, m);
      body.position.set(x, y, 0);
      body.scale.set(w, h, depth);
      body.receiveShadow = true;
      leaf.add(body);
    };
    part(glass, 0, 1.425, 1.87, 2.72, 0.039);
    for (const a of [-1, 1]) part(rim, a * 0.944, 1.412, 0.046, 2.76, 0.076);
    part(rubber, -k * 0.964, 1.413, 0.016, 2.756, 0.086);
    part(rim, 0, 0.106, 1.926, 0.212, 0.081);
    part(rim, 0, 2.716, 1.932, 0.16, 0.082);
    part(blue, 0, 1.43, 1.921, 0.221, 0.046);
    for (const d of [-1, 1]) part(rim, 0, 1.43 + d * 0.142, 1.92, 0.012, 0.045);
    building.add(leaf);
    automatic.push(leaf);
  }
}
function activateDoors(
  layout: StationLayout,
  dt: number,
  u: number,
  v: number,
  people: readonly { x: number; y: number }[],
  onSurface: boolean,
) {
  let distance = onSurface ? Math.hypot(u, plan.front - v) : Infinity;
  const [cx, cy] = layout.frame.at(0, plan.front);
  if (distance > 2.38) {
    for (const p of people) distance = Math.min(distance, Math.hypot(p.x - cx, p.y - cy));
  }
  hold = distance < 6.42 ? 1.61 : Math.max(0, hold - dt);
  opening = hold > 0 ? Math.min(1, opening + dt * 1.76) : Math.max(0, opening - dt * 1.14);
  // A traveller who runs up while the leaf is closing still gets clearance.
  opening = Math.max(opening, 1 - T.MathUtils.smoothstep(distance, 2.22, 5.8));
  const travel = 1.931 * T.MathUtils.smoothstep(opening, 0, 1);
  for (const leaf of automatic) {
    leaf.position.x = Math.sign(leaf.position.x) * (0.969 + travel);
    leaf.updateMatrixWorld(true);
  }
}
main.name = '苏州站';
arrivals.name = '铁路到达厅';
let loaded: Promise<void> | undefined;
export function loadRailway() {
  return (loaded ??= gltfLoader()
    .loadAsync(import.meta.env.BASE_URL + 'models/suzhou-station.glb')
    .then(({ scene }) => {
      const loader = new T.TextureLoader(),
        detail = finishMaps();
      const scans = new Map<string, T.Texture>();
      function scan(name: string, period: number) {
        if (!scans.has(name)) {
          const t = loader.load(import.meta.env.BASE_URL + 'textures/metro/' + name + '.jpg');
          t.colorSpace = name.endsWith('diff') ? T.SRGBColorSpace : T.NoColorSpace;
          t.wrapS = t.wrapT = T.RepeatWrapping;
          t.repeat.set(1 / period, 1 / period);
          t.anisotropy = 8;
          scans.set(name, t);
        }
        return scans.get(name)!;
      }
      const suits = new Map<string, T.MeshStandardMaterial>();
      function material(source: T.MeshStandardMaterial, below: boolean) {
        const name = source.name.slice(3),
          key = [name, below].join(':');
        if (suits.has(key)) return suits.get(key)!;
        const m = source.clone();
        suits.set(key, m);
        if (name === 'Floor' || name === 'Quartz' || name === 'Tile' || name === 'Basalt') {
          const stone = name === 'Floor' ? 'granite_tile_03' : 'granite_tile';
          const length = name === 'Floor' ? 4 : 3;
          m.map = scan(stone + '_diff', length);
          m.normalMap = scan(stone + '_nor_gl', length);
          m.normalScale.setScalar(name === 'Floor' ? 0.043 : 0.117);
          m.roughnessMap = scan(stone + '_rough', length);
          m.roughness = name === 'Floor' ? 0.377 : 0.59;
          m.color.multiplyScalar(name === 'Floor' ? 2.042 : 1.81);
        } else if (name === 'Glass') {
          m.transparent = true;
          m.opacity = 0.435;
          m.depthWrite = false;
          m.forceSinglePass = true;
        } else if (['Rail', 'Spar', 'Cedar', 'Chrome', 'Steel', 'Leather', 'Roof'].includes(name)) coat(m, detail, 0.95);
        else if (name === 'Pearl') {
          m.normalMap = scan('concrete_wall_004_nor_gl', 4);
          m.normalScale.setScalar(0.055);
          m.roughnessMap = scan('concrete_wall_004_rough', 4);
        }
        if (name === 'Sky' && !below) onNight((n) => (m.emissiveIntensity = 1.28 - n * 1.245));
        if (!below && !['Light', 'LED', 'Sky', 'Glass'].includes(name)) {
          m.emissive.copy(m.color);
          m.emissiveMap = m.map;
          onNight((n) => (m.emissiveIntensity = (0.025 + n * 0.13) * (name === 'Roof' || name === 'Eave' ? 0.15 : 1)));
        }
        railSurface(m, name, below);
        return m;
      }
      scene.updateMatrixWorld(true);
      scene.traverse((obj) => {
        if (!(obj instanceof T.Mesh)) return;
        const [part, key] = obj.name.split('_');
        const below = part.startsWith('B1');
        const m = material(obj.material, below);
        if (part === 'Tread') {
          const mesh = new T.InstancedMesh(obj.geometry, m, treadCount);
          mesh.name = obj.name;
          mesh.receiveShadow = true;
          mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
          mesh.boundingSphere = new T.Sphere(new T.Vector3(0, 4, -150), 68);
          templates.push({ mesh, base: obj.matrixWorld.clone() });
        } else if (part === 'Bench') {
          const source = new T.Mesh(obj.geometry, m);
          source.name = obj.name;
          source.applyMatrix4(obj.matrixWorld);
          main.add(source);
        } else {
          const mesh = new T.Mesh(obj.geometry, m);
          mesh.name = obj.name;
          mesh.applyMatrix4(obj.matrixWorld);
          mesh.castShadow = !['Glass', 'Floor', 'Light', 'LED', 'Sky'].includes(key);
          mesh.receiveShadow = true;
          (below ? arrivals : main).add(mesh);
        }
      });
      mountRailSigns(main, arrivals);
      // Supplementary ceiling wash over the electronic wayfinding stripes.
      for (const k of [-1, 1]) {
        const l = new T.PointLight(0xfff2dd, 97, 34);
        l.position.set(k * 49, 16.11, 32);
        arrivals.add(l);
      }
    }));
}
export function arrivalsHall() {
  return arrivals.clone();
}
function placeTreads(layout: StationLayout, end: number) {
  let index = 0;
  const pitch = layout.stepPitch;
  for (const side of [-1, 1]) {
    const start = (end > 0 ? plan.front : plan.back) + end * plan.lobby;
    const offset = layout.stepOffset(end, side);
    for (let j = -1; j < plan.steps; j++) {
      const d = (j + 1) * pitch + offset;
      const y = plan.rise * T.MathUtils.clamp(d / plan.run, 0, 1);
      for (const { mesh, base } of templates) {
        rotation.makeRotationY(end > 0 ? 0 : Math.PI).setPosition(side * plan.track, y, -start - end * (d - pitch * 0.5));
        mesh.setMatrixAt(index, rotation.multiply(base));
      }
      index++;
    }
  }
  for (const { mesh } of templates) mesh.instanceMatrix.needsUpdate = true;
}
// The gabled roof and the exterior stay visible across the canal. The
// queue screens, seats and escalator grooves are occluded from the streets.
function seatBanks(building: T.Group) {
  const components = main.children.filter((o) => o.name.startsWith('Bench_')) as T.Mesh<
    T.BufferGeometry,
    T.MeshStandardMaterial
  >[];
  const distant = mergeGeometries([
    new T.BoxGeometry(3.31, 0.065, 0.48).translate(0, 0.424, 0.043),
    new T.BoxGeometry(3.31, 0.526, 0.057).rotateX(-0.205).translate(0, 0.699, -0.231),
    ...[-1.14, 1.14].map((x) => new T.BoxGeometry(0.104, 0.402, 0.133).translate(x, 0.202, 0)),
  ]);
  const shell = new T.MeshStandardMaterial({ color: 0x344859, roughness: 0.57 });
  const mat = new T.Matrix4(),
    tmp = new T.Matrix4();
  for (const s of [-1, 1])
    for (let start = 107; start < 192; start += 12) {
      const rows = fixtures.benches.filter(([x, y]) => x * s > 0 && y >= start && y < start + 12);
      if (!rows.length) continue;
      const near = new T.Group(),
        far = new T.InstancedMesh(distant, shell, rows.length);
      near.name = 'station seats';
      far.name = 'distant seats';
      far.receiveShadow = true;
      const parts = components.map((source) => {
        const m = new T.InstancedMesh(source.geometry, source.material, rows.length);
        m.receiveShadow = true;
        near.add(m);
        return m;
      });
      rows.forEach(([x, y, d], j) => {
        mat.makeRotationY(d > 0 ? Math.PI : 0).setPosition(x, plan.rise, -y);
        far.setMatrixAt(j, mat);
        parts.forEach((m, i) => m.setMatrixAt(j, tmp.multiplyMatrices(mat, components[i].matrix)));
      });
      seating.push({ near, far, x: 20.25 * s, y: start + 6 });
      building.add(near, far);
    }
}
function visibility(layout: StationLayout, u: number, v: number) {
  const inside = Math.abs(u) < 77 && v > 15 && v < 270;
  const upper = inside && v > 77 && v < 223;
  zones.get('South')!.visible = inside && v < 206;
  zones.get('North')!.visible = inside && v > 94;
  zones.get('Waiting')!.visible = upper;
  for (const { near, far, x, y } of seating) {
    near.visible = upper && (u - x) ** 2 + (v - y) ** 2 < 33 ** 2;
    far.visible = upper && !near.visible;
  }
  const treads = inside && (v < 132 || v > 168);
  for (const { mesh } of templates) mesh.visible = treads;
  if (treads) placeTreads(layout, v < 150 ? 1 : -1);
}
export function moveRailway(
  layout: StationLayout,
  dt: number,
  x: number,
  y: number,
  minute: number,
  people: readonly { x: number; y: number }[] = [],
  onSurface = true,
) {
  layout.advance(dt);
  const [u, v] = layout.frame.uv(x, y);
  if (Math.abs(u) < 104 && v > -39 && v < 142) activateDoors(layout, dt, u, v, people, onSurface);
  if (zones.size) visibility(layout, u, v);
  if (Math.abs(u) < 90 && v > 9 && v < 262) railMinute(minute);
}
export function mountRailway(layout: StationLayout, group: T.Group, colliders: number[]) {
  placeRailLighting(layout);
  const base = STATION_Y.plaza;
  const { frame } = layout;
  const building = main.clone();
  for (const zone of ['South', 'North', 'Waiting']) {
    const batch = new T.Group();
    batch.name = zone + ' interior';
    zones.set(zone, batch);
    building.add(batch);
  }
  for (const mesh of [...building.children]) {
    if (mesh.name.startsWith('Bench_')) {
      building.remove(mesh);
      continue;
    }
    const i = mesh.userData.faceIndex;
    const zone = i === undefined ? mesh.name.split('_')[0] : fixtures.signs[i][0];
    if (typeof zone === 'string') zones.get(zone)?.add(mesh);
  }
  seatBanks(building);
  entryDoors(building);
  for (const { mesh } of templates) building.add(mesh);
  visibility(layout, 0, -100);
  building.position.set(frame.ox, base, -frame.oy);
  building.rotation.y = layout.data.a;
  reflectInRail(building);
  group.add(building);
  for (const [x, y, x1, y1, top] of fixtures.walls) colliders.push(...frame.at(x, y), ...frame.at(x1, y1), top + base);
  return building;
}
