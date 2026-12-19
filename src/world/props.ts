import * as THREE from 'three';
import { withLampLight } from './lampLight';
import { quality } from '../quality';
import { PBR, kitSurface } from './shading';
import { RoadClass, TREE_STRIDE, TreeKind, type WorldData } from './types';
import type { LampHead } from './lampPools';
import { LAMPS } from './night';
import { CL, isGardenLamp } from './canglang';
import { Leaf, WHITE_UV, cellUv, foliageAtlas, type LeafCell } from './foliageAtlas';
import { realLeaf, unrollLights } from './realLook';
import { WIND_GLSL, WIND_SWAY, windUniforms } from './wind';
import { REAL_TREES, realFar, realFarShade, realTree, realTreeDepth, realTreeMaterial } from './realTrees';
import { REAL_GREENS, realShrubDepth } from './realGreens';

/**
 * Of a street lamp's own light, the share the trees' crowns, trunks and far stand-ins take (lampLight.ts withLampLight):
 * in full, a row of trees under a row of lamps was as bright by night as by day (十全街, 道前街, ISSUES B174). The
 * town's scattered light on them, away from any lamp, is as it was (B125: not black).
 */
const TREE_LAMP = 0.5;

/** Trees are grouped into tiles this big: one InstancedMesh per kind per tile, so frustum culling skips distant ones. */
// (?real=1: the new trees have four times the triangles, and a 220 m tile within 70 m of the camera drew every one of them,
// in the view and in both of the sun's shadow maps; at 110 m the stand-ins take over at much the same distance with
// well under half as many full trees drawn, ISSUES B192.)
const TREE_TILE = REAL_TREES ? 110 : 220;
/** Shrubs, pots and lamps in tiles this big (fewer meshes to walk and draw than at 160, ISSUES F21). */
const SMALL_TILE = 400;

/** Concatenates non-indexed geometries that share position/normal/color/uv attributes. */
function mergeGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2]] as const) {
    const arrays = parts.map((p) => p.getAttribute(name).array as Float32Array);
    const out = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
    let offset = 0;
    for (const a of arrays) { out.set(a, offset); offset += a.length; }
    merged.setAttribute(name, new THREE.BufferAttribute(out, size));
  }
  merged.computeBoundingSphere();
  return merged;
}

/** Flat-shaded in one colour (the atlas's white cell under it). */
function colored(geometry: THREE.BufferGeometry, color: string, smooth = false): THREE.BufferGeometry {
  // (Smooth: the normals averaged over the shared vertices before the faces are split, so a ball shades round
  // rather than in facets; ISSUES B98.)
  if (smooth && geometry.index) geometry.computeVertexNormals();
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  if (!smooth) g.computeVertexNormals();
  const c = new THREE.Color(color);
  const n = g.getAttribute('position').count;
  const colors = new Float32Array(n * 3), uvs = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { colors.set([c.r, c.g, c.b], i * 3); uvs.set(WHITE_UV, i * 2); }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return g;
}

/** A geometry with its own 0..1 uvs (a cylinder's side) painted from an atlas cell, in white (or `tint`). */
function inCell(geometry: THREE.BufferGeometry, cell: LeafCell, tint = '#ffffff'): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const [u0, v0, u1, v1] = cellUv(cell);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  const c = new THREE.Color(tint), colors = new Float32Array(uv.count * 3);
  for (let i = 0; i < uv.count; i++) colors.set([c.r, c.g, c.b], i * 3);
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
  return colored(g, color, detail > 0);
}

/** A branch from (x0, y0, z0) to (x1, y1, z1), in one colour. */
function limb(r0: number, r1: number, from: THREE.Vector3, to: THREE.Vector3, color: string): THREE.BufferGeometry {
  const d = to.clone().sub(from);
  const g = new THREE.CylinderGeometry(r1, r0, d.length(), 5, 1, true);
  g.translate(0, d.length() / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  g.translate(from.x, from.y, from.z);
  return colored(g, color);
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * A trunk or branch in bark (docs/art-style.html, step 4): a low prism from `from` to `to`, its
 * facets visible, the bark cell wrapped once round it and stretched along it.
 */
function bark(r0: number, r1: number, from: THREE.Vector3, to: THREE.Vector3, cell: LeafCell, sides = 7): THREE.BufferGeometry {
  const d = to.clone().sub(from);
  const g = new THREE.CylinderGeometry(r1, r0, d.length(), sides, 2, false);
  g.translate(0, d.length() / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  g.translate(from.x, from.y, from.z);
  return inCell(g, cell);
}

/** Lime wash (刷白) round the foot of a street tree's trunk, up to about 1.3 m. */
const WHITEWASH = '#e9e7df';
function whitewash(r0: number, r1: number, height = 1.3): THREE.BufferGeometry {
  return bark(r0 + 0.015, r1 + 0.015, V(0, 0, 0), V(0, height, 0), Leaf.Lime);
}

/**
 * A crown of leaf cards (docs/art-style.html, step 4): n crossed squares of a leafy spray strewn
 * through an ellipsoid round (cx, cy, cz). Their normals point out of the crown and a little up,
 * so it is lit flat and bright like an old game's trees; the vertex colours darken the underside
 * and the middle, the shade the leaves cast on each other. `hang`: the cards hang down from their
 * point (willow strands).
 */
function cards(cx: number, cy: number, cz: number, rx: number, ry: number, n: number, rnd: () => number, size: [number, number], cell: LeafCell, hang = false): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [];
  const [u0, v0, u1, v1] = cellUv(cell);
  const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3();
  const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
  const uvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  for (let i = 0; i < n; i++) {
    let x: number, y: number, z: number;
    do { x = rnd() * 2 - 1; y = rnd() * 2 - 1; z = rnd() * 2 - 1; } while (x * x + y * y + z * z > 1);
    if (hang) y = Math.abs(y) * 0.6 + 0.2;
    const px = cx + x * rx, py = cy + y * ry, pz = cz + z * rx;
    const sz = size[0] + (size[1] - size[0]) * rnd();
    if (hang) e.set((rnd() - 0.5) * 0.25, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.2);
    else e.set((rnd() - 0.5) * 1.4, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.9);
    q.setFromEuler(e);
    const vs = corners.map(([a, b]) => v.set(a * sz * (hang ? 0.8 : 1), hang ? (b - 0.5) * sz * 1.7 : b * sz, 0).applyQuaternion(q).add(new THREE.Vector3(px, py, pz)).clone());
    // Each corner's normal from the crown's centre through it (lifted a little), so one card shades across
    // itself as part of the ball, not a flat wedge (ISSUES B98; the card used to share one normal).
    const outs = vs.map((c) => new THREE.Vector3((c.x - cx) / rx, (c.y - cy) / ry + 0.6, (c.z - cz) / rx).normalize());
    for (const k of [0, 1, 2, 0, 2, 3]) {
      pos.push(vs[k].x, vs[k].y, vs[k].z);
      nor.push(outs[k].x, outs[k].y, outs[k].z);
      uv.push(uvs[k][0], uvs[k][1]);
      const sh = Math.min(0.9, Math.max(0.42, 0.45 + 0.45 * ((vs[k].y - (cy - ry)) / (2 * ry)) + 0.1 * Math.hypot(x, z)));
      col.push(sh, sh, sh);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** 香樟: a short dark trunk under a broad, dense, dark evergreen crown. */
function camphor(painted = false): THREE.BufferGeometry {
  const rnd = rng(11);
  return mergeGeometries([
    ...(painted ? [whitewash(0.22, 0.2)] : []),
    bark(0.24, 0.15, V(0, 0, 0), V(0, 2.4, 0), Leaf.DarkBark),
    bark(0.12, 0.07, V(0, 2.1, 0), V(1.0, 3.4, 0.3), Leaf.DarkBark, 5),
    bark(0.12, 0.07, V(0, 2.2, 0), V(-0.9, 3.5, -0.4), Leaf.DarkBark, 5),
    bark(0.11, 0.06, V(0, 2.2, 0), V(0.2, 3.5, -1.0), Leaf.DarkBark, 5),
    // A dark core, so the light only comes through at the edges.
    blob(1.15, 0, 4.3, 0, 0.7, '#3a5a2a', rnd),
    cards(0, 4.4, 0, 2.9, 1.6, 40, rnd, [1.9, 2.7], Leaf.Camphor),
    cards(0, 5.6, 0, 1.7, 0.9, 10, rnd, [1.8, 2.4], Leaf.Camphor),
  ]);
}

/** 悬铃木 (plane tree): a tall mottled trunk forking into a high, wide, open crown, as over 十全街. */
function plane(painted = false): THREE.BufferGeometry {
  const rnd = rng(23);
  const parts = [
    ...(painted ? [whitewash(0.26, 0.24, 1.4)] : []),
    bark(0.27, 0.2, V(0, 0, 0), V(0, 3.4, 0), Leaf.PlaneBark),
  ];
  const forks = [V(1.6, 5.6, 0.4), V(-1.5, 5.7, -0.5), V(0.3, 6.0, -1.6), V(-0.2, 5.8, 1.5)];
  for (const end of forks) {
    parts.push(bark(0.16, 0.08, V(0, 3.2, 0), end, Leaf.PlaneBark, 5));
    parts.push(cards(end.x * 1.15, end.y + 0.4, end.z * 1.15, 1.9, 1.2, 12, rnd, [2.0, 2.8], Leaf.Plane));
  }
  parts.push(cards(0, 6.7, 0, 2.4, 1.3, 16, rnd, [2.2, 3.0], Leaf.Plane));
  return mergeGeometries(parts);
}

/**
 * Weeping willow (垂柳) for the canal banks: a short leaning trunk, a low rounded head, and from it
 * long strands hanging almost to the ground, a little apart so the light gets between them.
 */
function willow(): THREE.BufferGeometry {
  const rnd = rng(23);
  return mergeGeometries([
    bark(0.2, 0.13, V(0, 0, 0), V(0.35, 2.6, 0), Leaf.DarkBark),
    bark(0.11, 0.06, V(0.35, 2.5, 0), V(1.1, 3.7, 0.3), Leaf.DarkBark, 5),
    bark(0.11, 0.06, V(0.35, 2.5, 0), V(-0.4, 3.8, -0.4), Leaf.DarkBark, 5),
    cards(0.3, 4.2, 0, 1.6, 0.5, 10, rnd, [1.5, 2.0], Leaf.Bamboo),
    // (Narrower, a little shorter and more of them than the first cut, B167: the cards end 1.5 m or more up.)
    cards(0.3, 3.9, 0, 2.1, 1.0, 64, rnd, [1.1, 1.5], Leaf.Willow, true),
  ]);
}

/**
 * 桂花 (osmanthus, art-style「银杏、桂花」, ISSUES G7): three thin stems from the ground under a round, dense, dark
 * crown hanging down to half a metre or so off it, a smaller dome on top. (Not in flower: the town has no seasons yet.)
 */
function osmanthus(): THREE.BufferGeometry {
  const rnd = rng(37);
  const stems = [0, 1, 2].map((k) => {
    const a = (k / 3) * Math.PI * 2 + 0.4;
    return bark(0.07, 0.05, V(0, 0, 0), V(Math.cos(a) * 0.35, 1.3, Math.sin(a) * 0.35), Leaf.DarkBark, 5);
  });
  return mergeGeometries([
    ...stems,
    blob(0.95, 0, 2.0, 0, 0.85, '#36552a', rnd),
    cards(0, 2.0, 0, 1.6, 1.25, 34, rnd, [1.3, 1.8], Leaf.Dense),
    cards(0, 3.0, 0, 1.05, 0.7, 10, rnd, [1.2, 1.6], Leaf.Dense),
  ]);
}

/** Garden pine (黑松, cloud-pruned): a leaning, twisting trunk carrying flat layered pads of needles. */
function pine(): THREE.BufferGeometry {
  const rnd = rng(41);
  const needles = ['#2f4a2c', '#34522f', '#2b4429'];
  // Each pad a flattened cushion, domed on top and rounded at the rim like the clipped clouds of a real 黑松
  // (a six-sided slab read as cardboard, ISSUES B167).
  const pad = (r: number, x: number, y: number, z: number, c: string) => {
    const g = new THREE.SphereGeometry(r, 9, 5).scale(1, 0.34, 1);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.85 + rnd() * 0.3), p.getY(i), p.getZ(i) * (0.85 + rnd() * 0.3));
    g.translate(x, y, z);
    return colored(g, c);
  };
  return mergeGeometries([
    bark(0.2, 0.15, V(0, 0, 0), V(0.5, 1.8, 0.1), Leaf.DarkBark, 6),
    bark(0.15, 0.11, V(0.5, 1.8, 0.1), V(-0.2, 3.4, 0), Leaf.DarkBark, 6),
    bark(0.12, 0.07, V(-0.2, 3.4, 0), V(0.3, 4.8, -0.2), Leaf.DarkBark, 5),
    bark(0.09, 0.05, V(0.5, 1.8, 0.1), V(1.9, 2.4, 0.4), Leaf.DarkBark, 5),
    bark(0.08, 0.05, V(-0.2, 3.0, 0), V(-1.6, 3.4, -0.4), Leaf.DarkBark, 5),
    pad(1.3, 1.9, 2.5, 0.4, needles[0]),
    pad(1.2, -1.5, 3.5, -0.4, needles[1]),
    pad(1.4, 0.1, 3.9, 0.2, needles[2]),
    pad(1.0, 0.3, 4.9, -0.2, needles[0]),
  ]);
}

/** A clump of bamboo: tall thin culms with sprays of narrow leaves near the top. */
function bamboo(): THREE.BufferGeometry {
  const rnd = rng(53);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const a = rnd() * Math.PI * 2, d = rnd() * 0.7;
    const x = Math.cos(a) * d, z = Math.sin(a) * d, h = 4.5 + rnd() * 2.5;
    const lean = (rnd() - 0.5) * 0.5;
    parts.push(limb(0.045, 0.03, V(x, 0, z), V(x + lean, h, z + lean * 0.5), i % 2 ? '#6f8f3c' : '#7c9a45'));
    parts.push(cards(x + lean * 0.85, h - 1.0, z + lean * 0.45, 0.5, 1.0, 5, rnd, [0.9, 1.3], Leaf.Bamboo));
  }
  return mergeGeometries(parts);
}

/** 鸡爪槭 (Japanese maple): a low spreading tree, its crown red, as in the gardens in autumn. */
/**
 * 紫薇 (crape myrtle, 干将东路's river belt in late summer, 全景 2022-09; the grid sweep, ISSUES B115): several smooth
 * pale stems from the foot spreading into a rounded crown of small leaves, heaped with pink flower clusters on top.
 */
function crapeMyrtle(): THREE.BufferGeometry {
  const rnd = rng(83);
  const stems = [0, 1, 2, 3].map((k) => {
    const a = (k / 4) * Math.PI * 2 + 0.3;
    return bark(0.08, 0.05, V(0, 0, 0), V(Math.cos(a) * 0.7, 2.2, Math.sin(a) * 0.7), Leaf.PlaneBark, 5);
  });
  const blooms: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 9; k++) {
    const a = rnd() * Math.PI * 2, r = 0.4 + rnd() * 0.9;
    blooms.push(blob(0.32 + rnd() * 0.14, Math.cos(a) * r, 3.05 + rnd() * 0.45, Math.sin(a) * r, 0.75, k % 3 ? '#c8578f' : '#d97aa9', rnd));
  }
  return mergeGeometries([
    ...stems,
    blob(1.05, 0, 2.8, 0, 0.6, '#45612c', rnd),
    cards(0, 2.85, 0, 1.6, 0.75, 22, rnd, [1.1, 1.5], Leaf.Dense),
    ...blooms,
  ]);
}

/**
 * 棕榈 (windmill palm, 温德姆's forecourt on 干将东路, 全景 2022-09; B115): a slim dark fibrous trunk and a head of stiff
 * fan leaves on long stalks, the old ones hanging.
 */
function palm(): THREE.BufferGeometry {
  const rnd = rng(89);
  const parts = [bark(0.13, 0.11, V(0, 0, 0), V(0.1, 3.6, 0), Leaf.DarkBark, 6)];
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2 + rnd() * 0.3, droop = k % 3 === 0 ? -0.5 : 0.35 + rnd() * 0.35;
    const dir = V(Math.cos(a) * Math.cos(droop), Math.sin(droop), Math.sin(a) * Math.cos(droop));
    const base = V(0.1, 3.6, 0), mid = base.clone().addScaledVector(dir, 0.55), tip = base.clone().addScaledVector(dir, 1.25);
    parts.push(colored(new THREE.CylinderGeometry(0.015, 0.02, 0.55, 3).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir)).translate(...mid.clone().lerp(base, 0.5).toArray()), '#4c5a2c'));
    // The fan: a flat pleated disc segment facing up, darker below.
    const fan = new THREE.CircleGeometry(0.62, 7, -0.9, 1.8).rotateX(-Math.PI / 2 + droop * 0.5).rotateY(-a).translate(...mid.clone().lerp(tip, 0.4).toArray());
    parts.push(colored(fan, k % 2 ? '#3d5a28' : '#46652c'));
  }
  return mergeGeometries(parts);
}

/**
 * 水杉 (dawn redwood, 大营弄 and 廖家巷 全景 2019-04, 2022-09 #4, #5; ISSUES B132): one straight trunk to the top, a
 * narrow cone of soft feathery green from a few metres up, the tiers narrowing to a point some 13 m up.
 */
function metasequoia(): THREE.BufferGeometry {
  const rnd = rng(97);
  return mergeGeometries([
    bark(0.24, 0.06, V(0, 0, 0), V(0.05, 13.2, 0), Leaf.DarkBark, 6),
    blob(1.2, 0, 7.4, 0, 3.4, '#4a6a32', rnd),
    cards(0, 4.6, 0, 1.9, 1.3, 16, rnd, [1.2, 1.6], Leaf.Dense),
    cards(0, 7.0, 0, 1.55, 1.3, 14, rnd, [1.1, 1.5], Leaf.Dense),
    cards(0, 9.4, 0, 1.15, 1.2, 10, rnd, [1.0, 1.4], Leaf.Dense),
    cards(0, 11.6, 0, 0.7, 1.0, 6, rnd, [0.9, 1.2], Leaf.Dense),
  ]);
}

function maple(): THREE.BufferGeometry {
  const rnd = rng(61);
  return mergeGeometries([
    bark(0.11, 0.08, V(0, 0, 0), V(0.2, 1.4, 0), Leaf.DarkBark, 5),
    bark(0.07, 0.04, V(0.2, 1.3, 0), V(1.1, 2.1, 0.3), Leaf.DarkBark, 5),
    bark(0.07, 0.04, V(0.2, 1.3, 0), V(-0.8, 2.2, -0.3), Leaf.DarkBark, 5),
    cards(0.1, 2.4, 0, 1.6, 0.75, 20, rnd, [1.2, 1.6], Leaf.Maple),
  ]);
}

/**
 * 银杏 (ginkgo, art-style「银杏、桂花」, ISSUES G7) in summer green: the same tree as 道前街's (goldGinkgo), a straight
 * trunk, side branches climbing steeply, a narrow crown broad at the foot and pointed at the top, fan leaves.
 */
function ginkgo(): THREE.BufferGeometry {
  const rnd = rng(71);
  return mergeGeometries([
    bark(0.2, 0.08, V(0, 0, 0), V(0.05, 8.2, 0), Leaf.DarkBark),
    bark(0.09, 0.04, V(0, 2.8, 0), V(1.4, 4.9, 0.3), Leaf.DarkBark, 5),
    bark(0.09, 0.04, V(0, 3.4, 0), V(-1.2, 5.5, -0.5), Leaf.DarkBark, 5),
    bark(0.08, 0.04, V(0, 4.2, 0), V(0.3, 6.2, 1.1), Leaf.DarkBark, 5),
    cards(0, 3.9, 0, 2.1, 1.0, 15, rnd, [1.6, 2.2], Leaf.Ginkgo),
    cards(0, 5.3, 0, 1.8, 1.0, 13, rnd, [1.5, 2.0], Leaf.Ginkgo),
    cards(0.05, 6.6, 0, 1.3, 0.9, 10, rnd, [1.3, 1.8], Leaf.Ginkgo),
    cards(0.05, 7.8, 0, 0.85, 0.7, 6, rnd, [1.1, 1.5], Leaf.Ginkgo),
    cards(0.05, 8.7, 0, 0.5, 0.5, 3, rnd, [0.9, 1.2], Leaf.Ginkgo),
  ]);
}

/**
 * 道前街's ginkgos as they stand in the leaf-fall (百度全景 2022-09 for the shape): a straight grey
 * trunk with branches climbing steeply off it, a tall narrow crown thinning toward the top, gold.
 * The old ones in the pavement are whitewashed (`painted`); the young ones in the belt are the same
 * tree smaller (the data's scale).
 */
function goldGinkgo(painted = false): THREE.BufferGeometry {
  const rnd = rng(73);
  return mergeGeometries([
    ...(painted ? [whitewash(0.25, 0.23, 1.4)] : []),
    bark(0.26, 0.13, V(0, 0, 0), V(0.1, 7.6, 0), Leaf.DarkBark),
    bark(0.1, 0.05, V(0, 3.0, 0), V(1.3, 5.6, 0.2), Leaf.DarkBark, 5),
    bark(0.1, 0.05, V(0, 3.4, 0), V(-1.1, 6.0, -0.5), Leaf.DarkBark, 5),
    bark(0.09, 0.05, V(0, 4.2, 0), V(0.3, 6.6, 1.2), Leaf.DarkBark, 5),
    cards(0, 4.6, 0, 2.0, 1.2, 16, rnd, [1.6, 2.2], Leaf.GinkgoGold),
    cards(0, 6.3, 0, 1.6, 1.0, 12, rnd, [1.4, 1.9], Leaf.GinkgoGold),
    cards(0.1, 7.8, 0, 1.1, 0.8, 8, rnd, [1.2, 1.6], Leaf.GinkgoGold),
    cards(0.1, 8.9, 0, 0.6, 0.5, 4, rnd, [0.9, 1.2], Leaf.GinkgoGold),
  ]);
}

/** A rounded shrub (黄杨, 杜鹃) about a metre high. */
function shrub(): THREE.BufferGeometry {
  const rnd = rng(83);
  // (An 80-face ball a little inside the cards, so no facet or lone card shows: ISSUES B98.)
  return mergeGeometries([
    blob(0.38, 0, 0.45, 0, 0.75, '#3a5630', rnd, 1),
    cards(0, 0.5, 0, 0.62, 0.36, 26, rnd, [0.5, 0.75], Leaf.Dense),
  ]);
}

/** A potted plant by a shop door: a glazed pot with a round evergreen in it. */
function pot(): THREE.BufferGeometry {
  const rnd = rng(97);
  return mergeGeometries([
    inCell(new THREE.CylinderGeometry(0.3, 0.22, 0.5, 8).translate(0, 0.25, 0), Leaf.Glaze),
    colored(new THREE.CylinderGeometry(0.33, 0.33, 0.06, 8).translate(0, 0.5, 0), '#e8e4da'),
    blob(0.26, 0, 0.85, 0, 0.95, '#3a5630', rnd, 1),
    cards(0, 0.88, 0, 0.4, 0.32, 14, rnd, [0.4, 0.55], Leaf.Dense),
  ]);
}

/** Half the side of 观前街's planters (m); their collider (posts.ts TRUNK) a circle a little wider, 0.55 m. */
const PLANTER_HALF = 0.5;
/**
 * 观前街's planters since the 2020 renovation (照片 2024-10, Commons; ISSUES B225; the red round tubs of 百度全景 2016
 * are gone): a black square box about a metre across and 0.8 m high, the street's pale「观前 GUANQIAN STREET」
 * mark on each face, a clipped camellia (山茶) in it with a few pink flowers.
 */
function planter(): THREE.BufferGeometry {
  const rnd = rng(101), half = PLANTER_HALF, h = 0.8, black = '#1c1e21';
  const parts = [
    colored(new THREE.BoxGeometry(2 * half, h, 2 * half).translate(0, h / 2, 0), black),
    // A lip round the top, and the soil a hand's breadth down.
    colored(new THREE.BoxGeometry(2 * half + 0.04, 0.05, 2 * half + 0.04).translate(0, h - 0.025, 0), '#222427'),
    colored(new THREE.BoxGeometry(2 * half - 0.08, 0.02, 2 * half - 0.08).translate(0, h - 0.06, 0), '#231c15'),
    blob(0.42, 0, h + 0.38, 0, 0.8, '#34502c', rnd, 1),
    cards(0, h + 0.4, 0, 0.5, 0.36, 18, rnd, [0.45, 0.6], Leaf.Dense),
  ];
  // The mark: a pale panel low on each face.
  for (let k = 0; k < 4; k++) {
    const g = new THREE.BoxGeometry(0.46, 0.12, 0.01).translate(0, 0.42, half + 0.006).rotateY((k * Math.PI) / 2);
    parts.push(colored(g, '#7a7670'));
  }
  // Flowers on the crown's outside.
  for (let k = 0; k < 9; k++) {
    const a = rnd() * Math.PI * 2, up = 0.15 + rnd() * 0.55;
    parts.push(colored(new THREE.SphereGeometry(0.055, 5, 3).translate(Math.cos(a) * 0.44 * (1 - up * 0.4), h + 0.15 + up * 0.55, Math.sin(a) * 0.44 * (1 - up * 0.4)), '#7a2a38'));
  }
  return mergeGeometries(parts);
}

/**
 * Far-away stand-ins: a bare trunk and one blob for the crown, about a fifth of the triangles. The crowns'
 * colours are the trees' in full as seen in the town, their gaps and shade and all (ISSUES B86: measured
 * side by side, the same view drawn all in full and all as stand-ins), so the change to them doesn't show.
 */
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
  [TreeKind.Camphor]: far(2.6, [2.6, 4.2, 0.72, '#3f5b29']),
  [TreeKind.Plane]: far(3.8, [3.1, 6.3, 0.55, '#5b752f']),
  [TreeKind.CamphorStreet]: () => far(2.6, [2.6, 4.2, 0.72, '#3f5b29'], [paintedFoot()])(),
  [TreeKind.PlaneStreet]: () => far(3.8, [3.1, 6.3, 0.55, '#5b752f'], [paintedFoot()])(),
  // (Narrower, ending higher and darker since the willow in full got its narrower, shorter strands, B167:
  // measured at the switch, the same view in full and as the stand-in.)
  [TreeKind.Willow]: () => mergeGeometries([
    colored(new THREE.CylinderGeometry(0.1, 0.18, 2.8, 4, 1, true).translate(0.15, 1.4, 0), '#5a4a3a'),
    colored(new THREE.CylinderGeometry(1.25, 1.8, 3.0, 7, 1, true).translate(0.3, 3.0, 0), '#556c2a'),
    colored(new THREE.ConeGeometry(1.3, 0.7, 7, 1, true).translate(0.3, 4.85, 0), '#586e2c'),
  ]),
  [TreeKind.Osmanthus]: far(1.0, [1.7, 2.1, 0.8, '#3a5628']),
  [TreeKind.Pine]: far(3.4, [1.9, 3.7, 0.5, '#284025']),
  [TreeKind.GardenPine]: far(3.4, [1.9, 3.7, 0.5, '#2c4226']),
  [TreeKind.Bamboo]: () => colored(new THREE.ConeGeometry(1.1, 6.2, 5, 1, true).translate(0, 3.6, 0), '#557531'),
  [TreeKind.Maple]: far(1.4, [1.7, 2.4, 0.6, '#8d381f']),
  [TreeKind.CrapeMyrtle]: far(2.0, [1.7, 3.0, 0.6, '#8a5f74']),
  [TreeKind.Palm]: far(3.4, [1.2, 3.8, 0.5, '#3f5a2a']),
  [TreeKind.Metasequoia]: far(12, [1.5, 7.6, 3.2, '#4c6a34']),
  [TreeKind.Ginkgo]: far(3.6, [1.9, 5.8, 1.75, '#758331']),
  [TreeKind.GinkgoGold]: far(4.2, [2.0, 6.3, 1.6, '#ab8825']),
  [TreeKind.GinkgoGoldStreet]: () => far(4.2, [2.0, 6.3, 1.6, '#ab8825'], [paintedFoot()])(),
};

/** Street lamp with its arm along local +x. */
function lampGeometry(): THREE.BufferGeometry {
  const pole = new THREE.CylinderGeometry(0.06, 0.1, 7, 6).translate(0, 3.5, 0);
  const arm = new THREE.BoxGeometry(1.7, 0.08, 0.08).translate(0.8, 6.9, 0);
  const head = new THREE.BoxGeometry(0.55, 0.14, 0.26).translate(1.55, 6.82, 0);
  return mergeGeometries([colored(pole, '#3d4145'), colored(arm, '#3d4145'), colored(head, '#d9dcd6')]);
}

/**
 * 沧浪亭街's garden lamps (canglang.ts CL.lamp; street_2019_h100, west_2022-09_h200): a black post on a round foot, at its
 * top a short swan-neck hook bending out and over, a black bell shade hung from its end, the glass under it pale (lit
 * after dark with the other lamps' heads). The hook reaches along local +x.
 */
export function canglangLampGeometry(): THREE.BufferGeometry {
  const iron = '#1f2123', glass = '#e6e0cc', L = CL.lamp, H = L.post;
  const parts = [
    colored(new THREE.CylinderGeometry(0.045, 0.065, H, 8).translate(0, H / 2, 0), iron),
    colored(new THREE.CylinderGeometry(0.11, 0.14, 0.35, 8).translate(0, 0.175, 0), iron),
    colored(new THREE.SphereGeometry(0.06, 8, 6).translate(0, H + 0.02, 0), iron),
  ];
  // The hook: a quarter circle up and out from the post's top, then curling down to the shade's hanger.
  const r = L.reach * 0.55, segs = 6, pts: [number, number][] = [];
  for (let k = 0; k <= segs; k++) { const a = Math.PI - (k / segs) * Math.PI * 0.85; pts.push([r + r * Math.cos(a), H - 0.1 + r * Math.sin(a) * 0.9]); }
  pts.push([L.reach, H - 0.1 + r * 0.25]);
  for (let k = 0; k + 1 < pts.length; k++) {
    const [x0, y0] = pts[k], [x1, y1] = pts[k + 1], len = Math.hypot(x1 - x0, y1 - y0);
    parts.push(colored(new THREE.CylinderGeometry(0.025, 0.025, len + 0.02, 6).rotateZ(-Math.atan2(x1 - x0, y1 - y0)).translate((x0 + x1) / 2, (y0 + y1) / 2, 0), iron));
  }
  // The shade: a hanger, a bell (wide at the foot), the glass under it.
  const top = pts[pts.length - 1][1], bell = L.bell;
  parts.push(
    colored(new THREE.CylinderGeometry(0.015, 0.015, 0.12, 5).translate(L.reach, top - 0.06, 0), iron),
    colored(new THREE.CylinderGeometry(0.05, bell / 2, bell * 0.55, 10, 1, true).translate(L.reach, top - 0.12 - bell * 0.275, 0), iron),
    colored(new THREE.CylinderGeometry(bell / 2 - 0.02, bell * 0.3, 0.12, 10).translate(L.reach, top - 0.12 - bell * 0.55 - 0.05, 0), glass),
  );
  return mergeGeometries(parts);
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

/**
 * 观前街's lamps since the 2020 renovation (照片 2024-10, Commons; ISSUES B225), in place of the 宫灯 its 2016 lamps
 * had: a black pole, a four-sided light box of adverts from 2.4 m to 3.4 m, and above it two white square lanterns on
 * short arms opening in a V, at about 4.4 m. The pale panels light up after dark with the other lamps' heads.
 */
function guanqianLampGeometry(): THREE.BufferGeometry {
  const iron = '#25282b', panel = '#ece8de';
  const parts = [
    colored(new THREE.CylinderGeometry(0.06, 0.09, 4.1, 8).translate(0, 2.05, 0), iron),
    colored(new THREE.CylinderGeometry(0.14, 0.17, 0.4, 8).translate(0, 0.2, 0), iron),
    // The light box: pale panels in a black frame, a cap and a foot.
    colored(new THREE.BoxGeometry(0.44, 0.92, 0.44).translate(0, 2.9, 0), panel),
    colored(new THREE.BoxGeometry(0.5, 0.07, 0.5).translate(0, 3.39, 0), iron),
    colored(new THREE.BoxGeometry(0.5, 0.07, 0.5).translate(0, 2.41, 0), iron),
    ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => colored(new THREE.BoxGeometry(0.05, 0.92, 0.05).translate(a * 0.225, 2.9, b * 0.225), iron)),
  ];
  for (const side of [-1, 1]) {
    // A short arm leaning out from the pole's top, the lantern standing on its end.
    const arm = new THREE.CylinderGeometry(0.03, 0.03, 0.6, 6).rotateZ(-side * 0.85).translate(side * 0.22, 4.25, 0);
    parts.push(
      colored(arm, iron),
      colored(new THREE.BoxGeometry(0.3, 0.42, 0.3).translate(side * 0.45, 4.66, 0), panel),
      colored(new THREE.BoxGeometry(0.36, 0.05, 0.36).translate(side * 0.45, 4.43, 0), iron),
      colored(new THREE.BoxGeometry(0.36, 0.05, 0.36).translate(side * 0.45, 4.89, 0), iron),
    );
  }
  return mergeGeometries(parts);
}

/**
 * 平江路's lamps (ISSUES B234; 一级清单第 11 项; pj_pano_南段_2017a, pj_pano_钮家巷口): a black iron post, a square
 * lantern of pale panels in a black frame on its top under a little pyramid cap, about 3.8 m up all told. In the line of
 * the river trees. The pale panels light up after dark with the other lamps' heads.
 */
function pingjiangLampGeometry(): THREE.BufferGeometry {
  const iron = '#232527', panel = '#ece6d6';
  return mergeGeometries([
    colored(new THREE.CylinderGeometry(0.15, 0.19, 0.35, 8).translate(0, 0.175, 0), iron),
    colored(new THREE.CylinderGeometry(0.055, 0.075, 3.0, 8).translate(0, 1.85, 0), iron),
    colored(new THREE.BoxGeometry(0.3, 0.06, 0.3).translate(0, 3.33, 0), iron),
    colored(new THREE.BoxGeometry(0.34, 0.52, 0.34).translate(0, 3.62, 0), panel),
    ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => colored(new THREE.BoxGeometry(0.045, 0.56, 0.045).translate(a * 0.17, 3.62, b * 0.17), iron)),
    colored(new THREE.BoxGeometry(0.44, 0.05, 0.44).translate(0, 3.9, 0), iron),
    colored(new THREE.ConeGeometry(0.32, 0.2, 4, 1).rotateY(Math.PI / 4).translate(0, 4.02, 0), iron),
    colored(new THREE.SphereGeometry(0.04, 6, 4).translate(0, 4.15, 0), iron),
  ]);
}

const SHAPES: Record<TreeKind, () => THREE.BufferGeometry> = {
  [TreeKind.PlaneStreet]: () => plane(true),
  [TreeKind.CamphorStreet]: () => camphor(true),
  [TreeKind.Camphor]: camphor,
  [TreeKind.Plane]: plane,
  [TreeKind.Willow]: willow,
  [TreeKind.Osmanthus]: osmanthus,
  [TreeKind.Pine]: pine,
  [TreeKind.GardenPine]: pine,
  [TreeKind.Bamboo]: bamboo,
  [TreeKind.Maple]: maple,
  [TreeKind.Ginkgo]: ginkgo,
  [TreeKind.GinkgoGold]: () => goldGinkgo(),
  [TreeKind.GinkgoGoldStreet]: () => goldGinkgo(true),
  [TreeKind.CrapeMyrtle]: crapeMyrtle,
  [TreeKind.Palm]: palm,
  [TreeKind.Metasequoia]: metasequoia,
  [TreeKind.Shrub]: shrub,
  [TreeKind.Pot]: pot,
  [TreeKind.Planter]: planter,
};
/** Small things: they cast no shadow and are drawn only up close. */
const SMALL = new Set<TreeKind>([TreeKind.Shrub, TreeKind.Pot]);

interface TreeSet {
  starts: number[];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** This kind's trees in full, by tile (`instanced` tags them). */
  near: Map<string, THREE.InstancedMesh>;
}

/**
 * The trees' stand-ins: one InstancedMesh per kind for the whole town, holding the trees of the
 * tiles in view whose trees in full are hidden (DistanceCull), out to FAR_TREES. When a tile comes
 * into view or goes, the kind's shown tiles are copied in again, one after another; otherwise
 * nothing is done. So each kind is a single instanced draw, however many trees. A BatchedMesh per
 * material, tried first, drew each tree as a draw of its own inside one call, some 3,000 a frame,
 * and again for the canals' reflection: 2 ms a frame (ISSUES F9). Not shadow-casting (they never
 * were).
 */
class TreeStandIns {
  readonly meshes: THREE.InstancedMesh[] = [];
  /** Each kind's tile: its trees in full, the stand-ins' matrices and colours, and whether they're shown. */
  private readonly groups: { near: THREE.InstancedMesh; kind: number; matrices: Float32Array; colours: Float32Array; shown: boolean }[] = [];
  private readonly at = new THREE.Vector3();
  private readonly frustum = new THREE.Frustum();
  private readonly view = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly dirty = new Set<number>();

  constructor(sets: TreeSet[], place: (i: number, m: THREE.Matrix4, c: THREE.Color) => void, xy: (i: number) => [number, number], tile: number) {
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    sets.forEach((set, kind) => {
      const byTile = new Map<string, number[]>();
      for (const i of set.starts) {
        const [x, y] = xy(i);
        const key = `${Math.floor(x / tile)},${Math.floor(y / tile)}`;
        if (!byTile.has(key)) byTile.set(key, []);
        byTile.get(key)!.push(i);
      }
      for (const [key, list] of byTile) {
        const near = set.near.get(key);
        if (!near) continue;
        const matrices = new Float32Array(list.length * 16), colours = new Float32Array(list.length * 3);
        list.forEach((i, k) => {
          c.setRGB(1, 1, 1);
          place(i, m, c);
          m.toArray(matrices, k * 16);
          c.toArray(colours, k * 3);
        });
        this.groups.push({ near, kind, matrices, colours, shown: false });
      }
      const mesh = new THREE.InstancedMesh(set.geometry, set.material, set.starts.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(set.starts.length * 3), 3).setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      // Culled by tile in update, not as a whole.
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.meshes.push(mesh);
    });
  }

  /** Moves the stand-in of instance `index` of the tile drawn in full by `near` (a tree knocked over). */
  move(near: THREE.InstancedMesh, index: number, m: THREE.Matrix4): void {
    const g = this.groups.find((g) => g.near === near);
    if (!g) return;
    m.toArray(g.matrices, index * 16);
    if (g.shown) this.dirty.add(g.kind);
  }

  /** Shows the stand-ins of the tiles in view, out to FAR_TREES, where the trees in full aren't. */
  private frame = 0;

  update(camera: THREE.Camera): void {
    // On the low tier, the tiles are gone over every other frame (a walk over 1400 of them, ISSUES F21).
    if (quality.settings.halfRate && (++this.frame & 1)) return;
    const eye = camera.position;
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const g of this.groups) {
      const s = g.near.boundingSphere!;
      // (A little wider than the tile's trees in full: the stand-ins are rounder.)
      const shown = !g.near.visible && this.at.copy(s.center).distanceTo(eye) - s.radius < FAR_TREES && this.frustum.intersectsSphere(this.sphere.set(s.center, s.radius + 12));
      if (shown === g.shown) continue;
      g.shown = shown;
      this.dirty.add(g.kind);
    }
    if (!this.dirty.size) return;
    for (const kind of this.dirty) {
      const mesh = this.meshes[kind], matrices = mesh.instanceMatrix, colours = mesh.instanceColor!;
      let n = 0;
      for (const g of this.groups) {
        if (g.kind !== kind || !g.shown) continue;
        (matrices.array as Float32Array).set(g.matrices, n * 16);
        (colours.array as Float32Array).set(g.colours, n * 3);
        n += g.matrices.length / 16;
      }
      mesh.count = n;
      mesh.visible = n > 0;
      matrices.clearUpdateRanges();
      matrices.addUpdateRange(0, n * 16);
      matrices.needsUpdate = true;
      colours.clearUpdateRanges();
      colours.addUpdateRange(0, n * 3);
      colours.needsUpdate = true;
    }
    this.dirty.clear();
  }
}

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
  for (const [key, indices] of chunks) {
    const mesh = new THREE.InstancedMesh(geometry, material, indices.length);
    mesh.userData.tile = key;
    // Which prop each instance is (its start in the data), to knock one over (world/posts.ts).
    mesh.userData.starts = indices;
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

/**
 * The one material of the trees up close, the potted plants and the hedge fringes (greenBelts.ts):
 * the foliage atlas, cut out by alpha test, both sides of every card lit by the normal it was
 * given (pointing out of the crown), not flipped for the back face: crowns lit flat and even.
 */
let leafMat: THREE.MeshLambertMaterial | null = null;
/** Seconds, for the wind in the crowns (set each frame by updateFar). */
const LEAF_TIME = { value: 0 };
export function leafMaterial(anisotropy = 1): THREE.MeshLambertMaterial {
  if (leafMat) return leafMat;
  // Lambert, no specular: seen from below, a card's normal faces away from the eye, and a standard
  // material's highlight then blows up to a cream glare over the whole crown.
  leafMat = new THREE.MeshLambertMaterial({
    // (On the multisampled tiers the leaves' edges go through alpha-to-coverage rather than a hard cut, soft like a real
    // leaf's edge, ISSUES B102; the low tier has no multisampling and keeps the cut.)
    vertexColors: true, map: foliageAtlas(anisotropy), alphaTest: PBR ? 0.2 : 0.5, alphaToCoverage: PBR, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide,
  });
  leafMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = LEAF_TIME;
    // (The street lamps' light on the crowns over them after dark, ISSUES B124.)
    withLampLight(shader, 0.9, TREE_LAMP);
    // The wind (ISSUES B102): each crown sways as a whole, a slow swing and a quicker one, more towards its top, each
    // tree on its own phase by where it stands; and the cards flutter a little on their own. In object space, so each
    // tree swings along its own axis, which reads as gusts from no one direction. (The shadow pass doesn't follow,
    // 8 cm at the top of a crown.)
    // (Since B273 the town's wind, wind.ts, as the new trees have it; ?rwind=0 the sway below.)
    Object.assign(shader.uniforms, windUniforms());
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;${WIND_GLSL}${WIND_SWAY(62)}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      if ( uWindOn > 0.0 ) {
        #ifdef USE_INSTANCING
          mat4 treeM = modelMatrix * instanceMatrix;
        #else
          mat4 treeM = modelMatrix;
        #endif
        mat3 treeR = mat3( treeM );
        transformed += transpose( treeR ) * windSway( treeM[ 3 ].xyz, transformed, 0.0, 0.0 ) / max( dot( treeR[ 0 ], treeR[ 0 ] ), 1e-4 );
      } else {
        #ifdef USE_INSTANCING
          vec3 treeAt = instanceMatrix[3].xyz;
        #else
          vec3 treeAt = vec3(0.0);
        #endif
        float phase = treeAt.x * 0.37 + treeAt.z * 0.23;
        float swing = sin(uTime * 1.1 + phase) * 0.6 + sin(uTime * 2.3 + phase * 2.1) * 0.4;
        float up = clamp(transformed.y / 6.0, 0.0, 1.0);
        transformed.x += swing * 0.08 * up * up;
        transformed.z += sin(uTime * 1.7 + phase + 1.3) * 0.03 * up;
        transformed.y += sin(uTime * 5.0 + position.x * 2.0 + position.z * 1.5 + phase) * 0.012 * up;
      }`);
    shader.fragmentShader = unrollLights(shader.fragmentShader)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n\tnormal = normalize( vNormal );')
      // The sun wrapped three tenths round the crown (leaves scatter light through), the sun only, not the street
      // lamps; and a rim of light on a crown seen against the sun (ISSUES B98: a crown lit flat and even read as a
      // cauliflower of cards, Taipei Rush's as one shaded ball).
      .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.direction = normalize( mix( directLight.direction, geometryNormal, 0.3 ) );')
      .replace('#include <color_fragment>', `#include <color_fragment>
      #if NUM_DIR_LIGHTS > 0
      {
        vec3 Vr = normalize( vViewPosition ), Nr = normalize( vNormal );
        float rim = pow( 1.0 - abs( dot( Vr, Nr ) ), 2.0 ) * max( 0.0, dot( directionalLights[ 0 ].direction, -Vr ) );
        diffuseColor.rgb *= 1.0 + 0.25 * rim;
      }
      #endif`);
    // (?real=1, world/realLook.ts: darker, olive, uneven crowns.)
    realLeaf(shader);
  };
  leafMat.customProgramCacheKey = () => 'foliage';
  return leafMat;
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
  anisotropy?: number;
}

/** One prop's instance: the mesh drawing it and its index there. */
export interface PropInstance {
  mesh: THREE.InstancedMesh;
  index: number;
}

export interface Props {
  /**
   * The instance drawing a tree, a street lamp or a lantern lamp (by its start in world.trees,
   * world.lamps or the lanterns), to knock it over (world/posts.ts); null if it isn't drawn.
   */
  instance(kind: 'tree' | 'lamp' | 'lantern', start: number): PropInstance | null;
  /** Moves a tree to `m` (the instance and its far stand-in), or back where it grew (null). */
  moveTree(start: number, m: THREE.Matrix4 | null): void;
  /** Trees in full, for the tiles near the camera. */
  near: THREE.Group;
  /** The same trees as stand-ins, for the rest (updateFar switches them). */
  far: THREE.Group;
  /** Shrubs, pots and street lamps: drawn only up close. */
  small: THREE.Group;
  /** Where each street lamp's and lantern lamp's light falls, for their pools after dark (lampPools.ts). */
  heads: LampHead[];
  /** Fits a lamp's pool to the ground round it (moves and shrinks it off steps), once, when it is first wanted. */
  fitPool: (h: LampHead) => void;
  /** Shows the stand-ins of every tile in view whose trees in full DistanceCull has hidden, out to FAR_TREES; call after it. */
  updateFar(camera: THREE.Camera): void;
}

/** Stand-ins are drawn out to this far from the edge of their tile (m). */
const FAR_TREES = 1100;

/** How far round a lantern lamp's foot must be open water all round for it to be hanging over the river (m). */
export const LANTERN_AFLOAT = 1;

/**
 * The lantern lamps ([x, y, angle] each) less those standing out over the water: open water under the foot and all
 * round it LANTERN_AFLOAT out (干将河's bank, 8 lamps outside the stone rail, ISSUES B164). A lamp whose base sits on
 * the bank's edge stones (water on one side only) stays; so does one on a bridge or a bridge's pavement (a deck, not
 * open water). Done once where the lanterns are gathered, so props, posts and the pools count the same array.
 */
export function lanternsAshore(lanterns: number[], openWater: (x: number, y: number) => boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i + 2 < lanterns.length; i += 3) {
    const x = lanterns[i], y = lanterns[i + 1];
    let afloat = openWater(x, y);
    for (let a = 0; afloat && a < 8; a++) afloat = openWater(x + LANTERN_AFLOAT * Math.cos((a * Math.PI) / 4), y + LANTERN_AFLOAT * Math.sin((a * Math.PI) / 4));
    if (!afloat) out.push(x, y, lanterns[i + 2]);
  }
  return out;
}

/** Trees, plants and street lamps, as level-of-detail groups for DistanceCull to switch between. */
export function buildProps(world: WorldData, { keep = () => true, keepLamp = keep, heightAt = () => 0, lanterns = [], anisotropy = 1 }: PropOptions = {}): Props {
  const near = new THREE.Group();
  near.name = 'trees';
  const farGroup = new THREE.Group();
  farGroup.name = 'trees-far';
  const small = new THREE.Group();
  small.name = 'small-props';
  // Stand-ins and lamps: flat colours, Lambert as the leaves are (art-style 全局参数, ISSUES B86).
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const doubleSided = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  // (The lamps' and the town's light by night as on the crowns in full, so a tree doesn't change shade at the switch, B125.)
  for (const m of [material, doubleSided]) {
    m.onBeforeCompile = (shader) => { withLampLight(shader, 0.9, TREE_LAMP); realFarShade(shader); };
    m.customProgramCacheKey = () => `stand-in-${m.side}`;
  }
  const leaves = leafMaterial(anisotropy);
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
    if (REAL_GREENS && trees[i + 3] === TreeKind.Shrub) {
      // (?real=1, world/realGreens.ts: no two balls one shape, wider one way than the other by where each stands; and
      // lit as a clipped shrub in the sun is, a good deal lighter than the atlas's leaves, which are a crown's in shade.)
      const r2 = Math.abs(Math.sin(x * 39.3468 + y * 11.135) * 43758.5453) % 1;
      m.compose(pos.set(x, heightAt(x, y), -y), q, scale.set(s * (0.86 + r2 * 0.32), s * (0.84 + r * 0.3), s * (1.16 - r2 * 0.3)));
      c.multiplyScalar(2.2);
    }
    // 观前街's planters (B225): their clipped camellia lit as a shrub in the sun is, as the shrubs above, not as a crown's
    // leaves in shade (the box's colours are set darker to match).
    if (trees[i + 3] === TreeKind.Planter) c.multiplyScalar(1.8);
    return m;
  };
  const counts: string[] = [];
  const xy = (i: number): [number, number] => [trees[i], trees[i + 1]];
  const farSets: TreeSet[] = [];
  const treeGroups = new Map<TreeKind, THREE.Group[]>();
  /** The shrub balls grown anew under ?real=1: they cast shadows near the camera (smallShadows below). */
  const realSmall: THREE.InstancedMesh[] = [];
  for (const [kind, starts] of byKind) {
    const shape = SHAPES[kind] ?? camphor;
    if (SMALL.has(kind)) {
      // (?real=1: the shrub ball grown anew too; null without it.)
      const real = realTree(kind);
      const g = instanced(starts, real ?? shape(), real ? realTreeMaterial(anisotropy, LEAF_TIME, TREE_LAMP) : leaves, placeTree, xy, SMALL_TILE, false);
      // (?real=1: the ball casts a shadow, so it sits on the lawn; world/realGreens.ts.)
      if (real) for (const m of g.children) { (m as THREE.Mesh).customDepthMaterial = realShrubDepth(); realSmall.push(m as THREE.InstancedMesh); }
      small.add(g);
      treeGroups.set(kind, [g]);
    } else {
      // (?real=1, world/realTrees.ts: the kind grown anew with its own material; null without it.)
      const real = realTree(kind), fullMaterial = real ? realTreeMaterial(anisotropy, LEAF_TIME, TREE_LAMP) : leaves;
      const full = instanced(starts, real ?? shape(), fullMaterial, placeTree, xy, TREE_TILE, true);
      if (real) for (const m of full.children) (m as THREE.Mesh).customDepthMaterial = realTreeDepth();
      near.add(full);
      treeGroups.set(kind, [full]);
      // Willow curtains and bamboo plumes are open cones, seen from inside and out.
      const coarse = COARSE[kind];
      farSets.push({
        starts, geometry: coarse ? realFar(kind, coarse()) : real ?? shape(), material: coarse ? (kind === TreeKind.Willow || kind === TreeKind.Bamboo ? doubleSided : material) : fullMaterial,
        near: new Map(full.children.map((m) => [m.userData.tile as string, m as THREE.InstancedMesh])),
      });
    }
    counts.push(`${starts.length} ${Object.keys(TreeKind)[kind]?.toLowerCase()}`);
  }
  // The stand-ins of the whole town, an instanced draw per kind (ISSUES F9), each tile's shown
  // where its trees in full aren't.
  const standIns = new TreeStandIns(farSets, placeTree, xy, TREE_TILE);
  for (const m of standIns.meshes) farGroup.add(m);

  // The lamps' heads and lanterns' panels (the pale parts) light up after dark (art-style「昼夜」).
  // (B274: painted steel and acrylic, a satin finish that catches the sun and the sky; `?rkit=0` Lambert as before.)
  const lampMaterial = kitSurface({ vertexColors: true, flatShading: true }, { roughness: 0.42 }, (m) => {
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uLamps = LAMPS;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uLamps;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.86, 0.62) * 1.3 * uLamps * step(0.5, vColor.g);`);
    };
    m.customProgramCacheKey = () => 'street-lamp';
  });
  const heads: LampHead[] = [];
  /** Where a lamp's light falls: under its head, on the higher of the ground there and at its foot (so the kerb doesn't cut the pool). */
  const head = (key: string, x: number, y: number, angle: number, out: number, r: number) => {
    const hx = x + Math.cos(angle) * out, hy = y + Math.sin(angle) * out;
    const a = heightAt(hx, hy), b = heightAt(x, y);
    heads.push({ key, x: hx, y: hy, z: (Math.abs(a - b) < 0.4 ? Math.max(a, b) : a) + 0.03, r });
  };
  /**
   * The pool is flat: where the ground drops away (the 乐桥 cutting) or climbs (a bridge), it would hang
   * in the air. So it stops short of the first step bigger than a kerb, slid away from the step if that
   * leaves it bigger (a lamp on the cutting's edge lights the pavement beside it; ISSUES B91). Done when
   * the lamp first comes near the camera (lampPools.ts), not for all of them while loading (about a second).
   */
  const fitPool = (h: LampHead) => {
    const z = h.z - 0.03, hx = h.x, hy = h.y, r = h.r;
    const steps = (cx: number, cy: number, d: number, k: number) =>
      Math.abs(heightAt(cx + Math.cos(k * Math.PI / 4) * d, cy + Math.sin(k * Math.PI / 4) * d) - z) > 0.4;
    const fits = (cx: number, cy: number, limit: number) => {
      // Most lamps stand on level ground: a quick look at three rings before looking closely.
      let level = true;
      for (let k = 0; k < 8 && level; k++) for (const f of [1 / 3, 2 / 3, 1]) if (steps(cx, cy, limit * f, k)) { level = false; break; }
      if (level) return limit;
      let reach = limit;
      for (let k = 0; k < 8 && reach > 0; k++) {
        for (let d = 0; d <= reach; d += 1) if (steps(cx, cy, d, k)) { reach = Math.max(0, d - 1); break; }
      }
      return reach;
    };
    let best = { x: hx, y: hy, r: fits(hx, hy, r) };
    for (let k = 0; k < 8 && best.r < r; k++) {
      for (const s of [0.25, 0.5]) {
        const cx = hx + Math.cos(k * Math.PI / 4) * r * s, cy = hy + Math.sin(k * Math.PI / 4) * r * s;
        // Never further from the lamp than the pool is wide, so it still sits under the head.
        const fit = Math.min(fits(cx, cy, r), r * (1 - s));
        if (fit > best.r + 0.5) best = { x: cx, y: cy, r: fit };
      }
    }
    h.x = best.x; h.y = best.y; h.r = best.r < 1.5 ? 0 : best.r;
  };
  const lamps = world.lamps ?? [];
  const lampStarts: number[] = [], clStarts: number[] = [];
  for (let i = 0; i + 2 < lamps.length; i += 3) {
    if (!keepLamp(lamps[i], lamps[i + 1])) continue;
    // (沧浪亭街's garden lamps, canglang.ts: lower, a short hook; their light under the bell. B247 第三批.)
    const cl = isGardenLamp(world, lamps[i], lamps[i + 1]);
    (cl ? clStarts : lampStarts).push(i);
    head(`lamp:${i}`, lamps[i], lamps[i + 1], lamps[i + 2], cl ? CL.lamp.reach : 1.55, cl ? CL.lamp.pool : 11);
  }
  const placeLamp = (i: number, m: THREE.Matrix4) => {
    const [x, y, angle] = lamps.slice(i, i + 3);
    q.setFromAxisAngle(up, angle);
    m.compose(pos.set(x, heightAt(x, y), -y), q, scale.set(1, 1, 1));
  };
  const lampXY = (i: number): [number, number] => [lamps[i], lamps[i + 1]];
  const lampGroup = instanced(lampStarts, lampGeometry(), lampMaterial, placeLamp, lampXY, SMALL_TILE);
  const clLampGroup = clStarts.length ? instanced(clStarts, canglangLampGeometry(), lampMaterial, placeLamp, lampXY, SMALL_TILE) : new THREE.Group();
  small.add(lampGroup, clLampGroup);
  // 观前街's own lamps (B225): the lanterns standing on it take its shape, the rest the 宫灯.
  const gqName = world.names.indexOf('观前街');
  const gqRoads = world.roads.filter((r) => r.n === gqName && r.n >= 0);
  const onGuanqian = (x: number, y: number) => gqRoads.some((r) => {
    for (let k = 0; k + 3 < r.p.length; k += 2) {
      const ax = r.p[k], ay = r.p[k + 1], dx = r.p[k + 2] - ax, dy = r.p[k + 3] - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1);
      if (Math.hypot(x - ax - dx * t, y - ay - dy * t) < r.w / 2 + 1) return true;
    }
    return false;
  });
  // 平江路's own (B234): the lanterns in the line of its river trees, within 10 m of its middle.
  const pjName = world.names.indexOf('平江路');
  // (Not the kerb lamps of the streets with cars at its two ends, 干将东路 and 白塔东路.)
  const pjRoads = world.roads.filter((r) => r.n === pjName && r.n >= 0), carRoads = world.roads.filter((r) => r.n !== pjName && r.k <= 1);
  const within = (x: number, y: number, r: { p: number[] }, d: number) => {
    for (let k = 0; k + 3 < r.p.length; k += 2) {
      const ax = r.p[k], ay = r.p[k + 1], dx = r.p[k + 2] - ax, dy = r.p[k + 3] - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1);
      if (Math.hypot(x - ax - dx * t, y - ay - dy * t) < d) return true;
    }
    return false;
  };
  const onPingjiang = (x: number, y: number) => pjRoads.some((r) => within(x, y, r, 10)) && !carRoads.some((r) => within(x, y, r, r.w / 2 + 2));
  const lanternStarts: number[] = [], gqStarts: number[] = [], pjStarts: number[] = [];
  // (B275: a lantern standing by a 大马路's carriageway (RoadClass.Major) (人民路's double lanterns) lights it as a street lamp does:
  // its pool and floor taken as the tall lamps', lampLight.ts LampHead.road. Each road's box first, then its line.)
  const mainRoads = carRoads.filter((r) => r.k === RoadClass.Major);
  const roadBox = mainRoads.map((r) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k + 1 < r.p.length; k += 2) x0 = Math.min(x0, r.p[k]), x1 = Math.max(x1, r.p[k]), y0 = Math.min(y0, r.p[k + 1]), y1 = Math.max(y1, r.p[k + 1]);
    const m = r.w / 2 + 3;
    return [x0 - m, y0 - m, x1 + m, y1 + m];
  });
  const byCarRoad = (x: number, y: number) => mainRoads.some((r, k) => {
    const b = roadBox[k];
    return x >= b[0] && y >= b[1] && x <= b[2] && y <= b[3] && within(x, y, r, r.w / 2 + 3);
  });
  for (let i = 0; i + 2 < lanterns.length; i += 3) {
    const gq = onGuanqian(lanterns[i], lanterns[i + 1]), pj = !gq && onPingjiang(lanterns[i], lanterns[i + 1]);
    (gq ? gqStarts : pj ? pjStarts : lanternStarts).push(i);
    head(`lantern:${i}`, lanterns[i], lanterns[i + 1], lanterns[i + 2], 0, 10);
    if (!gq && !pj && byCarRoad(lanterns[i], lanterns[i + 1])) heads[heads.length - 1].road = true;
  }
  const placeLantern = (i: number, m: THREE.Matrix4) => {
    const [x, y, angle] = lanterns.slice(i, i + 3);
    q.setFromAxisAngle(up, angle);
    m.compose(pos.set(x, heightAt(x, y), -y), q, scale.set(1, 1, 1));
  };
  const lanternXY = (i: number): [number, number] => [lanterns[i], lanterns[i + 1]];
  const lanternGroup = lanternStarts.length ? instanced(lanternStarts, lanternLampGeometry(), lampMaterial, placeLantern, lanternXY, SMALL_TILE) : new THREE.Group();
  const gqLampGroup = gqStarts.length ? instanced(gqStarts, guanqianLampGeometry(), lampMaterial, placeLantern, lanternXY, SMALL_TILE) : new THREE.Group();
  const pjLampGroup = pjStarts.length ? instanced(pjStarts, pingjiangLampGeometry(), lampMaterial, placeLantern, lanternXY, SMALL_TILE) : new THREE.Group();
  small.add(lanternGroup, gqLampGroup, pjLampGroup);
  /** A prop's instance in `groups` (a group of tiles each, `tile` m square), by its start and where it stands. */
  const find = (groups: THREE.Group[], tile: number, start: number, x: number, y: number): PropInstance | null => {
    const key = `${Math.floor(x / tile)},${Math.floor(y / tile)}`;
    for (const g of groups) {
      for (const c of g.children) {
        const mesh = c as THREE.InstancedMesh;
        if (mesh.userData.tile !== key) continue;
        const index = (mesh.userData.starts as number[]).indexOf(start);
        if (index >= 0) return { mesh, index };
      }
    }
    return null;
  };
  const instance = (kind: 'tree' | 'lamp' | 'lantern', start: number): PropInstance | null => {
    if (kind === 'lamp') return find([lampGroup, clLampGroup], SMALL_TILE, start, lamps[start], lamps[start + 1]);
    if (kind === 'lantern') return find([lanternGroup, gqLampGroup, pjLampGroup], SMALL_TILE, start, lanterns[start], lanterns[start + 1]);
    const k = (trees[start + 3] ?? TreeKind.Camphor) as TreeKind;
    return find(treeGroups.get(k) ?? [], SMALL.has(k) ? SMALL_TILE : TREE_TILE, start, trees[start], trees[start + 1]);
  };
  const moveTree = (start: number, m: THREE.Matrix4 | null) => {
    const at = instance('tree', start);
    if (!at) return;
    const mm = m ?? placeTree(start, new THREE.Matrix4(), new THREE.Color());
    at.mesh.setMatrixAt(at.index, mm);
    at.mesh.instanceMatrix.needsUpdate = true;
    standIns.move(at.mesh, at.index, mm);
  };
  console.info(`[props] ${counts.join(', ')}; ${lampStarts.length} lamps, ${lanternStarts.length} lanterns, ${gqStarts.length} 观前街 lamps`);
  // The shrubs and pots cast shadows only in the tiles within 60 m (a tile is 400 m, so the one the camera is in and
  // the ones it is near the edge of; ISSUES B98); DistanceCull only switches `visible`.
  const sphere = new THREE.Sphere();
  const smallShadows = (camera: THREE.Camera) => {
    for (const mesh of small.children) {
      if (!(mesh instanceof THREE.InstancedMesh) || !mesh.boundingSphere) continue;
      sphere.copy(mesh.boundingSphere).applyMatrix4(mesh.matrixWorld);
      mesh.castShadow = sphere.center.distanceTo(camera.position) - sphere.radius < 60;
    }
    for (const mesh of realSmall) {
      if (!mesh.boundingSphere) continue;
      sphere.copy(mesh.boundingSphere).applyMatrix4(mesh.matrixWorld);
      mesh.castShadow = sphere.center.distanceTo(camera.position) - sphere.radius < 60;
    }
  };
  return { near, far: farGroup, small, heads, fitPool, updateFar: (camera) => { LEAF_TIME.value = performance.now() / 1000; standIns.update(camera); smallShadows(camera); }, instance, moveTree };
}
