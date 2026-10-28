import * as THREE from 'three';
import { ColourGrade } from '../grade';
import { CHARACTERS } from '../people/characters';
import { DRIVING, FOOT_LEAN, FigureBatch, HERO_LOOK, newFooting, pedalPose, ridePose, uploadSkinRows, type Look, type Pose } from '../people/figures';
import { loadAvatars, loadBodies } from '../people/bodyMesh';
import { loadMocap } from '../people/mocap';
import { Ragdoll, Ragdolls } from '../people/ragdoll';
import { carIn, carOut, cycleLift, cycleOff, cycleOn, liftSpot, standing, startSpot, type CycleKind, type Move } from '../people/boarding';
import { BIKE, BODY_COLORS, LIE_ROLL, VehicleType, bikeCranksGeometry, bikeStandGeometry, lieLift, ownBikeGeometry, placeStand, vehicleGeometry, vehicleGlassMaterial, vehicleMaterial, wheelGeometry, wheelSpots } from '../vehicles/models';
import { CARS, carGeometry, carLayout } from '../vehicles/cars';
import { newWreck, holdDoor } from '../vehicles/wreck';
import { Shuffle, footwork } from '../vehicles/drive';
import type { Vehicle } from '../vehicles/fleet';

// Getting in and out of vehicles, pulling people out, pedalling and shuffling a bike back
// (dev/boarding.html, ISSUES P29 P30), under the game's lights, for checking the moves frame by frame.
// ?act=car-in|car-out|car-jack|bike-on|bike-off|bike-jack|ebike-on|ebike-off|ebike-jack|trike-on|
//      trike-off|bike-lift|ebike-lift|pedal|reverse; &side=-1 the passenger's side (lift: lying over to its right); &model=<car id>; &t=<s> holds that
// moment; &view=side|front|back|top|close|far (or &cam=x,y,z&at=x,y,z); &slow=<k> plays it slower.

const params = new URLSearchParams(location.search);
const act = params.get('act') ?? 'car-in';
const side = Number(params.get('side') ?? 1);
const modelId = params.get('model') ?? (act.startsWith('trike') ? 'express' : 'sedan');
const model = Math.max(0, CARS.findIndex((c) => c.id === modelId));
const slow = Number(params.get('slow') ?? 1);
let frozen = params.has('t') ? Number(params.get('t')) : null;

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#c9d6e2');
scene.add(new THREE.HemisphereLight('#c9d6e2', '#8a826f', 2.2));
const sun = new THREE.DirectionalLight('#fff0d6', 2.7);
sun.position.set(-0.55, 0.62, 0.56).normalize().multiplyScalar(40);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 100 });
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.02;
sun.shadow.intensity = 0.6;
scene.add(sun, sun.target);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#8d8a83' }));
ground.receiveShadow = true;
scene.add(ground);

await loadBodies().catch((e) => console.warn(e));
await loadAvatars().catch((e) => console.warn(e));
await loadMocap().catch((e) => console.warn(e));
const figures = new FigureBatch(8);
scene.add(figures.group);

// The vehicle, standing at the origin facing +z (scene), as the game draws a taken one.
const kind: 'car' | CycleKind = act.startsWith('bike') || act === 'pedal' || act === 'reverse' ? 'bike' : act.startsWith('ebike') ? 'ebike' : act.startsWith('trike') ? 'trike' : 'car';
const type = kind === 'bike' ? VehicleType.Bike : kind === 'ebike' ? VehicleType.Ebike : VehicleType.Car;
const v = { type, model: kind === 'car' || kind === 'trike' ? model : 0, green: false, color: BODY_COLORS[type][kind === 'car' ? 6 : 2], x: 0, y: 0, z: 0, heading: 0 } as Vehicle;
v.wreck = newWreck(v);
v.lamps = new THREE.Vector4(0, 0, 0, 0);
const material = vehicleMaterial(v.color, { lamps: v.lamps, wreck: v.wreck });
// &ghost=1: the vehicle see-through, to look at the body inside it.
if (params.get('ghost') === '1') Object.assign(material, { transparent: true, opacity: 0.3, depthWrite: false });
const object = new THREE.Mesh(type === VehicleType.Bike ? ownBikeGeometry() : type === VehicleType.Car ? carGeometry(v.model).body : vehicleGeometry(type, false), material);
object.castShadow = true;
object.rotation.order = 'YXZ';
v.object = object;
if (type === VehicleType.Car && carGeometry(v.model).glass.getAttribute('position').count) {
  const glass = new THREE.Mesh(carGeometry(v.model).glass, vehicleGlassMaterial({ wreck: v.wreck }));
  glass.renderOrder = 1;
  object.add(glass);
}
for (const w of wheelSpots(type, v.model)) {
  const wheel = new THREE.Mesh(wheelGeometry(type), material);
  wheel.position.set(w.x, w.y, w.z);
  if (type === VehicleType.Car) wheel.scale.setScalar(carLayout(v.model).wr / 0.33);
  wheel.castShadow = true;
  object.add(wheel);
}
const cranks = type === VehicleType.Bike ? new THREE.Mesh(bikeCranksGeometry(), material) : null;
if (cranks) {
  cranks.position.set(0, BIKE.bb[0], BIKE.bb[1]);
  cranks.castShadow = true;
  object.add(cranks);
}
// The kickstand: down as it stood, up as it's ridden (ISSUES V20).
const stand = type === VehicleType.Bike ? new THREE.Mesh(bikeStandGeometry(), material) : null;
if (stand) {
  stand.castShadow = true;
  object.add(stand);
}
/** Where the kickstand starts: up on a bike being got off or ridden or fallen, down on one stood parked. */
const stand0 = act.endsWith('-off') || act.endsWith('-jack') || act.endsWith('-lift') || act === 'pedal' || act === 'reverse' ? 1 : 0;
scene.add(object);

const hero: Look = HERO_LOOK;
const victimLook: Look = { type: Math.max(0, CHARACTERS.findIndex((c) => c.id === (params.get('victim') ?? (kind === 'ebike' ? 'riderY' : 'officeMan')))), scale: 1 };
const victimScale = Ragdoll.scaleOf(victimLook);
const stopped = (): ReturnType<typeof newFooting> => ({ ...newFooting(), down: 1, roll: FOOT_LEAN });
const trikeSeat = kind === 'trike' ? carLayout(v.model).seat : undefined;

/** The move, rebuilt from where it starts (so it can be replayed). */
function build(): Move | null {
  if (act === 'pedal' || act === 'reverse') return null;
  const s = 1;
  if (kind === 'car') {
    const start = startSpot('car', v.model, side);
    const from = standing(start.x, start.z, start.yaw);
    if (act === 'car-out') return carOut(v.model, side, s);
    if (act === 'car-jack') return carIn(v.model, 1, from, s, undefined, { pose: DRIVING, scale: victimScale });
    return carIn(v.model, side, from, s);
  }
  const start = startSpot(kind, v.model, 1, trikeSeat);
  const from = standing(start.x, start.z, start.yaw);
  const foot = kind === 'trike' ? null : stopped();
  if (act.endsWith('-off')) return cycleOff(kind, s, foot, trikeSeat);
  if (act.endsWith('-lift') && kind !== 'trike') {
    // Lying on its side, picked up (ISSUES P32): from a step short of where it's lifted from.
    const lie = side < 0 ? LIE_ROLL : -LIE_ROLL, spot = liftSpot(kind, lie);
    return cycleLift(kind, { ...standing(spot.x + Math.sign(spot.x) * 0.25, spot.z - 0.3, spot.yaw), tip: lie }, s, foot, lie);
  }
  if (act.endsWith('-jack')) {
    const pose = { ...DRIVING };
    pose.mocap = undefined;
    if (kind === 'bike') pedalPose(pose, BIKE.ready, victimScale, stopped());
    else ridePose(pose, victimScale, kind === 'trike' ? undefined : stopped());
    return cycleOn(kind, { ...from, tip: kind === 'trike' ? 0 : FOOT_LEAN }, s, foot, trikeSeat, { pose, scale: victimScale });
  }
  return cycleOn(kind, from, s, foot, trikeSeat);
}
const move = build();

// The victim thrown down: a ragdoll on flat ground.
const ragdolls = new Ragdolls(4);
let rag: Ragdoll | null = null;
const ragWorld = { ground: () => 0, solid: () => {}, bodies: [] };

const camera = new THREE.PerspectiveCamera(32, window.innerWidth / window.innerHeight, 0.05, 200);
const view = params.get('view') ?? 'side';
const focus = new THREE.Vector3(kind === 'car' ? side * 0.9 : 0.25, 0.8, kind === 'car' ? -0.2 : -0.1);
const placeCamera = (): void => {
  const at = params.get('at')?.split(',').map(Number), cam = params.get('cam')?.split(',').map(Number);
  if (cam?.length === 3) {
    camera.position.set(cam[0], cam[1], cam[2]);
    camera.lookAt(at?.length === 3 ? new THREE.Vector3(at[0], at[1], at[2]) : focus);
    return;
  }
  const d = kind === 'car' ? 6.5 : 4.2;
  const s = kind === 'car' ? side : 1;
  if (view === 'front') camera.position.set(focus.x + s * 1.2, 1.3, focus.z + d);
  else if (view === 'back') camera.position.set(focus.x + s * 0.8, 1.4, focus.z - d);
  else if (view === 'top') camera.position.set(focus.x + s * 2.5, 5, focus.z - 1);
  else if (view === 'close') camera.position.set(focus.x + s * 2.4, 1.2, focus.z + 0.3);
  else if (view === 'far') camera.position.set(focus.x + s * 9, 3, focus.z + 4);
  else camera.position.set(focus.x + s * d, 1.25, focus.z + 0.6);
  camera.lookAt(focus);
};
placeCamera();

const grade = new ColourGrade(0.75);
const resize = (): void => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  grade.setSize(size.x, size.y);
};
resize();
window.addEventListener('resize', resize);

const pose: Pose = { ...DRIVING };
const victimPose: Pose = { ...DRIVING };
const root = new THREE.Vector3();
const at = { door: 0, tip: 0 };
const m = new THREE.Matrix4(), level = new THREE.Matrix4();
const LEAD = 0.5, TAIL = 1.8;
// Pedalling and shuffling back: a little ride of their own.
const footing = newFooting();
const shuffle = new Shuffle();
let simT = 0, speed = 0, crank = 0;

/** Draws the moment `t` s in (pedal/reverse: simulated from the start up to t, 1/60 s steps). */
function draw(t: number): void {
  figures.begin(camera.position, t);
  level.identity();
  if (move) {
    const mt = THREE.MathUtils.clamp(t, 0, move.duration);
    move.pose(mt, pose, root, at);
    if (type === VehicleType.Car && move.door) holdDoor(v, move.door, at.door);
    object.rotation.z = at.tip;
    object.position.y = lieLift(at.tip);
    if (stand) placeStand(stand, move.stand ? stand0 + (move.stand.to - stand0) * THREE.MathUtils.smoothstep(mt, move.stand.t0, move.stand.t1) : stand0);
    m.copy(level).multiply(new THREE.Matrix4().makeTranslation(root.x, 0, root.z));
    figures.add(m, hero, pose, 0);
    if (move.victim) {
      if (mt < move.victim.letGo) {
        rag = null;
        move.victimAt(mt, victimPose);
        figures.add(level, victimLook, victimPose, 0);
      } else {
        if (!rag) {
          // Let go: limp, going as the move flings them.
          move.victimAt(move.victim.letGo, victimPose);
          ragdolls.clear();
          rag = ragdolls.spawn(victimLook, true);
          const f = move.victim.fling;
          rag.start(new THREE.Vector3(0, 0, 0), 0, victimPose.mocap, f.x, f.y, f.z);
          ragdolls.update(0, ragWorld, () => {});
          for (let k = 0; k < Math.round((mt - move.victim.letGo) * 60); k++) ragdolls.update(1 / 60, ragWorld, () => {});
          (draw as unknown as { last: number }).last = mt;
        } else {
          const last = (draw as unknown as { last: number }).last ?? mt;
          for (let k = 0; k < Math.round((mt - last) * 60); k++) ragdolls.update(1 / 60, ragWorld, () => {});
          (draw as unknown as { last: number }).last = mt;
        }
        figures.add(rag.matrix(m), victimLook, rag.pose, rag.floor);
      }
    }
  } else {
    // Pedal: away from a stop and on; reverse: shuffled back a push at a time with S held.
    if (t < simT) { simT = 0; speed = 0; crank = BIKE.ready; Object.assign(footing, stopped()); shuffle.stop(); }
    for (; simT + 1 / 60 <= t; simT += 1 / 60) {
      const dt = 1 / 60;
      if (act === 'pedal') {
        const go = simT % 6 < 3.5;
        speed = go ? Math.min(4.5, speed + 1.6 * dt) : Math.max(0, speed - 3 * dt);
        if (go) crank += (speed * dt / (2 * Math.PI * BIKE.wheel)) * BIKE.gear * Math.PI * 2;
        footwork(footing, dt, !go && speed < 0.45, false);
        if (footing.down > 0.5) crank += Math.atan2(Math.sin(BIKE.ready - crank), Math.cos(BIKE.ready - crank)) * Math.min(1, dt * 4);
      } else {
        speed = shuffle.step(dt, speed, footing);
        footwork(footing, dt, true, true);
      }
    }
    object.rotation.z = footing.roll;
    if (cranks) cranks.rotation.x = crank;
    if (stand) placeStand(stand, stand0);
    object.updateMatrixWorld();
    m.copy(object.matrixWorld).multiply(new THREE.Matrix4().makeTranslation(0, 0, BIKE.saddle[1]));
    pedalPose(pose, crank, 1, footing);
    figures.add(m, hero, pose);
  }
  figures.end();
  uploadSkinRows(renderer);
  grade.render(renderer, scene, camera);
}

const clock = new THREE.Timer();
function frame(): void {
  clock.update();
  const span = (move?.duration ?? 6) + LEAD + TAIL;
  const t = frozen ?? ((clock.getElapsed() / slow) % span) - LEAD;
  draw(t);
  requestAnimationFrame(frame);
}
frame();

/** For scripts/clip-gif.mjs: holds the moment `t` s in (counting from LEAD s before the move, or from &t0=) and draws it. */
const T0 = params.has('t0') ? Number(params.get('t0')) : -LEAD;
(window as unknown as { __lineup: unknown }).__lineup = {
  at(t: number): void {
    frozen = t + T0;
    draw(frozen);
  },
  move,
  get duration() { return (move?.duration ?? 6) + LEAD + TAIL; },
};
