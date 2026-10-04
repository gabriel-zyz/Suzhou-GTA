import * as THREE from 'three';
import { TREE_STRIDE, TreeKind, type WorldData } from './types';

/** Trees are grouped into tiles this big: one InstancedMesh per kind per tile, so frustum culling skips distant ones. */
const TREE_TILE = 220;
const SMALL_TILE = 160;

/** Concatenates non-indexed geometries that share position/normal/color attributes. */
function mergeGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const arrays = parts.map((p) => p.getAttribute(name).array as Float32Array);
    const out = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
    let offset = 0;
    for (const a of arrays) { out.set(a, offset); offset += a.length; }
    merged.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  merged.computeBoundingSphere();
  return merged;
}

function colored(geometry: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  const c = new THREE.Color(color);
  const colors = new Float32Array(g.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Deterministic random numbers for the shapes. */
function rng(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** A leafy blob: an icosahedron with its vertices pushed in and out a little, so canopies aren't perfect balls. */
function blob(r: number, x: number, y: number, z: number, sy: number, color: string, rnd: () => number, detail = 0): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const k = 0.85 + rnd() * 0.3;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * sy, p.getZ(i) * k);
  }
  g.translate(x, y, z);
  return colored(g, color);
}

/** A branch from (x0, y0, z0) to (x1, y1, z1). */
function limb(r0: number, r1: number, from: THREE.Vector3, to: THREE.Vector3, color: string): THREE.BufferGeometry {
  const d = to.clone().sub(from);
  const g = new THREE.CylinderGeometry(r1, r0, d.length(), 5, 1, true);
  g.translate(0, d.length() / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  g.translate(from.x, from.y, from.z);
  return colored(g, color);
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Lime wash (刷白) round the foot of a street tree's trunk, up to about 1.3 m. */
const WHITEWASH = '#e9e7df';
function whitewash(r0: number, r1: number, height = 1.3): THREE.BufferGeometry {
  return limb(r0 + 0.015, r1 + 0.015, V(0, 0, 0), V(0, height, 0), WHITEWASH);
}

/** 香樟: a short trunk under a broad, dense, dark evergreen crown. */
function camphor(painted = false): THREE.BufferGeometry {
  const rnd = rng(11);
  const greens = ['#3e5e2c', '#4a6b33', '#456630', '#52743a'];
  return mergeGeometries([
    ...(painted ? [whitewash(0.22, 0.18)] : []),
    limb(0.22, 0.15, V(0, 0, 0), V(0, 2.4, 0), '#4d4033'),
    limb(0.12, 0.08, V(0, 2.1, 0), V(1.0, 3.4, 0.3), '#4d4033'),
    limb(0.12, 0.08, V(0, 2.2, 0), V(-0.9, 3.5, -0.4), '#4d4033'),
    blob(2.0, 0, 4.4, 0, 0.75, greens[0], rnd),
    blob(1.5, 1.4, 3.9, 0.5, 0.8, greens[1], rnd),
    blob(1.5, -1.3, 4.0, -0.6, 0.8, greens[2], rnd),
    blob(1.3, 0.2, 3.8, -1.5, 0.8, greens[3], rnd),
    blob(1.3, -0.3, 4.0, 1.5, 0.8, greens[1], rnd),
  ]);
}

/** 悬铃木 (plane tree): a tall pale mottled trunk forking into a high, wide crown, as over 十全街. */
function plane(painted = false): THREE.BufferGeometry {
  const rnd = rng(23);
  const bark = '#9d9480', fork = '#8a826e';
  const greens = ['#5f7d3a', '#6a8841', '#587436', '#728f47'];
  const parts = [
    ...(painted ? [whitewash(0.26, 0.24, 1.4)] : []),
    limb(0.26, 0.2, V(0, 0, 0), V(0, 3.4, 0), bark),
    limb(0.17, 0.1, V(0, 3.2, 0), V(1.6, 5.6, 0.4), fork),
    limb(0.17, 0.1, V(0, 3.2, 0), V(-1.5, 5.7, -0.5), fork),
    limb(0.14, 0.08, V(0, 3.3, 0), V(0.3, 6.0, -1.6), fork),
  ];
  parts.push(
    blob(2.2, 0, 6.6, 0, 0.6, greens[0], rnd),
    blob(1.8, 1.9, 6.0, 0.6, 0.65, greens[1], rnd),
    blob(1.8, -1.8, 6.1, -0.5, 0.65, greens[2], rnd),
    blob(1.6, 0.4, 6.2, -1.9, 0.65, greens[3], rnd),
    blob(1.6, -0.4, 6.0, 1.9, 0.65, greens[1], rnd),
  );
  return mergeGeometries(parts);
}

/**
 * Weeping willow (垂柳) for the canal banks: a short leaning trunk, a low
 * rounded head, and from it a fringe of long, pale strands hanging almost to
 * the ground, a little apart so the light gets between them.
 */
function willow(): THREE.BufferGeometry {
  const rnd = rng(23);
  const bark = '#5a4a3a', greens = ['#8aa845', '#7f9f3f', '#95b250', '#76963a'];
  const parts = [
    limb(0.2, 0.13, V(0, 0, 0), V(0.35, 2.6, 0), bark),
    limb(0.11, 0.06, V(0.35, 2.5, 0), V(1.1, 3.7, 0.3), bark),
    limb(0.11, 0.06, V(0.35, 2.5, 0), V(-0.4, 3.8, -0.4), bark),
    blob(1.5, 0.3, 4.1, 0, 0.42, greens[0], rnd),
  ];
  // The hanging strands: open skirts round the head, pleated in and out and ragged at the hem.
  for (const [rTop, rBot, len, y, color] of [[1.45, 2.1, 3.1, 4.25, greens[1]], [1.0, 1.55, 2.5, 4.4, greens[3]]] as const) {
    const n = 14;
    const g = new THREE.CylinderGeometry(rTop, rBot, len, n, 2, true);
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const vy = pos.getY(i);
      if (vy > len / 2 - 0.01) continue;
      const ang = Math.atan2(pos.getZ(i), pos.getX(i));
      const k = Math.round(((ang + Math.PI) / (Math.PI * 2)) * n) % 2 ? 0.82 : 1.08;
      const lower = vy < -len / 2 + 0.01;
      pos.setX(i, pos.getX(i) * k);
      pos.setZ(i, pos.getZ(i) * k);
      // Ragged by angle, so the two copies of the seam's vertices agree.
      if (lower) pos.setY(i, vy + (Math.sin(ang * 5 + 1.3) * 0.5 + Math.sin(ang * 11) * 0.3 + 0.2) * 0.8);
    }
    g.translate(0.3, y - len / 2, 0);
    parts.push(colored(g, color));
  }
  return mergeGeometries(parts);
}

/** 桂花 (osmanthus): a small tree with a dense oval crown from low down. */
function osmanthus(): THREE.BufferGeometry {
  const rnd = rng(37);
  return mergeGeometries([
    limb(0.1, 0.07, V(0, 0, 0), V(0, 1.0, 0), '#4f4234'),
    blob(1.2, 0, 2.0, 0, 1.05, '#3c5a2e', rnd),
    blob(0.8, 0.6, 1.6, 0.3, 1, '#466633', rnd),
    blob(0.8, -0.5, 1.7, -0.4, 1, '#41602f', rnd),
  ]);
}

/** Garden pine (黑松, cloud-pruned): a leaning, twisting trunk carrying flat layered pads of needles. */
function pine(): THREE.BufferGeometry {
  const rnd = rng(41);
  const bark = '#4a3b2f', needles = ['#2f4a2c', '#34522f', '#2b4429'];
  const pad = (r: number, x: number, y: number, z: number, c: string) => {
    const g = new THREE.CylinderGeometry(r, r * 0.8, r * 0.38, 6);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.85 + rnd() * 0.3), p.getY(i), p.getZ(i) * (0.85 + rnd() * 0.3));
    g.translate(x, y, z);
    return colored(g, c);
  };
  return mergeGeometries([
    limb(0.2, 0.15, V(0, 0, 0), V(0.5, 1.8, 0.1), bark),
    limb(0.15, 0.11, V(0.5, 1.8, 0.1), V(-0.2, 3.4, 0), bark),
    limb(0.12, 0.07, V(-0.2, 3.4, 0), V(0.3, 4.8, -0.2), bark),
    limb(0.09, 0.05, V(0.5, 1.8, 0.1), V(1.9, 2.4, 0.4), bark),
    limb(0.08, 0.05, V(-0.2, 3.0, 0), V(-1.6, 3.4, -0.4), bark),
    pad(1.3, 1.9, 2.5, 0.4, needles[0]),
    pad(1.2, -1.5, 3.5, -0.4, needles[1]),
    pad(1.4, 0.1, 3.9, 0.2, needles[2]),
    pad(1.0, 0.3, 4.9, -0.2, needles[0]),
  ]);
}

/** A clump of bamboo: tall thin culms with leafy plumes near the top. */
function bamboo(): THREE.BufferGeometry {
  const rnd = rng(53);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const a = rnd() * Math.PI * 2, d = rnd() * 0.7;
    const x = Math.cos(a) * d, z = Math.sin(a) * d, h = 4.5 + rnd() * 2.5;
    const lean = (rnd() - 0.5) * 0.5;
    parts.push(limb(0.045, 0.03, V(x, 0, z), V(x + lean, h, z + lean * 0.5), i % 2 ? '#6f8f3c' : '#7c9a45'));
    const plume = new THREE.ConeGeometry(0.55 + rnd() * 0.3, 2.4, 5);
    const pp = plume.getAttribute('position');
    for (let k = 0; k < pp.count; k++) pp.setY(k, -pp.getY(k));
    plume.translate(x + lean, h - 0.9, z + lean * 0.5);
    parts.push(colored(plume, ['#5f8a3a', '#6b9442', '#577f35'][i % 3]));
  }
  return mergeGeometries(parts);
}

/** 鸡爪槭 (Japanese maple): a low spreading tree, its crown red, as in the gardens in autumn. */
function maple(): THREE.BufferGeometry {
  const rnd = rng(61);
  return mergeGeometries([
    limb(0.11, 0.08, V(0, 0, 0), V(0.2, 1.4, 0), '#4b3a30'),
    limb(0.07, 0.05, V(0.2, 1.3, 0), V(1.1, 2.1, 0.3), '#4b3a30'),
    limb(0.07, 0.05, V(0.2, 1.3, 0), V(-0.8, 2.2, -0.3), '#4b3a30'),
    blob(1.3, 0.1, 2.5, 0, 0.6, '#b2412a', rnd),
    blob(0.9, 1.1, 2.2, 0.4, 0.65, '#c4552d', rnd),
    blob(0.9, -0.9, 2.3, -0.4, 0.65, '#a13626', rnd),
  ]);
}

/** 银杏 (ginkgo): an upright, roughly conical crown, bright yellow-green. */
function ginkgo(): THREE.BufferGeometry {
  const rnd = rng(71);
  return mergeGeometries([
    limb(0.2, 0.12, V(0, 0, 0), V(0, 4.5, 0), '#5d5040'),
    blob(1.6, 0, 3.6, 0, 0.9, '#9aaa3e', rnd),
    blob(1.3, 0, 5.2, 0, 0.9, '#a6b446', rnd),
    blob(0.9, 0, 6.5, 0, 1, '#b0bd4f', rnd),
  ]);
}

/** A rounded shrub (黄杨, 杜鹃) about a metre high. */
function shrub(): THREE.BufferGeometry {
  const rnd = rng(83);
  return mergeGeometries([
    blob(0.65, 0, 0.5, 0, 0.75, '#4a6b35', rnd),
    blob(0.45, 0.45, 0.4, 0.2, 0.8, '#557a3c', rnd),
    blob(0.45, -0.4, 0.42, -0.25, 0.8, '#43622f', rnd),
  ]);
}

/** A potted plant by a shop door: a glazed pot with a round evergreen in it. */
function pot(): THREE.BufferGeometry {
  const rnd = rng(97);
  return mergeGeometries([
    colored(new THREE.CylinderGeometry(0.3, 0.22, 0.5, 8).translate(0, 0.25, 0), '#2f4f7a'),
    colored(new THREE.CylinderGeometry(0.33, 0.33, 0.06, 8).translate(0, 0.5, 0), '#e8e4da'),
    blob(0.42, 0, 0.88, 0, 0.95, '#456b34', rnd),
  ]);
}

/**
 * 观前街's big round planters (百度全景 2016): a red tub about 1.3 m across and knee-high, a pale band
 * round it, and a young tree in it, a short trunk under a loose rounded crown.
 */
function planter(): THREE.BufferGeometry {
  const rnd = rng(101);
  return mergeGeometries([
    colored(new THREE.CylinderGeometry(0.66, 0.6, 0.82, 12).translate(0, 0.41, 0), '#b8322c'),
    colored(new THREE.CylinderGeometry(0.665, 0.66, 0.16, 12, 1, true).translate(0, 0.55, 0), '#e9e0cc'),
    colored(new THREE.CylinderGeometry(0.6, 0.6, 0.04, 12).translate(0, 0.8, 0), '#4d3c2c'),
    limb(0.07, 0.05, V(0, 0.8, 0), V(0.05, 1.9, 0.02), '#5a4836'),
    limb(0.04, 0.03, V(0.03, 1.6, 0), V(0.45, 2.2, 0.2), '#5a4836'),
    blob(0.85, 0.05, 2.45, 0, 0.8, '#4b6e33', rnd),
    blob(0.55, 0.5, 2.25, 0.25, 0.85, '#55793a', rnd),
    blob(0.55, -0.45, 2.3, -0.2, 0.85, '#456a30', rnd),
  ]);
}

/** Far-away stand-ins: a bare trunk and one blob for the crown, about a fifth of the triangles. */
function far(trunkTop: number, crown: [number, number, number, string] | null, extra: THREE.BufferGeometry[] = []): () => THREE.BufferGeometry {
  return () => {
    const rnd = rng(5);
    const parts = [colored(new THREE.CylinderGeometry(0.12, 0.2, trunkTop, 4, 1, true).translate(0, trunkTop / 2, 0), '#4f4234'), ...extra];
    if (crown) parts.push(blob(crown[0], 0, crown[1], 0, crown[2], crown[3], rnd));
    return mergeGeometries(parts);
  };
}
const paintedFoot = () => colored(new THREE.CylinderGeometry(0.17, 0.21, 1.3, 4, 1, true).translate(0, 0.65, 0), WHITEWASH);
const COARSE: Partial<Record<TreeKind, () => THREE.BufferGeometry>> = {
  [TreeKind.Camphor]: far(2.6, [2.6, 4.2, 0.72, '#466631']),
  [TreeKind.Plane]: far(3.8, [3.1, 6.3, 0.55, '#64823e']),
  [TreeKind.CamphorStreet]: () => far(2.6, [2.6, 4.2, 0.72, '#466631'], [paintedFoot()])(),
  [TreeKind.PlaneStreet]: () => far(3.8, [3.1, 6.3, 0.55, '#64823e'], [paintedFoot()])(),
  [TreeKind.Willow]: () => mergeGeometries([
    colored(new THREE.CylinderGeometry(0.1, 0.18, 2.8, 4, 1, true).translate(0.15, 1.4, 0), '#5a4a3a'),
    colored(new THREE.CylinderGeometry(1.4, 2.1, 3.2, 7, 1, true).translate(0.3, 2.9, 0), '#86a442'),
    colored(new THREE.ConeGeometry(1.45, 0.7, 7, 1, true).translate(0.3, 4.85, 0), '#8aa845'),
  ]),
  [TreeKind.Osmanthus]: far(1.0, [1.45, 2.0, 1.05, '#3f5e30']),
  [TreeKind.Pine]: far(3.4, [1.9, 3.7, 0.5, '#304b2d']),
  [TreeKind.Bamboo]: () => colored(new THREE.ConeGeometry(1.1, 6.2, 5, 1, true).translate(0, 3.6, 0), '#678f3e'),
  [TreeKind.Maple]: far(1.4, [1.7, 2.4, 0.6, '#b4462b']),
  [TreeKind.Ginkgo]: far(3.0, [1.7, 4.7, 1.5, '#a0af44']),
};

/** Street lamp with its arm along local +x. */
function lampGeometry(): THREE.BufferGeometry {
  const pole = new THREE.CylinderGeometry(0.06, 0.1, 7, 6).translate(0, 3.5, 0);
  const arm = new THREE.BoxGeometry(1.7, 0.08, 0.08).translate(0.8, 6.9, 0);
  const head = new THREE.BoxGeometry(0.55, 0.14, 0.26).translate(1.55, 6.82, 0);
  return mergeGeometries([colored(pole, '#3d4145'), colored(arm, '#3d4145'), colored(head, '#d9dcd6')]);
}

/**
 * The lamps in 人民路's belts: a dark grey pole with a short cross-arm at the
 * top carrying a square palace lantern (宫灯) at each end, white panels in a
 * dark frame under a little pyramid roof. The arm lies along local +x.
 */
function lanternLampGeometry(): THREE.BufferGeometry {
  const iron = '#41464b', panel = '#ece6d4';
  // Under the trees' crowns: the arm at 5 m.
  const arm = 5.0;
  const parts = [
    colored(new THREE.CylinderGeometry(0.075, 0.11, arm + 0.1, 8).translate(0, (arm + 0.1) / 2, 0), iron),
    colored(new THREE.CylinderGeometry(0.16, 0.2, 0.5, 8).translate(0, 0.25, 0), iron),
    colored(new THREE.BoxGeometry(1.7, 0.09, 0.09).translate(0, arm, 0), iron),
    colored(new THREE.ConeGeometry(0.07, 0.3, 6).translate(0, arm + 0.28, 0), iron),
  ];
  for (const x of [-0.78, 0.78]) {
    parts.push(
      colored(new THREE.BoxGeometry(0.36, 0.56, 0.36).translate(x, arm + 0.36, 0), panel),
      // Frame: corner posts, a base and a pyramid cap with a knob.
      ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => colored(new THREE.BoxGeometry(0.05, 0.6, 0.05).translate(x + a * 0.18, arm + 0.36, b * 0.18), iron)),
      colored(new THREE.BoxGeometry(0.44, 0.06, 0.44).translate(x, arm + 0.06, 0), iron),
      colored(new THREE.ConeGeometry(0.34, 0.22, 4, 1).rotateY(Math.PI / 4).translate(x, arm + 0.75, 0), iron),
      colored(new THREE.SphereGeometry(0.045, 6, 4).translate(x, arm + 0.89, 0), iron),
    );
  }
  return mergeGeometries(parts);
}

const SHAPES: Record<TreeKind, () => THREE.BufferGeometry> = {
  [TreeKind.PlaneStreet]: () => plane(true),
  [TreeKind.CamphorStreet]: () => camphor(true),
  [TreeKind.Camphor]: camphor,
  [TreeKind.Plane]: plane,
  [TreeKind.Willow]: willow,
  [TreeKind.Osmanthus]: osmanthus,
  [TreeKind.Pine]: pine,
  [TreeKind.Bamboo]: bamboo,
  [TreeKind.Maple]: maple,
  [TreeKind.Ginkgo]: ginkgo,
  [TreeKind.Shrub]: shrub,
  [TreeKind.Pot]: pot,
  [TreeKind.Planter]: planter,
};
/** Small things: they cast no shadow and are drawn only up close. */
const SMALL = new Set<TreeKind>([TreeKind.Shrub, TreeKind.Pot]);

/**
 * Builds chunked InstancedMeshes: one per tile, so frustum culling and the
 * shadow pass skip distant ones.
 */
function instanced(
  starts: number[], geometry: THREE.BufferGeometry, material: THREE.Material,
  place: (i: number, m: THREE.Matrix4, c: THREE.Color) => void, xy: (i: number) => [number, number], tile: number, shadow = true,
): THREE.Group {
  const group = new THREE.Group();
  const chunks = new Map<string, number[]>();
  for (const i of starts) {
    const [x, y] = xy(i);
    const key = `${Math.floor(x / tile)},${Math.floor(y / tile)}`;
    if (!chunks.has(key)) chunks.set(key, []);
    chunks.get(key)!.push(i);
  }
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  for (const indices of chunks.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, indices.length);
    indices.forEach((i, k) => {
      c.setRGB(1, 1, 1);
      place(i, m, c);
      mesh.setMatrixAt(k, m);
      mesh.setColorAt(k, c);
    });
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}

/** Trees within this distance (m, from the edge of their tile) are drawn in full; beyond it, as stand-ins. */
export const TREE_DETAIL_DISTANCE = 70;

export interface PropOptions {
  /** Props that would stand where they can't (in a canal, on a bridge) are left out. */
  keep?: (x: number, y: number) => boolean;
  /** The same for the street lamps, which also stand on the bridges' pavements (default: keep). */
  keepLamp?: (x: number, y: number) => boolean;
  /** Height of the ground at a point (pavements are raised). */
  heightAt?: (x: number, y: number) => number;
  /** Lantern lamps ([x, y, angle] each, the angle of their cross-arm), from the planted belts. */
  lanterns?: number[];
}

export interface Props {
  /** Trees in full, for the tiles near the camera. */
  near: THREE.Group;
  /** The same trees as stand-ins, for the rest. */
  far: THREE.Group;
  /** Shrubs, pots and street lamps: drawn only up close. */
  small: THREE.Group;
}

/** Trees, plants and street lamps, as level-of-detail groups for DistanceCull to switch between. */
export function buildProps(world: WorldData, { keep = () => true, keepLamp = keep, heightAt = () => 0, lanterns = [] }: PropOptions = {}): Props {
  const near = new THREE.Group();
  near.name = 'trees';
  const farGroup = new THREE.Group();
  farGroup.name = 'trees-far';
  const small = new THREE.Group();
  small.name = 'small-props';
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });
  // Willow curtains and bamboo plumes are open cones, seen from inside and out.
  const doubleSided = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true, side: THREE.DoubleSide });
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();

  const trees = world.trees ?? [];
  const byKind = new Map<TreeKind, number[]>();
  for (let i = 0; i + TREE_STRIDE - 1 < trees.length; i += TREE_STRIDE) {
    if (!keep(trees[i], trees[i + 1])) continue;
    const kind = (trees[i + 3] ?? TreeKind.Camphor) as TreeKind;
    if (!byKind.has(kind)) byKind.set(kind, []);
    byKind.get(kind)!.push(i);
  }
  const placeTree = (i: number, m: THREE.Matrix4, c: THREE.Color) => {
    const x = trees[i], y = trees[i + 1], s = trees[i + 2];
    const r = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
    q.setFromAxisAngle(up, r * Math.PI * 2);
    m.compose(pos.set(x, heightAt(x, y), -y), q, scale.set(s, s * (0.9 + r * 0.25), s));
    // Brightness/hue jitter; multiplies the baked trunk and canopy colours.
    c.setRGB(0.84 + r * 0.28, 0.88 + r * 0.2, 0.8 + (1 - r) * 0.18);
  };
  const counts: string[] = [];
  const xy = (i: number): [number, number] => [trees[i], trees[i + 1]];
  for (const [kind, starts] of byKind) {
    const shape = SHAPES[kind] ?? camphor;
    const mat = kind === TreeKind.Willow || kind === TreeKind.Bamboo ? doubleSided : material;
    if (SMALL.has(kind)) small.add(instanced(starts, shape(), mat, placeTree, xy, SMALL_TILE, false));
    else {
      near.add(instanced(starts, shape(), mat, placeTree, xy, TREE_TILE, true));
      farGroup.add(instanced(starts, (COARSE[kind] ?? shape)(), mat, placeTree, xy, TREE_TILE, false));
    }
    counts.push(`${starts.length} ${Object.keys(TreeKind)[kind]?.toLowerCase()}`);
  }

  const lamps = world.lamps ?? [];
  const lampStarts: number[] = [];
  for (let i = 0; i + 2 < lamps.length; i += 3) if (keepLamp(lamps[i], lamps[i + 1])) lampStarts.push(i);
  small.add(
    instanced(lampStarts, lampGeometry(), material, (i, m) => {
      const [x, y, angle] = lamps.slice(i, i + 3);
      q.setFromAxisAngle(up, angle);
      m.compose(pos.set(x, heightAt(x, y), -y), q, scale.set(1, 1, 1));
    }, (i) => [lamps[i], lamps[i + 1]], SMALL_TILE),
  );
  const lanternStarts: number[] = [];
  for (let i = 0; i + 2 < lanterns.length; i += 3) lanternStarts.push(i);
  if (lanternStarts.length) {
    small.add(
      instanced(lanternStarts, lanternLampGeometry(), material, (i, m) => {
        const [x, y, angle] = lanterns.slice(i, i + 3);
        q.setFromAxisAngle(up, angle);
        m.compose(pos.set(x, heightAt(x, y), -y), q, scale.set(1, 1, 1));
      }, (i) => [lanterns[i], lanterns[i + 1]], SMALL_TILE),
    );
  }
  console.info(`[props] ${counts.join(', ')}; ${lampStarts.length} lamps, ${lanternStarts.length} lanterns`);
  return { near, far: farGroup, small };
}
