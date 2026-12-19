import * as THREE from 'three';
import type { Terrain } from '../world/terrain';

// 车底接触暗影（ISSUES B271 复修，评审第 2 条）：阴天、雨天、夜里没有太阳影子，车像浮在路面上。现实里车底和轮胎
// 着地处在漫射天光下总是很暗（天光被车身挡住），所以每辆车贴地铺一块柔和的暗斑：车身投影大小、中间最深、边缘渐淡，
// 四个轮胎着地处再深一点。晴天有太阳影子时淡一些。?rcarao=0 关（回旧样），?rcaraok= 改浓度（默认 0.65）。

const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
export const CAR_AO_ON = params.get('rcarao') !== '0';
/** 阴天、雨天、夜里的浓度；晴天白天乘 SUN_SHARE。 */
const STRENGTH = params.has('rcaraok') ? Number(params.get('rcaraok')) : 0.65;
const SUN_SHARE = 0.6;
const MAX = 160;
/** 只铺镜头这么远以内的车（m）。 */
const REACH = 90;


export class CarShadows {
  readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly strength = { value: STRENGTH };
  private n = 0;
  private readonly eye = new THREE.Vector3();
  /** fleet.bodies / traffic.bodies 的回调。 */
  readonly put = (x: number, y: number, z: number, heading: number, hw: number, hl: number) => this.add(x, y, z, heading, hw, hl);

  constructor(scene: THREE.Scene, private readonly terrain: Terrain) {
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      uniforms: { uK: this.strength },
      vertexShader: `varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
      // (A rounded rectangle 1.25 times the body's footprint fading out past its edge, darkest under the middle; the
      // four tyres' patches a little darker still: x across, y along, the quad's half sizes are hw*1.25, hl*1.15.)
      fragmentShader: `varying vec2 vUv; uniform float uK;
      void main() {
        vec2 a = abs(vUv);
        vec2 q = max(a - vec2(0.55, 0.65), 0.0) / vec2(0.45, 0.35);
        float body = 1.0 - smoothstep(0.0, 1.0, length(q));
        float core = 1.0 - smoothstep(0.2, 0.9, max(a.x * 1.15, a.y));
        vec2 t = (a - vec2(0.72, 0.62)) / vec2(0.14, 0.14);
        float tyre = exp(-dot(t, t));
        float k = clamp(body * (0.5 + 0.5 * core) + 0.35 * tyre, 0.0, 1.0);
        gl_FragColor = vec4(0.0, 0.0, 0.0, uK * k);
      }`,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), material, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = -1;
    this.mesh.name = 'car-shadows';
    this.mesh.visible = CAR_AO_ON;
    scene.add(this.mesh);
  }

  /** 每帧开头调；`sun` 0–1：晴天白天有太阳影子的份额（阴、雨、夜为 0）。 */
  begin(sun: number, eye: THREE.Vector3): void {
    this.n = 0;
    this.eye.copy(eye);
    this.strength.value = STRENGTH * (1 - (1 - SUN_SHARE) * THREE.MathUtils.clamp(sun, 0, 1));
  }

  /** 加一辆车：地图坐标 x、y，路面高 z，朝向（场景的 heading：前方 (sin h, -cos h)），半宽、半长；离镜头太远的跳过。 */
  add(x: number, y: number, z: number, heading: number, hw: number, hl: number): void {
    if (!CAR_AO_ON || this.n >= MAX) return;
    if (Math.abs(x - this.eye.x) > REACH || Math.abs(-y - this.eye.z) > REACH) return;
    // (Local z along the body: world forward is (sin h, 0, cos h) for map forward (sin h, -cos h).)
    this.q.setFromAxisAngle(this.up, heading);
    // (On the surface as drawn there: the road ribbons stand 7–13 cm up, surfaceLevels.ts.)
    this.p.set(x, this.terrain.heightAt(x, y, z) + 0.02, -y);
    this.s.set(hw * 1.25, 1, hl * 1.15);
    this.m.compose(this.p, this.q, this.s);
    this.mesh.setMatrixAt(this.n++, this.m);
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
