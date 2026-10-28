import * as THREE from 'three';
import { ColourGrade } from '../grade';
import { CHARACTERS } from '../people/characters';
import { FigureBatch, RIDING, STANDING, pedalPose, uploadSkinRows, walkPose, type Look, type Pose } from '../people/figures';
import { BODY } from '../people/body';
import { loadAvatars, loadBodies } from '../people/bodyMesh';
import { ARMS_FOLDED, CARRYING, ON_PHONE, WALKING, gaitPose, loadMocap, mocapClip, newMocapPose, ownStyle, stepPhase, type Gait } from '../people/mocap';

// A row of people under the game's lights, for comparing changes to the figures
// (dev/people.html). ?pose=stand|walk|run|sprint|jump|getup|sit|ride|pedal (sat on a chair, a
// scooter, a shared bike; nothing under them), ?speed=<m/s> for walk and run,
// ?gait=phone|folded|carry, ?t=<s> freezes the clock (same frame before and after a change),
// ?view=front|side|close|face, ?ids=hero,auntie,... Figures move by the motion-captured clips
// (people/mocap.ts) as in the game; ?mocap=0 for the made-up swing instead. ?n=N lines up N
// figures (a crowd, to time with __lineup.bench in the console).

const params = new URLSearchParams(location.search);
const IDS0 = (params.get('ids') ?? 'hero,auntie,officeMan,officeWoman,gymGuy,touristWoman,grandpa,collegeGirl,suitMan,chef').split(',');
const IDS = params.has('n') ? Array.from({ length: Number(params.get('n')) }, (_, i) => IDS0[i % IDS0.length]) : IDS0;
const MOCAP = params.get('mocap') !== '0';
const GAITS: Record<string, Gait> = { phone: ON_PHONE, folded: ARMS_FOLDED, carry: CARRYING };
/** ?set=ual: the Quaternius clips the figures moved by before the CMU ones, to compare. */
const UAL: Gait = { idle: 'Idle_Loop', walk: 'Walk_Loop', faster: ['Jog_Fwd_Loop', 'Sprint_Loop'], calm: 0.5 };
const gait = GAITS[params.get('gait') ?? ''] ?? (params.get('set') === 'ual' ? UAL : WALKING);
/** ?walk=a,b&idle=c,d: each figure in turn walks and stands by its own clips. */
const WALKS = params.get('walk')?.split(','), IDLES = params.get('idle')?.split(',');
const gaitOf = (i: number): Gait => {
  const base = SETS ? (SETS[i % SETS.length] === 'ual' ? UAL : WALKING) : gait;
  return WALKS || IDLES ? ownStyle(base, WALKS?.[i % WALKS.length] ?? base.walk, IDLES?.[i % IDLES.length]) : base;
};
const mode = params.get('pose') ?? 'stand';
const view = params.get('view') ?? 'front';
let frozen = params.has('t') ? Number(params.get('t')) : null;
const GAP = 0.95;

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
document.body.appendChild(renderer.domElement);

// The game's daylight (main.ts) and colour grade.
const scene = new THREE.Scene();
scene.background = new THREE.Color('#c9d6e2');
scene.add(new THREE.HemisphereLight('#c9d6e2', '#8a826f', 2.2));
const sun = new THREE.DirectionalLight('#fff0d6', 2.7);
sun.position.set(-0.55, 0.62, 0.56).normalize().multiplyScalar(40);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 100 });
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.02;
sun.shadow.intensity = 0.6;
sun.shadow.radius = 3;
scene.add(sun, sun.target);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#b9b3a7' }));
ground.receiveShadow = true;
scene.add(ground);

// The continuous bodies (people/bodyMesh.ts) before the figures are made; ?body=0 for the old parts.
if (params.get('body') !== '0') await loadBodies().catch((e) => console.warn(e));
/** ?avatars=0: the painted bodies only, to compare. */
if (params.get('avatars') !== '0') await loadAvatars().catch((e) => console.warn(e));
const figures = new FigureBatch(IDS.length + 4);
scene.add(figures.group);

const looks: Look[] = IDS.map((id) => ({ type: Math.max(0, CHARACTERS.findIndex((c) => c.id === id)), scale: 1 }));
const poses: Pose[] = looks.map(() => ({ ...STANDING }));
const width = (looks.length - 1) * GAP;
if (MOCAP) loadMocap();
const SPEED: Record<string, number> = { stand: 0, walk: 1.3, run: 4.2, sprint: 7.5 };
const speed0 = Number(params.get('speed') ?? SPEED[mode] ?? 0);
/** ?speeds=1.4,4.2,7.5 and ?sets=ual,cmu: each figure in turn at its own speed, by the old clips or the new. */
const SPEEDS = params.get('speeds')?.split(',').map(Number), SETS = params.get('sets')?.split(',');

const camera = new THREE.PerspectiveCamera(30, window.innerWidth / window.innerHeight, 0.1, 200);
// Far enough back that the row fills the width.
const fit = (width / 2 + 0.9) / Math.tan(Math.atan(Math.tan(THREE.MathUtils.degToRad(15)) * camera.aspect));
if (view === 'close') {
  camera.position.set(-width / 2 + GAP, 1.55, 2.6);
  camera.lookAt(-width / 2 + GAP, 1.2, 0);
} else if (view === 'face') {
  // Heads and shoulders, two metres away.
  camera.position.set(0, 1.58, 2.0);
  camera.lookAt(0, 1.5, 0);
} else if (view === 'head') {
  // One head close up (the hair, ISSUES P17), at height ?hy= (m); ?turn= turns the figures (rad).
  const hy = Number(params.get('hy') ?? 1.6);
  camera.position.set(0, hy + 0.06, 0.85);
  camera.lookAt(0, hy, 0);
} else if (view === 'side') {
  camera.position.set(fit * 0.25, 1.4, fit * 0.97);
  camera.lookAt(0, 0.95, 0);
} else {
  camera.position.set(0, 1.15, fit);
  camera.lookAt(0, 0.9, 0);
}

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

const feet = new THREE.Matrix4();
const clock = new THREE.Timer();
function frame(): void {
  draw();
  requestAnimationFrame(frame);
}
function draw(): void {
  clock.update();
  const t = frozen ?? clock.getElapsed();
  figures.begin(camera.position, t);
  looks.forEach((look, i) => {
    const p = poses[i];
    const x = -width / 2 + i * GAP;
    // Walkers turned three-quarters to the camera, each a little out of step with the last.
    const rot = params.has('turn') ? Number(params.get('turn')) : mode === 'stand' || mode === 'getup' ? 0 : -1.0;
    const T = t + i * 0.37;
    const speed = SPEEDS ? SPEEDS[i % SPEEDS.length] : speed0;
    if (speed > 0) walkPose(p, T * (3 + speed * 2.2), Math.min(1, speed / 1.2), THREE.MathUtils.clamp((speed - 1.8) / 2, 0, 1));
    else Object.assign(p, STANDING);
    p.mocap ??= newMocapPose();
    p.arms = gait.kind ? 'clip' : undefined;
    p.phoneAtEar = gait.kind === 'phone';
    let posed = false;
    if (mode === 'jump') posed = !!mocapClip('Jump_Loop')?.sample(T, p.mocap);
    else if (mode === 'getup') {
      const lay = mocapClip('LayToIdle');
      posed = !!lay?.sample((T % (lay.duration + 1.5)) - 0.5, p.mocap);
    } else {
      p.phase = stepPhase(0, speed, T, gaitOf(i));
      posed = gaitPose(p.mocap, speed, p.phase, T + i * 0.83, gaitOf(i));
    }
    if (!MOCAP || !posed) p.mocap = undefined;
    // Sat as in a shop (interiors.ts), on a scooter, or pedalling a bike: the hips at seat height.
    let y = 0;
    if (mode === 'sit') {
      Object.assign(p, STANDING, { legL: -1.5, legR: -1.5, kneeL: 1.5, kneeR: 1.5, armL: -0.35, armR: -0.35, elbowL: -0.9, elbowR: -0.9, mocap: undefined });
      y = 0.45 - BODY.hipY;
    } else if (mode === 'ride') {
      Object.assign(p, RIDING, { mocap: undefined });
      y = 0.62 - BODY.hipY;
    } else if (mode === 'pedal') pedalPose(p, T * 6);
    feet.makeRotationY(rot).setPosition(x, y, 0);
    figures.add(feet, look, p);
  });
  figures.end();
  uploadSkinRows(renderer);
  grade.render(renderer, scene, camera);
}
frame();
/** For scripts/clip-gif.mjs: holds the figures at `t` seconds in and draws them now. */
function at(t: number): void {
  frozen = t;
  draw();
}
/**
 * For the console: the time (ms a frame) to pose and add `n` walking figures, by the made-up swing
 * and by the clips, over `frames` frames (?n= at least `n`).
 */
function bench(n = looks.length, frames = 120): Record<string, number> {
  const out: Record<string, number> = {};
  for (const useClip of [false, true]) {
    const t0 = performance.now();
    for (let f = 0; f < frames; f++) {
      figures.begin(camera.position, f / 30);
      for (let i = 0; i < n; i++) {
        const p = poses[i % poses.length];
        const T = f / 30 + i * 0.37;
        walkPose(p, T * 5.9, 1, 0);
        p.mocap ??= newMocapPose();
        if (!useClip || !gaitPose(p.mocap, 1.3, stepPhase(0, 1.3, T), T)) p.mocap = undefined;
        feet.makeRotationY(-1).setPosition(-width / 2 + (i % looks.length) * GAP, 0, 0);
        figures.add(feet, looks[i % looks.length], p);
      }
      figures.end();
    }
    out[useClip ? 'clip' : 'swing'] = (performance.now() - t0) / frames;
  }
  return out;
}
(window as unknown as { __lineup: unknown }).__lineup = { figures, renderer, scene, camera, bench, at };
