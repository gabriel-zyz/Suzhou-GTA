import * as THREE from 'three';
import {
  BODY, FAR, HAIR_KINDS, HAT_KINDS, HEAD_Y, NEAR, NEAR_ONLY, PROP_FRAME, SHIN, SHOULDER_Y, THIGH,
  elbowGeometry, forearmGeometry, hairGeometry, handGeometry, hatGeometry, headGeometry, kneeGeometry, neckGeometry, propGeometry,
  shinGeometry, shortSleeveGeometry, shoeGeometry, shoulderGeometry, skirtGeometry, soleGeometry, thighGeometry, torsoGeometry,
  upperArmGeometry, wideSleeveGeometry,
  type Detail, type Frame, type PropKind, type ShoeKind,
} from './body';
import { CHARACTERS, HERO, HOLD_PROP, SKIN_FABRIC, TINTED, isMinor, paintAtlases, type Atlas, type Character, type Fabric, type Hold, type Role } from './characters';
import { AnimalBatch } from './animals';
import { BIKE } from '../vehicles/models';

// People in the street-realistic style: every figure is drawn from shared
// body parts, one InstancedMesh per part, so a whole crowd costs a few dozen
// draw calls. Clothes and faces come from texture atlases, a tile per kind of
// person (src/people/characters.ts). Figures near the camera get the detailed
// parts; the rest get coarse ones. Callers describe each figure every frame
// with begin/add/end.

/** Which kind of person (an index into CHARACTERS), and a little variation. */
export interface Look {
  type: number;
  scale: number;
}

/** Joint angles (radians) of one figure this frame. */
export interface Pose {
  legL: number;
  legR: number;
  kneeL: number;
  kneeR: number;
  armL: number;
  armR: number;
  elbowL: number;
  elbowR: number;
  /** Forward lean of the upper body. */
  tilt: number;
  /** Upper body bounce (m). */
  bob: number;
  /** 0 standing .. 1 lying on its back (knocked over). */
  down: number;
  /** Head nod (looking down at a phone). */
  head: number;
  /** Whether the hands may hold what this person carries (not while riding). */
  hold: boolean;
  /** Walk cycle, for things that move with it (a fan, a broom, a dog's legs). */
  phase: number;
  /** How much of a walk this is (0 standing .. 1), for the dog on the lead. */
  gait?: number;
  /** Feet pointed down from flat (rad; toes on a pedal). */
  footL?: number;
  footR?: number;
}

export const STANDING: Pose = { legL: 0, legR: 0, kneeL: 0.02, kneeR: 0.02, armL: 0, armR: 0, elbowL: -0.15, elbowR: -0.15, tilt: 0, bob: 0, down: 0, head: 0, hold: true, phase: 0, gait: 0, footL: 0, footR: 0 };
/** Sitting on a scooter: thighs forward, shins down to the footboard, hands on the bars. */
export const RIDING: Pose = { legL: -1.3, legR: -1.3, kneeL: 1.45, kneeR: 1.45, armL: -1.15, armR: -1.15, elbowL: -0.35, elbowR: -0.35, tilt: 0.18, bob: 0, down: 0, head: 0, hold: false, phase: 0, footL: 0, footR: 0 };

export const HERO_LOOK: Look = { type: CHARACTERS.indexOf(HERO), scale: 1 };

/**
 * A shared bike's saddle, bottom bracket, crank and grips (vehicles/models BIKE), relative to the
 * rider's feet origin on the ground under the middle of the saddle (m: up, forward). The hip joint
 * sits SIT above the saddle's top: the seat of the trousers (the torso reaches 0.1 m below the
 * hips) rests on it.
 */
const SIT = 0.09;
const RIDE = {
  hip: BIKE.saddle[0] + BIKE.saddleTop + SIT,
  bbY: BIKE.bb[0], bbZ: BIKE.bb[1] - BIKE.saddle[1], crank: BIKE.crank,
  gripY: BIKE.grip[0], gripZ: BIKE.grip[1] - BIKE.saddle[1],
};
/** From the ankle to where the ball of the foot presses on a pedal, the foot flat: down (sole and pedal), forward. */
const FOOT_Y = 0.076, FOOT_Z = 0.08;
/** From the wrist to the middle of the hand round a grip. */
const HAND_GRIP = 0.07;

/**
 * Two bones from a joint at the origin to a target (dy up, dz forward) in the joint's frame, as the
 * rig's X rotations (negative swings forward): the root bone's angle and the bend at the middle
 * joint. `knee`: the middle joint points forward and bends back (a knee); otherwise it points back
 * and bends forward (an elbow).
 */
function twoBone(dy: number, dz: number, l1: number, l2: number, knee: boolean): [number, number] {
  const d = THREE.MathUtils.clamp(Math.hypot(dy, dz), Math.abs(l1 - l2) + 1e-3, (l1 + l2) * 0.999);
  const toward = Math.atan2(-dz, -dy);
  const a = Math.acos(THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  const bend = Math.PI - Math.acos(THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
  return knee ? [toward - a, bend] : [toward + a, -bend];
}

/**
 * Riding a shared bike, the feet on the pedals at crank angle `crank` (rad, growing as one pedals;
 * the left pedal forward and level at 0, the right one opposite): sat on the saddle, the hips
 * where it puts them whatever the rider's size; each leg is solved from the hip to the ball of its
 * foot on the pedal, the knee forward, the foot flat or pointed down as far as a shorter rider
 * needs to reach the bottom of the stroke; leaning forward, the arms solved to the grips. `scale`
 * is the figure's size. Matches the cranks the bike draws (Driver.crank, Traffic's crank instances).
 */
export function pedalPose(out: Pose, crank: number, scale = 1): Pose {
  Object.assign(out, RIDING);
  out.tilt = 0.3;
  const hip = RIDE.hip / scale;
  out.bob = hip - BODY.hipY;
  const reach = (THIGH + SHIN) * 0.995;
  for (const left of [true, false]) {
    // Pedalling forward: over the top towards the front, so the angle from forward-and-level falls.
    const a = -crank + (left ? 0 : Math.PI);
    const py = (RIDE.bbY + Math.sin(a) * RIDE.crank) / scale, pz = (RIDE.bbZ + Math.cos(a) * RIDE.crank) / scale;
    let foot = 0, ay = 0, az = 0;
    for (let i = 0; i <= 10; i++) {
      foot = i * 0.1;
      ay = py + FOOT_Y * Math.cos(foot) + FOOT_Z * Math.sin(foot);
      az = pz + FOOT_Y * Math.sin(foot) - FOOT_Z * Math.cos(foot);
      if (Math.hypot(ay - hip, az) <= reach) break;
    }
    const [leg, knee] = twoBone(ay - hip, az, THIGH, SHIN, true);
    if (left) { out.legL = leg; out.kneeL = knee; out.footL = foot; }
    else { out.legR = leg; out.kneeR = knee; out.footR = foot; }
  }
  // Hands on the grips, solved in the frame of the leaning upper body (from the shoulder).
  const gy = RIDE.gripY / scale - hip, gz = RIDE.gripZ / scale;
  const c = Math.cos(out.tilt), s = Math.sin(out.tilt);
  const [arm, elbow] = twoBone(gy * c + gz * s - SHOULDER_Y, -gy * s + gz * c, BODY.upLen, BODY.foLen + HAND_GRIP, false);
  out.armL = out.armR = arm;
  out.elbowL = out.elbowR = elbow;
  out.phase = crank;
  return out;
}

/** Beyond this distance from the camera figures use the coarse parts (m). */
const NEAR_DISTANCE = 38;

// ---------- who is about ----------

const byRole = new Map<Role, { cumulative: number[]; total: number }>();
for (const role of ['walk', 'rider', 'rower'] as Role[]) {
  let total = 0;
  // No minors in the town.
  const cumulative = CHARACTERS.map((ch) => (total += isMinor(ch) ? 0 : ch.roles?.[role] ?? (role === 'walk' && ch !== HERO ? 1 : 0)));
  byRole.set(role, { cumulative, total });
}

/** Someone for the streets (or, by role, on a scooter or rowing a boat), weighted by how common they are. */
export function randomLook(rng: () => number = Math.random, role: Role = 'walk'): Look {
  const { cumulative, total } = byRole.get(role)!;
  const r = rng() * total;
  let type = cumulative.findIndex((c) => c > r);
  if (type < 0) type = cumulative.length - 1;
  return { type, scale: 0.96 + rng() * 0.08 };
}

/** Swinging limbs for a walk or run cycle at `phase`, scaled by `amount` (0..1). */
export function walkPose(out: Pose, phase: number, amount: number, run = 0): Pose {
  const s = Math.sin(phase), c = Math.cos(phase);
  const legs = (0.5 + run * 0.35) * amount, arms = (0.45 + run * 0.4) * amount;
  out.legL = -legs * s;
  out.legR = legs * s;
  out.kneeL = 0.02 + amount * (Math.max(0, c) ** 1.5 * (1 + run * 0.5) + 0.05);
  out.kneeR = 0.02 + amount * (Math.max(0, -c) ** 1.5 * (1 + run * 0.5) + 0.05);
  out.armL = arms * s;
  out.armR = -arms * s;
  out.elbowL = -0.15 - amount * (0.2 + run * 0.9 + 0.25 * Math.max(0, -s));
  out.elbowR = -0.15 - amount * (0.2 + run * 0.9 + 0.25 * Math.max(0, s));
  out.bob = Math.abs(c) * (0.03 + run * 0.03) * amount;
  out.tilt = amount * (0.04 + run * 0.1);
  out.down = 0;
  out.head = 0;
  out.hold = true;
  out.phase = phase;
  out.gait = amount;
  out.footL = out.footR = 0;
  return out;
}

// ---------- materials ----------

/** Tiles of an atlas picked per instance (attribute aTile, the tile's corner in texture space). */
// Lambert, not Standard: matte like the rest of the restyled city (docs/art-style.html), and the
// light and shade are mostly painted into the atlases already.
function atlasMaterial(atlas: Atlas, side: THREE.Side = THREE.FrontSide): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ map: atlas.texture(), side });
  // A couple of texels in from each edge, so neighbouring tiles don't bleed in.
  const tile = new THREE.Vector4(1 / atlas.cols, 1 / atlas.rows, 2 / atlas.canvas.width, 2 / atlas.canvas.height);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTile = { value: tile };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aTile;\nuniform vec4 uTile;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = aTile + uTile.zw + clamp(vMapUv, 0.0, 1.0) * (uTile.xy - 2.0 * uTile.zw);');
  };
  material.customProgramCacheKey = () => 'figure-atlas';
  return material;
}

type MaterialKey = 'torso' | 'face' | 'fabric' | 'fabric2' | 'plain' | 'hair' | 'prop' | 'gloss';

// ---------- one kind of person, ready to draw ----------

interface Paint {
  color: THREE.Color;
  tile: [number, number];
}
interface Rig {
  ch: Character;
  torso: string;
  torsoTile: [number, number];
  faceTile: [number, number];
  /** Sideways scale of the body for build. */
  w: number;
  headK: number;
  headY: number;
  shoulderX: number;
  hipX: number;
  skin: THREE.Color;
  upper: Paint;
  elbow: Paint;
  fore: Paint;
  shortSleeve: Paint | null;
  wideSleeve: Paint | null;
  thigh: { key: string; paint: Paint } | null;
  knee: { key: string; paint: Paint };
  shin: { key: string; paint: Paint };
  skirt: { key: string; paint: Paint } | null;
  /** Shorter steps in long skirts. */
  stride: number;
  shoe: string;
  shoeColor: THREE.Color;
  sole: string | null;
  hair: string | null;
  hairColor: THREE.Color;
  hat: string | null;
  hatColor: THREE.Color;
  props: { kind: PropKind; key: string; frame: Frame; color: THREE.Color; held: boolean }[];
  hold: Hold | null;
}

/** Where a dog walks beside its owner (feet space: to the left and ahead), and where its lead is clipped on. */
const DOG_AT = new THREE.Vector3(0.4, 0, 0.95);
const COLLAR = { shiba: new THREE.Vector3(0, 0.4, 0.22), bichon: new THREE.Vector3(0, 0.27, 0.13) };

const WHITE = new THREE.Color('#ffffff');
const LEASH_RED = new THREE.Color('#b8323a');
const LEASH_BLUE = new THREE.Color('#3d6fb5');
const SOLE = new THREE.Color('#efede6');
const PROP_TINT: Partial<Record<PropKind, string>> = {
  backpack: '#3a3f48', tote: '#d9cdb2', satchel: '#5a3a2a', handbag: '#3a2a22', shopping: '#efeee8', umbrella: '#2b2d33', flag: '#d93a2f', clutch: '#2a1f18', fan: '#d8c08a',
};

function rig(ch: Character, atlases: ReturnType<typeof paintAtlases>, index: number): Rig {
  const color = (c: string) => new THREE.Color(c);
  const off = (atlas: Atlas, i: number) => atlas.offset(i);
  const fabric = (c: string, f?: Fabric): Paint => ({
    color: f && !TINTED.includes(f.k) ? WHITE.clone() : color(c),
    tile: off(atlases.fabric, atlases.fabricTile(f)),
  });
  const skinPaint = (c = ch.skin): Paint => ({ color: color(c), tile: off(atlases.fabric, atlases.fabricTile(SKIN_FABRIC)) });
  const fem = ch.sex === 'f', kid = ch.age === 'kid';
  const w = (ch.build === 'thin' ? 0.9 : ch.build === 'stout' ? 1.12 : ch.build === 'belly' ? 1.05 : 1) * (fem ? 0.95 : 1) * (kid ? 1.04 : 1) * (ch.wide ?? 1);
  const headK = kid ? 1.28 : 1;
  const torso = ch.build === 'belly' ? 'torso_b' : fem ? 'torso_f' : 'torso_m';
  const shoulder = fem ? 0.182 : ch.build === 'belly' ? 0.212 : 0.205, hip = fem ? 0.156 : ch.build === 'belly' ? 0.162 : 0.148;

  const sleeve = fabric(ch.sleeveColor, ch.sleeveFabric);
  const bare = skinPaint();
  let upper = sleeve, fore = sleeve, shortSleeve: Paint | null = null, wideSleeve: Paint | null = null;
  if (ch.sleeve === 'short') { upper = bare; fore = bare; shortSleeve = sleeve; }
  if (ch.sleeve === 'none') { upper = bare; fore = bare; }
  if (ch.sleeve === 'wide') { fore = bare; wideSleeve = sleeve; }
  if (ch.forearm) fore = fabric(ch.forearm.color, ch.forearm.fabric);
  const elbow = ch.sleeve === 'long' || ch.sleeve === 'wide' ? sleeve : bare;

  const cloth = fabric(ch.bottomColor, ch.bottomFabric);
  const leg = ch.legFabric ? fabric(ch.legColor ?? ch.skin, ch.legFabric) : skinPaint(ch.legColor ?? ch.skin);
  let thigh: Rig['thigh'] = { key: 'thigh', paint: cloth };
  let knee = { key: 'knee', paint: cloth }, shin = { key: 'shin', paint: cloth };
  let skirt: Rig['skirt'] = null, stride = 1;
  switch (ch.bottom) {
    case 'wide': thigh = { key: 'thighWide', paint: cloth }; knee = { key: 'kneeWide', paint: cloth }; shin = { key: 'shinWide', paint: cloth }; break;
    case 'shorts': thigh = { key: 'thighWide', paint: cloth }; knee = { key: 'knee', paint: leg }; shin = { key: 'shin', paint: leg }; break;
    case 'skirt': thigh = { key: 'thigh', paint: leg }; knee = { key: 'knee', paint: leg }; shin = { key: 'shin', paint: leg }; skirt = { key: 'skirt_short', paint: cloth }; stride = 0.9; break;
    case 'longskirt': thigh = null; knee = { key: 'knee', paint: leg }; shin = { key: 'shin', paint: leg }; skirt = { key: 'skirt_long', paint: cloth }; stride = 0.55; break;
    case 'pencil': thigh = null; knee = { key: 'knee', paint: leg }; shin = { key: 'shin', paint: leg }; skirt = { key: 'skirt_pencil', paint: cloth }; stride = 0.45; break;
  }

  const kinds = new Set<PropKind>(ch.props ?? []);
  const held = ch.hold ? HOLD_PROP[ch.hold] : null;
  if (held) kinds.add(held);
  return {
    ch,
    torso,
    torsoTile: off(atlases.torso, atlases.torsoTile[index]),
    faceTile: off(atlases.face, atlases.faceTile[index]),
    w,
    headK,
    headY: HEAD_Y + BODY.head * BODY.headScale[1] * (headK - 1),
    shoulderX: shoulder * 0.9 * w,
    hipX: hip * 0.52 * w,
    skin: color(ch.skin),
    upper, elbow, fore, shortSleeve, wideSleeve, thigh, knee, shin, skirt, stride,
    shoe: `shoe_${ch.shoe}`,
    shoeColor: color(ch.shoeColor),
    sole: ch.shoe === 'sneaker' || ch.shoe === 'cloth' ? `sole_${ch.shoe}` : null,
    hair: ch.hair === 'none' ? null : `hair_${ch.hair}`,
    hairColor: color(ch.hairColor),
    hat: ch.hat ? `hat_${ch.hat}` : null,
    hatColor: color(ch.hatColor ?? '#ffffff'),
    props: [...kinds].map((kind) => ({
      kind,
      key: `prop_${kind}`,
      frame: PROP_FRAME[kind],
      color: color(ch.tints?.[kind] ?? PROP_TINT[kind] ?? '#ffffff'),
      held: kind === held,
    })),
    hold: ch.hold ?? null,
  };
}

// ---------- parts ----------

interface Part {
  mesh: THREE.InstancedMesh;
  tile: THREE.InstancedBufferAttribute | null;
  count: number;
}

// Glasses would only blot the face with shadow-map speckle.
const NO_SHADOW = ['hand', 'shoulder', 'elbow', 'knee', 'kneeWide', 'sole_sneaker', 'sole_cloth', 'prop_sunglasses', 'prop_aviators', ...NEAR_ONLY.map((k) => `prop_${k}`)];
const FAR_SHADOW = ['torso_m', 'torso_f', 'torso_b', 'head', 'thigh', 'thighWide', 'shin', 'shinWide', 'skirt_short', 'skirt_long', 'skirt_pencil'];
const SHOES: ShoeKind[] = ['sneaker', 'leather', 'cloth', 'heel', 'sandal', 'boot'];
const PROPS = Object.keys(PROP_FRAME) as PropKind[];

/** Every part: its key, material, how many per figure, and its geometry at a level of detail (null: none at that level). */
function partList(): [string, MaterialKey, number, (d: Detail) => THREE.BufferGeometry | null][] {
  return [
    ['torso_m', 'torso', 1, (d) => torsoGeometry('m', d)],
    ['leash', 'plain', 1, () => new THREE.CylinderGeometry(0.005, 0.005, 1, 4)],
    ['torso_f', 'torso', 1, (d) => torsoGeometry('f', d)],
    ['torso_b', 'torso', 1, (d) => torsoGeometry('b', d)],
    ['head', 'face', 1, headGeometry],
    ['neck', 'plain', 1, neckGeometry],
    ['upper', 'fabric', 2, upperArmGeometry],
    ['fore', 'fabric', 2, forearmGeometry],
    ['sleeveShort', 'fabric', 2, shortSleeveGeometry],
    ['sleeveWide', 'fabric2', 2, wideSleeveGeometry],
    ['shoulder', 'fabric', 2, (d) => (d.fine ? shoulderGeometry(d) : null)],
    ['elbow', 'fabric', 2, (d) => (d.fine ? elbowGeometry(d) : null)],
    ['hand', 'plain', 2, handGeometry],
    ['thigh', 'fabric', 2, (d) => thighGeometry(d, false)],
    ['thighWide', 'fabric', 2, (d) => thighGeometry(d, true)],
    ['knee', 'fabric', 2, (d) => (d.fine ? kneeGeometry(d, false) : null)],
    ['kneeWide', 'fabric', 2, (d) => (d.fine ? kneeGeometry(d, true) : null)],
    ['shin', 'fabric', 2, (d) => shinGeometry(d, false)],
    ['shinWide', 'fabric', 2, (d) => shinGeometry(d, true)],
    ['skirt_short', 'fabric2', 1, (d) => skirtGeometry('short', d)],
    ['skirt_long', 'fabric2', 1, (d) => skirtGeometry('long', d)],
    ['skirt_pencil', 'fabric2', 1, (d) => skirtGeometry('pencil', d)],
    ...SHOES.map((k) => [`shoe_${k}`, 'plain', 2, (d: Detail) => shoeGeometry(k, d)] as [string, MaterialKey, number, (d: Detail) => THREE.BufferGeometry | null]),
    ...(['sneaker', 'cloth'] as ShoeKind[]).map((k) => [`sole_${k}`, 'plain', 2, (d: Detail) => (d.fine ? soleGeometry(k) : null)] as [string, MaterialKey, number, (d: Detail) => THREE.BufferGeometry | null]),
    ...HAIR_KINDS.map((k) => [`hair_${k}`, 'hair', 1, (d: Detail) => hairGeometry(k, d)] as [string, MaterialKey, number, (d: Detail) => THREE.BufferGeometry | null]),
    ...HAT_KINDS.map((k) => [`hat_${k}`, 'prop', 1, (d: Detail) => hatGeometry(k, d)] as [string, MaterialKey, number, (d: Detail) => THREE.BufferGeometry | null]),
    ...PROPS.map((k) => [`prop_${k}`, k === 'aviators' ? 'gloss' : 'prop', 1, (d: Detail) => (d.fine || !NEAR_ONLY.includes(k) ? propGeometry(k, d) : null)] as [string, MaterialKey, number, (d: Detail) => THREE.BufferGeometry | null]),
  ];
}

class PartSet {
  private readonly parts = new Map<string, Part>();

  constructor(readonly detail: Detail, group: THREE.Group, materials: Record<MaterialKey, THREE.Material>, capacity: number) {
    for (const [key, mat, per, build] of partList()) {
      const geometry = build(detail);
      if (!geometry) continue;
      const n = capacity * per;
      const atlas = mat === 'torso' || mat === 'face' || mat === 'fabric' || mat === 'fabric2';
      const tile = atlas ? new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2) : null;
      if (tile) {
        tile.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute('aTile', tile);
      }
      const mesh = new THREE.InstancedMesh(geometry, materials[mat], n);
      mesh.name = `figure-${key}`;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, WHITE);
      mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      // Only the bigger parts cast shadows, and far away only the body.
      mesh.castShadow = !NO_SHADOW.includes(key) && (detail.fine || FAR_SHADOW.includes(key));
      // Figures move every frame; they stay near the player anyway.
      mesh.frustumCulled = false;
      group.add(mesh);
      this.parts.set(key, { mesh, tile, count: 0 });
    }
  }

  get fine(): boolean {
    return this.detail.fine;
  }

  put(key: string, matrix: THREE.Matrix4, color: THREE.Color, tile?: [number, number]): void {
    const p = this.parts.get(key);
    if (!p || p.count >= p.mesh.instanceMatrix.count) return;
    p.mesh.setMatrixAt(p.count, matrix);
    p.mesh.setColorAt(p.count, color);
    if (p.tile && tile) p.tile.setXY(p.count, tile[0], tile[1]);
    p.count++;
  }

  begin(): void {
    for (const p of this.parts.values()) p.count = 0;
  }

  end(): void {
    for (const p of this.parts.values()) {
      p.mesh.count = p.count;
      p.mesh.visible = p.count > 0;
      if (!p.count) continue;
      p.mesh.instanceMatrix.needsUpdate = true;
      if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
      if (p.tile) p.tile.needsUpdate = true;
    }
  }
}

// ---------- the batch ----------

export class FigureBatch {
  readonly group = new THREE.Group();
  /** Cats, pigeons and birds go in here too; dogs are drawn with their owners. */
  readonly animals = new AnimalBatch();
  private readonly near: PartSet;
  private readonly far: PartSet;
  private readonly heroNear: PartSet;
  private readonly heroRig: Rig;
  private readonly rigs: Rig[];
  private readonly eye = new THREE.Vector3();
  private time = 0;
  private count = 0;
  private readonly q: Pose = { ...STANDING };
  private readonly at = new THREE.Vector3();
  private readonly base = new THREE.Matrix4();
  private readonly hips = new THREE.Matrix4();
  private readonly spine = new THREE.Matrix4();
  private readonly head = new THREE.Matrix4();
  private readonly arm = new THREE.Matrix4();
  private readonly elbow = new THREE.Matrix4();
  private readonly wrist = new THREE.Matrix4();
  private readonly lHand = new THREE.Matrix4();
  private readonly rHand = new THREE.Matrix4();
  private readonly leg = new THREE.Matrix4();
  private readonly knee = new THREE.Matrix4();
  private readonly ankle = new THREE.Matrix4();
  private readonly m = new THREE.Matrix4();
  private readonly t = new THREE.Matrix4();
  private readonly r = new THREE.Matrix4();
  private readonly wide = new THREE.Matrix4();
  private readonly dog = new THREE.Matrix4();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(private readonly capacity: number) {
    this.group.name = 'figures';
    this.group.add(this.animals.group);
    const atlases = paintAtlases();
    const shared = {
      plain: new THREE.MeshLambertMaterial(),
      hair: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      prop: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      gloss: new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: '#9a9a9a', side: THREE.DoubleSide }),
    };
    const materials = (a: typeof atlases): Record<MaterialKey, THREE.Material> => ({
      torso: atlasMaterial(a.torso),
      face: atlasMaterial(a.face),
      fabric: atlasMaterial(a.fabric),
      fabric2: atlasMaterial(a.fabric, THREE.DoubleSide),
      ...shared,
    });
    this.near = new PartSet(NEAR, this.group, materials(atlases), capacity);
    this.far = new PartSet(FAR, this.group, materials(atlases), capacity);
    this.rigs = CHARACTERS.map((ch, i) => rig(ch, atlases, i));
    // The player is seen from a couple of metres all game: up close they get atlases of their own
    // at four times the resolution (and the same parts).
    const heroAtlases = paintAtlases([HERO], 4);
    this.heroNear = new PartSet(NEAR, this.group, materials(heroAtlases), 2);
    this.heroRig = rig(HERO, heroAtlases, 0);
  }

  /** Starts a frame: `eye` (the camera) decides who gets the detailed parts. */
  begin(eye?: THREE.Vector3, time = 0): void {
    if (eye) this.eye.copy(eye);
    this.time = time;
    this.count = 0;
    this.near.begin();
    this.far.begin();
    this.heroNear.begin();
    this.animals.begin();
  }

  /** Adds a figure standing on `feet` (a transform at ground level, facing +z). */
  add(feet: THREE.Matrix4, look: Look, pose: Pose): void {
    if (this.count >= this.capacity) return;
    this.count++;
    const close = this.at.setFromMatrixPosition(feet).distanceTo(this.eye) < NEAR_DISTANCE;
    const hero = close && look.type === HERO_LOOK.type;
    const rg = hero ? this.heroRig : this.rigs[look.type] ?? this.rigs[1];
    const set = hero ? this.heroNear : close ? this.near : this.far;
    const q = Object.assign(this.q, pose);
    q.footL = pose.footL ?? 0;
    q.footR = pose.footR ?? 0;
    const holding = pose.hold && pose.down === 0;
    if (holding && rg.stride < 1) {
      q.legL *= rg.stride;
      q.legR *= rg.stride;
      q.kneeL *= rg.stride;
      q.kneeR *= rg.stride;
    }
    // Arms: how far out from the body (outward positive) and turned in about their length.
    let outL = 0, outR = 0, twistL = 0, twistR = 0;
    if (holding && rg.hold) [outL, outR, twistL, twistR] = this.holdPose(rg.hold, q);
    // Whole-body sway (a drunk), and a twist and lean of the upper body (a drunk, or dancing on a scooter).
    let roll = 0, yaw = 0, lean = 0, turn = 0;
    const seed = look.scale * 977;
    if (holding && rg.ch.gait === 'drunk') {
      const t = this.time;
      roll = Math.sin(t * 1.7 + seed) * 0.12;
      yaw = Math.sin(t * 0.9 + seed * 1.3) * 0.25;
      lean = Math.sin(t * 2.3 + seed) * 0.1;
      q.head += 0.12 + Math.sin(t * 1.1 + seed) * 0.12;
      q.armL += Math.sin(t * 2.6 + seed) * 0.4;
      outL += 0.2 + Math.sin(t * 2 + seed) * 0.15;
    }
    if (rg.ch.dance && !pose.hold && pose.down === 0) {
      // Both hands off the handlebars.
      const t = this.time + seed;
      q.armL = -2.5 + 0.55 * Math.sin(t * 5);
      q.armR = -2.5 + 0.55 * Math.sin(t * 5 + Math.PI);
      q.elbowL = -0.45 - 0.35 * Math.sin(t * 5);
      q.elbowR = -0.45 + 0.35 * Math.sin(t * 5);
      outL = 0.35 + 0.2 * Math.sin(t * 2.5);
      outR = 0.35 - 0.2 * Math.sin(t * 2.5);
      turn = 0.35 * Math.sin(t * 2.5);
      lean = 0.12 * Math.sin(t * 5);
      q.head = 0.18 * Math.sin(t * 10);
    }
    const { base, hips, spine, head, arm, elbow, wrist, leg, knee, ankle, m, t, r } = this;
    const s = look.scale * rg.ch.scale, w = rg.w;
    const widen = this.wide.makeScale(w, 1, w);

    base.copy(feet);
    // Walking backwards for exercise: facing the other way.
    if (rg.ch.gait === 'backward' && q.down === 0) base.multiply(r.makeRotationY(Math.PI));
    if (yaw) base.multiply(r.makeRotationY(yaw));
    if (roll) base.multiply(r.makeRotationZ(roll));
    base.multiply(t.makeScale(s, s, s));
    if (q.down > 0) {
      // Tip over backwards about the heels.
      base.multiply(t.makeTranslation(0, 0.14 * q.down, -0.1 * q.down)).multiply(r.makeRotationX(-q.down * Math.PI * 0.5));
    }
    hips.copy(base).multiply(t.makeTranslation(0, BODY.hipY + q.bob, 0));
    spine.copy(hips).multiply(r.makeRotationX(q.tilt));
    if (lean) spine.multiply(r.makeRotationZ(lean));
    if (turn) spine.multiply(r.makeRotationY(turn));
    set.put(rg.torso, m.copy(spine).multiply(widen), WHITE, rg.torsoTile);
    set.put('neck', m.copy(spine).multiply(widen), rg.skin);
    head.copy(spine).multiply(t.makeTranslation(0, rg.headY, 0.008)).multiply(r.makeRotationX(q.head)).multiply(t.makeScale(rg.headK, rg.headK, rg.headK));
    set.put('head', head, WHITE, rg.faceTile);
    if (rg.hair) set.put(rg.hair, head, rg.hairColor);
    if (rg.hat) set.put(rg.hat, head, rg.hatColor);

    for (const side of [1, -1]) {
      const left = side > 0;
      arm.copy(spine)
        .multiply(t.makeTranslation(side * rg.shoulderX, SHOULDER_Y, 0))
        .multiply(r.makeRotationZ(side * (0.07 + (left ? outL : outR))))
        .multiply(t.makeRotationX(left ? q.armL : q.armR));
      const twist = left ? twistL : twistR;
      if (twist) arm.multiply(r.makeRotationY(twist));
      m.copy(arm).multiply(widen);
      set.put('upper', m, rg.upper.color, rg.upper.tile);
      if (rg.shortSleeve) set.put('sleeveShort', m, rg.shortSleeve.color, rg.shortSleeve.tile);
      const top = rg.shortSleeve ?? rg.upper;
      if (set.fine) set.put('shoulder', m, top.color, top.tile);
      elbow.copy(arm).multiply(t.makeTranslation(0, -BODY.upLen, 0)).multiply(r.makeRotationX(left ? q.elbowL : q.elbowR));
      m.copy(elbow).multiply(widen);
      if (set.fine) set.put('elbow', m, rg.elbow.color, rg.elbow.tile);
      set.put('fore', m, rg.fore.color, rg.fore.tile);
      if (rg.wideSleeve) set.put('sleeveWide', m, rg.wideSleeve.color, rg.wideSleeve.tile);
      wrist.copy(elbow).multiply(t.makeTranslation(0, -BODY.foLen, 0));
      set.put('hand', m.copy(wrist).multiply(widen), rg.skin);
      (left ? this.lHand : this.rHand).copy(wrist);
    }

    const flat = q.down > 0 ? 0 : pose.hold ? 0.7 : 1;
    for (const side of [1, -1]) {
      const left = side > 0;
      const kneeAngle = left ? q.kneeL : q.kneeR, legAngle = left ? q.legL : q.legR;
      leg.copy(hips).multiply(t.makeTranslation(side * rg.hipX, 0, 0)).multiply(r.makeRotationX(legAngle));
      if (rg.thigh) set.put(rg.thigh.key, m.copy(leg).multiply(widen), rg.thigh.paint.color, rg.thigh.paint.tile);
      knee.copy(leg).multiply(t.makeTranslation(0, -THIGH, 0)).multiply(r.makeRotationX(kneeAngle));
      m.copy(knee).multiply(widen);
      if (set.fine) set.put(rg.knee.key, m, rg.knee.paint.color, rg.knee.paint.tile);
      set.put(rg.shin.key, m, rg.shin.paint.color, rg.shin.paint.tile);
      ankle.copy(knee).multiply(t.makeTranslation(0, -SHIN, 0)).multiply(r.makeRotationX(-(legAngle + kneeAngle) * flat + ((left ? q.footL : q.footR) ?? 0)));
      set.put(rg.shoe, ankle, rg.shoeColor);
      if (rg.sole && set.fine) set.put(rg.sole, ankle, SOLE);
    }
    if (rg.skirt) set.put(rg.skirt.key, m.copy(hips).multiply(widen), rg.skirt.paint.color, rg.skirt.paint.tile);

    for (const p of rg.props) {
      if (p.held && !holding) continue;
      let frame: THREE.Matrix4;
      switch (p.frame) {
        case 'rHand': frame = this.rHand; break;
        case 'lHand': frame = this.lHand; break;
        case 'head': frame = head; break;
        case 'hips':
          // A broom swept from side to side.
          frame = m.copy(hips).multiply(r.makeRotationY(Math.sin(this.time * 2.4) * 0.35));
          break;
        default: frame = spine;
      }
      set.put(p.key, frame, p.color);
    }

    if (rg.ch.dog && pose.hold) {
      // The dog trots alongside, or sits when its owner stops; the lead runs from the left hand to its collar.
      const gait = pose.gait ?? 0;
      this.dog.copy(feet).multiply(t.makeTranslation(DOG_AT.x, DOG_AT.y, DOG_AT.z));
      this.animals.quad(rg.ch.dog, this.dog, pose.phase * 1.3, Math.min(1, gait * 1.2), gait > 0.15 || q.down > 0 ? 'walk' : 'sit', 1);
      if (holding) {
        this.a.set(0, -0.09, 0).applyMatrix4(this.lHand);
        this.b.copy(COLLAR[rg.ch.dog]).applyMatrix4(this.dog);
        const d = this.b.sub(this.a);
        const len = d.length();
        this.quat.setFromUnitVectors(this.up, d.divideScalar(len || 1));
        m.compose(this.a.addScaledVector(d, len / 2), this.quat, this.b.set(1, len, 1));
        set.put('leash', m, rg.ch.dog === 'shiba' ? LEASH_RED : LEASH_BLUE);
      }
    }
  }

  /** Arm angles for what the hands are doing; returns [outL, outR, twistL, twistR]. */
  private holdPose(hold: Hold, q: Pose): [number, number, number, number] {
    const t = this.time;
    switch (hold) {
      case 'phone': q.armR = -0.3; q.elbowR = -1.35; q.head = 0.32; return [0, -0.23, 0, 0];
      case 'selfie': q.armR = -2.05; q.elbowR = -0.2; q.head = -0.08; return [0, 0.5, 0, 0];
      // Fanning the face.
      case 'fan': q.armR = -0.55; q.elbowR = -1.9 + 0.3 * Math.sin(t * 7); return [0, -0.2, 0, 0];
      case 'umbrella': q.armR = -0.42; q.elbowR = -1.3; return [0, -0.35, 0, 0];
      case 'basket': case 'flowers': q.armL *= 0.3; q.elbowL = -0.25; return [0.17, 0, 0, 0];
      case 'briefcase': case 'handbag': case 'shopping': q.armR *= 0.45; q.elbowR = -0.08; return [0, 0.05, 0, 0];
      // The order swings at the side, the arm held a little out so it clears the running legs.
      case 'takeout': q.armR *= 0.4; q.elbowR = -0.3; return [0, 0.16, 0, 0];
      case 'clutch': q.armR = 0.08; q.elbowR = -1.0; return [0, -0.05, 0, 0];
      case 'cane': q.armR = -0.22 + q.armR * 0.2; q.elbowR = -0.3; return [0, 0.05, 0, 0];
      case 'coffee': case 'tea': case 'tanghulu': q.armR = -0.2; q.elbowR = -1.3; return [0, -0.02, 0, 0];
      case 'broom':
        q.armR = -0.55; q.elbowR = -0.6; q.armL = -0.45; q.elbowL = -0.9;
        return [-0.12, -0.05, 0, 0];
      case 'parcel': q.armL = q.armR = -0.55; q.elbowL = q.elbowR = -1.05; return [-0.04, -0.04, 0, 0];
      case 'rod': q.armR = -0.35; q.elbowR = -1.1; return [0, -0.05, 0, 0];
      case 'foldfan': q.armR = -0.12; q.elbowR = -0.8; return [0, -0.02, 0, 0];
      case 'flag': q.armR = -2.75; q.elbowR = -0.15; return [0, -0.1, 0, 0];
      case 'birdcage': q.armR = -0.25; q.elbowR = -0.5; return [0, 0.04, 0, 0];
      case 'ball': q.armL = 0; q.elbowL = -1.2; return [0.12, 0, 0, 0];
      case 'behind': q.armL = q.armR = 0.42; q.elbowL = q.elbowR = -1.35; return [-0.12, -0.12, -1.5, 1.5];
      case 'beer': q.armR *= 0.6; q.elbowR = -0.25; return [0, 0.08, 0, 0];
      case 'melon': q.armL = q.armR = -0.45; q.elbowL = q.elbowR = -1.25; return [-0.02, -0.02, 0, 0];
      case 'leash': q.armL = -0.3; q.elbowL = -0.55; return [0.12, 0, 0, 0];
      case 'clap': {
        q.armL = q.armR = -0.6;
        q.elbowL = q.elbowR = -1.25;
        const o = -0.17 + 0.11 * Math.sin(t * 5);
        return [o, o, 0, 0];
      }
    }
  }

  end(): void {
    this.near.end();
    this.far.end();
    this.heroNear.end();
    this.animals.end();
  }
}
