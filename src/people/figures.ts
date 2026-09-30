import * as THREE from 'three';

// Low-poly people in the player's style (src/player/player.ts), drawn as a
// handful of InstancedMeshes, one per body part, so a whole crowd costs six
// draw calls. Callers describe each figure every frame with begin/add/end.

/** Clothes, skin and hair of one figure. */
export interface Look {
  shirt: THREE.Color;
  pants: THREE.Color;
  skin: THREE.Color;
  hair: THREE.Color;
  longHair: boolean;
  scale: number;
}

/** Joint angles (radians) of one figure this frame. */
export interface Pose {
  legL: number;
  legR: number;
  armL: number;
  armR: number;
  /** Forward lean of the upper body. */
  tilt: number;
  /** Upper body bounce (m). */
  bob: number;
  /** 0 standing .. 1 lying on its back (knocked over). */
  down: number;
}

export const STANDING: Pose = { legL: 0, legR: 0, armL: 0, armR: 0, tilt: 0, bob: 0, down: 0 };
/** Sitting on a scooter, as Player.mount poses the player. */
export const RIDING: Pose = { legL: -1.05, legR: -1.05, armL: -1.15, armR: -1.15, tilt: 0.18, bob: 0, down: 0 };

const SHIRTS = ['#2f6f64', '#b23a3a', '#f2efe8', '#2d4d7c', '#e0b33c', '#6c4f8a', '#3b3d42', '#d9778b', '#7aa0c4', '#8a9a5b', '#c96a2b', '#e8e2d0'];
const PANTS = ['#34425e', '#22252b', '#5a5f66', '#3d3326', '#7d7466', '#1f3350', '#b9ae98'];
const SKINS = ['#e2b894', '#d8a982', '#edc6a4', '#c99673', '#f0cfb2'];
const HAIRS = ['#1c1a19', '#1c1a19', '#2a211c', '#3b2c22', '#6b5a4a', '#8c8c8c', '#d6d4d0'];

const pick = <T>(list: T[], r: number) => list[Math.floor(r * list.length) % list.length];

export function randomLook(rng: () => number = Math.random): Look {
  const c = (s: string) => new THREE.Color(s);
  return {
    shirt: c(pick(SHIRTS, rng())),
    pants: c(pick(PANTS, rng())),
    skin: c(pick(SKINS, rng())),
    hair: c(pick(HAIRS, rng())),
    longHair: rng() < 0.4,
    scale: 0.9 + rng() * 0.16,
  };
}

interface Part {
  mesh: THREE.InstancedMesh;
  count: number;
}

export class FigureBatch {
  readonly group = new THREE.Group();
  private readonly torso: Part;
  private readonly head: Part;
  private readonly hair: Part;
  private readonly longHair: Part;
  private readonly legs: Part;
  private readonly arms: Part;
  private readonly body = new THREE.Matrix4();
  private readonly base = new THREE.Matrix4();
  private readonly m = new THREE.Matrix4();
  private readonly t = new THREE.Matrix4();
  private readonly r = new THREE.Matrix4();

  constructor(private readonly capacity: number) {
    this.group.name = 'figures';
    const material = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    const part = (geometry: THREE.BufferGeometry, n: number): Part => {
      const mesh = new THREE.InstancedMesh(geometry, material, n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, new THREE.Color());
      mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.castShadow = true;
      // Figures move every frame; they stay near the player anyway.
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return { mesh, count: 0 };
    };
    // Pivots at the origin: limbs hang from the hip/shoulder joint.
    this.torso = part(new THREE.BoxGeometry(0.46, 0.62, 0.26), capacity);
    this.head = part(new THREE.SphereGeometry(0.13, 10, 7), capacity);
    this.hair = part(new THREE.SphereGeometry(0.138, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2), capacity);
    this.longHair = part(new THREE.BoxGeometry(0.25, 0.32, 0.07).translate(0, -0.16, -0.1), capacity);
    this.legs = part(new THREE.BoxGeometry(0.17, 0.9, 0.19).translate(0, -0.45, 0), capacity * 2);
    this.arms = part(new THREE.BoxGeometry(0.13, 0.62, 0.14).translate(0, -0.31, 0), capacity * 2);
  }

  begin(): void {
    for (const p of [this.torso, this.head, this.hair, this.longHair, this.legs, this.arms]) p.count = 0;
  }

  private put(p: Part, matrix: THREE.Matrix4, color: THREE.Color): void {
    if (p.count >= p.mesh.instanceMatrix.count) return;
    p.mesh.setMatrixAt(p.count, matrix);
    p.mesh.setColorAt(p.count, color);
    p.count++;
  }

  /** Adds a figure standing on `feet` (a transform at ground level, facing +z). */
  add(feet: THREE.Matrix4, look: Look, pose: Pose): void {
    if (this.torso.count >= this.capacity) return;
    const { base, body, m, t, r } = this;
    base.copy(feet).multiply(t.makeScale(look.scale, look.scale, look.scale));
    if (pose.down > 0) {
      // Tip over backwards about the heels.
      base.multiply(t.makeTranslation(0, 0.14 * pose.down, -0.1 * pose.down)).multiply(r.makeRotationX(-pose.down * Math.PI * 0.5));
    }
    body.copy(base).multiply(t.makeTranslation(0, pose.bob, 0)).multiply(r.makeRotationX(pose.tilt));
    this.put(this.torso, m.copy(body).multiply(t.makeTranslation(0, 1.23, 0)), look.shirt);
    this.put(this.head, m.copy(body).multiply(t.makeTranslation(0, 1.73, 0)), look.skin);
    this.put(this.hair, m.copy(body).multiply(t.makeTranslation(0, 1.745, 0)), look.hair);
    if (look.longHair) this.put(this.longHair, m.copy(body).multiply(t.makeTranslation(0, 1.78, 0)), look.hair);
    this.put(this.arms, m.copy(body).multiply(t.makeTranslation(-0.31, 1.52, 0)).multiply(r.makeRotationX(pose.armL)), look.shirt);
    this.put(this.arms, m.copy(body).multiply(t.makeTranslation(0.31, 1.52, 0)).multiply(r.makeRotationX(pose.armR)), look.shirt);
    this.put(this.legs, m.copy(base).multiply(t.makeTranslation(-0.11, 0.93, 0)).multiply(r.makeRotationX(pose.legL)), look.pants);
    this.put(this.legs, m.copy(base).multiply(t.makeTranslation(0.11, 0.93, 0)).multiply(r.makeRotationX(pose.legR)), look.pants);
  }

  end(): void {
    for (const p of [this.torso, this.head, this.hair, this.longHair, this.legs, this.arms]) {
      p.mesh.count = p.count;
      p.mesh.instanceMatrix.needsUpdate = true;
      if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
    }
  }
}

/** Swinging limbs for a walk or run cycle at `phase`, scaled by `amount` (0..1). */
export function walkPose(out: Pose, phase: number, amount: number, run = 0): Pose {
  const swing = Math.sin(phase) * (0.55 + run * 0.35) * amount;
  out.legL = swing;
  out.legR = -swing;
  out.armL = -swing * 0.8;
  out.armR = swing * 0.8;
  out.bob = Math.abs(Math.cos(phase)) * (0.03 + run * 0.03) * amount;
  out.tilt = amount * (0.04 + run * 0.1);
  out.down = 0;
  return out;
}
