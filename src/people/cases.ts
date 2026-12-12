import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { newLimb, type Pose } from './figures';

function shell(w: number, h: number, d: number, r: number, x: number, y: number, z: number) {
  return new RoundedBoxGeometry(w, h, d, 2, r).translate(x, y, z);
}
const back = 0.152;
const shellParts = [
  shell(0.382, 0.562, 0.255, 0.052, 0, 0.355, 0),
  ...[-2, -1, 0, 1, 2].map((i) => shell(0.032, 0.45, 0.268, 0.014, i * 0.063, 0.354, 0)),
];
const details = [],
  bright = [];
for (const k of [-1, 1]) {
  details.push(new T.CylinderGeometry(0.046, 0.046, 0.063, 16).rotateZ(Math.PI / 2).translate(k * 0.137, 0.046, -0.081));
  details.push(shell(0.059, 0.073, 0.098, 0.011, k * 0.137, 0.106, -0.081));
  details.push(shell(0.035, 0.089, 0.04, 0.01, k * 0.094, 0.623, 0.031));
  bright.push(new T.CylinderGeometry(0.012, 0.012, 0.304, 10).translate(k * 0.094, 0.757, 0.031));
  bright.push(new T.CylinderGeometry(0.014, 0.014, 0.116, 10).translate(k * 0.094, 0.691, 0.031));
}
details.push(shell(0.226, 0.032, 0.039, 0.016, 0, 0.911, 0.031));
details.push(shell(0.383, 0.547, 0.013, 0.007, 0, 0.355, 0));
details.push(shell(0.124, 0.038, 0.047, 0.015, 0, 0.648, -0.036));
bright.push(shell(0.062, 0.037, 0.021, 0.008, 0, 0.521, -0.138));
const geometry = [shellParts, details, bright].map((parts) =>
  mergeGeometries(parts.map((shape) => (shape.index ? shape.toNonIndexed() : shape))),
);
const palette = [0x8392a3, 0xc4b0a0, 0x952e3c, 0x40525d, 0xa68773, 0xb2b7b6, 0x26345c, 0x314542, 0x382d32];

/** A rolling case is anchored on the actual wheel axle. Its telescopic
 * handle supplies the hand target, including during yaw and scale changes. */
export class RollerBags {
  readonly group = new T.Group();
  private parts: T.InstancedMesh[];
  private base = new T.Matrix4();
  private tilt = new T.Matrix4();
  private offset = new T.Matrix4();
  private limb = newLimb();
  private reach = { handR: this.limb };
  private tint = new T.Color();
  constructor(n: number) {
    const mats = [
      new T.MeshStandardMaterial({ metalness: 0.29, roughness: 0.35 }),
      new T.MeshStandardMaterial({ color: 0x25272b, roughness: 0.53 }),
      new T.MeshStandardMaterial({ color: 0xb8b6b4, roughness: 0.22, metalness: 0.73 }),
    ];
    this.parts = geometry.map((g, i) => {
      const mesh = new T.InstancedMesh(g, mats[i], n);
      mesh.count = 0;
      if (i === 0) mesh.setColorAt(0, this.tint);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      this.group.add(mesh);
      return mesh;
    });
    this.limb.w = 1;
    this.limb.pole.set(-0.65, 0.21, -1);
    this.group.name = '拖行李箱';
  }
  begin() {
    for (const p of this.parts) p.count = 0;
    this.group.visible = false;
  }
  carry(feet: T.Matrix4, scale: number, pose: Pose, ordinal: number, pace: number) {
    const i = this.parts[0].count;
    if (!pose.mocap || i >= this.parts[0].instanceMatrix.count) return;
    const angle = T.MathUtils.smoothstep(pace, 0, 1.13) * 0.345;
    const d = -back - (0.44 * Math.sin(angle)) / Math.sin(0.345);
    const x = -0.366;
    this.tilt
      .makeRotationX(angle)
      .setPosition(x, 0.046, d)
      .multiply(this.offset.makeTranslation(0, -0.046, 0.081));
    this.limb.at.set(0, 0.911, 0.031).applyMatrix4(this.tilt);
    pose.reach = this.reach;
    pose.fist = [0.13, 0.76];
    this.base
      .copy(feet)
      .multiply(this.offset.makeScale(scale, scale, scale))
      .multiply(this.tilt);
    for (const p of this.parts) p.setMatrixAt(p.count++, this.base);
    this.parts[0].setColorAt(i, this.tint.setHex(palette[ordinal % palette.length]));
  }
  end() {
    this.group.visible = this.parts[0].count > 0;
    if (!this.group.visible) return;
    for (const p of this.parts) p.instanceMatrix.needsUpdate = true;
    this.parts[0].instanceColor!.needsUpdate = true;
  }
}
