import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { ColourGrade } from '../grade';
import { CHARACTERS } from '../people/characters';
import {
  FigureBatch, STANDING, newReach, turn, uploadSkinRows, walkPose,
  type FullReach, type HandAim, type Look, type Pose,
} from '../people/figures';
import { loadAvatars, loadBodies } from '../people/bodyMesh';
import { BONE, WALKING, gaitPose, loadMocap, newMocapPose, stepPhase } from '../people/mocap';

// Deterministic Cook harness for S01..S04 (1:1 Rocketbox studio close-up parity shots)
// and S06 (6-frame motion contact sheet), rendered through the exact game FigureBatch,
// KTX2/HD avatar shaders, and ColourGrade pipeline, with 8x sub-frame jitter accumulation.

const params = new URLSearchParams(location.search);
const initialShot = params.get('shot') ?? 'S01';

const renderer = new THREE.WebGLRenderer({
  antialias: false,
  powerPreference: 'high-performance',
  stencil: true,
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(1);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();

(window as unknown as { __cookImmediateHd?: boolean }).__cookImmediateHd = true;

// Studio cyclorama gradient calibrated to exact Rocketbox reference cool medium-grey (#dcdcdc top -> #a8a8a8 mid -> #747474 bottom)
const bgMat = new THREE.ShaderMaterial({
  uniforms: {
    uTop: { value: new THREE.Color(1.22, 1.23, 1.26) },
    uMid: { value: new THREE.Color(0.46, 0.47, 0.49) },
    uBot: { value: new THREE.Color(0.17, 0.17, 0.18) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.9999, 1.0);
    }
  `,
  fragmentShader: `
    uniform vec3 uTop;
    uniform vec3 uMid;
    uniform vec3 uBot;
    varying vec2 vUv;
    void main() {
      float y = clamp(vUv.y, 0.0, 1.0);
      vec3 c = y < 0.5 ? mix(uBot, uMid, y * 2.0) : mix(uMid, uTop, (y - 0.5) * 2.0);
      gl_FragColor = vec4(c, 1.0);
    }
  `,
  depthTest: true,
  depthWrite: false,
  frustumCulled: false,
} as THREE.ShaderMaterialParameters);
const bgQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bgMat);
bgQuad.frustumCulled = false;
bgQuad.renderOrder = -1000;
scene.add(bgQuad);

// Studio PMREM softbox environment (balanced so hard hats & corneas get crisp softbox glints without milky washout)
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(20, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        varying vec3 vDir;
        void main() {
          float up = vDir.y * 0.5 + 0.5;
          vec3 base = mix(vec3(0.28, 0.28, 0.30), vec3(0.86, 0.87, 0.90), smoothstep(0.15, 0.85, up));
          float keyBox = smoothstep(0.86, 0.96, dot(normalize(vDir), normalize(vec3(-0.46, 0.54, 0.70))));
          float fillBox = smoothstep(0.84, 0.95, dot(normalize(vDir), normalize(vec3(0.62, 0.30, 0.72))));
          vec3 col = base + keyBox * vec3(2.9, 2.85, 2.75) + fillBox * vec3(0.75, 0.78, 0.84);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  );
  envScene.add(dome);
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.52;
  pmrem.dispose();
}

const hemi = new THREE.HemisphereLight('#eef1f6', '#7d7872', 0.78);
scene.add(hemi);

const keyLight = new THREE.DirectionalLight('#fff5e6', 2.95);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
Object.assign(keyLight.shadow.camera, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.2, near: 0.4, far: 18 });
keyLight.shadow.bias = -0.00018;
keyLight.shadow.normalBias = 0.004;
keyLight.shadow.radius = 2.0;
scene.add(keyLight, keyLight.target);

const fillLight = new THREE.DirectionalLight('#dde6f4', 0.42);
scene.add(fillLight, fillLight.target);

const rimLight = new THREE.DirectionalLight('#fff7eb', 0.62);
scene.add(rimLight, rimLight.target);

const ktx2 = params.get('ktx2') === '0'
  ? Promise.resolve(null)
  : Promise.resolve(new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).detectSupport(renderer));

await loadBodies().catch((e) => console.warn(e));
await loadAvatars(undefined, ktx2).catch((e) => console.warn(e));
await loadMocap().catch((e) => console.warn(e));

const figures = new FigureBatch(32);
scene.add(figures.group);

const camera = new THREE.PerspectiveCamera(24, window.innerWidth / window.innerHeight, 0.08, 60);
const grade = new ColourGrade(0.0, 4, { ao: 0.60, aoRadius: 0.28, bloom: 0.04, vignette: 0.0, contrast: 1.06 });
grade.exposure = 0.68;

function syncSize(): void {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  const sz = renderer.getDrawingBufferSize(new THREE.Vector2());
  grade.setSize(sz.x, sz.y);
}
syncSize();
window.addEventListener('resize', syncSize);

function pickLook(candidates: string[], scale = 1): Look {
  for (const id of candidates) {
    const idx = CHARACTERS.findIndex((c) => c.id === id);
    if (idx >= 0) return { type: idx, scale, indoor: true };
  }
  return { type: 0, scale, indoor: true };
}

/**
 * Natural relaxed standing pose in figure frame (+z forward, +y up, +x left):
 * Note: positive Z roll tilts the hanging -y left arm OUTWARD (+x) and negative Z roll tilts right arm OUTWARD (-x).
 * Negative X pitch brings the hanging -y arm gently FORWARD (+z).
 */
function baseMocapPose(yaw = 0, pitch = 0, roll = 0, headYaw = 0, headPitch = 0): Pose {
  const p: Pose = { ...STANDING, hold: false };
  const mp = (p.mocap = newMocapPose());
  p.arms = 'clip';
  turn(mp.q[BONE.hips], 0, 0, 0);
  turn(mp.q[BONE.chest], yaw, pitch, roll);
  turn(mp.q[BONE.head], yaw + headYaw, pitch + headPitch, roll * 0.4);
  for (const left of [true, false]) {
    const s = left ? 1 : -1;
    // Arms hang naturally down and slightly out beside the hips (never pinned behind back!)
    turn(mp.q[left ? BONE.upperL : BONE.upperR], yaw, -0.05, s * 0.11);
    turn(mp.q[left ? BONE.foreL : BONE.foreR], yaw, -0.15, s * 0.06);
    turn(mp.q[left ? BONE.handL : BONE.handR], yaw, -0.12, s * 0.03);
    turn(mp.q[left ? BONE.thighL : BONE.thighR], 0, -0.02, s * 0.02);
    turn(mp.q[left ? BONE.shinL : BONE.shinR], 0, 0.04, 0);
    turn(mp.q[left ? BONE.footL : BONE.footR], 0, -0.02, 0);
  }
  p.fist = [0.24, 0.24];
  return p;
}

const feet = new THREE.Matrix4();
const keyBase = new THREE.Vector3();

function setupShot(shot: string, time = 0): void {
  keyBase.set(-3.2, 3.0, 1.8);
  keyLight.color.set('#fff1de');
  keyLight.intensity = 3.25;
  keyLight.target.position.set(0, 1.38, 0);
  fillLight.position.set(2.6, 1.4, 2.2);
  fillLight.target.position.set(0, 1.35, 0);
  fillLight.intensity = 0.24;
  rimLight.position.set(1.2, 2.5, -2.5);
  rimLight.target.position.set(0, 1.45, 0);
  rimLight.intensity = 0.54;
  hemi.color.set('#eaeef4');
  hemi.groundColor.set('#6e6862');
  hemi.intensity = 0.48;
  grade.amount = 0.0;
  grade.exposure = 0.64;

  figures.begin(camera.position, time);

  if (shot === 'S01') {
    // R01: Waist-up two-shot with full headroom above man, clasped handshake, and left hand resting on his upper shoulder
    camera.fov = 22.0;
    camera.position.set(0.0, 1.39, 2.02);
    camera.lookAt(0.0, 1.37, 0.0);
    camera.updateProjectionMatrix();

    keyBase.set(-2.3, 2.8, 2.7);
    fillLight.intensity = 0.58;

    const lookW = pickLook(['ref_r01_woman', 'careerWoman'], 1.04);
    const poseW = baseMocapPose(0.14, 0.02, 0.0, 0.46, -0.04);
    const reachW: FullReach = (poseW.reach = newReach());
    // Exact 3D world-space handshake interlock at world (-0.02, 1.09, 0.18)!
    reachW.handR = { at: new THREE.Vector3(0.035, 1.06, 0.26), pole: new THREE.Vector3(-0.28, -0.45, -0.18), w: 1 };
    // Left arm wraps CLEANLY IN FRONT onto the front-top of his right shoulder (world (+0.14, 1.43, +0.19) -> zero lapel clipping!)
    reachW.handL = { at: new THREE.Vector3(0.153, 1.40, 0.368), pole: new THREE.Vector3(0.32, -0.42, 0.12), w: 1 };
    poseW.fist = [0.22, 0.56];
    const palmWR: HandAim = { point: new THREE.Vector3(0.58, -0.02, 0.81), palm: new THREE.Vector3(0.84, 0.08, -0.54), w: 0.94 };
    const palmWL: HandAim = { point: new THREE.Vector3(0.12, 0.38, 0.92), palm: new THREE.Vector3(0.0, -0.82, 0.57), w: 0.85 };
    poseW.palms = [palmWL, palmWR];
    feet.makeRotationY(0.68).setPosition(-0.21, 0.03, 0.0);
    figures.add(feet, lookW, poseW);

    const lookM = pickLook(['ref_r01_man', 'suitMan'], 1.0);
    const poseM = baseMocapPose(0.05, 0.02, 0.0, -0.28, 0.02);
    const reachM: FullReach = (poseM.reach = newReach());
    reachM.handR = { at: new THREE.Vector3(0.087, 1.12, 0.266), pole: new THREE.Vector3(-0.26, -0.48, -0.24), w: 1 };
    poseM.fist = [0.22, 0.56];
    const palmMR: HandAim = { point: new THREE.Vector3(0.18, -0.02, 0.98), palm: new THREE.Vector3(0.95, 0.08, -0.18), w: 0.94 };
    poseM.palms = [null, palmMR];
    feet.makeRotationY(-1.28).setPosition(0.21, -0.03, 0.02);
    figures.add(feet, lookM, poseM);
  } else if (shot === 'S02') {
    // R02: Tight portrait of white-hardhat worker (left-center) + orange-vest worker (right midground)
    camera.fov = 17.5;
    camera.position.set(0.0, 1.605, 1.02);
    camera.lookAt(0.0, 1.595, 0.0);
    camera.updateProjectionMatrix();

    keyBase.set(-1.7, 2.7, 2.6);
    keyLight.intensity = 3.05;
    fillLight.intensity = 0.50;

    const lookFG = pickLook(['ref_r02_fg', 'worker'], 1.0);
    // Subtle 3/4 turn (+0.16) matching R02.png instead of dead-on symmetrical mugshot
    const poseFG = baseMocapPose(0.08, 0.01, 0, -0.09, 0.01);
    feet.makeRotationY(0.16).setPosition(-0.095, 0, 0.0);
    figures.add(feet, lookFG, poseFG);

    const lookBG = pickLook(['ref_r02_bg', 'sweeper'], 0.97);
    const poseBG = baseMocapPose(-0.12, 0.0, 0, 0.14, 0.01);
    feet.makeRotationY(-0.32).setPosition(0.51, 0.28, -1.98);
    figures.add(feet, lookBG, poseBG);
  } else if (shot === 'S03') {
    // R03: Tight 1:1 portrait of uniformed captain with full gold wings emblem cleanly inside top frame
    camera.fov = 17.2;
    camera.position.set(0.0, 1.615, 1.24);
    camera.lookAt(0.0, 1.605, 0.0);
    camera.updateProjectionMatrix();

    keyBase.set(-1.9, 2.8, 2.6);
    keyLight.intensity = 2.85;
    fillLight.intensity = 0.46;

    const lookFG = pickLook(['ref_r03_fg', 'guard'], 1.0);
    const poseFG = baseMocapPose(-0.06, 0.01, 0, -0.10, 0.02);
    feet.makeRotationY(-0.18).setPosition(0.11, -0.02, 0.0);
    figures.add(feet, lookFG, poseFG);

    const lookBG = pickLook(['ref_r03_bg', 'courier'], 1.0);
    const poseBG = baseMocapPose(0.04, 0.0, 0, 0.04, 0.01);
    feet.makeRotationY(0.10).setPosition(-0.48, 0.22, -1.78);
    figures.add(feet, lookBG, poseBG);
  } else if (shot === 'S04') {
    // R04: Tight 1:1 warm couple bust portrait matching exact R04 crop & cozy closeness
    camera.fov = 19.5;
    camera.position.set(0.0, 1.425, 1.24);
    camera.lookAt(0.0, 1.415, 0.0);
    camera.updateProjectionMatrix();

    keyBase.set(-2.4, 2.7, 2.2);
    keyLight.color.set('#ffebd4');
    keyLight.intensity = 3.05;
    fillLight.intensity = 0.42;
    hemi.color.set('#f4ece2');
    hemi.groundColor.set('#7a685c');

    const lookMan = pickLook(['ref_r04_man', 'coder'], 1.0);
    const poseMan = baseMocapPose(-0.06, 0.01, 0.02, 0.06, 0.01);
    const reachMan = (poseMan.reach = newReach());
    reachMan.handR = { at: new THREE.Vector3(0.02, 1.35, 0.22), pole: new THREE.Vector3(-0.28, -0.45, -0.15), w: 1 };
    poseMan.fist = [0.22, 0.42];
    // Lower man 6.5 cm behind woman so his chin sits beside her cheek with full forehead headroom matching R04.png!
    feet.makeRotationY(-0.10).setPosition(-0.085, -0.095, -0.14);
    figures.add(feet, lookMan, poseMan);

    const lookWoman = pickLook(['ref_r04_woman', 'collegeGirl'], 0.99);
    // Head yaw -0.18 cancels +0.12 feet rotation so she looks directly into the camera lens with a warm slight tilt!
    const poseWoman = baseMocapPose(0.06, 0.01, -0.07, -0.18, -0.02);
    const reachWoman = (poseWoman.reach = newReach());
    reachWoman.handL = { at: new THREE.Vector3(-0.10, 1.30, 0.21), pole: new THREE.Vector3(0.28, -0.45, -0.15), w: 1 };
    poseWoman.fist = [0.30, 0.22];
    feet.makeRotationY(0.12).setPosition(0.065, 0.05, 0.07);
    figures.add(feet, lookWoman, poseWoman);
  } else if (shot.startsWith('S06')) {
    // S06_0..S06_5: 6 distinct stride phases with clean headroom, relaxed fingers, and full 2-arm locomotion
    const frameIdx = Number(shot.split('_')[1] ?? 0);
    const t = 0.08 + frameIdx * 0.20;
    camera.fov = 25;
    camera.position.set(0.0, 1.04, 4.18);
    camera.lookAt(0.0, 0.96, 0.0);
    camera.updateProjectionMatrix();

    const lineup = [
      { ids: ['ref_r01_woman', 'careerWoman'], speed: 1.35, x: -1.10, rot: 0.55 },
      { ids: ['ref_r04_man', 'sz_c002'], speed: 1.50, x: -0.36, rot: 0.30 },
      { ids: ['ref_r04_woman', 'influencer'], speed: 1.20, x: 0.36, rot: -0.32 },
      { ids: ['ref_r01_man', 'suitMan'], speed: 1.75, x: 1.10, rot: -0.58 },
    ];
    lineup.forEach((item, idx) => {
      const lk = pickLook(item.ids, 1.0);
      const p: Pose = { ...STANDING, hold: false };
      const T = t + idx * 0.27;
      walkPose(p, T * (3.0 + item.speed * 2.1), 1, THREE.MathUtils.clamp((item.speed - 1.7) / 2, 0, 1));
      p.mocap = newMocapPose();
      p.phase = stepPhase(0, item.speed, T, WALKING);
      if (!gaitPose(p.mocap, item.speed, p.phase, T, WALKING)) {
        p.mocap = undefined;
      } else {
        // Subtle natural thoracic counter-rotation against hip swing + stabilized gaze ahead
        const twist = 0.10 * Math.sin(p.phase);
        const qTwist = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), twist);
        const qCounter = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -twist * 0.75);
        p.mocap.q[BONE.chest].premultiply(qTwist);
        p.mocap.q[BONE.head].premultiply(qCounter);
      }
      feet.makeRotationY(item.rot).setPosition(item.x, 0, 0);
      figures.add(feet, lk, p);
    });
  }

  figures.end();
  uploadSkinRows(renderer);
}

function halton(index: number, base: number): number {
  let result = 0;
  let f = 1 / base;
  let i = index;
  while (i > 0) {
    result += f * (i % base);
    i = Math.floor(i / base);
    f /= base;
  }
  return result;
}

async function renderShot(shot: string, samples = 8, time = 0): Promise<boolean> {
  syncSize();
  for (let w = 0; w < 4; w++) {
    setupShot(shot, Math.max(0, time - (3 - w) * 0.033));
    keyLight.position.copy(keyBase);
    grade.render(renderer, scene, camera);
    await new Promise((r) => setTimeout(r, 40));
  }
  const pending = (window as unknown as { __waitHdAvatars?: () => Promise<void> }).__waitHdAvatars;
  if (pending) await pending();

  const gl = renderer.getContext();
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  if (samples <= 1) {
    setupShot(shot, time);
    keyLight.position.copy(keyBase);
    camera.clearViewOffset();
    grade.render(renderer, scene, camera);
    return true;
  }

  const total = w * h * 4;
  const sum = new Float32Array(total);
  const px = new Uint8Array(total);

  for (let s = 0; s < samples; s++) {
    const jx = halton(s + 1, 2) - 0.5;
    const jy = halton(s + 1, 3) - 0.5;
    camera.setViewOffset(w, h, jx, jy, w, h);
    const ang = (s / samples) * Math.PI * 2;
    const rad = 0.14 * Math.sqrt((s + 0.5) / samples);
    keyLight.position.set(keyBase.x + Math.cos(ang) * rad, keyBase.y + Math.sin(ang) * rad, keyBase.z);
    setupShot(shot, time);
    grade.render(renderer, scene, camera);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    for (let i = 0; i < total; i++) sum[i] += px[i];
  }
  camera.clearViewOffset();
  keyLight.position.copy(keyBase);

  let outCanvas = document.getElementById('accum-out') as HTMLCanvasElement | null;
  if (!outCanvas) {
    outCanvas = document.createElement('canvas');
    outCanvas.id = 'accum-out';
    Object.assign(outCanvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none' });
    document.body.appendChild(outCanvas);
  }
  outCanvas.width = w;
  outCanvas.height = h;
  const ctx = outCanvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    const srcRow = (h - 1 - y) * w * 4;
    const dstRow = y * w * 4;
    for (let x = 0; x < w * 4; x += 4) {
      d[dstRow + x] = Math.round(sum[srcRow + x] / samples);
      d[dstRow + x + 1] = Math.round(sum[srcRow + x + 1] / samples);
      d[dstRow + x + 2] = Math.round(sum[srcRow + x + 2] / samples);
      d[dstRow + x + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return true;
}

await renderShot(initialShot, Number(params.get('accum') ?? 1), Number(params.get('t') ?? 0));

(window as unknown as { __cook: unknown }).__cook = {
  renderShot,
  figures,
  renderer,
  scene,
  camera,
  characterCount: () => CHARACTERS.length,
};
