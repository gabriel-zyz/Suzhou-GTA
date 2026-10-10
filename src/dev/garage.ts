import * as THREE from 'three';
import { ColourGrade } from '../grade';
import { BODY_COLORS, VEHICLE_TIME, VehicleType, WHEELS, riddenBikeGeometry, vehicleGeometry, vehicleGlassMaterial, vehicleMaterial, wheelGeometry } from '../vehicles/models';
import { setNight } from '../world/night';
import { CHARACTERS } from '../people/characters';
import { DRIVING, DRIVING_CAB, FigureBatch, RIDING, type Look, type Pose } from '../people/figures';
import { BODY } from '../people/body';
import { loadAvatars, loadBodies } from '../people/bodyMesh';
import { bodyMatrix, newSway, swayStep, wheelMatrix, type Sway } from '../vehicles/suspension';
import { CARS, carGeometry, carLayout } from '../vehicles/cars';
import { Headlights } from '../vehicles/headlights';
import { WAITING } from '../vehicles/traffic';

// Vehicles under the game's lights, for checking their wheels and springs (dev/vehicles.html).
// They stay where they are while the road runs under them: ?drive=brake (speed up, cruise, brake
// hard, stop), turn (round a bend one way and the other), kerb (over a 12 cm step and off it).
// ?ids=car,bus,ebike,bike, ?t=<s> freezes the clock, ?view=side|front|close.

const params = new URLSearchParams(location.search);
const NAMES: Record<string, VehicleType> = { car: VehicleType.Car, bus: VehicleType.Bus, ebike: VehicleType.Ebike, bike: VehicleType.Bike };
const ids = (params.get('ids') ?? 'car,ebike,bike').split(',').filter((k) => k in NAMES);
const drive = params.get('drive') ?? 'brake';
const view = params.get('view') ?? 'side';
const frozen = params.has('t') ? Number(params.get('t')) : null;

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
document.body.appendChild(renderer.domElement);

// The game's daylight (main.ts) and colour grade, as dev/people.html has them.
const scene = new THREE.Scene();
scene.background = new THREE.Color('#c9d6e2');
scene.add(new THREE.HemisphereLight('#c9d6e2', '#8a826f', 2.2));
const sun = new THREE.DirectionalLight('#fff0d6', 2.7);
sun.position.set(-0.55, 0.62, 0.56).normalize().multiplyScalar(40);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 100 });
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.02;
sun.shadow.intensity = 0.6;
scene.add(sun, sun.target);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#77736c' }));
ground.receiveShadow = true;
scene.add(ground);

// In a row along x, noses along +x, the camera on their right.
const LENGTH: Record<VehicleType, number> = { [VehicleType.Car]: 4.6, [VehicleType.Bus]: 12.4, [VehicleType.Ebike]: 1.8, [VehicleType.Bike]: 1.8 };
const GAP = 1.2;
const total = ids.reduce((s, k) => s + LENGTH[NAMES[k]], 0) + GAP * (ids.length - 1);

interface Car {
  type: VehicleType;
  root: THREE.Group;
  body: THREE.Mesh;
  wheels: THREE.Mesh[];
  sway: Sway;
}
let x0 = -total / 2;
const cars: Car[] = ids.map((k) => {
  const type = NAMES[k];
  const material = vehicleMaterial(BODY_COLORS[type][type === VehicleType.Car ? 6 : 0]);
  const root = new THREE.Group();
  root.position.x = x0 + LENGTH[type] / 2;
  root.rotation.y = Math.PI / 2;
  x0 += LENGTH[type] + GAP;
  const body = new THREE.Mesh(type === VehicleType.Bike ? riddenBikeGeometry(false) : vehicleGeometry(type, false), material);
  body.matrixAutoUpdate = false;
  body.castShadow = true;
  root.add(body);
  const wheels = WHEELS[type].map(() => {
    const w = new THREE.Mesh(wheelGeometry(type), material);
    w.matrixAutoUpdate = false;
    w.castShadow = true;
    root.add(w);
    return w;
  });
  scene.add(root);
  return { type, root, body, wheels, sway: newSway() };
});

// ?cars=sedan,suv,… (or all): the kinds of car standing still in a row, the camera at ?cam=x,y,z
// looking at ?at=x,y,z; &solid=1 the parked version (glass you can't see through).
const showroom = params.get('cars');
/** &driver=<character id> (or 1): someone behind the wheel of each car. */
const drivers: { root: THREE.Group; seat: THREE.Vector3; look: Look; pose: Pose; ride: boolean }[] = [];
/** After dark (&night=1), the pools of light the cars' headlamps throw on the ground. */
const pools: { root: THREE.Group; nose: number; width: number }[] = [];
const headlights = new Headlights();
scene.add(headlights.mesh);
let figures: FigureBatch | null = null;
if (showroom && params.get('driver')) {
  await loadBodies().catch((e) => console.warn(e));
  await loadAvatars().catch((e) => console.warn(e));
  figures = new FigureBatch(16);
  scene.add(figures.group);
}
if (showroom) {
  const models = (showroom === 'all' ? CARS.map((c) => c.id) : showroom.split(',')).map((id) => CARS.findIndex((c) => c.id === id)).filter((i) => i >= 0);
  const glassMat = vehicleGlassMaterial();
  // &lamps=x,y,z,w as vehicleMaterial's Lamps; &night=1 after dark.
  const lamps = new THREE.Vector4(...((params.get('lamps') ?? '0.5,0,0,-1').split(',').map(Number) as [number, number, number, number]));
  if (params.get('night') === '1') {
    setNight(1);
    scene.background = new THREE.Color('#0d1420');
    scene.children.forEach((o) => { if (o instanceof THREE.HemisphereLight) o.intensity = 0.25; if (o instanceof THREE.DirectionalLight) o.intensity = 0.15; });
  }
  // &rows=n: in n rows, front to back.
  const rows = Math.max(1, Number(params.get('rows') ?? 1)), perRow = Math.ceil(models.length / rows);
  models.forEach((model, n) => {
    const def = CARS[model], g = carGeometry(model), lay = carLayout(model);
    const root = new THREE.Group();
    const col = n % perRow, row = Math.floor(n / perRow);
    root.position.set((col - (perRow - 1) / 2) * 2.9, 0, -row * 7.5);
    // Each its own plate number, its plates as built.
    const own = lamps.clone();
    if (own.w < -0.5) own.w = n * 4 + 2;
    const material = vehicleMaterial(new THREE.Color(def.colors[Number(params.get('color') ?? 0) % def.colors.length]), { lamps: own });
    const body = new THREE.Mesh(params.get('solid') === '1' ? g.solid : g.body, material);
    body.castShadow = true;
    root.add(body);
    if (params.get('solid') !== '1') root.add(new THREE.Mesh(g.glass, glassMat));
    for (const [x, z] of lay.spots) {
      const w = new THREE.Mesh(wheelGeometry(VehicleType.Car), material);
      w.scale.setScalar(lay.wr / 0.33);
      w.position.set(x, lay.wr, z);
      root.add(w);
    }
    scene.add(root);
    if (lamps.x > 0.75) pools.push({ root, nose: lay.hl, width: lay.hw / 0.9 });
    if (figures) {
      const id = params.get('driver')!;
      const type = Math.max(0, CHARACTERS.findIndex((c) => c.id === (id === '1' ? 'officeMan' : id)));
      // &pose=waiting: sat waiting in a parked car.
      drivers.push({ root, seat: lay.seat, look: { type, scale: 1 }, pose: lay.ride ? RIDING : def.cab ? DRIVING_CAB : params.get('pose') === 'waiting' ? WAITING : DRIVING, ride: lay.ride });
    }
  });
  for (const c of cars) c.root.visible = false;
}

const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 300);
const grade = new ColourGrade(0.75);
const resize = (): void => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  const fit = (total / 2 + 1.5) / Math.tan(Math.atan(Math.tan(THREE.MathUtils.degToRad(15)) * camera.aspect));
  if (view === 'front') camera.position.set(total / 2 + 9, 1.4, 2.5);
  else if (view === 'close') camera.position.set(cars[0].root.position.x - 1, 1.0, 4.2);
  else camera.position.set(0, 2.2, fit);
  camera.lookAt(view === 'close' ? cars[0].root.position.x : 0, 0.7, 0);
  const cam = params.get('cam')?.split(',').map(Number), at = params.get('at')?.split(',').map(Number);
  if (cam?.length === 3) camera.position.set(cam[0], cam[1], cam[2]);
  if (cam?.length === 3) camera.lookAt(at?.length === 3 ? new THREE.Vector3(at[0], at[1], at[2]) : new THREE.Vector3(0, 0.8, 0));
  camera.updateProjectionMatrix();
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  grade.setSize(size.x, size.y);
};
resize();
window.addEventListener('resize', resize);

/** What the vehicles do at time t: speed (m/s), heading (rad), and the height of the road under them (m). */
function course(t: number, type: VehicleType): [number, number, number] {
  const top = type === VehicleType.Bike ? 5 : type === VehicleType.Ebike ? 9 : 12;
  const cycle = 9, c = t % cycle;
  if (drive === 'turn') {
    // Round to the left at 0.6 rad/s, straight, round to the right, straight.
    return [top * 0.7, 0.6 * Math.min(c, 2.5) - 0.6 * THREE.MathUtils.clamp(c - 4.5, 0, 2.5), 0];
  }
  if (drive === 'kerb') {
    return [4, 0, c > 2 && c < 6 ? 0.12 : 0];
  }
  // Away hard, cruise, brake hard, wait.
  const v = c < 3 ? top * (c / 3) : c < 5 ? top : c < 6.5 ? top * (1 - (c - 5) / 1.5) : 0;
  return [v, 0, 0];
}

const m = new THREE.Matrix4();
const clock = new THREE.Timer();
let done = 0;
let frozenAt: number | null = null;
function frame(): void {
  clock.update();
  const t = frozenAt ?? frozen ?? clock.getElapsed();
  // The springs run on in 1/60 s steps up to now (with the clock frozen, from the start up to then).
  for (; done + 1 / 60 <= t; done += 1 / 60) {
    for (const c of cars) {
      const [v, h, g] = course(done, c.type);
      swayStep(c.sway, c.type, 1 / 60, v, h, g);
    }
  }
  for (const c of cars) {
    c.root.position.y = course(t, c.type)[2];
    c.body.matrix.copy(bodyMatrix(m, c.sway, c.type));
    c.wheels.forEach((w, i) => w.matrix.copy(wheelMatrix(m, c.sway, WHEELS[c.type][i])));
  }
  VEHICLE_TIME.value = t;
  headlights.begin(camera.position);
  for (const p of pools) {
    p.root.updateMatrixWorld();
    headlights.add(p.root.matrixWorld, p.nose, p.width);
  }
  headlights.end();
  if (figures) {
    figures.begin(camera.position, t);
    for (const d of drivers) {
      d.root.updateMatrixWorld();
      m.makeTranslation(d.seat.x, d.seat.y - (d.ride ? 0 : BODY.hipY), d.seat.z).premultiply(d.root.matrixWorld);
      figures.add(m, d.look, d.pose);
    }
    figures.end();
  }
  grade.render(renderer, scene, camera);
  requestAnimationFrame(frame);
}
frame();
// For capturing frames (scratch scripts): jump to time t, the springs run up to it from the start.
(window as unknown as { __garage: unknown }).__garage = {
  at(t: number): void {
    for (const c of cars) c.sway = newSway();
    done = 0;
    frozenAt = t;
  },
};
